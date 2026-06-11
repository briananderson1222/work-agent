import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { WebSocket } from 'ws';
import type { TerminalEvent } from '../../domain/terminal-types.js';
import type { TerminalService } from '../terminal-service.js';
import { TerminalWebSocketServer } from '../terminal-ws-server.js';

function waitForMessage(
  ws: WebSocket,
  predicate: (msg: Record<string, unknown>) => boolean,
  timeoutMs = 2000,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Timed out waiting for message')),
      timeoutMs,
    );
    const onMessage = (raw: Buffer) => {
      const msg = JSON.parse(raw.toString());
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.off('message', onMessage);
        resolve(msg);
      }
    };
    ws.on('message', onMessage);
  });
}

function connect(port: number): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}

describe('TerminalWebSocketServer', () => {
  let server: TerminalWebSocketServer;
  let emitEvent: (event: TerminalEvent) => void;
  let port: number;
  const sockets: WebSocket[] = [];

  beforeEach(async () => {
    const terminalService = {
      subscribe: vi.fn((cb: (event: TerminalEvent) => void) => {
        emitEvent = cb;
        return () => {};
      }),
      open: vi.fn(async (params: Record<string, unknown>) => ({
        sessionId: params.sessionId as string,
        status: 'running' as const,
        pid: 123,
        history: '',
        cols: 80,
        rows: 24,
      })),
      write: vi.fn(),
      resize: vi.fn(),
      close: vi.fn(),
    } as unknown as TerminalService;

    server = new TerminalWebSocketServer(terminalService);
    server.start(0); // random free port
    port = (server as any).wss.address().port;
  });

  afterEach(() => {
    for (const ws of sockets) ws.close();
    sockets.length = 0;
    server.stop();
  });

  async function openSession(ws: WebSocket, sessionId: string): Promise<void> {
    const snapshot = waitForMessage(ws, (m) => m.type === 'snapshot');
    ws.send(JSON.stringify({ type: 'open', sessionId }));
    await snapshot;
  }

  test('only delivers events to clients subscribed to that session', async () => {
    const clientA = await connect(port);
    const clientB = await connect(port);
    sockets.push(clientA, clientB);

    await openSession(clientA, 'session-a');
    await openSession(clientB, 'session-b');

    const receivedA: Record<string, unknown>[] = [];
    const receivedB: Record<string, unknown>[] = [];
    clientA.on('message', (raw) => receivedA.push(JSON.parse(raw.toString())));
    clientB.on('message', (raw) => receivedB.push(JSON.parse(raw.toString())));

    // Attach waiters before emitting — WS messages can arrive in the same tick
    const aGotOwn = waitForMessage(
      clientA,
      (m) => m.type === 'data' && m.sessionId === 'session-a',
    );
    const bGotOwn = waitForMessage(
      clientB,
      (m) => m.type === 'data' && m.sessionId === 'session-b',
    );

    emitEvent({ type: 'data', sessionId: 'session-b', data: 'secret-b' });
    emitEvent({ type: 'data', sessionId: 'session-a', data: 'hello-a' });

    // Client A receives the session A event, client B the session B event
    await Promise.all([aGotOwn, bGotOwn]);
    // Brief settle window so any cross-leaked messages would have arrived.
    await new Promise((r) => setTimeout(r, 100));

    expect(receivedA.filter((m) => m.sessionId === 'session-b')).toHaveLength(
      0,
    );
    expect(receivedB.filter((m) => m.sessionId === 'session-a')).toHaveLength(
      0,
    );
    expect(
      receivedA.filter(
        (m) => m.sessionId === 'session-a' && m.data === 'hello-a',
      ),
    ).toHaveLength(1);
  });

  test('client subscribed to multiple sessions receives events for each', async () => {
    const client = await connect(port);
    sockets.push(client);

    await openSession(client, 'session-1');
    await openSession(client, 'session-2');

    // Attach waiters before emitting — WS messages can arrive in the same tick
    const gotOne = waitForMessage(client, (m) => m.sessionId === 'session-1');
    const gotTwo = waitForMessage(client, (m) => m.sessionId === 'session-2');

    emitEvent({ type: 'data', sessionId: 'session-1', data: 'one' });
    emitEvent({ type: 'data', sessionId: 'session-2', data: 'two' });

    await Promise.all([gotOne, gotTwo]);
  });

  test('client with no open sessions receives no terminal events', async () => {
    const active = await connect(port);
    const idle = await connect(port);
    sockets.push(active, idle);

    await openSession(active, 'session-x');

    const idleMessages: Record<string, unknown>[] = [];
    idle.on('message', (raw) => idleMessages.push(JSON.parse(raw.toString())));

    emitEvent({ type: 'started', sessionId: 'session-x', pid: 42 });
    await waitForMessage(active, (m) => m.type === 'started');

    expect(idleMessages).toHaveLength(0);
  });
});
