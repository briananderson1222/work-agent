import { TASK_PRIORITIES, TASK_STATUSES } from '@stallion-ai/contracts';
import { Hono } from 'hono';
import { z } from 'zod';
import type { TaskGraphService } from '../services/task-graph-service.js';
import { errorMessage, getBody, param, validate } from './schemas.js';

const taskCreateSchema = z.object({
  projectId: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  playbookId: z.string().optional(),
  agentId: z.string().optional(),
  createdBy: z.string().optional(),
});

const taskStatusSchema = z.object({
  status: z.enum(TASK_STATUSES),
});

const taskDispatchSchema = z.object({
  agentId: z.string().optional(),
  playbookId: z.string().optional(),
  provider: z.string().min(1).optional(),
  runtimeConfig: z
    .object({
      provider: z.string().min(1).optional(),
      modelId: z.string().optional(),
      modelOptions: z.record(z.unknown()).optional(),
      cwd: z.string().optional(),
    })
    .optional(),
  relatedFiles: z.array(z.string()).optional(),
  sourceSurface: z.string().optional(),
});

export function createTaskRoutes(taskGraphService: TaskGraphService) {
  const app = new Hono();

  app.get('/', (c) => {
    const data = taskGraphService.listTasks(c.req.query('projectId'));
    return c.json({ success: true, data });
  });

  app.post('/', validate(taskCreateSchema), (c) => {
    try {
      const data = taskGraphService.createTask(getBody(c));
      return c.json({ success: true, data }, 201);
    } catch (error) {
      return c.json({ success: false, error: errorMessage(error) }, 400);
    }
  });

  app.get('/sessions/:sessionId/relations', (c) => {
    const data = taskGraphService.readSessionRelations(
      c.req.param('sessionId'),
    );
    return c.json({ success: true, data });
  });

  app.get('/:taskId/graph', (c) => {
    const data = taskGraphService.readTaskGraph(c.req.param('taskId'));
    if (!data) return c.json({ success: false, error: 'Task not found' }, 404);
    return c.json({ success: true, data });
  });

  app.get('/:taskId', (c) => {
    const data = taskGraphService.readTask(c.req.param('taskId'));
    if (!data) return c.json({ success: false, error: 'Task not found' }, 404);
    return c.json({ success: true, data });
  });

  app.patch('/:taskId/status', validate(taskStatusSchema), (c) => {
    try {
      const data = taskGraphService.updateTaskStatus(
        param(c, 'taskId'),
        getBody(c).status,
      );
      return c.json({ success: true, data });
    } catch (error) {
      return c.json({ success: false, error: errorMessage(error) }, 400);
    }
  });

  app.post('/:taskId/dispatch', validate(taskDispatchSchema), async (c) => {
    try {
      const data = await taskGraphService.dispatchTask(
        param(c, 'taskId'),
        getBody(c),
      );
      return c.json({ success: true, data });
    } catch (error) {
      return c.json({ success: false, error: errorMessage(error) }, 400);
    }
  });

  return app;
}
