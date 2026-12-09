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
    web_bridge::AssetResolverFn,
};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, LogicalSize, Manager, Size, WindowEvent,
};

struct WindowBehaviorState {
    minimize_to_tray: AtomicBool,
}

impl Default for WindowBehaviorState {
    fn default() -> Self {
        Self {
            minimize_to_tray: AtomicBool::new(true),
        }
    }
}

#[tauri::command]
fn set_minimize_to_tray(state: tauri::State<'_, WindowBehaviorState>, enabled: bool) {
    state.minimize_to_tray.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    let core = app.state::<CoreServices>();
    let _ = crate::discord_rpc::clear_discord_rpc_sync(&core.discord_rpc);
    let _ = core.ui_state.flush();
    app.exit(0);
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
    let (w, h) = match preset.as_str() {
        "small" => (940.0, 620.0),
        _ => (1180.0, 760.0),
    };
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

    let core = CoreServices::init();

    if cli.mode == StartupMode::HeadlessBridge {
        web_bridge::run_headless_server(core);
        return;
    }

    let cli_routine_id = cli.run_routine_id.clone();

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
        .manage(WindowBehaviorState::default())
        .setup(move |app| {
            // Bridge unified CoreServices EventSink -> Tauri frontend events
            let event_rx = core.events.subscribe_desktop();
            let forward_handle = app.handle().clone();
            let forward_ui_state = core.ui_state.clone();
            std::thread::spawn(move || {
                let mut automation_active = false;
                let mut auto_hidden_for_run = false;

                while let Ok(ev) = event_rx.recv() {
                    match &ev {
                        CoreEvent::RunnerLog(payload) => {
                            let _ = forward_handle.emit("runner:log", payload);
                        }
                        CoreEvent::RunnerState(payload) => {
                            if payload.running {
                                if !automation_active {
                                    automation_active = true;
                                    if forward_ui_state.get().prefs.minimize_to_tray_during_run {
                                        if let Some(win) = forward_handle.get_webview_window("main") {
                                            if win.is_visible().unwrap_or(false) {
                                                let _ = win.hide();
                                                crate::game_tracker::set_main_window_visible(false);
                                                auto_hidden_for_run = true;
                                            }
                                        }
                                    }
                                }
                            } else {
                                automation_active = false;
                                if auto_hidden_for_run {
                                    auto_hidden_for_run = false;
                                    if let Some(win) = forward_handle.get_webview_window("main") {
                                        let _ = win.show();
                                        let _ = win.unminimize();
                                        let _ = win.set_focus();
                                        crate::game_tracker::set_main_window_visible(true);
                                    }
                                }
                            }
                            let _ = forward_handle.emit("runner:state", payload);
                        }
                        CoreEvent::RoutineNodeState(payload) => {
                            let _ = forward_handle.emit("routine:node_state", payload);
                        }
                        CoreEvent::RoutineState(payload) => {
                            let _ = forward_handle.emit("routine:state", payload);
                        }
                        CoreEvent::PowerCountdown(payload) => {
                            // Wake the window so the user can see and cancel the 30s countdown
                            if payload.active {
                                if let Some(win) = forward_handle.get_webview_window("main") {
                                    let _ = win.show();
                                    let _ = win.unminimize();
                                    let _ = win.set_focus();
                                    crate::game_tracker::set_main_window_visible(true);
                                }
                            }
                            let _ = forward_handle.emit("routine:power_countdown", payload);
                        }
                        CoreEvent::GameRuntime(payload) => {
                            let _ = forward_handle.emit("game:runtime", payload);
                        }
                        CoreEvent::ActivityProgress(payload) => {
                            let _ = forward_handle.emit("activity:progress", payload);
                        }
                        CoreEvent::GameUpdaterProgress(payload) => {
                            let _ = forward_handle.emit("game_updater:progress", payload);
                        }
                        CoreEvent::GameVerifyDone(payload) => {
                            let _ = forward_handle.emit("game_updater:verify_done", payload);
                        }
                    }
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
            web_bridge::register_desktop_bridge(core.clone(), Some(asset_resolver));
            if core.ui_state.get().bridge_enabled {
                std::thread::spawn(|| {
                    web_bridge::ensure_desktop_bridge_running();
                });
            }

            // If launched via Task Scheduler (`halcyon.exe --run-routine <id>`), start it automatically
            if let Some(routine_id) = cli_routine_id {
                let core_cli = core.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(800));
                    let _ = start_routine_internal(
                        core_cli.events.clone(),
                        &core_cli.runner,
                        core_cli.ui_state.clone(),
                        routine_id,
                    );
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
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.unminimize();
                            let _ = window.set_focus();
                            crate::game_tracker::set_main_window_visible(true);
                        }
                    }
                    "run_all" => {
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
                    "quit" => {
                        let core = app.state::<CoreServices>();
                        let _ = crate::discord_rpc::clear_discord_rpc_sync(&core.discord_rpc);
                        let _ = core.ui_state.flush();
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.unminimize();
                            let _ = window.set_focus();
                            crate::game_tracker::set_main_window_visible(true);
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _tray = tray_builder.build(app)?;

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
                WindowEvent::CloseRequested { api, .. } => {
                    let behavior = window.state::<WindowBehaviorState>();
                    if behavior.minimize_to_tray.load(Ordering::Relaxed) && !is_alt_f4_pressed() {
                        // Hide to system tray instead of closing (Alt+F4 always quits the full process)
                        let _ = window.hide();
                        crate::game_tracker::set_main_window_visible(false);
                        api.prevent_close();
                    } else {
                        let core = window.state::<CoreServices>();
                        let _ = crate::discord_rpc::clear_discord_rpc_sync(&core.discord_rpc);
                        let _ = core.ui_state.flush();
                        window.app_handle().exit(0);
                    }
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
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                let core = app_handle.state::<CoreServices>();
                let _ = crate::discord_rpc::clear_discord_rpc_sync(&core.discord_rpc);
                let _ = core.ui_state.flush();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::screenshot_protocol_response;

    fn header<'a>(resp: &'a tauri::http::Response<Vec<u8>>, name: &str) -> &'a str {
        resp.headers().get(name).and_then(|v| v.to_str().ok()).unwrap_or("")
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
