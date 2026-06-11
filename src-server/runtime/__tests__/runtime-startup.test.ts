import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  getActiveRuntimeProjectSlug,
  initializeRuntimeUsageAggregator,
  prepareRuntimeStartup,
  SEED_LAYOUT_SLUG,
  SEED_PROJECT_SLUG,
  seedRuntimeDefaultProject,
  seedRuntimeDefaultProviderConnection,
  shouldRegisterRuntimeDefaultSkillRegistry,
} from '../runtime-startup.js';

describe('getActiveRuntimeProjectSlug', () => {
  test('returns the first configured project slug', () => {
    expect(
      getActiveRuntimeProjectSlug({
        listProjects: () => [{ slug: 'project-a' }, { slug: 'project-b' }],
      } as any),
    ).toBe('project-a');
  });
});

describe('shouldRegisterRuntimeDefaultSkillRegistry', () => {
  test('honors app config and plugin overrides', () => {
    expect(shouldRegisterRuntimeDefaultSkillRegistry(false, {})).toBe(true);
    expect(shouldRegisterRuntimeDefaultSkillRegistry(true, {})).toBe(false);
    expect(
      shouldRegisterRuntimeDefaultSkillRegistry(false, {
        'aws-internal': {
          settings: { disableDefaultSkillRegistries: true },
        },
      }),
    ).toBe(false);
  });
});

describe('initializeRuntimeUsageAggregator', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('runs an immediate rescan and schedules a recurring rescan', async () => {
    const timers: NodeJS.Timeout[] = [];
    const logger = { info: vi.fn(), debug: vi.fn() };
    const fullRescan = vi.fn(async () => {});
    const usageAggregator = { fullRescan } as any;

    const result = initializeRuntimeUsageAggregator(
      '/tmp/project',
      timers,
      logger,
      () => usageAggregator,
    );

    expect(result).toBe(usageAggregator);
    expect(fullRescan).toHaveBeenCalledTimes(1);
    expect(timers).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
    expect(fullRescan).toHaveBeenCalledTimes(2);
  });
});

describe('seedRuntimeDefaultProviderConnection', () => {
  test('still seeds a default llm provider when only non-llm providers exist', async () => {
    const storageAdapter = {
      listProviderConnections: vi.fn(() => [
        {
          id: 'lancedb-builtin',
          type: 'lancedb',
          enabled: true,
          capabilities: ['vectordb'],
        },
      ]),
      saveProviderConnection: vi.fn(),
    };
    const logger = { info: vi.fn(), debug: vi.fn() };

    await seedRuntimeDefaultProviderConnection({
      storageAdapter: storageAdapter as any,
      appConfig: {},
      logger,
      checkOllamaAvailability: async () => true,
      checkBedrockCredentials: async () => true,
    });

    expect(storageAdapter.saveProviderConnection).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'ollama',
      }),
    );
  });

  test('seeds ollama when no providers exist and a local runtime is reachable', async () => {
    const storageAdapter = {
      listProviderConnections: vi.fn(() => []),
      saveProviderConnection: vi.fn(),
    };
    const logger = { info: vi.fn(), debug: vi.fn() };

    await seedRuntimeDefaultProviderConnection({
      storageAdapter: storageAdapter as any,
      appConfig: {},
      logger,
      checkOllamaAvailability: async () => true,
      checkBedrockCredentials: async () => true,
    });

    expect(storageAdapter.saveProviderConnection).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'ollama',
        config: { baseUrl: 'http://localhost:11434' },
        capabilities: ['llm', 'embedding'],
      }),
    );
    expect(logger.info).toHaveBeenCalledWith(
      'Seeded default Ollama provider connection',
    );
  });

  test('does not reseed when an enabled llm provider already exists', async () => {
    const storageAdapter = {
      listProviderConnections: vi.fn(() => [
        {
          id: 'ollama-local',
          type: 'ollama',
          enabled: true,
          capabilities: ['llm', 'embedding'],
        },
      ]),
      saveProviderConnection: vi.fn(),
    };
    const logger = { info: vi.fn(), debug: vi.fn() };

    await seedRuntimeDefaultProviderConnection({
      storageAdapter: storageAdapter as any,
      appConfig: {},
      logger,
      checkOllamaAvailability: async () => true,
      checkBedrockCredentials: async () => true,
    });

    expect(storageAdapter.saveProviderConnection).not.toHaveBeenCalled();
  });

  test('falls back to bedrock when ollama is unavailable and credentials are available', async () => {
    const storageAdapter = {
      listProviderConnections: vi.fn(() => []),
      saveProviderConnection: vi.fn(),
    };
    const logger = { info: vi.fn(), debug: vi.fn() };

    await seedRuntimeDefaultProviderConnection({
      storageAdapter: storageAdapter as any,
      appConfig: { region: 'us-west-2' },
      logger,
      checkOllamaAvailability: async () => false,
      checkBedrockCredentials: async () => true,
    });

    expect(storageAdapter.saveProviderConnection).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'bedrock',
        config: { region: 'us-west-2' },
      }),
    );
    expect(logger.info).toHaveBeenCalledWith(
      'Seeded default Bedrock provider connection',
    );
  });

  test('seeds bedrock without a region override when region is unset', async () => {
    const storageAdapter = {
      listProviderConnections: vi.fn(() => []),
      saveProviderConnection: vi.fn(),
    };
    const logger = { info: vi.fn(), debug: vi.fn() };

    await seedRuntimeDefaultProviderConnection({
      storageAdapter: storageAdapter as any,
      appConfig: {},
      logger,
      checkOllamaAvailability: async () => false,
      checkBedrockCredentials: async () => true,
    });

    expect(storageAdapter.saveProviderConnection).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'bedrock',
        config: {},
      }),
    );
  });
});

