use std::fmt;
use std::path::PathBuf;
use std::sync::Arc;

use crate::discord_rpc::DiscordRpcState;
use crate::events::EventSink;
use crate::game_tracker::GameTrackerState;
use crate::routines::{recover_on_startup, RoutineState};
use crate::runner::RunnerState;
use crate::ui_state::UiStateStore;

pub const DEFAULT_MUTEX_NAME: &str = r"Local\HalcyonDesktopSingleInstance";
pub const DEFAULT_WAKE_EVENT_NAME: &str = r"Local\HalcyonDesktopWakeEvent";
pub const AUTOMATION_RUN_MUTEX_NAME: &str = r"Local\HalcyonAutomationRunMutex";

/* ===========================
   CLI PARSING
=========================== */

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StartupMode {
    /// Normal interactive desktop launch (enforces single-instance mutex).
    Gui,
    /// Standalone headless HTTP/SSE bridge (`--headless-bridge`). Bypasses single-instance lock.
    HeadlessBridge,
    /// CLI / Task Scheduler routine trigger (`--run-routine <id>`). Bypasses single-instance lock.
    RunRoutine(String),
    /// Interactive or quiet uninstall (`--uninstall [--quiet]`). Bypasses single-instance lock.
    Uninstall { quiet: bool },
    /// Headless in-place self-update (`--update-target <exe_path> [--wait-pid <pid>]`).
    SelfUpdate {
        target_exe: String,
        wait_pid: Option<u32>,
    },
    /// Headless native game update (`--update-game <GameId|All>`). Bypasses single-instance lock.
    UpdateGame(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CliOptions {
    pub mode: StartupMode,
    pub headless_bridge: bool,
    pub run_routine_id: Option<String>,
    pub force_install_ui: bool,
    pub uninstall: bool,
    pub quiet: bool,
    pub update_target: Option<String>,
    pub wait_pid: Option<u32>,
    pub post_install_wait_pid: Option<u32>,
    pub update_game: Option<String>,
    pub no_auto_elevate: bool,
    pub start_minimized: bool,
}

impl CliOptions {
    /// Parse CLI options from `std::env::args()`. Call BEFORE any GUI initialization.
    pub fn parse_env() -> Self {
        Self::parse_args(std::env::args())
    }

    /// Parse CLI options from an arbitrary argument iterator (skipping argv[0] safely if present).
    pub fn parse_args<I, S>(args: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        let items: Vec<String> = args.into_iter().map(|s| s.as_ref().to_string()).collect();
        let mut headless_bridge = false;
        let mut run_routine_id: Option<String> = None;
        let mut force_install_ui = false;
        let mut uninstall = false;
        let mut quiet = false;
        let mut update_target: Option<String> = None;
        let mut wait_pid: Option<u32> = None;
        let mut post_install_wait_pid: Option<u32> = None;
        let mut update_game: Option<String> = None;
        let mut no_auto_elevate = false;
        let mut start_minimized = false;

        let mut i = 0;
        while i < items.len() {
            let a = items[i].as_str();
            if a == "--headless-bridge" {
                headless_bridge = true;
            } else if a == "--minimized" || a == "--start-minimized" || a == "--tray" {
                start_minimized = true;
            } else if a == "--install" || a == "--setup" {
                force_install_ui = true;
            } else if a == "--no-auto-elevate" {
                no_auto_elevate = true;
            } else if a == "--uninstall" {
                uninstall = true;
            } else if a == "--quiet" || a == "/S" || a == "/s" {
                quiet = true;
            } else if a == "--update-target" && i + 1 < items.len() {
                let val = items[i + 1].trim();
                if !val.is_empty() {
                    update_target = Some(val.to_string());
                }
                i += 1;
            } else if let Some(val) = a.strip_prefix("--update-target=") {
                let trimmed = val.trim();
                if !trimmed.is_empty() {
                    update_target = Some(trimmed.to_string());
                }
            } else if a == "--wait-pid" && i + 1 < items.len() {
                if let Ok(pid) = items[i + 1].trim().parse::<u32>() {
                    wait_pid = Some(pid);
                }
                i += 1;
            } else if let Some(val) = a.strip_prefix("--wait-pid=") {
                if let Ok(pid) = val.trim().parse::<u32>() {
                    wait_pid = Some(pid);
                }
            } else if a == "--post-install-wait" && i + 1 < items.len() {
                if let Ok(pid) = items[i + 1].trim().parse::<u32>() {
                    post_install_wait_pid = Some(pid);
                }
                i += 1;
            } else if let Some(val) = a.strip_prefix("--post-install-wait=") {
                if let Ok(pid) = val.trim().parse::<u32>() {
                    post_install_wait_pid = Some(pid);
                }
            } else if a == "--update-game" && i + 1 < items.len() {
                let val = items[i + 1].trim();
                if !val.is_empty() {
                    update_game = Some(val.to_string());
                }
                i += 1;
            } else if let Some(val) = a.strip_prefix("--update-game=") {
                let trimmed = val.trim();
                if !trimmed.is_empty() {
                    update_game = Some(trimmed.to_string());
                }
            } else if (a == "--run-routine" || a == "--routine") && i + 1 < items.len() {
                let val = items[i + 1].trim();
                if !val.is_empty() {
                    run_routine_id = Some(val.to_string());
                }
                i += 1;
            } else if let Some(val) = a
                .strip_prefix("--run-routine=")
                .or_else(|| a.strip_prefix("--routine="))
            {
                let trimmed = val.trim();
                if !trimmed.is_empty() {
                    run_routine_id = Some(trimmed.to_string());
                }
            }
            i += 1;
        }

        let mode = if let Some(ref target) = update_target {
            StartupMode::SelfUpdate {
                target_exe: target.clone(),
                wait_pid,
            }
        } else if uninstall {
            StartupMode::Uninstall { quiet }
        } else if let Some(ref g) = update_game {
            StartupMode::UpdateGame(g.clone())
        } else if headless_bridge {
            StartupMode::HeadlessBridge
        } else if let Some(ref id) = run_routine_id {
            StartupMode::RunRoutine(id.clone())
        } else {
            StartupMode::Gui
        };

        Self {
            mode,
            headless_bridge,
            run_routine_id,
            force_install_ui,
            uninstall,
            quiet,
            update_target,
            wait_pid,
            post_install_wait_pid,
            update_game,
            no_auto_elevate,
            start_minimized,
        }
    }

    /// Returns `true` when this launch should boot straight into the system tray without
    /// spawning the main WebView2 window until the user explicitly opens it.
    pub fn should_start_in_tray(&self) -> bool {
        self.start_minimized
            && !self.force_install_ui
            && !self.uninstall
            && self.mode == StartupMode::Gui
    }

    /// Returns `true` when this launch MUST bypass the single-instance desktop mutex
    /// so Task Scheduler (`--run-routine`), headless bridge, self-update, and uninstall
    /// launches are never blocked by an active tray instance.
    pub fn bypasses_single_instance(&self) -> bool {
        self.headless_bridge
            || self.run_routine_id.is_some()
            || self.uninstall
            || self.update_target.is_some()
            || self.force_install_ui
            || self.update_game.is_some()
    }
}

/* ===========================
   WINDOWS NAMED-MUTEX GUARD
=========================== */

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SingleInstanceError {
    AlreadyRunning,
    OsError(String),
}

impl fmt::Display for SingleInstanceError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SingleInstanceError::AlreadyRunning => {
                write!(f, "Another Halcyon desktop instance is already running")
            }
            SingleInstanceError::OsError(msg) => write!(f, "Single-instance mutex error: {msg}"),
        }
    }
}

