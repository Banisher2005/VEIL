const { BrowserView, app } = require("electron");
const path   = require("path");
const crypto = require("crypto");
const fs     = require("fs");
const { pathToFileURL } = require("url");

const { attachRedirectGuard, attachPopupGuard } = require("./redirectGuard");
const { stripTrackingParams }                   = require("./adblock");
const { History }                               = require("./history");

const NEW_TAB_URL             = pathToFileURL(path.join(__dirname, "..", "renderer", "newtab.html")).href;
const CONTENT_SCRIPT          = path.join(__dirname, "..", "renderer", "content-script.js");
const BV_PRELOAD              = path.join(__dirname, "..", "preload", "browserViewPreload.js");
const EXPANDED_SIDEBAR_WIDTH  = 230;
const COLLAPSED_SIDEBAR_WIDTH = 58;
const NAVBAR_HEIGHT           = 44; // Matches top-navbar in UI
const GLANCE_MARGIN           = { top: 56, side: 90, bottom: 56 };

function uid() { return crypto.randomUUID(); }

class VeilCore {
  constructor(win, adblockStats, onStateChange, snapshot = null, settings = null) {
    this.win               = win;
    this.adblockStats      = adblockStats;
    this.onStateChange     = onStateChange;
    this.settings          = settings;
    this.history           = new History(app.getPath("userData"));
    this.liveViews         = new Map(); // tabId → BrowserView
    this.focusedPane       = 0;
    this.chromeVisible     = true;
    this.sidebarCollapsed  = false;
    this.overlayActive     = false;
    this.glance            = null; // { id, url, title, view }
    this.findActive        = false;
    this.closedTabsHistory = [];

    if (snapshot && Array.isArray(snapshot.workspaces) && snapshot.workspaces.length) {
      this._restoreFromSnapshot(snapshot);
    } else {
      this._initFresh();
    }

    if (snapshot && Array.isArray(snapshot.workspaces) && snapshot.workspaces.length) {
      this._rebuildActivePanes();
    } else {
      this.newTab(this.activeWorkspaceId);
    }
  }

  _restoreFromSnapshot(snap) {
    this.workspaces        = snap.workspaces;
    this.activeWorkspaceId = snap.activeWorkspaceId || snap.workspaces[0].id;
    this.tabs              = new Map();
    this.tabOrder          = new Map();
    this.panes             = new Map();

    for (const ws of snap.workspaces) {
      const wsTabs = (snap.tabsByWorkspace || {})[ws.id] || [];
      this.tabOrder.set(ws.id, []);
      this.panes.set(ws.id, [null, null]);

      for (const t of wsTabs) {
        // Skip any existing newtab URLs so they point to the fresh valid current path
        if (!t.url || t.url.includes("newtab.html") || (t.title && t.title.includes("New Tab"))) continue;

        this.tabs.set(t.id, {
          id:           t.id,
          workspaceId:  ws.id,
          url:          t.url,
          title:        t.title || t.url,
          favicon:      t.favicon || null,
          loading:      false,
          zoom:         1.0,
          canGoBack:    false,
          canGoForward: false,
        });
        this.tabOrder.get(ws.id).push(t.id);
      }

      // If no valid persistent tabs, start with one new tab
      if (!this.tabOrder.get(ws.id).length) {
        const fresh = uid();
        this.tabs.set(fresh, {
          id: fresh, workspaceId: ws.id, url: NEW_TAB_URL,
          title: "New Tab", favicon: null, loading: false, zoom: 1.0,
          canGoBack: false, canGoForward: false,
        });
        this.tabOrder.get(ws.id).push(fresh);
      }
    }
  }

  _initFresh() {
    const wsId = uid();
    this.workspaces        = [{ id: wsId, name: "Main", color: "#a78bfa" }];
    this.activeWorkspaceId = wsId;
    this.tabs              = new Map();
    this.tabOrder          = new Map([[wsId, []]]);
    this.panes             = new Map([[wsId, [null, null]]]);
  }

  // ── Workspaces ─────────────────────────────────────────────────────────────

  newWorkspace(name, color) {
    const wsId = uid();
    const ws = {
      id:    wsId,
      name:  (name && name.trim()) || `Workspace ${this.workspaces.length + 1}`,
      color: color || randomAccent(),
    };
    this.workspaces.push(ws);
    this.tabOrder.set(wsId, []);
    this.panes.set(wsId, [null, null]);

    this.newTab(wsId);
    this.switchWorkspace(wsId);
    return ws;
  }

