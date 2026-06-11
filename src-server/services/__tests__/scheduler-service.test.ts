import { beforeEach, describe, expect, test, vi } from 'vitest';

// ── Hoisted builtin stub so SchedulerService never touches the real
//    BuiltinScheduler (fs, timers) — this suite is about routing/wiring. ──

const { builtinMock } = vi.hoisted(() => ({
  builtinMock: {
    id: 'built-in',
    displayName: 'Built-in',
    capabilities: ['cron'],
    start: vi.fn(),
    stop: vi.fn(async () => {}),
    setChatFn: vi.fn(),
    setNotificationService: vi.fn(),
    getFormFields: vi.fn(() => [{ id: 'cron' }]),
    listJobs: vi.fn(async () => [] as any[]),
    addJob: vi.fn(async () => 'added to builtin'),
    editJob: vi.fn(async () => 'edited'),
    removeJob: vi.fn(async () => {}),
    runJob: vi.fn(async () => 'ran'),
    enableJob: vi.fn(async () => {}),
    disableJob: vi.fn(async () => {}),
    getJobLogs: vi.fn(async () => [] as any[]),
    getStats: vi.fn(async () => ({ jobs: [] as any[] })),
    getStatus: vi.fn(async () => ({ running: true, jobCount: 0 })),
  },
}));

vi.mock('../builtin-scheduler.js', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../builtin-scheduler.js')>();
  return {
    ...actual,
    BuiltinScheduler: class {
      constructor() {
        // biome-ignore lint/correctness/noConstructorReturn: test stand-in
        return builtinMock;
      }
    },
  };
});

vi.mock('../../telemetry/metrics.js', () => ({
  schedulerJobRuns: { add: vi.fn() },
  schedulerJobDuration: { record: vi.fn() },
}));

const { SchedulerService } = await import('../scheduler-service.js');
const { createScheduleRunId } = await import('../run-projection.js');
const { schedulerJobDuration, schedulerJobRuns } = await import(
  '../../telemetry/metrics.js'
);

const mockLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
};

function createProvider(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    displayName: `${id} provider`,
    capabilities: ['cron'],
    listJobs: vi.fn(async () => [] as any[]),
    addJob: vi.fn(async () => `added to ${id}`),
    editJob: vi.fn(async () => 'edited'),
    removeJob: vi.fn(async () => {}),
    runJob: vi.fn(async () => 'ok'),
    enableJob: vi.fn(async () => {}),
    disableJob: vi.fn(async () => {}),
    getJobLogs: vi.fn(async () => [] as any[]),
    getStats: vi.fn(async () => ({ jobs: [] as any[] })),
    getStatus: vi.fn(async () => ({ running: true, jobCount: 0 })),
    ...overrides,
  } as any;
}

function job(name: string, extra: Record<string, unknown> = {}) {
  return { name, provider: 'p', prompt: 'do it', enabled: true, ...extra };
}

function logEntry(overrides: Record<string, unknown> = {}) {
  return {
    id: 'log-1',
    job: 'job-a',
    startedAt: '2026-01-01T00:00:00.000Z',
    completedAt: '2026-01-01T00:00:05.000Z',
    success: true,
    durationSecs: 5,
    output: '/runs/log-1.txt',
    ...overrides,
  };
}

