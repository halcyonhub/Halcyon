use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::hash_map::DefaultHasher;
use std::fs::{File, OpenOptions};
use std::hash::{Hash, Hasher};
use std::io::Write;
use std::sync::{Arc, Mutex, TryLockError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const DEFAULT_HALCYON_APP_ID: &str = "1575574401481445406";
const IPC_READ_TIMEOUT: Duration = Duration::from_secs(2);
const IPC_CLEAR_TIMEOUT: Duration = Duration::from_millis(400);
const BACKOFF_INITIAL_SECS: u64 = 20;
const BACKOFF_MAX_SECS: u64 = 120;

#[derive(Debug, Clone, Deserialize)]
pub struct RpcButton {
    pub label: String,
    pub url: String,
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
                if resp.get("evt").and_then(|v| v.as_str()) == Some("ERROR") {
                    let msg = resp
                        .pointer("/data/message")
                        .and_then(|v| v.as_str())
                        .unwrap_or("Discord rejected RPC handshake (check Client ID)");
                    last_err = msg.to_string();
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
    let _ = read_frame_with_timeout(&mut conn.pipe, IPC_READ_TIMEOUT);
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
