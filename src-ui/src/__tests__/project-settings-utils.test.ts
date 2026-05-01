import { describe, expect, test } from 'vitest';
import {
  buildProjectForm,
  buildProjectSavePayload,
  getKnowledgeTimeAgo,
} from '../views/project-settings/utils';

describe('project-settings utils', () => {
  test('buildProjectForm normalizes optional project fields', () => {
    expect(
      buildProjectForm({
        name: 'Demo',
        icon: undefined,
        description: undefined,
        defaultModel: undefined,
        workingDirectory: undefined,
        agents: undefined,
      } as any),
    ).toEqual({
      name: 'Demo',
      icon: '',
      description: '',
      defaultModel: '',
      workingDirectory: '',
      agents: undefined,
    });
  });

  test('getKnowledgeTimeAgo formats recent durations', () => {
    const now = new Date('2026-01-01T12:00:00.000Z').getTime();
    expect(getKnowledgeTimeAgo('2026-01-01T11:59:30.000Z', now)).toBe(
      'just now',
    );
    expect(getKnowledgeTimeAgo('2026-01-01T11:00:00.000Z', now)).toBe('1h ago');
  });

  test('buildProjectSavePayload serializes unscoped agents as null so updates clear saved scopes', () => {
    expect(
      buildProjectSavePayload({
        name: 'Demo',
        icon: '',
        description: '',
        defaultModel: '',
        workingDirectory: '',
        agents: undefined,
      }),
    ).toEqual({
      name: 'Demo',
      icon: '',
      description: '',
      defaultModel: '',
      workingDirectory: undefined,
      agents: null,
    });
  });
});
