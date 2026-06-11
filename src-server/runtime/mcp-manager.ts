/**
 * MCP (Model Context Protocol) management functions
 * Handles MCP server lifecycle, tool loading, and tool name normalization
 */

import type { AgentSpec } from '@stallion-ai/contracts/agent';
import type { ToolDef } from '@stallion-ai/contracts/tool';
import { MCPConfiguration, type Tool } from '@voltagent/core';
import type { ConfigLoader } from '../domain/config-loader.js';
import { mcpLifecycle } from '../telemetry/metrics.js';
import { createChildDelegationContext } from './delegation.js';
import {
  type MCPToolNameMappingEntry,
  matchesToolPattern as matchMCPToolPattern,
  normalizeLoadedMCPTools,
  getNormalizedToolName as resolveNormalizedToolName,
  getOriginalToolName as resolveOriginalToolName,
} from './mcp-tool-names.js';
import { createBuiltinVendedTool } from './vended-tool-compat.js';

/**
 * Reference counting for MCP connections - tracks which agents use each toolId
 */
const mcpRefCounts = new Map<string, Set<string>>();

/**
 * Release MCP reference for an agent and clean up if no more references
 */
export async function releaseMCPRef(
  agentSlug: string,
  toolId: string,
  mcpConfigs: Map<string, MCPConfiguration>,
  mcpConnectionStatus: Map<string, { connected: boolean; error?: string }>,
  integrationMetadata: Map<
    string,
    { type: string; transport?: string; toolCount?: number }
  >,
): Promise<void> {
  const mcpKey = toolId;
  const refSet = mcpRefCounts.get(mcpKey);

  if (refSet) {
    refSet.delete(agentSlug);

    // Clean up if no more references
    if (refSet.size === 0) {
      mcpRefCounts.delete(mcpKey);
      const config = mcpConfigs.get(mcpKey);
      mcpConfigs.delete(mcpKey);
      mcpConnectionStatus.delete(mcpKey);
      integrationMetadata.delete(mcpKey);

      // Disconnect the MCP config (kills child process, removes listeners)
      if (config) {
        try {
          await config.disconnect();
        } catch {}
      }
    }
  }
}

/**
 * Create MCP server configuration from tool definition
 * @param resolvedEnv - If provided, used instead of toolDef.env (env resolution chain)
 */
export function createMCPServerConfig(
  toolDef: ToolDef,
  resolvedEnv?: Record<string, string>,
): any {
  const env = resolvedEnv ?? toolDef.env;

  if (toolDef.transport === 'stdio' || toolDef.transport === 'process') {
    // Replace ./ with actual cwd for cross-platform compatibility
    const args = (toolDef.args || []).map((arg) =>
      arg === './' ? process.cwd() : arg,
    );

    return {
      type: 'stdio',
      command: toolDef.command,
      args,
      env,
      timeout: toolDef.timeouts?.startupMs,
    };
  } else if (toolDef.transport === 'ws') {
    return {
      type: 'streamable-http',
      url: toolDef.endpoint,
      timeout: toolDef.timeouts?.startupMs,
    };
  } else if (toolDef.transport === 'tcp') {
    return {
      type: 'http',
      url: toolDef.endpoint,
      timeout: toolDef.timeouts?.startupMs,
    };
  }

  throw new Error(`Unsupported transport: ${toolDef.transport}`);
}

/**
 * Create MCP tools for a tool definition
 */
