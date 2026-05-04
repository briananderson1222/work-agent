# Plan: Worktree Isolation for Concurrent Agent Sessions

## Objective

Enable optional per-session git worktree isolation to reduce merge conflicts, support safer parallelism, and improve reproducibility.

## Problem Statement

Concurrent agent edits in a shared workspace increase conflict risk and reduce confidence in automated workflows.

## Scope

### In Scope

- Execution config option for workspace isolation mode
- Worktree provisioning/cleanup service
- Session-to-worktree mapping and lifecycle handling
- UX indicators and controls for isolation mode
- Telemetry and failure handling

### Out Of Scope

- Hosted git provider integration (PR creation on GitHub/GitLab)
- Branch policy engine beyond simple naming/ownership rules

## User Stories

1. As a user, I can run two coding sessions in parallel without file collisions.
2. As an operator, I can see which sessions are isolated and where changes live.
3. As a maintainer, I can rely on safe cleanup and clear failure modes.

## Technical Design

### 1. Config Model

- Extend `AgentExecutionConfig`:
  - `workspaceIsolationMode: 'shared' | 'worktree'`
- Optional policy settings:
  - branch prefix
  - cleanup on completion
  - preserve on failure

### 2. Provisioning Service

- New service for:
  - create worktree path
  - create/switch branch
  - validate repo state preflight
  - cleanup or preserve per policy

### 3. Session Orchestration Integration

- On session start:
  - if `worktree`, provision isolated workspace and attach metadata
- On completion/failure/cancel:
  - execute cleanup policy
  - capture summary of branch/worktree state

### 4. UI Integration

- Session card badges for isolation mode
- Detail view: worktree path, branch, cleanup policy state

## Telemetry

### Metrics

- Counter: `stallion.worktree.provision.total`
  - attrs: `outcome`, `provider_kind`, `reason`
- Histogram: `stallion.worktree.provision.duration_ms`
  - attrs: `provider_kind`
- Counter: `stallion.worktree.cleanup.total`
  - attrs: `outcome`, `policy`, `terminal_state`
- Counter: `stallion.worktree.conflict_prevented.total`
  - attrs: `detection_source`

## Testing And Proof Lane

1. Unit: naming/policy validation.
2. Integration: provision and lifecycle cleanup in temp repos.
3. Integration: failure-mode tests (dirty repo, branch exists, cleanup error).
4. E2E: two concurrent isolated sessions modify overlapping paths safely.

### Lane D Handoff

Replacement Lane D delivers the contracts, provisioning service, telemetry instruments, and focused temp-repo tests only. Session orchestration wiring, UI badges/detail views, and hosted PR integration remain follow-on work; hosted PR integration is still explicitly out of scope for this plan.

## Rollout

1. Opt in behind config flag for managed agents.
2. Expand to connected agents after adapter parity checks.
3. Add ACP compatibility guidance where feasible.

## Risks

- Platform-specific git behavior differences.
- Disk usage growth if cleanup policies are misconfigured.

## Acceptance Criteria

- Sessions in worktree mode never write into shared workspace directly.
- Provision/cleanup events are observable and audited.
- Concurrent sessions demonstrate reduced collision risk in automated tests.
