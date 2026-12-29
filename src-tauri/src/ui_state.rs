use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use crate::runner::hidden_cmd;
use crate::web_bridge::BRIDGE_ADDR;

pub const DEFAULT_DEBOUNCE_MS: u64 = 300;

pub fn ui_state_path() -> PathBuf {
    crate::api_common::halcyon_data_dir().join("ui_state.json")
}

fn default_true() -> bool {
    true
}

fn default_notification_delivery() -> String {
    "tray".to_string()
}

fn default_bot_update_method() -> String {
    "silent".to_string()
}

fn default_bot_update_mirror() -> String {
    "github".to_string()
}

fn default_stamina_threshold() -> u32 {
    90
}

fn default_endgame_hours() -> u32 {
    24
}

fn default_game_updater_max_threads() -> u8 {
    16
}

fn default_window_size() -> String {
    "default".to_string()
}

fn default_server_region() -> String {
    "Asia".to_string()
}

fn default_enabled_games() -> Vec<String> {
    vec![
        "GenshinImpact".to_string(),
        "StarRail".to_string(),
        "ZenlessZoneZero".to_string(),
        "Endfield".to_string(),
        "Arknights".to_string(),
        "Nikke".to_string(),
        "Morimens".to_string(),
        "WutheringWaves".to_string(),
        "SilverPalace".to_string(),
        "FateGrandOrder".to_string(),
    ]
}

fn default_overview_widgets() -> Vec<OverviewWidgetInstance> {
    vec![
        OverviewWidgetInstance {
            id: "game_genshin".to_string(),
            x: 0,
            y: 0,
            w: 2,
            h: 1,
            config: None,
        },
        OverviewWidgetInstance {
            id: "game_hsr".to_string(),
            x: 2,
            y: 0,
            w: 2,
            h: 1,
            config: None,
        },
        OverviewWidgetInstance {
            id: "game_zzz".to_string(),
            x: 4,
            y: 0,
            w: 2,
            h: 1,
            config: None,
        },
        OverviewWidgetInstance {
            id: "quick_routines".to_string(),
            x: 0,
            y: 1,
            w: 3,
            h: 1,
            config: None,
        },
        OverviewWidgetInstance {
            id: "reset_countdowns".to_string(),
            x: 3,
            y: 1,
            w: 3,
            h: 1,
            config: None,
        },
        OverviewWidgetInstance {
            id: "captures".to_string(),
            x: 0,
            y: 2,
            w: 6,
            h: 1,
            config: None,
        },
        OverviewWidgetInstance {
            id: "recent_runs".to_string(),
            x: 0,
            y: 3,
            w: 6,
            h: 2,
            config: None,
        },
    ]
}

fn default_quick_notes() -> Vec<ChecklistItem> {
    vec![
        ChecklistItem {
            id: "1".to_string(),
            text: "Check weekly bosses before Monday reset".to_string(),
            done: false,
            game: None,
            weekly: Some(true),
        },
        ChecklistItem {
            id: "2".to_string(),
            text: "Spend HoYoLAB overflow resin / battery".to_string(),
            done: false,
            game: None,
            weekly: None,
        },
    ]
}

pub fn default_shortcuts() -> BTreeMap<String, ShortcutBinding> {
    let entries = [
        ("openShortcuts", true, false, false, "/"),
        ("commandPalette", true, false, false, "k"),
        ("toggleNotifications", true, false, false, "q"),
        ("toggleSidebar", true, false, false, "b"),
        ("refreshData", true, false, false, "r"),
        ("goOverview", true, false, false, "h"),
        ("goRoutines", true, true, false, "r"),
        ("goHistory", true, true, false, "h"),
        ("goSettings", true, false, false, ","),
        ("runDefaultRoutine", true, true, false, "enter"),
        ("openFolder", true, true, false, "o"),
    ];
    let mut map = BTreeMap::new();
    for (id, ctrl, shift, alt, key) in entries {
        map.insert(
            id.to_string(),
            ShortcutBinding {
                ctrl,
                shift,
                alt,
                key: key.to_string(),
            },
        );
    }
    map
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum ThemePreference {
    #[default]
    Dark,
    Light,
    System,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(default)]
pub struct OverviewWidgetInstance {
    pub id: String,
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional, type = "Record<string, unknown>"))]
    pub config: Option<serde_json::Value>,
}

impl Default for OverviewWidgetInstance {
    fn default() -> Self {
        Self {
            id: String::new(),
            x: 0,
            y: 0,
            w: 2,
            h: 1,
            config: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(default)]
pub struct ShortcutBinding {
    #[serde(default)]
    pub ctrl: bool,
    #[serde(default)]
    pub shift: bool,
    #[serde(default)]
    pub alt: bool,
    #[serde(default)]
    pub key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(default)]
pub struct ChecklistItem {
    pub id: String,
    pub text: String,
    pub done: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional = nullable))]
    pub game: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional = nullable))]
    pub weekly: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct AppPreferences {
    // Behavior
    #[serde(default = "default_true")]
    pub check_updates_on_launch: bool,
    #[serde(default = "default_true")]
    pub auto_translate_notes: bool,
    #[serde(default)]
    pub auto_claim_daily_checkins: bool,
    #[serde(default = "default_true")]
    pub notify_on_finish: bool,
    #[serde(default = "default_notification_delivery")]
    pub notification_delivery: String,
    #[serde(default = "default_true")]
    pub minimize_to_tray_on_close: bool,
    #[serde(default = "default_true")]
    pub minimize_to_tray_during_run: bool,
    #[serde(default = "default_true")]
    pub hide_bot_windows: bool,
    #[serde(default = "default_true")]
    pub lower_resource_usage_during_run: bool,
    #[serde(default = "default_bot_update_method")]
    pub bot_update_method: String,
    #[serde(default = "default_bot_update_mirror")]
    pub bot_update_mirror: String,
    #[serde(default)]
    pub custom_mirror_url: String,
    #[serde(default = "default_true")]
    pub shortcuts_enabled: bool,

    // Discord Rich Presence & Stamina Alerts
    #[serde(default = "default_true")]
    pub discord_rpc_enabled: bool,
    #[serde(default = "default_true")]
    pub discord_rpc_show_game: bool,
    #[serde(default)]
    pub discord_rpc_show_account_details: bool,
    #[serde(default)]
    pub discord_rpc_show_idle: bool,
    #[serde(default)]
    pub discord_rpc_client_id: String,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub discord_rpc_game_client_ids: BTreeMap<String, String>,
    #[serde(default)]
    pub stamina_alerts_enabled: bool,
    #[serde(default = "default_stamina_threshold")]
    pub stamina_alert_threshold_pct: u32,
    #[serde(default = "default_true")]
    pub stamina_alert_discord: bool,
    #[serde(default)]
    pub endgame_alerts_enabled: bool,
    #[serde(default = "default_endgame_hours")]
    pub endgame_alert_hours: u32,
    #[serde(default = "default_true")]
    pub endgame_alert_discord: bool,

    // Appearance & Window
    #[serde(default = "default_window_size")]
    pub window_size: String,
    #[serde(default)]
    pub show_theme_toggle_in_titlebar: bool,

    // Performance & Visual Effects
    #[serde(default)]
    pub low_performance_mode: bool,
    #[serde(default)]
    pub shimmer_ascii_art: bool,
    #[serde(default = "default_true")]
    pub show_braille_art: bool,
    #[serde(default = "default_true")]
    pub show_dither_textures: bool,
    #[serde(default = "default_true")]
    pub show_matrix_progress_bars: bool,
    #[serde(default = "default_true")]
    pub enable_backdrop_blur: bool,
    #[serde(default = "default_true")]
    pub enable_animations: bool,
    #[serde(default = "default_true")]
    pub high_dpi_canvas: bool,

    // Built-in game updater
    #[serde(default)]
    pub auto_update_games_before_dailies: bool,
    #[serde(default = "default_game_updater_max_threads")]
    pub game_updater_max_threads: u8,
    #[serde(default)]
    pub game_updater_speed_limit_mbps: u32,

    /// Preserves any future or frontend-specific keys losslessly.
    #[serde(flatten, default)]
    pub extra: Map<String, Value>,
}

