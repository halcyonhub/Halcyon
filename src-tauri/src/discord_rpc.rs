use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::hash_map::DefaultHasher;
use std::fs::{File, OpenOptions};
use std::hash::{Hash, Hasher};
use std::io::Write;
use std::sync::{Arc, Mutex, TryLockError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const DEFAULT_HALCYON_APP_ID: &str = "1575574401481445406";
pub const DISCORD_RPC_HALCYON_ICON: &str = "https://halcyonhub.github.io/assets/icon-halcyon.png";
const IPC_READ_TIMEOUT: Duration = Duration::from_secs(2);
const IPC_CLEAR_TIMEOUT: Duration = Duration::from_millis(400);
const BACKOFF_INITIAL_SECS: u64 = 20;
const BACKOFF_MAX_SECS: u64 = 120;

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
pub struct RpcButton {
    pub label: String,
    pub url: String,
}

/// Snapshot of live automation and running-game state used to derive Discord Rich Presence
/// purely in Rust while the main WebView window is destroyed in the system tray.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RpcActivityInput {
    pub active_run_game: Option<String>,
    pub active_routine_name: Option<String>,
    pub active_routine_game: Option<String>,
    pub running_game: Option<String>,
}

/// Resolved Discord Rich Presence payload produced by [`derive_background_rpc_activity`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DerivedRpcActivity {
    pub client_id: String,
    pub details: String,
    pub activity_state: String,
    pub large_image: Option<String>,
    pub large_text: Option<String>,
    pub small_image: Option<String>,
    pub small_text: Option<String>,
    pub buttons: Option<Vec<RpcButton>>,
}

/// Canonical per-game Discord RPC application IDs (mirroring `DISCORD_RPC_APPS` in `src/lib/tauri.ts`).
pub fn game_app_id(game_id: &str) -> &'static str {
    match game_id {
        "GenshinImpact" => "1575577444734210178",
        "StarRail" => "1575578430056046643",
        "ZenlessZoneZero" => "1575577892874748016",
        "Endfield" => "1576647200505593916",
        "Arknights" => "1576647540227448934",
        "Nikke" => "1576647666266407192",
        "Morimens" => "1576647725943103670",
        "WutheringWaves" => "1576862742328119398",
        "SilverPalace" => DEFAULT_HALCYON_APP_ID,
        "FateGrandOrder" => "1577000803477233765",
        _ => DEFAULT_HALCYON_APP_ID,
    }
}

/// Canonical per-game Discord RPC large-image URLs (mirroring `DISCORD_RPC_GAME_ASSETS`).
pub fn game_asset_url(game_id: &str) -> Option<&'static str> {
    match game_id {
        "GenshinImpact" => Some("https://halcyonhub.github.io/assets/icon-genshin.jpg"),
        "StarRail" => Some("https://halcyonhub.github.io/assets/icon-hsr.jpg"),
        "ZenlessZoneZero" => Some("https://halcyonhub.github.io/assets/icon-zzz.jpg"),
        "Endfield" => Some("https://halcyonhub.github.io/assets/icon-endfield.jpg"),
        "Arknights" => Some("https://halcyonhub.github.io/assets/icon-arknights.jpg"),
        "Nikke" => Some("https://halcyonhub.github.io/assets/icon-nikke.jpg"),
        "Morimens" => Some("https://halcyonhub.github.io/assets/icon-morimens.jpg"),
        "WutheringWaves" => Some("https://halcyonhub.github.io/assets/icon-wuwa.jpg"),
        "SilverPalace" => Some("https://silverpalace.elementagames.com/apple-touch-icon.png"),
        "FateGrandOrder" => Some("https://halcyonhub.github.io/assets/icon-fgo.jpg"),
        _ => None,
    }
}

fn valid_snowflake_id(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if (17..=20).contains(&trimmed.len()) && trimmed.chars().all(|c| c.is_ascii_digit()) {
        Some(trimmed.to_string())
    } else {
        None
    }
}

