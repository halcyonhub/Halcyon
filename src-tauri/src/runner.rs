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
pub const TASK_NAME: &str = "HalcyonGachaDailies";
const LEGACY_TASK_NAME: &str = "HermesGachaDailies";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActiveRun {
    pub pid: u32,
    pub game: String,
    pub started_at: String,
}

#[derive(Clone, Default)]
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

pub(crate) fn hidden_cmd(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

pub(crate) fn resolve_pwsh() -> &'static str {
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

pub(crate) fn now_iso_like() -> String {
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

pub(crate) fn scan_environment_sync() -> EnvironmentScan {
    let custom_paths = crate::setup_manager::load_paths_config_sync();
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
        (
            "Endfield",
            "Arknights: Endfield",
            "MaaEnd",
            r"D:\GRYPHLINK\games\EndField Game\Endfield.exe",
            r"C:\Automation\bots\MaaEnd\MaaEnd.exe",
            r"C:\Automation\screenshots\latest_Endfield.png",
        ),
        (
            "Arknights",
            "Arknights",
            "MAA",
            r"D:\YostarGames\Arknights_EN\Arknights.exe",
            r"C:\Automation\bots\MAA\MAA.exe",
            r"C:\Automation\screenshots\latest_Arknights.png",
        ),
        (
            "Nikke",
            "Goddess of Victory: NIKKE",
            "NIKKEAutoScript",
            r"D:\NIKKE\NIKKE\game\nikke.exe",
            r"C:\Automation\bots\NKAS\nkas.exe",
            r"C:\Automation\screenshots\latest_Nikke.png",
        ),
    ];

    let games = defs
        .into_iter()
        .map(|(id, display_name, bot_name, default_game_exe, default_bot_exe, latest_shot)| {
            let override_entry = custom_paths.games.get(id);
            let game_exe = override_entry
                .map(|o| o.game_exe.trim())
                .filter(|s| !s.is_empty())
                .unwrap_or(default_game_exe)
                .to_string();
            let custom_bot = override_entry
                .map(|o| o.bot_exe.trim())
                .filter(|s| !s.is_empty());
            let resolved_bot_exe = if let Some(cb) = custom_bot {
                if Path::new(cb).exists() {
                    cb.to_string()
                } else {
                    match id {
                        "Endfield" => find_maaend_exe()
                            .map(|p| p.to_string_lossy().to_string())
                            .unwrap_or_else(|| cb.to_string()),
                        "Nikke" => find_nkas_exe()
                            .map(|p| p.to_string_lossy().to_string())
                            .unwrap_or_else(|| cb.to_string()),
                        _ => cb.to_string(),
                    }
                }
            } else {
                match id {
                    "Endfield" => find_maaend_exe()
                        .map(|p| p.to_string_lossy().to_string())
                        .unwrap_or_else(|| default_bot_exe.to_string()),
                    "Nikke" => find_nkas_exe()
                        .map(|p| p.to_string_lossy().to_string())
                        .unwrap_or_else(|| default_bot_exe.to_string()),
                    _ => default_bot_exe.to_string(),
                }
            };
            GameProbe {
                id: id.to_string(),
                display_name: display_name.to_string(),
                bot_name: bot_name.to_string(),
                game_detected: Path::new(&game_exe).exists(),
                game_exe,
                bot_detected: Path::new(&resolved_bot_exe).exists(),
                bot_exe: resolved_bot_exe,
                latest_screenshot: if Path::new(latest_shot).exists() {
                    Some(latest_shot.to_string())
                } else {
                    None
                },
            }
        })
        .collect();

    EnvironmentScan {
        automation_root: custom_paths.automation_root,
        runner_script_found: Path::new(&custom_paths.runner_script).exists(),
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
        "Endfield" => {
            let candidates = [
                PathBuf::from(r"C:\Automation\bots\MaaEnd\debug\maa.log"),
                PathBuf::from(r"C:\Automation\bots\MaaEnd\logs\maa.log"),
            ];
            candidates
                .into_iter()
                .find(|p| p.exists())
                .unwrap_or_else(|| PathBuf::from(r"C:\Automation\bots\MaaEnd\debug\maa.log"))
        }
        "Arknights" => {
            let candidates = [
                PathBuf::from(r"C:\Automation\bots\MAA\debug\gui.log"),
                PathBuf::from(r"C:\Automation\bots\MAA\debug\asst.log"),
            ];
            candidates
                .into_iter()
                .find(|p| p.exists())
                .unwrap_or_else(|| PathBuf::from(r"C:\Automation\bots\MAA\debug\gui.log"))
        }
        "Nikke" => {
            let dir = find_nkas_root()
                .map(|r| r.join("log"))
                .unwrap_or_else(|| PathBuf::from(r"C:\Automation\bots\NKAS\log"));
            let mut files: Vec<PathBuf> = fs::read_dir(&dir)
                .ok()
                .into_iter()
                .flatten()
                .filter_map(|e| {
                    let p = e.ok()?.path();
                    if p.extension().and_then(|s| s.to_str()) == Some("txt")
                        || p.extension().and_then(|s| s.to_str()) == Some("log")
                    {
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
                .unwrap_or_else(|| dir.join("nkas.log"))
        }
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

fn find_seven_zip() -> Option<String> {
    let candidates = [
        r"C:\Program Files\7-Zip\7z.exe",
        r"C:\Program Files (x86)\7-Zip\7z.exe",
        r"C:\Automation\bots\March7thAssistant\March7thAssistant_full\assets\binary\7za.exe",
    ];
    for c in candidates {
        if Path::new(c).exists() {
            return Some(c.to_string());
        }
    }
    None
}

fn find_maaend_exe() -> Option<PathBuf> {
    let candidates = [
        r"C:\Automation\bots\run_endfield_dailies.cmd",
        r"C:\Automation\bots\MaaEnd\MaaEnd.exe",
        r"C:\Automation\bots\MaaEnd\MFAAvalonia.exe",
        r"C:\Automation\bots\MaaEnd\MaaPiCli.exe",
    ];
    for c in candidates {
        let p = PathBuf::from(c);
        if p.exists() {
            return Some(p);
        }
    }
    None
}

fn find_nkas_root() -> Option<PathBuf> {
    let base = PathBuf::from(r"C:\Automation\bots\NKAS");
    if !base.exists() {
        return None;
    }
    // Check if extracted directly or inside a single top-level NKAS_* folder
    for marker in ["nkas.exe", "gui.py", "nkas.py", "NKAS.exe", "launcher.bat", "nkas.bat"] {
        if base.join(marker).exists() {
            return Some(base);
        }
    }
    if let Ok(entries) = fs::read_dir(&base) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                for marker in ["nkas.exe", "gui.py", "nkas.py", "NKAS.exe", "launcher.bat", "nkas.bat"] {
                    if p.join(marker).exists() {
                        return Some(p);
                    }
                }
            }
        }
    }
    Some(base)
}

fn find_nkas_exe() -> Option<PathBuf> {
    let root = find_nkas_root()?;
    let candidates = [
        r"C:\Automation\bots\run_nikke_dailies.cmd".into(),
        root.join("nkas.exe"),
        root.join("NKAS.exe"),
        root.join("nkas-win-x64.exe"),
        root.join("launcher.bat"),
        root.join("nkas.bat"),
        root.join("gui.py"),
        root.join("nkas.py"),
    ];
    candidates.into_iter().find(|p| p.exists())
}

fn find_onedragon_dir() -> Option<PathBuf> {
    let root = Path::new(r"C:\Automation\bots\OneDragon-Env");
    if let Ok(entries) = fs::read_dir(root) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() && p.join(".git").exists() {
                return Some(p);
            }
        }
    }
    let fallback = PathBuf::from(
        r"C:\Automation\bots\OneDragon-Env\ZenlessZoneZero-OneDragon-v2.6.1-Full-Environment",
    );
    if fallback.exists() {
        Some(fallback)
    } else {
        None
    }
}

fn fetch_latest_release_json(repo: &str) -> Result<serde_json::Value, String> {
    let url = format!("https://api.github.com/repos/{repo}/releases/latest");
    let out = hidden_cmd("curl.exe")
        .args([
            "-sSL",
            "--fail",
            "--max-time",
            "15",
            "-H",
            "User-Agent: Halcyon-App",
            "-H",
            "Accept: application/vnd.github+json",
            &url,
        ])
        .output()
        .map_err(|e| format!("Failed to reach GitHub: {e}"))?;
    if !out.status.success() {
        return Err("Failed to fetch latest release from GitHub.".to_string());
    }
    serde_json::from_slice(&out.stdout)
        .map_err(|e| format!("Invalid GitHub release response: {e}"))
}

fn copy_dir_overlay(src: &Path, dst: &Path, skip_rel_prefixes: &[&str], root: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| format!("Failed to create {}: {e}", dst.display()))?;
    for entry in fs::read_dir(src).map_err(|e| format!("Failed to read {}: {e}", src.display()))? {
        let entry = entry.map_err(|e| format!("Failed to read entry: {e}"))?;
        let path = entry.path();
        let rel = path
            .strip_prefix(root)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");
        let rel_lower = rel.to_lowercase();
        if skip_rel_prefixes.iter().any(|p| {
            let pl = p.to_lowercase();
            rel_lower == pl || rel_lower.starts_with(&format!("{pl}/"))
        }) {
            continue;
        }
        let target = dst.join(entry.file_name());
        if path.is_dir() {
            copy_dir_overlay(&path, &target, skip_rel_prefixes, root)?;
        } else {
            let _ = fs::copy(&path, &target);
        }
    }
    Ok(())
}

