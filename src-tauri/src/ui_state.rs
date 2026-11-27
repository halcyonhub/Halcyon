use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;

use crate::runner::hidden_cmd;
use crate::web_bridge::BRIDGE_ADDR;

fn ui_state_path() -> PathBuf {
    let base = std::env::var("APPDATA").unwrap_or_else(|_| r"C:\Automation".to_string());
    PathBuf::from(base).join("Halcyon").join("ui_state.json")
}

#[tauri::command]
pub async fn get_ui_state() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let path = ui_state_path();
        if !path.exists() {
            return Ok(Value::Null);
        }
        let raw = fs::read_to_string(&path)
            .map_err(|e| format!("Failed to read ui_state.json: {e}"))?;
        let trimmed = raw.trim_start_matches('\u{feff}');
        if trimmed.trim().is_empty() {
            return Ok(Value::Null);
        }
        serde_json::from_str::<Value>(trimmed)
            .map_err(|e| format!("Failed to parse ui_state.json: {e}"))
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn save_ui_state(state: Value) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = ui_state_path();
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create Halcyon directory: {e}"))?;
        }
        let text = serde_json::to_string_pretty(&state)
            .map_err(|e| format!("Failed to serialize UI state: {e}"))?;
        fs::write(path, text).map_err(|e| format!("Failed to save ui_state.json: {e}"))
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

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

fn find_tailscale_exe() -> Option<String> {
    let direct = r"C:\Program Files\Tailscale\tailscale.exe";
    if std::path::Path::new(direct).exists() {
        return Some(direct.to_string());
    }
    let out = hidden_cmd("where.exe").arg("tailscale").output().ok()?;
    if out.status.success() {
        let line = String::from_utf8_lossy(&out.stdout)
            .lines()
            .next()
            .unwrap_or("")
            .trim()
            .to_string();
        if !line.is_empty() {
            return Some(line);
        }
    }
    None
}

fn query_remote_access_sync() -> RemoteAccessStatus {
    let bridge_running = std::net::TcpStream::connect(BRIDGE_ADDR).is_ok();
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

#[tauri::command]
pub async fn get_remote_access_status() -> RemoteAccessStatus {
    tauri::async_runtime::spawn_blocking(query_remote_access_sync)
        .await
        .unwrap_or(RemoteAccessStatus {
            bridge_running: false,
            bridge_url: format!("http://{BRIDGE_ADDR}"),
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

        let _ = json!({}); // keep serde_json import clean if needed
        Ok(query_remote_access_sync())
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}
