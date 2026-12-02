// Gives the setup page a tiny, safe API (no Node.js access).
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cairoSetup', {
    get: () => ipcRenderer.invoke('setup:get'),
    retry: () => ipcRenderer.invoke('setup:retry'),
    openLogs: () => ipcRenderer.invoke('setup:logs'),
    openNetwork: () => ipcRenderer.invoke('setup:network'),
    onStatus: fn => ipcRenderer.on('setup:status', (e, s) => fn(s)),
    onLine: fn => ipcRenderer.on('setup:line', (e, l) => fn(l))
});
