const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('electron', {
  saveFiles: () => ipcRenderer.invoke('save-files'),
  readData: (translator, tag, model) => ipcRenderer.invoke('read-data', translator, tag, model)
});
