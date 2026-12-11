use std::sync::Mutex;

use discord_rich_presence::{DiscordIpc, DiscordIpcClient, activity};

const CLIENT_ID: &str = "1581006850273444003";

pub struct DRPCState {
    client: DiscordIpcClient,
    connected: bool,
}
impl DRPCState {
    pub fn new() -> Self {
        let mut state = Self {
            client: DiscordIpcClient::new(CLIENT_ID),
            connected: false,
        };
        state.connect();

        state
    }

    fn connect(&mut self) {
        _ = self.client.close();
        match self.client.connect() {
            Ok(_) => {
                println!("Discord IPC connected");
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
            _ = self.client.close();
            println!("Discord IPC disconnected");
            self.connected = false;
        }
    }
}

#[tauri::command]
pub fn update_discord_presence(state_mtx: tauri::State<Mutex<DRPCState>>, msg: String) {
    let mut state = state_mtx.lock().unwrap();
    if !state.connected {
        state.connect();
    }
    if state.connected {
        let a = activity::Activity::new().state(msg).details("てすと");
        _ = state.client.set_activity(a);
    }
}
