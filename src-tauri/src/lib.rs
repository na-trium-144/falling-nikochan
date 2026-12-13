mod discord;
mod window;

use std::sync::
    Mutex
;
use tauri::{Manager, RunEvent, };

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // 2回起動された場合、新しいウィンドウを作る
            if let Ok(window) = window::new_window(app) {
                _ = window.set_focus();
            }
        }));
    }
    builder = builder
        .plugin(tauri_plugin_os::init())
        .setup(|app| {
            window::new_window(app.handle())?;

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
        .invoke_handler(tauri::generate_handler![
            discord::set_discord_presence,
            discord::clear_discord_presence,
            window::open,
        ]);

    let app = builder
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
