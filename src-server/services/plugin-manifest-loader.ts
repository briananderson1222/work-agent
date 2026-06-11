import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import type { PluginManifest } from '@stallion-ai/contracts/plugin';
import { pluginManifestValidationFailures } from '../telemetry/metrics.js';
import { assertSafeContextText } from './context-safety.js';
import {
  checkSdkCompatibility,
  HOST_SDK_VERSION,
  PluginManifestValidationError,
  validatePluginManifest,
} from './plugin-manifest-schema.js';

export interface ReadPluginManifestOptions {
  /** Receives schema warnings (unknown/legacy fields). Defaults to a deduplicated console.warn. */
  onWarning?: (warning: string) => void;
  /**
   * Throw PluginManifestValidationError when the manifest's sdkVersion is
   * incompatible with this host. Defaults to true (loading paths must stay
   * blocked). Read-only callers (settings, update checks, registry listing)
   * set this to false so installed-but-incompatible plugins remain visible
   * and configurable.
   */
  enforceSdkCompatibility?: boolean;
}

/** Each unique warning is logged once per process to avoid hot-path log spam. */
const emittedWarnings = new Set<string>();

function defaultOnWarning(warning: string): void {
  if (emittedWarnings.has(warning)) return;
  emittedWarnings.add(warning);
  console.warn(warning);
}

export async function readPluginManifestFile(
  manifestPath: string,
  options?: ReadPluginManifestOptions,
): Promise<PluginManifest> {
  const raw = await readFile(manifestPath, 'utf-8');
  return parsePluginManifest(raw, manifestPath, options);
}

export function readPluginManifestFileSync(
  manifestPath: string,
  options?: ReadPluginManifestOptions,
): PluginManifest {
  const raw = readFileSync(manifestPath, 'utf-8');
  return parsePluginManifest(raw, manifestPath, options);
}

function parsePluginManifest(
  raw: string,
  manifestPath: string,
  options?: ReadPluginManifestOptions,
): PluginManifest {
  const source = `${dirname(manifestPath)}/${basename(manifestPath)}`;
  assertSafeContextText(raw, {
    profile: 'hidden-only',
    source: `plugin manifest '${source}'`,
  });

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (error) {
    pluginManifestValidationFailures.add(1, { reason: 'json' });
    throw new PluginManifestValidationError(
      `Plugin manifest '${source}' is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      source,
    );
  }

  let validated: ReturnType<typeof validatePluginManifest>;
  try {
    validated = validatePluginManifest(data, source);
  } catch (error) {
    if (error instanceof PluginManifestValidationError) {
      pluginManifestValidationFailures.add(1, { reason: 'schema' });
    }
    throw error;
  }

  const onWarning = options?.onWarning ?? defaultOnWarning;
  for (const warning of validated.warnings) {
    onWarning(warning);
  }

  const { manifest } = validated;
  const compatibility = checkSdkCompatibility(manifest.sdkVersion);
  if (!compatibility.compatible) {
    if (options?.enforceSdkCompatibility ?? true) {
      pluginManifestValidationFailures.add(1, { reason: 'sdk_version' });
      throw new PluginManifestValidationError(
        `Plugin manifest '${source}' (plugin '${manifest.name}') is incompatible with this Stallion host: ${compatibility.reason}. Upgrade Stallion or install a plugin version built for SDK ${HOST_SDK_VERSION}.`,
        source,
      );
    }
    console.debug(
      `Plugin manifest '${source}' (plugin '${manifest.name}') is incompatible with this Stallion host (${compatibility.reason}); returning manifest for read-only use.`,
    );
    return manifest;
  }
  if (manifest.sdkVersion) {
    console.debug(
      compatibility.reason ??
        `Plugin '${manifest.name}' sdkVersion '${manifest.sdkVersion}' is compatible with host SDK ${HOST_SDK_VERSION}`,
    );
  }

  return manifest;
}
