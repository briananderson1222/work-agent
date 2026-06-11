import { describe, expect, test } from 'vitest';
import { getPathForView, resolveViewFromPath } from '../app-shell/routing';

describe('app-shell routing', () => {
  test('resolveViewFromPath maps agent, connection, and project routes', () => {
    expect(resolveViewFromPath('/agents/new')).toEqual({ type: 'agent-new' });
    expect(resolveViewFromPath('/connections/providers/demo')).toEqual({
      type: 'connections-provider-edit',
      id: 'demo',
    });
    expect(resolveViewFromPath('/connections/runtimes')).toEqual({
      type: 'connections-runtimes',
    });
    expect(resolveViewFromPath('/connections/acp')).toEqual({
      type: 'connections-acp',
    });
    expect(resolveViewFromPath('/projects/demo/layouts/coding')).toEqual({
      type: 'layout',
      projectSlug: 'demo',
      layoutSlug: 'coding',
    });
    expect(resolveViewFromPath('/projects/demo/session-board')).toEqual({
      type: 'project-session-board',
      slug: 'demo',
    });
  });

  test('resolveViewFromPath sends skills and plugins deep links to the Registry', () => {
    expect(resolveViewFromPath('/skills')).toEqual({
      type: 'registry',
      tab: 'skills',
    });
    expect(resolveViewFromPath('/skills/Review%20Skill')).toEqual({
      type: 'registry',
      tab: 'skills',
      itemId: 'Review Skill',
    });
    expect(resolveViewFromPath('/plugins')).toEqual({
      type: 'registry',
      tab: 'installed',
    });
    expect(resolveViewFromPath('/plugins/demo-layout')).toEqual({
      type: 'registry',
      tab: 'installed',
    });
    expect(resolveViewFromPath('/manage/plugins')).toEqual({
      type: 'registry',
      tab: 'installed',
    });
    expect(resolveViewFromPath('/registry')).toEqual({ type: 'registry' });
    expect(resolveViewFromPath('/registry/integrations')).toEqual({
      type: 'registry',
      tab: 'integrations',
    });
    expect(resolveViewFromPath('/registry/unknown')).toEqual({
      type: 'registry',
    });
  });

  test('resolveViewFromPath falls back to last project state', () => {
    expect(
      resolveViewFromPath('/', {
        lastProject: 'alpha',
        lastProjectLayout: 'coding',
      }),
    ).toEqual({
      type: 'layout',
      projectSlug: 'alpha',
      layoutSlug: 'coding',
    });
    expect(
      resolveViewFromPath('/', {
        lastProject: 'alpha',
      }),
    ).toEqual({
      type: 'project',
      slug: 'alpha',
    });
  });

  test('resolveViewFromPath resolves the root route to home, never the project form', () => {
    // First run (no persisted project state): stay on home while the home
    // effect resolves the seeded chat project — do not flash project-new.
    expect(resolveViewFromPath('/')).toEqual({ type: 'home' });
    expect(
      resolveViewFromPath('/', { lastProject: null, lastProjectLayout: null }),
    ).toEqual({ type: 'home' });
    // Project creation stays reachable explicitly.
    expect(resolveViewFromPath('/projects/new')).toEqual({
      type: 'project-new',
    });
  });

  test('resolveViewFromPath keeps root restore and playbook compatibility aliases distinct', () => {
    expect(resolveViewFromPath('/')).toEqual({ type: 'home' });
    expect(
      resolveViewFromPath('/', {
        lastProject: 'alpha',
        lastProjectLayout: 'coding',
      }),
    ).toEqual({
      type: 'layout',
      projectSlug: 'alpha',
      layoutSlug: 'coding',
    });
    expect(resolveViewFromPath('/playbooks')).toEqual({ type: 'playbooks' });
    expect(resolveViewFromPath('/prompts')).toEqual({ type: 'playbooks' });
    expect(resolveViewFromPath('/manage/prompts')).toEqual({
      type: 'playbooks',
    });
  });

  test('getPathForView serializes navigable views', () => {
    expect(getPathForView({ type: 'home' })).toBe('/');
    expect(getPathForView({ type: 'agents' })).toBe('/agents');
    expect(getPathForView({ type: 'agent-tools', slug: 'planner' })).toBe(
      '/agents/planner/tools',
    );
    expect(
      getPathForView({
        type: 'layout',
        projectSlug: 'alpha',
        layoutSlug: 'coding',
      }),
    ).toBe('/projects/alpha/layouts/coding');
    expect(
      getPathForView({ type: 'project-session-board', slug: 'alpha' }),
    ).toBe('/projects/alpha/session-board');
    expect(getPathForView({ type: 'connections-runtimes' })).toBe(
      '/connections/runtimes',
    );
    expect(getPathForView({ type: 'connections-acp' })).toBe(
      '/connections/acp',
    );
    expect(getPathForView({ type: 'registry' })).toBe('/registry');
    expect(getPathForView({ type: 'registry', tab: 'skills' })).toBe(
      '/registry/skills',
    );
    expect(
      getPathForView({ type: 'registry', tab: 'skills', itemId: 'My Skill' }),
    ).toBe('/skills/My%20Skill');
    expect(getPathForView({ type: 'registry', tab: 'installed' })).toBe(
      '/plugins',
    );
  });
});
