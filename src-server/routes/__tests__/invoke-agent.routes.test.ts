import { beforeEach, describe, expect, test, vi } from 'vitest';

const { authState } = vi.hoisted(() => ({ authState: { isAuth: false } }));

vi.mock('../../telemetry/metrics.js', () => ({
  controlActions: { add: vi.fn() },
}));

vi.mock('../../utils/auth-errors.js', () => ({
  isAuthError: () => authState.isAuth,
}));

const { invokeAgent, invokeAgentTool, invokeErrorResponse, unwrapMCPResult } =
  await import('../invoke-agent.js');
const { controlActions } = await import('../../telemetry/metrics.js');

function createMockCtx(overrides: Record<string, unknown> = {}) {
  const mockAgent = {
    generateText: vi.fn().mockResolvedValue({
      text: 'Hello from agent',
      usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
      steps: [{ type: 'text' }],
      toolCalls: [],
      toolResults: [],
      reasoning: null,
    }),
  };
  return {
    activeAgents: new Map([['default', mockAgent]]),
    agentTools: new Map([['default', [{ name: 'tool1' }, { name: 'tool2' }]]]),
    modelCatalog: {
      resolveModelId: vi.fn().mockResolvedValue('resolved-model'),
    },
    createBedrockModel: vi.fn().mockResolvedValue('bedrock-model'),
    getNormalizedToolName: vi.fn((name: string) => name),
    getOriginalToolName: vi.fn((name: string) => name),
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  authState.isAuth = false;
});

describe('unwrapMCPResult', () => {
  test('unwraps doubly-nested MCP content payloads', () => {
    const inner = { value: 42 };
    const wrapped = {
      content: [
        {
          text: JSON.stringify({
            content: [{ text: JSON.stringify(inner) }],
          }),
        },
      ],
    };
    expect(unwrapMCPResult(wrapped)).toEqual(inner);
  });

  test('returns parsed single-level JSON content', () => {
    const wrapped = { content: [{ text: JSON.stringify({ ok: true }) }] };
    expect(unwrapMCPResult(wrapped)).toEqual({ ok: true });
  });

  test('falls back to raw text when content is not JSON', () => {
    const wrapped = { content: [{ text: 'plain text result' }] };
    expect(unwrapMCPResult(wrapped)).toBe('plain text result');
  });

  test('passes through non-MCP shapes unchanged', () => {
    const plain = { success: true, data: [1, 2, 3] };
    expect(unwrapMCPResult(plain)).toBe(plain);
    expect(unwrapMCPResult(null)).toBeNull();
  });
});

describe('invokeAgent', () => {
  test('returns 404 when the agent is unknown', async () => {
    const ctx = createMockCtx();
    const { response } = await invokeAgent(
      ctx as any,
      'ghost',
      'hi',
      undefined,
      undefined,
      undefined,
    );
    expect(response.status).toBe(404);
    const body = await response.json();
    expect(body).toEqual({ success: false, error: 'Agent not found' });
  });

  test('returns the generated text with usage and tool data', async () => {
    const ctx = createMockCtx();
    const { response } = await invokeAgent(
      ctx as any,
      'default',
      'hi',
      undefined,
      undefined,
      undefined,
    );
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.response).toBe('Hello from agent');
    expect(body.usage.totalTokens).toBe(30);
    expect(body).toHaveProperty('toolCalls');
    expect(body).toHaveProperty('toolResults');
    expect(body).toHaveProperty('reasoning');
  });

  test('augments the prompt with schema instructions when schema is given', async () => {
    const ctx = createMockCtx();
    const agent = ctx.activeAgents.get('default') as any;
    await invokeAgent(ctx as any, 'default', 'hi', undefined, undefined, {
      type: 'object',
    });
    const prompt = agent.generateText.mock.calls[0][0] as string;
    expect(prompt).toContain('hi');
    expect(prompt).toContain('valid JSON matching this exact schema');
    expect(prompt).toContain('"type": "object"');
  });

  test('parses fenced JSON responses when a schema is requested', async () => {
    const ctx = createMockCtx();
    const agent = ctx.activeAgents.get('default') as any;
    agent.generateText.mockResolvedValue({
      text: '```json\n{"name":"test"}\n```',
      usage: {},
    });
    const { response } = await invokeAgent(
      ctx as any,
      'default',
      'hi',
      undefined,
      undefined,
      { type: 'object' },
    );
    const body = await response.json();
    expect(body.response).toEqual({ name: 'test' });
  });

  test('falls back to raw text and warns when schema JSON parsing fails', async () => {
    const ctx = createMockCtx();
    const agent = ctx.activeAgents.get('default') as any;
    agent.generateText.mockResolvedValue({ text: 'not json', usage: {} });
    const { response } = await invokeAgent(
      ctx as any,
      'default',
      'hi',
      undefined,
      undefined,
      { type: 'object' },
    );
    const body = await response.json();
    expect(body.response).toBe('not json');
    expect(ctx.logger.warn).toHaveBeenCalledWith(
      'Failed to parse JSON response',
      expect.objectContaining({ text: 'not json' }),
    );
  });

  test('resolves a model override through the model catalog', async () => {
    const ctx = createMockCtx();
    const agent = ctx.activeAgents.get('default') as any;
    await invokeAgent(
      ctx as any,
      'default',
      'hi',
      'haiku',
      undefined,
      undefined,
    );
    expect(ctx.modelCatalog.resolveModelId).toHaveBeenCalledWith('haiku');
    expect(ctx.createBedrockModel).toHaveBeenCalledWith({
      model: 'resolved-model',
    });
    expect(agent.generateText.mock.calls[0][1]).toMatchObject({
      model: 'bedrock-model',
    });
  });

  test('filters agent tools down to the requested tool names', async () => {
    const ctx = createMockCtx();
    const agent = ctx.activeAgents.get('default') as any;
    await invokeAgent(
      ctx as any,
      'default',
      'hi',
      undefined,
      ['tool2', 'nonexistent'],
      undefined,
    );
    expect(agent.generateText.mock.calls[0][1].tools).toEqual([
      { name: 'tool2' },
    ]);
  });
});

