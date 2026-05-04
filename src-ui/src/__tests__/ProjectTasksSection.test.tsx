/**
 * @vitest-environment jsdom
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const invalidateQueries = vi.fn();
const createTask = vi.fn();
const dispatchTask = vi.fn();
let tasks: Array<{
  id: string;
  projectId: string;
  title: string;
  priority: 'normal';
  status: 'todo' | 'queued';
  createdAt: string;
  updatedAt: string;
  description: string;
  createdBy: string;
  sessionId?: string;
}>;

vi.mock('@stallion-ai/sdk', () => ({
  taskQueries: {
    list: (projectId?: string) => ({ queryKey: ['tasks', projectId ?? 'all'] }),
    graph: (taskId: string) => ({ queryKey: ['task-graph', taskId] }),
  },
  useQueryClient: () => ({ invalidateQueries }),
  useTasksQuery: () => ({ data: tasks }),
  useTaskGraphQuery: (taskId: string) => ({
    data: taskId
      ? {
          links: [
            {
              id: 'link-1',
              targetType: 'session',
              targetId: 'task-task-1-1',
              relationType: 'spawned_session',
            },
          ],
        }
      : undefined,
  }),
  useCreateTaskMutation: () => ({
    isPending: false,
    mutateAsync: createTask,
  }),
  useDispatchTaskMutation: () => ({
    isPending: false,
    mutateAsync: dispatchTask,
  }),
}));

import { ProjectTasksSection } from '../views/project-page/ProjectTasksSection';

describe('ProjectTasksSection', () => {
  beforeEach(() => {
    invalidateQueries.mockReset();
    createTask.mockReset();
    dispatchTask.mockReset();
    tasks = [
      {
        id: 'task-1',
        projectId: 'project-alpha',
        title: 'Existing task',
        priority: 'normal',
        status: 'todo',
        description: '',
        createdBy: 'user',
        createdAt: '2026-05-03T00:00:00.000Z',
        updatedAt: '2026-05-03T00:00:00.000Z',
      },
    ];
  });

  test('creates and dispatches project tasks through SDK hooks', async () => {
    createTask.mockImplementation(async () => {
      const task = {
        ...tasks[0],
        id: 'task-2',
        title: 'New task',
      };
      tasks = [task, ...tasks];
      return task;
    });
    dispatchTask.mockResolvedValue({
      task: {
        ...tasks[0],
        status: 'queued',
        sessionId: 'task-task-1-1',
      },
    });

    render(
      <ProjectTasksSection
        slug="project-alpha"
        projectWorkingDirectory="/tmp/project-alpha"
        agents={['agent-one']}
      />,
    );

    fireEvent.change(screen.getByLabelText('Task title'), {
      target: { value: 'New task' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add task' }));

    await waitFor(() =>
      expect(createTask).toHaveBeenCalledWith({
        projectId: 'project-alpha',
        title: 'New task',
        agentId: 'agent-one',
        createdBy: 'user',
      }),
    );

    await screen.findByRole('button', { name: 'Dispatch' });
    fireEvent.click(screen.getByRole('button', { name: 'Dispatch' }));

    await waitFor(() =>
      expect(dispatchTask).toHaveBeenCalledWith({
        taskId: 'task-2',
        dispatch: {
          agentId: undefined,
          playbookId: undefined,
          runtimeConfig: { cwd: '/tmp/project-alpha' },
          sourceSurface: 'project-page',
        },
      }),
    );
    expect(screen.getByText(/spawned session/)).toBeTruthy();
  });
});
