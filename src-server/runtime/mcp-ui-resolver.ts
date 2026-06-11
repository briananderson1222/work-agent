import { parseMcpToolRef } from '@stallion-ai/contracts/layout';
import type {
  MCPToolUIResolution,
  MCPToolUIResolutionStatus,
} from '@stallion-ai/shared/mcp';
import { mcpUiResolveTotal } from '../telemetry/metrics.js';

interface MCPUIResolverService {
  listIntegrations: () => Promise<Array<{ id: string }>>;
  getConnectionStatus?: (
    agentSlug: string,
    toolId: string,
  ) => { connected: boolean; error?: string } | undefined;
  getAgentTools?: (agentSlug: string) => unknown[];
  getMCPToolCatalog?: () => unknown[] | Promise<unknown[]>;
  listTools?: () => unknown[] | Promise<unknown[]>;
}

interface ParsedMCPToolRef {
  serverId: string;
  toolName: string;
}

export async function resolveMCPToolUIRef(
  service: MCPUIResolverService,
  ref: string,
  agentSlug = 'default',
): Promise<MCPToolUIResolution> {
  const parsed = parseMcpToolRef(ref);
  if (!parsed) {
    return recordResolution({
      status: 'invalid_ref',
      ref,
      reason: 'Expected canonical <serverId>/<toolName> reference',
    });
  }

  const integrations = await service.listIntegrations();
  if (!integrations.some((integration) => integration.id === parsed.serverId)) {
    return recordResolution({
      status: 'missing_server',
      ref,
      ...parsed,
      reason: 'MCP server is not installed',
    });
  }

  const connection = service.getConnectionStatus?.(agentSlug, parsed.serverId);
  if (connection && !connection.connected) {
    return recordResolution({
      status: 'missing_server',
      ref,
      ...parsed,
      reason: 'MCP server is not connected',
    });
  }

  const tools = await getToolCatalog(service, agentSlug);
  const tool = tools.find((candidate) => matchesToolRef(candidate, parsed));
  if (!tool) {
    return recordResolution({
      status: 'missing_tool',
      ref,
      ...parsed,
      reason: 'MCP tool was not discovered for this server',
    });
  }

  const resourceUri = extractResourceUri(tool);
  if (!resourceUri) {
    return recordResolution({
      status: 'missing_resource',
      ref,
      ...parsed,
      reason: 'MCP tool does not expose UI resource metadata',
    });
  }

  return recordResolution({
    status: 'success',
    ref,
    ...parsed,
    resourceUri,
  });
}

async function getToolCatalog(
  service: MCPUIResolverService,
  agentSlug: string,
): Promise<unknown[]> {
  if (service.getMCPToolCatalog) return service.getMCPToolCatalog();
  if (service.listTools) return service.listTools();
  return service.getAgentTools?.(agentSlug) ?? [];
}

function matchesToolRef(tool: unknown, ref: ParsedMCPToolRef): boolean {
  if (!isRecord(tool)) return false;

  const serverId = stringField(tool, 'serverId') ?? stringField(tool, 'server');
  const originalName =
    stringField(tool, 'originalName') ??
    stringField(tool, 'toolName') ??
    stringField(tool, 'name');
  const prefixedName = `${ref.serverId}_${ref.toolName}`;

  return (
    serverId === ref.serverId &&
    (originalName === ref.toolName ||
      stringField(tool, 'name') === prefixedName)
  );
}

function extractResourceUri(tool: unknown): string | undefined {
  if (!isRecord(tool)) return undefined;

  const ui = nestedRecord(tool, 'ui');
  const meta = nestedRecord(tool, '_meta') ?? nestedRecord(tool, 'meta');
  const metaUi = meta ? nestedRecord(meta, 'ui') : undefined;
  const resource =
    nestedRecord(tool, 'resource') ?? nestedRecord(meta, 'resource');

  return (
    stringField(ui, 'resourceUri') ??
    stringField(metaUi, 'resourceUri') ??
    stringField(tool, 'resourceUri') ??
    stringField(resource, 'uri')
  );
}

function recordResolution(result: MCPToolUIResolution): MCPToolUIResolution {
  const attrs: Record<string, string> = {
    source: 'layout',
    component_kind: 'mcp-tool-ui',
    outcome: result.status,
    reason: telemetryReason(result.status),
    has_server_ref: String(Boolean(result.serverId)),
    has_tool_ref: String(Boolean(result.toolName)),
  };

  mcpUiResolveTotal.add(1, attrs);
  return result;
}

function telemetryReason(status: MCPToolUIResolutionStatus): string {
  switch (status) {
    case 'invalid_ref':
      return 'invalid_ref';
    case 'missing_server':
      return 'server_unavailable';
    case 'missing_tool':
      return 'tool_unavailable';
    case 'missing_resource':
      return 'resource_missing';
    case 'unsupported':
      return 'unsupported_resource';
    case 'success':
      return 'resolved';
    default:
      return 'unknown';
  }
}

function nestedRecord(
  record: Record<string, unknown> | undefined,
  key: string,
): Record<string, unknown> | undefined {
  const value = record?.[key];
  return isRecord(value) ? value : undefined;
}

function stringField(
  record: Record<string, unknown> | undefined,
  key: string,
): string | undefined {
  const value = record?.[key];
  return typeof value === 'string' ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export type { MCPToolUIResolutionStatus };
