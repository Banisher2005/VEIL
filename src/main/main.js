const { app, BrowserWindow, ipcMain, session } = require("electron");
const path = require("path");

const { installAdBlocker } = require("./adblock");
const { VeilCore } = require("./veilCore");
const { registerShortcuts } = require("./shortcuts");
const Store = require("./store");

let mainWindow;
let core;
const adblockStats = { blocked: 0 };

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 760,
    minHeight: 480,
    frame: false, // no native title/URL bar — chrome is drawn by the renderer shell
    backgroundColor: "#0f1115",
    webPreferences: {
      preload: path.join(__dirname, "..", "preload", "preload.js"),
      contextIsolation: true,
      sandbox: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, "..", "renderer", "index.html"));

  // Ad blocking is installed once at the session level, so it automatically
  // covers every BrowserView we create later (they all share the default
  // session) — no per-tab wiring needed.
  installAdBlocker(session.defaultSession, adblockStats);

  core = new VeilCore(mainWindow, adblockStats, (state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("veil:state", state);
    }
  });

  const shortcutActions = {
    newTab: () => core.newTab(),
    closeFocusedTab: () => {
      const panes = core.panes.get(core.activeWorkspaceId);
      const tabId = panes[core.focusedPane];
      if (tabId) core.closeTab(tabId);
    },
    focusOmnibox: () => mainWindow.webContents.send("veil:focus-omnibox"),
    toggleSplit: () => core.toggleSplit(),
    switchWorkspaceByIndex: (i) => {
      const ws = core.workspaces[i];
      if (ws) core.switchWorkspace(ws.id);
    },
    toggleChrome: () => core.toggleChrome(),
    escape: () => {
      if (core.glance) core.closeGlance();
    }
  };

  registerShortcuts(mainWindow.webContents, shortcutActions);
  // Also attach to every BrowserView's webContents as they're created, so
  // shortcuts keep working while a page (not the shell) has focus.
  mainWindow.webContents.on("did-attach-webview", () => {}); // n/a for BrowserView, kept for clarity
  const originalAddBrowserView = mainWindow.addBrowserView.bind(mainWindow);
  mainWindow.addBrowserView = (view) => {
    registerShortcuts(view.webContents, shortcutActions);
    return originalAddBrowserView(view);
  };

  mainWindow.on("resize", () => core._relayout());

  // ---- IPC from the renderer shell -----------------------------------
  ipcMain.on("veil:new-tab", () => core.newTab());
  ipcMain.on("veil:close-tab", (_e, tabId) => core.closeTab(tabId));
  ipcMain.on("veil:activate-tab", (_e, tabId) => core.activateTab(tabId));
  ipcMain.on("veil:navigate", (_e, url) => core.navigateFocusedPane(url));
  ipcMain.on("veil:new-workspace", (_e, name) => core.newWorkspace(name));
  ipcMain.on("veil:switch-workspace", (_e, workspaceId) => core.switchWorkspace(workspaceId));
  ipcMain.on("veil:toggle-split", () => core.toggleSplit());
  ipcMain.on("veil:set-focused-pane", (_e, index) => core.setFocusedPane(index));
  ipcMain.on("veil:toggle-chrome", () => core.toggleChrome());
  ipcMain.on("veil:close-glance", () => core.closeGlance());
  ipcMain.on("veil:promote-glance", () => core.promoteGlance());
  ipcMain.on("veil:omnibox-open", () => core.setOverlayActive(true));
  ipcMain.on("veil:omnibox-close", () => core.setOverlayActive(false));

  // Persist a lightweight snapshot (workspace names + tab URLs) on close so
  // a future version can restore sessions. Not restored yet in this MVP —
  // see README "Next steps".
  const store = new Store(app.getPath("userData"));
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
