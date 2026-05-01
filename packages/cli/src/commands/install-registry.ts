import { execSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { PLUGINS_DIR, PROJECT_HOME } from './helpers.js';

interface RegistryManifestPlugin {
  id: string;
  source: string;
  displayName?: string;
  version?: string;
  description?: string;
}

interface RegistryManifest {
  plugins: RegistryManifestPlugin[];
}

function getRegistryInstallsPath(): string {
  return join(PROJECT_HOME, 'config', 'registry-installs.json');
}

function readConfiguredRegistryUrl(configPath: string): string | undefined {
  if (!existsSync(configPath)) return undefined;

  try {
    const config = JSON.parse(readFileSync(configPath, 'utf-8'));
    return config.registryUrl;
  } catch {
    return undefined;
  }
}

function saveRegistryUrl(configPath: string, registryUrl: string): void {
  mkdirSync(PROJECT_HOME, { recursive: true });
  let config: Record<string, unknown> = {};
  if (existsSync(configPath)) {
    try {
      config = JSON.parse(readFileSync(configPath, 'utf-8'));
    } catch {}
  }
  config.registryUrl = registryUrl;
  writeFileSync(configPath, JSON.stringify(config, null, 2));
  console.log(`  ✓ Registry URL saved: ${registryUrl}`);
}

function readRegistryInstallAliases(): Record<string, string> {
  const aliasesPath = getRegistryInstallsPath();
  if (!existsSync(aliasesPath)) return {};

  try {
    return JSON.parse(readFileSync(aliasesPath, 'utf-8')) as Record<
      string,
      string
    >;
  } catch {
    return {};
  }
}

function assertRegistryAliasAvailable(
  aliases: Record<string, string>,
  registryId: string,
  pluginName: string,
): void {
  const existingTarget = aliases[registryId];
  if (existingTarget && existingTarget !== pluginName) {
    throw new Error(
      `Registry item '${registryId}' already points to plugin '${existingTarget}', not '${pluginName}'`,
    );
  }

  for (const [existingRegistryId, existingPluginName] of Object.entries(
    aliases,
  )) {
    if (
      existingRegistryId !== registryId &&
      existingPluginName === pluginName
    ) {
      throw new Error(
        `Plugin '${pluginName}' is already linked to registry item '${existingRegistryId}'`,
      );
    }
  }
}

export function recordRegistryInstall(
  registryId: string,
  pluginName: string,
): void {
  if (!registryId || registryId === pluginName) {
    return;
  }

  const aliasesPath = getRegistryInstallsPath();
  mkdirSync(dirname(aliasesPath), { recursive: true });
  const aliases = readRegistryInstallAliases();
  assertRegistryAliasAvailable(aliases, registryId, pluginName);
  aliases[registryId] = pluginName;
  writeFileSync(aliasesPath, JSON.stringify(aliases, null, 2));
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

function assertSupportedRegistrySource(source: string): void {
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

function assertPathInside(root: string, candidate: string): void {
  const rootPath = resolve(root);
  const candidatePath = resolve(candidate);
  if (
    candidatePath !== rootPath &&
    !candidatePath.startsWith(`${rootPath}${sep}`)
  ) {
    throw new Error(`Registry source '${candidate}' escapes the registry root`);
  }
}

function localRegistryRoot(registryUrl: string): string {
  const manifestDir = dirname(resolve(registryUrl));
  return resolve(manifestDir, '..');
}

function normalizeRegistrySource(source: string, registryUrl: string): string {
  assertSupportedRegistrySource(source);

  if (source.startsWith('git@') || source.startsWith('https://')) {
    return source;
  }
  if (registryUrl.startsWith('/') || registryUrl.startsWith('.')) {
    const root = localRegistryRoot(registryUrl);
    const resolvedSource = isAbsolute(source)
      ? resolve(source)
      : resolve(dirname(registryUrl), source);
    assertPathInside(root, resolvedSource);
    return resolvedSource;
  }
  const resolvedSource = new URL(source, registryUrl).toString();
  assertSupportedRegistrySource(resolvedSource);
  return resolvedSource;
}

function parseRegistryManifest(raw: unknown): RegistryManifest {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Malformed registry manifest: expected an object');
  }

  const manifest = raw as { plugins?: unknown };
  if (!Array.isArray(manifest.plugins)) {
    throw new Error('Malformed registry manifest: plugins must be an array');
  }

  const seen = new Set<string>();
  const plugins = manifest.plugins.map((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      throw new Error(
        `Malformed registry manifest: plugins[${index}] must be an object`,
      );
    }
    const plugin = entry as Record<string, unknown>;
    if (typeof plugin.id !== 'string' || !plugin.id.trim()) {
      throw new Error(
        `Malformed registry manifest: plugins[${index}].id must be a string`,
      );
    }
    if (seen.has(plugin.id)) {
      throw new Error(`Duplicate registry plugin id: ${plugin.id}`);
    }
    seen.add(plugin.id);
    if (typeof plugin.source !== 'string' || !plugin.source.trim()) {
      throw new Error(
        `Malformed registry manifest: plugins[${index}].source must be a string`,
      );
    }
    return plugin as unknown as RegistryManifestPlugin;
  });

  return { plugins };
}

async function fetchRegistryManifest(
  registryUrl: string,
): Promise<RegistryManifest> {
  if (registryUrl.startsWith('/') || registryUrl.startsWith('.')) {
    return parseRegistryManifest(
      JSON.parse(readFileSync(registryUrl, 'utf-8')),
    );
  }

  const response = await fetch(registryUrl);
  if (!response.ok) {
    throw new Error(
      `Failed to fetch registry: ${response.status} ${response.statusText}`,
    );
  }
  return parseRegistryManifest(await response.json());
}

function readLocalPluginName(source: string): string | null {
  if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(source)) {
    return null;
  }
  const manifestPath = join(source, 'plugin.json');
  if (!existsSync(manifestPath)) {
    return null;
  }
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as {
      name?: unknown;
    };
    return typeof manifest.name === 'string' ? manifest.name : null;
  } catch {
    return null;
  }
}

