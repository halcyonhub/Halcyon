use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use crate::events::EventSink;

use crate::bot_config::{
    bettergi_config_path, format_yaml_scalar, j_set, march7th_config_path,
    parse_onedragon_group_apps, resolve_onedragon_config_dir, run_elevated_powershell,
    yaml_set_keys, yaml_set_nested_map_val, OneDragonAppToggle,
};
use crate::hoyolab::fetch_stamina_for_game_sync;
use crate::runner::{
    cleanup_processes_sync, escape_ps_single_quoted, hidden_cmd, kill_process_tree, now_iso_like,
    parse_hhmm, ps_single_quoted, resolve_pwsh, runner_supports_hide_bot_windows,
    scan_environment_sync, spawn_bot_window_hider, ActiveRun, ActiveSlotGuard, PowerDecision,
    RunnerLogEvent, RunnerState, RunnerStateEvent, SlotOutcome,
};
use crate::setup_manager::{automation_root_dir, runner_script_path};
use crate::ui_state::UiStateStore;

/* ===========================
   DATA MODEL
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RoutinePosition {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RoutineNode {
    pub id: String,
    #[serde(rename = "type")]
    #[cfg_attr(test, ts(type = "RoutineNodeType"))]
    pub node_type: String,
    pub position: RoutinePosition,
    #[serde(default)]
    #[cfg_attr(test, ts(type = "Record<string, unknown>"))]
    pub data: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RoutineEdge {
    pub id: String,
    pub source: String,
    pub target: String,
    #[serde(rename = "sourceHandle", default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(rename = "sourceHandle", optional = nullable))]
    pub source_handle: Option<String>,
    #[serde(rename = "targetHandle", default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(rename = "targetHandle", optional = nullable))]
    pub target_handle: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional = nullable))]
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RoutineDocument {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional = nullable))]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional = nullable))]
    pub icon: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional = nullable))]
    pub color: Option<String>,
    #[serde(rename = "isDefault", default)]
    pub is_default: bool,
    #[serde(rename = "updatedAt", default)]
    pub updated_at: String,
    #[serde(default)]
    pub nodes: Vec<RoutineNode>,
    #[serde(default)]
    pub edges: Vec<RoutineEdge>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct NodeStateEvent {
    #[serde(rename = "routineId")]
    pub routine_id: String,
    #[serde(rename = "nodeId")]
    pub node_id: String,
    #[cfg_attr(test, ts(type = "RoutineNodeStatus"))]
    pub status: String, // "pending" | "running" | "success" | "failed" | "skipped"
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional = nullable))]
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RoutineStateEvent {
    pub running: bool,
    #[serde(rename = "routineId")]
    pub routine_id: Option<String>,
    #[serde(rename = "routineName")]
    pub routine_name: Option<String>,
    #[serde(rename = "hadFailure")]
    pub had_failure: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional = nullable))]
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PowerCountdownEvent {
    pub active: bool,
    #[cfg_attr(test, ts(type = "\"sleep\" | \"shutdown\""))]
    pub action: String, // "sleep" | "shutdown"
    #[serde(rename = "secondsTotal")]
    pub seconds_total: u32,
    #[serde(rename = "routineName")]
    pub routine_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct OverrideRecoveryReport {
    pub recovered: bool,
    pub games: Vec<String>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RoutineScheduleStatus {
    pub routine_id: String,
    pub task_name: String,
    pub registered: bool,
    pub mode: String,
    pub state: String,
    pub next_run: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ActiveRoutineRun {
    #[serde(rename = "routineId")]
    pub routine_id: String,
    #[serde(rename = "routineName")]
    pub routine_name: String,
    #[serde(rename = "startedAt")]
    pub started_at: String,
    #[serde(rename = "nodeStates")]
    #[cfg_attr(test, ts(type = "Record<string, RoutineNodeStatus>"))]
    pub node_states: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct DryRunNodeResult {
    #[serde(rename = "nodeId")]
    pub node_id: String,
    pub status: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct RoutineDryRunResult {
    pub nodes: Vec<DryRunNodeResult>,
    pub summary: String,
}

/// Routine-module state. Run exclusivity, cancellation, the attached bot pid and the
/// power countdown live in the shared [`crate::runner::AutomationSlot`] (`RunnerState`).
#[derive(Clone, Default)]
pub struct RoutineState {
    pub startup_recovery: Arc<Mutex<Option<OverrideRecoveryReport>>>,
}

/// Length of the cancellable sleep/shutdown countdown shown to the user.
const POWER_COUNTDOWN: Duration = Duration::from_secs(30);

/// Serializes every read-modify-write of `routines.json` within this process.
static ROUTINES_FILE_LOCK: Mutex<()> = Mutex::new(());

fn routines_file_lock() -> std::sync::MutexGuard<'static, ()> {
    ROUTINES_FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/* ===========================
   STORAGE PATHS & SEEDING
=========================== */

fn halcyon_data_dir() -> PathBuf {
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| automation_root_dir());
    base.join("Halcyon")
}

fn routines_file_path() -> PathBuf {
    halcyon_data_dir().join("routines.json")
}

fn override_backup_path() -> PathBuf {
    halcyon_data_dir().join("active_override_backup.json")
}

fn seeded_templates() -> Vec<RoutineDocument> {
    let now = now_iso_like();
    vec![
        RoutineDocument {
            id: "fast-dailies".to_string(),
            name: "Fast Dailies".to_string(),
            description: Some(
                "Standard Mon–Sat daily sweep across Genshin, Star Rail, and ZZZ with full cleanup."
                    .to_string(),
            ),
            icon: Some("zap".to_string()),
            color: Some("#60a5fa".to_string()),
            is_default: true,
            updated_at: now.clone(),
            nodes: vec![
                RoutineNode {
                    id: "trigger-1".to_string(),
                    node_type: "trigger".to_string(),
                    position: RoutinePosition { x: 48.0, y: 76.0 },
                    data: json!({
                        "mode": "manual",
                        "time": "04:00",
                        "weekdays": [1, 2, 3, 4, 5, 6]
                    }),
                },
                RoutineNode {
                    id: "game-gi".to_string(),
                    node_type: "game".to_string(),
                    position: RoutinePosition { x: 360.0, y: 56.0 },
                    data: json!({
                        "gameId": "GenshinImpact",
                        "cleanup": "close",
                        "overrides": {}
                    }),
                },
                RoutineNode {
                    id: "game-hsr".to_string(),
                    node_type: "game".to_string(),
                    position: RoutinePosition { x: 672.0, y: 56.0 },
                    data: json!({
                        "gameId": "StarRail",
                        "cleanup": "close",
                        "overrides": {}
                    }),
                },
                RoutineNode {
                    id: "game-zzz".to_string(),
                    node_type: "game".to_string(),
                    position: RoutinePosition { x: 224.0, y: 294.0 },
                    data: json!({
                        "gameId": "ZenlessZoneZero",
                        "cleanup": "close",
                        "overrides": {}
                    }),
                },
                RoutineNode {
                    id: "action-1".to_string(),
                    node_type: "action".to_string(),
                    position: RoutinePosition { x: 536.0, y: 312.0 },
                    data: json!({
                        "actionType": "close_all",
                        "skipOnFailure": true
                    }),
                },
            ],
            edges: vec![
                RoutineEdge {
                    id: "e-t-gi".to_string(),
                    source: "trigger-1".to_string(),
                    target: "game-gi".to_string(),
                    source_handle: Some("out".to_string()),
                    target_handle: None,
                    label: None,
                },
                RoutineEdge {
                    id: "e-gi-hsr".to_string(),
                    source: "game-gi".to_string(),
                    target: "game-hsr".to_string(),
                    source_handle: Some("success".to_string()),
                    target_handle: None,
                    label: None,
                },
                RoutineEdge {
                    id: "e-hsr-zzz".to_string(),
                    source: "game-hsr".to_string(),
                    target: "game-zzz".to_string(),
                    source_handle: Some("success".to_string()),
                    target_handle: None,
                    label: None,
                },
                RoutineEdge {
                    id: "e-zzz-act".to_string(),
                    source: "game-zzz".to_string(),
                    target: "action-1".to_string(),
                    source_handle: Some("success".to_string()),
                    target_handle: None,
                    label: None,
                },
            ],
        },
        RoutineDocument {
            id: "sunday-weeklies".to_string(),
            name: "Sunday Weeklies".to_string(),
            description: Some(
                "Sunday run enabling Divergent Universe & Echo of War in Star Rail plus Hollow Zero & Ridu Weekly in ZZZ."
                    .to_string(),
            ),
            icon: Some("calendar".to_string()),
            color: Some("#e5b84b".to_string()),
            is_default: false,
            updated_at: now,
            nodes: vec![
                RoutineNode {
                    id: "trigger-1".to_string(),
                    node_type: "trigger".to_string(),
                    position: RoutinePosition { x: 48.0, y: 76.0 },
                    data: json!({
                        "mode": "daily",
                        "time": "04:00",
                        "weekdays": [0]
                    }),
                },
                RoutineNode {
                    id: "game-gi".to_string(),
                    node_type: "game".to_string(),
                    position: RoutinePosition { x: 360.0, y: 56.0 },
                    data: json!({
                        "gameId": "GenshinImpact",
                        "cleanup": "close",
                        "overrides": {}
                    }),
                },
                RoutineNode {
                    id: "game-hsr".to_string(),
                    node_type: "game".to_string(),
                    position: RoutinePosition { x: 672.0, y: 56.0 },
                    data: json!({
                        "gameId": "StarRail",
                        "cleanup": "close",
                        "overrides": {
                            "weekly_divergent_enable": true,
                            "echo_of_war_enable": true
                        }
                    }),
                },
                RoutineNode {
                    id: "game-zzz".to_string(),
                    node_type: "game".to_string(),
                    position: RoutinePosition { x: 224.0, y: 294.0 },
                    data: json!({
                        "gameId": "ZenlessZoneZero",
                        "cleanup": "close",
                        "overrides": {
                            "hollow_zero": true,
                            "ridu_weekly": true
                        }
                    }),
                },
                RoutineNode {
                    id: "action-1".to_string(),
                    node_type: "action".to_string(),
                    position: RoutinePosition { x: 536.0, y: 312.0 },
                    data: json!({
                        "actionType": "close_all",
                        "skipOnFailure": true
                    }),
                },
            ],
            edges: vec![
                RoutineEdge {
                    id: "e-t-gi".to_string(),
                    source: "trigger-1".to_string(),
                    target: "game-gi".to_string(),
                    source_handle: Some("out".to_string()),
                    target_handle: None,
                    label: None,
                },
                RoutineEdge {
                    id: "e-gi-hsr".to_string(),
                    source: "game-gi".to_string(),
                    target: "game-hsr".to_string(),
                    source_handle: Some("success".to_string()),
                    target_handle: None,
                    label: None,
                },
                RoutineEdge {
                    id: "e-hsr-zzz".to_string(),
                    source: "game-hsr".to_string(),
                    target: "game-zzz".to_string(),
                    source_handle: Some("success".to_string()),
                    target_handle: None,
                    label: None,
                },
                RoutineEdge {
                    id: "e-zzz-act".to_string(),
                    source: "game-zzz".to_string(),
                    target: "action-1".to_string(),
                    source_handle: Some("success".to_string()),
                    target_handle: None,
                    label: None,
                },
            ],
        },
    ]
}

