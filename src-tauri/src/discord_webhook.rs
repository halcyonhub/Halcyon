use base64::Engine;
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::runner::GameRunResult;

// Dedicated 512x512 full-bleed circular-ready Halcyon ringed-planet avatar (no square frame)
const HALCYON_AVATAR_PNG: &[u8] = include_bytes!("../icons/discord-avatar.png");
const AVATAR_SYNC_MAX_ENTRIES: usize = 32;
const AVATAR_SYNC_SUCCESS_COOLDOWN: Duration = Duration::from_secs(24 * 3600);
const AVATAR_SYNC_FAILURE_COOLDOWN: Duration = Duration::from_secs(10 * 60);
const AVATAR_SYNC_INFLIGHT_COOLDOWN: Duration = Duration::from_secs(60);

const WEBHOOK_IMAGE_MAX_WIDTH: u32 = 1280;
const WEBHOOK_IMAGE_JPEG_QUALITY: u8 = 84;
const WEBHOOK_IMAGE_RAW_FALLBACK_MAX_BYTES: usize = 2 * 1024 * 1024;
const WEBHOOK_IMAGE_MAX_READ_BYTES: u64 = 32 * 1024 * 1024;
const MAX_WEBHOOK_ATTACHMENTS: usize = 8;
const MAX_WEBHOOK_ATTACHMENTS_BYTES: usize = 7_864_320; // 7.5 MiB (safely under Discord's 10 MiB cap)
const FRESHNESS_SKEW_TOLERANCE: Duration = Duration::from_secs(2);

static AVATAR_PATCH_BODY: OnceLock<String> = OnceLock::new();
static AVATAR_SYNC_COOLDOWNS: OnceLock<Mutex<HashMap<String, Instant>>> = OnceLock::new();

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct WebhookConfig {
    pub enabled: bool,
    pub url: String,
    pub notify_on_run_complete: bool,
    pub notify_on_routine_complete: bool,
    pub notify_on_failure: bool,
    #[serde(default)]
    pub mention_on_failure: String,
    #[serde(default = "default_true")]
    pub include_screenshot: bool,
    /// Stamina repeat cooldown in hours: 0 = once per cap cycle, 6, 12, or 24.
    #[serde(default)]
    pub stamina_cooldown_hours: u32,
    /// Bundle multiple games reaching cap at once into a single Stamina Digest embed.
    #[serde(default = "default_true")]
    pub batch_stamina_alerts: bool,
    /// Send with Discord SUPPRESS_NOTIFICATIONS (flags: 4096 / @silent) so messages arrive without buzzing.
    #[serde(default)]
    pub suppress_notifications: bool,
    /// Slim single-block embeds instead of full multi-field layouts.
    #[serde(default)]
    pub compact_mode: bool,
    /// Pause non-test Discord webhook pings during local quiet hours.
    #[serde(default)]
    pub quiet_hours_enabled: bool,
    #[serde(default = "default_quiet_start")]
    pub quiet_start: String,
    #[serde(default = "default_quiet_end")]
    pub quiet_end: String,
    /// GameIds (e.g. "GenshinImpact") excluded from stamina & endgame webhook alerts.
    #[serde(default)]
    pub muted_games: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct StaminaDigestEntry {
    pub game_id: String,
    pub game: String,
    pub resource_name: String,
    pub current: i32,
    pub max: i32,
    #[cfg_attr(test, ts(type = "number"))]
    pub recovery_sec: i64,
}

#[derive(Debug, Clone)]
pub struct RoutineStepWebhookSummary {
    pub game_id: String,
    pub display_name: String,
    pub status: String,
    pub duration_sec: Option<f64>,
    pub screenshot_path: Option<String>,
    pub error: Option<String>,
}

fn default_true() -> bool {
    true
}

fn default_quiet_start() -> String {
    "23:00".to_string()
}

fn default_quiet_end() -> String {
    "08:00".to_string()
}

impl Default for WebhookConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            url: String::new(),
            notify_on_run_complete: true,
            notify_on_routine_complete: true,
            notify_on_failure: true,
            mention_on_failure: String::new(),
            include_screenshot: true,
            stamina_cooldown_hours: 0,
            batch_stamina_alerts: true,
            suppress_notifications: false,
            compact_mode: false,
            quiet_hours_enabled: false,
            quiet_start: default_quiet_start(),
            quiet_end: default_quiet_end(),
            muted_games: Vec::new(),
        }
    }
}

fn config_path() -> PathBuf {
    crate::api_common::halcyon_data_dir().join("webhook.json")
}

/// Load the webhook config with its URL decrypted. The URL embeds the webhook's bearer
/// token, so it is DPAPI-sealed at rest; a legacy plaintext URL is re-saved sealed and an
/// undecryptable one is blanked (webhooks then stay silent until it is re-entered).
pub fn load_config_sync() -> WebhookConfig {
    let Some(mut cfg) = fs::read_to_string(config_path())
        .ok()
        .and_then(|s| serde_json::from_str::<WebhookConfig>(&s).ok())
    else {
        return WebhookConfig::default();
    };
    match crate::security::unseal_secret(&mut cfg.url) {
        Ok(true) => {
            if let Err(e) = save_config_sync(&cfg) {
                eprintln!("[Discord webhook] Could not migrate saved URL to encrypted storage: {e}");
            }
        }
        Ok(false) => {}
        Err(e) => eprintln!("[Discord webhook] Saved webhook URL: {e}"),
    }
    cfg
}

/// Persist the webhook config with its URL sealed via DPAPI.
fn save_config_sync(cfg: &WebhookConfig) -> Result<(), String> {
    let path = config_path();
    let mut sealed = cfg.clone();
    sealed.url = crate::security::seal_secret(&cfg.url)?;
    let text = serde_json::to_string_pretty(&sealed)
        .map_err(|e| format!("Failed to serialize webhook config: {e}"))?;
    crate::http_client::atomic_write(&path, text.as_bytes())
        .map_err(|e| format!("Failed to write webhook config: {e}"))
}

const DISCORD_WEBHOOK_HOSTS: &[&str] = &[
    "discord.com",
    "discordapp.com",
    "canary.discord.com",
    "ptb.discord.com",
];
const WEBHOOK_URL_SHAPE_ERROR: &str =
    "Webhook URL must look like https://discord.com/api/webhooks/<id>/<token>";

fn is_snowflake(s: &str) -> bool {
    (1..=25).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit())
}

fn is_webhook_token(s: &str) -> bool {
    (1..=128).contains(&s.len())
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// Only Discord's documented execute-webhook query parameters, with typed values.
fn is_allowed_webhook_query(query: &str) -> bool {
    query.split('&').all(|pair| match pair.split_once('=') {
        Some(("thread_id", v)) => is_snowflake(v),
        Some(("wait" | "with_components", v)) => v == "true" || v == "false",
        _ => false,
    })
}

/// Validate and normalize a Discord webhook URL to
/// `https://<discord host>/api/webhooks/<digits>/<token>[?thread_id=…&wait=…]`.
/// Rejects whitespace/control characters, `..`, userinfo, ports, fragments, extra path
/// segments, and any query parameter Discord does not define for executing webhooks.
pub fn validate_discord_webhook_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Enter a Discord webhook URL.".to_string());
    }
    if trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) || trimmed.contains("..") {
        return Err(WEBHOOK_URL_SHAPE_ERROR.to_string());
    }
    let rest = trimmed
        .strip_prefix("https://")
        .ok_or_else(|| WEBHOOK_URL_SHAPE_ERROR.to_string())?;
    let (authority, path_and_query) = rest
        .split_once('/')
        .ok_or_else(|| WEBHOOK_URL_SHAPE_ERROR.to_string())?;
    let host = authority.to_ascii_lowercase();
    if !DISCORD_WEBHOOK_HOSTS.contains(&host.as_str()) {
        return Err("Webhook URL must start with https://discord.com/api/webhooks/".to_string());
    }
    let (path, query) = match path_and_query.split_once('?') {
        Some((p, q)) => (p, q),
        None => (path_and_query, ""),
    };
    let path = path.strip_suffix('/').unwrap_or(path);
    let mut segments = path.split('/');
    let (Some("api"), Some("webhooks"), Some(id), Some(token), None) = (
        segments.next(),
        segments.next(),
        segments.next(),
        segments.next(),
        segments.next(),
    ) else {
        return Err(WEBHOOK_URL_SHAPE_ERROR.to_string());
    };
    if !is_snowflake(id) || !is_webhook_token(token) {
        return Err(WEBHOOK_URL_SHAPE_ERROR.to_string());
    }
    if !query.is_empty() && !is_allowed_webhook_query(query) {
        return Err(
            "Webhook URL may only add thread_id, wait or with_components query parameters."
                .to_string(),
        );
    }
    let mut normalized = format!("https://{host}/api/webhooks/{id}/{token}");
    if !query.is_empty() {
        normalized.push('?');
        normalized.push_str(query);
    }
    Ok(normalized)
}

/* ===========================
   TIME, QUIET HOURS & VISUAL HELPERS
=========================== */

fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Pure-std ISO-8601 UTC timestamp (`2026-11-29T11:20:00Z`) for Discord embed timestamps.
fn utc_iso_now() -> String {
    let secs = unix_now().max(0);
    let days = secs / 86_400;
    let rem = secs % 86_400;
    let h = rem / 3_600;
    let m = (rem % 3_600) / 60;
    let s = rem % 60;

    // Howard Hinnant civil-from-days algorithm
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let mut y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let mo = if mp < 10 { mp + 3 } else { mp - 9 };
    if mo <= 2 {
        y += 1;
    }
    format!("{y:04}-{mo:02}-{d:02}T{h:02}:{m:02}:{s:02}Z")
}

