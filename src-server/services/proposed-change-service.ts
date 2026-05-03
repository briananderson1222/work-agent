import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type {
  ProposedChange,
  ProposedChangeActorType,
  ProposedChangeBulkDecisionInput,
  ProposedChangeCreateInput,
  ProposedChangeDecisionInput,
  ProposedChangeDecisionStatus,
  ProposedChangeFilters,
  ProposedChangeStatus,
} from '@stallion-ai/contracts/proposed-change';
import {
  canTransitionProposedChangeStatus,
  validateProposedChange,
} from '@stallion-ai/contracts/proposed-change';
import {
  reviewDecisions,
  reviewProposals,
  reviewQueueDepthSamples,
  reviewTimeToDecision,
} from '../telemetry/metrics.js';
import { JsonFileStore } from './json-store.js';

interface ProposedChangeStoreData {
  changes: ProposedChange[];
}

export class ProposedChangeNotFoundError extends Error {
  constructor(id: string) {
    super(`Proposed change not found: ${id}`);
    this.name = 'ProposedChangeNotFoundError';
  }
}

export class ProposedChangeTransitionError extends Error {
  constructor(
    id: string,
    from: ProposedChangeStatus,
    to: ProposedChangeStatus,
  ) {
    super(`Cannot transition proposed change ${id} from ${from} to ${to}`);
    this.name = 'ProposedChangeTransitionError';
  }
}

export class ProposedChangeValidationError extends Error {
  constructor(errors: string[]) {
    super(`Invalid proposed change: ${errors.join(', ')}`);
    this.name = 'ProposedChangeValidationError';
  }
}

export class ProposedChangeService {
  private readonly store: JsonFileStore<ProposedChangeStoreData>;

  constructor(dataDir: string) {
    this.store = new JsonFileStore(join(dataDir, 'proposed-changes.json'), {
      changes: [],
    });
  }

  create(input: ProposedChangeCreateInput): ProposedChange {
    const now = new Date().toISOString();
    const change: ProposedChange = {
      id: input.id ?? randomUUID(),
      sessionId: input.sessionId,
      projectId: input.projectId,
      path: input.path,
      changeType: input.changeType,
      contentKind: input.contentKind,
      baseSnapshot: input.baseSnapshot ?? null,
      proposedSnapshot: input.proposedSnapshot ?? null,
      createdAt: input.createdAt ?? now,
      updatedAt: now,
      sourceRuntime: input.sourceRuntime,
      status: 'pending',
      decisions: [],
      metadata: input.metadata,
    };
    const validation = validateProposedChange(change);
    if (!validation.valid) {
      throw new ProposedChangeValidationError(validation.errors);
    }

    const data = this.store.read();
    data.changes = [
      change,
      ...data.changes.filter((item) => item.id !== change.id),
    ];
    this.store.write(data);
    reviewProposals.add(1, {
      content_kind: change.contentKind,
      runtime_kind: change.sourceRuntime,
      source: 'api',
    });
    this.recordQueueDepth(change.projectId);
    return change;
  }

  list(filters: ProposedChangeFilters = {}): ProposedChange[] {
    const statusSet = filters.status?.length
      ? new Set(filters.status)
      : undefined;
    const changes = this.store.read().changes.filter((change) => {
      if (statusSet && !statusSet.has(change.status)) return false;
      if (filters.sessionId && change.sessionId !== filters.sessionId) {
        return false;
      }
      if (filters.projectId && change.projectId !== filters.projectId) {
        return false;
      }
      return true;
    });
    reviewQueueDepthSamples.add(this.pendingCount(filters.projectId), {
      project_scope: filters.projectId ? 'project' : 'global',
    });
    return changes;
  }

  get(id: string): ProposedChange | null {
    return this.store.read().changes.find((change) => change.id === id) ?? null;
  }

  approve(id: string, input: ProposedChangeDecisionInput = {}): ProposedChange {
    return this.decide(id, 'approved', input);
  }

  reject(id: string, input: ProposedChangeDecisionInput = {}): ProposedChange {
    return this.decide(id, 'rejected', input);
  }

  bulkApprove(input: ProposedChangeBulkDecisionInput): ProposedChange[] {
    return this.bulkDecide('approved', input);
  }

  bulkReject(input: ProposedChangeBulkDecisionInput): ProposedChange[] {
    return this.bulkDecide('rejected', input);
  }

  private bulkDecide(
    decision: ProposedChangeDecisionStatus,
    input: ProposedChangeBulkDecisionInput,
  ): ProposedChange[] {
    const bulkDecisionId = randomUUID();
    return input.ids.map((id) =>
      this.decide(id, decision, input, bulkDecisionId),
    );
  }

  private decide(
    id: string,
    decision: ProposedChangeDecisionStatus,
    input: ProposedChangeDecisionInput,
    bulkDecisionId?: string,
  ): ProposedChange {
    const data = this.store.read();
    const index = data.changes.findIndex((change) => change.id === id);
    if (index < 0) {
      throw new ProposedChangeNotFoundError(id);
    }

    const current = data.changes[index];
    if (!canTransitionProposedChangeStatus(current.status, decision)) {
      throw new ProposedChangeTransitionError(id, current.status, decision);
    }

    const decidedAt = new Date().toISOString();
    const actorType: ProposedChangeActorType = input.actorType ?? 'human';
    const updated: ProposedChange = {
      ...current,
      status: decision,
      updatedAt: decidedAt,
      decisions: [
        ...current.decisions,
        {
          id: randomUUID(),
          changeId: current.id,
          decision,
          reason: input.reason,
          actorId: input.actorId,
          actorType,
          decidedAt,
          bulkDecisionId,
        },
      ],
    };
    const validation = validateProposedChange(updated);
    if (!validation.valid) {
      throw new ProposedChangeValidationError(validation.errors);
    }

    data.changes = data.changes.map((change) =>
      change.id === updated.id ? updated : change,
    );
    this.store.write(data);
    reviewDecisions.add(1, {
      decision,
      content_kind: updated.contentKind,
      actor_type: actorType,
      bulk: bulkDecisionId ? 'true' : 'false',
    });
    const elapsed = Date.parse(decidedAt) - Date.parse(updated.createdAt);
    if (!Number.isNaN(elapsed) && elapsed >= 0) {
      reviewTimeToDecision.record(elapsed, {
        content_kind: updated.contentKind,
        runtime_kind: updated.sourceRuntime,
      });
    }
    this.recordQueueDepth(updated.projectId);
    return updated;
  }

  private recordQueueDepth(projectId?: string): void {
    reviewQueueDepthSamples.add(this.pendingCount(projectId), {
      project_scope: projectId ? 'project' : 'global',
    });
  }

  private pendingCount(projectId?: string): number {
    return this.store
      .read()
      .changes.filter(
        (change) =>
          change.status === 'pending' &&
          (!projectId || change.projectId === projectId),
      ).length;
  }
}
