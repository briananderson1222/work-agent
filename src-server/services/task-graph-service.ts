import crypto from 'node:crypto';
import { join } from 'node:path';
import {
  canTransitionTaskStatus,
  createTaskSessionId,
  type RelationGraphLink,
  type RelationGraphLinkInput,
  type RelationType,
  type SessionRelations,
  type TaskCreateInput,
  type TaskDispatchInput,
  type TaskDispatchRecord,
  type TaskDispatchResult,
  type TaskGraph,
  type TaskRecord,
  type TaskStatus,
  validateRelationGraphLinkInput,
  validateTaskCreateInput,
} from '@stallion-ai/contracts';
import type {
  ProviderKind,
  ProviderSession,
} from '@stallion-ai/contracts/provider';
import {
  graphLinkCreatedTotal,
  graphQueryTotal,
  taskDispatchStartLatencyMs,
  taskDispatchTotal,
} from '../telemetry/metrics.js';
import { JsonFileStore } from './json-store.js';
import type { OrchestrationService } from './orchestration-service.js';

interface TaskGraphStoreData {
  tasks: TaskRecord[];
  links: RelationGraphLink[];
  dispatches: TaskDispatchRecord[];
}

interface TaskGraphServiceDeps {
  orchestrationService?: Pick<
    OrchestrationService,
    'dispatch' | 'seedSessionRecord'
  >;
}

function resultBucket(count: number): string {
  if (count === 0) return 'empty';
  if (count < 5) return '1_4';
  if (count < 20) return '5_19';
  return '20_plus';
}

function normalizeText(value: string | undefined): string {
  return value?.trim() ?? '';
}

