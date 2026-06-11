/**
 * @vitest-environment jsdom
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { MCPToolUIFrame } from '../components/mcp-ui/MCPToolUIFrame';

vi.mock('../contexts/ApiBaseContext', () => ({
  useApiBase: () => ({ apiBase: 'http://localhost:3141' }),
}));

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

afterEach(() => {
  fetchMock.mockReset();
});

describe('MCPToolUIFrame', () => {
  test('shows invalid_ref without calling the resolver', () => {
    renderFrame({ ref: 'bad-ref' });

    expect(screen.getByText('Invalid MCP UI reference')).toBeTruthy();
    expect(screen.getByText('ref: bad-ref')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('shows missing_server from a mocked resolver response', async () => {
    mockResolver({
      success: true,
      data: {
        status: 'missing_server',
        ref: 'github/create_issue',
        serverId: 'github',
        toolName: 'create_issue',
        reason: 'MCP server is not installed',
      },
    });

    renderFrame({ ref: 'github/create_issue' });

    expect(await screen.findByText('MCP server unavailable')).toBeTruthy();
    expect(screen.getByText('MCP server is not installed')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3141/integrations/github/ui/create_issue',
      undefined,
    );
  });

  test('shows missing_tool from a mocked resolver response', async () => {
    mockResolver({
      success: true,
      data: {
        status: 'missing_tool',
        ref: 'github/create_issue',
        serverId: 'github',
        toolName: 'create_issue',
      },
    });

    renderFrame({ ref: 'github/create_issue' });

    expect(await screen.findByText('MCP tool unavailable')).toBeTruthy();
  });

  test('shows missing_resource and reports fallback name', async () => {
    mockResolver({
      success: true,
      data: {
        status: 'missing_resource',
        ref: 'github/create_issue',
        serverId: 'github',
        toolName: 'create_issue',
      },
    });

    renderFrame({
      ref: 'github/create_issue',
      fallbackComponentName: 'DefaultLayout',
      fallbackComponent: <button type="button">Open fallback</button>,
    });

    expect(await screen.findByText('MCP UI resource missing')).toBeTruthy();
    expect(screen.getByText('fallback: DefaultLayout')).toBeTruthy();
    expect(screen.getByText('Open fallback')).toBeTruthy();
  });

  test('treats resolved remote URLs as unsupported without rendering an iframe', async () => {
    mockResolver({
      success: true,
      data: {
        status: 'success',
        ref: 'github/create_issue',
        serverId: 'github',
        toolName: 'create_issue',
        resourceUri: 'https://example.com/mcp-ui',
      },
    });

    renderFrame({ ref: 'github/create_issue' });

    expect(await screen.findByText('MCP UI unsupported')).toBeTruthy();
    expect(
      screen.getByText(
        'Remote MCP UI resources are unsupported until Stallion has a trusted host security model. No iframe, bridge, or tool proxy is enabled.',
      ),
    ).toBeTruthy();
    expect(screen.queryByTitle('MCP tool UI github/create_issue')).toBeNull();
  });

  test('shows unsupported when success resolves to a non-frameable resource URI', async () => {
    mockResolver({
      success: true,
      data: {
        status: 'success',
        ref: 'github/create_issue',
        serverId: 'github',
        toolName: 'create_issue',
        resourceUri: 'ui://github/create_issue',
      },
    });

    renderFrame({ ref: 'github/create_issue' });

    expect(await screen.findByText('MCP UI unsupported')).toBeTruthy();
    expect(screen.queryByTitle('MCP tool UI github/create_issue')).toBeNull();
  });

  test('shows error when the resolver transport fails', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
      json: async () => ({ success: false, error: 'resolver failed' }),
    });

    renderFrame({ ref: 'github/create_issue' });

    expect(await screen.findByText('MCP UI failed to load')).toBeTruthy();
    expect(
      screen.getByText('Request failed: Internal Server Error'),
    ).toBeTruthy();
  });

  test('shows error when the resolver envelope reports failure', async () => {
    mockResolver({ success: false, error: 'resolver failed' });

    renderFrame({ ref: 'github/create_issue' });

    expect(await screen.findByText('MCP UI failed to load')).toBeTruthy();
    expect(screen.getByText('resolver failed')).toBeTruthy();
  });

  test('displays approval policy as requested but non-enforced', async () => {
    mockResolver({
      success: true,
      data: {
        status: 'success',
        ref: 'github/create_issue',
        serverId: 'github',
        toolName: 'create_issue',
        resourceUri: 'https://example.com/mcp-ui',
      },
    });

    renderFrame({ ref: 'github/create_issue', approvalPolicy: 'require' });

    expect(
      await screen.findByText(
        /Approval policy requested: require\. This milestone does not enforce MCP UI approvals/,
      ),
    ).toBeTruthy();
  });
});

function renderFrame({
  ref,
  fallbackComponent,
  fallbackComponentName,
  approvalPolicy,
}: {
  ref: string;
  fallbackComponent?: ReactNode;
  fallbackComponentName?: string;
  approvalPolicy?: 'inherit' | 'require' | 'read-only';
}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MCPToolUIFrame
        component={{ kind: 'mcp-tool-ui', ref, approvalPolicy }}
        fallbackComponent={fallbackComponent}
        fallbackComponentName={fallbackComponentName}
      />
    </QueryClientProvider>,
  );
}

function mockResolver(body: unknown) {
  fetchMock.mockResolvedValue({
    ok: true,
    statusText: 'OK',
    json: async () => body,
  });
}
