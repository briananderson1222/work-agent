# Plan: Decompose the StallionRuntime God Object

## Objective

Replace the wide, implicit dependency surface of `StallionRuntime` with a typed `RuntimeContext` of narrow dependencies, make services constructible (and testable) in isolation, and adopt a shared `ServiceLifecycle` (start/stop) contract. Consolidate the three parallel event mechanisms where it does not cost expressiveness.

## Problem Statement

`src-server/runtime/stallion-runtime.ts` is the central wiring object and it has accreted state and responsibility:

- ~612 lines, ~30+ private fields (`stallion-runtime.ts:93–181`) mixing caches (`activeAgents`, `agentTools`, `toolNameMapping`, `agentFixedTokens`), services, adapters, event emitters, and counters.
- Services are constructed through `createRuntimeServiceBundle` (`runtime-service-bootstrap.ts:92`), which receives a single context object with ~25 fields (`RuntimeServiceBootstrapContext`, lines 39–65) — shared mutable `Map`s, a `usageAggregatorRef: { get: () => this.usageAggregator }` lazy getter (`stallion-runtime.ts:222`), and a grab-bag of callbacks (`persistEvent`, `bootstrapVoiceAgent`, `resolveVectorDbProvider`).
- Route wiring (`configureRoutes`, `stallion-runtime.ts:395–453`) and `buildRuntimeContext` (`458–507`) each pass ~30 references through by hand. The same maps are threaded into `reloadAgents`, `initialize`, `createVoltAgentInstance`, and health checks.
- Lifecycle is inconsistent. Only `NotificationService` exposes `start()`/`stop()` (`notification-service.ts:47,59`). The terminal WS server has `start(port)`/`stop()` but is started as a side effect inside `createRuntimeServiceBundle` (`runtime-service-bootstrap.ts:192`, `terminalWsServer.start(context.port + 1)`), not by the runtime. Shutdown is a separate hand-rolled `shutdownRuntimeServices` call (`stallion-runtime.ts:596`) that knows each service individually.
- Three event systems coexist: the in-house `EventBus` (`services/event-bus.ts`, used for `data:changed` and plugin lifecycle), `SSEBroadcaster` (`services/sse-broadcaster.ts`, used by the scheduler), and a raw Node `EventEmitter` (`monitoringEvents`, `stallion-runtime.ts:129`) feeding `MonitoringEmitter`. A reader has to know which bus a given signal travels on.

The cost: services cannot be unit-tested without standing up most of the runtime; a new service means touching the bootstrap context type, the bundle factory, `configureRoutes`, `buildRuntimeContext`, and shutdown; and the shared mutable maps make ownership ambiguous.

## Scope

### In Scope

- A typed `RuntimeContext` interface expressing the narrow dependencies each service actually needs.
- Per-service constructor narrowing so each service takes only its real dependencies.
- A `ServiceLifecycle` interface (`start`/`stop`) and adoption by services that own resources.
- A registry/iteration model for lifecycle so `initialize`/`shutdown` stop enumerating services by hand.
- Event-system consolidation where the three buses overlap.

### Out Of Scope

- Behavioral changes to agents, tools, or routes.
- Replacing VoltAgent/Strands frameworks.
- Splitting the runtime into multiple processes.

## Current-State Map

| Concern | Location |
| --- | --- |
| God object + fields | `src-server/runtime/stallion-runtime.ts:93–181` |
| Service bundle factory | `src-server/runtime/runtime-service-bootstrap.ts:92–297` |
| Bootstrap context type (~25 fields) | `runtime-service-bootstrap.ts:39–65` |
| Lazy usage-aggregator getter | `stallion-runtime.ts:222` |
| Side-effect WS start | `runtime-service-bootstrap.ts:192` |
| Route wiring fan-out | `stallion-runtime.ts:395–453` |
| RuntimeContext builder | `stallion-runtime.ts:458–507`; type at `runtime/types.ts` |
| Hand-rolled shutdown | `stallion-runtime.ts:596`; `runtime/runtime-shutdown.ts` |
| EventBus | `src-server/services/event-bus.ts` |
| SSEBroadcaster | `src-server/services/sse-broadcaster.ts` (scheduler only) |
| Monitoring EventEmitter | `stallion-runtime.ts:129`; `monitoring/emitter.ts` |
| Only existing start/stop | `src-server/services/notification-service.ts:47,59` |

## Phases

Each phase is independently shippable and sized for one session. Run the standard gates (`npx biome check`, `npx tsc --noEmit`, `npm test`) at every exit.

### Phase 1 — Define ServiceLifecycle and a runtime service registry

**Entry:** current code; no lifecycle contract.

