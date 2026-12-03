use base64::Engine;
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

static AVATAR_PATCH_BODY: OnceLock<String> = OnceLock::new();
static AVATAR_SYNC_COOLDOWNS: OnceLock<Mutex<HashMap<String, Instant>>> = OnceLock::new();

#[derive(Debug, Clone, Serialize, Deserialize)]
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
pub struct StaminaDigestEntry {
    pub game_id: String,
    pub game: String,
    pub resource_name: String,
    pub current: i32,
    pub max: i32,
    pub recovery_sec: i64,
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
    let base = std::env::var("APPDATA").unwrap_or_else(|_| r"C:\Automation".to_string());
    PathBuf::from(base).join("Halcyon").join("webhook.json")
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
    let lower = raw.trim().to_lowercase();
    if lower.contains("genshin") {
        "genshinimpact"
    } else if lower.contains("star rail") || lower.contains("starrail") || lower.contains("hsr") {
        "starrail"
    } else if lower.contains("zenless") || lower.contains("zzz") {
        "zenlesszonezero"
    } else if lower.contains("endfield") {
        "endfield"
    } else if lower.contains("arknights") {
        "arknights"
    } else if lower.contains("nikke") {
        "nikke"
    } else if lower.contains("morimens") {
        "morimens"
    } else if lower.contains("wuthering") || lower.contains("wuwa") {
        "wutheringwaves"
    } else if lower.contains("fate") || lower.contains("fgo") || lower.contains("grand order") {
        "fategrandorder"
    } else {
        ""
    }
}

