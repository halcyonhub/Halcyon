//! Built-in multi-game updater, Collapse-style verifier/repairer and pre-daily auto-updater.
//!
//! Providers:
//! - `sophon`    — HoYoPlay Sophon chunk CDN (Genshin Impact, Star Rail, Zenless Zone Zero)
//! - `kuro`      — Kuro Games public file CDN (Wuthering Waves)
//! - `gryphline` — Gryphline / Hypergryph launcher API (Arknights: Endfield, check + full package)
//! - `platform`  — Steam / official-launcher / emulator assisted titles
//!
//! All work runs on plain `std::thread` workers backed by a pooled HTTP/2-capable `reqwest`
//! (rustls + ring + h2) transport. Every job is registered in a global registry with cooperative
//! cancel / pause flags, a shared token-bucket bandwidth limiter and a single throttled progress
//! reporter thread (≥250 ms between frames so bounded SSE subscriber queues are never flooded).

pub mod gryphline;
pub mod hpatch;
pub mod kuro;
pub mod platform;
pub mod sophon;
pub mod sophon_patch;
pub mod verifier;

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::events::{ActivityProgressEvent, CoreEvent, EventSink};
use crate::runner::RunnerLogEvent;
use crate::ui_state::UiStateStore;

/* ===========================
   PUBLIC TYPES
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
pub struct GameUpdateInfo {
    pub game_id: String,
    /// `"sophon" | "kuro" | "gryphline" | "steam" | "launcher" | "emulator"`
    pub provider: String,
    /// `"global" | "cn"`
    pub region: String,
    pub install_dir: Option<String>,
    /// A validated launcher executable, independent of the game client or its version.
    #[serde(default)]
    pub launcher_available: bool,
    pub installed_version: Option<String>,
    pub latest_version: Option<String>,
    pub predownload_version: Option<String>,
    pub update_available: bool,
    pub predownload_available: bool,
    pub download_bytes: u64,
    pub unpacked_bytes: u64,
    pub supports_native_update: bool,
    pub supports_verify: bool,
    pub supports_predownload: bool,
    pub available_voice_packs: Vec<String>,
    pub installed_voice_packs: Vec<String>,
    pub status_note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct VerifyFileIssue {
    pub path: String,
    /// `"missing" | "size_mismatch" | "hash_mismatch"`
    pub kind: String,
    pub expected_size: u64,
    pub actual_size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
pub struct VerifyReport {
    pub game_id: String,
    pub total_files: usize,
    pub verified_files: usize,
    pub missing_files: usize,
    pub corrupted_files: usize,
    pub repair_bytes: u64,
    pub issues: Vec<VerifyFileIssue>,
    pub repaired_files: usize,
    pub duration_ms: u64,
    pub cancelled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
pub struct GameUpdaterJobState {
    pub game_id: String,
    /// `"update" | "predownload" | "install" | "verify" | "repair"`
    pub action: String,
    pub stage: String,
    pub message: String,
    pub percent: f64,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub speed_bps: u64,
    pub files_done: usize,
    pub files_total: usize,
    pub paused: bool,
    pub running: bool,
    pub error: Option<String>,
}

pub const CANCELLED: &str = "Cancelled by user";
/// Error marker when a server answers a ranged request with the full body: a resumed transfer
/// cannot continue against it and must restart from byte 0.
pub const RANGE_IGNORED: &str = "server ignored Range request";
pub const DEFAULT_MAX_THREADS: usize = 16;

pub fn game_display_name(game_id: &str) -> &'static str {
    match game_id {
        "GenshinImpact" => "Genshin Impact",
        "StarRail" => "Honkai: Star Rail",
        "ZenlessZoneZero" => "Zenless Zone Zero",
        "WutheringWaves" => "Wuthering Waves",
        "Endfield" => "Arknights: Endfield",
        "Arknights" => "Arknights",
        "Nikke" => "NIKKE",
        "Morimens" => "Morimens",
        "SilverPalace" => "Silver Palace",
        "FateGrandOrder" => "Fate/Grand Order",
        _ => "Game",
    }
}

pub const ALL_GAMES: &[&str] = &[
    "GenshinImpact",
    "StarRail",
    "ZenlessZoneZero",
    "WutheringWaves",
    "Endfield",
    "Arknights",
    "Nikke",
    "Morimens",
    "SilverPalace",
    "FateGrandOrder",
];

/* ===========================
   SETTINGS (live from UiStateStore)
=========================== */

static UI_STATE: OnceLock<UiStateStore> = OnceLock::new();

/// Register the shared `UiStateStore` so updater settings always reflect live preferences.
pub fn register_ui_state(store: UiStateStore) {
    let _ = UI_STATE.set(store);
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct UpdaterSettings {
    pub auto_update_before_dailies: bool,
    pub max_threads: usize,
    pub speed_limit_mbps: u32,
}

pub fn clamp_threads(raw: usize) -> usize {
    if raw == 0 {
        DEFAULT_MAX_THREADS
    } else {
        raw.clamp(4, 32)
    }
}

pub fn current_settings() -> UpdaterSettings {
    let prefs = match UI_STATE.get() {
        Some(store) => store.get().prefs,
        None => crate::ui_state::AppPreferences::default(),
    };
    UpdaterSettings {
        auto_update_before_dailies: prefs.auto_update_games_before_dailies,
        max_threads: clamp_threads(prefs.game_updater_max_threads as usize),
        speed_limit_mbps: prefs.game_updater_speed_limit_mbps,
    }
}

/* ===========================
   TOKEN-BUCKET BANDWIDTH LIMITER
=========================== */

pub struct RateLimiter {
    bytes_per_sec: AtomicU64,
    state: Mutex<(f64, Instant)>,
}

impl RateLimiter {
    pub fn new(speed_limit_mbps: u32) -> Self {
        let limiter = Self {
            bytes_per_sec: AtomicU64::new(0),
            state: Mutex::new((0.0, Instant::now())),
        };
        limiter.set_limit_mbps(speed_limit_mbps);
        limiter
    }

    /// `mbps` is megabits per second; 0 = unlimited.
    pub fn set_limit_mbps(&self, mbps: u32) {
        let bps = (mbps as u64) * 1_000_000 / 8;
        self.bytes_per_sec.store(bps, Ordering::Relaxed);
    }

    pub fn limit_bytes_per_sec(&self) -> u64 {
        self.bytes_per_sec.load(Ordering::Relaxed)
    }

    /// Debit `n` bytes and return how long the caller must wait before continuing.
    pub fn debit(&self, n: u64) -> Duration {
        let rate = self.bytes_per_sec.load(Ordering::Relaxed);
        if rate == 0 {
            return Duration::ZERO;
        }
        let rate_f = rate as f64;
        let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let now = Instant::now();
        let elapsed = now.duration_since(guard.1).as_secs_f64();
        // Refill, capping burst at one second worth of tokens.
        guard.0 = (guard.0 + elapsed * rate_f).min(rate_f);
        guard.1 = now;
        guard.0 -= n as f64;
        if guard.0 >= 0.0 {
            Duration::ZERO
        } else {
            Duration::from_secs_f64((-guard.0) / rate_f)
        }
    }
}

/* ===========================
   JOB CONTROL
=========================== */

fn atomic_saturating_sub(a: &AtomicU64, n: u64) {
    let mut cur = a.load(Ordering::Relaxed);
    loop {
        let next = cur.saturating_sub(n);
        match a.compare_exchange_weak(cur, next, Ordering::Relaxed, Ordering::Relaxed) {
            Ok(_) => return,
            Err(actual) => cur = actual,
        }
    }
}

pub struct JobCtl {
    pub game_id: String,
    pub action: String,
    cancel: AtomicBool,
    paused: AtomicBool,
    running: AtomicBool,
    pub limiter: RateLimiter,
    pub threads: usize,
    /// Actual network bytes received (drives `speed_bps` and final download summaries).
    downloaded: AtomicU64,
    /// Total bytes completed in the current transfer phase (network + locally reused/cached).
    progress_bytes: AtomicU64,
    total_bytes: AtomicU64,
    work_done: AtomicU64,
    work_total: AtomicU64,
    files_done: AtomicUsize,
    files_total: AtomicUsize,
    speed_bps: AtomicU64,
    stage: Mutex<(String, String)>,
    error: Mutex<Option<String>>,
    external_cancel: Mutex<Option<Arc<AtomicBool>>>,
}

impl JobCtl {
    pub fn new(game_id: &str, action: &str, settings: UpdaterSettings) -> Self {
        Self {
            game_id: game_id.to_string(),
            action: action.to_string(),
            cancel: AtomicBool::new(false),
            paused: AtomicBool::new(false),
            running: AtomicBool::new(true),
            limiter: RateLimiter::new(settings.speed_limit_mbps),
            threads: clamp_threads(settings.max_threads),
            downloaded: AtomicU64::new(0),
            progress_bytes: AtomicU64::new(0),
            total_bytes: AtomicU64::new(0),
            work_done: AtomicU64::new(0),
            work_total: AtomicU64::new(0),
            files_done: AtomicUsize::new(0),
            files_total: AtomicUsize::new(0),
            speed_bps: AtomicU64::new(0),
            stage: Mutex::new(("checking".to_string(), "Preparing…".to_string())),
            error: Mutex::new(None),
            external_cancel: Mutex::new(None),
        }
    }

    /// Detached control block for tests and synchronous helpers.
    pub fn standalone(game_id: &str, action: &str, threads: usize) -> Self {
        Self::new(
            game_id,
            action,
            UpdaterSettings {
                auto_update_before_dailies: false,
                max_threads: threads,
                speed_limit_mbps: 0,
            },
        )
    }

    pub fn link_external_cancel(&self, flag: Arc<AtomicBool>) {
        if let Ok(mut slot) = self.external_cancel.lock() {
            *slot = Some(flag);
        }
    }

    pub fn is_cancelled(&self) -> bool {
        if self.cancel.load(Ordering::Relaxed) {
            return true;
        }
        let external = self
            .external_cancel
            .lock()
            .ok()
            .and_then(|g| g.as_ref().map(|f| f.load(Ordering::Relaxed)))
            .unwrap_or(false);
        if external {
            self.cancel.store(true, Ordering::Relaxed);
        }
        external
    }

    pub fn cancel(&self) {
        self.cancel.store(true, Ordering::Relaxed);
        self.paused.store(false, Ordering::Relaxed);
    }

    pub fn set_paused(&self, paused: bool) {
        self.paused.store(paused, Ordering::Relaxed);
    }

    pub fn is_paused(&self) -> bool {
        self.paused.load(Ordering::Relaxed)
    }

    pub fn is_running(&self) -> bool {
        self.running.load(Ordering::Relaxed)
    }

    /// Cooperative checkpoint: blocks while paused, errors with `CANCELLED` once cancelled.
    pub fn checkpoint(&self) -> Result<(), String> {
        loop {
            if self.is_cancelled() {
                return Err(CANCELLED.to_string());
            }
            if !self.is_paused() {
                return Ok(());
            }
            std::thread::sleep(Duration::from_millis(150));
        }
    }

    /// Apply the bandwidth limit for `n` freshly received bytes.
    pub fn throttle(&self, n: u64) -> Result<(), String> {
        let mut wait = self.limiter.debit(n);
        while !wait.is_zero() {
            self.checkpoint()?;
            if self.limiter.limit_bytes_per_sec() == 0 {
                break;
            }
            let slice = wait.min(Duration::from_millis(100));
            std::thread::sleep(slice);
            wait = wait.saturating_sub(slice);
        }
        Ok(())
    }

    pub fn add_downloaded(&self, n: u64) {
        self.downloaded.fetch_add(n, Ordering::Relaxed);
        self.progress_bytes.fetch_add(n, Ordering::Relaxed);
    }

    pub fn sub_downloaded(&self, n: u64) {
        atomic_saturating_sub(&self.downloaded, n);
        atomic_saturating_sub(&self.progress_bytes, n);
    }

    /// Credit locally reused or cached bytes toward transfer progress without
    /// counting them toward network `speed_bps` or `downloaded()`.
    pub fn add_processed_bytes(&self, n: u64) {
        self.progress_bytes.fetch_add(n, Ordering::Relaxed);
    }

    pub fn sub_processed_bytes(&self, n: u64) {
        atomic_saturating_sub(&self.progress_bytes, n);
    }

    pub fn downloaded(&self) -> u64 {
        self.downloaded.load(Ordering::Relaxed)
    }

    pub fn set_total_bytes(&self, n: u64) {
        self.total_bytes.store(n, Ordering::Relaxed);
        self.progress_bytes.store(0, Ordering::Relaxed);
    }

    pub fn add_total_bytes(&self, n: u64) {
        self.total_bytes.fetch_add(n, Ordering::Relaxed);
    }

    pub fn sub_total_bytes(&self, n: u64) {
        atomic_saturating_sub(&self.total_bytes, n);
    }

    pub fn set_work_total(&self, n: u64) {
        self.work_total.store(n, Ordering::Relaxed);
        self.work_done.store(0, Ordering::Relaxed);
    }

    pub fn add_work(&self, n: u64) {
        self.work_done.fetch_add(n, Ordering::Relaxed);
    }

    /// Take back work credited for bytes that were later discarded (e.g. a stale resumed file).
    pub fn sub_work(&self, n: u64) {
        atomic_saturating_sub(&self.work_done, n);
    }

    pub fn set_files_total(&self, n: usize) {
        self.files_total.store(n, Ordering::Relaxed);
        self.files_done.store(0, Ordering::Relaxed);
    }

    pub fn file_done(&self) {
        self.files_done.fetch_add(1, Ordering::Relaxed);
    }

    pub fn set_stage(&self, stage: &str, message: impl Into<String>) {
        if let Ok(mut g) = self.stage.lock() {
            *g = (stage.to_string(), message.into());
        }
    }

    pub fn set_error(&self, err: Option<String>) {
        if let Ok(mut g) = self.error.lock() {
            *g = err;
        }
    }

    fn finish(&self) {
        self.running.store(false, Ordering::Relaxed);
        self.paused.store(false, Ordering::Relaxed);
        self.speed_bps.store(0, Ordering::Relaxed);
    }

    pub fn snapshot(&self) -> GameUpdaterJobState {
        let (stage, message) = self
            .stage
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        let progress = self.progress_bytes.load(Ordering::Relaxed);
        let total = self.total_bytes.load(Ordering::Relaxed);
        let work_done = self.work_done.load(Ordering::Relaxed);
        let work_total = self.work_total.load(Ordering::Relaxed);
        let files_done = self.files_done.load(Ordering::Relaxed);
        let files_total = self.files_total.load(Ordering::Relaxed);
        let percent = if stage == "done" {
            100.0
        } else if work_total > 0 {
            work_done as f64 * 100.0 / work_total as f64
        } else if total > 0 {
            progress as f64 * 100.0 / total as f64
        } else if files_total > 0 {
            files_done as f64 * 100.0 / files_total as f64
        } else {
            0.0
        };
        GameUpdaterJobState {
            game_id: self.game_id.clone(),
            action: self.action.clone(),
            stage,
            message,
            percent: (percent.clamp(0.0, 100.0) * 10.0).round() / 10.0,
            downloaded_bytes: progress,
            total_bytes: total.max(progress),
            speed_bps: self.speed_bps.load(Ordering::Relaxed),
            files_done,
            files_total,
            paused: self.is_paused(),
            running: self.is_running(),
            error: self.error.lock().ok().and_then(|g| g.clone()),
        }
    }
}

/* ===========================
   PROGRESS REPORTING
=========================== */

fn emit_progress(sink: &EventSink, state: &GameUpdaterJobState) {
    sink.emit(CoreEvent::GameUpdaterProgress(state.clone()));
    let title = match state.action.as_str() {
        "verify" => format!("Verifying {}", game_display_name(&state.game_id)),
        "repair" => format!("Repairing {}", game_display_name(&state.game_id)),
        "predownload" => format!("Pre-downloading {}", game_display_name(&state.game_id)),
        "install" => format!("Installing {}", game_display_name(&state.game_id)),
        _ => format!("Updating {}", game_display_name(&state.game_id)),
    };
    sink.emit_activity_progress(ActivityProgressEvent {
        key: format!("game_update:{}", state.game_id),
        title,
        stage: state.stage.clone(),
        message: state.message.clone(),
        percent: Some(state.percent.round().clamp(0.0, 100.0) as u8),
        downloaded_bytes: state.downloaded_bytes,
        total_bytes: if state.total_bytes > 0 {
            Some(state.total_bytes)
        } else {
            None
        },
        speed_bps: state.speed_bps,
    });
}

const REPORT_INTERVAL: Duration = Duration::from_millis(250);

/// Sets a flag when dropped — including while a panic unwinds — so a scoped helper thread
/// polling it always exits and `std::thread::scope` can return.
struct SetOnDrop<'a>(&'a AtomicBool);