fn write_routines_disk(routines: &[RoutineDocument]) -> Result<(), String> {
    let path = routines_file_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create Halcyon config directory: {e}"))?;
    }
    let json_str = serde_json::to_string_pretty(routines)
        .map_err(|e| format!("Failed to serialize routines: {e}"))?;
    crate::http_client::atomic_write(&path, json_str.as_bytes())
        .map_err(|e| format!("Failed to save routines.json: {e}"))
}

fn upgrade_legacy_seeded_layout(routines: &mut [RoutineDocument]) -> bool {
    const LEGACY_POSITIONS: [(&str, f64, f64); 5] = [
        ("trigger-1", 40.0, 60.0),
        ("game-gi", 350.0, 96.0),
        ("game-hsr", 660.0, 132.0),
        ("game-zzz", 160.0, 270.0),
        ("action-1", 470.0, 306.0),
    ];
    const CLEAN_POSITIONS: [(&str, f64, f64); 5] = [
        ("trigger-1", 48.0, 76.0),
        ("game-gi", 360.0, 56.0),
        ("game-hsr", 672.0, 56.0),
        ("game-zzz", 224.0, 294.0),
        ("action-1", 536.0, 312.0),
    ];

    let mut changed = false;
    for routine in routines.iter_mut() {
        if routine.nodes.len() != LEGACY_POSITIONS.len() {
            continue;
        }
        let matches_legacy = LEGACY_POSITIONS.iter().all(|(id, lx, ly)| {
            routine.nodes.iter().any(|n| {
                n.id == *id
                    && (n.position.x - lx).abs() < 0.5
                    && (n.position.y - ly).abs() < 0.5
            })
        });
        if matches_legacy {
            for (id, nx, ny) in CLEAN_POSITIONS {
                if let Some(node) = routine.nodes.iter_mut().find(|n| n.id == id) {
                    node.position.x = nx;
                    node.position.y = ny;
                }
            }
            changed = true;
        }
    }
    changed
}

pub fn load_routines_sync() -> Result<Vec<RoutineDocument>, String> {
    let _lock = routines_file_lock();
    load_routines_locked()
}

/// Load (seeding/upgrading on disk as needed). Caller holds [`routines_file_lock`].
fn load_routines_locked() -> Result<Vec<RoutineDocument>, String> {
    let path = routines_file_path();
    if !path.exists() {
        let seeded = seeded_templates();
        let _ = write_routines_disk(&seeded);
        return Ok(seeded);
    }
    let raw = fs::read_to_string(&path).map_err(|e| format!("Failed to read routines.json: {e}"))?;
    let trimmed = raw.trim_start_matches('\u{feff}');
    if trimmed.trim().is_empty() {
        let seeded = seeded_templates();
        let _ = write_routines_disk(&seeded);
        return Ok(seeded);
    }
    let mut routines = serde_json::from_str::<Vec<RoutineDocument>>(trimmed)
        .map_err(|e| format!("Failed to parse routines.json: {e}"))?;
    if upgrade_legacy_seeded_layout(&mut routines) {
        let _ = write_routines_disk(&routines);
    }
    Ok(routines)
}

pub fn dry_run_routine_sync(routine: RoutineDocument) -> Result<RoutineDryRunResult, String> {
    let trigger = routine
        .nodes
        .iter()
        .find(|n| n.node_type == "trigger")
        .ok_or_else(|| "Routine is missing a Trigger node.".to_string())?;

    let mut results: Vec<DryRunNodeResult> = Vec::new();
    let mut visited: HashSet<String> = HashSet::new();
    let mut planned_games: Vec<String> = Vec::new();

    visited.insert(trigger.id.clone());
    results.push(DryRunNodeResult {
        node_id: trigger.id.clone(),
        status: "success".to_string(),
        detail: "Trigger matched".to_string(),
    });

    let mut current_id = find_next_node_id(&routine.edges, &trigger.id, &["out"], true);
    let mut hops = 0usize;
    while let Some(nid) = current_id {
        if hops >= 64 || visited.contains(&nid) {
            break;
        }
        hops += 1;
        visited.insert(nid.clone());

        let Some(node) = routine.nodes.iter().find(|n| n.id == nid) else {
            break;
        };

        match node.node_type.as_str() {
            "condition" => {
                let (passed, detail) = evaluate_condition(node);
                results.push(DryRunNodeResult {
                    node_id: node.id.clone(),
                    status: "success".to_string(),
                    detail: format!("{} ({})", if passed { "True" } else { "False" }, detail),
                });
                current_id = if passed {
                    find_next_node_id(&routine.edges, &node.id, &["true"], false)
                } else {
                    find_next_node_id(&routine.edges, &node.id, &["false"], false)
                };
            }
            "game" => {
                let gid = node
                    .data
                    .get("gameId")
                    .and_then(|v| v.as_str())
                    .unwrap_or("GenshinImpact")
                    .to_string();
                planned_games.push(gid.clone());
                results.push(DryRunNodeResult {
                    node_id: node.id.clone(),
                    status: "running".to_string(),
                    detail: format!("Would run {gid}"),
                });
                current_id =
                    find_next_node_id(&routine.edges, &node.id, &["success", "out"], true);
            }
            "action" => {
                let act = node
                    .data
                    .get("actionType")
                    .and_then(|v| v.as_str())
                    .unwrap_or("close_all");
                results.push(DryRunNodeResult {
                    node_id: node.id.clone(),
                    status: "success".to_string(),
                    detail: format!("Would run action: {act}"),
                });
                break;
            }
            // Same pass-through as the live walk, so the dry run neither hides the node nor
            // stops short of games the real run would still reach.
            _ => {
                results.push(DryRunNodeResult {
                    node_id: node.id.clone(),
                    status: "success".to_string(),
                    detail: pass_through_detail(node),
                });
                current_id = find_next_node_id(&routine.edges, &node.id, PASS_THROUGH_HANDLES, true);
            }
        }
    }

    for node in &routine.nodes {
        if !visited.contains(&node.id) {
            results.push(DryRunNodeResult {
                node_id: node.id.clone(),
                status: "skipped".to_string(),
                detail: "Not on active branch".to_string(),
            });
        }
    }

    let summary = if planned_games.is_empty() {
        "Dry run complete: no games would run right now.".to_string()
    } else {
        format!(
            "Would run {} game{}: {}",
            planned_games.len(),
            if planned_games.len() == 1 { "" } else { "s" },
            planned_games.join(" → ")
        )
    };

    Ok(RoutineDryRunResult {
        nodes: results,
        summary,
    })
}

pub fn save_routine_sync(mut routine: RoutineDocument) -> Result<RoutineDocument, String> {
    if routine.id.trim().is_empty() {
        return Err("Routine ID cannot be empty".to_string());
    }
    if routine.name.trim().is_empty() {
        routine.name = "Untitled Routine".to_string();
    }
    routine.updated_at = now_iso_like();

    let _lock = routines_file_lock();
    let mut list = load_routines_locked()?;
    if routine.is_default {
        for r in &mut list {
            if r.id != routine.id {
                r.is_default = false;
            }
        }
    }
    if let Some(existing) = list.iter_mut().find(|r| r.id == routine.id) {
        *existing = routine.clone();
    } else {
        list.push(routine.clone());
    }
    write_routines_disk(&list)?;
    Ok(routine)
}

pub fn delete_routine_sync(id: String) -> Result<(), String> {
    let _lock = routines_file_lock();
    let mut list = load_routines_locked()?;
    let before = list.len();
    list.retain(|r| r.id != id);
    if list.len() == before {
        return Err(format!("Routine '{id}' not found"));
    }
    if !list.iter().any(|r| r.is_default) {
        if let Some(first) = list.first_mut() {
            first.is_default = true;
        }
    }
    write_routines_disk(&list)?;
    // Run scheduled-task cleanup asynchronously so deleting a routine is instant (<2ms).
    // Check existence first via native schtasks so unscheduled routines never prompt UAC;
    // try native delete before escalating via run_elevated_powershell for admin-owned tasks.
    let task_name = routine_task_name(&id);
    thread::spawn(move || {
        if !crate::bot_config::schtasks_task_exists(&task_name) {
            return;
        }
        if crate::bot_config::schtasks_delete_task(&task_name).is_ok() {
            return;
        }
        let script = format!(
            r#"$ErrorActionPreference = 'Stop'
$t = Get-ScheduledTask -TaskName '{task_name}' -ErrorAction SilentlyContinue
if ($t) {{
    Unregister-ScheduledTask -TaskName '{task_name}' -Confirm:$false
}}
"#
        );
        let _ = run_elevated_powershell(
            &script,
            "halcyon_routine_del",
            "Administrator approval was cancelled. Approve UAC to remove this routine's schedule.",
        );
    });
    Ok(())
}

