import type {
  TerminalProcessDetail,
  TerminalProcessSummary,
} from '@stallion-ai/contracts/orchestration';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import { SESSION_LIFECYCLE_STATES } from '../../packages/contracts/src/session-lifecycle.js';
import type { OrchestrationService } from '../services/orchestration-service.js';
import { OrchestrationCommandDispatchError } from '../services/orchestration-service.js';
import { sseOps } from '../telemetry/metrics.js';
import { errorMessage, getBody, param, validate } from './schemas.js';

const providerKindSchema = z.string().min(1);

const startSessionCommandSchema = z.object({
  type: z.literal('startSession'),
  input: z.object({
    threadId: z.string().min(1),
    provider: providerKindSchema,
    cwd: z.string().optional(),
    modelId: z.string().optional(),
    modelOptions: z.record(z.unknown()).optional(),
    resumeCursor: z.unknown().optional(),
    metadata: z.record(z.unknown()).optional(),
  }),
});

const sendTurnCommandSchema = z.object({
  type: z.literal('sendTurn'),
  input: z.object({
    threadId: z.string().min(1),
    input: z.string(),
    attachments: z.array(z.unknown()).optional(),
    modelId: z.string().optional(),
    modelOptions: z.record(z.unknown()).optional(),
  }),
});

const interruptTurnCommandSchema = z.object({
  type: z.literal('interruptTurn'),
  threadId: z.string().min(1),
  turnId: z.string().optional(),
});

const respondToRequestCommandSchema = z.object({
  type: z.literal('respondToRequest'),
  threadId: z.string().min(1),
  requestId: z.string().min(1),
  decision: z.enum(['accept', 'acceptForSession', 'decline', 'cancel']),
});

const stopSessionCommandSchema = z.object({
  type: z.literal('stopSession'),
  threadId: z.string().min(1),
});

const sessionTransitionSchema = z.object({
  state: z.enum(SESSION_LIFECYCLE_STATES),
  reason: z
    .enum([
      'blocked_by_user',
      'retry_requested',
      'request_resolved',
      'manual_update',
      'system_recovered',
    ])
    .optional(),
  message: z.string().min(1).optional(),
});

const orchestrationCommandSchema = z.discriminatedUnion('type', [
  startSessionCommandSchema,
  sendTurnCommandSchema,
  interruptTurnCommandSchema,
  respondToRequestCommandSchema,
  stopSessionCommandSchema,
]);

