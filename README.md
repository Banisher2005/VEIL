# VEIL — MVP

The browser disappears. The user controls what the web can see.

This is a working Electron prototype covering the "basic things" from the
project plan. It's a solo/small-team-sized MVP, not a production browser —
see **Next steps** for what's deliberately stubbed.

## Run it

```bash
npm install
npm start
```

Requires Node 18+. First `npm install` downloads Electron's Chromium binary,
so it'll take a few minutes and ~200MB.

## What's implemented

| Feature | How |
|---|---|
| **Frameless, chrome-optional window** | No native title/URL bar (`frame: false`). Sidebar can be hidden entirely with `Ctrl/Cmd+Shift+F`. |
| **Workspaces** | Named tab-groups in the sidebar. `Ctrl/Cmd+1..9` jumps directly to a workspace. |
| **Low-RAM tab model** | A tab only has a real `BrowserView` (and therefore a real renderer process) while it's assigned to a visible pane. Tabs sitting in the sidebar unselected cost nothing. Switching workspace tears down the outgoing one's views and builds the incoming one's. |
| **Split screen** | `Ctrl/Cmd+\` toggles a second pane. Click into a pane to focus it; the next tab you click loads into whichever pane is focused. Architected for >2 panes later (see below). |
| **Glance (peek links)** | Any `window.open()` / `target="_blank"` / ctrl-click is intercepted and opened as a floating overlay instead of a new tab. "Open as tab" promotes it into a real pane; clicking outside or `Esc` dismisses it. |
| **Ad blocking** | `session.webRequest` blocks a curated list of ~40 common ad/tracker domains (`src/main/blocklist.js`) at the network layer, before anything loads. |
| **Redirect / popup protection** | Popups are always intercepted and routed through Glance — pages can never spawn a native window on their own. Rapid redirect chains (>4 in 4s) are stopped mid-flight. Tracking query params (`utm_*`, `fbclid`, `gclid`, etc.) are stripped on navigation. |
| **No persistent URL bar** | Navigation happens via a `Ctrl/Cmd+L` command-palette-style overlay, not a fixed omnibox. |
| **Keyboard shortcuts** | Centralized in `src/main/shortcuts.js`, attached to *every* webContents (shell + every tab), so shortcuts work even when a page has focus — not just the sidebar. |
| **Minimal UI** | Single accent color, dark theme, sidebar tabs, no icon clutter. |

## Architecture (matches the plan)

```
src/main/main.js        window creation, session/adblock setup, IPC wiring
src/main/veilCore.js     the state machine: workspaces, tabs, panes, glance
src/main/adblock.js      network-layer ad/tracker blocking + param stripping
src/main/redirectGuard.js  redirect-chain + popup interception
src/main/shortcuts.js    shared keyboard shortcut handler
src/main/store.js        JSON persistence to userData (snapshot on close)
src/preload/preload.js   contextBridge — the only main<->renderer surface
src/renderer/            sidebar, omnibox overlay, glance chrome (pure UI)
```

`VeilCore` never touches the DOM and the renderer never touches Electron
internals directly — everything crosses through the `window.veil` bridge in
`preload.js`. That seam is what makes a future engine swap (see below)
tractable without a full rewrite of the state logic.

## Known limitations / next steps

- **Session isn't restored on relaunch yet.** State is snapshotted to
  `userData/veil-data.json` on close, but nothing reads it back in on
  startup — wire that up in `main.js`.
- **Ad blocker is a domain blocklist, not a real filter engine.** Fine for
  proving the architecture; swap `adblock.js` for a proper EasyList/
  EasyPrivacy-powered engine before relying on it day to day.
- **Split screen is capped at 2 panes.** `VeilCore.panes` and `_relayout()`
  are written to generalize to N panes (`panes` is already an array, layout
  math already divides by `activePaneCount`) — extending the toggle to a
  pane-count picker is mostly UI work, not a data-model change.
- **No real omnibox suggestions/history/autocomplete** — it's a bare input
  that either loads a URL or falls back to a Google search.
- **No extension support.** If Chrome-extension compatibility (e.g. letting
  power users install real uBlock Origin) matters more than footprint,
  that's a `session.loadExtension()` addition, not a rewrite.
- **RAM claims are architectural, not yet measured.** Profile with
  `app.getAppMetrics()` / Chrome's task manager once you have real multi-tab
  usage to validate the hibernation strategy actually holds up.
- **Single window only.** No multi-window support yet.

## Design decisions worth knowing about

- Electron (bundled Chromium) was chosen over Tauri for the MVP specifically
  because `BrowserView` tiling made split-screen + Glance fast to build and
  gives consistent rendering across OSes. Tauri v2 does now support multiple
  webviews per window if a lower-RAM rewrite is ever worth revisiting — the
  `VeilCore`/preload seam above is what would make that swap possible.
- Hibernation is intentionally simple: "a tab costs RAM only while it's in a
  pane." No timers, no manual discarding — it falls out of the pane
  model for free. Good enough for MVP; a real browser would also want to
  hibernate long-idle *visible* tabs, which this doesn't do yet.
