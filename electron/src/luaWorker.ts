import fnCommandsLib from "fn-commands?raw";
import { decode } from "@msgpack/msgpack";
import koffi from "koffi";
import fs from "node:fs";
import path from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import * as v from "valibot";
import {
  LevelFreezeSchema15,
  LuaExecOptions,
  LuaExecResult,
  StepSchema,
  stepZero,
} from "@falling-nikochan/chart";

const LUA_TNIL = 0;
const LUA_TTABLE = 5;
const LUA_MASKCOUNT = 8;

koffi.opaque("lua_State");
koffi.opaque("lua_Debug");
const LuaCFunctionProto = koffi.proto("int lua_CFunction(lua_State *L)");
const LuaCFunctionPtr = koffi.pointer(LuaCFunctionProto);
const LuaHookProto = koffi.proto("void lua_Hook(lua_State *L, lua_Debug *ar)");
const LuaHookPtr = koffi.pointer(LuaHookProto);

interface LuaApi {
  luaL_newstate: () => unknown;
  lua_close: (L: unknown) => void;
  openLibs: (L: unknown) => void;
  luaL_loadbufferx: (
    L: unknown,
    buff: Buffer,
    sz: number,
    name: string,
    mode: string | null
  ) => number;
  lua_pcallk: (
    L: unknown,
    nargs: number,
    nresults: number,
    errfunc: number,
    ctx: number,
    k: unknown
  ) => number;
  luaL_traceback: (
    L: unknown,
    L1: unknown,
    msg: string | null,
    level: number
  ) => void;
  lua_gettop: (L: unknown) => number;
  lua_settop: (L: unknown, idx: number) => void;
  lua_pushvalue: (L: unknown, idx: number) => void;
  lua_type: (L: unknown, idx: number) => number;
  lua_tolstring_str: (L: unknown, idx: number, len: unknown) => string | null;
  lua_tolstring_bin: (L: unknown, idx: number, len: [number]) => unknown;
  luaL_tolstring: (L: unknown, idx: number, len: unknown) => string | null;
  lua_pushboolean: (L: unknown, b: number) => void;
  lua_pushstring: (L: unknown, s: string) => void;
  lua_pushcclosure: (L: unknown, fn: unknown, n: number) => void;
  lua_error: (L: unknown) => number;
  lua_getglobal: (L: unknown, name: string) => number;
  lua_setglobal: (L: unknown, name: string) => void;
  lua_getfield: (L: unknown, idx: number, k: string) => number;
  lua_setfield: (L: unknown, idx: number, k: string) => void;
  lua_sethook: (L: unknown, func: unknown, mask: number, count: number) => void;
}

const { luaDir } = workerData as { luaDir: string };

let cachedApi: LuaApi | null | undefined = undefined;
let cachedMessagePackLua: string | null | undefined = undefined;

function findLuaLibraryPath(): string | null {
  if (!fs.existsSync(luaDir)) {
    return null;
  }
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(luaDir, { withFileTypes: true });
  } catch {
    return null;
  }
  const files = entries
    .filter((e) => e.isFile() || e.isSymbolicLink())
    .map((e) => e.name);

  let patterns: RegExp[];
  if (process.platform === "win32") {
    patterns = [/^lua5\d+\.dll$/i, /^lua.*\.dll$/i];
  } else if (process.platform === "linux") {
    patterns = [/^liblua5\.?\d*\.so(?:\.\d+)*$/, /^liblua.*\.so(?:\.\d+)*$/];
  } else if (process.platform === "darwin") {
    patterns = [/^liblua.*\.dylib$/];
  } else {
    return null;
  }

  for (const pattern of patterns) {
    const matched = files.filter((f) => pattern.test(f)).sort();
    if (matched.length > 0) {
      return path.join(luaDir, matched[0]);
    }
  }
  return null;
}

function loadMessagePackLua(): string {
  if (cachedMessagePackLua !== undefined) {
    if (cachedMessagePackLua === null) {
      throw new Error("MessagePack.lua not found in lua directory");
    }
    return cachedMessagePackLua;
  }
  const mpPath = path.join(luaDir, "MessagePack.lua");
  if (!fs.existsSync(mpPath)) {
    cachedMessagePackLua = null;
    throw new Error("MessagePack.lua not found in lua directory");
  }
  cachedMessagePackLua = fs.readFileSync(mpPath, "utf8");
  return cachedMessagePackLua;
}

