use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::thread;
use std::time::Duration;

use crate::events::{ActivityProgressEvent, EventSink};
use crate::runner::{hidden_cmd, ps_single_quoted, HALCYON_DISPLAY_VERSION};
use crate::setup_manager::{
    self, ensure_workspace_scaffold, load_paths_config_sync, normalize_dir_str,
    DEFAULT_WORKSPACE_ROOT, LEGACY_WORKSPACE_ROOT,
};
use crate::startup::CliOptions;

const UNINSTALL_REG_PATH: &str = r"HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Halcyon";

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstallStatus {
    pub is_installer_launch: bool,
    pub is_uninstall_launch: bool,
    pub is_dev_build: bool,
    pub current_exe: String,
    pub current_version: String,
    pub installed_exe: Option<String>,
    pub installed_dir: Option<String>,
    pub installed_version: Option<String>,
    pub existing_install_detected: bool,
    pub default_install_dir: String,
    pub legacy_detected: bool,
    pub legacy_app_dir: Option<String>,
    pub legacy_workspace_dir: Option<String>,
    pub current_workspace_root: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstallRequest {
    pub install_dir: String,
    #[serde(default = "default_true")]
    pub create_start_menu: bool,
    #[serde(default = "default_true")]
    pub create_desktop_shortcut: bool,
    #[serde(default)]
    pub migrate_legacy_workspace: bool,
    #[serde(default = "default_true")]
    pub cleanup_legacy_app: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstallResult {
    pub installed_exe: String,
    pub install_dir: String,
    pub migrated_workspace: bool,
    pub cleaned_legacy_app: bool,
    pub needs_handoff: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UninstallRequest {
    #[serde(default)]
    pub remove_workspace_data: bool,
    #[serde(default)]
    pub remove_app_data: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MigrationResult {
    pub from_dir: String,
    pub to_dir: String,
    pub moved_entries: Vec<String>,
    pub updated_tasks: Vec<String>,
    pub cleaned_legacy_app: bool,
    pub message: String,
}

fn paths_equal_ci(a: &Path, b: &Path) -> bool {
    normalize_dir_str(&a.to_string_lossy()).eq_ignore_ascii_case(&normalize_dir_str(&b.to_string_lossy()))
}

fn legacy_nsis_app_dir() -> Option<PathBuf> {
    let local = std::env::var("LOCALAPPDATA").ok()?;
    let dir = PathBuf::from(local).join("Halcyon");
    if dir.join("halcyon.exe").is_file() || dir.join("Halcyon.exe").is_file() {
        Some(dir)
    } else {
        None
    }
}

/* ===========================
   POWERSHELL SCRIPT BUILDERS
   Every path or value spliced into a script goes through `ps_single_quoted`, which doubles
   all five single-quote characters PowerShell recognises (' ‘ ’ ‚ ‛) — a profile folder
   such as `C:\Users\O’Brien` would otherwise close a hand-escaped `'…'` literal early.
   Composite values (`"<exe>" --uninstall`, `<exe>,0`) are built first and quoted once.
   These scripts run through `-Command` (a UTF-16 command line), so no `.ps1` / BOM is needed.
=========================== */

#[cfg_attr(not(windows), allow(dead_code))]
fn registry_install_info_script() -> String {
    let reg = ps_single_quoted(UNINSTALL_REG_PATH);
    format!(
        r#"$p = {reg}; if (Test-Path -LiteralPath $p) {{ $k = Get-ItemProperty -LiteralPath $p -ErrorAction SilentlyContinue; Write-Output ($k.InstallLocation + '|' + $k.DisplayVersion) }}"#
    )
}

/// Script creating the Start Menu and/or Desktop shortcut, or `None` when neither is wanted.
#[cfg_attr(not(windows), allow(dead_code))]
fn shortcuts_script(target_exe: &Path, start_menu: bool, desktop: bool) -> Option<String> {
    if !start_menu && !desktop {
        return None;
    }
    let exe = target_exe.to_string_lossy();
    let dir = target_exe
        .parent()
        .unwrap_or(Path::new(DEFAULT_WORKSPACE_ROOT))
        .to_string_lossy();
    let exe_lit = ps_single_quoted(&exe);
    let dir_lit = ps_single_quoted(&dir);
    let icon_lit = ps_single_quoted(&format!("{exe},0"));

    let mut lines = vec![
        "$ErrorActionPreference = 'Stop'".to_string(),
        "$ws = New-Object -ComObject WScript.Shell".to_string(),
    ];
    let mut push_shortcut = |lnk_path_expr: &str| {
        lines.push(format!(
            r#"$lnk = {lnk_path_expr}
$sc = $ws.CreateShortcut($lnk)
$sc.TargetPath = {exe_lit}
$sc.WorkingDirectory = {dir_lit}
$sc.IconLocation = {icon_lit}
$sc.Description = 'Halcyon — Gacha Daily Automation Hub'
$sc.Save()"#
        ));
    };
    if start_menu {
        push_shortcut(r"Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Halcyon.lnk'");
    }
    if desktop {
        push_shortcut(r"Join-Path ([Environment]::GetFolderPath('Desktop')) 'Halcyon.lnk'");
    }
    Some(lines.join("\n"))
}

/// Script writing the HKCU "Installed Apps" (Uninstall) registry entry.
#[cfg_attr(not(windows), allow(dead_code))]
fn uninstall_entry_script(target_exe: &Path, install_dir: &Path, version: &str, size_kb: u32) -> String {
    let exe = target_exe.to_string_lossy();
    let reg = ps_single_quoted(UNINSTALL_REG_PATH);
    let ver = ps_single_quoted(version);
    let dir = ps_single_quoted(&install_dir.to_string_lossy());
    let icon = ps_single_quoted(&format!("{exe},0"));
    let uninstall = ps_single_quoted(&format!("\"{exe}\" --uninstall"));
    let quiet_uninstall = ps_single_quoted(&format!("\"{exe}\" --uninstall --quiet"));
    format!(
        r#"$ErrorActionPreference = 'Stop'
$regPath = {reg}
New-Item -Path $regPath -Force | Out-Null
Set-ItemProperty -LiteralPath $regPath -Name 'DisplayName' -Value 'Halcyon' -Type String
Set-ItemProperty -LiteralPath $regPath -Name 'DisplayVersion' -Value {ver} -Type String
Set-ItemProperty -LiteralPath $regPath -Name 'Publisher' -Value 'Halcyon' -Type String
Set-ItemProperty -LiteralPath $regPath -Name 'InstallLocation' -Value {dir} -Type String
Set-ItemProperty -LiteralPath $regPath -Name 'DisplayIcon' -Value {icon} -Type String
Set-ItemProperty -LiteralPath $regPath -Name 'UninstallString' -Value {uninstall} -Type String
Set-ItemProperty -LiteralPath $regPath -Name 'QuietUninstallString' -Value {quiet_uninstall} -Type String
Set-ItemProperty -LiteralPath $regPath -Name 'URLInfoAbout' -Value 'https://github.com/halcyonhub/Halcyon' -Type String
Set-ItemProperty -LiteralPath $regPath -Name 'NoModify' -Value 1 -Type DWord
Set-ItemProperty -LiteralPath $regPath -Name 'NoRepair' -Value 1 -Type DWord
Set-ItemProperty -LiteralPath $regPath -Name 'EstimatedSize' -Value {size_kb} -Type DWord
"#
    )
}

/// Script re-pointing Halcyon's existing scheduled tasks at `installed_exe` / `workspace_dir`;
/// prints the name of every task it updated, one per line.
#[cfg_attr(not(windows), allow(dead_code))]
fn scheduled_tasks_update_script(installed_exe: &Path, workspace_dir: &Path) -> String {
    let exe = ps_single_quoted(&installed_exe.to_string_lossy());
    let root = ps_single_quoted(&normalize_dir_str(&workspace_dir.to_string_lossy()));
    let runner = workspace_dir.join("run_gacha_dailies.ps1");
    let daily_args = ps_single_quoted(&format!(
        "-NoProfile -ExecutionPolicy Bypass -File \"{}\" -Game All",
        runner.to_string_lossy()
    ));
    format!(
        r#"$ErrorActionPreference = 'SilentlyContinue'
$updated = @()
$tAuto = Get-ScheduledTask -TaskName 'HalcyonAutostart' -ErrorAction SilentlyContinue
if ($tAuto) {{
    $act = New-ScheduledTaskAction -Execute {exe} -Argument '--minimized'
    Set-ScheduledTask -TaskName 'HalcyonAutostart' -Action $act | Out-Null
    if ($?) {{ $updated += 'HalcyonAutostart' }}
}}
$tDaily = Get-ScheduledTask -TaskName 'HalcyonGachaDailies' -ErrorAction SilentlyContinue
if ($tDaily) {{
    $dailyExistingArgs = $tDaily.Actions[0].Arguments
    if ($dailyExistingArgs -and $dailyExistingArgs -like '*--run-routine*') {{
        $act = New-ScheduledTaskAction -Execute {exe} -Argument $dailyExistingArgs -WorkingDirectory {root}
    }} else {{
        $pwsh = if (Get-Command pwsh.exe -ErrorAction SilentlyContinue) {{ 'pwsh.exe' }} else {{ 'powershell.exe' }}
        $act = New-ScheduledTaskAction -Execute $pwsh -Argument {daily_args} -WorkingDirectory {root}
    }}
    Set-ScheduledTask -TaskName 'HalcyonGachaDailies' -Action $act | Out-Null
    if ($?) {{ $updated += 'HalcyonGachaDailies' }}
}}
Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object {{ $_.TaskName -like 'HalcyonRoutine_*' }} | ForEach-Object {{
    $args = $_.Actions[0].Arguments
    if ($args) {{
        $act = New-ScheduledTaskAction -Execute {exe} -Argument $args
        Set-ScheduledTask -TaskName $_.TaskName -Action $act | Out-Null
        if ($?) {{ $updated += $_.TaskName }}
    }}
}}
$updated -join "`n"
"#
    )
}

/// Fixed root-level Task Scheduler names created by Halcyon (and legacy Hermes).
#[cfg_attr(not(windows), allow(dead_code))]
const HALCYON_FIXED_TASKS: &[&str] = &[
    "HalcyonAutostart",
    "HalcyonGachaDailies",
    "HermesGachaDailies",
];

#[cfg_attr(not(windows), allow(dead_code))]
fn is_halcyon_scheduled_task_name(name: &str) -> bool {
    HALCYON_FIXED_TASKS
        .iter()
        .any(|t| t.eq_ignore_ascii_case(name))
        || name
            .get(..15)
            .is_some_and(|prefix| prefix.eq_ignore_ascii_case("HalcyonRoutine_"))
}

/// Extract unique root-level Halcyon task names from `schtasks.exe /Query /FO CSV /NH` output.
#[cfg_attr(not(windows), allow(dead_code))]
fn parse_halcyon_tasks_from_schtasks_csv(csv: &str) -> Vec<String> {
    let mut found = Vec::new();
    for line in csv.lines() {
        let trimmed = line.trim();
        let Some(rest) = trimmed.strip_prefix('"') else {
            continue;
        };
        let Some(end) = rest.find('"') else {
            continue;
        };
        let raw_path = &rest[..end];
        let Some(name) = raw_path.strip_prefix('\\') else {
            continue;
        };
        // Halcyon only registers tasks in the root folder (`\TaskName`, no nested `\`).
        if name.contains('\\') || !is_halcyon_scheduled_task_name(name) {
            continue;
        }
        if !found
            .iter()
            .any(|existing: &String| existing.eq_ignore_ascii_case(name))
        {
            found.push(name.to_string());
        }
    }
    found
}

/// Remove Halcyon's scheduled tasks during uninstall without unnecessary UAC prompts:
/// skip immediately if none exist, try native `schtasks.exe /Delete` first, and only
/// escalate via `run_elevated_powershell` if elevated (`-RunLevel Highest`) tasks remain.
#[cfg(windows)]
fn remove_halcyon_scheduled_tasks() {
    let mut tasks = hidden_cmd("schtasks.exe")
        .args(["/Query", "/FO", "CSV", "/NH"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| parse_halcyon_tasks_from_schtasks_csv(&String::from_utf8_lossy(&o.stdout)))
        .unwrap_or_default();

    for &fixed in HALCYON_FIXED_TASKS {
        if !tasks.iter().any(|t| t.eq_ignore_ascii_case(fixed))
            && crate::bot_config::schtasks_task_exists(fixed)
        {
            tasks.push(fixed.to_string());
        }
    }

    if tasks.is_empty() {
        return;
    }

    let mut remaining = Vec::new();
    for name in tasks {
        if crate::bot_config::schtasks_delete_task(&name).is_err() {
            remaining.push(name);
        }
    }

    if remaining.is_empty() {
        return;
    }

    let script = r#"$ErrorActionPreference = 'SilentlyContinue'
foreach ($t in @('HalcyonAutostart', 'HalcyonGachaDailies', 'HermesGachaDailies')) {
    $existing = Get-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue
    if ($existing) {
        Unregister-ScheduledTask -TaskName $t -Confirm:$false -ErrorAction SilentlyContinue
    }
}
Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object { $_.TaskName -like 'HalcyonRoutine_*' } | ForEach-Object {
    Unregister-ScheduledTask -TaskName $_.TaskName -Confirm:$false -ErrorAction SilentlyContinue
}
"#;
    let _ = crate::bot_config::run_elevated_powershell(
        script,
        "halcyon_uninstall_tasks",
        "Administrator approval was cancelled. Some elevated Halcyon scheduled tasks may remain.",
    );
}

/// Script removing Halcyon's per-user shortcuts, Run key and Uninstall entry.
#[cfg_attr(not(windows), allow(dead_code))]
fn uninstall_registrations_script() -> String {
    let reg = ps_single_quoted(UNINSTALL_REG_PATH);
    format!(
        r#"$ErrorActionPreference = 'SilentlyContinue'
Remove-Item -LiteralPath (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Halcyon.lnk') -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Halcyon.lnk') -Force -ErrorAction SilentlyContinue
Remove-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'Halcyon' -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath {reg} -Recurse -Force -ErrorAction SilentlyContinue
"#
    )
}

/// Inputs of the detached post-exit cleanup run by the uninstaller.
#[cfg_attr(not(windows), allow(dead_code))]
struct DeferredCleanup<'a> {
    wait_pid: u32,
    target_exe: &'a Path,
    install_dir: &'a Path,
    current_exe: Option<&'a Path>,
    legacy_dir: Option<&'a Path>,
    remove_workspace_data: bool,
    remove_app_data: bool,
}

/// Script that waits for `wait_pid` to exit, then deletes the app files (and, if asked, the
/// workspace and app data). Each path is bound once to a variable; an empty value skips its step.
#[cfg_attr(not(windows), allow(dead_code))]
fn deferred_cleanup_script(c: &DeferredCleanup<'_>) -> String {
    let lit = |p: Option<&Path>| ps_single_quoted(&p.map(|p| p.to_string_lossy()).unwrap_or_default());
    let exe = lit(Some(c.target_exe));
    let cur = lit(c.current_exe);
    let legacy = lit(c.legacy_dir);
    let dir = lit(Some(c.install_dir));
    let pid = c.wait_pid;
    let remove_ws = if c.remove_workspace_data { "$true" } else { "$false" };
    let remove_app = if c.remove_app_data { "$true" } else { "$false" };
    format!(
        r#"$ErrorActionPreference = 'SilentlyContinue'
$exe = {exe}
$cur = {cur}
$legacy = {legacy}
$dir = {dir}
for ($i = 0; $i -lt 30; $i++) {{
    if (-not (Get-Process -Id {pid} -ErrorAction SilentlyContinue)) {{ break }}
    Start-Sleep -Milliseconds 200
}}
Start-Sleep -Milliseconds 350
if ($exe -and (Test-Path -LiteralPath $exe)) {{ Remove-Item -LiteralPath $exe -Force }}
if ($cur -and $cur -ne $exe -and (Test-Path -LiteralPath $cur)) {{ Remove-Item -LiteralPath $cur -Force }}
if ($legacy -and (Test-Path -LiteralPath $legacy)) {{ Remove-Item -LiteralPath $legacy -Recurse -Force }}
if ({remove_ws} -and $dir -and (Test-Path -LiteralPath $dir)) {{
    Remove-Item -LiteralPath $dir -Recurse -Force
}} elseif ($dir -and (Test-Path -LiteralPath $dir)) {{
    $rem = Get-ChildItem -LiteralPath $dir -Force -ErrorAction SilentlyContinue
    if (-not $rem -or $rem.Count -eq 0) {{ Remove-Item -LiteralPath $dir -Force }}
}}
if ({remove_app}) {{
    $wv = Join-Path $env:LOCALAPPDATA 'com.halcyon.app'
    if (Test-Path -LiteralPath $wv) {{ Remove-Item -LiteralPath $wv -Recurse -Force }}
    $ad = Join-Path $env:APPDATA 'Halcyon'
    if (Test-Path -LiteralPath $ad) {{ Remove-Item -LiteralPath $ad -Recurse -Force }}
}}
"#
    )
}

#[cfg_attr(not(windows), allow(dead_code))]
fn elevated_relaunch_script(exe: &Path) -> String {
    format!(
        "Start-Process -FilePath {} -Verb RunAs",
        ps_single_quoted(&exe.to_string_lossy())
    )
}

#[cfg_attr(not(windows), allow(dead_code))]
fn elevated_relaunch_with_wait_script(exe: &Path, wait_pid: u32) -> String {
    format!(
        "{} -ArgumentList @('--post-install-wait', '{}')",
        elevated_relaunch_script(exe),
        wait_pid
    )
}

fn read_registry_install_info() -> (Option<String>, Option<String>) {
    #[cfg(windows)]
    {
        let ps = registry_install_info_script();
        if let Ok(out) = hidden_cmd("powershell.exe")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps])
            .output()
        {
            if out.status.success() {
                let raw = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if let Some((loc, ver)) = raw.split_once('|') {
                    let loc = normalize_dir_str(loc);
                    let ver = ver.trim().to_string();
                    return (
                        if loc.is_empty() { None } else { Some(loc) },
                        if ver.is_empty() { None } else { Some(ver) },
                    );
                }
            }
        }
    }
    (None, None)
}

fn find_exe_in_dir(dir: &Path) -> Option<PathBuf> {
    for name in ["Halcyon.exe", "halcyon.exe"] {
        let p = dir.join(name);
        if p.is_file() {
            return Some(p);
        }
    }
    None
}

fn detect_installed_location() -> (Option<PathBuf>, Option<PathBuf>, Option<String>) {
    let (reg_dir, reg_ver) = read_registry_install_info();
    if let Some(ref loc) = reg_dir {
        let dir = PathBuf::from(loc);
        if let Some(exe) = find_exe_in_dir(&dir) {
            return (Some(exe), Some(dir), reg_ver);
        }
    }

    // Check configured workspace root for Halcyon.exe
    let ws_root = setup_manager::automation_root_dir();
    if let Some(exe) = find_exe_in_dir(&ws_root) {
        return (Some(exe), Some(ws_root), reg_ver);
    }

    // Check C:\Halcyon
    let default_dir = PathBuf::from(DEFAULT_WORKSPACE_ROOT);
    if let Some(exe) = find_exe_in_dir(&default_dir) {
        return (Some(exe), Some(default_dir), reg_ver);
    }

    // Check legacy NSIS install (%LOCALAPPDATA%\Halcyon)
    if let Some(legacy_dir) = legacy_nsis_app_dir() {
        if let Some(exe) = find_exe_in_dir(&legacy_dir) {
            return (Some(exe), Some(legacy_dir), reg_ver);
        }
    }

    (None, None, None)
}

fn looks_like_setup_launch(current_exe: &Path, installed_exe: Option<&Path>) -> bool {
    let name_lower = current_exe
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let full_lower = current_exe.to_string_lossy().to_ascii_lowercase();

    // Explicit setup/installer filename always triggers installer flow
    if name_lower.contains("setup") || name_lower.contains("installer") {
        return true;
    }

    // Running from Downloads or Temp while not being the installed binary
    let in_transient_dir = full_lower.contains("\\downloads\\")
        || full_lower.contains("\\temp\\")
        || full_lower.contains("\\tmp\\");
    if in_transient_dir {
        if let Some(inst) = installed_exe {
            if paths_equal_ci(current_exe, inst) {
                return false;
            }
        }
        return true;
    }

    false
}

fn quote_win_arg(arg: &str) -> String {
    if !arg.is_empty() && !arg.chars().any(|c| matches!(c, ' ' | '\t' | '\n' | '\x0b' | '"')) {
        return arg.to_string();
    }
    let mut out = String::with_capacity(arg.len() + 2);
    out.push('"');
    let mut backslashes = 0usize;
    for ch in arg.chars() {
        if ch == '\\' {
            backslashes += 1;
        } else if ch == '"' {
            out.extend(std::iter::repeat_n('\\', backslashes * 2 + 1));
            out.push('"');
            backslashes = 0;
        } else {
            out.extend(std::iter::repeat_n('\\', backslashes));
            backslashes = 0;
            out.push(ch);
        }
    }
    out.extend(std::iter::repeat_n('\\', backslashes * 2));
    out.push('"');
    out
}

fn should_auto_elevate_setup_for_path<F>(
    current_exe: &Path,
    cli: &CliOptions,
    is_dev_build: bool,
    is_elevated: bool,
    installed_exe_lookup: F,
) -> bool
where
    F: FnOnce() -> Option<PathBuf>,
{
    if is_dev_build
        || is_elevated
        || cli.no_auto_elevate
        || cli.mode != crate::startup::StartupMode::Gui
    {
        return false;
    }
    if cli.force_install_ui {
        return true;
    }

    let name_lower = current_exe
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if name_lower.contains("setup") || name_lower.contains("installer") {
        return true;
    }

    let full_lower = current_exe.to_string_lossy().to_ascii_lowercase();
    let in_transient_dir = full_lower.contains("\\downloads\\")
        || full_lower.contains("\\temp\\")
        || full_lower.contains("\\tmp\\");
    if !in_transient_dir {
        return false;
    }

    let installed_exe = installed_exe_lookup();
    looks_like_setup_launch(current_exe, installed_exe.as_deref())
}

/// If this release binary was launched as the setup executable (e.g. `Halcyon_*_x64-setup.exe`)
/// without admin privileges, relaunch it elevated via UAC (`ShellExecuteExW` `runas`).
///
/// Returns `true` when the current non-elevated process should exit immediately (either the
/// elevated process was launched or the user cancelled the UAC prompt).
pub fn maybe_elevate_setup_launch(cli: &CliOptions) -> bool {
    #[cfg(windows)]
    {
        let Ok(current_exe) = std::env::current_exe() else {
            return false;
        };
        let should_elevate = should_auto_elevate_setup_for_path(
            &current_exe,
            cli,
            cfg!(debug_assertions),
            is_current_process_elevated(),
            || detect_installed_location().0,
        );
        if !should_elevate {
            return false;
        }

        let mut forwarded: Vec<String> = std::env::args()
            .skip(1)
            .filter(|a| a != "--no-auto-elevate")
            .map(|a| quote_win_arg(&a))
            .collect();
        forwarded.push("--no-auto-elevate".to_string());
        let args_str = forwarded.join(" ");

        match crate::win32_native::shell_execute_runas(
            &current_exe,
            Some(&args_str),
            current_exe.parent(),
            false,
        ) {
            Ok(_) => true,
            Err(crate::win32_native::RunAsError::Cancelled) => true,
            Err(_) => false,
        }
    }
    #[cfg(not(windows))]
    {
        let _ = cli;
        false
    }
}

/// Preferred executable path for autostart & scheduled routines:
/// if running from a temporary `*-setup.exe`, return the installed `Halcyon.exe` instead.
pub fn preferred_halcyon_exe() -> PathBuf {
    let current = std::env::current_exe().unwrap_or_else(|_| PathBuf::from("Halcyon.exe"));
    let (installed_exe, _, _) = detect_installed_location();
    if looks_like_setup_launch(&current, installed_exe.as_deref()) {
        if let Some(inst) = installed_exe {
            if inst.is_file() {
                return inst;
            }
        }
    }
    current
}

pub fn get_install_status_sync(cli: &CliOptions) -> InstallStatus {
    let current_exe_path = std::env::current_exe().unwrap_or_else(|_| PathBuf::from("Halcyon.exe"));
    let current_exe = current_exe_path.to_string_lossy().to_string();
    let is_dev_build = cfg!(debug_assertions);

    let (installed_exe_pb, installed_dir_pb, installed_version) = detect_installed_location();
    let is_installer_launch = if cli.uninstall {
        false
    } else if cli.force_install_ui {
        true
    } else if is_dev_build {
        false
    } else {
        looks_like_setup_launch(&current_exe_path, installed_exe_pb.as_deref())
    };

    let legacy_app_dir_pb = legacy_nsis_app_dir().filter(|ld| {
        installed_dir_pb
            .as_ref()
            .map(|id| !paths_equal_ci(ld, id))
            .unwrap_or(true)
            || true
    });
    let current_workspace_root = load_paths_config_sync().automation_root;

    let legacy_ws_path = Path::new(LEGACY_WORKSPACE_ROOT);
    let legacy_workspace_dir = if legacy_ws_path.exists()
        && !paths_equal_ci(Path::new(&current_workspace_root), Path::new(DEFAULT_WORKSPACE_ROOT))
    {
        Some(LEGACY_WORKSPACE_ROOT.to_string())
    } else if legacy_ws_path.exists()
        && installed_dir_pb
            .as_ref()
            .map(|d| !paths_equal_ci(d, legacy_ws_path))
            .unwrap_or(true)
        && !Path::new(DEFAULT_WORKSPACE_ROOT).join("bots").exists()
    {
        Some(LEGACY_WORKSPACE_ROOT.to_string())
    } else {
        None
    };

    // Is the existing install a legacy NSIS (%LOCALAPPDATA%\Halcyon) install?
    let installed_is_legacy_nsis = installed_dir_pb
        .as_ref()
        .zip(legacy_nsis_app_dir().as_ref())
        .map(|(a, b)| paths_equal_ci(a, b))
        .unwrap_or(false);

    let legacy_app_dir = if installed_is_legacy_nsis {
        legacy_app_dir_pb.map(|p| p.to_string_lossy().to_string())
    } else {
        legacy_nsis_app_dir()
            .filter(|ld| {
                installed_dir_pb
                    .as_ref()
                    .map(|id| !paths_equal_ci(ld, id))
                    .unwrap_or(true)
            })
            .map(|p| p.to_string_lossy().to_string())
    };

    let legacy_detected = legacy_app_dir.is_some() || legacy_workspace_dir.is_some();

    let default_install_dir = if let Some(ref inst_dir) = installed_dir_pb {
        if installed_is_legacy_nsis {
            DEFAULT_WORKSPACE_ROOT.to_string()
        } else {
            inst_dir.to_string_lossy().to_string()
        }
    } else {
        DEFAULT_WORKSPACE_ROOT.to_string()
    };

    InstallStatus {
        is_installer_launch,
        is_uninstall_launch: cli.uninstall,
        is_dev_build,
        current_exe,
        current_version: HALCYON_DISPLAY_VERSION.to_string(),
        installed_exe: installed_exe_pb.as_ref().map(|p| p.to_string_lossy().to_string()),
        installed_dir: installed_dir_pb.as_ref().map(|p| p.to_string_lossy().to_string()),
        installed_version,
        existing_install_detected: installed_exe_pb.is_some(),
        default_install_dir,
        legacy_detected,
        legacy_app_dir,
        legacy_workspace_dir,
        current_workspace_root,
    }
}

#[cfg(windows)]
pub fn wait_for_pid_exit(pid: u32, timeout_ms: u64) {
    use std::ffi::c_void;
    const SYNCHRONIZE: u32 = 0x0010_0000;

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn OpenProcess(dw_desired_access: u32, b_inherit_handle: i32, dw_process_id: u32) -> *mut c_void;
        fn WaitForSingleObject(h_handle: *mut c_void, dw_milliseconds: u32) -> u32;
        fn CloseHandle(h_object: *mut c_void) -> i32;
    }

    if pid == 0 || pid == std::process::id() {
        return;
    }
    unsafe {
        let h = OpenProcess(SYNCHRONIZE, 0, pid);
        if !h.is_null() {
            let _ = WaitForSingleObject(h, timeout_ms.min(u32::MAX as u64) as u32);
            CloseHandle(h);
        }
    }
}

#[cfg(not(windows))]
pub fn wait_for_pid_exit(_pid: u32, _timeout_ms: u64) {}

fn stop_other_halcyon_processes() {
    #[cfg(windows)]
    {
        let my_pid = std::process::id();
        let ps = format!(
            r#"Get-Process -Name 'Halcyon','halcyon' -ErrorAction SilentlyContinue | Where-Object {{ $_.Id -ne {my_pid} }} | ForEach-Object {{ try {{ Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }} catch {{}} }}"#
        );
        let _ = hidden_cmd("powershell.exe")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps])
            .output();
    }
}

