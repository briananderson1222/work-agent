import crypto from 'node:crypto';
import type {
  AgentRunSummary,
  OrchestrationCommand,
  OrchestrationCommandDispatchResult,
  OrchestrationCommandReceipt,
  OrchestrationSessionDetail,
  OrchestrationSessionSummary,
  SessionBoardItem,
} from '@stallion-ai/contracts/orchestration';
import type {
  ProviderKind,
  ProviderSession,
} from '@stallion-ai/contracts/provider';
import type { CanonicalRuntimeEvent } from '@stallion-ai/contracts/runtime-events';
import type {
  SessionLifecycleState,
  SessionTransitionReason,
  SessionTransitionSource,
} from '../../packages/contracts/src/session-lifecycle.js';
import { validateSessionLifecycleTransition } from '../../packages/contracts/src/session-lifecycle.js';
import type {
  ProviderAdapterShape,
  ProviderTurnStartResult,
} from '../providers/adapter-shape.js';
import type { Prerequisite } from '../providers/provider-contracts.js';
import type { IProviderAdapterRegistry } from '../providers/provider-interfaces.js';
import {
  requiredMissingPrerequisites,
  resolveRuntimeAdapterReadiness,
} from '../runtime/runtime-adapter-readiness.js';
import {
  adapterSessionStartDuration,
  adapterTurnDuration,
  chatStartGate,
  orchestrationCommandsDispatched,
  sessionStateDuration,
  sessionTransitions,
  uiSessionBoardActions,
  uiSessionBoardLoadDuration,
} from '../telemetry/metrics.js';
import type { EventBus } from './event-bus.js';
import type { EventStore } from './event-store.js';
import {
  buildAgentRunSummary,
  buildOrchestrationSessionSummary,
  projectOrchestrationEventToReadModel,
  recoverOrchestrationSessions,
  resolveOrchestrationAdapterForThread,
  trackOrchestrationSession,
} from './orchestration-session-state.js';
import {
  createManualSessionTransitionEvent,
  normalizeCanonicalRuntimeEventLifecycle,
  projectSessionLifecycle,
} from './session-lifecycle-service.js';

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function chatStartGateReason(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown';
  if (error.message.includes('prerequisites missing')) {
    return 'missing_prerequisites';
  }
  if (error.message.includes('runtime is not ready')) {
    return 'runtime_not_ready';
  }
  return 'start_failed';
}

function chatStartGateAgentType(adapter: ProviderAdapterShape): string {
  return adapter.provider === 'acp'
    ? 'acp'
    : (adapter.metadata.executionClass ?? 'unknown');
}

class AsyncEventQueue implements AsyncIterable<CanonicalRuntimeEvent> {
  private items: CanonicalRuntimeEvent[] = [];
  private waiters: Array<Deferred<IteratorResult<CanonicalRuntimeEvent>>> = [];

  push(event: CanonicalRuntimeEvent): void {
    const waiter = this.waiters.shift();
    if (waiter) {
      waiter.resolve({ value: event, done: false });
      return;
    }
    this.items.push(event);
  }

  [Symbol.asyncIterator](): AsyncIterator<CanonicalRuntimeEvent> {
    return {
      next: async () => {
        const queued = this.items.shift();
        if (queued) return { value: queued, done: false };
        const waiter = createDeferred<IteratorResult<CanonicalRuntimeEvent>>();
        this.waiters.push(waiter);
        return waiter.promise;
      },
    };
  }
}

export interface OrchestrationProviderSummary {
  provider: ProviderKind;
  prerequisites: Prerequisite[];
  activeSessions: number;
}

export class OrchestrationCommandDispatchError extends Error {
  constructor(
    message: string,
    readonly receipt: OrchestrationCommandReceipt,
  ) {
    super(message);
    this.name = 'OrchestrationCommandDispatchError';
  }
}

interface OrchestrationServiceOptions {
  adapterRegistry: IProviderAdapterRegistry;
  eventBus: EventBus;
  eventStore?: EventStore;
  logger: {
    debug(message: string, meta?: Record<string, unknown>): void;
    warn(message: string, meta?: Record<string, unknown>): void;
  };
}

