# Phase 2 Registry And Install Security Audit Prep

**Status:** Audit/prep only. Do not treat this document as Phase 2 implementation authority until Phase 1 proof passes or the closeout leader records a narrow exception for already-landed behavior.

**Scope:** Lane 4 Phase 2 registry/security prep for the Phase 1/Phase 2 closeout plan. This maps the current registry CLI/UI/server surface, identifies the hosted-manifest requirement, and records install-security proof gaps to convert into implementation/test tickets after the Phase 1 gate.

## Current Registry Surface Map

| Surface | Current files | Current behavior | Phase 2 proof status |
| --- | --- | --- | --- |
| Registry provider | `src-server/providers/json-manifest-registry.ts`, `src-server/providers/registry.ts`, `examples/registry/manifest.json` | Loads local or remote JSON manifests, resolves relative plugin sources, lists available/installed plugins, and exposes the manifest through the configured plugin registry provider. | Browse foundation exists. Hosted manifest proof is still missing because the checked-in manifest is local under `examples/registry/manifest.json`. |
| Server registry routes | `src-server/routes/registry.ts`, `src-server/routes/plugin-install-shared.ts`, `src-server/routes/plugin-source.ts`, `src-server/routes/schema-definitions/system.ts` | `/api/registry/{agents,skills,integrations,plugins}` lists and installs registry entries. Plugin registry install resolves a source by registry id, uses the shared plugin install path, records registry-id aliases in `config/registry-installs.json`, and removes plugins through the shared lifecycle path. | One-click plugin install path exists, but install-security enforcement is not yet sufficient for Phase 2 completion. |
| Plugin install lifecycle | `src-server/routes/plugin-install-routes.ts`, `src-server/routes/plugin-install-shared.ts`, `src-server/routes/plugin-source.ts`, `src-server/services/plugin-manifest-loader.ts`, `src-server/services/plugin-permissions.ts` | Direct plugin installs and registry installs both converge on `installPluginFromSource()`. Prompt safety and permission processing exist. Registry aliasing is shared with CLI/UI installed-state behavior. | Shared lifecycle is the right Phase 2 seam. Security hardening should land here rather than only in UI or CLI callers. |
| CLI registry | `packages/cli/src/commands/install-registry.ts`, `packages/cli/src/__tests__/install-registry.test.ts` | `stallion registry <url>` stores a configured registry URL, browse shows installed status via `config/registry-installs.json`, and install resolves the plugin source from the configured manifest. | CLI parity foundation exists. CLI source normalization currently allows local absolute paths and `http://` sources, so it needs the same security policy as server/UI before Phase 2 completion. |
| Plugin dev registry | `packages/cli/src/dev/registry.ts`, `packages/cli/src/__tests__/dev-registry.test.ts` | Dev mode builds an in-memory registry from a plugin workspace for browser/dev-loop preview. | Useful for P2-G1, but not a hosted registry substitute. |
| SDK/UI query layer | `packages/sdk/src/query-domains/plugin-queries.ts`, `packages/sdk/src/query-domains/plugin-mutations.ts`, `src-ui/src/views/RegistryView.tsx`, `src-ui/src/__tests__/RegistryView.test.tsx` | UI registry tabs use SDK queries/mutations for agents, skills, integrations, and plugins. Plugin install calls `/api/registry/plugins/install`; uninstall calls `/api/registry/plugins/:id`. Installed-state queries invalidate after mutations. | UI one-click plugin install is represented and covered by mocked tests, but needs real server-backed fixture proof and security failure UI coverage. |
| Browser proof | `tests/registry.spec.ts`, `tests/registry-install.spec.ts`, `tests/system-registry.spec.ts`, `tests/e2e-manifest.mjs` | Product bucket includes registry browse, mocked install/remove, and system registry endpoint checks. | Current browser tests are route-mocked; Phase 2 still needs at least one temp-home registry install smoke against the real server path and shared fixture manifest. |

## Hosted Manifest Requirement

Phase 2 requires a registry manifest hosted at a reproducible URL that both CLI and UI/server can consume. The repo currently has a local fixture manifest at `examples/registry/manifest.json`; that is enough for local fixture tests but not enough to mark the hosted-manifest checkbox complete.

**2026-05-01 update:** `npm run proof:registry-manifest` now validates the checked-in fixture through the server `JsonManifestRegistryProvider` and CLI registry resolver. It also covers hosted-compatible relative URL resolution plus unavailable and malformed hosted-manifest failures. This is a local fixture proof only; Phase 2 still needs a stable hosted URL, or a dated roadmap re-scope that explicitly makes local-only registry proof acceptable.

Required future proof before Phase 2 completion:

1. Publish or package a stable manifest URL, preferably through the existing GitHub Pages/docs publishing path.
2. Add a server/provider test that fetches the hosted URL and validates schema, relative source resolution, and unavailable/malformed-host errors.
3. Add a CLI test or smoke command proving `stallion registry <hosted-url>` then `stallion registry install <id>` resolves the same source identity as the UI/server path.
4. Record the hosted URL and freshness/date in the Phase 2 closeout evidence. If the team chooses local-only proof, update the roadmap with dated re-scope rationale before marking Phase 2 complete.

## Install Security Gap Matrix

