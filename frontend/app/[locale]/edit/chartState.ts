import * as Sentry from "@sentry/nextjs";
import {
  getPasswd,
  preferSavePasswd,
  setPasswd,
  unsetPasswd,
} from "@/common/passwdCache";
import {
  ChartEdit,
  emptyChart,
  validateChart,
  validateChartMin,
  ChartEditing,
  LuaExecutor,
  ChartUntil14,
  ChartUntil14Min,
  CurrentPasswd,
  Chart14Min,
  chartToLuaTableCode,
  findLuaLevelCode,
  Chart14Edit,
  convertToLatest,
  updateBpmTimeSec,
  updateBarNum,
  ChartSchema,
  CidSchema,
  InitNoteStyle,
  initNoteStyles,
  Level13Freeze,
} from "@falling-nikochan/chart";
import { useCallback, useEffect, useRef, useState } from "react";
import * as msgpack from "@msgpack/msgpack";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import saveAs from "file-saver";
import { isInsideFrame, isStandalone } from "@/common/pwaInstall";
import * as v from "valibot";
import fnCommandsPackageJson from "fn-commands/package.json";
import { captureAndWrap, fetchBackend } from "@/common/fetch";
import { markAsExpected } from "@/common/apiError";
import { removeRecent } from "@/common/recent";
import type Ace from "ace-builds";
import { isElectron } from "@/common/pwaInstall";

interface Props {
  onLoad: (cid: string) => void;
  locale: string;
  luaExecutor: LuaExecutor;
}

export type ChartAndState =
  | {
      chart: ChartEditing;
      state: "ok";
    }
  | {
      state:
        | undefined
        | "loading"
        | "passwdFailedSilent"
        | "passwdFailed"
        | "rateLimited"
        | Error;
    };
export type LoadState = ChartAndState["state"];
export class LocalLoadError {
  message: string;
  constructor(message: string) {
    this.message = message;
  }
}
export type LocalLoadState = undefined | "loading" | "ok" | LocalLoadError;
export type SaveState = undefined | "saving" | "ok" | Error;
export type LocalSaveState =
  undefined | "savingAs" | "savingOverwrite" | "ok" | Error;
const EditSessionSchema = () =>
  v.object({
    cid: v.optional(v.string()),
    currentPasswd: v.object({
      ph: v.nullable(v.string()),
      pbypass: v.nullable(v.string()),
    }),
    chart: ChartSchema(),
    convertedFrom: v.number(),
    currentLevelIndex: v.optional(v.number()),
    hasChange: v.boolean(),
    savePasswd: v.boolean(),
    undoManager: v.optional(v.array(v.unknown())),
  });
type EditSession = v.InferOutput<ReturnType<typeof EditSessionSchema>>;
export interface FetchChartOptions {
  isFirst?: boolean;
  bypass?: boolean;
  editPasswd: string;
  savePasswd: boolean;
}

async function compressBodyIfSupported(body: Uint8Array<ArrayBuffer>) {
  if ("CompressionStream" in window) {
    return {
      body: await new Response(
        new Blob([body])
          .stream()
          .pipeThrough(new window.CompressionStream("gzip"))
      ).blob(),
      encoding: "gzip",
    };
  } else {
    return { body, encoding: undefined };
  }
}
const encodeBase64Utf8 = (value: string) => {
  return btoa(
    Array.from(new TextEncoder().encode(value), (byte) =>
      String.fromCodePoint(byte)
    ).join("")
  );
};
const basicAuthorization = (passwd: string) =>
  `Nikochan-Basic ${encodeBase64Utf8(passwd)}`;
const chartAuthorization = (currentPasswd: CurrentPasswd) => {
  if (currentPasswd.pbypass) {
    return `Nikochan-Bypass ${currentPasswd.pbypass}`;
  }
  if (currentPasswd.ph) {
    return `Nikochan-Hash ${currentPasswd.ph}`;
  }
  return undefined;
};
const credentials = process.env.CROSS_ORIGIN_EDIT ? "include" : "same-origin";
const xCredentialsHeader: Record<string, string> = process.env.CROSS_ORIGIN_EDIT
  ? { "X-Credentials": "include" }
  : {};

