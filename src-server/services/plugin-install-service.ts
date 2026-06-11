/**
 * Plugin install/uninstall engine and lifecycle service. Extracted from
 * routes/plugin-install-shared.ts (and the business logic of the install and
 * lifecycle routes) so the pipeline is unit-testable without HTTP. The
 * registry-alias file format (`registry-installs.json`) is shared with the
 * CLI and UI state and must not change.
 */

import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { readdir } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import type { RegistryItem } from '@stallion-ai/contracts/catalog';
import type { PluginManifest } from '@stallion-ai/contracts/plugin';
import { copyPluginIntegrations } from '@stallion-ai/shared/parsers';
import type { IPluginRegistryProvider } from '../providers/provider-interfaces.js';
import {
  getAgentRegistryProvider,
  getIntegrationRegistryProvider,
} from '../providers/registry.js';
import {
  pluginHealthEvaluations,
  pluginInstalls,
  pluginUninstalls,
  pluginUpdates,
} from '../telemetry/metrics.js';
import { errorMessage } from '../utils/error-message.js';
import type { Logger } from '../utils/logger.js';
import { isPathInside } from '../utils/path-containment.js';
import { ContextSafetyError } from './context-safety.js';
import {
  defaultExec,
  defaultGitClient,
  type ExecFn,
  type GitClient,
} from './git-client.js';
import { getPluginHealth, type PluginHealth } from './plugin-health.js';
import { loadPluginProviders } from './plugin-loader.js';
import {
  readPluginManifestFile,
  readPluginManifestFileSync,
} from './plugin-manifest-loader.js';
import {
  checkSdkCompatibility,
  HOST_SDK_VERSION,
} from './plugin-manifest-schema.js';
import {
  getPermissionTier,
  getPluginGrants,
  revokeAllGrants,
} from './plugin-permissions.js';
import {
  type PluginConflict,
  type PluginGitInfo,
  PluginSourceService,
  type ResolvedPluginDependency,
} from './plugin-source.js';
import {
  type BlockedPromptFile,
  scanPromptDirDetailed,
} from './prompt-scanner.js';

export interface PluginLifecycleEventBus {
  emit: (event: string, data?: Record<string, unknown>) => void;
}

export interface PluginInstallServiceDeps {
  agentsDir: string;
  eventBus?: PluginLifecycleEventBus;
  logger: Logger;
  pluginsDir: string;
  projectHomeDir: string;
  buildPlugin: (pluginDir: string, name: string) => Promise<void>;
  /** Injectable git seam; defaults to the real git CLI. */
  git?: GitClient;
  /** Injectable exec seam (which/where lookups); defaults to the real exec. */
  exec?: ExecFn;
}

export interface InstalledPluginResult {
  success: true;
  plugin: {
    name: string;
    displayName?: string;
    version: string;
    hasBundle: boolean;
    agents: Array<{ slug: string }>;
  };
  layout?: { slug: string };
  tools: Array<{
    id: string;
    status: 'installed' | 'missing' | 'installed-now';
  }>;
  dependencies: Array<{
    id: string;
    status: string;
    error?: string;
  }>;
  permissions: {
    autoGranted: string[];
    pendingConsent: Array<{ permission: string; tier: string }>;
  };
}

const REGISTRY_INSTALLS_PATH = ['config', 'registry-installs.json'] as const;

function getRegistryInstallsPath(projectHomeDir: string): string {
  return join(projectHomeDir, ...REGISTRY_INSTALLS_PATH);
}

function readRegistryInstallAliases(
  projectHomeDir: string,
): Record<string, string> {
  const aliasesPath = getRegistryInstallsPath(projectHomeDir);
  if (!existsSync(aliasesPath)) {
    return {};
  }

  try {
    return JSON.parse(readFileSync(aliasesPath, 'utf-8')) as Record<
      string,
      string
    >;
  } catch {
    return {};
  }
}