  deleteWorkspace(wsId) {
    if (this.workspaces.length <= 1) return false;
    const idx = this.workspaces.findIndex((w) => w.id === wsId);
    if (idx === -1) return false;

    // Clean up tabs in this workspace
    const order = this.tabOrder.get(wsId) || [];
    for (const tid of order) {
      if (this.liveViews.has(tid)) {
        this._destroyView(this.liveViews.get(tid));
        this.liveViews.delete(tid);
      }
      this.tabs.delete(tid);
    }
    this.tabOrder.delete(wsId);
    this.panes.delete(wsId);
    this.workspaces.splice(idx, 1);

    if (this.activeWorkspaceId === wsId) {
      const fallback = this.workspaces[Math.max(0, idx - 1)] || this.workspaces[0];
      this.activeWorkspaceId = fallback.id;
      this._rebuildActivePanes();
    }
    this._relayout();
    this._emit();
    return true;
  }

  renameWorkspace(wsId, name, color) {
    const ws = this.workspaces.find((w) => w.id === wsId);
    if (!ws) return;
    if (name && name.trim()) ws.name = name.trim();
    if (color) ws.color = color;
    this._emit();
  }

  switchWorkspace(workspaceId) {
    if (workspaceId === this.activeWorkspaceId || !this.tabOrder.has(workspaceId)) return;
    this._detachActivePanes();
    this.activeWorkspaceId = workspaceId;
    this.focusedPane       = 0;

    // If workspace somehow has no tabs, make sure one exists
    if (!this.tabOrder.get(workspaceId).length) {
      this.newTab(workspaceId);
    } else {
      this._rebuildActivePanes();
    }

    this._relayout();
    this._emit();
  }

  switchWorkspaceByIndex(index) {
    if (index >= 0 && index < this.workspaces.length) {
      this.switchWorkspace(this.workspaces[index].id);
    }
  }

  nextWorkspace() {
    if (this.workspaces.length <= 1) return;
    const curIdx = this.workspaces.findIndex((w) => w.id === this.activeWorkspaceId);
    const nextIdx = (curIdx + 1) % this.workspaces.length;
    this.switchWorkspace(this.workspaces[nextIdx].id);
  }

  prevWorkspace() {
    if (this.workspaces.length <= 1) return;
    const curIdx = this.workspaces.findIndex((w) => w.id === this.activeWorkspaceId);
    const prevIdx = (curIdx - 1 + this.workspaces.length) % this.workspaces.length;
    this.switchWorkspace(this.workspaces[prevIdx].id);
  }

  // ── Tabs ───────────────────────────────────────────────────────────────────

  newTab(workspaceId = this.activeWorkspaceId, url = NEW_TAB_URL) {
    const tabId = uid();
    this.tabs.set(tabId, {
      id: tabId,
      workspaceId,
      url,
      title:        url === NEW_TAB_URL ? "New Tab" : url,
      favicon:      null,
      loading:      false,
      zoom:         1.0,
      canGoBack:    false,
      canGoForward: false,
    });

    if (!this.tabOrder.has(workspaceId)) {
      this.tabOrder.set(workspaceId, []);
    }
    this.tabOrder.get(workspaceId).push(tabId);

    if (workspaceId === this.activeWorkspaceId) {
      this._assignToPane(this.focusedPane, tabId);
    }

    // Always relayout so new BrowserView gets immediate bounds!
    this._relayout();
    this._emit();
    return tabId;
  }

  newTabWithUrl(url) {
    const tabId = this.newTab(this.activeWorkspaceId, url);
    this._assignToPane(this.focusedPane, tabId);
    this._relayout();
    this._emit();
    return tabId;
  }

