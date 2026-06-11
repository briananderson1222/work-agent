import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  bedrockSend: vi.fn(),
  execFile: vi.fn(),
  existsSync: vi.fn(),
  readFileSync: vi.fn(),
  readdirSync: vi.fn(),
  resolveGitInfo: vi.fn(),
  rmSync: vi.fn(),
  spawn: vi.fn(),
  writeFileSync: vi.fn(),
}));

vi.mock('node:child_process', () => ({
  execFile: mocks.execFile,
  spawn: mocks.spawn,
}));

vi.mock('node:fs', () => ({
  existsSync: mocks.existsSync,
  readFileSync: mocks.readFileSync,
  readdirSync: mocks.readdirSync,
  rmSync: mocks.rmSync,
  writeFileSync: mocks.writeFileSync,
}));

vi.mock('@stallion-ai/shared/git', () => ({
  resolveGitInfo: mocks.resolveGitInfo,
}));

vi.mock('../../telemetry/metrics.js', () => ({
  systemOps: { add: vi.fn() },
}));

vi.mock('@aws-sdk/client-bedrock', () => ({
  BedrockClient: class {
    send = mocks.bedrockSend;
  },
  ListFoundationModelsCommand: class {},
}));

const { createSystemUpdateRoutes } = await import('../system-update-routes.js');

const GIT_ROOT = '/repo';
const INSTANCES_DIR = `${GIT_ROOT}/.stallion/instances`;
const LEGACY_PID_FILE = `${GIT_ROOT}/.stallion.pids`;
const DEAD_PID = 2 ** 30;

const mockLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
};

/** Map of `<file> <args joined>` → stdout string or Error to throw. */
function useExecResults(results: Record<string, string | Error>) {
  mocks.execFile.mockImplementation(
    (
      file: string,
      args: string[],
      _opts: unknown,
      cb: (
        err: Error | null,
        value?: { stdout: string; stderr: string },
      ) => void,
    ) => {
      const key = `${file} ${args.join(' ')}`;
      const entry = results[key];
      if (entry === undefined) {
        cb(new Error(`unexpected command: ${key}`));
      } else if (entry instanceof Error) {
        cb(entry);
      } else {
        cb(null, { stdout: entry, stderr: '' });
      }
    },
  );
}

function execCommands(): string[] {
  return mocks.execFile.mock.calls.map(
    (call) => `${call[0]} ${(call[1] as string[]).join(' ')}`,
  );
}

const SUCCESSFUL_UPDATE_RESULTS: Record<string, string> = {
  'git pull --ff-only': '',
  'npm run build:server': '',
  'npm run build:ui': '',
  'git rev-parse HEAD': 'deadbeefcafef00d\n',
};

function createDeps() {
  return {
    getAppConfig: () => ({ region: 'us-east-1', defaultModel: 'model-a' }),
    eventBus: { emit: vi.fn() },
  };
}

function createApp(deps = createDeps()) {
  return {
    app: createSystemUpdateRoutes(deps as never, mockLogger),
    deps,
  };
}

