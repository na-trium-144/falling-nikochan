use cookie::Cookie;
use reqwest::cookie::CookieStore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

const BACKEND_PREFIX: &str = env!("BACKEND_PREFIX");

fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn default_cookie_path(req_path: &str) -> String {
    if !req_path.starts_with('/') {
        return "/".to_string();
    }
    match req_path.rfind('/') {
        Some(0) | None => "/".to_string(),
        Some(idx) => req_path[..idx].to_string(),
    }
}

fn path_matches(req_path: &str, cookie_path: &str) -> bool {
    if req_path == cookie_path {
        return true;
    }
    if let Some(rest) = req_path.strip_prefix(cookie_path) {
        return cookie_path.ends_with('/') || rest.starts_with('/');
    }
    false
}

fn domain_matches(host: &str, domain: &str, host_only: bool) -> bool {
    if host_only {
        host == domain
    } else {
        host == domain
            || (host.len() > domain.len()
                && host.ends_with(domain)
                && host.as_bytes()[host.len() - domain.len() - 1] == b'.')
    }
}

#[derive(Clone, Serialize, Deserialize)]
struct StoredCookie {
    name: String,
    value: String,
    domain: String,
    host_only: bool,
    path: String,
    secure: bool,
    expires_at: Option<i64>,
}

pub struct PersistentCookieStore {
    cookies: Mutex<Vec<StoredCookie>>,
    file_path: PathBuf,
}

impl PersistentCookieStore {
    pub fn new(app_local_data_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&app_local_data_dir);
        let file_path = app_local_data_dir.join("cookies.json");
        let now = now_unix();
        let cookies = fs::read_to_string(&file_path)
            .ok()
            .and_then(|s| serde_json::from_str::<Vec<StoredCookie>>(&s).ok())
            .map(|list| {
                list.into_iter()
                    .filter(|c| c.expires_at.is_some_and(|exp| exp > now))
                    .collect()
            })
            .unwrap_or_default();

        Self {
            cookies: Mutex::new(cookies),
            file_path,
        }
    }

    fn save_locked(&self, cookies: &[StoredCookie]) {
        let now = now_unix();
        let persistent: Vec<&StoredCookie> = cookies
            .iter()
            .filter(|c| c.expires_at.is_some_and(|exp| exp > now))
            .collect();
        if let Ok(json) = serde_json::to_string(&persistent) {
            let _ = fs::write(&self.file_path, json);
        }
    }
}

impl CookieStore for PersistentCookieStore {
    fn set_cookies(
        &self,
        cookie_headers: &mut dyn Iterator<Item = &http::HeaderValue>,
        url: &url::Url,
    ) {
        let Some(host) = url.host_str().map(|h| h.to_ascii_lowercase()) else {
            return;
        };
        let now = now_unix();
        let mut guard = self.cookies.lock().unwrap();
        let mut changed = false;

        for header_val in cookie_headers {
            let Ok(raw) = header_val.to_str() else {
                continue;
            };
            let Ok(parsed) = Cookie::parse(raw) else {
                continue;
            };

            let name = parsed.name().to_string();
            let secure = parsed.secure().unwrap_or(false);

            if name.starts_with("__Host-")
                && (!secure || parsed.domain().is_some() || parsed.path() != Some("/"))
            {
                continue;
            }
            if name.starts_with("__Secure-") && !secure {
                continue;
            }

            let (domain, host_only) = match parsed.domain() {
                Some(d) => {
                    let d = d.trim_start_matches('.').to_ascii_lowercase();
                    if !domain_matches(&host, &d, false) {
                        continue;
                    }
                    (d, false)
                }
                None => (host.clone(), true),
            };

            let path = parsed
                .path()
                .map(|p| p.to_string())
                .unwrap_or_else(|| default_cookie_path(url.path()));

            let expires_at = if let Some(max_age) = parsed.max_age() {
                Some(now.saturating_add(max_age.whole_seconds()))
            } else {
                parsed.expires_datetime().map(|dt| dt.unix_timestamp())
            };

            guard.retain(|c| !(c.name == name && c.domain == domain && c.path == path));

            if expires_at.is_none_or(|exp| exp > now) {
                guard.push(StoredCookie {
                    name,
                    value: parsed.value().to_string(),
                    domain,
                    host_only,
                    path,
                    secure,
                    expires_at,
                });
            }
            changed = true;
        }

        if changed {
            self.save_locked(&guard);
        }
    }

