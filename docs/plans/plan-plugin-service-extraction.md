# Plan: Extract Plugin & System Lifecycle Logic into Services

## Objective

Move plugin and system-update business logic — git clone/pull, filesystem staging, dependency resolution, npm install, self-restart — out of Hono route handlers and into testable services. Consolidate the two duplicate plugin provider loaders. The payoff is that this logic becomes unit-testable; today most of it is untested because it is welded to route handlers.

## Problem Statement

A large amount of consequential, side-effecting logic lives directly in or immediately behind route files:

- **`src-server/routes/plugin-source.ts` (418 lines).** Git source detection, `git clone --depth 1` (`fetchPluginSource`, lines 124–182), conflict detection against installed plugins, recursive dependency resolution (`resolvePluginDependencies`, 232–337), and dependency install (`installPluginDependency`, 339–418). Pure-ish functions, but exported as loose functions called from routes, not a service.
- **`src-server/routes/plugin-install-shared.ts` (614 lines).** The real install/uninstall engine — `installPluginFromSource` (278–517) does manifest read + safety scan, dependency install, fs copy, agent/layout/prompt/integration/provider wiring, command auto-install, permission processing, and registry-alias bookkeeping; `uninstallInstalledPlugin` (519–562) tears it back down; plus registry-alias persistence helpers (`registry-installs.json`).
- **`src-server/routes/plugin-install-routes.ts` (273 lines).** Hono routes (`/`, `/preview`, `/install`) that orchestrate the above and shape responses.
- **`src-server/routes/plugin-config-routes.ts` (179 lines).** Settings/overrides/changelog/providers routes that each `await import('../domain/config-loader.js')` and `new ConfigLoader(...)` inline, and shell out to `git log` for changelog.
- **`src-server/routes/system-update-routes.ts` (526 lines).** Same shape, higher stakes: `core-update` runs `git pull --ff-only`, `npm run build:server`, `npm run build:ui`, then spawns a detached replacement `node dist-server/index.js` and `process.exit(0)` — all inline in the POST handler (439–516). Instance-state bookkeeping (`InstanceStateRecord`, sibling-conflict detection) is also inline.

Two provider loaders do nearly the same job:
- `src-server/routes/plugin-loader.ts` `loadPluginProviders` (used at install time, passes `pluginSettings` to factories).
- `src-server/runtime/runtime-plugin-loader.ts` `loadRuntimePluginProviders` (used at startup, clears providers first, handles `providerAdapter`/`auth`/`branding`/etc. and JSON-manifest registries).
They have overlapping but drifting `provider.type` switch statements — a bug fixed in one is easily missed in the other.

### Current test coverage

- `plugin-install-shared.test.ts` — 7 tests, covers alias bookkeeping, source-protocol rejection, malformed manifest, path-escape, alias collision, unsafe prompt files, unsafe-manifest uninstall. Good coverage of the **guards**, little of the happy-path install pipeline.
- `plugin-install-routes.test.ts` — 1 test.
- `system.routes.test.ts` — 11 tests against status routes; **no test exercises `core-update`'s pull/build/restart path** (it cannot be safely unit-tested as written — it would shell out and exit the process).
- `plugin-source.ts`, `plugin-config-routes.ts`, `system-update-routes.ts` update path, and both provider loaders are effectively untested because the logic is route- and process-entangled.

## Scope

### In Scope

- A `PluginLifecycleService` (or small cluster) owning fetch/stage/resolve/install/uninstall, with injected fs/git/exec seams.
- A `PluginConfigService` owning settings/overrides/changelog reads.
- A `SystemUpdateService` owning update detection, build, and restart orchestration behind injectable seams.
- Unifying the two provider loaders into one module with a shared `provider.type` dispatch.
- Thin routes that validate input, call the service, and shape the response.

### Out Of Scope

- Plugin sandboxing / isolation (tracked in ADR 0002).
- Changing the plugin manifest schema or the install wire contract.
- The UI plugin registry (`src-ui/src/core/PluginRegistry.ts`).

## Current-State Map

| Concern | Location |
| --- | --- |
| Git fetch / clone | `routes/plugin-source.ts:124–182` |
| Conflict detection | `routes/plugin-source.ts:184–230` |
| Dependency resolve (recursive) | `routes/plugin-source.ts:232–337` |
| Dependency install (recursive) | `routes/plugin-source.ts:339–418` |
| Install engine | `routes/plugin-install-shared.ts:278–517` |
| Uninstall engine | `routes/plugin-install-shared.ts:519–562` |
| Registry-alias persistence | `routes/plugin-install-shared.ts:70–242` |
| Install/preview routes | `routes/plugin-install-routes.ts` |
| Settings/overrides/changelog routes | `routes/plugin-config-routes.ts` |
| Core update (pull/build/restart) | `routes/system-update-routes.ts:439–516` |
| Instance-state bookkeeping | `routes/system-update-routes.ts:21–304` |
| Provider loader (install-time) | `routes/plugin-loader.ts` |
| Provider loader (startup) | `runtime/runtime-plugin-loader.ts` |

## Phases

Each phase is one session, behavior-preserving, and exits on the standard gates.