export function useChartState(props: Props) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [_rerenderIndex, setRerenderIndex] = useState<number>(0);
  const rerender = useCallback(() => setRerenderIndex((i) => i + 1), []);

  const [chartState, setChartState] = useState<ChartAndState>({
    state: undefined,
  });
  useEffect(() => {
    if (chartState.state === "ok") {
      chartState.chart.on("rerender", rerender);
      return () => {
        chartState.chart.off("rerender", rerender);
      };
    }
  }, [chartState, rerender]);

  const aceSessionRef = useRef<(Ace.EditSession | null)[]>([]);

  const t = useTranslations("edit");
  const router = useRouter();

  const { onLoad, locale } = props;
  const onLoadRef = useRef<(cid: string) => void>(null!);
  onLoadRef.current = onLoad;

  const luaExecutorRef = useRef<LuaExecutor>(null!);
  luaExecutorRef.current = props.luaExecutor;

  const [savePasswd, setSavePasswd] = useState<boolean>(false);

  const [initNoteStyle, setInitNoteStyle_] = useState<InitNoteStyle>("free");
  const setInitNoteStyle = useCallback(
    (i: InitNoteStyle) => {
      if (chartState.state === "ok") {
        chartState.chart.resetInitNote(i);
      }
      setInitNoteStyle_(i);
      localStorage.setItem("initNoteStyle", i);
    },
    [chartState]
  );

  const fetchChart = useCallback(
    async (cid: string, options: FetchChartOptions) => {
      setChartState({ state: "loading" });
      setSavePasswd(options.savePasswd);

      const initialPasswd: CurrentPasswd = {
        ph: getPasswd(cid),
        pbypass: options.bypass ? "1" : null,
      };
      const result = await fetchBackend()
        .url(`/api/chartFile/${cid}`)
        .options({
          cache: "no-store",
          credentials,
        })
        .headers(xCredentialsHeader)
        .auth(
          options.editPasswd
            ? basicAuthorization(options.editPasswd)
            : (chartAuthorization(initialPasswd) ?? "")
        )
        .get()
        // passwdPrompt has unique handler for 401 and 429 messages
        .unauthorized(
          () =>
            ({
              state: options.isFirst ? "passwdFailedSilent" : "passwdFailed",
            }) as const
        )
        .error(429, () => ({ state: "rateLimited" }) as const)
        .badRequest(markAsExpected)
        .notFound(markAsExpected)
        .arrayBuffer(async (buf) => {
          const chartRes = msgpack.decode(buf) as ChartUntil14;
          let updatedPh: string | undefined = undefined;
          if (options.editPasswd) {
            updatedPh = await fetchBackend()
              .url(`/api/hashPasswd/${cid}`)
              .options({ credentials })
              .headers(xCredentialsHeader)
              .auth(basicAuthorization(options.editPasswd))
              .get()
              .badRequest((e) => {
                if (e.message === "noPasswd") {
                  // 譜面データにパスワードが設定されていない場合
                  return undefined;
                } else {
                  throw e;
                }
              })
              .notFound(markAsExpected)
              .text(); // エラーになったら続行できない。awaitで再送出
            if (updatedPh && options.savePasswd) {
              setPasswd(cid, updatedPh);
            }
          } else {
            /* パスワード保存のチェックが外れたときに保存済みパスワードを消す処理だが、PR#973でコメントアウトされている。
            issue#971:
              ある譜面に「パスワードを保存する」のチェックを外してパスワードを入力すると、
              すでにパスワードを保存済みの別の譜面を読み込んだ際に
              「パスワードを保存する」がオフ かつ 保存済みパスワードを使って譜面をロードした 状態になり、バグる
            (...つまりどういうこと?)
            */
            // unsetPasswd(cid);
          }

          // savePasswdがtrueでもfalseでもこのセッションではupdatePhを使う
          const finalPasswd: CurrentPasswd = {
            ...initialPasswd,
            ...(updatedPh ? { ph: updatedPh } : {}),
          };
          const chart = new ChartEditing(await validateChart(chartRes), {
            luaExecutorRef,
            locale,
            cid,
            currentPasswd: finalPasswd,
            convertedFrom: chartRes.ver,
          });
          return {
            chart,
            state: "ok" as const,
          };
        })
        .catch((e: unknown) => ({ state: captureAndWrap(e, { cid }) }));

      if (result.state === "ok") {
        onLoadRef.current(cid);
      }
      setChartState(result);
    },
    [locale]
  );

  const [saveState, setSaveState] = useState<SaveState>(undefined);
  const remoteSave = useCallback<() => Promise<void>>(async () => {
    if (chartState.state === "ok") {
      const onSave = async (cid: string) => {
        let currentPasswd = chartState.chart.currentPasswd;
        if (chartState.chart.changePasswd) {
          const updatedPh = await fetchBackend()
            .url(`/api/hashPasswd/${cid}`)
            .options({ credentials })
            .headers(xCredentialsHeader)
            .auth(basicAuthorization(chartState.chart.changePasswd))
            .get()
            .notFound(markAsExpected)
            .text();
          if (savePasswd) {
            setPasswd(cid, updatedPh);
          }
          currentPasswd = {
            ...currentPasswd,
            ph: updatedPh,
          };
        }
        if (!savePasswd) {
          unsetPasswd(cid);
        }
        chartState.chart.resetOnSave(cid, currentPasswd);
      };

      setSaveState("saving");
      const { body: requestBody, encoding } = await compressBodyIfSupported(
        msgpack.encode(chartState.chart.toObject())
      );
      const requestHeaders: Record<string, string> = {
        "Content-Type": "application/vnd.msgpack",
        ...(encoding ? { "Content-Encoding": encoding } : {}),
      };
      if (chartState.chart.cid === undefined) {
        await fetchBackend()
          .url(`/api/chartFile`)
          .headers(requestHeaders)
          .body(requestBody)
          .options({
            // no-cacheでも動作はするが、セキュリティのために保存しない
            cache: "no-store",
            credentials,
          })
          .headers(xCredentialsHeader)
          .post()
          .notFound(markAsExpected)
          .error(409, markAsExpected)
          .error(413, markAsExpected)
          .error(429, markAsExpected)
          .json(async (res) => {
            const resBody = v.parse(v.object({ cid: v.string() }), res);
            onLoadRef.current(resBody.cid);
            await onSave(resBody.cid);
            return "ok" as const;
          })
          .catch((e: unknown) => captureAndWrap(e))
          .then((result) => setSaveState(result));
      } else {
        await fetchBackend()
          .url(`/api/chartFile/${chartState.chart.cid}`)
          .headers(requestHeaders)
          .body(requestBody)
          .options({
            cache: "no-store",
            credentials,
          })
          .headers(xCredentialsHeader)
          .auth(chartAuthorization(chartState.chart.currentPasswd) ?? "")
          .put()
          .unauthorized(markAsExpected)
          .notFound(markAsExpected)
          .error(409, markAsExpected)
          .error(413, markAsExpected)
          .error(429, markAsExpected)
          .res(async () => {
            await onSave(chartState.chart.cid!);
            return "ok" as const;
          })
          .catch((e: unknown) =>
            captureAndWrap(e, { cid: chartState.chart.cid })
          )
          .then((result) => setSaveState(result));
      }
    } else {
      throw new Error("chart is empty");
    }
  }, [chartState, savePasswd]);

  const remoteDelete = useCallback<() => Promise<void>>(async () => {
    if (chartState.state === "ok" && chartState.chart.cid) {
      while (true) {
        // false positive TS7022: 'm' implicitly has type 'any' because it does not have a type annotation and is referenced directly or indirectly in its own initializer.
        const m: string | null = window.prompt(
          t("meta.confirmDelete", { cid: chartState.chart.cid })
        );
        if (m === null) {
          return;
        }
        if (m === chartState.chart.cid) {
          break;
        }
      }

      await fetchBackend()
        .url(`/api/chartFile/${chartState.chart.cid}`)
        .options({
          cache: "no-store",
          credentials,
        })
        .headers(xCredentialsHeader)
        .auth(chartAuthorization(chartState.chart.currentPasswd) ?? "")
        .delete()
        .unauthorized(() => undefined)
        .notFound(() => undefined)
        .error(429, () => undefined)
        .res(() => {
          removeRecent("edit", chartState.chart.cid!);
          if (isStandalone() || isInsideFrame()) {
            history.back();
          } else if (isElectron()) {
            window.electronAPI!.close();
          } else {
            window.close();
          }
        });
      // TODO: エラーの場合ユーザーにエラーメッセージを表示する?
    } else {
      throw new Error("chart is empty");
    }
  }, [chartState, t]);

  const [localFileName, setLocalFileName] = useState<string | null>(null);
  const [localFileFormat, setLocalFileFormat] = useState<
    "lua" | "yaml" | "msgpack" | null
  >(null);
  const localFileNameRef = useRef<string | null>(null);
  localFileNameRef.current = localFileName;

  const [localSaveState, setLocalSaveState] =
    useState<LocalSaveState>(undefined);
  const buildLocalSavePayload = useCallback(
    (format: "lua") => {
      if (chartState.state !== "ok") {
        return null;
      }
      let bytes: Uint8Array;
      let extension: string;
      switch (format) {
        // case "yml":
        //   extension = `fn${currentChartVer}.yml`;
        //   bytes = new TextEncoder().encode(
        //     YAML.stringify(chartState.chart.toMin(), { indentSeq: false })
        //   );
        //   break;
        case "lua": {
          extension = `fn.lua`;
          const code = chartToLuaTableCode(
            chartState.chart.toObject(),
            fnCommandsPackageJson.version.split(".").slice(0, 2).join(".")
          );
          bytes = new TextEncoder().encode(code);
          break;
        }
        default:
          format satisfies never;
          throw new Error(`invalid format ${format}`);
      }
      const filename = `${chartState.chart.cid}_${chartState.chart.meta.title}.${extension}`;
      return { bytes, filename };
    },
    [chartState]
  );

  const localSave = useCallback(
    (format: "lua") => {
      setLocalLoadState(undefined);
      const payload = buildLocalSavePayload(format);
      if (payload) {
        setLocalSaveState("savingOverwrite");
        saveAs(
          new Blob([payload.bytes as Uint8Array<ArrayBuffer>]),
          payload.filename
        );
        setLocalSaveState("ok");
        return payload.filename;
      } else {
        return "";
      }
    },
    [buildLocalSavePayload]
  );

  const localSaveAs = useCallback(
    async (format: "lua") => {
      setLocalLoadState(undefined);
      const payload = buildLocalSavePayload(format);
      if (!payload) {
        return "";
      }
      setLocalSaveState("savingAs");
      try {
        const res = await window.electronAPI!.saveChartFileAs({
          defaultFileName: payload.filename,
          data: payload.bytes,
        });
        if (res.canceled) {
          setLocalSaveState(undefined);
          return "";
        }
        setLocalFileName(res.fileName);
        setLocalFileFormat("lua");
        setLocalSaveState("ok");
        return res.fileName;
      } catch (e) {
        Sentry.captureException(e, { extra: { captured: "localSaveAs" } });
        setLocalSaveState(captureAndWrap(e));
        return "";
      }
    },
    [buildLocalSavePayload]
  );

  const localSaveOverwrite = useCallback(
    async (format: "lua") => {
      if (!localFileName || localFileFormat !== "lua") {
        return "";
      }
      setLocalLoadState(undefined);
      const payload = buildLocalSavePayload(format);
      if (!payload) {
        return "";
      }
      setLocalSaveState("savingOverwrite");
      try {
        const res = await window.electronAPI!.saveChartFile(payload.bytes);
        setLocalFileName(res.fileName);
        setLocalFileFormat("lua");
        setLocalSaveState("ok");
        return res.fileName;
      } catch (e) {
        Sentry.captureException(e, {
          extra: { captured: "localSaveOverwrite" },
        });
        setLocalSaveState(captureAndWrap(e));
        return "";
      }
    },
    [buildLocalSavePayload, localFileFormat, localFileName]
  );

  const [localLoadState, setLocalLoadState] =
    useState<LocalLoadState>(undefined);
  const parseChartBuffer = useCallback(
    async (buffer: ArrayBuffer) => {
      const validateAndExec = async (newChartMin: unknown) => {
        if (
          typeof newChartMin === "object" &&
          newChartMin &&
          "falling" in newChartMin &&
          newChartMin.falling === "nikochan" &&
          "ver" in newChartMin &&
          typeof newChartMin.ver === "number"
        ) {
          const originalVer = newChartMin.ver;
          try {
            newChartMin = await validateChartMin(
              newChartMin as ChartUntil14Min
            );
          } catch (e) {
            if (e instanceof v.ValiError) {
              console.error(e.issues);
              throw new LocalLoadError(
                e.issues.map((i) => i.message).join(", ")
              );
            } else {
              throw new LocalLoadError(String(e));
            }
          }
          const levelsFreezed: Level13Freeze[] = [];
          for (const l of (newChartMin as Chart14Min).lua) {
            try {
              const { levelFreezed } = await luaExecutorRef.current.exec(
                l.join("\n"),
                -1,
                { catchError: false, needReturnValue: false }
              );
              const { bpm, speed } = updateBpmTimeSec(
                levelFreezed!.bpmChanges,
                levelFreezed!.speedChanges
              );
              const signature = updateBarNum(levelFreezed!.signature);
              levelsFreezed.push({
                ...levelFreezed!,
                bpmChanges: bpm,
                speedChanges: speed!,
                signature,
              });
            } catch (e) {
              throw new LocalLoadError(String(e));
            }
          }
          return {
            originalVer,
            newChart: await convertToLatest({
              ...(newChartMin as Chart14Min),
              changePasswd: null,
              published: false,
              levelsFreeze: levelsFreezed,
            } satisfies Chart14Edit),
          };
        } else {
          throw new Error("invalid chart format");
        }
      };

      const YAML = await import("yaml");
      try {
        return {
          ...(await validateAndExec(
            YAML.parse(new TextDecoder().decode(buffer))
          )),
          format: "yaml" as const,
        };
      } catch (e1) {
        console.log("yaml deserialize failed:", e1);
        try {
          return {
            ...(await validateAndExec(msgpack.decode(buffer))),
            format: "msgpack" as const,
          };
        } catch (e2) {
          console.log("msgpack deserialize failed:", e2);
          try {
            const rawCode = new TextDecoder().decode(buffer);
            const luaResult = await luaExecutorRef.current.exec(rawCode, -1, {
              catchError: true,
              needReturnValue: true,
              isChartFile: true,
            });
            if (luaResult.err.length > 0) {
              throw new LocalLoadError(luaResult.err.join(", "));
            }
            console.log("lua rawReturnValue:", luaResult.rawReturnValue);
            return {
              originalVer: (luaResult.rawReturnValue as ChartEdit).ver,
              newChart: await validateChart({
                ...(luaResult.rawReturnValue as ChartEdit),
                lua: findLuaLevelCode(rawCode),
                locale,
              }),
              format: "lua" as const,
            };
          } catch (e3: unknown) {
            console.log("lua execution failed:", e3);

            if (e3 instanceof v.ValiError) {
              console.error(e3.issues);
              // eslint-disable-next-line no-ex-assign
              e3 = new LocalLoadError(
                e3.issues.map((i) => i.message).join(", ")
              );
            }

            if (e1 instanceof LocalLoadError) {
              throw e1;
            } else if (e2 instanceof LocalLoadError) {
              throw e2;
            } else if (e3 instanceof LocalLoadError) {
              throw e3;
            } else {
              // いずれにおいてもvalidation以前のエラー → たぶんnikochanのファイルではない
              throw new LocalLoadError("");
            }
          }
        }
      }
    },
    [locale]
  );

  const applyLoadedChart = useCallback(
    (result: Awaited<ReturnType<typeof parseChartBuffer>>) => {
      try {
        setChartState({
          chart: new ChartEditing(result.newChart, {
            luaExecutorRef,
            locale,
            cid: chartState.state === "ok" ? chartState.chart.cid : undefined,
            currentPasswd:
              chartState.state === "ok"
                ? chartState.chart.currentPasswd
                : undefined,
            convertedFrom: result.originalVer,
          }),
          state: "ok",
        });
        setLocalLoadState("ok");
        return true;
      } catch (e) {
        // ここでエラーが出るのはバグ、でも失敗したことは伝えなければならない
        Sentry.captureException(e, { extra: { captured: "localLoadState" } });
        setLocalLoadState(new LocalLoadError(String(e)));
        return false;
      }
    },
    [chartState, locale]
  );

  const localLoad = useCallback(
    async (buffer: ArrayBuffer, fileName?: string) => {
      setLocalLoadState("loading");
      setLocalSaveState(undefined);
      let result: Awaited<ReturnType<typeof parseChartBuffer>>;
      try {
        result = await parseChartBuffer(buffer);
      } catch (e) {
        setLocalLoadState(
          e instanceof LocalLoadError ? e : new LocalLoadError(String(e))
        );
        return;
      }

      if (confirm(t("meta.confirmLoad"))) {
        if (applyLoadedChart(result)) {
          if (fileName) {
            setLocalFileName(fileName);
            setLocalFileFormat(result.format);
            void window.electronAPI?.watchChartFile();
          } else if (isElectron()) {
            setLocalFileName(null);
            setLocalFileFormat(null);
            void window.electronAPI?.unwatchChartFile();
          }
        }
        return;
      }
      return setLocalLoadState(undefined);
    },
    [applyLoadedChart, parseChartBuffer, t]
  );

  const localOpenElectron = useCallback(async () => {
    const res = await window.electronAPI!.openChartFile();
    if (res.canceled) {
      return;
    }
    const buffer = new Uint8Array(res.data).buffer;
    await localLoad(buffer, res.fileName);
  }, [localLoad]);

  const localDropElectron = useCallback(
    async (file: File) => {
      const res = await window.electronAPI!.dropChartFile(file);
      if (res.ok) {
        const buffer = new Uint8Array(res.data).buffer;
        await localLoad(buffer, res.fileName);
      } else {
        const buffer = await file.arrayBuffer();
        await localLoad(buffer);
      }
    },
    [localLoad]
  );

  const reloadExternalChart = useCallback(
    async (buffer: ArrayBuffer) => {
      setLocalLoadState("loading");
      setLocalSaveState(undefined);
      try {
        const result = await parseChartBuffer(buffer);
        if (applyLoadedChart(result)) {
          setLocalFileFormat(result.format);
        }
      } catch (e) {
        setLocalLoadState(
          e instanceof LocalLoadError ? e : new LocalLoadError(String(e))
        );
      }
    },
    [applyLoadedChart, parseChartBuffer]
  );

  const isConfirmingReloadRef = useRef(false);
  const initialFileLoadingRef = useRef(false);
  const pendingReloadRef = useRef<{
    fileName: string;
    data: Uint8Array;
  } | null>(null);

  const loadInitialElectronFile = useCallback(async () => {
    setChartState({ state: "loading" });
    try {
      const res = await window.electronAPI!.openInitialChartFile();
      if (!res.ok) {
        router.push(`/${locale}/main/edit`);
        return;
      }
      const buffer = new Uint8Array(res.data).buffer;
      const result = await parseChartBuffer(buffer);
      if (applyLoadedChart(result)) {
        setLocalFileName(res.fileName);
        setLocalFileFormat(result.format);
        void window.electronAPI?.watchChartFile();
        onLoadRef.current("file");
      } else {
        setChartState({
          state: new Error(t("meta.loadFail")),
        });
      }
    } catch (e) {
      if (e instanceof LocalLoadError) {
        setChartState({
          state: new Error(
            e.message
              ? `${t("meta.loadFail")}: ${e.message}`
              : t("meta.loadFail")
          ),
        });
      } else {
        setChartState({
          state: e instanceof Error ? e : new Error(String(e)),
        });
      }
    }
  }, [applyLoadedChart, locale, parseChartBuffer, router, t]);

  useEffect(() => {
    if (!isElectron()) {
      return;
    }
    const processChanged = async (payload: {
      fileName: string;
      data: Uint8Array;
    }) => {
      if (!localFileNameRef.current) {
        return;
      }
      if (isConfirmingReloadRef.current) {
        pendingReloadRef.current = payload;
        return;
      }
      isConfirmingReloadRef.current = true;
      try {
        const confirmed = confirm(
          t("meta.confirmExternalReload", { fileName: payload.fileName })
        );
        const latestPayload = pendingReloadRef.current ?? payload;
        pendingReloadRef.current = null;
        if (confirmed) {
          const buffer = new Uint8Array(latestPayload.data).buffer;
          await reloadExternalChart(buffer);
        }
      } finally {
        isConfirmingReloadRef.current = false;
      }
    };
    const unsubscribe = window.electronAPI!.onChartFileChanged((payload) => {
      void processChanged(payload);
    });
    return () => {
      unsubscribe();
      void window.electronAPI!.unwatchChartFile();
    };
  }, [reloadExternalChart, t]);

  useEffect(() => {
    if (chartState.state !== undefined) {
      // setChartStateと同時に削除するとreactのstrict modeの2回実行によりset前に消えてしまう
      sessionStorage.removeItem("editSession");
    } else {
      const params = new URLSearchParams(window.location.search);
      const cid = params.get("cid");
      if (sessionStorage.getItem("editSession")) {
        try {
          const data = v.parse(
            EditSessionSchema(),
            JSON.parse(sessionStorage.getItem("editSession")!)
          );
          if (data.cid === cid || (data.cid === undefined && cid === "new")) {
            setChartState({
              chart: new ChartEditing(data.chart, {
                luaExecutorRef,
                cid: data.cid,
                currentPasswd: data.currentPasswd,
                convertedFrom: data.convertedFrom,
                currentLevelIndex: data.currentLevelIndex,
                hasChange: data.hasChange,
                locale,
                undoManager: data.undoManager,
              }),
              state: "ok",
            });
            setSavePasswd(data.savePasswd);
            // onLoadRef.current();
            return;
          }
        } catch (e) {
          console.error(
            `Error parsing edit session from sessionStorage:`,
            v.isValiError(e) ? v.flatten(e.issues) : e
          );
        }
      }

      const savePasswd = preferSavePasswd() || getPasswd(cid ?? "") !== null;
      setSavePasswd(savePasswd);

      if (cid === "new") {
        let initNoteStyle = localStorage.getItem("initNoteStyle");
        if (
          !(initNoteStyles as readonly (string | null)[]).includes(
            initNoteStyle
          )
        ) {
          initNoteStyle = "free";
        }
        setInitNoteStyle_(initNoteStyle as InitNoteStyle);
        setChartState({
          chart: new ChartEditing(
            emptyChart(locale, initNoteStyle as InitNoteStyle),
            {
              luaExecutorRef,
              locale,
              cid: undefined,
              currentPasswd: undefined,
            }
          ),
          state: "ok",
        });
        onLoadRef.current("new");
      } else if (cid === "file" && isElectron()) {
        if (!initialFileLoadingRef.current) {
          initialFileLoadingRef.current = true;
          void loadInitialElectronFile();
        }
      } else if (cid && v.safeParse(CidSchema(), cid).success) {
        void fetchChart(cid, { isFirst: true, editPasswd: "", savePasswd });
      } else {
        router.push(`/${locale}/main/edit`);
      }
    }
  }, [
    fetchChart,
    loadInitialElectronFile,
    t,
    locale,
    router,
    chartState,
    savePasswd,
  ]);

  // PWAでテストプレイを押した場合に編集中の譜面データをsessionStorageに退避
  const saveEditSession = useCallback(() => {
    if (chartState.state === "ok") {
      sessionStorage.setItem(
        "editSession",
        JSON.stringify({
          cid: chartState.chart.cid,
          currentPasswd: chartState.chart.currentPasswd,
          chart: chartState.chart.toObject(),
          convertedFrom: chartState.chart.convertedFrom,
          currentLevelIndex: chartState.chart.currentLevelIndex,
          hasChange: chartState.chart.hasChange,
          savePasswd: !!savePasswd,
          undoManager: aceSessionRef.current.map((s) =>
            s?.getUndoManager().toJSON()
          ),
        } satisfies EditSession)
      );
    }
  }, [chartState, savePasswd]);

  useEffect(() => {
    if (chartState.state === "ok") {
      const resetStates = () => {
        setSaveState(undefined);
        setLocalSaveState(undefined);
        setLocalLoadState(undefined);
      };
      chartState.chart.on("change", resetStates);
      return () => {
        chartState.chart.off("change", resetStates);
      };
    }
  }, [chartState]);

  return {
    chart: chartState.state === "ok" ? chartState.chart : undefined,
    loadStatus: chartState.state,
    fetchChart,
    saveEditSession,
    savePasswd,
    setSavePasswd,
    saveState,
    remoteSave,
    remoteDelete,
    localSaveState,
    localSave,
    localSaveAs,
    localSaveOverwrite,
    localOpenElectron,
    localDropElectron,
    localFileName,
    canOverwriteLocal: localFileName !== null && localFileFormat === "lua",
    localLoadState,
    localLoad,
    aceSessionRef,
    initNoteStyle,
    setInitNoteStyle,
  };
}