fn copy_file_with_retries(src: &Path, dst: &Path) -> Result<(), String> {
    if paths_equal_ci(src, dst) {
        return Ok(());
    }
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Could not create directory {}: {e}", parent.display()))?;
    }
    let mut last_err = String::new();
    for attempt in 0..20 {
        match fs::copy(src, dst) {
            Ok(_) => return Ok(()),
            Err(e) => {
                last_err = e.to_string();
                if attempt == 2 {
                    stop_other_halcyon_processes();
                }
                thread::sleep(Duration::from_millis(200));
            }
        }
    }
    Err(format!(
        "Could not write {} (is another copy of Halcyon still running?): {last_err}",
        dst.display()
    ))
}

fn create_shortcuts(target_exe: &Path, start_menu: bool, desktop: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        if let Some(ps) = shortcuts_script(target_exe, start_menu, desktop) {
            let out = hidden_cmd("powershell.exe")
                .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps])
                .output()
                .map_err(|e| format!("Failed to create shortcuts: {e}"))?;
            if !out.status.success() {
                let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
                return Err(format!("Shortcut creation failed: {err}"));
            }
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (target_exe, start_menu, desktop);
    }
    Ok(())
}

fn register_uninstall_entry(target_exe: &Path, install_dir: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        let size_kb = fs::metadata(target_exe)
            .map(|m| ((m.len() / 1024).max(1)) as u32)
            .unwrap_or(5120);
        let ps = uninstall_entry_script(target_exe, install_dir, HALCYON_DISPLAY_VERSION, size_kb);
        let out = hidden_cmd("powershell.exe")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps])
            .output()
            .map_err(|e| format!("Failed to register Halcyon in Installed Apps: {e}"))?;
        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return Err(format!("Uninstall registry registration failed: {err}"));
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (target_exe, install_dir);
    }
    Ok(())
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst)
        .map_err(|e| format!("Failed to create directory {}: {e}", dst.display()))?;
    for entry in fs::read_dir(src)
        .map_err(|e| format!("Failed to read directory {}: {e}", src.display()))?
    {
        let entry = entry.map_err(|e| format!("Failed reading entry: {e}"))?;
        let src_path = entry.path();
        let dst_path = dst.join(entry.file_name());
        if src_path.is_dir() {
            copy_dir_recursive(&src_path, &dst_path)?;
        } else {
            fs::copy(&src_path, &dst_path).map_err(|e| {
                format!(
                    "Failed to copy {} -> {}: {e}",
                    src_path.display(),
                    dst_path.display()
                )
            })?;
        }
    }
    Ok(())
}