**Steps:**
- Add `ServiceLifecycle { start?(): void | Promise<void>; stop?(): void | Promise<void>; }` (in `runtime/types.ts` or a new `runtime/service-lifecycle.ts`).
- Have `createRuntimeServiceBundle` return services plus a lifecycle list (services implementing the interface) instead of starting the WS server as a side effect.
- Move `terminalWsServer.start(port+1)` out of the factory; the runtime starts it during `initialize` via the lifecycle list.
- Make `initialize`/`shutdown` iterate the lifecycle list rather than naming each service. Keep `runtime-shutdown.ts` working by delegating to the iteration.

**Exit:** WS server is no longer started inside the factory; `initialize`/`shutdown` drive lifecycle through one list; `NotificationService` and `TerminalWebSocketServer` both flow through it. Tests green.

### Phase 2 — Narrow the service bootstrap context into typed slices

**Entry:** Phase 1 merged.

**Steps:**
- Split `RuntimeServiceBootstrapContext` into per-domain slices (e.g. `AgentRuntimeCaches`, `McpRuntimeCaches`, `TerminalDeps`, `KnowledgeDeps`).
- Replace the `usageAggregatorRef` lazy getter with an explicit accessor type on the slice that needs it; document why late binding is required (usage aggregator is created in `initialize`, after services).
- For each service, tighten its constructor to the slice it actually uses. Start with leaf services that already take few args (`SkillService`, `LayoutService`, `ProjectService`, `FeedbackService`).

**Exit:** No single ~25-field context object; each service constructor names its real dependencies; the `any`-typed `logger`/map fields in the bootstrap context are typed. Tests green; add isolated construction tests for the two narrowed services.

### Phase 3 — Introduce a typed RuntimeContext as the route/runtime dependency surface

**Entry:** Phase 2 merged.

**Steps:**
- Promote the object built by `buildRuntimeContext` (`stallion-runtime.ts:458`) into the single typed surface the runtime hands to routes and lifecycle helpers.
- Collapse the parallel hand-passing in `configureRoutes` so route registration reads from `RuntimeContext` rather than ~30 positional/named args.
- Keep shared caches behind explicit accessor methods on the context (e.g. `getAgentTools(slug)`) rather than passing the raw `Map`s, so ownership is one-directional.

**Exit:** Adding a route group needs only a `RuntimeContext` field, not edits across bootstrap + configureRoutes + buildRuntimeContext. Tests green.

### Phase 4 — Consolidate the event systems

**Entry:** Phase 3 merged.

**Steps:**
- Inventory every emit/subscribe across `EventBus`, `SSEBroadcaster`, and `monitoringEvents` (grep for `.emit(`, `.subscribe(`, `.publish(`).
- Define the intended split: `EventBus` for server-internal state-change pub/sub; `SSEBroadcaster` for per-stream browser fan-out; monitoring as a typed channel. Where monitoring's raw `EventEmitter` duplicates `EventBus`, route it through `EventBus` with typed event names.
- Migrate one producer/consumer pair at a time; keep SSE wire compatibility (the browser contract must not change).

**Exit:** A documented rule for which bus carries which signal; the monitoring `EventEmitter` either justified as a distinct typed channel or folded into `EventBus`. SSE/scheduler behavior unchanged. Tests green.

## Test Strategy

- **Isolated construction:** each narrowed service gets a unit test constructing it with only its slice — the payoff that is impossible today.
- **Lifecycle:** a test that drives the lifecycle list through start→stop and asserts the WS server and notification service start/stop exactly once.
- **Route wiring smoke:** existing route tests under `src-server/routes/__tests__/` must stay green through Phases 1–3 unchanged (proves the refactor is behavior-preserving).
- **Event consolidation:** for each migrated pair, a test asserting the consumer still receives the event after the bus change; SSE contract tests unchanged.

## Risks

- **Shared mutable maps** are aliased widely; narrowing them risks accidental copies. Mitigate by introducing accessor methods before changing ownership.
- **Late-bound dependencies** (`usageAggregator`, `modelCatalog`, `voltAgent`, `framework` are set in `initialize`) mean some services legitimately need deferred access — preserve explicit late-binding rather than forcing eager construction.
- **Event migration** can silently drop a subscriber; migrate in small pairs with a test per pair.
- VoltAgent's `honoServer` owns the HTTP listener (`runtime-initialize.ts:286`); lifecycle changes must not fight its server creation.

## Acceptance Criteria

- A new service can be added by implementing `ServiceLifecycle`, declaring its dependency slice, and registering it in one place.
- At least the leaf services have isolated construction tests that do not stand up the runtime.
- `initialize`/`shutdown` no longer enumerate services individually.
- A written rule states which event bus carries which class of signal, and the monitoring channel either follows it or is documented as a deliberate exception.
