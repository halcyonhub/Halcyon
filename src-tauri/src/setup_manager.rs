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
        "Nikke" => bots
            .join("NKAS")
            .join("nkas.exe")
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

#[cfg(windows)]
fn logical_drives_mask() -> u32 {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetLogicalDrives() -> u32;
    }
    unsafe { GetLogicalDrives() }
}

/// Fast zero-disk-I/O check whether a Windows drive letter (e.g. `"D:"`) is mounted.
pub(crate) fn drive_exists(drive: &str) -> bool {
    #[cfg(windows)]
    {
        let Some(first) = drive.as_bytes().first().copied() else {
            return false;
        };
        let upper = first.to_ascii_uppercase();
        if !upper.is_ascii_uppercase() {
            return false;
        }
        let bit = (upper - b'A') as u32;
        let mask = logical_drives_mask();
        // If GetLogicalDrives() fails (returns 0), fall back to allowing probes.
        mask == 0 || (mask & (1u32 << bit)) != 0
    }
    #[cfg(not(windows))]
    {
        let _ = drive;
        true
    }
}

fn first_existing_across_drives(rel_candidates: &[&str]) -> Option<String> {
    for drive in ["C:", "D:", "E:", "F:", "G:"] {
        if !drive_exists(drive) {
            continue;
        }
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
    if let Some(found) = first_existing_across_drives(FGO_EMULATOR_CANDIDATES) {
        return Some(found);
    }

    // Fallback: inspect MaaFgo's mxu-MaaFgo.json ADB path if installed in a custom directory
    let mxu_path = bots_dir()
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
pub const STARTER_RUNNER_VERSION: u32 = 3;

/// Starter `run_gacha_dailies.ps1` template using `$PSScriptRoot` so any custom install folder
/// (`C:\Halcyon`, `D:\Halcyon`, etc.) works out of the box with hidden bot windows.
/// Must remain 100% pure ASCII so Windows PowerShell 5.1 parses it identically without a UTF-8 BOM.
pub const STARTER_RUNNER_SCRIPT: &str = r#"<#
.SYNOPSIS
    Halcyon modular gacha daily automation runner.
#>
# HALCYON-RUNNER-VERSION: 3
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
    private static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);

    public static void HideBotWindows(int rootPid, string[] extraBotExes, string[] excludedExes)
    {
        IntPtr snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if (snap == IntPtr.Zero || snap == new IntPtr(-1)) return;
        HashSet<string> extraSet = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (extraBotExes != null) foreach (string s in extraBotExes) if (!string.IsNullOrWhiteSpace(s)) extraSet.Add(s.Trim());
        HashSet<string> excludedSet = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (excludedExes != null) foreach (string s in excludedExes) if (!string.IsNullOrWhiteSpace(s)) excludedSet.Add(s.Trim());
        Dictionary<uint, List<uint>> children = new Dictionary<uint, List<uint>>();
        Dictionary<uint, string> exeByPid = new Dictionary<uint, string>();
        HashSet<uint> targetPids = new HashSet<uint>();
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
        EnumWindows(delegate (IntPtr hWnd, IntPtr lParam) {
            if (!IsWindowVisible(hWnd)) return true;
            uint winPid = 0;
            GetWindowThreadProcessId(hWnd, out winPid);
            if (winPid != 0 && targetPids.Contains(winPid)) ShowWindowAsync(hWnd, SW_HIDE);
            return true;
        }, IntPtr.Zero);
    }
}
"@
    try { Add-Type -TypeDefinition $hiderSource -ErrorAction Stop | Out-Null } catch {}
}

