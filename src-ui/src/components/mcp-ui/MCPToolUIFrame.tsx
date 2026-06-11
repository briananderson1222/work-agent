import type {
  MCPToolRefParts,
  MCPToolUILayoutComponentRef,
} from '@stallion-ai/contracts/layout';
import { parseMcpToolRef } from '@stallion-ai/contracts/layout';
import type { MCPToolUIResolutionStatus } from '@stallion-ai/shared/mcp';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useApiBase } from '../../contexts/ApiBaseContext';
import {
  type ApiEnvelope,
  apiRequest,
  unwrapApiData,
} from '../../lib/apiClient';
import './MCPToolUIFrame.css';

interface MCPToolUIResolution {
  status: MCPToolUIResolutionStatus | 'error';
  ref: string;
  serverId?: string;
  toolName?: string;
  resourceUri?: string;
  url?: string;
  reason?: string;
}

type MCPToolUIFrameStatus = MCPToolUIResolution['status'] | 'loading';
type FallbackComponent = ReactNode | (() => ReactNode);

export interface MCPToolUIFrameProps {
  component: MCPToolUILayoutComponentRef;
  fallbackComponent?: FallbackComponent;
  fallbackComponentName?: string;
  apiBase?: string;
}

const STATUS_COPY: Record<
  MCPToolUIFrameStatus,
  { title: string; description: string }
> = {
  loading: {
    title: 'Loading MCP UI',
    description: 'Resolving the MCP tool UI resource.',
  },
  invalid_ref: {
    title: 'Invalid MCP UI reference',
    description: 'Use the canonical serverId/toolName reference format.',
  },
  missing_server: {
    title: 'MCP server unavailable',
    description: 'The referenced MCP server is not installed or connected.',
  },
  missing_tool: {
    title: 'MCP tool unavailable',
    description: 'The referenced tool was not discovered for this MCP server.',
  },
  missing_resource: {
    title: 'MCP UI resource missing',
    description: 'This MCP tool does not expose renderable UI metadata.',
  },
  unsupported: {
    title: 'MCP UI unsupported',
    description: 'The resolved MCP UI resource cannot be rendered safely here.',
  },
  success: {
    title: 'MCP UI resource resolved',
    description:
      'Remote MCP UI resources are unsupported until Stallion has a trusted host security model.',
  },
  error: {
    title: 'MCP UI failed to load',
    description: 'The resolver returned an unexpected error.',
  },
};

export function MCPToolUIFrame({
  component,
  fallbackComponent,
  fallbackComponentName,
  apiBase,
}: MCPToolUIFrameProps) {
  const apiContext = useApiBase();
  const baseUrl = apiBase ?? apiContext.apiBase;
  const refParts = parseMcpToolRef(component.ref);

  const resolution = useQuery<MCPToolUIResolution>({
    queryKey: ['mcp-tool-ui', component.ref, baseUrl],
    queryFn: () =>
      fetchMCPToolUIResolution(baseUrl, refParts as MCPToolRefParts),
    enabled: !!refParts,
    retry: false,
  });

  if (!refParts) {
    return (
      <MCPToolUIStatus
        status="invalid_ref"
        ref={component.ref}
        reason="Expected canonical <serverId>/<toolName> reference"
        fallbackComponent={fallbackComponent}
        fallbackComponentName={fallbackComponentName}
      />
    );
  }

  if (resolution.isLoading) {
    return <MCPToolUIStatus status="loading" ref={component.ref} />;
  }

  if (resolution.isError) {
    return (
      <MCPToolUIStatus
        status="error"
        ref={component.ref}
        serverId={refParts.serverId}
        toolName={refParts.toolName}
        reason={errorMessage(resolution.error)}
        fallbackComponent={fallbackComponent}
        fallbackComponentName={fallbackComponentName}
      />
    );
  }

  const data = resolution.data;
  if (!data || data.status !== 'success') {
    return (
      <MCPToolUIStatus
        status={data?.status ?? 'error'}
        ref={component.ref}
        serverId={data?.serverId ?? refParts.serverId}
        toolName={data?.toolName ?? refParts.toolName}
        reason={data?.reason}
        fallbackComponent={fallbackComponent}
        fallbackComponentName={fallbackComponentName}
      />
    );
  }

  return (
    <MCPToolUIStatus
      status="unsupported"
      ref={component.ref}
      serverId={data.serverId}
      toolName={data.toolName}
      reason="Remote MCP UI resources are unsupported until Stallion has a trusted host security model. No iframe, bridge, or tool proxy is enabled."
      resourceUri={data.resourceUri ?? data.url}
      approvalPolicy={component.approvalPolicy}
      fallbackComponent={fallbackComponent}
      fallbackComponentName={fallbackComponentName}
    />
  );
}