impl std::error::Error for SingleInstanceError {}

#[cfg(windows)]
mod win_mutex {
    use std::ffi::{c_void, OsStr};
    use std::os::windows::ffi::OsStrExt;

    pub type HANDLE = *mut c_void;
    pub const ERROR_ALREADY_EXISTS: u32 = 183;
    pub const EVENT_MODIFY_STATE: u32 = 0x0002;
    pub const WAIT_OBJECT_0: u32 = 0x0000_0000;

    #[link(name = "kernel32")]
    unsafe extern "system" {
        pub fn CreateMutexW(
            lp_mutex_attributes: *const c_void,
            b_initial_owner: i32,
            lp_name: *const u16,
        ) -> HANDLE;
        pub fn CreateEventW(
            lp_event_attributes: *const c_void,
            b_manual_reset: i32,
            b_initial_state: i32,
            lp_name: *const u16,
        ) -> HANDLE;
        pub fn OpenEventW(
            dw_desired_access: u32,
            b_inherit_handle: i32,
            lp_name: *const u16,
        ) -> HANDLE;
        pub fn SetEvent(h_event: HANDLE) -> i32;
        pub fn WaitForSingleObject(h_handle: HANDLE, dw_milliseconds: u32) -> u32;
        pub fn GetLastError() -> u32;
        pub fn CloseHandle(h_object: HANDLE) -> i32;
    }

