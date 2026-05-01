import { expect, type Page, test } from '@playwright/test';

const PROJECTS = [
  {
    id: 'p-alpha',
    slug: 'alpha',
    name: 'Alpha Project',
    icon: '🅰️',
    description: 'Managed, connected Claude, and ACP chat project.',
    hasWorkingDirectory: true,
    workingDirectory: '/work/alpha',
    layoutCount: 0,
    hasKnowledge: false,
  },
  {
    id: 'p-beta',
    slug: 'beta',
    name: 'Beta Project',
    icon: '🅱️',
    description: 'Connected Codex-only chat project.',
    hasWorkingDirectory: true,
    workingDirectory: '/work/beta',
    layoutCount: 0,
    hasKnowledge: false,
  },
];

const PROJECT_CONFIGS = {
  alpha: {
    ...PROJECTS[0],
    agents: ['default', '__runtime:claude-runtime', 'kiro-chat'],
    defaultProviderId: 'ollama-local',
    defaultModel: 'llama3.2',
    createdAt: '2026-05-01T00:00:00Z',
    updatedAt: '2026-05-01T00:00:00Z',
  },
  beta: {
    ...PROJECTS[1],
    agents: ['__runtime:codex-runtime'],
    defaultProviderId: 'ollama-local',
    defaultModel: 'llama3.2',
    createdAt: '2026-05-01T00:00:00Z',
    updatedAt: '2026-05-01T00:00:00Z',
  },
} as const;

const AGENTS = [
  {
    slug: 'default',
    name: 'Stallion',
    description: 'Provider-managed fallback agent.',
    source: 'local',
    toolsConfig: { mcpServers: [], autoApprove: [] },
  },
  {
    slug: '__runtime:claude-runtime',
    name: 'Claude Runtime',
    description: 'Connected Claude runtime.',
    source: 'local',
    execution: {
      runtimeConnectionId: 'claude-runtime',
      modelId: 'claude-sonnet-4-20250514',
    },
  },
  {
    slug: '__runtime:codex-runtime',
    name: 'Codex Runtime',
    description: 'Connected Codex runtime.',
    source: 'local',
    execution: {
      runtimeConnectionId: 'codex-runtime',
      modelId: 'gpt-5-codex',
    },
  },
  {
    slug: 'kiro-chat',
    name: 'Kiro Chat',
    description: 'ACP chat mode.',
    source: 'acp',
    connectionName: 'kiro-cli',
    execution: { runtimeConnectionId: 'acp', modelId: 'kiro-chat' },
  },
];

const RUNTIME_CONNECTIONS = [
  {
    id: 'bedrock-runtime',
    kind: 'runtime',
    type: 'bedrock-runtime',
    name: 'Managed Runtime',
    enabled: true,
    capabilities: ['agent-runtime'],
    config: { executionClass: 'managed', defaultModel: 'llama3.2' },
    status: 'ready',
    prerequisites: [],
  },
  {
    id: 'claude-runtime',
    kind: 'runtime',
    type: 'claude-runtime',
    name: 'Claude Runtime',
    enabled: true,
    capabilities: ['agent-runtime'],
    config: {
      executionClass: 'connected',
      defaultModel: 'claude-sonnet-4-20250514',
    },
    runtimeCatalog: {
      source: 'live',
      models: [
        {
          id: 'claude-sonnet-4-20250514',
          name: 'Claude Sonnet 4',
          originalId: 'claude-sonnet-4-20250514',
        },
      ],
      fallbackModels: [],
    },
    status: 'ready',
    prerequisites: [],
  },
  {
    id: 'acp',
    kind: 'runtime',
    type: 'acp',
    name: 'ACP',
    enabled: true,
    capabilities: ['agent-runtime'],
    config: { executionClass: 'external', defaultModel: 'kiro-chat' },
    status: 'ready',
    prerequisites: [],
  },
  {
    id: 'codex-runtime',
    kind: 'runtime',
    type: 'codex-runtime',
    name: 'Codex Runtime',
    enabled: true,
    capabilities: ['agent-runtime'],
    config: { executionClass: 'connected', defaultModel: 'gpt-5-codex' },
    runtimeCatalog: {
      source: 'live',
      models: [
        { id: 'gpt-5-codex', name: 'GPT-5 Codex', originalId: 'gpt-5-codex' },
      ],
      fallbackModels: [],
    },
    status: 'ready',
    prerequisites: [],
  },
];

const MODEL_CONNECTIONS = [
  {
    id: 'ollama-local',
    kind: 'model',
    type: 'ollama',
    name: 'Local Ollama',
    enabled: true,
    capabilities: ['llm'],
    config: {
      baseUrl: 'http://localhost:11434',
      defaultModel: 'llama3.2',
      modelOptions: [{ id: 'llama3.2', name: 'Llama 3.2' }],
    },
    status: 'ready',
    prerequisites: [],
  },
];

