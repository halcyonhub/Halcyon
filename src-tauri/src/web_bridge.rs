use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, Shutdown, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::thread;
use std::time::Duration;

use crate::security;

use crate::arknights_api::{
    disconnect_arknights_sync, fetch_arknights_notes_sync, fetch_arknights_profile_sync,
    get_arknights_status_sync, save_arknights_token_sync, send_arknights_email_code_sync,
    verify_arknights_email_code_sync,
};
use crate::bot_config::{
    delete_fgo_battle_plan_sync, get_autostart_sync, get_bot_config_sync,
    list_fgo_battle_plans_sync, load_fgo_battle_plan_sync, save_bot_config_sync,
    save_fgo_battle_plan_sync, set_autostart_sync, FgoBattlePlan,
};
use crate::discord_rpc::{clear_discord_rpc_sync, set_discord_rpc_sync};
use crate::discord_webhook::{
    load_config_sync as load_webhook_config_sync, save_webhook_config_sync,
    send_endgame_alert_sync, send_stamina_alert_sync, send_stamina_digest_sync,
    test_discord_webhook_sync, StaminaDigestEntry, WebhookConfig,
};
use crate::endfield_api::{
    claim_endfield_attendance_sync, disconnect_endfield_sync, fetch_endfield_notes_sync,
    fetch_endfield_profile_sync, get_endfield_status_sync, save_endfield_token_sync,
    set_endfield_account_sync,
};
use crate::events::EventSubscription;
use crate::fgo_api::{
    disconnect_fgo_sync, fetch_fgo_profile_sync, fetch_fgo_servant_detail_sync,
    get_fgo_status_sync, save_fgo_account_sync, search_fgo_servants_sync, update_fgo_ap_sync,
};
use crate::game_registry::{
    get_full_game_settings_sync, get_game_display_lang_sync, save_full_game_settings_sync,
    save_game_display_lang_sync,
};
use crate::hoyo_profile::{
    fetch_hoyo_character_detail_sync, fetch_hoyo_ledgers, fetch_hoyo_profile_sync,
};
use crate::hoyolab::{
    claim_hoyolab_checkin_sync, disconnect_hoyolab_sync, fetch_active_redeem_codes_sync,
    fetch_hoyolab_endgame_cached_sync, fetch_hoyolab_notes_cached_sync,
    get_hoyolab_checkin_status_sync,
    get_hoyolab_status_sync, redeem_hoyolab_code_sync, save_hoyolab_cookie_sync,
    set_hoyolab_account_sync,
};
use crate::morimens_api::{
    disconnect_morimens_sync, fetch_morimens_profile_cached_sync, get_morimens_status_sync,
    remove_morimens_uid_sync, save_morimens_uid_sync, select_morimens_uid_sync,
};
use crate::nikke_api::{
    disconnect_nikke_sync, fetch_nikke_character_detail_sync, fetch_nikke_notes_sync,
    fetch_nikke_profile_sync, get_nikke_status_sync, save_nikke_cookie_sync,
};
use crate::pity_tracker::{get_pity_summary_sync, sync_pity_from_webcache_sync};
use crate::routines::{
    cancel_power_action_internal, delete_routine_sync, dry_run_routine_sync,
    execute_power_action_now_internal, get_active_routine_sync, get_routine_schedule_sync,
    load_routines_sync, recover_interrupted_overrides_sync, save_routine_sync,
    start_routine_internal, stop_routine_internal, sync_routine_schedule_sync, RoutineDocument,
};
use crate::runner::{
    capture_desktop_screen_base64_sync, check_bot_updates_sync, check_halcyon_update_sync,
    install_halcyon_update_sync,
    cleanup_processes_sync, get_run_history_sync, get_runner_status_sync, get_schedule_sync,
    launch_bot_updater_sync, launch_game_sync, list_screenshots_sync, open_automation_folder_sync,
    read_bot_log_sync, read_run_log_sync, read_screenshot_base64_sync, scan_environment_sync,
    set_schedule_sync, start_run_internal, stop_dailies_internal, SelfUpdateOutcome,
};
use crate::setup_manager::{
    auto_detect_paths_sync, check_system_dependencies_sync, export_halcyon_backup_sync,
    export_halcyon_backup_to_file_sync, import_halcyon_backup_with_store, install_dependency_sync,
    load_paths_config_sync, pick_folder_sync, save_and_reload_paths_config_sync,
    set_workspace_root_sync,
};
use crate::skport_nikke_profile::load_arknights_profile_cache;
use crate::startup::CoreServices;
use crate::ui_state::{query_remote_access_sync, set_tailscale_serve_sync};
use crate::wuwa_api::{
    disconnect_wuwa_sync, fetch_wuwa_profile_sync, get_wuwa_convene_cache_sync,
    get_wuwa_status_sync, sync_wuwa_convene_sync, wuwa_login_sync, WuwaGeetestResult,
};

pub const BRIDGE_ADDR: &str = "127.0.0.1:1422";
const BRIDGE_PORT: u16 = 1422;
/// `npm run dev` serves the UI on :1420 and proxies `/api` here with `changeOrigin: false`,
/// so loopback `Host`/`Origin` values carry the Vite port. Only trusted in debug builds.
#[cfg(debug_assertions)]
const DEV_PROXY_PORT: Option<u16> = Some(1420);
#[cfg(not(debug_assertions))]
const DEV_PROXY_PORT: Option<u16> = None;
const SSE_PATH: &str = "/api/events";
const MAX_BODY_BYTES: usize = 8 * 1024 * 1024; // 8 MiB
const INITIAL_BODY_PREALLOC_CAP: usize = 64 * 1024; // 64 KiB
const MAX_HTTP_WORKERS: usize = 64;
const MAX_SSE_CLIENTS: usize = 16;
const WRITE_TIMEOUT: Duration = Duration::from_secs(5);
/// Request headers that must appear at most once; duplicates are a smuggling/confusion vector.
const SINGLETON_HEADERS: &[&str] = &[
    "host",
    "origin",
    "authorization",
    "x-halcyon-token",
    "content-type",
    "content-length",
];

static WEB_DIST_DIR_CACHE: OnceLock<Option<PathBuf>> = OnceLock::new();
static BRIDGE_TOKEN: OnceLock<Arc<str>> = OnceLock::new();
static DESKTOP_BRIDGE: OnceLock<DesktopBridge> = OnceLock::new();

/// The bridge's bearer token, loaded (or created) once per process.
fn bridge_token() -> Arc<str> {
    BRIDGE_TOKEN
        .get_or_init(|| Arc::from(security::load_or_create_bridge_token()))
        .clone()
}

/// Pairing link for a browser client: `<base>/#token=<token>`. The token rides in the URL
/// fragment, which browsers never send to the server or in `Referer`.
/// Returns `None` if no usable token exists (the API is then locked).
pub fn pairing_url(base_url: &str) -> Option<String> {
    let token = bridge_token();
    if token.is_empty() {
        return None;
    }
    Some(format!("{}/#token={token}", base_url.trim_end_matches('/')))
}

/// Validate a caller-chosen base for [`pairing_url`]: `http(s)://<host>[:port][/path]` with no
/// whitespace, control characters, query or `#` fragment. The host must be one this bridge
/// itself serves (loopback on the bridge port over `http`, or a Tailscale `*.ts.net` name /
/// `100.64.0.0/10` address), so a token-carrying link can never point at a foreign origin.
pub fn validate_pairing_base_url(raw: &str) -> Result<String, String> {
    let base = raw.trim();
    if base.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("Pairing base URL must not contain spaces or control characters.".to_string());
    }
    if base.contains('#') {
        return Err("Pairing base URL must not contain a '#' fragment.".to_string());
    }
    let (scheme, rest) = base
        .split_once("://")
        .ok_or_else(|| "Pairing base URL must start with http:// or https://.".to_string())?;
    let scheme = scheme.to_ascii_lowercase();
    if scheme != "http" && scheme != "https" {
        return Err("Pairing base URL must start with http:// or https://.".to_string());
    }
    let (authority, path) = rest.split_at(rest.find(['/', '?']).unwrap_or(rest.len()));
    if path.contains('?') {
        return Err("Pairing base URL must not contain a query string.".to_string());
    }
    let auth = parse_authority(authority)
        .ok_or_else(|| "Pairing base URL has an invalid host.".to_string())?;
    match classify_authority(&auth) {
        Some(HostKind::Loopback) if scheme != "http" => {
            Err("The local bridge only serves http:// on loopback.".to_string())
        }
        Some(_) => Ok(base.to_string()),
        None => Err(
            "Pairing links can only point at this PC's Halcyon bridge (loopback or its Tailscale address)."
                .to_string(),
        ),
    }
}

struct SlotGuard {
    counter: Arc<AtomicUsize>,
}

impl Drop for SlotGuard {
    fn drop(&mut self) {
        self.counter.fetch_sub(1, Ordering::AcqRel);
    }
}

fn try_acquire_slot(counter: &Arc<AtomicUsize>, limit: usize) -> Option<SlotGuard> {
    let mut cur = counter.load(Ordering::Acquire);
    loop {
        if cur >= limit {
            return None;
        }
        match counter.compare_exchange_weak(cur, cur + 1, Ordering::AcqRel, Ordering::Acquire) {
            Ok(_) => {
                return Some(SlotGuard {
                    counter: Arc::clone(counter),
                });
            }
            Err(actual) => cur = actual,
        }
    }
}

/// Optional callback supplied by a host shell (e.g. Tauri's embedded asset resolver)
/// to serve static web assets when a loose `dist/` folder is not present on disk.
/// Returns `(bytes, mime_type)` if the asset exists.
pub type AssetResolverFn = Arc<dyn Fn(&str) -> Option<(Vec<u8>, String)> + Send + Sync>;

fn format_sse_frame(event: &str, payload_json: &str) -> String {
    format!("event: {event}\ndata: {payload_json}\n\n")
}

#[derive(Clone)]
struct BridgeContext {
    core: CoreServices,
    asset_resolver: Option<AssetResolverFn>,
    desktop_embedded: bool,
    token: Arc<str>,
    active_workers: Arc<AtomicUsize>,
    active_sse: Arc<AtomicUsize>,
}

impl BridgeContext {
    fn new(core: CoreServices, asset_resolver: Option<AssetResolverFn>, desktop_embedded: bool) -> Self {
        Self {
            core,
            asset_resolver,
            desktop_embedded,
            token: bridge_token(),
            active_workers: Arc::new(AtomicUsize::new(0)),
            active_sse: Arc::new(AtomicUsize::new(0)),
        }
    }
}

#[derive(Debug)]
struct HttpRequest {
    method: String,
    path: String,
    /// Raw query string (without `?`); only `/api/events` reads it, for the SSE token.
    query: String,
    /// Lower-cased header names.
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

impl HttpRequest {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers.get(name).map(String::as_str)
    }
}

fn parse_http_request<R: Read>(reader: &mut BufReader<R>) -> Result<HttpRequest, String> {
    let mut request_line = String::new();
    let n = reader
        .read_line(&mut request_line)
        .map_err(|e| format!("Read failed: {e}"))?;
    if n == 0 {
        return Err("Empty request".to_string());
    }

    let parts: Vec<&str> = request_line
        .trim_end_matches(['\r', '\n'])
        .split_whitespace()
        .collect();
    if parts.len() < 2 {
        return Err("Malformed HTTP request line".to_string());
    }
    let method = parts[0].to_uppercase();
    let raw_target = parts[1];
    let (path, query) = match raw_target.split_once('?') {
        Some((p, q)) => (p.to_string(), q.to_string()),
        None => (raw_target.to_string(), String::new()),
    };

    let mut headers: HashMap<String, String> = HashMap::new();
    let mut header_bytes = 0usize;
    loop {
        let mut line = String::new();
        let read = reader
            .read_line(&mut line)
            .map_err(|e| format!("Header read failed: {e}"))?;
        if read == 0 {
            break;
        }
        header_bytes += read;
        if header_bytes > 64 * 1024 {
            return Err("Headers too large".to_string());
        }
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed.is_empty() {
            break;
        }
        if let Some((k, v)) = trimmed.split_once(':') {
            let name = k.trim().to_ascii_lowercase();
            let previous = headers.insert(name.clone(), v.trim().to_string());
            if previous.is_some() && SINGLETON_HEADERS.contains(&name.as_str()) {
                return Err(format!("Duplicate {name} header"));
            }
        }
    }

    let content_length = headers
        .get("content-length")
        .and_then(|v| v.parse::<usize>().ok())
        .unwrap_or(0);

    if content_length > MAX_BODY_BYTES {
        return Err("Request body too large".to_string());
    }

    let mut body = Vec::with_capacity(content_length.min(INITIAL_BODY_PREALLOC_CAP));
    if content_length > 0 {
        let mut limited = reader.take(content_length as u64);
        let read_bytes = limited
            .read_to_end(&mut body)
            .map_err(|e| format!("Body read failed: {e}"))?;
        if read_bytes < content_length {
            return Err("Body read failed: unexpected EOF".to_string());
        }
    }

    Ok(HttpRequest {
        method,
        path,
        query,
        headers,
        body,
    })
}

