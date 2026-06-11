# Architecture Decision Records

Lightweight records of architectural decisions — including decisions that were made implicitly and are documented here after the fact so they stop being implicit.

## Format

Each ADR is one file, numbered sequentially (`0001-`, `0002-`, …), with these sections:

- **Status** — Proposed, Accepted, Deprecated, or Superseded (with a link).
- **Context** — the situation and constraints, grounded in real file paths and behavior.
- **Decision** — what we do, stated in the present tense.
- **Consequences** — what gets easier, what gets harder, what we accept.
- **Revisit when** — concrete triggers that should reopen the decision. Required for decisions that encode assumptions about deployment model or trust.

Keep ADRs to roughly one page. Cite actual code (`src-server/...`, `src-ui/...`) rather than intended behavior. When a decision changes, write a new ADR that supersedes the old one instead of editing history.

## Index

- [0001 — Local trust boundary: no authentication on local servers](./0001-local-trust-boundary.md)
- [0002 — Unsandboxed plugin bundles and in-process server plugins](./0002-unsandboxed-plugin-bundles.md)
- [0003 — Unrestricted filesystem browsing for the local file picker](./0003-filesystem-scope.md)
