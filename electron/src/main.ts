import { app, BaseWindow, dialog, ipcMain, Menu, protocol } from "electron";
import net from "node:net";
import path from "node:path";
import {
  connectDRPCClient,
  disconnectDRPCClient,
  registerDiscordHandlers,
} from "./discord.js";
import { registerFocusHandlers } from "./focus.js";
import { registerChartFileHandlers } from "./chartFile.js";
import { APP_SCHEME, getSystemLang, registerAppProtocol } from "./protocol.js";
import { closeWebView, createBaseWindow } from "./window.js";
import { registerWebRequestHandlers } from "./webRequest.js";
import { registerDialogHandlers } from "./dialog.js";

const WINDOWS_PIPE_NAME =
  "\\\\.\\pipe\\io.github.na_trium_144.falling-nikochan";
const DEEP_LINK_SCHEME = "nikochan";

function parseDeepLink(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== `${DEEP_LINK_SCHEME}:`) {
      return null;
    }
    const cid = parsed.hostname || parsed.pathname.replace(/^\/+/, "").split("/")[0];
    return `/share/${cid}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

function findDeepLinkInArgv(argv: string[]): string | null {
  for (const arg of argv) {
    const targetPath = parseDeepLink(arg);
    if (targetPath !== null) {
      return targetPath;
    }
  }
  return null;
}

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

  let pendingDeepLinkPath = findDeepLinkInArgv(process.argv);

  const openTargetInNewWindow = (targetPath: string) => {
    const win = createBaseWindow(targetPath, { maximized: true });
    win.focus();
  };

  app.on("open-url", (event, url) => {
    event.preventDefault();
    const targetPath = parseDeepLink(url);
    if (!targetPath) {
      return;
    }
    if (app.isReady()) {
      openTargetInNewWindow(targetPath);
    } else {
      pendingDeepLinkPath = targetPath;
    }
  });

  app.on("second-instance", (_event, commandLine) => {
    // 2回起動された場合、ディープリンクがあればそのページ、なければトップを新しいウィンドウで開く
    const targetPath = findDeepLinkInArgv(commandLine) ?? "/";
    if (app.isReady()) {
      openTargetInNewWindow(targetPath);
    } else if (targetPath !== "/") {
      pendingDeepLinkPath = targetPath;
    }
  });

  app.whenReady().then(() => {
    if (process.defaultApp) {
      if (process.argv.length >= 2) {
        app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME, process.execPath, [
          path.resolve(process.argv[1]),
        ]);
      }
    } else {
      app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME);
    }

    Menu.setApplicationMenu(null);

    registerAppProtocol();

    registerDiscordHandlers();
    connectDRPCClient();

    registerFocusHandlers();
    registerChartFileHandlers();
    registerDialogHandlers();
    registerWebRequestHandlers();

    ipcMain.handle("close", (event) => {
      closeWebView(event.sender);
    });

    const initialPath = pendingDeepLinkPath ?? "/";
    pendingDeepLinkPath = null;
    createBaseWindow(initialPath, { maximized: true });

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
