use crate::{
    arknights_api::{self, ArknightsNotesResponse, ArknightsStatus},
    bot_config::{self, AutostartStatus},
    discord_rpc,
    discord_webhook::{self, StaminaDigestEntry, WebhookConfig},
    endfield_api::{self, EndfieldAttendanceResult, EndfieldNotesResponse, EndfieldStatus},
    fgo_api::{
        self, FgoApState, FgoNotesResponse, FgoServantDossier, FgoServantIndexEntry, FgoStatus,
    },
    game_registry::{self, FullGameSettings, GameDisplayLangSettings},
    game_tracker::GameRuntimeSnapshot,
    hoyo_profile::{self, HoyoCharacterDetailResponse, HoyoLedgersBundle, HoyoProfileResponse},
    hoyolab::{
        self, EndgameSummaryResponse, HoyolabCheckinResult, HoyolabCheckinStatus,
        HoyolabNotesResponse, HoyolabStatus, RedeemCodeEntry, RedeemCodeResult,
    },
    morimens_api::{self, MorimensNotesResponse, MorimensStatus},
    nikke_api::{self, NikkeNotesResponse, NikkeStatus},
    pity_tracker::{self, GamePitySummary},
    routines::{
        self, ActiveRoutineRun, OverrideRecoveryReport, RoutineDocument, RoutineDryRunResult,
        RoutineScheduleStatus,
    },
    runner::{
        self, ActiveRun, BotUpdateInfo, EnvironmentScan, HalcyonUpdateInfo, LogFileContent,
        RunHistoryResponse, ScheduleInfo, ScreenshotEntry,
    },
    setup_manager::{self, PathsConfig, SystemSetupReport},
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

/* ===========================
   RUNNER COMMANDS
=========================== */

#[tauri::command]
pub async fn scan_environment() -> Result<EnvironmentScan, String> {
    tauri::async_runtime::spawn_blocking(runner::scan_environment_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn get_run_history() -> Result<RunHistoryResponse, String> {
    tauri::async_runtime::spawn_blocking(runner::get_run_history_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn read_run_log(path: String) -> Result<LogFileContent, String> {
    tauri::async_runtime::spawn_blocking(move || runner::read_run_log_sync(path))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn read_bot_log(game: String) -> Result<LogFileContent, String> {
    tauri::async_runtime::spawn_blocking(move || runner::read_bot_log_sync(game))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn open_automation_folder() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(runner::open_automation_folder_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn launch_bot_updater(
    core: State<'_, CoreServices>,
    game: String,
    method: Option<String>,
    mirror: Option<String>,
) -> Result<String, String> {
    let events = core.events.clone();
    tauri::async_runtime::spawn_blocking(move || {
        runner::launch_bot_updater_sync(game, method, mirror, Some(events))
    })
    .await
    .map_err(|e| format!("Update task failed: {e}"))?
}

#[tauri::command]
pub async fn set_process_low_priority(low: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || runner::set_process_low_priority_sync(low))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn list_screenshots() -> Result<Vec<ScreenshotEntry>, String> {
    tauri::async_runtime::spawn_blocking(runner::list_screenshots_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn check_bot_updates() -> Result<Vec<BotUpdateInfo>, String> {
    tauri::async_runtime::spawn_blocking(runner::check_bot_updates_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn read_screenshot_base64(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || runner::read_screenshot_base64_sync(path))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn capture_desktop_screen_base64() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(runner::capture_desktop_screen_base64_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn launch_game(game: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || runner::launch_game_sync(game))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub fn get_runner_status(core: State<'_, CoreServices>) -> Option<ActiveRun> {
    runner::get_runner_status_sync(&core.runner)
}

#[tauri::command]
pub async fn run_dailies(core: State<'_, CoreServices>, game: String) -> Result<ActiveRun, String> {
    let events = core.events.clone();
    let runner_state = Arc::clone(&core.runner);
    let hide_bot_windows = core.ui_state.get().prefs.hide_bot_windows;
    tauri::async_runtime::spawn_blocking(move || {
        runner::start_run_internal(events, &runner_state, game, hide_bot_windows)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn stop_dailies(core: State<'_, CoreServices>) -> Result<(), String> {
    let runner_state = Arc::clone(&core.runner);
    tauri::async_runtime::spawn_blocking(move || runner::stop_dailies_internal(&runner_state))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn cleanup_processes() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(runner::cleanup_processes_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn get_schedule() -> Result<ScheduleInfo, String> {
    tauri::async_runtime::spawn_blocking(runner::get_schedule_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn set_schedule(
    mode: String,
    time: String,
    target_kind: Option<String>,
    routine_id: Option<String>,
) -> Result<ScheduleInfo, String> {
    tauri::async_runtime::spawn_blocking(move || {
        runner::set_schedule_sync(mode, time, target_kind, routine_id)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn check_halcyon_update() -> HalcyonUpdateInfo {
    tauri::async_runtime::spawn_blocking(runner::check_halcyon_update_sync)
        .await
        .unwrap_or_else(|_| HalcyonUpdateInfo {
            current_version: runner::HALCYON_DISPLAY_VERSION.to_string(),
            latest_version: Some(runner::HALCYON_DISPLAY_VERSION.to_string()),
            update_available: false,
            release_url: "https://github.com/halcyonhub/Halcyon/releases".to_string(),
            release_notes: None,
            published_at: None,
            error: Some("Update check failed".to_string()),
        })
}

#[tauri::command]
pub async fn install_halcyon_update(
    app: tauri::AppHandle,
    core: State<'_, CoreServices>,
) -> Result<String, String> {
    let sink = core.events.clone();
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        runner::install_halcyon_update_sync(Some(&sink))
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))??;

    // Only a launched installer is waiting on this process; a cancelled update keeps
    // Halcyon running.
    if outcome.requires_exit() {
        // Allow the IPC response and toast to settle before exiting so NSIS can cleanly
        // replace halcyon.exe.
        let app_handle = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(750));
            app_handle.exit(0);
        });
    }

    Ok(outcome.into_message())
}

/* ===========================
   BOT CONFIG & AUTOSTART
=========================== */

#[tauri::command]
pub async fn get_bot_config(game: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || bot_config::get_bot_config_sync(&game))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn save_bot_config(game: String, settings: Value) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || bot_config::save_bot_config_sync(&game, settings))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn get_autostart_status() -> Result<AutostartStatus, String> {
    tauri::async_runtime::spawn_blocking(bot_config::get_autostart_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn set_autostart(enabled: bool) -> Result<AutostartStatus, String> {
    tauri::async_runtime::spawn_blocking(move || bot_config::set_autostart_sync(enabled))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

/* ===========================
   DISCORD RPC & WEBHOOKS
=========================== */

#[tauri::command]
pub async fn set_discord_rpc(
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
) -> Result<bool, String> {
    let rpc = Arc::clone(&core.discord_rpc);
    tauri::async_runtime::spawn_blocking(move || {
        discord_rpc::set_discord_rpc_sync(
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
    })
    .await
    .map_err(|e| format!("Discord RPC task failed: {e}"))?
}

#[tauri::command]
pub async fn clear_discord_rpc(core: State<'_, CoreServices>) -> Result<(), String> {
    let rpc = Arc::clone(&core.discord_rpc);
    tauri::async_runtime::spawn_blocking(move || discord_rpc::clear_discord_rpc_sync(&rpc))
        .await
        .map_err(|e| format!("Discord RPC clear task failed: {e}"))?
}

#[tauri::command]
pub async fn get_webhook_config() -> WebhookConfig {
    tauri::async_runtime::spawn_blocking(discord_webhook::load_config_sync)
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn save_webhook_config(config: WebhookConfig) -> Result<WebhookConfig, String> {
    tauri::async_runtime::spawn_blocking(move || discord_webhook::save_webhook_config_sync(config))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn test_discord_webhook(
    url: Option<String>,
    kind: Option<String>,
    config: Option<WebhookConfig>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        discord_webhook::test_discord_webhook_sync(url, kind, config)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn send_stamina_alert(
    game: String,
    resource_name: String,
    current: i32,
    max: i32,
    recovery_sec: i64,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        discord_webhook::send_stamina_alert_sync(game, resource_name, current, max, recovery_sec)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn send_stamina_digest(entries: Vec<StaminaDigestEntry>) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        discord_webhook::send_stamina_digest_sync(entries)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn send_endgame_alert(
    game: String,
    mode_name: String,
    progress_label: String,
    hours_left: i64,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        discord_webhook::send_endgame_alert_sync(game, mode_name, progress_label, hours_left)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

/* ===========================
   GAME REGISTRY SETTINGS
=========================== */

#[tauri::command]
pub async fn get_full_game_settings(game: String) -> Result<FullGameSettings, String> {
    tauri::async_runtime::spawn_blocking(move || game_registry::get_full_game_settings_sync(&game))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn save_full_game_settings(settings: FullGameSettings) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        game_registry::save_full_game_settings_sync(settings)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn get_game_display_lang(game: String) -> Result<GameDisplayLangSettings, String> {
    tauri::async_runtime::spawn_blocking(move || game_registry::get_game_display_lang_sync(&game))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn save_game_display_lang(settings: GameDisplayLangSettings) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        game_registry::save_game_display_lang_sync(settings)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

/* ===========================
   IN-APP BROWSER ACCOUNT SIGN-IN
=========================== */

#[tauri::command]
pub async fn open_account_login(
    app: tauri::AppHandle,
    provider: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::browser_login::open_account_login_blocking(app, provider)
    })
    .await
    .map_err(|e| format!("Sign-in task failed: {e}"))?
}

#[tauri::command]
pub fn cancel_account_login(app: tauri::AppHandle) {
    crate::browser_login::cancel_account_login_impl(&app);
}

/* ===========================
   HOYOLAB / PITY
=========================== */

#[tauri::command]
pub async fn get_hoyolab_status() -> Result<HoyolabStatus, String> {
    tauri::async_runtime::spawn_blocking(hoyolab::get_hoyolab_status_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn save_hoyolab_cookie(cookie: String) -> Result<HoyolabStatus, String> {
    tauri::async_runtime::spawn_blocking(move || hoyolab::save_hoyolab_cookie_sync(cookie))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn set_hoyolab_account(game: String, uid: String) -> Result<HoyolabStatus, String> {
    tauri::async_runtime::spawn_blocking(move || hoyolab::set_hoyolab_account_sync(game, uid))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn disconnect_hoyolab() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(hoyolab::disconnect_hoyolab_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn fetch_hoyolab_notes(
    force_refresh: Option<bool>,
) -> Result<HoyolabNotesResponse, String> {
    tauri::async_runtime::spawn_blocking(move || hoyolab::fetch_hoyolab_notes_cached_sync(force_refresh))
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn get_hoyolab_checkin_status() -> Result<HoyolabCheckinStatus, String> {
    tauri::async_runtime::spawn_blocking(hoyolab::get_hoyolab_checkin_status_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn claim_hoyolab_checkin(game: String) -> Result<HoyolabCheckinResult, String> {
    tauri::async_runtime::spawn_blocking(move || hoyolab::claim_hoyolab_checkin_sync(game))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn fetch_hoyolab_endgame(
    force_refresh: Option<bool>,
) -> Result<EndgameSummaryResponse, String> {
    tauri::async_runtime::spawn_blocking(move || hoyolab::fetch_hoyolab_endgame_cached_sync(force_refresh))
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn fetch_active_redeem_codes() -> Result<Vec<RedeemCodeEntry>, String> {
    tauri::async_runtime::spawn_blocking(hoyolab::fetch_active_redeem_codes_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn redeem_hoyolab_code(game: String, code: String) -> Result<RedeemCodeResult, String> {
    tauri::async_runtime::spawn_blocking(move || hoyolab::redeem_hoyolab_code_sync(game, code))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn get_pity_summary() -> Result<Vec<GamePitySummary>, String> {
    tauri::async_runtime::spawn_blocking(pity_tracker::get_pity_summary_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn sync_pity_from_webcache(game: String) -> Result<GamePitySummary, String> {
    tauri::async_runtime::spawn_blocking(move || pity_tracker::sync_pity_from_webcache_sync(game))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

/* ===========================
   ENDFIELD / NIKKE / ARKNIGHTS
=========================== */

#[tauri::command]
pub async fn get_endfield_status() -> Result<EndfieldStatus, String> {
    tauri::async_runtime::spawn_blocking(endfield_api::get_endfield_status_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn save_endfield_token(token: String) -> Result<EndfieldStatus, String> {
    tauri::async_runtime::spawn_blocking(move || endfield_api::save_endfield_token_sync(token))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn set_endfield_account(role_id: String) -> Result<EndfieldStatus, String> {
    tauri::async_runtime::spawn_blocking(move || endfield_api::set_endfield_account_sync(role_id))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn disconnect_endfield() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(endfield_api::disconnect_endfield_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn fetch_endfield_notes() -> Result<EndfieldNotesResponse, String> {
    tauri::async_runtime::spawn_blocking(endfield_api::fetch_endfield_notes_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn claim_endfield_attendance() -> Result<EndfieldAttendanceResult, String> {
    tauri::async_runtime::spawn_blocking(endfield_api::claim_endfield_attendance_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn get_nikke_status() -> NikkeStatus {
    tauri::async_runtime::spawn_blocking(nikke_api::get_nikke_status_sync)
        .await
        .unwrap_or(NikkeStatus {
            connected: false,
            account: None,
        })
}

#[tauri::command]
pub async fn save_nikke_cookie(cookie: String) -> Result<NikkeStatus, String> {
    tauri::async_runtime::spawn_blocking(move || nikke_api::save_nikke_cookie_sync(cookie))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn disconnect_nikke() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(nikke_api::disconnect_nikke_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn fetch_nikke_notes() -> NikkeNotesResponse {
    tauri::async_runtime::spawn_blocking(nikke_api::fetch_nikke_notes_sync)
        .await
        .unwrap_or(NikkeNotesResponse {
            connected: false,
            fetched_at: String::new(),
            note: None,
            error: Some("Failed to fetch BlaBlaLink notes".to_string()),
        })
}

#[tauri::command]
pub async fn get_arknights_status() -> ArknightsStatus {
    tauri::async_runtime::spawn_blocking(arknights_api::get_arknights_status_sync)
        .await
        .unwrap_or(ArknightsStatus {
            connected: false,
            account: None,
        })
}

#[tauri::command]
pub async fn send_arknights_email_code(
    email: String,
    server: Option<String>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        arknights_api::send_arknights_email_code_sync(email, server)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn verify_arknights_email_code(
    email: String,
    code: String,
    server: Option<String>,
) -> Result<ArknightsStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        arknights_api::verify_arknights_email_code_sync(email, code, server)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn save_arknights_token(
    channel_uid: String,
    token: String,
    server: Option<String>,
) -> Result<ArknightsStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        arknights_api::save_arknights_token_sync(channel_uid, token, server)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn disconnect_arknights() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(arknights_api::disconnect_arknights_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn fetch_arknights_notes() -> ArknightsNotesResponse {
    tauri::async_runtime::spawn_blocking(arknights_api::fetch_arknights_notes_sync)
        .await
        .unwrap_or(ArknightsNotesResponse {
            connected: false,
            fetched_at: String::new(),
            note: None,
            error: Some("Failed to query Arknights status".to_string()),
        })
}

/* ===========================
   SETUP & BACKUP
=========================== */

#[tauri::command]
pub async fn get_paths_config() -> PathsConfig {
    tauri::async_runtime::spawn_blocking(setup_manager::load_paths_config_sync)
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn save_paths_config(config: PathsConfig) -> Result<PathsConfig, String> {
    tauri::async_runtime::spawn_blocking(move || {
        setup_manager::save_and_reload_paths_config_sync(config)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn auto_detect_paths() -> Result<PathsConfig, String> {
    tauri::async_runtime::spawn_blocking(setup_manager::auto_detect_paths_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn check_system_dependencies() -> SystemSetupReport {
    tauri::async_runtime::spawn_blocking(setup_manager::check_system_dependencies_sync)
        .await
        .unwrap_or(SystemSetupReport {
            winget_available: false,
            items: Vec::new(),
        })
}

#[tauri::command]
pub async fn install_dependency(
    core: State<'_, CoreServices>,
    id: String,
) -> Result<String, String> {
    let events = core.events.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let alias = format!("install_dep:{id}");
        let _dl_guard =
            crate::http_client::register_download_control_with_aliases(&id, &[alias.as_str()]);
        setup_manager::install_dependency_sync(id, Some(events))
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn export_halcyon_backup() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(setup_manager::export_halcyon_backup_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn export_halcyon_backup_to_file(
    window: tauri::WebviewWindow,
    default_filename: Option<String>,
) -> Result<Option<String>, String> {
    #[cfg(windows)]
    let owner_hwnd = window.hwnd().ok().map(|h| h.0 as isize);
    #[cfg(not(windows))]
    let owner_hwnd: Option<isize> = None;

    tauri::async_runtime::spawn_blocking(move || {
        setup_manager::export_halcyon_backup_to_file_sync(default_filename, owner_hwnd)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn import_halcyon_backup(
    core: State<'_, CoreServices>,
    json_str: String,
) -> Result<String, String> {
    // Import through the live store so the in-memory UI state is replaced too; otherwise
    // the next flush (or app exit) would write the pre-import state back over the backup.
    let store = core.ui_state.clone();
    tauri::async_runtime::spawn_blocking(move || {
        setup_manager::import_halcyon_backup_with_store(json_str, &store)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

/* ===========================
   UI STATE & REMOTE ACCESS
=========================== */

#[tauri::command]
pub async fn get_ui_state(core: State<'_, CoreServices>) -> Result<Value, String> {
    let store = core.ui_state.clone();
    tauri::async_runtime::spawn_blocking(move || store.get_json_value())
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn save_ui_state(core: State<'_, CoreServices>, state: Value) -> Result<(), String> {
    let store = core.ui_state.clone();
    tauri::async_runtime::spawn_blocking(move || {
        store.merge_json_value(state)?;
        Ok(())
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn get_remote_access_status() -> RemoteAccessStatus {
    tauri::async_runtime::spawn_blocking(ui_state::query_remote_access_sync)
        .await
        .unwrap_or(RemoteAccessStatus {
            bridge_running: false,
            bridge_url: format!("http://{}", crate::web_bridge::BRIDGE_ADDR),
            tailscale_installed: false,
            tailscale_online: false,
            tailscale_serve_active: false,
            tailscale_dns: None,
            tailscale_ip: None,
            https_url: None,
            http_ip_url: None,
        })
}

#[tauri::command]
pub async fn set_tailscale_serve(enabled: bool) -> Result<RemoteAccessStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        // Serve proxies to the loopback bridge, which the desktop shell only opens on
        // demand: start it first so remote clients work immediately and the returned
        // status reports it as running.
        if enabled {
            crate::web_bridge::ensure_desktop_bridge_running();
        }
        ui_state::set_tailscale_serve_sync(enabled)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

/// The browser pairing link (`<base>/#token=<bridge token>`). Desktop-window only: the
/// HTTP bridge refuses this command so the token is never served over the network.
///
/// `base_url`, when given, must be one of this bridge's own addresses (see
/// [`crate::web_bridge::validate_pairing_base_url`]); otherwise the best remote address is
/// used: Tailscale HTTPS, then the Tailscale IP, then the loopback bridge.
#[tauri::command]
pub async fn get_bridge_pairing_url(base_url: Option<String>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let base = match base_url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(custom) => crate::web_bridge::validate_pairing_base_url(custom)?,
            None => {
                let status = ui_state::query_remote_access_sync();
                status
                    .https_url
                    .or(status.http_ip_url)
                    .unwrap_or(status.bridge_url)
            }
        };
        // The desktop shell opens the loopback bridge on demand; make sure a copied link
        // has something listening behind it.
        crate::web_bridge::ensure_desktop_bridge_running();
        crate::web_bridge::pairing_url(&base)
            .ok_or_else(|| "Bridge pairing token is unavailable.".to_string())
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

/* ===========================
   ROUTINES
=========================== */

#[tauri::command]
pub async fn list_routines() -> Result<Vec<RoutineDocument>, String> {
    tauri::async_runtime::spawn_blocking(routines::load_routines_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn dry_run_routine(routine: RoutineDocument) -> Result<RoutineDryRunResult, String> {
    tauri::async_runtime::spawn_blocking(move || routines::dry_run_routine_sync(routine))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn save_routine(routine: RoutineDocument) -> Result<RoutineDocument, String> {
    tauri::async_runtime::spawn_blocking(move || routines::save_routine_sync(routine))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn delete_routine(id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || routines::delete_routine_sync(id))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn get_routine_schedule(routine_id: String) -> Result<RoutineScheduleStatus, String> {
    tauri::async_runtime::spawn_blocking(move || routines::get_routine_schedule_sync(routine_id))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn sync_routine_schedule(routine_id: String) -> Result<RoutineScheduleStatus, String> {
    tauri::async_runtime::spawn_blocking(move || routines::sync_routine_schedule_sync(routine_id))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn run_routine(
    core: State<'_, CoreServices>,
    routine_id: String,
) -> Result<ActiveRoutineRun, String> {
    let events = core.events.clone();
    let runner_state = Arc::clone(&core.runner);
    let ui_state = core.ui_state.clone();
    tauri::async_runtime::spawn_blocking(move || {
        routines::start_routine_internal(events, &runner_state, ui_state, routine_id)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn stop_routine(core: State<'_, CoreServices>) -> Result<(), String> {
    let runner_state = Arc::clone(&core.runner);
    tauri::async_runtime::spawn_blocking(move || routines::stop_routine_internal(&runner_state))
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub fn get_active_routine(core: State<'_, CoreServices>) -> Option<ActiveRoutineRun> {
    routines::get_active_routine_sync(&core.runner)
}

#[tauri::command]
pub async fn recover_interrupted_overrides(
    core: State<'_, CoreServices>,
) -> Result<OverrideRecoveryReport, String> {
    let routines_state = Arc::clone(&core.routines);
    tauri::async_runtime::spawn_blocking(move || {
        routines::recover_interrupted_overrides_sync(&routines_state)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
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

#[tauri::command]
pub async fn get_morimens_status() -> Result<MorimensStatus, String> {
    tauri::async_runtime::spawn_blocking(morimens_api::get_morimens_status_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn save_morimens_uid(uid: String) -> Result<MorimensStatus, String> {
    tauri::async_runtime::spawn_blocking(move || morimens_api::save_morimens_uid_sync(uid))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn select_morimens_uid(uid: String) -> Result<MorimensStatus, String> {
    tauri::async_runtime::spawn_blocking(move || morimens_api::select_morimens_uid_sync(uid))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn remove_morimens_uid(uid: String) -> Result<MorimensStatus, String> {
    tauri::async_runtime::spawn_blocking(move || morimens_api::remove_morimens_uid_sync(uid))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn disconnect_morimens() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(morimens_api::disconnect_morimens_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn fetch_morimens_profile(
    force_refresh: Option<bool>,
) -> Result<MorimensNotesResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        morimens_api::fetch_morimens_profile_cached_sync(force_refresh)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))
}

/* ===========================
   WUTHERING WAVES (KURO LAUNCHER API & CONVENE PITY)
=========================== */

#[tauri::command]
pub async fn get_wuwa_status() -> Result<WuwaStatus, String> {
    tauri::async_runtime::spawn_blocking(wuwa_api::get_wuwa_status_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn wuwa_login(
    email: String,
    password: String,
    region: Option<String>,
    geetest: Option<WuwaGeetestResult>,
) -> Result<WuwaLoginResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        wuwa_api::wuwa_login_sync(email, password, region, geetest)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn open_wuwa_geetest(
    app: tauri::AppHandle,
    lang: Option<String>,
) -> Result<WuwaGeetestResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::browser_login::open_wuwa_geetest_blocking(app, lang)
    })
    .await
    .map_err(|e| format!("Verification task failed: {e}"))?
}

#[tauri::command]
pub async fn fetch_wuwa_profile(force_refresh: Option<bool>) -> Result<WuwaProfile, String> {
    tauri::async_runtime::spawn_blocking(move || wuwa_api::fetch_wuwa_profile_sync(force_refresh))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn sync_wuwa_convene(manual_url: Option<String>) -> Result<WuwaConveneSummary, String> {
    tauri::async_runtime::spawn_blocking(move || wuwa_api::sync_wuwa_convene_sync(manual_url))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn get_wuwa_convene_cache() -> Result<Option<WuwaConveneSummary>, String> {
    tauri::async_runtime::spawn_blocking(wuwa_api::get_wuwa_convene_cache_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn disconnect_wuwa() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(wuwa_api::disconnect_wuwa_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

/* ===========================
   FATE/GRAND ORDER (RAYSHIFT & ATLAS ACADEMY)
=========================== */

#[tauri::command]
pub async fn get_fgo_status() -> Result<FgoStatus, String> {
    tauri::async_runtime::spawn_blocking(fgo_api::get_fgo_status_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn save_fgo_account(
    region: String,
    friend_code: String,
    master_name: Option<String>,
    master_level: Option<i64>,
) -> Result<FgoStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        fgo_api::save_fgo_account_sync(&region, &friend_code, master_name, master_level)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn disconnect_fgo() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(fgo_api::disconnect_fgo_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn fetch_fgo_profile(force_refresh: Option<bool>) -> Result<FgoNotesResponse, String> {
    tauri::async_runtime::spawn_blocking(move || fgo_api::fetch_fgo_profile_sync(force_refresh))
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn update_fgo_ap(current_ap: i32, max_ap: Option<i32>) -> Result<FgoApState, String> {
    tauri::async_runtime::spawn_blocking(move || fgo_api::update_fgo_ap_sync(current_ap, max_ap))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn search_fgo_servants(
    query: String,
    class_name: Option<String>,
    rarity: Option<u8>,
    region: Option<String>,
) -> Result<Vec<FgoServantIndexEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        fgo_api::search_fgo_servants_sync(
            &query,
            class_name.as_deref(),
            rarity,
            region.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn fetch_fgo_servant_detail(
    collection_no: i64,
    region: Option<String>,
) -> Result<FgoServantDossier, String> {
    tauri::async_runtime::spawn_blocking(move || {
        fgo_api::fetch_fgo_servant_detail_sync(collection_no, region.as_deref())
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

/* ===========================
   UNIFIED PER-GAME PROFILE COMMANDS
=========================== */

#[tauri::command]
pub async fn fetch_hoyo_profile(game: String) -> Result<HoyoProfileResponse, String> {
    tauri::async_runtime::spawn_blocking(move || hoyo_profile::fetch_hoyo_profile_sync(&game))
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn fetch_hoyo_character_detail(
    game: String,
    character_id: i64,
) -> Result<HoyoCharacterDetailResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        hoyo_profile::fetch_hoyo_character_detail_sync(&game, character_id)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn fetch_hoyo_ledgers() -> Result<HoyoLedgersBundle, String> {
    tauri::async_runtime::spawn_blocking(hoyo_profile::fetch_hoyo_ledgers)
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn fetch_arknights_profile() -> Result<ArknightsProfileResponse, String> {
    tauri::async_runtime::spawn_blocking(arknights_api::fetch_arknights_profile_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn get_cached_arknights_profile() -> Result<Option<ArknightsProfile>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        skport_nikke_profile::load_arknights_profile_cache().map(|(_, profile)| profile)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn fetch_endfield_profile() -> Result<EndfieldProfileResponse, String> {
    tauri::async_runtime::spawn_blocking(endfield_api::fetch_endfield_profile_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn fetch_nikke_profile() -> Result<NikkeProfileResponse, String> {
    tauri::async_runtime::spawn_blocking(nikke_api::fetch_nikke_profile_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn fetch_nikke_character_detail(
    name_code: i64,
) -> Result<NikkeCharacterDetailResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        nikke_api::fetch_nikke_character_detail_sync(name_code)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))
}

/* ===========================
   GAME RUNTIME & PLAYTIME TRACKER
=========================== */

#[tauri::command]
pub async fn get_game_runtime_status(
    core: State<'_, CoreServices>,
) -> Result<GameRuntimeSnapshot, String> {
    let tracker = Arc::clone(&core.game_tracker);
    tauri::async_runtime::spawn_blocking(move || tracker.snapshot())
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn stop_game(
    core: State<'_, CoreServices>,
    game: String,
) -> Result<String, String> {
    let tracker = Arc::clone(&core.game_tracker);
    let events = core.events.clone();
    tauri::async_runtime::spawn_blocking(move || tracker.stop_game(&game, &events))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

/* ===========================
   MAAFGO BATTLE PLAN BUILDER
=========================== */

#[tauri::command]
pub async fn list_fgo_battle_plans() -> Result<Vec<bot_config::FgoBattlePlanSummary>, String> {
    tauri::async_runtime::spawn_blocking(bot_config::list_fgo_battle_plans_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn load_fgo_battle_plan(file_name: String) -> Result<bot_config::FgoBattlePlan, String> {
    tauri::async_runtime::spawn_blocking(move || bot_config::load_fgo_battle_plan_sync(file_name))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn save_fgo_battle_plan(
    plan: bot_config::FgoBattlePlan,
) -> Result<bot_config::FgoBattlePlanSummary, String> {
    tauri::async_runtime::spawn_blocking(move || bot_config::save_fgo_battle_plan_sync(plan))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn delete_fgo_battle_plan(file_name: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || bot_config::delete_fgo_battle_plan_sync(file_name))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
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
    #[cfg(windows)]
    let owner_hwnd = window.hwnd().ok().map(|h| h.0 as isize);
    #[cfg(not(windows))]
    let owner_hwnd: Option<isize> = None;

    tauri::async_runtime::spawn_blocking(move || {
        setup_manager::pick_folder_sync(title, initial_dir, owner_hwnd)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn set_workspace_root(
    root: String,
    scaffold: Option<bool>,
) -> Result<setup_manager::PathsConfig, String> {
    let do_scaffold = scaffold.unwrap_or(true);
    tauri::async_runtime::spawn_blocking(move || {
        setup_manager::set_workspace_root_sync(root, do_scaffold)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn get_install_status(
    cli: State<'_, crate::startup::CliOptions>,
) -> Result<crate::installer::InstallStatus, String> {
    let cli_clone = cli.inner().clone();
    tauri::async_runtime::spawn_blocking(move || crate::installer::get_install_status_sync(&cli_clone))
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn install_halcyon(
    core: State<'_, CoreServices>,
    request: crate::installer::InstallRequest,
) -> Result<crate::installer::InstallResult, String> {
    let events = core.events.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::installer::install_halcyon_sync(request, Some(&events))
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn handoff_to_installed_halcyon(
    app: tauri::AppHandle,
    core: State<'_, CoreServices>,
    installed_exe: String,
) -> Result<(), String> {
    let _ = crate::discord_rpc::clear_discord_rpc_sync(&core.discord_rpc);
    let _ = core.ui_state.flush();
    crate::installer::handoff_to_installed_exe(&installed_exe)?;
    app.exit(0);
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
    tauri::async_runtime::spawn_blocking(move || {
        crate::installer::uninstall_halcyon_sync(request, Some(&events))
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))??;
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub async fn migrate_legacy_install(
    core: State<'_, CoreServices>,
    target_dir: String,
    migrate_app: Option<bool>,
) -> Result<crate::installer::MigrationResult, String> {
    let move_app = migrate_app.unwrap_or(true);
    let events = core.events.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::installer::migrate_legacy_install_sync(target_dir, move_app, Some(&events))
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn get_admin_mode_status() -> Result<crate::installer::AdminModeStatus, String> {
    tauri::async_runtime::spawn_blocking(crate::installer::get_admin_mode_status_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn set_admin_mode(enabled: bool) -> Result<crate::installer::AdminModeStatus, String> {
    tauri::async_runtime::spawn_blocking(move || crate::installer::set_admin_mode_sync(enabled))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn relaunch_as_admin(
    app: tauri::AppHandle,
    core: State<'_, CoreServices>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(crate::installer::relaunch_as_admin_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))??;
    let _ = crate::discord_rpc::clear_discord_rpc_sync(&core.discord_rpc);
    let _ = core.ui_state.flush();
    app.exit(0);
    Ok(())
}

/* ===========================
   GAME UPDATER COMMANDS
=========================== */

use crate::game_updater::{self, GameUpdateInfo, GameUpdaterJobState, VerifyReport};

#[tauri::command]
pub async fn check_game_update(game_id: String) -> Result<GameUpdateInfo, String> {
    tauri::async_runtime::spawn_blocking(move || game_updater::check_game_update_sync(&game_id))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn check_all_game_updates() -> Result<Vec<GameUpdateInfo>, String> {
    tauri::async_runtime::spawn_blocking(game_updater::check_all_game_updates_sync)
        .await
        .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn start_game_update(
    core: State<'_, CoreServices>,
    game_id: String,
    mode: String,
    voice_packs: Option<Vec<String>>,
) -> Result<GameUpdaterJobState, String> {
    let events = core.events.clone();
    tauri::async_runtime::spawn_blocking(move || {
        game_updater::start_game_update_sync(events, game_id, mode, voice_packs)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn verify_game_files(
    core: State<'_, CoreServices>,
    game_id: String,
    repair: bool,
    voice_packs: Option<Vec<String>>,
) -> Result<GameUpdaterJobState, String> {
    let events = core.events.clone();
    tauri::async_runtime::spawn_blocking(move || {
        game_updater::verify_game_files_sync(events, game_id, repair, voice_packs)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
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
pub async fn open_game_platform_updater(game_id: String, action: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        game_updater::open_game_platform_updater_sync(&game_id, &action)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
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

        AppBootstrapSnapshot {
            install_status,
            ui_state,
            environment: environment.join().ok(),
            run_history: run_history.join().ok(),
            active_run,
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
    tauri::async_runtime::spawn_blocking(move || bootstrap_app_state_sync(&core, &cli))
        .await
        .map_err(|e| format!("Task failed: {e}"))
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
        // Same value `get_ui_state` returns (`null` on first run, before any ui_state.json).
        assert_eq!(snap.ui_state, core.ui_state.get_json_value().unwrap());

        let json = serde_json::to_value(&snap).unwrap();
        let mut keys: Vec<&str> = json.as_object().unwrap().keys().map(String::as_str).collect();
        keys.sort_unstable();
        assert_eq!(
            keys,
            [
                "active_run",
                "environment",
                "install_status",
                "pity_summary",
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
