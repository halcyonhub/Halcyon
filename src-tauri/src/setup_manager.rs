use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock, RwLock};
use std::time::{Duration, Instant};

use crate::events::{ActivityProgressEvent, EventSink};
use crate::runner::hidden_cmd;

pub const DEFAULT_WORKSPACE_ROOT: &str = r"C:\Halcyon";
pub const LEGACY_WORKSPACE_ROOT: &str = r"C:\Automation";

/// Pick the best default workspace root on this machine when no `paths.json` exists yet:
/// - Prefer `C:\Halcyon` if it already exists.
/// - Keep `C:\Automation` if an existing legacy workspace is already on disk.
/// - Default to `C:\Halcyon` on fresh installs.
pub fn default_workspace_root_str() -> String {
    if Path::new(DEFAULT_WORKSPACE_ROOT).exists() {
        return DEFAULT_WORKSPACE_ROOT.to_string();
    }
    if Path::new(LEGACY_WORKSPACE_ROOT).exists() {
        return LEGACY_WORKSPACE_ROOT.to_string();
    }
    DEFAULT_WORKSPACE_ROOT.to_string()
}

pub fn normalize_dir_str(raw: &str) -> String {
    let trimmed = raw.trim().trim_matches('"');
    if trimmed.len() > 3 {
        trimmed.trim_end_matches(['\\', '/']).to_string()
    } else {
        trimmed.to_string()
    }
}

pub(crate) fn nkas_launcher(root: &Path) -> PathBuf {
    let batch = root.join("start_nkas.bat");
    if batch.is_file() {
        batch
    } else {
        root.join("nkas.exe")
    }
}

pub fn default_bot_exe_for_root(root: &Path, game_id: &str) -> String {
    let bots = root.join("bots");
    match game_id {
        "GenshinImpact" => bots
            .join("BetterGI")
            .join("BetterGI")
            .join("BetterGI.exe")
            .to_string_lossy()
            .to_string(),
        "StarRail" => bots.join("run_hsr_dailies.cmd").to_string_lossy().to_string(),
        "ZenlessZoneZero" => bots
            .join("run_zzz_onedragon.cmd")
            .to_string_lossy()
            .to_string(),
        "Endfield" => bots
            .join("MaaEnd")
            .join("MaaEnd.exe")
            .to_string_lossy()
            .to_string(),
        "Arknights" => bots
            .join("MAA")
            .join("MAA.exe")
            .to_string_lossy()
            .to_string(),
        "Nikke" => nkas_launcher(&bots.join("NKAS"))
            .to_string_lossy()
            .to_string(),
        "FateGrandOrder" => bots
            .join("MaaFgo")
            .join("MaaFgo.exe")
            .to_string_lossy()
            .to_string(),
        _ => String::new(),
    }
}

pub fn automation_root_dir() -> PathBuf {
    let root = load_paths_config_sync().automation_root;
    let trimmed = root.trim();
    if trimmed.is_empty() {
        PathBuf::from(default_workspace_root_str())
    } else {
        PathBuf::from(trimmed)
    }
}

pub fn runner_script_path() -> PathBuf {
    let script = load_paths_config_sync().runner_script;
    let trimmed = script.trim();
    if trimmed.is_empty() {
        automation_root_dir().join("run_gacha_dailies.ps1")
    } else {
        PathBuf::from(trimmed)
    }
}

pub fn bots_dir() -> PathBuf {
    automation_root_dir().join("bots")
}

pub fn logs_dir() -> PathBuf {
    automation_root_dir().join("logs")
}

pub fn screenshots_dir() -> PathBuf {
    automation_root_dir().join("screenshots")
}

fn default_paths_for_root(root_str: &str) -> PathsConfig {
    let root = Path::new(root_str);
    let mut games = HashMap::new();
    games.insert(
        "GenshinImpact".to_string(),
        GamePathOverride {
            game_exe: r"D:\Collapse\GIGlb\Genshin Impact game\GenshinImpact.exe".to_string(),
            bot_exe: default_bot_exe_for_root(root, "GenshinImpact"),
        },
    );
    games.insert(
        "StarRail".to_string(),
        GamePathOverride {
            game_exe: r"D:\Collapse\SRGlb\Games\StarRail.exe".to_string(),
            bot_exe: default_bot_exe_for_root(root, "StarRail"),
        },
    );
    games.insert(
        "ZenlessZoneZero".to_string(),
        GamePathOverride {
            game_exe: r"D:\Collapse\ZZZGlb\ZenlessZoneZero Game\ZenlessZoneZero.exe".to_string(),
            bot_exe: default_bot_exe_for_root(root, "ZenlessZoneZero"),
        },
    );
    games.insert(
        "Endfield".to_string(),
        GamePathOverride {
            game_exe: r"D:\GRYPHLINK\games\EndField Game\Endfield.exe".to_string(),
            bot_exe: default_bot_exe_for_root(root, "Endfield"),
        },
    );
    games.insert(
        "Arknights".to_string(),
        GamePathOverride {
            game_exe: r"D:\YostarGames\Arknights_EN\Arknights.exe".to_string(),
            bot_exe: default_bot_exe_for_root(root, "Arknights"),
        },
    );
    games.insert(
        "Nikke".to_string(),
        GamePathOverride {
            game_exe: r"D:\NIKKE\NIKKE\game\nikke.exe".to_string(),
            bot_exe: default_bot_exe_for_root(root, "Nikke"),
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
            bot_exe: default_bot_exe_for_root(root, "FateGrandOrder"),
        },
    );
    games.insert(
        "SilverPalace".to_string(),
        GamePathOverride {
            game_exe: String::new(),
            bot_exe: String::new(),
        },
    );
    PathsConfig {
        automation_root: root_str.to_string(),
        runner_script: root
            .join("run_gacha_dailies.ps1")
            .to_string_lossy()
            .to_string(),
        games,
    }
}

/// Update `automation_root`, `runner_script`, and rebase any bot paths that pointed under
/// the previous root (or default `C:\Automation` / `C:\Halcyon`) to `new_root`.
pub fn rebase_paths_for_root(cfg: &mut PathsConfig, new_root: &str) {
    let clean_new = normalize_dir_str(new_root);
    let old_roots: Vec<String> = [
        normalize_dir_str(&cfg.automation_root),
        DEFAULT_WORKSPACE_ROOT.to_string(),
        LEGACY_WORKSPACE_ROOT.to_string(),
    ]
    .into_iter()
    .filter(|s| !s.is_empty())
    .collect();

    cfg.automation_root = clean_new.clone();
    cfg.runner_script = Path::new(&clean_new)
        .join("run_gacha_dailies.ps1")
        .to_string_lossy()
        .to_string();

    let new_root_path = Path::new(&clean_new);
    for (game_id, entry) in cfg.games.iter_mut() {
        let cur = entry.bot_exe.trim().to_string();
        if cur.is_empty() {
            let def = default_bot_exe_for_root(new_root_path, game_id);
            if !def.is_empty() {
                entry.bot_exe = def;
            }
            continue;
        }
        let cur_lower = cur.to_ascii_lowercase();
        let mut rebased = false;
        for old in &old_roots {
            let prefix = format!("{}\\", old.to_ascii_lowercase());
            if cur_lower.starts_with(&prefix) {
                let rel = &cur[old.len() + 1..];
                entry.bot_exe = new_root_path.join(rel).to_string_lossy().to_string();
                rebased = true;
                break;
            }
        }
        if !rebased && !Path::new(&cur).exists() {
            let def = default_bot_exe_for_root(new_root_path, game_id);
            if !def.is_empty() && Path::new(&def).exists() {
                entry.bot_exe = def;
            }
        }
    }
}

static PATHS_CONFIG_CACHE: OnceLock<RwLock<Option<PathsConfig>>> = OnceLock::new();
static PATHS_CONFIG_GEN: AtomicU64 = AtomicU64::new(1);

fn paths_cache() -> &'static RwLock<Option<PathsConfig>> {
    PATHS_CONFIG_CACHE.get_or_init(|| RwLock::new(None))
}

pub fn paths_config_generation() -> u64 {
    PATHS_CONFIG_GEN.load(Ordering::Acquire)
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct GamePathOverride {
    #[serde(default)]
    pub game_exe: String,
    #[serde(default)]
    pub bot_exe: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PathsConfig {
    pub automation_root: String,
    pub runner_script: String,
    #[serde(default)]
    #[cfg_attr(test, ts(type = "Record<string, GamePathOverride>"))]
    pub games: HashMap<String, GamePathOverride>,
}

impl Default for PathsConfig {
    fn default() -> Self {
        let root = default_workspace_root_str();
        default_paths_for_root(&root)
    }
}

fn paths_config_file() -> PathBuf {
    let base = std::env::var("APPDATA").unwrap_or_else(|_| default_workspace_root_str());
    PathBuf::from(base).join("Halcyon").join("paths.json")
}

fn normalize_paths_config(mut parsed: PathsConfig) -> PathsConfig {
    let root_str = if parsed.automation_root.trim().is_empty() {
        default_workspace_root_str()
    } else {
        normalize_dir_str(&parsed.automation_root)
    };
    let defaults = default_paths_for_root(&root_str);
    parsed.automation_root = defaults.automation_root;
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
    if let Some(entry) = parsed.games.get_mut("Nikke") {
        let path = Path::new(&entry.bot_exe);
        if path.file_name().is_some_and(|name| name.eq_ignore_ascii_case("nkas.exe")) {
            if let Some(root) = path.parent().filter(|dir| !dir.as_os_str().is_empty()) {
                entry.bot_exe = nkas_launcher(root).to_string_lossy().into_owned();
            }
        }
    }
    parsed
}

fn read_paths_config_from_disk() -> PathsConfig {
    let Ok(raw) = fs::read_to_string(paths_config_file()) else {
        return PathsConfig::default();
    };
    let trimmed = raw.trim_start_matches('\u{feff}');
    let Ok(parsed) = serde_json::from_str::<PathsConfig>(trimmed) else {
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
    crate::http_client::atomic_write(&path, text.as_bytes())
        .map_err(|e| format!("Failed to write paths.json: {e}"))?;
    let normalized = normalize_paths_config(cfg.clone());
    if let Ok(mut guard) = paths_cache().write() {
        *guard = Some(normalized);
    }
    PATHS_CONFIG_GEN.fetch_add(1, Ordering::AcqRel);
    Ok(())
}

fn first_existing_across_drives(rel_candidates: &[&str]) -> Option<String> {
    for drive in crate::game_detect::mounted_drives() {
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

const FGO_EMU_CACHE_TTL: Duration = Duration::from_secs(30);
static FGO_EMU_CACHE: OnceLock<Mutex<Option<(u64, Instant, Option<String>)>>> = OnceLock::new();

pub(crate) fn detect_fgo_emulator_exe() -> Option<String> {
    let cur_gen = paths_config_generation();
    let cache = FGO_EMU_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some((cached_gen, at, ref cached_val)) = *guard {
            if cached_gen == cur_gen && at.elapsed() < FGO_EMU_CACHE_TTL {
                return cached_val.clone();
            }
        }
    }

    let found = detect_fgo_emulator_exe_uncached();
    if let Ok(mut guard) = cache.lock() {
        *guard = Some((cur_gen, Instant::now(), found.clone()));
    }
    found
}

fn detect_fgo_emulator_exe_uncached() -> Option<String> {
    if let Some(found) = crate::game_detect::detect_fgo_emulator_from_uninstall() {
        return Some(found);
    }
    if let Some(found) = first_existing_across_drives(FGO_EMULATOR_CANDIDATES) {
        return Some(found);
    }

    // Fallback: inspect MaaFgo's mxu-MaaFgo.json ADB path if installed in a custom directory
    let mxu_path = crate::bot_config::resolve_maafgo_root_opt()
        .unwrap_or_else(|| bots_dir().join("MaaFgo"))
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
    let _ = crate::bot_config::sync_all_bot_game_paths_if_missing();
    Ok(load_paths_config_sync())
}

pub fn set_workspace_root_sync(new_root: String, scaffold: bool) -> Result<PathsConfig, String> {
    let clean = normalize_dir_str(&new_root);
    if clean.is_empty() {
        return Err("Workspace folder path cannot be empty.".to_string());
    }
    let mut cfg = load_paths_config_sync();
    rebase_paths_for_root(&mut cfg, &clean);
    if scaffold {
        ensure_workspace_scaffold(Path::new(&cfg.automation_root))?;
    }
    save_and_reload_paths_config_sync(cfg)
}

/// Current version marker embedded in `STARTER_RUNNER_SCRIPT`.
pub const STARTER_RUNNER_VERSION: u32 = 21;

/// Starter `run_gacha_dailies.ps1` template using `$PSScriptRoot` so any custom install folder
/// (`C:\Halcyon`, `D:\Halcyon`, etc.) works out of the box with hidden bot windows.
/// Must remain 100% pure ASCII so Windows PowerShell 5.1 parses it identically without a UTF-8 BOM.
pub const STARTER_RUNNER_SCRIPT: &str = r#"<#
.SYNOPSIS
    Halcyon modular gacha daily automation runner.
#>
# HALCYON-RUNNER-VERSION: 21
[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)]
    [string]$Game = "All",

    [Parameter(Mandatory = $false)]
    [switch]$CleanupOnly,

    [Parameter(Mandatory = $false)]
    [switch]$SkipScreenshot,

    [Parameter(Mandatory = $false)]
    [switch]$SkipCleanup,

    [Parameter(Mandatory = $false)]
    [string]$ScreenshotDir = "",

    [Parameter(Mandatory = $false)]
    [string]$LogDir = "",

    [Parameter(Mandatory = $false)]
    [string]$HideBotWindows = "auto"
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ScriptRoot = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
if (-not $ScreenshotDir) { $ScreenshotDir = Join-Path $ScriptRoot "screenshots" }
if (-not $LogDir) { $LogDir = Join-Path $ScriptRoot "logs" }
$BotsRoot = Join-Path $ScriptRoot "bots"

function Resolve-HideBotWindows {
    param([string]$Mode)
    $m = if ($Mode) { $Mode.Trim().ToLowerInvariant() } else { "auto" }
    if ($m -in @("true", "1", "yes", "on")) { return $true }
    if ($m -in @("false", "0", "no", "off")) { return $false }
    try {
        $uiPath = Join-Path $env:APPDATA "Halcyon\ui_state.json"
        if (Test-Path -LiteralPath $uiPath) {
            $parsed = Get-Content -LiteralPath $uiPath -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($null -ne $parsed -and $null -ne $parsed.prefs -and $null -ne $parsed.prefs.hideBotWindows) {
                return [bool]$parsed.prefs.hideBotWindows
            }
        }
    } catch {}
    return $true
}

$ShouldHideBotWindows = Resolve-HideBotWindows -Mode $HideBotWindows

if ($ShouldHideBotWindows -and -not ([System.Management.Automation.PSTypeName]'HalcyonBotWindowHider').Type) {
    $hiderSource = @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class HalcyonBotWindowHider
{
    private const uint TH32CS_SNAPPROCESS = 0x00000002;
    private const int SW_HIDE = 0;
    private const int GWL_EXSTYLE = -20;
    private const uint WS_EX_TRANSPARENT = 0x00000020;
    private const uint WS_EX_LAYERED = 0x00080000;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct PROCESSENTRY32W
    {
        public uint dwSize;
        public uint cntUsage;
        public uint th32ProcessID;
        public IntPtr th32DefaultHeapID;
        public uint th32ModuleID;
        public uint cntThreads;
        public uint th32ParentProcessID;
        public int pcPriClassBase;
        public uint dwFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
        public string szExeFile;
    }

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr CreateToolhelp32Snapshot(uint dwFlags, uint th32ProcessID);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool Process32FirstW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool Process32NextW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr hObject);
    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")]
    private static extern int GetWindowLong(IntPtr hWnd, int nIndex);
    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    private static extern bool AllowSetForegroundWindow(uint dwProcessId);
    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")]
    private static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);

    private static bool IsClickThroughOverlay(IntPtr hWnd)
    {
        uint exStyle = (uint)GetWindowLong(hWnd, GWL_EXSTYLE);
        const uint overlayFlags = WS_EX_TRANSPARENT | WS_EX_LAYERED;
        return (exStyle & overlayFlags) == overlayFlags;
    }

    public static void HideBotWindows(int rootPid, string[] extraBotExes, string[] excludedExes)
    {
        HideBotWindows(rootPid, extraBotExes, excludedExes, null);
    }

    public static void HideBotWindows(int rootPid, string[] extraBotExes, string[] excludedExes, string[] gameExes)
    {
        IntPtr snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if (snap == IntPtr.Zero || snap == new IntPtr(-1)) return;
        HashSet<string> extraSet = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (extraBotExes != null) foreach (string s in extraBotExes) if (!string.IsNullOrWhiteSpace(s)) extraSet.Add(s.Trim());
        HashSet<string> excludedSet = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (excludedExes != null) foreach (string s in excludedExes) if (!string.IsNullOrWhiteSpace(s)) excludedSet.Add(s.Trim());
        HashSet<string> gameSet = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (gameExes != null) foreach (string s in gameExes) if (!string.IsNullOrWhiteSpace(s)) gameSet.Add(s.Trim());
        Dictionary<uint, List<uint>> children = new Dictionary<uint, List<uint>>();
        Dictionary<uint, string> exeByPid = new Dictionary<uint, string>();
        HashSet<uint> targetPids = new HashSet<uint>();
        HashSet<uint> gamePids = new HashSet<uint>();
        try {
            PROCESSENTRY32W entry = new PROCESSENTRY32W();
            entry.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32W));
            if (Process32FirstW(snap, ref entry)) {
                do {
                    uint pid = entry.th32ProcessID;
                    uint ppid = entry.th32ParentProcessID;
                    string exe = entry.szExeFile ?? string.Empty;
                    List<uint> list;
                    if (!children.TryGetValue(ppid, out list)) { list = new List<uint>(); children[ppid] = list; }
                    list.Add(pid);
                    exeByPid[pid] = exe;
                    if (extraSet.Contains(exe) && !excludedSet.Contains(exe)) targetPids.Add(pid);
                    if (gameSet.Contains(exe)) gamePids.Add(pid);
                    entry.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32W));
                } while (Process32NextW(snap, ref entry));
            }
        } finally { CloseHandle(snap); }
        Queue<uint> queue = new Queue<uint>();
        HashSet<uint> seen = new HashSet<uint>();
        if (rootPid > 0) {
            uint r = (uint)rootPid;
            string rootExe;
            if (!exeByPid.TryGetValue(r, out rootExe) || !excludedSet.Contains(rootExe)) {
                targetPids.Add(r); queue.Enqueue(r); seen.Add(r);
            }
        }
        while (queue.Count > 0) {
            uint cur = queue.Dequeue();
            List<uint> kids;
            if (!children.TryGetValue(cur, out kids)) continue;
            foreach (uint kid in kids) {
                if (!seen.Add(kid)) continue;
                string exe;
                if (exeByPid.TryGetValue(kid, out exe) && excludedSet.Contains(exe)) continue;
                targetPids.Add(kid); queue.Enqueue(kid);
            }
        }
        if (targetPids.Count == 0) return;
        IntPtr fg = GetForegroundWindow();
        bool hidForeground = false;
        IntPtr firstGameHwnd = IntPtr.Zero;
        uint firstGamePid = 0;
        EnumWindows(delegate (IntPtr hWnd, IntPtr lParam) {
            if (!IsWindowVisible(hWnd)) return true;
            uint winPid = 0;
            GetWindowThreadProcessId(hWnd, out winPid);
            if (winPid == 0) return true;
            if (targetPids.Contains(winPid)) {
                if (IsClickThroughOverlay(hWnd)) return true;
                if (hWnd == fg) hidForeground = true;
                ShowWindowAsync(hWnd, SW_HIDE);
            } else if (firstGameHwnd == IntPtr.Zero && gamePids.Contains(winPid) && !IsIconic(hWnd) && !IsClickThroughOverlay(hWnd)) {
                firstGameHwnd = hWnd;
                firstGamePid = winPid;
            }
            return true;
        }, IntPtr.Zero);
        if (hidForeground && firstGameHwnd != IntPtr.Zero) {
            AllowSetForegroundWindow(firstGamePid);
            SetForegroundWindow(firstGameHwnd);
        }
    }
}
"@
    try { Add-Type -TypeDefinition $hiderSource -ErrorAction Stop | Out-Null } catch {}
}

if (-not ([System.Management.Automation.PSTypeName]'HalcyonPowerAwake').Type) {
    $awakeSource = @"
using System;
using System.Runtime.InteropServices;

public static class HalcyonPowerAwake
{
    [DllImport("kernel32.dll")]
    public static extern uint SetThreadExecutionState(uint esFlags);
}
"@
    try { Add-Type -TypeDefinition $awakeSource -ErrorAction Stop | Out-Null } catch {}
}

$NeverHideProcs = @(
    "GenshinImpact.exe", "YuanShen.exe", "StarRail.exe", "ZenlessZoneZero.exe", "BH3.exe",
    "Arknights.exe", "Arknights_EN_Gamelauncher.exe", "Endfield.exe",
    "nikke.exe", "nikke_launcher.exe", "tbs_browser.exe",
    "Client-Win64-Shipping.exe", "Wuthering Waves.exe", "Morimens.exe",
    "SilverPalaceClient-Win64-Shipping.exe", "SilverPalaceClient.exe",
    "Collapse.exe", "Launcher.exe", "HYP.exe", "steam.exe", "steamwebhelper.exe",
    "HD-Player.exe", "MuMuPlayer.exe", "MuMuNxMain.exe", "MuMuNxDevice.exe",
    "MuMuVMMHeadless.exe", "NemuPlayer.exe", "NemuHeadless.exe", "dnplayer.exe",
    "LdVBoxHeadless.exe", "MEmu.exe", "Halcyon.exe", "explorer.exe", "dwm.exe"
)

$BotExeNamesByGame = @{
    GenshinImpact   = @("BetterGI.exe")
    StarRail        = @("m7a.exe", "March7th Assistant.exe", "March7th Launcher.exe")
    ZenlessZoneZero = @("OneDragon-RuntimeLauncher.exe", "OneDragon-Launcher.exe")
    Arknights       = @("MAA.exe")
    Endfield        = @("MaaEnd.exe")
    Nikke           = @("nkas.exe")
    FateGrandOrder  = @("MaaFgo.exe", "mxu.exe")
    WutheringWaves  = @("ok-ww.exe")
}

$GameExeNamesByGame = @{
    GenshinImpact   = @("GenshinImpact.exe", "YuanShen.exe")
    StarRail        = @("StarRail.exe")
    ZenlessZoneZero = @("ZenlessZoneZero.exe")
    Arknights       = @("Arknights.exe")
    Endfield        = @("Endfield.exe")
    Nikke           = @("nikke.exe")
    FateGrandOrder  = @("MuMuPlayer.exe", "MuMuNxMain.exe", "dnplayer.exe", "HD-Player.exe", "MEmu.exe")
    WutheringWaves  = @("Client-Win64-Shipping.exe", "Wuthering Waves.exe")
    SilverPalace    = @("SilverPalaceClient-Win64-Shipping.exe", "SilverPalaceClient.exe")
}

# Load custom paths from Halcyon's paths.json when available
$HalcyonPaths = $null
try {
    $pf = Join-Path $env:APPDATA "Halcyon\paths.json"
    if (Test-Path -LiteralPath $pf) { $HalcyonPaths = Get-Content -LiteralPath $pf -Raw -Encoding UTF8 | ConvertFrom-Json }
} catch {}

function Get-BotPath([string]$GameKey, [string]$DefaultRel) {
    if ($HalcyonPaths -and $HalcyonPaths.games -and $HalcyonPaths.games.$GameKey -and $HalcyonPaths.games.$GameKey.bot_exe) {
        return [string]$HalcyonPaths.games.$GameKey.bot_exe
    }
    return Join-Path $BotsRoot $DefaultRel
}

function Test-MaaPcMode([string]$BotExePath) {
    # MAA runs its active profile, which may differ from either Halcyon path.
    try {
        $guiPath = Join-Path (Split-Path -Parent $BotExePath) "config\gui.new.json"
        if (Test-Path -LiteralPath $guiPath -PathType Leaf) {
            $native = Get-Content -LiteralPath $guiPath -Raw -Encoding UTF8 | ConvertFrom-Json -ErrorAction Stop
            $current = ([string]$native.Current).Trim()
            if (-not $current) { $current = "Default" }
            $gui = $native.Configurations.$current.Gui
            $connection = ([string]$gui.ConnectSettings.Config).Trim()
            $startPc = $gui.StartUpSettings.StartPcClient
            if ($connection -eq "PC" -or ($startPc -is [bool] -and $startPc)) { return $true }
            # Disabling automatic launch alone does not identify the connection.
            if ($connection) { return $false }
        }
    } catch {}
    $gameExe = ""
    try {
        $maaCfgPath = Join-Path $env:APPDATA "Halcyon\maa_config.json"
        if (Test-Path -LiteralPath $maaCfgPath -PathType Leaf) {
            $maaCfg = Get-Content -LiteralPath $maaCfgPath -Raw -Encoding UTF8 | ConvertFrom-Json -ErrorAction Stop
            $gameExe = ([string]$maaCfg.game_path).Trim()
        }
    } catch {}
    if (-not $gameExe) { $gameExe = ([string]$HalcyonPaths.games.Arknights.game_exe).Trim() }
    # Match bot_config::is_maa_pc_client_exe, including renamed PC clients.
    $name = ($gameExe -split '[\\/]')[-1].Trim()
    return $name.EndsWith(".exe", [StringComparison]::OrdinalIgnoreCase) -and $name -notin @(
        "HD-Player.exe", "MuMuPlayer.exe", "MuMuNxMain.exe", "MuMuNxDevice.exe", "MuMuVMMHeadless.exe",
        "NemuPlayer.exe", "NemuHeadless.exe", "dnplayer.exe", "Nox.exe", "LdVBoxHeadless.exe",
        "MEmu.exe", "adb.exe", "BlueStacks.exe"
    )
}

function Get-ArknightsCleanupProcs([string]$BotExePath) {
    if (Test-MaaPcMode $BotExePath) {
        return @("Arknights", "MAA")
    }
    return @("Arknights", "MAA", "HD-Player", "MuMuPlayer", "MuMuNxMain", "MuMuNxDevice", "dnplayer")
}

$nkasBotExe = Get-BotPath "Nikke" "NKAS\nkas.exe"
if ((Split-Path -Leaf $nkasBotExe) -eq "nkas.exe") {
    $nkasParent = Split-Path -Parent $nkasBotExe
    if ($nkasParent) {
        $nkasBatch = Join-Path $nkasParent "start_nkas.bat"
        if (Test-Path -LiteralPath $nkasBatch -PathType Leaf) { $nkasBotExe = $nkasBatch }
    }
}

$maaBotExe = Get-BotPath "Arknights" "MAA\MAA.exe"
$Games = [ordered]@{
    GenshinImpact = @{
        Enabled        = $true
        DisplayName    = "Genshin Impact"
        BotExe         = Get-BotPath "GenshinImpact" "BetterGI\BetterGI\BetterGI.exe"
        BotArgs        = @("startOneDragon")
        TimeoutMinutes = 60
        PostWaitSec    = 5
        CleanupProcs   = @("GenshinImpact", "YuanShen", "BetterGI")
    }
    StarRail = @{
        Enabled        = $true
        DisplayName    = "Honkai: Star Rail"
        BotExe         = Get-BotPath "StarRail" "run_hsr_dailies.cmd"
        BotArgs        = @()
        TimeoutMinutes = 25
        PostWaitSec    = 5
        CleanupProcs   = @("StarRail", "March7th Assistant", "March7th Launcher", "m7a")
    }
    ZenlessZoneZero = @{
        Enabled        = $true
        DisplayName    = "Zenless Zone Zero"
        BotExe         = Get-BotPath "ZenlessZoneZero" "run_zzz_onedragon.cmd"
        BotArgs        = @()
        TimeoutMinutes = 25
        PostWaitSec    = 5
        CleanupProcs   = @("ZenlessZoneZero", "OneDragon-RuntimeLauncher", "OneDragon-Launcher")
    }
    Arknights = @{
        Enabled        = $true
        DisplayName    = "Arknights"
        BotExe         = $maaBotExe
        BotArgs        = @()
        TimeoutMinutes = 35
        PostWaitSec    = 5
        CleanupProcs   = Get-ArknightsCleanupProcs $maaBotExe
    }
    Endfield = @{
        Enabled        = $true
        DisplayName    = "Arknights: Endfield"
        BotExe         = Get-BotPath "Endfield" "MaaEnd\MaaEnd.exe"
        BotArgs        = @("--autostart", "--instance", "Halcyon", "--quit-after-run")
        TimeoutMinutes = 35
        PostWaitSec    = 5
        CleanupProcs   = @("Endfield", "MaaEnd")
    }
    Nikke = @{
        Enabled        = $true
        DisplayName    = "Goddess of Victory: NIKKE"
        BotExe         = $nkasBotExe
        BotArgs        = @()
        TimeoutMinutes = 35
        PostWaitSec    = 5
        CleanupProcs   = @("nikke", "nikke_launcher", "nkas")
    }
    FateGrandOrder = @{
        Enabled        = $true
        DisplayName    = "Fate/Grand Order"
        BotExe         = Get-BotPath "FateGrandOrder" "MaaFgo\MaaFgo.exe"
        BotArgs        = @("--autostart", "--instance", "Halcyon", "--quit-after-run")
        TimeoutMinutes = 35
        PostWaitSec    = 5
        CleanupProcs   = @("MaaFgo", "mxu", "HD-Player", "MuMuPlayer", "MuMuNxMain", "MuMuNxDevice", "dnplayer")
    }
}

$GlobalCleanupProcs = @(
    "GenshinImpact", "YuanShen", "StarRail", "ZenlessZoneZero", "Arknights", "Endfield",
    "MaaEnd", "MaaFgo", "mxu", "nikke", "nikke_launcher", "nkas",
    "MAA", "BetterGI", "March7th Assistant", "March7th Launcher", "m7a", "OneDragon-RuntimeLauncher", "OneDragon-Launcher",
    "HD-Player", "MuMuPlayer", "MuMuNxMain", "MuMuNxDevice", "dnplayer"
)
$ProtectedProcs = @("Halcyon", "pwsh", "powershell", "WindowsTerminal", "conhost")

function Ensure-Directory([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { New-Item -ItemType Directory -Path $Path -Force | Out-Null }
}

function Save-DesktopScreenshot([string]$OutputPath, [string]$LatestPath) {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    $bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
    if ($bounds.Width -le 0 -or $bounds.Height -le 0) { $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds }
    $bitmap = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    try {
        $graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
        $bitmap.Save($OutputPath, [System.Drawing.Imaging.ImageFormat]::Png)
        if ($LatestPath) { Copy-Item -LiteralPath $OutputPath -Destination $LatestPath -Force }
    } finally {
        $graphics.Dispose()
        $bitmap.Dispose()
    }
    return $OutputPath
}

function Stop-TargetProcesses([string[]]$ProcessNames) {
    $stopped = @()
    foreach ($name in ($ProcessNames | Select-Object -Unique)) {
        if ($ProtectedProcs -contains $name) { continue }
        foreach ($p in (Get-Process -Name $name -ErrorAction SilentlyContinue)) {
            try {
                Stop-Process -Id $p.Id -Force -ErrorAction Stop
                $stopped += "$($p.ProcessName) (PID $($p.Id))"
            } catch {}
        }
    }
    return $stopped
}

Ensure-Directory $ScreenshotDir
Ensure-Directory $LogDir
$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"

if ($CleanupOnly) {
    $stopped = @(Stop-TargetProcesses $GlobalCleanupProcs)
    $result = [ordered]@{ mode = "cleanup"; timestamp = (Get-Date).ToString("o"); stopped = @($stopped); count = $stopped.Count; exit_code = 0 }
    Write-Output ($result | ConvertTo-Json -Depth 4)
    exit 0
}

$HalcyonEnabledGames = @()
try {
    $uf = Join-Path $env:APPDATA "Halcyon\ui_state.json"
    if (Test-Path -LiteralPath $uf) {
        $uiState = Get-Content -LiteralPath $uf -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($uiState -and $uiState.enabledGames) {
            $HalcyonEnabledGames = @($uiState.enabledGames | ForEach-Object { [string]$_ } | Where-Object { $_ -and $_.Trim().Length -gt 0 })
        }
    }
} catch {}

$targets = @()
if ($Game -ieq "All") {
    foreach ($k in $Games.Keys) {
        if (-not $Games[$k].Enabled) { continue }
        if ($HalcyonEnabledGames.Count -gt 0 -and -not ($HalcyonEnabledGames -contains $k)) { continue }
        if ($Games[$k].BotExe -and (Test-Path -LiteralPath $Games[$k].BotExe)) { $targets += $k }
    }
    if ($targets.Count -eq 0) {
        $errDetail = if ($HalcyonEnabledGames.Count -gt 0) {
            "No installed bot executables found for enabled games ($($HalcyonEnabledGames -join ', ')). Configure or install at least one bot in Halcyon."
        } else {
            "No installed bot executables found for any supported game. Install or configure at least one bot in Halcyon."
        }
        Write-Error $errDetail
        $emptyReport = [ordered]@{ mode = "dailies"; timestamp = (Get-Date).ToString("o"); exit_code = 5; error = $errDetail; results = @() }
        $utf8NoBom = [System.Text.UTF8Encoding]::new($false)
        $emptyJson = $emptyReport | ConvertTo-Json -Depth 4
        try {
            [System.IO.File]::WriteAllText((Join-Path $LogDir "run_${timestamp}.json"), $emptyJson, $utf8NoBom)
            [System.IO.File]::WriteAllText((Join-Path $LogDir "latest.json"), $emptyJson, $utf8NoBom)
        } catch {}
        Write-Output $emptyJson
        exit 5
    }
} else {
    $m = $Games.Keys | Where-Object { $_ -ieq $Game } | Select-Object -First 1
    if (-not $m) { Write-Error "Unknown game '$Game'"; exit 2 }
    $targets += $m
}

function Get-BotProcessNames([string]$GameKey) {
    $names = @()
    if ($BotExeNamesByGame.ContainsKey($GameKey)) {
        foreach ($exe in $BotExeNamesByGame[$GameKey]) {
            if ($exe) { $names += [System.IO.Path]::GetFileNameWithoutExtension($exe) }
        }
    }
    return $names
}

function Test-BetterGiOneDragonConfigured([string]$BotExePath) {
    try {
        $botDir = Split-Path -Parent $BotExePath
        $userDir = Join-Path $botDir "User"
        $cfgPath = Join-Path $userDir "config.json"
        $profileName = (-join ([char[]]@(0x9ED8, 0x8BA4, 0x914D, 0x7F6E)))
        if (Test-Path -LiteralPath $cfgPath) {
            $cfgRaw = Get-Content -LiteralPath $cfgPath -Raw -Encoding UTF8
            $cfgObj = $cfgRaw | ConvertFrom-Json
            if ($cfgObj.selectedOneDragonFlowConfigName -and "$($cfgObj.selectedOneDragonFlowConfigName)".Trim().Length -gt 0) {
                $profileName = "$($cfgObj.selectedOneDragonFlowConfigName)".Trim()
            }
        }
        $odPath = Join-Path (Join-Path $userDir "OneDragon") "${profileName}.json"
        if (-not (Test-Path -LiteralPath $odPath)) {
            return "BetterGI One-Dragon profile '$profileName' has not been configured yet. Open Genshin Impact -> Settings in Halcyon and enable at least one One-Dragon task."
        }
        $odRaw = Get-Content -LiteralPath $odPath -Raw -Encoding UTF8
        $odObj = $odRaw | ConvertFrom-Json
        $enabledCount = 0
        if ($odObj.TaskEnabledList) {
            foreach ($prop in $odObj.TaskEnabledList.PSObject.Properties) {
                if ($prop.Value -eq $true) { $enabledCount++ }
            }
        }
        if ($enabledCount -le 0) {
            return "BetterGI One-Dragon profile '$profileName' has 0 enabled tasks. Open Genshin Impact -> Settings in Halcyon and enable at least one One-Dragon task."
        }
    } catch {
        # Don't block launch if JSON parsing fails unexpectedly; let BetterGI run and report.
    }
    return $null
}

function New-U16([int[]]$Codes) {
    return (-join ([char[]]$Codes))
}

function Test-BetterGiZeroTasksInLog([string]$BotExePath, [datetime]$StartedAt) {
    try {
        $logDir = Join-Path (Split-Path -Parent $BotExePath) "log"
        if (-not (Test-Path -LiteralPath $logDir)) { return $false }
        $latestLog = Get-ChildItem -LiteralPath $logDir -Filter "*.log" -File -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if (-not $latestLog -or $latestLog.LastWriteTime -lt $StartedAt.AddSeconds(-2)) { return $false }
        $tail = ""
        $fs = New-Object System.IO.FileStream(
            $latestLog.FullName,
            [System.IO.FileMode]::Open,
            [System.IO.FileAccess]::Read,
            ([System.IO.FileShare]::ReadWrite -bor [System.IO.FileShare]::Delete)
        )
        try {
            $take = [int][Math]::Min([long]16384, $fs.Length)
            if ($take -gt 0) {
                $null = $fs.Seek($fs.Length - $take, [System.IO.SeekOrigin]::Begin)
                $buf = New-Object byte[] $take
                $n = $fs.Read($buf, 0, $take)
                if ($n -gt 0) { $tail = [System.Text.Encoding]::UTF8.GetString($buf, 0, $n) }
            }
        } finally {
            $fs.Dispose()
        }
        $noConfigMarker = New-U16 @(0x6CA1,0x6709,0x914D,0x7F6E,0x002C,0x9000,0x51FA,0x6267,0x884C,0x0021)
        $zeroTasksPrefix = New-U16 @(0x542F,0x7528,0x4EFB,0x52A1,0x603B,0x6570,0x91CF)
        $noEnabledMarker = New-U16 @(0x4E00,0x6761,0x9F99,0x914D,0x7F6E,0x4E2D,0x6CA1,0x6709,0x542F,0x7528,0x7684,0x4EFB,0x52A1)
        return (
            $tail.Contains($noConfigMarker) -or
            $tail.Contains($noEnabledMarker) -or
            $tail.Contains("one_dragon_no_enabled_task") -or
            ($tail -match ([regex]::Escape($zeroTasksPrefix) + ":\s*0"))
        )
    } catch {
        return $false
    }
}

# Active log-based completion & abort monitoring for bots that stay open idle in the tray/background.
# StarRail (m7a.exe / run_hsr_dailies.cmd) self-exits cleanly once MARCH7TH_NON_INTERACTIVE=1 is set.
# Monitored bots: GenshinImpact (BetterGI), ZenlessZoneZero (OneDragon), Arknights (MAA),
# Endfield (MaaEnd/MXU), FateGrandOrder (MaaFgo/MXU), Nikke (NKAS).
function Resolve-OneDragonLogDirs([string]$BotExePath) {
    $roots = New-Object System.Collections.Generic.List[string]
    $seen = @{}
    $addRoot = {
        param([string]$Candidate)
        if (-not $Candidate) { return }
        $clean = $Candidate.Trim().Trim('"')
        if ($clean -and -not $seen.ContainsKey($clean.ToLowerInvariant())) {
            $seen[$clean.ToLowerInvariant()] = $true
            [void]$roots.Add($clean)
        }
    }
    if ($BotExePath) {
        $parent = Split-Path -Parent $BotExePath
        if ($BotExePath -match '\.(cmd|bat)$' -and (Test-Path -LiteralPath $BotExePath)) {
            try {
                $cmdText = Get-Content -LiteralPath $BotExePath -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
                foreach ($pat in @('set\s+"?OD=([^"\r\n]+)"?', 'cd\s+/d\s+"([^"\r\n]+)"')) {
                    if ($cmdText -match $pat) { & $addRoot $Matches[1] }
                }
            } catch {}
        } else {
            & $addRoot $parent
        }
    }
    if ($BotsRoot) {
        $envRoot = Join-Path $BotsRoot "OneDragon-Env"
        if (Test-Path -LiteralPath $envRoot) {
            foreach ($d in (Get-ChildItem -LiteralPath $envRoot -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -like "ZenlessZoneZero-OneDragon*" })) {
                & $addRoot $d.FullName
            }
        }
        $direct = Join-Path $BotsRoot "OneDragon"
        if (Test-Path -LiteralPath $direct) { & $addRoot $direct }
    }
    $dirs = New-Object System.Collections.Generic.List[string]
    foreach ($r in $roots) {
        [void]$dirs.Add((Join-Path $r ".log"))
        [void]$dirs.Add((Join-Path $r "log"))
    }
    return [string[]]$dirs.ToArray()
}

function Get-BotLogTargets([string]$GameKey, [string]$BotExePath) {
    $botDir = if ($BotExePath) { Split-Path -Parent $BotExePath } else { "" }
    switch ($GameKey) {
        "GenshinImpact" {
            return @{ Dirs = @((Join-Path $botDir "log")); Patterns = @("*.log"); ExcludeRegex = $null }
        }
        "ZenlessZoneZero" {
            $dirs = Resolve-OneDragonLogDirs $BotExePath
            if ($dirs.Count -eq 0) { return $null }
            return @{ Dirs = $dirs; Patterns = @("log.txt"); ExcludeRegex = $null }
        }
        "Arknights" {
            return @{ Dirs = @((Join-Path $botDir "debug")); Patterns = @("gui.log", "asst.log"); ExcludeRegex = $null }
        }
        "Endfield" {
            return @{ Dirs = @((Join-Path $botDir "debug"), (Join-Path $botDir "logs")); Patterns = @("*.log"); ExcludeRegex = '^recognition-.*\.log$' }
        }
        "FateGrandOrder" {
            return @{ Dirs = @((Join-Path $botDir "debug"), (Join-Path $botDir "logs")); Patterns = @("*.log"); ExcludeRegex = '^recognition-.*\.log$' }
        }
        "Nikke" {
            return @{ Dirs = @((Join-Path $botDir "log")); Patterns = @("*.txt"); ExcludeRegex = '_(installer|webui)\.txt$' }
        }
        default { return $null }
    }
}

function Get-BotLogMatchingFiles($Targets) {
    $files = New-Object System.Collections.Generic.List[System.IO.FileInfo]
    if ($null -eq $Targets) { return $files }
    $seen = @{}
    foreach ($dir in $Targets.Dirs) {
        if (-not $dir -or -not (Test-Path -LiteralPath $dir)) { continue }
        foreach ($pat in $Targets.Patterns) {
            foreach ($f in (Get-ChildItem -LiteralPath $dir -Filter $pat -File -ErrorAction SilentlyContinue)) {
                if ($Targets.ExcludeRegex -and ($f.Name -imatch $Targets.ExcludeRegex)) { continue }
                $k = $f.FullName.ToLowerInvariant()
                if (-not $seen.ContainsKey($k)) {
                    $seen[$k] = $true
                    [void]$files.Add($f)
                }
            }
        }
    }
    return $files
}

function New-BotLogTracker([string]$GameKey, [string]$BotExePath, [datetime]$StartedAt) {
    $targets = Get-BotLogTargets $GameKey $BotExePath
    if ($null -eq $targets) { return $null }
    $offsets = @{}
    foreach ($f in (Get-BotLogMatchingFiles $targets)) {
        $offsets[$f.FullName.ToLowerInvariant()] = [long]$f.Length
    }
    return @{
        GameKey              = $GameKey
        Targets              = $targets
        StartedAt            = $StartedAt
        Offsets              = $offsets
        RunText              = ""
        AbortSignal          = $null
        DoneSeen             = $false
        NkasOneShot          = $false
        DeferredErrors       = [ordered]@{}
        MaaFailedChains      = [ordered]@{}
        MaaPendingLines      = @{}
        MaaActiveChain       = $null
        MaaThemeAttempt      = $null
        LastGuiError         = $null
    }
}

function Inspect-BotLogChunk($Tracker, [string]$Text, [string]$LogKey = "") {
    if ($null -eq $Tracker -or -not $Text) { return }
    switch ($Tracker.GameKey) {
        "GenshinImpact" {
            if ($null -eq $Tracker.AbortSignal) {
                $noCfg = New-U16 @(0x6CA1,0x6709,0x914D,0x7F6E,0x002C,0x9000,0x51FA,0x6267,0x884C,0x0021)
                $zeroTasks = New-U16 @(0x542F,0x7528,0x4EFB,0x52A1,0x603B,0x6570,0x91CF)
                $noEnabled = New-U16 @(0x4E00,0x6761,0x9F99,0x914D,0x7F6E,0x4E2D,0x6CA1,0x6709,0x542F,0x7528,0x7684,0x4EFB,0x52A1)
                $cfgNotFound = New-U16 @(0x672A,0x627E,0x5230,0x4E00,0x6761,0x9F99,0x914D,0x7F6E)
                if ($Text.Contains($noCfg) -or $Text.Contains($noEnabled) -or $Text.Contains("one_dragon_no_enabled_task") -or ($Text -match ([regex]::Escape($zeroTasks) + ":\s*0"))) {
                    $Tracker.AbortSignal = @{
                        Kind     = "config_incomplete"
                        Status   = "config_incomplete"
                        ExitCode = 5
                        Reason   = "BetterGI reported 0 enabled One-Dragon tasks. Open Genshin Impact -> Settings in Halcyon and enable at least one One-Dragon task."
                    }
                } elseif ($Text.Contains($cfgNotFound) -or $Text.Contains("one_dragon_config_not_found")) {
                    $Tracker.AbortSignal = @{
                        Kind     = "config_incomplete"
                        Status   = "config_incomplete"
                        ExitCode = 5
                        Reason   = "BetterGI could not find the selected One-Dragon profile. Open Genshin Impact -> Settings in Halcyon to configure it."
                    }
                } else {
                    $abortHit = Find-LastLogMarker $Text @(
                        @{ Marker = (New-U16 @(0x4EFB,0x52A1,0x88AB,0x53D6,0x6D88,0xFF0C,0x9000,0x51FA,0x6267,0x884C)); Reason = "BetterGI One-Dragon task was cancelled." },
                        @{ Marker = (New-U16 @(0x4E00,0x6761,0x9F99,0x5728,0x542F,0x52A8,0x9636,0x6BB5,0x88AB,0x53D6,0x6D88)); Reason = "BetterGI One-Dragon task was cancelled during startup." },
                        @{ Marker = (New-U16 @(0x4EFB,0x52A1,0x4E2D,0x65AD,0x003A,0x4EFB,0x52A1,0x88AB,0x53D6,0x6D88)); Reason = "BetterGI One-Dragon task was cancelled." },
                        @{ Marker = (New-U16 @(0x4EFB,0x52A1,0x4E2D,0x65AD,0x003A,0x622A,0x56FE,0x5668,0x672A,0x542F,0x52A8)); Reason = "BetterGI aborted because game capture did not start." },
                        @{ Marker = (New-U16 @(0x547D,0x4EE4,0x884C,0x542F,0x52A8,0x4E00,0x6761,0x9F99,0x5931,0x8D25)); Reason = "BetterGI failed to start One-Dragon from the command line." },
                        @{ Marker = (New-U16 @(0x4E00,0x6761,0x9F99,0x4EFB,0x52A1,0x5931,0x8D25,0xFF1A)); Reason = "BetterGI One-Dragon task failed." },
                        @{ Marker = "UnHandle Exception [FATAL]"; Reason = "BetterGI encountered a fatal unhandled exception." },
                        @{ Marker = (New-U16 @(0x53D1,0x751F,0x975E,0x81F4,0x547D,0x5F02,0x5E38,0xFF0C,0x5DF2,0x8BB0,0x5F55,0x65E5,0x5FD7,0xFF0C,0x8BF7,0x67E5,0x770B,0x65E5,0x5FD7,0x8BE6,0x60C5,0x3002)); Reason = "BetterGI stopped after an unhandled exception (check BetterGI log for details)." }
                    )
                    if ($abortHit.Index -ge 0) {
                        $Tracker.AbortSignal = @{ Kind = "aborted"; Status = "bot_aborted"; ExitCode = 6; Reason = $abortHit.Reason }
                    }
                }
            }

            $dailyUnclaimedQuoted = New-U16 @(0x68C0,0x67E5,0x6BCF,0x65E5,0x5956,0x52B1,0x7ED3,0x679C,0xFF1A,0x0022,0x672A,0x9886,0x53D6,0x0022)
            $dailyUnclaimedPlain = New-U16 @(0x68C0,0x67E5,0x6BCF,0x65E5,0x5956,0x52B1,0x7ED3,0x679C,0xFF1A,0x672A,0x9886,0x53D6)
            $craftResinFail = New-U16 @(0x5408,0x6210,0x6811,0x8102,0x6267,0x884C,0x5F02,0x5E38,0xFF1A)
            $craftingBenchRetry = New-U16 @(0x524D,0x5F80,0x5408,0x6210,0x53F0,0x9886,0x53D6,0x5956,0x52B1,0x6267,0x884C,0x5F02,0x5E38)
            $tpTimeout60 = New-U16 @(0x5355,0x6B21,0x4F20,0x9001,0x8D85,0x8FC7,0x0020,0x0036,0x0030,0x0020,0x79D2)
            $scriptGroupFail = New-U16 @(0x6267,0x884C,0x914D,0x7F6E,0x7EC4,0x4EFB,0x52A1,0x65F6,0x5931,0x8D25)
            $checkRewardsFail = New-U16 @(0x68C0,0x67E5,0x5956,0x52B1,0x5E76,0x901A,0x77E5,0x7684,0x4EFB,0x52A1,0x5F02,0x5E38)

            if ($Text.Contains($craftResinFail)) {
                $craftTp60 = $false
                foreach ($line in ($Text -split "\r?\n")) {
                    if ($line.Contains($craftResinFail) -and $line.Contains($tpTimeout60)) {
                        $craftTp60 = $true
                        break
                    }
                }
                $craftMsg = if ($craftTp60) {
                    "Craft Condensed Resin failed (teleport timed out after 60s)"
                } elseif ($Tracker.DeferredErrors.Contains("craft_resin_failed")) {
                    $Tracker.DeferredErrors["craft_resin_failed"]
                } else {
                    "Craft Condensed Resin failed"
                }
                $Tracker.DeferredErrors["craft_resin_failed"] = $craftMsg
            }
            if ($Text.Contains($tpTimeout60)) {
                foreach ($line in ($Text -split "\r?\n")) {
                    if ($line.Contains($tpTimeout60) -and -not $line.Contains($craftingBenchRetry) -and -not $line.Contains($craftResinFail)) {
                        $Tracker.DeferredErrors["teleport_timeout"] = "Teleport timed out after 60s"
                        break
                    }
                }
            }
            if ($Text.Contains($scriptGroupFail) -or ($Text.Contains("FileNotFoundException") -and $Text.Contains("ScriptGroup"))) {
                $sgMsg = if ($Text.Contains("FileNotFoundException")) {
                    "Custom script group task failed (missing ScriptGroup file)"
                } elseif ($Tracker.DeferredErrors.Contains("script_group_failed")) {
                    $Tracker.DeferredErrors["script_group_failed"]
                } else {
                    "Custom script group task failed"
                }
                $Tracker.DeferredErrors["script_group_failed"] = $sgMsg
            }
            if ($Text.Contains($dailyUnclaimedQuoted) -or $Text.Contains($dailyUnclaimedPlain)) {
                $Tracker.DeferredErrors["daily_unclaimed"] = "Daily commission rewards were not claimed"
            }
            if ($Text.Contains($checkRewardsFail)) {
                $Tracker.DeferredErrors["check_rewards_exception"] = "Daily reward verification failed"
            }

            $doneMarker = New-U16 @(0x4E00,0x6761,0x9F99,0x548C,0x914D,0x7F6E,0x7EC4,0x4EFB,0x52A1,0x7ED3,0x675F)
            if ($Text.Contains($doneMarker)) {
                $Tracker.DoneSeen = $true
            }
        }
        "ZenlessZoneZero" {
            if ($null -eq $Tracker.AbortSignal) {
                $abortHit = Find-LastLogMarker $Text @(
                    @{ Marker = ((New-U16 @(0x6307,0x4EE4)) + "[ " + (New-U16 @(0x4E00,0x6761,0x9F99)) + " ] " + (New-U16 @(0x6267,0x884C,0x5931,0x8D25))); Reason = "OneDragon failed to complete ZZZ One-Dragon tasks." },
                    @{ Marker = (New-U16 @(0x672A,0x627E,0x5230,0x53EF,0x4EE5,0x5728,0x4E00,0x6761,0x9F99,0x4E2D,0x8FD0,0x884C,0x7684,0x5B9E,0x4F8B)); Reason = "OneDragon found no enabled instance to run." },
                    @{ Marker = (New-U16 @(0x672A,0x627E,0x5230,0x6709,0x6548,0x7684,0x5B9E,0x4F8B)); Reason = "OneDragon could not find a valid instance." },
                    @{ Marker = ((New-U16 @(0x8FD0,0x884C,0x5E94,0x7528)) + " one_dragon " + (New-U16 @(0x5931,0x8D25))); Reason = "OneDragon raised an error while running one_dragon." },
                    @{ Marker = ((New-U16 @(0x521B,0x5EFA,0x5E94,0x7528)) + " one_dragon " + (New-U16 @(0x5931,0x8D25))); Reason = "OneDragon failed to initialize one_dragon." },
                    @{ Marker = ((New-U16 @(0x7B49,0x5F85,0x5E94,0x7528)) + " one_dragon " + (New-U16 @(0x521D,0x59CB,0x5316,0x8D85,0x65F6))); Reason = "OneDragon timed out waiting to initialize one_dragon." },
                    @{ Marker = (New-U16 @(0x8FD0,0x884C,0x524D,0x521D,0x59CB,0x5316,0x5931,0x8D25)); Reason = "OneDragon failed pre-run initialization." },
                    @{ Marker = (New-U16 @(0x672A,0x521D,0x59CB,0x5316,0x63A7,0x5236,0x5668)); Reason = "OneDragon aborted because the game controller was not initialized." }
                )
                if ($abortHit.Index -ge 0) {
                    $Tracker.AbortSignal = @{ Kind = "aborted"; Status = "bot_aborted"; ExitCode = 6; Reason = $abortHit.Reason }
                }
            }
            $okMarker = (New-U16 @(0x6307,0x4EE4)) + "[ " + (New-U16 @(0x4E00,0x6761,0x9F99)) + " ] " + (New-U16 @(0x6267,0x884C,0x6210,0x529F))
            if ($Text.Contains($okMarker)) {
                $Tracker.DoneSeen = $true
            }
        }
        "Arknights" {
            # gui.log and asst.log can both end mid-record on the same poll.
            $Text = [string]$Tracker.MaaPendingLines[$LogKey] + $Text
            $end = $Text.LastIndexOf("`n") + 1
            if ($end -lt $Text.Length) {
                $Tracker.MaaPendingLines[$LogKey] = $Text.Substring($end)
                if ($end -eq 0) { return }
                $Text = $Text.Substring(0, $end)
            } else {
                $Tracker.MaaPendingLines.Remove($LogKey)
            }
            if ($null -eq $Tracker.AbortSignal) {
                $abortHit = Find-LastLogMarker $Text @(
                    @{ Marker = "Post actions skipped, due to error tasks"; Reason = "MAA finished with task errors and skipped post-run actions." },
                    @{ Marker = "Assistant::append_callback | InitFailed"; Reason = "MAA core initialization failed." },
                    @{ Marker = "Assistant::append_callback | InternalError"; Reason = "MAA encountered an internal core error." },
                    @{ Marker = "Unhandled exception in task thread"; Reason = "MAA encountered an unhandled exception in its task thread." },
                    @{ Marker = "Unhandled out of memory in task thread"; Reason = "MAA ran out of memory during execution." },
                    @{ Marker = "Stop timeout, force resetting UI state"; Reason = "MAA timed out while stopping tasks." },
                    @{ Marker = "Startup auto-run canceled by user during countdown"; Reason = "MAA startup auto-run was cancelled." },
                    @{ Marker = "Skip startup auto-run due to broken resource"; Reason = "MAA skipped auto-run because its resource files are damaged." },
                    @{ Marker = "Resource loading failed"; Reason = "MAA failed to load its resource files." }
                )
                if ($abortHit.Index -ge 0) {
                    $Tracker.AbortSignal = @{ Kind = "aborted"; Status = "bot_aborted"; ExitCode = 6; Reason = $abortHit.Reason }
                }
            }
            foreach ($line in ($Text -split "\r?\n")) {
                # gui.log is polled first. Its post actions can arrive before we read
                # the corresponding final chain callback from asst.log.
                if ($line.Contains("Post actions: ")) {
                    $Tracker.DoneSeen = $true
                    $Tracker.LastGuiError = $null
                    continue
                }
                if ($line.Contains("Assistant::append_callback | AllTasksCompleted")) {
                    $Tracker.DoneSeen = $true
                    $Tracker.MaaThemeAttempt = $null
                    $Tracker.MaaActiveChain = $null
                    $Tracker.LastGuiError = $null
                    continue
                }
                if ($line.Contains("LinkStart Enter")) {
                    $Tracker.LastGuiError = $null
                    continue
                }
                if ($line -match '\[INF\]\[TaskQueueViewModel\]\s*(?:<\d+>\s*)?(?:Start task:|Running)' -or
                    $line -match '\[INF\]\[AsstProxy\]\s*(?:<\d+>\s*)?Start Task Chain:') {
                    $Tracker.LastGuiError = $null
                    continue
                }
                if ($line -match '\[ERR\]\[TaskQueueViewModel\]\s*(?:<\d+>\s*)?(.+)$') {
                    $guiErr = $Matches[1].Trim()
                    if ($guiErr -and
                        $guiErr -notmatch '^(?:Arknights PC Connection\b|Task error:|Error occurred,\s*Has returned\b|The task has finished,\s*but errors occurred\b)') {
                        $Tracker.LastGuiError = $guiErr
                    }
                    continue
                }
                if ($null -eq $Tracker.AbortSignal -and -not $Tracker.DoneSeen -and $Tracker.LastGuiError -and
                    ($line.Contains("LinkStart Exit") -or $line.Contains("Idle: false to true (called from SetStopped)"))) {
                    $Tracker.AbortSignal = @{
                        Kind     = "error"
                        Status   = "error"
                        ExitCode = 7
                        Reason   = "MAA failed: $($Tracker.LastGuiError)"
                    }
                    continue
                }
                if ($line -match 'Assistant::append_callback\s*\|\s*TaskChain(Start|Completed|Stopped|Error)\b\s*(.*)$') {
                    $eventName = $Matches[1]
                    $payload = $Matches[2]
                    $chain = $null
                    if ($payload.StartsWith("{")) {
                        # Older or malformed records still carry a usable event type.
                        try { $chain = ConvertFrom-Json -InputObject $payload -ErrorAction Stop } catch {}
                    }
                    $chainName = ([string]$chain.taskchain).Trim()
                    if ($eventName -eq "Stopped" -and $null -eq $Tracker.AbortSignal -and -not $Tracker.DoneSeen -and $chainName -ne "CloseDown") {
                        $Tracker.AbortSignal = @{ Kind = "aborted"; Status = "bot_aborted"; ExitCode = 6; Reason = "MAA task chain was stopped before completing." }
                    }
                    # Defer real chain errors until the queue finishes. A later chain's
                    # successful switch must never clear an already committed diagnosis.
                    if ($eventName -eq "Error") {
                        if ($chainName) {
                            $Tracker.MaaFailedChains[$chainName] = $true
                            $Tracker.DeferredErrors["task_chain"] = "MAA task errors: " + (@($Tracker.MaaFailedChains.Keys) -join ", ")
                        } elseif (-not $Tracker.DeferredErrors.Contains("task_chain")) {
                            $Tracker.DeferredErrors["task_chain"] = "MAA reported TaskChainError"
                        }
                        $attempt = $Tracker.MaaThemeAttempt
                        $active = $Tracker.MaaActiveChain
                        $sameChain = (-not $active.taskchain -or -not $chainName -or $active.taskchain -eq $chainName) -and
                                     ($null -eq $active.taskid -or $null -eq $chain.taskid -or $active.taskid -eq $chain.taskid)
                        if ($sameChain -and $attempt -and $attempt.Misses -gt 0 -and ($attempt.Misses -ge 2 -or $attempt.EntryFailed)) {
                            $Tracker.DeferredErrors["theme_switch"] = "MAA could not switch your custom Arknights Home UI theme to default -- switch to the Default Light theme in-game or re-sync MAA"
                        }
                    }
                    $Tracker.MaaThemeAttempt = $null
                    $Tracker.MaaActiveChain = if ($eventName -eq "Start") { $chain } else { $null }
                    continue
                }
                if (($line -match 'SwitchTheme@ToggleSettingsMenu' -and $line -match 'MatchTemplate|SubTaskStart|SubTaskCompleted|cur_task') -or
                    ($line -match '"task"\s*:\s*"ToggleSettingsMenu"' -and $line -match 'SubTaskStart|SubTaskCompleted')) {
                    $Tracker.MaaThemeAttempt = @{ Misses = 0; EntryFailed = $false }
                }
                if (-not $Tracker.MaaThemeAttempt) { continue }
                if ($line -match 'match_templ\s*\|\s*SwitchTheme@ChangeTheme[^\r\n]*score:\s*([0-9]+(?:\.[0-9]+)?)') {
                    $sc = 0.0
                    if ([double]::TryParse($Matches[1], [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$sc)) {
                        if ($sc -lt 0.8) {
                            $Tracker.MaaThemeAttempt.Misses++
                        } else {
                            $Tracker.MaaThemeAttempt = $null
                        }
                    }
                } elseif ($line -match 'SwitchTheme@(?:SelectLightTheme|ReturnTheme)' -and $line -match 'MatchTemplate|SubTaskStart|SubTaskCompleted') {
                    $Tracker.MaaThemeAttempt = $null
                } elseif ($line -match 'Sub error and not ignored\s+\S+-Entry\b') {
                    $Tracker.MaaThemeAttempt.EntryFailed = $true
                }
            }
            if ($Text -match '\bfatal task (?:error|failure|failed)\b|\btask (?:chain )?failed fatally\b|\[(?:FTL|FATAL)\][^\r\n]*\btask\b[^\r\n]*\bfail(?:ed|ure)\b' -or
                $Text.Contains("StartUpTask failed, start_game is not enabled, don't restart game and just fail")) {
                $Tracker.DeferredErrors["fatal_task"] = "MAA reported a fatal task failure"
            }
        }
        { $_ -in @("Endfield", "FateGrandOrder") } {
            $botLabel = if ($Tracker.GameKey -eq "Endfield") { "MaaEnd" } else { "MaaFgo" }
            $statePrefix = (New-U16 @(0x6536,0x5230)) + " state-changed" + (New-U16 @(0xFF0C,0x5DF2,0x5237,0x65B0,0x8FD0,0x884C,0x65F6,0x72B6,0x6001)) + ", kind: "
            if ($null -eq $Tracker.AbortSignal) {
                $abortHit = Find-LastLogMarker $Text @(
                    @{ Marker = (New-U16 @(0x81EA,0x52A8,0x6267,0x884C,0xFF1A,0x76EE,0x6807,0x5B9E,0x4F8B,0x4E0D,0x5B58,0x5728,0xFF0C,0x8DF3,0x8FC7,0x81EA,0x52A8,0x6267,0x884C)); Reason = "$botLabel skipped auto-run because the target instance does not exist." },
                    @{ Marker = (New-U16 @(0x6CA1,0x6709,0x53EF,0x6267,0x884C,0x7684,0x4EFB,0x52A1)); Reason = "$botLabel reported no runnable tasks." },
                    @{ Marker = (New-U16 @(0x4EFB,0x52A1,0x542F,0x52A8,0x5F02,0x5E38,0x003A)); Reason = "$botLabel failed to start its tasks." },
                    @{ Marker = ($statePrefix + "task-stopped"); Reason = "$botLabel tasks were stopped before completing." },
                    @{ Marker = (New-U16 @(0x4EFB,0x52A1,0x5DF2,0x505C,0x6B62,0xFF0C,0x8BF7,0x6C42,0x9000,0x51FA,0x5E94,0x7528)); Reason = "$botLabel tasks were stopped." }
                )
                if ($abortHit.Index -ge 0) {
                    $Tracker.AbortSignal = @{ Kind = "aborted"; Status = "bot_aborted"; ExitCode = 6; Reason = $abortHit.Reason }
                }
            }
            $autoQuit = New-U16 @(0x81EA,0x52A8,0x6267,0x884C,0x4EFB,0x52A1,0x5B8C,0x6210,0xFF0C,0x5173,0x95ED,0x81EA,0x8EAB)
            if ($Text.Contains($autoQuit) -or $Text.Contains($statePrefix + "tasks-completed")) {
                $Tracker.DoneSeen = $true
            }
        }
        "Nikke" {
            if ($null -eq $Tracker.AbortSignal) {
                $abortHit = Find-LastLogMarker $Text @(
                    @{ Marker = "Request human takeover"; Reason = "NKAS stopped and requested human takeover." },
                    @{ Marker = "RequestHumanTakeover"; Reason = "NKAS stopped and requested human takeover." },
                    @{ Marker = "Captcha required, please handle manually"; Reason = "NKAS stopped because a CAPTCHA requires manual intervention." },
                    @{ Marker = "Game offline, please relogin or input account"; Reason = "NKAS stopped because the NIKKE account is offline or needs login." },
                    @{ Marker = "Game page unknown"; Reason = "NKAS stopped on an unrecognized game page." },
                    @{ Marker = "Screen resolution not enough"; Reason = "NKAS stopped because screen resolution is too low." }
                )
                if ($abortHit.Index -ge 0) {
                    $Tracker.AbortSignal = @{ Kind = "aborted"; Status = "bot_aborted"; ExitCode = 6; Reason = $abortHit.Reason }
                }
            }
            # main.py logs this BEFORE idle_cleanup(). The one-shot wrapper exits
            # from wait_until only after the game and launcher have been handled.
            if (-not $Tracker.NkasOneShot -and $Text -match 'Wait until .+ for task ') {
                $Tracker.DoneSeen = $true
            }
        }
    }
}

function Update-BotLogTracker($Tracker) {
    if ($null -eq $Tracker) { return }
    $maxKeep = 32768
    foreach ($f in (Get-BotLogMatchingFiles $Tracker.Targets)) {
        $key = $f.FullName.ToLowerInvariant()
        $offset = if ($Tracker.Offsets.ContainsKey($key)) { [long]$Tracker.Offsets[$key] } else { [long]0 }
        try {
            $fs = New-Object System.IO.FileStream(
                $f.FullName,
                [System.IO.FileMode]::Open,
                [System.IO.FileAccess]::Read,
                ([System.IO.FileShare]::ReadWrite -bor [System.IO.FileShare]::Delete)
            )
            try {
                $len = $fs.Length
                if ($len -lt $offset) {
                    $Tracker.MaaPendingLines.Remove($key)
                    $offset = [long]0
                }
                if ($len -gt $offset) {
                    $avail = $len - $offset
                    if ($avail -gt 524288) {
                        $Tracker.MaaPendingLines.Remove($key)
                        $offset = $len - 524288
                        $avail = 524288
                    }
                    $null = $fs.Seek($offset, [System.IO.SeekOrigin]::Begin)
                    $buf = New-Object byte[] ([int]$avail)
                    $totalRead = 0
                    while ($totalRead -lt $buf.Length) {
                        $n = $fs.Read($buf, $totalRead, $buf.Length - $totalRead)
                        if ($n -le 0) { break }
                        $totalRead += $n
                    }
                    if ($totalRead -gt 0) {
                        $validLen = $totalRead
                        $scanStart = [Math]::Max(0, $totalRead - 3)
                        for ($i = $totalRead - 1; $i -ge $scanStart; $i--) {
                            $b = $buf[$i]
                            if (($b -band 0x80) -eq 0) { break }
                            if (($b -band 0xC0) -eq 0xC0) {
                                $expected = if (($b -band 0xF8) -eq 0xF0) { 4 } elseif (($b -band 0xF0) -eq 0xE0) { 3 } elseif (($b -band 0xE0) -eq 0xC0) { 2 } else { 1 }
                                if (($totalRead - $i) -lt $expected) { $validLen = $i }
                                break
                            }
                        }
                        if ($validLen -gt 0) {
                            $chunk = [System.Text.Encoding]::UTF8.GetString($buf, 0, $validLen)
                            if ($Tracker.GameKey -eq "Arknights") {
                                # Each callback and recognition score must be consumed only once.
                                Inspect-BotLogChunk $Tracker $chunk $key
                            } else {
                                $prevTail = if ($Tracker.RunText.Length -gt 512) {
                                    $Tracker.RunText.Substring($Tracker.RunText.Length - 512)
                                } else {
                                    $Tracker.RunText
                                }
                                $Tracker.RunText = $Tracker.RunText + $chunk
                                if ($Tracker.RunText.Length -gt $maxKeep) {
                                    $Tracker.RunText = $Tracker.RunText.Substring($Tracker.RunText.Length - $maxKeep)
                                }
                                Inspect-BotLogChunk $Tracker ($prevTail + $chunk)
                            }
                            $offset += $validLen
                        }
                    }
                }
                $Tracker.Offsets[$key] = $offset
            } finally {
                $fs.Dispose()
            }
        } catch {}
    }
}

function Find-LastLogMarker([string]$Text, [object[]]$Entries) {
    $bestIdx = -1
    $bestReason = $null
    foreach ($e in $Entries) {
        $idx = $Text.LastIndexOf([string]$e.Marker, [System.StringComparison]::Ordinal)
        if ($idx -gt $bestIdx) {
            $bestIdx = $idx
            $bestReason = [string]$e.Reason
        }
    }
    return @{ Index = $bestIdx; Reason = $bestReason }
}

function Test-BotLogSignal($Tracker, [bool]$ProcessExited = $false, [switch]$Final) {
    if ($null -eq $Tracker) { return $null }
    if ($Tracker.GameKey -eq "Arknights" -and ($ProcessExited -or $Final)) {
        # A final callback can reach disk without a terminating newline.
        foreach ($key in @($Tracker.MaaPendingLines.Keys)) {
            Inspect-BotLogChunk $Tracker "`n" $key
        }
    }
    if ($null -ne $Tracker.AbortSignal) {
        return $Tracker.AbortSignal
    }
    $maaExited = $ProcessExited -and $Tracker.GameKey -eq "Arknights"
    if (($Tracker.DoneSeen -or $maaExited) -and $Tracker.DeferredErrors.Count -gt 0) {
        $botLabel = if ($Tracker.GameKey -eq "Arknights") { "MAA" } else { "BetterGI One-Dragon" }
        $summary = (@($Tracker.DeferredErrors.Values) -join "; ")
        return @{
            Kind     = "error"
            Status   = "error"
            ExitCode = 7
            Reason   = "$botLabel finished with errors: $summary."
        }
    }
    if ($Tracker.DoneSeen) {
        return @{ Kind = "success"; Status = "success"; ExitCode = 0; Reason = $null }
    }
    return $null
}

function Wait-BotGraceAfterSignal {
    param(
        $Tracker,
        $PrimaryProc,
        [string[]]$BotProcNames,
        [bool]$HandoffMode,
        [bool]$CanHide,
        [string[]]$ExtraBotExes,
        [string[]]$GameExes = @(),
        [int]$GraceMs = 7000
    )
    $graceSw = [System.Diagnostics.Stopwatch]::StartNew()
    $nextPollMs = 500
    $exitedNaturally = $false
    while ($graceSw.ElapsedMilliseconds -lt $GraceMs) {
        if ($CanHide) {
            $hidePid = if (-not $HandoffMode -and $null -ne $PrimaryProc) { $PrimaryProc.Id } else { 0 }
            try { [HalcyonBotWindowHider]::HideBotWindows($hidePid, $ExtraBotExes, $NeverHideProcs, $GameExes) } catch {}
        }
        if ($HandoffMode) {
            $alive = @(Get-Process -Name $BotProcNames -ErrorAction SilentlyContinue)
            if ($alive.Count -eq 0) { $exitedNaturally = $true; break }
            Start-Sleep -Milliseconds 250
        } else {
            if ($null -eq $PrimaryProc -or $PrimaryProc.WaitForExit(250)) {
                $exitedNaturally = $true
                break
            }
        }
        if ($graceSw.ElapsedMilliseconds -ge $nextPollMs) {
            Update-BotLogTracker $Tracker
            $nextPollMs = $graceSw.ElapsedMilliseconds + 500
        }
    }
    Update-BotLogTracker $Tracker
    return $exitedNaturally
}

function Stop-BotProcessGracefully {
    param(
        $PrimaryProc,
        [string[]]$BotProcNames,
        [int]$CleanCloseWaitMs = 2500
    )
    $targets = New-Object System.Collections.Generic.List[System.Diagnostics.Process]
    $seenIds = @{}
    if ($null -ne $PrimaryProc) {
        try {
            if (-not $PrimaryProc.HasExited) {
                $seenIds[$PrimaryProc.Id] = $true
                [void]$targets.Add($PrimaryProc)
            }
        } catch {}
    }
    if ($BotProcNames -and $BotProcNames.Count -gt 0) {
        foreach ($name in ($BotProcNames | Select-Object -Unique)) {
            if ($ProtectedProcs -contains $name) { continue }
            foreach ($p in (Get-Process -Name $name -ErrorAction SilentlyContinue)) {
                if (-not $seenIds.ContainsKey($p.Id)) {
                    $seenIds[$p.Id] = $true
                    [void]$targets.Add($p)
                }
            }
        }
    }
    if ($targets.Count -eq 0) { return }

    $sentClose = $false
    foreach ($p in $targets) {
        try {
            if (-not $p.HasExited -and $p.CloseMainWindow()) { $sentClose = $true }
        } catch {}
    }
    if ($sentClose -and $CleanCloseWaitMs -gt 0) {
        $closeSw = [System.Diagnostics.Stopwatch]::StartNew()
        while ($closeSw.ElapsedMilliseconds -lt $CleanCloseWaitMs) {
            $anyAlive = $false
            foreach ($p in $targets) {
                try {
                    if (-not $p.HasExited) { $anyAlive = $true; break }
                } catch {}
            }
            if (-not $anyAlive) { return }
            Start-Sleep -Milliseconds 150
        }
    }

    foreach ($p in $targets) {
        try {
            if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
        } catch {}
    }
    if ($BotProcNames -and $BotProcNames.Count -gt 0) {
        $null = Stop-TargetProcesses $BotProcNames
    }
    Start-Sleep -Milliseconds 150
}

# Mandatory, crash-safe pre-run display & language switching + post-run restoration.
# Shares %APPDATA%\Halcyon\active_game_env_backup.json with Halcyon's Rust backend.
$HalcyonEnvBackupPath = Join-Path (Join-Path $env:APPDATA "Halcyon") "active_game_env_backup.json"
$HalcyonDirectXPrefsSubkey = "Software\Microsoft\DirectX\UserGpuPreferences"
$HalcyonRegSubkeys = @{
    GenshinImpact   = "Software\miHoYo\Genshin Impact"
    StarRail        = "Software\Cognosphere\Star Rail"
    ZenlessZoneZero = "Software\miHoYo\ZenlessZoneZero"
    Endfield        = "Software\Gryphline\Endfield"
    Arknights       = "Software\Yostar\Arknights_EN"
    Nikke           = "Software\com_proximabeta\NIKKE"
}

function Read-HalcyonRegBinUtf8($RegKey, [string]$Name) {
    $raw = $RegKey.GetValue($Name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    if ($null -eq $raw) { return $null }
    if ($raw -is [string]) { return $raw.TrimEnd([char]0) }
    $bytes = [byte[]]$raw
    $len = $bytes.Length
    while ($len -gt 0 -and $bytes[$len - 1] -eq 0) { $len-- }
    return [System.Text.Encoding]::UTF8.GetString($bytes, 0, $len)
}

function Write-HalcyonRegBinUtf8($RegKey, [string]$Name, [string]$Text) {
    $utf8 = [System.Text.Encoding]::UTF8.GetBytes($Text)
    $bytes = New-Object byte[] ($utf8.Length + 1)
    [Array]::Copy($utf8, $bytes, $utf8.Length)
    $bytes[$utf8.Length] = 0
    $RegKey.SetValue($Name, $bytes, [Microsoft.Win32.RegistryValueKind]::Binary)
}

function Snapshot-HalcyonRegValue($RegKey, [string]$Name) {
    $raw = $RegKey.GetValue($Name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    if ($null -eq $raw) {
        return [ordered]@{ existed = $false; reg_type = 0; data_b64 = "" }
    }
    $kind = $RegKey.GetValueKind($Name)
    if ($kind -eq [Microsoft.Win32.RegistryValueKind]::DWord) {
        return [ordered]@{ existed = $true; reg_type = 4; data_b64 = [Convert]::ToBase64String([BitConverter]::GetBytes([int]$raw)) }
    } elseif ($kind -eq [Microsoft.Win32.RegistryValueKind]::QWord) {
        return [ordered]@{ existed = $true; reg_type = 11; data_b64 = [Convert]::ToBase64String([BitConverter]::GetBytes([long]$raw)) }
    } elseif ($kind -eq [Microsoft.Win32.RegistryValueKind]::String) {
        $bytes = [System.Text.Encoding]::Unicode.GetBytes(([string]$raw) + [char]0)
        return [ordered]@{ existed = $true; reg_type = 1; data_b64 = [Convert]::ToBase64String($bytes) }
    } else {
        return [ordered]@{ existed = $true; reg_type = 3; data_b64 = [Convert]::ToBase64String([byte[]]$raw) }
    }
}

function Restore-HalcyonRegValue($RegKey, [string]$Name, $Entry) {
    if (-not $Entry.existed) {
        $RegKey.DeleteValue($Name, $false)
        return
    }
    $bytes = [Convert]::FromBase64String([string]$Entry.data_b64)
    $rt = [int]$Entry.reg_type
    if ($rt -eq 4 -or ($rt -eq 0 -and $bytes.Length -eq 4)) {
        $RegKey.SetValue($Name, [BitConverter]::ToInt32($bytes, 0), [Microsoft.Win32.RegistryValueKind]::DWord)
    } elseif ($rt -eq 11 -and $bytes.Length -eq 8) {
        $RegKey.SetValue($Name, [BitConverter]::ToInt64($bytes, 0), [Microsoft.Win32.RegistryValueKind]::QWord)
    } elseif ($rt -eq 1) {
        $str = [System.Text.Encoding]::Unicode.GetString($bytes).TrimEnd([char]0)
        $RegKey.SetValue($Name, $str, [Microsoft.Win32.RegistryValueKind]::String)
    } else {
        $RegKey.SetValue($Name, [byte[]]$bytes, [Microsoft.Win32.RegistryValueKind]::Binary)
    }
}

function Load-HalcyonEnvBackup {
    $games = [ordered]@{}
    if (Test-Path -LiteralPath $HalcyonEnvBackupPath) {
        try {
            $parsed = Get-Content -LiteralPath $HalcyonEnvBackupPath -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($parsed -and $parsed.games) {
                foreach ($prop in $parsed.games.PSObject.Properties) {
                    $games[$prop.Name] = $prop.Value
                }
            }
        } catch {}
    }
    return [ordered]@{ version = 1; games = $games }
}

function Save-HalcyonEnvBackup($BackupObj) {
    if (-not $BackupObj -or -not $BackupObj.games -or $BackupObj.games.Count -eq 0) {
        if (Test-Path -LiteralPath $HalcyonEnvBackupPath) {
            Remove-Item -LiteralPath $HalcyonEnvBackupPath -Force -ErrorAction SilentlyContinue
        }
        return
    }
    $dir = Split-Path -Parent $HalcyonEnvBackupPath
    Ensure-Directory $dir
    $utf8NoBom = [System.Text.UTF8Encoding]::new($false)
    $json = $BackupObj | ConvertTo-Json -Depth 12
    $tmp = "${HalcyonEnvBackupPath}.tmp"
    [System.IO.File]::WriteAllText($tmp, $json, $utf8NoBom)
    Move-Item -LiteralPath $tmp -Destination $HalcyonEnvBackupPath -Force
}

$HalcyonJsonValPat = '(?:"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)'

function ConvertTo-HalcyonJsonToken($Val) {
    if ($null -eq $Val) { return "null" }
    return (ConvertTo-Json -Compress -Depth 8 $Val)
}

function Get-HalcyonJsonFieldToken([string]$Json, [string]$Key) {
    if (-not $Json) { return $null }
    $pat = '(?<!\\)"' + [regex]::Escape($Key) + '"\s*:\s*(' + $HalcyonJsonValPat + ')'
    $m = [regex]::Match($Json, $pat)
    if ($m.Success) { return $m.Groups[1].Value }
    return $null
}

function Snapshot-HalcyonJsonField([string]$Json, [string]$Key) {
    $tok = Get-HalcyonJsonFieldToken $Json $Key
    if ($null -eq $tok) {
        return [ordered]@{ existed = $false; value = $null }
    }
    try {
        $parsed = ('{"v":' + $tok + '}') | ConvertFrom-Json
        return [ordered]@{ existed = $true; value = $parsed.v }
    } catch {
        return [ordered]@{ existed = $false; value = $null }
    }
}

function Set-HalcyonJsonFieldToken([string]$Json, [string]$Key, [string]$RawToken) {
    if (-not $Json) { return $Json }
    $pat = '(?<!\\)"' + [regex]::Escape($Key) + '"\s*:\s*(' + $HalcyonJsonValPat + ')'
    $m = [regex]::Match($Json, $pat)
    if ($m.Success) {
        $g = $m.Groups[1]
        return ($Json.Substring(0, $g.Index) + $RawToken + $Json.Substring($g.Index + $g.Length))
    }
    if ($Json.TrimStart().StartsWith("{")) {
        $idx = $Json.IndexOf("{")
        $after = $Json.Substring($idx + 1).TrimStart()
        $sep = if ($after.StartsWith("}")) { "" } else { "," }
        return ($Json.Substring(0, $idx + 1) + '"' + $Key + '":' + $RawToken + $sep + $Json.Substring($idx + 1))
    }
    return $Json
}

function Remove-HalcyonJsonField([string]$Json, [string]$Key) {
    if (-not $Json) { return $Json }
    $k = [regex]::Escape($Key)
    $m = [regex]::Match($Json, ',\s*(?<!\\)"' + $k + '"\s*:\s*' + $HalcyonJsonValPat)
    if ($m.Success) {
        return ($Json.Substring(0, $m.Index) + $Json.Substring($m.Index + $m.Length))
    }
    $m2 = [regex]::Match($Json, '(?<!\\)"' + $k + '"\s*:\s*' + $HalcyonJsonValPat + '\s*,?')
    if ($m2.Success) {
        return ($Json.Substring(0, $m2.Index) + $Json.Substring($m2.Index + $m2.Length))
    }
    return $Json
}

function Restore-HalcyonJsonField([string]$Json, [string]$Key, $FieldBackup) {
    if ($null -eq $FieldBackup) { return $Json }
    if ($FieldBackup.existed) {
        return (Set-HalcyonJsonFieldToken $Json $Key (ConvertTo-HalcyonJsonToken $FieldBackup.value))
    }
    return (Remove-HalcyonJsonField $Json $Key)
}

function Snapshot-HalcyonGenshinGeneralDataExtra([string]$GenStr) {
    $extra = [ordered]@{
        gamma_value        = (Snapshot-HalcyonJsonField $GenStr "gammaValue")
        mini_map_config    = (Snapshot-HalcyonJsonField $GenStr "miniMapConfig")
        input_data_existed = $false
    }
    $inpTok = Get-HalcyonJsonFieldToken $GenStr "inputData"
    if ($inpTok -and $inpTok.StartsWith('"')) {
        try {
            $inpStr = [string](('{"v":' + $inpTok + '}') | ConvertFrom-Json).v
            if ($inpStr -and $inpStr.TrimStart().StartsWith("{")) {
                $extra["input_data_existed"] = $true
                $extra["mouse_sense_index"] = Snapshot-HalcyonJsonField $inpStr "mouseSenseIndex"
                $extra["mouse_sense_index_y"] = Snapshot-HalcyonJsonField $inpStr "mouseSenseIndexY"
                $extra["mouse_focus_sense_index"] = Snapshot-HalcyonJsonField $inpStr "mouseFocusSenseIndex"
                $extra["mouse_focus_sense_index_y"] = Snapshot-HalcyonJsonField $inpStr "mouseFocusSenseIndexY"
            }
        } catch {}
    }
    return $extra
}

function Apply-HalcyonGenshinGeneralData([string]$GenStr, [long]$LangInt) {
    if (-not $GenStr) { return $GenStr }
    $updated = Set-HalcyonJsonFieldToken $GenStr "deviceLanguageType" ([string]$LangInt)
    $updated = Set-HalcyonJsonFieldToken $updated "gammaValue" "2.200000047683716"
    $updated = Set-HalcyonJsonFieldToken $updated "miniMapConfig" "1"
    $inpTok = Get-HalcyonJsonFieldToken $updated "inputData"
    if ($inpTok -and $inpTok.StartsWith('"')) {
        try {
            $inpStr = [string](('{"v":' + $inpTok + '}') | ConvertFrom-Json).v
            if ($inpStr -and $inpStr.TrimStart().StartsWith("{")) {
                $inpStr = Set-HalcyonJsonFieldToken $inpStr "mouseSenseIndex" "2"
                $inpStr = Set-HalcyonJsonFieldToken $inpStr "mouseSenseIndexY" "2"
                $inpStr = Set-HalcyonJsonFieldToken $inpStr "mouseFocusSenseIndex" "2"
                $inpStr = Set-HalcyonJsonFieldToken $inpStr "mouseFocusSenseIndexY" "2"
                $updated = Set-HalcyonJsonFieldToken $updated "inputData" (ConvertTo-HalcyonJsonToken $inpStr)
            }
        } catch {}
    }
    return $updated
}

function Restore-HalcyonGenshinGeneralDataString([string]$GenStr, $LangBackup, $ExtraBackup) {
    if (-not $GenStr) { return $GenStr }
    $updated = $GenStr
    if ($LangBackup) {
        if ($LangBackup.existed) {
            $updated = Set-HalcyonJsonFieldToken $updated "deviceLanguageType" ([string]([long]$LangBackup.device_language_type))
        } else {
            $updated = Remove-HalcyonJsonField $updated "deviceLanguageType"
        }
    }
    if ($ExtraBackup) {
        if ($ExtraBackup.PSObject.Properties.Name -contains "gamma_value" -and $ExtraBackup.gamma_value) {
            $updated = Restore-HalcyonJsonField $updated "gammaValue" $ExtraBackup.gamma_value
        }
        if ($ExtraBackup.PSObject.Properties.Name -contains "mini_map_config" -and $ExtraBackup.mini_map_config) {
            $updated = Restore-HalcyonJsonField $updated "miniMapConfig" $ExtraBackup.mini_map_config
        }
        if ($ExtraBackup.PSObject.Properties.Name -contains "input_data_existed" -and $ExtraBackup.input_data_existed) {
            $inpTok = Get-HalcyonJsonFieldToken $updated "inputData"
            if ($inpTok -and $inpTok.StartsWith('"')) {
                try {
                    $inpStr = [string](('{"v":' + $inpTok + '}') | ConvertFrom-Json).v
                    if ($inpStr -and $inpStr.TrimStart().StartsWith("{")) {
                        if ($ExtraBackup.PSObject.Properties.Name -contains "mouse_sense_index" -and $ExtraBackup.mouse_sense_index) {
                            $inpStr = Restore-HalcyonJsonField $inpStr "mouseSenseIndex" $ExtraBackup.mouse_sense_index
                        }
                        if ($ExtraBackup.PSObject.Properties.Name -contains "mouse_sense_index_y" -and $ExtraBackup.mouse_sense_index_y) {
                            $inpStr = Restore-HalcyonJsonField $inpStr "mouseSenseIndexY" $ExtraBackup.mouse_sense_index_y
                        }
                        if ($ExtraBackup.PSObject.Properties.Name -contains "mouse_focus_sense_index" -and $ExtraBackup.mouse_focus_sense_index) {
                            $inpStr = Restore-HalcyonJsonField $inpStr "mouseFocusSenseIndex" $ExtraBackup.mouse_focus_sense_index
                        }
                        if ($ExtraBackup.PSObject.Properties.Name -contains "mouse_focus_sense_index_y" -and $ExtraBackup.mouse_focus_sense_index_y) {
                            $inpStr = Restore-HalcyonJsonField $inpStr "mouseFocusSenseIndexY" $ExtraBackup.mouse_focus_sense_index_y
                        }
                        $updated = Set-HalcyonJsonFieldToken $updated "inputData" (ConvertTo-HalcyonJsonToken $inpStr)
                    }
                } catch {}
            }
        }
    }
    return $updated
}

$HalcyonZzzSleepyHeader = [byte[]]@(0x00, 0x01, 0x00, 0x00, 0x00, 0xFF, 0xFF, 0xFF, 0xFF, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x06, 0x01, 0x00, 0x00, 0x00)
$HalcyonZzzSleepyMagic = [byte[]]@(0x55, 0x6E, 0xD1, 0x96, 0x74, 0xD1, 0x83, 0xCE, 0x95, 0x6E, 0x67, 0x69, 0x6E, 0xD0, 0xB5, 0x2E, 0x47, 0xD0, 0xB0, 0x6D, 0x65, 0xCE, 0x9F, 0x62, 0x6A, 0x65, 0xD1, 0x81, 0x74)

function Resolve-HalcyonZzzGeneralDataPath([string]$GameExePath) {
    if (-not $GameExePath) { return $null }
    $gameDir = Split-Path -Parent $GameExePath
    if (-not $gameDir) { return $null }
    $p1 = Join-Path $gameDir "ZenlessZoneZero_Data"
    $p2 = Join-Path $p1 "Persistent"
    $p3 = Join-Path $p2 "LocalStorage"
    return (Join-Path $p3 "GENERAL_DATA.bin")
}

function Read-HalcyonZzzGeneralData([string]$FilePath) {
    if (-not $FilePath -or -not (Test-Path -LiteralPath $FilePath -PathType Leaf)) { return $null }
    $raw = [System.IO.File]::ReadAllBytes($FilePath)
    if ($null -eq $raw -or $raw.Length -lt 24) { return $null }
    for ($h = 0; $h -lt 22; $h++) {
        if ($raw[$h] -ne $HalcyonZzzSleepyHeader[$h]) { return $null }
    }
    $pos = 22
    $encLen = 0
    $shift = 0
    while ($true) {
        if ($pos -ge $raw.Length -or $shift -ge 35) { return $null }
        $b = [int]$raw[$pos]
        $pos++
        if ($shift -eq 28 -and (($b -band 0x7F) -gt 0x0F)) { return $null }
        $encLen = $encLen -bor (($b -band 0x7F) -shl $shift)
        if (($b -band 0x80) -eq 0) { break }
        $shift += 7
    }
    if (($pos + $encLen + 1) -ne $raw.Length -or $raw[$pos + $encLen] -ne 0x0B) { return $null }
    $out = New-Object System.Collections.Generic.List[byte] $encLen
    $eepy = $false
    for ($i = 0; $i -lt $encLen; $i++) {
        $n = $i % 29
        $m = [int]$HalcyonZzzSleepyMagic[$n]
        $ch = ([int]$raw[$pos + $i]) -bxor $m
        if (($m -band 0xC0) -eq 0xC0) {
            $eepy = ($ch -ne 0)
        } else {
            if ($eepy) { $ch = ($ch + 0x40) -band 0xFF }
            [void]$out.Add([byte]$ch)
            $eepy = $false
        }
    }
    return [System.Text.Encoding]::UTF8.GetString($out.ToArray())
}

function Write-HalcyonZzzGeneralData([string]$FilePath, [string]$JsonText) {
    if (-not $FilePath -or $null -eq $JsonText) { return }
    $plain = [System.Text.Encoding]::UTF8.GetBytes($JsonText)
    $enc = New-Object System.Collections.Generic.List[byte] ($plain.Length + 64)
    $i = 0
    $j = 0
    while ($j -lt $plain.Length) {
        $n = $i % 29
        $m = [int]$HalcyonZzzSleepyMagic[$n]
        $ch = [int]$plain[$j]
        if (($m -band 0xC0) -eq 0xC0) {
            if ($ch -ge 0x40) {
                $ch = ($ch - 0x40) -band 0xFF
                $ep = 1
            } else {
                $ep = 0
            }
            [void]$enc.Add([byte]($ep -bxor $m))
            $i++
            $n = $i % 29
            $m = [int]$HalcyonZzzSleepyMagic[$n]
        }
        [void]$enc.Add([byte]($ch -bxor $m))
        $i++
        $j++
    }
    $buf = New-Object System.Collections.Generic.List[byte] (28 + $enc.Count)
    $buf.AddRange($HalcyonZzzSleepyHeader)
    $v = $enc.Count
    do {
        $b = $v -band 0x7F
        $v = $v -shr 7
        if ($v -ne 0) { $b = $b -bor 0x80 }
        [void]$buf.Add([byte]$b)
    } while ($v -ne 0)
    $buf.AddRange($enc)
    [void]$buf.Add([byte]0x0B)
    $tmp = "${FilePath}.halcyon.tmp"
    [System.IO.File]::WriteAllBytes($tmp, $buf.ToArray())
    Move-Item -LiteralPath $tmp -Destination $FilePath -Force
}

function Patch-HalcyonZzzGeneralDataLang([string]$FilePath, [long]$LangInt) {
    $json = Read-HalcyonZzzGeneralData $FilePath
    if ($null -eq $json) { return $false }
    $updated = Set-HalcyonJsonFieldToken $json "DeviceLanguageType" ([string]$LangInt)
    Write-HalcyonZzzGeneralData $FilePath $updated
    return $true
}

function Resolve-HalcyonGameExe([string]$GameKey) {
    try {
        if ($HalcyonPaths -and $HalcyonPaths.games -and $HalcyonPaths.games.$GameKey -and $HalcyonPaths.games.$GameKey.game_exe) {
            $cfgExe = ([string]$HalcyonPaths.games.$GameKey.game_exe).Trim()
            if ($cfgExe -and (Test-Path -LiteralPath $cfgExe -PathType Leaf)) { return $cfgExe }
        }
        if ($GameKey -eq "GenshinImpact") {
            foreach ($bgiCfg in @(
                (Join-Path (Join-Path (Join-Path (Join-Path $BotsRoot "BetterGI") "BetterGI") "User") "config.json"),
                (Join-Path (Join-Path (Join-Path $BotsRoot "BetterGI") "User") "config.json")
            )) {
                if (Test-Path -LiteralPath $bgiCfg -PathType Leaf) {
                    $obj = Get-Content -LiteralPath $bgiCfg -Raw -Encoding UTF8 -ErrorAction SilentlyContinue | ConvertFrom-Json
                    if ($obj -and $obj.genshinStartConfig -and $obj.genshinStartConfig.installPath) {
                        $cand = ([string]$obj.genshinStartConfig.installPath).Trim()
                        if ($cand -and (Test-Path -LiteralPath $cand -PathType Leaf)) { return $cand }
                    }
                }
            }
            try {
                $hypGi = (Get-ItemProperty -Path "HKCU:\Software\Cognosphere\HYP\1_0\hk4e_global" -ErrorAction SilentlyContinue).GameInstallPath
                if ($hypGi) {
                    $cand = Join-Path $hypGi "GenshinImpact.exe"
                    if (Test-Path -LiteralPath $cand -PathType Leaf) { return $cand }
                }
            } catch {}
            $rels = @(
                "Program Files\HoYoPlay\games\Genshin Impact game\GenshinImpact.exe",
                "HoYoPlay\games\Genshin Impact game\GenshinImpact.exe",
                "Games\HoYoPlay\games\Genshin Impact game\GenshinImpact.exe",
                "Collapse\GIGlb\Genshin Impact game\GenshinImpact.exe",
                "Program Files\Genshin Impact\Genshin Impact game\GenshinImpact.exe",
                "Games\Genshin Impact\Genshin Impact game\GenshinImpact.exe"
            )
            $drives = [System.IO.DriveInfo]::GetDrives() | Where-Object { $_.IsReady } | ForEach-Object { $_.Name.TrimEnd('\') }
            foreach ($drive in $drives) {
                foreach ($rel in $rels) {
                    $full = "${drive}\${rel}"
                    if (Test-Path -LiteralPath $full -PathType Leaf) { return $full }
                }
            }
        } elseif ($GameKey -eq "StarRail") {
            $m7aFullBase = Join-Path (Join-Path $BotsRoot "March7thAssistant") "March7thAssistant_full"
            $m7aRootBase = Join-Path $BotsRoot "March7thAssistant"
            $m7aCfgCandidates = @(
                (Join-Path (Join-Path $m7aFullBase "userdata") "config.yaml"),
                (Join-Path $m7aFullBase "config.yaml"),
                (Join-Path (Join-Path $m7aRootBase "userdata") "config.yaml"),
                (Join-Path $m7aRootBase "config.yaml")
            )
            foreach ($m7aCfg in $m7aCfgCandidates) {
                if (Test-Path -LiteralPath $m7aCfg -PathType Leaf) {
                    $raw = Get-Content -LiteralPath $m7aCfg -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
                    $m = [regex]::Match($raw, '(?m)^\s*game_path\s*:\s*([^\r\n#]+)')
                    if ($m.Success) {
                        $cand = $m.Groups[1].Value.Trim().Trim("'", '"')
                        if ($cand -and (Test-Path -LiteralPath $cand -PathType Leaf)) { return $cand }
                    }
                }
            }
            try {
                $hypHsr = (Get-ItemProperty -Path "HKCU:\Software\Cognosphere\HYP\1_0\hkrpg_global" -ErrorAction SilentlyContinue).GameInstallPath
                if ($hypHsr) {
                    $cand = Join-Path $hypHsr "StarRail.exe"
                    if (Test-Path -LiteralPath $cand -PathType Leaf) { return $cand }
                }
            } catch {}
            $rels = @(
                "Program Files\HoYoPlay\games\Star Rail Games\StarRail.exe",
                "HoYoPlay\games\Star Rail Games\StarRail.exe",
                "Games\HoYoPlay\games\Star Rail Games\StarRail.exe",
                "Collapse\SRGlb\Games\StarRail.exe",
                "Program Files\Star Rail\Games\StarRail.exe",
                "Games\Star Rail Games\StarRail.exe",
                "Games\Star Rail\StarRail.exe"
            )
            $drives = [System.IO.DriveInfo]::GetDrives() | Where-Object { $_.IsReady } | ForEach-Object { $_.Name.TrimEnd('\') }
            foreach ($drive in $drives) {
                foreach ($rel in $rels) {
                    $full = "${drive}\${rel}"
                    if (Test-Path -LiteralPath $full -PathType Leaf) { return $full }
                }
            }
        } elseif ($GameKey -eq "ZenlessZoneZero") {
            $odCandidates = New-Object System.Collections.Generic.List[string]
            $envRoot = Join-Path $BotsRoot "OneDragon-Env"
            if (Test-Path -LiteralPath $envRoot) {
                $dirs = Get-ChildItem -LiteralPath $envRoot -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -like "ZenlessZoneZero-OneDragon*" }
                foreach ($d in $dirs) { [void]$odCandidates.Add($d.FullName) }
            }
            foreach ($direct in @((Join-Path $BotsRoot "OneDragon"), $envRoot)) {
                if (Test-Path -LiteralPath $direct) { [void]$odCandidates.Add($direct) }
            }
            foreach ($odRoot in $odCandidates) {
                $odYml = Join-Path (Join-Path (Join-Path $odRoot "config") "01") "game_account.yml"
                if (Test-Path -LiteralPath $odYml -PathType Leaf) {
                    $raw = Get-Content -LiteralPath $odYml -Raw -Encoding UTF8 -ErrorAction SilentlyContinue
                    $m = [regex]::Match($raw, '(?m)^\s*game_path\s*:\s*([^\r\n#]+)')
                    if ($m.Success) {
                        $cand = $m.Groups[1].Value.Trim().Trim("'", '"')
                        if ($cand -and (Test-Path -LiteralPath $cand -PathType Leaf)) { return $cand }
                    }
                }
            }
            try {
                $hypZzz = (Get-ItemProperty -Path "HKCU:\Software\Cognosphere\HYP\1_0\nap_global" -ErrorAction SilentlyContinue).GameInstallPath
                if ($hypZzz) {
                    $cand = Join-Path $hypZzz "ZenlessZoneZero.exe"
                    if (Test-Path -LiteralPath $cand -PathType Leaf) { return $cand }
                }
            } catch {}
            $rels = @(
                "Program Files\HoYoPlay\games\ZenlessZoneZero Game\ZenlessZoneZero.exe",
                "HoYoPlay\games\ZenlessZoneZero Game\ZenlessZoneZero.exe",
                "Games\HoYoPlay\games\ZenlessZoneZero Game\ZenlessZoneZero.exe",
                "Collapse\ZZZGlb\ZenlessZoneZero Game\ZenlessZoneZero.exe",
                "ZenlessZoneZero\ZenlessZoneZero Game\ZenlessZoneZero.exe",
                "Games\ZenlessZoneZero\ZenlessZoneZero Game\ZenlessZoneZero.exe",
                "Games\ZenlessZoneZero Game\ZenlessZoneZero.exe"
            )
            $drives = [System.IO.DriveInfo]::GetDrives() | Where-Object { $_.IsReady } | ForEach-Object { $_.Name.TrimEnd('\') }
            foreach ($drive in $drives) {
                foreach ($rel in $rels) {
                    $full = "${drive}\${rel}"
                    if (Test-Path -LiteralPath $full -PathType Leaf) { return $full }
                }
            }
        } elseif ($GameKey -eq "Endfield") {
            $efCfg = Join-Path (Join-Path $env:APPDATA "Halcyon") "maaend_config.json"
            if (Test-Path -LiteralPath $efCfg -PathType Leaf) {
                $obj = Get-Content -LiteralPath $efCfg -Raw -Encoding UTF8 -ErrorAction SilentlyContinue | ConvertFrom-Json
                if ($obj -and $obj.game_path) {
                    $cand = ([string]$obj.game_path).Trim()
                    if ($cand -and (Test-Path -LiteralPath $cand -PathType Leaf)) { return $cand }
                }
            }
            $rels = @(
                "GRYPHLINK\games\EndField Game\Endfield.exe",
                "Program Files\GRYPHLINK\games\EndField Game\Endfield.exe",
                "Games\GRYPHLINK\games\EndField Game\Endfield.exe",
                "Games\EndField Game\Endfield.exe"
            )
            $drives = [System.IO.DriveInfo]::GetDrives() | Where-Object { $_.IsReady } | ForEach-Object { $_.Name.TrimEnd('\') }
            foreach ($drive in $drives) {
                foreach ($rel in $rels) {
                    $full = "${drive}\${rel}"
                    if (Test-Path -LiteralPath $full -PathType Leaf) { return $full }
                }
            }
        }
    } catch {}
    return $null
}

function Set-HalcyonAutoHdrOffToken([string]$Existing) {
    $tokens = New-Object System.Collections.Generic.List[string]
    $found = $false
    if ($null -ne $Existing -and $Existing.Length -gt 0) {
        foreach ($part in $Existing.Split(';')) {
            $trimmed = $part.Trim()
            if (-not $trimmed) { continue }
            $eqIdx = $trimmed.IndexOf('=')
            if ($eqIdx -gt 0 -and $trimmed.Substring(0, $eqIdx).Trim().Equals("AutoHDREnable", [System.StringComparison]::OrdinalIgnoreCase)) {
                if (-not $found) {
                    [void]$tokens.Add("AutoHDREnable=0")
                    $found = $true
                }
                continue
            }
            [void]$tokens.Add($trimmed)
        }
    }
    if (-not $found) {
        [void]$tokens.Add("AutoHDREnable=0")
    }
    return (($tokens -join ";") + ";")
}

function Snapshot-HalcyonAutoHdrValue([string]$ExePath, [string]$Subkey = $HalcyonDirectXPrefsSubkey) {
    $dxKey = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($Subkey, $false)
    if ($null -ne $dxKey) {
        try {
            $val = $dxKey.GetValue($ExePath, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
            if ($null -ne $val) {
                return [ordered]@{ value_name = $ExePath; existed = $true; original_value = [string]$val }
            }
        } finally {
            $dxKey.Dispose()
        }
    }
    return [ordered]@{ value_name = $ExePath; existed = $false; original_value = "" }
}

function Apply-HalcyonAutoHdrOff([string]$ExePath, [string]$Subkey = $HalcyonDirectXPrefsSubkey) {
    $dxKey = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($Subkey)
    if ($null -eq $dxKey) { return }
    try {
        $cur = $dxKey.GetValue($ExePath, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
        $curStr = if ($null -ne $cur) { [string]$cur } else { "" }
        $patched = Set-HalcyonAutoHdrOffToken $curStr
        $dxKey.SetValue($ExePath, $patched, [Microsoft.Win32.RegistryValueKind]::String)
    } finally {
        $dxKey.Dispose()
    }
}

function Restore-HalcyonAutoHdrValue($HdrBackup, [string]$Subkey = $HalcyonDirectXPrefsSubkey) {
    if ($null -eq $HdrBackup -or -not $HdrBackup.value_name) { return }
    $dxKey = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($Subkey, $true)
    if ($null -eq $dxKey) { return }
    try {
        if ($HdrBackup.existed) {
            $origVal = if ($null -ne $HdrBackup.original_value) { [string]$HdrBackup.original_value } else { "" }
            $dxKey.SetValue([string]$HdrBackup.value_name, $origVal, [Microsoft.Win32.RegistryValueKind]::String)
        } else {
            $dxKey.DeleteValue([string]$HdrBackup.value_name, $false)
        }
    } finally {
        $dxKey.Dispose()
    }
}

function Get-HalcyonUnityPrefsHash([string]$Name) {
    [uint64]$h = 5381
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($Name)
    foreach ($b in $bytes) {
        $h = (([uint64]($h * [uint64]33) -band 0xFFFFFFFFL) -bxor [uint64]$b) -band 0xFFFFFFFFL
    }
    return [uint32]$h
}

function Sync-HalcyonHoyoTosZhCn($RegKey) {
    if ($null -eq $RegKey) { return }
    $names = $RegKey.GetValueNames()
    if ($null -eq $names -or $names.Count -eq 0) { return }
    $pat = '^((?:MIHOYOSDK_PROTOCOL_SHOW_FLAG_|MIHOYOSDK_PROTOCOL_|MIHOYOSDK_USER_AGREEMENT_SHOW_FLAG_)(?:.*_)?)([a-z]{2}(?:-[a-z]{2})?)_h\d+$'
    foreach ($name in $names) {
        if ($name -cmatch $pat) {
            $prefix = $Matches[1]
            $lang = $Matches[2]
            if ($lang -ceq "zh-cn") { continue }
            $srcJson = Read-HalcyonRegBinUtf8 $RegKey $name
            if ([string]::IsNullOrWhiteSpace($srcJson)) { continue }
            $targetBase = "${prefix}zh-cn"
            $targetHash = Get-HalcyonUnityPrefsHash $targetBase
            $targetKey = "${targetBase}_h${targetHash}"
            $dstJson = Read-HalcyonRegBinUtf8 $RegKey $targetKey
            $shouldWrite = $false
            if ($null -eq $dstJson) {
                $shouldWrite = $true
            } else {
                $srcMajorM = [regex]::Match($srcJson, '(?<!\\)"major"\s*:\s*"?(-?\d+)"?')
                $dstMajorM = [regex]::Match($dstJson, '(?<!\\)"major"\s*:\s*"?(-?\d+)"?')
                if ($srcMajorM.Success -and $dstMajorM.Success) {
                    if ([long]$srcMajorM.Groups[1].Value -gt [long]$dstMajorM.Groups[1].Value) {
                        $shouldWrite = $true
                    }
                }
            }
            if ($shouldWrite) {
                $langPat = '(?<!\\)"language"\s*:\s*"' + [regex]::Escape($lang) + '"'
                $patched = [regex]::Replace($srcJson, $langPat, '"language":"zh-cn"', [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
                Write-HalcyonRegBinUtf8 $RegKey $targetKey $patched
            }
        }
    }
}

function Enter-HalcyonGameEnv([string]$GameKey, [string]$BotExePath) {
    try {
        if (-not $HalcyonRegSubkeys.ContainsKey($GameKey)) { return }
        $subkey = $HalcyonRegSubkeys[$GameKey]
        $autoHdrExe = if ($GameKey -in @("GenshinImpact", "StarRail", "ZenlessZoneZero", "Endfield")) { Resolve-HalcyonGameExe $GameKey } else { $null }
        $zzzGdPath = if ($GameKey -eq "ZenlessZoneZero" -and $autoHdrExe) { Resolve-HalcyonZzzGeneralDataPath $autoHdrExe } else { $null }
        $hasZzzGd = [bool]($zzzGdPath -and (Test-Path -LiteralPath $zzzGdPath -PathType Leaf))
        $reg = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($subkey, $true)
        if ($null -eq $reg -and -not $autoHdrExe -and -not $hasZzzGd) { return }
        try {
            $backup = Load-HalcyonEnvBackup
            # Double-crash guard: never overwrite an existing pre-bot backup for this game.
            if (-not $backup.games.Contains($GameKey)) {
                $keysToSnap = switch ($GameKey) {
                    "GenshinImpact" { @("Screenmanager Resolution Width_h182942802", "Screenmanager Resolution Height_h2627697771", "Screenmanager Fullscreen mode_h3630240806", "Screenmanager Is Fullscreen mode_h3981298716") }
                    "StarRail" { @("Screenmanager Resolution Width_h182942802", "Screenmanager Resolution Height_h2627697771", "Screenmanager Fullscreen mode_h3630240806", "Screenmanager Resolution Use Native_h1405027254", "GraphicsSettings_PCResolution_h431323223", "LanguageSettings_LocalTextLanguage_h2764291023") }
                    "ZenlessZoneZero" { @("Screenmanager Resolution Width_h182942802", "Screenmanager Resolution Height_h2627697771", "Screenmanager Resolution Width Default_h680557497", "Screenmanager Resolution Height Default_h1380706816", "Screenmanager Fullscreen mode_h3630240806", "Screenmanager Fullscreen mode Default_h401710285", "Screenmanager Resolution Use Native_h1405027254", "Screenmanager Resolution Use Native Default_h1405981789", "GraphicsSettings_PCResolution_h431323223") }
                    "Endfield" { @("Screenmanager Resolution Width_h182942802", "Screenmanager Resolution Height_h2627697771", "Screenmanager Fullscreen mode_h3630240806", "Screenmanager Resolution Use Native_h1405027254", "video_resolution_width_h583690364", "video_resolution_height_h2517654917", "video_full_screen_h1998742411", "language_text_change_h1448997164") }
                    "Arknights" { @("Screenmanager Resolution Width_h182942802", "Screenmanager Resolution Height_h2627697771", "Screenmanager Resolution Window Width_h2524650974", "Screenmanager Resolution Window Height_h1684712807", "Screenmanager Fullscreen mode_h3630240806", "Screenmanager Resolution Use Native_h1405027254") }
                    "Nikke" { @("Screenmanager Fullscreen mode_h3630240806") }
                    default { @() }
                }
                $vals = [ordered]@{}
                if ($null -ne $reg) {
                    foreach ($k in $keysToSnap) { $vals[$k] = Snapshot-HalcyonRegValue $reg $k }
                }
                $entry = [ordered]@{
                    game            = $GameKey
                    registry_subkey = $subkey
                    created_at      = (Get-Date).ToString("o")
                    values          = $vals
                }
                if ($null -ne $reg -and $GameKey -eq "GenshinImpact") {
                    $genStr = Read-HalcyonRegBinUtf8 $reg "GENERAL_DATA_h2389025596"
                    if ($genStr) {
                        $m = [regex]::Match($genStr, '(?<!\\)"deviceLanguageType"\s*:\s*(-?\d+)')
                        if ($m.Success) {
                            $entry["genshin_general_data_lang"] = [ordered]@{ existed = $true; device_language_type = [long]$m.Groups[1].Value }
                        } else {
                            $entry["genshin_general_data_lang"] = [ordered]@{ existed = $false; device_language_type = 1 }
                        }
                        $entry["genshin_general_data_extra"] = Snapshot-HalcyonGenshinGeneralDataExtra $genStr
                    }
                } elseif ($null -ne $reg -and $GameKey -eq "Arknights") {
                    $csStr = Read-HalcyonRegBinUtf8 $reg "common_setting_h2012961537"
                    if ($csStr) {
                        try {
                            $csObj = $csStr | ConvertFrom-Json
                            if ($csObj.PSObject.Properties.Name -contains "resolutionSetting") {
                                $entry["arknights_resolution_setting"] = [ordered]@{ existed = $true; value = $csObj.resolutionSetting }
                            } else {
                                $entry["arknights_resolution_setting"] = [ordered]@{ existed = $false; value = $null }
                            }
                            if ($csObj.PSObject.Properties.Name -contains "uiScaler") {
                                $entry["arknights_ui_scaler"] = [ordered]@{ existed = $true; value = $csObj.uiScaler }
                            } else {
                                $entry["arknights_ui_scaler"] = [ordered]@{ existed = $false; value = $null }
                            }
                        } catch {}
                    }
                }
                if ($GameKey -eq "ZenlessZoneZero" -and $hasZzzGd) {
                    $zzzJson = Read-HalcyonZzzGeneralData $zzzGdPath
                    if ($null -ne $zzzJson) {
                        $m = [regex]::Match($zzzJson, '(?<!\\)"DeviceLanguageType"\s*:\s*(-?\d+)')
                        if ($m.Success) {
                            $entry["zzz_general_data_lang"] = [ordered]@{ path = $zzzGdPath; existed = $true; device_language_type = [long]$m.Groups[1].Value }
                        } else {
                            $entry["zzz_general_data_lang"] = [ordered]@{ path = $zzzGdPath; existed = $false; device_language_type = 1 }
                        }
                    }
                }
                if ($autoHdrExe) {
                    $entry["directx_auto_hdr"] = Snapshot-HalcyonAutoHdrValue $autoHdrExe
                }
                $backup.games[$GameKey] = $entry
                Save-HalcyonEnvBackup $backup
            } else {
                $existingEntry = $backup.games[$GameKey]
                $updatedExisting = $false
                if ($autoHdrExe -and $null -ne $existingEntry) {
                    if ($existingEntry -is [System.Collections.IDictionary]) {
                        if (-not ($existingEntry.Contains("directx_auto_hdr") -and $null -ne $existingEntry["directx_auto_hdr"])) {
                            $existingEntry["directx_auto_hdr"] = Snapshot-HalcyonAutoHdrValue $autoHdrExe
                            $updatedExisting = $true
                        }
                    } else {
                        if (-not (($existingEntry.PSObject.Properties.Name -contains "directx_auto_hdr") -and $null -ne $existingEntry.directx_auto_hdr)) {
                            $hdrSnap = Snapshot-HalcyonAutoHdrValue $autoHdrExe
                            if ($existingEntry.PSObject.Properties.Name -contains "directx_auto_hdr") {
                                $existingEntry.directx_auto_hdr = $hdrSnap
                            } else {
                                $existingEntry | Add-Member -MemberType NoteProperty -Name "directx_auto_hdr" -Value $hdrSnap
                            }
                            $updatedExisting = $true
                        }
                    }
                }
                if ($GameKey -eq "ZenlessZoneZero" -and $hasZzzGd -and $null -ne $existingEntry) {
                    $hasZzzSnap = $false
                    if ($existingEntry -is [System.Collections.IDictionary]) {
                        $hasZzzSnap = $existingEntry.Contains("zzz_general_data_lang") -and $null -ne $existingEntry["zzz_general_data_lang"]
                    } else {
                        $hasZzzSnap = ($existingEntry.PSObject.Properties.Name -contains "zzz_general_data_lang") -and $null -ne $existingEntry.zzz_general_data_lang
                    }
                    if (-not $hasZzzSnap) {
                        $zzzJson = Read-HalcyonZzzGeneralData $zzzGdPath
                        if ($null -ne $zzzJson) {
                            $m = [regex]::Match($zzzJson, '(?<!\\)"DeviceLanguageType"\s*:\s*(-?\d+)')
                            $zzzSnap = if ($m.Success) {
                                [ordered]@{ path = $zzzGdPath; existed = $true; device_language_type = [long]$m.Groups[1].Value }
                            } else {
                                [ordered]@{ path = $zzzGdPath; existed = $false; device_language_type = 1 }
                            }
                            if ($existingEntry -is [System.Collections.IDictionary]) {
                                $existingEntry["zzz_general_data_lang"] = $zzzSnap
                            } elseif ($existingEntry.PSObject.Properties.Name -contains "zzz_general_data_lang") {
                                $existingEntry.zzz_general_data_lang = $zzzSnap
                            } else {
                                $existingEntry | Add-Member -MemberType NoteProperty -Name "zzz_general_data_lang" -Value $zzzSnap
                            }
                            $updatedExisting = $true
                        }
                    }
                }
                if ($GameKey -eq "Arknights" -and $null -ne $reg -and $null -ne $existingEntry) {
                    $akKeys = @("Screenmanager Resolution Width_h182942802", "Screenmanager Resolution Height_h2627697771", "Screenmanager Resolution Window Width_h2524650974", "Screenmanager Resolution Window Height_h1684712807", "Screenmanager Fullscreen mode_h3630240806", "Screenmanager Resolution Use Native_h1405027254")
                    $existingVals = if ($existingEntry -is [System.Collections.IDictionary]) { $existingEntry["values"] } else { $existingEntry.values }
                    if ($null -ne $existingVals) {
                        foreach ($k in $akKeys) {
                            if ($existingVals -is [System.Collections.IDictionary]) {
                                if (-not $existingVals.Contains($k)) {
                                    $existingVals[$k] = Snapshot-HalcyonRegValue $reg $k
                                    $updatedExisting = $true
                                }
                            } elseif (-not ($existingVals.PSObject.Properties.Name -contains $k)) {
                                $existingVals | Add-Member -MemberType NoteProperty -Name $k -Value (Snapshot-HalcyonRegValue $reg $k)
                                $updatedExisting = $true
                            }
                        }
                    }
                    $hasUiScalerSnap = $false
                    if ($existingEntry -is [System.Collections.IDictionary]) {
                        $hasUiScalerSnap = $existingEntry.Contains("arknights_ui_scaler") -and $null -ne $existingEntry["arknights_ui_scaler"]
                    } else {
                        $hasUiScalerSnap = ($existingEntry.PSObject.Properties.Name -contains "arknights_ui_scaler") -and $null -ne $existingEntry.arknights_ui_scaler
                    }
                    if (-not $hasUiScalerSnap) {
                        $csStr = Read-HalcyonRegBinUtf8 $reg "common_setting_h2012961537"
                        if ($csStr) {
                            try {
                                $csObj = $csStr | ConvertFrom-Json
                                $uiSnap = if ($csObj.PSObject.Properties.Name -contains "uiScaler") {
                                    [ordered]@{ existed = $true; value = $csObj.uiScaler }
                                } else {
                                    [ordered]@{ existed = $false; value = $null }
                                }
                                if ($existingEntry -is [System.Collections.IDictionary]) {
                                    $existingEntry["arknights_ui_scaler"] = $uiSnap
                                } elseif ($existingEntry.PSObject.Properties.Name -contains "arknights_ui_scaler") {
                                    $existingEntry.arknights_ui_scaler = $uiSnap
                                } else {
                                    $existingEntry | Add-Member -MemberType NoteProperty -Name "arknights_ui_scaler" -Value $uiSnap
                                }
                                $updatedExisting = $true
                            } catch {}
                        }
                    }
                }
                if ($updatedExisting) {
                    Save-HalcyonEnvBackup $backup
                }
            }

            if ($null -ne $reg) {
                switch ($GameKey) {
                    "GenshinImpact" {
                        $reg.SetValue("Screenmanager Resolution Width_h182942802", 1920, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Resolution Height_h2627697771", 1080, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Fullscreen mode_h3630240806", 3, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Is Fullscreen mode_h3981298716", 0, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $genStr = Read-HalcyonRegBinUtf8 $reg "GENERAL_DATA_h2389025596"
                        if ($genStr) {
                            # Locked to Simplified Chinese (2) + BetterGI camera/gamma/minimap profile.
                            $updatedGen = Apply-HalcyonGenshinGeneralData $genStr 2
                            Write-HalcyonRegBinUtf8 $reg "GENERAL_DATA_h2389025596" $updatedGen
                        }
                    }
                    "StarRail" {
                        $reg.SetValue("Screenmanager Resolution Width_h182942802", 1920, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Resolution Height_h2627697771", 1080, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Fullscreen mode_h3630240806", 3, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Resolution Use Native_h1405027254", 0, [Microsoft.Win32.RegistryValueKind]::DWord)
                        Write-HalcyonRegBinUtf8 $reg "GraphicsSettings_PCResolution_h431323223" '{"width":1920,"height":1080,"isFullScreen":false}'
                        Write-HalcyonRegBinUtf8 $reg "LanguageSettings_LocalTextLanguage_h2764291023" "cn"
                    }
                    "ZenlessZoneZero" {
                        $reg.SetValue("Screenmanager Resolution Width_h182942802", 1920, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Resolution Height_h2627697771", 1080, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Resolution Width Default_h680557497", 1920, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Resolution Height Default_h1380706816", 1080, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Fullscreen mode_h3630240806", 3, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Fullscreen mode Default_h401710285", 3, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Resolution Use Native_h1405027254", 0, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Resolution Use Native Default_h1405981789", 0, [Microsoft.Win32.RegistryValueKind]::DWord)
                        Write-HalcyonRegBinUtf8 $reg "GraphicsSettings_PCResolution_h431323223" '{"width":1920,"height":1080,"isFullScreen":false}'
                    }
                    "Endfield" {
                        $reg.SetValue("Screenmanager Resolution Width_h182942802", 1920, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Resolution Height_h2627697771", 1080, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Fullscreen mode_h3630240806", 3, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Resolution Use Native_h1405027254", 0, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("video_resolution_width_h583690364", 1920, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("video_resolution_height_h2517654917", 1080, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("video_full_screen_h1998742411", 0, [Microsoft.Win32.RegistryValueKind]::DWord)
                        # Locked to Simplified Chinese (0) - required by MaaEnd OCR resources.
                        $reg.SetValue("language_text_change_h1448997164", 0, [Microsoft.Win32.RegistryValueKind]::DWord)
                    }
                    "Arknights" {
                        $reg.SetValue("Screenmanager Resolution Width_h182942802", 1280, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Resolution Height_h2627697771", 720, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Resolution Window Width_h2524650974", 1280, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Resolution Window Height_h1684712807", 720, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Fullscreen mode_h3630240806", 3, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $reg.SetValue("Screenmanager Resolution Use Native_h1405027254", 0, [Microsoft.Win32.RegistryValueKind]::DWord)
                        $csStr = Read-HalcyonRegBinUtf8 $reg "common_setting_h2012961537"
                        if ($csStr) {
                            try {
                                $csObj = $csStr | ConvertFrom-Json
                                $rs = [ordered]@{ width = 1280; height = 720; isFullScreen = 0; isBorderless = 0 }
                                if ($csObj.PSObject.Properties.Name -contains "resolutionSetting") {
                                    $csObj.resolutionSetting = $rs
                                } else {
                                    $csObj | Add-Member -MemberType NoteProperty -Name "resolutionSetting" -Value $rs
                                }
                                # Enforce 100% UI scale (slider far right = 1.0) and preserve decimal scale in PS 5.1 JSON.
                                $uiScaler = [decimal]'1.0'
                                if ($csObj.PSObject.Properties.Name -contains "uiScaler") {
                                    $csObj.uiScaler = $uiScaler
                                } else {
                                    $csObj | Add-Member -MemberType NoteProperty -Name "uiScaler" -Value $uiScaler
                                }
                                Write-HalcyonRegBinUtf8 $reg "common_setting_h2012961537" ($csObj | ConvertTo-Json -Depth 10 -Compress)
                            } catch {}
                        }
                    }
                    "Nikke" {
                        $reg.SetValue("Screenmanager Fullscreen mode_h3630240806", 3, [Microsoft.Win32.RegistryValueKind]::DWord)
                    }
                }
                if ($GameKey -in @("GenshinImpact", "StarRail", "ZenlessZoneZero")) {
                    Sync-HalcyonHoyoTosZhCn $reg
                }
            }
            if ($GameKey -eq "ZenlessZoneZero" -and $hasZzzGd) {
                # Locked to Simplified Chinese (2) in GENERAL_DATA.bin - required by OneDragon OCR & templates.
                [void](Patch-HalcyonZzzGeneralDataLang $zzzGdPath 2)
            }
            if ($autoHdrExe) {
                Apply-HalcyonAutoHdrOff $autoHdrExe
            }
        } finally {
            if ($null -ne $reg) { $reg.Dispose() }
        }
    } catch {}
}

function Exit-HalcyonGameEnv([string]$GameKey) {
    try {
        if (-not (Test-Path -LiteralPath $HalcyonEnvBackupPath)) { return }
        $backup = Load-HalcyonEnvBackup
        if (-not $backup.games.Contains($GameKey)) { return }
        $entry = $backup.games[$GameKey]
        $subkey = [string]$entry.registry_subkey
        if ($subkey) {
            $reg = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($subkey, $true)
            if ($null -ne $reg) {
                try {
                    if ($entry.values) {
                        foreach ($prop in $entry.values.PSObject.Properties) {
                            Restore-HalcyonRegValue $reg $prop.Name $prop.Value
                        }
                    }
                    $gl = if ($entry.PSObject.Properties.Name -contains "genshin_general_data_lang") { $entry.genshin_general_data_lang } else { $null }
                    $ge = if ($entry.PSObject.Properties.Name -contains "genshin_general_data_extra") { $entry.genshin_general_data_extra } else { $null }
                    if ($gl -or $ge) {
                        $genStr = Read-HalcyonRegBinUtf8 $reg "GENERAL_DATA_h2389025596"
                        if ($genStr) {
                            $restoredGen = Restore-HalcyonGenshinGeneralDataString $genStr $gl $ge
                            Write-HalcyonRegBinUtf8 $reg "GENERAL_DATA_h2389025596" $restoredGen
                        }
                    }
                    $ar = if ($entry.PSObject.Properties.Name -contains "arknights_resolution_setting") { $entry.arknights_resolution_setting } else { $null }
                    $aus = if ($entry.PSObject.Properties.Name -contains "arknights_ui_scaler") { $entry.arknights_ui_scaler } else { $null }
                    if ($ar -or $aus) {
                        $csStr = Read-HalcyonRegBinUtf8 $reg "common_setting_h2012961537"
                        if ($csStr) {
                            try {
                                $csObj = $csStr | ConvertFrom-Json
                                if ($ar) {
                                    if ($ar.existed) {
                                        if ($csObj.PSObject.Properties.Name -contains "resolutionSetting") {
                                            $csObj.resolutionSetting = $ar.value
                                        } else {
                                            $csObj | Add-Member -MemberType NoteProperty -Name "resolutionSetting" -Value $ar.value
                                        }
                                    } elseif ($csObj.PSObject.Properties.Name -contains "resolutionSetting") {
                                        $csObj.PSObject.Properties.Remove("resolutionSetting")
                                    }
                                }
                                if ($aus) {
                                    if ($aus.existed) {
                                        if ($csObj.PSObject.Properties.Name -contains "uiScaler") {
                                            $csObj.uiScaler = $aus.value
                                        } else {
                                            $csObj | Add-Member -MemberType NoteProperty -Name "uiScaler" -Value $aus.value
                                        }
                                    } elseif ($csObj.PSObject.Properties.Name -contains "uiScaler") {
                                        $csObj.PSObject.Properties.Remove("uiScaler")
                                    }
                                }
                                Write-HalcyonRegBinUtf8 $reg "common_setting_h2012961537" ($csObj | ConvertTo-Json -Depth 10 -Compress)
                            } catch {}
                        }
                    }
                } finally {
                    $reg.Dispose()
                }
            }
        }
        if ($entry.PSObject.Properties.Name -contains "zzz_general_data_lang" -and $entry.zzz_general_data_lang) {
            $zl = $entry.zzz_general_data_lang
            $zPath = if ($zl.PSObject.Properties.Name -contains "path") { [string]$zl.path } else { "" }
            if ($zPath -and (Test-Path -LiteralPath $zPath -PathType Leaf)) {
                $zzzJson = Read-HalcyonZzzGeneralData $zPath
                if ($null -ne $zzzJson) {
                    $restoredZzz = if ($zl.existed) {
                        Set-HalcyonJsonFieldToken $zzzJson "DeviceLanguageType" ([string]([long]$zl.device_language_type))
                    } else {
                        Remove-HalcyonJsonField $zzzJson "DeviceLanguageType"
                    }
                    Write-HalcyonZzzGeneralData $zPath $restoredZzz
                }
            }
        }
        if ($entry.PSObject.Properties.Name -contains "directx_auto_hdr" -and $entry.directx_auto_hdr) {
            Restore-HalcyonAutoHdrValue $entry.directx_auto_hdr
        }
        $backup.games.Remove($GameKey)
        Save-HalcyonEnvBackup $backup
    } catch {}
}

$results = @()
$overallExit = 0
$canKeepAwake = [bool]([System.Management.Automation.PSTypeName]'HalcyonPowerAwake').Type
if ($canKeepAwake -and $targets.Count -gt 0) {
    try { [void][HalcyonPowerAwake]::SetThreadExecutionState([uint32]0x80000003L) } catch {}
}
try {
foreach ($key in $targets) {
    $cfg = $Games[$key]
    $startedAt = Get-Date
    $status = "success"; $exitCode = 0; $errorMsg = $null; $screenshotPath = $null; $stoppedProcs = @()
    $exeToRun = $cfg.BotExe
    if (-not $exeToRun -or -not (Test-Path -LiteralPath $exeToRun)) {
        $status = "missing_executable"; $exitCode = 4; $errorMsg = "Executable not found: '$exeToRun'"; $overallExit = 1
    } elseif ($key -eq "GenshinImpact" -and ($cfg.BotArgs -contains "startOneDragon") -and ($preflightErr = Test-BetterGiOneDragonConfigured $exeToRun)) {
        $status = "config_incomplete"; $exitCode = 5; $errorMsg = $preflightErr; $overallExit = 1
    } else {
        $prevM7aNonInteractive = $env:MARCH7TH_NON_INTERACTIVE
        $prevPythonUtf8 = $env:PYTHONUTF8
        $prevPythonIoEnc = $env:PYTHONIOENCODING
        $prevPythonUnbuf = $env:PYTHONUNBUFFERED
        $nkasOneShot = $false
        try {
            # Clear stale bot instances before launching so single-instance bots (e.g. BetterGI, MAA)
            # cannot hand off via IPC to an already-open window and exit 0 immediately.
            $botProcNames = Get-BotProcessNames $key
            if (-not $SkipCleanup -and $botProcNames.Count -gt 0) {
                $null = Stop-TargetProcesses $botProcNames
                Start-Sleep -Milliseconds 350
            }

            Enter-HalcyonGameEnv -GameKey $key -BotExePath $exeToRun

            # Snapshot existing daily log file offsets BEFORE launching so we only inspect newly written
            # log lines from THIS run (never stale completion/abort markers from an earlier run today).
            $logTracker = New-BotLogTracker -GameKey $key -BotExePath $exeToRun -StartedAt $startedAt
            if ($key -eq "StarRail") {
                # Prevent March7thAssistant pause_on_error / pause_on_success from waiting on Enter.
                $env:MARCH7TH_NON_INTERACTIVE = "1"
            }

            $launchExe = $exeToRun
            $launchWorkDir = Split-Path -Parent $exeToRun
            $effectiveArgs = @($cfg.BotArgs)
            $useHiddenWindowStyle = $ShouldHideBotWindows
            $exeLeaf = (Split-Path -Leaf $exeToRun).ToLowerInvariant()
            if ($key -eq "ZenlessZoneZero" -and $effectiveArgs.Count -eq 0) {
                if ($exeLeaf -eq "onedragon-runtimelauncher.exe" -or $exeLeaf -eq "onedragon-launcher.exe") {
                    $effectiveArgs = @("-o", "--close-game")
                } elseif ($exeLeaf -eq "run_zzz_onedragon.cmd") {
                    try {
                        $cmdText = Get-Content -LiteralPath $exeToRun -Raw -ErrorAction Stop
                        if ($cmdText -match '(?i)OneDragon-(Runtime)?Launcher\.exe' -and $cmdText -notmatch '(?i)(^|\s)(-o|--onedragon)(\s|$)') {
                            $effectiveArgs = @("-o", "--close-game")
                        }
                    } catch {}
                }
            } elseif ($key -eq "StarRail" -and $effectiveArgs.Count -eq 0) {
                if ($exeLeaf -eq "m7a.exe") {
                    $effectiveArgs = @("daily", "--after-finish", "None")
                }
            } elseif ($key -eq "Arknights") {
                # WPF MAA.exe can skip ContentRendered / RunDirectly when launched with SW_HIDE.
                # Leave startup to MAA and let HalcyonBotWindowHider hide it after init.
                $useHiddenWindowStyle = $false
            } elseif ($key -eq "Nikke") {
                # nkas.exe only boots the idle WebUI; run headless one-shot Python directly when present.
                $nkasDir = Split-Path -Parent $exeToRun
                $nkasPy = Join-Path $nkasDir "toolkit\python.exe"
                $nkasMain = Join-Path $nkasDir "main.py"
                if ((Test-Path -LiteralPath $nkasPy -PathType Leaf) -and (Test-Path -LiteralPath $nkasMain -PathType Leaf)) {
                    $launchExe = $nkasPy
                    $launchWorkDir = $nkasDir
                    $env:PYTHONUTF8 = "1"
                    $env:PYTHONIOENCODING = "utf-8:replace"
                    $env:PYTHONUNBUFFERED = "1"
                    $nkasOneShot = $true
                    $logTracker.NkasOneShot = $true
                    $nkasOneShotCode = '"import sys; from main import NikkeAutoScript; n = NikkeAutoScript(''nkas''); n.wait_until = lambda future: sys.exit(0); n.loop()"'
                    $effectiveArgs = @("-c", $nkasOneShotCode)
                }
            }

            $startParams = @{ FilePath = $launchExe; WorkingDirectory = $launchWorkDir; PassThru = $true }
            if ($effectiveArgs.Count -gt 0) { $startParams.ArgumentList = $effectiveArgs }
            if ($useHiddenWindowStyle) { $startParams.WindowStyle = 'Hidden' }
            $proc = Start-Process @startParams
            $timeoutMs = [int]($cfg.TimeoutMinutes * 60 * 1000)
            $extraBotExes = if ($BotExeNamesByGame.ContainsKey($key)) { [string[]]$BotExeNamesByGame[$key] } else { [string[]]@() }
            $gameExes = if ($GameExeNamesByGame.ContainsKey($key)) { [string[]]$GameExeNamesByGame[$key] } else { [string[]]@() }
            $canHide = $ShouldHideBotWindows -and ([System.Management.Automation.PSTypeName]'HalcyonBotWindowHider').Type
            $sw = [System.Diagnostics.Stopwatch]::StartNew()
            $exited = $false
            $handoffMode = $false
            $logSignal = $null
            $closedByRunner = $false
            $nextLogCheckMs = 1000

            while ($sw.ElapsedMilliseconds -lt $timeoutMs) {
                if ($canHide) {
                    if ($key -ne "Arknights" -or $sw.ElapsedMilliseconds -ge 6000) {
                        try { [HalcyonBotWindowHider]::HideBotWindows($proc.Id, $extraBotExes, $NeverHideProcs, $gameExes) } catch {}
                    }
                    $sliceMs = if ($sw.ElapsedMilliseconds -lt 12000) { 60 } else { 220 }
                } else {
                    $sliceMs = 250
                }
                if ($proc.WaitForExit($sliceMs)) { $exited = $true; break }
                if ($null -ne $logTracker -and $sw.ElapsedMilliseconds -ge $nextLogCheckMs) {
                    Update-BotLogTracker $logTracker
                    $logSignal = Test-BotLogSignal $logTracker
                    if ($null -ne $logSignal) { break }
                    $nextLogCheckMs = $sw.ElapsedMilliseconds + 1000
                }
            }

            # If the initial PID exited quickly with code 0 (e.g. UAC relaunch or launcher stub handoff),
            # follow any live child/handoff bot processes matching this game until they finish or signal via log.
            if (-not $nkasOneShot -and $null -eq $logSignal -and $exited -and $proc.ExitCode -eq 0 -and $sw.ElapsedMilliseconds -lt 10000 -and $botProcNames.Count -gt 0) {
                Start-Sleep -Milliseconds 1500
                $handoffProcs = @(Get-Process -Name $botProcNames -ErrorAction SilentlyContinue)
                if ($handoffProcs.Count -gt 0) {
                    $exited = $false
                    $handoffMode = $true
                    $nextLogCheckMs = $sw.ElapsedMilliseconds + 1000
                    while ($sw.ElapsedMilliseconds -lt $timeoutMs) {
                        if ($canHide) {
                            try { [HalcyonBotWindowHider]::HideBotWindows(0, $extraBotExes, $NeverHideProcs, $gameExes) } catch {}
                        }
                        $alive = @(Get-Process -Name $botProcNames -ErrorAction SilentlyContinue)
                        if ($alive.Count -eq 0) { $exited = $true; break }
                        if ($null -ne $logTracker -and $sw.ElapsedMilliseconds -ge $nextLogCheckMs) {
                            Update-BotLogTracker $logTracker
                            $logSignal = Test-BotLogSignal $logTracker
                            if ($null -ne $logSignal) { break }
                            $nextLogCheckMs = $sw.ElapsedMilliseconds + 1000
                        }
                        Start-Sleep -Milliseconds 250
                    }
                }
            }

            # If completion/abort was detected via log while the bot stayed open in tray/background,
            # allow a short grace period for natural shutdown before cleanly closing the bot process.
            if ($null -ne $logSignal -and -not $exited) {
                $exited = Wait-BotGraceAfterSignal -Tracker $logTracker -PrimaryProc $proc -BotProcNames $botProcNames -HandoffMode $handoffMode -CanHide $canHide -ExtraBotExes $extraBotExes -GameExes $gameExes -GraceMs 7000
                $rechecked = Test-BotLogSignal $logTracker -Final
                if ($null -ne $rechecked) { $logSignal = $rechecked }
                if (-not $exited) {
                    Stop-BotProcessGracefully -PrimaryProc $proc -BotProcNames $botProcNames -CleanCloseWaitMs 2500
                    $exited = $true
                    $closedByRunner = $true
                }
            } elseif ($null -ne $logTracker) {
                Update-BotLogTracker $logTracker
                if ($null -eq $logSignal) { $logSignal = Test-BotLogSignal $logTracker -ProcessExited $exited -Final }
            }

            if ($null -ne $logSignal) {
                if ($logSignal.Kind -eq "success") {
                    if (-not $closedByRunner -and -not $handoffMode -and $exited -and $proc.ExitCode -ne 0) {
                        $exitCode = $proc.ExitCode
                        $status = "bot_nonzero_exit"
                        $errorMsg = "Process exited with code $exitCode."
                        $overallExit = 1
                    } else {
                        $status = "success"
                        $exitCode = 0
                        $errorMsg = $null
                    }
                } else {
                    $status = $logSignal.Status
                    $exitCode = $logSignal.ExitCode
                    $errorMsg = $logSignal.Reason
                    $overallExit = 1
                }
            } elseif (-not $exited) {
                $status = "timeout"; $exitCode = 124; $errorMsg = "Timed out after $($cfg.TimeoutMinutes) minutes."; $overallExit = 1
                Stop-BotProcessGracefully -PrimaryProc $proc -BotProcNames $botProcNames -CleanCloseWaitMs 1500
            } else {
                $exitCode = if ($handoffMode) { 0 } else { $proc.ExitCode }
                if ($exitCode -ne 0) { $status = "bot_nonzero_exit"; $errorMsg = "Process exited with code $exitCode."; $overallExit = 1 }
            }

            if ($null -eq $logTracker -and $status -eq "success" -and $key -eq "GenshinImpact" -and $sw.ElapsedMilliseconds -lt 15000) {
                if (Test-BetterGiZeroTasksInLog $exeToRun $startedAt) {
                    $status = "config_incomplete"; $exitCode = 5
                    $errorMsg = "BetterGI reported 0 enabled One-Dragon tasks. Open Genshin Impact -> Settings in Halcyon and enable at least one One-Dragon task."
                    $overallExit = 1
                }
            }

            if ($cfg.PostWaitSec -gt 0) { Start-Sleep -Seconds $cfg.PostWaitSec }
            if (-not $SkipScreenshot) {
                $shotFile = Join-Path $ScreenshotDir "${key}_${timestamp}.png"
                $latestFile = Join-Path $ScreenshotDir "latest_${key}.png"
                try {
                    $screenshotPath = Save-DesktopScreenshot $shotFile $latestFile
                } catch {
                    $screenshotPath = $null
                    Write-Warning "Desktop screenshot skipped (desktop locked or unavailable): $($_.Exception.Message)"
                }
            }
        } catch {
            $status = "error"; $exitCode = 1; $errorMsg = $_.Exception.Message; $overallExit = 1
        } finally {
            if ($key -eq "StarRail") {
                if ($null -eq $prevM7aNonInteractive) {
                    Remove-Item Env:MARCH7TH_NON_INTERACTIVE -ErrorAction SilentlyContinue
                } else {
                    $env:MARCH7TH_NON_INTERACTIVE = $prevM7aNonInteractive
                }
            }
            if ($nkasOneShot) {
                if ($null -eq $prevPythonUtf8) { Remove-Item Env:PYTHONUTF8 -ErrorAction SilentlyContinue } else { $env:PYTHONUTF8 = $prevPythonUtf8 }
                if ($null -eq $prevPythonIoEnc) { Remove-Item Env:PYTHONIOENCODING -ErrorAction SilentlyContinue } else { $env:PYTHONIOENCODING = $prevPythonIoEnc }
                if ($null -eq $prevPythonUnbuf) { Remove-Item Env:PYTHONUNBUFFERED -ErrorAction SilentlyContinue } else { $env:PYTHONUNBUFFERED = $prevPythonUnbuf }
            }
            if (-not $SkipCleanup -and $cfg.CleanupProcs) {
                $stoppedProcs = @(Stop-TargetProcesses $cfg.CleanupProcs)
                if ($stoppedProcs.Count -gt 0) { Start-Sleep -Milliseconds 150 }
            }
            Exit-HalcyonGameEnv -GameKey $key
        }
    }
    $cleanedProcsStr = if ($stoppedProcs -and $stoppedProcs.Count -gt 0) { ($stoppedProcs -join ", ") } else { $null }
    $results += [ordered]@{
        game = $key; display_name = $cfg.DisplayName; status = $status; exit_code = $exitCode
        duration_sec = [math]::Round(((Get-Date) - $startedAt).TotalSeconds, 1)
        screenshot_path = $screenshotPath; cleaned_procs = $cleanedProcsStr; error = $errorMsg
    }
}
} finally {
    if ($canKeepAwake -and $targets.Count -gt 0) {
        try { [void][HalcyonPowerAwake]::SetThreadExecutionState([uint32]0x80000000L) } catch {}
    }
}

$report = [ordered]@{ mode = "dailies"; timestamp = (Get-Date).ToString("o"); exit_code = $overallExit; results = @($results) }
$utf8NoBom = [System.Text.UTF8Encoding]::new($false)
$reportJson = $report | ConvertTo-Json -Depth 6
[System.IO.File]::WriteAllText((Join-Path $LogDir "run_${timestamp}.json"), $reportJson, $utf8NoBom)
[System.IO.File]::WriteAllText((Join-Path $LogDir "latest.json"), $reportJson, $utf8NoBom)
Write-Output $reportJson
exit $overallExit
"#;

pub(crate) fn should_upgrade_runner_script(existing_contents: &str) -> bool {
    if existing_contents.contains("# HALCYON-CUSTOM") {
        return false;
    }
    let is_halcyon_starter =
        existing_contents.contains("Halcyon modular gacha daily automation runner.")
            || existing_contents
                .contains("Modular headless gacha daily automation runner for Hermes Agent.");
    if !is_halcyon_starter {
        return false;
    }
    let current_marker = format!("# HALCYON-RUNNER-VERSION: {STARTER_RUNNER_VERSION}");
    !existing_contents.contains(&current_marker)
}

pub(crate) fn upgrade_existing_runner_script_at(runner_path: &Path) -> Result<bool, String> {
    if !runner_path.exists() {
        return Ok(false);
    }
    let existing = fs::read_to_string(runner_path)
        .map_err(|e| format!("Failed to read {}: {e}", runner_path.display()))?;
    if !should_upgrade_runner_script(&existing) {
        return Ok(false);
    }
    crate::http_client::atomic_write(runner_path, STARTER_RUNNER_SCRIPT.as_bytes())
        .map_err(|e| format!("Failed to upgrade {}: {e}", runner_path.display()))?;
    Ok(true)
}

/// Automatically refresh an existing user's `run_gacha_dailies.ps1` in place when Halcyon
/// ships a newer `STARTER_RUNNER_VERSION` (without creating folders or overwriting custom
/// `# HALCYON-CUSTOM` / foreign scripts).
pub fn upgrade_existing_runner_script_sync() -> bool {
    upgrade_existing_runner_script_at(&runner_script_path()).unwrap_or(false)
}

pub fn ensure_workspace_scaffold(root: &Path) -> Result<(), String> {
    for sub in ["", "bots", "logs", "screenshots"] {
        let p = if sub.is_empty() {
            root.to_path_buf()
        } else {
            root.join(sub)
        };
        fs::create_dir_all(&p)
            .map_err(|e| format!("Failed to create {}: {e}", p.display()))?;
    }
    let runner_path = root.join("run_gacha_dailies.ps1");
    let should_write = if !runner_path.exists() {
        true
    } else if let Ok(existing) = fs::read_to_string(&runner_path) {
        should_upgrade_runner_script(&existing)
    } else {
        false
    };
    if should_write {
        crate::http_client::atomic_write(&runner_path, STARTER_RUNNER_SCRIPT.as_bytes())
            .map_err(|e| format!("Failed to write {}: {e}", runner_path.display()))?;
    }
    Ok(())
}

/// Open the native Windows Explorer folder picker dialog (`IFileOpenDialog` with `FOS_PICKFOLDERS`).
/// Runs on an isolated STA thread so it works cleanly from any async/tokio worker thread.
pub fn pick_folder_sync(
    title: Option<String>,
    initial_dir: Option<String>,
    owner_hwnd: Option<isize>,
) -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        let title_owned = title.unwrap_or_else(|| "Choose Halcyon folder".to_string());
        let initial_owned = initial_dir.unwrap_or_default();
        std::thread::spawn(move || win_folder_dialog::pick_folder(&title_owned, &initial_owned, owner_hwnd))
            .join()
            .map_err(|_| "Folder picker thread panicked".to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = (title, initial_dir, owner_hwnd);
        Err("Folder picker is only supported on Windows.".to_string())
    }
}

#[cfg(windows)]
mod win_folder_dialog {
    use std::ffi::{c_void, OsStr};
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Guid {
        data1: u32,
        data2: u16,
        data3: u16,
        data4: [u8; 8],
    }

    const CLSID_FILE_OPEN_DIALOG: Guid = Guid {
        data1: 0xDC1C5A9C,
        data2: 0xE88A,
        data3: 0x4DDE,
        data4: [0xA5, 0xA1, 0x60, 0xF8, 0x2A, 0x20, 0xAE, 0xF7],
    };
    const IID_IFILE_OPEN_DIALOG: Guid = Guid {
        data1: 0xD57C7288,
        data2: 0xD4AD,
        data3: 0x4768,
        data4: [0xBE, 0x02, 0x9D, 0x96, 0x95, 0x32, 0xD9, 0x60],
    };
    const CLSID_FILE_SAVE_DIALOG: Guid = Guid {
        data1: 0xC0B4E2F3,
        data2: 0xBA21,
        data3: 0x4773,
        data4: [0x8D, 0xBA, 0x33, 0x5E, 0xC9, 0x46, 0xEB, 0x8B],
    };
    const IID_IFILE_SAVE_DIALOG: Guid = Guid {
        data1: 0x84BCCD23,
        data2: 0x5FDE,
        data3: 0x4CDB,
        data4: [0xAE, 0xA4, 0xAF, 0x64, 0xB8, 0x3D, 0x78, 0xAB],
    };
    const IID_ISHELL_ITEM: Guid = Guid {
        data1: 0x43826D1E,
        data2: 0xE718,
        data3: 0x42EE,
        data4: [0xBC, 0x55, 0xA1, 0xE2, 0x61, 0xC3, 0x7B, 0xFE],
    };

    #[repr(C)]
    struct ComDlgFilterSpec {
        psz_name: *const u16,
        psz_spec: *const u16,
    }

    const COINIT_APARTMENTTHREADED: u32 = 0x2;
    const COINIT_DISABLE_OLE1DDE: u32 = 0x4;
    const CLSCTX_INPROC_SERVER: u32 = 0x1;
    const FOS_OVERWRITEPROMPT: u32 = 0x0000_0002;
    const FOS_PICKFOLDERS: u32 = 0x0000_0020;
    const FOS_FORCEFILESYSTEM: u32 = 0x0000_0040;
    const FOS_PATHMUSTEXIST: u32 = 0x0000_0800;
    const SIGDN_FILESYSPATH: u32 = 0x8005_8000;
    const HRESULT_CANCELLED: i32 = 0x8007_04C7u32 as i32;

    #[link(name = "ole32")]
    unsafe extern "system" {
        fn CoInitializeEx(pv_reserved: *mut c_void, dw_co_init: u32) -> i32;
        fn CoUninitialize();
        fn CoCreateInstance(
            rclsid: *const Guid,
            p_unk_outer: *mut c_void,
            dw_cls_context: u32,
            riid: *const Guid,
            ppv: *mut *mut c_void,
        ) -> i32;
        fn CoTaskMemFree(pv: *mut c_void);
    }

    #[link(name = "shell32")]
    unsafe extern "system" {
        fn SHCreateItemFromParsingName(
            psz_path: *const u16,
            pbc: *mut c_void,
            riid: *const Guid,
            ppv: *mut *mut c_void,
        ) -> i32;
    }

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    unsafe fn vtable_fn(obj: *mut c_void, index: usize) -> *const c_void {
        unsafe {
            let vtbl = *(obj as *const *const *const c_void);
            *vtbl.add(index)
        }
    }

    unsafe fn com_release(obj: *mut c_void) {
        if !obj.is_null() {
            unsafe {
                let release: unsafe extern "system" fn(*mut c_void) -> u32 =
                    std::mem::transmute(vtable_fn(obj, 2));
                release(obj);
            }
        }
    }

    pub fn pick_folder(
        title: &str,
        initial_dir: &str,
        owner_hwnd: Option<isize>,
    ) -> Result<Option<String>, String> {
        unsafe {
            let hr_init = CoInitializeEx(
                std::ptr::null_mut(),
                COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE,
            );
            let did_init = hr_init >= 0;

            let mut dialog: *mut c_void = std::ptr::null_mut();
            let hr_create = CoCreateInstance(
                &CLSID_FILE_OPEN_DIALOG,
                std::ptr::null_mut(),
                CLSCTX_INPROC_SERVER,
                &IID_IFILE_OPEN_DIALOG,
                &mut dialog,
            );
            if hr_create < 0 || dialog.is_null() {
                if did_init {
                    CoUninitialize();
                }
                return Err(format!("Could not open Windows folder dialog (0x{:08X})", hr_create as u32));
            }

            // GetOptions (10) & SetOptions (9)
            let get_options: unsafe extern "system" fn(*mut c_void, *mut u32) -> i32 =
                std::mem::transmute(vtable_fn(dialog, 10));
            let set_options: unsafe extern "system" fn(*mut c_void, u32) -> i32 =
                std::mem::transmute(vtable_fn(dialog, 9));
            let mut opts: u32 = 0;
            let _ = get_options(dialog, &mut opts);
            let _ = set_options(dialog, opts | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM);

            // SetTitle (17)
            if !title.is_empty() {
                let set_title: unsafe extern "system" fn(*mut c_void, *const u16) -> i32 =
                    std::mem::transmute(vtable_fn(dialog, 17));
                let w_title = to_wide(title);
                let _ = set_title(dialog, w_title.as_ptr());
            }

            // SetFolder (12) if an existing directory (or existing parent) was passed
            let trimmed = initial_dir.trim();
            if !trimmed.is_empty() {
                let candidate = if Path::new(trimmed).is_dir() {
                    Some(Path::new(trimmed))
                } else {
                    Path::new(trimmed).parent().filter(|p| p.is_dir())
                };
                if let Some(dir) = candidate {
                    let w_dir = to_wide(&dir.to_string_lossy());
                    let mut folder_item: *mut c_void = std::ptr::null_mut();
                    let hr_item = SHCreateItemFromParsingName(
                        w_dir.as_ptr(),
                        std::ptr::null_mut(),
                        &IID_ISHELL_ITEM,
                        &mut folder_item,
                    );
                    if hr_item >= 0 && !folder_item.is_null() {
                        let set_folder: unsafe extern "system" fn(*mut c_void, *mut c_void) -> i32 =
                            std::mem::transmute(vtable_fn(dialog, 12));
                        let _ = set_folder(dialog, folder_item);
                        com_release(folder_item);
                    }
                }
            }

            // Show (3)
            let show: unsafe extern "system" fn(*mut c_void, *mut c_void) -> i32 =
                std::mem::transmute(vtable_fn(dialog, 3));
            let hwnd = owner_hwnd.unwrap_or(0) as *mut c_void;
            let hr_show = show(dialog, hwnd);
            if hr_show == HRESULT_CANCELLED {
                com_release(dialog);
                if did_init {
                    CoUninitialize();
                }
                return Ok(None);
            }
            if hr_show < 0 {
                com_release(dialog);
                if did_init {
                    CoUninitialize();
                }
                return Err(format!("Folder dialog failed (0x{:08X})", hr_show as u32));
            }

            // GetResult (20) -> IShellItem::GetDisplayName (5)
            let get_result: unsafe extern "system" fn(*mut c_void, *mut *mut c_void) -> i32 =
                std::mem::transmute(vtable_fn(dialog, 20));
            let mut item: *mut c_void = std::ptr::null_mut();
            let hr_res = get_result(dialog, &mut item);
            let mut selected: Option<String> = None;
            if hr_res >= 0 && !item.is_null() {
                let get_display_name: unsafe extern "system" fn(*mut c_void, u32, *mut *mut u16) -> i32 =
                    std::mem::transmute(vtable_fn(item, 5));
                let mut wide_ptr: *mut u16 = std::ptr::null_mut();
                if get_display_name(item, SIGDN_FILESYSPATH, &mut wide_ptr) >= 0 && !wide_ptr.is_null() {
                    let mut len = 0usize;
                    while *wide_ptr.add(len) != 0 {
                        len += 1;
                    }
                    let slice = std::slice::from_raw_parts(wide_ptr, len);
                    selected = Some(String::from_utf16_lossy(slice));
                    CoTaskMemFree(wide_ptr as *mut c_void);
                }
                com_release(item);
            }

            com_release(dialog);
            if did_init {
                CoUninitialize();
            }
            Ok(selected)
        }
    }

    pub fn pick_save_file(
        title: &str,
        default_filename: &str,
        initial_dir: &str,
        owner_hwnd: Option<isize>,
    ) -> Result<Option<String>, String> {
        pick_save_file_with_filter(
            title,
            default_filename,
            initial_dir,
            "Halcyon backup (*.json)",
            "*.json",
            "json",
            owner_hwnd,
        )
    }

    pub fn pick_save_file_with_filter(
        title: &str,
        default_filename: &str,
        initial_dir: &str,
        filter_label: &str,
        filter_spec: &str,
        default_ext: &str,
        owner_hwnd: Option<isize>,
    ) -> Result<Option<String>, String> {
        unsafe {
            let hr_init = CoInitializeEx(
                std::ptr::null_mut(),
                COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE,
            );
            let did_init = hr_init >= 0;

            let mut dialog: *mut c_void = std::ptr::null_mut();
            let hr_create = CoCreateInstance(
                &CLSID_FILE_SAVE_DIALOG,
                std::ptr::null_mut(),
                CLSCTX_INPROC_SERVER,
                &IID_IFILE_SAVE_DIALOG,
                &mut dialog,
            );
            if hr_create < 0 || dialog.is_null() {
                if did_init {
                    CoUninitialize();
                }
                return Err(format!(
                    "Could not open Windows save dialog (0x{:08X})",
                    hr_create as u32
                ));
            }

            // GetOptions (10) & SetOptions (9)
            let get_options: unsafe extern "system" fn(*mut c_void, *mut u32) -> i32 =
                std::mem::transmute(vtable_fn(dialog, 10));
            let set_options: unsafe extern "system" fn(*mut c_void, u32) -> i32 =
                std::mem::transmute(vtable_fn(dialog, 9));
            let mut opts: u32 = 0;
            let _ = get_options(dialog, &mut opts);
            let _ = set_options(
                dialog,
                opts | FOS_OVERWRITEPROMPT | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST,
            );

            // SetFileTypes (4) & SetFileTypeIndex (5)
            let primary_label = to_wide(filter_label);
            let primary_spec = to_wide(filter_spec);
            let all_label = to_wide("All files (*.*)");
            let all_spec = to_wide("*.*");
            let filters = [
                ComDlgFilterSpec {
                    psz_name: primary_label.as_ptr(),
                    psz_spec: primary_spec.as_ptr(),
                },
                ComDlgFilterSpec {
                    psz_name: all_label.as_ptr(),
                    psz_spec: all_spec.as_ptr(),
                },
            ];
            let set_file_types: unsafe extern "system" fn(
                *mut c_void,
                u32,
                *const ComDlgFilterSpec,
            ) -> i32 = std::mem::transmute(vtable_fn(dialog, 4));
            let _ = set_file_types(dialog, filters.len() as u32, filters.as_ptr());

            let set_file_type_idx: unsafe extern "system" fn(*mut c_void, u32) -> i32 =
                std::mem::transmute(vtable_fn(dialog, 5));
            let _ = set_file_type_idx(dialog, 1);

            // SetDefaultExtension (22)
            let ext_trimmed = default_ext.trim().trim_start_matches('.');
            if !ext_trimmed.is_empty() {
                let w_ext = to_wide(ext_trimmed);
                let set_default_ext: unsafe extern "system" fn(*mut c_void, *const u16) -> i32 =
                    std::mem::transmute(vtable_fn(dialog, 22));
                let _ = set_default_ext(dialog, w_ext.as_ptr());
            }

            // SetFileName (15)
            if !default_filename.trim().is_empty() {
                let w_name = to_wide(default_filename.trim());
                let set_file_name: unsafe extern "system" fn(*mut c_void, *const u16) -> i32 =
                    std::mem::transmute(vtable_fn(dialog, 15));
                let _ = set_file_name(dialog, w_name.as_ptr());
            }

            // SetTitle (17)
            if !title.is_empty() {
                let set_title: unsafe extern "system" fn(*mut c_void, *const u16) -> i32 =
                    std::mem::transmute(vtable_fn(dialog, 17));
                let w_title = to_wide(title);
                let _ = set_title(dialog, w_title.as_ptr());
            }

            // SetFolder (12) if an existing directory was provided
            let trimmed = initial_dir.trim();
            if !trimmed.is_empty() && Path::new(trimmed).is_dir() {
                let w_dir = to_wide(trimmed);
                let mut folder_item: *mut c_void = std::ptr::null_mut();
                let hr_item = SHCreateItemFromParsingName(
                    w_dir.as_ptr(),
                    std::ptr::null_mut(),
                    &IID_ISHELL_ITEM,
                    &mut folder_item,
                );
                if hr_item >= 0 && !folder_item.is_null() {
                    let set_folder: unsafe extern "system" fn(*mut c_void, *mut c_void) -> i32 =
                        std::mem::transmute(vtable_fn(dialog, 12));
                    let _ = set_folder(dialog, folder_item);
                    com_release(folder_item);
                }
            }

            // Show (3)
            let show: unsafe extern "system" fn(*mut c_void, *mut c_void) -> i32 =
                std::mem::transmute(vtable_fn(dialog, 3));
            let hwnd = owner_hwnd.unwrap_or(0) as *mut c_void;
            let hr_show = show(dialog, hwnd);
            if hr_show == HRESULT_CANCELLED {
                com_release(dialog);
                if did_init {
                    CoUninitialize();
                }
                return Ok(None);
            }
            if hr_show < 0 {
                com_release(dialog);
                if did_init {
                    CoUninitialize();
                }
                return Err(format!("Save dialog failed (0x{:08X})", hr_show as u32));
            }

            // GetResult (20) -> IShellItem::GetDisplayName (5)
            let get_result: unsafe extern "system" fn(*mut c_void, *mut *mut c_void) -> i32 =
                std::mem::transmute(vtable_fn(dialog, 20));
            let mut item: *mut c_void = std::ptr::null_mut();
            let hr_res = get_result(dialog, &mut item);
            let mut selected: Option<String> = None;
            if hr_res >= 0 && !item.is_null() {
                let get_display_name: unsafe extern "system" fn(
                    *mut c_void,
                    u32,
                    *mut *mut u16,
                ) -> i32 = std::mem::transmute(vtable_fn(item, 5));
                let mut wide_ptr: *mut u16 = std::ptr::null_mut();
                if get_display_name(item, SIGDN_FILESYSPATH, &mut wide_ptr) >= 0
                    && !wide_ptr.is_null()
                {
                    let mut len = 0usize;
                    while *wide_ptr.add(len) != 0 {
                        len += 1;
                    }
                    let slice = std::slice::from_raw_parts(wide_ptr, len);
                    selected = Some(String::from_utf16_lossy(slice));
                    CoTaskMemFree(wide_ptr as *mut c_void);
                }
                com_release(item);
            }

            com_release(dialog);
            if did_init {
                CoUninitialize();
            }
            Ok(selected)
        }
    }
}

/// Open the native Windows Save As dialog with a custom file filter and default extension.
/// Runs on an isolated STA thread so it is safe to call from async/tokio worker threads.
pub fn pick_save_file_with_filter(
    default_name: &str,
    filter_label: &str,
    filter_spec: &str,
    default_ext: &str,
) -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        let initial_dir = std::env::var("USERPROFILE")
            .ok()
            .map(|p| PathBuf::from(p).join("Documents"))
            .filter(|p| p.is_dir())
            .unwrap_or_else(automation_root_dir)
            .to_string_lossy()
            .to_string();
        let default_name = default_name.to_string();
        let filter_label = filter_label.to_string();
        let filter_spec = filter_spec.to_string();
        let default_ext = default_ext.to_string();
        std::thread::spawn(move || {
            win_folder_dialog::pick_save_file_with_filter(
                "Save file",
                &default_name,
                &initial_dir,
                &filter_label,
                &filter_spec,
                &default_ext,
                None,
            )
        })
        .join()
        .map_err(|_| "Save file dialog thread panicked".to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = (default_name, filter_label, filter_spec, default_ext);
        Err("Native save dialog is only supported on Windows.".to_string())
    }
}

pub(crate) const GAME_EXE_PROBES: &[(&str, &[&str], &[&str])] = &[
    (
        "GenshinImpact",
        &[
            r"Program Files\HoYoPlay\games\Genshin Impact game\GenshinImpact.exe",
            r"HoYoPlay\games\Genshin Impact game\GenshinImpact.exe",
            r"Games\HoYoPlay\games\Genshin Impact game\GenshinImpact.exe",
            r"Program Files\Genshin Impact\Genshin Impact game\GenshinImpact.exe",
            r"Genshin Impact\Genshin Impact game\GenshinImpact.exe",
            r"Games\Genshin Impact\Genshin Impact game\GenshinImpact.exe",
            r"Games\Genshin Impact game\GenshinImpact.exe",
            r"Collapse\GIGlb\Genshin Impact game\GenshinImpact.exe",
            r"Program Files\HoYoPlay\games\Genshin Impact game\YuanShen.exe",
            r"HoYoPlay\games\Genshin Impact game\YuanShen.exe",
        ],
        &[
            r"Halcyon\bots\BetterGI\BetterGI\BetterGI.exe",
            r"Halcyon\bots\BetterGI\BetterGI.exe",
            r"Automation\bots\BetterGI\BetterGI\BetterGI.exe",
            r"Automation\bots\BetterGI\BetterGI.exe",
        ],
    ),
    (
        "StarRail",
        &[
            r"Program Files\HoYoPlay\games\Star Rail Games\StarRail.exe",
            r"HoYoPlay\games\Star Rail Games\StarRail.exe",
            r"Games\HoYoPlay\games\Star Rail Games\StarRail.exe",
            r"Program Files\Star Rail\Games\StarRail.exe",
            r"Star Rail\Games\StarRail.exe",
            r"Star Rail\Star Rail Games\StarRail.exe",
            r"Games\Star Rail Games\StarRail.exe",
            r"Games\Star Rail\Games\StarRail.exe",
            r"Games\Star Rail\StarRail.exe",
            r"Collapse\SRGlb\Games\StarRail.exe",
        ],
        &[
            r"Halcyon\bots\run_hsr_dailies.cmd",
            r"Halcyon\bots\March7thAssistant\March7thAssistant_full\March7th Assistant.exe",
            r"Automation\bots\run_hsr_dailies.cmd",
            r"Automation\bots\March7thAssistant\March7thAssistant_full\March7th Assistant.exe",
        ],
    ),
    (
        "ZenlessZoneZero",
        &[
            r"Program Files\HoYoPlay\games\ZenlessZoneZero Game\ZenlessZoneZero.exe",
            r"HoYoPlay\games\ZenlessZoneZero Game\ZenlessZoneZero.exe",
            r"Games\HoYoPlay\games\ZenlessZoneZero Game\ZenlessZoneZero.exe",
            r"ZenlessZoneZero\ZenlessZoneZero Game\ZenlessZoneZero.exe",
            r"Games\ZenlessZoneZero\ZenlessZoneZero Game\ZenlessZoneZero.exe",
            r"Games\ZenlessZoneZero Game\ZenlessZoneZero.exe",
            r"Collapse\ZZZGlb\ZenlessZoneZero Game\ZenlessZoneZero.exe",
        ],
        &[
            r"Halcyon\bots\run_zzz_onedragon.cmd",
            r"Halcyon\bots\OneDragon-Env\ZenlessZoneZero-OneDragon\OneDragon-RuntimeLauncher.exe",
            r"Halcyon\bots\OneDragon-Env\ZenlessZoneZero-OneDragon\OneDragon-Launcher.exe",
            r"Halcyon\bots\OneDragon-Env\ZenlessZoneZero-OneDragon-v2.6.1-Full-Environment\OneDragon-RuntimeLauncher.exe",
            r"Halcyon\bots\OneDragon-Env\ZenlessZoneZero-OneDragon-v2.6.1-Full-Environment\OneDragon-Launcher.exe",
            r"Automation\bots\run_zzz_onedragon.cmd",
            r"Automation\bots\OneDragon-Env\ZenlessZoneZero-OneDragon\OneDragon-RuntimeLauncher.exe",
            r"Automation\bots\OneDragon-Env\ZenlessZoneZero-OneDragon\OneDragon-Launcher.exe",
            r"Automation\bots\OneDragon-Env\ZenlessZoneZero-OneDragon-v2.6.1-Full-Environment\OneDragon-RuntimeLauncher.exe",
            r"Automation\bots\OneDragon-Env\ZenlessZoneZero-OneDragon-v2.6.1-Full-Environment\OneDragon-Launcher.exe",
        ],
    ),
    (
        "Endfield",
        &[
            r"GRYPHLINK\games\EndField Game\Endfield.exe",
            r"Program Files\GRYPHLINK\games\EndField Game\Endfield.exe",
            r"Games\GRYPHLINK\games\EndField Game\Endfield.exe",
            r"Games\EndField Game\Endfield.exe",
        ],
        &[
            r"Halcyon\bots\MaaEnd\MaaEnd.exe",
            r"Halcyon\bots\MaaEnd\MFAAvalonia.exe",
            r"Automation\bots\MaaEnd\MaaEnd.exe",
            r"Automation\bots\MaaEnd\MFAAvalonia.exe",
        ],
    ),
    (
        "Arknights",
        &[
            r"YostarGames\Arknights_EN\Arknights.exe",
            r"YostarGames\Arknights_EN_Gamelauncher\Arknights_EN\Arknights.exe",
            r"Program Files\YostarGames\Arknights_EN\Arknights.exe",
            r"Games\Arknights_EN\Arknights.exe",
        ],
        &[r"Halcyon\bots\MAA\MAA.exe", r"Automation\bots\MAA\MAA.exe"],
    ),
    (
        "Nikke",
        &[
            r"NIKKE\NIKKE\game\nikke.exe",
            r"Program Files\NIKKE\NIKKE\game\nikke.exe",
            r"Games\NIKKE\NIKKE\game\nikke.exe",
        ],
        &[
            r"Halcyon\bots\NKAS\start_nkas.bat",
            r"Halcyon\bots\NKAS\nkas.exe",
            r"Automation\bots\NKAS\start_nkas.bat",
            r"Automation\bots\NKAS\nkas.exe",
        ],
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
        "SilverPalace",
        &[
            r"SilverPalaceLauncherGlobal\Silver Palace\SilverPalaceClient.exe",
            r"Program Files\SilverPalaceLauncherGlobal\Silver Palace\SilverPalaceClient.exe",
            r"Program Files (x86)\SilverPalaceLauncherGlobal\Silver Palace\SilverPalaceClient.exe",
            r"Games\SilverPalaceLauncherGlobal\Silver Palace\SilverPalaceClient.exe",
            r"Silver Palace\SilverPalaceClient.exe",
            r"Games\Silver Palace\SilverPalaceClient.exe",
        ],
        &[],
    ),
    (
        "FateGrandOrder",
        FGO_EMULATOR_CANDIDATES,
        &[
            r"Halcyon\bots\MaaFgo\MaaFgo.exe",
            r"Halcyon\bots\MaaFgo\mxu.exe",
            r"Halcyon\bots\MaaFgo\MFAAvalonia.exe",
            r"Halcyon\bots\MaaFgo\MaaPiCli.exe",
            r"Automation\bots\MaaFgo\MaaFgo.exe",
            r"Automation\bots\MaaFgo\mxu.exe",
            r"Automation\bots\MaaFgo\MFAAvalonia.exe",
            r"Automation\bots\MaaFgo\MaaPiCli.exe",
        ],
    ),
];

/// Resolve the user's configured or auto-detected `game_exe` path for `game`, returning
/// `Some(path)` only if the path is non-empty and exists as a file on disk.
pub(crate) fn resolve_existing_game_exe_sync(game: &str) -> Option<String> {
    let cfg = load_paths_config_sync();
    if game == "SilverPalace" {
        let configured = cfg
            .games
            .get(game)
            .map(|e| e.game_exe.trim())
            .filter(|s| !s.is_empty())
            .map(Path::new);
        return crate::silver_palace_install::resolve_install(configured)
            .game_exe
            .map(|p| p.to_string_lossy().to_string());
    }
    if let Some(entry) = cfg.games.get(game) {
        let configured = entry.game_exe.trim();
        if !configured.is_empty() && Path::new(configured).is_file() {
            return Some(configured.to_string());
        }
    }
    if game == "FateGrandOrder" {
        return detect_fgo_emulator_exe().filter(|p| Path::new(p).is_file());
    }
    crate::game_detect::detect_game_exe_cached(game)
}

pub fn auto_detect_paths_sync() -> Result<PathsConfig, String> {
    let mut cfg = load_paths_config_sync();
    let detected_games = crate::game_detect::refresh_and_detect_all_games();

    for (id, _, b_cands) in GAME_EXE_PROBES {
        let entry = cfg.games.entry((*id).to_string()).or_default();
        if !Path::new(&entry.game_exe).is_file() {
            let detected = if *id == "FateGrandOrder" {
                detected_games
                    .get(*id)
                    .cloned()
                    .or_else(detect_fgo_emulator_exe)
            } else {
                detected_games.get(*id).cloned()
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
    let _ = crate::bot_config::sync_all_bot_game_paths_if_missing();
    Ok(cfg)
}

/* ===========================
   FRESH-PC DEPENDENCY CHECK & INSTALLER
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct DependencyItem {
    pub id: String,
    pub name: String,
    #[cfg_attr(test, ts(type = "\"system\" | \"workspace\" | \"bot\""))]
    pub category: String, // "system" | "workspace" | "bot"
    pub installed: bool,
    pub version_or_path: Option<String>,
    pub description: String,
    pub installable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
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
        if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
            let user_pwsh = PathBuf::from(local_app)
                .join("Microsoft")
                .join("PowerShell")
                .join("7")
                .join("pwsh.exe");
            if user_pwsh.is_file() {
                return Some(user_pwsh);
            }
        }
    }
    if let Some(path_var) = std::env::var_os("PATH") {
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
    }
    // Fallback standard install paths for tools freshly installed in-session before PATH refreshes
    if program.eq_ignore_ascii_case("git.exe") {
        for standard in [
            r"C:\Program Files\Git\cmd\git.exe",
            r"C:\Program Files (x86)\Git\cmd\git.exe",
        ] {
            let p = PathBuf::from(standard);
            if p.is_file() {
                return Some(p);
            }
        }
    } else if program.eq_ignore_ascii_case("python.exe") {
        if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
            for ver in ["Python313", "Python312", "Python311", "Python310"] {
                let p = PathBuf::from(&local_app)
                    .join("Programs")
                    .join("Python")
                    .join(ver)
                    .join("python.exe");
                if p.is_file() {
                    return Some(p);
                }
            }
        }
        for standard in [
            r"C:\Program Files\Python313\python.exe",
            r"C:\Program Files\Python312\python.exe",
            r"C:\Program Files\Python311\python.exe",
        ] {
            let p = PathBuf::from(standard);
            if p.is_file() {
                return Some(p);
            }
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
    if let Some(m7a_root) = crate::bot_config::resolve_march7th_root_dir() {
        let resolved_m7a = m7a_root.join("assets").join("binary").join("7za.exe");
        if resolved_m7a.exists() {
            return Some(resolved_m7a.to_string_lossy().to_string());
        }
    }
    let dynamic_m7a = bots_dir()
        .join("March7thAssistant")
        .join("March7thAssistant_full")
        .join("assets")
        .join("binary")
        .join("7za.exe");
    if dynamic_m7a.exists() {
        return Some(dynamic_m7a.to_string_lossy().to_string());
    }
    for p in [
        r"C:\Program Files\7-Zip\7z.exe",
        r"C:\Program Files (x86)\7-Zip\7z.exe",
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
            installable: true,
        },
        DependencyItem {
            id: "7zip".to_string(),
            name: "7-Zip".to_string(),
            category: "system".to_string(),
            installed: seven_zip.is_some(),
            version_or_path: seven_zip,
            description: "Extracts silent bot release archives (.7z / .zip).".to_string(),
            installable: true,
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
            name: "Halcyon Workspace".to_string(),
            category: "workspace".to_string(),
            installed: auto_root.exists() && runner_ok,
            version_or_path: if runner_ok {
                Some(paths.automation_root.clone())
            } else if auto_root.exists() {
                Some("Folder exists · runner script missing".to_string())
            } else {
                None
            },
            description: format!(
                "Creates {} folders (bots, logs, screenshots) and runner script.",
                paths.automation_root
            ),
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
        let mut bot_path = paths
            .games
            .get(game_id)
            .map(|g| g.bot_exe.clone())
            .unwrap_or_default();
        let mut exists = !bot_path.is_empty() && Path::new(&bot_path).exists();
        if !exists {
            let (resolved_root, exe_candidates): (Option<PathBuf>, &[&str]) = match dep_id {
                "bot_bettergi" => (
                    crate::bot_config::resolve_bettergi_root_dir(),
                    &["BetterGI.exe"],
                ),
                "bot_march7th" => (
                    crate::bot_config::resolve_march7th_root_dir(),
                    &["March7th Assistant.exe", "m7a.exe"],
                ),
                "bot_onedragon" => (
                    crate::bot_config::resolve_onedragon_root_dir(),
                    &["OneDragon-RuntimeLauncher.exe", "OneDragon-Launcher.exe"],
                ),
                "bot_maaend" => (
                    crate::bot_config::resolve_maaend_root_opt(),
                    &["MaaEnd.exe", "MFAAvalonia.exe", "MaaPiCli.exe"],
                ),
                "bot_maa" => (crate::bot_config::resolve_maa_root_opt(), &["MAA.exe"]),
                "bot_nkas" => (
                    crate::bot_config::resolve_nkas_root_opt(),
                    &["start_nkas.bat", "nkas.exe", "NKAS.exe", "gui.py", "nkas.py"],
                ),
                "bot_maafgo" => (
                    crate::bot_config::resolve_maafgo_root_opt(),
                    &["MaaFgo.exe", "mxu.exe", "MFAAvalonia.exe", "MaaPiCli.exe"],
                ),
                _ => (None, &[]),
            };
            if let Some(root) = resolved_root {
                for exe_name in exe_candidates {
                    let cand = root.join(exe_name);
                    if cand.exists() {
                        bot_path = cand.to_string_lossy().to_string();
                        exists = true;
                        break;
                    }
                }
            }
        }
        if !exists && dep_id == "bot_onedragon" {
            let od_env = bots_dir().join("OneDragon-Env");
            if let Ok(entries) = fs::read_dir(&od_env) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if !p.is_dir() {
                        continue;
                    }
                    for exe_name in ["OneDragon-RuntimeLauncher.exe", "OneDragon-Launcher.exe"] {
                        let cand = p.join(exe_name);
                        if cand.exists() {
                            bot_path = cand.to_string_lossy().to_string();
                            exists = true;
                            break;
                        }
                    }
                    if exists {
                        break;
                    }
                }
            }
        }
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

fn emit_dep_transfer_progress(
    events: Option<&EventSink>,
    key: &str,
    title: &str,
    stage: &str,
    message: impl Into<String>,
    percent: Option<u8>,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    speed_bps: u64,
) {
    if let Some(sink) = events {
        sink.emit_activity_progress(ActivityProgressEvent {
            key: key.to_string(),
            title: title.to_string(),
            stage: stage.to_string(),
            message: message.into(),
            percent,
            downloaded_bytes,
            total_bytes,
            speed_bps,
        });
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
    emit_dep_transfer_progress(events, key, title, stage, message, percent, 0, None, 0);
}

fn parse_percent_in_line(line: &str) -> Option<u8> {
    let bytes = line.as_bytes();
    for (idx, &b) in bytes.iter().enumerate() {
        if b == b'%' && idx > 0 {
            let mut start = idx;
            while start > 0 && bytes[start - 1].is_ascii_digit() {
                start -= 1;
            }
            if start < idx {
                if let Ok(num) = line[start..idx].parse::<u16>() {
                    if num <= 100 {
                        return Some(num as u8);
                    }
                }
            }
        }
    }
    None
}

fn run_winget_install(
    dep_key: &str,
    pkg_id: &str,
    label: &str,
    events: Option<&EventSink>,
) -> Result<String, String> {
    use std::io::Read;
    use std::process::Stdio;
    use std::time::{Duration, Instant};

    emit_dep_progress(
        events,
        dep_key,
        label,
        "checking",
        format!("Preparing {label} via winget…"),
        None,
    );

    let mut child = hidden_cmd("winget.exe")
        .args([
            "install",
            "--id",
            pkg_id,
            "-e",
            "--source",
            "winget",
            "--silent",
            "--disable-interactivity",
            "--accept-package-agreements",
            "--accept-source-agreements",
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to invoke winget for {label}: {e}"))?;

    let mut last_meaningful_line = String::new();
    let mut last_emit = Instant::now() - Duration::from_secs(1);

    let stderr_handle = child.stderr.take().map(|mut stderr| {
        std::thread::spawn(move || {
            let mut text = String::new();
            let _ = stderr.read_to_string(&mut text);
            text
        })
    });

    if let Some(mut stdout) = child.stdout.take() {
        let mut buf = [0u8; 512];
        let mut pending = String::new();
        while let Ok(n) = stdout.read(&mut buf) {
            if n == 0 {
                break;
            }
            let chunk = String::from_utf8_lossy(&buf[..n]);
            pending.push_str(&chunk);
            while let Some(pos) = pending.find(['\r', '\n']) {
                let raw_line = pending[..pos].trim().to_string();
                pending.drain(..=pos);
                let clean: String = raw_line
                    .chars()
                    .filter(|c| !c.is_control() && !matches!(c, '█' | '▒' | '▓' | '░'))
                    .collect();
                let clean = clean.trim();
                if clean.is_empty()
                    || clean.len() <= 2
                    || clean.chars().all(|c| matches!(c, '-' | '\\' | '|' | '/'))
                {
                    continue;
                }
                last_meaningful_line = clean.to_string();
                let lower = clean.to_ascii_lowercase();
                let (stage, pct) = if lower.contains("downloading") || lower.contains("mb /") || lower.contains("kb /") {
                    ("downloading", parse_percent_in_line(clean))
                } else if lower.contains("starting package install") || lower.contains("installing") {
                    ("installing", None)
                } else if lower.contains("successfully installed") {
                    ("done", Some(100))
                } else {
                    ("checking", parse_percent_in_line(clean))
                };
                if last_emit.elapsed() >= Duration::from_millis(220) || stage == "installing" {
                    last_emit = Instant::now();
                    emit_dep_progress(events, dep_key, label, stage, clean, pct);
                }
            }
        }
    }

    let stderr_text = stderr_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();

    let status = child
        .wait()
        .map_err(|e| format!("Failed waiting for winget on {label}: {e}"))?;

    if status.success() {
        emit_dep_progress(events, dep_key, label, "done", format!("{label} ready"), Some(100));
        Ok(format!("Installed {label} via winget"))
    } else {
        let stderr_trim = stderr_text.trim();
        let msg = if !stderr_trim.is_empty() {
            stderr_trim.lines().last().unwrap_or(stderr_trim)
        } else if !last_meaningful_line.is_empty() {
            last_meaningful_line.as_str()
        } else {
            "unknown error"
        };
        Err(format!(
            "winget install for {label} exited with code {}: {msg}",
            status.code().unwrap_or(-1)
        ))
    }
}

fn find_github_release_msi(
    repo: &str,
    scan_multiple: bool,
    asset_matcher: impl Fn(&str) -> bool,
) -> Result<(String, String, String, Option<u64>), String> {
    let url = if scan_multiple {
        format!("https://api.github.com/repos/{repo}/releases?per_page=8")
    } else {
        format!("https://api.github.com/repos/{repo}/releases/latest")
    };

    let resp = crate::http_client::get(
        &url,
        &[
            ("User-Agent", "Halcyon-App"),
            ("Accept", "application/vnd.github+json"),
        ],
        15,
    )?;
    if !resp.is_success() {
        return Err(format!("GitHub API HTTP {}", resp.status));
    }
    let val: serde_json::Value =
        serde_json::from_slice(&resp.body).map_err(|e| format!("Invalid GitHub JSON: {e}"))?;

    let releases: Vec<&serde_json::Value> = if scan_multiple {
        val.as_array()
            .map(|arr| {
                arr.iter()
                    .filter(|r| !r.get("prerelease").and_then(|v| v.as_bool()).unwrap_or(false))
                    .filter(|r| !r.get("draft").and_then(|v| v.as_bool()).unwrap_or(false))
                    .collect()
            })
            .unwrap_or_default()
    } else {
        vec![&val]
    };

    for rel in releases {
        let tag = rel
            .get("tag_name")
            .and_then(|v| v.as_str())
            .unwrap_or("latest")
            .to_string();
        if let Some(assets) = rel.get("assets").and_then(|v| v.as_array()) {
            for asset in assets {
                let Some(name) = asset.get("name").and_then(|v| v.as_str()) else {
                    continue;
                };
                if asset_matcher(name) {
                    let Some(dl_url) = asset
                        .get("browser_download_url")
                        .and_then(|v| v.as_str())
                    else {
                        continue;
                    };
                    let size = asset
                        .get("size")
                        .and_then(|v| v.as_u64())
                        .filter(|&n| n > 0);
                    return Ok((tag, name.to_string(), dl_url.to_string(), size));
                }
            }
        }
    }

    Err(format!("No compatible Windows x64 MSI found in {repo}"))
}

fn install_github_msi_fast(
    dep_key: &str,
    label: &str,
    repo: &str,
    scan_multiple: bool,
    asset_matcher: impl Fn(&str) -> bool,
    extra_msi_props: &[&str],
    events: Option<&EventSink>,
) -> Result<String, String> {
    emit_dep_progress(
        events,
        dep_key,
        label,
        "checking",
        format!("Fetching latest {label} installer from GitHub…"),
        None,
    );

    let (tag, asset_name, download_url, size_hint) =
        find_github_release_msi(repo, scan_multiple, asset_matcher)?;

    static DEP_TMP_SEQ: AtomicU64 = AtomicU64::new(1);
    let seq = DEP_TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp_dir = std::env::temp_dir().join(format!(
        "halcyon_dep_{}_{}_{}",
        dep_key,
        std::process::id(),
        seq
    ));
    let _ = fs::create_dir_all(&tmp_dir);
    let msi_path = tmp_dir.join(&asset_name);

    struct DirCleanup(PathBuf);
    impl Drop for DirCleanup {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    let _cleanup = DirCleanup(tmp_dir);

    emit_dep_transfer_progress(
        events,
        dep_key,
        label,
        "downloading",
        format!("Downloading {asset_name}"),
        Some(0),
        0,
        size_hint,
        0,
    );

    crate::http_client::download_to_file_with_progress_hinted(
        &download_url,
        &[("User-Agent", "Halcyon-App")],
        &msi_path,
        600,
        None,
        size_hint,
        |downloaded, content_len, speed_bps| {
            let total = content_len.or(size_hint);
            let pct = total
                .filter(|&t| t > 0)
                .map(|t| ((downloaded.saturating_mul(100)) / t).min(100) as u8);
            emit_dep_transfer_progress(
                events,
                dep_key,
                label,
                "downloading",
                format!("Downloading {asset_name}"),
                pct,
                downloaded,
                total,
                speed_bps,
            );
        },
    )?;

    emit_dep_progress(
        events,
        dep_key,
        label,
        "installing",
        format!("Installing {label} {tag}…"),
        None,
    );

    let msi_str = msi_path.to_string_lossy().to_string();
    let mut args: Vec<String> = vec![
        "/i".to_string(),
        msi_str,
        "/qn".to_string(),
        "/norestart".to_string(),
        "MSIFASTINSTALL=7".to_string(),
    ];
    for prop in extra_msi_props {
        args.push((*prop).to_string());
    }

    let out = hidden_cmd("msiexec.exe")
        .args(&args)
        .output()
        .map_err(|e| format!("Failed to invoke msiexec for {label}: {e}"))?;

    let code = out.status.code().unwrap_or(-1);
    // 0 = OK, 3010 = OK (reboot required), 1641 = OK (restart initiated)
    if out.status.success() || code == 3010 || code == 1641 {
        emit_dep_progress(
            events,
            dep_key,
            label,
            "done",
            format!("{label} {tag} installed"),
            Some(100),
        );
        Ok(format!("Installed {label} {tag}"))
    } else {
        Err(format!("msiexec for {label} exited with code {code}"))
    }
}

pub fn install_dependency_sync(id: String, events: Option<EventSink>) -> Result<String, String> {
    let ev_ref = events.as_ref();
    match id.as_str() {
        "pwsh" => {
            let direct = install_github_msi_fast(
                "pwsh",
                "PowerShell 7",
                "PowerShell/PowerShell",
                true,
                |name| {
                    let lower = name.to_ascii_lowercase();
                    lower.starts_with("powershell-") && lower.ends_with("-win-x64.msi")
                },
                &[
                    "ADD_EXPLORER_CONTEXT_MENU_OPENPOWERSHELL=0",
                    "ADD_FILE_CONTEXT_MENU_RUNPOWERSHELL=0",
                    "ENABLE_PSREMOTING=0",
                    "REGISTER_MANIFEST=1",
                    "USE_MU=0",
                    "ENABLE_MU=0",
                ],
                ev_ref,
            );
            match direct {
                Ok(msg) => Ok(msg),
                Err(_) => run_winget_install("pwsh", "Microsoft.PowerShell", "PowerShell 7", ev_ref),
            }
        }
        "7zip" => {
            let direct = install_github_msi_fast(
                "7zip",
                "7-Zip",
                "ip7z/7zip",
                false,
                |name| {
                    let lower = name.to_ascii_lowercase();
                    lower.starts_with("7z") && lower.ends_with("-x64.msi")
                },
                &[],
                ev_ref,
            );
            match direct {
                Ok(msg) => Ok(msg),
                Err(_) => run_winget_install("7zip", "7zip.7zip", "7-Zip", ev_ref),
            }
        }
        "git" => run_winget_install("git", "Git.Git", "Git", ev_ref),
        "python" => run_winget_install("python", "Python.Python.3.12", "Python 3.12", ev_ref),
        "automation_workspace" => {
            let paths = load_paths_config_sync();
            let root = Path::new(&paths.automation_root);
            emit_dep_progress(
                ev_ref,
                "automation_workspace",
                "Workspace",
                "installing",
                format!("Creating {} folders…", root.display()),
                Some(50),
            );
            ensure_workspace_scaffold(root)?;
            emit_dep_progress(ev_ref, "automation_workspace", "Workspace", "done", "Workspace ready", Some(100));
            Ok(format!("Prepared workspace folders under {}", root.display()))
        }
        "bot_bettergi" => {
            let bgi_dir = bots_dir().join("BetterGI").join("BetterGI");
            let _ = fs::create_dir_all(&bgi_dir);
            let res = crate::runner::update_bot_silent_pub(
                "GenshinImpact".to_string(),
                None,
                Some("bot_bettergi"),
                ev_ref,
            );
            if res.is_ok() {
                let _ = crate::bot_config::ensure_bot_runtime_config_ready("GenshinImpact");
            }
            res
        }
        "bot_march7th" => {
            let _ = fs::create_dir_all(bots_dir().join("March7thAssistant").join("March7thAssistant_full"));
            let res = crate::runner::update_bot_silent_pub(
                "StarRail".to_string(),
                None,
                Some("bot_march7th"),
                ev_ref,
            );
            if res.is_ok() {
                let _ = crate::bot_config::ensure_bot_runtime_config_ready("StarRail");
            }
            res
        }
        "bot_maaend" => {
            let _ = fs::create_dir_all(bots_dir().join("MaaEnd"));
            let res = crate::runner::update_bot_silent_pub(
                "Endfield".to_string(),
                None,
                Some("bot_maaend"),
                ev_ref,
            );
            if res.is_ok() {
                crate::bot_config::ensure_bot_runtime_config_ready("Endfield")?;
            }
            res
        }
        "bot_maa" => {
            let _ = fs::create_dir_all(bots_dir().join("MAA"));
            let res = crate::runner::update_bot_silent_pub("Arknights".to_string(), None, Some("bot_maa"), ev_ref);
            if res.is_ok() {
                crate::bot_config::ensure_bot_runtime_config_ready("Arknights")?;
            }
            res
        }
        "bot_nkas" => {
            let _ = fs::create_dir_all(bots_dir().join("NKAS"));
            let res = crate::runner::update_bot_silent_pub("Nikke".to_string(), None, Some("bot_nkas"), ev_ref);
            if res.is_ok() {
                crate::bot_config::ensure_bot_runtime_config_ready("Nikke")?;
            }
            res
        }
        "bot_maafgo" => {
            let _ = fs::create_dir_all(bots_dir().join("MaaFgo"));
            let res = crate::runner::update_bot_silent_pub("FateGrandOrder".to_string(), None, Some("bot_maafgo"), ev_ref);
            if res.is_ok() {
                let _ = crate::bot_config::ensure_bot_runtime_config_ready("FateGrandOrder");
            }
            res
        }
        "bot_onedragon" => {
            let _ = fs::create_dir_all(bots_dir().join("OneDragon-Env"));
            let res = crate::runner::update_bot_silent_pub(
                "ZenlessZoneZero".to_string(),
                None,
                Some("bot_onedragon"),
                ev_ref,
            );
            if res.is_ok() {
                let _ = crate::bot_config::ensure_bot_runtime_config_ready("ZenlessZoneZero");
            }
            res
        }
        _ => Err(format!("Unknown dependency id: {id}")),
    }
}

/* ===========================
   BACKUP EXPORT & IMPORT (PLAINTEXT + AES-256-GCM ENCRYPTED)
=========================== */

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;

pub const ENCRYPTED_BACKUP_FORMAT: &str = "halcyon-encrypted-backup";
const ENCRYPTED_BACKUP_VERSION: u32 = 1;
const ENCRYPTED_BACKUP_KDF: &str = "pbkdf2-hmac-sha256";
const PBKDF2_ITERATIONS: u32 = 200_000;
const PBKDF2_MIN_ITERATIONS: u32 = 10_000;
const PBKDF2_MAX_ITERATIONS: u32 = 5_000_000;
const BACKUP_SALT_LEN: usize = 16;
const BACKUP_NONCE_LEN: usize = 12;
const BACKUP_KEY_LEN: usize = 32;
const MIN_BACKUP_PASSPHRASE_LEN: usize = 6;

const PASSPHRASE_REQUIRED_ERR: &str = "PASSPHRASE_REQUIRED: This backup is encrypted. Enter the backup passphrase to decrypt and import it.";
const WRONG_PASSPHRASE_OR_CORRUPT_ERR: &str = "Wrong passphrase or corrupted encrypted backup.";

/// Allowlisted account & webhook files in `%APPDATA%\Halcyon\` included in encrypted backups,
/// paired with the top-level JSON fields sealed via Windows DPAPI on disk.
const BACKUP_ACCOUNT_FILES: &[(&str, &[&str])] = &[
    ("hoyolab.json", &["cookie"]),
    ("arknights.json", &["token"]),
    ("blablalink.json", &["cookie"]),
    ("skport.json", &["account_token", "cred", "salt"]),
    ("wuwa.json", &["auto_token", "access_token"]),
    ("morimens.json", &[]),
    ("fgo.json", &[]),
    ("webhook.json", &["url"]),
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct BackupExportFileResult {
    /// Destination path written, or `None` if the user cancelled the Save As dialog.
    pub path: Option<String>,
    /// True when the backup was encrypted with AES-256-GCM.
    pub encrypted: bool,
    /// Number of saved account/webhook files embedded (always 0 for plaintext backups).
    #[cfg_attr(test, ts(type = "number"))]
    pub accounts_included: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct BackupImportResult {
    /// Human-readable summary (e.g. `"Restored paths, preferences & layout, 2 routines, 3 accounts."`).
    pub summary: String,
    /// True when the imported file was a passphrase-encrypted backup envelope.
    pub encrypted: bool,
    /// Individual restored section labels.
    pub restored_sections: Vec<String>,
    /// Number of account/webhook credential files restored and re-sealed with DPAPI.
    #[cfg_attr(test, ts(type = "number"))]
    pub accounts_restored: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct EncryptedBackupEnvelope {
    format: String,
    version: u32,
    kdf: String,
    iterations: u32,
    salt_b64: String,
    nonce_b64: String,
    ciphertext_b64: String,
}

fn hmac_sha256_pads(key: &[u8]) -> ([u8; 64], [u8; 64]) {
    let mut key_block = [0u8; 64];
    if key.len() > 64 {
        let digest = crate::api_common::sha256(key);
        key_block[..32].copy_from_slice(&digest);
    } else {
        key_block[..key.len()].copy_from_slice(key);
    }
    let mut ipad = [0x36u8; 64];
    let mut opad = [0x5cu8; 64];
    for i in 0..64 {
        ipad[i] ^= key_block[i];
        opad[i] ^= key_block[i];
    }
    (ipad, opad)
}

fn hmac_sha256_with_pads(ipad: &[u8; 64], opad: &[u8; 64], msg: &[u8]) -> [u8; 32] {
    let inner_hash = if msg.len() == 32 {
        let mut buf = [0u8; 96];
        buf[..64].copy_from_slice(ipad);
        buf[64..96].copy_from_slice(msg);
        crate::api_common::sha256(&buf)
    } else {
        let mut inner = Vec::with_capacity(64 + msg.len());
        inner.extend_from_slice(ipad);
        inner.extend_from_slice(msg);
        crate::api_common::sha256(&inner)
    };

    let mut outer = [0u8; 96];
    outer[..64].copy_from_slice(opad);
    outer[64..96].copy_from_slice(&inner_hash);
    crate::api_common::sha256(&outer)
}

/// Pure-Rust PBKDF2-HMAC-SHA256 (RFC 8018 / RFC 7914) built on `crate::api_common::sha256`.
fn pbkdf2_hmac_sha256(password: &[u8], salt: &[u8], iterations: u32, dk_len: usize) -> Vec<u8> {
    assert!(iterations > 0, "PBKDF2 iterations must be >= 1");
    let (ipad, opad) = hmac_sha256_pads(password);
    let mut out = Vec::with_capacity(dk_len);
    let mut block_index: u32 = 1;
    let mut first_msg = Vec::with_capacity(salt.len() + 4);

    while out.len() < dk_len {
        first_msg.clear();
        first_msg.extend_from_slice(salt);
        first_msg.extend_from_slice(&block_index.to_be_bytes());

        let mut u = hmac_sha256_with_pads(&ipad, &opad, &first_msg);
        let mut t = u;
        for _ in 1..iterations {
            u = hmac_sha256_with_pads(&ipad, &opad, &u);
            for (dst, src) in t.iter_mut().zip(u.iter()) {
                *dst ^= *src;
            }
        }

        let take = (dk_len - out.len()).min(t.len());
        out.extend_from_slice(&t[..take]);
        block_index = block_index
            .checked_add(1)
            .expect("PBKDF2 derived key length overflow");
    }

    out
}

fn pbkdf2_hmac_sha256_key(password: &[u8], salt: &[u8], iterations: u32) -> [u8; BACKUP_KEY_LEN] {
    let derived = pbkdf2_hmac_sha256(password, salt, iterations, BACKUP_KEY_LEN);
    let mut key = [0u8; BACKUP_KEY_LEN];
    key.copy_from_slice(&derived);
    key
}

#[cfg(windows)]
fn fill_backup_random(buf: &mut [u8]) -> Result<(), String> {
    use std::ffi::c_void;

    const BCRYPT_USE_SYSTEM_PREFERRED_RNG: u32 = 0x0000_0002;

    #[link(name = "bcrypt")]
    unsafe extern "system" {
        fn BCryptGenRandom(
            h_algorithm: *mut c_void,
            pb_buffer: *mut u8,
            cb_buffer: u32,
            dw_flags: u32,
        ) -> i32;
    }

    let len = u32::try_from(buf.len()).map_err(|_| "Random buffer too large.".to_string())?;
    // SAFETY: `buf` is a valid, writable slice of `len` bytes; a null algorithm handle selects
    // the system-preferred CSPRNG per Microsoft documentation.
    let status = unsafe {
        BCryptGenRandom(
            std::ptr::null_mut(),
            buf.as_mut_ptr(),
            len,
            BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        )
    };
    if status < 0 {
        return Err(format!(
            "Windows CSPRNG (BCryptGenRandom) failed with NTSTATUS 0x{:08X}",
            status as u32
        ));
    }
    Ok(())
}

#[cfg(not(windows))]
fn fill_backup_random(buf: &mut [u8]) -> Result<(), String> {
    use std::io::Read;
    fs::File::open("/dev/urandom")
        .and_then(|mut f| f.read_exact(buf))
        .map_err(|e| format!("OS CSPRNG (/dev/urandom) failed: {e}"))
}

fn encrypted_backup_aad(
    format: &str,
    version: u32,
    kdf: &str,
    iterations: u32,
    salt_b64: &str,
) -> String {
    format!("{format}:v{version}:{kdf}:{iterations}:{salt_b64}")
}

fn validate_export_passphrase(passphrase: &str) -> Result<(), String> {
    if passphrase.trim().is_empty() || passphrase.chars().count() < MIN_BACKUP_PASSPHRASE_LEN {
        return Err(format!(
            "Backup passphrase must be at least {MIN_BACKUP_PASSPHRASE_LEN} characters long."
        ));
    }
    Ok(())
}

fn encrypt_backup_payload(plaintext: &[u8], passphrase: &str) -> Result<String, String> {
    validate_export_passphrase(passphrase)?;

    let mut salt = [0u8; BACKUP_SALT_LEN];
    let mut nonce_bytes = [0u8; BACKUP_NONCE_LEN];
    fill_backup_random(&mut salt)?;
    fill_backup_random(&mut nonce_bytes)?;

    let salt_b64 = BASE64.encode(salt);
    let nonce_b64 = BASE64.encode(nonce_bytes);
    let aad = encrypted_backup_aad(
        ENCRYPTED_BACKUP_FORMAT,
        ENCRYPTED_BACKUP_VERSION,
        ENCRYPTED_BACKUP_KDF,
        PBKDF2_ITERATIONS,
        &salt_b64,
    );

    let mut key = pbkdf2_hmac_sha256_key(passphrase.as_bytes(), &salt, PBKDF2_ITERATIONS);
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|_| "Failed to initialize AES-256-GCM cipher.".to_string())?;
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ciphertext_res = cipher.encrypt(
        nonce,
        Payload {
            msg: plaintext,
            aad: aad.as_bytes(),
        },
    );
    key.fill(0);
    std::hint::black_box(&key);

    let ciphertext =
        ciphertext_res.map_err(|_| "Failed to encrypt Halcyon backup payload.".to_string())?;

    let envelope = EncryptedBackupEnvelope {
        format: ENCRYPTED_BACKUP_FORMAT.to_string(),
        version: ENCRYPTED_BACKUP_VERSION,
        kdf: ENCRYPTED_BACKUP_KDF.to_string(),
        iterations: PBKDF2_ITERATIONS,
        salt_b64,
        nonce_b64,
        ciphertext_b64: BASE64.encode(ciphertext),
    };

    serde_json::to_string_pretty(&envelope)
        .map_err(|e| format!("Failed to serialize encrypted backup envelope: {e}"))
}

fn decrypt_backup_envelope(envelope_json: &str, passphrase: &str) -> Result<Vec<u8>, String> {
    let envelope: EncryptedBackupEnvelope = serde_json::from_str(envelope_json.trim())
        .map_err(|_| WRONG_PASSPHRASE_OR_CORRUPT_ERR.to_string())?;

    if envelope.format != ENCRYPTED_BACKUP_FORMAT
        || envelope.version != ENCRYPTED_BACKUP_VERSION
        || envelope.kdf != ENCRYPTED_BACKUP_KDF
        || !(PBKDF2_MIN_ITERATIONS..=PBKDF2_MAX_ITERATIONS).contains(&envelope.iterations)
    {
        return Err(WRONG_PASSPHRASE_OR_CORRUPT_ERR.to_string());
    }

    let salt = BASE64
        .decode(envelope.salt_b64.trim())
        .map_err(|_| WRONG_PASSPHRASE_OR_CORRUPT_ERR.to_string())?;
    let nonce_bytes = BASE64
        .decode(envelope.nonce_b64.trim())
        .map_err(|_| WRONG_PASSPHRASE_OR_CORRUPT_ERR.to_string())?;
    let ciphertext = BASE64
        .decode(envelope.ciphertext_b64.trim())
        .map_err(|_| WRONG_PASSPHRASE_OR_CORRUPT_ERR.to_string())?;

    if salt.len() != BACKUP_SALT_LEN || nonce_bytes.len() != BACKUP_NONCE_LEN || ciphertext.len() < 16 {
        return Err(WRONG_PASSPHRASE_OR_CORRUPT_ERR.to_string());
    }

    let aad = encrypted_backup_aad(
        &envelope.format,
        envelope.version,
        &envelope.kdf,
        envelope.iterations,
        &envelope.salt_b64,
    );

    let mut key = pbkdf2_hmac_sha256_key(passphrase.as_bytes(), &salt, envelope.iterations);
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|_| WRONG_PASSPHRASE_OR_CORRUPT_ERR.to_string())?;
    let nonce = Nonce::from_slice(&nonce_bytes);
    let plaintext_res = cipher.decrypt(
        nonce,
        Payload {
            msg: &ciphertext,
            aad: aad.as_bytes(),
        },
    );
    key.fill(0);
    std::hint::black_box(&key);

    plaintext_res.map_err(|_| WRONG_PASSPHRASE_OR_CORRUPT_ERR.to_string())
}

/// Returns `true` when `raw` is a JSON object identifying a Halcyon passphrase-encrypted backup
/// envelope (`"format": "halcyon-encrypted-backup"`).
pub fn is_encrypted_backup_json(raw: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(raw.trim())
        .ok()
        .and_then(|v| {
            v.as_object()
                .and_then(|obj| obj.get("format"))
                .and_then(|f| f.as_str())
                .map(|s| s == ENCRYPTED_BACKUP_FORMAT)
        })
        .unwrap_or(false)
}

/// Recursively decrypt any `dpapi:v1:...` string values inside a JSON tree so the exported
/// backup is portable across Windows machines and reinstalls.
fn unseal_dpapi_json_value(val: &mut serde_json::Value) -> Result<(), String> {
    match val {
        serde_json::Value::String(s) => {
            if s.starts_with(crate::security::DPAPI_PREFIX) {
                let (plain, _) = crate::security::dpapi_decrypt_or_plain(s)?;
                *s = plain;
            }
            Ok(())
        }
        serde_json::Value::Array(items) => {
            for item in items {
                unseal_dpapi_json_value(item)?;
            }
            Ok(())
        }
        serde_json::Value::Object(map) => {
            for (_, v) in map.iter_mut() {
                unseal_dpapi_json_value(v)?;
            }
            Ok(())
        }
        _ => Ok(()),
    }
}

fn collect_decrypted_accounts(base: &Path) -> serde_json::Map<String, serde_json::Value> {
    let mut accounts = serde_json::Map::new();
    for (filename, _) in BACKUP_ACCOUNT_FILES {
        let path = base.join(filename);
        if !path.is_file() {
            continue;
        }
        let Ok(raw) = fs::read_to_string(&path) else {
            continue;
        };
        let Ok(mut parsed) = serde_json::from_str::<serde_json::Value>(&raw) else {
            continue;
        };
        if let Err(e) = unseal_dpapi_json_value(&mut parsed) {
            eprintln!("[Halcyon Backup] Skipping {filename}: {e}");
            continue;
        }
        accounts.insert((*filename).to_string(), parsed);
    }
    accounts
}

fn build_backup_bundle_from_dir(
    base: &Path,
    include_paths: bool,
    include_accounts: bool,
) -> (serde_json::Value, usize) {
    let ui_state: serde_json::Value = fs::read_to_string(base.join("ui_state.json"))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(serde_json::Value::Null);
    let routines: serde_json::Value = fs::read_to_string(base.join("routines.json"))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| serde_json::Value::Array(Vec::new()));

    let mut bundle = serde_json::Map::new();
    bundle.insert(
        "schema".to_string(),
        serde_json::Value::String("halcyon-backup-v1".to_string()),
    );
    bundle.insert(
        "version".to_string(),
        serde_json::Value::String(env!("CARGO_PKG_VERSION").to_string()),
    );
    bundle.insert(
        "exported_at".to_string(),
        serde_json::Value::String(crate::runner::now_iso_like()),
    );
    if include_paths {
        let paths_config = load_paths_config_sync();
        if let Ok(pc_val) = serde_json::to_value(paths_config) {
            bundle.insert("paths_config".to_string(), pc_val);
        }
    }
    bundle.insert("ui_state".to_string(), ui_state);
    bundle.insert("routines".to_string(), routines);

    let accounts_included = if include_accounts {
        let accounts = collect_decrypted_accounts(base);
        let count = accounts.len();
        bundle.insert(
            "encrypted_accounts".to_string(),
            serde_json::Value::Object(accounts),
        );
        count
    } else {
        0
    };

    (serde_json::Value::Object(bundle), accounts_included)
}

fn export_halcyon_backup_from_dir(
    base: &Path,
    passphrase: Option<&str>,
    include_paths: bool,
) -> Result<(String, bool, usize), String> {
    let clean_pass = passphrase.filter(|p| !p.is_empty());
    let Some(pass) = clean_pass else {
        let (bundle, _) = build_backup_bundle_from_dir(base, include_paths, false);
        let json = serde_json::to_string_pretty(&bundle)
            .map_err(|e| format!("Failed to serialize backup: {e}"))?;
        return Ok((json, false, 0));
    };

    validate_export_passphrase(pass)?;
    let (bundle, accounts_included) = build_backup_bundle_from_dir(base, include_paths, true);
    let payload_bytes = serde_json::to_vec(&bundle)
        .map_err(|e| format!("Failed to serialize backup payload: {e}"))?;
    let envelope_json = encrypt_backup_payload(&payload_bytes, pass)?;
    Ok((envelope_json, true, accounts_included))
}

pub fn export_halcyon_backup_sync() -> Result<String, String> {
    let base = halcyon_appdata_dir();
    let (json, _, _) = export_halcyon_backup_from_dir(&base, None, true)?;
    Ok(json)
}

/// Export a Halcyon backup JSON string.
///
/// - When `passphrase` is `None` or empty, exports the standard plaintext `halcyon-backup-v1`
///   bundle (no credentials).
/// - When `passphrase` is `Some(p)` (minimum 6 characters), embeds all DPAPI-decrypted account
///   & webhook files under `"encrypted_accounts"` and encrypts the full bundle with AES-256-GCM
///   using a PBKDF2-HMAC-SHA256 (200,000 iterations) key, returning a `"halcyon-encrypted-backup"`
///   JSON envelope.
pub fn export_halcyon_backup_with_passphrase_sync(
    passphrase: Option<&str>,
) -> Result<String, String> {
    let clean_pass = passphrase.filter(|p| !p.is_empty());
    if clean_pass.is_none() {
        return export_halcyon_backup_sync();
    }
    let base = halcyon_appdata_dir();
    let (json, _, _) = export_halcyon_backup_from_dir(&base, clean_pass, true)?;
    Ok(json)
}

#[cfg(windows)]
fn save_backup_json_with_dialog(
    json: &str,
    title: &str,
    file_name: String,
    owner_hwnd: Option<isize>,
) -> Result<Option<String>, String> {
    let initial_dir = std::env::var("USERPROFILE")
        .ok()
        .map(|p| PathBuf::from(p).join("Documents"))
        .filter(|p| p.is_dir())
        .unwrap_or_else(automation_root_dir)
        .to_string_lossy()
        .to_string();

    let title_owned = title.to_string();
    let chosen = std::thread::spawn(move || {
        win_folder_dialog::pick_save_file(&title_owned, &file_name, &initial_dir, owner_hwnd)
    })
    .join()
    .map_err(|_| "Save file dialog thread panicked".to_string())??;

    let Some(dest) = chosen else {
        return Ok(None);
    };
    crate::http_client::atomic_write(Path::new(&dest), json.as_bytes())
        .map_err(|e| format!("Could not write backup to {dest}: {e}"))?;
    Ok(Some(dest))
}

/// Open the native Windows Save As dialog and write the serialized Halcyon backup JSON
/// directly to the user-selected destination. Returns `Ok(None)` if the user cancelled.
pub fn export_halcyon_backup_to_file_sync(
    default_filename: Option<String>,
    owner_hwnd: Option<isize>,
) -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        let json = export_halcyon_backup_sync()?;
        let fallback_name = format!(
            "halcyon-backup-{}.json",
            crate::runner::now_iso_like()
                .get(..10)
                .unwrap_or("export")
        );
        let file_name = default_filename
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(fallback_name);
        save_backup_json_with_dialog(&json, "Export Halcyon backup", file_name, owner_hwnd)
    }
    #[cfg(not(windows))]
    {
        let _ = (default_filename, owner_hwnd);
        Err("Native save dialog is only supported on Windows.".to_string())
    }
}

/// Open the native Windows Save As dialog and atomically write either a plaintext or
/// AES-256-GCM passphrase-encrypted Halcyon backup JSON file.
pub fn export_halcyon_backup_to_file_with_passphrase_sync(
    passphrase: Option<&str>,
) -> Result<BackupExportFileResult, String> {
    export_halcyon_backup_to_file_with_passphrase_and_options_sync(None, None, passphrase)
}

/// Same as [`export_halcyon_backup_to_file_with_passphrase_sync`], allowing callers to supply a
/// custom suggested filename and parent window HWND for the native Windows Save As dialog.
pub fn export_halcyon_backup_to_file_with_passphrase_and_options_sync(
    default_filename: Option<String>,
    owner_hwnd: Option<isize>,
    passphrase: Option<&str>,
) -> Result<BackupExportFileResult, String> {
    #[cfg(windows)]
    {
        let base = halcyon_appdata_dir();
        let (json, encrypted, accounts_included) =
            export_halcyon_backup_from_dir(&base, passphrase, true)?;
        let fallback_name = if encrypted {
            "halcyon-backup-encrypted.json".to_string()
        } else {
            format!(
                "halcyon-backup-{}.json",
                crate::runner::now_iso_like()
                    .get(..10)
                    .unwrap_or("export")
            )
        };
        let file_name = default_filename
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(fallback_name);
        let title = if encrypted {
            "Export encrypted Halcyon backup"
        } else {
            "Export Halcyon backup"
        };
        let path = save_backup_json_with_dialog(&json, title, file_name, owner_hwnd)?;
        Ok(BackupExportFileResult {
            path,
            encrypted,
            accounts_included,
        })
    }
    #[cfg(not(windows))]
    {
        let _ = (default_filename, owner_hwnd, passphrase);
        Err("Native save dialog is only supported on Windows.".to_string())
    }
}

/// Import a `halcyon-backup-v1` JSON bundle (the file's text, as sent by the frontend).
///
/// Writes `ui_state.json` straight to disk. A running app should call
/// [`import_halcyon_backup_with_store`] or [`import_halcyon_backup_with_passphrase_store`]
/// instead, or its live `UiStateStore` will overwrite the restored preferences with its stale
/// in-memory copy on the next save.
pub fn import_halcyon_backup_sync(json_str: String) -> Result<String, String> {
    import_halcyon_backup_inner(&json_str, None, None).map(|r| r.summary)
}

/// Import a `halcyon-backup-v1` JSON bundle, applying the preferences section through the live
/// `UiStateStore` (synchronous write-through) so memory and `ui_state.json` stay coherent.
/// Delegates to [`import_halcyon_backup_with_passphrase_store`] so encrypted backups return a
/// clear `PASSPHRASE_REQUIRED` error.
pub fn import_halcyon_backup_with_store(
    json_str: String,
    ui_state: &crate::ui_state::UiStateStore,
) -> Result<String, String> {
    import_halcyon_backup_with_passphrase_store(&json_str, None, ui_state).map(|r| r.summary)
}

/// Import either a plaintext `halcyon-backup-v1` bundle or an AES-256-GCM passphrase-encrypted
/// `"halcyon-encrypted-backup"` envelope, applying preferences through the live `UiStateStore`
/// and re-sealing any restored account/webhook secrets with this machine's Windows DPAPI.
pub fn import_halcyon_backup_with_passphrase_store(
    json_str: &str,
    passphrase: Option<&str>,
    store: &crate::ui_state::UiStateStore,
) -> Result<BackupImportResult, String> {
    import_halcyon_backup_inner(json_str, passphrase, Some(store))
}

fn halcyon_appdata_dir() -> PathBuf {
    crate::api_common::halcyon_data_dir()
}

/// Sections of a backup bundle, fully parsed and validated before anything is written.
struct BackupSections {
    paths: Option<PathsConfig>,
    ui: Option<crate::ui_state::UiState>,
    routines: Option<(Vec<u8>, usize)>,
    accounts: Vec<(String, Vec<u8>)>,
}

fn prepare_sealed_accounts(
    obj: &serde_json::Map<String, serde_json::Value>,
) -> Result<Vec<(String, Vec<u8>)>, String> {
    let Some(accounts_val) = obj.get("encrypted_accounts") else {
        return Ok(Vec::new());
    };
    let Some(accounts_map) = accounts_val.as_object() else {
        return Err("Backup accounts section is invalid (expected a JSON object).".to_string());
    };

    let mut prepared = Vec::new();
    for (filename, secret_fields) in BACKUP_ACCOUNT_FILES {
        let Some(raw_account) = accounts_map.get(*filename) else {
            continue;
        };
        let mut account_val = raw_account.clone();
        let Some(account_obj) = account_val.as_object_mut() else {
            return Err(format!("Backup account section '{filename}' is invalid."));
        };

        for field in *secret_fields {
            if let Some(serde_json::Value::String(secret)) = account_obj.get_mut(*field) {
                if !secret.is_empty() && !secret.starts_with(crate::security::DPAPI_PREFIX) {
                    *secret = crate::security::dpapi_encrypt_string(secret)?;
                }
            }
        }

        let bytes = serde_json::to_vec_pretty(&account_val)
            .map_err(|e| format!("Failed to serialize account '{filename}': {e}"))?;
        prepared.push(((*filename).to_string(), bytes));
    }

    Ok(prepared)
}

fn parse_backup_sections(json_str: &str) -> Result<BackupSections, String> {
    let parsed: serde_json::Value = serde_json::from_str(json_str.trim())
        .map_err(|e| format!("Invalid backup JSON: {e}"))?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| "Backup file must be a JSON object.".to_string())?;
    if obj.get("schema").and_then(|v| v.as_str()) != Some("halcyon-backup-v1") {
        return Err("Unrecognized backup file format (expected halcyon-backup-v1).".to_string());
    }
    let paths = obj
        .get("paths_config")
        .and_then(|pc| serde_json::from_value::<PathsConfig>(pc.clone()).ok());
    let ui = match obj.get("ui_state") {
        Some(ui) if ui.is_object() => Some(
            serde_json::from_value::<crate::ui_state::UiState>(ui.clone())
                .map_err(|e| format!("Backup preferences section is invalid: {e}"))?,
        ),
        _ => None,
    };
    let routines = match obj.get("routines") {
        Some(rt) => match rt.as_array() {
            Some(arr) => Some((
                serde_json::to_vec_pretty(rt)
                    .map_err(|e| format!("Failed to serialize routines: {e}"))?,
                arr.len(),
            )),
            None => None,
        },
        None => None,
    };
    let accounts = prepare_sealed_accounts(obj)?;
    if paths.is_none() && ui.is_none() && routines.is_none() && accounts.is_empty() {
        return Err("Backup file did not contain any restorable sections.".to_string());
    }
    Ok(BackupSections {
        paths,
        ui,
        routines,
        accounts,
    })
}

/// Write validated preferences, routines, and DPAPI-sealed accounts under `base`, with
/// preferences applied either through the live store or atomically to `ui_state_file`.
/// Returns the restored-section labels.
fn apply_backup_sections(
    sections: BackupSections,
    base: &Path,
    ui_state_file: &Path,
    store: Option<&crate::ui_state::UiStateStore>,
) -> Result<Vec<String>, String> {
    let mut restored: Vec<String> = Vec::new();
    if let Some(cfg) = sections.paths {
        save_paths_config_sync(&cfg)?;
        restored.push("paths".to_string());
    }
    if let Some(ui) = sections.ui {
        match store {
            Some(store) => {
                store
                    .replace_state(ui)
                    .map_err(|e| format!("Failed to write ui_state.json: {e}"))?;
            }
            None => {
                let text = serde_json::to_vec_pretty(&ui)
                    .map_err(|e| format!("Failed to serialize UI state: {e}"))?;
                crate::http_client::atomic_write(ui_state_file, &text)
                    .map_err(|e| format!("Failed to write ui_state.json: {e}"))?;
            }
        }
        restored.push("preferences & layout".to_string());
    }
    if let Some((text, count)) = sections.routines {
        crate::http_client::atomic_write(&base.join("routines.json"), &text)
            .map_err(|e| format!("Failed to write routines.json: {e}"))?;
        restored.push(format!("{count} routine{}", if count == 1 { "" } else { "s" }));
    }
    if !sections.accounts.is_empty() {
        let count = sections.accounts.len();
        for (filename, bytes) in sections.accounts {
            crate::http_client::atomic_write(&base.join(&filename), &bytes)
                .map_err(|e| format!("Failed to write {filename}: {e}"))?;
        }
        restored.push(format!("{count} account{}", if count == 1 { "" } else { "s" }));
    }
    Ok(restored)
}

fn import_halcyon_backup_in_dir(
    json_str: &str,
    passphrase: Option<&str>,
    base: &Path,
    ui_state_file: &Path,
    store: Option<&crate::ui_state::UiStateStore>,
) -> Result<BackupImportResult, String> {
    let encrypted = is_encrypted_backup_json(json_str);
    let inner_json = if encrypted {
        let pass = passphrase
            .filter(|p| !p.is_empty())
            .ok_or_else(|| PASSPHRASE_REQUIRED_ERR.to_string())?;
        let plain_bytes = decrypt_backup_envelope(json_str, pass)?;
        String::from_utf8(plain_bytes)
            .map_err(|_| WRONG_PASSPHRASE_OR_CORRUPT_ERR.to_string())?
    } else {
        json_str.to_string()
    };

    // Validate every section (and DPAPI-seal accounts) BEFORE writing anything to disk.
    let sections = parse_backup_sections(&inner_json)?;
    let accounts_restored = sections.accounts.len();
    fs::create_dir_all(base)
        .map_err(|e| format!("Could not prepare Halcyon config folder: {e}"))?;
    let restored_sections = apply_backup_sections(sections, base, ui_state_file, store)?;
    let summary = format!("Restored {}.", restored_sections.join(", "));
    Ok(BackupImportResult {
        summary,
        encrypted,
        restored_sections,
        accounts_restored,
    })
}

fn import_halcyon_backup_inner(
    json_str: &str,
    passphrase: Option<&str>,
    store: Option<&crate::ui_state::UiStateStore>,
) -> Result<BackupImportResult, String> {
    let base = halcyon_appdata_dir();
    let ui_state_file = store
        .map(|s| s.path().to_path_buf())
        .unwrap_or_else(crate::ui_state::ui_state_path);
    import_halcyon_backup_in_dir(json_str, passphrase, &base, &ui_state_file, store)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ui_state::{ThemePreference, UiState, UiStateStore};

    // Bundles here never carry `paths_config`, so nothing touches the real %APPDATA%.
    fn temp_base(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("halcyon_backup_{tag}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn backup_sections_are_validated_before_anything_is_written() {
        assert!(parse_backup_sections("not json").is_err());
        assert!(parse_backup_sections(r#"{"schema":"other"}"#).is_err());
        assert!(parse_backup_sections(r#"{"schema":"halcyon-backup-v1"}"#)
            .err()
            .unwrap()
            .contains("restorable"));
        // A malformed preferences section fails the whole import instead of being written raw.
        let bad = r#"{"schema":"halcyon-backup-v1","ui_state":{"theme":42},"routines":[]}"#;
        assert!(parse_backup_sections(bad).err().unwrap().contains("preferences"));
        let ok = r#"{"schema":"halcyon-backup-v1","ui_state":{"theme":"light","onboarded":true},"routines":[{"id":"a"},{"id":"b"}]}"#;
        let s = parse_backup_sections(ok).unwrap();
        assert!(s.paths.is_none());
        assert_eq!(s.ui.as_ref().unwrap().theme, ThemePreference::Light);
        assert_eq!(s.routines.as_ref().unwrap().1, 2);
    }

    #[test]
    fn backup_import_with_store_keeps_memory_and_disk_coherent() {
        let base = temp_base("store");
        let ui_path = base.join("ui_state.json");
        // Long debounce: a stale pending save would only land after the import if not superseded.
        let store = UiStateStore::open_with_debounce(ui_path.clone(), Duration::from_millis(150));
        store.update(|s| s.sidebar_open = false); // pending, unsaved in-memory change

        let bundle = r#"{"schema":"halcyon-backup-v1","ui_state":{"theme":"light","onboarded":true,"redeemedCodes":["X1"]},"routines":[{"id":"r1"}]}"#;
        let restored =
            apply_backup_sections(parse_backup_sections(bundle).unwrap(), &base, &ui_path, Some(&store)).unwrap();
        assert_eq!(restored, vec!["preferences & layout".to_string(), "1 routine".to_string()]);

        let mem = store.get();
        assert_eq!(mem.theme, ThemePreference::Light);
        assert_eq!(mem.redeemed_codes, vec!["X1".to_string()]);
        std::thread::sleep(Duration::from_millis(400)); // let any debounced save fire
        let disk: UiState = serde_json::from_slice(&fs::read(&ui_path).unwrap()).unwrap();
        assert_eq!(disk, store.get(), "restored file is not overwritten by the stale in-memory copy");
        assert!(disk.sidebar_open, "imported state replaced the pending pre-import change");
        let routines: serde_json::Value = serde_json::from_slice(&fs::read(base.join("routines.json")).unwrap()).unwrap();
        assert_eq!(routines[0]["id"], "r1");
        drop(store);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn backup_import_without_store_writes_atomically() {
        let base = temp_base("nostore");
        let ui_path = base.join("ui_state.json");
        let bundle = r#"{"schema":"halcyon-backup-v1","ui_state":{"onboarded":true},"routines":[]}"#;
        let restored = apply_backup_sections(parse_backup_sections(bundle).unwrap(), &base, &ui_path, None).unwrap();
        assert_eq!(restored, vec!["preferences & layout".to_string(), "0 routines".to_string()]);
        let disk: UiState = serde_json::from_slice(&fs::read(&ui_path).unwrap()).unwrap();
        assert!(disk.onboarded);
        let leftovers: Vec<_> = fs::read_dir(&base)
            .unwrap()
            .filter_map(|e| e.ok())
            .map(|e| e.file_name().to_string_lossy().to_string())
            .filter(|n| n != "ui_state.json" && n != "routines.json")
            .collect();
        assert!(leftovers.is_empty(), "no temp files left behind: {leftovers:?}");
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn nikke_prefers_batch_even_when_legacy_exe_remains() {
        let root = temp_base("nikke_launcher");
        let exe = root.join("nkas.exe");
        let bat = root.join("start_nkas.bat");
        fs::write(&exe, b"").unwrap();
        assert_eq!(nkas_launcher(&root), exe);
        fs::write(&bat, b"").unwrap();
        assert_eq!(nkas_launcher(&root), bat);
        fs::remove_file(&exe).unwrap();
        assert_eq!(nkas_launcher(&root), bat);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn runner_script_upgrade_respects_version_and_custom_opt_out() {
        assert_eq!(STARTER_RUNNER_VERSION, 21);
        let legacy_starter = "<#\n.SYNOPSIS\n    Halcyon modular gacha daily automation runner.\n#>\nWrite-Host 'old'";
        assert!(should_upgrade_runner_script(legacy_starter));
        let legacy_hermes = "<#\n.SYNOPSIS\n    Modular headless gacha daily automation runner for Hermes Agent.\n#>\nWrite-Host 'old-hermes'";
        assert!(should_upgrade_runner_script(legacy_hermes));
        let custom_hermes = format!("# HALCYON-CUSTOM\n{legacy_hermes}");
        assert!(!should_upgrade_runner_script(&custom_hermes));
        for v in 3..STARTER_RUNNER_VERSION {
            let old_starter = format!(
                "<#\n.SYNOPSIS\n    Halcyon modular gacha daily automation runner.\n#>\n# HALCYON-RUNNER-VERSION: {v}\nWrite-Host 'v{v}'"
            );
            assert!(should_upgrade_runner_script(&old_starter), "v{v} must upgrade");
        }
        assert!(!should_upgrade_runner_script(STARTER_RUNNER_SCRIPT));

        let custom_opt_out = format!("# HALCYON-CUSTOM\n{legacy_starter}");
        assert!(!should_upgrade_runner_script(&custom_opt_out));

        let foreign_script = "Write-Host 'custom user script'";
        assert!(!should_upgrade_runner_script(foreign_script));

        // Verify pure ASCII so PowerShell 5.1 parses without BOM issues
        assert!(
            STARTER_RUNNER_SCRIPT.is_ascii(),
            "STARTER_RUNNER_SCRIPT must remain 100% pure ASCII"
        );

        // Verify CN-OCR bots hardcode Simplified Chinese + Auto-HDR off in the runner script
        assert!(!STARTER_RUNNER_SCRIPT.contains("Resolve-HalcyonOneDragonLang"));
        assert!(!STARTER_RUNNER_SCRIPT.contains("Resolve-HalcyonBetterGiLang"));
        assert!(!STARTER_RUNNER_SCRIPT.contains("Resolve-HalcyonMaaEndLang"));
        assert!(STARTER_RUNNER_SCRIPT.contains(
            r#"@("GenshinImpact", "StarRail", "ZenlessZoneZero", "Endfield")"#
        ));

        // Verify v15 unattended launch fixes for Endfield (MaaEnd), Arknights (MAA v6), and Nikke (NKAS)
        assert!(
            STARTER_RUNNER_SCRIPT.contains(
                "BotExe         = Get-BotPath \"Endfield\" \"MaaEnd\\MaaEnd.exe\"\n        BotArgs        = @(\"--autostart\", \"--instance\", \"Halcyon\", \"--quit-after-run\")"
            ),
            "Endfield must launch MaaEnd with --autostart --instance Halcyon --quit-after-run"
        );
        assert!(!STARTER_RUNNER_SCRIPT.contains("-minimized"));
        assert!(
            STARTER_RUNNER_SCRIPT.contains("toolkit\\python.exe")
                && STARTER_RUNNER_SCRIPT.contains("NikkeAutoScript(''nkas'')"),
            "Nikke must invoke headless one-shot Python when toolkit\\python.exe and main.py exist"
        );
    }

    #[test]
    fn upgrade_existing_runner_script_auto_upgrades_existing_users_and_skips_missing() {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_runner_upgrade_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let script_path = dir.join("run_gacha_dailies.ps1");

        // Missing script -> no-op, does not create a file
        assert!(!upgrade_existing_runner_script_at(&script_path).unwrap());
        assert!(!script_path.exists());

        // Existing v6 script -> automatically upgraded in place to v7
        let v6 = "<#\n.SYNOPSIS\n    Halcyon modular gacha daily automation runner.\n#>\n# HALCYON-RUNNER-VERSION: 6\nWrite-Host 'v6'\n";
        fs::write(&script_path, v6).unwrap();
        assert!(upgrade_existing_runner_script_at(&script_path).unwrap());
        let upgraded = fs::read_to_string(&script_path).unwrap();
        assert!(upgraded.contains(&format!("# HALCYON-RUNNER-VERSION: {STARTER_RUNNER_VERSION}")));
        assert!(upgraded.contains("HalcyonPowerAwake"));
        assert!(upgraded.contains("SetThreadExecutionState"));
        assert!(upgraded.contains("Set-HalcyonAutoHdrOffToken"));
        assert!(upgraded.contains("Snapshot-HalcyonAutoHdrValue"));
        assert!(upgraded.contains("Apply-HalcyonAutoHdrOff"));
        assert!(upgraded.contains("Restore-HalcyonAutoHdrValue"));
        assert!(upgraded.contains("Get-HalcyonUnityPrefsHash"));
        assert!(upgraded.contains("Sync-HalcyonHoyoTosZhCn"));
        assert!(upgraded.contains("Enter-HalcyonGameEnv"));
        assert!(upgraded.contains("Exit-HalcyonGameEnv"));
        assert!(upgraded.contains("Snapshot-HalcyonGenshinGeneralDataExtra"));
        assert!(upgraded.contains("Apply-HalcyonGenshinGeneralData"));
        assert!(upgraded.contains("Restore-HalcyonGenshinGeneralDataString"));
        assert!(upgraded.contains("Read-HalcyonZzzGeneralData"));
        assert!(upgraded.contains("Write-HalcyonZzzGeneralData"));
        assert!(upgraded.contains("Patch-HalcyonZzzGeneralDataLang"));
        assert!(upgraded.contains("New-BotLogTracker"));
        assert!(upgraded.contains("Test-BotLogSignal"));
        assert!(upgraded.contains("Wait-BotGraceAfterSignal"));
        assert!(upgraded.contains("Stop-BotProcessGracefully"));

        // Second run is a no-op
        assert!(!upgrade_existing_runner_script_at(&script_path).unwrap());

        // Custom opt-out is never overwritten
        let custom = format!("# HALCYON-CUSTOM\n{v6}");
        fs::write(&script_path, &custom).unwrap();
        assert!(!upgrade_existing_runner_script_at(&script_path).unwrap());
        assert_eq!(fs::read_to_string(&script_path).unwrap(), custom);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn starter_runner_script_is_pure_ascii_for_powershell_5_1() {
        assert!(
            STARTER_RUNNER_SCRIPT.is_ascii(),
            "STARTER_RUNNER_SCRIPT must stay pure ASCII so Windows PowerShell 5.1 never misparses UTF-8 bytes as Windows-1252 smart quotes"
        );
    }

    #[cfg(windows)]
    #[test]
    fn starter_runner_script_parses_cleanly_in_powershell_5_1() {
        let tmp = std::env::temp_dir().join(format!(
            "halcyon_ps51_parse_{}.ps1",
            std::process::id()
        ));
        fs::write(&tmp, STARTER_RUNNER_SCRIPT).unwrap();
        let cmd = format!(
            "$t=$null;$e=$null;[System.Management.Automation.Language.Parser]::ParseFile('{}',[ref]$t,[ref]$e)|Out-Null;if($e.Count -gt 0){{$e|%{{Write-Error \"$($_.Extent.StartLineNumber):$($_.Extent.StartColumnNumber) $($_.Message)\"}};exit 1}}",
            tmp.display().to_string().replace('\'', "''")
        );
        let out = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-Command", &cmd])
            .output()
            .expect("powershell.exe available");
        let _ = fs::remove_file(&tmp);
        assert!(
            out.status.success(),
            "PowerShell 5.1 parse error in STARTER_RUNNER_SCRIPT:\n{}",
            String::from_utf8_lossy(&out.stderr)
        );
    }

    #[cfg(windows)]
    #[test]
    fn starter_runner_script_genshin_general_data_helpers_roundtrip_losslessly() {
        let start = STARTER_RUNNER_SCRIPT
            .find("$HalcyonJsonValPat = ")
            .expect("JSON helper marker");
        let end = STARTER_RUNNER_SCRIPT
            .find("function Enter-HalcyonGameEnv")
            .expect("Enter-HalcyonGameEnv marker");
        let helpers = &STARTER_RUNNER_SCRIPT[start..end];

        let harness = format!(
            "{helpers}\n\
            $origInput = '{{\"scriptVersion\":\"OSRELWin7.2.0\",\"mouseSensitivity\":10.0,\"mouseSenseIndex\":4,\"mouseSenseIndexY\":3,\"mouseFocusSenseIndex\":0,\"switchWalkRunByBtn\":false}}'\n\
            $origGen = '{{\"deviceLanguageType\":1,\"gammaValue\":2.45,\"miniMapConfig\":0,\"inputData\":' + (ConvertTo-HalcyonJsonToken $origInput) + ',\"keepMe\":\"ok\"}}'\n\
            $langSnap = [ordered]@{{ existed = $true; device_language_type = 1 }}\n\
            $extraSnap = Snapshot-HalcyonGenshinGeneralDataExtra $origGen\n\
            $midGen = Apply-HalcyonGenshinGeneralData $origGen 2\n\
            $backupJson = ([ordered]@{{ lang = $langSnap; extra = $extraSnap }}) | ConvertTo-Json -Depth 10 -Compress\n\
            $reloaded = $backupJson | ConvertFrom-Json\n\
            $restoredGen = Restore-HalcyonGenshinGeneralDataString $midGen $reloaded.lang $reloaded.extra\n\
            $origStrGamma = '{{\"deviceLanguageType\":9,\"gammaValue\":\"2.5\",\"keep\":\"yes\"}}'\n\
            $extraStrSnap = Snapshot-HalcyonGenshinGeneralDataExtra $origStrGamma\n\
            $midStrGamma = Apply-HalcyonGenshinGeneralData $origStrGamma 2\n\
            $reloadedStr = ([ordered]@{{ lang = [ordered]@{{ existed = $true; device_language_type = 9 }}; extra = $extraStrSnap }}) | ConvertTo-Json -Depth 10 -Compress | ConvertFrom-Json\n\
            $restoredStrGamma = Restore-HalcyonGenshinGeneralDataString $midStrGamma $reloadedStr.lang $reloadedStr.extra\n\
            [ordered]@{{ mid = $midGen; restored = $restoredGen; extra = $extraSnap; midStr = $midStrGamma; restoredStr = $restoredStrGamma }} | ConvertTo-Json -Depth 10 -Compress\n"
        );

        let tmp = std::env::temp_dir().join(format!(
            "halcyon_ps51_genshin_gd_{}.ps1",
            std::process::id()
        ));
        fs::write(&tmp, &harness).unwrap();
        let out = std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                tmp.to_str().unwrap(),
            ])
            .output()
            .expect("powershell.exe available");
        let _ = fs::remove_file(&tmp);
        assert!(
            out.status.success(),
            "PowerShell helper harness failed:\n{}",
            String::from_utf8_lossy(&out.stderr)
        );

        let res: serde_json::Value =
            serde_json::from_slice(&out.stdout).expect("valid JSON output from PS harness");

        // Verify mid-run state
        let mid: serde_json::Value =
            serde_json::from_str(res["mid"].as_str().unwrap()).expect("mid GENERAL_DATA JSON");
        assert_eq!(mid["deviceLanguageType"], 2);
        assert_eq!(mid["gammaValue"].as_f64(), Some(2.200000047683716));
        assert_eq!(mid["miniMapConfig"], 1);
        assert_eq!(mid["keepMe"], "ok");
        let mid_inp: serde_json::Value =
            serde_json::from_str(mid["inputData"].as_str().unwrap()).expect("mid inputData JSON");
        assert_eq!(mid_inp["mouseSenseIndex"], 2);
        assert_eq!(mid_inp["mouseSenseIndexY"], 2);
        assert_eq!(mid_inp["mouseFocusSenseIndex"], 2);
        assert_eq!(mid_inp["mouseFocusSenseIndexY"], 2);
        assert_eq!(mid_inp["scriptVersion"], "OSRELWin7.2.0");
        assert_eq!(mid_inp["switchWalkRunByBtn"], false);

        // Verify exact lossless restore (including deleting missing mouseFocusSenseIndexY)
        let restored: serde_json::Value =
            serde_json::from_str(res["restored"].as_str().unwrap()).expect("restored GENERAL_DATA");
        assert_eq!(restored["deviceLanguageType"], 1);
        assert_eq!(restored["gammaValue"].as_f64(), Some(2.45));
        assert_eq!(restored["miniMapConfig"], 0);
        assert_eq!(restored["keepMe"], "ok");
        let restored_inp: serde_json::Value =
            serde_json::from_str(restored["inputData"].as_str().unwrap())
                .expect("restored inputData");
        assert_eq!(restored_inp["mouseSenseIndex"], 4);
        assert_eq!(restored_inp["mouseSenseIndexY"], 3);
        assert_eq!(restored_inp["mouseFocusSenseIndex"], 0);
        assert!(restored_inp.get("mouseFocusSenseIndexY").is_none());
        assert_eq!(restored_inp["scriptVersion"], "OSRELWin7.2.0");

        // Verify schema keys match Rust's GenshinGeneralDataExtraBackup
        let extra = &res["extra"];
        assert_eq!(extra["gamma_value"]["existed"], true);
        assert_eq!(extra["gamma_value"]["value"].as_f64(), Some(2.45));
        assert_eq!(extra["mini_map_config"]["existed"], true);
        assert_eq!(extra["mini_map_config"]["value"], 0);
        assert_eq!(extra["input_data_existed"], true);
        assert_eq!(extra["mouse_sense_index"]["value"], 4);
        assert_eq!(extra["mouse_focus_sense_index_y"]["existed"], false);

        // Verify string gammaValue + absent miniMapConfig/inputData roundtrip losslessly
        let mid_str: serde_json::Value =
            serde_json::from_str(res["midStr"].as_str().unwrap()).expect("midStr JSON");
        assert_eq!(mid_str["gammaValue"].as_f64(), Some(2.200000047683716));
        assert_eq!(mid_str["miniMapConfig"], 1);
        assert!(mid_str.get("inputData").is_none());

        let restored_str: serde_json::Value =
            serde_json::from_str(res["restoredStr"].as_str().unwrap()).expect("restoredStr JSON");
        assert_eq!(restored_str["deviceLanguageType"], 9);
        assert_eq!(restored_str["gammaValue"], "2.5");
        assert!(restored_str["gammaValue"].is_string());
        assert!(restored_str.get("miniMapConfig").is_none());
        assert!(restored_str.get("inputData").is_none());
        assert_eq!(restored_str["keep"], "yes");
    }

    #[cfg(windows)]
    #[test]
    fn starter_runner_script_bot_log_monitor_isolates_daily_logs_and_detects_signals() {
        let start = STARTER_RUNNER_SCRIPT
            .find("function New-U16([int[]]$Codes)")
            .expect("New-U16 marker");
        let end = STARTER_RUNNER_SCRIPT
            .find("# Mandatory, crash-safe pre-run display")
            .expect("env backup marker");
        let helpers = &STARTER_RUNNER_SCRIPT[start..end];
        // Exercise the actual launch selection with temp files, stopping before Start-Process.
        let launch_start = STARTER_RUNNER_SCRIPT.find("$launchExe = $exeToRun").unwrap();
        let launch_end = STARTER_RUNNER_SCRIPT.find("$proc = Start-Process @startParams").unwrap();
        let launch = &STARTER_RUNNER_SCRIPT[launch_start..launch_end];

        let root = std::env::temp_dir().join(format!(
            "halcyon_ps51_logmon_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();

        let root_ps = root.display().to_string().replace('\'', "''");
        let harness = format!(
            "$BotsRoot = '{root_ps}'\n\
            $ProtectedProcs = @('Halcyon', 'pwsh', 'powershell')\n\
            {helpers}\n\
            function Get-TestLaunch($key, $exeToRun, $logTracker) {{\n\
                $cfg = @{{ BotArgs = @() }}\n\
                $ShouldHideBotWindows = $true\n\
                {launch}\n\
                return $startParams\n\
            }}\n\
            $utf8 = [System.Text.UTF8Encoding]::new($false)\n\
            $out = [ordered]@{{}}\n\
            \n\
            # 1. BetterGI: pre-existing same-day log with stale completion & abort markers MUST be ignored,\n\
            #    and newly appended bytes MUST be read even while another handle holds FileShare.ReadWrite open.\n\
            $bgiDir = Join-Path $BotsRoot 'BetterGI'\n\
            $bgiLogDir = Join-Path $bgiDir 'log'\n\
            New-Item -ItemType Directory -Path $bgiLogDir -Force | Out-Null\n\
            $bgiExe = Join-Path $bgiDir 'BetterGI.exe'\n\
            $bgiLog = Join-Path $bgiLogDir 'better-genshin-impact20261209.log'\n\
            $bgiDone = New-U16 @(0x4E00,0x6761,0x9F99,0x548C,0x914D,0x7F6E,0x7EC4,0x4EFB,0x52A1,0x7ED3,0x675F)\n\
            $bgiCancel = New-U16 @(0x4EFB,0x52A1,0x4E2D,0x65AD,0x003A,0x4EFB,0x52A1,0x88AB,0x53D6,0x6D88)\n\
            $bgiNonFatal = New-U16 @(0x53D1,0x751F,0x975E,0x81F4,0x547D,0x5F02,0x5E38,0xFF0C,0x5DF2,0x8BB0,0x5F55,0x65E5,0x5FD7,0xFF0C,0x8BF7,0x67E5,0x770B,0x65E5,0x5FD7,0x8BE6,0x60C5,0x3002)\n\
            $bgiNoCfg = New-U16 @(0x6CA1,0x6709,0x914D,0x7F6E,0x002C,0x9000,0x51FA,0x6267,0x884C,0x0021)\n\
            [System.IO.File]::WriteAllText($bgiLog, \"[08:00:00] $bgiDone`r`n[08:01:00] $bgiCancel`r`n\", $utf8)\n\
            $tBgi = New-BotLogTracker -GameKey 'GenshinImpact' -BotExePath $bgiExe -StartedAt (Get-Date)\n\
            Update-BotLogTracker $tBgi\n\
            $out.bgiStaleIgnored = ($null -eq (Test-BotLogSignal $tBgi))\n\
            $writer = New-Object System.IO.FileStream($bgiLog, [System.IO.FileMode]::Append, [System.IO.FileAccess]::Write, [System.IO.FileShare]::ReadWrite)\n\
            try {{\n\
                $bytes = $utf8.GetBytes(\"[14:05:00] $bgiDone`r`n\")\n\
                $writer.Write($bytes, 0, $bytes.Length)\n\
                $writer.Flush()\n\
                Update-BotLogTracker $tBgi\n\
                $sig = Test-BotLogSignal $tBgi\n\
                $out.bgiLockedReadOk = ($null -ne $sig -and $sig.Kind -eq 'success' -and $sig.ExitCode -eq 0)\n\
            }} finally {{ $writer.Dispose() }}\n\
            \n\
            # 2. BetterGI abort (cancelled / non-fatal unhandled exception) & config_incomplete (0 tasks)\n\
            $tBgiAbort = New-BotLogTracker -GameKey 'GenshinImpact' -BotExePath $bgiExe -StartedAt (Get-Date)\n\
            [System.IO.File]::AppendAllText($bgiLog, \"[14:10:00] $bgiCancel`r`n\", $utf8)\n\
            Update-BotLogTracker $tBgiAbort\n\
            $sigAbort = Test-BotLogSignal $tBgiAbort\n\
            $out.bgiCancelStatus = if ($sigAbort) {{ $sigAbort.Status }} else {{ $null }}\n\
            $out.bgiCancelCode = if ($sigAbort) {{ $sigAbort.ExitCode }} else {{ -1 }}\n\
            \n\
            $tBgiExc = New-BotLogTracker -GameKey 'GenshinImpact' -BotExePath $bgiExe -StartedAt (Get-Date)\n\
            [System.IO.File]::AppendAllText($bgiLog, \"[14:12:00] $bgiNonFatal`r`n\", $utf8)\n\
            Update-BotLogTracker $tBgiExc\n\
            $sigExc = Test-BotLogSignal $tBgiExc\n\
            $out.bgiNonFatalStatus = if ($sigExc) {{ $sigExc.Status }} else {{ $null }}\n\
            \n\
            $tBgiZero = New-BotLogTracker -GameKey 'GenshinImpact' -BotExePath $bgiExe -StartedAt (Get-Date)\n\
            [System.IO.File]::AppendAllText($bgiLog, \"[14:15:00] $bgiNoCfg`r`n\", $utf8)\n\
            Update-BotLogTracker $tBgiZero\n\
            $sigZero = Test-BotLogSignal $tBgiZero\n\
            $out.bgiZeroStatus = if ($sigZero) {{ $sigZero.Status }} else {{ $null }}\n\
            $out.bgiZeroCode = if ($sigZero) {{ $sigZero.ExitCode }} else {{ -1 }}\n\
            \n\
            # 3. ZZZ OneDragon: cmd wrapper resolution + success vs failure\n\
            $zzzDir = Join-Path $BotsRoot 'OneDragon-Env\\ZenlessZoneZero-OneDragon-Test'\n\
            $zzzLogDir = Join-Path $zzzDir '.log'\n\
            New-Item -ItemType Directory -Path $zzzLogDir -Force | Out-Null\n\
            $zzzCmd = Join-Path $BotsRoot 'run_zzz_onedragon.cmd'\n\
            [System.IO.File]::WriteAllText($zzzCmd, \"@echo off`r`nset \"\"OD=$zzzDir\"\"`r`n\", $utf8)\n\
            $zzzLog = Join-Path $zzzLogDir 'log.txt'\n\
            $zzzOk = (New-U16 @(0x6307,0x4EE4)) + '[ ' + (New-U16 @(0x4E00,0x6761,0x9F99)) + ' ] ' + (New-U16 @(0x6267,0x884C,0x6210,0x529F))\n\
            $zzzErr = (New-U16 @(0x6307,0x4EE4)) + '[ ' + (New-U16 @(0x4E00,0x6761,0x9F99)) + ' ] ' + (New-U16 @(0x6267,0x884C,0x5931,0x8D25))\n\
            [System.IO.File]::WriteAllText($zzzLog, \"[05:00:00] $zzzOk`r`n\", $utf8)\n\
            $tZzz = New-BotLogTracker -GameKey 'ZenlessZoneZero' -BotExePath $zzzCmd -StartedAt (Get-Date)\n\
            Update-BotLogTracker $tZzz\n\
            $out.zzzStaleIgnored = ($null -eq (Test-BotLogSignal $tZzz))\n\
            [System.IO.File]::AppendAllText($zzzLog, \"[05:33:06] $zzzErr`r`n\", $utf8)\n\
            Update-BotLogTracker $tZzz\n\
            $sigZzzFail = Test-BotLogSignal $tZzz\n\
            $out.zzzFailStatus = if ($sigZzzFail) {{ $sigZzzFail.Status }} else {{ $null }}\n\
            $tZzz2 = New-BotLogTracker -GameKey 'ZenlessZoneZero' -BotExePath $zzzCmd -StartedAt (Get-Date)\n\
            [System.IO.File]::AppendAllText($zzzLog, \"[06:00:00] $zzzOk`r`n\", $utf8)\n\
            Update-BotLogTracker $tZzz2\n\
            $sigZzzOk = Test-BotLogSignal $tZzz2\n\
            $out.zzzOkKind = if ($sigZzzOk) {{ $sigZzzOk.Kind }} else {{ $null }}\n\
            \n\
            # 4. MAA (Arknights): log truncation/rotation + AllTasksCompleted vs SkipOnError override\n\
            $maaDir = Join-Path $BotsRoot 'MAA'\n\
            $maaDbg = Join-Path $maaDir 'debug'\n\
            New-Item -ItemType Directory -Path $maaDbg -Force | Out-Null\n\
            $maaExe = Join-Path $maaDir 'MAA.exe'\n\
            $maaGui = Join-Path $maaDbg 'gui.log'\n\
            $maaAsst = Join-Path $maaDbg 'asst.log'\n\
            [System.IO.File]::WriteAllText($maaGui, ('x' * 500) + \"`r`nPost actions: ExitMAA`r`n\", $utf8)\n\
            [System.IO.File]::WriteAllText($maaAsst, \"Assistant::append_callback | AllTasksCompleted`r`n\", $utf8)\n\
            $tMaa = New-BotLogTracker -GameKey 'Arknights' -BotExePath $maaExe -StartedAt (Get-Date)\n\
            Update-BotLogTracker $tMaa\n\
            $out.maaStaleIgnored = ($null -eq (Test-BotLogSignal $tMaa))\n\
            # Simulate MAA rotating gui.log on startup (new shorter file!)\n\
            [System.IO.File]::WriteAllText($maaGui, \"MaaAssistantArknights GUI started`r`nPost actions: None`r`n\", $utf8)\n\
            Update-BotLogTracker $tMaa\n\
            $sigMaaOk = Test-BotLogSignal $tMaa\n\
            $out.maaRotatedOk = ($null -ne $sigMaaOk -and $sigMaaOk.Kind -eq 'success')\n\
            [System.IO.File]::AppendAllText($maaGui, \"Post actions skipped, due to error tasks`r`n\", $utf8)\n\
            Update-BotLogTracker $tMaa\n\
            $sigMaaErr = Test-BotLogSignal $tMaa\n\
            $out.maaSkipOnErrStatus = if ($sigMaaErr) {{ $sigMaaErr.Status }} else {{ $null }}\n\
            $tChain = New-BotLogTracker 'Arknights' $maaExe (Get-Date)\n\
            $maaLaunch = Get-TestLaunch 'Arknights' $maaExe $tChain\n\
            $out.maaLaunchOk = ($maaLaunch.FilePath -eq $maaExe -and !$maaLaunch.WindowStyle -and !$maaLaunch.ArgumentList)\n\
            [System.IO.File]::AppendAllText($maaAsst, \"Assistant::append_callback | TaskChainError | Fight`r`n\", $utf8)\n\
            Update-BotLogTracker $tChain\n\
            $out.maaStillRunning = ($null -eq (Test-BotLogSignal $tChain))\n\
            $out.maaFailedOnExit = (Test-BotLogSignal $tChain -ProcessExited $true).Status\n\
            [System.IO.File]::AppendAllText($maaAsst, \"Assistant::append_callback | AllTasksCompleted`r`n\", $utf8)\n\
            Update-BotLogTracker $tChain\n\
            $out.maaChain = Test-BotLogSignal $tChain\n\
            $tFatal = New-BotLogTracker 'Arknights' $maaExe (Get-Date)\n\
            Inspect-BotLogChunk $tFatal \"Fatal task failure: Fight`r`nPost actions: ExitSelf`r`n\"\n\
            $out.maaFatalStatus = (Test-BotLogSignal $tFatal).Status\n\
            $tRetry = New-BotLogTracker 'Arknights' $maaExe (Get-Date)\n\
            Inspect-BotLogChunk $tRetry \"Assistant::append_callback | SubTaskError`r`nAssistant::append_callback | AllTasksCompleted`r`n\"\n\
            $out.maaRetryStatus = (Test-BotLogSignal $tRetry).Status\n\
            \n\
            # 5. MXU (MaaEnd / MaaFgo): newly created daily log file after launch\n\
            $mxuDir = Join-Path $BotsRoot 'MaaEnd'\n\
            $mxuExe = Join-Path $mxuDir 'MaaEnd.exe'\n\
            $tMxu = New-BotLogTracker -GameKey 'Endfield' -BotExePath $mxuExe -StartedAt (Get-Date)\n\
            $mxuDbg = Join-Path $mxuDir 'debug'\n\
            New-Item -ItemType Directory -Path $mxuDbg -Force | Out-Null\n\
            $mxuLog = Join-Path $mxuDbg '2026-12-09-1.log'\n\
            $mxuDone = (New-U16 @(0x6536,0x5230)) + ' state-changed' + (New-U16 @(0xFF0C,0x5DF2,0x5237,0x65B0,0x8FD0,0x884C,0x65F6,0x72B6,0x6001)) + ', kind: tasks-completed'\n\
            [System.IO.File]::WriteAllText($mxuLog, \"[12:00:00] $mxuDone`r`n\", $utf8)\n\
            Update-BotLogTracker $tMxu\n\
            $sigMxuOk = Test-BotLogSignal $tMxu\n\
            $out.mxuNewFileOk = ($null -ne $sigMxuOk -and $sigMxuOk.Kind -eq 'success')\n\
            $tMxuStop = New-BotLogTracker -GameKey 'FateGrandOrder' -BotExePath (Join-Path $mxuDir 'MaaFgo.exe') -StartedAt (Get-Date)\n\
            $mxuStop = (New-U16 @(0x6536,0x5230)) + ' state-changed' + (New-U16 @(0xFF0C,0x5DF2,0x5237,0x65B0,0x8FD0,0x884C,0x65F6,0x72B6,0x6001)) + ', kind: task-stopped'\n\
            [System.IO.File]::AppendAllText($mxuLog, \"[12:01:00] $mxuStop`r`n\", $utf8)\n\
            Update-BotLogTracker $tMxuStop\n\
            $sigMxuStop = Test-BotLogSignal $tMxuStop\n\
            $out.mxuStopStatus = if ($sigMxuStop) {{ $sigMxuStop.Status }} else {{ $null }}\n\
            \n\
            # 6. NKAS (Nikke): skips installer.txt, detects Wait until vs Request human takeover\n\
            $nkasDir = Join-Path $BotsRoot 'NKAS'\n\
            $nkasLogDir = Join-Path $nkasDir 'log'\n\
            New-Item -ItemType Directory -Path $nkasLogDir -Force | Out-Null\n\
            $nkasExe = Join-Path $nkasDir 'nkas.exe'\n\
            $tNkas = New-BotLogTracker -GameKey 'Nikke' -BotExePath $nkasExe -StartedAt (Get-Date)\n\
            $out.nkasFallback = (Get-TestLaunch 'Nikke' $nkasExe $tNkas).FilePath -eq $nkasExe\n\
            [System.IO.File]::WriteAllText((Join-Path $nkasLogDir '2026-12-09_installer.txt'), \"Request human takeover`r`n\", $utf8)\n\
            Update-BotLogTracker $tNkas\n\
            $out.nkasInstallerIgnored = ($null -eq (Test-BotLogSignal $tNkas))\n\
            $nkasLog = Join-Path $nkasLogDir '2026-12-09_nkas.txt'\n\
            [System.IO.File]::WriteAllText($nkasLog, \"2026-12-09 12:00:00 | INFO | Wait until 2026-12-10 04:00:00 for task ``Daily```r`n\", $utf8)\n\
            Update-BotLogTracker $tNkas\n\
            $sigNkasOk = Test-BotLogSignal $tNkas\n\
            $out.nkasWaitOk = ($null -ne $sigNkasOk -and $sigNkasOk.Kind -eq 'success')\n\
            $tNkasErr = New-BotLogTracker -GameKey 'Nikke' -BotExePath $nkasExe -StartedAt (Get-Date)\n\
            [System.IO.File]::AppendAllText($nkasLog, \"2026-12-09 12:05:00 | CRITICAL | Request human takeover`r`n\", $utf8)\n\
            Update-BotLogTracker $tNkasErr\n\
            $sigNkasErr = Test-BotLogSignal $tNkasErr\n\
            $out.nkasTakeoverStatus = if ($sigNkasErr) {{ $sigNkasErr.Status }} else {{ $null }}\n\
            New-Item -ItemType Directory -Path (Join-Path $nkasDir 'toolkit') | Out-Null\n\
            $python = Join-Path $nkasDir 'toolkit\\python.exe'\n\
            [IO.File]::WriteAllText($python, '')\n\
            [IO.File]::WriteAllText((Join-Path $nkasDir 'main.py'), '')\n\
            $tOnce = New-BotLogTracker 'Nikke' $nkasExe (Get-Date)\n\
            $once = Get-TestLaunch 'Nikke' $nkasExe $tOnce\n\
            $out.nkasPython = ($once.FilePath -eq $python -and $once.ArgumentList[0] -eq '-c')\n\
            [IO.File]::AppendAllText($nkasLog, \"Wait until 2026-12-10 04:00:00 for task Daily`r`n\", $utf8)\n\
            Update-BotLogTracker $tOnce\n\
            $out.nkasCleanupPending = ($null -eq (Test-BotLogSignal $tOnce) -and !$tOnce.DoneSeen)\n\
            [IO.File]::AppendAllText($nkasLog, \"RequestHumanTakeover`r`n\", $utf8)\n\
            Update-BotLogTracker $tOnce\n\
            $out.nkasOneShotAbort = (Test-BotLogSignal $tOnce).Status\n\
            \n\
            # 7. StarRail returns null tracker (CLI self-exits with MARCH7TH_NON_INTERACTIVE=1)\n\
            $out.hsrNullTracker = ($null -eq (New-BotLogTracker -GameKey 'StarRail' -BotExePath (Join-Path $BotsRoot 'run_hsr_dailies.cmd') -StartedAt (Get-Date)))\n\
            \n\
            # 8. Precedence + sticky 32KB rolling-tail survival + transient retry vs genuine BetterGI failures\n\
            $bgiCraftRetry = New-U16 @(0x524D,0x5F80,0x5408,0x6210,0x53F0,0x9886,0x53D6,0x5956,0x52B1,0x6267,0x884C,0x5F02,0x5E38)\n\
            $bgiCraftFail = New-U16 @(0x5408,0x6210,0x6811,0x8102,0x6267,0x884C,0x5F02,0x5E38,0xFF1A)\n\
            $bgiTp60 = New-U16 @(0x5355,0x6B21,0x4F20,0x9001,0x8D85,0x8FC7,0x0020,0x0036,0x0030,0x0020,0x79D2)\n\
            $bgiSgFail = New-U16 @(0x6267,0x884C,0x914D,0x7F6E,0x7EC4,0x4EFB,0x52A1,0x65F6,0x5931,0x8D25)\n\
            $bgiDailyFail = New-U16 @(0x68C0,0x67E5,0x6BCF,0x65E5,0x5956,0x52B1,0x7ED3,0x679C,0xFF1A,0x0022,0x672A,0x9886,0x53D6,0x0022)\n\
            $bgiDailyOk = New-U16 @(0x68C0,0x67E5,0x6BCF,0x65E5,0x5956,0x52B1,0x7ED3,0x679C,0xFF1A,0x0022,0x4ECA,0x65E5,0x5956,0x52B1,0x5DF2,0x9886,0x53D6,0x0022)\n\
            \n\
            # 8a. BetterGI abort followed by done marker MUST remain bot_aborted (never masked as success)\n\
            $tBgiPrec = New-BotLogTracker -GameKey 'GenshinImpact' -BotExePath $bgiExe -StartedAt (Get-Date)\n\
            [System.IO.File]::AppendAllText($bgiLog, \"[15:00:00] $bgiCancel`r`n\" + ('a' * 40000) + \"`r`n[15:05:00] $bgiDone`r`n\", $utf8)\n\
            Update-BotLogTracker $tBgiPrec\n\
            $sigBgiPrec = Test-BotLogSignal $tBgiPrec\n\
            $out.bgiAbortOverDoneStatus = if ($sigBgiPrec) {{ $sigBgiPrec.Status }} else {{ $null }}\n\
            \n\
            # 8b. ZZZ OneDragon abort followed by success marker + >32KB padding MUST remain bot_aborted\n\
            $tZzzPrec = New-BotLogTracker -GameKey 'ZenlessZoneZero' -BotExePath $zzzCmd -StartedAt (Get-Date)\n\
            [System.IO.File]::AppendAllText($zzzLog, \"[16:00:00] $zzzErr`r`n\" + ('b' * 40000) + \"`r`n[16:05:00] $zzzOk`r`n\", $utf8)\n\
            Update-BotLogTracker $tZzzPrec\n\
            $sigZzzPrec = Test-BotLogSignal $tZzzPrec\n\
            $out.zzzAbortOverDoneStatus = if ($sigZzzPrec) {{ $sigZzzPrec.Status }} else {{ $null }}\n\
            \n\
            # 8c. BetterGI transient crafting retry that succeeds MUST stay success\n\
            $tBgiRetry = New-BotLogTracker -GameKey 'GenshinImpact' -BotExePath $bgiExe -StartedAt (Get-Date)\n\
            [System.IO.File]::AppendAllText($bgiLog, \"[17:00:00] $bgiCraftRetry`r`n[17:01:00] $bgiDailyOk`r`n[17:02:00] $bgiDone`r`n\", $utf8)\n\
            Update-BotLogTracker $tBgiRetry\n\
            $sigBgiRetry = Test-BotLogSignal $tBgiRetry\n\
            $out.bgiRetryOkKind = if ($sigBgiRetry) {{ $sigBgiRetry.Kind }} else {{ $null }}\n\
            \n\
            # 8d. Friend's broken BetterGI run with >32KB padding between early failure and final done MUST return error\n\
            $tBgiBroken = New-BotLogTracker -GameKey 'GenshinImpact' -BotExePath $bgiExe -StartedAt (Get-Date)\n\
            [System.IO.File]::AppendAllText($bgiLog, \"[21:02:49] $bgiCraftFail$bgiTp60`r`n\" + ('c' * 40000) + \"`r`n[21:04:49] $bgiSgFail`r`nSystem.IO.FileNotFoundException: Could not find file 'ScriptGroup\\x.json'`r`n[21:04:53] $bgiDailyFail`r`n[21:04:55] $bgiDone`r`n\", $utf8)\n\
            Update-BotLogTracker $tBgiBroken\n\
            $sigBgiBroken = Test-BotLogSignal $tBgiBroken\n\
            $out.bgiBrokenStatus = if ($sigBgiBroken) {{ $sigBgiBroken.Status }} else {{ $null }}\n\
            $out.bgiBrokenCode = if ($sigBgiBroken) {{ $sigBgiBroken.ExitCode }} else {{ -1 }}\n\
            $out.bgiBrokenReason = if ($sigBgiBroken) {{ $sigBgiBroken.Reason }} else {{ '' }}\n\
            \n\
            $out | ConvertTo-Json -Depth 5 -Compress\n"
        );

        let tmp = root.join("harness.ps1");
        fs::write(&tmp, &harness).unwrap();
        let out = std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                tmp.to_str().unwrap(),
            ])
            .output()
            .expect("powershell.exe available");
        let _ = fs::remove_dir_all(&root);
        assert!(
            out.status.success(),
            "PowerShell bot log monitor harness failed:\n{}",
            String::from_utf8_lossy(&out.stderr)
        );

        let res: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap_or_else(|e| {
            panic!(
                "Invalid JSON from PS harness ({e}):\nstdout={}\nstderr={}",
                String::from_utf8_lossy(&out.stdout),
                String::from_utf8_lossy(&out.stderr)
            )
        });
        assert_eq!(res["bgiStaleIgnored"], true);
        assert_eq!(res["bgiLockedReadOk"], true);
        assert_eq!(res["bgiCancelStatus"], "bot_aborted");
        assert_eq!(res["bgiCancelCode"], 6);
        assert_eq!(res["bgiNonFatalStatus"], "bot_aborted");
        assert_eq!(res["bgiZeroStatus"], "config_incomplete");
        assert_eq!(res["bgiZeroCode"], 5);
        assert_eq!(res["zzzStaleIgnored"], true);
        assert_eq!(res["zzzFailStatus"], "bot_aborted");
        assert_eq!(res["zzzOkKind"], "success");
        assert_eq!(res["maaStaleIgnored"], true);
        assert_eq!(res["maaRotatedOk"], true);
        assert_eq!(res["maaSkipOnErrStatus"], "bot_aborted");
        assert_eq!(res["maaLaunchOk"], true);
        assert_eq!(res["maaStillRunning"], true);
        assert_eq!(res["maaFailedOnExit"], "error");
        assert_eq!(res["maaChain"]["Status"], "error");
        assert_eq!(res["maaChain"]["ExitCode"], 7);
        assert!(res["maaChain"]["Reason"].as_str().unwrap().contains("TaskChainError"));
        assert_eq!(res["maaFatalStatus"], "error");
        assert_eq!(res["maaRetryStatus"], "success");
        assert_eq!(res["mxuNewFileOk"], true);
        assert_eq!(res["mxuStopStatus"], "bot_aborted");
        assert_eq!(res["nkasInstallerIgnored"], true);
        assert_eq!(res["nkasFallback"], true);
        assert_eq!(res["nkasWaitOk"], true);
        assert_eq!(res["nkasTakeoverStatus"], "bot_aborted");
        assert_eq!(res["nkasPython"], true);
        assert_eq!(res["nkasCleanupPending"], true);
        assert_eq!(res["nkasOneShotAbort"], "bot_aborted");
        assert_eq!(res["hsrNullTracker"], true);
        assert_eq!(res["bgiAbortOverDoneStatus"], "bot_aborted");
        assert_eq!(res["zzzAbortOverDoneStatus"], "bot_aborted");
        assert_eq!(res["bgiRetryOkKind"], "success");
        assert_eq!(res["bgiBrokenStatus"], "error");
        assert_eq!(res["bgiBrokenCode"], 7);
        let broken_reason = res["bgiBrokenReason"].as_str().unwrap_or("");
        assert!(broken_reason.contains("Craft Condensed Resin failed"), "reason={broken_reason}");
        assert!(broken_reason.contains("missing ScriptGroup file"), "reason={broken_reason}");
        assert!(broken_reason.contains("Daily commission rewards were not claimed"), "reason={broken_reason}");
    }

    #[cfg(windows)]
    fn run_arknights_ps51_cases(tag: &str, cases: &str) -> serde_json::Value {
        let paths_start = STARTER_RUNNER_SCRIPT.find("# Load custom paths").unwrap();
        let paths_end = STARTER_RUNNER_SCRIPT
            .find("$GlobalCleanupProcs = @(")
            .unwrap();
        let paths_block = &STARTER_RUNNER_SCRIPT[paths_start..paths_end];

        let log_start = STARTER_RUNNER_SCRIPT.find("function New-U16").unwrap();
        let log_end = STARTER_RUNNER_SCRIPT
            .find("function Wait-BotGraceAfterSignal")
            .unwrap();
        let log_block = &STARTER_RUNNER_SCRIPT[log_start..log_end];

        let env_start = STARTER_RUNNER_SCRIPT
            .find("function Read-HalcyonRegBinUtf8")
            .unwrap();
        let env_end = STARTER_RUNNER_SCRIPT.find("$results = @()").unwrap();
        let env_block = &STARTER_RUNNER_SCRIPT[env_start..env_end];

        let root =
            std::env::temp_dir().join(format!("halcyon_ps51_ak_{tag}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let maa_dir = root.join("custom MAA");
        fs::create_dir_all(maa_dir.join("debug")).unwrap();
        fs::create_dir_all(maa_dir.join("config")).unwrap();
        fs::create_dir_all(root.join("Halcyon")).unwrap();
        let paths = serde_json::json!({"games": {"Arknights": {
            "bot_exe": maa_dir.join("MAA.exe"), "game_exe": "MuMuNxMain.exe"
        }}});
        fs::write(
            root.join("Halcyon/paths.json"),
            serde_json::to_vec(&paths).unwrap(),
        )
        .unwrap();
        let harness = format!(
            r#"
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$env:APPDATA = $PSScriptRoot
$BotsRoot = Join-Path $PSScriptRoot 'bots'
function Ensure-Directory([string]$Path) {{ [void](New-Item -ItemType Directory -Path $Path -Force) }}
$HalcyonEnvBackupPath = Join-Path $PSScriptRoot 'active_game_env_backup.json'
$HalcyonDirectXPrefsSubkey = "Software\HalcyonTest\AkHdr_$PID"
$akSubkey = "Software\HalcyonTest\AkUiScaler_$PID"
$HalcyonRegSubkeys = @{{ Arknights = $akSubkey }}
{paths_block}
{log_block}
{env_block}
$out = [ordered]@{{}}
$maaExe = $Games.Arknights.BotExe
$maaDir = Split-Path -Parent $maaExe
{cases}
$out | ConvertTo-Json -Depth 8 -Compress
"#
        );
        let tmp = root.join("harness_ak.ps1");
        fs::write(&tmp, &harness).unwrap();
        let out = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"])
            .arg(&tmp)
            .output()
            .expect("powershell.exe available");
        let _ = fs::remove_dir_all(&root);
        assert!(
            out.status.success(),
            "PowerShell Arknights harness failed:\n{}",
            String::from_utf8_lossy(&out.stderr)
        );
        serde_json::from_slice(&out.stdout).unwrap_or_else(|e| {
            panic!(
                "Invalid JSON from PS harness ({e}):\nstdout={}\nstderr={}",
                String::from_utf8_lossy(&out.stdout),
                String::from_utf8_lossy(&out.stderr)
            )
        })
    }

    #[cfg(windows)]
    #[test]
    fn starter_runner_script_arknights_cleanup_uses_effective_maa_mode_in_ps51() {
        let emulator_exes = crate::bot_config::MAA_EMULATOR_EXES.join("','");
        let cases = r#"
$gui = Join-Path $maaDir 'config\gui.new.json'
$cfg = Join-Path $env:APPDATA 'Halcyon\maa_config.json'
$out.emuCleanup = $Games.Arknights.CleanupProcs
$paths = $HalcyonPaths.games.Arknights
$paths.game_exe = ''
$out.emptyCleanup = @(Get-ArknightsCleanupProcs $maaExe)
$paths.game_exe = 'D:\YostarGames\Arknights_EN\Arknights.exe'
$out.pcCleanup = @(Get-ArknightsCleanupProcs $maaExe)
$paths.game_exe = '  D:/Games/CustomClient.EXE  '
$out.renamedCleanup = @(Get-ArknightsCleanupProcs $maaExe)
$paths.game_exe = 'D:\Games\Arknights'
$out.nonExeCleanup = @(Get-ArknightsCleanupProcs $maaExe)
$out.misclassified = @(foreach ($exe in @('__EMULATORS__')) {
    $paths.game_exe = "D:\Emulator\$exe"
    if (Test-MaaPcMode $maaExe) { $exe }
})

# Both native indicators independently override conflicting emulator paths.
Set-Content -LiteralPath $cfg -Value '{"game_path":"HD-Player.exe"}'
Set-Content -LiteralPath $gui -Value '{"Current":"My Profile","Configurations":{"Default":{"Gui":{"ConnectSettings":{"Config":"General"}}},"My Profile":{"Gui":{"ConnectSettings":{"Config":"PC"},"StartUpSettings":{"StartPcClient":false}}}}}'
$out.activePc = @(Get-ArknightsCleanupProcs $maaExe)
Set-Content -LiteralPath $gui -Value '{"Configurations":{"Default":{"Gui":{"ConnectSettings":{"Config":"General"},"StartUpSettings":{"StartPcClient":true}}}}}'
$out.startPc = @(Get-ArknightsCleanupProcs $maaExe)

# With no usable native profile, prefer maa_config.json over paths.json in both directions.
Set-Content -LiteralPath $gui -Value '{broken'
$paths.game_exe = 'Arknights.exe'
$out.cfgEmulator = @(Get-ArknightsCleanupProcs $maaExe)
$paths.game_exe = 'MuMuNxMain.exe'
Set-Content -LiteralPath $cfg -Value '{"game_path":"D:/Games/Renamed.exe"}'
$out.cfgPc = @(Get-ArknightsCleanupProcs $maaExe)
Set-Content -LiteralPath $gui -Value '{"Configurations":{"Default":{"Gui":{"StartUpSettings":{"StartPcClient":false}}}}}'
$out.manualPc = @(Get-ArknightsCleanupProcs $maaExe)
$paths.game_exe = 'Arknights.exe'
Set-Content -LiteralPath $gui -Value '{"Current":"Emu","Configurations":{"Emu":{"Gui":{"ConnectSettings":{"Config":"General"},"StartUpSettings":{"StartPcClient":false}}}}}'
$out.activeEmulator = @(Get-ArknightsCleanupProcs $maaExe)
"#;
        let res =
            run_arknights_ps51_cases("cleanup", &cases.replace("__EMULATORS__", &emulator_exes));
        let pc = serde_json::json!(["Arknights", "MAA"]);
        let emu = serde_json::json!([
            "Arknights",
            "MAA",
            "HD-Player",
            "MuMuPlayer",
            "MuMuNxMain",
            "MuMuNxDevice",
            "dnplayer"
        ]);
        for field in [
            "pcCleanup",
            "renamedCleanup",
            "activePc",
            "startPc",
            "cfgPc",
            "manualPc",
        ] {
            assert_eq!(res[field], pc, "{field}");
        }
        for field in [
            "emuCleanup",
            "emptyCleanup",
            "nonExeCleanup",
            "cfgEmulator",
            "activeEmulator",
        ] {
            assert_eq!(res[field], emu, "{field}");
        }
        assert_eq!(res["misclassified"], serde_json::json!([]));
    }

    #[cfg(windows)]
    #[test]
    fn starter_runner_script_arknights_buffers_callbacks_and_decodes_chains_in_ps51() {
        let res = run_arknights_ps51_cases(
            "callbacks",
            r#"
$callback = '[2026-12-16 15:15:38.750][INF] Assistant::append_callback | '
$done = $callback + 'AllTasksCompleted {"finished_tasks":[1,2]}' + "`r`n"
$closed = $callback + 'TaskChainStopped {"taskchain":"CloseDown","taskid":9}' + "`r`n"
$fight = $callback + 'TaskChainError {"taskchain":"Fight","taskid":2}' + "`r`n"
$base = $callback + 'TaskChainError {"taskchain":"Infrast","taskid":3}' + "`r`n"
$t = New-BotLogTracker 'Arknights' $maaExe (Get-Date)
Inspect-BotLogChunk $t ($done + $closed)
$out.closeDownSameChunk = Test-BotLogSignal $t
$t = New-BotLogTracker 'Arknights' $maaExe (Get-Date)
Inspect-BotLogChunk $t $done
Inspect-BotLogChunk $t $closed
$out.closeDownSplitChunk = Test-BotLogSignal $t
$t = New-BotLogTracker 'Arknights' $maaExe (Get-Date)
Inspect-BotLogChunk $t ($fight + $base + $fight + $done + $closed)
$out.chainErrorsCloseDown = Test-BotLogSignal $t
$t = New-BotLogTracker 'Arknights' $maaExe (Get-Date)
Inspect-BotLogChunk $t ($callback + 'TaskChainStopped {"taskchain":"Fight","taskid":2}' + "`n" + $done)
$out.fightStoppedBeforeDone = Test-BotLogSignal $t

# Poll both files with the stop split inside an escaped CloseDown name, before completion.
$asst = Join-Path $maaDir 'debug\asst.log'
$gui = Join-Path $maaDir 'debug\gui.log'
$t = New-BotLogTracker 'Arknights' $maaExe (Get-Date)
[IO.File]::AppendAllText($asst, $callback + 'TaskChainStopped {"taskchain":"Close\u00')
[IO.File]::AppendAllText($gui, 'GUI partial')
Update-BotLogTracker $t
$out.pendingStop = $null -eq (Test-BotLogSignal $t)
[IO.File]::AppendAllText($gui, " record`n")
[IO.File]::AppendAllText($asst, '44own","taskid":9}' + "`r")
Update-BotLogTracker $t
$out.pendingCr = $null -eq (Test-BotLogSignal $t)
[IO.File]::AppendAllText($asst, "`n" + $done)
Update-BotLogTracker $t
$out.escapedCloseDown = Test-BotLogSignal $t

# No LF at process exit. Ensure a partial name is never committed or replayed.
$t = New-BotLogTracker 'Arknights' $maaExe (Get-Date)
[IO.File]::AppendAllText($asst, $callback + 'TaskChainError {"taskchain":"F\u0069ght \"')
Update-BotLogTracker $t
$out.pendingError = $t.DeferredErrors.Count
[IO.File]::AppendAllText($asst, 'A\"\\B","taskid":5}')
Update-BotLogTracker $t
$out.beforeExit = $t.DeferredErrors.Count
$out.exitError = Test-BotLogSignal $t -ProcessExited $true
$out.pendingAfterExit = $t.MaaPendingLines.Count
$t = New-BotLogTracker 'Arknights' $maaExe (Get-Date)
Inspect-BotLogChunk $t ($done + $callback + 'TaskChainError {broken')
$out.beforeFinal = Test-BotLogSignal $t
$out.afterFinal = Test-BotLogSignal $t -Final

# A rotated file must not finish the previous file's unterminated callback.
$t = New-BotLogTracker 'Arknights' $maaExe (Get-Date)
[IO.File]::AppendAllText($asst, $callback + 'TaskChainStopped {')
Update-BotLogTracker $t
[IO.File]::WriteAllText($asst, "new log`n" + $done)
Update-BotLogTracker $t
$out.rotated = Test-BotLogSignal $t
"#,
        );
        for field in [
            "closeDownSameChunk",
            "closeDownSplitChunk",
            "escapedCloseDown",
            "rotated",
        ] {
            assert_eq!(res[field]["Status"], "success", "{field}");
            assert_eq!(res[field]["ExitCode"], 0, "{field}");
        }
        assert_eq!(res["chainErrorsCloseDown"]["Status"], "error");
        assert_eq!(res["chainErrorsCloseDown"]["ExitCode"], 7);
        assert_eq!(
            res["chainErrorsCloseDown"]["Reason"],
            "MAA finished with errors: MAA task errors: Fight, Infrast."
        );
        assert_eq!(res["fightStoppedBeforeDone"]["Status"], "bot_aborted");
        assert_eq!(res["fightStoppedBeforeDone"]["ExitCode"], 6);
        assert_eq!(res["pendingStop"], true);
        assert_eq!(res["pendingCr"], true);
        assert_eq!(res["pendingError"], 0);
        assert_eq!(res["beforeExit"], 0);
        assert_eq!(res["exitError"]["ExitCode"], 7);
        assert_eq!(
            res["exitError"]["Reason"],
            r#"MAA finished with errors: MAA task errors: Fight "A"\B."#
        );
        assert_eq!(res["pendingAfterExit"], 0);
        assert_eq!(res["beforeFinal"]["Status"], "success");
        assert_eq!(res["afterFinal"]["ExitCode"], 7);
        assert!(
            res["afterFinal"]["Reason"]
                .as_str()
                .unwrap()
                .contains("TaskChainError")
        );
    }

    #[cfg(windows)]
    #[test]
    fn starter_runner_script_arknights_theme_hint_requires_a_failed_attempt_in_ps51() {
        let res = run_arknights_ps51_cases(
            "theme",
            r#"
$callback = '[INF] Assistant::append_callback | '
$start = $callback + 'TaskChainStart {"taskchain":"Fight","taskid":2}' + "`n"
$toggle = "[2026-12-16 15:10:49.741][TRC] asst::PipelineAnalyzer::analyze | MatchTemplate Terminal-Entry@SwitchTheme@ToggleSettingsMenu`n"
$low = "match_templ | SwitchTheme@ChangeTheme.png [opencv] score: 0.66591 rect: [ 630, 633, 26, 24 ]`n"
$misses = $toggle + '[2026-12-16 15:10:51.469][TRC] ' + $low + '[2026-12-16 15:10:52.020][TRC] ' + $low
$entryError = "[ERR] Sub error and not ignored Terminal-Entry`n"
$success = "match_templ | SwitchTheme@ChangeTheme.png [opencv] score: 0.90`nMatchTemplate SwitchTheme@SelectLightTheme`n"
$failed = $callback + 'TaskChainError {"taskchain":"Fight","taskid":2}' + "`n"
$completed = $callback + 'TaskChainCompleted {"taskchain":"Fight","taskid":2}' + "`n"
$other = $callback + 'TaskChainError {"taskchain":"Infrast","taskid":3}' + "`n"
$done = $callback + "AllTasksCompleted`n"

$t = New-BotLogTracker 'Arknights' $maaExe (Get-Date)
Inspect-BotLogChunk $t ($start + $misses + $entryError + "debug: ignoring TaskChainError in a message`n")
$out.tentative = $t.DeferredErrors.Count
Inspect-BotLogChunk $t ($completed + $done)
$out.recovered = Test-BotLogSignal $t
$t = New-BotLogTracker 'Arknights' $maaExe (Get-Date)
Inspect-BotLogChunk $t ($start + $misses + $entryError + $failed)
$out.stillRunning = $null -eq (Test-BotLogSignal $t)
Inspect-BotLogChunk $t ($callback + 'TaskChainStart {"taskchain":"Infrast","taskid":3}' + "`n" + $toggle + $success + $done)
$out.themeFailure = Test-BotLogSignal $t
$out.committed = $t.DeferredErrors.Contains('theme_switch')

# A successful retry, a fresh chain/attempt, or no actual miss cannot explain a later error.
$out.unrelated = @(foreach ($events in @(
    ($misses + $success + $failed),
    ($misses + "SubTaskStart SwitchTheme@ReturnTheme`n" + $failed),
    ($misses + $completed + $other),
    ($misses + $start + $failed),
    ($misses + $toggle + $failed),
    ($start + $misses + $other),
    ($toggle + $entryError + $failed)
)) {
    $t = New-BotLogTracker 'Arknights' $maaExe (Get-Date)
    Inspect-BotLogChunk $t ($events + $done)
    (Test-BotLogSignal $t).Reason
})

# File polling must count equal untimestamped misses once each, never replay a previous tail.
$asst = Join-Path $maaDir 'debug\asst.log'
$out.polls = @(foreach ($count in 1,2) {
    $t = New-BotLogTracker 'Arknights' $maaExe (Get-Date)
    [IO.File]::AppendAllText($asst, $toggle)
    Update-BotLogTracker $t
    for ($i = 0; $i -lt $count; $i++) {
        [IO.File]::AppendAllText($asst, $low)
        Update-BotLogTracker $t
    }
    [IO.File]::AppendAllText((Join-Path $maaDir 'debug\gui.log'), "Post actions: ExitSelf`n")
    [IO.File]::AppendAllText($asst, $failed + $done)
    Update-BotLogTracker $t
    (Test-BotLogSignal $t).Reason
})
"#,
        );
        assert_eq!(res["tentative"], 0);
        assert_eq!(res["recovered"]["Status"], "success");
        assert_eq!(res["stillRunning"], true);
        assert_eq!(res["committed"], true);
        assert_eq!(res["themeFailure"]["Status"], "error");
        assert_eq!(res["themeFailure"]["ExitCode"], 7);
        let reason = res["themeFailure"]["Reason"].as_str().unwrap();
        assert!(
            reason.contains("Home UI theme") && reason.contains("Fight"),
            "{reason}"
        );
        let unrelated = res["unrelated"].as_array().unwrap();
        assert_eq!(unrelated.len(), 7);
        for reason in unrelated.iter().chain([&res["polls"][0]]) {
            let reason = reason.as_str().unwrap();
            assert!(
                reason.contains("MAA task errors:") && !reason.contains("Home UI theme"),
                "{reason}"
            );
        }
        assert!(res["polls"][1].as_str().unwrap().contains("Home UI theme"));
    }

    #[cfg(windows)]
    #[test]
    fn starter_runner_script_arknights_linkstart_gui_error_fails_fast_in_ps51() {
        let res = run_arknights_ps51_cases(
            "gui_linkstart",
            r#"
$gui = Join-Path $maaDir 'debug\gui.log'
$asst = Join-Path $maaDir 'debug\asst.log'
$utf8 = New-Object System.Text.UTF8Encoding($false)

# 1. Exact 18:43:43 live gui.log failure sequence: PC disclaimer -> resolution error -> Has stopped -> SetStopped -> LinkStart Exit
[IO.File]::WriteAllText($gui, "", $utf8)
[IO.File]::WriteAllText($asst, "", $utf8)
$t = New-BotLogTracker 'Arknights' $maaExe (Get-Date)
$failSeq = @"
[2026-12-16 18:43:43.611][INF][TaskQueueViewModel]     <2> LinkStart Enter
[2026-12-16 18:43:43.668][INF][RunningState]           <2> BeginRun: owner="TaskQueue" (called from LinkStartWithTasks)
[2026-12-16 18:43:43.668][INF][RunningState]           <2> Idle: true to false (called from BeginRun)
[2026-12-16 18:43:43.686][ERR][TaskQueueViewModel]     <2> Arknights PC Connection (Community-maintained)
[2026-12-16 18:43:43.792][ERR][TaskQueueViewModel]     <2> Emulator resolution not supported, please set a resolution of at least 1280x720 with a 16:9 aspect ratio; 1280x720 or 1920x1080 is recommended (Current resolution: 1918x1058)
[2026-12-16 18:43:44.794][ERR][TaskQueueViewModel]     <2> Emulator resolution not supported, please set a resolution of at least 1280x720 with a 16:9 aspect ratio; 1280x720 or 1920x1080 is recommended (Current resolution: 1918x1058)
[2026-12-16 18:43:44.795][INF][TaskQueueViewModel]     <2> Has stopped
[2026-12-16 18:43:44.795][INF][RunningState]           <2> Stopping: false to false (called from SetStopped)
[2026-12-16 18:43:44.795][INF][RunningState]           <2> Idle: false to true (called from SetStopped)
[2026-12-16 18:43:44.798][INF][TaskQueueViewModel]     <2> LinkStart Exit, 1,187 ms
"@ + "`r`n"
[IO.File]::AppendAllText($gui, $failSeq, $utf8)
Update-BotLogTracker $t
$out.resFail = Test-BotLogSignal $t

# 2. Failed to connect followed only by LinkStart Exit (without SetStopped)
$t = New-BotLogTracker 'Arknights' $maaExe (Get-Date)
$connSeq = @"
[2026-12-16 18:45:01.001][INF][TaskQueueViewModel]     <2> LinkStart Enter
[2026-12-16 18:45:02.100][ERR][TaskQueueViewModel]     <2> Failed to connect to emulator: 127.0.0.1:16384
[2026-12-16 18:45:02.105][INF][TaskQueueViewModel]     <2> LinkStart Exit, 1,104 ms
"@ + "`r`n"
[IO.File]::AppendAllText($gui, $connSeq, $utf8)
Update-BotLogTracker $t
$out.connFail = Test-BotLogSignal $t

# 3. Healthy PC client run: PC connection disclaimer + LinkStart Exit must NOT abort; AllTasksCompleted succeeds
$t = New-BotLogTracker 'Arknights' $maaExe (Get-Date)
$okStart = @"
[2026-12-16 15:10:07.803][INF][TaskQueueViewModel]     <2> LinkStart Enter
[2026-12-16 15:10:07.863][INF][RunningState]           <2> Idle: true to false (called from BeginRun)
[2026-12-16 15:10:07.881][ERR][TaskQueueViewModel]     <2> Arknights PC Connection (Community-maintained)
[2026-12-16 15:10:08.154][INF][TaskQueueViewModel]     <2> Running...
[2026-12-16 15:10:08.184][INF][TaskQueueViewModel]     <2> Start task: Login
[2026-12-16 15:10:08.185][INF][AsstProxy]              <2> Start Task Chain: StartUp, Task ID: 1
[2026-12-16 15:10:08.190][INF][TaskQueueViewModel]     <2> LinkStart Exit, 386 ms
"@ + "`r`n"
[IO.File]::AppendAllText($gui, $okStart, $utf8)
Update-BotLogTracker $t
$out.okMidRun = $null -eq (Test-BotLogSignal $t)
[IO.File]::AppendAllText($asst, "[2026-12-16 15:15:38.750][INF] Assistant::append_callback | AllTasksCompleted`r`n", $utf8)
[IO.File]::AppendAllText($gui, "[2026-12-16 15:15:38.790][INF][RunningState]           <2> Idle: false to true (called from ProcTaskChainMsg)`r`n", $utf8)
[IO.File]::AppendAllText($gui, "[2026-12-16 15:15:38.806][INF][TaskQueueViewModel]     <2> Post actions: Exit PC Client -> Exit MAA`r`n", $utf8)
Update-BotLogTracker $t
$out.okDone = Test-BotLogSignal $t

# 4. Normal AllTasksCompleted run followed by Idle: false to true (called from SetStopped) must NEVER falsely trip
$t = New-BotLogTracker 'Arknights' $maaExe (Get-Date)
Inspect-BotLogChunk $t "[2026-12-16 15:15:38.750][INF] Assistant::append_callback | AllTasksCompleted`r`n"
Inspect-BotLogChunk $t "[2026-12-16 15:15:38.800][ERR][TaskQueueViewModel] <2> Transient teardown notice`r`n[2026-12-16 15:15:38.801][INF][RunningState] <2> Idle: false to true (called from SetStopped)`r`n"
$out.doneNotTripped = Test-BotLogSignal $t

# 5. Transient LinkStart error that recovers and starts tasks must NOT trip on LinkStart Exit
$t = New-BotLogTracker 'Arknights' $maaExe (Get-Date)
$recovered = @"
[2026-12-16 15:10:07.803][INF][TaskQueueViewModel]     <2> LinkStart Enter
[2026-12-16 15:10:07.900][ERR][TaskQueueViewModel]     <2> Failed to connect, retrying
[2026-12-16 15:10:08.184][INF][TaskQueueViewModel]     <2> Start task: Login
[2026-12-16 15:10:08.190][INF][TaskQueueViewModel]     <2> LinkStart Exit, 387 ms
"@ + "`r`n"
Inspect-BotLogChunk $t $recovered
$out.recoveredMidRun = $null -eq (Test-BotLogSignal $t)
"#,
        );
        assert_eq!(res["resFail"]["Status"], "error");
        assert_eq!(res["resFail"]["ExitCode"], 7);
        let res_reason = res["resFail"]["Reason"].as_str().unwrap();
        assert!(
            res_reason.contains("Emulator resolution not supported")
                && res_reason.contains("1918x1058"),
            "{res_reason}"
        );
        assert_eq!(res["connFail"]["Status"], "error");
        assert_eq!(res["connFail"]["ExitCode"], 7);
        assert!(
            res["connFail"]["Reason"]
                .as_str()
                .unwrap()
                .contains("Failed to connect to emulator: 127.0.0.1:16384")
        );
        assert_eq!(res["okMidRun"], true);
        assert_eq!(res["okDone"]["Status"], "success");
        assert_eq!(res["okDone"]["ExitCode"], 0);
        assert_eq!(res["doneNotTripped"]["Status"], "success");
        assert_eq!(res["doneNotTripped"]["ExitCode"], 0);
        assert_eq!(res["recoveredMidRun"], true);
    }

    #[cfg(windows)]
    #[test]
    fn starter_runner_script_arknights_ui_scaler_serialization_and_restore_in_ps51() {
        let res = run_arknights_ps51_cases(
            "ui",
            r#"
$key = 'common_setting_h2012961537'
try {
    $reg = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($akSubkey)
    try {
        $reg.SetValue('Screenmanager Resolution Width_h182942802', 2560, [Microsoft.Win32.RegistryValueKind]::DWord)
        $reg.SetValue('Screenmanager Resolution Height_h2627697771', 1440, [Microsoft.Win32.RegistryValueKind]::DWord)
        $reg.SetValue('Screenmanager Resolution Window Width_h2524650974', 1918, [Microsoft.Win32.RegistryValueKind]::DWord)
        $reg.SetValue('Screenmanager Resolution Window Height_h1684712807', 1058, [Microsoft.Win32.RegistryValueKind]::DWord)
        $reg.SetValue('Screenmanager Fullscreen mode_h3630240806', 1, [Microsoft.Win32.RegistryValueKind]::DWord)
        Write-HalcyonRegBinUtf8 $reg $key '{"musicVolume":0.5,"uiScaler":0.0,"resolutionSetting":{"width":0,"height":0,"isFullScreen":1,"isBorderless":1}}'
        Enter-HalcyonGameEnv -GameKey 'Arknights' -BotExePath $maaExe
        $out.akMid = Read-HalcyonRegBinUtf8 $reg $key
        $out.akMidW = $reg.GetValue('Screenmanager Resolution Width_h182942802')
        $out.akMidH = $reg.GetValue('Screenmanager Resolution Height_h2627697771')
        $out.akMidWinW = $reg.GetValue('Screenmanager Resolution Window Width_h2524650974')
        $out.akMidWinH = $reg.GetValue('Screenmanager Resolution Window Height_h1684712807')
        $out.akMidFs = $reg.GetValue('Screenmanager Fullscreen mode_h3630240806')
        # A second Enter after a crash must preserve the original backup.
        Enter-HalcyonGameEnv -GameKey 'Arknights' -BotExePath $maaExe
        Exit-HalcyonGameEnv -GameKey 'Arknights'
        $out.akRestored = (Read-HalcyonRegBinUtf8 $reg $key) | ConvertFrom-Json
        $out.akRestoredW = $reg.GetValue('Screenmanager Resolution Width_h182942802')
        $out.akRestoredH = $reg.GetValue('Screenmanager Resolution Height_h2627697771')
        $out.akRestoredWinW = $reg.GetValue('Screenmanager Resolution Window Width_h2524650974')
        $out.akRestoredWinH = $reg.GetValue('Screenmanager Resolution Window Height_h1684712807')
        $out.akRestoredFs = $reg.GetValue('Screenmanager Fullscreen mode_h3630240806')

        $reg.DeleteValue('Screenmanager Resolution Window Width_h2524650974', $false)
        $reg.DeleteValue('Screenmanager Resolution Window Height_h1684712807', $false)
        Write-HalcyonRegBinUtf8 $reg $key '{"musicVolume":0.5,"resolutionSetting":{"width":0,"height":0,"isFullScreen":1,"isBorderless":1}}'
        Enter-HalcyonGameEnv -GameKey 'Arknights' -BotExePath $maaExe
        $out.akAbsentMid = Read-HalcyonRegBinUtf8 $reg $key
        Exit-HalcyonGameEnv -GameKey 'Arknights'
        $restored = (Read-HalcyonRegBinUtf8 $reg $key) | ConvertFrom-Json
        $out.akAbsentUiScalerRemoved = -not ($restored.PSObject.Properties.Name -contains 'uiScaler')
        $out.akAbsentWinWRemoved = $null -eq $reg.GetValue('Screenmanager Resolution Window Width_h2524650974')
        $out.akAbsentWinHRemoved = $null -eq $reg.GetValue('Screenmanager Resolution Window Height_h1684712807')
    } finally { $reg.Dispose() }
} finally {
    [Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree($akSubkey, $false)
    [Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree($HalcyonDirectXPrefsSubkey, $false)
}
"#,
        );
        for field in ["akMid", "akAbsentMid"] {
            let raw = res[field].as_str().unwrap();
            let mid: serde_json::Value = serde_json::from_str(raw).unwrap();
            assert_eq!(mid["resolutionSetting"]["width"], 1280);
            assert_eq!(mid["resolutionSetting"]["height"], 720);
            assert_eq!(mid["resolutionSetting"]["isFullScreen"], 0);
            assert_eq!(mid["resolutionSetting"]["isBorderless"], 0);
            assert_eq!(mid["uiScaler"].as_f64(), Some(1.0));
            let after_key = raw.split_once(r#""uiScaler":"#).unwrap().1;
            assert_eq!(after_key.split([',', '}']).next(), Some("1.0"), "{raw}");
        }
        assert_eq!(res["akMidW"], 1280);
        assert_eq!(res["akMidH"], 720);
        assert_eq!(res["akMidWinW"], 1280);
        assert_eq!(res["akMidWinH"], 720);
        assert_eq!(res["akMidFs"], 3);
        assert_eq!(res["akRestoredW"], 2560);
        assert_eq!(res["akRestoredH"], 1440);
        assert_eq!(res["akRestoredWinW"], 1918);
        assert_eq!(res["akRestoredWinH"], 1058);
        assert_eq!(res["akRestoredFs"], 1);
        assert_eq!(res["akRestored"]["uiScaler"].as_f64(), Some(0.0));
        assert_eq!(res["akRestored"]["resolutionSetting"]["isBorderless"], 1);
        assert_eq!(res["akAbsentUiScalerRemoved"], true);
        assert_eq!(res["akAbsentWinWRemoved"], true);
        assert_eq!(res["akAbsentWinHRemoved"], true);
    }

    #[cfg(windows)]
    #[test]
    fn starter_runner_script_power_awake_and_auto_hdr_helpers_work_in_powershell_5_1() {
        let awake_start = STARTER_RUNNER_SCRIPT
            .find("if (-not ([System.Management.Automation.PSTypeName]'HalcyonPowerAwake').Type)")
            .expect("HalcyonPowerAwake marker");
        let awake_end = STARTER_RUNNER_SCRIPT
            .find("$NeverHideProcs = @(")
            .expect("NeverHideProcs marker");
        let awake_block = &STARTER_RUNNER_SCRIPT[awake_start..awake_end];

        let hdr_start = STARTER_RUNNER_SCRIPT
            .find("function Set-HalcyonAutoHdrOffToken")
            .expect("Set-HalcyonAutoHdrOffToken marker");
        let hdr_end = STARTER_RUNNER_SCRIPT
            .find("function Enter-HalcyonGameEnv")
            .expect("Enter-HalcyonGameEnv marker");
        let hdr_helpers = &STARTER_RUNNER_SCRIPT[hdr_start..hdr_end];

        let test_subkey = format!(r"Software\HalcyonTest\AutoHdr_{}", std::process::id());
        let harness = format!(
            "{awake_block}\n\
            $HalcyonDirectXPrefsSubkey = '{test_subkey}'\n\
            {hdr_helpers}\n\
            $out = [ordered]@{{}}\n\
            \n\
            # 1. Verify HalcyonPowerAwake compiles and toggles SetThreadExecutionState cleanly\n\
            $out.awakeTypeLoaded = [bool]([System.Management.Automation.PSTypeName]'HalcyonPowerAwake').Type\n\
            $prevSet = [HalcyonPowerAwake]::SetThreadExecutionState([uint32]0x80000003L)\n\
            $prevClear = [HalcyonPowerAwake]::SetThreadExecutionState([uint32]0x80000000L)\n\
            $out.awakeSetNonZero = ($prevSet -ne 0)\n\
            $out.awakeClearNonZero = ($prevClear -ne 0)\n\
            \n\
            # 2. Pure token patching cases\n\
            $out.tokEmpty = Set-HalcyonAutoHdrOffToken ''\n\
            $out.tokGpuOnly = Set-HalcyonAutoHdrOffToken 'GpuPreference=2;'\n\
            $out.tokHdrOn = Set-HalcyonAutoHdrOffToken 'AutoHDREnable=1;'\n\
            $out.tokMixed = Set-HalcyonAutoHdrOffToken 'GpuPreference=2;AutoHDREnable=1;SwapEffectUpgradeEnable=1;'\n\
            $out.tokCaseDup = Set-HalcyonAutoHdrOffToken 'autohdrenable=1;GpuPreference=2;AutoHDREnable=2;'\n\
            \n\
            # 3. Live HKCU snapshot / patch / double-crash / lossless restore on throwaway test subkey\n\
            $hsrExe = 'D:\\Collapse\\SRGlb\\Games\\StarRail.exe'\n\
            $efExe = 'D:\\GRYPHLINK\\games\\EndField Game\\Endfield.exe'\n\
            try {{\n\
                # Case A: Existing GpuPreference=2;AutoHDREnable=1; -> patched to 0, double-crash preserves snapshot, restored exactly\n\
                $k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($HalcyonDirectXPrefsSubkey)\n\
                try {{ $k.SetValue($hsrExe, 'GpuPreference=2;AutoHDREnable=1;', [Microsoft.Win32.RegistryValueKind]::String) }} finally {{ $k.Dispose() }}\n\
                $snap1 = Snapshot-HalcyonAutoHdrValue $hsrExe $HalcyonDirectXPrefsSubkey\n\
                Apply-HalcyonAutoHdrOff $hsrExe $HalcyonDirectXPrefsSubkey\n\
                # Simulate JSON roundtrip through active_game_env_backup.json\n\
                $reloaded1 = ($snap1 | ConvertTo-Json -Depth 5 -Compress) | ConvertFrom-Json\n\
                $kRead = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($HalcyonDirectXPrefsSubkey, $false)\n\
                try {{ $out.hsrMid = [string]$kRead.GetValue($hsrExe) }} finally {{ $kRead.Dispose() }}\n\
                # Re-apply (second crash run) without overwriting $reloaded1\n\
                Apply-HalcyonAutoHdrOff $hsrExe $HalcyonDirectXPrefsSubkey\n\
                Restore-HalcyonAutoHdrValue $reloaded1 $HalcyonDirectXPrefsSubkey\n\
                $kRead2 = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($HalcyonDirectXPrefsSubkey, $false)\n\
                try {{ $out.hsrRestored = [string]$kRead2.GetValue($hsrExe) }} finally {{ $kRead2.Dispose() }}\n\
                \n\
                # Case B: Absent value -> patched to AutoHDREnable=0;, deleted on restore\n\
                $snap2 = Snapshot-HalcyonAutoHdrValue $efExe $HalcyonDirectXPrefsSubkey\n\
                $out.efSnapExisted = $snap2.existed\n\
                Apply-HalcyonAutoHdrOff $efExe $HalcyonDirectXPrefsSubkey\n\
                $kRead3 = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($HalcyonDirectXPrefsSubkey, $false)\n\
                try {{ $out.efMid = [string]$kRead3.GetValue($efExe) }} finally {{ $kRead3.Dispose() }}\n\
                $reloaded2 = ($snap2 | ConvertTo-Json -Depth 5 -Compress) | ConvertFrom-Json\n\
                Restore-HalcyonAutoHdrValue $reloaded2 $HalcyonDirectXPrefsSubkey\n\
                $kRead4 = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($HalcyonDirectXPrefsSubkey, $false)\n\
                try {{ $out.efDeletedAfterRestore = ($null -eq $kRead4.GetValue($efExe, $null)) }} finally {{ $kRead4.Dispose() }}\n\
            }} finally {{\n\
                try {{ [Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree($HalcyonDirectXPrefsSubkey, $false) }} catch {{}}\n\
            }}\n\
            $out | ConvertTo-Json -Depth 6 -Compress\n"
        );

        let tmp = std::env::temp_dir().join(format!(
            "halcyon_ps51_awake_hdr_{}.ps1",
            std::process::id()
        ));
        fs::write(&tmp, &harness).unwrap();
        let out = std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                tmp.to_str().unwrap(),
            ])
            .output()
            .expect("powershell.exe available");
        let _ = fs::remove_file(&tmp);
        assert!(
            out.status.success(),
            "PowerShell awake/Auto-HDR harness failed:\n{}",
            String::from_utf8_lossy(&out.stderr)
        );

        let res: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap_or_else(|e| {
            panic!(
                "Invalid JSON from PS harness ({e}):\nstdout={}\nstderr={}",
                String::from_utf8_lossy(&out.stdout),
                String::from_utf8_lossy(&out.stderr)
            )
        });
        assert_eq!(res["awakeTypeLoaded"], true);
        assert_eq!(res["awakeSetNonZero"], true);
        assert_eq!(res["awakeClearNonZero"], true);
        assert_eq!(res["tokEmpty"], "AutoHDREnable=0;");
        assert_eq!(res["tokGpuOnly"], "GpuPreference=2;AutoHDREnable=0;");
        assert_eq!(res["tokHdrOn"], "AutoHDREnable=0;");
        assert_eq!(
            res["tokMixed"],
            "GpuPreference=2;AutoHDREnable=0;SwapEffectUpgradeEnable=1;"
        );
        assert_eq!(res["tokCaseDup"], "AutoHDREnable=0;GpuPreference=2;");
        assert_eq!(res["hsrMid"], "GpuPreference=2;AutoHDREnable=0;");
        assert_eq!(res["hsrRestored"], "GpuPreference=2;AutoHDREnable=1;");
        assert_eq!(res["efSnapExisted"], false);
        assert_eq!(res["efMid"], "AutoHDREnable=0;");
        assert_eq!(res["efDeletedAfterRestore"], true);
    }

    #[cfg(windows)]
    #[test]
    fn starter_runner_script_zzz_general_data_helpers_and_env_roundtrip_in_ps51() {
        let start = STARTER_RUNNER_SCRIPT
            .find("function Read-HalcyonRegBinUtf8")
            .expect("Read-HalcyonRegBinUtf8 marker");
        let end = STARTER_RUNNER_SCRIPT
            .find("$results = @()")
            .expect("$results marker");
        let env_block = &STARTER_RUNNER_SCRIPT[start..end];

        let root = std::env::temp_dir().join(format!(
            "halcyon_ps51_zzz_gd_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&root);
        let game_dir = root.join("ZenlessZoneZero Game");
        let storage_dir = game_dir
            .join("ZenlessZoneZero_Data")
            .join("Persistent")
            .join("LocalStorage");
        fs::create_dir_all(&storage_dir).unwrap();
        let fake_exe = game_dir.join("ZenlessZoneZero.exe");
        fs::write(&fake_exe, b"fake").unwrap();
        let gd_path = storage_dir.join("GENERAL_DATA.bin");
        let backup_path = root.join("active_game_env_backup.json");

        // Seed GENERAL_DATA.bin using Rust's Sleepy encoder (verifies Rust <-> PS5.1 byte parity)
        let orig_json = concat!(
            "{\r\n",
            "    \"DeviceLanguageType\"     : 1,\r\n",
            "    \"DeviceLanguageVoiceType\" : -1,\r\n",
            "    \"KeepNote\" : \"hello-world\",\r\n",
            "    \"KeepFloat\" : 1.2500\r\n",
            "}"
        );
        let rust_encoded = crate::game_registry::encode_zzz_general_data_bin(orig_json);
        fs::write(&gd_path, &rust_encoded).unwrap();

        let zzz_subkey = format!(r"Software\HalcyonTest\ZzzEnv_{}", std::process::id());
        let hdr_subkey = format!(r"Software\HalcyonTest\ZzzHdr_{}", std::process::id());
        let fake_exe_ps = fake_exe.to_string_lossy().replace('\'', "''");
        let gd_path_ps = gd_path.to_string_lossy().replace('\'', "''");
        let backup_path_ps = backup_path.to_string_lossy().replace('\'', "''");
        let bots_root_ps = root.join("bots").to_string_lossy().replace('\'', "''");

        let harness = format!(
            "function Ensure-Directory([string]$Path) {{ if (-not (Test-Path -LiteralPath $Path)) {{ [void](New-Item -ItemType Directory -Path $Path -Force) }} }}\n\
            $BotsRoot = '{bots_root_ps}'\n\
            $HalcyonEnvBackupPath = '{backup_path_ps}'\n\
            $HalcyonDirectXPrefsSubkey = '{hdr_subkey}'\n\
            $HalcyonRegSubkeys = @{{ ZenlessZoneZero = '{zzz_subkey}' }}\n\
            $HalcyonPaths = [pscustomobject]@{{ games = [pscustomobject]@{{ ZenlessZoneZero = [pscustomobject]@{{ game_exe = '{fake_exe_ps}' }} }} }}\n\
            {env_block}\n\
            $out = [ordered]@{{}}\n\
            try {{\n\
                # 1. Verify Read/Write/Patch helpers directly against Rust-encoded GENERAL_DATA.bin\n\
                $decodedInit = Read-HalcyonZzzGeneralData '{gd_path_ps}'\n\
                $out.decodedMatchesRust = ($decodedInit -eq @'\n\
{orig_json}\n\
'@)\n\
                Write-HalcyonZzzGeneralData '{gd_path_ps}' $decodedInit\n\
                $out.reencodedLen = ([System.IO.File]::ReadAllBytes('{gd_path_ps}')).Length\n\
                $out.patchOk = Patch-HalcyonZzzGeneralDataLang '{gd_path_ps}' 9\n\
                $afterPatch = Read-HalcyonZzzGeneralData '{gd_path_ps}'\n\
                $out.patchedHas9 = ($afterPatch.Contains('\"DeviceLanguageType\"     : 9,'))\n\
                # Restore back to 1 before Enter/Exit test\n\
                Write-HalcyonZzzGeneralData '{gd_path_ps}' $decodedInit\n\
                \n\
                # 2. Seed throwaway ZZZ HKCU subkey and run Enter -> double-crash -> Exit\n\
                $k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('{zzz_subkey}')\n\
                try {{\n\
                    $k.SetValue('Screenmanager Resolution Width_h182942802', 2560, [Microsoft.Win32.RegistryValueKind]::DWord)\n\
                    $k.SetValue('Screenmanager Resolution Height_h2627697771', 1440, [Microsoft.Win32.RegistryValueKind]::DWord)\n\
                    $k.SetValue('Screenmanager Resolution Width Default_h680557497', 2560, [Microsoft.Win32.RegistryValueKind]::DWord)\n\
                    $k.SetValue('Screenmanager Resolution Height Default_h1380706816', 1440, [Microsoft.Win32.RegistryValueKind]::DWord)\n\
                    $k.SetValue('Screenmanager Fullscreen mode_h3630240806', 1, [Microsoft.Win32.RegistryValueKind]::DWord)\n\
                    $k.SetValue('Screenmanager Fullscreen mode Default_h401710285', 1, [Microsoft.Win32.RegistryValueKind]::DWord)\n\
                    $k.SetValue('Screenmanager Resolution Use Native_h1405027254', 1, [Microsoft.Win32.RegistryValueKind]::DWord)\n\
                    $k.SetValue('Screenmanager Resolution Use Native Default_h1405981789', 1, [Microsoft.Win32.RegistryValueKind]::DWord)\n\
                }} finally {{ $k.Dispose() }}\n\
                \n\
                Enter-HalcyonGameEnv -GameKey 'ZenlessZoneZero' -BotExePath ''\n\
                $midJson = Read-HalcyonZzzGeneralData '{gd_path_ps}'\n\
                $out.midHasLang2 = ($midJson.Contains('\"DeviceLanguageType\"     : 2,'))\n\
                $out.backupJsonRaw = [System.IO.File]::ReadAllText('{backup_path_ps}')\n\
                $kr = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('{zzz_subkey}', $false)\n\
                try {{\n\
                    $out.midW = [int]$kr.GetValue('Screenmanager Resolution Width_h182942802')\n\
                    $out.midWDef = [int]$kr.GetValue('Screenmanager Resolution Width Default_h680557497')\n\
                    $out.midHDef = [int]$kr.GetValue('Screenmanager Resolution Height Default_h1380706816')\n\
                    $out.midFs = [int]$kr.GetValue('Screenmanager Fullscreen mode_h3630240806')\n\
                    $out.midFsDef = [int]$kr.GetValue('Screenmanager Fullscreen mode Default_h401710285')\n\
                    $out.midNoHsrLangKey = ($null -eq $kr.GetValue('LanguageSettings_LocalTextLanguage_h2764291023', $null))\n\
                }} finally {{ $kr.Dispose() }}\n\
                \n\
                # Simulate in-run game edit + second crash Enter-HalcyonGameEnv (double-crash guard)\n\
                $inRunJson = $midJson.Replace('\"KeepFloat\" : 1.2500', '\"KeepFloat\" : 1.2500,\"InRunFlag\" : 42')\n\
                Write-HalcyonZzzGeneralData '{gd_path_ps}' $inRunJson\n\
                Enter-HalcyonGameEnv -GameKey 'ZenlessZoneZero' -BotExePath ''\n\
                \n\
                Exit-HalcyonGameEnv -GameKey 'ZenlessZoneZero'\n\
                $restoredJson = Read-HalcyonZzzGeneralData '{gd_path_ps}'\n\
                $out.restoredHasLang1 = ($restoredJson.Contains('\"DeviceLanguageType\"     : 1,'))\n\
                $out.restoredHasInRun = ($restoredJson.Contains('\"InRunFlag\" : 42'))\n\
                $out.backupRemoved = (-not (Test-Path -LiteralPath '{backup_path_ps}'))\n\
                $kr2 = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('{zzz_subkey}', $false)\n\
                try {{\n\
                    $out.restoredW = [int]$kr2.GetValue('Screenmanager Resolution Width_h182942802')\n\
                    $out.restoredWDef = [int]$kr2.GetValue('Screenmanager Resolution Width Default_h680557497')\n\
                    $out.restoredFs = [int]$kr2.GetValue('Screenmanager Fullscreen mode_h3630240806')\n\
                    $out.restoredFsDef = [int]$kr2.GetValue('Screenmanager Fullscreen mode Default_h401710285')\n\
                }} finally {{ $kr2.Dispose() }}\n\
            }} finally {{\n\
                try {{ [Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree('{zzz_subkey}', $false) }} catch {{}}\n\
                try {{ [Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree('{hdr_subkey}', $false) }} catch {{}}\n\
            }}\n\
            $out | ConvertTo-Json -Depth 6 -Compress\n"
        );

        let harness_path = root.join("zzz_harness.ps1");
        fs::write(&harness_path, &harness).unwrap();
        let out = std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                harness_path.to_str().unwrap(),
            ])
            .output()
            .expect("powershell.exe available");

        // Verify Rust can also decode the final PS5.1-written GENERAL_DATA.bin
        let final_bytes = fs::read(&gd_path).unwrap();
        let rust_decoded_final =
            crate::game_registry::decode_zzz_general_data_bin(&final_bytes).unwrap();
        let _ = fs::remove_dir_all(&root);

        assert!(
            out.status.success(),
            "PowerShell ZZZ GENERAL_DATA.bin harness failed:\nstdout={}\nstderr={}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        );
        let res: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap_or_else(|e| {
            panic!(
                "Invalid JSON from PS ZZZ harness ({e}):\nstdout={}\nstderr={}",
                String::from_utf8_lossy(&out.stdout),
                String::from_utf8_lossy(&out.stderr)
            )
        });

        assert_eq!(res["decodedMatchesRust"], true);
        assert_eq!(res["reencodedLen"].as_u64(), Some(rust_encoded.len() as u64));
        assert_eq!(res["patchOk"], true);
        assert_eq!(res["patchedHas9"], true);
        assert_eq!(res["midHasLang2"], true);
        assert_eq!(res["midW"], 1920);
        assert_eq!(res["midWDef"], 1920);
        assert_eq!(res["midHDef"], 1080);
        assert_eq!(res["midFs"], 3);
        assert_eq!(res["midFsDef"], 3);
        assert_eq!(res["midNoHsrLangKey"], true);
        assert_eq!(res["restoredHasLang1"], true);
        assert_eq!(res["restoredHasInRun"], true);
        assert_eq!(res["backupRemoved"], true);
        assert_eq!(res["restoredW"], 2560);
        assert_eq!(res["restoredWDef"], 2560);
        assert_eq!(res["restoredFs"], 1);
        assert_eq!(res["restoredFsDef"], 1);

        // Verify PS5.1 backup JSON schema matches Rust's ZzzGeneralDataLangBackup
        let backup_json: serde_json::Value =
            serde_json::from_str(res["backupJsonRaw"].as_str().unwrap())
                .expect("valid PS5.1 backup JSON");
        let zzz_snap = &backup_json["games"]["ZenlessZoneZero"]["zzz_general_data_lang"];
        assert_eq!(zzz_snap["existed"], true);
        assert_eq!(zzz_snap["device_language_type"], 1);
        assert_eq!(zzz_snap["path"].as_str(), Some(gd_path.to_str().unwrap()));

        // Verify Rust decoded the PS5.1-written final GENERAL_DATA.bin losslessly
        assert_eq!(
            crate::game_registry::read_zzz_general_data_int_field(
                &rust_decoded_final,
                "DeviceLanguageType"
            ),
            Some(1)
        );
        assert!(rust_decoded_final.contains("\"InRunFlag\" : 42"));
    }

    #[cfg(windows)]
    #[test]
    fn starter_runner_script_hoyo_tos_helpers_hash_and_mirror_zh_cn() {
        let reg_start = STARTER_RUNNER_SCRIPT
            .find("function Read-HalcyonRegBinUtf8")
            .expect("Read-HalcyonRegBinUtf8 marker");
        let reg_end = STARTER_RUNNER_SCRIPT
            .find("function Snapshot-HalcyonRegValue")
            .expect("Snapshot-HalcyonRegValue marker");
        let reg_helpers = &STARTER_RUNNER_SCRIPT[reg_start..reg_end];

        let tos_start = STARTER_RUNNER_SCRIPT
            .find("function Get-HalcyonUnityPrefsHash")
            .expect("Get-HalcyonUnityPrefsHash marker");
        let tos_end = STARTER_RUNNER_SCRIPT
            .find("function Enter-HalcyonGameEnv")
            .expect("Enter-HalcyonGameEnv marker");
        let tos_helpers = &STARTER_RUNNER_SCRIPT[tos_start..tos_end];

        let test_subkey = format!(r"Software\HalcyonTest\HoyoTos_{}", std::process::id());
        let harness = format!(
            "{reg_helpers}\n\
            {tos_helpers}\n\
            $out = [ordered]@{{}}\n\
            $out.hashes = [ordered]@{{}}\n\
            foreach ($n in @(\n\
                'MIHOYOSDK_PROTOCOL__en',\n\
                'MIHOYOSDK_PROTOCOL__zh-cn',\n\
                'MIHOYOSDK_PROTOCOL_1_67106707_en',\n\
                'MIHOYOSDK_PROTOCOL_1_67106707_zh-cn',\n\
                'MIHOYOSDK_PROTOCOL_SHOW_FLAG_1_67106707_en',\n\
                'MIHOYOSDK_PROTOCOL_SHOW_FLAG_1_67106707_zh-cn',\n\
                'MIHOYOSDK_USER_AGREEMENT_SHOW_FLAG_en',\n\
                'MIHOYOSDK_USER_AGREEMENT_SHOW_FLAG_zh-cn'\n\
            )) {{\n\
                $out.hashes[$n] = [long](Get-HalcyonUnityPrefsHash $n)\n\
            }}\n\
            try {{\n\
                # 1. Empty key must never forge consent\n\
                $k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('{test_subkey}')\n\
                try {{\n\
                    $k.SetValue('Screenmanager Resolution Width_h182942802', 2560, [Microsoft.Win32.RegistryValueKind]::DWord)\n\
                    Sync-HalcyonHoyoTosZhCn $k\n\
                    $out.emptyCount = $k.GetValueNames().Count\n\
                    \n\
                    # 2. Seed _en keys and mirror to _zh-cn\n\
                    Write-HalcyonRegBinUtf8 $k 'MIHOYOSDK_PROTOCOL__en_h3838456622' '{{\"id\":1,\"language\":\"en\",\"major\":20,\"minimum\":0}}'\n\
                    Write-HalcyonRegBinUtf8 $k 'MIHOYOSDK_PROTOCOL_1_67106707_en_h819739846' '{{\"id\":2,\"language\" : \"en\",\"major\":20,\"minimum\":1}}'\n\
                    Write-HalcyonRegBinUtf8 $k 'MIHOYOSDK_PROTOCOL_SHOW_FLAG_1_67106707_en_h3798078697' '{{\"language\":\"en\",\"major\":20,\"isShow\":true}}'\n\
                    Write-HalcyonRegBinUtf8 $k 'MIHOYOSDK_USER_AGREEMENT_SHOW_FLAG_en_h991260224' '{{\"isShow\":true,\"isUpdate\":true}}'\n\
                    Sync-HalcyonHoyoTosZhCn $k\n\
                    $out.protoZh = Read-HalcyonRegBinUtf8 $k 'MIHOYOSDK_PROTOCOL__zh-cn_h1189219383'\n\
                    $out.protoUidZh = Read-HalcyonRegBinUtf8 $k 'MIHOYOSDK_PROTOCOL_1_67106707_zh-cn_h4125599519'\n\
                    $out.showZh = Read-HalcyonRegBinUtf8 $k 'MIHOYOSDK_PROTOCOL_SHOW_FLAG_1_67106707_zh-cn_h1805988048'\n\
                    $out.uaZh = Read-HalcyonRegBinUtf8 $k 'MIHOYOSDK_USER_AGREEMENT_SHOW_FLAG_zh-cn_h466595801'\n\
                    $rawProto = [byte[]]$k.GetValue('MIHOYOSDK_PROTOCOL__zh-cn_h1189219383')\n\
                    $out.protoNullTerm = ($rawProto.Length -gt 0 -and $rawProto[$rawProto.Length - 1] -eq 0)\n\
                    \n\
                    # 3. Stale zh-cn major (19) updates to 20; equal (20) and newer (21) stay untouched\n\
                    Write-HalcyonRegBinUtf8 $k 'MIHOYOSDK_PROTOCOL__zh-cn_h1189219383' '{{\"id\":1,\"language\":\"zh-cn\",\"major\":19,\"stale\":true}}'\n\
                    Write-HalcyonRegBinUtf8 $k 'MIHOYOSDK_PROTOCOL_1_67106707_zh-cn_h4125599519' '{{\"id\":2,\"language\":\"zh-cn\",\"major\":20,\"keep\":\"equal\"}}'\n\
                    Write-HalcyonRegBinUtf8 $k 'MIHOYOSDK_PROTOCOL_SHOW_FLAG_1_67106707_zh-cn_h1805988048' '{{\"language\":\"zh-cn\",\"major\":21,\"keep\":\"newer\"}}'\n\
                    Sync-HalcyonHoyoTosZhCn $k\n\
                    $out.updatedStale = Read-HalcyonRegBinUtf8 $k 'MIHOYOSDK_PROTOCOL__zh-cn_h1189219383'\n\
                    $out.keptEqual = Read-HalcyonRegBinUtf8 $k 'MIHOYOSDK_PROTOCOL_1_67106707_zh-cn_h4125599519'\n\
                    $out.keptNewer = Read-HalcyonRegBinUtf8 $k 'MIHOYOSDK_PROTOCOL_SHOW_FLAG_1_67106707_zh-cn_h1805988048'\n\
                }} finally {{ $k.Dispose() }}\n\
            }} finally {{\n\
                try {{ [Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree('{test_subkey}', $false) }} catch {{}}\n\
            }}\n\
            $out | ConvertTo-Json -Depth 6 -Compress\n"
        );

        let tmp = std::env::temp_dir().join(format!(
            "halcyon_ps51_hoyo_tos_{}.ps1",
            std::process::id()
        ));
        fs::write(&tmp, &harness).unwrap();
        let out = std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                tmp.to_str().unwrap(),
            ])
            .output()
            .expect("powershell.exe available");
        let _ = fs::remove_file(&tmp);

        assert!(
            out.status.success(),
            "PowerShell HoYo ToS harness failed:\nstdout={}\nstderr={}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        );
        let res: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap_or_else(|e| {
            panic!(
                "Invalid JSON from PS HoYo ToS harness ({e}):\nstdout={}\nstderr={}",
                String::from_utf8_lossy(&out.stdout),
                String::from_utf8_lossy(&out.stderr)
            )
        });

        let expected_hashes = [
            ("MIHOYOSDK_PROTOCOL__en", 3838456622i64),
            ("MIHOYOSDK_PROTOCOL__zh-cn", 1189219383i64),
            ("MIHOYOSDK_PROTOCOL_1_67106707_en", 819739846i64),
            ("MIHOYOSDK_PROTOCOL_1_67106707_zh-cn", 4125599519i64),
            ("MIHOYOSDK_PROTOCOL_SHOW_FLAG_1_67106707_en", 3798078697i64),
            (
                "MIHOYOSDK_PROTOCOL_SHOW_FLAG_1_67106707_zh-cn",
                1805988048i64,
            ),
            ("MIHOYOSDK_USER_AGREEMENT_SHOW_FLAG_en", 991260224i64),
            ("MIHOYOSDK_USER_AGREEMENT_SHOW_FLAG_zh-cn", 466595801i64),
        ];
        for (name, expected) in expected_hashes {
            assert_eq!(
                res["hashes"][name].as_i64(),
                Some(expected),
                "PS5.1 Unity hash mismatch for {name}"
            );
        }

        assert_eq!(res["emptyCount"], 1);
        assert_eq!(
            res["protoZh"].as_str(),
            Some(r#"{"id":1,"language":"zh-cn","major":20,"minimum":0}"#)
        );
        assert_eq!(
            res["protoUidZh"].as_str(),
            Some(r#"{"id":2,"language":"zh-cn","major":20,"minimum":1}"#)
        );
        assert_eq!(
            res["showZh"].as_str(),
            Some(r#"{"language":"zh-cn","major":20,"isShow":true}"#)
        );
        assert_eq!(
            res["uaZh"].as_str(),
            Some(r#"{"isShow":true,"isUpdate":true}"#)
        );
        assert_eq!(res["protoNullTerm"], true);
        assert_eq!(
            res["updatedStale"].as_str(),
            Some(r#"{"id":1,"language":"zh-cn","major":20,"minimum":0}"#)
        );
        assert_eq!(
            res["keptEqual"].as_str(),
            Some(r#"{"id":2,"language":"zh-cn","major":20,"keep":"equal"}"#)
        );
        assert_eq!(
            res["keptNewer"].as_str(),
            Some(r#"{"language":"zh-cn","major":21,"keep":"newer"}"#)
        );
    }

    fn bytes_to_hex(bytes: &[u8]) -> String {
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    }

    #[test]
    fn pbkdf2_hmac_sha256_matches_rfc_test_vectors() {
        // RFC 7914 Section 11 / draft-josefsson-pbkdf2-test-vectors (HMAC-SHA256)
        assert_eq!(
            bytes_to_hex(&pbkdf2_hmac_sha256(b"password", b"salt", 1, 32)),
            "120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b"
        );
        assert_eq!(
            bytes_to_hex(&pbkdf2_hmac_sha256(b"password", b"salt", 2, 32)),
            "ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43"
        );
        assert_eq!(
            bytes_to_hex(&pbkdf2_hmac_sha256(b"password", b"salt", 4096, 32)),
            "c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a"
        );
        // Multi-block derived key (> 32 bytes)
        assert_eq!(
            bytes_to_hex(&pbkdf2_hmac_sha256(
                b"passwordPASSWORDpassword",
                b"saltSALTsaltSALTsaltSALTsaltSALTsalt",
                4096,
                40
            )),
            "348c89dbcbd32b2f32d814b8116e84cf2b17347ebc1800181c4e2a1fb8dd53e1c635518c7dac47e9"
        );
        // Embedded NUL bytes + truncated output
        assert_eq!(
            bytes_to_hex(&pbkdf2_hmac_sha256(b"pass\0word", b"sa\0lt", 4096, 16)),
            "89b69d0516f829893c696226650a8687"
        );
    }

    #[test]
    fn aes_256_gcm_backup_round_trip_preserves_nested_json_and_unicode() {
        let payload = serde_json::json!({
            "schema": "halcyon-backup-v1",
            "nested": {
                "nickname": "星見雅 · テスト · 🌙",
                "tags": ["genshin", "崩坏：星穹铁道", "ZZZ"],
                "counts": [0, 42, -7]
            },
            "secret": "ltoken_v2=v2_super_secret_cookie; ltuid_v2=999999"
        });
        let raw_bytes = serde_json::to_vec(&payload).unwrap();
        let passphrase = "cozy-passphrase-星!";

        let env1_json = encrypt_backup_payload(&raw_bytes, passphrase).expect("encrypt 1");
        let env2_json = encrypt_backup_payload(&raw_bytes, passphrase).expect("encrypt 2");

        assert!(is_encrypted_backup_json(&env1_json));
        assert!(!env1_json.contains("super_secret_cookie"));

        let env1: EncryptedBackupEnvelope = serde_json::from_str(&env1_json).unwrap();
        let env2: EncryptedBackupEnvelope = serde_json::from_str(&env2_json).unwrap();
        assert_eq!(env1.format, "halcyon-encrypted-backup");
        assert_eq!(env1.version, 1);
        assert_eq!(env1.kdf, "pbkdf2-hmac-sha256");
        assert_eq!(env1.iterations, 200_000);
        assert_eq!(BASE64.decode(&env1.salt_b64).unwrap().len(), 16);
        assert_eq!(BASE64.decode(&env1.nonce_b64).unwrap().len(), 12);
        assert_ne!(env1.salt_b64, env2.salt_b64, "fresh CSPRNG salt per export");
        assert_ne!(env1.nonce_b64, env2.nonce_b64, "fresh CSPRNG nonce per export");
        assert_ne!(env1.ciphertext_b64, env2.ciphertext_b64);

        let decrypted = decrypt_backup_envelope(&env1_json, passphrase).expect("decrypt");
        let restored: serde_json::Value = serde_json::from_slice(&decrypted).unwrap();
        assert_eq!(restored, payload);
    }

    #[test]
    fn encrypted_backup_wrong_passphrase_fails_cleanly() {
        let env_json = encrypt_backup_payload(br#"{"ok":true}"#, "correct-horse-battery").unwrap();
        let err = decrypt_backup_envelope(&env_json, "wrong-passphrase")
            .expect_err("wrong passphrase must fail");
        assert_eq!(err, WRONG_PASSPHRASE_OR_CORRUPT_ERR);
    }

    #[test]
    fn encrypted_backup_tampered_ciphertext_salt_or_nonce_fails_gcm_tag() {
        let env_json = encrypt_backup_payload(br#"{"secret":"value"}"#, "valid-pass-123").unwrap();
        let base_env: EncryptedBackupEnvelope = serde_json::from_str(&env_json).unwrap();

        // 1. Flip a bit in ciphertext
        let mut ct = BASE64.decode(&base_env.ciphertext_b64).unwrap();
        ct[0] ^= 0x01;
        let mut tampered_ct = base_env.clone();
        tampered_ct.ciphertext_b64 = BASE64.encode(&ct);
        let err = decrypt_backup_envelope(
            &serde_json::to_string(&tampered_ct).unwrap(),
            "valid-pass-123",
        )
        .expect_err("tampered ciphertext must fail");
        assert_eq!(err, WRONG_PASSPHRASE_OR_CORRUPT_ERR);

        // 2. Flip a bit in salt
        let mut salt = BASE64.decode(&base_env.salt_b64).unwrap();
        salt[0] ^= 0x80;
        let mut tampered_salt = base_env.clone();
        tampered_salt.salt_b64 = BASE64.encode(&salt);
        let err = decrypt_backup_envelope(
            &serde_json::to_string(&tampered_salt).unwrap(),
            "valid-pass-123",
        )
        .expect_err("tampered salt must fail");
        assert_eq!(err, WRONG_PASSPHRASE_OR_CORRUPT_ERR);

        // 3. Flip a bit in nonce
        let mut nonce = BASE64.decode(&base_env.nonce_b64).unwrap();
        nonce[0] ^= 0x40;
        let mut tampered_nonce = base_env.clone();
        tampered_nonce.nonce_b64 = BASE64.encode(&nonce);
        let err = decrypt_backup_envelope(
            &serde_json::to_string(&tampered_nonce).unwrap(),
            "valid-pass-123",
        )
        .expect_err("tampered nonce must fail");
        assert_eq!(err, WRONG_PASSPHRASE_OR_CORRUPT_ERR);

        // 4. Tamper with iterations header (bound in AAD + KDF)
        let mut tampered_iter = base_env;
        tampered_iter.iterations = 10_000;
        let err = decrypt_backup_envelope(
            &serde_json::to_string(&tampered_iter).unwrap(),
            "valid-pass-123",
        )
        .expect_err("tampered iterations must fail");
        assert_eq!(err, WRONG_PASSPHRASE_OR_CORRUPT_ERR);
    }

    #[test]
    fn encrypted_backup_rejects_short_passphrase() {
        for bad in ["1", "12345", "     ", "        ", "a b"] {
            let err = encrypt_backup_payload(b"{}", bad)
                .expect_err(&format!("passphrase {bad:?} should be rejected"));
            assert!(
                err.contains("at least 6"),
                "unexpected error message for {bad:?}: {err}"
            );
        }
        assert!(export_halcyon_backup_with_passphrase_sync(Some("short")).is_err());
    }

    #[test]
    fn is_encrypted_backup_json_distinguishes_formats() {
        assert!(is_encrypted_backup_json(
            r#"{"format":"halcyon-encrypted-backup","version":1}"#
        ));
        assert!(is_encrypted_backup_json(
            "  \n { \"format\": \"halcyon-encrypted-backup\" } \n "
        ));
        assert!(!is_encrypted_backup_json(
            r#"{"schema":"halcyon-backup-v1","routines":[]}"#
        ));
        assert!(!is_encrypted_backup_json(
            r#"{"format":"some-other-format"}"#
        ));
        assert!(!is_encrypted_backup_json("[]"));
        assert!(!is_encrypted_backup_json("not valid json"));
        assert!(!is_encrypted_backup_json(""));
    }

    #[test]
    fn encrypted_backup_export_and_import_round_trip_accounts_and_dpapi() {
        let src_dir = temp_base("enc_src");
        let dst_dir = temp_base("enc_dst");

        // Seed source dir with UI state, routines, DPAPI-sealed accounts, and non-secret account.
        let src_ui = serde_json::json!({ "theme": "light", "onboarded": true });
        fs::write(src_dir.join("ui_state.json"), src_ui.to_string()).unwrap();
        fs::write(src_dir.join("routines.json"), r#"[{"id":"r_enc"}]"#).unwrap();

        let raw_cookie = "ltoken_v2=secret_hoyo_token; ltuid_v2=42";
        let sealed_cookie = crate::security::seal_secret(raw_cookie).unwrap();
        fs::write(
            src_dir.join("hoyolab.json"),
            serde_json::json!({
                "cookie": sealed_cookie,
                "accounts": [],
                "selected_uids": {}
            })
            .to_string(),
        )
        .unwrap();

        let raw_webhook = "https://discord.com/api/webhooks/123456/secret_hook_token";
        let sealed_webhook = crate::security::seal_secret(raw_webhook).unwrap();
        fs::write(
            src_dir.join("webhook.json"),
            serde_json::json!({
                "enabled": true,
                "url": sealed_webhook
            })
            .to_string(),
        )
        .unwrap();

        // skport.json with one populated secret and empty optional session fields
        let raw_sk_token = "skport_account_token_xyz";
        let sealed_sk_token = crate::security::seal_secret(raw_sk_token).unwrap();
        fs::write(
            src_dir.join("skport.json"),
            serde_json::json!({
                "account_token": sealed_sk_token,
                "cred": "",
                "salt": ""
            })
            .to_string(),
        )
        .unwrap();

        // fgo.json (non-secret)
        fs::write(
            src_dir.join("fgo.json"),
            serde_json::json!({
                "region": "NA",
                "friend_code": "123456789"
            })
            .to_string(),
        )
        .unwrap();

        let pass = "halcyon-pass-2026";
        let (exported, was_encrypted, accounts_included) =
            export_halcyon_backup_from_dir(&src_dir, Some(pass), false).unwrap();
        assert!(was_encrypted);
        assert_eq!(accounts_included, 4);
        assert!(is_encrypted_backup_json(&exported));
        assert!(!exported.contains("secret_hoyo_token"));
        assert!(!exported.contains("secret_hook_token"));
        assert!(!exported.contains("dpapi:v1:"));

        // Verify decrypted inner payload carries portable plaintext (no DPAPI blobs).
        let decrypted_bytes = decrypt_backup_envelope(&exported, pass).unwrap();
        let decrypted_text = String::from_utf8(decrypted_bytes).unwrap();
        assert!(decrypted_text.contains(raw_cookie));
        assert!(decrypted_text.contains(raw_webhook));
        assert!(!decrypted_text.contains(crate::security::DPAPI_PREFIX));

        let dst_ui_path = dst_dir.join("ui_state.json");
        let store = UiStateStore::open_with_debounce(dst_ui_path.clone(), Duration::from_millis(50));

        // 1. Missing passphrase -> PASSPHRASE_REQUIRED, zero files written
        let missing_err =
            import_halcyon_backup_in_dir(&exported, None, &dst_dir, &dst_ui_path, Some(&store))
                .expect_err("missing passphrase must fail");
        assert!(missing_err.starts_with("PASSPHRASE_REQUIRED:"));
        assert!(!dst_dir.join("hoyolab.json").exists());

        // Legacy entry point must also surface PASSPHRASE_REQUIRED
        let legacy_err = import_halcyon_backup_with_store(exported.clone(), &store)
            .expect_err("legacy import of encrypted backup must require passphrase");
        assert!(legacy_err.starts_with("PASSPHRASE_REQUIRED:"));

        // 2. Wrong passphrase -> clear error, zero files written
        let wrong_err = import_halcyon_backup_in_dir(
            &exported,
            Some("wrong-pass-999"),
            &dst_dir,
            &dst_ui_path,
            Some(&store),
        )
        .expect_err("wrong passphrase must fail");
        assert_eq!(wrong_err, WRONG_PASSPHRASE_OR_CORRUPT_ERR);
        assert!(!dst_dir.join("hoyolab.json").exists());
        assert!(!dst_dir.join("routines.json").exists());

        // 3. Correct passphrase -> restores UI state, routines, and re-sealed accounts
        let res = import_halcyon_backup_in_dir(
            &exported,
            Some(pass),
            &dst_dir,
            &dst_ui_path,
            Some(&store),
        )
        .expect("import encrypted backup");
        assert!(res.encrypted);
        assert_eq!(res.accounts_restored, 4);
        assert_eq!(store.get().theme, ThemePreference::Light);
        assert!(store.get().onboarded);

        let restored_hoyo: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(dst_dir.join("hoyolab.json")).unwrap())
                .unwrap();
        let stored_cookie = restored_hoyo["cookie"].as_str().unwrap();
        #[cfg(windows)]
        assert!(
            stored_cookie.starts_with(crate::security::DPAPI_PREFIX),
            "restored hoyolab cookie must be DPAPI-sealed on Windows"
        );
        let (unsealed_cookie, _) = crate::security::dpapi_decrypt_or_plain(stored_cookie).unwrap();
        assert_eq!(unsealed_cookie, raw_cookie);

        let restored_webhook: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(dst_dir.join("webhook.json")).unwrap())
                .unwrap();
        let stored_hook = restored_webhook["url"].as_str().unwrap();
        #[cfg(windows)]
        assert!(stored_hook.starts_with(crate::security::DPAPI_PREFIX));
        let (unsealed_hook, _) = crate::security::dpapi_decrypt_or_plain(stored_hook).unwrap();
        assert_eq!(unsealed_hook, raw_webhook);

        let restored_sk: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(dst_dir.join("skport.json")).unwrap())
                .unwrap();
        let (unsealed_sk, _) =
            crate::security::dpapi_decrypt_or_plain(restored_sk["account_token"].as_str().unwrap())
                .unwrap();
        assert_eq!(unsealed_sk, raw_sk_token);
        assert_eq!(
            restored_sk["cred"].as_str().unwrap(),
            "",
            "empty secret fields stay empty"
        );
        assert_eq!(restored_sk["salt"].as_str().unwrap(), "");

        let restored_fgo: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(dst_dir.join("fgo.json")).unwrap()).unwrap();
        assert_eq!(restored_fgo["friend_code"], "123456789");

        // 4. Plaintext export never embeds encrypted_accounts
        let (plain_json, plain_encrypted, plain_accounts) =
            export_halcyon_backup_from_dir(&src_dir, None, false).unwrap();
        assert!(!plain_encrypted);
        assert_eq!(plain_accounts, 0);
        assert!(!is_encrypted_backup_json(&plain_json));
        assert!(!plain_json.contains("encrypted_accounts"));
        assert!(!plain_json.contains("secret_hoyo_token"));

        drop(store);
        let _ = fs::remove_dir_all(&src_dir);
        let _ = fs::remove_dir_all(&dst_dir);
    }

    #[test]
    fn encrypted_accounts_import_ignores_non_allowlisted_filenames() {
        let base = temp_base("enc_allowlist");
        let ui_path = base.join("ui_state.json");
        let bundle = serde_json::json!({
            "schema": "halcyon-backup-v1",
            "encrypted_accounts": {
                "../escape.json": { "evil": true },
                "bridge_token": { "token": "bad" },
                "fgo.json": { "region": "JP", "friend_code": "987654321" }
            }
        })
        .to_string();

        let res = import_halcyon_backup_in_dir(&bundle, None, &base, &ui_path, None).unwrap();
        assert_eq!(res.accounts_restored, 1);
        assert!(base.join("fgo.json").is_file());
        assert!(!base.join("bridge_token").exists());
        assert!(!base.parent().unwrap().join("escape.json").exists());
        let _ = fs::remove_dir_all(&base);
    }
}