    pub fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }
}

/// Process-lifetime guard holding the Windows named mutex (or bypassed for CLI/headless launches).
pub struct SingleInstanceGuard {
    #[cfg(windows)]
    handle: Option<win_mutex::HANDLE>,
    bypassed: bool,
}

// SAFETY: The mutex is created with `bInitialOwner = FALSE` (existence-only lock),
// so `CloseHandle` may safely be invoked from any thread on drop.
unsafe impl Send for SingleInstanceGuard {}

impl SingleInstanceGuard {
    /// Acquire the default Halcyon desktop single-instance mutex, automatically bypassing
    /// when `cli.bypasses_single_instance()` is `true`.
    pub fn acquire_for_cli(cli: &CliOptions) -> Result<Self, SingleInstanceError> {
        Self::acquire_with_name(DEFAULT_MUTEX_NAME, cli.bypasses_single_instance())
    }

    /// Acquire a named mutex unless `bypass` is `true`.
    pub fn acquire_with_name(name: &str, bypass: bool) -> Result<Self, SingleInstanceError> {
        if bypass {
            return Ok(Self {
                #[cfg(windows)]
                handle: None,
                bypassed: true,
            });
        }

        #[cfg(windows)]
        {
            let wide = win_mutex::to_wide(name);
            let handle = unsafe { win_mutex::CreateMutexW(std::ptr::null(), 0, wide.as_ptr()) };
            if handle.is_null() {
                let err = unsafe { win_mutex::GetLastError() };
                return Err(SingleInstanceError::OsError(format!(
                    "CreateMutexW failed with Win32 error {err}"
                )));
            }
            let last_err = unsafe { win_mutex::GetLastError() };
            if last_err == win_mutex::ERROR_ALREADY_EXISTS {
                unsafe {
                    win_mutex::CloseHandle(handle);
                }
                return Err(SingleInstanceError::AlreadyRunning);
            }
            Ok(Self {
                handle: Some(handle),
                bypassed: false,
            })
        }

        #[cfg(not(windows))]
        {
            let _ = name;
            Ok(Self { bypassed: false })
        }
    }

    pub fn is_bypassed(&self) -> bool {
        self.bypassed
    }
}

impl Drop for SingleInstanceGuard {
    fn drop(&mut self) {
        #[cfg(windows)]
        if let Some(handle) = self.handle.take() {
            unsafe {
                win_mutex::CloseHandle(handle);
            }
        }
    }
}

/// Auto-reset Win32 named event listener used by the primary Halcyon process so
/// relaunching `Halcyon.exe` while idling in the tray wakes/recreates the main window
/// without needing a second WebView2 instance or external single-instance plugin.
pub struct SingleInstanceWakeListener {
    #[cfg(windows)]
    handle: win_mutex::HANDLE,
}

// SAFETY: Win32 event handles can be waited on and closed from any thread.
unsafe impl Send for SingleInstanceWakeListener {}

impl SingleInstanceWakeListener {
    pub fn create_default() -> Option<Self> {
        Self::create_with_name(DEFAULT_WAKE_EVENT_NAME)
    }

    pub fn create_with_name(name: &str) -> Option<Self> {
        #[cfg(windows)]
        {
            let wide = win_mutex::to_wide(name);
            let handle = unsafe {
                win_mutex::CreateEventW(std::ptr::null(), 0, 0, wide.as_ptr())
            };
            if handle.is_null() {
                None
            } else {
                Some(Self { handle })
            }
        }
        #[cfg(not(windows))]
        {
            let _ = name;
            None
        }
    }

