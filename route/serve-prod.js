import { serve } from "@hono/node-server";
import { serveStatic as honoServeStatic } from "@hono/node-server/serve-static";
import {
  apiApp,
  ogApp,
  redirectApp,
  sitemapApp,
  rssApp,
  shareApp,
  languageDetector,
  onError,
  notFound,
  getBrief,
  sentryBeforeSend,
  finalRoutePath,
  methodNotAllowed,
  etag,
  requestServeStatic,
  rewriteRequestPath,
} from "@falling-nikochan/route";
import { Hono } from "hono";
import { logger } from "hono/logger";
import { ImageResponse } from "@vercel/og";
import { getConnInfo } from "@hono/node-server/conninfo";
import * as Sentry from "@sentry/hono/node";
import packageJson from "./package.json" with { type: "json" };
import { MongoClient } from "mongodb";
import { createMiddleware } from "hono/factory";
import { compress } from "hono/compress";
import { requestId } from "hono/request-id";
import { structuredLogger } from "@hono/structured-logger";
import pino from "pino";
import { cors } from "hono/cors";
import sharp from "sharp";

const port = 8787;

const rootLogger = pino(
  { level: "info" },
  pino.transport({
    // https://axiom.co/docs/guides/pino
    target: "@axiomhq/pino",
    options: {
      dataset: process.env.AXIOM_DATASET,
      token: process.env.AXIOM_TOKEN,
      edge: process.env.AXIOM_EDGE, // us-east-1.aws.edge.axiom.co or eu-central-1.aws.edge.axiom.co
    },
  })
);

Sentry.init({
  dsn: process.env.SENTRY_DSN,
  release: `${packageJson.version}-node`,
  sendDefaultPii: false,
  normalizeDepth: 11,
  integrations: [
    Sentry.extraErrorDataIntegration({ depth: 10 }),
    Sentry.pinoIntegration({ log: { levels: ["info", "warn", "error"] } }),
  ],
  beforeSend: sentryBeforeSend,
});
const sentryMiddleware = (app) =>
  Sentry.sentry(app, { shouldHandleError: () => false });

const client = new MongoClient(process.env.MONGODB_URI);
await client.connect();
const db = client.db("nikochan");
console.log(`connected to ${process.env.MONGODB_URI}`);
const dbMiddleware = createMiddleware(async (c, next) => {
  c.set("db", async () => db);
  await next();
});
const fetchBrief = (_e, cid) => getBrief(db, cid);

const serveStatic = honoServeStatic({
  root: "./frontend/out",
  rewriteRequestPath,
});

const fetchStatic = requestServeStatic(serveStatic);

const app = new Hono({ strict: false });
app.use(sentryMiddleware(app));
app
  .use(requestId({ headerName: "" }))
  .use(
    structuredLogger({
      createLogger: (c) => rootLogger.child({ requestId: c.var.requestId }),
      onRequest: (logger, c) => {
        // /api/chartFileのパスワードがクエリで渡された場合ログから除外
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { p, ph, ...query } = c.req.query();
        logger.info(
          {
            method: c.req.method,
            path: c.req.path,
            routePath: finalRoutePath(c)?.path,
            query,
          },
          "request start"
        );
      },
    })
  )
  .use(logger())
  .use(compress())
  .use(etag())
  .use(methodNotAllowed(app))
  .route("/api", await apiApp({ getConnInfo, dbMiddleware, fetchStatic }))
  .route(
    "/og",
    ogApp({
      ImageResponse: () => ImageResponse,
      fetchBrief,
      fetchStatic,
      sharp: () => sharp,
    })
  )
  .route("/sitemap.xml", await sitemapApp({ dbMiddleware }))
  .route("/rss.xml", await rssApp({ dbMiddleware }))
  .route("/share", shareApp({ fetchBrief, fetchStatic }))
  .route("/", redirectApp({ fetchStatic }))
  .use("/*", cors(), serveStatic)
  .use(languageDetector())
  .onError(
    onError({
      fetchStatic,
      captureException: Sentry.captureException,
      setTransactionName: (name) =>
        void Sentry.getCurrentScope().setTransactionName(name),
    })
  )
  .notFound(notFound({ fetchStatic }));

serve(
  {
    fetch: app.fetch,
    port,
  },
  (info) => {
    console.log(`Server is running on http://localhost:${info.port}`);
  }
);