const CONVERSATIONS = {
  default: [
    {
      id: 'conv-managed-alpha',
      title: 'Stallion Chat',
      createdAt: '2026-05-01T00:00:00Z',
      updatedAt: '2026-05-01T00:03:00Z',
      messageCount: 2,
    },
  ],
  '__runtime:claude-runtime': [
    {
      id: 'conv-claude-alpha',
      title: 'Claude Alpha Chat',
      createdAt: '2026-05-01T00:00:00Z',
      updatedAt: '2026-05-01T00:02:00Z',
      messageCount: 2,
    },
  ],
  '__runtime:codex-runtime': [
    {
      id: 'conv-codex-beta',
      title: 'Codex Beta Chat',
      createdAt: '2026-05-01T00:00:00Z',
      updatedAt: '2026-05-01T00:01:00Z',
      messageCount: 2,
    },
  ],
  'kiro-chat': [
    {
      id: 'conv-acp-alpha',
      title: 'ACP Alpha Chat',
      createdAt: '2026-05-01T00:00:00Z',
      updatedAt: '2026-05-01T00:00:30Z',
      messageCount: 2,
    },
  ],
} as Record<string, Array<Record<string, unknown>>>;

const MESSAGES = {
  'conv-managed-alpha': [
    message('user', 'Use the managed fallback for Alpha.'),
    message('assistant', 'Managed Alpha transcript loaded.'),
  ],
  'conv-claude-alpha': [
    message('user', 'Ask connected Claude about Alpha.'),
    message('assistant', 'Claude Alpha transcript loaded.'),
  ],
  'conv-codex-beta': [
    message('user', 'Ask connected Codex about Beta.'),
    message('assistant', 'Codex Beta transcript loaded.'),
  ],
  'conv-acp-alpha': [
    message('user', 'Ask the ACP agent about Alpha.'),
    message('assistant', 'ACP Alpha transcript loaded.'),
  ],
} as Record<string, Array<Record<string, unknown>>>;

function message(role: 'user' | 'assistant', text: string) {
  return {
    role,
    parts: [{ type: 'text', text }],
    metadata: { timestamp: '2026-05-01T00:00:00Z' },
  };
}

function json(body: unknown, status = 200) {
  return {
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  };
}

