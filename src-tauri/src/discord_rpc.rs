use serde::Deserialize;
use serde_json::{json, Value};
use std::fs::{File, OpenOptions};
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

pub const DEFAULT_HALCYON_APP_ID: &str = "1575574401481445406";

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

#[derive(Clone, Default)]
pub struct DiscordRpcState {
    conn: Arc<Mutex<Option<RpcConnection>>>,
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

fn read_frame_best_effort(pipe: &mut File) -> Result<Value, String> {
    let mut header = [0u8; 8];
    pipe.read_exact(&mut header)
        .map_err(|e| format!("Discord IPC read header failed: {e}"))?;
    let len = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
    if len > 1024 * 1024 {
        return Err("Discord IPC frame too large".to_string());
    }
    let mut body = vec![0u8; len];
    pipe.read_exact(&mut body)
        .map_err(|e| format!("Discord IPC read body failed: {e}"))?;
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
                write_frame(&mut pipe, 0, &handshake)?;
                let resp = read_frame_best_effort(&mut pipe)?;
                if resp.get("evt").and_then(|v| v.as_str()) == Some("ERROR") {
                    let msg = resp
                        .pointer("/data/message")
                        .and_then(|v| v.as_str())
                        .unwrap_or("Discord rejected RPC handshake (check Client ID)");
                    return Err(msg.to_string());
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
    let _ = read_frame_best_effort(&mut conn.pipe);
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
    let _ = read_frame_best_effort(&mut conn.pipe);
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

    let mut guard = state
        .conn
        .lock()
        .map_err(|_| "RPC lock poisoned".to_string())?;

    if !enabled {
        if let Some(mut conn) = guard.take() {
            let _ = clear_activity(&mut conn);
        }
        return Ok(false);
    }

    // Reconnect if client_id changed or not connected
    let needs_reconnect = match guard.as_ref() {
        Some(c) => c.client_id != cid,
        None => true,
    };

    if needs_reconnect {
        if let Some(mut old) = guard.take() {
            let _ = clear_activity(&mut old);
        }
        match open_discord_pipe(&cid) {
            Ok(c) => *guard = Some(c),
            Err(_) => {
                // Discord might simply not be open; return Ok(false) gracefully without spamming errors
                return Ok(false);
            }
        }
    }

    if let Some(conn) = guard.as_mut() {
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
            *guard = None;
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
                    *guard = Some(fresh);
                    return Ok(true);
                }
            }
            return Ok(false);
        }
        return Ok(true);
    }

    Ok(false)
}

pub fn clear_discord_rpc_sync(state: &DiscordRpcState) -> Result<(), String> {
    if let Ok(mut guard) = state.conn.lock() {
        if let Some(mut conn) = guard.take() {
            let _ = clear_activity(&mut conn);
        }
    }
    Ok(())
}
