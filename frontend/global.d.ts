declare module "ace-builds/src-min-noconflict/*";
declare module "*?raw" {
  const content: string;
  export default content;
}

interface Window {
  electronAPI?: {
    isElectron: boolean;
    close: () => Promise<void>;
    setDiscordPresence: (args: {
      details: string;
      isEditing: boolean;
      publicCid: string | null;
      ytid?: string | null;
    }) => Promise<void>;
    clearDiscordPresence: () => Promise<void>;
    isLastFocusedWindow: () => Promise<boolean>;
    onLastFocusedWindowChanged: (callback: () => void) => () => void;
    openFile: (args: { typeName: string; extensions: string[] }) => Promise<
      | { canceled: true }
      | {
          canceled: false;
          fileName: string;
          data: Uint8Array;
        }
    >;
    saveFileAs: (args: {
      defaultFileName: string;
      data: Uint8Array;
      typeName: string;
      extensions: string[];
    }) => Promise<{ canceled: true } | { canceled: false; fileName: string }>;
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
    saveChartFileAs: (args: {
      defaultFileName: string;
      data: Uint8Array;
    }) => Promise<{ canceled: true } | { canceled: false; fileName: string }>;
    saveChartFile: (data: Uint8Array) => Promise<{ fileName: string }>;
    watchChartFile: () => Promise<void>;
    unwatchChartFile: () => Promise<void>;
    onChartFileChanged: (
      callback: (payload: { fileName: string; data: Uint8Array }) => void
    ) => () => void;
  };
}