/* ===========================
   CRASH-SAFE OVERRIDE MANAGER
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
struct OverrideBackupFile {
    path: String,
    content_b64: String,
    existed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ActiveOverrideBackup {
    game: String,
    routine_id: String,
    created_at: String,
    files: Vec<OverrideBackupFile>,
}

fn backup_files_for_game(game: &str) -> Result<Vec<PathBuf>, String> {
    match game {
        "GenshinImpact" => {
            let mut paths = vec![bettergi_config_path()];
            if let Some(od_path) = crate::bot_config::bettergi_active_one_dragon_profile_path() {
                paths.push(od_path);
            }
            Ok(paths)
        }
        "StarRail" => Ok(vec![march7th_config_path()]),
        "ZenlessZoneZero" => {
            let cfg_dir = resolve_onedragon_config_dir();
            Ok(vec![
                cfg_dir.join("one_dragon").join("charge_plan.yml"),
                cfg_dir.join("one_dragon").join("_group.yml"),
            ])
        }
        "Endfield" => Ok(vec![crate::bot_config::resolve_maaend_config_path()]),
        "Arknights" => Ok(vec![crate::bot_config::resolve_maa_config_path()]),
        "Nikke" => Ok(vec![crate::bot_config::resolve_nkas_config_path()]),
        "FateGrandOrder" => Ok(vec![crate::bot_config::resolve_maafgo_config_path()]),
        _ => Err(format!("Unsupported game for overrides: {game}")),
    }
}

pub(crate) fn restore_game_overrides_sync() -> Result<OverrideRecoveryReport, String> {
    let backup_path = override_backup_path();
    let raw = match fs::read_to_string(&backup_path) {
        Ok(s) => s,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Ok(OverrideRecoveryReport {
                recovered: false,
                games: Vec::new(),
                message: None,
            });
        }
        Err(e) => return Err(format!("Failed to read active override backup: {e}")),
    };
    let backup: ActiveOverrideBackup = serde_json::from_str(&raw)
        .map_err(|e| format!("Failed to parse active override backup: {e}"))?;

    for f in &backup.files {
        let p = PathBuf::from(&f.path);
        if f.existed {
            let bytes = STANDARD
                .decode(&f.content_b64)
                .map_err(|e| format!("Failed to decode backup for {}: {e}", f.path))?;
            crate::http_client::atomic_write(&p, &bytes)
                .map_err(|e| format!("Failed to restore {}: {e}", f.path))?;
        } else if p.exists() {
            let _ = fs::remove_file(&p);
        }
    }

    let _ = fs::remove_file(&backup_path);
    Ok(OverrideRecoveryReport {
        recovered: true,
        games: vec![backup.game.clone()],
        message: Some(format!(
            "Restored {} bot config after an interrupted run.",
            backup.game
        )),
    })
}

struct OverrideGuard {
    active: bool,
}

impl OverrideGuard {
    fn apply(
        game: &str,
        routine_id: &str,
        overrides: &Map<String, Value>,
    ) -> Result<Self, String> {
        if overrides.is_empty() {
            return Ok(Self { active: false });
        }

        // If a stale backup exists from a prior interrupted run, restore it first
        if override_backup_path().exists() {
            let _ = restore_game_overrides_sync();
        }

        let paths = backup_files_for_game(game)?;
        let mut backed_up = Vec::new();
        for p in &paths {
            if p.exists() {
                let bytes = fs::read(p)
                    .map_err(|e| format!("Failed to snapshot {}: {e}", p.display()))?;
                backed_up.push(OverrideBackupFile {
                    path: p.to_string_lossy().to_string(),
                    content_b64: STANDARD.encode(bytes),
                    existed: true,
                });
            } else {
                backed_up.push(OverrideBackupFile {
                    path: p.to_string_lossy().to_string(),
                    content_b64: String::new(),
                    existed: false,
                });
            }
        }

        let backup = ActiveOverrideBackup {
            game: game.to_string(),
            routine_id: routine_id.to_string(),
            created_at: now_iso_like(),
            files: backed_up,
        };

        let backup_json = serde_json::to_string_pretty(&backup)
            .map_err(|e| format!("Failed to serialize override backup: {e}"))?;
        crate::http_client::atomic_write(&override_backup_path(), backup_json.as_bytes())
            .map_err(|e| format!("Failed to write override backup: {e}"))?;

        let guard = Self { active: true };

        if let Err(e) = mutate_bot_config_with_overrides(game, overrides) {
            drop(guard);
            return Err(e);
        }

        Ok(guard)
    }

    fn restore_now(mut self) -> Result<(), String> {
        if self.active {
            self.active = false;
            restore_game_overrides_sync()?;
        }
        Ok(())
    }
}

impl Drop for OverrideGuard {
    fn drop(&mut self) {
        if self.active {
            self.active = false;
            let _ = restore_game_overrides_sync();
        }
    }
}

fn mutate_bot_config_with_overrides(
    game: &str,
    overrides: &Map<String, Value>,
) -> Result<(), String> {
    match game {
        "GenshinImpact" => {
            let path_buf = bettergi_config_path();
            let path = path_buf.as_path();
            if !path.exists() {
                return Err(format!("BetterGI config not found at {}", path.display()));
            }
            let raw = fs::read_to_string(path)
                .map_err(|e| format!("Failed to read BetterGI config: {e}"))?;
            let mut v: Value = serde_json::from_str(raw.trim_start_matches('\u{feff}'))
                .map_err(|e| format!("Failed to parse BetterGI config.json: {e}"))?;

            if let Some(val) = overrides.get("domain_name").and_then(|x| x.as_str()) {
                j_set(&mut v, &["autoDomainConfig", "domainName"], json!(val));
            }
            if let Some(val) = overrides.get("party_name").and_then(|x| x.as_str()) {
                j_set(&mut v, &["autoDomainConfig", "partyName"], json!(val));
            }
            if let Some(val) = overrides.get("auto_domain").and_then(|x| x.as_bool()) {
                j_set(
                    &mut v,
                    &["autoDomainConfig", "trainingGuideCalculateRunsEnabled"],
                    json!(val),
                );
            }
            if let Some(val) = overrides
                .get("training_guide_calc_runs")
                .and_then(|x| x.as_bool())
            {
                j_set(
                    &mut v,
                    &["autoDomainConfig", "trainingGuideCalculateRunsEnabled"],
                    json!(val),
                );
            }
            if let Some(val) = overrides.get("specify_resin_use").and_then(|x| x.as_bool()) {
                j_set(&mut v, &["autoDomainConfig", "specifyResinUse"], json!(val));
            }
            if let Some(val) = overrides
                .get("auto_artifact_salvage")
                .and_then(|x| x.as_bool())
            {
                j_set(
                    &mut v,
                    &["autoDomainConfig", "autoArtifactSalvage"],
                    json!(val),
                );
            }
            if let Some(val) = overrides
                .get("auto_claim_daily_rewards")
                .and_then(|x| x.as_bool())
            {
                j_set(
                    &mut v,
                    &["autoSkipConfig", "autoGetDailyRewardsEnabled"],
                    json!(val),
                );
            }
            if let Some(val) = overrides.get("auto_re_explore").and_then(|x| x.as_bool()) {
                j_set(
                    &mut v,
                    &["autoSkipConfig", "autoReExploreEnabled"],
                    json!(val),
                );
            }

            let out = serde_json::to_string_pretty(&v)
                .map_err(|e| format!("Failed to serialize BetterGI config: {e}"))?;
            crate::http_client::atomic_write(path, out.as_bytes())
                .map_err(|e| format!("Failed to write BetterGI config: {e}"))?;

            // Keep active One-Dragon profile's DomainName / PartyName aligned when overridden.
            let domain_override = overrides.get("domain_name").and_then(|x| x.as_str());
            let party_override = overrides.get("party_name").and_then(|x| x.as_str());
            if domain_override.is_some() || party_override.is_some() {
                if let Some(od_path) = crate::bot_config::bettergi_active_one_dragon_profile_path() {
                    if let Ok(od_raw) = fs::read_to_string(&od_path) {
                        if let Ok(mut od_val) =
                            serde_json::from_str::<Value>(od_raw.trim_start_matches('\u{feff}'))
                        {
                            if let Some(val) = domain_override {
                                j_set(&mut od_val, &["DomainName"], json!(val));
                            }
                            if let Some(val) = party_override {
                                j_set(&mut od_val, &["PartyName"], json!(val));
                            }
                            if let Ok(od_out) = serde_json::to_string_pretty(&od_val) {
                                let _ = crate::http_client::atomic_write(&od_path, od_out.as_bytes());
                            }
                        }
                    }
                }
            }
            Ok(())
        }
        "StarRail" => {
            let path_buf = march7th_config_path();
            let path = path_buf.as_path();
            if !path.exists() {
                return Err(format!(
                    "March7thAssistant config not found at {}",
                    path.display()
                ));
            }
            let raw = fs::read_to_string(path)
                .map_err(|e| format!("Failed to read March7thAssistant config.yaml: {e}"))?;

            let b = |v: bool| if v { "true".to_string() } else { "false".to_string() };
            let mut updates: Vec<(&str, String)> = Vec::new();

            let bool_keys = [
                "power_enable",
                "daily_enable",
                "weekly_divergent_enable",
                "echo_of_war_enable",
                "currencywars_enable",
                "forgottenhall_enable",
                "purefiction_enable",
                "apocalyptic_enable",
                "use_reserved_trailblaze_power",
                "use_fuel",
                "relic_bag_cleanup_enable",
            ];
            for k in bool_keys {
                if let Some(val) = overrides.get(k).and_then(|x| x.as_bool()) {
                    updates.push((k, b(val)));
                }
            }

            let mut target_instance_type = overrides
                .get("instance_type")
                .and_then(|x| x.as_str())
                .map(|s| s.to_string());

            if let Some(ref itype) = target_instance_type {
                updates.push(("instance_type", format_yaml_scalar(itype, false)));
            }

            let mut updated = if updates.is_empty() {
                raw.clone()
            } else {
                yaml_set_keys(&raw, &updates)
            };

            if let Some(iname) = overrides.get("instance_name").and_then(|x| x.as_str()) {
                if !iname.trim().is_empty() {
                    if target_instance_type.is_none() {
                        // Read existing instance_type from file
                        for line in updated.lines() {
                            if let Some(rest) = line.strip_prefix("instance_type:") {
                                let clean = rest
                                    .split('#')
                                    .next()
                                    .unwrap_or("")
                                    .trim()
                                    .trim_matches('\'')
                                    .trim_matches('"')
                                    .to_string();
                                if !clean.is_empty() {
                                    target_instance_type = Some(clean);
                                }
                                break;
                            }
                        }
                    }
                    if let Some(itype) = target_instance_type {
                        updated = yaml_set_nested_map_val(
                            &updated,
                            "instance_names",
                            &itype,
                            &format_yaml_scalar(iname, false),
                        );
                    }
                }
            }

            crate::http_client::atomic_write(path, updated.as_bytes())
                .map_err(|e| format!("Failed to write March7thAssistant config.yaml: {e}"))?;
            Ok(())
        }
        "ZenlessZoneZero" => {
            let cfg_dir = resolve_onedragon_config_dir();
            if !cfg_dir.exists() {
                return Err(format!(
                    "OneDragon config folder not found: {}",
                    cfg_dir.display()
                ));
            }

            // 1. charge_plan.yml overrides
            let charge_file = cfg_dir.join("one_dragon").join("charge_plan.yml");
            if charge_file.exists() {
                let mut updates: Vec<(&str, String)> = Vec::new();
                if let Some(val) = overrides.get("charge_plan_loop").and_then(|x| x.as_bool()) {
                    updates.push((
                        "loop",
                        if val { "true" } else { "false" }.to_string(),
                    ));
                }
                if let Some(val) = overrides.get("restore_charge").and_then(|x| x.as_str()) {
                    updates.push(("restore_charge", format_yaml_scalar(val, false)));
                }
                let has_stage_override = overrides.contains_key("charge_category")
                    || overrides.contains_key("charge_mission_type")
                    || overrides.contains_key("charge_mission_name");
                if !updates.is_empty() || has_stage_override {
                    let charge_raw = fs::read_to_string(&charge_file).unwrap_or_default();
                    let mut charge_updated = if updates.is_empty() {
                        charge_raw
                    } else {
                        yaml_set_keys(&charge_raw, &updates)
                    };
                    if has_stage_override {
                        let (cur_cat, cur_type, cur_name) =
                            crate::bot_config::parse_onedragon_first_plan(&charge_updated);
                        let next_cat = overrides
                            .get("charge_category")
                            .and_then(|x| x.as_str())
                            .unwrap_or(&cur_cat);
                        let next_type = overrides
                            .get("charge_mission_type")
                            .and_then(|x| x.as_str())
                            .unwrap_or(&cur_type);
                        let next_name = overrides
                            .get("charge_mission_name")
                            .and_then(|x| x.as_str())
                            .unwrap_or(&cur_name);
                        charge_updated = crate::bot_config::update_onedragon_first_plan(
                            &charge_updated,
                            next_cat,
                            next_type,
                            next_name,
                        );
                    }
                    crate::http_client::atomic_write(&charge_file, charge_updated.as_bytes())
                        .map_err(|e| format!("Failed to write charge_plan.yml: {e}"))?;
                }
            }

            // 2. _group.yml app toggles
            let group_app_keys = [
                "hollow_zero",
                "lost_void",
                "ridu_weekly",
                "charge_plan",
                "coffee",
                "scratch_card",
                "daily_signin",
                "city_fund",
                "email",
                "engagement_reward",
                "commission_assistant",
            ];
            let mut app_overrides: Vec<(&str, bool)> = Vec::new();
            for k in group_app_keys {
                if let Some(val) = overrides.get(k).and_then(|x| x.as_bool()) {
                    app_overrides.push((k, val));
                }
            }

            if !app_overrides.is_empty() {
                let group_file = cfg_dir.join("one_dragon").join("_group.yml");
                let group_raw = fs::read_to_string(&group_file).unwrap_or_default();
                let mut apps = parse_onedragon_group_apps(&group_raw);
                for (app_id, enabled) in app_overrides {
                    if let Some(existing) = apps.iter_mut().find(|a| a.app_id == app_id) {
                        existing.enabled = enabled;
                    } else if app_id == "hollow_zero" {
                        // OneDragon versions may use lost_void or hollow_zero
                        if let Some(lv) = apps.iter_mut().find(|a| a.app_id == "lost_void") {
                            lv.enabled = enabled;
                        } else {
                            apps.push(OneDragonAppToggle {
                                app_id: app_id.to_string(),
                                enabled,
                            });
                        }
                    } else {
                        apps.push(OneDragonAppToggle {
                            app_id: app_id.to_string(),
                            enabled,
                        });
                    }
                }
                let mut group_out = String::from("app_list:\n");
                for app in &apps {
                    group_out.push_str(&format!(
                        "  - app_id: {}\n    enabled: {}\n",
                        app.app_id,
                        if app.enabled { "true" } else { "false" }
                    ));
                }
                if let Some(parent) = group_file.parent() {
                    let _ = fs::create_dir_all(parent);
                }
                crate::http_client::atomic_write(&group_file, group_out.as_bytes())
                    .map_err(|e| format!("Failed to write _group.yml: {e}"))?;
            }

            Ok(())
        }
        "Endfield" | "Arknights" | "Nikke" | "FateGrandOrder" => {
            let path = match game {
                "Arknights" => crate::bot_config::resolve_maa_config_path(),
                "Nikke" => crate::bot_config::resolve_nkas_config_path(),
                "FateGrandOrder" => crate::bot_config::resolve_maafgo_config_path(),
                _ => crate::bot_config::resolve_maaend_config_path(),
            };
            let mut val: Value = if path.exists() {
                fs::read_to_string(&path)
                    .ok()
                    .and_then(|raw| serde_json::from_str(&raw).ok())
                    .unwrap_or_else(|| json!({}))
            } else {
                json!({})
            };
            if let Some(obj) = val.as_object_mut() {
                for (k, v) in overrides {
                    obj.insert(k.clone(), v.clone());
                }
            }
            if let Some(parent) = path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let out = serde_json::to_string_pretty(&val)
                .map_err(|e| format!("Failed to serialize {game} overrides: {e}"))?;
            crate::http_client::atomic_write(&path, out.as_bytes())
                .map_err(|e| format!("Failed to write {game} overrides: {e}"))?;
            Ok(())
        }
        _ => Err(format!("Unsupported game: {game}")),
    }
}

pub fn recover_on_startup(state: &RoutineState) {
    let mut recovered_games: Vec<String> = Vec::new();
    let mut messages: Vec<String> = Vec::new();

    if let Ok(report) = restore_game_overrides_sync() {
        if report.recovered {
            recovered_games.extend(report.games);
            if let Some(msg) = report.message {
                messages.push(msg);
            }
        }
    }

    if let Ok(env_report) = crate::game_registry::recover_stale_bot_envs_on_startup_sync() {
        if !env_report.restored_games.is_empty() {
            for g in env_report.restored_games {
                if !recovered_games.contains(&g) {
                    recovered_games.push(g);
                }
            }
            if let Some(msg) = env_report.message {
                messages.push(msg);
            }
        }
    }

    if !recovered_games.is_empty() {
        if let Ok(mut guard) = state.startup_recovery.lock() {
            *guard = Some(OverrideRecoveryReport {
                recovered: true,
                games: recovered_games,
                message: Some(messages.join(" ")),
            });
        }
    }
}

pub fn recover_interrupted_overrides_sync(
    state: &RoutineState,
) -> Result<OverrideRecoveryReport, String> {
    if let Ok(mut guard) = state.startup_recovery.lock() {
        if let Some(cached) = guard.take() {
            return Ok(cached);
        }
    }
    let mut report = restore_game_overrides_sync()?;
    if let Ok(env_report) = crate::game_registry::recover_stale_bot_envs_on_startup_sync() {
        if !env_report.restored_games.is_empty() {
            report.recovered = true;
            for g in env_report.restored_games {
                if !report.games.contains(&g) {
                    report.games.push(g);
                }
            }
            if let Some(env_msg) = env_report.message {
                report.message = Some(match report.message {
                    Some(existing) if !existing.is_empty() => format!("{existing} {env_msg}"),
                    _ => env_msg,
                });
            }
        }
    }
    Ok(report)
}

/* ===========================
   PER-ROUTINE TASK SCHEDULER
=========================== */

