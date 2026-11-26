use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use tauri::{AppHandle, Emitter, State};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub const AUTOMATION_ROOT: &str = r"C:\Automation";
pub const RUNNER_SCRIPT: &str = r"C:\Automation\run_gacha_dailies.ps1";
pub const LOGS_DIR: &str = r"C:\Automation\logs";
pub const SCREENSHOTS_DIR: &str = r"C:\Automation\screenshots";
pub const TASK_NAME: &str = "HermesGachaDailies";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActiveRun {
    pub pid: u32,
    pub game: String,
    pub started_at: String,
}

#[derive(Default)]
pub struct RunnerState {
    pub active: Arc<Mutex<Option<ActiveRun>>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameProbe {
    pub id: String,
    pub display_name: String,
    pub bot_name: String,
    pub game_exe: String,
    pub game_detected: bool,
    pub bot_exe: String,
    pub bot_detected: bool,
    pub latest_screenshot: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnvironmentScan {
    pub automation_root: String,
    pub runner_script_found: bool,
    pub games: Vec<GameProbe>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameRunResult {
    pub game: String,
    pub display_name: Option<String>,
    pub status: String,
    pub exit_code: Option<i32>,
    pub duration_sec: Option<f64>,
    pub screenshot_path: Option<String>,
    pub cleaned_procs: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RunRecord {
    pub mode: Option<String>,
    pub timestamp: Option<String>,
    pub exit_code: Option<i32>,
    #[serde(default)]
    pub results: Vec<GameRunResult>,
    #[serde(default)]
    pub log_file: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RunHistoryResponse {
    pub latest: Option<RunRecord>,
    pub runs: Vec<RunRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RunnerLogEvent {
    pub line: String,
    pub stream: String,
    pub game: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RunnerStateEvent {
    pub running: bool,
    pub game: Option<String>,
    pub exit_code: Option<i32>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScheduleInfo {
    pub exists: bool,
    pub mode: String,
    pub time: String,
    pub state: String,
    pub next_run: Option<String>,
}

fn hidden_cmd(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn resolve_pwsh() -> &'static str {
    // Prefer pwsh if available on PATH, else fall back to Windows PowerShell
    if hidden_cmd("pwsh.exe")
        .arg("-Version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok()
    {
        "pwsh.exe"
    } else {
        "powershell.exe"
    }
}

fn now_iso_like() -> String {
    let out = hidden_cmd("powershell.exe")
        .args(["-NoProfile", "-Command", "(Get-Date).ToString('o')"])
        .output();
    match out {
        Ok(o) if o.status.success() => String::from_utf8_lossy(&o.stdout).trim().to_string(),
        _ => "now".to_string(),
    }
}

#[tauri::command]
pub async fn scan_environment() -> Result<EnvironmentScan, String> {
    tauri::async_runtime::spawn_blocking(scan_environment_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

fn scan_environment_sync() -> EnvironmentScan {
    let defs = [
        (
            "GenshinImpact",
            "Genshin Impact",
            "BetterGI",
            r"D:\Collapse\GIGlb\Genshin Impact game\GenshinImpact.exe",
            r"C:\Automation\bots\BetterGI\BetterGI\BetterGI.exe",
            r"C:\Automation\screenshots\latest_GenshinImpact.png",
        ),
        (
            "StarRail",
            "Honkai: Star Rail",
            "March7thAssistant",
            r"D:\Collapse\SRGlb\Games\StarRail.exe",
            r"C:\Automation\bots\run_hsr_dailies.cmd",
            r"C:\Automation\screenshots\latest_StarRail.png",
        ),
        (
            "ZenlessZoneZero",
            "Zenless Zone Zero",
            "OneDragon",
            r"D:\Collapse\ZZZGlb\ZenlessZoneZero Game\ZenlessZoneZero.exe",
            r"C:\Automation\bots\run_zzz_onedragon.cmd",
            r"C:\Automation\screenshots\latest_ZenlessZoneZero.png",
        ),
    ];

    let games = defs
        .into_iter()
        .map(
            |(id, display_name, bot_name, game_exe, bot_exe, latest_shot)| GameProbe {
                id: id.to_string(),
                display_name: display_name.to_string(),
                bot_name: bot_name.to_string(),
                game_exe: game_exe.to_string(),
                game_detected: Path::new(game_exe).exists(),
                bot_exe: bot_exe.to_string(),
                bot_detected: Path::new(bot_exe).exists(),
                latest_screenshot: if Path::new(latest_shot).exists() {
                    Some(latest_shot.to_string())
                } else {
                    None
                },
            },
        )
        .collect();

    EnvironmentScan {
        automation_root: AUTOMATION_ROOT.to_string(),
        runner_script_found: Path::new(RUNNER_SCRIPT).exists(),
        games,
    }
}

fn parse_run_file(path: &Path) -> Option<RunRecord> {
    let raw = fs::read_to_string(path).ok()?;
    let trimmed = raw.trim_start_matches('\u{feff}');
    let mut rec = serde_json::from_str::<RunRecord>(trimmed).ok()?;
    rec.log_file = Some(path.to_string_lossy().to_string());
    Some(rec)
}

#[tauri::command]
pub async fn get_run_history() -> Result<RunHistoryResponse, String> {
    tauri::async_runtime::spawn_blocking(get_run_history_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

fn get_run_history_sync() -> RunHistoryResponse {
    let latest_path = Path::new(LOGS_DIR).join("latest.json");
    let latest = parse_run_file(&latest_path);

    let mut run_files: Vec<PathBuf> = fs::read_dir(LOGS_DIR)
        .ok()
        .into_iter()
        .flatten()
        .filter_map(|entry| {
            let p = entry.ok()?.path();
            let name = p.file_name()?.to_str()?;
            if name.starts_with("run_") && name.ends_with(".json") {
                Some(p)
            } else {
                None
            }
        })
        .collect();

    // Sort newest first by filename (run_YYYYMMDD_HHMMSS.json)
    run_files.sort_by(|a, b| b.file_name().cmp(&a.file_name()));

    let runs = run_files
        .into_iter()
        .take(15)
        .filter_map(|p| parse_run_file(&p))
        .collect();

    RunHistoryResponse { latest, runs }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LogFileContent {
    pub path: String,
    pub content: String,
}

fn read_tail_lines(path: &Path, max_lines: usize) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| format!("Failed to read log file: {e}"))?;
    let text = String::from_utf8_lossy(&bytes);
    let lines: Vec<&str> = text.lines().collect();
    let start = lines.len().saturating_sub(max_lines);
    Ok(lines[start..].join("\n"))
}

#[tauri::command]
pub async fn read_run_log(path: String) -> Result<LogFileContent, String> {
    tauri::async_runtime::spawn_blocking(move || read_run_log_sync(path))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

fn read_run_log_sync(path: String) -> Result<LogFileContent, String> {
    let target = PathBuf::from(&path);
    if !target.exists() {
        return Err("Log file not found".to_string());
    }
    let normalized = path.to_lowercase();
    if !normalized.starts_with(&LOGS_DIR.to_lowercase()) {
        return Err("Path outside logs directory".to_string());
    }
    let content = fs::read_to_string(&target).map_err(|e| format!("Failed to read log: {e}"))?;
    Ok(LogFileContent {
        path,
        content: content.trim_start_matches('\u{feff}').to_string(),
    })
}

#[tauri::command]
pub async fn read_bot_log(game: String) -> Result<LogFileContent, String> {
    tauri::async_runtime::spawn_blocking(move || read_bot_log_sync(game))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

fn read_bot_log_sync(game: String) -> Result<LogFileContent, String> {
    let target: PathBuf = match game.as_str() {
        "GenshinImpact" => {
            let dir = Path::new(r"C:\Automation\bots\BetterGI\BetterGI\log");
            let mut files: Vec<PathBuf> = fs::read_dir(dir)
                .map_err(|_| "BetterGI log folder not found".to_string())?
                .filter_map(|e| {
                    let p = e.ok()?.path();
                    if p.extension().and_then(|s| s.to_str()) == Some("log") {
                        Some(p)
                    } else {
                        None
                    }
                })
                .collect();
            files.sort_by(|a, b| b.file_name().cmp(&a.file_name()));
            files
                .into_iter()
                .next()
                .ok_or_else(|| "No BetterGI log files found".to_string())?
        }
        "StarRail" => {
            let dir = Path::new(r"C:\Automation\bots\March7thAssistant\March7thAssistant_full\logs");
            let mut files: Vec<PathBuf> = fs::read_dir(dir)
                .map_err(|_| "March7thAssistant logs folder not found".to_string())?
                .filter_map(|e| {
                    let p = e.ok()?.path();
                    if p.extension().and_then(|s| s.to_str()) == Some("log") {
                        Some(p)
                    } else {
                        None
                    }
                })
                .collect();
            files.sort_by(|a, b| b.file_name().cmp(&a.file_name()));
            files
                .into_iter()
                .next()
                .ok_or_else(|| "No March7thAssistant log files found".to_string())?
        }
        "ZenlessZoneZero" => PathBuf::from(
            r"C:\Automation\bots\OneDragon-Env\ZenlessZoneZero-OneDragon-v2.6.1-Full-Environment\.log\log.txt",
        ),
        _ => return Err(format!("Unknown game: {game}")),
    };

    if !target.exists() {
        return Err(format!("Bot log not found at {}", target.display()));
    }

    let content = read_tail_lines(&target, 300)?;
    Ok(LogFileContent {
        path: target.to_string_lossy().to_string(),
        content,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScreenshotEntry {
    pub path: String,
    pub filename: String,
    pub game: String,
    pub timestamp_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BotUpdateInfo {
    pub id: String,
    pub game_name: String,
    pub bot_name: String,
    pub repo: String,
    pub installed_version: Option<String>,
    pub latest_version: Option<String>,
    pub update_available: bool,
    pub release_url: String,
    pub published_at: Option<String>,
    pub notes: Option<String>,
    pub notes_en: Option<String>,
    pub error: Option<String>,
}

#[tauri::command]
pub fn open_automation_folder() -> Result<(), String> {
    if !Path::new(AUTOMATION_ROOT).exists() {
        return Err(format!("Folder not found: {AUTOMATION_ROOT}"));
    }
    Command::new("explorer.exe")
        .arg(AUTOMATION_ROOT)
        .spawn()
        .map_err(|e| format!("Failed to open folder: {e}"))?;
    Ok(())
}

#[tauri::command]
pub fn launch_bot_updater(game: String) -> Result<String, String> {
    let (exe, workdir, label) = match game.as_str() {
        "GenshinImpact" => (
            r"C:\Automation\bots\BetterGI\BetterGI\BetterGI.update.exe",
            r"C:\Automation\bots\BetterGI\BetterGI",
            "BetterGI Updater",
        ),
        "StarRail" => (
            r"C:\Automation\bots\March7thAssistant\March7thAssistant_full\March7th Updater.exe",
            r"C:\Automation\bots\March7thAssistant\March7thAssistant_full",
            "March7th Updater",
        ),
        "ZenlessZoneZero" => (
            r"C:\Automation\bots\OneDragon-Env\ZenlessZoneZero-OneDragon-v2.6.1-Full-Environment\OneDragon-Launcher.exe",
            r"C:\Automation\bots\OneDragon-Env\ZenlessZoneZero-OneDragon-v2.6.1-Full-Environment",
            "OneDragon Launcher",
        ),
        _ => return Err(format!("Unknown game: {game}")),
    };

    if !Path::new(exe).exists() {
        return Err(format!("{label} not found at {exe}"));
    }

    // Use ShellExecute ("RunAs") via Start-Process so updaters with requireAdministrator
    // manifests (like March7th Updater.exe) prompt cleanly via UAC instead of failing with os error 740.
    // When Halcyon is already running elevated, this launches with no extra prompt.
    let ps = format!(
        "Start-Process -FilePath '{}' -WorkingDirectory '{}' -Verb RunAs",
        exe.replace('\'', "''"),
        workdir.replace('\'', "''")
    );
    hidden_cmd("powershell.exe")
        .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps])
        .spawn()
        .map_err(|e| format!("Failed to launch {label}: {e}"))?;

    Ok(format!("Launched {label}"))
}

fn format_shot_stamp(stem: &str, prefix: &str) -> String {
    let rest = stem.trim_start_matches(prefix);
    // Expected: YYYYMMDD_HHMMSS
    if rest.len() >= 15 && &rest[8..9] == "_" {
        let y = &rest[0..4];
        let m = &rest[4..6];
        let d = &rest[6..8];
        let hh = &rest[9..11];
        let mm = &rest[11..13];
        if y.chars().all(|c| c.is_ascii_digit()) && hh.chars().all(|c| c.is_ascii_digit()) {
            return format!("{y}-{m}-{d} {hh}:{mm}");
        }
    }
    rest.to_string()
}

#[tauri::command]
pub async fn list_screenshots() -> Result<Vec<ScreenshotEntry>, String> {
    tauri::async_runtime::spawn_blocking(list_screenshots_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

fn list_screenshots_sync() -> Vec<ScreenshotEntry> {
    let prefixes = [
        ("GenshinImpact_", "GenshinImpact"),
        ("StarRail_", "StarRail"),
        ("ZenlessZoneZero_", "ZenlessZoneZero"),
    ];

    let mut items: Vec<ScreenshotEntry> = fs::read_dir(SCREENSHOTS_DIR)
        .ok()
        .into_iter()
        .flatten()
        .filter_map(|entry| {
            let p = entry.ok()?.path();
            let filename = p.file_name()?.to_str()?.to_string();
            if !filename.to_lowercase().ends_with(".png") {
                return None;
            }
            for (prefix, game_id) in prefixes {
                if filename.starts_with(prefix) {
                    let stem = filename.trim_end_matches(".png");
                    return Some(ScreenshotEntry {
                        path: p.to_string_lossy().to_string(),
                        filename: filename.clone(),
                        game: game_id.to_string(),
                        timestamp_label: format_shot_stamp(stem, prefix),
                    });
                }
            }
            None
        })
        .collect();

    items.sort_by(|a, b| b.timestamp_label.cmp(&a.timestamp_label));
    items.truncate(36);
    items
}

fn normalize_ver(v: &str) -> String {
    v.trim().trim_start_matches('v').trim_start_matches('V').to_string()
}

fn probe_exe_version(path: &str) -> Option<String> {
    if !Path::new(path).exists() {
        return None;
    }
    let out = hidden_cmd("powershell.exe")
        .args([
            "-NoProfile",
            "-Command",
            &format!("(Get-Item -LiteralPath '{path}').VersionInfo.ProductVersion"),
        ])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let v = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if v.is_empty() {
        None
    } else {
        Some(v.split('+').next().unwrap_or(&v).to_string())
    }
}

fn detect_installed_version(game_id: &str) -> Option<String> {
    match game_id {
        "GenshinImpact" => probe_exe_version(r"C:\Automation\bots\BetterGI\BetterGI\BetterGI.exe"),
        "StarRail" => {
            let ver_file =
                Path::new(r"C:\Automation\bots\March7thAssistant\March7thAssistant_full\assets\config\version.txt");
            if let Ok(raw) = fs::read_to_string(ver_file) {
                let trimmed = raw.trim();
                if !trimmed.is_empty() {
                    return Some(trimmed.to_string());
                }
            }
            probe_exe_version(
                r"C:\Automation\bots\March7thAssistant\March7thAssistant_full\March7th Assistant.exe",
            )
        }
        "ZenlessZoneZero" => {
            let root = Path::new(r"C:\Automation\bots\OneDragon-Env");
            if let Ok(entries) = fs::read_dir(root) {
                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if let Some(pos) = name.find("-v") {
                        let tail = &name[pos + 1..];
                        let ver = tail.split('-').next().unwrap_or(tail);
                        if !ver.is_empty() {
                            return Some(ver.to_string());
                        }
                    }
                }
            }
            None
        }
        _ => None,
    }
}

#[derive(Deserialize)]
struct GhRelease {
    tag_name: Option<String>,
    html_url: Option<String>,
    published_at: Option<String>,
    body: Option<String>,
}

#[derive(Deserialize)]
struct MyMemoryResp {
    #[serde(rename = "responseData")]
    response_data: Option<MyMemoryData>,
    #[serde(rename = "responseStatus")]
    response_status: Option<serde_json::Value>,
}

#[derive(Deserialize)]
struct MyMemoryData {
    #[serde(rename = "translatedText")]
    translated_text: Option<String>,
}

fn has_cjk(text: &str) -> bool {
    text.chars().any(|c| ('\u{4E00}'..='\u{9FFF}').contains(&c))
}

fn translate_chunk_zh_en(chunk: &str) -> Option<String> {
    let out = hidden_cmd("curl.exe")
        .args([
            "-sSL",
            "--fail",
            "--max-time",
            "6",
            "-G",
            "https://api.mymemory.translated.net/get",
            "--data-urlencode",
            &format!("q={chunk}"),
            "--data-urlencode",
            "langpair=zh-CN|en",
        ])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let parsed = serde_json::from_str::<MyMemoryResp>(text.trim()).ok()?;
    let status_ok = match parsed.response_status {
        Some(serde_json::Value::Number(n)) => n.as_i64() == Some(200),
        Some(serde_json::Value::String(s)) => s == "200",
        _ => true,
    };
    if !status_ok {
        return None;
    }
    let translated = parsed.response_data?.translated_text?;
    if translated.trim().is_empty() || translated.contains("QUERY LENGTH LIMIT") {
        return None;
    }
    Some(translated)
}

fn translate_notes_to_en(notes: &str) -> Option<String> {
    if !has_cjk(notes) {
        return None;
    }
    // Group lines into <= 420-byte chunks (MyMemory free API limit is 500 bytes per query)
    let mut chunks: Vec<String> = Vec::new();
    let mut current = String::new();
    for line in notes.lines() {
        let trimmed = line.trim_end();
        if trimmed.is_empty() {
            if !current.is_empty() {
                current.push('\n');
            }
            continue;
        }
        // Keep each individual line under 400 bytes
        let safe_line: String = {
            let mut s = String::new();
            for ch in trimmed.chars() {
                if s.len() + ch.len_utf8() > 380 {
                    break;
                }
                s.push(ch);
            }
            s
        };
        if !current.is_empty() && current.len() + safe_line.len() + 1 > 420 {
            chunks.push(current);
            current = safe_line;
        } else {
            if !current.is_empty() {
                current.push('\n');
            }
            current.push_str(&safe_line);
        }
        if chunks.len() >= 2 {
            break;
        }
    }
    if !current.is_empty() && chunks.len() < 2 {
        chunks.push(current);
    }

    // Translate all chunks in parallel
    let handles: Vec<_> = chunks
        .into_iter()
        .map(|chunk| {
            thread::spawn(move || {
                if has_cjk(&chunk) {
                    translate_chunk_zh_en(&chunk).unwrap_or(chunk)
                } else {
                    chunk
                }
            })
        })
        .collect();

    let translated_parts: Vec<String> = handles
        .into_iter()
        .filter_map(|h| h.join().ok())
        .collect();

    if translated_parts.is_empty() {
        None
    } else {
        Some(translated_parts.join("\n"))
    }
}

#[tauri::command]
pub async fn check_bot_updates() -> Result<Vec<BotUpdateInfo>, String> {
    tauri::async_runtime::spawn_blocking(check_bot_updates_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

fn check_bot_updates_sync() -> Vec<BotUpdateInfo> {
    let bots = [
        (
            "GenshinImpact",
            "Genshin Impact",
            "BetterGI",
            "babalae/better-genshin-impact",
        ),
        (
            "StarRail",
            "Honkai: Star Rail",
            "March7thAssistant",
            "moesnow/March7thAssistant",
        ),
        (
            "ZenlessZoneZero",
            "Zenless Zone Zero",
            "OneDragon",
            "OneDragon-Anything/ZenlessZoneZero-OneDragon",
        ),
    ];

    // Run all 3 bot release checks + translations concurrently
    let handles: Vec<_> = bots
        .into_iter()
        .map(|(id, game_name, bot_name, repo)| {
            thread::spawn(move || {
                let installed_version = detect_installed_version(id);
                let default_url = format!("https://github.com/{repo}/releases");
                let api_url = format!("https://api.github.com/repos/{repo}/releases/latest");

                let out = hidden_cmd("curl.exe")
                    .args([
                        "-sSL",
                        "--fail",
                        "--max-time",
                        "8",
                        "-H",
                        "User-Agent: Halcyon-App",
                        "-H",
                        "Accept: application/vnd.github+json",
                        &api_url,
                    ])
                    .output();

                match out {
                    Ok(o) if o.status.success() => {
                        let text = String::from_utf8_lossy(&o.stdout);
                        if let Ok(rel) = serde_json::from_str::<GhRelease>(text.trim()) {
                            let latest = rel.tag_name;
                            let update_available = match (&installed_version, &latest) {
                                (Some(inst), Some(lat)) => {
                                    normalize_ver(inst) != normalize_ver(lat)
                                }
                                _ => false,
                            };
                            let notes = rel.body.map(|b| {
                                let trimmed = b.trim();
                                let truncated: String = trimmed.chars().take(650).collect();
                                if trimmed.chars().count() > 650 {
                                    format!("{truncated}…")
                                } else {
                                    truncated
                                }
                            });
                            let notes_en = notes.as_deref().and_then(translate_notes_to_en);
                            BotUpdateInfo {
                                id: id.to_string(),
                                game_name: game_name.to_string(),
                                bot_name: bot_name.to_string(),
                                repo: repo.to_string(),
                                installed_version,
                                latest_version: latest,
                                update_available,
                                release_url: rel.html_url.unwrap_or(default_url),
                                published_at: rel.published_at,
                                notes,
                                notes_en,
                                error: None,
                            }
                        } else {
                            BotUpdateInfo {
                                id: id.to_string(),
                                game_name: game_name.to_string(),
                                bot_name: bot_name.to_string(),
                                repo: repo.to_string(),
                                installed_version,
                                latest_version: None,
                                update_available: false,
                                release_url: default_url,
                                published_at: None,
                                notes: None,
                                notes_en: None,
                                error: Some("Could not parse GitHub release response".to_string()),
                            }
                        }
                    }
                    Ok(o) => BotUpdateInfo {
                        id: id.to_string(),
                        game_name: game_name.to_string(),
                        bot_name: bot_name.to_string(),
                        repo: repo.to_string(),
                        installed_version,
                        latest_version: None,
                        update_available: false,
                        release_url: default_url,
                        published_at: None,
                        notes: None,
                        notes_en: None,
                        error: Some(
                            String::from_utf8_lossy(&o.stderr)
                                .lines()
                                .next()
                                .unwrap_or("GitHub request failed")
                                .to_string(),
                        ),
                    },
                    Err(e) => BotUpdateInfo {
                        id: id.to_string(),
                        game_name: game_name.to_string(),
                        bot_name: bot_name.to_string(),
                        repo: repo.to_string(),
                        installed_version,
                        latest_version: None,
                        update_available: false,
                        release_url: default_url,
                        published_at: None,
                        notes: None,
                        notes_en: None,
                        error: Some(format!("Failed to check updates: {e}")),
                    },
                }
            })
        })
        .collect();

    handles
        .into_iter()
        .filter_map(|h| h.join().ok())
        .collect()
}

#[tauri::command]
pub async fn read_screenshot_base64(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || read_screenshot_base64_sync(path))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

fn read_screenshot_base64_sync(path: String) -> Result<String, String> {
    let target = PathBuf::from(&path);
    if !target.exists() {
        return Err("Screenshot file not found".to_string());
    }
    let normalized = path.to_lowercase();
    if !normalized.starts_with(&SCREENSHOTS_DIR.to_lowercase()) {
        return Err("Path outside screenshots directory".to_string());
    }
    let mime = if normalized.ends_with(".jpg") || normalized.ends_with(".jpeg") {
        "image/jpeg"
    } else if normalized.ends_with(".png") {
        "image/png"
    } else {
        return Err("Unsupported image format".to_string());
    };

    let bytes = fs::read(&target).map_err(|e| format!("Failed to read screenshot: {e}"))?;
    Ok(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

#[tauri::command]
pub fn get_runner_status(state: State<'_, RunnerState>) -> Option<ActiveRun> {
    state.active.lock().ok().and_then(|guard| guard.clone())
}

pub fn start_run_internal(
    app: AppHandle,
    active_arc: Arc<Mutex<Option<ActiveRun>>>,
    game: String,
) -> Result<ActiveRun, String> {
    let allowed = ["All", "GenshinImpact", "StarRail", "ZenlessZoneZero"];
    if !allowed.contains(&game.as_str()) {
        return Err(format!("Unsupported game target: {game}"));
    }
    if !Path::new(RUNNER_SCRIPT).exists() {
        return Err(format!("Runner script not found at {RUNNER_SCRIPT}"));
    }

    {
        let guard = active_arc.lock().map_err(|_| "State lock poisoned")?;
        if let Some(current) = guard.as_ref() {
            return Err(format!("A run is already active ({})", current.game));
        }
    }

    let pwsh = resolve_pwsh();
    let mut child = hidden_cmd(pwsh)
        .args([
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            RUNNER_SCRIPT,
            "-Game",
            &game,
        ])
        .current_dir(AUTOMATION_ROOT)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to launch runner: {e}"))?;

    let pid = child.id();
    let run_info = ActiveRun {
        pid,
        game: game.clone(),
        started_at: now_iso_like(),
    };

    {
        let mut guard = active_arc.lock().map_err(|_| "State lock poisoned")?;
        *guard = Some(run_info.clone());
    }

    let _ = app.emit(
        "runner:state",
        RunnerStateEvent {
            running: true,
            game: Some(game.clone()),
            exit_code: None,
            message: Some(format!("Started {game} dailies")),
        },
    );

    if let Some(stdout) = child.stdout.take() {
        let app_out = app.clone();
        let game_out = game.clone();
        thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines().map_while(Result::ok) {
                let _ = app_out.emit(
                    "runner:log",
                    RunnerLogEvent {
                        line,
                        stream: "stdout".to_string(),
                        game: game_out.clone(),
                    },
                );
            }
        });
    }

    if let Some(stderr) = child.stderr.take() {
        let app_err = app.clone();
        let game_err = game.clone();
        thread::spawn(move || {
            let reader = BufReader::new(stderr);
            for line in reader.lines().map_while(Result::ok) {
                let _ = app_err.emit(
                    "runner:log",
                    RunnerLogEvent {
                        line,
                        stream: "stderr".to_string(),
                        game: game_err.clone(),
                    },
                );
            }
        });
    }

    let app_wait = app.clone();
    let game_wait = game.clone();
    thread::spawn(move || {
        let exit_code = child.wait().ok().and_then(|s| s.code());
        if let Ok(mut guard) = active_arc.lock() {
            *guard = None;
        }
        let _ = app_wait.emit(
            "runner:state",
            RunnerStateEvent {
                running: false,
                game: Some(game_wait.clone()),
                exit_code,
                message: Some(match exit_code {
                    Some(0) => format!("{game_wait} dailies completed"),
                    Some(c) => format!("{game_wait} dailies exited with code {c}"),
                    None => format!("{game_wait} dailies stopped"),
                }),
            },
        );
    });

    Ok(run_info)
}

#[tauri::command]
pub fn run_dailies(
    app: AppHandle,
    state: State<'_, RunnerState>,
    game: String,
) -> Result<ActiveRun, String> {
    start_run_internal(app, Arc::clone(&state.active), game)
}

#[tauri::command]
pub fn stop_dailies(app: AppHandle, state: State<'_, RunnerState>) -> Result<(), String> {
    let active = {
        let mut guard = state.active.lock().map_err(|_| "State lock poisoned")?;
        guard.take()
    };

    if let Some(run) = active {
        #[cfg(windows)]
        {
            let _ = hidden_cmd("taskkill.exe")
                .args(["/PID", &run.pid.to_string(), "/T", "/F"])
                .output();
        }
        let _ = app.emit(
            "runner:state",
            RunnerStateEvent {
                running: false,
                game: Some(run.game),
                exit_code: None,
                message: Some("Run stopped by user".to_string()),
            },
        );
    }
    Ok(())
}

#[tauri::command]
pub async fn cleanup_processes() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(cleanup_processes_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

fn cleanup_processes_sync() -> Result<String, String> {
    if !Path::new(RUNNER_SCRIPT).exists() {
        return Err(format!("Runner script not found at {RUNNER_SCRIPT}"));
    }
    let pwsh = resolve_pwsh();
    let out = hidden_cmd(pwsh)
        .args([
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            RUNNER_SCRIPT,
            "-CleanupOnly",
        ])
        .current_dir(AUTOMATION_ROOT)
        .output()
        .map_err(|e| format!("Cleanup failed: {e}"))?;

    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

#[tauri::command]
pub async fn get_schedule() -> Result<ScheduleInfo, String> {
    tauri::async_runtime::spawn_blocking(get_schedule_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

fn get_schedule_sync() -> ScheduleInfo {
    let script = format!(
        r#"
$t = Get-ScheduledTask -TaskName '{TASK_NAME}' -ErrorAction SilentlyContinue
if (-not $t) {{
    [ordered]@{{ exists = $false; mode = 'manual'; time = '04:00'; state = 'Not registered'; next_run = $null }} | ConvertTo-Json -Compress
    exit 0
}}
$info = Get-ScheduledTaskInfo -TaskName '{TASK_NAME}' -ErrorAction SilentlyContinue
$enabledTrigger = $t.Triggers | Where-Object {{ $_.Enabled -eq $true }} | Select-Object -First 1
$mode = 'manual'
$time = '04:00'
if ($enabledTrigger) {{
    $cim = $enabledTrigger.CimClass.CimClassName
    if ($cim -eq 'MSFT_TaskDailyTrigger') {{
        $mode = 'daily'
        try {{ $time = ([datetime]$enabledTrigger.StartBoundary).ToString('HH:mm') }} catch {{ $time = '04:00' }}
    }} elseif ($cim -eq 'MSFT_TaskLogonTrigger') {{
        $mode = 'logon'
    }}
}}
$nextRun = $null
if ($info -and $info.NextRunTime -and $info.NextRunTime.Year -gt 2000) {{
    $nextRun = $info.NextRunTime.ToString('o')
}}
[ordered]@{{
    exists = $true
    mode = $mode
    time = $time
    state = [string]$t.State
    next_run = $nextRun
}} | ConvertTo-Json -Compress
"#
    );

    let out = hidden_cmd("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &script])
        .output();

    if let Ok(o) = out {
        if o.status.success() {
            let text = String::from_utf8_lossy(&o.stdout);
            if let Ok(parsed) = serde_json::from_str::<ScheduleInfo>(text.trim()) {
                return parsed;
            }
        }
    }

    ScheduleInfo {
        exists: false,
        mode: "manual".to_string(),
        time: "04:00".to_string(),
        state: "Unknown".to_string(),
        next_run: None,
    }
}

#[tauri::command]
pub async fn set_schedule(mode: String, time: String) -> Result<ScheduleInfo, String> {
    tauri::async_runtime::spawn_blocking(move || set_schedule_sync(mode, time))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

fn set_schedule_sync(mode: String, time: String) -> Result<ScheduleInfo, String> {
    let clean_mode = match mode.as_str() {
        "daily" | "logon" | "manual" => mode.as_str(),
        _ => return Err(format!("Invalid schedule mode: {mode}")),
    };

    // Validate HH:MM
    let clean_time = if time.len() == 5
        && time.as_bytes()[2] == b':'
        && time[0..2].chars().all(|c| c.is_ascii_digit())
        && time[3..5].chars().all(|c| c.is_ascii_digit())
    {
        time
    } else {
        "04:00".to_string()
    };

    let trigger_block = match clean_mode {
        "daily" => format!(r#"$trigger = New-ScheduledTaskTrigger -Daily -At '{clean_time}'"#),
        "logon" => r#"$trigger = New-ScheduledTaskTrigger -AtLogOn"#.to_string(),
        _ => r#"$trigger = New-ScheduledTaskTrigger -AtLogOn; $trigger.Enabled = $false"#.to_string(),
    };

    let script = format!(
        r#"
$ErrorActionPreference = 'Stop'
$user = "$env:USERDOMAIN\$env:USERNAME"
$pwsh = if (Get-Command pwsh.exe -ErrorAction SilentlyContinue) {{ 'pwsh.exe' }} else {{ 'powershell.exe' }}
$action = New-ScheduledTaskAction -Execute $pwsh -Argument '-NoProfile -ExecutionPolicy Bypass -File "{RUNNER_SCRIPT}" -Game All' -WorkingDirectory '{AUTOMATION_ROOT}'
{trigger_block}
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 4) -StartWhenAvailable
Register-ScheduledTask -TaskName '{TASK_NAME}' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force -Description 'Runs configured gacha dailies via Halcyon.' | Out-Null
"#
    );

    let out = hidden_cmd("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &script])
        .output()
        .map_err(|e| format!("Failed to update Windows Task Scheduler: {e}"))?;

    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if err.is_empty() {
            "Task Scheduler update requires administrator privileges".to_string()
        } else {
            err
        });
    }

    Ok(get_schedule_sync())
}
