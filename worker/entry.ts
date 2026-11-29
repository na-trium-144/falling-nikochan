import { Context, Hono } from "hono";
import { handle } from "hono/service-worker";
import {
  Bindings,
  fetchError,
  notFound,
  onError,
  redirectApp,
  ResponseOK,
  shareApp,
  methodNotAllowed,
} from "@falling-nikochan/route";
import { locales } from "@falling-nikochan/i18n/staticMin.js";
import { TarFileType, TarReader } from "@gera2ld/tarjs";
import cfBeaconHtml from "./beacon.html?raw";
import { getMimeType, mimes } from "hono/utils/mime";
import { structuredLogger } from "@hono/structured-logger";
import { HTTPException } from "hono/http-exception";
import { ContentfulStatusCode } from "hono/utils/http-status";

const e: Bindings = {
  MONGODB_URI: "",
  IS_SERVICE_WORKER: "1",
};

// なぜconsoleが無い?
declare const self: ServiceWorkerGlobalScope & { console: Console };

function safeClone(a: unknown): unknown {
  if (a instanceof Error) {
    // structuredClone(error) は残りのプロパティをクローンせず、JSON.stringify(error) はmessageなどをクローンしないので、明示的に全プロパティのcloneをする
    return {
      name: a.name,
      message: a.message,
      stack: a.stack,
      ...Object.fromEntries(
        Object.entries(a).map(([k, v]) => [k, safeClone(v)])
      ),
    };
  } else {
    try {
      return structuredClone(a);
    } catch {
      try {
        return JSON.parse(JSON.stringify(a));
      } catch {
        return String(a);
      }
    }
  }
}
function transferConsole(level: string, args: unknown[]) {
  const safeArgs = args.map(safeClone);
  self.clients.matchAll().then((clients) => {
    clients.forEach((client) => {
      client.postMessage({ type: "console", level: "log", args: safeArgs });
    });
  });
}

const originalConsole = self.console;
self.console = {
  ...originalConsole,
  log: (...args: unknown[]) => {
    originalConsole.log(...args);
    transferConsole("log", args);
  },
  error: (...args: unknown[]) => {
    originalConsole.error(...args);
    transferConsole("error", args);
  },
  warn: (...args: unknown[]) => {
    originalConsole.warn(...args);
    transferConsole("warn", args);
  },
  info: (...args: unknown[]) => {
    originalConsole.info(...args);
    transferConsole("info", args);
  },
  debug: (...args: unknown[]) => {
    originalConsole.debug(...args);
    transferConsole("debug", args);
  },
};

// assetsを保存する
// cacheの中身の仕様を変更したときにはcacheの名前を変える
const mainCacheName = "main3";
const tmpCacheName = "tmp3";
const mainCache = () => caches.open(mainCacheName);
const tmpCache = () => caches.open(tmpCacheName);
// 設定など
const configCacheName = "config";
const configCache = () => caches.open(configCacheName);

async function clearOldCaches() {
  await caches.keys().then((keys) =>
    Promise.all(
      keys
        .filter(
          (k) =>
            // pwaInstall.tsxにもキャッシュを削除する処理があるので、ここを編集する場合はそちらも確認
            ![mainCacheName, tmpCacheName, configCacheName].includes(k) &&
            !k.startsWith("brief") // used in @/common/briefCache
        )
        .map((k) => caches.delete(k))
    )
  );
}

/**
 * urlのoriginは無視し、pathnameは正規化し、searchはそのまま使用
 */
async function fetchStatic(_e: any, url: URL): Promise<Response> {
  const cache = await mainCache();
  let pathname = url.pathname;
  if (pathname.endsWith("/")) {
    pathname = pathname.slice(0, -1);
  }
  if (pathname.endsWith(".html")) {
    pathname = pathname.slice(0, -5);
  }
  pathname = pathname.replaceAll("[", "%5B").replaceAll("]", "%5D");
  let res = await cache.match(pathname + url.search);
  if (res) {
    return res;
  } else {
    res satisfies undefined;
    // 通常は全部cacheに入っているはずなのでここに来ることはほぼない
    // console.warn(`${url} is not in cache`);
    // ASSET_PREFIXへのリクエストが4xxの場合(通信エラー以外)はoriginで再試行
    for (const origin of [process.env.ASSET_PREFIX, self.origin]) {
      if (origin) {
        res = await fetch(
          (process.env.ASSET_PREFIX || self.origin) + url.pathname + url.search
        ).catch(fetchError(e));
        if (res.ok) {
          const returnRes = returnBody(res.body, res.headers);
          await (
            await mainCache()
          ).put(pathname + url.search, returnRes.clone());
          return returnRes;
        }
      }
    }
    // res is not ok and not undefined here
    throw new HTTPException(res!.status as ContentfulStatusCode, {
      cause: res,
    });
  }
}
async function fetchStaticWithThrow(_e: any, url: URL): Promise<ResponseOK> {
  const res = await fetchStatic(_e, url);
  if (res.ok) {
    return res as ResponseOK;
  } else {
    throw new Error(`failed to fetch ${url} (${res.status})`, { cause: res });
  }
}

