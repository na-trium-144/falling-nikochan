import { rateLimit } from "@falling-nikochan/chart";
import { Context, Hono } from "hono";
import { Db } from "mongodb";
import { Bindings } from "../env.js";
import { ConnInfo } from "hono/conninfo";
import { env } from "hono/adapter";

interface RateLimitEntry {
  ip: string;
  lastCreate: Date; // for /api/newChartFile
  lastChartFileAccess: Date; // for /api/chartFile
  lastRecordPost: Date; // for /api/record
  lastHashPasswdAccess: Date; // for /api/hashPasswd
}

type Route = "newChartFile" | "chartFile" | "record" | "hashPasswd";

const routeField: Record<Route, keyof Omit<RateLimitEntry, "ip">> = {
  newChartFile: "lastCreate",
  chartFile: "lastChartFileAccess",
  record: "lastRecordPost",
  hashPasswd: "lastHashPasswdAccess",
};

export const forwardCheckApp = (config: {
  getConnInfo: (c: Context) => ConnInfo | null;
}) =>
  new Hono<{ Bindings: Bindings }>({ strict: false }).get("/", (c) =>
    c.json({
      ip: getIp(c, config.getConnInfo),
      noLimit: !!(env(c).API_ENV === "development" && env(c).API_NO_RATELIMIT),
    })
  );

export function getIp(
  c: Context,
  getConnInfo: (c: Context) => ConnInfo | null
): string {
  const xForwardedFor = c.req.header("x-forwarded-for");
  if (xForwardedFor) {
    return xForwardedFor.split(",").at(-1)?.trim() ?? "";
  } else {
    return getConnInfo(c)?.remote?.address || "unknown_address";
  }
}

export async function updateIp(
  env: Bindings,
  db: Db,
  ip: string,
  route: Route
): Promise<boolean> {
  if (env.API_ENV === "development" && env.API_NO_RATELIMIT) {
    return true;
  }

  const field = routeField[route];
  const now = new Date();
  const cutoff = new Date(now.getTime() - rateLimit[route] * 1000);

  const prev = await db
    .collection<RateLimitEntry>("rateLimit")
    .findOneAndUpdate(
      { ip },
      [
        {
          $set: {
            ip,
            [field]: {
              $cond: {
                if: {
                  $or: [
                    { $eq: [{ $type: `$${field}` }, "missing"] },
                    { $lt: [`$${field}`, cutoff] },
                  ],
                },
                then: now,
                else: `$${field}`,
              },
            },
          },
        },
      ],
      { upsert: true, returnDocument: "before" }
    );

  const lastAccess = prev?.[field];
  return !(lastAccess && lastAccess >= cutoff);
}
