use serde::de::DeserializeOwned;
use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Condvar, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// Maximum in-memory response body size (64 MiB — accommodates large static game catalogs).
const MAX_RESPONSE_BYTES: u64 = 64 * 1024 * 1024;
/// Default connect timeout in seconds.
const DEFAULT_CONNECT_TIMEOUT_SECS: u64 = 10;

static AGENT: OnceLock<ureq::Agent> = OnceLock::new();
static BOUNDARY_COUNTER: AtomicU64 = AtomicU64::new(1);
static TMP_FILE_COUNTER: AtomicU64 = AtomicU64::new(1);

fn agent() -> &'static ureq::Agent {
    AGENT.get_or_init(|| {
        let config = ureq::Agent::config_builder()
            .http_status_as_error(false)
            .timeout_connect(Some(Duration::from_secs(DEFAULT_CONNECT_TIMEOUT_SECS)))
            .timeout_global(Some(Duration::from_secs(30)))
            .max_idle_connections(32)
            .max_idle_connections_per_host(8)
            .max_idle_age(Duration::from_secs(60))
            .build();
        ureq::Agent::new_with_config(config)
    })
}

pub struct HttpResponse {
    pub status: u16,
    pub body: Vec<u8>,
    pub headers: Vec<(String, String)>,
}

impl HttpResponse {
    pub fn text_lossy(&self) -> String {
        String::from_utf8_lossy(&self.body).into_owned()
    }

    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }

    pub fn is_success(&self) -> bool {
        (200..300).contains(&self.status)
    }
}

fn has_header(headers: &[(&str, &str)], name: &str) -> bool {
    headers.iter().any(|(k, _)| k.eq_ignore_ascii_case(name))
}

fn apply_timeouts<T>(req: ureq::RequestBuilder<T>, timeout_secs: u64) -> ureq::RequestBuilder<T> {
    let total = Duration::from_secs(timeout_secs.max(1));
    let connect = Duration::from_secs(timeout_secs.clamp(1, DEFAULT_CONNECT_TIMEOUT_SECS));
    req.config()
        .timeout_global(Some(total))
        .timeout_connect(Some(connect))
        .build()
}

fn read_response(mut resp: ureq::http::Response<ureq::Body>) -> Result<HttpResponse, String> {
    let status = resp.status().as_u16();
    let headers: Vec<(String, String)> = resp
        .headers()
        .iter()
        .filter_map(|(k, v)| {
            v.to_str()
                .ok()
                .map(|val| (k.as_str().to_string(), val.to_string()))
        })
        .collect();
    let body = resp
        .body_mut()
        .with_config()
        .limit(MAX_RESPONSE_BYTES)
        .read_to_vec()
        .map_err(|e| format!("Failed reading HTTP response body: {e}"))?;
    Ok(HttpResponse {
        status,
        body,
        headers,
    })
}

pub fn get(url: &str, headers: &[(&str, &str)], timeout_secs: u64) -> Result<HttpResponse, String> {
    let mut req = apply_timeouts(agent().get(url), timeout_secs);
    for &(k, v) in headers {
        req = req.header(k, v);
    }
    let resp = req
        .call()
        .map_err(|e| format!("HTTP GET request failed: {e}"))?;
    read_response(resp)
}

/// Fast HTTP HEAD probe checking that a remote image URL responds 2xx with an `image/*` content type.
pub fn head_ok_image(url: &str, timeout_secs: u64) -> bool {
    let req = apply_timeouts(agent().head(url), timeout_secs);
    let Ok(resp) = req.call() else {
        return false;
    };
    let status = resp.status().as_u16();
    if !(200..300).contains(&status) {
        return false;
    }
    resp.headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .map(|ct| ct.to_ascii_lowercase().starts_with("image/"))
        .unwrap_or(true)
}

/// Stream-deserialize a JSON response directly from the HTTP reader without buffering the full
/// uncompressed response payload in memory.
pub fn get_json_stream<T: DeserializeOwned>(
    url: &str,
    headers: &[(&str, &str)],
    timeout_secs: u64,
) -> Result<T, String> {
    let mut req = apply_timeouts(agent().get(url), timeout_secs);
    for &(k, v) in headers {
        req = req.header(k, v);
    }
    let mut resp = req
        .call()
        .map_err(|e| format!("HTTP GET request failed: {e}"))?;
    let status = resp.status().as_u16();
    if !(200..300).contains(&status) {
        return Err(format!("HTTP {status}"));
    }
    let reader = BufReader::with_capacity(64 * 1024, resp.body_mut().as_reader());
    serde_json::from_reader(reader).map_err(|e| format!("Failed to parse streamed JSON: {e}"))
}

