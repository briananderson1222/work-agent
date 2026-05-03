import crypto from 'node:crypto';
import type { ProviderSession } from '@stallion-ai/contracts/provider';
import type {
  CanonicalRuntimeEvent,
  SessionState,
} from '@stallion-ai/contracts/runtime-events';
import type {
  SessionLifecycleState,
  SessionTransitionReason,
  SessionTransitionSource,
} from '../../packages/contracts/src/session-lifecycle.js';
import { validateSessionLifecycleTransition } from '../../packages/contracts/src/session-lifecycle.js';

interface LifecycleProjection {
  lifecycleState: SessionLifecycleState;
  previousLifecycleState?: SessionLifecycleState;
  transitionReason?: SessionTransitionReason;
  transitionSource?: SessionTransitionSource;
  pendingReview: boolean;
  blockedReason?: string;
  projectSlug?: string;
  projectLayoutSlug?: string;
  assignedAgentSlug?: string;
}

export interface ManualSessionTransitionInput {
  provider: string;
  threadId: string;
  from: SessionLifecycleState;
  to: SessionLifecycleState;
  reason: SessionTransitionReason;
  source: SessionTransitionSource;
  message?: string;
}

export function normalizeCanonicalRuntimeEventLifecycle(
  event: CanonicalRuntimeEvent,
  previousState?: SessionLifecycleState,
): CanonicalRuntimeEvent {
  const transition = deriveLifecycleTransition(event, previousState);
  if (!transition) return event;
  const next: CanonicalRuntimeEvent = {
    ...event,
    sessionState: event.sessionState ?? transition.to,
    previousState: event.previousState ?? transition.from,
    transitionReason: event.transitionReason ?? transition.reason,
    transitionSource: event.transitionSource ?? transition.source,
  };

  if (next.method === 'session.state-changed') {
    return {
      ...next,
      sessionState: next.sessionState,
      previousState: next.previousState,
    };
  }

  return next;
}

export function createManualSessionTransitionEvent(
  input: ManualSessionTransitionInput,
): CanonicalRuntimeEvent {
  const validation = validateSessionLifecycleTransition(input.from, input.to);
  if (!validation.ok) {
    throw new Error(validation.message ?? validation.code);
  }

  const createdAt = new Date().toISOString();
  return {
    eventId: crypto.randomUUID(),
    provider: input.provider,
    threadId: input.threadId,
    createdAt,
    method: 'session.state-changed',
    sessionId: input.threadId,
    from: lifecycleStateToRuntimeSessionState(input.from),
    to: lifecycleStateToRuntimeSessionState(input.to),
    reason: input.message ?? input.reason,
    sessionState: input.to,
    previousState: input.from,
    transitionReason: input.reason,
    transitionSource: input.source,
  };
}

export function projectSessionLifecycle(options: {
  session: ProviderSession;
  events: CanonicalRuntimeEvent[];
}): LifecycleProjection {
  let lifecycleState = providerStatusToLifecycleState(options.session.status);
  let previousLifecycleState: SessionLifecycleState | undefined;
  let transitionReason: SessionTransitionReason | undefined;
  let transitionSource: SessionTransitionSource | undefined;
  let pendingReview = false;
  let blockedReason: string | undefined;
  let projectSlug: string | undefined;
  let projectLayoutSlug: string | undefined;
  let assignedAgentSlug: string | undefined;

  const resolvedRequestIds = new Set(
    options.events
      .filter((event) => event.method === 'request.resolved')
      .map((event) => event.requestId),
  );

  for (const event of options.events) {
    const transition = deriveLifecycleTransition(event, lifecycleState);
    if (transition) {
      previousLifecycleState = transition.from;
      lifecycleState = transition.to;
      transitionReason = event.transitionReason ?? transition.reason;
      transitionSource = event.transitionSource ?? transition.source;
    }

    if (
      event.method === 'session.started' ||
      event.method === 'session.configured'
    ) {
      projectSlug =
        readStringMetadata(event.metadata, 'projectSlug') ?? projectSlug;
      projectLayoutSlug =
        readStringMetadata(event.metadata, 'projectLayoutSlug') ??
        projectLayoutSlug;
      assignedAgentSlug =
        readStringMetadata(event.metadata, 'assignedAgentSlug') ??
        readStringMetadata(event.metadata, 'agentSlug') ??
        assignedAgentSlug;
    }

    if (event.method === 'session.state-changed' && event.sessionState) {
      previousLifecycleState = event.previousState ?? lifecycleState;
      lifecycleState = event.sessionState;
      transitionReason = event.transitionReason ?? transitionReason;
      transitionSource = event.transitionSource ?? transitionSource;
      if (event.sessionState === 'blocked') {
        blockedReason = event.reason ?? blockedReason;
      }
    }
  }

  pendingReview = options.events.some(
    (event) =>
      event.method === 'request.opened' &&
      event.requestType !== 'input' &&
      !resolvedRequestIds.has(event.requestId),
  );

  if (
    pendingReview &&
    lifecycleState !== 'blocked' &&
    !isTerminalLifecycleState(lifecycleState)
  ) {
    previousLifecycleState =
      lifecycleState === 'review_pending'
        ? previousLifecycleState
        : lifecycleState;
    lifecycleState = 'review_pending';
    transitionReason = 'review_requested';
    transitionSource = 'runtime';
  }

  const lastBlockingError = [...options.events]
    .reverse()
    .find((event) => event.method === 'runtime.error');
  if (!blockedReason && lastBlockingError?.method === 'runtime.error') {
    blockedReason = lastBlockingError.message;
  }

  return {
    lifecycleState,
    ...(previousLifecycleState ? { previousLifecycleState } : {}),
    ...(transitionReason ? { transitionReason } : {}),
    ...(transitionSource ? { transitionSource } : {}),
    pendingReview,
    ...(blockedReason ? { blockedReason } : {}),
    ...(projectSlug ? { projectSlug } : {}),
    ...(projectLayoutSlug ? { projectLayoutSlug } : {}),
    ...(assignedAgentSlug ? { assignedAgentSlug } : {}),
  };
}