impl Drop for SetOnDrop<'_> {
    fn drop(&mut self) {
        self.0.store(true, Ordering::Release);
    }
}

/// Run `work` with a dedicated reporter thread emitting throttled progress frames.
fn run_with_reporter<T>(
    ctl: &Arc<JobCtl>,
    sink: Option<&EventSink>,
    work: impl FnOnce() -> T,
) -> T {
    let done = AtomicBool::new(false);
    std::thread::scope(|scope| {
        let done_ref = &done;
        let ctl_ref = Arc::clone(ctl);
        let sink_ref = sink.cloned();
        scope.spawn(move || {
            let mut last_bytes = ctl_ref.downloaded();
            let mut last_t = Instant::now();
            let mut smoothed = 0.0f64;
            while !done_ref.load(Ordering::Acquire) {
                std::thread::sleep(REPORT_INTERVAL);
                let now = Instant::now();
                let bytes = ctl_ref.downloaded();
                let dt = now.duration_since(last_t).as_secs_f64().max(0.05);
                let inst = bytes.saturating_sub(last_bytes) as f64 / dt;
                smoothed = if smoothed <= 1.0 {
                    inst
                } else {
                    smoothed * 0.7 + inst * 0.3
                };
                if ctl_ref.is_paused() {
                    smoothed = 0.0;
                }
                ctl_ref
                    .speed_bps
                    .store(smoothed.round() as u64, Ordering::Relaxed);
                last_bytes = bytes;
                last_t = now;
                if let Some(s) = sink_ref.as_ref() {
                    emit_progress(s, &ctl_ref.snapshot());
                }
            }
        });
        // A panicking `work` must still stop the reporter, or the scope would join it forever.
        let _stop_reporter = SetOnDrop(&done);
        work()
    })
}

/* ===========================
   JOB REGISTRY
=========================== */

fn jobs() -> &'static Mutex<HashMap<String, Arc<JobCtl>>> {
    static JOBS: OnceLock<Mutex<HashMap<String, Arc<JobCtl>>>> = OnceLock::new();
    JOBS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn verify_reports() -> &'static Mutex<HashMap<String, VerifyReport>> {
    static REPORTS: OnceLock<Mutex<HashMap<String, VerifyReport>>> = OnceLock::new();
    REPORTS.get_or_init(|| Mutex::new(HashMap::new()))
}

/// RAII owner of a reserved job slot.
///
/// Every exit path — normal completion, an early error, a failed thread spawn, or a panic
/// unwinding out of the job body — drops the guard, which marks a still-running job as finished
/// so its `game_id` can never stay wedged as "already running". (Release builds use
/// `panic = "abort"`, so there a panic ends the whole process instead of unwinding.)
struct JobSlotGuard {
    ctl: Arc<JobCtl>,
    sink: Option<EventSink>,
}

impl JobSlotGuard {
    fn ctl(&self) -> &Arc<JobCtl> {
        &self.ctl
    }
}

impl Drop for JobSlotGuard {
    fn drop(&mut self) {
        if !self.ctl.is_running() {
            return;
        }
        let msg = if std::thread::panicking() {
            "Updater stopped after an internal error — partial downloads were kept for the next attempt"
        } else {
            "Updater job ended unexpectedly"
        };
        self.ctl.set_error(Some(msg.to_string()));
        self.ctl.set_stage("error", msg);
        self.ctl.finish();
        if let Some(s) = self.sink.as_ref() {
            emit_progress(s, &self.ctl.snapshot());
        }
    }
}

/// Executable names whose process means `game_id` is running: the game tracker's defaults plus
/// the configured game exe (the tracker's rule, minus WuWa's generic `launcher.exe`).
fn game_process_names(game_id: &str) -> Vec<String> {
    let mut names: Vec<String> = crate::game_tracker::TRACKED_GAMES
        .iter()
        .find(|(id, _, _)| *id == game_id)
        .map(|(_, _, exes)| exes.iter().map(|e| e.to_ascii_lowercase()).collect())
        .unwrap_or_default();
    if provider_for(game_id).is_some() {
        let configured = configured_game_exe(game_id)
            .and_then(|p| p.file_name().map(|n| n.to_string_lossy().to_ascii_lowercase()));
        if let Some(exe) = configured {
            let disallowed_override = (game_id == "WutheringWaves" && exe == "launcher.exe")
                || (game_id == "SilverPalace"
                    && !matches!(
                        exe.as_str(),
                        "silverpalaceclient-win64-shipping.exe" | "silverpalaceclient.exe"
                    ));
            if exe.ends_with(".exe") && !disallowed_override && !names.contains(&exe) {
                names.push(exe);
            }
        }
    }
    names
}

/// Refuse jobs that rewrite or read the live install while the game has it open. Pre-downloads
/// only write Halcyon's own `.halcyon_predownload` cache, so they may run alongside the game.
fn ensure_not_running_with(
    game_id: &str,
    action: &str,
    process_names: &[String],
    is_running: &dyn Fn(&str) -> bool,
) -> Result<(), String> {
    if action == "predownload" {
        return Ok(());
    }
    if process_names.iter().any(|n| is_running(n)) {
        return Err(format!(
            "Close {} before updating or verifying files",
            game_display_name(game_id)
        ));
    }
    Ok(())
}

fn ensure_game_not_running(game_id: &str, action: &str) -> Result<(), String> {
    if action == "predownload" {
        return Ok(());
    }
    ensure_not_running_with(
        game_id,
        action,
        &game_process_names(game_id),
        &crate::game_tracker::is_process_running,
    )
}

/// Reserve a job slot for `game_id`, failing if another job for the same game is running.
fn reserve_job_slot(
    game_id: &str,
    action: &str,
    sink: Option<EventSink>,
) -> Result<JobSlotGuard, String> {
    let mut map = jobs().lock().map_err(|_| "Updater job registry poisoned")?;
    if let Some(existing) = map.get(game_id) {
        if existing.is_running() {
            return Err(format!(
                "A {} job is already running for {}",
                existing.action,
                game_display_name(game_id)
            ));
        }
    }
    let ctl = Arc::new(JobCtl::new(game_id, action, current_settings()));
    map.insert(game_id.to_string(), Arc::clone(&ctl));
    Ok(JobSlotGuard { ctl, sink })
}

/// Refuse the job while the game is running (outside the registry lock), then reserve its slot.
fn reserve_job(
    game_id: &str,
    action: &str,
    sink: Option<EventSink>,
) -> Result<JobSlotGuard, String> {
    ensure_game_not_running(game_id, action)?;
    reserve_job_slot(game_id, action, sink)
}

fn finalize_job(ctl: &Arc<JobCtl>, sink: Option<&EventSink>, result: &Result<String, String>) {
    match result {
        Ok(msg) => {
            ctl.set_error(None);
            ctl.set_stage("done", msg.clone());
        }
        Err(e) if e == CANCELLED => {
            ctl.set_error(Some(e.clone()));
            ctl.set_stage("cancelled", "Cancelled — temporary download files cleaned up");
        }
        Err(e) => {
            ctl.set_error(Some(e.clone()));
            ctl.set_stage("error", e.clone());
        }
    }
    ctl.finish();
    if let Some(s) = sink {
        emit_progress(s, &ctl.snapshot());
    }
}

/// Run a reserved job on the current thread (with progress reporting) and finalize it.
/// Consumes the slot guard, so the slot is released on every exit path, panics included.
fn run_job_inline(
    slot: JobSlotGuard,
    work: impl FnOnce(&Arc<JobCtl>) -> Result<String, String>,
) -> Result<String, String> {
    let ctl = slot.ctl();
    let sink = slot.sink.as_ref();
    if let Some(s) = sink {
        emit_progress(s, &ctl.snapshot());
    }
    let result = run_with_reporter(ctl, sink, || work(ctl));
    finalize_job(ctl, sink, &result);
    result
}

fn spawn_job(
    game_id: &str,
    action: &str,
    sink: EventSink,
    work: impl FnOnce(&Arc<JobCtl>) -> Result<String, String> + Send + 'static,
) -> Result<GameUpdaterJobState, String> {
    let slot = reserve_job(game_id, action, Some(sink))?;
    let ctl = Arc::clone(slot.ctl());
    // On spawn failure the closure — and the slot guard inside it — is dropped, finishing the job.
    std::thread::Builder::new()
        .name(format!("halcyon-game-updater-{game_id}"))
        .spawn(move || {
            let _ = run_job_inline(slot, work);
        })
        .map_err(|e| format!("Failed to start updater thread: {e}"))?;
    Ok(ctl.snapshot())
}

fn find_job(game_id: &str) -> Option<Arc<JobCtl>> {
    jobs().lock().ok().and_then(|m| m.get(game_id).cloned())
}

/* ===========================
   PROVIDER DISPATCH
=========================== */

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Provider {
    Sophon,
    Kuro,
    Gryphline,
    Steam,
    Launcher,
    Emulator,
}

pub fn provider_for(game_id: &str) -> Option<Provider> {
    match game_id {
        "GenshinImpact" | "StarRail" | "ZenlessZoneZero" => Some(Provider::Sophon),
        "WutheringWaves" => Some(Provider::Kuro),
        "Endfield" => Some(Provider::Gryphline),
        "Morimens" => Some(Provider::Steam),
        "Arknights" | "Nikke" | "SilverPalace" => Some(Provider::Launcher),
        "FateGrandOrder" => Some(Provider::Emulator),
        _ => None,
    }
}

/// Configured game executable path from Halcyon's environment scan (Settings → Paths).
pub fn configured_game_exe(game_id: &str) -> Option<PathBuf> {
    let scan = crate::runner::scan_environment_sync();
    scan.games
        .into_iter()
        .find(|g| g.id == game_id)
        .map(|g| PathBuf::from(g.game_exe))
        .filter(|p| !p.as_os_str().is_empty())
}

pub fn check_game_update_sync(game_id: &str) -> Result<GameUpdateInfo, String> {
    check_game_update_with_exe(game_id, configured_game_exe(game_id))
}

fn check_game_update_with_exe(game_id: &str, exe: Option<PathBuf>) -> Result<GameUpdateInfo, String> {
    let provider = provider_for(game_id).ok_or_else(|| format!("Unsupported game: {game_id}"))?;
    match provider {
        Provider::Sophon => sophon::check(game_id, exe.as_deref()),
        Provider::Kuro => kuro::check(game_id, exe.as_deref()),
        Provider::Gryphline => gryphline::check(game_id, exe.as_deref()),
        Provider::Steam | Provider::Launcher | Provider::Emulator => {
            Ok(platform::check(game_id, exe.as_deref()))
        }
    }
}

pub fn check_all_game_updates_sync() -> Vec<GameUpdateInfo> {
    let scan = crate::runner::scan_environment_sync();
    let handles: Vec<_> = ALL_GAMES
        .iter()
        .map(|id| {
            let id = id.to_string();
            let exe = scan
                .games
                .iter()
                .find(|g| g.id == id)
                .map(|g| PathBuf::from(&g.game_exe))
                .filter(|p| !p.as_os_str().is_empty());
            std::thread::spawn(move || {
                check_game_update_with_exe(&id, exe).unwrap_or_else(|e| GameUpdateInfo {
                    game_id: id.clone(),
                    provider: provider_name(provider_for(&id)).to_string(),
                    region: "global".to_string(),
                    status_note: Some(e),
                    ..Default::default()
                })
            })
        })
        .collect();
    handles.into_iter().filter_map(|h| h.join().ok()).collect()
}

pub fn provider_name(p: Option<Provider>) -> &'static str {
    match p {
        Some(Provider::Sophon) => "sophon",
        Some(Provider::Kuro) => "kuro",
        Some(Provider::Gryphline) => "gryphline",
        Some(Provider::Steam) => "steam",
        Some(Provider::Launcher) => "launcher",
        Some(Provider::Emulator) => "emulator",
        None => "launcher",
    }
}

fn normalize_mode(mode: &str) -> Result<&'static str, String> {
    match mode.trim().to_ascii_lowercase().as_str() {
        "" | "update" => Ok("update"),
        "predownload" | "pre_download" | "pre-download" => Ok("predownload"),
        "install" => Ok("install"),
        other => Err(format!("Unknown update mode: {other}")),
    }
}

/// Execute an update/predownload/install job body for `game_id` (blocking).
fn run_update_body(
    ctl: &Arc<JobCtl>,
    game_id: &str,
    mode: &str,
    voice_packs: Option<Vec<String>>,
) -> Result<String, String> {
    let exe = configured_game_exe(game_id);
    match provider_for(game_id) {
        Some(Provider::Sophon) => sophon::run_update(ctl, game_id, exe.as_deref(), mode, voice_packs),
        Some(Provider::Kuro) => kuro::run_update(ctl, game_id, exe.as_deref(), mode),
        Some(Provider::Gryphline) => gryphline::run_update(ctl, game_id, exe.as_deref(), mode),
        Some(_) => Err(format!(
            "{} is updated through its official platform — use open_game_platform_updater",
            game_display_name(game_id)
        )),
        None => Err(format!("Unsupported game: {game_id}")),
    }
}

pub fn start_game_update_sync(
    sink: EventSink,
    game_id: String,
    mode: String,
    voice_packs: Option<Vec<String>>,
) -> Result<GameUpdaterJobState, String> {
    let mode = normalize_mode(&mode)?;
    match provider_for(&game_id) {
        Some(Provider::Sophon) | Some(Provider::Kuro) | Some(Provider::Gryphline) => {}
        Some(_) => {
            return Err(format!(
                "{} is updated through its official platform — use open_game_platform_updater",
                game_display_name(&game_id)
            ));
        }
        None => return Err(format!("Unsupported game: {game_id}")),
    }
    let gid = game_id.clone();
    spawn_job(&game_id, mode, sink, move |ctl| {
        run_update_body(ctl, &gid, mode, voice_packs)
    })
}