fn apply_mirror_url(url: &str, mirror: Option<&str>) -> String {
    let Some(m) = mirror.map(|s| s.trim()).filter(|s| !s.is_empty() && *s != "github") else {
        return url.to_string();
    };
    if m == "ghproxy" {
        return format!("https://gh-proxy.com/{url}");
    }
    let prefix = m.trim_end_matches('/');
    format!("{prefix}/{url}")
}

fn update_from_7z_release(
    bot_name: &str,
    repo: &str,
    target_dir: &Path,
    process_name: &str,
    asset_matcher: impl Fn(&str) -> bool,
    skip_rel_prefixes: &[&str],
    mirror: Option<&str>,
) -> Result<String, String> {
    let seven_zip = find_seven_zip()
        .ok_or_else(|| "7-Zip not found. Install 7-Zip to enable silent updates.".to_string())?;
    let rel = fetch_latest_release_json(repo)?;
    let tag = rel
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or("latest")
        .to_string();

    let assets = rel
        .get("assets")
        .and_then(|v| v.as_array())
        .ok_or_else(|| format!("No downloadable release assets found for {bot_name}."))?;

    let asset = assets
        .iter()
        .find(|a| {
            a.get("name")
                .and_then(|n| n.as_str())
                .map(&asset_matcher)
                .unwrap_or(false)
        })
        .ok_or_else(|| format!("No compatible archive found in {bot_name} {tag} release."))?;

    let asset_name = asset
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("update.7z");
    let raw_download_url = asset
        .get("browser_download_url")
        .and_then(|v| v.as_str())
        .ok_or_else(|| format!("Missing download URL for {asset_name}."))?;
    let download_url = apply_mirror_url(raw_download_url, mirror);

    let tmp_root = std::env::temp_dir().join(format!(
        "halcyon_update_{}_{}",
        bot_name.to_lowercase(),
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&tmp_root);
    fs::create_dir_all(&tmp_root)
        .map_err(|e| format!("Failed to create temp update folder: {e}"))?;

    let archive_path = tmp_root.join(asset_name);
    let stage_dir = tmp_root.join("stage");

    let dl = hidden_cmd("curl.exe")
        .args([
            "-sSL",
            "--fail",
            "--max-time",
            "300",
            "-o",
            &archive_path.to_string_lossy(),
            &download_url,
        ])
        .output()
        .map_err(|e| format!("Failed to download {bot_name} update: {e}"))?;

    if !dl.status.success() {
        let _ = fs::remove_dir_all(&tmp_root);
        return Err(format!("Failed to download {asset_name} from release mirror."));
    }

    // Ensure the bot executable isn't locking files
    let _ = hidden_cmd("taskkill.exe")
        .args(["/IM", process_name, "/F"])
        .output();

    let extract = hidden_cmd(&seven_zip)
        .args([
            "x",
            "-y",
            &format!("-o{}", stage_dir.to_string_lossy()),
            &archive_path.to_string_lossy(),
        ])
        .output()
        .map_err(|e| format!("Failed to extract {asset_name}: {e}"))?;

    if !extract.status.success() {
        let _ = fs::remove_dir_all(&tmp_root);
        return Err(format!("Failed to extract {asset_name}."));
    }

    // Unwrap single top-level folder if archive contains one (e.g. BetterGI/ or March7thAssistant_full/)
    let mut copy_root = stage_dir.clone();
    if let Ok(mut entries) = fs::read_dir(&stage_dir) {
        if let Some(Ok(first)) = entries.next() {
            if entries.next().is_none() && first.path().is_dir() {
                copy_root = first.path();
            }
        }
    }

    let copy_res = copy_dir_overlay(&copy_root, target_dir, skip_rel_prefixes, &copy_root);
    let _ = fs::remove_dir_all(&tmp_root);
    copy_res?;

    Ok(format!("Updated {bot_name} silently to {tag}"))
}

pub(crate) fn update_bot_silent_pub(game: String, mirror: Option<String>) -> Result<String, String> {
    update_bot_silent_sync(game, mirror)
}

fn update_bot_silent_sync(game: String, mirror: Option<String>) -> Result<String, String> {
    let mirror_ref = mirror.as_deref();
    match game.as_str() {
        "ZenlessZoneZero" => {
            let dir = find_onedragon_dir()
                .ok_or_else(|| "OneDragon folder not found.".to_string())?;
            let dir_str = dir.to_string_lossy().to_string();

            // Fetch latest tags/branches silently (optionally via mirror URL)
            let remote_url = apply_mirror_url(
                "https://github.com/OneDragon-Anything/ZenlessZoneZero-OneDragon.git",
                mirror_ref,
            );
            let fetch = if mirror_ref.is_some() && mirror_ref != Some("github") {
                hidden_cmd("git")
                    .args(["-C", &dir_str, "fetch", "--tags", "--force", &remote_url])
                    .output()
            } else {
                hidden_cmd("git")
                    .args(["-C", &dir_str, "fetch", "--tags", "--force", "origin"])
                    .output()
            }
            .map_err(|e| format!("Failed to run git fetch for OneDragon: {e}"))?;
            if !fetch.status.success() {
                let err = String::from_utf8_lossy(&fetch.stderr).trim().to_string();
                return Err(format!("OneDragon git fetch failed: {err}"));
            }

            // Get latest release tag from GitHub (or fall back to latest git tag)
            let target_tag = fetch_latest_release_json("OneDragon-Anything/ZenlessZoneZero-OneDragon")
                .ok()
                .and_then(|v| v.get("tag_name").and_then(|t| t.as_str()).map(|s| s.to_string()))
                .or_else(|| {
                    let out = hidden_cmd("git")
                        .args(["-C", &dir_str, "describe", "--tags", "--abbrev=0", "origin/main"])
                        .output()
                        .ok()?;
                    if out.status.success() {
                        let t = String::from_utf8_lossy(&out.stdout).trim().to_string();
                        if !t.is_empty() {
                            return Some(t);
                        }
                    }
                    None
                })
                .unwrap_or_else(|| "origin/main".to_string());

            let checkout = hidden_cmd("git")
                .args(["-C", &dir_str, "checkout", "-f", &target_tag])
                .output()
                .map_err(|e| format!("Failed to checkout {target_tag}: {e}"))?;
            if !checkout.status.success() {
                let err = String::from_utf8_lossy(&checkout.stderr).trim().to_string();
                return Err(format!("OneDragon git checkout failed: {err}"));
            }

            Ok(format!("Updated OneDragon silently via git to {target_tag}"))
        }
        "StarRail" => {
            let target = Path::new(r"C:\Automation\bots\March7thAssistant\March7thAssistant_full");
            if !target.exists() {
                return Err("March7thAssistant folder not found.".to_string());
            }
            update_from_7z_release(
                "March7thAssistant",
                "moesnow/March7thAssistant",
                target,
                "March7th Assistant.exe",
                |name| name.eq_ignore_ascii_case("update.7z"),
                &["config.yaml", "logs"],
                mirror_ref,
            )
        }
        "GenshinImpact" => {
            let target = Path::new(r"C:\Automation\bots\BetterGI\BetterGI");
            if !target.exists() {
                return Err("BetterGI folder not found.".to_string());
            }
            update_from_7z_release(
                "BetterGI",
                "babalae/better-genshin-impact",
                target,
                "BetterGI.exe",
                |name| name.to_lowercase().ends_with(".7z"),
                &["User", "log"],
                mirror_ref,
            )
        }
        "Endfield" => {
            let target = Path::new(r"C:\Automation\bots\MaaEnd");
            if !target.exists() {
                fs::create_dir_all(target)
                    .map_err(|e| format!("Failed to create MaaEnd folder: {e}"))?;
            }
            update_from_7z_release(
                "MaaEnd",
                "MaaEnd/MaaEnd",
                target,
                "MaaEnd.exe",
                |name| {
                    let lower = name.to_lowercase();
                    lower.contains("win-x86_64") && (lower.ends_with(".zip") || lower.ends_with(".7z"))
                },
                &["config", "debug", "logs"],
                mirror_ref,
            )
        }
        "Arknights" => {
            let target = Path::new(r"C:\Automation\bots\MAA");
            if !target.exists() {
                fs::create_dir_all(target)
                    .map_err(|e| format!("Failed to create MAA folder: {e}"))?;
            }
            update_from_7z_release(
                "MAA",
                "MaaAssistantArknights/MaaAssistantArknights",
                target,
                "MAA.exe",
                |name| {
                    let lower = name.to_lowercase();
                    lower.starts_with("maa-") && lower.contains("win-x64") && lower.ends_with(".zip")
                },
                &["config", "debug", "cache"],
                mirror_ref,
            )
        }
        "Nikke" => {
            let target = find_nkas_root().unwrap_or_else(|| PathBuf::from(r"C:\Automation\bots\NKAS"));
            if !target.exists() {
                fs::create_dir_all(&target)
                    .map_err(|e| format!("Failed to create NKAS folder: {e}"))?;
            }
            update_from_7z_release(
                "NIKKEAutoScript",
                "megumiss/NIKKEAutoScript",
                &target,
                "nkas.exe",
                |name| {
                    let lower = name.to_lowercase();
                    lower.contains("full") && lower.ends_with(".7z")
                },
                &["config", "log"],
                mirror_ref,
            )
        }
        _ => Err(format!("Unknown game: {game}")),
    }
}

fn launch_bot_updater_gui_sync(game: String) -> Result<String, String> {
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
        "Endfield" => (
            r"C:\Automation\bots\MaaEnd\MaaEnd.exe",
            r"C:\Automation\bots\MaaEnd",
            "MaaEnd",
        ),
        "Arknights" => (
            r"C:\Automation\bots\MAA\MAA.Updater.exe",
            r"C:\Automation\bots\MAA",
            "MAA Updater",
        ),
        "Nikke" => (
            r"C:\Automation\bots\NKAS\nkas.exe",
            r"C:\Automation\bots\NKAS",
            "NIKKEAutoScript",
        ),
        _ => return Err(format!("Unknown game: {game}")),
    };

    if !Path::new(exe).exists() {
        return Err(format!("{label} not found at {exe}"));
    }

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

#[tauri::command]
pub async fn launch_bot_updater(
    game: String,
    method: Option<String>,
    mirror: Option<String>,
) -> Result<String, String> {
    let use_launcher = method.as_deref() == Some("launcher");
    tauri::async_runtime::spawn_blocking(move || {
        if use_launcher {
            launch_bot_updater_gui_sync(game)
        } else {
            update_bot_silent_sync(game, mirror)
        }
    })
    .await
    .map_err(|e| format!("Update task failed: {e}"))?
}

#[tauri::command]
pub async fn set_process_low_priority(low: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let pid = std::process::id();
        let prio = if low { "BelowNormal" } else { "Normal" };
        let cmd = format!(
            "try {{ (Get-Process -Id {pid}).PriorityClass = '{prio}' }} catch {{}}"
        );
        let _ = hidden_cmd("powershell.exe")
            .args(["-NoProfile", "-Command", &cmd])
            .output();
        Ok(())
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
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
        ("Endfield_", "Endfield"),
        ("Arknights_", "Arknights"),
        ("Nikke_", "Nikke"),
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
            if let Some(dir) = find_onedragon_dir() {
                if let Ok(out) = hidden_cmd("git")
                    .args([
                        "-C",
                        &dir.to_string_lossy(),
                        "describe",
                        "--tags",
                        "--abbrev=0",
                    ])
                    .output()
                {
                    if out.status.success() {
                        let tag = String::from_utf8_lossy(&out.stdout).trim().to_string();
                        if !tag.is_empty() {
                            return Some(tag);
                        }
                    }
                }
            }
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
        "Endfield" => {
            let iface = Path::new(r"C:\Automation\bots\MaaEnd\interface.json");
            if let Ok(raw) = fs::read_to_string(iface) {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if let Some(ver) = v.get("version").and_then(|x| x.as_str()) {
                        let t = ver.trim();
                        if !t.is_empty() && !t.contains("114514") {
                            return Some(t.to_string());
                        }
                    }
                }
            }
            probe_exe_version(r"C:\Automation\bots\MaaEnd\MaaEnd.exe")
        }
        "Arknights" => {
            let ver_file = Path::new(r"C:\Automation\bots\MAA\resource\version.json");
            if let Ok(raw) = fs::read_to_string(ver_file) {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if let Some(ver) = v.get("version").and_then(|x| x.as_str()) {
                        let t = ver.trim();
                        if !t.is_empty() {
                            return Some(t.to_string());
                        }
                    }
                }
            }
            probe_exe_version(r"C:\Automation\bots\MAA\MAA.exe")
        }
        "Nikke" => {
            if let Some(root) = find_nkas_root() {
                if let Ok(out) = hidden_cmd("git")
                    .args(["-C", &root.to_string_lossy(), "describe", "--tags", "--abbrev=0"])
                    .output()
                {
                    if out.status.success() {
                        let tag = String::from_utf8_lossy(&out.stdout).trim().to_string();
                        if !tag.is_empty() {
                            return Some(tag);
                        }
                    }
                }
                for cand in [root.join("version.txt"), root.join("VERSION")] {
                    if let Ok(raw) = fs::read_to_string(&cand) {
                        let t = raw.trim();
                        if !t.is_empty() {
                            return Some(t.to_string());
                        }
                    }
                }
                if find_nkas_exe().is_some() {
                    return Some("v1.2.0".to_string());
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

fn cjk_count(text: &str) -> usize {
    text.chars()
        .filter(|c| ('\u{4E00}'..='\u{9FFF}').contains(c))
        .count()
}

fn percent_encode_utf8(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 3);
    for &b in input.as_bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", b));
            }
        }
    }
    out
}