### Phase 1 — Seam the side effects

**Entry:** current code; git/exec/fs called directly via `node:child_process` and `node:fs`.

**Steps:**
- Introduce thin injectable seams: a `GitClient` (clone/pull/log/rev-parse), an `Exec` (npm/which), and reuse of the existing storage/fs patterns. Default implementations wrap the current `execFile`/`fs` calls with the same `windowsHide: true` and timeouts.
- Thread the seams through `fetchPluginSource`, `installPluginDependency`, the changelog route, and `core-update` — without moving the logic yet.

**Exit:** Every git/npm/fs effect in the listed files goes through an injectable seam; defaults preserve current behavior. Tests green. New tests can now fake git for the first time.

### Phase 2 — Extract PluginLifecycleService

**Entry:** Phase 1 merged.

**Steps:**
- Create `PluginLifecycleService` wrapping `fetchPluginSource`, `detectPluginConflicts`, `resolvePluginDependencies`, `installPluginFromSource`, `uninstallInstalledPlugin`, and the registry-alias helpers. Keep the functions but make the service the entry point.
- Reduce `plugin-install-routes.ts` to: validate (`pluginInstallSchema`/`pluginPreviewSchema`), call the service, map errors (`ContextSafetyError` → 400) and shape JSON.

**Exit:** Routes contain no fs/git logic. The install happy path (clone → stage → wire agents/layout → permissions) has unit tests using the Phase-1 git/fs fakes — coverage that did not exist before. Tests green.

### Phase 3 — Extract PluginConfigService

**Entry:** Phase 2 merged.

**Steps:**
- Create `PluginConfigService` that owns the repeated `new ConfigLoader(...)` + `loadPluginOverrides()`/`savePluginOverrides()` flows and the `git log` changelog read (via the Phase-1 `GitClient`).
- Reduce `plugin-config-routes.ts` to thin handlers over the service.

**Exit:** Settings/overrides round-trip and changelog parsing are unit-tested without HTTP. Tests green.

### Phase 4 — Extract SystemUpdateService

**Entry:** Phase 3 merged.

**Steps:**
- Create `SystemUpdateService` owning `core-update` detection (ahead/behind), the pull+build sequence, sibling-conflict detection (`getSelfUpdateConflictError`), and a `restart()` seam (the detached spawn + `process.exit`). The restart seam is injectable so tests can assert it is called without actually exiting.
- Reduce the route to validate → call → respond, preserving the 409-on-sibling-conflict and `restarting: true` responses.

**Exit:** Update detection, conflict detection, and the build-then-restart sequence are unit-testable (restart faked). This is the highest-stakes path and was previously untestable. Tests green.

### Phase 5 — Unify the provider loaders

**Entry:** Phase 4 merged.

**Steps:**
- Extract one `registerPluginProvider(entry, deps)` dispatch covering every `provider.type` (`providerAdapter`, `auth`, `userIdentity`, `userDirectory`, `agentRegistry`, `integrationRegistry`, `pluginRegistry`, `branding`, `settings`, default) and the JSON-manifest-registry special case.
- Have both `loadPluginProviders` (install-time, with `pluginSettings`) and `loadRuntimePluginProviders` (startup, with `clearPluginProviders` + conflict logging) call the shared dispatch. Keep their differing pre/post steps.

**Exit:** One source of truth for provider-type dispatch; a divergence test asserts both entry points register the same types. Tests green.

## Test Strategy

- **Git/fs fakes (Phase 1)** unlock everything else; assert clone args, branch fallback, timeout, and path containment.
- **Install pipeline (Phase 2):** happy path, dependency recursion, skip-set handling, integration copy, permission auto-grant vs pending-consent, and rollback/cleanup of `.preview-*` temp dirs.
- **Config (Phase 3):** overrides merge with manifest defaults; changelog parse of the `%H|%h|%s|%an|%aI` format.
- **System update (Phase 4):** ahead/behind math, no-upstream branch, sibling-conflict 409, and that `restart()` is invoked exactly once after a successful build — with the real spawn/exit faked.
- **Loader unification (Phase 5):** a table-driven test feeding every `provider.type` through the shared dispatch.
- Keep all existing `__tests__` green at each phase to prove behavior preservation.

## Risks

- **`core-update` is destructive** (mutates the working tree, restarts the process). The restart seam must default to today's behavior and only be faked in tests; never run the real path in CI.
- **Recursive dependency install** can loop on cyclic `dependencies`; preserve the existing `seen` set (`plugin-source.ts:237`).
- **Registry-alias file** (`registry-installs.json`) is shared with the CLI and UI state; its format must not change during extraction.
- **Context-safety behavior** must be preserved exactly — the scan points in `plugin-manifest-loader.ts` and prompt scanning are load-bearing per ADR 0002.

## Acceptance Criteria

- Plugin install/uninstall, plugin config, and system update each have a service with the route as a thin caller.
- The previously untestable paths (install happy path, core-update build+restart) have unit tests with side effects faked.
- One provider-type dispatch is shared by both loaders, with a test guarding against re-divergence.
- No change to the plugin manifest schema, the install wire contract, or the SSE/CLI-visible state files.