describe('System Update Routes', () => {
  let exitSpy: ReturnType<typeof vi.spyOn>;
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of [
      'STALLION_INSTANCE_STATE_PATH',
      'STALLION_INSTANCE_ID',
      'PORT',
    ]) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    mocks.resolveGitInfo.mockReturnValue({
      gitRoot: GIT_ROOT,
      branch: 'main',
      hash: 'abc1234',
    });
    mocks.existsSync.mockReturnValue(false);
    mocks.readdirSync.mockReturnValue([]);
    mocks.readFileSync.mockImplementation((path: string) => {
      throw new Error(`unexpected readFileSync: ${path}`);
    });
    mocks.spawn.mockReturnValue({ pid: 4242, unref: vi.fn() });
    exitSpy = vi
      .spyOn(process, 'exit')
      .mockImplementation(() => undefined as never);
  });

  afterEach(() => {
    vi.useRealTimers();
    exitSpy.mockRestore();
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  describe('GET /core-update', () => {
    test('reports an available update when behind upstream', async () => {
      useExecResults({
        'git rev-parse --abbrev-ref main@{u}': 'origin/main\n',
        'git fetch --quiet': '',
        'git rev-parse @{u}': 'def56789abcd\n',
        'git rev-list HEAD..@{u} --count': '3\n',
        'git rev-list @{u}..HEAD --count': '0\n',
      });
      const { app } = createApp();

      const body = await (await app.request('/core-update')).json();

      expect(body).toEqual({
        currentHash: 'abc1234',
        remoteHash: 'def5678',
        branch: 'main',
        behind: 3,
        ahead: 0,
        updateAvailable: true,
      });
    });

    test('reports noUpstream when upstream missing and auto-configure fails', async () => {
      useExecResults({
        'git rev-parse --abbrev-ref main@{u}': new Error('no upstream'),
        'git remote get-url origin': new Error('no remote'),
      });
      const { app } = createApp();

      const body = await (await app.request('/core-update')).json();

      expect(body).toEqual({
        currentHash: 'abc1234',
        branch: 'main',
        behind: 0,
        ahead: 0,
        updateAvailable: false,
        noUpstream: true,
      });
    });

    test('surfaces git failures as updateAvailable false with the error', async () => {
      useExecResults({
        'git rev-parse --abbrev-ref main@{u}': 'origin/main\n',
        'git fetch --quiet': new Error('network down'),
      });
      const { app } = createApp();

      const body = await (await app.request('/core-update')).json();

      expect(body.updateAvailable).toBe(false);
      expect(body.error).toContain('network down');
    });
  });

  describe('POST /core-update', () => {
    test('rejects update with 409 when a sibling instance is live', async () => {
      mocks.existsSync.mockImplementation(
        (path: string) => path === INSTANCES_DIR,
      );
      mocks.readdirSync.mockReturnValue(['other.json']);
      mocks.readFileSync.mockReturnValue(
        JSON.stringify({
          instanceId: 'other',
          serverPid: process.pid,
          uiPid: null,
          serverPort: 3300,
          uiPort: 5300,
          baseDir: '/tmp/other-home',
          startedAt: '2026-01-01T00:00:00.000Z',
        }),
      );
      const { app } = createApp();

      const res = await app.request('/core-update', { method: 'POST' });
      const body = await res.json();

      expect(res.status).toBe(409);
      expect(body.success).toBe(false);
      expect(body.error).toContain('other — server 3300, ui 5300');
      // The pipeline must never start: no git pull, no build, no restart.
      expect(mocks.execFile).not.toHaveBeenCalled();
      expect(mocks.spawn).not.toHaveBeenCalled();
    });

    test('cleans up stale instance state files and proceeds with the update', async () => {
      mocks.existsSync.mockImplementation(
        (path: string) => path === INSTANCES_DIR,
      );
      mocks.readdirSync.mockReturnValue(['stale.json']);
      mocks.readFileSync.mockReturnValue(
        JSON.stringify({
          instanceId: 'stale',
          serverPid: DEAD_PID,
          uiPid: null,
          startedAt: '2026-01-01T00:00:00.000Z',
        }),
      );
      useExecResults({ 'git pull --ff-only': new Error('pull failed') });
      const { app } = createApp();

      const res = await app.request('/core-update', { method: 'POST' });

      // Stale record removed, and the guard let the pipeline start (git pull ran).
      expect(mocks.rmSync).toHaveBeenCalledWith(`${INSTANCES_DIR}/stale.json`, {
        force: true,
      });
      expect(res.status).toBe(500);
      expect(execCommands()).toContain('git pull --ff-only');
    });

    test('git pull failure surfaces the error and never restarts', async () => {
      useExecResults({ 'git pull --ff-only': new Error('pull failed') });
      const { app, deps } = createApp();

      const res = await app.request('/core-update', { method: 'POST' });
      const body = await res.json();

      expect(res.status).toBe(500);
      expect(body).toEqual({ success: false, error: 'pull failed' });
      expect(mocks.spawn).not.toHaveBeenCalled();
      expect(exitSpy).not.toHaveBeenCalled();
      expect(deps.eventBus.emit).not.toHaveBeenCalled();
    });

    test('build failure mid-pipeline is reported without a self-restart', async () => {
      useExecResults({
        'git pull --ff-only': '',
        'npm run build:server': new Error('build exploded'),
      });
      const { app, deps } = createApp();

      const res = await app.request('/core-update', { method: 'POST' });
      const body = await res.json();

      expect(res.status).toBe(500);
      expect(body).toEqual({ success: false, error: 'build exploded' });
      expect(execCommands()).not.toContain('npm run build:ui');
      expect(mocks.spawn).not.toHaveBeenCalled();
      expect(exitSpy).not.toHaveBeenCalled();
      expect(deps.eventBus.emit).not.toHaveBeenCalled();
    });

    test('successful pipeline responds, emits core:updated, then spawns detached restart', async () => {
      vi.useFakeTimers();
      useExecResults(SUCCESSFUL_UPDATE_RESULTS);
      const { app, deps } = createApp();

      const res = await app.request('/core-update', { method: 'POST' });
      const body = await res.json();

      expect(body).toEqual({
        success: true,
        hash: 'deadbee',
        message: 'Updated to deadbee. Server restarting…',
        restarting: true,
      });
      expect(deps.eventBus.emit).toHaveBeenCalledWith('core:updated', {
        hash: 'deadbee',
      });
      // Restart is deferred so the HTTP response can flush first.
      expect(mocks.spawn).not.toHaveBeenCalled();

      vi.advanceTimersByTime(500);

      expect(mocks.spawn).toHaveBeenCalledWith(
        'node',
        ['dist-server/index.js'],
        expect.objectContaining({
          cwd: GIT_ROOT,
          stdio: 'ignore',
          detached: true,
          windowsHide: true,
          env: expect.objectContaining({ PORT: '3141' }),
        }),
      );
      expect(mocks.spawn.mock.results[0].value.unref).toHaveBeenCalled();
      expect(exitSpy).toHaveBeenCalledWith(0);
    });

    test('restart rewrites the instance state file for the matching instance only', async () => {
      vi.useFakeTimers();
      process.env.STALLION_INSTANCE_STATE_PATH = '/state/instances.json';
      process.env.STALLION_INSTANCE_ID = 'agent-1';
      mocks.existsSync.mockImplementation(
        (path: string) => path === '/state/instances.json',
      );
      mocks.readFileSync.mockReturnValue(
        JSON.stringify([
          { instanceId: 'agent-1', serverPid: 111, pids: [111, 222] },
          { instanceId: 'other', serverPid: 333 },
        ]),
      );
      useExecResults(SUCCESSFUL_UPDATE_RESULTS);
      const { app } = createApp();

      await app.request('/core-update', { method: 'POST' });
      vi.advanceTimersByTime(500);

      expect(mocks.writeFileSync).toHaveBeenCalledWith(
        '/state/instances.json',
        expect.any(String),
      );
      const written = JSON.parse(mocks.writeFileSync.mock.calls[0][1]);
      expect(written[0]).toEqual(
        expect.objectContaining({
          instanceId: 'agent-1',
          serverPid: 4242,
          pids: [4242, 222],
          updatedAt: expect.any(String),
        }),
      );
      expect(written[1]).toEqual({ instanceId: 'other', serverPid: 333 });
    });

    test('restart falls back to rewriting the legacy pidfile', async () => {
      vi.useFakeTimers();
      mocks.existsSync.mockImplementation(
        (path: string) => path === LEGACY_PID_FILE,
      );
      mocks.readFileSync.mockReturnValue(`${process.pid} 222`);
      useExecResults(SUCCESSFUL_UPDATE_RESULTS);
      const { app } = createApp();

      const res = await app.request('/core-update', { method: 'POST' });

      // The legacy record belongs to this (default) instance, so no 409.
      expect(res.status).toBe(200);
      vi.advanceTimersByTime(500);
      expect(mocks.writeFileSync).toHaveBeenCalledWith(
        LEGACY_PID_FILE,
        '4242 222',
      );
    });
  });

  describe('POST /verify-bedrock', () => {
    test('verifies against the requested region on success', async () => {
      mocks.bedrockSend.mockResolvedValue({});
      const { app } = createApp();

      const res = await app.request('/verify-bedrock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ region: 'eu-west-1' }),
      });

      expect(await res.json()).toEqual({ verified: true, region: 'eu-west-1' });
    });

    test('returns verified false with the error message on failure', async () => {
      mocks.bedrockSend.mockRejectedValue(new Error('no creds'));
      const { app } = createApp();

      const res = await app.request('/verify-bedrock', { method: 'POST' });

      expect(await res.json()).toEqual({ verified: false, error: 'no creds' });
      expect(mockLogger.warn).toHaveBeenCalledWith(
        'Bedrock verification failed',
        { error: 'no creds' },
      );
    });
  });

  test('POST /build-updated notifies via the event bus', async () => {
    const { app, deps } = createApp();

    const res = await app.request('/build-updated', { method: 'POST' });

    expect(await res.json()).toEqual({ notified: true });
    expect(deps.eventBus.emit).toHaveBeenCalledWith('build:updated', {
      timestamp: expect.any(String),
    });
  });
});
