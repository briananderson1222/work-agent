/**
 * Plugin source acquisition — fetching plugin sources (git clone or local
 * copy), conflict detection against installed plugins, and recursive
 * dependency resolution/install. Extracted from routes/plugin-source.ts so
 * the git side effects run through an injectable {@link GitClient} seam.
 */

import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { PluginManifest } from '@stallion-ai/contracts/plugin';
import type { IAgentRegistryProvider } from '../providers/provider-interfaces.js';
import { errorMessage } from '../utils/error-message.js';
import type { Logger } from '../utils/logger.js';
import { defaultGitClient, type GitClient } from './git-client.js';
import { readPluginManifestFileSync } from './plugin-manifest-loader.js';

export interface PluginGitInfo {
  hash: string;
  branch: string;
  remote?: string;
}

export interface PluginConflict {
  type: string;
  id: string;
  existingSource?: string;
}

export interface ResolvedPluginDependency {
  id: string;
  source?: string;
  status: 'installed' | 'will-install' | 'missing';
  components?: Array<{ type: string; id: string }>;
  git?: PluginGitInfo;
}

export interface PluginSourceServiceDeps {
  pluginsDir: string;
  logger: Logger;
  git?: GitClient;
}

function extractPluginName(source: string): string {
  if (
    source.startsWith('git@') ||
    source.includes('.git') ||
    source.startsWith('https://')
  ) {
    const match = source.split('#')[0].match(/\/([^/]+?)(?:\.git)?$/);
    return match ? match[1] : 'unknown';
  }
  return source.split('/').pop() || 'unknown';
}

function isGitPluginSource(source: string): boolean {
  return (
    source.startsWith('git@') ||
    source.endsWith('.git') ||
    (source.startsWith('https://') &&
      (source.includes('.git') ||
        source.includes('gitlab') ||
        source.includes('github')))
  );
}

function sourceProtocol(source: string): string | null {
  if (source.startsWith('git@')) {
    return null;
  }
  if (process.platform === 'win32' && /^[a-zA-Z]:[\\/]/.test(source)) {
    return null;
  }
  if (!/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(source)) {
    return null;
  }
  try {
    return new URL(source).protocol;
  } catch {
    return null;
  }
}

function assertSupportedPluginSource(source: string): void {
  const protocol = sourceProtocol(source);
  if (!protocol) {
    return;
  }

  if (protocol !== 'https:') {
    throw new Error(`Unsupported plugin source protocol: ${protocol}`);
  }

  if (!isGitPluginSource(source)) {
    throw new Error(
      'Unsupported plugin source URL: registry installs must use a git HTTPS source or a contained local path',
    );
  }
}

/**
 * Acquires plugin sources and resolves/installs their dependencies. All git
 * effects go through the injected {@link GitClient}; filesystem staging uses
 * the same `.preview-*` temp-dir contract as before extraction.
 */
export class PluginSourceService {
  private readonly pluginsDir: string;
  private readonly logger: Logger;
  private readonly git: GitClient;

  constructor(deps: PluginSourceServiceDeps) {
    this.pluginsDir = deps.pluginsDir;
    this.logger = deps.logger;
    this.git = deps.git ?? defaultGitClient;
  }

  async gitInfo(dir: string): Promise<PluginGitInfo | undefined> {
    if (!existsSync(join(dir, '.git'))) return undefined;
    try {
      const hash = await this.git.run(['rev-parse', '--short', 'HEAD'], {
        cwd: dir,
      });
      const branch = await this.git.run(['rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd: dir,
      });
      let remote: string | undefined;
      try {
        const stdout = await this.git.run(['remote', 'get-url', 'origin'], {
          cwd: dir,
        });
        remote = stdout.trim();
      } catch (error) {
        this.logger.debug('Failed to get git remote URL for plugin', { error });
      }
      return { hash: hash.trim(), branch: branch.trim(), remote };
    } catch (error) {
      this.logger.debug('Failed to get git info for plugin', { error });
      return undefined;
    }
  }

