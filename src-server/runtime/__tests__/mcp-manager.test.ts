import { describe, expect, test, vi } from 'vitest';

const { state } = vi.hoisted(() => {
  class FakeClient {
    private listeners = new Map<string, Array<(...args: any[]) => void>>();

    on(event: string, cb: (...args: any[]) => void) {
      const arr = this.listeners.get(event) ?? [];
      arr.push(cb);
      this.listeners.set(event, arr);
    }

    emit(event: string, ...args: any[]) {
      for (const cb of this.listeners.get(event) ?? []) cb(...args);
    }
  }

  return {
    state: {
      instances: [] as any[],
      tools: [] as any[],
      getToolsError: null as Error | null,
      FakeClient,
    },
  };
});

vi.mock('@voltagent/core', () => {
  class MCPConfiguration {
    options: any;
    clients: Record<string, any> = {};
    disconnect = vi.fn(async () => {});

    constructor(options: any) {
      this.options = options;
      for (const id of Object.keys(options.servers ?? {})) {
        this.clients[id] = new state.FakeClient();
      }
      state.instances.push(this);
    }

    async getClients() {
      return this.clients;
    }

    async getTools() {
      if (state.getToolsError) throw state.getToolsError;
      return state.tools;
    }
  }

  return { MCPConfiguration };
});

import {
  createMCPServerConfig,
  createMCPTools,
  loadAgentTools,
  releaseMCPRef,
  wrapDelegationAwareTools,
} from '../mcp-manager.js';

function makeLogger() {
  return { debug: vi.fn(), info: vi.fn(), error: vi.fn(), warn: vi.fn() };
}

function makeMaps() {
  return {
    mcpConfigs: new Map<string, any>(),
    mcpConnectionStatus: new Map<
      string,
      { connected: boolean; error?: string }
    >(),
    integrationMetadata: new Map<
      string,
      { type: string; transport?: string; toolCount?: number }
    >(),
    toolNameMapping: new Map<string, any>(),
    toolNameReverseMapping: new Map<string, string>(),
  };
}

async function connect(
  agentSlug: string,
  toolId: string,
  maps: ReturnType<typeof makeMaps>,
  logger = makeLogger(),
  toolDef: any = { id: toolId, kind: 'mcp', transport: 'stdio', command: 'x' },
) {
  return createMCPTools(
    agentSlug,
    toolId,
    toolDef,
    maps.mcpConfigs,
    maps.mcpConnectionStatus,
    maps.integrationMetadata,
    maps.toolNameMapping,
    maps.toolNameReverseMapping,
    logger,
  );
}

describe('createMCPServerConfig', () => {
  test('maps stdio transport with command, args, env and timeout', () => {
    const config = createMCPServerConfig({
      id: 't',
      kind: 'mcp',
      transport: 'stdio',
      command: 'npx',
      args: ['server', './'],
      env: { KEY: 'val' },
      timeouts: { startupMs: 5000 },
    } as any);

    expect(config).toEqual({
      type: 'stdio',
      command: 'npx',
      args: ['server', process.cwd()],
      env: { KEY: 'val' },
      timeout: 5000,
    });
  });

  test('resolvedEnv overrides toolDef.env', () => {
    const config = createMCPServerConfig(
      {
        id: 't',
        kind: 'mcp',
        transport: 'process',
        command: 'run',
        env: { KEY: 'original' },
      } as any,
      { KEY: 'resolved' },
    );

    expect(config.env).toEqual({ KEY: 'resolved' });
  });

  test('maps ws transport to streamable-http and tcp to http', () => {
    const ws = createMCPServerConfig({
      id: 't',
      kind: 'mcp',
      transport: 'ws',
      endpoint: 'http://localhost:1234/mcp',
    } as any);
    expect(ws).toEqual({
      type: 'streamable-http',
      url: 'http://localhost:1234/mcp',
      timeout: undefined,
    });

    const tcp = createMCPServerConfig({
      id: 't',
      kind: 'mcp',
      transport: 'tcp',
      endpoint: 'http://localhost:9999',
    } as any);
    expect(tcp).toEqual({
      type: 'http',
      url: 'http://localhost:9999',
      timeout: undefined,
    });
  });

  test('throws on unsupported transport', () => {
    expect(() =>
      createMCPServerConfig({ id: 't', kind: 'mcp', transport: 'sse' } as any),
    ).toThrow('Unsupported transport: sse');
  });
});

