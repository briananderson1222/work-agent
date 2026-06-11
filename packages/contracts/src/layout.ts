export interface LayoutConfig {
  id: string;
  projectSlug: string;
  type: string;
  name: string;
  slug: string;
  icon?: string;
  description?: string;
  config: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface LayoutMetadata {
  id: string;
  slug: string;
  projectSlug: string;
  type: string;
  name: string;
  icon?: string;
  description?: string;
  plugin?: string;
  tabCount?: number;
}

export interface LayoutAction {
  type: 'prompt' | 'inline-prompt' | 'external' | 'internal';
  label: string;
  icon?: string;
  agent?: string;
  data: string;
}

export interface PluginLayoutComponentRef {
  kind: 'plugin-component';
  name: string;
}

export interface BuiltinLayoutComponentRef {
  kind: 'builtin-component';
  name: string;
}

export interface MCPToolUILayoutComponentRef {
  kind: 'mcp-tool-ui';
  ref: string;
  resourceUri?: string;
  displayMode?: 'inline' | 'fullscreen' | 'pip';
  fallbackComponent?: string;
  initialArguments?: Record<string, unknown>;
  approvalPolicy?: 'inherit' | 'require' | 'read-only';
}

export type LayoutComponentRef =
  | PluginLayoutComponentRef
  | BuiltinLayoutComponentRef
  | MCPToolUILayoutComponentRef;

export interface LayoutTab {
  id: string;
  label: string;
  component: string | LayoutComponentRef;
  icon?: string;
  description?: string;
  actions?: LayoutAction[];
  prompts?: LayoutAction[];
}

export interface LayoutPrompt {
  id: string;
  label: string;
  prompt: string;
  agent?: string;
}

export interface LayoutTemplate {
  id: string;
  name: string;
  description?: string;
  icon?: string;
  type: string;
  config: Record<string, unknown>;
  createdAt: string;
}

export interface LayoutDefinition {
  name: string;
  slug: string;
  icon?: string;
  description?: string;
  plugin?: string;
  requiredProviders?: string[];
  availableAgents?: string[];
  defaultAgent?: string;
  tabs: LayoutTab[];
  actions?: LayoutAction[];
}

export interface LayoutDefinitionMetadata {
  slug: string;
  name: string;
  icon?: string;
  description?: string;
  plugin?: string;
  tabCount: number;
}

export interface MCPToolRefParts {
  serverId: string;
  toolName: string;
}

const MCP_TOOL_REF_PART_PATTERN = /^[^\s/]+$/;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidMcpToolRefPart(value: string): boolean {
  return MCP_TOOL_REF_PART_PATTERN.test(value);
}

export function parseMcpToolRef(ref: string): MCPToolRefParts | null {
  if (!isNonEmptyString(ref) || ref !== ref.trim()) {
    return null;
  }

  const parts = ref.split('/');
  if (parts.length !== 2) {
    return null;
  }

  const [serverId, toolName] = parts;
  if (
    !isNonEmptyString(serverId) ||
    !isNonEmptyString(toolName) ||
    !isValidMcpToolRefPart(serverId) ||
    !isValidMcpToolRefPart(toolName)
  ) {
    return null;
  }

  return { serverId, toolName };
}

export function isValidMcpToolRef(ref: string): boolean {
  return parseMcpToolRef(ref) !== null;
}

export function formatMcpToolRef(serverId: string, toolName: string): string {
  if (
    !isNonEmptyString(serverId) ||
    !isNonEmptyString(toolName) ||
    serverId !== serverId.trim() ||
    toolName !== toolName.trim() ||
    !isValidMcpToolRefPart(serverId) ||
    !isValidMcpToolRefPart(toolName)
  ) {
    throw new TypeError(
      'MCP tool UI refs require non-empty serverId and toolName without whitespace or slashes',
    );
  }

  return `${serverId}/${toolName}`;
}

export function isLayoutComponentRef(
  component: unknown,
): component is LayoutComponentRef {
  if (!component || typeof component !== 'object' || Array.isArray(component)) {
    return false;
  }

  const candidate = component as Partial<LayoutComponentRef>;
  if (
    candidate.kind === 'plugin-component' ||
    candidate.kind === 'builtin-component'
  ) {
    return isNonEmptyString(candidate.name);
  }

  if (candidate.kind === 'mcp-tool-ui') {
    return isNonEmptyString(candidate.ref) && isValidMcpToolRef(candidate.ref);
  }

  return false;
}

export function normalizeLayoutComponentRef(
  component: string | LayoutComponentRef,
): LayoutComponentRef {
  if (typeof component === 'string') {
    return { kind: 'plugin-component', name: component };
  }

  if (!isLayoutComponentRef(component)) {
    throw new TypeError('Invalid layout component reference');
  }

  return component;
}
