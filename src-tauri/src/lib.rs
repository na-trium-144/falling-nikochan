mod discord;

use std::sync::Mutex;
use tauri::{Manager, RunEvent, WebviewWindowBuilder};
use tauri_plugin_os::locale;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_os::init())
        .setup(|app| {
            let os_locale = locale().unwrap_or_default();
            let path = if os_locale.starts_with("ja") {
                "/ja?utm_source=nikochan.tauri"
            } else {
                "/en?utm_source=nikochan.tauri"
            };
            WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::App(path.into()))
                .title("Falling Nikochan")
                .maximized(true)
                .build()?;
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            app.manage(Mutex::new(discord::DRPCState::new()));

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![discord::update_discord_presence])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            app_handle
                .state::<Mutex<discord::DRPCState>>()
                .lock()
                .unwrap()
                .disconnect();
        }
    })
}
