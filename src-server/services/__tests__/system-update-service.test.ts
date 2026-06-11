import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ExecOptions } from '../git-client.js';

const gitInfo = vi.hoisted(() => ({
  gitRoot: '/unset',
  branch: 'main',
  hash: 'abc1234',
}));

vi.mock('@stallion-ai/shared/git', () => ({
  resolveGitInfo: vi.fn(() => ({ ...gitInfo })),
}));

const { SystemUpdateService } = await import('../system-update-service.js');

const cleanupDirs: string[] = [];

afterEach(async () => {
  vi.clearAllMocks();
  await Promise.all(
    cleanupDirs
      .splice(0, cleanupDirs.length)
      .map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

function tempGitRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'stallion-core-update-'));
  cleanupDirs.push(root);
  gitInfo.gitRoot = root;
  return root;
}

function logger() {
  return { info: vi.fn(), warn: vi.fn() };
}

/** Fake GitClient keyed on the joined argument list. */
function fakeGit(results: Record<string, string | Error>) {
  const calls: Array<{ args: string[]; options?: ExecOptions }> = [];
  return {
    calls,
    run: vi.fn(async (args: string[], options?: ExecOptions) => {
      calls.push({ args, options });
      const entry = results[args.join(' ')];
      if (entry === undefined) {
        throw new Error(`unexpected git command: ${args.join(' ')}`);
      }
      if (entry instanceof Error) throw entry;
      return entry;
    }),
  };
}

function fakeExec(results: Record<string, string | Error>) {
  return vi.fn(async (file: string, args: string[]) => {
    const entry = results[`${file} ${args.join(' ')}`];
    if (entry === undefined) {
      throw new Error(`unexpected command: ${file} ${args.join(' ')}`);
    }
    if (entry instanceof Error) throw entry;
    return { stdout: entry, stderr: '' };
  });
}

describe('SystemUpdateService.checkForUpdate', () => {
  test('computes ahead/behind against the upstream branch', async () => {
    tempGitRoot();
    const git = fakeGit({
      'rev-parse --abbrev-ref main@{u}': 'origin/main\n',
      'fetch --quiet': '',
      'rev-parse @{u}': 'def56789abcd\n',
      'rev-list HEAD..@{u} --count': '3\n',
      'rev-list @{u}..HEAD --count': '1\n',
    });
    const service = new SystemUpdateService({ logger: logger(), git });

    expect(await service.checkForUpdate()).toEqual({
      currentHash: 'abc1234',
      remoteHash: 'def5678',
      branch: 'main',
      behind: 3,
      ahead: 1,
      updateAvailable: true,
    });
  });

  test('reports noUpstream when upstream is missing and auto-configure fails', async () => {
    tempGitRoot();
    const git = fakeGit({
      'rev-parse --abbrev-ref main@{u}': new Error('no upstream'),
      'remote get-url origin': new Error('no remote'),
    });
    const service = new SystemUpdateService({ logger: logger(), git });

    expect(await service.checkForUpdate()).toEqual({
      currentHash: 'abc1234',
      branch: 'main',
      behind: 0,
      ahead: 0,
      updateAvailable: false,
      noUpstream: true,
    });
  });

  test('auto-configures the upstream when origin exists', async () => {
    tempGitRoot();
    const git = fakeGit({
      'rev-parse --abbrev-ref main@{u}': new Error('no upstream'),
      'remote get-url origin': 'https://example.com/repo.git\n',
      'fetch origin main --quiet': '',
      'branch --set-upstream-to=origin/main main': '',
      'fetch --quiet': '',
      'rev-parse @{u}': 'def56789abcd\n',
      'rev-list HEAD..@{u} --count': '0\n',
      'rev-list @{u}..HEAD --count': '0\n',
    });
    const service = new SystemUpdateService({ logger: logger(), git });

    const status = await service.checkForUpdate();

    expect(status).toMatchObject({ updateAvailable: false, behind: 0 });
    expect(git.calls.map((call) => call.args.join(' '))).toContain(
      'branch --set-upstream-to=origin/main main',
    );
  });
});

