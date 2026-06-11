import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../telemetry/metrics.js', () => ({
  projectOps: { add: vi.fn() },
}));

const { createProjectRoutes } = await import('../projects.js');

function createMockProjectService() {
  const projects = new Map<string, any>();
  return {
    listProjects: vi.fn(async () =>
      [...projects.values()].map((p) => ({ slug: p.slug, name: p.name })),
    ),
    getProject: vi.fn(async (slug: string) => {
      const p = projects.get(slug);
      if (!p) throw new Error('Not found');
      return p;
    }),
    createProject: vi.fn(async (body: any) => {
      const p = {
        id: 'id-1',
        slug: body.slug || 'test',
        ...body,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      projects.set(p.slug, p);
      return p;
    }),
    updateProject: vi.fn(async (slug: string, updates: any) => {
      const p = projects.get(slug);
      if (!p) throw new Error('Not found');
      Object.assign(p, updates);
      return p;
    }),
    deleteProject: vi.fn(async (slug: string) => {
      projects.delete(slug);
    }),
  };
}

function createMockStorageAdapter() {
  const layouts = new Map<string, any>();
  return {
    listLayouts: vi.fn((_slug: string) => [...layouts.values()]),
    getLayout: vi.fn(
      (_slug: string, layoutSlug: string) =>
        layouts.get(layoutSlug) || {
          slug: layoutSlug,
          type: 'chat',
          config: {},
        },
    ),
    saveLayout: vi.fn((_slug: string, layout: any) =>
      layouts.set(layout.slug, layout),
    ),
    deleteLayout: vi.fn((_slug: string, layoutSlug: string) =>
      layouts.delete(layoutSlug),
    ),
    getProject: vi.fn(() => ({ workingDirectory: '/tmp', agents: ['alpha'] })),
  };
}

async function json(res: Response) {
  return res.json();
}

describe('Project Routes', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function createTempProjectHome() {
    const dir = mkdtempSync(join(tmpdir(), 'stallion-project-routes-'));
    tempDirs.push(dir);
    return dir;
  }

  function writePluginLayout(
    projectHomeDir: string,
    pluginName: string,
    layout: Record<string, unknown>,
  ) {
    const pluginDir = join(projectHomeDir, 'plugins', pluginName);
    mkdirSync(pluginDir, { recursive: true });
    writeFileSync(
      join(pluginDir, 'plugin.json'),
      JSON.stringify({
        name: pluginName,
        displayName: 'Mixed Layout Plugin',
        layout: { slug: layout.slug, source: 'layout.json' },
      }),
      'utf-8',
    );
    writeFileSync(
      join(pluginDir, 'layout.json'),
      JSON.stringify(layout),
      'utf-8',
    );
  }

  test('GET / returns project list', async () => {
    const app = createProjectRoutes(
      createMockProjectService() as any,
      createMockStorageAdapter() as any,
      '/tmp',
    );
    const body = await json(await app.request('/'));
    expect(body.success).toBe(true);
  });

  test('POST / creates project', async () => {
    const app = createProjectRoutes(
      createMockProjectService() as any,
      createMockStorageAdapter() as any,
      '/tmp',
    );
    const res = await app.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test', slug: 'test' }),
    });
    expect(res.status).toBe(201);
  });

  test('POST / rejects unknown scoped project agents when agent catalog is available', async () => {
    const app = createProjectRoutes(
      createMockProjectService() as any,
      createMockStorageAdapter() as any,
      '/tmp',
      { listAgentSlugs: async () => ['alpha'] },
    );
    const res = await app.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test',
        slug: 'test',
        agents: ['alpha', 'missing'],
      }),
    });
    const body = await json(res);
    expect(res.status).toBe(400);
    expect(body.diagnostics?.[0]?.code).toBe('unknown_project_agent');
  });

  test('POST / preserves an explicit empty project agent scope', async () => {
    const app = createProjectRoutes(
      createMockProjectService() as any,
      createMockStorageAdapter() as any,
      '/tmp',
      { listAgentSlugs: async () => ['alpha'] },
    );
    const res = await app.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test',
        slug: 'test',
        agents: [],
      }),
    });
    const body = await json(res);
    expect(res.status).toBe(201);
    expect(body.data.agents).toEqual([]);
  });

  test('GET /:slug surfaces stale agent diagnostics without rewriting project scope', async () => {
    const svc = createMockProjectService();
    await svc.createProject({
      name: 'Test',
      slug: 'test',
      agents: ['alpha', 'missing'],
    });
    const app = createProjectRoutes(
      svc as any,
      createMockStorageAdapter() as any,
      '/tmp',
      { listAgentSlugs: async () => ['alpha'] },
    );

    const res = await app.request('/test');
    const body = await json(res);

    expect(res.status).toBe(200);
    expect(body.data.agents).toEqual(['alpha', 'missing']);
    expect(body.data._integrityDiagnostics).toEqual([
      expect.objectContaining({
        code: 'unknown_project_agent',
        severity: 'warning',
        refId: 'missing',
      }),
    ]);
    expect((await svc.getProject('test')).agents).toEqual(['alpha', 'missing']);
  });

  test('PUT /:slug accepts null agents to clear an existing project scope', async () => {
    const svc = createMockProjectService();
    await svc.createProject({
      name: 'Test',
      slug: 'test',
      agents: ['alpha'],
    });
    const app = createProjectRoutes(
      svc as any,
      createMockStorageAdapter() as any,
      '/tmp',
      { listAgentSlugs: async () => ['alpha'] },
    );
    const res = await app.request('/test', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agents: null }),
    });
    const body = await json(res);
    expect(res.status).toBe(200);
    expect(body.data.agents).toBeUndefined();
  });

  test('GET /:slug returns 404 for missing', async () => {
    const app = createProjectRoutes(
      createMockProjectService() as any,
      createMockStorageAdapter() as any,
      '/tmp',
    );
    const res = await app.request('/missing');
    expect(res.status).toBe(404);
  });

  test('DELETE /:slug deletes project', async () => {
    const svc = createMockProjectService();
    const app = createProjectRoutes(
      svc as any,
      createMockStorageAdapter() as any,
      '/tmp',
    );
    const body = await json(await app.request('/test', { method: 'DELETE' }));
    expect(body.success).toBe(true);
  });

  test('GET /:slug/layouts returns layout list', async () => {
    const app = createProjectRoutes(
      createMockProjectService() as any,
      createMockStorageAdapter() as any,
      '/tmp',
    );
    const body = await json(await app.request('/test/layouts'));
    expect(body.success).toBe(true);
  });

  test('POST /:slug/layouts creates layout', async () => {
    const app = createProjectRoutes(
      createMockProjectService() as any,
      createMockStorageAdapter() as any,
      '/tmp',
    );
    const res = await app.request('/test/layouts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: 'new-layout', name: 'New', type: 'chat' }),
    });
    expect(res.status).toBe(201);
  });

  test('POST /:slug/layouts preserves mixed layout tab component refs', async () => {
    const app = createProjectRoutes(
      createMockProjectService() as any,
      createMockStorageAdapter() as any,
      '/tmp',
    );
    const tabs = [
      { id: 'legacy', label: 'Legacy', component: 'legacy-panel' },
      {
        id: 'plugin',
        label: 'Plugin',
        component: { kind: 'plugin-component', name: 'plugin-panel' },
      },
      {
        id: 'builtin',
        label: 'Builtin',
        component: { kind: 'builtin-component', name: 'default' },
      },
      {
        id: 'mcp',
        label: 'MCP',
        component: {
          kind: 'mcp-tool-ui',
          ref: 'stallion-control/list_project_layouts',
          displayMode: 'fullscreen',
          fallbackComponent: 'mcp-fallback',
          initialArguments: { projectSlug: 'test' },
          approvalPolicy: 'read-only',
        },
      },
    ];

    const res = await app.request('/test/layouts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: 'mixed-layout',
        name: 'Mixed',
        type: 'chat',
        config: { tabs },
      }),
    });
    const body = await json(res);

    expect(res.status).toBe(201);
    expect(body.data.config.tabs).toEqual(tabs);
  });

  test('PUT /:slug/layouts/:layoutSlug preserves structured component refs', async () => {
    const app = createProjectRoutes(
      createMockProjectService() as any,
      createMockStorageAdapter() as any,
      '/tmp',
    );
    const tabs = [
      { id: 'legacy', label: 'Legacy', component: 'legacy-panel' },
      {
        id: 'plugin',
        label: 'Plugin',
        component: { kind: 'plugin-component', name: 'plugin-panel' },
      },
      {
        id: 'builtin',
        label: 'Builtin',
        component: { kind: 'builtin-component', name: 'default' },
      },
      {
        id: 'mcp',
        label: 'MCP',
        component: {
          kind: 'mcp-tool-ui',
          ref: 'stallion-control/list_project_layouts',
        },
      },
    ];

    const res = await app.request('/test/layouts/mixed-layout', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: 'mixed-layout',
        name: 'Mixed',
        type: 'chat',
        config: { tabs },
      }),
    });
    const body = await json(res);

    expect(res.status).toBe(200);
    expect(body.data.config.tabs).toEqual(tabs);
  });

  test('POST /:slug/layouts rejects malformed structured component refs', async () => {
    const app = createProjectRoutes(
      createMockProjectService() as any,
      createMockStorageAdapter() as any,
      '/tmp',
    );

    const res = await app.request('/test/layouts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: 'bad-layout',
        name: 'Bad',
        type: 'chat',
        config: {
          tabs: [
            {
              id: 'mcp',
              label: 'MCP',
              component: { kind: 'mcp-tool-ui', ref: 'not-slash-form' },
            },
          ],
        },
      }),
    });
    const body = await json(res);

    expect(res.status).toBe(400);
    expect(JSON.stringify(body.details)).toContain('<serverId>/<toolName>');
  });

  test('POST /:slug/layouts rejects layout agents outside the project scope', async () => {
    const app = createProjectRoutes(
      createMockProjectService() as any,
      createMockStorageAdapter() as any,
      '/tmp',
      { listAgentSlugs: async () => ['alpha', 'beta'] },
    );
    const res = await app.request('/test/layouts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: 'new-layout',
        name: 'New',
        type: 'chat',
        config: { availableAgents: ['beta'] },
      }),
    });
    const body = await json(res);
    expect(res.status).toBe(400);
    expect(body.diagnostics?.[0]?.code).toBe(
      'layout_agent_outside_project_scope',
    );
  });

  test('POST /:slug/layouts/from-plugin preserves mixed plugin layout component refs', async () => {
    const projectHomeDir = createTempProjectHome();
    const tabs = [
      { id: 'legacy', label: 'Legacy', component: 'legacy-panel' },
      {
        id: 'plugin',
        label: 'Plugin',
        component: { kind: 'plugin-component', name: 'plugin-panel' },
      },
      {
        id: 'builtin',
        label: 'Builtin',
        component: { kind: 'builtin-component', name: 'default' },
      },
      {
        id: 'mcp',
        label: 'MCP',
        component: {
          kind: 'mcp-tool-ui',
          ref: 'stallion-control/list_project_layouts',
          displayMode: 'inline',
          approvalPolicy: 'inherit',
        },
      },
    ];
    writePluginLayout(projectHomeDir, 'mixed-plugin', {
      name: 'Mixed Plugin',
      slug: 'mixed-plugin-layout',
      icon: 'M',
      description: 'Mixed component refs',
      tabs,
    });
    const app = createProjectRoutes(
      createMockProjectService() as any,
      createMockStorageAdapter() as any,
      projectHomeDir,
    );

    const res = await app.request('/test/layouts/from-plugin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ plugin: 'mixed-plugin' }),
    });
    const body = await json(res);

    expect(res.status).toBe(201);
    expect(body.data.config.tabs).toEqual(tabs);
  });

  test('GET /:slug/layouts/:layoutSlug preserves fresh structured refs from plugin layouts', async () => {
    const projectHomeDir = createTempProjectHome();
    const tabs = [
      { id: 'legacy', label: 'Legacy', component: 'legacy-panel' },
      {
        id: 'plugin',
        label: 'Plugin',
        component: { kind: 'plugin-component', name: 'plugin-panel' },
      },
      {
        id: 'builtin',
        label: 'Builtin',
        component: { kind: 'builtin-component', name: 'default' },
      },
      {
        id: 'mcp',
        label: 'MCP',
        component: {
          kind: 'mcp-tool-ui',
          ref: 'stallion-control/list_project_layouts',
        },
      },
    ];
    writePluginLayout(projectHomeDir, 'mixed-plugin', {
      name: 'Mixed Plugin',
      slug: 'mixed-plugin-layout',
      tabs,
    });
    const storage = createMockStorageAdapter();
    storage.saveLayout('test', {
      slug: 'mixed-plugin-layout',
      name: 'Mixed Plugin',
      type: 'chat',
      config: { plugin: 'mixed-plugin' },
    });
    const app = createProjectRoutes(
      createMockProjectService() as any,
      storage as any,
      projectHomeDir,
    );

    const res = await app.request('/test/layouts/mixed-plugin-layout');
    const body = await json(res);

    expect(res.status).toBe(200);
    expect(body.data.config.tabs).toEqual(tabs);
  });

  test('DELETE /:slug/layouts/:layoutSlug deletes layout', async () => {
    const app = createProjectRoutes(
      createMockProjectService() as any,
      createMockStorageAdapter() as any,
      '/tmp',
    );
    const body = await json(
      await app.request('/test/layouts/old', { method: 'DELETE' }),
    );
    expect(body.success).toBe(true);
  });
});
