import { describe, expect, test, vi } from 'vitest';

const mcpUiResolveTotal = { add: vi.fn() };

vi.mock('../../telemetry/metrics.js', () => ({
  mcpUiResolveTotal,
}));

const { resolveMCPToolUIRef } = await import('../mcp-ui-resolver.js');
const { MCPService } = await import('../../services/mcp-service.js');

function service(overrides: Record<string, unknown> = {}) {
  return {
    listIntegrations: vi.fn().mockResolvedValue([{ id: 'server-a' }]),
    getConnectionStatus: vi.fn().mockReturnValue({ connected: true }),
    getMCPToolCatalog: vi.fn().mockResolvedValue([
      {
        name: 'server-a_render',
        originalName: 'render',
        serverId: 'server-a',
        _meta: { ui: { resourceUri: 'ui://server-a/render.html' } },
      },
    ]),
    ...overrides,
  };
}

describe('resolveMCPToolUIRef', () => {
  test('rejects malformed refs', async () => {
    const result = await resolveMCPToolUIRef(service(), 'server-a_render');

    expect(result.status).toBe('invalid_ref');
    expect(mcpUiResolveTotal.add).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ outcome: 'invalid_ref' }),
    );
  });

  test('reports missing server', async () => {
    const result = await resolveMCPToolUIRef(
      service({ listIntegrations: vi.fn().mockResolvedValue([]) }),
      'server-a/render',
    );

    expect(result.status).toBe('missing_server');
    expect(result.serverId).toBe('server-a');
  });

  test('reports missing tool', async () => {
    const result = await resolveMCPToolUIRef(
      service({ getMCPToolCatalog: vi.fn().mockResolvedValue([]) }),
      'server-a/render',
    );

    expect(result.status).toBe('missing_tool');
  });

  test('reports missing resource when tool metadata has no UI resource', async () => {
    const result = await resolveMCPToolUIRef(
      service({
        getMCPToolCatalog: vi.fn().mockResolvedValue([
          {
            name: 'server-a_render',
            originalName: 'render',
            serverId: 'server-a',
          },
        ]),
      }),
      'server-a/render',
    );

    expect(result.status).toBe('missing_resource');
  });

  test('resolves UI resource metadata from MCP _meta', async () => {
    const result = await resolveMCPToolUIRef(service(), 'server-a/render');

    expect(result).toEqual({
      status: 'success',
      ref: 'server-a/render',
      serverId: 'server-a',
      toolName: 'render',
      resourceUri: 'ui://server-a/render.html',
    });
    expect(mcpUiResolveTotal.add).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        outcome: 'success',
        has_server_ref: 'true',
        has_tool_ref: 'true',
        reason: 'resolved',
      }),
    );
    const telemetryAttrs = mcpUiResolveTotal.add.mock.calls.at(-1)?.[1];
    expect(telemetryAttrs).not.toHaveProperty('server_id');
    expect(telemetryAttrs).not.toHaveProperty('tool_name');
  });

  test('resolves UI metadata through production MCPService catalog contract', async () => {
    const tools = new Map([
      [
        'default',
        [
          {
            name: 'server-a_render',
            _meta: { ui: { resourceUri: 'ui://server-a/render.html' } },
          },
        ],
      ],
    ]);
    const mapping = new Map([
      [
        'server-a_render',
        {
          original: 'render',
          normalized: 'server-a_render',
          server: 'server-a',
          tool: 'render',
        },
      ],
    ]);
    const productionService = new MCPService(
      {
        listIntegrations: vi.fn().mockResolvedValue([{ id: 'server-a' }]),
      } as any,
      new Map(),
      new Map([['default:server-a', { connected: true }]]),
      new Map(),
      tools,
      mapping,
      { warn: vi.fn() },
    );

    const result = await resolveMCPToolUIRef(
      productionService,
      'server-a/render',
    );

    expect(result).toMatchObject({
      status: 'success',
      resourceUri: 'ui://server-a/render.html',
    });
  });
});
