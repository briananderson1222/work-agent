# 0003 — Unrestricted filesystem browsing for the local file picker

**Status:** Accepted

## Context

The UI needs a directory picker — most visibly in `NewProjectModal` / `PathAutocomplete`, which let the user point a project at any working directory on their machine. That picker is backed by a single route, `src-server/routes/fs.ts`:

```
GET /api/fs/browse?path=<dir>
```

The handler (`createFsRoutes`) does the following:

- Reads `path` from the query, defaulting to `~`.
- Expands `~` to `homedir()`; otherwise calls `resolve(pathParam)` on the raw input.
- Runs `readdir(resolvedPath, { withFileTypes: true })` and returns the **subdirectory** names (files are filtered out), dotfolders sorted last.
- On any error returns `404 { error: 'Path not found or permission denied' }`.

There is **no root confinement**. `resolve()` accepts absolute paths and `..` segments, so `?path=/` enumerates the filesystem root, `?path=/etc` lists `/etc`, and so on — bounded only by the OS permissions of the server process. The route is mounted at `/api/fs` in `runtime-routes.ts` with no auth (see ADR 0001), so directory enumeration is available to anything that can reach the HTTP port. The response is limited to directory names (not file contents and not file names), which narrows what leaks but still exposes the directory structure of the whole machine.

The rationale is the local-first file picker: the picker has to be able to start from `~` or `/` and walk anywhere the user might keep a project, and the user already owns the machine (constitution belief 4). Under the ADR 0001 trust boundary, "browse my own filesystem" is not a privilege escalation.

## Decision

The file-browse route performs **unauthenticated directory enumeration of the whole filesystem**, with `~` expansion and no root confinement. This is accepted as the backing for the local-first directory picker, valid under the local trust boundary (ADR 0001).

## Consequences

- **Easier:** the picker is trivial — one route, no allowlist to maintain, can start anywhere the user wants. Returning directories-only keeps payloads small.
- **Accepted risk:** the route reveals the machine's directory layout to any local caller. Combined with the open trust boundary, a process on the host (or a LAN browser permitted by CORS) can map directory structure under the server's OS permissions. It does not return file contents or file names, so the leak is structure, not data.
- **Coupled to ADR 0001.** This is only acceptable while the trust boundary is the local machine. If 0001 is revisited (remote/multi-user), this route becomes a direct information-disclosure vector and must change in the same pass.

## Revisit when

- ADR 0001 is revisited for **remote, hosted, or multi-user** access — unrestricted browse must not be reachable by a remote or other-user principal.
- A **terminal or agent tool** surface lets browsing escalate into reads/writes outside an intended project scope, raising the impact of full-tree visibility.
- Compliance or data-handling requirements demand that the server cannot enumerate paths outside an approved set.

Cheap hardening options (largely independent, can be staged):

- **Confine to home by default:** reject resolved paths that fall outside `homedir()` unless an explicit opt-in/config widens it. Reuse the `assertPathInside` containment pattern already in `plugin-install-shared.ts`.
- **Allowlist roots:** restrict browsing to a configured set of root directories (home, known workspace roots).
- **Normalize and reject traversal:** resolve, then verify the result is within an allowed root before `readdir`, so `..` cannot climb out.
- **Gate behind auth** once an auth model exists, so browse is only available to the authenticated local user.
