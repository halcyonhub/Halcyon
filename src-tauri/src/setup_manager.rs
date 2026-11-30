use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{OnceLock, RwLock};

use crate::events::{ActivityProgressEvent, EventSink};
use crate::runner::{hidden_cmd, AUTOMATION_ROOT, RUNNER_SCRIPT};

static PATHS_CONFIG_CACHE: OnceLock<RwLock<Option<PathsConfig>>> = OnceLock::new();
static PATHS_CONFIG_GEN: AtomicU64 = AtomicU64::new(1);

fn paths_cache() -> &'static RwLock<Option<PathsConfig>> {
    PATHS_CONFIG_CACHE.get_or_init(|| RwLock::new(None))
}

pub fn paths_config_generation() -> u64 {
    PATHS_CONFIG_GEN.load(Ordering::Acquire)
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct GamePathOverride {
    #[serde(default)]
    pub game_exe: String,
    #[serde(default)]
    pub bot_exe: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PathsConfig {
    pub automation_root: String,
    pub runner_script: String,
    #[serde(default)]
    pub games: HashMap<String, GamePathOverride>,
}

impl Default for PathsConfig {
    fn default() -> Self {
        let mut games = HashMap::new();
        games.insert(
            "GenshinImpact".to_string(),
            GamePathOverride {
                game_exe: r"D:\Collapse\GIGlb\Genshin Impact game\GenshinImpact.exe".to_string(),
                bot_exe: r"C:\Automation\bots\BetterGI\BetterGI\BetterGI.exe".to_string(),
            },
        );
        games.insert(
            "StarRail".to_string(),
            GamePathOverride {
                game_exe: r"D:\Collapse\SRGlb\Games\StarRail.exe".to_string(),
                bot_exe: r"C:\Automation\bots\run_hsr_dailies.cmd".to_string(),
            },
        );
        games.insert(
            "ZenlessZoneZero".to_string(),
            GamePathOverride {
                game_exe: r"D:\Collapse\ZZZGlb\ZenlessZoneZero Game\ZenlessZoneZero.exe"
                    .to_string(),
                bot_exe: r"C:\Automation\bots\run_zzz_onedragon.cmd".to_string(),
            },
        );
        games.insert(
            "Endfield".to_string(),
            GamePathOverride {
                game_exe: r"D:\GRYPHLINK\games\EndField Game\Endfield.exe".to_string(),
                bot_exe: r"C:\Automation\bots\MaaEnd\MaaEnd.exe".to_string(),
            },
        );
        games.insert(
            "Arknights".to_string(),
            GamePathOverride {
                game_exe: r"D:\YostarGames\Arknights_EN\Arknights.exe".to_string(),
                bot_exe: r"C:\Automation\bots\MAA\MAA.exe".to_string(),
            },
        );
        games.insert(
            "Nikke".to_string(),
            GamePathOverride {
                game_exe: r"D:\NIKKE\NIKKE\game\nikke.exe".to_string(),
                bot_exe: r"C:\Automation\bots\NKAS\nkas.exe".to_string(),
            },
        );
        games.insert(
            "Morimens".to_string(),
            GamePathOverride {
                game_exe: r"D:\SteamLibrary\steamapps\common\Morimens\Morimens.exe".to_string(),
                bot_exe: String::new(),
            },
        );
        games.insert(
            "WutheringWaves".to_string(),
            GamePathOverride {
                game_exe: r"C:\Wuthering Waves\Wuthering Waves Game\Wuthering Waves.exe".to_string(),
                bot_exe: String::new(),
            },
        );
        games.insert(
            "FateGrandOrder".to_string(),
            GamePathOverride {
                game_exe: String::new(),
                bot_exe: r"C:\Automation\bots\MaaFgo\MaaFgo.exe".to_string(),
            },
        );
        Self {
            automation_root: AUTOMATION_ROOT.to_string(),
            runner_script: RUNNER_SCRIPT.to_string(),
            games,
        }
    }
}

fn paths_config_file() -> PathBuf {
    let base = std::env::var("APPDATA").unwrap_or_else(|_| r"C:\Automation".to_string());
    PathBuf::from(base).join("Halcyon").join("paths.json")
}

fn normalize_paths_config(mut parsed: PathsConfig) -> PathsConfig {
    let defaults = PathsConfig::default();
    if parsed.automation_root.trim().is_empty() {
        parsed.automation_root = defaults.automation_root;
    }
    if parsed.runner_script.trim().is_empty() {
        parsed.runner_script = defaults.runner_script;
    }
    for (k, v) in defaults.games {
        let entry = parsed.games.entry(k).or_insert_with(|| v.clone());
        if entry.game_exe.trim().is_empty() {
            entry.game_exe = v.game_exe;
        }
        if entry.bot_exe.trim().is_empty() {
            entry.bot_exe = v.bot_exe;
        }
    }
    parsed
}

fn read_paths_config_from_disk() -> PathsConfig {
    let Ok(raw) = fs::read_to_string(paths_config_file()) else {
        return PathsConfig::default();
    };
    let Ok(parsed) = serde_json::from_str::<PathsConfig>(&raw) else {
        return PathsConfig::default();
    };
    normalize_paths_config(parsed)
}

pub fn load_paths_config_sync() -> PathsConfig {
    if let Ok(guard) = paths_cache().read() {
        if let Some(ref cached) = *guard {
            return cached.clone();
        }
    }
    let loaded = read_paths_config_from_disk();
    if let Ok(mut guard) = paths_cache().write() {
        *guard = Some(loaded.clone());
    }
    loaded
}

fn save_paths_config_sync(cfg: &PathsConfig) -> Result<(), String> {
    let path = paths_config_file();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Could not create config dir: {e}"))?;
    }
    let text = serde_json::to_string_pretty(cfg)
        .map_err(|e| format!("Failed to serialize paths config: {e}"))?;
    fs::write(path, text).map_err(|e| format!("Failed to write paths.json: {e}"))?;
    let normalized = normalize_paths_config(cfg.clone());
    if let Ok(mut guard) = paths_cache().write() {
        *guard = Some(normalized);
    }
    PATHS_CONFIG_GEN.fetch_add(1, Ordering::AcqRel);
    Ok(())
}

fn first_existing_across_drives(rel_candidates: &[&str]) -> Option<String> {
    for drive in ["C:", "D:", "E:", "F:", "G:"] {
        for rel in rel_candidates {
            let full = format!(r"{drive}\{rel}");
            if Path::new(&full).exists() {
                return Some(full);
            }
        }
    }
    None
}

pub(crate) const FGO_EMULATOR_CANDIDATES: &[&str] = &[
    // MuMuPlayer 12 NX (v5) — primary main launcher first, then device shell
    r"Program Files\Netease\MuMuPlayerGlobal-12.0\nx_main\MuMuNxMain.exe",
    r"Program Files\Netease\MuMuPlayer-12.0\nx_main\MuMuNxMain.exe",
    r"Program Files\Netease\MuMu Player 12\nx_main\MuMuNxMain.exe",
    r"Netease\MuMuPlayerGlobal-12.0\nx_main\MuMuNxMain.exe",
    r"Netease\MuMuPlayer-12.0\nx_main\MuMuNxMain.exe",
    r"Program Files\Netease\MuMuPlayerGlobal-12.0\nx_device\12.0\shell\MuMuNxDevice.exe",
    r"Program Files\Netease\MuMuPlayer-12.0\nx_device\12.0\shell\MuMuNxDevice.exe",
    r"Program Files\Netease\MuMuPlayerGlobal-12.0\nx_device\15.0\shell\MuMuNxDevice.exe",
    r"Program Files\Netease\MuMuPlayer-12.0\nx_device\15.0\shell\MuMuNxDevice.exe",
    // MuMuPlayer 12 (v4)
    r"Program Files\Netease\MuMuPlayerGlobal-12.0\shell\MuMuPlayer.exe",
    r"Program Files\Netease\MuMuPlayer-12.0\shell\MuMuPlayer.exe",
    r"Program Files\Netease\MuMu Player 12\shell\MuMuPlayer.exe",
    r"Netease\MuMuPlayerGlobal-12.0\shell\MuMuPlayer.exe",
    r"Netease\MuMuPlayer-12.0\shell\MuMuPlayer.exe",
    // BlueStacks / LDPlayer / Nox
    r"Program Files\BlueStacks_nxt\HD-Player.exe",
    r"LDPlayer\LDPlayer9\dnplayer.exe",
    r"Program Files\LDPlayer\LDPlayer9\dnplayer.exe",
    r"LDPlayer\LDPlayer4.0\dnplayer.exe",
    r"Program Files (x86)\Nox\bin\Nox.exe",
    r"Program Files\Nox\bin\Nox.exe",
];

pub(crate) fn detect_fgo_emulator_exe() -> Option<String> {
    if let Some(found) = first_existing_across_drives(FGO_EMULATOR_CANDIDATES) {
        return Some(found);
    }

    // Fallback: inspect MaaFgo's mxu-MaaFgo.json ADB path if installed in a custom directory
    let mxu_path = PathBuf::from(AUTOMATION_ROOT)
        .join("bots")
        .join("MaaFgo")
        .join("config")
        .join("mxu-MaaFgo.json");
    if let Ok(raw) = fs::read_to_string(&mxu_path) {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
            if let Some(instances) = val.get("instances").and_then(|v| v.as_array()) {
                for inst in instances {
                    let adb = inst
                        .pointer("/controller/adb/adb_path")
                        .or_else(|| inst.pointer("/adb_path"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    if adb.trim().is_empty() {
                        continue;
                    }
                    let mut cur = Path::new(adb).parent();
                    for _ in 0..4 {
                        let Some(dir) = cur else { break };
                        for rel in [
                            r"nx_main\MuMuNxMain.exe",
                            r"shell\MuMuPlayer.exe",
                            r"MuMuNxMain.exe",
                            r"MuMuPlayer.exe",
                            r"dnplayer.exe",
                            r"HD-Player.exe",
                        ] {
                            let cand = dir.join(rel);
                            if cand.is_file() {
                                return Some(cand.to_string_lossy().to_string());
                            }
                        }
                        cur = dir.parent();
                    }
                }
            }
        }
    }

    None
}

pub fn save_and_reload_paths_config_sync(config: PathsConfig) -> Result<PathsConfig, String> {
    save_paths_config_sync(&config)?;
    Ok(load_paths_config_sync())
}

pub fn auto_detect_paths_sync() -> Result<PathsConfig, String> {
    let mut cfg = load_paths_config_sync();

    let game_probes: [(&str, &[&str], &[&str]); 9] = [
        (
            "GenshinImpact",
            &[
                r"Collapse\GIGlb\Genshin Impact game\GenshinImpact.exe",
                r"Program Files\HoYoPlay\games\Genshin Impact game\GenshinImpact.exe",
                r"Program Files\Genshin Impact\Genshin Impact game\GenshinImpact.exe",
                r"Games\Genshin Impact game\GenshinImpact.exe",
            ],
            &[
                r"Automation\bots\BetterGI\BetterGI\BetterGI.exe",
                r"Automation\bots\BetterGI\BetterGI.exe",
            ],
        ),
        (
            "StarRail",
            &[
                r"Collapse\SRGlb\Games\StarRail.exe",
                r"Program Files\HoYoPlay\games\Star Rail Games\StarRail.exe",
                r"Program Files\Star Rail\Games\StarRail.exe",
                r"Games\Star Rail\StarRail.exe",
            ],
            &[
                r"Automation\bots\run_hsr_dailies.cmd",
                r"Automation\bots\March7thAssistant\March7thAssistant_full\March7th Assistant.exe",
            ],
        ),
        (
            "ZenlessZoneZero",
            &[
                r"Collapse\ZZZGlb\ZenlessZoneZero Game\ZenlessZoneZero.exe",
                r"Program Files\HoYoPlay\games\ZenlessZoneZero Game\ZenlessZoneZero.exe",
                r"Games\ZenlessZoneZero Game\ZenlessZoneZero.exe",
            ],
            &[
                r"Automation\bots\run_zzz_onedragon.cmd",
                r"Automation\bots\OneDragon-Env\ZenlessZoneZero-OneDragon-v2.6.1-Full-Environment\OneDragon-Launcher.exe",
            ],
        ),
        (
            "Endfield",
            &[
                r"GRYPHLINK\games\EndField Game\Endfield.exe",
                r"Program Files\GRYPHLINK\games\EndField Game\Endfield.exe",
                r"Games\EndField Game\Endfield.exe",
            ],
            &[
                r"Automation\bots\MaaEnd\MaaEnd.exe",
                r"Automation\bots\MaaEnd\MFAAvalonia.exe",
            ],
        ),
        (
            "Arknights",
            &[
                r"YostarGames\Arknights_EN\Arknights.exe",
                r"Program Files\YostarGames\Arknights_EN\Arknights.exe",
                r"Games\Arknights_EN\Arknights.exe",
            ],
            &[r"Automation\bots\MAA\MAA.exe"],
        ),
        (
            "Nikke",
            &[
                r"NIKKE\NIKKE\game\nikke.exe",
                r"Program Files\NIKKE\NIKKE\game\nikke.exe",
                r"Games\NIKKE\NIKKE\game\nikke.exe",
            ],
            &[r"Automation\bots\NKAS\nkas.exe"],
        ),
        (
            "Morimens",
            &[
                r"SteamLibrary\steamapps\common\Morimens\Morimens.exe",
                r"Program Files (x86)\Steam\steamapps\common\Morimens\Morimens.exe",
                r"Steam\steamapps\common\Morimens\Morimens.exe",
                r"Games\Morimens\Morimens.exe",
                r"Morimens\Morimens.exe",
            ],
            &[],
        ),
        (
            "WutheringWaves",
            &[
                r"Wuthering Waves\Wuthering Waves Game\Wuthering Waves.exe",
                r"Wuthering Waves\Wuthering Waves Game\Client\Binaries\Win64\Client-Win64-Shipping.exe",
                r"Wuthering Waves\launcher.exe",
                r"Program Files\Wuthering Waves\Wuthering Waves Game\Wuthering Waves.exe",
                r"Program Files\Wuthering Waves\launcher.exe",
                r"Program Files\Epic Games\WutheringWavesj3oWh\Wuthering Waves Game\Wuthering Waves.exe",
                r"Program Files\Epic Games\WutheringWavesj3oWh\Wuthering Waves Game\Client\Binaries\Win64\Client-Win64-Shipping.exe",
                r"Games\Wuthering Waves\Wuthering Waves Game\Wuthering Waves.exe",
                r"SteamLibrary\steamapps\common\Wuthering Waves\Wuthering Waves Game\Wuthering Waves.exe",
                r"SteamLibrary\steamapps\common\Wuthering Waves\Wuthering Waves Game\Client\Binaries\Win64\Client-Win64-Shipping.exe",
                r"Program Files (x86)\Steam\steamapps\common\Wuthering Waves\Wuthering Waves Game\Wuthering Waves.exe",
                r"Steam\steamapps\common\Wuthering Waves\Wuthering Waves Game\Wuthering Waves.exe",
            ],
            &[],
        ),
        (
            "FateGrandOrder",
            FGO_EMULATOR_CANDIDATES,
            &[
                r"Automation\bots\MaaFgo\MaaFgo.exe",
                r"Automation\bots\MaaFgo\mxu.exe",
                r"Automation\bots\MaaFgo\MFAAvalonia.exe",
                r"Automation\bots\MaaFgo\MaaPiCli.exe",
            ],
        ),
    ];

    for (id, g_cands, b_cands) in game_probes {
        let entry = cfg.games.entry(id.to_string()).or_default();
        if !Path::new(&entry.game_exe).exists() {
            let detected = if id == "FateGrandOrder" {
                detect_fgo_emulator_exe()
            } else {
                first_existing_across_drives(g_cands)
            };
            if let Some(found) = detected {
                entry.game_exe = found;
            }
        }
        if !Path::new(&entry.bot_exe).exists() {
            if let Some(found) = first_existing_across_drives(b_cands) {
                entry.bot_exe = found;
            }
        }
    }

    save_paths_config_sync(&cfg)?;
    Ok(cfg)
}

/* ===========================
   FRESH-PC DEPENDENCY CHECK & INSTALLER
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DependencyItem {
    pub id: String,
    pub name: String,
    pub category: String, // "system" | "workspace" | "bot"
    pub installed: bool,
    pub version_or_path: Option<String>,
    pub description: String,
    pub installable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SystemSetupReport {
    pub winget_available: bool,
    pub items: Vec<DependencyItem>,
}

fn resolve_exe_on_path(program: &str, skip_windows_apps: bool) -> Option<PathBuf> {
    if program.eq_ignore_ascii_case("pwsh.exe") {
        for standard in [
            r"C:\Program Files\PowerShell\7\pwsh.exe",
            r"C:\Program Files (x86)\PowerShell\7\pwsh.exe",
        ] {
            let p = PathBuf::from(standard);
            if p.is_file() {
                return Some(p);
            }
        }
    }
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        if skip_windows_apps {
            let lower = dir.to_string_lossy().to_ascii_lowercase();
            if lower.contains("windowsapps") {
                continue;
            }
        }
        let cand = dir.join(program);
        if cand.is_file() {
            return Some(cand);
        }
    }
    None
}

fn check_cmd_version(program: &str, args: &[&str]) -> Option<String> {
    let out = hidden_cmd(program).args(args).output().ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let line = text
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("Installed");
    Some(line.to_string())
}

fn check_non_stub_cmd_version(program: &str, args: &[&str], skip_windows_apps: bool) -> Option<String> {
    let resolved = resolve_exe_on_path(program, skip_windows_apps)?;
    let exe = resolved.to_string_lossy();
    check_cmd_version(&exe, args)
}

fn find_7z_path() -> Option<String> {
    for p in [
        r"C:\Program Files\7-Zip\7z.exe",
        r"C:\Program Files (x86)\7-Zip\7z.exe",
        r"C:\Automation\bots\March7thAssistant\March7thAssistant_full\assets\binary\7za.exe",
    ] {
        if Path::new(p).exists() {
            return Some(p.to_string());
        }
    }
    None
}

pub fn check_system_dependencies_sync() -> SystemSetupReport {
    let paths = load_paths_config_sync();
    let seven_zip = find_7z_path();

    let (winget_available, pwsh_ver, git_ver, py_ver) = std::thread::scope(|s| {
        let h_winget = s.spawn(|| check_cmd_version("winget.exe", &["--version"]).is_some());
        let h_pwsh = s.spawn(|| check_non_stub_cmd_version("pwsh.exe", &["-Version"], false));
        let h_git = s.spawn(|| check_non_stub_cmd_version("git.exe", &["--version"], true));
        let h_py = s.spawn(|| {
            check_non_stub_cmd_version("python.exe", &["--version"], true)
                .or_else(|| check_non_stub_cmd_version("py.exe", &["--version"], true))
        });

        (
            h_winget.join().unwrap_or(false),
            h_pwsh.join().ok().flatten(),
            h_git.join().ok().flatten(),
            h_py.join().ok().flatten(),
        )
    });

    let auto_root = Path::new(&paths.automation_root);
    let runner_ok = Path::new(&paths.runner_script).exists();

    let mut items = vec![
        DependencyItem {
            id: "pwsh".to_string(),
            name: "PowerShell 7".to_string(),
            category: "system".to_string(),
            installed: pwsh_ver.is_some(),
            version_or_path: pwsh_ver,
            description: "Modern runner shell for fast UTF-8 automation logs & scripts.".to_string(),
            installable: winget_available,
        },
        DependencyItem {
            id: "7zip".to_string(),
            name: "7-Zip".to_string(),
            category: "system".to_string(),
            installed: seven_zip.is_some(),
            version_or_path: seven_zip,
            description: "Extracts silent bot release archives (.7z / .zip).".to_string(),
            installable: winget_available,
        },
        DependencyItem {
            id: "git".to_string(),
            name: "Git".to_string(),
            category: "system".to_string(),
            installed: git_ver.is_some(),
            version_or_path: git_ver,
            description: "Required for OneDragon silent git updates & bot repositories.".to_string(),
            installable: winget_available,
        },
        DependencyItem {
            id: "python".to_string(),
            name: "Python 3".to_string(),
            category: "system".to_string(),
            installed: py_ver.is_some(),
            version_or_path: py_ver,
            description: "Optional runtime for Python-based bots like NKAS & OneDragon.".to_string(),
            installable: winget_available,
        },
        DependencyItem {
            id: "automation_workspace".to_string(),
            name: "Automation Workspace".to_string(),
            category: "workspace".to_string(),
            installed: auto_root.exists() && runner_ok,
            version_or_path: if runner_ok {
                Some(paths.automation_root.clone())
            } else if auto_root.exists() {
                Some("Folder exists · runner script missing".to_string())
            } else {
                None
            },
            description: "Creates C:\\Automation folders (bots, logs, screenshots).".to_string(),
            installable: true,
        },
    ];

    let bot_defs = [
        ("bot_bettergi", "GenshinImpact", "BetterGI (Genshin Impact)"),
        ("bot_march7th", "StarRail", "March7thAssistant (Star Rail)"),
        ("bot_onedragon", "ZenlessZoneZero", "OneDragon (Zenless Zone Zero)"),
        ("bot_maaend", "Endfield", "MaaEnd (Arknights: Endfield)"),
        ("bot_maa", "Arknights", "MAA (Arknights)"),
        ("bot_nkas", "Nikke", "NIKKEAutoScript (NIKKE)"),
        ("bot_maafgo", "FateGrandOrder", "MaaFgo (Fate/Grand Order)"),
    ];

    for (dep_id, game_id, label) in bot_defs {
        let bot_path = paths
            .games
            .get(game_id)
            .map(|g| g.bot_exe.clone())
            .unwrap_or_default();
        let exists = !bot_path.is_empty() && Path::new(&bot_path).exists();
        items.push(DependencyItem {
            id: dep_id.to_string(),
            name: label.to_string(),
            category: "bot".to_string(),
            installed: exists,
            version_or_path: if exists { Some(bot_path) } else { None },
            description: if exists {
                "Detected & ready for routines.".to_string()
            } else {
                "Not detected — click Install to download the latest GitHub release.".to_string()
            },
            installable: true,
        });
    }

    SystemSetupReport {
        winget_available,
        items,
    }
}

fn run_winget_install(pkg_id: &str, label: &str) -> Result<String, String> {
    let out = hidden_cmd("winget.exe")
        .args([
            "install",
            "--id",
            pkg_id,
            "-e",
            "--silent",
            "--accept-package-agreements",
            "--accept-source-agreements",
        ])
        .output()
        .map_err(|e| format!("Failed to invoke winget for {label}: {e}"))?;

    if out.status.success() {
        Ok(format!("Installed {label} via winget"))
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let msg = if !stderr.is_empty() { stderr } else { stdout };
        Err(format!(
            "winget install for {label} exited with code {}: {}",
            out.status.code().unwrap_or(-1),
            msg.lines().last().unwrap_or("unknown error")
        ))
    }
}

fn emit_dep_progress(
    events: Option<&EventSink>,
    key: &str,
    title: &str,
    stage: &str,
    message: impl Into<String>,
    percent: Option<u8>,
) {
    if let Some(sink) = events {
        sink.emit_activity_progress(ActivityProgressEvent {
            key: key.to_string(),
            title: title.to_string(),
            stage: stage.to_string(),
            message: message.into(),
            percent,
            downloaded_bytes: 0,
            total_bytes: None,
            speed_bps: 0,
        });
    }
}

pub fn install_dependency_sync(id: String, events: Option<EventSink>) -> Result<String, String> {
    let ev_ref = events.as_ref();
    match id.as_str() {
        "pwsh" => {
            emit_dep_progress(ev_ref, "pwsh", "PowerShell 7", "installing", "Installing PowerShell 7 via winget…", None);
            run_winget_install("Microsoft.PowerShell", "PowerShell 7")
        }
        "7zip" => {
            emit_dep_progress(ev_ref, "7zip", "7-Zip", "installing", "Installing 7-Zip via winget…", None);
            run_winget_install("7zip.7zip", "7-Zip")
        }
        "git" => {
            emit_dep_progress(ev_ref, "git", "Git", "installing", "Installing Git via winget…", None);
            run_winget_install("Git.Git", "Git")
        }
        "python" => {
            emit_dep_progress(ev_ref, "python", "Python 3.12", "installing", "Installing Python 3.12 via winget…", None);
            run_winget_install("Python.Python.3.12", "Python 3.12")
        }
        "automation_workspace" => {
            emit_dep_progress(ev_ref, "automation_workspace", "Workspace", "installing", "Creating C:\\Automation folders…", Some(50));
            let paths = load_paths_config_sync();
            let root = Path::new(&paths.automation_root);
            for sub in ["", "bots", "logs", "screenshots"] {
                let p = if sub.is_empty() {
                    root.to_path_buf()
                } else {
                    root.join(sub)
                };
                fs::create_dir_all(&p)
                    .map_err(|e| format!("Failed to create {}: {e}", p.display()))?;
            }
            emit_dep_progress(ev_ref, "automation_workspace", "Workspace", "done", "Workspace ready", Some(100));
            Ok(format!("Prepared workspace folders under {}", root.display()))
        }
        "bot_bettergi" => {
            fs::create_dir_all(r"C:\Automation\bots\BetterGI\BetterGI").ok();
            crate::runner::update_bot_silent_pub("GenshinImpact".to_string(), None, Some("bot_bettergi"), ev_ref)
        }
        "bot_march7th" => {
            fs::create_dir_all(r"C:\Automation\bots\March7thAssistant\March7thAssistant_full").ok();
            crate::runner::update_bot_silent_pub("StarRail".to_string(), None, Some("bot_march7th"), ev_ref)
        }
        "bot_maaend" => {
            fs::create_dir_all(r"C:\Automation\bots\MaaEnd").ok();
            crate::runner::update_bot_silent_pub("Endfield".to_string(), None, Some("bot_maaend"), ev_ref)
        }
        "bot_maa" => {
            fs::create_dir_all(r"C:\Automation\bots\MAA").ok();
            crate::runner::update_bot_silent_pub("Arknights".to_string(), None, Some("bot_maa"), ev_ref)
        }
        "bot_nkas" => {
            fs::create_dir_all(r"C:\Automation\bots\NKAS").ok();
            crate::runner::update_bot_silent_pub("Nikke".to_string(), None, Some("bot_nkas"), ev_ref)
        }
        "bot_maafgo" => {
            fs::create_dir_all(r"C:\Automation\bots\MaaFgo").ok();
            crate::runner::update_bot_silent_pub("FateGrandOrder".to_string(), None, Some("bot_maafgo"), ev_ref)
        }
        "bot_onedragon" => {
            let target = Path::new(r"C:\Automation\bots\OneDragon-Env\ZenlessZoneZero-OneDragon");
            if !target.exists() {
                emit_dep_progress(
                    ev_ref,
                    "bot_onedragon",
                    "OneDragon",
                    "downloading",
                    "Cloning ZenlessZoneZero-OneDragon via git…",
                    None,
                );
                fs::create_dir_all(r"C:\Automation\bots\OneDragon-Env").ok();
                let out = hidden_cmd("git.exe")
                    .args([
                        "clone",
                        "--depth",
                        "1",
                        "https://github.com/OneDragon-Anything/ZenlessZoneZero-OneDragon.git",
                        &target.to_string_lossy(),
                    ])
                    .output()
                    .map_err(|e| format!("Failed to clone OneDragon (is Git installed?): {e}"))?;
                if !out.status.success() {
                    let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
                    return Err(format!("OneDragon clone failed: {err}"));
                }
                emit_dep_progress(ev_ref, "bot_onedragon", "OneDragon", "done", "OneDragon cloned", Some(100));
                return Ok("Cloned ZenlessZoneZero-OneDragon into C:\\Automation\\bots\\OneDragon-Env".to_string());
            }
            crate::runner::update_bot_silent_pub("ZenlessZoneZero".to_string(), None, Some("bot_onedragon"), ev_ref)
        }
        _ => Err(format!("Unknown dependency id: {id}")),
    }
}

/* ===========================
   BACKUP EXPORT & IMPORT (NO SECRETS)
=========================== */

pub fn export_halcyon_backup_sync() -> Result<String, String> {
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(r"C:\Automation"))
        .join("Halcyon");

    let paths_config = load_paths_config_sync();
    let ui_state: serde_json::Value = fs::read_to_string(base.join("ui_state.json"))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(serde_json::Value::Null);
    let routines: serde_json::Value = fs::read_to_string(base.join("routines.json"))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| serde_json::Value::Array(Vec::new()));

    let bundle = serde_json::json!({
        "schema": "halcyon-backup-v1",
        "version": env!("CARGO_PKG_VERSION"),
        "exported_at": crate::runner::now_iso_like(),
        "paths_config": paths_config,
        "ui_state": ui_state,
        "routines": routines,
    });

    serde_json::to_string_pretty(&bundle)
        .map_err(|e| format!("Failed to serialize backup: {e}"))
}

