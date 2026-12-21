import { app, BrowserWindow, ipcMain, Menu, protocol } from "electron";
import {
  connectDRPCClient,
  disconnectDRPCClient,
  registerDiscordHandlers,
} from "./discord.js";
import { registerFocusHandlers, updateFocus } from "./focus.js";
import { APP_SCHEME, registerAppProtocol } from "./protocol.js";
import { createBrowserWindow } from "./window.js";
import { registerWebRequestHandlers } from "./webRequest.js";

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: false,
      codeCache: true,
    },
  },
]);

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    // 2回起動された場合、新しいウィンドウを作る
    const win = createBrowserWindow("/", { maximized: true });
    win.focus();
    updateFocus(win);
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);

    registerAppProtocol();

    registerDiscordHandlers();
    connectDRPCClient();

    registerFocusHandlers();

    registerWebRequestHandlers();

    ipcMain.handle("close", (event) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      win?.close();
    });

    const win = createBrowserWindow("/", { maximized: true });
    updateFocus(win);

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        const activatedWin = createBrowserWindow("/", { maximized: true });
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
    disconnectDRPCClient();
  });
}
