import * as v from "valibot";

export const SetDiscordPresenceArgsSchema = () =>
  v.object({
    details: v.string(),
    isEditing: v.boolean(),
    publicCid: v.nullable(v.string()),
    ytid: v.optional(v.nullable(v.string())),
  });
export type SetDiscordPresenceArgs = v.InferOutput<
  ReturnType<typeof SetDiscordPresenceArgsSchema>
>;

export const OpenFileArgsSchema = () =>
  v.object({
    typeName: v.string(),
    extensions: v.array(v.string()),
  });
export type OpenFileArgs = v.InferOutput<ReturnType<typeof OpenFileArgsSchema>>;

const Uint8ArraySchema = () =>
  v.custom<Uint8Array>(
    (input) => input instanceof Uint8Array,
    "Expected Uint8Array"
  );

export const SaveFileAsArgsSchema = () =>
  v.object({
    defaultFileName: v.string(),
    data: Uint8ArraySchema(),
    typeName: v.string(),
    extensions: v.array(v.string()),
  });
export type SaveFileAsArgs = v.InferOutput<
  ReturnType<typeof SaveFileAsArgsSchema>
>;

export const DropChartFileIpcArgsSchema = () => v.string();
export type DropChartFileIpcArgs = v.InferOutput<
  ReturnType<typeof DropChartFileIpcArgsSchema>
>;

export const SaveChartFileAsArgsSchema = () =>
  v.object({
    defaultFileName: v.string(),
    data: Uint8ArraySchema(),
  });
export type SaveChartFileAsArgs = v.InferOutput<
  ReturnType<typeof SaveChartFileAsArgsSchema>
>;

export const SaveChartFileArgsSchema = () => Uint8ArraySchema();
export type SaveChartFileArgs = v.InferOutput<
  ReturnType<typeof SaveChartFileArgsSchema>
>;

export interface ElectronAPI {
  isElectron: boolean;
  close: () => Promise<void>;
  setDiscordPresence: (args: SetDiscordPresenceArgs) => Promise<void>;
  clearDiscordPresence: () => Promise<void>;
  isLastFocusedWindow: () => Promise<boolean>;
  onLastFocusedWindowChanged: (callback: () => void) => () => void;
  openFile: (args: OpenFileArgs) => Promise<
    | { canceled: true }
    | {
        canceled: false;
        fileName: string;
        data: Uint8Array;
      }
  >;
  saveFileAs: (
    args: SaveFileAsArgs
  ) => Promise<{ canceled: true } | { canceled: false; fileName: string }>;
  openChartFile: () => Promise<
    | { canceled: true }
    | {
        canceled: false;
        fileName: string;
        data: Uint8Array;
      }
  >;
  openInitialChartFile: () => Promise<
    | { ok: false }
    | {
        ok: true;
        fileName: string;
        data: Uint8Array;
      }
  >;
  dropChartFile: (file: File) => Promise<
    | { ok: false }
    | {
        ok: true;
        fileName: string;
        data: Uint8Array;
      }
  >;
  saveChartFileAs: (
    args: SaveChartFileAsArgs
  ) => Promise<{ canceled: true } | { canceled: false; fileName: string }>;
  saveChartFile: (data: SaveChartFileArgs) => Promise<{ fileName: string }>;
  watchChartFile: () => Promise<void>;
  unwatchChartFile: () => Promise<void>;
  onChartFileChanged: (
    callback: (payload: { fileName: string; data: Uint8Array }) => void
  ) => () => void;
}
