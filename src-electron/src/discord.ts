import { Client, type SetActivity } from "@xhayper/discord-rpc";
import type { BrowserWindow } from "electron";

const CLIENT_ID = "1581006850273444003";

export interface DiscordPresencePayload {
  details: string;
  isEditing: boolean;
  publicCid: string | null;
  ytid?: string | null;
}

export class DRPCState {
  private client: Client | null = null;
  private connected = false;
  private connecting = false;
  private activities = new Map<BrowserWindow, SetActivity>();
  private readonly backendPrefix: string;

  constructor(backendPrefix: string) {
    this.backendPrefix = backendPrefix.replace(/\/+$/, "");
    void this.connect();
  }

  private get largeImage(): string {
    return `${this.backendPrefix}/assets/app-icon-1024-apple.png`;
  }

  private drpThumbnailImage(ytid: string): string {
    return `${this.backendPrefix}/og/drpThumbnail/${ytid}`;
  }

  private initialActivity(): SetActivity {
    return {
      largeImageKey: this.largeImage,
      largeImageUrl: this.backendPrefix,
      buttons: [
        {
          label: "Open in browser",
          url: this.backendPrefix,
        },
      ],
    };
  }

  formatActivity(payload: DiscordPresencePayload): SetActivity {
    const activity: SetActivity = {
      largeImageKey: this.largeImage,
      largeImageUrl: this.backendPrefix,
      details: payload.details,
      buttons: payload.publicCid
        ? [
            {
              label: `Play chart #${payload.publicCid}`,
              url: `${this.backendPrefix}/share/${payload.publicCid}`,
            },
          ]
        : [
            {
              label: "Open in browser",
              url: this.backendPrefix,
            },
          ],
    };

    if (payload.ytid) {
      activity.smallImageKey = this.drpThumbnailImage(payload.ytid);
      activity.smallImageText = payload.details;
      if (payload.publicCid) {
        activity.smallImageUrl = `${this.backendPrefix}/share/${payload.publicCid}`;
      }
    }

    if (payload.isEditing) {
      activity.state = "Editing";
    }

    return activity;
  }

  private async connect(): Promise<void> {
    if (this.connected || this.connecting) {
      return;
    }
    this.connecting = true;
    try {
      const client = new Client({ clientId: CLIENT_ID });
      client.on("disconnected", () => {
        if (this.client === client) {
          this.connected = false;
          this.client = null;
        }
      });
      await client.login();
      console.log("Discord IPC connected");
      this.client = client;
      this.connected = true;
      await this.syncActivity();
    } catch (e) {
      console.log(
        "Discord IPC connection failed:",
        e instanceof Error ? e.message : String(e)
      );
      this.connected = false;
      this.client = null;
    } finally {
      this.connecting = false;
    }
  }

  updateActivity(win: BrowserWindow, payload: DiscordPresencePayload): void {
    console.log(`Discord presence update for window-${win.id}`);
    this.activities.set(win, this.formatActivity(payload));
    void this.syncActivity();
  }

  removeActivity(win: BrowserWindow): void {
    if (this.activities.delete(win)) {
      console.log(`Discord presence removed for window-${win.id}`);
    }
    void this.syncActivity();
  }

  clearActivity(win: BrowserWindow): void {
    this.activities.delete(win);
    void this.syncActivity();
  }

  private async syncActivity(): Promise<void> {
    if (!this.connected || !this.client) {
      await this.connect();
      return;
    }
    // 開いているアクティビティのうち一番最初に起動したものを表示する
    const first = this.activities.values().next();
    const currentActivity = first.done ? this.initialActivity() : first.value;
    try {
      await this.client.user?.setActivity(currentActivity);
    } catch (e) {
      console.log("Error in Discord IPC:", e);
      await this.client.destroy().catch(() => undefined);
      this.client = null;
      this.connected = false;
    }
  }

  async disconnect(): Promise<void> {
    if (this.connected && this.client) {
      try {
        await this.client.user?.clearActivity();
      } catch {
        // ignore clear errors
      }
      try {
        await this.client.destroy();
      } catch {
        // ignore destroy errors
      }
      this.client = null;
      this.connected = false;
      console.log("Discord IPC disconnected");
    }
  }
}