/// Pick the first currently running game in canonical [`crate::game_meta::GAMES`] order.
pub fn first_running_game_from_snapshot(
    snap: &crate::game_tracker::GameRuntimeSnapshot,
) -> Option<String> {
    for meta in crate::game_meta::GAMES {
        if snap.games.get(meta.id).is_some_and(|entry| entry.running) {
            return Some(meta.id.to_string());
        }
    }
    None
}

/// Derive the Discord Rich Presence activity from persisted [`AppPreferences`] and current
/// backend runtime state. Mirrors the frontend payload logic in `src/App.tsx` so Discord
/// RPC continues updating seamlessly ("In Game", "Automating dailies", idle, privacy mode)
/// even when the main WebView window is destroyed in the system tray.
pub fn derive_background_rpc_activity(
    prefs: &crate::ui_state::AppPreferences,
    input: &RpcActivityInput,
) -> Option<DerivedRpcActivity> {
    if !prefs.discord_rpc_enabled {
        return None;
    }

    let custom_override = valid_snowflake_id(&prefs.discord_rpc_client_id);

    let active_bot_game = input
        .active_run_game
        .as_deref()
        .and_then(crate::game_meta::by_id)
        .or_else(|| {
            input
                .active_routine_game
                .as_deref()
                .and_then(crate::game_meta::by_id)
        });
    let running_game = input
        .running_game
        .as_deref()
        .and_then(crate::game_meta::by_id);

    let target_game = active_bot_game.or(running_game);

    if let Some(meta) = target_game {
        if prefs.discord_rpc_show_game {
            let per_game_custom = prefs
                .discord_rpc_game_client_ids
                .get(meta.id)
                .and_then(|raw| valid_snowflake_id(raw));
            let resolved_client_id = per_game_custom
                .or_else(|| custom_override.clone())
                .unwrap_or_else(|| game_app_id(meta.id).to_string());
            let uses_shared_halcyon = resolved_client_id == DEFAULT_HALCYON_APP_ID;
            let is_automating = active_bot_game.is_some();

            let details = if is_automating {
                if uses_shared_halcyon {
                    format!("{} · Automating dailies", meta.display_name)
                } else {
                    "Automating dailies".to_string()
                }
            } else if uses_shared_halcyon {
                format!("{} · In Game", meta.display_name)
            } else {
                "In Game".to_string()
            };

            let activity_state = if is_automating {
                meta.bot_name.unwrap_or("").to_string()
            } else {
                String::new()
            };

            return Some(DerivedRpcActivity {
                client_id: resolved_client_id,
                details,
                activity_state,
                large_image: game_asset_url(meta.id).map(str::to_string),
                large_text: Some(meta.display_name.to_string()),
                small_image: Some(DISCORD_RPC_HALCYON_ICON.to_string()),
                small_text: Some("Halcyon".to_string()),
                buttons: None,
            });
        }
    }

    let has_active_automation = input
        .active_run_game
        .as_deref()
        .is_some_and(|s| !s.trim().is_empty())
        || input
            .active_routine_name
            .as_deref()
            .is_some_and(|s| !s.trim().is_empty());

    if has_active_automation {
        let label = input
            .active_routine_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| match input.active_run_game.as_deref() {
                Some("All") => "All Dailies".to_string(),
                Some(id) => crate::game_meta::by_id(id)
                    .map(|m| m.display_name.to_string())
                    .unwrap_or_else(|| {
                        let trimmed = id.trim();
                        if trimmed.is_empty() {
                            "Dailies".to_string()
                        } else {
                            trimmed.to_string()
                        }
                    }),
                None => "Dailies".to_string(),
            });

        return Some(DerivedRpcActivity {
            client_id: custom_override.unwrap_or_else(|| DEFAULT_HALCYON_APP_ID.to_string()),
            details: if prefs.discord_rpc_show_game {
                format!("Running {label}")
            } else {
                "Automating dailies".to_string()
            },
            activity_state: String::new(),
            large_image: Some(DISCORD_RPC_HALCYON_ICON.to_string()),
            large_text: Some("Halcyon".to_string()),
            small_image: None,
            small_text: None,
            buttons: None,
        });
    }

    if prefs.discord_rpc_show_idle {
        return Some(DerivedRpcActivity {
            client_id: custom_override.unwrap_or_else(|| DEFAULT_HALCYON_APP_ID.to_string()),
            details: "Idle in Halcyon".to_string(),
            activity_state: "Ready for daily routines".to_string(),
            large_image: Some(DISCORD_RPC_HALCYON_ICON.to_string()),
            large_text: Some("Halcyon Automation Hub".to_string()),
            small_image: None,
            small_text: None,
            buttons: None,
        });
    }

    None
}