pub fn verify_game_files_sync(
    sink: EventSink,
    game_id: String,
    repair: bool,
    voice_packs: Option<Vec<String>>,
) -> Result<GameUpdaterJobState, String> {
    match provider_for(&game_id) {
        Some(Provider::Sophon) | Some(Provider::Kuro) => {}
        Some(Provider::Gryphline) => {
            return Err(
                "Arknights: Endfield file verification is not available natively yet: the GRYPHLINK file manifest is encrypted. Use the GRYPHLINK launcher's repair."
                    .to_string(),
            );
        }
        Some(_) => {
            return Err(format!(
                "{} is verified through its official platform — use open_game_platform_updater",
                game_display_name(&game_id)
            ));
        }
        None => return Err(format!("Unsupported game: {game_id}")),
    }
    let action = if repair { "repair" } else { "verify" };
    let gid = game_id.clone();
    let sink_done = sink.clone();
    spawn_job(&game_id, action, sink, move |ctl| {
        let started = Instant::now();
        let outcome = verifier::run_verify(ctl, &gid, repair, voice_packs);
        let mut report = match outcome {
            Ok(r) => r,
            Err(e) if e == CANCELLED => VerifyReport {
                game_id: gid.clone(),
                cancelled: true,
                ..Default::default()
            },
            Err(e) => return Err(e),
        };
        report.duration_ms = started.elapsed().as_millis() as u64;
        if let Ok(mut map) = verify_reports().lock() {
            map.insert(gid.clone(), report.clone());
        }
        sink_done.emit(CoreEvent::GameVerifyDone(report.clone()));
        if report.cancelled {
            return Err(CANCELLED.to_string());
        }
        Ok(verifier::summarize(&report, repair))
    })
}

pub fn get_game_verify_report_sync(game_id: &str) -> Option<VerifyReport> {
    verify_reports().lock().ok().and_then(|m| m.get(game_id).cloned())
}

pub fn pause_game_update_sync(game_id: &str) -> Result<GameUpdaterJobState, String> {
    let ctl = find_job(game_id).ok_or_else(|| format!("No updater job for {game_id}"))?;
    if ctl.is_running() {
        ctl.set_paused(true);
    }
    Ok(ctl.snapshot())
}

pub fn resume_game_update_sync(game_id: &str) -> Result<GameUpdaterJobState, String> {
    let ctl = find_job(game_id).ok_or_else(|| format!("No updater job for {game_id}"))?;
    ctl.set_paused(false);
    Ok(ctl.snapshot())
}

pub fn cancel_game_update_sync(game_id: &str) -> Result<GameUpdaterJobState, String> {
    let ctl = find_job(game_id).ok_or_else(|| format!("No updater job for {game_id}"))?;
    if ctl.is_running() {
        ctl.cancel();
    }
    Ok(ctl.snapshot())
}

pub fn get_game_updater_jobs_sync() -> Vec<GameUpdaterJobState> {
    let mut out: Vec<GameUpdaterJobState> = jobs()
        .lock()
        .map(|m| m.values().map(|c| c.snapshot()).collect())
        .unwrap_or_default();
    out.sort_by(|a, b| a.game_id.cmp(&b.game_id));
    out
}

pub fn open_game_platform_updater_sync(game_id: &str, action: &str) -> Result<String, String> {
    platform::open_platform_updater(game_id, action, configured_game_exe(game_id).as_deref())
}

/* ===========================
   PRE-DAILY AUTO-UPDATE
=========================== */

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PreDailyOutcome {
    UpToDate(String),
    Updated(String),
    Skipped(String),
}

impl PreDailyOutcome {
    pub fn message(&self) -> &str {
        match self {
            PreDailyOutcome::UpToDate(m)
            | PreDailyOutcome::Updated(m)
            | PreDailyOutcome::Skipped(m) => m,
        }
    }
}

/// Resolve the effective pre-daily auto-update flag from a routine node override
/// (`"always" | "never" | "inherit"` or boolean) and the global preference.
pub fn resolve_auto_update_flag(node_override: Option<&serde_json::Value>, global: bool) -> bool {
    match node_override {
        Some(serde_json::Value::Bool(b)) => *b,
        Some(serde_json::Value::String(s)) => match s.trim().to_ascii_lowercase().as_str() {
            "always" | "on" | "true" | "yes" => true,
            "never" | "off" | "false" | "no" => false,
            _ => global,
        },
        _ => global,
    }
}

fn log_line(sink: &EventSink, game_id: &str, line: impl Into<String>, stream: &str) {
    sink.emit_runner_log(RunnerLogEvent {
        line: line.into(),
        stream: stream.to_string(),
        game: game_id.to_string(),
    });
}

/// Check the live version of `game_id` and, when an update is available and the game supports
/// native updates, download & apply it before a daily bot run.
///
/// Returns `Ok(Skipped)` for anything non-fatal (no network, unknown install version, platform
/// titles). Returns `Err` only when an update actually started and then failed or was cancelled,
/// so callers do not launch a bot against a half-patched install.
pub fn auto_update_before_daily_sync(
    game_id: &str,
    cancel_flag: &Arc<AtomicBool>,
    sink: &EventSink,
) -> Result<PreDailyOutcome, String> {
    let name = game_display_name(game_id);
    if !matches!(provider_for(game_id), Some(Provider::Sophon) | Some(Provider::Kuro)) {
        return Ok(PreDailyOutcome::Skipped(format!(
            "{name}: native pre-daily update not supported (platform-managed)"
        )));
    }
    log_line(sink, game_id, format!("[Updater] Checking {name} for game updates…"), "stdout");
    let info = match check_game_update_sync(game_id) {
        Ok(i) => i,
        Err(e) => {
            let msg = format!("[Updater] {name} update check failed ({e}); continuing with dailies");
            log_line(sink, game_id, &msg, "stderr");
            return Ok(PreDailyOutcome::Skipped(msg));
        }
    };
    if info.installed_version.is_none() {
        let msg = format!(
            "[Updater] {name}: installed version unknown — skipping auto-update{}",
            info.status_note
                .as_deref()
                .map(|n| format!(" ({n})"))
                .unwrap_or_default()
        );
        log_line(sink, game_id, &msg, "stdout");
        return Ok(PreDailyOutcome::Skipped(msg));
    }
    if !info.update_available {
        let msg = format!(
            "[Updater] {name} is up to date ({})",
            info.installed_version.clone().unwrap_or_default()
        );
        log_line(sink, game_id, &msg, "stdout");
        return Ok(PreDailyOutcome::UpToDate(msg));
    }
    if !info.supports_native_update {
        let msg = format!("[Updater] {name} has an update but native updates are unavailable; continuing");
        log_line(sink, game_id, &msg, "stderr");
        return Ok(PreDailyOutcome::Skipped(msg));
    }
    // Never patch an install the game has open; nothing has been touched yet, so this is a skip.
    if let Err(reason) = ensure_game_not_running(game_id, "update") {
        let msg = format!("[Updater] {name} has an update but is running — {reason}; continuing without updating");
        log_line(sink, game_id, &msg, "stderr");
        return Ok(PreDailyOutcome::Skipped(msg));
    }
    if cancel_flag.load(Ordering::SeqCst) {
        return Err(CANCELLED.to_string());
    }

    log_line(
        sink,
        game_id,
        format!(
            "[Updater] Updating {name} {} → {}",
            info.installed_version.clone().unwrap_or_default(),
            info.latest_version.clone().unwrap_or_default()
        ),
        "stdout",
    );
    let slot = reserve_job_slot(game_id, "update", Some(sink.clone()))?;
    slot.ctl().link_external_cancel(Arc::clone(cancel_flag));
    let result = run_job_inline(slot, |ctl| run_update_body(ctl, game_id, "update", None));
    match result {
        Ok(msg) => {
            let line = format!("[Updater] {name}: {msg}");
            log_line(sink, game_id, &line, "stdout");
            Ok(PreDailyOutcome::Updated(line))
        }
        Err(e) => {
            log_line(sink, game_id, format!("[Updater] {name} update failed: {e}"), "stderr");
            Err(e)
        }
    }
}

/// Games to update natively before a daily run of `game` (`"All"` → enabled Sophon titles).
/// Wuthering Waves is never part of automated dailies, so only Sophon games qualify for `All`.
pub fn pre_daily_targets(game: &str) -> Vec<String> {
    let natively = |g: &str| matches!(provider_for(g), Some(Provider::Sophon) | Some(Provider::Kuro));
    if game.eq_ignore_ascii_case("all") {
        let enabled: Option<Vec<String>> = UI_STATE.get().map(|s| s.get().enabled_games);
        ["GenshinImpact", "StarRail", "ZenlessZoneZero"]
            .iter()
            .filter(|g| enabled.as_ref().map(|e| e.iter().any(|x| x == *g)).unwrap_or(true))
            .map(|g| g.to_string())
            .collect()
    } else if natively(game) {
        vec![game.to_string()]
    } else {
        Vec::new()
    }
}

/// Headless CLI entry (`--update-game <GameId|All>`): updates synchronously, printing progress.
pub fn run_cli_update(target: &str) -> i32 {
    let sink = EventSink::new();
    let rx = sink.subscribe();
    let done = Arc::new(AtomicBool::new(false));
    let done_printer = Arc::clone(&done);
    let printer = std::thread::spawn(move || {
        let mut last = Instant::now() - Duration::from_secs(5);
        loop {
            let ev = match rx.recv_timeout(Duration::from_millis(200)) {
                Ok(ev) => ev,
                Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                    if done_printer.load(Ordering::Acquire) {
                        break;
                    }
                    continue;
                }
                Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
            };
            match ev {
                CoreEvent::RunnerLog(log) => println!("{}", log.line),
                CoreEvent::GameUpdaterProgress(st) => {
                    if last.elapsed() >= Duration::from_secs(2) || !st.running {
                        last = Instant::now();
                        println!(
                            "[{}] {} {:.1}% — {} ({} / {} bytes)",
                            st.game_id, st.stage, st.percent, st.message, st.downloaded_bytes, st.total_bytes
                        );
                    }
                }
                _ => {}
            }
        }
    });
    let targets: Vec<String> = if target.eq_ignore_ascii_case("all") {
        ALL_GAMES
            .iter()
            .filter(|g| matches!(provider_for(g), Some(Provider::Sophon) | Some(Provider::Kuro)))
            .map(|g| g.to_string())
            .collect()
    } else {
        vec![target.to_string()]
    };
    let cancel = Arc::new(AtomicBool::new(false));
    let mut code = 0;
    for game in targets {
        if provider_for(&game).is_none() {
            eprintln!("Unsupported game: {game}");
            code = 2;
            continue;
        }
        match auto_update_before_daily_sync(&game, &cancel, &sink) {
            Ok(outcome) => println!("{}", outcome.message()),
            Err(e) => {
                eprintln!("[{game}] update failed: {e}");
                code = 1;
            }
        }
    }
    done.store(true, Ordering::Release);
    drop(sink);
    let _ = printer.join();
    code
}

/* ===========================
   SHARED HTTP (HTTP/2 pooled reqwest + rustls/ring)
=========================== */

/// Number of independent HTTP/2 client pools rotated across worker requests so high-bandwidth
/// links open multiple concurrent TLS 1.3 + H2 TCP connections to the same CDN host (mirroring
/// Collapse Launcher's `EnableMultipleHttp2Connections`).
const HTTP_CLIENT_POOL_SIZE: usize = 4;

struct UpdaterHttpPool {
    runtime: tokio::runtime::Runtime,
    clients: Vec<reqwest::Client>,
    next: AtomicUsize,
}

impl UpdaterHttpPool {
    fn get() -> &'static Self {
        static POOL: OnceLock<UpdaterHttpPool> = OnceLock::new();
        POOL.get_or_init(|| {
            // Ensure rustls has ring installed as its crypto provider (idempotent).
            let _ = rustls::crypto::ring::default_provider().install_default();
            let runtime = tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .thread_name("halcyon-updater-net")
                .enable_all()
                .build()
                .expect("failed to initialize game updater HTTP runtime");
            let clients = (0..HTTP_CLIENT_POOL_SIZE)
                .map(|_| build_http_client())
                .collect();
            Self {
                runtime,
                clients,
                next: AtomicUsize::new(0),
            }
        })
    }

    fn next_client(&self) -> &'static reqwest::Client {
        // SAFETY-free: `&self` has `'static` lifetime via `Self::get()`.
        let pool = Self::get();
        let idx = pool.next.fetch_add(1, Ordering::Relaxed) % pool.clients.len();
        &pool.clients[idx]
    }
}

fn build_http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent("Halcyon-GameUpdater/1.0")
        .connect_timeout(Duration::from_secs(15))
        // Per-read stall timeout (never a global deadline that kills multi-GB downloads).
        .read_timeout(Duration::from_secs(45))
        .pool_idle_timeout(Duration::from_secs(60))
        .pool_max_idle_per_host(32)
        .tcp_nodelay(true)
        .http2_initial_stream_window_size(4 * 1024 * 1024)
        .http2_initial_connection_window_size(16 * 1024 * 1024)
        .http2_max_frame_size(256 * 1024)
        .http2_keep_alive_interval(Some(Duration::from_secs(20)))
        .http2_keep_alive_timeout(Duration::from_secs(15))
        .build()
        .expect("failed to build reqwest HTTP/2 client")
}

/// Return a pooled HTTP/2-capable client for updater requests.
pub fn http_client() -> &'static reqwest::Client {
    UpdaterHttpPool::get().next_client()
}

/// Execute an async HTTP future on the updater's dedicated runtime, safely avoiding nested
/// `block_on` panics if ever invoked from inside another Tokio worker thread.
fn run_http<F, T>(fut: F) -> T
where
    F: std::future::Future<Output = T> + Send,
    T: Send,
{
    let pool = UpdaterHttpPool::get();
    if tokio::runtime::Handle::try_current().is_ok() {
        std::thread::scope(|s| {
            s.spawn(|| pool.runtime.block_on(fut))
                .join()
                .expect("updater HTTP task panicked")
        })
    } else {
        pool.runtime.block_on(fut)
    }
}

async fn checkpoint_async(ctl: &JobCtl) -> Result<(), String> {
    loop {
        if ctl.is_cancelled() {
            return Err(CANCELLED.to_string());
        }
        if !ctl.is_paused() {
            return Ok(());
        }
        tokio::time::sleep(Duration::from_millis(150)).await;
    }
}

async fn throttle_async(ctl: &JobCtl, n: u64) -> Result<(), String> {
    let mut wait = ctl.limiter.debit(n);
    while !wait.is_zero() {
        checkpoint_async(ctl).await?;
        if ctl.limiter.limit_bytes_per_sec() == 0 {
            break;
        }
        let slice = wait.min(Duration::from_millis(100));
        tokio::time::sleep(slice).await;
        wait = wait.saturating_sub(slice);
    }
    Ok(())
}

/// Race an async HTTP future against `ctl.is_cancelled()` (checking every 200 ms) so
/// cancelling a job interrupts stalled sockets immediately instead of waiting for `read_timeout`.
async fn await_cancellable<F, T>(ctl: &JobCtl, fut: F) -> Result<T, (bool, String)>
where
    F: std::future::Future<Output = T>,
{
    let mut fut = std::pin::pin!(fut);
    loop {
        if ctl.is_cancelled() {
            return Err((false, CANCELLED.to_string()));
        }
        match tokio::time::timeout(Duration::from_millis(200), fut.as_mut()).await {
            Ok(val) => return Ok(val),
            Err(_) => continue,
        }
    }
}

