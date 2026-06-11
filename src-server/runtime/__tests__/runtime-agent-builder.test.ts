import { describe, expect, test, vi } from 'vitest';

vi.mock('../../adapters/file/memory-adapter.js', () => ({
  FileMemoryAdapter: class {
    options: any;
    constructor(options: any) {
      this.options = options;
    }
  },
}));

vi.mock('../../services/approval-guardian.js', () => ({
  ApprovalGuardianService: class {
    options: any;
    constructor(options: any) {
      this.options = options;
    }
  },
}));

vi.mock('../agent-hooks.js', () => ({
  createAgentHooks: vi.fn(() => ({ marker: 'agent-hooks' })),
}));

import { createAgentHooks } from '../agent-hooks.js';
import { buildRuntimeAgentInstance } from '../runtime-agent-builder.js';

function createContext(overrides: Record<string, unknown> = {}) {
  const spec = {
    name: 'Planner',
    prompt: 'Agent prompt',
    skills: ['skill-a'],
  };
  const bundle = {
    agent: { id: 'planner-agent' },
    tools: [{ name: 'tool-a' }, { name: 'tool-b' }],
    memoryAdapter: { marker: 'bundle-memory' },
    fixedTokens: { systemPromptTokens: 10, mcpServerTokens: 5 },
  };
  const context = {
    agentSlug: 'planner',
    appConfig: { systemPrompt: 'Global prompt' },
    configLoader: {
      loadAgent: vi.fn().mockResolvedValue(spec),
      getProjectHomeDir: () => '/tmp/project-home',
    },
    framework: { createAgent: vi.fn().mockResolvedValue(bundle) },
    skillService: {
      getSkillCatalogPrompt: vi.fn(() => 'SKILL CATALOG'),
      getSkillTool: vi.fn(() => undefined),
    },
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    modelCatalog: undefined,
    usageAggregator: { marker: 'usage' },
    listProviderConnections: () => [],
    approvalRegistry: { marker: 'approvals' },
    mcpConfigs: new Map(),
    mcpConnectionStatus: new Map(),
    integrationMetadata: new Map(),
    toolNameMapping: new Map(),
    toolNameReverseMapping: new Map(),
    memoryAdapters: new Map(),
    agentFixedTokens: new Map(),
    agentTools: new Map(),
    globalToolRegistry: new Map(),
    agentHooksMap: new Map(),
    agentSpecs: new Map(),
    replaceTemplateVariables: vi.fn((text: string) => `[${text}]`),
    ...overrides,
  } as any;
  return { context, spec, bundle };
}