$NeverHideProcs = @(
    "GenshinImpact.exe", "YuanShen.exe", "StarRail.exe", "ZenlessZoneZero.exe", "BH3.exe",
    "Arknights.exe", "Arknights_EN_Gamelauncher.exe", "Endfield.exe",
    "nikke.exe", "nikke_launcher.exe", "tbs_browser.exe",
    "Client-Win64-Shipping.exe", "Wuthering Waves.exe", "Morimens.exe",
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

$Games = [ordered]@{
    GenshinImpact = @{
        Enabled        = $true
        DisplayName    = "Genshin Impact"
        BotExe         = Get-BotPath "GenshinImpact" "BetterGI\BetterGI\BetterGI.exe"
        BotArgs        = @("startOneDragon")
        TimeoutMinutes = 60
        PostWaitSec    = 5
        CleanupProcs   = @("GenshinImpact", "BetterGI")
    }
    StarRail = @{
        Enabled        = $true
        DisplayName    = "Honkai: Star Rail"
        BotExe         = Get-BotPath "StarRail" "run_hsr_dailies.cmd"
        BotArgs        = @()
        TimeoutMinutes = 25
        PostWaitSec    = 5
        CleanupProcs   = @("StarRail", "March7th Assistant", "m7a")
    }
    ZenlessZoneZero = @{
        Enabled        = $true
        DisplayName    = "Zenless Zone Zero"
        BotExe         = Get-BotPath "ZenlessZoneZero" "run_zzz_onedragon.cmd"
        BotArgs        = @()
        TimeoutMinutes = 25
        PostWaitSec    = 5
        CleanupProcs   = @("ZenlessZoneZero", "OneDragon-RuntimeLauncher")
    }
    Arknights = @{
        Enabled        = $false
        DisplayName    = "Arknights"
        BotExe         = Get-BotPath "Arknights" "MAA\MAA.exe"
        BotArgs        = @()
        TimeoutMinutes = 35
        PostWaitSec    = 5
        CleanupProcs   = @("Arknights", "MAA", "HD-Player", "MuMuPlayer", "MuMuNxMain", "MuMuNxDevice", "dnplayer")
    }
    Endfield = @{
        Enabled        = $false
        DisplayName    = "Arknights: Endfield"
        BotExe         = Get-BotPath "Endfield" "MaaEnd\MaaEnd.exe"
        BotArgs        = @()
        TimeoutMinutes = 35
        PostWaitSec    = 5
        CleanupProcs   = @("Endfield", "MaaEnd")
    }
    Nikke = @{
        Enabled        = $false
        DisplayName    = "Goddess of Victory: NIKKE"
        BotExe         = Get-BotPath "Nikke" "NKAS\nkas.exe"
        BotArgs        = @()
        TimeoutMinutes = 35
        PostWaitSec    = 5
        CleanupProcs   = @("nikke", "nikke_launcher", "nkas")
    }
    FateGrandOrder = @{
        Enabled        = $false
        DisplayName    = "Fate/Grand Order"
        BotExe         = Get-BotPath "FateGrandOrder" "MaaFgo\MaaFgo.exe"
        BotArgs        = @("--autostart", "--instance", "Halcyon", "--quit-after-run")
        TimeoutMinutes = 35
        PostWaitSec    = 5
        CleanupProcs   = @("MaaFgo", "mxu", "HD-Player", "MuMuPlayer", "MuMuNxMain", "MuMuNxDevice", "dnplayer")
    }
}

$GlobalCleanupProcs = @(
    "GenshinImpact", "StarRail", "ZenlessZoneZero", "Arknights", "Endfield",
    "MaaEnd", "MaaFgo", "mxu", "nikke", "nikke_launcher", "nkas",
    "MAA", "BetterGI", "March7th Assistant", "m7a", "OneDragon-RuntimeLauncher",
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
    $stopped = Stop-TargetProcesses $GlobalCleanupProcs
    $result = [ordered]@{ mode = "cleanup"; timestamp = (Get-Date).ToString("o"); stopped = $stopped; count = $stopped.Count; exit_code = 0 }
    Write-Output ($result | ConvertTo-Json -Depth 4)
    exit 0
}

$targets = @()
if ($Game -ieq "All") {
    foreach ($k in $Games.Keys) {
        if ($Games[$k].Enabled -and (Test-Path -LiteralPath $Games[$k].BotExe)) { $targets += $k }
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

function Test-BetterGiZeroTasksInLog([string]$BotExePath, [datetime]$StartedAt) {
    try {
        $logDir = Join-Path (Split-Path -Parent $BotExePath) "log"
        if (-not (Test-Path -LiteralPath $logDir)) { return $false }
        $latestLog = Get-ChildItem -LiteralPath $logDir -Filter "*.log" -File -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if (-not $latestLog -or $latestLog.LastWriteTime -lt $StartedAt.AddSeconds(-2)) { return $false }
        $tail = (Get-Content -LiteralPath $latestLog.FullName -Tail 25 -Encoding UTF8 -ErrorAction SilentlyContinue) -join "`n"
        $noConfigMarker = (-join ([char[]]@(0x6CA1, 0x6709, 0x914D, 0x7F6E, 0x002C, 0x9000, 0x51FA, 0x6267, 0x884C, 0x0021)))
        $zeroTasksPrefix = (-join ([char[]]@(0x542F, 0x7528, 0x4EFB, 0x52A1, 0x603B, 0x6570, 0x91CF)))
        return ($tail.Contains($noConfigMarker) -or ($tail -match ([regex]::Escape($zeroTasksPrefix) + ":\s*0")))
    } catch {
        return $false
    }
}

$results = @()
$overallExit = 0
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
        try {
            # Clear stale bot instances before launching so single-instance bots (e.g. BetterGI, MAA)
            # cannot hand off via IPC to an already-open window and exit 0 immediately.
            $botProcNames = Get-BotProcessNames $key
            if (-not $SkipCleanup -and $botProcNames.Count -gt 0) {
                $null = Stop-TargetProcesses $botProcNames
                Start-Sleep -Milliseconds 350
            }

            $startParams = @{ FilePath = $exeToRun; WorkingDirectory = (Split-Path -Parent $exeToRun); PassThru = $true }
            if ($cfg.BotArgs -and $cfg.BotArgs.Count -gt 0) { $startParams.ArgumentList = $cfg.BotArgs }
            if ($ShouldHideBotWindows) { $startParams.WindowStyle = 'Hidden' }
            $proc = Start-Process @startParams
            $timeoutMs = [int]($cfg.TimeoutMinutes * 60 * 1000)
            $extraBotExes = if ($BotExeNamesByGame.ContainsKey($key)) { [string[]]$BotExeNamesByGame[$key] } else { [string[]]@() }
            $canHide = $ShouldHideBotWindows -and ([System.Management.Automation.PSTypeName]'HalcyonBotWindowHider').Type
            $sw = [System.Diagnostics.Stopwatch]::StartNew()
            $exited = $false
            if ($canHide) {
                while ($sw.ElapsedMilliseconds -lt $timeoutMs) {
                    try { [HalcyonBotWindowHider]::HideBotWindows($proc.Id, $extraBotExes, $NeverHideProcs) } catch {}
                    $sliceMs = if ($sw.ElapsedMilliseconds -lt 12000) { 60 } else { 220 }
                    if ($proc.WaitForExit($sliceMs)) { $exited = $true; break }
                }
            } else {
                $exited = $proc.WaitForExit($timeoutMs)
            }

            # If the initial PID exited quickly with code 0 (e.g. UAC relaunch or launcher stub handoff),
            # follow any live child/handoff bot processes matching this game until they finish.
            if ($exited -and $proc.ExitCode -eq 0 -and $sw.ElapsedMilliseconds -lt 10000 -and $botProcNames.Count -gt 0) {
                Start-Sleep -Milliseconds 1500
                $handoffProcs = @(Get-Process -Name $botProcNames -ErrorAction SilentlyContinue)
                if ($handoffProcs.Count -gt 0) {
                    $exited = $false
                    while ($sw.ElapsedMilliseconds -lt $timeoutMs) {
                        if ($canHide) {
                            try { [HalcyonBotWindowHider]::HideBotWindows(0, $extraBotExes, $NeverHideProcs) } catch {}
                        }
                        $alive = @(Get-Process -Name $botProcNames -ErrorAction SilentlyContinue)
                        if ($alive.Count -eq 0) { $exited = $true; break }
                        Start-Sleep -Milliseconds 250
                    }
                }
            }

            if (-not $exited) {
                $status = "timeout"; $exitCode = 124; $errorMsg = "Timed out after $($cfg.TimeoutMinutes) minutes."; $overallExit = 1
                try { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } catch {}
            } else {
                $exitCode = $proc.ExitCode
                if ($exitCode -ne 0) { $status = "bot_nonzero_exit"; $errorMsg = "Process exited with code $exitCode."; $overallExit = 1 }
            }

            if ($status -eq "success" -and $key -eq "GenshinImpact" -and $sw.ElapsedMilliseconds -lt 15000) {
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
                $screenshotPath = Save-DesktopScreenshot $shotFile $latestFile
            }
        } catch {
            $status = "error"; $exitCode = 1; $errorMsg = $_.Exception.Message; $overallExit = 1
        } finally {
            if (-not $SkipCleanup -and $cfg.CleanupProcs) { $stoppedProcs = Stop-TargetProcesses $cfg.CleanupProcs }
        }
    }
    $results += [ordered]@{
        game = $key; display_name = $cfg.DisplayName; status = $status; exit_code = $exitCode
        duration_sec = [math]::Round(((Get-Date) - $startedAt).TotalSeconds, 1)
        screenshot_path = $screenshotPath; cleaned_procs = $stoppedProcs; error = $errorMsg
    }
}

$report = [ordered]@{ mode = "dailies"; timestamp = (Get-Date).ToString("o"); exit_code = $overallExit; results = $results }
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
        existing_contents.contains("Halcyon modular gacha daily automation runner.");
    if !is_halcyon_starter {
        return false;
    }
    let current_marker = format!("# HALCYON-RUNNER-VERSION: {STARTER_RUNNER_VERSION}");
    !existing_contents.contains(&current_marker)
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
            let json_label = to_wide("Halcyon backup (*.json)");
            let json_spec = to_wide("*.json");
            let all_label = to_wide("All files (*.*)");
            let all_spec = to_wide("*.*");
            let filters = [
                ComDlgFilterSpec {
                    psz_name: json_label.as_ptr(),
                    psz_spec: json_spec.as_ptr(),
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
            let w_ext = to_wide("json");
            let set_default_ext: unsafe extern "system" fn(*mut c_void, *const u16) -> i32 =
                std::mem::transmute(vtable_fn(dialog, 22));
            let _ = set_default_ext(dialog, w_ext.as_ptr());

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
                r"Halcyon\bots\BetterGI\BetterGI\BetterGI.exe",
                r"Halcyon\bots\BetterGI\BetterGI.exe",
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
                r"Halcyon\bots\run_hsr_dailies.cmd",
                r"Halcyon\bots\March7thAssistant\March7thAssistant_full\March7th Assistant.exe",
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
            &[r"Halcyon\bots\NKAS\nkas.exe", r"Automation\bots\NKAS\nkas.exe"],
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
                let _ = crate::bot_config::ensure_bettergi_one_dragon_defaults(&bgi_dir);
            }
            res
        }
        "bot_march7th" => {
            let _ = fs::create_dir_all(bots_dir().join("March7thAssistant").join("March7thAssistant_full"));
            crate::runner::update_bot_silent_pub("StarRail".to_string(), None, Some("bot_march7th"), ev_ref)
        }
        "bot_maaend" => {
            let _ = fs::create_dir_all(bots_dir().join("MaaEnd"));
            crate::runner::update_bot_silent_pub("Endfield".to_string(), None, Some("bot_maaend"), ev_ref)
        }
        "bot_maa" => {
            let _ = fs::create_dir_all(bots_dir().join("MAA"));
            crate::runner::update_bot_silent_pub("Arknights".to_string(), None, Some("bot_maa"), ev_ref)
        }
        "bot_nkas" => {
            let _ = fs::create_dir_all(bots_dir().join("NKAS"));
            crate::runner::update_bot_silent_pub("Nikke".to_string(), None, Some("bot_nkas"), ev_ref)
        }
        "bot_maafgo" => {
            let _ = fs::create_dir_all(bots_dir().join("MaaFgo"));
            crate::runner::update_bot_silent_pub("FateGrandOrder".to_string(), None, Some("bot_maafgo"), ev_ref)
        }
        "bot_onedragon" => {
            let _ = fs::create_dir_all(bots_dir().join("OneDragon-Env"));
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
        let initial_dir = std::env::var("USERPROFILE")
            .ok()
            .map(|p| PathBuf::from(p).join("Documents"))
            .filter(|p| p.is_dir())
            .unwrap_or_else(automation_root_dir)
            .to_string_lossy()
            .to_string();

        let chosen = std::thread::spawn(move || {
            win_folder_dialog::pick_save_file(
                "Export Halcyon backup",
                &file_name,
                &initial_dir,
                owner_hwnd,
            )
        })
        .join()
        .map_err(|_| "Save file dialog thread panicked".to_string())??;

        let Some(dest) = chosen else {
            return Ok(None);
        };
        if let Some(parent) = Path::new(&dest).parent() {
            let _ = fs::create_dir_all(parent);
        }
        fs::write(&dest, json.as_bytes())
            .map_err(|e| format!("Could not write backup to {dest}: {e}"))?;
        Ok(Some(dest))
    }
    #[cfg(not(windows))]
    {
        let _ = (default_filename, owner_hwnd);
        Err("Native save dialog is only supported on Windows.".to_string())
    }
}

