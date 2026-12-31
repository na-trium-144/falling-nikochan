import { dialog, ipcMain, WebContents } from "electron";
import * as v from "valibot";
import {
  DropChartFileIpcArgsSchema,
  SaveChartFileArgsSchema,
  SaveChartFileAsArgsSchema,
} from "@falling-nikochan/chart";
import crypto from "node:crypto";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";
import { getWindowForWebContents } from "./window.js";
import { sanitizeFileName } from "./dialog.js";

interface WatchState {
  filePath: string;
  dirPath: string;
  fileName: string;
  watcher: fs.FSWatcher;
  lastHash: string | null;
  debounceTimer: ReturnType<typeof setTimeout> | null;
}

const watchMap = new Map<WebContents, WatchState>();
const activeFileMap = new Map<WebContents, string>();
const pendingFileMap = new Map<WebContents, string>();
const initialFileMap = new Map<WebContents, string>();

function hashBytes(data: Uint8Array): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

async function readFileHash(filePath: string): Promise<string | null> {
  try {
    const data = await fsPromises.readFile(filePath);
    return hashBytes(data);
  } catch {
    return null;
  }
}

function stopWatcher(wc: WebContents): void {
  const state = watchMap.get(wc);
  if (!state) {
    return;
  }
  if (state.debounceTimer !== null) {
    clearTimeout(state.debounceTimer);
  }
  state.watcher.close();
  watchMap.delete(wc);
}

export function setInitialChartFile(wc: WebContents, filePath: string): void {
  initialFileMap.set(wc, path.resolve(filePath));
}

export function unwatchChartFile(wc: WebContents): void {
  stopWatcher(wc);
  activeFileMap.delete(wc);
  pendingFileMap.delete(wc);
  initialFileMap.delete(wc);
}

async function startWatching(
  wc: WebContents,
  filePath: string,
  initialData?: Uint8Array
): Promise<void> {
  stopWatcher(wc);
  if (wc.isDestroyed()) {
    return;
  }

  const resolvedPath = path.resolve(filePath);
  activeFileMap.set(wc, resolvedPath);

  const dirPath = path.dirname(resolvedPath);
  const fileName = path.basename(resolvedPath);
  const lastHash = initialData
    ? hashBytes(initialData)
    : await readFileHash(resolvedPath);

  if (wc.isDestroyed()) {
    return;
  }

  const state: WatchState = {
    filePath: resolvedPath,
    dirPath,
    fileName,
    watcher: null!,
    lastHash,
    debounceTimer: null,
  };

  // 親ディレクトリを監視することで、外部エディタのアトミック保存(一時ファイル作成→リネーム)にも対応する
  state.watcher = fs.watch(dirPath, (_eventType, changedFileName) => {
    if (
      changedFileName !== null &&
      changedFileName.toString() !== state.fileName
    ) {
      return;
    }
    if (state.debounceTimer !== null) {
      clearTimeout(state.debounceTimer);
    }
    state.debounceTimer = setTimeout(() => {
      state.debounceTimer = null;
      void (async () => {
        if (wc.isDestroyed() || watchMap.get(wc) !== state) {
          return;
        }
        let data: Buffer;
        try {
          data = await fsPromises.readFile(state.filePath);
        } catch {
          return;
        }
        if (wc.isDestroyed() || watchMap.get(wc) !== state) {
          return;
        }
        const newHash = hashBytes(data);
        if (state.lastHash !== null && newHash === state.lastHash) {
          return;
        }
        state.lastHash = newHash;
        wc.send("chart-file:changed", {
          fileName: state.fileName,
          data: new Uint8Array(data),
        });
      })();
    }, 200);
  });

  state.watcher.on("error", (err) => {
    console.error("Chart file watcher error:", err);
  });

  watchMap.set(wc, state);
}

