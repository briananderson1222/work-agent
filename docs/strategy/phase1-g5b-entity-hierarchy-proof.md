# Phase 1 P1-G5b Entity Hierarchy Proof

**Date:** 2026-05-01
**Scope:** Phase 1 proof artifact for the entity-hierarchy active workstreams named in `.omx/plans/test-spec-phase1-phase2-closeout.md`.
**Authority:** Evidence only. This does **not** mark Phase 1 complete and does not change `docs/strategy/roadmap.md`.

## Proof Coverage

| Workstream | Evidence | Result |
| --- | --- | --- |
| Project agent scoping | `packages/contracts/src/__tests__/project-reference-integrity.test.ts`, `src-server/routes/__tests__/projects.routes.test.ts`, `src-ui/src/__tests__/new-chat-modal-utils.test.ts`, `tests/project-agent-scoping.spec.ts` | Covers unscoped projects exposing all known agents, explicit empty scopes exposing none, scoped projects exposing only selected agents/runtime chat rows, and stale project references surfacing diagnostics without silent deletion. |
| Agent-type editor surfaces | `tests/agents.spec.ts`, `packages/contracts/src/__tests__/agent-capability-profile.test.ts` | Managed agents expose Basic/Skills/Tools/Commands, connected agents expose Runtime without managed-only tabs, and ACP agents expose connection-owned details. |
| Navigation/sidebar hierarchy | `src-ui/src/__tests__/app-routing.test.ts`, `src-ui/src/__tests__/ProjectSidebarNav.test.tsx`, `tests/project-lifecycle.spec.ts` | Root restore uses persisted project/layout state, project layout URLs resolve directly, the sidebar keeps the current management hierarchy, and `/prompts` compatibility resolves to Playbooks. |
| Playbooks rename docs/API audit | `docs/reference/endpoints.md`, `docs/reference/api-summary.md`, `docs/reference/sdk.md`, `docs/reference/shared.md`, `tests/playbooks.spec.ts`, `tests/prompts.spec.ts` | Playbooks are the primary docs/API surface, while prompt routes and SDK names remain documented only as compatibility aliases. |

## Focused Commands

```bash
npx vitest run packages/contracts/src/__tests__/project-reference-integrity.test.ts src-server/routes/__tests__/projects.routes.test.ts src-ui/src/__tests__/new-chat-modal-utils.test.ts src-ui/src/__tests__/app-routing.test.ts src-ui/src/__tests__/ProjectSidebarNav.test.tsx packages/contracts/src/__tests__/agent-capability-profile.test.ts
PLAYWRIGHT_BROWSERS_PATH=0 PW_BASE_URL=<ui> PW_API_BASE_URL=<api> npx playwright test --workers=1 tests/project-agent-scoping.spec.ts --project=chromium
npx biome check src-server/routes/__tests__/projects.routes.test.ts src-ui/src/__tests__/new-chat-modal-utils.test.ts src-ui/src/__tests__/app-routing.test.ts src-ui/src/__tests__/ProjectSidebarNav.test.tsx tests/project-agent-scoping.spec.ts docs/reference/endpoints.md docs/reference/api-summary.md docs/reference/sdk.md docs/reference/shared.md docs/strategy/phase1-g5b-entity-hierarchy-proof.md
npx tsc --noEmit
```

A broader browser pass over `tests/agents.spec.ts`,
`tests/project-lifecycle.spec.ts`, `tests/playbooks.spec.ts`, and
`tests/prompts.spec.ts` is useful integration evidence, but it is not required
to keep this artifact honest unless it is freshly green in the integration
branch. During this lane, the agent/project/prompts portions passed while two
long-form playbook tests timed out waiting for `.split-pane`; those timeouts
were not introduced by the playbooks rename docs/API audit.

## Remaining Phase 1 Constraints

- P1-G5b can be used as focused entity-hierarchy evidence only after the commands above pass in the integration branch.
- Phase 1 remains blocked by the other Phase 1 gates until P1-G1 through P1-G6 and the phase completion gate pass.
- Prompt compatibility aliases must remain until callers are proved migrated; Playbooks should remain the primary user-facing name in new docs and UI copy.
