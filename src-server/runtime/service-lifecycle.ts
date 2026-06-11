/**
 * ServiceLifecycle — the minimal start/stop contract for runtime-owned
 * services.
 *
 * Services implement only the methods they genuinely need:
 * - `start` for services that bind resources after construction (the terminal
 *   WebSocket server, notification polling).
 * - `stop` for services that own timers, sockets, or child processes and must
 *   release them on shutdown.
 *
 * The runtime registers entries with the LifecycleRegistry instead of
 * enumerating services by hand in `initialize`/`shutdown`.
 */
export interface ServiceLifecycle {
  /** Unique name. Registering the same name again replaces the entry. */
  readonly name: string;
  start?(): void | Promise<void>;
  stop?(): void | Promise<void>;
}

interface RegisteredService {
  entry: ServiceLifecycle;
  started: boolean;
}

/**
 * Ordered lifecycle registry.
 *
 * - `startAll` starts not-yet-started entries in registration order. It is
 *   idempotent per entry, so re-running `initialize` does not double-start
 *   long-lived services.
 * - `stopAll` stops entries in reverse registration order, giving a
 *   deterministic shutdown sequence (last started, first stopped).
 * - `register` replaces an existing same-named entry without starting it, so
 *   route-scoped services recreated during re-initialization flow through
 *   `startAll` again.
 */
export class LifecycleRegistry {
  private services: RegisteredService[] = [];

  register(entry: ServiceLifecycle): void {
    const existingIndex = this.services.findIndex(
      (service) => service.entry.name === entry.name,
    );
    if (existingIndex >= 0) {
      this.services[existingIndex] = { entry, started: false };
      return;
    }
    this.services.push({ entry, started: false });
  }

  registerAll(entries: Iterable<ServiceLifecycle>): void {
    for (const entry of entries) this.register(entry);
  }

  /** Start unstarted entries in registration order. */
  async startAll(): Promise<void> {
    for (const service of this.services) {
      if (service.started) continue;
      if (service.entry.start) {
        await service.entry.start();
      }
      service.started = true;
    }
  }

  /** Stop entries in reverse registration order. */
  async stopAll(): Promise<void> {
    for (const service of [...this.services].reverse()) {
      if (service.entry.stop) {
        await service.entry.stop();
      }
      service.started = false;
    }
  }
}
