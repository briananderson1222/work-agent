# Phase 1 / Phase 2 Closeout Matrix

**Date:** 2026-05-01
**Scope:** Lane 0 baseline/current-state audit and final closeout evidence for `.omx/plans/prd-phase1-phase2-closeout.md` and `.omx/plans/test-spec-phase1-phase2-closeout.md`; stored under `docs/strategy/` because `docs/plans/` is ignored for generated planning artifacts.
**Roadmap authority:** This matrix records evidence. Roadmap phase status can change only after the corresponding test-spec gates pass.

## Status Legend

- **Implemented** — code/docs/tests for the capability are present and appear to cover the stated behavior.
- **Needs proof** — implementation appears partially or mostly present, but the specific reusable gate required by the test spec is missing, incomplete, or not yet run as closeout evidence.
- **Open** — no convincing implementation was found, or the current behavior does not satisfy the closeout requirement.

## Closure Summary

| Area | Current status | Phase-close effect | Notes |
| --- | --- | --- | --- |
| Phase 1 provider-agnostic startup | Closed | Phase 1 completion evidence | `npm run proof:phase1-no-aws-startup` proves temp-home startup with AWS env scrubbed and default-home mutation guard. |
| Phase 1 adapter registry | Closed | Phase 1 completion evidence | Built-in and plugin adapter registration paths are covered by registry tests and the Ollama/provider closeout lane. |
| Phase 1 onboarding/doctor | Closed | Phase 1 completion evidence | Doctor/system-status readiness tests, onboarding Playwright coverage, and the dated first-run transcript close the reusable proof lane. |
| Phase 1 cross-agent chat/switching | Closed | Phase 1 completion evidence | `tests/cross-runtime-chat-switching.spec.ts` packages managed, connected Claude/Codex, ACP chat, and conversation/project/agent switching proof in the product e2e manifest. |
| Phase 1 `stallion-control` management action | Closed | Phase 1 completion evidence | `tests/stallion-control-management-action.spec.ts` invokes and verifies a real persisted management action through the API/UI proof path. |
| Phase 1 entity hierarchy active workstreams | Closed | Phase 1 completion evidence | Project scoping, editor surfaces, sidebar/navigation, registry consolidation, and playbooks rename coverage are in the reusable Phase 1 proof lanes. |
| Phase 2 plugin dev loop | Closed | Phase 2 completion evidence | `tests/plugin-dev-hot-reload.spec.ts` creates a generated plugin, runs dev preview on unique ports, edits content, and observes reload. |
| Phase 2 starter plugins | Closed | Phase 2 completion evidence | `examples/getting-started-starter`, `examples/coding-starter`, and `examples/knowledge-docs-starter` are in the registry fixture with README/smoke coverage. |
| Phase 2 registry/install parity | Closed | Phase 2 completion evidence | Registry fixture proof, UI install e2e, shared install-security tests, and CLI install-registry tests cover parity and negative cases. |
| Phase 2 smart routing plugin | Closed | Phase 2 completion evidence | `examples/smart-routing` implements the plugin and route tests prove decision/fallback behavior plus `stallion.routing.decision` telemetry. |
| Telemetry matrix | Closed for Phase 1/2 closeout | Phase 1/2 completion evidence | Closeout-specific instruments were added or mapped for adapter registration/readiness, startup defaults, onboarding, chat start, navigation, control actions, registry/plugin lifecycle, and routing decisions. |

## Final Closeout Evidence

- Phase 1 final gates passed: `npm run verify:static`, `npm run proof:phase1-no-aws-startup`, `npm run verify:e2e:full`, and `npm run veritas:shadow`.
- Phase 2 final gates passed: `npm run proof:registry-manifest`, focused Phase 2 Vitest lanes, `npm run verify:static`, `npm run verify:e2e:full`, and `npm run veritas:shadow`.
- Phase 2 registry scope is explicitly local-fixture proof for this phase. Hosted registry deployment remains publish/distribution work, not a Phase 2 blocker.

## Phase 1 Matrix