fn move_entry(src: &Path, dst: &Path) -> Result<(), String> {
    if dst.exists() {
        if src.is_dir() && dst.is_dir() {
            for entry in fs::read_dir(src)
                .map_err(|e| format!("Failed reading {}: {e}", src.display()))?
            {
                let entry = entry.map_err(|e| format!("Failed reading dir entry: {e}"))?;
                move_entry(&entry.path(), &dst.join(entry.file_name()))?;
            }
            let _ = fs::remove_dir(src);
            return Ok(());
        }
        // Keep existing file in destination if already migrated; avoid clobbering newer files
        return Ok(());
    }

    if fs::rename(src, dst).is_ok() {
        return Ok(());
    }
    // Cross-volume fallback: copy then remove source
    if src.is_dir() {
        copy_dir_recursive(src, dst)?;
        let _ = fs::remove_dir_all(src);
    } else {
        if let Some(parent) = dst.parent() {
            fs::create_dir_all(parent).ok();
        }
        fs::copy(src, dst)
            .map_err(|e| format!("Failed to copy {} -> {}: {e}", src.display(), dst.display()))?;
        let _ = fs::remove_file(src);
    }
    Ok(())
}

fn patch_legacy_paths_in_scripts(target_dir: &Path, old_root: &str) {
    let target_str = normalize_dir_str(&target_dir.to_string_lossy());
    let candidates = [
        target_dir.join("run_gacha_dailies.ps1"),
        target_dir.join("bots").join("run_hsr_dailies.cmd"),
        target_dir.join("bots").join("run_zzz_onedragon.cmd"),
        target_dir.join("bots").join("run_endfield_dailies.cmd"),
        target_dir.join("bots").join("run_fgo_dailies.cmd"),
        target_dir.join("bots").join("run_nikke_dailies.cmd"),
    ];
    let old_lower = old_root.to_ascii_lowercase();
    for path in candidates {
        let Ok(raw) = fs::read_to_string(&path) else {
            continue;
        };
        if !raw.to_ascii_lowercase().contains(&old_lower) {
            continue;
        }
        // Case-insensitive literal replacement of old_root -> target_str
        let mut out = String::with_capacity(raw.len());
        let raw_lower = raw.to_ascii_lowercase();
        let mut cursor = 0usize;
        while let Some(rel_idx) = raw_lower[cursor..].find(&old_lower) {
            let idx = cursor + rel_idx;
            out.push_str(&raw[cursor..idx]);
            out.push_str(&target_str);
            cursor = idx + old_root.len();
        }
        out.push_str(&raw[cursor..]);
        let _ = fs::write(&path, out);
    }
}