  async fetch(
    source: string,
  ): Promise<{ tempDir: string; tempName: string } | { error: string }> {
    try {
      assertSupportedPluginSource(source);
    } catch (error: unknown) {
      return { error: errorMessage(error) };
    }

    const isGit = isGitPluginSource(source);

    const tempName = extractPluginName(source);
    const tempDir = join(this.pluginsDir, `.preview-${tempName}`);

    if (existsSync(tempDir)) rmSync(tempDir, { recursive: true });
    mkdirSync(tempDir, { recursive: true });

    if (isGit) {
      const [url, branch] = source.split('#');
      const cloneArgs = ['clone', '--depth', '1'];
      if (branch) cloneArgs.push('--branch', branch);
      cloneArgs.push(url, tempDir);
      try {
        await this.git.run(cloneArgs, { timeout: 30000 });
      } catch (error) {
        this.logger.debug('Failed to clone with branch, retrying without', {
          error,
        });
        rmSync(tempDir, { recursive: true, force: true });
        mkdirSync(tempDir, { recursive: true });
        try {
          await this.git.run(['clone', '--depth', '1', url, tempDir], {
            timeout: 30000,
          });
        } catch (cloneError: unknown) {
          rmSync(tempDir, { recursive: true, force: true });
          return { error: `Failed to clone: ${errorMessage(cloneError)}` };
        }
      }
    } else {
      if (!existsSync(source)) {
        rmSync(tempDir, { recursive: true });
        return { error: `Source not found: ${source}` };
      }
      if (!existsSync(join(source, 'plugin.json'))) {
        rmSync(tempDir, { recursive: true });
        return { error: 'Not a valid plugin: plugin.json not found' };
      }
      cpSync(source, tempDir, { recursive: true });
    }

    if (!existsSync(join(tempDir, 'plugin.json'))) {
      rmSync(tempDir, { recursive: true, force: true });
      return { error: 'Not a valid plugin: plugin.json not found' };
    }

    return { tempDir, tempName };
  }

  detectConflicts(
    manifest: PluginManifest,
    agentsDir: string,
  ): PluginConflict[] {
    const conflicts: PluginConflict[] = [];

    for (const agent of manifest.agents || []) {
      const slug = `${manifest.name}:${agent.slug}`;
      if (existsSync(join(agentsDir, slug, 'agent.json'))) {
        conflicts.push({
          type: 'agent',
          id: slug,
          existingSource: 'installed',
        });
      }
    }

    if (!manifest.layout) return conflicts;

    for (const entry of readdirSync(this.pluginsDir, {
      withFileTypes: true,
    })) {
      if (!entry.isDirectory()) continue;
      try {
        const installedManifest = readPluginManifestFileSync(
          join(this.pluginsDir, entry.name, 'plugin.json'),
        ) as PluginManifest;
        if (
          installedManifest.name !== manifest.name &&
          installedManifest.layout?.slug === manifest.layout.slug
        ) {
          conflicts.push({
            type: 'layout',
            id: manifest.layout.slug,
            existingSource: installedManifest.name,
          });
        }
      } catch (error) {
        this.logger.debug(
          'Failed to inspect installed plugin for layout conflict',
          {
            plugin: entry.name,
            error,
          },
        );
      }
    }

    return conflicts;
  }

