import type { ChatMessage, FileAttachment } from '@stallion-ai/contracts/chat';
import type { ProviderKind } from '@stallion-ai/contracts/provider';
import type { PlanArtifact } from './utils/planArtifacts';

export type { ChatMessage, FileAttachment } from '@stallion-ai/contracts/chat';
export type {
  LayoutAction,
  LayoutDefinition,
  LayoutDefinitionMetadata,
  LayoutPrompt,
  LayoutTab,
} from '@stallion-ai/contracts/layout';
export type { WorkflowMetadata } from '@stallion-ai/contracts/runtime';

// Canonical API-response shape lives in @stallion-ai/sdk; re-exported here
// for existing importers.
export type { AgentSummary } from '@stallion-ai/sdk';

export type ChatSessionSource = 'manual' | 'prompt' | 'workflow';

export type ChatSessionStatus = 'idle' | 'sending' | 'error';

export interface ChatSession {
  id: string;
  conversationId?: string;
  agentSlug: string;
  agentName: string;
  title: string;
  source: ChatSessionSource;
  sourceId?: string;
  messages: ChatMessage[];
  input: string;
  attachments: FileAttachment[];
  queuedMessages: string[];
  status: ChatSessionStatus;
  isThinking?: boolean;
  error?: string | null;
  createdAt: number;
  updatedAt: number;
  hasUnread: boolean;
  provider?: ProviderKind;
  providerOptions?: Record<string, unknown>;
  model?: string;
  orchestrationProvider?: ProviderKind;
  orchestrationModel?: string;
  orchestrationStatus?: string;
  inputHistory: string[];
  abortController?: AbortController;
  projectSlug?: string;
  projectName?: string;
  focusDirectoryId?: string;
  executionMode?: 'runtime' | 'provider-managed';
  executionScope?: 'project' | 'global';
  runtimeConnectionId?: string;
  providerId?: string;
  currentModeId?: string | null;
  planArtifact?: PlanArtifact | null;
  pendingApprovals?: string[];
  isProcessingStep?: boolean;
}

export interface Tool {
  id: string;
  name: string;
  displayName?: string;
  description?: string;
  kind?: 'mcp' | 'builtin' | 'custom';
  transport?: string;
  enabled?: boolean;
  parameters?: any;
  server?: string;
  toolName?: string;
}

export interface WorkflowFile {
  id: string;
  name: string;
  path: string;
  extension: string;
  lastModified: string;
  content?: string;
}

export type { TemplateVariable } from '@stallion-ai/contracts/config';
export type AppConfig = Partial<
  import('@stallion-ai/contracts/config').AppConfig
>;

export type NavigationView =
  | { type: 'agents' }
  | { type: 'agent-detail'; slug: string }
  | { type: 'agent-new' }
  | {
      type: 'agent-edit';
      slug: string;
      initialTab?:
        | 'basic'
        | 'model'
        | 'tools'
        | 'commands'
        | 'skills'
        | 'runtime'
        | 'connection';
    }
  | { type: 'agent-tools'; slug: string }
  | { type: 'workflows'; slug: string }
  | { type: 'prompts' }
  | { type: 'playbooks' }
  | { type: 'connections' }
  | { type: 'connections-providers' }
  | { type: 'connections-provider-edit'; id: string }
  | { type: 'connections-runtimes' }
  | { type: 'connections-runtime-edit'; id: string }
  | { type: 'connections-acp' }
  | { type: 'connections-tools' }
  | { type: 'connections-tool-edit'; id: string }
  | { type: 'connections-knowledge' }
  | {
      type: 'registry';
      tab?: 'agents' | 'skills' | 'integrations' | 'plugins' | 'installed';
      /** Deep-linked item to preselect (e.g. /skills/<name>). */
      itemId?: string;
    }
  | { type: 'review-queue' }
  | { type: 'monitoring' }
  | { type: 'schedule' }
  | { type: 'settings' }
  | { type: 'profile' }
  | { type: 'notifications' }
  | { type: 'project'; slug: string }
  | { type: 'project-session-board'; slug: string }
  | { type: 'project-new' }
  | { type: 'project-edit'; slug: string }
  | { type: 'layout'; projectSlug: string; layoutSlug: string }
  /**
   * Root route while project data resolves. The home effect in App.tsx picks
   * the last-viewed (or seeded) project chat via setLayout; project-new is the
   * explicit fallback only when no projects exist at all.
   */
  | { type: 'home' };

export type DockMode = 'bottom' | 'right' | 'bottom-inline';
