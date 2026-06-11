/**
 * @vitest-environment jsdom
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { AgentEditorRuntimeTab } from '../views/agent-editor/AgentEditorRuntimeTab';
import {
  buildModelPickerGroups,
  findModelPickerOption,
} from '../views/agent-editor/modelPicker';
import type { AgentFormData } from '../views/agent-editor/types';

const runtimeConnections = [
  {
    id: 'bedrock-runtime',
    kind: 'runtime',
    type: 'bedrock',
    name: 'Managed Runtime',
    enabled: true,
    capabilities: ['agent-runtime'],
    config: { executionClass: 'managed' },
    status: 'ready',
    prerequisites: [],
    runtimeCatalog: { source: 'none', models: [], fallbackModels: [] },
  },
  {
    id: 'claude-runtime',
    kind: 'runtime',
    type: 'claude',
    name: 'Claude Runtime',
    enabled: true,
    capabilities: ['agent-runtime'],
    config: { executionClass: 'connected' },
    status: 'ready',
    prerequisites: [],
    runtimeCatalog: {
      source: 'live',
      models: [
        {
          id: 'claude-sonnet-4',
          name: 'Claude Sonnet 4',
          originalId: 'claude-sonnet-4',
        },
      ],
      fallbackModels: [],
    },
  },
  {
    id: 'codex-runtime',
    kind: 'runtime',
    type: 'codex',
    name: 'Codex Runtime',
    enabled: true,
    capabilities: ['agent-runtime'],
    config: { executionClass: 'connected' },
    status: 'ready',
    prerequisites: [],
    runtimeCatalog: {
      source: 'live',
      models: [
        { id: 'gpt-5-codex', name: 'GPT-5 Codex', originalId: 'gpt-5-codex' },
      ],
      fallbackModels: [],
    },
  },
];

const modelConnections = [
  {
    id: 'ollama-local',
    kind: 'model',
    type: 'ollama',
    name: 'Ollama',
    enabled: true,
    capabilities: ['llm'],
    config: {
      modelOptions: [{ id: 'llama3', name: 'Llama 3', originalId: 'llama3' }],
    },
    status: 'ready',
    prerequisites: [],
  },
];

vi.mock('@stallion-ai/sdk', () => ({
  useRuntimeConnectionsQuery: () => ({
    data: runtimeConnections,
    isLoading: false,
  }),
  useModelConnectionsQuery: () => ({
    data: modelConnections,
    isLoading: false,
  }),
}));

function createForm(overrides: Partial<AgentFormData> = {}): AgentFormData {
  return {
    slug: 'agent-one',
    name: 'Agent One',
    description: '',
    prompt: '',
    modelId: 'claude-sonnet-4',
    region: '',
    guardrails: null,
    maxSteps: '',
    tools: { mcpServers: [], available: [], autoApprove: [] },
    execution: {
      runtimeConnectionId: 'claude-runtime',
      modelConnectionId: '',
      runtimeOptions: { thinking: true, effort: 'medium' },
    },
    icon: '',
    skills: [],
    prompts: [],
    ...overrides,
  };
}

function renderTab(form: AgentFormData, setForm = vi.fn()) {
  render(
    <AgentEditorRuntimeTab
      form={form}
      setForm={setForm}
      locked={false}
      onNavigate={vi.fn()}
    />,
  );
  return setForm;
}

describe('AgentEditorRuntimeTab model picker', () => {
  test('lists models grouped by the connection that provides them', () => {
    renderTab(createForm());

    const picker = screen.getByRole('combobox', { name: 'Model' });
    const groupLabels = [...picker.querySelectorAll('optgroup')].map((group) =>
      group.getAttribute('label'),
    );
    expect(groupLabels).toEqual([
      'Managed Runtime',
      'Ollama',
      'Claude Runtime',
      'Codex Runtime',
    ]);
    expect(
      screen.getByRole('option', { name: 'Claude Sonnet 4' }),
    ).toBeTruthy();
    expect(screen.getByRole('option', { name: 'GPT-5 Codex' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Llama 3' })).toBeTruthy();
    expect(
      screen.getByRole('option', { name: 'App default model' }),
    ).toBeTruthy();
    expect(
      screen.getByText('Choose which AI model this agent uses.'),
    ).toBeTruthy();
  });

  test('keeps Advanced collapsed when the config matches a pickable model', () => {
    renderTab(createForm());

    expect(screen.queryByLabelText('Runtime Connection')).toBeNull();
    expect(screen.queryByLabelText('Model Connection')).toBeNull();
    expect(screen.queryByLabelText('Model ID')).toBeNull();
    expect(
      screen
        .getByRole('button', { name: /Advanced/ })
        .getAttribute('aria-expanded'),
    ).toBe('false');
  });

  test('selecting a connected-runtime model sets the execution config coherently', () => {
    const setForm = renderTab(createForm());

    fireEvent.change(screen.getByRole('combobox', { name: 'Model' }), {
      target: { value: 'codex-runtime::::gpt-5-codex' },
    });

    const update = setForm.mock.calls[0]?.[0];
    expect(update).toBeTypeOf('function');
    const next = update(createForm());
    expect(next.modelId).toBe('gpt-5-codex');
    expect(next.execution).toEqual({
      runtimeConnectionId: 'codex-runtime',
      modelConnectionId: '',
      runtimeOptions: {},
    });
  });

  test('selecting a managed model sets runtime, model connection, and model id', () => {
    const setForm = renderTab(createForm());

    fireEvent.change(screen.getByRole('combobox', { name: 'Model' }), {
      target: { value: 'bedrock-runtime::ollama-local::llama3' },
    });

    const next = setForm.mock.calls[0][0](createForm());
    expect(next.modelId).toBe('llama3');
    expect(next.execution).toEqual({
      runtimeConnectionId: 'bedrock-runtime',
      modelConnectionId: 'ollama-local',
      runtimeOptions: {},
    });
  });

  test('keeps runtime options when the picked model stays on the same runtime', () => {
    const setForm = renderTab(createForm());

    fireEvent.change(screen.getByRole('combobox', { name: 'Model' }), {
      target: { value: 'claude-runtime::::' },
    });

    const next = setForm.mock.calls[0][0](createForm());
    expect(next.modelId).toBe('');
    expect(next.execution.runtimeOptions).toEqual({
      thinking: true,
      effort: 'medium',
    });
  });

  test('auto-expands Advanced and shows a custom option when the config is not pickable', () => {
    renderTab(createForm({ modelId: 'my-custom-model' }));

    expect(
      screen.getByRole('option', {
        name: 'Custom configuration (set in Advanced)',
      }),
    ).toBeTruthy();
    expect(screen.getByLabelText('Runtime Connection')).toBeTruthy();
    expect(screen.getByLabelText('Model ID')).toBeTruthy();
    expect((screen.getByLabelText('Model ID') as HTMLInputElement).value).toBe(
      'my-custom-model',
    );
  });

  test('Advanced toggle reveals the existing fields and Model ID still edits the form', () => {
    let next: AgentFormData | undefined;
    const setForm = vi.fn((update) => {
      next = typeof update === 'function' ? update(createForm()) : update;
    });
    renderTab(createForm(), setForm);

    fireEvent.click(screen.getByRole('button', { name: /Advanced/ }));

    expect(screen.getByLabelText('Runtime Connection')).toBeTruthy();
    expect(screen.queryByLabelText('Model Connection')).toBeNull();
    const modelIdInput = screen.getByLabelText('Model ID');
    expect(modelIdInput.getAttribute('placeholder')).toBe(
      'e.g. claude-opus-4-6',
    );

    fireEvent.change(modelIdInput, { target: { value: 'claude-opus-4-6' } });
    expect(next?.modelId).toBe('claude-opus-4-6');
  });

  test('shows Model Connection inside Advanced for the managed runtime', () => {
    renderTab(
      createForm({
        modelId: 'llama3',
        execution: {
          runtimeConnectionId: 'bedrock-runtime',
          modelConnectionId: 'ollama-local',
          runtimeOptions: {},
        },
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /Advanced/ }));

    expect(screen.getByLabelText('Model Connection')).toBeTruthy();
    expect(
      screen.getByText(
        'Which model connection to use for the managed runtime. Leave blank to use the app default.',
      ),
    ).toBeTruthy();
  });

  test('keeps the Thinking Budget settings and hint for the Claude runtime', () => {
    renderTab(createForm());

    expect(screen.getByLabelText('Thinking Budget')).toBeTruthy();
    expect(
      screen.getByText(
        'Controls how much reasoning the model does. Higher = more thorough, slower, costlier.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Enable by default')).toBeTruthy();
  });
});

describe('modelPicker helpers', () => {
  test('derives default-model options even when a runtime has no catalog', () => {
    const groups = buildModelPickerGroups({
      runtimeConnections: [
        {
          ...runtimeConnections[1],
          runtimeCatalog: undefined,
        },
      ] as never,
      modelConnections: [],
    });
    expect(groups).toEqual([
      {
        label: 'Claude Runtime',
        options: [
          {
            key: 'claude-runtime::::',
            label: 'Default model',
            kind: 'connected',
            runtimeConnectionId: 'claude-runtime',
            modelConnectionId: '',
            modelId: '',
          },
        ],
      },
    ]);
  });

  test('falls back to a model connection defaultModel when no options exist', () => {
    const groups = buildModelPickerGroups({
      runtimeConnections: [runtimeConnections[0]] as never,
      modelConnections: [
        {
          ...modelConnections[0],
          config: { defaultModel: 'llama3:8b' },
        },
      ] as never,
    });
    const ollamaGroup = groups.find((group) => group.label === 'Ollama');
    expect(ollamaGroup?.options).toEqual([
      {
        key: 'bedrock-runtime::ollama-local::llama3:8b',
        label: 'llama3:8b',
        kind: 'managed',
        runtimeConnectionId: 'bedrock-runtime',
        modelConnectionId: 'ollama-local',
        modelId: 'llama3:8b',
      },
    ]);
  });

  test('matching ignores stale model connection ids for connected runtimes', () => {
    const groups = buildModelPickerGroups({
      runtimeConnections: runtimeConnections as never,
      modelConnections: modelConnections as never,
    });
    expect(
      findModelPickerOption(groups, {
        runtimeConnectionId: 'claude-runtime',
        modelConnectionId: 'ollama-local',
        modelId: 'claude-sonnet-4',
      })?.label,
    ).toBe('Claude Sonnet 4');
    expect(
      findModelPickerOption(groups, {
        runtimeConnectionId: 'bedrock-runtime',
        modelConnectionId: '',
        modelId: 'llama3',
      }),
    ).toBeNull();
  });
});
