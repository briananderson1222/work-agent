# Opportunities — June 2026

Synthesis of a full-codebase audit/remediation sweep plus fresh competitive
research (Hermes Agent, Multica, Codex, t3code, Claude Code/Cowork, Cursor,
Devin Desktop, Cline, OpenHands Canvas, Goose, AnythingLLM, LibreChat,
Open WebUI, Dust, Lindy, Conductor/Nimbalyst). Sources are primary
(docs/changelogs/launch posts). `competitive-landscape.md` (2026-04-25) is
materially stale — Hermes 58K→191K stars, Windsurf is now Devin Desktop,
Crystal deprecated, Cline refounded on an SDK, Goose moved to the Linux
Foundation — and should get a refresh pass.

## The position nobody else holds

Every competitor picked a side. Anthropic literally split into two apps
(Code for developers, Cowork for everyone else). Cursor, Devin, Cline,
Multica, t3code, Conductor are dev-only. Dust and Lindy are non-dev and
cloud-only. AnythingLLM and Open WebUI have approachable UX but shallow
single-runtime engines. **Nobody offers one local-first workbench where a
developer's Claude Code/Codex sessions and a non-developer's scheduled
playbook agents live in the same projects, registry, and command center.**
That is Stallion's lane, and most of the substrate already exists.

Four ownable gaps, in priority order:

1. **One product, both audiences** — the bridge is packaging, not dumbing
   down (see "Recipes" below).
2. **Local-first scheduled/triggered automation** — every Routines-style
   feature on the market runs on vendor cloud with vendor models. "Your
   cron, your machine, your keys, any runtime" has no occupant. Boo is 80%
   of the way there.
3. **Runtime-neutral governance** — Devin ships ACP but favors Devin;
   OpenHands Canvas is beta-chaos. A *stable, genuinely neutral*
   orchestrator with per-project tool governance, learned approval
   policies, and event-store audit is unclaimed. The category's trust
   wounds (Windsurf's forced rebrand, Open WebUI's license change,
   Crystal/Bloop deaths, anonymous Multica) make stability marketable.
4. **The dev→non-dev packaging pipeline as a product** — Block proved it
   internally (4,000 of 10,000 employees using goose via recipes +
   auto-install + pre-bundled servers) but never productized it. Stallion's
   plugins + Registry + projects + white-label providers is exactly that
   productization: "Block's goose rollout, in a box."

## Cross-cutting onboarding patterns (2026 table stakes)

- **Zero-key first run is the bar.** Goose gives $10 free router credits or
  sign-in with an existing ChatGPT/Copilot subscription; Codex rides any
  ChatGPT account; AnythingLLM needs no account at all. "Paste an API key"
  is now a below-par first five minutes.
- **Templates, not blank canvases.** Goose recipes, Lindy's job templates,
  Dust's gallery-first builder, Cowork department templates. The winning
  frame is "pick a job to delegate," never "configure an agent."
- **An AI builds the agent for you.** Dust's Builder Sidekick and Cowork's
  guided plugin creation both have the AI interview the user and assemble
  the artifact.
- **The agent command center converged everywhere** (Claude `agents` view,
  Cursor Agents Window, Devin Command Center, Multica/Cline/Hermes kanbans)
  with **"blocked on you"** as a first-class state.
- **Scheduled + event-triggered runs are table stakes** — but vendor-cloud
  only, which is Stallion's flank.

## Ranked build list

### Tier 1 — the bridge (dev ↔ non-dev)

1. **Recipes: parameterized, shareable, runnable playbooks.** Evolve
   Playbooks into artifacts that carry inputs + agent + tools + optional
   schedule, installable from the Registry and runnable by a non-developer
   as a form ("Run: Morning briefing — [calendar] [topics]"). This is the
   packaging primitive proven at Block scale, and it reuses Playbooks,
   Registry, scheduler, and plugin manifests nearly unchanged.
2. **Builder Sidekick.** A built-in agent (stallion-control tools exist)
   that interviews the user and *writes* the agent spec / playbook /
   schedule for them. "Create with AI" next to every blank form. Nobody
   does this local-first.
3. **Command center rework of Monitoring.** Kanban of runs across ALL
   runtimes — running / **needs you** / done — backed by the orchestration
   event store as a read model. Elicitations, approvals, and failed
   schedules all land in "needs you." (The event store and approval
   registry already exist; this is mostly a read-model + view.)
4. **Template gallery as the Registry's front page.** Seed it with jobs to
   delegate (morning briefing, inbox triage, repo review, meeting prep) so
   the first Registry visit reads "what do you want done," not "browse
   plugins."
5. **Zero-key onboarding via subscription reuse.** First-run auth rides an
   existing Claude/ChatGPT/Copilot login through the connected-runtime
   adapters before any API key is requested. Stallion's connected agents
   make this uniquely cheap; pair with the existing Ollama detection.

### Tier 2 — differentiated automation

