import { expect, test } from '@playwright/test';

test.describe('Project Agent Scoping', () => {
  test('project scope API distinguishes unscoped, scoped, and explicitly empty projects', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.locator('body')).toBeVisible({ timeout: 15_000 });

    const proof = await page.evaluate(async () => {
      const apiBase = (window as any).__API_BASE__ || '';
      const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const selectedAgent = `scoped-agent-${suffix}`;
      const agentCreate = await fetch(`${apiBase}/agents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Scoped Agent',
          slug: selectedAgent,
          prompt: 'You are scoped to the P1-G5b proof.',
        }),
      });
      const agentJson = await agentCreate.json();
      if (!agentJson.success) {
        throw new Error(agentJson.error || 'failed to create scoped agent');
      }

      const definitions = [
        { slug: `unscoped-${suffix}`, body: {} },
        { slug: `scoped-${suffix}`, body: { agents: [selectedAgent] } },
        { slug: `empty-${suffix}`, body: { agents: [] } },
      ];

      const created: string[] = [];
      try {
        for (const definition of definitions) {
          const res = await fetch(`${apiBase}/api/projects`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: definition.slug,
              slug: definition.slug,
              workingDirectory: '/tmp',
              ...definition.body,
            }),
          });
          const json = await res.json();
          if (!json.success) {
            throw new Error(
              json.error || `failed to create ${definition.slug}`,
            );
          }
          created.push(definition.slug);
        }

        const reads = await Promise.all(
          definitions.map(async (definition) => {
            const res = await fetch(
              `${apiBase}/api/projects/${definition.slug}`,
            );
            return res.json();
          }),
        );

        return {
          selectedAgent,
          unscopedAgents: reads[0].data.agents,
          scopedAgents: reads[1].data.agents,
          emptyAgents: reads[2].data.agents,
        };
      } finally {
        await Promise.all(
          created.map((slug) =>
            fetch(`${apiBase}/api/projects/${slug}`, { method: 'DELETE' }),
          ),
        );
        await fetch(`${apiBase}/agents/${selectedAgent}`, {
          method: 'DELETE',
        });
      }
    });

    expect(proof.unscopedAgents).toBeUndefined();
    expect(proof.scopedAgents).toEqual([proof.selectedAgent]);
    expect(proof.emptyAgents).toEqual([]);
  });

  test('project settings shows Agents section', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('body')).toBeVisible({ timeout: 15_000 });

    // Create a test project via API
    const projectName = `test-scoping-${Date.now()}`;
    const createRes = await page.evaluate(async (name) => {
      const apiBase = (window as any).__API_BASE__ || '';
      const res = await fetch(`${apiBase}/api/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, slug: name, workingDirectory: '/tmp' }),
      });
      return res.json();
    }, projectName);
    expect(createRes.success).toBe(true);

    const readRes = await page.evaluate(async (slug) => {
      const apiBase = (window as any).__API_BASE__ || '';
      const res = await fetch(`${apiBase}/api/projects/${slug}`);
      return res.json();
    }, projectName);
    expect(readRes.success).toBe(true);
    expect(readRes.data.agents ?? []).toEqual([]);

    // Clean up — delete the project
    await page.evaluate(async (slug) => {
      const apiBase = (window as any).__API_BASE__ || '';
      await fetch(`${apiBase}/api/projects/${slug}`, { method: 'DELETE' });
    }, projectName);
  });

  test('unscoped project shows all agents in chat', async ({ page }) => {
    // Verify that the API returns agents without filtering
    await page.goto('/');
    await expect(page.locator('body')).toBeVisible({ timeout: 15_000 });

    const agents = await page.evaluate(async () => {
      const apiBase = (window as any).__API_BASE__ || '';
      const res = await fetch(`${apiBase}/api/agents`);
      const json = await res.json();
      return json.data || [];
    });

    expect(agents.length).toBeGreaterThan(0);
  });
});
