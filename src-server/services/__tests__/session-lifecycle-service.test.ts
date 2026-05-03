import { describe, expect, test } from 'vitest';
import {
  createManualSessionTransitionEvent,
  normalizeCanonicalRuntimeEventLifecycle,
  projectSessionLifecycle,
} from '../session-lifecycle-service.js';

describe('session-lifecycle-service', () => {
  test('normalizes approval requests into review_pending lifecycle metadata', () => {
    const event = normalizeCanonicalRuntimeEventLifecycle(
      {
        eventId: 'evt-1',
        provider: 'codex',
        threadId: 'thread-1',
        createdAt: '2026-05-03T10:00:00.000Z',
        method: 'request.opened',
        requestId: 'req-1',
        requestType: 'approval',
        title: 'Approve tool',
      },
      'running',
    );

    expect(event).toEqual(
      expect.objectContaining({
        sessionState: 'review_pending',
        previousState: 'running',
        transitionReason: 'review_requested',
        transitionSource: 'runtime',
      }),
    );
  });

  test('projects pending review and project metadata from events', () => {
    const projection = projectSessionLifecycle({
      session: {
        provider: 'claude',
        threadId: 'thread-2',
        status: 'running',
        createdAt: '2026-05-03T10:00:00.000Z',
        updatedAt: '2026-05-03T10:00:01.000Z',
      },
      events: [
        {
          eventId: 'evt-2',
          provider: 'claude',
          threadId: 'thread-2',
          createdAt: '2026-05-03T10:00:00.000Z',
          method: 'session.configured',
          sessionId: 'thread-2',
          metadata: { projectSlug: 'alpha', agentSlug: 'reviewer' },
        },
        {
          eventId: 'evt-3',
          provider: 'claude',
          threadId: 'thread-2',
          createdAt: '2026-05-03T10:00:02.000Z',
          method: 'request.opened',
          requestId: 'req-2',
          requestType: 'confirmation',
          title: 'Review output',
        },
      ],
    });

    expect(projection).toEqual(
      expect.objectContaining({
        lifecycleState: 'review_pending',
        pendingReview: true,
        projectSlug: 'alpha',
        assignedAgentSlug: 'reviewer',
      }),
    );
  });

  test('creates validated manual transition events for board actions', () => {
    const event = createManualSessionTransitionEvent({
      provider: 'codex',
      threadId: 'thread-3',
      from: 'blocked',
      to: 'running',
      reason: 'request_resolved',
      source: 'user_action',
    });

    expect(event).toEqual(
      expect.objectContaining({
        method: 'session.state-changed',
        sessionState: 'running',
        previousState: 'blocked',
        transitionReason: 'request_resolved',
        transitionSource: 'user_action',
      }),
    );
  });
});