struct RpcConnection {
    pipe: File,
    client_id: String,
    session_start: u64,
}

#[derive(Default)]
struct RpcInner {
    conn: Option<RpcConnection>,
    last_payload_hash: Option<u64>,
    last_active_key: Option<String>,
    backoff_secs: u64,
    next_retry_at: Option<Instant>,
}

#[derive(Clone, Default)]
pub struct DiscordRpcState {
    inner: Arc<Mutex<RpcInner>>,
}

impl DiscordRpcState {
    /// Non-blocking check whether an IPC connection is currently open.
    pub fn is_connected(&self) -> bool {
        self.inner
            .try_lock()
            .map(|guard| guard.conn.is_some())
            .unwrap_or(true)
    }

    /// Non-blocking check whether a presence payload is currently active.
    pub fn has_active_presence(&self) -> bool {
        self.inner
            .try_lock()
            .map(|guard| guard.conn.is_some() && guard.last_payload_hash.is_some())
            .unwrap_or(true)
    }
}

#[cfg(windows)]
mod win_pipe {
    use std::ffi::c_void;
    use std::fs::File;
    use std::io::Read;
    use std::os::windows::io::AsRawHandle;
    use std::thread;
    use std::time::{Duration, Instant};

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn PeekNamedPipe(
            h_named_pipe: *mut c_void,
            lp_buffer: *mut c_void,
            n_buffer_size: u32,
            lp_bytes_read: *mut u32,
            lp_total_bytes_avail: *mut u32,
            lp_bytes_left_this_message: *mut u32,
        ) -> i32;
    }

    /// Non-blocking poll via `PeekNamedPipe` before reading so a hung Discord
    /// client can never block the mutex or leak Tokio blocking threads.
    pub fn read_exact_timeout(pipe: &mut File, buf: &mut [u8], timeout: Duration) -> Result<(), String> {
        let handle = pipe.as_raw_handle();
        let deadline = Instant::now() + timeout;
        let mut offset = 0usize;
        let mut poll_ms = 5u64;

        while offset < buf.len() {
            let mut avail: u32 = 0;
            let ok = unsafe {
                PeekNamedPipe(
                    handle,
                    std::ptr::null_mut(),
                    0,
                    std::ptr::null_mut(),
                    &mut avail,
                    std::ptr::null_mut(),
                )
            };
            if ok == 0 {
                return Err("Discord IPC pipe closed".to_string());
            }
            if avail > 0 {
                let to_read = (buf.len() - offset).min(avail as usize);
                let n = pipe
                    .read(&mut buf[offset..offset + to_read])
                    .map_err(|e| format!("Discord IPC read failed: {e}"))?;
                if n == 0 {
                    return Err("Discord IPC unexpected EOF".to_string());
                }
                offset += n;
                poll_ms = 5;
                continue;
            }

            let now = Instant::now();
            if now >= deadline {
                return Err("Discord IPC read timed out".to_string());
            }
            let remaining = deadline.saturating_duration_since(now);
            thread::sleep(Duration::from_millis(poll_ms).min(remaining));
            poll_ms = (poll_ms * 2).min(40);
        }

        Ok(())
    }
}

#[cfg(not(windows))]
mod win_pipe {
    use std::fs::File;
    use std::io::Read;
    use std::time::Duration;

    pub fn read_exact_timeout(pipe: &mut File, buf: &mut [u8], _timeout: Duration) -> Result<(), String> {
        pipe.read_exact(buf)
            .map_err(|e| format!("Discord IPC read failed: {e}"))
    }
}

