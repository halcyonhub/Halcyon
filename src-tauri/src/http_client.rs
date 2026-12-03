use serde::de::DeserializeOwned;
use std::cell::RefCell;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use ureq::ResponseExt;

pub const DOWNLOAD_CANCELLED: &str = "Download cancelled";

pub fn is_cancelled_err(err: &str) -> bool {
    err == DOWNLOAD_CANCELLED || err.contains(DOWNLOAD_CANCELLED)
}

/// Lightweight cooperative pause/cancel handle for HTTP downloads and bot updates.
#[derive(Clone, Debug)]
pub struct DownloadControl {
    pub cancel: Arc<AtomicBool>,
    pub paused: Arc<AtomicBool>,
}

impl Default for DownloadControl {
    fn default() -> Self {
        Self::new()
    }
}

impl DownloadControl {
    pub fn new() -> Self {
        Self {
            cancel: Arc::new(AtomicBool::new(false)),
            paused: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }

    pub fn is_paused(&self) -> bool {
        self.paused.load(Ordering::Relaxed)
    }

    pub fn cancel(&self) {
        self.cancel.store(true, Ordering::Relaxed);
        self.paused.store(false, Ordering::Relaxed);
    }

    pub fn set_paused(&self, paused: bool) {
        if !self.is_cancelled() {
            self.paused.store(paused, Ordering::Relaxed);
        }
    }

    /// Cooperative checkpoint: sleeps 60ms while paused, errors with `DOWNLOAD_CANCELLED` if cancelled.
    pub fn checkpoint(&self) -> Result<(), String> {
        loop {
            if self.is_cancelled() {
                return Err(DOWNLOAD_CANCELLED.to_string());
            }
            if !self.is_paused() {
                return Ok(());
            }
            std::thread::sleep(Duration::from_millis(60));
        }
    }
}

static DOWNLOAD_CONTROLS: OnceLock<Mutex<HashMap<String, Arc<DownloadControl>>>> = OnceLock::new();

thread_local! {
    static CURRENT_DOWNLOAD_CONTROL: RefCell<Option<Arc<DownloadControl>>> = const { RefCell::new(None) };
}

fn download_controls() -> &'static Mutex<HashMap<String, Arc<DownloadControl>>> {
    DOWNLOAD_CONTROLS.get_or_init(|| Mutex::new(HashMap::new()))
}

pub struct DownloadControlGuard {
    keys: Vec<String>,
    control: Arc<DownloadControl>,
    prev_tls: Option<Arc<DownloadControl>>,
}

impl DownloadControlGuard {
    pub fn control(&self) -> &Arc<DownloadControl> {
        &self.control
    }
}

impl Drop for DownloadControlGuard {
    fn drop(&mut self) {
        let prev = self.prev_tls.take();
        CURRENT_DOWNLOAD_CONTROL.with(|cell| {
            *cell.borrow_mut() = prev;
        });
        if let Ok(mut map) = download_controls().lock() {
            for k in &self.keys {
                if let Some(existing) = map.get(k) {
                    if Arc::ptr_eq(existing, &self.control) {
                        map.remove(k);
                    }
                }
            }
        }
    }
}

pub fn register_download_control(key: &str) -> DownloadControlGuard {
    register_download_control_with_aliases(key, &[])
}

pub fn register_download_control_with_aliases(
    key: &str,
    aliases: &[&str],
) -> DownloadControlGuard {
    let control = Arc::new(DownloadControl::new());
    let mut keys = Vec::with_capacity(1 + aliases.len());
    if !key.is_empty() {
        keys.push(key.to_string());
    }
    for &alias in aliases {
        if !alias.is_empty() && !keys.iter().any(|k| k == alias) {
            keys.push(alias.to_string());
        }
    }
    if let Ok(mut map) = download_controls().lock() {
        for k in &keys {
            map.insert(k.clone(), Arc::clone(&control));
        }
    }
    let prev_tls = CURRENT_DOWNLOAD_CONTROL.with(|cell| {
        let mut slot = cell.borrow_mut();
        let prev = slot.take();
        *slot = Some(Arc::clone(&control));
        prev
    });
    DownloadControlGuard {
        keys,
        control,
        prev_tls,
    }
}