fn translate_chunk_google_zh_en(chunk: &str) -> Option<String> {
    let encoded = percent_encode_utf8(chunk);
    let url = format!(
        "https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=zh-CN&tl=en&q={encoded}"
    );
    let out = hidden_cmd("curl.exe")
        .args([
            "-sSL",
            "--fail",
            "--max-time",
            "8",
            "-A",
            "Mozilla/5.0",
            &url,
        ])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let parsed = serde_json::from_str::<serde_json::Value>(text.trim()).ok()?;
    let arr = parsed.as_array()?;
    let mut joined = String::new();
    for item in arr {
        if let Some(s) = item.as_str() {
            joined.push_str(s);
        } else if let Some(s) = item.get(0).and_then(|v| v.as_str()) {
            joined.push_str(s);
        }
    }
    let trimmed = joined.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(trimmed.to_string())
}

fn translate_chunk_mymemory_zh_en(chunk: &str) -> Option<String> {
    // MyMemory caps queries at 500 bytes
    if chunk.len() > 450 {
        return None;
    }
    let encoded = percent_encode_utf8(chunk);
    let url = format!(
        "https://api.mymemory.translated.net/get?q={encoded}&langpair=zh-CN%7Cen"
    );
    let out = hidden_cmd("curl.exe")
        .args(["-sSL", "--fail", "--max-time", "6", &url])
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

fn translate_chunk_zh_en(chunk: &str) -> Option<String> {
    translate_chunk_google_zh_en(chunk).or_else(|| translate_chunk_mymemory_zh_en(chunk))
}

fn translate_notes_to_en(notes: &str) -> Option<String> {
    let orig_cjk = cjk_count(notes);
    if orig_cjk == 0 {
        return None;
    }

    // Group lines into <= 1200-char chunks (safe for Google Translate GET URL length)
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
        let safe_line: String = trimmed.chars().take(600).collect();
        if !current.is_empty() && current.chars().count() + safe_line.chars().count() + 1 > 1000 {
            chunks.push(current);
            current = safe_line;
        } else {
            if !current.is_empty() {
                current.push('\n');
            }
            current.push_str(&safe_line);
        }
        if chunks.len() >= 4 {
            break;
        }
    }
    if !current.is_empty() && chunks.len() < 4 {
        chunks.push(current);
    }

    // Translate all chunks in parallel, tracking whether translation actually succeeded
    let handles: Vec<_> = chunks
        .into_iter()
        .map(|chunk| {
            thread::spawn(move || {
                if has_cjk(&chunk) {
                    match translate_chunk_zh_en(&chunk) {
                        Some(t) => (t, true),
                        None => (chunk, false),
                    }
                } else {
                    (chunk, false)
                }
            })
        })
        .collect();

    let mut translated_parts: Vec<String> = Vec::new();
    let mut any_translated = false;
    for h in handles {
        if let Ok((text, ok)) = h.join() {
            if ok {
                any_translated = true;
            }
            translated_parts.push(text);
        }
    }

    if !any_translated || translated_parts.is_empty() {
        return None;
    }

    let joined = translated_parts.join("\n");
    // Only claim it was translated if Chinese character count actually dropped
    if cjk_count(&joined) >= orig_cjk {
        return None;
    }

    Some(joined)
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
        (
            "Endfield",
            "Arknights: Endfield",
            "MaaEnd",
            "MaaEnd/MaaEnd",
        ),
        (
            "Arknights",
            "Arknights",
            "MAA",
            "MaaAssistantArknights/MaaAssistantArknights",
        ),
        (
            "Nikke",
            "Goddess of Victory: NIKKE",
            "NIKKEAutoScript",
            "megumiss/NIKKEAutoScript",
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

#[tauri::command]
pub async fn capture_desktop_screen_base64() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let tmp_file = std::env::temp_dir().join(format!(
            "halcyon_peek_{}.jpg",
            std::process::id()
        ));
        let escaped_out = tmp_file.to_string_lossy().replace('\'', "''");
        let script = format!(
            r#"$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
$g = [System.Drawing.Graphics]::FromImage($bmp)
try {{
    $g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
    $maxW = 1440
    $outBmp = $bmp
    if ($bmp.Width -gt $maxW) {{
        $newH = [int]([double]$bmp.Height * ([double]$maxW / [double]$bmp.Width))
        $resized = New-Object System.Drawing.Bitmap($maxW, $newH)
        $rg = [System.Drawing.Graphics]::FromImage($resized)
        $rg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $rg.DrawImage($bmp, 0, 0, $maxW, $newH)
        $rg.Dispose()
        $outBmp = $resized
    }}
    $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object {{ $_.MimeType -eq 'image/jpeg' }} | Select-Object -First 1
    $encParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
    $encParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]78)
    $outBmp.Save('{escaped_out}', $codec, $encParams)
    if ($outBmp -ne $bmp) {{ $outBmp.Dispose() }}
}} finally {{
    $g.Dispose()
    $bmp.Dispose()
}}
"#
        );

        let out = hidden_cmd("powershell.exe")
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &script])
            .output()
            .map_err(|e| format!("Failed to capture desktop screen: {e}"))?;

        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return Err(if err.is_empty() {
                "Screen capture failed (is the PC unlocked?)".to_string()
            } else {
                format!("Screen capture failed: {err}")
            });
        }

        let bytes = fs::read(&tmp_file)
            .map_err(|e| format!("Failed to read captured screen: {e}"))?;
        let _ = fs::remove_file(&tmp_file);
        Ok(format!("data:image/jpeg;base64,{}", STANDARD.encode(bytes)))
    })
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

