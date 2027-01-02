import * as v from "valibot";

export const BROWSER_BACKUP_APP = "falling-nikochan" as const;
export const BROWSER_BACKUP_VERSION = 1 as const;

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export const BrowserBackupSchema = () =>
  v.object({
    version: v.literal(BROWSER_BACKUP_VERSION),
    app: v.literal(BROWSER_BACKUP_APP),
    exportedAt: v.string(),
    data: v.record(v.string(), v.string()),
  });
export type BrowserBackup = v.InferOutput<
  ReturnType<typeof BrowserBackupSchema>
>;

export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  clear(): void;
}

function hasUnsafeKeys(record: Record<string, unknown>): boolean {
  return Object.keys(record).some((key) => UNSAFE_KEYS.has(key));
}

function copySortedData(input: Record<string, string>): Record<string, string> {
  const sorted: Record<string, string> = {};
  for (const key of Object.keys(input).sort()) {
    if (UNSAFE_KEYS.has(key)) {
      throw new Error(`Unsafe storage key in backup: ${key}`);
    }
    sorted[key] = input[key];
  }
  return sorted;
}

export function exportStorageToBackup(
  storage: StorageLike,
  exportedAt: Date = new Date()
): BrowserBackup {
  const entries: Record<string, string> = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key === null || UNSAFE_KEYS.has(key)) {
      continue;
    }
    const value = storage.getItem(key);
    if (value !== null) {
      entries[key] = value;
    }
  }
  return {
    version: BROWSER_BACKUP_VERSION,
    app: BROWSER_BACKUP_APP,
    exportedAt: exportedAt.toISOString(),
    data: copySortedData(entries),
  };
}

export function serializeBrowserBackup(backup: BrowserBackup): string {
  return JSON.stringify(backup, null, 2) + "\n";
}

export function parseBrowserBackup(jsonText: string): BrowserBackup {
  const parsed: unknown = JSON.parse(jsonText);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Backup root must be a JSON object");
  }
  const rawData = (parsed as Record<string, unknown>).data;
  if (
    typeof rawData !== "object" ||
    rawData === null ||
    Array.isArray(rawData)
  ) {
    throw new Error("Backup data must be a JSON object");
  }
  if (hasUnsafeKeys(rawData as Record<string, unknown>)) {
    throw new Error("Backup data contains forbidden key");
  }
  const validated = v.parse(BrowserBackupSchema(), parsed);
  return {
    version: validated.version,
    app: validated.app,
    exportedAt: validated.exportedAt,
    data: copySortedData(validated.data),
  };
}

export function applyBrowserBackup(
  storage: StorageLike,
  backup: BrowserBackup
): number {
  const entries = Object.entries(backup.data);
  for (const [key] of entries) {
    if (UNSAFE_KEYS.has(key)) {
      throw new Error(`Unsafe storage key in backup: ${key}`);
    }
  }
  storage.clear();
  for (const [key, value] of entries) {
    storage.setItem(key, value);
  }
  return entries.length;
}

export function formatBackupFileName(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `falling-nikochan-backup-${y}${m}${d}-${hh}${mm}${ss}.json`;
}
