# Plan: Chat-First First-Run Onboarding

## Objective

Make the first thing a new user sees a usable chat, not a "create a project, working directory first" form. Seed a default project with a chat layout on first boot, route `/` to it, and turn the model-setup banner into the chat empty state ("Connect a model to send your first message"). Working directory becomes an optional, later step.

## Problem Statement

First run lands on project creation, framed around the filesystem:

- The root route resolver, when there is no last-viewed project and no existing project, returns `{ type: 'project-new' }` (`src-ui/src/app-shell/routing.ts:178`). The home effect in `App.tsx` mirrors this: with no projects it does `navigate('/projects/new')` (`src-ui/src/App.tsx:193`).
- `project-new` renders `NewProjectModal` (`src-ui/src/app-shell/AppViewContent.tsx:115`). The modal leads with a featured "Working directory first" panel and copy "Point Stallion at the folder you actually want to work in" (`NewProjectModal.tsx:204–210`). Name is required; the coding layout is only offered once a directory is set (`312`).
- So a brand-new user with no AWS/Ollama/Claude configured is asked to pick a folder before they can do anything — the wrong first question for "I just want to talk to an agent."

Meanwhile the pieces for a chat-first start already exist:

- A **virtual `default` agent** is created at boot in `src-server/runtime/runtime-default-agent.ts` (`bootstrapRuntimeDefaultAgent`, name "Stallion", full stallion-control tools). It is materialized to disk only on first save (`src-server/services/agent-service.ts:118–129`). A chat can target it immediately.
- App config is seeded from `seed/config/app.json` and falls back to `loadAppConfigFile` defaults (`src-server/domain/config-loader-app.ts:58–74`) — so there is already a first-boot config path to hook a project/layout seed into.
- The **setup banner** logic (`src-ui/src/components/onboardingGateUtils.ts`) already computes exactly the message we want for the empty state: `unconfigured` → "Connect an AI model to get started", `configured-no-chat` → "Connect an AI model to start chatting". It is currently rendered as a banner by `OnboardingGate` (`src-ui/src/components/OnboardingGate.tsx`), not inside chat.

## Scope

### In Scope

- Seeding a default project + chat layout on first boot (when none exist).
- Routing `/` to that project's chat layout via `setLayout` (persisting `lastProject`/`lastProjectLayout`).
- A chat empty state that folds in the model-setup message and CTA.
- Demoting working-directory to an optional later step in the new-project flow.

### Out Of Scope (this plan)

- Removing `NewProjectModal` — it remains for explicit project creation.
- Multi-project onboarding wizards.
- Auth/first-user setup.

## Current-State Map

| Concern | Location |
| --- | --- |
| Root-route fallback to `project-new` | `src-ui/src/app-shell/routing.ts:168–178` |
| Home effect navigates to `/projects/new` | `src-ui/src/App.tsx:174–193` |
| `project-new` → NewProjectModal | `src-ui/src/app-shell/AppViewContent.tsx:115` |
| "Working directory first" copy | `src-ui/src/components/NewProjectModal.tsx:204–210, 312` |
| Setup-banner variants + copy | `src-ui/src/components/onboardingGateUtils.ts:41–155` |
| Banner host | `src-ui/src/components/OnboardingGate.tsx` |
| Virtual default agent | `src-server/runtime/runtime-default-agent.ts:54–118` |
| Default-agent materialize-on-save | `src-server/services/agent-service.ts:118–129` |
| App-config seed/default | `src-server/domain/config-loader-app.ts:58–74`; `seed/config/app.json` |
| Navigation rules (`setLayout` persistence) | `CLAUDE.md` → Navigation |

## Navigation Constraint

Per `CLAUDE.md`, project-layout navigation MUST go through `setLayout(projectSlug, layoutSlug)` from `useNavigation()`, which persists `lastProject`/`lastProjectLayout` to localStorage so `/` restores the last-viewed project. The home resolver already honors this order (`routing.ts:168–186`, `App.tsx:174–191`). Any new routing added here uses `setLayout`, never raw `navigate('/projects/...')`.

## Phases

### Phase 1 — Seed a default project + chat layout on first boot

**Entry:** fresh `~/.stallion-ai` has no projects; `/` falls to `project-new`.

**Steps:**
- On first boot (no projects exist), seed one project (e.g. slug `welcome` / "Get Started") with a single chat layout targeting the virtual `default` agent. Hook into the existing first-boot config path next to `loadAppConfigFile` (`config-loader-app.ts`) / startup seeding, mirroring how `seed/config/app.json` is applied. No working directory required.
- The layout uses the default chat surface (the `DefaultLayout` / chat dock already render an "Open Chat" empty state — `src-ui/src/layouts/index.tsx:27`), pointed at `default`.
- Idempotent: only seed when zero projects exist; never overwrite a user project.

