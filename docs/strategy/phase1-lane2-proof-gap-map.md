# Phase 1 Lane 2 Onboarding/Core Proof Gap Map

Status captured for the Phase 1/2 closeout lane that owns onboarding, doctor,
core chat, switching, and `stallion-control` proof. Roadmap status should remain
unchanged until the full Phase 1 gate passes.

## Closure Matrix

| Gate | Current evidence | Gap closed in this lane | Remaining blocker before Phase 1 completion |
| --- | --- | --- | --- |
| P1-G4: CLI doctor explains readiness | `packages/cli/src/commands/lifecycle-doctor.ts` detects configured chat providers, Ollama, Bedrock credentials, Claude/Codex CLIs, and ACP/Kiro. | Doctor output now reports configured/detected/effective provider and runtime state plus concrete fix commands. Covered by `collectDoctorReport` tests. | A hermetic `./stallion doctor` transcript from a clean temp home is still needed for final closeout evidence. |
| P1-G4: UI quick-start guide entry point | `src-ui/src/components/OnboardingGate.tsx` renders a first-run setup launcher with a three-step setup checklist. | `tests/onboarding-setup-banner.spec.ts` now asserts the checklist copy and proves the recommended action routes to the runtime setup surface. | Full first-run adoption proof still needs an end-to-end clean-home transcript from clone/start to chat-capable path. |
| P1-G5: managed/connected/ACP chat proof | Existing Playwright and service coverage exercises provider-managed chat, orchestration chat, connected runtime catalog behavior, and ACP project-context coverage. | `OrchestrationService` now emits `stallion.chat.start_gate` outcomes and tests managed, connected, and ACP start gates through the shared orchestration path. | A final integrated Playwright lane must still run the product-bucket chat specs together. |
| P1-G5: conversation/project/agent switching | Existing product specs cover project agent scoping, project layout navigation, chat history/session switching, and new-chat routing. | This lane documents those as proof candidates and preserves the additive `stallion.navigation.switch` metric instrument for server-observable follow-up. | No server-side navigation switch emit location was added because the current switching paths are largely UI/local-storage driven; final closeout should either add UI telemetry or record this as the no-server-telemetry rationale. |
| P1-G6: `stallion-control` management action | `tests/default-agent-workflow.spec.ts`, `src-server/runtime/__tests__/runtime-default-agent.test.ts`, and `src-server/tools/__tests__/*stallion-control*` cover tool surfacing and payload shape. | This lane adds the `stallion.control.action` metric instrument for the management-action proof lane to emit without changing tool behavior. | Final proof still needs a real management action in temp home, such as creating a playbook/project through `stallion-control` and verifying persistence. |

## Focused Proof Commands

Run these before claiming Lane 2 closure:

```bash
npm test -- packages/cli/src/__tests__/lifecycle.test.ts src-server/routes/__tests__/system.routes.test.ts src-server/services/__tests__/orchestration-service.test.ts src-ui/src/__tests__/onboarding-gate-utils.test.ts
PW_BASE_URL=http://localhost:5173 npx playwright test tests/onboarding-setup-banner.spec.ts tests/orchestration-chat-flow.spec.ts tests/new-chat-provider-managed.spec.ts tests/default-agent-workflow.spec.ts
npx biome check packages/cli/src/commands/lifecycle-doctor.ts packages/cli/src/__tests__/lifecycle.test.ts src-server/telemetry/metrics.ts src-server/routes/system-status-routes.ts src-server/routes/__tests__/system.routes.test.ts src-server/services/orchestration-service.ts src-server/services/__tests__/orchestration-service.test.ts src-ui/src/components/OnboardingGate.tsx src-ui/src/__tests__/onboarding-gate-utils.test.ts tests/onboarding-setup-banner.spec.ts
npx tsc --noEmit
```

`tests/project-agent-scoping.spec.ts` remains the project-switching proof
candidate, but it expects a live API-backed app rather than a Vite-only routed
UI run.

## Shared-Hunk Note

The only shared cross-lane files touched here are additive telemetry/orchestration
hunks:

- `src-server/telemetry/metrics.ts` adds the Lane 2 instruments.
- `src-server/services/orchestration-service.ts` records start-gate outcomes but
  does not change adapter readiness or registration logic.
