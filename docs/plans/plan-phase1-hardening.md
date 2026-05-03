# Plan: Phase 1 Hardening

**Status:** Draft
**Date:** 2026-04-11
**Author:** Codex
**Depends on:** [docs/strategy/roadmap.md](../strategy/roadmap.md), [docs/strategy/differentiators.md](../strategy/differentiators.md), [docs/strategy/competitive-landscape.md](../strategy/competitive-landscape.md)

---

## Goal

Execute Phase 1 in a way that removes the Bedrock-first adoption gate, makes provider/runtime wiring extensible, and gives new users a working first-run path in under five minutes.

This plan turns the roadmap items into an implementation sequence with concrete file targets, dependency order, and verification criteria.

---

## Why This First

The current architecture already contains pieces of a multi-provider system, but the first-run path still assumes Bedrock in the hot path:

- `packages/contracts/src/provider.ts` keeps `ProviderKind` closed to `bedrock | claude | codex`
- `packages/contracts/src/config.ts` requires `AppConfig.region`
- `src-server/runtime/runtime-startup.ts` only seeds a default provider connection when Bedrock credentials exist
- `src-server/runtime/runtime-default-agent.ts` creates the default agent through Bedrock model creation
- `packages/cli/src/commands/lifecycle.ts` exposes a machine-prereq `doctor`, not a provider/runtime readiness report
- `README.md` still positions Bedrock credentials as a prerequisite

That makes Phase 1a and 1b effectively one architectural track: Stallion cannot have a credible first-run wizard until provider and runtime contracts stop assuming Bedrock.

---

## External Patterns To Steal

### Pi-mono

- Registry-based provider factories instead of a central `switch`
- Provider/model selection treated as data, with defaults and graceful fallback
- Support for OpenAI-compatible endpoints without special-case growth

### Hermes Agent

- Interactive setup flow: detect -> configure -> validate -> activate
- Plugin/provider interfaces with explicit activation rather than implicit takeover
- `setup` and `status` commands that tell the user exactly what is missing

### Happier

- "Configured vs detected vs effective" UX for mixed backends
- Provider-agnostic intent with provider-specific effective behavior surfaced clearly
- One canonical action/state model reused across CLI and UI

### Codex

- Quickstart succeeds before deep auth setup
- Provider/model configuration expressed as schema/data, not hard-coded startup branches

---

## Sequence

### Order

1. **1a. Provider contracts and Bedrock gate removal**
2. **1b. Runtime/model adapter registry**
3. **1c. Onboarding, detection, and doctor**
4. **1d. Core flow hardening and smoke testing**

### Rationale

- `1c` depends on a real capability graph, not Bedrock-specific checks.
- `1b` should land before the wizard so the UI and doctor reflect stable adapter metadata.
- `1d` should happen after the new startup path exists; otherwise the audit will churn during architecture changes.

---

## Workstream 1a: Remove The Bedrock Gate

### Outcome

Core startup, contracts, and defaults no longer require AWS credentials. Bedrock becomes one provider, not the implicit default architecture.

### Deliverables

1. Make `ProviderKind` extensible.
2. Make `AppConfig.region` optional.
3. Replace Bedrock-only startup seeding with provider detection and selection.
4. Decouple the default agent from Bedrock-specific model creation.
5. Remove AWS credentials from first-run README requirements.

### Concrete Changes

#### Contracts

- Change `packages/contracts/src/provider.ts`
  - Replace literal union with `string`
  - Export well-known constants for built-ins, e.g. `PROVIDER_BEDROCK`, `PROVIDER_CLAUDE`, `PROVIDER_CODEX`
- Change `packages/contracts/src/config.ts`
  - Make `region?: string`
  - Audit downstream consumers for nullable handling

#### Startup and defaults

- Change `src-server/runtime/runtime-startup.ts`
  - Replace `seedRuntimeDefaultProviderConnection()` Bedrock-only logic with ranked provider detection
  - Detection order for Phase 1:
    - configured provider connections
    - reachable local Ollama
    - Bedrock credentials present
    - runtime prerequisites for Claude/Codex
    - ACP connections present