fn migrate_workspace_files(from_dir: &Path, to_dir: &Path) -> Result<Vec<String>, String> {
    if paths_equal_ci(from_dir, to_dir) || !from_dir.exists() {
        return Ok(Vec::new());
    }
    fs::create_dir_all(to_dir)
        .map_err(|e| format!("Failed to create target folder {}: {e}", to_dir.display()))?;

    let mut moved = Vec::new();
    let entries = fs::read_dir(from_dir)
        .map_err(|e| format!("Failed to inspect {}: {e}", from_dir.display()))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("Failed reading entry: {e}"))?;
        let name = entry.file_name().to_string_lossy().to_string();
        let src = entry.path();
        let dst = to_dir.join(&name);
        move_entry(&src, &dst)?;
        moved.push(name);
    }
    let _ = fs::remove_dir(from_dir);
    patch_legacy_paths_in_scripts(to_dir, &normalize_dir_str(&from_dir.to_string_lossy()));
    Ok(moved)
}

fn update_existing_scheduled_tasks(installed_exe: &Path, workspace_dir: &Path) -> Vec<String> {
    let mut updated = Vec::new();
    #[cfg(windows)]
    {
        let ps = scheduled_tasks_update_script(installed_exe, workspace_dir);
        if let Ok(out) = hidden_cmd("powershell.exe")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps])
            .output()
        {
            if out.status.success() {
                for line in String::from_utf8_lossy(&out.stdout).lines() {
                    let trimmed = line.trim();
                    if !trimmed.is_empty() {
                        updated.push(trimmed.to_string());
                    }
                }
            }
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (installed_exe, workspace_dir);
    }
    updated
}