pub fn import_halcyon_backup_sync(json_str: String) -> Result<String, String> {
    let parsed: serde_json::Value = serde_json::from_str(json_str.trim())
        .map_err(|e| format!("Invalid backup JSON: {e}"))?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| "Backup file must be a JSON object.".to_string())?;
    if obj.get("schema").and_then(|v| v.as_str()) != Some("halcyon-backup-v1") {
        return Err("Unrecognized backup file format (expected halcyon-backup-v1).".to_string());
    }

    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(r"C:\Automation"))
        .join("Halcyon");
    fs::create_dir_all(&base)
        .map_err(|e| format!("Could not prepare Halcyon config folder: {e}"))?;

    let mut restored: Vec<String> = Vec::new();

    if let Some(pc) = obj.get("paths_config") {
        if let Ok(cfg) = serde_json::from_value::<PathsConfig>(pc.clone()) {
            save_paths_config_sync(&cfg)?;
            restored.push("paths".to_string());
        }
    }
    if let Some(ui) = obj.get("ui_state") {
        if ui.is_object() {
            let text = serde_json::to_string_pretty(ui)
                .map_err(|e| format!("Failed to serialize UI state: {e}"))?;
            fs::write(base.join("ui_state.json"), text)
                .map_err(|e| format!("Failed to write ui_state.json: {e}"))?;
            restored.push("preferences & layout".to_string());
        }
    }
    if let Some(rt) = obj.get("routines") {
        if let Some(arr) = rt.as_array() {
            let text = serde_json::to_string_pretty(rt)
                .map_err(|e| format!("Failed to serialize routines: {e}"))?;
            fs::write(base.join("routines.json"), text)
                .map_err(|e| format!("Failed to write routines.json: {e}"))?;
            restored.push(format!("{} routine{}", arr.len(), if arr.len() == 1 { "" } else { "s" }));
        }
    }

    if restored.is_empty() {
        return Err("Backup file did not contain any restorable sections.".to_string());
    }

    Ok(format!("Restored {}.", restored.join(", ")))
}
