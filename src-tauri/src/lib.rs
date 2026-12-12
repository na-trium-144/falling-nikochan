mod discord;

use std::sync::{
    Mutex,
    atomic::{AtomicUsize, Ordering},
};
use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_os::locale;

static WINDOW_COUNT: AtomicUsize = AtomicUsize::new(1);

fn new_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let os_locale = locale().unwrap_or_default();
    let path = if os_locale.starts_with("ja") {
        "/ja"
    } else {
        "/en"
    };

    let label = format!("window-{}", WINDOW_COUNT.fetch_add(1, Ordering::SeqCst));
    println!("opening {}", label);

    Ok(
        WebviewWindowBuilder::new(app, label, WebviewUrl::App(path.into()))
            .title("Falling Nikochan")
            .maximized(true)
            .build()?,
    )
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // 2回起動された場合、新しいウィンドウを作る
            if let Ok(window) = new_window(app) {
                _ = window.set_focus();
            }
        }));
    }
    builder = builder
        .plugin(tauri_plugin_os::init())
        .setup(|app| {
            new_window(app.handle())?;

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
            discord::clear_discord_presence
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