describe('seedRuntimeDefaultProject', () => {
  function createProjectStorage() {
    const projects: Array<{ slug: string }> = [];
    const layouts: Array<{ projectSlug: string; config: any }> = [];
    return {
      projects,
      layouts,
      adapter: {
        listProjects: vi.fn(() => projects),
        saveProject: vi.fn((config: any) => {
          projects.push(config);
        }),
        saveLayout: vi.fn((projectSlug: string, config: any) => {
          layouts.push({ projectSlug, config });
        }),
      },
    };
  }

  test('seeds one chat project bound to the default agent when no projects exist', () => {
    const storage = createProjectStorage();
    const logger = { info: vi.fn(), debug: vi.fn() };

    seedRuntimeDefaultProject({
      storageAdapter: storage.adapter,
      logger,
    });

    expect(storage.adapter.saveProject).toHaveBeenCalledTimes(1);
    expect(storage.projects[0]).toEqual(
      expect.objectContaining({
        slug: SEED_PROJECT_SLUG,
        name: 'Get Started',
      }),
    );
    expect(storage.projects[0].workingDirectory).toBeUndefined();
    expect(storage.adapter.saveLayout).toHaveBeenCalledTimes(1);
    expect(storage.layouts[0]).toEqual({
      projectSlug: SEED_PROJECT_SLUG,
      config: expect.objectContaining({
        slug: SEED_LAYOUT_SLUG,
        type: 'chat',
        projectSlug: SEED_PROJECT_SLUG,
        config: { defaultAgent: 'default' },
      }),
    });
    expect(logger.info).toHaveBeenCalledWith(
      'Seeded default chat project for first boot',
      { project: SEED_PROJECT_SLUG, layout: SEED_LAYOUT_SLUG },
    );
  });

  test('is idempotent — a second boot does not duplicate the seed', () => {
    const storage = createProjectStorage();
    const logger = { info: vi.fn(), debug: vi.fn() };

    seedRuntimeDefaultProject({ storageAdapter: storage.adapter, logger });
    seedRuntimeDefaultProject({ storageAdapter: storage.adapter, logger });

    expect(storage.adapter.saveProject).toHaveBeenCalledTimes(1);
    expect(storage.adapter.saveLayout).toHaveBeenCalledTimes(1);
    expect(storage.projects).toHaveLength(1);
  });

  test('never seeds when a user project already exists', () => {
    const storage = createProjectStorage();
    storage.projects.push({ slug: 'my-existing-project' });
    const logger = { info: vi.fn(), debug: vi.fn() };

    seedRuntimeDefaultProject({ storageAdapter: storage.adapter, logger });

    expect(storage.adapter.saveProject).not.toHaveBeenCalled();
    expect(storage.adapter.saveLayout).not.toHaveBeenCalled();
  });

  test('logs instead of throwing when the seed write fails', () => {
    const logger = { info: vi.fn(), debug: vi.fn() };

    expect(() =>
      seedRuntimeDefaultProject({
        storageAdapter: {
          listProjects: () => [],
          saveProject: () => {
            throw new Error('disk full');
          },
          saveLayout: vi.fn(),
        },
        logger,
      }),
    ).not.toThrow();
    expect(logger.debug).toHaveBeenCalledWith(
      'Failed to seed default chat project',
      { error: expect.any(Error) },
    );
  });
});

