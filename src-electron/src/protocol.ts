import { serveStatic as honoServeStatic } from "@hono/node-server/serve-static";
import {
  type Bindings,
  languageDetector,
  notFound,
  redirectApp,
  requestServeStatic,
  rewriteRequestPath,
  onError,
} from "@falling-nikochan/route";
import { app, protocol } from "electron";
import { Context, Hono } from "hono";
import path from "node:path";
import { locales } from "@falling-nikochan/i18n/staticMin.js";
import { structuredLogger } from "@hono/structured-logger";

export const APP_SCHEME = "app";
export const APP_HOST = "localhost";
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;

export function getFrontendOutDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "frontend-out");
  }
  return path.resolve(import.meta.dirname, "../../frontend/out");
}

export function registerAppProtocol(): void {
  const outDir = getFrontendOutDir();
  const relRoot = path.relative(process.cwd(), outDir);
  const root = relRoot && !path.isAbsolute(relRoot) ? relRoot : outDir;

  const serveStatic = honoServeStatic({
    root,
    rewriteRequestPath,
  });
  const fetchStatic = requestServeStatic(serveStatic);

  const languageDetector = async (c: Context, next: () => Promise<void>) => {
    const systemLangs = app.getPreferredSystemLanguages().map((l) => {
      try {
        return new Intl.Locale(l).language;
      } catch {
        return l;
      }
    });
    const lang = systemLangs.find((l) => locales.includes(l)) || "en";
    c.set("language", lang);
    await next();
  };

  const honoApp = new Hono<{ Bindings: Bindings }>({ strict: false })
    .use(
      structuredLogger({
        createLogger: () => console,
        onRequest: () => undefined,
        onResponse: () => undefined,
      })
    )
    .route("/", redirectApp({ fetchStatic, languageDetector }))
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
