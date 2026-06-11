/**
 * Plugin configuration service — settings (manifest schema + override
 * values), provider enable/disable overrides, and the git-backed changelog
 * read. Extracted from routes/plugin-config-routes.ts so the override
 * round-trips and changelog parsing are unit-testable without HTTP.
 */

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  PluginManifest,
  PluginOverrideConfig,
} from '@stallion-ai/contracts/plugin';
import { pluginSettingsUpdates } from '../telemetry/metrics.js';
import { errorMessage } from '../utils/error-message.js';
import { defaultGitClient, type GitClient } from './git-client.js';
import { readPluginManifestFileSync } from './plugin-manifest-loader.js';

export interface PluginConfigEventBus {
  emit: (event: string, data?: Record<string, unknown>) => void;
}

export interface PluginConfigServiceDeps {
  pluginsDir: string;
  projectHomeDir: string;
  eventBus?: PluginConfigEventBus;
  git?: GitClient;
}

export interface PluginChangelogEntry {
  hash: string;
  short: string;
  subject: string;
  author: string;
  date: string;
}

export type PluginChangelogResult =
  | { entries: []; source: 'local' }
  | {
      entries: PluginChangelogEntry[];
      source: 'git';
      changelog?: string | null;
      error?: string;
    };

export interface PluginSettingsResult {
  schema: NonNullable<PluginManifest['settings']>;
  values: Record<string, unknown>;
}

export interface PluginProviderEntry {
  type: string;
  module: string;
  layout: string | null;
  enabled: boolean;
}

export class PluginConfigService {
  private readonly pluginsDir: string;
  private readonly projectHomeDir: string;
  private readonly eventBus?: PluginConfigEventBus;
  private readonly git: GitClient;

  constructor(deps: PluginConfigServiceDeps) {
    this.pluginsDir = deps.pluginsDir;
    this.projectHomeDir = deps.projectHomeDir;
    this.eventBus = deps.eventBus;
    this.git = deps.git ?? defaultGitClient;
  }

  private async loadConfigLoader() {
    const { ConfigLoader } = await import('../domain/config-loader.js');
    return new ConfigLoader({ projectHomeDir: this.projectHomeDir });
  }

  /** Whether the plugin's manifest exists (route 404 guard). */
  hasManifest(name: string): boolean {
    return existsSync(join(this.pluginsDir, name, 'plugin.json'));
  }

  /** Whether the plugin directory exists (route 404 guard). */
  hasPluginDir(name: string): boolean {
    return existsSync(join(this.pluginsDir, name));
  }

  /**
   * Settings schema from the manifest merged with persisted override values.
   * Read-only: incompatible plugins must stay configurable.
   */
  async getSettings(name: string): Promise<PluginSettingsResult> {
    const manifestPath = join(this.pluginsDir, name, 'plugin.json');
    const manifest = readPluginManifestFileSync(manifestPath, {
      enforceSdkCompatibility: false,
    });
    const schema = manifest.settings || [];

    const configLoader = await this.loadConfigLoader();
    const overrides = await configLoader.loadPluginOverrides();
    const values = overrides[manifest.name || name]?.settings || {};

    const merged: Record<string, unknown> = {};
    for (const field of schema) {
      merged[field.key] = values[field.key] ?? field.default ?? null;
    }

    return { schema, values: merged };
  }

  async saveSettings(
    name: string,
    settings: PluginOverrideConfig['settings'] | undefined,
  ): Promise<void> {
    const configLoader = await this.loadConfigLoader();
    const overrides = await configLoader.loadPluginOverrides();

    if (!overrides[name]) {
      overrides[name] = {};
    }
    overrides[name].settings = settings || {};
    await configLoader.savePluginOverrides(overrides);
    pluginSettingsUpdates.add(1, { plugin: name });
    this.eventBus?.emit('plugins:settings-changed', { name, settings });
  }

  /** Last 20 git commits (`%H|%h|%s|%an|%aI`) plus CHANGELOG.md if present. */
  async getChangelog(name: string): Promise<PluginChangelogResult> {
    const pluginDir = join(this.pluginsDir, name);
    const isGit = existsSync(join(pluginDir, '.git'));
    if (!isGit) {
      return { entries: [], source: 'local' };
    }

    try {
      const stdout = await this.git.run(
        [
          'log',
          '--oneline',
          '--no-decorate',
          '-20',
          '--format=%H|%h|%s|%an|%aI',
        ],
        { cwd: pluginDir },
      );

      const entries = stdout
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const [hash, short, subject, author, date] = line.split('|');
          return { hash, short, subject, author, date };
        });

      const changelogPath = join(pluginDir, 'CHANGELOG.md');
      const changelog = existsSync(changelogPath)
        ? await readFile(changelogPath, 'utf-8')
        : null;

      return { entries, source: 'git', changelog };
    } catch (error: unknown) {
      return { entries: [], source: 'git', error: errorMessage(error) };
    }
  }

  /**
   * Manifest providers with their enabled state from overrides.
   * Read-only: incompatible plugins must stay visible.
   */
  async getProviders(name: string): Promise<PluginProviderEntry[]> {
    const manifestPath = join(this.pluginsDir, name, 'plugin.json');
    const manifest = readPluginManifestFileSync(manifestPath, {
      enforceSdkCompatibility: false,
    });
    const configLoader = await this.loadConfigLoader();
    const overrides = await configLoader.loadPluginOverrides();
    const disabled = overrides[manifest.name || name]?.disabled ?? [];

    return (manifest.providers || []).map((provider) => ({
      type: provider.type,
      module: provider.module,
      layout: provider.layout ?? null,
      enabled: !disabled.includes(provider.type),
    }));
  }

  async getOverrides(name: string): Promise<PluginOverrideConfig> {
    const configLoader = await this.loadConfigLoader();
    const overrides = await configLoader.loadPluginOverrides();
    return overrides[name] ?? {};
  }

  async saveOverrides(name: string, disabled: string[]): Promise<void> {
    const configLoader = await this.loadConfigLoader();
    const overrides = await configLoader.loadPluginOverrides();
    overrides[name] = { disabled };
    await configLoader.savePluginOverrides(overrides);
  }
}
