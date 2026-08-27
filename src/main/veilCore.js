const { BrowserView } = require("electron");
const path = require("path");
const crypto = require("crypto");

const { attachRedirectGuard, attachPopupGuard } = require("./redirectGuard");
const { stripTrackingParams } = require("./adblock");

const NEW_TAB_URL = "file://" + path.join(__dirname, "..", "renderer", "newtab.html");
const SIDEBAR_WIDTH = 220;
const GLANCE_MARGIN = { top: 56, side: 90, bottom: 56 };

function id() {
  return crypto.randomUUID();
}

/**
 * VeilCore owns all browser state: workspaces, tabs, which tabs are
 * currently "live" (assigned to a visible pane, i.e. have a real
 * BrowserView), and the Glance overlay.
 *
 * Hibernation strategy (deliberately simple for the MVP): a tab only ever
 * costs a BrowserView while it occupies a pane. Tabs that exist in the
 * sidebar but aren't shown in a pane hold zero renderer/GPU cost. Switching
 * workspace tears down the outgoing workspace's pane views and (re)builds
 * the incoming one's — so only one workspace's content is ever alive.
 */
class VeilCore {
  constructor(win, adblockStats, onStateChange) {
    this.win = win;
    this.adblockStats = adblockStats;
    this.onStateChange = onStateChange;

    this.workspaces = [{ id: id(), name: "Main", color: "#6ea8fe" }];
    this.activeWorkspaceId = this.workspaces[0].id;

    // tabId -> { id, workspaceId, url, title, favicon }
    this.tabs = new Map();
    // workspaceId -> [tabId, ...]  (sidebar order)
    this.tabOrder = new Map([[this.activeWorkspaceId, []]]);
    // workspaceId -> [tabId|null, tabId|null]  (pane 0 / pane 1 assignment)
    this.panes = new Map([[this.activeWorkspaceId, [null, null]]]);

    // tabId -> BrowserView, ONLY for tabs currently occupying a pane
    this.liveViews = new Map();

    this.focusedPane = 0;
    this.chromeVisible = true;
    this.overlayActive = false; // true while the omnibox overlay is open
    this.glance = null; // { id, url, title, view }

    this.newTab(this.activeWorkspaceId);
  }

  // ---------------------------------------------------------- workspaces --

  newWorkspace(name) {
    const ws = { id: id(), name: name || "New Workspace", color: randomAccent() };
    this.workspaces.push(ws);
    this.tabOrder.set(ws.id, []);
    this.panes.set(ws.id, [null, null]);
    this.newTab(ws.id);
    this.switchWorkspace(ws.id);
  }

  switchWorkspace(workspaceId) {
    if (workspaceId === this.activeWorkspaceId || !this.tabOrder.has(workspaceId)) return;

    this._teardownActivePanes();
    this.activeWorkspaceId = workspaceId;
    this.focusedPane = 0;
    this._rebuildActivePanes();
    this._relayout();
    this._emit();
  }

  // ---------------------------------------------------------------- tabs --

  newTab(workspaceId = this.activeWorkspaceId, url = NEW_TAB_URL) {
    const tabId = id();
    this.tabs.set(tabId, {
      id: tabId,
      workspaceId,
      url,
      title: url === NEW_TAB_URL ? "New Tab" : url,
      favicon: null
    });
    this.tabOrder.get(workspaceId).push(tabId);

    if (workspaceId === this.activeWorkspaceId) {
      this._assignToPane(this.focusedPane, tabId);
    }
    this._emit();
    return tabId;
  }

  closeTab(tabId) {
    const tab = this.tabs.get(tabId);
    if (!tab) return;

    const order = this.tabOrder.get(tab.workspaceId);
    const idx = order.indexOf(tabId);
    if (idx !== -1) order.splice(idx, 1);

    if (this.liveViews.has(tabId)) {
      this._destroyView(this.liveViews.get(tabId));
      this.liveViews.delete(tabId);
      const panes = this.panes.get(tab.workspaceId);
      const paneIdx = panes.indexOf(tabId);
      if (paneIdx !== -1) {
        const fallback = order[order.length - 1] || null;
        panes[paneIdx] = null;
        if (fallback && tab.workspaceId === this.activeWorkspaceId) {
          this._assignToPane(paneIdx, fallback);
        }
      }
    }

    this.tabs.delete(tabId);
    this._relayout();
    this._emit();
  }

  activateTab(tabId) {
    const tab = this.tabs.get(tabId);
    if (!tab || tab.workspaceId !== this.activeWorkspaceId) return;
    this._assignToPane(this.focusedPane, tabId);
    this._relayout();
    this._emit();
  }

  navigateFocusedPane(url) {
    const tabId = this.panes.get(this.activeWorkspaceId)[this.focusedPane];
    if (!tabId) return;
    const view = this.liveViews.get(tabId);
    const tab = this.tabs.get(tabId);
    if (!view || !tab) return;

    const cleaned = stripTrackingParams(normalizeUrl(url));
    tab.url = cleaned;
    view.webContents.loadURL(cleaned);
  }

