# Plan: MCP UI Layout Standardization

## Objective

Make MCP Apps a first-class UI render target inside Stallion layouts without
replacing the existing plugin, provider, agent, knowledge, and integration
systems.

The agreed direction is to treat MCP Apps as an extension of MCP
tools/resources, discovered through the existing MCP integration layer, and to
let layouts compose native, built-in, and MCP-backed UI components side by
side.

## Goals

- Support MCP App UIs in chat tool results and standalone project layouts.
- Reuse the existing MCP integration layer as the source of truth for MCP
  servers, tools, resources, and UI-capable tool metadata.
- Avoid a new top-level `mcpApps` manifest declaration unless later evidence
  proves a separate packaging concept is needed.
- Preserve native Stallion plugin layouts and allow mixed tabs that combine
  native React components, built-in Stallion components, and MCP App-backed
  components.
- Add a structured layout component reference that can express renderer kind,
  MCP tool identity, display mode, fallback behavior, initial arguments, and
  approval policy.
- Keep existing `component: string` layout tabs working for backward
  compatibility.
- Provide CLI support that feels parallel to current plugin layout workflows:
  create, validate, dev-preview, install, inspect, and render.

## Non-goals

- Do not replace the plugin system with MCP Apps.
- Do not move plugin settings, provider registration, knowledge namespaces,
  project layout registration, or agent packaging into MCP App declarations.
- Do not require every layout to become MCP-backed.
- Do not expose broad `stallion-control` write access to external clients by
  default.

## Background

MCP Apps are an MCP extension where a tool can point at a UI resource, typically
with metadata like `_meta.ui.resourceUri`. A compatible host renders the UI in a
sandboxed iframe and exposes a host bridge for tool calls, resource access,
display-mode requests, context updates, and related UI interactions.

This matches the UI layer question well, but it does not by itself replace
Stallion's product-level extension system. Stallion plugins currently package
layouts, agents, MCP tools, providers, settings, dependencies, and knowledge
namespaces. Layout definitions currently model tabs and actions, and plugin
components receive host SDK context and hooks.

## Current Stallion Surfaces

Current plugin docs define plugins as product extensions that can contribute
layout UIs, agents, MCP tools, provider implementations, and knowledge
namespaces. The manifest already supports entrypoints, server modules,
capabilities, permissions, agents, layouts, providers, required MCP tools,
dependencies, knowledge, and settings.

The current layout contract has tabs with a string `component` field. That
string points to the component key exported by the plugin entrypoint. The
contract also already includes layout actions, available agents, default agent,
required providers, and plugin ownership.

The SDK provider layer injects host contexts into plugins, including agents,
layouts, conversations, active chats, models, config, navigation, toast, stats,
auth, keyboard shortcuts, workflows, and custom hooks.

`stallion-control` is already the built-in platform-management MCP server. It
exposes tools for agents, integrations, providers, plugins, scheduler jobs,
system status, projects, layouts, messages, config, usage, and UI navigation.

## Agreed Direction

### 1. MCP Apps should be discovered through integrations

Do not introduce a required top-level declaration like this as the primary
source of truth:

```json
{
  "mcpApps": [
    {
      "id": "review-queue",
      "server": "stallion-review",
      "tool": "open_queue",
      "resourceUri": "ui://review-workbench/review-queue"
    }
  ]
}
```

Instead, the MCP integration layer should discover UI-capable tools from the
MCP server itself:

- `tools/list` exposes `open_queue`.
- tool metadata includes `_meta.ui.resourceUri`.
- Stallion records that `stallion-review/open_queue` is UI-capable.
- Chat and layouts can render that tool through the MCP App host renderer.

The plugin/package layer may still declare required tools:

```json
{
  "tools": {
    "required": ["stallion-review/open_queue"]
  }
}
```

That says "this plugin/layout needs this MCP tool installed," not "this plugin
owns a separate MCP App registry entry."

### 2. Layouts should compose structured component references

