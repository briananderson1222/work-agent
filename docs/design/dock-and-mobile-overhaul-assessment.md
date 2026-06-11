# Chat Dock & Mobile — Design Assessment

Date: 2026-06-11 · Scope: chat dock state machine, mobile (<768px) behavior, bottom↔side mode interaction.

## The dock's state machine as found

Three orthogonal axes, all URL-addressable:

| Axis | Values | Persistence |
|------|--------|-------------|
| Mode | `bottom` (fixed overlay), `right` (grid column, desktop), `bottom-inline` (grid row) | URL `dockMode` (explicit) → sessionStorage per-layout override (⌘⇧D/settings) → layout preference (coding → `right`) → default `bottom` |
| Open | collapsed peek bar / expanded / maximized | URL `dock=open`, `maximize=true` |
| Size | dockHeight (drag ns, default 320) / dockWidth (drag ew, right mode, default 400) | none (resets per mount) |

Plus an opt-in **auto-hide** (localStorage) that collapses the dock to its header after 5s idle.

The layout host (`App.tsx`) applies `app__main--dock-{mode}` and all mode styling pivots on that class; `useChatDockState` mirrors dock geometry into `--chat-dock-height` / `--chat-dock-width` CSS vars that `content-view`, `CodingLayout`, `ProjectSidebar`, and `ScrollToBottomButton` consume. The preference contract (`tests/dock-mode-preference.spec.ts`) is sound and was preserved.

### Incoherences found (and fixed)

1. **Side mode at phone width was broken, not just meaningless.** Below 768px the `right`-mode grid never applies; the fallback was `position: fixed; height: auto !important` — dock height became content-driven and unbounded — while `useChatDockState` still set `--chat-dock-height: 0px`, so `.content-view` lost its bottom padding and the layout hid behind the dock.
2. **Collapsed bar ignored the home indicator.** Inline height was `var(--chat-dock-header-height)` (38px) with `padding-bottom: var(--safe-bottom)` *inside* that border-box — the header was squeezed by the safe area on notched devices.
3. **Auto-hidden left a ghost panel.** Children went `display: none` but the shell kept the expanded inline height (a 320px empty fixed panel).
4. **No snap points, no drag affordance.** Touch-drag existed (header touchmove), but resize was continuous with a 200px floor, the visual handle was a 6px mouse-only strip, and the 38px header was under the 44px touch minimum.
5. **Empty-state CTAs under 44px** on mobile (`workspace-default__btn`, `ChatSetupNotice` buttons) — caught live by `tests/android/mobile-layout.spec.ts`.

## What was changed

- **Mobile renders every dock mode as a bottom sheet; the preference survives untouched.** `ChatDock`/`useChatDockState` now compute `isRight = dockMode === 'right' && !isMobile` (shared `useIsMobile` hook, live across rotation/resize). The `chat-dock--right` class, URL param, and sessionStorage override are unchanged, so desktop picks the choice back up. Settings panel says so explicitly on small screens.
- **Bottom-sheet snap points**: releasing a touch drag snaps to peek (collapse, <140px), half screen, or full screen (`snapDockHeight` in `chat-dock-utils.ts`, unit-tested; `useDragResize` gained `onDragEnd`). Verified live: drag-release at 519px snapped to 420px on an 839px viewport.
- **Drag affordance + touch targets**: drag-pill on the dock header, 44px header min-height, 56px peek bar (`--chat-dock-header-height` mobile override), rounded sheet corners (not for the inline split), 44px empty-state CTAs.
- **Safe area**: collapsed height and the `--chat-dock-height` var are now `calc(headerpx + var(--safe-bottom))`; auto-hidden shrinks to the same peek bar.

Not changed: desktop mode transitions (bottom↔side switch keeps the same React subtree mounted — scroll/focus survive the class swap; the grid reflow is by design), `bottom-inline` on mobile (a deliberate inline split is coherent at phone width), keyboard shortcut model.

## Is a full design overhaul warranted?

**Verdict: no — targeted consolidation, yes.** The dock's underlying model (mode × open × size, URL-addressable, layout-preference with quiet overrides) is genuinely good and better-specified than most of the app. The failures fixed here were integration seams (mode CSS × mobile fallback × JS-mirrored vars), not architectural rot. A rewrite would re-derive the same state machine at high regression risk against a contract that already has e2e coverage.

### Where the real debt is

- **Geometry is mirrored through global CSS vars by a hook with mode-specific branches.** Every consumer (`content-view`, `CodingLayout`, sidebar, scroll button) depends on `useChatDockState` getting every mode/viewport combination right — this is exactly where both bugs above lived. A `useDockGeometry` selector or container-query-driven layout would remove the JS mirror.
- **Per-mode CSS sprawls**: ~250 lines of `.app__main--dock-right > .chat-dock ...` overrides in `index.css` restyle child components from the outside. Mode-aware components (or CSS container queries on the dock) would localize this.
- **Sizing isn't persisted** while everything else is; dockHeight resets every mount.
- Minor: the voice button can overlap the collapsed bar's chevron on mobile; the `is-auto-hidden` interplay with right mode is untested.

### Scope options

| Option | Buys | Risk |
|--------|------|------|
| **A. Stop here** (this change) | Coherent mobile sheet, contract intact | Debt above remains; next mode/viewport feature pays the seam tax again |
| **B. Targeted dock redesign** (~3–5 days): geometry module + container queries, persist size, colocate mode CSS with components, voice-button collision | Removes the bug class both defects came from; no visual redesign needed | Medium — touches every geometry consumer; e2e contract is the safety net |
| **C. App-wide design-system pass** | Token/spacing consistency, but the app already has tokens (`tokens.css`) and conventions | High cost, low marginal value; not justified by the evidence found |

Recommendation: **B**, scheduled as normal roadmap work, not as a reaction. There is no hype case for C — the dock was the worst offender and its behavioral contract is now enforced for both desktop and mobile in the spec suite.
