use crate::{
    arknights_api::{self, ArknightsNotesResponse, ArknightsStatus},
    bot_config::{self, AutostartStatus},
    discord_rpc,
    discord_webhook::{self, StaminaDigestEntry, WebhookConfig},
    endfield_api::{self, EndfieldAttendanceResult, EndfieldNotesResponse, EndfieldStatus},
    fgo_api::{
        self, FgoApState, FgoNotesResponse, FgoServantDossier, FgoServantIndexEntry, FgoStatus,
    },
    game_registry::{self, BotEnvProfile, FullGameSettings, GameDisplayLangSettings},
    game_tracker::GameRuntimeSnapshot,
    game_updater::{self, GameUpdateInfo, GameUpdaterJobState, VerifyReport},
    hoyo_profile::{self, HoyoCharacterDetailResponse, HoyoLedgersBundle, HoyoProfileResponse},
    hoyolab::{
        self, EndgameSummaryResponse, HoyolabCheckinResult, HoyolabCheckinStatus,
        HoyolabNotesResponse, HoyolabStatus, RedeemCodeEntry, RedeemCodeResult,
    },
    morimens_api::{self, MorimensNotesResponse, MorimensStatus},
    nikke_api::{self, NikkeNotesResponse, NikkeStatus},
    pity_tracker::{self, GamePitySummary},
    routines::{
        self, ActiveRoutineRun, OverrideRecoveryReport, PowerCountdownEvent, RoutineDocument,
        RoutineDryRunResult, RoutineScheduleStatus,
    },
    runner::{
        self, ActiveRun, BotUpdateInfo, EnvironmentScan, HalcyonUpdateInfo, LogFileContent,
        LogSession, RunHistoryResponse, ScheduleInfo, ScreenshotEntry,
    },
    setup_manager::{self, BackupExportFileResult, BackupImportResult, PathsConfig, SystemSetupReport},
    silver_palace_api::{
        self, SilverPalaceInstallInfo, SilverPalaceLauncherCheck, SilverPalaceNewsResponse,
    },
    skport_nikke_profile::{
        self, ArknightsProfile, ArknightsProfileResponse, EndfieldProfileResponse,
        NikkeCharacterDetailResponse, NikkeProfileResponse,
    },
    ui_state::{self, RemoteAccessStatus},
    wuwa_api::{
        self, WuwaConveneSummary, WuwaGeetestResult, WuwaLoginResponse, WuwaProfile, WuwaStatus,
    },
    CoreServices,
};
use serde::Serialize;
use serde_json::Value;
use std::sync::Arc;
use tauri::State;

async fn run_blocking<T, F>(label: &str, f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| format!("{label}: {e}"))?
}