describe('createMCPTools', () => {
  test('connects, normalizes tools, and records status + metadata', async () => {
    state.getToolsError = null;
    state.tools = [{ name: 'my-server_tool_name', execute: vi.fn() }];
    const maps = makeMaps();
    const logger = makeLogger();

    const tools = await connect('agent-a', 'lifecycle-server', maps, logger);

    expect(tools).toEqual([
      expect.objectContaining({ name: 'myServer_toolName' }),
    ]);
    expect(maps.mcpConnectionStatus.get('lifecycle-server')).toEqual({
      connected: true,
    });
    expect(maps.integrationMetadata.get('lifecycle-server')).toEqual({
      type: 'mcp',
      transport: 'stdio',
      toolCount: 1,
    });
    expect(maps.mcpConfigs.has('lifecycle-server')).toBe(true);
    expect(logger.info).toHaveBeenCalledWith(
      'MCP tools loaded',
      expect.objectContaining({ tool: 'lifecycle-server', count: 1 }),
    );
  });

  test('reuses an existing config instead of reconnecting', async () => {
    state.getToolsError = null;
    state.tools = [{ name: 'srv_tool', execute: vi.fn() }];
    const maps = makeMaps();
    const before = state.instances.length;

    await connect('agent-a', 'reuse-server', maps);
    await connect('agent-b', 'reuse-server', maps);

    expect(state.instances.length).toBe(before + 1);
    expect(maps.mcpConfigs.size).toBe(1);
  });

  test('tracks client connect/disconnect/error events in status map', async () => {
    state.getToolsError = null;
    state.tools = [];
    const maps = makeMaps();

    await connect('agent-a', 'eventful-server', maps);
    const config = maps.mcpConfigs.get('eventful-server');
    const client = config.clients['eventful-server'];

    client.emit('disconnect');
    expect(maps.mcpConnectionStatus.get('eventful-server')).toEqual({
      connected: false,
    });

    client.emit('error', new Error('boom'));
    expect(maps.mcpConnectionStatus.get('eventful-server')).toEqual({
      connected: false,
      error: 'boom',
    });

    client.emit('connect');
    expect(maps.mcpConnectionStatus.get('eventful-server')).toEqual({
      connected: true,
    });
  });

  test('propagates connection failure and does not mark connected', async () => {
    state.getToolsError = new Error('connect refused');
    state.tools = [];
    const maps = makeMaps();
    const before = state.instances.length;

    await expect(connect('agent-a', 'broken-server', maps)).rejects.toThrow(
      'connect refused',
    );
    expect(maps.mcpConnectionStatus.get('broken-server')).toBeUndefined();
    expect(maps.integrationMetadata.has('broken-server')).toBe(false);
    // The broken config is disconnected and evicted instead of staying cached
    expect(state.instances[before].disconnect).toHaveBeenCalledTimes(1);
    expect(maps.mcpConfigs.has('broken-server')).toBe(false);
    state.getToolsError = null;
  });

  test('getTools failure evicts the config and releases the ref so retries reconnect', async () => {
    state.getToolsError = new Error('server not ready');
    state.tools = [];
    const maps = makeMaps();
    const before = state.instances.length;

    await expect(connect('agent-a', 'retry-server', maps)).rejects.toThrow(
      'server not ready',
    );
    expect(maps.mcpConfigs.has('retry-server')).toBe(false);

    // Retry after the server recovers builds a fresh config and succeeds
    state.getToolsError = null;
    state.tools = [{ name: 'retry-server_tool', execute: vi.fn() }];
    const tools = await connect('agent-b', 'retry-server', maps);
    expect(tools).toHaveLength(1);
    expect(state.instances.length).toBe(before + 2);
    expect(maps.mcpConnectionStatus.get('retry-server')).toEqual({
      connected: true,
    });

    // agent-a's ref from the failed attempt was released: releasing agent-b
    // alone tears the connection down instead of leaking on a ghost ref.
    const config = maps.mcpConfigs.get('retry-server');
    await releaseMCPRef(
      'agent-b',
      'retry-server',
      maps.mcpConfigs,
      maps.mcpConnectionStatus,
      maps.integrationMetadata,
    );
    expect(config.disconnect).toHaveBeenCalledTimes(1);
    expect(maps.mcpConfigs.has('retry-server')).toBe(false);
  });
});

