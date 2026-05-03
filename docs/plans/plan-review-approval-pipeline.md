# Plan: Proposed Change Review & Approval Pipeline

## Objective

Implement a runtime-agnostic review/approval system for AI-proposed changes so human oversight becomes first-class, auditable, and scalable.

## Problem Statement

AI sessions can produce valuable changes, but review flows are fragmented and modality-specific. We need a canonical review artifact and consistent decision workflow.

## Scope

### In Scope

- Canonical `ProposedChange` schema and persistence
- Review queue tied to session lifecycle (`review_pending`)
- Reviewer renderers for code and markdown first
- Decision actions: approve/reject/bulk decisions with reason notes
- Audit trail and telemetry

### Out Of Scope

- Full media modality coverage (image/audio/video)
- Auto-merge pipeline into remote git providers

## User Stories

1. As a reviewer, I can inspect proposed changes with clear before/after rendering.
2. As a lead, I can approve/reject multiple low-risk changes quickly.
3. As an auditor, I can trace who approved what and why.

## Technical Design

### 1. ProposedChange Contract

Fields:

- `id`
- `sessionId`
- `projectId`
- `path`
- `changeType`
- `contentKind`
- `baseSnapshot`
- `proposedSnapshot`
- `createdAt`
- `sourceRuntime`

Status:

- `pending`
- `approved`
- `rejected`
- `superseded`

### 2. Persistence And APIs

- Server storage abstraction for proposed changes
- API endpoints:
  - list/filter by status/session/project
  - approve/reject single
  - bulk approve/reject

### 3. Review UI

- Review queue panel and per-session review tab
- Renderer plugins for:
  - code diffs (syntax-aware)
  - markdown diffs (semantic/inline)
- Bulk operations with guardrails:
  - confirmation modal
  - max-bulk threshold and warning

### 4. Lifecycle Coupling

- Session enters `review_pending` when pending proposals exist.
- Session transitions out when all proposals are resolved or superseded.

## Telemetry

### Metrics

- Counter: `stallion.review.proposal.total`
  - attrs: `content_kind`, `runtime_kind`, `source`
- Counter: `stallion.review.decision.total`
  - attrs: `decision`, `content_kind`, `actor_type`, `bulk`
- Histogram: `stallion.review.time_to_decision_ms`
  - attrs: `content_kind`, `runtime_kind`
- Counter: `stallion.review.queue.depth.sample`
  - attrs: `project_scope`

## Testing And Proof Lane

1. Unit: proposal schema validation and status transitions.
2. Integration: session emits proposal, persistence stores it, and queue API returns results.
3. UI tests: renderer selection and decision controls.
4. E2E: approve and reject paths across two runtime kinds.

## Rollout

1. Ship contract, API, and code/markdown renderers.
2. Enable bulk actions with a feature flag.
3. Expand renderer interface for additional modalities.

## Risks

- Large diffs may degrade UI responsiveness.
- Bulk decisions can be misused without clear warnings/limits.

## Acceptance Criteria

- Proposed changes are persisted and queryable by session/project.
- Approve/reject updates artifact status and session lifecycle.
- Audit and telemetry cover all decision paths, including bulk.
- E2E lane proves end-to-end human approval workflow.
