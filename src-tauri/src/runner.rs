use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use crate::events::{ActivityProgressEvent, EventSink};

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

pub fn hidden_cmd(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

static RESOLVED_PWSH: OnceLock<String> = OnceLock::new();
static TEMP_PATH_SEQ: AtomicU64 = AtomicU64::new(1);

struct TempPathGuard {
    path: PathBuf,
    is_dir: bool,
}

impl TempPathGuard {
    fn new_file(prefix: &str, ext: &str) -> Self {
        let seq = TEMP_PATH_SEQ.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "{prefix}_{}_{seq}.{ext}",
            std::process::id()
        ));
        Self {
            path,
            is_dir: false,
        }
    }

    fn new_dir(prefix: &str) -> Result<Self, String> {
        let seq = TEMP_PATH_SEQ.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "{prefix}_{}_{seq}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(&path)
            .map_err(|e| format!("Failed to create temp update folder: {e}"))?;
        Ok(Self { path, is_dir: true })
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempPathGuard {
    fn drop(&mut self) {
        if self.is_dir {
            let _ = fs::remove_dir_all(&self.path);
        } else {
            let _ = fs::remove_file(&self.path);
        }
    }
}

#[cfg(windows)]
mod win_ffi {
    use std::collections::{HashMap, HashSet, VecDeque};
    use std::ffi::{c_void, OsStr};
    use std::os::windows::ffi::OsStrExt;

    pub const NORMAL_PRIORITY_CLASS: u32 = 0x0000_0020;
    pub const BELOW_NORMAL_PRIORITY_CLASS: u32 = 0x0000_4000;
    pub const ABOVE_NORMAL_PRIORITY_CLASS: u32 = 0x0000_8000;
    pub const PROCESS_SET_INFORMATION: u32 = 0x0200;

    const SW_HIDE: i32 = 0;

    const TIME_ZONE_ID_STANDARD: u32 = 1;
    const TIME_ZONE_ID_DAYLIGHT: u32 = 2;
    const TIME_ZONE_ID_INVALID: u32 = 0xFFFF_FFFF;

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct SystemTimeWin {
        pub w_year: u16,
        pub w_month: u16,
        pub w_day_of_week: u16,
        pub w_day: u16,
        pub w_hour: u16,
        pub w_minute: u16,
        pub w_second: u16,
        pub w_milliseconds: u16,
    }

    impl SystemTimeWin {
        pub const fn zeroed() -> Self {
            Self {
                w_year: 0,
                w_month: 0,
                w_day_of_week: 0,
                w_day: 0,
                w_hour: 0,
                w_minute: 0,
                w_second: 0,
                w_milliseconds: 0,
            }
        }
    }

    #[repr(C)]
    struct TimeZoneInformation {
        bias: i32,
        standard_name: [u16; 32],
        standard_date: SystemTimeWin,
        standard_bias: i32,
        daylight_name: [u16; 32],
        daylight_date: SystemTimeWin,
        daylight_bias: i32,
    }

    #[repr(C)]
    struct VsFixedFileInfo {
        dw_signature: u32,
        dw_struc_version: u32,
        dw_file_version_ms: u32,
        dw_file_version_ls: u32,
        dw_product_version_ms: u32,
        dw_product_version_ls: u32,
        dw_file_flags_mask: u32,
        dw_file_flags: u32,
        dw_file_os: u32,
        dw_file_type: u32,
        dw_file_subtype: u32,
        dw_file_date_ms: u32,
        dw_file_date_ls: u32,
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetLocalTime(lp_system_time: *mut SystemTimeWin);
        fn GetTimeZoneInformation(lp_time_zone_information: *mut TimeZoneInformation) -> u32;
        fn GetCurrentProcess() -> *mut c_void;
        fn OpenProcess(dw_desired_access: u32, b_inherit_handle: i32, dw_process_id: u32) -> *mut c_void;
        fn SetPriorityClass(h_process: *mut c_void, dw_priority_class: u32) -> i32;
        fn CloseHandle(h_object: *mut c_void) -> i32;
    }

    #[link(name = "user32")]
    unsafe extern "system" {
        fn EnumWindows(
            lp_enum_func: unsafe extern "system" fn(*mut c_void, isize) -> i32,
            l_param: isize,
        ) -> i32;
        fn GetWindowThreadProcessId(h_wnd: *mut c_void, lpdw_process_id: *mut u32) -> u32;
        fn IsWindowVisible(h_wnd: *mut c_void) -> i32;
        fn ShowWindowAsync(h_wnd: *mut c_void, n_cmd_show: i32) -> i32;
    }

    #[link(name = "version")]
    unsafe extern "system" {
        fn GetFileVersionInfoSizeW(lptstr_filename: *const u16, lpdw_handle: *mut u32) -> u32;
        fn GetFileVersionInfoW(
            lptstr_filename: *const u16,
            dw_handle: u32,
            dw_len: u32,
            lp_data: *mut c_void,
        ) -> i32;
        fn VerQueryValueW(
            p_block: *const c_void,
            lp_sub_block: *const u16,
            lplp_buffer: *mut *mut c_void,
            pu_len: *mut u32,
        ) -> i32;
    }

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    pub fn local_iso_timestamp() -> String {
        let mut st = SystemTimeWin::zeroed();
        let mut tzi = TimeZoneInformation {
            bias: 0,
            standard_name: [0u16; 32],
            standard_date: SystemTimeWin::zeroed(),
            standard_bias: 0,
            daylight_name: [0u16; 32],
            daylight_date: SystemTimeWin::zeroed(),
            daylight_bias: 0,
        };
        let tz_id = unsafe {
            GetLocalTime(&mut st);
            GetTimeZoneInformation(&mut tzi)
        };
        // Win32 Bias convention: UTC = local + bias => local offset from UTC is -effective_bias.
        let effective_bias = match tz_id {
            TIME_ZONE_ID_STANDARD => tzi.bias.saturating_add(tzi.standard_bias),
            TIME_ZONE_ID_DAYLIGHT => tzi.bias.saturating_add(tzi.daylight_bias),
            TIME_ZONE_ID_INVALID => 0,
            _ => tzi.bias,
        };
        let offset_mins = -effective_bias;
        let sign = if offset_mins >= 0 { '+' } else { '-' };
        let abs_mins = offset_mins.unsigned_abs();
        let off_h = abs_mins / 60;
        let off_m = abs_mins % 60;
        format!(
            "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.{:03}{}{:02}:{:02}",
            st.w_year,
            st.w_month,
            st.w_day,
            st.w_hour,
            st.w_minute,
            st.w_second,
            st.w_milliseconds,
            sign,
            off_h,
            off_m
        )
    }

    pub fn local_weekday() -> u8 {
        let mut st = SystemTimeWin::zeroed();
        unsafe {
            GetLocalTime(&mut st);
        }
        (st.w_day_of_week % 7) as u8
    }

    pub fn set_current_process_priority(priority_class: u32) {
        unsafe {
            let h = GetCurrentProcess();
            let _ = SetPriorityClass(h, priority_class);
        }
    }

    pub fn set_pid_priority(pid: u32, priority_class: u32) {
        unsafe {
            let h = OpenProcess(PROCESS_SET_INFORMATION, 0, pid);
            if !h.is_null() {
                let _ = SetPriorityClass(h, priority_class);
                CloseHandle(h);
            }
        }
    }

    pub fn query_exe_product_version(path: &str) -> Option<String> {
        let wide_path = to_wide(path);
        let mut handle: u32 = 0;
        let size = unsafe { GetFileVersionInfoSizeW(wide_path.as_ptr(), &mut handle) };
        if size == 0 {
            return None;
        }
        let mut buf = vec![0u8; size as usize];
        let ok = unsafe {
            GetFileVersionInfoW(
                wide_path.as_ptr(),
                0,
                size,
                buf.as_mut_ptr() as *mut c_void,
            )
        };
        if ok == 0 {
            return None;
        }

        // Collect (lang, codepage) pairs from \VarFileInfo\Translation plus common defaults
        let mut pairs: Vec<(u16, u16)> = Vec::new();
        let trans_query = to_wide(r"\VarFileInfo\Translation");
        let mut trans_ptr: *mut c_void = std::ptr::null_mut();
        let mut trans_len: u32 = 0;
        if unsafe {
            VerQueryValueW(
                buf.as_ptr() as *const c_void,
                trans_query.as_ptr(),
                &mut trans_ptr,
                &mut trans_len,
            )
        } != 0
            && !trans_ptr.is_null()
            && trans_len >= 4
        {
            let count = (trans_len as usize) / 4;
            let raw = unsafe { std::slice::from_raw_parts(trans_ptr as *const u16, count * 2) };
            for chunk in raw.chunks_exact(2) {
                let pair = (chunk[0], chunk[1]);
                if !pairs.contains(&pair) {
                    pairs.push(pair);
                }
            }
        }
        for fallback in [(0x0409u16, 0x04B0u16), (0x0000u16, 0x04B0u16), (0x0409u16, 0x04E4u16)] {
            if !pairs.contains(&fallback) {
                pairs.push(fallback);
            }
        }

        for (lang, cp) in pairs {
            let sub_block = to_wide(&format!(
                r"\StringFileInfo\{lang:04x}{cp:04x}\ProductVersion"
            ));
            let mut val_ptr: *mut c_void = std::ptr::null_mut();
            let mut val_len: u32 = 0;
            let found = unsafe {
                VerQueryValueW(
                    buf.as_ptr() as *const c_void,
                    sub_block.as_ptr(),
                    &mut val_ptr,
                    &mut val_len,
                )
            };
            if found != 0 && !val_ptr.is_null() && val_len > 0 {
                let wide_val =
                    unsafe { std::slice::from_raw_parts(val_ptr as *const u16, val_len as usize) };
                let end = wide_val
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(wide_val.len());
                let s = String::from_utf16_lossy(&wide_val[..end]);
                let trimmed = s.trim();
                if !trimmed.is_empty() {
                    return Some(trimmed.split('+').next().unwrap_or(trimmed).to_string());
                }
            }
        }

        // Fallback to VS_FIXEDFILEINFO ProductVersion
        let root_query = to_wide(r"\");
        let mut ffi_ptr: *mut c_void = std::ptr::null_mut();
        let mut ffi_len: u32 = 0;
        if unsafe {
            VerQueryValueW(
                buf.as_ptr() as *const c_void,
                root_query.as_ptr(),
                &mut ffi_ptr,
                &mut ffi_len,
            )
        } != 0
            && !ffi_ptr.is_null()
            && (ffi_len as usize) >= std::mem::size_of::<VsFixedFileInfo>()
        {
            let info = unsafe { &*(ffi_ptr as *const VsFixedFileInfo) };
            if info.dw_signature == 0xFEEF_04BD {
                let major = info.dw_product_version_ms >> 16;
                let minor = info.dw_product_version_ms & 0xFFFF;
                let patch = info.dw_product_version_ls >> 16;
                let build = info.dw_product_version_ls & 0xFFFF;
                if build > 0 {
                    return Some(format!("{major}.{minor}.{patch}.{build}"));
                }
                return Some(format!("{major}.{minor}.{patch}"));
            }
        }

        None
    }

    const EXCLUDED_GAME_AND_HOST_EXES: &[&str] = &[
        "genshinimpact.exe",
        "yuanshen.exe",
        "starrail.exe",
        "zenlesszonezero.exe",
        "bh3.exe",
        "arknights.exe",
        "arknights_en_gamelauncher.exe",
        "endfield.exe",
        "nikke.exe",
        "nikke_launcher.exe",
        "tbs_browser.exe",
        "client-win64-shipping.exe",
        "wuthering waves.exe",
        "morimens.exe",
        "collapse.exe",
        "launcher.exe",
        "hyp.exe",
        "steam.exe",
        "steamwebhelper.exe",
        "hd-player.exe",
        "mumuplayer.exe",
        "mumunxmain.exe",
        "mumunxdevice.exe",
        "mumuvmmheadless.exe",
        "nemuplayer.exe",
        "nemuheadless.exe",
        "dnplayer.exe",
        "ldvboxheadless.exe",
        "memu.exe",
        "halcyon.exe",
        "explorer.exe",
        "dwm.exe",
    ];

    fn is_excluded_exe(exe_lower: &str) -> bool {
        EXCLUDED_GAME_AND_HOST_EXES.contains(&exe_lower)
    }

    unsafe extern "system" fn enum_hide_bot_window(hwnd: *mut c_void, l_param: isize) -> i32 {
        unsafe {
            if IsWindowVisible(hwnd) == 0 {
                return 1;
            }
            let target_pids = &*(l_param as *const HashSet<u32>);
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid != 0 && target_pids.contains(&pid) {
                let _ = ShowWindowAsync(hwnd, SW_HIDE);
            }
        }
        1
    }

    /// Hide any visible top-level windows belonging to `root_pid`'s bot descendant tree
    /// or known bot executables for the target game, while strictly excluding game,
    /// emulator, and Halcyon windows.
    pub fn hide_bot_windows_once(root_pid: u32, extra_bot_exes: &[&str]) {
        use crate::game_tracker::win_proc;

        let snap = unsafe { win_proc::CreateToolhelp32Snapshot(win_proc::TH32CS_SNAPPROCESS, 0) };
        if snap.is_null() || snap == win_proc::INVALID_HANDLE_VALUE {
            return;
        }

        let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
        let mut exe_by_pid: HashMap<u32, String> = HashMap::new();
        let mut target_pids: HashSet<u32> = HashSet::new();

        let mut entry = win_proc::ProcessEntry32W::zeroed();
        if unsafe { win_proc::Process32FirstW(snap, &mut entry) } != 0 {
            loop {
                let end = entry
                    .sz_exe_file
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(entry.sz_exe_file.len());
                let exe_lower = String::from_utf16_lossy(&entry.sz_exe_file[..end]).to_ascii_lowercase();
                let pid = entry.th32_process_id;
                let ppid = entry.th32_parent_process_id;

                children.entry(ppid).or_default().push(pid);
                if extra_bot_exes.contains(&exe_lower.as_str()) && !is_excluded_exe(&exe_lower) {
                    target_pids.insert(pid);
                }
                exe_by_pid.insert(pid, exe_lower);

                entry.dw_size = std::mem::size_of::<win_proc::ProcessEntry32W>() as u32;
                if unsafe { win_proc::Process32NextW(snap, &mut entry) } == 0 {
                    break;
                }
            }
        }
        unsafe {
            win_proc::CloseHandle(snap);
        }

        // BFS down from root_pid, pruning any game/emulator subtree
        let mut queue: VecDeque<u32> = VecDeque::new();
        let mut seen: HashSet<u32> = HashSet::new();
        if root_pid > 0 {
            queue.push_back(root_pid);
            seen.insert(root_pid);
        }
        while let Some(cur) = queue.pop_front() {
            if let Some(kids) = children.get(&cur) {
                for &kid in kids {
                    if !seen.insert(kid) {
                        continue;
                    }
                    let excluded = exe_by_pid
                        .get(&kid)
                        .map(|n| is_excluded_exe(n))
                        .unwrap_or(false);
                    if excluded {
                        continue;
                    }
                    target_pids.insert(kid);
                    queue.push_back(kid);
                }
            }
        }

        if target_pids.is_empty() {
            return;
        }

        unsafe {
            let _ = EnumWindows(
                enum_hide_bot_window,
                (&target_pids as *const HashSet<u32>) as isize,
            );
        }
    }
}

pub(crate) struct BotWindowHiderGuard {
    stop: Arc<AtomicBool>,
}

impl Drop for BotWindowHiderGuard {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

#[cfg(windows)]
fn bot_exes_for_game(game: &str) -> &'static [&'static str] {
    match game {
        "GenshinImpact" => &["bettergi.exe"],
        "StarRail" => &["m7a.exe", "march7th assistant.exe", "march7th launcher.exe"],
        "ZenlessZoneZero" => &["onedragon-runtimelauncher.exe", "onedragon-launcher.exe"],
        "Arknights" => &["maa.exe"],
        "Endfield" => &["maaend.exe"],
        "Nikke" => &["nkas.exe"],
        "FateGrandOrder" => &["maafgo.exe", "mxu.exe"],
        "WutheringWaves" => &["ok-ww.exe"],
        _ => &[
            "bettergi.exe",
            "m7a.exe",
            "march7th assistant.exe",
            "march7th launcher.exe",
            "onedragon-runtimelauncher.exe",
            "onedragon-launcher.exe",
            "maa.exe",
            "maaend.exe",
            "nkas.exe",
            "maafgo.exe",
            "mxu.exe",
            "ok-ww.exe",
        ],
    }
}

pub(crate) fn spawn_bot_window_hider(root_pid: u32, game: &str) -> BotWindowHiderGuard {
    let stop = Arc::new(AtomicBool::new(false));
    #[cfg(windows)]
    {
        let stop_flag = Arc::clone(&stop);
        let extra_exes = bot_exes_for_game(game);
        let _ = thread::Builder::new()
            .name("halcyon-bot-window-hider".to_string())
            .spawn(move || {
                let started = Instant::now();
                while !stop_flag.load(Ordering::Relaxed) {
                    win_ffi::hide_bot_windows_once(root_pid, extra_exes);
                    let interval = if started.elapsed() < Duration::from_secs(12) {
                        Duration::from_millis(60)
                    } else {
                        Duration::from_millis(220)
                    };
                    thread::sleep(interval);
                }
            });
    }
    #[cfg(not(windows))]
    {
        let _ = (root_pid, game);
    }
    BotWindowHiderGuard { stop }
}

pub(crate) fn runner_supports_hide_bot_windows() -> bool {
    fs::read_to_string(crate::setup_manager::runner_script_path())
        .map(|s| s.to_ascii_lowercase().contains("hidebotwindows"))
        .unwrap_or(false)
}

pub fn resolve_pwsh() -> &'static str {
    RESOLVED_PWSH
        .get_or_init(|| {
            // Check standard PowerShell 7 installation locations first (0 process spawns)
            for candidate in [
                r"C:\Program Files\PowerShell\7\pwsh.exe",
                r"C:\Program Files (x86)\PowerShell\7\pwsh.exe",
            ] {
                if Path::new(candidate).is_file() {
                    return candidate.to_string();
                }
            }
            if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
                let user_pwsh = PathBuf::from(local_app)
                    .join("Microsoft")
                    .join("PowerShell")
                    .join("7")
                    .join("pwsh.exe");
                if user_pwsh.is_file() {
                    return user_pwsh.to_string_lossy().to_string();
                }
            }
            if let Some(path_var) = std::env::var_os("PATH") {
                for dir in std::env::split_paths(&path_var) {
                    let cand = dir.join("pwsh.exe");
                    if cand.is_file() {
                        return cand.to_string_lossy().to_string();
                    }
                }
            }
            "powershell.exe".to_string()
        })
        .as_str()
}

