/**
 * Zod validation for plugin.json manifests.
 *
 * The canonical TypeScript shape stays in `@stallion-ai/contracts/plugin`
 * (the contracts package must not depend on zod). This module mirrors that
 * interface as a runtime schema:
 * - Required fields (`name`, `version`) and consumed structures (providers,
 *   prompts, layouts, settings, ...) fail validation with actionable errors.
 * - Unknown top-level fields are tolerated for forward compatibility and
 *   surfaced as warnings, with explicit deprecation messages for the legacy
 *   pre-`providers` manifest format (`id`, `providerTypes`, `clientBundle`,
 *   `config`, `toolbarActions`).
 */

import type { PluginManifest } from '@stallion-ai/contracts/plugin';
import { z } from 'zod';

/**
 * Host SDK version plugins are checked against (`sdkVersion` manifest field).
 * Must match `packages/sdk/package.json` — guarded by a unit test.
 */
export const HOST_SDK_VERSION = '0.4.0';

const layoutRefSchema = z
  .object({
    slug: z.string().min(1),
    source: z.string().min(1),
  })
  .passthrough();

const providerEntrySchema = z
  .object({
    type: z.string().min(1),
    module: z.string().min(1),
    layout: z.string().min(1).optional(),
  })
  .passthrough();

const settingOptionSchema = z.union([
  z.string(),
  z.object({ label: z.string(), value: z.string() }).passthrough(),
]);

const settingFieldSchema = z
  .object({
    key: z.string().min(1),
    label: z.string().min(1),
    type: z.string().min(1),
    description: z.string().optional(),
    default: z.union([z.string(), z.number(), z.boolean()]).optional(),
    options: z.array(settingOptionSchema).optional(),
    secret: z.boolean().optional(),
    required: z.boolean().optional(),
  })
  .passthrough();

export const pluginManifestSchema = z
  .object({
    name: z.string().min(1),
    version: z.string().min(1),
    sdkVersion: z.string().min(1).optional(),
    displayName: z.string().optional(),
    description: z.string().optional(),
    entrypoint: z.string().optional(),
    serverModule: z.string().optional(),
    build: z.string().optional(),
    capabilities: z.array(z.string()).optional(),
    permissions: z.array(z.string()).optional(),
    links: z.unknown().optional(),
    agents: z
      .array(
        z
          .object({ slug: z.string().min(1), source: z.string().min(1) })
          .passthrough(),
      )
      .optional(),
    layout: layoutRefSchema.optional(),
    layouts: z.array(layoutRefSchema).optional(),
    providers: z.array(providerEntrySchema).optional(),
    integrations: z
      .union([
        z.object({ required: z.array(z.string()).optional() }).passthrough(),
        z.array(z.string()),
      ])
      .optional(),
    tools: z
      .object({ required: z.array(z.string()).optional() })
      .passthrough()
      .optional(),
    dependencies: z
      .array(
        z
          .object({ id: z.string().min(1), source: z.string().optional() })
          .passthrough(),
      )
      .optional(),
    knowledge: z
      .object({
        namespaces: z.array(z.object({ id: z.string().min(1) }).passthrough()),
      })
      .passthrough()
      .optional(),
    prompts: z
      .object({ source: z.string().min(1) })
      .passthrough()
      .optional(),
    skills: z.array(z.string()).optional(),
    settings: z.array(settingFieldSchema).optional(),
  })
  .passthrough();

const KNOWN_MANIFEST_KEYS = new Set(Object.keys(pluginManifestSchema.shape));

/** Legacy (pre-`providers`) manifest fields with migration hints. */
const LEGACY_MANIFEST_KEYS: Record<string, string> = {
  clientBundle: "use 'entrypoint' (built to dist/ by the plugin build) instead",
  config: "use 'settings' (PluginSettingField[]) instead",
  id: "use 'name' as the unique plugin identifier instead",
  providerTypes: "declare 'providers' entries instead",
  toolbarActions: 'this field is no longer consumed by the host',
};

export class PluginManifestValidationError extends Error {
  readonly source: string;

  constructor(message: string, source: string) {
    super(message);
    this.name = 'PluginManifestValidationError';
    this.source = source;
  }
}

export interface ValidatedPluginManifest {
  manifest: PluginManifest;
  warnings: string[];
}

/**
 * Validate parsed plugin.json data.
 *
 * @param data parsed JSON value
 * @param source human-readable origin (manifest path) used in messages
 * @throws PluginManifestValidationError with field-level detail on failure
 */
export function validatePluginManifest(
  data: unknown,
  source: string,
): ValidatedPluginManifest {
  const result = pluginManifestSchema.safeParse(data);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => {
        const path = issue.path.length ? issue.path.join('.') : '(root)';
        return `${path}: ${issue.message}`;
      })
      .join('; ');
    const name =
      data && typeof data === 'object' && 'name' in data
        ? ` (plugin '${String((data as Record<string, unknown>).name)}')`
        : '';
    throw new PluginManifestValidationError(
      `Invalid plugin manifest '${source}'${name}: ${detail}`,
      source,
    );
  }

  const warnings: string[] = [];
  for (const key of Object.keys(result.data)) {
    if (KNOWN_MANIFEST_KEYS.has(key)) continue;
    const legacyHint = LEGACY_MANIFEST_KEYS[key];
    warnings.push(
      legacyHint
        ? `Plugin manifest '${source}' uses deprecated legacy field '${key}' — ${legacyHint}`
        : `Plugin manifest '${source}' has unknown field '${key}' — ignored (forward compatibility)`,
    );
  }

  return { manifest: result.data as PluginManifest, warnings };
}

/** Extract the major version from a tolerant semver-ish string ("^1.2.0", ">=2", "1.x", "v3.0.0"). */
export function parseMajorVersion(version: string): number | null {
  const match = /\d+/.exec(version);
  return match ? Number.parseInt(match[0], 10) : null;
}

export interface SdkCompatibility {
  compatible: boolean;
  reason?: string;
}

/**
 * Check a manifest `sdkVersion` against the host SDK version.
 * Missing or unparseable values are treated as compatible (tolerant);
 * a required major version greater than the host's is incompatible.
 */
export function checkSdkCompatibility(
  sdkVersion: string | undefined,
  hostVersion: string = HOST_SDK_VERSION,
): SdkCompatibility {
  if (!sdkVersion) return { compatible: true };
  const requiredMajor = parseMajorVersion(sdkVersion);
  if (requiredMajor === null) {
    return {
      compatible: true,
      reason: `sdkVersion '${sdkVersion}' is not a recognizable semver value — skipping compatibility check`,
    };
  }
  const hostMajor = parseMajorVersion(hostVersion) ?? 0;
  if (requiredMajor > hostMajor) {
    return {
      compatible: false,
      reason: `requires Stallion SDK major version ${requiredMajor} (sdkVersion '${sdkVersion}') but the host SDK is ${hostVersion}`,
    };
  }
  return { compatible: true };
}
