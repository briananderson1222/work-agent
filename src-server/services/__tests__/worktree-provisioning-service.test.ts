import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  worktreeCleanupTotal,
  worktreeConflictPreventedTotal,
  worktreeProvisionTotal,
} from '../../telemetry/metrics.js';
import {
  buildWorktreeBranchName,
  type GitCommandRunner,
  shouldUseWorktreeIsolation,
  validateWorktreePolicy,
  WorktreeProvisioningService,
} from '../worktree-provisioning-service.js';

vi.mock('../../telemetry/metrics.js', () => ({
  worktreeCleanupTotal: { add: vi.fn() },
  worktreeConflictPreventedTotal: { add: vi.fn() },
  worktreeProvisionDuration: { record: vi.fn() },
  worktreeProvisionTotal: { add: vi.fn() },
}));

const tmpRoots: string[] = [];

function git(cwd: string, args: string[]) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: 'pipe',
    windowsHide: true,
  });
}

function createRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'stallion-worktree-test-'));
  tmpRoots.push(dir);
  git(dir, ['init']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  git(dir, ['config', 'user.name', 'Stallion Test']);
  writeFileSync(join(dir, 'README.md'), '# test\n');
  git(dir, ['add', 'README.md']);
  git(dir, ['commit', '-m', 'initial']);
  return dir;
}