| Requirement / gate | Status | Evidence found | Missing proof / next action |
| --- | --- | --- | --- |
| P1-G1: `./stallion start` boots in temp home without AWS credentials/default ports | Needs proof | CLI lifecycle accepts `--temp-home`, `--instance`, `--port`, and `--ui-port` in `packages/cli/src/cli.ts`; startup seeding prefers reachable Ollama in `src-server/runtime/runtime-startup.ts`; system status tests cover configured-provider readiness without Bedrock credentials in `src-server/routes/__tests__/system.routes.test.ts`. | Add/run a hermetic smoke that scrubs `AWS_ACCESS_KEY_ID`, uses unique ports, asserts `/api/system/status` provider-neutral recommendation/readiness, then verifies no default `~/.stallion-ai` mutation. |
| Remove remaining Bedrock-first defaults in runtime/UI execution paths | Needs proof | README now presents no required cloud account; `src-ui/src/utils/execution.ts` has Ollama/runtime labels and provider-managed binding helpers; provider-service/model resolution paths support configured providers. | Audit/patch legacy `src-server/routes/invoke*.ts`, `docs/reference/config.md`, and any Bedrock-specific defaults that still imply `defaultModel` means Bedrock before declaring complete. |
| P1-G2: built-in and plugin adapters register through one path | Needs proof | `src-server/providers/registry.ts` exposes `registerProviderAdapter`, `registerProviderAdapters`, and `createProviderAdapterRegistry`; `src-server/runtime/runtime-initialize.ts` registers Bedrock, Claude, Codex, ACP, and Ollama through that registry; `src-server/providers/__tests__/provider-system.spec.ts` covers duplicate replacement and plugin-vs-built-in preservation. | Add manifest/loader proof that plugin `providerAdapter` entries are accepted through `registerProviderAdapter()` and malformed entries fail safely. Run regression proof for Bedrock/Claude/Codex/ACP through the shared path. |
| Define adapter registration interface in shared/stable contract | Needs proof | Server-side `ProviderAdapterShape` and `IProviderAdapterRegistry` exist in `src-server/providers/adapter-shape.ts` and `src-server/providers/provider-interfaces.ts`. | Decide whether the stable surface belongs in `packages/contracts` or remains a documented server contract; add contract docs/tests before checking the roadmap item. |
| P1-G3: Ollama basic chat | Needs proof | `src-server/providers/adapters/ollama-adapter.ts` implements `ProviderAdapterShape` with session lifecycle and streaming via `OllamaLLMProvider`; `src-server/runtime/__tests__/voltagent-adapter.test.ts`, `src-server/runtime/__tests__/runtime-provider-resolution.test.ts`, `tests/default-agent-workflow.spec.ts`, and `tests/new-chat-provider-managed.spec.ts` cover Ollama-backed setup/managed paths. | Add/run deterministic Ollama adapter chat proof or route-intercepted e2e from Ollama readiness to a chat-capable state, with missing-prerequisite assertions. |
| P1-G4: UI quick-start guidance and CLI doctor guidance | Needs proof | `src-ui/src/components/OnboardingGate.tsx` renders a first-run setup launcher with guided steps and routes to Connections; `tests/onboarding-setup-banner.spec.ts` covers generic, detected-Ollama, and configured-Ollama launcher states; CLI exposes `stallion doctor`. | Add a reusable Playwright lane that opens quick-start guidance from the UI and reaches the relevant configuration/chat path. Add/confirm doctor tests for configured, detected, missing, and effective runtime/provider states plus action labels/fix commands. |
| P1-G4b: new-user adoption proof | Open | No dated adoption-blockers artifact or scripted first-run transcript was found for this closeout. | Run the adoption-blockers workflow or create a scripted temp-home transcript from clone/start to chat-capable path; record friction as fixes or documented follow-ups before Phase 1 completion. |
| P1-G5: managed, connected, and ACP chat flows | Implemented | `src-server/services/orchestration-service.ts` uses adapter registry dispatch; tests include `tests/new-chat-provider-managed.spec.ts`, `tests/builtin-runtime-workflow.spec.ts`, `tests/orchestration-chat-flow.spec.ts`, `tests/acp-project-context.spec.ts`, and the packaged `tests/cross-runtime-chat-switching.spec.ts` route-intercepted fixture for managed, connected Claude/Codex, and ACP chat. | Keep this lane in the focused product e2e bundle and CI; do not mark Phase 1 complete until the other Phase 1 gates also pass. |
| P1-G5: conversation, agent, and project switching reliability | Implemented | App routing and project lifecycle tests exist (`src-ui/src/app-shell/routing.ts`, `tests/project-lifecycle.spec.ts`); new-chat context selection has project/agent filtering in `src-ui/src/components/NewChatModal.tsx`; `tests/cross-runtime-chat-switching.spec.ts` now asserts tab conversation switching across managed/connected/ACP sessions and context switching from Alpha-scoped agents to a Beta-scoped Codex-only project. | Keep route-intercepted switching proof in the product e2e bundle; broader entity-hierarchy project-scoping edge cases remain tracked under P1-G5b. |
| P1-G5b: project agent scoping | Needs proof | Shared helpers implement `projectAllowsAgent`, `availableAgentSlugsForProject`, and diagnostics in `packages/contracts/src/project-reference-integrity.ts`; project routes normalize/validate scopes and return warnings; `tests/project-agent-scoping.spec.ts` exists. | Current e2e is shallow. Add proof for unscoped = all agents, scoped = selected agents, explicitly empty = no agents, and stale references = diagnostics without destructive deletion. |
| P1-G5b: agent-type-aware editor surfaces | Implemented | `packages/contracts/src/agent-capability-profile.ts` defines managed/connected/ACP profiles and tabs; `src-ui/src/views/AgentEditorForm.tsx` renders Skills/Tools/Commands for managed agents, Runtime for connected agents, and Connection for ACP agents; `tests/agents.spec.ts` seeds all three runtime categories. | Run focused `tests/agents.spec.ts` as closeout evidence and confirm assertions cover all required visible surfaces. |
| P1-G5b: sidebar/navigation cleanup and hierarchy | Needs proof | Routing maps Registry, Connections, Playbooks, Projects/layout routes, and compatibility aliases in `src-ui/src/app-shell/routing.ts`; `docs/design/entity-hierarchy.md` documents the target hierarchy. | Verify the live sidebar matches the hierarchy or add a dated re-scope note. Add persisted layout selection and restore-on-root proof if not already covered. |
| P1-G5b: registry consolidation | Needs proof | `src-ui/src/views/RegistryView.tsx` and `src-ui/src/__tests__/RegistryView.test.tsx` cover unified tabs for agents, skills, integrations, and plugins; `tests/registry.spec.ts` and `tests/registry-install.spec.ts` are assigned in `tests/e2e-manifest.mjs`. | Registry browse/install exists but full unified lifecycle parity and security proof belong to Phase 2 gates before completion. |
| P1-G5b: playbooks rename cleanup | Needs proof | Routing supports `/playbooks` plus `/prompts` compatibility; `tests/playbooks.spec.ts` covers Playbooks formerly Prompts; `src-server/runtime/__tests__/runtime-control-tools.test.ts` keeps both `list_playbooks` and `list_prompts` auto-approved. | Keep aliases; do not remove prompt compatibility until tests prove callers migrated. Closeout should verify user-facing docs/API references do not present prompts as the primary new name. |
| P1-G6: `stallion-control` real management action | Needs proof | `src-server/tools/stallion-control-*.ts` exists; `src-server/tools/__tests__/stallion-control-agent-tools.test.ts` covers payload mapping; `examples/self-configuring-agent/README.md` documents a control-loop demo shape. | Add/run an integration or e2e using temp home that invokes a real management action (project/playbook/integration create/update) and verifies persisted result through API or UI. |

