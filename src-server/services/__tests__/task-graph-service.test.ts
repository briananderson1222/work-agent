import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { TaskGraphService } from '../task-graph-service.js';

function createTempService(
  deps?: ConstructorParameters<typeof TaskGraphService>[1],
) {
  return new TaskGraphService(
    mkdtempSync(join(tmpdir(), 'stallion-tasks-')),
    deps,
  );
}

describe('TaskGraphService', () => {
  test('validates task creation and status transitions', () => {
    const service = createTempService();
    expect(() =>
      service.createTask({
        projectId: '',
        title: '',
      }),
    ).toThrow(/projectId is required/);

    const task = service.createTask({
      projectId: 'project-alpha',
      title: 'Dispatch task',
      priority: 'high',
    });

    expect(service.updateTaskStatus(task.id, 'queued')).toMatchObject({
      id: task.id,
      status: 'queued',
    });
    expect(() => service.updateTaskStatus(task.id, 'done')).toThrow(
      /Cannot transition/,
    );
  });

  test('dispatch seeds a deterministic session record and relation links', async () => {
    const seedSessionRecord = vi.fn((input) => ({
      provider: input.provider,
      threadId: input.threadId,
      status: 'ready' as const,
      model: input.model,
      createdAt: '2026-05-03T00:00:00.000Z',
      updatedAt: '2026-05-03T00:00:00.000Z',
    }));
    const service = createTempService({
      orchestrationService: {
        dispatch: vi.fn(),
        seedSessionRecord,
      },
    });
    const task = service.createTask({
      projectId: 'project-alpha',
      title: 'Dispatch task',
      agentId: 'agent-one',
      playbookId: 'playbook-one',
    });

    const result = await service.dispatchTask(task.id, {
      relatedFiles: ['src/index.ts'],
      sourceSurface: 'test',
    });

    expect(result.dispatch).toMatchObject({
      taskId: task.id,
      sessionId: `task-${task.id}-1`,
      provider: 'task-dispatch',
      outcome: 'seeded',
    });
    expect(seedSessionRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        threadId: `task-${task.id}-1`,
        provider: 'task-dispatch',
      }),
    );
    expect(result.task).toMatchObject({
      status: 'queued',
      sessionId: `task-${task.id}-1`,
    });
    expect(result.links).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ relationType: 'spawned_session' }),
        expect.objectContaining({ relationType: 'owned_by_agent' }),
        expect.objectContaining({ relationType: 'uses_playbook' }),
        expect.objectContaining({ relationType: 'touches_file' }),
      ]),
    );

    expect(service.readTaskGraph(task.id)?.links).toHaveLength(4);
    expect(
      service.readSessionRelations(`task-${task.id}-1`).links,
    ).toHaveLength(1);
  });

  test('dispatch starts orchestration when a runtime provider is supplied', async () => {
    const dispatch = vi.fn().mockResolvedValue({
      provider: 'codex',
      threadId: 'task-runtime-1',
      status: 'ready',
      createdAt: '2026-05-03T00:00:00.000Z',
      updatedAt: '2026-05-03T00:00:00.000Z',
    });
    const service = createTempService({
      orchestrationService: {
        dispatch,
        seedSessionRecord: vi.fn(),
      },
    });
    const task = service.createTask({
      projectId: 'project-alpha',
      title: 'Start runtime',
    });

    const result = await service.dispatchTask(task.id, {
      runtimeConfig: {
        provider: 'codex',
        modelId: 'gpt-5.5',
        cwd: '/tmp/project-alpha',
      },
    });

    expect(dispatch).toHaveBeenCalledWith({
      type: 'startSession',
      input: expect.objectContaining({
        threadId: `task-${task.id}-1`,
        provider: 'codex',
        modelId: 'gpt-5.5',
        cwd: '/tmp/project-alpha',
      }),
    });
    expect(result.dispatch.outcome).toBe('started');
    expect(result.task.status).toBe('running');
  });
});
