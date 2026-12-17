use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

pub struct LastFocusedWindow(Option<String>);

impl LastFocusedWindow {
    pub fn new() -> Self {
        Self(None)
    }
}

#[tauri::command]
pub fn is_last_focused_window(window: WebviewWindow, state: tauri::State<Mutex<LastFocusedWindow>>) -> bool {
    state.lock().unwrap().0.as_deref() == Some(window.label())
}

pub fn update_focus(app: &AppHandle, label: &str) {
    let changed = {
        let state = app.state::<Mutex<LastFocusedWindow>>();
        let mut last_focused = state.lock().unwrap();

        if last_focused.0.as_deref() != Some(label) {
            last_focused.0 = Some(label.to_string());
            true
        } else {
            false
        }
    };
    if changed {
        println!("Focus changed: {}", label);
        _ = app.emit("last-focused-window-changed", label);
    }
}