impl Default for AppPreferences {
    fn default() -> Self {
        Self {
            check_updates_on_launch: true,
            auto_translate_notes: true,
            auto_claim_daily_checkins: false,
            notify_on_finish: true,
            notification_delivery: default_notification_delivery(),
            minimize_to_tray_on_close: true,
            minimize_to_tray_during_run: true,
            hide_bot_windows: true,
            lower_resource_usage_during_run: true,
            bot_update_method: default_bot_update_method(),
            bot_update_mirror: default_bot_update_mirror(),
            custom_mirror_url: String::new(),
            shortcuts_enabled: true,
            discord_rpc_enabled: true,
            discord_rpc_show_game: true,
            discord_rpc_show_account_details: false,
            discord_rpc_show_idle: false,
            discord_rpc_client_id: String::new(),
            discord_rpc_game_client_ids: BTreeMap::new(),
            stamina_alerts_enabled: false,
            stamina_alert_threshold_pct: default_stamina_threshold(),
            stamina_alert_discord: true,
            endgame_alerts_enabled: false,
            endgame_alert_hours: default_endgame_hours(),
            endgame_alert_discord: true,
            window_size: default_window_size(),
            show_theme_toggle_in_titlebar: false,
            low_performance_mode: false,
            shimmer_ascii_art: false,
            show_braille_art: true,
            show_dither_textures: true,
            show_matrix_progress_bars: true,
            enable_backdrop_blur: true,
            enable_animations: true,
            high_dpi_canvas: true,
            auto_update_games_before_dailies: false,
            game_updater_max_threads: default_game_updater_max_threads(),
            game_updater_speed_limit_mbps: 0,
            extra: Map::new(),
        }
    }
}

/// Consolidated UI state persisted to `%APPDATA%\Halcyon\ui_state.json`.
///
/// Every struct level carries `#[serde(default)]` so adding fields in future
/// releases never invalidates or wipes existing user configs.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct UiState {
    #[serde(default)]
    pub onboarded: bool,
    #[serde(default = "default_enabled_games")]
    pub enabled_games: Vec<String>,
    #[serde(default)]
    pub migrated_games: Vec<String>,
    #[serde(default = "default_overview_widgets")]
    pub widgets: Vec<OverviewWidgetInstance>,
    #[serde(default)]
    pub theme: ThemePreference,
    #[serde(default = "default_true")]
    pub sidebar_open: bool,
    #[serde(default)]
    pub status_card_collapsed: bool,
    #[serde(default)]
    pub collapsed_groups: BTreeMap<String, bool>,
    #[serde(default)]
    pub prefs: AppPreferences,
    #[serde(default = "default_shortcuts")]
    pub shortcuts: BTreeMap<String, ShortcutBinding>,
    #[serde(default = "default_server_region")]
    pub server_region: String,
    #[serde(default = "default_quick_notes")]
    pub quick_notes: Vec<ChecklistItem>,
    #[serde(default)]
    pub redeemed_codes: Vec<String>,
    #[serde(default = "default_true")]
    pub bridge_enabled: bool,

    /// Preserves any unknown top-level keys from older/newer UI builds.
    #[serde(flatten, default)]
    pub extra: Map<String, Value>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum GameSelectionChange {
    Migrate { games: Vec<String> },
    SetEnabled { game: String, enabled: bool },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameSelection {
    enabled_games: Vec<String>,
    migrated_games: Vec<String>,
}

fn insert_unique(games: &mut Vec<String>, game: String) {
    if !games.contains(&game) {
        games.push(game);
    }
}

impl Default for UiState {
    fn default() -> Self {
        Self {
            onboarded: false,
            enabled_games: default_enabled_games(),
            migrated_games: Vec::new(),
            widgets: default_overview_widgets(),
            theme: ThemePreference::Dark,
            sidebar_open: true,
            status_card_collapsed: false,
            collapsed_groups: BTreeMap::new(),
            prefs: AppPreferences::default(),
            shortcuts: default_shortcuts(),
            server_region: default_server_region(),
            quick_notes: default_quick_notes(),
            redeemed_codes: Vec::new(),
            bridge_enabled: true,
            extra: Map::new(),
        }
    }
}

fn tmp_path_for(path: &Path) -> PathBuf {
    let mut os = path.as_os_str().to_os_string();
    os.push(".tmp");
    PathBuf::from(os)
}

/// Atomically serialize and persist `UiState` via `<file>.tmp` -> flush + sync -> rename.
pub fn write_ui_state_atomic(path: &Path, state: &UiState) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create Halcyon directory: {e}"))?;
    }
    let text = serde_json::to_string_pretty(state)
        .map_err(|e| format!("Failed to serialize UI state: {e}"))?;

    let tmp_path = tmp_path_for(path);
    {
        let mut file = File::create(&tmp_path)
            .map_err(|e| format!("Failed to create temp ui_state file: {e}"))?;
        file.write_all(text.as_bytes())
            .map_err(|e| format!("Failed to write temp ui_state file: {e}"))?;
        file.flush()
            .map_err(|e| format!("Failed to flush temp ui_state file: {e}"))?;
        let _ = file.sync_all();
    }

    let mut last_err = None;
    for attempt in 0..4 {
        match fs::rename(&tmp_path, path) {
            Ok(()) => return Ok(()),
            Err(e) => {
                last_err = Some(e);
                if attempt < 3 {
                    thread::sleep(Duration::from_millis(12));
                }
            }
        }
    }

    let _ = fs::remove_file(&tmp_path);
    Err(format!(
        "Failed to atomically replace {}: {}",
        path.display(),
        last_err.map(|e| e.to_string()).unwrap_or_default()
    ))
}

/// What is on disk at the `ui_state.json` path.
enum DiskState {
    /// No file, or an empty one (first run).
    Absent,
    /// The file exists but could not be read right now (locked, permissions).
    Unreadable,
    /// The file exists but is not valid UTF-8 JSON for `UiState`.
    Corrupt,
    Parsed(UiState),
}

fn read_ui_state_file(path: &Path) -> DiskState {
    let raw = match fs::read(path) {
        Ok(raw) => raw,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return DiskState::Absent,
        Err(_) => return DiskState::Unreadable,
    };
    let Ok(text) = std::str::from_utf8(&raw) else {
        return DiskState::Corrupt;
    };
    let trimmed = text.trim_start_matches('\u{feff}').trim();
    if trimmed.is_empty() {
        return DiskState::Absent;
    }
    match serde_json::from_str::<UiState>(trimmed) {
        Ok(state) => DiskState::Parsed(state),
        Err(_) => DiskState::Corrupt,
    }
}

/// Move an unparseable `ui_state.json` aside to `ui_state.json.corrupt.<unix_ts>` (copying when
/// the rename is refused) so the user's data survives the fallback to defaults, and repeated
/// launches do not pile up copies of the same file.
fn preserve_corrupt_ui_state(path: &Path) -> Option<PathBuf> {
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let base = {
        let mut os = path.as_os_str().to_os_string();
        os.push(format!(".corrupt.{ts}"));
        PathBuf::from(os)
    };
    let backup = std::iter::once(base.clone())
        .chain((1..100).map(|n| {
            let mut os = base.as_os_str().to_os_string();
            os.push(format!("-{n}"));
            PathBuf::from(os)
        }))
        .find(|p| !p.exists())?;
    let saved = fs::rename(path, &backup).is_ok() || fs::copy(path, &backup).is_ok();
    if saved {
        eprintln!(
            "[ui_state] {} was unreadable; preserved it as {} and started from defaults",
            path.display(),
            backup.display()
        );
        Some(backup)
    } else {
        eprintln!("[ui_state] {} was unreadable and could not be backed up", path.display());
        None
    }
}

fn load_ui_state_from_disk(path: &Path) -> (UiState, bool) {
    match read_ui_state_file(path) {
        DiskState::Parsed(state) => (state, true),
        DiskState::Corrupt => {
            preserve_corrupt_ui_state(path);
            (UiState::default(), false)
        }
        DiskState::Absent | DiskState::Unreadable => (UiState::default(), false),
    }
}

const FLUSH_RETRY_BASE: Duration = Duration::from_millis(500);
const FLUSH_RETRY_MAX: Duration = Duration::from_secs(30);