fn sanitize_task_id(id: &str) -> String {
    let cleaned: String = id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() {
        "default".to_string()
    } else {
        cleaned.chars().take(48).collect()
    }
}

fn routine_task_name(id: &str) -> String {
    format!("HalcyonRoutine_{}", sanitize_task_id(id))
}

fn weekday_num_to_ps(d: u64) -> Option<&'static str> {
    match d {
        0 => Some("Sunday"),
        1 => Some("Monday"),
        2 => Some("Tuesday"),
        3 => Some("Wednesday"),
        4 => Some("Thursday"),
        5 => Some("Friday"),
        6 => Some("Saturday"),
        _ => None,
    }
}

/// Routine IDs are machine-generated (`routine-<base36>`, seeded slugs). Only IDs from
/// this alphabet are interpolated into scheduled-task scripts and command lines.
pub(crate) fn is_schedulable_routine_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

fn query_routine_schedule_sync(routine_id: &str, mode_hint: &str) -> RoutineScheduleStatus {
    let task_name = routine_task_name(routine_id);
    let script = format!(
        r#"
$t = Get-ScheduledTask -TaskName '{task_name}' -ErrorAction SilentlyContinue
if (-not $t) {{
    [ordered]@{{ registered = $false; state = 'Not scheduled'; next_run = $null }} | ConvertTo-Json -Compress
    exit 0
}}
$info = Get-ScheduledTaskInfo -TaskName '{task_name}' -ErrorAction SilentlyContinue
$nextRun = $null
if ($info -and $info.NextRunTime -and $info.NextRunTime.Year -gt 2000) {{
    $nextRun = $info.NextRunTime.ToString('o')
}}
[ordered]@{{ registered = $true; state = [string]$t.State; next_run = $nextRun }} | ConvertTo-Json -Compress
"#
    );

    let out = hidden_cmd("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &script])
        .output();

    if let Ok(o) = out {
        if o.status.success() {
            let text = String::from_utf8_lossy(&o.stdout);
            if let Ok(v) = serde_json::from_str::<Value>(text.trim()) {
                return RoutineScheduleStatus {
                    routine_id: routine_id.to_string(),
                    task_name,
                    registered: v
                        .get("registered")
                        .and_then(|x| x.as_bool())
                        .unwrap_or(false),
                    mode: mode_hint.to_string(),
                    state: v
                        .get("state")
                        .and_then(|x| x.as_str())
                        .unwrap_or("Unknown")
                        .to_string(),
                    next_run: v
                        .get("next_run")
                        .and_then(|x| x.as_str())
                        .map(|s| s.to_string()),
                };
            }
        }
    }

    RoutineScheduleStatus {
        routine_id: routine_id.to_string(),
        task_name,
        registered: false,
        mode: mode_hint.to_string(),
        state: "Not scheduled".to_string(),
        next_run: None,
    }
}

pub fn get_routine_schedule_sync(routine_id: String) -> Result<RoutineScheduleStatus, String> {
    let routines = load_routines_sync()?;
    let mode_hint = routines
        .iter()
        .find(|r| r.id == routine_id)
        .and_then(|r| r.nodes.iter().find(|n| n.node_type == "trigger"))
        .and_then(|n| n.data.get("mode").and_then(|v| v.as_str()))
        .unwrap_or("manual")
        .to_string();
    Ok(query_routine_schedule_sync(&routine_id, &mode_hint))
}

pub fn sync_routine_schedule_sync(routine_id: String) -> Result<RoutineScheduleStatus, String> {
    let routines = load_routines_sync()?;
    let routine = routines
        .iter()
        .find(|r| r.id == routine_id)
        .ok_or_else(|| format!("Routine '{routine_id}' not found"))?;

    let trigger = routine.nodes.iter().find(|n| n.node_type == "trigger");
    let mode = trigger
        .and_then(|n| n.data.get("mode").and_then(|v| v.as_str()))
        .unwrap_or("manual");
    let raw_time = trigger
        .and_then(|n| n.data.get("time").and_then(|v| v.as_str()))
        .unwrap_or("04:00");
    let time = match parse_hhmm(raw_time) {
        Some(t) => t,
        None if mode == "daily" => {
            return Err(format!(
                "Invalid trigger time '{raw_time}'. Use 24-hour HH:MM between 00:00 and 23:59."
            ));
        }
        None => "04:00".to_string(),
    };
    let weekdays: Vec<u64> = trigger
        .and_then(|n| n.data.get("weekdays").and_then(|v| v.as_array()))
        .map(|arr| arr.iter().filter_map(|x| x.as_u64()).collect())
        .unwrap_or_default();

    let task_name = routine_task_name(&routine.id);

    if mode == "manual" {
        if !crate::bot_config::schtasks_task_exists(&task_name) {
            return Ok(query_routine_schedule_sync(&routine.id, "manual"));
        }
        if crate::bot_config::schtasks_delete_task(&task_name).is_ok() {
            return Ok(query_routine_schedule_sync(&routine.id, "manual"));
        }
        let script = format!(
            r#"$ErrorActionPreference = 'Stop'
$t = Get-ScheduledTask -TaskName '{task_name}' -ErrorAction SilentlyContinue
if ($t) {{
    Unregister-ScheduledTask -TaskName '{task_name}' -Confirm:$false
}}
"#
        );
        run_elevated_powershell(
            &script,
            "halcyon_routine_sched",
            "Administrator approval was cancelled. Approve UAC to remove this routine's schedule.",
        )?;
        return Ok(query_routine_schedule_sync(&routine.id, "manual"));
    }

    if !is_schedulable_routine_id(&routine.id) {
        return Err(format!(
            "Routine ID '{}' contains characters that cannot be scheduled. Duplicate the routine to give it a new ID.",
            escape_ps_single_quoted(&routine.id)
        ));
    }
    let exe = crate::installer::preferred_halcyon_exe()
        .to_string_lossy()
        .to_string();
    let exe_lit = ps_single_quoted(&exe);
    // The ID is allowlisted, so wrapping it in double quotes for the CLI is safe.
    let argument_lit = ps_single_quoted(&format!("--run-routine \"{}\"", routine.id));
    let description_lit = ps_single_quoted(&format!("Runs Halcyon routine: {}", routine.name));

    let trigger_line = match mode {
        "logon" => "$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user".to_string(),
        "daily" => {
            let mut unique_days: Vec<&str> = Vec::new();
            for d in &weekdays {
                if let Some(name) = weekday_num_to_ps(*d) {
                    if !unique_days.contains(&name) {
                        unique_days.push(name);
                    }
                }
            }
            if unique_days.is_empty() || unique_days.len() == 7 {
                format!("$trigger = New-ScheduledTaskTrigger -Daily -At '{time}'")
            } else {
                format!(
                    "$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek {} -At '{time}'",
                    unique_days.join(",")
                )
            }
        }
        _ => return Err(format!("Unsupported trigger mode: {mode}")),
    };

    let script = format!(
        r#"$ErrorActionPreference = 'Stop'
$user = "$env:USERDOMAIN\$env:USERNAME"
$action = New-ScheduledTaskAction -Execute {exe_lit} -Argument {argument_lit}
{trigger_line}
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 4) -StartWhenAvailable
Register-ScheduledTask -TaskName '{task_name}' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force -Description {description_lit} | Out-Null
"#
    );

    run_elevated_powershell(
        &script,
        "halcyon_routine_sched",
        "Administrator approval was cancelled. Approve UAC to register this routine's schedule.",
    )?;

    Ok(query_routine_schedule_sync(&routine.id, mode))
}

