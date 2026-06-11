import {
  type LayoutComponentRef,
  normalizeLayoutComponentRef,
} from '@stallion-ai/contracts';
import { FullScreenError, LayoutHeader } from '@stallion-ai/sdk';
import { ChatSetupNotice } from '../components/ChatSetupNotice';
import { MCPToolUIFrame } from '../components/mcp-ui/MCPToolUIFrame';
import { pluginRegistry } from '../core/PluginRegistry';
import type {
  AgentQuickPrompt,
  AgentSummary,
  LayoutDefinition,
  LayoutTab,
} from '../types';
import { log } from '../utils/logger';

export interface AgentLayoutProps {
  agent?: AgentSummary;
  layout?: LayoutDefinition;
  activeTab?: LayoutTab;
  onLaunchPrompt?: (prompt: AgentQuickPrompt) => void;
  onLaunchWorkflow?: (workflowId: string) => void;
  onShowChat?: () => void;
  onRequestAuth?: () => Promise<boolean>;
  onSendToChat?: (text: string, agent?: string) => void;
}

export type AgentLayoutComponent = (props: AgentLayoutProps) => JSX.Element;

// Builtin layout components are explicit so plugin names cannot accidentally
// shadow internal surfaces or fall through silently.
const builtinRegistry: Record<string, AgentLayoutComponent> = {};
const loggedComponents = new Set<string>();

const DefaultLayout: AgentLayoutComponent = ({ layout, onShowChat }) => (
  <div className="workspace-default">
    <div className="workspace-default__empty">
      <svg
        className="workspace-default__icon"
        width="48"
        height="48"
        viewBox="0 0 48 48"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="6" y="10" width="36" height="28" rx="4" />
        <path d="M6 18h36" />
        <circle cx="14" cy="14" r="1.5" fill="currentColor" stroke="none" />
        <circle cx="20" cy="14" r="1.5" fill="currentColor" stroke="none" />
        <circle cx="26" cy="14" r="1.5" fill="currentColor" stroke="none" />
        <path d="M16 28l4-4 3 3 5-5 4 4" opacity="0.5" />
      </svg>
      <h3 className="workspace-default__title">{layout?.name || 'Layout'}</h3>
      <p className="workspace-default__desc">
        Start a conversation or schedule an automated job to get things moving.
      </p>
      <div className="workspace-default__actions">
        <button
          type="button"
          className="workspace-default__btn"
          onClick={() => onShowChat?.()}
        >
          Open Chat
        </button>
      </div>
      <ChatSetupNotice />
    </div>
  </div>
);

const UnsupportedLayoutComponent: AgentLayoutComponent = ({ activeTab }) => {
  const component = activeTab?.component;
  let detail = 'This layout tab references a component Stallion cannot render.';

  if (typeof component === 'string') {
    detail = `Plugin layout component "${component}" is not installed or registered.`;
  } else if (component?.kind === 'builtin-component') {
    detail = `Builtin layout component "${component.name}" is not supported.`;
  } else if (component?.kind === 'mcp-tool-ui') {
    detail = `MCP UI layout component "${component.ref}" is not available in this build.`;
  } else if (component && typeof component === 'object') {
    detail = 'This layout tab uses an unsupported layout component reference.';
  }

  return (
    <div className="workspace-default" role="status">
      <div className="workspace-default__empty">
        <h3 className="workspace-default__title">Unsupported layout tab</h3>
        <p className="workspace-default__desc">{detail}</p>
      </div>
    </div>
  );
};

const MCPToolUILayout: AgentLayoutComponent = ({
  activeTab,
  layout,
  onLaunchPrompt,
  ...props
}) => {
  const component = activeTab?.component;
  let normalized: LayoutComponentRef;

  try {
    normalized = normalizeLayoutComponentRef(
      component as string | LayoutComponentRef,
    );
  } catch {
    return <UnsupportedLayoutComponent activeTab={activeTab} />;
  }

  if (normalized.kind !== 'mcp-tool-ui') {
    return <UnsupportedLayoutComponent activeTab={activeTab} />;
  }

  const fallbackComponentName =
    typeof (normalized as { fallbackComponent?: unknown }).fallbackComponent ===
    'string'
      ? (normalized as { fallbackComponent: string }).fallbackComponent
      : undefined;
  const fallbackComponent = fallbackComponentName
    ? pluginRegistry.getLayout(fallbackComponentName)
    : undefined;
  const renderFallback = fallbackComponent
    ? () => {
        const FallbackComponent = fallbackComponent as AgentLayoutComponent;
        return (
          <FallbackComponent
            layout={layout}
            activeTab={activeTab}
            onLaunchPrompt={onLaunchPrompt}
            {...props}
          />
        );
      }
    : undefined;

  return (
    <MCPToolUIFrame
      component={normalized}
      fallbackComponent={renderFallback}
      fallbackComponentName={
        fallbackComponent ? fallbackComponentName : undefined
      }
    />
  );
};

