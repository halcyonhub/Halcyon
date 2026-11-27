mod arknights_api;
mod bot_config;
mod discord_rpc;
mod discord_webhook;
mod endfield_api;
mod game_registry;
mod hoyolab;
mod nikke_api;
mod pity_tracker;
mod routines;
mod runner;
mod setup_manager;
mod ui_state;
mod web_bridge;

use arknights_api::{
    disconnect_arknights, fetch_arknights_notes, get_arknights_status, save_arknights_token,
    send_arknights_email_code, verify_arknights_email_code,
};
use bot_config::{get_autostart_status, get_bot_config, save_bot_config, set_autostart};
use discord_rpc::{clear_discord_rpc, set_discord_rpc, DiscordRpcState};
use discord_webhook::{
    get_webhook_config, save_webhook_config, send_endgame_alert, send_stamina_alert,
    test_discord_webhook,
};
use endfield_api::{
    claim_endfield_attendance, disconnect_endfield, fetch_endfield_notes, get_endfield_status,
    save_endfield_token, set_endfield_account,
};
use game_registry::{
    get_full_game_settings, get_game_display_lang, save_full_game_settings, save_game_display_lang,
};
use hoyolab::{
    claim_hoyolab_checkin, disconnect_hoyolab, fetch_active_redeem_codes, fetch_hoyolab_endgame,
    fetch_hoyolab_notes, get_hoyolab_checkin_status, get_hoyolab_status, redeem_hoyolab_code,
    save_hoyolab_cookie, set_hoyolab_account,
};
use nikke_api::{disconnect_nikke, fetch_nikke_notes, get_nikke_status, save_nikke_cookie};
use pity_tracker::{get_pity_summary, sync_pity_from_webcache};
use routines::{
    cancel_power_action, delete_routine, dry_run_routine, execute_power_action_now,
    get_active_routine, get_routine_schedule, list_routines, recover_interrupted_overrides,
    recover_on_startup, run_routine, save_routine, start_routine_internal, stop_routine,
    sync_routine_schedule, RoutineState,
};
use runner::{
    capture_desktop_screen_base64, check_bot_updates, check_halcyon_update, cleanup_processes,
    get_run_history, get_runner_status, get_schedule, launch_bot_updater, launch_game,
    list_screenshots, open_automation_folder, read_bot_log, read_run_log, read_screenshot_base64,
    run_dailies, scan_environment, set_process_low_priority, set_schedule, start_run_internal,
    stop_dailies, RunnerState,
};
use setup_manager::{
    auto_detect_paths, check_system_dependencies, export_halcyon_backup, get_paths_config,
    import_halcyon_backup, install_dependency, save_paths_config,
};
use ui_state::{
    get_remote_access_status, get_ui_state, save_ui_state, set_tailscale_serve,
};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    LogicalSize, Manager, Size, WindowEvent,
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

fn parse_cli_routine_arg() -> Option<String> {
    let args: Vec<String> = std::env::args().collect();
    for i in 0..args.len() {
        let a = args[i].as_str();
        if (a == "--run-routine" || a == "--routine") && i + 1 < args.len() {
            let val = args[i + 1].trim();
            if !val.is_empty() {
                return Some(val.to_string());
            }
        }
        if let Some(val) = a
            .strip_prefix("--run-routine=")
            .or_else(|| a.strip_prefix("--routine="))
        {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if std::env::args().any(|a| a == "--headless-bridge") {
        web_bridge::run_headless_server();
        return;
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(RunnerState::default())
        .manage(RoutineState::default())
        .manage(DiscordRpcState::default())
        .manage(WindowBehaviorState::default())
        .setup(|app| {
            // Recover any interrupted routine override backups from a crash/power loss
            let r_state = app.state::<RoutineState>();
            recover_on_startup(&r_state);

            // Start the local loopback HTTP/SSE bridge so browser/T3 Preview sessions
            // share live state with the desktop app (no-op if port 1422 is already bound).
            web_bridge::spawn_for_app(
                app.handle().clone(),
                app.state::<RunnerState>().inner().clone(),
                app.state::<RoutineState>().inner().clone(),
                app.state::<DiscordRpcState>().inner().clone(),
            );

            // If launched via Task Scheduler (`halcyon.exe --run-routine <id>`), start it automatically
            if let Some(cli_routine_id) = parse_cli_routine_arg() {
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(800));
                    let rs = handle.state::<RoutineState>();
                    let run_s = handle.state::<RunnerState>();
                    let _ = start_routine_internal(Some(handle.clone()), &rs, &run_s, cli_routine_id);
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
                        }
                    }
                    "run_all" => {
                        let state = app.state::<RunnerState>();
                        let _ = start_run_internal(
                            Some(app.clone()),
                            Arc::clone(&state.active),
                            "All".to_string(),
                        );
                    }
                    "quit" => {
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
            if let WindowEvent::CloseRequested { api, .. } = event {
                let behavior = window.state::<WindowBehaviorState>();
                if behavior.minimize_to_tray.load(Ordering::Relaxed) {
                    // Hide to system tray instead of closing
                    let _ = window.hide();
                    api.prevent_close();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            set_minimize_to_tray,
            set_window_size_preset,
            set_process_low_priority,
            set_discord_rpc,
            clear_discord_rpc,
            get_game_display_lang,
            save_game_display_lang,
            get_full_game_settings,
            save_full_game_settings,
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
            send_endgame_alert,
            get_ui_state,
            save_ui_state,
            get_remote_access_status,
            set_tailscale_serve,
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