#[cfg(windows)]
fn local_minutes_since_midnight() -> Option<u32> {
    #[repr(C)]
    struct SystemTimeWin {
        year: u16,
        month: u16,
        day_of_week: u16,
        day: u16,
        hour: u16,
        minute: u16,
        second: u16,
        milliseconds: u16,
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetLocalTime(lp_system_time: *mut SystemTimeWin);
    }
    let mut st = SystemTimeWin {
        year: 0,
        month: 0,
        day_of_week: 0,
        day: 0,
        hour: 0,
        minute: 0,
        second: 0,
        milliseconds: 0,
    };
    unsafe {
        GetLocalTime(&mut st);
    }
    Some((st.hour as u32) * 60 + (st.minute as u32))
}

#[cfg(not(windows))]
fn local_minutes_since_midnight() -> Option<u32> {
    None
}

/// Parse a strict `H:MM`/`HH:MM` clock time into minutes since midnight.
pub fn parse_hhmm(s: &str) -> Option<u32> {
    fn component(part: &str) -> Option<u32> {
        if part.is_empty() || part.len() > 2 || !part.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        part.parse().ok()
    }
    let mut parts = s.trim().split(':');
    let h = component(parts.next()?)?;
    let m = component(parts.next()?)?;
    if parts.next().is_some() {
        return None;
    }
    (h < 24 && m < 60).then_some(h * 60 + m)
}

fn is_in_quiet_hours(cfg: &WebhookConfig) -> bool {
    if !cfg.quiet_hours_enabled {
        return false;
    }
    let (Some(start), Some(end), Some(now)) = (
        parse_hhmm(&cfg.quiet_start),
        parse_hhmm(&cfg.quiet_end),
        local_minutes_since_midnight(),
    ) else {
        return false;
    };
    quiet_window_contains(start, end, now)
}

/// Whether minute-of-day `now` falls in the quiet window `[start, end)`, which wraps past
/// midnight when `start > end`. An empty window (`start == end`) never matches.
pub fn quiet_window_contains(start: u32, end: u32, now: u32) -> bool {
    if start == end {
        return false;
    }
    if start < end {
        now >= start && now < end
    } else {
        now >= start || now < end
    }
}

pub fn canonical_game_key(raw: &str) -> &'static str {
    crate::game_meta::canonical_key(raw)
}

fn short_game_name(raw: &str) -> String {
    crate::game_meta::short_name(raw)
}

pub fn is_game_muted(cfg: &WebhookConfig, game: &str) -> bool {
    if cfg.muted_games.is_empty() {
        return false;
    }
    let key = canonical_game_key(game);
    let raw_lower = game.trim().to_lowercase();
    cfg.muted_games.iter().any(|m| {
        let mk = canonical_game_key(m);
        (!key.is_empty() && mk == key) || m.trim().to_lowercase() == raw_lower
    })
}

fn game_color(name_or_id: &str) -> u32 {
    crate::game_meta::embed_color(name_or_id)
}

/// Unified single-pill monospace meter (`▰▰▰▰▰▰▰▰▰▱  192/200`) — clean, aligned, no choppy box spam.
fn unified_meter(current: i32, max: i32, width: usize) -> String {
    let ratio = if max > 0 {
        (current as f64 / max as f64).clamp(0.0, 1.0)
    } else {
        1.0
    };
    let filled = (ratio * width as f64).round() as usize;
    let empty = width.saturating_sub(filled);
    format!("`{}{}  {current}/{max}`", "▰".repeat(filled), "▱".repeat(empty))
}

fn cooldown_footer(hours: u32) -> String {
    match hours {
        0 => "Reminds once per cap".to_string(),
        6 => "Reminds every 6h".to_string(),
        12 => "Reminds every 12h".to_string(),
        24 => "Reminds once a day".to_string(),
        n => format!("Reminds every {n}h"),
    }
}

fn format_duration(secs: f64) -> String {
    let total = secs.round().max(0.0) as u64;
    let m = total / 60;
    let s = total % 60;
    if m > 0 {
        format!("{m}m {s:02}s")
    } else {
        format!("{s}s")
    }
}

fn apply_common_payload(payload: &mut Value, cfg: &WebhookConfig) {
    payload["username"] = json!("Halcyon");
    if cfg.suppress_notifications {
        // Discord SUPPRESS_NOTIFICATIONS (@silent)
        payload["flags"] = json!(4096);
    }
}

/* ===========================
   AVATAR SYNC & HTTP DELIVERY
=========================== */

fn halcyon_avatar_patch_body() -> &'static str {
    AVATAR_PATCH_BODY.get_or_init(|| {
        let b64 = base64::engine::general_purpose::STANDARD.encode(HALCYON_AVATAR_PNG);
        json!({
            "name": "Halcyon",
            "avatar": format!("data:image/png;base64,{b64}"),
        })
        .to_string()
    })
}

fn record_avatar_cooldown(cache: &mut HashMap<String, Instant>, url: String, next_allowed: Instant) {
    let now = Instant::now();
    if cache.len() >= AVATAR_SYNC_MAX_ENTRIES && !cache.contains_key(&url) {
        cache.retain(|_, &mut exp| exp > now);
        if cache.len() >= AVATAR_SYNC_MAX_ENTRIES {
            if let Some(oldest_key) = cache
                .iter()
                .min_by_key(|(_, exp)| *exp)
                .map(|(k, _)| k.clone())
            {
                cache.remove(&oldest_key);
            }
        }
    }
    cache.insert(url, next_allowed);
}

/// Non-blocking best-effort PATCH to set the Discord webhook's circular avatar to Halcyon's
/// full-bleed ringed-planet icon. Tracks both success and failure cooldowns so failing PATCHes
/// never stall alert delivery.
fn sync_webhook_avatar_async(url: &str, force: bool) {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return;
    }
    let cache = AVATAR_SYNC_COOLDOWNS.get_or_init(|| Mutex::new(HashMap::new()));
    let now = Instant::now();
    if let Ok(mut guard) = cache.lock() {
        if !force {
            if let Some(&next_allowed) = guard.get(trimmed) {
                if now < next_allowed {
                    return;
                }
            }
        }
        // Reserve an in-flight cooldown immediately so concurrent alerts do not double-PATCH
        record_avatar_cooldown(
            &mut guard,
            trimmed.to_string(),
            now + AVATAR_SYNC_INFLIGHT_COOLDOWN,
        );
    }

    let target = trimmed.to_string();
    thread::spawn(move || {
        let ok = crate::http_client::patch_json(&target, &[], halcyon_avatar_patch_body(), 12)
            .map(|resp| resp.is_success())
            .unwrap_or(false);
        let cooldown = if ok {
            AVATAR_SYNC_SUCCESS_COOLDOWN
        } else {
            AVATAR_SYNC_FAILURE_COOLDOWN
        };
        if let Ok(mut guard) = cache.lock() {
            record_avatar_cooldown(&mut guard, target, Instant::now() + cooldown);
        }
    });
}

fn sanitize_attachment_stem(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' || ch == '-' {
            out.push(ch);
        } else if !out.ends_with('_') {
            out.push('_');
        }
    }
    let trimmed = out.trim_matches('_');
    if trimmed.is_empty() {
        "capture".to_string()
    } else if trimmed.len() > 64 {
        trimmed[..64].trim_matches('_').to_string()
    } else {
        trimmed.to_string()
    }
}

/// Decode a PNG/JPG/WebP screenshot, downscale to <=1280px wide with `FilterType::Triangle`
/// preserving aspect ratio, and encode as JPEG (quality 84) so multi-step webhook uploads stay
/// well under Discord's 10 MiB limit. Falls back to raw bytes only if decode fails and size < 2 MiB.
fn prepare_webhook_image(
    path: &Path,
    stem_override: Option<&str>,
) -> Option<(String, &'static str, Vec<u8>)> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() == 0 || meta.len() > WEBHOOK_IMAGE_MAX_READ_BYTES {
        return None;
    }
    let raw = fs::read(path).ok()?;
    if raw.is_empty() {
        return None;
    }

    let raw_stem = stem_override
        .filter(|s| !s.trim().is_empty())
        .or_else(|| path.file_stem().and_then(|s| s.to_str()))
        .unwrap_or("capture");
    let stem = sanitize_attachment_stem(raw_stem);

    if let Ok(decoded) = image::load_from_memory(&raw) {
        let resized = if decoded.width() > WEBHOOK_IMAGE_MAX_WIDTH {
            decoded.resize(
                WEBHOOK_IMAGE_MAX_WIDTH,
                decoded.height(),
                FilterType::Triangle,
            )
        } else {
            decoded
        };
        let rgb = resized.to_rgb8();
        let mut jpeg_bytes = Vec::new();
        let mut encoder = JpegEncoder::new_with_quality(&mut jpeg_bytes, WEBHOOK_IMAGE_JPEG_QUALITY);
        if encoder.encode_image(&rgb).is_ok() && !jpeg_bytes.is_empty() {
            return Some((format!("{stem}.jpg"), "image/jpeg", jpeg_bytes));
        }
    }

    if raw.len() < WEBHOOK_IMAGE_RAW_FALLBACK_MAX_BYTES {
        let ext_lower = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase())
            .unwrap_or_default();
        let (ext, mime) = match ext_lower.as_str() {
            "jpg" | "jpeg" => ("jpg", "image/jpeg"),
            "webp" => ("webp", "image/webp"),
            _ => ("png", "image/png"),
        };
        return Some((format!("{stem}.{ext}"), mime, raw));
    }

    None
}

