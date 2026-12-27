import { app, BaseWindow, dialog, ipcMain, Menu, protocol } from "electron";
import net from "node:net";
import {
  connectDRPCClient,
  disconnectDRPCClient,
  registerDiscordHandlers,
} from "./discord.js";
import { registerFocusHandlers } from "./focus.js";
import { registerChartFileHandlers } from "./chartFile.js";
import { registerLuaHandlers } from "./lua.js";
import { APP_SCHEME, getSystemLang, registerAppProtocol } from "./protocol.js";
import { closeWebView, createBaseWindow } from "./window.js";
import { registerWebRequestHandlers } from "./webRequest.js";

const WINDOWS_PIPE_NAME =
  "\\\\.\\pipe\\io.github.na-trium-144.falling-nikochan.electron";

/**
 * Windowsでは実行ファイル名が異なる場合にrequestSingleInstanceLockが効かないため、
 * 名前付きパイプを待ち受けて二重起動を検知する。
 */
function acquireWindowsNamedPipe(): Promise<{
  acquired: boolean;
  server?: net.Server;
}> {
  return new Promise((resolve) => {
    const server = net.createServer((socket) => {
      socket.end();
    });

    const onStartupError = (err: NodeJS.ErrnoException) => {
      if (err.code === "EADDRINUSE" || err.code === "EACCES") {
        resolve({ acquired: false });
      } else {
        console.error("Failed to listen on named pipe:", err);
        resolve({ acquired: true });
      }
    };

    server.once("error", onStartupError);
    server.once("listening", () => {
      server.off("error", onStartupError);
      server.on("error", (err) => {
        console.error("Named pipe error:", err);
      });
      resolve({ acquired: true, server });
    });

    server.listen(WINDOWS_PIPE_NAME);
  });
}

async function showAlreadyRunningDialog(): Promise<void> {
  await app.whenReady();
  const message =
    getSystemLang() === "ja"
      ? "Falling Nikochan はすでに起動しています。"
      : "Falling Nikochan is already running.";
  await dialog.showMessageBox({
    type: "info",
    title: "Falling Nikochan",
    message,
  });
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: app.isPackaged ? false : true,
      codeCache: true,
    },
  },
]);

async function start(): Promise<void> {
  const gotSingleInstanceLock = app.requestSingleInstanceLock();
  if (!gotSingleInstanceLock) {
    app.quit();
    return;
  }

  let pipeServer: net.Server | undefined;
  if (process.platform === "win32") {
    const { acquired, server } = await acquireWindowsNamedPipe();
    if (!acquired) {
      await showAlreadyRunningDialog();
      app.quit();
      return;
    }
    pipeServer = server;
  }

  app.on("second-instance", () => {
    // 2回起動された場合、新しいウィンドウを作る
    const win = createBaseWindow("/", { maximized: true });
    win.focus();
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);

    registerAppProtocol();

    registerDiscordHandlers();
    connectDRPCClient();

    registerFocusHandlers();
    registerChartFileHandlers();
    registerLuaHandlers();

    registerWebRequestHandlers();

    ipcMain.handle("close", (event) => {
      closeWebView(event.sender);
    });

    createBaseWindow("/", { maximized: true });

    app.on("activate", () => {
      if (BaseWindow.getAllWindows().length === 0) {
        createBaseWindow("/", { maximized: true });
      }
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  app.on("will-quit", () => {
    pipeServer?.close();
    disconnectDRPCClient();
  });
}

void start();
