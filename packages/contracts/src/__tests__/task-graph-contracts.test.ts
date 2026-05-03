import { describe, expect, test } from 'vitest';
import {
  canTransitionTaskStatus,
  createTaskSessionId,
  type RelationGraphLink,
  type TaskRecord,
  validateRelationGraphLinkInput,
  validateTaskCreateInput,
} from '../task-graph.js';

describe('task graph contracts', () => {
  test('task records expose the dispatch-oriented status model', () => {
    const task: TaskRecord = {
      id: 'task-1',
      projectId: 'project-alpha',
      title: 'Harden dispatch',
      description: 'Create a dispatch proof lane',
      priority: 'high',
      status: 'queued',
      createdBy: 'agent',
      createdAt: '2026-05-03T00:00:00.000Z',
      updatedAt: '2026-05-03T00:00:00.000Z',
    };

    expect(task).toEqual(
      expect.objectContaining({
        projectId: 'project-alpha',
        priority: 'high',
        status: 'queued',
      }),
    );
  });

  test('status transitions allow dispatch progress without reopening terminal states', () => {
    expect(canTransitionTaskStatus('todo', 'queued')).toBe(true);
    expect(canTransitionTaskStatus('queued', 'running')).toBe(true);
    expect(canTransitionTaskStatus('running', 'done')).toBe(true);
    expect(canTransitionTaskStatus('done', 'running')).toBe(false);
    expect(canTransitionTaskStatus('canceled', 'todo')).toBe(false);
  });

  test('task create validation rejects missing user-facing fields', () => {
    expect(
      validateTaskCreateInput({
        projectId: '',
        title: '',
      }),
    ).toEqual(['projectId is required', 'title is required']);
  });

  test('relation graph links model task to session/file/agent/playbook edges', () => {
    const link: RelationGraphLink = {
      id: 'link-1',
      sourceType: 'task',
      sourceId: 'task-1',
      targetType: 'session',
      targetId: 'session-1',
      relationType: 'spawned_session',
      confidence: 1,
      createdAt: '2026-05-03T00:00:00.000Z',
      source: 'dispatch',
    };

    expect(validateRelationGraphLinkInput(link)).toEqual([]);
    expect(link).toEqual(
      expect.objectContaining({
        sourceType: 'task',
        targetType: 'session',
        relationType: 'spawned_session',
      }),
    );
  });

  test('dispatch session ids are deterministic per task dispatch index', () => {
    expect(createTaskSessionId('task-1', 2)).toBe('task-task-1-2');
  });
});
