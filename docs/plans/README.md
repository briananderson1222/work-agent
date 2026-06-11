# Plans

Concrete execution plans that expand roadmap phases or major initiatives into implementation order, file targets, and exit criteria.

## Available Plans

- [Session Protocol Hardening](./plan-session-protocol-hardening.md)
- [Proposed Change Review & Approval Pipeline](./plan-review-approval-pipeline.md)
- [Session Lifecycle State Machine + Session Board MVP](./plan-session-lifecycle-and-board.md)
- [Task Dispatch Orchestration + Entity Relation Graph](./plan-task-dispatch-and-entity-graph.md)
- [Worktree Isolation for Concurrent Agent Sessions](./plan-worktree-isolation.md)
- [Decompose the StallionRuntime God Object](./plan-runtime-decomposition.md)
- [Extract Plugin & System Lifecycle Logic into Services](./plan-plugin-service-extraction.md)
- [Chat-First First-Run Onboarding](./plan-chat-first-onboarding.md)
- [MCP UI Layout Standardization](./plan-mcp-ui-layout-standardization.md)
- [Plan Delivery Coverage Matrix](./plan-delivery-coverage.md)
- [Knowledge Graph + Activity Feed](./plan-knowledge-graph-and-activity-feed.md)

## Known deferrals (2026-06 audit sweep)

Items from the June 2026 codebase audit that were triaged out of the remediation
sweep deliberately, recorded here so the deferral is visible:

- ~~Agent editor model-stack progressive disclosure~~ — shipped in the same
  sweep (single Model picker with an Advanced disclosure).
- **Single install surface** (merge Plugins page into Registry) — sketched as the
  optional phase 5 of [Chat-First First-Run Onboarding](./plan-chat-first-onboarding.md).
- **Skills' multiple homes** (Playbooks tab vs /skills vs Registry vs agent editor) —
  needs a product decision before code.
- **`any` sprawl at the framework boundary** (`src-server/runtime/types.ts`) —
  intentional VoltAgent/Strands decoupling; tighten opportunistically.
- **Remaining untested services** (`tool-executor`, `strands-adapter`,
  `runtime-agent-builder`, `conversation-manager`, `scheduler-service`,
  `run-service`, `knowledge-storage`, `acp-process`) — highest-risk ones were
  covered first; plugin-route coverage is the payoff of
  [plugin service extraction](./plan-plugin-service-extraction.md).
- **`knowledge-storage.ts` hand-rolled fs persistence** (no JsonFileStore, no
  error wrapping) — fold into the runtime decomposition's ServiceLifecycle work.
- **package.json proof/veritas script consolidation** — deferred to avoid breaking
  CI lanes mid-sweep.
- **Plugin load-error health panel** in the UI — manifest validation errors land in
  logs + OTel today; a `/plugins` surface for them is future work.

## Archive

Completed historical plans live in [archive/](./archive/). They previously lived in a top-level `.plans/` directory, so internal references to `.plans/...` in those documents refer to their original location and are kept as-is for historical accuracy.
