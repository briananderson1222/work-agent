import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { beforeEach, describe, expect, test, vi } from 'vitest';

// ── Hoisted mocks: child_process, ACP SDK, process kill helper ──

const { spawnMock, execSyncMock, sdkState, forceKillMock } = vi.hoisted(() => ({
  spawnMock: vi.fn(),
  execSyncMock: vi.fn(),
  forceKillMock: vi.fn(async () => {}),
  sdkState: {
    connection: null as any,
    lastClientFactoryAgent: null as unknown,
    lastStream: null as unknown,
  },
}));

vi.mock('node:child_process', () => ({
  spawn: spawnMock,
  execSync: execSyncMock,
}));

vi.mock('@agentclientprotocol/sdk', () => ({
  PROTOCOL_VERSION: 99,
  ndJsonStream: vi.fn(() => ({ tag: 'nd-json-stream' })),
  ClientSideConnection: class {
    constructor(factory: (agent: unknown) => unknown, stream: unknown) {
      sdkState.lastStream = stream;
      sdkState.lastClientFactoryAgent = { tag: 'acp-agent' };
      factory(sdkState.lastClientFactoryAgent);
      // biome-ignore lint/correctness/noConstructorReturn: test stand-in
      return sdkState.connection;
    }
  },
}));

vi.mock('../process-utils.js', () => ({
  forceKillProcess: forceKillMock,
}));

const { ACPProcess } = await import('../acp-process.js');

function createFakeProc() {
  const proc = new EventEmitter() as any;
  proc.stdin = new PassThrough();
  proc.stdout = new PassThrough();
  proc.pid = 4242;
  proc.killed = false;
  proc.exitCode = null;
  return proc;
}

function createConnection() {
  return {
    initialize: vi.fn(async () => ({
      protocolVersion: 99,
      agentInfo: { name: 'kiro-cli', version: '1.2.3' },
    })),
    newSession: vi.fn(async () => ({ sessionId: 'sess-1' })),
    loadSession: vi.fn(async () => {}),
    setSessionMode: vi.fn(async () => {}),
    setSessionConfigOption: vi.fn(async () => ({ ok: true })),
    prompt: vi.fn(async () => {}),
    cancel: vi.fn(async () => {}),
    extMethod: vi.fn(async () => ({ ext: true })),
  };
}

const logger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
};