describe('invokeAgentTool', () => {
  test('returns 404 when the agent is unknown', async () => {
    const ctx = createMockCtx();
    const res = await invokeAgentTool(ctx as any, 'ghost', 'tool1', {}, 0);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      success: false,
      error: 'Agent not found',
    });
  });

  test('falls back to a namespaced agent slug match', async () => {
    const execute = vi.fn().mockResolvedValue({ ok: true });
    const ctx = createMockCtx({
      activeAgents: new Map([['plugin:scout', { generateText: vi.fn() }]]),
      agentTools: new Map([['plugin:scout', [{ name: 'tool1', execute }]]]),
    });
    const res = await invokeAgentTool(
      ctx as any,
      'scout',
      'tool1',
      { q: 1 },
      0,
    );
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(execute).toHaveBeenCalledWith({ q: 1 });
  });

  test('returns 404 when the tool is unknown after normalization', async () => {
    const ctx = createMockCtx();
    const res = await invokeAgentTool(ctx as any, 'default', 'missing', {}, 0);
    expect(ctx.getNormalizedToolName).toHaveBeenCalledWith('missing');
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('Tool missing not found');
  });

  test('resolves tools through the normalized tool name', async () => {
    const execute = vi.fn().mockResolvedValue('done');
    const ctx = createMockCtx({
      agentTools: new Map([
        ['default', [{ name: 'normalized_name', execute }]],
      ]),
      getNormalizedToolName: vi.fn(() => 'normalized_name'),
    });
    const res = await invokeAgentTool(ctx as any, 'default', 'raw-name', {}, 0);
    expect((await res.json()).success).toBe(true);
    expect(execute).toHaveBeenCalled();
  });

  test('unwraps MCP results and reports durations', async () => {
    const execute = vi.fn().mockResolvedValue({
      content: [{ text: JSON.stringify({ success: true, data: { id: 'x' } }) }],
    });
    const ctx = createMockCtx({
      agentTools: new Map([['default', [{ name: 'tool1', execute }]]]),
    });
    const res = await invokeAgentTool(
      ctx as any,
      'default',
      'tool1',
      {},
      performance.now(),
    );
    const body = await res.json();
    expect(body.response).toEqual({ success: true, data: { id: 'x' } });
    expect(typeof body.metadata.toolDuration).toBe('number');
    expect(typeof body.metadata.totalDuration).toBe('number');
    expect(controlActions.add).not.toHaveBeenCalled();
  });

  test('records control-tool failure telemetry and rethrows', async () => {
    const execute = vi.fn().mockRejectedValue(new Error('control blew up'));
    const ctx = createMockCtx({
      agentTools: new Map([
        ['default', [{ name: 'stallionControl_doThing', execute }]],
      ]),
    });
    await expect(
      invokeAgentTool(ctx as any, 'default', 'stallionControl_doThing', {}, 0),
    ).rejects.toThrow('control blew up');
    expect(controlActions.add).toHaveBeenCalledWith(1, {
      tool: 'stallionControl_doThing',
      outcome: 'failure',
      reason: 'control blew up',
    });
  });
});

describe('invokeErrorResponse', () => {
  test('maps generic errors to 500 and logs them', async () => {
    const logger = { error: vi.fn() };
    const res = invokeErrorResponse(
      logger as any,
      'Failed to invoke agent',
      new Error('kaboom'),
    );
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, error: 'kaboom' });
    expect(logger.error).toHaveBeenCalledWith(
      'Failed to invoke agent',
      expect.objectContaining({ error: expect.any(Error) }),
    );
  });

  test('maps auth errors to 401', async () => {
    authState.isAuth = true;
    const logger = { error: vi.fn() };
    const res = invokeErrorResponse(
      logger as any,
      'Failed to invoke agent',
      new Error('unauthorized'),
    );
    expect(res.status).toBe(401);
    expect((await res.json()).success).toBe(false);
  });
});
