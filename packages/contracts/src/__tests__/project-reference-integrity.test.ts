import { describe, expect, test } from 'vitest';
import {
  availableAgentSlugsForProject,
  normalizeProjectAgentScope,
  projectAllowsAgent,
  validateLayoutAgentReferences,
  validateProjectAgentScope,
} from '../project-reference-integrity';

describe('project reference integrity', () => {
  test('distinguishes unscoped projects from explicit empty agent scopes', () => {
    expect(normalizeProjectAgentScope(undefined)).toBeUndefined();
    expect(normalizeProjectAgentScope(['alpha', 'alpha', ''])).toEqual([
      'alpha',
    ]);
    expect(projectAllowsAgent(undefined, 'alpha')).toBe(true);
    expect(projectAllowsAgent([], 'alpha')).toBe(false);
    expect(availableAgentSlugsForProject(undefined, ['alpha', 'beta'])).toEqual(
      ['alpha', 'beta'],
    );
    expect(availableAgentSlugsForProject([], ['alpha', 'beta'])).toEqual([]);
  });

  test('reports stale project and layout agent references', () => {
    const diagnostics = validateProjectAgentScope(
      { agents: ['alpha', 'missing'] },
      { knownAgentSlugs: ['alpha'] },
    );
    expect(diagnostics).toEqual([
      expect.objectContaining({
        code: 'unknown_project_agent',
        refType: 'agent',
        refId: 'missing',
      }),
    ]);

    expect(
      validateLayoutAgentReferences(
        { agents: ['alpha'] },
        {
          config: {
            availableAgents: ['alpha', 'beta'],
            defaultAgent: 'beta',
          },
        },
        { knownAgentSlugs: ['alpha', 'beta'] },
      ).map((diagnostic) => diagnostic.code),
    ).toEqual([
      'layout_agent_outside_project_scope',
      'layout_default_agent_not_available',
    ]);
  });
});