pub fn current_download_control() -> Option<Arc<DownloadControl>> {
    CURRENT_DOWNLOAD_CONTROL.with(|cell| cell.borrow().clone())
}

fn for_matching_controls(key: &str, f: impl Fn(&DownloadControl)) {
    let Ok(map) = download_controls().lock() else {
        return;
    };
    let trimmed = key.trim();
    if trimmed == "*" || trimmed.eq_ignore_ascii_case("all") {
        let mut seen: Vec<*const DownloadControl> = Vec::new();
        for ctl in map.values() {
            let ptr = Arc::as_ptr(ctl);
            if !seen.contains(&ptr) {
                seen.push(ptr);
                f(ctl);
            }
        }
        return;
    }
    if let Some(ctl) = map.get(trimmed) {
        f(ctl);
        return;
    }
    // Fallback strip common prefixes (`bot_update:`, `install_dep:`) in case caller passed a prefixed/unprefixed key.
    let stripped = trimmed
        .strip_prefix("bot_update:")
        .or_else(|| trimmed.strip_prefix("install_dep:"));
    if let Some(raw) = stripped {
        if let Some(ctl) = map.get(raw) {
            f(ctl);
            return;
        }
    }
    for prefix in ["bot_update:", "install_dep:"] {
        let prefixed = format!("{prefix}{trimmed}");
        if let Some(ctl) = map.get(&prefixed) {
            f(ctl);
            return;
        }
    }
}

pub fn pause_download(key: &str) {
    for_matching_controls(key, |ctl| ctl.set_paused(true));
}

pub fn resume_download(key: &str) {
    for_matching_controls(key, |ctl| ctl.set_paused(false));
}

pub fn cancel_download(key: &str) {
    for_matching_controls(key, |ctl| ctl.cancel());
}

fn remove_file_retry(path: &Path) {
    if !path.exists() {
        return;
    }
    for attempt in 0..4 {
        match fs::remove_file(path) {
            Ok(()) => return,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return,
            Err(_) => {
                if attempt < 3 {
                    std::thread::sleep(Duration::from_millis(30 * (attempt + 1)));
                }
            }
        }
    }
}

/// Maximum in-memory response body size (64 MiB — accommodates large static game catalogs).
const MAX_RESPONSE_BYTES: u64 = 64 * 1024 * 1024;
/// Default connect timeout in seconds.
const DEFAULT_CONNECT_TIMEOUT_SECS: u64 = 10;
/// Minimum file size to enable parallel HTTP Range downloads (4 MiB).
const PARALLEL_RANGE_MIN_BYTES: u64 = 4 * 1024 * 1024;

static AGENT: OnceLock<ureq::Agent> = OnceLock::new();
static DOWNLOAD_AGENT: OnceLock<ureq::Agent> = OnceLock::new();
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

/// High-throughput download agent: larger input buffer and a constant per-read stall
/// timeout (no global deadline that kills large transfers or churns `SO_RCVTIMEO` every read).
fn download_agent() -> &'static ureq::Agent {
    DOWNLOAD_AGENT.get_or_init(|| {
        let config = ureq::Agent::config_builder()
            .http_status_as_error(false)
            .input_buffer_size(512 * 1024)
            .timeout_connect(Some(Duration::from_secs(15)))
            .timeout_recv_response(Some(Duration::from_secs(30)))
            .timeout_per_read(Some(Duration::from_secs(45)))
            .timeout_global(None)
            .max_idle_connections(32)
            .max_idle_connections_per_host(12)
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

#[cfg(windows)]
fn write_all_at(file: &File, mut buf: &[u8], mut offset: u64) -> io::Result<()> {
    use std::os::windows::fs::FileExt;
    while !buf.is_empty() {
        let written = file.seek_write(buf, offset)?;
        if written == 0 {
            return Err(io::Error::new(
                io::ErrorKind::WriteZero,
                "failed to write chunk to disk",
            ));
        }
        buf = &buf[written..];
        offset += written as u64;
    }
    Ok(())
}

#[cfg(windows)]
fn probe_parallel_range(url: &str, headers: &[(&str, &str)]) -> Option<(String, u64)> {
    let mut req = download_agent().head(url);
    for &(k, v) in headers {
        if !k.eq_ignore_ascii_case("range") && !k.eq_ignore_ascii_case("accept-encoding") {
            req = req.header(k, v);
        }
    }
    req = req.header("Accept-Encoding", "identity");
    let resp = req.call().ok()?;
    let status = resp.status().as_u16();
    if !(200..300).contains(&status) {
        return None;
    }
    let accepts_bytes = resp
        .headers()
        .get("accept-ranges")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_ascii_lowercase().contains("bytes"))
        .unwrap_or(false);
    if !accepts_bytes {
        return None;
    }
    if let Some(enc) = resp
        .headers()
        .get("content-encoding")
        .and_then(|v| v.to_str().ok())
    {
        if !enc.trim().is_empty() && !enc.trim().eq_ignore_ascii_case("identity") {
            return None;
        }
    }
    let total = resp
        .headers()
        .get("content-length")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse::<u64>().ok())?;
    if total < PARALLEL_RANGE_MIN_BYTES {
        return None;
    }
    let final_url = resp.get_uri().to_string();
    Some((final_url, total))
}