- Change `src-server/runtime/runtime-default-agent.ts`
  - Stop assuming Bedrock-backed model creation
  - Resolve the default model/runtime from detected default provider/runtime settings
- Change `src-server/routes/system.ts`
  - Add capability detection details instead of a Bedrock-centric `ready` check

#### Docs

- Change `README.md`
  - Remove AWS credentials as the universal prerequisite
  - Add "works with Ollama or another configured provider" messaging
  - Document provider detection and `./stallion doctor`

### File Targets

- `packages/contracts/src/provider.ts`
- `packages/contracts/src/config.ts`
- `src-server/runtime/runtime-startup.ts`
- `src-server/runtime/runtime-default-agent.ts`
- `src-server/routes/system.ts`
- `README.md`

### Risks

- `region` is read in Bedrock model catalog and validation paths; optionality will ripple into model/pricing routes.
- Existing tests may assume `region` is always present.
- Some UI forms still validate region as if globally required.

### Exit Criteria

- `./stallion start` can succeed without AWS credentials.
- Default startup does not create a broken Bedrock-only path when no Bedrock creds exist.
- README quickstart reflects provider-neutral first run.

---

## Workstream 1b: Registry-Driven Providers And Runtime Adapters

### Outcome

Provider factories and runtime adapters are registered through metadata and registries rather than fixed switch statements and hard-coded runtime maps.

### Deliverables

1. Replace `llm-router` switch logic with registry-backed factories.
2. Expand adapter contracts to include display metadata and prerequisites.
3. Remove runtime helper assumptions tied to fixed provider names.
4. Register built-ins through one path and allow future plugin registration.
5. Add an Ollama runtime adapter or a documented placeholder contract if runtime support is deferred.

### Concrete Changes

#### Model provider registry

- Change `src-server/services/llm-router.ts`
  - Replace `switch (conn.type)` with registry lookup
  - Support lazy factory registration for `ollama`, `openai-compat`, `bedrock`, future providers
- Prefer reuse of existing provider registry patterns in:
  - `src-server/providers/registry.ts`
  - `src-server/providers/connection-factories.ts`

#### Runtime adapter contract

- Change `src-server/providers/adapter-shape.ts`
  - Add metadata required by UI/doctor, for example:
    - display name
    - description
    - capabilities
    - optional default config builder
- Change `src-server/services/connection-service-helpers.ts`
  - Remove `RUNTIME_CAPABILITY_MAP`, `runtimeNameForProvider()`, `runtimeDescriptionForProvider()` assumptions
  - Read adapter metadata instead

#### Runtime initialization

- Change `src-server/runtime/stallion-runtime.ts`
  - Stop constructing adapters as permanent class fields if they can be registered externally
- Change `src-server/runtime/runtime-initialize.ts`
  - Keep built-in registration here, but make it the canonical registration path
  - Ensure plugin-registered adapters can coexist without core edits

### File Targets

- `src-server/services/llm-router.ts`
- `src-server/providers/registry.ts`
- `src-server/providers/connection-factories.ts`
- `src-server/providers/adapter-shape.ts`
- `src-server/services/connection-service-helpers.ts`
- `src-server/runtime/stallion-runtime.ts`
- `src-server/runtime/runtime-initialize.ts`

### Risks

- The UI currently uses provider IDs directly for labels and capability display.
- Orchestration state and runtime IDs currently assume fixed provider names.
- There may be tension between "provider" for model inference and "provider" for runtime orchestration; the contracts need that boundary made explicit.

### Exit Criteria

- Built-in providers and runtimes are discoverable through registries, not special-case switches.
- Adding another provider or adapter does not require editing helper maps in multiple files.
- Existing Bedrock, Claude, and Codex runtimes still work through the new path.

---

## Workstream 1c: Onboarding, Detection, And Doctor

### Outcome

New users can understand what Stallion detected, what is missing, what will work immediately, and how to fix the rest from both CLI and UI.

### Deliverables

1. Capability graph endpoint for configured/detected/effective state.
2. Real first-run wizard in the UI.
3. Upgrade `./stallion doctor` to provider/runtime diagnostics.
4. Surface effective default agent/runtime/model choice.
5. Add quick-start guidance inside the app, not only in README.