fn write_frame(pipe: &mut File, opcode: u32, payload: &Value) -> Result<(), String> {
    let body = serde_json::to_vec(payload).map_err(|e| format!("RPC serialize error: {e}"))?;
    let len = body.len() as u32;
    let mut buf = Vec::with_capacity(8 + body.len());
    buf.extend_from_slice(&opcode.to_le_bytes());
    buf.extend_from_slice(&len.to_le_bytes());
    buf.extend_from_slice(&body);
    pipe.write_all(&buf)
        .map_err(|e| format!("Discord IPC write failed: {e}"))?;
    let _ = pipe.flush();
    Ok(())
}

fn read_frame_with_timeout(pipe: &mut File, timeout: Duration) -> Result<Value, String> {
    let deadline = Instant::now() + timeout;
    let mut header = [0u8; 8];
    win_pipe::read_exact_timeout(pipe, &mut header, timeout)?;
    let len = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
    if len > 1024 * 1024 {
        return Err("Discord IPC frame too large".to_string());
    }
    let remaining = deadline.saturating_duration_since(Instant::now());
    let mut body = vec![0u8; len];
    win_pipe::read_exact_timeout(pipe, &mut body, remaining)?;
    serde_json::from_slice(&body).map_err(|e| format!("Discord IPC JSON parse failed: {e}"))
}

fn open_discord_pipe(client_id: &str) -> Result<RpcConnection, String> {
    let mut last_err = String::from("Discord desktop client not running");
    for i in 0..10 {
        let path = format!(r"\\.\pipe\discord-ipc-{i}");
        match OpenOptions::new().read(true).write(true).open(&path) {
            Ok(mut pipe) => {
                let handshake = json!({
                    "v": 1,
                    "client_id": client_id,
                });
                if let Err(e) = write_frame(&mut pipe, 0, &handshake) {
                    last_err = e;
                    continue;
                }
                let resp = match read_frame_with_timeout(&mut pipe, IPC_READ_TIMEOUT) {
                    Ok(r) => r,
                    Err(e) => {
                        last_err = e;
                        continue;
                    }
                };
                if let Err(e) =
                    check_rpc_response(&resp, "Discord rejected RPC handshake (check Client ID)")
                {
                    last_err = e;
                    continue;
                }
                let now = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .map(|d| d.as_secs())
                    .unwrap_or(0);
                return Ok(RpcConnection {
                    pipe,
                    client_id: client_id.to_string(),
                    session_start: now,
                });
            }
            Err(e) => {
                last_err = e.to_string();
            }
        }
    }
    Err(format!("Could not connect to Discord IPC: {last_err}"))
}

fn compute_payload_hash(
    cid: &str,
    details: &str,
    state_text: &str,
    large_image: Option<&str>,
    large_text: Option<&str>,
    small_image: Option<&str>,
    small_text: Option<&str>,
    buttons: Option<&[RpcButton]>,
) -> u64 {
    let mut hasher = DefaultHasher::new();
    cid.hash(&mut hasher);
    details.trim().hash(&mut hasher);
    state_text.trim().hash(&mut hasher);
    large_image.map(str::trim).hash(&mut hasher);
    large_text.map(str::trim).hash(&mut hasher);
    small_image.map(str::trim).hash(&mut hasher);
    small_text.map(str::trim).hash(&mut hasher);
    if let Some(btns) = buttons {
        for b in btns.iter().take(2) {
            b.label.trim().hash(&mut hasher);
            b.url.trim().hash(&mut hasher);
        }
    }
    hasher.finish()
}

fn advance_backoff(inner: &mut RpcInner) {
    let next_secs = match inner.backoff_secs {
        0 => BACKOFF_INITIAL_SECS,
        s => (s.saturating_mul(2)).min(BACKOFF_MAX_SECS),
    };
    inner.backoff_secs = next_secs;
    inner.next_retry_at = Some(Instant::now() + Duration::from_secs(next_secs));
    inner.last_payload_hash = None;
}

fn reset_backoff(inner: &mut RpcInner) {
    inner.backoff_secs = 0;
    inner.next_retry_at = None;
}

