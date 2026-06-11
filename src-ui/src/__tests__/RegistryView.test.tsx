/**
 * @vitest-environment jsdom
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

const installedByTab = {
  agents: new Set<string>(),
  integrations: new Set<string>(),
  plugins: new Set<string>(),
  skills: new Set<string>(),
};
const mutationCalls: Array<{
  action: 'install' | 'uninstall';
  id: string;
  tab: 'agents' | 'integrations' | 'plugins' | 'skills';
}> = [];

const registryItems = {
  agents: [
    {
      id: 'agent-one',
      displayName: 'Agent One',
      description: 'Primary agent',
      version: '1.0.0',
    },
    {
      id: 'agent-two',
      displayName: 'Agent Two',
      description: 'Backup agent',
    },
  ],
  integrations: [
    {
      id: 'integration-one',
      displayName: 'Integration One',
      description: 'Registry integration',
      source: 'AIM',
    },
  ],
  plugins: [
    {
      id: 'demo-layout',
      displayName: 'Demo Layout',
      description: 'Starter plugin',
      source: '../demo-layout',
      version: '1.0.0',
    },
  ],
  skills: [
    {
      id: 'skill-one',
      displayName: 'Skill One',
      description: 'Registry skill',
      source: 'GitHub',
    },
  ],
} as const;

let installedSkillsMock: any[] = [];
let skillDetailMock: any;
const createLocalSkillMock = vi.fn().mockResolvedValue(undefined);
const updateLocalSkillMock = vi.fn().mockResolvedValue(undefined);
const convertSkillMock = vi.fn();

function makeMutation(tab: 'agents' | 'integrations' | 'plugins' | 'skills') {
  return {
    isPending: false,
    mutate: (
      variables: { id: string; action: 'install' | 'uninstall' },
      callbacks?: {
        onSuccess?: (result: {
          success: boolean;
          action: 'install' | 'uninstall';
        }) => void;
      },
    ) => {
      mutationCalls.push({ tab, ...variables });
      if (variables.action === 'install') {
        installedByTab[tab].add(variables.id);
      } else {
        installedByTab[tab].delete(variables.id);
      }
      callbacks?.onSuccess?.({
        success: true,
        action: variables.action,
      });
    },
    variables: null,
  };
}

vi.mock('@stallion-ai/sdk', () => ({
  useInstalledRegistryItemsQuery: (tab: string) => ({
    data:
      tab === 'skills'
        ? [
            ...registryItems.skills.filter((item) =>
              installedByTab.skills.has(item.id),
            ),
            ...installedSkillsMock,
          ]
        : registryItems[tab as keyof typeof registryItems].filter((item) =>
            installedByTab[tab as keyof typeof installedByTab].has(item.id),
          ),
    isLoading: false,
  }),
  useRegistryAgentActionMutation: () => makeMutation('agents'),
  useRegistryIntegrationActionMutation: () => makeMutation('integrations'),
  usePluginRegistryInstallMutation: () => makeMutation('plugins'),
  useRegistryItemsQuery: (tab: string) => ({
    data: registryItems[tab as keyof typeof registryItems].map((item) => ({
      ...item,
      installed: installedByTab[tab as keyof typeof installedByTab].has(
        item.id,
      ),
    })),
    isLoading: false,
  }),
  useRegistrySkillActionMutation: () => makeMutation('skills'),
  useSkillQuery: () => ({ data: skillDetailMock }),
  useCreateLocalSkillMutation: () => ({
    isPending: false,
    mutateAsync: createLocalSkillMock,
  }),
  useUpdateLocalSkillMutation: () => ({
    isPending: false,
    mutateAsync: updateLocalSkillMock,
  }),
  useConvertSkillToPlaybookMutation: () => ({
    isPending: false,
    mutate: convertSkillMock,
  }),
}));

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

const navigateMock = vi.fn();

vi.mock('../contexts/NavigationContext', () => ({
  useNavigation: () => ({
    navigate: navigateMock,
  }),
}));

const showToastMock = vi.fn();

vi.mock('../contexts/ToastContext', () => ({
  useToast: () => ({
    showToast: showToastMock,
  }),
}));

vi.mock('../views/plugin-management/InstalledPluginsPanel', () => ({
  InstalledPluginsPanel: ({
    onBrowseCatalog,
  }: {
    onBrowseCatalog?: () => void;
  }) => (
    <div data-testid="installed-plugins-panel">
      <button type="button" onClick={onBrowseCatalog}>
        Browse Registry
      </button>
    </div>
  ),
}));

import { RegistryView } from '../views/RegistryView';

afterEach(() => {
  for (const installedItems of Object.values(installedByTab)) {
    installedItems.clear();
  }
  mutationCalls.length = 0;
  navigateMock.mockReset();
  showToastMock.mockReset();
  createLocalSkillMock.mockClear();
  updateLocalSkillMock.mockClear();
  convertSkillMock.mockReset();
  installedSkillsMock = [];
  skillDetailMock = undefined;
});

describe('RegistryView', () => {
  test('renders the five registry tabs including Installed', () => {
    render(<RegistryView />);

    for (const label of [
      'Agents',
      'Skills',
      'Integrations',
      'Plugins',
      'Installed',
    ]) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
    }
  });

  test('uses selected-card preview actions for agents without mutating on card click', () => {
    const { rerender } = render(<RegistryView />);

    fireEvent.click(screen.getByRole('button', { name: /Agent Two/i }));

    expect(mutationCalls).toEqual([]);
    const detail = screen.getByTestId('registry-detail');
    expect(within(detail).getByText('Selected agent')).toBeTruthy();
    expect(
      within(detail).getByRole('button', { name: 'Install' }),
    ).toBeTruthy();

    fireEvent.click(within(detail).getByRole('button', { name: 'Install' }));

    expect(mutationCalls).toEqual([
      { id: 'agent-two', action: 'install', tab: 'agents' },
    ]);
    expect(screen.getByText('Installed Agent Two')).toBeTruthy();

    rerender(<RegistryView />);
    const installedDetail = screen.getByTestId('registry-detail');
    expect(
      within(installedDetail).getByRole('button', { name: 'Remove' }),
    ).toBeTruthy();

    fireEvent.click(
      within(installedDetail).getByRole('button', { name: 'Remove' }),
    );

    expect(mutationCalls).toEqual([
      { id: 'agent-two', action: 'install', tab: 'agents' },
      { id: 'agent-two', action: 'uninstall', tab: 'agents' },
    ]);
    expect(screen.getByText('Removed Agent Two')).toBeTruthy();
  });

  test.each([
    ['Skills', 'skills', 'skill-one', 'Skill One', 'GitHub'],
    ['Integrations', 'integrations', 'integration-one', 'Integration One'],
    ['Plugins', 'plugins', 'demo-layout', 'Demo Layout'],
  ] as const)('renders preview install/remove actions for %s', (tabLabel, tabKey, itemId, itemLabel, sourceLabel) => {
    const { rerender } = render(<RegistryView />);

    fireEvent.click(screen.getByRole('button', { name: tabLabel }));
    const detail = screen.getByTestId('registry-detail');
    expect(
      within(detail).getByText(`Selected ${tabKey.slice(0, -1)}`),
    ).toBeTruthy();
    if (sourceLabel) {
      expect(within(detail).getAllByText(sourceLabel).length).toBeGreaterThan(
        0,
      );
    }

    // The select target is the name/description row; the action button lives
    // outside it on the surrounding card so select clicks can't trigger it.
    const cardRow = screen.getByRole('button', {
      name: new RegExp(itemLabel),
    });
    const card = cardRow.closest('.page__card-loose') as HTMLElement;
    expect(cardRow.querySelector('.page__btn-secondary')).toBeNull();
    const cardInstallButton = card.querySelector(
      '.page__btn-secondary',
    ) as HTMLButtonElement | null;
    expect(cardInstallButton?.textContent).toMatch(/Install/);
    fireEvent.click(cardInstallButton!);

    expect(mutationCalls).toContainEqual({
      id: itemId,
      action: 'install',
      tab: tabKey,
    });
    expect(screen.getByText(`Installed ${itemLabel}`)).toBeTruthy();

    rerender(<RegistryView />);
    expect(
      within(screen.getByTestId('registry-detail')).getByRole('button', {
        name: /Remove/,
      }),
    ).toBeTruthy();
  });

  test('filters registry items by search and shows a no-match state', () => {
    render(<RegistryView />);

    fireEvent.change(screen.getByLabelText('Search agents'), {
      target: { value: 'backup' },
    });

    expect(screen.getByRole('button', { name: /Agent Two/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Agent One/i })).toBeNull();

    fireEvent.change(screen.getByLabelText('Search agents'), {
      target: { value: 'missing entry' },
    });

    expect(screen.getByText('No matching agents')).toBeTruthy();
    expect(
      screen.getByText('Adjust the search to browse more registry items.'),
    ).toBeTruthy();
  });

  test('installed tab hosts plugin management and respects /plugins deep links', () => {
    render(<RegistryView initialTab="installed" />);

    expect(screen.getByTestId('installed-plugins-panel')).toBeTruthy();

    // Browse Registry switches back to the plugin catalog tab.
    fireEvent.click(screen.getByRole('button', { name: 'Browse Registry' }));
    expect(screen.getByLabelText('Search plugins')).toBeTruthy();
  });

  test('skills tab lists installed local skills alongside the catalog with source labels', () => {
    installedSkillsMock = [
      {
        name: 'my-local-skill',
        description: 'Created locally',
        source: 'local',
        path: '/tmp/skills/my-local-skill/SKILL.md',
        installed: true,
      },
    ];

    render(<RegistryView initialTab="skills" />);

    expect(screen.getByText('my-local-skill')).toBeTruthy();
    expect(screen.getAllByText('Skill One').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Local').length).toBeGreaterThan(0);
  });

  test('skills tab creates a local skill from the New Skill form', async () => {
    render(<RegistryView initialTab="skills" />);

    fireEvent.click(screen.getByRole('button', { name: '+ New Skill' }));
    const detail = screen.getByTestId('registry-detail');
    const inputs = detail.querySelectorAll('input.editor-input');
    fireEvent.change(inputs[0]!, { target: { value: 'Planning Skill' } });
    fireEvent.change(inputs[1]!, { target: { value: 'Plan a task' } });
    fireEvent.change(detail.querySelector('textarea')!, {
      target: { value: 'Plan {{task}}' },
    });
    fireEvent.click(within(detail).getByRole('button', { name: 'Create' }));

    expect(createLocalSkillMock).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Planning Skill',
        description: 'Plan a task',
        body: 'Plan {{task}}',
      }),
    );
    expect(await screen.findByText('Skill saved')).toBeTruthy();
  });

  test('skills tab edits local skills and guards unsaved changes on tab switch', async () => {
    installedSkillsMock = [
      {
        name: 'my-local-skill',
        description: 'Created locally',
        source: 'local',
        installed: true,
      },
    ];
    skillDetailMock = {
      name: 'my-local-skill',
      description: 'Created locally',
      body: 'Do the thing',
      source: 'local',
    };

    render(<RegistryView initialTab="skills" initialItemId="my-local-skill" />);

    expect(screen.getByText('Source: local')).toBeTruthy();
    const detail = screen.getByTestId('registry-detail');
    const description = detail.querySelectorAll('input.editor-input')[1]!;
    fireEvent.change(description, {
      target: { value: 'Updated description' },
    });

    // Dirty state guards tab switches with the discard modal.
    fireEvent.click(screen.getByRole('button', { name: 'Agents' }));
    expect(screen.getByText(/Discard them\?/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    fireEvent.click(within(detail).getByRole('button', { name: 'Save' }));
    expect(updateLocalSkillMock).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'my-local-skill',
        description: 'Updated description',
        body: 'Do the thing',
      }),
    );
    expect(await screen.findByText('Skill saved')).toBeTruthy();
  });

  test('skills tab keeps registry skills read-only and opens playbook conversion', () => {
    installedByTab.skills.add('skill-one');
    skillDetailMock = {
      name: 'skill-one',
      description: 'Registry skill',
      body: 'Registry managed body',
      source: 'registry',
    };
    installedSkillsMock = [];

    render(<RegistryView initialTab="skills" initialItemId="skill-one" />);

    const detail = screen.getByTestId('registry-detail');
    expect(within(detail).queryByRole('button', { name: 'Save' })).toBeNull();
    expect(
      (detail.querySelector('textarea') as HTMLTextAreaElement).disabled,
    ).toBe(true);
    expect(
      within(detail).getByRole('button', { name: 'Remove from workspace' }),
    ).toBeTruthy();

    fireEvent.click(
      within(detail).getByRole('button', { name: 'Create Playbook' }),
    );
    expect(screen.getByText('Create Playbook From Skill')).toBeTruthy();
  });
});
