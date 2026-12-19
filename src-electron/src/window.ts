import { app, BrowserWindow, shell } from "electron";
import fs from "node:fs";
import path from "node:path";
import type { DRPCState } from "./discord.js";
import { clearFocusIfMatch, updateFocus } from "./focus.js";
import { APP_ORIGIN } from "./protocol.js";

const MIN_WIDTH = 800; // フロントエンドがPC表示になる最小サイズ 50rem
const MIN_HEIGHT = MIN_WIDTH / 2;

export function useDevServer(): boolean {
  return !app.isPackaged && process.env.ELECTRON_USE_OUT !== "1";
}

export function getAppOrigin(): string {
  return useDevServer()
    ? process.env.ELECTRON_DEV_URL || "http://localhost:3000"
    : APP_ORIGIN;
}

function getWindowIconPath(): string | undefined {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, "icon.png")
    : path.resolve(
        import.meta.dirname,
        "../../frontend/public/assets/app-icon-512-transparent.png"
      );
  return fs.existsSync(iconPath) ? iconPath : undefined;
}

function createBrowserWindow(
  targetUrl: string,
  drpcState: DRPCState,
  options: {
    maximized?: boolean;
    width?: number;
    height?: number;
  } = {}
): BrowserWindow {
  console.log(`opening: ${targetUrl}`);

  const win = new BrowserWindow({
    title: "Falling Nikochan",
    width: options.width ?? MIN_WIDTH,
    height: options.height ?? MIN_HEIGHT,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(import.meta.dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.setMenuBarVisibility(false);

  if (options.maximized) {
    win.maximize();
  }

  const appOrigin = getAppOrigin();

  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (`${parsed.protocol}//${parsed.host}` === appOrigin) {
        let childWin: BrowserWindow;
        if (win.isMaximized()) {
          childWin = createBrowserWindow(url, drpcState, { maximized: true });
        } else {
          const [width, height] = win.getContentSize();
          childWin = createBrowserWindow(url, drpcState, { width, height });
        }
        updateFocus(childWin);
      } else if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        void shell.openExternal(url);
      }
    } catch {
      // ignore invalid URLs
    }
    return { action: "deny" };
  });

  win.on("focus", () => {
    updateFocus(win);
  });

  win.on("closed", () => {
    clearFocusIfMatch(win);
    drpcState.removeActivity(win);
  });

  void win.loadURL(targetUrl);

  return win;
}

export function newWindow(drpcState: DRPCState): BrowserWindow {
  const appOrigin = getAppOrigin();
  if (useDevServer()) {
    const osLocale = app.getLocale();
    const targetPath = osLocale.startsWith("ja") ? "/ja" : "/en";
    return createBrowserWindow(`${appOrigin}${targetPath}`, drpcState, {
      maximized: true,
    });
  }
  return createBrowserWindow(`${appOrigin}/`, drpcState, { maximized: true });
}
