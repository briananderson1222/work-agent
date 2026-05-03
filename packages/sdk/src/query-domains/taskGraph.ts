import type {
  RelationGraphLink,
  SessionRelations,
  TaskCreateInput,
  TaskDispatchInput,
  TaskDispatchResult,
  TaskGraph,
  TaskRecord,
  TaskStatus,
} from '@stallion-ai/contracts';
import {
  type QueryConfig,
  resolveApiBase,
  useApiMutation,
  useApiQuery,
} from '../query-core';
import { taskQueries } from '../queryFactories';

export type {
  SessionRelations,
  RelationGraphLink,
  TaskCreateInput,
  TaskDispatchInput,
  TaskDispatchResult,
  TaskGraph,
  TaskRecord,
  TaskStatus,
};

interface ApiResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

async function readApiResult<T>(response: Response): Promise<T> {
  const result = (await response.json()) as ApiResult<T>;
  if (!response.ok || !result.success || result.data === undefined) {
    throw new Error(result.error || `HTTP ${response.status}`);
  }
  return result.data;
}

export async function fetchTasks(
  input: { projectId?: string; apiBase?: string } = {},
): Promise<TaskRecord[]> {
  const resolvedApiBase = await resolveApiBase(input.apiBase);
  const params = new URLSearchParams();
  if (input.projectId) params.set('projectId', input.projectId);
  const query = params.toString();
  const response = await fetch(
    `${resolvedApiBase}/api/tasks${query ? `?${query}` : ''}`,
  );
  return readApiResult<TaskRecord[]>(response);
}

export async function fetchTask(
  taskId: string,
  apiBase?: string,
): Promise<TaskRecord> {
  const resolvedApiBase = await resolveApiBase(apiBase);
  const response = await fetch(
    `${resolvedApiBase}/api/tasks/${encodeURIComponent(taskId)}`,
  );
  return readApiResult<TaskRecord>(response);
}

export async function createTask(
  input: TaskCreateInput & { apiBase?: string },
): Promise<TaskRecord> {
  const resolvedApiBase = await resolveApiBase(input.apiBase);
  const { apiBase: _apiBase, ...body } = input;
  const response = await fetch(`${resolvedApiBase}/api/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return readApiResult<TaskRecord>(response);
}

export async function updateTaskStatus(input: {
  taskId: string;
  status: TaskStatus;
  apiBase?: string;
}): Promise<TaskRecord> {
  const resolvedApiBase = await resolveApiBase(input.apiBase);
  const response = await fetch(
    `${resolvedApiBase}/api/tasks/${encodeURIComponent(input.taskId)}/status`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: input.status }),
    },
  );
  return readApiResult<TaskRecord>(response);
}

export async function dispatchTask(input: {
  taskId: string;
  dispatch?: TaskDispatchInput;
  apiBase?: string;
}): Promise<TaskDispatchResult> {
  const resolvedApiBase = await resolveApiBase(input.apiBase);
  const response = await fetch(
    `${resolvedApiBase}/api/tasks/${encodeURIComponent(input.taskId)}/dispatch`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input.dispatch ?? {}),
    },
  );
  return readApiResult<TaskDispatchResult>(response);
}

export async function fetchTaskGraph(
  taskId: string,
  apiBase?: string,
): Promise<TaskGraph> {
  const resolvedApiBase = await resolveApiBase(apiBase);
  const response = await fetch(
    `${resolvedApiBase}/api/tasks/${encodeURIComponent(taskId)}/graph`,
  );
  return readApiResult<TaskGraph>(response);
}

export async function fetchSessionRelations(
  sessionId: string,
  apiBase?: string,
): Promise<SessionRelations> {
  const resolvedApiBase = await resolveApiBase(apiBase);
  const response = await fetch(
    `${resolvedApiBase}/api/tasks/sessions/${encodeURIComponent(
      sessionId,
    )}/relations`,
  );
  return readApiResult<SessionRelations>(response);
}

export function useTasksQuery(
  projectId?: string,
  config?: QueryConfig<TaskRecord[]>,
) {
  return useApiQuery(
    taskQueries.list(projectId).queryKey,
    () => fetchTasks({ projectId }),
    {
      staleTime: config?.staleTime ?? taskQueries.list(projectId).staleTime,
      gcTime: config?.gcTime,
      enabled: config?.enabled,
    },
  );
}

export function useTaskQuery(taskId: string, config?: QueryConfig<TaskRecord>) {
  return useApiQuery(
    taskQueries.task(taskId).queryKey,
    () => fetchTask(taskId),
    {
      staleTime: config?.staleTime ?? taskQueries.task(taskId).staleTime,
      gcTime: config?.gcTime,
      enabled: config?.enabled ?? taskId.length > 0,
    },
  );
}

export function useTaskGraphQuery(
  taskId: string,
  config?: QueryConfig<TaskGraph>,
) {
  return useApiQuery(
    taskQueries.graph(taskId).queryKey,
    () => fetchTaskGraph(taskId),
    {
      staleTime: config?.staleTime ?? taskQueries.graph(taskId).staleTime,
      gcTime: config?.gcTime,
      enabled: config?.enabled ?? taskId.length > 0,
    },
  );
}

export function useSessionRelationsQuery(
  sessionId: string,
  config?: QueryConfig<SessionRelations>,
) {
  return useApiQuery(
    taskQueries.sessionRelations(sessionId).queryKey,
    () => fetchSessionRelations(sessionId),
    {
      staleTime:
        config?.staleTime ?? taskQueries.sessionRelations(sessionId).staleTime,
      gcTime: config?.gcTime,
      enabled: config?.enabled ?? sessionId.length > 0,
    },
  );
}

export function useCreateTaskMutation() {
  return useApiMutation(createTask, {
    invalidateKeys: [taskQueries.list().queryKey],
  });
}

export function useUpdateTaskStatusMutation() {
  return useApiMutation(updateTaskStatus, {
    invalidateKeys: [taskQueries.list().queryKey],
  });
}

export function useDispatchTaskMutation() {
  return useApiMutation(dispatchTask, {
    invalidateKeys: [taskQueries.list().queryKey],
  });
}
