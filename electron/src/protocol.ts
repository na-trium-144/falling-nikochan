import { serveStatic as honoServeStatic } from "@hono/node-server/serve-static";
import {
  type Bindings,
  notFound,
  redirectApp,
  requestServeStatic,
  rewriteRequestPath,
  onError,
  ogApp,
  fetchError,
  backendOrigin,
} from "@falling-nikochan/route";
import { app, net, protocol } from "electron";
import { Context, Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { sign, verify } from "hono/jwt";
import { type JsonWebKey } from "node:crypto";
import { dirname, join } from "node:path";
import { locales } from "@falling-nikochan/i18n/staticMin.js";
import { structuredLogger } from "@hono/structured-logger";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";

export const APP_SCHEME = "nikochan-electron";
export const APP_HOST = "localhost";
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;

function getAppBuildSecretJwk():
  (JsonWebKey & { alg: "ES256"; kid: string }) | null {
  if (process.env.APP_BUILD_SECRET_KEY && process.env.APP_BUILD_KID) {
    return {
      ...(JSON.parse(process.env.APP_BUILD_SECRET_KEY.trim()) as JsonWebKey),
      alg: "ES256",
      kid: process.env.APP_BUILD_KID,
    };
  } else {
    return null;
  }
}

export function getSystemLang() {
  const systemLangs = app.getPreferredSystemLanguages().map((l) => {
    try {
      return new Intl.Locale(l).language;
    } catch {
      return l;
    }
  });
  return systemLangs.find((l) => locales.includes(l)) || "en";
}

async function fetchBrief(_e: unknown, cid: string) {
  const res = await net.fetch(`${APP_ORIGIN}/api/brief/${cid}`);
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
}

export function frontendRootPath() {
  if (app.isPackaged) {
    return join(dirname(import.meta.dirname), "renderer");
  } else {
    return join(dirname(dirname(import.meta.dirname)), "frontend", "out");
  }
}
export function extraFilesPath() {
  if (app.isPackaged) {
    return dirname(process.resourcesPath);
  } else {
    return import.meta.dirname;
  }
}
export function registerAppProtocol(): void {
  const serveStatic = honoServeStatic({
    root: frontendRootPath(),
    rewriteRequestPath,
  });
  const fetchStatic = requestServeStatic(serveStatic);

  const languageDetector = async (c: Context, next: () => Promise<void>) => {
    c.set("language", getSystemLang());
    await next();
  };

  /*
  - corsは設定しない (protocol.registerSchemesAsPrivileged() の corsEnabled で強制的に有効)
  - apiは nikochan.utcode.net にリダイレクトし、webRequest.ts でcorsを書き換えてバイパス
  - og, share はここで返す
  - フロントエンドはBACKEND_PREFIXなしでビルドしapp:/にリクエストすることを想定している

  /api/resultSigning/init はここでプロキシし、
  - フロントエンドから送られたトークンをフロントエンドの公開鍵(RESULT_BUILD_KEY)で検証
  - それをアプリの秘密鍵(APP_BUILD_SECRET_KEY)で署名してバックエンドに送る
  - アプリの公開鍵は route/src/additionalKeys.js に登録しておく必要がある
  - それ以降の認証手順は通常のフロントエンドと同様
  - RESULT_BUILD_KEY, APP_BUILD_SECRET_KEY はビルド時にwebpack.config.jsで埋め込まれ、
    未指定でビルド時に生成された場合はelectronディレクトリ以下に書き出される
  */
  const honoApp = new Hono<{ Bindings: Bindings }>({ strict: false })
    .use(
      structuredLogger({
        createLogger: () => console,
        onRequest: () => undefined,
        onResponse: () => undefined,
      })
    )
    // .route(
    //   "/share",
    //   shareApp({
    //     fetchBrief,
    //     fetchStatic,
    //     languageDetector,
    //   })
    // )
    .get("/share/:cid", languageDetector, (c) => {
      const q = new URLSearchParams(new URL(c.req.url).search);
      q.set("cid", c.req.param("cid")!);
      return c.redirect(
        new URL(
          `/${(c as any).get("language")}/main/shareInternal?${q}`,
          backendOrigin(c)
        )
      );
    })
    .post("/api/resultSigning/init", async (c) => {
      const appBuildSecretJwk = getAppBuildSecretJwk();
      if (!process.env.RESULT_BUILD_KEY || !appBuildSecretJwk) {
        throw new HTTPException(401);
      }
      const token = await c.req.text();
      let payload: Record<string, unknown>;
      try {
        payload = await verify(token, process.env.RESULT_BUILD_KEY!, "ES256");
      } catch (e) {
        throw new HTTPException(401, {
          message: "unauthorizedResultBuildKey",
          cause: e,
        });
      }
      const reSignedToken = await sign(payload, appBuildSecretJwk, "ES256");
      const headers = new Headers(c.req.raw.headers);
      headers.delete("content-length");
      return fetchAPI(c.req.url, {
        method: c.req.method,
        headers,
        body: reSignedToken,
      });
    })
    .all("/api/*", (c) => fetchAPI(c.req.raw))
    .all("/api", (c) => fetchAPI(c.req.raw))
    .get("/sitemap.xml", (c) => fetchAPI(c.req.raw))
    .get("/rss.xml", (c) => fetchAPI(c.req.raw))
    .get("/og/*", async (c, next) => {
      // ogはバックエンドにも同時に送る、レスポンスは見ない
      void fetchAPI(c.req.raw);
      await next();
    })
    .route(
      "/og",
      ogApp({
        ImageResponse: async () => (await import("@vercel/og")).ImageResponse,
        fetchBrief,
        fetchStatic,
        sharp: async () => (await import("sharp")).default,
        noResultVerify: true,
      })
    )
    .on(
      "GET",
      [
        "/oss-licenses/frontend.json",
        "/oss-licenses/electron.json",
        "/LICENSE.electron.txt",
        "/LICENSES.chromium.html",
      ],
      async (c) => {
        const path = join(extraFilesPath(), c.req.path);
        if (existsSync(path)) {
          return c.text(await readFile(path, "utf-8"));
        } else {
          return c.notFound();
        }
      }
    )
    .route(
      "/",
      redirectApp({ fetchStatic, languageDetector, isStandaloneApp: true })
    )
    .use("/*", serveStatic)
    .use(languageDetector)
    .notFound(notFound({ fetchStatic }))
    .onError(
      onError({
        fetchStatic: fetchStatic,
        captureException: null,
        setTransactionName: null,
      })
    );

  protocol.handle(APP_SCHEME, (request) => honoApp.fetch(request));
}

async function fetchAPI(input: string | URL | Request, init?: RequestInit) {
  const inputReq = input instanceof Request ? input : new Request(input, init);
  const inputUrl = new URL(inputReq.url);
  const e = { IS_SERVICE_WORKER: "1" } as Bindings;
  const res = await net
    .fetch(process.env.BACKEND_PREFIX + inputUrl.pathname + inputUrl.search, {
      body: inputReq.body ? await inputReq.clone().blob() : null,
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
    })
    .catch(fetchError(e));
  // メインのバックエンドがダウンしていた場合(500番台のエラー or 403(cloudflareが返す) で、通信エラーでないとき)に、代替バックエンドを試す
  // ただし別サーバーでcookieは使えないため、編集関係のAPIは除外
  if (
    (res.status >= 500 || res.status === 403) &&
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
      const resAlt = await net.fetch(altReq).catch(fetchError(e));
      if (resAlt.ok) {
        return resAlt;
      }
    } catch {
      // pass
    }
  }
  return res;
}
