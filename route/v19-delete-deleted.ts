import { MongoClient } from "mongodb";
import { ChartEntryCompressed } from "./src/api/chart";
import dotenv from "dotenv";
import { dirname, join } from "node:path";
dotenv.config({ path: join(dirname(process.cwd()), ".env") });

if (!process.env.MONGODB_URI) {
  throw new Error("MONGODB_URI is not set");
}

const client = new MongoClient(process.env.MONGODB_URI!);
try {
  await client.connect();
  const db = client.db("nikochan");
  for await (const chart of db.collection<ChartEntryCompressed>("chart").find({
    deleted: true,
  })) {
    console.log(`Deleting ${chart.cid}`);
    await db.collection<ChartEntryCompressed>("chart").updateOne(
      { cid: chart.cid },
      {
        $set: {
          levelsCompressed: null,
          deleted: true,
          published: false,
          offset: 0,
          ytId: "",
          title: "",
          composer: "",
          chartCreator: "",
          normalizedText: "",
          pServerHash: null,
          pRandomSalt: null,
          ip: [],
          levelBrief: [],
        },
      }
    );
  }
} finally {
  await client.close();
}
