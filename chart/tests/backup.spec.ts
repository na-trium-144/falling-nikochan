import { describe, test } from "node:test";
import { expect } from "chai";
import {
  applyBrowserBackup,
  BROWSER_BACKUP_APP,
  BROWSER_BACKUP_VERSION,
  exportStorageToBackup,
  formatBackupFileName,
  parseBrowserBackup,
  serializeBrowserBackup,
  type StorageLike,
} from "../src/backup.js";

function createMemoryStorage(
  initial: Record<string, string> = {}
): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    clear() {
      map.clear();
    },
  };
}

describe("browser backup", () => {
  test("exports, serializes, parses, and restores storage entries", () => {
    const source = createMemoryStorage({
      theme: "dark",
      "recent-play": '["102399"]',
      "best-102399-abcd1234": '{"result":"日本語テスト"}',
      empty: "",
    });
    const timestamp = new Date("2027-01-02T12:00:00.000Z");
    const backup = exportStorageToBackup(source, timestamp);

    expect(backup.version).to.equal(BROWSER_BACKUP_VERSION);
    expect(backup.app).to.equal(BROWSER_BACKUP_APP);
    expect(backup.exportedAt).to.equal("2027-01-02T12:00:00.000Z");
    expect(Object.keys(backup.data)).to.deep.equal([
      "best-102399-abcd1234",
      "empty",
      "recent-play",
      "theme",
    ]);

    const json = serializeBrowserBackup(backup);
    const parsed = parseBrowserBackup(json);
    expect(parsed).to.deep.equal(backup);

    const target = createMemoryStorage({ stale: "should-be-cleared" });
    const count = applyBrowserBackup(target, parsed);
    expect(count).to.equal(4);
    expect(target.length).to.equal(4);
    expect(target.getItem("stale")).to.equal(null);
    expect(target.getItem("theme")).to.equal("dark");
    expect(target.getItem("recent-play")).to.equal('["102399"]');
    expect(target.getItem("best-102399-abcd1234")).to.equal(
      '{"result":"日本語テスト"}'
    );
    expect(target.getItem("empty")).to.equal("");
  });

  test("handles empty backup data and clears existing storage", () => {
    const backup = parseBrowserBackup(
      JSON.stringify({
        version: 1,
        app: "falling-nikochan",
        exportedAt: "2027-01-02T12:00:00.000Z",
        data: {},
      })
    );
    const target = createMemoryStorage({ old: "value" });
    expect(applyBrowserBackup(target, backup)).to.equal(0);
    expect(target.length).to.equal(0);
  });

  test("rejects malformed or incompatible backup files", () => {
    const invalidInputs = [
      "{not json",
      "[]",
      "null",
      '"hello"',
      JSON.stringify({
        version: 2,
        app: "falling-nikochan",
        exportedAt: "2027-01-02T12:00:00.000Z",
        data: {},
      }),
      JSON.stringify({
        version: 1,
        app: "other-app",
        exportedAt: "2027-01-02T12:00:00.000Z",
        data: {},
      }),
      JSON.stringify({
        version: 1,
        app: "falling-nikochan",
        data: {},
      }),
      JSON.stringify({
        version: 1,
        app: "falling-nikochan",
        exportedAt: "2027-01-02T12:00:00.000Z",
        data: [],
      }),
      JSON.stringify({
        version: 1,
        app: "falling-nikochan",
        exportedAt: "2027-01-02T12:00:00.000Z",
        data: { score: 123 },
      }),
      '{"version":1,"app":"falling-nikochan","exportedAt":"2027-01-02T12:00:00.000Z","data":{"__proto__":"x"}}',
      '{"version":1,"app":"falling-nikochan","exportedAt":"2027-01-02T12:00:00.000Z","data":{"constructor":"x"}}',
      '{"version":1,"app":"falling-nikochan","exportedAt":"2027-01-02T12:00:00.000Z","data":{"prototype":"x"}}',
    ];
    for (const input of invalidInputs) {
      expect(() => parseBrowserBackup(input), input).to.throw();
    }
  });

  test("formats backup file name with local date and time", () => {
    const fileName = formatBackupFileName(new Date(2027, 0, 2, 9, 5, 3));
    expect(fileName).to.equal("falling-nikochan-backup-20270102-090503.json");
  });
});