/* ===========================
   REQUEST GATE (Host / Origin / auth / Content-Type)
=========================== */

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum HostKind {
    /// `127.0.0.1`, `localhost`, `[::1]` on the bridge port (or the Vite dev port in debug).
    Loopback,
    /// A Tailscale Serve front end: `*.ts.net`, or a Tailscale CGNAT IPv4 literal
    /// (`100.64.0.0/10`, the `http_ip_url` the Remote Access card advertises).
    Tailnet,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Authority {
    /// Lower-cased host; IPv6 literals keep their brackets.
    host: String,
    port: Option<u16>,
}

/// Parse a strict `host[:port]` authority. Rejects userinfo, paths and any character
/// outside the hostname/IP-literal alphabet, so a validated value is safe to reflect
/// into a response header.
fn parse_authority(raw: &str) -> Option<Authority> {
    let raw = raw.trim();
    if raw.is_empty() {
        return None;
    }
    let (host, port_str) = if let Some(rest) = raw.strip_prefix('[') {
        let (inner, after) = rest.split_once(']')?;
        if inner.is_empty() || !inner.bytes().all(|b| b.is_ascii_hexdigit() || b == b':' || b == b'.') {
            return None;
        }
        let port = match after {
            "" => None,
            p => Some(p.strip_prefix(':')?),
        };
        (format!("[{}]", inner.to_ascii_lowercase()), port)
    } else {
        let (h, p) = match raw.split_once(':') {
            Some((h, p)) => (h, Some(p)),
            None => (raw, None),
        };
        let h = h.strip_suffix('.').unwrap_or(h);
        if h.is_empty() || !h.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'.') {
            return None;
        }
        (h.to_ascii_lowercase(), p)
    };
    let port = match port_str {
        None => None,
        Some(p) if !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()) => Some(p.parse::<u16>().ok()?),
        Some(_) => return None,
    };
    Some(Authority { host, port })
}

fn is_loopback_host(host: &str) -> bool {
    matches!(host, "127.0.0.1" | "localhost" | "[::1]")
}

fn is_bridge_port(port: Option<u16>) -> bool {
    port == Some(BRIDGE_PORT) || (port.is_some() && port == DEV_PROXY_PORT)
}

fn is_ts_net_host(host: &str) -> bool {
    let Some(labels) = host.strip_suffix(".ts.net") else {
        return false;
    };
    !labels.is_empty()
        && labels.split('.').all(|l| {
            !l.is_empty()
                && l.len() <= 63
                && !l.starts_with('-')
                && !l.ends_with('-')
                && l.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
}

fn is_tailscale_cgnat_ipv4(host: &str) -> bool {
    host.parse::<Ipv4Addr>()
        .map(|ip| {
            let o = ip.octets();
            o[0] == 100 && (o[1] & 0b1100_0000) == 0b0100_0000
        })
        .unwrap_or(false)
}

fn classify_authority(auth: &Authority) -> Option<HostKind> {
    if is_loopback_host(&auth.host) {
        return is_bridge_port(auth.port).then_some(HostKind::Loopback);
    }
    if is_ts_net_host(&auth.host) || is_tailscale_cgnat_ipv4(&auth.host) {
        return Some(HostKind::Tailnet);
    }
    None
}

/// Validate the `Host` header (DNS-rebinding defence): only loopback on the bridge port
/// or a Tailscale Serve name/IP may address the bridge.
fn trusted_host(raw: &str) -> Option<(Authority, HostKind)> {
    let auth = parse_authority(raw)?;
    let kind = classify_authority(&auth)?;
    Some((auth, kind))
}

/// Validate an `Origin` header and return the exact value to reflect, if trusted.
///
/// Allowed: `http://{127.0.0.1,localhost,[::1]}:1422`, `http(s)://*.ts.net[:port]`, and
/// `http(s)://<tailscale-ip>[:port]`. When the request itself arrived on a tailnet
/// name/IP (Tailscale Serve preserved `Host`), the Origin host must also match it, so
/// another tailnet's `*.ts.net` page cannot drive this bridge.
fn trusted_origin(raw: &str, request_host: &(Authority, HostKind)) -> Option<String> {
    let origin = raw.trim();
    let (scheme, rest) = origin.split_once("://")?;
    let scheme = scheme.to_ascii_lowercase();
    let auth = parse_authority(rest)?;
    let kind = classify_authority(&auth)?;
    let scheme_ok = match kind {
        HostKind::Loopback => scheme == "http",
        HostKind::Tailnet => scheme == "http" || scheme == "https",
    };
    if !scheme_ok {
        return None;
    }
    let (req_auth, req_kind) = request_host;
    if *req_kind == HostKind::Tailnet && auth.host != req_auth.host {
        return None;
    }
    let port = auth.port.map(|p| format!(":{p}")).unwrap_or_default();
    Some(format!("{scheme}://{}{port}", auth.host))
}

fn is_api_path(path: &str) -> bool {
    path == "/api" || path.starts_with("/api/")
}

fn query_param<'a>(query: &'a str, key: &str) -> Option<&'a str> {
    query
        .split('&')
        .filter_map(|pair| pair.split_once('='))
        .find(|(k, _)| *k == key)
        .map(|(_, v)| v)
}

/// The token a client presented: `Authorization: Bearer`, `X-Halcyon-Token`, or (only for
/// the SSE stream and screenshot thumbnails, since `EventSource` and `<img src>` cannot set
/// headers) `?token=` on a `GET`.
fn presented_token(req: &HttpRequest) -> Option<&str> {
    if let Some(value) = req.header("authorization") {
        if let Some((scheme, token)) = value.trim().split_once(' ') {
            if scheme.eq_ignore_ascii_case("bearer") {
                return Some(token.trim());
            }
        }
    }
    if let Some(value) = req.header("x-halcyon-token") {
        return Some(value.trim());
    }
    if req.method == "GET" && (req.path == SSE_PATH || req.path == THUMB_API_PATH) {
        return query_param(&req.query, "token");
    }
    None
}

fn is_authorized(req: &HttpRequest, expected_token: &str) -> bool {
    // An empty expected token (CSPRNG failure) must deny everything:
    // constant_time_eq("", "") would otherwise succeed.
    if expected_token.is_empty() {
        return false;
    }
    presented_token(req)
        .is_some_and(|t| security::constant_time_eq(t.as_bytes(), expected_token.as_bytes()))
}

fn is_json_content_type(value: Option<&str>) -> bool {
    value
        .and_then(|v| v.split(';').next())
        .is_some_and(|media| media.trim().eq_ignore_ascii_case("application/json"))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum GateDecision {
    /// CORS preflight from a trusted (or absent) Origin.
    Preflight,
    /// Non-API route (static UI shell/assets); served without a token.
    Public,
    /// Authenticated `/api/*` request.
    Api,
    Reject {
        status: &'static str,
        error: &'static str,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Gate {
    decision: GateDecision,
    /// Exact trusted Origin to reflect in `Access-Control-Allow-Origin` (never `*`).
    allow_origin: Option<String>,
}

const STATUS_UNAUTHORIZED: &str = "401 Unauthorized";

/// Decide how to treat a request. Order: Host → Origin → OPTIONS → public routes →
/// token auth → JSON Content-Type on `POST /api/*` (a `text/plain` cross-site "simple"
/// request can never reach a command).
fn gate_request(req: &HttpRequest, expected_token: &str) -> Gate {
    let reject = |status, error, allow_origin| Gate {
        decision: GateDecision::Reject { status, error },
        allow_origin,
    };

    let Some(host) = req.header("host").and_then(trusted_host) else {
        return reject("403 Forbidden", "Untrusted Host header", None);
    };

    let allow_origin = match req.header("origin") {
        None => None,
        Some(raw) => match trusted_origin(raw, &host) {
            Some(origin) => Some(origin),
            None => return reject("403 Forbidden", "Cross-origin request blocked", None),
        },
    };

    if req.method == "OPTIONS" {
        return Gate {
            decision: GateDecision::Preflight,
            allow_origin,
        };
    }

    if !is_api_path(&req.path) {
        return Gate {
            decision: GateDecision::Public,
            allow_origin,
        };
    }

    if !is_authorized(req, expected_token) {
        return reject(
            STATUS_UNAUTHORIZED,
            "Unauthorized: open Halcyon's pairing link or send the bridge token as `Authorization: Bearer <token>`.",
            allow_origin,
        );
    }

    if req.method == "POST" && !is_json_content_type(req.header("content-type")) {
        return reject(
            "415 Unsupported Media Type",
            "Content-Type must be application/json",
            allow_origin,
        );
    }

    Gate {
        decision: GateDecision::Api,
        allow_origin,
    }
}

/* ===========================
   RESPONSE WRITERS
=========================== */

/// Build a response head. CORS is only ever an exact reflected origin; `Vary: Origin`
/// keeps caches from replaying one origin's headers to another.
fn response_head(
    status: &str,
    content_type: Option<&str>,
    content_length: Option<usize>,
    cache_control: &str,
    allow_origin: Option<&str>,
    extra: &[(&str, &str)],
) -> String {
    let mut head = format!("HTTP/1.1 {status}\r\n");
    if let Some(ct) = content_type {
        head.push_str(&format!("Content-Type: {ct}\r\n"));
    }
    if let Some(len) = content_length {
        head.push_str(&format!("Content-Length: {len}\r\n"));
    }
    head.push_str(&format!("Cache-Control: {cache_control}\r\n"));
    head.push_str("X-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nVary: Origin\r\n");
    if let Some(origin) = allow_origin {
        head.push_str(&format!("Access-Control-Allow-Origin: {origin}\r\n"));
    }
    for (name, value) in extra {
        head.push_str(&format!("{name}: {value}\r\n"));
    }
    head
}

fn preflight_head(allow_origin: Option<&str>) -> String {
    let mut head = response_head(
        "204 No Content",
        None,
        Some(0),
        "no-store",
        allow_origin,
        &[
            ("Access-Control-Allow-Methods", "GET, POST, OPTIONS"),
            (
                "Access-Control-Allow-Headers",
                "Content-Type, Authorization, X-Halcyon-Token",
            ),
            ("Access-Control-Max-Age", "600"),
        ],
    );
    head.push_str("Connection: close\r\n\r\n");
    head
}

#[allow(clippy::too_many_arguments)]
fn write_bytes_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    cache_control: &str,
    body: &[u8],
    head_only: bool,
    allow_origin: Option<&str>,
    extra: &[(&str, &str)],
) {
    let mut header = response_head(
        status,
        Some(content_type),
        Some(body.len()),
        cache_control,
        allow_origin,
        extra,
    );
    header.push_str("Connection: close\r\n\r\n");
    let _ = stream.write_all(header.as_bytes());
    if !head_only && !body.is_empty() {
        let _ = stream.write_all(body);
    }
    let _ = stream.flush();
    let _ = stream.shutdown(Shutdown::Write);
}

fn write_json_response(
    stream: &mut TcpStream,
    status: &str,
    payload: &Value,
    allow_origin: Option<&str>,
) {
    write_json_response_with(stream, status, payload, allow_origin, &[]);
}

fn write_json_response_with(
    stream: &mut TcpStream,
    status: &str,
    payload: &Value,
    allow_origin: Option<&str>,
    extra: &[(&str, &str)],
) {
    let body = payload.to_string();
    write_bytes_response(
        stream,
        status,
        "application/json; charset=utf-8",
        "no-store",
        body.as_bytes(),
        false,
        allow_origin,
        extra,
    );
}

fn probe_web_dist_dir() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(env_dir) = std::env::var("HALCYON_WEB_DIST") {
        let trimmed = env_dir.trim();
        if !trimmed.is_empty() {
            candidates.push(PathBuf::from(trimmed));
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("dist"));
            if let Some(target_dir) = dir.parent() {
                if let Some(parent_dir) = target_dir.parent() {
                    candidates.push(parent_dir.join("dist"));
                    if let Some(repo_root) = parent_dir.parent() {
                        candidates.push(repo_root.join("dist"));
                    }
                }
            }
        }
    }
    let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    candidates.push(manifest_dir.join("..").join("..").join("dist"));
    candidates.push(manifest_dir.join("..").join("dist"));

    for c in candidates {
        if c.join("index.html").is_file() {
            return c.canonicalize().ok().or(Some(c));
        }
    }
    None
}

