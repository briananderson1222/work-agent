import { describe, expect, test, vi } from 'vitest';
import { shutdownRuntimeServices } from '../runtime-shutdown.js';
import { LifecycleRegistry } from '../service-lifecycle.js';

describe('shutdownRuntimeServices', () => {
  test('stops lifecycle services, disconnects MCPs, and clears state', async () => {
    const timer = setTimeout(() => {}, 60_000);
    const stopOrder: string[] = [];
    const lifecycle = new LifecycleRegistry();
    lifecycle.register({
      name: 'terminal-service',
      stop: () => {
        stopOrder.push('terminal-service');
      },
    });
    lifecycle.register({
      name: 'scheduler-service',
      stop: () => {
        stopOrder.push('scheduler-service');
      },
    });

    const activeAgents = new Map([['default', { id: 'default' }]]);
    const mcpConfigs = new Map([
      ['alpha', { disconnect: vi.fn(async () => {}) }],
      ['beta', { disconnect: vi.fn(async () => {}) }],
    ]);
    const logger = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
    };
    const configLoader = { dispose: vi.fn(async () => {}) };

    await shutdownRuntimeServices({
      logger,
      timers: [timer],
      lifecycle,
      mcpConfigs,
      activeAgents,
      configLoader,
    });

    // Reverse registration order: last registered stops first.
    expect(stopOrder).toEqual(['scheduler-service', 'terminal-service']);
    expect(mcpConfigs.size).toBe(0);
    expect(activeAgents.size).toBe(0);
    expect(configLoader.dispose).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith('Shutdown complete');
  });
});
