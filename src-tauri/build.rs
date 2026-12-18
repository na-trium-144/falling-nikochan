use std::path::Path;

fn main() {
    if dotenvy::from_path(Path::new("../.env")).is_ok() {
        println!("cargo:rerun-if-changed=../.env");
    }

    println!(
        "cargo:rustc-env=BACKEND_PREFIX={}",
        std::env::var("BACKEND_PREFIX").unwrap_or("https://nikochan.utcode.net".to_string())
    );
    println!("cargo:rerun-if-env-changed=BACKEND_PREFIX");
    println!("cargo:rerun-if-changed=build.rs");
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "set_discord_presence",
            "clear_discord_presence",
            "fetch_backend",
            "open",
            "is_last_focused_window",
        ]),
    ))
    .unwrap();
}
