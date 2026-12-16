use http_cache_reqwest::{Cache, CacheMode, HttpCache, HttpCacheOptions, RedbManager};
use reqwest_cookie_store::CookieStoreMutex;
use reqwest_middleware::{ClientBuilder, ClientWithMiddleware};
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::{BufReader, BufWriter};
use std::path::PathBuf;
use std::sync::Arc;

const BACKEND_PREFIX: &str = env!("BACKEND_PREFIX");

pub struct FetchState {
    client: ClientWithMiddleware,
    cookie_store: Arc<CookieStoreMutex>,
    cookies_path: PathBuf,
}

impl FetchState {
    pub fn new(app_local_data_dir: PathBuf, app_cache_dir: PathBuf) -> Result<Self, String> {
        fs::create_dir_all(&app_local_data_dir).map_err(|e| e.to_string())?;
        fs::create_dir_all(&app_cache_dir).map_err(|e| e.to_string())?;

        let cookies_path = app_local_data_dir.join("cookies.json");
        let loaded_store = File::open(&cookies_path)
            .map(BufReader::new)
            .ok()
            .and_then(|reader| cookie_store::serde::json::load(reader).ok())
            .unwrap_or_default();
        let cookie_store = Arc::new(CookieStoreMutex::new(loaded_store));

        let reqwest_client = reqwest::Client::builder()
            .cookie_provider(Arc::clone(&cookie_store))
            .build()
            .map_err(|e| e.to_string())?;

        let manager =
            RedbManager::new(app_cache_dir.join("http-cache.redb")).map_err(|e| e.to_string())?;
        let client = ClientBuilder::new(reqwest_client)
            .with(Cache(HttpCache {
                mode: CacheMode::Default,
                manager,
                options: HttpCacheOptions::default(),
            }))
            .build();

        Ok(Self {
            client,
            cookie_store,
            cookies_path,
        })
    }

    pub fn save_cookies(&self) {
        if let Ok(file) = File::create(&self.cookies_path) {
            let mut writer = BufWriter::new(file);
            let store = self.cookie_store.lock().unwrap();
            let _ = cookie_store::serde::json::save(&store, &mut writer);
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchRequest {
    pub url: String,
    pub method: String,
    pub headers: Vec<(String, String)>,
    pub body: Option<Vec<u8>>,
    pub cache: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchResponse {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

fn resolve_url(raw: &str) -> String {
    if raw.starts_with("http://") || raw.starts_with("https://") {
        raw.to_string()
    } else {
        format!(
            "{}/{}",
            BACKEND_PREFIX.trim_end_matches('/'),
            raw.trim_start_matches('/')
        )
    }
}

#[tauri::command]
pub async fn fetch_backend(
    state: tauri::State<'_, FetchState>,
    req: FetchRequest,
) -> Result<FetchResponse, String> {
    let url = resolve_url(&req.url);
    let method = reqwest::Method::from_bytes(req.method.as_bytes()).map_err(|e| e.to_string())?;
    let cache_mode = match req.cache.as_deref() {
        Some("no-store") => CacheMode::NoStore,
        Some("reload") => CacheMode::Reload,
        Some("no-cache") => CacheMode::NoCache,
        Some("force-cache") => CacheMode::ForceCache,
        Some("only-if-cached") => CacheMode::OnlyIfCached,
        _ => CacheMode::Default,
    };

    let mut builder = state
        .client
        .request(method, &url)
        .with_extension(cache_mode);
    for (k, v) in &req.headers {
        if !k.eq_ignore_ascii_case("cookie") {
            builder = builder.header(k, v);
        }
    }
    if let Some(body) = req.body {
        builder = builder.body(body);
    }

    let res = builder.send().await.map_err(|e| e.to_string())?;
    if res.headers().contains_key(reqwest::header::SET_COOKIE) {
        state.save_cookies();
    }

    let status = res.status().as_u16();
    let headers: Vec<(String, String)> = res
        .headers()
        .iter()
        .filter(|(k, _)| !k.as_str().eq_ignore_ascii_case("set-cookie"))
        .filter_map(|(k, v)| {
            v.to_str()
                .ok()
                .map(|val| (k.as_str().to_string(), val.to_string()))
        })
        .collect();
    let body = res.bytes().await.map_err(|e| e.to_string())?.to_vec();

    Ok(FetchResponse {
        status,
        headers,
        body,
    })
}
