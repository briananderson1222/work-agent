import { beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('@strands-agents/sdk', () => {
  class Agent {
    static instances: Agent[] = [];
    static invokeResult: any;
    options: any;
    model: any;
    stream = vi.fn();
    invoke = vi.fn(async () => Agent.invokeResult);
    addHook = vi.fn();

    constructor(options: any) {
      this.options = options;
      this.model = options.model;
      Agent.instances.push(this);
    }
  }
  return { Agent };
});

vi.mock('../framework-model-factory.js', () => ({
  createStrandsManagedModel: vi.fn(() => ({ kind: 'managed-model' })),
}));

vi.mock('../runtime-provider-resolution.js', () => ({
  resolveManagedModelBinding: vi.fn(async () => ({
    providerConnection: { id: 'bedrock-main', type: 'bedrock' },
    modelId: 'resolved-model-id',
  })),
}));

vi.mock('../strands-agent-hooks.js', () => ({
  wireStrandsAgentHooks: vi.fn(),
}));

vi.mock('../strands-tool-loader.js', () => ({
  createStrandsFunctionTools: vi.fn((tools: any[]) =>
    tools.map((tool) => ({ functionToolFor: tool.name })),
  ),
  destroyStrandsAgentTools: vi.fn(async () => {}),
  loadStrandsTools: vi.fn(async () => []),
}));

import { Agent as MockStrandsAgent } from '@strands-agents/sdk';
import { createStrandsManagedModel } from '../framework-model-factory.js';
import { resolveManagedModelBinding } from '../runtime-provider-resolution.js';
import { StrandsFramework } from '../strands-adapter.js';
import { wireStrandsAgentHooks } from '../strands-agent-hooks.js';
import {
  createStrandsFunctionTools,
  destroyStrandsAgentTools,
  loadStrandsTools,
} from '../strands-tool-loader.js';

const FakeAgent = MockStrandsAgent as any;

// ── Strands event fixtures ─────────────────────────────

function textDelta(text: string) {
  return {
    type: 'modelStreamUpdateEvent',
    event: {
      type: 'modelContentBlockDeltaEvent',
      delta: { type: 'textDelta', text },
    },
  };
}

function reasoningDelta(text: string) {
  return {
    type: 'modelStreamUpdateEvent',
    event: {
      type: 'modelContentBlockDeltaEvent',
      delta: { type: 'reasoningContentDelta', text },
    },
  };
}

function toolUseStart(name: string, toolUseId: string) {
  return {
    type: 'modelStreamUpdateEvent',
    event: {
      type: 'modelContentBlockStartEvent',
      start: { type: 'toolUseStart', name, toolUseId },
    },
  };
}

function metadata(inputTokens: number, outputTokens: number) {
  return {
    type: 'modelStreamUpdateEvent',
    event: {
      type: 'modelMetadataEvent',
      usage: { inputTokens, outputTokens },
    },
  };
}

function messageStop(stopReason?: string) {
  return {
    type: 'modelStreamUpdateEvent',
    event: { type: 'modelMessageStopEvent', stopReason },
  };
}

function agentResultEvent(
  text: string,
  stopReason?: string,
  lastMessageContent?: any[],
) {
  return {
    type: 'agentResultEvent',
    result: {
      toString: () => text,
      stopReason,
      lastMessage: lastMessageContent
        ? { content: lastMessageContent }
        : undefined,
    },
  };
}

async function* eventStream(events: any[]) {
  for (const event of events) {
    yield event;
  }
}

async function collectChunks(iterable: AsyncIterable<any>) {
  const chunks: any[] = [];
  for await (const chunk of iterable) {
    chunks.push(chunk);
  }
  return chunks;
}

function createLogger() {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

async function createWrappedAgent(options?: { tools?: any[] }) {
  const framework = new StrandsFramework();
  const agent = await framework.createTempAgent({
    name: 'temp-agent',
    instructions: () => 'resolved instructions',
    model: { kind: 'temp-model' },
    tools: options?.tools ?? [],
  });
  const strandsAgent = FakeAgent.instances[FakeAgent.instances.length - 1];
  return { framework, agent: agent as any, strandsAgent };
}

beforeEach(() => {
  FakeAgent.instances.length = 0;
  FakeAgent.invokeResult = undefined;
  vi.clearAllMocks();
});

describe('StrandsFramework.createTempAgent', () => {
  test('resolves function instructions and wires tools through FunctionTool wrappers', async () => {
    const tools = [{ name: 'search', description: 'Search', parameters: {} }];
    const { agent, strandsAgent } = await createWrappedAgent({ tools });

    expect(strandsAgent.options.systemPrompt).toBe('resolved instructions');
    expect(strandsAgent.options.tools).toEqual([{ functionToolFor: 'search' }]);
    expect(createStrandsFunctionTools).toHaveBeenCalledWith(
      tools,
      expect.any(Set),
    );
    expect(agent.id).toBe('temp-agent');
    expect(agent.getTools()).toEqual(tools);
    expect(agent.getMemory()).toBeNull();
    expect(agent.getFullState()).toMatchObject({
      id: 'temp-agent',
      name: 'temp-agent',
      status: 'idle',
      subAgents: [],
    });
  });
});

describe('StrandsAgentWrapper.generateText', () => {
  test('returns final text, accumulated usage, and reasoning from the stream', async () => {
    const { agent, strandsAgent } = await createWrappedAgent();
    strandsAgent.stream.mockReturnValue(
      eventStream([
        textDelta('partial '),
        metadata(5, 2),
        agentResultEvent('final text', 'end_turn', [
          { type: 'reasoningBlock', reasoningText: 'because reasons' },
          { type: 'textBlock', text: 'final text' },
        ]),
      ]),
    );

    const result = await agent.generateText('hello');

    expect(result.text).toBe('final text');
    expect(result.usage).toEqual({
      promptTokens: 5,
      completionTokens: 2,
      totalTokens: 7,
    });
    expect(result.reasoning).toBe('because reasons');
  });

  test('accumulates usage across multiple metadata events', async () => {
    const { agent, strandsAgent } = await createWrappedAgent();
    strandsAgent.stream.mockReturnValue(
      eventStream([
        metadata(3, 1),
        metadata(2, 2),
        agentResultEvent('done', 'end_turn'),
      ]),
    );

    const result = await agent.generateText('hello');

    expect(result.usage).toEqual({
      promptTokens: 5,
      completionTokens: 3,
      totalTokens: 8,
    });
    expect(result.reasoning).toBeUndefined();
  });
});

describe('StrandsAgentWrapper.streamText', () => {
  test('translates strands events into the canonical chunk sequence', async () => {
    const { agent, strandsAgent } = await createWrappedAgent();
    strandsAgent.stream.mockReturnValue(
      eventStream([
        toolUseStart('search', 'tu-1'),
        textDelta('Hel'),
        textDelta('lo'),
        metadata(7, 3),
        messageStop('end_turn'),
        agentResultEvent('Hello', 'stop_sequence'),
      ]),
    );

    const result = await agent.streamText('hi');
    const chunks = await collectChunks(result.fullStream);

    expect(chunks.map((chunk) => chunk.type)).toEqual([
      'start',
      'start-step',
      'tool-call',
      'text-start',
      'text-delta',
      'text-delta',
      'usage',
      'finish',
      'text-end',
      'finish-step',
    ]);
    expect(chunks[2]).toMatchObject({ toolName: 'search', toolCallId: 'tu-1' });
    expect(chunks[4].text).toBe('Hel');
    expect(chunks[7].finishReason).toBe('end_turn');

    await expect(result.text).resolves.toBe('Hello');
    await expect(result.finishReason).resolves.toBe('stop_sequence');
    await expect(result.usage).resolves.toEqual({
      promptTokens: 7,
      completionTokens: 3,
      totalTokens: 10,
    });
    expect(agent._lastStreamUsage).toEqual({
      promptTokens: 7,
      completionTokens: 3,
    });
  });

  test('resolves accumulated text and default finish reason when no agentResultEvent arrives', async () => {
    const { agent, strandsAgent } = await createWrappedAgent();
    strandsAgent.stream.mockReturnValue(
      eventStream([textDelta('hi'), textDelta(' there')]),
    );

    const result = await agent.streamText('hi');
    await collectChunks(result.fullStream);

    await expect(result.text).resolves.toBe('hi there');
    await expect(result.finishReason).resolves.toBe('end_turn');
    await expect(result.usage).resolves.toEqual({
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    });
  });

  test('omits text boundary events when the stream produced no text deltas', async () => {
    const { agent, strandsAgent } = await createWrappedAgent();
    strandsAgent.stream.mockReturnValue(
      eventStream([reasoningDelta('thinking'), messageStop('max_tokens')]),
    );

    const result = await agent.streamText('hi');
    const chunks = await collectChunks(result.fullStream);

    expect(chunks.map((chunk) => chunk.type)).toEqual([
      'start',
      'start-step',
      'reasoning-delta',
      'finish',
      'finish-step',
    ]);
    expect(chunks[2].text).toBe('thinking');
    expect(chunks[3].finishReason).toBe('max_tokens');
  });

  test('merges per-request conversation context into the shared invocation context', async () => {
    const { agent, strandsAgent } = await createWrappedAgent();
    strandsAgent.stream.mockReturnValue(eventStream([]));
    const delegation = { mode: 'isolated-child' };

    await agent.streamText('hi', {
      conversationId: 'conv-9',
      userId: 'user-3',
      delegation,
    });

    expect(agent._invocationCtx).toMatchObject({
      agentSlug: 'temp-agent',
      conversationId: 'conv-9',
      userId: 'user-3',
      delegation,
    });
  });
});

describe('StrandsAgentWrapper.generateObject', () => {
  test('uses a structured-output temp agent when a schema is provided', async () => {
    const { agent, strandsAgent } = await createWrappedAgent();
    strandsAgent.options.systemPrompt = 'resolved instructions';
    FakeAgent.invokeResult = {
      toString: () => '{"answer":42}',
      structuredOutput: { answer: 42 },
    };
    const schema = { type: 'object' };

    const result = await agent.generateObject('give json', {
      structuredOutputSchema: schema,
    });

    const tempAgent = FakeAgent.instances[FakeAgent.instances.length - 1];
    expect(tempAgent).not.toBe(strandsAgent);
    expect(tempAgent.options).toMatchObject({
      structuredOutputSchema: schema,
      tools: [],
    });
    expect(tempAgent.invoke).toHaveBeenCalledWith('give json');
    expect(result.object).toEqual({ answer: 42 });
    expect(result.text).toBe('{"answer":42}');
  });

  test('parses fenced JSON from the plain invoke fallback', async () => {
    const { agent, strandsAgent } = await createWrappedAgent();
    strandsAgent.invoke.mockResolvedValue({
      toString: () => '```json\n{"b":2}\n```',
    });

    const result = await agent.generateObject('give json');

    expect(result.object).toEqual({ b: 2 });
  });

  test('wraps unparseable responses as raw text instead of throwing', async () => {
    const { agent, strandsAgent } = await createWrappedAgent();
    strandsAgent.invoke.mockResolvedValue({
      toString: () => 'definitely not json',
    });

    const result = await agent.generateObject('give json');

    expect(result.object).toEqual({ raw: 'definitely not json' });
    expect(result.text).toBe('definitely not json');
  });
});

describe('StrandsFramework.createAgent', () => {
  function createAgentInputs() {
    const spec = {
      name: 'Planner',
      prompt: 'x'.repeat(40),
      model: 'spec-model',
    } as any;
    const hooks = { beforeToolCall: vi.fn() };
    const config = {
      appConfig: { defaultModel: 'default-model' },
      projectHomeDir: '/tmp/home',
      listProviderConnections: () => [],
      modelCatalog: { resolveModelId: vi.fn() },
      hooks,
    } as any;
    const memoryAdapter = { marker: 'memory' };
    const opts = {
      processedPrompt: () => 'composed prompt',
      memoryAdapter,
      configLoader: {},
      mcpConfigs: new Map(),
      mcpConnectionStatus: new Map(),
      integrationMetadata: new Map(),
      toolNameMapping: new Map(),
      toolNameReverseMapping: new Map(),
      logger: createLogger(),
    } as any;
    return { spec, config, opts, hooks, memoryAdapter };
  }

  test('maps spec and config through model binding and computes fixed tokens', async () => {
    const tools = [{ name: 'search', description: 'Search', parameters: {} }];
    (loadStrandsTools as any).mockResolvedValue(tools);
    const { spec, config, opts, hooks, memoryAdapter } = createAgentInputs();
    const framework = new StrandsFramework();

    const bundle = await framework.createAgent('planner', spec, config, opts);

    expect(resolveManagedModelBinding).toHaveBeenCalledWith(spec, {
      appConfig: config.appConfig,
      listProviderConnections: config.listProviderConnections,
      modelCatalog: config.modelCatalog,
    });
    expect(createStrandsManagedModel).toHaveBeenCalledWith(
      expect.objectContaining({
        modelId: 'resolved-model-id',
        providerConnection: { id: 'bedrock-main', type: 'bedrock' },
      }),
    );

    const strandsAgent = FakeAgent.instances[0];
    expect(strandsAgent.options.systemPrompt).toBe('composed prompt');
    expect(strandsAgent.options.model).toEqual({ kind: 'managed-model' });

    expect(bundle.agent.id).toBe('planner');
    expect(bundle.tools).toEqual(tools);
    expect(bundle.memoryAdapter).toBe(memoryAdapter);
    expect(bundle.fixedTokens.systemPromptTokens).toBe(10);
    const toolsJson = JSON.stringify(
      tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      })),
    );
    expect(bundle.fixedTokens.mcpServerTokens).toBe(
      Math.ceil(toolsJson.length / 4),
    );

    expect(wireStrandsAgentHooks).toHaveBeenCalledWith(
      expect.objectContaining({
        strandsAgent,
        hooks,
        memoryAdapter,
        resolvedModel: 'resolved-model-id',
        deniedToolUseIds: expect.any(Set),
      }),
    );
  });

  test('exposes accumulated stream usage to the hook wiring', async () => {
    (loadStrandsTools as any).mockResolvedValue([]);
    const { spec, config, opts } = createAgentInputs();
    const framework = new StrandsFramework();

    const bundle = await framework.createAgent('planner', spec, config, opts);
    const wireArgs = (wireStrandsAgentHooks as any).mock.calls[0][0];

    expect(wireArgs.getLastStreamUsage()).toBeNull();

    const strandsAgent = FakeAgent.instances[0];
    strandsAgent.stream.mockReturnValue(eventStream([metadata(4, 6)]));
    const result = await (bundle.agent as any).streamText('hi');
    await collectChunks(result.fullStream);

    expect(wireArgs.getLastStreamUsage()).toEqual({
      promptTokens: 4,
      completionTokens: 6,
    });
  });
});

describe('StrandsFramework lifecycle', () => {
  test('createModel returns the managed model from the binding', async () => {
    const framework = new StrandsFramework();

    const model = await framework.createModel(
      { model: 'spec-model' } as any,
      { appConfig: { defaultModel: 'default-model' } } as any,
    );

    expect(model).toEqual({ kind: 'managed-model' });
  });

  test('destroyAgent delegates to the strands tool loader teardown', async () => {
    const framework = new StrandsFramework();

    await framework.destroyAgent('planner');

    expect(destroyStrandsAgentTools).toHaveBeenCalledWith('planner', {
      mcpClients: expect.any(Map),
      agentMcpClients: expect.any(Map),
    });
  });

  test('shutdown disconnects tracked MCP clients and tolerates failures', async () => {
    const disconnect = vi.fn().mockRejectedValue(new Error('socket gone'));
    (loadStrandsTools as any).mockImplementation(async ({ state }: any) => {
      state.mcpClients.set('client-1', { disconnect });
      return [];
    });
    const framework = new StrandsFramework();
    await framework.loadTools(
      'planner',
      { name: 'Planner' } as any,
      {
        logger: createLogger(),
      } as any,
    );

    await expect(framework.shutdown()).resolves.toBeUndefined();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
