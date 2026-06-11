import { describe, expect, test, vi } from 'vitest';
import {
  createElicitationCallback,
  createStreamingPipeline,
  saveCancellationMessage,
  writeSSEChunk,
  writeSSEDone,
  writeSSEError,
} from '../stream-orchestrator.js';
import type { StreamChunk } from '../streaming/types.js';

async function* toStream(chunks: StreamChunk[]): AsyncGenerator<StreamChunk> {
  for (const c of chunks) yield c;
}

async function collect(
  gen: AsyncGenerator<StreamChunk>,
): Promise<StreamChunk[]> {
  const out: StreamChunk[] = [];
  for await (const c of gen) out.push(c);
  return out;
}

const context = {
  slug: 'agent-a',
  conversationId: 'conv-1',
  userId: 'user-1',
  traceId: 'trace-1',
  plugin: 'core',
};

function makeLogger() {
  return { debug: vi.fn(), info: vi.fn(), error: vi.fn(), warn: vi.fn() };
}

describe('createStreamingPipeline', () => {
  test('runs a simple stream end-to-end and finalizes all handlers', async () => {
    const pipeline = createStreamingPipeline(
      new AbortController().signal,
      undefined,
      context,
    );

    const chunks = [
      { type: 'text-start', id: '0' },
      { type: 'text-delta', id: '0', text: 'Hello ' },
      { type: 'text-delta', id: '0', text: 'world' },
      { type: 'text-end', id: '0' },
      { type: 'finish', finishReason: 'stop' },
    ] as unknown as StreamChunk[];

    const result = await collect(pipeline.run(toStream(chunks)));
    const text = result
      .filter((c) => c.type === 'text-delta')
      .map((c) => (c as any).text)
      .join('');
    expect(text).toBe('Hello world');

    const finalized = await pipeline.finalize();
    expect(finalized.completion).toEqual({
      hasOutput: true,
      completionReason: 'stop',
      accumulatedText: 'Hello world',
    });
    // Upstream handlers may re-chunk text-deltas; metadata counts the
    // post-transform chunks, so only assert presence
    expect(finalized.metadata.textChunks).toBeGreaterThan(0);
    expect(finalized.metadata.toolCalls).toBe(0);
  });

  test('dispatches handlers in order: reasoning, tool-call augmentation, then metadata', async () => {
    const pipeline = createStreamingPipeline(
      new AbortController().signal,
      undefined,
      context,
    );

    const chunks = [
      { type: 'text-start', id: '0' },
      { type: 'text-delta', id: '0', text: '<thinking>' },
      { type: 'text-delta', id: '0', text: 'plan' },
      { type: 'text-delta', id: '0', text: '</thinking>' },
      { type: 'text-delta', id: '0', text: 'answer' },
      { type: 'text-end', id: '0' },
      {
        type: 'tool-call',
        toolCallId: 'tc-1',
        toolName: 'myServer_doThing',
        args: {},
      },
    ] as unknown as StreamChunk[];

    const result = await collect(pipeline.run(toStream(chunks)));

    // ReasoningHandler converted <thinking> text into reasoning chunks
    expect(result.some((c) => c.type === 'reasoning-start')).toBe(true);
    expect(result.some((c) => c.type === 'reasoning-end')).toBe(true);

    // ToolCallHandler augmented the tool-call chunk with parsed server/tool
    const toolCall = result.find((c) => c.type === 'tool-call') as any;
    expect(toolCall.server).toBe('myServer');
    expect(toolCall.tool).toBe('doThing');

    // MetadataHandler ran after the reasoning conversion: it counted the
    // synthesized reasoning block, proving dispatch order
    const finalized = await pipeline.finalize();
    expect(finalized.metadata).toMatchObject({
      reasoningBlocks: 1,
      toolCalls: 1,
    });
    expect(finalized.completion.hasOutput).toBe(true);
  });

  test('emits monitoring events with context data for tool calls', async () => {
    const monitoringEmitter = {
      emitToolCall: vi.fn(),
      emitToolResult: vi.fn(),
      emitReasoning: vi.fn(),
    };
    const pipeline = createStreamingPipeline(
      new AbortController().signal,
      undefined,
      context,
      monitoringEmitter,
    );

    const chunks = [
      {
        type: 'tool-call',
        toolCallId: 'tc-1',
        toolName: 'srv_tool',
        input: { q: 1 },
      },
      {
        type: 'tool-result',
        toolCallId: 'tc-1',
        toolName: 'srv_tool',
        output: { ok: true },
      },
    ] as unknown as StreamChunk[];

    await collect(pipeline.run(toStream(chunks)));

    expect(monitoringEmitter.emitToolCall).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: 'agent-a',
        conversationId: 'conv-1',
        userId: 'user-1',
        traceId: 'trace-1',
        toolName: 'srv_tool',
        toolCallId: 'tc-1',
      }),
    );
    expect(monitoringEmitter.emitToolResult).toHaveBeenCalledWith(
      expect.objectContaining({ toolCallId: 'tc-1', result: { ok: true } }),
    );
  });

  test('propagates source stream errors after yielding earlier chunks', async () => {
    const pipeline = createStreamingPipeline(
      new AbortController().signal,
      undefined,
      context,
    );

    async function* failing(): AsyncGenerator<StreamChunk> {
      yield { type: 'text-delta', id: '0', text: 'partial' } as any;
      throw new Error('upstream exploded');
    }

    const seen: StreamChunk[] = [];
    await expect(
      (async () => {
        for await (const chunk of pipeline.run(failing())) seen.push(chunk);
      })(),
    ).rejects.toThrow('upstream exploded');
    expect(seen.some((c) => c.type === 'text-delta')).toBe(true);
  });

  test('throws immediately when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const pipeline = createStreamingPipeline(
      controller.signal,
      undefined,
      context,
    );

    await expect(
      collect(pipeline.run(toStream([{ type: 'text-delta' } as any]))),
    ).rejects.toThrow('Stream aborted by client');
  });

  test('stops mid-stream when the signal aborts', async () => {
    const controller = new AbortController();
    const pipeline = createStreamingPipeline(
      controller.signal,
      undefined,
      context,
    );

    async function* source(): AsyncGenerator<StreamChunk> {
      yield { type: 'text-delta', id: '0', text: 'a' } as any;
      controller.abort();
      yield { type: 'text-delta', id: '0', text: 'b' } as any;
      yield { type: 'text-delta', id: '0', text: 'c' } as any;
    }

    await expect(collect(pipeline.run(source()))).rejects.toThrow(
      'Stream aborted by client',
    );
  });
});