**Exit:** A clean install boots with exactly one project containing a chat layout bound to the `default` agent. Re-running does not duplicate it. Server unit test asserts seed-once behavior.

### Phase 2 — Route `/` to the seeded chat

**Entry:** Phase 1 merged; a project now exists on first boot.

**Steps:**
- With the seed in place, the existing home effect already prefers "first project's first layout" (`App.tsx:183–186`) — verify it selects the chat layout via `setLayout` so `lastProject`/`lastProjectLayout` persist.
- Adjust the no-project fallback so that if seeding is enabled, `/` resolves to the seeded chat rather than `project-new` (`routing.ts:178`). Keep `project-new` reachable explicitly (Cmd/Ctrl+N, sidebar "New Project").

**Exit:** First run lands in chat, not the project form. Reload restores it (persistence verified). A unit test on `resolveViewFromPath` covers the seeded-project path; the existing `App` routing tests stay green.

### Phase 3 — Fold the setup banner into the chat empty state

**Entry:** Phases 1–2 merged; user is in chat but may have no model connected.

**Steps:**
- Reuse `setupBannerVariant` / `buildSetupBannerContent` (`onboardingGateUtils.ts`) to render the model-connect message **inside the chat empty state** when no chat-ready model is configured — e.g. "Connect a model to send your first message" with the existing `actionTarget` CTA to Connections.
- Keep `OnboardingGate`'s blocking behavior only for server-connect failure (its stated purpose, `OnboardingGate.tsx:1–5`); the model-setup case moves into chat so the user sees the agent first and the next step second.
- Preserve the existing variant logic (`detected-provider`, `runtime-only`, `configured-no-chat`, `unconfigured`) — only the host changes.

**Exit:** With no model configured, the seeded chat shows the connect-a-model CTA in its empty state; configuring a model clears it. The banner no longer double-renders. Empty-state copy is unit-tested against each variant.

### Phase 4 — Demote working directory to optional/later

**Entry:** Phases 1–3 merged.

**Steps:**
- Reframe `NewProjectModal` so working directory is a clearly optional field rather than the featured "Working directory first" hero (`NewProjectModal.tsx:204–210`). It is already technically optional (label says "optional", `213–215`); the framing and required-name ordering are the issue.
- Offer "add a working directory / coding layout" as a follow-up affordance from the seeded project, not a precondition for chatting.

**Exit:** A user can chat first and attach a directory later. Creating a project without a directory is the default, unremarkable path. `NewProjectModal.test.tsx` updated for the new framing.

### Phase 5 (optional) — Registry/Plugins merge note

Not required for chat-first onboarding, but the single-install-surface direction is adjacent. Per `docs/design/entity-hierarchy.md`, Registry is the unified browse/install surface for agents, skills, integrations, and plugins, while Plugins keeps a separate page for post-install configuration (decision D3). A future phase could route a first-run "add capabilities" CTA to Registry so new users have one install entry point. This is a pointer, not committed scope here.

## Test Strategy

- **Seed (server):** unit test that first boot with an empty home seeds exactly one project+chat layout bound to `default`, and that a second boot is a no-op.
- **Routing (UI):** `resolveViewFromPath` resolves `/` to the seeded chat layout when it exists; `setLayout` is used (persistence asserted) rather than raw navigate.
- **Empty state (UI):** chat empty state renders the correct CTA for each `setupBannerVariant`, and hides when a chat-ready model is configured.
- **NewProjectModal:** can submit with no working directory; framing change covered.
- Keep existing `OnboardingGate.test.tsx`, `NewProjectModal.test.tsx`, and App routing tests green.
- If UI changes ship, run the relevant Playwright lane per `CLAUDE.md`.

## Risks

- **Seed-once correctness:** seeding must key off "zero projects" and never clobber user state; a bug here writes into `~/.stallion-ai`. Guard with an explicit existence check and a test.
- **Persistence vs. seed race:** the home effect reads `lastProject` from localStorage; on the very first run that is empty, so it falls through to first-project. Ensure the seed exists before the effect runs (server seeds at boot; UI reads projects after).
- **Banner relocation regressions:** `OnboardingGate` currently owns dismissal state and reconnect handling; moving only the model-setup case must not disturb the server-disconnect blocking path.
- **Virtual default agent:** chat targets `default` which is virtual until first save (`agent-service.ts:118`). Confirm the chat layout can address it before materialization.

## Acceptance Criteria

- A clean install boots into a usable chat bound to the `default` agent, with no working-directory step required first.
- `/` restores the seeded chat on reload via `setLayout` persistence.
- When no chat-ready model is configured, the connect-a-model CTA appears in the chat empty state, not as a separate setup banner.
- Project creation no longer presents working directory as the first/required concern.
- No duplicate seeding; existing user projects are untouched.
