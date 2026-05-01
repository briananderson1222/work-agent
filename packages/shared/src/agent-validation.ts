import type { AgentSpec } from '@stallion-ai/contracts/agent';
import { requiresAgentPromptForRuntime as contractRequiresAgentPromptForRuntime } from '@stallion-ai/contracts/agent-validation';

export function requiresAgentPromptForRuntime(
  runtimeConnectionId?: string | null,
): boolean {
  return contractRequiresAgentPromptForRuntime(runtimeConnectionId);
}

export function requiresAgentPrompt(
  spec: Pick<AgentSpec, 'execution'>,
): boolean {
  return requiresAgentPromptForRuntime(spec.execution?.runtimeConnectionId);
}
