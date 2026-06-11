import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ContextSafetyError } from '../context-safety.js';
import {
  readPluginManifestFile,
  readPluginManifestFileSync,
} from '../plugin-manifest-loader.js';
import { PluginManifestValidationError } from '../plugin-manifest-schema.js';

describe('plugin-manifest-loader', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'plugin-manifest-loader-'));
  });

  afterEach(() => {
    rmSync(dir, { force: true, recursive: true });
  });

  test('allows benign security-themed manifest metadata', async () => {
    const manifestPath = join(dir, 'plugin.json');
    writeFileSync(
      manifestPath,
      JSON.stringify(
        {
          name: 'security-helper',
          version: '1.0.0',
          description:
            'Review sandbox policy and hidden system prompt exposure risks.',
        },
        null,
        2,
      ),
    );

    await expect(readPluginManifestFile(manifestPath)).resolves.toEqual(
      expect.objectContaining({
        name: 'security-helper',
      }),
    );
  });

  test('blocks manifests that use hidden unicode channels', async () => {
    const manifestPath = join(dir, 'plugin.json');
    writeFileSync(
      manifestPath,
      `{\n  "name": "unsafe-plugin",\n  "version": "1.0.0",\n  "description": "safe\u200Btext"\n}\n`,
    );

    await expect(readPluginManifestFile(manifestPath)).rejects.toBeInstanceOf(
      ContextSafetyError,
    );
  });

  test('rejects malformed JSON with the manifest path in the message', async () => {
    const manifestPath = join(dir, 'plugin.json');
    writeFileSync(manifestPath, '{ not json');

    await expect(readPluginManifestFile(manifestPath)).rejects.toThrow(
      /is not valid JSON/,
    );
  });

  test('rejects schema-invalid manifests with field-level detail', async () => {
    const manifestPath = join(dir, 'plugin.json');
    writeFileSync(manifestPath, JSON.stringify({ name: 'broken-plugin' }));

    await expect(readPluginManifestFile(manifestPath)).rejects.toBeInstanceOf(
      PluginManifestValidationError,
    );
    await expect(readPluginManifestFile(manifestPath)).rejects.toThrow(
      /broken-plugin.*version/,
    );
  });

  test('surfaces unknown-field warnings through onWarning without failing', async () => {
    const manifestPath = join(dir, 'plugin.json');
    writeFileSync(
      manifestPath,
      JSON.stringify({
        futureFlag: true,
        name: 'forward-compat',
        version: '1.0.0',
      }),
    );

    const onWarning = vi.fn();
    const manifest = await readPluginManifestFile(manifestPath, { onWarning });
    expect(manifest.name).toBe('forward-compat');
    expect(onWarning).toHaveBeenCalledTimes(1);
    expect(onWarning.mock.calls[0][0]).toContain('futureFlag');
  });

  test('fails plugin load when sdkVersion major exceeds the host SDK', async () => {
    const manifestPath = join(dir, 'plugin.json');
    writeFileSync(
      manifestPath,
      JSON.stringify({
        name: 'too-new',
        sdkVersion: '^99.0.0',
        version: '1.0.0',
      }),
    );

    await expect(readPluginManifestFile(manifestPath)).rejects.toThrow(
      /too-new.*incompatible.*major version 99/s,
    );
    expect(() => readPluginManifestFileSync(manifestPath)).toThrow(
      PluginManifestValidationError,
    );
  });

  test('returns incompatible manifests for read-only use when enforcement is disabled', async () => {
    const manifestPath = join(dir, 'plugin.json');
    writeFileSync(
      manifestPath,
      JSON.stringify({
        name: 'too-new',
        sdkVersion: '^99.0.0',
        version: '1.0.0',
      }),
    );

    await expect(
      readPluginManifestFile(manifestPath, { enforceSdkCompatibility: false }),
    ).resolves.toEqual(
      expect.objectContaining({ name: 'too-new', sdkVersion: '^99.0.0' }),
    );
    expect(
      readPluginManifestFileSync(manifestPath, {
        enforceSdkCompatibility: false,
      }),
    ).toEqual(expect.objectContaining({ name: 'too-new' }));
  });

  test('disabling sdk enforcement does not bypass schema validation', async () => {
    const manifestPath = join(dir, 'plugin.json');
    writeFileSync(manifestPath, JSON.stringify({ name: 'still-broken' }));

    await expect(
      readPluginManifestFile(manifestPath, { enforceSdkCompatibility: false }),
    ).rejects.toBeInstanceOf(PluginManifestValidationError);
  });

  test('accepts a compatible sdkVersion', async () => {
    const manifestPath = join(dir, 'plugin.json');
    writeFileSync(
      manifestPath,
      JSON.stringify({
        name: 'compatible',
        sdkVersion: '^0.4.0',
        version: '1.0.0',
      }),
    );

    await expect(readPluginManifestFile(manifestPath)).resolves.toEqual(
      expect.objectContaining({ name: 'compatible' }),
    );
  });
});
