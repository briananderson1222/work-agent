import { describe, expect, test, vi } from 'vitest';
import { LifecycleRegistry } from '../service-lifecycle.js';

describe('LifecycleRegistry', () => {
  test('starts entries in registration order and stops in reverse', async () => {
    const calls: string[] = [];
    const registry = new LifecycleRegistry();
    registry.register({
      name: 'ws',
      start: () => {
        calls.push('start:ws');
      },
      stop: () => {
        calls.push('stop:ws');
      },
    });
    registry.register({
      name: 'notifications',
      start: () => {
        calls.push('start:notifications');
      },
      stop: () => {
        calls.push('stop:notifications');
      },
    });

    await registry.startAll();
    await registry.stopAll();

    expect(calls).toEqual([
      'start:ws',
      'start:notifications',
      'stop:notifications',
      'stop:ws',
    ]);
  });

  test('startAll is idempotent per entry', async () => {
    const start = vi.fn();
    const registry = new LifecycleRegistry();
    registry.register({ name: 'ws', start });

    await registry.startAll();
    await registry.startAll();

    expect(start).toHaveBeenCalledTimes(1);
  });

  test('re-registering a name replaces the entry and allows a fresh start', async () => {
    const firstStart = vi.fn();
    const secondStart = vi.fn();
    const registry = new LifecycleRegistry();

    registry.register({ name: 'notifications', start: firstStart });
    await registry.startAll();

    registry.register({ name: 'notifications', start: secondStart });
    await registry.startAll();

    expect(firstStart).toHaveBeenCalledTimes(1);
    expect(secondStart).toHaveBeenCalledTimes(1);
  });

  test('supports stop-only entries without ceremonial start methods', async () => {
    const stop = vi.fn();
    const registry = new LifecycleRegistry();
    registry.register({ name: 'acp-bridge', stop });

    await registry.startAll();
    await registry.stopAll();

    expect(stop).toHaveBeenCalledTimes(1);
  });
});