    fn cookies(&self, url: &url::Url) -> Option<http::HeaderValue> {
        let host = url.host_str()?.to_ascii_lowercase();
        let req_path = url.path();
        let is_https = url.scheme() == "https";
        let now = now_unix();

        let mut guard = self.cookies.lock().unwrap();
        let before_len = guard.len();
        guard.retain(|c| c.expires_at.is_none_or(|exp| exp > now));
        if guard.len() != before_len {
            self.save_locked(&guard);
        }

        let mut matched: Vec<&StoredCookie> = guard
            .iter()
            .filter(|c| {
                (!c.secure || is_https)
                    && domain_matches(&host, &c.domain, c.host_only)
                    && path_matches(req_path, &c.path)
            })
            .collect();

        if matched.is_empty() {
            return None;
        }

        matched.sort_by_key(|c| std::cmp::Reverse(c.path.len()));
        let joined = matched
            .into_iter()
            .map(|c| format!("{}={}", c.name, c.value))
            .collect::<Vec<_>>()
            .join("; ");

        http::HeaderValue::from_str(&joined).ok()
    }
}

#[derive(Serialize, Deserialize)]
struct CacheMeta {
    url: String,
    status: u16,
    headers: Vec<(String, String)>,
    expires_at: Option<i64>,
    etag: Option<String>,
    last_modified: Option<String>,
    no_cache: bool,
}

pub struct HttpCache {
    dir: PathBuf,
    lock: Mutex<()>,
}

impl HttpCache {
    pub fn new(app_cache_dir: PathBuf) -> Self {
        let dir = app_cache_dir.join("http_cache");
        let _ = fs::create_dir_all(&dir);
        Self {
            dir,
            lock: Mutex::new(()),
        }
    }

    fn key_for_url(url: &str) -> String {
        let mut hasher = Sha256::new();
        hasher.update(url.as_bytes());
        hasher
            .finalize()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect()
    }

    fn paths(&self, url: &str) -> (PathBuf, PathBuf) {
        let key = Self::key_for_url(url);
        (
            self.dir.join(format!("{key}.json")),
            self.dir.join(format!("{key}.bin")),
        )
    }

    fn get(&self, url: &str) -> Option<(CacheMeta, Vec<u8>)> {
        let _guard = self.lock.lock().unwrap();
        let (meta_path, body_path) = self.paths(url);
        let meta_str = fs::read_to_string(meta_path).ok()?;
        let meta: CacheMeta = serde_json::from_str(&meta_str).ok()?;
        if meta.url != url {
            return None;
        }
        let body = fs::read(body_path).ok()?;
        Some((meta, body))
    }

    fn put(&self, url: &str, meta: &CacheMeta, body: &[u8]) {
        let _guard = self.lock.lock().unwrap();
        let (meta_path, body_path) = self.paths(url);
        if let Ok(meta_json) = serde_json::to_string(meta)
            && fs::write(&body_path, body).is_ok()
        {
            let _ = fs::write(&meta_path, meta_json);
        }
    }

    fn update_meta(&self, url: &str, meta: &CacheMeta) {
        let _guard = self.lock.lock().unwrap();
        let (meta_path, _) = self.paths(url);
        if let Ok(meta_json) = serde_json::to_string(meta) {
            let _ = fs::write(&meta_path, meta_json);
        }
    }

    fn remove(&self, url: &str) {
        let _guard = self.lock.lock().unwrap();
        let (meta_path, body_path) = self.paths(url);
        let _ = fs::remove_file(meta_path);
        let _ = fs::remove_file(body_path);
    }
}

struct ParsedCacheControl {
    no_store: bool,
    no_cache: bool,
    max_age: Option<i64>,
}

fn parse_cache_control(headers: &[(String, String)]) -> ParsedCacheControl {
    let mut no_store = false;
    let mut no_cache = false;
    let mut max_age = None;

    for (k, v) in headers {
        if k.eq_ignore_ascii_case("cache-control") {
            for directive in v.split(',') {
                let d = directive.trim().to_ascii_lowercase();
                if d == "no-store" {
                    no_store = true;
                } else if d == "no-cache" {
                    no_cache = true;
                } else if let Some(val) = d.strip_prefix("max-age=")
                    && let Ok(secs) = val.trim_matches('"').parse::<i64>()
                {
                    max_age = Some(secs);
                }
            }
        }
    }

    ParsedCacheControl {
        no_store,
        no_cache,
        max_age,
    }
}

