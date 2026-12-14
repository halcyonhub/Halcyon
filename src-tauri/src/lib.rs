pub mod api_common;
pub mod arknights_api;
pub mod bot_config;
pub mod browser_login;
mod commands;
pub mod discord_rpc;
pub mod discord_webhook;
pub mod endfield_api;
pub mod events;
pub mod fgo_api;
pub mod game_detect;
pub mod game_meta;
pub mod game_updater;
pub mod game_registry;
pub mod game_tracker;
pub mod hoyo_profile;
pub mod hoyolab;
pub mod http_client;
pub mod installer;
pub mod morimens_api;
pub mod nikke_api;
pub mod pity_tracker;
pub mod routines;
pub mod runner;
pub mod security;
pub mod setup_manager;
pub mod silver_palace_api;
pub mod silver_palace_install;
pub mod skport_nikke_profile;
pub mod startup;
pub mod ui_state;
pub mod web_bridge;
pub mod win32_native;
pub mod wuwa_api;

pub use events::{CoreEvent, EventSink};
pub use startup::{
    open_path_or_url, CliOptions, CoreServices, SingleInstanceError, SingleInstanceGuard,
    StartupMode, DEFAULT_MUTEX_NAME,
};
pub use ui_state::{
    AppPreferences, ChecklistItem, OverviewWidgetInstance, RemoteAccessStatus, ShortcutBinding,
    ThemePreference, UiState, UiStateStore,
};

use commands::*;
use crate::{
    routines::start_routine_internal,
    runner::start_run_internal,
    web_bridge::{AssetResolverFn, DesktopBridgeHooks},
};
use std::collections::HashMap;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Condvar, Mutex,
};
use std::time::Duration;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    window::Color,
    Emitter, LogicalSize, Manager, Size, WebviewWindowBuilder, WindowEvent,
};

const COZY_DARK_WINDOW_BG: Color = Color(0x0B, 0x0E, 0x14, 0xFF);
const BACKGROUND_EVENT_POLL_SECS: u64 = 20;

pub(crate) struct WindowBehaviorState {
    minimize_to_tray: AtomicBool,
    allow_exit: AtomicBool,
    creating_main_window: AtomicBool,
}

impl WindowBehaviorState {
    fn new(minimize_to_tray: bool) -> Self {
        Self {
            minimize_to_tray: AtomicBool::new(minimize_to_tray),
            allow_exit: AtomicBool::new(false),
            creating_main_window: AtomicBool::new(false),
        }
    }

    fn set_minimize_to_tray(&self, enabled: bool) {
        self.minimize_to_tray.store(enabled, Ordering::Relaxed);
    }

    fn mark_allow_exit(&self) {
        self.allow_exit.store(true, Ordering::Release);
    }

    fn is_exit_allowed(&self) -> bool {
        self.allow_exit.load(Ordering::Acquire)
    }

    /// Closing `"main"` destroys the WebView2 window to the system tray whenever
    /// `minimize_to_tray` is enabled and the user did not press Alt+F4.
    fn should_close_to_tray(&self, alt_f4_pressed: bool) -> bool {
        self.minimize_to_tray.load(Ordering::Relaxed) && !alt_f4_pressed
    }

    /// Prevent Tauri from exiting when the last WebView window is destroyed to tray,
    /// unless an explicit exit path (tray Quit, Alt+F4, `minimize_to_tray == false`,
    /// updater/uninstaller/relaunch) has set `allow_exit`.
    fn should_prevent_exit(&self) -> bool {
        !self.allow_exit.load(Ordering::Acquire)
    }
}

impl Default for WindowBehaviorState {
    fn default() -> Self {
        Self::new(true)
    }
}

struct SingleInstanceHolder(Mutex<Option<SingleInstanceGuard>>);

impl SingleInstanceHolder {
    fn release(&self) {
        if let Ok(mut guard) = self.0.lock() {
            let _ = guard.take();
        }
    }
}

/// Keeps the Tauri `Menu` handle alive for the entire process lifetime alongside the tray icon.
struct TrayMenuHolder(#[allow(dead_code)] Menu<tauri::Wry>);

/// RAII reset for `WindowBehaviorState::creating_main_window` so rapid clicks never deadlock
/// or leave the flag stuck `true` if window creation fails.
struct CreatingMainWindowGuard<'a>(&'a WindowBehaviorState);

impl Drop for CreatingMainWindowGuard<'_> {
    fn drop(&mut self) {
        self.0
            .creating_main_window
            .store(false, Ordering::Release);
    }
}

fn window_preset_dimensions(preset: &str) -> (f64, f64) {
    match preset {
        "small" => (940.0, 620.0),
        _ => (1180.0, 760.0),
    }
}

pub(crate) fn sync_minimize_to_tray_from_prefs(app: &tauri::AppHandle, enabled: bool) {
    if let Some(behavior) = app.try_state::<WindowBehaviorState>() {
        behavior.set_minimize_to_tray(enabled);
    }
}

pub(crate) fn exit_app_cleanly(app: &tauri::AppHandle) {
    if let Some(behavior) = app.try_state::<WindowBehaviorState>() {
        behavior.mark_allow_exit();
    }
    if let Some(core) = app.try_state::<CoreServices>() {
        let _ = crate::discord_rpc::clear_discord_rpc_sync(&core.discord_rpc);
        let _ = core.ui_state.flush();
    }
    if let Some(holder) = app.try_state::<SingleInstanceHolder>() {
        holder.release();
    }
    app.exit(0);
}

