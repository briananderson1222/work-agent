import { randomUUID } from 'node:crypto';
import { BUILTIN_KNOWLEDGE_NAMESPACES } from '@stallion-ai/contracts/knowledge';
import { UsageAggregator } from '../analytics/usage-aggregator.js';
import {
  onboardingProjectSeed,
  startupDefaultSelection,
} from '../telemetry/metrics.js';

const DEFAULT_OLLAMA_BASE_URL = 'http://localhost:11434';

export const SEED_PROJECT_SLUG = 'welcome';
export const SEED_LAYOUT_SLUG = 'chat';

interface RuntimeStartupLogger {
  info: (message: string, meta?: Record<string, unknown>) => void;
  debug: (message: string, meta?: Record<string, unknown>) => void;
}

interface RuntimeStartupStorageAdapter {
  listProjects(): Array<{ slug: string }>;
  listProviderConnections(): any[];
  saveProviderConnection(connection: any): void;
  saveProject(config: any): void;
  saveLayout(projectSlug: string, config: any): void;
}

interface RuntimeStartupConfigLoader {
  loadPluginOverrides(): Promise<Record<string, any>>;
}

interface RuntimeStartupSkillService {
  discoverSkills(projectHomeDir: string, projectSlug?: string): Promise<void>;
}

interface RuntimeStartupContext {
  projectHomeDir: string;
  appConfig: {
    disableDefaultSkillRegistries?: boolean;
    region?: string;
  };
  storageAdapter: RuntimeStartupStorageAdapter;
  configLoader: RuntimeStartupConfigLoader;
  skillService: RuntimeStartupSkillService;
  logger: RuntimeStartupLogger;
  timers: NodeJS.Timeout[];
  createUsageAggregator?: (projectHomeDir: string) => UsageAggregator;
  setIntervalImpl?: typeof setInterval;
  runStartupMigrations?: (projectHomeDir: string) => Promise<void>;
  checkBedrockCredentials?: () => Promise<boolean>;
  checkOllamaAvailability?: () => Promise<boolean>;
  registerSkillRegistryProvider?: (provider: any) => void;
  createDefaultSkillRegistryProvider?: () => Promise<any>;
}

export async function checkOllamaAvailability(): Promise<boolean> {
  try {
    const response = await fetch(`${DEFAULT_OLLAMA_BASE_URL}/api/tags`);
    return response.ok;
  } catch {
    return false;
  }
}

export function getActiveRuntimeProjectSlug(
  storageAdapter: Pick<RuntimeStartupStorageAdapter, 'listProjects'>,
): string | undefined {
  return storageAdapter.listProjects()[0]?.slug;
}

export function shouldRegisterRuntimeDefaultSkillRegistry(
  disableDefaultSkillRegistries: boolean | undefined,
  pluginOverrides: Record<string, any>,
): boolean {
  const pluginDisabled =
    pluginOverrides['aws-internal']?.settings?.disableDefaultSkillRegistries;
  return !disableDefaultSkillRegistries && !pluginDisabled;
}

export function initializeRuntimeUsageAggregator(
  projectHomeDir: string,
  timers: NodeJS.Timeout[],
  logger: RuntimeStartupLogger,
  createUsageAggregator: (projectHomeDir: string) => UsageAggregator = (
    homeDir,
  ) => new UsageAggregator(homeDir),
  setIntervalImpl: typeof setInterval = setInterval,
): UsageAggregator {
  const usageAggregator = createUsageAggregator(projectHomeDir);
  logger.debug('Usage aggregator initialized');
  usageAggregator.fullRescan().catch(() => {});
  timers.push(
    setIntervalImpl(
      () => {
        usageAggregator.fullRescan().catch(() => {});
      },
      30 * 60 * 1000,
    ),
  );
  return usageAggregator;
}