describe('SchedulerService', () => {
  let service: InstanceType<typeof SchedulerService>;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new SchedulerService(mockLogger);
  });

  // ── Lifecycle + injection points ──

  test('constructor starts the builtin provider and registers it', () => {
    expect(builtinMock.start).toHaveBeenCalledTimes(1);
    const providers = service.listProviders();
    expect(providers).toEqual([
      {
        id: 'built-in',
        displayName: 'Built-in',
        capabilities: ['cron'],
        formFields: [{ id: 'cron' }],
      },
    ]);
  });

  test('stop delegates to the builtin provider', async () => {
    await service.stop();
    expect(builtinMock.stop).toHaveBeenCalledTimes(1);
  });

  test('setChatFn wires the chat function into the builtin scheduler', () => {
    const chatFn = vi.fn();
    service.setChatFn(chatFn as any);
    expect(builtinMock.setChatFn).toHaveBeenCalledWith(chatFn);
  });

  test('setNotificationService wires the notification service into the builtin scheduler', () => {
    const ns = { schedule: vi.fn() };
    service.setNotificationService(ns as any);
    expect(builtinMock.setNotificationService).toHaveBeenCalledWith(ns);
  });

  // ── Routed writes ──

  test('addJob defaults to the builtin provider when none is given', async () => {
    const result = await service.addJob({ name: 'j', prompt: 'p' });
    expect(result).toBe('added to builtin');
    expect(builtinMock.addJob).toHaveBeenCalledWith({ name: 'j', prompt: 'p' });
  });

  test('addJob routes to the named provider and throws for unknown providers', async () => {
    const ext = createProvider('ext');
    service.addProvider(ext);
    await service.addJob({ name: 'j', prompt: 'p', provider: 'ext' });
    expect(ext.addJob).toHaveBeenCalled();
    expect(builtinMock.addJob).not.toHaveBeenCalled();

    await expect(
      service.addJob({ name: 'j', prompt: 'p', provider: 'ghost' }),
    ).rejects.toThrow("Scheduler provider 'ghost' not found");
  });

  test('editJob routes to the provider that owns the job', async () => {
    const ext = createProvider('ext', {
      listJobs: vi.fn(async () => [job('owned-by-ext')]),
    });
    service.addProvider(ext);
    await service.editJob('owned-by-ext', { prompt: 'new' });
    expect(ext.editJob).toHaveBeenCalledWith('owned-by-ext', { prompt: 'new' });
    expect(builtinMock.editJob).not.toHaveBeenCalled();
  });

  test('write operations throw when no provider owns the job', async () => {
    await expect(service.editJob('ghost', { prompt: 'x' })).rejects.toThrow(
      "Job 'ghost' not found in any provider",
    );
    await expect(service.removeJob('ghost')).rejects.toThrow(
      "Job 'ghost' not found in any provider",
    );
    await expect(service.enableJob('ghost')).rejects.toThrow(
      "Job 'ghost' not found in any provider",
    );
    await expect(service.disableJob('ghost')).rejects.toThrow(
      "Job 'ghost' not found in any provider",
    );
  });

  test('runJob records success telemetry', async () => {
    builtinMock.listJobs.mockResolvedValue([job('job-a')]);
    const result = await service.runJob('job-a');
    expect(result).toBe('ran');
    expect(schedulerJobRuns.add).toHaveBeenCalledWith(1, {
      job: 'job-a',
      status: 'success',
    });
    expect(schedulerJobDuration.record).toHaveBeenCalledWith(
      expect.any(Number),
      { job: 'job-a' },
    );
  });

  test('runJob records error telemetry and rethrows', async () => {
    builtinMock.listJobs.mockResolvedValue([job('job-a')]);
    builtinMock.runJob.mockRejectedValueOnce(new Error('boom'));
    await expect(service.runJob('job-a')).rejects.toThrow('boom');
    expect(schedulerJobRuns.add).toHaveBeenCalledWith(1, {
      job: 'job-a',
      status: 'error',
    });
    expect(schedulerJobDuration.record).toHaveBeenCalledWith(
      expect.any(Number),
      { job: 'job-a' },
    );
  });

  // ── Aggregated reads ──

  test('listJobs aggregates across providers and tolerates a failing provider', async () => {
    builtinMock.listJobs.mockResolvedValue([job('builtin-job')]);
    service.addProvider(
      createProvider('broken', {
        listJobs: vi.fn(async () => {
          throw new Error('provider down');
        }),
      }),
    );
    service.addProvider(
      createProvider('ext', { listJobs: vi.fn(async () => [job('ext-job')]) }),
    );
    const jobs = await service.listJobs();
    expect(jobs.map((j) => j.name)).toEqual(['builtin-job', 'ext-job']);
  });

  test('getStats aggregates totals and skips unavailable providers', async () => {
    builtinMock.getStats.mockResolvedValue({
      jobs: [
        { name: 'a', total: 4, successes: 3, failures: 1, success_rate: 75 },
      ],
    });
    service.addProvider(
      createProvider('ext', {
        getStats: vi.fn(async () => ({
          jobs: [
            {
              name: 'b',
              total: 4,
              successes: 3,
              failures: 1,
              success_rate: 75,
            },
          ],
        })),
      }),
    );
    service.addProvider(
      createProvider('broken', {
        getStats: vi.fn(async () => {
          throw new Error('down');
        }),
      }),
    );
    const stats = await service.getStats();
    expect(stats.summary).toEqual({
      totalJobs: 2,
      totalRuns: 8,
      successRate: 75,
    });
    expect(Object.keys(stats.providers).sort()).toEqual(['built-in', 'ext']);
  });

  test('getStatus decorates provider status with id/displayName and skips failures', async () => {
    service.addProvider(
      createProvider('broken', {
        getStatus: vi.fn(async () => {
          throw new Error('down');
        }),
      }),
    );
    const status = await service.getStatus();
    expect(status.providers['built-in']).toMatchObject({
      id: 'built-in',
      displayName: 'Built-in',
      running: true,
    });
    expect(status.providers.broken).toBeUndefined();
  });

  // ── Run summaries / output refs ──

  test('listRunSummaries projects logs, applies filters, and sorts by startedAt', async () => {
    const ext = createProvider('ext', {
      listJobs: vi.fn(async () => [job('job-a'), job('job-b')]),
      getJobLogs: vi.fn(async (name: string) =>
        name === 'job-a'
          ? [
              logEntry({ id: 'l2', startedAt: '2026-01-02T00:00:00.000Z' }),
              logEntry({ id: 'l1', startedAt: '2026-01-01T00:00:00.000Z' }),
            ]
          : [logEntry({ id: 'l3', job: 'job-b' })],
      ),
    });
    service.addProvider(ext);

    const all = await service.listRunSummaries({ providerId: 'ext' });
    expect(all.map((r) => r.metadata?.legacyLogId)).toEqual(['l1', 'l3', 'l2']);

    const filtered = await service.listRunSummaries({
      providerId: 'ext',
      sourceId: 'job-b',
    });
    expect(filtered).toHaveLength(1);
    expect(filtered[0].sourceId).toBe('job-b');
    expect(filtered[0].source).toBe('schedule');
  });

  test('readRunSummary returns null for malformed run ids', async () => {
    expect(await service.readRunSummary('not-a-run-id')).toBeNull();
    expect(await service.readRunSummary('orchestration:p:s')).toBeNull();
  });

  test('readRunSummary resolves the matching log entry into a run', async () => {
    const ext = createProvider('ext', {
      getJobLogs: vi.fn(async () => [logEntry({ id: 'log-1', job: 'job-a' })]),
    });
    service.addProvider(ext);
    const runId = createScheduleRunId('ext', 'job-a', 'log-1');
    const run = await service.readRunSummary(runId);
    expect(run).toMatchObject({
      runId,
      providerId: 'ext',
      sourceId: 'job-a',
      status: 'completed',
    });
    expect(
      await service.readRunSummary(
        createScheduleRunId('ext', 'job-a', 'ghost'),
      ),
    ).toBeNull();
  });

  test('readOutputRef rejects non-schedule sources and provider mismatches', async () => {
    await expect(
      service.readOutputRef({
        source: 'orchestration',
        providerId: 'ext',
        runId: 'orchestration:ext:s',
        artifactId: 'a',
        kind: 'output',
      } as any),
    ).rejects.toThrow("Unsupported run output source 'orchestration'");

    await expect(
      service.readOutputRef({
        source: 'schedule',
        providerId: 'other',
        runId: createScheduleRunId('ext', 'job-a', 'log-1'),
        artifactId: 'log-1',
        kind: 'output',
      } as any),
    ).rejects.toThrow('Invalid schedule run output reference');
  });

  test('readOutputRef reads the run output file through the owning provider', async () => {
    const readRunFile = vi.fn(async () => 'captured output');
    const ext = createProvider('ext', {
      getJobLogs: vi.fn(async () => [logEntry({ id: 'log-1', job: 'job-a' })]),
      readRunFile,
    });
    service.addProvider(ext);
    const runId = createScheduleRunId('ext', 'job-a', 'log-1');
    const output = await service.readOutputRef({
      source: 'schedule',
      providerId: 'ext',
      runId,
      artifactId: 'log-1',
      kind: 'output',
    } as any);
    expect(output).toBe('captured output');
    expect(readRunFile).toHaveBeenCalledWith('/runs/log-1.txt');
  });

  test('readOutputRef fails when artifact does not match or provider cannot read files', async () => {
    const ext = createProvider('ext', {
      getJobLogs: vi.fn(async () => [logEntry({ id: 'log-1', job: 'job-a' })]),
    });
    service.addProvider(ext);
    const runId = createScheduleRunId('ext', 'job-a', 'log-1');

    await expect(
      service.readOutputRef({
        source: 'schedule',
        providerId: 'ext',
        runId,
        artifactId: 'different-artifact',
        kind: 'output',
      } as any),
    ).rejects.toThrow('Run output reference not found');

    // Matching artifact, but provider exposes no readRunFile
    await expect(
      service.readOutputRef({
        source: 'schedule',
        providerId: 'ext',
        runId,
        artifactId: 'log-1',
        kind: 'output',
      } as any),
    ).rejects.toThrow("Scheduler provider 'ext' cannot read run output");
  });

  // ── SSE wiring ──

  test('subscribe fans out to provider subscriptions and unsubscribes all', () => {
    const providerUnsub = vi.fn();
    const providerSubscribe = vi.fn(() => providerUnsub);
    service.addProvider(
      createProvider('ext', { subscribe: providerSubscribe }),
    );

    const send = vi.fn();
    const unsub = service.subscribe(send);
    expect(providerSubscribe).toHaveBeenCalledWith(send);

    service.broadcast({ event: 'job.started', job: 'job-a' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(send.mock.calls[0][0])).toEqual({
      event: 'job.started',
      job: 'job-a',
    });

    unsub();
    expect(providerUnsub).toHaveBeenCalledTimes(1);
    service.broadcast({ event: 'job.completed', job: 'job-a' });
    expect(send).toHaveBeenCalledTimes(1);
  });

  test('getJobLogsForProvider routes directly by provider id', async () => {
    const ext = createProvider('ext', {
      getJobLogs: vi.fn(async () => [logEntry()]),
    });
    service.addProvider(ext);
    const logs = await service.getJobLogsForProvider('ext', 'job-a', 7);
    expect(ext.getJobLogs).toHaveBeenCalledWith('job-a', 7);
    expect(logs).toHaveLength(1);
    await expect(
      service.getJobLogsForProvider('ghost', 'job-a'),
    ).rejects.toThrow("Scheduler provider 'ghost' not found");
  });
});
