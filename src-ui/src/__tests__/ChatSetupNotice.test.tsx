/**
 * @vitest-environment jsdom
 */

import type { SystemStatus } from '@stallion-ai/sdk';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

let currentStatus: SystemStatus | null = null;
const navigate = vi.fn();

vi.mock('../hooks/useSystemStatus', () => ({
  useSystemStatus: () => ({
    data: currentStatus,
    isLoading: false,
    isError: false,
  }),
}));

vi.mock('../contexts/NavigationContext', () => ({
  useNavigation: () => ({
    navigate,
  }),
}));

import { ChatSetupNotice } from '../components/ChatSetupNotice';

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

describe('ChatSetupNotice', () => {
  beforeEach(() => {
    currentStatus = createStatus();
    navigate.mockReset();
  });

  test('shows the first-message CTA when nothing is configured', () => {
    render(<ChatSetupNotice />);

    expect(screen.getByTestId('chat-setup-notice')).toBeTruthy();
    expect(
      screen.getByText('Connect an AI model to send your first message'),
    ).toBeTruthy();
  });

  test('routes the primary action to provider setup', () => {
    render(<ChatSetupNotice />);

    fireEvent.click(screen.getByText('Manage Connections'));
    expect(navigate).toHaveBeenCalledWith('/connections/providers');
  });

  test('routes runtime-only guidance to runtime connections', () => {
    currentStatus = createStatus({
      recommendation: {
        code: 'runtime-only',
        type: 'runtimes',
        actionLabel: 'Review runtimes',
        title: 'A runtime is available before chat is configured',
        detail:
          'Connected runtimes are detectable, but there is still no explicit chat-capable model connection configured.',
      },
      clis: { codex: true },
    });

    render(<ChatSetupNotice />);

    expect(
      screen.getByText('We found an AI runtime on your machine'),
    ).toBeTruthy();
    fireEvent.click(screen.getByText('Review Runtimes'));
    expect(navigate).toHaveBeenCalledWith('/connections/runtimes');
  });

  test('shows detection-led guidance with badges when Ollama is reachable', () => {
    currentStatus = createStatus({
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
      ready: true,
    });

    render(<ChatSetupNotice />);

    expect(screen.getByText('Ollama is available')).toBeTruthy();
    expect(screen.getByText('Detected: Ollama')).toBeTruthy();
  });

  test('renders nothing once a chat-ready model is configured', () => {
    currentStatus = createStatus({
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
      ready: true,
    });

    render(<ChatSetupNotice />);

    expect(screen.queryByTestId('chat-setup-notice')).toBeNull();
  });

  test('renders nothing while status has not loaded yet', () => {
    currentStatus = null;

    render(<ChatSetupNotice />);

    expect(screen.queryByTestId('chat-setup-notice')).toBeNull();
  });
});
