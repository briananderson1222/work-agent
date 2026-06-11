import { describe, expect, test, vi } from 'vitest';

vi.mock('../tool-execution-usage.js', () => ({
  recordToolExecutionUsage: vi.fn().mockResolvedValue(undefined),
}));

import { recordToolExecutionUsage } from '../tool-execution-usage.js';
import {
  createToolApprovalHooks,
  isAutoApproved,
  wrapToolWithElicitation,
} from '../tool-executor.js';

function createLogger() {
  return {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

function createHooksUnderTest(options?: {
  spec?: any;
  logger?: ReturnType<typeof createLogger>;
}) {
  const logger = options?.logger ?? createLogger();
  const spec = options?.spec ?? { name: 'Planner', prompt: 'plan' };
  const hooks = createToolApprovalHooks(
    spec,
    { defaultModel: 'model-a' } as any,
    { loadAgent: vi.fn() } as any,
    undefined,
    new Map(),
    new Map(),
    logger,
  );
  return { hooks: hooks as any, logger };
}

function createToolContext(conversationId?: string) {
  return {
    conversationId,
    context: new Map<string | symbol, unknown>(),
  };
}

describe('createToolApprovalHooks', () => {
  test('onToolStart increments the toolCallCount across invocations', async () => {
    const { hooks } = createHooksUnderTest();
    const context = createToolContext('conv-1');

    await hooks.onToolStart({ tool: { name: 'search' }, context });
    await hooks.onToolStart({ tool: { name: 'search' }, context });

    expect(context.context.get('toolCallCount')).toBe(2);
  });

  test('silent invocations (no conversationId) skip execution logging but still count', async () => {
    const { hooks, logger } = createHooksUnderTest();
    const context = createToolContext(undefined);

    await hooks.onToolStart({ tool: { name: 'search' }, context });

    expect(context.context.get('toolCallCount')).toBe(1);
    expect(logger.info).not.toHaveBeenCalled();
  });

  test('logs auto-approval state based on the agent autoApprove patterns', async () => {
    const { hooks, logger } = createHooksUnderTest({
      spec: { name: 'Planner', tools: { autoApprove: ['github_*'] } },
    });

    await hooks.onToolStart({
      tool: { name: 'github_search' },
      context: createToolContext('conv-1'),
    });
    await hooks.onToolStart({
      tool: { name: 'jira_create' },
      context: createToolContext('conv-1'),
    });

    expect(logger.info).toHaveBeenNthCalledWith(1, '[Tool] Executing', {
      toolName: 'github_search',
      isAutoApproved: true,
    });
    expect(logger.info).toHaveBeenNthCalledWith(2, '[Tool] Executing', {
      toolName: 'jira_create',
      isAutoApproved: false,
    });
  });

  test('treats a spec without tools config as having no auto-approvals', async () => {
    const { hooks, logger } = createHooksUnderTest({
      spec: { name: 'Planner' },
    });

    await hooks.onToolStart({
      tool: { name: 'anything' },
      context: createToolContext('conv-1'),
    });

    expect(logger.info).toHaveBeenCalledWith('[Tool] Executing', {
      toolName: 'anything',
      isAutoApproved: false,
    });
  });

  test('onEnd forwards the invocation to recordToolExecutionUsage with full deps', async () => {
    const { hooks, logger } = createHooksUnderTest();
    const context = createToolContext('conv-1');
    const output = { usage: { promptTokens: 1 } };
    const agent = { getMemory: () => null };

    await hooks.onEnd({ context, output, agent });

    expect(recordToolExecutionUsage).toHaveBeenCalledTimes(1);
    expect(recordToolExecutionUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        context,
        output,
        agent,
        logger,
        appConfig: expect.objectContaining({ defaultModel: 'model-a' }),
      }),
    );
  });
});

describe('isAutoApproved (re-export)', () => {
  test('escapes regex metacharacters in patterns', () => {
    // "a.b" must only match the literal tool name, not "aXb"
    expect(isAutoApproved('a.b', ['a.b'])).toBe(true);
    expect(isAutoApproved('aXb', ['a.b'])).toBe(false);
    expect(isAutoApproved('tool(1)', ['tool(1)'])).toBe(true);
  });

  test('anchors patterns to the full tool name', () => {
    expect(isAutoApproved('github_search_extra', ['github_search'])).toBe(
      false,
    );
    expect(isAutoApproved('prefix_github_search', ['github_search'])).toBe(
      false,
    );
    expect(isAutoApproved('mcp__github__search', ['mcp__github__*'])).toBe(
      true,
    );
  });
});

describe('wrapToolWithElicitation (re-export)', () => {
  const logger = createLogger();

  test('returns the original tool unwrapped when auto-approved by exact name', () => {
    const tool = { name: 'safe_tool', execute: vi.fn() } as any;
    const wrapped = wrapToolWithElicitation(
      tool,
      { tools: { autoApprove: ['safe_tool'] } } as any,
      new Map(),
      {} as any,
      logger,
    );

    expect(wrapped).toBe(tool);
  });

  test('returns the original tool when it has no execute function', () => {
    const tool = { name: 'broken_tool' } as any;
    const wrapped = wrapToolWithElicitation(
      tool,
      { tools: { autoApprove: [] } } as any,
      new Map(),
      {} as any,
      logger,
    );

    expect(wrapped).toBe(tool);
  });

  test('propagates errors from a failing tool after approval', async () => {
    const execute = vi.fn().mockRejectedValue(new Error('tool exploded'));
    const elicitation = vi.fn().mockResolvedValue(true);
    const wrapped = wrapToolWithElicitation(
      { name: 'flaky_tool', description: 'Flaky', execute } as any,
      { tools: { autoApprove: [] } } as any,
      new Map(),
      {} as any,
      logger,
    );

    await expect(
      wrapped.execute?.({ q: 'x' }, { elicitation }),
    ).rejects.toThrow('tool exploded');
    expect(elicitation).toHaveBeenCalledWith({
      type: 'tool-approval',
      toolName: 'flaky_tool',
      toolDescription: 'Flaky',
      toolArgs: { q: 'x' },
    });
  });

  test('executes directly with original args when no elicitation channel exists', async () => {
    const execute = vi.fn().mockResolvedValue({ ok: true });
    const wrapped = wrapToolWithElicitation(
      { name: 'plain_tool', execute } as any,
      { tools: { autoApprove: [] } } as any,
      new Map(),
      {} as any,
      logger,
    );
    const options = { signal: 'abc' };

    const result = await wrapped.execute?.({ a: 1 }, options);

    expect(result).toEqual({ ok: true });
    expect(execute).toHaveBeenCalledWith({ a: 1 }, options);
  });
});
