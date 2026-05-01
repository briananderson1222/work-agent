import { type APIRequestContext, expect, test } from '@playwright/test';

function getApiBase() {
  return (
    process.env.PW_API_BASE_URL ||
    `http://localhost:${process.env.STALLION_PORT || '3141'}`
  );
}

async function readJson(
  request: APIRequestContext,
  path: string,
  options?: Parameters<APIRequestContext['post']>[1],
) {
  const response = options
    ? await request.post(`${getApiBase()}${path}`, options)
    : await request.get(`${getApiBase()}${path}`);
  const body = await response.json();
  expect(response.ok(), `${path} returned ${response.status()}`).toBe(true);
  return body;
}

test.describe('stallion-control management action proof', () => {
  test('default agent invokes stallion-control create_playbook and persists it', async ({
    request,
  }) => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const name = `P1 G6 Control Proof ${suffix}`;
    let createdId: string | undefined;

    try {
      const toolsBody = await readJson(request, '/agents/default/tools');
      const toolNames = new Set(
        toolsBody.data.map(
          (tool: { name?: string; originalName?: string }) =>
            tool.originalName || tool.name,
        ),
      );
      expect(toolNames).toContain('stallion-control_create_playbook');

      const createBody = await readJson(
        request,
        '/agents/default/tools/stallion-control_create_playbook',
        {
          data: {
            name,
            content:
              'Phase 1 P1-G6 proof: created through active stallion-control tooling.',
            description:
              'Verifies a real management action persists through the API.',
            category: 'proof',
            tags: ['phase-1', 'p1-g6', 'stallion-control'],
            global: true,
          },
        },
      );

      expect(createBody).toMatchObject({
        success: true,
        response: { success: true },
      });
      createdId = createBody.response.data.id;
      expect(createBody.response.data).toEqual(
        expect.objectContaining({
          id: expect.any(String),
          name,
          content:
            'Phase 1 P1-G6 proof: created through active stallion-control tooling.',
        }),
      );

      const playbooksBody = await readJson(request, '/api/playbooks');
      expect(playbooksBody.data).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: createdId,
            name,
          }),
        ]),
      );
    } finally {
      if (createdId) {
        await request.delete(`${getApiBase()}/api/playbooks/${createdId}`);
      }
    }
  });
});
