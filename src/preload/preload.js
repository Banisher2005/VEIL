const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("veil", {
  // actions -> main
  newTab: () => ipcRenderer.send("veil:new-tab"),
  closeTab: (tabId) => ipcRenderer.send("veil:close-tab", tabId),
  activateTab: (tabId) => ipcRenderer.send("veil:activate-tab", tabId),
  navigate: (url) => ipcRenderer.send("veil:navigate", url),
  newWorkspace: (name) => ipcRenderer.send("veil:new-workspace", name),
  switchWorkspace: (workspaceId) => ipcRenderer.send("veil:switch-workspace", workspaceId),
  toggleSplit: () => ipcRenderer.send("veil:toggle-split"),
  setFocusedPane: (index) => ipcRenderer.send("veil:set-focused-pane", index),
  toggleChrome: () => ipcRenderer.send("veil:toggle-chrome"),
  closeGlance: () => ipcRenderer.send("veil:close-glance"),
  promoteGlance: () => ipcRenderer.send("veil:promote-glance"),
  openOmnibox: () => ipcRenderer.send("veil:omnibox-open"),
  closeOmnibox: () => ipcRenderer.send("veil:omnibox-close"),

  // main -> renderer
  onState: (callback) => ipcRenderer.on("veil:state", (_e, state) => callback(state)),
  onFocusOmnibox: (callback) => ipcRenderer.on("veil:focus-omnibox", () => callback())
});