fn split_cli_args(raw: &str) -> Vec<String> {
    let mut args = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    for ch in raw.chars() {
        match ch {
            '"' => in_quotes = !in_quotes,
            c if c.is_whitespace() && !in_quotes => {
                if !cur.is_empty() {
                    args.push(std::mem::take(&mut cur));
                }
            }
            c => cur.push(c),
        }
    }
    if !cur.is_empty() {
        args.push(cur);
    }
    args
}

fn launch_game_sync(game: String) -> Result<String, String> {
    let scan = scan_environment_sync();
    let probe = scan
        .games
        .into_iter()
        .find(|g| g.id == game)
        .ok_or_else(|| format!("Unsupported game: {game}"))?;

    let exe_path = PathBuf::from(&probe.game_exe);
    if !exe_path.exists() {
        return Err(format!(
            "{} executable not found at {}",
            probe.display_name, probe.game_exe
        ));
    }

    let mut args: Vec<String> = Vec::new();
    let mut boost_priority = false;

    if let Ok(settings) = crate::game_registry::get_full_game_settings_sync(&game) {
        if settings.available {
            if settings.display_mode == "borderless" {
                args.push("-popupwindow".to_string());
            } else if settings.display_mode == "fullscreen" {
                args.push("-window-mode".to_string());
                args.push("exclusive".to_string());
            }
            if settings.use_custom_resolution && settings.width >= 640 && settings.height >= 480 {
                args.push("-screen-width".to_string());
                args.push(settings.width.to_string());
                args.push("-screen-height".to_string());
                args.push(settings.height.to_string());
            }
            if settings.use_custom_args && !settings.custom_args.trim().is_empty() {
                args.extend(split_cli_args(&settings.custom_args));
            }
            boost_priority = settings.boost_game_priority;
        }
    }

    let mut cmd = Command::new(&exe_path);
    if let Some(dir) = exe_path.parent() {
        cmd.current_dir(dir);
    }
    if !args.is_empty() {
        cmd.args(&args);
    }

    let child = cmd
        .spawn()
        .map_err(|e| format!("Failed to launch {}: {e}", probe.display_name))?;

    if boost_priority {
        let pid = child.id();
        thread::spawn(move || {
            thread::sleep(std::time::Duration::from_millis(1200));
            let _ = hidden_cmd("powershell.exe")
                .args([
                    "-NoProfile",
                    "-Command",
                    &format!("try {{ (Get-Process -Id {pid}).PriorityClass = 'AboveNormal' }} catch {{}}"),
                ])
                .output();
        });
    }

    Ok(format!("Launched {}", probe.display_name))
}

