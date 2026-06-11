import { describe, expect, test, vi } from 'vitest';
import type { RuntimeServiceBootstrapDeps } from '../runtime-service-bootstrap.js';
import { createRuntimeServiceBundle } from '../runtime-service-bootstrap.js';

function buildDeps(): RuntimeServiceBootstrapDeps {
  return {
    core: {
      projectHomeDir: '/tmp/project',
      port: 4123,
      logger: {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
      },
      configLoader: {
        getProjectHomeDir: () => '/tmp/project',
        loadACPConfig: vi.fn(async () => ({ connections: [] })),
        loadAppConfig: vi.fn(async () => ({})),
        updateAppConfig: vi.fn(async () => ({})),
      } as any,
      eventBus: {} as any,
    },
    agentCaches: {
      activeAgents: new Map(),
      agentMetadataMap: new Map(),
      agentSpecs: new Map(),
      agentTools: new Map(),
      memoryAdapters: new Map(),
    },
    mcpCaches: {
      mcpConfigs: new Map(),
      mcpConnectionStatus: new Map(),
      integrationMetadata: new Map(),
      toolNameMapping: new Map(),
    },
    terminal: {
      getTerminalShell: () => '/bin/zsh',
    },
    knowledge: {
      resolveVectorDbProvider: vi.fn(() => null),
      resolveEmbeddingProvider: vi.fn(() => null),
    },
    monitoring: {
      monitoringEvents: {} as any,
      persistEvent: vi.fn(async () => {}),
    },
    acp: {
      approvalRegistry: {} as any,
      usageAggregator: { get: vi.fn(() => undefined) },
    },
    voice: {
      bootstrapVoiceAgent: vi.fn(async () => {}),
    },
  };
}

describe('createRuntimeServiceBundle', () => {
  test('creates storage-backed services and exposes lifecycle entries without side-effect starts', async () => {
    const storageAdapter = { kind: 'storage' } as any;
    const terminalWsServer = { start: vi.fn(), stop: vi.fn() } as any;
    const createAgentService = vi.fn(() => ({ kind: 'agent-service' }) as any);
    const createProviderService = vi.fn(
      () => ({ kind: 'provider-service' }) as any,
    );
    const createConnectionService = vi.fn(
      () => ({ kind: 'connection-service' }) as any,
    );
    const createACPManager = vi.fn(
      () =>
        ({
          kind: 'acp-bridge',
          getStatus: () => ({}),
        }) as any,
    );

    const bundle = createRuntimeServiceBundle(buildDeps(), {
      createStorageAdapter: () => storageAdapter,
      createAgentService,
      createSkillService: () => ({ kind: 'skill-service' }) as any,
      createMcpService: () => ({ kind: 'mcp-service' }) as any,
      createLayoutService: () => ({ kind: 'layout-service' }) as any,
      createProjectService: () => ({ kind: 'project-service' }) as any,
      createProviderService,
      createKnowledgeService: () => ({ kind: 'knowledge-service' }) as any,
      createFileTreeService: () => ({ kind: 'file-tree-service' }) as any,
      createPtyAdapter: () => ({ kind: 'pty' }) as any,
      createHistoryStore: () => ({ kind: 'history' }) as any,
      createTerminalService: () => ({ kind: 'terminal-service' }) as any,
      createTerminalWsServer: () => terminalWsServer,
      createVoiceService: () => ({ kind: 'voice-service' }) as any,
      createMonitoringEmitter: () => ({ kind: 'monitoring' }) as any,
      createACPManager,
      createConnectionService,
      createFeedbackService: () => ({ kind: 'feedback-service' }) as any,
    });

    expect(createAgentService).toHaveBeenCalledWith(
      expect.anything(),
      storageAdapter,
      expect.any(Map),
      expect.any(Map),
      expect.any(Map),
      expect.anything(),
    );
    expect(createProviderService).toHaveBeenCalledWith(
      storageAdapter,
      expect.any(Function),
    );
    expect(createConnectionService).toHaveBeenCalled();
    expect(createACPManager).toHaveBeenCalled();
    expect(bundle.storageAdapter).toBe(storageAdapter);
    expect(bundle.agentService).toEqual({ kind: 'agent-service' });

    // The factory must not start the terminal WS server as a side effect —
    // the runtime drives it through the lifecycle list during initialize.
    expect(terminalWsServer.start).not.toHaveBeenCalled();
    expect(bundle.lifecycle.map((entry) => entry.name)).toEqual([
      'terminal-service',
      'terminal-ws-server',
      'voice-session-service',
      'feedback-service',
      'acp-bridge',
    ]);

    const wsEntry = bundle.lifecycle.find(
      (entry) => entry.name === 'terminal-ws-server',
    );
    await wsEntry?.start?.();
    expect(terminalWsServer.start).toHaveBeenCalledWith(4124);
    await wsEntry?.stop?.();
    expect(terminalWsServer.stop).toHaveBeenCalledTimes(1);
  });
});
