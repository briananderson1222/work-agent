export type AgentType = 'managed' | 'connected' | 'acp';

export type AgentEditorTabKey =
  | 'basic'
  | 'skills'
  | 'tools'
  | 'commands'
  | 'runtime'
  | 'connection';

export interface AgentEditorTab {
  key: AgentEditorTabKey;
  label: string;
}

export interface RuntimeConnectionShape {
  id?: string;
  type?: string;
  config?: {
    executionClass?: unknown;
  };
}

export interface AgentCapabilityProfile {
  type: AgentType;
  requiresPrompt: boolean;
  supportsSkills: boolean;
  supportsTools: boolean;
  supportsCommands: boolean;
  editorTabs: AgentEditorTab[];
}

const MANAGED_TABS: AgentEditorTab[] = [
  { key: 'basic', label: 'Basic' },
  { key: 'skills', label: 'Skills' },
  { key: 'tools', label: 'Tools' },
  { key: 'commands', label: 'Commands' },
];

const CONNECTED_TABS: AgentEditorTab[] = [
  { key: 'basic', label: 'Basic' },
  { key: 'runtime', label: 'Runtime' },
];

const ACP_TABS: AgentEditorTab[] = [
  { key: 'basic', label: 'Basic' },
  { key: 'connection', label: 'Connection' },
];

const KNOWN_MANAGED_RUNTIME_IDS = new Set([
  'bedrock-runtime',
  'ollama-runtime',
]);

const PROFILES: Record<AgentType, AgentCapabilityProfile> = {
  managed: {
    type: 'managed',
    requiresPrompt: true,
    supportsSkills: true,
    supportsTools: true,
    supportsCommands: true,
    editorTabs: MANAGED_TABS,
  },
  connected: {
    type: 'connected',
    requiresPrompt: false,
    supportsSkills: false,
    supportsTools: false,
    supportsCommands: false,
    editorTabs: CONNECTED_TABS,
  },
  acp: {
    type: 'acp',
    requiresPrompt: false,
    supportsSkills: false,
    supportsTools: false,
    supportsCommands: false,
    editorTabs: ACP_TABS,
  },
};

export function resolveAgentTypeFromRuntimeConnection(
  runtimeConnectionId?: string | null,
  runtimeConnection?: RuntimeConnectionShape | null,
): AgentType {
  if (runtimeConnectionId === 'acp' || runtimeConnection?.type === 'acp') {
    return 'acp';
  }
  if (
    runtimeConnectionId &&
    KNOWN_MANAGED_RUNTIME_IDS.has(runtimeConnectionId)
  ) {
    return 'managed';
  }
  if (runtimeConnection?.config?.executionClass === 'managed') {
    return 'managed';
  }
  if (
    runtimeConnection?.config?.executionClass === 'connected' ||
    runtimeConnectionId
  ) {
    return 'connected';
  }
  return 'managed';
}

export function getAgentCapabilityProfile(
  type: AgentType,
): AgentCapabilityProfile {
  return PROFILES[type];
}

export function getAgentEditorTabs(type: AgentType): AgentEditorTab[] {
  return getAgentCapabilityProfile(type).editorTabs;
}

export function requiresAgentPromptForType(type: AgentType): boolean {
  return getAgentCapabilityProfile(type).requiresPrompt;
}
