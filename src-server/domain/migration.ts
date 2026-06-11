import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type {
  LayoutConfig,
  LayoutDefinition,
} from '@stallion-ai/contracts/layout';
import type { ProjectConfig } from '@stallion-ai/contracts/project';
import { FileStorageAdapter } from './file-storage-adapter.js';
import { runOrchestrationEventMigration } from './migrations/003-orchestration-events.js';

const BUILTIN_VECTOR_DB_ID = 'lancedb-builtin';
const BUILTIN_VECTOR_DB_NAME = 'Stallion Built-In';

export async function runStartupMigrations(
  projectHomeDir: string,
): Promise<void> {
  runOrchestrationEventMigration(projectHomeDir);

  // Seed default provider connections (runs every startup, idempotent)
  const storageAdapter = new FileStorageAdapter(projectHomeDir);
  const existing = storageAdapter.listProviderConnections();
  const builtinVectorDb = existing.find(
    (connection) =>
      connection.id === BUILTIN_VECTOR_DB_ID && connection.type === 'lancedb',
  );
  if (builtinVectorDb && builtinVectorDb.name !== BUILTIN_VECTOR_DB_NAME) {
    storageAdapter.saveProviderConnection({
      ...builtinVectorDb,
      name: BUILTIN_VECTOR_DB_NAME,
    });
  }
  if (!existing.some((c) => c.capabilities.includes('vectordb'))) {
    storageAdapter.saveProviderConnection({
      id: BUILTIN_VECTOR_DB_ID,
      type: 'lancedb',
      name: BUILTIN_VECTOR_DB_NAME,
      config: { dataDir: `${projectHomeDir}/vectordb` },
      enabled: true,
      capabilities: ['vectordb'] as ('llm' | 'embedding' | 'vectordb')[],
    });
  }

  const projectsDir = join(projectHomeDir, 'projects');

  if (existsSync(projectsDir)) return;

  const layoutsDir = join(projectHomeDir, 'layouts');
  const legacyLayoutDefinitions: LayoutDefinition[] = [];

  if (existsSync(layoutsDir)) {
    for (const entry of readdirSync(layoutsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const layoutFile = join(layoutsDir, entry.name, 'layout.json');
      if (!existsSync(layoutFile)) continue;
      try {
        legacyLayoutDefinitions.push(
          JSON.parse(readFileSync(layoutFile, 'utf-8')),
        );
      } catch (e) {
        console.debug(
          'Failed to parse layout file during migration:',
          layoutFile,
          e,
        );
      }
    }
  }

  // Nothing to migrate on a clean home — leave project seeding to the
  // first-boot chat seed (seedRuntimeDefaultProject) instead of creating an
  // empty legacy "Default" project that would block it.
  if (legacyLayoutDefinitions.length === 0) return;

  const now = new Date().toISOString();
  const project: ProjectConfig = {
    id: randomUUID(),
    name: 'Default',
    slug: 'default',
    createdAt: now,
    updatedAt: now,
  };

  const defaultProjectDir = join(projectsDir, 'default');
  const projectLayoutsDir = join(defaultProjectDir, 'layouts');
  mkdirSync(projectLayoutsDir, { recursive: true });

  writeFileSync(
    join(defaultProjectDir, 'project.json'),
    JSON.stringify(project, null, 2),
    'utf-8',
  );

  for (const sl of legacyLayoutDefinitions) {
    const layout: LayoutConfig = {
      id: randomUUID(),
      projectSlug: 'default',
      type: 'chat',
      name: sl.name,
      slug: sl.slug,
      icon: sl.icon,
      description: sl.description,
      config: {
        tabs: sl.tabs,
        defaultAgent: sl.defaultAgent,
        availableAgents: sl.availableAgents,
      },
      createdAt: now,
      updatedAt: now,
    };

    writeFileSync(
      join(projectLayoutsDir, `${sl.slug}.json`),
      JSON.stringify(layout, null, 2),
      'utf-8',
    );
  }
}