### Concrete Changes

#### Capability graph

- Extend `src-server/routes/system.ts`
  - Return structured sections such as:
    - configured providers
    - detected local providers/runtimes
    - missing prerequisites
    - recommended default choice
    - effective readiness by capability: chat, runtime, tools, ACP

#### UI wizard

- Replace the current setup banner behavior in `src-ui/src/components/OnboardingGate.tsx`
  - Keep server-connect failure handling
  - Add first-run wizard when no usable provider/runtime exists
- Rework provider setup forms in `src-ui/src/views/provider-settings/ProviderConnectionForm.tsx`
  - Detectable presets
  - clearer field grouping
  - test/setup feedback before save

#### Doctor

- Change `packages/cli/src/commands/lifecycle.ts`
  - Keep Node/npm/git checks
  - Add provider/runtime checks:
    - Bedrock credentials
    - Ollama reachability
    - Claude/Codex CLI/runtime prerequisites
    - ACP connection presence
  - Print fix commands, not only pass/fail

#### Default choice visibility

- Add effective-state display in provider settings / connections UI
  - configured
  - detected
  - active default
  - why unavailable

### File Targets

- `src-server/routes/system.ts`
- `packages/cli/src/commands/lifecycle.ts`
- `src-ui/src/components/OnboardingGate.tsx`
- `src-ui/src/views/provider-settings/ProviderConnectionForm.tsx`
- related hooks under `src-ui/src/hooks/`

### Risks

- The current connect modal and onboarding gate are oriented around server connectivity, not provider readiness.
- A poor wizard can turn into a second settings page; it needs to be a constrained first-run flow.
- If capability data is not normalized in 1a/1b, the UI will drift into one-off logic.

### Exit Criteria

- A user with Ollama only can get to a working chat path without touching AWS.
- `./stallion doctor` explains both what works and what is missing.
- The UI shows a recommended path instead of a generic "Manage Connections" banner.

---

## Workstream 1d: Core Flow Hardening

### Outcome

After the architecture and onboarding changes land, the main chat/session/project flows are audited and stabilized.

### Deliverables

1. Smoke test all three agent categories: managed, connected, ACP.
2. Verify conversation switching, project switching, and agent switching.
3. Verify `stallion-control` still works through the new default path.
4. Fix any failing type, lint, or unit test coverage introduced by Phase 1.

### File Targets

- `src-server/routes/chat.ts`
- `src-server/services/orchestration-service.ts`
- `src-ui/src/hooks/useActiveChatSessionLifecycle.ts`
- `src-ui/src/contexts/active-chats-state.ts`
- `src-server/tools/stallion-control-*`

### Exit Criteria

- CI gates pass.
- Manual smoke path succeeds for each agent type.
- No regression in default agent availability or `stallion-control` wiring.

---

## Suggested Branch Breakdown

1. `feat/phase1-remove-bedrock-gate`
2. `feat/phase1-runtime-adapter-registry`
3. `feat/phase1-onboarding-doctor`
4. `fix/phase1-core-flow-hardening`

If one agent is working alone, keep them sequential. If parallelized later, `1c` should not start until the contracts and metadata from `1a/1b` are stable.

---

## Verification

### Required Gates

```bash
npx biome check src-server/ src-ui/ packages/
npx tsc --noEmit
npm test
```

### Phase 1 Specific Checks

1. Start Stallion on a machine without AWS credentials and verify the app still boots.
2. Verify `./stallion doctor` reports provider/runtime status with actionable guidance.
3. Verify the first-run UI recommends a usable path when Ollama is available.
4. Verify existing Bedrock, Claude, Codex, and ACP flows still appear with correct readiness status.
5. If UI changes are substantial, run a Playwright smoke test against the unique agent ports required by this repo.

---

## Definition Of Done For This Plan

This plan is complete when:

- Phase 1 work can be executed in the sequence above without re-deciding architecture mid-stream
- each workstream has explicit file targets and exit criteria
- the plan is linked from the strategy docs so future agents can find it quickly
