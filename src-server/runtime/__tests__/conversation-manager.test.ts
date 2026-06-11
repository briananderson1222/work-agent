import { describe, expect, test, vi } from 'vitest';
import {
  extractUserId,
  getConversationStats,
  manageConversationContext,
} from '../conversation-manager.js';

function createLogger() {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

function createAdapter(overrides: Record<string, unknown> = {}) {
  return {
    getConversation: vi.fn().mockResolvedValue(null),
    getMessages: vi.fn().mockResolvedValue([]),
    addMessage: vi.fn().mockResolvedValue(undefined),
    clearMessages: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as any;
}

function callStats(options: {
  slug?: string;
  conversationId?: string;
  memoryAdapters?: Map<string, any>;
  agentTools?: Map<string, any[]>;
  configLoader?: any;
  appConfig?: any;
}) {
  return getConversationStats(
    options.slug ?? 'planner',
    options.conversationId,
    options.memoryAdapters ?? new Map(),
    new Map(),
    options.agentTools ?? new Map(),
    options.configLoader ??
      ({
        loadAgent: vi
          .fn()
          .mockResolvedValue({ prompt: 'x'.repeat(40), model: 'spec-model' }),
      } as any),
    options.appConfig ?? ({ defaultModel: 'default-model' } as any),
    undefined,
    createLogger(),
  );
}

describe('extractUserId', () => {
  test('extracts the user id from the canonical conversation id format', () => {
    expect(extractUserId('agent:planner:user:u-42:1700000000:abc')).toBe(
      'u-42',
    );
  });

  test('returns null for malformed conversation ids', () => {
    expect(extractUserId('planner:user:u-42')).toBeNull();
    expect(extractUserId('agent:planner:u-42')).toBeNull();
    expect(extractUserId('')).toBeNull();
  });
});

describe('getConversationStats', () => {
  test('rejects empty or stringified-undefined slugs', async () => {
    await expect(callStats({ slug: '' })).rejects.toThrow('Invalid agent slug');
    await expect(callStats({ slug: 'undefined' })).rejects.toThrow(
      'Invalid agent slug',
    );
  });

  test('returns agent-level stats with computed prompt and tool tokens when no conversation id is given', async () => {
    const tools = [{ name: 't1', description: 'd1', parameters: {} }];
    const view = await callStats({
      agentTools: new Map([['planner', tools]]),
    });

    const toolsJson = JSON.stringify(
      tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      })),
    );
    expect(view).toMatchObject({
      modelId: 'spec-model',
      systemPromptTokens: 10,
      mcpServerTokens: Math.ceil(toolsJson.length / 4),
      totalTokens: 0,
      turns: 0,
    });
    expect(view).not.toHaveProperty('notFound');
  });

  test('falls back to app defaults when the agent spec cannot load', async () => {
    const view = await callStats({
      configLoader: {
        loadAgent: vi.fn().mockRejectedValue(new Error('no agent.json')),
      },
    });

    expect(view.modelId).toBe('default-model');
    expect(view.systemPromptTokens).toBe(0);
  });

  test('returns empty stats when no memory adapter is registered for the agent', async () => {
    const view = await callStats({
      conversationId: 'conv-1',
      memoryAdapters: new Map(),
    });

    expect(view.totalTokens).toBe(0);
    expect(view).not.toHaveProperty('notFound');
  });

  test('flags missing conversations with notFound', async () => {
    const adapter = createAdapter();
    const view = await callStats({
      conversationId: 'conv-missing',
      memoryAdapters: new Map([['planner', adapter]]),
    });

    expect(adapter.getConversation).toHaveBeenCalledWith('conv-missing');
    expect(view).toMatchObject({ notFound: true, totalTokens: 0 });
  });

  test('builds the view from persisted stats without re-reading messages when a breakdown exists', async () => {
    const stats = {
      inputTokens: 100,
      outputTokens: 50,
      totalTokens: 150,
      turns: 3,
      toolCalls: 2,
      estimatedCost: 0.01,
      tokenBreakdown: { userMessageTokens: 42, assistantMessageTokens: 50 },
    };
    const adapter = createAdapter({
      getConversation: vi.fn().mockResolvedValue({
        userId: 'agent:planner',
        metadata: { stats, modelStats: { 'spec-model': stats } },
      }),
    });

    const view = await callStats({
      conversationId: 'conv-1',
      memoryAdapters: new Map([['planner', adapter]]),
    });

    expect(adapter.getMessages).not.toHaveBeenCalled();
    expect(view).toMatchObject({
      conversationId: 'conv-1',
      modelId: 'spec-model',
      totalTokens: 150,
      turns: 3,
      toolCalls: 2,
      userMessageTokens: 42,
      assistantMessageTokens: 50,
      modelStats: { 'spec-model': stats },
    });
  });

  test('computes user message tokens from history when the breakdown is absent', async () => {
    const adapter = createAdapter({
      getConversation: vi.fn().mockResolvedValue({
        userId: 'agent:planner',
        metadata: {
          stats: {
            inputTokens: 10,
            outputTokens: 5,
            totalTokens: 15,
            turns: 1,
            toolCalls: 0,
            estimatedCost: 0,
          },
        },
      }),
      getMessages: vi.fn().mockResolvedValue([
        { role: 'user', parts: [{ type: 'text', text: '12345678' }] },
        { role: 'assistant', parts: [{ type: 'text', text: 'ignored' }] },
      ]),
    });

    const view = await callStats({
      conversationId: 'conv-1',
      memoryAdapters: new Map([['planner', adapter]]),
    });

    expect(adapter.getMessages).toHaveBeenCalledWith('agent:planner', 'conv-1');
    expect(view.userMessageTokens).toBe(2);
    // assistantMessageTokens falls back to outputTokens
    expect(view.assistantMessageTokens).toBe(5);
  });

  test('defaults to zeroed stats when the conversation has no metadata', async () => {
    const adapter = createAdapter({
      getConversation: vi.fn().mockResolvedValue({ userId: 'agent:planner' }),
    });

    const view = await callStats({
      conversationId: 'conv-1',
      memoryAdapters: new Map([['planner', adapter]]),
    });

    expect(view).toMatchObject({
      totalTokens: 0,
      turns: 0,
      toolCalls: 0,
      estimatedCost: 0,
      userMessageTokens: 0,
    });
  });
});

