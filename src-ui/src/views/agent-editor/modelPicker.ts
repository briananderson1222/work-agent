import type {
  ConnectionConfig,
  ModelOption,
  RuntimeConnectionView,
} from '@stallion-ai/contracts/tool';
import { isManagedRuntimeConnectionId } from '../../utils/execution';

export const CUSTOM_MODEL_PICKER_KEY = '__custom__';

export interface ModelPickerOption {
  key: string;
  label: string;
  kind: 'connected' | 'managed';
  runtimeConnectionId: string;
  modelConnectionId: string;
  modelId: string;
}

export interface ModelPickerGroup {
  label: string;
  options: ModelPickerOption[];
}

function optionKey(
  runtimeConnectionId: string,
  modelConnectionId: string,
  modelId: string,
): string {
  return `${runtimeConnectionId}::${modelConnectionId}::${modelId}`;
}

function safeModelOptions(value: unknown): ModelOption[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((entry) => {
    if (
      !entry ||
      typeof entry !== 'object' ||
      typeof (entry as ModelOption).id !== 'string' ||
      typeof (entry as ModelOption).name !== 'string'
    ) {
      return [];
    }
    const option = entry as ModelOption;
    return [
      {
        id: option.id,
        name: option.name,
        originalId:
          typeof option.originalId === 'string' ? option.originalId : option.id,
      },
    ];
  });
}

function runtimeCatalogModels(
  connection: RuntimeConnectionView,
): ModelOption[] {
  const catalog = connection.runtimeCatalog;
  if (!catalog) {
    return [];
  }
  const models = safeModelOptions(catalog.models);
  if (models.length > 0) {
    return models;
  }
  return safeModelOptions(catalog.fallbackModels);
}

function modelConnectionModels(connection: ConnectionConfig): ModelOption[] {
  const options = safeModelOptions(connection.config?.modelOptions);
  if (options.length > 0) {
    return options;
  }
  const defaultModel = connection.config?.defaultModel;
  if (typeof defaultModel === 'string' && defaultModel.length > 0) {
    return [{ id: defaultModel, name: defaultModel, originalId: defaultModel }];
  }
  return [];
}

/**
 * Builds the grouped option list for the primary "Model" picker on the agent
 * editor Runtime tab. Options are derived entirely from existing connection
 * queries: connected runtimes contribute their catalog models, the managed
 * runtime contributes each ready model connection's models.
 */
export function buildModelPickerGroups({
  runtimeConnections,
  modelConnections,
}: {
  runtimeConnections: RuntimeConnectionView[];
  modelConnections: ConnectionConfig[];
}): ModelPickerGroup[] {
  const groups: ModelPickerGroup[] = [];
  const seen = new Set<string>();

  const pushOption = (
    options: ModelPickerOption[],
    option: ModelPickerOption,
  ) => {
    if (seen.has(option.key)) {
      return;
    }
    seen.add(option.key);
    options.push(option);
  };

  for (const connection of runtimeConnections) {
    const managed = isManagedRuntimeConnectionId(
      connection.id,
      runtimeConnections,
    );
    if (managed) {
      const managedOptions: ModelPickerOption[] = [];
      pushOption(managedOptions, {
        key: optionKey(connection.id, '', ''),
        label: 'App default model',
        kind: 'managed',
        runtimeConnectionId: connection.id,
        modelConnectionId: '',
        modelId: '',
      });
      if (managedOptions.length > 0) {
        groups.push({ label: connection.name, options: managedOptions });
      }
      for (const modelConnection of modelConnections) {
        const options: ModelPickerOption[] = [];
        for (const model of modelConnectionModels(modelConnection)) {
          pushOption(options, {
            key: optionKey(connection.id, modelConnection.id, model.id),
            label: model.name,
            kind: 'managed',
            runtimeConnectionId: connection.id,
            modelConnectionId: modelConnection.id,
            modelId: model.id,
          });
        }
        if (options.length > 0) {
          groups.push({ label: modelConnection.name, options });
        }
      }
      continue;
    }

    const options: ModelPickerOption[] = [];
    pushOption(options, {
      key: optionKey(connection.id, '', ''),
      label: 'Default model',
      kind: 'connected',
      runtimeConnectionId: connection.id,
      modelConnectionId: '',
      modelId: '',
    });
    for (const model of runtimeCatalogModels(connection)) {
      pushOption(options, {
        key: optionKey(connection.id, '', model.id),
        label: model.name,
        kind: 'connected',
        runtimeConnectionId: connection.id,
        modelConnectionId: '',
        modelId: model.id,
      });
    }
    if (options.length > 0) {
      groups.push({ label: connection.name, options });
    }
  }

  return groups;
}

/**
 * Finds the picker option matching the current execution config, or null when
 * the config is custom (only expressible through the Advanced fields).
 */
export function findModelPickerOption(
  groups: ModelPickerGroup[],
  selection: {
    runtimeConnectionId: string;
    modelConnectionId: string;
    modelId: string;
  },
): ModelPickerOption | null {
  for (const group of groups) {
    for (const option of group.options) {
      if (option.runtimeConnectionId !== selection.runtimeConnectionId) {
        continue;
      }
      if (option.modelId !== (selection.modelId || '')) {
        continue;
      }
      if (
        option.kind === 'managed' &&
        option.modelConnectionId !== (selection.modelConnectionId || '')
      ) {
        continue;
      }
      return option;
    }
  }
  return null;
}
