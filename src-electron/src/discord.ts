import { Client, type SetActivity } from "@xhayper/discord-rpc";
import { BrowserWindow, ipcMain } from "electron";

const CLIENT_ID = "1581006850273444003";
const BACKEND_PREFIX = "https://nikochan.utcode.net";

let client: Client | null = null;
let connected = false;
let connecting = false;
let activities = new Map<BrowserWindow, SetActivity>();

interface DiscordPresencePayload {
  details: string;
  isEditing: boolean;
  publicCid: string | null;
  ytid?: string | null;
}

export function registerDiscordHandlers() {
  ipcMain.handle(
    "discord:set-discord-presence",
    (event, payload: DiscordPresencePayload) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win) {
        return;
      }
      updateActivity(win, payload);
    }
  );

  ipcMain.handle("discord:clear-discord-presence", (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) {
      return;
    }
    clearActivity(win);
  });
}

function initialActivity(): SetActivity {
  return {
    largeImageKey: `${BACKEND_PREFIX}/assets/app-icon-1024-apple.png`,
    largeImageUrl: BACKEND_PREFIX,
    buttons: [
      {
        label: "Open in browser",
        url: BACKEND_PREFIX,
      },
    ],
  };
}

function formatActivity(payload: DiscordPresencePayload): SetActivity {
  const activity: SetActivity = {
    ...initialActivity(),
    details: payload.details,
  };
  if (payload.isEditing) {
    activity.state = "Editing";
  }
  if (payload.ytid) {
    activity.smallImageKey = `${BACKEND_PREFIX}/og/drpThumbnail/${payload.ytid}`;
    activity.smallImageText = payload.details;
    if (payload.publicCid) {
      activity.smallImageUrl = `${BACKEND_PREFIX}/share/${payload.publicCid}`;
      activity.buttons = [
        {
          label: `Play chart #${payload.publicCid}`,
          url: `${BACKEND_PREFIX}/share/${payload.publicCid}`,
        },
      ];
    }
  }
  return activity;
}

export async function connectDRPCClient(): Promise<void> {
  if (connected || connecting) {
    return;
  }
  connecting = true;
  try {
    const newClient = new Client({ clientId: CLIENT_ID });
    newClient.on("disconnected", () => {
      if (newClient === client) {
        connected = false;
        client = null;
      }
    });
    await newClient.login();
    console.log("Discord IPC connected");
    client = newClient;
    connected = true;
    await syncActivity();
  } catch (e) {
    console.log(
      "Discord IPC connection failed:",
      e instanceof Error ? e.message : String(e)
    );
    connected = false;
    client = null;
  } finally {
    connecting = false;
  }
}

function updateActivity(
  win: BrowserWindow,
  payload: DiscordPresencePayload
): void {
  console.log(`Discord presence update for window-${win.id}`);
  activities.set(win, formatActivity(payload));
  void syncActivity();
}

export function removeActivity(win: BrowserWindow): void {
  if (activities.delete(win)) {
    console.log(`Discord presence removed for window-${win.id}`);
  }
  void syncActivity();
}

function clearActivity(win: BrowserWindow): void {
  activities.delete(win);
  void syncActivity();
}

async function syncActivity(): Promise<void> {
  if (!connected || !client) {
    await connectDRPCClient();
  }
  if (client) {
    // 開いているアクティビティのうち一番最初に起動したものを表示する
    const first = activities.values().next();
    const currentActivity = first.done ? initialActivity() : first.value;
    try {
      await client.user?.setActivity(currentActivity);
    } catch (e) {
      console.log("Error in Discord IPC:", e);
      await client.destroy().catch(() => undefined);
      client = null;
      connected = false;
    }
  }
}

export async function disconnectDRPCClient(): Promise<void> {
  if (connected && client) {
    try {
      await client.user?.clearActivity();
    } catch {
      // ignore clear errors
    }
    try {
      await client.destroy();
    } catch {
      // ignore destroy errors
    }
    client = null;
    connected = false;
    console.log("Discord IPC disconnected");
  }
}