describe('manageConversationContext', () => {
  test('throws when no adapter is registered for the agent', async () => {
    await expect(
      manageConversationContext(
        'ghost',
        'conv-1',
        'clear-history',
        undefined,
        new Map(),
      ),
    ).rejects.toThrow('Agent not found');
  });

  test('add-system-message requires content', async () => {
    const adapter = createAdapter();

    await expect(
      manageConversationContext(
        'planner',
        'conv-1',
        'add-system-message',
        undefined,
        new Map([['planner', adapter]]),
      ),
    ).rejects.toThrow('content is required for add-system-message');
    expect(adapter.addMessage).not.toHaveBeenCalled();
  });

  test('add-system-message stores a prefixed user message under the agent user', async () => {
    const adapter = createAdapter();

    const result = await manageConversationContext(
      'planner',
      'conv-1',
      'add-system-message',
      'deploy finished',
      new Map([['planner', adapter]]),
    );

    expect(result).toEqual({ success: true, message: 'System event added' });
    expect(adapter.addMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        id: expect.any(String),
        role: 'user',
        parts: [{ type: 'text', text: '[SYSTEM_EVENT] deploy finished' }],
      }),
      'agent:planner',
      'conv-1',
    );
  });

  test('clear-history clears messages for the agent conversation', async () => {
    const adapter = createAdapter();

    const result = await manageConversationContext(
      'planner',
      'conv-1',
      'clear-history',
      undefined,
      new Map([['planner', adapter]]),
    );

    expect(result).toEqual({
      success: true,
      message: 'Conversation history cleared',
    });
    expect(adapter.clearMessages).toHaveBeenCalledWith(
      'agent:planner',
      'conv-1',
    );
  });

  test('rejects unknown actions', async () => {
    await expect(
      manageConversationContext(
        'planner',
        'conv-1',
        'nuke-everything',
        undefined,
        new Map([['planner', createAdapter()]]),
      ),
    ).rejects.toThrow('Unknown action: nuke-everything');
  });
});