afterEach(() => {
  for (const dir of tmpRoots.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
  vi.clearAllMocks();
});

describe('worktree isolation helpers', () => {
  test('detects worktree isolation mode', () => {
    expect(shouldUseWorktreeIsolation({ mode: 'worktree' })).toBe(true);
    expect(shouldUseWorktreeIsolation({ mode: 'shared' })).toBe(false);
    expect(shouldUseWorktreeIsolation(undefined)).toBe(false);
  });

  test('normalizes branch policy and rejects unsafe refs', () => {
    expect(validateWorktreePolicy({ branchPrefix: ' agent/session ' })).toEqual(
      expect.objectContaining({
        branchPrefix: 'agent/session',
        baseRef: 'HEAD',
        cleanupPolicy: 'cleanup',
        preserveOnFailure: true,
      }),
    );

    expect(() => validateWorktreePolicy({ branchPrefix: '../bad' })).toThrow(
      /Invalid worktree branchPrefix/,
    );
  });

  test('builds stable branch names from session ids', () => {
    expect(
      buildWorktreeBranchName({
        branchPrefix: 'stallion/session',
        threadId: 'thread:abc 123',
      }),
    ).toBe('stallion/session/thread-abc-123');
  });
});

describe('WorktreeProvisioningService', () => {
  test('uses an injectable git command runner for provision commands', async () => {
    const repoPath = mkdtempSync(join(tmpdir(), 'stallion-worktree-runner-'));
    tmpRoots.push(repoPath);
    const worktreeBaseDir = join(
      repoPath,
      '..',
      `${basename(repoPath)}-runner`,
    );
    const calls: Array<{ args: string[]; allowCodes?: number[] }> = [];
    const runner: GitCommandRunner = {
      async run(args, options) {
        calls.push({ args, allowCodes: options?.allowCodes });
        if (args.includes('--show-toplevel')) {
          return { stdout: `${repoPath}\n`, stderr: '', code: 0 };
        }
        if (args.includes('status')) {
          return { stdout: '', stderr: '', code: 0 };
        }
        if (args.includes('--verify')) {
          return { stdout: '', stderr: '', code: 1 };
        }
        if (args.includes('add')) {
          return { stdout: '', stderr: '', code: 0 };
        }
        throw new Error(`unexpected git call: ${args.join(' ')}`);
      },
    };
    const service = new WorktreeProvisioningService(runner);

    const metadata = await service.provision({
      repoPath,
      threadId: 'session runner',
      providerKind: 'codex',
      isolation: {
        mode: 'worktree',
        policy: { worktreeBaseDir },
      },
    });

    expect(metadata?.path).toBe(join(worktreeBaseDir, 'session-runner'));
    expect(calls.map((call) => call.args.join(' '))).toEqual([
      `-C ${repoPath} rev-parse --show-toplevel`,
      `-C ${repoPath} status --porcelain`,
      `-C ${repoPath} rev-parse --verify --quiet refs/heads/stallion/session/session-runner`,
      `-C ${repoPath} worktree add -b stallion/session/session-runner ${join(
        worktreeBaseDir,
        'session-runner',
      )} HEAD`,
    ]);
    expect(calls[2]?.allowCodes).toEqual([0, 1]);
  });

  test('provisions and cleans up an isolated worktree', async () => {
    const repoPath = createRepo();
    const repoRealPath = realpathSync(repoPath);
    const worktreeBaseDir = join(
      repoPath,
      '..',
      `${basename(repoPath)}-isolated`,
    );
    const service = new WorktreeProvisioningService();

    const metadata = await service.provision({
      repoPath,
      threadId: 'session-1',
      providerKind: 'codex',
      isolation: {
        mode: 'worktree',
        policy: {
          branchPrefix: 'stallion/session',
          worktreeBaseDir,
        },
      },
    });

    expect(metadata).toEqual(
      expect.objectContaining({
        mode: 'worktree',
        repoPath: repoRealPath,
        branch: 'stallion/session/session-1',
        cleanupPolicy: 'cleanup',
      }),
    );
    expect(metadata?.path && existsSync(metadata.path)).toBe(true);
    expect(worktreeProvisionTotal.add).toHaveBeenCalledWith(1, {
      outcome: 'success',
      provider_kind: 'codex',
      reason: 'created',
    });

    await expect(
      service.cleanup({
        metadata: metadata!,
        terminalState: 'completed',
      }),
    ).resolves.toBe('removed');
    const branchList = git(repoPath, [
      'branch',
      '--list',
      'stallion/session/session-1',
    ]);
    expect(existsSync(metadata!.path)).toBe(false);
    expect(branchList.trim()).toBe('');
    expect(worktreeCleanupTotal.add).toHaveBeenCalledWith(1, {
      outcome: 'success',
      policy: 'cleanup',
      terminal_state: 'completed',
    });
  });

  test('preserves failed worktrees when policy requires it', async () => {
    const repoPath = createRepo();
    const service = new WorktreeProvisioningService();
    const metadata = await service.provision({
      repoPath,
      threadId: 'session-2',
      providerKind: 'claude',
      isolation: {
        mode: 'worktree',
        policy: { preserveOnFailure: true },
      },
    });

    await expect(
      service.finalize({
        metadata: metadata!,
        terminalState: 'failed',
      }),
    ).resolves.toBe('preserved');
    expect(existsSync(metadata!.path)).toBe(true);
    expect(worktreeCleanupTotal.add).toHaveBeenCalledWith(1, {
      outcome: 'preserved',
      policy: 'preserve',
      terminal_state: 'failed',
    });
  });

  test('blocks provisioning from dirty repositories', async () => {
    const repoPath = createRepo();
    writeFileSync(join(repoPath, 'README.md'), '# dirty\n');
    const service = new WorktreeProvisioningService();

    await expect(
      service.provision({
        repoPath,
        threadId: 'dirty-session',
        providerKind: 'codex',
        isolation: { mode: 'worktree' },
      }),
    ).rejects.toThrow(/dirty repository/);
    expect(worktreeConflictPreventedTotal.add).toHaveBeenCalledWith(1, {
      detection_source: 'dirty_repo',
    });
    expect(worktreeProvisionTotal.add).toHaveBeenCalledWith(1, {
      outcome: 'failure',
      provider_kind: 'codex',
      reason: 'dirty_repo',
    });
  });

  test('blocks provisioning when worktree policy targets the repository root', async () => {
    const repoPath = createRepo();
    const service = new WorktreeProvisioningService();

    await expect(
      service.provision({
        repoPath,
        threadId: 'root-path-session',
        providerKind: 'codex',
        isolation: {
          mode: 'worktree',
          policy: { worktreeBaseDir: repoPath },
        },
      }),
    ).rejects.toThrow(/repository root/);
  });

  test('blocks provisioning inside the shared repository checkout', async () => {
    const repoPath = createRepo();
    const service = new WorktreeProvisioningService();

    await expect(
      service.provision({
        repoPath,
        threadId: 'inside-repo-session',
        providerKind: 'codex',
        isolation: {
          mode: 'worktree',
          policy: { worktreeBaseDir: join(repoPath, '.worktrees') },
        },
      }),
    ).rejects.toThrow(/inside repository root/);
  });

  test('blocks provisioning when the branch already exists', async () => {
    const repoPath = createRepo();
    git(repoPath, ['branch', 'stallion/session/existing-session']);
    const service = new WorktreeProvisioningService();

    await expect(
      service.provision({
        repoPath,
        threadId: 'existing-session',
        providerKind: 'claude',
        isolation: { mode: 'worktree' },
      }),
    ).rejects.toThrow(/branch already exists/);
    expect(worktreeConflictPreventedTotal.add).toHaveBeenCalledWith(1, {
      detection_source: 'branch_exists',
    });
  });

  test('surfaces cleanup failures with cleanup telemetry', async () => {
    const repoPath = createRepo();
    const service = new WorktreeProvisioningService();

    await expect(
      service.cleanup({
        metadata: {
          mode: 'worktree',
          repoPath: realpathSync(repoPath),
          path: join(repoPath, '..', 'missing-worktree'),
          branch: 'stallion/session/missing-worktree',
          baseRef: 'HEAD',
          cleanupPolicy: 'cleanup',
          preserveOnFailure: false,
          createdAt: '2026-05-03T00:00:00.000Z',
        },
        terminalState: 'completed',
      }),
    ).rejects.toThrow(/worktree remove/);
    expect(worktreeCleanupTotal.add).toHaveBeenCalledWith(1, {
      outcome: 'failure',
      policy: 'cleanup',
      terminal_state: 'completed',
    });
  });
});