/// Validate an HTTP `206 Partial Content` `Content-Range` header against the requested start
/// offset and optional total length (`bytes <start>-<end>/<total|*>`) so a misbehaving proxy or
/// CDN cannot silently write a mismatched slice into the wrong file offset.
fn validate_content_range(
    headers: &reqwest::header::HeaderMap,
    expected_start: u64,
    expected_total: Option<u64>,
) -> Result<(), String> {
    let raw = headers
        .get(reqwest::header::CONTENT_RANGE)
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .ok_or_else(|| "HTTP 206 missing Content-Range header".to_string())?;
    let rest = raw
        .get(..6)
        .filter(|u| u.eq_ignore_ascii_case("bytes "))
        .and_then(|_| raw.get(6..))
        .ok_or_else(|| format!("invalid Content-Range header: {raw:?}"))?;
    let (range_part, total_part) = rest
        .split_once('/')
        .ok_or_else(|| format!("invalid Content-Range header: {raw:?}"))?;
    let (start_str, end_str) = range_part
        .split_once('-')
        .ok_or_else(|| format!("invalid Content-Range header: {raw:?}"))?;
    let got_start: u64 = start_str
        .trim()
        .parse()
        .map_err(|_| format!("invalid Content-Range start: {raw:?}"))?;
    let got_end: u64 = end_str
        .trim()
        .parse()
        .map_err(|_| format!("invalid Content-Range end: {raw:?}"))?;
    if got_start != expected_start || got_end < got_start {
        return Err(format!(
            "Content-Range {raw:?} does not match expected start bytes {expected_start}-"
        ));
    }
    let total_trimmed = total_part.trim();
    if total_trimmed != "*" {
        let got_total: u64 = total_trimmed
            .parse()
            .map_err(|_| format!("invalid Content-Range total: {raw:?}"))?;
        if got_end >= got_total {
            return Err(format!("invalid Content-Range bounds: {raw:?}"));
        }
        if let Some(exp) = expected_total {
            if got_total != exp {
                return Err(format!(
                    "Content-Range total {got_total} != expected {exp} ({raw:?})"
                ));
            }
        }
    }
    Ok(())
}

/// Small API GET returning the body (no throttling / progress).
pub fn api_get_text(url: &str) -> Result<String, String> {
    let url_owned = url.to_string();
    run_http(async move {
        let resp = tokio::time::timeout(
            Duration::from_secs(25),
            http_client()
                .get(&url_owned)
                .header("Accept", "application/json")
                .send(),
        )
        .await
        .map_err(|_| format!("Request timed out for {}", redact_url(&url_owned)))?
        .map_err(|e| format!("Request failed for {}: {e}", redact_url(&url_owned)))?;
        let status = resp.status().as_u16();
        if !(200..300).contains(&status) {
            return Err(format!("HTTP {status} from {}", redact_url(&url_owned)));
        }
        let bytes = tokio::time::timeout(Duration::from_secs(30), resp.bytes())
            .await
            .map_err(|_| format!("Response read timed out for {}", redact_url(&url_owned)))?
            .map_err(|e| format!("Read failed for {}: {e}", redact_url(&url_owned)))?;
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    })
}

/// Small API POST (empty body) returning the response body (used by HoYoPlay `getPatchBuild`).
pub fn api_post_text(url: &str) -> Result<String, String> {
    let url_owned = url.to_string();
    run_http(async move {
        let resp = tokio::time::timeout(
            Duration::from_secs(25),
            http_client()
                .post(&url_owned)
                .header("Accept", "application/json")
                .header("Content-Length", "0")
                .send(),
        )
        .await
        .map_err(|_| format!("Request timed out for {}", redact_url(&url_owned)))?
        .map_err(|e| format!("Request failed for {}: {e}", redact_url(&url_owned)))?;
        let status = resp.status().as_u16();
        if !(200..300).contains(&status) {
            return Err(format!("HTTP {status} from {}", redact_url(&url_owned)));
        }
        let bytes = tokio::time::timeout(Duration::from_secs(30), resp.bytes())
            .await
            .map_err(|_| format!("Response read timed out for {}", redact_url(&url_owned)))?
            .map_err(|e| format!("Read failed for {}: {e}", redact_url(&url_owned)))?;
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    })
}

fn redact_url(url: &str) -> String {
    url.split('?').next().unwrap_or(url).to_string()
}

/// Download `url` (optionally a byte range, inclusive) into a reusable `out` buffer,
/// with HTTP/2 multiplexing, throttling, progress accounting and up to 4 retries.
pub fn fetch_bytes_into(
    ctl: &JobCtl,
    url: &str,
    range: Option<(u64, u64)>,
    expected_len: Option<u64>,
    _read_buf: &mut [u8],
    out: &mut Vec<u8>,
) -> Result<(), String> {
    let mut attempt = 0u32;
    loop {
        attempt += 1;
        ctl.checkpoint()?;
        let mut counted = 0u64;
        out.clear();
        let res: Result<(), (bool, String)> = run_http(async {
            let mut req = http_client()
                .get(url)
                .header("Accept-Encoding", "identity");
            if let Some((a, b)) = range {
                req = req.header("Range", format!("bytes={a}-{b}"));
            }
            let mut resp = await_cancellable(ctl, req.send())
                .await?
                .map_err(|e| (true, format!("request failed: {e}")))?;
            let status = resp.status().as_u16();
            if let Some((a, _)) = range {
                if status == 206 {
                    if let Err(e) = validate_content_range(resp.headers(), a, None) {
                        return Err((false, format!("{RANGE_IGNORED} ({e})")));
                    }
                } else if status == 200 {
                    return Err((false, RANGE_IGNORED.to_string()));
                } else {
                    return Err((
                        status == 408 || status == 429 || status >= 500,
                        format!("HTTP {status}"),
                    ));
                }
            } else if status != 200 {
                return Err((
                    status == 408 || status == 429 || status >= 500,
                    format!("HTTP {status}"),
                ));
            }
            let target_cap = expected_len
                .or_else(|| resp.content_length())
                .unwrap_or(1024 * 1024)
                .min(256 * 1024 * 1024) as usize;
            if out.capacity() < target_cap {
                out.reserve(target_cap - out.len());
            }
            while let Some(chunk) = await_cancellable(ctl, resp.chunk())
                .await?
                .map_err(|e| (true, format!("read error: {e}")))?
            {
                if ctl.is_cancelled() {
                    return Err((false, CANCELLED.to_string()));
                }
                if chunk.is_empty() {
                    continue;
                }
                let n = chunk.len() as u64;
                out.extend_from_slice(&chunk);
                counted += n;
                ctl.add_downloaded(n);
                throttle_async(ctl, n).await.map_err(|e| (false, e))?;
                if let Some(limit) = expected_len {
                    if out.len() as u64 > limit {
                        return Err((true, "response larger than expected".to_string()));
                    }
                }
            }
            if let Some(limit) = expected_len {
                if out.len() as u64 != limit {
                    return Err((true, format!("truncated response ({} / {limit} bytes)", out.len())));
                }
            }
            Ok(())
        });
        match res {
            Ok(()) => return Ok(()),
            Err((retryable, msg)) => {
                ctl.sub_downloaded(counted);
                if msg == CANCELLED || ctl.is_cancelled() {
                    return Err(CANCELLED.to_string());
                }
                if retryable && attempt < 5 {
                    std::thread::sleep(Duration::from_millis(400 * u64::from(attempt)));
                    continue;
                }
                return Err(format!("{} ({msg})", redact_url(url)));
            }
        }
    }
}

/// Download `url` (optionally a byte range, inclusive) into memory with throttling, progress
/// accounting and up to 4 retries. `expected_len` bounds the read.
pub fn fetch_bytes(
    ctl: &JobCtl,
    url: &str,
    range: Option<(u64, u64)>,
    expected_len: Option<u64>,
) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    fetch_bytes_into(ctl, url, range, expected_len, &mut [], &mut out)?;
    Ok(out)
}

/// Stream bytes `[start, end]` (inclusive) of `url` straight into `file` at the same offsets,
/// coalescing HTTP/2 frames into caller-owned `buf` (typically 256–512 KiB) to minimize disk
/// write syscalls while resuming cleanly from the last flushed offset on transient drops.
pub fn stream_range_to_file_with_buf(
    ctl: &JobCtl,
    url: &str,
    file: &File,
    start: u64,
    end: u64,
    buf: &mut [u8],
) -> Result<(), String> {
    // Validate before any request: `end` is inclusive, so `end + 1` must be representable for
    // every offset/length computation below to stay in range.
    if start > end || end == u64::MAX {
        return Err(format!("Invalid byte range {start}-{end} for {}", redact_url(url)));
    }
    if buf.is_empty() {
        return Err("Internal error: empty transfer buffer".to_string());
    }
    let mut offset = start;
    let mut attempt = 0u32;
    let mut total_retries = 0u32;
    while offset <= end {
        attempt += 1;
        ctl.checkpoint()?;
        let before_offset = offset;
        let res: Result<(), (bool, String)> = run_http(async {
            let req = http_client()
                .get(url)
                .header("Accept-Encoding", "identity")
                .header("Range", format!("bytes={offset}-{end}"));
            let mut resp = await_cancellable(ctl, req.send())
                .await?
                .map_err(|e| (true, format!("request failed: {e}")))?;
            let status = resp.status().as_u16();
            if status == 206 {
                if let Err(e) = validate_content_range(resp.headers(), offset, None) {
                    return Err((false, format!("{RANGE_IGNORED} ({e})")));
                }
            } else if status == 200 {
                if offset != 0 {
                    return Err((false, RANGE_IGNORED.to_string()));
                }
            } else {
                return Err((
                    status == 408 || status == 429 || status >= 500,
                    format!("HTTP {status}"),
                ));
            }
            let mut filled = 0usize;
            let flush_buf = |buf: &[u8], filled: &mut usize, offset: &mut u64| -> Result<(), (bool, String)> {
                if *filled > 0 {
                    write_all_at(file, &buf[..*filled], *offset)
                        .map_err(|e| (false, format!("disk write: {e}")))?;
                    *offset += *filled as u64;
                    *filled = 0;
                }
                Ok(())
            };
            while offset + (filled as u64) <= end {
                if ctl.is_cancelled() {
                    return Err((false, CANCELLED.to_string()));
                }
                if ctl.is_paused() {
                    flush_buf(buf, &mut filled, &mut offset)?;
                    checkpoint_async(ctl).await.map_err(|e| (false, e))?;
                }
                let next_chunk = match await_cancellable(ctl, resp.chunk()).await {
                    Ok(Ok(Some(c))) => c,
                    Ok(Ok(None)) => {
                        flush_buf(buf, &mut filled, &mut offset)?;
                        if offset <= end {
                            return Err((true, "connection closed early".to_string()));
                        }
                        break;
                    }
                    Ok(Err(e)) => {
                        flush_buf(buf, &mut filled, &mut offset)?;
                        return Err((true, format!("read error: {e}")));
                    }
                    Err(cancel_err) => {
                        let _ = flush_buf(buf, &mut filled, &mut offset);
                        return Err(cancel_err);
                    }
                };
                if next_chunk.is_empty() {
                    continue;
                }
                // `offset + filled <= end < u64::MAX`, so `remaining` cannot overflow.
                let remaining = end - (offset + filled as u64) + 1;
                let take_total = usize::try_from(remaining).unwrap_or(usize::MAX).min(next_chunk.len());
                let mut slice = &next_chunk[..take_total];
                while !slice.is_empty() {
                    let space = buf.len() - filled;
                    let n = slice.len().min(space);
                    buf[filled..filled + n].copy_from_slice(&slice[..n]);
                    filled += n;
                    slice = &slice[n..];
                    if filled == buf.len() {
                        flush_buf(buf, &mut filled, &mut offset)?;
                    }
                }
                let credited = take_total as u64;
                ctl.add_downloaded(credited);
                ctl.add_work(credited);
                throttle_async(ctl, credited).await.map_err(|e| (false, e))?;
            }
            flush_buf(buf, &mut filled, &mut offset)?;
            Ok(())
        });
        match res {
            Ok(()) => return Ok(()),
            Err((retryable, msg)) => {
                if msg == CANCELLED || ctl.is_cancelled() {
                    return Err(CANCELLED.to_string());
                }
                if offset > before_offset {
                    attempt = 0;
                }
                total_retries += 1;
                if retryable && attempt < 6 && total_retries < 16 {
                    std::thread::sleep(Duration::from_millis(500 * u64::from(attempt.max(1))));
                    continue;
                }
                return Err(format!("{} ({msg})", redact_url(url)));
            }
        }
    }
    Ok(())
}

/// Stream bytes `[start, end]` (inclusive) of `url` straight into `file` at the same offsets,
/// resuming from the last written byte on transient errors. Counts downloaded bytes and work.
pub fn stream_range_to_file(
    ctl: &JobCtl,
    url: &str,
    file: &File,
    start: u64,
    end: u64,
) -> Result<(), String> {
    let mut buf = vec![0u8; 512 * 1024];
    stream_range_to_file_with_buf(ctl, url, file, start, end, &mut buf)
}

/// Transfer outcome from [`stream_url_to_file`], including exact credited byte counts
/// and an inline MD5 digest whenever the entire file was streamed from byte 0 in this call.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StreamFileResult {
    pub total_bytes: u64,
    pub downloaded_bytes: u64,
    pub resumed_bytes: u64,
    pub md5_hex: Option<String>,
}