/// Unminimize, show, and reliably bring `"main"` to the foreground on Windows (bypassing
/// `tao`'s cached `MINIMIZED` flag check and Windows's foreground lock when triggered from
/// Explorer's tray click or a background thread).
fn focus_main_window(window: &tauri::WebviewWindow) {
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
    #[cfg(windows)]
    if let Ok(hwnd) = window.hwnd() {
        let raw_hwnd = hwnd.0 as isize;
        let _ = window.run_on_main_thread(move || {
            let _ = crate::win32_native::bring_hwnd_to_foreground(raw_hwnd);
        });
    }
    crate::game_tracker::set_main_window_visible(true);
}

/// Build the `"main"` WebView window from `tauri.conf.json`'s template config, applying the
/// user's saved window size preset and Cozy Dark background color to prevent white flashes.
fn create_main_window_now(app: &tauri::AppHandle) -> tauri::Result<tauri::WebviewWindow> {
    let mut cfg = app
        .config()
        .app
        .windows
        .first()
        .cloned()
        .ok_or_else(|| tauri::Error::AssetNotFound("main window config missing".into()))?;
    cfg.create = true;
    if cfg.background_color.is_none() {
        cfg.background_color = Some(COZY_DARK_WINDOW_BG);
    }
    if let Some(core) = app.try_state::<CoreServices>() {
        let (w, h) = window_preset_dimensions(&core.ui_state.get().prefs.window_size);
        cfg.width = w;
        cfg.height = h;
    }

    let window = WebviewWindowBuilder::from_config(app, &cfg)?.build()?;
    focus_main_window(&window);
    Ok(window)
}

/// Canonical wake helper: focus `"main"` if it already exists, or recreate it on demand
/// off the main event-loop thread (avoiding the Windows WebView2 `wry#583` deadlock when
/// triggered from tray callbacks) while guarding against duplicate window creation on rapid clicks.
pub(crate) fn show_or_recreate_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        focus_main_window(&window);
        return;
    }

    let Some(behavior) = app.try_state::<WindowBehaviorState>() else {
        return;
    };
    if behavior.is_exit_allowed() {
        return;
    }
    if behavior
        .creating_main_window
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return;
    }

    let app_handle = app.clone();
    std::thread::spawn(move || {
        let behavior = app_handle.state::<WindowBehaviorState>();
        let _guard = CreatingMainWindowGuard(behavior.inner());
        if behavior.is_exit_allowed() {
            return;
        }
        if let Some(window) = app_handle.get_webview_window("main") {
            focus_main_window(&window);
            return;
        }
        if let Err(err) = create_main_window_now(&app_handle) {
            eprintln!("[halcyon] failed to recreate main window from tray: {err}");
        }
    });
}

fn dispatch_tray_action(app: &tauri::AppHandle, action: crate::win32_native::TrayMenuAction) {
    match action {
        crate::win32_native::TrayMenuAction::Open => {
            show_or_recreate_main_window(app);
        }
        crate::win32_native::TrayMenuAction::RunAll => {
            let core = app.state::<CoreServices>().inner().clone();
            let hide_bot_windows = core.ui_state.get().prefs.hide_bot_windows;
            std::thread::spawn(move || {
                let _ = start_run_internal(
                    core.events.clone(),
                    &core.runner,
                    "All".to_string(),
                    hide_bot_windows,
                );
            });
        }
        crate::win32_native::TrayMenuAction::Quit => {
            exit_app_cleanly(app);
        }
    }
}

fn should_open_window_on_tray_event(event: &TrayIconEvent) -> bool {
    matches!(
        event,
        TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
        } | TrayIconEvent::DoubleClick {
            button: MouseButton::Left,
            ..
        }
    )
}

/// Single-slot background worker that runs Discord RPC IPC off the event-forwarder thread
/// so a slow/hung Discord pipe can never delay power-countdown wakes or runner state events.
struct BackgroundRpcWorker {
    pending: Arc<(
        Mutex<Option<(AppPreferences, crate::discord_rpc::RpcActivityInput)>>,
        Condvar,
    )>,
}

impl BackgroundRpcWorker {
    fn spawn(rpc: Arc<crate::discord_rpc::DiscordRpcState>) -> Self {
        let pending: Arc<(
            Mutex<Option<(AppPreferences, crate::discord_rpc::RpcActivityInput)>>,
            Condvar,
        )> = Arc::new((Mutex::new(None), Condvar::new()));
        let worker_pending = Arc::clone(&pending);
        std::thread::spawn(move || {
            let (lock, cv) = &*worker_pending;
            loop {
                let job = {
                    let mut guard = lock.lock().unwrap_or_else(|e| e.into_inner());
                    while guard.is_none() {
                        guard = cv.wait(guard).unwrap_or_else(|e| e.into_inner());
                    }
                    guard.take()
                };
                if let Some((prefs, input)) = job {
                    let derived =
                        crate::discord_rpc::derive_background_rpc_activity(&prefs, &input);
                    let _ = crate::discord_rpc::apply_derived_rpc_sync(&rpc, derived);
                }
            }
        });
        Self { pending }
    }

