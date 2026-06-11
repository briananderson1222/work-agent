import { ACPStatus } from '@stallion-ai/contracts/acp';
import type { HonoServerConfig } from '@voltagent/server-hono';
import { createOtlpReceiverRoutes } from '../monitoring/otlp-receiver.js';
import { createACPRoutes } from '../routes/acp.js';
import { createAgentToolRoutes } from '../routes/agent-tools.js';
import { createAgentRoutes } from '../routes/agents.js';
import { createAnalyticsRoutes } from '../routes/analytics.js';
import { createAuthRoutes, createUserRoutes } from '../routes/auth.js';
import { createBedrockRoutes } from '../routes/bedrock.js';
import { createBrandingRoutes } from '../routes/branding.js';
import { createChatRoutes } from '../routes/chat.js';
import { createCodingRoutes } from '../routes/coding.js';
import { createConfigRoutes } from '../routes/config.js';
import { createConnectionRoutes } from '../routes/connections.js';
import {
  createConversationRoutes,
  createGlobalConversationRoutes,
} from '../routes/conversations.js';
import { createEnrichedAgentRoutes } from '../routes/enriched-agents.js';
import { createEventRoutes } from '../routes/events.js';
import { createFeedbackRoutes } from '../routes/feedback.js';
import { createFsRoutes } from '../routes/fs.js';
import { createInsightsRoutes } from '../routes/insights.js';
import { createInvokeRoutes } from '../routes/invoke.js';
import {
  createCrossProjectKnowledgeRoutes,
  createKnowledgeRoutes,
} from '../routes/knowledge.js';
import { createWorkflowRoutes } from '../routes/layouts.js';
import modelsRoute from '../routes/models.js';
import { createMonitoringRoutes } from '../routes/monitoring.js';
import { createNotificationRoutes } from '../routes/notifications.js';
import { createOrchestrationRoutes } from '../routes/orchestration.js';
import { createPluginRoutes } from '../routes/plugins.js';
import { createProjectRoutes } from '../routes/projects.js';
import { createPromptRoutes } from '../routes/prompts.js';
import { createProposedChangeRoutes } from '../routes/proposed-changes.js';
import { createProviderRoutes } from '../routes/providers.js';
import { createRegistryRoutes } from '../routes/registry.js';
import { createRunRoutes } from '../routes/runs.js';
import { createSchedulerRoutes } from '../routes/scheduler.js';
import { createSkillRoutes } from '../routes/skills.js';
import { createSystemRoutes } from '../routes/system.js';
import { createTaskRoutes } from '../routes/tasks.js';
import { createTelemetryRoutes } from '../routes/telemetry-events.js';
import { createTemplateRoutes } from '../routes/templates.js';
import { createToolRoutes } from '../routes/tools.js';
import { createUICommandRoutes } from '../routes/ui-commands.js';
import { createVoiceRoutes } from '../routes/voice.js';
import type { NotificationService } from '../services/notification-service.js';
import { PromptService } from '../services/prompt-service.js';
import { RunService } from '../services/run-service.js';
import type { SchedulerService } from '../services/scheduler-service.js';
import { configureRuntimeHttp } from './runtime-http.js';
import {
  configureRuntimeSupportServices,
  createRuntimeSystemRouteDeps,
} from './runtime-route-support.js';
import type { RuntimeContext } from './types.js';

type HonoApp = Parameters<NonNullable<HonoServerConfig['configureApp']>>[0];

export interface ConfigureRuntimeRoutesOptions {
  app: HonoApp;
  runtime: RuntimeContext;
}

interface ConfigureRuntimeRoutesResult {
  schedulerService: SchedulerService;
  notificationService: NotificationService;
}