function loadLuaApi(): LuaApi {
  if (cachedApi !== undefined) {
    if (cachedApi === null) {
      throw new Error("Native Lua library not found");
    }
    return cachedApi;
  }

  const libPath = findLuaLibraryPath();
  if (!libPath) {
    cachedApi = null;
    throw new Error("Native Lua library not found");
  }

  const lib = koffi.load(libPath);

  let openLibs: (L: unknown) => void;
  try {
    // Lua 5.5+: luaL_openlibs is a macro for luaL_openselectedlibs(L, ~0, 0)
    const luaL_openselectedlibs = lib.func(
      "void luaL_openselectedlibs(lua_State *L, int load, int preload)"
    );
    openLibs = (L: unknown) => luaL_openselectedlibs(L, -1, 0);
  } catch {
    const luaL_openlibs = lib.func("void luaL_openlibs(lua_State *L)");
    openLibs = (L: unknown) => luaL_openlibs(L);
  }

  const pushCClosureRaw = lib.func(
    "void lua_pushcclosure(lua_State *L, lua_CFunction *fn, int n)"
  );
  const setHookRaw = lib.func(
    "void lua_sethook(lua_State *L, lua_Hook *func, int mask, int count)"
  );

  cachedApi = {
    luaL_newstate: lib.func("lua_State *luaL_newstate()"),
    lua_close: lib.func("void lua_close(lua_State *L)"),
    openLibs,
    luaL_loadbufferx: lib.func(
      "int luaL_loadbufferx(lua_State *L, const uint8_t *buff, size_t sz, const char *name, const char *mode)"
    ),
    lua_pcallk: lib.func(
      "int lua_pcallk(lua_State *L, int nargs, int nresults, int errfunc, intptr_t ctx, void *k)"
    ),
    luaL_traceback: lib.func(
      "void luaL_traceback(lua_State *L, lua_State *L1, const char *msg, int level)"
    ),
    lua_gettop: lib.func("int lua_gettop(lua_State *L)"),
    lua_settop: lib.func("void lua_settop(lua_State *L, int idx)"),
    lua_pushvalue: lib.func("void lua_pushvalue(lua_State *L, int idx)"),
    lua_type: lib.func("int lua_type(lua_State *L, int idx)"),
    lua_tolstring_str: lib.func(
      "const char *lua_tolstring(lua_State *L, int idx, size_t *len)"
    ),
    lua_tolstring_bin: lib.func(
      "const void *lua_tolstring(lua_State *L, int idx, _Out_ size_t *len)"
    ),
    luaL_tolstring: lib.func(
      "const char *luaL_tolstring(lua_State *L, int idx, size_t *len)"
    ),
    lua_pushboolean: lib.func("void lua_pushboolean(lua_State *L, int b)"),
    lua_pushstring: lib.func(
      "void lua_pushstring(lua_State *L, const char *s)"
    ),
    lua_pushcclosure: pushCClosureRaw,
    lua_error: lib.func("int lua_error(lua_State *L)"),
    lua_getglobal: lib.func(
      "int lua_getglobal(lua_State *L, const char *name)"
    ),
    lua_setglobal: lib.func(
      "void lua_setglobal(lua_State *L, const char *name)"
    ),
    lua_getfield: lib.func(
      "int lua_getfield(lua_State *L, int idx, const char *k)"
    ),
    lua_setfield: lib.func(
      "void lua_setfield(lua_State *L, int idx, const char *k)"
    ),
    lua_sethook: setHookRaw,
  };

  return cachedApi;
}

function preprocessChartLua(code: string, options: LuaExecOptions): string {
  const lines = code.split("\n");
  const codeStatic: string[] = [];
  let levelBeginLn = 0;
  let isLevelCode = false;

  for (let ln = 0; ln < lines.length; ln++) {
    const lineStr = lines[ln];
    if (options.isChartFile && lineStr.includes("LEVEL_CODE_BEGIN")) {
      levelBeginLn = ln + 1;
      isLevelCode = true;
    }
    if (options.isChartFile && lineStr.includes("LEVEL_CODE_END")) {
      isLevelCode = false;
    }
    if (options.isChartFile && !isLevelCode) {
      codeStatic.push(lineStr);
      continue;
    }
    codeStatic.push(
      lineStr
        .replace(
          /^( *)Note\(( *-?[\d.]+ *(?:, *-?[\d.]+ *){2}(?:, *(?:true|false) *){1,2})\)( *)$/,
          `$1NoteStatic(${ln - levelBeginLn},$2)$3`
        )
        .replace(
          /^( *)Step\(( *[\d.]+ *, *[\d.]+ *)\)( *)$/,
          `$1StepStatic(${ln - levelBeginLn},$2)$3`
        )
        .replace(
          /^( *)Beat\(( *{[-\d.,{} ]+} *(?:, *[\d.]+ *){0,2})\)( *)$/,
          `$1BeatStatic(${ln - levelBeginLn},$2)$3`
        )
        .replace(
          /^( *)BPM\(( *[\d.]+ *)\)( *)$/,
          `$1BPMStatic(${ln - levelBeginLn},$2)$3`
        )
        .replace(
          /^( *)Accel\(( *-?[\d.]+ *)\)( *)$/,
          `$1AccelStatic(${ln - levelBeginLn},$2)$3`
        )
        .replace(
          /^( *)AccelBegin\(( *-?[\d.]+ *)\)( *)$/,
          `$1AccelBeginStatic(${ln - levelBeginLn},$2)$3`
        )
        .replace(
          /^( *)AccelEnd\(( *-?[\d.]+ *)\)( *)$/,
          `$1AccelEndStatic(${ln - levelBeginLn},$2)$3`
        )
    );
  }
  return codeStatic.join("\n");
}

