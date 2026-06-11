/**
 * OTel metric instruments and tracer for Stallion.
 * Safe to import even when no SDK is configured — all instruments become no-ops.
 */

import { metrics, trace } from '@opentelemetry/api';

const meter = metrics.getMeter('stallion');

export const tracer = trace.getTracer('stallion');

export const chatRequests = meter.createCounter('stallion.chat.requests', {
  description: 'Total chat requests',
});

export const tokensInput = meter.createCounter('stallion.tokens.input', {
  description: 'Input tokens consumed',
});

export const tokensOutput = meter.createCounter('stallion.tokens.output', {
  description: 'Output tokens consumed',
});

export const toolCalls = meter.createCounter('stallion.tool.calls', {
  description: 'Total tool calls',
});

export const chatDuration = meter.createHistogram('stallion.chat.duration', {
  description: 'Chat request duration',
  unit: 'ms',
});

export const toolDuration = meter.createHistogram('stallion.tool.duration', {
  description: 'Tool execution duration',
  unit: 'ms',
});

export const chatErrors = meter.createCounter('stallion.chat.errors', {
  description: 'Total chat errors',
});

export const contextTokens = meter.createCounter('stallion.tokens.context', {
  description: 'Fixed context tokens per request (system prompt + MCP tools)',
});

export const costEstimated = meter.createCounter('stallion.cost.estimated', {
  description: 'Estimated cost in USD',
});

// ── Plugins ──
export const pluginInstalls = meter.createCounter('stallion.plugin.installs', {
  description: 'Plugin install events',
});
export const pluginUninstalls = meter.createCounter(
  'stallion.plugin.uninstalls',
  {
    description: 'Plugin uninstall events',
  },
);
export const pluginUpdates = meter.createCounter('stallion.plugin.updates', {
  description: 'Plugin update events',
});
export const pluginSettingsUpdates = meter.createCounter(
  'stallion.plugin.settings_updates',
  {
    description: 'Plugin settings update events',
  },
);
export const pluginServerRequests = meter.createCounter(
  'stallion.plugin.server_requests',
  {
    description: 'Plugin server-module request events',
  },
);
export const pluginServerRequestDuration = meter.createHistogram(
  'stallion.plugin.server_request_duration',
  {
    description: 'Plugin server-module request duration in milliseconds',
    unit: 'ms',
  },
);
export const pluginManifestValidationFailures = meter.createCounter(
  'stallion.plugin.manifest_validation_failures',
  {
    description:
      'Plugin manifest validation failures by reason (json, schema, sdk_version)',
  },
);
export const pluginProviderLoads = meter.createCounter(
  'stallion.plugin.provider_loads',
  {
    description:
      'Plugin provider load outcomes by plugin, provider type, and outcome',
  },
);
export const pluginHealthEvaluations = meter.createCounter(
  'stallion.plugin.health_evaluations',
  {
    description:
      'Plugin health snapshots reported on installed-plugin listings, by plugin and status (ok, error, incompatible)',
  },
);

export const routingDecision = meter.createCounter(
  'stallion.routing.decision',
  {
    description:
      'Smart routing decisions by plugin, selected model tier, reason, and fallback use',
  },
);

// ── CRUD operations ──
export const agentOps = meter.createCounter('stallion.agent.operations', {
  description: 'Agent CRUD operations',
});
export const layoutOps = meter.createCounter('stallion.layout.operations', {
  description: 'Layout CRUD operations',
});
export const projectOps = meter.createCounter('stallion.project.operations', {
  description: 'Project CRUD operations',
});
export const promptOps = meter.createCounter('stallion.prompt.operations', {
  description: 'Prompt CRUD operations',
});

// ── Providers ──
export const providerOps = meter.createCounter('stallion.provider.operations', {
  description: 'Provider register/remove/health events',
});

export const providerCatalogOps = meter.createCounter(
  'stallion.provider.catalog.operations',
  {
    description:
      'Provider runtime catalog discovery events by source and fallback usage',
  },
);

