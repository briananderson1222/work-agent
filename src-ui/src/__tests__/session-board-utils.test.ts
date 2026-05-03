import type { SessionBoardItem } from '@stallion-ai/sdk';
import { describe, expect, test } from 'vitest';
import {
  filterSessionBoardItems,
  groupSessionBoardItems,
  nextQuickAction,
} from '../views/session-board-utils';

const baseItem: SessionBoardItem = {
  sessionId: 's1',
  provider: 'codex',
  runtimeKind: 'codex',
  agentType: 'connected',
  lifecycleState: 'review_pending',
  pendingReview: true,
  projectSlug: 'alpha',
  assignedAgentSlug: 'reviewer',
  status: 'running',
  createdAt: '2026-05-03T10:00:00.000Z',
  updatedAt: '2026-05-03T10:00:01.000Z',
  isLoaded: true,
  isPersisted: true,
  eventCount: 2,
  retryEligible: false,
  openHref: '/projects/alpha?chat=s1',
};

describe('session board utils', () => {
  test('filters project session rows by lifecycle and runtime metadata', () => {
    const items: SessionBoardItem[] = [
      baseItem,
      {
        ...baseItem,
        sessionId: 's2',
        runtimeKind: 'claude',
        lifecycleState: 'running',
        pendingReview: false,
      },
    ];

    expect(
      filterSessionBoardItems(items, {
        state: 'review_pending',
        runtimeKind: 'codex',
        agentType: 'connected',
        assignedAgentSlug: 'reviewer',
      }),
    ).toEqual([baseItem]);
  });

  test('groups review_pending state and exposes expected quick actions', () => {
    const groups = groupSessionBoardItems([
      baseItem,
      { ...baseItem, sessionId: 's3', lifecycleState: 'failed' },
    ]);

    expect(groups.review_pending).toHaveLength(1);
    expect(nextQuickAction(baseItem)).toBe('resume');
    expect(nextQuickAction({ ...baseItem, lifecycleState: 'failed' })).toBe(
      'retry',
    );
  });
});
