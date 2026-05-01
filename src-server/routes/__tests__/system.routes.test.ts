import { describe, expect, test, vi } from 'vitest';

vi.mock('../../telemetry/metrics.js', () => ({
  onboardingRecommendations: { add: vi.fn() },
  systemOps: { add: vi.fn() },
}));
vi.mock('../../providers/bedrock.js', () => ({
  checkBedrockCredentials: vi.fn().mockResolvedValue(true),
}));
vi.mock('../../providers/registry.js', () => ({
  getAllPrerequisites: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../services/skill-service.js', () => ({
  SkillService: vi.fn(),
}));

const { createSystemRoutes } = await import('../system.js');
const { checkBedrockCredentials } = await import('../../providers/bedrock.js');
const { onboardingRecommendations } = await import(
  '../../telemetry/metrics.js'
);

function createMockDeps() {
  return {
    getACPStatus: () => ({ connected: false, connections: [] }),
    listProviderConnections: () => [],
    checkOllamaAvailability: async () => false,
    getAppConfig: () => ({
      region: 'us-east-1',
      defaultModel: 'claude-3',
      runtime: 'voltagent',
    }),
    appConfig: { runtime: 'voltagent' },
    port: 3141,
    skillService: {
      listSkills: () => [{ name: 'test-skill', description: 'A test' }],
    },
  };
}

const mockLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
};

async function json(res: Response) {
  return res.json();
}