    /// Block up to `timeout_ms` waiting for a secondary launch to signal this event.
    /// Returns `true` when signaled, `false` on timeout or error.
    pub fn wait_timeout_ms(&self, timeout_ms: u32) -> bool {
        #[cfg(windows)]
        {
            let res = unsafe { win_mutex::WaitForSingleObject(self.handle, timeout_ms) };
            res == win_mutex::WAIT_OBJECT_0
        }
        #[cfg(not(windows))]
        {
            let _ = timeout_ms;
            false
        }
    }
}

impl Drop for SingleInstanceWakeListener {
    fn drop(&mut self) {
        #[cfg(windows)]
        if !self.handle.is_null() {
            unsafe {
                win_mutex::CloseHandle(self.handle);
            }
            self.handle = std::ptr::null_mut();
        }
    }
}

/// Signal the already-running primary Halcyon instance to show or recreate its main window.
pub fn signal_running_instance_wake() -> bool {
    signal_wake_event(DEFAULT_WAKE_EVENT_NAME)
}

/// Acquire the cross-process automation run mutex so overlapping headless `--run-routine`
/// triggers and active desktop runs cannot clobber shared override/display-env backups.
pub fn acquire_automation_run_guard() -> Result<SingleInstanceGuard, SingleInstanceError> {
    SingleInstanceGuard::acquire_with_name(AUTOMATION_RUN_MUTEX_NAME, false)
}

/// Non-blocking check whether another process currently holds a named mutex.
pub fn is_named_mutex_held(name: &str) -> bool {
    matches!(
        SingleInstanceGuard::acquire_with_name(name, false),
        Err(SingleInstanceError::AlreadyRunning)
    )
}

/// Non-blocking check whether another Halcyon process currently holds the cross-process
/// automation run mutex.
pub fn is_automation_run_active() -> bool {
    is_named_mutex_held(AUTOMATION_RUN_MUTEX_NAME)
}

pub fn signal_wake_event(name: &str) -> bool {
    #[cfg(windows)]
    {
        let wide = win_mutex::to_wide(name);
        let handle = unsafe {
            win_mutex::OpenEventW(win_mutex::EVENT_MODIFY_STATE, 0, wide.as_ptr())
        };
        if handle.is_null() {
            return false;
        }
        let ok = unsafe { win_mutex::SetEvent(handle) } != 0;
        unsafe {
            win_mutex::CloseHandle(handle);
        }
        ok
    }
    #[cfg(not(windows))]
    {
        let _ = name;
        false
    }
}

/* ===========================
   SHARED CORE SERVICES INIT
=========================== */

/// Single source of truth for all shared Halcyon backend handles.
///
/// Construct once via `CoreServices::init()` at startup and pass clones into the GUI
/// shell, `web_bridge`, and CLI handlers so duplicate `Arc` instances cannot exist.
#[derive(Clone)]
pub struct CoreServices {
    pub runner: Arc<RunnerState>,
    pub routines: Arc<RoutineState>,
    pub discord_rpc: Arc<DiscordRpcState>,
    pub game_tracker: Arc<GameTrackerState>,
    pub events: EventSink,
    pub ui_state: UiStateStore,
}

impl CoreServices {
    /// Initialize all shared services once and run crash-recovery (`recover_on_startup`).
    pub fn init() -> Self {
        let runner = Arc::new(RunnerState::default());
        let routines = Arc::new(RoutineState::default());
        let discord_rpc = Arc::new(DiscordRpcState::default());
        let game_tracker = Arc::new(GameTrackerState::default());
        let events = EventSink::new();
        let ui_state = UiStateStore::open_default();

        // Only run crash-recovery when no other Halcyon process holds the cross-process
        // automation run mutex, so starting the GUI while a headless scheduled routine is
        // running cannot restore its in-flight override/display-env backups out from under it.
        if !is_automation_run_active() {
            recover_on_startup(&routines);
        }
        // Automatically refresh existing users' run_gacha_dailies.ps1 on startup when a newer
        // runner template ships (preserves # HALCYON-CUSTOM / foreign scripts, creates nothing
        // if the user has not scaffolded a workspace yet).
        let _ = crate::setup_manager::upgrade_existing_runner_script_sync();
        GameTrackerState::spawn_watcher(Arc::clone(&game_tracker), events.clone());
        crate::game_updater::register_ui_state(ui_state.clone());

        Self {
            runner,
            routines,
            discord_rpc,
            game_tracker,
            events,
            ui_state,
        }
    }

