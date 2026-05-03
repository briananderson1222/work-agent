import type {
  OrchestrationSessionDetail,
  OrchestrationSessionSummary,
  TerminalProcessDetail,
  TerminalProcessSummary,
} from '@stallion-ai/contracts/orchestration';
import type { ProviderKind } from '@stallion-ai/contracts/provider';
import type { UIBlock } from '@stallion-ai/contracts/ui-block';

export type OrchestrationProviderKind = ProviderKind;
export type {
  OrchestrationSessionDetail,
  OrchestrationSessionSummary,
  TerminalProcessDetail,
  TerminalProcessSummary,
};

export interface ConversationSummary {
  id: string;
  resourceId?: string;
  title?: string;
  createdAt: string;
  updatedAt: string;
  messageCount?: number;
}

export interface ConversationLookup {
  id: string;
  agentSlug: string;
  projectSlug?: string;
  title?: string;
}

export interface ConversationMessagePart {
  type: string;
  content?: string;
  url?: string;
  mediaType?: string;
  name?: string;
  server?: string;
  toolName?: string;
  originalName?: string;
  toolCallId?: string;
  uiBlock?: UIBlock;
}

export interface ConversationMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp?: string;
  traceId?: string;
  contentParts?: ConversationMessagePart[];
}

export interface ChatAttachmentInput {
  data: string;
  type: string;
}

export interface OrchestrationProviderSummary {
  provider: OrchestrationProviderKind;
  activeSessions: number;
  prerequisites: Array<{
    id?: string;
    key?: string;
    name: string;
    status: string;
    description?: string;
  }>;
}

export type SessionBoardLifecycleState =
  | 'queued'
  | 'running'
  | 'needs_input'
  | 'review_pending'
  | 'blocked'
  | 'completed'
  | 'failed'
  | 'canceled';

export interface SessionBoardItem {
  sessionId: string;
  provider: string;
  runtimeKind: string;
  agentType: 'managed' | 'connected' | 'acp' | 'unknown';
  lifecycleState: SessionBoardLifecycleState;
  previousLifecycleState?: SessionBoardLifecycleState;
  transitionReason?: string;
  transitionSource?: string;
  pendingReview: boolean;
  blockedReason?: string;
  projectSlug: string;
  projectLayoutSlug?: string;
  assignedAgentSlug?: string;
  model?: string;
  status: 'connecting' | 'ready' | 'running' | 'error' | 'closed';
  createdAt: string;
  updatedAt: string;
  lastEventAt?: string;
  lastEventMethod?: string;
  isLoaded: boolean;
  isPersisted: boolean;
  eventCount: number;
  retryEligible: boolean;
  openHref: string;
}

export type OrchestrationCommandInput =
  | {
      type: 'startSession';
      input: {
        threadId: string;
        provider: OrchestrationProviderKind;
        modelId?: string;
        modelOptions?: Record<string, unknown>;
        cwd?: string;
        metadata?: Record<string, unknown>;
      };
    }
  | {
      type: 'sendTurn';
      input: {
        threadId: string;
        input: string;
        modelId?: string;
        modelOptions?: Record<string, unknown>;
      };
    }
  | {
      type: 'respondToRequest';
      threadId: string;
      requestId: string;
      decision: 'accept' | 'acceptForSession' | 'decline' | 'cancel';
    }
  | {
      type: 'interruptTurn';
      threadId: string;
      turnId?: string;
    }
  | {
      type: 'stopSession';
      threadId: string;
    };

export interface OrchestrationCommandReceipt {
  commandId: string;
  threadId: string;
  commandType: OrchestrationCommandInput['type'];
  status: 'accepted' | 'rejected' | 'failed';
  createdAt: string;
}

export interface OrchestrationCommandDispatchResult<T = unknown> {
  receipt: OrchestrationCommandReceipt;
  result: T;
}
