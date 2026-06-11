# 0002 — Unsandboxed plugin bundles and in-process server plugins

**Status:** Accepted

## Context

Plugins are the product (constitution belief 1). A plugin can contribute UI layouts, server providers, agents, integrations, and more. Today plugin code runs with full trust on both ends:

- **UI bundles run in the app's window.** `src-ui/src/core/PluginRegistry.ts` fetches `/api/plugins`, then for each plugin injects `bundle.css` and an IIFE `bundle.js` via a `<script>` tag appended to `document.head` (`loadScript`). The bundle registers exports on `window.__stallion_ai_plugins` and is handed React and shared modules through a `window.require` shim. A loaded plugin shares the same DOM, same globals, same `fetch`, and same origin as the rest of Stallion — there is no iframe, worker, or CSP boundary.
- **Server modules are imported in-process.** `src-server/routes/plugin-loader.ts` (`loadPluginProviders`) and `src-server/runtime/runtime-plugin-loader.ts` (`loadRuntimePluginProviders`) resolve a module path inside the plugin directory and `await import('file://…')` it, then call the default export as a factory and register the result. Provider code runs in the main server process with full Node privileges.

The existing safety measures are install-time and structural, not runtime isolation:

- **Context-safety scanning.** `src-server/services/plugin-manifest-loader.ts` runs every `plugin.json` through `assertSafeContextText(raw, { profile: 'hidden-only' })` before parse, and prompt directories go through `scanPromptDirDetailed` (see `plugin-install-shared.ts`). This blocks prompt-injection patterns in manifests/prompts; it does not sandbox executable bundle or provider code.
- **Permission tiers.** `src-server/services/plugin-permissions.ts` classifies declared permissions into `passive` (auto-grant: `navigation.dock`, `storage.read`), `active` (prompt: `network.fetch`, `storage.write`, `agents.invoke`, `tools.invoke`), and `trusted` (prompt + warning: `providers.register`, `system.config`). Grants persist in `plugin-grants.json`. This is a consent/disclosure record — it does not technically constrain what loaded code can do, since the code runs unsandboxed.
- **Install containment.** `plugin-install-shared.ts` validates plugin name segments (`assertPluginNameSegment`), keeps install targets inside the plugins root (`assertPathInside`), and restricts remote sources to git-over-HTTPS or contained local paths (`assertSupportedPluginSource` in `plugin-source.ts`). This governs where code lands, not what it can do once loaded.

The trade-off was made deliberately: plugins get the same primitives as core (constitution non-negotiable 2), which requires real DOM and process access. Sandboxing would break the "plugin can do anything core can do" contract.

## Decision

Plugin code is **trusted and unsandboxed**. UI bundles execute in the app window with full DOM/app access; server provider modules execute in-process with full Node access. Safety is provided by (a) install-time context scanning of declarative assets, (b) a permission-tier consent model, and (c) source/path containment at install — not by runtime isolation. Installing a plugin is treated as a trust decision equivalent to running its code.

## Consequences

- **Easier:** plugins integrate deeply — custom layouts, providers, adapters, branding — with no IPC boundary, no message-passing serialization, and the same API surface as core. This is what makes Stallion a platform rather than a chat wrapper.
- **Accepted risk:** a malicious or compromised plugin can do anything the user can — exfiltrate via `fetch`, read/write `~/.stallion-ai`, register providers, drive agents. The permission prompts inform but do not contain. There is no defense against a plugin that lies about its declared permissions.
- **Provenance matters more than runtime checks.** Because there is no sandbox, the meaningful controls are source trust (who published the bundle) and the install-time scans. The git-HTTPS source restriction and context-safety scan are the load-bearing defenses.

## Revisit when

- Stallion ships a **registry of third-party plugins** or a **marketplace** where users install code they did not author and cannot easily audit. At that point install-time consent is no longer a sufficient trust signal.
- A **hosted/multi-tenant** deployment loads plugins that must not see each other's data or the host's secrets.
- There is demand to run **untrusted or community** plugins alongside trusted ones in the same instance.

At those triggers, consider: iframe/worker isolation with a `postMessage` SDK bridge for UI bundles, a CSP that disallows arbitrary inline script, out-of-process or VM-isolated execution for server providers, signature/provenance verification on bundles, and turning permission tiers into enforced capabilities rather than disclosures.