async function seedCrossRuntimeRoutes(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('lastProject', 'alpha');
    localStorage.removeItem('recentAgents');
    sessionStorage.setItem(
      'activeChats',
      JSON.stringify([
        {
          sessionId: 'session-managed-alpha',
          conversationId: 'conv-managed-alpha',
          agentSlug: 'default',
          model: 'llama3.2',
          projectSlug: 'alpha',
          projectName: 'Alpha Project',
          executionMode: 'provider-managed',
          executionScope: 'project',
          providerId: 'ollama-local',
          provider: 'ollama',
          providerOptions: {},
          orchestrationSessionStarted: false,
          ephemeralMessages: [],
          inputHistory: [],
        },
        {
          sessionId: 'session-claude-alpha',
          conversationId: 'conv-claude-alpha',
          agentSlug: '__runtime:claude-runtime',
          model: 'claude-sonnet-4-20250514',
          projectSlug: 'alpha',
          projectName: 'Alpha Project',
          executionMode: 'runtime',
          runtimeConnectionId: 'claude-runtime',
          provider: 'claude',
          providerOptions: { thinking: true, effort: 'medium' },
          orchestrationSessionStarted: false,
          ephemeralMessages: [],
          inputHistory: [],
        },
        {
          sessionId: 'session-codex-beta',
          conversationId: 'conv-codex-beta',
          agentSlug: '__runtime:codex-runtime',
          model: 'gpt-5-codex',
          projectSlug: 'beta',
          projectName: 'Beta Project',
          executionMode: 'runtime',
          runtimeConnectionId: 'codex-runtime',
          provider: 'codex',
          providerOptions: { reasoningEffort: 'medium', fastMode: false },
          orchestrationSessionStarted: false,
          ephemeralMessages: [],
          inputHistory: [],
        },
        {
          sessionId: 'session-acp-alpha',
          conversationId: 'conv-acp-alpha',
          agentSlug: 'kiro-chat',
          projectSlug: 'alpha',
          projectName: 'Alpha Project',
          executionMode: 'runtime',
          runtimeConnectionId: 'acp',
          providerOptions: {},
          orchestrationSessionStarted: false,
          ephemeralMessages: [],
          inputHistory: [],
        },
      ]),
    );
  });

  await page.route('**/api/system/status', (route) =>
    route.fulfill(
      json({
        ready: true,
        acp: {
          connected: true,
          connections: [{ id: 'kiro', status: 'available' }],
        },
        providers: {
          configuredChatReady: true,
          configured: [
            {
              id: 'ollama-local',
              type: 'ollama',
              enabled: true,
              capabilities: ['llm'],
            },
          ],
          detected: { ollama: true, bedrock: false },
        },
        capabilities: {
          chat: { ready: true, source: 'ollama' },
          runtime: { ready: true, source: 'codex-runtime' },
          knowledge: { ready: false, source: null },
          acp: { ready: true, source: 'kiro-cli' },
        },
        recommendation: null,
        prerequisites: [],
        clis: { codex: true, claude: true, 'kiro-cli': true },
      }),
    ),
  );
  await page.route('**/api/system/capabilities', (route) =>
    route.fulfill(
      json({ voice: { stt: [], tts: [] }, context: { providers: [] } }),
    ),
  );
  await page.route('**/api/agents', (route) =>
    route.fulfill(json({ success: true, data: AGENTS })),
  );
  await page.route('**/api/connections/runtimes', (route) =>
    route.fulfill(json({ success: true, data: RUNTIME_CONNECTIONS })),
  );
  await page.route('**/api/connections/models', (route) =>
    route.fulfill(json({ success: true, data: MODEL_CONNECTIONS })),
  );
  await page.route('**/api/models/**', (route) =>
    route.fulfill(json({ success: true, data: [] })),
  );
  await page.route('**/config/app', (route) =>
    route.fulfill(
      json({
        success: true,
        data: { defaultLLMProvider: 'ollama-local', defaultModel: 'llama3.2' },
      }),
    ),
  );
  await page.route('**/api/config/app', (route) =>
    route.fulfill(
      json({
        success: true,
        data: { defaultLLMProvider: 'ollama-local', defaultModel: 'llama3.2' },
      }),
    ),
  );
  await page.route('**/acp/connections', (route) =>
    route.fulfill(
      json({
        success: true,
        data: [
          {
            id: 'kiro',
            name: 'kiro-cli',
            command: 'kiro-cli',
            args: ['acp'],
            enabled: true,
            status: 'available',
            modes: [{ id: 'chat', name: 'Chat' }],
            sessionId: 'sess-kiro',
          },
        ],
      }),
    ),
  );
  await page.route('**/api/orchestration/providers', (route) =>
    route.fulfill(
      json({
        success: true,
        data: [
          { provider: 'claude', activeSessions: 0, prerequisites: [] },
          { provider: 'codex', activeSessions: 0, prerequisites: [] },
        ],
      }),
    ),
  );
  await page.route('**/api/projects**', (route) => {
    const url = new URL(route.request().url());
    const parts = url.pathname.split('/').filter(Boolean);
    if (url.pathname === '/api/projects') {
      return route.fulfill(json({ success: true, data: PROJECTS }));
    }
    const slug = parts[2];
    if (parts.length === 3 && slug in PROJECT_CONFIGS) {
      return route.fulfill(
        json({
          success: true,
          data: PROJECT_CONFIGS[slug as keyof typeof PROJECT_CONFIGS],
        }),
      );
    }
    if (
      parts.length === 4 &&
      parts[3] === 'layouts' &&
      slug in PROJECT_CONFIGS
    ) {
      return route.fulfill(json({ success: true, data: [] }));
    }
    return route.fulfill(json({ success: false, error: 'Not found' }, 404));
  });
  await page.route('**/agents/*/conversations', (route) => {
    const match = route
      .request()
      .url()
      .match(/\/agents\/([^/]+)\/conversations$/);
    const slug = match?.[1] ? decodeURIComponent(match[1]) : '';
    return route.fulfill(
      json({ success: true, data: CONVERSATIONS[slug] || [] }),
    );
  });
  await page.route('**/agents/*/conversations/*/messages', (route) => {
    const match = route
      .request()
      .url()
      .match(/conversations\/([^/]+)\/messages/);
    const conversationId = match?.[1] ? decodeURIComponent(match[1]) : '';
    return route.fulfill(
      json({ success: true, data: MESSAGES[conversationId] || [] }),
    );
  });
  await page.route('**/api/conversations**', (route) => {
    const url = new URL(route.request().url());
    const conversationId = url.pathname.split('/').filter(Boolean).pop();
    if (url.pathname === '/api/conversations') {
      return route.fulfill(json({ conversations: [] }));
    }
    const entry = Object.entries(CONVERSATIONS).find(([, conversations]) =>
      conversations.some((conversation) => conversation.id === conversationId),
    );
    if (!entry || !conversationId) {
      return route.fulfill(json({ success: false, error: 'Not found' }, 404));
    }
    return route.fulfill(
      json({
        success: true,
        data: {
          id: conversationId,
          agentSlug: entry[0],
          projectSlug: conversationId.includes('beta') ? 'beta' : 'alpha',
          title:
            (entry[1].find((conversation) => conversation.id === conversationId)
              ?.title as string) || conversationId,
        },
      }),
    );
  });
  await page.route('**/api/git/status**', (route) =>
    route.fulfill(
      json({ success: true, data: { branch: 'main', clean: true } }),
    ),
  );
  await page.route('**/api/feedback/ratings', (route) =>
    route.fulfill(json({ success: true, data: [] })),
  );
  await page.route('**/api/branding', (route) =>
    route.fulfill(json({ success: true, data: {} })),
  );
  await page.route('**/api/auth/status', (route) =>
    route.fulfill(json({ authenticated: true })),
  );
  await page.route('**/events', (route) => route.abort());
  await page.route('**/api/events', (route) =>
    route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: 'data: {"event":"connected"}\n\n',
    }),
  );
}