#[cfg(windows)]
enum ParallelOutcome {
    Complete(u64),
    FallbackSingleStream,
    Cancelled,
    Fatal(String),
}

#[cfg(windows)]
fn download_parallel_ranges<F>(
    resolved_url: &str,
    headers: &[(&str, &str)],
    dest: &Path,
    total_bytes: u64,
    control: Option<&DownloadControl>,
    on_progress: &mut F,
) -> ParallelOutcome
where
    F: FnMut(u64, Option<u64>, u64),
{
    if let Some(ctl) = control {
        if ctl.checkpoint().is_err() {
            return ParallelOutcome::Cancelled;
        }
    }

    if let Some(parent) = dest.parent() {
        if let Err(e) = fs::create_dir_all(parent) {
            return ParallelOutcome::Fatal(format!("Failed to create destination directory: {e}"));
        }
    }

    let tmp_path = unique_temp_sibling(dest, "part");
    let file = match File::create(&tmp_path) {
        Ok(f) => f,
        Err(e) => return ParallelOutcome::Fatal(format!("Failed to create temp file: {e}")),
    };
    if let Err(e) = file.set_len(total_bytes) {
        drop(file);
        remove_file_retry(&tmp_path);
        return ParallelOutcome::Fatal(format!("Failed to pre-allocate download file: {e}"));
    }

    let file = Arc::new(file);
    let num_streams: u64 = if total_bytes >= 24 * 1024 * 1024 { 6 } else { 4 };
    let chunk_size = total_bytes.div_ceil(num_streams);
    let downloaded = Arc::new(AtomicU64::new(0));
    let cancel = Arc::new(AtomicBool::new(false));
    let ext_cancel: Option<Arc<AtomicBool>> = control.map(|c| Arc::clone(&c.cancel));
    let ext_paused: Option<Arc<AtomicBool>> = control.map(|c| Arc::clone(&c.paused));
    let fallback_needed = Arc::new(AtomicBool::new(false));
    let active_workers = Arc::new(AtomicUsize::new(0));
    let first_err: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));

    let owned_headers: Vec<(String, String)> = headers
        .iter()
        .filter(|(k, _)| {
            !k.eq_ignore_ascii_case("range") && !k.eq_ignore_ascii_case("accept-encoding")
        })
        .map(|(k, v)| ((*k).to_string(), (*v).to_string()))
        .collect();

    let started = Instant::now();
    on_progress(0, Some(total_bytes), 0);

    std::thread::scope(|scope| {
        let mut ranges = Vec::with_capacity(num_streams as usize);
        for idx in 0..num_streams {
            let start = idx * chunk_size;
            if start >= total_bytes {
                break;
            }
            let end = ((idx + 1) * chunk_size - 1).min(total_bytes - 1);
            ranges.push((start, end));
        }

        active_workers.store(ranges.len(), Ordering::Release);

        for (range_start, range_end) in ranges {
            let file = Arc::clone(&file);
            let downloaded = Arc::clone(&downloaded);
            let cancel = Arc::clone(&cancel);
            let ext_cancel = ext_cancel.clone();
            let ext_paused = ext_paused.clone();
            let fallback_needed = Arc::clone(&fallback_needed);
            let active_workers = Arc::clone(&active_workers);
            let first_err = Arc::clone(&first_err);
            let url_ref = resolved_url;
            let hdrs_ref = &owned_headers;

            scope.spawn(move || {
                struct ActiveGuard(Arc<AtomicUsize>);
                impl Drop for ActiveGuard {
                    fn drop(&mut self) {
                        self.0.fetch_sub(1, Ordering::AcqRel);
                    }
                }
                let _guard = ActiveGuard(active_workers);

                let is_cancelled = || {
                    cancel.load(Ordering::Relaxed)
                        || ext_cancel
                            .as_ref()
                            .is_some_and(|c| c.load(Ordering::Relaxed))
                };
                let wait_if_paused = || -> bool {
                    while ext_paused
                        .as_ref()
                        .is_some_and(|p| p.load(Ordering::Relaxed))
                    {
                        if is_cancelled() {
                            return true;
                        }
                        std::thread::sleep(Duration::from_millis(60));
                    }
                    is_cancelled()
                };

                let mut offset = range_start;
                let mut attempts = 0u32;
                let mut buf = vec![0u8; 256 * 1024];

                while offset <= range_end {
                    if wait_if_paused() {
                        return;
                    }
                    attempts += 1;
                    let range_hdr = format!("bytes={offset}-{range_end}");
                    let mut req = download_agent().get(url_ref);
                    for (k, v) in hdrs_ref {
                        req = req.header(k.as_str(), v.as_str());
                    }
                    req = req
                        .header("Accept-Encoding", "identity")
                        .header("Range", &range_hdr);

                    let attempt_res: Result<(), (bool, String)> = (|| {
                        let mut resp = req
                            .call()
                            .map_err(|e| (true, format!("Range request failed: {e}")))?;
                        let status = resp.status().as_u16();
                        if status == 200 {
                            fallback_needed.store(true, Ordering::Release);
                            cancel.store(true, Ordering::Release);
                            return Err((false, "Server ignored Range header".to_string()));
                        }
                        if status != 206 {
                            return Err((
                                status == 429 || status >= 500,
                                format!("Range download failed with HTTP {status}"),
                            ));
                        }
                        let mut reader = resp.body_mut().as_reader();
                        let mut remaining = (range_end - offset) + 1;
                        while remaining > 0 {
                            if wait_if_paused() {
                                return Ok(());
                            }
                            let max_read = (remaining as usize).min(buf.len());
                            let n = reader
                                .read(&mut buf[..max_read])
                                .map_err(|e| (true, format!("Chunk read error: {e}")))?;
                            if n == 0 {
                                return Err((true, "Unexpected EOF before chunk end".to_string()));
                            }
                            if is_cancelled() {
                                return Ok(());
                            }
                            write_all_at(&file, &buf[..n], offset)
                                .map_err(|e| (false, format!("Disk write error: {e}")))?;
                            offset += n as u64;
                            remaining -= n as u64;
                            downloaded.fetch_add(n as u64, Ordering::Relaxed);
                        }
                        Ok(())
                    })();

                    match attempt_res {
                        Ok(()) => break,
                        Err((retryable, msg)) => {
                            if fallback_needed.load(Ordering::Acquire) || is_cancelled() {
                                return;
                            }
                            if retryable && attempts < 4 {
                                let mut slept = 0u64;
                                let target_ms = 350 * u64::from(attempts);
                                while slept < target_ms {
                                    if is_cancelled() {
                                        return;
                                    }
                                    std::thread::sleep(Duration::from_millis(50));
                                    slept += 50;
                                }
                                continue;
                            }
                            cancel.store(true, Ordering::Release);
                            if let Ok(mut slot) = first_err.lock() {
                                if slot.is_none() {
                                    *slot = Some(msg);
                                }
                            }
                            return;
                        }
                    }
                }
            });
        }

        // Report smooth aggregate progress every 200ms while workers stream
        let mut window_start = started;
        let mut window_start_bytes: u64 = 0;
        let mut smoothed_bps: f64 = 0.0;

        while active_workers.load(Ordering::Acquire) > 0 {
            let ext_is_cancelled = ext_cancel
                .as_ref()
                .is_some_and(|c| c.load(Ordering::Relaxed));
            if ext_is_cancelled {
                cancel.store(true, Ordering::Release);
                break;
            }
            if cancel.load(Ordering::Acquire) || fallback_needed.load(Ordering::Acquire) {
                break;
            }
            std::thread::sleep(Duration::from_millis(200));
            let ext_is_cancelled = ext_cancel
                .as_ref()
                .is_some_and(|c| c.load(Ordering::Relaxed));
            if ext_is_cancelled {
                cancel.store(true, Ordering::Release);
                break;
            }
            if cancel.load(Ordering::Acquire) || fallback_needed.load(Ordering::Acquire) {
                break;
            }
            let now = Instant::now();
            let dl = downloaded.load(Ordering::Relaxed).min(total_bytes);
            if ext_paused
                .as_ref()
                .is_some_and(|p| p.load(Ordering::Relaxed))
            {
                window_start = now;
                window_start_bytes = dl;
                smoothed_bps = 0.0;
                on_progress(dl, Some(total_bytes), 0);
                continue;
            }
            let win_secs = now.duration_since(window_start).as_secs_f64();
            let win_bytes = dl.saturating_sub(window_start_bytes);
            let inst_bps = if win_secs > 0.05 {
                win_bytes as f64 / win_secs
            } else {
                let total_secs = now.duration_since(started).as_secs_f64().max(0.05);
                dl as f64 / total_secs
            };
            smoothed_bps = if smoothed_bps <= 1.0 {
                inst_bps
            } else {
                smoothed_bps * 0.65 + inst_bps * 0.35
            };
            if win_secs >= 1.2 {
                window_start = now;
                window_start_bytes = dl;
            }
            on_progress(dl, Some(total_bytes), smoothed_bps.round() as u64);
        }
    });

    // All worker threads have exited; drop the shared File handle before deleting/renaming.
    drop(file);

    if ext_cancel
        .as_ref()
        .is_some_and(|c| c.load(Ordering::Relaxed))
    {
        remove_file_retry(&tmp_path);
        return ParallelOutcome::Cancelled;
    }

    if fallback_needed.load(Ordering::Acquire) {
        remove_file_retry(&tmp_path);
        return ParallelOutcome::FallbackSingleStream;
    }

    if let Ok(mut slot) = first_err.lock() {
        if let Some(msg) = slot.take() {
            remove_file_retry(&tmp_path);
            return ParallelOutcome::Fatal(msg);
        }
    }

    let final_downloaded = downloaded.load(Ordering::Acquire);
    if final_downloaded != total_bytes {
        remove_file_retry(&tmp_path);
        return ParallelOutcome::Fatal(format!(
            "Incomplete parallel download ({final_downloaded} / {total_bytes} bytes)"
        ));
    }

    if let Err(e) = fs::rename(&tmp_path, dest) {
        remove_file_retry(&tmp_path);
        return ParallelOutcome::Fatal(format!("Failed to finalize downloaded file: {e}"));
    }

    let total_secs = started.elapsed().as_secs_f64().max(0.05);
    let final_bps = (total_bytes as f64 / total_secs).round() as u64;
    on_progress(total_bytes, Some(total_bytes), final_bps);
    ParallelOutcome::Complete(total_bytes)
}