fn find_header(headers: &[(String, String)], name: &str) -> Option<String> {
    headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .map(|(_, v)| v.clone())
}

fn compute_expires_at(
    headers: &[(String, String)],
    cc: &ParsedCacheControl,
    now: i64,
) -> Option<i64> {
    let max_age = cc.max_age?;
    let age = find_header(headers, "age")
        .and_then(|v| v.trim().parse::<i64>().ok())
        .unwrap_or(0)
        .max(0);
    Some(now.saturating_add((max_age - age).max(0)))
}

pub struct FetchState {
    client: reqwest::Client,
    cache: HttpCache,
}

impl FetchState {
    pub fn new(app_local_data_dir: PathBuf, app_cache_dir: PathBuf) -> Result<Self, String> {
        let cookie_store = Arc::new(PersistentCookieStore::new(app_local_data_dir));
        let client = reqwest::Client::builder()
            .cookie_provider(cookie_store)
            .build()
            .map_err(|e| e.to_string())?;
        let cache = HttpCache::new(app_cache_dir);
        Ok(Self { client, cache })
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
    let cache_mode = req.cache.as_deref().unwrap_or("default");
    let is_get = method == reqwest::Method::GET;
    let now = now_unix();

    let cached = if is_get && !matches!(cache_mode, "no-store" | "reload") {
        state.cache.get(&url)
    } else {
        None
    };

    if let Some((meta, body)) = &cached {
        let is_fresh = !meta.no_cache && meta.expires_at.is_some_and(|exp| exp > now);
        if matches!(cache_mode, "force-cache" | "only-if-cached")
            || (cache_mode == "default" && is_fresh)
        {
            return Ok(FetchResponse {
                status: meta.status,
                headers: meta.headers.clone(),
                body: body.clone(),
            });
        }
    } else if cache_mode == "only-if-cached" {
        return Err("only-if-cached: cache miss".to_string());
    }

    let mut builder = state.client.request(method, &url);
    for (k, v) in &req.headers {
        if !k.eq_ignore_ascii_case("cookie") {
            builder = builder.header(k, v);
        }
    }

    if let Some((meta, _)) = &cached
        && matches!(cache_mode, "default" | "no-cache")
    {
        if let Some(etag) = &meta.etag {
            builder = builder.header("if-none-match", etag);
        }
        if let Some(lm) = &meta.last_modified {
            builder = builder.header("if-modified-since", lm);
        }
    }

    if let Some(body) = req.body {
        builder = builder.body(body);
    }

    let res = builder.send().await.map_err(|e| e.to_string())?;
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

    if status == 304
        && let Some((mut meta, body)) = cached
    {
        let cc = parse_cache_control(&headers);
        if cc.no_store {
            state.cache.remove(&url);
        } else {
            let new_expires = compute_expires_at(&headers, &cc, now).or(meta.expires_at);
            meta.expires_at = new_expires;
            meta.no_cache = cc.no_cache;
            if let Some(etag) = find_header(&headers, "etag") {
                meta.etag = Some(etag);
            }
            if let Some(lm) = find_header(&headers, "last-modified") {
                meta.last_modified = Some(lm);
            }
            for (k, v) in headers {
                if let Some(existing) = meta
                    .headers
                    .iter_mut()
                    .find(|(ek, _)| ek.eq_ignore_ascii_case(&k))
                {
                    existing.1 = v;
                } else {
                    meta.headers.push((k, v));
                }
            }
            state.cache.update_meta(&url, &meta);
        }
        return Ok(FetchResponse {
            status: meta.status,
            headers: meta.headers,
            body,
        });
    }

    let body = res.bytes().await.map_err(|e| e.to_string())?.to_vec();

    if is_get && cache_mode != "no-store" {
        let cc = parse_cache_control(&headers);
        if cc.no_store {
            state.cache.remove(&url);
        } else if status == 200 {
            let expires_at = compute_expires_at(&headers, &cc, now);
            let etag = find_header(&headers, "etag");
            let last_modified = find_header(&headers, "last-modified");
            if expires_at.is_some() || etag.is_some() || last_modified.is_some() {
                let meta = CacheMeta {
                    url: url.clone(),
                    status,
                    headers: headers.clone(),
                    expires_at,
                    etag,
                    last_modified,
                    no_cache: cc.no_cache,
                };
                state.cache.put(&url, &meta, &body);
            }
        }
    }

    Ok(FetchResponse {
        status,
        headers,
        body,
    })
}
