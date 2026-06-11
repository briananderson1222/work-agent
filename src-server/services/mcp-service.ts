/**
 * MCP Service - handles MCP tool management and connection status
 */

type MCPConfiguration = any;
type Tool<_T = any> = any;

import type { AgentSpec } from '@stallion-ai/contracts/agent';
import type { ToolDef, ToolMetadata } from '@stallion-ai/contracts/tool';
import type { MCPConnectionStatus } from '@stallion-ai/shared/mcp';
import { zodToJsonSchema } from 'zod-to-json-schema';
import type { ConfigLoader } from '../domain/config-loader.js';
import { mcpLifecycle } from '../telemetry/metrics.js';

// Type extensions for MCP service
interface MCPConfigurationWithClose extends MCPConfiguration {
  close?: () => Promise<void>;
}

// Canonical definition lives in @stallion-ai/shared/mcp; re-exported for compat.
export type { MCPConnectionStatus } from '@stallion-ai/shared/mcp';

export interface IntegrationMetadata {
  type: string;
  transport?: string;
  toolCount?: number;
}

export interface ToolInfo {
  id: string;
  name: string;
  originalName: string;
  server: string | null;
  serverId?: string;
  toolName: string;
  description?: string;
  parameters?: any;
  _meta?: Record<string, unknown>;
  ui?: { resourceUri: string };
  resource?: { uri: string };
}

export class MCPService {
  constructor(
    private configLoader: ConfigLoader,
    private mcpConfigs: Map<string, MCPConfiguration>,
    private mcpConnectionStatus: Map<string, MCPConnectionStatus>,
    private integrationMetadata: Map<string, IntegrationMetadata>,
    private agentTools: Map<string, Tool<any>[]>,
    private toolNameMapping: Map<
      string,
      {
        original: string;
        normalized: string;
        server: string | null;
        tool: string;
      }
    >,
    private logger: any,
  ) {}

  async listIntegrations(): Promise<ToolMetadata[]> {
    return this.configLoader.listIntegrations();
  }

  async getToolAgentMap(): Promise<Record<string, string[]>> {
    return this.configLoader.getToolAgentMap();
  }

  async saveIntegration(def: ToolDef): Promise<void> {
    await this.configLoader.saveIntegration(def.id, def);
  }

  async getIntegration(id: string): Promise<ToolDef> {
    return this.configLoader.loadIntegration(id);
  }

  async deleteIntegration(id: string): Promise<void> {
    await this.configLoader.deleteIntegration(id);
  }

  getAgentTools(slug: string): ToolInfo[] {
    const tools = this.agentTools.get(slug) || [];
    return tools.map((tool: Tool<any> & { description?: string }) =>
      this.toToolInfo(tool),
    );
  }

  // Invoked structurally by mcp-ui-resolver's duck-typed service interface.
  // fallow-ignore-next-line unused-class-members
  getMCPToolCatalog(): ToolInfo[] {
    const catalog = new Map<string, ToolInfo>();

    for (const tools of this.agentTools.values()) {
      for (const tool of tools) {
        const info = this.toToolInfo(
          tool as Tool<any> & { description?: string },
        );
        catalog.set(`${info.server ?? 'local'}:${info.toolName}`, info);
      }
    }

    return Array.from(catalog.values());
  }

  async addToolToAgent(slug: string, toolId: string): Promise<string[]> {
    const agent = await this.configLoader.loadAgent(slug);
    const tools = agent.tools || { mcpServers: [], available: ['*'] };

    if (!tools.mcpServers.some((e) => e === toolId)) {
      tools.mcpServers.push(toolId);
    }

    await this.configLoader.updateAgent(slug, { tools });
    return tools.mcpServers;
  }

  async removeToolFromAgent(slug: string, toolId: string): Promise<void> {
    const agent = await this.configLoader.loadAgent(slug);
    const tools = agent.tools || { mcpServers: [] };

    tools.mcpServers = tools.mcpServers.filter((e) => e !== toolId);

    await this.configLoader.updateAgent(slug, { tools });
  }

  async updateAllowedTools(
    slug: string,
    allowed: string[],
  ): Promise<AgentSpec['tools']> {
    const agent = await this.configLoader.loadAgent(slug);
    const tools = agent.tools || { mcpServers: [] };

    tools.available = allowed;

    await this.configLoader.updateAgent(slug, { tools });
    return tools;
  }

  async updateToolAliases(
    slug: string,
    aliases: Record<string, string>,
  ): Promise<AgentSpec['tools']> {
    const agent = await this.configLoader.loadAgent(slug);
    const tools = agent.tools || { mcpServers: [] };

    tools.aliases = aliases;

    await this.configLoader.updateAgent(slug, { tools });
    return tools;
  }

  getConnectionStatus(
    agentSlug: string,
    toolId: string,
  ): MCPConnectionStatus | undefined {
    return (
      this.mcpConnectionStatus.get(`${agentSlug}:${toolId}`) ??
      this.mcpConnectionStatus.get(toolId)
    );
  }

  getIntegrationMetadata(
    agentSlug: string,
    toolId: string,
  ): IntegrationMetadata | undefined {
    const key = `${agentSlug}:${toolId}`;
    return this.integrationMetadata.get(key);
  }

  async cleanupAgentMCPConfigs(agentSlug: string): Promise<void> {
    for (const [key, config] of this.mcpConfigs.entries()) {
      if (key.startsWith(`${agentSlug}:`)) {
        await (config as MCPConfigurationWithClose).close?.();
        mcpLifecycle.add(1, {
          event: 'disconnect',
          server: key.slice(agentSlug.length + 1),
        });
        this.mcpConfigs.delete(key);
        this.mcpConnectionStatus.delete(key);
        this.integrationMetadata.delete(key);
      }
    }
  }

  private toToolInfo(tool: Tool<any> & { description?: string }): ToolInfo {
    const mapping = this.toolNameMapping.get(tool.name);

    // Convert Zod schema to JSON schema if parameters is a Zod object
    let parameters = tool.parameters;
    if (parameters && typeof parameters === 'object' && '_def' in parameters) {
      try {
        parameters = zodToJsonSchema(parameters);
      } catch (error) {
        this.logger.warn('Failed to convert Zod schema to JSON schema', {
          tool: tool.name,
          error,
        });
      }
    }

    const server = mapping?.server || null;
    const ui = extractMCPToolUIMetadata(tool);

    return {
      id: tool.id || tool.name,
      name: tool.name,
      originalName: mapping?.original || tool.name,
      server,
      serverId: server ?? undefined,
      toolName: mapping?.tool || tool.name,
      description: tool.description,
      parameters,
      _meta: recordField(tool, '_meta'),
      ui,
      resource: ui ? { uri: ui.resourceUri } : undefined,
    };
  }
}

function extractMCPToolUIMetadata(
  tool: Record<string, unknown>,
): { resourceUri: string } | undefined {
  const directUi = recordField(tool, 'ui');
  const metaUi = recordField(recordField(tool, '_meta'), 'ui');
  const candidate = directUi ?? metaUi;

  const resourceUri = stringField(candidate, 'resourceUri');
  return resourceUri ? { resourceUri } : undefined;
}

function recordField(
  record: Record<string, unknown> | undefined,
  key: string,
): Record<string, unknown> | undefined {
  const value = record?.[key];
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function stringField(
  record: Record<string, unknown> | undefined,
  key: string,
): string | undefined {
  const value = record?.[key];
  return typeof value === 'string' ? value : undefined;
}
