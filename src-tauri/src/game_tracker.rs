use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::events::EventSink;
use crate::runner::hidden_cmd;
use crate::setup_manager::{load_paths_config_sync, paths_config_generation};

const WATCH_INTERVAL_SECS: u64 = 2;
const IDLE_HIDDEN_WATCH_INTERVAL_SECS: u64 = 8;
const FLUSH_INTERVAL_SECS: u64 = 60;
const MAX_DAILY_HISTORY_DAYS: usize = 35;

static MAIN_WINDOW_VISIBLE: AtomicBool = AtomicBool::new(true);
static VISIBILITY_WAKE: OnceLock<(Mutex<()>, Condvar)> = OnceLock::new();

fn visibility_wake() -> &'static (Mutex<()>, Condvar) {
    VISIBILITY_WAKE.get_or_init(|| (Mutex::new(()), Condvar::new()))
}

pub fn set_main_window_visible(visible: bool) {
    let prev = MAIN_WINDOW_VISIBLE.swap(visible, Ordering::Relaxed);
    if visible && !prev {
        let (lock, cv) = visibility_wake();
        if let Ok(_guard) = lock.lock() {
            cv.notify_all();
        }
    }
}

fn is_main_window_visible() -> bool {
    MAIN_WINDOW_VISIBLE.load(Ordering::Relaxed)
}

const TRACKED_GAMES_ARR: [(&'static str, &'static str, &'static [&'static str]);
    crate::game_meta::GAMES.len()] = {
    let mut arr = [("", "", &[] as &[&str]); crate::game_meta::GAMES.len()];
    let mut i = 0;
    while i < crate::game_meta::GAMES.len() {
        let g = &crate::game_meta::GAMES[i];
        arr[i] = (g.id, g.display_name, g.process_exes);
        i += 1;
    }
    arr
};

pub const TRACKED_GAMES: &[(&str, &str, &[&str])] = &TRACKED_GAMES_ARR;

