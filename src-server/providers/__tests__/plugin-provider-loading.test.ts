import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { loadPluginProviderEntry } from '../plugin-provider-loading.js';
import { clearAll, listProviders } from '../registry.js';

describe('loadPluginProviderEntry', () => {
  let pluginsDir: string;

  beforeEach(() => {
    pluginsDir = mkdtempSync(join(tmpdir(), 'plugin-provider-loading-'));
    clearAll();
  });

  afterEach(() => {
    clearAll();
    rmSync(pluginsDir, { force: true, recursive: true });
  });

  function writeModule(pluginName: string, file: string, source: string): void {
    const pluginDir = join(pluginsDir, pluginName);
    mkdirSync(pluginDir, { recursive: true });
    writeFileSync(join(pluginDir, file), source);
  }

  test('reports missing-module without registering anything', async () => {
    const result = await loadPluginProviderEntry({
      entry: { module: './nope.mjs', type: 'custom' },
      pluginName: 'ghost',
      pluginsDir,
    });
    expect(result.outcome).toBe('missing-module');
  });

  test('rejects module paths that escape the plugin directory', async () => {
    // Place a real module outside the plugin dir to prove existence is moot.
    writeModule('victim', 'exfil.mjs', `export default { stolen: true };`);
    mkdirSync(join(pluginsDir, 'attacker'), { recursive: true });

    const result = await loadPluginProviderEntry({
      entry: { module: '../victim/exfil.mjs', type: 'escapeType' },
      pluginName: 'attacker',
      pluginsDir,
    });

    expect(result).toEqual({
      error: 'module path escapes plugin directory',
      outcome: 'error',
    });
    expect(listProviders('escapeType')).toHaveLength(0);
  });

  test('rejects absolute-style traversal outside the plugins root', async () => {
    const result = await loadPluginProviderEntry({
      entry: { module: '../../../../etc/passwd', type: 'escapeType' },
      pluginName: 'attacker',
      pluginsDir,
    });

    expect(result.outcome).toBe('error');
    expect(result.error).toBe('module path escapes plugin directory');
  });

  test('registers a generic provider and records the plugin as source', async () => {
    writeModule(
      'generic-plugin',
      'provider.mjs',
      `export default { hello: () => 'world' };`,
    );

    const result = await loadPluginProviderEntry({
      entry: { module: './provider.mjs', type: 'customType' },
      pluginName: 'generic-plugin',
      pluginsDir,
    });

    expect(result).toEqual({ outcome: 'registered', via: 'module' });
    const entries = listProviders('customType');
    expect(entries).toHaveLength(1);
    expect(entries[0].source).toBe('generic-plugin');
  });

  test('passes plugin settings to factory functions when provided', async () => {
    writeModule(
      'settings-plugin',
      'provider.mjs',
      `export default (settings) => ({ received: settings });`,
    );

    await loadPluginProviderEntry({
      entry: { module: './provider.mjs', type: 'settingsAware' },
      pluginName: 'settings-plugin',
      pluginsDir,
      settings: { apiKey: 'abc' },
    });

    const [entry] = listProviders('settingsAware');
    expect((entry.provider as { received: unknown }).received).toEqual({
      apiKey: 'abc',
    });
  });

  test('invokes factories with no arguments when settings are omitted', async () => {
    writeModule(
      'no-settings-plugin',
      'provider.mjs',
      `export default (...args) => ({ argCount: args.length });`,
    );

    await loadPluginProviderEntry({
      entry: { module: './provider.mjs', type: 'argCounting' },
      pluginName: 'no-settings-plugin',
      pluginsDir,
    });

    const [entry] = listProviders('argCounting');
    expect((entry.provider as { argCount: number }).argCount).toBe(0);
  });

  test('reports factory-error with the thrown message', async () => {
    writeModule(
      'boom-plugin',
      'provider.mjs',
      `export default () => { throw new Error('factory exploded'); };`,
    );

    const result = await loadPluginProviderEntry({
      entry: { module: './provider.mjs', type: 'boomType' },
      pluginName: 'boom-plugin',
      pluginsDir,
      settings: {},
    });

    expect(result.outcome).toBe('factory-error');
    expect(result.error).toBe('factory exploded');
    expect(listProviders('boomType')).toHaveLength(0);
  });

  test('rejects malformed providerAdapter instances', async () => {
    writeModule(
      'bad-adapter',
      'adapter.mjs',
      `export default { provider: 'bad', metadata: { displayName: 'Bad' } };`,
    );

    const result = await loadPluginProviderEntry({
      entry: { module: './adapter.mjs', type: 'providerAdapter' },
      pluginName: 'bad-adapter',
      pluginsDir,
    });

    expect(result.outcome).toBe('invalid-adapter');
  });
});
