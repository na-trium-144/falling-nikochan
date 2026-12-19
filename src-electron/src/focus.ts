import { BrowserWindow, ipcMain } from "electron";

let lastFocusedWindow: BrowserWindow | null = null;

export function registerFocusHandlers() {
  ipcMain.handle("focus:is-last-focused-window", (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return win !== null && lastFocusedWindow === win;
  });
}

export function updateFocus(win: BrowserWindow | null): void {
  if (lastFocusedWindow !== win) {
    lastFocusedWindow = win;
    console.log(`Focus changed: ${win ? `window-${win.id}` : "none"}`);
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) {
        w.webContents.send("focus:last-focused-window-changed");
      }
    }
  }
}