/* ===========================
   GRAPH EXECUTION ENGINE
=========================== */

fn current_local_weekday() -> u8 {
    crate::runner::current_local_weekday_win()
}

/// Whether the on-disk runner script has `-SkipCleanup` (mtime-cached in the runner, shared
/// with the `-HideBotWindows` check, so routine steps don't re-read the script each time).
fn runner_supports_skip_cleanup() -> bool {
    crate::runner::runner_supports_skip_cleanup()
}

fn emit_log(events: &EventSink, game: &str, line: impl Into<String>, stream: &str) {
    events.emit_runner_log(RunnerLogEvent {
        line: line.into(),
        stream: stream.to_string(),
        game: game.to_string(),
    });
}

fn emit_node_state(
    events: &EventSink,
    guard: &ActiveSlotGuard,
    routine_id: &str,
    node_id: &str,
    status: &str,
    detail: Option<String>,
) {
    guard.set_node_state(node_id, status);
    events.emit_routine_node_state(NodeStateEvent {
        routine_id: routine_id.to_string(),
        node_id: node_id.to_string(),
        status: status.to_string(),
        detail,
    });
}

/// Outgoing handles a node of any other type (an extra `trigger`, or a type this build does
/// not know) is followed through, in both the live run and the dry run.
const PASS_THROUGH_HANDLES: &[&str] = &["out", "success"];

fn pass_through_detail(node: &RoutineNode) -> String {
    match node.node_type.as_str() {
        "trigger" => "Extra trigger — passed through".to_string(),
        "" => "Untyped node — passed through".to_string(),
        other => format!("Unsupported node type '{other}' — passed through"),
    }
}

fn find_next_node_id(
    edges: &[RoutineEdge],
    source_id: &str,
    preferred_handles: &[&str],
    allow_fallback_unlabeled: bool,
) -> Option<String> {
    for h in preferred_handles {
        if let Some(e) = edges.iter().find(|e| {
            e.source == source_id
                && e.source_handle
                    .as_deref()
                    .map(|sh| sh.eq_ignore_ascii_case(h))
                    .unwrap_or(false)
        }) {
            return Some(e.target.clone());
        }
    }
    if allow_fallback_unlabeled {
        if let Some(e) = edges.iter().find(|e| {
            e.source == source_id
                && (e.source_handle.is_none()
                    || e.source_handle.as_deref() == Some("")
                    || e.source_handle.as_deref() == Some("out")
                    || e.source_handle.as_deref() == Some("success"))
        }) {
            return Some(e.target.clone());
        }
    }
    None
}

