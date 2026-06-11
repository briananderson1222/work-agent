import { beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('ai', () => ({
  jsonSchema: (s: unknown) => s,
}));

vi.mock('../../domain/config-loader.js', () => ({
  DEFAULT_SYSTEM_PROMPT: 'DEFAULT_SYSTEM_PROMPT_TEXT',
}));

const { invokeGlobalPrompt } = await import('../invoke-global.js');

function createMockCtx(overrides: Record<string, unknown> = {}) {
  const textAgent = {
    generateText: vi.fn().mockResolvedValue({
      text: 'plain answer',
      usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
      steps: [{}, {}],
    }),
  };
  const structureAgent = {
    generateObject: vi.fn().mockResolvedValue({
      object: { ok: true },
      usage: { promptTokens: 1, completionTokens: 2, totalTokens: 3 },
    }),
  };
  const framework = {
    createTempAgent: vi.fn(async (spec: { name: string }) =>
      spec.name.startsWith('invoke-structure') ? structureAgent : textAgent,
    ),
  };
  return {
    textAgent,
    structureAgent,
    framework,
    globalToolRegistry: new Map(),
    modelCatalog: {
      resolveModelId: vi.fn(async (id: string) => `resolved:${id}`),
    },
    createBedrockModel: vi.fn(
      async (spec: { model: string }) => `bedrock:${spec.model}`,
    ),
    appConfig: {
      invokeModel: 'cfg-invoke',
      structureModel: 'cfg-structure',
      defaultModel: 'cfg-default',
      systemPrompt: null as string | null,
    },
    replaceTemplateVariables: vi.fn((s: string) => `tpl(${s})`),
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('invokeGlobalPrompt', () => {
  test('throws when no invoke model is configured anywhere', async () => {
    const ctx = createMockCtx({
      appConfig: {
        invokeModel: '',
        structureModel: '',
        defaultModel: '',
        systemPrompt: null,
      },
    });
    await expect(
      invokeGlobalPrompt(ctx as any, { prompt: 'hi', schema: undefined }),
    ).rejects.toThrow('No invoke model configured');
    expect(ctx.framework.createTempAgent).not.toHaveBeenCalled();
  });

  test('uses the configured invoke model resolved through the catalog', async () => {
    const ctx = createMockCtx();
    await invokeGlobalPrompt(ctx as any, { prompt: 'hi', schema: undefined });
    expect(ctx.modelCatalog.resolveModelId).toHaveBeenCalledWith('cfg-invoke');
    expect(ctx.createBedrockModel).toHaveBeenCalledWith({
      model: 'resolved:cfg-invoke',
    });
  });

  test('an explicit model parameter overrides the configured model', async () => {
    const ctx = createMockCtx();
    await invokeGlobalPrompt(ctx as any, {
      prompt: 'hi',
      schema: undefined,
      model: 'param-model',
    });
    expect(ctx.modelCatalog.resolveModelId).toHaveBeenCalledWith('param-model');
  });

  test('passes the raw model id when no model catalog is available', async () => {
    const ctx = createMockCtx({ modelCatalog: undefined });
    await invokeGlobalPrompt(ctx as any, { prompt: 'hi', schema: undefined });
    expect(ctx.createBedrockModel).toHaveBeenCalledWith({
      model: 'cfg-invoke',
    });
  });

  test('falls back to the invoke model when no structure model is configured', async () => {
    const ctx = createMockCtx({
      appConfig: {
        invokeModel: 'cfg-invoke',
        structureModel: '',
        defaultModel: '',
        systemPrompt: null,
      },
    });
    await invokeGlobalPrompt(ctx as any, { prompt: 'hi', schema: undefined });
    const resolved = ctx.modelCatalog.resolveModelId.mock.calls.map(
      (c: unknown[]) => c[0],
    );
    expect(resolved).toEqual(['cfg-invoke', 'cfg-invoke']);
  });

  test('resolves requested tools from the global registry and drops unknown ids', async () => {
    const toolA = { name: 'a', execute: vi.fn() };
    const ctx = createMockCtx({
      globalToolRegistry: new Map([['a', toolA]]),
    });
    await invokeGlobalPrompt(ctx as any, {
      prompt: 'hi',
      schema: undefined,
      tools: ['a', 'missing'],
      maxSteps: 4,
    });
    expect(ctx.framework.createTempAgent).toHaveBeenCalledWith(
      expect.objectContaining({ tools: [toolA], maxSteps: 4 }),
    );
  });

  test('uses an explicit system prompt for the temp agent instructions', async () => {
    const ctx = createMockCtx();
    await invokeGlobalPrompt(ctx as any, {
      prompt: 'hi',
      schema: undefined,
      system: 'custom system',
    });
    expect(ctx.framework.createTempAgent).toHaveBeenCalledWith(
      expect.objectContaining({ instructions: 'custom system' }),
    );
    expect(ctx.replaceTemplateVariables).toHaveBeenCalled();
  });

  test('falls back to configured then default system prompts with template expansion', async () => {
    const configured = createMockCtx({
      appConfig: {
        invokeModel: 'cfg-invoke',
        structureModel: 'cfg-structure',
        defaultModel: '',
        systemPrompt: 'configured prompt',
      },
    });
    await invokeGlobalPrompt(configured as any, {
      prompt: 'hi',
      schema: undefined,
    });
    expect(configured.framework.createTempAgent).toHaveBeenCalledWith(
      expect.objectContaining({ instructions: 'tpl(configured prompt)' }),
    );

    const unconfigured = createMockCtx();
    await invokeGlobalPrompt(unconfigured as any, {
      prompt: 'hi',
      schema: undefined,
    });
    expect(unconfigured.framework.createTempAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        instructions: 'tpl(DEFAULT_SYSTEM_PROMPT_TEXT)',
      }),
    );
  });

  test('returns text, usage, and step count when no schema is requested', async () => {
    const ctx = createMockCtx();
    const result = await invokeGlobalPrompt(ctx as any, {
      prompt: 'hi',
      schema: undefined,
    });
    expect(result).toEqual({
      success: true,
      response: 'plain answer',
      usage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
      steps: 2,
    });
    expect(ctx.structureAgent.generateObject).not.toHaveBeenCalled();
  });

  test('reports zero steps when the text result has no steps', async () => {
    const ctx = createMockCtx();
    ctx.textAgent.generateText.mockResolvedValue({
      text: 'short',
      usage: {},
    });
    const result = await invokeGlobalPrompt(ctx as any, {
      prompt: 'hi',
      schema: undefined,
    });
    expect(result.steps).toBe(0);
  });

  test('with a schema, structures the text answer via a second agent and sums usage', async () => {
    const ctx = createMockCtx();
    const result = await invokeGlobalPrompt(ctx as any, {
      prompt: 'hi',
      schema: { type: 'object' },
    });

    // Structure agent is created tool-less and single-step
    expect(ctx.framework.createTempAgent).toHaveBeenCalledTimes(2);
    expect(ctx.framework.createTempAgent).toHaveBeenLastCalledWith(
      expect.objectContaining({ tools: [], maxSteps: 1 }),
    );
    const [structurePrompt, schema] =
      ctx.structureAgent.generateObject.mock.calls[0];
    expect(structurePrompt).toContain('plain answer');
    expect(schema).toEqual({ type: 'object' });

    expect(result).toEqual({
      success: true,
      response: { ok: true },
      usage: { promptTokens: 11, completionTokens: 22, totalTokens: 33 },
      steps: 2,
    });
  });

  test('propagates structuring failures to the caller', async () => {
    const ctx = createMockCtx();
    ctx.structureAgent.generateObject.mockRejectedValue(
      new Error('structuring failed'),
    );
    await expect(
      invokeGlobalPrompt(ctx as any, {
        prompt: 'hi',
        schema: { type: 'object' },
      }),
    ).rejects.toThrow('structuring failed');
  });
});
