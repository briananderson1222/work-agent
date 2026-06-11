/**
 * E2E: MCP UI Layout
 *
 * Proves mixed project layouts can render a builtin/plugin-compatible tab and
 * an MCP tool UI tab state without requiring an external MCP server.
 */
import { expect, type Page, test } from '@playwright/test';

const STATUS_READY = JSON.stringify({
  ready: true,
  acp: { connected: false, connections: [] },
  clis: {},
  prerequisites: [],
  providers: {
    configuredChatReady: true,
    configured: [],
    detected: { ollama: false, bedrock: false },
  },
});

const SEED_STORAGE = `
  window.localStorage.setItem('stallion-connect-connections', JSON.stringify([
    { id: 'c1', name: 'Agent Proof', url: window.location.origin, lastConnected: Date.now() }
  ]));
  window.localStorage.setItem('stallion-connect-connections-active', 'c1');
  window.localStorage.setItem('lastProject', 'mcp-proof');
  window.localStorage.setItem('lastProjectLayout', 'mixed');
`;

const PROJECT = {
  id: 'project-mcp-proof',
  slug: 'mcp-proof',
  name: 'MCP Proof',
  icon: 'M',
  description: 'Mixed layout proof project',
  hasWorkingDirectory: false,
  layoutCount: 1,
  hasKnowledge: false,
  createdAt: '2026-05-06T00:00:00Z',
  updatedAt: '2026-05-06T00:00:00Z',
};

const LAYOUT_SUMMARY = {
  id: 'layout-mixed',
  slug: 'mixed',
  projectSlug: PROJECT.slug,
  type: 'dashboard',
  name: 'Mixed MCP Layout',
  icon: 'M',
};

const MIXED_LAYOUT = {
  ...LAYOUT_SUMMARY,
  description: 'Builtin plus MCP UI layout tabs',
  config: {
    tabs: [
      {
        id: 'overview',
        label: 'Overview',
        description: 'Builtin tab proves normal layout navigation still works.',
        component: { kind: 'builtin-component', name: 'default' },
      },
      {
        id: 'tool-ui',
        label: 'Tool UI',
        description: 'MCP tab proves resolver-backed states render.',
        component: {
          kind: 'mcp-tool-ui',
          ref: 'demo-server/visual-tool',
          displayMode: 'inline',
          approvalPolicy: 'read-only',
        },
      },
    ],
    globalPrompts: [],
  },
  createdAt: '2026-05-06T00:00:00Z',
  updatedAt: '2026-05-06T00:00:00Z',
};

async function seedRoutes(page: Page) {
  await Promise.all([
    page.addInitScript(SEED_STORAGE),
    page.route('**/api/system/status', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: STATUS_READY,
      }),
    ),
    page.route('**/api/projects', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [PROJECT] }),
      }),
    ),
    page.route('**/api/projects/mcp-proof', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: PROJECT }),
      }),
    ),
    page.route('**/api/projects/mcp-proof/layouts', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [LAYOUT_SUMMARY] }),
      }),
    ),
    page.route('**/api/projects/mcp-proof/layouts/mixed', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: MIXED_LAYOUT }),
      }),
    ),
    page.route('**/integrations/demo-server/ui/visual-tool', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            status: 'missing_resource',
            ref: 'demo-server/visual-tool',
            serverId: 'demo-server',
            toolName: 'visual-tool',
            reason: 'Mocked tool catalog does not expose UI metadata.',
          },
        }),
      }),
    ),
    page.route('**/api/agents', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [] }),
      }),
    ),
    page.route('**/layouts', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [] }),
      }),
    ),
    page.route('**/api/plugins', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [] }),
      }),
    ),
    page.route('**/api/branding', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: {} }),
      }),
    ),
    page.route('**/api/auth/status', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ authenticated: true }),
      }),
    ),
    page.route('**/api/config/app', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: { defaultModel: 'claude-sonnet', region: 'us-east-1' },
        }),
      }),
    ),
    page.route('**/api/models/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: [] }),
      }),
    ),
    page.route('**/api/events', (route) => route.abort()),
    page.route('**/events', (route) => route.abort()),
  ]);
}

test.describe('MCP UI layout tabs', () => {
  test('renders builtin and MCP tool UI tab states without breaking navigation', async ({
    page,
  }) => {
    await seedRoutes(page);

    await page.goto('/projects/mcp-proof/layouts/mixed');

    await expect(page.getByRole('button', { name: 'Overview' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tool UI' })).toBeVisible();
    await expect(page.getByText('Mixed MCP Layout')).toBeVisible();
    await expect(page.getByText('Open Chat')).toBeVisible();

    await page.getByRole('button', { name: 'Tool UI' }).click();

    await expect(page.getByText('MCP UI resource missing')).toBeVisible();
    await expect(
      page.getByText('Mocked tool catalog does not expose UI metadata.'),
    ).toBeVisible();
    await expect(page.getByText('ref: demo-server/visual-tool')).toBeVisible();
    await expect(page.getByText('server: demo-server')).toBeVisible();
    await expect(page.getByText('tool: visual-tool')).toBeVisible();

    await page.getByRole('button', { name: 'Overview' }).click();
    await expect(page.getByText('Open Chat')).toBeVisible();
    await expect(page).toHaveURL(/\/projects\/mcp-proof\/layouts\/mixed/);
  });
});