    /// Lightweight initialization for headless CLI routine runs (`--run-routine <id>`).
    ///
    /// Caller must hold the cross-process automation mutex before invoking this so
    /// crash-recovery only cleans up truly orphaned backups from a prior crash.
    /// Skips spawning the desktop game-runtime watcher thread.
    pub fn init_headless_routine() -> Self {
        let runner = Arc::new(RunnerState::default());
        let routines = Arc::new(RoutineState::default());
        let discord_rpc = Arc::new(DiscordRpcState::default());
        let game_tracker = Arc::new(GameTrackerState::default());
        let events = EventSink::new();
        let ui_state = UiStateStore::open_default();

        recover_on_startup(&routines);
        let _ = crate::setup_manager::upgrade_existing_runner_script_sync();
        crate::game_updater::register_ui_state(ui_state.clone());

        Self {
            runner,
            routines,
            discord_rpc,
            game_tracker,
            events,
            ui_state,
        }
    }

    /// Initialize shared services backed by a custom `ui_state.json` path (for tests).
    pub fn init_with_ui_state_path(ui_state_path: PathBuf) -> Self {
        let runner = Arc::new(RunnerState::default());
        let routines = Arc::new(RoutineState::default());
        let discord_rpc = Arc::new(DiscordRpcState::default());
        let game_tracker = Arc::new(GameTrackerState::default());
        let events = EventSink::new();
        let ui_state = UiStateStore::open(ui_state_path);

        recover_on_startup(&routines);

        Self {
            runner,
            routines,
            discord_rpc,
            game_tracker,
            events,
            ui_state,
        }
    }
}

/* ===========================
   CROSS-FRONTEND OPENER HELPER
=========================== */

