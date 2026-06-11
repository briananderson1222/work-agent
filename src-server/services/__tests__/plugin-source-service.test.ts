import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ExecOptions } from '../git-client.js';
import { PluginSourceService } from '../plugin-source.js';

const cleanupDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    cleanupDirs
      .splice(0, cleanupDirs.length)
      .map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

function logger() {
  return {
    debug: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  } as never;
}

function tempRoot(prefix: string): string {
  const root = mkdtempSync(join(tmpdir(), prefix));
  cleanupDirs.push(root);
  return root;
}

/** GitClient fake recording calls; behavior is driven by the handler. */
function fakeGit(
  handler: (args: string[], options?: ExecOptions) => string = () => '',
) {
  const calls: Array<{ args: string[]; options?: ExecOptions }> = [];
  return {
    calls,
    run: vi.fn(async (args: string[], options?: ExecOptions) => {
      calls.push({ args, options });
      return handler(args, options);
    }),
  };
}

function writePlugin(dir: string, manifest: Record<string, unknown>): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'plugin.json'), JSON.stringify(manifest, null, 2));
}

function service(pluginsDir: string, git = fakeGit()) {
  mkdirSync(pluginsDir, { recursive: true });
  return {
    git,
    service: new PluginSourceService({ pluginsDir, logger: logger(), git }),
  };
}

describe('PluginSourceService.fetch', () => {
  test('stages a local source into a .preview temp dir without touching git', async () => {
    const root = tempRoot('stallion-source-local-');
    const sourceDir = join(root, 'my-plugin');
    writePlugin(sourceDir, { name: 'my-plugin', version: '1.0.0' });
    const { git, service: sourceService } = service(join(root, 'plugins'));

    const result = await sourceService.fetch(sourceDir);

    expect(result).toEqual({
      tempDir: join(root, 'plugins', '.preview-my-plugin'),
      tempName: 'my-plugin',
    });
    expect(
      existsSync(join(root, 'plugins', '.preview-my-plugin', 'plugin.json')),
    ).toBe(true);
    expect(git.run).not.toHaveBeenCalled();
  });

  test('rejects local sources without a plugin.json and cleans the temp dir', async () => {
    const root = tempRoot('stallion-source-invalid-');
    const sourceDir = join(root, 'not-a-plugin');
    mkdirSync(sourceDir, { recursive: true });
    const { service: sourceService } = service(join(root, 'plugins'));

    const result = await sourceService.fetch(sourceDir);

    expect(result).toEqual({
      error: 'Not a valid plugin: plugin.json not found',
    });
    expect(existsSync(join(root, 'plugins', '.preview-not-a-plugin'))).toBe(
      false,
    );
  });

  test('rejects disallowed source protocols before any side effect', async () => {
    const root = tempRoot('stallion-source-protocol-');
    const { git, service: sourceService } = service(join(root, 'plugins'));

    const result = await sourceService.fetch('file:///tmp/evil-plugin');

    expect(result).toEqual({
      error: 'Unsupported plugin source protocol: file:',
    });
    expect(git.run).not.toHaveBeenCalled();
  });

  test('clones git sources with depth 1, branch, and a 30s timeout', async () => {
    const root = tempRoot('stallion-source-clone-');
    const pluginsDir = join(root, 'plugins');
    const git = fakeGit((args) => {
      if (args[0] === 'clone') {
        writePlugin(args[args.length - 1], { name: 'p', version: '1.0.0' });
      }
      return '';
    });
    const { service: sourceService } = service(pluginsDir, git);

    const result = await sourceService.fetch(
      'https://github.com/org/my-plugin.git#main',
    );

    expect(result).toEqual({
      tempDir: join(pluginsDir, '.preview-my-plugin'),
      tempName: 'my-plugin',
    });
    expect(git.calls).toEqual([
      {
        args: [
          'clone',
          '--depth',
          '1',
          '--branch',
          'main',
          'https://github.com/org/my-plugin.git',
          join(pluginsDir, '.preview-my-plugin'),
        ],
        options: { timeout: 30000 },
      },
    ]);
  });

  test('falls back to a branchless clone when the branch clone fails', async () => {
    const root = tempRoot('stallion-source-fallback-');
    const pluginsDir = join(root, 'plugins');
    let attempts = 0;
    const git = fakeGit((args) => {
      if (args[0] !== 'clone') return '';
      attempts++;
      if (attempts === 1) throw new Error('unknown branch');
      writePlugin(args[args.length - 1], { name: 'p', version: '1.0.0' });
      return '';
    });
    const { service: sourceService } = service(pluginsDir, git);

    const result = await sourceService.fetch(
      'https://github.com/org/my-plugin.git#missing-branch',
    );

    expect('error' in result).toBe(false);
    expect(git.calls).toHaveLength(2);
    expect(git.calls[1].args).toEqual([
      'clone',
      '--depth',
      '1',
      'https://github.com/org/my-plugin.git',
      join(pluginsDir, '.preview-my-plugin'),
    ]);
  });

  test('reports clone failure and removes the temp dir when both attempts fail', async () => {
    const root = tempRoot('stallion-source-clonefail-');
    const pluginsDir = join(root, 'plugins');
    const git = fakeGit(() => {
      throw new Error('network down');
    });
    const { service: sourceService } = service(pluginsDir, git);

    const result = await sourceService.fetch(
      'https://github.com/org/my-plugin.git',
    );

    expect(result).toEqual({ error: 'Failed to clone: network down' });
    expect(existsSync(join(pluginsDir, '.preview-my-plugin'))).toBe(false);
  });
});

