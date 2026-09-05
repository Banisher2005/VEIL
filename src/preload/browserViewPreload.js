const { contextBridge, ipcRenderer } = require("electron");

// Expose veil bridge to every BrowserView tab context
contextBridge.exposeInMainWorld("veil", {
  openGlance:    (url) => ipcRenderer.send("veil:open-glance-url", url),
  newTabWithUrl: (url) => ipcRenderer.send("veil:new-tab-with-url", url),
  navigate:      (url) => ipcRenderer.send("veil:navigate", url),
  getSettings:   ()    => ipcRenderer.invoke("veil:get-settings"),
});