function writeRegistryInstallAliases(
  projectHomeDir: string,
  aliases: Record<string, string>,
): void {
  mkdirSync(join(projectHomeDir, 'config'), { recursive: true });
  writeFileSync(
    getRegistryInstallsPath(projectHomeDir),
    JSON.stringify(aliases, null, 2),
    'utf-8',
  );
}

function assertPluginNameSegment(pluginName: string): void {
  if (
    !pluginName ||
    pluginName === '.' ||
    pluginName === '..' ||
    isAbsolute(pluginName) ||
    pluginName.includes('/') ||
    pluginName.includes('\\')
  ) {
    throw new Error(`Invalid plugin name: ${pluginName || '(empty)'}`);
  }
}

function assertPathInside(
  root: string,
  candidate: string,
  label: string,
): void {
  if (!isPathInside(root, candidate)) {
    throw new Error(`${label} escapes plugin install root`);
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

function assertRegistryInstallTargetAvailable(
  projectHomeDir: string,
  pluginsDir: string,
  registryId: string | undefined,
  pluginName: string,
): void {
  if (!registryId) {
    return;
  }

  const aliases = readRegistryInstallAliases(projectHomeDir);
  assertRegistryAliasAvailable(aliases, registryId, pluginName);

  const pluginDir = join(pluginsDir, pluginName);
  const existingTarget = aliases[registryId];
  if (
    registryId !== pluginName &&
    existingTarget !== pluginName &&
    existsSync(join(pluginDir, 'plugin.json'))
  ) {
    throw new Error(
      `Plugin '${pluginName}' is already installed outside registry item '${registryId}'`,
    );
  }
}

function rememberRegistryInstall(
  projectHomeDir: string,
  registryId: string | undefined,
  pluginName: string,
): void {
  if (!registryId || registryId === pluginName) {
    return;
  }

  const aliases = readRegistryInstallAliases(projectHomeDir);
  assertRegistryAliasAvailable(aliases, registryId, pluginName);
  aliases[registryId] = pluginName;
  writeRegistryInstallAliases(projectHomeDir, aliases);
}

function forgetRegistryInstallsForPlugin(
  projectHomeDir: string,
  pluginName: string,
  explicitRegistryId?: string,
): void {
  const aliases = readRegistryInstallAliases(projectHomeDir);
  let changed = false;

  for (const [registryId, installedPluginName] of Object.entries(aliases)) {
    if (
      registryId === explicitRegistryId ||
      registryId === pluginName ||
      installedPluginName === pluginName
    ) {
      delete aliases[registryId];
      changed = true;
    }
  }

  if (changed) {
    writeRegistryInstallAliases(projectHomeDir, aliases);
  }
}

function resolveInstalledPluginName(
  projectHomeDir: string,
  pluginsDir: string,
  pluginIdOrName: string,
): string | null {
  const directPath = join(pluginsDir, pluginIdOrName, 'plugin.json');
  if (existsSync(directPath)) {
    return pluginIdOrName;
  }

  const aliases = readRegistryInstallAliases(projectHomeDir);
  const aliasTarget = aliases[pluginIdOrName];
  if (aliasTarget && existsSync(join(pluginsDir, aliasTarget, 'plugin.json'))) {
    return aliasTarget;
  }

  return null;
}

async function readManifestForRemoval(
  manifestPath: string,
  fallbackName: string,
  logger: Logger,
): Promise<PluginManifest> {
  try {
    return await readPluginManifestFile(manifestPath);
  } catch (error) {
    if (!(error instanceof ContextSafetyError)) {
      throw error;
    }

    logger.warn('Unsafe plugin manifest encountered during uninstall', {
      manifestPath,
      findings: error.findings,
      source: error.source,
    });

    try {
      return JSON.parse(readFileSync(manifestPath, 'utf-8')) as PluginManifest;
    } catch (parseError) {
      logger.warn('Failed to parse unsafe plugin manifest during uninstall', {
        manifestPath,
        error: errorMessage(parseError),
      });
      return {
        agents: [],
        name: fallbackName,
        version: 'unknown',
      } satisfies PluginManifest;
    }
  }
}

function createSourceService(
  deps: PluginInstallServiceDeps,
): PluginSourceService {
  return new PluginSourceService({
    pluginsDir: deps.pluginsDir,
    logger: deps.logger,
    git: deps.git,
  });
}

export async function installPluginFromSource(
  source: string,
  skip: string[] | undefined,
  deps: PluginInstallServiceDeps,
  options?: { registryId?: string },
): Promise<InstalledPluginResult> {
  const {
    agentsDir,
    buildPlugin,
    eventBus,
    logger,
    pluginsDir,
    projectHomeDir,
  } = deps;
  const exec = deps.exec ?? defaultExec;
  const sourceService = createSourceService(deps);
  const skipSet = new Set<string>(skip || []);

  const result = await sourceService.fetch(source);
  if ('error' in result) {
    throw new Error(result.error);
  }

  const { tempDir, tempName } = result;
  try {
    const manifest = await readPluginManifestFile(join(tempDir, 'plugin.json'));
    const pluginName = manifest.name || tempName;
    assertPluginNameSegment(pluginName);
    const pluginDir = join(pluginsDir, pluginName);
    assertPathInside(pluginsDir, pluginDir, 'Plugin install target');
    assertRegistryInstallTargetAvailable(
      projectHomeDir,
      pluginsDir,
      options?.registryId,
      pluginName,
    );

    const dependencyResults: InstalledPluginResult['dependencies'] = [];
    for (const dependency of manifest.dependencies || []) {
      const dependencyResult = await sourceService.installDependency(
        dependency,
        getAgentRegistryProvider,
        buildPlugin,
      );
      dependencyResults.push({
        id: dependency.id,
        status: dependencyResult.success ? 'installed' : 'failed',
        error: dependencyResult.error,
      });
    }

    if (existsSync(pluginDir) && pluginDir !== tempDir) {
      rmSync(pluginDir, { recursive: true, force: true });
    }
    if (tempDir !== pluginDir) {
      cpSync(tempDir, pluginDir, { recursive: true });
    }

    if (manifest.agents) {
      mkdirSync(agentsDir, { recursive: true });
      for (const agent of manifest.agents) {
        const slug = `${pluginName}:${agent.slug}`;
        if (skipSet.has(`agent:${slug}`)) continue;
        const sourceDir = join(pluginDir, 'agents', agent.slug);
        if (existsSync(sourceDir)) {
          cpSync(sourceDir, join(agentsDir, slug), { recursive: true });
        }
      }
    }

    let installedLayoutSlug: string | null = null;
    if (manifest.layout && !skipSet.has(`layout:${manifest.layout.slug}`)) {
      const layoutSource = join(pluginDir, manifest.layout.source);
      if (existsSync(layoutSource)) {
        installedLayoutSlug = manifest.layout.slug;
      }
    }

    if (manifest.prompts?.source) {
      const promptsDir = join(pluginDir, manifest.prompts.source);
      const scanned = scanPromptDirDetailed(promptsDir, pluginName);
      if (scanned.blockedFiles.length > 0) {
        throw new ContextSafetyError({
          blocked: true,
          findings: scanned.blockedFiles.flatMap((entry) => entry.findings),
          source: `plugin '${pluginName}' prompt files`,
        });
      }
      if (scanned.prompts.length > 0) {
        const { PromptService } = await import('./prompt-service.js');
        new PromptService().registerPluginPrompts(scanned.prompts);
        logger.info(
          `Registered ${scanned.prompts.length} prompts from ${pluginName}`,
        );
      }
    }

    await buildPlugin(pluginDir, pluginName);

    const copiedIntegrations = copyPluginIntegrations(
      pluginDir,
      join(projectHomeDir, 'integrations'),
    );
    for (const integrationId of copiedIntegrations) {
      logger.info(`Copied tool config: ${integrationId}`);
    }

    for (const integrationId of copiedIntegrations) {
      try {
        const definitionPath = join(
          projectHomeDir,
          'integrations',
          integrationId,
          'integration.json',
        );
        if (!existsSync(definitionPath)) continue;
        const definition = JSON.parse(readFileSync(definitionPath, 'utf-8'));
        if (!definition.command) continue;

        try {
          await exec(process.platform === 'win32' ? 'where' : 'which', [
            definition.command,
          ]);
          continue;
        } catch (error) {
          logger.debug('Command not found, will attempt auto-install', {
            command: definition.command,
            error,
          });
        }

        const registry = getIntegrationRegistryProvider();
        if (registry.installByCommand) {
          const installResult = await registry.installByCommand(
            definition.command,
          );
          logger.info(
            `Auto-install ${definition.command}: ${installResult.success ? 'ok' : installResult.message}`,
          );
        }
      } catch (error: unknown) {
        logger.warn(`Failed to auto-install command for ${integrationId}`, {
          error: errorMessage(error),
        });
      }
    }

    if (manifest.providers) {
      const activeProviders = manifest.providers.filter(
        (provider) => !skipSet.has(`provider:${provider.type}`),
      );
      if (activeProviders.length > 0) {
        await loadPluginProviders(
          pluginsDir,
          pluginName,
          { ...manifest, providers: activeProviders },
          logger,
        );
      }
    }

    const toolsDir = join(projectHomeDir, 'integrations');
    const requiredTools = (manifest.integrations?.required || []).filter(
      (toolId: string) => !skipSet.has(`tool:${toolId}`),
    );
    const toolResults: InstalledPluginResult['tools'] = [];

    for (const toolId of requiredTools) {
      if (existsSync(join(toolsDir, toolId, 'integration.json'))) {
        toolResults.push({ id: toolId, status: 'installed' });
        continue;
      }

      try {
        const registry = getIntegrationRegistryProvider();
        const installResult = await registry.install(toolId);
        const toolDef = installResult.success
          ? await registry.getToolDef(toolId)
          : null;
        if (toolDef) {
          const toolDir = join(toolsDir, toolId);
          mkdirSync(toolDir, { recursive: true });
          writeFileSync(
            join(toolDir, 'integration.json'),
            JSON.stringify(toolDef, null, 2),
          );
        }
        toolResults.push({
          id: toolId,
          status: installResult.success ? 'installed-now' : 'missing',
        });
      } catch (error) {
        logger.debug('Failed to install required tool', { toolId, error });
        toolResults.push({ id: toolId, status: 'missing' });
      }
    }

    const { autoGranted, pendingConsent } = (
      await import('./plugin-permissions.js')
    ).processInstallPermissions(
      projectHomeDir,
      pluginName,
      manifest.permissions || [],
    );

    eventBus?.emit('plugins:installed', {
      name: pluginName,
      agents:
        manifest.agents?.map((agent) => `${pluginName}:${agent.slug}`) || [],
    });
    rememberRegistryInstall(projectHomeDir, options?.registryId, pluginName);
    pluginInstalls.add(1, { plugin: pluginName });

    return {
      success: true,
      plugin: {
        name: pluginName,
        displayName: manifest.displayName,
        version: manifest.version,
        hasBundle: existsSync(join(pluginDir, 'dist', 'bundle.js')),
        agents: (manifest.agents || []).map((agent) => ({
          slug: `${pluginName}:${agent.slug}`,
        })),
      },
      layout: installedLayoutSlug ? { slug: installedLayoutSlug } : undefined,
      tools: toolResults,
      dependencies: dependencyResults,
      permissions: { autoGranted, pendingConsent },
    };
  } finally {
    if (
      tempDir.startsWith(join(pluginsDir, '.preview-')) &&
      existsSync(tempDir)
    ) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  }
}

export async function uninstallInstalledPlugin(
  name: string,
  deps: PluginInstallServiceDeps,
): Promise<{ success: true }> {
  const { agentsDir, eventBus, logger, pluginsDir, projectHomeDir } = deps;
  const installedPluginName =
    resolveInstalledPluginName(projectHomeDir, pluginsDir, name) || name;
  const pluginDir = join(pluginsDir, installedPluginName);

  if (!existsSync(pluginDir)) {
    throw new Error('Plugin not found');
  }

  const manifest = await readManifestForRemoval(
    join(pluginDir, 'plugin.json'),
    installedPluginName,
    logger,
  );

  if (manifest.agents) {
    for (const agent of manifest.agents) {
      const agentJson = join(
        agentsDir,
        `${manifest.name || name}:${agent.slug}`,
        'agent.json',
      );
      if (existsSync(agentJson)) {
        rmSync(agentJson, { force: true });
      }
    }
  }

  revokeAllGrants(projectHomeDir, manifest.name || name);
  rmSync(pluginDir, { recursive: true, force: true });
  forgetRegistryInstallsForPlugin(
    projectHomeDir,
    manifest.name || installedPluginName,
    name,
  );
  eventBus?.emit('plugins:removed', { name: manifest.name || name });
  pluginUninstalls.add(1, { plugin: manifest.name || name });
  logger.info('Plugin removed', { plugin: manifest.name || name });
  return { success: true };
}

export async function resolvePluginRegistrySource(
  id: string,
): Promise<string | null> {
  const entries = (
    await import('../providers/registry.js')
  ).getPluginRegistryProviders() as Array<{
    provider: IPluginRegistryProvider & {
      resolveSource?: (pluginId: string) => Promise<string | null>;
      listAvailable?: () => Promise<RegistryItem[]>;
    };
  }>;

  for (const entry of entries) {
    if (entry.provider.resolveSource) {
      const resolved = await entry.provider.resolveSource(id);
      if (resolved) return resolved;
    }
    if (entry.provider.listAvailable) {
      const items = await entry.provider.listAvailable();
      const match = items.find((item) => item.id === id);
      if (match?.source) return match.source;
    }
  }

  return null;
}

export async function readRegistryPluginAvailability() {
  const entries = (
    await import('../providers/registry.js')
  ).getPluginRegistryProviders();

  const [availableGroups, installedGroups] = await Promise.all([
    Promise.all(
      entries.map(async (entry) => {
        const items = await entry.provider.listAvailable();
        return items.map((item) => ({ ...item, source: entry.source }));
      }),
    ),
    Promise.all(entries.map(async (entry) => entry.provider.listInstalled())),
  ]);

  const installedIds = new Set(
    installedGroups.flat().map((item) => String(item.id)),
  );

  return availableGroups.flat().map((item) => ({
    ...item,
    installed: installedIds.has(String(item.id)),
  }));
}

export interface PluginPreviewComponent {
  type: string;
  id: string;
  detail?: string;
  conflict?: PluginConflict;
}

export type PluginPreviewResult =
  | {
      valid: false;
      error: string;
      /** Present when prompt files were blocked by the context-safety scan. */
      blockedFindings?: BlockedPromptFile[];
    }
  | {
      valid: true;
      manifest: PluginManifest;
      components: PluginPreviewComponent[];
      conflicts: PluginConflict[];
      dependencies: ResolvedPluginDependency[];
      git: PluginGitInfo | undefined;
    };

export interface InstalledPluginListEntry {
  name: string;
  displayName?: string;
  version: string;
  description?: string;
  hasBundle: boolean;
  hasSettings: boolean;
  layout?: PluginManifest['layout'];
  agents?: PluginManifest['agents'];
  providers?: PluginManifest['providers'];
  links?: PluginManifest['links'];
  git?: PluginGitInfo;
  permissions: {
    declared: string[];
    granted: string[];
    missing: Array<{ permission: string; tier: string }>;
  };
  health: PluginHealth;
}

export interface PluginUpdateAvailability {
  name: string;
  currentVersion: string;
  latestVersion: string;
  source: string;
}

export type PluginUpdateResult =
  | { status: 'not-found' }
  | { status: 'registry-failed'; error: string }
  | { status: 'updated'; plugin: { name?: string; version?: string } };

/**
 * Entry point for plugin lifecycle operations. Routes validate input, call
 * this service, and map results to HTTP responses.
 */
export class PluginInstallService {
  private readonly deps: PluginInstallServiceDeps;
  private readonly source: PluginSourceService;
  private readonly git: GitClient;

  constructor(deps: PluginInstallServiceDeps) {
    this.deps = deps;
    this.git = deps.git ?? defaultGitClient;
    this.source = new PluginSourceService({
      pluginsDir: deps.pluginsDir,
      logger: deps.logger,
      git: this.git,
    });
  }

  install(
    source: string,
    skip: string[] | undefined,
    options?: { registryId?: string },
  ): Promise<InstalledPluginResult> {
    return installPluginFromSource(source, skip, this.deps, options);
  }

  uninstall(name: string): Promise<{ success: true }> {
    return uninstallInstalledPlugin(name, this.deps);
  }

  /** Whether a plugin directory with this exact name exists. */
  isInstalledDir(name: string): boolean {
    return existsSync(join(this.deps.pluginsDir, name));
  }

  async preview(source: string): Promise<PluginPreviewResult> {
    const { agentsDir, projectHomeDir } = this.deps;
    const result = await this.source.fetch(source);
    if ('error' in result) {
      return { valid: false, error: result.error };
    }

    const { tempDir } = result;
    try {
      const manifest = await readPluginManifestFile(
        join(tempDir, 'plugin.json'),
      );
      const promptScan =
        manifest.prompts?.source != null
          ? scanPromptDirDetailed(
              join(tempDir, manifest.prompts.source),
              manifest.name,
            )
          : null;
      if (promptScan && promptScan.blockedFiles.length > 0) {
        return {
          valid: false,
          error: `Blocked potentially unsafe context in prompt files for plugin '${manifest.name}'.`,
          blockedFindings: promptScan.blockedFiles,
        };
      }
      const conflicts = this.source.detectConflicts(manifest, agentsDir);
      const components: PluginPreviewComponent[] = [];

      for (const agent of manifest.agents || []) {
        const slug = `${manifest.name}:${agent.slug}`;
        const conflict = conflicts.find(
          (entry) => entry.type === 'agent' && entry.id === slug,
        );
        components.push({
          type: 'agent',
          id: slug,
          detail: agent.source,
          conflict,
        });
      }

      if (manifest.layout) {
        const conflict = conflicts.find(
          (entry) =>
            entry.type === 'layout' && entry.id === manifest.layout?.slug,
        );
        components.push({
          type: 'layout',
          id: manifest.layout.slug,
          detail: manifest.layout.source,
          conflict,
        });
      }

      for (const provider of manifest.providers || []) {
        components.push({
          type: 'provider',
          id: provider.type,
          detail: provider.module,
        });
      }

      for (const toolId of manifest.integrations?.required || []) {
        const installed = existsSync(
          join(projectHomeDir, 'integrations', toolId, 'integration.json'),
        );
        components.push({
          type: 'tool',
          id: toolId,
          detail: installed ? 'already installed' : 'will install',
        });
      }

      const dependencies = await this.source.resolveDependencies(
        manifest,
        getAgentRegistryProvider,
      );
      const git = await this.source.gitInfo(tempDir);

      return {
        valid: true,
        manifest,
        components,
        conflicts,
        dependencies,
        git,
      };
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  }

  async listInstalled(): Promise<InstalledPluginListEntry[]> {
    const { logger, pluginsDir, projectHomeDir } = this.deps;
    if (!existsSync(pluginsDir)) return [];

    const entries = await readdir(pluginsDir, { withFileTypes: true });
    const plugins: InstalledPluginListEntry[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const manifestPath = join(pluginsDir, entry.name, 'plugin.json');
      if (!existsSync(manifestPath)) continue;

      try {
        // Read-only listing: keep incompatible plugins visible so their
        // health can explain why they are not loading.
        const manifest = await readPluginManifestFile(manifestPath, {
          enforceSdkCompatibility: false,
        });
        const bundlePath = join(pluginsDir, entry.name, 'dist', 'bundle.js');
        const pluginDir = join(pluginsDir, entry.name);
        const git = await this.source.gitInfo(pluginDir);
        const declared = manifest.permissions || [];
        const granted = getPluginGrants(projectHomeDir, manifest.name);
        const missing = declared
          .filter((permission: string) => !granted.includes(permission))
          .map((permission: string) => ({
            permission,
            tier: getPermissionTier(permission),
          }));
        const compatibility = checkSdkCompatibility(manifest.sdkVersion);
        const health = getPluginHealth(manifest.name, {
          incompatibleReason: compatibility.compatible
            ? undefined
            : `Plugin '${manifest.name}' ${compatibility.reason}. Upgrade Stallion or install a plugin version built for SDK ${HOST_SDK_VERSION}.`,
        });
        pluginHealthEvaluations.add(1, {
          plugin: manifest.name,
          status: health.status,
        });

        plugins.push({
          name: manifest.name,
          displayName: manifest.displayName,
          version: manifest.version,
          description: manifest.description,
          hasBundle: existsSync(bundlePath),
          hasSettings:
            Array.isArray(manifest.settings) && manifest.settings.length > 0,
          layout: manifest.layout,
          agents: manifest.agents,
          providers: manifest.providers,
          links: manifest.links,
          git,
          permissions: { declared, granted, missing },
          health,
        });
      } catch (error: unknown) {
        logger.error('Failed to read plugin manifest', {
          plugin: entry.name,
          error: errorMessage(error),
        });
        // Surface the broken install instead of hiding it from the listing.
        const health: PluginHealth = {
          status: 'error',
          errors: [{ stage: 'manifest', message: errorMessage(error) }],
        };
        pluginHealthEvaluations.add(1, {
          plugin: entry.name,
          status: health.status,
        });
        plugins.push({
          name: entry.name,
          displayName: entry.name,
          version: 'unknown',
          description: undefined,
          hasBundle: false,
          hasSettings: false,
          layout: undefined,
          agents: undefined,
          providers: undefined,
          links: undefined,
          git: undefined,
          permissions: { declared: [], granted: [], missing: [] },
          health,
        });
      }
    }

    return plugins;
  }

  async checkForUpdates(): Promise<PluginUpdateAvailability[]> {
    const { logger, pluginsDir } = this.deps;
    const updates: PluginUpdateAvailability[] = [];

    try {
      if (existsSync(pluginsDir)) {
        const entries = readdirSync(pluginsDir, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isDirectory()) continue;
          const dir = join(pluginsDir, entry.name);
          const gitDir = join(dir, '.git');
          const manifestPath = join(dir, 'plugin.json');
          if (!existsSync(gitDir) || !existsSync(manifestPath)) continue;

          try {
            await this.git.run(['fetch', '--quiet'], {
              cwd: dir,
              timeout: 10000,
            });
            const behind = await this.git.run(
              ['rev-list', '--count', 'HEAD..@{u}'],
              { cwd: dir },
            );
            if (parseInt(behind.trim(), 10) > 0) {
              // Read-only: an incompatible plugin should still surface its
              // available update (the update may restore compatibility).
              const manifest = readPluginManifestFileSync(manifestPath, {
                enforceSdkCompatibility: false,
              });
              const commitsBehind = behind.trim();
              updates.push({
                name: entry.name,
                currentVersion: manifest.version || 'unknown',
                latestVersion: `${commitsBehind} commit${commitsBehind === '1' ? '' : 's'} behind`,
                source: 'git',
              });
            }
          } catch (error) {
            logger.debug('Failed to check git updates for plugin', {
              plugin: entry.name,
              error,
            });
          }
        }
      }

      try {
        const registryProvider = getAgentRegistryProvider();
        const [available, installed] = await Promise.all([
          registryProvider.listAvailable(),
          registryProvider.listInstalled(),
        ]);
        for (const installedPlugin of installed) {
          if (updates.some((update) => update.name === installedPlugin.id)) {
            continue;
          }
          const availablePlugin = available.find(
            (plugin) => plugin.id === installedPlugin.id,
          );
          if (
            availablePlugin?.version &&
            availablePlugin.version !== installedPlugin.version
          ) {
            updates.push({
              name: installedPlugin.id,
              currentVersion: installedPlugin.version || 'unknown',
              latestVersion: availablePlugin.version,
              source: 'registry',
            });
          }
        }
      } catch (error) {
        logger.debug('Failed to check registry for plugin updates', { error });
      }

      return updates;
    } catch (error: unknown) {
      logger.error('Failed to check for updates', {
        error: errorMessage(error),
      });
      return [];
    }
  }

  async update(name: string): Promise<PluginUpdateResult> {
    const { buildPlugin, eventBus, logger, pluginsDir, projectHomeDir } =
      this.deps;
    const pluginDir = join(pluginsDir, name);

    if (!existsSync(pluginDir)) {
      return { status: 'not-found' };
    }

    const gitDir = join(pluginDir, '.git');
    if (existsSync(gitDir)) {
      await this.git.run(['pull', '--ff-only'], {
        cwd: pluginDir,
        timeout: 30000,
      });
    } else {
      const registryProvider = getAgentRegistryProvider();
      const result = await registryProvider.install(name);
      if (!result.success) {
        return { status: 'registry-failed', error: result.message };
      }
    }

    const manifestPath = join(pluginDir, 'plugin.json');
    const manifest = await readPluginManifestFile(manifestPath);

    await buildPlugin(pluginDir, name);
    copyPluginIntegrations(pluginDir, join(projectHomeDir, 'integrations'));

    if (manifest.providers?.length) {
      await loadPluginProviders(
        pluginsDir,
        manifest.name || name,
        manifest,
        logger,
      );
    }

    eventBus?.emit('plugins:updated', { name, version: manifest.version });
    pluginUpdates.add(1, { plugin: name });

    return {
      status: 'updated',
      plugin: { name: manifest.name, version: manifest.version },
    };
  }

  async reloadProviders(): Promise<{ loaded: number }> {
    const { logger, pluginsDir, projectHomeDir } = this.deps;
    if (!existsSync(pluginsDir)) {
      return { loaded: 0 };
    }

    const { clearPluginProviders } = await import('../providers/registry.js');
    const { resolvePluginProviders } = await import('../providers/resolver.js');
    const { ConfigLoader } = await import('../domain/config-loader.js');

    const configLoader = new ConfigLoader({ projectHomeDir });
    const overrides = await configLoader.loadPluginOverrides();

    clearPluginProviders();
    const { resolved, conflicts } = resolvePluginProviders(
      pluginsDir,
      overrides,
    );

    for (const conflict of conflicts) {
      logger.warn('Provider conflict on reload', {
        type: conflict.type,
        candidates: conflict.candidates,
      });
    }

    let loaded = 0;
    for (const entry of resolved) {
      loaded += await loadPluginProviders(
        pluginsDir,
        entry.pluginName,
        {
          providers: [{ type: entry.type, module: entry.module }],
          displayName: entry.pluginName,
        } as PluginManifest,
        logger,
      );
    }

    return { loaded };
  }
}
