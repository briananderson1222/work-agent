import type { EventEmitter } from 'node:events';
import type { AgentSpec } from '@stallion-ai/contracts/agent';
import type { Agent, MCPConfiguration, Tool } from '@voltagent/core';
import { FileMemoryAdapter } from '../adapters/file/memory-adapter.js';
import { FileTerminalHistoryStore } from '../adapters/file-terminal-history-store.js';
import { NodePtyAdapter } from '../adapters/node-pty-adapter.js';
import type { UsageAggregator } from '../analytics/usage-aggregator.js';
import type { ConfigLoader } from '../domain/config-loader.js';
import { FileStorageAdapter } from '../domain/file-storage-adapter.js';
import { MonitoringEmitter } from '../monitoring/emitter.js';
import type { MonitoringEvent } from '../monitoring/schema.js';
import type {
  IEmbeddingProvider,
  IVectorDbProvider,
} from '../providers/model-provider-types.js';
import { createProviderAdapterRegistry } from '../providers/registry.js';
import { ACPManager } from '../services/acp-bridge.js';
import type { AgentMetadata } from '../services/agent-service.js';
import { AgentService } from '../services/agent-service.js';
import type { ApprovalRegistry } from '../services/approval-registry.js';
import { ConnectionService } from '../services/connection-service.js';
import type { EventBus } from '../services/event-bus.js';
import { FeedbackService } from '../services/feedback-service.js';
import { FileTreeService } from '../services/file-tree-service.js';
import { KnowledgeService } from '../services/knowledge-service.js';
import { LayoutService } from '../services/layout-service.js';
import { MCPService } from '../services/mcp-service.js';
import { ProjectService } from '../services/project-service.js';
import { ProposedChangeService } from '../services/proposed-change-service.js';
import { ProviderService } from '../services/provider-service.js';
import { SkillService } from '../services/skill-service.js';
import { TerminalService } from '../services/terminal-service.js';
import { TerminalWebSocketServer } from '../services/terminal-ws-server.js';
import type { Logger } from '../utils/logger.js';
import { NovaSonicProvider } from '../voice/providers/nova-sonic.js';
import { VoiceSessionService } from '../voice/voice-session.js';
import type { ServiceLifecycle } from './service-lifecycle.js';

type ToolNameMapping = Map<
  string,
  {
    original: string;
    normalized: string;
    server: string | null;
    tool: string;
  }
>;

/**
 * Late-bound accessor for the UsageAggregator.
 *
 * The aggregator is created during `initialize()` — after the service bundle
 * is constructed — so services that record usage receive this accessor
 * instead of the instance. Eager construction is not possible without
 * reordering startup (the aggregator needs the loaded app config).
 */
export interface UsageAggregatorAccessor {
  get(): UsageAggregator | undefined;
}

/** Identity, paths, logging, config, and the server-internal event bus. */
export interface RuntimeBootstrapCoreDeps {
  projectHomeDir: string;
  port: number;
  logger: Logger;
  configLoader: ConfigLoader;
  eventBus: EventBus;
}

/** Shared runtime caches for loaded agents (owned by StallionRuntime). */
export interface AgentRuntimeCaches {
  activeAgents: Map<string, Agent>;
  agentMetadataMap: Map<string, AgentMetadata>;
  agentSpecs: Map<string, AgentSpec>;
  agentTools: Map<string, Tool<any>[]>;
  memoryAdapters: Map<string, FileMemoryAdapter>;
}

/** Shared runtime caches for MCP connections (owned by StallionRuntime). */
export interface McpRuntimeCaches {
  mcpConfigs: Map<string, MCPConfiguration>;
  mcpConnectionStatus: Map<string, { connected: boolean; error?: string }>;
  integrationMetadata: Map<
    string,
    { type: string; transport?: string; toolCount?: number }
  >;
  toolNameMapping: ToolNameMapping;
}

export interface TerminalRuntimeDeps {
  getTerminalShell: () => string | undefined;
}

