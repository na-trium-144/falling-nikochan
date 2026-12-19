import { BrowserWindow } from "electron";

let lastFocusedWindow: BrowserWindow | null = null;

export function isLastFocusedWindow(win: BrowserWindow | null): boolean {
  return win !== null && lastFocusedWindow === win;
}

export function updateFocus(win: BrowserWindow | null): void {
  if (lastFocusedWindow !== win) {
    lastFocusedWindow = win;
    console.log(`Focus changed: ${win ? `window-${win.id}` : "none"}`);
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) {
        w.webContents.send("desktop:last-focused-window-changed");
      }
    }
  }
}

export function clearFocusIfMatch(win: BrowserWindow): void {
  if (lastFocusedWindow === win) {
    const remaining = BrowserWindow.getAllWindows().find(
      (w) => w !== win && !w.isDestroyed()
    );
    updateFocus(remaining ?? null);
  }
}
