import { app, BaseWindow, shell, WebContents, WebContentsView } from "electron";
import path, { join } from "node:path";
import { removeActivity } from "./discord.js";
import { setInitialChartFile, unwatchChartFile } from "./chartFile.js";
import { clearFocusIfMatch, updateFocus } from "./focus.js";
import { APP_ORIGIN, frontendRootPath, getSystemLang } from "./protocol.js";

const MIN_WIDTH = 768; // フロントエンドがPC表示になる最小サイズ 48rem
const MIN_HEIGHT = MIN_WIDTH / 2;

const webViewMap = new Map<
  WebContents,
  { win: BaseWindow; view: WebContentsView }
>();

function getAppOrigin(): string {
  return app.isPackaged ? APP_ORIGIN : "http://localhost:3000";
}

function getTopWebView(win: BaseWindow): WebContentsView | null {
  const children = win.contentView.children;
  for (let i = children.length - 1; i >= 0; i--) {
    const child = children[i];
    if (child instanceof WebContentsView) {
      return child;
    }
  }
  return null;
}

function updateWebViewBounds(win: BaseWindow): void {
  if (win.isDestroyed()) {
    return;
  }
  const [width, height] = win.getContentSize();
  for (const child of win.contentView.children) {
    if (child instanceof WebContentsView) {
      child.setBounds({ x: 0, y: 0, width, height });
    }
  }
}

function activateTopWebView(win: BaseWindow): void {
  if (win.isDestroyed()) {
    return;
  }
  const topView = getTopWebView(win);
  if (topView) {
    topView.setVisible(true);
    updateWebViewBounds(win);
    if (!topView.webContents.isDestroyed()) {
      topView.webContents.focus();
      updateFocus(topView.webContents);
    }
  } else {
    win.close();
  }
}

function createWebView(
  win: BaseWindow,
  targetPath: string,
  initialChartFilePath?: string
): WebContentsView {
  const appOrigin = getAppOrigin();
  if (!app.isPackaged && targetPath === "/") {
    targetPath = `/${getSystemLang()}/standalone`;
  }
  console.log(`opening: ${targetPath}`);

  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(path.dirname(import.meta.dirname), "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  const wc = view.webContents;
  webViewMap.set(wc, { win, view });
  if (initialChartFilePath) {
    setInitialChartFile(wc, initialChartFilePath);
  }

  wc.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (`${parsed.protocol}//${parsed.host}` === appOrigin) {
        addWebView(win, url);
      } else if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        void shell.openExternal(url);
      }
    } catch {
      // ignore invalid URLs
    }
    return { action: "deny" };
  });

  wc.on("destroyed", () => {
    const entry = webViewMap.get(wc);
    webViewMap.delete(wc);
    removeActivity(wc);
    unwatchChartFile(wc);
    if (entry && !entry.win.isDestroyed()) {
      entry.win.contentView.removeChildView(entry.view);
      activateTopWebView(entry.win);
    }
    clearFocusIfMatch(wc);
  });

  void wc.loadURL(new URL(targetPath, appOrigin).toString());

  if (!app.isPackaged) {
    wc.openDevTools();
  }

  return view;
}

function addWebView(
  win: BaseWindow,
  targetPath: string,
  initialChartFilePath?: string
): WebContentsView {
  const prevTop = getTopWebView(win);
  if (prevTop) {
    prevTop.setVisible(false);
  }

  const view = createWebView(win, targetPath, initialChartFilePath);
  win.contentView.addChildView(view);
  updateWebViewBounds(win);
  view.setVisible(true);
  view.webContents.focus();
  updateFocus(view.webContents);

  return view;
}

export function getWindowForWebContents(
  wc: WebContents
): BaseWindow | undefined {
  return webViewMap.get(wc)?.win;
}

export function closeWebView(wc: WebContents): void {
  const entry = webViewMap.get(wc);
  if (!entry) {
    return;
  }
  const { win, view } = entry;
  webViewMap.delete(wc);

  if (!win.isDestroyed()) {
    win.contentView.removeChildView(view);
    activateTopWebView(win);
  }
  if (!wc.isDestroyed()) {
    wc.close();
  }
}

export function createBaseWindow(
  targetPath: string,
  options: {
    maximized?: boolean;
    width?: number;
    height?: number;
    initialChartFilePath?: string;
  } = {}
): BaseWindow {
  const win = new BaseWindow({
    title: "Falling Nikochan",
    width: options.width ?? MIN_WIDTH,
    height: options.height ?? MIN_HEIGHT,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    autoHideMenuBar: true,
    icon:
      process.platform === "linux"
        ? join(frontendRootPath(), "assets", "app-icon-256-transparent.png")
        : undefined,
  });

  win.setMenuBarVisibility(false);

  if (options.maximized) {
    win.maximize();
  }

  win.on("resize", () => {
    updateWebViewBounds(win);
  });

  win.on("focus", () => {
    if (win.isDestroyed()) {
      return;
    }
    const topView = getTopWebView(win);
    if (topView && !topView.webContents.isDestroyed()) {
      topView.webContents.focus();
      updateFocus(topView.webContents);
    }
  });

  win.on("closed", () => {
    for (const [wc, entry] of [...webViewMap.entries()]) {
      if (entry.win === win && !wc.isDestroyed()) {
        wc.close();
      }
    }
  });

  addWebView(win, targetPath, options.initialChartFilePath);

  return win;
}
