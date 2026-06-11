import { Hono } from 'hono';
import { SystemUpdateService } from '../services/system-update-service.js';
import { systemOps } from '../telemetry/metrics.js';
import { errorMessage } from './schemas.js';
import type { SystemStatusDeps } from './system-route-types.js';

export function createSystemUpdateRoutes(deps: SystemStatusDeps, logger: any) {
  const app = new Hono();
  const updateService = new SystemUpdateService({
    logger,
    eventBus: deps.eventBus,
  });

  const verifyManagedRuntime = async (c: any) => {
    try {
      systemOps.add(1, { op: 'verify_bedrock' });
      const { BedrockClient, ListFoundationModelsCommand } = await import(
        '@aws-sdk/client-bedrock'
      );
      const body = (await c.req.json().catch(() => ({}))) as {
        region?: string;
      };
      const region = body.region || deps.getAppConfig().region || 'us-east-1';
      const client = new BedrockClient({ region });
      await client.send(new ListFoundationModelsCommand({}));
      return c.json({ verified: true, region });
    } catch (error: unknown) {
      logger.warn('Bedrock verification failed', {
        error: errorMessage(error),
      });
      return c.json({ verified: false, error: errorMessage(error) });
    }
  };

  app.post('/verify-managed-runtime', verifyManagedRuntime);
  app.post('/verify-bedrock', async (c) => {
    return verifyManagedRuntime(c);
  });

  app.get('/core-update', async (c) => {
    try {
      return c.json(await updateService.checkForUpdate());
    } catch (error: unknown) {
      return c.json({ updateAvailable: false, error: errorMessage(error) });
    }
  });

  app.post('/core-update', async (c) => {
    try {
      systemOps.add(1, { op: 'apply_update' });
      const result = await updateService.applyUpdate();

      if (result.status === 'conflict') {
        return c.json({ success: false, error: result.error }, 409);
      }

      return c.json({
        success: true,
        hash: result.hash,
        message: `Updated to ${result.hash}. Server restarting…`,
        restarting: true,
      });
    } catch (error: unknown) {
      return c.json({ success: false, error: errorMessage(error) }, 500);
    }
  });

  app.post('/build-updated', (c) => {
    deps.eventBus?.emit('build:updated', {
      timestamp: new Date().toISOString(),
    });
    return c.json({ notified: true });
  });

  return app;
}
