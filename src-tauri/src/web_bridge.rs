use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::thread;
use std::time::Duration;
use tauri::AppHandle;

use crate::arknights_api::{
    disconnect_arknights, fetch_arknights_notes, get_arknights_status, save_arknights_token,
    send_arknights_email_code, verify_arknights_email_code,
};
use crate::bot_config::{get_autostart_status, get_bot_config, save_bot_config, set_autostart};
use crate::discord_rpc::{clear_discord_rpc_internal, set_discord_rpc_internal, DiscordRpcState};
use crate::discord_webhook::{
    get_webhook_config, save_webhook_config, send_endgame_alert, send_stamina_alert,
    test_discord_webhook,
};
use crate::endfield_api::{
    claim_endfield_attendance, disconnect_endfield, fetch_endfield_notes, get_endfield_status,
    save_endfield_token, set_endfield_account,
};
use crate::game_registry::{
    get_full_game_settings, get_game_display_lang, save_full_game_settings, save_game_display_lang,
};
use crate::hoyolab::{
    claim_hoyolab_checkin, disconnect_hoyolab, fetch_active_redeem_codes, fetch_hoyolab_endgame,
    fetch_hoyolab_notes, get_hoyolab_checkin_status, get_hoyolab_status, redeem_hoyolab_code,
    save_hoyolab_cookie, set_hoyolab_account,
};
use crate::nikke_api::{disconnect_nikke, fetch_nikke_notes, get_nikke_status, save_nikke_cookie};
use crate::pity_tracker::{get_pity_summary, sync_pity_from_webcache};
use crate::routines::{
    cancel_power_action_internal, delete_routine, dry_run_routine,
    execute_power_action_now_internal, get_routine_schedule, list_routines,
    recover_interrupted_overrides_internal, recover_on_startup, save_routine,
    start_routine_internal, stop_routine_internal, sync_routine_schedule, RoutineDocument,
    RoutineState,
};
use crate::runner::{
    capture_desktop_screen_base64, check_bot_updates, check_halcyon_update, cleanup_processes,
    get_run_history, get_schedule, launch_bot_updater, launch_game, list_screenshots,
    open_automation_folder, read_bot_log, read_run_log, read_screenshot_base64, scan_environment,
    set_schedule, start_run_internal, stop_dailies_internal, RunnerState,
};
use crate::setup_manager::{
    auto_detect_paths, check_system_dependencies, export_halcyon_backup, get_paths_config,
    import_halcyon_backup, install_dependency, save_paths_config,
};
use crate::ui_state::{
    get_remote_access_status, get_ui_state, save_ui_state, set_tailscale_serve,
};

pub const BRIDGE_ADDR: &str = "127.0.0.1:1422";
const MAX_BODY_BYTES: usize = 8 * 1024 * 1024; // 8 MiB

static SSE_CLIENTS: OnceLock<Mutex<Vec<mpsc::Sender<String>>>> = OnceLock::new();

fn sse_clients() -> &'static Mutex<Vec<mpsc::Sender<String>>> {
    SSE_CLIENTS.get_or_init(|| Mutex::new(Vec::new()))
}

fn format_sse_frame(event: &str, payload_json: &str) -> String {
    format!("event: {event}\ndata: {payload_json}\n\n")
}

/// Broadcast a backend event to any connected browser / T3 Preview SSE clients.
pub fn publish_event<T: Serialize>(event: &str, payload: &T) {
    let Ok(payload_json) = serde_json::to_string(payload) else {
        return;
    };
    let frame = format_sse_frame(event, &payload_json);
    if let Ok(mut clients) = sse_clients().lock() {
        clients.retain(|tx| tx.send(frame.clone()).is_ok());
    }
}

#[derive(Clone)]
struct BridgeContext {
    app: Option<AppHandle>,
    runner: RunnerState,
    routines: RoutineState,
    discord_rpc: DiscordRpcState,
}

#[derive(Debug)]
struct HttpRequest {
    method: String,
    path: String,
    body: Vec<u8>,
}

