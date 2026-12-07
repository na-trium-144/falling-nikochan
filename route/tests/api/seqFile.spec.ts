import { test, describe } from "node:test";
import { expect } from "chai";
import {
  app,
  db,
  dummyChart,
  dummyChart15,
  dummyChart6,
  dummyCid,
  initDb,
} from "./init";
import {
  ChartSeqData,
  currentChartVer,
  loadChart,
} from "@falling-nikochan/chart";
import msgpack from "@msgpack/msgpack";
import {
  calcETag,
  ChartEntryCompressed,
  getChartEntryCompressed,
} from "@falling-nikochan/route/src/api/chart";
import { MongoClient } from "mongodb";

describe("GET /api/seqFile/:cid/:lvIndex", () => {
  test("should return ChartSeqData", async () => {
    await initDb();
    const res = await app.request("/api/seqFile/100000/0");
    expect(res.status).to.equal(200);
    const seqData = msgpack.decode(await res.arrayBuffer()) as ChartSeqData;
    expect(seqData.notes).to.deep.equal(loadChart(dummyChart(), 0).notes);
  });
  test("should return ETag calculated by calcETag()", async () => {
    await initDb();
    const res = await app.request("/api/seqFile/100000/0");
    expect(res.status).to.equal(200);
    const client = new MongoClient(process.env.MONGODB_URI!);
    try {
      await client.connect();
      const db = client.db("nikochan");
      const entry = await getChartEntryCompressed(db, "100000", null);
      expect(res.headers.get("etag")).to.equal(await calcETag(entry));
    } finally {
      await client.close();
    }
  });
  test("should return 304 for matching If-None-Match", async () => {
    await initDb();
    const res1 = await app.request("/api/seqFile/100000/0");
    expect(res1.status).to.equal(200);
    const etag = res1.headers.get("etag");
    expect(etag).to.be.a("string");

    const res2 = await app.request("/api/seqFile/100000/0", {
      headers: { "If-None-Match": etag! },
    });
    expect(res2.status).to.equal(304);
  });
  test("should return 200 for matching If-Match", async () => {
    await initDb();
    const res1 = await app.request("/api/seqFile/100000/0");
    expect(res1.status).to.equal(200);
    const etag = res1.headers.get("etag");
    expect(etag).to.be.a("string");

    const res2 = await app.request("/api/seqFile/100000/0", {
      headers: { "If-Match": etag! },
    });
    expect(res2.status).to.equal(200);
  });
  test("should return 412 for mismatching If-Match", async () => {
    await initDb();
    const res = await app.request("/api/seqFile/100000/0", {
      headers: { "If-Match": '"invalid-etag"' },
    });
    expect(res.status).to.equal(412);
    expect(await res.json()).to.deep.equal({ message: "etagMismatch" });
  });
  currentChartVer satisfies 19; // edit tests below when chart version is bumped
  for (const ver of [18, 17]) {
    test(
      "should upgrade to latest Chart if chart version is " + ver,
      async () => {
        await initDb();
        const res = await app.request(`/api/seqFile/${100000 + ver}/0`);
        expect(res.status).to.equal(200);
        const seqData = msgpack.decode(await res.arrayBuffer()) as ChartSeqData;
        expect(seqData.notes).to.deep.equal(loadChart(dummyChart(), 0).notes);
        expect(seqData.notes).to.not.deep.equal(
          loadChart(dummyChart15(), 0).notes
        );
        expect(seqData.notes).to.not.deep.equal(
          loadChart(dummyChart6(), 0).notes
        );
      }
    );
  }
  for (const ver of [16, 15, 14, 13, 12, 11, 10, 9, 8, 7]) {
    test(
      "should return ChartSeqData without upgrading to latest ChartPlay if chart version is " +
        ver,
      async () => {
        await initDb();
        const res = await app.request(`/api/seqFile/${100000 + ver}/0`);
        expect(res.status).to.equal(200);
        const seqData = msgpack.decode(await res.arrayBuffer()) as ChartSeqData;
        expect(seqData.notes).to.deep.equal(loadChart(dummyChart15(), 0).notes);
        expect(seqData.notes).to.not.deep.equal(
          loadChart(dummyChart(), 0).notes
        );
        expect(seqData.notes).to.not.deep.equal(
          loadChart(dummyChart6(), 0).notes
        );
      }
    );
  }
  for (const ver of [6, 5, 4]) {
    test(
      "should return ChartSeqData without upgrading to latest ChartPlay if chart version is " +
        ver,
      async () => {
        await initDb();
        const res = await app.request(`/api/seqFile/${100000 + ver}/0`);
        expect(res.status).to.equal(200);
        const seqData = msgpack.decode(await res.arrayBuffer()) as ChartSeqData;
        expect(seqData.notes).to.deep.equal(loadChart(dummyChart6(), 0).notes);
        expect(seqData.notes).to.not.deep.equal(
          loadChart(dummyChart15(), 0).notes
        );
      }
    );
  }
  test("should return 404 for nonexistent cid", async () => {
    await initDb();
    const res = await app.request("/api/seqFile/100002/0");
    expect(res.status).to.equal(404);
    const body = await res.json();
    expect(body).to.deep.equal({ message: "chartIdNotFound" });
  });
  test("should return 404 for deleted cid", async () => {
    await initDb();
    const res = await app.request("/api/seqFile/100001/0");
    expect(res.status).to.equal(404);
    const body = await res.json();
    expect(body).to.deep.equal({ message: "chartIdNotFound" });
  });
  test("should return 404 for nonexistent lvIndex", async () => {
    await initDb();
    const res = await app.request("/api/seqFile/100000/5");
    expect(res.status).to.equal(404);
    const body = await res.json();
    expect(body).to.deep.equal({ message: "levelNotFound" });
  });
  test("should return 423 for unlisted level", async () => {
    await initDb();
    await db.collection<ChartEntryCompressed>("chart").updateOne(
      { cid: dummyCid },
      {
        $set: {
          "levelBrief.0.unlisted": true,
        },
      }
    );
    const res = await app.request("/api/seqFile/100000/0");
    expect(res.status).to.equal(423);
    const body = await res.json();
    expect(body).to.deep.equal({ message: "unlistedLevel" });
  });
  test("should return 400 for invalid cid", async () => {
    await initDb();
    const res = await app.request("/api/seqFile/invalid/0");
    expect(res.status).to.equal(400);
    const body = await res.json();
    expect(body.message).to.equal("badRequest");
    expect(body.flattened.nested.cid[0]).to.be.a("string");
  });
});
