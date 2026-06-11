/**
 * Core self-update service — update detection (ahead/behind upstream),
 * sibling-instance conflict detection, the pull + build pipeline, and the
 * detached self-restart. Extracted from routes/system-update-routes.ts with
 * injectable seams (git, exec, spawn, exit, timer) so the highest-stakes
 * path in the codebase is unit-testable without touching the working tree
 * or exiting the process.
 */

import { type SpawnOptions, spawn as spawnCb } from 'node:child_process';
import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveGitInfo } from '@stallion-ai/shared/git';
import { errorMessage } from '../utils/error-message.js';
import {
  defaultExec,
  defaultGitClient,
  type ExecFn,
  type GitClient,
} from './git-client.js';

const DEFAULT_INSTANCE_ID = 'default';

interface UpdateLogger {
  info: (message: string, meta?: Record<string, unknown>) => void;
  warn: (message: string, meta?: Record<string, unknown>) => void;
}

type SpawnFn = (
  command: string,
  args: string[],
  options: SpawnOptions,
) => { pid?: number; unref: () => void };

export interface SystemUpdateServiceDeps {
  logger: UpdateLogger;
  eventBus?: { emit: (event: string, data?: Record<string, unknown>) => void };
  git?: GitClient;
  exec?: ExecFn;
  /** Spawn seam for the detached replacement server. */
  spawnProcess?: SpawnFn;
  /** Exit seam; defaults to `process.exit`. */
  exitProcess?: (code: number) => void;
  /** Timer seam for deferring the restart so the response can flush. */
  scheduleRestart?: (callback: () => void, delayMs: number) => void;
  /** Directory used to resolve the git root; defaults to this module. */
  moduleDir?: string;
  env?: NodeJS.ProcessEnv;
}

export type CoreUpdateStatus =
  | {
      currentHash: string;
      branch: string;
      behind: 0;
      ahead: 0;
      updateAvailable: false;
      noUpstream: true;
    }
  | {
      currentHash: string;
      remoteHash: string;
      branch: string;
      behind: number;
      ahead: number;
      updateAvailable: boolean;
    };

export type CoreUpdateApplyResult =
  | { status: 'conflict'; error: string }
  | { status: 'updated'; hash: string };

interface InstanceStateRecord {
  baseDir: string;
  instanceId: string;
  serverPid: number | null;
  serverPort: number;
  startedAt: string;
  statePath: string;
  uiPid: number | null;
  uiPort: number;
}

function isRecord(
  value: unknown,
): value is Record<string, string | number | boolean | null | unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parsePidList(raw: string): Array<number | null> {
  return raw
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((value) => {
      const parsed = Number.parseInt(value, 10);
      return Number.isFinite(parsed) ? parsed : null;
    });
}

function isProcessAlive(pid: number | null | undefined): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function isInstanceRunning(record: InstanceStateRecord): boolean {
  return isProcessAlive(record.serverPid) || isProcessAlive(record.uiPid);
}

function readInstanceStateFile(path: string): InstanceStateRecord | null {
  try {
    const parsed = JSON.parse(
      readFileSync(path, 'utf-8'),
    ) as Partial<InstanceStateRecord>;
    if (typeof parsed.instanceId !== 'string' || !parsed.instanceId) {
      return null;
    }

    return {
      instanceId: parsed.instanceId,
      serverPid: parsed.serverPid ?? null,
      uiPid: parsed.uiPid ?? null,
      serverPort: parsed.serverPort ?? 3141,
      uiPort: parsed.uiPort ?? 3000,
      baseDir:
        typeof parsed.baseDir === 'string' && parsed.baseDir
          ? parsed.baseDir
          : '',
      startedAt:
        typeof parsed.startedAt === 'string' && parsed.startedAt
          ? parsed.startedAt
          : new Date(0).toISOString(),
      statePath: path,
    };
  } catch {
    return null;
  }
}