pub fn post_json(
    url: &str,
    headers: &[(&str, &str)],
    body: &str,
    timeout_secs: u64,
) -> Result<HttpResponse, String> {
    let mut req = apply_timeouts(agent().post(url), timeout_secs);
    if !has_header(headers, "content-type") {
        req = req.header("Content-Type", "application/json");
    }
    for &(k, v) in headers {
        req = req.header(k, v);
    }
    let resp = req
        .send(body.as_bytes())
        .map_err(|e| format!("HTTP POST request failed: {e}"))?;
    read_response(resp)
}

pub fn post_empty(
    url: &str,
    headers: &[(&str, &str)],
    timeout_secs: u64,
) -> Result<HttpResponse, String> {
    let mut req = apply_timeouts(agent().post(url), timeout_secs);
    for &(k, v) in headers {
        req = req.header(k, v);
    }
    let resp = req
        .send_empty()
        .map_err(|e| format!("HTTP POST request failed: {e}"))?;
    read_response(resp)
}

pub fn post_bytes(
    url: &str,
    headers: &[(&str, &str)],
    content_type: &str,
    body: &[u8],
    timeout_secs: u64,
) -> Result<HttpResponse, String> {
    let mut req = apply_timeouts(agent().post(url), timeout_secs);
    if !content_type.is_empty() && !has_header(headers, "content-type") {
        req = req.header("Content-Type", content_type);
    }
    for &(k, v) in headers {
        req = req.header(k, v);
    }
    let resp = req
        .send(body)
        .map_err(|e| format!("HTTP POST request failed: {e}"))?;
    read_response(resp)
}

pub fn patch_json(
    url: &str,
    headers: &[(&str, &str)],
    body: &str,
    timeout_secs: u64,
) -> Result<HttpResponse, String> {
    let mut req = apply_timeouts(agent().patch(url), timeout_secs);
    if !has_header(headers, "content-type") {
        req = req.header("Content-Type", "application/json");
    }
    for &(k, v) in headers {
        req = req.header(k, v);
    }
    let resp = req
        .send(body.as_bytes())
        .map_err(|e| format!("HTTP PATCH request failed: {e}"))?;
    read_response(resp)
}

pub fn post_multipart(
    url: &str,
    headers: &[(&str, &str)],
    fields: &[(&str, &str)],
    file_field: &str,
    filename: &str,
    file_mime: &str,
    file_bytes: &[u8],
    timeout_secs: u64,
) -> Result<HttpResponse, String> {
    let now_nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let seq = BOUNDARY_COUNTER.fetch_add(1, Ordering::Relaxed);
    let boundary = format!("----HalcyonBoundary{now_nanos:x}{seq:x}");

    let safe_filename = filename.replace(['"', '\r', '\n'], "_");
    let estimated_cap = file_bytes.len()
        + fields.iter().map(|(k, v)| k.len() + v.len() + 96).sum::<usize>()
        + 256;
    let mut body = Vec::with_capacity(estimated_cap);

    for &(name, value) in fields {
        let _ = write!(
            body,
            "--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n"
        );
    }

    let _ = write!(
        body,
        "--{boundary}\r\nContent-Disposition: form-data; name=\"{file_field}\"; filename=\"{safe_filename}\"\r\nContent-Type: {file_mime}\r\n\r\n"
    );
    body.extend_from_slice(file_bytes);
    let _ = write!(body, "\r\n--{boundary}--\r\n");

    let content_type = format!("multipart/form-data; boundary={boundary}");
    post_bytes(url, headers, &content_type, &body, timeout_secs)
}

pub fn download_to_file(
    url: &str,
    headers: &[(&str, &str)],
    dest: &Path,
    timeout_secs: u64,
) -> Result<u64, String> {
    download_to_file_with_progress(url, headers, dest, timeout_secs, |_, _, _| {})
}

