// Úzké rozhraní mezi izolovaným oknem a místními operacemi.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, value) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('pics', {
  list: (location) => ipcRenderer.invoke('viewer:list', location),
  openTarget: (target) => ipcRenderer.invoke('viewer:open-target', target),
  initialTarget: () => ipcRenderer.invoke('viewer:initial-target'),
  chooseTarget: (kind) => ipcRenderer.invoke('viewer:choose-target', kind),
  chooseOutput: (suggestion, format) => ipcRenderer.invoke('viewer:choose-output', suggestion, format),
  preview: (entry, options) => ipcRenderer.invoke('viewer:preview', entry, options),
  exportImage: (entry, filename, options) => ipcRenderer.invoke('viewer:export', entry, filename, options),
  exportBatch: (entries, directory, options) => ipcRenderer.invoke('viewer:batch', entries, directory, options),
  settings: () => ipcRenderer.invoke('viewer:settings'),
  defaultSettings: () => ipcRenderer.invoke('viewer:default-settings'),
  saveSettings: (patch) => ipcRenderer.invoke('viewer:save-settings', patch),
  appVersion: () => ipcRenderer.invoke('viewer:app-version'),
  quit: () => ipcRenderer.invoke('viewer:quit'),
  toggleFullscreen: () => ipcRenderer.invoke('viewer:fullscreen'),
  clipboard: (text) => ipcRenderer.invoke('viewer:clipboard', text),
  print: (bytes, mime, options) => ipcRenderer.invoke('viewer:print', bytes, mime, options),
  pathForFile: (file) => webUtils.getPathForFile(file),
  onOpenTarget: (callback) => subscribe('viewer:external-open', callback),
  onBatchProgress: (callback) => subscribe('viewer:batch-progress', callback),
});
