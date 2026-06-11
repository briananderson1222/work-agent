/**
 * @vitest-environment jsdom
 */

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { LayoutDefinition } from '../types';

const { getLayoutMock } = vi.hoisted(() => ({
  getLayoutMock: vi.fn(),
}));

const { mcpToolUIFrameMock } = vi.hoisted(() => ({
  mcpToolUIFrameMock: vi.fn(),
}));

vi.mock('@stallion-ai/sdk', () => ({
  FullScreenError: ({ title }: { title: string }) => <div>{title}</div>,
  LayoutHeader: ({ title }: { title: string }) => <header>{title}</header>,
  // DefaultLayout renders ChatSetupNotice, which reads the system status.
  useSystemStatusQuery: () => ({ data: undefined }),
}));

vi.mock('../components/ChatSetupNotice', () => ({
  // Not under test here; it needs navigation + system-status providers.
  ChatSetupNotice: () => null,
}));

vi.mock('../core/PluginRegistry', () => ({
  pluginRegistry: {
    getLayout: getLayoutMock,
  },
}));

vi.mock('../components/mcp-ui/MCPToolUIFrame', () => ({
  MCPToolUIFrame: mcpToolUIFrameMock,
}));

vi.mock('@/utils/logger', () => ({
  log: {
    api: vi.fn(),
    plugin: vi.fn(),
  },
}));

import { LayoutRenderer } from '../layouts';

function PluginLayout() {
  return <div>Plugin layout rendered</div>;
}

function FallbackLayout() {
  return <div>Fallback layout rendered</div>;
}

function renderSingleTab(
  component: LayoutDefinition['tabs'][number]['component'],
) {
  const layout: LayoutDefinition = {
    name: 'Dispatch Test Layout',
    slug: 'dispatch-test',
    tabs: [
      {
        id: 'main',
        label: 'Main',
        component,
      },
    ],
  };

  render(
    <LayoutRenderer
      layout={layout}
      activeTab={layout.tabs[0]}
      activeTabId="main"
    />,
  );
}

describe('LayoutRenderer component dispatch', () => {
  beforeEach(() => {
    getLayoutMock.mockReset();
    mcpToolUIFrameMock.mockReset();
    mcpToolUIFrameMock.mockImplementation(
      ({
        component,
        fallbackComponent: FallbackComponent,
        fallbackComponentName,
      }: {
        component: { ref: string };
        fallbackComponent?: () => JSX.Element;
        fallbackComponentName?: string;
      }) => (
        <div>
          <div>MCP frame rendered: {component.ref}</div>
          {fallbackComponentName ? (
            <div>Fallback name: {fallbackComponentName}</div>
          ) : null}
          {FallbackComponent ? <FallbackComponent /> : null}
        </div>
      ),
    );
  });

  test('renders legacy string components through the plugin registry', () => {
    getLayoutMock.mockReturnValue(PluginLayout);

    renderSingleTab('legacy-layout');

    expect(getLayoutMock).toHaveBeenCalledWith('legacy-layout');
    expect(screen.getByText('Plugin layout rendered')).toBeTruthy();
  });

  test('renders structured plugin refs through the plugin registry', () => {
    getLayoutMock.mockReturnValue(PluginLayout);

    renderSingleTab({ kind: 'plugin-component', name: 'structured-layout' });

    expect(getLayoutMock).toHaveBeenCalledWith('structured-layout');
    expect(screen.getByText('Plugin layout rendered')).toBeTruthy();
  });

  test('renders explicitly allowlisted builtin components without plugin lookup', () => {
    renderSingleTab({ kind: 'builtin-component', name: 'default' });

    expect(getLayoutMock).not.toHaveBeenCalled();
    expect(screen.getByText('Dispatch Test Layout')).toBeTruthy();
    expect(screen.getByText('Open Chat')).toBeTruthy();
  });

  test('renders unsupported state for unknown builtin components', () => {
    renderSingleTab({ kind: 'builtin-component', name: 'not-registered' });

    expect(getLayoutMock).not.toHaveBeenCalled();
    expect(screen.getByText('Unsupported layout tab')).toBeTruthy();
    expect(
      screen.getByText(
        'Builtin layout component "not-registered" is not supported.',
      ),
    ).toBeTruthy();
  });

  test('renders unsupported state for unknown component kinds', () => {
    renderSingleTab({ kind: 'future-component', name: 'later' } as any);

    expect(getLayoutMock).not.toHaveBeenCalled();
    expect(screen.getByText('Unsupported layout tab')).toBeTruthy();
    expect(
      screen.getByText(
        'This layout tab uses an unsupported layout component reference.',
      ),
    ).toBeTruthy();
  });

  test('renders MCP dispatch through the MCP UI frame without plugin lookup', () => {
    renderSingleTab({ kind: 'mcp-tool-ui', ref: 'server/tool' });

    expect(getLayoutMock).not.toHaveBeenCalled();
    expect(mcpToolUIFrameMock).toHaveBeenCalledWith(
      expect.objectContaining({
        component: { kind: 'mcp-tool-ui', ref: 'server/tool' },
      }),
      undefined,
    );
    expect(screen.getByText('MCP frame rendered: server/tool')).toBeTruthy();
  });

  test('passes resolved plugin fallback component to the MCP UI frame', () => {
    getLayoutMock.mockReturnValue(FallbackLayout);

    renderSingleTab({
      kind: 'mcp-tool-ui',
      ref: 'server/tool',
      fallbackComponent: 'plugin-fallback',
    } as any);

    expect(getLayoutMock).toHaveBeenCalledWith('plugin-fallback');
    expect(mcpToolUIFrameMock).toHaveBeenCalledWith(
      expect.objectContaining({
        component: {
          kind: 'mcp-tool-ui',
          ref: 'server/tool',
          fallbackComponent: 'plugin-fallback',
        },
        fallbackComponent: expect.any(Function),
        fallbackComponentName: 'plugin-fallback',
      }),
      undefined,
    );
    expect(screen.getByText('Fallback layout rendered')).toBeTruthy();
  });
});