pub fn download_to_file_with_progress<F>(
    url: &str,
    headers: &[(&str, &str)],
    dest: &Path,
    timeout_secs: u64,
    mut on_progress: F,
) -> Result<u64, String>
where
    F: FnMut(u64, Option<u64>, u64),
{
    let mut req = apply_timeouts(agent().get(url), timeout_secs);
    for &(k, v) in headers {
        req = req.header(k, v);
    }
    let mut resp = req
        .call()
        .map_err(|e| format!("HTTP download request failed: {e}"))?;
    let status = resp.status().as_u16();
    if !(200..300).contains(&status) {
        return Err(format!("Download failed with HTTP {status}"));
    }

    let content_length: Option<u64> = resp
        .headers()
        .get("content-length")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse::<u64>().ok())
        .filter(|&n| n > 0);

    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create destination directory: {e}"))?;
    }

    let tmp_path = unique_temp_sibling(dest, "part");
    let copy_res = (|| -> io::Result<u64> {
        let file = File::create(&tmp_path)?;
        let mut writer = BufWriter::with_capacity(64 * 1024, file);
        let mut reader = resp.body_mut().as_reader();
        let mut buf = [0u8; 64 * 1024];
        let mut downloaded: u64 = 0;
        let started = Instant::now();
        let mut last_emit = Instant::now() - Duration::from_secs(1);
        let mut window_start = started;
        let mut window_bytes: u64 = 0;
        let mut smoothed_bps: f64 = 0.0;

        on_progress(0, content_length, 0);

        loop {
            let n = reader.read(&mut buf)?;
            if n == 0 {
                break;
            }
            writer.write_all(&buf[..n])?;
            downloaded += n as u64;
            window_bytes += n as u64;

            let now = Instant::now();
            if now.duration_since(last_emit) >= Duration::from_millis(200) {
                let win_secs = now.duration_since(window_start).as_secs_f64();
                let inst_bps = if win_secs > 0.05 {
                    window_bytes as f64 / win_secs
                } else {
                    let total_secs = now.duration_since(started).as_secs_f64().max(0.05);
                    downloaded as f64 / total_secs
                };
                smoothed_bps = if smoothed_bps <= 1.0 {
                    inst_bps
                } else {
                    smoothed_bps * 0.65 + inst_bps * 0.35
                };
                if win_secs >= 1.2 {
                    window_start = now;
                    window_bytes = 0;
                }
                last_emit = now;
                on_progress(downloaded, content_length, smoothed_bps.round() as u64);
            }
        }

        writer.flush()?;
        let total_secs = started.elapsed().as_secs_f64().max(0.05);
        let final_bps = (downloaded as f64 / total_secs).round() as u64;
        on_progress(downloaded, content_length.or(Some(downloaded)), final_bps);
        Ok(downloaded)
    })();

    match copy_res {
        Ok(bytes) => {
            if let Err(e) = fs::rename(&tmp_path, dest) {
                let _ = fs::remove_file(&tmp_path);
                return Err(format!("Failed to finalize downloaded file: {e}"));
            }
            Ok(bytes)
        }
        Err(e) => {
            let _ = fs::remove_file(&tmp_path);
            Err(format!("Failed to stream download to disk: {e}"))
        }
    }
}

fn unique_temp_sibling(path: &Path, suffix: &str) -> std::path::PathBuf {
    let seq = TMP_FILE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("halcyon");
    path.with_file_name(format!(".{file_name}.{pid}.{seq}.{suffix}"))
}

/// Atomically write bytes to `path` via a sibling temporary file + rename.
pub fn atomic_write(path: &Path, content: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Could not create parent directory: {e}"))?;
    }
    let tmp = unique_temp_sibling(path, "tmp");
    if let Err(e) = fs::write(&tmp, content) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("Failed to write temp file: {e}"));
    }
    if let Err(e) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("Failed to replace target file: {e}"));
    }
    Ok(())
}

/* ===========================
   SHARED HOYOLAB CONCURRENCY GATE
=========================== */

const MAX_CONCURRENT_HOYOLAB_REQUESTS: usize = 5;

struct Semaphore {
    state: Mutex<usize>,
    cvar: Condvar,
    limit: usize,
}

impl Semaphore {
    fn new(limit: usize) -> Self {
        Self {
            state: Mutex::new(0),
            cvar: Condvar::new(),
            limit,
        }
    }

    fn acquire(&'static self) -> ConcurrencyGuard {
        let mut active = self.state.lock().unwrap_or_else(|e| e.into_inner());
        while *active >= self.limit {
            active = self.cvar.wait(active).unwrap_or_else(|e| e.into_inner());
        }
        *active += 1;
        ConcurrencyGuard { sem: self }
    }
}

pub struct ConcurrencyGuard {
    sem: &'static Semaphore,
}

impl Drop for ConcurrencyGuard {
    fn drop(&mut self) {
        let mut active = self.sem.state.lock().unwrap_or_else(|e| e.into_inner());
        *active = active.saturating_sub(1);
        self.sem.cvar.notify_one();
    }
}

static HOYOLAB_SEMAPHORE: OnceLock<Semaphore> = OnceLock::new();

/// Acquire one of the capped in-flight HoYoLAB HTTP slots (max 5 concurrent requests).
pub fn acquire_hoyolab_slot() -> ConcurrencyGuard {
    HOYOLAB_SEMAPHORE
        .get_or_init(|| Semaphore::new(MAX_CONCURRENT_HOYOLAB_REQUESTS))
        .acquire()
}