fn short_game_name(raw: &str) -> String {
    match canonical_game_key(raw) {
        "genshinimpact" => "Genshin".to_string(),
        "starrail" => "Star Rail".to_string(),
        "zenlesszonezero" => "ZZZ".to_string(),
        "endfield" => "Endfield".to_string(),
        "arknights" => "Arknights".to_string(),
        "nikke" => "NIKKE".to_string(),
        "morimens" => "Morimens".to_string(),
        "wutheringwaves" => "WuWa".to_string(),
        "fategrandorder" => "FGO".to_string(),
        _ => raw.to_string(),
    }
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
    match canonical_game_key(name_or_id) {
        "genshinimpact" => 0xD6B46A,   // Warm gold
        "starrail" => 0xA696D6,        // Soft lavender
        "zenlesszonezero" => 0xE08E52, // Warm tangerine orange
        "endfield" => 0xCFC96C,        // Warm ochre
        "arknights" => 0x62A8DC,       // Cerulean blue
        "nikke" => 0xE07589,           // Crimson rose pink
        "morimens" => 0x8FB5B0,        // Mist teal
        "wutheringwaves" => 0x6DB8AE,  // Tidal jade teal
        "fategrandorder" => 0x86A0D4,  // Chaldea sapphire blue
        _ => 0xD7D0C5,                 // Warm cream
    }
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

fn post_webhook_payload_inner(
    url: &str,
    payload: &Value,
    attachment_path: Option<&Path>,
    sync_avatar: bool,
) -> Result<(), String> {
    if sync_avatar {
        sync_webhook_avatar_async(url, false);
    }
    let payload_str = payload.to_string();

    // Bind attachment_file once to avoid TOCTOU double-check
    let attachment_file = attachment_path.filter(|p| p.is_file());
    let resp = if let Some(file) = attachment_file {
        match fs::read(file) {
            Ok(bytes) => {
                let filename = file
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("capture.png");
                let lower = filename.to_ascii_lowercase();
                let mime = if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
                    "image/jpeg"
                } else if lower.ends_with(".webp") {
                    "image/webp"
                } else {
                    "image/png"
                };
                crate::http_client::post_multipart(
                    url,
                    &[],
                    &[("payload_json", &payload_str)],
                    "files[0]",
                    filename,
                    mime,
                    &bytes,
                    15,
                )
                .map_err(|e| format!("Failed to reach Discord webhook: {e}"))?
            }
            Err(_) => crate::http_client::post_json(url, &[], &payload_str, 15)
                .map_err(|e| format!("Failed to reach Discord webhook: {e}"))?,
        }
    } else {
        crate::http_client::post_json(url, &[], &payload_str, 15)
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

fn post_webhook_payload(
    url: &str,
    payload: &Value,
    attachment_path: Option<&Path>,
) -> Result<(), String> {
    post_webhook_payload_inner(url, payload, attachment_path, true)
}

fn latest_screenshot_for_game(game: &str) -> Option<PathBuf> {
    let p = crate::setup_manager::screenshots_dir().join(format!("latest_{game}.png"));
    if p.is_file() {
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

/// Fire-and-forget Discord webhook summary after a standalone daily run ends.
pub fn notify_run_finished_async(game: String, exit_code: Option<i32>, message: String) {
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

        let mut fields: Vec<Value> = Vec::new();
        let mut compact_parts: Vec<String> = Vec::new();
        let mut attachment: Option<PathBuf> = None;
        let mut total_dur = 0.0_f64;
        let mut ok_count = 0usize;
        let mut total_count = 0usize;

        if let Ok(raw) = fs::read_to_string(crate::setup_manager::logs_dir().join("latest.json")) {
            let trimmed = raw.trim_start_matches('\u{feff}');
            if let Ok(v) = serde_json::from_str::<Value>(trimmed) {
                if let Some(arr) = v.get("results").and_then(|r| r.as_array()) {
                    for item in arr {
                        if let Ok(res) = serde_json::from_value::<GameRunResult>(item.clone()) {
                            total_count += 1;
                            let is_ok = res.status == "success";
                            if is_ok {
                                ok_count += 1;
                            }
                            if let Some(d) = res.duration_sec {
                                total_dur += d;
                            }
                            let label = res.display_name.unwrap_or_else(|| res.game.clone());
                            let mark = if is_ok { "✓" } else { "✕" };
                            let dur = res
                                .duration_sec
                                .map(format_duration)
                                .unwrap_or_else(|| "—".to_string());
                            let detail = if let Some(err) = res.error.filter(|e| !e.is_empty()) {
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
                            if cfg.include_screenshot && attachment.is_none() {
                                if let Some(sp) = res.screenshot_path {
                                    let p = PathBuf::from(sp);
                                    if p.is_file() {
                                        attachment = Some(p);
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        if cfg.include_screenshot && attachment.is_none() && game != "All" {
            attachment = latest_screenshot_for_game(&game);
        }

        let failed_count = total_count.saturating_sub(ok_count);
        let color: u32 = if !succeeded || failed_count > 0 {
            0xEBA5AD
        } else if game == "All" {
            0x82BE90
        } else {
            game_color(&game)
        };

        let title = if total_count > 1 {
            if failed_count == 0 {
                format!("All {total_count} games cleared")
            } else {
                format!("{ok_count} of {total_count} cleared · {failed_count} failed")
            }
        } else if succeeded {
            format!("{game} cleared")
        } else {
            format!("{game} finished with warnings")
        };

        let dur_summary = if total_count > 0 {
            format!("Finished in **{}**", format_duration(total_dur))
        } else {
            message.clone()
        };

        let mut embed = if cfg.compact_mode {
            let desc = if compact_parts.is_empty() {
                dur_summary
            } else {
                format!("{}\n-# {dur_summary}", compact_parts.join("  ·  "))
            };
            json!({
                "author": { "name": if succeeded { "Daily run" } else { "Needs attention" } },
                "title": title,
                "description": desc,
                "color": color,
                "footer": { "text": "Automated run" },
                "timestamp": utc_iso_now(),
            })
        } else {
            let desc = if attachment.is_some() {
                format!("{dur_summary}\n-# Completion capture attached below")
            } else {
                dur_summary
            };
            json!({
                "author": { "name": if succeeded { "Daily run" } else { "Needs attention" } },
                "title": title,
                "description": desc,
                "color": color,
                "fields": fields,
                "footer": { "text": "Automated run" },
                "timestamp": utc_iso_now(),
            })
        };

        if let Some(ref p) = attachment {
            if let Some(fname) = p.file_name().and_then(|n| n.to_str()) {
                embed["image"] = json!({ "url": format!("attachment://{fname}") });
            }
        }

        let mut payload = json!({ "embeds": [embed] });
        apply_common_payload(&mut payload, &cfg);
        if !succeeded && !cfg.mention_on_failure.trim().is_empty() {
            payload["content"] = json!(cfg.mention_on_failure.trim());
        }

        let _ = post_webhook_payload(&cfg.url, &payload, attachment.as_deref());
    });
}

/// Fire-and-forget Discord webhook summary after a Visual Routine finishes.
pub fn notify_routine_finished_async(
    routine_name: String,
    had_failure: bool,
    was_cancelled: bool,
    message: String,
    step_summaries: Vec<(String, String)>,
) {
    thread::spawn(move || {
        let cfg = load_config_sync();
        if !cfg.enabled || cfg.url.trim().is_empty() || is_in_quiet_hours(&cfg) {
            return;
        }
        if !had_failure && !was_cancelled && !cfg.notify_on_routine_complete {
            return;
        }
        if (had_failure || was_cancelled) && !cfg.notify_on_failure {
            return;
        }

        let color: u32 = if was_cancelled {
            0xD6B46A
        } else if had_failure {
            0xEBA5AD
        } else {
            0x82BE90
        };

        let step_count = step_summaries.len();
        let timeline_lines: Vec<String> = step_summaries
            .iter()
            .take(10)
            .enumerate()
            .map(|(idx, (name, status))| {
                let mark = match status.as_str() {
                    "success" => "✓",
                    "failed" => "✕",
                    "skipped" => "–",
                    _ => "•",
                };
                format!("`{:02}` {mark} **{name}**", idx + 1)
            })
            .collect();

        let flow_inline = step_summaries
            .iter()
            .take(8)
            .map(|(name, status)| {
                let mark = match status.as_str() {
                    "success" => "✓",
                    "failed" => "✕",
                    "skipped" => "–",
                    _ => "•",
                };
                format!("{mark} {}", short_game_name(name))
            })
            .collect::<Vec<_>>()
            .join("  →  ");

        let embed = if cfg.compact_mode {
            let desc = if flow_inline.is_empty() {
                message
            } else {
                format!("{flow_inline}\n-# {message}")
            };
            json!({
                "author": { "name": "Visual routine" },
                "title": routine_name,
                "description": desc,
                "color": color,
                "footer": { "text": format!("{step_count} steps") },
                "timestamp": utc_iso_now(),
            })
        } else {
            let desc = if timeline_lines.is_empty() {
                message
            } else {
                format!("{message}\n\n{}", timeline_lines.join("\n"))
            };
            json!({
                "author": { "name": "Visual routine" },
                "title": routine_name,
                "description": desc,
                "color": color,
                "footer": { "text": format!("{step_count} steps in pipeline") },
                "timestamp": utc_iso_now(),
            })
        };

        let mut payload = json!({ "embeds": [embed] });
        apply_common_payload(&mut payload, &cfg);
        if had_failure && !cfg.mention_on_failure.trim().is_empty() {
            payload["content"] = json!(cfg.mention_on_failure.trim());
        }

        let _ = post_webhook_payload(&cfg.url, &payload, None);
    });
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
                json!({
                    "author": { "name": "Visual routine" },
                    "title": "Daily Commissions",
                    "description": "All 3 steps finished in **11m 42s**.\n\n`01` ✓ **Genshin Impact** — 4m 10s\n`02` ✓ **Honkai: Star Rail** — 3m 24s\n`03` ✓ **Zenless Zone Zero** — 4m 08s",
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

    post_webhook_payload_inner(&target, &payload, None, false)?;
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
}
