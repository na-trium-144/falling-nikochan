import { test, describe } from "node:test";
import { expect } from "chai";
import {
  app,
  db,
  dummyChart,
  dummyChart12,
  dummyChart13,
  dummyChart14,
  dummyChart15,
  dummyChart16,
  dummyChart17,
  dummyChart18,
  dummyChart4,
  initDb,
} from "./init";
import {
  chartMaxEvent,
  currentChartVer,
  fileMaxSize,
  supportedChartVer,
} from "@falling-nikochan/chart";
import * as msgpack from "@msgpack/msgpack";
import { ChartEntryCompressed } from "@falling-nikochan/route/src/api/chart";

describe("POST /api/chartFile", () => {
  test(
    "should return 429 for too many requests",
    {
      skip:
        process.env.API_ENV === "development" && !!process.env.API_NO_RATELIMIT,
    },
    async () => {
      await initDb();
      const res1 = await app.request("/api/chartFile", {
        method: "POST",
        headers: { "Content-Type": "application/vnd.msgpack" },
        body: msgpack.encode({
          ...dummyChart(),
          changePasswd: "p",
        }),
      });
      expect(res1.status).to.equal(201);

      const res2 = await app.request("/api/chartFile", {
        method: "POST",
        headers: { "Content-Type": "application/vnd.msgpack" },
        body: msgpack.encode({
          ...dummyChart(),
          changePasswd: "p",
        }),
      });
      expect(res2.status).to.equal(429);
      const body = await res2.json();
      expect(body).to.deep.equal({ message: "tooManyRequest" });
    }
  );
  test("should create chart and return cid", async () => {
    await initDb();
    const dateBefore = new Date();
    const res = await app.request("/api/chartFile", {
      method: "POST",
      headers: { "Content-Type": "application/vnd.msgpack" },
      body: msgpack.encode({
        ...dummyChart(),
        changePasswd: "p",
      }),
    });
    const dateAfter = new Date();
    expect(res.status).to.equal(201);
    const body = await res.json();
    expect(body.cid).to.be.a("string");

    const e = await db
      .collection<ChartEntryCompressed>("chart")
      .findOne({ cid: body.cid });
    expect(e).not.to.be.null;
    expect(e!.title).to.equal(dummyChart().title);
    expect(e!.updatedAt).to.be.at.least(dateBefore.getTime());
    expect(e!.updatedAt).to.be.at.most(dateAfter.getTime());
  });
  test("should save ip address", async () => {
    await initDb();
    const res = await app.request("/api/chartFile", {
      method: "POST",
      headers: {
        "Content-Type": "application/vnd.msgpack",
        "x-forwarded-for": "123",
      },
      body: msgpack.encode({
        ...dummyChart(),
        changePasswd: "p",
      }),
    });
    expect(res.status).to.equal(201);
    const body = await res.json();

    const e = await db
      .collection<ChartEntryCompressed>("chart")
      .findOne({ cid: body.cid });
    expect(e).not.to.be.null;
    expect(e!.ip).to.deep.equal(["123"]);
  });
  test("should return 400 is passwd is not set", async () => {
    await initDb();
    const res = await app.request("/api/chartFile", {
      method: "POST",
      headers: { "Content-Type": "application/vnd.msgpack" },
      body: msgpack.encode(dummyChart()),
    });
    expect(res.status).to.equal(400);
    const body = await res.json();
    expect(body).to.deep.equal({ message: "noPasswd" });
  });
  test("should return 413 for large file", async () => {
    await initDb();
    const res = await app.request("/api/chartFile", {
      method: "POST",
      headers: { "Content-Type": "application/vnd.msgpack" },
      body: new ArrayBuffer(fileMaxSize + 1),
    });
    expect(res.status).to.equal(413);
    const body = await res.json();
    expect(body).to.deep.equal({ message: "tooLargeFile" });
  });
  test("should return 413 for chart containing too many events", async () => {
    await initDb();
    const chart = dummyChart();
    chart.levelsFreeze[0].rest = new Array(chartMaxEvent + 1).fill(
      chart.levelsFreeze[0].rest[0]
    );
    const res = await app.request("/api/chartFile", {
      method: "POST",
      headers: { "Content-Type": "application/vnd.msgpack" },
      body: msgpack.encode(chart),
    });
    expect(res.status).to.equal(413);
    const body = await res.json();
    expect(body).to.deep.equal({ message: "tooManyEvent" });
  });
  describe(`should return 409 for chart version older than ${supportedChartVer}`, () => {
    currentChartVer satisfies 19; // edit this test when chart version is bumped
    for (const chart of [
      dummyChart16(),
      dummyChart15(),
      dummyChart14(),
      // dummyChart13(),
      // dummyChart12(),
      // dummyChart11(),
      // dummyChart10(),
      // dummyChart9(),
      // dummyChart8(),
      // dummyChart7(),
      // dummyChart6(),
      // dummyChart5(),
      dummyChart4(),
      // 不等号で分岐しているだけで、複雑なロジックじゃないし全部やらなくても
    ] as const) {
      test(`version ${chart.ver}`, async () => {
        await initDb();
        const res = await app.request("/api/chartFile", {
          method: "POST",
          headers: { "Content-Type": "application/vnd.msgpack" },
          body: msgpack.encode(chart),
        });
        expect(res.status).to.equal(409);
        const body = await res.json();
        expect(body).to.deep.equal({ message: "oldChartVersion" });
      });
    }
  });
  describe(`should create chart for chart version ${supportedChartVer} or later`, () => {
    currentChartVer satisfies 19; // edit this test when chart version is bumped
    for (const chart of [dummyChart18(), dummyChart17()] as const) {
      test(`version ${chart.ver}`, async () => {
        await initDb();
        const dateBefore = new Date();
        const res = await app.request("/api/chartFile", {
          method: "POST",
          headers: { "Content-Type": "application/vnd.msgpack" },
          body: msgpack.encode({
            ...chart,
            changePasswd: "p",
          }),
        });
        const dateAfter = new Date();
        expect(res.status).to.equal(201);
        const body = await res.json();
        expect(body.cid).to.be.a("string");

        const e = await db
          .collection<ChartEntryCompressed>("chart")
          .findOne({ cid: body.cid });
        expect(e).not.to.be.null;
        expect(e!.title).to.equal(dummyChart().title);
        expect(e!.updatedAt).to.be.at.least(dateBefore.getTime());
        expect(e!.updatedAt).to.be.at.most(dateAfter.getTime());
      });
    }
  });

  test("should return 415 for invalid chart", async () => {
    await initDb();
    const res = await app.request("/api/chartFile", {
      method: "POST",
      body: "invalid",
    });
    expect(res.status).to.equal(415);
    const body = await res.json();
    expect(body.message).to.equal("invalidChart");
  });

  test("should redirect /api/newChartFile to /api/chartFile with 307", async () => {
    await initDb();
    const res = await app.request("/api/newChartFile", {
      method: "POST",
    });
    expect(res.status).to.equal(307);
    expect(res.headers.get("Location")).to.include("/api/chartFile");
  });
});