describe('createElicitationCallback', () => {
  const spec: any = {
    name: 'Agent A',
    slug: 'agent-a',
    tools: { autoApprove: ['allowed_*'] },
  };

  function setup(toolNameMapping = new Map()) {
    const injectableStream = { inject: vi.fn() };
    const approvalRegistry = { register: vi.fn().mockResolvedValue(true) };
    const callback = createElicitationCallback(
      spec,
      toolNameMapping,
      approvalRegistry as any,
      injectableStream as any,
      makeLogger(),
    );
    return { callback, injectableStream, approvalRegistry };
  }

  test('auto-approves by normalized name without injecting', async () => {
    const { callback, injectableStream, approvalRegistry } = setup();

    await expect(
      callback({ type: 'tool-approval', toolName: 'allowed_thing' }),
    ).resolves.toBe(true);
    expect(injectableStream.inject).not.toHaveBeenCalled();
    expect(approvalRegistry.register).not.toHaveBeenCalled();
  });

  test('auto-approves when the original (pre-normalization) name matches', async () => {
    const mapping = new Map([
      [
        'srv_tool',
        {
          original: 'allowed_tool',
          normalized: 'srv_tool',
          server: 'srv',
          tool: 'tool',
        },
      ],
    ]);
    const { callback, injectableStream } = setup(mapping);

    await expect(
      callback({ type: 'tool-approval', toolName: 'srv_tool' }),
    ).resolves.toBe(true);
    expect(injectableStream.inject).not.toHaveBeenCalled();
  });

  test('injects an approval request and waits on the registry otherwise', async () => {
    const { callback, injectableStream, approvalRegistry } = setup();

    const result = await callback({
      type: 'tool-approval',
      toolName: 'srv_dangerous',
      toolDescription: 'does things',
      toolArgs: { x: 1 },
    });

    expect(result).toBe(true);
    expect(injectableStream.inject).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'tool-approval-request',
        toolName: 'srv_dangerous',
        server: 'srv',
        tool: 'dangerous',
        toolDescription: 'does things',
        toolArgs: { x: 1 },
      }),
    );
    const [approvalId, options] = approvalRegistry.register.mock.calls[0];
    expect(approvalId).toMatch(/^approval-/);
    expect(options.metadata).toMatchObject({
      agentName: 'Agent A',
      server: 'srv',
      tool: 'dangerous',
      toolName: 'srv_dangerous',
      source: 'runtime',
    });
  });

  test('returns false for non tool-approval requests', async () => {
    const { callback, injectableStream } = setup();

    await expect(callback({ type: 'something-else' })).resolves.toBe(false);
    expect(injectableStream.inject).not.toHaveBeenCalled();
  });
});