export function registerChartFileHandlers(): void {
  ipcMain.handle("chart-file:open", async (event) => {
    const win = getWindowForWebContents(event.sender);
    const options: Electron.OpenDialogOptions = {
      properties: ["openFile"],
      filters: [
        {
          name: "Falling Nikochan Chart",
          extensions: ["lua", "yml", "mpk", "bin", "txt"],
        },
        { name: "All Files", extensions: ["*"] },
      ],
    };
    const result = await (win
      ? dialog.showOpenDialog(win, options)
      : dialog.showOpenDialog(options));
    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true as const };
    }
    const resolvedPath = path.resolve(result.filePaths[0]);
    const data = await fsPromises.readFile(resolvedPath);
    initialFileMap.delete(event.sender);
    pendingFileMap.set(event.sender, resolvedPath);
    return {
      canceled: false as const,
      fileName: path.basename(resolvedPath),
      data: new Uint8Array(data),
    };
  });

  ipcMain.handle("chart-file:open-initial", async (event) => {
    const filePath = initialFileMap.get(event.sender);
    if (!filePath) {
      return { ok: false as const };
    }
    try {
      const data = await fsPromises.readFile(filePath);
      pendingFileMap.set(event.sender, filePath);
      return {
        ok: true as const,
        fileName: path.basename(filePath),
        data: new Uint8Array(data),
      };
    } catch {
      return { ok: false as const };
    }
  });

  ipcMain.handle("chart-file:drop", async (event, rawFilePath: unknown) => {
    const filePath = v.parse(DropChartFileIpcArgsSchema(), rawFilePath);
    if (!filePath) {
      return { ok: false as const };
    }
    const resolvedPath = path.resolve(filePath);
    const data = await fsPromises.readFile(resolvedPath);
    initialFileMap.delete(event.sender);
    pendingFileMap.set(event.sender, resolvedPath);
    return {
      ok: true as const,
      fileName: path.basename(resolvedPath),
      data: new Uint8Array(data),
    };
  });

  ipcMain.handle("chart-file:save-as", async (event, rawArgs: unknown) => {
    const args = v.parse(SaveChartFileAsArgsSchema(), rawArgs);
    const win = getWindowForWebContents(event.sender);
    const options: Electron.SaveDialogOptions = {
      defaultPath: sanitizeFileName(args.defaultFileName),
      filters: [
        { name: "Falling Nikochan Chart", extensions: ["fn.lua"] },
        { name: "All Files", extensions: ["*"] },
      ],
    };
    const result = await (win
      ? dialog.showSaveDialog(win, options)
      : dialog.showSaveDialog(options));
    if (result.canceled || !result.filePath) {
      return { canceled: true as const };
    }
    const bytes = Buffer.from(args.data);
    const resolvedPath = path.resolve(result.filePath);
    initialFileMap.delete(event.sender);
    pendingFileMap.delete(event.sender);
    const existing = watchMap.get(event.sender);
    if (existing && existing.filePath === resolvedPath) {
      existing.lastHash = hashBytes(bytes);
    }
    await fsPromises.writeFile(resolvedPath, bytes);
    if (!existing || existing.filePath !== resolvedPath) {
      await startWatching(event.sender, resolvedPath, bytes);
    }
    return {
      canceled: false as const,
      fileName: path.basename(resolvedPath),
    };
  });

  ipcMain.handle("chart-file:save", async (event, rawData: unknown) => {
    const data = v.parse(SaveChartFileArgsSchema(), rawData);
    const activePath = activeFileMap.get(event.sender);
    if (!activePath) {
      throw new Error("No chart file is currently open");
    }
    const bytes = Buffer.from(data);
    const existing = watchMap.get(event.sender);
    if (existing && existing.filePath === activePath) {
      existing.lastHash = hashBytes(bytes);
    }
    await fsPromises.writeFile(activePath, bytes);
    if (!existing || existing.filePath !== activePath) {
      await startWatching(event.sender, activePath, bytes);
    }
    return {
      fileName: path.basename(activePath),
    };
  });

  ipcMain.handle("chart-file:watch", async (event) => {
    const targetPath =
      pendingFileMap.get(event.sender) ?? activeFileMap.get(event.sender);
    pendingFileMap.delete(event.sender);
    if (targetPath) {
      await startWatching(event.sender, targetPath);
    }
  });

  ipcMain.handle("chart-file:unwatch", (event) => {
    unwatchChartFile(event.sender);
  });
}
