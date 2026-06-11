import { Hono } from 'hono';
import {
  getAuthProvider,
  getUserDirectoryProvider,
} from '../providers/registry.js';
import { resolveUser } from '../services/user-identity.js';
import { authOps } from '../telemetry/metrics.js';
import { createLogger } from '../utils/logger.js';
import { errorMessage, param } from './schemas.js';

const logger = createLogger({ name: 'auth' });

export { getCachedUser } from '../services/user-identity.js';

// ── Routes ─────────────────────────────────────────────

export function createAuthRoutes() {
  const app = new Hono();

  app.get('/status', async (c) => {
    authOps.add(1, { operation: 'status' });
    const [authStatus, user] = await Promise.all([
      getAuthProvider().getStatus(),
      resolveUser(),
    ]);
    return c.json({ ...authStatus, user });
  });

  app.post('/renew', async (c) => {
    authOps.add(1, { operation: 'renew' });
    try {
      const result = await getAuthProvider().renew();
      return c.json(result);
    } catch (error: unknown) {
      return c.json({ success: false, error: errorMessage(error) }, 500);
    }
  });

  app.post('/terminal', async (c) => {
    try {
      const result = await getAuthProvider().renew();
      return c.json(result);
    } catch (error: unknown) {
      return c.json({ success: false, error: errorMessage(error) }, 500);
    }
  });

  app.get('/badge-photo/:id', async (c) => {
    const id = param(c, 'id');
    const provider = getAuthProvider();
    if (!provider.getBadgePhoto) {
      return c.body(null, 404);
    }
    try {
      const data = await provider.getBadgePhoto(id);
      if (!data) return c.body(null, 404);
      c.header('Content-Type', 'image/jpeg');
      c.header('Cache-Control', 'public, max-age=86400');
      return c.body(data);
    } catch (e) {
      logger.debug('Failed to fetch badge photo', { id, error: e });
      return c.body(null, 502);
    }
  });

  return app;
}

export function createUserRoutes() {
  const app = new Hono();

  app.get('/search', async (c) => {
    authOps.add(1, { operation: 'search' });
    const q = c.req.query('q') || '';
    if (!q) return c.json([]);
    try {
      return c.json(await getUserDirectoryProvider().searchPeople(q));
    } catch (e) {
      logger.debug('Failed to search people directory', { q, error: e });
      return c.json([]);
    }
  });

  app.get('/:alias', async (c) => {
    const alias = param(c, 'alias');
    try {
      return c.json(await getUserDirectoryProvider().lookupPerson(alias));
    } catch (error: unknown) {
      return c.json({ alias, name: alias, error: errorMessage(error) }, 404);
    }
  });

  return app;
}
