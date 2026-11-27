use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::thread;

use crate::runner::{hidden_cmd, GameRunResult, SCREENSHOTS_DIR};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebhookConfig {
    pub enabled: bool,
    pub url: String,
    pub notify_on_run_complete: bool,
    pub notify_on_routine_complete: bool,
    pub notify_on_failure: bool,
    #[serde(default)]
    pub mention_on_failure: String,
    #[serde(default = "default_true")]
    pub include_screenshot: bool,
}

fn default_true() -> bool {
    true
}

impl Default for WebhookConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            url: String::new(),
            notify_on_run_complete: true,
            notify_on_routine_complete: true,
            notify_on_failure: true,
            mention_on_failure: String::new(),
            include_screenshot: true,
        }
    }
}

fn config_path() -> PathBuf {
    let base = std::env::var("APPDATA").unwrap_or_else(|_| r"C:\Automation".to_string());
    PathBuf::from(base).join("Halcyon").join("webhook.json")
}

pub fn load_config_sync() -> WebhookConfig {
    fs::read_to_string(config_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_config_sync(cfg: &WebhookConfig) -> Result<(), String> {
    let path = config_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Could not create config dir: {e}"))?;
    }
    let text = serde_json::to_string_pretty(cfg)
        .map_err(|e| format!("Failed to serialize webhook config: {e}"))?;
    fs::write(path, text).map_err(|e| format!("Failed to write webhook config: {e}"))
}

fn validate_discord_webhook_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Enter a Discord webhook URL.".to_string());
    }
    let valid_prefix = trimmed.starts_with("https://discord.com/api/webhooks/")
        || trimmed.starts_with("https://discordapp.com/api/webhooks/")
        || trimmed.starts_with("https://canary.discord.com/api/webhooks/")
        || trimmed.starts_with("https://ptb.discord.com/api/webhooks/");
    if !valid_prefix {
        return Err(
            "Webhook URL must start with https://discord.com/api/webhooks/".to_string(),
        );
    }
    Ok(trimmed.to_string())
}