    fn schedule(&self, prefs: AppPreferences, input: crate::discord_rpc::RpcActivityInput) {
        let (lock, cv) = &*self.pending;
        let mut guard = lock.lock().unwrap_or_else(|e| e.into_inner());
        *guard = Some((prefs, input));
        cv.notify_one();
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct RpcPrefsKey {
    enabled: bool,
    show_game: bool,
    show_idle: bool,
    client_id: String,
    game_client_ids: std::collections::BTreeMap<String, String>,
}

impl RpcPrefsKey {
    fn from_prefs(prefs: &AppPreferences) -> Self {
        Self {
            enabled: prefs.discord_rpc_enabled,
            show_game: prefs.discord_rpc_show_game,
            show_idle: prefs.discord_rpc_show_idle,
            client_id: prefs.discord_rpc_client_id.clone(),
            game_client_ids: prefs.discord_rpc_game_client_ids.clone(),
        }
    }
}

fn load_routine_node_games(routine_id: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for routine in crate::routines::load_routines_sync().unwrap_or_default() {
        if routine.id == routine_id {
            for node in routine.nodes {
                if node.node_type == "game" {
                    let game = node
                        .data
                        .get("gameId")
                        .or_else(|| node.data.get("game"))
                        .and_then(|v| v.as_str());
                    if let Some(g) = game {
                        if crate::game_meta::by_id(g).is_some() {
                            map.insert(node.id, g.to_string());
                        }
                    }
                }
            }
            break;
        }
    }
    map
}

#[tauri::command]
fn set_minimize_to_tray(state: tauri::State<'_, WindowBehaviorState>, enabled: bool) {
    state.set_minimize_to_tray(enabled);
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    exit_app_cleanly(&app);
}

#[cfg(windows)]
fn is_alt_f4_pressed() -> bool {
    unsafe extern "system" {
        fn GetAsyncKeyState(vkey: i32) -> i16;
    }
    const VK_MENU: i32 = 0x12; // Alt
    const VK_F4: i32 = 0x73; // F4
    unsafe {
        (GetAsyncKeyState(VK_MENU) as u16 & 0x8000) != 0
            && (GetAsyncKeyState(VK_F4) as u16 & 0x8000) != 0
    }
}

#[cfg(not(windows))]
fn is_alt_f4_pressed() -> bool {
    false
}

#[tauri::command]
fn set_window_size_preset(
    window: tauri::WebviewWindow,
    preset: String,
    recenter: Option<bool>,
) -> Result<(), String> {
    let (w, h) = window_preset_dimensions(preset.as_str());
    // Temporarily allow resize if platform enforces resizable on programmatic set_size
    let _ = window.set_resizable(true);
    let res = window
        .set_size(Size::Logical(LogicalSize {
            width: w,
            height: h,
        }))
        .map_err(|e| format!("Failed to resize window: {e}"));
    let _ = window.set_resizable(false);
    res?;
    if recenter.unwrap_or(true) {
        let _ = window.center();
    }
    Ok(())
}

/// `halcyon-shot://localhost/thumb?path=<url-encoded>[&v=<cache buster>]` — loaded by the
/// Windows webview as `http://halcyon-shot.localhost/thumb?path=...`. Same renderer, path
/// confinement and status codes as the bridge's `GET /api/screenshot-thumb`.
fn screenshot_protocol_response(path: &str, query: Option<&str>) -> tauri::http::Response<Vec<u8>> {
    let (status, mime, body) = if path.trim_end_matches('/') == "/thumb" {
        web_bridge::screenshot_thumb_reply(query)
    } else {
        (
            404,
            "application/json; charset=utf-8",
            br#"{"ok":false,"error":"Unknown halcyon-shot resource"}"#.to_vec(),
        )
    };
    let cache_control = if status == 200 { web_bridge::THUMB_CACHE_CONTROL } else { "no-store" };
    tauri::http::Response::builder()
        .status(status)
        .header(tauri::http::header::CONTENT_TYPE, mime)
        .header(tauri::http::header::CACHE_CONTROL, cache_control)
        .header("X-Content-Type-Options", "nosniff")
        .body(body)
        .unwrap_or_else(|_| {
            let mut resp = tauri::http::Response::new(Vec::new());
            *resp.status_mut() = tauri::http::StatusCode::INTERNAL_SERVER_ERROR;
            resp
        })
}

/// Run a scheduled/CLI routine (`--run-routine <id>`) headlessly without spawning a second
/// WebView2 GUI window, wait synchronously for completion, and return a process exit code
/// (`0` on success, `1` on failure or when another automation run is already active).
fn run_headless_routine(routine_id: &str) -> i32 {
    let run_guard = match startup::acquire_automation_run_guard() {
        Ok(guard) => guard,
        Err(SingleInstanceError::AlreadyRunning) => {
            eprintln!(
                "[Halcyon] Another Halcyon automation run is already active; skipping scheduled routine '{routine_id}'."
            );
            return 1;
        }
        Err(err) => {
            eprintln!(
                "[Halcyon] Warning: could not acquire cross-process automation mutex ({err}); continuing."
            );
            SingleInstanceGuard::acquire_with_name(startup::AUTOMATION_RUN_MUTEX_NAME, true)
                .expect("bypassed guard never fails")
        }
    };

    let core = CoreServices::init_headless_routine();
    let event_rx = core.events.subscribe_desktop();

    let active = match start_routine_internal(
        core.events.clone(),
        &core.runner,
        core.ui_state.clone(),
        routine_id.to_string(),
    ) {
        Ok(info) => info,
        Err(err) => {
            eprintln!("[Halcyon] Failed to start routine '{routine_id}': {err}");
            drop(run_guard);
            return 1;
        }
    };

    println!(
        "[Halcyon] Running routine '{}' ({})...",
        active.routine_name, active.routine_id
    );

    let mut had_failure = false;
    let mut finished = false;
    while !finished {
        match event_rx.recv_timeout(Duration::from_secs(1)) {
            Ok(CoreEvent::RunnerLog(ev)) => {
                if ev.stream == "stderr" {
                    eprintln!("[{}] {}", ev.game, ev.line);
                } else {
                    println!("[{}] {}", ev.game, ev.line);
                }
            }
            Ok(CoreEvent::RoutineNodeState(ev)) => {
                if let Some(detail) = ev.detail {
                    println!(
                        "[Routine:{}] {} -> {} ({})",
                        ev.routine_id, ev.node_id, ev.status, detail
                    );
                }
            }
            Ok(CoreEvent::RoutineState(ev)) => {
                if let Some(ref msg) = ev.message {
                    println!("[Routine] {msg}");
                }
                if !ev.running {
                    had_failure = ev.had_failure;
                    finished = true;
                }
            }
            Ok(CoreEvent::PowerCountdown(ev)) => {
                if ev.active {
                    println!(
                        "[Routine] Power action '{}' starting ({}s countdown)...",
                        ev.action, ev.seconds_total
                    );
                }
            }
            Ok(_) => {}
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                if core.runner.slot.active_routine().is_none()
                    && core.runner.slot.active_run().is_none()
                {
                    finished = true;
                }
            }
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
                finished = true;
            }
        }
    }

