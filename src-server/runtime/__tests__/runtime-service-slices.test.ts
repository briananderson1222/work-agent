/**
 * Isolated-construction tests: leaf services must be constructible from their
 * narrow dependency slices alone, without standing up StallionRuntime or the
 * service bundle factory.
 */
import { describe, expect, test, vi } from 'vitest';

vi.mock('../../telemetry/metrics.js', () => ({
  skillDiscoveries: { add: vi.fn() },
  skillActivations: { add: vi.fn() },
  skillActivationDuration: { record: vi.fn() },
  skillDiscoveryDuration: { record: vi.fn() },
  skillOps: { add: vi.fn() },
  layoutOps: { add: vi.fn() },
}));

const { SkillService } = await import('../../services/skill-service.js');
const { LayoutService } = await import('../../services/layout-service.js');

const logger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
};

describe('isolated service construction', () => {
  test('SkillService constructs from configLoader + logger only', () => {
    const configLoader = { getProjectHomeDir: () => '/tmp/project' };
    const service = new SkillService(configLoader as any, logger);
    expect(service.getSkillCount()).toBe(0);
    expect(service.listSkills()).toEqual([]);
  });

  test('LayoutService constructs from configLoader + logger only', async () => {
    const configLoader = {
      listAgentWorkflows: vi.fn().mockResolvedValue([]),
    };
    const service = new LayoutService(configLoader as any, logger);
    await expect(service.listAgentWorkflows('agent')).resolves.toEqual([]);
  });
});
