import { app, ipcMain } from "electron";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { LuaExecOptions, LuaExecResult } from "@falling-nikochan/chart";

interface ActiveExec {
  id: number;
  abortView: Int32Array;
  resolve: (result: LuaExecResult) => void;
}

let worker: Worker | null = null;
let nextExecId = 1;
let activeExec: ActiveExec | null = null;
let terminateTimer: ReturnType<typeof setTimeout> | null = null;

function getLuaDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, "lua")
    : path.join(app.getAppPath(), "lua");
}

function clearTerminateTimer(): void {
  if (terminateTimer !== null) {
    clearTimeout(terminateTimer);
    terminateTimer = null;
  }
}

function ensureWorker(): Worker {
  if (worker !== null) {
    return worker;
  }
  const workerPath = path.join(import.meta.dirname, "luaWorker.bundle.cjs");
  const w = new Worker(workerPath, {
    workerData: { luaDir: getLuaDir() },
  });
  w.on("message", (msg: { id: number; result: LuaExecResult }) => {
    clearTerminateTimer();
    if (activeExec && activeExec.id === msg.id) {
      const exec = activeExec;
      activeExec = null;
      exec.resolve(msg.result);
    }
  });
  w.on("error", (err) => {
    clearTerminateTimer();
    if (worker === w) {
      worker = null;
    }
    if (activeExec) {
      const exec = activeExec;
      activeExec = null;
      exec.resolve({
        stdout: [],
        err: [err instanceof Error ? err.message : String(err)],
        errorLine: null,
        levelFreezed: null,
        rawReturnValue: undefined,
        step: null,
      });
    }
  });
  w.on("exit", (code) => {
    clearTerminateTimer();
    if (worker === w) {
      worker = null;
    }
    if (activeExec) {
      const exec = activeExec;
      activeExec = null;
      exec.resolve({
        stdout: [],
        err: [code === 0 ? "Terminated" : `Worker exited with code ${code}`],
        errorLine: null,
        levelFreezed: null,
        rawReturnValue: undefined,
        step: null,
      });
    }
  });
  worker = w;
  return w;
}

export function abortNativeLua(): void {
  if (!activeExec) {
    return;
  }
  const exec = activeExec;
  activeExec = null;
  Atomics.store(exec.abortView, 0, 1);
  exec.resolve({
    stdout: [],
    err: ["Terminated"],
    errorLine: null,
    levelFreezed: null,
    rawReturnValue: undefined,
    step: null,
  });

  clearTerminateTimer();
  const targetWorker = worker;
  if (targetWorker) {
    terminateTimer = setTimeout(() => {
      terminateTimer = null;
      if (worker === targetWorker) {
        worker = null;
        void targetWorker.terminate();
      }
    }, 500);
  }
}

export function execNativeLua(
  code: string,
  options: LuaExecOptions
): Promise<LuaExecResult> {
  abortNativeLua();

  // 前の実行がsethook終了待ちで残っている場合は強制終了して新しいworkerを使う
  if (terminateTimer !== null && worker !== null) {
    clearTerminateTimer();
    const oldWorker = worker;
    worker = null;
    void oldWorker.terminate();
  }

  const w = ensureWorker();
  const id = nextExecId++;
  const abortBuffer = new SharedArrayBuffer(4);
  const abortView = new Int32Array(abortBuffer);

  return new Promise<LuaExecResult>((resolve) => {
    activeExec = { id, abortView, resolve };
    w.postMessage({ id, code, options, abortBuffer });
  });
}

export function registerLuaHandlers(): void {
  ipcMain.handle(
    "lua:exec",
    (_event, args: { code: string; options: LuaExecOptions }) =>
      execNativeLua(args.code, args.options)
  );
  ipcMain.handle("lua:abort", () => abortNativeLua());
}
