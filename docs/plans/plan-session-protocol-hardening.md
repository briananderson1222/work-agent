# Plan: Session Protocol Hardening

**Status:** Draft
**Date:** 2026-04-18
**Author:** Codex
**Depends on:** [docs/architecture.md](../architecture.md), [docs/strategy/constitution.md](../strategy/constitution.md), [docs/strategy/roadmap.md](../strategy/roadmap.md)

---

## Implementation Evidence

### 2026-05-03: Lane E command receipt seam

- Added canonical command receipt contract types and a receipt-bearing dispatch response while preserving the existing `/api/orchestration/commands` `data` payload for compatibility.
- Exposed persisted command receipts through read/list routes and SDK helpers so CLI, web, and future rich clients can audit command acceptance/failure without inferring from event history.
- Covered the seam with focused contract, event-store, orchestration-service, route, and SDK tests.

---

## Goal

Harden Stallion around one coherent session protocol so chat, connected runtimes, approvals, background processes, CLI clients, the web frontend, and future rich clients all share the same lifecycle model.

This phase is about protocol and lifecycle alignment, not a new terminal UI. The long-term TUI goal is acknowledged, but it is explicitly out of scope for this plan.

---

## Why This Now

Stallion is not starting from zero. The repo already has meaningful pieces of a session-oriented system:

- canonical runtime events in `packages/contracts/src/runtime-events.ts`
- orchestration commands in `packages/contracts/src/orchestration.ts`
- orchestration session routing and persistence in:
  - `src-server/services/orchestration-service.ts`
  - `src-server/services/orchestration-session-state.ts`
  - `src-server/services/event-store.ts`
- command/event transport in `src-server/routes/orchestration.ts`
- approval projection in `src-server/services/approval-inbox.ts`
- CLI consumption of both direct chat SSE and orchestration event streams in `packages/cli/src/commands/core.ts`

The problem is not the absence of a protocol. The problem is that Stallion currently has **multiple partially overlapping session surfaces**:

- direct managed-agent chat
- orchestration-backed connected-runtime chat
- approval flows projected into notifications
- terminal/process handling outside the same session contract
- CLI behavior split between standard chat and orchestration special cases

That split makes end-to-end verification harder, increases drift between providers, and raises the cost of adding interactive clients later.

---

## Non-Goals

### Out of scope for this plan

- Building a fullscreen TUI
- Alternate-screen / inline-screen UX work
- Replacing the web UI with an app-server client
- Introducing websocket transport as a requirement for Phase 1 of this protocol work
- Rewriting provider adapters from scratch

### In scope only as compatibility concerns

- preserving current REST and SSE behavior while the new protocol lands
- making future TUI work easy by cleaning the session boundary now

---

## Target End State

Stallion should expose one coherent session model with:

- session lifecycle:
  - start
  - resume
  - read
  - list loaded
  - fork or branch if supported
  - close or unsubscribe
- turn lifecycle:
  - start
  - stream
  - interrupt
  - complete
- approval lifecycle:
  - request opened
  - request resolved
  - durable thread linkage
- process lifecycle:
  - start background command/process
  - stream output
  - list active processes for a session
  - terminate or clean background work separately from turn interruption
- durable event semantics:
  - same canonical event families regardless of provider
  - replayable enough for resume, debugging, and client catch-up
- compatibility:
  - existing routes continue to work until clients migrate

---

## Design Principles

### 1. Session-first, not endpoint-first

Every runtime interaction should belong to a session and usually a turn. Avoid adding more one-off routes that bypass session state.

### 2. Canonical events first

Provider-specific adapters can stay heterogeneous internally, but anything emitted above the adapter layer should normalize into canonical session/turn/request/process events.

### 3. Compatibility through adapters and shims

Do not break current CLI/UI flows just to achieve purity. Add a protocol layer and migrate clients onto it incrementally.

### 4. CLI first, TUI later

