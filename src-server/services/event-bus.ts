/**
 * EventBus — typed pub/sub for server-side state changes.
 * Any service can emit; the SSE endpoint subscribes and pushes to clients.
 *
 * ── Which bus carries which signal ─────────────────────────────────────────
 * Three event mechanisms coexist on purpose; each carries a distinct class of
 * signal:
 *
 * 1. EventBus (this file) — server-internal STATE-CHANGE pub/sub, fanned out
 *    to browsers via the main `/events` SSE endpoint. Examples:
 *    `data:changed`, `agents:changed`, `acp:status`, `plugins:*`,
 *    `approval:*`, `notification:*`, `orchestration:event`, `ui:navigate`.
 *    Low volume; listeners that throw are removed.
 *
 * 2. SSEBroadcaster (services/sse-broadcaster.ts) — per-stream browser
 *    fan-out for a DEDICATED endpoint with its own wire contract. Used only
 *    by the scheduler (`/scheduler/events` job output). Not a pub/sub bus —
 *    no server-side subscribers.
 *
 * 3. monitoringEvents (raw Node EventEmitter owned by StallionRuntime,
 *    emitted through monitoring/emitter.ts) — a deliberate exception: the
 *    high-volume typed MonitoringEvent telemetry channel (agent/tool/health
 *    spans). It is kept off EventBus because every event is also persisted to
 *    the event log and streamed on the monitoring SSE endpoint with its own
 *    wire format, and its volume would drown the state-change stream.
 *
 * Rule of thumb: state changed → EventBus; streaming job/telemetry output
 * with its own endpoint → SSEBroadcaster / monitoringEvents.
 */

export interface ServerEvent {
  event: string;
  data?: Record<string, unknown>;
}

type Listener = (event: ServerEvent) => void;

export interface EventBusLogger {
  warn: (message: string, ...args: unknown[]) => void;
}

export class EventBus {
  private listeners = new Set<Listener>();

  constructor(private logger: EventBusLogger = console) {}

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(event: string, data?: Record<string, unknown>): void {
    const evt: ServerEvent = { event, data };
    for (const fn of this.listeners) {
      try {
        fn(evt);
      } catch (e) {
        this.logger.warn(
          `EventBus listener failed for event "${event}", removing listener: ${
            e instanceof Error ? e.message : String(e)
          }`,
        );
        this.listeners.delete(fn);
      }
    }
  }
}