/// Delay before retrying after `failures` consecutive failed writes: 500 ms, 1 s, 2 s, … ≤ 30 s.
pub fn flush_retry_delay(failures: u32) -> Duration {
    let doublings = failures.saturating_sub(1).min(16);
    FLUSH_RETRY_BASE.saturating_mul(1u32 << doublings).min(FLUSH_RETRY_MAX)
}

struct SharedStoreState {
    current: UiState,
    persisted_on_disk: bool,
    dirty: bool,
    last_mutation: Option<Instant>,
    revision: u64,
    written_revision: u64,
    shutdown: bool,
    /// Consecutive failed writes (disk full, antivirus lock…); drives the retry backoff.
    flush_failures: u32,
    /// The background writer does not retry before this instant after a failed write.
    retry_at: Option<Instant>,
}

impl SharedStoreState {
    /// Record a new in-memory mutation: schedule a debounced save and reset any write backoff.
    fn mark_mutated(&mut self) {
        self.persisted_on_disk = true;
        self.dirty = true;
        self.revision = self.revision.saturating_add(1);
        self.last_mutation = Some(Instant::now());
        self.flush_failures = 0;
        self.retry_at = None;
    }
}

struct SharedChannel {
    path: PathBuf,
    debounce: Duration,
    state: Mutex<SharedStoreState>,
    cv: Condvar,
    write_lock: Mutex<()>,
}

impl SharedChannel {
    fn flush_if_dirty(&self) -> Result<(), String> {
        let target_rev = {
            let guard = self
                .state
                .lock()
                .map_err(|_| "UiStateStore lock poisoned".to_string())?;
            if !guard.dirty && guard.written_revision == guard.revision {
                return Ok(());
            }
            guard.revision
        };

        let _write_guard = self
            .write_lock
            .lock()
            .map_err(|_| "UiStateStore write lock poisoned".to_string())?;

        // Re-check latest state under write_lock so we always write the newest revision.
        let (latest_state, latest_rev) = {
            let guard = self
                .state
                .lock()
                .map_err(|_| "UiStateStore lock poisoned".to_string())?;
            if guard.written_revision >= target_rev && !guard.dirty {
                return Ok(());
            }
            (guard.current.clone(), guard.revision)
        };

        self.persist_locked(&latest_state, latest_rev)
    }

    /// Write `snapshot` (revision `rev`) to disk and record the outcome. The caller must hold
    /// `write_lock` and must not hold `state`. A failure schedules an exponential-backoff retry
    /// so a full disk or a locked file never makes the writer spin.
    fn persist_locked(&self, snapshot: &UiState, rev: u64) -> Result<(), String> {
        let result = write_ui_state_atomic(&self.path, snapshot);
        if let Ok(mut guard) = self.state.lock() {
            match &result {
                Ok(()) => {
                    guard.persisted_on_disk = true;
                    guard.written_revision = guard.written_revision.max(rev);
                    if guard.revision == rev {
                        guard.dirty = false;
                    }
                    guard.flush_failures = 0;
                    guard.retry_at = None;
                }
                Err(_) => {
                    guard.flush_failures = guard.flush_failures.saturating_add(1);
                    guard.retry_at = Some(Instant::now() + flush_retry_delay(guard.flush_failures));
                }
            }
        }
        result
    }
}

struct StoreDropGuard {
    channel: Arc<SharedChannel>,
    worker: Mutex<Option<JoinHandle<()>>>,
}

impl Drop for StoreDropGuard {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.channel.state.lock() {
            guard.shutdown = true;
        }
        self.channel.cv.notify_all();
        if let Ok(mut w) = self.worker.lock() {
            if let Some(handle) = w.take() {
                let _ = handle.join();
            }
        }
    }
}

/// Thread-safe `UiState` store with trailing-edge debounced (~300ms) atomic writes.
#[derive(Clone)]
pub struct UiStateStore {
    guard: Arc<StoreDropGuard>,
}

impl UiStateStore {
    pub fn open_default() -> Self {
        Self::open_with_debounce(ui_state_path(), Duration::from_millis(DEFAULT_DEBOUNCE_MS))
    }

    pub fn open(path: PathBuf) -> Self {
        Self::open_with_debounce(path, Duration::from_millis(DEFAULT_DEBOUNCE_MS))
    }

    pub fn open_with_debounce(path: PathBuf, debounce: Duration) -> Self {
        let (initial, persisted_on_disk) = load_ui_state_from_disk(&path);
        let channel = Arc::new(SharedChannel {
            path,
            debounce,
            state: Mutex::new(SharedStoreState {
                current: initial,
                persisted_on_disk,
                dirty: false,
                last_mutation: None,
                revision: 0,
                written_revision: 0,
                shutdown: false,
                flush_failures: 0,
                retry_at: None,
            }),
            cv: Condvar::new(),
            write_lock: Mutex::new(()),
        });

        let worker_channel = Arc::clone(&channel);
        let worker = thread::Builder::new()
            .name("halcyon-ui-state-writer".to_string())
            .spawn(move || {
                loop {
                    let mut guard = match worker_channel.state.lock() {
                        Ok(g) => g,
                        Err(_) => break,
                    };

                    while !guard.dirty && !guard.shutdown {
                        guard = match worker_channel.cv.wait(guard) {
                            Ok(g) => g,
                            Err(_) => return,
                        };
                    }

                    if guard.shutdown {
                        let needs_flush = guard.dirty;
                        drop(guard);
                        if needs_flush {
                            let _ = worker_channel.flush_if_dirty();
                        }
                        break;
                    }

                    // After a failed write, wait out the backoff instead of retrying in a hot
                    // loop. Shutdown or a new mutation (which clears `retry_at`) wakes us early.
                    if let Some(at) = guard.retry_at {
                        let now = Instant::now();
                        if at > now {
                            if worker_channel.cv.wait_timeout(guard, at - now).is_err() {
                                return;
                            }
                            continue;
                        }
                    }

                    // Trailing-edge debounce: wait until `debounce` has elapsed since last_mutation.
                    let wait_for = guard
                        .last_mutation
                        .map(|t| worker_channel.debounce.saturating_sub(t.elapsed()))
                        .unwrap_or(Duration::ZERO);

                    if !wait_for.is_zero() {
                        let (next_guard, _) = match worker_channel.cv.wait_timeout(guard, wait_for) {
                            Ok(res) => res,
                            Err(_) => return,
                        };
                        guard = next_guard;
                        // Re-check whether a newer mutation pushed back the deadline
                        let remaining = guard
                            .last_mutation
                            .map(|t| worker_channel.debounce.saturating_sub(t.elapsed()))
                            .unwrap_or(Duration::ZERO);
                        if !guard.shutdown && guard.dirty && !remaining.is_zero() {
                            continue;
                        }
                    }

                    drop(guard);
                    let _ = worker_channel.flush_if_dirty();
                }
            })
            .ok();

        Self {
            guard: Arc::new(StoreDropGuard {
                channel,
                worker: Mutex::new(worker),
            }),
        }
    }

    pub fn path(&self) -> &Path {
        &self.guard.channel.path
    }

    /// Return a clone of the current in-memory `UiState`.
    pub fn get(&self) -> UiState {
        self.guard
            .channel
            .state
            .lock()
            .map(|g| g.current.clone())
            .unwrap_or_default()
    }

    /// Return `Value::Null` when no `ui_state.json` exists yet (matching legacy Tauri first-run
    /// behavior so React can migrate its `localStorage`), otherwise serialize the current state.
    pub fn get_json_value(&self) -> Result<Value, String> {
        let (state, persisted) = {
            let guard = self
                .guard
                .channel
                .state
                .lock()
                .map_err(|_| "UiStateStore lock poisoned".to_string())?;
            (guard.current.clone(), guard.persisted_on_disk)
        };
        if !persisted {
            return Ok(Value::Null);
        }
        serde_json::to_value(&state)
            .map_err(|e| format!("Failed to serialize UI state: {e}"))
    }

    /// Mutate the in-memory `UiState` and schedule a debounced atomic write.
    pub fn update<F>(&self, f: F) -> UiState
    where
        F: FnOnce(&mut UiState),
    {
        let next = {
            let Ok(mut guard) = self.guard.channel.state.lock() else {
                return UiState::default();
            };
            f(&mut guard.current);
            guard.mark_mutated();
            guard.current.clone()
        };
        self.guard.channel.cv.notify_all();
        next
    }