export function configureRuntimeRoutes({
  app,
  runtime,
}: ConfigureRuntimeRoutesOptions): ConfigureRuntimeRoutesResult {
  configureRuntimeHttp({
    app,
    logger: runtime.logger,
    eventBus: runtime.eventBus,
  });

  app.route('/api/models', modelsRoute);
  app.route(
    '/api/system',
    createSystemRoutes(createRuntimeSystemRouteDeps(runtime), runtime.logger),
  );
  app.route('/api/analytics', createAnalyticsRoutes(runtime.usageAggregator));
  app.route('/api/telemetry', createTelemetryRoutes(runtime.logger));
  app.route(
    '/api/proposed-changes',
    createProposedChangeRoutes(runtime.proposedChangeService),
  );
  app.route('/api/auth', createAuthRoutes());
  app.route('/api/users', createUserRoutes());
  app.route(
    '/api/plugins',
    createPluginRoutes(
      runtime.configLoader.getProjectHomeDir(),
      runtime.logger,
      runtime.eventBus,
    ),
  );
  app.route('/api/fs', createFsRoutes());
  app.route(
    '/api/registry',
    createRegistryRoutes(
      runtime.configLoader,
      async () => {
        const acpConfig = await runtime.configLoader.loadACPConfig();
        await runtime.acpBridge.startAll(acpConfig.connections);
      },
      runtime.reloadSkillsAndAgents,
      runtime.skillService,
      {
        eventBus: runtime.eventBus,
        logger: runtime.logger,
      },
    ),
  );

  app.route(
    '/agents',
    createAgentRoutes(
      runtime.agentService,
      runtime.skillService,
      runtime.reloadAgents,
      runtime.getVoltAgent,
    ),
  );
  const promptService = new PromptService();
  app.route(
    '/api/skills',
    createSkillRoutes(
      runtime.skillService,
      () => runtime.configLoader.getProjectHomeDir(),
      { promptService },
    ),
  );
  app.route(
    '/integrations',
    createToolRoutes(runtime.mcpService, runtime.initialize),
  );
  app.route(
    '/events',
    createEventRoutes({
      eventBus: runtime.eventBus,
      getACPStatus: () => {
        const status = runtime.acpBridge.getStatus();
        return {
          connected: status.connections.some(
            (connection: any) => connection.status === ACPStatus.AVAILABLE,
          ),
          connections: status.connections,
        };
      },
      logger: runtime.logger,
    }),
  );
  app.route('/api/ui', createUICommandRoutes(runtime.eventBus));
  app.route('/api/tasks', createTaskRoutes(runtime.taskGraphService));
  app.route(
    '/api/orchestration',
    createOrchestrationRoutes(runtime.orchestrationService, {
      eventBus: runtime.eventBus,
      logger: runtime.logger,
      terminalService: runtime.terminalService,
    }),
  );

  app.route(
    '/api/agents',
    createEnrichedAgentRoutes({
      agentMetadataMap: runtime.agentMetadataMap,
      activeAgents: runtime.activeAgents,
      loadAgent: (slug) => runtime.configLoader.loadAgent(slug),
      defaultModel: runtime.appConfig.defaultModel,
      defaultTools: {
        mcpServers: ['stallion-control'],
        autoApprove: runtime.defaultAutoApprovedTools,
      },
      getRuntimeConnections: async () =>
        (await runtime.connectionService.listRuntimeConnections()).map(
          (connection) => ({
            id: connection.id,
            type: connection.type,
            name: connection.name,
            enabled: connection.enabled,
            status: connection.status,
          }),
        ),
      getVirtualAgents: () => runtime.acpBridge.getVirtualAgents(),
      isACPConnected: () => runtime.acpBridge.isConnected(),
      reloadAgents: runtime.reloadAgents,
      logger: runtime.logger,
    }),
  );

  app.route('/acp', createACPRoutes(runtime));
  app.route('/agents', createAgentToolRoutes(runtime));
  app.route('/', createInvokeRoutes(runtime));
  app.route('/api/agents', createChatRoutes(runtime));
  app.route('/agents', createWorkflowRoutes(runtime.layoutService));
  app.route(
    '/api/projects',
    createProjectRoutes(
      runtime.projectService,
      runtime.storageAdapter,
      runtime.configLoader.getProjectHomeDir(),
      {
        listAgentSlugs: async () =>
          (await runtime.agentService.listAgents()).map((agent) => agent.slug),
      },
    ),
  );
  app.route('/api/providers', createProviderRoutes(runtime.providerService));
  app.route(
    '/api/connections',
    createConnectionRoutes(runtime.connectionService),
  );
  app.get('/api/projects/:slug/conversations', async (routeContext) => {
    const limit = Number(routeContext.req.query('limit') || 50);
    const adapter = runtime.memoryAdapters.values().next().value;
    if (!adapter) {
      return routeContext.json({ success: true, data: [] });
    }
    const conversations = await adapter.queryConversations({});
    conversations.sort((a: any, b: any) =>
      (b.updatedAt || '').localeCompare(a.updatedAt || ''),
    );
    return routeContext.json({
      success: true,
      data: conversations.slice(0, limit),
    });
  });
  app.route(
    '/api/projects/:slug/knowledge',
    createKnowledgeRoutes(runtime.knowledgeService),
  );
  app.route(
    '/api/knowledge',
    createCrossProjectKnowledgeRoutes(
      runtime.knowledgeService,
      runtime.storageAdapter,
      runtime.providerService,
    ),
  );
  app.route('/api/coding', createCodingRoutes(runtime.fileTreeService));
  app.route('/api/templates', createTemplateRoutes(runtime.storageAdapter));
  app.route(
    '/config',
    createConfigRoutes(
      runtime.configLoader,
      runtime.logger,
      runtime.eventBus,
      runtime.reloadAgents,
    ),
  );
  app.route(
    '/bedrock',
    createBedrockRoutes(
      () => runtime.modelCatalog!,
      runtime.appConfig,
      runtime.logger,
    ),
  );
  app.route('/api/branding', createBrandingRoutes());
  app.route(
    '/monitoring',
    createMonitoringRoutes({
      activeAgents: runtime.activeAgents as any,
      agentStats: runtime.agentStats,
      agentStatus: runtime.agentStatus as any,
      memoryAdapters: runtime.memoryAdapters,
      metricsLog: runtime.metricsLog,
      monitoringEvents: runtime.monitoringEvents,
      queryEventsFromDisk: (start, end, userId) =>
        runtime.queryEventsFromDisk(start, end, userId),
      acpBridge: runtime.acpBridge,
      resolveAgentModel: async (slug, agent) => {
        if (slug !== 'default') {
          return typeof agent.model === 'string'
            ? agent.model
            : agent.model?.modelId;
        }

        const configuredProviders = runtime.providerService
          .listProviderConnections()
          .filter(
            (connection) =>
              connection.enabled && connection.capabilities.includes('llm'),
          );

        if (
          !runtime.appConfig.defaultLLMProvider &&
          configuredProviders.length === 0
        ) {
          return 'Not configured';
        }

        try {
          const { model } = await runtime.providerService.resolveProvider({});
          return model || 'Not configured';
        } catch {
          return 'Not configured';
        }
      },
    }),
  );
  app.route(
    '',
    createOtlpReceiverRoutes((event) =>
      runtime.monitoringEmitter.emitRaw(event),
    ),
  );
  app.route(
    '/agents',
    createConversationRoutes(
      runtime.memoryAdapters,
      runtime.logger,
      runtime.agentFixedTokens,
      runtime.agentTools,
      runtime.configLoader,
      runtime.appConfig,
      runtime.modelCatalog,
      runtime.createMemoryAdapter,
    ),
  );
  app.route(
    '/api/conversations',
    createGlobalConversationRoutes(
      runtime.memoryAdapters,
      runtime.storageAdapter,
      runtime.logger,
    ),
  );

  const { schedulerService, notificationService } =
    configureRuntimeSupportServices(runtime);
  app.route(
    '/scheduler',
    createSchedulerRoutes(schedulerService, runtime.logger),
  );
  app.route(
    '/api/runs',
    createRunRoutes(
      new RunService(runtime.orchestrationService, schedulerService),
      runtime.logger,
    ),
  );
  schedulerService.setNotificationService(notificationService);
  app.route('/notifications', createNotificationRoutes(notificationService));
  app.route('/api/feedback', createFeedbackRoutes(runtime.feedbackService));
  app.route('/api/insights', createInsightsRoutes(runtime.eventLogPath));
  app.route('/api/voice', createVoiceRoutes(runtime.voiceService));

  const promptRoutes = createPromptRoutes(promptService, runtime.logger, {
    skillService: runtime.skillService,
    getProjectHomeDir: () => runtime.configLoader.getProjectHomeDir(),
  });
  // Deprecated compat alias: "Prompts" was renamed to "Playbooks". No internal
  // consumers remain (the SDK calls /api/playbooks); /api/prompts is kept only
  // for external consumers that may still target the old path.
  app.route('/api/prompts', promptRoutes);
  app.route('/api/playbooks', promptRoutes);

  return { schedulerService, notificationService };
}