  // ------------------------------------------------------------ splitting --

  toggleSplit() {
    const panes = this.panes.get(this.activeWorkspaceId);
    const currentlySplit = panes[1] !== null;

    if (currentlySplit) {
      // collapse: keep focused pane's tab, drop the other view
      const keepIdx = this.focusedPane;
      const dropIdx = keepIdx === 0 ? 1 : 0;
      const dropTabId = panes[dropIdx];
      if (dropTabId && this.liveViews.has(dropTabId)) {
        this._destroyView(this.liveViews.get(dropTabId));
        this.liveViews.delete(dropTabId);
      }
      panes[dropIdx] = null;
      this.focusedPane = 0;
    } else {
      // expand: open the next sidebar tab (or a fresh New Tab) into pane 1
      const order = this.tabOrder.get(this.activeWorkspaceId);
      const currentTabId = panes[0];
      const next = order.find((tid) => tid !== currentTabId && !this._isLive(tid));
      const tabIdForPane1 = next || this.newTab(this.activeWorkspaceId, NEW_TAB_URL);
      this._assignToPane(1, tabIdForPane1);
      this.focusedPane = 1;
    }

    this._relayout();
    this._emit();
  }

  setFocusedPane(paneIndex) {
    if (paneIndex !== 0 && paneIndex !== 1) return;
    this.focusedPane = paneIndex;
    this._emit();
  }

  // -------------------------------------------------------------- glance --

  openGlance(url) {
    if (this.glance) this.closeGlance();

    const view = new BrowserView({
      webPreferences: { contextIsolation: true, sandbox: true }
    });
    this._wireGuards(view.webContents);
    view.webContents.loadURL(url);
    view.webContents.on("page-title-updated", (_e, title) => {
      if (this.glance) {
        this.glance.title = title;
        this._emit();
      }
    });

    this.win.addBrowserView(view);
    this.glance = { id: id(), url, title: url, view };
    this._relayout();
    this._emit();
  }

  closeGlance() {
    if (!this.glance) return;
    this._destroyView(this.glance.view);
    this.glance = null;
    this._relayout();
    this._emit();
  }

  promoteGlance() {
    if (!this.glance) return;
    const { url, view } = this.glance;
    this.glance = null; // detach without destroying the view — we reuse it

    const tabId = id();
    this.tabs.set(tabId, { id: tabId, workspaceId: this.activeWorkspaceId, url, title: url, favicon: null });
    this.tabOrder.get(this.activeWorkspaceId).push(tabId);

    const existing = this.panes.get(this.activeWorkspaceId)[this.focusedPane];
    if (existing && this.liveViews.has(existing)) {
      this._destroyView(this.liveViews.get(existing));
      this.liveViews.delete(existing);
    }
    this.liveViews.set(tabId, view);
    this.panes.get(this.activeWorkspaceId)[this.focusedPane] = tabId;

    this._relayout();
    this._emit();
  }

  // --------------------------------------------------------------- chrome --

  toggleChrome() {
    this.chromeVisible = !this.chromeVisible;
    this._relayout();
    this._emit();
  }

  // The omnibox is drawn by the renderer shell, but BrowserViews always
  // paint above the shell's own web page — so while the omnibox is open we
  // temporarily collapse every BrowserView's bounds to zero. This hands
  // input focus back to the renderer without destroying any tab state.
  setOverlayActive(active) {
    this.overlayActive = active;
    this._relayout();
  }

  // ------------------------------------------------------------- internals --

  _assignToPane(paneIndex, tabId) {
    const tab = this.tabs.get(tabId);
    if (!tab) return;
    const panes = this.panes.get(this.activeWorkspaceId);

    const existingHere = panes[paneIndex];
    if (existingHere === tabId) return;
    if (existingHere && this.liveViews.has(existingHere) && !this._tabUsedElsewhere(existingHere, paneIndex)) {
      this._destroyView(this.liveViews.get(existingHere));
      this.liveViews.delete(existingHere);
    }

    let view = this.liveViews.get(tabId);
    if (!view) {
      view = new BrowserView({ webPreferences: { contextIsolation: true, sandbox: true } });
      this._wireGuards(view.webContents);
      view.webContents.loadURL(tab.url);
      view.webContents.on("page-title-updated", (_e, title) => {
        tab.title = title;
        this._emit();
      });
      view.webContents.on("page-favicon-updated", (_e, favicons) => {
        tab.favicon = favicons[0] || null;
        this._emit();
      });
      view.webContents.on("did-navigate", (_e, url) => {
        tab.url = url;
        this._emit();
      });
      // Clicking into a pane's content makes it the "focused" pane, so
      // Ctrl/Cmd+L, navigation, etc. target the pane the user is looking at.
      view.webContents.on("focus", () => {
        const panes = this.panes.get(this.activeWorkspaceId);
        const idx = panes.findIndex((t) => t && this.liveViews.get(t) === view);
        if (idx !== -1 && idx !== this.focusedPane) this.setFocusedPane(idx);
      });
      this.liveViews.set(tabId, view);
      this.win.addBrowserView(view);
    }
    panes[paneIndex] = tabId;
  }