/// Open a local file, folder, or `http(s)://` URL with the OS default handler.
/// Replaces `tauri-plugin-opener` for GPUI and shared backend callers.
pub fn open_path_or_url(target: &str) -> Result<(), String> {
    let trimmed = target.trim();
    if trimmed.is_empty() {
        return Err("Target path or URL is empty".to_string());
    }
    open::that(trimmed).map_err(|e| format!("Failed to open '{trimmed}': {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_gui_default_args() {
        let cli = CliOptions::parse_args(["halcyon.exe"]);
        assert_eq!(cli.mode, StartupMode::Gui);
        assert!(!cli.headless_bridge);
        assert_eq!(cli.run_routine_id, None);
        assert!(!cli.bypasses_single_instance());
    }

    #[test]
    fn parses_headless_bridge_and_bypasses_mutex() {
        let cli = CliOptions::parse_args(["halcyon.exe", "--headless-bridge"]);
        assert_eq!(cli.mode, StartupMode::HeadlessBridge);
        assert!(cli.headless_bridge);
        assert!(cli.bypasses_single_instance());
    }

    #[test]
    fn parses_run_routine_variants_and_bypasses_mutex() {
        let a = CliOptions::parse_args(["halcyon.exe", "--run-routine", "morning-dailies"]);
        assert_eq!(
            a.mode,
            StartupMode::RunRoutine("morning-dailies".to_string())
        );
        assert!(a.bypasses_single_instance());

        let b = CliOptions::parse_args(["halcyon.exe", "--run-routine=night-farm"]);
        assert_eq!(b.mode, StartupMode::RunRoutine("night-farm".to_string()));
        assert!(b.bypasses_single_instance());

        let c = CliOptions::parse_args(["halcyon.exe", "--routine", "quick"]);
        assert_eq!(c.mode, StartupMode::RunRoutine("quick".to_string()));
        assert!(c.bypasses_single_instance());
    }

    #[test]
    fn parses_update_game_and_bypasses_mutex() {
        let a = CliOptions::parse_args(["halcyon.exe", "--update-game", "StarRail"]);
        assert_eq!(a.mode, StartupMode::UpdateGame("StarRail".to_string()));
        assert!(a.bypasses_single_instance());
        let b = CliOptions::parse_args(["halcyon.exe", "--update-game=All"]);
        assert_eq!(b.mode, StartupMode::UpdateGame("All".to_string()));
    }

    #[test]
    fn single_instance_mutex_blocks_second_gui_but_allows_bypass() {
        let mutex_name = format!(r"Local\HalcyonTestMutex_{}", std::process::id());

        let first = SingleInstanceGuard::acquire_with_name(&mutex_name, false)
            .expect("first GUI lock succeeds");
        assert!(!first.is_bypassed());

        let second_gui = SingleInstanceGuard::acquire_with_name(&mutex_name, false);
        assert_eq!(second_gui.err(), Some(SingleInstanceError::AlreadyRunning));

        // --run-routine / --headless-bridge explicitly bypass the active lock
        let routine_cli = CliOptions::parse_args(["halcyon.exe", "--run-routine", "r1"]);
        let bypassed_routine = SingleInstanceGuard::acquire_with_name(
            &mutex_name,
            routine_cli.bypasses_single_instance(),
        )
        .expect("routine bypass succeeds even while GUI lock is held");
        assert!(bypassed_routine.is_bypassed());

        let bridge_cli = CliOptions::parse_args(["halcyon.exe", "--headless-bridge"]);
        let bypassed_bridge = SingleInstanceGuard::acquire_with_name(
            &mutex_name,
            bridge_cli.bypasses_single_instance(),
        )
        .expect("headless bridge bypass succeeds even while GUI lock is held");
        assert!(bypassed_bridge.is_bypassed());

        // Releasing first lock allows a subsequent GUI launch to acquire it again
        drop(first);
        let after_release = SingleInstanceGuard::acquire_with_name(&mutex_name, false)
            .expect("lock succeeds after first guard drops");
        assert!(!after_release.is_bypassed());
    }

    #[test]
    fn parses_minimized_tray_flags_and_keeps_single_instance() {
        for flag in ["--minimized", "--start-minimized", "--tray"] {
            let cli = CliOptions::parse_args(["halcyon.exe", flag]);
            assert_eq!(cli.mode, StartupMode::Gui);
            assert!(cli.start_minimized);
            assert!(cli.should_start_in_tray());
            assert!(!cli.bypasses_single_instance());
        }

        // Installer/uninstall launches always show their UI even if --minimized is present
        let install_cli = CliOptions::parse_args(["halcyon.exe", "--minimized", "--install"]);
        assert!(!install_cli.should_start_in_tray());
        let uninstall_cli = CliOptions::parse_args(["halcyon.exe", "--minimized", "--uninstall"]);
        assert!(!uninstall_cli.should_start_in_tray());
    }

    #[cfg(windows)]
    #[test]
    fn wake_event_signals_primary_listener() {
        let name = format!(r"Local\HalcyonTestWake_{}", std::process::id());
        let listener = SingleInstanceWakeListener::create_with_name(&name)
            .expect("create wake event");
        assert!(!listener.wait_timeout_ms(10), "initially non-signaled");
        assert!(signal_wake_event(&name), "signaling open event succeeds");
        assert!(listener.wait_timeout_ms(200), "listener observes signal");
        assert!(!listener.wait_timeout_ms(10), "auto-reset returns to non-signaled");
    }

    #[cfg(windows)]
    #[test]
    fn named_mutex_probe_reflects_live_automation_guard() {
        let name = format!(r"Local\HalcyonTestAutoRun_{}", std::process::id());
        assert!(!is_named_mutex_held(&name));
        let guard = SingleInstanceGuard::acquire_with_name(&name, false)
            .expect("first automation guard succeeds");
        assert!(is_named_mutex_held(&name));
        assert_eq!(
            SingleInstanceGuard::acquire_with_name(&name, false).err(),
            Some(SingleInstanceError::AlreadyRunning)
        );
        drop(guard);
        assert!(!is_named_mutex_held(&name));
    }
}
