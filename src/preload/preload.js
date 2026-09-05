const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("veil", {
  // ── renderer → main (fire-and-forget) ────────────────────────────────────
  newTab:           ()           => ipcRenderer.send("veil:new-tab"),
  newTabWithUrl:    (url)        => ipcRenderer.send("veil:new-tab-with-url", url),
  closeTab:         (tabId)      => ipcRenderer.send("veil:close-tab", tabId),
  activateTab:      (tabId)      => ipcRenderer.send("veil:activate-tab", tabId),
  navigate:         (url)        => ipcRenderer.send("veil:navigate", url),
  newWorkspace:          (name, color) => ipcRenderer.send("veil:new-workspace", name, color),
  deleteWorkspace:       (wsId)        => ipcRenderer.send("veil:delete-workspace", wsId),
  renameWorkspace:       (wsId, n, c)  => ipcRenderer.send("veil:rename-workspace", wsId, n, c),
  switchWorkspace:       (wsId)        => ipcRenderer.send("veil:switch-workspace", wsId),
  nextWorkspace:         ()            => ipcRenderer.send("veil:next-workspace"),
  prevWorkspace:         ()            => ipcRenderer.send("veil:prev-workspace"),
  toggleSidebarCollapse: ()            => ipcRenderer.send("veil:toggle-sidebar-collapse"),
  reopenClosedTab:       ()            => ipcRenderer.send("veil:reopen-closed-tab"),
  nextTab:               ()            => ipcRenderer.send("veil:next-tab"),
  prevTab:               ()            => ipcRenderer.send("veil:prev-tab"),
  toggleSplit:           ()            => ipcRenderer.send("veil:toggle-split"),
  setFocusedPane:        (idx)         => ipcRenderer.send("veil:set-focused-pane", idx),
  toggleChrome:          ()            => ipcRenderer.send("veil:toggle-chrome"),
  closeGlance:           ()            => ipcRenderer.send("veil:close-glance"),
  promoteGlance:         ()            => ipcRenderer.send("veil:promote-glance"),
  openOmnibox:           ()            => ipcRenderer.send("veil:omnibox-open"),
  closeOmnibox:          ()            => ipcRenderer.send("veil:omnibox-close"),
  setOverlayActive:      (active)      => ipcRenderer.send("veil:set-overlay-active", active),
  openGlance:            (url)         => ipcRenderer.send("veil:open-glance-url", url),
  setSetting:            (key, value)  => ipcRenderer.send("veil:set-setting", key, value),
  resetSettings:         ()            => ipcRenderer.send("veil:reset-settings"),

  // ── Window controls ───────────────────────────────────────────────────────
  winMinimize: () => ipcRenderer.send("veil:win-minimize"),
  winMaximize: () => ipcRenderer.send("veil:win-maximize"),
  winClose:    () => ipcRenderer.send("veil:win-close"),

  // ── Navigation ────────────────────────────────────────────────────────────
  goBack:     () => ipcRenderer.send("veil:go-back"),
  goForward:  () => ipcRenderer.send("veil:go-forward"),
  reload:     () => ipcRenderer.send("veil:reload"),
  reloadHard: () => ipcRenderer.send("veil:reload-hard"),
  goHome:     () => ipcRenderer.send("veil:go-home"),

  // ── Find in page ──────────────────────────────────────────────────────────
  find:     (text, forward) => ipcRenderer.send("veil:find",      text, forward),
  findNext: (text, forward) => ipcRenderer.send("veil:find-next", text, forward),
  findStop: ()              => ipcRenderer.send("veil:find-stop"),

  // ── Zoom ──────────────────────────────────────────────────────────────────
  setZoom: (factor) => ipcRenderer.send("veil:set-zoom", factor),

  // ── Bookmarks ─────────────────────────────────────────────────────────────
  bookmarkToggle: (url, title) => ipcRenderer.send("veil:bookmark-toggle", url, title),
  bookmarkCheck:  (url)        => ipcRenderer.invoke("veil:bookmark-check", url),
  getBookmarks:   ()           => ipcRenderer.invoke("veil:get-bookmarks"),

  // ── History ───────────────────────────────────────────────────────────────
  getHistory:        ()      => ipcRenderer.invoke("veil:get-history"),
  deleteHistoryItem: (url)   => ipcRenderer.send("veil:delete-history-item", url),
  clearHistory:      ()      => ipcRenderer.send("veil:clear-history"),

  // ── renderer → main (async, returns a Promise) ───────────────────────────
  queryOmnibox: (query) => ipcRenderer.invoke("veil:omnibox-query", query),
  getSettings:  ()      => ipcRenderer.invoke("veil:get-settings"),

  // ── main → renderer (subscriptions) ──────────────────────────────────────
  onState:           (cb) => ipcRenderer.on("veil:state",           (_e, s)  => cb(s)),
  onFocusOmnibox:    (cb) => ipcRenderer.on("veil:focus-omnibox",   ()       => cb()),
  onOpenFind:        (cb) => ipcRenderer.on("veil:open-find",        ()       => cb()),
  onOpenHistory:     (cb) => ipcRenderer.on("veil:open-history",     ()       => cb()),
  onOpenBookmarks:   (cb) => ipcRenderer.on("veil:open-bookmarks",   ()       => cb()),
  onEscape:          (cb) => ipcRenderer.on("veil:escape",           ()       => cb()),
  onFindResult:      (cb) => ipcRenderer.on("veil:find-result",      (_e, r)  => cb(r)),
  onBookmarkState:   (cb) => ipcRenderer.on("veil:bookmark-state",   (_e, bs) => cb(bs)),
  onDownloadStart:   (cb) => ipcRenderer.on("veil:download-start",   (_e, d)  => cb(d)),
  onDownloadProgress:(cb) => ipcRenderer.on("veil:download-progress",(_e, d) => cb(d)),
  onDownloadDone:    (cb) => ipcRenderer.on("veil:download-done",    (_e, d)  => cb(d)),
});
