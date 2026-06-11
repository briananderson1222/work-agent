import { dirname } from 'node:path';
import type { PluginManifest } from '@stallion-ai/contracts/plugin';
import { loadPluginProviderEntry } from '../providers/plugin-provider-loading.js';
import {
  recordPluginHealthIssue,
  resetPluginHealth,
} from '../services/plugin-health.js';
import type { Logger } from '../utils/logger.js';

export async function loadPluginProviders(
  pluginsDir: string,
  pluginName: string,
  manifest: PluginManifest,
  logger: Logger,
): Promise<number> {
  resetPluginHealth(pluginName);
  if (!manifest.providers) return 0;

  const { ConfigLoader } = await import('../domain/config-loader.js');
  const configLoader = new ConfigLoader({
    projectHomeDir: dirname(pluginsDir),
  });
  const overrides = await configLoader.loadPluginOverrides();
  const pluginSettings = overrides[pluginName]?.settings || {};

  let loaded = 0;
  for (const provider of manifest.providers) {
    const result = await loadPluginProviderEntry({
      entry: provider,
      pluginName,
      pluginsDir,
      settings: pluginSettings,
    });

    if (result.outcome === 'registered') {
      loaded++;
    } else if (result.outcome === 'factory-error') {
      logger.error('Plugin provider factory threw', {
        plugin: pluginName,
        type: provider.type,
        error: result.error,
      });
      recordPluginHealthIssue(pluginName, {
        stage: 'provider',
        providerType: provider.type,
        message:
          result.error ?? `Provider '${provider.type}' factory threw an error.`,
      });
    } else if (result.outcome === 'invalid-adapter') {
      logger.error('Invalid plugin provider adapter shape', {
        plugin: pluginName,
        type: provider.type,
      });
      recordPluginHealthIssue(pluginName, {
        stage: 'provider',
        providerType: provider.type,
        message: `Provider '${provider.type}' does not match the expected adapter shape (missing required methods or metadata).`,
      });
    } else if (result.outcome === 'error') {
      logger.error('Failed to load provider', {
        plugin: pluginName,
        type: provider.type,
        error: result.error,
      });
      recordPluginHealthIssue(pluginName, {
        stage: 'provider',
        providerType: provider.type,
        message: result.error ?? `Provider '${provider.type}' failed to load.`,
      });
    }
    // 'missing-module' stays silent to preserve the routes path's behavior.
  }

  return loaded;
}