    let _ = core.ui_state.flush();

    // `run_routine_graph` dispatches the Discord completion webhook on a background thread
    // immediately after releasing the slot; give it a brief window to finish when enabled.
    let webhook = crate::discord_webhook::load_config_sync();
    if webhook.enabled
        && !webhook.url.trim().is_empty()
        && (webhook.notify_on_routine_complete || (had_failure && webhook.notify_on_failure))
    {
        std::thread::sleep(Duration::from_millis(1500));
    }

    drop(run_guard);
    if had_failure { 1 } else { 0 }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let cli = CliOptions::parse_env();

    // Headless in-place self-update (`--update-target <exe> [--wait-pid <pid>]`)
    if let StartupMode::SelfUpdate {
        ref target_exe,
        wait_pid,
    } = cli.mode
    {
        let _ = installer::run_headless_self_update(target_exe, wait_pid);
        return;
    }

    // Quiet headless uninstall (`--uninstall --quiet`)
    if let StartupMode::Uninstall { quiet: true } = cli.mode {
        let _ = installer::uninstall_halcyon_sync(
            installer::UninstallRequest {
                remove_workspace_data: false,
                remove_app_data: false,
            },
            None,
        );
        return;
    }

    // Headless native game update (`--update-game <GameId|All>`) for Task Scheduler / scripts
    if let StartupMode::UpdateGame(ref target) = cli.mode {
        game_updater::register_ui_state(UiStateStore::open_default());
        let code = game_updater::run_cli_update(target);
        std::process::exit(code);
    }

    // Headless routine execution (`--run-routine <id>`) for Task Scheduler / CLI:
    // runs synchronously without spawning a second WebView2 GUI window and exits cleanly.
    if let StartupMode::RunRoutine(ref routine_id) = cli.mode {
        let code = run_headless_routine(routine_id);
        std::process::exit(code);
    }

    // Wait briefly for the previous installer process to exit during post-install handoff
    if let Some(wait_pid) = cli.post_install_wait_pid {
        installer::wait_for_pid_exit(wait_pid, 5_000);
    }

    // Auto-elevate when launched as the setup executable (e.g. Halcyon_*_x64-setup.exe)
    // before initializing WebView2 or single-instance locks, while keeping installed
    // Halcyon.exe launches standard (asInvoker) unless the user opts in.
    if installer::maybe_elevate_setup_launch(&cli) {
        return;
    }

    // Enforce desktop single-instance before initializing CoreServices or WebView2.
    // Secondary interactive launches wake/recreate the tray instance's window and exit cleanly.
    let single_instance = match SingleInstanceGuard::acquire_for_cli(&cli) {
        Ok(guard) => guard,
        Err(SingleInstanceError::AlreadyRunning) => {
            if !cli.start_minimized {
                let _ = startup::signal_running_instance_wake();
            }
            return;
        }
        Err(_) => {
            // Fall through if OS mutex creation unexpectedly fails
            SingleInstanceGuard::acquire_with_name(DEFAULT_MUTEX_NAME, true)
                .expect("bypassed guard never fails")
        }
    };
    let wake_listener = if !single_instance.is_bypassed() {
        startup::SingleInstanceWakeListener::create_default()
    } else {
        None
    };

    let core = CoreServices::init();

    if cli.mode == StartupMode::HeadlessBridge {
        web_bridge::run_headless_server(core);
        return;
    }