## Phase 2 Matrix

| Requirement / gate | Status | Evidence found | Sequencing classification | Missing proof / next action |
| --- | --- | --- | --- | --- |
| P2-G1: `stallion plugin create` scaffold | Implemented | `packages/cli/src/commands/init.ts` implements `createPlugin()` templates for `full`, `layout`, and `provider`; `packages/cli/src/__tests__/create-plugin.test.ts` exists; docs in `docs/guides/build-your-first-plugin.md` and `docs/reference/cli.md`. | Proof for already-landed behavior may be prepared before Phase 1 closes. | Run/extend create-plugin fixture proof in closeout lane. |
| P2-G1: `stallion plugin dev` hot reload visible in browser | Needs proof | `packages/cli/src/dev/server.ts`, `watchers.ts`, and `registry.ts` implement dev preview, rebuild, config reload, and SSE reload; `packages/cli/src/__tests__/dev-registry.test.ts` covers dev registry helpers. | Audit/prep only until Phase 1 proof passes, unless leader records an exception for already-landed behavior proof. | Add browser smoke that creates a plugin, runs dev server on a unique port, observes registry/preview, changes a label/content, and observes reload. |
| P2-G2: Getting Started starter plugin | Needs proof | `examples/minimal-layout` is a plausible getting-started layout and appears in `examples/registry/manifest.json`. | Audit/prep only. | Rename/package as the required Getting Started starter or document mapping; add README/doc check and smoke test. |
| P2-G2: Coding starter plugin | Open | Built-in coding layout exists; no curated coding starter plugin in `examples/registry/manifest.json` was found. | Implementation blocked until Phase 1 closes. | Create a dedicated coding layout plugin with file/browser, terminal or command surface, diff/code-focused chat affordance, README, manifest validation, and smoke test. |
| P2-G2: Knowledge/docs starter plugin | Needs proof | `examples/enterprise-layout` includes notes/knowledge namespace patterns and appears in the registry manifest. | Audit/prep only. | Decide if enterprise-layout satisfies Knowledge/docs or create a narrower curated docs starter; add README/doc check and smoke test for expected knowledge/document affordance. |
| P2-G3: hosted registry manifest | Needs hosted decision | Local `examples/registry/manifest.json` exists, is documented in `examples/registry/README.md`, and has reproducible local/hosted-compatible proof through `npm run proof:registry-manifest`. | Proof for the local fixture is allowed; hosted completion remains open. | Add hosted URL proof (for example GitHub Pages) or explicitly rescope Phase 2 to local-only registry proof before checking the roadmap item. Keep unavailable/malformed hosted-manifest tests in the focused proof lane. |
| P2-G4: one-click UI install from registry | Needs proof | `src-server/routes/registry.ts` has plugin install/uninstall routes; `src-ui/src/views/RegistryView.tsx`, `src-ui/src/__tests__/RegistryView.test.tsx`, and `tests/registry-install.spec.ts` cover UI install/remove behavior. | Proof for already-landed behavior may be prepared before Phase 1 closes if leader records exception; otherwise audit/prep only. | Run/extend Playwright flow against fixture manifest: browse, install, installed state, duplicate install, actionable failure. |
| P2-G4/P2-G5: registry install security | Needs proof | Plugin prompt safety and unsafe manifest uninstall tests exist in `src-server/routes/__tests__/plugin-install-shared.test.ts`; context-safety tests cover plugin manifest scanning. | Audit/prep only; security fixes may be narrow exceptions if already-landed install behavior is unsafe. | Add negative tests for disallowed protocols, hosted fetch failures, malformed manifest schemas, path traversal/escape, local path outside explicit local-install flow, duplicate IDs, alias collisions, and install-root containment. |
| P2-G5: CLI/UI registry parity | Needs proof | CLI registry install helpers/tests exist under `packages/cli/src/commands/install-registry.ts` and `packages/cli/src/__tests__/install-registry.test.ts`; server/UI registry install routes/tests exist. | Audit/prep only. | Add shared fixture proof that CLI and UI agree on identity, aliasing, install markers, and error semantics. |
| P2-G6: smart routing plugin | Open | Competitive docs mention smart routing; no plugin implementation or routing-decision telemetry instrument was found. | Implementation blocked until Phase 1 closes; roadmap re-scope can be prepared as docs if chosen by leader/user. | Either implement the plugin with routing decision/fallback tests after Phase 1 proof, or add dated ADR/roadmap re-scope before Phase 2 can close. |

