// eslint-disable-next-line @typescript-eslint/no-require-imports
const { contextBridge, ipcRenderer } = require("electron");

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
});