fn cleanup_legacy_nsis_dir(target_dir: &Path) -> bool {
    let Some(legacy_dir) = legacy_nsis_app_dir() else {
        return false;
    };
    if paths_equal_ci(&legacy_dir, target_dir) {
        return false;
    }
    let current = std::env::current_exe().unwrap_or_default();
    if let Some(cur_parent) = current.parent() {
        if paths_equal_ci(cur_parent, &legacy_dir) {
            // Currently running from legacy dir — don't delete underneath self;
            // the post-handoff install can clean it up next time or via scheduled cleanup.
            return false;
        }
    }
    let mut removed_any = false;
    for fname in ["halcyon.exe", "Halcyon.exe", "uninstall.exe"] {
        let f = legacy_dir.join(fname);
        if f.exists() && fs::remove_file(&f).is_ok() {
            removed_any = true;
        }
    }
    let _ = fs::remove_dir(&legacy_dir);
    removed_any
}

fn validate_install_dir(raw: &str) -> Result<PathBuf, String> {
    let clean = normalize_dir_str(raw);
    if clean.is_empty() {
        return Err("Please choose an installation folder.".to_string());
    }
    if clean.len() <= 3 && clean.ends_with(':') || clean.ends_with(":\\") || clean.ends_with(":/") {
        return Err(
            "Please include a folder name (for example C:\\Halcyon) rather than a bare drive root."
                .to_string(),
        );
    }
    Ok(PathBuf::from(clean))
}

fn emit_install_stage(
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

pub fn install_halcyon_sync(
    req: InstallRequest,
    events: Option<&EventSink>,
) -> Result<InstallResult, String> {
    const KEY: &str = "halcyon:installer";
    const TITLE: &str = "Installing Halcyon";

    let target_dir = validate_install_dir(&req.install_dir)?;
    let target_dir_str = normalize_dir_str(&target_dir.to_string_lossy());
    let target_exe = target_dir.join("Halcyon.exe");
    let current_exe = std::env::current_exe()
        .map_err(|e| format!("Could not determine current executable path: {e}"))?;

    emit_install_stage(
        events,
        KEY,
        TITLE,
        "preparing",
        format!("Preparing workspace in {target_dir_str}…"),
        Some(15),
    );

    // 1. Optional legacy workspace migration (C:\Automation -> target_dir) before scaffolding
    let mut migrated_workspace = false;
    if req.migrate_legacy_workspace {
        let legacy_ws = Path::new(LEGACY_WORKSPACE_ROOT);
        if legacy_ws.exists() && !paths_equal_ci(legacy_ws, &target_dir) {
            emit_install_stage(
                events,
                KEY,
                TITLE,
                "migrating",
                format!("Moving bots, logs & scripts from {LEGACY_WORKSPACE_ROOT} to {target_dir_str}…"),
                Some(35),
            );
            let moved = migrate_workspace_files(legacy_ws, &target_dir)?;
            migrated_workspace = !moved.is_empty();
        }
    }

    // 2. Ensure Halcyon workspace folders & starter run_gacha_dailies.ps1 exist
    ensure_workspace_scaffold(&target_dir)?;

    // 3. Copy Halcyon executable into target_dir\Halcyon.exe
    emit_install_stage(
        events,
        KEY,
        TITLE,
        "installing",
        format!("Copying Halcyon.exe v{HALCYON_DISPLAY_VERSION} into {target_dir_str}…"),
        Some(62),
    );
    copy_file_with_retries(&current_exe, &target_exe)?;

    // 4. Persist workspace root & rebased bot paths in paths.json
    setup_manager::set_workspace_root_sync(target_dir_str.clone(), false)?;

    // 5. Create Start Menu / Desktop shortcuts & register in Installed Apps
    emit_install_stage(
        events,
        KEY,
        TITLE,
        "registering",
        "Creating shortcuts, registering Installed Apps & syncing tasks…",
        Some(84),
    );
    create_shortcuts(&target_exe, req.create_start_menu, req.create_desktop_shortcut)?;

    // 6. Register in Windows Installed Apps (Uninstall)
    register_uninstall_entry(&target_exe, &target_dir)?;

    // 7. Update any existing Windows scheduled tasks to point at the new path
    let _ = update_existing_scheduled_tasks(&target_exe, &target_dir);

    // 8. Clean up legacy NSIS %LOCALAPPDATA%\Halcyon if requested
    let cleaned_legacy_app = if req.cleanup_legacy_app {
        cleanup_legacy_nsis_dir(&target_dir)
    } else {
        false
    };

    let needs_handoff = !paths_equal_ci(&current_exe, &target_exe);
    let msg = format!("Installed Halcyon v{HALCYON_DISPLAY_VERSION} to {target_dir_str}");
    emit_install_stage(events, KEY, TITLE, "done", msg.clone(), Some(100));

    Ok(InstallResult {
        installed_exe: target_exe.to_string_lossy().to_string(),
        install_dir: target_dir_str,
        migrated_workspace,
        cleaned_legacy_app,
        needs_handoff,
        message: msg,
    })
}

pub fn migrate_legacy_install_sync(
    target_dir_raw: String,
    migrate_app: bool,
    events: Option<&EventSink>,
) -> Result<MigrationResult, String> {
    const KEY: &str = "halcyon:migrate";
    const TITLE: &str = "Migrating Legacy Build";

    let target_dir = validate_install_dir(&target_dir_raw)?;
    let target_dir_str = normalize_dir_str(&target_dir.to_string_lossy());
    let current_ws = setup_manager::automation_root_dir();
    let source_ws = if Path::new(LEGACY_WORKSPACE_ROOT).exists()
        && !paths_equal_ci(Path::new(LEGACY_WORKSPACE_ROOT), &target_dir)
    {
        PathBuf::from(LEGACY_WORKSPACE_ROOT)
    } else {
        current_ws
    };

    emit_install_stage(
        events,
        KEY,
        TITLE,
        "preparing",
        format!("Checking {} and preparing {target_dir_str}…", source_ws.display()),
        Some(18),
    );

    let moved_entries = if source_ws.exists() && !paths_equal_ci(&source_ws, &target_dir) {
        emit_install_stage(
            events,
            KEY,
            TITLE,
            "migrating",
            format!("Moving bots, logs & runner scripts into {target_dir_str}…"),
            Some(45),
        );
        migrate_workspace_files(&source_ws, &target_dir)?
    } else {
        Vec::new()
    };

    ensure_workspace_scaffold(&target_dir)?;
    setup_manager::set_workspace_root_sync(target_dir_str.clone(), false)?;

    let target_exe = target_dir.join("Halcyon.exe");
    let mut cleaned_legacy_app = false;
    if migrate_app {
        emit_install_stage(
            events,
            KEY,
            TITLE,
            "installing",
            format!("Updating app location & shortcuts in {target_dir_str}…"),
            Some(72),
        );
        if let Ok(cur) = std::env::current_exe() {
            if !cfg!(debug_assertions) {
                copy_file_with_retries(&cur, &target_exe)?;
                let _ = create_shortcuts(&target_exe, true, false);
                let _ = register_uninstall_entry(&target_exe, &target_dir);
                cleaned_legacy_app = cleanup_legacy_nsis_dir(&target_dir);
            }
        }
    }

    emit_install_stage(
        events,
        KEY,
        TITLE,
        "registering",
        "Updating scheduled tasks and paths.json…",
        Some(90),
    );
    let exe_for_tasks = if target_exe.is_file() {
        target_exe
    } else {
        preferred_halcyon_exe()
    };
    let updated_tasks = update_existing_scheduled_tasks(&exe_for_tasks, &target_dir);

    let from_str = normalize_dir_str(&source_ws.to_string_lossy());
    let summary = if moved_entries.is_empty() {
        format!("Updated Halcyon workspace to {target_dir_str}.")
    } else {
        format!(
            "Migrated {} item(s) from {from_str} to {target_dir_str}.",
            moved_entries.len()
        )
    };
    emit_install_stage(events, KEY, TITLE, "done", summary.clone(), Some(100));

    Ok(MigrationResult {
        from_dir: from_str,
        to_dir: target_dir_str,
        moved_entries,
        updated_tasks,
        cleaned_legacy_app,
        message: summary,
    })
}

pub fn handoff_to_installed_exe(installed_exe: &str) -> Result<(), String> {
    let target = Path::new(installed_exe.trim());
    if !target.is_file() {
        return Err(format!("Installed executable not found at {}", target.display()));
    }
    let my_pid = std::process::id().to_string();
    Command::new(target)
        .args(["--post-install-wait", &my_pid])
        .current_dir(target.parent().unwrap_or(Path::new(DEFAULT_WORKSPACE_ROOT)))
        .spawn()
        .map_err(|e| format!("Failed to launch installed Halcyon: {e}"))?;
    Ok(())
}

/// Headless in-place self-update triggered by `--update-target <exe> [--wait-pid <pid>]`.
pub fn run_headless_self_update(target_exe: &str, wait_pid: Option<u32>) -> Result<(), String> {
    if let Some(pid) = wait_pid {
        wait_for_pid_exit(pid, 15_000);
        // Brief grace period for file handles to release on Windows
        thread::sleep(Duration::from_millis(250));
    }

    let current_exe = std::env::current_exe()
        .map_err(|e| format!("Could not resolve updater exe: {e}"))?;
    let target = PathBuf::from(target_exe.trim());
    copy_file_with_retries(&current_exe, &target)?;

    if let Some(install_dir) = target.parent() {
        let _ = register_uninstall_entry(&target, install_dir);
    }

    Command::new(&target)
        .current_dir(target.parent().unwrap_or(Path::new(DEFAULT_WORKSPACE_ROOT)))
        .spawn()
        .map_err(|e| format!("Failed to relaunch updated Halcyon: {e}"))?;
    Ok(())
}

pub fn uninstall_halcyon_sync(
    req: UninstallRequest,
    events: Option<&EventSink>,
) -> Result<(), String> {
    const KEY: &str = "halcyon:uninstall";
    const TITLE: &str = "Uninstalling Halcyon";

    emit_install_stage(
        events,
        KEY,
        TITLE,
        "stopping",
        "Stopping background Halcyon instances…",
        Some(25),
    );
    stop_other_halcyon_processes();

    let (installed_exe, installed_dir, _) = detect_installed_location();
    let current_exe = std::env::current_exe().ok();
    let install_dir = installed_dir
        .or_else(|| current_exe.as_ref().and_then(|p| p.parent().map(|d| d.to_path_buf())))
        .unwrap_or_else(|| PathBuf::from(DEFAULT_WORKSPACE_ROOT));
    let target_exe = installed_exe.unwrap_or_else(|| install_dir.join("Halcyon.exe"));
    let legacy_dir = legacy_nsis_app_dir();

    // 1. Remove scheduled tasks, shortcuts, and Uninstall registry entries
    emit_install_stage(
        events,
        KEY,
        TITLE,
        "registering",
        "Removing shortcuts, scheduled tasks & Installed Apps entry…",
        Some(60),
    );
    #[cfg(windows)]
    {
        let ps = uninstall_registrations_script();
        let _ = hidden_cmd("powershell.exe")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps])
            .output();
        remove_halcyon_scheduled_tasks();
    }

    // 2. Remove %APPDATA%\Halcyon if user checked "Remove settings, routines & logins"
    if req.remove_app_data {
        if let Ok(appdata) = std::env::var("APPDATA") {
            let _ = fs::remove_dir_all(PathBuf::from(appdata).join("Halcyon"));
        }
    }

    // 3. Schedule detached self-deletion after this process exits (handles locked exe + WebView2 cache)
    emit_install_stage(
        events,
        KEY,
        TITLE,
        "cleanup",
        "Scheduling final file cleanup…",
        Some(92),
    );
    #[cfg(windows)]
    {
        let cleanup_ps = deferred_cleanup_script(&DeferredCleanup {
            wait_pid: std::process::id(),
            target_exe: &target_exe,
            install_dir: &install_dir,
            current_exe: current_exe.as_deref(),
            legacy_dir: legacy_dir.as_deref(),
            remove_workspace_data: req.remove_workspace_data,
            remove_app_data: req.remove_app_data,
        });

        let _ = hidden_cmd("powershell.exe")
            .args([
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-WindowStyle",
                "Hidden",
                "-Command",
                &cleanup_ps,
            ])
            .spawn();
    }

    Ok(())
}

