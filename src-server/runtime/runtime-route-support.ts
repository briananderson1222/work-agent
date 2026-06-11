import { ACPStatus } from '@stallion-ai/contracts/acp';
import { getNotificationProviders } from '../providers/registry.js';
import {
  ApprovalInboxNotificationProvider,
  wireApprovalInboxNotifications,
} from '../services/approval-inbox.js';
import { NotificationService } from '../services/notification-service.js';
import { SchedulerService } from '../services/scheduler-service.js';
import type { RuntimeContext } from './types.js';

export function createRuntimeSystemRouteDeps(runtime: RuntimeContext) {
  return {
    getACPStatus: () => {
      const status = runtime.acpBridge.getStatus();
      return {
        connected: status.connections.some(
          (connection: any) => connection.status === ACPStatus.AVAILABLE,
        ),
        connections: status.connections,
      };
    },
    listProviderConnections: () =>
      runtime.providerService.listProviderConnections().map((connection) => ({
        id: connection.id,
        type: connection.type,
        enabled: connection.enabled,
        capabilities: connection.capabilities,
      })),
    checkOllamaAvailability: () => runtime.checkOllamaAvailability(),
    getAppConfig: () => runtime.appConfig,
    eventBus: runtime.eventBus,
    appConfig: runtime.appConfig,
    port: runtime.port,
    skillService: runtime.skillService,
  };
}

export function configureRuntimeSupportServices(runtime: RuntimeContext) {
  const schedulerService = new SchedulerService(runtime.logger);
  schedulerService.setChatFn(async (agentSlug, prompt) => {
    const resolvedSlug =
      agentSlug === 'default'
        ? runtime.activeAgents.keys().next().value || agentSlug
        : agentSlug;
    const agent = runtime.getAgent(resolvedSlug);
    if (!agent) {
      throw new Error(`Agent '${resolvedSlug}' not found`);
    }
    const result = await agent.generateText(prompt);
    return result.text;
  });

  const notificationService = new NotificationService(
    runtime.eventBus,
    runtime.configLoader.getProjectHomeDir(),
    60_000,
  );
  const approvalInboxProvider = new ApprovalInboxNotificationProvider({
    approvalRegistry: runtime.approvalRegistry,
    orchestrationService: runtime.orchestrationService,
  });
  notificationService.addProvider(approvalInboxProvider);
  for (const { provider } of getNotificationProviders()) {
    notificationService.addProvider(provider);
  }
  wireApprovalInboxNotifications(
    runtime.eventBus,
    approvalInboxProvider,
    notificationService,
    runtime.logger,
  );
  // notificationService.start() is driven by the runtime's LifecycleRegistry
  // (see StallionRuntime.configureRoutes), not here.
  schedulerService.setNotificationService(notificationService);

  return { schedulerService, notificationService };
}