## Entity-Hierarchy Workstream Matrix

| Workstream | Status | Evidence found | Missing proof / next action |
| --- | --- | --- | --- |
| Project agent scoping | Needs proof | `ProjectConfig.agents?: string[]`; scope helpers/diagnostics in `packages/contracts/src/project-reference-integrity.ts`; project routes normalize/validate; `NewChatModal` filters by selected project agents/layout agents. | Add comprehensive P1-G5b e2e for unscoped/scoped/empty/stale-reference behavior and project-scoped agent policy preservation during switching. |
| Agent-type-aware editor surfaces | Implemented | Capability profiles and editor tabs are implemented for managed, connected, and ACP agents. | Run `tests/agents.spec.ts` and tighten assertions if needed for managed-only skills/tools/commands and connected/ACP absence of managed surfaces. |
| Sidebar/navigation cleanup | Needs proof | Routes support Projects/layouts, Agents, Playbooks, Registry, Connections, Plugins, Schedule, Monitoring; compatibility aliases remain. | Verify actual sidebar labels/order against `docs/design/entity-hierarchy.md`; add persisted layout selection and restore-on-root proof. |
| Registry consolidation | Needs proof | RegistryView unifies agents/skills/integrations/plugins; route tests exist across catalogs. | Still needs Phase 2 parity/security gates before marking complete. |
| Playbooks rename cleanup | Needs proof | `/prompts` compatibility maps to Playbooks and tests cover Playbooks. | Audit docs/API/CLI references and keep aliases until callers are proved migrated. |

## Proof Lanes To Add Or Extend