function readLegacyInstanceState(gitRoot: string): InstanceStateRecord | null {
  const pidFile = join(gitRoot, '.stallion.pids');
  if (!existsSync(pidFile)) return null;

  const [serverPid, uiPid] = parsePidList(readFileSync(pidFile, 'utf-8'));
  const record: InstanceStateRecord = {
    instanceId: DEFAULT_INSTANCE_ID,
    serverPid,
    uiPid,
    serverPort: 3141,
    uiPort: 3000,
    baseDir: '',
    startedAt: new Date(0).toISOString(),
    statePath: pidFile,
  };

  if (!isInstanceRunning(record)) {
    rmSync(pidFile, { force: true });
    return null;
  }

  return record;
}

function listRunningInstances(gitRoot: string): InstanceStateRecord[] {
  const records: InstanceStateRecord[] = [];
  const instanceStateDir = join(gitRoot, '.stallion', 'instances');

  if (existsSync(instanceStateDir)) {
    for (const entry of readdirSync(instanceStateDir)) {
      if (!entry.endsWith('.json')) continue;
      const statePath = join(instanceStateDir, entry);
      const record = readInstanceStateFile(statePath);
      if (!record || !isInstanceRunning(record)) {
        rmSync(statePath, { force: true });
        continue;
      }
      records.push(record);
    }
  }

  const hasDefaultRecord = records.some(
    (record) => record.instanceId === DEFAULT_INSTANCE_ID,
  );
  const legacyRecord = readLegacyInstanceState(gitRoot);
  if (legacyRecord && !hasDefaultRecord) {
    records.push(legacyRecord);
  } else if (legacyRecord && hasDefaultRecord) {
    rmSync(legacyRecord.statePath, { force: true });
  }

  return records.sort((left, right) =>
    left.startedAt.localeCompare(right.startedAt),
  );
}

function describeInstance(record: InstanceStateRecord): string {
  const home = record.baseDir || '(unknown home)';
  return `${record.instanceId} — server ${record.serverPort}, ui ${record.uiPort}, home ${home}`;
}

function getSelfUpdateConflictError(
  gitRoot: string,
  currentInstanceId: string,
): string | null {
  const siblings = listRunningInstances(gitRoot).filter(
    (record) => record.instanceId !== currentInstanceId,
  );
  if (siblings.length === 0) return null;

  return [
    'Core update is blocked because this checkout shares build artifacts with other live Stallion instances.',
    'Stop the sibling instance(s) first or rerun the update from a different checkout.',
    ...siblings.map((record) => `  - ${describeInstance(record)}`),
  ].join('\n');
}

function updateInstanceRecord(
  record: Record<string, string | number | boolean | null | unknown>,
  serverPid: number,
) {
  const nextRecord = { ...record };

  nextRecord.serverPid = serverPid;
  if ('pid' in nextRecord) {
    nextRecord.pid = serverPid;
  }
  if (Array.isArray(nextRecord.pids)) {
    const nextPids = [...nextRecord.pids];
    nextPids[0] = serverPid;
    nextRecord.pids = nextPids;
  }
  if (isRecord(nextRecord.server)) {
    nextRecord.server = {
      ...nextRecord.server,
      pid: serverPid,
    };
  }
  nextRecord.updatedAt = new Date().toISOString();

  return nextRecord;
}

