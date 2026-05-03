import type {
  ProviderSendTurnInput,
  ProviderSession,
  ProviderSessionStartInput,
} from './provider.js';
import type { RunFailureKind, RunStatus } from './runs.js';
import type { CanonicalRuntimeEvent } from './runtime-events.js';
import type {
  SessionLifecycleState,
  SessionTransitionReason,
  SessionTransitionSource,
} from './session-lifecycle.js';

export type OrchestrationCommand =
  | { type: 'startSession'; input: ProviderSessionStartInput }
  | { type: 'sendTurn'; input: ProviderSendTurnInput }
  | { type: 'interruptTurn'; threadId: string; turnId?: string }
  | {
      type: 'respondToRequest';
      threadId: string;
      requestId: string;
      decision: 'accept' | 'acceptForSession' | 'decline' | 'cancel';
    }
  | { type: 'stopSession'; threadId: string };

export interface OrchestrationCommandReceipt {
  commandId: string;
  threadId: string;
  commandType: OrchestrationCommand['type'];
  status: 'accepted' | 'rejected' | 'failed';
  createdAt: string;
}

export interface OrchestrationCommandDispatchResult<T = unknown> {
  receipt: OrchestrationCommandReceipt;
  result: T;
}

export interface OrchestrationSessionSummary extends ProviderSession {
  isLoaded: boolean;
  isPersisted: boolean;
  eventCount: number;
  lastEventAt?: string;
  lastEventMethod?: CanonicalRuntimeEvent['method'];
  lifecycleState?: SessionLifecycleState;
  previousLifecycleState?: SessionLifecycleState;
  transitionReason?: SessionTransitionReason;
  transitionSource?: SessionTransitionSource;
  pendingReview?: boolean;
  blockedReason?: string;
  projectSlug?: string;
  projectLayoutSlug?: string;
  assignedAgentSlug?: string;
}

export interface OrchestrationSessionDetail {
  session: OrchestrationSessionSummary;
  events: CanonicalRuntimeEvent[];
}

export type AgentRunStatus = RunStatus;

export type AgentRunFailureKind = RunFailureKind;

export interface AgentRunSummary {
  runId: string;
  sessionId: string;
  providerId: string;
  source: 'orchestration';
  executionClass: 'managed' | 'connected' | 'unknown';
  status: AgentRunStatus;
  cwd?: string;
  runtimeThreadId?: string;
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
  failureKind?: AgentRunFailureKind;
  failureMessage?: string;
  retryEligible: boolean;
  attempt: number;
  eventCount: number;
}

export interface SessionBoardItem {
  sessionId: string;
  provider: string;
  runtimeKind: string;
  agentType: 'managed' | 'connected' | 'acp' | 'unknown';
  lifecycleState: SessionLifecycleState;
  previousLifecycleState?: SessionLifecycleState;
  transitionReason?: SessionTransitionReason;
  transitionSource?: SessionTransitionSource;
  pendingReview: boolean;
  blockedReason?: string;
  projectSlug: string;
  projectLayoutSlug?: string;
  assignedAgentSlug?: string;
  model?: string;
  status: ProviderSession['status'];
  createdAt: string;
  updatedAt: string;
  lastEventAt?: string;
  lastEventMethod?: CanonicalRuntimeEvent['method'];
  isLoaded: boolean;
  isPersisted: boolean;
  eventCount: number;
  retryEligible: boolean;
  openHref: string;
}

export interface TerminalProcessSummary {
  kind: 'terminal';
  sessionId: string;
  projectSlug: string;
  terminalId: string;
  cwd: string;
  status: 'starting' | 'running' | 'exited';
  pid: number | null;
  exitCode: number | null;
  hasRunningSubprocess: boolean;
  cols: number;
  rows: number;
}

export interface TerminalProcessDetail {
  process: TerminalProcessSummary;
  history: string;
}
