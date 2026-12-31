// eslint-disable-next-line @typescript-eslint/no-require-imports
const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  isElectron: true,
  close: () => ipcRenderer.invoke("close"),
  setDiscordPresence: (args) =>
    ipcRenderer.invoke("discord:set-discord-presence", args),
  clearDiscordPresence: () =>
    ipcRenderer.invoke("discord:clear-discord-presence"),
  isLastFocusedWindow: () => ipcRenderer.invoke("focus:is-last-focused-window"),
  onLastFocusedWindowChanged: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("focus:last-focused-window-changed", listener);
    return () => {
      ipcRenderer.removeListener("focus:last-focused-window-changed", listener);
    };
  },
  openFile: (args) => ipcRenderer.invoke("dialog:open", args),
  saveFileAs: (args) => ipcRenderer.invoke("dialog:save-as", args),
  openChartFile: () => ipcRenderer.invoke("chart-file:open"),
  openInitialChartFile: () => ipcRenderer.invoke("chart-file:open-initial"),
  dropChartFile: (file) =>
    ipcRenderer.invoke("chart-file:drop", webUtils.getPathForFile(file)),
  saveChartFileAs: (args) => ipcRenderer.invoke("chart-file:save-as", args),
  saveChartFile: (data) => ipcRenderer.invoke("chart-file:save", data),
  watchChartFile: () => ipcRenderer.invoke("chart-file:watch"),
  unwatchChartFile: () => ipcRenderer.invoke("chart-file:unwatch"),
  onChartFileChanged: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("chart-file:changed", listener);
    return () => {
      ipcRenderer.removeListener("chart-file:changed", listener);
    };
  },
});
