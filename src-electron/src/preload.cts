import { contextBridge, ipcRenderer } from "electron";

interface DiscordPresenceArgs {
  details: string;
  isEditing: boolean;
  publicCid: string | null;
  ytid?: string | null;
}

contextBridge.exposeInMainWorld("electronAPI", {
  isElectron: true,
  close: (): Promise<void> => ipcRenderer.invoke("desktop:close"),
  setDiscordPresence: (args: DiscordPresenceArgs): Promise<void> =>
    ipcRenderer.invoke("desktop:set-discord-presence", args),
  clearDiscordPresence: (): Promise<void> =>
    ipcRenderer.invoke("desktop:clear-discord-presence"),
  isLastFocusedWindow: (): Promise<boolean> =>
    ipcRenderer.invoke("desktop:is-last-focused-window"),
  onLastFocusedWindowChanged: (callback: () => void): (() => void) => {
    const listener = () => callback();
    ipcRenderer.on("desktop:last-focused-window-changed", listener);
    return () => {
      ipcRenderer.removeListener(
        "desktop:last-focused-window-changed",
        listener
      );
    };
  },
});
