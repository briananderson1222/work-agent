import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

const SEED_STORAGE = `
  window.localStorage.setItem('stallion-connect-connections', JSON.stringify([
    { id: 'c1', name: 'Dev Server', url: 'http://localhost:3242', lastConnected: ${Date.now()} }
  ]));
  window.localStorage.setItem('stallion-connect-connections-active', 'c1');
`;

const WELCOME_PROJECT = {
  id: 'p-welcome',
  slug: 'welcome',
  name: 'Get Started',
  icon: '💬',
  description: 'Chat with the built-in Stallion agent.',
  hasWorkingDirectory: false,
  layoutCount: 1,
  hasKnowledge: false,
};

const CHAT_LAYOUT = {
  id: 'l-chat',
  projectSlug: 'welcome',
  type: 'chat',
  name: 'Chat',
  slug: 'chat',
  icon: '💬',
  description: 'Talk to the Stallion agent.',
  config: { defaultAgent: 'default' },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

/** Mock the seeded first-boot state: one welcome project with a chat layout. */
async function seedChatFirstRoutes(page: Page) {
  await page.route('**/api/projects', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: [WELCOME_PROJECT] }),
    }),
  );
  await page.route('**/api/projects/welcome', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: WELCOME_PROJECT }),
    }),
  );
  await page.route('**/api/projects/welcome/layouts', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: [CHAT_LAYOUT] }),
    }),
  );
  await page.route('**/api/projects/welcome/layouts/chat', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: CHAT_LAYOUT }),
    }),
  );
  await page.route('**/api/agents', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: [] }),
    }),
  );
  await page.route('**/api/conversations**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ conversations: [] }),
    }),
  );
}

function unconfiguredStatus() {
  return {
    ready: false,
    prerequisites: [],
    acp: { connected: false, connections: [] },
    providers: {
      configuredChatReady: false,
      configured: [],
      detected: {
        ollama: false,
        bedrock: false,
      },
    },
    recommendation: {
      code: 'unconfigured',
      type: 'connections',
      actionLabel: 'Open Connections',
      title: 'No usable AI path is configured yet',
      detail:
        'Start Ollama locally or add a provider/runtime connection to make Stallion ready for first-run chat.',
    },
    clis: {},
  };
}

test.describe('Chat-first onboarding empty state', () => {
  test('first run lands in the seeded chat with the connect-a-model notice, not a blocking modal', async ({
    page,
  }) => {
    await page.addInitScript(SEED_STORAGE);
    await seedChatFirstRoutes(page);

    await page.route('**/api/system/status', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(unconfiguredStatus()),
      }),
    );

    await page.goto('/');

    // Root resolves to the seeded chat layout via setLayout.
    await expect(page).toHaveURL(/\/projects\/welcome\/layouts\/chat/, {
      timeout: 10000,
    });

    // The model-setup CTA lives in the chat empty state now.
    await expect(page.getByTestId('chat-setup-notice').first()).toBeVisible();
    await expect(
      page.getByText('Connect an AI model to send your first message').first(),
    ).toBeVisible();

    // No blocking setup launcher and no project-creation modal.
    await expect(page.getByTestId('setup-launcher')).toHaveCount(0);
    await expect(page.getByText('Working directory first')).toHaveCount(0);

    // setLayout persisted the seeded chat for restore-on-reload.
    const persisted = await page.evaluate(() => ({
      lastProject: window.localStorage.getItem('lastProject'),
      lastProjectLayout: window.localStorage.getItem('lastProjectLayout'),
    }));
    expect(persisted).toEqual({
      lastProject: 'welcome',
      lastProjectLayout: 'chat',
    });
  });

  test('shows detection-led guidance in the chat empty state when Ollama is reachable', async ({
    page,
  }) => {
    await page.addInitScript(SEED_STORAGE);
    await seedChatFirstRoutes(page);

    await page.route('**/api/system/status', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ready: true,
          prerequisites: [],
          acp: { connected: false, connections: [] },
          providers: {
            configuredChatReady: false,
            configured: [],
            detected: {
              ollama: true,
              bedrock: false,
            },
          },
          recommendation: {
            code: 'detected-provider',
            type: 'providers',
            actionLabel: 'Add Ollama connection',
            title: 'Ollama is available',
            detail:
              'Create a model connection for the detected local Ollama server to make first-run chat explicit.',
            detectedProviderType: 'ollama',
            detectedProviderLabel: 'Ollama',
          },
          clis: {},
        }),
      }),
    );

    await page.goto('/');

    await expect(page.getByTestId('chat-setup-notice').first()).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByText('Ollama is available').first()).toBeVisible();
    await expect(page.getByText('Detected: Ollama').first()).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Review Connections' }).first(),
    ).toBeVisible();
  });

  test('the notice action opens the routed setup surface', async ({ page }) => {
    await page.addInitScript(SEED_STORAGE);
    await seedChatFirstRoutes(page);

    await page.route('**/api/system/status', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ready: false,
          prerequisites: [],
          acp: { connected: false, connections: [] },
          providers: {
            configuredChatReady: false,
            configured: [],
            detected: {
              ollama: false,
              bedrock: false,
            },
          },
          recommendation: {
            code: 'runtime-only',
            type: 'runtimes',
            actionLabel: 'Review runtimes',
            title: 'A runtime is available before chat is configured',
            detail:
              'Connected runtimes are detectable, but there is still no explicit chat-capable model connection configured.',
          },
          clis: { codex: true },
        }),
      }),
    );
    await page.route('**/api/connections/runtimes', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [] }),
      }),
    );

    await page.goto('/');
    await expect(page.getByTestId('chat-setup-notice').first()).toBeVisible({
      timeout: 10000,
    });

    await page.getByRole('button', { name: 'Review Runtimes' }).first().click();

    await expect(page).toHaveURL(/\/connections\/runtimes/);
  });

  test('hides the notice when a chat-ready model is already configured', async ({
    page,
  }) => {
    await page.addInitScript(SEED_STORAGE);
    await seedChatFirstRoutes(page);

    await page.route('**/api/system/status', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ready: true,
          prerequisites: [],
          acp: { connected: false, connections: [] },
          providers: {
            configuredChatReady: true,
            configured: [
              {
                id: 'ollama-local',
                type: 'ollama',
                enabled: true,
                capabilities: ['llm', 'embedding'],
              },
            ],
            detected: {
              ollama: true,
              bedrock: false,
            },
          },
          recommendation: {
            code: 'configured-chat-ready',
            type: 'providers',
            actionLabel: 'Review model connections',
            title: 'A chat-capable model connection is already configured',
            detail:
              'Stallion can already route chat through ollama. Review connections if you want to change the default.',
          },
          clis: {},
        }),
      }),
    );

    await page.goto('/');

    await expect(page).toHaveURL(/\/projects\/welcome\/layouts\/chat/, {
      timeout: 10000,
    });
    await expect(page.getByTestId('chat-setup-notice')).toHaveCount(0);
    await expect(page.getByTestId('setup-launcher')).toHaveCount(0);
  });
});
