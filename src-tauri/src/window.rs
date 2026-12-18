use std::{
    borrow::Cow,
    sync::atomic::{AtomicUsize, Ordering},
};
use tauri::{
    AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window, Wry,
    webview::PlatformWebview,
};
use tauri_plugin_os::locale;

static WINDOW_COUNT: AtomicUsize = AtomicUsize::new(1);

fn new_window<'a>(
    app: &'a AppHandle,
    mut path: Cow<'static, str>,
) -> WebviewWindowBuilder<'a, Wry, AppHandle> {
    let os_locale = locale().unwrap_or_default();

    if path == "/" {
        path = if os_locale.starts_with("ja") {
            "/ja".into()
        } else {
            "/en".into()
        };
    }

    let label = format!("window-{}", WINDOW_COUNT.fetch_add(1, Ordering::SeqCst));
    println!("opening {}: {}", label, path);

    let url = WebviewUrl::App(path.trim_start_matches('/').into());

    WebviewWindowBuilder::new(app, label.clone(), url)
        .title("Falling Nikochan")
        .data_directory(
            app.path()
                .temp_dir()
                .unwrap()
                .join("net.utcode.nikochan.tauri")
                .join(&label),
        )
        .min_inner_size(768.0, 384.0)
        .on_document_title_changed(|window, title| {
            _ = window.set_title(&title);
        })
}
pub fn build_initial_window<'a>(app: &'a AppHandle) -> tauri::Result<WebviewWindow> {
    let window = new_window(app, "/".into()).maximized(true).build()?;
    window.with_webview(config_webview)?;
    Ok(window)
}

fn config_webview(webview: PlatformWebview) {
    #[cfg(windows)]
    unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            COREWEBVIEW2_TRACKING_PREVENTION_LEVEL_NONE, ICoreWebView2_13, ICoreWebView2Profile3,
        };
        use windows::core::Interface;

        let core = webview.controller().CoreWebView2().unwrap();
        let profile = core.cast::<ICoreWebView2_13>().unwrap().Profile().unwrap();
        profile
            .cast::<ICoreWebView2Profile3>()
            .unwrap()
            .SetPreferredTrackingPreventionLevel(COREWEBVIEW2_TRACKING_PREVENTION_LEVEL_NONE)
            .unwrap();
    }
}

#[tauri::command]
pub async fn open(app: AppHandle, window: Window, path: String) -> Result<(), String> {
    let mut builder = new_window(&app, path.into());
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

    let window = builder.build().map_err(|e| e.to_string())?;
    window
        .with_webview(config_webview)
        .map_err(|e| e.to_string())?;
    Ok(())
}

// closeは getCurrentWebviewWindow().close(); でできるのでコマンドを作る必要はない
