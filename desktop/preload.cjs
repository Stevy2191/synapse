// Only for the app's own small pages (setup, test). Synapse itself gets nothing extra.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  saveAddress: a => ipcRenderer.invoke('save-address', a),
  info: () => ipcRenderer.invoke('info'),
});
