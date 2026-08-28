const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("veil", {
  // ---- renderer → main (fire-and-forget) ----
  newTab:           ()           => ipcRenderer.send("veil:new-tab"),
  newTabWithUrl:    (url)        => ipcRenderer.send("veil:new-tab-with-url", url),
  closeTab:         (tabId)      => ipcRenderer.send("veil:close-tab", tabId),
  activateTab:      (tabId)      => ipcRenderer.send("veil:activate-tab", tabId),
  navigate:         (url)        => ipcRenderer.send("veil:navigate", url),
  newWorkspace:     (name)       => ipcRenderer.send("veil:new-workspace", name),
  switchWorkspace:  (wsId)       => ipcRenderer.send("veil:switch-workspace", wsId),
  toggleSplit:      ()           => ipcRenderer.send("veil:toggle-split"),
  setFocusedPane:   (idx)        => ipcRenderer.send("veil:set-focused-pane", idx),
  toggleChrome:     ()           => ipcRenderer.send("veil:toggle-chrome"),
  closeGlance:      ()           => ipcRenderer.send("veil:close-glance"),
  promoteGlance:    ()           => ipcRenderer.send("veil:promote-glance"),
  openOmnibox:      ()           => ipcRenderer.send("veil:omnibox-open"),
  closeOmnibox:     ()           => ipcRenderer.send("veil:omnibox-close"),
  // Content-script: open Glance for a given URL (from Alt+Click)
  openGlance:       (url)        => ipcRenderer.send("veil:open-glance-url", url),
  // Settings mutations
  setSetting:       (key, value) => ipcRenderer.send("veil:set-setting", key, value),
  resetSettings:    ()           => ipcRenderer.send("veil:reset-settings"),

  // ---- renderer → main (async, returns a Promise) ----
  queryOmnibox:  (query) => ipcRenderer.invoke("veil:omnibox-query", query),
  getSettings:   ()      => ipcRenderer.invoke("veil:get-settings"),

  // ---- main → renderer (subscriptions) ----
  onState:        (cb) => ipcRenderer.on("veil:state",        (_e, state) => cb(state)),
  onFocusOmnibox: (cb) => ipcRenderer.on("veil:focus-omnibox", ()        => cb()),
});
