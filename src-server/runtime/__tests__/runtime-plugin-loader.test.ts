import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  clearAll,
  getProviderAdapter,
  getProviderAdapters,
} from '../../providers/registry.js';
import {
  loadRuntimePluginPrompts,
  loadRuntimePluginProviders,
} from '../runtime-plugin-loader.js';

const ADAPTER_METHODS = `
  startSession: async (input) => ({
    provider: 'custom',
    threadId: input.threadId,
    status: 'ready',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }),
  sendTurn: async (input) => ({ threadId: input.threadId, turnId: 'turn-1' }),
  interruptTurn: async () => undefined,
  respondToRequest: async () => undefined,
  stopSession: async () => undefined,
  listSessions: async () => [],
  hasSession: async () => false,
  stopAll: async () => undefined,
  streamEvents: async function* () {}
`;

function writePlugin(
  pluginsDir: string,
  name: string,
  moduleSource: string,
): void {
  const pluginDir = join(pluginsDir, name);
  mkdirSync(pluginDir, { recursive: true });
  writeFileSync(
    join(pluginDir, 'plugin.json'),
    JSON.stringify({
      name,
      version: '1.0.0',
      providers: [{ type: 'providerAdapter', module: './adapter.mjs' }],
    }),
  );
  writeFileSync(join(pluginDir, 'adapter.mjs'), moduleSource);
}

function createLogger() {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

describe('loadRuntimePluginProviders providerAdapter entries', () => {
  let projectHomeDir: string;

  beforeEach(() => {
    projectHomeDir = mkdtempSync(join(tmpdir(), 'runtime-plugin-loader-'));
    clearAll();
  });

  afterEach(() => {
    clearAll();
    rmSync(projectHomeDir, { recursive: true, force: true });
  });

  test('registers plugin runtime adapters through the adapter registry path', async () => {
    const pluginsDir = join(projectHomeDir, 'plugins');
    writePlugin(
      pluginsDir,
      'custom-runtime',
      `export default {
        provider: 'custom',
        metadata: {
          displayName: 'Custom Runtime',
          description: 'Plugin-provided runtime adapter',
          capabilities: ['agent-runtime'],
          runtimeId: 'custom-runtime',
          builtin: false
        },
        ${ADAPTER_METHODS}
      };`,
    );

    await loadRuntimePluginProviders({
      logger: createLogger(),
      projectHomeDir,
      loadPluginOverrides: vi.fn(async () => ({})),
    });

    expect(getProviderAdapter('custom')?.metadata.displayName).toBe(
      'Custom Runtime',
    );
  });

  test('deduplicates plugin runtime adapters by provider id', async () => {
    const pluginsDir = join(projectHomeDir, 'plugins');
    writePlugin(
      pluginsDir,
      'adapter-a',
      `export default {
        provider: 'custom',
        metadata: {
          displayName: 'First Runtime',
          description: 'First plugin adapter',
          capabilities: ['agent-runtime'],
          runtimeId: 'custom-runtime',
          builtin: false
        },
        ${ADAPTER_METHODS}
      };`,
    );
    writePlugin(
      pluginsDir,
      'adapter-b',
      `export default {
        provider: 'custom',
        metadata: {
          displayName: 'Replacement Runtime',
          description: 'Second plugin adapter',
          capabilities: ['agent-runtime'],
          runtimeId: 'custom-runtime',
          builtin: false
        },
        ${ADAPTER_METHODS}
      };`,
    );

    await loadRuntimePluginProviders({
      logger: createLogger(),
      projectHomeDir,
      loadPluginOverrides: vi.fn(async () => ({})),
    });

    expect(getProviderAdapters().map((adapter) => adapter.provider)).toEqual([
      'custom',
    ]);
    expect(getProviderAdapter('custom')?.metadata.displayName).toBe(
      'Replacement Runtime',
    );
  });

  test('skips plugin prompts whose source escapes the plugin directory', async () => {
    const logger = createLogger();
    const pluginsDir = join(projectHomeDir, 'plugins');
    const pluginDir = join(pluginsDir, 'prompt-escape');
    mkdirSync(pluginDir, { recursive: true });
    writeFileSync(
      join(pluginDir, 'plugin.json'),
      JSON.stringify({
        name: 'prompt-escape',
        version: '1.0.0',
        prompts: { source: '../../outside-prompts' },
      }),
    );
    // The escape target exists and contains a prompt file.
    const outsideDir = join(projectHomeDir, 'outside-prompts');
    mkdirSync(outsideDir, { recursive: true });
    writeFileSync(join(outsideDir, 'leak.md'), '# leaked prompt\nhello');

    await loadRuntimePluginPrompts({
      logger,
      projectHomeDir,
    });

    expect(logger.warn).toHaveBeenCalledWith(
      'Skipped plugin prompts: prompts.source escapes plugin directory',
      { plugin: 'prompt-escape', source: '../../outside-prompts' },
    );
  });

  test('rejects malformed providerAdapter modules without registering them', async () => {
    const logger = createLogger();
    const pluginsDir = join(projectHomeDir, 'plugins');
    writePlugin(
      pluginsDir,
      'bad-runtime',
      `export default { provider: 'bad', metadata: { displayName: 'Bad' } };`,
    );

    await loadRuntimePluginProviders({
      logger,
      projectHomeDir,
      loadPluginOverrides: vi.fn(async () => ({})),
    });

    expect(getProviderAdapter('bad')).toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith(
      'Invalid plugin provider adapter shape',
      { plugin: 'bad-runtime', type: 'providerAdapter' },
    );
  });
});