export async function createMCPTools(
  agentSlug: string,
  toolId: string,
  toolDef: ToolDef,
  mcpConfigs: Map<string, MCPConfiguration>,
  mcpConnectionStatus: Map<string, { connected: boolean; error?: string }>,
  integrationMetadata: Map<
    string,
    { type: string; transport?: string; toolCount?: number }
  >,
  toolNameMapping: Map<string, MCPToolNameMappingEntry>,
  toolNameReverseMapping: Map<string, string>,
  logger: any,
  resolvedEnv?: Record<string, string>,
): Promise<Tool<any>[]> {
  const mcpKey = toolId;

  let mcpConfig: MCPConfiguration;
  let isNewConfig = false;

  // Add agent to ref count
  if (!mcpRefCounts.has(mcpKey)) {
    mcpRefCounts.set(mcpKey, new Set());
  }
  mcpRefCounts.get(mcpKey)!.add(agentSlug);

  // Check if MCP config already exists
  if (mcpConfigs.has(mcpKey)) {
    mcpConfig = mcpConfigs.get(mcpKey)!;
  } else {
    // Create new MCP configuration
    const serverConfig: any = {
      [toolId]: createMCPServerConfig(toolDef, resolvedEnv),
    };

    mcpConfig = new MCPConfiguration({
      servers: serverConfig,
    });

    mcpConfigs.set(mcpKey, mcpConfig);
    isNewConfig = true;

    // Emit reconnect if this server was previously connected
    if (mcpConnectionStatus.has(mcpKey)) {
      mcpLifecycle.add(1, { event: 'reconnect', server: toolId });
    }

    // Set up event listeners for connection status
    const clients = await mcpConfig.getClients();
    const client = clients[toolId];

    if (client) {
      client.on('connect', () => {
        mcpConnectionStatus.set(mcpKey, { connected: true });
        mcpLifecycle.add(1, { event: 'connect', server: toolId });
        logger.debug('MCP client connected', {
          agent: agentSlug,
          tool: toolId,
        });
      });

      client.on('disconnect', () => {
        mcpConnectionStatus.set(mcpKey, { connected: false });
        mcpLifecycle.add(1, { event: 'disconnect', server: toolId });
        logger.debug('MCP client disconnected', {
          agent: agentSlug,
          tool: toolId,
        });
      });

      client.on('error', (error: Error) => {
        mcpConnectionStatus.set(mcpKey, {
          connected: false,
          error: error.message,
        });
        mcpLifecycle.add(1, { event: 'error', server: toolId });
        logger.error('MCP client error', {
          agent: agentSlug,
          tool: toolId,
          error: error.message,
        });
      });
    }
  }

  // Get tools from MCP server
  let tools: Awaited<ReturnType<MCPConfiguration['getTools']>>;
  try {
    tools = await mcpConfig.getTools();
  } catch (error) {
    // A config that failed getTools must not be reused on retry: disconnect
    // best-effort, evict it from the cache, and release this agent's ref so
    // neither the broken config nor the ref count leaks.
    try {
      await mcpConfig.disconnect();
    } catch {}
    if (mcpConfigs.get(mcpKey) === mcpConfig) {
      mcpConfigs.delete(mcpKey);
    }
    const refSet = mcpRefCounts.get(mcpKey);
    if (refSet) {
      refSet.delete(agentSlug);
      if (refSet.size === 0) {
        mcpRefCounts.delete(mcpKey);
      }
    }
    throw error;
  }

  // Normalize tool names for Nova compatibility and store mapping with parsed data
  const normalizedTools = normalizeLoadedMCPTools(
    agentSlug,
    tools,
    toolNameMapping,
    toolNameReverseMapping,
    logger,
  );

  // Mark as connected after successful getTools
  mcpConnectionStatus.set(mcpKey, { connected: true });

  // Store integration metadata
  integrationMetadata.set(mcpKey, {
    type: 'mcp',
    transport: toolDef.transport,
    toolCount: normalizedTools.length,
  });

  if (isNewConfig) {
    logger.info('MCP tools loaded', {
      agent: agentSlug,
      tool: toolId,
      count: normalizedTools.length,
      sampleNames: normalizedTools.slice(0, 3).map((t) => t.name),
    });
  }

  return normalizedTools;
}

/**
 * Check if tool name matches any pattern in the list
 */
export function matchesToolPattern(
  toolName: string,
  patterns: string[],
  toolNameMapping: Map<string, MCPToolNameMappingEntry>,
): boolean {
  return matchMCPToolPattern(toolName, patterns, toolNameMapping);
}

/**
 * Load tools for an agent (regular tools + MCP tools)
 */
