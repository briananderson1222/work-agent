import type { SystemStatus } from '@stallion-ai/sdk';
import { connectionTypeLabel } from '../utils/execution';

type ConfiguredProvider = NonNullable<
  SystemStatus['providers']
>['configured'][number];

export interface SetupBannerContent {
  title: string;
  description: string;
  actionLabel: string;
  badges: string[];
  actionTarget: 'providers' | 'runtimes' | 'connections';
}

export type SetupBannerVariant =
  | 'hidden'
  | 'detected-provider'
  | 'runtime-only'
  | 'configured-no-chat'
  | 'unconfigured';

function configuredProviders(status: SystemStatus): ConfiguredProvider[] {
  return status.providers?.configured ?? [];
}

function enabledConfiguredProviders(
  status: SystemStatus,
): ConfiguredProvider[] {
  return configuredProviders(status).filter((provider) => provider.enabled);
}

export function configuredLlmProviders(
  status: SystemStatus,
): ConfiguredProvider[] {
  return enabledConfiguredProviders(status).filter((provider) =>
    provider.capabilities.includes('llm'),
  );
}

export function setupBannerVariant(status: SystemStatus): SetupBannerVariant {
  if (status.acp.connected) {
    return 'hidden';
  }

  if (
    status.providers?.configuredChatReady ||
    status.recommendation?.code === 'configured-chat-ready'
  ) {
    return 'hidden';
  }

  if (status.recommendation?.code === 'configured-no-chat') {
    return 'configured-no-chat';
  }

  if (status.recommendation?.code === 'detected-provider') {
    return 'detected-provider';
  }
  if (status.recommendation?.code === 'runtime-only') {
    return 'runtime-only';
  }

  const configured = configuredProviders(status);
  if (
    configured.some((provider) => provider.capabilities.includes('llm')) &&
    configuredLlmProviders(status).length === 0
  ) {
    return 'configured-no-chat';
  }

  const detected = status.providers?.detected;
  if (detected?.ollama || detected?.bedrock) {
    return 'detected-provider';
  }

  return 'unconfigured';
}

export function shouldShowSetupBanner(status: SystemStatus): boolean {
  return setupBannerVariant(status) !== 'hidden';
}

export function buildSetupBannerContent(
  status: SystemStatus,
): SetupBannerContent {
  const configured = configuredProviders(status).filter((provider) =>
    provider.capabilities.includes('llm'),
  );
  const enabledProviders = configuredLlmProviders(status);

  switch (setupBannerVariant(status)) {
    case 'detected-provider': {
      const detectedProviderLabel =
        status.recommendation?.detectedProviderLabel ||
        (status.providers?.detected?.ollama
          ? 'Ollama'
          : status.providers?.detected?.bedrock
            ? 'Amazon Bedrock'
            : 'Provider');
      return {
        title:
          status.recommendation?.title ||
          `${detectedProviderLabel} is available`,
        description:
          status.recommendation?.detail ||
          `We found ${detectedProviderLabel} on your machine. Open Connections to finish setting it up for chat.`,
        actionLabel: 'Review Connections',
        badges: [`Detected: ${detectedProviderLabel}`],
        actionTarget: 'providers',
      };
    }
    case 'configured-no-chat':
      return {
        title: 'Connect an AI model to start chatting',
        description:
          'You have connections set up, but none of them can chat yet. Add or enable a model connection in Connections.',
        actionLabel: 'Manage Connections',
        badges: configured.map((provider) =>
          provider.enabled
            ? `Configured: ${connectionTypeLabel(provider.type)}`
            : `Disabled: ${connectionTypeLabel(provider.type)}`,
        ),
        actionTarget: 'providers',
      };
    case 'runtime-only':
      return {
        title: 'We found an AI runtime on your machine',
        description:
          'No model is connected for chat yet. Review your runtimes or add a model connection to start chatting.',
        actionLabel: 'Review Runtimes',
        badges: [],
        actionTarget: 'runtimes',
      };
    case 'hidden':
      return {
        title: '',
        description: '',
        actionLabel: '',
        badges: [],
        actionTarget: 'connections',
      };
    default:
      return {
        title: 'Connect an AI model to get started',
        description:
          'Add a model connection in Connections to start chatting. You can connect other AI providers later.',
        actionLabel: 'Manage Connections',
        badges: enabledProviders.map(
          (provider) => `Configured: ${connectionTypeLabel(provider.type)}`,
        ),
        actionTarget: 'providers',
      };
  }
}

/** Resolve a setup action target to its Connections route. */
export function setupTargetPath(
  target: SetupBannerContent['actionTarget'],
): string {
  switch (target) {
    case 'providers':
      return '/connections/providers';
    case 'runtimes':
      return '/connections/runtimes';
    default:
      return '/connections';
  }
}

/**
 * Model-setup content for the chat empty state. Returns null when a
 * chat-ready model is configured (nothing to show). Reuses the setup-banner
 * variants; only the unconfigured copy is rephrased around sending the first
 * message, since the user is already looking at the chat.
 */
export function buildChatSetupNoticeContent(
  status: SystemStatus,
): SetupBannerContent | null {
  if (!shouldShowSetupBanner(status)) {
    return null;
  }
  const content = buildSetupBannerContent(status);
  if (setupBannerVariant(status) === 'unconfigured') {
    return {
      ...content,
      title: 'Connect an AI model to send your first message',
    };
  }
  return content;
}
