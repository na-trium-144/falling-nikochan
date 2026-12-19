import { locales } from "@falling-nikochan/i18n/dynamic.js";
import { languageDetector as honoLanguageDetector } from "hono/language";
import { methodNotAllowed as honoMethodNotAllowed } from "hono/method-not-allowed";
import dotenv from "dotenv";
import { dirname, join } from "node:path";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { fetchError } from "./error.js";
import { env } from "hono/adapter";
import { etag as honoETag, RETAINED_304_HEADERS } from "hono/etag";
import type { ErrorEvent, EventHint } from "@sentry/hono/node";
import type { webcrypto } from "node:crypto";

export interface Bindings {
  ASSETS?: { fetch: typeof fetch };
  MONGODB_URI: string;
  API_ENV?: "development";
  API_NO_RATELIMIT?: "1";
  API_NO_RESULT_VERIFY?: "1";
  SECRET_SALT?: string;
  RESULT_SECRET_KEY?: string;
  API_CACHE_EDGE?: "1";
  ASSET_PREFIX?: string;
  BACKEND_PREFIX?: string;
  BACKEND_OG_PREFIX?: string;
  VERCEL_PROTECTION_BYPASS_SECRET?: string;
  YOUTUBE_API_KEY?: string;
  TWITTER_API_KEY?: string;
  TWITTER_API_KEY_SECRET?: string;
  TWITTER_ACCESS_TOKEN?: string;
  TWITTER_ACCESS_TOKEN_SECRET?: string;
  GEMINI_API_KEY?: string;
  DISCORD_WEBHOOK_ID?: string;
  DISCORD_WEBHOOK_TOKEN?: string;
  DISCORD_ANNOUNCE_WEBHOOK_ID?: string;
  DISCORD_ANNOUNCE_WEBHOOK_TOKEN?: string;
  IS_SERVICE_WORKER?: string;
}

export function secretSalt(e: Bindings) {
  if (e.SECRET_SALT) {
    return e.SECRET_SALT!;
  } else if (e.API_ENV === "development") {
    return "SecretSalt";
  } else {
    throw new Error("SECRET_SALT not set in production environment!");
  }
}

export async function resultSecretKey(e: Bindings) {
  let keyBase64: string;
  if (e.RESULT_SECRET_KEY) {
    keyBase64 = e.RESULT_SECRET_KEY;
  } else if (e.API_ENV === "development") {
    // This is an example key that can be used for development. In production, a different key is used.
    keyBase64 = "u5Qz5x_24m6k6lG-J4X9Q0wF_89v2Zt6g5v2x2w6K5k";
  } else {
    throw new Error("RESULT_SECRET_KEY not set in production environment!");
  }
  return await crypto.subtle.importKey(
    "raw",
    Buffer.from(keyBase64, "base64url"),
    { name: "HMAC", hash: { name: "SHA-256" } },
    true,
    ["sign", "verify"]
  );
}

export async function buildPubKey(
  c:
    | Context<{ Bindings: Bindings }>
    | Context<{ Bindings: Bindings; Variables: any }>,
  fetchStatic: (e: Bindings, url: URL) => Promise<ResponseOK>
) {
  return await crypto.subtle.importKey(
    "jwk",
    (await (
      await fetchStatic(
        env(c),
        new URL("/resultBuildKey.json", backendOrigin(c))
      )
    ).json()) as webcrypto.JsonWebKey,
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["verify"]
  );
}

export function cacheControl(e: Bindings, age: number, private_?: boolean) {
  if (private_) {
    return `private, max-age=${age}, must-revalidate`;
  } else if (e.API_CACHE_EDGE) {
    return `max-age=${age}, s-maxage=${age}, must-revalidate`;
  } else {
    return `max-age=${age}, must-revalidate`;
  }
}
export function immutable() {
  return "max-age=31536000, s-maxage=31536000, immutable";
}