#[tauri::command]
pub async fn launch_game(game: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || launch_game_sync(game))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub fn get_runner_status(state: State<'_, RunnerState>) -> Option<ActiveRun> {
    state.active.lock().ok().and_then(|guard| guard.clone())
}

pub fn start_run_internal(
    app: Option<AppHandle>,
    active_arc: Arc<Mutex<Option<ActiveRun>>>,
    game: String,
) -> Result<ActiveRun, String> {
    let allowed = [
        "All",
        "GenshinImpact",
        "StarRail",
        "ZenlessZoneZero",
        "Endfield",
        "Arknights",
        "Nikke",
    ];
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

    let start_ev = RunnerStateEvent {
        running: true,
        game: Some(game.clone()),
        exit_code: None,
        message: Some(format!("Started {game} dailies")),
    };
    if let Some(ref handle) = app {
        let _ = handle.emit("runner:state", start_ev.clone());
    }
    crate::web_bridge::publish_event("runner:state", &start_ev);

    if let Some(stdout) = child.stdout.take() {
        let app_out = app.clone();
        let game_out = game.clone();
        thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines().map_while(Result::ok) {
                let ev = RunnerLogEvent {
                    line,
                    stream: "stdout".to_string(),
                    game: game_out.clone(),
                };
                if let Some(ref handle) = app_out {
                    let _ = handle.emit("runner:log", ev.clone());
                }
                crate::web_bridge::publish_event("runner:log", &ev);
            }
        });
    }

    if let Some(stderr) = child.stderr.take() {
        let app_err = app.clone();
        let game_err = game.clone();
        thread::spawn(move || {
            let reader = BufReader::new(stderr);
            for line in reader.lines().map_while(Result::ok) {
                let ev = RunnerLogEvent {
                    line,
                    stream: "stderr".to_string(),
                    game: game_err.clone(),
                };
                if let Some(ref handle) = app_err {
                    let _ = handle.emit("runner:log", ev.clone());
                }
                crate::web_bridge::publish_event("runner:log", &ev);
            }
        });
    }

    let app_wait = app;
    let game_wait = game.clone();
    thread::spawn(move || {
        let exit_code = child.wait().ok().and_then(|s| s.code());
        if let Ok(mut guard) = active_arc.lock() {
            *guard = None;
        }
        let finish_msg = match exit_code {
            Some(0) => format!("{game_wait} dailies completed"),
            Some(c) => format!("{game_wait} dailies exited with code {c}"),
            None => format!("{game_wait} dailies stopped"),
        };
        let end_ev = RunnerStateEvent {
            running: false,
            game: Some(game_wait.clone()),
            exit_code,
            message: Some(finish_msg.clone()),
        };
        if let Some(ref handle) = app_wait {
            let _ = handle.emit("runner:state", end_ev.clone());
        }
        crate::web_bridge::publish_event("runner:state", &end_ev);
        crate::discord_webhook::notify_run_finished_async(game_wait, exit_code, finish_msg);
    });

    Ok(run_info)
}