function updateInstanceStatePayload(
  payload: unknown,
  instanceId: string | undefined,
  serverPid: number,
): unknown {
  if (Array.isArray(payload)) {
    if (!instanceId) return payload;
    return payload.map((entry) => {
      if (
        isRecord(entry) &&
        typeof entry.instanceId === 'string' &&
        entry.instanceId === instanceId
      ) {
        return updateInstanceRecord(entry, serverPid);
      }
      return entry;
    });
  }

  if (!isRecord(payload)) {
    return payload;
  }

  if (instanceId && Array.isArray(payload.instances)) {
    return {
      ...payload,
      instances: payload.instances.map((entry) => {
        if (
          isRecord(entry) &&
          typeof entry.instanceId === 'string' &&
          entry.instanceId === instanceId
        ) {
          return updateInstanceRecord(entry, serverPid);
        }
        return entry;
      }),
    };
  }

  if (
    instanceId &&
    isRecord(payload.instances) &&
    isRecord(payload.instances[instanceId])
  ) {
    return {
      ...payload,
      instances: {
        ...payload.instances,
        [instanceId]: updateInstanceRecord(
          payload.instances[instanceId] as Record<
            string,
            string | number | boolean | null | unknown
          >,
          serverPid,
        ),
      },
    };
  }

  if (
    instanceId &&
    typeof payload.instanceId === 'string' &&
    payload.instanceId !== instanceId
  ) {
    return payload;
  }

  return updateInstanceRecord(payload, serverPid);
}

function updateRestartState(
  logger: UpdateLogger,
  gitRoot: string,
  serverPid: number,
  env: NodeJS.ProcessEnv,
): void {
  const instanceStatePath = env.STALLION_INSTANCE_STATE_PATH;
  const instanceId = env.STALLION_INSTANCE_ID;

  if (instanceStatePath && existsSync(instanceStatePath)) {
    try {
      const rawState = readFileSync(instanceStatePath, 'utf-8').trim();
      if (rawState) {
        const nextState = updateInstanceStatePayload(
          JSON.parse(rawState) as unknown,
          instanceId,
          serverPid,
        );
        writeFileSync(
          instanceStatePath,
          `${JSON.stringify(nextState, null, 2)}\n`,
        );
        return;
      }
    } catch (error) {
      logger.warn(
        'Core restart: failed to rewrite instance state, falling back to legacy pidfile',
        {
          error: errorMessage(error),
          instanceId,
          instanceStatePath,
        },
      );
    }
  }

  const pidFile = join(gitRoot, '.stallion.pids');
  if (existsSync(pidFile)) {
    const pids = readFileSync(pidFile, 'utf-8').trim().split(' ');
    const uiPid = pids[1] || '';
    writeFileSync(pidFile, `${serverPid} ${uiPid}`);
  }
}

export class SystemUpdateService {
  private readonly logger: UpdateLogger;
  private readonly eventBus?: SystemUpdateServiceDeps['eventBus'];
  private readonly git: GitClient;
  private readonly exec: ExecFn;
  private readonly spawnProcess: SpawnFn;
  private readonly exitProcess: (code: number) => void;
  private readonly scheduleRestart: (
    callback: () => void,
    delayMs: number,
  ) => void;
  private readonly moduleDir: string;
  private readonly env: NodeJS.ProcessEnv;

  constructor(deps: SystemUpdateServiceDeps) {
    this.logger = deps.logger;
    this.eventBus = deps.eventBus;
    this.git = deps.git ?? defaultGitClient;
    this.exec = deps.exec ?? defaultExec;
    this.spawnProcess = deps.spawnProcess ?? spawnCb;
    this.exitProcess = deps.exitProcess ?? ((code) => process.exit(code));
    this.scheduleRestart =
      deps.scheduleRestart ??
      ((callback, delayMs) => setTimeout(callback, delayMs));
    this.moduleDir = deps.moduleDir ?? dirname(fileURLToPath(import.meta.url));
    this.env = deps.env ?? process.env;
  }