async function openNewChatModal(page: Page) {
  const newChatButton = page
    .locator('.chat-dock__tab-actions .chat-dock__new')
    .nth(1);
  await expect(newChatButton).toBeVisible({ timeout: 10_000 });
  await newChatButton.dispatchEvent('click');
  await expect(page.locator('.new-chat-modal')).toBeVisible({ timeout: 5_000 });
}

test.describe('P1-G5 cross-runtime chat switching proof', () => {
  test('switches managed, connected, and ACP conversations while preserving project-scoped agent choices', async ({
    page,
  }) => {
    await seedCrossRuntimeRoutes(page);

    await page.goto('/projects/alpha?dock=open&chat=conv-managed-alpha');

    await expect(page.locator('.chat-dock__tab-list')).toContainText(
      'Stallion Chat',
      {
        timeout: 15_000,
      },
    );
    await expect(page.locator('body')).toContainText(
      'Managed Alpha transcript loaded.',
    );

    await page
      .locator('.chat-dock__tab', { hasText: 'Claude Runtime Chat' })
      .click();
    await expect(page.locator('.chat-dock__project-badge')).toContainText(
      'Alpha Project',
    );
    await expect(page.locator('body')).toContainText(
      'Claude Alpha transcript loaded.',
    );

    await page
      .locator('.chat-dock__tab', { hasText: 'Codex Runtime Chat' })
      .click();
    await expect(page.locator('.chat-dock__project-badge')).toContainText(
      'Beta Project',
    );
    await expect(page.locator('body')).toContainText(
      'Codex Beta transcript loaded.',
    );

    await page
      .locator('.chat-dock__tab', { hasText: 'Kiro Chat Chat' })
      .click();
    await expect(page.locator('.chat-dock__project-badge')).toContainText(
      'Alpha Project',
    );
    await expect(page.locator('body')).toContainText(
      'ACP Alpha transcript loaded.',
    );

    await openNewChatModal(page);
    await expect(page.locator('.new-chat-modal__context-button')).toContainText(
      'Alpha Project',
    );
    await expect(
      page.locator('.new-chat-modal__agent', { hasText: 'Stallion' }),
    ).toBeVisible();
    await expect(
      page.locator('.new-chat-modal__agent', { hasText: 'Claude Runtime' }),
    ).toBeVisible();
    await expect(
      page.locator('.new-chat-modal__agent', { hasText: 'Kiro Chat' }),
    ).toBeVisible();
    await expect(
      page.locator('.new-chat-modal__agent', { hasText: 'Codex Runtime' }),
    ).toHaveCount(0);

    await page.locator('.new-chat-modal__context-button').click();
    await page
      .locator('.new-chat-modal__dropdown')
      .getByRole('button', { name: /Beta Project/ })
      .click();

    await expect(page.locator('.new-chat-modal__context-button')).toContainText(
      'Beta Project',
    );
    await expect(
      page.locator('.new-chat-modal__agent', { hasText: 'Codex Runtime' }),
    ).toBeVisible();
    await expect(
      page.locator('.new-chat-modal__agent', { hasText: 'Stallion' }),
    ).toHaveCount(0);
    await expect(
      page.locator('.new-chat-modal__agent', { hasText: 'Claude Runtime' }),
    ).toHaveCount(0);
    await expect(
      page.locator('.new-chat-modal__agent', { hasText: 'Kiro Chat' }),
    ).toHaveCount(0);

    await page
      .locator('.new-chat-modal__agent', { hasText: 'Codex Runtime' })
      .click();
    await expect(page.locator('.chat-dock__tab-list')).toContainText(
      'Beta Project',
    );
    await expect(page.locator('.chat-dock__tab-list')).toContainText(
      'Codex Runtime Chat',
    );
  });
});
