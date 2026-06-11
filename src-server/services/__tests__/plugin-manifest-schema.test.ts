import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  checkSdkCompatibility,
  HOST_SDK_VERSION,
  PluginManifestValidationError,
  parseMajorVersion,
  validatePluginManifest,
} from '../plugin-manifest-schema.js';

const examplesDir = join(process.cwd(), 'examples');

describe('pluginManifestSchema', () => {
  test('accepts every example plugin manifest', () => {
    const manifestPaths = readdirSync(examplesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(examplesDir, entry.name, 'plugin.json'))
      .filter((path) => existsSync(path));

    expect(manifestPaths.length).toBeGreaterThan(0);

    for (const manifestPath of manifestPaths) {
      const data = JSON.parse(readFileSync(manifestPath, 'utf-8'));
      expect(
        () => validatePluginManifest(data, manifestPath),
        `expected ${manifestPath} to validate`,
      ).not.toThrow();
    }
  });

  test('rejects a manifest missing required name with field-level detail', () => {
    expect(() =>
      validatePluginManifest({ version: '1.0.0' }, 'plugins/x/plugin.json'),
    ).toThrow(/Invalid plugin manifest 'plugins\/x\/plugin.json'.*name/);
  });

  test('rejects a manifest missing required version and names the plugin', () => {
    expect(() =>
      validatePluginManifest({ name: 'my-plugin' }, 'plugins/x/plugin.json'),
    ).toThrow(/plugin 'my-plugin'.*version/);
  });

  test('rejects provider entries without a module path', () => {
    expect(() =>
      validatePluginManifest(
        { name: 'p', providers: [{ type: 'auth' }], version: '1.0.0' },
        'plugins/p/plugin.json',
      ),
    ).toThrow(PluginManifestValidationError);
    expect(() =>
      validatePluginManifest(
        { name: 'p', providers: [{ type: 'auth' }], version: '1.0.0' },
        'plugins/p/plugin.json',
      ),
    ).toThrow(/providers\.0\.module/);
  });

  test('warns on unknown top-level fields instead of failing', () => {
    const { manifest, warnings } = validatePluginManifest(
      { futureField: true, name: 'p', version: '1.0.0' },
      'plugins/p/plugin.json',
    );
    expect(manifest.name).toBe('p');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("unknown field 'futureField'");
  });

  test('emits deprecation warnings for legacy manifest fields', () => {
    const { warnings } = validatePluginManifest(
      {
        clientBundle: 'dist/index.js',
        config: {},
        id: 'old-plugin',
        name: 'Old Plugin',
        providerTypes: ['stt'],
        version: '0.1.0',
      },
      'plugins/old/plugin.json',
    );
    const joined = warnings.join('\n');
    expect(joined).toContain("deprecated legacy field 'id'");
    expect(joined).toContain("deprecated legacy field 'providerTypes'");
    expect(joined).toContain("deprecated legacy field 'clientBundle'");
    expect(joined).toContain("deprecated legacy field 'config'");
  });
});

describe('sdkVersion compatibility', () => {
  test('HOST_SDK_VERSION matches packages/sdk/package.json', () => {
    const sdkPackage = JSON.parse(
      readFileSync(join(process.cwd(), 'packages/sdk/package.json'), 'utf-8'),
    );
    expect(HOST_SDK_VERSION).toBe(sdkPackage.version);
  });

  test('missing sdkVersion is compatible', () => {
    expect(checkSdkCompatibility(undefined)).toEqual({ compatible: true });
  });

  test('matching major is compatible', () => {
    expect(checkSdkCompatibility('^0.4.0', '0.4.0').compatible).toBe(true);
    expect(checkSdkCompatibility('0.1.0', '0.4.0').compatible).toBe(true);
  });

  test('higher major than host is incompatible with a clear reason', () => {
    const result = checkSdkCompatibility('^1.0.0', '0.4.0');
    expect(result.compatible).toBe(false);
    expect(result.reason).toContain('major version 1');
    expect(result.reason).toContain('0.4.0');
  });

  test('unparseable sdkVersion is tolerated', () => {
    const result = checkSdkCompatibility('latest', '0.4.0');
    expect(result.compatible).toBe(true);
    expect(result.reason).toContain('latest');
  });

  test('parseMajorVersion tolerates common range syntaxes', () => {
    expect(parseMajorVersion('^1.2.3')).toBe(1);
    expect(parseMajorVersion('>=2.0.0')).toBe(2);
    expect(parseMajorVersion('v3.1')).toBe(3);
    expect(parseMajorVersion('0.4.x')).toBe(0);
    expect(parseMajorVersion('latest')).toBeNull();
  });
});
