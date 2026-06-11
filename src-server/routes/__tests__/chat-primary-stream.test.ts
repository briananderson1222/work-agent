import { EventEmitter } from 'node:events';
import { Hono } from 'hono';
import { describe, expect, test, vi } from 'vitest';
import { collectSSE } from '../../__test-utils__/sse-helpers.js';

// auth.js pulls in the provider registry at module load; stub the single
// function this path consumes so the rest of the stream logic stays real.
vi.mock('../auth.js', () => ({
  getCachedUser: () => ({ alias: 'fallback-user' }),
}));

const { streamPrimaryAgentChat } = await import('../chat-primary-stream.js');

const SLUG = 'agent-a';

type SSEEvent = { event?: string; data: string; parsed?: any };

function createMemory() {
  const store = new Map<string, any>();
  return {
    store,
    getConversation: vi.fn(async (id: string) => store.get(id) ?? null),
    createConversation: vi.fn(async (payload: { id: string }) => {
      store.set(payload.id, payload);
      return payload;
    }),
    addMessage: vi.fn(async () => undefined),
  };
}

function createCtx(overrides: Record<string, unknown> = {}) {
  return {
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    agentSpecs: new Map([[SLUG, { name: SLUG, tools: { autoApprove: [] } }]]),
    toolNameMapping: new Map(),
    approvalRegistry: { register: vi.fn() },
    agentHooksMap: new Map(),
    memoryAdapters: new Map(),
    feedbackService: { getRatings: vi.fn(() => []) },
    agentStatus: new Map(),
    agentTools: new Map(),
    monitoringEvents: new EventEmitter(),
    monitoringEmitter: {
      emitAgentStart: vi.fn(),
      emitAgentComplete: vi.fn(),
      emitToolCall: vi.fn(),
      emitToolResult: vi.fn(),
      emitReasoning: vi.fn(),
    },
    agentStats: new Map(),
    metricsLog: [],
    modelCatalog: undefined,
    appConfig: {},
    ...overrides,
  } as any;
}

function createAgent(opts: {
  fullStream?: AsyncIterable<any>;
  memory?: ReturnType<typeof createMemory>;
  text?: Promise<unknown>;
  usage?: Promise<unknown>;
  finishReason?: Promise<unknown>;
  streamTextError?: Error;
}) {
  const memory = opts.memory ?? createMemory();
  return {
    memory,
    model: { modelId: 'test-model', settings: { maxTokens: 4096 } },
    getMemory: () => memory,
    streamText: vi.fn(async () => {
      if (opts.streamTextError) throw opts.streamTextError;
      return {
        fullStream: opts.fullStream ?? happyStream(),
        text: opts.text,
        usage: opts.usage,
        finishReason: opts.finishReason,
      };
    }),
  };
}

function createApp(args: {
  ctx: any;
  agent: any;
  input?: string | any[];
  restOptions?: Record<string, unknown>;
  injectContext?: string | null;
  ragContext?: string | null;
}) {
  const app = new Hono();
  app.post('/chat', (c) =>
    streamPrimaryAgentChat({
      c,
      ctx: args.ctx,
      slug: SLUG,
      plugin: 'core',
      input: args.input ?? 'hello there',
      restOptions: args.restOptions ?? { userId: 'user-1' },
      injectContext: args.injectContext ?? null,
      ragContext: args.ragContext ?? null,
      agent: args.agent,
    }),
  );
  return app;
}

async function* happyStream() {
  yield { type: 'text-start', id: 't1' };
  yield { type: 'text-delta', id: 't1', text: 'Hello' };
  yield { type: 'text-delta', id: 't1', text: ' world' };
  yield { type: 'text-end', id: 't1' };
  yield { type: 'finish', finishReason: 'stop' };
}

function textOf(events: SSEEvent[]): string {
  return events
    .filter((event) => event.parsed?.type === 'text-delta')
    .map((event) => event.parsed.text)
    .join('');
}

async function requestSSE(
  app: Hono,
  init: RequestInit = {},
): Promise<SSEEvent[]> {
  const res = await app.request('/chat', { method: 'POST', ...init });
  expect(res.headers.get('Content-Type')).toContain('text/event-stream');
  return collectSSE(res, { timeoutMs: 3000 });
}