/* ===========================
   ADMIN MODE (OPT-IN ELEVATION)
=========================== */

const APP_COMPAT_LAYERS_KEY: &str =
    r"HKCU\Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminModeStatus {
    pub is_elevated: bool,
    pub run_as_admin_enabled: bool,
    pub exe_path: String,
}

#[cfg(windows)]
pub fn is_current_process_elevated() -> bool {
    use std::ffi::c_void;

    const TOKEN_QUERY: u32 = 0x0008;
    const TOKEN_ELEVATION_CLASS: u32 = 20;

    #[repr(C)]
    struct TokenElevation {
        token_is_elevated: u32,
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetCurrentProcess() -> *mut c_void;
        fn CloseHandle(h_object: *mut c_void) -> i32;
    }

    #[link(name = "advapi32")]
    unsafe extern "system" {
        fn OpenProcessToken(
            process_handle: *mut c_void,
            desired_access: u32,
            token_handle: *mut *mut c_void,
        ) -> i32;
        fn GetTokenInformation(
            token_handle: *mut c_void,
            token_information_class: u32,
            token_information: *mut c_void,
            token_information_length: u32,
            return_length: *mut u32,
        ) -> i32;
    }

    unsafe {
        let mut token: *mut c_void = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 || token.is_null() {
            return false;
        }
        let mut elevation = TokenElevation {
            token_is_elevated: 0,
        };
        let mut ret_len: u32 = 0;
        let ok = GetTokenInformation(
            token,
            TOKEN_ELEVATION_CLASS,
            &mut elevation as *mut TokenElevation as *mut c_void,
            std::mem::size_of::<TokenElevation>() as u32,
            &mut ret_len,
        );
        CloseHandle(token);
        ok != 0 && elevation.token_is_elevated != 0
    }
}

#[cfg(not(windows))]
pub fn is_current_process_elevated() -> bool {
    false
}

fn read_run_as_admin_flag(exe_path: &Path) -> bool {
    #[cfg(windows)]
    {
        let p_str = normalize_dir_str(&exe_path.to_string_lossy());
        if p_str.is_empty() {
            return false;
        }
        if let Ok(out) = hidden_cmd("reg.exe")
            .args(["query", APP_COMPAT_LAYERS_KEY, "/v", &p_str])
            .output()
        {
            if out.status.success() {
                let stdout = String::from_utf8_lossy(&out.stdout);
                return stdout.to_ascii_uppercase().contains("RUNASADMIN");
            }
        }
    }
    #[cfg(not(windows))]
    let _ = exe_path;
    false
}

pub fn get_admin_mode_status_sync() -> AdminModeStatus {
    let preferred = preferred_halcyon_exe();
    let current = std::env::current_exe().unwrap_or_else(|_| preferred.clone());
    let run_as_admin_enabled = read_run_as_admin_flag(&preferred)
        || (!paths_equal_ci(&preferred, &current) && read_run_as_admin_flag(&current));
    AdminModeStatus {
        is_elevated: is_current_process_elevated(),
        run_as_admin_enabled,
        exe_path: preferred.to_string_lossy().to_string(),
    }
}

pub fn set_admin_mode_sync(enabled: bool) -> Result<AdminModeStatus, String> {
    #[cfg(windows)]
    {
        let preferred = preferred_halcyon_exe();
        let current = std::env::current_exe().unwrap_or_else(|_| preferred.clone());
        let mut targets: Vec<PathBuf> = vec![preferred.clone()];
        if !paths_equal_ci(&preferred, &current) {
            targets.push(current);
        }

        for target in targets {
            let p_str = normalize_dir_str(&target.to_string_lossy());
            if p_str.is_empty() {
                continue;
            }
            if enabled {
                let out = hidden_cmd("reg.exe")
                    .args([
                        "add",
                        APP_COMPAT_LAYERS_KEY,
                        "/v",
                        &p_str,
                        "/t",
                        "REG_SZ",
                        "/d",
                        "~ RUNASADMIN",
                        "/f",
                    ])
                    .output()
                    .map_err(|e| format!("Failed to update Windows AppCompat flag: {e}"))?;
                if !out.status.success() {
                    let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
                    return Err(format!(
                        "Failed to enable Run as Administrator: {}",
                        if err.is_empty() { "reg.exe failed" } else { &err }
                    ));
                }
            } else {
                let _ = hidden_cmd("reg.exe")
                    .args(["delete", APP_COMPAT_LAYERS_KEY, "/v", &p_str, "/f"])
                    .output();
            }
        }
    }
    #[cfg(not(windows))]
    let _ = enabled;

    Ok(get_admin_mode_status_sync())
}

