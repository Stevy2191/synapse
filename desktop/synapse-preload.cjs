// For the Synapse window: Electron has no prompt() ("Link address:", "Name of the new folder:" …), so the
// app shows its own small window for it. Nothing else is added to the page.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.executeInMainWorld({
  func: ask => { window.prompt = (message, value) => ask(String(message ?? ''), String(value ?? '')); },
  args: [(message, value) => ipcRenderer.sendSync('prompt', message, value)],
});