function uniqueLinks(links: RelationGraphLink[]): RelationGraphLink[] {
  const seen = new Set<string>();
  return links.filter((link) => {
    const key = [
      link.sourceType,
      link.sourceId,
      link.targetType,
      link.targetId,
      link.relationType,
    ].join(':');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export class TaskGraphService {
  private readonly store: JsonFileStore<TaskGraphStoreData>;
  private orchestrationService?: Pick<
    OrchestrationService,
    'dispatch' | 'seedSessionRecord'
  >;

  constructor(projectHomeDir: string, deps: TaskGraphServiceDeps = {}) {
    this.orchestrationService = deps.orchestrationService;
    this.store = new JsonFileStore<TaskGraphStoreData>(
      join(projectHomeDir, 'task-graph.json'),
      { tasks: [], links: [], dispatches: [] },
    );
  }

  setOrchestrationService(
    orchestrationService: Pick<
      OrchestrationService,
      'dispatch' | 'seedSessionRecord'
    >,
  ): void {
    this.orchestrationService = orchestrationService;
  }

  listTasks(projectId?: string): TaskRecord[] {
    const tasks = this.store.read().tasks;
    return tasks
      .filter((task) => !projectId || task.projectId === projectId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  readTask(taskId: string): TaskRecord | null {
    return this.store.read().tasks.find((task) => task.id === taskId) ?? null;
  }

  createTask(input: TaskCreateInput): TaskRecord {
    const errors = validateTaskCreateInput(input);
    if (errors.length > 0) {
      throw new Error(errors.join('; '));
    }

    const now = new Date().toISOString();
    const task: TaskRecord = {
      id: crypto.randomUUID(),
      projectId: input.projectId.trim(),
      title: input.title.trim(),
      description: normalizeText(input.description),
      priority: input.priority ?? 'normal',
      status: 'todo',
      playbookId: normalizeText(input.playbookId) || undefined,
      agentId: normalizeText(input.agentId) || undefined,
      createdBy: normalizeText(input.createdBy) || 'user',
      createdAt: now,
      updatedAt: now,
    };

    const data = this.store.read();
    this.store.write({ ...data, tasks: [...data.tasks, task] });
    return task;
  }

  updateTaskStatus(taskId: string, status: TaskStatus): TaskRecord {
    const data = this.store.read();
    const task = data.tasks.find((item) => item.id === taskId);
    if (!task) throw new Error(`Task not found: ${taskId}`);
    if (!canTransitionTaskStatus(task.status, status)) {
      throw new Error(
        `Cannot transition task from ${task.status} to ${status}`,
      );
    }

    const updated: TaskRecord = {
      ...task,
      status,
      updatedAt: new Date().toISOString(),
    };
    this.store.write({
      ...data,
      tasks: data.tasks.map((item) => (item.id === taskId ? updated : item)),
    });
    return updated;
  }

  createLink(input: RelationGraphLinkInput): RelationGraphLink {
    const errors = validateRelationGraphLinkInput(input);
    if (errors.length > 0) {
      graphLinkCreatedTotal.add(1, {
        relation_type: input.relationType,
        source: input.source ?? 'system',
        outcome: 'rejected',
      });
      throw new Error(errors.join('; '));
    }

    const link: RelationGraphLink = {
      id: crypto.randomUUID(),
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      targetType: input.targetType,
      targetId: input.targetId,
      relationType: input.relationType,
      confidence: input.confidence ?? 1,
      createdAt: new Date().toISOString(),
      source: input.source ?? 'system',
      metadata: input.metadata,
    };

    const data = this.store.read();
    const nextLinks = uniqueLinks([...data.links, link]);
    this.store.write({ ...data, links: nextLinks });
    graphLinkCreatedTotal.add(1, {
      relation_type: link.relationType,
      source: link.source,
      outcome: 'created',
    });
    return nextLinks.find((item) => item.id === link.id) ?? link;
  }

  readTaskGraph(taskId: string): TaskGraph | null {
    const data = this.store.read();
    const task = data.tasks.find((item) => item.id === taskId);
    if (!task) return null;
    const links = data.links.filter(
      (link) =>
        (link.sourceType === 'task' && link.sourceId === taskId) ||
        (link.targetType === 'task' && link.targetId === taskId),
    );
    graphQueryTotal.add(1, {
      query_type: 'task_graph',
      result_bucket: resultBucket(links.length),
    });
    return { task, links };
  }

  readSessionRelations(sessionId: string): SessionRelations {
    const links = this.store
      .read()
      .links.filter(
        (link) =>
          (link.sourceType === 'session' && link.sourceId === sessionId) ||
          (link.targetType === 'session' && link.targetId === sessionId),
      );
    graphQueryTotal.add(1, {
      query_type: 'session_relations',
      result_bucket: resultBucket(links.length),
    });
    return { sessionId, links };
  }

  async dispatchTask(
    taskId: string,
    input: TaskDispatchInput,
  ): Promise<TaskDispatchResult> {
    const startedAt = performance.now();
    const data = this.store.read();
    const task = data.tasks.find((item) => item.id === taskId);
    if (!task) throw new Error(`Task not found: ${taskId}`);
    if (!canTransitionTaskStatus(task.status, 'queued')) {
      throw new Error(`Task cannot be dispatched from ${task.status}`);
    }

    const dispatchIndex =
      data.dispatches.filter((dispatch) => dispatch.taskId === taskId).length +
      1;
    const sessionId = createTaskSessionId(taskId, dispatchIndex);
    const provider =
      input.runtimeConfig?.provider ?? input.provider ?? 'task-dispatch';
    const sourceSurface = normalizeText(input.sourceSurface) || 'api';
    const modelId = input.runtimeConfig?.modelId;
    let outcome: TaskDispatchRecord['outcome'] = 'seeded';
    let session: ProviderSession;

    try {
      if (provider !== 'task-dispatch' && this.orchestrationService) {
        const result = await this.orchestrationService.dispatch({
          type: 'startSession',
          input: {
            threadId: sessionId,
            provider,
            cwd: input.runtimeConfig?.cwd,
            modelId,
            modelOptions: input.runtimeConfig?.modelOptions,
          },
        });
        session = result as ProviderSession;
        outcome = 'started';
      } else {
        session = this.seedSession(sessionId, provider, modelId);
      }
    } catch (error) {
      taskDispatchTotal.add(1, {
        outcome: 'failed',
        runtime_kind: provider,
        source_surface: sourceSurface,
      });
      taskDispatchStartLatencyMs.record(performance.now() - startedAt, {
        runtime_kind: provider,
      });
      throw error;
    }

    const now = new Date().toISOString();
    const updatedTask: TaskRecord = {
      ...task,
      agentId: normalizeText(input.agentId) || task.agentId,
      playbookId: normalizeText(input.playbookId) || task.playbookId,
      status: outcome === 'started' ? 'running' : 'queued',
      dispatchedAt: now,
      sessionId,
      updatedAt: now,
    };
    const dispatch: TaskDispatchRecord = {
      id: crypto.randomUUID(),
      taskId,
      sessionId,
      provider,
      outcome,
      createdAt: now,
      sourceSurface,
    };
    const links = this.buildDispatchLinks(updatedTask, input, sessionId);

    const nextData = this.store.read();
    this.store.write({
      ...nextData,
      tasks: nextData.tasks.map((item) =>
        item.id === taskId ? updatedTask : item,
      ),
      dispatches: [...nextData.dispatches, dispatch],
      links: uniqueLinks([...nextData.links, ...links]),
    });

    for (const link of links) {
      graphLinkCreatedTotal.add(1, {
        relation_type: link.relationType,
        source: link.source,
        outcome: 'created',
      });
    }
    taskDispatchTotal.add(1, {
      outcome,
      runtime_kind: provider,
      source_surface: sourceSurface,
    });
    taskDispatchStartLatencyMs.record(performance.now() - startedAt, {
      runtime_kind: provider,
    });

    return { task: updatedTask, dispatch, session, links };
  }

  private seedSession(
    sessionId: string,
    provider: ProviderKind,
    model?: string,
  ): ProviderSession {
    if (this.orchestrationService) {
      return this.orchestrationService.seedSessionRecord({
        threadId: sessionId,
        provider,
        model,
        status: 'ready',
      });
    }
    const now = new Date().toISOString();
    return {
      provider,
      threadId: sessionId,
      status: 'ready',
      model,
      createdAt: now,
      updatedAt: now,
    };
  }

  private buildDispatchLinks(
    task: TaskRecord,
    input: TaskDispatchInput,
    sessionId: string,
  ): RelationGraphLink[] {
    const now = new Date().toISOString();
    const links: Array<Omit<RelationGraphLink, 'id' | 'createdAt'>> = [
      {
        sourceType: 'task',
        sourceId: task.id,
        targetType: 'session',
        targetId: sessionId,
        relationType: 'spawned_session',
        confidence: 1,
        source: 'dispatch',
      },
    ];

    const agentId = normalizeText(input.agentId) || task.agentId;
    if (agentId) {
      links.push({
        sourceType: 'task',
        sourceId: task.id,
        targetType: 'agent',
        targetId: agentId,
        relationType: 'owned_by_agent',
        confidence: 1,
        source: 'dispatch',
      });
    }

    const playbookId = normalizeText(input.playbookId) || task.playbookId;
    if (playbookId) {
      links.push({
        sourceType: 'task',
        sourceId: task.id,
        targetType: 'playbook',
        targetId: playbookId,
        relationType: 'uses_playbook',
        confidence: 1,
        source: 'dispatch',
      });
    }

    for (const file of input.relatedFiles ?? []) {
      const targetId = normalizeText(file);
      if (!targetId) continue;
      links.push({
        sourceType: 'task',
        sourceId: task.id,
        targetType: 'file',
        targetId,
        relationType: 'touches_file' as RelationType,
        confidence: 0.8,
        source: 'dispatch',
      });
    }

    return links.map((link) => ({
      ...link,
      id: crypto.randomUUID(),
      createdAt: now,
    }));
  }
}
