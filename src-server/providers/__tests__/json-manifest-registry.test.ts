import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { JsonManifestRegistryProvider } from '../json-manifest-registry.js';

const repoRoot = process.cwd();
const fixtureManifestPath = resolve(
  repoRoot,
  'examples/registry/manifest.json',
);
let server: Server | undefined;
const cleanupDirs: string[] = [];

afterEach(async () => {
  if (server) {
    await new Promise<void>((resolveClose, rejectClose) => {
      server?.close((error) => {
        if (error) rejectClose(error);
        else resolveClose();
      });
    });
    server = undefined;
  }

  await Promise.all(
    cleanupDirs
      .splice(0, cleanupDirs.length)
      .map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function makeProjectHome(): Promise<string> {
  const projectHome = await mkdtemp(
    resolve(tmpdir(), 'stallion-registry-provider-'),
  );
  cleanupDirs.push(projectHome);
  mkdirSync(projectHome, { recursive: true });
  return projectHome;
}

async function serve(
  handler: Parameters<typeof createServer>[0],
): Promise<string> {
  server = createServer(handler);
  await new Promise<void>((resolveListen) => {
    server?.listen(0, '127.0.0.1', resolveListen);
  });
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

describe('JsonManifestRegistryProvider registry manifest proof', () => {
  test('loads the checked-in local registry fixture and resolves every source to an example plugin', async () => {
    const manifest = JSON.parse(readFileSync(fixtureManifestPath, 'utf-8'));
    const provider = new JsonManifestRegistryProvider(
      fixtureManifestPath,
      await makeProjectHome(),
    );

    const plugins = await provider.listAvailable();

    expect(plugins.map((plugin) => plugin.id)).toEqual(
      manifest.plugins.map((plugin: { id: string }) => plugin.id),
    );
    for (const plugin of plugins) {
      expect(typeof plugin.source).toBe('string');
      expect(existsSync(plugin.source!)).toBe(true);
      const pluginManifest = JSON.parse(
        readFileSync(resolve(plugin.source!, 'plugin.json'), 'utf-8'),
      );
      expect(pluginManifest.name).toBe(plugin.id);
      expect(pluginManifest.version).toBe(plugin.version);
    }
  });

  test('resolves relative plugin sources against a hosted manifest URL', async () => {
    const baseUrl = await serve((request, response) => {
      if (request.url !== '/registry/manifest.json') {
        response.writeHead(404).end();
        return;
      }

      response.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          version: 1,
          plugins: [
            {
              id: 'hosted-demo',
              displayName: 'Hosted Demo',
              description: 'Hosted-compatible fixture entry',
              version: '1.0.0',
              source: './plugins/demo-layout',
            },
          ],
          tools: [],
        }),
      );
    });
    const manifestUrl = `${baseUrl}/registry/manifest.json`;
    const provider = new JsonManifestRegistryProvider(
      manifestUrl,
      await makeProjectHome(),
    );

    await expect(provider.listAvailable()).resolves.toMatchObject([
      {
        id: 'hosted-demo',
        source: `${baseUrl}/registry/plugins/demo-layout`,
      },
    ]);
  });

  test('surfaces unavailable hosted manifest failures', async () => {
    const baseUrl = await serve((_request, response) => {
      response
        .writeHead(503, { 'Content-Type': 'text/plain' })
        .end('registry unavailable');
    });
    const provider = new JsonManifestRegistryProvider(
      `${baseUrl}/registry/manifest.json`,
      await makeProjectHome(),
    );

    await expect(provider.listAvailable()).rejects.toThrow(
      'Failed to fetch manifest: 503 Service Unavailable',
    );
  });

  test('rejects malformed hosted manifest payloads before registry entries are trusted', async () => {
    const baseUrl = await serve((_request, response) => {
      response
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end('{"version":1');
    });
    const provider = new JsonManifestRegistryProvider(
      `${baseUrl}/registry/manifest.json`,
      await makeProjectHome(),
    );

    await expect(provider.listAvailable()).rejects.toThrow();
  });
});
