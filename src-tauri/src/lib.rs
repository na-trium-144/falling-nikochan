mod discord;
mod fetch;
mod window;

use std::sync::Mutex;
use tauri::{Manager, RunEvent, WindowEvent};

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
            app.manage(Mutex::new(discord::DRPCState::new()));
            let app_local_data_dir = app.path().app_local_data_dir()?;
            let app_cache_dir = app.path().app_cache_dir()?;
            app.manage(fetch::FetchState::new(app_local_data_dir, app_cache_dir)?);

            window::new_window(app.handle())?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::Destroyed = event {
                let state_mtx = window.app_handle().state::<Mutex<discord::DRPCState>>();
                let mut state = state_mtx.lock().unwrap();
                state.remove_activity(window.label());
            }
        })
        .invoke_handler(tauri::generate_handler![
            discord::set_discord_presence,
            discord::clear_discord_presence,
            fetch::fetch_backend,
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
