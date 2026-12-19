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
  };
}