function parseArrayOrEmpty(a: unknown): unknown[] {
  if (Array.isArray(a)) {
    return a;
  } else if (typeof a === "object" && a && Object.keys(a).length === 0) {
    return [];
  } else {
    throw new Error(`unexpected object: ${JSON.stringify(a)}`);
  }
}

function runLuaBuffer(
  api: LuaApi,
  L: unknown,
  source: string,
  chunkName: string,
  msghIdx: number,
  nresults: number
): void {
  const buf = Buffer.from(source, "utf8");
  const loadStatus = api.luaL_loadbufferx(L, buf, buf.length, chunkName, null);
  if (loadStatus !== 0) {
    const errMsg =
      api.lua_tolstring_str(L, -1, null) ?? "Unknown Lua load error";
    api.lua_settop(L, -2);
    throw new Error(errMsg);
  }
  const callStatus = api.lua_pcallk(L, 0, nresults, msghIdx, 0, null);
  if (callStatus !== 0) {
    const errMsg =
      api.lua_tolstring_str(L, -1, null) ?? "Unknown Lua runtime error";
    api.lua_settop(L, -2);
    throw new Error(errMsg);
  }
}

function registerLoadedModule(
  api: LuaApi,
  L: unknown,
  name: string,
  source: string,
  chunkName: string,
  msghIdx: number
): void {
  runLuaBuffer(api, L, source, chunkName, msghIdx, 1);
  if (api.lua_type(L, -1) === LUA_TNIL) {
    api.lua_settop(L, -2);
    api.lua_pushboolean(L, 1);
  }
  api.lua_getglobal(L, "package");
  if (api.lua_type(L, -1) === LUA_TTABLE) {
    api.lua_getfield(L, -1, "loaded");
    if (api.lua_type(L, -1) === LUA_TTABLE) {
      api.lua_pushvalue(L, -3);
      api.lua_setfield(L, -2, name);
    }
    api.lua_settop(L, -2);
  }
  api.lua_settop(L, -2);
  api.lua_settop(L, -2);
}