fn resolve_web_dist_dir() -> Option<&'static PathBuf> {
    WEB_DIST_DIR_CACHE.get_or_init(probe_web_dist_dir).as_ref()
}

fn mime_for_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("html") => "text/html; charset=utf-8",
        Some("js") | Some("mjs") => "application/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("ico") => "image/x-icon",
        Some("json") => "application/json; charset=utf-8",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("ttf") => "font/ttf",
        _ => "application/octet-stream",
    }
}

fn serve_static_asset(
    stream: &mut TcpStream,
    req_path: &str,
    head_only: bool,
    asset_resolver: Option<&AssetResolverFn>,
    allow_origin: Option<&str>,
) -> bool {
    let rel = req_path.trim_start_matches('/');
    if rel.contains("..") || rel.contains('\\') || rel.contains('\0') {
        write_json_response(
            stream,
            "400 Bad Request",
            &json!({ "ok": false, "error": "Invalid path" }),
            allow_origin,
        );
        return true;
    }

    let cache = if rel.starts_with("assets/") {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };

    // 1. Prefer loose dist/ on disk when present (dev/portable builds)
    if let Some(dist_root) = resolve_web_dist_dir() {
        let candidate = if rel.is_empty() {
            dist_root.join("index.html")
        } else {
            dist_root.join(rel)
        };

        let target = if candidate.is_file() {
            Some(candidate)
        } else if !rel.starts_with("assets/") && !rel.contains('.') {
            Some(dist_root.join("index.html"))
        } else {
            None
        };

        if let Some(t) = target {
            if let Ok(canon) = t.canonicalize() {
                if canon.starts_with(dist_root) {
                    if let Ok(bytes) = fs::read(&canon) {
                        let mime = mime_for_path(&canon);
                        write_bytes_response(
                            stream,
                            "200 OK",
                            mime,
                            cache,
                            &bytes,
                            head_only,
                            allow_origin,
                            &[],
                        );
                        return true;
                    }
                }
            }
        }
    }

    // 2. Fallback to host-supplied embedded asset resolver (standalone release installers)
    if let Some(resolver) = asset_resolver {
        let lookup = if rel.is_empty() {
            "index.html".to_string()
        } else {
            rel.to_string()
        };
        let resolved = resolver(&lookup).or_else(|| {
            if !rel.starts_with("assets/") && !rel.contains('.') {
                resolver("index.html")
            } else {
                None
            }
        });
        if let Some((bytes, mime_type)) = resolved {
            let mime = if mime_type.is_empty() {
                mime_for_path(Path::new(&lookup))
            } else {
                mime_type.as_str()
            };
            write_bytes_response(
                stream,
                "200 OK",
                mime,
                cache,
                &bytes,
                head_only,
                allow_origin,
                &[],
            );
            return true;
        }
    }

    false
}