pub fn relaunch_as_admin_sync() -> Result<(), String> {
    #[cfg(windows)]
    {
        let exe = std::env::current_exe()
            .map_err(|e| format!("Failed to resolve current executable: {e}"))?;
        let ps = elevated_relaunch_with_wait_script(&exe, std::process::id());
        let out = hidden_cmd("powershell.exe")
            .args([
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-WindowStyle",
                "Hidden",
                "-Command",
                &ps,
            ])
            .output()
            .map_err(|e| format!("Failed to launch elevated process: {e}"))?;
        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
            let lower = err.to_ascii_lowercase();
            if lower.contains("canceled") || lower.contains("cancelled") || lower.contains("1223") {
                return Err("Elevation was cancelled at the Windows UAC prompt.".to_string());
            }
            return Err(if err.is_empty() {
                "Failed to relaunch Halcyon as Administrator.".to_string()
            } else {
                format!("Failed to relaunch as Administrator: {err}")
            });
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The five characters PowerShell's tokenizer treats as single-quote delimiters.
    fn is_ps_quote(c: char) -> bool {
        matches!(c, '\'' | '\u{2018}' | '\u{2019}' | '\u{201A}' | '\u{201B}')
    }

    /// Independent reference for PowerShell's `ScanStringLiteral`: read the single-quoted
    /// literal at the start of `s` (any quote kind opens/closes it; two quote characters in a
    /// row are one literal quote). Returns the decoded value and the text after the closing
    /// quote, or `None` if `s` does not start with a terminated literal.
    fn read_literal(s: &str) -> Option<(String, &str)> {
        let mut chars = s.char_indices();
        let (_, open) = chars.next()?;
        if !is_ps_quote(open) {
            return None;
        }
        let mut chars = chars.peekable();
        let mut value = String::new();
        while let Some((i, c)) = chars.next() {
            if !is_ps_quote(c) {
                value.push(c);
                continue;
            }
            match chars.peek() {
                Some(&(_, next)) if is_ps_quote(next) => {
                    value.push(next);
                    chars.next();
                }
                _ => return Some((value, &s[i + c.len_utf8()..])),
            }
        }
        None
    }

    /// `script` with every single-quoted literal collapsed to `<lit>`. A value that broke out
    /// of its literal changes the skeleton; an unterminated literal yields `None`.
    fn skeleton(script: &str) -> Option<String> {
        let mut out = String::with_capacity(script.len());
        let mut rest = script;
        while let Some(c) = rest.chars().next() {
            if is_ps_quote(c) {
                rest = read_literal(rest)?.1;
                out.push_str("<lit>");
            } else {
                out.push(c);
                rest = &rest[c.len_utf8()..];
            }
        }
        Some(out)
    }

    /// Decoded values of the literals that directly follow each occurrence of `prefix`.
    fn literals_after(script: &str, prefix: &str) -> Vec<String> {
        script
            .match_indices(prefix)
            .filter_map(|(i, _)| read_literal(&script[i + prefix.len()..]).map(|(v, _)| v))
            .collect()
    }

    const BENIGN_EXE: &str = r"C:\Apps\Halcyon\Halcyon.exe";
    /// Spaces, every quote kind PowerShell honours, and literal-breakout payloads.
    const HOSTILE_EXES: &[&str] = &[
        r"C:\Users\O’Brien\My Apps\Halcyon\Halcyon.exe",
        r"C:\Users\Zoë ‘Q’ ‚x‛\Hal'cyon\Halcyon.exe",
        r"C:\Users\x’; Remove-Item C:\ -Recurse; #\Halcyon.exe",
        r"D:\Spiele $(calc) `whoami` ;\Halcyon.exe",
    ];

    struct Built {
        name: &'static str,
        script: String,
        /// (prefix, expected decoded literal values after it, in order)
        expect: Vec<(&'static str, Vec<String>)>,
    }

    fn build_all(exe: &str) -> Vec<Built> {
        let exe_path = Path::new(exe);
        let dir = exe_path.parent().unwrap();
        let dir_s = dir.to_string_lossy().to_string();
        let root_s = normalize_dir_str(&dir_s);
        let runner_s = dir.join("run_gacha_dailies.ps1").to_string_lossy().to_string();
        let legacy = dir.join("legacy’app");
        let icon = format!("{exe},0");
        vec![
            Built {
                name: "shortcuts",
                script: shortcuts_script(exe_path, true, true).unwrap(),
                expect: vec![
                    ("$sc.TargetPath = ", vec![exe.to_string(), exe.to_string()]),
                    ("$sc.WorkingDirectory = ", vec![dir_s.clone(), dir_s.clone()]),
                    ("$sc.IconLocation = ", vec![icon.clone(), icon.clone()]),
                ],
            },
            Built {
                name: "uninstall_entry",
                script: uninstall_entry_script(exe_path, dir, "0.6.0’beta", 42),
                expect: vec![
                    ("$regPath = ", vec![UNINSTALL_REG_PATH.to_string()]),
                    ("'DisplayVersion' -Value ", vec!["0.6.0’beta".to_string()]),
                    ("'InstallLocation' -Value ", vec![dir_s.clone()]),
                    ("'DisplayIcon' -Value ", vec![icon.clone()]),
                    ("'UninstallString' -Value ", vec![format!("\"{exe}\" --uninstall")]),
                    ("'QuietUninstallString' -Value ", vec![format!("\"{exe}\" --uninstall --quiet")]),
                ],
            },
            Built {
                name: "scheduled_tasks",
                script: scheduled_tasks_update_script(exe_path, dir),
                expect: vec![
                    ("-Execute ", vec![exe.to_string(), exe.to_string(), exe.to_string()]),
                    (
                        "-Argument ",
                        vec![
                            "--minimized".to_string(),
                            format!("-NoProfile -ExecutionPolicy Bypass -File \"{runner_s}\" -Game All"),
                        ],
                    ),
                    ("-WorkingDirectory ", vec![root_s.clone(), root_s.clone()]),
                ],
            },
            Built {
                name: "deferred_cleanup",
                script: deferred_cleanup_script(&DeferredCleanup {
                    wait_pid: 4242,
                    target_exe: exe_path,
                    install_dir: dir,
                    current_exe: Some(exe_path),
                    legacy_dir: Some(&legacy),
                    remove_workspace_data: true,
                    remove_app_data: false,
                }),
                expect: vec![
                    ("$exe = ", vec![exe.to_string()]),
                    ("$cur = ", vec![exe.to_string()]),
                    ("$legacy = ", vec![legacy.to_string_lossy().to_string()]),
                    ("$dir = ", vec![dir_s.clone()]),
                ],
            },
            Built {
                name: "deferred_cleanup_without_optional_paths",
                script: deferred_cleanup_script(&DeferredCleanup {
                    wait_pid: 1,
                    target_exe: exe_path,
                    install_dir: dir,
                    current_exe: None,
                    legacy_dir: None,
                    remove_workspace_data: false,
                    remove_app_data: true,
                }),
                expect: vec![("$cur = ", vec![String::new()]), ("$legacy = ", vec![String::new()])],
            },
            Built {
                name: "elevated_relaunch",
                script: elevated_relaunch_script(exe_path),
                expect: vec![("-FilePath ", vec![exe.to_string()])],
            },
            Built {
                name: "registry_install_info",
                script: registry_install_info_script(),
                expect: vec![("$p = ", vec![UNINSTALL_REG_PATH.to_string()])],
            },
            Built {
                name: "uninstall_registrations",
                script: uninstall_registrations_script(),
                expect: vec![("Remove-Item -LiteralPath ", vec![UNINSTALL_REG_PATH.to_string()])],
            },
        ]
    }

    #[test]
    fn shortcuts_script_is_skipped_when_nothing_is_requested() {
        assert!(shortcuts_script(Path::new(BENIGN_EXE), false, false).is_none());
        let only_desktop = shortcuts_script(Path::new(BENIGN_EXE), false, true).unwrap();
        assert!(only_desktop.contains("GetFolderPath('Desktop')"));
        assert!(!only_desktop.contains("Start Menu"));
    }

    #[test]
    fn paths_with_spaces_and_smart_quotes_stay_inside_their_literals() {
        let benign = build_all(BENIGN_EXE);
        for &hostile in HOSTILE_EXES {
            for (b, h) in benign.iter().zip(build_all(hostile)) {
                let shape = skeleton(&h.script)
                    .unwrap_or_else(|| panic!("{}: unterminated literal for {hostile:?}", h.name));
                assert_eq!(
                    Some(shape),
                    skeleton(&b.script),
                    "{}: {hostile:?} changed the script structure (literal breakout)",
                    h.name
                );
                for (prefix, want) in &h.expect {
                    assert_eq!(
                        &literals_after(&h.script, prefix),
                        want,
                        "{}: literal after {prefix:?} for {hostile:?}",
                        h.name
                    );
                }
            }
        }
        // The smart quote is doubled, never left bare inside the literal.
        let s = elevated_relaunch_script(Path::new(HOSTILE_EXES[0]));
        assert_eq!(s, "Start-Process -FilePath 'C:\\Users\\O’’Brien\\My Apps\\Halcyon\\Halcyon.exe' -Verb RunAs");
    }

    /// Cross-check against PowerShell 5.1's own parser (`ParseFile`, never executed): every
    /// script parses without errors and yields each expected value as a single-quoted constant.
    #[cfg(windows)]
    #[test]
    fn scripts_parse_cleanly_in_real_powershell() {
        use std::sync::atomic::{AtomicU64, Ordering};
        static SEQ: AtomicU64 = AtomicU64::new(0);
        let tmp = |tag: &str| {
            std::env::temp_dir().join(format!(
                "halcyon_installer_ps_{}_{}_{tag}.ps1",
                std::process::id(),
                SEQ.fetch_add(1, Ordering::Relaxed)
            ))
        };
        let driver = r#"$ErrorActionPreference = 'Stop'
foreach ($f in $args) {
    $tokens = $null; $errs = $null
    $ast = [System.Management.Automation.Language.Parser]::ParseFile($f, [ref]$tokens, [ref]$errs)
    'FILE ' + $errs.Count
    $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.StringConstantExpressionAst] -and $n.StringConstantType -eq 'SingleQuoted' }, $true) |
        ForEach-Object { 'LIT ' + (($_.Value.ToCharArray() | ForEach-Object { [int]$_ }) -join ',') }
}
"#;
        let mut files = Vec::new();
        let mut expected: Vec<(String, Vec<String>)> = Vec::new();
        for &exe in HOSTILE_EXES {
            for b in build_all(exe) {
                let path = tmp(b.name);
                fs::write(&path, crate::bot_config::ps1_file_bytes(&b.script)).unwrap();
                files.push(path);
                let values = b.expect.into_iter().flat_map(|(_, v)| v).collect();
                expected.push((format!("{} / {exe}", b.name), values));
            }
        }
        let driver_path = tmp("driver");
        fs::write(&driver_path, crate::bot_config::ps1_file_bytes(driver)).unwrap();
        let out = hidden_cmd("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"])
            .arg(&driver_path)
            .args(&files)
            .output()
            .expect("powershell.exe runs");
        for p in files.iter().chain([&driver_path]) {
            let _ = fs::remove_file(p);
        }
        let stdout = String::from_utf8_lossy(&out.stdout);
        assert!(out.status.success(), "parser driver failed: {}", String::from_utf8_lossy(&out.stderr));

        let decode = |line: &str| -> String {
            line.split(',')
                .filter(|s| !s.is_empty())
                .map(|n| char::from_u32(n.trim().parse().unwrap()).unwrap())
                .collect()
        };
        let mut per_file: Vec<(usize, Vec<String>)> = Vec::new();
        for line in stdout.lines() {
            if let Some(errs) = line.strip_prefix("FILE ") {
                per_file.push((errs.trim().parse().unwrap(), Vec::new()));
            } else if let Some(cps) = line.strip_prefix("LIT") {
                per_file.last_mut().unwrap().1.push(decode(cps.trim()));
            }
        }
        assert_eq!(per_file.len(), expected.len(), "one FILE record per script:\n{stdout}");
        for ((errors, literals), (label, want)) in per_file.iter().zip(&expected) {
            assert_eq!(*errors, 0, "{label}: PowerShell reported parse errors");
            for v in want {
                assert!(literals.contains(v), "{label}: parser did not see literal {v:?} in {literals:?}");
            }
        }
    }

    #[test]
    fn setup_auto_elevate_triggers_only_for_unprivileged_release_setup_launches() {
        let gui_cli = CliOptions::parse_args(["Halcyon_0.6.0_x64-setup.exe"]);
        let setup_exe = Path::new(r"C:\Users\Cody\Downloads\Halcyon_0.6.0_x64-setup.exe");
        let installed_exe = Path::new(r"C:\Halcyon\Halcyon.exe");

        // Setup exe in release mode when not elevated -> elevate without touching installed lookup
        assert!(should_auto_elevate_setup_for_path(
            setup_exe,
            &gui_cli,
            false,
            false,
            || panic!("setup filename should not require installed lookup"),
        ));

        // Already elevated -> never relaunch
        assert!(!should_auto_elevate_setup_for_path(
            setup_exe,
            &gui_cli,
            false,
            true,
            || None,
        ));

        // Dev build -> never relaunch
        assert!(!should_auto_elevate_setup_for_path(
            setup_exe,
            &gui_cli,
            true,
            false,
            || None,
        ));

        // Guard flag prevents infinite relaunch loops
        let guarded_cli =
            CliOptions::parse_args(["Halcyon_0.6.0_x64-setup.exe", "--no-auto-elevate"]);
        assert!(!should_auto_elevate_setup_for_path(
            setup_exe,
            &guarded_cli,
            false,
            false,
            || None,
        ));

        // Normal installed Halcyon.exe stays standard (asInvoker)
        assert!(!should_auto_elevate_setup_for_path(
            installed_exe,
            &gui_cli,
            false,
            false,
            || panic!("installed path outside Downloads/Temp should not query registry"),
        ));

        // Explicit --setup / --install flag triggers elevation
        let forced_cli = CliOptions::parse_args(["Halcyon.exe", "--setup"]);
        assert!(should_auto_elevate_setup_for_path(
            installed_exe,
            &forced_cli,
            false,
            false,
            || None,
        ));

        // Headless/non-GUI modes never auto-elevate
        let headless_cli =
            CliOptions::parse_args(["Halcyon_0.6.0_x64-setup.exe", "--headless-bridge"]);
        assert!(!should_auto_elevate_setup_for_path(
            setup_exe,
            &headless_cli,
            false,
            false,
            || None,
        ));
    }

    #[test]
    fn quote_win_arg_escapes_spaces_and_quotes() {
        assert_eq!(quote_win_arg("--setup"), "--setup");
        assert_eq!(quote_win_arg("hello world"), "\"hello world\"");
        assert_eq!(quote_win_arg(r#"C:\My Path\"#), r#""C:\My Path\\""#);
        assert_eq!(quote_win_arg(r#"a"b"#), r#""a\"b""#);
    }

    #[test]
    fn parse_halcyon_tasks_from_schtasks_csv_filters_dedupes_and_ignores_subfolders() {
        let csv = concat!(
            "\"\\HalcyonAutostart\",\"N/A\",\"Ready\"\r\n",
            "\"\\HalcyonAutostart\",\"N/A\",\"Ready\"\r\n",
            "\"\\HalcyonGachaDailies\",\"4/12/2026 4:00:00 AM\",\"Ready\"\r\n",
            "\"\\HermesGachaDailies\",\"N/A\",\"Disabled\"\r\n",
            "\"\\HalcyonRoutine_daily_fast\",\"4/12/2026 4:00:00 AM\",\"Ready\"\r\n",
            "\"\\halcyonroutine_weekly\",\"4/12/2026 5:00:00 AM\",\"Ready\"\r\n",
            "\"\\Microsoft\\Windows\\HalcyonAutostart\",\"N/A\",\"Ready\"\r\n",
            "\"\\OtherAppTask\",\"N/A\",\"Ready\"\r\n",
            "\"\\HalcyonOther\",\"N/A\",\"Ready\"\r\n",
        );
        let found = parse_halcyon_tasks_from_schtasks_csv(csv);
        assert_eq!(
            found,
            vec![
                "HalcyonAutostart",
                "HalcyonGachaDailies",
                "HermesGachaDailies",
                "HalcyonRoutine_daily_fast",
                "halcyonroutine_weekly",
            ]
        );
        assert!(parse_halcyon_tasks_from_schtasks_csv("").is_empty());
        assert!(parse_halcyon_tasks_from_schtasks_csv("\"\\OtherTask\",\"N/A\",\"Ready\"\n").is_empty());
    }

    #[test]
    fn uninstall_registrations_script_keeps_per_user_cleanup_separate_from_tasks() {
        let ps = uninstall_registrations_script();
        assert!(ps.contains("Start Menu\\Programs\\Halcyon.lnk"));
        assert!(ps.contains("HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run"));
        assert!(!ps.contains("ScheduledTask"));
    }
}