describe('System Routes', () => {
  test('GET /status can be forced chat-ready for deterministic E2E runs', async () => {
    process.env.STALLION_E2E_SYSTEM_STATUS_READY = '1';
    try {
      const app = createSystemRoutes(createMockDeps() as any, mockLogger);
      const body = await json(await app.request('/status'));
      expect(body.ready).toBe(true);
      expect(body.providers.configuredChatReady).toBe(true);
      expect(body.capabilities.chat).toEqual({
        ready: true,
        source: 'codex',
      });
      expect(body.recommendation.code).toBe('configured-chat-ready');
      expect(body.clis).toEqual({
        'kiro-cli': false,
        codex: false,
        claude: false,
      });
    } finally {
      delete process.env.STALLION_E2E_SYSTEM_STATUS_READY;
    }
  });

  test('GET /status returns readiness check', async () => {
    const app = createSystemRoutes(createMockDeps() as any, mockLogger);
    const body = await json(await app.request('/status'));
    expect(body.acp).toBeDefined();
    expect(body.capabilities.chat.ready).toBe(false);
    expect(body.recommendation).toEqual(
      expect.objectContaining({
        code: 'detected-provider',
        type: 'providers',
        detectedProviderType: 'bedrock',
      }),
    );
    expect(body.clis).toEqual(
      expect.objectContaining({
        codex: expect.any(Boolean),
        claude: expect.any(Boolean),
      }),
    );
    expect(body.ready).toBe(true);
    expect(onboardingRecommendations.add).toHaveBeenCalledWith(1, {
      source: 'system-status',
      code: 'detected-provider',
      outcome: 'action_required',
      missing_kind: 'providers',
    });
  });

  test('GET /status is ready when a configured provider exists without bedrock credentials', async () => {
    const app = createSystemRoutes(
      {
        ...createMockDeps(),
        getACPStatus: () => ({ connected: false, connections: [] }),
        listProviderConnections: () => [
          {
            id: 'ollama-local',
            type: 'ollama',
            enabled: true,
            capabilities: ['llm'],
          },
        ],
        getAppConfig: () => ({
          defaultModel: 'claude-3',
          runtime: 'voltagent',
        }),
      } as any,
      mockLogger,
    );
    const body = await json(await app.request('/status'));
    expect(body.ready).toBe(true);
    expect(body.capabilities.chat.source).toBe('ollama');
    expect(body.providers.configuredChatReady).toBe(true);
    expect(body.recommendation.title).toContain('already configured');
    expect(body.providers.configured).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'ollama',
          enabled: true,
          capabilities: ['llm'],
        }),
      ]),
    );
    expect(onboardingRecommendations.add).toHaveBeenCalledWith(1, {
      source: 'system-status',
      code: 'configured-chat-ready',
      outcome: 'ready',
      missing_kind: 'providers',
    });
  });

  test('GET /status stays not ready when only non-llm providers are configured', async () => {
    vi.mocked(checkBedrockCredentials).mockResolvedValueOnce(false);

    const app = createSystemRoutes(
      {
        ...createMockDeps(),
        listProviderConnections: () => [
          {
            id: 'lancedb-builtin',
            type: 'lancedb',
            enabled: true,
            capabilities: ['vectordb'],
          },
        ],
        getAppConfig: () => ({
          defaultModel: 'claude-3',
          runtime: 'voltagent',
        }),
      } as any,
      mockLogger,
    );
    const body = await json(await app.request('/status'));
    expect(body.ready).toBe(false);
    expect(body.capabilities.chat.ready).toBe(false);
    expect(['unconfigured', 'runtime-only']).toContain(
      body.recommendation.code,
    );
    expect(body.providers.configured).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'lancedb',
          capabilities: ['vectordb'],
        }),
      ]),
    );
  });

  test('GET /status reports configured-no-chat when an llm provider exists but is disabled', async () => {
    vi.mocked(checkBedrockCredentials).mockResolvedValueOnce(false);

    const app = createSystemRoutes(
      {
        ...createMockDeps(),
        listProviderConnections: () => [
          {
            id: 'bedrock-default',
            type: 'bedrock',
            enabled: false,
            capabilities: ['llm'],
          },
        ],
        getAppConfig: () => ({
          defaultModel: 'claude-3',
          runtime: 'voltagent',
        }),
      } as any,
      mockLogger,
    );
    const body = await json(await app.request('/status'));
    expect(body.capabilities.chat.ready).toBe(false);
    expect(body.providers.configuredChatReady).toBe(false);
    expect(body.recommendation).toEqual(
      expect.objectContaining({
        code: 'configured-no-chat',
        type: 'providers',
      }),
    );
  });

  test('GET /capabilities returns manifest', async () => {
    const app = createSystemRoutes(createMockDeps() as any, mockLogger);
    const body = await json(await app.request('/capabilities'));
    expect(body.runtime).toBe('voltagent');
    expect(body.voice).toBeDefined();
    expect(body.scheduler).toBe(true);
  });

  test('GET /discover returns beacon', async () => {
    const app = createSystemRoutes(createMockDeps() as any, mockLogger);
    const body = await json(await app.request('/discover'));
    expect(body.stallion).toBe(true);
  });

  test('GET /runtime returns runtime type', async () => {
    const app = createSystemRoutes(createMockDeps() as any, mockLogger);
    const body = await json(await app.request('/runtime'));
    expect(body.runtime).toBe('voltagent');
  });

  test('GET /skills returns skill list', async () => {
    const app = createSystemRoutes(createMockDeps() as any, mockLogger);
    const body = await json(await app.request('/skills'));
    expect(body.success).toBe(true);
    expect(body.data).toHaveLength(1);
  });

  test('GET /terminal-port returns port + 1', async () => {
    const app = createSystemRoutes(createMockDeps() as any, mockLogger);
    const body = await json(await app.request('/terminal-port'));
    expect(body.port).toBe(3142);
  });

  test('POST /verify-managed-runtime remains available as a compatibility alias', async () => {
    const app = createSystemRoutes(createMockDeps() as any, mockLogger);
    const aliasResponse = await app.request('/verify-managed-runtime', {
      method: 'POST',
      body: JSON.stringify({ region: 'us-east-1' }),
      headers: { 'Content-Type': 'application/json' },
    });
    const canonicalResponse = await app.request('/verify-bedrock', {
      method: 'POST',
      body: JSON.stringify({ region: 'us-east-1' }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(aliasResponse.status).toBe(canonicalResponse.status);
    expect(await json(aliasResponse)).toEqual(await json(canonicalResponse));
  });
});
