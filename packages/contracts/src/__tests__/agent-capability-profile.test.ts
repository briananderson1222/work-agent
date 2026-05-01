import { describe, expect, test } from 'vitest';
import {
  getAgentEditorTabs,
  requiresAgentPromptForType,
  resolveAgentTypeFromRuntimeConnection,
} from '../agent-capability-profile';
import { requiresAgentPromptForRuntime } from '../agent-validation';

describe('agent capability profile', () => {
  test('classifies managed, connected, and ACP runtimes consistently', () => {
    expect(resolveAgentTypeFromRuntimeConnection()).toBe('managed');
    expect(resolveAgentTypeFromRuntimeConnection('bedrock-runtime')).toBe(
      'managed',
    );
    expect(resolveAgentTypeFromRuntimeConnection('acp')).toBe('acp');
    expect(
      resolveAgentTypeFromRuntimeConnection('codex-runtime', {
        config: { executionClass: 'connected' },
      }),
    ).toBe('connected');
    expect(
      resolveAgentTypeFromRuntimeConnection('strands-runtime', {
        config: { executionClass: 'managed' },
      }),
    ).toBe('managed');
  });

  test('keeps prompt and editor affordances tied to agent type', () => {
    expect(requiresAgentPromptForType('managed')).toBe(true);
    expect(requiresAgentPromptForType('connected')).toBe(false);
    expect(requiresAgentPromptForRuntime('bedrock-runtime')).toBe(true);
    expect(requiresAgentPromptForRuntime('ollama-runtime')).toBe(true);
    expect(requiresAgentPromptForRuntime('codex-runtime')).toBe(false);
    expect(getAgentEditorTabs('managed').map((tab) => tab.key)).toEqual([
      'basic',
      'skills',
      'tools',
      'commands',
    ]);
    expect(getAgentEditorTabs('connected').map((tab) => tab.key)).toEqual([
      'basic',
      'runtime',
    ]);
    expect(getAgentEditorTabs('acp').map((tab) => tab.key)).toEqual([
      'basic',
      'connection',
    ]);
  });
});