describe('streamPrimaryAgentChat', () => {
  test('streams a new conversation start, text deltas, and the DONE marker', async () => {
    const ctx = createCtx();
    const agent = createAgent({
      text: Promise.resolve('Hello world'),
      usage: Promise.resolve({ promptTokens: 11, completionTokens: 22 }),
      finishReason: Promise.resolve('stop'),
    });
    const app = createApp({ ctx, agent });

    const events = await requestSSE(app);

    expect(events[0].parsed).toEqual({
      type: 'conversation-started',
      conversationId: expect.stringMatching(/^user-1:/),
      title: 'hello there',
    });
    expect(textOf(events)).toBe('Hello world');
    expect(events.at(-1)?.data).toBe('[DONE]');
    expect(agent.memory.createConversation).toHaveBeenCalledWith({
      id: expect.stringMatching(/^user-1:/),
      resourceId: SLUG,
      userId: 'user-1',
      title: 'hello there',
      metadata: {},
    });
    expect(ctx.monitoringEmitter.emitAgentStart).toHaveBeenCalledWith(
      expect.objectContaining({ slug: SLUG, userId: 'user-1' }),
    );
  });

  test('records usage and finish metadata in finalize when available', async () => {
    const ctx = createCtx();
    const agent = createAgent({
      usage: Promise.resolve({ promptTokens: 11, completionTokens: 22 }),
    });
    const app = createApp({ ctx, agent });

    await requestSSE(app);

    expect(ctx.monitoringEmitter.emitAgentComplete).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: SLUG,
        reason: 'stop',
        outputChars: 11,
        usage: { inputTokens: 11, outputTokens: 22 },
      }),
    );
    expect(ctx.agentStatus.get(SLUG)).toBe('idle');
    expect(ctx.metricsLog).toEqual([
      expect.objectContaining({ agentSlug: SLUG, event: 'completion' }),
    ]);
  });

  test('reuses an existing conversation without emitting conversation-started', async () => {
    const ctx = createCtx();
    const memory = createMemory();
    memory.store.set('conv-1', { id: 'conv-1', title: 'Existing' });
    const agent = createAgent({ memory, usage: Promise.resolve({}) });
    const app = createApp({
      ctx,
      agent,
      restOptions: { userId: 'user-1', conversationId: 'conv-1' },
    });

    const events = await requestSSE(app);

    expect(
      events.some((event) => event.parsed?.type === 'conversation-started'),
    ).toBe(false);
    expect(memory.createConversation).not.toHaveBeenCalled();
    expect(ctx.monitoringEmitter.emitAgentComplete).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: 'conv-1' }),
    );
  });

  test('prefixes injected and RAG context onto the input passed to the agent', async () => {
    const ctx = createCtx();
    const agent = createAgent({ usage: Promise.resolve({}) });
    const app = createApp({
      ctx,
      agent,
      injectContext: 'INJECTED CONTEXT',
      ragContext: 'RAG CONTEXT',
    });

    await requestSSE(app);

    expect(agent.streamText).toHaveBeenCalledWith(
      'INJECTED CONTEXT\n\nRAG CONTEXT\n\nhello there',
      expect.objectContaining({
        userId: 'user-1',
        abortSignal: expect.any(AbortSignal),
        traceId: expect.any(String),
      }),
    );
  });

  test('provider error mid-stream is surfaced as an SSE error and still finalizes', async () => {
    async function* explodingStream() {
      yield { type: 'text-start', id: 't1' };
      yield { type: 'text-delta', id: 't1', text: 'partial' };
      throw new Error('provider exploded');
    }
    const ctx = createCtx();
    const agent = createAgent({
      fullStream: explodingStream(),
      usage: Promise.resolve({}),
    });
    const app = createApp({ ctx, agent });

    const events = await requestSSE(app);

    const errorEvent = events.find((event) => event.parsed?.type === 'error');
    expect(errorEvent?.parsed).toEqual({
      type: 'error',
      errorText: 'provider exploded',
    });
    expect(events.at(-1)?.data).toBe('[DONE]');
    expect(ctx.logger.error).toHaveBeenCalledWith(
      'Stream error occurred',
      expect.objectContaining({ agentId: SLUG }),
    );
    expect(ctx.agentStatus.get(SLUG)).toBe('idle');
    // The error path records 'error' (not 'completed') and still surfaces the
    // partial output captured before the failure.
    expect(ctx.monitoringEmitter.emitAgentComplete).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: 'error',
        outputChars: 'partial'.length,
      }),
    );
  });

  test('streamText rejection before streaming records completionReason error', async () => {
    const ctx = createCtx();
    const agent = createAgent({
      streamTextError: new Error('model init failed'),
    });
    const app = createApp({ ctx, agent });

    await requestSSE(app);

    expect(ctx.monitoringEmitter.emitAgentComplete).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'error' }),
    );
  });

  test('credential errors are tagged with statusCode 401', async () => {
    async function* credentialFailure() {
      yield { type: 'text-start', id: 't1' };
      throw new Error('Could not load credential from any providers');
    }
    const ctx = createCtx();
    const agent = createAgent({
      fullStream: credentialFailure(),
      usage: Promise.resolve({}),
    });
    const app = createApp({ ctx, agent });

    const events = await requestSSE(app);

    const errorEvent = events.find((event) => event.parsed?.type === 'error');
    expect(errorEvent?.parsed.statusCode).toBe(401);
  });

  test('streamText rejection before streaming surfaces an error without deltas', async () => {
    const ctx = createCtx();
    const agent = createAgent({
      streamTextError: new Error('model init failed'),
    });
    const app = createApp({ ctx, agent });

    const events = await requestSSE(app);

    expect(events[0].parsed).toEqual({
      type: 'error',
      errorText: 'model init failed',
    });
    expect(events.at(-1)?.data).toBe('[DONE]');
    expect(textOf(events)).toBe('');
    expect(ctx.agentStatus.get(SLUG)).toBe('idle');
  });

  test('client abort mid-stream suppresses result promise rejections and cleans up', async () => {
    const clientAbort = new AbortController();
    // Reject text/usage/finishReason only after the abort fires, mirroring how
    // a real provider stream tears its promises down on cancellation.
    let rejectResultPromises: (error: Error) => void = () => {};
    const torndown = new Promise((_, reject) => {
      rejectResultPromises = reject;
    });
    async function* abortingStream() {
      yield { type: 'text-start', id: 't1' };
      yield { type: 'text-delta', id: 't1', text: 'partial' };
      clientAbort.abort();
      rejectResultPromises(new Error('stream torn down'));
      yield { type: 'text-delta', id: 't1', text: 'never delivered' };
    }
    const ctx = createCtx();
    const agent = createAgent({
      fullStream: abortingStream(),
      text: torndown,
      usage: torndown,
      finishReason: torndown,
    });
    const app = createApp({ ctx, agent });

    const events = await requestSSE(app, { signal: clientAbort.signal });

    // The pipeline abort is surfaced through the error path…
    const errorEvent = events.find((event) => event.parsed?.type === 'error');
    expect(errorEvent?.parsed.errorText).toBe('Stream aborted by client');
    expect(events.at(-1)?.data).toBe('[DONE]');
    // …and finalize still runs: status reset, completion recorded as aborted
    // (not 'completed') with no usage (the rejected usage promise is
    // swallowed, not rethrown), and the partial output is preserved.
    expect(ctx.agentStatus.get(SLUG)).toBe('idle');
    expect(ctx.monitoringEmitter.emitAgentComplete).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: 'aborted',
        usage: undefined,
        artifacts: [
          expect.objectContaining({
            type: 'text',
            content: expect.stringContaining('partial'),
          }),
        ],
      }),
    );
    // Mid-stream aborts persist the cancellation note in the conversation
    expect(agent.memory.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'assistant',
        parts: [{ type: 'text', text: '_⚠️ Response cancelled by user_' }],
      }),
      'user-1',
      expect.stringMatching(/^user-1:/),
    );
  });

  test('non-abort result promise rejections are logged, never unhandled', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (err: unknown) => unhandled.push(err);
    process.on('unhandledRejection', onUnhandled);
    try {
      // Reject text/finishReason mid-stream with NO client abort, mirroring a
      // provider tearing down its result promises while the stream survives.
      let rejectResultPromises: (error: Error) => void = () => {};
      const torndown = new Promise((_, reject) => {
        rejectResultPromises = reject;
      });
      async function* survivingStream() {
        yield { type: 'text-start', id: 't1' };
        yield { type: 'text-delta', id: 't1', text: 'ok' };
        rejectResultPromises(new Error('provider torn down'));
        yield { type: 'text-end', id: 't1' };
        yield { type: 'finish', finishReason: 'stop' };
      }
      const ctx = createCtx();
      const agent = createAgent({
        fullStream: survivingStream(),
        text: torndown,
        finishReason: torndown,
        usage: Promise.resolve({}),
      });
      const app = createApp({ ctx, agent });

      const events = await requestSSE(app);

      expect(events.at(-1)?.data).toBe('[DONE]');
      expect(ctx.logger.warn).toHaveBeenCalledWith(
        'Agent result promise rejected',
        expect.objectContaining({
          promise: 'text',
          error: expect.objectContaining({ message: 'provider torn down' }),
        }),
      );
      expect(ctx.monitoringEmitter.emitAgentComplete).toHaveBeenCalledWith(
        expect.objectContaining({ reason: 'stop' }),
      );

      // Give Node a macrotask turn to report any dangling rejections
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  test('abort with no output saves a cancellation message and reports aborted', async () => {
    const clientAbort = new AbortController();
    // biome-ignore lint/correctness/useYield: intentionally yields no chunks so the pipeline completes empty
    async function* silentAbortedStream() {
      clientAbort.abort();
      // Produces no chunks: the pipeline completes, then the abort branch runs.
    }
    const ctx = createCtx();
    const memory = createMemory();
    const agent = createAgent({
      fullStream: silentAbortedStream(),
      memory,
      usage: Promise.resolve({}),
    });
    const app = createApp({ ctx, agent });

    await requestSSE(app, { signal: clientAbort.signal });

    expect(memory.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'assistant',
        parts: [{ type: 'text', text: '_⚠️ Response cancelled by user_' }],
      }),
      'user-1',
      expect.stringMatching(/^user-1:/),
    );
    expect(ctx.monitoringEmitter.emitAgentComplete).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'aborted' }),
    );
  });
});
