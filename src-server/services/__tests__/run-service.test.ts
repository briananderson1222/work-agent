import { beforeEach, describe, expect, test, vi } from 'vitest';
import { RunService } from '../run-service.js';

function orchestrationRun(overrides: Record<string, unknown> = {}) {
  return {
    runId: 'legacy-1',
    sessionId: 'sess-1',
    providerId: 'claude',
    source: 'orchestration' as const,
    executionClass: 'connected' as const,
    status: 'completed',
    startedAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-01-02T00:01:00.000Z',
    retryEligible: false,
    attempt: 1,
    eventCount: 3,
    ...overrides,
  } as any;
}

function scheduleRun(overrides: Record<string, unknown> = {}) {
  return {
    runId: 'schedule:built-in:job-a:log-1',
    providerId: 'built-in',
    source: 'schedule' as const,
    sourceId: 'job-a',
    status: 'completed',
    startedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:05.000Z',
    retryEligible: false,
    attempt: 1,
    ...overrides,
  } as any;
}

describe('RunService', () => {
  let orchestrationService: {
    listAgentRuns: ReturnType<typeof vi.fn>;
    readAgentRun: ReturnType<typeof vi.fn>;
  };
  let schedulerService: {
    listRunSummaries: ReturnType<typeof vi.fn>;
    readRunSummary: ReturnType<typeof vi.fn>;
    readOutputRef: ReturnType<typeof vi.fn>;
  };
  let service: RunService;

  beforeEach(() => {
    orchestrationService = {
      listAgentRuns: vi.fn(async () => [] as any[]),
      readAgentRun: vi.fn(async () => null),
    };
    schedulerService = {
      listRunSummaries: vi.fn(async () => [] as any[]),
      readRunSummary: vi.fn(async () => null),
      readOutputRef: vi.fn(async () => ''),
    };
    service = new RunService(
      orchestrationService as any,
      schedulerService as any,
    );
  });

  // ── listRuns ──

  test('listRuns merges orchestration and schedule runs sorted by startedAt', async () => {
    orchestrationService.listAgentRuns.mockResolvedValue([orchestrationRun()]);
    schedulerService.listRunSummaries.mockResolvedValue([scheduleRun()]);
    const runs = await service.listRuns();
    expect(runs.map((r) => r.source)).toEqual(['schedule', 'orchestration']);
    expect(runs[0].startedAt <= runs[1].startedAt).toBe(true);
  });

  test('listRuns projects orchestration runs into composite run ids with legacy metadata', async () => {
    orchestrationService.listAgentRuns.mockResolvedValue([orchestrationRun()]);
    const runs = await service.listRuns({ source: 'orchestration' });
    expect(runs).toHaveLength(1);
    expect(runs[0].runId).toBe('orchestration:claude:sess-1');
    expect(runs[0].sourceId).toBe('sess-1');
    expect(runs[0].metadata).toMatchObject({
      legacyRunId: 'legacy-1',
      sessionId: 'sess-1',
      executionClass: 'connected',
    });
  });

  test('listRuns with source=orchestration never queries the scheduler', async () => {
    orchestrationService.listAgentRuns.mockResolvedValue([orchestrationRun()]);
    await service.listRuns({ source: 'orchestration' });
    expect(schedulerService.listRunSummaries).not.toHaveBeenCalled();
  });

  test('listRuns with source=schedule skips orchestration and forwards filters', async () => {
    schedulerService.listRunSummaries.mockResolvedValue([scheduleRun()]);
    const runs = await service.listRuns({
      source: 'schedule',
      providerId: 'built-in',
      sourceId: 'job-a',
    });
    expect(orchestrationService.listAgentRuns).not.toHaveBeenCalled();
    expect(schedulerService.listRunSummaries).toHaveBeenCalledWith({
      providerId: 'built-in',
      sourceId: 'job-a',
    });
    expect(runs).toHaveLength(1);
  });

  test('listRuns applies providerId and sourceId filters to orchestration runs', async () => {
    orchestrationService.listAgentRuns.mockResolvedValue([
      orchestrationRun(),
      orchestrationRun({ providerId: 'codex', sessionId: 'sess-2' }),
    ]);
    const byProvider = await service.listRuns({
      source: 'orchestration',
      providerId: 'codex',
    });
    expect(byProvider.map((r) => r.providerId)).toEqual(['codex']);

    const bySource = await service.listRuns({
      source: 'orchestration',
      sourceId: 'sess-1',
    });
    expect(bySource.map((r) => r.sourceId)).toEqual(['sess-1']);
  });

  // ── readRun ──

  test('readRun delegates schedule run ids to the scheduler', async () => {
    const run = scheduleRun();
    schedulerService.readRunSummary.mockResolvedValue(run);
    const result = await service.readRun('schedule:built-in:job-a:log-1');
    expect(schedulerService.readRunSummary).toHaveBeenCalledWith(
      'schedule:built-in:job-a:log-1',
    );
    expect(result).toBe(run);
    expect(orchestrationService.listAgentRuns).not.toHaveBeenCalled();
  });

  test('readRun resolves orchestration run ids from the run list', async () => {
    orchestrationService.listAgentRuns.mockResolvedValue([orchestrationRun()]);
    const found = await service.readRun('orchestration:claude:sess-1');
    expect(found?.runId).toBe('orchestration:claude:sess-1');

    const missing = await service.readRun('orchestration:claude:ghost');
    expect(missing).toBeNull();
  });

  test('readRun falls back to legacy run ids via readAgentRun', async () => {
    orchestrationService.readAgentRun.mockResolvedValue(orchestrationRun());
    const result = await service.readRun('legacy-1');
    expect(orchestrationService.readAgentRun).toHaveBeenCalledWith('legacy-1');
    expect(result?.runId).toBe('orchestration:claude:sess-1');
    expect(result?.metadata?.legacyRunId).toBe('legacy-1');
  });

  test('readRun returns null for unknown legacy run ids', async () => {
    orchestrationService.readAgentRun.mockResolvedValue(null);
    expect(await service.readRun('nope')).toBeNull();
  });

  // ── readOutput ──

  test('readOutput delegates schedule refs to the scheduler', async () => {
    schedulerService.readOutputRef.mockResolvedValue('the output');
    const ref = {
      source: 'schedule',
      providerId: 'built-in',
      runId: 'schedule:built-in:job-a:log-1',
      artifactId: 'log-1',
      kind: 'output',
    } as any;
    expect(await service.readOutput(ref)).toBe('the output');
    expect(schedulerService.readOutputRef).toHaveBeenCalledWith(ref);
  });

  test('readOutput throws for sources without an output reader', async () => {
    await expect(
      service.readOutput({
        source: 'orchestration',
        providerId: 'claude',
        runId: 'orchestration:claude:sess-1',
        artifactId: 'a',
        kind: 'output',
      } as any),
    ).rejects.toThrow("Run source 'orchestration' has no output reader");
    expect(schedulerService.readOutputRef).not.toHaveBeenCalled();
  });
});
