mod discord;
mod focus;
mod fetch;
mod window;

use rfd::{MessageButtons, MessageDialog, MessageLevel};
#[cfg(not(windows))]
use std::net::TcpListener;
use std::{panic, sync::Mutex, time::Duration};
use tauri::{Manager, RunEvent, WindowEvent};

#[cfg(not(windows))]
fn available_port() -> u16 {
    TcpListener::bind("localhost:0")
        .expect("Failed to bind an available port")
        .local_addr()
        .expect("Failed to get local address")
        .port()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let default_hook = panic::take_hook();
    panic::set_hook(Box::new(move |panic_info| {
        default_hook(panic_info);
        let backtrace = std::backtrace::Backtrace::force_capture();
        let message = format!("{}\n\n{:#?}", panic_info, backtrace);
        MessageDialog::new()
            .set_level(MessageLevel::Error)
            .set_title("Falling Nikochan - Panic")
            .set_description(message)
            .set_buttons(MessageButtons::Ok)
            .show();
    }));

    let mut builder = tauri::Builder::default().plugin(tauri_plugin_store::Builder::new().build());
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // 2回起動された場合、新しいウィンドウを作る
            if let Ok(window) = window::build_initial_window(app) {
                _ = window.set_focus();
                focus::update_focus(app, window.label());
            }
        }));
    }
    builder = builder
        .plugin(tauri_plugin_os::init())
        .setup(|app| {
            #[cfg(not(windows))]
            {
                let port = available_port();
                app.handle()
                    .plugin(tauri_plugin_localhost::Builder::new(port).build())?;
                app.manage(window::WebviewPort(port));
            }

            // store.jsonはrust側で1回初期化した後、
            // frontendのinstrumentation-client.tsでgetStore()して読み込み
            // localStorageを置き換えて使う
            tauri_plugin_store::StoreBuilder::new(app, "store.json")
                .auto_save(Duration::from_millis(2000))
                .build()?;

            app.manage(Mutex::new(focus::LastFocusedWindow::new()));
            app.manage(Mutex::new(discord::DRPCState::new()));
            let app_local_data_dir = app.path().app_local_data_dir()?;
            let app_cache_dir = app.path().app_cache_dir()?;
            app.manage(fetch::FetchState::new(app_local_data_dir, app_cache_dir)?);

            let window = window::build_initial_window(app.handle())?;
            focus::update_focus(app.app_handle(), window.label());

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::Focused(true) = event {
                focus::update_focus(window.app_handle(), window.label());
            }
            if let WindowEvent::Destroyed = event {
                discord::remove_activity(window);
            }
        })
        .invoke_handler(tauri::generate_handler![
            // build.rsのAppManifestにも追加する必要がある
            discord::set_discord_presence,
            discord::clear_discord_presence,
            fetch::fetch_backend,
            window::open,
            focus::is_last_focused_window,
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