  closeTab(tabId) {
    const tab = this.tabs.get(tabId);
    if (!tab) return;

    // Track closed tab for Ctrl+Shift+T
    if (tab.url && !tab.url.includes("newtab.html")) {
      this.closedTabsHistory.push({
        url: tab.url,
        title: tab.title,
        workspaceId: tab.workspaceId,
      });
      if (this.closedTabsHistory.length > 30) {
        this.closedTabsHistory.shift();
      }
    }

    const order = this.tabOrder.get(tab.workspaceId);
    const idx   = order ? order.indexOf(tabId) : -1;
    if (idx !== -1) order.splice(idx, 1);

    if (this.liveViews.has(tabId)) {
      this._destroyView(this.liveViews.get(tabId));
      this.liveViews.delete(tabId);
      const panes   = this.panes.get(tab.workspaceId);
      const paneIdx = panes ? panes.indexOf(tabId) : -1;
      if (paneIdx !== -1) {
        panes[paneIdx] = null;
        const fallback = order[idx] || order[idx - 1] || null;
        if (fallback && tab.workspaceId === this.activeWorkspaceId) {
          this._assignToPane(paneIdx, fallback);
        }
      }
    }

    this.tabs.delete(tabId);

    // If active workspace is now empty, immediately create a fresh tab
    if (order && order.length === 0) {
      this.newTab(tab.workspaceId);
      return;
    }

    this._relayout();
    this._emit();
  }

  reopenClosedTab() {
    if (!this.closedTabsHistory.length) return;
    const last = this.closedTabsHistory.pop();
    const wsId = this.tabOrder.has(last.workspaceId) ? last.workspaceId : this.activeWorkspaceId;
    this.newTab(wsId, last.url);
  }

  nextTab() {
    const order = this.tabOrder.get(this.activeWorkspaceId);
    if (!order || order.length <= 1) return;
    const activeTabId = this.panes.get(this.activeWorkspaceId)[this.focusedPane];
    const currentIdx = order.indexOf(activeTabId);
    const nextIdx = (currentIdx + 1) % order.length;
    this.activateTab(order[nextIdx]);
  }

  prevTab() {
    const order = this.tabOrder.get(this.activeWorkspaceId);
    if (!order || order.length <= 1) return;
    const activeTabId = this.panes.get(this.activeWorkspaceId)[this.focusedPane];
    const currentIdx = order.indexOf(activeTabId);
    const prevIdx = (currentIdx - 1 + order.length) % order.length;
    this.activateTab(order[prevIdx]);
  }

  switchTabByIndex(index) {
    const order = this.tabOrder.get(this.activeWorkspaceId);
    if (!order || !order[index]) return;
    this.activateTab(order[index]);
  }

  switchTabToLast() {
    const order = this.tabOrder.get(this.activeWorkspaceId);
    if (!order || !order.length) return;
    this.activateTab(order[order.length - 1]);
  }

  activateTab(tabId) {
    const tab = this.tabs.get(tabId);
    if (!tab || tab.workspaceId !== this.activeWorkspaceId) return;
    this._assignToPane(this.focusedPane, tabId);
    this._relayout();
    this._emit();
  }

  // ── Navigation ─────────────────────────────────────────────────────────────

  navigateFocusedPane(url) {
    const tabId = this.panes.get(this.activeWorkspaceId)[this.focusedPane];
    if (!tabId) return;
    const view = this.liveViews.get(tabId);
    const tab  = this.tabs.get(tabId);
    if (!view || !tab) return;

    const shouldStrip = this.settings ? this.settings.get("stripTrackingParams") : true;
    const cleaned = shouldStrip ? stripTrackingParams(normalizeUrl(url)) : normalizeUrl(url);
    tab.url = cleaned;
    view.webContents.loadURL(cleaned);
  }

  goBack() {
    const view = this._focusedView();
    if (view && view.webContents.navigationHistory.canGoBack()) view.webContents.navigationHistory.goBack();
  }

  goForward() {
    const view = this._focusedView();
    if (view && view.webContents.navigationHistory.canGoForward()) view.webContents.navigationHistory.goForward();
  }

  reload() {
    const view = this._focusedView();
    if (view) view.webContents.reload();
  }

  reloadHard() {
    const view = this._focusedView();
    if (view) view.webContents.reloadIgnoringCache();
  }

  goHome() {
    this.navigateFocusedPane(NEW_TAB_URL);
  }

  // ── Find In Page ───────────────────────────────────────────────────────────

  findInPage(text, forward = true) {
    const view = this._focusedView();
    if (!view) return;
    this.findActive = true;
    if (text) {
      view.webContents.findInPage(text, { forward, findNext: false });
    } else {
      view.webContents.stopFindInPage("clearSelection");
      this.findActive = false;
    }
  }

