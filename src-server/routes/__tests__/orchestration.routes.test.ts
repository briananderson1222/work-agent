import { describe, expect, test, vi } from 'vitest';
import { EventBus } from '../../services/event-bus.js';
import { createOrchestrationRoutes } from '../orchestration.js';

async function readStreamUntil(
  stream: ReadableStream<Uint8Array>,
  matcher: (payload: string) => boolean,
): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let output = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      output += decoder.decode(value, { stream: true });
      if (matcher(output)) {
        return output;
      }
    }
  } finally {
    await reader.cancel();
  }

  return output;
}

describe('Orchestration Routes', () => {
  test('GET /providers returns orchestration provider summaries', async () => {
    const service = {
      listProviders: vi.fn().mockResolvedValue([
        {
          provider: 'claude',
          prerequisites: [],
          activeSessions: 1,
        },
      ]),
      listSessions: vi.fn().mockResolvedValue([]),
      dispatch: vi.fn(),
    };
    const app = createOrchestrationRoutes(service as any, {
      eventBus: new EventBus(),
      logger: { debug: vi.fn() },
    });

    const res = await app.request('/providers');
    const body = await res.json();
    expect(body).toEqual({
      success: true,
      data: [
        {
          provider: 'claude',
          prerequisites: [],
          activeSessions: 1,
        },
      ],
    });
  });

  test('POST /commands validates and dispatches orchestration commands', async () => {
    const service = {
      listProviders: vi.fn(),
      listSessions: vi.fn().mockResolvedValue([]),
      dispatchWithReceipt: vi.fn().mockResolvedValue({
        receipt: {
          commandId: 'cmd-1',
          threadId: 'thread-1',
          commandType: 'startSession',
          status: 'accepted',
          createdAt: '2026-03-28T00:00:00.000Z',
        },
        result: {
          provider: 'bedrock',
          threadId: 'thread-1',
          status: 'ready',
        },
      }),
    };
    const app = createOrchestrationRoutes(service as any, {
      eventBus: new EventBus(),
      logger: { debug: vi.fn() },
    });

    const res = await app.request('/commands', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'startSession',
        input: { threadId: 'thread-1', provider: 'bedrock' },
      }),
    });
    const body = await res.json();

    expect(service.dispatchWithReceipt).toHaveBeenCalledWith({
      type: 'startSession',
      input: { threadId: 'thread-1', provider: 'bedrock' },
    });
    expect(body.success).toBe(true);
    expect(body.data).toMatchObject({
      provider: 'bedrock',
      threadId: 'thread-1',
    });
    expect(body.receipt).toEqual({
      commandId: 'cmd-1',
      threadId: 'thread-1',
      commandType: 'startSession',
      status: 'accepted',
      createdAt: '2026-03-28T00:00:00.000Z',
    });
  });

  test('GET /commands/receipts exposes command receipt history and detail', async () => {
    const receipt = {
      commandId: 'cmd-9',
      threadId: 'thread-9',
      commandType: 'sendTurn',
      status: 'accepted',
      createdAt: '2026-03-28T00:00:00.000Z',
    };
    const service = {
      listProviders: vi.fn(),
      listSessions: vi.fn().mockResolvedValue([]),
      listCommandReceipts: vi.fn().mockReturnValue([receipt]),
      readCommandReceipt: vi.fn().mockReturnValue(receipt),
      dispatchWithReceipt: vi.fn(),
    };
    const app = createOrchestrationRoutes(service as any, {
      eventBus: new EventBus(),
      logger: { debug: vi.fn() },
    });

    const listRes = await app.request('/commands/receipts?threadId=thread-9');
    expect(await listRes.json()).toEqual({
      success: true,
      data: [receipt],
    });
    expect(service.listCommandReceipts).toHaveBeenCalledWith('thread-9');

    const detailRes = await app.request('/commands/receipts/cmd-9');
    expect(await detailRes.json()).toEqual({
      success: true,
      data: receipt,
    });
    expect(service.readCommandReceipt).toHaveBeenCalledWith('cmd-9');
  });

  test('GET /sessions/read-model and /sessions/loaded expose stable read-model surfaces', async () => {
    const service = {
      listProviders: vi.fn(),
      listSessions: vi.fn().mockResolvedValue([]),
      listSessionReadModel: vi.fn().mockResolvedValue([
        {
          provider: 'claude',
          threadId: 'thread-1',
          status: 'running',
          isLoaded: true,
          isPersisted: true,
          eventCount: 2,
          createdAt: '2026-03-28T00:00:00.000Z',
          updatedAt: '2026-03-28T00:00:01.000Z',
        },
      ]),
      listLoadedSessionReadModel: vi.fn().mockResolvedValue([
        {
          provider: 'claude',
          threadId: 'thread-1',
          status: 'running',
          isLoaded: true,
          isPersisted: true,
          eventCount: 2,
          createdAt: '2026-03-28T00:00:00.000Z',
          updatedAt: '2026-03-28T00:00:01.000Z',
        },
      ]),
      listAgentRuns: vi.fn(),
      readAgentRun: vi.fn(),
      readSession: vi.fn(),
      dispatch: vi.fn(),
    };
    const app = createOrchestrationRoutes(service as any, {
      eventBus: new EventBus(),
      logger: { debug: vi.fn() },
    });

    const readModelRes = await app.request('/sessions/read-model');
    expect(await readModelRes.json()).toEqual({
      success: true,
      data: [
        expect.objectContaining({
          threadId: 'thread-1',
          isLoaded: true,
          isPersisted: true,
        }),
      ],
    });

    const loadedRes = await app.request('/sessions/loaded');
    expect(await loadedRes.json()).toEqual({
      success: true,
      data: [
        expect.objectContaining({
          threadId: 'thread-1',
          isLoaded: true,
        }),
      ],
    });
  });

  test('session board route lists project sessions and transition route validates actions', async () => {
    const service = {
      listProviders: vi.fn(),
      listSessions: vi.fn().mockResolvedValue([]),
      listSessionReadModel: vi.fn(),
      listLoadedSessionReadModel: vi.fn(),
      listProjectSessionBoard: vi.fn().mockResolvedValue([
        {
          sessionId: 'thread-board',
          provider: 'codex',
          runtimeKind: 'codex',
          agentType: 'connected',
          lifecycleState: 'review_pending',
          pendingReview: true,
          projectSlug: 'alpha',
          status: 'running',
          createdAt: '2026-05-03T10:00:00.000Z',
          updatedAt: '2026-05-03T10:00:01.000Z',
          isLoaded: true,
          isPersisted: true,
          eventCount: 2,
          retryEligible: false,
          openHref: '/projects/alpha?chat=thread-board',
        },
      ]),
      transitionSessionLifecycle: vi.fn().mockResolvedValue({
        provider: 'codex',
        threadId: 'thread-board',
        status: 'running',
        lifecycleState: 'blocked',
        createdAt: '2026-05-03T10:00:00.000Z',
        updatedAt: '2026-05-03T10:00:02.000Z',
        isLoaded: true,
        isPersisted: true,
        eventCount: 3,
      }),
      dispatch: vi.fn(),
    };
    const app = createOrchestrationRoutes(service as any, {
      eventBus: new EventBus(),
      logger: { debug: vi.fn() },
    });

    const listRes = await app.request('/session-board/projects/alpha');
    expect(await listRes.json()).toEqual({
      success: true,
      data: [expect.objectContaining({ sessionId: 'thread-board' })],
    });
    expect(service.listProjectSessionBoard).toHaveBeenCalledWith('alpha');

    const transitionRes = await app.request(
      '/sessions/thread-board/lifecycle',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          state: 'blocked',
          reason: 'blocked_by_user',
          message: 'Needs review',
        }),
      },
    );
    expect(await transitionRes.json()).toEqual({
      success: true,
      data: expect.objectContaining({ lifecycleState: 'blocked' }),
    });
    expect(service.transitionSessionLifecycle).toHaveBeenCalledWith({
      threadId: 'thread-board',
      to: 'blocked',
      reason: 'blocked_by_user',
      source: 'user_action',
      message: 'Needs review',
    });
  });

  test('GET /runs exposes a read-only agent run ledger surface', async () => {
    const service = {
      listProviders: vi.fn(),
      listSessions: vi.fn().mockResolvedValue([]),
      listSessionReadModel: vi.fn(),
      listLoadedSessionReadModel: vi.fn(),
      listAgentRuns: vi.fn().mockResolvedValue([
        {
          runId: 'thread-run',
          sessionId: 'thread-run',
          providerId: 'codex',
          source: 'orchestration',
          executionClass: 'connected',
          status: 'failed',
          startedAt: '2026-03-28T00:00:00.000Z',
          updatedAt: '2026-03-28T00:00:02.000Z',
          completedAt: '2026-03-28T00:00:02.000Z',
          failureKind: 'timeout',
          failureMessage: 'timeout',
          retryEligible: true,
          attempt: 1,
          eventCount: 2,
        },
      ]),
      readAgentRun: vi.fn().mockResolvedValue({
        runId: 'thread-run',
        sessionId: 'thread-run',
        providerId: 'codex',
        source: 'orchestration',
        executionClass: 'connected',
        status: 'failed',
        startedAt: '2026-03-28T00:00:00.000Z',
        updatedAt: '2026-03-28T00:00:02.000Z',
        completedAt: '2026-03-28T00:00:02.000Z',
        failureKind: 'timeout',
        failureMessage: 'timeout',
        retryEligible: true,
        attempt: 1,
        eventCount: 2,
      }),
      readSession: vi.fn(),
      dispatch: vi.fn(),
    };
    const app = createOrchestrationRoutes(service as any, {
      eventBus: new EventBus(),
      logger: { debug: vi.fn() },
    });

    const listRes = await app.request('/runs');
    expect(await listRes.json()).toEqual({
      success: true,
      data: [
        expect.objectContaining({
          runId: 'thread-run',
          status: 'failed',
          retryEligible: true,
        }),
      ],
    });

    const detailRes = await app.request('/runs/thread-run');
    expect(await detailRes.json()).toEqual({
      success: true,
      data: expect.objectContaining({
        runId: 'thread-run',
        failureKind: 'timeout',
      }),
    });
    expect(service.dispatch).not.toHaveBeenCalled();
  });

  test('GET /sessions/:threadId and /sessions/:threadId/events return detail and event history', async () => {
    const detail = {
      session: {
        provider: 'claude',
        threadId: 'thread-9',
        status: 'ready',
        isLoaded: false,
        isPersisted: true,
        eventCount: 1,
        createdAt: '2026-03-28T00:00:00.000Z',
        updatedAt: '2026-03-28T00:00:01.000Z',
      },
      events: [
        {
          provider: 'claude',
          threadId: 'thread-9',
          createdAt: '2026-03-28T00:00:02.000Z',
          eventId: 'evt-9',
          method: 'session.configured',
          sessionId: 'thread-9',
        },
      ],
    };
    const service = {
      listProviders: vi.fn(),
      listSessions: vi.fn().mockResolvedValue([]),
      listSessionReadModel: vi.fn(),
      listLoadedSessionReadModel: vi.fn(),
      readSession: vi.fn().mockResolvedValue(detail),
      dispatch: vi.fn(),
    };
    const app = createOrchestrationRoutes(service as any, {
      eventBus: new EventBus(),
      logger: { debug: vi.fn() },
    });

    const detailRes = await app.request('/sessions/thread-9');
    expect(await detailRes.json()).toEqual({
      success: true,
      data: detail,
    });

    const eventsRes = await app.request('/sessions/thread-9/events');
    expect(await eventsRes.json()).toEqual({
      success: true,
      data: detail.events,
    });
  });

  test('terminal process routes expose summaries, detail, and cleanup', async () => {
    const terminalService = {
      listProcessSummaries: vi.fn().mockReturnValue([
        {
          kind: 'terminal',
          sessionId: 'project:t1',
          projectSlug: 'project',
          terminalId: 't1',
          cwd: '/tmp/project',
          status: 'running',
          pid: 12345,
          exitCode: null,
          hasRunningSubprocess: true,
          cols: 80,
          rows: 24,
        },
      ]),
      readProcess: vi.fn().mockImplementation((id: string) =>
        id === 'project:t1'
          ? {
              process: {
                kind: 'terminal',
                sessionId: 'project:t1',
                projectSlug: 'project',
                terminalId: 't1',
                cwd: '/tmp/project',
                status: 'running',
                pid: 12345,
                exitCode: null,
                hasRunningSubprocess: true,
                cols: 80,
                rows: 24,
              },
              history: 'npm run dev\n',
            }
          : null,
      ),
      close: vi.fn().mockResolvedValue(undefined),
    };
    const service = {
      listProviders: vi.fn(),
      listSessions: vi.fn().mockResolvedValue([]),
      listSessionReadModel: vi.fn().mockResolvedValue([]),
      listLoadedSessionReadModel: vi.fn().mockResolvedValue([]),
      readSession: vi.fn(),
      dispatch: vi.fn(),
    };
    const app = createOrchestrationRoutes(service as any, {
      eventBus: new EventBus(),
      logger: { debug: vi.fn() },
      terminalService,
    });

    const listRes = await app.request('/processes/terminals');
    expect(await listRes.json()).toEqual({
      success: true,
      data: [
        expect.objectContaining({
          sessionId: 'project:t1',
          hasRunningSubprocess: true,
        }),
      ],
    });

    const detailRes = await app.request('/processes/terminals/project:t1');
    expect(await detailRes.json()).toEqual({
      success: true,
      data: expect.objectContaining({
        process: expect.objectContaining({ sessionId: 'project:t1' }),
        history: 'npm run dev\n',
      }),
    });

    const closeRes = await app.request('/processes/terminals/project:t1', {
      method: 'DELETE',
    });
    expect(await closeRes.json()).toEqual({
      success: true,
      data: { sessionId: 'project:t1' },
    });
    expect(terminalService.close).toHaveBeenCalledWith('project:t1');
  });

  test('GET /events streams the initial snapshot and subsequent canonical events', async () => {
    const eventBus = new EventBus();
    const service = {
      listProviders: vi.fn().mockResolvedValue([]),
      listSessions: vi.fn().mockResolvedValue([
        {
          provider: 'claude',
          threadId: 'thread-1',
          status: 'running',
          model: 'claude-sonnet',
          createdAt: '2026-03-28T00:00:00.000Z',
          updatedAt: '2026-03-28T00:00:01.000Z',
        },
      ]),
      listSessionReadModel: vi.fn().mockResolvedValue([
        {
          provider: 'claude',
          threadId: 'thread-1',
          status: 'running',
          model: 'claude-sonnet',
          isLoaded: true,
          isPersisted: true,
          eventCount: 1,
          createdAt: '2026-03-28T00:00:00.000Z',
          updatedAt: '2026-03-28T00:00:01.000Z',
        },
      ]),
      dispatch: vi.fn(),
    };
    const app = createOrchestrationRoutes(service as any, {
      eventBus,
      logger: { debug: vi.fn() },
    });

    const res = await app.request('/events');
    expect(res.status).toBe(200);
    expect(res.body).toBeTruthy();

    await new Promise((resolve) => setTimeout(resolve, 0));
    eventBus.emit('orchestration:event', {
      event: {
        provider: 'claude',
        threadId: 'thread-1',
        createdAt: '2026-03-28T00:00:02.000Z',
        method: 'request.opened',
        requestId: 'req-1',
        requestType: 'approval',
        title: 'Allow Read',
      },
    });

    const payload = await readStreamUntil(res.body!, (text) => {
      return (
        text.includes('event: orchestration:snapshot') &&
        text.includes('event: orchestration:event')
      );
    });

    expect(payload).toContain('event: orchestration:snapshot');
    expect(payload).toContain('"threadId":"thread-1"');
    expect(payload).toContain('"isLoaded":true');
    expect(payload).toContain('event: orchestration:event');
    expect(payload).toContain('"requestId":"req-1"');
  });
});