fn post_webhook_payload(
    url: &str,
    payload: &Value,
    attachment_path: Option<&Path>,
) -> Result<(), String> {
    let payload_str = payload.to_string();
    let mut cmd = hidden_cmd("curl.exe");
    cmd.args(["-sS", "--fail", "--max-time", "15", "-X", "POST"]);

    if let Some(file) = attachment_path.filter(|p| p.is_file()) {
        // Discord multipart upload with payload_json + files[0]
        cmd.args([
            "-F",
            &format!("payload_json={payload_str}"),
            "-F",
            &format!("files[0]=@{}", file.to_string_lossy()),
            url,
        ]);
    } else {
        cmd.args([
            "-H",
            "Content-Type: application/json",
            "--data-raw",
            &payload_str,
            url,
        ]);
    }

    let out = cmd
        .output()
        .map_err(|e| format!("Failed to reach Discord webhook: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let body = String::from_utf8_lossy(&out.stdout).trim().to_string();
        return Err(if !body.is_empty() {
            format!("Discord webhook rejected payload: {body}")
        } else if !err.is_empty() {
            format!("Discord webhook failed: {err}")
        } else {
            "Discord webhook returned an error.".to_string()
        });
    }
    Ok(())
}

fn format_duration(secs: f64) -> String {
    let total = secs.round().max(0.0) as u64;
    let m = total / 60;
    let s = total % 60;
    if m > 0 {
        format!("{m}m {s}s")
    } else {
        format!("{s}s")
    }
}

fn latest_screenshot_for_game(game: &str) -> Option<PathBuf> {
    let p = Path::new(SCREENSHOTS_DIR).join(format!("latest_{game}.png"));
    if p.is_file() {
        Some(p)
    } else {
        None
    }
}

/// Fire-and-forget Discord webhook summary after a standalone daily run ends.
pub fn notify_run_finished_async(game: String, exit_code: Option<i32>, message: String) {
    thread::spawn(move || {
        let cfg = load_config_sync();
        if !cfg.enabled || cfg.url.trim().is_empty() {
            return;
        }
        let succeeded = exit_code == Some(0);
        if succeeded && !cfg.notify_on_run_complete {
            return;
        }
        if !succeeded && !cfg.notify_on_failure {
            return;
        }

        // Pull structured per-game details from C:\Automation\logs\latest.json when available
        let mut fields: Vec<Value> = Vec::new();
        let mut attachment: Option<PathBuf> = None;
        if let Ok(raw) = fs::read_to_string(r"C:\Automation\logs\latest.json") {
            let trimmed = raw.trim_start_matches('\u{feff}');
            if let Ok(v) = serde_json::from_str::<Value>(trimmed) {
                if let Some(arr) = v.get("results").and_then(|r| r.as_array()) {
                    for item in arr {
                        if let Ok(res) = serde_json::from_value::<GameRunResult>(item.clone()) {
                            let label = res.display_name.unwrap_or_else(|| res.game.clone());
                            let icon = if res.status == "success" { "✅" } else { "⚠️" };
                            let dur = res
                                .duration_sec
                                .map(format_duration)
                                .unwrap_or_else(|| "—".to_string());
                            let detail = if let Some(err) = res.error.filter(|e| !e.is_empty()) {
                                format!("{icon} {dur} · {err}")
                            } else {
                                format!("{icon} Completed in {dur}")
                            };
                            fields.push(json!({
                                "name": label,
                                "value": detail,
                                "inline": true
                            }));
                            if cfg.include_screenshot && attachment.is_none() {
                                if let Some(sp) = res.screenshot_path {
                                    let p = PathBuf::from(sp);
                                    if p.is_file() {
                                        attachment = Some(p);
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        if cfg.include_screenshot && attachment.is_none() && game != "All" {
            attachment = latest_screenshot_for_game(&game);
        }

        let color: u32 = if succeeded { 0x82BE90 } else { 0xEBA5AD };
        let title = if succeeded {
            format!("Halcyon · {game} dailies completed")
        } else {
            format!("Halcyon · {game} dailies finished with warnings")
        };

        let mut embed = json!({
            "title": title,
            "description": message,
            "color": color,
            "fields": fields,
            "footer": { "text": "Halcyon Automation Hub" },
        });
        if let Some(ref p) = attachment {
            if let Some(fname) = p.file_name().and_then(|n| n.to_str()) {
                embed["image"] = json!({ "url": format!("attachment://{fname}") });
            }
        }

        let mut payload = json!({
            "username": "Halcyon",
            "embeds": [embed],
        });
        if !succeeded && !cfg.mention_on_failure.trim().is_empty() {
            payload["content"] = json!(cfg.mention_on_failure.trim());
        }

        let _ = post_webhook_payload(&cfg.url, &payload, attachment.as_deref());
    });
}

/// Fire-and-forget Discord webhook summary after a Visual Routine finishes.
pub fn notify_routine_finished_async(
    routine_name: String,
    had_failure: bool,
    was_cancelled: bool,
    message: String,
    step_summaries: Vec<(String, String)>,
) {
    thread::spawn(move || {
        let cfg = load_config_sync();
        if !cfg.enabled || cfg.url.trim().is_empty() {
            return;
        }
        if !had_failure && !was_cancelled && !cfg.notify_on_routine_complete {
            return;
        }
        if (had_failure || was_cancelled) && !cfg.notify_on_failure {
            return;
        }

        let color: u32 = if was_cancelled {
            0xD6B46A
        } else if had_failure {
            0xEBA5AD
        } else {
            0x82BE90
        };

        let fields: Vec<Value> = step_summaries
            .into_iter()
            .take(12)
            .map(|(name, status)| {
                let icon = match status.as_str() {
                    "success" => "✅",
                    "failed" => "❌",
                    "skipped" => "⏭️",
                    _ => "•",
                };
                json!({
                    "name": name,
                    "value": format!("{icon} {status}"),
                    "inline": true
                })
            })
            .collect();

        let embed = json!({
            "title": format!("Routine · {routine_name}"),
            "description": message,
            "color": color,
            "fields": fields,
            "footer": { "text": "Halcyon Visual Routines" },
        });

        let mut payload = json!({
            "username": "Halcyon",
            "embeds": [embed],
        });
        if had_failure && !cfg.mention_on_failure.trim().is_empty() {
            payload["content"] = json!(cfg.mention_on_failure.trim());
        }

        let _ = post_webhook_payload(&cfg.url, &payload, None);
    });
}

#[tauri::command]
pub async fn get_webhook_config() -> WebhookConfig {
    tauri::async_runtime::spawn_blocking(load_config_sync)
        .await
        .unwrap_or_default()
}

#[tauri::command]
pub async fn save_webhook_config(mut config: WebhookConfig) -> Result<WebhookConfig, String> {
    tauri::async_runtime::spawn_blocking(move || {
        config.url = config.url.trim().to_string();
        if config.enabled || !config.url.is_empty() {
            config.url = validate_discord_webhook_url(&config.url)?;
        }
        save_config_sync(&config)?;
        Ok(config)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn test_discord_webhook(url: Option<String>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let target = match url.filter(|s| !s.trim().is_empty()) {
            Some(u) => validate_discord_webhook_url(&u)?,
            None => {
                let stored = load_config_sync();
                validate_discord_webhook_url(&stored.url)?
            }
        };

        let payload = json!({
            "username": "Halcyon",
            "embeds": [{
                "title": "Halcyon Webhook Connected",
                "description": "Test notification from Halcyon — daily run completions, routine summaries, and failure alerts will arrive here.",
                "color": 0x82BE90,
                "footer": { "text": "Halcyon Automation Hub" }
            }]
        });
        post_webhook_payload(&target, &payload, None)?;
        Ok("Test message delivered to Discord.".to_string())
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
        let cfg = load_config_sync();
        if !cfg.enabled || cfg.url.trim().is_empty() {
            return Ok(false);
        }
        let eta = if recovery_sec <= 0 || current >= max {
            "Capped now".to_string()
        } else {
            let h = recovery_sec / 3600;
            let m = (recovery_sec % 3600) / 60;
            if h > 0 {
                format!("Full in {h}h {m}m")
            } else {
                format!("Full in {m}m")
            }
        };
        let pct = if max > 0 {
            ((current as f64 / max as f64) * 100.0).round() as i32
        } else {
            100
        };
        let payload = json!({
            "username": "Halcyon",
            "embeds": [{
                "title": format!("{game} · {resource_name} near cap"),
                "description": format!("**{current} / {max}** ({pct}%) — {eta}"),
                "color": 0xD6B46A,
                "footer": { "text": "Halcyon Stamina Alert" }
            }]
        });
        post_webhook_payload(&cfg.url, &payload, None)?;
        Ok(true)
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
        let cfg = load_config_sync();
        if !cfg.enabled || cfg.url.trim().is_empty() {
            return Ok(false);
        }
        let time_text = if hours_left <= 1 {
            "Less than 1 hour left".to_string()
        } else {
            format!("{hours_left}h left before reset")
        };
        let payload = json!({
            "username": "Halcyon",
            "embeds": [{
                "title": format!("{game} · {mode_name} resets soon"),
                "description": format!("Current progress: **{progress_label}** — {time_text}"),
                "color": 0xD6B46A,
                "footer": { "text": "Halcyon Endgame Reset Reminder" }
            }]
        });
        post_webhook_payload(&cfg.url, &payload, None)?;
        Ok(true)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}
