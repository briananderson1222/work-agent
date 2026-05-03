import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', () => ({
  _getApiBase: vi.fn().mockResolvedValue('http://example.test'),
}));

import {
  approveProposedChange,
  bulkRejectProposedChanges,
  fetchProposedChanges,
  proposedChangesQueryKey,
} from '../query-domains/proposedChanges';

describe('proposedChanges query domain', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', vi.fn());
  });

  it('builds a stable query key from filters', () => {
    expect(
      proposedChangesQueryKey({
        projectId: 'project-a',
        status: ['pending'],
      }),
    ).toEqual([
      'proposed-changes',
      {
        projectId: 'project-a',
        status: ['pending'],
      },
    ]);
  });

  it('fetches proposed changes with status, session, and project filters', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: [{ id: 'change-1' }] }),
    } as Response);

    await expect(
      fetchProposedChanges({
        status: ['pending', 'rejected'],
        sessionId: 'session-1',
        projectId: 'project-a',
      }),
    ).resolves.toEqual([{ id: 'change-1' }]);

    expect(fetch).toHaveBeenCalledWith(
      'http://example.test/api/proposed-changes?status=pending&status=rejected&sessionId=session-1&projectId=project-a',
    );
  });

  it('posts single and bulk decisions through the API contract', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: { id: 'change-1' } }),
    } as Response);

    await expect(
      approveProposedChange({
        id: 'change-1',
        decision: { reason: 'good' },
      }),
    ).resolves.toEqual({ id: 'change-1' });
    expect(fetch).toHaveBeenCalledWith(
      'http://example.test/api/proposed-changes/change-1/approve',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'good' }),
      },
    );

    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: [{ id: 'change-2' }] }),
    } as Response);

    await expect(
      bulkRejectProposedChanges({
        ids: ['change-2'],
        reason: 'wrong',
      }),
    ).resolves.toEqual([{ id: 'change-2' }]);
    expect(fetch).toHaveBeenLastCalledWith(
      'http://example.test/api/proposed-changes/bulk/reject',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: ['change-2'], reason: 'wrong' }),
      },
    );
  });
});