export async function resolveRegistryPluginSource(
  id: string | undefined,
): Promise<string> {
  if (!id) {
    throw new Error('registry install requires a plugin id');
  }

  const configPath = join(PROJECT_HOME, 'config.json');
  const registryUrl = readConfiguredRegistryUrl(configPath);
  if (!registryUrl) {
    throw new Error('No registry URL configured');
  }

  const manifest = await fetchRegistryManifest(registryUrl);
  const plugin = manifest.plugins.find((entry) => entry.id === id);
  if (!plugin) {
    throw new Error(`Plugin '${id}' not found in registry`);
  }

  const source = normalizeRegistrySource(plugin.source, registryUrl);
  const pluginName = readLocalPluginName(source);
  if (pluginName) {
    assertRegistryAliasAvailable(readRegistryInstallAliases(), id, pluginName);
  }
  return source;
}

export function showOrSaveRegistry(registryUrl?: string): void {
  const configPath = join(PROJECT_HOME, 'config.json');
  const url = registryUrl || readConfiguredRegistryUrl(configPath);

  if (!url) {
    console.error('No registry URL configured.');
    console.log('  Set one: stallion registry <url>');
    console.log('  Or add "registryUrl" to ~/.stallion-ai/config.json');
    process.exit(1);
  }

  if (registryUrl) {
    saveRegistryUrl(configPath, registryUrl);
    return;
  }

  console.log(`📋 Fetching registry from ${url}...\n`);
  try {
    const manifest =
      url.startsWith('/') || url.startsWith('.')
        ? JSON.parse(readFileSync(url, 'utf-8'))
        : JSON.parse(
            execSync(`curl -sf "${url}"`, {
              encoding: 'utf-8',
              timeout: 15000,
            }),
          );
    const plugins = manifest.plugins || [];

    if (!plugins.length) {
      console.log('Registry is empty.');
      return;
    }

    const installed = new Set<string>();
    const aliases = readRegistryInstallAliases();
    if (existsSync(PLUGINS_DIR)) {
      for (const entry of readdirSync(PLUGINS_DIR, { withFileTypes: true })) {
        if (entry.isDirectory()) installed.add(entry.name);
      }
    }

    console.log('Available Plugins:\n');
    for (const plugin of plugins) {
      const installedPluginName = aliases[plugin.id] || plugin.id;
      const status = installed.has(installedPluginName) ? ' [installed]' : '';
      console.log(
        `  ${plugin.displayName || plugin.id} (${plugin.id}@${plugin.version || '?'})${status}`,
      );
      if (plugin.description) console.log(`    ${plugin.description}`);
    }
    console.log(`\n  Install with: stallion registry install <id>`);
  } catch (error: any) {
    console.error(`Failed to fetch registry: ${error.message}`);
    process.exit(1);
  }
}
