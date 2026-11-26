mod bot_config;
mod hoyolab;
mod runner;

use bot_config::{get_autostart_status, get_bot_config, save_bot_config, set_autostart};
use hoyolab::{
    disconnect_hoyolab, fetch_hoyolab_notes, get_hoyolab_status, save_hoyolab_cookie,
    set_hoyolab_account,
};
use runner::{
    check_bot_updates, cleanup_processes, get_run_history, get_runner_status, get_schedule,
    launch_bot_updater, list_screenshots, open_automation_folder, read_bot_log, read_run_log,
    read_screenshot_base64, run_dailies, scan_environment, set_schedule, start_run_internal,
    stop_dailies, RunnerState,
};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, WindowEvent,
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(RunnerState::default())
        .manage(WindowBehaviorState::default())
        .setup(|app| {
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