#[tauri::command]
pub fn run_dailies(
    app: AppHandle,
    state: State<'_, RunnerState>,
    game: String,
) -> Result<ActiveRun, String> {
    start_run_internal(Some(app), Arc::clone(&state.active), game)
}

pub fn stop_dailies_internal(
    app: Option<&AppHandle>,
    active_arc: &Arc<Mutex<Option<ActiveRun>>>,
) -> Result<(), String> {
    let active = {
        let mut guard = active_arc.lock().map_err(|_| "State lock poisoned")?;
        guard.take()
    };

    if let Some(run) = active {
        #[cfg(windows)]
        {
            let _ = hidden_cmd("taskkill.exe")
                .args(["/PID", &run.pid.to_string(), "/T", "/F"])
                .output();
        }
        let ev = RunnerStateEvent {
            running: false,
            game: Some(run.game),
            exit_code: None,
            message: Some("Run stopped by user".to_string()),
        };
        if let Some(handle) = app {
            let _ = handle.emit("runner:state", ev.clone());
        }
        crate::web_bridge::publish_event("runner:state", &ev);
    }
    Ok(())
}

#[tauri::command]
pub fn stop_dailies(app: AppHandle, state: State<'_, RunnerState>) -> Result<(), String> {
    stop_dailies_internal(Some(&app), &state.active)
}