describe('ACPProcess', () => {
  let proc: any;
  let connection: ReturnType<typeof createConnection>;
  let createClient: ReturnType<typeof vi.fn>;

  function createProcess(overrides: Record<string, unknown> = {}) {
    return new ACPProcess({
      command: 'kiro-cli',
      args: ['acp'],
      cwd: '/tmp/project',
      createClient,
      logger,
      ...overrides,
    } as any);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    proc = createFakeProc();
    connection = createConnection();
    sdkState.connection = connection;
    createClient = vi.fn(() => ({ tag: 'client-callbacks' }));
    spawnMock.mockReturnValue(proc);
    execSyncMock.mockReturnValue('/usr/local/bin/kiro-cli\n');
  });

  // ── Spawn behavior ──

  test('start resolves the binary and spawns with windowsHide and detached', async () => {
    const acp = createProcess();
    await acp.start();

    expect(execSyncMock).toHaveBeenCalledWith(
      'which kiro-cli',
      expect.objectContaining({ windowsHide: true }),
    );
    expect(spawnMock).toHaveBeenCalledWith(
      '/usr/local/bin/kiro-cli',
      ['acp'],
      expect.objectContaining({
        stdio: ['pipe', 'pipe', 'inherit'],
        cwd: '/tmp/project',
        windowsHide: true,
        detached: true,
      }),
    );
    expect(acp.isAlive).toBe(true);
  });

  test('start uses only the first line of multi-line which output', async () => {
    execSyncMock.mockReturnValue('/first/kiro-cli\n/second/kiro-cli\n');
    await createProcess().start();
    expect(spawnMock).toHaveBeenCalledWith(
      '/first/kiro-cli',
      expect.anything(),
      expect.anything(),
    );
  });

  test('start throws when the command is not on PATH and does not spawn', async () => {
    execSyncMock.mockImplementation(() => {
      throw new Error('not found');
    });
    await expect(createProcess().start()).rejects.toThrow(
      'kiro-cli not found on PATH',
    );
    expect(spawnMock).not.toHaveBeenCalled();
  });

  // ── Protocol init ──

  test('start initializes the ACP protocol and exposes initResult', async () => {
    const acp = createProcess();
    const result = await acp.start();

    expect(connection.initialize).toHaveBeenCalledWith({
      protocolVersion: 99,
      clientCapabilities: {
        fs: { readTextFile: true, writeTextFile: true },
        terminal: true,
      },
      clientInfo: { name: 'stallion', version: '1.0.0' },
    });
    expect(result.agentInfo?.name).toBe('kiro-cli');
    expect(acp.initResult).toBe(result);
    // Client callback factory is wired through to the connection
    expect(createClient).toHaveBeenCalledWith(sdkState.lastClientFactoryAgent);
  });

  test('start guards against double-start and use-after-destroy', async () => {
    const acp = createProcess();
    await acp.start();
    await expect(acp.start()).rejects.toThrow('ACPProcess already started');

    const destroyed = createProcess();
    await destroyed.destroy();
    await expect(destroyed.start()).rejects.toThrow(
      'ACPProcess already destroyed',
    );
  });

  // ── Crash handling ──

  test('child exit clears state, emits exit, and invalidates the connection', async () => {
    const acp = createProcess();
    await acp.start();
    await acp.newSession('/tmp/project');
    expect(acp.sessionId).toBe('sess-1');

    const exits: Array<number | null> = [];
    acp.on('exit', (code) => exits.push(code as number));
    proc.emit('exit', 137);

    expect(exits).toEqual([137]);
    expect(acp.isAlive).toBe(false);
    expect(acp.sessionId).toBeNull();
    await expect(acp.newSession('/tmp/project')).rejects.toThrow(
      'ACPProcess not started',
    );
  });

  // ── Session lifecycle ──

  test('newSession requires start and records the session id', async () => {
    const acp = createProcess();
    await expect(acp.newSession('/tmp/project')).rejects.toThrow(
      'ACPProcess not started',
    );

    await acp.start();
    const result = await acp.newSession('/tmp/project', [
      { name: 'mcp' } as any,
    ]);
    expect(connection.newSession).toHaveBeenCalledWith({
      cwd: '/tmp/project',
      mcpServers: [{ name: 'mcp' }],
    });
    expect(result.sessionId).toBe('sess-1');
    expect(acp.sessionId).toBe('sess-1');
  });

  test('loadSession forwards args and adopts the session id', async () => {
    const acp = createProcess();
    await acp.start();
    await acp.loadSession('resumed-sess', '/tmp/project');
    expect(connection.loadSession).toHaveBeenCalledWith({
      sessionId: 'resumed-sess',
      cwd: '/tmp/project',
      mcpServers: [],
    });
    expect(acp.sessionId).toBe('resumed-sess');
  });

  test('setMode and setConfigOption require an active session', async () => {
    const acp = createProcess();
    await acp.start();
    await expect(acp.setMode('plan')).rejects.toThrow('No active session');
    await expect(acp.setConfigOption('model', 'opus')).rejects.toThrow(
      'No active session',
    );

    await acp.newSession('/tmp/project');
    await acp.setMode('plan');
    expect(connection.setSessionMode).toHaveBeenCalledWith({
      sessionId: 'sess-1',
      modeId: 'plan',
    });
    await acp.setConfigOption('model', 'opus');
    expect(connection.setSessionConfigOption).toHaveBeenCalledWith({
      sessionId: 'sess-1',
      configId: 'model',
      value: 'opus',
    });
  });

  test('prompt sends content blocks against the active session', async () => {
    const acp = createProcess();
    await acp.start();
    await expect(
      acp.prompt([{ type: 'text', text: 'hi' } as any]),
    ).rejects.toThrow('No active session');

    await acp.newSession('/tmp/project');
    await acp.prompt([{ type: 'text', text: 'hi' } as any]);
    expect(connection.prompt).toHaveBeenCalledWith({
      sessionId: 'sess-1',
      prompt: [{ type: 'text', text: 'hi' }],
    });
  });

  test('cancel is a no-op without a session and cancels with one', async () => {
    const acp = createProcess();
    await acp.start();
    await acp.cancel();
    expect(connection.cancel).not.toHaveBeenCalled();

    await acp.newSession('/tmp/project');
    await acp.cancel();
    expect(connection.cancel).toHaveBeenCalledWith({ sessionId: 'sess-1' });
  });

  test('extMethod requires start and forwards to the connection', async () => {
    const acp = createProcess();
    await expect(acp.extMethod('x/y', {})).rejects.toThrow(
      'ACPProcess not started',
    );
    await acp.start();
    const result = await acp.extMethod('x/y', { a: 1 });
    expect(connection.extMethod).toHaveBeenCalledWith('x/y', { a: 1 });
    expect(result).toEqual({ ext: true });
  });

  // ── Destroy ──

  test('destroy force-kills the child once and is idempotent', async () => {
    const acp = createProcess();
    await acp.start();
    await acp.newSession('/tmp/project');

    await acp.destroy();
    expect(forceKillMock).toHaveBeenCalledTimes(1);
    expect(forceKillMock).toHaveBeenCalledWith(proc);
    expect(acp.isAlive).toBe(false);
    expect(acp.sessionId).toBeNull();

    await acp.destroy();
    expect(forceKillMock).toHaveBeenCalledTimes(1);
  });

  test('destroy before start does not attempt to kill anything', async () => {
    const acp = createProcess();
    await acp.destroy();
    expect(forceKillMock).not.toHaveBeenCalled();
    expect(acp.isAlive).toBe(false);
  });
});