export function createOrchestrationRoutes(
  orchestrationService: OrchestrationService,
  deps: {
    eventBus: {
      subscribe(
        listener: (event: {
          event: string;
          data?: Record<string, unknown>;
        }) => void,
      ): () => void;
    };
    logger: {
      debug(message: string, meta?: Record<string, unknown>): void;
    };
    terminalService?: {
      listProcessSummaries(): TerminalProcessSummary[];
      readProcess(sessionId: string): TerminalProcessDetail | null;
      close(sessionId: string): Promise<void>;
    };
  },
) {
  const app = new Hono();

  app.get('/providers', async (c) => {
    const data = await orchestrationService.listProviders();
    return c.json({ success: true, data });
  });

  app.get('/providers/:provider/commands', async (c) => {
    const provider = c.req.param('provider');
    const data = await orchestrationService.getProviderCommands(provider);
    return c.json({ success: true, data });
  });

  app.get('/providers/:provider/models', async (c) => {
    const provider = c.req.param('provider');
    const data = await orchestrationService.getProviderModels(provider);
    return c.json({ success: true, data });
  });

  app.get('/sessions', async (c) => {
    const data = await orchestrationService.listSessions();
    return c.json({ success: true, data });
  });

  app.get('/sessions/read-model', async (c) => {
    const data = await orchestrationService.listSessionReadModel();
    return c.json({ success: true, data });
  });

  app.get('/sessions/loaded', async (c) => {
    const data = await orchestrationService.listLoadedSessionReadModel();
    return c.json({ success: true, data });
  });

  app.get('/session-board/projects/:projectSlug', async (c) => {
    try {
      const data = await orchestrationService.listProjectSessionBoard(
        c.req.param('projectSlug'),
      );
      return c.json({ success: true, data });
    } catch (error) {
      return c.json({ success: false, error: errorMessage(error) }, 400);
    }
  });

  app.post(
    '/sessions/:threadId/lifecycle',
    validate(sessionTransitionSchema),
    async (c) => {
      try {
        const body = getBody(c);
        const data = await orchestrationService.transitionSessionLifecycle({
          threadId: param(c, 'threadId'),
          to: body.state,
          reason: body.reason ?? 'manual_update',
          source: 'user_action',
          message: body.message,
        });
        return c.json({ success: true, data });
      } catch (error) {
        return c.json({ success: false, error: errorMessage(error) }, 400);
      }
    },
  );

  app.get('/runs', async (c) => {
    const data = await orchestrationService.listAgentRuns();
    return c.json({ success: true, data });
  });

  app.get('/runs/:runId', async (c) => {
    const data = await orchestrationService.readAgentRun(c.req.param('runId'));
    if (!data) {
      return c.json({ success: false, error: 'Run not found' }, 404);
    }
    return c.json({ success: true, data });
  });

  app.get('/commands/receipts', async (c) => {
    const threadId = c.req.query('threadId');
    const data = orchestrationService.listCommandReceipts(threadId);
    return c.json({ success: true, data });
  });

  app.get('/commands/receipts/:commandId', async (c) => {
    const data = orchestrationService.readCommandReceipt(param(c, 'commandId'));
    if (!data) {
      return c.json(
        { success: false, error: 'Command receipt not found' },
        404,
      );
    }
    return c.json({ success: true, data });
  });

  app.get('/sessions/:threadId/events', async (c) => {
    const detail = await orchestrationService.readSession(
      c.req.param('threadId'),
    );
    if (!detail) {
      return c.json({ success: false, error: 'Session not found' }, 404);
    }
    return c.json({ success: true, data: detail.events });
  });

  app.get('/sessions/:threadId', async (c) => {
    const data = await orchestrationService.readSession(
      c.req.param('threadId'),
    );
    if (!data) {
      return c.json({ success: false, error: 'Session not found' }, 404);
    }
    return c.json({ success: true, data });
  });

  app.get('/processes/terminals', async (c) => {
    if (!deps.terminalService) {
      return c.json(
        { success: false, error: 'Terminal service unavailable' },
        503,
      );
    }
    return c.json({
      success: true,
      data: deps.terminalService.listProcessSummaries(),
    });
  });

  app.get('/processes/terminals/:sessionId', async (c) => {
    if (!deps.terminalService) {
      return c.json(
        { success: false, error: 'Terminal service unavailable' },
        503,
      );
    }
    const data = deps.terminalService.readProcess(c.req.param('sessionId'));
    if (!data) {
      return c.json({ success: false, error: 'Process not found' }, 404);
    }
    return c.json({ success: true, data });
  });

  app.delete('/processes/terminals/:sessionId', async (c) => {
    if (!deps.terminalService) {
      return c.json(
        { success: false, error: 'Terminal service unavailable' },
        503,
      );
    }
    await deps.terminalService.close(c.req.param('sessionId'));
    return c.json({
      success: true,
      data: { sessionId: c.req.param('sessionId') },
    });
  });

  app.post('/commands', validate(orchestrationCommandSchema), async (c) => {
    try {
      const result = await orchestrationService.dispatchWithReceipt(getBody(c));
      return c.json({
        success: true,
        data: result.result ?? null,
        receipt: result.receipt,
      });
    } catch (error) {
      return c.json(
        {
          success: false,
          error: errorMessage(error),
          ...(error instanceof OrchestrationCommandDispatchError
            ? { receipt: error.receipt }
            : {}),
        },
        400,
      );
    }
  });

  app.get('/events', (c) => {
    return streamSSE(c, async (stream) => {
      sseOps.add(1, { op: 'orchestration_connect' });
      const sessions = await orchestrationService.listSessionReadModel();
      await stream.writeSSE({
        event: 'orchestration:snapshot',
        data: JSON.stringify({ sessions }),
      });

      const unsub = deps.eventBus.subscribe((evt) => {
        if (evt.event !== 'orchestration:event') return;
        stream
          .writeSSE({
            event: 'orchestration:event',
            data: JSON.stringify(evt.data ?? {}),
          })
          .catch(() => {});
      });

      const keepAlive = setInterval(() => {
        stream.writeSSE({ event: 'ping', data: '' }).catch(() => {});
      }, 30_000);

      try {
        await new Promise((_, reject) => {
          stream.onAbort(() => reject(new Error('aborted')));
        });
      } catch (error) {
        deps.logger.debug('Orchestration SSE client disconnected', {
          error: error instanceof Error ? error.message : String(error),
        });
      }

      clearInterval(keepAlive);
      unsub();
    });
  });

  return app;
}
