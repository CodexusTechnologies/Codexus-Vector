// Safe bridge between the desktop shell and the editor.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('codexusDesktop', {
  platform: process.platform,
  version: () => ipcRenderer.invoke('codexus:version'),
  onCommand: (cb) => ipcRenderer.on('codexus:command', (_e, id) => cb(id)),
  onOpenFile: (cb) => ipcRenderer.on('codexus:open-file', (_e, payload) => cb(payload))
});
