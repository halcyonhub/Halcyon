use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, OnceLock};
use std::thread;
use std::time::Duration;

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
    fetch_hoyolab_endgame_sync, fetch_hoyolab_notes_sync, get_hoyolab_checkin_status_sync,
    get_hoyolab_status_sync, redeem_hoyolab_code_sync, save_hoyolab_cookie_sync,
    set_hoyolab_account_sync,
};
use crate::morimens_api::{
    disconnect_morimens_sync, fetch_morimens_profile_sync, get_morimens_status_sync,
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
    set_schedule_sync, start_run_internal, stop_dailies_internal,
};
use crate::setup_manager::{
    auto_detect_paths_sync, check_system_dependencies_sync, export_halcyon_backup_sync,
    export_halcyon_backup_to_file_sync, import_halcyon_backup_sync, install_dependency_sync,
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
const MAX_BODY_BYTES: usize = 8 * 1024 * 1024; // 8 MiB
const INITIAL_BODY_PREALLOC_CAP: usize = 64 * 1024; // 64 KiB
const MAX_HTTP_WORKERS: usize = 64;
const MAX_SSE_CLIENTS: usize = 16;
const WRITE_TIMEOUT: Duration = Duration::from_secs(5);

static WEB_DIST_DIR_CACHE: OnceLock<Option<PathBuf>> = OnceLock::new();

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
    active_workers: Arc<AtomicUsize>,
    active_sse: Arc<AtomicUsize>,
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

    let parts: Vec<&str> = request_line
        .trim_end_matches(['\r', '\n'])
        .split_whitespace()
        .collect();
    if parts.len() < 2 {
        return Err("Malformed HTTP request line".to_string());
    }
    let method = parts[0].to_uppercase();
    let raw_target = parts[1];
    let path = raw_target
        .split('?')
        .next()
        .unwrap_or(raw_target)
        .to_string();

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
                if canon.starts_with(dist_root) {
                    if let Ok(bytes) = fs::read(&canon) {
                        let mime = mime_for_path(&canon);
                        write_bytes_response(stream, "200 OK", mime, cache, &bytes, head_only);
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
            write_bytes_response(stream, "200 OK", mime, cache, &bytes, head_only);
            return true;
        }
    }

    false
}

fn handle_sse_stream(mut stream: TcpStream, rx: EventSubscription) {
    let _ = stream.set_write_timeout(Some(WRITE_TIMEOUT));
    let headers = "HTTP/1.1 200 OK\r\n\
        Content-Type: text/event-stream; charset=utf-8\r\n\
        Cache-Control: no-cache, no-transform\r\n\
        Connection: keep-alive\r\n\
        X-Accel-Buffering: no\r\n\r\n\
        : connected\n\n";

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
        "install_halcyon_update" => to_json(install_halcyon_update_sync(Some(&ctx.core.events))),
        "get_runner_status" => val_json(get_runner_status_sync(&ctx.core.runner)),
        "run_dailies" => {
            let game = req_str(&args, &["game"])?;
            let hide_bot_windows = ctx.core.ui_state.get().prefs.hide_bot_windows;
            to_json(start_run_internal(
                ctx.core.events.clone(),
                Arc::clone(&ctx.core.runner.active),
                game,
                hide_bot_windows,
            ))
        }
        "stop_dailies" => to_json(stop_dailies_internal(
            &ctx.core.events,
            &ctx.core.runner.active,
        )),
        "cleanup_processes" => to_json(cleanup_processes_sync()),
        "get_schedule" => val_json(get_schedule_sync()),
        "set_schedule" => {
            let mode = req_str(&args, &["mode"])?;
            let time = req_str(&args, &["time"])?;
            to_json(set_schedule_sync(mode, time))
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
        "fetch_hoyolab_notes" => val_json(fetch_hoyolab_notes_sync()),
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
        "fetch_morimens_profile" => val_json(fetch_morimens_profile_sync()),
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
        "fetch_hoyolab_endgame" => val_json(fetch_hoyolab_endgame_sync()),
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
            to_json(import_halcyon_backup_sync(json_str))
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
                &ctx.core.routines,
                &ctx.core.runner,
                ctx.core.ui_state.clone(),
                routine_id,
            ))
        }
        "stop_routine" => to_json(stop_routine_internal(&ctx.core.routines, &ctx.core.runner)),
        "get_active_routine" => val_json(get_active_routine_sync(&ctx.core.routines)),
        "recover_interrupted_overrides" => {
            to_json(recover_interrupted_overrides_sync(&ctx.core.routines))
        }
        "cancel_power_action" => to_json(cancel_power_action_internal(&ctx.core.routines)),
        "execute_power_action_now" => to_json(execute_power_action_now_internal(&ctx.core.routines)),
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
                "mode": if ctx.desktop_embedded { "desktop-embedded" } else { "headless-bridge" }
            }),
        );
        return;
    }

    if req.method == "GET" && req.path == "/api/events" {
        let Some(_sse_guard) = try_acquire_slot(&ctx.active_sse, MAX_SSE_CLIENTS) else {
            write_json_response(
                &mut stream,
                "503 Service Unavailable",
                &json!({ "ok": false, "error": "Too many concurrent SSE connections" }),
            );
            return;
        };
        let rx = ctx.core.events.subscribe();
        handle_sse_stream(stream, rx);
        return;
    }

    if (req.method == "GET" || req.method == "HEAD") && !req.path.starts_with("/api/") {
        if serve_static_asset(
            &mut stream,
            &req.path,
            req.method == "HEAD",
            ctx.asset_resolver.as_ref(),
        ) {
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
        let Ok(mut stream) = incoming else {
            continue;
        };
        let Some(worker_guard) = try_acquire_slot(&ctx.active_workers, MAX_HTTP_WORKERS) else {
            let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
            write_json_response(
                &mut stream,
                "503 Service Unavailable",
                &json!({ "ok": false, "error": "Halcyon bridge busy — try again shortly" }),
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

/// Spawn the local loopback HTTP/SSE bridge alongside a desktop GUI app (Tauri or GPUI).
/// If port 1422 is already bound (e.g. headless bridge already running), this is a silent no-op.
pub fn spawn_for_app(core: CoreServices, asset_resolver: Option<AssetResolverFn>) {
    thread::spawn(move || {
        let Ok(listener) = TcpListener::bind(BRIDGE_ADDR) else {
            return;
        };
        let ctx = BridgeContext {
            core,
            asset_resolver,
            desktop_embedded: true,
            active_workers: Arc::new(AtomicUsize::new(0)),
            active_sse: Arc::new(AtomicUsize::new(0)),
        };
        serve_loop(listener, ctx);
    });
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
    let ctx = BridgeContext {
        core,
        asset_resolver: None,
        desktop_embedded: false,
        active_workers: Arc::new(AtomicUsize::new(0)),
        active_sse: Arc::new(AtomicUsize::new(0)),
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
