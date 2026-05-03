import { describe, expect, test } from 'vitest';
import type {
  OrchestrationCommandDispatchResult,
  OrchestrationCommandReceipt,
  OrchestrationSessionDetail,
  OrchestrationSessionSummary,
} from '../orchestration.js';

describe('orchestration session contract shapes', () => {
  test('session summary supports loaded and persisted read-model semantics', () => {
    const summary: OrchestrationSessionSummary = {
      provider: 'claude',
      threadId: 'thread-1',
      status: 'ready',
      model: 'claude-sonnet',
      createdAt: '2026-04-18T00:00:00.000Z',
      updatedAt: '2026-04-18T00:00:01.000Z',
      isLoaded: true,
      isPersisted: true,
      eventCount: 2,
      lastEventAt: '2026-04-18T00:00:02.000Z',
      lastEventMethod: 'turn.completed',
      workspaceIsolation: {
        mode: 'worktree',
        repoPath: '/repo',
        path: '/repo-worktrees/stallion-session-thread-1',
        branch: 'stallion/session/thread-1',
        baseRef: 'HEAD',
        cleanupPolicy: 'cleanup',
        preserveOnFailure: true,
        createdAt: '2026-04-18T00:00:00.000Z',
      },
    };

    expect(summary).toEqual(
      expect.objectContaining({
        threadId: 'thread-1',
        isLoaded: true,
        isPersisted: true,
        eventCount: 2,
        lastEventMethod: 'turn.completed',
        workspaceIsolation: expect.objectContaining({
          mode: 'worktree',
          branch: 'stallion/session/thread-1',
          cleanupPolicy: 'cleanup',
        }),
      }),
    );
  });

  test('session detail pairs one summary with canonical event payloads', () => {
    const detail: OrchestrationSessionDetail = {
      session: {
        provider: 'codex',
        threadId: 'thread-2',
        status: 'running',
        createdAt: '2026-04-18T00:00:00.000Z',
        updatedAt: '2026-04-18T00:00:01.000Z',
        isLoaded: true,
        isPersisted: false,
        eventCount: 1,
      },
      events: [
        {
          provider: 'codex',
          threadId: 'thread-2',
          eventId: 'evt-1',
          createdAt: '2026-04-18T00:00:02.000Z',
          method: 'content.text-delta',
          itemId: 'item-1',
          delta: 'hello',
        },
      ],
    };

    expect(detail).toEqual(
      expect.objectContaining({
        session: expect.objectContaining({
          threadId: 'thread-2',
          isLoaded: true,
          isPersisted: false,
        }),
        events: [
          expect.objectContaining({
            method: 'content.text-delta',
            delta: 'hello',
          }),
        ],
      }),
    );
  });

  test('command receipts are protocol metadata separate from command result payloads', () => {
    const receipt: OrchestrationCommandReceipt = {
      commandId: 'cmd-1',
      threadId: 'thread-1',
      commandType: 'sendTurn',
      status: 'accepted',
      createdAt: '2026-04-18T00:00:03.000Z',
    };
    const result: OrchestrationCommandDispatchResult<{ turnId: string }> = {
      receipt,
      result: { turnId: 'turn-1' },
    };

    expect(result).toEqual({
      receipt: expect.objectContaining({
        commandType: 'sendTurn',
        status: 'accepted',
      }),
      result: { turnId: 'turn-1' },
    });
  });
});