/// Import a `halcyon-backup-v1` JSON bundle (the file's text, as sent by the frontend).
///
/// Writes `ui_state.json` straight to disk. A running app should call
/// [`import_halcyon_backup_with_store`] instead, or its live `UiStateStore` will overwrite the
/// restored preferences with its stale in-memory copy on the next save.
pub fn import_halcyon_backup_sync(json_str: String) -> Result<String, String> {
    import_halcyon_backup_inner(&json_str, None)
}

/// Import a `halcyon-backup-v1` JSON bundle, applying the preferences section through the live
/// `UiStateStore` (synchronous write-through) so memory and `ui_state.json` stay coherent.
pub fn import_halcyon_backup_with_store(
    json_str: String,
    ui_state: &crate::ui_state::UiStateStore,
) -> Result<String, String> {
    import_halcyon_backup_inner(&json_str, Some(ui_state))
}

fn halcyon_appdata_dir() -> PathBuf {
    std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(r"C:\Automation"))
        .join("Halcyon")
}

/// Sections of a backup bundle, fully parsed and validated before anything is written.
struct BackupSections {
    paths: Option<PathsConfig>,
    ui: Option<crate::ui_state::UiState>,
    routines: Option<(Vec<u8>, usize)>,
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
    if paths.is_none() && ui.is_none() && routines.is_none() {
        return Err("Backup file did not contain any restorable sections.".to_string());
    }
    Ok(BackupSections { paths, ui, routines })
}