const NUM_TRACKED_GAMES: usize = TRACKED_GAMES.len();

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct GamePlaytimeRecord {
    #[serde(default)]
    pub total_seconds: u64,
    #[serde(default)]
    pub sessions: u64,
    #[serde(default)]
    pub last_played_at: Option<u64>,
    #[serde(default)]
    pub daily_seconds: BTreeMap<String, u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct PlaytimeStoreFile {
    #[serde(default)]
    games: BTreeMap<String, GamePlaytimeRecord>,
}

#[derive(Debug, Clone)]
struct ActiveSession {
    started_at: u64,
    last_flushed_at: u64,
    pids: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct DailyPlaytime {
    pub date: String,
    #[cfg_attr(test, ts(type = "number"))]
    pub seconds: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct GameRuntimeEntry {
    #[cfg_attr(test, ts(type = "GameId"))]
    pub game: String,
    pub running: bool,
    pub pids: Vec<u32>,
    #[cfg_attr(test, ts(type = "number | null"))]
    pub session_started_at: Option<u64>,
    #[cfg_attr(test, ts(type = "number"))]
    pub current_session_secs: u64,
    #[cfg_attr(test, ts(type = "number"))]
    pub total_seconds: u64,
    #[cfg_attr(test, ts(type = "number"))]
    pub today_seconds: u64,
    #[cfg_attr(test, ts(type = "number"))]
    pub week_seconds: u64,
    #[cfg_attr(test, ts(type = "number | null"))]
    pub last_played_at: Option<u64>,
    #[cfg_attr(test, ts(type = "number"))]
    pub sessions: u64,
    #[serde(default)]
    pub recent_days: Vec<DailyPlaytime>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct GameRuntimeSnapshot {
    #[cfg_attr(test, ts(type = "number"))]
    pub updated_at: u64,
    #[cfg_attr(test, ts(type = "Record<string, GameRuntimeEntry>"))]
    pub games: HashMap<String, GameRuntimeEntry>,
}

struct CachedExeTargets {
    generation: u64,
    /// Flattened `(game_idx, pre-lowercased UTF-16 exe name)` for contiguous scanning.
    flat_targets: Vec<(usize, Vec<u16>)>,
    /// Bitmask of target UTF-16 lengths (< 64) for O(1) rejection of non-matching processes.
    len_mask: u64,
    /// True if any custom target exe name has UTF-16 length >= 64.
    has_long_target: bool,
}

impl CachedExeTargets {
    fn from_targets(generation: u64, per_game: Vec<(&'static str, Vec<Vec<u16>>)>) -> Self {
        let mut flat_targets = Vec::new();
        let mut len_mask = 0u64;
        let mut has_long_target = false;
        for (idx, (_, exe_list)) in per_game.into_iter().enumerate() {
            for wide in exe_list {
                let len = wide.len();
                if len < 64 {
                    len_mask |= 1u64 << len;
                } else {
                    has_long_target = true;
                }
                flat_targets.push((idx, wide));
            }
        }
        Self {
            generation,
            flat_targets,
            len_mask,
            has_long_target,
        }
    }

    #[inline]
    fn match_wide_into(&self, wide: &[u16], pid: u32, matched: &mut [Vec<u32>; NUM_TRACKED_GAMES]) {
        let len = wide.len();
        if len == 0 {
            return;
        }
        if len < 64 {
            if (self.len_mask & (1u64 << len)) == 0 {
                return;
            }
        } else if !self.has_long_target {
            return;
        }
        for (idx, target) in &self.flat_targets {
            if wide_eq_lower_utf16(wide, target) {
                matched[*idx].push(pid);
            }
        }
    }
}

struct TrackerInner {
    store: PlaytimeStoreFile,
    active: HashMap<String, ActiveSession>,
    store_path: PathBuf,
}

pub struct GameTrackerState {
    inner: Mutex<TrackerInner>,
    exe_cache: Mutex<Option<CachedExeTargets>>,
    has_active: AtomicBool,
}

impl Default for GameTrackerState {
    fn default() -> Self {
        let path = default_playtime_path();
        let store = load_store_file(&path);
        Self {
            inner: Mutex::new(TrackerInner {
                store,
                active: HashMap::new(),
                store_path: path,
            }),
            exe_cache: Mutex::new(None),
            has_active: AtomicBool::new(false),
        }
    }
}

fn default_playtime_path() -> PathBuf {
    crate::api_common::halcyon_data_dir().join("playtime.json")
}

fn load_store_file(path: &Path) -> PlaytimeStoreFile {
    fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<PlaytimeStoreFile>(&raw).ok())
        .unwrap_or_default()
}

fn save_store_file(path: &Path, store: &PlaytimeStoreFile) {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(store) {
        let tmp = path.with_extension("json.tmp");
        if fs::write(&tmp, &json).is_ok() {
            let _ = fs::rename(&tmp, path);
        } else {
            let _ = fs::write(path, &json);
        }
    }
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[cfg(windows)]
fn local_date_key_with_offset_days(days_ago: i64) -> String {
    #[repr(C)]
    struct SystemTimeWin {
        year: u16,
        month: u16,
        day_of_week: u16,
        day: u16,
        hour: u16,
        minute: u16,
        second: u16,
        milliseconds: u16,
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetLocalTime(lp_system_time: *mut SystemTimeWin);
    }
    let mut st = SystemTimeWin {
        year: 1970,
        month: 1,
        day_of_week: 0,
        day: 1,
        hour: 0,
        minute: 0,
        second: 0,
        milliseconds: 0,
    };
    unsafe {
        GetLocalTime(&mut st);
    }
    let (y, m, d) = subtract_days(i32::from(st.year), i32::from(st.month), i32::from(st.day), days_ago);
    format!("{y:04}-{m:02}-{d:02}")
}

#[cfg(not(windows))]
fn local_date_key_with_offset_days(days_ago: i64) -> String {
    let secs = now_unix_secs().saturating_sub((days_ago.max(0) as u64) * 86400);
    let days = (secs / 86400) as i64;
    let (y, m, d) = civil_from_days(days);
    format!("{y:04}-{m:02}-{d:02}")
}

fn is_leap_year(y: i32) -> bool {
    (y % 4 == 0 && y % 100 != 0) || (y % 400 == 0)
}

fn days_in_month(y: i32, m: i32) -> i32 {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => if is_leap_year(y) { 29 } else { 28 },
        _ => 30,
    }
}

fn subtract_days(mut y: i32, mut m: i32, mut d: i32, days_ago: i64) -> (i32, i32, i32) {
    let mut rem = days_ago.max(0);
    while rem > 0 {
        if i64::from(d) > rem {
            d -= rem as i32;
            break;
        }
        rem -= i64::from(d);
        m -= 1;
        if m < 1 {
            m = 12;
            y -= 1;
        }
        d = days_in_month(y, m);
    }
    (y, m, d)
}

#[cfg(not(windows))]
fn civil_from_days(z: i64) -> (i32, i32, i32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    (y as i32, m as i32, d as i32)
}

fn today_key() -> String {
    local_date_key_with_offset_days(0)
}

fn recent_7_day_keys() -> Vec<String> {
    (0..7).map(local_date_key_with_offset_days).collect()
}

fn trim_daily_history(map: &mut BTreeMap<String, u64>) {
    while map.len() > MAX_DAILY_HISTORY_DAYS {
        if let Some(first_key) = map.keys().next().cloned() {
            map.remove(&first_key);
        } else {
            break;
        }
    }
}

/* ===========================
   NATIVE WIN32 PROCESS SNAPSHOT (ZERO-SPAWN)
=========================== */

#[inline]
fn ascii_lower_u16(c: u16) -> u16 {
    if (b'A' as u16..=b'Z' as u16).contains(&c) {
        c + 32
    } else {
        c
    }
}

#[inline]
fn wide_cstr_slice(buf: &[u16]) -> &[u16] {
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    &buf[..end]
}

#[inline]
fn wide_eq_lower_utf16(wide: &[u16], lower_target: &[u16]) -> bool {
    if wide.len() != lower_target.len() {
        return false;
    }
    wide.iter()
        .zip(lower_target.iter())
        .all(|(&w, &t)| ascii_lower_u16(w) == t)
}

#[inline]
fn wide_eq_str_ignore_ascii_case(wide: &[u16], target: &str) -> bool {
    let mut iter = target.encode_utf16();
    for &w in wide {
        let Some(t) = iter.next() else {
            return false;
        };
        if ascii_lower_u16(w) != ascii_lower_u16(t) {
            return false;
        }
    }
    iter.next().is_none()
}

#[cfg(windows)]
pub(crate) mod win_proc {
    use std::ffi::c_void;

    pub const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
    pub const INVALID_HANDLE_VALUE: *mut c_void = -1isize as *mut c_void;
    pub const MAX_PATH: usize = 260;

    #[repr(C)]
    pub struct ProcessEntry32W {
        pub dw_size: u32,
        pub cnt_usage: u32,
        pub th32_process_id: u32,
        pub th32_default_heap_id: usize,
        pub th32_module_id: u32,
        pub cnt_threads: u32,
        pub th32_parent_process_id: u32,
        pub pc_pri_class_base: i32,
        pub dw_flags: u32,
        pub sz_exe_file: [u16; MAX_PATH],
    }

    impl ProcessEntry32W {
        pub fn zeroed() -> Self {
            Self {
                dw_size: std::mem::size_of::<Self>() as u32,
                cnt_usage: 0,
                th32_process_id: 0,
                th32_default_heap_id: 0,
                th32_module_id: 0,
                cnt_threads: 0,
                th32_parent_process_id: 0,
                pc_pri_class_base: 0,
                dw_flags: 0,
                sz_exe_file: [0u16; MAX_PATH],
            }
        }
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        pub fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> *mut c_void;
        pub fn Process32FirstW(h_snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
        pub fn Process32NextW(h_snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
        pub fn CloseHandle(h_object: *mut c_void) -> i32;
    }
}

/// Zero-spawn check whether any process with executable name `exe_name` is running.
/// Uses Win32 `CreateToolhelp32Snapshot` with in-place ASCII case-insensitive UTF-16 match.
#[cfg(windows)]
pub fn is_process_running(exe_name: &str) -> bool {
    let target = exe_name.trim();
    if target.is_empty() {
        return false;
    }
    let snap = unsafe { win_proc::CreateToolhelp32Snapshot(win_proc::TH32CS_SNAPPROCESS, 0) };
    if snap.is_null() || snap == win_proc::INVALID_HANDLE_VALUE {
        return false;
    }
    let mut entry = win_proc::ProcessEntry32W::zeroed();
    let mut found = false;
    let mut ok = unsafe { win_proc::Process32FirstW(snap, &mut entry) };
    while ok != 0 {
        let wide = wide_cstr_slice(&entry.sz_exe_file);
        if wide_eq_str_ignore_ascii_case(wide, target) {
            found = true;
            break;
        }
        ok = unsafe { win_proc::Process32NextW(snap, &mut entry) };
    }
    unsafe {
        win_proc::CloseHandle(snap);
    }
    found
}

#[cfg(not(windows))]
pub fn is_process_running(_exe_name: &str) -> bool {
    false
}

/// Scan running processes against cached target exe names with 0 heap allocations
/// when no tracked game is running. Returns PIDs per game aligned with `TRACKED_GAMES`.
#[cfg(windows)]
fn scan_target_processes(cache: &CachedExeTargets) -> [Vec<u32>; NUM_TRACKED_GAMES] {
    let mut matched: [Vec<u32>; NUM_TRACKED_GAMES] = std::array::from_fn(|_| Vec::new());
    let snap = unsafe { win_proc::CreateToolhelp32Snapshot(win_proc::TH32CS_SNAPPROCESS, 0) };
    if snap.is_null() || snap == win_proc::INVALID_HANDLE_VALUE {
        return matched;
    }

    let mut entry = win_proc::ProcessEntry32W::zeroed();
    let mut ok = unsafe { win_proc::Process32FirstW(snap, &mut entry) };
    while ok != 0 {
        let wide = wide_cstr_slice(&entry.sz_exe_file);
        cache.match_wide_into(wide, entry.th32_process_id, &mut matched);
        ok = unsafe { win_proc::Process32NextW(snap, &mut entry) };
    }

    unsafe {
        win_proc::CloseHandle(snap);
    }
    matched
}

#[cfg(not(windows))]
fn scan_target_processes(_cache: &CachedExeTargets) -> [Vec<u32>; NUM_TRACKED_GAMES] {
    std::array::from_fn(|_| Vec::new())
}

fn resolved_exe_names(
    id: &str,
    defaults: &[&str],
    custom_paths: &crate::setup_manager::PathsConfig,
) -> Vec<String> {
    let mut names: Vec<String> = defaults.iter().map(|s| s.to_ascii_lowercase()).collect();
    if let Some(ov) = custom_paths.games.get(id) {
        if let Some(fname) = Path::new(ov.game_exe.trim())
            .file_name()
            .and_then(|n| n.to_str())
        {
            let lower = fname.to_ascii_lowercase();
            let is_disallowed_launcher = (id == "WutheringWaves" && lower == "launcher.exe")
                || (id == "SilverPalace"
                    && !matches!(
                        lower.as_str(),
                        "silverpalaceclient-win64-shipping.exe" | "silverpalaceclient.exe"
                    ));
            if lower.ends_with(".exe") && !is_disallowed_launcher && !names.contains(&lower) {
                names.push(lower.clone());
            }
            if id == "FateGrandOrder"
                && (lower == "mumunxmain.exe" || lower == "mumunxdevice.exe")
            {
                for mumu_exe in ["mumunxmain.exe", "mumunxdevice.exe"] {
                    if !names.iter().any(|n| n == mumu_exe) {
                        names.push(mumu_exe.to_string());
                    }
                }
            }
        }
    }
    names
}

fn exe_names_for_games() -> Vec<(String, Vec<String>)> {
    let custom_paths = load_paths_config_sync();
    TRACKED_GAMES
        .iter()
        .map(|(id, _, defaults)| ((*id).to_string(), resolved_exe_names(id, defaults, &custom_paths)))
        .collect()
}

fn build_utf16_exe_targets() -> Vec<(&'static str, Vec<Vec<u16>>)> {
    let custom_paths = load_paths_config_sync();
    TRACKED_GAMES
        .iter()
        .map(|(id, _, defaults)| {
            let wide_list = resolved_exe_names(id, defaults, &custom_paths)
                .into_iter()
                .map(|s| s.encode_utf16().collect())
                .collect();
            (*id, wide_list)
        })
        .collect()
}

fn display_name_for_game(game: &str) -> &str {
    crate::game_meta::display_name(game)
}

impl GameTrackerState {
    fn scan_with_cached_targets(&self) -> [Vec<u32>; NUM_TRACKED_GAMES] {
        let cur_gen = paths_config_generation();
        let mut cache = self.exe_cache.lock().unwrap_or_else(|e| e.into_inner());
        let needs_rebuild = cache
            .as_ref()
            .map(|c| c.generation != cur_gen)
            .unwrap_or(true);
        if needs_rebuild {
            *cache = Some(CachedExeTargets::from_targets(
                cur_gen,
                build_utf16_exe_targets(),
            ));
        }
        scan_target_processes(cache.as_ref().unwrap())
    }

    /// Core poll routine. Builds a `GameRuntimeSnapshot` ONLY when `force_snapshot` is
    /// true or when a game started/stopped (`changed == true`). Drops the mutex BEFORE
    /// writing `playtime.json` to disk.
    fn poll_inner(&self, force_snapshot: bool) -> (bool, bool, Option<GameRuntimeSnapshot>) {
        let matched = self.scan_with_cached_targets();
        let any_matched = matched.iter().any(|p| !p.is_empty());

        // Fast idle path: no tracked game running now or previously and no snapshot requested.
        // Avoids acquiring `self.inner`, `SystemTime::now()`, and 9 HashMap lookups every tick.
        if !any_matched && !force_snapshot && !self.has_active.load(Ordering::Relaxed) {
            return (false, false, None);
        }

        let now = now_unix_secs();

        let mut changed = false;
        let mut today_cached: Option<String> = None;
        let mut save_payload: Option<(PathBuf, PlaytimeStoreFile)> = None;
        let mut snapshot: Option<GameRuntimeSnapshot> = None;
        let mut any_running = false;

        {
            let Ok(mut inner) = self.inner.lock() else {
                return (
                    false,
                    false,
                    if force_snapshot {
                        Some(GameRuntimeSnapshot {
                            updated_at: now,
                            games: HashMap::new(),
                        })
                    } else {
                        None
                    },
                );
            };

            let mut should_save = false;

            for ((game_id, _, _), mut pids) in TRACKED_GAMES.iter().zip(matched) {
                pids.sort_unstable();
                pids.dedup();
                let is_running = !pids.is_empty();

                if is_running {
                    any_running = true;
                    if let Some(sess) = inner.active.get_mut(*game_id) {
                        if sess.pids != pids {
                            sess.pids = pids;
                        }
                        // Periodic checkpoint flush every 60s so playtime survives crashes/reboots
                        let delta = now.saturating_sub(sess.last_flushed_at);
                        if delta >= FLUSH_INTERVAL_SECS {
                            sess.last_flushed_at = now;
                            let today = today_cached.get_or_insert_with(today_key);
                            let rec = inner.store.games.entry((*game_id).to_string()).or_default();
                            rec.total_seconds = rec.total_seconds.saturating_add(delta);
                            rec.last_played_at = Some(now);
                            *rec.daily_seconds.entry(today.clone()).or_insert(0) += delta;
                            trim_daily_history(&mut rec.daily_seconds);
                            should_save = true;
                        }
                    } else {
                        inner.active.insert(
                            (*game_id).to_string(),
                            ActiveSession {
                                started_at: now,
                                last_flushed_at: now,
                                pids,
                            },
                        );
                        let rec = inner.store.games.entry((*game_id).to_string()).or_default();
                        rec.sessions = rec.sessions.saturating_add(1);
                        rec.last_played_at = Some(now);
                        should_save = true;
                        changed = true;
                    }
                } else if let Some(sess) = inner.active.remove(*game_id) {
                    let delta = now.saturating_sub(sess.last_flushed_at);
                    let rec = inner.store.games.entry((*game_id).to_string()).or_default();
                    if delta > 0 {
                        let today = today_cached.get_or_insert_with(today_key);
                        rec.total_seconds = rec.total_seconds.saturating_add(delta);
                        *rec.daily_seconds.entry(today.clone()).or_insert(0) += delta;
                        trim_daily_history(&mut rec.daily_seconds);
                    }
                    rec.last_played_at = Some(now);
                    should_save = true;
                    changed = true;
                }
            }

            self.has_active.store(!inner.active.is_empty(), Ordering::Relaxed);

            if should_save {
                save_payload = Some((inner.store_path.clone(), inner.store.clone()));
            }

            if changed || force_snapshot {
                let today = today_cached.get_or_insert_with(today_key);
                let week_keys = recent_7_day_keys();
                snapshot = Some(build_snapshot(&inner, now, today, &week_keys));
            }
        }

        // Persist outside the lock so readers / UI snapshots never block on disk I/O
        if let Some((store_path, store)) = save_payload {
            save_store_file(&store_path, &store);
        }

        (changed, any_running, snapshot)
    }

    /// Poll OS processes, reconcile active sessions & playtime, and return `(changed, snapshot)`.
    pub fn poll_once(&self) -> (bool, GameRuntimeSnapshot) {
        let (changed, _, snap) = self.poll_inner(true);
        (
            changed,
            snap.unwrap_or_else(|| GameRuntimeSnapshot {
                updated_at: now_unix_secs(),
                games: HashMap::new(),
            }),
        )
    }

    /// Return a live snapshot served directly from cached in-memory state (computing
    /// elapsed `now - started_at` in-memory) without forcing an OS process scan.
    pub fn snapshot(&self) -> GameRuntimeSnapshot {
        let now = now_unix_secs();
        let today = today_key();
        let week_keys = recent_7_day_keys();
        let Ok(inner) = self.inner.lock() else {
            return GameRuntimeSnapshot {
                updated_at: now,
                games: HashMap::new(),
            };
        };
        build_snapshot(&inner, now, &today, &week_keys)
    }

    /// Spawn the background process watcher once at startup.
    pub fn spawn_watcher(tracker: Arc<Self>, events: EventSink) {
        thread::spawn(move || {
            // Prime initial state on boot
            let (_, mut any_running, _) = tracker.poll_inner(false);
            let (wake_lock, wake_cv) = visibility_wake();
            loop {
                let sleep_secs = if any_running || is_main_window_visible() {
                    WATCH_INTERVAL_SECS
                } else {
                    IDLE_HIDDEN_WATCH_INTERVAL_SECS
                };
                if let Ok(guard) = wake_lock.lock() {
                    let _ = wake_cv.wait_timeout(guard, Duration::from_secs(sleep_secs));
                } else {
                    thread::sleep(Duration::from_secs(sleep_secs));
                }
                let (changed, running, maybe_snap) = tracker.poll_inner(false);
                any_running = running;
                if changed {
                    if let Some(snap) = maybe_snap {
                        events.emit_game_runtime(snap);
                    }
                }
            }
        });
    }

    /// Close all running processes for `game`, flush playtime, and emit an immediate runtime update.
    pub fn stop_game(&self, game: &str, events: &EventSink) -> Result<String, String> {
        let (_, snap_before) = self.poll_once();
        let entry = snap_before
            .games
            .get(game)
            .ok_or_else(|| format!("Unsupported game: {game}"))?;

        if !entry.running || entry.pids.is_empty() {
            return Ok(format!("{} is not currently running", display_name_for_game(game)));
        }

        for pid in &entry.pids {
            let _ = hidden_cmd("taskkill.exe")
                .args(["/F", "/T", "/PID", &pid.to_string()])
                .output();
        }

        // Wait briefly for OS process table to reflect exit
        for _ in 0..8 {
            thread::sleep(Duration::from_millis(180));
            let (_, snap) = self.poll_once();
            if snap.games.get(game).is_some_and(|e| !e.running) {
                events.emit_game_runtime(snap);
                return Ok(format!("Closed {}", display_name_for_game(game)));
            }
        }

        // Fallback: kill by image name
        let game_exes = exe_names_for_games();
        if let Some((_, names)) = game_exes.into_iter().find(|(id, _)| id == game) {
            for exe in names {
                let _ = hidden_cmd("taskkill.exe")
                    .args(["/F", "/T", "/IM", &exe])
                    .output();
            }
        }

        thread::sleep(Duration::from_millis(250));
        let (_, snap_after) = self.poll_once();
        events.emit_game_runtime(snap_after);
        Ok(format!("Closed {}", display_name_for_game(game)))
    }
}

fn build_snapshot(
    inner: &TrackerInner,
    now: u64,
    today: &str,
    week_keys: &[String],
) -> GameRuntimeSnapshot {
    let mut games = HashMap::new();
    for (id, _, _) in TRACKED_GAMES {
        let rec = inner.store.games.get(*id);
        let active = inner.active.get(*id);

        let unflushed = active
            .map(|s| now.saturating_sub(s.last_flushed_at))
            .unwrap_or(0);
        let current_session_secs = active
            .map(|s| now.saturating_sub(s.started_at))
            .unwrap_or(0);

        let stored_total = rec.map(|r| r.total_seconds).unwrap_or(0);
        let stored_today = rec
            .and_then(|r| r.daily_seconds.get(today).copied())
            .unwrap_or(0);
        let stored_week: u64 = rec
            .map(|r| {
                week_keys
                    .iter()
                    .filter_map(|k| r.daily_seconds.get(k).copied())
                    .sum()
            })
            .unwrap_or(0);
        let recent_days: Vec<DailyPlaytime> = week_keys
            .iter()
            .rev()
            .map(|date| {
                let stored = rec
                    .and_then(|r| r.daily_seconds.get(date).copied())
                    .unwrap_or(0);
                let seconds = if date == today {
                    stored.saturating_add(unflushed)
                } else {
                    stored
                };
                DailyPlaytime {
                    date: date.clone(),
                    seconds,
                }
            })
            .collect();

        games.insert(
            (*id).to_string(),
            GameRuntimeEntry {
                game: (*id).to_string(),
                running: active.is_some(),
                pids: active.map(|s| s.pids.clone()).unwrap_or_default(),
                session_started_at: active.map(|s| s.started_at),
                current_session_secs,
                total_seconds: stored_total.saturating_add(unflushed),
                today_seconds: stored_today.saturating_add(unflushed),
                week_seconds: stored_week.saturating_add(unflushed),
                last_played_at: if active.is_some() {
                    Some(now)
                } else {
                    rec.and_then(|r| r.last_played_at)
                },
                sessions: rec.map(|r| r.sessions).unwrap_or(0),
                recent_days,
            },
        );
    }

    GameRuntimeSnapshot {
        updated_at: now,
        games,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn date_subtraction_handles_month_and_year_rollover() {
        assert_eq!(subtract_days(2026, 3, 2, 3), (2026, 2, 27));
        assert_eq!(subtract_days(2024, 3, 1, 1), (2024, 2, 29));
        assert_eq!(subtract_days(2026, 1, 1, 1), (2025, 12, 31));
    }

    #[test]
    fn tracker_snapshot_includes_all_tracked_games() {
        let tracker = GameTrackerState::default();
        let snap = tracker.snapshot();
        for (id, _, _) in TRACKED_GAMES {
            assert!(snap.games.contains_key(*id), "missing {id}");
        }
    }

    #[test]
    fn snapshot_recent_days_is_oldest_to_newest_with_live_today_seconds() {
        let week_keys = vec![
            "2026-11-30".to_string(),
            "2026-11-29".to_string(),
            "2026-11-28".to_string(),
            "2026-11-27".to_string(),
            "2026-11-26".to_string(),
            "2026-11-25".to_string(),
            "2026-11-24".to_string(),
        ];
        let mut daily_seconds = BTreeMap::new();
        daily_seconds.insert("2026-11-24".to_string(), 600);
        daily_seconds.insert("2026-11-28".to_string(), 1200);
        daily_seconds.insert("2026-11-30".to_string(), 180);

        let mut store = PlaytimeStoreFile::default();
        store.games.insert(
            "GenshinImpact".to_string(),
            GamePlaytimeRecord {
                total_seconds: 1980,
                sessions: 3,
                last_played_at: Some(1_000),
                daily_seconds,
            },
        );
        let mut active = HashMap::new();
        active.insert(
            "GenshinImpact".to_string(),
            ActiveSession {
                started_at: 900,
                last_flushed_at: 960,
                pids: vec![1234],
            },
        );
        let inner = TrackerInner {
            store,
            active,
            store_path: PathBuf::from("unused.json"),
        };

        let snap = build_snapshot(&inner, 1_005, "2026-11-30", &week_keys);
        let gi = snap.games.get("GenshinImpact").expect("gi entry");
        assert_eq!(gi.recent_days.len(), 7);
        assert_eq!(gi.recent_days[0].date, "2026-11-24");
        assert_eq!(gi.recent_days[0].seconds, 600);
        assert_eq!(gi.recent_days[4].date, "2026-11-28");
        assert_eq!(gi.recent_days[4].seconds, 1200);
        assert_eq!(gi.recent_days[6].date, "2026-11-30");
        // 180 stored + 45 unflushed (1005 - 960) = 225, matching today_seconds without double counting
        assert_eq!(gi.recent_days[6].seconds, 225);
        assert_eq!(gi.today_seconds, 225);
        assert_eq!(
            gi.recent_days.iter().map(|d| d.seconds).sum::<u64>(),
            gi.week_seconds
        );
    }

    #[test]
    fn cached_exe_targets_matches_case_insensitively_with_length_mask() {
        let targets = CachedExeTargets::from_targets(1, build_utf16_exe_targets());
        let mut matched: [Vec<u32>; NUM_TRACKED_GAMES] = std::array::from_fn(|_| Vec::new());

        let star_rail: Vec<u16> = "StarRail.EXE".encode_utf16().collect();
        let unrelated: Vec<u16> = "svchost.exe".encode_utf16().collect();
        let long_unrelated: Vec<u16> = "x".repeat(80).encode_utf16().collect();

        targets.match_wide_into(&star_rail, 4242, &mut matched);
        targets.match_wide_into(&unrelated, 1111, &mut matched);
        targets.match_wide_into(&long_unrelated, 9999, &mut matched);

        let sr_idx = TRACKED_GAMES
            .iter()
            .position(|(id, _, _)| *id == "StarRail")
            .unwrap();
        assert_eq!(matched[sr_idx], vec![4242]);
        for (idx, pids) in matched.iter().enumerate() {
            if idx != sr_idx {
                assert!(pids.is_empty(), "unexpected match at idx {idx}");
            }
        }
    }

    #[test]
    fn silver_palace_excludes_launcher_exes_from_tracked_gameplay_processes() {
        let defaults = crate::game_meta::by_id("SilverPalace")
            .expect("SilverPalace meta")
            .process_exes;

        for configured in [
            r"D:\SilverPalaceLauncherGlobal\Launcher.exe",
            r"D:\SilverPalaceLauncherGlobal\1.2.8.2345\SilverPalaceLauncherGlobal.exe",
            r"D:\SilverPalaceLauncherGlobal\Silver Palace\SilverPalaceClient.exe",
            r"D:\SilverPalaceLauncherGlobal\Silver Palace\SilverPalace\Binaries\Win64\SilverPalaceClient-Win64-Shipping.exe",
        ] {
            let mut cfg = crate::setup_manager::PathsConfig::default();
            cfg.games.insert(
                "SilverPalace".to_string(),
                crate::setup_manager::GamePathOverride {
                    game_exe: configured.to_string(),
                    bot_exe: String::new(),
                },
            );
            let resolved = resolved_exe_names("SilverPalace", defaults, &cfg);
            assert_eq!(
                resolved,
                vec![
                    "silverpalaceclient-win64-shipping.exe".to_string(),
                    "silverpalaceclient.exe".to_string()
                ],
                "configured={configured} produced unexpected tracked exes: {resolved:?}"
            );
            assert!(!resolved.contains(&"launcher.exe".to_string()));
            assert!(!resolved.contains(&"silverpalacelauncherglobal.exe".to_string()));
        }
    }
}
