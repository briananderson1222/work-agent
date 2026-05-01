/**
 * Project Routes - project and layout management
 */

import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { KnowledgeNamespaceConfig } from '@stallion-ai/contracts/knowledge';
import type { PluginManifest } from '@stallion-ai/contracts/plugin';
import {
  normalizeProjectAgentScope,
  validateLayoutAgentReferences,
  validateProjectAgentScope,
} from '@stallion-ai/contracts/project-reference-integrity';
import { Hono } from 'hono';
import type { IStorageAdapter } from '../domain/storage-adapter.js';
import type { ProjectService } from '../services/project-service.js';
import { projectOps } from '../telemetry/metrics.js';
import {
  errorMessage,
  getBody,
  param,
  projectCreateSchema,
  projectLayoutCreateSchema,
  projectLayoutFromPluginSchema,
  projectLayoutUpdateSchema,
  projectUpdateSchema,
  validate,
} from './schemas.js';

/** Scan installed plugins for available layout sources */
function getAvailableLayouts(projectHomeDir: string) {
  const results: Array<{
    source: 'plugin' | 'builtin';
    plugin?: string;
    name: string;
    slug: string;
    icon?: string;
    description?: string;
    type: string;
    tabCount?: number;
  }> = [];

  // Built-in types
  results.push({
    source: 'builtin',
    name: 'Coding',
    slug: 'coding',
    icon: '🔧',
    description: 'File tree, diff viewer, terminal, and chat',
    type: 'coding',
  });

  // Scan plugins for layouts
  const pluginsDir = join(projectHomeDir, 'plugins');
  if (!existsSync(pluginsDir)) return results;
  for (const entry of readdirSync(pluginsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const pluginFile = join(pluginsDir, entry.name, 'plugin.json');
    if (!existsSync(pluginFile)) continue;
    try {
      const plugin = JSON.parse(
        readFileSync(pluginFile, 'utf-8'),
      ) as PluginManifest;
      if (!plugin.layout) continue;
      const layoutFile = join(
        pluginsDir,
        entry.name,
        plugin.layout.source || 'layout.json',
      );
      if (!existsSync(layoutFile)) continue;
      const layout = JSON.parse(readFileSync(layoutFile, 'utf-8'));
      results.push({
        source: 'plugin',
        plugin: plugin.name,
        name: layout.name || plugin.displayName || plugin.name,
        slug: layout.slug || plugin.layout.slug,
        icon: layout.icon,
        description: layout.description || plugin.description,
        type: 'chat',
        tabCount: layout.tabs?.length,
      });
    } catch (e) {
      console.debug(
        'Failed to read plugin layout for available layouts:',
        entry.name,
        e,
      );
      /* skip broken plugins */
    }
  }
  return results;
}

/** Read a plugin's layout.json to create a layout reference */
function readPluginLayout(projectHomeDir: string, pluginName: string) {
  const pluginFile = join(projectHomeDir, 'plugins', pluginName, 'plugin.json');
  if (!existsSync(pluginFile)) return null;
  const plugin = JSON.parse(
    readFileSync(pluginFile, 'utf-8'),
  ) as PluginManifest;
  if (!plugin.layout) return null;

  const layoutFile = join(
    projectHomeDir,
    'plugins',
    pluginName,
    plugin.layout.source || 'layout.json',
  );
  if (!existsSync(layoutFile)) return null;
  return JSON.parse(readFileSync(layoutFile, 'utf-8'));
}

function registerPluginNamespaces(
  storageAdapter: IStorageAdapter,
  projectSlug: string,
  manifest: PluginManifest,
): void {
  const namespaces = manifest.knowledge?.namespaces;
  if (!namespaces?.length) return;
  const project = storageAdapter.getProject(projectSlug);
  const existing: KnowledgeNamespaceConfig[] =
    project.knowledgeNamespaces ?? [];
  const existingIds = new Set(existing.map((n) => n.id));
  const toAdd = namespaces.filter((n) => !existingIds.has(n.id));
  if (!toAdd.length) return;
  storageAdapter.saveProject({
    ...project,
    knowledgeNamespaces: [...existing, ...toAdd],
  });
}

interface ProjectRouteDeps {
  listAgentSlugs?: () => Promise<string[]> | string[];
}

export function createProjectRoutes(
  projectService: ProjectService,
  storageAdapter: IStorageAdapter,
  projectHomeDir: string,
  deps: ProjectRouteDeps = {},
) {
  const app = new Hono();

  async function readKnownAgentSlugs(): Promise<string[] | undefined> {
    return deps.listAgentSlugs ? await deps.listAgentSlugs() : undefined;
  }

  function normalizeProjectBody<T extends Record<string, unknown>>(body: T): T {
    if (!Object.hasOwn(body, 'agents')) return body;
    return {
      ...body,
      agents: normalizeProjectAgentScope(
        body.agents === null
          ? undefined
          : (body.agents as string[] | undefined),
      ),
    };
  }

  function integrityError(
    diagnostics: ReturnType<typeof validateProjectAgentScope>,
  ) {
    return {
      success: false,
      error: diagnostics[0]?.message ?? 'Invalid project references',
      diagnostics,
    };
  }

  // List all projects
  app.get('/', async (c) => {
    try {
      const projects = await projectService.listProjects();
      return c.json({ success: true, data: projects });
    } catch (error: unknown) {
      return c.json({ success: false, error: errorMessage(error) }, 500);
    }
  });

  // Create project
  app.post('/', validate(projectCreateSchema), async (c) => {
    try {
      const body = normalizeProjectBody(getBody(c));
      const knownAgentSlugs = await readKnownAgentSlugs();
      if (knownAgentSlugs) {
        const diagnostics = validateProjectAgentScope(body as any, {
          knownAgentSlugs,
        });
        if (diagnostics.length > 0) {
          return c.json(integrityError(diagnostics), 400);
        }
      }
      const project = await projectService.createProject(body);
      projectOps.add(1, { op: 'create' });
      return c.json({ success: true, data: project }, 201);
    } catch (error: unknown) {
      return c.json({ success: false, error: errorMessage(error) }, 400);
    }
  });

  // Get project
  app.get('/:slug', async (c) => {
    try {
      const slug = param(c, 'slug');
      const project = await projectService.getProject(slug);
      const knownAgentSlugs = await readKnownAgentSlugs();
      const diagnostics = knownAgentSlugs
        ? validateProjectAgentScope(project, {
            knownAgentSlugs,
            severity: 'warning',
          })
        : [];
      return c.json({
        success: true,
        data:
          diagnostics.length > 0
            ? { ...project, _integrityDiagnostics: diagnostics }
            : project,
      });
    } catch (error: unknown) {
      return c.json({ success: false, error: errorMessage(error) }, 404);
    }
  });

  // Update project
  app.put('/:slug', validate(projectUpdateSchema), async (c) => {
    try {
      const slug = param(c, 'slug');
      const body = normalizeProjectBody(getBody(c));
      const knownAgentSlugs = await readKnownAgentSlugs();
      if (knownAgentSlugs) {
        const existing = await projectService.getProject(slug);
        const diagnostics = validateProjectAgentScope(
          { ...existing, ...body },
          { knownAgentSlugs },
        );
        if (diagnostics.length > 0) {
          return c.json(integrityError(diagnostics), 400);
        }
      }
      const updated = await projectService.updateProject(slug, body);
      projectOps.add(1, { op: 'update' });
      return c.json({ success: true, data: updated });
    } catch (error: unknown) {
      return c.json({ success: false, error: errorMessage(error) }, 400);
    }
  });

  // Delete project
  app.delete('/:slug', async (c) => {
    try {
      const slug = param(c, 'slug');
      await projectService.deleteProject(slug);
      projectOps.add(1, { op: 'delete' });
      return c.json({ success: true }, 200);
    } catch (error: unknown) {
      return c.json({ success: false, error: errorMessage(error) }, 400);
    }
  });

  // List layouts
  app.get('/:slug/layouts', async (c) => {
    try {
      const slug = param(c, 'slug');
      const layouts = storageAdapter.listLayouts(slug);
      return c.json({ success: true, data: layouts });
    } catch (error: unknown) {
      return c.json({ success: false, error: errorMessage(error) }, 500);
    }
  });

  // Create layout
  app.post('/:slug/layouts', validate(projectLayoutCreateSchema), async (c) => {
    try {
      const slug = param(c, 'slug');
      const body = getBody(c);
      const knownAgentSlugs = await readKnownAgentSlugs();
      if (knownAgentSlugs) {
        const project = storageAdapter.getProject(slug);
        const diagnostics = validateLayoutAgentReferences(project, body, {
          knownAgentSlugs,
        });
        if (diagnostics.length > 0) {
          return c.json(integrityError(diagnostics), 400);
        }
      }

      // Auto-resolve workingDirectory for coding layouts from project
      if (body.type === 'coding' && !body.config?.workingDirectory) {
        const project = storageAdapter.getProject(slug);
        if (project.workingDirectory) {
          body.config = {
            ...body.config,
            workingDirectory: project.workingDirectory,
          };
        }
      }

      storageAdapter.saveLayout(slug, body);
      projectOps.add(1, { op: 'add_layout' });
      return c.json({ success: true, data: body }, 201);
    } catch (error: unknown) {
      return c.json({ success: false, error: errorMessage(error) }, 400);
    }
  });

  // Get layout — resolves plugin layouts dynamically
  app.get('/:slug/layouts/:layoutSlug', async (c) => {
    try {
      const slug = param(c, 'slug');
      const layoutSlug = param(c, 'layoutSlug');
      const layout = storageAdapter.getLayout(slug, layoutSlug);

      // Dynamic resolution: if layout references a plugin, merge fresh layout data
      const pluginName = (layout.config as any)?.plugin;
      if (pluginName && projectHomeDir) {
        const ws = readPluginLayout(projectHomeDir, pluginName);
        if (ws) {
          layout.config = {
            ...(layout.config as any),
            tabs: ws.tabs,
            globalPrompts: ws.globalPrompts,
            defaultAgent: ws.defaultAgent,
            availableAgents: ws.availableAgents,
            requiredProviders: ws.requiredProviders,
          };
        }
      }

      // Backfill workingDirectory for coding layouts missing it
      if (
        layout.type === 'coding' &&
        !(layout.config as any)?.workingDirectory
      ) {
        const project = storageAdapter.getProject(slug);
        if (project.workingDirectory) {
          (layout.config as any).workingDirectory = project.workingDirectory;
        }
      }

      const knownAgentSlugs = await readKnownAgentSlugs();
      const diagnostics = knownAgentSlugs
        ? validateLayoutAgentReferences(
            storageAdapter.getProject(slug),
            layout,
            {
              knownAgentSlugs,
              severity: 'warning',
            },
          )
        : [];
      return c.json({
        success: true,
        data:
          diagnostics.length > 0
            ? { ...layout, _integrityDiagnostics: diagnostics }
            : layout,
      });
    } catch (error: unknown) {
      return c.json({ success: false, error: errorMessage(error) }, 404);
    }
  });

  // Update layout
  app.put(
    '/:slug/layouts/:layoutSlug',
    validate(projectLayoutUpdateSchema),
    async (c) => {
      try {
        const slug = param(c, 'slug');
        const body = getBody(c);
        const knownAgentSlugs = await readKnownAgentSlugs();
        if (knownAgentSlugs) {
          const project = storageAdapter.getProject(slug);
          const diagnostics = validateLayoutAgentReferences(project, body, {
            knownAgentSlugs,
          });
          if (diagnostics.length > 0) {
            return c.json(integrityError(diagnostics), 400);
          }
        }
        storageAdapter.saveLayout(slug, body);
        return c.json({ success: true, data: body });
      } catch (error: unknown) {
        return c.json({ success: false, error: errorMessage(error) }, 400);
      }
    },
  );

  // Delete layout
  app.delete('/:slug/layouts/:layoutSlug', async (c) => {
    try {
      const slug = param(c, 'slug');
      const layoutSlug = param(c, 'layoutSlug');
      storageAdapter.deleteLayout(slug, layoutSlug);
      projectOps.add(1, { op: 'remove_layout' });
      return c.json({ success: true }, 200);
    } catch (error: unknown) {
      return c.json({ success: false, error: errorMessage(error) }, 400);
    }
  });

  // ── Available layout sources (plugins + built-in types) ──

  app.get('/layouts/available', (c) => {
    try {
      const homeDir = projectHomeDir;
      return c.json({ success: true, data: getAvailableLayouts(homeDir) });
    } catch (e: unknown) {
      return c.json({ success: false, error: errorMessage(e) }, 500);
    }
  });

  // ── Apply plugin layout to project ──

  app.post(
    '/:slug/layouts/from-plugin',
    validate(projectLayoutFromPluginSchema),
    async (c) => {
      try {
        const slug = param(c, 'slug');
        const { plugin: pluginName } = getBody(c);
        if (!pluginName)
          return c.json({ success: false, error: 'plugin name required' }, 400);

        const homeDir = projectHomeDir;
        const ws = readPluginLayout(homeDir, pluginName);
        if (!ws)
          return c.json(
            { success: false, error: `Plugin '${pluginName}' has no layout` },
            404,
          );

        const now = new Date().toISOString();
        const layout = {
          id: randomUUID(),
          projectSlug: slug,
          type: 'chat',
          name: ws.name,
          slug: ws.slug,
          icon: ws.icon,
          description: ws.description,
          config: {
            plugin: pluginName,
            tabs: ws.tabs,
            globalPrompts: ws.globalPrompts,
            defaultAgent: ws.defaultAgent,
            availableAgents: ws.availableAgents,
            requiredProviders: ws.requiredProviders,
          },
          createdAt: now,
          updatedAt: now,
        };
        const knownAgentSlugs = await readKnownAgentSlugs();
        if (knownAgentSlugs) {
          const project = storageAdapter.getProject(slug);
          const diagnostics = validateLayoutAgentReferences(project, layout, {
            knownAgentSlugs,
          });
          if (diagnostics.length > 0) {
            return c.json(integrityError(diagnostics), 400);
          }
        }

        storageAdapter.saveLayout(slug, layout);

        const pluginFile = join(homeDir, 'plugins', pluginName, 'plugin.json');
        if (existsSync(pluginFile)) {
          const manifest = JSON.parse(readFileSync(pluginFile, 'utf-8'));
          registerPluginNamespaces(storageAdapter, slug, manifest);
        }

        return c.json({ success: true, data: layout }, 201);
      } catch (e: unknown) {
        return c.json({ success: false, error: errorMessage(e) }, 400);
      }
    },
  );

  return app;
}
