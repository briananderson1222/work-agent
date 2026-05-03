# Plan Delivery Coverage Matrix

**Date:** 2026-05-03
**Scope:** Coordinated delivery run for the remaining active plans in `docs/plans/`.

This matrix is the top-level integration checklist. Lane work happens in isolated worktrees under `.omx/plan-delivery/`; the main checkout integrates only committed lane results that have focused verification.

## Lane Map

| Lane | Plan | Worktree | Branch | Primary coverage |
| --- | --- | --- | --- | --- |
| A | [Proposed Change Review & Approval Pipeline](./plan-review-approval-pipeline.md) | `.omx/plan-delivery/review-approval` | `plan_delivery_review_approval` | `ProposedChange` contract, persistence/API, review queue, decisions, audit, telemetry |
| B | [Session Lifecycle State Machine + Session Board MVP](./plan-session-lifecycle-and-board.md) | `.omx/plan-delivery/session-board` | `plan_delivery_session_board` | lifecycle states/transitions, canonical events, project Session Board, board actions, telemetry |
| C | [Task Dispatch Orchestration + Entity Relation Graph](./plan-task-dispatch-and-entity-graph.md) | `.omx/plan-delivery/task-graph` | `plan_delivery_task_graph` | task model, dispatch API, relation graph, SDK hooks, task/session/file visibility |
| D | [Worktree Isolation for Concurrent Agent Sessions](./plan-worktree-isolation.md) | `.omx/plan-delivery/worktree-isolation` | `plan_delivery_worktree_isolation` | isolation config, worktree provisioning/cleanup, session metadata, failure modes, telemetry |
| E | [Session Protocol Hardening](./plan-session-protocol-hardening.md) | `.omx/plan-delivery/session-protocol` | `plan_delivery_session_protocol` | session protocol contracts, event-store/read-model hardening, protocol route/SDK proof |

## Required Proof By Lane

| Lane | Unit | Integration | UI/SDK | E2E or live proof | Handoff allowed? |
| --- | --- | --- | --- | --- | --- |
| A | schema/status transitions | proposal persistence + decision routes | SDK hooks and queue rendering | approve + reject across runtime kinds if feasible | only media renderers and remote auto-merge |
| B | transition validator | adapter/event normalization | board grouping/filtering/actions | multi-session intervention scenario | only ACP parity if blocked by protocol gap |
| C | task/graph validation | dispatch creates session/link records | SDK hooks and relation timeline | task -> dispatch -> session -> graph | only complex scheduler/DAG behavior |
| D | naming/policy validation | temp-repo provision/cleanup/failure modes | isolation badge/detail seam | two isolated sessions overlap safely if feasible | only hosted PR creation |
| E | contract/event helpers | event store/session recovery/routes | SDK protocol access | route/CLI protocol regression | only TUI/websocket transport |

## Integration Gates

Before final completion, the main checkout must pass:

1. Focused tests from every lane after integration.
2. `npx biome check src-server/ src-ui/ packages/`.
3. `npx tsc --noEmit`.
4. `npm test`.
5. `npm run verify:e2e:full` if UI/session behavior changed.
6. `npm run veritas:shadow`.

## Merge Rules

- Integrate lane commits one at a time into `feat/codex-convergence`.
- Resolve conflicts in favor of shared contracts that preserve all lane acceptance criteria.
- Do not mark a plan complete until its focused proof and the final integrated gates pass.
- Keep generated `.omx/plan-delivery/` worktrees ignored; commit only source, tests, and curated docs.