fn parse_http_request<R: Read>(reader: &mut BufReader<R>) -> Result<HttpRequest, String> {
    let mut request_line = String::new();
    let n = reader
        .read_line(&mut request_line)
        .map_err(|e| format!("Read failed: {e}"))?;
    if n == 0 {
        return Err("Empty request".to_string());
    }

    let parts: Vec<&str> = request_line.trim_end_matches(['\r', '\n']).split_whitespace().collect();
    if parts.len() < 2 {
        return Err("Malformed HTTP request line".to_string());
    }
    let method = parts[0].to_uppercase();
    let raw_target = parts[1];
    let path = raw_target.split('?').next().unwrap_or(raw_target).to_string();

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
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }

    let content_length = headers
        .get("content-length")
        .and_then(|v| v.parse::<usize>().ok())
        .unwrap_or(0);

    if content_length > MAX_BODY_BYTES {
        return Err("Request body too large".to_string());
    }

    let mut body = vec![0u8; content_length];
    if content_length > 0 {
        reader
            .read_exact(&mut body)
            .map_err(|e| format!("Body read failed: {e}"))?;
    }

    Ok(HttpRequest { method, path, body })
}

fn write_bytes_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    cache_control: &str,
    body: &[u8],
    head_only: bool,
) {
    let header = format!(
        "HTTP/1.1 {status}\r\n\
         Content-Type: {content_type}\r\n\
         Content-Length: {}\r\n\
         Cache-Control: {cache_control}\r\n\
         Access-Control-Allow-Origin: *\r\n\
         Connection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    if !head_only && !body.is_empty() {
        let _ = stream.write_all(body);
    }
    let _ = stream.flush();
    let _ = stream.shutdown(Shutdown::Write);
}

fn write_json_response(stream: &mut TcpStream, status: &str, payload: &Value) {
    let body = payload.to_string();
    write_bytes_response(
        stream,
        status,
        "application/json; charset=utf-8",
        "no-store",
        body.as_bytes(),
        false,
    );
}

fn resolve_web_dist_dir() -> Option<PathBuf> {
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
                if let Some(src_tauri_dir) = target_dir.parent() {
                    if let Some(repo_root) = src_tauri_dir.parent() {
                        candidates.push(repo_root.join("dist"));
                    }
                }
            }
        }
    }
    candidates.push(Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("dist"));

    for c in candidates {
        if c.join("index.html").is_file() {
            return c.canonicalize().ok().or(Some(c));
        }
    }
    None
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
    app: Option<&AppHandle>,
) -> bool {
    let rel = req_path.trim_start_matches('/');
    if rel.contains("..") || rel.contains('\\') || rel.contains('\0') {
        write_json_response(
            stream,
            "400 Bad Request",
            &json!({ "ok": false, "error": "Invalid path" }),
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
                if canon.starts_with(&dist_root) {
                    if let Ok(bytes) = fs::read(&canon) {
                        let mime = mime_for_path(&canon);
                        write_bytes_response(stream, "200 OK", mime, cache, &bytes, head_only);
                        return true;
                    }
                }
            }
        }
    }

    // 2. Fallback to Tauri's embedded asset resolver (standalone release installers)
    if let Some(handle) = app {
        let lookup = if rel.is_empty() {
            "index.html".to_string()
        } else {
            rel.to_string()
        };
        let resolved = handle.asset_resolver().get(lookup.clone()).or_else(|| {
            if !rel.starts_with("assets/") && !rel.contains('.') {
                handle.asset_resolver().get("index.html".to_string())
            } else {
                None
            }
        });
        if let Some(asset) = resolved {
            let mime = if asset.mime_type.is_empty() {
                mime_for_path(Path::new(&lookup))
            } else {
                asset.mime_type.as_str()
            };
            write_bytes_response(stream, "200 OK", mime, cache, &asset.bytes, head_only);
            return true;
        }
    }

    false
}