fn handle_sse_stream(mut stream: TcpStream, rx: EventSubscription, allow_origin: Option<&str>) {
    let _ = stream.set_write_timeout(Some(WRITE_TIMEOUT));
    let mut headers = response_head(
        "200 OK",
        Some("text/event-stream; charset=utf-8"),
        None,
        "no-cache, no-transform",
        allow_origin,
        &[("X-Accel-Buffering", "no")],
    );
    headers.push_str("Connection: keep-alive\r\n\r\n: connected\n\n");

    if stream.write_all(headers.as_bytes()).is_err() || stream.flush().is_err() {
        return;
    }

    loop {
        match rx.recv_timeout(Duration::from_secs(15)) {
            Ok(ev) => {
                if let Ok(payload_json) = ev.payload_json() {
                    let frame = format_sse_frame(ev.event_name(), &payload_json);
                    if stream.write_all(frame.as_bytes()).is_err() || stream.flush().is_err() {
                        break;
                    }
                }
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {
                if stream.write_all(b": ping\n\n").is_err() || stream.flush().is_err() {
                    break;
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
}

fn req_str(args: &Value, keys: &[&str]) -> Result<String, String> {
    for key in keys {
        if let Some(s) = args.get(*key).and_then(|v| v.as_str()) {
            return Ok(s.to_string());
        }
    }
    Err(format!("Missing required string argument: {}", keys[0]))
}

fn opt_str(args: &Value, keys: &[&str]) -> Option<String> {
    for key in keys {
        if let Some(s) = args.get(*key).and_then(|v| v.as_str()) {
            return Some(s.to_string());
        }
    }
    None
}

fn opt_str_list(args: &Value, keys: &[&str]) -> Option<Vec<String>> {
    for key in keys {
        if let Some(arr) = args.get(*key).and_then(|v| v.as_array()) {
            return Some(
                arr.iter()
                    .filter_map(|v| v.as_str().map(|s| s.to_string()))
                    .collect(),
            );
        }
    }
    None
}

fn opt_bool(args: &Value, keys: &[&str]) -> Option<bool> {
    keys.iter().find_map(|key| args.get(*key).and_then(|v| v.as_bool()))
}

fn req_bool(args: &Value, keys: &[&str]) -> Result<bool, String> {
    for key in keys {
        if let Some(b) = args.get(*key).and_then(|v| v.as_bool()) {
            return Ok(b);
        }
    }
    Err(format!("Missing required boolean argument: {}", keys[0]))
}

fn to_json<T: Serialize>(res: Result<T, String>) -> Result<Value, String> {
    let val = res?;
    serde_json::to_value(val).map_err(|e| format!("Serialization failed: {e}"))
}

fn val_json<T: Serialize>(val: T) -> Result<Value, String> {
    serde_json::to_value(val).map_err(|e| format!("Serialization failed: {e}"))
}

fn dispatch_command(cmd: &str, args: Value, ctx: &BridgeContext) -> Result<Value, String> {
    match cmd {
        "scan_environment" => val_json(scan_environment_sync()),
        "get_run_history" => val_json(get_run_history_sync()),
        "read_run_log" => {
            let path = req_str(&args, &["path"])?;
            to_json(read_run_log_sync(path))
        }
        "read_bot_log" => {
            let game = req_str(&args, &["game"])?;
            to_json(read_bot_log_sync(game))
        }
        "read_screenshot_base64" => {
            let path = req_str(&args, &["path"])?;
            to_json(read_screenshot_base64_sync(path))
        }
        "capture_desktop_screen_base64" => to_json(capture_desktop_screen_base64_sync()),
        "list_screenshots" => val_json(list_screenshots_sync()),
        "open_automation_folder" => to_json(open_automation_folder_sync()),
        "launch_bot_updater" => {
            let game = req_str(&args, &["game"])?;
            let method = opt_str(&args, &["method"]);
            let mirror = opt_str(&args, &["mirror"]);
            to_json(launch_bot_updater_sync(
                game,
                method,
                mirror,
                Some(ctx.core.events.clone()),
            ))
        }
        "launch_game" => {
            let game = req_str(&args, &["game"])?;
            to_json(launch_game_sync(game))
        }
        "check_bot_updates" => val_json(check_bot_updates_sync()),
        "check_halcyon_update" => val_json(check_halcyon_update_sync()),
        "install_halcyon_update" => to_json(
            install_halcyon_update_sync(Some(&ctx.core.events)).map(SelfUpdateOutcome::into_message),
        ),
        "get_runner_status" => val_json(get_runner_status_sync(&ctx.core.runner)),
        "run_dailies" => {
            let game = req_str(&args, &["game"])?;
            let hide_bot_windows = ctx.core.ui_state.get().prefs.hide_bot_windows;
            to_json(start_run_internal(
                ctx.core.events.clone(),
                &ctx.core.runner,
                game,
                hide_bot_windows,
            ))
        }
        "stop_dailies" => to_json(stop_dailies_internal(&ctx.core.runner)),
        "cleanup_processes" => to_json(cleanup_processes_sync()),
        "get_schedule" => val_json(get_schedule_sync()),
        "set_schedule" => {
            let mode = req_str(&args, &["mode"])?;
            let time = req_str(&args, &["time"])?;
            let target_kind = opt_str(&args, &["targetKind", "target_kind"]);
            let routine_id = opt_str(&args, &["routineId", "routine_id"]);
            to_json(set_schedule_sync(mode, time, target_kind, routine_id))
        }
        "get_bot_config" => {
            let game = req_str(&args, &["game"])?;
            get_bot_config_sync(&game)
        }
        "save_bot_config" => {
            let game = req_str(&args, &["game"])?;
            let settings = args
                .get("settings")
                .cloned()
                .ok_or_else(|| "Missing required argument: settings".to_string())?;
            to_json(save_bot_config_sync(&game, settings))
        }
        "get_autostart_status" => val_json(get_autostart_sync()),
        "set_autostart" => {
            let enabled = req_bool(&args, &["enabled"])?;
            to_json(set_autostart_sync(enabled))
        }
        "get_game_display_lang" => {
            let game = req_str(&args, &["game"])?;
            to_json(get_game_display_lang_sync(&game))
        }
        "save_game_display_lang" => {
            let raw = args
                .get("settings")
                .cloned()
                .ok_or_else(|| "Missing required argument: settings".to_string())?;
            let settings = serde_json::from_value(raw)
                .map_err(|e| format!("Invalid display/lang settings: {e}"))?;
            to_json(save_game_display_lang_sync(settings))
        }
        "get_full_game_settings" => {
            let game = req_str(&args, &["game"])?;
            to_json(get_full_game_settings_sync(&game))
        }
        "save_full_game_settings" => {
            let raw = args
                .get("settings")
                .cloned()
                .ok_or_else(|| "Missing required argument: settings".to_string())?;
            let settings = serde_json::from_value(raw)
                .map_err(|e| format!("Invalid full game settings: {e}"))?;
            to_json(save_full_game_settings_sync(settings))
        }
        "get_hoyolab_status" => val_json(get_hoyolab_status_sync()),
        "save_hoyolab_cookie" => {
            let cookie = req_str(&args, &["cookie"])?;
            to_json(save_hoyolab_cookie_sync(cookie))
        }
        "set_hoyolab_account" => {
            let game = req_str(&args, &["game"])?;
            let uid = req_str(&args, &["uid"])?;
            to_json(set_hoyolab_account_sync(game, uid))
        }
        "disconnect_hoyolab" => to_json(disconnect_hoyolab_sync()),
        "fetch_hoyolab_notes" => val_json(fetch_hoyolab_notes_cached_sync(
            opt_bool(&args, &["forceRefresh", "force_refresh"]),
        )),
        "get_hoyolab_checkin_status" => val_json(get_hoyolab_checkin_status_sync()),
        "claim_hoyolab_checkin" => {
            let game = req_str(&args, &["game"])?;
            to_json(claim_hoyolab_checkin_sync(game))
        }
        "get_paths_config" => val_json(load_paths_config_sync()),
        "save_paths_config" => {
            let raw = args
                .get("config")
                .cloned()
                .ok_or_else(|| "Missing required argument: config".to_string())?;
            let cfg =
                serde_json::from_value(raw).map_err(|e| format!("Invalid paths config: {e}"))?;
            to_json(save_and_reload_paths_config_sync(cfg))
        }
        "auto_detect_paths" => to_json(auto_detect_paths_sync()),
        "pick_folder" => {
            let title = opt_str(&args, &["title"]);
            let initial_dir = opt_str(&args, &["initialDir", "initial_dir"]);
            to_json(pick_folder_sync(title, initial_dir, None))
        }
        "set_workspace_root" => {
            let root = req_str(&args, &["root"])?;
            let scaffold = args
                .get("scaffold")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            to_json(set_workspace_root_sync(root, scaffold))
        }
        "get_install_status" => {
            let cli = crate::startup::CliOptions::parse_env();
            val_json(crate::installer::get_install_status_sync(&cli))
        }
        "bootstrap_app_state" => {
            let cli = crate::startup::CliOptions::parse_env();
            val_json(crate::commands::bootstrap_app_state_sync(&ctx.core, &cli))
        }
        "install_halcyon" => {
            let raw = args
                .get("request")
                .cloned()
                .ok_or_else(|| "Missing required argument: request".to_string())?;
            let req: crate::installer::InstallRequest =
                serde_json::from_value(raw).map_err(|e| format!("Invalid install request: {e}"))?;
            to_json(crate::installer::install_halcyon_sync(
                req,
                Some(&ctx.core.events),
            ))
        }
        "migrate_legacy_install" => {
            let target_dir = req_str(&args, &["targetDir", "target_dir"])?;
            let migrate_app = args
                .get("migrateApp")
                .or_else(|| args.get("migrate_app"))
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            to_json(crate::installer::migrate_legacy_install_sync(
                target_dir,
                migrate_app,
                Some(&ctx.core.events),
            ))
        }
        "get_admin_mode_status" => val_json(crate::installer::get_admin_mode_status_sync()),
        "set_admin_mode" => {
            let enabled = args
                .get("enabled")
                .and_then(|v| v.as_bool())
                .ok_or_else(|| "Missing required argument: enabled".to_string())?;
            to_json(crate::installer::set_admin_mode_sync(enabled))
        }
        "relaunch_as_admin" => to_json(crate::installer::relaunch_as_admin_sync()),
        "check_game_update" => {
            let game_id = req_str(&args, &["gameId", "game_id"])?;
            to_json(crate::game_updater::check_game_update_sync(&game_id))
        }
        "check_all_game_updates" => val_json(crate::game_updater::check_all_game_updates_sync()),
        "start_game_update" => {
            let game_id = req_str(&args, &["gameId", "game_id"])?;
            let mode = opt_str(&args, &["mode"]).unwrap_or_else(|| "update".to_string());
            let voice_packs = opt_str_list(&args, &["voicePacks", "voice_packs"]);
            to_json(crate::game_updater::start_game_update_sync(
                ctx.core.events.clone(),
                game_id,
                mode,
                voice_packs,
            ))
        }
        "verify_game_files" => {
            let game_id = req_str(&args, &["gameId", "game_id"])?;
            let repair = req_bool(&args, &["repair"]).unwrap_or(false);
            let voice_packs = opt_str_list(&args, &["voicePacks", "voice_packs"]);
            to_json(crate::game_updater::verify_game_files_sync(
                ctx.core.events.clone(),
                game_id,
                repair,
                voice_packs,
            ))
        }
        "get_game_verify_report" => {
            let game_id = req_str(&args, &["gameId", "game_id"])?;
            val_json(crate::game_updater::get_game_verify_report_sync(&game_id))
        }
        "pause_game_update" => {
            let game_id = req_str(&args, &["gameId", "game_id"])?;
            to_json(crate::game_updater::pause_game_update_sync(&game_id))
        }
        "resume_game_update" => {
            let game_id = req_str(&args, &["gameId", "game_id"])?;
            to_json(crate::game_updater::resume_game_update_sync(&game_id))
        }
        "cancel_game_update" => {
            let game_id = req_str(&args, &["gameId", "game_id"])?;
            to_json(crate::game_updater::cancel_game_update_sync(&game_id))
        }
        "pause_bot_download" => {
            let key = req_str(&args, &["key"])?;
            crate::http_client::pause_download(&key);
            val_json(())
        }
        "resume_bot_download" => {
            let key = req_str(&args, &["key"])?;
            crate::http_client::resume_download(&key);
            val_json(())
        }
        "cancel_bot_download" => {
            let key = req_str(&args, &["key"])?;
            crate::http_client::cancel_download(&key);
            val_json(())
        }
        "get_game_updater_jobs" => val_json(crate::game_updater::get_game_updater_jobs_sync()),
        "open_game_platform_updater" => {
            let game_id = req_str(&args, &["gameId", "game_id"])?;
            let action = opt_str(&args, &["action"]).unwrap_or_else(|| "update".to_string());
            to_json(crate::game_updater::open_game_platform_updater_sync(&game_id, &action))
        }
        "check_system_dependencies" => val_json(check_system_dependencies_sync()),
        "install_dependency" => {
            let id = req_str(&args, &["id"])?;
            let alias = format!("install_dep:{id}");
            let _dl_guard =
                crate::http_client::register_download_control_with_aliases(&id, &[alias.as_str()]);
            to_json(install_dependency_sync(id, Some(ctx.core.events.clone())))
        }
        "get_endfield_status" => val_json(get_endfield_status_sync()),
        "save_endfield_token" => {
            let token = req_str(&args, &["token"])?;
            to_json(save_endfield_token_sync(token))
        }
        "set_endfield_account" => {
            let role_id = req_str(&args, &["roleId", "role_id"])?;
            to_json(set_endfield_account_sync(role_id))
        }
        "disconnect_endfield" => to_json(disconnect_endfield_sync()),
        "fetch_endfield_notes" => val_json(fetch_endfield_notes_sync()),
        "claim_endfield_attendance" => to_json(claim_endfield_attendance_sync()),
        "get_nikke_status" => val_json(get_nikke_status_sync()),
        "save_nikke_cookie" => {
            let cookie = req_str(&args, &["cookie"])?;
            to_json(save_nikke_cookie_sync(cookie))
        }
        "disconnect_nikke" => to_json(disconnect_nikke_sync()),
        "fetch_nikke_notes" => val_json(fetch_nikke_notes_sync()),
        "get_morimens_status" => val_json(get_morimens_status_sync()),
        "save_morimens_uid" => {
            let uid = req_str(&args, &["uid"])?;
            to_json(save_morimens_uid_sync(uid))
        }
        "select_morimens_uid" => {
            let uid = req_str(&args, &["uid"])?;
            to_json(select_morimens_uid_sync(uid))
        }
        "remove_morimens_uid" => {
            let uid = req_str(&args, &["uid"])?;
            to_json(remove_morimens_uid_sync(uid))
        }
        "disconnect_morimens" => to_json(disconnect_morimens_sync()),
        "fetch_morimens_profile" => val_json(fetch_morimens_profile_cached_sync(
            opt_bool(&args, &["forceRefresh", "force_refresh"]),
        )),
        "get_wuwa_status" => val_json(get_wuwa_status_sync()),
        "wuwa_login" => {
            let email = req_str(&args, &["email"])?;
            let password = req_str(&args, &["password"])?;
            let region = opt_str(&args, &["region"]);
            let geetest: Option<WuwaGeetestResult> = args
                .get("geetest")
                .filter(|v| !v.is_null())
                .cloned()
                .map(|v| {
                    serde_json::from_value(v)
                        .map_err(|e| format!("Invalid geetest payload: {e}"))
                })
                .transpose()?;
            to_json(wuwa_login_sync(email, password, region, geetest))
        }
        "open_wuwa_geetest" => Err(
            "Kuro GeeTest verification requires the Halcyon desktop window.".to_string(),
        ),
        "open_account_login" | "cancel_account_login" => Err(
            "Account sign-in windows require the Halcyon desktop window.".to_string(),
        ),
        "handoff_to_installed_halcyon" => Err(
            "Handing off to an installed copy requires the Halcyon desktop window.".to_string(),
        ),
        "uninstall_halcyon" => Err(
            "Uninstalling Halcyon requires the Halcyon desktop window.".to_string(),
        ),
        "quit_app" => Err("Quitting Halcyon requires the Halcyon desktop window.".to_string()),
        "fetch_wuwa_profile" => {
            let force_refresh = args
                .get("forceRefresh")
                .or_else(|| args.get("force_refresh"))
                .and_then(|v| v.as_bool());
            to_json(fetch_wuwa_profile_sync(force_refresh))
        }
        "sync_wuwa_convene" => {
            let manual_url = opt_str(&args, &["manualUrl", "manual_url"]);
            to_json(sync_wuwa_convene_sync(manual_url))
        }
        "get_wuwa_convene_cache" => val_json(get_wuwa_convene_cache_sync()),
        "disconnect_wuwa" => to_json(disconnect_wuwa_sync()),
        "get_fgo_status" => val_json(get_fgo_status_sync()),
        "save_fgo_account" => {
            let region = opt_str(&args, &["region"]).unwrap_or_else(|| "NA".to_string());
            let friend_code = opt_str(&args, &["friendCode", "friend_code"]).unwrap_or_default();
            let master_name = opt_str(&args, &["masterName", "master_name"]);
            let master_level = args
                .get("masterLevel")
                .or_else(|| args.get("master_level"))
                .and_then(|v| v.as_i64());
            to_json(save_fgo_account_sync(
                &region,
                &friend_code,
                master_name,
                master_level,
            ))
        }
        "disconnect_fgo" => to_json(disconnect_fgo_sync()),
        "fetch_fgo_profile" => {
            let force_refresh = args
                .get("forceRefresh")
                .or_else(|| args.get("force_refresh"))
                .and_then(|v| v.as_bool());
            val_json(fetch_fgo_profile_sync(force_refresh))
        }
        "update_fgo_ap" => {
            let current_ap = args
                .get("currentAp")
                .or_else(|| args.get("current_ap"))
                .and_then(|v| v.as_i64())
                .ok_or_else(|| "Missing required argument: currentAp".to_string())?
                as i32;
            let max_ap = args
                .get("maxAp")
                .or_else(|| args.get("max_ap"))
                .and_then(|v| v.as_i64())
                .map(|n| n as i32);
            to_json(update_fgo_ap_sync(current_ap, max_ap))
        }
        "search_fgo_servants" => {
            let query = opt_str(&args, &["query"]).unwrap_or_default();
            let class_name = opt_str(&args, &["className", "class_name"]);
            let rarity = args
                .get("rarity")
                .and_then(|v| v.as_u64())
                .map(|n| n as u8);
            let region = opt_str(&args, &["region"]);
            to_json(search_fgo_servants_sync(
                &query,
                class_name.as_deref(),
                rarity,
                region.as_deref(),
            ))
        }
        "fetch_fgo_servant_detail" => {
            let collection_no = args
                .get("collectionNo")
                .or_else(|| args.get("collection_no"))
                .and_then(|v| v.as_i64())
                .ok_or_else(|| "Missing required argument: collectionNo".to_string())?;
            let region = opt_str(&args, &["region"]);
            to_json(fetch_fgo_servant_detail_sync(
                collection_no,
                region.as_deref(),
            ))
        }
        "list_fgo_battle_plans" => to_json(list_fgo_battle_plans_sync()),
        "load_fgo_battle_plan" => {
            let file_name = req_str(&args, &["fileName", "file_name"])?;
            to_json(load_fgo_battle_plan_sync(file_name))
        }
        "save_fgo_battle_plan" => {
            let plan_val = args
                .get("plan")
                .cloned()
                .ok_or_else(|| "Missing required argument: plan".to_string())?;
            let plan: FgoBattlePlan = serde_json::from_value(plan_val)
                .map_err(|e| format!("Invalid battle plan payload: {e}"))?;
            to_json(save_fgo_battle_plan_sync(plan))
        }
        "delete_fgo_battle_plan" => {
            let file_name = req_str(&args, &["fileName", "file_name"])?;
            to_json(delete_fgo_battle_plan_sync(file_name))
        }
        "fetch_hoyo_profile" => {
            let game = req_str(&args, &["game"])?;
            val_json(fetch_hoyo_profile_sync(&game))
        }
        "fetch_hoyo_character_detail" => {
            let game = req_str(&args, &["game"])?;
            let cid = args
                .get("characterId")
                .or_else(|| args.get("character_id"))
                .and_then(|v| v.as_i64())
                .ok_or_else(|| "Missing required argument: characterId".to_string())?;
            val_json(fetch_hoyo_character_detail_sync(&game, cid))
        }
        "fetch_hoyo_ledgers" => to_json(fetch_hoyo_ledgers()),
        "fetch_arknights_profile" => val_json(fetch_arknights_profile_sync()),
        "get_cached_arknights_profile" => {
            val_json(load_arknights_profile_cache().map(|(_, profile)| profile))
        }
        "fetch_endfield_profile" => val_json(fetch_endfield_profile_sync()),
        "fetch_nikke_profile" => val_json(fetch_nikke_profile_sync()),
        "fetch_nikke_character_detail" => {
            let name_code = args
                .get("nameCode")
                .or_else(|| args.get("name_code"))
                .and_then(|v| v.as_i64())
                .ok_or_else(|| "Missing required argument: nameCode".to_string())?;
            val_json(fetch_nikke_character_detail_sync(name_code))
        }
        "get_game_runtime_status" => val_json(ctx.core.game_tracker.snapshot()),
        "stop_game" => {
            let game = req_str(&args, &["game"])?;
            to_json(ctx.core.game_tracker.stop_game(&game, &ctx.core.events))
        }
        "get_arknights_status" => val_json(get_arknights_status_sync()),
        "send_arknights_email_code" => {
            let email = req_str(&args, &["email"])?;
            let server = opt_str(&args, &["server"]);
            to_json(send_arknights_email_code_sync(email, server))
        }
        "verify_arknights_email_code" => {
            let email = req_str(&args, &["email"])?;
            let code = req_str(&args, &["code"])?;
            let server = opt_str(&args, &["server"]);
            to_json(verify_arknights_email_code_sync(email, code, server))
        }
        "save_arknights_token" => {
            let channel_uid = req_str(&args, &["channelUid", "channel_uid"])?;
            let token = req_str(&args, &["token"])?;
            let server = opt_str(&args, &["server"]);
            to_json(save_arknights_token_sync(channel_uid, token, server))
        }
        "disconnect_arknights" => to_json(disconnect_arknights_sync()),
        "fetch_arknights_notes" => val_json(fetch_arknights_notes_sync()),
        "get_webhook_config" => val_json(load_webhook_config_sync()),
        "save_webhook_config" => {
            let raw = args
                .get("config")
                .cloned()
                .ok_or_else(|| "Missing required argument: config".to_string())?;
            let cfg =
                serde_json::from_value(raw).map_err(|e| format!("Invalid webhook config: {e}"))?;
            to_json(save_webhook_config_sync(cfg))
        }
        "test_discord_webhook" => {
            let url = opt_str(&args, &["url"]);
            let kind = opt_str(&args, &["kind"]);
            let cfg_override: Option<WebhookConfig> = args
                .get("config")
                .filter(|v| !v.is_null())
                .cloned()
                .and_then(|v| serde_json::from_value(v).ok());
            to_json(test_discord_webhook_sync(url, kind, cfg_override))
        }
        "send_stamina_digest" => {
            let raw = args
                .get("entries")
                .cloned()
                .ok_or_else(|| "Missing required argument: entries".to_string())?;
            let entries: Vec<StaminaDigestEntry> = serde_json::from_value(raw)
                .map_err(|e| format!("Invalid stamina digest entries: {e}"))?;
            to_json(send_stamina_digest_sync(entries))
        }
        "send_stamina_alert" => {
            let game = req_str(&args, &["game"])?;
            let resource_name = req_str(&args, &["resourceName", "resource_name"])?;
            let current = args.get("current").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
            let max = args.get("max").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
            let recovery_sec = args
                .get("recoverySec")
                .or_else(|| args.get("recovery_sec"))
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            to_json(send_stamina_alert_sync(
                game,
                resource_name,
                current,
                max,
                recovery_sec,
            ))
        }
        "fetch_hoyolab_endgame" => val_json(fetch_hoyolab_endgame_cached_sync(
            opt_bool(&args, &["forceRefresh", "force_refresh"]),
        )),
        "fetch_active_redeem_codes" => val_json(fetch_active_redeem_codes_sync()),
        "redeem_hoyolab_code" => {
            let game = req_str(&args, &["game"])?;
            let code = req_str(&args, &["code"])?;
            to_json(redeem_hoyolab_code_sync(game, code))
        }
        "get_pity_summary" => val_json(get_pity_summary_sync()),
        "sync_pity_from_webcache" => {
            let game = req_str(&args, &["game"])?;
            to_json(sync_pity_from_webcache_sync(game))
        }
        "send_endgame_alert" => {
            let game = req_str(&args, &["game"])?;
            let mode_name = req_str(&args, &["modeName", "mode_name"])?;
            let progress_label = req_str(&args, &["progressLabel", "progress_label"])?;
            let hours_left = args
                .get("hoursLeft")
                .or_else(|| args.get("hours_left"))
                .and_then(|v| v.as_i64())
                .unwrap_or(24);
            to_json(send_endgame_alert_sync(
                game,
                mode_name,
                progress_label,
                hours_left,
            ))
        }
        "dry_run_routine" => {
            let raw = args
                .get("routine")
                .cloned()
                .ok_or_else(|| "Missing required argument: routine".to_string())?;
            let routine: RoutineDocument = serde_json::from_value(raw)
                .map_err(|e| format!("Invalid routine payload: {e}"))?;
            to_json(dry_run_routine_sync(routine))
        }
        "export_halcyon_backup" => to_json(export_halcyon_backup_sync()),
        "export_halcyon_backup_to_file" => {
            let default_filename = opt_str(&args, &["defaultFilename", "default_filename"]);
            to_json(export_halcyon_backup_to_file_sync(default_filename, None))
        }
        "import_halcyon_backup" => {
            let json_str = req_str(&args, &["jsonStr", "json_str"])?;
            to_json(import_halcyon_backup_with_store(json_str, &ctx.core.ui_state))
        }
        "get_ui_state" => ctx.core.ui_state.get_json_value(),
        "save_ui_state" => {
            let state = args.get("state").cloned().unwrap_or(Value::Null);
            ctx.core.ui_state.merge_json_value(state)?;
            Ok(Value::Null)
        }
        "get_remote_access_status" => val_json(query_remote_access_sync()),
        "set_tailscale_serve" => {
            let enabled = req_bool(&args, &["enabled"])?;
            to_json(set_tailscale_serve_sync(enabled))
        }
        // Desktop-only: the pairing link embeds the bridge token, so the HTTP bridge must
        // never hand it out, not even to an already-authenticated client.
        "get_bridge_pairing_url" => Err(
            "Copying the bridge pairing link requires the Halcyon desktop window.".to_string(),
        ),
        "list_routines" => to_json(load_routines_sync()),
        "save_routine" => {
            let raw = args
                .get("routine")
                .cloned()
                .ok_or_else(|| "Missing required argument: routine".to_string())?;
            let routine: RoutineDocument = serde_json::from_value(raw)
                .map_err(|e| format!("Invalid routine payload: {e}"))?;
            to_json(save_routine_sync(routine))
        }
        "delete_routine" => {
            let id = req_str(&args, &["id"])?;
            to_json(delete_routine_sync(id))
        }
        "get_routine_schedule" => {
            let routine_id = req_str(&args, &["routineId", "routine_id"])?;
            to_json(get_routine_schedule_sync(routine_id))
        }
        "sync_routine_schedule" => {
            let routine_id = req_str(&args, &["routineId", "routine_id"])?;
            to_json(sync_routine_schedule_sync(routine_id))
        }
        "run_routine" => {
            let routine_id = req_str(&args, &["routineId", "routine_id"])?;
            to_json(start_routine_internal(
                ctx.core.events.clone(),
                &ctx.core.runner,
                ctx.core.ui_state.clone(),
                routine_id,
            ))
        }
        "stop_routine" => to_json(stop_routine_internal(&ctx.core.runner)),
        "get_active_routine" => val_json(get_active_routine_sync(&ctx.core.runner)),
        "recover_interrupted_overrides" => {
            to_json(recover_interrupted_overrides_sync(&ctx.core.routines))
        }
        "cancel_power_action" => to_json(cancel_power_action_internal(&ctx.core.runner)),
        "execute_power_action_now" => to_json(execute_power_action_now_internal(&ctx.core.runner)),
        "set_discord_rpc" => {
            let enabled = req_bool(&args, &["enabled"])?;
            let client_id = opt_str(&args, &["clientId", "client_id"]);
            let details = opt_str(&args, &["details"]).unwrap_or_default();
            let activity_state =
                opt_str(&args, &["activityState", "activity_state"]).unwrap_or_default();
            let large_image = opt_str(&args, &["largeImage", "large_image"]);
            let large_text = opt_str(&args, &["largeText", "large_text"]);
            let small_image = opt_str(&args, &["smallImage", "small_image"]);
            let small_text = opt_str(&args, &["smallText", "small_text"]);
            let buttons = args
                .get("buttons")
                .and_then(|v| serde_json::from_value(v.clone()).ok());
            to_json(set_discord_rpc_sync(
                &ctx.core.discord_rpc,
                enabled,
                client_id,
                details,
                activity_state,
                large_image,
                large_text,
                small_image,
                small_text,
                buttons,
            ))
        }
        "clear_discord_rpc" => to_json(clear_discord_rpc_sync(&ctx.core.discord_rpc)),
        // Desktop-window-only commands safely no-op in browser mode
        "set_minimize_to_tray" | "set_window_size_preset" | "set_process_low_priority" => {
            Ok(Value::Null)
        }
        _ => Err(format!("Unknown Halcyon bridge command: {cmd}")),
    }
}

fn handle_client(stream: TcpStream, ctx: BridgeContext) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(30)));
    let _ = stream.set_write_timeout(Some(WRITE_TIMEOUT));
    let Ok(read_stream) = stream.try_clone() else {
        return;
    };
    let mut reader = BufReader::new(read_stream);

    let req = match parse_http_request(&mut reader) {
        Ok(r) => r,
        Err(_) => return,
    };

    // Drop the buffered reader and clear read timeout before SSE or long command responses
    // (keep the 5s write timeout active so stalled peers cannot wedge worker threads).
    drop(reader);
    let _ = stream.set_read_timeout(None);

    let mut stream = stream;

    let gate = gate_request(&req, &ctx.token);
    let cors = gate.allow_origin.as_deref();

    match gate.decision {
        GateDecision::Reject { status, error } => {
            let extra: &[(&str, &str)] = if status == STATUS_UNAUTHORIZED {
                &[("WWW-Authenticate", "Bearer realm=\"Halcyon\"")]
            } else {
                &[]
            };
            write_json_response_with(
                &mut stream,
                status,
                &json!({ "ok": false, "error": error }),
                cors,
                extra,
            );
            return;
        }
        GateDecision::Preflight => {
            let _ = stream.write_all(preflight_head(cors).as_bytes());
            let _ = stream.flush();
            let _ = stream.shutdown(Shutdown::Write);
            return;
        }
        GateDecision::Public => {
            if (req.method == "GET" || req.method == "HEAD")
                && serve_static_asset(
                    &mut stream,
                    &req.path,
                    req.method == "HEAD",
                    ctx.asset_resolver.as_ref(),
                    cors,
                )
            {
                return;
            }
        }
        GateDecision::Api => {
            if req.method == "GET" && req.path == "/api/health" {
                write_json_response(
                    &mut stream,
                    "200 OK",
                    &json!({
                        "ok": true,
                        "mode": if ctx.desktop_embedded { "desktop-embedded" } else { "headless-bridge" }
                    }),
                    cors,
                );
                return;
            }

            if req.method == "GET" && req.path == SSE_PATH {
                let Some(_sse_guard) = try_acquire_slot(&ctx.active_sse, MAX_SSE_CLIENTS) else {
                    write_json_response(
                        &mut stream,
                        "503 Service Unavailable",
                        &json!({ "ok": false, "error": "Too many concurrent SSE connections" }),
                        cors,
                    );
                    return;
                };
                let rx = ctx.core.events.subscribe();
                handle_sse_stream(stream, rx, cors);
                return;
            }

            if req.method == "GET" && req.path == THUMB_API_PATH {
                serve_screenshot_thumb(&mut stream, &req.query, cors);
                return;
            }

            if req.method == "POST" {
                if let Some(cmd) = req.path.strip_prefix("/api/") {
                    let cmd = cmd.trim_matches('/');
                    let args: Value = if req.body.is_empty() {
                        json!({})
                    } else {
                        match serde_json::from_slice(&req.body) {
                            Ok(v) => v,
                            Err(e) => {
                                write_json_response(
                                    &mut stream,
                                    "400 Bad Request",
                                    &json!({ "ok": false, "error": format!("Invalid JSON body: {e}") }),
                                    cors,
                                );
                                return;
                            }
                        }
                    };

                    let payload = match dispatch_command(cmd, args, &ctx) {
                        Ok(data) => json!({ "ok": true, "data": data }),
                        Err(err) => json!({ "ok": false, "error": err }),
                    };
                    write_json_response(&mut stream, "200 OK", &payload, cors);
                    return;
                }
            }
        }
    }

    write_json_response(
        &mut stream,
        "404 Not Found",
        &json!({ "ok": false, "error": format!("Not found: {} {}", req.method, req.path) }),
        cors,
    );
}

fn serve_loop(listener: TcpListener, ctx: BridgeContext) {
    for incoming in listener.incoming() {
        let Ok(mut stream) = incoming else {
            continue;
        };
        let Some(worker_guard) = try_acquire_slot(&ctx.active_workers, MAX_HTTP_WORKERS) else {
            let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
            write_json_response(
                &mut stream,
                "503 Service Unavailable",
                &json!({ "ok": false, "error": "Halcyon bridge busy — try again shortly" }),
                None,
            );
            continue;
        };
        let ctx_clone = ctx.clone();
        thread::spawn(move || {
            let _guard = worker_guard;
            handle_client(stream, ctx_clone);
        });
    }
}

/// Desktop-shell context kept until remote access needs the bridge.
struct DesktopBridge {
    core: CoreServices,
    asset_resolver: Option<AssetResolverFn>,
    running: Mutex<bool>,
}

/// Register the desktop GUI's services so the embedded bridge can be started on demand.
/// Does not open a socket; see [`ensure_desktop_bridge_running`].
pub fn register_desktop_bridge(core: CoreServices, asset_resolver: Option<AssetResolverFn>) {
    let _ = DESKTOP_BRIDGE.set(DesktopBridge {
        core,
        asset_resolver,
        running: Mutex::new(false),
    });
}

/// Idempotently start the desktop-embedded loopback bridge (used when Tailscale remote
/// access is, or becomes, enabled). Returns `true` once this process is serving
/// [`BRIDGE_ADDR`]. Returns `false` if the desktop context was never registered or the
/// port is held by another process (e.g. a `--headless-bridge` instance, which then keeps
/// serving remote clients itself).
pub fn ensure_desktop_bridge_running() -> bool {
    let Some(bridge) = DESKTOP_BRIDGE.get() else {
        return false;
    };
    let mut running = bridge.running.lock().unwrap_or_else(|e| e.into_inner());
    if *running {
        return true;
    }
    let listener = match TcpListener::bind(BRIDGE_ADDR) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("[Halcyon Bridge] Desktop bridge could not bind {BRIDGE_ADDR}: {e}");
            return false;
        }
    };
    let ctx = BridgeContext::new(bridge.core.clone(), bridge.asset_resolver.clone(), true);
    thread::spawn(move || serve_loop(listener, ctx));
    *running = true;
    true
}