pub fn download_to_file_with_progress<F>(
    url: &str,
    headers: &[(&str, &str)],
    dest: &Path,
    timeout_secs: u64,
    on_progress: F,
) -> Result<u64, String>
where
    F: FnMut(u64, Option<u64>, u64),
{
    let tls_ctl = current_download_control();
    download_to_file_with_progress_controlled(
        url,
        headers,
        dest,
        timeout_secs,
        tls_ctl.as_deref(),
        on_progress,
    )
}

pub fn download_to_file_with_progress_controlled<F>(
    url: &str,
    headers: &[(&str, &str)],
    dest: &Path,
    _timeout_secs: u64,
    control: Option<&DownloadControl>,
    mut on_progress: F,
) -> Result<u64, String>
where
    F: FnMut(u64, Option<u64>, u64),
{
    if let Some(ctl) = control {
        ctl.checkpoint()?;
    }

    #[cfg(windows)]
    if let Some((resolved_url, total_bytes)) = probe_parallel_range(url, headers) {
        match download_parallel_ranges(
            &resolved_url,
            headers,
            dest,
            total_bytes,
            control,
            &mut on_progress,
        ) {
            ParallelOutcome::Complete(bytes) => return Ok(bytes),
            ParallelOutcome::Cancelled => return Err(DOWNLOAD_CANCELLED.to_string()),
            ParallelOutcome::FallbackSingleStream => {
                // Fall through cleanly to single-stream download
            }
            ParallelOutcome::Fatal(err) => {
                // Retry once via single-stream if parallel CDN hit an edge issue
                let _ = err;
            }
        }
    }

    if let Some(ctl) = control {
        ctl.checkpoint()?;
    }

    let mut req = download_agent().get(url);
    for &(k, v) in headers {
        if !k.eq_ignore_ascii_case("accept-encoding") {
            req = req.header(k, v);
        }
    }
    req = req.header("Accept-Encoding", "identity");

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
    let mut was_cancelled = false;
    let copy_res = (|| -> io::Result<u64> {
        let file = File::create(&tmp_path)?;
        let mut writer = BufWriter::with_capacity(256 * 1024, file);
        let mut reader = resp.body_mut().as_reader();
        let mut buf = vec![0u8; 256 * 1024];
        let mut downloaded: u64 = 0;
        let started = Instant::now();
        let mut last_emit = Instant::now() - Duration::from_secs(1);
        let mut window_start = started;
        let mut window_bytes: u64 = 0;
        let mut smoothed_bps: f64 = 0.0;

        on_progress(0, content_length, 0);

        loop {
            if let Some(ctl) = control {
                if ctl.is_cancelled() {
                    was_cancelled = true;
                    return Err(io::Error::new(io::ErrorKind::Interrupted, DOWNLOAD_CANCELLED));
                }
                if ctl.is_paused() {
                    let mut last_pause_emit = Instant::now() - Duration::from_secs(1);
                    while ctl.is_paused() && !ctl.is_cancelled() {
                        if last_pause_emit.elapsed() >= Duration::from_millis(250) {
                            last_pause_emit = Instant::now();
                            on_progress(downloaded, content_length, 0);
                        }
                        std::thread::sleep(Duration::from_millis(60));
                    }
                    if ctl.is_cancelled() {
                        was_cancelled = true;
                        return Err(io::Error::new(io::ErrorKind::Interrupted, DOWNLOAD_CANCELLED));
                    }
                    window_start = Instant::now();
                    window_bytes = 0;
                    smoothed_bps = 0.0;
                    last_emit = Instant::now();
                }
            }

            let n = reader.read(&mut buf)?;
            if n == 0 {
                break;
            }
            if let Some(ctl) = control {
                if ctl.is_cancelled() {
                    was_cancelled = true;
                    return Err(io::Error::new(io::ErrorKind::Interrupted, DOWNLOAD_CANCELLED));
                }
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

    if was_cancelled || control.is_some_and(|c| c.is_cancelled()) {
        remove_file_retry(&tmp_path);
        return Err(DOWNLOAD_CANCELLED.to_string());
    }

    match copy_res {
        Ok(bytes) => {
            if let Err(e) = fs::rename(&tmp_path, dest) {
                remove_file_retry(&tmp_path);
                return Err(format!("Failed to finalize downloaded file: {e}"));
            }
            Ok(bytes)
        }
        Err(e) => {
            remove_file_retry(&tmp_path);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn download_control_registry_pause_resume_cancel_and_wildcard() {
        let g1 = register_download_control_with_aliases("bot_bettergi", &["bot_update:bot_bettergi"]);
        let g2 = register_download_control("install_dep:pwsh");

        pause_download("bot_update:bot_bettergi");
        assert!(g1.control().is_paused());
        assert!(!g2.control().is_paused());

        resume_download("bot_bettergi");
        assert!(!g1.control().is_paused());

        pause_download("*");
        assert!(g1.control().is_paused());
        assert!(g2.control().is_paused());

        cancel_download("all");
        assert!(g1.control().is_cancelled());
        assert!(g2.control().is_cancelled());
        assert!(!g1.control().is_paused());
        assert!(!g2.control().is_paused());
        assert_eq!(g1.control().checkpoint().unwrap_err(), DOWNLOAD_CANCELLED);

        drop(g2);
        drop(g1);
        assert!(current_download_control().is_none());
    }
}
