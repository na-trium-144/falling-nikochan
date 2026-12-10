use tauri::WebviewWindowBuilder;
use tauri_plugin_os::locale;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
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
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