#[tauri::command]
pub async fn cleanup_processes() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(cleanup_processes_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

pub(crate) fn cleanup_processes_sync() -> Result<String, String> {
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
$activeName = '{TASK_NAME}'
$t = Get-ScheduledTask -TaskName $activeName -ErrorAction SilentlyContinue
if (-not $t) {{
    $activeName = '{LEGACY_TASK_NAME}'
    $t = Get-ScheduledTask -TaskName $activeName -ErrorAction SilentlyContinue
}}
if (-not $t) {{
    [ordered]@{{ exists = $false; mode = 'manual'; time = '04:00'; state = 'Not registered'; next_run = $null }} | ConvertTo-Json -Compress
    exit 0
}}
$info = Get-ScheduledTaskInfo -TaskName $activeName -ErrorAction SilentlyContinue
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

    // If user chose Manual only and no scheduled task is currently registered, skip UAC completely
    if clean_mode == "manual" {
        let current = get_schedule_sync();
        if !current.exists {
            return Ok(current);
        }

        let remove_script = format!(
            r#"$ErrorActionPreference = 'Stop'
foreach ($name in @('{TASK_NAME}', '{LEGACY_TASK_NAME}')) {{
    $t = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
    if ($t) {{
        Unregister-ScheduledTask -TaskName $name -Confirm:$false
    }}
}}
"#
        );

        crate::bot_config::run_elevated_powershell(
            &remove_script,
            "halcyon_schedule",
            "Administrator approval was cancelled. Approve the UAC prompt to clear the Windows schedule.",
        )?;

        return Ok(get_schedule_sync());
    }

    let trigger_block = match clean_mode {
        "daily" => format!(r#"$trigger = New-ScheduledTaskTrigger -Daily -At '{clean_time}'"#),
        _ => r#"$trigger = New-ScheduledTaskTrigger -AtLogOn"#.to_string(),
    };

    let script = format!(
        r#"$ErrorActionPreference = 'Stop'
$user = "$env:USERDOMAIN\$env:USERNAME"
$pwsh = if (Get-Command pwsh.exe -ErrorAction SilentlyContinue) {{ 'pwsh.exe' }} else {{ 'powershell.exe' }}
$action = New-ScheduledTaskAction -Execute $pwsh -Argument '-NoProfile -ExecutionPolicy Bypass -File "{RUNNER_SCRIPT}" -Game All' -WorkingDirectory '{AUTOMATION_ROOT}'
{trigger_block}
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 4) -StartWhenAvailable
Register-ScheduledTask -TaskName '{TASK_NAME}' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force -Description 'Runs configured gacha dailies via Halcyon.' | Out-Null
$legacy = Get-ScheduledTask -TaskName '{LEGACY_TASK_NAME}' -ErrorAction SilentlyContinue
if ($legacy) {{
    Unregister-ScheduledTask -TaskName '{LEGACY_TASK_NAME}' -Confirm:$false -ErrorAction SilentlyContinue
}}
"#
    );

    crate::bot_config::run_elevated_powershell(
        &script,
        "halcyon_schedule",
        "Administrator approval was cancelled. Approve the UAC prompt to update the Windows schedule.",
    )?;

    Ok(get_schedule_sync())
}

/* ===========================
   HALCYON SELF-UPDATE CHECK
=========================== */

pub const HALCYON_DISPLAY_VERSION: &str = "0.1.5.1";

const HALCYON_BUNDLED_NOTES: &str = r#"### Highlights
- **Halcyon Patch Notes in Updates** — Click the Halcyon card in the Updates tab anytime to view full release notes, with automatic GitHub Releases sync (including private-repo `gh` fallback) and bundled offline notes.
- **Full-App Cozy Dark Visual Craft Audit** — Replaced all generic Tailwind palette accents (`sky`, `emerald`, `amber`, `rose`, `indigo`, `violet`) across every screen, modal, widget, and Visual Routines node/edge with Halcyon's muted mineral tones (`#82be90`, `#d6b46a`, `#eba5ad`, `#7E97B8`, `#a696d6`).
- **Unified Controls & Browser Surfaces** — Replaced remaining raw `<select>` and `<input type="checkbox">` inputs with `HalcyonSelect`, Halcyon pill switches, and custom check controls; added warm selection, caret, and `:focus-visible` styling plus keycap-formatted shortcut tooltips.
- **Optical Alignment & Restraint** — Aligned all sidebar and Command Palette icons/dots onto a single vertical axis, optically centered Play icons and icon+label CTAs, removed one-sided accent bars, and upgraded empty states with Halcyon's quiet ASCII horizon motif."#;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HalcyonUpdateInfo {
    pub current_version: String,
    pub latest_version: Option<String>,
    pub update_available: bool,
    pub release_url: String,
    pub release_notes: Option<String>,
    pub published_at: Option<String>,
    pub error: Option<String>,
}

