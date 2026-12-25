import { BaseWindow, ipcMain, WebContents, WebContentsView } from "electron";

let lastFocusedWebContents: WebContents | null = null;

export function registerFocusHandlers() {
  ipcMain.handle("focus:is-last-focused-window", (event) => {
    return (
      lastFocusedWebContents !== null && lastFocusedWebContents === event.sender
    );
  });
}

export function clearFocusIfMatch(wc: WebContents): void {
  if (lastFocusedWebContents === wc) {
    updateFocus(null);
  }
}

export function updateFocus(wc: WebContents | null): void {
  if (lastFocusedWebContents !== wc) {
    lastFocusedWebContents = wc;
    console.log(`Focus changed: ${wc ? `webview-${wc.id}` : "none"}`);
    for (const w of BaseWindow.getAllWindows()) {
      if (!w.isDestroyed()) {
        for (const view of w.contentView.children) {
          if (
            view instanceof WebContentsView &&
            !view.webContents.isDestroyed()
          ) {
            view.webContents.send("focus:last-focused-window-changed");
          }
        }
      }
    }
  }
}
