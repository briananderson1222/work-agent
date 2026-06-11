import type { Hono } from 'hono';
import { isContextSafetyError } from '../services/context-safety.js';
import { PluginInstallService } from '../services/plugin-install-service.js';
import type { Logger } from '../utils/logger.js';
import { errorMessage, param } from './schemas.js';

interface PluginLifecycleRouteDeps {
  agentsDir: string;
  eventBus?: { emit: (event: string, data?: Record<string, unknown>) => void };
  logger: Logger;
  pluginsDir: string;
  projectHomeDir: string;
  buildPlugin: (pluginDir: string, name: string) => Promise<void>;
}

export function registerPluginLifecycleRoutes(
  app: Hono,
  deps: PluginLifecycleRouteDeps,
): void {
  const { logger } = deps;
  const service = new PluginInstallService(deps);

  app.get('/check-updates', async (c) => {
    const updates = await service.checkForUpdates();
    return c.json({ updates });
  });

  app.post('/:name/update', async (c) => {
    const name = param(c, 'name');

    try {
      const result = await service.update(name);

      if (result.status === 'not-found') {
        return c.json({ success: false, error: 'Plugin not found' }, 404);
      }
      if (result.status === 'registry-failed') {
        return c.json({ success: false, error: result.error }, 400);
      }

      return c.json({ success: true, plugin: result.plugin });
    } catch (error: unknown) {
      if (isContextSafetyError(error)) {
        return c.json({ success: false, error: error.message }, 400);
      }
      logger.error('Plugin update failed', {
        plugin: name,
        error: errorMessage(error),
      });
      return c.json({ success: false, error: errorMessage(error) }, 500);
    }
  });

  app.delete('/:name', async (c) => {
    const name = param(c, 'name');

    if (!service.isInstalledDir(name)) {
      return c.json({ success: false, error: 'Plugin not found' }, 404);
    }

    try {
      await service.uninstall(name);
      return c.json({ success: true });
    } catch (error: unknown) {
      if (isContextSafetyError(error)) {
        return c.json({ success: false, error: error.message }, 400);
      }
      return c.json({ success: false, error: errorMessage(error) }, 500);
    }
  });

  app.post('/reload', async (c) => {
    try {
      const { loaded } = await service.reloadProviders();
      return c.json({ success: true, loaded });
    } catch (error: unknown) {
      return c.json({ success: false, error: errorMessage(error) }, 500);
    }
  });
}
