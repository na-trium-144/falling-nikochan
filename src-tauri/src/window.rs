use std::sync::atomic::{AtomicUsize, Ordering};
use tauri::{AppHandle, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window};
use tauri_plugin_os::locale;

static WINDOW_COUNT: AtomicUsize = AtomicUsize::new(1);

pub fn new_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let os_locale = locale().unwrap_or_default();
    let path = if os_locale.starts_with("ja") {
        "/ja"
    } else {
        "/en"
    };

    let label = format!("window-{}", WINDOW_COUNT.fetch_add(1, Ordering::SeqCst));
    println!("opening {}: {}", label, path);

    Ok(
        WebviewWindowBuilder::new(app, label, WebviewUrl::App(path.into()))
            .title("Falling Nikochan")
            .maximized(true)
            .on_document_title_changed(|window, title| {
                _ = window.set_title(&title);
            })
            .build()?,
    )
}

#[tauri::command]
pub async fn open(app: AppHandle, window: Window, path: String) -> Result<(), String> {
    if path.starts_with("/") {
        let label = format!("window-{}", WINDOW_COUNT.fetch_add(1, Ordering::SeqCst));
        println!("opening {}: {}", label, path);

        let mut builder = WebviewWindowBuilder::new(
            &app,
            label,
            WebviewUrl::App(path.trim_start_matches('/').into()),
        )
        .title("Falling Nikochan")
        .on_document_title_changed(|window, title| {
            _ = window.set_title(&title);
        });
        if window.is_maximized().unwrap_or(false) {
            builder = builder.maximized(true);
        } else {
            let scale_factor = window.scale_factor().unwrap_or(1.);
            let logical_inner_size = window
                .inner_size()
                .map(|s| s.to_logical::<f64>(scale_factor));
            if let Ok(logical_inner_size) = logical_inner_size {
                builder = builder.inner_size(logical_inner_size.width, logical_inner_size.height);
            }
        }

        builder.build().map_err(|e| e.to_string())?;
        Ok(())
    } else {
        Err("invalid path".to_string())
    }
}

// closeは getCurrentWebviewWindow().close(); でできるのでコマンドを作る必要はない