  /** Ahead/behind detection against the upstream branch. Throws on git failure. */
  async checkForUpdate(): Promise<CoreUpdateStatus> {
    const {
      gitRoot,
      branch,
      hash: currentHash,
    } = resolveGitInfo(this.moduleDir);

    let hasUpstream = false;
    try {
      await this.git.run(['rev-parse', '--abbrev-ref', `${branch}@{u}`], {
        cwd: gitRoot,
      });
      hasUpstream = true;
    } catch (e) {
      console.debug('Failed to check upstream branch:', e);
      try {
        await this.git.run(['remote', 'get-url', 'origin'], { cwd: gitRoot });
        await this.git.run(['fetch', 'origin', branch, '--quiet'], {
          cwd: gitRoot,
          timeout: 15000,
        });
        await this.git.run(
          ['branch', `--set-upstream-to=origin/${branch}`, branch],
          { cwd: gitRoot },
        );
        hasUpstream = true;
      } catch (autoConfigureError) {
        console.debug('Failed to auto-configure upstream:', autoConfigureError);
      }
    }

    if (!hasUpstream) {
      return {
        currentHash,
        branch,
        behind: 0,
        ahead: 0,
        updateAvailable: false,
        noUpstream: true,
      };
    }

    await this.git.run(['fetch', '--quiet'], {
      cwd: gitRoot,
      timeout: 15000,
    });

    const remoteHash = (
      await this.git.run(['rev-parse', '@{u}'], { cwd: gitRoot })
    )
      .trim()
      .substring(0, 7);

    const behind = parseInt(
      (
        await this.git.run(['rev-list', 'HEAD..@{u}', '--count'], {
          cwd: gitRoot,
        })
      ).trim(),
      10,
    );
    const ahead = parseInt(
      (
        await this.git.run(['rev-list', '@{u}..HEAD', '--count'], {
          cwd: gitRoot,
        })
      ).trim(),
      10,
    );

    return {
      currentHash,
      remoteHash,
      branch,
      behind,
      ahead,
      updateAvailable: behind > 0,
    };
  }

  /**
   * Pull + build + deferred self-restart. Returns a conflict result when a
   * sibling instance shares this checkout; throws when the pipeline fails.
   * On success the restart is scheduled (500ms) so the caller can respond
   * before the process exits.
   */
  async applyUpdate(): Promise<CoreUpdateApplyResult> {
    const { gitRoot } = resolveGitInfo(this.moduleDir);
    const currentInstanceId =
      this.env.STALLION_INSTANCE_ID || DEFAULT_INSTANCE_ID;
    const conflictError = getSelfUpdateConflictError(
      gitRoot,
      currentInstanceId,
    );

    if (conflictError) {
      return { status: 'conflict', error: conflictError };
    }

    await this.git.run(['pull', '--ff-only'], {
      cwd: gitRoot,
      timeout: 30000,
    });
    await this.exec('npm', ['run', 'build:server'], {
      cwd: gitRoot,
      timeout: 120000,
    });
    await this.exec('npm', ['run', 'build:ui'], {
      cwd: gitRoot,
      timeout: 120000,
    });

    const newHash = (
      await this.git.run(['rev-parse', 'HEAD'], { cwd: gitRoot })
    )
      .trim()
      .substring(0, 7);

    this.eventBus?.emit('core:updated', { hash: newHash });

    const port = this.env.PORT || '3141';
    this.scheduleRestart(() => {
      this.restart(gitRoot, newHash, port);
    }, 500);

    return { status: 'updated', hash: newHash };
  }

  /** Spawn the detached replacement server, rewrite instance state, exit. */
  private restart(gitRoot: string, newHash: string, port: string): void {
    const serverEnv: Record<string, string> = {
      ...(this.env as Record<string, string>),
      PORT: port,
    };
    const spawn = this.spawnProcess;
    const child = spawn('node', ['dist-server/index.js'], {
      cwd: gitRoot,
      stdio: 'ignore',
      detached: true,
      env: serverEnv,
      windowsHide: true,
    });
    child.unref();

    if (child.pid) {
      updateRestartState(this.logger, gitRoot, child.pid, this.env);
    }

    this.logger.info('Core restart: new server spawned', {
      pid: child.pid,
      hash: newHash,
    });
    this.exitProcess(0);
  }
}