The actual UI component is the thing rendered in a layout tab. For native
layouts, the component is a React export from a plugin bundle. For MCP Apps, the
component is the HTML UI resource attached to an MCP tool.

The unifying abstraction should be:

```text
layout tab -> component reference -> renderer
```

Renderers:

- `plugin-component`
- `builtin-component`
- `mcp-tool-ui`

### 3. Backward compatibility stays intact

Existing tabs remain valid:

```json
{
  "id": "main",
  "label": "Main",
  "component": "review-workbench-main"
}
```

That should continue to mean a native plugin component.

New structured component references allow mixed layouts:

```json
{
  "name": "Review Workbench",
  "slug": "review-workbench",
  "tabs": [
    {
      "id": "queue",
      "label": "Queue",
      "component": {
        "kind": "mcp-tool-ui",
        "tool": "stallion-review/open_queue",
        "displayMode": "fullscreen",
        "fallbackComponent": "review-workbench-queue-fallback",
        "initialArguments": {
          "status": "pending"
        },
        "approvalPolicy": "inherit"
      }
    },
    {
      "id": "summary",
      "label": "Summary",
      "component": {
        "kind": "plugin-component",
        "name": "review-workbench-summary"
      }
    },
    {
      "id": "runs",
      "label": "Runs",
      "component": {
        "kind": "builtin-component",
        "name": "run-monitor"
      }
    }
  ]
}
```

## Proposed Contract

```ts
export type LayoutComponentRef =
  | {
      kind: 'plugin-component';
      name: string;
    }
  | {
      kind: 'builtin-component';
      name: string;
    }
  | {
      kind: 'mcp-tool-ui';
      tool: string; // <serverId>/<toolName>
      resourceUri?: string; // normally discovered from MCP tool metadata
      displayMode?: 'inline' | 'fullscreen' | 'pip';
      fallbackComponent?: string;
      initialArguments?: Record<string, unknown>;
      approvalPolicy?: 'inherit' | 'require' | 'read-only';
    };
```

Then update `LayoutTab` from:

```ts
component: string;
```

to:

```ts
component: string | LayoutComponentRef;
```

String values keep the existing native plugin-component behavior.

## Tool Naming

Use one canonical MCP tool reference format:

```text
<serverId>/<toolName>
```

Examples:

- `stallion-review/open_queue`
- `stallion-control/list_project_layouts`
- `github/create_issue`

Avoid mixed notations such as `review.open_queue` or
`stallion-review.open_queue`.

## Server Boundary

Start by adding MCP App support around `stallion-control` because it already
exposes the platform API as MCP tools. However, do not make `stallion-control`
the only long-term server.

Recommended split:

- `stallion-control`: trusted internal platform management and self-configuring
  agents.
- `stallion-review`: proposed changes, decisions, audit trail, approval UI.
- `stallion-sessions`: session board, lifecycle, runtime events, monitoring.
- `stallion-tasks`: task graph, dispatch, relations.
- `stallion-registry`: plugin/integration registry browse/install flows.
- plugin-owned MCP servers: plugin-specific UI tools and resources.

These can share implementation modules. The split is about permissions,
external exposure, consent, and blast radius, not necessarily separate
codebases.

## Runtime Flow

### Chat rendering

1. Agent calls `stallion-review/open_queue`.
2. Tool result includes structured content plus metadata that points to a
   `ui://` resource.
3. Chat renderer detects the MCP App metadata.
4. Stallion renders `MCPAppFrame` inline or fullscreen.
5. UI bridge proxies tool calls back through Stallion's MCP integration layer.
6. Write actions pass through existing approval policy and telemetry.

### Standalone layout rendering

1. Project layout includes a tab with `component.kind = "mcp-tool-ui"`.
2. Layout renderer resolves `tool = "stallion-review/open_queue"`.
3. Integration registry verifies the server/tool is installed and UI-capable.
4. Stallion fetches the UI resource from MCP.
5. `MCPAppFrame` renders the iframe in the layout tab.
6. The iframe receives project/layout/session context from the host bridge.
7. Any tool calls are routed through the same policy and audit path used by
   chat.