fn send_activity(
    conn: &mut RpcConnection,
    details: &str,
    state_text: &str,
    large_image: Option<&str>,
    large_text: Option<&str>,
    small_image: Option<&str>,
    small_text: Option<&str>,
    buttons: Option<&[RpcButton]>,
) -> Result<(), String> {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos().to_string())
        .unwrap_or_else(|_| "1".to_string());

    let mut activity = json!({
        "timestamps": {
            "start": conn.session_start
        }
    });
    if !details.trim().is_empty() {
        activity["details"] = json!(details.trim());
    }
    if !state_text.trim().is_empty() {
        activity["state"] = json!(state_text.trim());
    }

    let mut assets = serde_json::Map::new();
    if let Some(li) = large_image.filter(|s| !s.trim().is_empty()) {
        assets.insert("large_image".to_string(), json!(li));
    }
    if let Some(lt) = large_text.filter(|s| !s.trim().is_empty()) {
        assets.insert("large_text".to_string(), json!(lt));
    }
    if let Some(si) = small_image.filter(|s| !s.trim().is_empty()) {
        assets.insert("small_image".to_string(), json!(si));
    }
    if let Some(st) = small_text.filter(|s| !s.trim().is_empty()) {
        assets.insert("small_text".to_string(), json!(st));
    }
    if !assets.is_empty() {
        activity["assets"] = Value::Object(assets);
    }

    if let Some(btns) = buttons {
        let valid: Vec<Value> = btns
            .iter()
            .filter(|b| !b.label.trim().is_empty() && b.url.trim().starts_with("https://"))
            .take(2)
            .map(|b| {
                let label: String = b.label.trim().chars().take(32).collect();
                json!({
                    "label": label,
                    "url": b.url.trim(),
                })
            })
            .collect();
        if !valid.is_empty() {
            activity["buttons"] = Value::Array(valid);
        }
    }

    let payload = json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": std::process::id(),
            "activity": activity
        },
        "nonce": nonce
    });

    write_frame(&mut conn.pipe, 1, &payload)?;
    let resp = read_frame_with_timeout(&mut conn.pipe, IPC_READ_TIMEOUT)?;
    check_rpc_response(&resp, "Discord rejected SET_ACTIVITY")?;
    Ok(())
}

fn check_rpc_response(resp: &Value, default_err: &str) -> Result<(), String> {
    if resp.get("evt").and_then(|v| v.as_str()) == Some("ERROR") {
        let msg = resp
            .pointer("/data/message")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(default_err);
        return Err(format!("Discord RPC error: {msg}"));
    }
    Ok(())
}

fn clear_activity(conn: &mut RpcConnection) -> Result<(), String> {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos().to_string())
        .unwrap_or_else(|_| "0".to_string());
    let payload = json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": std::process::id(),
            "activity": Value::Null
        },
        "nonce": nonce
    });
    write_frame(&mut conn.pipe, 1, &payload)?;
    let _ = read_frame_with_timeout(&mut conn.pipe, IPC_CLEAR_TIMEOUT);
    Ok(())
}