  findInPageNext(text, forward = true) {
    const view = this._focusedView();
    if (!view || !text) return;
    view.webContents.findInPage(text, { forward, findNext: true });
  }

  stopFind() {
    const view = this._focusedView();
    if (view) view.webContents.stopFindInPage("clearSelection");
    this.findActive = false;
  }

  // ── Zoom ───────────────────────────────────────────────────────────────────

  setZoom(factor) {
    const tabId = this.panes.get(this.activeWorkspaceId)[this.focusedPane];
    if (!tabId) return;
    const tab  = this.tabs.get(tabId);
    const view = this.liveViews.get(tabId);
    if (!tab || !view) return;

    const clamped = Math.max(0.25, Math.min(5.0, factor));
    tab.zoom = clamped;
    view.webContents.setZoomFactor(clamped);
    this._emit();
  }

  getZoom() {
    const tabId = this.panes.get(this.activeWorkspaceId)[this.focusedPane];
    if (!tabId) return 1.0;
    return (this.tabs.get(tabId) || {}).zoom || 1.0;
  }

  // ── Split View ─────────────────────────────────────────────────────────────

  toggleSplit() {
    const panes          = this.panes.get(this.activeWorkspaceId);
    const currentlySplit = panes[1] !== null;

    if (currentlySplit) {
      const keepIdx   = this.focusedPane;
      const dropIdx   = keepIdx === 0 ? 1 : 0;
      const dropTabId = panes[dropIdx];
      if (dropTabId && this.liveViews.has(dropTabId)) {
        this._destroyView(this.liveViews.get(dropTabId));
        this.liveViews.delete(dropTabId);
      }
      panes[dropIdx] = null;
      this.focusedPane = 0;
    } else {
      const order       = this.tabOrder.get(this.activeWorkspaceId);
      const currentId   = panes[0];
      const next        = order.find((tid) => tid !== currentId && !this._isLive(tid));
      const tabForPane1 = next || this.newTab(this.activeWorkspaceId, NEW_TAB_URL);
      this._assignToPane(1, tabForPane1);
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

  // ── Glance ─────────────────────────────────────────────────────────────────

  openGlance(url) {
    if (this.glance) this.closeGlance();

    const view = new BrowserView({
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
        preload: BV_PRELOAD,
      },
    });
    this._wireGuards(view.webContents);
    this._injectContentScript(view.webContents);
    view.webContents.loadURL(url);
    view.webContents.on("page-title-updated", (_e, title) => {
      if (this.glance) { this.glance.title = title; this._emit(); }
    });

    this.win.addBrowserView(view);
    this.glance = { id: uid(), url, title: url, view };
    this._relayout();
    this._emit();
  }

  openGlanceFromUrl(url) {
    this.openGlance(url);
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
    this.glance = null;

    const tabId = uid();
    this.tabs.set(tabId, {
      id: tabId, workspaceId: this.activeWorkspaceId, url,
      title: url, favicon: null, loading: false, zoom: 1.0,
      canGoBack: false, canGoForward: false,
    });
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

  // ── Chrome & Layout Toggles ────────────────────────────────────────────────

  toggleChrome() {
    this.chromeVisible = !this.chromeVisible;
    this._relayout();
    this._emit();
  }

  toggleSidebarCollapse() {
    this.sidebarCollapsed = !this.sidebarCollapsed;
    this._relayout();
    this._emit();
  }

  setOverlayActive(active) {
    this.overlayActive = active;
    this._relayout();
  }

  // ── Internal Helpers ───────────────────────────────────────────────────────

  _focusedView() {
    const tabId = this.panes.get(this.activeWorkspaceId)[this.focusedPane];
    return tabId ? this.liveViews.get(tabId) : null;
  }

  _assignToPane(paneIndex, tabId) {
    const tab = this.tabs.get(tabId);
    if (!tab) return;
    const panes = this.panes.get(this.activeWorkspaceId);

    const existingHere = panes[paneIndex];
    if (existingHere === tabId) return;

    if (existingHere && this.liveViews.has(existingHere) && !this._tabUsedElsewhere(existingHere, paneIndex)) {
      // Detach from window to keep alive without unnecessary destruction
      const oldView = this.liveViews.get(existingHere);
      try { this.win.removeBrowserView(oldView); } catch (_) {}
    }

    let view = this.liveViews.get(tabId);
    if (!view) {
      view = new BrowserView({
        webPreferences: {
          contextIsolation: true,
          sandbox: true,
          preload: BV_PRELOAD,
        },
      });
      this._wireGuards(view.webContents);
      this._injectContentScript(view.webContents);
      view.webContents.loadURL(tab.url);
      if (tab.zoom && tab.zoom !== 1.0) {
        view.webContents.setZoomFactor(tab.zoom);
      }

      view.webContents.on("did-start-loading", () => {
        tab.loading = true;
        this._emit();
      });
      view.webContents.on("did-stop-loading", () => {
        tab.loading = false;
        this._emit();
      });
      view.webContents.on("page-title-updated", (_e, title) => {
        tab.title = title;
        this._emit();
      });
      view.webContents.on("page-favicon-updated", (_e, favicons) => {
        tab.favicon = favicons[0] || null;
        this._emit();
      });
      view.webContents.on("did-navigate", (_e, url) => {
        tab.url          = url;
        tab.canGoBack    = view.webContents.navigationHistory.canGoBack();
        tab.canGoForward = view.webContents.navigationHistory.canGoForward();
        if (!url.includes("newtab.html")) {
          this.history.add(url, tab.title);
        }
        this._emit();
      });
      view.webContents.on("did-navigate-in-page", (_e, url) => {
        tab.url          = url;
        tab.canGoBack    = view.webContents.navigationHistory.canGoBack();
        tab.canGoForward = view.webContents.navigationHistory.canGoForward();
        this._emit();
      });
      view.webContents.on("found-in-page", (_e, result) => {
        if (this.win && !this.win.isDestroyed()) {
          this.win.webContents.send("veil:find-result", {
            activeMatchOrdinal: result.activeMatchOrdinal,
            matches:            result.matches,
          });
        }
      });
      view.webContents.on("focus", () => {
        const curPanes = this.panes.get(this.activeWorkspaceId);
        if (!curPanes) return;
        const idx = curPanes.findIndex((t) => t && this.liveViews.get(t) === view);
        if (idx !== -1 && idx !== this.focusedPane) this.setFocusedPane(idx);
      });

      this.liveViews.set(tabId, view);
    }

    try {
      this.win.addBrowserView(view);
    } catch (_) {}

    panes[paneIndex] = tabId;
  }

  _tabUsedElsewhere(tabId, excludingPaneIdx) {
    const curPanes = this.panes.get(this.activeWorkspaceId);
    if (!curPanes) return false;
    return curPanes.some((t, i) => t === tabId && i !== excludingPaneIdx);
  }

  _isLive(tabId) { return this.liveViews.has(tabId); }

  _wireGuards(webContents) {
    if (this.settings && !this.settings.get("redirectPreventionEnabled")) return;
    attachRedirectGuard(webContents, () => {
      webContents.stop();
      console.warn("[veil] blocked suspicious redirect on", webContents.getURL());
    });
    attachPopupGuard(webContents, (url) => this.openGlance(url));
  }

  _injectContentScript(webContents) {
    let scriptSrc = "";
    try {
      scriptSrc = fs.readFileSync(CONTENT_SCRIPT, "utf-8");
    } catch (err) {
      console.warn("[veil] content-script.js not found:", err.message);
      return;
    }

    webContents.on("dom-ready", () => {
      const trigger = this.settings ? this.settings.get("glanceTrigger") : "alt";
      const setup   = `window.__VEIL_GLANCE_TRIGGER__ = ${JSON.stringify(trigger)};`;
      webContents.executeJavaScript(setup + "\n" + scriptSrc).catch((err) => {
        console.warn("[veil] content-script injection failed:", err.message);
      });
    });
  }

  _detachActivePanes() {
    const panes = this.panes.get(this.activeWorkspaceId);
    if (!panes) return;
    for (const tabId of panes) {
      if (tabId && this.liveViews.has(tabId)) {
        const view = this.liveViews.get(tabId);
        try {
          this.win.removeBrowserView(view);
        } catch (_) {}
      }
    }
  }

  _rebuildActivePanes() {
    const panes   = this.panes.get(this.activeWorkspaceId);
    const order   = this.tabOrder.get(this.activeWorkspaceId);
    if (!panes || !order) return;
    const targets = [panes[0], panes[1]];
    if (!targets[0] && order.length) targets[0] = order[0];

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
      for (const view of this.liveViews.values()) {
        try { view.setBounds({ x: 0, y: 0, width: 0, height: 0 }); } catch (_) {}
      }
      if (this.glance) {
        try { this.glance.view.setBounds({ x: 0, y: 0, width: 0, height: 0 }); } catch (_) {}
      }
      return;
    }

    const titlebarH    = this.chromeVisible ? NAVBAR_HEIGHT : 0;
    const sidebarWidth = this.chromeVisible
      ? (this.sidebarCollapsed
          ? COLLAPSED_SIDEBAR_WIDTH
          : (this.settings ? this.settings.get("sidebarWidth") || EXPANDED_SIDEBAR_WIDTH : EXPANDED_SIDEBAR_WIDTH))
      : 0;

    const contentX      = sidebarWidth;
    const contentY      = titlebarH;
    const contentWidth  = Math.max(0, winWidth - sidebarWidth);
    const contentHeight = Math.max(0, winHeight - contentY);

    const panes       = this.panes.get(this.activeWorkspaceId) || [null, null];
    const activePanes = panes.filter(Boolean).length || 1;
    const gap         = 6;
    const paneWidth   = activePanes === 2
      ? Math.floor((contentWidth - gap) / 2)
      : contentWidth;

    let x = contentX;
    for (const tabId of panes) {
      if (!tabId) continue;
      const view = this.liveViews.get(tabId);
      if (!view) continue;
      try {
        view.setBounds({ x, y: contentY, width: paneWidth, height: contentHeight });
      } catch (_) {}
      x += paneWidth + gap;
    }

    if (this.glance) {
      const gw = winWidth  - GLANCE_MARGIN.side * 2;
      const gh = winHeight - GLANCE_MARGIN.top - GLANCE_MARGIN.bottom;
      try {
        this.glance.view.setBounds({
          x:      Math.floor((winWidth - gw) / 2),
          y:      GLANCE_MARGIN.top,
          width:  Math.max(200, gw),
          height: Math.max(200, gh),
        });
        this.win.setTopBrowserView(this.glance.view);
      } catch (_) {}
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
        return {
          id:           t.id,
          title:        t.title,
          url:          t.url,
          favicon:      t.favicon,
          loading:      !!t.loading,
          live:         this.liveViews.has(tid),
          zoom:         t.zoom || 1.0,
          canGoBack:    !!t.canGoBack,
          canGoForward: !!t.canGoForward,
        };
      });
    }

