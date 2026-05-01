import { projectAllowsAgent } from '@stallion-ai/contracts/project-reference-integrity';
import type {
  ConnectionConfig,
  RuntimeConnectionView,
} from '@stallion-ai/contracts/tool';
import type { AgentData } from '../contexts/AgentsContext';
import { buildRuntimeChatAgent, canAgentStartChat } from '../utils/execution';

export function projectAgentScopeAllows(
  selectedProjectAgentFilter: readonly string[] | undefined,
  agentSlug: string,
): boolean {
  return projectAllowsAgent(selectedProjectAgentFilter, agentSlug);
}

export function selectProjectScopedChatAgents({
  agents,
  runtimeConnections,
  selectedProjectAgentFilter,
  providerManagedAgentSlugs = [],
}: {
  agents: AgentData[];
  runtimeConnections: ConnectionConfig[];
  selectedProjectAgentFilter?: string[];
  providerManagedAgentSlugs?: string[];
}): {
  chatReadyAgents: AgentData[];
  providerManagedAgents: AgentData[];
} {
  const chatReadyAgents = selectChatReadyAgents({
    agents,
    runtimeConnections,
    selectedProjectAgentFilter,
  });
  const providerManagedSet = new Set(providerManagedAgentSlugs);
  const providerManagedAgents = agents.filter(
    (agent) =>
      providerManagedSet.has(agent.slug) &&
      projectAgentScopeAllows(selectedProjectAgentFilter, agent.slug),
  );
  return { chatReadyAgents, providerManagedAgents };
}

export function selectChatReadyAgents({
  agents,
  runtimeConnections,
  selectedProjectAgentFilter,
}: {
  agents: AgentData[];
  runtimeConnections: ConnectionConfig[];
  selectedProjectAgentFilter?: string[];
}): AgentData[] {
  return agents.filter(
    (agent) =>
      canAgentStartChat(agent, runtimeConnections) &&
      projectAgentScopeAllows(selectedProjectAgentFilter, agent.slug),
  );
}

export function selectFirstChatTarget({
  agents,
  runtimeConnections,
}: {
  agents: AgentData[];
  runtimeConnections: ConnectionConfig[];
}): AgentData | undefined {
  return agents.find(
    (agent) =>
      agent.slug.startsWith('__runtime:') ||
      canAgentStartChat(agent, runtimeConnections),
  );
}

export function buildProjectScopedRuntimeChatAgents({
  runtimeConnections,
  selectedProjectAgentFilter,
  isRuntimeConnectionSelectable,
  existingRuntimeChatSlugs,
}: {
  runtimeConnections: RuntimeConnectionView[];
  selectedProjectAgentFilter?: string[];
  isRuntimeConnectionSelectable: (connection: RuntimeConnectionView) => boolean;
  existingRuntimeChatSlugs: ReadonlySet<string>;
}): AgentData[] {
  return runtimeConnections
    .filter(
      (connection) =>
        connection.type !== 'acp' && isRuntimeConnectionSelectable(connection),
    )
    .map((connection) => buildRuntimeChatAgent(connection) as AgentData)
    .filter(
      (agent) =>
        !existingRuntimeChatSlugs.has(agent.slug) &&
        projectAgentScopeAllows(selectedProjectAgentFilter, agent.slug),
    );
}