    let start_in_tray = cli.should_start_in_tray();
    let initial_minimize_to_tray = core.ui_state.get().prefs.minimize_to_tray_on_close;

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .register_asynchronous_uri_scheme_protocol("halcyon-shot", |_ctx, request, responder| {
            // Decode/resize on the blocking pool, never on the webview's protocol thread.
            let path = request.uri().path().to_string();
            let query = request.uri().query().map(str::to_string);
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(screenshot_protocol_response(&path, query.as_deref()));
            });
        })
        .manage(core.clone())
        .manage(cli)
        .manage(WindowBehaviorState::new(initial_minimize_to_tray))
        .manage(SingleInstanceHolder(Mutex::new(Some(single_instance))))
        .setup(move |app| {
            if start_in_tray {
                // Boot straight into the system tray with zero msedgewebview2.exe processes.
                crate::game_tracker::set_main_window_visible(false);
            } else {
                create_main_window_now(app.handle())?;
            }

            // Wake/recreate the main window whenever a second `Halcyon.exe` launch signals us.
            if let Some(listener) = wake_listener {
                let wake_handle = app.handle().clone();
                std::thread::spawn(move || loop {
                    if wake_handle
                        .try_state::<WindowBehaviorState>()
                        .is_some_and(|b| b.is_exit_allowed())
                    {
                        break;
                    }
                    if listener.wait_timeout_ms(500) {
                        if wake_handle
                            .try_state::<WindowBehaviorState>()
                            .is_some_and(|b| !b.is_exit_allowed())
                        {
                            show_or_recreate_main_window(&wake_handle);
                        }
                    }
                });
            }

            // Bridge unified CoreServices EventSink -> Tauri frontend events & tray-mode
            // background automation (Discord RPC, process priority, auto-tray during runs).
            let event_rx = core.events.subscribe_desktop();
            let forward_handle = app.handle().clone();
            let forward_core = core.clone();
            let rpc_worker = BackgroundRpcWorker::spawn(Arc::clone(&core.discord_rpc));
            std::thread::spawn(move || {
                let mut automation_active = false;
                let mut auto_hidden_for_run = false;
                let mut automation_mutex_guard: Option<SingleInstanceGuard> = None;

                let initial_snap = forward_core.game_tracker.snapshot();
                let mut running_game =
                    crate::discord_rpc::first_running_game_from_snapshot(&initial_snap);
                let mut active_run_game = forward_core
                    .runner
                    .slot
                    .active_run()
                    .map(|r| r.game);
                let mut active_routine_id = forward_core
                    .runner
                    .slot
                    .active_routine()
                    .map(|r| r.routine_id);
                let mut active_routine_name = forward_core
                    .runner
                    .slot
                    .active_routine()
                    .map(|r| r.routine_name);
                let mut active_routine_game: Option<String> = None;
                let mut routine_node_games: HashMap<String, String> = HashMap::new();

                let mut last_rpc_input = crate::discord_rpc::RpcActivityInput {
                    active_run_game: active_run_game.clone(),
                    active_routine_name: active_routine_name.clone(),
                    active_routine_game: active_routine_game.clone(),
                    running_game: running_game.clone(),
                };
                let mut last_rpc_prefs = RpcPrefsKey::from_prefs(&forward_core.ui_state.get().prefs);
                let mut needs_initial_tray_rpc = start_in_tray;
                let mut last_low_priority = false;

                if start_in_tray {
                    let prefs = forward_core.ui_state.get().prefs;
                    rpc_worker.schedule(prefs, last_rpc_input.clone());
                    needs_initial_tray_rpc = false;
                }

                loop {
                    let recv = event_rx.recv_timeout(Duration::from_secs(BACKGROUND_EVENT_POLL_SECS));
                    let is_heartbeat = match recv {
                        Ok(ev) => {
                            let main_alive = forward_handle.get_webview_window("main").is_some();
                            match &ev {
                                CoreEvent::RunnerLog(payload) => {
                                    if main_alive {
                                        let _ = forward_handle.emit("runner:log", payload);
                                    }
                                }
                                CoreEvent::RunnerState(payload) => {
                                    if payload.running {
                                        active_run_game =
                                            Some(payload.game.clone().unwrap_or_else(|| "All".to_string()));
                                        if !automation_active {
                                            automation_active = true;
                                            if automation_mutex_guard.is_none() {
                                                automation_mutex_guard =
                                                    startup::acquire_automation_run_guard().ok();
                                            }
                                            if forward_core.ui_state.get().prefs.minimize_to_tray_during_run
                                            {
                                                if let Some(win) =
                                                    forward_handle.get_webview_window("main")
                                                {
                                                    if win.is_visible().unwrap_or(false) {
                                                        // Destroy WebView2 during automation so games/bots
                                                        // don't compete with ~500 MB of idle Chromium.
                                                        let _ = win.destroy();
                                                        crate::game_tracker::set_main_window_visible(false);
                                                        auto_hidden_for_run = true;
                                                    }
                                                }
                                            }
                                        }
                                    } else {
                                        active_run_game = None;
                                        automation_active = false;
                                        automation_mutex_guard = None;
                                        if auto_hidden_for_run {
                                            auto_hidden_for_run = false;
                                            show_or_recreate_main_window(&forward_handle);
                                        }
                                    }
                                    if main_alive {
                                        let _ = forward_handle.emit("runner:state", payload);
                                    }
                                }
                                CoreEvent::RoutineNodeState(payload) => {
                                    if payload.status == "running" {
                                        if active_routine_id.as_deref()
                                            != Some(payload.routine_id.as_str())
                                        {
                                            routine_node_games =
                                                load_routine_node_games(&payload.routine_id);
                                        }
                                        if let Some(game) = routine_node_games.get(&payload.node_id)
                                        {
                                            active_routine_game = Some(game.clone());
                                        }
                                    }
                                    if main_alive {
                                        let _ = forward_handle.emit("routine:node_state", payload);
                                    }
                                }
                                CoreEvent::RoutineState(payload) => {
                                    if payload.running {
                                        active_routine_id = payload.routine_id.clone();
                                        active_routine_name = payload
                                            .routine_name
                                            .clone()
                                            .or_else(|| {
                                                forward_core
                                                    .runner
                                                    .slot
                                                    .active_routine()
                                                    .map(|r| r.routine_name)
                                            })
                                            .or_else(|| payload.routine_id.clone());
                                        routine_node_games = payload
                                            .routine_id
                                            .as_deref()
                                            .map(load_routine_node_games)
                                            .unwrap_or_default();
                                    } else {
                                        active_routine_id = None;
                                        active_routine_name = None;
                                        active_routine_game = None;
                                        routine_node_games.clear();
                                    }
                                    if main_alive {
                                        let _ = forward_handle.emit("routine:state", payload);
                                    }
                                }
                                CoreEvent::PowerCountdown(payload) => {
                                    // Wake or recreate the window so the user can see and cancel the 30s countdown.
                                    if payload.active {
                                        show_or_recreate_main_window(&forward_handle);
                                    }
                                    if main_alive {
                                        let _ =
                                            forward_handle.emit("routine:power_countdown", payload);
                                    }
                                }
                                CoreEvent::GameRuntime(payload) => {
                                    running_game =
                                        crate::discord_rpc::first_running_game_from_snapshot(
                                            payload,
                                        );
                                    if main_alive {
                                        let _ = forward_handle.emit("game:runtime", payload);
                                    }
                                }
                                CoreEvent::ActivityProgress(payload) => {
                                    if main_alive {
                                        let _ = forward_handle.emit("activity:progress", payload);
                                    }
                                }
                                CoreEvent::GameUpdaterProgress(payload) => {
                                    if main_alive {
                                        let _ =
                                            forward_handle.emit("game_updater:progress", payload);
                                    }
                                }
                                CoreEvent::GameVerifyDone(payload) => {
                                    if main_alive {
                                        let _ = forward_handle
                                            .emit("game_updater:verify_done", payload);
                                    }
                                }
                            }
                            false
                        }
                        Err(std::sync::mpsc::RecvTimeoutError::Timeout) => true,
                        Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
                    };

                    let current_input = crate::discord_rpc::RpcActivityInput {
                        active_run_game: active_run_game.clone(),
                        active_routine_name: active_routine_name.clone(),
                        active_routine_game: active_routine_game.clone(),
                        running_game: running_game.clone(),
                    };
                    let prefs = forward_core.ui_state.get().prefs;
                    let current_prefs_key = RpcPrefsKey::from_prefs(&prefs);

                    // While the WebView is unloaded in the tray, Rust owns Discord RPC & low-priority
                    // process state so presence and resource throttling stay seamlessly up to date.
                    let main_alive_now = forward_handle.get_webview_window("main").is_some();
                    if !main_alive_now {
                        let low_priority = prefs.lower_resource_usage_during_run
                            && (active_run_game.is_some()
                                || active_routine_id.is_some()
                                || running_game.is_some());
                        if low_priority != last_low_priority {
                            last_low_priority = low_priority;
                            let _ = crate::runner::set_process_low_priority_sync(low_priority);
                        }

                        let input_changed = current_input != last_rpc_input;
                        let prefs_changed = current_prefs_key != last_rpc_prefs;
                        let needs_reconnect = is_heartbeat
                            && !forward_core.discord_rpc.is_connected()
                            && crate::discord_rpc::derive_background_rpc_activity(
                                &prefs,
                                &current_input,
                            )
                            .is_some();

                        if input_changed
                            || prefs_changed
                            || needs_initial_tray_rpc
                            || needs_reconnect
                        {
                            needs_initial_tray_rpc = false;
                            rpc_worker.schedule(prefs, current_input.clone());
                        }
                    }

                    last_rpc_input = current_input;
                    last_rpc_prefs = current_prefs_key;
                }
            });

            // The loopback HTTP/SSE bridge (same CoreServices) auto-starts on desktop launch
            // only when `bridge_enabled` is true; users who do not use Remote Access can turn
            // it off so zero local port is opened. (`--headless-bridge` always starts above.)
            let asset_handle = app.handle().clone();
            let asset_resolver: AssetResolverFn = Arc::new(move |lookup: &str| {
                asset_handle
                    .asset_resolver()
                    .get(lookup.to_string())
                    .map(|asset| (asset.bytes.to_vec(), asset.mime_type.to_string()))
            });
            let exit_handle = app.handle().clone();
            let tray_handle = app.handle().clone();
            let bridge_hooks = DesktopBridgeHooks {
                on_exit: Some(Arc::new(move || exit_app_cleanly(&exit_handle))),
                on_minimize_to_tray: Some(Arc::new(move |enabled| {
                    sync_minimize_to_tray_from_prefs(&tray_handle, enabled);
                })),
            };
            web_bridge::register_desktop_bridge(core.clone(), Some(asset_resolver), bridge_hooks);
            if core.ui_state.get().bridge_enabled {
                std::thread::spawn(|| {
                    web_bridge::ensure_desktop_bridge_running();
                });
            }

            let show_i = MenuItem::with_id(app, "show", "Open Halcyon", true, None::<&str>)?;
            let run_all_i =
                MenuItem::with_id(app, "run_all", "Run all dailies", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Quit Halcyon", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &run_all_i, &quit_i])?;

            let mut tray_builder = TrayIconBuilder::with_id("halcyon-tray")
                .menu(&menu)
                .tooltip("Halcyon")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| {
                    if let Some(action) =
                        crate::win32_native::TrayMenuAction::from_menu_id(event.id.as_ref())
                    {
                        dispatch_tray_action(app, action);
                    }
                })
                .on_tray_icon_event(|tray, event| {
                    if should_open_window_on_tray_event(&event) {
                        show_or_recreate_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let tray = tray_builder.build(app)?;
            app.manage(TrayMenuHolder(menu));

            #[cfg(windows)]
            {
                let hook_app = app.handle().clone();
                match tray.with_inner_tray_icon(|inner| {
                    // Disable tray-icon's built-in right-click menu popup (which silently drops
                    // clicks when Shell_NotifyIconGetRect fails in Windows 11 overflow/elevated
                    // mode and omits UIPI allow-listing for WM_USER_TRAYICON) and handle tray
                    // notifications directly via our Win32 subclass hook.
                    inner.set_show_menu_on_right_click(false);
                    inner.window_handle() as isize
                }) {
                    Ok(hwnd) if hwnd != 0 => {
                        let installed = crate::win32_native::install_tray_window_hook(
                            hwnd,
                            Box::new(move |action| dispatch_tray_action(&hook_app, action)),
                        );
                        if !installed {
                            eprintln!(
                                "[halcyon] failed to install Win32 tray hook; falling back to default tray menu"
                            );
                            let _ = tray.with_inner_tray_icon(|inner| {
                                inner.set_show_menu_on_right_click(true);
                            });
                        }
                    }
                    Ok(_) => {
                        eprintln!(
                            "[halcyon] tray icon returned null HWND; keeping default tray menu"
                        );
                        let _ = tray.with_inner_tray_icon(|inner| {
                            inner.set_show_menu_on_right_click(true);
                        });
                    }
                    Err(err) => {
                        eprintln!("[halcyon] failed to access inner tray icon handle: {err}");
                    }
                }
            }
            #[cfg(not(windows))]
            let _ = tray;

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            match event {
                WindowEvent::Resized(size) => {
                    // On Windows, minimizing to taskbar reports 0x0; relax process polling while minimized
                    let visible = (size.width > 0 && size.height > 0)
                        && window.is_visible().unwrap_or(true);
                    crate::game_tracker::set_main_window_visible(visible);
                }
                WindowEvent::CloseRequested { .. } => {
                    let behavior = window.state::<WindowBehaviorState>();
                    if behavior.should_close_to_tray(is_alt_f4_pressed()) {
                        // Allow the WebViewWindow to close and destroy cleanly so WebView2 tears
                        // down all msedgewebview2.exe processes; RunEvent::ExitRequested keeps
                        // the Rust tray host alive while !allow_exit.
                        crate::game_tracker::set_main_window_visible(false);
                    } else {
                        exit_app_cleanly(window.app_handle());
                    }
                }
                WindowEvent::Destroyed => {
                    crate::game_tracker::set_main_window_visible(false);
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            set_minimize_to_tray,
            quit_app,
            set_window_size_preset,
            set_process_low_priority,
            set_discord_rpc,
            clear_discord_rpc,
            open_account_login,
            cancel_account_login,
            get_game_display_lang,
            save_game_display_lang,
            get_full_game_settings,
            save_full_game_settings,
            get_bot_env_profile,
            scan_environment,
            get_run_history,
            read_run_log,
            read_bot_log,
            get_log_sessions,
            export_log_text_to_file,
            read_screenshot_base64,
            capture_desktop_screen_base64,
            list_screenshots,
            open_automation_folder,
            launch_bot_updater,
            launch_game,
            check_bot_updates,
            check_halcyon_update,
            install_halcyon_update,
            get_runner_status,
            run_dailies,
            stop_dailies,
            cleanup_processes,
            get_schedule,
            set_schedule,
            get_bot_config,
            save_bot_config,
            list_bettergi_avatars,
            list_bettergi_bosses,
            list_bettergi_combat_strategies,
            load_bettergi_combat_strategy,
            save_bettergi_combat_strategy,
            delete_bettergi_combat_strategy,
            get_autostart_status,
            set_autostart,
            get_hoyolab_status,
            save_hoyolab_cookie,
            set_hoyolab_account,
            disconnect_hoyolab,
            fetch_hoyolab_notes,
            fetch_hoyolab_endgame,
            fetch_active_redeem_codes,
            redeem_hoyolab_code,
            get_pity_summary,
            sync_pity_from_webcache,
            get_hoyolab_checkin_status,
            claim_hoyolab_checkin,
            get_paths_config,
            save_paths_config,
            auto_detect_paths,
            check_system_dependencies,
            install_dependency,
            export_halcyon_backup,
            export_halcyon_backup_to_file,
            import_halcyon_backup,
            get_endfield_status,
            save_endfield_token,
            set_endfield_account,
            disconnect_endfield,
            fetch_endfield_notes,
            claim_endfield_attendance,
            get_nikke_status,
            save_nikke_cookie,
            disconnect_nikke,
            fetch_nikke_notes,
            get_morimens_status,
            save_morimens_uid,
            select_morimens_uid,
            remove_morimens_uid,
            disconnect_morimens,
            fetch_morimens_profile,
            get_wuwa_status,
            wuwa_login,
            open_wuwa_geetest,
            fetch_wuwa_profile,
            sync_wuwa_convene,
            get_wuwa_convene_cache,
            disconnect_wuwa,
            get_fgo_status,
            save_fgo_account,
            disconnect_fgo,
            fetch_fgo_profile,
            update_fgo_ap,
            search_fgo_servants,
            fetch_fgo_servant_detail,
            list_fgo_battle_plans,
            load_fgo_battle_plan,
            save_fgo_battle_plan,
            delete_fgo_battle_plan,
            get_silver_palace_install,
            fetch_silver_palace_news,
            check_silver_palace_launcher,
            fetch_hoyo_profile,
            fetch_hoyo_character_detail,
            fetch_hoyo_ledgers,
            fetch_arknights_profile,
            get_cached_arknights_profile,
            fetch_endfield_profile,
            fetch_nikke_profile,
            fetch_nikke_character_detail,
            get_game_runtime_status,
            stop_game,
            get_arknights_status,
            send_arknights_email_code,
            verify_arknights_email_code,
            save_arknights_token,
            disconnect_arknights,
            fetch_arknights_notes,
            get_webhook_config,
            save_webhook_config,
            test_discord_webhook,
            send_stamina_alert,
            send_stamina_digest,
            send_endgame_alert,
            get_ui_state,
            update_game_selection,
            save_ui_state,
            get_remote_access_status,
            set_tailscale_serve,
            set_bridge_enabled,
            get_bridge_pairing_url,
            list_routines,
            dry_run_routine,
            save_routine,
            delete_routine,
            get_routine_schedule,
            sync_routine_schedule,
            run_routine,
            stop_routine,
            get_active_routine,
            recover_interrupted_overrides,
            cancel_power_action,
            execute_power_action_now,
            pick_folder,
            set_workspace_root,
            get_install_status,
            install_halcyon,
            handoff_to_installed_halcyon,
            uninstall_halcyon,
            migrate_legacy_install,
            get_admin_mode_status,
            set_admin_mode,
            relaunch_as_admin,
            check_game_update,
            check_all_game_updates,
            start_game_update,
            verify_game_files,
            get_game_verify_report,
            pause_game_update,
            resume_game_update,
            cancel_game_update,
            get_game_updater_jobs,
            open_game_platform_updater,
            pause_bot_download,
            resume_bot_download,
            cancel_bot_download,
            bootstrap_app_state,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| match event {
            tauri::RunEvent::ExitRequested { api, .. } => {
                if app_handle
                    .try_state::<WindowBehaviorState>()
                    .is_some_and(|behavior| behavior.should_prevent_exit())
                {
                    api.prevent_exit();
                }
            }
            tauri::RunEvent::Exit => {
                if let Some(core) = app_handle.try_state::<CoreServices>() {
                    let _ = crate::discord_rpc::clear_discord_rpc_sync(&core.discord_rpc);
                    let _ = core.ui_state.flush();
                }
                if let Some(holder) = app_handle.try_state::<SingleInstanceHolder>() {
                    holder.release();
                }
            }
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::{
        screenshot_protocol_response, should_open_window_on_tray_event, window_preset_dimensions,
        WindowBehaviorState,
    };
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent, TrayIconId};

    fn header<'a>(resp: &'a tauri::http::Response<Vec<u8>>, name: &str) -> &'a str {
        resp.headers().get(name).and_then(|v| v.to_str().ok()).unwrap_or("")
    }

    #[test]
    fn exit_policy_keeps_app_alive_on_tray_close_and_exits_on_explicit_quit() {
        // Closing window with minimize_to_tray enabled destroys window to tray and blocks exit
        let state = WindowBehaviorState::new(true);
        assert!(state.should_close_to_tray(false));
        assert!(state.should_prevent_exit());

        // Alt+F4 bypasses tray close and triggers explicit exit
        assert!(!state.should_close_to_tray(true));
        state.mark_allow_exit();
        assert!(!state.should_prevent_exit());
    }

    #[test]
    fn exit_policy_exits_when_minimize_to_tray_is_disabled_or_tray_quit_invoked() {
        let disabled = WindowBehaviorState::new(false);
        assert!(!disabled.should_close_to_tray(false));
        assert!(disabled.should_prevent_exit());
        disabled.mark_allow_exit();
        assert!(!disabled.should_prevent_exit());

        // Toggling minimize_to_tray at runtime flips close behavior immediately
        let toggled = WindowBehaviorState::new(true);
        toggled.set_minimize_to_tray(false);
        assert!(!toggled.should_close_to_tray(false));
        toggled.set_minimize_to_tray(true);
        assert!(toggled.should_close_to_tray(false));
        // Tray "Quit" always allows exit even while minimize_to_tray is enabled
        toggled.mark_allow_exit();
        assert!(!toggled.should_prevent_exit());
    }

    #[test]
    fn tray_event_filter_opens_window_on_left_click_up_and_left_double_click() {
        let pos = tauri::PhysicalPosition::new(0.0, 0.0);
        let rect = tauri::Rect::default();
        let id = TrayIconId::new("halcyon-tray");

        assert!(should_open_window_on_tray_event(&TrayIconEvent::Click {
            id: id.clone(),
            position: pos,
            rect,
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
        }));
        assert!(should_open_window_on_tray_event(&TrayIconEvent::DoubleClick {
            id: id.clone(),
            position: pos,
            rect,
            button: MouseButton::Left,
        }));
        // Left down, right click, and right double-click must not open the window.
        assert!(!should_open_window_on_tray_event(&TrayIconEvent::Click {
            id: id.clone(),
            position: pos,
            rect,
            button: MouseButton::Left,
            button_state: MouseButtonState::Down,
        }));
        assert!(!should_open_window_on_tray_event(&TrayIconEvent::Click {
            id: id.clone(),
            position: pos,
            rect,
            button: MouseButton::Right,
            button_state: MouseButtonState::Up,
        }));
        assert!(!should_open_window_on_tray_event(&TrayIconEvent::DoubleClick {
            id,
            position: pos,
            rect,
            button: MouseButton::Right,
        }));
    }

    #[test]
    fn window_preset_dimensions_match_expected_sizes() {
        assert_eq!(window_preset_dimensions("small"), (940.0, 620.0));
        assert_eq!(window_preset_dimensions("default"), (1180.0, 760.0));
        assert_eq!(window_preset_dimensions("unknown"), (1180.0, 760.0));
    }

    #[test]
    fn halcyon_shot_protocol_maps_thumb_errors_to_statuses_and_headers() {
        let cases: [(&str, Option<&str>, u16); 6] = [
            ("/thumb", None, 400),
            ("/thumb", Some("v=3"), 400),
            ("/thumb", Some("path=%E0%A4"), 400),
            ("/thumb", Some("path=..%5C..%5CWindows%5Cwin.ini&v=1"), 403),
            ("/thumb/", Some("path=C%3A%5CWindows%5Cwin.ini"), 403),
            ("/full", Some("path=x.png"), 404),
        ];
        for (path, query, status) in cases {
            let resp = screenshot_protocol_response(path, query);
            assert_eq!(resp.status().as_u16(), status, "{path}?{query:?}");
            assert_eq!(header(&resp, "cache-control"), "no-store", "errors are never cached");
            assert_eq!(header(&resp, "x-content-type-options"), "nosniff");
            assert!(header(&resp, "content-type").starts_with("application/json"));
            let body: serde_json::Value = serde_json::from_slice(resp.body()).unwrap();
            assert_eq!(body["ok"], false);
        }
    }
}
