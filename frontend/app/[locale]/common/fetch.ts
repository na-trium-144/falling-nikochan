import wretch, { WretchError, WretchOptions } from "wretch";
import QueryStringAddon from "wretch/addons/queryString";
import { dedupe, retry } from "wretch/middlewares";
import * as Sentry from "@sentry/nextjs";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { APIError, FETCH_ERROR_STATUS } from "./apiError";
import { rateLimit } from "@falling-nikochan/chart";

const dedupeMiddleware = dedupe();

/**
 * wretchのwrapper
 *
 * originを環境変数に従って変更したりfetchErrorをラップしたりなどのアプリ全体で共通で使われるヘルパーメソッドを適用した状態のwretchインスタンスを返す。
 *
 * fetchBackend()
 *  .get("/foo")
 *  .notFound(markAsExpected) // Sentryに送らなくて良い想定内のエラーをハンドル
 *  .json((res) => ...)
 *  // 以下optional:
 *  .catch((e) => captureAndWrap(e)) // 想定外のエラーはErrorクラスでラップしてSentryに送りreturnする
 *  .then((result_or_error) => ...)
 *
 * のように使う。
 *
 * fetchがエラーを投げたときと、レスポンスが4xxや5xxだった場合は APIError がthrowされる。
 *
 * 想定内のエラーがない場合はcatch()しなくてもよい。
 * その場合はunhandledrejectionとして自動でSentryがキャッチし、整形してイベントとして送信される。
 * (ネットワークエラーはいずれの場合でもexpectedとしてマークされSentry送信の対象外)
 */
async function tauriFetch(url: string, opts: WretchOptions): Promise<Response> {
  if (opts.signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  const parsed = new URL(url);
  const targetUrl =
    !process.env.BACKEND_PREFIX && parsed.origin === window.location.origin
      ? parsed.pathname + parsed.search
      : url;

  const headers: [string, string][] = [];
  if (opts.headers) {
    new Headers(opts.headers).forEach((value, key) => {
      headers.push([key, value]);
    });
  }

  let body: number[] | null = null;
  if (opts.body !== undefined && opts.body !== null) {
    if (typeof opts.body === "string") {
      body = Array.from(new TextEncoder().encode(opts.body));
    } else if (opts.body instanceof Blob) {
      body = Array.from(new Uint8Array(await opts.body.arrayBuffer()));
    } else if (opts.body instanceof ArrayBuffer) {
      body = Array.from(new Uint8Array(opts.body));
    } else if (ArrayBuffer.isView(opts.body)) {
      body = Array.from(
        new Uint8Array(
          opts.body.buffer,
          opts.body.byteOffset,
          opts.body.byteLength
        )
      );
    } else {
      throw new Error("Unsupported body type for Tauri fetch");
    }
  }

  const res = await invoke<{
    status: number;
    headers: [string, string][];
    body: number[];
  }>("fetch_backend", {
    req: {
      url: targetUrl,
      method: (opts.method ?? "GET").toUpperCase(),
      headers,
      body,
      cache: opts.cache ?? null,
    },
  });

  if (opts.signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  const resHeaders = new Headers();
  for (const [k, v] of res.headers) {
    resHeaders.append(k, v);
  }

  const isNullBody =
    res.status === 204 || res.status === 205 || res.status === 304;
  return new Response(isNullBody ? null : new Uint8Array(res.body), {
    status: res.status,
    headers: resHeaders,
  });
}

export function fetchBackend() {
  const referenceError = new Error();
  const base = wretch(
    process.env.BACKEND_PREFIX || window.location.origin
  ).addon(QueryStringAddon);
  return (isTauri() ? base.fetchPolyfill(tauriFetch) : base)
    .middlewares([
      dedupeMiddleware,
      retry({
        delayTimer: rateLimit.chartFile * 1000 + 500,
        delayRamp: (delay) => delay,
        maxAttempts: 3,
        until: (response) => !!response && response.status !== 429,
        resolveWithLatestResponse: true,
      }),
      retry({
        maxAttempts: 1,
        until: (response) =>
          !!response && response.status !== FETCH_ERROR_STATUS,
        retryOnNetworkError: true,
        resolveWithLatestResponse: true,
      }),
    ])
    .customError(APIErrorTransformer(referenceError))
    .resolve((r) =>
      r.fetchError((e, w) => {
        throw new APIError(
          w._url,
          FETCH_ERROR_STATUS,
          "fetchError",
          referenceError.stack,
          null,
          e
        );
      })
    );
}
export function fetchAsset() {
  const referenceError = new Error();
  return wretch(process.env.ASSET_PREFIX || window.location.origin)
    .middlewares([
      dedupeMiddleware,
      retry({
        // fetching static asset should not fail. infinite retry with error report
        maxAttempts: 0,
        until: (response) => !!response && response.ok,
        onRetry: async ({ response, url }) => {
          if (!response) {
            // network error, do not report
          } else {
            const e = await APIErrorTransformer(referenceError)(
              null,
              response,
              { _url: url }
            );
            Sentry.captureException(e);
          }
          return {};
        },
        retryOnNetworkError: true,
      }),
    ])
    .customError(APIErrorTransformer(referenceError))
    .resolve((r) =>
      r.fetchError((e, w) => {
        throw new APIError(
          w._url,
          FETCH_ERROR_STATUS,
          "fetchError",
          referenceError.stack,
          null,
          e
        );
      })
    );
}

function APIErrorTransformer(referenceError: Error) {
  return async (
    _we: WretchError | null,
    res: Response,
    req: { _url: string }
  ): Promise<APIError> => {
    let message: string;
    let body: unknown = undefined;
    try {
      const bodyText = await res.text();
      try {
        body = JSON.parse(bodyText);
        if (body && typeof body === "object" && "message" in body) {
          message = String(body.message);
        } else {
          message = bodyText.slice(0, 50);
        }
      } catch {
        body = bodyText;
        // cloudflareが返すエラーレスポンスのHTMLとかの可能性を考慮
        // HTMLでなかった場合はbodyそのまま(長すぎる場合はslice)
        message =
          bodyText.match(/<title>\s*([\s\S]*?)\s*<\/title>/i)?.[1] ??
          bodyText.slice(0, 50);
      }
    } catch (e) {
      body = String(e);
      message = "(Failed to parse body of error response)";
    }
    return new APIError(
      req._url,
      res.status,
      message,
      referenceError.stack,
      body
    );
  };
}

/**
 * エラーをSentryに報告する。
 * 引数がErrorクラス型でない場合Errorクラスでラップし、そのエラーをreturnする。
 */
export function captureAndWrap(
  e: unknown,
  extra?: Record<string, unknown>
): Error {
  if (!(e instanceof Error)) {
    e = new Error(String(e));
  }
  if (!(e as Error).stack) {
    (e as Error).stack = new Error().stack;
  }
  Sentry.captureException(e, { extra });
  console.error(e, { extra });
  return e as Error;
}

export function formatErrorMsg(
  e: Error,
  t: { (key: string): string; has: (key: string) => boolean }
) {
  if (e instanceof APIError) {
    return e.formatMsg(t);
  } else {
    return t("badResponse");
  }
}
export function formatError(
  e: Error,
  t: { (key: string): string; has: (key: string) => boolean }
) {
  if (e instanceof APIError) {
    return e.format(t);
  } else {
    return t("badResponse");
  }
}
export function isExpectedError(e: Error): boolean {
  if (e instanceof APIError) {
    return e.expected;
  } else {
    return false;
  }
}