export interface KnowledgeRuntimeDeps {
  resolveVectorDbProvider: () => IVectorDbProvider | null;
  resolveEmbeddingProvider: () => IEmbeddingProvider | null;
}

export interface MonitoringRuntimeDeps {
  monitoringEvents: EventEmitter;
  persistEvent: (event: MonitoringEvent) => Promise<void>;
}

export interface AcpRuntimeDeps {
  approvalRegistry: ApprovalRegistry;
  usageAggregator: UsageAggregatorAccessor;
}

export interface VoiceRuntimeDeps {
  bootstrapVoiceAgent: () => Promise<void>;
}

/**
 * Typed dependency slices for the runtime service bundle. Each service is
 * constructed from the slice(s) it actually needs rather than a flat
 * ~25-field context object.
 */
export interface RuntimeServiceBootstrapDeps {
  core: RuntimeBootstrapCoreDeps;
  agentCaches: AgentRuntimeCaches;
  mcpCaches: McpRuntimeCaches;
  terminal: TerminalRuntimeDeps;
  knowledge: KnowledgeRuntimeDeps;
  monitoring: MonitoringRuntimeDeps;
  acp: AcpRuntimeDeps;
  voice: VoiceRuntimeDeps;
}

interface RuntimeServiceBootstrapFactories {
  createStorageAdapter?: (projectHomeDir: string) => FileStorageAdapter;
  createAgentService?: (
    configLoader: ConfigLoader,
    storageAdapter: FileStorageAdapter,
    activeAgents: Map<string, Agent>,
    agentMetadataMap: Map<string, AgentMetadata>,
    agentSpecs: Map<string, AgentSpec>,
    logger: Logger,
  ) => AgentService;
  createSkillService?: (
    configLoader: ConfigLoader,
    logger: Logger,
  ) => SkillService;
  createMcpService?: (
    configLoader: ConfigLoader,
    mcpConfigs: Map<string, MCPConfiguration>,
    mcpConnectionStatus: Map<string, { connected: boolean; error?: string }>,
    integrationMetadata: Map<
      string,
      { type: string; transport?: string; toolCount?: number }
    >,
    agentTools: Map<string, Tool<any>[]>,
    toolNameMapping: ToolNameMapping,
    logger: Logger,
  ) => MCPService;
  createLayoutService?: (
    configLoader: ConfigLoader,
    logger: Logger,
  ) => LayoutService;
  createProjectService?: (storageAdapter: FileStorageAdapter) => ProjectService;
  createProviderService?: (
    storageAdapter: FileStorageAdapter,
    loadAppConfig: () => ReturnType<ConfigLoader['loadAppConfig']>,
  ) => ProviderService;
  createProposedChangeService?: (
    projectHomeDir: string,
  ) => ProposedChangeService;
  createKnowledgeService?: (
    resolveVectorDbProvider: () => IVectorDbProvider | null,
    resolveEmbeddingProvider: () => IEmbeddingProvider | null,
    projectHomeDir: string,
    storageAdapter: FileStorageAdapter,
  ) => KnowledgeService;
  createFileTreeService?: () => FileTreeService;
  createPtyAdapter?: () => NodePtyAdapter;
  createHistoryStore?: () => FileTerminalHistoryStore;
  createTerminalService?: (
    ptyAdapter: NodePtyAdapter,
    historyStore: FileTerminalHistoryStore,
    getTerminalShell: () => string | undefined,
  ) => TerminalService;
  createTerminalWsServer?: (
    terminalService: TerminalService,
  ) => TerminalWebSocketServer;
  createVoiceService?: (
    options: ConstructorParameters<typeof VoiceSessionService>[0],
  ) => VoiceSessionService;
  createMonitoringEmitter?: (
    events: EventEmitter,
    persist: (event: MonitoringEvent) => Promise<void>,
  ) => MonitoringEmitter;
  createACPManager?: (
    ...args: ConstructorParameters<typeof ACPManager>
  ) => ACPManager;
  createConnectionService?: (
    ...args: ConstructorParameters<typeof ConnectionService>
  ) => ConnectionService;
  createFeedbackService?: (projectHomeDir: string) => FeedbackService;
}

