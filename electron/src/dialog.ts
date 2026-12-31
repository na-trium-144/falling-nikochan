import { dialog, ipcMain } from "electron";
import * as v from "valibot";
import {
  OpenFileArgsSchema,
  SaveFileAsArgsSchema,
} from "@falling-nikochan/chart";
import { getWindowForWebContents } from "./window.js";
import path from "node:path";
import fsPromises from "node:fs/promises";

/*
generic file open/save handler.
used for anything other than chart file.
*/

export function registerDialogHandlers(): void {
  ipcMain.handle("dialog:open", async (event, rawArgs: unknown) => {
    const args = v.parse(OpenFileArgsSchema(), rawArgs);
    const win = getWindowForWebContents(event.sender);
    const options: Electron.OpenDialogOptions = {
      properties: ["openFile"],
      filters: [
        { name: args.typeName, extensions: args.extensions },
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
    return {
      canceled: false as const,
      fileName: path.basename(resolvedPath),
      data: new Uint8Array(data),
    };
  });

  ipcMain.handle("dialog:save-as", async (event, rawArgs: unknown) => {
    const args = v.parse(SaveFileAsArgsSchema(), rawArgs);
    const win = getWindowForWebContents(event.sender);
    const options: Electron.SaveDialogOptions = {
      defaultPath: sanitizeFileName(args.defaultFileName),
      filters: [
        { name: args.typeName, extensions: args.extensions },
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
    await fsPromises.writeFile(resolvedPath, bytes);
    return {
      canceled: false as const,
      fileName: path.basename(resolvedPath),
    };
  });
}

export function sanitizeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
}