export class OrchestrationService {
  private readonly events = new AsyncEventQueue();
  private readonly threadProviders = new Map<string, ProviderKind>();
  private readonly sessionReadModel = new Map<string, ProviderSession>();
  private started = false;

  constructor(private readonly options: OrchestrationServiceOptions) {}

  initialize(): void {
    if (this.started) return;
    this.started = true;

    for (const adapter of this.options.adapterRegistry.list()) {
      void this.consumeAdapterEvents(adapter);
    }

    void this.recoverSessions();
  }

  async listProviders(): Promise<OrchestrationProviderSummary[]> {
    this.initialize();
    const providers = await Promise.all(
      this.options.adapterRegistry.list().map(async (adapter) => {
        const [sessions, prerequisites] = await Promise.all([
          adapter.listSessions(),
          this.readPrerequisites(adapter),
        ]);
        for (const session of sessions) {
          this.threadProviders.set(session.threadId, adapter.provider);
        }
        return {
          provider: adapter.provider,
          prerequisites,
          activeSessions: sessions.length,
        };
      }),
    );

    return providers.sort((a, b) => a.provider.localeCompare(b.provider));
  }

  async getProviderCommands(provider: ProviderKind): Promise<
    Array<{
      name: string;
      description: string;
      argumentHint?: string;
      passthrough: boolean;
    }>
  > {
    const adapter = this.options.adapterRegistry.get(provider);
    if (!adapter) return [];
    return (await adapter.getCommands?.()) ?? [];
  }

  async getProviderModels(provider: ProviderKind): Promise<
    Array<{
      id: string;
      name: string;
      originalId: string;
    }>
  > {
    const adapter = this.options.adapterRegistry.get(provider);
    if (!adapter) return [];
    return (await adapter.listModels?.()) ?? [];
  }

