import { app, BrowserWindow, ipcMain, Menu, protocol, session } from "electron";
import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { DRPCState, type DiscordPresencePayload } from "./discord.js";
import { isLastFocusedWindow, updateFocus } from "./focus.js";
import { APP_SCHEME, registerAppProtocol } from "./protocol.js";
import { newWindow, useDevServer } from "./window.js";

const PRODUCTION_BACKEND_PREFIX = "https://nikochan.utcode.net";

function resolveBackendPrefix(): string {
  if (app.isPackaged) {
    return PRODUCTION_BACKEND_PREFIX;
  }
  if (process.env.BACKEND_PREFIX) {
    return process.env.BACKEND_PREFIX;
  }
  const envPath = path.resolve(import.meta.dirname, "../../.env");
  if (fs.existsSync(envPath)) {
    const parsed = dotenv.parse(fs.readFileSync(envPath, "utf8"));
    if (parsed.BACKEND_PREFIX) {
      return parsed.BACKEND_PREFIX;
    }
  }
  return PRODUCTION_BACKEND_PREFIX;
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      codeCache: true,
    },
  },
]);

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  let drpcState: DRPCState | null = null;

  app.on("second-instance", () => {
    // 2回起動された場合、新しいウィンドウを作る
    if (drpcState) {
      const win = newWindow(drpcState);
      win.focus();
      updateFocus(win);
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);

    if (!useDevServer()) {
      registerAppProtocol();

      session.defaultSession.webRequest.onBeforeSendHeaders(
        {
          urls: [
            "*://*.youtube.com/*",
            "*://*.youtube-nocookie.com/*",
            "*://*.googlevideo.com/*",
          ],
        },
        (details, callback) => {
          details.requestHeaders["Referer"] = "https://localhost/"; // 任意の有効なHTTPS/HTTP URL
          callback({ requestHeaders: details.requestHeaders });
        }
      );
    }

    drpcState = new DRPCState(resolveBackendPrefix());

    ipcMain.handle("desktop:close", (event) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      win?.close();
    });

    ipcMain.handle(
      "desktop:set-discord-presence",
      (event, payload: DiscordPresencePayload) => {
        const win = BrowserWindow.fromWebContents(event.sender);
        if (!win || !drpcState) {
          return;
        }
        drpcState.updateActivity(win, payload);
      }
    );

    ipcMain.handle("desktop:clear-discord-presence", (event) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win || !drpcState) {
        return;
      }
      drpcState.clearActivity(win);
    });

    ipcMain.handle("desktop:is-last-focused-window", (event) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      return isLastFocusedWindow(win);
    });

    const win = newWindow(drpcState);
    updateFocus(win);

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0 && drpcState) {
        const activatedWin = newWindow(drpcState);
        updateFocus(activatedWin);
      }
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  app.on("will-quit", () => {
    void drpcState?.disconnect();
  });
}