/// Stream a large sequential file (such as a HoYoPlay `ldiff` patch pack) straight to `path`,
/// resuming via HTTP `Range` if a partial file already exists on disk.
///
/// Coalesces network frames into `buf` (recommended 256–512 KiB) so disk I/O stays sequential,
/// never buffers the whole file in memory, honors `JobCtl` cancel/pause + throttling, computes
/// MD5 inline when streaming from byte 0 (avoiding a second disk read), and gracefully restarts
/// from byte 0 if the server ignores `Range` or returns a mismatched slice.
pub fn stream_url_to_file(
    ctl: &JobCtl,
    url: &str,
    path: &Path,
    expected_size: Option<u64>,
    buf: &mut [u8],
) -> Result<StreamFileResult, String> {
    if buf.is_empty() {
        return Err("Internal error: empty transfer buffer".to_string());
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
    }
    let file = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(path)
        .map_err(|e| format!("open {}: {e}", path.display()))?;

    let mut offset = file.metadata().map(|m| m.len()).unwrap_or(0);
    if let Some(exp) = expected_size {
        if offset > exp {
            file.set_len(0)
                .map_err(|e| format!("truncate {}: {e}", path.display()))?;
            offset = 0;
        } else if offset == exp {
            if exp > 0 {
                ctl.add_processed_bytes(exp);
            }
            return Ok(StreamFileResult {
                total_bytes: exp,
                downloaded_bytes: 0,
                resumed_bytes: exp,
                md5_hex: (exp == 0).then(|| md5_hex(&[])),
            });
        }
    }
    let mut resumed_credit = if offset > 0 {
        ctl.add_processed_bytes(offset);
        offset
    } else {
        0
    };
    let mut downloaded_this_file = 0u64;
    let mut md5_ctx: Option<md5::Context> = (offset == 0).then(md5::Context::new);
    let mut attempt = 0u32;
    let mut total_retries = 0u32;

    loop {
        if let Some(exp) = expected_size {
            if offset >= exp {
                return Ok(StreamFileResult {
                    total_bytes: offset,
                    downloaded_bytes: downloaded_this_file,
                    resumed_bytes: resumed_credit,
                    md5_hex: md5_ctx.map(|c| format!("{:x}", c.compute())),
                });
            }
        }
        attempt += 1;
        ctl.checkpoint()?;
        let before_offset = offset;
        let res: Result<bool, (bool, String)> = run_http(async {
            let mut req = http_client()
                .get(url)
                .header("Accept-Encoding", "identity");
            let sent_range = offset > 0;
            if sent_range {
                let hdr = match expected_size {
                    Some(exp) if exp > 0 => format!("bytes={offset}-{}", exp - 1),
                    _ => format!("bytes={offset}-"),
                };
                req = req.header("Range", hdr);
            }
            let mut resp = await_cancellable(ctl, req.send())
                .await?
                .map_err(|e| (true, format!("request failed: {e}")))?;
            let status = resp.status().as_u16();
            if sent_range && status == 416 {
                // Stale partial file larger than remote: reset to 0 and retry cleanly.
                file.set_len(0)
                    .map_err(|e| (false, format!("truncate {}: {e}", path.display())))?;
                ctl.sub_processed_bytes(resumed_credit);
                ctl.sub_downloaded(downloaded_this_file);
                ctl.sub_work(downloaded_this_file);
                resumed_credit = 0;
                downloaded_this_file = 0;
                offset = 0;
                md5_ctx = Some(md5::Context::new());
                return Err((true, "HTTP 416 range reset".to_string()));
            }
            if sent_range && status == 206 {
                if let Err(e) = validate_content_range(resp.headers(), offset, expected_size) {
                    file.set_len(0)
                        .map_err(|fe| (false, format!("truncate {}: {fe}", path.display())))?;
                    ctl.sub_processed_bytes(resumed_credit);
                    ctl.sub_downloaded(downloaded_this_file);
                    ctl.sub_work(downloaded_this_file);
                    resumed_credit = 0;
                    downloaded_this_file = 0;
                    offset = 0;
                    md5_ctx = Some(md5::Context::new());
                    return Err((true, format!("{RANGE_IGNORED} ({e})")));
                }
            } else if status == 200 {
                if sent_range {
                    // Server ignored Range and returned the full file: restart from 0 on this stream.
                    file.set_len(0)
                        .map_err(|e| (false, format!("truncate {}: {e}", path.display())))?;
                    ctl.sub_processed_bytes(resumed_credit);
                    ctl.sub_downloaded(downloaded_this_file);
                    ctl.sub_work(downloaded_this_file);
                    resumed_credit = 0;
                    downloaded_this_file = 0;
                    offset = 0;
                    md5_ctx = Some(md5::Context::new());
                }
            } else {
                return Err((
                    status == 408 || status == 429 || status >= 500,
                    format!("HTTP {status}"),
                ));
            }
            if let (Some(exp), Some(clen)) = (expected_size, resp.content_length()) {
                let want = exp.saturating_sub(offset);
                if clen != want {
                    return Err((
                        true,
                        format!("unexpected Content-Length {clen} (expected {want})"),
                    ));
                }
            }
            let mut filled = 0usize;
            let flush_buf = |buf: &[u8],
                             filled: &mut usize,
                             offset: &mut u64,
                             md5_ctx: &mut Option<md5::Context>|
             -> Result<(), (bool, String)> {
                if *filled > 0 {
                    write_all_at(&file, &buf[..*filled], *offset)
                        .map_err(|e| (false, format!("disk write: {e}")))?;
                    if let Some(ctx) = md5_ctx.as_mut() {
                        ctx.consume(&buf[..*filled]);
                    }
                    *offset += *filled as u64;
                    *filled = 0;
                }
                Ok(())
            };
            loop {
                if ctl.is_cancelled() {
                    let _ = flush_buf(buf, &mut filled, &mut offset, &mut md5_ctx);
                    return Err((false, CANCELLED.to_string()));
                }
                if ctl.is_paused() {
                    flush_buf(buf, &mut filled, &mut offset, &mut md5_ctx)?;
                    checkpoint_async(ctl).await.map_err(|e| (false, e))?;
                }
                let next_chunk = match await_cancellable(ctl, resp.chunk()).await {
                    Ok(Ok(Some(c))) => c,
                    Ok(Ok(None)) => {
                        flush_buf(buf, &mut filled, &mut offset, &mut md5_ctx)?;
                        break;
                    }
                    Ok(Err(e)) => {
                        flush_buf(buf, &mut filled, &mut offset, &mut md5_ctx)?;
                        return Err((true, format!("read error: {e}")));
                    }
                    Err(cancel_err) => {
                        let _ = flush_buf(buf, &mut filled, &mut offset, &mut md5_ctx);
                        return Err(cancel_err);
                    }
                };
                if next_chunk.is_empty() {
                    continue;
                }
                let mut slice = &next_chunk[..];
                if let Some(exp) = expected_size {
                    let pending = offset + (filled as u64);
                    if pending.saturating_add(slice.len() as u64) > exp {
                        file.set_len(0)
                            .map_err(|e| (false, format!("truncate {}: {e}", path.display())))?;
                        ctl.sub_processed_bytes(resumed_credit);
                        ctl.sub_downloaded(downloaded_this_file);
                        ctl.sub_work(downloaded_this_file);
                        resumed_credit = 0;
                        downloaded_this_file = 0;
                        offset = 0;
                        md5_ctx = Some(md5::Context::new());
                        return Err((true, "response larger than expected".to_string()));
                    }
                }
                let n_bytes = slice.len() as u64;
                while !slice.is_empty() {
                    let space = buf.len() - filled;
                    let n = slice.len().min(space);
                    buf[filled..filled + n].copy_from_slice(&slice[..n]);
                    filled += n;
                    slice = &slice[n..];
                    if filled == buf.len() {
                        flush_buf(buf, &mut filled, &mut offset, &mut md5_ctx)?;
                    }
                }
                downloaded_this_file += n_bytes;
                ctl.add_downloaded(n_bytes);
                ctl.add_work(n_bytes);
                throttle_async(ctl, n_bytes).await.map_err(|e| (false, e))?;
            }
            if let Some(exp) = expected_size {
                if offset < exp {
                    return Err((true, format!("truncated response ({offset} / {exp} bytes)")));
                }
            }
            Ok(true)
        });
        match res {
            Ok(true) => {
                return Ok(StreamFileResult {
                    total_bytes: offset,
                    downloaded_bytes: downloaded_this_file,
                    resumed_bytes: resumed_credit,
                    md5_hex: md5_ctx.map(|c| format!("{:x}", c.compute())),
                });
            }
            Ok(false) => continue,
            Err((retryable, msg)) => {
                if msg == CANCELLED || ctl.is_cancelled() {
                    return Err(CANCELLED.to_string());
                }
                if offset > before_offset {
                    attempt = 0;
                }
                total_retries += 1;
                if retryable && attempt < 6 && total_retries < 16 {
                    std::thread::sleep(Duration::from_millis(500 * u64::from(attempt.max(1))));
                    continue;
                }
                return Err(format!("{} ({msg})", redact_url(url)));
            }
        }
    }
}

/// Percent-encode each path segment of a CDN-relative path (spaces → `%20`, `/` kept).
pub fn encode_path(rel: &str) -> String {
    let mut out = String::with_capacity(rel.len() + 8);
    for b in rel.replace('\\', "/").bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' | b'/' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/* ===========================
   PARALLEL WORK POOL
=========================== */

/// Raises the pool's abort flag if the owning worker unwinds from a panic.
struct AbortOnPanic<'a>(&'a AtomicBool);

impl Drop for AbortOnPanic<'_> {
    fn drop(&mut self) {
        if std::thread::panicking() {
            self.0.store(true, Ordering::Relaxed);
        }
    }
}

/// Run `f` over `items` on up to `threads` workers, giving each worker thread its own
/// reusable scratch state constructed once by `init` and automatically dropped when the
/// pool finishes. Stops early on the first error (returned) or on cancellation.
pub fn parallel_for_with_state<T: Sync, S>(
    items: &[T],
    threads: usize,
    ctl: &JobCtl,
    init: impl Fn() -> S + Sync,
    f: impl Fn(&mut S, &T) -> Result<(), String> + Sync,
) -> Result<(), String> {
    if items.is_empty() {
        return Ok(());
    }
    let next = AtomicUsize::new(0);
    let abort = AtomicBool::new(false);
    let first_err: Mutex<Option<String>> = Mutex::new(None);
    let workers = threads.clamp(1, 64).min(items.len());
    std::thread::scope(|scope| {
        for _ in 0..workers {
            scope.spawn(|| {
                // A panicking worker stops its siblings instead of letting them drain the queue.
                let _abort_on_panic = AbortOnPanic(&abort);
                let mut state = init();
                loop {
                    if abort.load(Ordering::Relaxed) {
                        return;
                    }
                    if let Err(e) = ctl.checkpoint() {
                        abort.store(true, Ordering::Relaxed);
                        let mut slot = first_err.lock().unwrap_or_else(|p| p.into_inner());
                        if slot.is_none() {
                            *slot = Some(e);
                        }
                        return;
                    }
                    let idx = next.fetch_add(1, Ordering::Relaxed);
                    if idx >= items.len() {
                        return;
                    }
                    if let Err(e) = f(&mut state, &items[idx]) {
                        abort.store(true, Ordering::Relaxed);
                        let mut slot = first_err.lock().unwrap_or_else(|p| p.into_inner());
                        if slot.is_none() || e == CANCELLED {
                            *slot = Some(e);
                        }
                        return;
                    }
                }
            });
        }
    });
    match first_err.into_inner().unwrap_or_else(|p| p.into_inner()) {
        Some(e) => Err(e),
        None => Ok(()),
    }
}

/// Run `f` over `items` on up to `threads` workers. Stops early on the first error (returned)
/// or on cancellation.
pub fn parallel_for<T: Sync>(
    items: &[T],
    threads: usize,
    ctl: &JobCtl,
    f: impl Fn(&T) -> Result<(), String> + Sync,
) -> Result<(), String> {
    parallel_for_with_state(items, threads, ctl, || (), |_, item| f(item))
}

/* ===========================
   FILE HELPERS
=========================== */

/// Path containment lives in its own module so the private `SafeRelPath` field is not
/// reachable from the provider modules (`sophon`, `kuro`, `gryphline`, `verifier`): the only
/// way to obtain one anywhere else is through `safe_join` / `safe_join_leaf`.
mod safe_path {
    use std::path::{Path, PathBuf};

    /// A filesystem path proven to stay inside a root directory.
    ///
    /// The only constructors are [`safe_join`] and [`safe_join_leaf`], so holding one means an
    /// untrusted manifest, chunk, archive-entry or URL-derived string was validated before it
    /// reached the disk. Derefs to [`Path`] for every read-only use.
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub struct SafeRelPath(PathBuf);

    impl SafeRelPath {
        pub fn as_path(&self) -> &Path {
            &self.0
        }

        pub fn into_path_buf(self) -> PathBuf {
            self.0
        }
    }

    impl std::ops::Deref for SafeRelPath {
        type Target = Path;

        fn deref(&self) -> &Path {
            &self.0
        }
    }

    impl AsRef<Path> for SafeRelPath {
        fn as_ref(&self) -> &Path {
            &self.0
        }
    }

    /// Pure error kind for [`safe_join_checked`].
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum SafePathError {
        Empty,
        Unsafe,
    }

    /// `true` when `part` (one path segment) names a Windows DOS device such as `NUL`, `com1.bin`
    /// or `Aux .txt` (the stem before the first `.`, trailing spaces/dots ignored, case-insensitive).
    /// Covers `CON`, `PRN`, `AUX`, `NUL`, `CONIN$`, `CONOUT$`, `COM0`–`COM9`, `COM¹`–`COM³`,
    /// `LPT0`–`LPT9`, and `LPT¹`–`LPT³` using pure byte-slice operations.
    fn is_windows_reserved_name(part: &str) -> bool {
        let bytes = part.as_bytes();
        let mut stem_end = 0;
        while stem_end < bytes.len() && bytes[stem_end] != b'.' {
            stem_end += 1;
        }
        while stem_end > 0 && (bytes[stem_end - 1] == b' ' || bytes[stem_end - 1] == b'.') {
            stem_end -= 1;
        }
        let b = &bytes[..stem_end];
        match b.len() {
            3 => {
                let u = [
                    b[0].to_ascii_uppercase(),
                    b[1].to_ascii_uppercase(),
                    b[2].to_ascii_uppercase(),
                ];
                matches!(&u, b"CON" | b"PRN" | b"AUX" | b"NUL")
            }
            4 => {
                let p = [
                    b[0].to_ascii_uppercase(),
                    b[1].to_ascii_uppercase(),
                    b[2].to_ascii_uppercase(),
                ];
                matches!(&p, b"COM" | b"LPT") && b[3].is_ascii_digit()
            }
            5 => {
                let p = [
                    b[0].to_ascii_uppercase(),
                    b[1].to_ascii_uppercase(),
                    b[2].to_ascii_uppercase(),
                ];
                matches!(&p, b"COM" | b"LPT")
                    && matches!(&b[3..5], b"\xC2\xB9" | b"\xC2\xB2" | b"\xC2\xB3")
            }
            6 => b.eq_ignore_ascii_case(b"CONIN$"),
            7 => b.eq_ignore_ascii_case(b"CONOUT$"),
            _ => false,
        }
    }

    /// Validate a single path segment taken from an untrusted string.
    fn validate_segment(part: &str) -> bool {
        let bytes = part.as_bytes();
        if bytes.is_empty()
            || bytes == b"."
            || bytes == b".."
            // Win32 silently strips trailing dots and spaces (`".. "` → `".."`, `"a."` → `"a"`),
            // so such segments alias other names or escape the root.
            || bytes[bytes.len() - 1] == b'.'
            || bytes[bytes.len() - 1] == b' '
        {
            return false;
        }
        let mut i = 0;
        while i < bytes.len() {
            let b = bytes[i];
            if b < 0x20 || matches!(b, b'<' | b'>' | b':' | b'"' | b'|' | b'?' | b'*') {
                return false;
            }
            i += 1;
        }
        !is_windows_reserved_name(part)
    }

    /// Pure, zero-allocation relative-path validator behind [`safe_join`], invoking `on_segment`
    /// for each validated path component and returning the number of emitted segments.
    pub fn validate_rel_path(rel: &str, mut on_segment: impl FnMut(&str)) -> Result<usize, SafePathError> {
        let trimmed = if rel.is_ascii() { rel.trim_ascii() } else { rel.trim() };
        let bytes = trimmed.as_bytes();
        if bytes.is_empty() {
            return Err(SafePathError::Empty);
        }
        if bytes[0] == b'/' || bytes[0] == b'\\' {
            return Err(SafePathError::Unsafe);
        }
        let mut depth = 0usize;
        let mut start = 0usize;
        let mut i = 0usize;
        while i <= bytes.len() {
            if i == bytes.len() || bytes[i] == b'/' || bytes[i] == b'\\' {
                let part = &trimmed[start..i];
                if !part.is_empty() && part != "." {
                    if !validate_segment(part) {
                        return Err(SafePathError::Unsafe);
                    }
                    on_segment(part);
                    depth += 1;
                }
                start = i + 1;
            }
            i += 1;
        }
        if depth == 0 {
            return Err(SafePathError::Unsafe);
        }
        Ok(depth)
    }

    /// Core path validator behind [`safe_join`], returning a structured error without formatting.
    pub fn safe_join_checked(root: &Path, rel: &str) -> Result<SafeRelPath, SafePathError> {
        let mut out = root.to_path_buf();
        validate_rel_path(rel, |part| out.push(part))?;
        Ok(SafeRelPath(out))
    }

    /// Join a manifest-relative path onto `root`, rejecting traversal (`..`, with `/` or `\`
    /// separators), absolute and UNC paths, drive prefixes / alternate data streams, Windows device
    /// names (`CON`, `NUL.txt`, `com1`…), trailing-dot/space aliases, invalid characters and empty
    /// paths.
    pub fn safe_join(root: &Path, rel: &str) -> Result<SafeRelPath, String> {
        safe_join_checked(root, rel).map_err(|err| match err {
            SafePathError::Empty => "Empty manifest path".to_string(),
            SafePathError::Unsafe => format!("Rejected unsafe manifest path: {rel}"),
        })
    }