  _tabUsedElsewhere(tabId, excludingPaneIdx) {
    const panes = this.panes.get(this.activeWorkspaceId);
    return panes.some((t, i) => t === tabId && i !== excludingPaneIdx);
  }

  _isLive(tabId) {
    return this.liveViews.has(tabId);
  }

  _wireGuards(webContents) {
    attachRedirectGuard(webContents, () => {
      // Suspicious redirect chain: stop and surface a warning in the title
      // (a real build would show a proper interstitial page).
      webContents.stop();
      console.warn("[veil] blocked a suspicious redirect chain on", webContents.getURL());
    });
    attachPopupGuard(webContents, (url) => {
      // Never let pages spawn native popups. Route everything through Glance.
      this.openGlance(url);
    });
  }

  _teardownActivePanes() {
    const panes = this.panes.get(this.activeWorkspaceId);
    for (let i = 0; i < panes.length; i++) {
      const tabId = panes[i];
      if (tabId && this.liveViews.has(tabId)) {
        this._destroyView(this.liveViews.get(tabId));
        this.liveViews.delete(tabId);
      }
    }
  }

  _rebuildActivePanes() {
    const panes = this.panes.get(this.activeWorkspaceId);
    const order = this.tabOrder.get(this.activeWorkspaceId);
    const targets = [panes[0], panes[1]];
    if (!targets[0] && order.length) targets[0] = order[0];

    // Clear pane slots first so _assignToPane doesn't mistake a
    // pre-recorded target for an "already live" tab and skip view creation.
    panes[0] = null;
    panes[1] = null;
    for (let i = 0; i < 2; i++) {
      if (targets[i]) this._assignToPane(i, targets[i]);
    }
  }

  _destroyView(view) {
    try {
      this.win.removeBrowserView(view);
      if (!view.webContents.isDestroyed()) view.webContents.destroy();
    } catch (err) {
      console.error("[veil] error destroying view:", err);
    }
  }

  _relayout() {
    const [winWidth, winHeight] = this.win.getContentSize();

    if (this.overlayActive) {
      for (const view of this.liveViews.values()) view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
      if (this.glance) this.glance.view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
      return;
    }

    const sidebar = this.chromeVisible ? SIDEBAR_WIDTH : 0;
    const contentX = sidebar;
    const contentWidth = Math.max(0, winWidth - sidebar);

    const panes = this.panes.get(this.activeWorkspaceId);
    const activePaneCount = panes.filter(Boolean).length || 1;
    const gap = 6;
    const paneWidth = activePaneCount === 2
      ? Math.floor((contentWidth - gap) / 2)
      : contentWidth;

    let x = contentX;
    for (let i = 0; i < panes.length; i++) {
      const tabId = panes[i];
      if (!tabId) continue;
      const view = this.liveViews.get(tabId);
      if (!view) continue;
      view.setBounds({ x, y: 0, width: paneWidth, height: winHeight });
      x += paneWidth + gap;
    }

    if (this.glance) {
      const gw = winWidth - GLANCE_MARGIN.side * 2;
      const gh = winHeight - GLANCE_MARGIN.top - GLANCE_MARGIN.bottom;
      this.glance.view.setBounds({
        x: Math.floor((winWidth - gw) / 2),
        y: GLANCE_MARGIN.top,
        width: Math.max(200, gw),
        height: Math.max(200, gh)
      });
      this.win.setTopBrowserView(this.glance.view);
    }
  }

  _emit() {
    this.onStateChange(this.getPublicState());
  }

  getPublicState() {
    const workspaceTabs = {};
    for (const [wsId, order] of this.tabOrder.entries()) {
      workspaceTabs[wsId] = order.map((tid) => {
        const t = this.tabs.get(tid);
        return { id: t.id, title: t.title, url: t.url, favicon: t.favicon, live: this.liveViews.has(tid) };
      });
    }

    return {
      workspaces: this.workspaces,
      activeWorkspaceId: this.activeWorkspaceId,
      tabsByWorkspace: workspaceTabs,
      panes: this.panes.get(this.activeWorkspaceId),
      focusedPane: this.focusedPane,
      chromeVisible: this.chromeVisible,
      glance: this.glance ? { id: this.glance.id, url: this.glance.url, title: this.glance.title } : null,
      adblock: { blocked: this.adblockStats.blocked }
    };
  }
}

function normalizeUrl(input) {
  const trimmed = input.trim();
  if (/^[a-z]+:\/\//i.test(trimmed)) return trimmed;
  if (/^localhost(:\d+)?/.test(trimmed) || /\.[a-z]{2,}(\/|$)/i.test(trimmed)) {
    return "https://" + trimmed;
  }
  return "https://www.google.com/search?q=" + encodeURIComponent(trimmed);
}

function randomAccent() {
  const palette = ["#6ea8fe", "#f4a261", "#9d8cff", "#5fd3a3", "#ff8fa3"];
  return palette[Math.floor(Math.random() * palette.length)];
}

module.exports = { VeilCore, NEW_TAB_URL };
