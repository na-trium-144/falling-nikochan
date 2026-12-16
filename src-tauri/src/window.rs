use std::{
    borrow::Cow,
    collections::{HashSet, VecDeque},
    sync::Mutex,
};
use tauri::{
    AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window, Wry,
    webview::PlatformWebview,
};
use tauri_plugin_os::locale;

const INITIAL_WINDOW_COUNT: usize = 3;

pub struct WindowManager {
    window_count: usize,
    hidden_windows: VecDeque<String>,
    visible_windows: HashSet<String>,
}

impl WindowManager {
    pub fn new() -> Self {
        Self {
            window_count: 0,
            hidden_windows: VecDeque::new(),
            visible_windows: HashSet::new(),
        }
    }
    fn new_label(&mut self) -> String {
        self.window_count += 1;
        return format!("window-{}", self.window_count);
    }
}

// add_initial_webviewとprepare_hidden_webviewで共通のwindow初期化
fn new_window_builder<'a>(
    app: &'a AppHandle,
    label: String,
    url: WebviewUrl,
) -> WebviewWindowBuilder<'a, Wry, AppHandle> {
    WebviewWindowBuilder::new(app, label, url)
        .title("Falling Nikochan")
        .on_document_title_changed(|window, title| {
            _ = window.set_title(&title);
        })
}
// builderで指定できない with_webview() で行う処理
fn config_webview(_webview: PlatformWebview) {
    #[cfg(windows)]
    unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            COREWEBVIEW2_TRACKING_PREVENTION_LEVEL_NONE, ICoreWebView2_13, ICoreWebView2Profile3,
        };
        use windows::core::Interface;

        let core = _webview.controller().CoreWebView2().unwrap();
        let profile = core.cast::<ICoreWebView2_13>().unwrap().Profile().unwrap();
        profile
            .cast::<ICoreWebView2Profile3>()
            .unwrap()
            .SetPreferredTrackingPreventionLevel(COREWEBVIEW2_TRACKING_PREVENTION_LEVEL_NONE)
            .unwrap();
    }
}

fn resolve_path(path: Cow<'static, str>) -> Cow<'static, str> {
    if path == "/" {
        let os_locale = locale().unwrap_or_default();
        if os_locale.starts_with("ja") {
            "/ja".into()
        } else {
            "/en".into()
        }
    } else {
        path
    }
}
pub fn build_initial_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let path = resolve_path("/".into());
    let url = WebviewUrl::App(path.trim_start_matches('/').into());
    let label = {
        let manager_mtx = app.state::<Mutex<WindowManager>>();
        let mut manager = manager_mtx.lock().unwrap();
        let label = manager.new_label();
        manager.visible_windows.insert(label.clone());
        label
    };
    println!("opening initial {}: {}", label, path);
    let window = new_window_builder(app, label, url)
        .maximized(true)
        .build()?;
    window.with_webview(config_webview)?;
    Ok(window)
}
pub fn prepare_hidden_window(app: &AppHandle) -> tauri::Result<()> {
    let need_hidden_window = || {
        let manager_mtx = app.state::<Mutex<WindowManager>>();
        let manager = manager_mtx.lock().unwrap();
        manager.hidden_windows.len() + manager.visible_windows.len() < INITIAL_WINDOW_COUNT
            || manager.hidden_windows.len() < 1
    };
    while need_hidden_window() {
        let label = {
            let manager_mtx = app.state::<Mutex<WindowManager>>();
            let mut manager = manager_mtx.lock().unwrap();
            let label = manager.new_label();
            manager.hidden_windows.push_back(label.clone());
            label
        };
        println!("opening hidden {}", label);
        let window =
            WebviewWindowBuilder::new(app, label.clone(), WebviewUrl::App("/blank".into()))
                .title("Falling Nikochan")
                .on_document_title_changed(|window, title| {
                    _ = window.set_title(&title);
                })
                .visible(false)
                .build()?;
        window.with_webview(config_webview)?;
    }
    Ok(())
}

pub fn show_window(
    app: &AppHandle,
    path: Cow<'static, str>,
    source_window: Option<&Window>,
) -> anyhow::Result<WebviewWindow> {
    let path = resolve_path(path);

    let label = {
        let manager_mtx = app.state::<Mutex<WindowManager>>();
        let mut manager = manager_mtx.lock().unwrap();
        let label = manager
            .hidden_windows
            .pop_front()
            .expect("No hidden window available");
        manager.visible_windows.insert(label.clone());
        label
    };
    let target = app.get_webview_window(&label).expect("Window not found");
    println!("showing {}: {}", label, path);

    let url = target
        .url()?
        .join(format!("/{}", path.trim_start_matches('/')).as_str())?;
    target.navigate(url)?;

    if let Some(src) = source_window {
        if src.is_maximized().unwrap_or(false) {
            _ = target.maximize();
        } else {
            if target.is_maximized().unwrap_or(false) {
                _ = target.unmaximize();
            }
            let scale_factor = src.scale_factor().unwrap_or(1.);
            if let Ok(logical_inner_size) =
                src.inner_size().map(|s| s.to_logical::<f64>(scale_factor))
            {
                _ = target.set_size(logical_inner_size);
            }
        }
    } else {
        _ = target.maximize();
    }
    target.show()?;
    _ = target.set_focus();

    _ = prepare_hidden_window(app);

    Ok(target)
}

pub fn hide_window(window: &Window) -> anyhow::Result<()> {
    let app = window.app_handle();
    let label = window.label().to_string();

    {
        let manager_mtx = app.state::<Mutex<WindowManager>>();
        let mut manager = manager_mtx.lock().unwrap();
        manager.visible_windows.remove(&label);
        manager.hidden_windows.push_back(label.clone());
    };
    println!("hiding {}", label);
    _ = window.hide();
    _ = window.set_title("Falling Nikochan");
    if let Some(wv) = app.get_webview_window(&label) {
        let url = wv.url()?.join("/blank")?;
        let _ = wv.navigate(url);
    };
    Ok(())
}
pub fn all_window_hidden(app: &AppHandle) -> bool {
    let manager_mtx = app.state::<Mutex<WindowManager>>();
    let manager = manager_mtx.lock().unwrap();
    manager.visible_windows.is_empty()
}

pub fn on_window_destroyed(window: &Window) {
    let app = window.app_handle();
    let label = window.label();
    let manager_mtx = app.state::<Mutex<WindowManager>>();
    let mut manager = manager_mtx.lock().unwrap();
    manager.visible_windows.remove(label);
    manager.hidden_windows.retain(|l| l != label);
}

#[tauri::command]
pub async fn open(app: AppHandle, window: Window, path: String) -> Result<(), String> {
    show_window(&app, path.into(), Some(&window))
        .map(|_| ())
        .map_err(|e| e.to_string())
}

// closeは getCurrentWebviewWindow().close(); でできるのでコマンドを作る必要はない
