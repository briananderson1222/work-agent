import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../telemetry/metrics.js', () => ({
  reviewDecisions: { add: vi.fn() },
  reviewProposals: { add: vi.fn() },
  reviewQueueDepthSamples: { add: vi.fn() },
  reviewTimeToDecision: { record: vi.fn() },
}));

const {
  ProposedChangeService,
  ProposedChangeTransitionError,
  ProposedChangeValidationError,
} = await import('../proposed-change-service.js');

describe('ProposedChangeService', () => {
  let dir: string;
  let service: InstanceType<typeof ProposedChangeService>;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'proposed-change-test-'));
    service = new ProposedChangeService(dir);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test('creates and filters pending proposed changes', () => {
    const change = service.create({
      sessionId: 'session-1',
      projectId: 'project-a',
      path: 'README.md',
      changeType: 'modify',
      contentKind: 'markdown',
      baseSnapshot: { content: '# Old' },
      proposedSnapshot: { content: '# New' },
      sourceRuntime: 'claude',
    });

    expect(change.status).toBe('pending');
    expect(service.list({ projectId: 'project-a' })).toHaveLength(1);
    expect(service.list({ sessionId: 'session-1' })).toHaveLength(1);
    expect(service.list({ status: ['approved'] })).toHaveLength(0);
  });

  test('approves and rejects only pending changes', () => {
    const change = service.create({
      sessionId: 'session-1',
      projectId: 'project-a',
      path: 'src/index.ts',
      changeType: 'modify',
      contentKind: 'code',
      baseSnapshot: { content: 'old' },
      proposedSnapshot: { content: 'new' },
      sourceRuntime: 'codex',
    });

    const approved = service.approve(change.id, {
      actorId: 'user-1',
      reason: 'Looks correct',
    });

    expect(approved.status).toBe('approved');
    expect(approved.decisions[0]).toMatchObject({
      actorId: 'user-1',
      actorType: 'human',
      decision: 'approved',
      reason: 'Looks correct',
    });
    expect(() => service.reject(change.id)).toThrow(
      ProposedChangeTransitionError,
    );
  });

  test('bulk reject records a shared bulk decision id', () => {
    const first = service.create({
      sessionId: 'session-1',
      projectId: 'project-a',
      path: 'a.ts',
      changeType: 'modify',
      contentKind: 'code',
      baseSnapshot: { content: 'a' },
      proposedSnapshot: { content: 'b' },
      sourceRuntime: 'codex',
    });
    const second = service.create({
      sessionId: 'session-1',
      projectId: 'project-a',
      path: 'b.ts',
      changeType: 'modify',
      contentKind: 'code',
      baseSnapshot: { content: 'a' },
      proposedSnapshot: { content: 'b' },
      sourceRuntime: 'codex',
    });

    const rejected = service.bulkReject({
      ids: [first.id, second.id],
      reason: 'Wrong direction',
    });

    expect(rejected).toHaveLength(2);
    expect(rejected.every((change) => change.status === 'rejected')).toBe(true);
    expect(rejected[0].decisions[0].bulkDecisionId).toBeTruthy();
    expect(rejected[0].decisions[0].bulkDecisionId).toBe(
      rejected[1].decisions[0].bulkDecisionId,
    );
  });

  test('rejects invalid create input before persistence', () => {
    expect(() =>
      service.create({
        sessionId: '',
        projectId: 'project-a',
        path: '',
        changeType: 'modify',
        contentKind: 'code',
        sourceRuntime: '',
      }),
    ).toThrow(ProposedChangeValidationError);
    expect(service.list()).toEqual([]);
  });
});
