const { BrowserView, app } = require("electron");
const path   = require("path");
const crypto = require("crypto");
const fs     = require("fs");

const { attachRedirectGuard, attachPopupGuard } = require("./redirectGuard");
const { stripTrackingParams }                   = require("./adblock");
const { History }                               = require("./history");

const NEW_TAB_URL    = "file://" + path.join(__dirname, "..", "renderer", "newtab.html");
const CONTENT_SCRIPT = path.join(__dirname, "..", "renderer", "content-script.js");
const BV_PRELOAD     = path.join(__dirname, "..", "preload", "browserViewPreload.js");
const SIDEBAR_WIDTH  = 220;
const TITLEBAR_HEIGHT = 38; // matches #titlebar in CSS
const GLANCE_MARGIN  = { top: 56, side: 90, bottom: 56 };

function uid() { return crypto.randomUUID(); }

class VeilCore {
  constructor(win, adblockStats, onStateChange, snapshot = null, settings = null) {
    this.win           = win;
    this.adblockStats  = adblockStats;
    this.onStateChange = onStateChange;
    this.settings      = settings;
    this.history       = new History(app.getPath("userData"));

    if (snapshot && Array.isArray(snapshot.workspaces) && snapshot.workspaces.length) {
      this._restoreFromSnapshot(snapshot);
    } else {
      this._initFresh();
    }

    this.liveViews     = new Map(); // tabId → BrowserView
    this.focusedPane   = 0;
    this.chromeVisible = true;
    this.overlayActive = false;
    this.glance        = null; // { id, url, title, view }
    this.findActive    = false;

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
        if (t.url === NEW_TAB_URL || !t.url) continue;
        this.tabs.set(t.id, {
          id:          t.id,
          workspaceId: ws.id,
          url:         t.url,
          title:       t.title || t.url,
          favicon:     t.favicon || null,
          loading:     false,
          zoom:        1.0,
          canGoBack:   false,
          canGoForward: false,
        });
        this.tabOrder.get(ws.id).push(t.id);
      }
      if (!this.tabOrder.get(ws.id).length) {
        const fresh = uid();
        this.tabs.set(fresh, { id: fresh, workspaceId: ws.id, url: NEW_TAB_URL, title: "New Tab", favicon: null, loading: false, zoom: 1.0, canGoBack: false, canGoForward: false });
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

  newWorkspace(name) {
    const ws = { id: uid(), name: name || "New Workspace", color: randomAccent() };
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
    this.focusedPane       = 0;
    this._rebuildActivePanes();
    this._relayout();
    this._emit();
  }

  newTab(workspaceId = this.activeWorkspaceId, url = NEW_TAB_URL) {
    const tabId = uid();
    this.tabs.set(tabId, {
      id: tabId, workspaceId, url,
      title:        url === NEW_TAB_URL ? "New Tab" : url,
      favicon:      null,
      loading:      false,
      zoom:         1.0,
      canGoBack:    false,
      canGoForward: false,
    });
    this.tabOrder.get(workspaceId).push(tabId);

    if (workspaceId === this.activeWorkspaceId) {
      this._assignToPane(this.focusedPane, tabId);
    }
    this._emit();
    return tabId;
  }

  newTabWithUrl(url) {
    const tabId = this.newTab(this.activeWorkspaceId, url);
    this._assignToPane(this.focusedPane, tabId);
    this._relayout();
    this._emit();
  }

  closeTab(tabId) {
    const tab = this.tabs.get(tabId);
    if (!tab) return;

    const order = this.tabOrder.get(tab.workspaceId);
    const idx   = order.indexOf(tabId);
    if (idx !== -1) order.splice(idx, 1);

    if (this.liveViews.has(tabId)) {
      this._destroyView(this.liveViews.get(tabId));
      this.liveViews.delete(tabId);
      const panes   = this.panes.get(tab.workspaceId);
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
    this.tabs.set(tabId, { id: tabId, workspaceId: this.activeWorkspaceId, url, title: url, favicon: null, loading: false, zoom: 1.0, canGoBack: false, canGoForward: false });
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

  toggleChrome() {
    this.chromeVisible = !this.chromeVisible;
    this._relayout();
    this._emit();
  }

  setOverlayActive(active) {
    this.overlayActive = active;
    this._relayout();
  }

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
      this._destroyView(this.liveViews.get(existingHere));
      this.liveViews.delete(existingHere);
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
        this.history.add(url, tab.title);
        this._emit();
      });
      view.webContents.on("did-navigate-in-page", (_e, url) => {
        tab.url          = url;
        tab.canGoBack    = view.webContents.navigationHistory.canGoBack();
        tab.canGoForward = view.webContents.navigationHistory.canGoForward();
        this._emit();
      });
      view.webContents.on("found-in-page", (_e, result) => {
        // Forward find results to renderer
        if (this.win && !this.win.isDestroyed()) {
          this.win.webContents.send("veil:find-result", {
            activeMatchOrdinal: result.activeMatchOrdinal,
            matches:            result.matches,
          });
        }
      });
      view.webContents.on("focus", () => {
        const panes = this.panes.get(this.activeWorkspaceId);
        const idx   = panes.findIndex((t) => t && this.liveViews.get(t) === view);
        if (idx !== -1 && idx !== this.focusedPane) this.setFocusedPane(idx);
      });

      this.liveViews.set(tabId, view);
      this.win.addBrowserView(view);
    }
    panes[paneIndex] = tabId;
  }

  _tabUsedElsewhere(tabId, excludingPaneIdx) {
    return this.panes.get(this.activeWorkspaceId)
      .some((t, i) => t === tabId && i !== excludingPaneIdx);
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

  _teardownActivePanes() {
    const panes = this.panes.get(this.activeWorkspaceId);
    for (const tabId of panes) {
      if (tabId && this.liveViews.has(tabId)) {
        this._destroyView(this.liveViews.get(tabId));
        this.liveViews.delete(tabId);
      }
    }
  }

  _rebuildActivePanes() {
    const panes   = this.panes.get(this.activeWorkspaceId);
    const order   = this.tabOrder.get(this.activeWorkspaceId);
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
        view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
      }
      if (this.glance) this.glance.view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
      return;
    }

    const titlebarH    = this.chromeVisible ? TITLEBAR_HEIGHT : 0;
    const sidebar      = this.chromeVisible ? SIDEBAR_WIDTH : 0;
    const contentX     = sidebar;
    const contentY     = 0; // BrowserViews live under the HTML overlay
    const contentWidth = Math.max(0, winWidth - sidebar);
    const contentHeight = Math.max(0, winHeight - contentY);

    const panes          = this.panes.get(this.activeWorkspaceId);
    const activePanes    = panes.filter(Boolean).length || 1;
    const gap            = 6;
    const paneWidth      = activePanes === 2
      ? Math.floor((contentWidth - gap) / 2)
      : contentWidth;

    let x = contentX;
    for (const tabId of panes) {
      if (!tabId) continue;
      const view = this.liveViews.get(tabId);
      if (!view) continue;
      view.setBounds({ x, y: contentY, width: paneWidth, height: contentHeight });
      x += paneWidth + gap;
    }

    if (this.glance) {
      const gw = winWidth  - GLANCE_MARGIN.side * 2;
      const gh = winHeight - GLANCE_MARGIN.top - GLANCE_MARGIN.bottom;
      this.glance.view.setBounds({
        x:      Math.floor((winWidth - gw) / 2),
        y:      GLANCE_MARGIN.top,
        width:  Math.max(200, gw),
        height: Math.max(200, gh),
      });
      this.win.setTopBrowserView(this.glance.view);
    }
  }

  _emit() { this.onStateChange(this.getPublicState()); }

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

    // Navigation state for the focused pane's tab
    const focusedTabId = this.panes.get(this.activeWorkspaceId)[this.focusedPane];
    const focusedTab   = focusedTabId ? this.tabs.get(focusedTabId) : null;

    return {
      workspaces:        this.workspaces,
      activeWorkspaceId: this.activeWorkspaceId,
      tabsByWorkspace:   workspaceTabs,
      panes:             this.panes.get(this.activeWorkspaceId),
      focusedPane:       this.focusedPane,
      chromeVisible:     this.chromeVisible,
      glance: this.glance
        ? { id: this.glance.id, url: this.glance.url, title: this.glance.title }
        : null,
      adblock: { blocked: this.adblockStats.blocked },
      // Focused pane navigation state
      currentUrl:   focusedTab ? focusedTab.url   : "",
      canGoBack:    focusedTab ? !!focusedTab.canGoBack    : false,
      canGoForward: focusedTab ? !!focusedTab.canGoForward : false,
      zoom:         focusedTab ? (focusedTab.zoom || 1.0)  : 1.0,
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
  const palette = ["#a78bfa", "#f4a261", "#818cf8", "#34d399", "#f472b6"];
  return palette[Math.floor(Math.random() * palette.length)];
}

module.exports = { VeilCore, NEW_TAB_URL };