export const adapterRegistration = meter.createCounter(
  'stallion.adapter.registration',
  {
    description:
      'Runtime provider adapter registration outcomes by source and adapter id',
  },
);

export const adapterReadiness = meter.createCounter(
  'stallion.adapter.readiness',
  {
    description:
      'Runtime provider adapter readiness checks by provider and runtime state',
  },
);

export const startupDefaultSelection = meter.createCounter(
  'stallion.startup.default_selection',
  {
    description:
      'Startup default provider/runtime selection decisions for first-run readiness',
  },
);

export const onboardingProjectSeed = meter.createCounter(
  'stallion.onboarding.project_seed',
  {
    description:
      'First-boot default project and chat layout seeding decisions, by outcome and reason',
  },
);

export const chatStartGate = meter.createCounter('stallion.chat.start_gate', {
  description:
    'Chat session start gate outcomes by agent/runtime class and reason',
});

export const adapterSessionStartDuration = meter.createHistogram(
  'stallion.adapter.session_start_duration',
  {
    description: 'Provider adapter session start duration',
    unit: 'ms',
  },
);

export const adapterTurnDuration = meter.createHistogram(
  'stallion.adapter.turn_duration',
  {
    description: 'Provider adapter turn duration',
    unit: 'ms',
  },
);

export const orchestrationCommandsDispatched = meter.createCounter(
  'stallion.orchestration.commands_dispatched',
  {
    description: 'Orchestration commands routed to provider adapters',
  },
);

export const orchestrationEventsPersisted = meter.createCounter(
  'stallion.orchestration.events_persisted',
  {
    description: 'Canonical orchestration events written to the event store',
  },
);

export const orchestrationEventPersistDuration = meter.createHistogram(
  'stallion.orchestration.event_persist_duration',
  {
    description: 'Canonical orchestration event persistence duration',
    unit: 'ms',
  },
);

// ── Worktree isolation ──
export const worktreeProvisionTotal = meter.createCounter(
  'stallion.worktree.provision.total',
  {
    description:
      'Worktree isolation provisioning attempts by provider and outcome',
  },
);

export const worktreeProvisionDuration = meter.createHistogram(
  'stallion.worktree.provision.duration_ms',
  {
    description: 'Worktree isolation provisioning duration in milliseconds',
    unit: 'ms',
  },
);

export const worktreeCleanupTotal = meter.createCounter(
  'stallion.worktree.cleanup.total',
  {
    description:
      'Worktree isolation cleanup decisions and outcomes by policy and terminal state',
  },
);

export const worktreeConflictPreventedTotal = meter.createCounter(
  'stallion.worktree.conflict_prevented.total',
  {
    description:
      'Potential shared-workspace conflicts prevented before worktree provisioning',
  },
);

// ── Session lifecycle ──
export const sessionTransitions = meter.createCounter(
  'stallion.session.transition.total',
  {
    description:
      'Session lifecycle transition validation and emission outcomes',
  },
);

export const sessionStateDuration = meter.createHistogram(
  'stallion.session.state.duration_ms',
  {
    description: 'Time spent in a session lifecycle state',
    unit: 'ms',
  },
);

export const uiSessionBoardActions = meter.createCounter(
  'stallion.ui.session_board.action.total',
  {
    description: 'Session board user action outcomes',
  },
);

export const uiSessionBoardLoadDuration = meter.createHistogram(
  'stallion.ui.session_board.load_ms',
  {
    description: 'Session board load duration',
    unit: 'ms',
  },
);

// ── Task graph ──
export const taskDispatchTotal = meter.createCounter(
  'stallion.task.dispatch.total',
  {
    description:
      'Task dispatch attempts by outcome, runtime kind, and source surface',
  },
);

export const taskDispatchStartLatencyMs = meter.createHistogram(
  'stallion.task.dispatch.start_latency_ms',
  {
    description: 'Task dispatch start latency in milliseconds',
    unit: 'ms',
  },
);