    /// Join a single untrusted file name (CDN chunk name, package part name) onto `root`.
    /// Like [`safe_join`] but also rejects any `/` or `\` separator, so the result is always a
    /// direct child of `root`.
    pub fn safe_join_leaf(root: &Path, name: &str) -> Result<SafeRelPath, String> {
        if name.contains(['/', '\\']) {
            return Err(format!("Rejected unsafe file name: {name}"));
        }
        safe_join(root, name)
    }
}

pub use safe_path::{safe_join, safe_join_checked, safe_join_leaf, validate_rel_path, SafePathError, SafeRelPath};

pub fn md5_hex(bytes: &[u8]) -> String {
    format!("{:x}", md5::compute(bytes))
}

fn md5_file_inner(
    path: &Path,
    ctl: Option<&JobCtl>,
    report_work: bool,
    buf: &mut [u8],
) -> Result<String, String> {
    if buf.is_empty() {
        return Err("Internal error: empty hash buffer".to_string());
    }
    let mut file = File::open(path).map_err(|e| format!("open {}: {e}", path.display()))?;
    let mut ctx = md5::Context::new();
    loop {
        if let Some(c) = ctl {
            c.checkpoint()?;
        }
        let n = file
            .read(buf)
            .map_err(|e| format!("read {}: {e}", path.display()))?;
        if n == 0 {
            break;
        }
        ctx.consume(&buf[..n]);
        if let (Some(c), true) = (ctl, report_work) {
            c.add_work(n as u64);
        }
    }
    Ok(format!("{:x}", ctx.compute()))
}

/// Streaming MD5 of a file reusing caller-provided `buf`, honoring pause/cancel and reporting work.
pub fn md5_file_with_buf(path: &Path, ctl: Option<&JobCtl>, buf: &mut [u8]) -> Result<String, String> {
    md5_file_inner(path, ctl, true, buf)
}

/// Streaming MD5 of a file that honors pause/cancel without crediting progress work — for
/// integrity re-checks of bytes whose transfer was already counted.
pub fn md5_file_checked(path: &Path, ctl: &JobCtl, buf: &mut [u8]) -> Result<String, String> {
    md5_file_inner(path, Some(ctl), false, buf)
}

/// Streaming MD5 of a file with a 1 MiB buffer, honoring pause/cancel and reporting work.
pub fn md5_file(path: &Path, ctl: Option<&JobCtl>) -> Result<String, String> {
    let mut buf = vec![0u8; 1024 * 1024];
    md5_file_with_buf(path, ctl, &mut buf)
}

fn range_overflow(offset: u64, len: u64) -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidInput,
        format!("byte range {offset}+{len} overflows"),
    )
}

/// Read `len` bytes at `offset` into reusable `buf` and return their MD5 hex digest.
pub fn md5_range_into(file: &File, offset: u64, len: u64, buf: &mut Vec<u8>) -> io::Result<String> {
    offset.checked_add(len).ok_or_else(|| range_overflow(offset, len))?;
    let len_usize = usize::try_from(len).map_err(|_| range_overflow(offset, len))?;
    buf.clear();
    buf.resize(len_usize, 0);
    read_exact_at(file, buf, offset)?;
    Ok(md5_hex(buf))
}

/// MD5 of `len` bytes at `offset` within an open file (positional read, no seek state).
pub fn md5_range(file: &File, offset: u64, len: u64) -> io::Result<(String, Vec<u8>)> {
    let mut buf = Vec::new();
    let h = md5_range_into(file, offset, len, &mut buf)?;
    Ok((h, buf))
}

/// Streaming MD5 of `len` bytes at `offset` reusing caller-provided `buf`.
pub fn md5_range_streaming_with_buf(
    file: &File,
    offset: u64,
    len: u64,
    buf: &mut [u8],
) -> io::Result<String> {
    let end = offset.checked_add(len).ok_or_else(|| range_overflow(offset, len))?;
    if len > 0 && buf.is_empty() {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "empty hash buffer"));
    }
    let mut ctx = md5::Context::new();
    let mut pos = offset;
    while pos < end {
        let n = usize::try_from(end - pos).unwrap_or(usize::MAX).min(buf.len());
        read_exact_at(file, &mut buf[..n], pos)?;
        ctx.consume(&buf[..n]);
        pos += n as u64;
    }
    Ok(format!("{:x}", ctx.compute()))
}

/// Streaming MD5 of `len` bytes at `offset` (1 MiB buffer, never buffers the whole range).
pub fn md5_range_streaming(file: &File, offset: u64, len: u64) -> io::Result<String> {
    let mut buf = vec![0u8; (1024 * 1024).min(len.max(1) as usize)];
    md5_range_streaming_with_buf(file, offset, len, &mut buf)
}

#[cfg(windows)]
pub fn read_exact_at(file: &File, mut buf: &mut [u8], mut offset: u64) -> io::Result<()> {
    use std::os::windows::fs::FileExt;
    while !buf.is_empty() {
        let n = file.seek_read(buf, offset)?;
        if n == 0 {
            return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "short read"));
        }
        buf = &mut buf[n..];
        offset += n as u64;
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn read_exact_at(file: &File, buf: &mut [u8], offset: u64) -> io::Result<()> {
    use std::os::unix::fs::FileExt;
    file.read_exact_at(buf, offset)
}

#[cfg(windows)]
pub fn write_all_at(file: &File, mut buf: &[u8], mut offset: u64) -> io::Result<()> {
    use std::os::windows::fs::FileExt;
    while !buf.is_empty() {
        let n = file.seek_write(buf, offset)?;
        if n == 0 {
            return Err(io::Error::new(io::ErrorKind::WriteZero, "short write"));
        }
        buf = &buf[n..];
        offset += n as u64;
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn write_all_at(file: &File, buf: &[u8], offset: u64) -> io::Result<()> {
    use std::os::unix::fs::FileExt;
    file.write_all_at(buf, offset)
}

/// Mark or unmark a file as sparse on Windows NTFS (`FSCTL_SET_SPARSE`).
///
/// Prevents multi-second NTFS synchronous zero-fill stalls when chunks land at high offsets
/// in a newly pre-allocated multi-GB staging file. Fails silently on non-NTFS volumes.
#[cfg(windows)]
pub fn set_file_sparse(file: &File, sparse: bool) -> bool {
    use std::ffi::c_void;
    use std::os::windows::io::AsRawHandle;

    const FSCTL_SET_SPARSE: u32 = 0x0009_00C4;

    #[repr(C)]
    struct FileSetSparseBuffer {
        set_sparse: u8,
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn DeviceIoControl(
            h_device: *mut c_void,
            dw_io_control_code: u32,
            lp_in_buffer: *const c_void,
            n_in_buffer_size: u32,
            lp_out_buffer: *mut c_void,
            n_out_buffer_size: u32,
            lp_bytes_returned: *mut u32,
            lp_overlapped: *mut c_void,
        ) -> i32;
    }

    let mut in_buf = FileSetSparseBuffer {
        set_sparse: u8::from(sparse),
    };
    let mut returned = 0u32;
    // SAFETY: `file.as_raw_handle()` is a valid open Win32 file handle for the duration of the call,
    // and `in_buf` / `returned` point to stack-allocated POD structs of the exact declared sizes.
    unsafe {
        DeviceIoControl(
            file.as_raw_handle(),
            FSCTL_SET_SPARSE,
            (&raw mut in_buf).cast::<c_void>(),
            std::mem::size_of::<FileSetSparseBuffer>() as u32,
            std::ptr::null_mut(),
            0,
            &raw mut returned,
            std::ptr::null_mut(),
        ) != 0
    }
}

#[cfg(not(windows))]
pub fn set_file_sparse(_file: &File, _sparse: bool) -> bool {
    false
}

/// Staging path for an in-progress file (`<name>.halcyon_tmp`), kept across pause/resume
/// and removed on explicit cancellation.
pub fn staging_path(path: &Path) -> PathBuf {
    let mut name = path.file_name().map(|n| n.to_os_string()).unwrap_or_default();
    name.push(".halcyon_tmp");
    path.with_file_name(name)
}

/// Remove a temporary/partial file if it exists, retrying briefly on Windows
/// in case antivirus or the OS is still releasing a just-closed handle.
pub fn remove_file_if_exists(path: &Path) {
    if !path.exists() {
        return;
    }
    for attempt in 0..4 {
        match fs::remove_file(path) {
            Ok(()) => return,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return,
            Err(_) => {
                if attempt < 3 {
                    std::thread::sleep(Duration::from_millis(30 * (attempt + 1)));
                }
            }
        }
    }
}

/// Remove a temporary/staging directory tree if it exists, retrying briefly on Windows
/// after worker file handles have been closed.
pub fn remove_dir_all_if_exists(path: &Path) {
    if !path.exists() {
        return;
    }
    for attempt in 0..4 {
        match fs::remove_dir_all(path) {
            Ok(()) => return,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return,
            Err(_) => {
                if attempt < 3 {
                    std::thread::sleep(Duration::from_millis(40 * (attempt + 1)));
                }
            }
        }
    }
}

/// Atomically replace `dest` with `staged` (same directory rename).
pub fn commit_staged(staged: &Path, dest: &Path) -> Result<(), String> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
    }
    // Clear a read-only bit left by some launchers so the rename can replace the file.
    if let Ok(meta) = fs::metadata(dest) {
        let mut perms = meta.permissions();
        if perms.readonly() {
            #[allow(clippy::permissions_set_readonly_false)]
            perms.set_readonly(false);
            let _ = fs::set_permissions(dest, perms);
        }
    }
    fs::rename(staged, dest).map_err(|e| format!("replace {}: {e}", dest.display()))
}

/* ===========================
   HASH CACHE (cross-session fast skip)
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
struct HashCacheEntry {
    size: u64,
    mtime: u64,
    md5: String,
}

/// Per-install cache of verified file hashes keyed by relative path, invalidated by size or
/// mtime change. Lets repeat verifies/updates skip re-hashing untouched files.
pub struct HashCache {
    path: PathBuf,
    entries: Mutex<HashMap<String, HashCacheEntry>>,
    dirty: AtomicBool,
}

fn mtime_of(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0)
}

impl HashCache {
    pub fn open(install_dir: &Path) -> Self {
        let path = install_dir.join(".halcyon_hash_cache.json");
        let entries = fs::read(&path)
            .ok()
            .and_then(|b| serde_json::from_slice::<HashMap<String, HashCacheEntry>>(&b).ok())
            .unwrap_or_default();
        Self {
            path,
            entries: Mutex::new(entries),
            dirty: AtomicBool::new(false),
        }
    }

    pub fn disabled() -> Self {
        Self {
            path: PathBuf::new(),
            entries: Mutex::new(HashMap::new()),
            dirty: AtomicBool::new(false),
        }
    }

    pub fn lookup(&self, rel: &str, meta: &fs::Metadata) -> Option<String> {
        let map = self.entries.lock().ok()?;
        let e = map.get(rel)?;
        (e.size == meta.len() && e.mtime == mtime_of(meta)).then(|| e.md5.clone())
    }

    pub fn store(&self, rel: &str, meta: &fs::Metadata, md5: &str) {
        if self.path.as_os_str().is_empty() {
            return;
        }
        if let Ok(mut map) = self.entries.lock() {
            map.insert(
                rel.to_string(),
                HashCacheEntry {
                    size: meta.len(),
                    mtime: mtime_of(meta),
                    md5: md5.to_string(),
                },
            );
            self.dirty.store(true, Ordering::Relaxed);
        }
    }

    pub fn forget(&self, rel: &str) {
        if let Ok(mut map) = self.entries.lock() {
            if map.remove(rel).is_some() {
                self.dirty.store(true, Ordering::Relaxed);
            }
        }
    }

    pub fn flush(&self) {
        if self.path.as_os_str().is_empty() || !self.dirty.load(Ordering::Relaxed) {
            return;
        }
        if let Ok(map) = self.entries.lock() {
            if let Ok(json) = serde_json::to_vec(&*map) {
                let _ = crate::http_client::atomic_write(&self.path, &json);
            }
        }
    }

    /// MD5 of `rel` under `root`, using the cache when size+mtime are unchanged,
    /// reusing caller-provided `buf` on cache miss.
    pub fn md5_of_with_buf(
        &self,
        root: &Path,
        rel: &str,
        ctl: Option<&JobCtl>,
        buf: &mut [u8],
    ) -> Result<String, String> {
        let full = safe_join(root, rel)?;
        let meta = fs::metadata(&full).map_err(|e| format!("stat {}: {e}", full.display()))?;
        if let Some(hit) = self.lookup(rel, &meta) {
            if let Some(c) = ctl {
                c.add_work(meta.len());
            }
            return Ok(hit);
        }
        let md5 = md5_file_with_buf(&full, ctl, buf)?;
        self.store(rel, &meta, &md5);
        Ok(md5)
    }

    /// MD5 of `rel` under `root`, using the cache when size+mtime are unchanged.
    pub fn md5_of(&self, root: &Path, rel: &str, ctl: Option<&JobCtl>) -> Result<String, String> {
        let mut buf = vec![0u8; 1024 * 1024];
        self.md5_of_with_buf(root, rel, ctl, &mut buf)
    }
}

/* ===========================
   INI + VERSION MARKERS
=========================== */

/// Parse `key=value` lines of an INI file (BOM-tolerant, section-agnostic, lowercase keys).
pub fn read_ini(path: &Path) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let Ok(raw) = fs::read(path) else {
        return out;
    };
    let text = String::from_utf8_lossy(&raw);
    let text = text.trim_start_matches('\u{feff}');
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('[') || line.starts_with(';') || line.starts_with('#') {
            continue;
        }
        if let Some((k, v)) = line.split_once('=') {
            out.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }
    out
}

/// Set `key=value` in an INI file, preserving the BOM, line endings and every other line.
/// Appends under `[General]` (creating it) when the key is absent.
pub fn update_ini_key(path: &Path, key: &str, value: &str) -> Result<(), String> {
    let raw = fs::read(path).unwrap_or_default();
    let had_bom = raw.starts_with(&[0xEF, 0xBB, 0xBF]);
    let body = String::from_utf8_lossy(if had_bom { &raw[3..] } else { &raw }).into_owned();
    let newline = if body.contains("\r\n") { "\r\n" } else { "\n" };
    let mut lines: Vec<String> = body.lines().map(|l| l.to_string()).collect();
    let mut replaced = false;
    for line in lines.iter_mut() {
        if let Some((k, _)) = line.split_once('=') {
            if k.trim().eq_ignore_ascii_case(key) {
                *line = format!("{key}={value}");
                replaced = true;
                break;
            }
        }
    }
    if !replaced {
        let general_idx = lines.iter().position(|l| l.trim().eq_ignore_ascii_case("[general]"));
        match general_idx {
            Some(idx) => lines.insert(idx + 1, format!("{key}={value}")),
            None => {
                if lines.is_empty() {
                    lines.push("[General]".to_string());
                }
                lines.push(format!("{key}={value}"));
            }
        }
    }
    let mut out = Vec::new();
    if had_bom {
        out.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
    }
    out.extend_from_slice(lines.join(newline).as_bytes());
    out.extend_from_slice(newline.as_bytes());
    crate::http_client::atomic_write(path, &out)
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct HalcyonVersionMarker {
    version: String,
    updated_at: u64,
}

/// Halcyon-owned version marker (`.halcyon_version.json`) for providers whose official local
/// metadata is encrypted or unknown.
pub fn read_version_marker(install_dir: &Path) -> Option<String> {
    let raw = fs::read(install_dir.join(".halcyon_version.json")).ok()?;
    let m: HalcyonVersionMarker = serde_json::from_slice(&raw).ok()?;
    (!m.version.trim().is_empty()).then_some(m.version)
}

pub fn write_version_marker(install_dir: &Path, version: &str) -> Result<(), String> {
    let marker = HalcyonVersionMarker {
        version: version.to_string(),
        updated_at: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0),
    };
    let json = serde_json::to_vec_pretty(&marker).map_err(|e| e.to_string())?;
    crate::http_client::atomic_write(&install_dir.join(".halcyon_version.json"), &json)
}

