const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  listSources: () => ipcRenderer.invoke("list-sources"),
  setCapture: opts => ipcRenderer.invoke("set-capture", opts),
  recStart: () => ipcRenderer.invoke("rec-start"),
  recChunk: buf => ipcRenderer.invoke("rec-chunk", buf),
  recStop: () => ipcRenderer.invoke("rec-stop"),
  recList: () => ipcRenderer.invoke("rec-list"),
  recSave: id => ipcRenderer.invoke("rec-save", id),
  recDelete: id => ipcRenderer.invoke("rec-delete", id),
  showInFolder: p => ipcRenderer.invoke("show-in-folder", p),
});