export const graphLinkCreatedTotal = meter.createCounter(
  'stallion.graph.link.created.total',
  {
    description:
      'Relation graph link creation outcomes by relation type and source',
  },
);

export const graphQueryTotal = meter.createCounter(
  'stallion.graph.query.total',
  {
    description:
      'Relation graph query operations by query type and result bucket',
  },
);

// ── Notifications ──
export const notificationOps = meter.createCounter(
  'stallion.notification.operations',
  {
    description: 'Notification schedule/deliver/dismiss events',
  },
);
export const approvalInboxOps = meter.createCounter(
  'stallion.approval_inbox.operations',
  {
    description: 'Approval inbox open/resolve/action events',
  },
);
export const approvalGuardianOps = meter.createCounter(
  'stallion.approval_guardian.operations',
  {
    description:
      'Guardian review requests and decisions for approval-bound tools',
  },
);
export const reviewProposals = meter.createCounter(
  'stallion.review.proposal.total',
  {
    description: 'AI-proposed review artifacts created for human review',
  },
);
export const reviewDecisions = meter.createCounter(
  'stallion.review.decision.total',
  {
    description: 'Human or system decisions on proposed changes',
  },
);
export const reviewTimeToDecision = meter.createHistogram(
  'stallion.review.time_to_decision_ms',
  {
    description: 'Elapsed time from proposed change creation to decision',
    unit: 'ms',
  },
);
export const reviewQueueDepthSamples = meter.createCounter(
  'stallion.review.queue.depth.sample',
  {
    description: 'Sampled pending review queue depth',
  },
);

// ── Context Safety ──
export const contextSafetyScans = meter.createCounter(
  'stallion.context_safety.scans',
  {
    description: 'Context safety scan operations',
  },
);
export const contextSafetyFindings = meter.createCounter(
  'stallion.context_safety.findings',
  {
    description: 'Context safety findings by rule and severity',
  },
);

// ── Scheduler ──
export const schedulerJobRuns = meter.createCounter(
  'stallion.scheduler.job.runs',
  {
    description: 'Scheduler job executions',
  },
);
export const schedulerJobDuration = meter.createHistogram(
  'stallion.scheduler.job.duration',
  {
    description: 'Scheduler job execution duration',
    unit: 'ms',
  },
);
export const schedulerHealthy = meter.createObservableGauge(
  'stallion.scheduler.healthy',
  { description: 'Scheduler heartbeat health (1=healthy, 0=unhealthy)' },
);

// ── MCP lifecycle ──
export const mcpLifecycle = meter.createCounter('stallion.mcp.lifecycle', {
  description: 'MCP connection lifecycle events',
});
export const mcpUiResolveTotal = meter.createCounter(
  'stallion.mcp_ui.resolve.total',
  {
    description: 'MCP UI layout resolver outcomes by server, tool, and status',
  },
);

// ── Knowledge ──
export const knowledgeOps = meter.createCounter(
  'stallion.knowledge.operations',
  {
    description: 'Knowledge query/index operations',
  },
);
export const knowledgeStorageRecoveries = meter.createCounter(
  'stallion.knowledge.storage_recoveries',
  {
    description:
      'Knowledge metadata corruption recoveries (parse failures degraded to empty metadata)',
  },
);

// ── Feedback ──
export const feedbackOps = meter.createCounter('stallion.feedback.operations', {
  description: 'Feedback submission events',
});

// ── Tool Approvals ──
export const approvalOps = meter.createCounter('stallion.approval.operations', {
  description: 'Tool approval request/approve/deny events',
});
export const approvalDuration = meter.createHistogram(
  'stallion.approval.duration',
  {
    description: 'Time from approval request to decision',
    unit: 'ms',
  },
);

// ── Terminal ──
export const terminalOps = meter.createCounter('stallion.terminal.operations', {
  description: 'Terminal session lifecycle events',
});

// ── ACP ──
export const acpOps = meter.createCounter('stallion.acp.operations', {
  description: 'ACP connection lifecycle events',
});

