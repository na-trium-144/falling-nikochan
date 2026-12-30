import { Context, Hono } from "hono";
import {
  backendOrigin,
  Bindings,
  immutable,
  languageDetector,
  ResponseOK,
} from "./env.js";
import { locales } from "@falling-nikochan/i18n/dynamic.js";
import { isbot } from "isbot";
import { env } from "hono/adapter";

// 307リダイレクトの際にoriginを指定しないと、iOSのPWA内でページを開けませんという画面になる。なんでやねん。

const redirectApp = (config: {
  languageDetector?: (c: Context, next: () => Promise<void>) => Promise<void>;
  fetchStatic: (e: Bindings, url: URL) => Promise<ResponseOK>;
  isStandaloneApp?: boolean;
}) =>
  new Hono<{ Bindings: Bindings }>({ strict: false })
    .get("/edit/:cid", (c) => {
      // deprecated (used until ver6.15)
      const q = new URLSearchParams(new URL(c.req.url).search);
      const cid = c.req.param("cid");
      q.set("cid", cid);
      c.header("cache-control", immutable());
      return c.redirect(new URL(`/edit?${q}`, backendOrigin(c)), 301);
    })
    .get("/:lang/main/:sort{latest|popular|recent}", (c) => {
      // deprecated (used until ver15.3)
      const q = new URLSearchParams(new URL(c.req.url).search);
      const lang = c.req.param("lang");
      if (!(locales as readonly string[]).includes(lang)) {
        return c.notFound();
      }
      const sort = c.req.param("sort");
      q.set("sort", sort);
      c.header("cache-control", immutable());
      return c.redirect(
        new URL(`/${lang}/main/play?${q}`, backendOrigin(c)),
        301
      );
    })
    .get("/:lang/main/about/:page{[1-5]}", (c) => {
      // deprecated (used until ver15.12)
      const search = new URL(c.req.url).search;
      const lang = c.req.param("lang");
      if (!(locales as readonly string[]).includes(lang)) {
        return c.notFound();
      }
      const page = Number(c.req.param("page"));
      switch (page) {
        case 1:
        case 2:
          c.header("cache-control", immutable());
          return c.redirect(
            new URL(`/${lang}${search}#feature-play`, backendOrigin(c)),
            301
          );
        case 3:
          c.header("cache-control", immutable());
          return c.redirect(
            new URL(`/${lang}${search}#feature-edit`, backendOrigin(c)),
            301
          );
        case 4:
        case 5:
          c.header("cache-control", immutable());
          return c.redirect(
            new URL(`/${lang}/main/about${search}`, backendOrigin(c)),
            301
          );
        default:
          return c.notFound();
      }
    })
    .on(
      "get",
      ["/", "/edit", "/main/*", "/play", "/standalone"],
      config?.languageDetector || languageDetector(),
      async (c) => {
        const search = new URL(c.req.url).search;
        let path = c.req.path === "/" ? "" : c.req.path;
        const lang = c.get("language");
        if (
          path === "" &&
          (config.isStandaloneApp || // electron app
            new URLSearchParams(search).get("utm_source") === "homescreen" ||
            new URLSearchParams(search).get("utm_source") === "nikochan.twa")
        ) {
          path = "/standalone";
        }
        const redirected = new URL(
          `/${lang}${path}${search}`,
          backendOrigin(c)
        );
        if (isbot(c.req.header("User-Agent"))) {
          try {
            // crawlerに対してはリダイレクトのレスポンスを返す代わりにリダイレクト先のページを直接返す
            const res = await config.fetchStatic(env(c), new URL(redirected));
            return c.body(res.body as ReadableStream, 200, {
              "Content-Type": res.headers.get("Content-Type") || "text/html",
              "Cache-Control": "no-store",
            });
          } catch {
            // ignore when the redirected url does not exist (is also redirect)
          }
        }
        c.header("cache-control", "no-store, private");
        return c.redirect(redirected, 307);
      }
    );

export default redirectApp;