describe('releaseMCPRef', () => {
  test('keeps the connection while other agents still reference it', async () => {
    state.getToolsError = null;
    state.tools = [];
    const maps = makeMaps();

    await connect('agent-a', 'shared-server', maps);
    await connect('agent-b', 'shared-server', maps);
    const config = maps.mcpConfigs.get('shared-server');

    await releaseMCPRef(
      'agent-a',
      'shared-server',
      maps.mcpConfigs,
      maps.mcpConnectionStatus,
      maps.integrationMetadata,
    );

    expect(config.disconnect).not.toHaveBeenCalled();
    expect(maps.mcpConfigs.has('shared-server')).toBe(true);
    expect(maps.mcpConnectionStatus.has('shared-server')).toBe(true);

    await releaseMCPRef(
      'agent-b',
      'shared-server',
      maps.mcpConfigs,
      maps.mcpConnectionStatus,
      maps.integrationMetadata,
    );

    expect(config.disconnect).toHaveBeenCalledTimes(1);
    expect(maps.mcpConfigs.has('shared-server')).toBe(false);
    expect(maps.mcpConnectionStatus.has('shared-server')).toBe(false);
    expect(maps.integrationMetadata.has('shared-server')).toBe(false);
  });

  test('swallows disconnect failures (best-effort cleanup)', async () => {
    state.getToolsError = null;
    state.tools = [];
    const maps = makeMaps();

    await connect('agent-a', 'flaky-server', maps);
    const config = maps.mcpConfigs.get('flaky-server');
    config.disconnect.mockRejectedValueOnce(new Error('already dead'));

    await expect(
      releaseMCPRef(
        'agent-a',
        'flaky-server',
        maps.mcpConfigs,
        maps.mcpConnectionStatus,
        maps.integrationMetadata,
      ),
    ).resolves.toBeUndefined();
    expect(maps.mcpConfigs.has('flaky-server')).toBe(false);
  });

  test('is a no-op for unknown toolIds', async () => {
    const maps = makeMaps();
    await expect(
      releaseMCPRef(
        'agent-a',
        'never-connected',
        maps.mcpConfigs,
        maps.mcpConnectionStatus,
        maps.integrationMetadata,
      ),
    ).resolves.toBeUndefined();
  });
});

describe('loadAgentTools', () => {
  function load(
    spec: any,
    maps: ReturnType<typeof makeMaps>,
    configLoader: any,
    logger = makeLogger(),
  ) {
    return loadAgentTools(
      'agent-a',
      spec,
      configLoader,
      maps.mcpConfigs,
      maps.mcpConnectionStatus,
      maps.integrationMetadata,
      maps.toolNameMapping,
      maps.toolNameReverseMapping,
      logger,
    );
  }

  test('returns empty list when spec has no MCP servers', async () => {
    const maps = makeMaps();
    const configLoader = { loadIntegration: vi.fn() };

    expect(
      await load({ slug: 'agent-a', tools: {} }, maps, configLoader),
    ).toEqual([]);
    expect(configLoader.loadIntegration).not.toHaveBeenCalled();
  });

  test('loads MCP tools from the catalog', async () => {
    state.getToolsError = null;
    state.tools = [{ name: 'cat-server_do_thing', execute: vi.fn() }];
    const maps = makeMaps();
    const configLoader = {
      loadIntegration: vi.fn().mockResolvedValue({
        id: 'cat-server',
        kind: 'mcp',
        transport: 'stdio',
        command: 'run',
      }),
    };

    const tools = await load(
      { slug: 'agent-a', tools: { mcpServers: ['cat-server'] } },
      maps,
      configLoader,
    );

    expect(configLoader.loadIntegration).toHaveBeenCalledWith('cat-server');
    expect(tools).toEqual([
      expect.objectContaining({ name: 'catServer_doThing' }),
    ]);
  });

  test('logs and skips entries that fail to load, keeping the rest', async () => {
    state.getToolsError = null;
    state.tools = [{ name: 'good-server_tool', execute: vi.fn() }];
    const maps = makeMaps();
    const logger = makeLogger();
    const configLoader = {
      loadIntegration: vi.fn().mockImplementation(async (id: string) => {
        if (id === 'bad-server') throw new Error('not found');
        return { id, kind: 'mcp', transport: 'stdio', command: 'run' };
      }),
    };

    const tools = await load(
      { slug: 'agent-a', tools: { mcpServers: ['bad-server', 'good-server'] } },
      maps,
      configLoader,
      logger,
    );

    expect(tools).toHaveLength(1);
    expect(logger.error).toHaveBeenCalledWith(
      'Failed to load tool',
      expect.objectContaining({ toolId: 'bad-server' }),
    );
  });

  test('applies the available pattern filter', async () => {
    state.getToolsError = null;
    state.tools = [
      { name: 'filter-server_keep_me', execute: vi.fn() },
      { name: 'filter-server_drop_me', execute: vi.fn() },
    ];
    const maps = makeMaps();
    const configLoader = {
      loadIntegration: vi.fn().mockResolvedValue({
        id: 'filter-server',
        kind: 'mcp',
        transport: 'stdio',
        command: 'run',
      }),
    };

    const tools = await load(
      {
        slug: 'agent-a',
        tools: {
          mcpServers: ['filter-server'],
          available: ['filterServer_keepMe'],
        },
      },
      maps,
      configLoader,
    );

    expect(tools.map((t) => t.name)).toEqual(['filterServer_keepMe']);
  });

  test('loads builtin tools and records builtin metadata', async () => {
    const maps = makeMaps();
    const configLoader = {
      loadIntegration: vi.fn().mockResolvedValue({
        id: 'http-tool',
        kind: 'builtin',
        builtinPolicy: { name: 'stallion_http_request' },
      }),
    };

    const tools = await load(
      { slug: 'agent-a', tools: { mcpServers: ['http-tool'] } },
      maps,
      configLoader,
    );

    expect(tools).toHaveLength(1);
    expect(maps.mcpConnectionStatus.get('http-tool')).toEqual({
      connected: true,
    });
    expect(maps.integrationMetadata.get('http-tool')).toEqual({
      type: 'builtin',
      toolCount: 1,
    });
  });
});