fn post_webhook_payload_inner(
    url: &str,
    payload: &Value,
    attachments: &[(String, &'static str, Vec<u8>)],
    sync_avatar: bool,
) -> Result<(), String> {
    if sync_avatar {
        sync_webhook_avatar_async(url, false);
    }
    let payload_str = payload.to_string();

    let resp = if attachments.is_empty() {
        crate::http_client::post_json(url, &[], &payload_str, 15)
            .map_err(|e| format!("Failed to reach Discord webhook: {e}"))?
    } else {
        let field_names: Vec<String> = (0..attachments.len())
            .map(|idx| format!("files[{idx}]"))
            .collect();
        let files: Vec<crate::http_client::MultipartFile<'_>> = attachments
            .iter()
            .zip(field_names.iter())
            .map(|((filename, mime, bytes), field_name)| crate::http_client::MultipartFile {
                field_name: field_name.as_str(),
                filename: filename.as_str(),
                mime,
                bytes: bytes.as_slice(),
            })
            .collect();
        crate::http_client::post_multipart_files(
            url,
            &[],
            &[("payload_json", &payload_str)],
            &files,
            30,
        )
        .map_err(|e| format!("Failed to reach Discord webhook: {e}"))?
    };

    if !resp.is_success() {
        let body = resp.text_lossy();
        let body_trimmed = body.trim();
        return Err(if !body_trimmed.is_empty() {
            format!("Discord webhook rejected payload: {body_trimmed}")
        } else {
            format!("Discord webhook returned HTTP {}.", resp.status)
        });
    }
    Ok(())
}

fn post_webhook_payload_multi(
    url: &str,
    payload: &Value,
    attachments: &[(String, &'static str, Vec<u8>)],
) -> Result<(), String> {
    post_webhook_payload_inner(url, payload, attachments, true)
}

fn post_webhook_payload(
    url: &str,
    payload: &Value,
    attachment_path: Option<&Path>,
) -> Result<(), String> {
    let attachments: Vec<(String, &'static str, Vec<u8>)> = attachment_path
        .and_then(|p| prepare_webhook_image(p, None))
        .into_iter()
        .collect();
    post_webhook_payload_multi(url, payload, &attachments)
}

fn is_file_fresh_since(path: &Path, started_at: Option<SystemTime>) -> bool {
    let Some(ts) = started_at else {
        return true;
    };
    let Ok(meta) = fs::metadata(path) else {
        return false;
    };
    let Ok(modified) = meta.modified() else {
        return false;
    };
    let threshold = ts.checked_sub(FRESHNESS_SKEW_TOLERANCE).unwrap_or(UNIX_EPOCH);
    modified >= threshold
}

fn load_fresh_run_results(
    latest_json_path: &Path,
    started_at: Option<SystemTime>,
) -> Vec<GameRunResult> {
    if !is_file_fresh_since(latest_json_path, started_at) {
        return Vec::new();
    }
    let Ok(raw) = fs::read_to_string(latest_json_path) else {
        return Vec::new();
    };
    let trimmed = raw.trim_start_matches('\u{feff}');
    let Ok(v) = serde_json::from_str::<Value>(trimmed) else {
        return Vec::new();
    };
    let Some(arr) = v.get("results").and_then(|r| r.as_array()) else {
        return Vec::new();
    };
    arr.iter()
        .filter_map(|item| serde_json::from_value::<GameRunResult>(item.clone()).ok())
        .collect()
}

fn latest_screenshot_for_game(game: &str, started_at: Option<SystemTime>) -> Option<PathBuf> {
    let p = crate::setup_manager::screenshots_dir().join(format!("latest_{game}.png"));
    if p.is_file() && is_file_fresh_since(&p, started_at) {
        Some(p)
    } else {
        None
    }
}

/* ===========================
   COZY DARK DISCORD EMBED BUILDERS
   - Quiet sentence-case author labels (no triple "Halcyon" repetition)
   - Unified monospace pills (no choppy backtick spam)
   - Native Discord `-#` muted subtext & `<t:UNIX:R>` live timers
   - Mobile-friendly scannable hierarchy in both Rich & Compact modes
=========================== */

fn build_stamina_single_payload(
    cfg: &WebhookConfig,
    game: &str,
    resource_name: &str,
    current: i32,
    max: i32,
    recovery_sec: i64,
) -> Value {
    let pct = if max > 0 {
        ((current as f64 / max as f64) * 100.0).round() as i32
    } else {
        100
    };
    let is_capped = recovery_sec <= 0 || current >= max;
    let meter = unified_meter(current, max, 10);
    let full_unix = unix_now() + recovery_sec.max(0);

    let title = if is_capped {
        format!("{resource_name} is capped")
    } else {
        format!("{resource_name} nearly full")
    };
    let status_text = if is_capped {
        "**Overflowing now**".to_string()
    } else {
        format!("Full <t:{full_unix}:R>")
    };

    let embed = if cfg.compact_mode {
        json!({
            "author": { "name": "Stamina watch" },
            "description": format!(
                "**{game}** · {resource_name}\n{meter} · {status_text}"
            ),
            "color": game_color(game),
            "footer": { "text": cooldown_footer(cfg.stamina_cooldown_hours) },
            "timestamp": utc_iso_now(),
        })
    } else {
        json!({
            "author": { "name": "Stamina watch" },
            "title": title,
            "description": format!(
                "{meter}  ({pct}%)\n-# {game} · {status_text}"
            ),
            "color": game_color(game),
            "fields": [
                {
                    "name": if is_capped { "Status" } else { "Full at" },
                    "value": if is_capped { "Capped — spend to avoid overflow".to_string() } else { format!("<t:{full_unix}:t> (<t:{full_unix}:R>)") },
                    "inline": true
                },
                {
                    "name": "Cadence",
                    "value": cooldown_footer(cfg.stamina_cooldown_hours),
                    "inline": true
                }
            ],
            "footer": { "text": if cfg.suppress_notifications { "Silent delivery" } else { "Stamina alerts" } },
            "timestamp": utc_iso_now(),
        })
    };

    let mut payload = json!({ "embeds": [embed] });
    apply_common_payload(&mut payload, cfg);
    payload
}

fn build_stamina_digest_payload(cfg: &WebhookConfig, entries: &[StaminaDigestEntry]) -> Value {
    let capped_count = entries
        .iter()
        .filter(|e| e.current >= e.max || e.recovery_sec <= 0)
        .count();
    let near_count = entries.len().saturating_sub(capped_count);
    let now = unix_now();

    let title = match (capped_count, near_count) {
        (c, 0) => format!("{c} {} capped", if c == 1 { "game" } else { "games" }),
        (0, n) => format!("{n} {} nearly full", if n == 1 { "game" } else { "games" }),
        (c, n) => format!("{c} capped · {n} nearly full"),
    };

    let lines: Vec<String> = entries
        .iter()
        .take(8)
        .map(|e| {
            let is_capped = e.current >= e.max || e.recovery_sec <= 0;
            let eta = if is_capped {
                "**Capped**".to_string()
            } else {
                format!("Full <t:{}:R>", now + e.recovery_sec)
            };
            if cfg.compact_mode {
                let meter = unified_meter(e.current, e.max, 6);
                format!("{meter}  **{}** · {eta}", short_game_name(&e.game))
            } else {
                let meter = unified_meter(e.current, e.max, 8);
                format!(
                    "**{}** · {}\n{meter} · {eta}",
                    e.game, e.resource_name
                )
            }
        })
        .collect();

    let embed = json!({
        "author": { "name": "Stamina digest" },
        "title": title,
        "description": lines.join(if cfg.compact_mode { "\n" } else { "\n\n" }),
        "color": 0xD6B46A,
        "footer": {
            "text": format!("Bundled digest · {}", cooldown_footer(cfg.stamina_cooldown_hours))
        },
        "timestamp": utc_iso_now(),
    });

    let mut payload = json!({ "embeds": [embed] });
    apply_common_payload(&mut payload, cfg);
    payload
}

fn build_endgame_payload(
    cfg: &WebhookConfig,
    game: &str,
    mode_name: &str,
    progress_label: &str,
    hours_left: i64,
) -> Value {
    let reset_unix = unix_now() + (hours_left.max(1) * 3600);

    let embed = if cfg.compact_mode {
        json!({
            "author": { "name": "Reset radar" },
            "description": format!(
                "**{mode_name}** ({}) resets <t:{reset_unix}:R>\n-# Progress: **{progress_label}** · Rewards unclaimed",
                short_game_name(game)
            ),
            "color": game_color(game),
            "footer": { "text": "Endgame reminder" },
            "timestamp": utc_iso_now(),
        })
    } else {
        json!({
            "author": { "name": "Reset radar" },
            "title": format!("{mode_name} resets soon"),
            "description": format!(
                "**{game}** · Resets <t:{reset_unix}:R>\n-# Unclaimed cycle rewards are still available"
            ),
            "color": game_color(game),
            "fields": [
                { "name": "Current progress", "value": format!("**{progress_label}**"), "inline": true },
                { "name": "Deadline", "value": format!("<t:{reset_unix}:f>"), "inline": true }
            ],
            "footer": { "text": "Endgame reminder" },
            "timestamp": utc_iso_now(),
        })
    };

    let mut payload = json!({ "embeds": [embed] });
    apply_common_payload(&mut payload, cfg);
    payload
}

fn build_failure_payload(
    cfg: &WebhookConfig,
    target: &str,
    detail: &str,
    code_or_stage: &str,
    duration_text: Option<&str>,
) -> Value {
    let timing = duration_text
        .map(|d| format!(" after **{d}**"))
        .unwrap_or_default();

    let embed = if cfg.compact_mode {
        json!({
            "author": { "name": "Needs attention" },
            "description": format!(
                "**{target}** stopped early{timing} (`{code_or_stage}`)\n> {detail}"
            ),
            "color": 0xEBA5AD,
            "footer": { "text": "Open History → Run log in Halcyon" },
            "timestamp": utc_iso_now(),
        })
    } else {
        json!({
            "author": { "name": "Needs attention" },
            "title": format!("{target} stopped early"),
            "description": format!(
                "Exited with `{code_or_stage}`{timing}.\n```\n{detail}\n```"
            ),
            "color": 0xEBA5AD,
            "fields": [
                { "name": "Bot / step", "value": target, "inline": true },
                { "name": "Diagnostics", "value": "History → Run log", "inline": true }
            ],
            "footer": { "text": "Halcyon run guard" },
            "timestamp": utc_iso_now(),
        })
    };

    let mut payload = json!({ "embeds": [embed] });
    apply_common_payload(&mut payload, cfg);
    if !cfg.mention_on_failure.trim().is_empty() {
        payload["content"] = json!(cfg.mention_on_failure.trim());
    }
    payload
}

/* ===========================
   ASYNC RUN & ROUTINE NOTIFIERS
=========================== */

struct CaptureCandidate {
    step_num: usize,
    game_key: String,
    display_name: String,
    duration_sec: Option<f64>,
    failed: bool,
    path: PathBuf,
}

struct PreparedCapture {
    step_num: usize,
    game_key: String,
    display_name: String,
    duration_sec: Option<f64>,
    attachment: (String, &'static str, Vec<u8>),
}

fn prepare_captures(
    candidates: &[CaptureCandidate],
    compact_mode: bool,
) -> Vec<PreparedCapture> {
    if candidates.is_empty() {
        return Vec::new();
    }
    let selected: Vec<&CaptureCandidate> = if compact_mode {
        candidates
            .iter()
            .rev()
            .find(|c| c.failed)
            .or_else(|| candidates.last())
            .into_iter()
            .collect()
    } else {
        candidates.iter().collect()
    };

    let mut prepared = Vec::new();
    let mut total_bytes = 0usize;
    for cand in selected {
        if prepared.len() >= MAX_WEBHOOK_ATTACHMENTS {
            break;
        }
        let stem_key = if cand.game_key.trim().is_empty() {
            cand.display_name.as_str()
        } else {
            cand.game_key.as_str()
        };
        let stem = format!(
            "step_{:02}_{}",
            cand.step_num,
            sanitize_attachment_stem(stem_key)
        );
        let Some((fname, mime, bytes)) = prepare_webhook_image(&cand.path, Some(&stem)) else {
            continue;
        };
        if total_bytes + bytes.len() > MAX_WEBHOOK_ATTACHMENTS_BYTES {
            continue;
        }
        total_bytes += bytes.len();
        prepared.push(PreparedCapture {
            step_num: cand.step_num,
            game_key: cand.game_key.clone(),
            display_name: cand.display_name.clone(),
            duration_sec: cand.duration_sec,
            attachment: (fname, mime, bytes),
        });
    }
    prepared
}

fn build_capture_subtext(count: usize) -> Option<String> {
    match count {
        0 => None,
        1 => Some("-# Completion capture attached below".to_string()),
        n => Some(format!("-# {n} completion captures attached below")),
    }
}

fn build_capture_embed(cap: &PreparedCapture) -> Value {
    let author_name = match cap.duration_sec {
        Some(d) => format!(
            "{:02} · {} · {}",
            cap.step_num,
            cap.display_name,
            format_duration(d)
        ),
        None => format!("{:02} · {}", cap.step_num, cap.display_name),
    };
    let color_key = if cap.game_key.trim().is_empty() {
        cap.display_name.as_str()
    } else {
        cap.game_key.as_str()
    };
    json!({
        "author": { "name": author_name },
        "color": game_color(color_key),
        "image": { "url": format!("attachment://{}", cap.attachment.0) },
    })
}

fn step_status_mark(status: &str) -> &'static str {
    match status {
        "success" => "✓",
        "failed" => "✕",
        "skipped" | "cancelled" | "canceled" => "–",
        _ => "•",
    }
}

fn resolve_step_display_name(game_id: &str, display_name: &str) -> String {
    let trimmed = display_name.trim();
    if !trimmed.is_empty() {
        return trimmed.to_string();
    }
    if let Some(meta) = crate::game_meta::resolve_loose(game_id) {
        return meta.display_name.to_string();
    }
    game_id.trim().to_string()
}

fn build_daily_run_payload(
    cfg: &WebhookConfig,
    game: &str,
    succeeded: bool,
    message: &str,
    results: &[GameRunResult],
    fallback_screenshot: Option<PathBuf>,
) -> (Value, Vec<(String, &'static str, Vec<u8>)>) {
    let mut fields: Vec<Value> = Vec::new();
    let mut compact_parts: Vec<String> = Vec::new();
    let mut candidates: Vec<CaptureCandidate> = Vec::new();
    let mut total_dur = 0.0_f64;
    let mut ok_count = 0usize;
    let total_count = results.len();

    for (idx, res) in results.iter().enumerate() {
        let is_ok = res.status == "success";
        if is_ok {
            ok_count += 1;
        }
        if let Some(d) = res.duration_sec {
            total_dur += d;
        }
        let label = res
            .display_name
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| resolve_step_display_name(&res.game, ""));
        let mark = if is_ok { "✓" } else { "✕" };
        let dur = res
            .duration_sec
            .map(format_duration)
            .unwrap_or_else(|| "—".to_string());
        let detail = if let Some(err) = res.error.as_deref().filter(|e| !e.is_empty()) {
            format!("{mark} `{dur}`\n-# {err}")
        } else {
            format!("{mark} `{dur}`")
        };
        compact_parts.push(format!("{mark} {} `{dur}`", short_game_name(&label)));
        fields.push(json!({
            "name": label,
            "value": detail,
            "inline": true
        }));
        if cfg.include_screenshot {
            if let Some(ref sp) = res.screenshot_path {
                let p = PathBuf::from(sp);
                if p.is_file() {
                    candidates.push(CaptureCandidate {
                        step_num: idx + 1,
                        game_key: res.game.clone(),
                        display_name: label,
                        duration_sec: res.duration_sec,
                        failed: !is_ok,
                        path: p,
                    });
                }
            }
        }
    }

    if cfg.include_screenshot && candidates.is_empty() && game != "All" {
        if let Some(p) = fallback_screenshot.filter(|p| p.is_file()) {
            candidates.push(CaptureCandidate {
                step_num: 1,
                game_key: game.to_string(),
                display_name: resolve_step_display_name(game, ""),
                duration_sec: None,
                failed: !succeeded,
                path: p,
            });
        }
    }

    let prepared = if cfg.include_screenshot {
        prepare_captures(&candidates, cfg.compact_mode)
    } else {
        Vec::new()
    };

    let failed_count = total_count.saturating_sub(ok_count);
    let clean_success = succeeded && failed_count == 0;
    let color: u32 = if !clean_success {
        0xEBA5AD
    } else if game == "All" {
        0x82BE90
    } else {
        game_color(game)
    };

    let title = if total_count > 1 {
        if clean_success {
            format!("All {total_count} games cleared")
        } else if failed_count > 0 {
            format!("{ok_count} of {total_count} cleared · {failed_count} failed")
        } else if game == "All" {
            "Daily run finished with warnings".to_string()
        } else {
            format!("{game} finished with warnings")
        }
    } else if clean_success {
        format!("{game} cleared")
    } else if game == "All" {
        "Daily run finished with warnings".to_string()
    } else {
        format!("{game} finished with warnings")
    };

    let dur_summary = if total_count > 0 {
        format!("Finished in **{}**", format_duration(total_dur))
    } else {
        message.to_string()
    };

    let author_label = if clean_success {
        "Daily run"
    } else {
        "Needs attention"
    };

    let mut embed = if cfg.compact_mode {
        let desc = if compact_parts.is_empty() {
            dur_summary
        } else {
            let plain_dur = if total_count > 0 {
                format!("Finished in {}", format_duration(total_dur))
            } else {
                message.to_string()
            };
            format!("{}\n-# {plain_dur}", compact_parts.join("  ·  "))
        };
        json!({
            "author": { "name": author_label },
            "title": title,
            "description": desc,
            "color": color,
            "footer": { "text": "Automated run" },
            "timestamp": utc_iso_now(),
        })
    } else {
        let desc = match build_capture_subtext(prepared.len()) {
            Some(subtext) => format!("{dur_summary}\n{subtext}"),
            None => dur_summary,
        };
        json!({
            "author": { "name": author_label },
            "title": title,
            "description": desc,
            "color": color,
            "fields": fields,
            "footer": { "text": "Automated run" },
            "timestamp": utc_iso_now(),
        })
    };

    let mut embeds = Vec::with_capacity(1 + prepared.len());
    if prepared.len() == 1 {
        embed["image"] = json!({ "url": format!("attachment://{}", prepared[0].attachment.0) });
        embeds.push(embed);
    } else {
        embeds.push(embed);
        for cap in &prepared {
            embeds.push(build_capture_embed(cap));
        }
    }

    let mut payload = json!({ "embeds": embeds });
    apply_common_payload(&mut payload, cfg);
    if !clean_success && !cfg.mention_on_failure.trim().is_empty() {
        payload["content"] = json!(cfg.mention_on_failure.trim());
    }

    let attachments = prepared.into_iter().map(|c| c.attachment).collect();
    (payload, attachments)
}

/// Fire-and-forget Discord webhook summary after a standalone daily run ends, ignoring any stale
/// `logs/latest.json` written before `started_at`.
pub fn notify_run_finished_with_start_async(
    game: String,
    exit_code: Option<i32>,
    message: String,
    started_at: Option<SystemTime>,
) {
    thread::spawn(move || {
        let cfg = load_config_sync();
        if !cfg.enabled || cfg.url.trim().is_empty() || is_in_quiet_hours(&cfg) {
            return;
        }
        let succeeded = exit_code == Some(0);
        if succeeded && !cfg.notify_on_run_complete {
            return;
        }
        if !succeeded && !cfg.notify_on_failure {
            return;
        }

        let latest_json = crate::setup_manager::logs_dir().join("latest.json");
        let results = load_fresh_run_results(&latest_json, started_at);
        let fallback_screenshot = if cfg.include_screenshot && game != "All" {
            latest_screenshot_for_game(&game, started_at)
        } else {
            None
        };

        let (payload, attachments) = build_daily_run_payload(
            &cfg,
            &game,
            succeeded,
            &message,
            &results,
            fallback_screenshot,
        );
        let _ = post_webhook_payload_multi(&cfg.url, &payload, &attachments);
    });
}

/// Fire-and-forget Discord webhook summary after a standalone daily run ends.
pub fn notify_run_finished_async(game: String, exit_code: Option<i32>, message: String) {
    notify_run_finished_with_start_async(game, exit_code, message, None);
}

fn build_routine_payload(
    cfg: &WebhookConfig,
    routine_name: &str,
    had_failure: bool,
    was_cancelled: bool,
    message_override: Option<&str>,
    steps: &[RoutineStepWebhookSummary],
    total_duration_sec: Option<f64>,
) -> (Value, Vec<(String, &'static str, Vec<u8>)>) {
    let effective_failure = had_failure || steps.iter().any(|s| s.status == "failed");
    let effective_cancelled = was_cancelled
        || steps
            .iter()
            .any(|s| matches!(s.status.as_str(), "cancelled" | "canceled"));

    let color: u32 = if effective_cancelled {
        0xD6B46A
    } else if effective_failure {
        0xEBA5AD
    } else {
        0x82BE90
    };

    let step_count = steps.len();
    let ok_count = steps.iter().filter(|s| s.status == "success").count();
    let failed_count = steps.iter().filter(|s| s.status == "failed").count();

    let effective_duration = total_duration_sec.or_else(|| {
        let mut any = false;
        let mut sum = 0.0_f64;
        for s in steps {
            if let Some(d) = s.duration_sec {
                any = true;
                sum += d.max(0.0);
            }
        }
        any.then_some(sum)
    });

    let (rich_summary, compact_summary) = if let Some(msg) = message_override {
        (msg.to_string(), msg.to_string())
    } else {
        let dur_text = effective_duration.map(format_duration);
        if effective_cancelled {
            match dur_text {
                Some(d) => (
                    format!("Stopped early after **{d}** ({ok_count} of {step_count} completed)."),
                    format!("Stopped early after {d} ({ok_count} of {step_count} completed)"),
                ),
                None => (
                    format!("Stopped early ({ok_count} of {step_count} completed)."),
                    format!("Stopped early ({ok_count} of {step_count} completed)"),
                ),
            }
        } else if effective_failure {
            let fail_n = failed_count.max(1);
            match dur_text {
                Some(d) => (
                    format!("{ok_count} of {step_count} steps succeeded · {fail_n} failed in **{d}**."),
                    format!("{ok_count} of {step_count} steps succeeded · {fail_n} failed in {d}"),
                ),
                None => (
                    format!("{ok_count} of {step_count} steps succeeded · {fail_n} failed."),
                    format!("{ok_count} of {step_count} steps succeeded · {fail_n} failed"),
                ),
            }
        } else {
            let prefix = if step_count == 1 {
                "1 step finished".to_string()
            } else {
                format!("All {step_count} steps finished")
            };
            match dur_text {
                Some(d) => (
                    format!("{prefix} in **{d}**."),
                    format!("{prefix} in {d}"),
                ),
                None => (format!("{prefix}."), prefix),
            }
        }
    };

    let timeline_lines: Vec<String> = steps
        .iter()
        .take(10)
        .enumerate()
        .map(|(idx, step)| {
            let mark = step_status_mark(&step.status);
            let name = resolve_step_display_name(&step.game_id, &step.display_name);
            let dur_part = step
                .duration_sec
                .map(|d| format!(" — {}", format_duration(d)))
                .unwrap_or_default();
            let base = format!("`{:02}` {mark} **{name}**{dur_part}", idx + 1);
            if let Some(err) = step.error.as_deref().map(str::trim).filter(|e| !e.is_empty()) {
                let clipped = if err.chars().count() > 100 {
                    let s: String = err.chars().take(97).collect();
                    format!("{s}...")
                } else {
                    err.to_string()
                };
                format!("{base}\n-# {clipped}")
            } else {
                base
            }
        })
        .collect();

    let flow_inline = steps
        .iter()
        .take(8)
        .map(|step| {
            let mark = step_status_mark(&step.status);
            let name = resolve_step_display_name(&step.game_id, &step.display_name);
            format!("{mark} {}", short_game_name(&name))
        })
        .collect::<Vec<_>>()
        .join("  →  ");

    let candidates: Vec<CaptureCandidate> = if cfg.include_screenshot {
        steps
            .iter()
            .enumerate()
            .filter_map(|(idx, step)| {
                let sp = step.screenshot_path.as_deref()?.trim();
                if sp.is_empty() {
                    return None;
                }
                let path = PathBuf::from(sp);
                if !path.is_file() {
                    return None;
                }
                Some(CaptureCandidate {
                    step_num: idx + 1,
                    game_key: step.game_id.clone(),
                    display_name: resolve_step_display_name(&step.game_id, &step.display_name),
                    duration_sec: step.duration_sec,
                    failed: step.status == "failed",
                    path,
                })
            })
            .collect()
    } else {
        Vec::new()
    };

    let prepared = if cfg.include_screenshot {
        prepare_captures(&candidates, cfg.compact_mode)
    } else {
        Vec::new()
    };

    let step_word = if step_count == 1 { "step" } else { "steps" };

    let mut embed = if cfg.compact_mode {
        let desc = if flow_inline.is_empty() {
            compact_summary
        } else {
            format!("{flow_inline}\n-# {compact_summary}")
        };
        json!({
            "author": { "name": "Visual routine" },
            "title": routine_name,
            "description": desc,
            "color": color,
            "footer": { "text": format!("{step_count} {step_word}") },
            "timestamp": utc_iso_now(),
        })
    } else {
        let mut desc = if timeline_lines.is_empty() {
            rich_summary
        } else {
            format!("{rich_summary}\n\n{}", timeline_lines.join("\n"))
        };
        if let Some(subtext) = build_capture_subtext(prepared.len()) {
            desc.push_str("\n\n");
            desc.push_str(&subtext);
        }
        json!({
            "author": { "name": "Visual routine" },
            "title": routine_name,
            "description": desc,
            "color": color,
            "footer": { "text": format!("{step_count} {step_word} in pipeline") },
            "timestamp": utc_iso_now(),
        })
    };

    let mut embeds = Vec::with_capacity(1 + prepared.len());
    if prepared.len() == 1 {
        embed["image"] = json!({ "url": format!("attachment://{}", prepared[0].attachment.0) });
        embeds.push(embed);
    } else {
        embeds.push(embed);
        for cap in &prepared {
            embeds.push(build_capture_embed(cap));
        }
    }

    let mut payload = json!({ "embeds": embeds });
    apply_common_payload(&mut payload, cfg);
    if effective_failure && !cfg.mention_on_failure.trim().is_empty() {
        payload["content"] = json!(cfg.mention_on_failure.trim());
    }

    let attachments = prepared.into_iter().map(|c| c.attachment).collect();
    (payload, attachments)
}

fn send_routine_finished_async(
    routine_name: String,
    had_failure: bool,
    was_cancelled: bool,
    message_override: Option<String>,
    steps: Vec<RoutineStepWebhookSummary>,
    total_duration_sec: Option<f64>,
) {
    thread::spawn(move || {
        let cfg = load_config_sync();
        if !cfg.enabled || cfg.url.trim().is_empty() || is_in_quiet_hours(&cfg) {
            return;
        }
        let effective_failure = had_failure || steps.iter().any(|s| s.status == "failed");
        let effective_cancelled = was_cancelled
            || steps
                .iter()
                .any(|s| matches!(s.status.as_str(), "cancelled" | "canceled"));

        if !effective_failure && !effective_cancelled && !cfg.notify_on_routine_complete {
            return;
        }
        if (effective_failure || effective_cancelled) && !cfg.notify_on_failure {
            return;
        }

        let (payload, attachments) = build_routine_payload(
            &cfg,
            &routine_name,
            effective_failure,
            effective_cancelled,
            message_override.as_deref(),
            &steps,
            total_duration_sec,
        );
        let _ = post_webhook_payload_multi(&cfg.url, &payload, &attachments);
    });
}

/// Fire-and-forget Discord webhook summary after a Visual Routine finishes, with per-step
/// durations, display names, error lines, and completion screenshot attachments.
pub fn notify_routine_finished_detailed_async(
    routine_name: String,
    had_failure: bool,
    steps: Vec<RoutineStepWebhookSummary>,
    total_duration_sec: Option<f64>,
) {
    let was_cancelled = steps
        .iter()
        .any(|s| matches!(s.status.as_str(), "cancelled" | "canceled"));
    send_routine_finished_async(
        routine_name,
        had_failure,
        was_cancelled,
        None,
        steps,
        total_duration_sec,
    );
}

/// Fire-and-forget Discord webhook summary after a Visual Routine finishes.
pub fn notify_routine_finished_async(
    routine_name: String,
    had_failure: bool,
    was_cancelled: bool,
    message: String,
    step_summaries: Vec<(String, String)>,
) {
    let steps = step_summaries
        .into_iter()
        .map(|(name, status)| RoutineStepWebhookSummary {
            game_id: name.clone(),
            display_name: name,
            status,
            duration_sec: None,
            screenshot_path: None,
            error: None,
        })
        .collect();
    send_routine_finished_async(
        routine_name,
        had_failure,
        was_cancelled,
        Some(message),
        steps,
        None,
    );
}

/* ===========================
   COMMANDS: SAVE, TEST & ALERTS
=========================== */

pub fn save_webhook_config_sync(mut config: WebhookConfig) -> Result<WebhookConfig, String> {
    config.url = config.url.trim().to_string();
    if config.enabled || !config.url.is_empty() {
        config.url = validate_discord_webhook_url(&config.url)?;
    }
    save_config_sync(&config)?;
    if !config.url.is_empty() {
        sync_webhook_avatar_async(&config.url, true);
    }
    Ok(config)
}

pub fn test_discord_webhook_sync(
    url: Option<String>,
    kind: Option<String>,
    config_override: Option<WebhookConfig>,
) -> Result<String, String> {
    let mut cfg = config_override.unwrap_or_else(load_config_sync);
    let target = match url.filter(|s| !s.trim().is_empty()) {
        Some(u) => validate_discord_webhook_url(&u)?,
        None => validate_discord_webhook_url(&cfg.url)?,
    };
    cfg.url = target.clone();

    sync_webhook_avatar_async(&target, true);

    let sample_kind = kind.as_deref().unwrap_or("daily_run");
    let payload = match sample_kind {
        "routine" => {
            let embed = if cfg.compact_mode {
                json!({
                    "author": { "name": "Visual routine" },
                    "title": "Daily Commissions",
                    "description": "✓ Genshin  →  ✓ Star Rail  →  ✓ ZZZ\n-# All 3 steps finished in 11m 42s",
                    "color": 0x82BE90,
                    "footer": { "text": "3 steps · Test preview" },
                    "timestamp": utc_iso_now(),
                })
            } else {
                let desc = if cfg.include_screenshot {
                    "All 3 steps finished in **11m 42s**.\n\n`01` ✓ **Genshin Impact** — 4m 10s\n`02` ✓ **Honkai: Star Rail** — 3m 24s\n`03` ✓ **Zenless Zone Zero** — 4m 08s\n\n-# 3 completion captures attached below"
                } else {
                    "All 3 steps finished in **11m 42s**.\n\n`01` ✓ **Genshin Impact** — 4m 10s\n`02` ✓ **Honkai: Star Rail** — 3m 24s\n`03` ✓ **Zenless Zone Zero** — 4m 08s"
                };
                json!({
                    "author": { "name": "Visual routine" },
                    "title": "Daily Commissions",
                    "description": desc,
                    "color": 0x82BE90,
                    "footer": { "text": "3 steps in pipeline · Test preview" },
                    "timestamp": utc_iso_now(),
                })
            };
            let mut p = json!({ "embeds": [embed] });
            apply_common_payload(&mut p, &cfg);
            p
        }
        "failure" => build_failure_payload(
            &cfg,
            "Genshin Impact (BetterGI)",
            "window focus lost during domain run",
            "code 1",
            Some("46s"),
        ),
        "stamina" => {
            if cfg.batch_stamina_alerts {
                let sample_entries = vec![
                    StaminaDigestEntry {
                        game_id: "GenshinImpact".to_string(),
                        game: "Genshin Impact".to_string(),
                        resource_name: "Original Resin".to_string(),
                        current: 200,
                        max: 200,
                        recovery_sec: 0,
                    },
                    StaminaDigestEntry {
                        game_id: "StarRail".to_string(),
                        game: "Honkai: Star Rail".to_string(),
                        resource_name: "Trailblaze Power".to_string(),
                        current: 282,
                        max: 300,
                        recovery_sec: 6_480,
                    },
                    StaminaDigestEntry {
                        game_id: "Arknights".to_string(),
                        game: "Arknights".to_string(),
                        resource_name: "Sanity".to_string(),
                        current: 196,
                        max: 210,
                        recovery_sec: 5_040,
                    },
                ];
                build_stamina_digest_payload(&cfg, &sample_entries)
            } else {
                build_stamina_single_payload(
                    &cfg,
                    "Genshin Impact",
                    "Original Resin",
                    192,
                    200,
                    3_840,
                )
            }
        }
        "endgame" => build_endgame_payload(
            &cfg,
            "Honkai: Star Rail",
            "Memory of Chaos",
            "33 / 36★",
            18,
        ),
        _ => {
            let embed = if cfg.compact_mode {
                json!({
                    "author": { "name": "Daily run" },
                    "title": "All 3 games cleared",
                    "description": "✓ Genshin `4m 10s`  ·  ✓ Star Rail `3m 24s`  ·  ✓ ZZZ `4m 08s`\n-# Finished in 11m 42s",
                    "color": 0x82BE90,
                    "footer": { "text": "Automated run · Test preview" },
                    "timestamp": utc_iso_now(),
                })
            } else {
                let desc = if cfg.include_screenshot {
                    "Finished in **11m 42s**\n-# Completion capture attached below"
                } else {
                    "Finished in **11m 42s**"
                };
                json!({
                    "author": { "name": "Daily run" },
                    "title": "All 3 games cleared",
                    "description": desc,
                    "color": 0x82BE90,
                    "fields": [
                        { "name": "Genshin Impact", "value": "✓ `4m 10s`", "inline": true },
                        { "name": "Honkai: Star Rail", "value": "✓ `3m 24s`", "inline": true },
                        { "name": "Zenless Zone Zero", "value": "✓ `4m 08s`", "inline": true }
                    ],
                    "footer": { "text": "Automated run · Test preview" },
                    "timestamp": utc_iso_now(),
                })
            };
            let mut p = json!({ "embeds": [embed] });
            apply_common_payload(&mut p, &cfg);
            p
        }
    };

    post_webhook_payload_inner(&target, &payload, &[], false)?;
    let label = match sample_kind {
        "routine" => "Routine",
        "failure" => "Failure",
        "stamina" => "Stamina",
        "endgame" => "Endgame reset",
        _ => "Daily run",
    };
    Ok(format!("Sent {label} test embed to Discord."))
}

pub fn send_stamina_alert_sync(
    game: String,
    resource_name: String,
    current: i32,
    max: i32,
    recovery_sec: i64,
) -> Result<bool, String> {
    let cfg = load_config_sync();
    if !cfg.enabled
        || cfg.url.trim().is_empty()
        || is_in_quiet_hours(&cfg)
        || is_game_muted(&cfg, &game)
    {
        return Ok(false);
    }
    let payload =
        build_stamina_single_payload(&cfg, &game, &resource_name, current, max, recovery_sec);
    post_webhook_payload(&cfg.url, &payload, None)?;
    Ok(true)
}

pub fn send_stamina_digest_sync(entries: Vec<StaminaDigestEntry>) -> Result<bool, String> {
    let cfg = load_config_sync();
    if !cfg.enabled || cfg.url.trim().is_empty() || is_in_quiet_hours(&cfg) {
        return Ok(false);
    }
    let filtered: Vec<StaminaDigestEntry> = entries
        .into_iter()
        .filter(|e| !is_game_muted(&cfg, &e.game_id) && !is_game_muted(&cfg, &e.game))
        .collect();
    if filtered.is_empty() {
        return Ok(false);
    }
    let payload = if filtered.len() == 1 {
        let e = &filtered[0];
        build_stamina_single_payload(
            &cfg,
            &e.game,
            &e.resource_name,
            e.current,
            e.max,
            e.recovery_sec,
        )
    } else {
        build_stamina_digest_payload(&cfg, &filtered)
    };
    post_webhook_payload(&cfg.url, &payload, None)?;
    Ok(true)
}

pub fn send_endgame_alert_sync(
    game: String,
    mode_name: String,
    progress_label: String,
    hours_left: i64,
) -> Result<bool, String> {
    let cfg = load_config_sync();
    if !cfg.enabled
        || cfg.url.trim().is_empty()
        || is_in_quiet_hours(&cfg)
        || is_game_muted(&cfg, &game)
    {
        return Ok(false);
    }
    let payload = build_endgame_payload(&cfg, &game, &mode_name, &progress_label, hours_left);
    post_webhook_payload(&cfg.url, &payload, None)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "123456789012345678";
    const TOKEN: &str = "AbC-def_123456789";

    #[test]
    fn webhook_url_accepts_and_normalizes_discord_urls() {
        let canonical = format!("https://discord.com/api/webhooks/{ID}/{TOKEN}");
        assert_eq!(validate_discord_webhook_url(&canonical).unwrap(), canonical);
        assert_eq!(
            validate_discord_webhook_url(&format!("  {canonical}/  ")).unwrap(),
            canonical
        );
        for host in ["discordapp.com", "canary.discord.com", "ptb.discord.com", "Discord.com"] {
            let url = format!("https://{host}/api/webhooks/{ID}/{TOKEN}");
            assert!(validate_discord_webhook_url(&url).is_ok(), "{url}");
        }
        let threaded = format!("{canonical}?thread_id=987654321098765432&wait=true");
        assert_eq!(validate_discord_webhook_url(&threaded).unwrap(), threaded);
    }

    #[test]
    fn webhook_url_rejects_malformed_or_smuggled_urls() {
        for bad in [
            String::new(),
            format!("http://discord.com/api/webhooks/{ID}/{TOKEN}"),
            format!("https://discord.com/api/webhooks/{ID}/../../users/@me"),
            format!("https://discord.com/api/webhooks/{ID}/{TOKEN}/.."),
            format!("https://discord.com/api/webhooks/{ID}/{TOKEN}/slack"),
            format!("https://discord.com/api/webhooks/{ID}/{TOKEN} extra"),
            format!("https://discord.com/api/webhooks/{ID}/{TOKEN}\r\nX: y"),
            format!("https://discord.com/api/webhooks/{ID}/tok\ten"),
            format!("https://discord.com/api/webhooks/notdigits/{TOKEN}"),
            format!("https://discord.com/api/webhooks/{ID}/"),
            format!("https://discord.com/api/webhooks/{ID}/{TOKEN}#frag"),
            format!("https://discord.com:8443/api/webhooks/{ID}/{TOKEN}"),
            format!("https://user@discord.com/api/webhooks/{ID}/{TOKEN}"),
            format!("https://discord.com.evil.example/api/webhooks/{ID}/{TOKEN}"),
            format!("https://evil.example/api/webhooks/{ID}/{TOKEN}"),
            format!("https://discord.com/api/v10/webhooks/{ID}/{TOKEN}"),
            format!("https://discord.com/api/webhooks/{ID}/{TOKEN}?thread_id=abc"),
            format!("https://discord.com/api/webhooks/{ID}/{TOKEN}?redirect=https://evil.example"),
            format!("https://discord.com/api/webhooks/{ID}/tok%2e%2e"),
        ] {
            assert!(validate_discord_webhook_url(&bad).is_err(), "should reject {bad:?}");
        }
    }

    #[test]
    fn parse_hhmm_is_strict() {
        assert_eq!(parse_hhmm("00:00"), Some(0));
        assert_eq!(parse_hhmm("7:05"), Some(425));
        assert_eq!(parse_hhmm(" 23:59 "), Some(1439));
        for bad in ["24:00", "12:60", "12:30:00", "12", "12:", ":30", "+1:30", "1:2:3", "a1:00", "123:00", "12:345"] {
            assert_eq!(parse_hhmm(bad), None, "{bad}");
        }
    }

    struct TempTestDir(PathBuf);

    impl TempTestDir {
        fn new(label: &str) -> Self {
            let unique = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            let dir = std::env::temp_dir().join(format!(
                "halcyon_webhook_test_{label}_{}_{unique}",
                std::process::id()
            ));
            fs::create_dir_all(&dir).expect("create temp test dir");
            Self(dir)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempTestDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn write_test_png(path: &Path, width: u32, height: u32) {
        let mut img = image::RgbImage::new(width, height);
        for (x, y, pixel) in img.enumerate_pixels_mut() {
            *pixel = image::Rgb([(x % 251) as u8, (y % 241) as u8, ((x + y) % 239) as u8]);
        }
        img.save_with_format(path, image::ImageFormat::Png)
            .expect("write test png");
    }

    #[test]
    fn latest_json_rejects_stale_and_accepts_fresh_within_skew() {
        let dir = TempTestDir::new("freshness");
        let latest_path = dir.path().join("latest.json");
        let body = json!({
            "results": [
                { "game": "GenshinImpact", "display_name": "Genshin Impact", "status": "success", "duration_sec": 120.0 },
                { "game": "StarRail", "display_name": "Honkai: Star Rail", "status": "success", "duration_sec": 95.0 }
            ]
        });
        fs::write(&latest_path, body.to_string()).expect("write latest.json");
        let mtime = fs::metadata(&latest_path)
            .expect("metadata")
            .modified()
            .expect("modified");

        // Started well after latest.json was written -> stale, must be ignored
        let stale_start = mtime + Duration::from_secs(60);
        assert!(load_fresh_run_results(&latest_path, Some(stale_start)).is_empty());

        // Started 1 second after mtime -> within 2s clock-skew tolerance, accepted
        let skew_start = mtime + Duration::from_secs(1);
        assert_eq!(load_fresh_run_results(&latest_path, Some(skew_start)).len(), 2);

        // Started before mtime -> fresh, accepted
        let fresh_start = mtime.checked_sub(Duration::from_secs(5)).unwrap_or(UNIX_EPOCH);
        assert_eq!(load_fresh_run_results(&latest_path, Some(fresh_start)).len(), 2);

        // None -> legacy behavior accepts existing latest.json
        assert_eq!(load_fresh_run_results(&latest_path, None).len(), 2);
    }

    #[test]
    fn daily_run_non_zero_exit_never_renders_all_cleared() {
        let cfg = WebhookConfig {
            include_screenshot: false,
            ..WebhookConfig::default()
        };
        let results = vec![
            GameRunResult {
                game: "GenshinImpact".to_string(),
                display_name: Some("Genshin Impact".to_string()),
                status: "success".to_string(),
                exit_code: Some(0),
                duration_sec: Some(250.0),
                screenshot_path: None,
                cleaned_procs: None,
                error: None,
                done_capture: None,
                done_capture_mode: None,
            },
            GameRunResult {
                game: "StarRail".to_string(),
                display_name: Some("Honkai: Star Rail".to_string()),
                status: "success".to_string(),
                exit_code: Some(0),
                duration_sec: Some(204.0),
                screenshot_path: None,
                cleaned_procs: None,
                error: None,
                done_capture: None,
                done_capture_mode: None,
            },
            GameRunResult {
                game: "ZenlessZoneZero".to_string(),
                display_name: Some("Zenless Zone Zero".to_string()),
                status: "success".to_string(),
                exit_code: Some(0),
                duration_sec: Some(248.0),
                screenshot_path: None,
                cleaned_procs: None,
                error: None,
                done_capture: None,
                done_capture_mode: None,
            },
        ];

        let (failed_payload, _) = build_daily_run_payload(
            &cfg,
            "All",
            false,
            "Exited with code 1",
            &results,
            None,
        );
        let failed_embed = &failed_payload["embeds"][0];
        let failed_title = failed_embed["title"].as_str().unwrap_or_default();
        assert!(
            !failed_title.contains("cleared"),
            "non-zero exit must never claim games cleared, got {failed_title:?}"
        );
        assert_eq!(failed_embed["author"]["name"], json!("Needs attention"));
        assert_eq!(failed_embed["color"], json!(0xEBA5AD));

        let (ok_payload, _) =
            build_daily_run_payload(&cfg, "All", true, "Done", &results, None);
        let ok_embed = &ok_payload["embeds"][0];
        assert_eq!(ok_embed["title"], json!("All 3 games cleared"));
        assert_eq!(ok_embed["author"]["name"], json!("Daily run"));
        assert_eq!(ok_embed["color"], json!(0x82BE90));
    }

    #[test]
    fn daily_run_multi_game_attaches_multiple_screenshots_in_rich_mode() {
        let dir = TempTestDir::new("daily_multi");
        let shot1 = dir.path().join("gi.png");
        let shot2 = dir.path().join("hsr.png");
        write_test_png(&shot1, 800, 450);
        write_test_png(&shot2, 800, 450);

        let results = vec![
            GameRunResult {
                game: "GenshinImpact".to_string(),
                display_name: Some("Genshin Impact".to_string()),
                status: "success".to_string(),
                exit_code: Some(0),
                duration_sec: Some(250.0),
                screenshot_path: Some(shot1.to_string_lossy().into_owned()),
                cleaned_procs: None,
                error: None,
                done_capture: None,
                done_capture_mode: None,
            },
            GameRunResult {
                game: "StarRail".to_string(),
                display_name: Some("Honkai: Star Rail".to_string()),
                status: "success".to_string(),
                exit_code: Some(0),
                duration_sec: Some(204.0),
                screenshot_path: Some(shot2.to_string_lossy().into_owned()),
                cleaned_procs: None,
                error: None,
                done_capture: None,
                done_capture_mode: None,
            },
        ];

        let rich_cfg = WebhookConfig {
            include_screenshot: true,
            compact_mode: false,
            ..WebhookConfig::default()
        };
        let (payload, attachments) =
            build_daily_run_payload(&rich_cfg, "All", true, "Done", &results, None);
        let embeds = payload["embeds"].as_array().unwrap();
        assert_eq!(embeds.len(), 3);
        assert!(embeds[0].get("image").is_none());
        assert!(embeds[0]["description"]
            .as_str()
            .unwrap()
            .contains("-# 2 completion captures attached below"));
        assert_eq!(
            embeds[1]["image"]["url"],
            json!("attachment://step_01_GenshinImpact.jpg")
        );
        assert_eq!(
            embeds[2]["image"]["url"],
            json!("attachment://step_02_StarRail.jpg")
        );
        assert_eq!(attachments.len(), 2);

        let compact_cfg = WebhookConfig {
            include_screenshot: true,
            compact_mode: true,
            ..WebhookConfig::default()
        };
        let (c_payload, c_attachments) =
            build_daily_run_payload(&compact_cfg, "All", true, "Done", &results, None);
        assert_eq!(c_payload["embeds"].as_array().unwrap().len(), 1);
        assert_eq!(
            c_payload["embeds"][0]["image"]["url"],
            json!("attachment://step_02_StarRail.jpg")
        );
        assert_eq!(c_attachments.len(), 1);
    }

    #[test]
    fn routine_payload_handles_0_1_and_3_screenshots_and_modes() {
        let dir = TempTestDir::new("routine_shots");
        let shot1 = dir.path().join("gi.png");
        let shot2 = dir.path().join("hsr.png");
        let shot3 = dir.path().join("zzz.png");
        write_test_png(&shot1, 640, 360);
        write_test_png(&shot2, 640, 360);
        write_test_png(&shot3, 640, 360);

        let make_steps = |shots: [Option<&Path>; 3], statuses: [&str; 3]| {
            vec![
                RoutineStepWebhookSummary {
                    game_id: "GenshinImpact".to_string(),
                    display_name: "Genshin Impact".to_string(),
                    status: statuses[0].to_string(),
                    duration_sec: Some(250.0),
                    screenshot_path: shots[0].map(|p| p.to_string_lossy().into_owned()),
                    error: None,
                },
                RoutineStepWebhookSummary {
                    game_id: "StarRail".to_string(),
                    display_name: "Honkai: Star Rail".to_string(),
                    status: statuses[1].to_string(),
                    duration_sec: Some(204.0),
                    screenshot_path: shots[1].map(|p| p.to_string_lossy().into_owned()),
                    error: None,
                },
                RoutineStepWebhookSummary {
                    game_id: "ZenlessZoneZero".to_string(),
                    display_name: "Zenless Zone Zero".to_string(),
                    status: statuses[2].to_string(),
                    duration_sec: Some(248.0),
                    screenshot_path: shots[2].map(|p| p.to_string_lossy().into_owned()),
                    error: None,
                },
            ]
        };

        let rich_cfg = WebhookConfig {
            include_screenshot: true,
            compact_mode: false,
            ..WebhookConfig::default()
        };

        // 0 screenshots
        let steps_0 = make_steps([None, None, None], ["success", "success", "success"]);
        let (p0, att0) = build_routine_payload(
            &rich_cfg,
            "Daily Commissions",
            false,
            false,
            None,
            &steps_0,
            Some(702.0),
        );
        assert_eq!(p0["embeds"].as_array().unwrap().len(), 1);
        assert!(p0["embeds"][0].get("image").is_none());
        let d0 = p0["embeds"][0]["description"].as_str().unwrap();
        assert!(d0.contains("All 3 steps finished in **11m 42s**."));
        assert!(d0.contains("`01` ✓ **Genshin Impact** — 4m 10s"));
        assert!(!d0.contains("attached below"));
        assert!(att0.is_empty());

        // 1 screenshot -> embedded directly on Embed 0
        let steps_1 = make_steps([Some(&shot1), None, None], ["success", "success", "success"]);
        let (p1, att1) = build_routine_payload(
            &rich_cfg,
            "Daily Commissions",
            false,
            false,
            None,
            &steps_1,
            Some(702.0),
        );
        assert_eq!(p1["embeds"].as_array().unwrap().len(), 1);
        assert_eq!(
            p1["embeds"][0]["image"]["url"],
            json!("attachment://step_01_GenshinImpact.jpg")
        );
        assert!(p1["embeds"][0]["description"]
            .as_str()
            .unwrap()
            .contains("-# Completion capture attached below"));
        assert_eq!(att1.len(), 1);
        assert_eq!(att1[0].0, "step_01_GenshinImpact.jpg");
        assert_eq!(att1[0].1, "image/jpeg");

        // 3 screenshots -> Embed 0 summary + 3 per-step capture embeds
        let steps_3 = make_steps(
            [Some(&shot1), Some(&shot2), Some(&shot3)],
            ["success", "success", "success"],
        );
        let (p3, att3) = build_routine_payload(
            &rich_cfg,
            "Daily Commissions",
            false,
            false,
            None,
            &steps_3,
            Some(702.0),
        );
        let embeds3 = p3["embeds"].as_array().unwrap();
        assert_eq!(embeds3.len(), 4);
        assert!(embeds3[0].get("image").is_none());
        assert!(embeds3[0]["description"]
            .as_str()
            .unwrap()
            .contains("-# 3 completion captures attached below"));
        assert_eq!(
            embeds3[1]["author"]["name"],
            json!("01 · Genshin Impact · 4m 10s")
        );
        assert_eq!(embeds3[1]["color"], json!(0xD6B46A));
        assert_eq!(
            embeds3[1]["image"]["url"],
            json!("attachment://step_01_GenshinImpact.jpg")
        );
        assert_eq!(
            embeds3[2]["author"]["name"],
            json!("02 · Honkai: Star Rail · 3m 24s")
        );
        assert_eq!(embeds3[2]["color"], json!(0xA696D6));
        assert_eq!(
            embeds3[2]["image"]["url"],
            json!("attachment://step_02_StarRail.jpg")
        );
        assert_eq!(
            embeds3[3]["author"]["name"],
            json!("03 · Zenless Zone Zero · 4m 08s")
        );
        assert_eq!(embeds3[3]["color"], json!(0xE08E52));
        assert_eq!(
            embeds3[3]["image"]["url"],
            json!("attachment://step_03_ZenlessZoneZero.jpg")
        );
        assert_eq!(att3.len(), 3);

        // include_screenshot = false -> strips all captures
        let no_shot_cfg = WebhookConfig {
            include_screenshot: false,
            compact_mode: false,
            ..WebhookConfig::default()
        };
        let (p_off, att_off) = build_routine_payload(
            &no_shot_cfg,
            "Daily Commissions",
            false,
            false,
            None,
            &steps_3,
            Some(702.0),
        );
        assert_eq!(p_off["embeds"].as_array().unwrap().len(), 1);
        assert!(p_off["embeds"][0].get("image").is_none());
        assert!(att_off.is_empty());

        // compact_mode = true (all success) -> embeds latest capture on Embed 0
        let compact_cfg = WebhookConfig {
            include_screenshot: true,
            compact_mode: true,
            ..WebhookConfig::default()
        };
        let (p_cmp, att_cmp) = build_routine_payload(
            &compact_cfg,
            "Daily Commissions",
            false,
            false,
            None,
            &steps_3,
            Some(702.0),
        );
        assert_eq!(p_cmp["embeds"].as_array().unwrap().len(), 1);
        assert!(p_cmp["embeds"][0]["description"]
            .as_str()
            .unwrap()
            .contains("✓ Genshin  →  ✓ Star Rail  →  ✓ ZZZ"));
        assert_eq!(
            p_cmp["embeds"][0]["image"]["url"],
            json!("attachment://step_03_ZenlessZoneZero.jpg")
        );
        assert_eq!(att_cmp.len(), 1);

        // compact_mode = true with a failed step -> prefers last failed step's capture
        let steps_fail = make_steps(
            [Some(&shot1), Some(&shot2), Some(&shot3)],
            ["success", "failed", "success"],
        );
        let (p_cmp_fail, att_cmp_fail) = build_routine_payload(
            &compact_cfg,
            "Daily Commissions",
            true,
            false,
            None,
            &steps_fail,
            Some(702.0),
        );
        assert_eq!(p_cmp_fail["embeds"].as_array().unwrap().len(), 1);
        assert_eq!(
            p_cmp_fail["embeds"][0]["image"]["url"],
            json!("attachment://step_02_StarRail.jpg")
        );
        assert_eq!(att_cmp_fail.len(), 1);
    }

    #[test]
    fn prepare_webhook_image_downscales_and_encodes_jpeg_with_safe_fallback() {
        let dir = TempTestDir::new("image_prep");

        // 1920x1080 PNG -> downscaled to 1280x720 JPEG
        let big_png = dir.path().join("fullhd.png");
        write_test_png(&big_png, 1920, 1080);
        let (fname, mime, bytes) =
            prepare_webhook_image(&big_png, Some("step_01_GenshinImpact")).expect("prepared");
        assert_eq!(fname, "step_01_GenshinImpact.jpg");
        assert_eq!(mime, "image/jpeg");
        let decoded = image::load_from_memory(&bytes).expect("decode output jpeg");
        assert_eq!(decoded.width(), 1280);
        assert_eq!(decoded.height(), 720);

        // 800x600 PNG -> dimensions preserved, still encoded as JPEG
        let small_png = dir.path().join("small.png");
        write_test_png(&small_png, 800, 600);
        let (sfname, smime, sbytes) =
            prepare_webhook_image(&small_png, None).expect("prepared small");
        assert_eq!(sfname, "small.jpg");
        assert_eq!(smime, "image/jpeg");
        let sdecoded = image::load_from_memory(&sbytes).expect("decode small jpeg");
        assert_eq!(sdecoded.width(), 800);
        assert_eq!(sdecoded.height(), 600);

        // Undecodable file < 2 MiB -> falls back to raw bytes
        let bogus_small = dir.path().join("corrupt.webp");
        fs::write(&bogus_small, b"not-a-real-webp-payload").expect("write small bogus");
        let (bfname, bmime, bbytes) =
            prepare_webhook_image(&bogus_small, None).expect("raw fallback");
        assert_eq!(bfname, "corrupt.webp");
        assert_eq!(bmime, "image/webp");
        assert_eq!(bbytes, b"not-a-real-webp-payload");

        // Undecodable file >= 2 MiB -> rejected (None)
        let bogus_huge = dir.path().join("huge_corrupt.png");
        fs::write(&bogus_huge, vec![0x55u8; WEBHOOK_IMAGE_RAW_FALLBACK_MAX_BYTES + 128])
            .expect("write huge bogus");
        assert!(prepare_webhook_image(&bogus_huge, None).is_none());
    }
}