fn evaluate_condition(node: &RoutineNode) -> (bool, String) {
    let cond_type = node
        .data
        .get("conditionType")
        .and_then(|v| v.as_str())
        .unwrap_or("day_of_week");

    match cond_type {
        "day_of_week" => {
            let today = current_local_weekday();
            let days: Vec<u8> = node
                .data
                .get("weekdays")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.as_u64().map(|n| (n % 7) as u8))
                        .collect()
                })
                .unwrap_or_default();
            let day_names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
            let today_name = day_names.get(today as usize).copied().unwrap_or("Day");
            let matched = days.contains(&today);
            (
                matched,
                format!(
                    "Today is {today_name} ({})",
                    if matched { "matched" } else { "not matched" }
                ),
            )
        }
        "stamina" => {
            let game = node
                .data
                .get("gameId")
                .and_then(|v| v.as_str())
                .unwrap_or("GenshinImpact");
            let op = node
                .data
                .get("operator")
                .and_then(|v| v.as_str())
                .unwrap_or("gte");
            let threshold = node
                .data
                .get("threshold")
                .and_then(|v| v.as_i64())
                .unwrap_or(160) as i32;

            match fetch_stamina_for_game_sync(game) {
                Ok((cur, max, label)) => {
                    let matched = match op {
                        "gt" => cur > threshold,
                        "lte" => cur <= threshold,
                        "lt" => cur < threshold,
                        _ => cur >= threshold,
                    };
                    let sym = match op {
                        "gt" => ">",
                        "lte" => "≤",
                        "lt" => "<",
                        _ => "≥",
                    };
                    (
                        matched,
                        format!("{label} {cur}/{max} ({sym} {threshold} → {})", matched),
                    )
                }
                Err(e) => (false, format!("HoYoLAB check failed: {e}")),
            }
        }
        "bot_ready" => {
            let game = node
                .data
                .get("gameId")
                .and_then(|v| v.as_str())
                .unwrap_or("GenshinImpact");
            let scan = scan_environment_sync();
            let ready = scan
                .games
                .iter()
                .find(|g| g.id == game)
                .map(|g| g.bot_detected && scan.runner_script_found)
                .unwrap_or(false);
            (
                ready,
                format!(
                    "{game} bot {}",
                    if ready { "detected & ready" } else { "not found" }
                ),
            )
        }
        _ => (false, format!("Unknown condition type: {cond_type}")),
    }
}

#[allow(clippy::too_many_arguments)]
/// Waits for a step's log readers to drain its pipes so every line lands before the next
/// step. A process that outlived the step (one `taskkill /T` could not reach) can hold a
/// pipe open indefinitely, so once the run is stopped this stops waiting rather than keep
/// the automation slot busy; a dropped handle detaches its reader, which ends by itself
/// when the pipe finally closes.
fn join_log_readers(
    handles: impl IntoIterator<Item = thread::JoinHandle<()>>,
    guard: &ActiveSlotGuard,
) {
    for handle in handles {
        while !handle.is_finished() {
            if guard.is_cancelled() {
                return;
            }
            thread::sleep(Duration::from_millis(50));
        }
        let _ = handle.join();
    }
}

fn run_single_game_step(
    events: &EventSink,
    guard: &ActiveSlotGuard,
    routine_id: &str,
    game_id: &str,
    overrides: &Map<String, Value>,
    skip_cleanup: bool,
    hide_bot_windows: bool,
    auto_update: bool,
    on_status: &dyn Fn(String),
) -> Result<(), String> {
    let script_path = runner_script_path();
    let root_dir = automation_root_dir();
    if script_path.exists() {
        let _ = crate::setup_manager::ensure_workspace_scaffold(&root_dir);
    }
    if !script_path.exists() {
        return Err(format!("Runner script not found at {}", script_path.display()));
    }

    // Pre-daily native game update (before config overrides and before the bot starts).
    if auto_update {
        on_status(format!("Checking {game_id} for game updates..."));
        match crate::game_updater::auto_update_before_daily_sync(
            game_id,
            guard.cancel_flag(),
            events,
        ) {
            Ok(crate::game_updater::PreDailyOutcome::Updated(_)) => {
                on_status(format!("{game_id} updated — starting dailies..."));
            }
            Ok(_) => on_status(format!("Running {game_id}...")),
            Err(e) => {
                if guard.is_cancelled() || e == crate::game_updater::CANCELLED {
                    return Err(STOPPED_BY_USER.to_string());
                }
                return Err(format!("Pre-daily game update failed: {e}"));
            }
        }
    }
    if guard.is_cancelled() {
        return Err(STOPPED_BY_USER.to_string());
    }

    // Zero-touch bot config heal BEFORE OverrideGuard snapshots bot config files so
    // newly seeded files exist and healed game_exe paths survive override restoration.
    let _ = crate::bot_config::ensure_bot_runtime_config_ready(game_id);

    let override_guard = if !overrides.is_empty() {
        emit_log(
            events,
            game_id,
            format!(
                "[Routine] Backing up config and applying {} override(s) for {game_id}",
                overrides.len()
            ),
            "stdout",
        );
        Some(OverrideGuard::apply(game_id, routine_id, overrides)?)
    } else {
        None
    };

    let env_guard = match crate::game_registry::BotEnvGuard::enter(game_id) {
        Ok(g) => {
            if let Some(summary) = g.applied_summary() {
                emit_log(
                    events,
                    game_id,
                    format!(
                        "[Routine] Switched {game_id} to {summary} for bot run (will restore afterward)"
                    ),
                    "stdout",
                );
            }
            Some(g)
        }
        Err(e) => {
            emit_log(
                events,
                game_id,
                format!("[Routine] Warning applying bot display/language profile for {game_id}: {e}"),
                "stderr",
            );
            None
        }
    };

    let pwsh = resolve_pwsh();
    let mut args = vec![
        "-NoProfile".to_string(),
        "-ExecutionPolicy".to_string(),
        "Bypass".to_string(),
        "-File".to_string(),
        script_path.to_string_lossy().to_string(),
        "-Game".to_string(),
        game_id.to_string(),
    ];

    if runner_supports_hide_bot_windows() {
        args.push("-HideBotWindows".to_string());
        args.push(if hide_bot_windows {
            "true".to_string()
        } else {
            "false".to_string()
        });
    }

    if skip_cleanup {
        if runner_supports_skip_cleanup() {
            args.push("-SkipCleanup".to_string());
        } else {
            emit_log(
                events,
                game_id,
                format!(
                    "[Routine] Note: Leave-open requested, but {} has no -SkipCleanup switch; running standard step.",
                    script_path.display()
                ),
                "stdout",
            );
        }
    }

    let mut child = hidden_cmd(pwsh)
        .args(&args)
        .current_dir(&root_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to spawn runner for {game_id}: {e}"))?;

    let pid = child.id();
    if !guard.attach_process(pid, Some(game_id)) {
        // Stop arrived before the pid was published: nobody else can kill this child.
        kill_process_tree(pid);
        let _ = child.kill();
        let _ = child.wait();
        drop(env_guard);
        drop(override_guard);
        return Err(STOPPED_BY_USER.to_string());
    }
    let bot_hider_guard = if hide_bot_windows {
        Some(spawn_bot_window_hider(pid, game_id))
    } else {
        None
    };

    events.emit_runner_state(RunnerStateEvent {
        running: true,
        game: Some(game_id.to_string()),
        exit_code: None,
        message: Some(format!("Routine step: {game_id}")),
    });

    let out_handle = child.stdout.take().map(|stdout| {
        let events_out = events.clone();
        let game_out = game_id.to_string();
        thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines().map_while(Result::ok) {
                events_out.emit_runner_log(RunnerLogEvent {
                    line,
                    stream: "stdout".to_string(),
                    game: game_out.clone(),
                });
            }
        })
    });

    let err_handle = child.stderr.take().map(|stderr| {
        let events_err = events.clone();
        let game_err = game_id.to_string();
        thread::spawn(move || {
            let reader = BufReader::new(stderr);
            for line in reader.lines().map_while(Result::ok) {
                events_err.emit_runner_log(RunnerLogEvent {
                    line,
                    stream: "stderr".to_string(),
                    game: game_err.clone(),
                });
            }
        })
    });

    let status = child.wait();
    join_log_readers(out_handle.into_iter().chain(err_handle), guard);
    drop(bot_hider_guard);
    guard.detach_process(pid);

    // Restore game display/language settings (idempotent if run_gacha_dailies.ps1 already restored).
    if let Some(eg) = env_guard {
        match eg.restore_now() {
            Ok(true) => emit_log(
                events,
                game_id,
                format!("[Routine] Restored original {game_id} display & language settings"),
                "stdout",
            ),
            Ok(false) => {}
            Err(e) => emit_log(
                events,
                game_id,
                format!("[Routine] Warning restoring {game_id} display/language settings: {e}"),
                "stderr",
            ),
        }
    }

    // Explicitly restore overrides right after the step finishes (before any next step).
    if let Some(og) = override_guard {
        if let Err(e) = og.restore_now() {
            emit_log(
                events,
                game_id,
                format!("[Routine] Warning restoring overrides: {e}"),
                "stderr",
            );
        } else {
            emit_log(
                events,
                game_id,
                format!("[Routine] Restored original {game_id} bot config"),
                "stdout",
            );
        }
    }

    if guard.is_cancelled() {
        return Err(STOPPED_BY_USER.to_string());
    }

    match status {
        Ok(s) if s.success() => Ok(()),
        Ok(s) => Err(format!(
            "{game_id} exited with code {}",
            s.code().unwrap_or(-1)
        )),
        Err(e) => Err(format!("Failed waiting for {game_id}: {e}")),
    }
}

const STOPPED_BY_USER: &str = "Stopped by user";

/// Outcome of a routine power step (`sleep` / `shutdown`).
#[derive(Debug, Clone, PartialEq, Eq)]
enum PowerStepOutcome {
    Executed(String),
    Cancelled(String),
}