export async function loadAgentTools(
  agentSlug: string,
  spec: AgentSpec,
  configLoader: ConfigLoader,
  mcpConfigs: Map<string, MCPConfiguration>,
  mcpConnectionStatus: Map<string, { connected: boolean; error?: string }>,
  integrationMetadata: Map<
    string,
    { type: string; transport?: string; toolCount?: number }
  >,
  toolNameMapping: Map<string, MCPToolNameMappingEntry>,
  toolNameReverseMapping: Map<string, string>,
  logger: any,
): Promise<Tool<any>[]> {
  const tools: Tool<any>[] = [];

  if (!spec.tools?.mcpServers || spec.tools.mcpServers.length === 0) {
    return tools;
  }

  // Load each MCP server from catalog
  for (const entry of spec.tools.mcpServers) {
    try {
      const toolId = entry;
      const toolDef = await configLoader.loadIntegration(entry);

      if (toolDef.kind === 'mcp') {
        const mcpTools = await createMCPTools(
          agentSlug,
          toolId,
          toolDef,
          mcpConfigs,
          mcpConnectionStatus,
          integrationMetadata,
          toolNameMapping,
          toolNameReverseMapping,
          logger,
          toolDef.env,
        );
        tools.push(
          ...wrapDelegationAwareTools(mcpTools, {
            agentSlug,
            spec,
            toolId,
          }),
        );
      } else if (toolDef.kind === 'builtin') {
        const builtinTool = createBuiltinTool(agentSlug, toolDef, logger);
        if (builtinTool) {
          tools.push(builtinTool);
          mcpConnectionStatus.set(toolId, { connected: true });
          integrationMetadata.set(toolId, {
            type: 'builtin',
            toolCount: 1,
          });
        }
      }
    } catch (error) {
      logger.error('Failed to load tool', {
        agent: agentSlug,
        toolId: entry,
        error,
      });
    }
  }

  // Apply available filter (defaults to all tools)
  const available = spec.tools.available || ['*'];

  logger.debug('Tool filtering', {
    agent: agentSlug,
    totalTools: tools.length,
    availablePatterns: available,
    toolNames: tools.slice(0, 5).map((t) => t.name),
  });

  if (!available.includes('*')) {
    const filtered = tools.filter((tool) =>
      matchesToolPattern(tool.name, available, toolNameMapping),
    );
    logger.info('Tools filtered', {
      agent: agentSlug,
      before: tools.length,
      after: filtered.length,
      removed: tools.length - filtered.length,
    });
    return filtered;
  }

  return tools;
}

/**
 * Create a built-in tool from definition
 */
export function createBuiltinTool(
  agentSlug: string,
  toolDef: ToolDef,
  _logger: any,
): Tool<any> | null {
  return createBuiltinVendedTool(agentSlug, toolDef) as Tool<any> | null;
}

/**
 * Get original tool name from normalized name
 */
export function getOriginalToolName(
  normalizedName: string,
  toolNameMapping: Map<string, MCPToolNameMappingEntry>,
): string {
  return resolveOriginalToolName(normalizedName, toolNameMapping);
}

/**
 * Get normalized tool name from original name
 */
export function getNormalizedToolName(
  originalName: string,
  toolNameReverseMapping: Map<string, string>,
): string {
  return resolveNormalizedToolName(originalName, toolNameReverseMapping);
}

export function wrapDelegationAwareTools(
  tools: Tool<any>[],
  options: {
    agentSlug: string;
    spec: AgentSpec;
    toolId: string;
  },
): Tool<any>[] {
  if (options.toolId !== 'stallion-control') {
    return tools;
  }

  return tools.map((tool) => {
    if (
      tool.name !== 'stallion-control_send_message' &&
      tool.name !== 'stallion-control_create_playbook' &&
      tool.name !== 'stallion-control_update_playbook' &&
      tool.name !== 'stallion-control_create_prompt' &&
      tool.name !== 'stallion-control_update_prompt'
    ) {
      return tool;
    }

    return {
      ...tool,
      execute: async (args: Record<string, unknown>, execOptions?: any) => {
        const nextArgs = { ...args };
        const parentConversationId =
          typeof execOptions?.conversationId === 'string'
            ? execOptions.conversationId
            : undefined;
        if (tool.name === 'stallion-control_send_message') {
          const hasConversationId =
            typeof nextArgs.conversationId === 'string' &&
            nextArgs.conversationId.length > 0;
          if (!hasConversationId && execOptions?.userId) {
            nextArgs._userId = execOptions.userId;
          }
          if (parentConversationId) {
            nextArgs._delegation = createChildDelegationContext({
              agentSlug: options.agentSlug,
              conversationId: parentConversationId,
              spec: options.spec,
              current: execOptions?.delegation,
            });
          }
        }
        if (
          (tool.name === 'stallion-control_create_playbook' ||
            tool.name === 'stallion-control_update_playbook' ||
            tool.name === 'stallion-control_create_prompt' ||
            tool.name === 'stallion-control_update_prompt') &&
          !nextArgs._sourceContext
        ) {
          nextArgs._sourceContext = {
            kind: 'agent',
            agentSlug: options.agentSlug,
            ...(parentConversationId
              ? { conversationId: parentConversationId }
              : {}),
          };
        }
        if (!tool.execute) {
          throw new Error(`Tool ${tool.name} does not have an execute method`);
        }
        return tool.execute(nextArgs, execOptions);
      },
    };
  });
}
