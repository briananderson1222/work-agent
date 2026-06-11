# Plan: Knowledge Graph + Activity Feed

## Objective

Turn Stallion's per-project knowledge store from an invisible RAG backend into
a visible, continuously-synced memory; layer entity/relationship extraction on
top of it; surface both through a graph UI and a unified activity feed; and
hand every agent — managed, voice, and connected — a small kit of user tools
(`remember this`, `search knowledge`, `what happened today`, `schedule this`)
that closes the loop.

**North star — the compounding loop.** Each piece feeds the next: agents and
users *remember* things into knowledge → extraction turns documents into a
*graph* of people/projects/decisions → the orchestration event store turns
agent work into a *feed* → all of it is *searchable by every agent* in its next
turn, which produces better output worth remembering. No single phase is the
product; the loop is. Every phase below must leave the loop intact and
strictly better.

## Competitive grounding: Amazon Quick desktop

Primary sources: [Quick knowledge graph user guide](https://docs.aws.amazon.com/quick/latest/userguide/knowledge-graph-desktop.html),
[AWS launch announcement](https://www.aboutamazon.com/news/aws/amazon-quick-desktop-ai-assistant)
(April 2026), [What is Quick on desktop](https://docs.aws.amazon.com/quick/latest/userguide/what-is-desktop.html).

What Quick ships:

- **Personal knowledge graph**, stored locally (`~/.quickwork/`), extracted
  automatically from Slack, email, and local folders (per-folder toggle,
  independent of keyword/semantic indexing). Ten entity categories: Person,
  Customer, Channel, Event, Creative Work, Project, Action, Product, Defined
  Term, Place. Each entity carries an edge count.
- **Graph UI** under Settings → My context: force-directed visualization
  (PageRank node sizing, category color legend), a "Browse all" sidebar
  listing entities by category with edge counts, entity search, display
  limits (cap nodes/edges rendered), and a configuration panel with stats
  (nodes/edges/entities/files) plus per-source auto-ingest toggles.
- **Implicit graph use in chat** — "prepare me for my meeting with X",
  "what's the latest on Project Meridian" — plus explicit add/explore via chat.
- **Activity feed**: a unified, prioritized stream from Slack/email/calendar
  with an AI summary and one-click suggested actions per item, driven by
  continuous background monitoring.

**Adopted** (proven, fits Stallion): per-source/per-folder ingest toggles
independent of indexing mode; entity categories with edge counts; "Browse all"
list as the primary browsing surface; graph stats panel; feed items =
summary + suggested actions; implicit graph use in chat via context injection.

**Rejected, with reasons:**

- *Force-directed physics visualization as the primary surface.* It demos
  well and informs poorly — Quick itself needs display limits and a list
  sidebar to make it usable. We build entity pages + connection lists first
  (Phase 3); a viz can come later as a plugin layout.
- *Cloud backup of the graph to a vendor account.* Quick backs the graph up
  to AWS "for cross-device continuity." Stallion's positioning
  (opportunities doc: "your cron, your machine, your keys") forbids a
  default cloud copy. Local-first, period.
- *Opaque managed extraction.* Quick's extraction model is a black box you
  can't choose. Stallion runs extraction through the user's own configured
  agents/models — **local-first, your-keys extraction is the
  differentiator**: same feature, but you pick the model, you can read the
  prompt, and nothing leaves your machine.
- *Monitoring everything by default.* Quick's always-on background indexer is
  its biggest trust ask. Stallion ingest stays opt-in per source.

## Current substrate (what already exists)

- `KnowledgeService` (`src-server/services/knowledge-service.ts`):
  per-project namespaces, document CRUD, vector search via
  `IVectorDbProvider`/`IEmbeddingProvider`, RAG + inject context for chat,
  one-shot `scanDirectories`. Storage is files + `metadata.json` under
  `~/.stallion-ai/projects/<slug>/knowledge/<ns>`. Note: the built-in
  "LanceDB" provider (`lancedb-provider.ts`, id `lancedb-file`) is in fact a
  JSON-file store doing in-memory cosine similarity over `vectors.json` —
  fine for similarity at current scale, not a database.
- Knowledge UI is fragmented: `KnowledgeConnectionView.tsx` covers vector-DB/
  embedding *plumbing*, while `ProjectKnowledgeSection.tsx` (buried in project
  settings) covers per-namespace upload, directory scan, doc browsing, and a
  rules editor — with document search exposed only for the rules namespace.
  There is no first-class "what does Stallion know" surface, no freshness
  signal, and no cross-namespace search box.
- SQLite orchestration `EventStore` (`src-server/services/event-store.ts`)
  already persists `CanonicalRuntimeEvent`s: `session.started/configured/
  state-changed/exited`, `turn.started/completed/aborted`,
  `tool.started/progress/completed`, `request.opened/resolved`,
  `runtime.error/warning`, `token-usage.updated`, plus command receipts. The
  activity feed's backbone exists; the feed is a read model + SSE over it.
- `stallion-control` (`src-server/tools/stallion-control-server.ts`): stdio
  MCP server with ~40 tools across agent/catalog/operations/platform
  registries, default-attached to managed agents.
- Connected runtimes (Claude/Codex) get **zero** tool injection by design
  (`docs/design/entity-hierarchy.md`: native runtime owns behavior). Built-in
  tools reach them only via a Stallion-exposed MCP server the user attaches.
- Adjacent plan: [Task Dispatch + Entity Relation Graph](./plan-task-dispatch-and-entity-graph.md)
  defines a *work-artifact* relation graph (task↔session↔file↔agent↔playbook)
  with a generic link-table shape. This plan's graph covers *world* entities
  (people, projects, decisions, terms); Phase 2 reuses that link-table shape
  so the two graphs can be joined later, not merged now.
- Strategy hooks: `docs/strategy/opportunities-2026-06.md` Tier 1 #3
  (command center as event-store read model), Tier 3 #11 (continuous
  knowledge sync), and "needs you" as the universal attention state.

---

## Phase 1 — Knowledge lifecycle + visibility

Make the existing system comprehensible **before** building the graph. One
user-facing Knowledge surface where you can see, browse, and manage what
Stallion knows; watched sources that stay fresh instead of one-shot scans.

**Scope**

- New `KnowledgeView` (project-scoped route, sidebar entry under the
  project): namespace list with doc counts and behavior badges
  (rag/inject), document browser per namespace (name, source, size,
  ingested-at, freshness), document preview + delete + re-index, and a
  global "Search what Stallion knows" box backed by the existing
  `searchDocuments`. Promote and reuse the `ProjectKnowledgeSection`
  components (doc groups, scan modal, viewer modal, namespace config) rather
  than rebuilding them — the work is consolidation into one routable surface,
  not new widgets. The existing `KnowledgeConnectionView` stays as the
  plumbing page and links here.
- **Watched sources**: extend namespace config with
  `watch?: { paths: string[]; intervalMs?: number; extensions?: string[] }`.
  A `KnowledgeSyncService` (chokidar or `fs.watch` + debounce, re-scan on
  startup) re-ingests changed files via the existing `uploadDocument(...,
  'sync')` path and removes docs whose source files vanished. Per-source
  toggle in the UI (Quick's per-folder pattern).
- **Freshness**: stamp `lastSyncedAt` per namespace, surface "synced 3m ago /
  stale" in the UI; manual "Sync now" button.
- API: `GET/POST` namespace watch config, `GET /knowledge/:project/status`,
  SSE or polling for sync progress. SDK hooks (`useKnowledgeDocumentsQuery`
  etc. — follow the `useQuery` rule from CLAUDE.md).
- While in the area: move `knowledge-storage.ts` metadata writes fully onto
  `JsonFileStore` (closes a deferral noted in `docs/plans/README.md`).

**Entry criteria**: none — substrate exists.

**Exit criteria**

- A user can open Knowledge for a project, browse every namespace and
  document, preview content, delete a doc (vector rows removed too), and run
  a search that shows scored hits.
- Adding a watched directory ingests it and a subsequent file edit is
  re-indexed within the sync interval without user action.
- OTel: `stallion.knowledge.sync.runs` counter (attrs: `outcome`, `trigger`),
  `stallion.knowledge.sync.duration_ms` histogram; existing `knowledgeOps`
  keeps counting.

**Test strategy**: unit tests for `KnowledgeSyncService` (add/change/delete
propagation, debounce, startup reconciliation) with temp dirs and a fake
vector DB (existing pattern in `knowledge` tests); route tests for the new
endpoints; one Playwright spec (`tests/knowledge-view.spec.ts`, routed API)
for browse/search/delete — register it in `tests/e2e-manifest.mjs`.

---

## Phase 2 — Entity + relationship extraction

A graph layer over the existing ingest pipeline. Documents in, entities and
edges out — extracted by the user's own agents.

**Schema** (contracts in `packages/contracts/src/knowledge-graph.ts`):

```ts
Entity   { id, projectSlug, category, name, aliases[], summary?,
           attrs: Record<string,string>, createdAt, updatedAt }
Edge     { id, projectSlug, sourceEntityId, targetEntityId, relation,
           confidence, provenance: { docId?, namespace?, extractor },
           createdAt }
Mention  { entityId, docId, namespace, chunkRef?, createdAt }
```

Categories start small — `person`, `organization`, `project`, `event`,
`document`, `term`, `place` (Quick's ten minus the ones Stallion can't ground
yet); category set is a string union we can extend.

**Storage choice: SQLite, new `knowledge-graph.db` per data dir, keyed by
`projectSlug`.** Justification:

- Graph reads are relational — entity by name/alias, edges for an entity,
  1–2-hop traversals, counts per category. SQLite indexes and joins do this
  natively; `node:sqlite` is already proven in-tree by `EventStore`, so no
  new dependency and an existing code pattern to copy (including its OTel
  persist metrics).
- **LanceDB rejected as the system of record**: it is a vector store —
  excellent for similarity, poor for joins/edge traversal/updates-in-place —
  and the built-in provider is actually a whole-file JSON scan
  (`lancedb-provider.ts`), which makes it doubly unsuitable for graph writes.
  It still participates: entity names+summaries get embedded into a
  `graph-entities` vector namespace so "search knowledge" can fuzzy-resolve
  entities, and extraction uses it for alias/duplicate detection.
- **json-store rejected**: thousands of edges with concurrent writes from
  sync jobs is exactly where whole-file JSON rewrite breaks; the plans README
  already flags hand-rolled fs persistence as debt, not a pattern to extend.

### Owner direction (2026-06): a branded built-in engine + connector seam

Decisions taken with the owner after this plan was first drafted:

- **Brand the built-in engine.** The current "LanceDB" provider is not LanceDB
  (it is a JSON cosine scan), so we carry a vendor's name without its engine.
  The built-in becomes Stallion's own knowledge engine — working name
  **Stable** ("Knowledge — powered by Stable") — implemented as the SQLite
  graph + FTS5 keyword index + embeddings via the configured embedding
  provider. Zero-config default; honest about what it is.
- **Two seams, not one.** Knowledge *sources* (where content comes from) are
  an additive `IKnowledgeSourceProvider` connector type in the existing
  provider registry — plugins contribute Notion/Drive/Confluence/GitHub/
  Slack/Obsidian/etc., each with per-source sync toggles and provenance.
  **Multiple connectors simultaneously is a first-class requirement**; the
  per-project namespace model already supports it, and the graph's job is to
  unify entities across sources.
- **One brain, swappable, not multiplexed.** The *backend* stays singular per
  project: the built-in engine is the default; `IVectorDbProvider` remains so
  vectors can point at an external store for scale. No federated search
  across multiple backends — many sources, one canonical store keeps
  retrieval debuggable.

**Extraction via existing agents**: a `KnowledgeExtractionService` runs an
extraction pass per newly-ingested/changed document (hooked off Phase 1 sync
events) by invoking a configured managed agent with a structured-output
prompt ("extract entities and relations as JSON"). The model is whatever the
user configured — Bedrock, local, anything. Per-namespace toggle
(`extractEntities: boolean`, default off) mirrors Quick's
independent-of-indexing toggle. Dedup by normalized name + alias match +
embedding similarity above threshold; merges keep provenance.

**Per-project scoping**: every row carries `projectSlug`; all queries filter
by it. No cross-project reads in this phase.

**Entry criteria**: Phase 1 sync events exist (extraction subscribes to
ingest/update/delete).

**Exit criteria**

- Ingesting a doc with `extractEntities` on produces entities, edges, and
  mentions queryable via `GET /api/projects/:slug/graph/entities` (+ filters)
  and `GET .../graph/entities/:id` (entity + edges + mentions).
- Deleting a doc removes its mentions; entities with zero mentions are
  garbage-collected (or flagged orphaned).
- Re-extracting the same doc is idempotent (no duplicate entities/edges).
- OTel: `stallion.graph.extraction.runs` (attrs: `outcome`),
  `stallion.graph.entities.upserted`, `stallion.graph.edges.upserted`
  counters; `stallion.graph.extraction.duration_ms` histogram.

**Test strategy**: unit tests for the SQLite store (CRUD, scoping, dedup,
mention GC) following `event-store` test patterns; extraction service tests
with a fake agent runner returning canned JSON (no model calls in CI); route
tests for the graph endpoints. No UI yet, so no Playwright in this phase.

---

## Phase 3 — Graph UI: entity pages + connections browsing

Steal Quick's proven patterns (browse-by-category, edge counts, entity
detail, stats); skip the physics-sim toy.

**Scope**

- Knowledge view (Phase 1) gains a **Graph tab**: category list with entity
  counts → entity list per category (name, edge count, last-mentioned) →
  **entity page**: summary, attributes, connections grouped by relation
  ("works on", "mentioned with", …), and source mentions linking back to the
  documents in the Phase 1 browser. Entity search reuses the
  `graph-entities` vector namespace plus name LIKE.
- Stats strip (Quick's config-panel stats): entities / edges / docs
  processed / last extraction.
- Manage: rename entity, merge two entities, delete entity, edit category —
  all through mutations + `queryClient.invalidateQueries()`.
- No canvas/force-directed renderer. If a visualization is ever wanted, it
  arrives as a plugin layout over the same API — out of scope here.

**Entry criteria**: Phase 2 endpoints live with seedable test data.

**Exit criteria**

- From a project, a user can browse categories → entities → an entity page,
  follow a connection to another entity, and jump from a mention to the
  source document.
- Merge/rename/delete round-trip through the API and survive reload.
- OTel: `stallion.graph.ui.query.total` is unnecessary client-side; instead
  count server-side `stallion.graph.query.total` (attrs: `query_type`,
  `result_bucket` — same shape the task-graph plan proposed, shared
  instrument).

**Test strategy**: SDK hook contract tests; UI render tests for the entity
page with mocked queries; Playwright spec (`tests/knowledge-graph.spec.ts`,
seeded via routed API) covering browse → entity page → merge; add to the
manifest. Full `verify:e2e:full` since this is UI work.

---

## Phase 4 — Activity feed

A read model + SSE over the **existing** SQLite event store, answering "what
have my agents been doing, and what needs me?" This is the substrate for the
opportunities doc's Tier 1 command center: the command center is the
*kanban/queue* view of runs; the feed is the *chronological* view. Both read
the same store; this phase ships the feed and the shared read-model service
so the command center becomes "mostly a view" exactly as the opportunities
doc predicts.

**Event types: exist vs needed**

- Already persisted (no schema work): `session.*`, `turn.started/completed/
  aborted`, `tool.started/completed`, `request.opened/resolved` (approvals/
  elicitations — the "needs you" signal), `runtime.error/warning`,
  `token-usage.updated`, command receipts.
- Needed additions (new `CanonicalRuntimeEvent` methods or a parallel
  app-event append): `knowledge.ingested`, `knowledge.synced`,
  `graph.extracted` (Phases 1–2 emit these), `schedule.job-started/
  completed/failed` (Boo currently streams output via `SSEBroadcaster` but
  does not land lifecycle events in the store), and
  `notification.delivered` (bridge from the EventBus). Each addition is a
  thin append at the existing call sites.
- Deliberately excluded from the feed: `content.*-delta` and
  `tool.progress` (noise; the feed aggregates per turn/tool, deltas stay in
  the chat transcript).

**Scope**

- `ActivityFeedService`: builds feed items from persisted events —
  aggregation (one item per turn/tool-call/approval, not per delta), severity
  ("needs you" for unresolved `request.opened`, error for `runtime.error` /
  failed jobs), project scoping via session→project resolution, cursor
  pagination. New SQL is read-only against the event store plus the small
  new event appends above.
- `GET /api/activity?project=&cursor=&filter=` + `GET /api/activity/stream`
  (SSE, reuse `sse-broadcaster.ts`).
- UI: Activity surface (project-scoped tab and/or sidebar entry) — reverse-
  chronological items with icon, one-line summary, relative time, and
  contextual action (open session, open approval, open knowledge doc).
  "Needs you" filter pinned first, consistent with the opportunities doc's
  universal attention state.
- Feed item summaries are template-generated from event payloads (cheap,
  deterministic). Quick-style *AI* summaries are an optional later pass —
  rejected for v1 because a feed that costs tokens to render violates
  local-first frugality.

**Entry criteria**: none hard; Phases 1–2 events enrich it but the feed is
useful with session/turn/tool/approval events alone. (Can be built in
parallel with Phases 2–3.)

**Exit criteria**

- Running any agent session produces feed items in near-real-time over SSE;
  an unresolved approval shows as "needs you" and clears when resolved.
- Scheduler job lifecycle appears in the feed.
- Pagination returns stable cursors across restarts (SQLite-backed).
- OTel: `stallion.activity.feed.query.total` (attrs: `filter`),
  `stallion.activity.feed.items.emitted` counter,
  `stallion.activity.stream.connections` up-down counter.

**Test strategy**: unit tests for the read model against a temp SQLite store
seeded with canonical events (aggregation, needs-you derivation, cursors);
route tests including SSE handshake; Playwright spec
(`tests/activity-feed.spec.ts`) with routed API + injected SSE events;
manifest entry.

---

## Phase 5 — Built-in user-tools kit

Close the loop: every agent can write to and read from memory, time, and
schedule.

**Tools** (new `src-server/tools/stallion-control-knowledge-tools.ts`
register module, same shape as the four existing registries):

- `remember_this { content, title?, namespace?, project }` →
  `uploadDocument(..., source: 'sync', namespace: 'memories')` — instantly
  searchable, and Phase 2 extraction picks it up into the graph.
- `search_knowledge { query, project, topK? }` → `searchDocuments` + a graph
  entity lookup; returns doc hits and matching entities with their top
  connections.
- `what_happened_today { project?, filter? }` → Phase 4
  `ActivityFeedService` query, rendered as a compact digest.
- `schedule_this { prompt, cron|at, agentId?, project }` → SchedulerService
  job creation (Boo), returning the job id and next-run time.

**Registration paths, respecting the ownership boundary:**

- **Managed agents** (Bedrock/Strands/VoltAgent) and **voice agents**: tools
  register directly via the new module in `stallion-control`, which is
  already default-attached to managed agents; the voice path already
  translates agent MCP tools to S2S tool definitions, so no extra work
  beyond the register call.
- **Connected runtimes (Claude/Codex)**: **no injection — exposure only.**
  Stallion continues to inject zero tools into native runtimes
  (entity-hierarchy contract). Instead, `stallion-control` is documented and
  surfaced as an *attachable* MCP server: a copy-paste snippet (and where
  adapters allow, a one-click "attach stallion-control to this runtime"
  helper that writes the user's own `mcpServers` config) on the connected
  agent's Runtime tab. The user opts in; the native runtime stays the owner
  of behavior. The same stdio server serves both paths, so tool behavior is
  identical everywhere.

**Entry criteria**: Phases 1, 2 (for entity results in search), and 4 (for
`what_happened_today`); `schedule_this` only needs existing Boo.

**Exit criteria**

- A managed agent can, in one conversation: remember a fact, retrieve it via
  `search_knowledge`, summarize the day via `what_happened_today`, and
  create a schedule — all verified in a scripted session.
- A connected Claude/Codex runtime with `stallion-control` attached by the
  user gets the same four tools; with nothing attached, it gets nothing
  (boundary regression test).
- `remember_this` content shows up in the Phase 1 Knowledge UI and (after
  extraction) the Phase 3 graph — loop demonstrably closed.
- OTel: `stallion.tools.user_kit.calls` counter (attrs: `tool`, `outcome`,
  `runtime_kind`).

**Test strategy**: unit tests per tool handler with faked services
(pattern: `stallion-control-*-tools.test.ts`); an integration test that runs
the stdio server and exercises tool listing + one call; explicit test that
connected-runtime session construction includes no injected tools.

---

## Rollout order & dependencies

1 → 2 → 3 form the knowledge track; 4 is parallel after 1 starts (only its
knowledge/schedule event appends depend on 1); 5 lands last. Each phase is a
single session, gated by the standard contract (`npx biome check`,
`npx tsc --noEmit`, `npm test`, `npm run verify:e2e:full` for UI phases) plus
`veritas shadow run`.

## Risks

- **Extraction quality/cost**: user-model extraction varies; mitigate with
  per-namespace opt-in, confidence on edges, and idempotent re-extraction.
- **Graph bloat / wrong links erode trust** (same risk the task-graph plan
  flags): mention-GC, merge tooling in Phase 3, provenance on every edge.
- **Feed noise**: aggregation rules are the product; start conservative
  (turn/tool/approval granularity), tune with the "needs you" filter as the
  default lens.
- **Watcher resource use**: debounce + interval floor; sync is per-project
  opt-in, never a Quick-style monitor-everything daemon.