/// Write validated preferences and routines under `base`, the preferences either through the
/// live store or atomically to `ui_state_file`. Returns the restored-section labels.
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
    Ok(restored)
}

fn import_halcyon_backup_inner(
    json_str: &str,
    store: Option<&crate::ui_state::UiStateStore>,
) -> Result<String, String> {
    // Validate every section first so a bad section never leaves a half-restored config.
    let sections = parse_backup_sections(json_str)?;
    let base = halcyon_appdata_dir();
    fs::create_dir_all(&base)
        .map_err(|e| format!("Could not prepare Halcyon config folder: {e}"))?;
    let ui_state_file = store
        .map(|s| s.path().to_path_buf())
        .unwrap_or_else(crate::ui_state::ui_state_path);
    let restored = apply_backup_sections(sections, &base, &ui_state_file, store)?;
    Ok(format!("Restored {}.", restored.join(", ")))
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
    fn runner_script_upgrade_respects_version_and_custom_opt_out() {
        let legacy_starter = "<#\n.SYNOPSIS\n    Halcyon modular gacha daily automation runner.\n#>\nWrite-Host 'old'";
        assert!(should_upgrade_runner_script(legacy_starter));
        assert!(!should_upgrade_runner_script(STARTER_RUNNER_SCRIPT));

        let custom_opt_out = format!("# HALCYON-CUSTOM\n{legacy_starter}");
        assert!(!should_upgrade_runner_script(&custom_opt_out));

        let foreign_script = "Write-Host 'custom user script'";
        assert!(!should_upgrade_runner_script(foreign_script));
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
}
