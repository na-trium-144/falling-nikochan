declare module "ace-builds/src-min-noconflict/*";
declare module "*?raw" {
  const content: string;
  export default content;
}

interface Window {
  electronAPI?: import("@falling-nikochan/chart").ElectronAPI;
}