The CLI is the first rich client for this work because it is already exposing the protocol weaknesses. Fixing that path gives the fastest end-to-end proof.

### 4a. Frontend is a first-class consumer

The web frontend should ultimately consume the same session protocol through the SDK. Full frontend migration is not part of the first tranche, but the protocol must be designed so the frontend can adopt it without another server rewrite.

### 5. Process lifecycle is distinct from turn lifecycle

Interrupting a turn must not implicitly destroy background work. Background process cleanup must be explicit and testable.

### 6. End-to-end proof beats contract-only confidence

This initiative should be verified primarily with live session tests against real running Stallion instances, with unit and route tests supporting them.

---

## Workstreams

### 1. Normalize the session contract

**Outcome:** Stallion has one documented protocol vocabulary for session, turn, request, and process state.

**Tasks**

- Audit and refine:
  - `packages/contracts/src/orchestration.ts`
  - `packages/contracts/src/runtime-events.ts`
  - `packages/contracts/src/provider.ts`
- Introduce explicit contract types for:
  - session read/list payloads
  - loaded-session status
  - process or terminal summaries tied to sessions
  - unsubscribe or close semantics
- Define which current event families are canonical and which are compatibility-only

**Primary files**

- `packages/contracts/src/orchestration.ts`
- `packages/contracts/src/runtime-events.ts`
- `packages/contracts/src/provider.ts`
- `docs/architecture.md`

**Done when**

- a single contract document can describe Stallion session lifecycle without special-casing managed chat vs orchestration chat

### 2. Harden the server-side session read model

**Outcome:** server state can answer “what sessions exist, which are loaded, what state are they in, and what happened?” without clients inferring it from mixed routes.

**Tasks**

- extend `EventStore` and session projections for:
  - loaded vs persisted distinction
  - explicit closed/unloaded state
  - process summaries where applicable
- add read/list endpoints for:
  - session list
  - loaded sessions
  - session read/detail
  - event history or event replay windows where needed
- keep session recovery deterministic on startup

**Primary files**

- `src-server/services/event-store.ts`
- `src-server/services/orchestration-service.ts`
- `src-server/services/orchestration-session-state.ts`
- `src-server/routes/orchestration.ts`

**Done when**

- the server can expose session state directly instead of forcing CLI/UI clients to stitch it together ad hoc

### 3. Bring process and terminal lifecycle into the same model

**Outcome:** backgrounded work becomes a first-class session concern.

**Tasks**

- identify all current long-lived process types:
  - terminal sessions
  - connected runtime child processes
  - ACP sessions
  - any background command execution tied to a chat session
- add explicit process lifecycle events and APIs:
  - list session processes
  - terminate one process
  - clean all background processes for a session
- separate turn interruption from process cleanup semantics

**Primary files**

- `src-server/services/terminal-service.ts`
- `src-server/services/terminal-ws-server.ts`
- `src-server/services/acp-manager.ts`
- `src-server/routes/orchestration.ts`
- `packages/contracts/src/runtime-events.ts`

**Done when**

- Stallion can answer “what is still running in this session?” and “stop the turn” no longer doubles as “kill everything”

### 4. Add a compatibility protocol layer over current routes

**Outcome:** Stallion can evolve toward a unified session protocol without breaking current consumers.

**Tasks**

- keep existing chat/orchestration endpoints functional
- add protocol-oriented routes that can coexist with:
  - `/api/agents/:slug/chat`
  - `/api/orchestration/commands`
  - `/api/orchestration/events`
- define translation boundaries so old routes are thin shims over the new session layer rather than separate codepaths

**Primary files**

- `src-server/routes/chat.ts`
- `src-server/routes/chat-alternate-provider.ts`
- `src-server/routes/orchestration.ts`
- `src-server/routes/events.ts`

**Done when**

- old and new session entrypoints produce the same core side effects and event model

### 5. Migrate the CLI to the unified session model

**Outcome:** `./stallion chat` becomes the reference client for the session protocol.

