import { describe, test } from "node:test";
import { expect } from "chai";
import { updateIp } from "@falling-nikochan/route/src/api/dbRateLimit";
import { Bindings } from "@falling-nikochan/route/src/env";
import { db, initDb } from "./init";

const prodEnv = { MONGODB_URI: "" } as Bindings;

describe("dbRateLimit", () => {
  test("should allow only one of two concurrent requests after cooldown expires", async () => {
    await initDb();
    const expired = new Date(Date.now() - 60 * 1000);
    await db
      .collection("rateLimit")
      .insertOne({ ip: "1.2.3.4", lastChartFileAccess: expired });

    const results = await Promise.all([
      updateIp(prodEnv, db, "1.2.3.4", "chartFile"),
      updateIp(prodEnv, db, "1.2.3.4", "chartFile"),
    ]);

    expect(results.filter(Boolean)).to.have.lengthOf(1);
    expect(results.filter((r) => !r)).to.have.lengthOf(1);
  });

  test("should track different routes independently for the same ip", async () => {
    await initDb();
    expect(await updateIp(prodEnv, db, "1.2.3.4", "chartFile")).to.equal(true);
    expect(await updateIp(prodEnv, db, "1.2.3.4", "hashPasswd")).to.equal(true);
    expect(await updateIp(prodEnv, db, "1.2.3.4", "chartFile")).to.equal(false);
    expect(await updateIp(prodEnv, db, "1.2.3.4", "hashPasswd")).to.equal(
      false
    );
  });
});