| Security expectation from closeout test spec | Current evidence | Gap / required next proof |
| --- | --- | --- |
| Disallowed source protocols fail closed | `normalizeRegistrySource()` and `resolveManifestSource()` allow `http://`, `https://`, `git@`, absolute local paths, and relative local paths. `fetchPluginSource()` treats only git-like HTTPS as cloneable and otherwise expects a local path. | Define an allowed-protocol policy for hosted registry entries. Add negative tests for `file://`, `ftp://`, `data:`, plain `http://` if not explicitly allowed, and non-git HTTPS archive/source cases. |
| Hosted manifest fetch failures are actionable | CLI/server provider throw fetch failures with status text. | Add focused tests covering unavailable hosted URL, non-JSON response, and malformed manifest schema for both CLI and server provider paths. |
| Manifest schema validation | `registryInstallSchema` validates only request ids; manifest JSON is cast to internal shapes. Plugin manifests use `readPluginManifestFile()`. | Add registry manifest schema validation before trusting `plugins[].source`, `id`, aliases, or version fields. Include duplicate IDs and missing source cases. |
| Path traversal in manifest `source` fields | Local relative sources are resolved against the manifest directory or URL base. There is no explicit containment check for `../` escaping the registry fixture/root. | Add containment checks for local fixture manifests and tests for `../outside-plugin`, symlink escapes if applicable, and absolute paths from registry manifests. |
| Local path installs stay inside allowed roots or require explicit local-install flow | Direct plugin install intentionally accepts local sources. Registry install also accepts local absolute/resolved sources via manifest entries. | Split policy: local direct installs can remain explicit; registry-hosted installs should not silently install arbitrary local paths. Add tests proving the distinction. |
| Duplicate plugin IDs / alias collisions cannot overwrite unrelated plugins | `rememberRegistryInstall()` records aliases, and `installPluginFromSource()` removes an existing plugin directory with the manifest plugin name before copy. There is no explicit guard that a registry id cannot remap over an unrelated installed plugin. | Add alias-collision tests where registry id A maps to plugin name B, then another registry entry tries to claim B or an existing alias. Fail closed unless the update target matches the existing registry identity. |
| Install-root containment after copy/extract | `cpSync(tempDir, pluginDir)` and clone/copy paths are based on derived `pluginName` and `pluginsDir`; plugin names are read from manifest. | Validate plugin names/path segments before joining with `pluginsDir`, then assert copied output remains under `pluginsDir`. Add tests for names containing `../`, path separators, and absolute names. |
| Uninstall/update targets the intended plugin | `uninstallInstalledPlugin()` resolves direct plugin name or registry alias before removal and forgets aliases for the removed plugin. | Add tests proving uninstall by registry id cannot delete a different plugin through stale or malicious alias data. Include malformed `registry-installs.json` recovery behavior. |
| Telemetry for lifecycle/security | Existing code emits `registryOps`, `pluginInstalls`, and `pluginUninstalls`. | The closeout telemetry matrix asks for `stallion.registry.lifecycle` and `stallion.plugin.install_security` with source kind/outcome/reason/check attributes. Add instruments/tests when implementation starts. |

## Recommended Future Test Targets

These are prep targets only; do not mark Phase 2 complete until they land and pass with Phase 1 gates satisfied.

- `src-server/providers/__tests__/json-manifest-registry-security.test.ts`
  - hosted fetch failure;
  - malformed manifest schema;
  - duplicate plugin IDs;
  - relative source escape from local manifest root;
  - unsafe protocols.
- `src-server/routes/__tests__/plugin-install-security.test.ts`
  - plugin name path traversal;
  - install-root containment;
  - registry alias collision;
  - uninstall-by-alias cannot remove unrelated plugin;
  - malformed plugin manifest fails closed.
- `packages/cli/src/__tests__/install-registry-security.test.ts`
  - CLI rejects the same unsafe registry sources as server;
  - CLI and server share installed-state alias semantics;
  - local direct install remains separate from registry install policy.
- `tests/registry-install-real.spec.ts` or an extension of `tests/registry-install.spec.ts`
  - temp-home real server smoke with a local fixture manifest;
  - install from registry detail panel;
  - installed marker reflects shared state;
  - duplicate install and actionable failure states are visible.

## Phase 2 Readiness Classification

- **Allowed before Phase 1 proof:** this audit, fixture design, test-name planning, and already-landed behavior characterization.
- **Needs leader exception before Phase 1 proof:** adding tests that only lock already-landed registry browse/install semantics without changing product behavior.
- **Blocked until Phase 1 proof:** changing install policy, adding hosted manifest publishing, implementing new registry install semantics, or updating roadmap Phase 2 status.

## Handoff Summary

The registry path is already partially unified: CLI, UI, and server all understand registry ids and installed aliases, and UI install routes through the server shared plugin lifecycle. The main Phase 2 risk is not missing browse/install plumbing; it is that registry-provided sources are trusted too broadly and are not yet covered by the negative security cases required by the closeout spec. Future implementation should harden `plugin-install-shared.ts`, `plugin-source.ts`, `json-manifest-registry.ts`, and CLI `install-registry.ts` together so CLI/UI/server agree on the same source policy and installed-state semantics.
