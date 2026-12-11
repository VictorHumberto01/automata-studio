const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  isElectron: true,
  platform: process.platform,
  openFile: () => ipcRenderer.invoke("file:open"),
  saveFile: (opts) => ipcRenderer.invoke("file:save", opts),
  setTheme: (opts) => ipcRenderer.invoke("theme:set", opts),
  takeSession: () => ipcRenderer.invoke("session:take"),
  putSession: (docs) => ipcRenderer.send("session:put", docs),
  otherDocs: () => ipcRenderer.invoke("session:others"),
  setJflap: (opts) => ipcRenderer.invoke("jflap:set", opts),
  jflapOpen: (doc) => ipcRenderer.invoke("jflap:open", doc),
  setMenus: (menus) => ipcRenderer.send("menus:set", menus),
  windowControl: (action) => ipcRenderer.send("window:control", action),
  onMenu: (cb) => {
    const listener = (_e, channel) => cb(channel);
    ipcRenderer.on("menu", listener);
    return () => ipcRenderer.removeListener("menu", listener);
  },
});