fn execute_power_action_with_countdown(
    events: &EventSink,
    guard: &ActiveSlotGuard,
    action: &str,
    routine_name: &str,
) -> Result<PowerStepOutcome, String> {
    let deadline = guard.begin_power_countdown(POWER_COUNTDOWN, action, routine_name);
    events.emit_power_countdown(PowerCountdownEvent {
        active: true,
        action: action.to_string(),
        seconds_total: POWER_COUNTDOWN.as_secs() as u32,
        routine_name: routine_name.to_string(),
    });

    let mut decision = guard.await_power_countdown_until(deadline);
    // Last re-check immediately before acting: a cancel or stop racing the deadline wins.
    if decision == PowerDecision::Proceed && guard.power_cancelled() {
        decision = PowerDecision::Cancelled;
    }

    events.emit_power_countdown(PowerCountdownEvent {
        active: false,
        action: action.to_string(),
        seconds_total: POWER_COUNTDOWN.as_secs() as u32,
        routine_name: routine_name.to_string(),
    });

    if decision == PowerDecision::Cancelled {
        return Ok(PowerStepOutcome::Cancelled(
            "Power action cancelled".to_string(),
        ));
    }

    match action {
        "sleep" => {
            hidden_cmd("rundll32.exe")
                .args(["powrprof.dll,SetSuspendState", "0,1,0"])
                .spawn()
                .map_err(|e| format!("Failed to put PC to sleep: {e}"))?;
            Ok(PowerStepOutcome::Executed("Putting PC to sleep".to_string()))
        }
        "shutdown" => {
            hidden_cmd("shutdown.exe")
                .args(["/s", "/t", "0"])
                .spawn()
                .map_err(|e| format!("Failed to shut down PC: {e}"))?;
            Ok(PowerStepOutcome::Executed("Shutting down PC".to_string()))
        }
        other => Err(format!("Unknown power action: {other}")),
    }
}

/// Why a terminal routine action must not run, if it must not.
fn terminal_action_block_reason(
    action_label: &str,
    had_failure: bool,
    skip_on_failure: bool,
    cancelled: bool,
) -> Option<String> {
    if cancelled {
        Some(format!("Skipped {action_label} because the routine was stopped"))
    } else if had_failure && skip_on_failure {
        Some(format!(
            "Skipped {action_label} because a previous game step failed"
        ))
    } else {
        None
    }
}

pub fn start_routine_internal(
    events: EventSink,
    runner_state: &RunnerState,
    ui_state: UiStateStore,
    routine_id: String,
) -> Result<ActiveRoutineRun, String> {
    let routines = load_routines_sync()?;
    let routine = routines
        .into_iter()
        .find(|r| r.id == routine_id)
        .ok_or_else(|| format!("Routine '{routine_id}' not found"))?;

    let trigger_node = routine
        .nodes
        .iter()
        .find(|n| n.node_type == "trigger")
        .ok_or_else(|| "Routine is missing a Trigger node".to_string())?
        .clone();

    let mut initial_states = HashMap::new();
    for n in &routine.nodes {
        initial_states.insert(n.id.clone(), "pending".to_string());
    }

    let started_at = now_iso_like();
    let active_info = ActiveRoutineRun {
        routine_id: routine.id.clone(),
        routine_name: routine.name.clone(),
        started_at: started_at.clone(),
        node_states: initial_states,
    };
    let runner_label = format!("Routine: {}", routine.name);

    // One reservation covers both the routine view and the runner status, so a daily run
    // and a routine can never overlap.
    let mut guard = runner_state.slot.acquire(
        ActiveRun {
            pid: 0,
            game: runner_label.clone(),
            started_at,
        },
        Some(active_info.clone()),
        events.clone(),
    )?;

    events.emit_routine_state(RoutineStateEvent {
        running: true,
        routine_id: Some(routine.id.clone()),
        routine_name: Some(routine.name.clone()),
        had_failure: false,
        message: Some(format!("Started routine: {}", routine.name)),
    });
    events.emit_runner_state(RunnerStateEvent {
        running: true,
        game: Some(runner_label),
        exit_code: None,
        message: Some(format!("Started routine: {}", routine.name)),
    });
    guard.announce();
    guard.set_fallback(SlotOutcome {
        exit_code: Some(1),
        message: format!("Routine '{}' could not start its worker", routine.name),
        had_failure: true,
    });

    thread::Builder::new()
        .name(format!("halcyon-routine-{}", sanitize_task_id(&routine.id)))
        .spawn(move || run_routine_graph(events, guard, routine, trigger_node, ui_state))
        .map_err(|e| format!("Failed to spawn routine worker thread: {e}"))?;

    Ok(active_info)
}

