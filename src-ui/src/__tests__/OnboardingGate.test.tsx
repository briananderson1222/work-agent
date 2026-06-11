/**
 * @vitest-environment jsdom
 */

import type { SystemStatus } from '@stallion-ai/sdk';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

let currentStatus: SystemStatus | null = null;
let statusIsError = false;

vi.mock('../hooks/useSystemStatus', () => ({
  useSystemStatus: () => ({
    data: currentStatus,
    isLoading: false,
    isError: statusIsError,
  }),
}));

vi.mock('../lib/serverHealth', () => ({
  checkServerHealth: vi.fn(),
}));

vi.mock('@stallion-ai/connect', () => ({
  useConnections: () => ({
    apiBase: 'http://localhost:3242',
    activeConnection: { name: 'Local server' },
  }),
  ConnectionManagerModal: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div>Connection manager</div> : null,
}));

vi.mock('@stallion-ai/sdk', () => ({
  FullScreenLoader: ({ label }: { label: string }) => <div>{label}</div>,
  FullScreenError: ({
    title,
    description,
  }: {
    title: string;
    description: string;
  }) => (
    <div>
      <div>{title}</div>
      <div>{description}</div>
    </div>
  ),
}));

import { OnboardingGate } from '../components/OnboardingGate';

function createStatus(overrides: Partial<SystemStatus> = {}): SystemStatus {
  return {
    prerequisites: [],
    acp: {
      connected: false,
      connections: [],
    },
    providers: {
      configuredChatReady: false,
      configured: [],
      detected: {
        ollama: false,
        bedrock: false,
      },
    },
    clis: {},
    recommendation: {
      code: 'unconfigured',
      type: 'connections',
      actionLabel: 'Open Connections',
      title: 'No usable AI path is configured yet',
      detail:
        'Start Ollama locally or add a provider/runtime connection to make Stallion ready for first-run chat.',
    },
    ready: false,
    ...overrides,
  };
}

describe('OnboardingGate', () => {
  beforeEach(() => {
    currentStatus = createStatus();
    statusIsError = false;
  });

  test('renders the app without a blocking setup launcher when no model is configured', () => {
    render(
      <OnboardingGate>
        <div>App</div>
      </OnboardingGate>,
    );

    // Model-setup guidance moved into the chat empty state (ChatSetupNotice);
    // the gate only blocks for server-connect failures.
    expect(screen.getByText('App')).toBeTruthy();
    expect(screen.queryByTestId('setup-launcher')).toBeNull();
    expect(screen.queryByText('Connect an AI model to get started')).toBeNull();
  });

  test('blocks with a full-screen error when the server was never reachable', () => {
    currentStatus = null;
    statusIsError = true;

    render(
      <OnboardingGate>
        <div>App</div>
      </OnboardingGate>,
    );

    expect(screen.getByText("Can't reach server")).toBeTruthy();
    expect(screen.queryByText('App')).toBeNull();
  });

  test('keeps the app usable with a reconnect banner after losing a working connection', () => {
    currentStatus = createStatus({ ready: true });
    const { rerender } = render(
      <OnboardingGate>
        <div>App</div>
      </OnboardingGate>,
    );

    expect(screen.getByText('App')).toBeTruthy();

    currentStatus = null;
    statusIsError = true;
    rerender(
      <OnboardingGate>
        <div>App</div>
      </OnboardingGate>,
    );

    expect(screen.getByText('App')).toBeTruthy();
    expect(screen.getByText('Local server')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Manage' })).toBeTruthy();
  });
});