fn handle_sse_stream(mut stream: TcpStream) {
    let headers = "HTTP/1.1 200 OK\r\n\
        Content-Type: text/event-stream; charset=utf-8\r\n\
        Cache-Control: no-cache, no-transform\r\n\
        Connection: keep-alive\r\n\
        X-Accel-Buffering: no\r\n\r\n\
        : connected\n\n";

    if stream.write_all(headers.as_bytes()).is_err() || stream.flush().is_err() {
        return;
    }

    let (tx, rx) = mpsc::channel::<String>();
    if let Ok(mut clients) = sse_clients().lock() {
        clients.push(tx);
    }

    loop {
        match rx.recv_timeout(Duration::from_secs(15)) {
            Ok(frame) => {
                if stream.write_all(frame.as_bytes()).is_err() || stream.flush().is_err() {
                    break;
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

fn dispatch_command(cmd: &str, args: Value, ctx: &BridgeContext) -> Result<Value, String> {
    match cmd {
        "scan_environment" => to_json(tauri::async_runtime::block_on(scan_environment())),
        "get_run_history" => to_json(tauri::async_runtime::block_on(get_run_history())),
        "read_run_log" => {
            let path = req_str(&args, &["path"])?;
            to_json(tauri::async_runtime::block_on(read_run_log(path)))
        }
        "read_bot_log" => {
            let game = req_str(&args, &["game"])?;
            to_json(tauri::async_runtime::block_on(read_bot_log(game)))
        }
        "read_screenshot_base64" => {
            let path = req_str(&args, &["path"])?;
            to_json(tauri::async_runtime::block_on(read_screenshot_base64(path)))
        }
        "capture_desktop_screen_base64" => {
            to_json(tauri::async_runtime::block_on(capture_desktop_screen_base64()))
        }
        "list_screenshots" => to_json(tauri::async_runtime::block_on(list_screenshots())),
        "open_automation_folder" => to_json(open_automation_folder()),
        "launch_bot_updater" => {
            let game = req_str(&args, &["game"])?;
            let method = opt_str(&args, &["method"]);
            let mirror = opt_str(&args, &["mirror"]);
            to_json(tauri::async_runtime::block_on(launch_bot_updater(
                game, method, mirror,
            )))
        }
        "launch_game" => {
            let game = req_str(&args, &["game"])?;
            to_json(tauri::async_runtime::block_on(launch_game(game)))
        }
        "check_bot_updates" => to_json(tauri::async_runtime::block_on(check_bot_updates())),
        "check_halcyon_update" => {
            let info = tauri::async_runtime::block_on(check_halcyon_update());
            serde_json::to_value(info).map_err(|e| format!("Serialization failed: {e}"))
        }
        "get_runner_status" => {
            let active = ctx.runner.active.lock().ok().and_then(|g| g.clone());
            serde_json::to_value(active).map_err(|e| format!("Serialization failed: {e}"))
        }
        "run_dailies" => {
            let game = req_str(&args, &["game"])?;
            to_json(start_run_internal(
                ctx.app.clone(),
                Arc::clone(&ctx.runner.active),
                game,
            ))
        }
        "stop_dailies" => to_json(stop_dailies_internal(
            ctx.app.as_ref(),
            &ctx.runner.active,
        )),
        "cleanup_processes" => to_json(tauri::async_runtime::block_on(cleanup_processes())),
        "get_schedule" => to_json(tauri::async_runtime::block_on(get_schedule())),
        "set_schedule" => {
            let mode = req_str(&args, &["mode"])?;
            let time = req_str(&args, &["time"])?;
            to_json(tauri::async_runtime::block_on(set_schedule(mode, time)))
        }
        "get_bot_config" => {
            let game = req_str(&args, &["game"])?;
            tauri::async_runtime::block_on(get_bot_config(game))
        }
        "save_bot_config" => {
            let game = req_str(&args, &["game"])?;
            let settings = args
                .get("settings")
                .cloned()
                .ok_or_else(|| "Missing required argument: settings".to_string())?;
            to_json(tauri::async_runtime::block_on(save_bot_config(
                game, settings,
            )))
        }
        "get_autostart_status" => to_json(tauri::async_runtime::block_on(get_autostart_status())),
        "set_autostart" => {
            let enabled = req_bool(&args, &["enabled"])?;
            to_json(tauri::async_runtime::block_on(set_autostart(enabled)))
        }
        "get_game_display_lang" => {
            let game = req_str(&args, &["game"])?;
            to_json(tauri::async_runtime::block_on(get_game_display_lang(game)))
        }
        "save_game_display_lang" => {
            let raw = args
                .get("settings")
                .cloned()
                .ok_or_else(|| "Missing required argument: settings".to_string())?;
            let settings = serde_json::from_value(raw)
                .map_err(|e| format!("Invalid display/lang settings: {e}"))?;
            to_json(tauri::async_runtime::block_on(save_game_display_lang(
                settings,
            )))
        }
        "get_full_game_settings" => {
            let game = req_str(&args, &["game"])?;
            to_json(tauri::async_runtime::block_on(get_full_game_settings(game)))
        }
        "save_full_game_settings" => {
            let raw = args
                .get("settings")
                .cloned()
                .ok_or_else(|| "Missing required argument: settings".to_string())?;
            let settings = serde_json::from_value(raw)
                .map_err(|e| format!("Invalid full game settings: {e}"))?;
            to_json(tauri::async_runtime::block_on(save_full_game_settings(
                settings,
            )))
        }
        "get_hoyolab_status" => to_json(tauri::async_runtime::block_on(get_hoyolab_status())),
        "save_hoyolab_cookie" => {
            let cookie = req_str(&args, &["cookie"])?;
            to_json(tauri::async_runtime::block_on(save_hoyolab_cookie(cookie)))
        }
        "set_hoyolab_account" => {
            let game = req_str(&args, &["game"])?;
            let uid = req_str(&args, &["uid"])?;
            to_json(tauri::async_runtime::block_on(set_hoyolab_account(
                game, uid,
            )))
        }
        "disconnect_hoyolab" => to_json(tauri::async_runtime::block_on(disconnect_hoyolab())),
        "fetch_hoyolab_notes" => to_json(tauri::async_runtime::block_on(fetch_hoyolab_notes())),
        "get_hoyolab_checkin_status" => to_json(tauri::async_runtime::block_on(
            get_hoyolab_checkin_status(),
        )),
        "claim_hoyolab_checkin" => {
            let game = req_str(&args, &["game"])?;
            to_json(tauri::async_runtime::block_on(claim_hoyolab_checkin(game)))
        }
        "get_paths_config" => {
            let cfg = tauri::async_runtime::block_on(get_paths_config());
            serde_json::to_value(cfg).map_err(|e| format!("Serialization failed: {e}"))
        }
        "save_paths_config" => {
            let raw = args
                .get("config")
                .cloned()
                .ok_or_else(|| "Missing required argument: config".to_string())?;
            let cfg =
                serde_json::from_value(raw).map_err(|e| format!("Invalid paths config: {e}"))?;
            to_json(tauri::async_runtime::block_on(save_paths_config(cfg)))
        }
        "auto_detect_paths" => to_json(tauri::async_runtime::block_on(auto_detect_paths())),
        "check_system_dependencies" => {
            let rep = tauri::async_runtime::block_on(check_system_dependencies());
            serde_json::to_value(rep).map_err(|e| format!("Serialization failed: {e}"))
        }
        "install_dependency" => {
            let id = req_str(&args, &["id"])?;
            to_json(tauri::async_runtime::block_on(install_dependency(id)))
        }
        "get_endfield_status" => to_json(tauri::async_runtime::block_on(get_endfield_status())),
        "save_endfield_token" => {
            let token = req_str(&args, &["token"])?;
            to_json(tauri::async_runtime::block_on(save_endfield_token(token)))
        }
        "set_endfield_account" => {
            let role_id = req_str(&args, &["roleId", "role_id"])?;
            to_json(tauri::async_runtime::block_on(set_endfield_account(
                role_id,
            )))
        }
        "disconnect_endfield" => to_json(tauri::async_runtime::block_on(disconnect_endfield())),
        "fetch_endfield_notes" => to_json(tauri::async_runtime::block_on(fetch_endfield_notes())),
        "claim_endfield_attendance" => {
            to_json(tauri::async_runtime::block_on(claim_endfield_attendance()))
        }
        "get_nikke_status" => {
            let status = tauri::async_runtime::block_on(get_nikke_status());
            serde_json::to_value(status).map_err(|e| format!("Serialization failed: {e}"))
        }
        "save_nikke_cookie" => {
            let cookie = req_str(&args, &["cookie"])?;
            to_json(tauri::async_runtime::block_on(save_nikke_cookie(cookie)))
        }
        "disconnect_nikke" => to_json(tauri::async_runtime::block_on(disconnect_nikke())),
        "fetch_nikke_notes" => {
            let notes = tauri::async_runtime::block_on(fetch_nikke_notes());
            serde_json::to_value(notes).map_err(|e| format!("Serialization failed: {e}"))
        }
        "get_arknights_status" => {
            let status = tauri::async_runtime::block_on(get_arknights_status());
            serde_json::to_value(status).map_err(|e| format!("Serialization failed: {e}"))
        }
        "send_arknights_email_code" => {
            let email = req_str(&args, &["email"])?;
            let server = opt_str(&args, &["server"]);
            to_json(tauri::async_runtime::block_on(send_arknights_email_code(
                email, server,
            )))
        }
        "verify_arknights_email_code" => {
            let email = req_str(&args, &["email"])?;
            let code = req_str(&args, &["code"])?;
            let server = opt_str(&args, &["server"]);
            to_json(tauri::async_runtime::block_on(verify_arknights_email_code(
                email, code, server,
            )))
        }
        "save_arknights_token" => {
            let channel_uid = req_str(&args, &["channelUid", "channel_uid"])?;
            let token = req_str(&args, &["token"])?;
            let server = opt_str(&args, &["server"]);
            to_json(tauri::async_runtime::block_on(save_arknights_token(
                channel_uid,
                token,
                server,
            )))
        }
        "disconnect_arknights" => to_json(tauri::async_runtime::block_on(disconnect_arknights())),
        "fetch_arknights_notes" => {
            let notes = tauri::async_runtime::block_on(fetch_arknights_notes());
            serde_json::to_value(notes).map_err(|e| format!("Serialization failed: {e}"))
        }
        "get_webhook_config" => {
            let cfg = tauri::async_runtime::block_on(get_webhook_config());
            serde_json::to_value(cfg).map_err(|e| format!("Serialization failed: {e}"))
        }
        "save_webhook_config" => {
            let raw = args
                .get("config")
                .cloned()
                .ok_or_else(|| "Missing required argument: config".to_string())?;
            let cfg =
                serde_json::from_value(raw).map_err(|e| format!("Invalid webhook config: {e}"))?;
            to_json(tauri::async_runtime::block_on(save_webhook_config(cfg)))
        }
        "test_discord_webhook" => {
            let url = opt_str(&args, &["url"]);
            to_json(tauri::async_runtime::block_on(test_discord_webhook(url)))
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
            to_json(tauri::async_runtime::block_on(send_stamina_alert(
                game,
                resource_name,
                current,
                max,
                recovery_sec,
            )))
        }
        "fetch_hoyolab_endgame" => to_json(tauri::async_runtime::block_on(fetch_hoyolab_endgame())),
        "fetch_active_redeem_codes" => {
            to_json(tauri::async_runtime::block_on(fetch_active_redeem_codes()))
        }
        "redeem_hoyolab_code" => {
            let game = req_str(&args, &["game"])?;
            let code = req_str(&args, &["code"])?;
            to_json(tauri::async_runtime::block_on(redeem_hoyolab_code(
                game, code,
            )))
        }
        "get_pity_summary" => to_json(tauri::async_runtime::block_on(get_pity_summary())),
        "sync_pity_from_webcache" => {
            let game = req_str(&args, &["game"])?;
            to_json(tauri::async_runtime::block_on(sync_pity_from_webcache(game)))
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
            to_json(tauri::async_runtime::block_on(send_endgame_alert(
                game,
                mode_name,
                progress_label,
                hours_left,
            )))
        }
        "dry_run_routine" => {
            let raw = args
                .get("routine")
                .cloned()
                .ok_or_else(|| "Missing required argument: routine".to_string())?;
            let routine: RoutineDocument =
                serde_json::from_value(raw).map_err(|e| format!("Invalid routine payload: {e}"))?;
            to_json(tauri::async_runtime::block_on(dry_run_routine(routine)))
        }
        "export_halcyon_backup" => to_json(tauri::async_runtime::block_on(export_halcyon_backup())),
        "import_halcyon_backup" => {
            let json_str = req_str(&args, &["jsonStr", "json_str"])?;
            to_json(tauri::async_runtime::block_on(import_halcyon_backup(
                json_str,
            )))
        }
        "get_ui_state" => tauri::async_runtime::block_on(get_ui_state()),
        "save_ui_state" => {
            let state = args.get("state").cloned().unwrap_or(Value::Null);
            to_json(tauri::async_runtime::block_on(save_ui_state(state)))
        }
        "get_remote_access_status" => {
            let status = tauri::async_runtime::block_on(get_remote_access_status());
            serde_json::to_value(status).map_err(|e| format!("Serialization failed: {e}"))
        }
        "set_tailscale_serve" => {
            let enabled = req_bool(&args, &["enabled"])?;
            to_json(tauri::async_runtime::block_on(set_tailscale_serve(enabled)))
        }
        "list_routines" => to_json(tauri::async_runtime::block_on(list_routines())),
        "save_routine" => {
            let raw = args
                .get("routine")
                .cloned()
                .ok_or_else(|| "Missing required argument: routine".to_string())?;
            let routine: RoutineDocument =
                serde_json::from_value(raw).map_err(|e| format!("Invalid routine payload: {e}"))?;
            to_json(tauri::async_runtime::block_on(save_routine(routine)))
        }
        "delete_routine" => {
            let id = req_str(&args, &["id"])?;
            to_json(tauri::async_runtime::block_on(delete_routine(id)))
        }
        "get_routine_schedule" => {
            let routine_id = req_str(&args, &["routineId", "routine_id"])?;
            to_json(tauri::async_runtime::block_on(get_routine_schedule(
                routine_id,
            )))
        }
        "sync_routine_schedule" => {
            let routine_id = req_str(&args, &["routineId", "routine_id"])?;
            to_json(tauri::async_runtime::block_on(sync_routine_schedule(
                routine_id,
            )))
        }
        "run_routine" => {
            let routine_id = req_str(&args, &["routineId", "routine_id"])?;
            to_json(start_routine_internal(
                ctx.app.clone(),
                &ctx.routines,
                &ctx.runner,
                routine_id,
            ))
        }
        "stop_routine" => to_json(stop_routine_internal(&ctx.routines, &ctx.runner)),
        "get_active_routine" => {
            let active = ctx.routines.active.lock().ok().and_then(|g| g.clone());
            serde_json::to_value(active).map_err(|e| format!("Serialization failed: {e}"))
        }
        "recover_interrupted_overrides" => to_json(tauri::async_runtime::block_on(
            recover_interrupted_overrides_internal(&ctx.routines),
        )),
        "cancel_power_action" => to_json(cancel_power_action_internal(&ctx.routines)),
        "execute_power_action_now" => to_json(execute_power_action_now_internal(&ctx.routines)),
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
            to_json(tauri::async_runtime::block_on(set_discord_rpc_internal(
                &ctx.discord_rpc,
                enabled,
                client_id,
                details,
                activity_state,
                large_image,
                large_text,
                small_image,
                small_text,
            )))
        }
        "clear_discord_rpc" => to_json(tauri::async_runtime::block_on(
            clear_discord_rpc_internal(&ctx.discord_rpc),
        )),
        // Desktop-window-only commands safely no-op in browser mode
        "set_minimize_to_tray" | "set_window_size_preset" | "set_process_low_priority" => {
            Ok(Value::Null)
        }
        _ => Err(format!("Unknown Halcyon bridge command: {cmd}")),
    }
}

fn handle_client(stream: TcpStream, ctx: BridgeContext) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(30)));
    let Ok(read_stream) = stream.try_clone() else {
        return;
    };
    let mut reader = BufReader::new(read_stream);

    let req = match parse_http_request(&mut reader) {
        Ok(r) => r,
        Err(_) => return,
    };

    // Drop the buffered reader and clear timeouts before SSE or long command responses
    drop(reader);
    let _ = stream.set_read_timeout(None);

    let mut stream = stream;

    if req.method == "OPTIONS" {
        let resp = "HTTP/1.1 204 No Content\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        let _ = stream.write_all(resp.as_bytes());
        return;
    }

    if req.method == "GET" && req.path == "/api/health" {
        write_json_response(
            &mut stream,
            "200 OK",
            &json!({
                "ok": true,
                "mode": if ctx.app.is_some() { "desktop-embedded" } else { "headless-bridge" }
            }),
        );
        return;
    }

    if req.method == "GET" && req.path == "/api/events" {
        handle_sse_stream(stream);
        return;
    }

    if (req.method == "GET" || req.method == "HEAD") && !req.path.starts_with("/api/") {
        if serve_static_asset(&mut stream, &req.path, req.method == "HEAD", ctx.app.as_ref()) {
            return;
        }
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
                        );
                        return;
                    }
                }
            };

            match dispatch_command(cmd, args, &ctx) {
                Ok(data) => {
                    write_json_response(
                        &mut stream,
                        "200 OK",
                        &json!({ "ok": true, "data": data }),
                    );
                }
                Err(err) => {
                    write_json_response(
                        &mut stream,
                        "200 OK",
                        &json!({ "ok": false, "error": err }),
                    );
                }
            }
            return;
        }
    }

    write_json_response(
        &mut stream,
        "404 Not Found",
        &json!({ "ok": false, "error": format!("Not found: {} {}", req.method, req.path) }),
    );
}