describe('wrapDelegationAwareTools', () => {
  const spec: any = { slug: 'parent', name: 'Parent' };

  test('returns tools unchanged for non stallion-control toolIds', () => {
    const tools = [{ name: 'other_tool', execute: vi.fn() }] as any[];
    expect(
      wrapDelegationAwareTools(tools, {
        agentSlug: 'parent',
        spec,
        toolId: 'other-server',
      }),
    ).toBe(tools);
  });

  test('leaves unrelated stallion-control tools unwrapped', () => {
    const tool = { name: 'stallion-control_list_agents', execute: vi.fn() };
    const [wrapped] = wrapDelegationAwareTools([tool] as any[], {
      agentSlug: 'parent',
      spec,
      toolId: 'stallion-control',
    });
    expect(wrapped).toBe(tool);
  });

  test('send_message gains delegation context and userId fallback', async () => {
    const execute = vi.fn().mockResolvedValue('ok');
    const tool = { name: 'stallion-control_send_message', execute };
    const [wrapped] = wrapDelegationAwareTools([tool] as any[], {
      agentSlug: 'parent',
      spec,
      toolId: 'stallion-control',
    });

    await wrapped.execute!({ message: 'hi' }, {
      conversationId: 'conv-1',
      userId: 'user-1',
    } as any);

    const [args] = execute.mock.calls[0];
    expect(args._userId).toBe('user-1');
    expect(args._delegation).toMatchObject({
      mode: 'isolated-child',
      depth: 1,
      parentAgentSlug: 'parent',
      parentConversationId: 'conv-1',
    });
  });

  test('send_message keeps explicit conversationId without userId fallback', async () => {
    const execute = vi.fn().mockResolvedValue('ok');
    const tool = { name: 'stallion-control_send_message', execute };
    const [wrapped] = wrapDelegationAwareTools([tool] as any[], {
      agentSlug: 'parent',
      spec,
      toolId: 'stallion-control',
    });

    await wrapped.execute!({ message: 'hi', conversationId: 'child-conv' }, {
      userId: 'user-1',
    } as any);

    const [args] = execute.mock.calls[0];
    expect(args._userId).toBeUndefined();
    expect(args._delegation).toBeUndefined();
  });

  test('playbook tools gain agent source context', async () => {
    const execute = vi.fn().mockResolvedValue('ok');
    const tool = { name: 'stallion-control_create_playbook', execute };
    const [wrapped] = wrapDelegationAwareTools([tool] as any[], {
      agentSlug: 'parent',
      spec,
      toolId: 'stallion-control',
    });

    await wrapped.execute!({ title: 'p' }, { conversationId: 'conv-9' } as any);

    const [args] = execute.mock.calls[0];
    expect(args._sourceContext).toEqual({
      kind: 'agent',
      agentSlug: 'parent',
      conversationId: 'conv-9',
    });
  });

  test('throws a clear error when the inner tool has no execute', async () => {
    const tool = { name: 'stallion-control_send_message' };
    const [wrapped] = wrapDelegationAwareTools([tool] as any[], {
      agentSlug: 'parent',
      spec,
      toolId: 'stallion-control',
    });

    await expect(wrapped.execute!({}, {} as any)).rejects.toThrow(
      'does not have an execute method',
    );
  });
});