  async resolveDependencies(
    manifest: PluginManifest,
    getAgentRegistryProvider: () => IAgentRegistryProvider,
    seen: Set<string> = new Set(),
  ): Promise<ResolvedPluginDependency[]> {
    const dependencies: ResolvedPluginDependency[] = [];
    if (!manifest.dependencies?.length) return dependencies;

    for (const dependency of manifest.dependencies) {
      if (seen.has(dependency.id)) continue;
      seen.add(dependency.id);

      let depManifest: PluginManifest | null = null;
      let depGit: PluginGitInfo | undefined;
      let status: ResolvedPluginDependency['status'] = 'missing';

      const dependencyDir = join(this.pluginsDir, dependency.id);
      if (existsSync(join(dependencyDir, 'plugin.json'))) {
        status = 'installed';
        try {
          depManifest = readPluginManifestFileSync(
            join(dependencyDir, 'plugin.json'),
          );
        } catch (error) {
          this.logger.debug('Failed to read installed dependency manifest', {
            dep: dependency.id,
            error,
          });
        }
        depGit = await this.gitInfo(dependencyDir);
      } else if (dependency.source) {
        status = 'will-install';
        const result = await this.fetch(dependency.source);
        if (!('error' in result)) {
          try {
            depManifest = readPluginManifestFileSync(
              join(result.tempDir, 'plugin.json'),
            );
          } catch (error) {
            this.logger.debug('Failed to read fetched dependency manifest', {
              dep: dependency.id,
              error,
            });
          }
          depGit = await this.gitInfo(result.tempDir);
          rmSync(result.tempDir, { recursive: true, force: true });
        }
      } else {
        try {
          const available = await getAgentRegistryProvider().listAvailable();
          if (available.find((entry) => entry.id === dependency.id)) {
            status = 'will-install';
          }
        } catch (error) {
          this.logger.debug('Failed to check registry for dependency', {
            dep: dependency.id,
            error,
          });
        }
      }

      const components: Array<{ type: string; id: string }> = [];
      if (depManifest) {
        for (const agent of depManifest.agents || []) {
          components.push({
            type: 'agent',
            id: `${depManifest.name}:${agent.slug}`,
          });
        }
        if (depManifest.layout) {
          components.push({ type: 'layout', id: depManifest.layout.slug });
        }
        for (const provider of depManifest.providers || []) {
          components.push({ type: 'provider', id: provider.type });
        }
      }

      dependencies.push({
        id: dependency.id,
        source: dependency.source,
        status,
        components: components.length ? components : undefined,
        git: depGit,
      });

      if (depManifest) {
        dependencies.push(
          ...(await this.resolveDependencies(
            depManifest,
            getAgentRegistryProvider,
            seen,
          )),
        );
      }
    }

    return dependencies;
  }

  async installDependency(
    dependency: { id: string; source?: string },
    getAgentRegistryProvider: () => IAgentRegistryProvider,
    buildPlugin: (pluginDir: string, name: string) => Promise<void>,
  ): Promise<{ success: boolean; error?: string }> {
    if (existsSync(join(this.pluginsDir, dependency.id, 'plugin.json'))) {
      return { success: true };
    }

    if (dependency.source) {
      const result = await this.fetch(dependency.source);
      if ('error' in result) return { success: false, error: result.error };
      const { tempDir } = result;
      const targetDir = join(this.pluginsDir, dependency.id);
      if (existsSync(targetDir)) rmSync(targetDir, { recursive: true });
      cpSync(tempDir, targetDir, { recursive: true });
      rmSync(tempDir, { recursive: true, force: true });
      await buildPlugin(targetDir, dependency.id);
      try {
        const depManifest = readPluginManifestFileSync(
          join(targetDir, 'plugin.json'),
        ) as PluginManifest;
        for (const transitive of depManifest.dependencies || []) {
          await this.installDependency(
            transitive,
            getAgentRegistryProvider,
            buildPlugin,
          );
        }
      } catch (error) {
        this.logger.debug(
          'Failed to read transitive dependencies after source install',
          { dep: dependency.id, error },
        );
      }
      return { success: true };
    }

    try {
      const registryResult = await getAgentRegistryProvider().install(
        dependency.id,
      );
      if (!registryResult.success) {
        return { success: false, error: registryResult.message };
      }
      const dependencyDir = join(this.pluginsDir, dependency.id);
      if (existsSync(join(dependencyDir, 'plugin.json'))) {
        try {
          const depManifest = readPluginManifestFileSync(
            join(dependencyDir, 'plugin.json'),
          ) as PluginManifest;
          for (const transitive of depManifest.dependencies || []) {
            await this.installDependency(
              transitive,
              getAgentRegistryProvider,
              buildPlugin,
            );
          }
        } catch (error) {
          this.logger.debug(
            'Failed to read transitive dependencies after registry install',
            { dep: dependency.id, error },
          );
        }
      }
      return { success: true };
    } catch (error: unknown) {
      return { success: false, error: errorMessage(error) };
    }
  }
}