pub fn set_discord_rpc_sync(
    state: &DiscordRpcState,
    enabled: bool,
    client_id: Option<String>,
    details: String,
    activity_state: String,
    large_image: Option<String>,
    large_text: Option<String>,
    small_image: Option<String>,
    small_text: Option<String>,
    buttons: Option<Vec<RpcButton>>,
) -> Result<bool, String> {
    let cid = client_id
        .map(|s| s.trim().to_string())
        .filter(|s| s.len() >= 17 && s.len() <= 20 && s.chars().all(|c| c.is_ascii_digit()))
        .unwrap_or_else(|| DEFAULT_HALCYON_APP_ID.to_string());

    // Disabling RPC always waits for any in-flight IPC call so clearing never gets dropped.
    // Active updates briefly retry `try_lock` (normal IPC round-trips finish in ~5-30ms) so
    // rapid transitions (e.g. "Automating dailies" -> "In Game" / idle) are not dropped by a
    // concurrent 20s refresh tick, while still refusing to pile up threads on a hung Discord pipe.
    let mut guard = if !enabled {
        state
            .inner
            .lock()
            .map_err(|_| "RPC lock poisoned".to_string())?
    } else {
        let deadline = Instant::now() + Duration::from_millis(300);
        loop {
            match state.inner.try_lock() {
                Ok(g) => break g,
                Err(TryLockError::WouldBlock) => {
                    if Instant::now() >= deadline {
                        return Ok(false);
                    }
                    std::thread::sleep(Duration::from_millis(15));
                }
                Err(TryLockError::Poisoned(_)) => return Err("RPC lock poisoned".to_string()),
            }
        }
    };

    if !enabled {
        reset_backoff(&mut guard);
        guard.last_payload_hash = None;
        guard.last_active_key = None;
        if let Some(mut conn) = guard.conn.take() {
            let _ = clear_activity(&mut conn);
        }
        return Ok(false);
    }

    let payload_hash = compute_payload_hash(
        &cid,
        &details,
        &activity_state,
        large_image.as_deref(),
        large_text.as_deref(),
        small_image.as_deref(),
        small_text.as_deref(),
        buttons.as_deref(),
    );

    // Skip pipe write completely if connected with the same client_id and identical payload
    if guard.conn.as_ref().is_some_and(|c| c.client_id == cid)
        && guard.last_payload_hash == Some(payload_hash)
    {
        return Ok(true);
    }

    // Reset backoff immediately when active presence state changes (e.g. game started/switched)
    let active_key = format!("{cid}\0{}\0{}", details.trim(), activity_state.trim());
    if guard.last_active_key.as_deref() != Some(active_key.as_str()) {
        reset_backoff(&mut guard);
        guard.last_active_key = Some(active_key);
    }

    // Reconnect if client_id changed or not connected
    let needs_reconnect = match guard.conn.as_ref() {
        Some(c) => c.client_id != cid,
        None => true,
    };

    if needs_reconnect {
        // Respect exponential reconnect backoff when Discord is not running
        if guard.conn.is_none() {
            if let Some(until) = guard.next_retry_at {
                if Instant::now() < until {
                    return Ok(false);
                }
            }
        }

        if let Some(mut old) = guard.conn.take() {
            guard.last_payload_hash = None;
            let _ = clear_activity(&mut old);
        }
        match open_discord_pipe(&cid) {
            Ok(c) => {
                reset_backoff(&mut guard);
                guard.conn = Some(c);
            }
            Err(_) => {
                advance_backoff(&mut guard);
                // Discord might simply not be open; return Ok(false) gracefully without spamming errors
                return Ok(false);
            }
        }
    }

    if let Some(conn) = guard.conn.as_mut() {
        if send_activity(
            conn,
            &details,
            &activity_state,
            large_image.as_deref(),
            large_text.as_deref(),
            small_image.as_deref(),
            small_text.as_deref(),
            buttons.as_deref(),
        )
        .is_err()
        {
            // Try one reconnect in case Discord restarted
            guard.conn = None;
            guard.last_payload_hash = None;
            if let Ok(mut fresh) = open_discord_pipe(&cid) {
                let ok = send_activity(
                    &mut fresh,
                    &details,
                    &activity_state,
                    large_image.as_deref(),
                    large_text.as_deref(),
                    small_image.as_deref(),
                    small_text.as_deref(),
                    buttons.as_deref(),
                )
                .is_ok();
                if ok {
                    reset_backoff(&mut guard);
                    guard.last_payload_hash = Some(payload_hash);
                    guard.conn = Some(fresh);
                    return Ok(true);
                }
            }
            advance_backoff(&mut guard);
            return Ok(false);
        }
        reset_backoff(&mut guard);
        guard.last_payload_hash = Some(payload_hash);
        return Ok(true);
    }

    Ok(false)
}

pub fn clear_discord_rpc_sync(state: &DiscordRpcState) -> Result<(), String> {
    if let Ok(mut guard) = state.inner.lock() {
        reset_backoff(&mut guard);
        guard.last_payload_hash = None;
        guard.last_active_key = None;
        if let Some(mut conn) = guard.conn.take() {
            let _ = clear_activity(&mut conn);
        }
    }
    Ok(())
}

