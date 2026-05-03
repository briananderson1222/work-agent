import type { ProviderKind, ProviderSession } from './provider.js';

export const TASK_STATUSES = [
  'todo',
  'queued',
  'running',
  'blocked',
  'done',
  'canceled',
] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;

export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const RELATION_ENTITY_TYPES = [
  'task',
  'session',
  'file',
  'agent',
  'playbook',
  'project',
] as const;

export type RelationEntityType = (typeof RELATION_ENTITY_TYPES)[number];

export const RELATION_TYPES = [
  'spawned_session',
  'touches_file',
  'uses_playbook',
  'owned_by_agent',
] as const;

export type RelationType = (typeof RELATION_TYPES)[number];

export type RelationLinkSource = 'dispatch' | 'system' | 'user' | 'inferred';

export interface TaskRecord {
  id: string;
  projectId: string;
  title: string;
  description: string;
  priority: TaskPriority;
  status: TaskStatus;
  playbookId?: string;
  agentId?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  dispatchedAt?: string;
  sessionId?: string;
}

export interface TaskCreateInput {
  projectId: string;
  title: string;
  description?: string;
  priority?: TaskPriority;
  playbookId?: string;
  agentId?: string;
  createdBy?: string;
}

export interface TaskStatusUpdateInput {
  status: TaskStatus;
}

export interface TaskDispatchRuntimeConfig {
  provider?: ProviderKind;
  modelId?: string;
  modelOptions?: Record<string, unknown>;
  cwd?: string;
}

export interface TaskDispatchInput {
  agentId?: string;
  playbookId?: string;
  provider?: ProviderKind;
  runtimeConfig?: TaskDispatchRuntimeConfig;
  relatedFiles?: string[];
  sourceSurface?: string;
}

export interface TaskDispatchRecord {
  id: string;
  taskId: string;
  sessionId: string;
  provider: ProviderKind;
  outcome: 'started' | 'seeded';
  createdAt: string;
  sourceSurface: string;
}

export interface TaskDispatchResult {
  task: TaskRecord;
  dispatch: TaskDispatchRecord;
  session: ProviderSession;
  links: RelationGraphLink[];
}

export interface RelationGraphLink {
  id: string;
  sourceType: RelationEntityType;
  sourceId: string;
  targetType: RelationEntityType;
  targetId: string;
  relationType: RelationType;
  confidence: number;
  createdAt: string;
  source: RelationLinkSource;
  metadata?: Record<string, unknown>;
}

export interface RelationGraphLinkInput {
  sourceType: RelationEntityType;
  sourceId: string;
  targetType: RelationEntityType;
  targetId: string;
  relationType: RelationType;
  confidence?: number;
  source?: RelationLinkSource;
  metadata?: Record<string, unknown>;
}

export interface TaskGraph {
  task: TaskRecord;
  links: RelationGraphLink[];
}

export interface SessionRelations {
  sessionId: string;
  links: RelationGraphLink[];
}

const TASK_STATUS_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  todo: ['queued', 'running', 'blocked', 'canceled'],
  queued: ['running', 'blocked', 'canceled'],
  running: ['blocked', 'done', 'canceled'],
  blocked: ['todo', 'queued', 'canceled'],
  done: [],
  canceled: [],
};

export function isTaskStatus(value: string): value is TaskStatus {
  return TASK_STATUSES.includes(value as TaskStatus);
}

export function isTaskPriority(value: string): value is TaskPriority {
  return TASK_PRIORITIES.includes(value as TaskPriority);
}

export function canTransitionTaskStatus(
  from: TaskStatus,
  to: TaskStatus,
): boolean {
  return from === to || TASK_STATUS_TRANSITIONS[from].includes(to);
}

export function validateTaskCreateInput(input: TaskCreateInput): string[] {
  const errors: string[] = [];
  if (!input.projectId.trim()) errors.push('projectId is required');
  if (!input.title.trim()) errors.push('title is required');
  if (input.priority && !isTaskPriority(input.priority)) {
    errors.push(`priority must be one of: ${TASK_PRIORITIES.join(', ')}`);
  }
  return errors;
}

export function validateRelationGraphLinkInput(
  input: RelationGraphLinkInput,
): string[] {
  const errors: string[] = [];
  if (!RELATION_ENTITY_TYPES.includes(input.sourceType)) {
    errors.push(
      `sourceType must be one of: ${RELATION_ENTITY_TYPES.join(', ')}`,
    );
  }
  if (!input.sourceId.trim()) errors.push('sourceId is required');
  if (!RELATION_ENTITY_TYPES.includes(input.targetType)) {
    errors.push(
      `targetType must be one of: ${RELATION_ENTITY_TYPES.join(', ')}`,
    );
  }
  if (!input.targetId.trim()) errors.push('targetId is required');
  if (!RELATION_TYPES.includes(input.relationType)) {
    errors.push(`relationType must be one of: ${RELATION_TYPES.join(', ')}`);
  }
  if (
    input.confidence !== undefined &&
    (input.confidence < 0 || input.confidence > 1)
  ) {
    errors.push('confidence must be between 0 and 1');
  }
  return errors;
}

export function createTaskSessionId(
  taskId: string,
  dispatchIndex: number,
): string {
  return `task-${taskId}-${dispatchIndex}`;
}