export function providerStatusToLifecycleState(
  status: ProviderSession['status'],
): SessionLifecycleState {
  if (status === 'connecting') return 'queued';
  if (status === 'error') return 'failed';
  if (status === 'closed') return 'canceled';
  return 'running';
}

function deriveLifecycleTransition(
  event: CanonicalRuntimeEvent,
  previousState?: SessionLifecycleState,
): {
  from: SessionLifecycleState;
  to: SessionLifecycleState;
  reason: SessionTransitionReason;
  source: SessionTransitionSource;
} | null {
  const from = event.previousState ?? previousState ?? 'queued';
  if (event.sessionState) {
    return {
      from,
      to: event.sessionState,
      reason: event.transitionReason ?? 'manual_update',
      source: event.transitionSource ?? 'runtime',
    };
  }

  switch (event.method) {
    case 'session.started':
      return {
        from,
        to: event.initialState
          ? runtimeSessionStateToLifecycleState(event.initialState)
          : 'queued',
        reason: 'session_started',
        source: 'runtime',
      };
    case 'session.configured':
      return {
        from,
        to: 'running',
        reason: 'session_configured',
        source: 'runtime',
      };
    case 'session.state-changed':
      return {
        from,
        to: runtimeSessionStateToLifecycleState(event.to),
        reason: mapRuntimeTransitionReason(event.to, event.reason),
        source: 'runtime',
      };
    case 'turn.started':
      return { from, to: 'running', reason: 'turn_started', source: 'runtime' };
    case 'turn.completed':
      return {
        from,
        to: 'completed',
        reason: 'turn_completed',
        source: 'runtime',
      };
    case 'turn.aborted':
      return {
        from,
        to: 'canceled',
        reason: 'user_canceled',
        source: 'runtime',
      };
    case 'request.opened':
      return {
        from,
        to: event.requestType === 'input' ? 'needs_input' : 'review_pending',
        reason:
          event.requestType === 'input'
            ? 'input_requested'
            : 'review_requested',
        source: 'runtime',
      };
    case 'request.resolved':
      return {
        from,
        to: 'running',
        reason: 'request_resolved',
        source: 'user_action',
      };
    case 'runtime.error':
      return { from, to: 'failed', reason: 'runtime_error', source: 'runtime' };
    case 'session.exited':
      return {
        from,
        to: event.exitCode === 0 ? 'completed' : 'canceled',
        reason: 'runtime_exit',
        source: 'runtime',
      };
    default:
      return null;
  }
}

function runtimeSessionStateToLifecycleState(
  state: SessionState,
): SessionLifecycleState {
  if (state === 'created') return 'queued';
  if (state === 'configured') return 'running';
  if (state === 'idle') return 'running';
  if (state === 'running') return 'running';
  if (state === 'awaiting-approval') return 'review_pending';
  if (state === 'completed') return 'completed';
  if (state === 'aborted') return 'canceled';
  if (state === 'errored') return 'failed';
  if (state === 'exited') return 'canceled';
  return 'running';
}

function lifecycleStateToRuntimeSessionState(
  state: SessionLifecycleState,
): SessionState {
  if (state === 'queued') return 'created';
  if (state === 'needs_input') return 'awaiting-approval';
  if (state === 'review_pending') return 'awaiting-approval';
  if (state === 'blocked') return 'errored';
  if (state === 'completed') return 'completed';
  if (state === 'failed') return 'errored';
  if (state === 'canceled') return 'aborted';
  return 'running';
}

function mapRuntimeTransitionReason(
  state: SessionState,
  reason?: string,
): SessionTransitionReason {
  if (state === 'awaiting-approval') return 'approval_requested';
  if (state === 'completed') return 'turn_completed';
  if (state === 'aborted') return 'user_canceled';
  if (state === 'errored') return 'runtime_error';
  if (reason === 'system_recovered') return 'system_recovered';
  return 'manual_update';
}

function isTerminalLifecycleState(state: SessionLifecycleState): boolean {
  return state === 'completed' || state === 'failed' || state === 'canceled';
}

function readStringMetadata(
  metadata: Record<string, unknown> | undefined,
  key: string,
): string | undefined {
  const value = metadata?.[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}