fn serve_loop(listener: TcpListener, ctx: BridgeContext) {
    for incoming in listener.incoming() {
        let Ok(stream) = incoming else {
            continue;
        };
        let ctx_clone = ctx.clone();
        thread::spawn(move || {
            handle_client(stream, ctx_clone);
        });
    }
}

/// Spawn the local loopback HTTP/SSE bridge alongside the normal Tauri GUI app.
/// If port 1422 is already bound (e.g. headless bridge already running), this is a silent no-op.
pub fn spawn_for_app(
    app: AppHandle,
    runner: RunnerState,
    routines: RoutineState,
    discord_rpc: DiscordRpcState,
) {
    thread::spawn(move || {
        let Ok(listener) = TcpListener::bind(BRIDGE_ADDR) else {
            return;
        };
        let ctx = BridgeContext {
            app: Some(app),
            runner,
            routines,
            discord_rpc,
        };
        serve_loop(listener, ctx);
    });
}

/// Run the standalone headless HTTP/SSE bridge without initializing WebView2.
/// Invoked via `halcyon.exe --headless-bridge`.
pub fn run_headless_server() {
    let runner = RunnerState::default();
    let routines = RoutineState::default();
    let discord_rpc = DiscordRpcState::default();
    recover_on_startup(&routines);

    let listener = match TcpListener::bind(BRIDGE_ADDR) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("[Halcyon Bridge] Failed to bind {BRIDGE_ADDR}: {e}");
            std::process::exit(1);
        }
    };

    println!("[Halcyon Bridge] Listening on http://{BRIDGE_ADDR} (loopback-only)");
    let ctx = BridgeContext {
        app: None,
        runner,
        routines,
        discord_rpc,
    };
    serve_loop(listener, ctx);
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
        assert_eq!(req.body, br#"{"game":"All"}"#);
    }

    #[test]
    fn formats_sse_frame_correctly() {
        let frame = format_sse_frame("runner:log", r#"{"line":"ok"}"#);
        assert_eq!(frame, "event: runner:log\ndata: {\"line\":\"ok\"}\n\n");
    }
}
