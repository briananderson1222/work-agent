import { describe, expect, test } from 'vitest';
import {
  isSessionLifecycleState,
  SESSION_LIFECYCLE_STATES,
  SESSION_LIFECYCLE_TRANSITIONS,
  validateSessionLifecycleTransition,
} from '../session-lifecycle.js';

describe('session lifecycle contract', () => {
  test('declares the canonical board states', () => {
    expect(SESSION_LIFECYCLE_STATES).toEqual([
      'queued',
      'running',
      'needs_input',
      'review_pending',
      'blocked',
      'completed',
      'failed',
      'canceled',
    ]);
  });

  test('allows expected runtime, review, and retry paths', () => {
    expect(validateSessionLifecycleTransition('queued', 'running')).toEqual({
      ok: true,
      code: 'allowed',
    });
    expect(
      validateSessionLifecycleTransition('running', 'review_pending'),
    ).toEqual({
      ok: true,
      code: 'allowed',
    });
    expect(validateSessionLifecycleTransition('failed', 'queued')).toEqual({
      ok: true,
      code: 'allowed',
    });
    expect(validateSessionLifecycleTransition('blocked', 'running')).toEqual({
      ok: true,
      code: 'allowed',
    });
  });

  test('rejects same-state, terminal, and illegal transitions with codes', () => {
    expect(validateSessionLifecycleTransition('running', 'running')).toEqual(
      expect.objectContaining({ ok: false, code: 'same_state' }),
    );
    expect(validateSessionLifecycleTransition('completed', 'running')).toEqual(
      expect.objectContaining({ ok: false, code: 'terminal_state' }),
    );
    expect(validateSessionLifecycleTransition('queued', 'completed')).toEqual(
      expect.objectContaining({ ok: false, code: 'illegal_transition' }),
    );
  });

  test('covers every canonical state in the transition map', () => {
    expect(Object.keys(SESSION_LIFECYCLE_TRANSITIONS).sort()).toEqual(
      [...SESSION_LIFECYCLE_STATES].sort(),
    );
    expect(isSessionLifecycleState('review_pending')).toBe(true);
    expect(isSessionLifecycleState('awaiting-approval')).toBe(false);
  });
});