/// Run the standalone headless HTTP/SSE bridge without initializing any GUI.
/// Invoked via `halcyon.exe --headless-bridge`.
pub fn run_headless_server(core: CoreServices) {
    let listener = match TcpListener::bind(BRIDGE_ADDR) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("[Halcyon Bridge] Failed to bind {BRIDGE_ADDR}: {e}");
            std::process::exit(1);
        }
    };

    println!("[Halcyon Bridge] Listening on http://{BRIDGE_ADDR} (loopback-only)");
    match pairing_url(&format!("http://{BRIDGE_ADDR}")) {
        Some(url) => {
            println!("[Halcyon Bridge] Pair a browser with: {url}");
            println!(
                "[Halcyon Bridge] API clients: send `Authorization: Bearer <token>` (token file: {})",
                security::bridge_token_path().display()
            );
        }
        None => eprintln!(
            "[Halcyon Bridge] No bridge token is available; every /api request will be refused."
        ),
    }
    let ctx = BridgeContext::new(core, None, false);
    serve_loop(listener, ctx);
}

/* ===========================
   SCREENSHOT THUMBNAILS
   (`halcyon-shot://localhost/thumb?path=` in the desktop window — served on Windows as
   `http://halcyon-shot.localhost/thumb?path=` — and `GET /api/screenshot-thumb` here)
=========================== */