/// Apply a background-derived Discord RPC activity (or clear any active presence when `None`).
pub fn apply_derived_rpc_sync(
    state: &DiscordRpcState,
    derived: Option<DerivedRpcActivity>,
) -> Result<bool, String> {
    match derived {
        Some(act) => set_discord_rpc_sync(
            state,
            true,
            Some(act.client_id),
            act.details,
            act.activity_state,
            act.large_image,
            act.large_text,
            act.small_image,
            act.small_text,
            act.buttons,
        ),
        None => {
            if state.has_active_presence() {
                clear_discord_rpc_sync(state)?;
            }
            Ok(false)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ui_state::AppPreferences;

    #[test]
    fn disabled_rpc_always_returns_none() {
        let mut prefs = AppPreferences::default();
        prefs.discord_rpc_enabled = false;
        prefs.discord_rpc_show_idle = true;
        let input = RpcActivityInput {
            running_game: Some("GenshinImpact".to_string()),
            ..Default::default()
        };
        assert_eq!(derive_background_rpc_activity(&prefs, &input), None);
    }

    #[test]
    fn running_game_uses_dedicated_app_id_and_in_game_details() {
        let prefs = AppPreferences::default();
        let input = RpcActivityInput {
            running_game: Some("StarRail".to_string()),
            ..Default::default()
        };
        let act = derive_background_rpc_activity(&prefs, &input).expect("presence active");
        assert_eq!(act.client_id, game_app_id("StarRail"));
        assert_eq!(act.details, "In Game");
        assert_eq!(act.activity_state, "");
        assert_eq!(act.large_image.as_deref(), game_asset_url("StarRail"));
        assert_eq!(act.large_text.as_deref(), Some("Honkai: Star Rail"));
        assert_eq!(act.small_image.as_deref(), Some(DISCORD_RPC_HALCYON_ICON));
        assert_eq!(act.small_text.as_deref(), Some("Halcyon"));
    }

    #[test]
    fn active_bot_overrides_running_game_and_shows_bot_name() {
        let prefs = AppPreferences::default();
        let input = RpcActivityInput {
            active_run_game: Some("GenshinImpact".to_string()),
            running_game: Some("StarRail".to_string()),
            ..Default::default()
        };
        let act = derive_background_rpc_activity(&prefs, &input).expect("presence active");
        assert_eq!(act.client_id, game_app_id("GenshinImpact"));
        assert_eq!(act.details, "Automating dailies");
        assert_eq!(act.activity_state, "BetterGI");
    }

    #[test]
    fn privacy_mode_hides_game_title_during_automation_and_gameplay() {
        let mut prefs = AppPreferences::default();
        prefs.discord_rpc_show_game = false;
        prefs.discord_rpc_show_idle = false;

        // Playing a game with show_game off -> hidden
        let playing = RpcActivityInput {
            running_game: Some("ZenlessZoneZero".to_string()),
            ..Default::default()
        };
        assert_eq!(derive_background_rpc_activity(&prefs, &playing), None);

        // Running dailies with show_game off -> generic "Automating dailies" under Halcyon app
        let running = RpcActivityInput {
            active_run_game: Some("ZenlessZoneZero".to_string()),
            ..Default::default()
        };
        let act = derive_background_rpc_activity(&prefs, &running).expect("generic automating");
        assert_eq!(act.client_id, DEFAULT_HALCYON_APP_ID);
        assert_eq!(act.details, "Automating dailies");
        assert_eq!(act.large_image.as_deref(), Some(DISCORD_RPC_HALCYON_ICON));
    }

    #[test]
    fn custom_per_game_and_shared_client_id_overrides_work() {
        let mut prefs = AppPreferences::default();
        prefs.discord_rpc_client_id = DEFAULT_HALCYON_APP_ID.to_string();
        let input = RpcActivityInput {
            running_game: Some("GenshinImpact".to_string()),
            ..Default::default()
        };
        let shared = derive_background_rpc_activity(&prefs, &input).expect("shared app");
        assert_eq!(shared.client_id, DEFAULT_HALCYON_APP_ID);
        assert_eq!(shared.details, "Genshin Impact · In Game");

        prefs
            .discord_rpc_game_client_ids
            .insert("GenshinImpact".to_string(), "123456789012345678".to_string());
        let per_game = derive_background_rpc_activity(&prefs, &input).expect("per-game override");
        assert_eq!(per_game.client_id, "123456789012345678");
        assert_eq!(per_game.details, "In Game");
    }

    #[test]
    fn idle_and_all_dailies_states_derive_accurately() {
        let mut prefs = AppPreferences::default();
        prefs.discord_rpc_show_idle = false;
        assert_eq!(
            derive_background_rpc_activity(&prefs, &RpcActivityInput::default()),
            None
        );

        prefs.discord_rpc_show_idle = true;
        let idle = derive_background_rpc_activity(&prefs, &RpcActivityInput::default())
            .expect("idle status");
        assert_eq!(idle.client_id, DEFAULT_HALCYON_APP_ID);
        assert_eq!(idle.details, "Idle in Halcyon");
        assert_eq!(idle.activity_state, "Ready for daily routines");

        let all_run = RpcActivityInput {
            active_run_game: Some("All".to_string()),
            ..Default::default()
        };
        let all = derive_background_rpc_activity(&prefs, &all_run).expect("all dailies");
        assert_eq!(all.details, "Running All Dailies");

        let routine_run = RpcActivityInput {
            active_routine_name: Some("Sunday Weeklies".to_string()),
            ..Default::default()
        };
        let routine = derive_background_rpc_activity(&prefs, &routine_run).expect("routine run");
        assert_eq!(routine.details, "Running Sunday Weeklies");
    }

    #[test]
    fn check_rpc_response_rejects_error_events_and_accepts_normal_acks() {
        let ok_ack = json!({
            "cmd": "SET_ACTIVITY",
            "evt": Value::Null,
            "data": { "name": "Halcyon" }
        });
        assert!(check_rpc_response(&ok_ack, "fallback").is_ok());

        let ready = json!({
            "cmd": "DISPATCH",
            "evt": "READY",
            "data": {}
        });
        assert!(check_rpc_response(&ready, "fallback").is_ok());

        let err_with_msg = json!({
            "cmd": "SET_ACTIVITY",
            "evt": "ERROR",
            "data": { "code": 4000, "message": "Invalid Client ID" }
        });
        let err = check_rpc_response(&err_with_msg, "fallback").unwrap_err();
        assert!(err.contains("Invalid Client ID"), "got: {err}");

        let err_without_msg = json!({
            "cmd": "SET_ACTIVITY",
            "evt": "ERROR",
            "data": { "message": "   " }
        });
        let err = check_rpc_response(&err_without_msg, "Discord rejected SET_ACTIVITY").unwrap_err();
        assert!(err.contains("Discord rejected SET_ACTIVITY"), "got: {err}");
    }

    #[test]
    fn silver_palace_uses_shared_halcyon_rpc_app_and_official_icon() {
        assert_eq!(game_app_id("SilverPalace"), DEFAULT_HALCYON_APP_ID);
        assert_eq!(
            game_asset_url("SilverPalace"),
            Some("https://silverpalace.elementagames.com/apple-touch-icon.png")
        );

        let prefs = AppPreferences::default();
        let input = RpcActivityInput {
            running_game: Some("SilverPalace".to_string()),
            ..Default::default()
        };
        let act = derive_background_rpc_activity(&prefs, &input).expect("presence active");
        assert_eq!(act.client_id, DEFAULT_HALCYON_APP_ID);
        assert_eq!(act.details, "Silver Palace · In Game");
        assert_eq!(act.activity_state, "");
        assert_eq!(
            act.large_image.as_deref(),
            Some("https://silverpalace.elementagames.com/apple-touch-icon.png")
        );
        assert_eq!(act.large_text.as_deref(), Some("Silver Palace"));
    }
}