    /// Replace the entire `UiState` and schedule a debounced atomic write.
    pub fn set(&self, next: UiState) {
        let mut changed = false;
        if let Ok(mut guard) = self.guard.channel.state.lock() {
            if !guard.persisted_on_disk || guard.current != next {
                guard.current = next;
                guard.mark_mutated();
                changed = true;
            }
        }
        if changed {
            self.guard.channel.cv.notify_all();
        }
    }

    /// Check migration markers and apply only the requested games under the same lock.
    /// A delayed scan or a toggle on another device never replaces the current selection.
    pub fn update_game_selection(&self, change: GameSelectionChange) -> Result<GameSelection, String> {
        let mut guard = self
            .guard
            .channel
            .state
            .lock()
            .map_err(|_| "UiStateStore lock poisoned".to_string())?;
        let mut next = GameSelection {
            enabled_games: guard.current.enabled_games.clone(),
            migrated_games: guard.current.migrated_games.clone(),
        };
        match change {
            GameSelectionChange::Migrate { games } => {
                for game in games {
                    if !crate::game_meta::GAMES.iter().any(|entry| entry.id == game) {
                        return Err("Unknown game in migration".to_string());
                    }
                    if !next.migrated_games.contains(&game) {
                        next.migrated_games.push(game.clone());
                        insert_unique(&mut next.enabled_games, game);
                    }
                }
            }
            GameSelectionChange::SetEnabled { game, enabled } => {
                if !crate::game_meta::GAMES.iter().any(|entry| entry.id == game) {
                    return Err("Unknown game in selection".to_string());
                }
                if enabled {
                    insert_unique(&mut next.enabled_games, game.clone());
                } else {
                    next.enabled_games.retain(|id| id != &game);
                    if next.enabled_games.is_empty() {
                        return Err("Keep at least one game enabled".to_string());
                    }
                }
                insert_unique(&mut next.migrated_games, game);
            }
        }
        if next.enabled_games != guard.current.enabled_games
            || next.migrated_games != guard.current.migrated_games
        {
            guard.current.enabled_games.clone_from(&next.enabled_games);
            guard.current.migrated_games.clone_from(&next.migrated_games);
            guard.mark_mutated();
            self.guard.channel.cv.notify_all();
        }
        Ok(next)
    }

    /// Merge a JSON object patch (e.g. from the Tauri React frontend or web bridge) into
    /// the typed `UiState` without losing fields omitted by the caller, and schedule a save.
    pub fn merge_json_value(&self, patch: Value) -> Result<UiState, String> {
        let (merged, changed) = {
            let mut guard = self
                .guard
                .channel
                .state
                .lock()
                .map_err(|_| "UiStateStore lock poisoned".to_string())?;

            let mut base = serde_json::to_value(&guard.current)
                .map_err(|e| format!("Failed to serialize base UI state: {e}"))?;

            if let (Some(base_obj), Some(patch_obj)) = (base.as_object_mut(), patch.as_object()) {
                // Older paired tabs included the game list in every preference autosave.
                // Explicit onboarding and game-only patches still own their selections.
                let legacy_snapshot = patch_obj.contains_key("prefs")
                    && patch_obj.contains_key("widgets")
                    && !patch_obj.contains_key("onboarded");
                for (k, v) in patch_obj {
                    if legacy_snapshot && k == "enabledGames" {
                        continue;
                    }
                    base_obj.insert(k.clone(), v.clone());
                }
            } else if patch.is_null() {
                return Ok(guard.current.clone());
            } else {
                return Err("UI state payload must be a JSON object".to_string());
            }

            let mut next: UiState = serde_json::from_value(base)
                .map_err(|e| format!("Failed to parse merged UI state: {e}"))?;
            if patch.get("migratedGames").is_some() {
                let incoming = std::mem::replace(
                    &mut next.migrated_games, guard.current.migrated_games.clone(),
                );
                for game in incoming {
                    insert_unique(&mut next.migrated_games, game);
                }
            }

            if guard.persisted_on_disk && next == guard.current {
                (next, false)
            } else {
                guard.current = next.clone();
                guard.mark_mutated();
                (next, true)
            }
        };
        if changed {
            self.guard.channel.cv.notify_all();
        }
        Ok(merged)
    }

    /// Immediately flush any pending debounced write atomically to disk.
    pub fn flush(&self) -> Result<(), String> {
        self.guard.channel.flush_if_dirty()
    }

    /// Re-read `ui_state.json` and adopt it as the in-memory state (e.g. after another writer
    /// replaced the file). Any pending unsaved in-memory change is superseded by the file.
    ///
    /// When the file is missing, unreadable or corrupt, the in-memory state is kept unchanged.
    /// A corrupt file is first preserved as `ui_state.json.corrupt.<unix_ts>` and the in-memory
    /// state is then scheduled for writing so a valid `ui_state.json` reappears. Returns the
    /// resulting in-memory state.
    pub fn reload_from_disk(&self) -> UiState {
        let channel = &self.guard.channel;
        // Hold the write lock so an in-flight flush cannot overwrite the file we adopt.
        let _write_guard = channel.write_lock.lock().unwrap_or_else(|p| p.into_inner());
        let disk = read_ui_state_file(&channel.path);
        let corrupt = matches!(disk, DiskState::Corrupt);
        if corrupt {
            preserve_corrupt_ui_state(&channel.path);
        }
        let Ok(mut guard) = channel.state.lock() else {
            return UiState::default();
        };
        match disk {
            DiskState::Parsed(state) => {
                guard.current = state;
                guard.persisted_on_disk = true;
                guard.revision = guard.revision.saturating_add(1);
                guard.written_revision = guard.revision;
                guard.dirty = false;
                guard.flush_failures = 0;
                guard.retry_at = None;
            }
            // Memory is now the only good copy: queue it for the background writer.
            DiskState::Corrupt => guard.mark_mutated(),
            DiskState::Absent | DiskState::Unreadable => {}
        }
        let current = guard.current.clone();
        drop(guard);
        if corrupt {
            channel.cv.notify_all();
        }
        current
    }

    /// Replace the entire state and write it through to disk synchronously, so memory and
    /// `ui_state.json` agree when this returns `Ok` (used by backup import). On a write error the
    /// new state stays in memory and the background writer keeps retrying with backoff.
    pub fn replace_state(&self, next: UiState) -> Result<UiState, String> {
        let channel = &self.guard.channel;
        let _write_guard = channel
            .write_lock
            .lock()
            .map_err(|_| "UiStateStore write lock poisoned".to_string())?;
        let rev = {
            let mut guard = channel
                .state
                .lock()
                .map_err(|_| "UiStateStore lock poisoned".to_string())?;
            guard.current = next.clone();
            guard.mark_mutated();
            guard.revision
        };
        let result = channel.persist_locked(&next, rev);
        // Wake the writer: after a failure it must schedule the backoff retry.
        channel.cv.notify_all();
        result.map(|()| next)
    }
}