    const panes        = this.panes.get(this.activeWorkspaceId) || [null, null];
    const focusedTabId = panes[this.focusedPane];
    const focusedTab   = focusedTabId ? this.tabs.get(focusedTabId) : null;

    return {
      workspaces:        this.workspaces,
      activeWorkspaceId: this.activeWorkspaceId,
      tabsByWorkspace:   workspaceTabs,
      panes:             panes,
      focusedPane:       this.focusedPane,
      chromeVisible:     this.chromeVisible,
      sidebarCollapsed:  this.sidebarCollapsed,
      closedTabsCount:   this.closedTabsHistory.length,
      glance: this.glance
        ? { id: this.glance.id, url: this.glance.url, title: this.glance.title }
        : null,
      adblock: { blocked: this.adblockStats.blocked },
      currentUrl:   focusedTab ? focusedTab.url : "",
      currentTitle: focusedTab ? focusedTab.title : "",
      canGoBack:    focusedTab ? !!focusedTab.canGoBack : false,
      canGoForward: focusedTab ? !!focusedTab.canGoForward : false,
      zoom:         focusedTab ? (focusedTab.zoom || 1.0) : 1.0,
    };
  }
}

function normalizeUrl(input) {
  const trimmed = (input || "").trim();
  if (!trimmed) return NEW_TAB_URL;
  if (/^[a-z]+:\/\//i.test(trimmed)) return trimmed;
  if (/^localhost(:\d+)?/.test(trimmed) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed)) {
    return "https://" + trimmed;
  }
  return "https://www.google.com/search?q=" + encodeURIComponent(trimmed);
}

function randomAccent() {
  const palette = ["#a78bfa", "#f4a261", "#818cf8", "#34d399", "#f472b6", "#38bdf8", "#fbbf24"];
  return palette[Math.floor(Math.random() * palette.length)];
}

module.exports = { VeilCore, NEW_TAB_URL };