describe('buildRuntimeAgentInstance', () => {
  test('loads the spec and records it in the agentSpecs map', async () => {
    const { context, spec } = createContext();

    await buildRuntimeAgentInstance(context);

    expect(context.configLoader.loadAgent).toHaveBeenCalledWith('planner');
    expect(context.agentSpecs.get('planner')).toBe(spec);
  });

  test('composes instructions from system prompt, agent prompt, and skill catalog', async () => {
    const { context } = createContext();

    await buildRuntimeAgentInstance(context);

    const opts = context.framework.createAgent.mock.calls[0][3];
    expect(typeof opts.processedPrompt).toBe('function');
    // Template variables applied to prompts but not to the skill catalog
    expect(opts.processedPrompt()).toBe(
      '[Global prompt]\n\n[Agent prompt]\n\nSKILL CATALOG',
    );
    expect(context.skillService.getSkillCatalogPrompt).toHaveBeenCalledWith([
      'skill-a',
    ]);
  });

  test('omits empty instruction sections', async () => {
    const { context } = createContext({
      appConfig: {},
      skillService: {
        getSkillCatalogPrompt: vi.fn(() => ''),
        getSkillTool: vi.fn(() => undefined),
      },
    });

    await buildRuntimeAgentInstance(context);

    const opts = context.framework.createAgent.mock.calls[0][3];
    expect(opts.processedPrompt()).toBe('[Agent prompt]');
  });

  test('passes hooks from createAgentHooks into the framework config', async () => {
    const { context, spec } = createContext();

    await buildRuntimeAgentInstance(context);

    expect(createAgentHooks).toHaveBeenCalledWith(
      expect.objectContaining({
        spec,
        appConfig: context.appConfig,
        approvalRegistry: context.approvalRegistry,
        toolNameMapping: context.toolNameMapping,
      }),
    );
    const config = context.framework.createAgent.mock.calls[0][2];
    expect(config.hooks).toEqual({ marker: 'agent-hooks' });
    expect(config.projectHomeDir).toBe('/tmp/project-home');
  });

  test('creates the memory adapter with the project home dir and usage aggregator', async () => {
    const { context } = createContext();

    await buildRuntimeAgentInstance(context);

    const opts = context.framework.createAgent.mock.calls[0][3];
    expect(opts.memoryAdapter.options).toEqual({
      projectHomeDir: '/tmp/project-home',
      usageAggregator: context.usageAggregator,
    });
  });

  test('registers bundle artifacts in the runtime maps', async () => {
    const { context, bundle } = createContext();

    await buildRuntimeAgentInstance(context);

    expect(context.memoryAdapters.get('planner')).toBe(bundle.memoryAdapter);
    expect(context.agentFixedTokens.get('planner')).toBe(bundle.fixedTokens);
    expect(context.agentHooksMap.get('planner')).toEqual({
      marker: 'agent-hooks',
    });
    expect(context.agentTools.get('planner')).toEqual([
      { name: 'tool-a' },
      { name: 'tool-b' },
    ]);
    expect(context.globalToolRegistry.get('tool-a')).toEqual({
      name: 'tool-a',
    });
    expect(context.globalToolRegistry.get('tool-b')).toEqual({
      name: 'tool-b',
    });
  });

  test('appends the skill tool when the skill service provides one', async () => {
    const skillTool = { name: 'skill_lookup' };
    const { context } = createContext({
      skillService: {
        getSkillCatalogPrompt: vi.fn(() => 'SKILL CATALOG'),
        getSkillTool: vi.fn(() => skillTool),
      },
    });

    await buildRuntimeAgentInstance(context);

    expect(context.agentTools.get('planner')).toContain(skillTool);
    expect(context.globalToolRegistry.get('skill_lookup')).toBe(skillTool);
  });

  test('does not overwrite existing global tool registry entries', async () => {
    const existing = { name: 'tool-a', marker: 'existing' };
    const { context } = createContext();
    context.globalToolRegistry.set('tool-a', existing);

    await buildRuntimeAgentInstance(context);

    expect(context.globalToolRegistry.get('tool-a')).toBe(existing);
  });

  test('returns the raw framework agent when the wrapper exposes one', async () => {
    const raw = { marker: 'raw-agent' };
    const { context } = createContext();
    context.framework.createAgent.mockResolvedValue({
      agent: { id: 'wrapped', raw },
      tools: [],
      memoryAdapter: {},
      fixedTokens: { systemPromptTokens: 0, mcpServerTokens: 0 },
    });

    const agent = await buildRuntimeAgentInstance(context);

    expect(agent).toBe(raw);
  });

  test('returns the bundle agent directly when no raw agent exists', async () => {
    const { context, bundle } = createContext();

    const agent = await buildRuntimeAgentInstance(context);

    expect(agent).toBe(bundle.agent);
  });

  test('propagates spec load failures without partial registration', async () => {
    const { context } = createContext();
    context.configLoader.loadAgent.mockRejectedValue(
      new Error('agent.json missing'),
    );

    await expect(buildRuntimeAgentInstance(context)).rejects.toThrow(
      'agent.json missing',
    );
    expect(context.agentSpecs.size).toBe(0);
    expect(context.memoryAdapters.size).toBe(0);
    expect(context.agentTools.size).toBe(0);
  });

  test('logs initialization with the runtime falling back to voltagent', async () => {
    const { context } = createContext();

    await buildRuntimeAgentInstance(context);

    expect(context.logger.info).toHaveBeenCalledWith('[Agent Initialized]', {
      agent: 'planner',
      runtime: 'voltagent',
      systemPromptTokens: 10,
      mcpServerTokens: 5,
      totalFixedTokens: 15,
    });
  });

  test('logs the configured runtime when one is set', async () => {
    const { context } = createContext({
      appConfig: { systemPrompt: 'Global prompt', runtime: 'strands' },
    });

    await buildRuntimeAgentInstance(context);

    expect(context.logger.info).toHaveBeenCalledWith(
      '[Agent Initialized]',
      expect.objectContaining({ runtime: 'strands' }),
    );
  });
});
