import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isContextSafetyError } from '../services/context-safety.js';
import { readPluginManifestFileSync } from '../services/plugin-manifest-loader.js';
import { PluginManifestValidationError } from '../services/plugin-manifest-schema.js';
import { scanPromptDirDetailed } from '../services/prompt-scanner.js';
import { isPathInside } from '../utils/path-containment.js';

interface RuntimeLogger {
  info: (message: string, meta?: Record<string, unknown>) => void;
  warn: (message: string, meta?: Record<string, unknown>) => void;
  error: (message: string, meta?: Record<string, unknown>) => void;
}

interface RuntimePluginLoaderContext {
  logger: RuntimeLogger;
  projectHomeDir: string;
  loadPluginOverrides: () => Promise<any>;
}

export async function loadRuntimePluginPrompts(
  context: Pick<RuntimePluginLoaderContext, 'logger' | 'projectHomeDir'>,
): Promise<void> {
  const pluginsDir = join(context.projectHomeDir, 'plugins');
  if (!existsSync(pluginsDir)) return;

  const { PromptService } = await import('../services/prompt-service.js');
  const promptService = new PromptService();

  for (const name of readdirSync(pluginsDir)) {
    const manifestPath = join(pluginsDir, name, 'plugin.json');
    if (!existsSync(manifestPath)) {
      continue;
    }
    try {
      const manifest = readPluginManifestFileSync(manifestPath);
      if (!manifest.prompts?.source) {
        continue;
      }
      const pluginDir = join(pluginsDir, name);
      const promptsDir = join(pluginDir, manifest.prompts.source);
      if (!isPathInside(pluginDir, promptsDir)) {
        context.logger.warn(
          'Skipped plugin prompts: prompts.source escapes plugin directory',
          {
            plugin: name,
            source: manifest.prompts.source,
          },
        );
        continue;
      }
      const scannedPrompts = scanPromptDirDetailed(promptsDir, name);
      if (scannedPrompts.blockedFiles.length > 0) {
        context.logger.warn('Skipped unsafe plugin prompt files', {
          blockedFiles: scannedPrompts.blockedFiles.map((entry) => entry.file),
          plugin: name,
        });
      }
      if (scannedPrompts.prompts.length > 0) {
        promptService.registerPluginPrompts(scannedPrompts.prompts);
      }
    } catch (error) {
      if (isContextSafetyError(error)) {
        context.logger.warn(
          'Skipped unsafe plugin manifest during prompt load',
          {
            error: error.message,
            plugin: name,
          },
        );
      } else if (error instanceof PluginManifestValidationError) {
        context.logger.warn(
          'Skipped invalid plugin manifest during prompt load',
          {
            error: error.message,
            plugin: name,
          },
        );
      }
    }
  }
}

export async function loadRuntimePluginProviders(
  context: RuntimePluginLoaderContext,
): Promise<void> {
  const pluginsDir = join(context.projectHomeDir, 'plugins');
  if (!existsSync(pluginsDir)) return;

  const { resolvePluginProviders } = await import('../providers/resolver.js');
  const { loadPluginProviderEntry } = await import(
    '../providers/plugin-provider-loading.js'
  );
  const { clearPluginProviders } = await import('../providers/registry.js');
  const { recordPluginHealthIssue, resetAllPluginHealth } = await import(
    '../services/plugin-health.js'
  );

  clearPluginProviders();
  resetAllPluginHealth();
  const overrides = await context.loadPluginOverrides();
  const { resolved, conflicts } = resolvePluginProviders(pluginsDir, overrides);

  for (const conflict of conflicts) {
    context.logger.warn(
      'Provider conflict — multiple plugins provide singleton type',
      {
        type: conflict.type,
        layout: conflict.layout,
        candidates: conflict.candidates,
      },
    );
  }

  for (const entry of resolved) {
    const result = await loadPluginProviderEntry({
      entry,
      pluginName: entry.pluginName,
      pluginsDir,
    });

    if (result.outcome === 'missing-module') {
      context.logger.warn('Plugin provider module not found', {
        plugin: entry.pluginName,
        module: entry.module,
      });
      recordPluginHealthIssue(entry.pluginName, {
        stage: 'provider',
        providerType: entry.type,
        message: `Provider module '${entry.module}' was not found — reinstall or rebuild the plugin.`,
      });
    } else if (result.outcome === 'invalid-adapter') {
      context.logger.error('Invalid plugin provider adapter shape', {
        plugin: entry.pluginName,
        type: entry.type,
      });
      recordPluginHealthIssue(entry.pluginName, {
        stage: 'provider',
        providerType: entry.type,
        message: `Provider '${entry.type}' does not match the expected adapter shape (missing required methods or metadata).`,
      });
    } else if (result.outcome === 'registered') {
      context.logger.info(
        result.via === 'json-manifest'
          ? 'Registered plugin provider (JSON manifest)'
          : 'Registered plugin provider',
        {
          plugin: entry.pluginName,
          type: entry.type,
        },
      );
    } else {
      context.logger.error('Failed to load plugin provider', {
        plugin: entry.pluginName,
        type: entry.type,
        error: result.error,
      });
      recordPluginHealthIssue(entry.pluginName, {
        stage: 'provider',
        providerType: entry.type,
        message: result.error ?? `Provider '${entry.type}' failed to load.`,
      });
    }
  }
}