  async listSessions(): Promise<ProviderSession[]> {
    this.initialize();
    const sessions = (
      await Promise.all(
        this.options.adapterRegistry
          .list()
          .map((adapter) => adapter.listSessions()),
      )
    ).flat();

    for (const session of sessions) {
      this.trackSession(session);
    }

    return sessions.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async listSessionReadModel(): Promise<OrchestrationSessionSummary[]> {
    this.initialize();
    await this.listSessions();

    const persistedSessions = this.options.eventStore?.readSessions() ?? [];
    const persistedByThread = new Map(
      persistedSessions.map((session) => [session.threadId, session]),
    );
    const threadIds = new Set<string>([
      ...persistedByThread.keys(),
      ...this.sessionReadModel.keys(),
    ]);

    return [...threadIds]
      .map((threadId) => {
        const events = this.options.eventStore?.listEvents(threadId) ?? [];
        return buildOrchestrationSessionSummary({
          persisted: persistedByThread.get(threadId),
          loaded: this.sessionReadModel.get(threadId),
          events: events.map((event) => event.payload),
        });
      })
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async listLoadedSessionReadModel(): Promise<OrchestrationSessionSummary[]> {
    const sessions = await this.listSessionReadModel();
    return sessions.filter((session) => session.isLoaded);
  }

  async listAgentRuns(): Promise<AgentRunSummary[]> {
    this.initialize();
    await this.listSessions();

    const persistedSessions = this.options.eventStore?.readSessions() ?? [];
    const persistedByThread = new Map(
      persistedSessions.map((session) => [session.threadId, session]),
    );
    const threadIds = new Set<string>([
      ...persistedByThread.keys(),
      ...this.sessionReadModel.keys(),
    ]);

    return [...threadIds]
      .map((threadId) => {
        const events = this.options.eventStore?.listEvents(threadId) ?? [];
        const provider =
          persistedByThread.get(threadId)?.provider ??
          this.sessionReadModel.get(threadId)?.provider;
        return buildAgentRunSummary({
          persisted: persistedByThread.get(threadId),
          loaded: this.sessionReadModel.get(threadId),
          events: events.map((event) => event.payload),
          executionClass: provider
            ? (this.options.adapterRegistry.get(provider)?.metadata
                .executionClass ?? 'unknown')
            : 'unknown',
        });
      })
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  }

  async readAgentRun(runId: string): Promise<AgentRunSummary | null> {
    const runs = await this.listAgentRuns();
    return runs.find((run) => run.runId === runId) ?? null;
  }

  async listProjectSessionBoard(
    projectSlug: string,
  ): Promise<SessionBoardItem[]> {
    this.initialize();
    const startedAt = performance.now();
    const sessions = await this.listSessionReadModel();
    const runsBySessionId = new Map(
      (await this.listAgentRuns()).map((run) => [run.sessionId, run]),
    );

    const items = sessions
      .filter((session) => session.projectSlug === projectSlug)
      .map((session): SessionBoardItem => {
        const run = runsBySessionId.get(session.threadId);
        const lifecycleState = session.lifecycleState ?? 'running';
        return {
          sessionId: session.threadId,
          provider: session.provider,
          runtimeKind: session.provider,
          agentType: run?.executionClass ?? 'unknown',
          lifecycleState,
          ...(session.previousLifecycleState
            ? { previousLifecycleState: session.previousLifecycleState }
            : {}),
          ...(session.transitionReason
            ? { transitionReason: session.transitionReason }
            : {}),
          ...(session.transitionSource
            ? { transitionSource: session.transitionSource }
            : {}),
          pendingReview:
            session.pendingReview === true ||
            lifecycleState === 'review_pending',
          ...(session.blockedReason
            ? { blockedReason: session.blockedReason }
            : {}),
          projectSlug,
          ...(session.projectLayoutSlug
            ? { projectLayoutSlug: session.projectLayoutSlug }
            : {}),
          ...(session.assignedAgentSlug
            ? { assignedAgentSlug: session.assignedAgentSlug }
            : {}),
          ...(session.model ? { model: session.model } : {}),
          status: session.status,
          createdAt: session.createdAt,
          updatedAt: session.updatedAt,
          ...(session.lastEventAt ? { lastEventAt: session.lastEventAt } : {}),
          ...(session.lastEventMethod
            ? { lastEventMethod: session.lastEventMethod }
            : {}),
          isLoaded: session.isLoaded,
          isPersisted: session.isPersisted,
          eventCount: session.eventCount,
          retryEligible:
            run?.retryEligible === true ||
            lifecycleState === 'failed' ||
            lifecycleState === 'blocked',
          openHref: `/projects/${projectSlug}?chat=${encodeURIComponent(
            session.threadId,
          )}`,
        };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    uiSessionBoardLoadDuration.record(performance.now() - startedAt, {
      project_scope: projectSlug,
      result_count_bucket: bucketCount(items.length),
    });
    return items;
  }

  async readSession(
    threadId: string,
  ): Promise<OrchestrationSessionDetail | null> {
    this.initialize();
    await this.listSessions();

    const persistedSessions = this.options.eventStore?.readSessions() ?? [];
    const persisted = persistedSessions.find(
      (session) => session.threadId === threadId,
    );
    const loaded = this.sessionReadModel.get(threadId);
    if (!persisted && !loaded) {
      return null;
    }

    const events = (this.options.eventStore?.listEvents(threadId) ?? []).map(
      (event) => event.payload,
    );

    return {
      session: buildOrchestrationSessionSummary({
        persisted,
        loaded,
        events,
      }),
      events,
    };
  }

  async dispatch(
    command: OrchestrationCommand,
  ): Promise<ProviderSession | ProviderTurnStartResult | undefined> {
    const response = await this.dispatchWithReceipt(command);
    return response.result as
      | ProviderSession
      | ProviderTurnStartResult
      | undefined;
  }

  async dispatchWithReceipt(
    command: OrchestrationCommand,
  ): Promise<
    OrchestrationCommandDispatchResult<
      ProviderSession | ProviderTurnStartResult | undefined
    >
  > {
    this.initialize();
    const receipt: OrchestrationCommandReceipt = {
      commandId: crypto.randomUUID(),
      threadId: this.commandThreadId(command),
      commandType: command.type,
      status: 'accepted',
      createdAt: new Date().toISOString(),
    };
    orchestrationCommandsDispatched.add(1, {
      type: command.type,
      provider: this.commandProvider(command) ?? 'unknown',
    });

    try {
      switch (command.type) {
        case 'startSession': {
          const adapter = this.requireAdapter(command.input.provider);
          try {
            await this.assertAdapterReady(adapter);
            chatStartGate.add(1, {
              agent_type: chatStartGateAgentType(adapter),
              runtime_type: adapter.provider,
              outcome: 'allowed',
              reason: 'adapter_configured',
            });
            const startedAt = performance.now();
            const session = await adapter.startSession(command.input);
            adapterSessionStartDuration.record(performance.now() - startedAt, {
              provider: adapter.provider,
            });
            this.trackSession(session);
            this.options.eventStore?.upsertSession(session);
            this.persistReceipt(receipt);
            return { receipt, result: session };
          } catch (error) {
            chatStartGate.add(1, {
              agent_type: chatStartGateAgentType(adapter),
              runtime_type: adapter.provider,
              outcome: 'blocked',
              reason: chatStartGateReason(error),
            });
            throw error;
          }
        }
        case 'sendTurn': {
          const adapter = await resolveOrchestrationAdapterForThread({
            threadId: command.input.threadId,
            threadProviders: this.threadProviders,
            requireAdapter: (provider) => this.requireAdapter(provider),
            adapters: this.options.adapterRegistry.list(),
          });
          const startedAt = performance.now();
          const result = await adapter.sendTurn(command.input);
          adapterTurnDuration.record(performance.now() - startedAt, {
            provider: adapter.provider,
          });
          this.persistReceipt(receipt);
          return { receipt, result };
        }
        case 'interruptTurn': {
          const adapter = await resolveOrchestrationAdapterForThread({
            threadId: command.threadId,
            threadProviders: this.threadProviders,
            requireAdapter: (provider) => this.requireAdapter(provider),
            adapters: this.options.adapterRegistry.list(),
          });
          await adapter.interruptTurn(command.threadId, command.turnId);
          this.persistReceipt(receipt);
          return { receipt, result: undefined };
        }
        case 'respondToRequest': {
          const adapter = await resolveOrchestrationAdapterForThread({
            threadId: command.threadId,
            threadProviders: this.threadProviders,
            requireAdapter: (provider) => this.requireAdapter(provider),
            adapters: this.options.adapterRegistry.list(),
          });
          await adapter.respondToRequest(
            command.threadId,
            command.requestId,
            command.decision,
          );
          this.persistReceipt(receipt);
          return { receipt, result: undefined };
        }
        case 'stopSession': {
          const adapter = await resolveOrchestrationAdapterForThread({
            threadId: command.threadId,
            threadProviders: this.threadProviders,
            requireAdapter: (provider) => this.requireAdapter(provider),
            adapters: this.options.adapterRegistry.list(),
          });
          await adapter.stopSession(command.threadId);
          this.threadProviders.delete(command.threadId);
          this.sessionReadModel.delete(command.threadId);
          this.options.eventStore?.markSessionClosed(
            command.threadId,
            adapter.provider,
          );
          this.persistReceipt(receipt);
          return { receipt, result: undefined };
        }
      }
    } catch (error) {
      const failedReceipt = { ...receipt, status: 'failed' as const };
      this.persistReceipt(failedReceipt);
      throw new OrchestrationCommandDispatchError(
        error instanceof Error ? error.message : String(error),
        failedReceipt,
      );
    }
  }

  readCommandReceipt(commandId: string): OrchestrationCommandReceipt | null {
    return this.options.eventStore?.readCommandReceipt(commandId) ?? null;
  }

  listCommandReceipts(threadId?: string): OrchestrationCommandReceipt[] {
    return this.options.eventStore?.listCommandReceipts(threadId) ?? [];
  }

  async transitionSessionLifecycle(input: {
    threadId: string;
    to: SessionLifecycleState;
    reason?: SessionTransitionReason;
    source?: SessionTransitionSource;
    message?: string;
  }): Promise<OrchestrationSessionSummary> {
    this.initialize();
    const detail = await this.readSession(input.threadId);
    if (!detail) {
      uiSessionBoardActions.add(1, {
        action: input.to,
        outcome: 'not_found',
        state: 'unknown',
      });
      throw new Error(`Session not found: ${input.threadId}`);
    }

    const from = detail.session.lifecycleState ?? 'running';
    const validation = validateSessionLifecycleTransition(from, input.to);
    if (!validation.ok) {
      sessionTransitions.add(1, {
        from_state: from,
        to_state: input.to,
        runtime_kind: detail.session.provider,
        source: input.source ?? 'user_action',
        reason: input.reason ?? 'manual_update',
        outcome: validation.code,
      });
      uiSessionBoardActions.add(1, {
        action: input.to,
        outcome: validation.code,
        state: from,
      });
      throw new Error(validation.message ?? validation.code);
    }

    const event = createManualSessionTransitionEvent({
      provider: detail.session.provider,
      threadId: input.threadId,
      from,
      to: input.to,
      reason: input.reason ?? 'manual_update',
      source: input.source ?? 'user_action',
      message: input.message,
    });
    this.projectAndPublishEvent(event);
    sessionTransitions.add(1, {
      from_state: from,
      to_state: input.to,
      runtime_kind: detail.session.provider,
      source: input.source ?? 'user_action',
      reason: input.reason ?? 'manual_update',
      outcome: 'success',
    });
    this.recordStateDuration({
      previousState: from,
      nextEventAt: event.createdAt,
      events: detail.events,
      runtimeKind: detail.session.provider,
    });
    uiSessionBoardActions.add(1, {
      action: input.to,
      outcome: 'success',
      state: from,
    });

    const nextDetail = await this.readSession(input.threadId);
    if (!nextDetail) {
      throw new Error(`Session not found after transition: ${input.threadId}`);
    }
    return nextDetail.session;
  }

  seedSessionRecord(input: {
    threadId: string;
    provider: ProviderKind;
    model?: string;
    status?: ProviderSession['status'];
  }): ProviderSession {
    this.initialize();
    const now = new Date().toISOString();
    const session: ProviderSession = {
      provider: input.provider,
      threadId: input.threadId,
      status: input.status ?? 'ready',
      model: input.model,
      createdAt: now,
      updatedAt: now,
    };
    this.trackSession(session);
    this.options.eventStore?.upsertSession(session);
    return session;
  }

  streamEvents(): AsyncIterable<CanonicalRuntimeEvent> {
    this.initialize();
    return this.events;
  }

  private async consumeAdapterEvents(
    adapter: ProviderAdapterShape,
  ): Promise<void> {
    try {
      for await (const event of adapter.streamEvents()) {
        const previousState = this.readCurrentLifecycleState(event.threadId);
        const normalized = normalizeCanonicalRuntimeEventLifecycle(
          event,
          previousState,
        );
        this.projectAndPublishEvent(normalized);
        if (
          normalized.previousState &&
          normalized.sessionState &&
          normalized.previousState !== normalized.sessionState
        ) {
          sessionTransitions.add(1, {
            from_state: normalized.previousState,
            to_state: normalized.sessionState,
            runtime_kind: normalized.provider,
            source: normalized.transitionSource ?? 'runtime',
            reason: normalized.transitionReason ?? 'unknown',
            outcome: 'success',
          });
          this.recordStateDuration({
            previousState: normalized.previousState,
            nextEventAt: normalized.createdAt,
            events: this.options.eventStore
              ?.listEvents(normalized.threadId)
              .map((persisted) => persisted.payload),
            runtimeKind: normalized.provider,
          });
        }
      }
    } catch (error) {
      this.options.logger.warn('Provider adapter event stream stopped', {
        provider: adapter.provider,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private async readPrerequisites(
    adapter: ProviderAdapterShape,
  ): Promise<Prerequisite[]> {
    if (!adapter.getPrerequisites) return [];
    try {
      return await adapter.getPrerequisites();
    } catch (error) {
      this.options.logger.warn('Failed to read adapter prerequisites', {
        provider: adapter.provider,
        error: error instanceof Error ? error.message : String(error),
      });
      return [];
    }
  }

  private async assertAdapterReady(
    adapter: ProviderAdapterShape,
  ): Promise<void> {
    const prerequisites = await this.readPrerequisites(adapter);
    const readiness = resolveRuntimeAdapterReadiness({
      adapter,
      runtimeId: adapter.metadata.runtimeId ?? `${adapter.provider}-runtime`,
      enabled: true,
      prerequisites,
    });
    const missing = requiredMissingPrerequisites(prerequisites);

    if (missing.length === 0) {
      if (readiness.state === 'configured') {
        return;
      }
      throw new Error(
        `${adapter.provider} runtime is not ready: ${readiness.reason ?? readiness.state}`,
      );
    }

    throw new Error(
      `${adapter.provider} prerequisites missing: ${missing
        .map((item) => item.name)
        .join(', ')}`,
    );
  }

  private requireAdapter(provider: ProviderKind): ProviderAdapterShape {
    const adapter = this.options.adapterRegistry.get(provider);
    if (!adapter) {
      throw new Error(`Provider adapter not registered: ${provider}`);
    }
    return adapter;
  }

  private commandProvider(command: OrchestrationCommand): ProviderKind | null {
    if (command.type === 'startSession') {
      return command.input.provider;
    }
    if (command.type === 'sendTurn') {
      return this.threadProviders.get(command.input.threadId) ?? null;
    }
    return this.threadProviders.get(command.threadId) ?? null;
  }

  private commandThreadId(command: OrchestrationCommand): string {
    if ('input' in command) return command.input.threadId;
    return command.threadId;
  }

  private persistReceipt(receipt: OrchestrationCommandReceipt): void {
    this.options.eventStore?.appendCommandReceipt(receipt);
  }

  private trackSession(session: ProviderSession): void {
    trackOrchestrationSession({
      threadProviders: this.threadProviders,
      sessionReadModel: this.sessionReadModel,
      session,
    });
  }

  private projectAndPublishEvent(event: CanonicalRuntimeEvent): void {
    this.threadProviders.set(event.threadId, event.provider);
    projectOrchestrationEventToReadModel({
      event,
      threadProviders: this.threadProviders,
      sessionReadModel: this.sessionReadModel,
      eventStore: this.options.eventStore,
    });
    this.options.eventStore?.appendEvent(event);
    this.events.push(event);
    this.options.eventBus.emit('orchestration:event', { event });
  }

  private readCurrentLifecycleState(
    threadId: string,
  ): SessionLifecycleState | undefined {
    const session = this.sessionReadModel.get(threadId);
    if (!session) return undefined;
    const events = this.options.eventStore
      ?.listEvents(threadId)
      .map((event) => event.payload);
    return projectSessionLifecycle({ session, events: events ?? [] })
      .lifecycleState;
  }

  private recordStateDuration(options: {
    previousState: SessionLifecycleState;
    nextEventAt: string;
    events?: CanonicalRuntimeEvent[];
    runtimeKind: string;
  }): void {
    const previousEvent = [...(options.events ?? [])]
      .reverse()
      .find((event) => event.sessionState === options.previousState);
    if (!previousEvent) return;
    const duration =
      new Date(options.nextEventAt).getTime() -
      new Date(previousEvent.createdAt).getTime();
    if (!Number.isFinite(duration) || duration < 0) return;
    sessionStateDuration.record(duration, {
      state: options.previousState,
      runtime_kind: options.runtimeKind,
    });
  }

  private async recoverSessions(): Promise<void> {
    await recoverOrchestrationSessions({
      adapterRegistry: this.options.adapterRegistry,
      eventStore: this.options.eventStore,
      assertAdapterReady: (adapter) => this.assertAdapterReady(adapter),
      trackSession: (session) => this.trackSession(session),
      logger: this.options.logger,
    });
  }
}

function bucketCount(count: number): string {
  if (count === 0) return '0';
  if (count <= 5) return '1_5';
  if (count <= 20) return '6_20';
  return '21_plus';
}