function execNativeLua(
  code: string,
  options: LuaExecOptions,
  abortView: Int32Array
): LuaExecResult {
  let result: LuaExecResult = {
    stdout: [],
    err: [],
    errorLine: null,
    levelFreezed: null,
    rawReturnValue: undefined,
    step: null,
  };

  let api: LuaApi;
  let mpLua: string;
  try {
    api = loadLuaApi();
    mpLua = loadMessagePackLua();
  } catch (e) {
    result.err = [e instanceof Error ? e.message : String(e)];
    return result;
  }

  const L = api.luaL_newstate();
  if (!L) {
    result.err = ["Failed to create Lua state"];
    return result;
  }

  const printCb = koffi.register((state: unknown) => {
    const n = api.lua_gettop(state);
    const parts: string[] = [];
    for (let i = 1; i <= n; i++) {
      const s = api.luaL_tolstring(state, i, null);
      parts.push(s ?? "nil");
      api.lua_settop(state, -2);
    }
    result.stdout.push(parts.join("\t"));
    return 0;
  }, LuaCFunctionPtr);

  const msghCb = koffi.register((state: unknown) => {
    const msg = api.lua_tolstring_str(state, 1, null);
    api.luaL_traceback(state, state, msg, 1);
    return 1;
  }, LuaCFunctionPtr);

  const hookCb = koffi.register((state: unknown) => {
    if (Atomics.load(abortView, 0) !== 0) {
      api.lua_pushstring(state, "Terminated");
      api.lua_error(state);
    }
  }, LuaHookPtr);

  try {
    api.openLibs(L);

    api.lua_pushcclosure(L, printCb, 0);
    api.lua_setglobal(L, "print");

    api.lua_sethook(L, hookCb, LUA_MASKCOUNT, 10000);

    // Keep message handler at stack index 1
    api.lua_pushcclosure(L, msghCb, 0);
    const msghIdx = api.lua_gettop(L);

    registerLoadedModule(
      api,
      L,
      "fn-commands",
      fnCommandsLib,
      "fn-commands.lua",
      msghIdx
    );
    registerLoadedModule(
      api,
      L,
      "MessagePack",
      mpLua,
      "MessagePack.lua",
      msghIdx
    );

    const processedCode = preprocessChartLua(code, options);
    runLuaBuffer(api, L, processedCode, "chart.lua", msghIdx, 1);
    if (options.needReturnValue) {
      api.lua_setglobal(L, "__fn_ret");
    } else {
      api.lua_settop(L, -2);
    }

    runLuaBuffer(
      api,
      L,
      'return require("MessagePack").pack({ fnState = _G.fnState, rawReturnValue = _G.__fn_ret })',
      "pack.lua",
      msghIdx,
      1
    );

    const lenOut: [number] = [0];
    const ptr = api.lua_tolstring_bin(L, -1, lenOut);
    const packed = koffi.decode(ptr, "uint8_t", lenOut[0]) as Uint8Array;
    api.lua_settop(L, -2);

    const decoded = decode(packed) as {
      fnState?: Record<string, unknown>;
      rawReturnValue?: unknown;
    };

    if (options.needReturnValue) {
      result.rawReturnValue = decoded.rawReturnValue;
    }

    const fnState = decoded.fnState;
    if (fnState && typeof fnState === "object") {
      result = {
        ...result,
        levelFreezed: v.parse(LevelFreezeSchema15(), {
          notes: parseArrayOrEmpty(fnState.notes),
          rest: parseArrayOrEmpty(fnState.rest),
          bpmChanges: parseArrayOrEmpty(fnState.bpmChanges),
          speedChanges: parseArrayOrEmpty(fnState.speedChanges),
          signature: parseArrayOrEmpty(fnState.signature),
        }),
        step: v.parse(StepSchema(), fnState.step),
      };
    }
  } catch (e) {
    const errStr = e instanceof Error ? e.message : String(e);
    result.err = errStr.split("\n");
    let firstErrorLine: number | null = null;
    result.err = result.err.map((s) => {
      const errorLineMatch = s.match(/\[string ".*"\]:(\d+):/);
      if (errorLineMatch !== null) {
        if (firstErrorLine === null) {
          firstErrorLine = Number(errorLineMatch[1]) - 1;
        }
        return s.replace(/\[string ".*"\]:(\d+):/, "$1:");
      }
      const errorLineMatchShort = s.match(/Error: (\d+):/);
      if (errorLineMatchShort !== null) {
        if (firstErrorLine === null) {
          firstErrorLine = Number(errorLineMatchShort[1]) - 1;
        }
      }
      return s;
    });
    result.errorLine = firstErrorLine;
  } finally {
    api.lua_sethook(L, null, 0, 0);
    koffi.unregister(hookCb);
    koffi.unregister(msghCb);
    koffi.unregister(printCb);
    api.lua_close(L);
  }

  if (result.levelFreezed) {
    if (result.levelFreezed.bpmChanges.length === 0) {
      result.levelFreezed.bpmChanges.push({
        bpm: 120,
        step: stepZero(),
        luaLine: null,
      });
    }
    if (result.levelFreezed.speedChanges.length === 0) {
      result.levelFreezed.speedChanges.push({
        bpm: 120,
        step: stepZero(),
        luaLine: null,
        interp: false,
      });
    }
    if (result.levelFreezed.signature.length === 0) {
      result.levelFreezed.signature.push({
        step: stepZero(),
        offset: stepZero(),
        bars: [[4, 4, 4, 4]],
        luaLine: null,
      });
    }
  }

  return result;
}

parentPort?.on(
  "message",
  (msg: {
    id: number;
    code: string;
    options: LuaExecOptions;
    abortBuffer: SharedArrayBuffer;
  }) => {
    const abortView = new Int32Array(msg.abortBuffer);
    const result = execNativeLua(msg.code, msg.options, abortView);
    parentPort?.postMessage({ id: msg.id, result });
  }
);
