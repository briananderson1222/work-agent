import type {
  ConnectionStatus,
  Prerequisite,
} from '@stallion-ai/contracts/tool';
import type { ProviderAdapterShape } from '../providers/adapter-shape.js';

export type RuntimeAdapterReadinessState =
  | 'configured'
  | 'runtime_connection_missing'
  | 'unavailable_prerequisites'
  | 'unusable_for_chat';

export interface RuntimeAdapterReadiness {
  state: RuntimeAdapterReadinessState;
  ready: boolean;
  enabled: boolean;
  runtimeId: string;
  provider: string;
  capabilities: string[];
  prerequisites: Prerequisite[];
  missingPrerequisites: Prerequisite[];
  reason?: string;
}

export function requiredMissingPrerequisites(
  prerequisites: Prerequisite[],
): Prerequisite[] {
  return prerequisites.filter(
    (prerequisite) =>
      prerequisite.category === 'required' &&
      prerequisite.status !== 'installed',
  );
}

export function hasRequiredMissingPrerequisites(
  prerequisites: Prerequisite[],
): boolean {
  return requiredMissingPrerequisites(prerequisites).length > 0;
}

export function resolveRuntimeAdapterReadiness({
  adapter,
  runtimeId,
  enabled,
  prerequisites,
}: {
  adapter: ProviderAdapterShape;
  runtimeId: string;
  enabled: boolean;
  prerequisites: Prerequisite[];
}): RuntimeAdapterReadiness {
  const capabilities = [...adapter.metadata.capabilities];
  const missingPrerequisites = requiredMissingPrerequisites(prerequisites);
  if (!enabled) {
    return {
      state: 'runtime_connection_missing',
      ready: false,
      enabled,
      runtimeId,
      provider: adapter.provider,
      capabilities,
      prerequisites,
      missingPrerequisites,
      reason: 'Runtime connection is disabled.',
    };
  }
  if (missingPrerequisites.length > 0) {
    return {
      state: 'unavailable_prerequisites',
      ready: false,
      enabled,
      runtimeId,
      provider: adapter.provider,
      capabilities,
      prerequisites,
      missingPrerequisites,
      reason: 'Required runtime prerequisites are missing.',
    };
  }
  if (!capabilities.includes('agent-runtime')) {
    return {
      state: 'unusable_for_chat',
      ready: false,
      enabled,
      runtimeId,
      provider: adapter.provider,
      capabilities,
      prerequisites,
      missingPrerequisites,
      reason: 'Runtime does not expose agent chat execution.',
    };
  }
  return {
    state: 'configured',
    ready: true,
    enabled,
    runtimeId,
    provider: adapter.provider,
    capabilities,
    prerequisites,
    missingPrerequisites,
  };
}

export function connectionStatusFromRuntimeReadiness(
  readiness: Pick<RuntimeAdapterReadiness, 'enabled' | 'state'>,
): ConnectionStatus {
  if (!readiness.enabled) return 'disabled';
  if (readiness.state === 'unavailable_prerequisites') {
    return 'missing_prerequisites';
  }
  if (readiness.state === 'unusable_for_chat') {
    return 'degraded';
  }
  return 'ready';
}
