# Plan: Session Lifecycle State Machine + Session Board MVP

## Objective

Create a unified session lifecycle model and a project-scoped Session Board so users can reliably manage many concurrent agent sessions across managed, connected, and ACP runtimes.

## Problem Statement

Today, session progress and intervention states are not represented as a first-class, shared state model across runtime types. This makes UI consistency, automation, and operational visibility weaker than desired for multi-session workflows.

## Scope

### In Scope

- Canonical session lifecycle state machine (server contract and validation)
- Transition emission through canonical runtime events
- Project-scoped Session Board view with filtering/sorting and quick actions
- Runtime-agnostic card metadata (agent type, runtime, blocked reason, pending-review flag)
- Initial telemetry and regression tests

### Out Of Scope

- Proposed-change review artifact schema (covered by separate plan)
- Worktree lifecycle management (covered by separate plan)
- New scheduler-driven autonomous planning loops

## User Stories

1. As an operator, I can see every active session in a project and its current state at a glance.
2. As a reviewer, I can identify sessions waiting on human action and open them directly.
3. As a maintainer, I can trust state transitions are valid and consistent regardless of runtime backend.

## Technical Design

### 1. Session Lifecycle Contract

- Add shared state enum and transition map:
  - `queued`
  - `running`
  - `needs_input`
  - `review_pending`
  - `blocked`
  - `completed`
  - `failed`
  - `canceled`
- Add transition validator:
  - rejects illegal transitions with reason codes
  - records transition source (`runtime`, `user_action`, `system_recovery`)

### 2. Event Model Integration

- Extend canonical runtime event envelope with:
  - `sessionState`
  - `previousState`
  - `transitionReason`
  - `transitionSource`
- Ensure adapters normalize provider-specific signals into this lifecycle.

### 3. Session Board UI

- New page in project navigation: `Session Board`
- Columns/grouping by lifecycle state
- Filters: runtime kind, agent type, assigned agent, project layout
- Card quick actions:
  - open session
  - mark blocked (with reason)
  - resume/retry (where legal)
  - jump to review panel (if `review_pending`)

### 4. Data Fetching And Mutation

- Use SDK/domain hooks with `@tanstack/react-query`
- Mutations invalidate affected queries via `queryClient.invalidateQueries()`

## Telemetry

### Metrics

- Counter: `stallion.session.transition.total`
  - attrs: `from_state`, `to_state`, `runtime_kind`, `source`, `reason`, `outcome`
- Histogram: `stallion.session.state.duration_ms`
  - attrs: `state`, `runtime_kind`
- Counter: `stallion.ui.session_board.action.total`
  - attrs: `action`, `outcome`, `state`
- Histogram: `stallion.ui.session_board.load_ms`
  - attrs: `project_scope`, `result_count_bucket`

### Trace Spans

- `session.transition.validate`
- `session.board.query`

## Testing And Proof Lane

1. Unit: lifecycle transition validator allows/denies expected paths.
2. Unit: adapter normalization maps provider events to canonical states.
3. UI: component tests for state grouping/filtering.
4. E2E: multi-session flow across at least two runtime types with state changes visible on board.

## Rollout

1. Land lifecycle contract and server transition enforcement behind feature flag.
2. Expose board in beta for managed and connected agents.
3. Enable ACP once event mapping parity passes.

## Risks

- Adapter mismatch may produce ambiguous transition mapping.
- Long-lived sessions need robust duration accounting and state recovery after restarts.

## Acceptance Criteria

- All session states and legal transitions are documented and enforced server-side.
- Session Board renders project sessions with live state updates.
- Transition telemetry is emitted for success and failure paths.
- CI gates pass and E2E lane proves at least one human-intervention scenario.