export function createRuntimeServiceBundle(
  deps: RuntimeServiceBootstrapDeps,
  factories: RuntimeServiceBootstrapFactories = {},
) {
  const {
    core,
    agentCaches,
    mcpCaches,
    terminal,
    knowledge,
    monitoring,
    acp,
    voice,
  } = deps;

  const storageAdapter =
    factories.createStorageAdapter?.(core.projectHomeDir) ??
    new FileStorageAdapter(core.configLoader.getProjectHomeDir());

  const agentService =
    factories.createAgentService?.(
      core.configLoader,
      storageAdapter,
      agentCaches.activeAgents,
      agentCaches.agentMetadataMap,
      agentCaches.agentSpecs,
      core.logger,
    ) ??
    new AgentService(
      core.configLoader,
      storageAdapter,
      agentCaches.activeAgents,
      agentCaches.agentMetadataMap,
      agentCaches.agentSpecs,
      core.logger,
    );

  const skillService =
    factories.createSkillService?.(core.configLoader, core.logger) ??
    new SkillService(core.configLoader, core.logger);

  const mcpService =
    factories.createMcpService?.(
      core.configLoader,
      mcpCaches.mcpConfigs,
      mcpCaches.mcpConnectionStatus,
      mcpCaches.integrationMetadata,
      agentCaches.agentTools,
      mcpCaches.toolNameMapping,
      core.logger,
    ) ??
    new MCPService(
      core.configLoader,
      mcpCaches.mcpConfigs,
      mcpCaches.mcpConnectionStatus,
      mcpCaches.integrationMetadata,
      agentCaches.agentTools,
      mcpCaches.toolNameMapping,
      core.logger,
    );

  const layoutService =
    factories.createLayoutService?.(core.configLoader, core.logger) ??
    new LayoutService(core.configLoader, core.logger);

  const projectService =
    factories.createProjectService?.(storageAdapter) ??
    new ProjectService(storageAdapter);

  const providerService =
    factories.createProviderService?.(storageAdapter, () =>
      core.configLoader.loadAppConfig(),
    ) ??
    new ProviderService(storageAdapter, () =>
      core.configLoader.loadAppConfig(),
    );

  const proposedChangeService =
    factories.createProposedChangeService?.(core.projectHomeDir) ??
    new ProposedChangeService(core.projectHomeDir);

  const knowledgeService =
    factories.createKnowledgeService?.(
      () => knowledge.resolveVectorDbProvider(),
      () => knowledge.resolveEmbeddingProvider(),
      core.projectHomeDir,
      storageAdapter,
    ) ??
    new KnowledgeService(
      () => knowledge.resolveVectorDbProvider(),
      () => knowledge.resolveEmbeddingProvider(),
      core.projectHomeDir,
      storageAdapter,
    );

  const fileTreeService =
    factories.createFileTreeService?.() ?? new FileTreeService();
  const ptyAdapter = factories.createPtyAdapter?.() ?? new NodePtyAdapter();
  const historyStore =
    factories.createHistoryStore?.() ?? new FileTerminalHistoryStore();
  const terminalService =
    factories.createTerminalService?.(
      ptyAdapter,
      historyStore,
      terminal.getTerminalShell,
    ) ??
    new TerminalService(ptyAdapter, historyStore, terminal.getTerminalShell);

  const terminalWsServer =
    factories.createTerminalWsServer?.(terminalService) ??
    new TerminalWebSocketServer(terminalService);

  const voiceService =
    factories.createVoiceService?.({
      providerFactory: () => new NovaSonicProvider({ region: 'us-east-1' }),
      agentTools: agentCaches.agentTools,
      agentSpecs: agentCaches.agentSpecs,
      voiceAgentSlug: 'stallion-voice',
      onFirstSession: () => voice.bootstrapVoiceAgent(),
    }) ??
    new VoiceSessionService({
      providerFactory: () => new NovaSonicProvider({ region: 'us-east-1' }),
      agentTools: agentCaches.agentTools,
      agentSpecs: agentCaches.agentSpecs,
      voiceAgentSlug: 'stallion-voice',
      onFirstSession: () => voice.bootstrapVoiceAgent(),
    });

  const monitoringEmitter =
    factories.createMonitoringEmitter?.(
      monitoring.monitoringEvents,
      monitoring.persistEvent,
    ) ??
    new MonitoringEmitter(monitoring.monitoringEvents, monitoring.persistEvent);

  const acpBridge =
    factories.createACPManager?.(
      acp.approvalRegistry,
      core.logger,
      process.cwd(),
      core.eventBus,
      agentCaches.memoryAdapters,
      (_slug: string) =>
        new FileMemoryAdapter({
          projectHomeDir: core.configLoader.getProjectHomeDir(),
          usageAggregator: acp.usageAggregator.get(),
        }),
      acp.usageAggregator,
      monitoring.monitoringEvents,
      monitoring.persistEvent,
      monitoringEmitter,
    ) ??
    new ACPManager(
      acp.approvalRegistry,
      core.logger,
      process.cwd(),
      core.eventBus,
      agentCaches.memoryAdapters,
      (_slug: string) =>
        new FileMemoryAdapter({
          projectHomeDir: core.configLoader.getProjectHomeDir(),
          usageAggregator: acp.usageAggregator.get(),
        }),
      acp.usageAggregator,
      monitoring.monitoringEvents,
      monitoring.persistEvent,
      monitoringEmitter,
    );

  const connectionService =
    factories.createConnectionService?.(
      providerService,
      () => createProviderAdapterRegistry().list(),
      async () => {
        const config = await core.configLoader.loadACPConfig();
        return config.connections;
      },
      () => acpBridge.getStatus(),
      () => core.configLoader.loadAppConfig(),
      (updates) => core.configLoader.updateAppConfig(updates),
    ) ??
    new ConnectionService(
      providerService,
      () => createProviderAdapterRegistry().list(),
      async () => {
        const config = await core.configLoader.loadACPConfig();
        return config.connections;
      },
      () => acpBridge.getStatus(),
      () => core.configLoader.loadAppConfig(),
      (updates) => core.configLoader.updateAppConfig(updates),
    );

  const feedbackService =
    factories.createFeedbackService?.(core.projectHomeDir) ??
    new FeedbackService(core.projectHomeDir);

  // Lifecycle entries in start order; the runtime stops them in reverse
  // (LifecycleRegistry.stopAll), so the terminal service is disposed last.
  // Services without a `start` are started elsewhere by design: the voice
  // service starts per-session, the feedback service starts inside
  // `initialize` after its analyze callback is wired, and the ACP bridge
  // starts connections from `startRuntimeACPConnections`.
  const lifecycle: ServiceLifecycle[] = [
    {
      name: 'terminal-service',
      stop: () => terminalService.dispose(),
    },
    {
      name: 'terminal-ws-server',
      start: () => {
        terminalWsServer.start(core.port + 1);
      },
      stop: () => terminalWsServer.stop(),
    },
    {
      name: 'voice-session-service',
      stop: () => voiceService.stop(),
    },
    {
      name: 'feedback-service',
      stop: () => feedbackService.stop(),
    },
    {
      name: 'acp-bridge',
      stop: () => acpBridge.shutdown(),
    },
  ];

  return {
    storageAdapter,
    agentService,
    skillService,
    mcpService,
    layoutService,
    projectService,
    providerService,
    proposedChangeService,
    knowledgeService,
    fileTreeService,
    terminalService,
    terminalWsServer,
    voiceService,
    monitoringEmitter,
    acpBridge,
    connectionService,
    feedbackService,
    lifecycle,
  };
}
