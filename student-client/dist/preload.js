"use strict";

// src/preload.ts
var import_electron = require("electron");
import_electron.contextBridge.exposeInMainWorld("electronAPI", {
  // Daemon control
  startProtection: (sessionKey) => import_electron.ipcRenderer.invoke("daemon:start-protection", sessionKey),
  stopProtection: () => import_electron.ipcRenderer.invoke("daemon:stop-protection"),
  getDaemonStatus: () => import_electron.ipcRenderer.invoke("daemon:get-status"),
  // Config
  getBackendUrl: () => import_electron.ipcRenderer.invoke("app:get-backend-url"),
  requestFullscreen: () => import_electron.ipcRenderer.invoke("app:request-fullscreen"),
  closeApp: () => import_electron.ipcRenderer.invoke("app:close"),
  // Daemon push events (one-way: Main → Renderer)
  onDaemonEvent: (callback) => {
    import_electron.ipcRenderer.on("daemon:event", (_evt, data) => callback(data));
    return () => import_electron.ipcRenderer.removeAllListeners("daemon:event");
  },
  onDaemonStatus: (callback) => {
    import_electron.ipcRenderer.on("daemon:status", (_evt, data) => callback(data));
    return () => import_electron.ipcRenderer.removeAllListeners("daemon:status");
  },
  // Backend commands from server (one-way: Main → Renderer via socket)
  onServerCommand: (callback) => {
    import_electron.ipcRenderer.on("server:command", (_evt, data) => callback(data));
    return () => import_electron.ipcRenderer.removeAllListeners("server:command");
  },
  // Soft sensor: report focus events from renderer
  reportFocusEvent: (type) => import_electron.ipcRenderer.send("renderer:focus-event", { type, timestamp: Date.now() })
});
