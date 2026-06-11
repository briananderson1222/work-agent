import { beforeEach, describe, expect, test } from 'vitest';
import {
  getPluginHealth,
  getPluginHealthIssues,
  recordPluginHealthIssue,
  resetAllPluginHealth,
  resetPluginHealth,
} from '../plugin-health.js';

describe('plugin-health', () => {
  beforeEach(() => {
    resetAllPluginHealth();
  });

  test('reports ok with no recorded issues', () => {
    expect(getPluginHealth('clean-plugin')).toEqual({
      status: 'ok',
      errors: [],
    });
  });

  test('reports error with recorded provider issues', () => {
    recordPluginHealthIssue('broken-plugin', {
      stage: 'provider',
      providerType: 'voice',
      message: 'factory threw',
    });

    expect(getPluginHealth('broken-plugin')).toEqual({
      status: 'error',
      errors: [
        { stage: 'provider', providerType: 'voice', message: 'factory threw' },
      ],
    });
    expect(getPluginHealth('other-plugin').status).toBe('ok');
  });

  test('deduplicates identical issues from repeated load sweeps', () => {
    const issue = {
      stage: 'manifest' as const,
      message: 'Invalid plugin manifest',
    };
    recordPluginHealthIssue('dup-plugin', issue);
    recordPluginHealthIssue('dup-plugin', { ...issue });

    expect(getPluginHealthIssues('dup-plugin')).toHaveLength(1);
  });

  test('incompatible reason wins over recorded errors and is listed first', () => {
    recordPluginHealthIssue('old-plugin', {
      stage: 'provider',
      providerType: 'branding',
      message: 'module missing',
    });

    const health = getPluginHealth('old-plugin', {
      incompatibleReason: 'requires Stallion SDK major version 9',
    });

    expect(health.status).toBe('incompatible');
    expect(health.errors[0]).toEqual({
      stage: 'manifest',
      message: 'requires Stallion SDK major version 9',
    });
    expect(health.errors).toHaveLength(2);
  });

  test('per-plugin reset clears only that plugin', () => {
    recordPluginHealthIssue('a', { stage: 'manifest', message: 'bad a' });
    recordPluginHealthIssue('b', { stage: 'manifest', message: 'bad b' });

    resetPluginHealth('a');

    expect(getPluginHealth('a').status).toBe('ok');
    expect(getPluginHealth('b').status).toBe('error');
  });
});
