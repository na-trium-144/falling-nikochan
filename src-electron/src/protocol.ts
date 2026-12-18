import { serveStatic as honoServeStatic } from "@hono/node-server/serve-static";
import {
  type Bindings,
  languageDetector,
  notFound,
  redirectApp,
  requestServeStatic,
  rewriteRequestPath,
} from "@falling-nikochan/route";
import { app, protocol } from "electron";
import { Hono } from "hono";
import path from "node:path";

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

  const honoApp = new Hono<{ Bindings: Bindings }>({ strict: false })
    .route("/", redirectApp({ fetchStatic }))
    .use("/*", serveStatic)
    .use(languageDetector())
    .notFound(notFound({ fetchStatic }));

  protocol.handle(APP_SCHEME, (request) => honoApp.fetch(request));
}
