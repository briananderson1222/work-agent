import type { Hono } from 'hono';
import { isContextSafetyError } from '../services/context-safety.js';
import { PluginConfigService } from '../services/plugin-config-service.js';
import {
  errorMessage,
  getBody,
  param,
  pluginOverridesSchema,
  pluginSettingsSchema,
  validate,
} from './schemas.js';

interface PluginConfigRouteDeps {
  pluginsDir: string;
  projectHomeDir: string;
  eventBus?: { emit: (event: string, data?: Record<string, unknown>) => void };
}

export function registerPluginConfigRoutes(
  app: Hono,
  deps: PluginConfigRouteDeps,
): void {
  const service = new PluginConfigService(deps);

  app.get('/:name/settings', async (c) => {
    const name = decodeURIComponent(param(c, 'name'));
    if (!service.hasManifest(name)) {
      return c.json({ error: 'Plugin not found' }, 404);
    }

    try {
      const settings = await service.getSettings(name);
      return c.json(settings);
    } catch (error: unknown) {
      if (isContextSafetyError(error)) {
        return c.json({ error: error.message }, 400);
      }
      return c.json({ error: errorMessage(error) }, 500);
    }
  });

  app.put('/:name/settings', validate(pluginSettingsSchema), async (c) => {
    const name = decodeURIComponent(param(c, 'name'));
    const body = getBody(c);
    await service.saveSettings(name, body.settings);
    return c.json({ success: true });
  });

  app.get('/:name/changelog', async (c) => {
    const name = decodeURIComponent(param(c, 'name'));
    if (!service.hasPluginDir(name)) {
      return c.json({ error: 'Plugin not found' }, 404);
    }

    return c.json(await service.getChangelog(name));
  });

  app.get('/:name/providers', async (c) => {
    const name = decodeURIComponent(param(c, 'name'));
    if (!service.hasManifest(name)) {
      return c.json({ error: 'Plugin not found' }, 404);
    }

    try {
      const providers = await service.getProviders(name);
      return c.json({ providers });
    } catch (error: unknown) {
      if (isContextSafetyError(error)) {
        return c.json({ error: error.message }, 400);
      }
      return c.json({ error: errorMessage(error) }, 500);
    }
  });

  app.get('/:name/overrides', async (c) => {
    const name = decodeURIComponent(param(c, 'name'));
    return c.json(await service.getOverrides(name));
  });

  app.put('/:name/overrides', validate(pluginOverridesSchema), async (c) => {
    const name = decodeURIComponent(param(c, 'name'));
    const body = getBody(c);
    await service.saveOverrides(name, body.disabled || []);
    return c.json({ success: true });
  });
}
