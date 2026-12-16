use discord_rich_presence::{DiscordIpc, DiscordIpcClient, activity};
use indexmap::IndexMap;
use std::sync::Mutex;
use tauri::{Manager, Window};

const CLIENT_ID: &str = "1581006850273444003";

pub struct DRPCState {
    client: DiscordIpcClient,
    connected: bool,
    activities: IndexMap<String, activity::Activity<'static>>,
}

impl DRPCState {
    pub fn new() -> Self {
        let mut state = Self {
            client: DiscordIpcClient::new(CLIENT_ID),
            connected: false,
            activities: IndexMap::new(),
        };
        state.connect();

        state
    }

    fn connect(&mut self) {
        _ = self.client.close();
        match self.client.connect() {
            Ok(_) => {
                println!("Discord IPC connected");
                _ = self.client.set_activity(initial_activity());
                self.connected = true;
            }
            Err(e) => {
                println!("Discord IPC connection failed: {}", e);
                self.connected = false;
            }
        }
    }

    pub fn disconnect(&mut self) {
        if self.connected {
            _ = self.client.clear_activity();
            _ = self.client.close();
            println!("Discord IPC disconnected");
            self.connected = false;
        }
    }

    pub fn update_activity(&mut self, label: &str, activity: activity::Activity<'static>) {
        println!("Discord presence update for {}", label);
        self.activities.insert(label.to_string(), activity);
        self.sync_activity();
    }

    pub fn remove_activity(&mut self, label: &str) {
        println!("Discord presence removed for {}", label);
        self.activities.shift_remove(label);
        self.sync_activity();
    }

    fn sync_activity(&mut self) {
        if !self.connected {
            self.connect();
        }
        if self.connected {
            // 開いているアクティビティのうち一番最初に起動したものを表示する
            let current_activity = if let Some(a) = self.activities.first() {
                a.1.clone()
            } else {
                initial_activity()
            };
            if self.client.set_activity(current_activity).is_err() {
                println!("Error in Discord IPC");
                _ = self.client.close();
                self.connected = false;
            }
        }
    }
}

const LARGE_IMAGE: &str = concat!(env!("BACKEND_PREFIX"), "/assets/app-icon-1024-apple.png");
fn drp_thumnail_image(ytid: String) -> String {
    format!("{}/og/drpThumbnail/{}", env!("BACKEND_PREFIX"), ytid)
}

fn initial_activity() -> activity::Activity<'static> {
    let assets = activity::Assets::new()
        .large_image(LARGE_IMAGE)
        .large_url(env!("BACKEND_PREFIX"));
    let mut a = activity::Activity::new().assets(assets);
    a = a.buttons(vec![activity::Button::new(
        "Open in browser",
        env!("BACKEND_PREFIX"),
    )]);
    a
}

fn format_activity(
    details: String,
    is_editing: bool,
    public_cid: Option<String>,
    ytid: Option<String>,
) -> activity::Activity<'static> {
    let mut assets = activity::Assets::new()
        .large_image(LARGE_IMAGE)
        .large_url(env!("BACKEND_PREFIX"));
    if let Some(ytid) = ytid {
        assets = assets
            .small_image(drp_thumnail_image(ytid))
            .small_text(details.clone());
        if let Some(cid) = public_cid.clone() {
            assets = assets.small_url(format!("{}/share/{}", env!("BACKEND_PREFIX"), cid));
        }
    }
    let mut a = activity::Activity::new().assets(assets).details(details);
    if is_editing {
        a = a.state("Editing");
    }
    if let Some(cid) = public_cid {
        a = a.buttons(vec![activity::Button::new(
            format!("Play chart #{}", cid),
            format!("{}/share/{}", env!("BACKEND_PREFIX"), cid),
        )]);
    } else {
        a = a.buttons(vec![activity::Button::new(
            "Open in browser",
            env!("BACKEND_PREFIX"),
        )]);
    }
    a
}

#[tauri::command]
pub fn set_discord_presence(
    window: Window,
    state_mtx: tauri::State<Mutex<DRPCState>>,
    details: String,
    is_editing: bool,
    public_cid: Option<String>,
    ytid: Option<String>,
) {
    let mut state = state_mtx.lock().unwrap();
    state.update_activity(
        window.label(),
        format_activity(details, is_editing, public_cid, ytid),
    );
}

#[tauri::command]
pub fn clear_discord_presence(window: Window, state_mtx: tauri::State<Mutex<DRPCState>>) {
    let mut state = state_mtx.lock().unwrap();
    state.activities.shift_remove(window.label());
    state.sync_activity();
}

pub fn remove_activity(window: &Window) {
    let state_mtx = window.app_handle().state::<Mutex<DRPCState>>();
    let mut state = state_mtx.lock().unwrap();
    state.remove_activity(window.label());
}
