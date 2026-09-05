const { app, BrowserWindow, ipcMain, session } = require("electron");
const path = require("path");

const { installAdBlocker }  = require("./adblock");
const { VeilCore }          = require("./veilCore");
const { registerShortcuts } = require("./shortcuts");
const { Settings }          = require("./settings");
const { History }           = require("./history");
const { Bookmarks }         = require("./bookmarks");
const Store                 = require("./store");

let mainWindow;
let core;
let settings;
let history;
let bookmarks;
const adblockStats = { blocked: 0 };

function createWindow() {
  settings  = new Settings(app.getPath("userData"));
  history   = new History(app.getPath("userData"));
  bookmarks = new Bookmarks(app.getPath("userData"));

  mainWindow = new BrowserWindow({
    width: 1280, height: 800, minWidth: 760, minHeight: 480,
    frame: false,
    backgroundColor: "#0f1115",
    webPreferences: {
      preload:          path.join(__dirname, "..", "preload", "preload.js"),
      contextIsolation: true,
      sandbox:          true,
    },
  });
  mainWindow.setMaxListeners(64);

  mainWindow.loadFile(path.join(__dirname, "..", "renderer", "index.html"));

  // Ad blocking is installed once at the session level so it automatically
  // covers every BrowserView (they all share the default session).
  installAdBlocker(session.defaultSession, adblockStats, settings);

  // ── Session restore ────────────────────────────────────────────────────────
  const store    = new Store(app.getPath("userData"));
  const snapshot = store.load(); // null on first launch

  core = new VeilCore(mainWindow, adblockStats, (state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("veil:state", state);
    }
  }, snapshot, settings);

  // ── Keyboard shortcuts ────────────────────────────────────────────────────
  const shortcutActions = {
    newTab:                 () => core.newTab(),
    reopenClosedTab:        () => core.reopenClosedTab(),
    closeFocusedTab:        () => {
      const panes = core.panes.get(core.activeWorkspaceId);
      const tabId = panes ? panes[core.focusedPane] : null;
      if (tabId) core.closeTab(tabId);
    },
    closeWorkspaceOrAll:    () => {
      if (core.workspaces.length > 1) {
        core.deleteWorkspace(core.activeWorkspaceId);
      } else {
        const panes = core.panes.get(core.activeWorkspaceId);
        const tabId = panes ? panes[core.focusedPane] : null;
        if (tabId) core.closeTab(tabId);
      }
    },
    nextTab:                () => core.nextTab(),
    prevTab:                () => core.prevTab(),
    switchTabByIndex:       (i) => core.switchTabByIndex(i),
    switchTabToLast:        () => core.switchTabToLast(),
    switchWorkspaceByIndex: (i) => core.switchWorkspaceByIndex(i),
    nextWorkspace:          () => core.nextWorkspace(),
    prevWorkspace:          () => core.prevWorkspace(),
    toggleSidebarCollapse:  () => core.toggleSidebarCollapse(),
    focusOmnibox:           () => mainWindow.webContents.send("veil:focus-omnibox"),
    toggleSplit:            () => core.toggleSplit(),
    toggleChrome:           () => core.toggleChrome(),
    escape:                 () => {
      if (core.glance) core.closeGlance();
      mainWindow.webContents.send("veil:escape");
    },
    goBack:                 () => core.goBack(),
    goForward:              () => core.goForward(),
    reload:                 () => core.reload(),
    reloadHard:             () => core.reloadHard(),
    goHome:                 () => core.goHome(),
    openFind:               () => mainWindow.webContents.send("veil:open-find"),
    toggleBookmarkCurrent:  () => {
      const panes = core.panes.get(core.activeWorkspaceId);
      const tabId = panes ? panes[core.focusedPane] : null;
      const tab   = tabId ? core.tabs.get(tabId) : null;
      if (tab && tab.url && !tab.url.includes("newtab.html")) {
        const nowBookmarked = bookmarks.toggle(tab.url, tab.title);
        mainWindow.webContents.send("veil:bookmark-state", {
          url: tab.url,
          isBookmarked: nowBookmarked,
        });
      }
    },
    openHistory:            () => mainWindow.webContents.send("veil:open-history"),
    openBookmarks:          () => mainWindow.webContents.send("veil:open-bookmarks"),
    zoomIn:                 () => core.setZoom(+(core.getZoom() + 0.1).toFixed(2)),
    zoomOut:                () => core.setZoom(+(core.getZoom() - 0.1).toFixed(2)),
    zoomReset:              () => core.setZoom(1.0),
  };

  registerShortcuts(mainWindow.webContents, shortcutActions);

  // Also register shortcuts on every BrowserView so they fire even when a
  // page (not the shell) has keyboard focus.
  const originalAddBrowserView = mainWindow.addBrowserView.bind(mainWindow);
  mainWindow.addBrowserView = (view) => {
    registerShortcuts(view.webContents, shortcutActions);
    return originalAddBrowserView(view);
  };

  mainWindow.on("resize", () => core._relayout());

  // ── Window control IPC ────────────────────────────────────────────────────
  ipcMain.on("veil:win-minimize", () => mainWindow.minimize());
  ipcMain.on("veil:win-maximize", () => {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on("veil:win-close", () => mainWindow.close());

  // ── Navigation IPC ────────────────────────────────────────────────────────
  ipcMain.on("veil:go-back",     () => core.goBack());
  ipcMain.on("veil:go-forward",  () => core.goForward());
  ipcMain.on("veil:reload",      () => core.reload());
  ipcMain.on("veil:reload-hard", () => core.reloadHard());
  ipcMain.on("veil:go-home",     () => core.goHome());

  // ── Find in page IPC ─────────────────────────────────────────────────────
  ipcMain.on("veil:find",      (_e, text, forward) => core.findInPage(text, forward !== false));
  ipcMain.on("veil:find-next", (_e, text, forward) => core.findInPageNext(text, forward !== false));
  ipcMain.on("veil:find-stop", () => core.stopFind());

  // ── Zoom IPC ──────────────────────────────────────────────────────────────
  ipcMain.on("veil:set-zoom", (_e, factor) => core.setZoom(factor));

  // ── Bookmark IPC ──────────────────────────────────────────────────────────
  ipcMain.on("veil:bookmark-toggle", (_e, url, title) => {
    const nowBookmarked = bookmarks.toggle(url, title);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("veil:bookmark-state", {
        url,
        isBookmarked: nowBookmarked,
      });
    }
  });
  ipcMain.handle("veil:bookmark-check", (_e, url) => bookmarks.has(url));
  ipcMain.handle("veil:get-bookmarks",  () => bookmarks.getAll());

  // ── IPC — renderer shell → main ──────────────────────────────────────────
  ipcMain.on("veil:new-tab",                 ()                => core.newTab());
  ipcMain.on("veil:new-tab-with-url",        (_e, url)         => core.newTabWithUrl(url));
  ipcMain.on("veil:close-tab",               (_e, tabId)       => core.closeTab(tabId));
  ipcMain.on("veil:reopen-closed-tab",       ()                => core.reopenClosedTab());
  ipcMain.on("veil:next-tab",                ()                => core.nextTab());
  ipcMain.on("veil:prev-tab",                ()                => core.prevTab());
  ipcMain.on("veil:activate-tab",            (_e, tabId)       => core.activateTab(tabId));
  ipcMain.on("veil:navigate",                (_e, url)         => core.navigateFocusedPane(url));
  ipcMain.on("veil:new-workspace",           (_e, name, color) => core.newWorkspace(name, color));
  ipcMain.on("veil:delete-workspace",        (_e, wsId)        => core.deleteWorkspace(wsId));
  ipcMain.on("veil:rename-workspace",        (_e, wsId, n, c)  => core.renameWorkspace(wsId, n, c));
  ipcMain.on("veil:switch-workspace",        (_e, wsId)        => core.switchWorkspace(wsId));
  ipcMain.on("veil:next-workspace",          ()                => core.nextWorkspace());
  ipcMain.on("veil:prev-workspace",          ()                => core.prevWorkspace());
  ipcMain.on("veil:toggle-sidebar-collapse", ()                => core.toggleSidebarCollapse());
  ipcMain.on("veil:toggle-split",            ()                => core.toggleSplit());
  ipcMain.on("veil:set-focused-pane",        (_e, idx)         => core.setFocusedPane(idx));
  ipcMain.on("veil:toggle-chrome",           ()                => core.toggleChrome());
  ipcMain.on("veil:close-glance",            ()                => core.closeGlance());
  ipcMain.on("veil:promote-glance",          ()                => core.promoteGlance());
  ipcMain.on("veil:omnibox-open",            ()                => core.setOverlayActive(true));
  ipcMain.on("veil:omnibox-close",           ()                => core.setOverlayActive(false));
  ipcMain.on("veil:set-overlay-active",      (_e, active)      => core.setOverlayActive(active));

  // Content-script: Alt+Click link → open Glance
  ipcMain.on("veil:open-glance-url", (_e, url)   => core.openGlanceFromUrl(url));

  // ── History IPC ───────────────────────────────────────────────────────────
  ipcMain.handle("veil:get-history",         () => history.getAll());
  ipcMain.on("veil:delete-history-item",     (_e, url) => history.remove(url));
  ipcMain.on("veil:clear-history",           () => history.clear());

  // ── Settings IPC ──────────────────────────────────────────────────────────
  ipcMain.handle("veil:get-settings", () => settings.getAll());

  ipcMain.on("veil:set-setting", (_e, key, value) => {
    settings.set(key, value);
    if (key === "sidebarWidth") core._relayout();
  });

  ipcMain.on("veil:reset-settings", () => {
    settings.reset();
    core._relayout();
  });

  // ── Omnibox query (async, searches history) ───────────────────────────────
  ipcMain.handle("veil:omnibox-query", (_e, query) => {
    return history.search(query, 8);
  });

  // ── Downloads ─────────────────────────────────────────────────────────────
  session.defaultSession.on("will-download", (_event, item) => {
    const filename = item.getFilename();

    // Notify renderer that download started
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("veil:download-start", {
        id:       item.getETag() || String(Date.now()),
        filename,
        totalBytes: item.getTotalBytes(),
      });
    }

    item.on("updated", (_e, state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("veil:download-progress", {
          id:            item.getETag() || filename,
          filename,
          receivedBytes: item.getReceivedBytes(),
          totalBytes:    item.getTotalBytes(),
          state,
        });
      }
    });

    item.once("done", (_e, state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("veil:download-done", {
          id:       item.getETag() || filename,
          filename,
          state,   // 'completed' | 'cancelled' | 'interrupted'
          savePath: item.getSavePath(),
        });
      }
    });
  });

  // ── Persist state on close ────────────────────────────────────────────────
  mainWindow.on("close", () => {
    store.save(core.getPublicState());
  });
}

app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
