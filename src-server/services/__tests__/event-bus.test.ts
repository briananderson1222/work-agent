import { describe, expect, test, vi } from 'vitest';
import { EventBus } from '../event-bus.js';

describe('EventBus', () => {
  test('subscribe receives emitted events', () => {
    const bus = new EventBus();
    const fn = vi.fn();
    bus.subscribe(fn);
    bus.emit('test', { key: 'val' });
    expect(fn).toHaveBeenCalledWith({ event: 'test', data: { key: 'val' } });
  });

  test('unsubscribe stops delivery', () => {
    const bus = new EventBus();
    const fn = vi.fn();
    const unsub = bus.subscribe(fn);
    unsub();
    bus.emit('test');
    expect(fn).not.toHaveBeenCalled();
  });

  test('multiple listeners all receive events', () => {
    const bus = new EventBus();
    const a = vi.fn();
    const b = vi.fn();
    bus.subscribe(a);
    bus.subscribe(b);
    bus.emit('ping');
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
  });

  test('emit without data sends undefined data', () => {
    const bus = new EventBus();
    const fn = vi.fn();
    bus.subscribe(fn);
    bus.emit('bare');
    expect(fn).toHaveBeenCalledWith({ event: 'bare', data: undefined });
  });

  test('throwing listener is removed and removal is logged', () => {
    const logger = { warn: vi.fn() };
    const bus = new EventBus(logger);
    const bad = vi.fn(() => {
      throw new Error('boom');
    });
    const good = vi.fn();
    bus.subscribe(bad);
    bus.subscribe(good);
    bus.emit('test');
    expect(good).toHaveBeenCalledTimes(1);
    // bad was removed, second emit should not call it
    bus.emit('test');
    expect(bad).toHaveBeenCalledTimes(1);
    expect(good).toHaveBeenCalledTimes(2);
    // removal is visible via warn log including event name and error message
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn.mock.calls[0][0]).toContain('test');
    expect(logger.warn.mock.calls[0][0]).toContain('boom');
  });

  test('defaults to console.warn when no logger injected', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const bus = new EventBus();
      bus.subscribe(() => {
        throw new Error('kaboom');
      });
      bus.emit('default-logger');
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0][0]).toContain('default-logger');
      expect(warnSpy.mock.calls[0][0]).toContain('kaboom');
    } finally {
      warnSpy.mockRestore();
    }
  });
});