export function backendOrigin(
  c:
    | Context<{ Bindings: Bindings }>
    | Context<{ Bindings: Bindings; Variables: any }>
): string {
  if (env(c).BACKEND_PREFIX) {
    return env(c).BACKEND_PREFIX!;
  } else {
    const url = new URL(c.req.url);
    if (c.req.header("x-forwarded-proto")) {
      url.protocol = c.req.header("x-forwarded-proto")!;
    }
    // return url.origin;
    return `${url.protocol}//${url.host}`;
  }
}

export type ResponseOK = Response & { ok: true };
/**
 * URLをfetch()してリソースを取得。OKの場合のみreturnする。
 * ネットワークエラー時HTTPException(502), エラーレスポンス時Responseを含むErrorをthrowする
 *
 * vercelで使用
 */
export async function fetchStatic(e: Bindings, url: URL): Promise<ResponseOK> {
  const res = await fetch(new URL(url.pathname, e.ASSET_PREFIX || url.origin), {
    headers: {
      // https://vercel.com/docs/security/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation
      // same as VERCEL_AUTOMATION_BYPASS_SECRET but manually set for preview env only
      ...(e.VERCEL_PROTECTION_BYPASS_SECRET
        ? {
            "x-vercel-protection-bypass": e.VERCEL_PROTECTION_BYPASS_SECRET,
          }
        : {}),
    },
  }).catch(fetchError(e));
  if (res.ok) {
    return res as ResponseOK;
  } else {
    throw new Error(`failed to fetch ${url} (${res.status})`, { cause: res });
  }
}
/**
 * serveStatic() (内部でfs.readFileやBun.Fileを使用) に対してファイルをリクエストする。
 *
 * Node.jsとBunで使用
 */
export function requestServeStatic(serveStatic: MiddlewareHandler) {
  const app = new Hono({ strict: false }).use(serveStatic);
  return async (e: Bindings, url: URL): Promise<ResponseOK> => {
    const res = await app.request(new URL(url).pathname, undefined, e);
    if (res.ok) {
      return res as ResponseOK;
    } else {
      throw new Error(`File ${url.pathname} not found`);
    }
  };
}

export function rewriteRequestPath(path: string) {
  if (path.split("/").at(-1)!.includes(".")) {
    // path with extension
    return path;
  } else if (path.endsWith("/")) {
    return path.slice(0, -1) + ".html";
  } else if (path.endsWith("LICENSE")) {
    return path;
  } else {
    // access to html file without extension
    return path + ".html";
  }
}

export function languageDetector() {
  if (dotenv && join && dirname) {
    dotenv.config({ path: join(dirname(process.cwd()), ".env") });
  }
  return honoLanguageDetector({
    convertDetectedLanguage: (lang) => lang.split("-")[0],
    supportedLanguages: locales,
    fallbackLanguage: "en",
    order: ["cookie", "header"],
    lookupCookie: "language",
    cookieOptions: {
      sameSite: "Lax",
      secure: process.env.API_ENV !== "development",
      maxAge: 60 * 60 * 24 * 365,
      httpOnly: false,
    },
    // debug: process.env.API_ENV === "development",
  });
}

export function methodNotAllowed(app: Hono<{ Bindings: any }>) {
  return honoMethodNotAllowed({
    app,
    onMethodNotAllowed: (c, methods) =>
      c.json({ message: "methodNotAllowed" }, 405, {
        Allow: methods.join(", "),
      }),
  });
}

export function etag() {
  return honoETag({
    retainedHeaders: [
      ...RETAINED_304_HEADERS,
      "access-control-allow-origin",
      "access-control-allow-credentials",
      "access-control-expose-headers",
    ],
  });
}

export function sentryBeforeSend(
  event: ErrorEvent,
  hint: EventHint
): ErrorEvent | null {
  if (
    hint.originalException instanceof Error &&
    hint.originalException.name === "MongoServerError"
  ) {
    event.fingerprint = ["MongoServerError"];
  }
  return event;
}
