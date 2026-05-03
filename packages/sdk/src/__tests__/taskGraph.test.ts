import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', () => ({
  _getApiBase: vi.fn().mockResolvedValue('http://example.test'),
}));

import {
  createTask,
  dispatchTask,
  fetchSessionRelations,
  fetchTaskGraph,
  fetchTasks,
  updateTaskStatus,
} from '../query-domains/taskGraph';

function mockJsonResponse(payload: unknown, ok = true) {
  vi.mocked(fetch).mockResolvedValue({
    ok,
    status: ok ? 200 : 500,
    json: async () => payload,
  } as Response);
}

describe('taskGraph SDK domain', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', vi.fn());
  });

  it('fetches tasks for a project', async () => {
    mockJsonResponse({ success: true, data: [{ id: 'task-1' }] });

    await expect(fetchTasks({ projectId: 'project-alpha' })).resolves.toEqual([
      { id: 'task-1' },
    ]);
    expect(fetch).toHaveBeenCalledWith(
      'http://example.test/api/tasks?projectId=project-alpha',
    );
  });

  it('creates tasks and updates task status', async () => {
    mockJsonResponse({ success: true, data: { id: 'task-2' } });

    await expect(
      createTask({
        projectId: 'project-alpha',
        title: 'Create SDK task',
        priority: 'normal',
      }),
    ).resolves.toEqual({ id: 'task-2' });
    expect(fetch).toHaveBeenCalledWith('http://example.test/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: 'project-alpha',
        title: 'Create SDK task',
        priority: 'normal',
      }),
    });

    mockJsonResponse({
      success: true,
      data: { id: 'task-2', status: 'queued' },
    });
    await expect(
      updateTaskStatus({ taskId: 'task-2', status: 'queued' }),
    ).resolves.toEqual({ id: 'task-2', status: 'queued' });
    expect(fetch).toHaveBeenCalledWith(
      'http://example.test/api/tasks/task-2/status',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'queued' }),
      },
    );
  });

  it('dispatches tasks and reads relation graph surfaces', async () => {
    mockJsonResponse({
      success: true,
      data: {
        dispatch: { sessionId: 'session-1' },
        links: [{ relationType: 'spawned_session' }],
      },
    });

    await expect(
      dispatchTask({
        taskId: 'task-3',
        dispatch: { relatedFiles: ['src/index.ts'] },
      }),
    ).resolves.toEqual({
      dispatch: { sessionId: 'session-1' },
      links: [{ relationType: 'spawned_session' }],
    });
    expect(fetch).toHaveBeenCalledWith(
      'http://example.test/api/tasks/task-3/dispatch',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relatedFiles: ['src/index.ts'] }),
      },
    );

    mockJsonResponse({
      success: true,
      data: { task: { id: 'task-3' }, links: [] },
    });
    await expect(fetchTaskGraph('task-3')).resolves.toEqual({
      task: { id: 'task-3' },
      links: [],
    });
    expect(fetch).toHaveBeenCalledWith(
      'http://example.test/api/tasks/task-3/graph',
    );

    mockJsonResponse({
      success: true,
      data: { sessionId: 'session-1', links: [] },
    });
    await expect(fetchSessionRelations('session-1')).resolves.toEqual({
      sessionId: 'session-1',
      links: [],
    });
    expect(fetch).toHaveBeenCalledWith(
      'http://example.test/api/tasks/sessions/session-1/relations',
    );
  });
});
