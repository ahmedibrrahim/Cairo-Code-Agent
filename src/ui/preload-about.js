// Gives the Help & About page a tiny, safe API (no Node.js access).
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cairoAbout', {
    get: () => ipcRenderer.invoke('about:get'),
    open: what => ipcRenderer.invoke('about:open', what)   // 'playground' | 'online' | 'logs' | 'tools' | 'updates'
});
