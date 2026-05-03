/**
 * Query Factories - Single source of truth for query definitions
 * Used by both hooks and imperative fetching (e.g., slash commands)
 */

import {
  _getApiBase,
  fetchKnowledgeDocs,
  fetchKnowledgeFiltered,
  fetchKnowledgeNamespaces,
  fetchKnowledgeTree,
  searchKnowledge,
} from './api';

export const agentQueries = {
  /**
   * Get agent details
   */
  agent: (agentSlug: string) => ({
    queryKey: ['agent', agentSlug],
    queryFn: async () => {
      const apiBase = await _getApiBase();
      const response = await fetch(
        `${apiBase}/api/agents/${encodeURIComponent(agentSlug)}`,
      );
      if (response.status === 404) throw new Error('Agent not found');
      if (!response.ok) throw new Error('Failed to fetch agent');
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      return result.data;
    },
    staleTime: 5 * 60 * 1000,
  }),

  /**
   * Get agent tools
   */
  tools: (agentSlug: string) => ({
    queryKey: ['agent-tools', agentSlug],
    queryFn: async () => {
      const apiBase = await _getApiBase();
      const response = await fetch(`${apiBase}/agents/${agentSlug}/tools`);
      if (!response.ok) throw new Error('Failed to fetch tools');
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      return result.data;
    },
    staleTime: 5 * 60 * 1000,
  }),

  /**
   * Get conversation stats
   */
  stats: (agentSlug: string, conversationId: string) => ({
    queryKey: ['stats', agentSlug, conversationId],
    queryFn: async () => {
      const apiBase = await _getApiBase();
      const response = await fetch(
        `${apiBase}/agents/${agentSlug}/conversations/${conversationId}/stats`,
      );
      if (!response.ok) throw new Error('Failed to fetch stats');
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      return result.data;
    },
    staleTime: 30 * 1000, // 30 seconds
  }),
};

export const conversationQueries = {
  list: (agentSlug: string) => ({
    queryKey: ['conversations', agentSlug],
    queryFn: async () => {
      const apiBase = await _getApiBase();
      const response = await fetch(
        `${apiBase}/agents/${encodeURIComponent(agentSlug)}/conversations`,
      );
      if (!response.ok) throw new Error('Failed to fetch conversations');
      const result = await response.json();
      if (!result.success) throw new Error(result.error);
      return result.data;
    },
    staleTime: 0,
  }),
};

export const orchestrationQueries = {
  providers: () => ({
    queryKey: ['orchestration-providers'],
    queryFn: async () => {
      const apiBase = await _getApiBase();
      const response = await fetch(`${apiBase}/api/orchestration/providers`);
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || `HTTP ${response.status}`);
      }
      return result.data;
    },
    staleTime: 30 * 1000,
  }),
  sessions: () => ({
    queryKey: ['orchestration-sessions'],
    staleTime: 10 * 1000,
  }),
  loadedSessions: () => ({
    queryKey: ['orchestration-sessions-loaded'],
    staleTime: 10 * 1000,
  }),
  sessionBoard: (projectSlug: string) => ({
    queryKey: ['orchestration-session-board', projectSlug],
    staleTime: 10 * 1000,
  }),
  session: (threadId: string) => ({
    queryKey: ['orchestration-session', threadId],
    staleTime: 10 * 1000,
  }),
  commandReceipts: (threadId?: string) => ({
    queryKey: ['orchestration-command-receipts', threadId ?? 'all'],
    staleTime: 10 * 1000,
  }),
  commandReceipt: (commandId: string) => ({
    queryKey: ['orchestration-command-receipt', commandId],
    staleTime: 10 * 1000,
  }),
  terminalProcesses: () => ({
    queryKey: ['orchestration-terminal-processes'],
    staleTime: 10 * 1000,
  }),
  terminalProcess: (sessionId: string) => ({
    queryKey: ['orchestration-terminal-process', sessionId],
    staleTime: 10 * 1000,
  }),
};

export const taskQueries = {
  list: (projectId?: string) => ({
    queryKey: ['tasks', projectId ?? 'all'],
    staleTime: 10 * 1000,
  }),
  task: (taskId: string) => ({
    queryKey: ['task', taskId],
    staleTime: 10 * 1000,
  }),
  graph: (taskId: string) => ({
    queryKey: ['task-graph', taskId],
    staleTime: 10 * 1000,
  }),
  sessionRelations: (sessionId: string) => ({
    queryKey: ['session-relations', sessionId],
    staleTime: 10 * 1000,
  }),
};

export const knowledgeQueries = {
  namespaces: (projectSlug: string) => ({
    queryKey: ['knowledge', 'namespaces', projectSlug],
    queryFn: async () => fetchKnowledgeNamespaces(projectSlug),
    staleTime: 5 * 60 * 1000,
  }),

  list: (projectSlug: string, namespace?: string) => ({
    queryKey: ['knowledge', 'docs', projectSlug, namespace ?? 'all'],
    queryFn: async () => fetchKnowledgeDocs(projectSlug, namespace),
    staleTime: 2 * 60 * 1000,
  }),

  search: (
    projectSlug: string,
    query: string,
    namespace?: string,
    topK?: number,
  ) => ({
    queryKey: [
      'knowledge',
      'search',
      projectSlug,
      query,
      namespace ?? 'all',
      topK,
    ],
    queryFn: async () => searchKnowledge(projectSlug, query, namespace, topK),
    staleTime: 60 * 1000,
  }),

  tree: (projectSlug: string, namespace: string) => ({
    queryKey: ['knowledge', 'tree', projectSlug, namespace],
    queryFn: async () => fetchKnowledgeTree(projectSlug, namespace),
    staleTime: 2 * 60 * 1000,
  }),

  filtered: (
    projectSlug: string,
    namespace: string,
    filters: Record<string, any>,
  ) => ({
    queryKey: ['knowledge', 'filtered', projectSlug, namespace, filters],
    queryFn: async () =>
      fetchKnowledgeFiltered(projectSlug, namespace, filters),
    staleTime: 2 * 60 * 1000,
  }),
};
