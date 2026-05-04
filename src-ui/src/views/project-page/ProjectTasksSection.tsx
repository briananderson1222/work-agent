import {
  type RelationGraphLink,
  type TaskRecord,
  taskQueries,
  useCreateTaskMutation,
  useDispatchTaskMutation,
  useQueryClient,
  useTaskGraphQuery,
  useTasksQuery,
} from '@stallion-ai/sdk';
import type { FormEvent } from 'react';
import { useEffect, useState } from 'react';

function relationLabel(link: RelationGraphLink): string {
  const target =
    link.targetType === 'session'
      ? link.targetId.replace(/^task-/, '')
      : link.targetId;
  return `${link.relationType.replaceAll('_', ' ')} · ${link.targetType}:${target}`;
}

function sortTasks(tasks: TaskRecord[]): TaskRecord[] {
  return [...tasks].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function ProjectTasksSection({
  slug,
  projectWorkingDirectory,
  agents,
}: {
  slug: string;
  projectWorkingDirectory?: string;
  agents?: string[];
}) {
  const queryClient = useQueryClient();
  const { data: tasks = [] } = useTasksQuery(slug);
  const sortedTasks = sortTasks(tasks as TaskRecord[]);
  const [title, setTitle] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const createTaskMutation = useCreateTaskMutation();
  const dispatchTaskMutation = useDispatchTaskMutation();
  const selectedTask = sortedTasks.find((task) => task.id === selectedTaskId);
  const { data: taskGraph } = useTaskGraphQuery(selectedTaskId, {
    enabled: selectedTaskId.length > 0,
  });

  useEffect(() => {
    if (!selectedTaskId && sortedTasks[0]) {
      setSelectedTaskId(sortedTasks[0].id);
    }
  }, [selectedTaskId, sortedTasks]);

  async function invalidateTasks(taskId?: string) {
    await queryClient.invalidateQueries({
      queryKey: taskQueries.list(slug).queryKey,
    });
    if (taskId) {
      await queryClient.invalidateQueries({
        queryKey: taskQueries.graph(taskId).queryKey,
      });
    }
  }

  async function createTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextTitle = title.trim();
    if (!nextTitle) return;
    const task = await createTaskMutation.mutateAsync({
      projectId: slug,
      title: nextTitle,
      agentId: agents?.[0],
      createdBy: 'user',
    });
    setTitle('');
    setSelectedTaskId(task.id);
    await invalidateTasks(task.id);
  }

  async function dispatchSelectedTask() {
    if (!selectedTask) return;
    const result = await dispatchTaskMutation.mutateAsync({
      taskId: selectedTask.id,
      dispatch: {
        agentId: selectedTask.agentId,
        playbookId: selectedTask.playbookId,
        runtimeConfig: projectWorkingDirectory
          ? { cwd: projectWorkingDirectory }
          : undefined,
        sourceSurface: 'project-page',
      },
    });
    setSelectedTaskId(result.task.id);
    await invalidateTasks(result.task.id);
  }

  const links = taskGraph?.links ?? [];

  return (
    <section className="project-page__tasks">
      <div className="project-page__section-header">
        <span className="project-page__section-label">Tasks</span>
      </div>

      <form className="project-page__task-form" onSubmit={createTask}>
        <input
          className="project-page__task-input"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Create a task"
          aria-label="Task title"
        />
        <button
          className="project-page__add-btn project-page__add-btn--primary"
          type="submit"
          disabled={!title.trim() || createTaskMutation.isPending}
        >
          Add task
        </button>
      </form>

      <div className="project-page__task-grid">
        <div className="project-page__task-list">
          {sortedTasks.length === 0 ? (
            <div className="project-page__task-empty">No tasks yet.</div>
          ) : (
            sortedTasks.map((task) => (
              <button
                className={`project-page__task-row ${
                  task.id === selectedTaskId
                    ? 'project-page__task-row--active'
                    : ''
                }`}
                key={task.id}
                type="button"
                onClick={() => setSelectedTaskId(task.id)}
              >
                <span className="project-page__task-row-title">
                  {task.title}
                </span>
                <span className="project-page__task-row-meta">
                  {task.status} · {task.priority}
                </span>
              </button>
            ))
          )}
        </div>

        <div className="project-page__task-detail">
          {selectedTask ? (
            <>
              <div className="project-page__task-detail-header">
                <div>
                  <div className="project-page__task-detail-title">
                    {selectedTask.title}
                  </div>
                  <div className="project-page__task-detail-meta">
                    {selectedTask.sessionId
                      ? `Session ${selectedTask.sessionId}`
                      : 'No session yet'}
                  </div>
                </div>
                <button
                  className="project-page__add-btn"
                  type="button"
                  disabled={
                    dispatchTaskMutation.isPending ||
                    selectedTask.status === 'done' ||
                    selectedTask.status === 'canceled'
                  }
                  onClick={dispatchSelectedTask}
                >
                  Dispatch
                </button>
              </div>
              <div className="project-page__relation-timeline">
                {links.length === 0 ? (
                  <div className="project-page__task-empty">
                    No relations recorded.
                  </div>
                ) : (
                  links.map((link) => (
                    <div className="project-page__relation-row" key={link.id}>
                      <span className="project-page__relation-dot" />
                      <span>{relationLabel(link)}</span>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            <div className="project-page__task-empty">Select a task.</div>
          )}
        </div>
      </div>
    </section>
  );
}
