import type { AgentSpec } from './agent';
import { resolveAgentTypeFromRuntimeConnection } from './agent-capability-profile.js';

export function requiresAgentPromptForRuntime(
  runtimeConnectionId?: string | null,
): boolean {
  return (
    resolveAgentTypeFromRuntimeConnection(runtimeConnectionId) === 'managed'
  );
}

export function requiresAgentPrompt(
  spec: Pick<AgentSpec, 'execution'>,
): boolean {
  return requiresAgentPromptForRuntime(spec.execution?.runtimeConnectionId);
}