describe('PluginSourceService.gitInfo', () => {
  test('returns undefined for non-git directories', async () => {
    const root = tempRoot('stallion-source-gitinfo-');
    const { git, service: sourceService } = service(join(root, 'plugins'));

    expect(await sourceService.gitInfo(root)).toBeUndefined();
    expect(git.run).not.toHaveBeenCalled();
  });

  test('collects hash, branch, and remote from git', async () => {
    const root = tempRoot('stallion-source-gitinfo2-');
    mkdirSync(join(root, '.git'), { recursive: true });
    const git = fakeGit((args) => {
      const key = args.join(' ');
      if (key === 'rev-parse --short HEAD') return 'abc1234\n';
      if (key === 'rev-parse --abbrev-ref HEAD') return 'main\n';
      if (key === 'remote get-url origin') return 'git@example.com:o/r.git\n';
      throw new Error(`unexpected: ${key}`);
    });
    const { service: sourceService } = service(join(root, 'plugins'), git);

    expect(await sourceService.gitInfo(root)).toEqual({
      hash: 'abc1234',
      branch: 'main',
      remote: 'git@example.com:o/r.git',
    });
  });
});

describe('PluginSourceService.installDependency', () => {
  test('installs a source dependency and recurses into transitive dependencies', async () => {
    const root = tempRoot('stallion-source-deps-');
    const pluginsDir = join(root, 'plugins');
    const depBDir = join(root, 'registry', 'dep-b');
    writePlugin(depBDir, { name: 'dep-b', version: '1.0.0' });
    const depADir = join(root, 'registry', 'dep-a');
    writePlugin(depADir, {
      name: 'dep-a',
      version: '1.0.0',
      dependencies: [{ id: 'dep-b', source: depBDir }],
    });
    const buildPlugin = vi.fn().mockResolvedValue(undefined);
    const { service: sourceService } = service(pluginsDir);

    const result = await sourceService.installDependency(
      { id: 'dep-a', source: depADir },
      () => {
        throw new Error('registry should not be consulted');
      },
      buildPlugin,
    );

    expect(result).toEqual({ success: true });
    expect(existsSync(join(pluginsDir, 'dep-a', 'plugin.json'))).toBe(true);
    expect(existsSync(join(pluginsDir, 'dep-b', 'plugin.json'))).toBe(true);
    expect(buildPlugin).toHaveBeenCalledTimes(2);
    // No stray .preview staging dirs left behind.
    expect(existsSync(join(pluginsDir, '.preview-dep-a'))).toBe(false);
    expect(existsSync(join(pluginsDir, '.preview-dep-b'))).toBe(false);
  });

  test('short-circuits when the dependency is already installed', async () => {
    const root = tempRoot('stallion-source-depinstalled-');
    const pluginsDir = join(root, 'plugins');
    writePlugin(join(pluginsDir, 'dep-a'), { name: 'dep-a', version: '1' });
    const buildPlugin = vi.fn();
    const { service: sourceService } = service(pluginsDir);

    const result = await sourceService.installDependency(
      { id: 'dep-a' },
      () => {
        throw new Error('registry should not be consulted');
      },
      buildPlugin,
    );

    expect(result).toEqual({ success: true });
    expect(buildPlugin).not.toHaveBeenCalled();
  });
});
