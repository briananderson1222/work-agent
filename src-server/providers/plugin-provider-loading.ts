/**
 * Shared plugin provider-entry loading.
 *
 * Single implementation of "resolve module path → import → instantiate →
 * register by provider type" used by both the runtime startup loader
 * (src-server/runtime/runtime-plugin-loader.ts) and the routes loader
 * (src-server/routes/plugin-loader.ts). Callers own logging and error
 * presentation; this module reports structured outcomes and records the
 * `stallion.plugin.provider_loads` metric.
 */

import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pluginProviderLoads } from '../telemetry/metrics.js';
import { isPathInside } from '../utils/path-containment.js';
import type { ProviderAdapterShape } from './adapter-shape.js';
import type {
  IAgentRegistryProvider,
  IAuthProvider,
  IBrandingProvider,
  IIntegrationRegistryProvider,
  IPluginRegistryProvider,
  ISettingsProvider,
  IUserDirectoryProvider,
  IUserIdentityProvider,
} from './provider-interfaces.js';

export interface PluginProviderEntrySpec {
  type: string;
  module: string;
  layout?: string;
}

export type ProviderEntryOutcome =
  | 'registered'
  | 'missing-module'
  | 'invalid-adapter'
  | 'factory-error'
  | 'error';

export interface ProviderEntryResult {
  outcome: ProviderEntryOutcome;
  /** How the provider was registered when outcome is 'registered'. */
  via?: 'json-manifest' | 'module';
  error?: string;
}

const JSON_REGISTRY_TYPES = new Set([
  'agentRegistry',
  'integrationRegistry',
  'pluginRegistry',
]);

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function loadPluginProviderEntry(options: {
  pluginsDir: string;
  pluginName: string;
  entry: PluginProviderEntrySpec;
  /** Plugin settings passed to factory functions (routes path). Omit to invoke factories without arguments (runtime path). */
  settings?: Record<string, unknown>;
}): Promise<ProviderEntryResult> {
  const { pluginsDir, pluginName, entry, settings } = options;

  const record = (result: ProviderEntryResult): ProviderEntryResult => {
    pluginProviderLoads.add(1, {
      outcome: result.outcome,
      plugin: pluginName,
      type: entry.type,
    });
    return result;
  };

  const pluginDir = join(pluginsDir, pluginName);
  const modulePath = join(pluginDir, entry.module);
  if (!isPathInside(pluginDir, modulePath)) {
    return record({
      error: 'module path escapes plugin directory',
      outcome: 'error',
    });
  }
  if (!existsSync(modulePath)) {
    return record({ outcome: 'missing-module' });
  }

  const {
    registerProvider,
    registerProviderAdapter,
    registerBrandingProvider,
    registerSettingsProvider,
    registerAuthProvider,
    registerUserIdentityProvider,
    registerUserDirectoryProvider,
    registerAgentRegistryProvider,
    registerIntegrationRegistryProvider,
    registerPluginRegistryProvider,
  } = await import('./registry.js');

  try {
    if (modulePath.endsWith('.json') && JSON_REGISTRY_TYPES.has(entry.type)) {
      const { JsonManifestRegistryProvider } = await import(
        './json-manifest-registry.js'
      );
      const instance = new JsonManifestRegistryProvider(
        modulePath,
        dirname(pluginsDir),
      );
      if (entry.type === 'agentRegistry') {
        registerAgentRegistryProvider(instance);
      } else if (entry.type === 'pluginRegistry') {
        registerPluginRegistryProvider(instance, pluginName);
      } else {
        registerIntegrationRegistryProvider(instance);
      }
      return record({ outcome: 'registered', via: 'json-manifest' });
    }

    const fileUrl = `file://${modulePath}?t=${Date.now()}`;
    const mod = await import(fileUrl);
    const factory = mod.default || mod;
    let instance: unknown;
    try {
      instance =
        typeof factory === 'function'
          ? settings !== undefined
            ? factory(settings)
            : factory()
          : factory;
    } catch (factoryError: unknown) {
      return record({
        error: toErrorMessage(factoryError),
        outcome: 'factory-error',
      });
    }

    if (entry.type === 'providerAdapter') {
      if (!isProviderAdapterShape(instance)) {
        return record({ outcome: 'invalid-adapter' });
      }
      registerProviderAdapter(instance);
    } else if (entry.type === 'auth') {
      registerAuthProvider(instance as IAuthProvider);
    } else if (entry.type === 'userIdentity') {
      registerUserIdentityProvider(instance as IUserIdentityProvider);
    } else if (entry.type === 'userDirectory') {
      registerUserDirectoryProvider(instance as IUserDirectoryProvider);
    } else if (entry.type === 'agentRegistry') {
      registerAgentRegistryProvider(instance as IAgentRegistryProvider);
    } else if (entry.type === 'integrationRegistry') {
      registerIntegrationRegistryProvider(
        instance as IIntegrationRegistryProvider,
      );
    } else if (entry.type === 'pluginRegistry') {
      registerPluginRegistryProvider(
        instance as IPluginRegistryProvider,
        pluginName,
      );
    } else if (entry.type === 'branding') {
      registerBrandingProvider(instance as IBrandingProvider);
    } else if (entry.type === 'settings') {
      registerSettingsProvider(instance as ISettingsProvider);
    } else {
      registerProvider(entry.type, instance, {
        layout: entry.layout,
        source: pluginName,
      });
    }

    return record({ outcome: 'registered', via: 'module' });
  } catch (error: unknown) {
    return record({ error: toErrorMessage(error), outcome: 'error' });
  }
}

export function isProviderAdapterShape(
  value: unknown,
): value is ProviderAdapterShape {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<ProviderAdapterShape>;
  const metadata = candidate.metadata as
    | ProviderAdapterShape['metadata']
    | undefined;
  const requiredMethods: Array<keyof ProviderAdapterShape> = [
    'startSession',
    'sendTurn',
    'interruptTurn',
    'respondToRequest',
    'stopSession',
    'listSessions',
    'hasSession',
    'stopAll',
    'streamEvents',
  ];
  return (
    typeof candidate.provider === 'string' &&
    !!metadata &&
    typeof metadata.displayName === 'string' &&
    typeof metadata.description === 'string' &&
    Array.isArray(metadata.capabilities) &&
    requiredMethods.every((method) => typeof candidate[method] === 'function')
  );
}