export async function seedRuntimeDefaultProviderConnection(
  context: Pick<
    RuntimeStartupContext,
    'storageAdapter' | 'appConfig' | 'logger'
  > & {
    checkBedrockCredentials?: () => Promise<boolean>;
    checkOllamaAvailability?: () => Promise<boolean>;
  },
): Promise<void> {
  const existingProviders = context.storageAdapter.listProviderConnections();
  if (
    existingProviders.some((connection) =>
      connection.capabilities?.includes?.('llm'),
    )
  ) {
    startupDefaultSelection.add(1, {
      selected_provider: 'existing',
      selected_runtime: 'provider-managed',
      fallback: false,
      reason: 'existing_llm_provider',
    });
    return;
  }

  try {
    const hasOllama = await (context.checkOllamaAvailability?.() ?? false);
    if (hasOllama) {
      context.storageAdapter.saveProviderConnection({
        id: randomUUID(),
        type: 'ollama',
        name: 'Ollama',
        config: { baseUrl: DEFAULT_OLLAMA_BASE_URL },
        enabled: true,
        capabilities: ['llm', 'embedding'],
      });
      context.logger.info('Seeded default Ollama provider connection');
      startupDefaultSelection.add(1, {
        selected_provider: 'ollama',
        selected_runtime: 'provider-managed',
        fallback: false,
        reason: 'ollama_detected',
      });
      return;
    }
  } catch (error) {
    context.logger.debug('Failed to check Ollama availability for seeding', {
      error,
    });
    startupDefaultSelection.add(1, {
      selected_provider: 'none',
      selected_runtime: 'provider-managed',
      fallback: false,
      reason: 'ollama_detection_error',
    });
  }

  try {
    const hasCreds = await (context.checkBedrockCredentials?.() ?? false);
    if (!hasCreds) {
      startupDefaultSelection.add(1, {
        selected_provider: 'none',
        selected_runtime: 'provider-managed',
        fallback: false,
        reason: 'no_detected_provider',
      });
      return;
    }

    context.storageAdapter.saveProviderConnection({
      id: randomUUID(),
      type: 'bedrock',
      name: 'Amazon Bedrock',
      config: context.appConfig.region
        ? { region: context.appConfig.region }
        : {},
      enabled: true,
      capabilities: ['llm'],
    });
    context.logger.info('Seeded default Bedrock provider connection');
    startupDefaultSelection.add(1, {
      selected_provider: 'bedrock',
      selected_runtime: 'provider-managed',
      fallback: true,
      reason: 'bedrock_credentials_detected',
    });
  } catch (error) {
    context.logger.debug('Failed to check Bedrock credentials for seeding', {
      error,
    });
    startupDefaultSelection.add(1, {
      selected_provider: 'none',
      selected_runtime: 'provider-managed',
      fallback: false,
      reason: 'bedrock_detection_error',
    });
  }
}

/**
 * First-boot chat seed: when no projects exist at all, create one project with
 * a single chat layout bound to the virtual `default` agent so a fresh install
 * lands in a usable chat instead of a project-creation form.
 *
 * Idempotent by construction — it only fires when zero projects exist, so it
 * can never duplicate itself or overwrite a user project. The `default` agent
 * is addressable before materialization (the enriched agents route serves a
 * virtual spec for it), so the layout binding is safe on a clean home.
 */
export function seedRuntimeDefaultProject(context: {
  storageAdapter: Pick<
    RuntimeStartupStorageAdapter,
    'listProjects' | 'saveProject' | 'saveLayout'
  >;
  logger: RuntimeStartupLogger;
}): void {
  const existingProjects = context.storageAdapter.listProjects();
  if (existingProjects.length > 0) {
    onboardingProjectSeed.add(1, {
      outcome: 'skipped',
      reason: 'projects_exist',
    });
    return;
  }

  const now = new Date().toISOString();
  try {
    context.storageAdapter.saveProject({
      id: randomUUID(),
      name: 'Get Started',
      slug: SEED_PROJECT_SLUG,
      icon: '💬',
      description:
        'Chat with the built-in Stallion agent. Add a working directory or more layouts whenever you need them.',
      knowledgeNamespaces: [...BUILTIN_KNOWLEDGE_NAMESPACES],
      createdAt: now,
      updatedAt: now,
    });
    context.storageAdapter.saveLayout(SEED_PROJECT_SLUG, {
      id: randomUUID(),
      projectSlug: SEED_PROJECT_SLUG,
      type: 'chat',
      name: 'Chat',
      slug: SEED_LAYOUT_SLUG,
      icon: '💬',
      description: 'Talk to the Stallion agent.',
      config: { defaultAgent: 'default' },
      createdAt: now,
      updatedAt: now,
    });
    context.logger.info('Seeded default chat project for first boot', {
      project: SEED_PROJECT_SLUG,
      layout: SEED_LAYOUT_SLUG,
    });
    onboardingProjectSeed.add(1, {
      outcome: 'seeded',
      reason: 'no_projects',
    });
  } catch (error) {
    context.logger.debug('Failed to seed default chat project', { error });
    onboardingProjectSeed.add(1, {
      outcome: 'error',
      reason: 'seed_failure',
    });
  }
}

export async function prepareRuntimeStartup(
  context: RuntimeStartupContext,
): Promise<UsageAggregator> {
  const activeProject = getActiveRuntimeProjectSlug(context.storageAdapter);
  const overrides = await context.configLoader.loadPluginOverrides();

  if (
    shouldRegisterRuntimeDefaultSkillRegistry(
      context.appConfig.disableDefaultSkillRegistries,
      overrides,
    )
  ) {
    const provider = await context.createDefaultSkillRegistryProvider?.();
    if (provider) {
      context.registerSkillRegistryProvider?.(provider);
    }
  }

  await context.skillService.discoverSkills(
    context.projectHomeDir,
    activeProject,
  );

  const usageAggregator = initializeRuntimeUsageAggregator(
    context.projectHomeDir,
    context.timers,
    context.logger,
    context.createUsageAggregator,
    context.setIntervalImpl,
  );

  await context.runStartupMigrations?.(context.projectHomeDir);
  await seedRuntimeDefaultProviderConnection(context);
  seedRuntimeDefaultProject(context);

  return usageAggregator;
}