/// Deserialize a `u64` that launcher APIs send either as a JSON number or a numeric string.
pub fn de_u64_lenient<'de, D: serde::Deserializer<'de>>(d: D) -> Result<u64, D::Error> {
    let v = serde_json::Value::deserialize(d)?;
    Ok(match v {
        serde_json::Value::Number(n) => n.as_u64().unwrap_or(0),
        serde_json::Value::String(s) => s.trim().parse::<u64>().unwrap_or(0),
        _ => 0,
    })
}

/// Compare dotted numeric versions (`"3.10.0" > "3.9.1"`). Non-numeric parts compare as 0.
pub fn version_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    let parse = |s: &str| -> Vec<u64> {
        s.trim()
            .split(['.', '-', '_'])
            .map(|p| p.trim().parse::<u64>().unwrap_or(0))
            .collect()
    };
    let (pa, pb) = (parse(a), parse(b));
    let len = pa.len().max(pb.len());
    for i in 0..len {
        let x = pa.get(i).copied().unwrap_or(0);
        let y = pb.get(i).copied().unwrap_or(0);
        match x.cmp(&y) {
            std::cmp::Ordering::Equal => continue,
            other => return other,
        }
    }
    std::cmp::Ordering::Equal
}

pub fn format_bytes(bytes: u64) -> String {
    const UNITS: [&str; 5] = ["B", "KB", "MB", "GB", "TB"];
    let mut v = bytes as f64;
    let mut idx = 0;
    while v >= 1024.0 && idx < UNITS.len() - 1 {
        v /= 1024.0;
        idx += 1;
    }
    if idx == 0 {
        format!("{bytes} B")
    } else {
        format!("{v:.2} {}", UNITS[idx])
    }
}

