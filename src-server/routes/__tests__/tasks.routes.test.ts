import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { TaskGraphService } from '../../services/task-graph-service.js';
import { createTaskRoutes } from '../tasks.js';

describe('Task routes', () => {
  test('creates, dispatches, and reads graph relations', async () => {
    const service = new TaskGraphService(
      mkdtempSync(join(tmpdir(), 'stallion-task-routes-')),
      {
        orchestrationService: {
          dispatch: vi.fn(),
          seedSessionRecord: vi.fn((input) => ({
            provider: input.provider,
            threadId: input.threadId,
            status: 'ready' as const,
            createdAt: '2026-05-03T00:00:00.000Z',
            updatedAt: '2026-05-03T00:00:00.000Z',
          })),
        },
      },
    );
    const app = createTaskRoutes(service);

    const createRes = await app.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: 'project-alpha',
        title: 'Route task',
        agentId: 'agent-one',
      }),
    });
    const createBody = await createRes.json();
    expect(createRes.status).toBe(201);
    expect(createBody.success).toBe(true);

    const taskId = createBody.data.id;
    const dispatchRes = await app.request(`/${taskId}/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ relatedFiles: ['src/routes.ts'] }),
    });
    const dispatchBody = await dispatchRes.json();
    expect(dispatchBody.success).toBe(true);
    expect(dispatchBody.data.task.status).toBe('queued');

    const graphRes = await app.request(`/${taskId}/graph`);
    const graphBody = await graphRes.json();
    expect(graphBody).toEqual({
      success: true,
      data: expect.objectContaining({
        task: expect.objectContaining({ id: taskId }),
        links: expect.arrayContaining([
          expect.objectContaining({ relationType: 'spawned_session' }),
          expect.objectContaining({ relationType: 'touches_file' }),
        ]),
      }),
    });

    const relationsRes = await app.request(
      `/sessions/${dispatchBody.data.dispatch.sessionId}/relations`,
    );
    const relationsBody = await relationsRes.json();
    expect(relationsBody.data.links).toHaveLength(1);
  });

  test('validates create and dispatch bodies', async () => {
    const app = createTaskRoutes(
      new TaskGraphService(
        mkdtempSync(join(tmpdir(), 'stallion-task-routes-')),
      ),
    );

    const invalidCreate = await app.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: '', title: '' }),
    });
    expect(invalidCreate.status).toBe(400);

    const missingTask = await app.request('/missing/dispatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(missingTask.status).toBe(400);
    expect(await missingTask.json()).toEqual({
      success: false,
      error: 'Task not found: missing',
    });
  });
});
