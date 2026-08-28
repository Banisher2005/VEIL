const { app, BrowserWindow, ipcMain, ipcRenderer, session } = require("electron");
const path = require("path");

const { installAdBlocker }  = require("./adblock");
const { VeilCore }          = require("./veilCore");
const { registerShortcuts } = require("./shortcuts");
const { Settings }          = require("./settings");
const { History }           = require("./history");
const Store                 = require("./store");

let mainWindow;
let core;
let settings;
let history;
const adblockStats = { blocked: 0 };

function createWindow() {
  settings = new Settings(app.getPath("userData"));
  history  = new History(app.getPath("userData"));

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
    newTab: () => core.newTab(),
    closeFocusedTab: () => {
      const panes = core.panes.get(core.activeWorkspaceId);
      const tabId = panes[core.focusedPane];
      if (tabId) core.closeTab(tabId);
    },
    focusOmnibox: () => mainWindow.webContents.send("veil:focus-omnibox"),
    toggleSplit:  () => core.toggleSplit(),
    switchWorkspaceByIndex: (i) => {
      const ws = core.workspaces[i];
      if (ws) core.switchWorkspace(ws.id);
    },
    toggleChrome: () => core.toggleChrome(),
    escape: () => { if (core.glance) core.closeGlance(); },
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

  // ── IPC — renderer shell → main ──────────────────────────────────────────
  ipcMain.on("veil:new-tab",         ()           => core.newTab());
  ipcMain.on("veil:new-tab-with-url",(_e, url)    => core.newTabWithUrl(url));
  ipcMain.on("veil:close-tab",       (_e, tabId)  => core.closeTab(tabId));
  ipcMain.on("veil:activate-tab",    (_e, tabId)  => core.activateTab(tabId));
  ipcMain.on("veil:navigate",        (_e, url)    => core.navigateFocusedPane(url));
  ipcMain.on("veil:new-workspace",   (_e, name)   => core.newWorkspace(name));
  ipcMain.on("veil:switch-workspace",(_e, wsId)   => core.switchWorkspace(wsId));
  ipcMain.on("veil:toggle-split",    ()           => core.toggleSplit());
  ipcMain.on("veil:set-focused-pane",(_e, idx)    => core.setFocusedPane(idx));
  ipcMain.on("veil:toggle-chrome",   ()           => core.toggleChrome());
  ipcMain.on("veil:close-glance",    ()           => core.closeGlance());
  ipcMain.on("veil:promote-glance",  ()           => core.promoteGlance());
  ipcMain.on("veil:omnibox-open",    ()           => core.setOverlayActive(true));
  ipcMain.on("veil:omnibox-close",   ()           => core.setOverlayActive(false));

  // Content-script: Alt+Click link → open Glance
  ipcMain.on("veil:open-glance-url", (_e, url)   => core.openGlanceFromUrl(url));

  // ── Settings IPC ──────────────────────────────────────────────────────────
  ipcMain.handle("veil:get-settings", () => settings.getAll());

  ipcMain.on("veil:set-setting", (_e, key, value) => {
    settings.set(key, value);
  });

  ipcMain.on("veil:reset-settings", () => {
    settings.reset();
  });

  // ── Omnibox query (async, searches history) ───────────────────────────────
  ipcMain.handle("veil:omnibox-query", (_e, query) => {
    return history.search(query, 8);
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
