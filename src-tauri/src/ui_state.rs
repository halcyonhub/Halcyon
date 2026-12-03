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
    let base = std::env::var("APPDATA").unwrap_or_else(|_| r"C:\Automation".to_string());
    PathBuf::from(base).join("Halcyon").join("ui_state.json")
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
#[serde(rename_all = "lowercase")]
pub enum ThemePreference {
    #[default]
    Dark,
    Light,
    System,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct OverviewWidgetInstance {
    pub id: String,
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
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
#[serde(default)]
pub struct ChecklistItem {
    pub id: String,
    pub text: String,
    pub done: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub game: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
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

    /// Preserves any unknown top-level keys from older/newer UI builds.
    #[serde(flatten, default)]
    pub extra: Map<String, Value>,
}

impl Default for UiState {
    fn default() -> Self {
        Self {
            onboarded: false,
            enabled_games: default_enabled_games(),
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

fn load_ui_state_from_disk(path: &Path) -> (UiState, bool) {
    let Ok(raw) = fs::read_to_string(path) else {
        return (UiState::default(), false);
    };
    let trimmed = raw.trim_start_matches('\u{feff}').trim();
    if trimmed.is_empty() {
        return (UiState::default(), false);
    }
    match serde_json::from_str::<UiState>(trimmed) {
        Ok(state) => (state, true),
        Err(_) => (UiState::default(), false),
    }
}

struct SharedStoreState {
    current: UiState,
    persisted_on_disk: bool,
    dirty: bool,
    last_mutation: Option<Instant>,
    revision: u64,
    written_revision: u64,
    shutdown: bool,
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

        write_ui_state_atomic(&self.path, &latest_state)?;

        if let Ok(mut guard) = self.state.lock() {
            guard.persisted_on_disk = true;
            if guard.revision == latest_rev {
                guard.dirty = false;
                guard.written_revision = latest_rev;
            } else {
                guard.written_revision = latest_rev;
            }
        }
        Ok(())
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
            guard.persisted_on_disk = true;
            guard.dirty = true;
            guard.revision = guard.revision.saturating_add(1);
            guard.last_mutation = Some(Instant::now());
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
                guard.persisted_on_disk = true;
                guard.dirty = true;
                guard.revision = guard.revision.saturating_add(1);
                guard.last_mutation = Some(Instant::now());
                changed = true;
            }
        }
        if changed {
            self.guard.channel.cv.notify_all();
        }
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
                for (k, v) in patch_obj {
                    base_obj.insert(k.clone(), v.clone());
                }
            } else if patch.is_null() {
                return Ok(guard.current.clone());
            } else {
                return Err("UI state payload must be a JSON object".to_string());
            }

            let next: UiState = serde_json::from_value(base)
                .map_err(|e| format!("Failed to parse merged UI state: {e}"))?;

            if guard.persisted_on_disk && next == guard.current {
                (next, false)
            } else {
                guard.current = next.clone();
                guard.persisted_on_disk = true;
                guard.dirty = true;
                guard.revision = guard.revision.saturating_add(1);
                guard.last_mutation = Some(Instant::now());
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
}

/* ===========================
   REMOTE ACCESS / TAILSCALE
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteAccessStatus {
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

pub fn query_remote_access_sync() -> RemoteAccessStatus {
    let bridge_running = BRIDGE_ADDR
        .parse::<std::net::SocketAddr>()
        .ok()
        .and_then(|addr| std::net::TcpStream::connect_timeout(&addr, Duration::from_millis(300)).ok())
        .is_some();
    let bridge_url = format!("http://{BRIDGE_ADDR}");

    let Some(ts_exe) = find_tailscale_exe() else {
        return RemoteAccessStatus {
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

pub fn set_tailscale_serve_sync(enabled: bool) -> Result<RemoteAccessStatus, String> {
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
        let store = UiStateStore::open_with_debounce(path.clone(), Duration::from_millis(40));

        // Before first write, legacy JSON value is Null
        assert_eq!(store.get_json_value().unwrap(), Value::Null);

        // Rapid burst of updates should coalesce cleanly
        store.update(|s| {
            s.onboarded = true;
            s.sidebar_open = false;
        });
        store.update(|s| {
            s.theme = ThemePreference::System;
            s.prefs.stamina_alerts_enabled = true;
        });

        // Wait past debounce window and verify atomic write occurred with no lingering .tmp file
        thread::sleep(Duration::from_millis(120));
        assert!(path.exists(), "ui_state.json should be written after debounce");
        assert!(
            !tmp_path_for(&path).exists(),
            "temp file should be renamed away atomically"
        );

        // Merge partial JSON from React without wiping GPUI fields (`onboarded`, `sidebarOpen`)
        store
            .merge_json_value(json!({
                "theme": "light",
                "collapsedGroups": { "games": true }
            }))
            .expect("merge succeeds");
        store.flush().expect("flush succeeds");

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
}