// serviceWorkerからクライアントに返すため、cache-controlを削除したresponseを作成
function returnBody(
  body: string | ReadableStream | null,
  headers: Headers,
  status?: number
) {
  return new Response(body, {
    headers: {
      ...(headers.has("Content-Type") && {
        "Content-Type": headers.get("Content-Type")!,
      }),
      "Cache-Control": "no-store",
    },
    status,
  });
}

// Determine Content-Type from a file path
function getContentType(pathname: string): string {
  let ext: string | undefined;
  if (!pathname.includes(".")) {
    ext = "html";
  } else {
    ext = pathname.split(".").pop()?.toLowerCase();
  }
  const type = getMimeType("." + ext, {
    ...mimes,
    wav: "audio/wav",
    md: "text/markdown; charset=utf-8",
  });
  if (type) {
    return type;
  } else {
    console.error(`Unknown extension ${ext} for path ${pathname}`);
    return "application/octet-stream";
  }
}

// Decompress gzip data using the browser's native DecompressionStream
async function decompressGzip(compressed: ArrayBuffer): Promise<ArrayBuffer> {
  const stream = new Blob([compressed])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

interface InitAssetsState {
  type: "initAssets";
  state: InitAssetsResult;
  progressNum?: number;
  totalNum?: number;
  progressSize?: number;
}
function sendInitState(
  state: InitAssetsResult,
  progressNum?: number,
  totalNum?: number,
  progressSize?: number
) {
  // クライアントに初期化状態を送信する
  self.clients.matchAll().then((clients) => {
    clients.forEach((client) => {
      client.postMessage({
        type: "initAssets",
        state,
        progressNum,
        totalNum,
        progressSize,
      } satisfies InitAssetsState);
    });
  });
  return state;
}

let initInProgress = false;

type InitAssetsResult =
  "done" | "failed" | "updating" | "noUpdate" | "inProgress";
async function initAssetsCache(config: {
  clearOld: boolean;
}): Promise<InitAssetsResult> {
  if (initInProgress) {
    console.warn("initAssetsCache: already in progress");
    return sendInitState("inProgress");
  }
  initInProgress = true;
  try {
    const remoteRes = await fetch(
      (process.env.ASSET_PREFIX || self.origin) + "/buildVer.json",
      { cache: "no-cache" }
    ).catch(fetchError(e));
    if (!remoteRes.ok) {
      return sendInitState("failed");
    }
    const remoteVerRes = remoteRes.clone();
    const remoteVer: BuildVer = await remoteRes.json();
    const [cacheVer, lastMainCacheName] = await Promise.all(
      await configCache().then((cache) => [
        cache
          .match("/buildVer")
          .then((res) => res?.json() as BuildVer | undefined),
        cache.match("/lastMainCacheName").then((res) => res?.text()),
      ])
    );
    if (
      remoteVer.version === cacheVer?.version &&
      remoteVer.commit === cacheVer?.commit &&
      remoteVer.date === cacheVer?.date &&
      lastMainCacheName === mainCacheName
    ) {
      return sendInitState("noUpdate");
    }

    sendInitState("updating");

    const cache = await mainCache();
    const tmp = await tmpCache();

    // tar.gz内のファイルをダウンロードして展開し、tmpCacheに入れる
    const downloadTarAssets = async (): Promise<string[]> => {
      const tarRes = await fetch(
        (process.env.ASSET_PREFIX || self.origin) + "/staticFiles.tar.gz",
        { cache: "no-cache" }
      ).catch(fetchError(e));
      if (!tarRes.ok) {
        throw new Error(`failed to fetch staticFiles.tar.gz: ${tarRes.status}`);
      }
      const tarBuffer = await decompressGzip(await tarRes.arrayBuffer());
      const reader = await TarReader.load(tarBuffer);
      const pathnames: string[] = [];
      for (const info of reader.fileInfos) {
        if (info.type !== TarFileType.File) continue;
        const originalPath = "/" + info.name;
        const contentType = getContentType(originalPath);
        let pathname = originalPath;
        if (pathname.endsWith(".html")) {
          pathname = pathname.slice(0, -5);
        }
        const blob = reader.getFileBlob(info.name, contentType);
        await tmp.put(
          pathname,
          new Response(blob, {
            headers: { "Cache-Control": "no-store" },
          })
        );
        pathnames.push(pathname);
      }
      return pathnames;
    };

    // _next/以下のファイルをダウンロードしてtmpCacheに入れる (進捗をクライアントに送信)
    const downloadNextAssets = async (): Promise<string[]> => {
      const nextFilesRes = await fetch(
        (process.env.ASSET_PREFIX || self.origin) + "/nextFiles.txt",
        { cache: "no-cache" }
      ).catch(fetchError(e));
      if (!nextFilesRes.ok) {
        throw new Error(
          `failed to fetch nextFiles.txt: ${nextFilesRes.status}`
        );
      }
      const nextFiles = (await nextFilesRes.text())
        .split("\n")
        .map((file) => file.replaceAll("[", "%5B").replaceAll("]", "%5D"));
      // パス名にハッシュが入っているので既にキャッシュ済みのものはスキップ
      // フォントはスキップ (必要なときにダウンロードすればいい)
      const toFetch = (
        await Promise.all(
          nextFiles.map(async (pathname) =>
            pathname.endsWith(".woff") ||
            pathname.endsWith(".woff2") ||
            (await cache.match(pathname)) ||
            (await tmp.match(pathname))
              ? null
              : pathname
          )
        )
      ).filter((p): p is string => p !== null);

      let failed = false;
      const totalNum = toFetch.length;
      let progressNum = 0;
      let progressSize = 0;
      sendInitState("updating", progressNum, totalNum, progressSize);
      await Promise.all(
        toFetch.map(async (pathname: string) => {
          try {
            const res = await fetch(
              (process.env.ASSET_PREFIX || self.origin) + pathname,
              { cache: "no-cache" }
            ).catch(fetchError(e));
            if (res.ok) {
              const tmpBody = returnBody(res.clone().body, res.headers);
              const [size] = await Promise.all([
                res.arrayBuffer().then((a) => a.byteLength),
                tmp.put(pathname, tmpBody),
              ]);
              progressNum++;
              progressSize += size;
              sendInitState("updating", progressNum, totalNum, progressSize);
            } else {
              // console.error(`failed to fetch ${pathname}: ${res.status}`);
              failed = true;
            }
          } catch {
            // console.error(`failed to fetch ${pathname}: ${err}`);
            failed = true;
          }
        })
      );
      if (failed) {
        throw new Error("failed to fetch some _next files");
      }
      return nextFiles;
    };

    let allPathnames: string[];
    try {
      const [tarPathnames, nextPathnames] = await Promise.all([
        downloadTarAssets(),
        downloadNextAssets(),
      ]);
      allPathnames = [...tarPathnames, ...nextPathnames];
    } catch {
      // console.error(err);
      return sendInitState("failed");
    }

    if (config.clearOld) {
      const keys = await cache.keys();
      await Promise.all(
        keys.map(async (req) => {
          if (
            !allPathnames.includes(new URL(req.url).pathname) &&
            !new URL(req.url).search.includes("v=")
          ) {
            // console.warn(`delete ${req.url}`);
            await cache.delete(req);
          }
        })
      );
    }
    // tmpからmainに移す
    await Promise.all(
      allPathnames.map(async (pathname: string) => {
        const res = await tmp.match(pathname);
        if (res) {
          await cache.put(pathname, res);
          await tmp.delete(pathname);
        }
      })
    );
    // finished
    await configCache().then((cache) => {
      cache.put("/buildVer", remoteVerRes);
      cache.put("/lastMainCacheName", new Response(mainCacheName));
    });
    console.log("initAssetsCache: finished");
    return sendInitState("done");
  } finally {
    initInProgress = false;
  }
}

interface BuildVer {
  date: string;
  commit: string;
  version: string;
}

const languageDetector = async (c: Context, next: () => Promise<void>) => {
  // headerもcookieも使えないので、その代わりにnavigator.languagesを使って検出するミドルウェア
  const systemLangs = navigator.languages.map((l) => {
    try {
      return new Intl.Locale(l).language;
    } catch {
      return l;
    }
  });
  const preferredLang = c.req.path.split("/")[1];
  const cache = await configCache();
  const preferredLang2 = await cache.match("/lang").then((res) => res?.text());
  let lang: string;
  if (preferredLang && locales.includes(preferredLang)) {
    lang = preferredLang;
  } else if (preferredLang2 && locales.includes(preferredLang2)) {
    lang = preferredLang2;
  } else {
    lang = systemLangs.find((l) => locales.includes(l)) || "en";
  }
  c.set("language", lang);
  cache.put("/lang", new Response(lang));
  await next();
};

async function fetchAPI(input: string | URL | Request, init?: RequestInit) {
  const inputReq = input instanceof Request ? input : new Request(input, init);
  const inputUrl = new URL(inputReq.url);
  const res = await fetch(inputReq.clone()).catch(fetchError(e));
  // メインのバックエンドがダウンしていた場合(500番台のエラー or 403(cloudflareが返す) で、通信エラーでないとき)に、代替バックエンドを試す
  // ただし別サーバーでcookieは使えないため、編集関係のAPIは除外
  if (
    (res.status >= 500 || res.status === 403) &&
    process.env.BACKEND_ALT_PREFIX &&
    !inputUrl.pathname.startsWith("/api/chartFile") &&
    !inputUrl.pathname.startsWith("/api/hashPasswd")
  ) {
    const altReq = new Request(
      process.env.BACKEND_ALT_PREFIX + inputUrl.pathname + inputUrl.search,
      {
        body: inputReq.body ? await inputReq.blob() : null,
        cache: inputReq.cache,
        credentials: inputReq.credentials,
        headers: inputReq.headers,
        integrity: inputReq.integrity,
        keepalive: inputReq.keepalive,
        method: inputReq.method,
        mode: inputReq.mode,
        // priority: inputReq.priority,
        redirect: inputReq.redirect,
        referrer: inputReq.referrer,
        referrerPolicy: inputReq.referrerPolicy,
        signal: inputReq.signal,
      }
    );
    try {
      const resAlt = await fetch(altReq).catch(fetchError(e));
      if (resAlt.ok) {
        return resAlt;
      }
    } catch {
      // pass
    }
  }
  return res;
}
const app = new Hono<{ Bindings: undefined }>({ strict: false });
app
  .use(
    structuredLogger({
      createLogger: () => console,
      onRequest: () => undefined,
      onResponse: () => undefined,
    })
  )
  .use(methodNotAllowed(app))
  .use(async (c, next) => {
    await next();
    if (c.res.headers.get("Content-Type")?.includes("text/html")) {
      let body = await c.res.text();
      if (body.includes("</body>") && !body.includes("beacon.min.js")) {
        body = body.replace("</body>", cfBeaconHtml + "</body>");
        c.res = returnBody(body, c.res.headers, c.res.ok ? 203 : c.res.status);
      } else {
        c.res = returnBody(body, c.res.headers, c.res.status);
      }
    }
  })
  .route(
    "/share",
    // fetch済みの新しいページ + 古いサーバーのコード ではバグを起こす可能性があるため、
    // /shareページ自体についてはfetchせずcacheにあるもののみを使用する
    shareApp({
      fetchBrief: async (_e, cid) => {
        const res = await fetchAPI(self.origin + `/api/brief/${cid}`);
        if (res.ok) {
          return {
            brief: await res.json(),
            etag: res.headers.get("ETag") ?? "",
          };
        } else {
          throw new Error(`failed to fetch /api/brief/${cid} (${res.status})`, {
            cause: res,
          });
        }
      },
      fetchStatic: fetchStaticWithThrow,
      languageDetector,
      successStatus: 203,
    })
  )
  .route(
    "/",
    redirectApp({
      languageDetector,
      fetchStatic: fetchStaticWithThrow,
    })
  )
  .all("/api/*", (c) => fetchAPI(c.req.raw))
  .all("/api", (c) => fetchAPI(c.req.raw))
  .get("/sitemap.xml", (c) => fetchAPI(c.req.raw))
  .get("/rss.xml", (c) => fetchAPI(c.req.raw))
  .get("/og/*", async (c) => {
    // return fetch(...) だと、30xリダイレクトを含む場合エラー
    const res = await fetchAPI(c.req.url, {
      credentials: "omit",
    });
    return returnBody(res.body, res.headers, res.status);
  })
  .get("/worker/checkUpdate", async (c) => {
    const result = await initAssetsCache({ clearOld: false });
    switch (result) {
      case "done":
        return c.body(null, 200);
      case "noUpdate":
        return c.body(null, 204);
      case "updating":
      case "inProgress":
        return c.body(null, 202);
      case "failed":
        return c.body(null, 502);
      default:
        result satisfies never;
    }
  })
  .get("/worker/forceUpdate", async (c) => {
    await configCache().then((cache) => cache.delete("/buildVer"));
    const result = await initAssetsCache({ clearOld: false });
    switch (result) {
      case "done":
        return c.body(null, 200);
      case "noUpdate":
        return c.body(null, 204);
      case "updating":
      case "inProgress":
        return c.body(null, 202);
      case "failed":
        return c.body(null, 502);
      default:
        result satisfies never;
    }
  })
  .get("/*", async (c) => {
    if (c.req.method === "HEAD") {
      return c.body(null, 203, {
        "Cache-Control": "no-store",
        "Content-Type": getContentType(c.req.path),
      });
    }

    // ?v= がつくリクエストの場合は、そのパラメータだけそのまま使う
    // (以前のバージョンのキャッシュを返さないようにするため)
    let reqPath = c.req.path;
    if (new URL(c.req.url).search.includes("v=")) {
      reqPath =
        c.req.path +
        "?v=" +
        new URLSearchParams(new URL(c.req.url).search).get("v");
    }

    if (/^\/[^/]*\/play/.test(c.req.path)) {
      // /:lang/play ページ(.txt, __next...txt も含む)は署名・検証のために最新バージョンが必要なので、絶対にキャッシュにフォールバックしない
      const remoteRes = await fetch(
        (process.env.ASSET_PREFIX || self.origin) + reqPath,
        {
          cache: "no-cache",
        }
      ).catch(fetchError(e));
      return returnBody(remoteRes.body, remoteRes.headers, remoteRes.status);
    } else {
      if (
        !c.req.path.includes(".") ||
        c.req.path.endsWith(".txt") ||
        c.req.path === "/favicon.ico" ||
        c.req.path.startsWith("/og-") ||
        c.req.path.startsWith("/embed-play/docs/") ||
        [
          "/sw.js",
          "/buildVer.json",
          "/resultBuildKey.json",
          "/nextFiles.txt",
          "/staticFiles.tar.gz",
        ].includes(c.req.path)
      ) {
        // キャッシュされた古いバージョンのページが読み込まれる問題を避けるために
        // htmlとtxtについてはキャッシュよりも最新バージョンのfetchを優先する
        // その他listStaticFilesで除外されているファイルも同様 (assetsは v= クエリで切り替えるので除く)
        // 1秒のタイムアウトを設け、fetchできなければキャッシュから返す
        const abortController = new AbortController();
        const timeout = setTimeout(() => abortController.abort(), 1000);
        try {
          const remoteRes = await fetch(
            (process.env.ASSET_PREFIX || self.origin) + reqPath,
            { cache: "no-cache", signal: abortController.signal }
          ).catch(fetchError(e));
          clearTimeout(timeout);
          if (remoteRes.ok) {
            return returnBody(remoteRes.body, remoteRes.headers);
          }
        } catch {
          // pass
        }
      }
      return await fetchStatic(null, new URL(self.origin + reqPath));
    }
  })
  .use(languageDetector)
  .onError(
    onError({
      fetchStatic: fetchStaticWithThrow,
      captureException: null,
      setTransactionName: null,
    })
  )
  .notFound(notFound({ fetchStatic: fetchStaticWithThrow }));

self.addEventListener("install", () => {
  console.log("service worker install");
  self.skipWaiting();
  // e.waitUntil(initAssetsCache({ clearOld: true }));
});
self.addEventListener("activate", (e) => {
  console.log("service worker activate");
  e.waitUntil(Promise.all([self.clients.claim(), clearOldCaches()]));
});

self.addEventListener("fetch", (e) => {
  if (
    new URL(e.request.url).origin === self.origin ||
    (process.env.ASSET_PREFIX &&
      e.request.url.startsWith(process.env.ASSET_PREFIX))
  ) {
    return handle(app, { fetch: undefined })(e);
  }
});