**Tasks**

- stop treating runtime-backed chat as a special case layered beside normal chat
- move `packages/cli/src/commands/core.ts` onto the unified session lifecycle
- make conversation/session management explicit:
  - start
  - resume
  - read
  - list
  - interrupt
- preserve existing non-interactive shell UX during the migration

**Primary files**

- `packages/cli/src/commands/core.ts`
- `packages/cli/src/cli.ts`

**Done when**

- CLI chat no longer depends on split direct-chat vs orchestration transport assumptions

### 6. Align approvals and notifications with session identity

**Outcome:** approvals are session-native, not a side projection clients must rediscover.

**Tasks**

- ensure approval requests always carry stable session/thread identity
- ensure notification actions route back through canonical session commands
- keep approval inbox behavior aligned with the new session state model

**Primary files**

- `src-server/services/approval-inbox.ts`
- `src-server/services/approval-guardian.ts`
- `src-server/routes/notifications.ts`

**Done when**

- approval flows remain actionable and deterministic after protocol migration

### 7. Prepare the web UI for eventual protocol adoption

**Outcome:** the web app can move later without forcing a rewrite now.

**Tasks**

- treat the frontend as a first-class target consumer of the protocol, not a best-effort follow-on
- identify UI surfaces currently depending on bespoke routes
- prefer introducing a thin SDK/client layer for session protocol access instead of binding views directly to route details
- leave full UI migration out of this phase, but remove obvious blockers

**Primary files**

- `packages/sdk/src/*`
- selected `src-ui/src/*` chat and monitoring surfaces

**Done when**

- the protocol is consumable by the frontend through the SDK without requiring another server refactor

---

## Recommended Execution Order

### Tranche A: contract and read model

1. Normalize contracts
2. Harden server-side session read model
3. Define explicit compatibility boundaries

### Tranche B: CLI-first migration

4. Move CLI chat and conversation flows onto the new session layer
5. Add end-to-end live CLI verification for:
   - managed chat
   - connected runtimes
   - approvals
   - resume

### Tranche C: process lifecycle

6. Fold terminal/background process lifecycle into sessions
7. Add cleanup semantics distinct from interruption

### Tranche D: secondary clients

8. Align approval inbox and notifications
9. Add SDK/client preparation for future UI adoption

This order keeps the protocol and proof shape stable before bringing more clients onto it.

---

## Verification Strategy

This initiative should optimize for live evidence, not just contract coverage.

### Automated verification

- focused contract tests for:
  - session commands
  - event projection
  - compatibility route shims
  - process cleanup semantics
- route tests for protocol endpoints
- CLI integration tests that prove session lifecycle behavior

### Live verification

Use temp-home instances via `./stallion start --instance=<name> --temp-home ...` and prove:

1. start a session
2. send a turn
3. resume or continue it
4. interrupt a running turn
5. verify approvals route back into the same session
6. verify any background process survives interruption unless explicitly cleaned
7. explicitly clean the background process and confirm final state

### Mandatory repo gates

- `npx biome check src-server/ src-ui/ packages/`
- `npx tsc --noEmit`
- `npm test`
- targeted live CLI smoke for changed session flows

---

## Risks

- **Scope creep:** session protocol work can easily slide into a full client rewrite. Do not let TUI ambition pull Phase 1 off course.
- **Compatibility drift:** old chat/orchestration paths may diverge unless they are intentionally reduced to shims.
- **Provider unevenness:** different runtime adapters may expose subtly different semantics around interruption, resume, and process lifecycle.
- **Persistence mismatch:** if session and event persistence evolve separately, resumed sessions will stay fragile.
- **False confidence from unit tests:** live temp-instance verification must remain part of the definition of done.

---

## Long-Term Note

If this plan is executed well, a future interactive `stallion chat` client or full TUI becomes much easier. But that future UI should be treated as a consumer of the session protocol, not as the driver of protocol design.