function ApprovalPolicyNotice({ approvalPolicy }: { approvalPolicy?: string }) {
  if (!approvalPolicy) return null;

  return (
    <p className="mcp-tool-ui-frame__approval">
      Approval policy requested: {approvalPolicy}. This milestone does not
      enforce MCP UI approvals because no iframe bridge or tool proxy is
      enabled.
    </p>
  );
}

function MCPToolUIStatus({
  status,
  ref,
  serverId,
  toolName,
  resourceUri,
  reason,
  approvalPolicy,
  fallbackComponent,
  fallbackComponentName,
}: Omit<MCPToolUIResolution, 'status'> & {
  status: MCPToolUIFrameStatus;
  approvalPolicy?: string;
  fallbackComponent?: FallbackComponent;
  fallbackComponentName?: string;
}) {
  const copy = STATUS_COPY[status] ?? STATUS_COPY.error;
  const fallback = renderFallback(fallbackComponent);

  return (
    <section className="mcp-tool-ui-frame" aria-label="MCP tool UI">
      <div className="mcp-tool-ui-frame__status" role="status">
        <div className="mcp-tool-ui-frame__message">
          <p className="mcp-tool-ui-frame__eyebrow">MCP tool UI</p>
          <h3 className="mcp-tool-ui-frame__title">{copy.title}</h3>
          <p className="mcp-tool-ui-frame__description">
            {reason || copy.description}
          </p>
          <ApprovalPolicyNotice approvalPolicy={approvalPolicy} />
          <MCPToolUIMetadata
            ref={ref}
            serverId={serverId}
            toolName={toolName}
            resourceUri={resourceUri}
            fallbackComponentName={fallbackComponentName}
          />
          <MCPToolUIFallback fallback={fallback} />
        </div>
      </div>
    </section>
  );
}

function MCPToolUIMetadata({
  ref,
  serverId,
  toolName,
  resourceUri,
  fallbackComponentName,
}: Pick<
  MCPToolUIResolution,
  'ref' | 'serverId' | 'toolName' | 'resourceUri'
> & {
  fallbackComponentName?: string;
}) {
  return (
    <div className="mcp-tool-ui-frame__meta" aria-label="MCP UI details">
      <MCPToolUIPill label="ref" value={ref} />
      <MCPToolUIPill label="server" value={serverId} />
      <MCPToolUIPill label="tool" value={toolName} />
      <MCPToolUIPill label="resource" value={resourceUri} />
      <MCPToolUIPill label="fallback" value={fallbackComponentName} />
    </div>
  );
}

function MCPToolUIPill({ label, value }: { label: string; value?: string }) {
  if (!value) return null;
  return (
    <span className="mcp-tool-ui-frame__pill">
      {label}: {value}
    </span>
  );
}

function MCPToolUIFallback({ fallback }: { fallback: ReactNode }) {
  if (!fallback) return null;
  return <div className="mcp-tool-ui-frame__fallback">{fallback}</div>;
}

function renderFallback(fallbackComponent?: FallbackComponent) {
  if (!fallbackComponent) return null;
  if (typeof fallbackComponent === 'function') return fallbackComponent();
  return fallbackComponent;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown MCP UI error';
}

async function fetchMCPToolUIResolution(
  apiBase: string,
  refParts: MCPToolRefParts,
): Promise<MCPToolUIResolution> {
  const envelope = await apiRequest<ApiEnvelope<MCPToolUIResolution>>(
    `${apiBase}/integrations/${encodeURIComponent(refParts.serverId)}/ui/${encodeURIComponent(refParts.toolName)}`,
  );

  return unwrapApiData(envelope, 'MCP UI resolver returned no data');
}
