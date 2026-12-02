// Gives the Network Settings page a tiny, safe API (no Node.js access).
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cairoNetwork', {
    get: () => ipcRenderer.invoke('network:get'),
    save: proxy => ipcRenderer.invoke('network:save', proxy),
    test: () => ipcRenderer.invoke('network:test')
});
