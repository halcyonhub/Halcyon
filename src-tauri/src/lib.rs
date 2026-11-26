mod bot_config;
mod discord_rpc;
mod game_registry;
mod hoyolab;
mod routines;
mod runner;

use bot_config::{get_autostart_status, get_bot_config, save_bot_config, set_autostart};
use discord_rpc::{clear_discord_rpc, set_discord_rpc, DiscordRpcState};
use game_registry::{get_game_display_lang, save_game_display_lang};
use hoyolab::{
    disconnect_hoyolab, fetch_hoyolab_notes, get_hoyolab_status, save_hoyolab_cookie,
    set_hoyolab_account,
};
use routines::{
    cancel_power_action, delete_routine, execute_power_action_now, get_active_routine,
    get_routine_schedule, list_routines, recover_interrupted_overrides, recover_on_startup,
    run_routine, save_routine, start_routine_internal, stop_routine, sync_routine_schedule,
    RoutineState,
};
use runner::{
    check_bot_updates, cleanup_processes, get_run_history, get_runner_status, get_schedule,
    launch_bot_updater, list_screenshots, open_automation_folder, read_bot_log, read_run_log,
    read_screenshot_base64, run_dailies, scan_environment, set_process_low_priority, set_schedule,
    start_run_internal, stop_dailies, RunnerState,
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

            // If launched via Task Scheduler (`halcyon.exe --run-routine <id>`), start it automatically
            if let Some(cli_routine_id) = parse_cli_routine_arg() {
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(800));
                    let rs = handle.state::<RoutineState>();
                    let run_s = handle.state::<RunnerState>();
                    let _ = start_routine_internal(handle.clone(), &rs, &run_s, cli_routine_id);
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
                            app.clone(),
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
            scan_environment,
            get_run_history,
            read_run_log,
            read_bot_log,
            read_screenshot_base64,
            list_screenshots,
            open_automation_folder,
            launch_bot_updater,
            check_bot_updates,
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
            list_routines,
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