fn parse_semver_tuple(v: &str) -> (u64, u64, u64, u64) {
    let clean = v.trim().trim_start_matches(['v', 'V']);
    let mut parts = clean.split('.');
    let parse_part = |p: Option<&str>| {
        p.and_then(|s| {
            s.chars()
                .take_while(|c| c.is_ascii_digit())
                .collect::<String>()
                .parse()
                .ok()
        })
        .unwrap_or(0)
    };
    (
        parse_part(parts.next()),
        parse_part(parts.next()),
        parse_part(parts.next()),
        parse_part(parts.next()),
    )
}

fn fetch_halcyon_release_json() -> Option<serde_json::Value> {
    if let Ok(o) = hidden_cmd("curl.exe")
        .args([
            "-sSL",
            "--max-time",
            "10",
            "-H",
            "Accept: application/vnd.github+json",
            "-H",
            "User-Agent: Halcyon-Hub",
            "https://api.github.com/repos/zequen/Halcyon/releases/latest",
        ])
        .output()
    {
        let raw = String::from_utf8_lossy(&o.stdout);
        if let Ok(json) = serde_json::from_str::<serde_json::Value>(raw.trim()) {
            if json.get("tag_name").and_then(|v| v.as_str()).is_some() {
                return Some(json);
            }
        }
    }

    // Fallback for private repositories when GitHub CLI is authenticated locally
    if let Ok(o) = hidden_cmd("gh")
        .args(["api", "repos/zequen/Halcyon/releases/latest"])
        .output()
    {
        if o.status.success() {
            let raw = String::from_utf8_lossy(&o.stdout);
            if let Ok(json) = serde_json::from_str::<serde_json::Value>(raw.trim()) {
                if json.get("tag_name").and_then(|v| v.as_str()).is_some() {
                    return Some(json);
                }
            }
        }
    }

    None
}

#[tauri::command]
pub async fn check_halcyon_update() -> HalcyonUpdateInfo {
    tauri::async_runtime::spawn_blocking(move || {
        let current = HALCYON_DISPLAY_VERSION.to_string();
        let fallback_url = "https://github.com/zequen/Halcyon/releases".to_string();
        let bundled_notes = Some(HALCYON_BUNDLED_NOTES.to_string());

        let Some(json) = fetch_halcyon_release_json() else {
            return HalcyonUpdateInfo {
                current_version: current.clone(),
                latest_version: Some(current),
                update_available: false,
                release_url: fallback_url,
                release_notes: bundled_notes,
                published_at: None,
                error: None,
            };
        };

        let Some(tag) = json
            .get("tag_name")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
        else {
            return HalcyonUpdateInfo {
                current_version: current.clone(),
                latest_version: Some(current),
                update_available: false,
                release_url: fallback_url,
                release_notes: bundled_notes,
                published_at: None,
                error: None,
            };
        };

        let latest = tag.trim_start_matches(['v', 'V']).to_string();
        let update_available = parse_semver_tuple(&latest) > parse_semver_tuple(&current);
        let release_url = json
            .get("html_url")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .unwrap_or(fallback_url);
        let release_notes = json
            .get("body")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .or(bundled_notes);
        let published_at = json
            .get("published_at")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());

        HalcyonUpdateInfo {
            current_version: current,
            latest_version: Some(latest),
            update_available,
            release_url,
            release_notes,
            published_at,
            error: None,
        }
    })
    .await
    .unwrap_or_else(|_| HalcyonUpdateInfo {
        current_version: HALCYON_DISPLAY_VERSION.to_string(),
        latest_version: Some(HALCYON_DISPLAY_VERSION.to_string()),
        update_available: false,
        release_url: "https://github.com/zequen/Halcyon/releases".to_string(),
        release_notes: Some(HALCYON_BUNDLED_NOTES.to_string()),
        published_at: None,
        error: Some("Update check failed".to_string()),
    })
}