describe('prepareRuntimeStartup', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('discovers skills, optionally registers the default skill registry, and returns usage aggregation', async () => {
    const timers: NodeJS.Timeout[] = [];
    const storageAdapter = {
      listProjects: vi.fn(() => [{ slug: 'project-a' }]),
      listProviderConnections: vi.fn(() => [{ id: 'existing' }]),
      saveProviderConnection: vi.fn(),
    };
    const configLoader = {
      loadPluginOverrides: vi.fn(async () => ({})),
    };
    const skillService = {
      discoverSkills: vi.fn(async () => {}),
    };
    const logger = { info: vi.fn(), debug: vi.fn() };
    const provider = { id: 'default-skill-provider' };
    const registerSkillRegistryProvider = vi.fn();
    const runStartupMigrations = vi.fn(async () => {});
    const fullRescan = vi.fn(async () => {});
    const usageAggregator = { fullRescan } as any;

    const result = await prepareRuntimeStartup({
      projectHomeDir: '/tmp/project',
      appConfig: { region: 'us-west-2' },
      storageAdapter: storageAdapter as any,
      configLoader,
      skillService,
      logger,
      timers,
      createUsageAggregator: () => usageAggregator,
      runStartupMigrations,
      createDefaultSkillRegistryProvider: async () => provider,
      registerSkillRegistryProvider,
    });

    expect(skillService.discoverSkills).toHaveBeenCalledWith(
      '/tmp/project',
      'project-a',
    );
    expect(registerSkillRegistryProvider).toHaveBeenCalledWith(provider);
    expect(runStartupMigrations).toHaveBeenCalledWith('/tmp/project');
    expect(result).toBe(usageAggregator);
    expect(timers).toHaveLength(1);
  });

  test('seeds an llm provider after migrations add only vectordb providers', async () => {
    const timers: NodeJS.Timeout[] = [];
    const providerConnections: Array<{
      id: string;
      type: string;
      enabled: boolean;
      capabilities: string[];
    }> = [];
    const storageAdapter = {
      listProjects: vi.fn(() => [{ slug: 'project-a' }]),
      listProviderConnections: vi.fn(() => providerConnections),
      saveProviderConnection: vi.fn((connection) => {
        providerConnections.push(connection);
      }),
    };
    const configLoader = {
      loadPluginOverrides: vi.fn(async () => ({})),
    };
    const skillService = {
      discoverSkills: vi.fn(async () => {}),
    };
    const logger = { info: vi.fn(), debug: vi.fn() };
    const runStartupMigrations = vi.fn(async () => {
      providerConnections.push({
        id: 'lancedb-builtin',
        type: 'lancedb',
        enabled: true,
        capabilities: ['vectordb'],
      });
    });

    await prepareRuntimeStartup({
      projectHomeDir: '/tmp/project',
      appConfig: {},
      storageAdapter: storageAdapter as any,
      configLoader,
      skillService,
      logger,
      timers,
      runStartupMigrations,
      checkOllamaAvailability: async () => true,
      createUsageAggregator: () =>
        ({ fullRescan: vi.fn(async () => {}) }) as any,
    });

    expect(storageAdapter.saveProviderConnection).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'ollama',
      }),
    );
  });

  test('seeds the first-boot chat project when migrations leave zero projects', async () => {
    const timers: NodeJS.Timeout[] = [];
    const projects: Array<{ slug: string }> = [];
    const storageAdapter = {
      listProjects: vi.fn(() => projects),
      listProviderConnections: vi.fn(() => [{ id: 'existing' }]),
      saveProviderConnection: vi.fn(),
      saveProject: vi.fn((config: any) => {
        projects.push(config);
      }),
      saveLayout: vi.fn(),
    };

    await prepareRuntimeStartup({
      projectHomeDir: '/tmp/project',
      appConfig: {},
      storageAdapter: storageAdapter as any,
      configLoader: { loadPluginOverrides: vi.fn(async () => ({})) },
      skillService: { discoverSkills: vi.fn(async () => {}) },
      logger: { info: vi.fn(), debug: vi.fn() },
      timers,
      checkOllamaAvailability: async () => false,
      createUsageAggregator: () =>
        ({ fullRescan: vi.fn(async () => {}) }) as any,
    });

    expect(storageAdapter.saveProject).toHaveBeenCalledWith(
      expect.objectContaining({ slug: SEED_PROJECT_SLUG }),
    );
    expect(storageAdapter.saveLayout).toHaveBeenCalledWith(
      SEED_PROJECT_SLUG,
      expect.objectContaining({
        slug: SEED_LAYOUT_SLUG,
        config: { defaultAgent: 'default' },
      }),
    );
  });
});
