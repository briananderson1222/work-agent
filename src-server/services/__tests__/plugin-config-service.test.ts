import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { PluginConfigService } from '../plugin-config-service.js';

const cleanupDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    cleanupDirs
      .splice(0, cleanupDirs.length)
      .map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

function setup(options?: {
  git?: { run: ReturnType<typeof vi.fn> };
  eventBus?: { emit: ReturnType<typeof vi.fn> };
}) {
  const root = mkdtempSync(join(tmpdir(), 'stallion-plugin-config-'));
  cleanupDirs.push(root);
  const pluginsDir = join(root, 'plugins');
  mkdirSync(pluginsDir, { recursive: true });
  const service = new PluginConfigService({
    pluginsDir,
    projectHomeDir: root,
    eventBus: options?.eventBus,
    git: options?.git,
  });
  return { root, pluginsDir, service };
}

function writeManifest(
  pluginsDir: string,
  name: string,
  manifest: Record<string, unknown>,
): void {
  mkdirSync(join(pluginsDir, name), { recursive: true });
  writeFileSync(
    join(pluginsDir, name, 'plugin.json'),
    JSON.stringify({ name, version: '1.0.0', ...manifest }, null, 2),
  );
}

describe('PluginConfigService settings', () => {
  test('merges manifest defaults with saved override values', async () => {
    const eventBus = { emit: vi.fn() };
    const { pluginsDir, service } = setup({ eventBus });
    writeManifest(pluginsDir, 'my-plugin', {
      settings: [
        { key: 'apiKey', label: 'API Key', type: 'string', default: 'dflt' },
        { key: 'region', label: 'Region', type: 'string' },
      ],
    });

    const before = await service.getSettings('my-plugin');
    expect(before.values).toEqual({ apiKey: 'dflt', region: null });

    await service.saveSettings('my-plugin', { apiKey: 'custom' });
    const after = await service.getSettings('my-plugin');

    expect(after.values).toEqual({ apiKey: 'custom', region: null });
    expect(after.schema).toHaveLength(2);
    expect(eventBus.emit).toHaveBeenCalledWith('plugins:settings-changed', {
      name: 'my-plugin',
      settings: { apiKey: 'custom' },
    });
  });
});

describe('PluginConfigService overrides', () => {
  test('round-trips disabled providers and reflects them in getProviders', async () => {
    const { pluginsDir, service } = setup();
    writeManifest(pluginsDir, 'my-plugin', {
      providers: [
        { type: 'voice', module: 'voice.js' },
        { type: 'auth', module: 'auth.js' },
      ],
    });

    expect(await service.getOverrides('my-plugin')).toEqual({});

    await service.saveOverrides('my-plugin', ['voice']);

    expect(await service.getOverrides('my-plugin')).toEqual({
      disabled: ['voice'],
    });
    expect(await service.getProviders('my-plugin')).toEqual([
      { type: 'voice', module: 'voice.js', layout: null, enabled: false },
      { type: 'auth', module: 'auth.js', layout: null, enabled: true },
    ]);
  });
});

describe('PluginConfigService changelog', () => {
  test('reports a local source for non-git plugins', async () => {
    const { pluginsDir, service } = setup();
    writeManifest(pluginsDir, 'my-plugin', {});

    expect(await service.getChangelog('my-plugin')).toEqual({
      entries: [],
      source: 'local',
    });
  });

  test('parses the %H|%h|%s|%an|%aI git log format and reads CHANGELOG.md', async () => {
    const git = {
      run: vi
        .fn()
        .mockResolvedValue(
          'fullhash1|h1|Add feature|Ada|2026-01-02T00:00:00Z\n' +
            'fullhash2|h2|Fix bug|Brian|2026-01-01T00:00:00Z\n',
        ),
    };
    const { pluginsDir, service } = setup({ git });
    writeManifest(pluginsDir, 'my-plugin', {});
    mkdirSync(join(pluginsDir, 'my-plugin', '.git'), { recursive: true });
    writeFileSync(
      join(pluginsDir, 'my-plugin', 'CHANGELOG.md'),
      '# Changelog\n',
    );

    const result = await service.getChangelog('my-plugin');

    expect(result).toEqual({
      source: 'git',
      changelog: '# Changelog\n',
      entries: [
        {
          hash: 'fullhash1',
          short: 'h1',
          subject: 'Add feature',
          author: 'Ada',
          date: '2026-01-02T00:00:00Z',
        },
        {
          hash: 'fullhash2',
          short: 'h2',
          subject: 'Fix bug',
          author: 'Brian',
          date: '2026-01-01T00:00:00Z',
        },
      ],
    });
    expect(git.run).toHaveBeenCalledWith(
      ['log', '--oneline', '--no-decorate', '-20', '--format=%H|%h|%s|%an|%aI'],
      { cwd: join(pluginsDir, 'my-plugin') },
    );
  });

  test('surfaces git log failures without throwing', async () => {
    const git = { run: vi.fn().mockRejectedValue(new Error('boom')) };
    const { pluginsDir, service } = setup({ git });
    writeManifest(pluginsDir, 'my-plugin', {});
    mkdirSync(join(pluginsDir, 'my-plugin', '.git'), { recursive: true });

    expect(await service.getChangelog('my-plugin')).toEqual({
      entries: [],
      source: 'git',
      error: 'boom',
    });
  });
});
