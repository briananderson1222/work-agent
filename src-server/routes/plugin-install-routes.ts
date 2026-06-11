import type { Hono } from 'hono';
import { isContextSafetyError } from '../services/context-safety.js';
import { PluginInstallService } from '../services/plugin-install-service.js';
import type { Logger } from '../utils/logger.js';
import { buildPlugin } from './plugin-bundles.js';
import {
  errorMessage,
  getBody,
  pluginInstallSchema,
  pluginPreviewSchema,
  validate,
} from './schemas.js';

interface PluginInstallRouteDeps {
  agentsDir: string;
  eventBus?: { emit: (event: string, data?: Record<string, unknown>) => void };
  logger: Logger;
  pluginsDir: string;
  projectHomeDir: string;
}

export function registerPluginInstallRoutes(
  app: Hono,
  deps: PluginInstallRouteDeps,
): void {
  const { logger } = deps;
  const service = new PluginInstallService({
    ...deps,
    buildPlugin: (pluginDir, name) => buildPlugin(pluginDir, name, logger),
  });

  app.get('/', async (c) => {
    const plugins = await service.listInstalled();
    return c.json({ plugins });
  });

  app.post('/preview', validate(pluginPreviewSchema), async (c) => {
    try {
      const { source } = getBody(c);
      if (!source) {
        return c.json(
          {
            valid: false,
            error: 'source is required',
            components: [],
            conflicts: [],
          },
          400,
        );
      }

      const result = await service.preview(source);
      if (!result.valid) {
        if (result.blockedFindings) {
          return c.json(
            {
              valid: false,
              error: result.error,
              findings: result.blockedFindings,
              components: [],
              conflicts: [],
            },
            400,
          );
        }
        return c.json({
          valid: false,
          error: result.error,
          components: [],
          conflicts: [],
        });
      }

      return c.json({
        valid: true,
        manifest: result.manifest,
        components: result.components,
        conflicts: result.conflicts,
        dependencies: result.dependencies,
        git: result.git,
      });
    } catch (error: unknown) {
      if (isContextSafetyError(error)) {
        return c.json(
          {
            valid: false,
            error: error.message,
            findings: error.findings,
            components: [],
            conflicts: [],
          },
          400,
        );
      }
      return c.json(
        {
          valid: false,
          error: errorMessage(error),
          components: [],
          conflicts: [],
        },
        500,
      );
    }
  });

  app.post('/install', validate(pluginInstallSchema), async (c) => {
    try {
      const { source, skip } = getBody(c);
      const installed = await service.install(source, skip);
      return c.json(installed);
    } catch (error: unknown) {
      if (isContextSafetyError(error)) {
        return c.json(
          {
            success: false,
            error: error.message,
            findings: error.findings,
          },
          400,
        );
      }
      logger.error('Plugin install failed', { error: errorMessage(error) });
      return c.json({ success: false, error: errorMessage(error) }, 500);
    }
  });
}
