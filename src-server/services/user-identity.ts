import { userInfo } from 'node:os';
import type { UserIdentity } from '@stallion-ai/contracts/auth';
import { getUserIdentityProvider } from '../providers/registry.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger({ name: 'user-identity' });

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// ── Cached User Identity ───────────────────────────────

let cachedUser: UserIdentity | null = null;

/** Get cached user identity (available to other modules) */
export function getCachedUser(): UserIdentity {
  if (!cachedUser) {
    // Synchronous fallback — kick off async resolution
    cachedUser = { alias: userInfo().username };
    resolveUser().catch((e) =>
      logger.error('resolveUser failed', { error: e }),
    );
  }
  return cachedUser;
}

export async function resolveUser(): Promise<UserIdentity> {
  if (cachedUser?.name) return cachedUser; // already enriched
  const provider = getUserIdentityProvider();
  cachedUser = await provider.getIdentity();
  if (provider.enrichIdentity) {
    provider
      .enrichIdentity(cachedUser)
      .then((enriched) => {
        cachedUser = enriched;
      })
      .catch((e) => {
        logger.warn('Identity enrichment failed, using basic identity', {
          error: errorMessage(e),
        });
      });
  }
  return cachedUser;
}
