import type { Logger } from '../utils/logger.js';

/**
 * Deterministic runtime shutdown:
 * 1. Clear pending runtime timers.
 * 2. Stop lifecycle-managed services in reverse registration order
 *    (scheduler and notifications first, terminal service last).
 * 3. Disconnect MCP configurations and clear agent caches.
 * 4. Dispose the config loader (file watchers) last.
 */
export async function shutdownRuntimeServices({
  logger,
  timers,
  lifecycle,
  mcpConfigs,
  activeAgents,
  configLoader,
}: {
  logger: Logger;
  timers: NodeJS.Timeout[];
  lifecycle: { stopAll(): Promise<void> };
  mcpConfigs: Map<string, { disconnect(): Promise<void> }>;
  activeAgents: Map<string, unknown>;
  configLoader: { dispose(): Promise<void> };
}): Promise<void> {
  logger.info('Shutting down Stallion Runtime...');

  for (const timer of timers) clearTimeout(timer);
  timers.length = 0;

  await lifecycle.stopAll();

  for (const [key, mcpConfig] of mcpConfigs.entries()) {
    try {
      await mcpConfig.disconnect();
      logger.info('MCP disconnected', { mcp: key });
    } catch (error) {
      logger.error('Failed to disconnect MCP', { mcp: key, error });
    }
  }

  mcpConfigs.clear();
  activeAgents.clear();

  await configLoader.dispose();

  logger.info('Shutdown complete');
}
