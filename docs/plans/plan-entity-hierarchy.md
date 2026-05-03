# Plan: Entity Hierarchy & Navigation Restructure

> Execution plan for the active entity-hierarchy initiative described in [`docs/design/entity-hierarchy.md`](../design/entity-hierarchy.md).

*Last updated: 2026-04-12*
*Scope:* Active-now Phase 1d hardening work plus explicitly gated Phase 2 follow-ons for registry/navigation productization.

---

## Goal

Align Stallion's navigation and configuration model with the actual entity hierarchy:

- projects own layouts and scope available agents
- managed agents own skills/tools/commands
- connected agents own runtime settings
- registry is the unified browse/install surface
- connections remains the backend/configuration surface

## Why this is active now

Repo guidance already names **Entity Hierarchy & Navigation Restructure** as the current initiative, but the roadmap did not previously surface it. This plan turns the design doc into an execution artifact while preserving the roadmap's status model: only the Phase 1 portions are active now, and the Phase 2 portions stay queued until Phase 1 proof/hardening closes.

## Design Source

Primary design: [`docs/design/entity-hierarchy.md`](../design/entity-hierarchy.md)

Key anchored decisions from the design:
- managed vs connected agent split
- project-level agent scoping
- prompts renamed to playbooks
- registry as the unified browse/install surface
- sidebar/nav cleanup to match the hierarchy

---

## Phase Gate

- **Active now (Phase 1 / Phase 1d):** project agent scoping, agent-type-aware editor surfaces, and the minimum navigation cleanup required to reduce current layout/agent/project friction.
- **Queued until Phase 1 closes (Phase 2 follow-ons):** registry consolidation, broader playbooks rename cleanup, and any install-surface/productization work that depends on ecosystem polish.
- If a task belongs to a queued lane, do not start it just because it appears in this plan; use the roadmap status first.

## Workstreams

### 1. Project agent scoping

**Goal:** projects can explicitly choose which agents are available.

**Tasks**
- Add agent picker to project editor
- Add agent selection step to project creation flow
- Filter chat and layout agent selectors by project assignment
- Preserve backward compatibility when `ProjectConfig.agents` is unset

**Primary files**
- `src-ui/src/views/projects/*`
- `src-ui/src/contexts/*navigation*`
- `src-ui/src/components/*agent*`
- `packages/contracts/src/project*`

**Done when**
- A project can restrict available agents
- Existing projects keep the current all-agents behavior until scoped

### 2. Agent-type-aware editor surfaces

**Goal:** the agent editor reflects what Stallion actually controls for each agent type.

**Tasks**
- Managed agents: Basic | Skills | Tools | Commands
- Connected agents: Basic | Runtime
- ACP agents: Basic | Connection
- Add agent type/runtime summary to the agents list

**Primary files**
- `src-ui/src/views/Agents*`
- `src-ui/src/components/agent-editor/*`
- `packages/contracts/src/agent*`

**Done when**
- Managed and connected agents no longer share the same misleading editor surface
- Agent list clearly shows managed vs connected vs ACP context

### 3. Registry consolidation *(Queued until Phase 1 closes)*

**Goal:** registry becomes the single browse/install surface for agents, skills, integrations, and plugins.

**Tasks**
- Standardize registry views and install actions across entity types
- Keep Plugins page for post-install configuration only
- Remove duplicated install surfaces where registry now owns the workflow

**Primary files**
- `src-ui/src/views/RegistryView.tsx`
- `src-server/routes/api/registry*`
- `packages/sdk/src/query-domains/*registry*`

**Done when**
- Registry is the obvious install surface
- Plugins page is configuration-focused instead of install-focused

### 4. Playbooks rename cleanup *(Queued until Phase 1 closes)*

**Goal:** finish the Prompts → Playbooks transition consistently.

**Tasks**
- Keep `/api/playbooks` as canonical surface
- Preserve compat aliasing only where still needed
- Update remaining docs/UI references that still teach the old name as primary

**Primary files**
- `src-server/routes/*playbook*`
- `packages/sdk/*playbook*`
- `docs/strategy/*`
- `README.md`

**Done when**
- Playbooks is the primary user-facing term everywhere current docs are maintained

### 5. Sidebar and navigation cleanup

**Goal:** top-level navigation reflects the hierarchy instead of legacy peer concepts.

**Phase gate:** only the navigation work needed to support active Phase 1 flows is in scope now. Removing legacy standalone install surfaces waits for the queued registry/productization lanes above.

**Tasks**
- Keep sidebar centered on Projects, Agents, Playbooks, Registry, Connections, Plugins, Schedule, Monitoring
- Remove standalone Skills and standalone Layouts navigation surfaces once replacement flows are in place
- Ensure project-layout navigation still goes through `setLayout()` rules

**Primary files**
- `src-ui/src/components/sidebar/*`
- `src-ui/src/contexts/NavigationContext*`
- `src-ui/src/App.tsx`

**Done when**
- Sidebar matches the target hierarchy
- Navigation behavior remains stable and restore-on-reload still works

---

## Recommended Execution Order

### Active-now order (Phase 1)
1. Project agent scoping
2. Agent-type-aware editor surfaces
3. Sidebar/navigation cleanup needed for those flows

### Queued follow-ons (Phase 2)
4. Registry consolidation
5. Playbooks rename cleanup
6. Remaining sidebar/navigation cleanup tied to registry/install-surface consolidation

This keeps the domain-model and active UX-hardening work first, while gating ecosystem/productization work behind the roadmap's queued Phase 2 status.

## Risks

- **Scope creep:** this initiative touches navigation, editors, registry, and project flows. Keep workstream boundaries explicit.
- **Backward-compat pressure:** playbooks/prompt aliases and unscoped projects must keep working during migration.
- **UI regressions:** project navigation and agent selection are high-traffic flows; changes need targeted smoke coverage.

## Verification

- `npx biome check src-server/ src-ui/ packages/`
- `npx tsc --noEmit`
- `npm test`
- Relevant Playwright coverage for changed navigation/editor/project flows
- Manual smoke of:
  - project creation/editing
  - agent editing by type
  - registry browsing/install actions
  - project-scoped chat agent selection