## Host Responsibilities

Stallion's MCP App host should:

- fetch and cache `ui://` resources from MCP servers
- render sandboxed iframes
- enforce CSP and permission policy
- pass theme, locale, dimensions, platform, and safe-area context
- pass Stallion-specific context such as selected project, layout, session, and
  active agent where policy allows
- proxy MCP tool calls
- proxy resource reads where allowed
- support display mode requests: `inline`, `fullscreen`, and `pip`
- route write actions through approval policy
- log/audit all UI-to-host interactions
- emit telemetry for render, tool call, denial, error, and time-to-interaction
  paths

## CLI Support

Add CLI flows parallel to existing plugin layout workflows:

```bash
stallion plugin create --template mcp-ui review-workbench
stallion mcp-ui dev ./plugins/review-workbench --port 3333
stallion mcp-ui validate ./plugins/review-workbench
stallion mcp-ui inspect stallion-review/open_queue
stallion mcp-ui render stallion-review/open_queue
stallion plugin install ./plugins/review-workbench
stallion projects add-layout my-project --plugin review-workbench --layout review-workbench
```

`stallion mcp-ui render` should launch a local host harness that exercises the
iframe bridge, host context, resource loading, tool calls, permissions, and
error states. This should become the equivalent of a visual/dev smoke test for
MCP UI components.

## Migration Strategy

1. Add the contract type and preserve `component: string`.
2. Add parser/validator support for structured component references.
3. Add a resolver that normalizes strings to `{ kind: 'plugin-component',
   name: string }`.
4. Add `builtin-component` rendering for a small allowlist.
5. Add `mcp-tool-ui` as a placeholder renderer with clear unsupported-host
   fallback.
6. Wire real MCP App resource discovery through the integration layer.
7. Add chat rendering support for MCP App tool results.
8. Add standalone layout rendering support through `MCPAppFrame`.
9. Add CLI create/validate/render/dev flows.
10. Convert one real surface, preferably proposed-change review or session
    board, as the proof lane.

## Acceptance Criteria

- Existing plugin layouts with `component: string` continue to work.
- Layout tabs can declare structured component refs.
- Native plugin, built-in, and MCP UI tabs can coexist in one layout.
- MCP UI refs resolve through installed MCP integrations, not duplicated app
  declarations.
- Missing MCP server/tool/resource states produce clear UI and CLI errors.
- Write actions from MCP App iframes obey existing approval and audit policy.
- CLI can validate and render an MCP UI component locally.
- One real Stallion workflow runs as both a chat-rendered MCP App and a
  standalone project layout.

## Risks And Open Questions

- Host support across external clients varies; Stallion can control its own host
  behavior but cannot guarantee identical behavior elsewhere.
- Sandboxed iframe security needs careful CSP, permission, and bridge auditing.
- The right policy boundary between `stallion-control` and smaller scoped
  servers needs proof through real use cases.
- Structured component refs may require schema migration and UI/editor support.
- MCP tool metadata may not always include enough product-level mounting
  metadata, so layouts may still need local tab labels, icons, fallback
  components, and display preferences.

## Citations

- MCP Apps announcement: https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/
- MCP Apps overview: https://modelcontextprotocol.io/extensions/apps/overview
- MCP Apps build docs: https://modelcontextprotocol.io/extensions/apps/build
- MCP Apps specification: https://raw.githubusercontent.com/modelcontextprotocol/ext-apps/main/specification/2026-01-26/apps.mdx
- Current Stallion plugin docs: `docs/guides/plugins.md`
- Current layout contract: `packages/contracts/src/layout.ts`
- Current plugin SDK provider/context bridge: `packages/sdk/src/providers.tsx`
- Current `stallion-control` MCP server: `src-server/tools/stallion-control-server.ts`
- Current platform/operations tools: `src-server/tools/stallion-control-platform-tools.ts`, `src-server/tools/stallion-control-operations-tools.ts`
- Current product framing for plugin-powered vertical surfaces and
  `stallion-control`: `docs/strategy/differentiators.md`
