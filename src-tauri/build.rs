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
    tauri_build::build()
}