/// Authenticated bridge route for binary screenshot thumbnails.
pub const THUMB_API_PATH: &str = "/api/screenshot-thumb";
/// `Cache-Control` for rendered thumbnails (and the raw fallback).
pub const THUMB_CACHE_CONTROL: &str = "private, max-age=3600";
const THUMB_MAX_WIDTH: u32 = 320;
const THUMB_JPEG_QUALITY: u8 = 82;
/// Bumped whenever the rendering parameters change, so stale thumbnails are never served.
const THUMB_RENDER_VERSION: &str = "thumb-v1-320-q82";
/// Same cap as `runner::read_screenshot_base64_sync`.
const MAX_SCREENSHOT_SOURCE_BYTES: u64 = 16 * 1024 * 1024;
/// Concurrent decodes (a 4K RGBA screenshot decodes to ~33 MB, so a gallery's worth of
/// parallel cache misses must not all decode at once).
const MAX_CONCURRENT_THUMB_RENDERS: usize = 3;

/// `%APPDATA%\Halcyon\thumb_cache`.
fn thumb_cache_dir() -> PathBuf {
    let base = std::env::var("APPDATA").unwrap_or_else(|_| r"C:\Automation".to_string());
    PathBuf::from(base).join("Halcyon").join("thumb_cache")
}

/// Bounded slots for thumbnail decodes shared by the desktop protocol and the bridge.
struct RenderSlots {
    active: Mutex<usize>,
    freed: std::sync::Condvar,
}

struct RenderSlot(&'static RenderSlots);

impl Drop for RenderSlot {
    fn drop(&mut self) {
        let mut active = self.0.active.lock().unwrap_or_else(|e| e.into_inner());
        *active = active.saturating_sub(1);
        self.0.freed.notify_one();
    }
}

fn acquire_render_slot() -> RenderSlot {
    static SLOTS: OnceLock<RenderSlots> = OnceLock::new();
    let slots = SLOTS.get_or_init(|| RenderSlots { active: Mutex::new(0), freed: std::sync::Condvar::new() });
    let mut active = slots.active.lock().unwrap_or_else(|e| e.into_inner());
    while *active >= MAX_CONCURRENT_THUMB_RENDERS {
        active = slots.freed.wait(active).unwrap_or_else(|e| e.into_inner());
    }
    *active += 1;
    RenderSlot(slots)
}

/// Case-insensitive, separator-agnostic "`path` is lexically inside `root`" (Windows paths).
fn lexically_inside(root: &Path, path: &Path) -> bool {
    let norm = |p: &Path| {
        let s = p.to_string_lossy().replace('/', "\\").to_lowercase();
        let s = s.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(s);
        s.trim_end_matches('\\').to_string()
    };
    let (root, path) = (norm(root), norm(path));
    !root.is_empty() && path.len() > root.len() + 1 && path.starts_with(&root) && path[root.len()..].starts_with('\\')
}

/// Resolve a client-supplied screenshot path. The allowed set is exactly what
/// `runner::read_screenshot_base64_sync` allows (`security::canonical_child_of` the
/// screenshots folder); this only refines the refusal: a `..` segment or a path lexically
/// outside the folder is always 403 (never an existence oracle), a missing file inside it 404.
fn resolve_screenshot_path(shots_root: &Path, raw_path: &str) -> Result<PathBuf, (u16, String)> {
    let raw = raw_path.trim();
    if raw.is_empty() || raw.contains('\0') {
        return Err((400, "Missing or invalid screenshot path".to_string()));
    }
    let user = Path::new(raw);
    match security::canonical_child_of(shots_root, user) {
        Ok(path) => Ok(path),
        Err(_) => {
            let traverses = user.components().any(|c| matches!(c, std::path::Component::ParentDir));
            let candidate = if user.is_absolute() { user.to_path_buf() } else { shots_root.join(user) };
            if traverses || !lexically_inside(shots_root, &candidate) || candidate.exists() {
                Err((403, "Requested path is outside the screenshots folder.".to_string()))
            } else {
                Err((404, "Screenshot file not found".to_string()))
            }
        }
    }
}

/// MIME type of a PNG / JPEG / WebP by magic bytes.
fn sniff_image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        Some("image/png")
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("image/jpeg")
    } else if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("image/webp")
    } else {
        None
    }
}

/// Decode `raw`, shrink it to at most [`THUMB_MAX_WIDTH`] wide (aspect kept, never upscaled)
/// and encode it as a quality-82 JPEG.
fn encode_thumbnail(raw: &[u8]) -> Result<Vec<u8>, String> {
    let img = image::ImageReader::new(std::io::Cursor::new(raw))
        .with_guessed_format()
        .map_err(|e| format!("Unreadable image: {e}"))?
        .decode()
        .map_err(|e| format!("Undecodable image: {e}"))?;
    let (w, h) = (img.width(), img.height());
    if w == 0 || h == 0 {
        return Err("Empty image".to_string());
    }
    let img = if w > THUMB_MAX_WIDTH {
        let nh = (u64::from(h) * u64::from(THUMB_MAX_WIDTH) / u64::from(w)).clamp(1, u64::from(u32::MAX)) as u32;
        img.resize_exact(THUMB_MAX_WIDTH, nh, image::imageops::FilterType::Triangle)
    } else {
        img
    };
    // JPEG has no alpha channel.
    let rgb = img.to_rgb8();
    let mut out = Vec::with_capacity(32 * 1024);
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, THUMB_JPEG_QUALITY)
        .encode_image(&rgb)
        .map_err(|e| format!("JPEG encode failed: {e}"))?;
    Ok(out)
}

/// Shared by the `halcyon-shot` protocol and `GET /api/screenshot-thumb`: a JPEG thumbnail
/// (at most 320 px wide) of a screenshot inside the configured screenshots folder, cached on
/// disk under `%APPDATA%\Halcyon\thumb_cache\` keyed by (canonical path, size, mtime). A file
/// that sniffs as PNG/JPEG/WebP but cannot be decoded is returned raw.
///
/// Errors carry an HTTP status: 400 invalid path, 403 outside the screenshots folder,
/// 404 missing, 413 over 16 MiB, 415 not a supported image.
pub fn render_screenshot_thumbnail(raw_path: &str) -> Result<(Vec<u8>, &'static str), (u16, String)> {
    render_screenshot_thumbnail_in(&crate::setup_manager::screenshots_dir(), &thumb_cache_dir(), raw_path)
}

fn render_screenshot_thumbnail_in(
    shots_root: &Path,
    cache_dir: &Path,
    raw_path: &str,
) -> Result<(Vec<u8>, &'static str), (u16, String)> {
    let target = resolve_screenshot_path(shots_root, raw_path)?;
    let meta = fs::metadata(&target).map_err(|_| (404, "Screenshot file not found".to_string()))?;
    if !meta.is_file() {
        return Err((404, "Screenshot file not found".to_string()));
    }
    let ext = target
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if !matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp") {
        return Err((415, "Unsupported image format".to_string()));
    }
    if meta.len() > MAX_SCREENSHOT_SOURCE_BYTES {
        return Err((413, format!(
            "Screenshot file exceeds maximum size of {} MiB",
            MAX_SCREENSHOT_SOURCE_BYTES / (1024 * 1024)
        )));
    }
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let key = format!(
        "{:x}",
        md5::compute(format!(
            "{THUMB_RENDER_VERSION}\u{1f}{}\u{1f}{}\u{1f}{mtime}",
            target.to_string_lossy(),
            meta.len()
        ))
    );
    let cached = cache_dir.join(format!("{key}.jpg"));
    if let Ok(bytes) = fs::read(&cached) {
        if sniff_image_mime(&bytes) == Some("image/jpeg") {
            return Ok((bytes, "image/jpeg"));
        }
    }

    let raw = fs::read(&target).map_err(|_| (404, "Screenshot file not found".to_string()))?;
    let rendered = {
        let _slot = acquire_render_slot();
        encode_thumbnail(&raw)
    };
    match rendered {
        Ok(jpeg) => {
            // Unique temp + rename: concurrent renders of one key never expose a partial JPEG.
            let _ = crate::http_client::atomic_write(&cached, &jpeg);
            Ok((jpeg, "image/jpeg"))
        }
        Err(e) => match sniff_image_mime(&raw) {
            Some(mime) => Ok((raw, mime)),
            None => Err((415, e)),
        },
    }
}

/// Percent-decode one query value (`+` = space). Invalid escapes, invalid UTF-8 and NUL are
/// rejected.
pub fn decode_query_value(raw: &str) -> Option<String> {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'%' => {
                let hex = bytes.get(i + 1..i + 3)?;
                let hex = std::str::from_utf8(hex).ok()?;
                out.push(u8::from_str_radix(hex, 16).ok()?);
                i += 3;
            }
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    let s = String::from_utf8(out).ok()?;
    (!s.contains('\0')).then_some(s)
}

/// `(status, content type, body)` for a thumbnail request with raw query string `query`
/// (`path=<url-encoded>`, any other parameter such as a `v=` cache buster ignored). Errors are
/// a small JSON body.
pub fn screenshot_thumb_reply(query: Option<&str>) -> (u16, &'static str, Vec<u8>) {
    thumb_reply_with(query, render_screenshot_thumbnail)
}

fn thumb_reply_with(
    query: Option<&str>,
    render: impl FnOnce(&str) -> Result<(Vec<u8>, &'static str), (u16, String)>,
) -> (u16, &'static str, Vec<u8>) {
    let result = query
        .and_then(|q| query_param(q, "path"))
        .ok_or((400, "Missing required query parameter: path".to_string()))
        .and_then(|raw| decode_query_value(raw).ok_or((400, "Invalid path encoding".to_string())))
        .and_then(|path| render(&path));
    match result {
        Ok((bytes, mime)) => (200, mime, bytes),
        Err((status, error)) => (
            status,
            "application/json; charset=utf-8",
            json!({ "ok": false, "error": error }).to_string().into_bytes(),
        ),
    }
}

fn status_line(code: u16) -> &'static str {
    match code {
        200 => "200 OK",
        400 => "400 Bad Request",
        403 => "403 Forbidden",
        404 => "404 Not Found",
        413 => "413 Payload Too Large",
        415 => "415 Unsupported Media Type",
        _ => "500 Internal Server Error",
    }
}

