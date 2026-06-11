import { describe, expect, test, vi } from 'vitest';

vi.mock('../../telemetry/metrics.js', () => ({
  toolCalls: { add: vi.fn() },
  mcpUiResolveTotal: { add: vi.fn() },
}));

const { createToolRoutes } = await import('../tools.js');

function createMockMCPService() {
  return {
    listIntegrations: vi
      .fn()
      .mockResolvedValue([{ id: 'mcp-1', name: 'Test MCP' }]),
    getToolAgentMap: vi.fn().mockResolvedValue({ 'mcp-1': ['default'] }),
    getConnectionStatus: vi.fn().mockReturnValue({ connected: true }),
    saveIntegration: vi.fn().mockResolvedValue(undefined),
    getIntegration: vi
      .fn()
      .mockResolvedValue({ id: 'mcp-1', name: 'Test MCP', type: 'stdio' }),
    deleteIntegration: vi.fn().mockResolvedValue(undefined),
    getMCPToolCatalog: vi.fn().mockResolvedValue([
      {
        name: 'mcp-1_render',
        originalName: 'render',
        serverId: 'mcp-1',
        _meta: { ui: { resourceUri: 'ui://mcp-1/render.html' } },
      },
    ]),
  };
}

async function json(res: Response) {
  return res.json();
}

describe('Tool Routes', () => {
  test('GET / lists tools with agent usage', async () => {
    const app = createToolRoutes(createMockMCPService() as any, vi.fn());
    const body = await json(await app.request('/'));
    expect(body.success).toBe(true);
    expect(body.data[0].usedBy).toEqual(['default']);
  });

  test('POST / saves integration', async () => {
    const svc = createMockMCPService();
    const app = createToolRoutes(svc as any, vi.fn());
    const body = await json(
      await app.request('/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'new', name: 'New', type: 'stdio' }),
      }),
    );
    expect(body.success).toBe(true);
    expect(svc.saveIntegration).toHaveBeenCalled();
  });

  test('GET /:id returns integration', async () => {
    const app = createToolRoutes(createMockMCPService() as any, vi.fn());
    const body = await json(await app.request('/mcp-1'));
    expect(body.success).toBe(true);
    expect(body.data.id).toBe('mcp-1');
  });

  test('GET /:serverId/ui/:toolName resolves MCP UI metadata', async () => {
    const app = createToolRoutes(createMockMCPService() as any, vi.fn());
    const body = await json(await app.request('/mcp-1/ui/render'));
    expect(body.success).toBe(true);
    expect(body.data).toMatchObject({
      status: 'success',
      ref: 'mcp-1/render',
      resourceUri: 'ui://mcp-1/render.html',
    });
  });

  test('GET /:serverId/ui/:toolName reports missing MCP UI resource', async () => {
    const svc = createMockMCPService();
    svc.getMCPToolCatalog.mockResolvedValue([
      {
        name: 'mcp-1_render',
        originalName: 'render',
        serverId: 'mcp-1',
      },
    ]);
    const app = createToolRoutes(svc as any, vi.fn());
    const res = await app.request('/mcp-1/ui/render');
    const body = await json(res);
    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.status).toBe('missing_resource');
  });

  test('DELETE /:id removes integration', async () => {
    const svc = createMockMCPService();
    const app = createToolRoutes(svc as any, vi.fn());
    const body = await json(await app.request('/mcp-1', { method: 'DELETE' }));
    expect(body.success).toBe(true);
    expect(svc.deleteIntegration).toHaveBeenCalledWith('mcp-1');
  });
});