describe('SSE writers', () => {
  test('writeSSEChunk serializes the chunk as an SSE data line', async () => {
    const writer = { write: vi.fn().mockResolvedValue(undefined) };
    await writeSSEChunk(writer, { type: 'text-delta', text: 'hi' });
    expect(writer.write).toHaveBeenCalledWith(
      'data: {"type":"text-delta","text":"hi"}\n\n',
    );
  });

  test('writeSSEDone writes the [DONE] marker', async () => {
    const writer = { write: vi.fn().mockResolvedValue(undefined) };
    await writeSSEDone(writer);
    expect(writer.write).toHaveBeenCalledWith('data: [DONE]\n\n');
  });

  test('writeSSEError marks credential errors as 401', async () => {
    const writer = { write: vi.fn().mockResolvedValue(undefined) };
    await writeSSEError(writer, new Error('could not resolve credential'));
    const payload = JSON.parse(
      writer.write.mock.calls[0][0].replace(/^data: /, ''),
    );
    expect(payload).toEqual({
      type: 'error',
      errorText: 'could not resolve credential',
      statusCode: 401,
    });
  });

  test('writeSSEError omits statusCode for other errors', async () => {
    const writer = { write: vi.fn().mockResolvedValue(undefined) };
    await writeSSEError(writer, new Error('model timed out'));
    const payload = JSON.parse(
      writer.write.mock.calls[0][0].replace(/^data: /, ''),
    );
    expect(payload).toEqual({ type: 'error', errorText: 'model timed out' });
  });
});

describe('saveCancellationMessage', () => {
  test('saves an assistant cancellation note to memory', async () => {
    const addMessage = vi.fn().mockResolvedValue(undefined);
    const agent = { getMemory: () => ({ addMessage }) };

    await saveCancellationMessage(agent, {
      conversationId: 'conv-1',
      userId: 'user-1',
    });

    expect(addMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'assistant',
        parts: [{ type: 'text', text: '_⚠️ Response cancelled by user_' }],
      }),
      'user-1',
      'conv-1',
    );
  });

  test('does nothing without memory or conversation context', async () => {
    await expect(
      saveCancellationMessage(
        { getMemory: () => null },
        {
          conversationId: 'conv-1',
          userId: 'user-1',
        },
      ),
    ).resolves.toBeUndefined();

    const addMessage = vi.fn();
    await saveCancellationMessage(
      { getMemory: () => ({ addMessage }) },
      { conversationId: undefined, userId: 'user-1' },
    );
    expect(addMessage).not.toHaveBeenCalled();
  });
});