6. **Routines, local-first.** Extend Boo from cron-only to cron + webhook +
   event triggers, results landing in the command-center review queue.
   Pitch: "Claude Routines, but on your machine with your keys, any
   runtime."
7. **Learned approval policies (Smart Approvals).** When a user approves a
   tool call, offer a persistent prefix/policy rule; optional Guardian
   reviewer agent for risky diffs. Codex made this the default; Stallion
   can do it across runtimes and scope it per project.
8. **Self-improving playbooks.** After a complex run, propose a distilled
   playbook/recipe from the transcript (user-approved). Hermes's
   self-evolution loop is its 191K-star engine; Stallion's version feeds
   the Registry instead of a private skill pile.
9. **Multi-entry-point dispatch.** Let plugins register inbound channels
   (Slack/Telegram/email/webhook) that create runs — the inverse of the
   notification provider pattern that already exists. One technical
   operator, many chat-app consumers (the Hermes gateway model) with
   Stallion governance on top.
10. **`stallion import`.** Codex shipped "Migrate to Codex" (June 9);
    import is now a proven acquisition tactic. Slurp Claude Code / Codex /
    goose configs: MCP servers, AGENTS.md, skills. The export side already
    exists (`stallion export --format=agents-md|claude-desktop`).

### Tier 3 — depth and polish

11. **Continuous knowledge sync** — KnowledgeService watch-and-sync from
    local dirs/repos (Open WebUI's `oikb` direction), not one-shot ingest.
12. **Spaces: shared context across heterogeneous sessions** (Devin) —
    project-scoped context shared across managed + connected + ACP
    sessions; LanceDB + context registry are the substrate.
13. **Deferred MCP tools + runtime tool search** (LibreChat) — lazy-load
    integration schemas so big tool catalogs stay out of the prompt; maps
    to MCPManager + strands-tool-loader.
14. **Artifact-rich run results** — screenshots/logs/diffs attached to run
    outcomes (Cursor); the Playwright tooling exists in-repo.
15. **Usage attribution + spend alerts** — per-agent/skill/plugin/runtime
    cost breakdowns from OTel metrics already recorded; thresholds alert
    via the notification system. No multi-runtime tool offers unified spend
    visibility.

## Vocabulary & IA bridging (cheap, high-leverage)

The June sweep fixed the worst of it (Playbooks naming, goal-first
Connections copy, chat-first onboarding, single Registry surface, model
picker with Advanced disclosure). Remaining gaps:

- **Speak in jobs, not entities.** Sidebar nouns are still entity names
  (Agents, Playbooks, Registry). Consider task-first verbs in empty states
  and the command palette: "Delegate a job", "Teach Stallion a routine",
  "Get more tools." The entities stay; the verbs route to them.
- **One word for "a thing the AI does on a schedule."** Today it's
  job/schedule/run/playbook depending on surface. Recommend: you *run* a
  **playbook**; a playbook on a schedule is a **routine**; every execution
  is a **run**. Three words, used everywhere, including the API docs.
- **Progressive identity, not modes.** Don't add a "developer mode"
  toggle. Connected runtimes, raw model IDs, MCP plumbing already collapse
  behind Advanced disclosures — keep extending that pattern (Connections
  detail pages are next). A non-dev should never *see* the word "runtime";
  a developer should never need more than one extra click to reach it.
- **"Needs you" as the universal attention state** — one inbox for
  approvals, elicitations, failed routines, and review-queue items, with
  the sidebar Review item renamed accordingly once the command center
  lands.

## Hardening (carry-forward from the audit)

- **Tests:** the unit layer is now strong (1,800+); the remaining gap is
  mock-mirror route tests for chat/plugins (rework toward the
  fake-provider integration style the new chat-stream tests use), UI view
  render tests beyond utils, and a smoke-live bucket that exercises a real
  provider end-to-end nightly rather than once per release.
- **Security:** ADRs 0001–0003 document the local trust posture; the next
  real upgrades are (a) optional auth token for the HTTP/WS surface so
  "local-first" can safely become "LAN-first" (the multi-entry-point
  dispatch feature will force this anyway), (b) plugin signing or at least
  registry checksums for the marketplace era, (c) record the bootstrap
  attestation for Veritas (advisory warn today).
- **Reliability:** crash-looped plugin quarantine (health surface exists;
  auto-disable after N consecutive load failures is the next step), and
  backup/restore for `~/.stallion-ai` (one command, peace of mind, nobody
  in the category has it).

## What NOT to build

- Worktree-multiplexer mechanics (Conductor/Nimbalyst/Multica's core) —
  crowded, consolidating, dev-only; Stallion already has isolation via the
  worktree provisioning service.
- A hosted control plane — the trust positioning depends on not having one;
  offer optional sync later, local-first always.
- A second app for non-developers — the whole thesis is one product;
  Cowork's split is the cautionary tale, not the playbook.