pub(crate) fn now_iso_like() -> String {
    #[cfg(windows)]
    {
        win_ffi::local_iso_timestamp()
    }
    #[cfg(not(windows))]
    {
        let secs = now_unix_secs_runner();
        format!("{secs}")
    }
}

pub(crate) fn current_local_weekday_win() -> u8 {
    #[cfg(windows)]
    {
        win_ffi::local_weekday()
    }
    #[cfg(not(windows))]
    {
        let days = (now_unix_secs_runner() / 86400) as i64;
        // 1970-01-01 was Thursday (4)
        ((days + 4).rem_euclid(7)) as u8
    }
}

pub fn scan_environment_sync() -> EnvironmentScan {
    let custom_paths = crate::setup_manager::load_paths_config_sync();
    let root_path = PathBuf::from(&custom_paths.automation_root);
    let shots_dir = root_path.join("screenshots");
    let defs: [(&str, &str, &str, &str, String, String); 9] = [
        (
            "GenshinImpact",
            "Genshin Impact",
            "BetterGI",
            r"D:\Collapse\GIGlb\Genshin Impact game\GenshinImpact.exe",
            crate::setup_manager::default_bot_exe_for_root(&root_path, "GenshinImpact"),
            shots_dir
                .join("latest_GenshinImpact.png")
                .to_string_lossy()
                .to_string(),
        ),
        (
            "StarRail",
            "Honkai: Star Rail",
            "March7thAssistant",
            r"D:\Collapse\SRGlb\Games\StarRail.exe",
            crate::setup_manager::default_bot_exe_for_root(&root_path, "StarRail"),
            shots_dir
                .join("latest_StarRail.png")
                .to_string_lossy()
                .to_string(),
        ),
        (
            "ZenlessZoneZero",
            "Zenless Zone Zero",
            "OneDragon",
            r"D:\Collapse\ZZZGlb\ZenlessZoneZero Game\ZenlessZoneZero.exe",
            crate::setup_manager::default_bot_exe_for_root(&root_path, "ZenlessZoneZero"),
            shots_dir
                .join("latest_ZenlessZoneZero.png")
                .to_string_lossy()
                .to_string(),
        ),
        (
            "Endfield",
            "Arknights: Endfield",
            "MaaEnd",
            r"D:\GRYPHLINK\games\EndField Game\Endfield.exe",
            crate::setup_manager::default_bot_exe_for_root(&root_path, "Endfield"),
            shots_dir
                .join("latest_Endfield.png")
                .to_string_lossy()
                .to_string(),
        ),
        (
            "Arknights",
            "Arknights",
            "MAA",
            r"D:\YostarGames\Arknights_EN\Arknights.exe",
            crate::setup_manager::default_bot_exe_for_root(&root_path, "Arknights"),
            shots_dir
                .join("latest_Arknights.png")
                .to_string_lossy()
                .to_string(),
        ),
        (
            "Nikke",
            "Goddess of Victory: NIKKE",
            "NIKKEAutoScript",
            r"D:\NIKKE\NIKKE\game\nikke.exe",
            crate::setup_manager::default_bot_exe_for_root(&root_path, "Nikke"),
            shots_dir
                .join("latest_Nikke.png")
                .to_string_lossy()
                .to_string(),
        ),
        (
            "Morimens",
            "Morimens",
            "Launcher",
            r"D:\SteamLibrary\steamapps\common\Morimens\Morimens.exe",
            String::new(),
            String::new(),
        ),
        (
            "WutheringWaves",
            "Wuthering Waves",
            "Launcher",
            r"C:\Wuthering Waves\Wuthering Waves Game\Wuthering Waves.exe",
            String::new(),
            String::new(),
        ),
        (
            "FateGrandOrder",
            "Fate/Grand Order",
            "MaaFgo",
            "",
            crate::setup_manager::default_bot_exe_for_root(&root_path, "FateGrandOrder"),
            shots_dir
                .join("latest_FateGrandOrder.png")
                .to_string_lossy()
                .to_string(),
        ),
    ];

    let games = defs
        .into_iter()
        .map(|(id, display_name, bot_name, default_game_exe, default_bot_exe, latest_shot)| {
            let override_entry = custom_paths.games.get(id);
            let mut game_exe = override_entry
                .map(|o| o.game_exe.trim())
                .filter(|s| !s.is_empty())
                .unwrap_or(default_game_exe)
                .to_string();
            if id == "Morimens" && !Path::new(&game_exe).exists() {
                for drive in ["C:", "D:", "E:", "F:"] {
                    for rel in [
                        r"SteamLibrary\steamapps\common\Morimens\Morimens.exe",
                        r"Program Files (x86)\Steam\steamapps\common\Morimens\Morimens.exe",
                        r"Steam\steamapps\common\Morimens\Morimens.exe",
                        r"Games\Morimens\Morimens.exe",
                    ] {
                        let cand = format!(r"{drive}\{rel}");
                        if Path::new(&cand).exists() {
                            game_exe = cand;
                            break;
                        }
                    }
                    if Path::new(&game_exe).exists() {
                        break;
                    }
                }
            }
            if id == "WutheringWaves" && !Path::new(&game_exe).exists() {
                for drive in ["C:", "D:", "E:", "F:"] {
                    for rel in [
                        r"Wuthering Waves\Wuthering Waves Game\Wuthering Waves.exe",
                        r"Wuthering Waves\Wuthering Waves Game\Client\Binaries\Win64\Client-Win64-Shipping.exe",
                        r"Wuthering Waves\launcher.exe",
                        r"Program Files\Wuthering Waves\Wuthering Waves Game\Wuthering Waves.exe",
                        r"Program Files\Wuthering Waves\launcher.exe",
                        r"Program Files\Epic Games\WutheringWavesj3oWh\Wuthering Waves Game\Wuthering Waves.exe",
                        r"Games\Wuthering Waves\Wuthering Waves Game\Wuthering Waves.exe",
                        r"SteamLibrary\steamapps\common\Wuthering Waves\Wuthering Waves Game\Wuthering Waves.exe",
                        r"Program Files (x86)\Steam\steamapps\common\Wuthering Waves\Wuthering Waves Game\Wuthering Waves.exe",
                    ] {
                        let cand = format!(r"{drive}\{rel}");
                        if Path::new(&cand).exists() {
                            game_exe = cand;
                            break;
                        }
                    }
                    if Path::new(&game_exe).exists() {
                        break;
                    }
                }
            }
            if id == "FateGrandOrder" && !Path::new(&game_exe).exists() {
                if let Some(found) = crate::setup_manager::detect_fgo_emulator_exe() {
                    game_exe = found;
                }
            }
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
                        "FateGrandOrder" => find_maafgo_exe()
                            .map(|p| p.to_string_lossy().to_string())
                            .unwrap_or_else(|| cb.to_string()),
                        _ => cb.to_string(),
                    }
                }
            } else {
                match id {
                    "Endfield" => find_maaend_exe()
                        .map(|p| p.to_string_lossy().to_string())
                        .unwrap_or(default_bot_exe),
                    "Nikke" => find_nkas_exe()
                        .map(|p| p.to_string_lossy().to_string())
                        .unwrap_or(default_bot_exe),
                    "FateGrandOrder" => find_maafgo_exe()
                        .map(|p| p.to_string_lossy().to_string())
                        .unwrap_or(default_bot_exe),
                    _ => default_bot_exe,
                }
            };
            GameProbe {
                id: id.to_string(),
                display_name: display_name.to_string(),
                bot_name: bot_name.to_string(),
                game_detected: Path::new(&game_exe).exists(),
                game_exe,
                bot_detected: !resolved_bot_exe.is_empty() && Path::new(&resolved_bot_exe).exists(),
                bot_exe: resolved_bot_exe,
                latest_screenshot: if !latest_shot.is_empty() && Path::new(&latest_shot).exists() {
                    Some(latest_shot)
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

pub fn get_run_history_sync() -> RunHistoryResponse {
    let logs = crate::setup_manager::logs_dir();
    let latest_path = logs.join("latest.json");
    let latest = parse_run_file(&latest_path);

    let mut run_files: Vec<PathBuf> = fs::read_dir(&logs)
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

const TAIL_INITIAL_CHUNK: u64 = 256 * 1024; // 256 KiB
const LOG_MAX_READ_BYTES: u64 = 2 * 1024 * 1024; // 2 MiB
const MAX_SCREENSHOT_BYTES: u64 = 16 * 1024 * 1024; // 16 MiB

fn read_tail_lines(path: &Path, max_lines: usize) -> Result<String, String> {
    let mut file = fs::File::open(path).map_err(|e| format!("Failed to read log file: {e}"))?;
    let file_len = file
        .metadata()
        .map_err(|e| format!("Failed to inspect log file: {e}"))?
        .len();
    if file_len == 0 || max_lines == 0 {
        return Ok(String::new());
    }

    let max_window = LOG_MAX_READ_BYTES.min(file_len);
    let mut window = TAIL_INITIAL_CHUNK.min(max_window);
    let mut buf = Vec::new();
    let mut truncated_start;

    loop {
        buf.clear();
        truncated_start = window < file_len;
        if truncated_start {
            file.seek(SeekFrom::End(-(window as i64)))
                .map_err(|e| format!("Failed to seek log file: {e}"))?;
        } else {
            file.seek(SeekFrom::Start(0))
                .map_err(|e| format!("Failed to seek log file: {e}"))?;
        }
        file.by_ref()
            .take(window)
            .read_to_end(&mut buf)
            .map_err(|e| format!("Failed to read log file: {e}"))?;

        let newline_count = buf.iter().filter(|&&b| b == b'\n').count();
        if newline_count > max_lines || window >= max_window {
            break;
        }
        window = (window * 2).min(max_window);
    }

    let slice = if truncated_start {
        if let Some(pos) = buf.iter().position(|&b| b == b'\n') {
            &buf[pos + 1..]
        } else {
            &buf[..]
        }
    } else {
        &buf[..]
    };

    let text = String::from_utf8_lossy(slice);
    let text = text.trim_start_matches('\u{feff}');
    let lines: Vec<&str> = text.lines().collect();
    let start = lines.len().saturating_sub(max_lines);
    Ok(lines[start..].join("\n"))
}

pub fn read_run_log_sync(path: String) -> Result<LogFileContent, String> {
    let target = PathBuf::from(&path);
    if !target.exists() {
        return Err("Log file not found".to_string());
    }
    let normalized = path.to_lowercase();
    let logs_root = crate::setup_manager::logs_dir().to_string_lossy().to_lowercase();
    if !normalized.starts_with(&logs_root) {
        return Err("Path outside logs directory".to_string());
    }
    let mut file = fs::File::open(&target).map_err(|e| format!("Failed to read log: {e}"))?;
    let file_len = file
        .metadata()
        .map_err(|e| format!("Failed to inspect log: {e}"))?
        .len();
    let content = if file_len <= LOG_MAX_READ_BYTES {
        let mut buf = Vec::with_capacity(file_len as usize);
        file.read_to_end(&mut buf)
            .map_err(|e| format!("Failed to read log: {e}"))?;
        String::from_utf8_lossy(&buf)
            .trim_start_matches('\u{feff}')
            .to_string()
    } else {
        file.seek(SeekFrom::End(-(LOG_MAX_READ_BYTES as i64)))
            .map_err(|e| format!("Failed to seek log: {e}"))?;
        let mut buf = Vec::with_capacity(LOG_MAX_READ_BYTES as usize);
        file.take(LOG_MAX_READ_BYTES)
            .read_to_end(&mut buf)
            .map_err(|e| format!("Failed to read log: {e}"))?;
        let slice = if let Some(pos) = buf.iter().position(|&b| b == b'\n') {
            &buf[pos + 1..]
        } else {
            &buf[..]
        };
        String::from_utf8_lossy(slice)
            .trim_start_matches('\u{feff}')
            .to_string()
    };
    Ok(LogFileContent { path, content })
}

pub fn read_bot_log_sync(game: String) -> Result<LogFileContent, String> {
    let bots = crate::setup_manager::bots_dir();
    let target: PathBuf = match game.as_str() {
        "GenshinImpact" => {
            let dir = bots.join("BetterGI").join("BetterGI").join("log");
            let mut files: Vec<PathBuf> = fs::read_dir(&dir)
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
            let dir = bots
                .join("March7thAssistant")
                .join("March7thAssistant_full")
                .join("logs");
            let mut files: Vec<PathBuf> = fs::read_dir(&dir)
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
        "ZenlessZoneZero" => find_onedragon_dir()
            .unwrap_or_else(|| {
                bots.join("OneDragon-Env")
                    .join("ZenlessZoneZero-OneDragon-v2.6.1-Full-Environment")
            })
            .join(".log")
            .join("log.txt"),
        "Endfield" => {
            let base = bots.join("MaaEnd");
            let candidates = [
                base.join("debug").join("maa.log"),
                base.join("logs").join("maa.log"),
            ];
            candidates
                .into_iter()
                .find(|p| p.exists())
                .unwrap_or_else(|| base.join("debug").join("maa.log"))
        }
        "Arknights" => {
            let base = bots.join("MAA");
            let candidates = [
                base.join("debug").join("gui.log"),
                base.join("debug").join("asst.log"),
            ];
            candidates
                .into_iter()
                .find(|p| p.exists())
                .unwrap_or_else(|| base.join("debug").join("gui.log"))
        }
        "Nikke" => {
            let dir = find_nkas_root()
                .map(|r| r.join("log"))
                .unwrap_or_else(|| bots.join("NKAS").join("log"));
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
        "FateGrandOrder" => {
            let base = bots.join("MaaFgo");
            let candidates = [
                base.join("debug").join("maa.log"),
                base.join("logs").join("maa.log"),
                base.join("debug").join("gui.log"),
            ];
            candidates
                .into_iter()
                .find(|p| p.exists())
                .unwrap_or_else(|| base.join("debug").join("maa.log"))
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

pub fn open_automation_folder_sync() -> Result<(), String> {
    let root = crate::setup_manager::automation_root_dir();
    if !root.exists() {
        return Err(format!("Folder not found: {}", root.display()));
    }
    Command::new("explorer.exe")
        .arg(&root)
        .spawn()
        .map_err(|e| format!("Failed to open folder: {e}"))?;
    Ok(())
}

fn find_seven_zip() -> Option<String> {
    let dynamic_m7a = crate::setup_manager::bots_dir()
        .join("March7thAssistant")
        .join("March7thAssistant_full")
        .join("assets")
        .join("binary")
        .join("7za.exe");
    if dynamic_m7a.exists() {
        return Some(dynamic_m7a.to_string_lossy().to_string());
    }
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
    let bots = crate::setup_manager::bots_dir();
    let candidates = [
        bots.join("run_endfield_dailies.cmd"),
        bots.join("MaaEnd").join("MaaEnd.exe"),
        bots.join("MaaEnd").join("MFAAvalonia.exe"),
        bots.join("MaaEnd").join("MaaPiCli.exe"),
    ];
    candidates.into_iter().find(|p| p.exists())
}

fn find_maafgo_exe() -> Option<PathBuf> {
    let bots = crate::setup_manager::bots_dir();
    let candidates = [
        bots.join("run_fgo_dailies.cmd"),
        bots.join("MaaFgo").join("MaaFgo.exe"),
        bots.join("MaaFgo").join("mxu.exe"),
        bots.join("MaaFgo").join("MFAAvalonia.exe"),
        bots.join("MaaFgo").join("MaaPiCli.exe"),
    ];
    candidates.into_iter().find(|p| p.exists())
}

fn find_nkas_root() -> Option<PathBuf> {
    let base = crate::setup_manager::bots_dir().join("NKAS");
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
        crate::setup_manager::bots_dir().join("run_nikke_dailies.cmd"),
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
    let root = crate::setup_manager::bots_dir().join("OneDragon-Env");
    if let Ok(entries) = fs::read_dir(&root) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() && p.join(".git").exists() {
                return Some(p);
            }
        }
    }
    let fallback = root.join("ZenlessZoneZero-OneDragon-v2.6.1-Full-Environment");
    if fallback.exists() {
        Some(fallback)
    } else {
        None
    }
}

fn fetch_release_json_via_expanded_assets(repo: &str) -> Option<serde_json::Value> {
    let tag = resolve_stable_latest_tag_via_redirect(repo)?;
    let url = format!("https://github.com/{repo}/releases/expanded_assets/{tag}");
    let resp = crate::http_client::get(&url, &[("User-Agent", "Halcyon-App")], 15).ok()?;
    if !(200..300).contains(&resp.status) {
        return None;
    }

    let html = resp.text_lossy();
    let prefix = format!("/{repo}/releases/download/");
    let prefix_lower = prefix.to_ascii_lowercase();
    let html_lower = html.to_ascii_lowercase();

    let mut assets: Vec<serde_json::Value> = Vec::new();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut pos = 0;

    while let Some(rel_idx) = html_lower[pos..].find(&prefix_lower) {
        let start = pos + rel_idx;
        let rest = &html[start..];
        let Some(end_q) = rest.find(['"', '\'', '>', ' ']) else {
            break;
        };
        let href = &rest[..end_q];
        pos = start + end_q;

        if let Some(raw_name) = href.rsplit('/').next() {
            let decoded_name = raw_name
                .split(['?', '#'])
                .next()
                .unwrap_or(raw_name)
                .replace("%2B", "+")
                .replace("%20", " ");
            if !decoded_name.is_empty() && seen.insert(decoded_name.clone()) {
                assets.push(serde_json::json!({
                    "name": decoded_name,
                    "browser_download_url": format!("https://github.com{href}"),
                }));
            }
        }
    }

    if assets.is_empty() {
        return None;
    }

    Some(serde_json::json!({
        "tag_name": tag,
        "assets": assets,
    }))
}

fn fetch_latest_release_json(repo: &str) -> Result<serde_json::Value, String> {
    let url = format!("https://api.github.com/repos/{repo}/releases/latest");
    let resp = crate::http_client::get(
        &url,
        &[
            ("User-Agent", "Halcyon-App"),
            ("Accept", "application/vnd.github+json"),
        ],
        15,
    );

    let last_err = match resp {
        Ok(r) if (200..300).contains(&r.status) => {
            if let Ok(val) = serde_json::from_slice::<serde_json::Value>(&r.body) {
                return Ok(val);
            }
            "Invalid GitHub release response.".to_string()
        }
        Ok(r) => friendly_github_error(&format!("HTTP {}", r.status)),
        Err(e) => friendly_github_error(&e),
    };

    // Zero-rate-limit fallback when api.github.com returns 403/429
    if let Some(fallback) = fetch_release_json_via_expanded_assets(repo) {
        return Ok(fallback);
    }

    Err(if last_err.is_empty() {
        "Could not fetch latest release from GitHub — try again shortly.".to_string()
    } else {
        last_err
    })
}

fn emit_progress(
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

fn should_skip_rel(rel_lower: &str, skip_rel_prefixes: &[&str]) -> bool {
    skip_rel_prefixes.iter().any(|p| {
        let pl = p.to_lowercase();
        rel_lower == pl || rel_lower.starts_with(&format!("{pl}/"))
    })
}

fn count_copy_files(src: &Path, skip_rel_prefixes: &[&str], root: &Path) -> u64 {
    let mut total = 0u64;
    let Ok(entries) = fs::read_dir(src) else {
        return 0;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let rel = path
            .strip_prefix(root)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/")
            .to_lowercase();
        if should_skip_rel(&rel, skip_rel_prefixes) {
            continue;
        }
        if path.is_dir() {
            total += count_copy_files(&path, skip_rel_prefixes, root);
        } else {
            total += 1;
        }
    }
    total
}

fn copy_dir_overlay_progress<F>(
    src: &Path,
    dst: &Path,
    skip_rel_prefixes: &[&str],
    root: &Path,
    copied: &mut u64,
    total: u64,
    last_emit: &mut Instant,
    on_copy: &mut F,
) -> Result<(), String>
where
    F: FnMut(u64, u64),
{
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
        if should_skip_rel(&rel_lower, skip_rel_prefixes) {
            continue;
        }
        let target = dst.join(entry.file_name());
        if path.is_dir() {
            copy_dir_overlay_progress(
                &path,
                &target,
                skip_rel_prefixes,
                root,
                copied,
                total,
                last_emit,
                on_copy,
            )?;
        } else {
            let _ = fs::copy(&path, &target);
            *copied += 1;
            if *copied == total || last_emit.elapsed() >= Duration::from_millis(160) {
                *last_emit = Instant::now();
                on_copy(*copied, total);
            }
        }
    }
    Ok(())
}

fn parse_seven_zip_percent(chunk: &str) -> Option<u8> {
    let bytes = chunk.as_bytes();
    let mut best: Option<u8> = None;
    for (idx, &b) in bytes.iter().enumerate() {
        if b == b'%' && idx > 0 {
            let mut start = idx;
            while start > 0 && bytes[start - 1].is_ascii_digit() {
                start -= 1;
            }
            if start < idx {
                if let Ok(num) = chunk[start..idx].parse::<u16>() {
                    if num <= 100 {
                        best = Some(num as u8);
                    }
                }
            }
        }
    }
    best
}

fn extract_archive_with_progress(
    seven_zip: &str,
    archive_path: &Path,
    stage_dir: &Path,
    asset_name: &str,
    events: Option<&EventSink>,
    activity_key: &str,
    bot_name: &str,
) -> Result<(), String> {
    let mut child = hidden_cmd(seven_zip)
        .args([
            "x",
            "-y",
            "-bsp1",
            &format!("-o{}", stage_dir.to_string_lossy()),
            &archive_path.to_string_lossy(),
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Failed to extract {asset_name}: {e}"))?;

    if let Some(mut stdout) = child.stdout.take() {
        let mut buf = [0u8; 512];
        let mut last_pct: Option<u8> = None;
        let mut last_emit = Instant::now() - Duration::from_secs(1);
        while let Ok(n) = stdout.read(&mut buf) {
            if n == 0 {
                break;
            }
            let text = String::from_utf8_lossy(&buf[..n]);
            if let Some(pct) = parse_seven_zip_percent(&text) {
                if last_pct != Some(pct)
                    && (pct == 100 || last_emit.elapsed() >= Duration::from_millis(180))
                {
                    last_pct = Some(pct);
                    last_emit = Instant::now();
                    emit_progress(
                        events,
                        activity_key,
                        bot_name,
                        "extracting",
                        format!("Extracting {asset_name}…"),
                        Some(pct),
                        0,
                        None,
                        0,
                    );
                }
            }
        }
    }

    let status = child
        .wait()
        .map_err(|e| format!("Failed waiting for 7-Zip on {asset_name}: {e}"))?;
    if !status.success() {
        return Err(format!("Failed to extract {asset_name}."));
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
    activity_key: &str,
    bot_name: &str,
    repo: &str,
    target_dir: &Path,
    process_name: &str,
    asset_matcher: impl Fn(&str) -> bool,
    skip_rel_prefixes: &[&str],
    mirror: Option<&str>,
    events: Option<&EventSink>,
) -> Result<String, String> {
    let seven_zip = find_seven_zip()
        .ok_or_else(|| "7-Zip not found. Install 7-Zip to enable silent updates.".to_string())?;

    emit_progress(
        events,
        activity_key,
        bot_name,
        "checking",
        format!("Fetching latest {bot_name} release from GitHub…"),
        None,
        0,
        None,
        0,
    );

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
    let asset_size_hint = asset
        .get("size")
        .and_then(|v| v.as_u64())
        .filter(|&n| n > 0);
    let raw_download_url = asset
        .get("browser_download_url")
        .and_then(|v| v.as_str())
        .ok_or_else(|| format!("Missing download URL for {asset_name}."))?;
    let download_url = apply_mirror_url(raw_download_url, mirror);

    let tmp_guard = TempPathGuard::new_dir(&format!("halcyon_update_{}", bot_name.to_lowercase()))?;
    let archive_path = tmp_guard.path().join(asset_name);
    let stage_dir = tmp_guard.path().join("stage");

    emit_progress(
        events,
        activity_key,
        bot_name,
        "downloading",
        format!("Downloading {asset_name}"),
        Some(0),
        0,
        asset_size_hint,
        0,
    );

    crate::http_client::download_to_file_with_progress(
        &download_url,
        &[("User-Agent", "Halcyon-App")],
        &archive_path,
        600,
        |downloaded, content_len, speed_bps| {
            let total = content_len.or(asset_size_hint);
            let pct = total
                .filter(|&t| t > 0)
                .map(|t| ((downloaded.saturating_mul(100)) / t).min(100) as u8);
            emit_progress(
                events,
                activity_key,
                bot_name,
                "downloading",
                format!("Downloading {asset_name}"),
                pct,
                downloaded,
                total,
                speed_bps,
            );
        },
    )
    .map_err(|e| format!("Failed to download {asset_name} from release mirror: {e}"))?;

    // Ensure the bot executable isn't locking files
    let _ = hidden_cmd("taskkill.exe")
        .args(["/IM", process_name, "/F"])
        .output();

    emit_progress(
        events,
        activity_key,
        bot_name,
        "extracting",
        format!("Extracting {asset_name}…"),
        Some(0),
        0,
        None,
        0,
    );

    extract_archive_with_progress(
        &seven_zip,
        &archive_path,
        &stage_dir,
        asset_name,
        events,
        activity_key,
        bot_name,
    )?;

    // Unwrap single top-level folder if archive contains one (e.g. BetterGI/ or March7thAssistant_full/)
    let mut copy_root = stage_dir.clone();
    if let Ok(mut entries) = fs::read_dir(&stage_dir) {
        if let Some(Ok(first)) = entries.next() {
            if entries.next().is_none() && first.path().is_dir() {
                copy_root = first.path();
            }
        }
    }

    let total_files = count_copy_files(&copy_root, skip_rel_prefixes, &copy_root);
    emit_progress(
        events,
        activity_key,
        bot_name,
        "installing",
        if total_files > 0 {
            format!("Installing files (0 / {total_files})…")
        } else {
            "Installing files…".to_string()
        },
        if total_files > 0 { Some(0) } else { None },
        0,
        None,
        0,
    );

    let mut copied = 0u64;
    let mut last_copy_emit = Instant::now();
    copy_dir_overlay_progress(
        &copy_root,
        target_dir,
        skip_rel_prefixes,
        &copy_root,
        &mut copied,
        total_files,
        &mut last_copy_emit,
        &mut |done, tot| {
            let pct = if tot > 0 {
                Some(((done.saturating_mul(100)) / tot).min(100) as u8)
            } else {
                None
            };
            emit_progress(
                events,
                activity_key,
                bot_name,
                "installing",
                format!("Installing files ({done} / {tot})…"),
                pct,
                0,
                None,
                0,
            );
        },
    )?;

    emit_progress(
        events,
        activity_key,
        bot_name,
        "done",
        format!("{bot_name} {tag} ready"),
        Some(100),
        0,
        None,
        0,
    );

    Ok(format!("Updated {bot_name} silently to {tag}"))
}

pub(crate) fn update_bot_silent_pub(
    game: String,
    mirror: Option<String>,
    activity_key: Option<&str>,
    events: Option<&EventSink>,
) -> Result<String, String> {
    update_bot_silent_sync(game, mirror, activity_key, events)
}

fn update_bot_silent_sync(
    game: String,
    mirror: Option<String>,
    activity_key: Option<&str>,
    events: Option<&EventSink>,
) -> Result<String, String> {
    let key = activity_key.unwrap_or(game.as_str());
    let mirror_ref = mirror.as_deref();
    match game.as_str() {
        "ZenlessZoneZero" => {
            let dir = find_onedragon_dir()
                .ok_or_else(|| "OneDragon folder not found.".to_string())?;
            let dir_str = dir.to_string_lossy().to_string();

            emit_progress(
                events,
                key,
                "OneDragon",
                "downloading",
                "Fetching latest OneDragon commits via git…",
                None,
                0,
                None,
                0,
            );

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

            emit_progress(
                events,
                key,
                "OneDragon",
                "checking",
                "Resolving latest OneDragon release tag…",
                None,
                0,
                None,
                0,
            );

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

            emit_progress(
                events,
                key,
                "OneDragon",
                "installing",
                format!("Checking out {target_tag}…"),
                None,
                0,
                None,
                0,
            );

            let checkout = hidden_cmd("git")
                .args(["-C", &dir_str, "checkout", "-f", &target_tag])
                .output()
                .map_err(|e| format!("Failed to checkout {target_tag}: {e}"))?;
            if !checkout.status.success() {
                let err = String::from_utf8_lossy(&checkout.stderr).trim().to_string();
                return Err(format!("OneDragon git checkout failed: {err}"));
            }

            emit_progress(
                events,
                key,
                "OneDragon",
                "done",
                format!("OneDragon {target_tag} ready"),
                Some(100),
                0,
                None,
                0,
            );

            Ok(format!("Updated OneDragon silently via git to {target_tag}"))
        }
        "StarRail" => {
            let target = crate::setup_manager::bots_dir()
                .join("March7thAssistant")
                .join("March7thAssistant_full");
            if !target.exists() {
                return Err("March7thAssistant folder not found.".to_string());
            }
            update_from_7z_release(
                key,
                "March7thAssistant",
                "moesnow/March7thAssistant",
                &target,
                "March7th Assistant.exe",
                |name| name.eq_ignore_ascii_case("update.7z"),
                &["config.yaml", "logs"],
                mirror_ref,
                events,
            )
        }
        "GenshinImpact" => {
            let target = crate::setup_manager::bots_dir()
                .join("BetterGI")
                .join("BetterGI");
            if !target.exists() {
                return Err("BetterGI folder not found.".to_string());
            }
            update_from_7z_release(
                key,
                "BetterGI",
                "babalae/better-genshin-impact",
                &target,
                "BetterGI.exe",
                |name| name.to_lowercase().ends_with(".7z"),
                &["User", "log"],
                mirror_ref,
                events,
            )
        }
        "Endfield" => {
            let target = crate::setup_manager::bots_dir().join("MaaEnd");
            if !target.exists() {
                fs::create_dir_all(&target)
                    .map_err(|e| format!("Failed to create MaaEnd folder: {e}"))?;
            }
            update_from_7z_release(
                key,
                "MaaEnd",
                "MaaEnd/MaaEnd",
                &target,
                "MaaEnd.exe",
                |name| {
                    let lower = name.to_lowercase();
                    lower.contains("win-x86_64") && (lower.ends_with(".zip") || lower.ends_with(".7z"))
                },
                &["config", "debug", "logs"],
                mirror_ref,
                events,
            )
        }
        "Arknights" => {
            let target = crate::setup_manager::bots_dir().join("MAA");
            if !target.exists() {
                fs::create_dir_all(&target)
                    .map_err(|e| format!("Failed to create MAA folder: {e}"))?;
            }
            update_from_7z_release(
                key,
                "MAA",
                "MaaAssistantArknights/MaaAssistantArknights",
                &target,
                "MAA.exe",
                |name| {
                    let lower = name.to_lowercase();
                    lower.starts_with("maa-") && lower.contains("win-x64") && lower.ends_with(".zip")
                },
                &["config", "debug", "cache"],
                mirror_ref,
                events,
            )
        }
        "Nikke" => {
            let target = find_nkas_root()
                .unwrap_or_else(|| crate::setup_manager::bots_dir().join("NKAS"));
            if !target.exists() {
                fs::create_dir_all(&target)
                    .map_err(|e| format!("Failed to create NKAS folder: {e}"))?;
            }
            update_from_7z_release(
                key,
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
                events,
            )
        }
        "FateGrandOrder" => {
            let target = crate::setup_manager::bots_dir().join("MaaFgo");
            if !target.exists() {
                fs::create_dir_all(&target)
                    .map_err(|e| format!("Failed to create MaaFgo folder: {e}"))?;
            }
            update_from_7z_release(
                key,
                "MaaFgo",
                "xlxyvergil/MaaFgo",
                &target,
                "MaaFgo.exe",
                |name| {
                    let lower = name.to_lowercase();
                    lower.contains("win-x86_64") && (lower.ends_with(".zip") || lower.ends_with(".7z"))
                },
                &["config", "debug", "logs"],
                mirror_ref,
                events,
            )
        }
        _ => Err(format!("Unknown game: {game}")),
    }
}

fn launch_bot_updater_gui_sync(game: String) -> Result<String, String> {
    let bots = crate::setup_manager::bots_dir();
    let od_dir = find_onedragon_dir().unwrap_or_else(|| {
        bots.join("OneDragon-Env")
            .join("ZenlessZoneZero-OneDragon-v2.6.1-Full-Environment")
    });
    let nkas_dir = find_nkas_root().unwrap_or_else(|| bots.join("NKAS"));
    let (exe, workdir, label): (PathBuf, PathBuf, &str) = match game.as_str() {
        "GenshinImpact" => {
            let d = bots.join("BetterGI").join("BetterGI");
            (d.join("BetterGI.update.exe"), d, "BetterGI Updater")
        }
        "StarRail" => {
            let d = bots.join("March7thAssistant").join("March7thAssistant_full");
            (d.join("March7th Updater.exe"), d, "March7th Updater")
        }
        "ZenlessZoneZero" => (od_dir.join("OneDragon-Launcher.exe"), od_dir, "OneDragon Launcher"),
        "Endfield" => {
            let d = bots.join("MaaEnd");
            (d.join("MaaEnd.exe"), d, "MaaEnd")
        }
        "Arknights" => {
            let d = bots.join("MAA");
            (d.join("MAA.Updater.exe"), d, "MAA Updater")
        }
        "Nikke" => (nkas_dir.join("nkas.exe"), nkas_dir, "NIKKEAutoScript"),
        "FateGrandOrder" => {
            let d = bots.join("MaaFgo");
            (d.join("MaaFgo.exe"), d, "MaaFgo")
        }
        _ => return Err(format!("Unknown game: {game}")),
    };

    if !exe.exists() {
        return Err(format!("{label} not found at {}", exe.display()));
    }

    let exe_str = exe.to_string_lossy();
    let workdir_str = workdir.to_string_lossy();
    let ps = format!(
        "Start-Process -FilePath '{}' -WorkingDirectory '{}' -Verb RunAs",
        exe_str.replace('\'', "''"),
        workdir_str.replace('\'', "''")
    );
    hidden_cmd("powershell.exe")
        .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps])
        .spawn()
        .map_err(|e| format!("Failed to launch {label}: {e}"))?;

    Ok(format!("Launched {label}"))
}

pub fn launch_bot_updater_sync(
    game: String,
    method: Option<String>,
    mirror: Option<String>,
    events: Option<EventSink>,
) -> Result<String, String> {
    let use_launcher = method.as_deref() == Some("launcher");
    if use_launcher {
        launch_bot_updater_gui_sync(game)
    } else {
        let key = game.clone();
        update_bot_silent_sync(game, mirror, Some(&key), events.as_ref())
    }
}

pub fn set_process_low_priority_sync(low: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        let prio = if low {
            win_ffi::BELOW_NORMAL_PRIORITY_CLASS
        } else {
            win_ffi::NORMAL_PRIORITY_CLASS
        };
        win_ffi::set_current_process_priority(prio);
    }
    #[cfg(not(windows))]
    {
        let _ = low;
    }
    Ok(())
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

pub fn list_screenshots_sync() -> Vec<ScreenshotEntry> {
    let prefixes = [
        ("GenshinImpact_", "GenshinImpact"),
        ("StarRail_", "StarRail"),
        ("ZenlessZoneZero_", "ZenlessZoneZero"),
        ("Endfield_", "Endfield"),
        ("Arknights_", "Arknights"),
        ("Nikke_", "Nikke"),
    ];

    let shots_dir = crate::setup_manager::screenshots_dir();
    let mut items: Vec<ScreenshotEntry> = fs::read_dir(&shots_dir)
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

static EXE_VERSION_CACHE: OnceLock<Mutex<HashMap<(PathBuf, SystemTime), Option<String>>>> =
    OnceLock::new();

fn probe_exe_version(path: &str) -> Option<String> {
    let p = Path::new(path);
    let modified = fs::metadata(p).ok()?.modified().ok()?;
    let cache = EXE_VERSION_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    let key = (p.to_path_buf(), modified);

    if let Ok(guard) = cache.lock() {
        if let Some(cached) = guard.get(&key) {
            return cached.clone();
        }
    }

    #[cfg(windows)]
    let version = win_ffi::query_exe_product_version(path);
    #[cfg(not(windows))]
    let version: Option<String> = None;

    if let Ok(mut guard) = cache.lock() {
        if guard.len() >= 128 {
            guard.clear();
        }
        guard.insert(key, version.clone());
    }
    version
}

fn detect_installed_version(game_id: &str) -> Option<String> {
    let bots = crate::setup_manager::bots_dir();
    match game_id {
        "GenshinImpact" => {
            let exe = bots.join("BetterGI").join("BetterGI").join("BetterGI.exe");
            probe_exe_version(&exe.to_string_lossy())
        }
        "StarRail" => {
            let base = bots.join("March7thAssistant").join("March7thAssistant_full");
            let ver_file = base.join("assets").join("config").join("version.txt");
            if let Ok(raw) = fs::read_to_string(&ver_file) {
                let trimmed = raw.trim();
                if !trimmed.is_empty() {
                    return Some(trimmed.to_string());
                }
            }
            let exe = base.join("March7th Assistant.exe");
            probe_exe_version(&exe.to_string_lossy())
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
            let root = bots.join("OneDragon-Env");
            if let Ok(entries) = fs::read_dir(&root) {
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
            let base = bots.join("MaaEnd");
            let iface = base.join("interface.json");
            if let Ok(raw) = fs::read_to_string(&iface) {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if let Some(ver) = v.get("version").and_then(|x| x.as_str()) {
                        let t = ver.trim();
                        if !t.is_empty() && !t.contains("114514") {
                            return Some(t.to_string());
                        }
                    }
                }
            }
            probe_exe_version(&base.join("MaaEnd.exe").to_string_lossy())
        }
        "Arknights" => {
            let base = bots.join("MAA");
            let ver_file = base.join("resource").join("version.json");
            if let Ok(raw) = fs::read_to_string(&ver_file) {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if let Some(ver) = v.get("version").and_then(|x| x.as_str()) {
                        let t = ver.trim();
                        if !t.is_empty() {
                            return Some(t.to_string());
                        }
                    }
                }
            }
            probe_exe_version(&base.join("MAA.exe").to_string_lossy())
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
        "FateGrandOrder" => {
            let base = bots.join("MaaFgo");
            let iface = base.join("interface.json");
            if let Ok(raw) = fs::read_to_string(&iface) {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if let Some(ver) = v.get("version").and_then(|x| x.as_str()) {
                        let t = ver.trim();
                        if !t.is_empty() && !t.contains("114514") {
                            return Some(t.to_string());
                        }
                    }
                }
            }
            probe_exe_version(&base.join("MaaFgo.exe").to_string_lossy())
        }
        _ => None,
    }
}

#[derive(Clone, Deserialize)]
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
    let resp = crate::http_client::get(&url, &[("User-Agent", "Mozilla/5.0")], 8).ok()?;
    if !(200..300).contains(&resp.status) {
        return None;
    }
    let text = resp.text_lossy();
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
    let resp = crate::http_client::get(&url, &[("User-Agent", "Halcyon-App")], 6).ok()?;
    if !(200..300).contains(&resp.status) {
        return None;
    }
    let text = resp.text_lossy();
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

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedBotRelease {
    fetched_at: u64,
    latest_version: Option<String>,
    release_url: String,
    published_at: Option<String>,
    notes: Option<String>,
    notes_en: Option<String>,
}

const BOT_UPDATE_CACHE_TTL_SECS: u64 = 600; // 10 minutes

fn bot_updates_cache_path() -> PathBuf {
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(AUTOMATION_ROOT));
    base.join("Halcyon").join("bot_updates_cache.json")
}

fn load_bot_updates_cache() -> HashMap<String, CachedBotRelease> {
    let path = bot_updates_cache_path();
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<HashMap<String, CachedBotRelease>>(&s).ok())
        .unwrap_or_default()
}

fn save_bot_updates_cache(cache: &HashMap<String, CachedBotRelease>) {
    let path = bot_updates_cache_path();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(text) = serde_json::to_string_pretty(cache) {
        let _ = fs::write(path, text);
    }
}

fn now_unix_secs_runner() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn extract_xml_tag_value(xml: &str, tag: &str) -> Option<String> {
    let open_prefix = format!("<{tag}");
    let start_idx = xml.find(&open_prefix)?;
    let after_open = &xml[start_idx + open_prefix.len()..];
    let gt = after_open.find('>')?;
    // Self-closing tag
    if after_open[..gt].trim_end().ends_with('/') {
        return None;
    }
    let body_start = start_idx + open_prefix.len() + gt + 1;
    let close_tag = format!("</{tag}>");
    let end_rel = xml[body_start..].find(&close_tag)?;
    Some(xml[body_start..body_start + end_rel].to_string())
}

fn unescape_xml_entities(input: &str) -> String {
    input
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
}

fn html_to_plain_notes(html_escaped: &str) -> String {
    let html = unescape_xml_entities(html_escaped);
    let with_breaks = html
        .replace("<br>", "\n")
        .replace("<br/>", "\n")
        .replace("<br />", "\n")
        .replace("</p>", "\n")
        .replace("</li>", "\n")
        .replace("</h1>", "\n")
        .replace("</h2>", "\n")
        .replace("</h3>", "\n")
        .replace("</h4>", "\n")
        .replace("<li>", "- ");

    let mut out = String::with_capacity(with_breaks.len());
    let mut in_tag = false;
    for ch in with_breaks.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }

    let mut lines: Vec<String> = Vec::new();
    for line in out.lines() {
        let trimmed = line.trim();
        if !trimmed.is_empty() {
            lines.push(trimmed.to_string());
        }
    }
    lines.join("\n")
}

fn parse_github_releases_atom(xml: &str, repo: &str, preferred_tag: Option<&str>) -> Option<GhRelease> {
    let mut entries: Vec<GhRelease> = Vec::new();
    let mut cursor = xml;
    while let Some(start) = cursor.find("<entry>") {
        let rest = &cursor[start + "<entry>".len()..];
        let Some(end) = rest.find("</entry>") else {
            break;
        };
        let entry = &rest[..end];
        cursor = &rest[end + "</entry>".len()..];

        // Extract tag from href="https://github.com/{repo}/releases/tag/{TAG}"
        let tag_marker = "/releases/tag/";
        let tag_name = entry.find(tag_marker).and_then(|idx| {
            let after = &entry[idx + tag_marker.len()..];
            let end_q = after.find('"')?;
            let raw_tag = after[..end_q].trim();
            if raw_tag.is_empty() {
                None
            } else {
                Some(raw_tag.replace("%2B", "+").replace("%20", " "))
            }
        });

        let Some(tag) = tag_name else {
            continue;
        };

        let html_url = Some(format!("https://github.com/{repo}/releases/tag/{tag}"));
        let published_at = extract_xml_tag_value(entry, "updated").map(|s| s.trim().to_string());
        let body = extract_xml_tag_value(entry, "content")
            .map(|c| html_to_plain_notes(&c))
            .filter(|s| !s.is_empty());

        entries.push(GhRelease {
            tag_name: Some(tag),
            html_url,
            published_at,
            body,
        });
        if entries.len() >= 10 {
            break;
        }
    }

    if let Some(pref) = preferred_tag {
        if let Some(found) = entries
            .iter()
            .find(|e| e.tag_name.as_deref() == Some(pref))
            .cloned()
        {
            return Some(found);
        }
        return Some(GhRelease {
            tag_name: Some(pref.to_string()),
            html_url: Some(format!("https://github.com/{repo}/releases/tag/{pref}")),
            published_at: None,
            body: None,
        });
    }

    entries.into_iter().next()
}

fn extract_release_tag_from_text(text: &str, repo: &str) -> Option<String> {
    let marker = format!("/{}/releases/tag/", repo.to_ascii_lowercase());
    let lower = text.to_ascii_lowercase();
    let idx = lower.find(&marker)?;
    let rest = &text[idx + marker.len()..];
    let end = rest
        .find(['"', '\'', '?', '#', '<', '>', ' ', '\r', '\n'])
        .unwrap_or(rest.len());
    let tag = rest[..end].trim();
    if tag.is_empty() {
        None
    } else {
        Some(tag.replace("%2B", "+").replace("%20", " "))
    }
}

fn resolve_stable_latest_tag_via_redirect(repo: &str) -> Option<String> {
    let url = format!("https://github.com/{repo}/releases/latest");
    let resp = crate::http_client::get(&url, &[("User-Agent", "Halcyon-App")], 8).ok()?;
    if let Some(loc) = resp.header("location") {
        if let Some(tag) = extract_release_tag_from_text(loc, repo) {
            return Some(tag);
        }
    }
    if (200..300).contains(&resp.status) {
        let html = resp.text_lossy();
        if let Some(tag) = extract_release_tag_from_text(&html, repo) {
            return Some(tag);
        }
    }
    None
}

fn fetch_release_via_atom_fallback(repo: &str) -> Option<GhRelease> {
    let preferred_tag = resolve_stable_latest_tag_via_redirect(repo);
    let atom_url = format!("https://github.com/{repo}/releases.atom");
    if let Ok(resp) = crate::http_client::get(&atom_url, &[("User-Agent", "Halcyon-App")], 10) {
        if (200..300).contains(&resp.status) {
            let xml = resp.text_lossy();
            if let Some(rel) = parse_github_releases_atom(&xml, repo, preferred_tag.as_deref()) {
                return Some(rel);
            }
        }
    }

    // Even if Atom failed, the redirect tag alone is enough to know latest version
    preferred_tag.map(|tag| GhRelease {
        tag_name: Some(tag.clone()),
        html_url: Some(format!("https://github.com/{repo}/releases/tag/{tag}")),
        published_at: None,
        body: None,
    })
}

fn friendly_github_error(stderr: &str) -> String {
    let lower = stderr.to_ascii_lowercase();
    if lower.contains("403") || lower.contains("429") || lower.contains("rate limit") {
        "GitHub rate limit reached — try again in a few minutes.".to_string()
    } else if lower.contains("timed out") || lower.contains("timeout") || lower.contains("(28)") {
        "GitHub request timed out — check your connection and try again.".to_string()
    } else if lower.contains("could not resolve") || lower.contains("(6)") || lower.contains("(7)") {
        "Could not reach GitHub — check your internet connection.".to_string()
    } else {
        "Could not check GitHub releases right now — try again shortly.".to_string()
    }
}

pub fn check_bot_updates_sync() -> Vec<BotUpdateInfo> {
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
        (
            "FateGrandOrder",
            "Fate/Grand Order",
            "MaaFgo",
            "xlxyvergil/MaaFgo",
        ),
    ];

    let existing_cache = load_bot_updates_cache();
    let now = now_unix_secs_runner();

    // Run all 7 bot release checks + translations concurrently
    let handles: Vec<_> = bots
        .into_iter()
        .map(|(id, game_name, bot_name, repo)| {
            let cached_entry = existing_cache.get(repo).cloned();
            thread::spawn(move || {
                let installed_version = detect_installed_version(id);
                let default_url = format!("https://github.com/{repo}/releases");

                // 1. Fresh disk cache hit -> skip GitHub entirely (zero API quota used)
                if let Some(ref c) = cached_entry {
                    if now.saturating_sub(c.fetched_at) < BOT_UPDATE_CACHE_TTL_SECS
                        && c.latest_version.is_some()
                    {
                        let update_available = match (&installed_version, &c.latest_version) {
                            (Some(inst), Some(lat)) => normalize_ver(inst) != normalize_ver(lat),
                            _ => false,
                        };
                        return (
                            BotUpdateInfo {
                                id: id.to_string(),
                                game_name: game_name.to_string(),
                                bot_name: bot_name.to_string(),
                                repo: repo.to_string(),
                                installed_version,
                                latest_version: c.latest_version.clone(),
                                update_available,
                                release_url: c.release_url.clone(),
                                published_at: c.published_at.clone(),
                                notes: c.notes.clone(),
                                notes_en: c.notes_en.clone(),
                                error: None,
                            },
                            None::<(String, CachedBotRelease)>,
                        );
                    }
                }

                // 2. Try GitHub REST API first, then fall back to zero-rate-limit releases.atom
                let api_url = format!("https://api.github.com/repos/{repo}/releases/latest");
                let resp = crate::http_client::get(
                    &api_url,
                    &[
                        ("User-Agent", "Halcyon-App"),
                        ("Accept", "application/vnd.github+json"),
                    ],
                    8,
                );

                let mut last_err = String::new();
                let mut resolved_release: Option<GhRelease> = None;

                match resp {
                    Ok(r) if (200..300).contains(&r.status) => {
                        let text = r.text_lossy();
                        if let Ok(rel) = serde_json::from_str::<GhRelease>(text.trim()) {
                            resolved_release = Some(rel);
                        } else {
                            last_err = "Could not parse GitHub release response.".to_string();
                        }
                    }
                    Ok(r) => {
                        last_err = friendly_github_error(&format!("HTTP {}", r.status));
                    }
                    Err(e) => {
                        last_err = friendly_github_error(&e);
                    }
                }

                if resolved_release.is_none() {
                    resolved_release = fetch_release_via_atom_fallback(repo);
                }

                if let Some(rel) = resolved_release {
                    let latest = rel.tag_name;
                    let update_available = match (&installed_version, &latest) {
                        (Some(inst), Some(lat)) => normalize_ver(inst) != normalize_ver(lat),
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
                    let release_url = rel.html_url.unwrap_or(default_url);
                    let fresh_cache = CachedBotRelease {
                        fetched_at: now,
                        latest_version: latest.clone(),
                        release_url: release_url.clone(),
                        published_at: rel.published_at.clone(),
                        notes: notes.clone(),
                        notes_en: notes_en.clone(),
                    };
                    return (
                        BotUpdateInfo {
                            id: id.to_string(),
                            game_name: game_name.to_string(),
                            bot_name: bot_name.to_string(),
                            repo: repo.to_string(),
                            installed_version,
                            latest_version: latest,
                            update_available,
                            release_url,
                            published_at: rel.published_at,
                            notes,
                            notes_en,
                            error: None,
                        },
                        Some((repo.to_string(), fresh_cache)),
                    );
                }

                // 3. Offline/error fallback: serve stale disk cache rather than showing Offline
                if let Some(c) = cached_entry {
                    if c.latest_version.is_some() {
                        let update_available = match (&installed_version, &c.latest_version) {
                            (Some(inst), Some(lat)) => normalize_ver(inst) != normalize_ver(lat),
                            _ => false,
                        };
                        return (
                            BotUpdateInfo {
                                id: id.to_string(),
                                game_name: game_name.to_string(),
                                bot_name: bot_name.to_string(),
                                repo: repo.to_string(),
                                installed_version,
                                latest_version: c.latest_version,
                                update_available,
                                release_url: c.release_url,
                                published_at: c.published_at,
                                notes: c.notes,
                                notes_en: c.notes_en,
                                error: None,
                            },
                            None,
                        );
                    }
                }

                (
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
                        error: Some(if last_err.is_empty() {
                            "Could not check GitHub releases right now — try again shortly."
                                .to_string()
                        } else {
                            last_err
                        }),
                    },
                    None,
                )
            })
        })
        .collect();

    let mut updated_cache = existing_cache;
    let mut cache_dirty = false;
    let mut results = Vec::new();
    for h in handles {
        if let Ok((info, fresh)) = h.join() {
            if let Some((repo, entry)) = fresh {
                updated_cache.insert(repo, entry);
                cache_dirty = true;
            }
            results.push(info);
        }
    }
    if cache_dirty {
        save_bot_updates_cache(&updated_cache);
    }
    results
}

pub fn capture_desktop_screen_base64_sync() -> Result<String, String> {
    let tmp_guard = TempPathGuard::new_file("halcyon_peek", "jpg");
    let escaped_out = tmp_guard.path().to_string_lossy().replace('\'', "''");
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

    let bytes = fs::read(tmp_guard.path())
        .map_err(|e| format!("Failed to read captured screen: {e}"))?;
    Ok(format!("data:image/jpeg;base64,{}", STANDARD.encode(bytes)))
}

pub fn read_screenshot_base64_sync(path: String) -> Result<String, String> {
    let target = PathBuf::from(&path);
    if !target.exists() {
        return Err("Screenshot file not found".to_string());
    }
    let normalized = path.to_lowercase();
    let shots_root = crate::setup_manager::screenshots_dir()
        .to_string_lossy()
        .to_lowercase();
    if !normalized.starts_with(&shots_root) {
        return Err("Path outside screenshots directory".to_string());
    }
    let mime = if normalized.ends_with(".jpg") || normalized.ends_with(".jpeg") {
        "image/jpeg"
    } else if normalized.ends_with(".png") {
        "image/png"
    } else {
        return Err("Unsupported image format".to_string());
    };

    let meta = fs::metadata(&target).map_err(|e| format!("Failed to inspect screenshot: {e}"))?;
    if meta.len() > MAX_SCREENSHOT_BYTES {
        return Err(format!(
            "Screenshot file exceeds maximum size of {} MiB",
            MAX_SCREENSHOT_BYTES / (1024 * 1024)
        ));
    }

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

fn resolve_nikke_launcher_exe(game_exe: &Path) -> Option<PathBuf> {
    if game_exe.exists() {
        if let Some(fname) = game_exe.file_name().and_then(|s| s.to_str()) {
            if fname.to_ascii_lowercase().starts_with("nikke_launcher") {
                return Some(game_exe.to_path_buf());
            }
        }
    }

    // Standard NIKKE layout: <root>\NIKKE\game\nikke.exe -> <root>\Launcher\nikke_launcher.exe
    let mut cur = game_exe.parent();
    for _ in 0..4 {
        let Some(dir) = cur else { break };
        for rel in [
            r"Launcher\nikke_launcher.exe",
            r"Launcher\nikke_launcher_hmt.exe",
            "nikke_launcher.exe",
            "nikke_launcher_hmt.exe",
        ] {
            let cand = dir.join(rel);
            if cand.exists() {
                return Some(cand);
            }
        }
        cur = dir.parent();
    }

    for fallback in [
        r"D:\NIKKE\Launcher\nikke_launcher.exe",
        r"C:\NIKKE\Launcher\nikke_launcher.exe",
        r"C:\Program Files (x86)\NIKKE\Launcher\nikke_launcher.exe",
        r"C:\Program Files\NIKKE\Launcher\nikke_launcher.exe",
    ] {
        let cand = PathBuf::from(fallback);
        if cand.exists() {
            return Some(cand);
        }
    }

    None
}

pub fn launch_game_sync(game: String) -> Result<String, String> {
    let scan = scan_environment_sync();
    let probe = scan
        .games
        .into_iter()
        .find(|g| g.id == game)
        .ok_or_else(|| format!("Unsupported game: {game}"))?;

    let mut exe_path = PathBuf::from(&probe.game_exe);
    let mut launched_label = probe.display_name.clone();
    let mut is_external_launcher = false;

    if game == "FateGrandOrder" {
        let trimmed = probe.game_exe.trim();
        if trimmed.is_empty() {
            return Err(
                "No emulator or shortcut path configured for Fate/Grand Order. Set your emulator executable or .lnk/.url shortcut in Settings → Paths."
                    .to_string(),
            );
        }
        let lower = trimmed.to_ascii_lowercase();
        let is_shortcut_or_uri = lower.ends_with(".lnk")
            || lower.ends_with(".url")
            || lower.contains("://");
        if is_shortcut_or_uri {
            if !lower.contains("://") && !Path::new(trimmed).exists() {
                return Err(format!(
                    "Fate/Grand Order shortcut not found at {trimmed}"
                ));
            }
            crate::open_path_or_url(trimmed)?;
            return Ok(format!("Launched {launched_label}"));
        }
    }

    if game == "Nikke" {
        // NIKKE requires signing in through Level Infinite's launcher rather than running nikke.exe directly
        if let Some(launcher) = resolve_nikke_launcher_exe(&exe_path) {
            exe_path = launcher;
            launched_label = "NIKKE Launcher".to_string();
            is_external_launcher = true;
        }
    }

    if !exe_path.exists() {
        if game == "Morimens" {
            crate::open_path_or_url("steam://rungameid/3052450")?;
            return Ok("Launched Morimens via Steam".to_string());
        }
        return Err(format!(
            "{} executable not found at {}",
            probe.display_name, probe.game_exe
        ));
    }

    let mut args: Vec<String> = Vec::new();
    let mut boost_priority = false;

    if !is_external_launcher {
        if let Ok(settings) = crate::game_registry::get_full_game_settings_sync(&game) {
            if settings.available {
                if !matches!(game.as_str(), "FateGrandOrder" | "WutheringWaves") {
                    if settings.display_mode == "borderless" {
                        args.push("-popupwindow".to_string());
                    } else if settings.display_mode == "fullscreen" {
                        args.push("-window-mode".to_string());
                        args.push("exclusive".to_string());
                    }
                    if settings.use_custom_resolution
                        && settings.width >= 640
                        && settings.height >= 480
                    {
                        args.push("-screen-width".to_string());
                        args.push(settings.width.to_string());
                        args.push("-screen-height".to_string());
                        args.push(settings.height.to_string());
                    }
                }
                if settings.use_custom_args && !settings.custom_args.trim().is_empty() {
                    args.extend(split_cli_args(&settings.custom_args));
                }
                boost_priority = settings.boost_game_priority;
            }
        }
    }

    let mut cmd = Command::new(&exe_path);
    if let Some(dir) = exe_path.parent() {
        cmd.current_dir(dir);
    }
    if !args.is_empty() {
        cmd.args(&args);
    }

    match cmd.spawn() {
        Ok(child) => {
            if boost_priority {
                let pid = child.id();
                thread::spawn(move || {
                    thread::sleep(std::time::Duration::from_millis(1200));
                    #[cfg(windows)]
                    win_ffi::set_pid_priority(pid, win_ffi::ABOVE_NORMAL_PRIORITY_CLASS);
                    #[cfg(not(windows))]
                    let _ = pid;
                });
            }
            Ok(format!("Launched {launched_label}"))
        }
        Err(e) if e.raw_os_error() == Some(740) => {
            // Game requires elevation (e.g. Genshin Impact) while Halcyon is running standard (such as tauri dev)
            let exe_esc = exe_path.to_string_lossy().replace('\'', "''");
            let wd_clause = exe_path
                .parent()
                .map(|d| {
                    let wd_esc = d.to_string_lossy().replace('\'', "''");
                    format!(" -WorkingDirectory '{wd_esc}'")
                })
                .unwrap_or_default();
            let args_clause = if args.is_empty() {
                String::new()
            } else {
                let quoted = args
                    .iter()
                    .map(|a| format!("'{}'", a.replace('\'', "''")))
                    .collect::<Vec<_>>()
                    .join(", ");
                format!(" -ArgumentList @({quoted})")
            };
            let ps = format!(
                "$ErrorActionPreference = 'Stop'; Start-Process -FilePath '{exe_esc}'{wd_clause}{args_clause} -Verb RunAs"
            );
            let out = hidden_cmd("powershell.exe")
                .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &ps])
                .output()
                .map_err(|pe| format!("Failed to launch {}: {pe}", probe.display_name))?;
            if !out.status.success() {
                let stderr = String::from_utf8_lossy(&out.stderr).to_ascii_lowercase();
                if stderr.contains("canceled by the user") || stderr.contains("cancelled by the user") {
                    return Err(format!(
                        "{} requires administrator permission — launch cancelled.",
                        probe.display_name
                    ));
                }
                return Err(format!(
                    "Failed to launch {} as administrator.",
                    probe.display_name
                ));
            }
            Ok(format!("Launched {launched_label}"))
        }
        Err(e) => Err(format!("Failed to launch {launched_label}: {e}")),
    }
}

pub fn get_runner_status_sync(state: &RunnerState) -> Option<ActiveRun> {
    state.active.lock().ok().and_then(|guard| guard.clone())
}

struct ActiveRunRollbackGuard {
    active: Arc<Mutex<Option<ActiveRun>>>,
    armed: bool,
}

impl ActiveRunRollbackGuard {
    fn disarm(&mut self) {
        self.armed = false;
    }
}

impl Drop for ActiveRunRollbackGuard {
    fn drop(&mut self) {
        if self.armed {
            if let Ok(mut guard) = self.active.lock() {
                *guard = None;
            }
        }
    }
}

pub fn start_run_internal(
    events: EventSink,
    active_arc: Arc<Mutex<Option<ActiveRun>>>,
    game: String,
    hide_bot_windows: bool,
) -> Result<ActiveRun, String> {
    if game == "Morimens" {
        return Err(
            "Morimens enforces strict anti-script/bot policies — automated daily runs are disabled for Morimens."
                .to_string(),
        );
    }
    if game == "WutheringWaves" {
        return Err(
            "Wuthering Waves enforces strict anti-cheat/bot policies — automated daily runs are disabled for Wuthering Waves."
                .to_string(),
        );
    }
    let allowed = [
        "All",
        "GenshinImpact",
        "StarRail",
        "ZenlessZoneZero",
        "Endfield",
        "Arknights",
        "Nikke",
        "FateGrandOrder",
    ];
    if !allowed.contains(&game.as_str()) {
        return Err(format!("Unsupported game target: {game}"));
    }
    let script_path = crate::setup_manager::runner_script_path();
    let root_dir = crate::setup_manager::automation_root_dir();
    if !script_path.exists() {
        return Err(format!("Runner script not found at {}", script_path.display()));
    }

    let started_at = now_iso_like();

    // Atomically check & reserve the active slot under lock to eliminate double-click TOCTOU
    {
        let mut guard = active_arc.lock().map_err(|_| "State lock poisoned")?;
        if let Some(current) = guard.as_ref() {
            return Err(format!("A run is already active ({})", current.game));
        }
        *guard = Some(ActiveRun {
            pid: 0,
            game: game.clone(),
            started_at: started_at.clone(),
        });
    }

    let mut rollback = ActiveRunRollbackGuard {
        active: Arc::clone(&active_arc),
        armed: true,
    };

    let pwsh = resolve_pwsh();
    let mut args = vec![
        "-NoProfile".to_string(),
        "-ExecutionPolicy".to_string(),
        "Bypass".to_string(),
        "-File".to_string(),
        script_path.to_string_lossy().to_string(),
        "-Game".to_string(),
        game.clone(),
    ];
    if runner_supports_hide_bot_windows() {
        args.push("-HideBotWindows".to_string());
        args.push(if hide_bot_windows {
            "true".to_string()
        } else {
            "false".to_string()
        });
    }

    let mut child = hidden_cmd(pwsh)
        .args(&args)
        .current_dir(&root_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to launch runner: {e}"))?;

    let pid = child.id();
    let hider_guard = if hide_bot_windows {
        Some(spawn_bot_window_hider(pid, &game))
    } else {
        None
    };
    let run_info = ActiveRun {
        pid,
        game: game.clone(),
        started_at,
    };

    {
        let mut guard = active_arc.lock().map_err(|_| "State lock poisoned")?;
        if guard.is_none() {
            // Cancelled mid-spawn via stop_dailies_internal
            drop(guard);
            drop(hider_guard);
            rollback.disarm();
            let _ = child.kill();
            return Err("Run stopped by user".to_string());
        }
        *guard = Some(run_info.clone());
    }
    rollback.disarm();

    events.emit_runner_state(RunnerStateEvent {
        running: true,
        game: Some(game.clone()),
        exit_code: None,
        message: Some(format!("Started {game} dailies")),
    });

    if let Some(stdout) = child.stdout.take() {
        let events_out = events.clone();
        let game_out = game.clone();
        thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines().map_while(Result::ok) {
                events_out.emit_runner_log(RunnerLogEvent {
                    line,
                    stream: "stdout".to_string(),
                    game: game_out.clone(),
                });
            }
        });
    }

    if let Some(stderr) = child.stderr.take() {
        let events_err = events.clone();
        let game_err = game.clone();
        thread::spawn(move || {
            let reader = BufReader::new(stderr);
            for line in reader.lines().map_while(Result::ok) {
                events_err.emit_runner_log(RunnerLogEvent {
                    line,
                    stream: "stderr".to_string(),
                    game: game_err.clone(),
                });
            }
        });
    }

    let events_wait = events;
    let game_wait = game.clone();
    thread::spawn(move || {
        let _hider_guard = hider_guard;
        let exit_code = child.wait().ok().and_then(|s| s.code());
        drop(_hider_guard);
        let still_owned = if let Ok(mut guard) = active_arc.lock() {
            if guard.as_ref().is_some_and(|r| r.pid == pid) {
                *guard = None;
                true
            } else {
                false
            }
        } else {
            false
        };
        if !still_owned {
            // User already stopped this run via stop_dailies_internal — avoid duplicate
            // runner:state stop event and avoid firing a failure Discord webhook.
            return;
        }
        let finish_msg = match exit_code {
            Some(0) => format!("{game_wait} dailies completed"),
            Some(c) => format!("{game_wait} dailies exited with code {c}"),
            None => format!("{game_wait} dailies stopped"),
        };
        events_wait.emit_runner_state(RunnerStateEvent {
            running: false,
            game: Some(game_wait.clone()),
            exit_code,
            message: Some(finish_msg.clone()),
        });
        crate::discord_webhook::notify_run_finished_async(game_wait, exit_code, finish_msg);
    });

    Ok(run_info)
}

pub fn stop_dailies_internal(
    events: &EventSink,
    active_arc: &Arc<Mutex<Option<ActiveRun>>>,
) -> Result<(), String> {
    let active = {
        let mut guard = active_arc.lock().map_err(|_| "State lock poisoned")?;
        guard.take()
    };

    if let Some(run) = active {
        #[cfg(windows)]
        if run.pid > 0 {
            let _ = hidden_cmd("taskkill.exe")
                .args(["/PID", &run.pid.to_string(), "/T", "/F"])
                .output();
        }
        events.emit_runner_state(RunnerStateEvent {
            running: false,
            game: Some(run.game),
            exit_code: None,
            message: Some("Run stopped by user".to_string()),
        });
    }
    Ok(())
}

pub fn cleanup_processes_sync() -> Result<String, String> {
    let script_path = crate::setup_manager::runner_script_path();
    let root_dir = crate::setup_manager::automation_root_dir();
    if !script_path.exists() {
        return Err(format!("Runner script not found at {}", script_path.display()));
    }
    let pwsh = resolve_pwsh();
    let script_str = script_path.to_string_lossy().to_string();
    let out = hidden_cmd(pwsh)
        .args([
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            &script_str,
            "-CleanupOnly",
        ])
        .current_dir(&root_dir)
        .output()
        .map_err(|e| format!("Cleanup failed: {e}"))?;

    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

pub fn get_schedule_sync() -> ScheduleInfo {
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

pub fn set_schedule_sync(mode: String, time: String) -> Result<ScheduleInfo, String> {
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

    let runner_script_str = crate::setup_manager::runner_script_path()
        .to_string_lossy()
        .replace('\'', "''");
    let root_dir_str = crate::setup_manager::automation_root_dir()
        .to_string_lossy()
        .replace('\'', "''");
    let script = format!(
        r#"$ErrorActionPreference = 'Stop'
$user = "$env:USERDOMAIN\$env:USERNAME"
$pwsh = if (Get-Command pwsh.exe -ErrorAction SilentlyContinue) {{ 'pwsh.exe' }} else {{ 'powershell.exe' }}
$action = New-ScheduledTaskAction -Execute $pwsh -Argument '-NoProfile -ExecutionPolicy Bypass -File "{runner_script_str}" -Game All' -WorkingDirectory '{root_dir_str}'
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

pub const HALCYON_DISPLAY_VERSION: &str = "0.5.0";

const HALCYON_BUNDLED_NOTES: &str = r#"### Highlights
- **Built-In Self-Installer & Unified Workspace** — Replaced NSIS with Halcyon's own Cozy Dark self-installer (`Halcyon_0.5.0_x64-setup.exe`), added a dynamic `C:\Halcyon` unified workspace with folder picker, and built-in one-click migration from legacy `C:\Automation` setups.
- **Dithered Liquid Stamina Bars & 3D Setup Deck** — Added `DotMatrixBar` dithered liquid stamina/progress meters across overview widgets and game profiles, interactive 3D `SetupDeckCard` onboarding/installer cards, and a visual-effects performance toggle in Settings -> Appearance.
- **Stealth Bot Window Hiding & Auto-Minimize** — Added automatic bot-window hiding during automated runs and auto-minimize Halcyon to system tray while dailies or routines execute.
- **Updater & Lightbox Fixes** — Added a private-repo `gh` auth fallback to the 1-click in-app self-updater and fixed lightbox screenshot timestamps defaulting to year `2001`."#;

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
    if let Ok(resp) = crate::http_client::get(
        "https://api.github.com/repos/halcyonhub/Halcyon/releases/latest",
        &[
            ("Accept", "application/vnd.github+json"),
            ("User-Agent", "Halcyon-Hub"),
        ],
        10,
    ) {
        if (200..300).contains(&resp.status) {
            let raw = resp.text_lossy();
            if let Ok(json) = serde_json::from_str::<serde_json::Value>(raw.trim()) {
                if json.get("tag_name").and_then(|v| v.as_str()).is_some() {
                    return Some(json);
                }
            }
        }
    }

    // Fallback for private repositories when GitHub CLI is authenticated locally
    if let Ok(o) = hidden_cmd("gh")
        .args(["api", "repos/halcyonhub/Halcyon/releases/latest"])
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

pub fn check_halcyon_update_sync() -> HalcyonUpdateInfo {
    let current = HALCYON_DISPLAY_VERSION.to_string();
    let fallback_url = "https://github.com/halcyonhub/Halcyon/releases".to_string();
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
}

pub fn install_halcyon_update_sync(events: Option<&EventSink>) -> Result<String, String> {
    const KEY: &str = "halcyon:self-update";
    const TITLE: &str = "Updating Halcyon";

    emit_progress(
        events,
        KEY,
        TITLE,
        "resolving",
        "Fetching latest Halcyon release from GitHub...",
        None,
        0,
        None,
        0,
    );

    let json = fetch_halcyon_release_json()
        .ok_or_else(|| "Could not reach GitHub Releases to download the latest Halcyon installer.".to_string())?;

    let tag = json
        .get("tag_name")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Latest GitHub release is missing a version tag.".to_string())?;
    let latest = tag.trim_start_matches(['v', 'V']).to_string();

    // Prefer the NSIS x64-setup.exe asset directly from the GitHub release payload.
    let matched_asset = json
        .get("assets")
        .and_then(|v| v.as_array())
        .and_then(|assets| {
            assets
                .iter()
                .find(|a| {
                    a.get("name")
                        .and_then(|n| n.as_str())
                        .map(|n| n.to_ascii_lowercase().ends_with("x64-setup.exe"))
                        .unwrap_or(false)
                })
                .or_else(|| {
                    assets.iter().find(|a| {
                        a.get("name")
                            .and_then(|n| n.as_str())
                            .map(|n| n.to_ascii_lowercase().ends_with("-setup.exe"))
                            .unwrap_or(false)
                    })
                })
        });

    let asset_url = matched_asset
        .and_then(|a| a.get("browser_download_url"))
        .and_then(|u| u.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| {
            format!(
                "https://github.com/halcyonhub/Halcyon/releases/download/v{latest}/Halcyon_{latest}_x64-setup.exe"
            )
        });
    let api_asset_url = matched_asset
        .and_then(|a| a.get("url"))
        .and_then(|u| u.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    let asset_name = matched_asset
        .and_then(|a| a.get("name"))
        .and_then(|n| n.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("Halcyon_{latest}_x64-setup.exe"));

    let safe_ver: String = latest
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-' || *c == '_')
        .collect();
    let installer_dir = std::env::temp_dir().join("HalcyonUpdate");
    let installer_path = installer_dir.join(format!("Halcyon_{safe_ver}_x64-setup.exe"));

    let ua = format!("Halcyon/{HALCYON_DISPLAY_VERSION}");
    let headers = [
        ("User-Agent", ua.as_str()),
        ("Accept", "application/octet-stream"),
    ];

    emit_progress(
        events,
        KEY,
        TITLE,
        "downloading",
        format!("Downloading Halcyon v{latest} installer..."),
        Some(0),
        0,
        None,
        0,
    );

    let mut last_emit = std::time::Instant::now()
        .checked_sub(std::time::Duration::from_millis(250))
        .unwrap_or_else(std::time::Instant::now);

    let mut on_progress = |downloaded: u64, total: Option<u64>, speed_bps: u64| {
        let now = std::time::Instant::now();
        if now.duration_since(last_emit).as_millis() < 120
            && total.map(|t| downloaded < t).unwrap_or(true)
        {
            return;
        }
        last_emit = now;
        let pct = total.and_then(|t| {
            if t > 0 {
                Some(((downloaded.saturating_mul(100)) / t).min(100) as u8)
            } else {
                None
            }
        });
        emit_progress(
            events,
            KEY,
            TITLE,
            "downloading",
            format!("Downloading Halcyon v{latest} installer..."),
            pct,
            downloaded,
            total,
            speed_bps,
        );
    };

    let bytes_written = match crate::http_client::download_to_file_with_progress(
        &asset_url,
        &headers,
        &installer_path,
        300,
        &mut on_progress,
    ) {
        Ok(n) => n,
        Err(public_err) => {
            // Private-repository fallback: try authenticated GitHub API asset download via `gh auth token`,
            // then fall back to `gh release download`.
            let gh_token = hidden_cmd("gh")
                .args(["auth", "token"])
                .output()
                .ok()
                .filter(|o| o.status.success())
                .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
                .filter(|t| !t.is_empty());

            let auth_res = if let (Some(api_url), Some(token)) = (api_asset_url.as_deref(), gh_token.as_deref()) {
                let auth_header = format!("Bearer {token}");
                let auth_headers = [
                    ("User-Agent", ua.as_str()),
                    ("Accept", "application/octet-stream"),
                    ("Authorization", auth_header.as_str()),
                ];
                crate::http_client::download_to_file_with_progress(
                    api_url,
                    &auth_headers,
                    &installer_path,
                    300,
                    &mut on_progress,
                )
            } else {
                Err(public_err.clone())
            };

            match auth_res {
                Ok(n) => n,
                Err(_) => {
                    let _ = fs::create_dir_all(&installer_dir);
                    let gh_dl = hidden_cmd("gh")
                        .args([
                            "release",
                            "download",
                            tag,
                            "--repo",
                            "halcyonhub/Halcyon",
                            "--pattern",
                            &asset_name,
                            "--output",
                            &installer_path.to_string_lossy(),
                            "--clobber",
                        ])
                        .output();
                    match gh_dl {
                        Ok(o) if o.status.success() => fs::metadata(&installer_path)
                            .map(|m| m.len())
                            .map_err(|e| format!("Downloaded installer missing: {e}"))?,
                        _ => return Err(public_err),
                    }
                }
            }
        }
    };

    // Verify the downloaded payload is a real Windows PE executable (>= 1 MiB, MZ magic).
    let valid_pe = if bytes_written >= 1024 * 1024 {
        fs::File::open(&installer_path)
            .and_then(|mut f| {
                use std::io::Read;
                let mut magic = [0u8; 2];
                f.read_exact(&mut magic)?;
                Ok(magic == *b"MZ")
            })
            .unwrap_or(false)
    } else {
        false
    };

    if !valid_pe {
        let _ = fs::remove_file(&installer_path);
        return Err("Downloaded Halcyon installer was incomplete or invalid. Please retry or download from GitHub.".to_string());
    }

    emit_progress(
        events,
        KEY,
        TITLE,
        "installing",
        format!("Launching Halcyon v{latest} installer..."),
        Some(100),
        bytes_written,
        Some(bytes_written),
        0,
    );

    let target_exe = crate::installer::preferred_halcyon_exe()
        .to_string_lossy()
        .to_string();
    let my_pid = std::process::id().to_string();
    Command::new(&installer_path)
        .args(["--update-target", &target_exe, "--wait-pid", &my_pid])
        .spawn()
        .map_err(|e| format!("Failed to launch Halcyon v{latest} installer: {e}"))?;

    emit_progress(
        events,
        KEY,
        TITLE,
        "done",
        format!("Halcyon v{latest} installer launched — closing Halcyon to apply update."),
        Some(100),
        bytes_written,
        Some(bytes_written),
        0,
    );

    Ok(format!("Launching Halcyon v{latest} installer..."))
}
