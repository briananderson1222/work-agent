export const SESSION_LIFECYCLE_STATES = [
  'queued',
  'running',
  'needs_input',
  'review_pending',
  'blocked',
  'completed',
  'failed',
  'canceled',
] as const;

export type SessionLifecycleState = (typeof SESSION_LIFECYCLE_STATES)[number];

export type SessionTransitionSource =
  | 'runtime'
  | 'user_action'
  | 'system_recovery';

export type SessionTransitionReason =
  | 'session_started'
  | 'session_configured'
  | 'turn_started'
  | 'turn_completed'
  | 'approval_requested'
  | 'review_requested'
  | 'input_requested'
  | 'request_resolved'
  | 'blocked_by_user'
  | 'retry_requested'
  | 'runtime_error'
  | 'runtime_exit'
  | 'user_canceled'
  | 'system_recovered'
  | 'manual_update'
  | 'unknown';

export type SessionLifecycleTransitionMap = Record<
  SessionLifecycleState,
  readonly SessionLifecycleState[]
>;

export const SESSION_LIFECYCLE_TRANSITIONS: SessionLifecycleTransitionMap = {
  queued: ['running', 'blocked', 'failed', 'canceled'],
  running: [
    'needs_input',
    'review_pending',
    'blocked',
    'completed',
    'failed',
    'canceled',
  ],
  needs_input: ['running', 'blocked', 'failed', 'canceled'],
  review_pending: ['running', 'blocked', 'completed', 'failed', 'canceled'],
  blocked: ['queued', 'running', 'failed', 'canceled'],
  completed: [],
  failed: ['queued', 'running'],
  canceled: ['queued'],
} as const;

export type SessionTransitionValidationCode =
  | 'allowed'
  | 'unknown_state'
  | 'same_state'
  | 'terminal_state'
  | 'illegal_transition';

export interface SessionTransitionValidationResult {
  ok: boolean;
  code: SessionTransitionValidationCode;
  message?: string;
}

export function isSessionLifecycleState(
  value: unknown,
): value is SessionLifecycleState {
  return (
    typeof value === 'string' &&
    (SESSION_LIFECYCLE_STATES as readonly string[]).includes(value)
  );
}

export function validateSessionLifecycleTransition(
  from: SessionLifecycleState,
  to: SessionLifecycleState,
): SessionTransitionValidationResult {
  if (!isSessionLifecycleState(from) || !isSessionLifecycleState(to)) {
    return {
      ok: false,
      code: 'unknown_state',
      message: `Unknown session lifecycle transition: ${from} -> ${to}`,
    };
  }

  if (from === to) {
    return {
      ok: false,
      code: 'same_state',
      message: `Session is already ${to}`,
    };
  }

  const allowed = SESSION_LIFECYCLE_TRANSITIONS[from];
  if (allowed.length === 0) {
    return {
      ok: false,
      code: 'terminal_state',
      message: `Session state ${from} is terminal`,
    };
  }

  if (!allowed.includes(to)) {
    return {
      ok: false,
      code: 'illegal_transition',
      message: `Illegal session lifecycle transition: ${from} -> ${to}`,
    };
  }

  return { ok: true, code: 'allowed' };
}
