import { ipcMain, WebContents } from "electron";
import * as v from "valibot";
import {
  SetDiscordPresenceArgs,
  SetDiscordPresenceArgsSchema,
} from "@falling-nikochan/chart";

// discord-rpcはなぜか大きいのでconnectDRPCClient()内で遅延読み込みする
import type { Client, SetActivity } from "@xhayper/discord-rpc";

const CLIENT_ID = "1581006850273444003";

let client: Client | null = null;
let connected = false;
let connecting = false;
let activities = new Map<WebContents, SetActivity>();

export function registerDiscordHandlers() {
  ipcMain.handle(
    "discord:set-discord-presence",
    (event, rawPayload: unknown) => {
      const payload = v.parse(SetDiscordPresenceArgsSchema(), rawPayload);
      updateActivity(event.sender, payload);
    }
  );

  ipcMain.handle("discord:clear-discord-presence", (event) => {
    clearActivity(event.sender);
  });
}

function initialActivity(): SetActivity {
  return {
    largeImageKey: `${process.env.BACKEND_PREFIX}/assets/app-icon-1024-apple.png`,
    largeImageUrl: process.env.BACKEND_PREFIX,
    buttons: [
      {
        label: "Open in browser",
        url: process.env.BACKEND_PREFIX!,
      },
    ],
  };
}

function formatActivity(payload: SetDiscordPresenceArgs): SetActivity {
  const activity: SetActivity = {
    ...initialActivity(),
    details: payload.details,
  };
  if (payload.isEditing) {
    activity.state = "Editing";
  }
  if (payload.ytid) {
    activity.smallImageKey = `${process.env.BACKEND_PREFIX}/og/drpThumbnail/${payload.ytid}`;
    activity.smallImageText = payload.details;
    if (payload.publicCid) {
      activity.smallImageUrl = `${process.env.BACKEND_PREFIX}/share/${payload.publicCid}`;
      activity.buttons = [
        {
          label: `Play chart #${payload.publicCid}`,
          url: `${process.env.BACKEND_PREFIX}/share/${payload.publicCid}`,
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
    const { Client } = await import("@xhayper/discord-rpc");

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
  wc: WebContents,
  payload: SetDiscordPresenceArgs
): void {
  console.log(`Discord presence update for webview-${wc.id}`);
  activities.set(wc, formatActivity(payload));
  void syncActivity();
}

export function removeActivity(wc: WebContents): void {
  if (activities.delete(wc)) {
    console.log(`Discord presence removed for webview-${wc.id}`);
  }
  void syncActivity();
}

function clearActivity(wc: WebContents): void {
  activities.delete(wc);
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
