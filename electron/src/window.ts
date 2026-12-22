import { app, BrowserWindow, shell } from "electron";
import path from "node:path";
import { updateFocus } from "./focus.js";
import { APP_ORIGIN, getSystemLang } from "./protocol.js";
import { removeActivity } from "./discord.js";

const MIN_WIDTH = 800; // フロントエンドがPC表示になる最小サイズ 50rem
const MIN_HEIGHT = MIN_WIDTH / 2;

export function createBrowserWindow(
  targetPath: string,
  options: {
    maximized?: boolean;
    width?: number;
    height?: number;
  } = {}
): BrowserWindow {
  console.log(`opening: ${targetPath}`);

  const win = new BrowserWindow({
    title: "Falling Nikochan",
    width: options.width ?? MIN_WIDTH,
    height: options.height ?? MIN_HEIGHT,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(path.dirname(import.meta.dirname), "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.setMenuBarVisibility(false);
  // win.webContents.openDevTools();

  if (options.maximized) {
    win.maximize();
  }

  const appOrigin = app.isPackaged ? APP_ORIGIN : "http://localhost:3000";
  if (!app.isPackaged && targetPath == "/") {
    targetPath = `/${getSystemLang()}`;
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (`${parsed.protocol}//${parsed.host}` === appOrigin) {
        let childWin: BrowserWindow;
        if (win.isMaximized()) {
          childWin = createBrowserWindow(url, { maximized: true });
        } else {
          const [width, height] = win.getContentSize();
          childWin = createBrowserWindow(url, { width, height });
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
    removeActivity(win);
  });

  void win.loadURL(new URL(targetPath, appOrigin).toString());

  return win;
}