builtinRegistry.default = DefaultLayout;

function resolvePluginLayoutComponent(
  componentId: string,
): AgentLayoutComponent {
  const pluginComponent = pluginRegistry.getLayout(componentId);
  if (pluginComponent) {
    if (!loggedComponents.has(componentId)) {
      log.plugin(`Loaded layout component: ${componentId}`);
      loggedComponents.add(componentId);
    }
    return pluginComponent as AgentLayoutComponent;
  }

  return UnsupportedLayoutComponent;
}

export function resolveLayoutComponent(
  component?: string | LayoutComponentRef,
): AgentLayoutComponent {
  if (!component) return DefaultLayout;

  let normalized: LayoutComponentRef;
  try {
    normalized = normalizeLayoutComponentRef(component);
  } catch {
    return UnsupportedLayoutComponent;
  }

  switch (normalized.kind) {
    case 'plugin-component':
      return resolvePluginLayoutComponent(normalized.name);
    case 'builtin-component':
      return builtinRegistry[normalized.name] ?? UnsupportedLayoutComponent;
    case 'mcp-tool-ui':
      return MCPToolUILayout;
    default:
      return UnsupportedLayoutComponent;
  }
}

interface LayoutRendererProps extends AgentLayoutProps {
  componentId?: string | LayoutComponentRef;
  onRefresh?: () => void;
  loading?: boolean;
  activeTabId?: string;
  onTabChange?: (tabId: string) => void;
  refreshKey?: number;
}

export function LayoutRenderer({
  componentId,
  layout,
  activeTab,
  onRefresh,
  loading,
  activeTabId,
  onTabChange,
  onLaunchPrompt,
  refreshKey = 0,
  ...props
}: LayoutRendererProps) {
  try {
    return (
      <>
        {layout && (
          <LayoutHeader
            layoutName={layout.name}
            tabs={layout.tabs?.map((tab) => ({
              id: tab.id,
              label: tab.label,
              icon: tab.icon,
            }))}
            activeTabId={activeTabId}
            onTabChange={onTabChange}
            actions={layout.actions}
            layoutPrompts={layout.globalPrompts}
            onLayoutPromptSelect={onLaunchPrompt}
            onLaunchAction={
              onLaunchPrompt
                ? (action) =>
                    onLaunchPrompt({
                      id: action.data,
                      label: action.label,
                      prompt:
                        action.type === 'inline-prompt'
                          ? action.data
                          : action.label,
                    })
                : undefined
            }
            title={activeTab?.label || layout.name}
            description={activeTab?.description || layout.description || ''}
            tabActions={activeTab?.actions as any}
            tabPrompts={activeTab?.prompts as any}
            onTabPromptSelect={
              onLaunchPrompt
                ? (action: any) =>
                    onLaunchPrompt({
                      id: action.data || action.id,
                      label: action.label,
                      prompt:
                        action.type === 'inline-prompt'
                          ? action.data
                          : action.prompt || action.label,
                    })
                : undefined
            }
            onRefresh={onRefresh}
            loading={loading}
          />
        )}
        {layout?.tabs?.length
          ? // Only mount the active tab to avoid duplicate data fetching
            layout.tabs.map((tab) => {
              const isActive = tab.id === activeTabId;
              if (!isActive) return null;
              const Component = resolveLayoutComponent(tab.component);
              return (
                <div key={tab.id} className="workspace-tab-content">
                  <Component
                    key={`${tab.id}-${refreshKey}`}
                    layout={layout}
                    activeTab={tab}
                    onLaunchPrompt={onLaunchPrompt}
                    {...props}
                  />
                </div>
              );
            })
          : // Fallback for layouts without tabs
            (() => {
              const Component = resolveLayoutComponent(componentId);
              return (
                <Component
                  key={refreshKey}
                  layout={layout}
                  activeTab={activeTab}
                  onLaunchPrompt={onLaunchPrompt}
                  {...props}
                />
              );
            })()}
      </>
    );
  } catch (error) {
    log.api('Error rendering layout:', error);
    return (
      <FullScreenError
        title="Error loading layout"
        description="Something unexpected happened while rendering this layout."
        onRetry={() => window.location.reload()}
      />
    );
  }
}
