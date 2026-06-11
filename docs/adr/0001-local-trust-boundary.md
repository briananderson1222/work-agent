# 0001 — Local trust boundary: no authentication on local servers

**Status:** Accepted

## Context

Stallion is local-first (constitution belief 4: "All runtime data lives in `~/.stallion-ai/`. No cloud account required."). The runtime starts three listeners and none of them authenticate callers:

- **HTTP API.** `src-server/runtime/runtime-initialize.ts` starts the VoltAgent Hono server with `honoServer({ port, configureApp })`. The only middleware wired up in `src-server/runtime/runtime-http.ts` is a request logger, a CORS policy, and a cache-invalidation hook. There is no auth middleware. `app.onError` maps `isAuthError(err)` to a 401, but nothing in the core throws auth errors — that path exists for plugin auth providers, not for gating core routes.
- **Terminal WebSocket.** `src-server/services/terminal-ws-server.ts` creates `new WebSocketServer({ port })` (the HTTP port + 1) and accepts every `connection`. Any client that connects can send `open`/`data`/`resize`/`close` messages, which spawn and drive PTY processes via `TerminalService`. There is no token check on connect or per-message.
- **Voice WebSocket.** `attachVoiceWebSocket(port + 2, …)` in the same initializer is equally open.

The effective access control is **network reachability**, shaped by CORS in `resolveRuntimeCorsOrigin` (`runtime-http.ts`):

- `localhost` / `127.0.0.1` origins and the Tauri desktop origins are always allowed.
- Private LAN ranges (`192.168.*`, `10.*`, `172.16–31.*`) are allowed by default.
- Everything else must be listed in `ALLOWED_ORIGINS`.

CORS only constrains browser fetches that honor it. It does not stop a non-browser client (curl, a script, another local process) from calling the API or opening the terminal socket. The terminal and voice WebSocket servers have no origin check at all.

This matches the deployment assumption: Stallion runs on the user's own machine, the user owns the data, and the trust boundary is the machine itself.

## Decision

The trust boundary for the core runtime is the **local machine / loopback**. We do not authenticate or authorize HTTP, terminal-WS, or voice-WS callers in core. Anything that can reach the listening ports is treated as the user. Authentication, if needed, is a plugin concern (the `IAuthProvider` provider type and the `isAuthError` 401 path exist for that), not a core default.

## Consequences

- **Easier:** zero-config first run, no token plumbing, no login wall between the UI and the agent. The CLI, REST API, and UI are peers (constitution belief 5) with no auth divergence.
- **Accepted risk:** any process or device that can reach the ports can drive agents, read/write through agent tools, and open interactive terminals with the user's privileges. On a shared or LAN-exposed host the private-range CORS allowance widens the browser-reachable surface beyond loopback.
- **Not addressed here:** binding host. The server binds via VoltAgent's `honoServer`; this ADR does not assert loopback-only binding. If the process is reachable on a routable interface, the "local machine" assumption no longer holds and the controls above do not compensate.

## Revisit when

- Stallion is offered in a **hosted / multi-tenant** mode, or any mode where the server runs on a host the user does not solely control.
- **Multi-user** access to one instance is supported (shared team server, container with exposed ports).
- The server is intentionally **bound to a non-loopback interface** or put behind a reverse proxy for remote access.
- A **terminal or voice** session needs to be attributable to a specific principal (audit, per-user policy).

At any of those triggers, at minimum: confirm loopback-only binding by default, add an auth gate (token or `IAuthProvider`) in front of the HTTP app and both WebSocket servers, and stop trusting private-range origins implicitly.