| Lane name | Gate coverage | Suggested file(s) |
| --- | --- | --- |
| `phase1-no-aws-startup` | P1-G1 | `npm run proof:phase1-no-aws-startup` runs `./stallion start --temp-home --clean --force --instance=phase1-no-aws-* --port=<unique> --ui-port=<unique>` with AWS env scrubbed, checks `/api/system/status`, stops the instance, and fails if `~/.stallion-ai` changes. |
| `adapter-registration-contract` | P1-G2 | Extend `src-server/providers/__tests__/provider-system.spec.ts`, `src-server/runtime/__tests__/*plugin-loader*.test.ts`, and contract tests if shared surface moves to `packages/contracts`. |
| `ollama-basic-chat` | P1-G3 | Extend `src-server/providers/__tests__` or add deterministic e2e/route-intercepted Playwright proof. |
| `onboarding-quick-start` | P1-G4/P1-G4b | Extend `tests/onboarding-setup-banner.spec.ts` or add a first-run transcript artifact plus Playwright route to chat-capable path. |
| `cross-runtime-chat-switching` | P1-G5 | Added `tests/cross-runtime-chat-switching.spec.ts`; keep it bundled with `tests/new-chat-provider-managed.spec.ts`, `tests/builtin-runtime-workflow.spec.ts`, `tests/acp-project-context.spec.ts`, and `tests/orchestration-chat-flow.spec.ts` for focused closeout runs. |
| `entity-hierarchy-proof` | P1-G5b | Extend `tests/project-agent-scoping.spec.ts`, `tests/agents.spec.ts`, `tests/project-lifecycle.spec.ts`, and app routing/sidebar tests. |
| `stallion-control-management-action` | P1-G6 | Add temp-home integration/e2e invoking a real create/update action and verifying persisted state. |
| `plugin-dev-hot-reload` | P2-G1 | Add CLI + browser smoke for generated layout plugin dev server and reload. |
| `starter-plugin-smoke` | P2-G2 | Add manifest validation/readme/smoke tests for Getting Started, Coding, Knowledge/docs starters. |
| `registry-manifest` | P2-G3 | Added `npm run proof:registry-manifest` for the checked-in local fixture, hosted-compatible URL resolution, hosted fetch failure, malformed hosted payload, and CLI fixture source resolution. This lane proves fixture reproducibility only; hosted completion still needs a stable URL or explicit local-only re-scope. |
| `registry-install-parity-security` | P2-G4/P2-G5 | Extend `src-server/routes/__tests__/registry.routes.test.ts`, `plugin-install-shared.test.ts`, `packages/cli/src/__tests__/install-registry.test.ts`, `src-ui/src/__tests__/RegistryView.test.tsx`, and `tests/registry-install.spec.ts`. |
| `smart-routing-plugin` | P2-G6 | New plugin tests plus routing decision telemetry, or dated re-scope artifact. |

## Telemetry Gaps

The closeout PRD names these required instruments, but `src-server/telemetry/metrics.ts` currently exposes broader existing counters such as `providerOps`, `registryOps`, `pluginInstalls`, `systemOps`, `conversationOps`, and `uiCommandOps` instead of the closeout-specific names/attributes:

- `stallion.adapter.registration`
- `stallion.adapter.readiness`
- `stallion.startup.default_selection`
- `stallion.onboarding.recommendation`
- `stallion.chat.start_gate`
- `stallion.navigation.switch`
- `stallion.control.action`
- `stallion.plugin.dev`
- `stallion.registry.lifecycle`
- `stallion.plugin.install_security`
- `stallion.routing.decision`

**Closeout implication:** Any implementation lane that touches these areas must add or map the named instruments and prove attributes in tests before phase status updates.

## Phase 2 Sequencing Guard

Until Phase 1 proof passes, Phase 2 work should stay in one of these buckets:

| Bucket | Allowed now? | Items |
| --- | --- | --- |
| Audit/prep | Yes | Starter-plugin gap analysis, fixture design, registry parity/security test design, hosted-manifest hosting plan, smart-routing ADR/re-scope draft. |
| Proof for already-landed behavior | Only with leader-recorded narrow exception | `plugin create` scaffold proof, local `plugin dev` proof, current registry UI/CLI install proof, local manifest proof. |
| Net-new implementation | No | Coding starter plugin, knowledge starter if enterprise-layout is rejected, hosted registry implementation, new UI install semantics, smart routing plugin. |

## Handoff Notes

- Keep `docs/strategy/roadmap.md` unchanged until the relevant focused gates and phase completion gates pass.
- Phase 1 remains the hard gate for Phase 2 completion. The current repo has significant Phase 2 foundations, but Phase 2 should remain **Queued** until Phase 1 proof and Phase 2 gates are packaged.
- The highest-leverage next worker lane is P1-G1 + P1-G2 proof hardening because Phase 1a/1b unblock honest closure and constrain later registry/plugin work.