/// Loopback HTTP/1.1 server shared by the provider tests: serves one body for any path, honours
/// `Range: bytes=a-b` with `206 Partial Content`, and records each request's start offset.
#[cfg(test)]
pub(crate) mod test_http {
    use std::io::{BufRead, BufReader, Write};
    use std::net::{SocketAddr, TcpListener, TcpStream};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};

    /// Scripted misbehaviour for the next requests, consumed in order before normal service.
    #[derive(Debug, Clone, Copy)]
    pub enum Fault {
        /// Promise the full slice in `Content-Length`, send only this many bytes, then hang up.
        Truncate(usize),
        /// Answer with this HTTP status and an empty body.
        Status(u16),
        /// Ignore any `Range` header and answer `200 OK` with the full body.
        IgnoreRange,
        /// Answer `200 OK` with no `Content-Length` and append `usize` extra garbage bytes after `body`.
        OversizedNoLength(usize),
        /// Answer `206 Partial Content` with a forged `Content-Range` starting at the given offset.
        WrongContentRange(u64),
    }

    pub struct RangeServer {
        pub base_url: String,
        requests: Arc<Mutex<Vec<Option<u64>>>>,
        stop: Arc<AtomicBool>,
        addr: SocketAddr,
    }

    impl RangeServer {
        pub fn start(body: Vec<u8>) -> Self {
            Self::start_with_faults(body, Vec::new())
        }

        pub fn start_with_faults(body: Vec<u8>, faults: Vec<Fault>) -> Self {
            let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
            let addr = listener.local_addr().expect("local addr");
            let requests = Arc::new(Mutex::new(Vec::new()));
            let stop = Arc::new(AtomicBool::new(false));
            let (log, stop_flag) = (Arc::clone(&requests), Arc::clone(&stop));
            std::thread::spawn(move || {
                let mut faults = std::collections::VecDeque::from(faults);
                for stream in listener.incoming() {
                    if stop_flag.load(Ordering::SeqCst) {
                        break;
                    }
                    if let Ok(stream) = stream {
                        let fault = faults.pop_front();
                        let _ = serve_one(stream, &body, &log, fault);
                    }
                }
            });
            Self { base_url: format!("http://{addr}/"), requests, stop, addr }
        }

        /// Start offset of every request so far (`None` = plain GET without `Range`).
        pub fn requested_offsets(&self) -> Vec<Option<u64>> {
            self.requests.lock().unwrap().clone()
        }
    }

    impl Drop for RangeServer {
        fn drop(&mut self) {
            self.stop.store(true, Ordering::SeqCst);
            let _ = TcpStream::connect(self.addr);
        }
    }

    fn serve_one(
        mut stream: TcpStream,
        body: &[u8],
        log: &Mutex<Vec<Option<u64>>>,
        fault: Option<Fault>,
    ) -> std::io::Result<()> {
        let mut reader = BufReader::new(stream.try_clone()?);
        let mut range: Option<(u64, Option<u64>)> = None;
        loop {
            let mut line = String::new();
            if reader.read_line(&mut line)? == 0 {
                break;
            }
            let line = line.trim_end();
            if line.is_empty() {
                break;
            }
            if let Some(v) = line.to_ascii_lowercase().strip_prefix("range: bytes=") {
                let (a, b) = v.split_once('-').unwrap_or((v, ""));
                range = Some((a.trim().parse().unwrap_or(0), b.trim().parse().ok()));
            }
        }
        log.lock().unwrap().push(range.map(|(a, _)| a));
        if let Some(Fault::Status(code)) = fault {
            write!(stream, "HTTP/1.1 {code} Fault\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")?;
            return stream.flush();
        }
        let total = body.len() as u64;
        if let Some(Fault::OversizedNoLength(extra_bytes)) = fault {
            write!(stream, "HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n")?;
            stream.write_all(body)?;
            stream.write_all(&vec![0xFFu8; extra_bytes])?;
            return stream.flush();
        }
        if let Some(Fault::IgnoreRange) = fault {
            range = None;
        }
        let (status, slice, extra) = match range {
            Some((a, b)) if a < total => {
                let end = b.unwrap_or(total - 1).min(total - 1);
                let cr_start = match fault {
                    Some(Fault::WrongContentRange(fake)) => fake,
                    _ => a,
                };
                (
                    "206 Partial Content",
                    &body[a as usize..=end as usize],
                    format!("Content-Range: bytes {cr_start}-{end}/{total}\r\n"),
                )
            }
            Some(_) => ("416 Range Not Satisfiable", &body[..0], String::new()),
            None => ("200 OK", body, String::new()),
        };
        write!(
            stream,
            "HTTP/1.1 {status}\r\nContent-Length: {}\r\n{extra}Connection: close\r\n\r\n",
            slice.len()
        )?;
        let sent = match fault {
            Some(Fault::Truncate(n)) => &slice[..n.min(slice.len())],
            _ => slice,
        };
        stream.write_all(sent)?;
        stream.flush()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_join_rejects_windows_device_names_and_aliases() {
        let root = Path::new(r"C:\Games\X");
        for bad in [
            "CON", "con", "NUL.txt", "nul.tar.gz", "Data/AUX", "Data/aux.bin", "PRN.log", "COM1",
            "com9.bin", "LPT1", "lpt9.dat", "COM¹.bin", "CONIN$", "Data/NUL /x", "NUL .txt",
            // Backslash traversal and aliasing segments.
            r"Data\..\..\evil.dll", r"..\evil.dll", r"Data\.. \evil.dll", "Data/... /x", "trailing.",
            "Data/dir /file.txt", r"\\server\share\x", "Data/a:stream", "Data/what?.bin", "Data/a\u{1}b",
        ] {
            assert!(safe_join(root, bad).is_err(), "{bad:?} must be rejected");
        }
        // Names that merely contain a device word are fine.
        for ok in ["console.log", "com10.bin", "auxiliary/x.bin", "Data/NULL.txt", "lpt.txt", "CONFIG.ini", r"Data\Sub\a.pck"] {
            let p = safe_join(root, ok).unwrap_or_else(|e| panic!("{ok:?} rejected: {e}"));
            assert!(p.starts_with(root), "{ok:?} escaped the root");
        }
        assert_eq!(
            safe_join(root, r"Data\Sub\a.pck").unwrap().into_path_buf(),
            root.join("Data").join("Sub").join("a.pck")
        );
    }

    #[test]
    fn safe_join_leaf_requires_a_single_component() {
        let root = Path::new(r"C:\Games\X\.halcyon_download");
        assert!(safe_join_leaf(root, "Beyond_Release.zip.001").is_ok());
        for bad in ["..", ".", "", "a/b", r"a\b", r"a\..\..\evil", "LPT3"] {
            assert!(safe_join_leaf(root, bad).is_err(), "{bad:?} must be rejected");
        }
    }

    #[test]
    fn running_game_blocks_update_verify_and_repair_but_not_predownload() {
        let names = vec!["starrail.exe".to_string()];
        let running = |n: &str| n == "starrail.exe";
        let idle = |_: &str| false;
        for action in ["update", "install", "verify", "repair"] {
            let err = ensure_not_running_with("StarRail", action, &names, &running).unwrap_err();
            assert_eq!(err, "Close Honkai: Star Rail before updating or verifying files");
            assert!(ensure_not_running_with("StarRail", action, &names, &idle).is_ok());
        }
        assert!(ensure_not_running_with("StarRail", "predownload", &names, &running).is_ok());
        // The real process probe (Win32 snapshot): this test binary is certainly running.
        if cfg!(windows) {
            let me = std::env::current_exe().unwrap().file_name().unwrap().to_string_lossy().to_string();
            let real = |n: &str| crate::game_tracker::is_process_running(n);
            assert!(ensure_not_running_with("StarRail", "update", &[me], &real).is_err());
            assert!(ensure_not_running_with("StarRail", "update", &["no-such-game-exe.exe".into()], &real).is_ok());
        }
        // Unknown ids have no process names, so the gate never blocks them (and never scans paths).
        assert!(game_process_names("TestGameNoExe").is_empty());
        assert!(game_process_names("GenshinImpact").iter().any(|n| n == "yuanshen.exe"));
    }

    fn wait_until_finished(game: &str) -> GameUpdaterJobState {
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            let st = find_job(game).expect("job registered").snapshot();
            if !st.running {
                return st;
            }
            assert!(Instant::now() < deadline, "job for {game} stayed wedged as running");
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    #[test]
    fn panicking_job_releases_its_slot() {
        // Spawned job: the panic unwinds the worker thread; the reporter must stop and the
        // slot guard must mark the job finished so the game can be updated again.
        let game = format!("TestPanicSpawn{}", std::process::id());
        let sink = EventSink::new();
        spawn_job(&game, "update", sink.clone(), |ctl| {
            ctl.set_stage("downloading", "about to fail");
            std::thread::sleep(Duration::from_millis(30));
            panic!("simulated worker panic");
        })
        .unwrap();
        let fin = wait_until_finished(&game);
        assert_eq!(fin.stage, "error");
        assert!(fin.error.as_deref().unwrap_or("").contains("internal error"), "{:?}", fin.error);
        let again = spawn_job(&game, "verify", sink, |_| Ok("ok".to_string())).expect("slot was released");
        assert!(again.running || again.stage == "done");
        wait_until_finished(&game);

        // Inline job (pre-daily path): the panic propagates to the caller, the slot still frees.
        let inline = format!("TestPanicInline{}", std::process::id());
        let slot = reserve_job_slot(&inline, "update", None).unwrap();
        let unwound = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            run_job_inline(slot, |_| -> Result<String, String> { panic!("simulated inline panic") })
        }));
        assert!(unwound.is_err());
        assert!(!find_job(&inline).unwrap().is_running());
        assert!(reserve_job_slot(&inline, "update", None).is_ok());
    }

    #[test]
    fn panicking_pool_worker_stops_its_siblings() {
        let ctl = JobCtl::standalone("TestPool", "update", 4);
        let items: Vec<usize> = (0..400).collect();
        let processed = AtomicUsize::new(0);
        let unwound = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            parallel_for(&items, 4, &ctl, |&i| {
                if i == 0 {
                    panic!("simulated chunk panic");
                }
                std::thread::sleep(Duration::from_millis(2));
                processed.fetch_add(1, Ordering::Relaxed);
                Ok(())
            })
        }));
        assert!(unwound.is_err());
        let n = processed.load(Ordering::Relaxed);
        assert!(n < 100, "siblings kept draining the queue after a panic ({n} items)");
    }

    #[test]
    fn range_arithmetic_rejects_overflow_and_inverted_ranges() {
        let dir = std::env::temp_dir().join(format!("halcyon_range_overflow_{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        let path = dir.join("f.bin");
        fs::write(&path, b"0123456789").unwrap();
        let file = fs::OpenOptions::new().read(true).write(true).open(&path).unwrap();
        let ctl = JobCtl::standalone("Test", "update", 2);
        let mut buf = vec![0u8; 64];
        // Rejected before any request is made (the URL is unreachable on purpose).
        for (start, end) in [(0, u64::MAX), (u64::MAX - 1, u64::MAX), (7, 3)] {
            let started = Instant::now();
            let err = stream_range_to_file_with_buf(&ctl, "http://127.0.0.1:9/x", &file, start, end, &mut buf)
                .expect_err("invalid range must be rejected");
            assert!(err.contains("Invalid byte range"), "{err}");
            assert!(started.elapsed() < Duration::from_millis(200), "must fail before any network retry");
        }
        let mut hbuf = [0u8; 16];
        assert_eq!(
            md5_range_streaming_with_buf(&file, u64::MAX, 2, &mut hbuf).unwrap_err().kind(),
            io::ErrorKind::InvalidInput
        );
        let mut vbuf = Vec::new();
        assert_eq!(md5_range_into(&file, u64::MAX - 1, 4, &mut vbuf).unwrap_err().kind(), io::ErrorKind::InvalidInput);
        // In-range reads still work.
        assert_eq!(md5_range_streaming_with_buf(&file, 2, 3, &mut hbuf).unwrap(), md5_hex(b"234"));
        drop(file);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn safe_join_rejects_traversal_and_absolute_paths() {
        let root = Path::new(r"C:\Games\X");
        assert!(safe_join(root, "../evil.dll").is_err());
        assert!(safe_join(root, "a/../../evil.dll").is_err());
        assert!(safe_join(root, "/abs/file").is_err());
        assert!(safe_join(root, r"\abs\file").is_err());
        assert!(safe_join(root, "C:/Windows/evil.dll").is_err());
        assert!(safe_join(root, "").is_err());
        let ok = safe_join(root, "StarRail_Data/Persistent/a.pck").unwrap();
        assert!(ok.starts_with(root));
        assert!(ok.ends_with("a.pck"));
    }

    #[test]
    fn ini_update_preserves_bom_and_other_keys() {
        let dir = std::env::temp_dir().join(format!("halcyon_ini_test_{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        let p = dir.join("config.ini");
        let mut content = vec![0xEF, 0xBB, 0xBF];
        content.extend_from_slice(b"[General]\r\nchannel=1\r\ncps=hyp_hoyoverse\r\ngame_version=3.3.0\r\nsub_channel=0\r\n");
        fs::write(&p, &content).unwrap();
        let before = read_ini(&p);
        assert_eq!(before.get("game_version").map(String::as_str), Some("3.3.0"));
        assert_eq!(before.get("channel").map(String::as_str), Some("1"));
        update_ini_key(&p, "game_version", "3.4.0").unwrap();
        let raw = fs::read(&p).unwrap();
        assert!(raw.starts_with(&[0xEF, 0xBB, 0xBF]));
        let text = String::from_utf8_lossy(&raw[3..]).to_string();
        assert_eq!(
            text,
            "[General]\r\nchannel=1\r\ncps=hyp_hoyoverse\r\ngame_version=3.4.0\r\nsub_channel=0\r\n"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn auto_update_flag_resolution() {
        use serde_json::json;
        assert!(resolve_auto_update_flag(Some(&json!("always")), false));
        assert!(!resolve_auto_update_flag(Some(&json!("never")), true));
        assert!(resolve_auto_update_flag(Some(&json!("inherit")), true));
        assert!(!resolve_auto_update_flag(None, false));
        assert!(resolve_auto_update_flag(Some(&json!(true)), false));
    }

    #[test]
    fn rate_limiter_unlimited_and_limited() {
        let unlimited = RateLimiter::new(0);
        assert_eq!(unlimited.debit(10_000_000), Duration::ZERO);
        let limited = RateLimiter::new(8); // 8 Mbps = 1,000,000 B/s
        assert_eq!(limited.limit_bytes_per_sec(), 1_000_000);
        let wait = limited.debit(2_000_000);
        assert!(wait >= Duration::from_millis(1500), "wait was {wait:?}");
    }

    /// Live, read-only: check every configured game on this machine (no writes).
    #[test]
    #[ignore]
    fn live_check_all_games_read_only() {
        for info in check_all_game_updates_sync() {
            eprintln!(
                "{:<16} {:<9} {:<6} installed={:?} latest={:?} update={} native={} verify={} voices={:?} note={:?}",
                info.game_id,
                info.provider,
                info.region,
                info.installed_version,
                info.latest_version,
                info.update_available,
                info.supports_native_update,
                info.supports_verify,
                info.installed_voice_packs,
                info.status_note
            );
        }
    }

    /// Job registry + reporter + pause/resume/cancel + `game_updater:progress` frames, in process.
    #[test]
    fn job_lifecycle_pause_resume_cancel_and_events() {
        let sink = EventSink::new();
        let rx = sink.subscribe();
        let game = format!("TestGame{}", std::process::id());
        let started = spawn_job(&game, "update", sink.clone(), |ctl| {
            ctl.set_stage("downloading", "working");
            ctl.set_total_bytes(1000);
            loop {
                ctl.checkpoint()?;
                if ctl.downloaded() < 900 {
                    ctl.add_downloaded(10);
                }
                std::thread::sleep(Duration::from_millis(20));
            }
        })
        .unwrap();
        assert!(started.running);
        // A second job for the same game is refused while the first runs.
        assert!(spawn_job(&game, "verify", sink.clone(), |_| Ok(String::new())).is_err());

        std::thread::sleep(Duration::from_millis(300));
        let paused = pause_game_update_sync(&game).unwrap();
        assert!(paused.paused && paused.running);
        std::thread::sleep(Duration::from_millis(300));
        let frozen = find_job(&game).unwrap().downloaded();
        std::thread::sleep(Duration::from_millis(300));
        assert_eq!(find_job(&game).unwrap().downloaded(), frozen, "no progress while paused");
        assert!(!resume_game_update_sync(&game).unwrap().paused);
        std::thread::sleep(Duration::from_millis(200));
        cancel_game_update_sync(&game).unwrap();
        let deadline = Instant::now() + Duration::from_secs(5);
        while find_job(&game).unwrap().is_running() && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(20));
        }
        let fin = get_game_updater_jobs_sync().into_iter().find(|j| j.game_id == game).unwrap();
        assert!(!fin.running);
        assert_eq!(fin.stage, "cancelled");
        assert_eq!(fin.error.as_deref(), Some(CANCELLED));

        let mut progress = 0;
        let mut activity = 0;
        while let Ok(ev) = rx.try_recv() {
            match ev.event_name() {
                "game_updater:progress" => {
                    progress += 1;
                    assert!(ev.payload_json().unwrap().contains(&format!("\"game_id\":\"{game}\"")));
                }
                "activity:progress" => {
                    activity += 1;
                    assert!(ev.payload_json().unwrap().contains(&format!("\"key\":\"game_update:{game}\"")));
                }
                _ => {}
            }
        }
        assert!(progress >= 3, "progress frames: {progress}");
        assert_eq!(progress, activity);
        // Reporter is throttled: ~1.3 s of work must not flood the bounded SSE queue.
        assert!(progress < 20, "too many frames: {progress}");
    }

    #[test]
    fn thread_clamp_bounds() {
        assert_eq!(clamp_threads(0), 16);
        assert_eq!(clamp_threads(1), 4);
        assert_eq!(clamp_threads(64), 32);
        assert_eq!(clamp_threads(12), 12);
    }

    #[test]
    fn processed_bytes_keeps_total_stable_percent_consistent_and_network_separate() {
        let ctl = JobCtl::standalone("ZenlessZoneZero", "update", 4);
        // Simulate manifest fetch before transfer phase.
        ctl.add_downloaded(500);
        assert_eq!(ctl.downloaded(), 500);

        // Start chunk transfer phase with fixed total_bytes = 1000.
        ctl.set_total_bytes(1000);
        ctl.set_work_total(0);
        let s0 = ctl.snapshot();
        assert_eq!(s0.total_bytes, 1000);
        assert_eq!(s0.downloaded_bytes, 0);
        assert_eq!(s0.percent, 0.0);

        // Local chunk reuse (270 bytes): advances progress & percent, never shrinks total,
        // and never inflates network downloaded().
        ctl.add_processed_bytes(270);
        let s1 = ctl.snapshot();
        assert_eq!(s1.total_bytes, 1000);
        assert_eq!(s1.downloaded_bytes, 270);
        assert_eq!(s1.percent, 27.0);
        assert_eq!(ctl.downloaded(), 500);

        // Network download (230 bytes): advances both progress and network downloaded().
        ctl.add_downloaded(230);
        let s2 = ctl.snapshot();
        assert_eq!(s2.total_bytes, 1000);
        assert_eq!(s2.downloaded_bytes, 500);
        assert_eq!(s2.percent, 50.0);
        assert_eq!(ctl.downloaded(), 730);
    }

    #[test]
    fn cancel_cleanup_waits_for_worker_handles_to_close() {
        let dir = std::env::temp_dir().join(format!("halcyon_handle_close_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let files: Vec<PathBuf> = (0..4)
            .map(|i| staging_path(&dir.join(format!("part_{i}.bin"))))
            .collect();

        let ctl = Arc::new(JobCtl::standalone("TestGame", "update", 4));
        let ctl_canceller = Arc::clone(&ctl);
        let canceller = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(80));
            ctl_canceller.cancel();
        });

        let res = parallel_for(&files, 4, &ctl, |tmp| {
            let mut f = fs::OpenOptions::new()
                .read(true)
                .write(true)
                .create(true)
                .truncate(true)
                .open(tmp)
                .map_err(|e| e.to_string())?;
            std::io::Write::write_all(&mut f, b"partial-data").map_err(|e| e.to_string())?;
            loop {
                ctl.checkpoint()?;
                std::thread::sleep(Duration::from_millis(15));
            }
        });
        let _ = canceller.join();
        assert_eq!(res.unwrap_err(), CANCELLED);

        // After `parallel_for` exits, all worker file handles are closed, so Windows deletion succeeds.
        for tmp in &files {
            remove_file_if_exists(tmp);
            assert!(!tmp.exists(), "temp file {} should be removed", tmp.display());
        }
        remove_dir_all_if_exists(&dir);
        assert!(!dir.exists());
    }

    #[test]
    fn stream_url_to_file_resumes_handles_truncation_and_ignore_range() {
        use test_http::{Fault, RangeServer};

        let dir = std::env::temp_dir().join(format!("halcyon_stream_url_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let body: Vec<u8> = (0..180_000u32).map(|i| (i.wrapping_mul(31) & 0xFF) as u8).collect();
        let expected_md5 = md5_hex(&body);

        // 1) Truncated first connection resumes via Range and writes exact bytes + inline MD5.
        let srv = RangeServer::start_with_faults(body.clone(), vec![Fault::Truncate(50_000)]);
        let dst1 = dir.join("pack1.ldiff");
        let ctl1 = JobCtl::standalone("TestGame", "update", 2);
        let mut buf = vec![0u8; 32 * 1024];
        let res1 = stream_url_to_file(&ctl1, &srv.base_url, &dst1, Some(body.len() as u64), &mut buf).unwrap();
        assert_eq!(res1.total_bytes, body.len() as u64);
        assert_eq!(res1.md5_hex.as_deref(), Some(expected_md5.as_str()));
        assert_eq!(md5_hex(&fs::read(&dst1).unwrap()), expected_md5);
        assert_eq!(srv.requested_offsets(), vec![None, Some(50_000)]);

        // 2) Pre-existing partial file resumes via Range without re-downloading prefix.
        let srv2 = RangeServer::start(body.clone());
        let dst2 = dir.join("pack2.ldiff");
        fs::write(&dst2, &body[..60_000]).unwrap();
        let ctl2 = JobCtl::standalone("TestGame", "update", 2);
        let res2 = stream_url_to_file(&ctl2, &srv2.base_url, &dst2, Some(body.len() as u64), &mut buf).unwrap();
        assert_eq!(res2.total_bytes, body.len() as u64);
        assert_eq!(res2.resumed_bytes, 60_000);
        assert_eq!(res2.downloaded_bytes, (body.len() - 60_000) as u64);
        assert_eq!(res2.md5_hex, None, "resumed file must defer MD5 verification to disk read");
        assert_eq!(md5_hex(&fs::read(&dst2).unwrap()), expected_md5);
        assert_eq!(srv2.requested_offsets(), vec![Some(60_000)]);
        assert_eq!(ctl2.downloaded(), (body.len() - 60_000) as u64);

        // 3) Server ignoring Range restarts cleanly from byte 0 on the same stream.
        let srv3 = RangeServer::start_with_faults(body.clone(), vec![Fault::IgnoreRange]);
        let dst3 = dir.join("pack3.ldiff");
        fs::write(&dst3, &body[..40_000]).unwrap();
        let ctl3 = JobCtl::standalone("TestGame", "update", 2);
        let res3 = stream_url_to_file(&ctl3, &srv3.base_url, &dst3, Some(body.len() as u64), &mut buf).unwrap();
        assert_eq!(res3.total_bytes, body.len() as u64);
        assert_eq!(res3.resumed_bytes, 0);
        assert_eq!(res3.downloaded_bytes, body.len() as u64);
        assert_eq!(res3.md5_hex.as_deref(), Some(expected_md5.as_str()));
        assert_eq!(md5_hex(&fs::read(&dst3).unwrap()), expected_md5);
        assert_eq!(ctl3.downloaded(), body.len() as u64);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn stream_url_to_file_oversized_body_resets_offset_without_zero_hole() {
        use test_http::{Fault, RangeServer};

        let dir = std::env::temp_dir().join(format!("halcyon_stream_oversize_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let body: Vec<u8> = (0..100_000u32).map(|i| ((i.wrapping_mul(17) ^ 0xA5) & 0xFF) as u8).collect();
        let expected_md5 = md5_hex(&body);
        // Attempt 1 sends 100_000 + 2_048 bytes without Content-Length (flushing past our 16 KiB
        // buffer before overflowing); attempt 2 serves the exact body cleanly.
        let srv = RangeServer::start_with_faults(body.clone(), vec![Fault::OversizedNoLength(2048)]);
        let dst = dir.join("pack.ldiff");
        let ctl = JobCtl::standalone("TestGame", "update", 2);
        let mut buf = vec![0u8; 16 * 1024];

        let res = stream_url_to_file(&ctl, &srv.base_url, &dst, Some(body.len() as u64), &mut buf).unwrap();
        assert_eq!(res.total_bytes, body.len() as u64);
        assert_eq!(res.downloaded_bytes, body.len() as u64);
        assert_eq!(res.resumed_bytes, 0);
        assert_eq!(res.md5_hex.as_deref(), Some(expected_md5.as_str()));
        assert_eq!(ctl.downloaded(), body.len() as u64);
        assert_eq!(srv.requested_offsets(), vec![None, None], "retry must restart at offset 0");
        assert_eq!(fs::read(&dst).unwrap(), body, "file must contain exact bytes with no zero hole");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn http_rejects_mismatched_content_range_and_204_no_content() {
        use test_http::{Fault, RangeServer};

        let dir = std::env::temp_dir().join(format!("halcyon_http_strict_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let body: Vec<u8> = (0..1024u32).map(|i| (i & 0xFF) as u8).collect();
        let ctl = JobCtl::standalone("TestGame", "update", 2);

        // 1) 204 No Content must be rejected by fetch_bytes_into, stream_range_to_file_with_buf,
        // and stream_url_to_file.
        let srv_204 = RangeServer::start_with_faults(
            body.clone(),
            vec![Fault::Status(204), Fault::Status(204), Fault::Status(204)],
        );
        let mut out = Vec::new();
        let err = fetch_bytes_into(&ctl, &srv_204.base_url, None, None, &mut [], &mut out)
            .expect_err("204 must be rejected by fetch_bytes_into");
        assert!(err.contains("HTTP 204"), "{err}");

        let f_path = dir.join("range_204.bin");
        fs::write(&f_path, vec![0u8; 256]).unwrap();
        let file = fs::OpenOptions::new().read(true).write(true).open(&f_path).unwrap();
        let mut buf = vec![0u8; 64];
        let err = stream_range_to_file_with_buf(&ctl, &srv_204.base_url, &file, 0, 127, &mut buf)
            .expect_err("204 must be rejected by stream_range_to_file_with_buf");
        assert!(err.contains("HTTP 204"), "{err}");

        let err = stream_url_to_file(&ctl, &srv_204.base_url, &dir.join("url_204.bin"), Some(1024), &mut buf)
            .expect_err("204 must be rejected by stream_url_to_file");
        assert!(err.contains("HTTP 204"), "{err}");

        // 2) HTTP 206 with mismatched Content-Range start offset must be rejected.
        let srv_cr = RangeServer::start_with_faults(
            body.clone(),
            vec![
                Fault::WrongContentRange(0),
                Fault::WrongContentRange(0),
                Fault::WrongContentRange(0),
            ],
        );
        let err = fetch_bytes_into(&ctl, &srv_cr.base_url, Some((100, 199)), Some(100), &mut [], &mut out)
            .expect_err("mismatched Content-Range must be rejected by fetch_bytes_into");
        assert!(err.contains(RANGE_IGNORED), "{err}");

        let err = stream_range_to_file_with_buf(&ctl, &srv_cr.base_url, &file, 100, 199, &mut buf)
            .expect_err("mismatched Content-Range must be rejected by stream_range_to_file_with_buf");
        assert!(err.contains(RANGE_IGNORED), "{err}");

        // stream_url_to_file resets to 0 on mismatched 206 Content-Range and recovers cleanly on retry.
        let resume_path = dir.join("resume_cr.bin");
        fs::write(&resume_path, &body[..100]).unwrap();
        let ctl_rec = JobCtl::standalone("TestGame", "update", 2);
        let res = stream_url_to_file(&ctl_rec, &srv_cr.base_url, &resume_path, Some(body.len() as u64), &mut buf)
            .expect("stream_url_to_file should reset and recover on retry");
        assert_eq!(res.total_bytes, body.len() as u64);
        assert_eq!(res.resumed_bytes, 0);
        assert_eq!(res.downloaded_bytes, body.len() as u64);
        assert_eq!(fs::read(&resume_path).unwrap(), body);

        drop(file);
        let _ = fs::remove_dir_all(&dir);
    }
}