/// Routine worker body. Owns the slot guard: it is released (and `running: false` emitted)
/// only after the last step's overrides are restored and its bot process has exited.
fn run_routine_graph(
    events: EventSink,
    guard: ActiveSlotGuard,
    routine: RoutineDocument,
    trigger_node: RoutineNode,
    ui_state: UiStateStore,
) {
    let mut awake_guard = Some(crate::win32_native::AwakeGuard::acquire());
    let events_ref = &events;
    let guard_ref = &guard;
    let mut had_failure = false;
    let mut visited: HashSet<String> = HashSet::new();

    // Mark all nodes pending initially
    for n in &routine.nodes {
        emit_node_state(events_ref, guard_ref, &routine.id, &n.id, "pending", None);
    }

    // Trigger node succeeds immediately
    emit_node_state(
        events_ref,
        guard_ref,
        &routine.id,
        &trigger_node.id,
        "success",
        Some("Triggered".to_string()),
    );
    visited.insert(trigger_node.id.clone());

    let has_leave_last_action = routine.nodes.iter().any(|n| {
        n.node_type == "action"
            && n.data.get("actionType").and_then(|v| v.as_str()) == Some("leave_last_open")
    });

    let mut current_id = find_next_node_id(&routine.edges, &trigger_node.id, &["out"], true);

    let mut hops = 0usize;
    while let Some(nid) = current_id {
        if guard.is_cancelled() {
            break;
        }
        if hops >= 64 || visited.contains(&nid) {
            emit_log(
                events_ref,
                &routine.name,
                "[Routine] Cycle or hop limit reached — halting graph traversal.",
                "stderr",
            );
            break;
        }
        hops += 1;
        visited.insert(nid.clone());

        let Some(node) = routine.nodes.iter().find(|n| n.id == nid) else {
            break;
        };

        match node.node_type.as_str() {
            "condition" => {
                emit_node_state(
                    events_ref,
                    guard_ref,
                    &routine.id,
                    &node.id,
                    "running",
                    Some("Evaluating condition...".to_string()),
                );
                let (passed, detail) = evaluate_condition(node);
                emit_log(
                    events_ref,
                    &routine.name,
                    format!("[Condition] {detail}"),
                    "stdout",
                );
                emit_node_state(
                    events_ref,
                    guard_ref,
                    &routine.id,
                    &node.id,
                    "success",
                    Some(detail),
                );
                current_id = if passed {
                    find_next_node_id(&routine.edges, &node.id, &["true"], false)
                } else {
                    find_next_node_id(&routine.edges, &node.id, &["false"], false)
                };
            }
            "game" => {
                let game_id = node
                    .data
                    .get("gameId")
                    .and_then(|v| v.as_str())
                    .unwrap_or("GenshinImpact");
                let overrides = node
                    .data
                    .get("overrides")
                    .and_then(|v| v.as_object())
                    .cloned()
                    .unwrap_or_default();
                let step_cleanup = node
                    .data
                    .get("cleanup")
                    .and_then(|v| v.as_str())
                    .unwrap_or("close");

                // Check if the next node is an Action node (making this the final game)
                let next_success_id =
                    find_next_node_id(&routine.edges, &node.id, &["success", "out"], true);
                let next_is_terminal_action = next_success_id
                    .as_ref()
                    .and_then(|tid| routine.nodes.iter().find(|n| &n.id == tid))
                    .map(|n| n.node_type == "action")
                    .unwrap_or(true);
                let skip_cleanup = step_cleanup == "leave_open"
                    || (has_leave_last_action && next_is_terminal_action);

                emit_node_state(
                    events_ref,
                    guard_ref,
                    &routine.id,
                    &node.id,
                    "running",
                    Some(if overrides.is_empty() {
                        format!("Running {game_id}...")
                    } else {
                        format!(
                            "Running {game_id} ({} override{})...",
                            overrides.len(),
                            if overrides.len() == 1 { "" } else { "s" }
                        )
                    }),
                );

                let step_prefs = ui_state.get().prefs;
                let hide_bot_windows = step_prefs.hide_bot_windows;
                let auto_update = crate::game_updater::resolve_auto_update_flag(
                    node.data.get("autoUpdate"),
                    step_prefs.auto_update_games_before_dailies,
                );
                let on_status = |detail: String| {
                    emit_node_state(
                        events_ref,
                        guard_ref,
                        &routine.id,
                        &node.id,
                        "running",
                        Some(detail),
                    );
                };
                let res = run_single_game_step(
                    events_ref,
                    guard_ref,
                    &routine.id,
                    game_id,
                    &overrides,
                    skip_cleanup,
                    hide_bot_windows,
                    auto_update,
                    &on_status,
                );

                match res {
                    Ok(()) => {
                        emit_node_state(
                            events_ref,
                            guard_ref,
                            &routine.id,
                            &node.id,
                            "success",
                            Some("Completed".to_string()),
                        );
                        current_id = next_success_id;
                    }
                    Err(_) if guard.is_cancelled() => {
                        // A user stop is not a failed step: never follow the failure branch
                        // or advance to the next game / power action.
                        emit_node_state(
                            events_ref,
                            guard_ref,
                            &routine.id,
                            &node.id,
                            "skipped",
                            Some(STOPPED_BY_USER.to_string()),
                        );
                        break;
                    }
                    Err(err) => {
                        had_failure = true;
                        emit_log(
                            events_ref,
                            game_id,
                            format!("[Routine] Step failed: {err}"),
                            "stderr",
                        );
                        emit_node_state(
                            events_ref,
                            guard_ref,
                            &routine.id,
                            &node.id,
                            "failed",
                            Some(err),
                        );
                        // Follow explicit On Failure branch if wired; otherwise continue to next
                        let fail_next =
                            find_next_node_id(&routine.edges, &node.id, &["failure"], false);
                        current_id = fail_next.or(next_success_id);
                    }
                }
            }
            "action" => {
                let action_type = node
                    .data
                    .get("actionType")
                    .and_then(|v| v.as_str())
                    .unwrap_or("close_all");
                let skip_on_failure = node
                    .data
                    .get("skipOnFailure")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);

                emit_node_state(
                    events_ref,
                    guard_ref,
                    &routine.id,
                    &node.id,
                    "running",
                    Some(format!("Executing {action_type}...")),
                );

                let guarded_label = match action_type {
                    "lock_pc" => Some("Lock PC"),
                    "sleep" => Some("Sleep PC"),
                    "shutdown" => Some("Shut down PC"),
                    _ => None,
                };
                let blocked = guarded_label.and_then(|label| {
                    terminal_action_block_reason(
                        label,
                        had_failure,
                        skip_on_failure,
                        guard.is_cancelled(),
                    )
                });

                if let Some(msg) = blocked {
                    emit_log(
                        events_ref,
                        &routine.name,
                        format!("[Safety] {msg}"),
                        "stdout",
                    );
                    emit_node_state(
                        events_ref,
                        guard_ref,
                        &routine.id,
                        &node.id,
                        "skipped",
                        Some(msg),
                    );
                } else {
                    match action_type {
                        "close_all" => match cleanup_processes_sync() {
                            Ok(_) => emit_node_state(
                                events_ref,
                                guard_ref,
                                &routine.id,
                                &node.id,
                                "success",
                                Some("Closed all games & bots".to_string()),
                            ),
                            Err(e) => emit_node_state(
                                events_ref,
                                guard_ref,
                                &routine.id,
                                &node.id,
                                "failed",
                                Some(e),
                            ),
                        },
                        "leave_last_open" => {
                            emit_node_state(
                                events_ref,
                                guard_ref,
                                &routine.id,
                                &node.id,
                                "success",
                                Some("Left last game open".to_string()),
                            );
                        }
                        "lock_pc" => {
                            awake_guard.take();
                            let res = hidden_cmd("rundll32.exe")
                                .args(["user32.dll,LockWorkStation"])
                                .spawn();
                            match res {
                                Ok(_) => emit_node_state(
                                    events_ref,
                                    guard_ref,
                                    &routine.id,
                                    &node.id,
                                    "success",
                                    Some("Locked workstation".to_string()),
                                ),
                                Err(e) => emit_node_state(
                                    events_ref,
                                    guard_ref,
                                    &routine.id,
                                    &node.id,
                                    "failed",
                                    Some(format!("Lock PC failed: {e}")),
                                ),
                            }
                        }
                        "sleep" | "shutdown" => {
                            awake_guard.take();
                            match execute_power_action_with_countdown(
                                events_ref,
                                guard_ref,
                                action_type,
                                &routine.name,
                            ) {
                                Ok(PowerStepOutcome::Executed(detail)) => emit_node_state(
                                    events_ref,
                                    guard_ref,
                                    &routine.id,
                                    &node.id,
                                    "success",
                                    Some(detail),
                                ),
                                Ok(PowerStepOutcome::Cancelled(detail)) => emit_node_state(
                                    events_ref,
                                    guard_ref,
                                    &routine.id,
                                    &node.id,
                                    "skipped",
                                    Some(detail),
                                ),
                                Err(e) => emit_node_state(
                                    events_ref,
                                    guard_ref,
                                    &routine.id,
                                    &node.id,
                                    "failed",
                                    Some(e),
                                ),
                            }
                        }
                        _ => {
                            emit_node_state(
                                events_ref,
                                guard_ref,
                                &routine.id,
                                &node.id,
                                "success",
                                Some("Done".to_string()),
                            );
                        }
                    }
                }

                current_id = None;
            }
            _ => {
                // Report the pass-through so the node does not sit at "pending" forever.
                emit_node_state(
                    events_ref,
                    guard_ref,
                    &routine.id,
                    &node.id,
                    "success",
                    Some(pass_through_detail(node)),
                );
                current_id = find_next_node_id(&routine.edges, &node.id, PASS_THROUGH_HANDLES, true);
            }
        }
    }

    let was_cancelled = guard.is_cancelled();

    // Mark unvisited nodes as skipped
    for n in &routine.nodes {
        if !visited.contains(&n.id) {
            emit_node_state(
                events_ref,
                guard_ref,
                &routine.id,
                &n.id,
                "skipped",
                Some(if was_cancelled {
                    "Cancelled".to_string()
                } else {
                    "Not reached".to_string()
                }),
            );
        }
    }

    let final_msg = if was_cancelled {
        format!("Stopped routine: {}", routine.name)
    } else if had_failure {
        format!("Routine '{}' finished with warnings", routine.name)
    } else {
        format!("Routine '{}' completed", routine.name)
    };

    let step_summaries: Vec<(String, String)> = guard
        .routine_snapshot()
        .map(|run| {
            routine
                .nodes
                .iter()
                .filter(|n| n.node_type == "game")
                .map(|n| {
                    let g = n
                        .data
                        .get("gameId")
                        .and_then(|v| v.as_str())
                        .unwrap_or("Game")
                        .to_string();
                    let st = run
                        .node_states
                        .get(&n.id)
                        .cloned()
                        .unwrap_or_else(|| "skipped".to_string());
                    (g, st)
                })
                .collect()
        })
        .unwrap_or_default();

    // Releases the slot (only if it is still this run's) and emits routine/runner
    // `running: false`.
    guard.finish(SlotOutcome {
        exit_code: Some(if was_cancelled {
            130
        } else if had_failure {
            1
        } else {
            0
        }),
        message: final_msg.clone(),
        had_failure,
    });
    crate::discord_webhook::notify_routine_finished_async(
        routine.name.clone(),
        had_failure,
        was_cancelled,
        final_msg,
        step_summaries,
    );
}

/// Stop the active automation (routine or daily run). The cancel flag, power cancel and
/// process-tree kill are signalled immediately; the slot stays reserved until the worker
/// has restored overrides and torn down, so a new run cannot overlap the old bot.
pub fn stop_routine_internal(runner_state: &RunnerState) -> Result<(), String> {
    runner_state.slot.request_stop();
    Ok(())
}

pub fn get_active_routine_sync(runner_state: &RunnerState) -> Option<ActiveRoutineRun> {
    runner_state.slot.active_routine()
}

/// Cancel the active routine's sleep/shutdown action — also when sent just before its
/// countdown begins.
pub fn cancel_power_action_internal(runner_state: &RunnerState) -> Result<(), String> {
    runner_state.slot.cancel_power_action();
    Ok(())
}

pub fn execute_power_action_now_internal(runner_state: &RunnerState) -> Result<(), String> {
    runner_state.slot.run_power_action_now();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A reader stuck on a pipe some surviving process still holds must not keep a stopped
    /// routine (and so the automation slot) waiting forever.
    #[test]
    fn stop_releases_a_step_blocked_on_its_log_readers() {
        use crate::runner::{ActiveRun, AutomationSlot};
        use std::sync::mpsc;
        use std::time::Instant;

        let slot = Arc::new(AutomationSlot::default());
        let guard = slot
            .acquire(
                ActiveRun {
                    pid: 0,
                    game: "Routine: r".to_string(),
                    started_at: "t0".to_string(),
                },
                Some(ActiveRoutineRun {
                    routine_id: "r".to_string(),
                    routine_name: "r".to_string(),
                    started_at: "t0".to_string(),
                    node_states: HashMap::new(),
                }),
                EventSink::new(),
            )
            .unwrap();

        let (hold_pipe, pipe) = mpsc::channel::<()>();
        let reader = thread::spawn(move || {
            let _ = pipe.recv(); // stands in for a read on a pipe that never closes
        });
        let (done_tx, done) = mpsc::channel();
        let joiner = thread::spawn(move || {
            join_log_readers([reader], &guard);
            done_tx.send(Instant::now()).unwrap();
            guard
        });

        assert!(
            done.recv_timeout(Duration::from_millis(300)).is_err(),
            "readers are still drained while the run is live"
        );
        let stopped_at = Instant::now();
        assert!(slot.request_stop());
        let returned_at = done
            .recv_timeout(Duration::from_secs(2))
            .expect("a stopped routine stops waiting on a wedged reader");
        assert!(returned_at.duration_since(stopped_at) < Duration::from_secs(1));
        drop(joiner.join().unwrap());
        assert!(slot.active_run().is_none(), "the slot is released");
        drop(hold_pipe);
    }

    #[test]
    fn only_machine_generated_routine_ids_are_schedulable() {
        for ok in ["fast-dailies", "routine-lz3k9a", "weekly_v2", "a.b-c_d"] {
            assert!(is_schedulable_routine_id(ok), "{ok}");
        }
        let too_long = "a".repeat(129);
        for bad in [
            "",
            "x’; calc.exe; #",
            "x'; calc.exe; #",
            "id\" --evil \"",
            "trailing\\",
            "Cody’s Dailies",
            "space id",
            too_long.as_str(),
        ] {
            assert!(!is_schedulable_routine_id(bad), "{bad:?}");
        }
    }

    #[test]
    fn lock_pc_sleep_and_shutdown_share_the_safety_guards() {
        for label in ["Lock PC", "Sleep PC", "Shut down PC"] {
            assert_eq!(terminal_action_block_reason(label, false, true, false), None);
            assert!(terminal_action_block_reason(label, true, true, false)
                .is_some_and(|m| m.contains("previous game step failed")));
            assert_eq!(terminal_action_block_reason(label, true, false, false), None);
            assert!(terminal_action_block_reason(label, false, false, true)
                .is_some_and(|m| m.contains("stopped")));
        }
    }
}