fn serve_screenshot_thumb(stream: &mut TcpStream, query: &str, allow_origin: Option<&str>) {
    let (status, mime, body) = screenshot_thumb_reply(Some(query));
    let cache = if status == 200 { THUMB_CACHE_CONTROL } else { "no-store" };
    write_bytes_response(stream, status_line(status), mime, cache, &body, false, allow_origin, &[]);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn parses_post_json_request() {
        let raw = b"POST /api/run_dailies?x=1 HTTP/1.1\r\nHost: 127.0.0.1:1422\r\nContent-Type: application/json\r\nContent-Length: 14\r\n\r\n{\"game\":\"All\"}";
        let mut reader = BufReader::new(Cursor::new(&raw[..]));
        let req = parse_http_request(&mut reader).expect("valid HTTP request");
        assert_eq!(req.method, "POST");
        assert_eq!(req.path, "/api/run_dailies");
        assert_eq!(req.query, "x=1");
        assert_eq!(req.header("host"), Some("127.0.0.1:1422"));
        assert_eq!(req.body, br#"{"game":"All"}"#);
    }

    const TOKEN: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    fn parse(raw: &str) -> HttpRequest {
        let mut reader = BufReader::new(Cursor::new(raw.as_bytes().to_vec()));
        parse_http_request(&mut reader).expect("valid HTTP request")
    }

    fn post(path: &str, extra_headers: &str) -> HttpRequest {
        let body = "{}";
        parse(&format!(
            "POST {path} HTTP/1.1\r\nHost: 127.0.0.1:1422\r\n{extra_headers}Content-Length: {}\r\n\r\n{body}",
            body.len()
        ))
    }

    fn get(target: &str, host: &str, extra_headers: &str) -> HttpRequest {
        parse(&format!("GET {target} HTTP/1.1\r\nHost: {host}\r\n{extra_headers}\r\n"))
    }

    fn status_of(gate: &Gate) -> Option<&'static str> {
        match gate.decision {
            GateDecision::Reject { status, .. } => Some(status),
            _ => None,
        }
    }

    #[test]
    fn api_without_token_is_401() {
        let req = post("/api/get_runner_status", "Content-Type: application/json\r\n");
        assert_eq!(status_of(&gate_request(&req, TOKEN)), Some("401 Unauthorized"));

        let wrong = post(
            "/api/get_runner_status",
            &format!("Content-Type: application/json\r\nAuthorization: Bearer {}\r\n", &TOKEN[1..]),
        );
        assert_eq!(status_of(&gate_request(&wrong, TOKEN)), Some("401 Unauthorized"));

        let health = get("/api/health", "127.0.0.1:1422", "");
        assert_eq!(status_of(&gate_request(&health, TOKEN)), Some("401 Unauthorized"));
    }

    #[test]
    fn api_with_bearer_or_header_token_is_allowed() {
        let bearer = post(
            "/api/get_runner_status",
            &format!("Content-Type: application/json; charset=utf-8\r\nAuthorization: Bearer {TOKEN}\r\n"),
        );
        assert_eq!(gate_request(&bearer, TOKEN).decision, GateDecision::Api);

        let custom = post(
            "/api/get_runner_status",
            &format!("Content-Type: Application/JSON\r\nX-Halcyon-Token: {TOKEN}\r\n"),
        );
        assert_eq!(gate_request(&custom, TOKEN).decision, GateDecision::Api);
    }

    #[test]
    fn query_token_only_unlocks_the_sse_stream() {
        let sse = get(&format!("/api/events?token={TOKEN}"), "127.0.0.1:1422", "");
        assert_eq!(gate_request(&sse, TOKEN).decision, GateDecision::Api);

        let post_with_query = post(
            &format!("/api/stop_dailies?token={TOKEN}"),
            "Content-Type: application/json\r\n",
        );
        assert_eq!(
            status_of(&gate_request(&post_with_query, TOKEN)),
            Some("401 Unauthorized")
        );
    }

    #[test]
    fn empty_expected_token_denies_everything() {
        let req = post("/api/get_runner_status", "Content-Type: application/json\r\nAuthorization: Bearer \r\n");
        assert_eq!(status_of(&gate_request(&req, "")), Some("401 Unauthorized"));
        let req = get("/api/events?token=", "127.0.0.1:1422", "");
        assert_eq!(status_of(&gate_request(&req, "")), Some("401 Unauthorized"));
    }

    #[test]
    fn non_json_content_type_is_415() {
        let auth = format!("Authorization: Bearer {TOKEN}\r\n");
        for ct in ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "application/jsonp"] {
            let req = post("/api/stop_dailies", &format!("{auth}Content-Type: {ct}\r\n"));
            assert_eq!(
                status_of(&gate_request(&req, TOKEN)),
                Some("415 Unsupported Media Type"),
                "content type {ct}"
            );
        }
        let missing = post("/api/stop_dailies", &auth);
        assert_eq!(status_of(&gate_request(&missing, TOKEN)), Some("415 Unsupported Media Type"));
    }

    #[test]
    fn untrusted_origin_is_403() {
        let auth = format!("Authorization: Bearer {TOKEN}\r\nContent-Type: application/json\r\n");
        for origin in [
            "https://evil.example",
            "null",
            "http://127.0.0.1:1423",
            "https://127.0.0.1:1422",
            "http://localhost.evil.example:1422",
            "https://evil-ts.net",
            "https://ts.net",
            "https://machine.ts.net.evil.example",
            "http://127.0.0.1:1422/path",
        ] {
            let req = post("/api/get_runner_status", &format!("{auth}Origin: {origin}\r\n"));
            assert_eq!(
                status_of(&gate_request(&req, TOKEN)),
                Some("403 Forbidden"),
                "origin {origin}"
            );
        }
        // Untrusted Origin is refused even for the public UI shell.
        let page = get("/", "127.0.0.1:1422", "Origin: https://evil.example\r\n");
        assert_eq!(status_of(&gate_request(&page, TOKEN)), Some("403 Forbidden"));
    }

    #[test]
    fn untrusted_host_is_403_dns_rebinding_defence() {
        for host in [
            "evil.example:1422",
            "127.0.0.1:8080",
            "localhost",
            "machine.ts.net.evil.example",
            "100.128.0.1",
            "10.0.0.5:1422",
        ] {
            let req = get("/", host, "");
            assert_eq!(status_of(&gate_request(&req, TOKEN)), Some("403 Forbidden"), "host {host}");
        }
        let missing = parse("GET / HTTP/1.1\r\n\r\n");
        assert_eq!(status_of(&gate_request(&missing, TOKEN)), Some("403 Forbidden"));
    }

    #[test]
    fn duplicate_security_headers_are_rejected() {
        let mut reader = BufReader::new(Cursor::new(
            b"GET / HTTP/1.1\r\nHost: 127.0.0.1:1422\r\nHost: evil.example\r\n\r\n".to_vec(),
        ));
        assert!(parse_http_request(&mut reader).is_err());
    }

    #[test]
    fn trusted_hosts_and_origins_are_reflected_exactly() {
        let auth = format!("Authorization: Bearer {TOKEN}\r\n");
        for host in ["127.0.0.1:1422", "localhost:1422", "[::1]:1422", "alighieri.tail392a31.ts.net", "100.101.102.103"] {
            let req = get("/api/events", host, &auth);
            assert_eq!(gate_request(&req, TOKEN).decision, GateDecision::Api, "host {host}");
        }

        let local = get("/", "127.0.0.1:1422", "Origin: http://127.0.0.1:1422\r\n");
        let gate = gate_request(&local, TOKEN);
        assert_eq!(gate.decision, GateDecision::Public);
        assert_eq!(gate.allow_origin.as_deref(), Some("http://127.0.0.1:1422"));

        let remote = get(
            "/api/events",
            "alighieri.tail392a31.ts.net",
            &format!("{auth}Origin: https://alighieri.tail392a31.ts.net\r\n"),
        );
        let gate = gate_request(&remote, TOKEN);
        assert_eq!(gate.decision, GateDecision::Api);
        assert_eq!(gate.allow_origin.as_deref(), Some("https://alighieri.tail392a31.ts.net"));

        // Tailscale Serve that rewrites Host to loopback still accepts the tailnet Origin.
        let proxied = get(
            "/api/events",
            "127.0.0.1:1422",
            &format!("{auth}Origin: https://alighieri.tail392a31.ts.net\r\n"),
        );
        assert_eq!(gate_request(&proxied, TOKEN).decision, GateDecision::Api);

        // Another tailnet's *.ts.net page cannot drive this bridge through its own name.
        let foreign = get(
            "/api/events",
            "alighieri.tail392a31.ts.net",
            &format!("{auth}Origin: https://attacker.tail999.ts.net\r\n"),
        );
        assert_eq!(status_of(&gate_request(&foreign, TOKEN)), Some("403 Forbidden"));
    }

    #[test]
    fn preflight_reflects_only_trusted_origin_and_lists_auth_headers() {
        let req = parse(
            "OPTIONS /api/run_dailies HTTP/1.1\r\nHost: 127.0.0.1:1422\r\nOrigin: http://localhost:1422\r\n\r\n",
        );
        let gate = gate_request(&req, TOKEN);
        assert_eq!(gate.decision, GateDecision::Preflight);
        let head = preflight_head(gate.allow_origin.as_deref());
        assert!(head.contains("Access-Control-Allow-Origin: http://localhost:1422\r\n"));
        assert!(head.contains("Access-Control-Allow-Headers: Content-Type, Authorization, X-Halcyon-Token\r\n"));
        assert!(head.contains("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n"));
        assert!(head.starts_with("HTTP/1.1 204 No Content\r\n"));

        let evil = parse(
            "OPTIONS /api/run_dailies HTTP/1.1\r\nHost: 127.0.0.1:1422\r\nOrigin: https://evil.example\r\n\r\n",
        );
        assert_eq!(status_of(&gate_request(&evil, TOKEN)), Some("403 Forbidden"));
    }

    #[test]
    fn no_response_ever_uses_wildcard_cors() {
        let heads = [
            response_head("200 OK", Some("application/json"), Some(2), "no-store", None, &[]),
            response_head("200 OK", Some("text/html"), Some(2), "no-cache", Some("http://127.0.0.1:1422"), &[]),
            preflight_head(None),
            preflight_head(Some("https://machine.ts.net")),
        ];
        for head in heads {
            assert!(!head.contains("Access-Control-Allow-Origin: *"), "{head}");
            assert!(head.contains("Vary: Origin\r\n"));
        }
        assert!(!preflight_head(None).contains("Access-Control-Allow-Origin"));
    }

    #[test]
    fn static_ui_needs_no_token() {
        let req = get("/assets/index-abc.js", "127.0.0.1:1422", "");
        assert_eq!(gate_request(&req, TOKEN).decision, GateDecision::Public);
    }

    #[test]
    fn bridge_addr_matches_bridge_port() {
        assert!(BRIDGE_ADDR.ends_with(&format!(":{BRIDGE_PORT}")));
    }

    #[test]
    fn formats_sse_frame_correctly() {
        let frame = format_sse_frame("runner:log", r#"{"line":"ok"}"#);
        assert_eq!(frame, "event: runner:log\ndata: {\"line\":\"ok\"}\n\n");
    }

    /// In-memory services, a throwaway ui-state file and the test `TOKEN` — never
    /// `CoreServices::init()` (crash recovery) or the real token under `%APPDATA%`.
    fn test_context(tag: &str) -> (BridgeContext, PathBuf) {
        let dir = std::env::temp_dir().join(format!("halcyon_bridge_{tag}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let core = CoreServices {
            runner: Arc::new(crate::runner::RunnerState::default()),
            routines: Arc::new(crate::routines::RoutineState::default()),
            discord_rpc: Arc::new(crate::discord_rpc::DiscordRpcState::default()),
            game_tracker: Arc::new(crate::game_tracker::GameTrackerState::default()),
            events: crate::events::EventSink::new(),
            ui_state: crate::ui_state::UiStateStore::open(dir.join("ui_state.json")),
        };
        let ctx = BridgeContext {
            core,
            asset_resolver: None,
            desktop_embedded: true,
            token: Arc::from(TOKEN),
            active_workers: Arc::new(AtomicUsize::new(0)),
            active_sse: Arc::new(AtomicUsize::new(0)),
        };
        (ctx, dir)
    }

    /// One real HTTP exchange through `handle_client` on an ephemeral loopback socket;
    /// returns the parsed JSON body.
    fn http_roundtrip(ctx: BridgeContext, request: &str) -> (String, Value) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let server = thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            handle_client(stream, ctx);
        });
        let mut client = TcpStream::connect(addr).unwrap();
        client.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
        client.write_all(request.as_bytes()).unwrap();
        let mut raw = String::new();
        client.read_to_string(&mut raw).unwrap();
        server.join().unwrap();
        let body = raw.split_once("\r\n\r\n").map_or("", |(_, b)| b);
        let json = serde_json::from_str(body).unwrap_or_else(|e| panic!("non-JSON body ({e}): {raw}"));
        (raw, json)
    }

    #[test]
    fn bridge_never_hands_out_the_pairing_link_even_to_an_authenticated_client() {
        let (ctx, dir) = test_context("pairing");
        let post_api = |cmd: &str| {
            format!(
                "POST /api/{cmd} HTTP/1.1\r\nHost: 127.0.0.1:1422\r\nAuthorization: Bearer {TOKEN}\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{{}}"
            )
        };

        // Control: the same request with the same bearer token reaches a harmless command.
        let (_, ok) = http_roundtrip(ctx.clone(), &post_api("set_minimize_to_tray"));
        assert_eq!(ok["ok"], json!(true), "{ok}");

        let (raw, resp) = http_roundtrip(ctx.clone(), &post_api("get_bridge_pairing_url"));
        assert!(raw.starts_with("HTTP/1.1 200 OK\r\n"), "{raw}");
        assert_eq!(resp["ok"], json!(false), "{resp}");
        assert!(resp.get("data").is_none(), "{resp}");
        assert!(resp["error"].as_str().is_some_and(|e| e.contains("desktop window")), "{resp}");
        assert!(!raw.contains("#token="), "{raw}");
        assert!(!raw.contains(TOKEN), "{raw}");

        // Also with arguments, and straight through the dispatcher.
        let with_base = json!({ "baseUrl": "http://127.0.0.1:1422" });
        assert!(dispatch_command("get_bridge_pairing_url", with_base, &ctx).is_err());

        drop(ctx);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn pairing_base_url_accepts_only_this_bridges_own_addresses() {
        for ok in [
            "http://127.0.0.1:1422",
            "http://localhost:1422/",
            "  http://[::1]:1422  ",
            "https://alighieri.tail392a31.ts.net",
            "HTTPS://alighieri.tail392a31.ts.net/",
            "http://100.101.102.103",
            "http://100.101.102.103:1422/halcyon",
        ] {
            assert_eq!(validate_pairing_base_url(ok).as_deref(), Ok(ok.trim()), "{ok:?}");
        }
        for bad in [
            "",
            "127.0.0.1:1422",
            "ftp://127.0.0.1:1422",
            "javascript://127.0.0.1:1422",
            "https://127.0.0.1:1422",
            "http://127.0.0.1:8080",
            "http://127.0.0.1",
            "https://evil.example",
            "https://alighieri.tail392a31.ts.net.evil.example",
            "https://user@alighieri.tail392a31.ts.net",
            "http://100.128.0.1",
            "http://10.0.0.5:1422",
            "http://127.0.0.1:1422/#token=x",
            "http://127.0.0.1:1422#x",
            "http://127.0.0.1:1422/?next=https://evil.example",
            "http://127.0.0.1:1422/a b",
            "http://127.0.0.1:1422/\u{0}",
            "http://127.0.0.1:1422/a\nb",
            "http://",
        ] {
            assert!(validate_pairing_base_url(bad).is_err(), "accepted {bad:?}");
        }
    }

    /* ---------- screenshot thumbnails ---------- */

    fn png_bytes(w: u32, h: u32) -> Vec<u8> {
        // RGBA on purpose: the JPEG path must drop alpha.
        let img = image::RgbaImage::from_fn(w, h, |x, y| image::Rgba([(x % 256) as u8, (y % 256) as u8, 128, 200]));
        let mut out = Vec::new();
        image::DynamicImage::ImageRgba8(img)
            .write_to(&mut Cursor::new(&mut out), image::ImageFormat::Png)
            .unwrap();
        out
    }

    /// `(base, base/screenshots, base/thumb_cache)` under a fresh temp dir.
    fn thumb_dirs(tag: &str) -> (PathBuf, PathBuf, PathBuf) {
        let base = std::env::temp_dir().join(format!("halcyon_thumb_{tag}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let shots = base.join("screenshots");
        fs::create_dir_all(&shots).unwrap();
        (base.clone(), shots, base.join("thumb_cache"))
    }

    fn cache_files(cache: &Path) -> Vec<PathBuf> {
        fs::read_dir(cache).map(|d| d.flatten().map(|e| e.path()).collect()).unwrap_or_default()
    }

    #[test]
    fn thumbnail_is_a_320px_jpeg_served_from_the_disk_cache_and_never_upscaled() {
        let (base, shots, cache) = thumb_dirs("render");
        let src = shots.join("run_001.png");
        fs::write(&src, png_bytes(640, 400)).unwrap();

        let (jpeg, mime) = render_screenshot_thumbnail_in(&shots, &cache, src.to_str().unwrap()).unwrap();
        assert_eq!(mime, "image/jpeg");
        let decoded = image::load_from_memory(&jpeg).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (320, 200), "aspect ratio kept");
        let cached = cache_files(&cache);
        assert_eq!(cached.len(), 1, "{cached:?}");
        assert_eq!(cached[0].extension().and_then(|e| e.to_str()), Some("jpg"));
        assert_eq!(fs::read(&cached[0]).unwrap(), jpeg);

        // The next request (relative path, same file) is served from the cache: swap the cached
        // JPEG for a marker and expect the marker back.
        let marker = encode_thumbnail(&png_bytes(8, 8)).unwrap();
        fs::write(&cached[0], &marker).unwrap();
        let (again, mime) = render_screenshot_thumbnail_in(&shots, &cache, "run_001.png").unwrap();
        assert_eq!((again, mime), (marker, "image/jpeg"));

        // A changed source re-renders under a new key; narrow images are never upscaled.
        fs::write(&src, png_bytes(100, 50)).unwrap();
        let (small, _) = render_screenshot_thumbnail_in(&shots, &cache, "run_001.png").unwrap();
        let decoded = image::load_from_memory(&small).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (100, 50));
        assert_eq!(cache_files(&cache).len(), 2);
        assert!(cache_files(&cache).iter().all(|p| p.extension().and_then(|e| e.to_str()) == Some("jpg")), "no temp files left");

        // The `path` query value is URL-decoded and a `v=` cache buster is ignored.
        let query = format!("v=7&path={}", src.to_string_lossy().replace('\\', "%5C").replace(':', "%3A"));
        let (status, mime, body) = thumb_reply_with(Some(&query), |p| render_screenshot_thumbnail_in(&shots, &cache, p));
        assert_eq!((status, mime), (200, "image/jpeg"));
        assert_eq!(body, small);
        let _ = fs::remove_dir_all(base);
    }

    #[test]
    fn thumbnail_refuses_paths_outside_the_screenshots_folder() {
        let (base, shots, cache) = thumb_dirs("confine");
        let outside = base.join("secret.png");
        fs::write(&outside, png_bytes(4, 4)).unwrap();
        let code = |p: &str| render_screenshot_thumbnail_in(&shots, &cache, p).map(|_| 200).unwrap_or_else(|(c, _)| c);

        assert_eq!(code("../secret.png"), 403);
        assert_eq!(code(r"..\secret.png"), 403);
        assert_eq!(code(&format!(r"{}\..\secret.png", shots.display())), 403);
        assert_eq!(code(outside.to_str().unwrap()), 403);
        // Refusals outside the folder never depend on whether the target exists.
        assert_eq!(code(r"..\missing.png"), 403);
        assert_eq!(code(base.join("missing.png").to_str().unwrap()), 403);
        assert_eq!(code(r"C:\Windows\win.ini"), 403);

        assert_eq!(code("missing.png"), 404);
        assert_eq!(code(""), 400);
        assert_eq!(code("a\0b.png"), 400);
        fs::write(shots.join("notes.txt"), b"hi").unwrap();
        assert_eq!(code("notes.txt"), 415);
        fs::write(shots.join("garbage.png"), b"definitely not an image").unwrap();
        assert_eq!(code("garbage.png"), 415);
        assert!(cache_files(&cache).is_empty());
        let _ = fs::remove_dir_all(base);
    }

    #[test]
    fn undecodable_but_recognised_image_is_returned_raw_and_never_cached() {
        let (base, shots, cache) = thumb_dirs("raw");
        let png = png_bytes(64, 64);
        fs::write(shots.join("cut.png"), &png[..60]).unwrap();
        let (bytes, mime) = render_screenshot_thumbnail_in(&shots, &cache, "cut.png").unwrap();
        assert_eq!(mime, "image/png");
        assert_eq!(bytes, &png[..60]);
        assert!(cache_files(&cache).is_empty());
        let _ = fs::remove_dir_all(base);
    }

    #[test]
    fn decodes_query_values_strictly() {
        assert_eq!(decode_query_value("C%3A%5Cshots%5Ca+b%2Bc.png").as_deref(), Some(r"C:\shots\a b+c.png"));
        assert_eq!(decode_query_value("plain.png").as_deref(), Some("plain.png"));
        for bad in ["%zz", "%4", "%", "%00", "%E9", "a%0"] {
            assert!(decode_query_value(bad).is_none(), "{bad:?}");
        }
        let (status, _, body) = thumb_reply_with(Some("v=1"), |_| unreachable!());
        assert_eq!(status, 400);
        assert!(String::from_utf8(body).unwrap().contains("path"));
        let (status, _, _) = thumb_reply_with(Some("path=%E9"), |_| unreachable!());
        assert_eq!(status, 400);
    }

    #[test]
    fn screenshot_thumb_requires_auth_and_the_query_token_unlocks_only_it() {
        let target = "/api/screenshot-thumb?path=x.png";
        let anon = get(target, "127.0.0.1:1422", "");
        assert_eq!(status_of(&gate_request(&anon, TOKEN)), Some("401 Unauthorized"));
        let wrong = get(&format!("{target}&token={}", &TOKEN[1..]), "127.0.0.1:1422", "");
        assert_eq!(status_of(&gate_request(&wrong, TOKEN)), Some("401 Unauthorized"));

        let query = get(&format!("{target}&token={TOKEN}"), "127.0.0.1:1422", "");
        assert_eq!(gate_request(&query, TOKEN).decision, GateDecision::Api);
        let bearer = get(target, "127.0.0.1:1422", &format!("Authorization: Bearer {TOKEN}\r\n"));
        assert_eq!(gate_request(&bearer, TOKEN).decision, GateDecision::Api);
        let header = get(target, "127.0.0.1:1422", &format!("X-Halcyon-Token: {TOKEN}\r\n"));
        assert_eq!(gate_request(&header, TOKEN).decision, GateDecision::Api);

        // The query token still unlocks nothing else.
        let health = get(&format!("/api/health?token={TOKEN}"), "127.0.0.1:1422", "");
        assert_eq!(status_of(&gate_request(&health, TOKEN)), Some("401 Unauthorized"));
        let post_thumb = post(&format!("/api/screenshot-thumb?token={TOKEN}"), "Content-Type: application/json\r\n");
        assert_eq!(status_of(&gate_request(&post_thumb, TOKEN)), Some("401 Unauthorized"));
        // An empty expected token still denies.
        let empty = get("/api/screenshot-thumb?path=x.png&token=", "127.0.0.1:1422", "");
        assert_eq!(status_of(&gate_request(&empty, "")), Some("401 Unauthorized"));
    }

    #[test]
    fn screenshot_thumb_over_http_is_401_without_token_and_403_on_traversal() {
        let (ctx, dir) = test_context("thumb");
        let request = |query: &str| format!("GET /api/screenshot-thumb?{query} HTTP/1.1\r\nHost: 127.0.0.1:1422\r\n\r\n");

        let (raw, resp) = http_roundtrip(ctx.clone(), &request("path=..%5C..%5Csecret.png"));
        assert!(raw.starts_with("HTTP/1.1 401 Unauthorized\r\n"), "{raw}");
        assert_eq!(resp["ok"], json!(false));

        let (raw, resp) = http_roundtrip(ctx.clone(), &request(&format!("path=..%5C..%5Csecret.png&v=2&token={TOKEN}")));
        assert!(raw.starts_with("HTTP/1.1 403 Forbidden\r\n"), "{raw}");
        assert!(raw.contains("Cache-Control: no-store\r\n"), "{raw}");
        assert_eq!(resp["ok"], json!(false));

        let (raw, _) = http_roundtrip(ctx.clone(), &request(&format!("token={TOKEN}")));
        assert!(raw.starts_with("HTTP/1.1 400 Bad Request\r\n"), "{raw}");

        drop(ctx);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn bootstrap_app_state_is_routed_by_the_bridge() {
        let (ctx, dir) = test_context("bootstrap");
        let value = dispatch_command("bootstrap_app_state", json!({}), &ctx).expect("bootstrap routes");
        for key in ["install_status", "ui_state", "environment", "run_history", "active_run", "webhook_config", "runtime_status", "pity_summary"] {
            assert!(value.get(key).is_some(), "missing {key}: {value}");
        }
        drop(ctx);
        let _ = fs::remove_dir_all(dir);
    }
}
