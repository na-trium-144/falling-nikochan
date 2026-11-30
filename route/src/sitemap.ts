import { Hono, MiddlewareHandler } from "hono";
import { Bindings, cacheControl } from "./env.js";
import { SitemapItemLoose, SitemapStream } from "sitemap";
import { Readable } from "node:stream";
import { env } from "hono/adapter";
import { ChartEntryCompressed } from "./api/chart.js";
import { text } from "node:stream/consumers";
import { Db } from "mongodb";
import { cache } from "hono/cache";

const CACHE_MAX_AGE = 86400;

const staticSitemapItems: SitemapItemLoose[] = [
  { url: "/", priority: 1 },
  { url: "/api" },
  { url: "/embed-play/docs" },
  // {url: "/edit", priority: 0},
  { url: "/main/about" },
  { url: "/main/edit" },
  { url: "/main/guide/1" },
  { url: "/main/guide/2" },
  { url: "/main/guide/3" },
  { url: "/main/guide/4" },
  { url: "/main/guide/5" },
  { url: "/main/guide/6" },
  { url: "/main/guide/7" },
  // { url: "/main/links", priority: 0 },
  { url: "/main/play" },
  { url: "/main/policies" },
  // {url: "/main/shareInternal", priority: 0,},
  { url: "/main/version" },
  // {url: "/play", priority: 0,},
];

const sitemapApp = async (config: { dbMiddleware: MiddlewareHandler }) =>
  new Hono<{ Bindings: Bindings; Variables: { db: () => Promise<Db> } }>({
    strict: false,
  }).get(
    "/",
    cache({
      cacheName: "sitemap",
    }),
    config.dbMiddleware,
    async (c) => {
      let allCharts: SitemapItemLoose[];
      const db = await c.get("db")();
      allCharts = (
        await db
          .collection<ChartEntryCompressed>("chart")
          .find({ published: true, deleted: false })
          .project<{
            cid: string;
            updatedAt: number;
          }>({ _id: 0, cid: 1, updatedAt: 1 })
          .toArray()
      ).map((c) => ({
        url: `/share/${c.cid}`,
        priority: 0.8,
        lastmod: new Date(c.updatedAt).toISOString(),
      }));

      const smStream = new SitemapStream({
        hostname: "https://nikochan.utcode.net/",
      });
      Readable.from(staticSitemapItems.concat(allCharts)).pipe(smStream);
      // smStream.end();
      return c.body(await text(smStream), 200, {
        "Content-Type": "application/xml",
        "Cache-Control": cacheControl(env(c), CACHE_MAX_AGE),
      });
    }
  );

export default sitemapApp;
