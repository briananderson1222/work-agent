import { isProposedChangeStatus } from '@stallion-ai/contracts/proposed-change';
import type { Context } from 'hono';
import { Hono } from 'hono';
import {
  ProposedChangeNotFoundError,
  ProposedChangeService,
  ProposedChangeTransitionError,
  ProposedChangeValidationError,
} from '../services/proposed-change-service.js';
import {
  errorMessage,
  getBody,
  param,
  proposedChangeBulkDecisionSchema,
  proposedChangeCreateSchema,
  proposedChangeDecisionSchema,
  validate,
} from './schemas.js';

export function createProposedChangeRoutes(service: ProposedChangeService) {
  const app = new Hono();

  app.get('/', (c) => {
    const rawStatuses = c.req.queries('status') ?? [];
    const status = rawStatuses.filter(isProposedChangeStatus);
    const data = service.list({
      status: status.length ? status : undefined,
      sessionId: c.req.query('sessionId') ?? undefined,
      projectId: c.req.query('projectId') ?? undefined,
    });
    return c.json({ success: true, data });
  });

  app.post('/', validate(proposedChangeCreateSchema), (c) => {
    try {
      const change = service.create(getBody(c));
      return c.json({ success: true, data: change }, 201);
    } catch (error) {
      return mapProposedChangeError(c, error);
    }
  });

  app.post('/bulk/approve', validate(proposedChangeBulkDecisionSchema), (c) => {
    try {
      const changes = service.bulkApprove(getBody(c));
      return c.json({ success: true, data: changes });
    } catch (error) {
      return mapProposedChangeError(c, error);
    }
  });

  app.post('/bulk/reject', validate(proposedChangeBulkDecisionSchema), (c) => {
    try {
      const changes = service.bulkReject(getBody(c));
      return c.json({ success: true, data: changes });
    } catch (error) {
      return mapProposedChangeError(c, error);
    }
  });

  app.get('/:id', (c) => {
    const change = service.get(param(c, 'id'));
    if (!change) {
      return c.json(
        { success: false, error: 'Proposed change not found' },
        404,
      );
    }
    return c.json({ success: true, data: change });
  });

  app.post('/:id/approve', validate(proposedChangeDecisionSchema), (c) => {
    try {
      const change = service.approve(param(c, 'id'), getBody(c));
      return c.json({ success: true, data: change });
    } catch (error) {
      return mapProposedChangeError(c, error);
    }
  });

  app.post('/:id/reject', validate(proposedChangeDecisionSchema), (c) => {
    try {
      const change = service.reject(param(c, 'id'), getBody(c));
      return c.json({ success: true, data: change });
    } catch (error) {
      return mapProposedChangeError(c, error);
    }
  });

  return app;
}

function mapProposedChangeError(c: Context, error: unknown) {
  if (error instanceof ProposedChangeNotFoundError) {
    return c.json({ success: false, error: error.message }, 404);
  }
  if (error instanceof ProposedChangeTransitionError) {
    return c.json({ success: false, error: error.message }, 409);
  }
  if (error instanceof ProposedChangeValidationError) {
    return c.json({ success: false, error: error.message }, 400);
  }
  return c.json({ success: false, error: errorMessage(error) }, 500);
}
