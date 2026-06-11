import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { resolvePluginProviders } from '../resolver.js';

describe('resolvePluginProviders', () => {
  let pluginsDir: string;

  beforeEach(() => {
    pluginsDir = mkdtempSync(join(tmpdir(), 'resolver-'));
  });

  afterEach(() => {
    rmSync(pluginsDir, { force: true, recursive: true });
    vi.restoreAllMocks();
  });

  function writePlugin(name: string, manifest: unknown): void {
    const pluginDir = join(pluginsDir, name);
    mkdirSync(pluginDir, { recursive: true });
    writeFileSync(
      join(pluginDir, 'plugin.json'),
      typeof manifest === 'string' ? manifest : JSON.stringify(manifest),
    );
  }

  test('resolves providers from valid plugin manifests', () => {
    writePlugin('good-plugin', {
      name: 'good-plugin',
      version: '1.0.0',
      providers: [{ type: 'customType', module: './provider.mjs' }],
    });

    const { resolved, conflicts } = resolvePluginProviders(pluginsDir, {});

    expect(conflicts).toHaveLength(0);
    expect(resolved).toEqual([
      {
        pluginName: 'good-plugin',
        type: 'customType',
        module: './provider.mjs',
        layout: undefined,
      },
    ]);
  });

  test('warns loudly when a plugin is skipped for sdkVersion incompatibility', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});

    writePlugin('too-new', {
      name: 'too-new',
      sdkVersion: '^99.0.0',
      version: '1.0.0',
      providers: [{ type: 'customType', module: './provider.mjs' }],
    });

    const { resolved } = resolvePluginProviders(pluginsDir, {});

    expect(resolved).toHaveLength(0);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringMatching(
        /^\[resolver\] Skipped plugin 'too-new': .*incompatible/,
      ),
    );
    expect(debugSpy).not.toHaveBeenCalledWith(
      'Failed to parse plugin manifest:',
      expect.anything(),
      expect.anything(),
    );
  });

  test('warns when a plugin manifest fails JSON parsing (validation error)', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    writePlugin('broken-json', '{ not json');

    const { resolved } = resolvePluginProviders(pluginsDir, {});

    expect(resolved).toHaveLength(0);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringMatching(
        /^\[resolver\] Skipped plugin 'broken-json': .*not valid JSON/,
      ),
    );
  });

  test('keeps quiet debug logging for non-validation manifest errors', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});

    // Hidden unicode trips ContextSafetyError, not PluginManifestValidationError.
    writePlugin(
      'sneaky-plugin',
      `{\n  "name": "sneaky-plugin",\n  "version": "1.0.0",\n  "description": "safe\u200Btext"\n}\n`,
    );

    const { resolved } = resolvePluginProviders(pluginsDir, {});

    expect(resolved).toHaveLength(0);
    expect(debugSpy).toHaveBeenCalledWith(
      'Failed to parse plugin manifest:',
      expect.stringContaining('sneaky-plugin'),
      expect.anything(),
    );
    expect(warnSpy).not.toHaveBeenCalledWith(
      expect.stringContaining('[resolver]'),
    );
  });
});