describe('SystemUpdateService.applyUpdate', () => {
  const SUCCESS_GIT = {
    'pull --ff-only': '',
    'rev-parse HEAD': 'deadbeefcafef00d\n',
  };
  const SUCCESS_EXEC = {
    'npm run build:server': '',
    'npm run build:ui': '',
  };

  test('returns a conflict and runs nothing when a sibling instance is live', async () => {
    const root = tempGitRoot();
    const instancesDir = join(root, '.stallion', 'instances');
    mkdirSync(instancesDir, { recursive: true });
    writeFileSync(
      join(instancesDir, 'other.json'),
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
    const git = fakeGit({});
    const exec = fakeExec({});
    const spawnProcess = vi.fn();
    const service = new SystemUpdateService({
      logger: logger(),
      git,
      exec,
      spawnProcess,
      env: { STALLION_INSTANCE_ID: 'me' },
    });

    const result = await service.applyUpdate();

    expect(result.status).toBe('conflict');
    if (result.status === 'conflict') {
      expect(result.error).toContain('other — server 3300, ui 5300');
    }
    expect(git.run).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();
    expect(spawnProcess).not.toHaveBeenCalled();
  });

  test('build failure propagates and never schedules a restart', async () => {
    tempGitRoot();
    const git = fakeGit(SUCCESS_GIT);
    const exec = fakeExec({
      'npm run build:server': new Error('build exploded'),
    });
    const scheduleRestart = vi.fn();
    const eventBus = { emit: vi.fn() };
    const service = new SystemUpdateService({
      logger: logger(),
      eventBus,
      git,
      exec,
      scheduleRestart,
      env: {},
    });

    await expect(service.applyUpdate()).rejects.toThrow('build exploded');
    expect(scheduleRestart).not.toHaveBeenCalled();
    expect(eventBus.emit).not.toHaveBeenCalled();
  });

  test('successful pipeline emits core:updated and restarts exactly once', async () => {
    const root = tempGitRoot();
    const git = fakeGit(SUCCESS_GIT);
    const exec = fakeExec(SUCCESS_EXEC);
    const eventBus = { emit: vi.fn() };
    const exitProcess = vi.fn();
    const unref = vi.fn();
    const spawnProcess = vi.fn().mockReturnValue({ pid: 4242, unref });
    const restartCallbacks: Array<() => void> = [];
    const scheduleRestart = vi.fn((callback: () => void, delayMs: number) => {
      expect(delayMs).toBe(500);
      restartCallbacks.push(callback);
    });
    const service = new SystemUpdateService({
      logger: logger(),
      eventBus,
      git,
      exec,
      spawnProcess,
      exitProcess,
      scheduleRestart,
      env: {},
    });

    const result = await service.applyUpdate();

    expect(result).toEqual({ status: 'updated', hash: 'deadbee' });
    expect(eventBus.emit).toHaveBeenCalledWith('core:updated', {
      hash: 'deadbee',
    });
    // The restart is deferred so the HTTP response can flush first.
    expect(spawnProcess).not.toHaveBeenCalled();
    expect(restartCallbacks).toHaveLength(1);

    restartCallbacks[0]();

    expect(spawnProcess).toHaveBeenCalledTimes(1);
    expect(spawnProcess).toHaveBeenCalledWith(
      'node',
      ['dist-server/index.js'],
      expect.objectContaining({
        cwd: root,
        stdio: 'ignore',
        detached: true,
        windowsHide: true,
        env: expect.objectContaining({ PORT: '3141' }),
      }),
    );
    expect(unref).toHaveBeenCalled();
    expect(exitProcess).toHaveBeenCalledTimes(1);
    expect(exitProcess).toHaveBeenCalledWith(0);
  });
});