async fn run_blocking_ok<T, F>(f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> T + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[cfg(windows)]
fn webview_owner_hwnd(window: &tauri::WebviewWindow) -> Option<isize> {
    window.hwnd().ok().map(|h| h.0 as isize)
}

#[cfg(not(windows))]
fn webview_owner_hwnd(_window: &tauri::WebviewWindow) -> Option<isize> {
    None
}

/// Declarative boilerplate eliminator for blocking `#[tauri::command]` wrappers.
/// Preserves exact command names, snake_case parameter names (for Tauri JS camelCase mapping),
/// return types, and join-error prefixes.
macro_rules! blocking_cmd {
    () => {};

    // Fallible sync body with State<'_, CoreServices> + custom join-error label
    (
        $(#[$meta:meta])*
        $vis:vis fn $name:ident ( $core:ident : State<'_, CoreServices> $(, $arg:ident : $ty:ty)* $(,)? ) -> Result<$ret:ty, String>
            err $label:literal { $(let $var:ident = $init:expr;)* => $body:expr };
        $($rest:tt)*
    ) => {
        $(#[$meta])*
        #[tauri::command]
        $vis async fn $name( $core : State<'_, CoreServices> $(, $arg : $ty)* ) -> Result<$ret, String> {
            $(let $var = $init;)*
            run_blocking($label, move || $body).await
        }
        blocking_cmd!($($rest)*);
    };

    // Fallible sync body with State<'_, CoreServices>
    (
        $(#[$meta:meta])*
        $vis:vis fn $name:ident ( $core:ident : State<'_, CoreServices> $(, $arg:ident : $ty:ty)* $(,)? ) -> Result<$ret:ty, String>
            { $(let $var:ident = $init:expr;)* => $body:expr };
        $($rest:tt)*
    ) => {
        $(#[$meta])*
        #[tauri::command]
        $vis async fn $name( $core : State<'_, CoreServices> $(, $arg : $ty)* ) -> Result<$ret, String> {
            $(let $var = $init;)*
            run_blocking("Task failed", move || $body).await
        }
        blocking_cmd!($($rest)*);
    };

    // Infallible sync body with State<'_, CoreServices>, wrapped into Result<T, String>
    (
        $(#[$meta:meta])*
        $vis:vis fn $name:ident ( $core:ident : State<'_, CoreServices> $(, $arg:ident : $ty:ty)* $(,)? ) -> ok $ret:ty
            { $(let $var:ident = $init:expr;)* => $body:expr };
        $($rest:tt)*
    ) => {
        $(#[$meta])*
        #[tauri::command]
        $vis async fn $name( $core : State<'_, CoreServices> $(, $arg : $ty)* ) -> Result<$ret, String> {
            $(let $var = $init;)*
            run_blocking_ok(move || $body).await
        }
        blocking_cmd!($($rest)*);
    };

    // Fallible sync body with custom join-error label
    (
        $(#[$meta:meta])*
        $vis:vis fn $name:ident ( $($arg:ident : $ty:ty),* $(,)? ) -> Result<$ret:ty, String>
            err $label:literal => $body:expr;
        $($rest:tt)*
    ) => {
        $(#[$meta])*
        #[tauri::command]
        $vis async fn $name( $($arg : $ty),* ) -> Result<$ret, String> {
            run_blocking($label, move || $body).await
        }
        blocking_cmd!($($rest)*);
    };

    // Fallible sync body -> Result<T, String>
    (
        $(#[$meta:meta])*
        $vis:vis fn $name:ident ( $($arg:ident : $ty:ty),* $(,)? ) -> Result<$ret:ty, String> => $body:expr;
        $($rest:tt)*
    ) => {
        $(#[$meta])*
        #[tauri::command]
        $vis async fn $name( $($arg : $ty),* ) -> Result<$ret, String> {
            run_blocking("Task failed", move || $body).await
        }
        blocking_cmd!($($rest)*);
    };

    // Infallible sync body wrapped into Result<T, String>
    (
        $(#[$meta:meta])*
        $vis:vis fn $name:ident ( $($arg:ident : $ty:ty),* $(,)? ) -> ok $ret:ty => $body:expr;
        $($rest:tt)*
    ) => {
        $(#[$meta])*
        #[tauri::command]
        $vis async fn $name( $($arg : $ty),* ) -> Result<$ret, String> {
            run_blocking_ok(move || $body).await
        }
        blocking_cmd!($($rest)*);
    };

    // Infallible sync body returning T directly with fallback on join failure
    (
        $(#[$meta:meta])*
        $vis:vis fn $name:ident ( $($arg:ident : $ty:ty),* $(,)? ) -> $ret:ty => $body:expr, fallback $fallback:expr;
        $($rest:tt)*
    ) => {
        $(#[$meta])*
        #[tauri::command]
        $vis async fn $name( $($arg : $ty),* ) -> $ret {
            tauri::async_runtime::spawn_blocking(move || $body)
                .await
                .unwrap_or_else(|_| $fallback)
        }
        blocking_cmd!($($rest)*);
    };
}

/* ===========================
   RUNNER COMMANDS
=========================== */

blocking_cmd! {
    pub fn scan_environment() -> ok EnvironmentScan => runner::scan_environment_sync();
    pub fn get_run_history() -> ok RunHistoryResponse => runner::get_run_history_sync();
    pub fn read_run_log(path: String) -> Result<LogFileContent, String> => runner::read_run_log_sync(path);
    pub fn read_bot_log(game: String) -> Result<LogFileContent, String> => runner::read_bot_log_sync(game);
    pub fn get_log_sessions(
        game: Option<String>,
        run_file: Option<String>,
    ) -> Result<Vec<LogSession>, String> => runner::get_log_sessions_sync(game.as_deref(), run_file.as_deref());
    pub fn export_log_text_to_file(
        default_filename: String,
        content: String,
    ) -> Result<Option<String>, String> => runner::export_log_text_to_file_sync(&default_filename, &content);
    pub fn open_automation_folder() -> Result<(), String> => runner::open_automation_folder_sync();
    pub fn launch_bot_updater(
        core: State<'_, CoreServices>,
        game: String,
        method: Option<String>,
        mirror: Option<String>,
    ) -> Result<String, String> err "Update task failed" {
        let events = core.events.clone();
        => runner::launch_bot_updater_sync(game, method, mirror, Some(events))
    };
    pub fn set_process_low_priority(low: bool) -> Result<(), String> => runner::set_process_low_priority_sync(low);
    pub fn list_screenshots() -> ok Vec<ScreenshotEntry> => runner::list_screenshots_sync();
    pub fn check_bot_updates() -> ok Vec<BotUpdateInfo> => runner::check_bot_updates_sync();
    pub fn read_screenshot_base64(path: String) -> Result<String, String> => runner::read_screenshot_base64_sync(path);
    pub fn capture_desktop_screen_base64() -> Result<String, String> => runner::capture_desktop_screen_base64_sync();
    pub fn launch_game(game: String) -> Result<String, String> => runner::launch_game_sync(game);
    pub fn run_dailies(core: State<'_, CoreServices>, game: String) -> Result<ActiveRun, String> {
        let events = core.events.clone();
        let runner_state = Arc::clone(&core.runner);
        let hide_bot_windows = core.ui_state.get().prefs.hide_bot_windows;
        => runner::start_run_internal(events, &runner_state, game, hide_bot_windows)
    };
    pub fn stop_dailies(core: State<'_, CoreServices>) -> Result<(), String> {
        let runner_state = Arc::clone(&core.runner);
        => runner::stop_dailies_internal(&runner_state)
    };
    pub fn cleanup_processes() -> Result<String, String> => runner::cleanup_processes_sync();
    pub fn get_schedule() -> ok ScheduleInfo => runner::get_schedule_sync();
    pub fn set_schedule(
        mode: String,
        time: String,
        target_kind: Option<String>,
        routine_id: Option<String>,
    ) -> Result<ScheduleInfo, String> => runner::set_schedule_sync(mode, time, target_kind, routine_id);
    pub fn check_halcyon_update() -> HalcyonUpdateInfo => runner::check_halcyon_update_sync(), fallback HalcyonUpdateInfo {
        current_version: runner::HALCYON_DISPLAY_VERSION.to_string(),
        latest_version: Some(runner::HALCYON_DISPLAY_VERSION.to_string()),
        update_available: false,
        release_url: "https://github.com/halcyonhub/Halcyon/releases".to_string(),
        release_notes: None,
        published_at: None,
        error: Some("Update check failed".to_string()),
    };
}

#[tauri::command]
pub fn get_runner_status(core: State<'_, CoreServices>) -> Option<ActiveRun> {
    runner::get_runner_status_sync(&core.runner)
}

#[tauri::command]
pub async fn install_halcyon_update(
    app: tauri::AppHandle,
    core: State<'_, CoreServices>,
) -> Result<String, String> {
    let sink = core.events.clone();
    let outcome = run_blocking("Task failed", move || {
        runner::install_halcyon_update_sync(Some(&sink))
    })
    .await?;

    // Only a launched installer is waiting on this process; a cancelled update keeps
    // Halcyon running.
    if outcome.requires_exit() {
        // Allow the IPC response and toast to settle before exiting so NSIS can cleanly
        // replace halcyon.exe.
        let app_handle = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(750));
            crate::exit_app_cleanly(&app_handle);
        });
    }

    Ok(outcome.into_message())
}

/* ===========================
   BOT CONFIG & AUTOSTART
=========================== */

blocking_cmd! {
    pub fn get_bot_config(game: String) -> Result<Value, String> => bot_config::get_bot_config_sync(&game);
    pub fn save_bot_config(game: String, settings: Value) -> Result<(), String> => bot_config::save_bot_config_sync(&game, settings);
    pub fn list_bettergi_avatars() -> Result<Vec<bot_config::BetterGiAvatarInfo>, String> => bot_config::list_bettergi_avatars_sync();
    pub fn list_bettergi_bosses() -> Result<Vec<String>, String> => bot_config::list_bettergi_bosses_sync();
    pub fn list_bettergi_combat_strategies() -> Result<Vec<bot_config::BetterGiStrategySummary>, String> => bot_config::list_bettergi_combat_strategies_sync();
    pub fn load_bettergi_combat_strategy(name: String) -> Result<bot_config::BetterGiCombatStrategy, String> => bot_config::load_bettergi_combat_strategy_sync(&name);
    pub fn save_bettergi_combat_strategy(
        name: String,
        raw_text: String,
        set_active: bool,
    ) -> Result<bot_config::BetterGiStrategySummary, String> => bot_config::save_bettergi_combat_strategy_sync(&name, &raw_text, set_active);
    pub fn delete_bettergi_combat_strategy(name: String) -> Result<(), String> => bot_config::delete_bettergi_combat_strategy_sync(&name);
    pub fn get_autostart_status() -> ok AutostartStatus => bot_config::get_autostart_sync();
    pub fn set_autostart(enabled: bool) -> Result<AutostartStatus, String> => bot_config::set_autostart_sync(enabled);
}

/* ===========================
   DISCORD RPC & WEBHOOKS
=========================== */

blocking_cmd! {
    pub fn set_discord_rpc(
        core: State<'_, CoreServices>,
        enabled: bool,
        client_id: Option<String>,
        details: String,
        activity_state: String,
        large_image: Option<String>,
        large_text: Option<String>,
        small_image: Option<String>,
        small_text: Option<String>,
        buttons: Option<Vec<discord_rpc::RpcButton>>,
    ) -> Result<bool, String> err "Discord RPC task failed" {
        let rpc = Arc::clone(&core.discord_rpc);
        => discord_rpc::set_discord_rpc_sync(
            &rpc,
            enabled,
            client_id,
            details,
            activity_state,
            large_image,
            large_text,
            small_image,
            small_text,
            buttons,
        )
    };
    pub fn clear_discord_rpc(core: State<'_, CoreServices>) -> Result<(), String> err "Discord RPC clear task failed" {
        let rpc = Arc::clone(&core.discord_rpc);
        => discord_rpc::clear_discord_rpc_sync(&rpc)
    };
    pub fn get_webhook_config() -> WebhookConfig => discord_webhook::load_config_sync(), fallback WebhookConfig::default();
    pub fn save_webhook_config(config: WebhookConfig) -> Result<WebhookConfig, String> => discord_webhook::save_webhook_config_sync(config);
    pub fn test_discord_webhook(
        url: Option<String>,
        kind: Option<String>,
        config: Option<WebhookConfig>,
    ) -> Result<String, String> => discord_webhook::test_discord_webhook_sync(url, kind, config);
    pub fn send_stamina_alert(
        game: String,
        resource_name: String,
        current: i32,
        max: i32,
        recovery_sec: i64,
    ) -> Result<bool, String> => discord_webhook::send_stamina_alert_sync(game, resource_name, current, max, recovery_sec);
    pub fn send_stamina_digest(entries: Vec<StaminaDigestEntry>) -> Result<bool, String> => discord_webhook::send_stamina_digest_sync(entries);
    pub fn send_endgame_alert(
        game: String,
        mode_name: String,
        progress_label: String,
        hours_left: i64,
    ) -> Result<bool, String> => discord_webhook::send_endgame_alert_sync(game, mode_name, progress_label, hours_left);
}

/* ===========================
   GAME REGISTRY SETTINGS
=========================== */

blocking_cmd! {
    pub fn get_full_game_settings(game: String) -> Result<FullGameSettings, String> => game_registry::get_full_game_settings_sync(&game);
    pub fn save_full_game_settings(settings: FullGameSettings) -> Result<(), String> => game_registry::save_full_game_settings_sync(settings);
    pub fn get_game_display_lang(game: String) -> Result<GameDisplayLangSettings, String> => game_registry::get_game_display_lang_sync(&game);
    pub fn save_game_display_lang(settings: GameDisplayLangSettings) -> Result<(), String> => game_registry::save_game_display_lang_sync(settings);
    pub fn get_bot_env_profile(game: String) -> ok BotEnvProfile => game_registry::resolve_bot_env_profile_sync(&game);
}

/* ===========================
   IN-APP BROWSER ACCOUNT SIGN-IN
=========================== */

blocking_cmd! {
    pub fn open_account_login(
        app: tauri::AppHandle,
        provider: String,
    ) -> Result<String, String> err "Sign-in task failed" => crate::browser_login::open_account_login_blocking(app, provider);
}

#[tauri::command]
pub fn cancel_account_login(app: tauri::AppHandle) {
    crate::browser_login::cancel_account_login_impl(&app);
}

/* ===========================
   HOYOLAB / PITY
=========================== */

blocking_cmd! {
    pub fn get_hoyolab_status() -> ok HoyolabStatus => hoyolab::get_hoyolab_status_sync();
    pub fn save_hoyolab_cookie(cookie: String) -> Result<HoyolabStatus, String> => hoyolab::save_hoyolab_cookie_sync(cookie);
    pub fn set_hoyolab_account(game: String, uid: String) -> Result<HoyolabStatus, String> => hoyolab::set_hoyolab_account_sync(game, uid);
    pub fn disconnect_hoyolab() -> Result<(), String> => hoyolab::disconnect_hoyolab_sync();
    pub fn fetch_hoyolab_notes(force_refresh: Option<bool>) -> ok HoyolabNotesResponse => hoyolab::fetch_hoyolab_notes_cached_sync(force_refresh);
    pub fn get_hoyolab_checkin_status() -> ok HoyolabCheckinStatus => hoyolab::get_hoyolab_checkin_status_sync();
    pub fn claim_hoyolab_checkin(game: String) -> Result<HoyolabCheckinResult, String> => hoyolab::claim_hoyolab_checkin_sync(game);
    pub fn fetch_hoyolab_endgame(force_refresh: Option<bool>) -> ok EndgameSummaryResponse => hoyolab::fetch_hoyolab_endgame_cached_sync(force_refresh);
    pub fn fetch_active_redeem_codes() -> ok Vec<RedeemCodeEntry> => hoyolab::fetch_active_redeem_codes_sync();
    pub fn redeem_hoyolab_code(game: String, code: String) -> Result<RedeemCodeResult, String> => hoyolab::redeem_hoyolab_code_sync(game, code);
    pub fn get_pity_summary() -> ok Vec<GamePitySummary> => pity_tracker::get_pity_summary_sync();
    pub fn sync_pity_from_webcache(game: String) -> Result<GamePitySummary, String> => pity_tracker::sync_pity_from_webcache_sync(game);
}

/* ===========================
   ENDFIELD / NIKKE / ARKNIGHTS
=========================== */

blocking_cmd! {
    pub fn get_endfield_status() -> ok EndfieldStatus => endfield_api::get_endfield_status_sync();
    pub fn save_endfield_token(token: String) -> Result<EndfieldStatus, String> => endfield_api::save_endfield_token_sync(token);
    pub fn set_endfield_account(role_id: String) -> Result<EndfieldStatus, String> => endfield_api::set_endfield_account_sync(role_id);
    pub fn disconnect_endfield() -> Result<(), String> => endfield_api::disconnect_endfield_sync();
    pub fn fetch_endfield_notes() -> ok EndfieldNotesResponse => endfield_api::fetch_endfield_notes_sync();
    pub fn claim_endfield_attendance() -> Result<EndfieldAttendanceResult, String> => endfield_api::claim_endfield_attendance_sync();
    pub fn get_nikke_status() -> NikkeStatus => nikke_api::get_nikke_status_sync(), fallback NikkeStatus {
        connected: false,
        account: None,
    };
    pub fn save_nikke_cookie(cookie: String) -> Result<NikkeStatus, String> => nikke_api::save_nikke_cookie_sync(cookie);
    pub fn disconnect_nikke() -> Result<(), String> => nikke_api::disconnect_nikke_sync();
    pub fn fetch_nikke_notes() -> NikkeNotesResponse => nikke_api::fetch_nikke_notes_sync(), fallback NikkeNotesResponse {
        connected: false,
        fetched_at: String::new(),
        note: None,
        error: Some("Failed to fetch BlaBlaLink notes".to_string()),
    };
    pub fn get_arknights_status() -> ArknightsStatus => arknights_api::get_arknights_status_sync(), fallback ArknightsStatus {
        connected: false,
        account: None,
    };
    pub fn send_arknights_email_code(email: String, server: Option<String>) -> Result<(), String> => arknights_api::send_arknights_email_code_sync(email, server);
    pub fn verify_arknights_email_code(
        email: String,
        code: String,
        server: Option<String>,
    ) -> Result<ArknightsStatus, String> => arknights_api::verify_arknights_email_code_sync(email, code, server);
    pub fn save_arknights_token(
        channel_uid: String,
        token: String,
        server: Option<String>,
    ) -> Result<ArknightsStatus, String> => arknights_api::save_arknights_token_sync(channel_uid, token, server);
    pub fn disconnect_arknights() -> Result<(), String> => arknights_api::disconnect_arknights_sync();
    pub fn fetch_arknights_notes() -> ArknightsNotesResponse => arknights_api::fetch_arknights_notes_sync(), fallback ArknightsNotesResponse {
        connected: false,
        fetched_at: String::new(),
        note: None,
        error: Some("Failed to query Arknights status".to_string()),
    };
}

/* ===========================
   SETUP & BACKUP
=========================== */

blocking_cmd! {
    pub fn get_paths_config() -> PathsConfig => setup_manager::load_paths_config_sync(), fallback PathsConfig::default();
    pub fn save_paths_config(config: PathsConfig) -> Result<PathsConfig, String> => setup_manager::save_and_reload_paths_config_sync(config);
    pub fn auto_detect_paths() -> Result<PathsConfig, String> => setup_manager::auto_detect_paths_sync();
    pub fn check_system_dependencies() -> SystemSetupReport => setup_manager::check_system_dependencies_sync(), fallback SystemSetupReport {
        winget_available: false,
        items: Vec::new(),
    };
    pub fn install_dependency(core: State<'_, CoreServices>, id: String) -> Result<String, String> {
        let events = core.events.clone();
        => {
            let alias = format!("install_dep:{id}");
            let _dl_guard =
                crate::http_client::register_download_control_with_aliases(&id, &[alias.as_str()]);
            setup_manager::install_dependency_sync(id, Some(events))
        }
    };
    pub fn export_halcyon_backup(passphrase: Option<String>) -> Result<String, String> => setup_manager::export_halcyon_backup_with_passphrase_sync(passphrase.as_deref());
    pub fn import_halcyon_backup(
        core: State<'_, CoreServices>,
        json_str: String,
        passphrase: Option<String>,
    ) -> Result<BackupImportResult, String> {
        // Import through the live store so the in-memory UI state is replaced too; otherwise
        // the next flush (or app exit) would write the pre-import state back over the backup.
        let store = core.ui_state.clone();
        => setup_manager::import_halcyon_backup_with_passphrase_store(
            &json_str,
            passphrase.as_deref(),
            &store,
        )
    };
}

#[tauri::command]
pub async fn export_halcyon_backup_to_file(
    window: tauri::WebviewWindow,
    default_filename: Option<String>,
    passphrase: Option<String>,
) -> Result<BackupExportFileResult, String> {
    let owner_hwnd = webview_owner_hwnd(&window);
    run_blocking("Task failed", move || {
        setup_manager::export_halcyon_backup_to_file_with_passphrase_and_options_sync(
            default_filename,
            owner_hwnd,
            passphrase.as_deref(),
        )
    })
    .await
}

/* ===========================
   UI STATE & REMOTE ACCESS
=========================== */

blocking_cmd! {
    pub fn get_ui_state(core: State<'_, CoreServices>) -> Result<Value, String> {
        let store = core.ui_state.clone();
        => store.get_json_value()
    };
    pub fn update_game_selection(core: State<'_, CoreServices>, change: ui_state::GameSelectionChange) -> Result<ui_state::GameSelection, String> {
        let store = core.ui_state.clone();
        => store.update_game_selection(change)
    };
    pub fn get_remote_access_status(core: State<'_, CoreServices>) -> ok RemoteAccessStatus {
        let store = core.ui_state.clone();
        => ui_state::query_remote_access_with_store(&store)
    };
    pub fn set_tailscale_serve(core: State<'_, CoreServices>, enabled: bool) -> Result<RemoteAccessStatus, String> {
        let store = core.ui_state.clone();
        => {
            // Serve proxies to the loopback bridge: turning Serve on automatically
            // enables and starts the bridge so remote clients work immediately.
            if enabled {
                store.update(|s| s.bridge_enabled = true);
                let _ = store.flush();
                crate::web_bridge::ensure_desktop_bridge_running();
            }
            ui_state::set_tailscale_serve_with_store(&store, enabled)
        }
    };
    /// Desktop-only toggle for the loopback HTTP/SSE bridge (`127.0.0.1:1422`).
    /// Disabling it closes the local listener immediately and turns off Tailscale Serve
    /// if it was actively proxying to port 1422.
    pub fn set_bridge_enabled(core: State<'_, CoreServices>, enabled: bool) -> Result<RemoteAccessStatus, String> {
        let store = core.ui_state.clone();
        => {
            store.update(|s| s.bridge_enabled = enabled);
            let _ = store.flush();
            if enabled {
                if !crate::web_bridge::ensure_desktop_bridge_running()
                    && !crate::web_bridge::is_bridge_running()
                {
                    let status = ui_state::query_remote_access_with_store(&store);
                    if !status.bridge_running {
                        return Err(format!(
                            "Could not start the local HTTP bridge on {} (port may already be in use).",
                            crate::web_bridge::BRIDGE_ADDR
                        ));
                    }
                    return Ok(status);
                }
            } else {
                ui_state::disable_tailscale_serve_if_active();
                crate::web_bridge::stop_bridge();
            }
            Ok(ui_state::query_remote_access_with_store(&store))
        }
    };
    /// The browser pairing link (`<base>/#token=<bridge token>`). Desktop-window only: the
    /// HTTP bridge refuses this command so the token is never served over the network.
    ///
    /// `base_url`, when given, must be one of this bridge's own addresses (see
    /// [`crate::web_bridge::validate_pairing_base_url`]); otherwise the best remote address is
    /// used: Tailscale HTTPS, then the Tailscale IP, then the loopback bridge.
    pub fn get_bridge_pairing_url(core: State<'_, CoreServices>, base_url: Option<String>) -> Result<String, String> {
        let store = core.ui_state.clone();
        => {
            let bridge_enabled = store.get().bridge_enabled;
            if !bridge_enabled && !crate::web_bridge::is_bridge_running() {
                return Err(
                    "The local HTTP bridge is disabled. Enable Local HTTP bridge first to generate a pairing link or QR code."
                        .to_string(),
                );
            }
            let base = match base_url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                Some(custom) => crate::web_bridge::validate_pairing_base_url(custom)?,
                None => {
                    let status = ui_state::query_remote_access_with_store(&store);
                    status
                        .https_url
                        .or(status.http_ip_url)
                        .unwrap_or(status.bridge_url)
                }
            };
            if bridge_enabled {
                crate::web_bridge::ensure_desktop_bridge_running();
            }
            crate::web_bridge::pairing_url(&base)
                .ok_or_else(|| "Bridge pairing token is unavailable.".to_string())
        }
    };
}

/* ===========================
   ROUTINES
=========================== */

blocking_cmd! {
    pub fn list_routines() -> Result<Vec<RoutineDocument>, String> => routines::load_routines_sync();
    pub fn dry_run_routine(routine: RoutineDocument) -> Result<RoutineDryRunResult, String> => routines::dry_run_routine_sync(routine);
    pub fn save_routine(routine: RoutineDocument) -> Result<RoutineDocument, String> => routines::save_routine_sync(routine);
    pub fn delete_routine(id: String) -> Result<(), String> => routines::delete_routine_sync(id);
    pub fn get_routine_schedule(routine_id: String) -> Result<RoutineScheduleStatus, String> => routines::get_routine_schedule_sync(routine_id);
    pub fn sync_routine_schedule(routine_id: String) -> Result<RoutineScheduleStatus, String> => routines::sync_routine_schedule_sync(routine_id);
    pub fn run_routine(core: State<'_, CoreServices>, routine_id: String) -> Result<ActiveRoutineRun, String> {
        let events = core.events.clone();
        let runner_state = Arc::clone(&core.runner);
        let ui_state = core.ui_state.clone();
        => routines::start_routine_internal(events, &runner_state, ui_state, routine_id)
    };
    pub fn stop_routine(core: State<'_, CoreServices>) -> Result<(), String> {
        let runner_state = Arc::clone(&core.runner);
        => routines::stop_routine_internal(&runner_state)
    };
    pub fn recover_interrupted_overrides(core: State<'_, CoreServices>) -> Result<OverrideRecoveryReport, String> {
        let routines_state = Arc::clone(&core.routines);
        => routines::recover_interrupted_overrides_sync(&routines_state)
    };
}

#[tauri::command]
pub fn get_active_routine(core: State<'_, CoreServices>) -> Option<ActiveRoutineRun> {
    routines::get_active_routine_sync(&core.runner)
}

#[tauri::command]
pub fn cancel_power_action(core: State<'_, CoreServices>) -> Result<(), String> {
    routines::cancel_power_action_internal(&core.runner)
}

#[tauri::command]
pub fn execute_power_action_now(core: State<'_, CoreServices>) -> Result<(), String> {
    routines::execute_power_action_now_internal(&core.runner)
}

/* ===========================
   MORIMENS (EREMORA) COMMANDS
=========================== */

blocking_cmd! {
    pub fn get_morimens_status() -> ok MorimensStatus => morimens_api::get_morimens_status_sync();
    pub fn save_morimens_uid(uid: String) -> Result<MorimensStatus, String> => morimens_api::save_morimens_uid_sync(uid);
    pub fn select_morimens_uid(uid: String) -> Result<MorimensStatus, String> => morimens_api::select_morimens_uid_sync(uid);
    pub fn remove_morimens_uid(uid: String) -> Result<MorimensStatus, String> => morimens_api::remove_morimens_uid_sync(uid);
    pub fn disconnect_morimens() -> Result<(), String> => morimens_api::disconnect_morimens_sync();
    pub fn fetch_morimens_profile(force_refresh: Option<bool>) -> ok MorimensNotesResponse => morimens_api::fetch_morimens_profile_cached_sync(force_refresh);
}

/* ===========================
   WUTHERING WAVES (KURO LAUNCHER API & CONVENE PITY)
=========================== */

blocking_cmd! {
    pub fn get_wuwa_status() -> ok WuwaStatus => wuwa_api::get_wuwa_status_sync();
    pub fn wuwa_login(
        email: String,
        password: String,
        region: Option<String>,
        geetest: Option<WuwaGeetestResult>,
    ) -> Result<WuwaLoginResponse, String> => wuwa_api::wuwa_login_sync(email, password, region, geetest);
    pub fn open_wuwa_geetest(
        app: tauri::AppHandle,
        lang: Option<String>,
    ) -> Result<WuwaGeetestResult, String> err "Verification task failed" => crate::browser_login::open_wuwa_geetest_blocking(app, lang);
    pub fn fetch_wuwa_profile(force_refresh: Option<bool>) -> Result<WuwaProfile, String> => wuwa_api::fetch_wuwa_profile_sync(force_refresh);
    pub fn sync_wuwa_convene(manual_url: Option<String>) -> Result<WuwaConveneSummary, String> => wuwa_api::sync_wuwa_convene_sync(manual_url);
    pub fn get_wuwa_convene_cache() -> ok Option<WuwaConveneSummary> => wuwa_api::get_wuwa_convene_cache_sync();
    pub fn disconnect_wuwa() -> Result<(), String> => wuwa_api::disconnect_wuwa_sync();
}

/* ===========================
   FATE/GRAND ORDER (RAYSHIFT & ATLAS ACADEMY)
=========================== */

blocking_cmd! {
    pub fn get_fgo_status() -> ok FgoStatus => fgo_api::get_fgo_status_sync();
    pub fn save_fgo_account(
        region: String,
        friend_code: String,
        master_name: Option<String>,
        master_level: Option<i64>,
    ) -> Result<FgoStatus, String> => fgo_api::save_fgo_account_sync(&region, &friend_code, master_name, master_level);
    pub fn disconnect_fgo() -> Result<(), String> => fgo_api::disconnect_fgo_sync();
    pub fn fetch_fgo_profile(force_refresh: Option<bool>) -> ok FgoNotesResponse => fgo_api::fetch_fgo_profile_sync(force_refresh);
    pub fn update_fgo_ap(current_ap: i32, max_ap: Option<i32>) -> Result<FgoApState, String> => fgo_api::update_fgo_ap_sync(current_ap, max_ap);
    pub fn search_fgo_servants(
        query: String,
        class_name: Option<String>,
        rarity: Option<u8>,
        region: Option<String>,
    ) -> Result<Vec<FgoServantIndexEntry>, String> => fgo_api::search_fgo_servants_sync(
        &query,
        class_name.as_deref(),
        rarity,
        region.as_deref(),
    );
    pub fn fetch_fgo_servant_detail(
        collection_no: i64,
        region: Option<String>,
    ) -> Result<FgoServantDossier, String> => fgo_api::fetch_fgo_servant_detail_sync(collection_no, region.as_deref());
}

/* ===========================
   SILVER PALACE (LOCAL INSTALL & ELEMENTA PUBLIC API)
=========================== */

blocking_cmd! {
    pub fn get_silver_palace_install() -> ok SilverPalaceInstallInfo => silver_palace_api::get_silver_palace_install_sync();
    pub fn fetch_silver_palace_news(force_refresh: Option<bool>) -> ok SilverPalaceNewsResponse => silver_palace_api::fetch_silver_palace_news_sync(force_refresh.unwrap_or(false));
    pub fn check_silver_palace_launcher(force_refresh: Option<bool>) -> ok SilverPalaceLauncherCheck => silver_palace_api::check_silver_palace_launcher_sync(force_refresh.unwrap_or(false));
}

/* ===========================
   UNIFIED PER-GAME PROFILE COMMANDS
=========================== */

blocking_cmd! {
    pub fn fetch_hoyo_profile(game: String) -> ok HoyoProfileResponse => hoyo_profile::fetch_hoyo_profile_sync(&game);
    pub fn fetch_hoyo_character_detail(game: String, character_id: i64) -> ok HoyoCharacterDetailResponse => hoyo_profile::fetch_hoyo_character_detail_sync(&game, character_id);
    pub fn fetch_hoyo_ledgers() -> Result<HoyoLedgersBundle, String> => hoyo_profile::fetch_hoyo_ledgers();
    pub fn fetch_arknights_profile() -> ok ArknightsProfileResponse => arknights_api::fetch_arknights_profile_sync();
    pub fn get_cached_arknights_profile() -> ok Option<ArknightsProfile> => skport_nikke_profile::load_arknights_profile_cache().map(|(_, profile)| profile);
    pub fn fetch_endfield_profile() -> ok EndfieldProfileResponse => endfield_api::fetch_endfield_profile_sync();
    pub fn fetch_nikke_profile() -> ok NikkeProfileResponse => nikke_api::fetch_nikke_profile_sync();
    pub fn fetch_nikke_character_detail(name_code: i64) -> ok NikkeCharacterDetailResponse => nikke_api::fetch_nikke_character_detail_sync(name_code);
}

/* ===========================
   GAME RUNTIME & PLAYTIME TRACKER
=========================== */

blocking_cmd! {
    pub fn get_game_runtime_status(core: State<'_, CoreServices>) -> ok GameRuntimeSnapshot {
        let tracker = Arc::clone(&core.game_tracker);
        => tracker.snapshot()
    };
    pub fn stop_game(core: State<'_, CoreServices>, game: String) -> Result<String, String> {
        let tracker = Arc::clone(&core.game_tracker);
        let events = core.events.clone();
        => tracker.stop_game(&game, &events)
    };
}

/* ===========================
   MAAFGO BATTLE PLAN BUILDER
=========================== */

blocking_cmd! {
    pub fn list_fgo_battle_plans() -> Result<Vec<bot_config::FgoBattlePlanSummary>, String> => bot_config::list_fgo_battle_plans_sync();
    pub fn load_fgo_battle_plan(file_name: String) -> Result<bot_config::FgoBattlePlan, String> => bot_config::load_fgo_battle_plan_sync(file_name);
    pub fn save_fgo_battle_plan(plan: bot_config::FgoBattlePlan) -> Result<bot_config::FgoBattlePlanSummary, String> => bot_config::save_fgo_battle_plan_sync(plan);
    pub fn delete_fgo_battle_plan(file_name: String) -> Result<(), String> => bot_config::delete_fgo_battle_plan_sync(file_name);
}

/* ===========================
   INSTALLER, FOLDER PICKER & LEGACY MIGRATION
=========================== */

#[tauri::command]
pub async fn pick_folder(
    window: tauri::WebviewWindow,
    title: Option<String>,
    initial_dir: Option<String>,
) -> Result<Option<String>, String> {
    let owner_hwnd = webview_owner_hwnd(&window);
    run_blocking("Task failed", move || {
        setup_manager::pick_folder_sync(title, initial_dir, owner_hwnd)
    })
    .await
}

blocking_cmd! {
    pub fn set_workspace_root(
        root: String,
        scaffold: Option<bool>,
    ) -> Result<setup_manager::PathsConfig, String> => setup_manager::set_workspace_root_sync(root, scaffold.unwrap_or(true));
    pub fn install_halcyon(
        core: State<'_, CoreServices>,
        request: crate::installer::InstallRequest,
    ) -> Result<crate::installer::InstallResult, String> {
        let events = core.events.clone();
        => crate::installer::install_halcyon_sync(request, Some(&events))
    };
    pub fn migrate_legacy_install(
        core: State<'_, CoreServices>,
        target_dir: String,
        migrate_app: Option<bool>,
    ) -> Result<crate::installer::MigrationResult, String> {
        let move_app = migrate_app.unwrap_or(true);
        let events = core.events.clone();
        => crate::installer::migrate_legacy_install_sync(target_dir, move_app, Some(&events))
    };
    pub fn get_admin_mode_status() -> ok crate::installer::AdminModeStatus => crate::installer::get_admin_mode_status_sync();
    pub fn set_admin_mode(enabled: bool) -> Result<crate::installer::AdminModeStatus, String> => crate::installer::set_admin_mode_sync(enabled);
}

#[tauri::command]
pub async fn get_install_status(
    cli: State<'_, crate::startup::CliOptions>,
) -> Result<crate::installer::InstallStatus, String> {
    let cli_clone = cli.inner().clone();
    run_blocking_ok(move || crate::installer::get_install_status_sync(&cli_clone)).await
}

#[tauri::command]
pub async fn save_ui_state(
    app: tauri::AppHandle,
    core: State<'_, CoreServices>,
    state: Value,
) -> Result<(), String> {
    let store = core.ui_state.clone();
    run_blocking("Task failed", move || {
        let updated = store.merge_json_value(state)?;
        crate::sync_minimize_to_tray_from_prefs(&app, updated.prefs.minimize_to_tray_on_close);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn handoff_to_installed_halcyon(
    app: tauri::AppHandle,
    _core: State<'_, CoreServices>,
    installed_exe: String,
) -> Result<(), String> {
    crate::installer::handoff_to_installed_exe(&installed_exe)?;
    crate::exit_app_cleanly(&app);
    Ok(())
}

#[tauri::command]
pub async fn uninstall_halcyon(
    app: tauri::AppHandle,
    core: State<'_, CoreServices>,
    request: crate::installer::UninstallRequest,
) -> Result<(), String> {
    let _ = crate::discord_rpc::clear_discord_rpc_sync(&core.discord_rpc);
    let events = core.events.clone();
    run_blocking("Task failed", move || {
        crate::installer::uninstall_halcyon_sync(request, Some(&events))
    })
    .await?;
    crate::exit_app_cleanly(&app);
    Ok(())
}

#[tauri::command]
pub async fn relaunch_as_admin(
    app: tauri::AppHandle,
    _core: State<'_, CoreServices>,
) -> Result<(), String> {
    run_blocking("Task failed", crate::installer::relaunch_as_admin_sync).await?;
    crate::exit_app_cleanly(&app);
    Ok(())
}

/* ===========================
   GAME UPDATER COMMANDS
=========================== */

blocking_cmd! {
    pub fn check_game_update(game_id: String) -> Result<GameUpdateInfo, String> => game_updater::check_game_update_sync(&game_id);
    pub fn check_all_game_updates() -> ok Vec<GameUpdateInfo> => game_updater::check_all_game_updates_sync();
    pub fn start_game_update(
        core: State<'_, CoreServices>,
        game_id: String,
        mode: String,
        voice_packs: Option<Vec<String>>,
    ) -> Result<GameUpdaterJobState, String> {
        let events = core.events.clone();
        => game_updater::start_game_update_sync(events, game_id, mode, voice_packs)
    };
    pub fn verify_game_files(
        core: State<'_, CoreServices>,
        game_id: String,
        repair: bool,
        voice_packs: Option<Vec<String>>,
    ) -> Result<GameUpdaterJobState, String> {
        let events = core.events.clone();
        => game_updater::verify_game_files_sync(events, game_id, repair, voice_packs)
    };
    pub fn open_game_platform_updater(game_id: String, action: String) -> Result<String, String> => game_updater::open_game_platform_updater_sync(&game_id, &action);
}

#[tauri::command]
pub fn get_game_verify_report(game_id: String) -> Option<VerifyReport> {
    game_updater::get_game_verify_report_sync(&game_id)
}

#[tauri::command]
pub fn pause_game_update(game_id: String) -> Result<GameUpdaterJobState, String> {
    game_updater::pause_game_update_sync(&game_id)
}

#[tauri::command]
pub fn resume_game_update(game_id: String) -> Result<GameUpdaterJobState, String> {
    game_updater::resume_game_update_sync(&game_id)
}

#[tauri::command]
pub fn cancel_game_update(game_id: String) -> Result<GameUpdaterJobState, String> {
    game_updater::cancel_game_update_sync(&game_id)
}

#[tauri::command]
pub fn get_game_updater_jobs() -> Vec<GameUpdaterJobState> {
    game_updater::get_game_updater_jobs_sync()
}

#[tauri::command]
pub fn pause_bot_download(key: String) {
    crate::http_client::pause_download(&key);
}

#[tauri::command]
pub fn resume_bot_download(key: String) {
    crate::http_client::resume_download(&key);
}

#[tauri::command]
pub fn cancel_bot_download(key: String) {
    crate::http_client::cancel_download(&key);
}

/* ===========================
   SINGLE-TRIP BOOT SNAPSHOT
=========================== */

/// Everything the shell needs to paint its first frame, in one IPC round-trip.
#[derive(Debug, Clone, Serialize)]
pub struct AppBootstrapSnapshot {
    pub install_status: crate::installer::InstallStatus,
    pub ui_state: serde_json::Value,
    pub environment: Option<EnvironmentScan>,
    pub run_history: Option<RunHistoryResponse>,
    pub active_run: Option<ActiveRun>,
    pub active_routine: Option<ActiveRoutineRun>,
    pub power_countdown: Option<PowerCountdownEvent>,
    pub webhook_config: WebhookConfig,
    pub runtime_status: GameRuntimeSnapshot,
    pub pity_summary: Option<Vec<GamePitySummary>>,
}

/// Run the independent boot lookups concurrently. The disk/process-bound ones run on scoped
/// threads while the required fields are computed on this thread, so the slowest lookup —
/// not their sum — bounds boot latency. An optional field is `None` only if its lookup
/// panicked. `ui_state` is what `get_ui_state` returns (`null` on first run, before any
/// `ui_state.json` exists), or `null` if the store cannot be read.
pub fn bootstrap_app_state_sync(
    core: &CoreServices,
    cli: &crate::startup::CliOptions,
) -> AppBootstrapSnapshot {
    std::thread::scope(|s| {
        let environment = s.spawn(runner::scan_environment_sync);
        let run_history = s.spawn(runner::get_run_history_sync);
        let pity_summary = s.spawn(pity_tracker::get_pity_summary_sync);
        let webhook_config = s.spawn(discord_webhook::load_config_sync);

        let install_status = crate::installer::get_install_status_sync(cli);
        let ui_state = core.ui_state.get_json_value().unwrap_or(Value::Null);
        let runtime_status = core.game_tracker.snapshot();
        let active_run = runner::get_runner_status_sync(&core.runner);
        let active_routine = core.runner.slot.active_routine();
        let power_countdown = core.runner.slot.active_power_countdown();

        AppBootstrapSnapshot {
            install_status,
            ui_state,
            environment: environment.join().ok(),
            run_history: run_history.join().ok(),
            active_run,
            active_routine,
            power_countdown,
            webhook_config: webhook_config.join().unwrap_or_default(),
            runtime_status,
            pity_summary: pity_summary.join().ok(),
        }
    })
}

#[tauri::command]
pub async fn bootstrap_app_state(
    core: State<'_, CoreServices>,
    cli: State<'_, crate::startup::CliOptions>,
) -> Result<AppBootstrapSnapshot, String> {
    let core = core.inner().clone();
    let cli = cli.inner().clone();
    run_blocking_ok(move || bootstrap_app_state_sync(&core, &cli)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bootstrap_snapshot_returns_every_field_under_its_contract_key() {
        let dir = std::env::temp_dir().join(format!("halcyon_bootstrap_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        // In-memory services and a throwaway ui-state file — never `CoreServices::init()`.
        let core = CoreServices {
            runner: Arc::new(crate::runner::RunnerState::default()),
            routines: Arc::new(crate::routines::RoutineState::default()),
            discord_rpc: Arc::new(crate::discord_rpc::DiscordRpcState::default()),
            game_tracker: Arc::new(crate::game_tracker::GameTrackerState::default()),
            events: crate::events::EventSink::new(),
            ui_state: crate::ui_state::UiStateStore::open(dir.join("ui_state.json")),
        };
        let cli = crate::startup::CliOptions::parse_args(["halcyon.exe"]);

        let snap = bootstrap_app_state_sync(&core, &cli);
        assert!(snap.environment.is_some());
        assert!(snap.run_history.is_some());
        assert!(snap.pity_summary.is_some());
        assert!(snap.active_run.is_none(), "no run is active in a fresh RunnerState");
        assert!(snap.active_routine.is_none(), "no routine is active in a fresh RunnerState");
        assert!(snap.power_countdown.is_none(), "no countdown is active in a fresh RunnerState");
        // Same value `get_ui_state` returns (`null` on first run, before any ui_state.json).
        assert_eq!(snap.ui_state, core.ui_state.get_json_value().unwrap());

        let json = serde_json::to_value(&snap).unwrap();
        let mut keys: Vec<&str> = json.as_object().unwrap().keys().map(String::as_str).collect();
        keys.sort_unstable();
        assert_eq!(
            keys,
            [
                "active_routine",
                "active_run",
                "environment",
                "install_status",
                "pity_summary",
                "power_countdown",
                "run_history",
                "runtime_status",
                "ui_state",
                "webhook_config",
            ]
        );
        drop(core);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
