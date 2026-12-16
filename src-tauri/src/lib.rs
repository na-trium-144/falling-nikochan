mod discord;
mod window;

use std::sync::Mutex;
use tauri::{Manager, RunEvent, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // 2回起動された場合、非表示ウィンドウを表示する（なければ新規作成）
            _ = window::show_window(app, "/".into(), None);
        }));
    }
    builder = builder
        .plugin(tauri_plugin_os::init())
        .setup(|app| {
            app.manage(Mutex::new(discord::DRPCState::new()));
            app.manage(Mutex::new(window::WindowManager::new()));

            window::build_initial_window(app.handle())?;
            window::prepare_hidden_window(app.handle())?;

            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                let app = window.app_handle();
                discord::remove_activity(window);
                _ = window::hide_window(window);
                if window::all_window_hidden(app) {
                    for (_, w) in app.webview_windows() {
                        let _ = w.destroy();
                    }
                    app.exit(0);
                }
            }
            WindowEvent::Destroyed => {
                discord::remove_activity(window);
                window::on_window_destroyed(window);
            }
            _ => {}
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