/* ===========================
   REMOTE ACCESS / TAILSCALE
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RemoteAccessStatus {
    #[serde(default = "default_true")]
    pub bridge_enabled: bool,
    pub bridge_running: bool,
    pub bridge_url: String,
    pub tailscale_installed: bool,
    pub tailscale_online: bool,
    pub tailscale_serve_active: bool,
    pub tailscale_dns: Option<String>,
    pub tailscale_ip: Option<String>,
    pub https_url: Option<String>,
    pub http_ip_url: Option<String>,
}

static TAILSCALE_EXE_CACHE: OnceLock<String> = OnceLock::new();

fn find_tailscale_exe() -> Option<String> {
    if let Some(cached) = TAILSCALE_EXE_CACHE.get() {
        return Some(cached.clone());
    }
    let direct = r"C:\Program Files\Tailscale\tailscale.exe";
    if Path::new(direct).exists() {
        let _ = TAILSCALE_EXE_CACHE.set(direct.to_string());
        return Some(direct.to_string());
    }
    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let cand = dir.join("tailscale.exe");
            if cand.is_file() {
                let s = cand.to_string_lossy().to_string();
                let _ = TAILSCALE_EXE_CACHE.set(s.clone());
                return Some(s);
            }
        }
    }
    None
}

pub fn query_remote_access_with_store(store: &UiStateStore) -> RemoteAccessStatus {
    query_remote_access_with_flag(store.get().bridge_enabled)
}

pub fn query_remote_access_sync() -> RemoteAccessStatus {
    query_remote_access_with_flag(true)
}

fn query_remote_access_with_flag(bridge_enabled: bool) -> RemoteAccessStatus {
    let bridge_running = crate::web_bridge::is_bridge_running()
        || BRIDGE_ADDR
            .parse::<std::net::SocketAddr>()
            .ok()
            .and_then(|addr| std::net::TcpStream::connect_timeout(&addr, Duration::from_millis(300)).ok())
            .is_some();
    let bridge_url = format!("http://{BRIDGE_ADDR}");

    let Some(ts_exe) = find_tailscale_exe() else {
        return RemoteAccessStatus {
            bridge_enabled,
            bridge_running,
            bridge_url,
            tailscale_installed: false,
            tailscale_online: false,
            tailscale_serve_active: false,
            tailscale_dns: None,
            tailscale_ip: None,
            https_url: None,
            http_ip_url: None,
        };
    };

    let mut tailscale_online = false;
    let mut tailscale_dns: Option<String> = None;
    let mut tailscale_ip: Option<String> = None;

    if let Ok(out) = hidden_cmd(&ts_exe).args(["status", "--json"]).output() {
        if out.status.success() {
            if let Ok(v) = serde_json::from_slice::<Value>(&out.stdout) {
                tailscale_online = v
                    .get("BackendState")
                    .and_then(|s| s.as_str())
                    .map(|s| s.eq_ignore_ascii_case("Running"))
                    .unwrap_or(false);
                if let Some(dns) = v.pointer("/Self/DNSName").and_then(|s| s.as_str()) {
                    let clean = dns.trim_end_matches('.').to_string();
                    if !clean.is_empty() {
                        tailscale_dns = Some(clean);
                    }
                }
                if let Some(arr) = v.pointer("/Self/TailscaleIPs").and_then(|a| a.as_array()) {
                    for item in arr {
                        if let Some(ip) = item.as_str() {
                            if ip.contains('.') {
                                tailscale_ip = Some(ip.to_string());
                                break;
                            }
                        }
                    }
                }
            }
        }
    }

    let mut tailscale_serve_active = false;
    if let Ok(out) = hidden_cmd(&ts_exe).args(["serve", "status"]).output() {
        if out.status.success() {
            let text = String::from_utf8_lossy(&out.stdout);
            if text.contains("127.0.0.1:1422") || text.contains("localhost:1422") {
                tailscale_serve_active = true;
            }
        }
    }

    let https_url = tailscale_dns.as_ref().map(|d| format!("https://{d}"));
    let http_ip_url = tailscale_ip.as_ref().map(|ip| format!("http://{ip}"));

    RemoteAccessStatus {
        bridge_enabled,
        bridge_running,
        bridge_url,
        tailscale_installed: true,
        tailscale_online,
        tailscale_serve_active,
        tailscale_dns,
        tailscale_ip,
        https_url,
        http_ip_url,
    }
}

fn run_tailscale_serve_toggle(enabled: bool) -> Result<(), String> {
    let ts_exe = find_tailscale_exe()
        .ok_or_else(|| "Tailscale is not installed on this PC.".to_string())?;

    if enabled {
        let https = hidden_cmd(&ts_exe)
            .args([
                "serve",
                "--bg",
                "--https=443",
                &format!("http://{BRIDGE_ADDR}"),
            ])
            .output()
            .map_err(|e| format!("Failed to enable Tailscale Serve: {e}"))?;
        if !https.status.success() {
            let err = String::from_utf8_lossy(&https.stderr).trim().to_string();
            return Err(if err.is_empty() {
                "Tailscale Serve failed to start (check that HTTPS is enabled on your tailnet)."
                    .to_string()
            } else {
                err
            });
        }
        let _ = hidden_cmd(&ts_exe)
            .args([
                "serve",
                "--bg",
                "--http=80",
                &format!("http://{BRIDGE_ADDR}"),
            ])
            .output();
    } else {
        let _ = hidden_cmd(&ts_exe)
            .args(["serve", "--https=443", "off"])
            .output();
        let _ = hidden_cmd(&ts_exe)
            .args(["serve", "--http=80", "off"])
            .output();
    }

    Ok(())
}

/// Best-effort cleanup when the local HTTP bridge is disabled: turns Tailscale Serve off
/// only if Tailscale is installed and currently proxying to port 1422.
pub fn disable_tailscale_serve_if_active() {
    let Some(ts_exe) = find_tailscale_exe() else {
        return;
    };
    let active = hidden_cmd(&ts_exe)
        .args(["serve", "status"])
        .output()
        .ok()
        .filter(|out| out.status.success())
        .map(|out| {
            let text = String::from_utf8_lossy(&out.stdout);
            text.contains("127.0.0.1:1422") || text.contains("localhost:1422")
        })
        .unwrap_or(false);
    if active {
        let _ = hidden_cmd(&ts_exe)
            .args(["serve", "--https=443", "off"])
            .output();
        let _ = hidden_cmd(&ts_exe)
            .args(["serve", "--http=80", "off"])
            .output();
    }
}

pub fn set_tailscale_serve_with_store(
    store: &UiStateStore,
    enabled: bool,
) -> Result<RemoteAccessStatus, String> {
    run_tailscale_serve_toggle(enabled)?;
    Ok(query_remote_access_with_store(store))
}

pub fn set_tailscale_serve_sync(enabled: bool) -> Result<RemoteAccessStatus, String> {
    run_tailscale_serve_toggle(enabled)?;
    Ok(query_remote_access_sync())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn temp_state_path(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_core_test_{}_{}",
            label,
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        dir.join("ui_state.json")
    }

    // The worker doesn't signal write completion. Poll its bookkeeping, not just the
    // path: a previous revision may already exist, and rename precedes the state update.
    fn wait_for_writer(store: &UiStateStore, expected: &str, ready: impl Fn(&SharedStoreState) -> bool) {
        let deadline = Instant::now() + Duration::from_secs(6);
        loop {
            let state = store.guard.channel.state.lock().unwrap();
            if ready(&state) {
                return;
            }
            if Instant::now() >= deadline {
                let details = format!(
                    "written revision {}/{}, dirty={}, failures={}, retry_at={:?}",
                    state.written_revision, state.revision, state.dirty, state.flush_failures, state.retry_at
                );
                drop(state);
                panic!("timed out waiting for {expected} at {}: {details}", store.path().display());
            }
            drop(state);
            thread::sleep(Duration::from_millis(10));
        }
    }

    fn wait_for_atomic_save(store: &UiStateStore, expected: &UiState) {
        wait_for_writer(store, "background save", |s| !s.dirty && s.written_revision == s.revision);
        let path = store.path();
        let on_disk: UiState = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
        assert_eq!(&on_disk, expected);
        assert!(!tmp_path_for(path).exists(), "temp file should be renamed away atomically");
    }

    #[test]
    fn serde_default_backfills_missing_fields_without_wiping_existing() {
        // Minimal partial JSON simulating an older config with missing fields
        let partial = r#"{
            "theme": "light",
            "enabledGames": ["GenshinImpact", "StarRail"],
            "prefs": {
                "lowPerformanceMode": true,
                "futureExperimentalFlag": "keep-me"
            },
            "futureTopLevel": 42
        }"#;

        let parsed: UiState = serde_json::from_str(partial).expect("parses partial UiState");
        assert_eq!(parsed.theme, ThemePreference::Light);
        assert_eq!(parsed.enabled_games, vec!["GenshinImpact", "StarRail"]);
        assert!(parsed.prefs.low_performance_mode);
        // Backfilled defaults
        assert!(parsed.sidebar_open);
        assert!(!parsed.onboarded);
        assert!(parsed.prefs.check_updates_on_launch);
        assert_eq!(parsed.prefs.stamina_alert_threshold_pct, 90);
        assert!(!parsed.widgets.is_empty());
        assert!(parsed.shortcuts.contains_key("commandPalette"));
        // Unknown keys preserved via #[serde(flatten)]
        assert_eq!(parsed.extra.get("futureTopLevel"), Some(&json!(42)));
        assert_eq!(
            parsed.prefs.extra.get("futureExperimentalFlag"),
            Some(&json!("keep-me"))
        );

        let reserialized = serde_json::to_string(&parsed).expect("reserializes");
        let roundtrip: UiState = serde_json::from_str(&reserialized).expect("roundtrip");
        assert_eq!(parsed, roundtrip);
    }

    #[test]
    fn ui_state_store_debounced_atomic_save_and_merge() {
        let path = temp_state_path("ui_state_atomic");
        let debounce = Duration::from_millis(40);
        let store = UiStateStore::open_with_debounce(path.clone(), debounce);

        // Before first write, legacy JSON value is Null
        assert_eq!(store.get_json_value().unwrap(), Value::Null);

        // Rapid burst of updates should coalesce cleanly
        let started = Instant::now();
        store.update(|s| {
            s.onboarded = true;
            s.sidebar_open = false;
        });
        let updated = store.update(|s| {
            s.theme = ThemePreference::System;
            s.prefs.stamina_alerts_enabled = true;
        });
        wait_for_atomic_save(&store, &updated);
        assert!(started.elapsed() >= debounce, "background save skipped the debounce");

        // Merge partial JSON from React without wiping GPUI fields (`onboarded`, `sidebarOpen`)
        let merged = store
            .merge_json_value(json!({
                "theme": "light",
                "collapsedGroups": { "games": true }
            }))
            .expect("merge succeeds");
        wait_for_atomic_save(&store, &merged);

        // Reload in a brand-new store and confirm everything survived
        let reloaded = UiStateStore::open(path.clone());
        let state = reloaded.get();
        assert!(state.onboarded);
        assert!(!state.sidebar_open);
        assert_eq!(state.theme, ThemePreference::Light);
        assert_eq!(state.collapsed_groups.get("games"), Some(&true));
        assert!(state.prefs.stamina_alerts_enabled);

        if let Some(parent) = path.parent() {
            let _ = fs::remove_dir_all(parent);
        }
    }

    #[test]
    fn overview_widget_config_is_backwards_compatible_and_roundtrips() {
        let legacy_json = r#"{"id":"game_genshin","x":0,"y":0,"w":2,"h":1}"#;
        let legacy: OverviewWidgetInstance =
            serde_json::from_str(legacy_json).expect("parses legacy widget without config");
        assert_eq!(legacy.config, None);
        let serialized_legacy = serde_json::to_string(&legacy).expect("serializes legacy widget");
        assert!(
            !serialized_legacy.contains("config"),
            "None config should be omitted on serialization"
        );

        let configured = OverviewWidgetInstance {
            id: "playtime".to_string(),
            x: 0,
            y: 1,
            w: 3,
            h: 1,
            config: Some(json!({ "range": "7d", "compact": true })),
        };
        let encoded = serde_json::to_string(&configured).expect("serializes configured widget");
        let decoded: OverviewWidgetInstance =
            serde_json::from_str(&encoded).expect("deserializes configured widget");
        assert_eq!(configured, decoded);
    }

    #[test]
    fn noop_ui_state_save_skips_redundant_disk_write() {
        let path = temp_state_path("noop_skip");
        let store = UiStateStore::open_with_debounce(path.clone(), Duration::from_millis(40));

        store
            .merge_json_value(json!({ "onboarded": true, "theme": "dark" }))
            .expect("initial save");
        store.flush().expect("flush initial save");

        let rev_after_flush = store.guard.channel.state.lock().unwrap().revision;
        // Identical merge and identical set must not dirty the store or increment revision.
        store
            .merge_json_value(json!({ "onboarded": true, "theme": "dark" }))
            .expect("noop merge");
        store.set(store.get());

        let state_guard = store.guard.channel.state.lock().unwrap();
        assert_eq!(state_guard.revision, rev_after_flush);
        assert!(!state_guard.dirty);
        drop(state_guard);
        drop(store);

        if let Some(parent) = path.parent() {
            let _ = fs::remove_dir_all(parent);
        }
    }

    fn corrupt_backups(path: &Path) -> Vec<PathBuf> {
        let name = path.file_name().unwrap().to_string_lossy().to_string();
        let mut v: Vec<PathBuf> = fs::read_dir(path.parent().unwrap())
            .unwrap()
            .filter_map(|e| e.ok().map(|e| e.path()))
            .filter(|p| {
                p.file_name()
                    .map(|n| n.to_string_lossy().starts_with(&format!("{name}.corrupt.")))
                    .unwrap_or(false)
            })
            .collect();
        v.sort();
        v
    }

    #[test]
    fn corrupt_ui_state_is_preserved_before_falling_back_to_defaults() {
        let path = temp_state_path("corrupt_backup");
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        let garbage = b"{\"theme\": \"light\", \"enabledGames\": [truncated";
        fs::write(&path, garbage).unwrap();

        let store = UiStateStore::open_with_debounce(path.clone(), Duration::from_millis(20));
        assert_eq!(store.get(), UiState::default());
        assert_eq!(store.get_json_value().unwrap(), Value::Null, "treated as first run");
        let backups = corrupt_backups(&path);
        assert_eq!(backups.len(), 1, "exactly one backup: {backups:?}");
        assert_eq!(fs::read(&backups[0]).unwrap(), garbage, "original bytes preserved");
        assert!(!path.exists(), "corrupt file moved aside, not re-backed-up on every launch");
        drop(store);

        // Invalid UTF-8 is corrupt too; an empty file is just a first run (no backup).
        fs::write(&path, [0xFFu8, 0xFE, 0x00, 0x7B]).unwrap();
        drop(UiStateStore::open_with_debounce(path.clone(), Duration::from_millis(20)));
        assert_eq!(corrupt_backups(&path).len(), 2);
        fs::write(&path, b"  \n").unwrap();
        drop(UiStateStore::open_with_debounce(path.clone(), Duration::from_millis(20)));
        assert_eq!(corrupt_backups(&path).len(), 2);
        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn reload_from_disk_adopts_external_writes_and_keeps_memory_otherwise() {
        let path = temp_state_path("reload");
        let store = UiStateStore::open_with_debounce(path.clone(), Duration::from_millis(20));
        store.update(|s| s.onboarded = true);
        store.flush().unwrap();

        // Another writer (e.g. a backup import) replaces the file.
        let mut external = store.get();
        external.theme = ThemePreference::Light;
        external.redeemed_codes = vec!["RESTORED".to_string()];
        write_ui_state_atomic(&path, &external).unwrap();
        let reloaded = store.reload_from_disk();
        assert_eq!(reloaded, external);
        assert_eq!(store.get(), external);
        assert!(!store.guard.channel.state.lock().unwrap().dirty, "memory now matches disk");

        // A later debounced save must not resurrect the pre-reload state.
        store.update(|s| s.sidebar_open = false);
        store.flush().unwrap();
        let on_disk: UiState = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(on_disk.theme, ThemePreference::Light);
        assert!(!on_disk.sidebar_open);

        // Corrupt file: preserved aside, memory kept and written back as a valid file.
        let before = store.get();
        fs::write(&path, b"not json").unwrap();
        assert_eq!(store.reload_from_disk(), before);
        assert_eq!(corrupt_backups(&path).len(), 1);
        store.flush().unwrap();
        let rewritten: UiState = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(rewritten, before, "a valid ui_state.json reappears after a corrupt reload");
        // Missing file: memory kept.
        fs::remove_file(&path).unwrap();
        assert_eq!(store.reload_from_disk(), before);
        drop(store);
        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn replace_state_writes_through_synchronously() {
        let path = temp_state_path("replace");
        // Long debounce: only the synchronous write-through can have produced the file.
        let store = UiStateStore::open_with_debounce(path.clone(), Duration::from_secs(30));
        let mut next = UiState::default();
        next.onboarded = true;
        next.theme = ThemePreference::Light;
        next.redeemed_codes = vec!["FROMBACKUP".to_string()];
        let applied = store.replace_state(next.clone()).expect("write-through succeeds");
        assert_eq!(applied, next);
        assert_eq!(store.get(), next);
        let on_disk: UiState = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(on_disk, next);
        let guard = store.guard.channel.state.lock().unwrap();
        assert!(!guard.dirty);
        assert_eq!(guard.written_revision, guard.revision);
        drop(guard);
        drop(store);
        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn failed_writes_back_off_instead_of_spinning_and_recover() {
        assert_eq!(flush_retry_delay(1), Duration::from_millis(500));
        assert_eq!(flush_retry_delay(2), Duration::from_secs(1));
        assert_eq!(flush_retry_delay(3), Duration::from_secs(2));
        assert_eq!(flush_retry_delay(7), Duration::from_secs(30));
        assert_eq!(flush_retry_delay(u32::MAX), Duration::from_secs(30));

        // A regular file where the parent directory should be makes every write fail fast.
        let root = temp_state_path("backoff").parent().unwrap().to_path_buf();
        fs::create_dir_all(&root).unwrap();
        let blocker = root.join("blocked");
        fs::write(&blocker, b"file, not a directory").unwrap();
        let path = blocker.join("ui_state.json");
        let store = UiStateStore::open_with_debounce(path, Duration::from_millis(10));
        let wait_for_backoff = || {
            wait_for_writer(&store, "failed write with a scheduled retry", |s| {
                s.flush_failures > 0 && s.retry_at.is_some()
            });
        };
        store.update(|s| s.onboarded = true);
        wait_for_backoff();

        // Keep another failed write from racing the check that mutation resets backoff.
        let earliest_retry = Instant::now() + flush_retry_delay(1);
        let updated = {
            let _writer = store.guard.channel.write_lock.lock().unwrap();
            let next = store.update(|s| s.sidebar_open = false);
            let g = store.guard.channel.state.lock().unwrap();
            assert_eq!((g.flush_failures, g.retry_at), (0, None));
            next
        };

        // Let the new revision fail too. Clearing the blocker must not trigger an
        // immediate write: the worker should honor its retry deadline without spinning.
        wait_for_backoff();
        let retry_at = store.guard.channel.state.lock().unwrap().retry_at.unwrap();
        assert!(retry_at >= earliest_retry, "worker scheduled a retry without backoff");
        fs::remove_file(&blocker).unwrap();
        fs::create_dir_all(&blocker).unwrap();
        wait_for_atomic_save(&store, &updated);
        assert!(Instant::now() >= retry_at, "worker retried before the backoff elapsed");
        assert!(updated.onboarded && !updated.sidebar_open);
        let g = store.guard.channel.state.lock().unwrap();
        assert_eq!((g.flush_failures, g.dirty, g.retry_at), (0, false, None));
        drop(g);
        drop(store);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn bridge_enabled_defaults_true_and_survives_partial_merges() {
        let legacy: UiState = serde_json::from_str(r#"{"theme":"dark"}"#).expect("legacy parses");
        assert!(legacy.bridge_enabled, "existing configs default bridge_enabled to true");

        let path = temp_state_path("bridge_enabled");
        let store = UiStateStore::open_with_debounce(path.clone(), Duration::from_millis(20));
        assert!(store.get().bridge_enabled);

        store.update(|s| s.bridge_enabled = false);
        store.flush().expect("flush succeeds");

        // Frontend prefs patches must not reset top-level bridge_enabled.
        store
            .merge_json_value(json!({ "prefs": { "lowPerformanceMode": true } }))
            .expect("merge prefs succeeds");
        store.flush().expect("flush after merge succeeds");

        let reloaded = UiStateStore::open(path.clone());
        assert!(!reloaded.get().bridge_enabled);
        assert!(reloaded.get().prefs.low_performance_mode);

        drop(reloaded);
        drop(store);
        if let Some(parent) = path.parent() {
            let _ = fs::remove_dir_all(parent);
        }
    }

    #[test]
    fn migrated_games_union_is_monotonic_even_for_stale_or_empty_arrays() {
        let path = temp_state_path("marker_union");
        let store = UiStateStore::open(path.clone());
        for markers in [
            json!(["SilverPalace"]),
            json!(["FateGrandOrder", "FateGrandOrder"]),
            json!([]),
            json!(["SilverPalace"]),
        ] {
            store.merge_json_value(json!({ "migratedGames": markers })).unwrap();
        }
        assert_eq!(store.get().migrated_games, ["SilverPalace", "FateGrandOrder"]);
        drop(store);
        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn silver_palace_migration_and_stale_preference_saves_respect_desktop_opt_out() {
        let path = temp_state_path("paired_opt_out");
        let desktop = UiStateStore::open(path.clone());
        let paired = desktop.clone();
        let migrate = || GameSelectionChange::Migrate { games: vec!["SilverPalace".into()] };
        desktop.merge_json_value(json!({ "enabledGames": ["StarRail"] })).unwrap();
        let first = desktop.update_game_selection(migrate()).unwrap();
        assert_eq!(first.enabled_games, ["StarRail", "SilverPalace"]);
        assert_eq!(first.migrated_games, ["SilverPalace"]);
        desktop.update_game_selection(GameSelectionChange::SetEnabled {
            game: "SilverPalace".into(), enabled: false,
        }).unwrap();

        // A second client can finish a scan that started before the desktop migration.
        let late = paired.update_game_selection(migrate()).unwrap();
        assert_eq!(late.enabled_games, ["StarRail"]);
        assert_eq!(late.migrated_games, ["SilverPalace"]);
        for patch in [
            json!({ "theme": "light" }),
            json!({ "collapsedGroups": { "games": true } }),
            json!({ "quickNotes": [] }),
            json!({ "prefs": {}, "widgets": [], "enabledGames": first.enabled_games, "migratedGames": [] }),
        ] {
            let state = paired.merge_json_value(patch).unwrap();
            assert_eq!(state.enabled_games, ["StarRail"]);
            assert_eq!(state.migrated_games, ["SilverPalace"]);
        }
        let changed = paired.update_game_selection(GameSelectionChange::SetEnabled {
            game: "GenshinImpact".into(), enabled: true,
        }).unwrap();
        assert_eq!(changed.enabled_games, ["StarRail", "GenshinImpact"]);
        desktop.flush().unwrap();
        let saved: UiState = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        assert_eq!(saved.enabled_games, changed.enabled_games);
        assert_eq!(saved.migrated_games, changed.migrated_games);
        assert_eq!(saved.theme, ThemePreference::Light);
        assert!(saved.collapsed_groups["games"]);
        assert!(saved.quick_notes.is_empty());
        drop(paired);
        drop(desktop);
        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn migrated_games_defaults_empty_roundtrips_and_survives_partial_merges() {
        // Older ui_state.json without migratedGames must default to empty.
        let legacy: UiState = serde_json::from_str(r#"{"theme":"dark","enabledGames":["GenshinImpact"]}"#)
            .expect("legacy ui_state parses");
        assert!(
            legacy.migrated_games.is_empty(),
            "missing migratedGames should default to empty"
        );

        let path = temp_state_path("migrated_games");
        let store = UiStateStore::open_with_debounce(path.clone(), Duration::from_millis(20));
        assert!(store.get().migrated_games.is_empty());

        // Set migratedGames via camelCase JSON merge and verify serialized key name.
        store
            .merge_json_value(json!({
                "enabledGames": ["GenshinImpact"],
                "migratedGames": ["SilverPalace", "FateGrandOrder"]
            }))
            .expect("merge migratedGames succeeds");
        store.flush().expect("flush succeeds");

        let raw = fs::read_to_string(&path).expect("read ui_state.json");
        let json_val: Value = serde_json::from_str(&raw).expect("valid json");
        assert_eq!(
            json_val.get("migratedGames"),
            Some(&json!(["SilverPalace", "FateGrandOrder"]))
        );

        // Partial merge omitting migratedGames must preserve existing markers.
        store
            .merge_json_value(json!({ "theme": "light" }))
            .expect("partial merge succeeds");
        store.flush().expect("flush after partial merge succeeds");

        let reloaded = UiStateStore::open(path.clone());
        assert_eq!(
            reloaded.get().migrated_games,
            vec!["SilverPalace".to_string(), "FateGrandOrder".to_string()]
        );
        assert_eq!(reloaded.get().theme, ThemePreference::Light);

        drop(reloaded);
        drop(store);
        if let Some(parent) = path.parent() {
            let _ = fs::remove_dir_all(parent);
        }
    }
}

#[cfg(test)]
mod ts_bindings_codegen {
    use std::collections::BTreeMap;
    use std::path::PathBuf;
    use ts_rs::TS;

    fn register<T: TS>(out: &mut BTreeMap<String, String>) {
        let name = T::name();
        let decl: String = T::decl()
            .replace("\r\n", "\n")
            .lines()
            .map(str::trim_end)
            .collect::<Vec<_>>()
            .join("\n")
            .trim()
            .to_string();
        let exported = if decl.starts_with("export ") {
            decl
        } else {
            format!("export {decl}")
        };
        let prev = out.insert(name.clone(), exported);
        assert!(prev.is_none(), "duplicate ts-rs export name: {name}");
    }

    pub(crate) fn render_ipc_types_ts() -> String {
        let mut decls: BTreeMap<String, String> = BTreeMap::new();

        // ui_state.rs
        register::<crate::ui_state::ThemePreference>(&mut decls);
        register::<crate::ui_state::OverviewWidgetInstance>(&mut decls);
        register::<crate::ui_state::ShortcutBinding>(&mut decls);
        register::<crate::ui_state::ChecklistItem>(&mut decls);
        register::<crate::ui_state::RemoteAccessStatus>(&mut decls);

        // discord_webhook.rs
        register::<crate::discord_webhook::WebhookConfig>(&mut decls);
        register::<crate::discord_webhook::StaminaDigestEntry>(&mut decls);

        // game_tracker.rs
        register::<crate::game_tracker::DailyPlaytime>(&mut decls);
        register::<crate::game_tracker::GameRuntimeEntry>(&mut decls);
        register::<crate::game_tracker::GameRuntimeSnapshot>(&mut decls);

        // pity_tracker.rs
        register::<crate::pity_tracker::PullRecord>(&mut decls);
        register::<crate::pity_tracker::FiveStarEntry>(&mut decls);
        register::<crate::pity_tracker::BannerPitySummary>(&mut decls);
        register::<crate::pity_tracker::GamePitySummary>(&mut decls);

        // routines.rs
        register::<crate::routines::RoutinePosition>(&mut decls);
        register::<crate::routines::RoutineNode>(&mut decls);
        register::<crate::routines::RoutineEdge>(&mut decls);
        register::<crate::routines::RoutineDocument>(&mut decls);
        register::<crate::routines::NodeStateEvent>(&mut decls);
        register::<crate::routines::RoutineStateEvent>(&mut decls);
        register::<crate::routines::PowerCountdownEvent>(&mut decls);
        register::<crate::routines::OverrideRecoveryReport>(&mut decls);
        register::<crate::routines::RoutineScheduleStatus>(&mut decls);
        register::<crate::routines::ActiveRoutineRun>(&mut decls);
        register::<crate::routines::DryRunNodeResult>(&mut decls);
        register::<crate::routines::RoutineDryRunResult>(&mut decls);

        // runner.rs
        register::<crate::runner::ActiveRun>(&mut decls);
        register::<crate::runner::GameProbe>(&mut decls);
        register::<crate::runner::EnvironmentScan>(&mut decls);
        register::<crate::runner::GameRunResult>(&mut decls);
        register::<crate::runner::RunRecord>(&mut decls);
        register::<crate::runner::RunHistoryResponse>(&mut decls);
        register::<crate::runner::RunnerLogEvent>(&mut decls);
        register::<crate::runner::RunnerStateEvent>(&mut decls);
        register::<crate::runner::ScheduleInfo>(&mut decls);
        register::<crate::runner::LogFileContent>(&mut decls);
        register::<crate::runner::LogSession>(&mut decls);
        register::<crate::runner::ScreenshotEntry>(&mut decls);
        register::<crate::runner::BotUpdateInfo>(&mut decls);
        register::<crate::runner::HalcyonUpdateInfo>(&mut decls);

        // setup_manager.rs
        register::<crate::setup_manager::GamePathOverride>(&mut decls);
        register::<crate::setup_manager::PathsConfig>(&mut decls);
        register::<crate::setup_manager::DependencyItem>(&mut decls);
        register::<crate::setup_manager::SystemSetupReport>(&mut decls);
        register::<crate::setup_manager::BackupExportFileResult>(&mut decls);
        register::<crate::setup_manager::BackupImportResult>(&mut decls);

        // bot_config.rs
        register::<crate::bot_config::BetterGiAvatarInfo>(&mut decls);
        register::<crate::bot_config::BetterGiCombatStrategy>(&mut decls);
        register::<crate::bot_config::BetterGiOneDragonTask>(&mut decls);
        register::<crate::bot_config::BetterGiSettings>(&mut decls);
        register::<crate::bot_config::BetterGiStrategySummary>(&mut decls);
        register::<crate::bot_config::March7thSettings>(&mut decls);
        register::<crate::bot_config::OneDragonAppToggle>(&mut decls);
        register::<crate::bot_config::OneDragonSettings>(&mut decls);
        register::<crate::bot_config::MaaEndSettings>(&mut decls);
        register::<crate::bot_config::MaaSettings>(&mut decls);
        register::<crate::bot_config::NkasSettings>(&mut decls);
        register::<crate::bot_config::MaaFgoSettings>(&mut decls);
        register::<crate::bot_config::FgoPlanSlot>(&mut decls);
        register::<crate::bot_config::FgoPlanStep>(&mut decls);
        register::<crate::bot_config::FgoPlanTurn>(&mut decls);
        register::<crate::bot_config::FgoBattlePlan>(&mut decls);
        register::<crate::bot_config::FgoBattlePlanSummary>(&mut decls);
        register::<crate::bot_config::AutostartStatus>(&mut decls);

        let mut out = String::new();
        out.push_str(
            "// Auto-generated by `HALCYON_UPDATE_TS_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml --lib ts_bindings` — DO NOT EDIT.\n",
        );
        out.push_str(
            "// Source of truth: Rust IPC DTOs annotated with `#[cfg_attr(test, derive(ts_rs::TS))]`.\n\n",
        );
        out.push_str("import type { GameId } from \"../utils\";\n\n");
        out.push_str(
            "export type RoutineNodeType = \"trigger\" | \"condition\" | \"game\" | \"action\";\n\n",
        );
        out.push_str(
            "export type RoutineNodeStatus =\n  | \"pending\"\n  | \"running\"\n  | \"success\"\n  | \"failed\"\n  | \"skipped\";\n",
        );

        for decl in decls.values() {
            out.push('\n');
            out.push_str(decl);
            out.push('\n');
        }

        out
    }

    #[test]
    fn ts_bindings_match_rust_dtos() {
        let rendered = render_ipc_types_ts();
        assert!(
            !rendered.contains("bigint"),
            "generated TypeScript bindings must never emit `bigint`; annotate u64/i64/usize/isize fields with `#[cfg_attr(test, ts(type = \"number\"))]`"
        );
        assert!(
            !rendered.contains('\r'),
            "generated TypeScript bindings must use LF newlines"
        );

        let target = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("src")
            .join("lib")
            .join("generated")
            .join("ipc_types.ts");

        if std::env::var("HALCYON_UPDATE_TS_BINDINGS").as_deref() == Ok("1") {
            if let Some(parent) = target.parent() {
                std::fs::create_dir_all(parent)
                    .expect("failed to create src/lib/generated directory");
            }
            crate::http_client::atomic_write(&target, rendered.as_bytes())
                .expect("failed to write src/lib/generated/ipc_types.ts");
            return;
        }

        let on_disk = std::fs::read_to_string(&target).unwrap_or_else(|e| {
            panic!(
                "missing {}: {e}\nRun HALCYON_UPDATE_TS_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml --lib ts_bindings",
                target.display()
            )
        });

        let on_disk_normalized = on_disk.replace("\r\n", "\n");
        let rendered_normalized = rendered.replace("\r\n", "\n");

        assert_eq!(
            on_disk_normalized,
            rendered_normalized,
            "src/lib/generated/ipc_types.ts has drifted from the Rust IPC DTOs.\nRegenerate with: HALCYON_UPDATE_TS_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml --lib ts_bindings"
        );
    }
}