// ── Phase 1 onboarding/core closeout ──
export const onboardingRecommendations = meter.createCounter(
  'stallion.onboarding.recommendation',
  {
    description:
      'Doctor and system-status onboarding recommendation outcomes by missing capability kind',
  },
);
export const navigationSwitches = meter.createCounter(
  'stallion.navigation.switch',
  {
    description:
      'Navigation switch outcomes for conversation, agent, and project changes',
  },
);
export const controlActions = meter.createCounter('stallion.control.action', {
  description: 'stallion-control management action outcomes',
});

// ── Voice ──
export const voiceOps = meter.createCounter('stallion.voice.operations', {
  description: 'Voice session lifecycle events',
});
export const voiceDuration = meter.createHistogram('stallion.voice.duration', {
  description: 'Voice session duration',
  unit: 'ms',
});

// ── Templates ──
export const templateOps = meter.createCounter('stallion.template.operations', {
  description: 'Template list/apply events',
});

// ── Conversations ──
export const conversationOps = meter.createCounter(
  'stallion.conversation.operations',
  {
    description: 'Conversation lifecycle events',
  },
);

// ── Coding ──
export const codingOps = meter.createCounter('stallion.coding.operations', {
  description: 'Coding session events',
});

// ── Auth ──
export const authOps = meter.createCounter('stallion.auth.operations', {
  description: 'Auth lifecycle events',
});

// ── File Tree ──
export const fileTreeOps = meter.createCounter('stallion.filetree.operations', {
  description: 'File tree browse events',
});

// ── Registry ──
export const registryOps = meter.createCounter('stallion.registry.operations', {
  description: 'Registry install/uninstall events',
});

// ── Skills ──
export const skillOps = meter.createCounter('stallion.skills.operations', {
  description: 'Skill CRUD operations',
});
export const skillDiscoveryDuration = meter.createHistogram(
  'stallion.skills.discovery_duration',
  {
    description: 'Skill discovery duration',
    unit: 'ms',
  },
);
export const skillDiscoveries = meter.createCounter(
  'stallion.skill.discoveries',
  {
    description: 'Skill discovery events',
  },
);
export const skillActivations = meter.createCounter(
  'stallion.skill.activations',
  {
    description: 'Skill activation events',
  },
);
export const skillActivationDuration = meter.createHistogram(
  'stallion.skill.activation.duration',
  {
    description: 'Skill activation duration',
    unit: 'ms',
  },
);

// ── Analytics ──
export const analyticsOps = meter.createCounter(
  'stallion.analytics.operations',
  {
    description: 'Analytics query events',
  },
);

// ── Bedrock ──
export const bedrockOps = meter.createCounter('stallion.bedrock.operations', {
  description: 'Bedrock model catalog events',
});

// ── Config ──
export const configOps = meter.createCounter('stallion.config.operations', {
  description: 'App config read/write events',
});

// ── SSE ──
export const sseOps = meter.createCounter('stallion.sse.operations', {
  description: 'SSE connection events',
});

// ── Insights ──
export const insightOps = meter.createCounter('stallion.insight.operations', {
  description: 'Insight query events',
});

// ── System ──
export const systemOps = meter.createCounter('stallion.system.operations', {
  description: 'System status/verify events',
});

// ── UI Commands ──
export const uiCommandOps = meter.createCounter(
  'stallion.uicommand.operations',
  {
    description: 'UI command execution events',
  },
);

export function registerObservableGauges(callbacks: {
  activeAgents: () => number;
  mcpConnections: () => number;
}): void {
  meter
    .createObservableGauge('stallion.agents.active', {
      description: 'Number of active agents',
    })
    .addCallback((obs) => obs.observe(callbacks.activeAgents()));

  meter
    .createObservableGauge('stallion.mcp.connections', {
      description: 'Number of MCP connections',
    })
    .addCallback((obs) => obs.observe(callbacks.mcpConnections()));
}
