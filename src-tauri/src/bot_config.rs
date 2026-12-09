use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

const AUTOSTART_TASK_NAME: &str = "HalcyonAutostart";

pub(crate) fn bettergi_user_dir() -> PathBuf {
    if let Some(custom_exe) = crate::setup_manager::load_paths_config_sync()
        .games
        .get("GenshinImpact")
        .map(|g| g.bot_exe.trim().to_string())
        .filter(|s| !s.is_empty())
    {
        let custom_path = PathBuf::from(&custom_exe);
        if let Some(parent) = custom_path.parent() {
            let user_dir = parent.join("User");
            if user_dir.exists() || custom_path.exists() {
                return user_dir;
            }
        }
    }
    crate::setup_manager::bots_dir()
        .join("BetterGI")
        .join("BetterGI")
        .join("User")
}

pub(crate) fn bettergi_config_path() -> PathBuf {
    bettergi_user_dir().join("config.json")
}

pub(crate) fn bettergi_one_dragon_dir(user_dir: &Path) -> PathBuf {
    user_dir.join("OneDragon")
}

pub(crate) fn bettergi_active_one_dragon_profile_path() -> Option<PathBuf> {
    let user_dir = bettergi_user_dir();
    let cfg_path = user_dir.join("config.json");
    let profile_name = fs::read_to_string(&cfg_path)
        .ok()
        .and_then(|raw| serde_json::from_str::<Value>(raw.trim_start_matches('\u{feff}')).ok())
        .map(|v| {
            let name = j_str(&v, &["selectedOneDragonFlowConfigName"], "默认配置");
            if name.trim().is_empty() {
                "默认配置".to_string()
            } else {
                name
            }
        })
        .unwrap_or_else(|| "默认配置".to_string());
    let path = bettergi_one_dragon_dir(&user_dir).join(format!("{profile_name}.json"));
    if path.exists() {
        Some(path)
    } else {
        None
    }
}

pub(crate) fn march7th_config_path() -> PathBuf {
    if let Some(custom_exe) = crate::setup_manager::load_paths_config_sync()
        .games
        .get("StarRail")
        .map(|g| g.bot_exe.trim().to_string())
        .filter(|s| !s.is_empty())
    {
        let custom_path = PathBuf::from(&custom_exe);
        if let Some(parent) = custom_path.parent() {
            let cfg = parent.join("config.yaml");
            if cfg.exists() {
                return cfg;
            }
        }
    }
    crate::setup_manager::bots_dir()
        .join("March7thAssistant")
        .join("March7thAssistant_full")
        .join("config.yaml")
}

fn hidden_cmd(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

pub(crate) fn resolve_onedragon_config_dir() -> PathBuf {
    let env_root = crate::setup_manager::bots_dir().join("OneDragon-Env");
    if let Ok(entries) = fs::read_dir(&env_root) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                let name = entry.file_name().to_string_lossy().to_string();
                if name.starts_with("ZenlessZoneZero-OneDragon") {
                    let cfg = p.join("config").join("01");
                    if cfg.exists() {
                        return cfg;
                    }
                }
            }
        }
    }
    env_root
        .join("ZenlessZoneZero-OneDragon-v2.6.1-Full-Environment")
        .join("config")
        .join("01")
}

/* ===========================
   BETTERGI (JSON)
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct BetterGiOneDragonTask {
    pub id: String,
    pub task_type: String,
    pub enabled: bool,
}

fn default_one_dragon_profile() -> String {
    "默认配置".to_string()
}

fn default_one_dragon_completion_action() -> String {
    "关闭游戏和软件".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct BetterGiSettings {
    pub auto_enter_game: bool,
    pub linked_start: bool,
    pub auto_disable_hdr: bool,
    pub install_path: String,
    pub auto_skip_enabled: bool,
    pub auto_claim_daily_rewards: bool,
    pub auto_re_explore: bool,
    pub quick_skip_dialogue: bool,
    pub submit_goods: bool,
    pub close_popups: bool,
    pub auto_pick_enabled: bool,
    pub auto_pick_fast_mode: bool,
    pub pick_drops_after_fight: bool,
    pub kazuha_pickup: bool,
    #[cfg_attr(test, ts(type = "number"))]
    pub fight_timeout: i64,
    pub domain_name: String,
    pub party_name: String,
    pub auto_artifact_salvage: bool,
    pub auto_eat: bool,
    pub specify_resin_use: bool,
    pub training_guide_calc_runs: bool,
    pub mask_enabled: bool,
    pub show_log_box: bool,
    pub uid_cover_enabled: bool,
    pub capture_mode: String,
    pub auto_fix_win11_bitblt: bool,
    #[serde(default = "default_one_dragon_profile")]
    pub one_dragon_profile: String,
    #[serde(default)]
    pub one_dragon_profiles: Vec<String>,
    #[serde(default)]
    pub one_dragon_tasks: Vec<BetterGiOneDragonTask>,
    #[serde(default = "default_one_dragon_completion_action")]
    pub one_dragon_completion_action: String,
}

const DEFAULT_ONE_DRAGON_TASKS: &[(&str, &str)] = &[
    ("dad289ad-be02-43ef-ae72-3bde02b17cd3", "领取邮件"),
    ("77d7ebfa-b203-4901-ac96-c2ab2642b1eb", "合成树脂"),
    ("43b6b5aa-b1bd-4097-8972-8e39e2a080f5", "自动秘境"),
    ("203d5e76-7d44-4464-a434-f6eceedbbfff", "领取每日奖励"),
];

fn default_one_dragon_profile_json(profile_name: &str, domain_name: &str, party_name: &str) -> Value {
    let mut enabled_map = serde_json::Map::new();
    let mut order_vec = Vec::with_capacity(DEFAULT_ONE_DRAGON_TASKS.len());
    let mut defs_map = serde_json::Map::new();
    for (id, task_type) in DEFAULT_ONE_DRAGON_TASKS {
        enabled_map.insert((*id).to_string(), json!(true));
        order_vec.push(json!(id));
        defs_map.insert((*id).to_string(), json!(task_type));
    }
    json!({
        "TaskEnabledList": enabled_map,
        "TaskOrder": order_vec,
        "TaskDefinitions": defs_map,
        "Name": profile_name,
        "NextTaskId": "",
        "CraftingBenchCountry": "枫丹",
        "AdventurersGuildCountry": "枫丹",
        "PartyName": party_name,
        "DomainName": domain_name,
        "WeeklyDomainEnabled": false,
        "CompletionAction": "关闭游戏和软件"
    })
}

fn sanitize_profile_filename(name: &str) -> String {
    let cleaned: String = name
        .trim()
        .chars()
        .filter(|c| !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
        .collect();
    if cleaned.is_empty() {
        "默认配置".to_string()
    } else {
        cleaned
    }
}

fn list_one_dragon_profiles(one_dragon_dir: &Path, active_profile: &str) -> Vec<String> {
    let mut names = Vec::new();
    if let Ok(entries) = fs::read_dir(one_dragon_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file()
                && p.extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.eq_ignore_ascii_case("json"))
                    .unwrap_or(false)
            {
                if let Some(stem) = p.file_stem().and_then(|s| s.to_str()) {
                    let trimmed = stem.trim();
                    if !trimmed.is_empty() {
                        names.push(trimmed.to_string());
                    }
                }
            }
        }
    }
    names.sort();
    if !active_profile.is_empty() && !names.iter().any(|n| n == active_profile) {
        names.insert(0, active_profile.to_string());
    }
    if names.is_empty() {
        names.push("默认配置".to_string());
    }
    names
}

fn parse_one_dragon_profile(v: &Value) -> (Vec<BetterGiOneDragonTask>, String) {
    let enabled_map = v.get("TaskEnabledList").and_then(|x| x.as_object());
    let defs_map = v.get("TaskDefinitions").and_then(|x| x.as_object());
    let order_arr = v.get("TaskOrder").and_then(|x| x.as_array());

    let mut tasks = Vec::new();
    let mut seen = std::collections::HashSet::new();

    if let Some(order) = order_arr {
        for item in order {
            if let Some(id) = item.as_str() {
                if !seen.insert(id.to_string()) {
                    continue;
                }
                let task_type = defs_map
                    .and_then(|m| m.get(id))
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
                if task_type.is_empty() {
                    continue;
                }
                let enabled = enabled_map
                    .and_then(|m| m.get(id))
                    .and_then(|x| x.as_bool())
                    .unwrap_or(false);
                tasks.push(BetterGiOneDragonTask {
                    id: id.to_string(),
                    task_type,
                    enabled,
                });
            }
        }
    }

    if let Some(defs) = defs_map {
        for (id, val) in defs {
            if !seen.insert(id.clone()) {
                continue;
            }
            let Some(task_type) = val.as_str() else {
                continue;
            };
            if task_type.is_empty() {
                continue;
            }
            let enabled = enabled_map
                .and_then(|m| m.get(id))
                .and_then(|x| x.as_bool())
                .unwrap_or(false);
            tasks.push(BetterGiOneDragonTask {
                id: id.clone(),
                task_type: task_type.to_string(),
                enabled,
            });
        }
    }

    let completion_action = v
        .get("CompletionAction")
        .and_then(|x| x.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("无")
        .to_string();

    (tasks, completion_action)
}

/// Seed a default BetterGI One-Dragon profile (`User\OneDragon\默认配置.json`) when
/// installing/updating BetterGI on a fresh setup so `BetterGI.exe startOneDragon`
/// does not immediately exit with `启用任务总数量: 0 / 没有配置,退出执行!`.
/// Never overwrites an existing One-Dragon profile.
pub fn ensure_bettergi_one_dragon_defaults(bettergi_root: &Path) -> Result<bool, String> {
    let user_dir = bettergi_root.join("User");
    let one_dragon_dir = bettergi_one_dragon_dir(&user_dir);
    fs::create_dir_all(&one_dragon_dir)
        .map_err(|e| format!("Failed to create BetterGI OneDragon dir: {e}"))?;

    let cfg_path = user_dir.join("config.json");
    let (profile_name, domain_name, party_name) = if cfg_path.exists() {
        fs::read_to_string(&cfg_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<Value>(raw.trim_start_matches('\u{feff}')).ok())
            .map(|v| {
                let p = sanitize_profile_filename(&j_str(
                    &v,
                    &["selectedOneDragonFlowConfigName"],
                    "默认配置",
                ));
                let d = j_str(&v, &["autoDomainConfig", "domainName"], "");
                let party = j_str(&v, &["autoDomainConfig", "partyName"], "");
                (p, d, party)
            })
            .unwrap_or_else(|| ("默认配置".to_string(), String::new(), String::new()))
    } else {
        ("默认配置".to_string(), String::new(), String::new())
    };

    let profile_path = one_dragon_dir.join(format!("{profile_name}.json"));
    if profile_path.exists() {
        return Ok(false);
    }

    let profile_val = default_one_dragon_profile_json(&profile_name, &domain_name, &party_name);
    let out = serde_json::to_string_pretty(&profile_val)
        .map_err(|e| format!("Failed to serialize BetterGI One-Dragon defaults: {e}"))?;
    crate::http_client::atomic_write(&profile_path, out.as_bytes())
        .map_err(|e| format!("Failed to write BetterGI One-Dragon defaults: {e}"))?;
    Ok(true)
}

fn j_bool(root: &Value, path: &[&str], default: bool) -> bool {
    let mut cur = root;
    for k in path {
        match cur.get(*k) {
            Some(v) => cur = v,
            None => return default,
        }
    }
    cur.as_bool().unwrap_or(default)
}

fn j_str(root: &Value, path: &[&str], default: &str) -> String {
    let mut cur = root;
    for k in path {
        match cur.get(*k) {
            Some(v) => cur = v,
            None => return default.to_string(),
        }
    }
    cur.as_str().unwrap_or(default).to_string()
}

fn j_i64(root: &Value, path: &[&str], default: i64) -> i64 {
    let mut cur = root;
    for k in path {
        match cur.get(*k) {
            Some(v) => cur = v,
            None => return default,
        }
    }
    cur.as_i64().unwrap_or(default)
}

pub(crate) fn j_set(root: &mut Value, path: &[&str], val: Value) {
    if path.is_empty() {
        return;
    }
    let mut cur = root;
    for k in &path[..path.len() - 1] {
        if !cur.is_object() {
            *cur = json!({});
        }
        let map = cur.as_object_mut().unwrap();
        cur = map.entry((*k).to_string()).or_insert_with(|| json!({}));
    }
    if let Some(map) = cur.as_object_mut() {
        map.insert(path[path.len() - 1].to_string(), val);
    }
}

fn read_bettergi_from_user_dir(user_dir: &Path) -> Result<Value, String> {
    let path_buf = user_dir.join("config.json");
    let path = path_buf.as_path();
    let path_str = path_buf.to_string_lossy().to_string();
    if !path.exists() {
        return Ok(json!({
            "exists": false,
            "path": path_str,
            "settings": null
        }));
    }
    let raw = fs::read_to_string(path).map_err(|e| format!("Failed to read BetterGI config: {e}"))?;
    let v: Value = serde_json::from_str(raw.trim_start_matches('\u{feff}'))
        .map_err(|e| format!("Failed to parse BetterGI config.json: {e}"))?;

    let active_profile = sanitize_profile_filename(&j_str(
        &v,
        &["selectedOneDragonFlowConfigName"],
        "默认配置",
    ));
    let one_dragon_dir = bettergi_one_dragon_dir(user_dir);
    let one_dragon_profiles = list_one_dragon_profiles(&one_dragon_dir, &active_profile);
    let profile_path = one_dragon_dir.join(format!("{active_profile}.json"));
    let (one_dragon_tasks, one_dragon_completion_action, od_domain, od_party) =
        if let Ok(od_raw) = fs::read_to_string(&profile_path) {
            if let Ok(od_val) = serde_json::from_str::<Value>(od_raw.trim_start_matches('\u{feff}'))
            {
                let (tasks, action) = parse_one_dragon_profile(&od_val);
                let d = j_str(&od_val, &["DomainName"], "");
                let p = j_str(&od_val, &["PartyName"], "");
                (tasks, action, d, p)
            } else {
                (Vec::new(), "关闭游戏和软件".to_string(), String::new(), String::new())
            }
        } else {
            (Vec::new(), "关闭游戏和软件".to_string(), String::new(), String::new())
        };

    let domain_name = {
        let cfg_domain = j_str(&v, &["autoDomainConfig", "domainName"], "");
        if !od_domain.is_empty() {
            od_domain
        } else {
            cfg_domain
        }
    };
    let party_name = {
        let cfg_party = j_str(&v, &["autoDomainConfig", "partyName"], "");
        if !od_party.is_empty() {
            od_party
        } else {
            cfg_party
        }
    };

    let settings = BetterGiSettings {
        auto_enter_game: j_bool(&v, &["genshinStartConfig", "autoEnterGameEnabled"], true),
        linked_start: j_bool(&v, &["genshinStartConfig", "linkedStartEnabled"], true),
        auto_disable_hdr: j_bool(&v, &["genshinStartConfig", "autoDisableGenshinHdrEnabled"], true),
        install_path: j_str(&v, &["genshinStartConfig", "installPath"], ""),
        auto_skip_enabled: j_bool(&v, &["autoSkipConfig", "enabled"], true),
        auto_claim_daily_rewards: j_bool(&v, &["autoSkipConfig", "autoGetDailyRewardsEnabled"], true),
        auto_re_explore: j_bool(&v, &["autoSkipConfig", "autoReExploreEnabled"], true),
        quick_skip_dialogue: j_bool(&v, &["autoSkipConfig", "quicklySkipConversationsEnabled"], true),
        submit_goods: j_bool(&v, &["autoSkipConfig", "submitGoodsEnabled"], true),
        close_popups: j_bool(&v, &["autoSkipConfig", "closePopupPagedEnabled"], true),
        auto_pick_enabled: j_bool(&v, &["autoPickConfig", "enabled"], true),
        auto_pick_fast_mode: j_bool(&v, &["autoPickConfig", "fastModeEnabled"], false),
        pick_drops_after_fight: j_bool(&v, &["autoFightConfig", "pickDropsAfterFightEnabled"], true),
        kazuha_pickup: j_bool(&v, &["autoFightConfig", "kazuhaPickupEnabled"], true),
        fight_timeout: j_i64(&v, &["autoFightConfig", "timeout"], 120),
        domain_name,
        party_name,
        auto_artifact_salvage: j_bool(&v, &["autoDomainConfig", "autoArtifactSalvage"], false),
        auto_eat: j_bool(&v, &["autoDomainConfig", "autoEat"], false),
        specify_resin_use: j_bool(&v, &["autoDomainConfig", "specifyResinUse"], false),
        training_guide_calc_runs: j_bool(
            &v,
            &["autoDomainConfig", "trainingGuideCalculateRunsEnabled"],
            true,
        ),
        mask_enabled: j_bool(&v, &["maskWindowConfig", "maskEnabled"], true),
        show_log_box: j_bool(&v, &["maskWindowConfig", "showLogBox"], true),
        uid_cover_enabled: j_bool(&v, &["maskWindowConfig", "uidCoverEnabled"], false),
        capture_mode: j_str(&v, &["captureMode"], "BitBlt"),
        auto_fix_win11_bitblt: j_bool(&v, &["autoFixWin11BitBlt"], true),
        one_dragon_profile: active_profile,
        one_dragon_profiles,
        one_dragon_tasks,
        one_dragon_completion_action,
    };

    Ok(json!({
        "exists": true,
        "path": path_str,
        "settings": settings
    }))
}

fn read_bettergi_sync() -> Result<Value, String> {
    let user_dir = bettergi_user_dir();
    read_bettergi_from_user_dir(&user_dir)
}

fn save_bettergi_to_user_dir(user_dir: &Path, settings_val: Value) -> Result<(), String> {
    let s: BetterGiSettings = serde_json::from_value(settings_val)
        .map_err(|e| format!("Invalid BetterGI settings payload: {e}"))?;
    let path_buf = user_dir.join("config.json");
    let path = path_buf.as_path();
    let raw = fs::read_to_string(path).map_err(|e| format!("Failed to read BetterGI config: {e}"))?;
    let mut v: Value = serde_json::from_str(raw.trim_start_matches('\u{feff}'))
        .map_err(|e| format!("Failed to parse BetterGI config.json: {e}"))?;

    let active_profile = sanitize_profile_filename(&s.one_dragon_profile);

    j_set(&mut v, &["genshinStartConfig", "autoEnterGameEnabled"], json!(s.auto_enter_game));
    j_set(&mut v, &["genshinStartConfig", "linkedStartEnabled"], json!(s.linked_start));
    j_set(&mut v, &["genshinStartConfig", "autoDisableGenshinHdrEnabled"], json!(s.auto_disable_hdr));
    j_set(&mut v, &["genshinStartConfig", "installPath"], json!(s.install_path));
    j_set(&mut v, &["autoSkipConfig", "enabled"], json!(s.auto_skip_enabled));
    j_set(&mut v, &["autoSkipConfig", "autoGetDailyRewardsEnabled"], json!(s.auto_claim_daily_rewards));
    j_set(&mut v, &["autoSkipConfig", "autoReExploreEnabled"], json!(s.auto_re_explore));
    j_set(&mut v, &["autoSkipConfig", "quicklySkipConversationsEnabled"], json!(s.quick_skip_dialogue));
    j_set(&mut v, &["autoSkipConfig", "submitGoodsEnabled"], json!(s.submit_goods));
    j_set(&mut v, &["autoSkipConfig", "closePopupPagedEnabled"], json!(s.close_popups));
    j_set(&mut v, &["autoPickConfig", "enabled"], json!(s.auto_pick_enabled));
    j_set(&mut v, &["autoPickConfig", "fastModeEnabled"], json!(s.auto_pick_fast_mode));
    j_set(&mut v, &["autoFightConfig", "pickDropsAfterFightEnabled"], json!(s.pick_drops_after_fight));
    j_set(&mut v, &["autoFightConfig", "kazuhaPickupEnabled"], json!(s.kazuha_pickup));
    j_set(&mut v, &["autoFightConfig", "timeout"], json!(s.fight_timeout));
    j_set(&mut v, &["autoDomainConfig", "domainName"], json!(s.domain_name));
    j_set(&mut v, &["autoDomainConfig", "partyName"], json!(s.party_name));
    j_set(&mut v, &["autoDomainConfig", "autoArtifactSalvage"], json!(s.auto_artifact_salvage));
    j_set(&mut v, &["autoDomainConfig", "autoEat"], json!(s.auto_eat));
    j_set(&mut v, &["autoDomainConfig", "specifyResinUse"], json!(s.specify_resin_use));
    j_set(&mut v, &["autoDomainConfig", "trainingGuideCalculateRunsEnabled"], json!(s.training_guide_calc_runs));
    j_set(&mut v, &["maskWindowConfig", "maskEnabled"], json!(s.mask_enabled));
    j_set(&mut v, &["maskWindowConfig", "showLogBox"], json!(s.show_log_box));
    j_set(&mut v, &["maskWindowConfig", "uidCoverEnabled"], json!(s.uid_cover_enabled));
    j_set(&mut v, &["captureMode"], json!(s.capture_mode));
    j_set(&mut v, &["autoFixWin11BitBlt"], json!(s.auto_fix_win11_bitblt));
    j_set(&mut v, &["selectedOneDragonFlowConfigName"], json!(active_profile));

    let out = serde_json::to_string_pretty(&v)
        .map_err(|e| format!("Failed to serialize BetterGI config: {e}"))?;
    crate::http_client::atomic_write(path, out.as_bytes())
        .map_err(|e| format!("Failed to write BetterGI config: {e}"))?;

    // Sync BetterGI's active One-Dragon profile JSON (`User\OneDragon\<profile>.json`)
    // preserving all untouched keys (countries, ley line schedule, boss settings, etc.).
    let one_dragon_dir = bettergi_one_dragon_dir(user_dir);
    fs::create_dir_all(&one_dragon_dir)
        .map_err(|e| format!("Failed to create BetterGI OneDragon directory: {e}"))?;
    let profile_path = one_dragon_dir.join(format!("{active_profile}.json"));
    let mut od_val: Value = if let Ok(od_raw) = fs::read_to_string(&profile_path) {
        serde_json::from_str(od_raw.trim_start_matches('\u{feff}')).unwrap_or_else(|_| {
            default_one_dragon_profile_json(&active_profile, &s.domain_name, &s.party_name)
        })
    } else {
        default_one_dragon_profile_json(&active_profile, &s.domain_name, &s.party_name)
    };

    let mut enabled_map = serde_json::Map::new();
    let mut order_vec = Vec::with_capacity(s.one_dragon_tasks.len());
    let mut defs_map = serde_json::Map::new();
    for task in &s.one_dragon_tasks {
        let id = task.id.trim();
        let task_type = task.task_type.trim();
        if id.is_empty() || task_type.is_empty() {
            continue;
        }
        enabled_map.insert(id.to_string(), json!(task.enabled));
        order_vec.push(json!(id));
        defs_map.insert(id.to_string(), json!(task_type));
    }
    j_set(&mut od_val, &["Name"], json!(active_profile));
    j_set(&mut od_val, &["TaskEnabledList"], Value::Object(enabled_map));
    j_set(&mut od_val, &["TaskOrder"], Value::Array(order_vec));
    j_set(&mut od_val, &["TaskDefinitions"], Value::Object(defs_map));
    j_set(&mut od_val, &["DomainName"], json!(s.domain_name));
    j_set(&mut od_val, &["PartyName"], json!(s.party_name));
    let completion = if s.one_dragon_completion_action.trim().is_empty() {
        "关闭游戏和软件"
    } else {
        s.one_dragon_completion_action.trim()
    };
    j_set(&mut od_val, &["CompletionAction"], json!(completion));

    let od_out = serde_json::to_string_pretty(&od_val)
        .map_err(|e| format!("Failed to serialize BetterGI One-Dragon profile: {e}"))?;
    crate::http_client::atomic_write(&profile_path, od_out.as_bytes())
        .map_err(|e| format!("Failed to write BetterGI One-Dragon profile: {e}"))?;
    Ok(())
}

fn save_bettergi_sync(settings_val: Value) -> Result<(), String> {
    let user_dir = bettergi_user_dir();
    save_bettergi_to_user_dir(&user_dir, settings_val)
}

/* ===========================
   LINE-PRESERVING YAML HELPERS
=========================== */

/// Split the text after `key:` into the scalar and its trailing `# comment` (with the `#`).
///
/// YAML rules: a quoted scalar (`'…'` with `''` escapes, `"…"` with `\` escapes) runs to its
/// closing quote, so a `#` inside it is data; only a `#` after it, or in a plain scalar, that
/// starts the text or follows whitespace opens a comment. A quote in the middle of a plain
/// scalar (`Rock'n'roll # x`) is just a character.
fn split_yaml_value_and_comment(rest: &str) -> (&str, &str) {
    let bytes = rest.as_bytes();
    let start = rest.len() - rest.trim_start().len();
    let mut i = start;
    match bytes.get(start) {
        Some(b'\'') => {
            i += 1;
            while i < bytes.len() {
                if bytes[i] == b'\'' {
                    if bytes.get(i + 1) == Some(&b'\'') {
                        i += 2;
                        continue;
                    }
                    i += 1;
                    break;
                }
                i += 1;
            }
        }
        Some(b'"') => {
            i += 1;
            while i < bytes.len() {
                match bytes[i] {
                    b'\\' => i += 2,
                    b'"' => {
                        i += 1;
                        break;
                    }
                    _ => i += 1,
                }
            }
        }
        _ => {}
    }
    for j in i.min(bytes.len())..bytes.len() {
        if bytes[j] == b'#' && (j == 0 || bytes[j - 1].is_ascii_whitespace()) {
            return (rest[..j].trim(), &rest[j..]);
        }
    }
    (rest.trim(), "")
}

fn unquote_yaml(s: &str) -> String {
    let trimmed = s.trim();
    if trimmed.len() >= 2 {
        if trimmed.starts_with('\'') && trimmed.ends_with('\'') {
            // `''` is the only escape inside a single-quoted scalar (see `format_yaml_scalar`).
            return trimmed[1..trimmed.len() - 1].replace("''", "'");
        }
        if trimmed.starts_with('"') && trimmed.ends_with('"') {
            return trimmed[1..trimmed.len() - 1].to_string();
        }
    }
    trimmed.to_string()
}

/// The scalar after `key:` with any trailing `# comment` dropped and quotes removed.
fn yaml_scalar_value(rest: &str) -> String {
    unquote_yaml(split_yaml_value_and_comment(rest).0)
}

/// `key: value` keeping the old line's trailing `# comment`, the way `yaml_set_keys` does.
fn yaml_key_line(prefix: &str, key: &str, value: &str, old_rest: &str) -> String {
    let (_, comment) = split_yaml_value_and_comment(old_rest);
    if comment.is_empty() {
        format!("{prefix}{key}: {value}")
    } else {
        format!("{prefix}{key}: {value} {comment}")
    }
}

fn yaml_line_ending(content: &str) -> &'static str {
    if content.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    }
}

pub fn parse_yaml_top_level<'a>(content: &'a str) -> HashMap<&'a str, String> {
    let mut map = HashMap::new();
    for line in content.lines() {
        if line.is_empty()
            || line.starts_with(' ')
            || line.starts_with('\t')
            || line.starts_with('#')
            || line.starts_with('-')
        {
            continue;
        }
        if let Some((key, rest)) = line.split_once(':') {
            let key = key.trim_end();
            if !key.is_empty() && !map.contains_key(key) {
                map.insert(key, yaml_scalar_value(rest));
            }
        }
    }
    map
}

fn yaml_map_bool(map: &HashMap<&str, String>, key: &str, default: bool) -> bool {
    match map.get(key).map(String::as_str) {
        Some("true") | Some("True") | Some("TRUE") => true,
        Some("false") | Some("False") | Some("FALSE") => false,
        _ => default,
    }
}

fn yaml_map_str(map: &HashMap<&str, String>, key: &str, default: &str) -> String {
    map.get(key)
        .cloned()
        .unwrap_or_else(|| default.to_string())
}

pub fn format_yaml_scalar(val: &str, quote_if_needed: bool) -> String {
    // Even unquoted-by-default values are quoted when written plain they would read back
    // differently: a `#` opening a comment, or a leading quote mistaken for quoting.
    let misread_as_plain = val.starts_with(['#', '\'', '"'])
        || val.contains(" #")
        || val.contains("\t#");
    if !quote_if_needed && !misread_as_plain {
        return val.to_string();
    }
    if misread_as_plain
        || val.is_empty()
        || val.contains(':')
        || val.contains('#')
        || val.contains('\\')
    {
        format!("'{}'", val.replace('\'', "''"))
    } else {
        val.to_string()
    }
}

pub fn yaml_set_keys(content: &str, updates: &[(&str, String)]) -> String {
    let line_ending = yaml_line_ending(content);
    let update_index: HashMap<&str, usize> = updates
        .iter()
        .enumerate()
        .map(|(idx, (key, _))| (*key, idx))
        .collect();
    let mut seen = vec![false; updates.len()];
    let mut lines: Vec<String> = content
        .lines()
        .map(|line| {
            if !line.is_empty()
                && !line.starts_with(' ')
                && !line.starts_with('\t')
                && !line.starts_with('#')
            {
                if let Some((key, rest)) = line.split_once(':') {
                    if let Some(&idx) = update_index.get(key) {
                        seen[idx] = true;
                        let (_, new_val) = &updates[idx];
                        let (_, comment) = split_yaml_value_and_comment(rest);
                        if comment.is_empty() {
                            return format!("{key}: {new_val}");
                        } else {
                            return format!("{key}: {new_val} {comment}");
                        }
                    }
                }
            }
            line.to_string()
        })
        .collect();

    for (idx, (key, new_val)) in updates.iter().enumerate() {
        if !seen[idx] {
            lines.push(format!("{key}: {new_val}"));
        }
    }

    let mut out = lines.join(line_ending);
    if content.ends_with('\n') {
        out.push_str(line_ending);
    }
    out
}

/* ===========================
   MARCH7THASSISTANT (YAML)
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct March7thSettings {
    pub power_enable: bool,
    pub instance_type: String,
    pub instance_name: String,
    pub calyx_golden_preference: String,
    pub use_reserved_trailblaze_power: bool,
    pub use_fuel: bool,
    pub echo_of_war_enable: bool,
    pub borrow_enable: bool,
    pub daily_enable: bool,
    pub daily_material_enable: bool,
    pub reward_enable: bool,
    pub reward_dispatch_enable: bool,
    pub reward_mail_enable: bool,
    pub reward_assist_enable: bool,
    pub reward_quest_enable: bool,
    pub reward_srpass_enable: bool,
    pub reward_redemption_code_enable: bool,
    pub activity_enable: bool,
    pub activity_dailycheckin_enable: bool,
    pub weekly_divergent_enable: bool,
    pub currencywars_enable: bool,
    pub forgottenhall_enable: bool,
    pub purefiction_enable: bool,
    pub apocalyptic_enable: bool,
    pub relic_bag_cleanup_enable: bool,
    pub break_down_level_four_relicset: bool,
    pub after_finish: String,
    pub log_overlay_enable: bool,
    pub exit_after_failure: bool,
    pub check_update: bool,
    pub game_path: String,
}

fn yaml_get_nested_map_val(content: &str, parent: &str, child_key: &str) -> Option<String> {
    let parent_prefix = format!("{parent}:");
    let child_prefix = format!("{child_key}:");
    let mut in_parent = false;
    for line in content.lines() {
        if !in_parent {
            if line.starts_with(&parent_prefix) {
                in_parent = true;
            }
            continue;
        }
        if !line.is_empty() && !line.starts_with(' ') && !line.starts_with('\t') && !line.starts_with('#') {
            break;
        }
        let trimmed = line.trim_start();
        if let Some(rest) = trimmed.strip_prefix(&child_prefix) {
            return Some(yaml_scalar_value(rest));
        }
    }
    None
}

pub(crate) fn yaml_set_nested_map_val(content: &str, parent: &str, child_key: &str, new_val: &str) -> String {
    let line_ending = yaml_line_ending(content);
    let parent_prefix = format!("{parent}:");
    let child_prefix = format!("{child_key}:");
    let mut in_parent = false;
    let lines: Vec<String> = content
        .lines()
        .map(|line| {
            if !in_parent {
                if line.starts_with(&parent_prefix) {
                    in_parent = true;
                }
                return line.to_string();
            }
            if !line.is_empty() && !line.starts_with(' ') && !line.starts_with('\t') && !line.starts_with('#') {
                in_parent = false;
                return line.to_string();
            }
            let indent_len = line.len() - line.trim_start().len();
            let indent = &line[..indent_len];
            let trimmed = &line[indent_len..];
            if let Some(rest) = trimmed.strip_prefix(&child_prefix) {
                let (_, comment) = split_yaml_value_and_comment(rest);
                if comment.is_empty() {
                    return format!("{indent}{child_key}: {new_val}");
                } else {
                    return format!("{indent}{child_key}: {new_val} {comment}");
                }
            }
            line.to_string()
        })
        .collect();

    let mut out = lines.join(line_ending);
    if content.ends_with('\n') {
        out.push_str(line_ending);
    }
    out
}

fn read_march7th_sync() -> Result<Value, String> {
    let path_buf = march7th_config_path();
    let path = path_buf.as_path();
    let path_str = path_buf.to_string_lossy().to_string();
    if !path.exists() {
        return Ok(json!({
            "exists": false,
            "path": path_str,
            "settings": null
        }));
    }
    let raw = fs::read_to_string(path)
        .map_err(|e| format!("Failed to read March7thAssistant config.yaml: {e}"))?;

    let yaml_map = parse_yaml_top_level(&raw);
    let instance_type = yaml_map_str(&yaml_map, "instance_type", "拟造花萼（赤）");
    let instance_name =
        yaml_get_nested_map_val(&raw, "instance_names", &instance_type).unwrap_or_default();

    let s = March7thSettings {
        power_enable: yaml_map_bool(&yaml_map, "power_enable", true),
        instance_type,
        instance_name,
        calyx_golden_preference: yaml_map_str(&yaml_map, "calyx_golden_preference", "Jarilo-VI"),
        use_reserved_trailblaze_power: yaml_map_bool(&yaml_map, "use_reserved_trailblaze_power", false),
        use_fuel: yaml_map_bool(&yaml_map, "use_fuel", false),
        echo_of_war_enable: yaml_map_bool(&yaml_map, "echo_of_war_enable", false),
        borrow_enable: yaml_map_bool(&yaml_map, "borrow_enable", true),
        daily_enable: yaml_map_bool(&yaml_map, "daily_enable", true),
        daily_material_enable: yaml_map_bool(&yaml_map, "daily_material_enable", true),
        reward_enable: yaml_map_bool(&yaml_map, "reward_enable", true),
        reward_dispatch_enable: yaml_map_bool(&yaml_map, "reward_dispatch_enable", true),
        reward_mail_enable: yaml_map_bool(&yaml_map, "reward_mail_enable", true),
        reward_assist_enable: yaml_map_bool(&yaml_map, "reward_assist_enable", true),
        reward_quest_enable: yaml_map_bool(&yaml_map, "reward_quest_enable", true),
        reward_srpass_enable: yaml_map_bool(&yaml_map, "reward_srpass_enable", true),
        reward_redemption_code_enable: yaml_map_bool(&yaml_map, "reward_redemption_code_enable", true),
        activity_enable: yaml_map_bool(&yaml_map, "activity_enable", true),
        activity_dailycheckin_enable: yaml_map_bool(&yaml_map, "activity_dailycheckin_enable", true),
        weekly_divergent_enable: yaml_map_bool(&yaml_map, "weekly_divergent_enable", false),
        currencywars_enable: yaml_map_bool(&yaml_map, "currencywars_enable", false),
        forgottenhall_enable: yaml_map_bool(&yaml_map, "forgottenhall_enable", false),
        purefiction_enable: yaml_map_bool(&yaml_map, "purefiction_enable", false),
        apocalyptic_enable: yaml_map_bool(&yaml_map, "apocalyptic_enable", false),
        relic_bag_cleanup_enable: yaml_map_bool(&yaml_map, "relic_bag_cleanup_enable", false),
        break_down_level_four_relicset: yaml_map_bool(&yaml_map, "break_down_level_four_relicset", false),
        after_finish: yaml_map_str(&yaml_map, "after_finish", "None"),
        log_overlay_enable: yaml_map_bool(&yaml_map, "log_overlay_enable", true),
        exit_after_failure: yaml_map_bool(&yaml_map, "exit_after_failure", true),
        check_update: yaml_map_bool(&yaml_map, "check_update", true),
        game_path: yaml_map_str(&yaml_map, "game_path", ""),
    };

    Ok(json!({
        "exists": true,
        "path": path_str,
        "settings": s
    }))
}

fn save_march7th_sync(settings_val: Value) -> Result<(), String> {
    let s: March7thSettings = serde_json::from_value(settings_val)
        .map_err(|e| format!("Invalid March7thAssistant settings payload: {e}"))?;
    let path_buf = march7th_config_path();
    let path = path_buf.as_path();
    let raw = fs::read_to_string(path)
        .map_err(|e| format!("Failed to read March7thAssistant config.yaml: {e}"))?;

    let b = |v: bool| if v { "true".to_string() } else { "false".to_string() };
    let updates: Vec<(&str, String)> = vec![
        ("power_enable", b(s.power_enable)),
        ("instance_type", format_yaml_scalar(&s.instance_type, false)),
        ("calyx_golden_preference", format_yaml_scalar(&s.calyx_golden_preference, false)),
        ("use_reserved_trailblaze_power", b(s.use_reserved_trailblaze_power)),
        ("use_fuel", b(s.use_fuel)),
        ("echo_of_war_enable", b(s.echo_of_war_enable)),
        ("borrow_enable", b(s.borrow_enable)),
        ("daily_enable", b(s.daily_enable)),
        ("daily_material_enable", b(s.daily_material_enable)),
        ("reward_enable", b(s.reward_enable)),
        ("reward_dispatch_enable", b(s.reward_dispatch_enable)),
        ("reward_mail_enable", b(s.reward_mail_enable)),
        ("reward_assist_enable", b(s.reward_assist_enable)),
        ("reward_quest_enable", b(s.reward_quest_enable)),
        ("reward_srpass_enable", b(s.reward_srpass_enable)),
        ("reward_redemption_code_enable", b(s.reward_redemption_code_enable)),
        ("activity_enable", b(s.activity_enable)),
        ("activity_dailycheckin_enable", b(s.activity_dailycheckin_enable)),
        ("weekly_divergent_enable", b(s.weekly_divergent_enable)),
        ("currencywars_enable", b(s.currencywars_enable)),
        ("forgottenhall_enable", b(s.forgottenhall_enable)),
        ("purefiction_enable", b(s.purefiction_enable)),
        ("apocalyptic_enable", b(s.apocalyptic_enable)),
        ("relic_bag_cleanup_enable", b(s.relic_bag_cleanup_enable)),
        ("break_down_level_four_relicset", b(s.break_down_level_four_relicset)),
        ("after_finish", format_yaml_scalar(&s.after_finish, false)),
        ("log_overlay_enable", b(s.log_overlay_enable)),
        ("exit_after_failure", b(s.exit_after_failure)),
        ("check_update", b(s.check_update)),
        ("game_path", format_yaml_scalar(&s.game_path, false)),
    ];

    let mut updated = yaml_set_keys(&raw, &updates);
    if !s.instance_name.trim().is_empty() {
        updated = yaml_set_nested_map_val(
            &updated,
            "instance_names",
            &s.instance_type,
            &format_yaml_scalar(&s.instance_name, false),
        );
    }
    crate::http_client::atomic_write(path, updated.as_bytes())
        .map_err(|e| format!("Failed to write March7thAssistant config.yaml: {e}"))?;
    Ok(())
}

/* ===========================
   ONEDRAGON ZZZ (YAML)
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct OneDragonAppToggle {
    pub app_id: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct OneDragonSettings {
    pub game_language: String,
    pub game_region: String,
    pub game_path: String,
    pub charge_plan_loop: bool,
    pub restore_charge: String,
    #[serde(default)]
    pub charge_category: String,
    #[serde(default)]
    pub charge_mission_type: String,
    #[serde(default)]
    pub charge_mission_name: String,
    pub apps: Vec<OneDragonAppToggle>,
}

pub fn parse_onedragon_first_plan(content: &str) -> (String, String, String) {
    let mut in_plan_list = false;
    let mut in_first_item = false;
    let mut item_dash_indent: usize = 0;
    let mut category = String::new();
    let mut mission_type = String::new();
    let mut mission_name = String::new();

    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let indent = line.len() - line.trim_start().len();

        if !in_plan_list {
            if indent == 0 && trimmed.starts_with("plan_list:") {
                in_plan_list = true;
            }
            continue;
        }

        if indent == 0 && !trimmed.starts_with('-') {
            break;
        }

        if !in_first_item {
            if trimmed.starts_with('-') {
                in_first_item = true;
                item_dash_indent = indent;
                let rest = trimmed.trim_start_matches('-').trim();
                if let Some(v) = rest.strip_prefix("category_name:") {
                    category = yaml_scalar_value(v);
                } else if let Some(v) = rest.strip_prefix("mission_type_name:") {
                    mission_type = yaml_scalar_value(v);
                } else if let Some(v) = rest.strip_prefix("mission_name:") {
                    mission_name = yaml_scalar_value(v);
                }
            }
            continue;
        }

        if indent <= item_dash_indent && trimmed.starts_with('-') {
            break;
        }

        if let Some(v) = trimmed.strip_prefix("category_name:") {
            category = yaml_scalar_value(v);
        } else if let Some(v) = trimmed.strip_prefix("mission_type_name:") {
            mission_type = yaml_scalar_value(v);
        } else if let Some(v) = trimmed.strip_prefix("mission_name:") {
            mission_name = yaml_scalar_value(v);
        }
    }

    let clean_opt = |s: String| {
        if s.eq_ignore_ascii_case("null") || s == "~" {
            String::new()
        } else {
            s
        }
    };

    let cat = clean_opt(category);
    (
        if cat.is_empty() {
            "区域巡防".to_string()
        } else {
            cat
        },
        clean_opt(mission_type),
        clean_opt(mission_name),
    )
}

pub fn update_onedragon_first_plan(
    content: &str,
    category_name: &str,
    mission_type_name: &str,
    mission_name: &str,
) -> String {
    // Keep the file's line endings: OneDragon's YAML may be CRLF on Windows.
    let nl = yaml_line_ending(content);
    let fmt_opt = |val: &str| {
        if val.trim().is_empty() {
            "null".to_string()
        } else {
            // Quote values that would not survive as a plain scalar (`: `, ` #`, `\`).
            format_yaml_scalar(val, true)
        }
    };

    let (prev_cat, prev_type, prev_name) = parse_onedragon_first_plan(content);
    let stage_changed = prev_cat != category_name
        || prev_type != mission_type_name
        || prev_name != mission_name;

    let lines: Vec<&str> = content.lines().collect();
    let mut plan_list_idx: Option<usize> = None;
    for (i, line) in lines.iter().enumerate() {
        let trimmed = line.trim();
        let indent = line.len() - line.trim_start().len();
        if indent == 0 && trimmed.starts_with("plan_list:") {
            plan_list_idx = Some(i);
            break;
        }
    }

    let default_block = |cat: &str, mtype: &str, mname: &str| {
        [
            "plan_list:".to_string(),
            "- tab_name: 训练".to_string(),
            format!("  category_name: {}", fmt_opt(cat)),
            format!("  mission_type_name: {}", fmt_opt(mtype)),
            format!("  mission_name: {}", fmt_opt(mname)),
            "  level: 默认等级".to_string(),
            "  auto_battle_config: 全配队通用".to_string(),
            "  run_times: 0".to_string(),
            "  plan_times: 1".to_string(),
            "  card_num: 默认数量".to_string(),
            "  predefined_team_idx: -1".to_string(),
            "  notorious_hunt_buff_num: 1".to_string(),
        ]
        .join(nl)
    };

    let Some(pl_idx) = plan_list_idx else {
        let mut out = content.trim_end().to_string();
        if !out.is_empty() {
            out.push_str(nl);
        }
        out.push_str(&default_block(category_name, mission_type_name, mission_name));
        out.push_str(nl);
        return out;
    };

    // Find first item start & end within plan_list
    let mut item_start: Option<usize> = None;
    let mut item_dash_indent: usize = 0;
    let mut item_end: usize = lines.len();

    for i in (pl_idx + 1)..lines.len() {
        let line = lines[i];
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let indent = line.len() - line.trim_start().len();
        if item_start.is_none() {
            if indent == 0 && !trimmed.starts_with('-') {
                item_end = i;
                break;
            }
            if trimmed.starts_with('-') {
                item_start = Some(i);
                item_dash_indent = indent;
            }
        } else if (indent == 0 && !trimmed.starts_with('-'))
            || (indent <= item_dash_indent && trimmed.starts_with('-'))
        {
            item_end = i;
            break;
        }
    }

    let Some(start) = item_start else {
        // plan_list: [] or empty
        let mut out_lines: Vec<String> = Vec::new();
        for (i, line) in lines.iter().enumerate() {
            if i == pl_idx {
                out_lines.push(default_block(
                    category_name,
                    mission_type_name,
                    mission_name,
                ));
            } else {
                out_lines.push((*line).to_string());
            }
        }
        return format!("{}{nl}", out_lines.join(nl));
    };

    let key_indent = " ".repeat(item_dash_indent + 2);
    let mut out_lines: Vec<String> = Vec::with_capacity(lines.len() + 3);
    for line in &lines[..start] {
        out_lines.push((*line).to_string());
    }

    let mut seen_cat = false;
    let mut seen_type = false;
    let mut seen_name = false;

    for (offset, line) in lines[start..item_end].iter().enumerate() {
        let trimmed = line.trim();
        let (prefix, body) = if offset == 0 && trimmed.starts_with('-') {
            (
                format!("{}- ", " ".repeat(item_dash_indent)),
                trimmed.trim_start_matches('-').trim(),
            )
        } else {
            (key_indent.clone(), trimmed)
        };
        // Rewritten keys keep the line's trailing `# comment`, as `yaml_set_keys` does.
        if let Some(rest) = body.strip_prefix("category_name:") {
            seen_cat = true;
            out_lines.push(yaml_key_line(&prefix, "category_name", &fmt_opt(category_name), rest));
        } else if let Some(rest) = body.strip_prefix("mission_type_name:") {
            seen_type = true;
            out_lines.push(yaml_key_line(&prefix, "mission_type_name", &fmt_opt(mission_type_name), rest));
        } else if let Some(rest) = body.strip_prefix("mission_name:") {
            seen_name = true;
            out_lines.push(yaml_key_line(&prefix, "mission_name", &fmt_opt(mission_name), rest));
        } else if let Some(rest) = body.strip_prefix("tab_name:") {
            out_lines.push(yaml_key_line(&prefix, "tab_name", "训练", rest));
        } else if stage_changed && body.starts_with("run_times:") {
            let rest = &body["run_times:".len()..];
            out_lines.push(yaml_key_line(&prefix, "run_times", "0", rest));
        } else {
            out_lines.push((*line).to_string());
        }
    }

    if !seen_cat {
        out_lines.push(format!("{key_indent}category_name: {}", fmt_opt(category_name)));
    }
    if !seen_type {
        out_lines.push(format!(
            "{key_indent}mission_type_name: {}",
            fmt_opt(mission_type_name)
        ));
    }
    if !seen_name {
        out_lines.push(format!("{key_indent}mission_name: {}", fmt_opt(mission_name)));
    }

    for line in &lines[item_end..] {
        out_lines.push((*line).to_string());
    }

    format!("{}{nl}", out_lines.join(nl))
}

pub(crate) fn parse_onedragon_group_apps(content: &str) -> Vec<OneDragonAppToggle> {
    let mut apps = Vec::new();
    let mut current_id: Option<String> = None;
    for line in content.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("- app_id:") {
            if let Some(prev_id) = current_id.take() {
                apps.push(OneDragonAppToggle {
                    app_id: prev_id,
                    enabled: true,
                });
            }
            current_id = Some(yaml_scalar_value(rest));
        } else if let Some(rest) = trimmed.strip_prefix("enabled:") {
            if let Some(id) = current_id.take() {
                // `enabled: true  # note` is still enabled.
                let enabled = yaml_scalar_value(rest).eq_ignore_ascii_case("true");
                apps.push(OneDragonAppToggle { app_id: id, enabled });
            }
        }
    }
    if let Some(prev_id) = current_id {
        apps.push(OneDragonAppToggle {
            app_id: prev_id,
            enabled: true,
        });
    }
    apps
}

/// `_group.yml`'s `app_list`, written with `nl` (the existing file's line ending).
pub(crate) fn render_onedragon_group_apps(apps: &[OneDragonAppToggle], nl: &str) -> String {
    let mut out = format!("app_list:{nl}");
    for app in apps {
        out.push_str(&format!(
            "  - app_id: {}{nl}    enabled: {}{nl}",
            format_yaml_scalar(&app.app_id, false),
            if app.enabled { "true" } else { "false" }
        ));
    }
    out
}

fn read_onedragon_sync() -> Result<Value, String> {
    let cfg_dir = resolve_onedragon_config_dir();
    if !cfg_dir.exists() {
        return Ok(json!({
            "exists": false,
            "path": cfg_dir.to_string_lossy(),
            "settings": null
        }));
    }

    let game_yml = fs::read_to_string(cfg_dir.join("game.yml")).unwrap_or_default();
    let charge_yml =
        fs::read_to_string(cfg_dir.join("one_dragon").join("charge_plan.yml")).unwrap_or_default();
    let group_yml =
        fs::read_to_string(cfg_dir.join("one_dragon").join("_group.yml")).unwrap_or_default();

    let game_map = parse_yaml_top_level(&game_yml);
    let charge_map = parse_yaml_top_level(&charge_yml);

    let (charge_category, charge_mission_type, charge_mission_name) =
        parse_onedragon_first_plan(&charge_yml);

    let s = OneDragonSettings {
        game_language: yaml_map_str(&game_map, "game_language", "en"),
        game_region: yaml_map_str(&game_map, "game_region", "asia"),
        game_path: yaml_map_str(&game_map, "game_path", ""),
        charge_plan_loop: yaml_map_bool(&charge_map, "loop", true),
        restore_charge: yaml_map_str(&charge_map, "restore_charge", "不使用"),
        charge_category,
        charge_mission_type,
        charge_mission_name,
        apps: parse_onedragon_group_apps(&group_yml),
    };

    Ok(json!({
        "exists": true,
        "path": cfg_dir.to_string_lossy(),
        "settings": s
    }))
}

fn save_onedragon_sync(settings_val: Value) -> Result<(), String> {
    let s: OneDragonSettings = serde_json::from_value(settings_val)
        .map_err(|e| format!("Invalid OneDragon settings payload: {e}"))?;
    let cfg_dir = resolve_onedragon_config_dir();
    if !cfg_dir.exists() {
        return Err(format!("OneDragon config folder not found: {}", cfg_dir.display()));
    }

    // 1. game.yml
    let game_path_file = cfg_dir.join("game.yml");
    let game_raw = fs::read_to_string(&game_path_file).unwrap_or_default();
    let game_updated = yaml_set_keys(
        &game_raw,
        &[
            ("game_language", format_yaml_scalar(&s.game_language, false)),
            ("game_region", format_yaml_scalar(&s.game_region, false)),
            ("game_path", format_yaml_scalar(&s.game_path, true)),
        ],
    );
    crate::http_client::atomic_write(&game_path_file, game_updated.as_bytes())
        .map_err(|e| format!("Failed to write game.yml: {e}"))?;

    // 2. one_dragon/charge_plan.yml
    let charge_file = cfg_dir.join("one_dragon").join("charge_plan.yml");
    if charge_file.exists() {
        let charge_raw = fs::read_to_string(&charge_file).unwrap_or_default();
        let mut charge_updated = yaml_set_keys(
            &charge_raw,
            &[
                (
                    "loop",
                    if s.charge_plan_loop { "true" } else { "false" }.to_string(),
                ),
                ("restore_charge", format_yaml_scalar(&s.restore_charge, false)),
            ],
        );
        if !s.charge_category.trim().is_empty() {
            charge_updated = update_onedragon_first_plan(
                &charge_updated,
                &s.charge_category,
                &s.charge_mission_type,
                &s.charge_mission_name,
            );
        }
        crate::http_client::atomic_write(&charge_file, charge_updated.as_bytes())
            .map_err(|e| format!("Failed to write charge_plan.yml: {e}"))?;
    }

    // 3. one_dragon/_group.yml
    let group_file = cfg_dir.join("one_dragon").join("_group.yml");
    let group_existing = fs::read_to_string(&group_file).unwrap_or_default();
    let group_out = render_onedragon_group_apps(&s.apps, yaml_line_ending(&group_existing));
    if let Some(parent) = group_file.parent() {
        let _ = fs::create_dir_all(parent);
    }
    crate::http_client::atomic_write(&group_file, group_out.as_bytes())
        .map_err(|e| format!("Failed to write _group.yml: {e}"))?;

    Ok(())
}

/* ===========================
   MAAEND (ARKNIGHTS: ENDFIELD)
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct MaaEndSettings {
    pub preset: String,
    pub controller_mode: String,
    pub game_path: String,
    pub visit_friends: bool,
    pub dijiang_rewards: bool,
    pub credit_shopping: bool,
    pub delivery_jobs: bool,
    pub sell_product: bool,
    pub daily_rewards: bool,
    pub protocol_space: bool,
    pub protocol_space_runs: String,
    pub auto_essence: bool,
    pub auto_check_in: bool,
    pub after_finish: String,
}

impl Default for MaaEndSettings {
    fn default() -> Self {
        Self {
            preset: "DailyFull".to_string(),
            controller_mode: "Win32-Front".to_string(),
            game_path: r"D:\GRYPHLINK\games\EndField Game\Endfield.exe".to_string(),
            visit_friends: true,
            dijiang_rewards: true,
            credit_shopping: true,
            delivery_jobs: true,
            sell_product: true,
            daily_rewards: true,
            protocol_space: true,
            protocol_space_runs: "Unlimited".to_string(),
            auto_essence: false,
            auto_check_in: true,
            after_finish: "CloseGame".to_string(),
        }
    }
}

pub(crate) fn resolve_maaend_config_path() -> PathBuf {
    crate::api_common::halcyon_data_dir().join("maaend_config.json")
}

fn read_maaend_sync() -> Result<Value, String> {
    let path = resolve_maaend_config_path();
    let settings = if path.exists() {
        fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<MaaEndSettings>(&raw).ok())
            .unwrap_or_default()
    } else {
        let mut defaults = MaaEndSettings::default();
        if let Some(detected) = crate::setup_manager::resolve_existing_game_exe_sync("Endfield") {
            defaults.game_path = detected;
        }
        defaults
    };

    Ok(json!({
        "exists": true,
        "path": path.to_string_lossy(),
        "settings": settings
    }))
}

pub(crate) fn resolve_maaend_root_dir() -> PathBuf {
    let paths = crate::setup_manager::load_paths_config_sync();
    if let Some(entry) = paths.games.get("Endfield") {
        let exe = entry.bot_exe.trim();
        if !exe.is_empty() {
            if let Some(parent) = Path::new(exe).parent() {
                if parent.exists() {
                    return parent.to_path_buf();
                }
            }
        }
    }
    crate::setup_manager::bots_dir().join("MaaEnd")
}

/* ===========================
   ZERO-TOUCH BOT CONFIG SEEDING & GAME_EXE AUTO-SYNC
=========================== */

fn normalize_existing_file(path: Option<&str>) -> Option<&str> {
    path.map(str::trim)
        .filter(|s| !s.is_empty() && Path::new(s).is_file())
}

fn is_missing_or_stale_file(current: &str) -> bool {
    let trimmed = current.trim();
    trimmed.is_empty() || !Path::new(trimmed).is_file()
}

/// Seed a minimal valid BetterGI `User/config.json` on fresh installs, or non-destructively
/// backfill an empty/broken `genshinStartConfig.installPath` (and missing `linkedStartEnabled`)
/// without clobbering existing user customizations. Also ensures a default One-Dragon profile exists.
pub(crate) fn ensure_bettergi_runtime_config_at(
    bettergi_root: &Path,
    detected_game_exe: Option<&str>,
) -> Result<bool, String> {
    let valid_exe = normalize_existing_file(detected_game_exe);
    let user_dir = bettergi_root.join("User");
    let cfg_path = user_dir.join("config.json");
    let mut changed = false;

    if !cfg_path.exists() {
        fs::create_dir_all(&user_dir)
            .map_err(|e| format!("Failed to create BetterGI User dir: {e}"))?;
        let mut start_cfg = serde_json::Map::new();
        if let Some(exe) = valid_exe {
            start_cfg.insert("installPath".to_string(), json!(exe));
        }
        start_cfg.insert("linkedStartEnabled".to_string(), json!(true));
        start_cfg.insert("autoEnterGameEnabled".to_string(), json!(true));
        start_cfg.insert("autoDisableGenshinHdrEnabled".to_string(), json!(true));
        let cfg_val = json!({
            "genshinStartConfig": Value::Object(start_cfg),
            "autoFixWin11BitBlt": true,
            "selectedOneDragonFlowConfigName": "默认配置",
        });
        let out = serde_json::to_string_pretty(&cfg_val)
            .map_err(|e| format!("Failed to serialize BetterGI seed config: {e}"))?;
        crate::http_client::atomic_write(&cfg_path, out.as_bytes())
            .map_err(|e| format!("Failed to write BetterGI seed config: {e}"))?;
        changed = true;
    } else {
        let raw = fs::read_to_string(&cfg_path)
            .map_err(|e| format!("Failed to read BetterGI config.json: {e}"))?;
        let mut v: Value = serde_json::from_str(raw.trim_start_matches('\u{feff}'))
            .map_err(|e| format!("Failed to parse BetterGI config.json: {e}"))?;
        let mut dirty = false;

        if let Some(exe) = valid_exe {
            let cur_path = j_str(&v, &["genshinStartConfig", "installPath"], "");
            if is_missing_or_stale_file(&cur_path) {
                j_set(&mut v, &["genshinStartConfig", "installPath"], json!(exe));
                dirty = true;
            }
        }

        let linked_absent = v
            .get("genshinStartConfig")
            .and_then(|o| o.get("linkedStartEnabled"))
            .is_none();
        if linked_absent {
            j_set(&mut v, &["genshinStartConfig", "linkedStartEnabled"], json!(true));
            dirty = true;
        }

        if dirty {
            let out = serde_json::to_string_pretty(&v)
                .map_err(|e| format!("Failed to serialize BetterGI config.json: {e}"))?;
            crate::http_client::atomic_write(&cfg_path, out.as_bytes())
                .map_err(|e| format!("Failed to write BetterGI config.json: {e}"))?;
            changed = true;
        }
    }

    let od_seeded = ensure_bettergi_one_dragon_defaults(bettergi_root)?;
    Ok(changed || od_seeded)
}

/// Non-destructively backfill March7thAssistant `config.yaml`'s `game_path` when it is
/// empty, missing, or points to a non-existent file while Halcyon has a valid `StarRail.exe`.
pub(crate) fn ensure_march7th_runtime_config_at(
    config_path: &Path,
    detected_game_exe: Option<&str>,
) -> Result<bool, String> {
    if !config_path.is_file() {
        return Ok(false);
    }
    let Some(exe) = normalize_existing_file(detected_game_exe) else {
        return Ok(false);
    };
    let raw = fs::read_to_string(config_path)
        .map_err(|e| format!("Failed to read March7thAssistant config.yaml: {e}"))?;
    let map = parse_yaml_top_level(&raw);
    let cur = yaml_map_str(&map, "game_path", "");
    if !is_missing_or_stale_file(&cur) {
        return Ok(false);
    }
    let updated = yaml_set_keys(&raw, &[("game_path", format_yaml_scalar(exe, false))]);
    crate::http_client::atomic_write(config_path, updated.as_bytes())
        .map_err(|e| format!("Failed to write March7thAssistant config.yaml: {e}"))?;
    Ok(true)
}

/// Non-destructively backfill OneDragon `config/01/game.yml`'s `game_path` when it is
/// empty, missing, or points to a non-existent file while Halcyon has a valid `ZenlessZoneZero.exe`.
pub(crate) fn ensure_onedragon_runtime_config_at(
    cfg_dir: &Path,
    detected_game_exe: Option<&str>,
) -> Result<bool, String> {
    let game_yml = cfg_dir.join("game.yml");
    if !game_yml.is_file() {
        return Ok(false);
    }
    let Some(exe) = normalize_existing_file(detected_game_exe) else {
        return Ok(false);
    };
    let raw = fs::read_to_string(&game_yml)
        .map_err(|e| format!("Failed to read OneDragon game.yml: {e}"))?;
    let map = parse_yaml_top_level(&raw);
    let cur = yaml_map_str(&map, "game_path", "");
    if !is_missing_or_stale_file(&cur) {
        return Ok(false);
    }
    let updated = yaml_set_keys(&raw, &[("game_path", format_yaml_scalar(exe, true))]);
    crate::http_client::atomic_write(&game_yml, updated.as_bytes())
        .map_err(|e| format!("Failed to write OneDragon game.yml: {e}"))?;
    Ok(true)
}

fn backfill_existing_json_exe_keys(obj: &mut serde_json::Map<String, Value>, exe: &str) -> bool {
    const EXE_KEYS: &[&str] = &["game_path", "GamePath", "client_path", "exe_path"];
    let mut dirty = false;
    for &key in EXE_KEYS {
        let should_fill = match obj.get(key) {
            Some(Value::String(s)) => is_missing_or_stale_file(s),
            Some(Value::Null) => true,
            _ => false,
        };
        if should_fill {
            obj.insert(key.to_string(), json!(exe));
            dirty = true;
        }
    }
    dirty
}

/// Non-destructively backfill MaaEnd's `game_path` in Halcyon's `maaend_config.json` (and any
/// existing path field in MaaEnd's native `config/mxu-MaaEnd.json` or `config/config.json`)
/// when empty/missing/broken while Halcyon has a valid `Endfield.exe`.
pub(crate) fn ensure_maaend_runtime_config_at(
    maaend_config_path: &Path,
    maaend_root: Option<&Path>,
    detected_game_exe: Option<&str>,
) -> Result<bool, String> {
    let Some(exe) = normalize_existing_file(detected_game_exe) else {
        return Ok(false);
    };
    let mut changed = false;

    if maaend_config_path.is_file() {
        let raw = fs::read_to_string(maaend_config_path)
            .map_err(|e| format!("Failed to read MaaEnd config: {e}"))?;
        let mut v: Value = serde_json::from_str(raw.trim_start_matches('\u{feff}'))
            .map_err(|e| format!("Failed to parse MaaEnd config: {e}"))?;
        let cur = j_str(&v, &["game_path"], "");
        if is_missing_or_stale_file(&cur) {
            j_set(&mut v, &["game_path"], json!(exe));
            let out = serde_json::to_string_pretty(&v)
                .map_err(|e| format!("Failed to serialize MaaEnd config: {e}"))?;
            crate::http_client::atomic_write(maaend_config_path, out.as_bytes())
                .map_err(|e| format!("Failed to write MaaEnd config: {e}"))?;
            changed = true;
        }
    } else if maaend_root.map(|r| r.exists()).unwrap_or(false) {
        if let Some(parent) = maaend_config_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create Halcyon config folder: {e}"))?;
        }
        let defaults = MaaEndSettings {
            game_path: exe.to_string(),
            ..MaaEndSettings::default()
        };
        let out = serde_json::to_string_pretty(&defaults)
            .map_err(|e| format!("Failed to serialize MaaEnd defaults: {e}"))?;
        crate::http_client::atomic_write(maaend_config_path, out.as_bytes())
            .map_err(|e| format!("Failed to write MaaEnd defaults: {e}"))?;
        changed = true;
    }

    if let Some(root) = maaend_root {
        for rel in ["config/mxu-MaaEnd.json", "config/config.json"] {
            let p = root.join(rel);
            if !p.is_file() {
                continue;
            }
            let Ok(raw) = fs::read_to_string(&p) else {
                continue;
            };
            let Ok(mut v) = serde_json::from_str::<Value>(raw.trim_start_matches('\u{feff}')) else {
                continue;
            };
            let mut dirty = false;
            if let Some(obj) = v.as_object_mut() {
                if backfill_existing_json_exe_keys(obj, exe) {
                    dirty = true;
                }
                if let Some(instances) = obj.get_mut("instances").and_then(|x| x.as_array_mut()) {
                    for inst in instances {
                        if let Some(inst_obj) = inst.as_object_mut() {
                            if backfill_existing_json_exe_keys(inst_obj, exe) {
                                dirty = true;
                            }
                            if let Some(win32_obj) = inst_obj
                                .get_mut("controller")
                                .and_then(|c| c.get_mut("win32"))
                                .and_then(|w| w.as_object_mut())
                            {
                                if backfill_existing_json_exe_keys(win32_obj, exe) {
                                    dirty = true;
                                }
                            }
                        }
                    }
                }
            }
            if dirty {
                let out = serde_json::to_string_pretty(&v)
                    .map_err(|e| format!("Failed to serialize {}: {e}", p.display()))?;
                crate::http_client::atomic_write(&p, out.as_bytes())
                    .map_err(|e| format!("Failed to write {}: {e}", p.display()))?;
                changed = true;
            }
        }
    }

    Ok(changed)
}

/// Ensure the bot runtime config for `game` has valid zero-touch defaults and a valid `game_exe`
/// path when Halcyon can resolve the game executable on disk, without overwriting existing user
/// customizations.
pub fn ensure_bot_runtime_config_ready(game: &str) -> Result<bool, String> {
    let detected_exe = crate::setup_manager::resolve_existing_game_exe_sync(game);
    match game {
        "GenshinImpact" => {
            let user_dir = bettergi_user_dir();
            let Some(root) = user_dir.parent() else {
                return Ok(false);
            };
            if !root.exists() {
                return Ok(false);
            }
            ensure_bettergi_runtime_config_at(root, detected_exe.as_deref())
        }
        "StarRail" => {
            ensure_march7th_runtime_config_at(&march7th_config_path(), detected_exe.as_deref())
        }
        "ZenlessZoneZero" => {
            ensure_onedragon_runtime_config_at(
                &resolve_onedragon_config_dir(),
                detected_exe.as_deref(),
            )
        }
        "Endfield" => {
            let root = resolve_maaend_root_dir();
            let root_opt = if root.exists() {
                Some(root.as_path())
            } else {
                None
            };
            ensure_maaend_runtime_config_at(
                &resolve_maaend_config_path(),
                root_opt,
                detected_exe.as_deref(),
            )
        }
        _ => Ok(false),
    }
}

/// Backfill missing or broken `game_exe` paths across all supported bots (`BetterGI`,
/// `March7thAssistant`, `OneDragon`, `MaaEnd`) without clobbering existing valid configs.
/// Returns the list of game IDs whose bot config was updated.
pub fn sync_all_bot_game_paths_if_missing() -> Vec<String> {
    let mut updated = Vec::new();
    for game in ["GenshinImpact", "StarRail", "ZenlessZoneZero", "Endfield"] {
        if matches!(ensure_bot_runtime_config_ready(game), Ok(true)) {
            updated.push(game.to_string());
        }
    }
    updated
}

fn save_maaend_sync(settings_val: Value) -> Result<(), String> {
    let s: MaaEndSettings = serde_json::from_value(settings_val)
        .map_err(|e| format!("Invalid MaaEnd settings payload: {e}"))?;
    let path = resolve_maaend_config_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create Halcyon config folder: {e}"))?;
    }
    let out = serde_json::to_string_pretty(&s)
        .map_err(|e| format!("Failed to serialize MaaEnd config: {e}"))?;
    crate::http_client::atomic_write(&path, out.as_bytes())
        .map_err(|e| format!("Failed to write MaaEnd config: {e}"))
}

/* ===========================
   MAA (ARKNIGHTS)
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct MaaSettings {
    pub server: String,
    pub stage: String,
    pub use_medicine: i32,
    pub use_stone: i32,
    pub startup_auto_fight: bool,
    pub auto_recruit: bool,
    pub recruit_expedite: bool,
    pub infra_auto_shift: bool,
    pub mall_credit_fight: bool,
    pub award_daily: bool,
    pub roguelike_enable: bool,
    pub roguelike_theme: String,
    pub after_finish: String,
    pub game_path: String,
}

impl Default for MaaSettings {
    fn default() -> Self {
        Self {
            server: "YoStarEN".to_string(),
            stage: "1-7".to_string(),
            use_medicine: 0,
            use_stone: 0,
            startup_auto_fight: true,
            auto_recruit: true,
            recruit_expedite: false,
            infra_auto_shift: true,
            mall_credit_fight: true,
            award_daily: true,
            roguelike_enable: false,
            roguelike_theme: "Sarkaz".to_string(),
            after_finish: "CloseGame".to_string(),
            game_path: r"D:\YostarGames\Arknights_EN\Arknights.exe".to_string(),
        }
    }
}

pub(crate) fn resolve_maa_config_path() -> PathBuf {
    crate::api_common::halcyon_data_dir().join("maa_config.json")
}

fn read_maa_sync() -> Result<Value, String> {
    let path = resolve_maa_config_path();
    let settings = if path.exists() {
        fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<MaaSettings>(&raw).ok())
            .unwrap_or_default()
    } else {
        MaaSettings::default()
    };
    Ok(json!({
        "exists": true,
        "path": path.to_string_lossy(),
        "settings": settings
    }))
}

fn save_maa_sync(settings_val: Value) -> Result<(), String> {
    let s: MaaSettings = serde_json::from_value(settings_val)
        .map_err(|e| format!("Invalid MAA settings payload: {e}"))?;
    let path = resolve_maa_config_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create Halcyon config folder: {e}"))?;
    }
    let out = serde_json::to_string_pretty(&s)
        .map_err(|e| format!("Failed to serialize MAA config: {e}"))?;
    crate::http_client::atomic_write(&path, out.as_bytes())
        .map_err(|e| format!("Failed to write MAA config: {e}"))
}

/* ===========================
   NKAS (GODDESS OF VICTORY: NIKKE)
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct NkasSettings {
    pub server: String,
    pub outpost_reward: bool,
    pub outpost_dispatch: bool,
    pub shop_general: bool,
    pub shop_arena: bool,
    pub advise: bool,
    pub simulation_room: bool,
    pub tribe_tower: bool,
    pub rookie_arena: bool,
    pub interception: bool,
    pub daily_missions: bool,
    pub after_finish: String,
    pub game_path: String,
}

impl Default for NkasSettings {
    fn default() -> Self {
        Self {
            server: "global".to_string(),
            outpost_reward: true,
            outpost_dispatch: true,
            shop_general: true,
            shop_arena: true,
            advise: true,
            simulation_room: true,
            tribe_tower: true,
            rookie_arena: true,
            interception: true,
            daily_missions: true,
            after_finish: "CloseGame".to_string(),
            game_path: r"D:\NIKKE\NIKKE\game\nikke.exe".to_string(),
        }
    }
}

pub(crate) fn resolve_nkas_config_path() -> PathBuf {
    crate::api_common::halcyon_data_dir().join("nkas_config.json")
}

fn read_nkas_sync() -> Result<Value, String> {
    let path = resolve_nkas_config_path();
    let settings = if path.exists() {
        fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<NkasSettings>(&raw).ok())
            .unwrap_or_default()
    } else {
        NkasSettings::default()
    };
    Ok(json!({
        "exists": true,
        "path": path.to_string_lossy(),
        "settings": settings
    }))
}

fn save_nkas_sync(settings_val: Value) -> Result<(), String> {
    let s: NkasSettings = serde_json::from_value(settings_val)
        .map_err(|e| format!("Invalid NKAS settings payload: {e}"))?;
    let path = resolve_nkas_config_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create Halcyon config folder: {e}"))?;
    }
    let out = serde_json::to_string_pretty(&s)
        .map_err(|e| format!("Failed to serialize NKAS config: {e}"))?;
    crate::http_client::atomic_write(&path, out.as_bytes())
        .map_err(|e| format!("Failed to write NKAS config: {e}"))
}

/* ===========================
   MAAFGO (FATE/GRAND ORDER)
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(default)]
pub struct MaaFgoSettings {
    pub preset: String,
    pub resource_pack: String,
    pub battle_mode: String,
    pub chaldea_gate_type: String,
    pub run_count: String,
    pub apple_refill: String,
    pub battle_plan: String,
    pub card_strategy: String,
    pub fill_priority: String,
    pub preferred_dps_slot: String,
    pub support_mode: String,
    pub auto_cast_extra_skills: bool,
    pub auto_login: bool,
    pub free_fp_summon: bool,
    pub craft_blue_apples: bool,
    pub daily_battle: bool,
    pub claim_present_box: bool,
    pub stop_at_max_bond: bool,
    pub skip_story: bool,
    pub connect_method: String,
    pub adb_address: String,
    pub emulator_path: String,
    pub after_finish: String,
}

impl Default for MaaFgoSettings {
    fn default() -> Self {
        Self {
            preset: "DailyFull".to_string(),
            resource_pack: "JP".to_string(),
            battle_mode: "Native".to_string(),
            chaldea_gate_type: "Ember".to_string(),
            run_count: "3".to_string(),
            apple_refill: "None".to_string(),
            battle_plan: String::new(),
            card_strategy: "balanced".to_string(),
            fill_priority: "chain".to_string(),
            preferred_dps_slot: "auto".to_string(),
            support_mode: "first".to_string(),
            auto_cast_extra_skills: true,
            auto_login: true,
            free_fp_summon: true,
            craft_blue_apples: true,
            daily_battle: true,
            claim_present_box: false,
            stop_at_max_bond: true,
            skip_story: true,
            connect_method: "MuMu".to_string(),
            adb_address: "127.0.0.1:16384".to_string(),
            emulator_path: String::new(),
            after_finish: "CloseGame".to_string(),
        }
    }
}

pub(crate) fn resolve_maafgo_config_path() -> PathBuf {
    crate::api_common::halcyon_data_dir().join("maafgo_config.json")
}

fn resolve_maafgo_root() -> PathBuf {
    let paths = crate::setup_manager::load_paths_config_sync();
    if let Some(entry) = paths.games.get("FateGrandOrder") {
        let exe = entry.bot_exe.trim();
        if !exe.is_empty() {
            let p = PathBuf::from(exe);
            if let Some(parent) = p.parent() {
                if parent.exists() {
                    return parent.to_path_buf();
                }
            }
        }
    }
    crate::setup_manager::bots_dir().join("MaaFgo")
}

fn resolve_maafgo_battle_dir() -> PathBuf {
    resolve_maafgo_root().join("config").join("Battle")
}

fn resolve_maafgo_mxu_config_path() -> PathBuf {
    resolve_maafgo_root().join("config").join("mxu-MaaFgo.json")
}

fn mxu_select(case_name: &str) -> Value {
    json!({ "type": "select", "caseName": case_name })
}

fn mxu_switch(val: bool) -> Value {
    json!({ "type": "switch", "value": val })
}

fn mxu_input(key: &str, val: &str) -> Value {
    let mut map = serde_json::Map::new();
    map.insert(key.to_string(), Value::String(val.to_string()));
    json!({ "type": "input", "values": Value::Object(map) })
}

/// Sync Halcyon's English MaaFgoSettings into MXU's real `config/mxu-MaaFgo.json`
/// under a dedicated `"Halcyon"` instance so `MaaFgo.exe --autostart --instance Halcyon --quit-after-run`
/// runs hands-off without opening or configuring any Chinese GUI.
pub(crate) fn sync_mxu_maafgo_config(s: &MaaFgoSettings) -> Result<PathBuf, String> {
    let mxu_path = resolve_maafgo_mxu_config_path();
    if let Some(parent) = mxu_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create MaaFgo config folder: {e}"))?;
    }

    let mut root: Value = if mxu_path.exists() {
        fs::read_to_string(&mxu_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
            .filter(|v| {
                v.get("version").and_then(|x| x.as_str()).is_some()
                    && v.get("instances").and_then(|x| x.as_array()).is_some()
                    && v.get("settings").and_then(|x| x.as_object()).is_some()
            })
            .unwrap_or_else(|| {
                json!({
                    "version": "1.0",
                    "instances": [],
                    "settings": { "theme": "dark", "language": "en-US" }
                })
            })
    } else {
        json!({
            "version": "1.0",
            "instances": [],
            "settings": { "theme": "dark", "language": "en-US" }
        })
    };

    let is_cn = s.resource_pack.eq_ignore_ascii_case("CN");
    let resource_name = if is_cn {
        "B服(小米/应用宝服)"
    } else {
        "日服"
    };
    let pkg_case = if is_cn { "B服" } else { "日服" };

    let apple_case = match s.apple_refill.as_str() {
        "Bronze" => "copper",
        "Silver" => "silver",
        "Gold" => "gold",
        "Cobalt" => "blue",
        _ => "none",
    };

    let battle_count = if s.run_count.eq_ignore_ascii_case("Unlimited") {
        "99".to_string()
    } else {
        s.run_count
            .trim()
            .parse::<u32>()
            .map(|n| n.clamp(1, 999).to_string())
            .unwrap_or_else(|_| "3".to_string())
    };

    let plan_trimmed = s.battle_plan.trim();
    let has_plan = !plan_trimmed.is_empty();

    let card_preset_cn = match s.card_strategy.as_str() {
        "mighty" => "三色",
        "brave" => "勇猛",
        "np" => "回收",
        "legacy" => "旧策略",
        _ => "平衡",
    };
    let fill_prio_case = if s.fill_priority == "servant" {
        "servant"
    } else {
        "chain"
    };

    let mut battle_opts = serde_json::Map::new();
    battle_opts.insert(
        "battle_mode".to_string(),
        mxu_select(if s.battle_mode.eq_ignore_ascii_case("BBC") {
            "bbc"
        } else {
            "native"
        }),
    );
    battle_opts.insert("原生自动战斗次数".to_string(), mxu_input("battle_count", &battle_count));
    battle_opts.insert("吃苹果".to_string(), mxu_select(apple_case));
    battle_opts.insert("原生自动战斗跳过剧情".to_string(), mxu_switch(s.skip_story));
    battle_opts.insert("原生自动战斗羁绊满停止".to_string(), mxu_switch(s.stop_at_max_bond));
    battle_opts.insert("原生自动战斗使用Chaldea队伍".to_string(), mxu_switch(has_plan));
    if has_plan {
        battle_opts.insert(
            "Chaldea导入手动输入".to_string(),
            mxu_input("chaldea_import_source", plan_trimmed),
        );
        battle_opts.insert("Chaldea编队方式".to_string(), mxu_select("手动"));
    }
    battle_opts.insert(
        "原生自动战斗助战方式".to_string(),
        mxu_select(if has_plan && s.support_mode == "plan" {
            "使用Chaldea配置"
        } else {
            "首个助战"
        }),
    );
    if has_plan {
        battle_opts.insert("原生自动战斗高级策略".to_string(), mxu_select("editor"));
    } else {
        battle_opts.insert("原生自动战斗高级策略".to_string(), mxu_select("manual"));
        battle_opts.insert("原生自动战斗补牌优先级".to_string(), mxu_select(fill_prio_case));
        battle_opts.insert("原生自动战斗补牌预设".to_string(), mxu_select(card_preset_cn));
        if matches!(s.preferred_dps_slot.as_str(), "1" | "2" | "3") {
            battle_opts.insert("原生自动战斗主输出偏好".to_string(), mxu_select("slot"));
            battle_opts.insert(
                "原生自动战斗主输出位置".to_string(),
                mxu_select(&s.preferred_dps_slot),
            );
        } else {
            battle_opts.insert("原生自动战斗主输出偏好".to_string(), mxu_select("inherit"));
        }
        battle_opts.insert(
            "原生自动战斗自动补放技能".to_string(),
            mxu_switch(s.auto_cast_extra_skills),
        );
    }

    let (battle_task_name, battle_enabled) = if !s.daily_battle || s.preset == "BlueAppleOnly" {
        ("迦勒底之门", false)
    } else if s.preset == "EventFarming" {
        ("通用大活动", true)
    } else if s.preset == "OrdealCall" || s.chaldea_gate_type == "None" {
        battle_opts.insert("chapter".to_string(), mxu_select("OrdealCall"));
        ("日常战斗", true)
    } else if s.preset == "Custom" {
        ("芥雏子学姐连续代打", true)
    } else {
        let gate_cn = match s.chaldea_gate_type.as_str() {
            "Training" => "修炼场",
            "QP" => "QP",
            _ => "种火",
        };
        battle_opts.insert("chaldea_gate_quest_type".to_string(), mxu_select(gate_cn));
        ("迦勒底之门", true)
    };

    let tasks = vec![
        json!({
            "id": "halcyon-login",
            "taskName": "登录",
            "enabled": s.auto_login,
            "optionValues": { "包名": mxu_select(pkg_case) },
            "expanded": false
        }),
        json!({
            "id": "halcyon-fp",
            "taskName": "免费友情10连",
            "enabled": s.free_fp_summon,
            "optionValues": {},
            "expanded": false
        }),
        json!({
            "id": "halcyon-blue-apples",
            "taskName": "种树",
            "enabled": s.craft_blue_apples,
            "optionValues": {},
            "expanded": false
        }),
        json!({
            "id": "halcyon-battle",
            "taskName": battle_task_name,
            "enabled": battle_enabled,
            "optionValues": Value::Object(battle_opts),
            "expanded": false
        }),
        json!({
            "id": "halcyon-box",
            "taskName": "整理礼物盒",
            "enabled": s.claim_present_box,
            "optionValues": {},
            "expanded": false
        }),
        json!({
            "id": "halcyon-close",
            "taskName": "关闭游戏",
            "enabled": s.after_finish == "CloseGame",
            "optionValues": { "包名": mxu_select(pkg_case) },
            "expanded": false
        }),
    ];

    let mut halcyon_instance = json!({
        "id": "halcyon-default",
        "name": "Halcyon",
        "controllerName": "安卓设备",
        "resourceName": resource_name,
        "tasks": tasks,
    });
    if !s.adb_address.trim().is_empty() {
        halcyon_instance["savedDevice"] = json!({
            "adbDeviceAddress": s.adb_address.trim(),
        });
    }

    if let Some(instances) = root.get_mut("instances").and_then(|v| v.as_array_mut()) {
        if let Some(existing) = instances.iter_mut().find(|inst| {
            inst.get("id").and_then(|v| v.as_str()) == Some("halcyon-default")
                || inst.get("name").and_then(|v| v.as_str()) == Some("Halcyon")
        }) {
            *existing = halcyon_instance;
        } else {
            instances.push(halcyon_instance);
        }
    }

    let out = serde_json::to_string_pretty(&root)
        .map_err(|e| format!("Failed to serialize MXU config: {e}"))?;
    crate::http_client::atomic_write(&mxu_path, out.as_bytes())
        .map_err(|e| format!("Failed to write MXU config: {e}"))?;
    Ok(mxu_path)
}

fn read_maafgo_sync() -> Result<Value, String> {
    let path = resolve_maafgo_config_path();
    let settings = if path.exists() {
        fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<MaaFgoSettings>(&raw).ok())
            .unwrap_or_default()
    } else {
        MaaFgoSettings::default()
    };
    Ok(json!({
        "exists": true,
        "path": path.to_string_lossy(),
        "settings": settings
    }))
}

fn save_maafgo_sync(settings_val: Value) -> Result<(), String> {
    let s: MaaFgoSettings = serde_json::from_value(settings_val)
        .map_err(|e| format!("Invalid MaaFgo settings payload: {e}"))?;
    let path = resolve_maafgo_config_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create Halcyon config folder: {e}"))?;
    }
    let out = serde_json::to_string_pretty(&s)
        .map_err(|e| format!("Failed to serialize MaaFgo config: {e}"))?;
    crate::http_client::atomic_write(&path, out.as_bytes())
        .map_err(|e| format!("Failed to write MaaFgo config: {e}"))?;

    // Also sync directly into MaaFgo's MXU instance config if MaaFgo folder exists
    if resolve_maafgo_root().exists() {
        let _ = sync_mxu_maafgo_config(&s);
    }
    Ok(())
}

/* ===========================
   MAAFGO BATTLE PLAN BUILDER
   (Reads/writes C:\Automation\bots\MaaFgo\config\Battle\*.json)
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FgoPlanSlot {
    #[cfg_attr(test, ts(type = "number | null"))]
    pub svt_id: Option<u64>,
    pub name: String,
    pub face_url: Option<String>,
    #[serde(default)]
    pub support: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum FgoPlanStep {
    ServantSkill {
        slot: u8,                // 1..=3 (frontline)
        skill: u8,               // 1..=3
        target: Option<u8>,      // 1..=3 ally target
        #[serde(default)]
        #[cfg_attr(test, ts(optional = nullable))]
        enemy_target: Option<u8>, // 1..=3 on-screen left-to-right
        /// NP card color change choice (1=Arts, 2=Buster, 3=Quick) -> delegate.tdTypeChanges
        #[serde(default)]
        #[cfg_attr(test, ts(optional = nullable))]
        np_type_choice: Option<u8>,
        /// Sub-choice menu option (1=Option 1, 2=Option 2, 3=Option 3) -> delegate.skillActSelectSelections (0-based)
        #[serde(default)]
        #[cfg_attr(test, ts(optional = nullable))]
        skill_choice: Option<u8>,
    },
    MasterSkill {
        skill: u8,               // 1..=3
        target: Option<u8>,      // 1..=3 ally target
        #[serde(default)]
        #[cfg_attr(test, ts(optional = nullable))]
        enemy_target: Option<u8>, // 1..=3 on-screen left-to-right
    },
    OrderChange {
        front_slot: u8,          // 1..=3
        back_slot: u8,           // 1..=3 (relative backup 1..=3)
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FgoPlanTurn {
    pub steps: Vec<FgoPlanStep>,
    /// Frontline slot numbers (1..=3) whose Noble Phantasms fire in order this turn
    pub np_slots: Vec<u8>,
    /// On-screen enemy target (1=Left, 2=Center, 3=Right) for this turn's attack phase
    #[serde(default)]
    #[cfg_attr(test, ts(optional = nullable))]
    pub enemy_target: Option<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FgoBattlePlan {
    pub file_name: String,
    pub name: String,
    pub mystic_code_id: u32,
    pub slots: Vec<Option<FgoPlanSlot>>, // 6 slots: 0..2 frontline, 3..5 backline
    pub turns: Vec<FgoPlanTurn>,
    pub card_strategy: String,           // balanced | mighty | brave | np | legacy
    pub fill_priority: String,           // chain | servant
    pub preferred_dps_slot: String,      // auto | 1 | 2 | 3
    pub auto_servant_skills: bool,
    pub max_turns: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FgoBattlePlanSummary {
    pub file_name: String,
    pub name: String,
    #[cfg_attr(test, ts(type = "number"))]
    pub turns: usize,
    #[cfg_attr(test, ts(type = "number"))]
    pub skills: usize,
    #[cfg_attr(test, ts(type = "number"))]
    pub noble_phantasms: usize,
    pub card_strategy: String,
    pub mystic_code_id: u32,
}

fn sanitize_battle_plan_filename(raw: &str, fallback_name: &str) -> Result<String, String> {
    let base = if raw.trim().is_empty() {
        fallback_name.trim()
    } else {
        raw.trim()
    };
    let stem_raw = base.strip_suffix(".json").unwrap_or(base);
    let mut cleaned = String::with_capacity(stem_raw.len());
    for ch in stem_raw.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' || ch == ' ' {
            cleaned.push(ch);
        } else if !ch.is_control() && !matches!(ch, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
            cleaned.push(ch);
        }
    }
    let trimmed = cleaned.trim().trim_matches('.').to_string();
    let final_stem = if trimmed.is_empty() {
        "custom-battle-plan".to_string()
    } else {
        trimmed
    };
    Ok(format!("{final_stem}.json"))
}

fn parse_chaldea_plan_json(file_name: &str, raw: &Value) -> FgoBattlePlan {
    let team = raw.get("team").and_then(|v| v.as_object());
    let name = team
        .and_then(|t| t.get("name"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            file_name
                .strip_suffix(".json")
                .unwrap_or(file_name)
                .to_string()
        });

    let mystic_code_id = team
        .and_then(|t| t.get("mysticCode"))
        .and_then(|m| m.get("mysticCodeId"))
        .and_then(|v| v.as_u64())
        .map(|n| n as u32)
        .unwrap_or(210);

    let mut slots: Vec<Option<FgoPlanSlot>> = vec![None; 6];
    let halcyon_meta_slots = raw
        .get("_halcyonSlots")
        .and_then(|v| v.as_array());

    for idx in 0..6 {
        let arr_key = if idx < 3 { "onFieldSvts" } else { "backupSvts" };
        let sub_idx = if idx < 3 { idx } else { idx - 3 };
        let member = team
            .and_then(|t| t.get(arr_key))
            .and_then(|v| v.as_array())
            .and_then(|a| a.get(sub_idx))
            .and_then(|v| v.as_object());

        let meta_slot = halcyon_meta_slots
            .and_then(|arr| arr.get(idx))
            .and_then(|v| v.as_object());

        if let Some(m) = member {
            let svt_id = m.get("svtId").and_then(|v| v.as_u64()).filter(|&n| n > 0);
            let support = matches!(
                m.get("supportType").and_then(|v| v.as_str()),
                Some("friend" | "npc" | "fixed")
            );
            let label = meta_slot
                .and_then(|ms| ms.get("name"))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .unwrap_or_else(|| {
                    svt_id
                        .map(|id| format!("Servant #{id}"))
                        .unwrap_or_else(|| format!("Slot {}", idx + 1))
                });
            let face_url = meta_slot
                .and_then(|ms| ms.get("face_url"))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            if svt_id.is_some() || support || meta_slot.is_some() {
                slots[idx] = Some(FgoPlanSlot {
                    svt_id,
                    name: label,
                    face_url,
                    support,
                });
            }
        } else if let Some(ms) = meta_slot {
            let label = ms
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            if !label.is_empty() {
                slots[idx] = Some(FgoPlanSlot {
                    svt_id: ms.get("svt_id").and_then(|v| v.as_u64()),
                    name: label,
                    face_url: ms.get("face_url").and_then(|v| v.as_str()).map(|s| s.to_string()),
                    support: ms.get("support").and_then(|v| v.as_bool()).unwrap_or(false),
                });
            }
        }
    }

    let order_change_ids = [20u32, 210, 440];
    let is_plugsuit = order_change_ids.contains(&mystic_code_id);
    let swaps: Vec<(u8, u8)> = raw
        .get("delegate")
        .and_then(|d| d.get("replaceMemberIndexes"))
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|pair| {
                    let a = pair.as_array()?;
                    let f = a.first()?.as_u64()? as u8;
                    let b_raw = a.get(1)?.as_u64()? as u8;
                    let b = if b_raw >= 3 { b_raw - 3 } else { b_raw };
                    if f <= 2 && b <= 2 {
                        Some((f + 1, b + 1))
                    } else {
                        None
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    let mut swap_ptr = 0usize;

    let mut turns: Vec<FgoPlanTurn> = Vec::new();
    let mut cur_steps: Vec<FgoPlanStep> = Vec::new();
    let halcyon_step_choices = raw
        .get("_halcyonStepChoices")
        .and_then(|v| v.as_object());

    if let Some(actions) = raw.get("actions").and_then(|v| v.as_array()) {
        for (act_idx, act) in actions.iter().enumerate() {
            let Some(obj) = act.as_object() else {
                continue;
            };
            let kind = obj.get("type").and_then(|v| v.as_str()).unwrap_or("");
            if kind == "skill" {
                let skill_idx = obj.get("skill").and_then(|v| v.as_u64()).unwrap_or(0) as u8;
                let target = obj
                    .get("options")
                    .and_then(|o| o.get("playerTarget"))
                    .and_then(|v| v.as_u64())
                    .filter(|&t| t <= 2)
                    .map(|t| (t as u8) + 1);
                // Chaldea enemyTarget is right-to-left 0..2; on-screen left-to-right is 3 - raw (1..=3)
                let enemy_target = obj
                    .get("options")
                    .and_then(|o| o.get("enemyTarget"))
                    .and_then(|v| v.as_u64())
                    .filter(|&t| t <= 2)
                    .map(|t| 3 - (t as u8));
                let choice_meta = halcyon_step_choices
                    .and_then(|m| m.get(&act_idx.to_string()))
                    .and_then(|v| v.as_object());
                let np_type_choice = choice_meta
                    .and_then(|m| m.get("np_type_choice"))
                    .and_then(|v| v.as_u64())
                    .filter(|&n| (1..=3).contains(&n))
                    .map(|n| n as u8);
                let skill_choice = choice_meta
                    .and_then(|m| m.get("skill_choice"))
                    .and_then(|v| v.as_u64())
                    .filter(|&n| (1..=3).contains(&n))
                    .map(|n| n as u8);
                if let Some(svt_idx) = obj.get("svt").and_then(|v| v.as_u64()) {
                    if svt_idx <= 2 && skill_idx <= 2 {
                        cur_steps.push(FgoPlanStep::ServantSkill {
                            slot: (svt_idx as u8) + 1,
                            skill: skill_idx + 1,
                            target,
                            enemy_target,
                            np_type_choice,
                            skill_choice,
                        });
                    }
                } else if skill_idx == 2 && is_plugsuit && swap_ptr < swaps.len() {
                    let (front_slot, back_slot) = swaps[swap_ptr];
                    swap_ptr += 1;
                    cur_steps.push(FgoPlanStep::OrderChange {
                        front_slot,
                        back_slot,
                    });
                } else if skill_idx <= 2 {
                    cur_steps.push(FgoPlanStep::MasterSkill {
                        skill: skill_idx + 1,
                        target,
                        enemy_target,
                    });
                }
            } else if kind == "attack" {
                let mut np_slots = Vec::new();
                let turn_enemy_target = obj
                    .get("options")
                    .and_then(|o| o.get("enemyTarget"))
                    .and_then(|v| v.as_u64())
                    .filter(|&t| t <= 2)
                    .map(|t| 3 - (t as u8));
                if let Some(attacks) = obj.get("attacks").and_then(|v| v.as_array()) {
                    for card in attacks {
                        if card.get("isTD").and_then(|v| v.as_bool()) == Some(true) {
                            if let Some(svt) = card.get("svt").and_then(|v| v.as_u64()) {
                                if svt <= 2 {
                                    np_slots.push((svt as u8) + 1);
                                }
                            }
                        }
                    }
                }
                turns.push(FgoPlanTurn {
                    steps: std::mem::take(&mut cur_steps),
                    np_slots,
                    enemy_target: turn_enemy_target,
                });
            }
        }
    }
    if !cur_steps.is_empty() {
        turns.push(FgoPlanTurn {
            steps: cur_steps,
            np_slots: Vec::new(),
            enemy_target: None,
        });
    }
    if turns.is_empty() {
        turns = vec![
            FgoPlanTurn { steps: Vec::new(), np_slots: Vec::new(), enemy_target: None },
            FgoPlanTurn { steps: Vec::new(), np_slots: Vec::new(), enemy_target: None },
            FgoPlanTurn { steps: Vec::new(), np_slots: Vec::new(), enemy_target: None },
        ];
    }

    let adv = raw.get("maaAdvancedStrategy").and_then(|v| v.as_object());
    let card_strategy = adv
        .and_then(|a| a.get("preset"))
        .and_then(|v| v.as_str())
        .unwrap_or("balanced")
        .to_string();
    let fill_priority = adv
        .and_then(|a| a.get("fillPriority"))
        .and_then(|v| v.as_str())
        .unwrap_or("chain")
        .to_string();
    let preferred_dps_slot = adv
        .and_then(|a| a.get("nativeStrategyOverrides"))
        .and_then(|o| o.get("preferred_slots"))
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .and_then(|v| v.as_u64())
        .filter(|&n| (1..=3).contains(&n))
        .map(|n| n.to_string())
        .unwrap_or_else(|| "auto".to_string());
    let auto_servant_skills = adv
        .and_then(|a| a.get("autoServantSkills"))
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let max_turns = adv
        .and_then(|a| a.get("maxTurns"))
        .and_then(|v| v.as_u64())
        .map(|n| n as u32)
        .unwrap_or(40);

    FgoBattlePlan {
        file_name: file_name.to_string(),
        name,
        mystic_code_id,
        slots,
        turns,
        card_strategy,
        fill_priority,
        preferred_dps_slot,
        auto_servant_skills,
        max_turns,
    }
}

pub fn list_fgo_battle_plans_sync() -> Result<Vec<FgoBattlePlanSummary>, String> {
    let dir = resolve_maafgo_battle_dir();
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    let entries = fs::read_dir(&dir)
        .map_err(|e| format!("Failed to read MaaFgo Battle folder: {e}"))?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()).map(|s| s.eq_ignore_ascii_case("json")) != Some(true) {
            continue;
        }
        let Some(fname) = path.file_name().and_then(|n| n.to_str()).map(|s| s.to_string()) else {
            continue;
        };
        let Ok(raw_str) = fs::read_to_string(&path) else {
            continue;
        };
        let Ok(val) = serde_json::from_str::<Value>(&raw_str) else {
            continue;
        };
        let plan = parse_chaldea_plan_json(&fname, &val);
        let skills = plan.turns.iter().map(|t| t.steps.len()).sum();
        let noble_phantasms = plan.turns.iter().map(|t| t.np_slots.len()).sum();
        out.push(FgoBattlePlanSummary {
            file_name: plan.file_name,
            name: plan.name,
            turns: plan.turns.len(),
            skills,
            noble_phantasms,
            card_strategy: plan.card_strategy,
            mystic_code_id: plan.mystic_code_id,
        });
    }
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(out)
}

pub fn load_fgo_battle_plan_sync(file_name: String) -> Result<FgoBattlePlan, String> {
    let safe = sanitize_battle_plan_filename(&file_name, "plan")?;
    let path = resolve_maafgo_battle_dir().join(&safe);
    let raw_str = fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read battle plan {safe}: {e}"))?;
    let val: Value = serde_json::from_str(&raw_str)
        .map_err(|e| format!("Invalid JSON in battle plan {safe}: {e}"))?;
    Ok(parse_chaldea_plan_json(&safe, &val))
}

pub fn save_fgo_battle_plan_sync(plan: FgoBattlePlan) -> Result<FgoBattlePlanSummary, String> {
    let dir = resolve_maafgo_battle_dir();
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to create MaaFgo Battle folder: {e}"))?;
    let safe_file = sanitize_battle_plan_filename(&plan.file_name, &plan.name)?;

    let mut on_field: Vec<Value> = Vec::with_capacity(3);
    let mut backup: Vec<Value> = Vec::with_capacity(3);
    let mut halcyon_slots: Vec<Value> = Vec::with_capacity(6);

    for idx in 0..6 {
        let slot_opt = plan.slots.get(idx).and_then(|o| o.as_ref());
        let member_val = if let Some(sl) = slot_opt {
            if sl.svt_id.is_some() || sl.support {
                let mut m = serde_json::Map::new();
                if let Some(id) = sl.svt_id {
                    m.insert("svtId".to_string(), json!(id));
                }
                m.insert(
                    "supportType".to_string(),
                    json!(if sl.support { "friend" } else { "none" }),
                );
                m.insert("skillLvs".to_string(), json!([10, 10, 10]));
                m.insert("appendLvs".to_string(), json!([0, 0, 0, 0, 0]));
                Value::Object(m)
            } else {
                Value::Null
            }
        } else {
            Value::Null
        };

        if idx < 3 {
            on_field.push(member_val);
        } else {
            backup.push(member_val);
        }

        halcyon_slots.push(match slot_opt {
            Some(sl) => json!({
                "svt_id": sl.svt_id,
                "name": sl.name,
                "face_url": sl.face_url,
                "support": sl.support,
            }),
            None => Value::Null,
        });
    }

    let mut actions: Vec<Value> = Vec::new();
    let mut swaps: Vec<Value> = Vec::new();
    let mut td_type_changes: Vec<Value> = Vec::new();
    let mut skill_act_selections: Vec<Value> = Vec::new();
    let mut halcyon_step_choices = serde_json::Map::new();
    let mut total_skills = 0usize;
    let mut total_nps = 0usize;

    for turn in &plan.turns {
        for step in &turn.steps {
            total_skills += 1;
            match step {
                FgoPlanStep::ServantSkill {
                    slot,
                    skill,
                    target,
                    enemy_target,
                    np_type_choice,
                    skill_choice,
                } => {
                    let s_idx = slot.clamp(&1, &3) - 1;
                    let sk_idx = skill.clamp(&1, &3) - 1;
                    let mut act = json!({
                        "type": "skill",
                        "svt": s_idx,
                        "skill": sk_idx,
                    });
                    let mut opts = serde_json::Map::new();
                    if let Some(t) = target {
                        if (1..=3).contains(t) {
                            opts.insert("playerTarget".to_string(), json!(t - 1));
                        }
                    }
                    if let Some(e) = enemy_target {
                        if (1..=3).contains(e) {
                            opts.insert("enemyTarget".to_string(), json!(3 - e));
                        }
                    }
                    if !opts.is_empty() {
                        act["options"] = Value::Object(opts);
                    }
                    let act_idx = actions.len();
                    let mut choice_meta = serde_json::Map::new();
                    if let Some(np_c) = np_type_choice {
                        if (1..=3).contains(np_c) {
                            td_type_changes.push(json!(np_c));
                            choice_meta.insert("np_type_choice".to_string(), json!(np_c));
                        }
                    }
                    if let Some(sk_c) = skill_choice {
                        if (1..=3).contains(sk_c) {
                            // Chaldea skillActSelectSelections is 0-based (0..=2)
                            skill_act_selections.push(json!(sk_c - 1));
                            choice_meta.insert("skill_choice".to_string(), json!(sk_c));
                        }
                    }
                    if !choice_meta.is_empty() {
                        halcyon_step_choices
                            .insert(act_idx.to_string(), Value::Object(choice_meta));
                    }
                    actions.push(act);
                }
                FgoPlanStep::MasterSkill { skill, target, enemy_target } => {
                    let sk_idx = skill.clamp(&1, &3) - 1;
                    let mut act = json!({
                        "type": "skill",
                        "skill": sk_idx,
                    });
                    let mut opts = serde_json::Map::new();
                    if let Some(t) = target {
                        if (1..=3).contains(t) {
                            opts.insert("playerTarget".to_string(), json!(t - 1));
                        }
                    }
                    if let Some(e) = enemy_target {
                        if (1..=3).contains(e) {
                            opts.insert("enemyTarget".to_string(), json!(3 - e));
                        }
                    }
                    if !opts.is_empty() {
                        act["options"] = Value::Object(opts);
                    }
                    actions.push(act);
                }
                FgoPlanStep::OrderChange { front_slot, back_slot } => {
                    let f_idx = front_slot.clamp(&1, &3) - 1;
                    let b_idx = back_slot.clamp(&1, &3) - 1;
                    swaps.push(json!([f_idx, b_idx]));
                    actions.push(json!({
                        "type": "skill",
                        "skill": 2,
                    }));
                }
            }
        }

        let mut attacks: Vec<Value> = Vec::new();
        for &np_slot in turn.np_slots.iter().take(3) {
            if (1..=3).contains(&np_slot) {
                total_nps += 1;
                attacks.push(json!({
                    "svt": np_slot - 1,
                    "card": -1,
                    "isTD": true,
                }));
            }
        }
        while attacks.len() < 3 {
            attacks.push(json!({ "isAuto": true }));
        }
        let mut atk_act = json!({
            "type": "attack",
            "attacks": attacks,
        });
        if let Some(e) = turn.enemy_target {
            if (1..=3).contains(&e) {
                atk_act["options"] = json!({ "enemyTarget": 3 - e });
            }
        }
        actions.push(atk_act);
    }

    let mut native_overrides = serde_json::Map::new();
    if let Ok(slot_num) = plan.preferred_dps_slot.parse::<u8>() {
        if (1..=3).contains(&slot_num) {
            native_overrides.insert("preferred_slots".to_string(), json!([slot_num]));
        }
    }

    let mut doc = json!({
        "team": {
            "name": plan.name.trim(),
            "onFieldSvts": on_field,
            "backupSvts": backup,
            "mysticCode": {
                "mysticCodeId": plan.mystic_code_id,
                "level": 10
            }
        },
        "actions": actions,
        "maaAdvancedStrategy": {
            "preset": plan.card_strategy,
            "fillPriority": plan.fill_priority,
            "preferredAttacker": "",
            "openingHand": {
                "enabled": false,
                "servantId": null,
                "servantSlot": null,
                "requiredColors": ["B", "Q"],
                "maxWaitTurns": 2
            },
            "nativeStrategyOverrides": Value::Object(native_overrides),
            "autoServantSkills": plan.auto_servant_skills,
            "maxTurns": plan.max_turns.clamp(1, 100)
        },
        "_halcyonSlots": halcyon_slots
    });

    if !halcyon_step_choices.is_empty() {
        doc["_halcyonStepChoices"] = Value::Object(halcyon_step_choices);
    }

    let mut delegate_obj = serde_json::Map::new();
    if !swaps.is_empty() {
        delegate_obj.insert("replaceMemberIndexes".to_string(), Value::Array(swaps));
    }
    if !td_type_changes.is_empty() {
        delegate_obj.insert("tdTypeChanges".to_string(), Value::Array(td_type_changes));
    }
    if !skill_act_selections.is_empty() {
        delegate_obj.insert(
            "skillActSelectSelections".to_string(),
            Value::Array(skill_act_selections),
        );
    }
    if !delegate_obj.is_empty() {
        doc["delegate"] = Value::Object(delegate_obj);
    }

    let path = dir.join(&safe_file);
    let out = serde_json::to_string_pretty(&doc)
        .map_err(|e| format!("Failed to serialize battle plan: {e}"))?;
    crate::http_client::atomic_write(&path, out.as_bytes())
        .map_err(|e| format!("Failed to write battle plan {safe_file}: {e}"))?;

    Ok(FgoBattlePlanSummary {
        file_name: safe_file,
        name: plan.name.trim().to_string(),
        turns: plan.turns.len(),
        skills: total_skills,
        noble_phantasms: total_nps,
        card_strategy: plan.card_strategy,
        mystic_code_id: plan.mystic_code_id,
    })
}

pub fn delete_fgo_battle_plan_sync(file_name: String) -> Result<(), String> {
    let safe = sanitize_battle_plan_filename(&file_name, "plan")?;
    let path = resolve_maafgo_battle_dir().join(&safe);
    if path.exists() {
        fs::remove_file(&path)
            .map_err(|e| format!("Failed to delete battle plan {safe}: {e}"))?;
    }
    Ok(())
}

pub fn get_bot_config_sync(game: &str) -> Result<Value, String> {
    match game {
        "GenshinImpact" => read_bettergi_sync(),
        "StarRail" => read_march7th_sync(),
        "ZenlessZoneZero" => read_onedragon_sync(),
        "Endfield" => read_maaend_sync(),
        "Arknights" => read_maa_sync(),
        "Nikke" => read_nkas_sync(),
        "FateGrandOrder" => read_maafgo_sync(),
        _ => Err(format!("Unsupported game: {game}")),
    }
}

pub fn save_bot_config_sync(game: &str, settings: Value) -> Result<(), String> {
    match game {
        "GenshinImpact" => save_bettergi_sync(settings),
        "StarRail" => save_march7th_sync(settings),
        "ZenlessZoneZero" => save_onedragon_sync(settings),
        "Endfield" => save_maaend_sync(settings),
        "Arknights" => save_maa_sync(settings),
        "Nikke" => save_nkas_sync(settings),
        "FateGrandOrder" => save_maafgo_sync(settings),
        _ => Err(format!("Unsupported game: {game}")),
    }
}

/* ===========================
   HALCYON ELEVATED AUTOSTART
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct AutostartStatus {
    pub enabled: bool,
    pub task_name: String,
    pub exe_path: String,
    pub state: String,
}

const HKCU_RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
const HKCU_RUN_VALUE: &str = "Halcyon";

pub(crate) fn xml_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            _ => out.push(ch),
        }
    }
    out
}

pub(crate) fn schtasks_query_xml(task_name: &str) -> Option<String> {
    if let Ok(xml) = crate::win32_native::query_scheduled_task_xml_com(task_name) {
        return xml;
    }
    let out = hidden_cmd("schtasks.exe")
        .args(["/Query", "/TN", task_name, "/XML"])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout).to_string();
    if text.trim().is_empty() {
        None
    } else {
        Some(text)
    }
}

pub(crate) fn schtasks_task_exists(task_name: &str) -> bool {
    if let Ok(opt) = crate::win32_native::query_scheduled_task_xml_com(task_name) {
        return opt.is_some();
    }
    hidden_cmd("schtasks.exe")
        .args(["/Query", "/TN", task_name])
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

pub(crate) fn schtasks_delete_task(task_name: &str) -> Result<(), String> {
    let out = hidden_cmd("schtasks.exe")
        .args(["/Delete", "/TN", task_name, "/F"])
        .output()
        .map_err(|e| format!("Failed to invoke schtasks.exe: {e}"))?;
    if out.status.success() {
        return Ok(());
    }
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
    let lower = stderr.to_ascii_lowercase();
    if lower.contains("cannot find the file") || lower.contains("does not exist") {
        return Ok(());
    }
    Err(stderr)
}

pub(crate) fn schtasks_create_from_xml(task_name: &str, xml: &str) -> Result<(), String> {
    let tmp_path = std::env::temp_dir().join(format!(
        "halcyon_task_{}_{}.xml",
        task_name,
        std::process::id()
    ));
    let mut bytes = Vec::with_capacity(2 + xml.len() * 2);
    bytes.extend_from_slice(&[0xFF, 0xFE]); // UTF-16LE BOM expected by schtasks /XML
    for u in xml.encode_utf16() {
        bytes.extend_from_slice(&u.to_le_bytes());
    }
    fs::write(&tmp_path, bytes)
        .map_err(|e| format!("Failed to write temporary task XML: {e}"))?;

    let tmp_str = tmp_path.to_string_lossy().to_string();
    let out = hidden_cmd("schtasks.exe")
        .args(["/Create", "/TN", task_name, "/XML", &tmp_str, "/F"])
        .output();

    let _ = fs::remove_file(&tmp_path);

    let out = out.map_err(|e| format!("Failed to invoke schtasks.exe: {e}"))?;
    if out.status.success() {
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        Err(if stderr.is_empty() {
            "schtasks.exe failed to register task.".to_string()
        } else {
            stderr
        })
    }
}

pub(crate) fn is_task_xml_enabled(xml: &str) -> bool {
    // Check <Settings> ... <Enabled>false</Enabled> (locale-independent)
    if let Some(settings_idx) = xml.find("<Settings") {
        let settings_slice = &xml[settings_idx..];
        let end_idx = settings_slice
            .find("</Settings>")
            .unwrap_or(settings_slice.len());
        let block = &settings_slice[..end_idx];
        if block.contains("<Enabled>false</Enabled>") || block.contains("<Enabled>False</Enabled>") {
            return false;
        }
    }
    true
}

fn read_hkcu_run_autostart() -> bool {
    hidden_cmd("reg.exe")
        .args(["query", HKCU_RUN_KEY, "/v", HKCU_RUN_VALUE])
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

fn write_hkcu_run_autostart(exe: &str) -> Result<(), String> {
    let value = format!("\"{exe}\" --minimized");
    let out = hidden_cmd("reg.exe")
        .args([
            "add",
            HKCU_RUN_KEY,
            "/v",
            HKCU_RUN_VALUE,
            "/t",
            "REG_SZ",
            "/d",
            &value,
            "/f",
        ])
        .output()
        .map_err(|e| format!("Failed to update Windows startup registry: {e}"))?;
    if out.status.success() {
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        Err(if stderr.is_empty() {
            "Failed to register Windows startup entry.".to_string()
        } else {
            stderr
        })
    }
}

fn delete_hkcu_run_autostart() {
    let _ = hidden_cmd("reg.exe")
        .args(["delete", HKCU_RUN_KEY, "/v", HKCU_RUN_VALUE, "/f"])
        .output();
}

fn build_autostart_task_xml(exe: &str, elevated: bool) -> String {
    let exe_xml = xml_escape(exe);
    let run_level = if elevated {
        "HighestAvailable"
    } else {
        "LeastPrivilege"
    };
    format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Launches Halcyon at Windows sign-in.</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
    </LogonTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>{run_level}</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>false</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>{exe_xml}</Command>
      <Arguments>--minimized</Arguments>
    </Exec>
  </Actions>
</Task>"#
    )
}

pub fn get_autostart_sync() -> AutostartStatus {
    let exe = crate::installer::preferred_halcyon_exe()
        .to_string_lossy()
        .to_string();

    // Fast native path (~20ms): check scheduled task via schtasks.exe /XML first
    if let Some(xml) = schtasks_query_xml(AUTOSTART_TASK_NAME) {
        let enabled = is_task_xml_enabled(&xml);
        return AutostartStatus {
            enabled,
            task_name: AUTOSTART_TASK_NAME.to_string(),
            exe_path: exe,
            state: if enabled { "Ready" } else { "Disabled" }.to_string(),
        };
    }

    // Fallback native path (~12ms): check per-user HKCU\...\Run entry
    if read_hkcu_run_autostart() {
        return AutostartStatus {
            enabled: true,
            task_name: AUTOSTART_TASK_NAME.to_string(),
            exe_path: exe,
            state: "Ready".to_string(),
        };
    }

    AutostartStatus {
        enabled: false,
        task_name: AUTOSTART_TASK_NAME.to_string(),
        exe_path: exe,
        state: "Disabled".to_string(),
    }
}

/// Bytes for a `.ps1` file that Windows PowerShell 5.1 decodes as UTF-8.
///
/// Without a BOM, 5.1 reads scripts in the ANSI code page, where UTF-8 continuation
/// bytes 0x91/0x92/0x82 decode as ‘ ’ ‚ — quote delimiters — so non-ASCII text inside a
/// correctly escaped literal could still break out of it.
/// The `-Command` text that runs the .ps1 at `script_path` elevated and returns its exit code.
/// Start-Process joins -ArgumentList with spaces and no quoting, so the script path is
/// wrapped in double quotes (a profile folder may contain spaces) inside a PowerShell
/// literal (it may also contain quote characters such as ’).
fn elevated_file_launch_command(script_path: &Path) -> String {
    let file_arg =
        crate::runner::ps_single_quoted(&format!("\"{}\"", script_path.to_string_lossy()));
    format!(
        r#"$ErrorActionPreference = 'Stop'
$p = Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', {file_arg})
exit $p.ExitCode
"#
    )
}

pub(crate) fn ps1_file_bytes(script: &str) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(script.len() + 3);
    bytes.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
    bytes.extend_from_slice(script.as_bytes());
    bytes
}

pub fn run_elevated_powershell(
    script: &str,
    tmp_prefix: &str,
    cancel_msg: &str,
) -> Result<(), String> {
    // 1. Check elevation via Win32 token query first (~0.01ms) so non-elevated processes
    //    never waste ~1.5-2.5s spawning a doomed non-elevated powershell.exe.
    if crate::installer::is_current_process_elevated() {
        let out = hidden_cmd("powershell.exe")
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script])
            .output()
            .map_err(|e| format!("Failed to update Windows Task Scheduler: {e}"))?;

        if out.status.success() {
            return Ok(());
        }

        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let first_line = stderr
            .lines()
            .next()
            .unwrap_or("Failed to update Windows Task Scheduler.")
            .trim();
        return Err(first_line.to_string());
    }

    // 2. Not elevated -> go straight to temp script + one-time UAC elevation
    let tmp_path = std::env::temp_dir().join(format!("{tmp_prefix}_{}.ps1", std::process::id()));
    fs::write(&tmp_path, ps1_file_bytes(script))
        .map_err(|e| format!("Failed to prepare elevated script: {e}"))?;

    let elevate_cmd = elevated_file_launch_command(&tmp_path);

    let elev_out = hidden_cmd("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &elevate_cmd])
        .output();

    let _ = fs::remove_file(&tmp_path);

    let elev_out = elev_out
        .map_err(|e| format!("Failed to request administrator permission: {e}"))?;

    if !elev_out.status.success() {
        let elev_err = String::from_utf8_lossy(&elev_out.stderr).trim().to_string();
        if elev_err.contains("canceled by the user") || elev_err.contains("cancelled by the user") {
            return Err(cancel_msg.to_string());
        }
        return Err(
            "Could not update Windows Task Scheduler. Try running Halcyon as administrator."
                .to_string(),
        );
    }

    Ok(())
}

pub fn set_autostart_sync(enabled: bool) -> Result<AutostartStatus, String> {
    let exe = crate::installer::preferred_halcyon_exe()
        .to_string_lossy()
        .to_string();

    if !enabled {
        // Always clear per-user HKCU Run key first (~12ms, no UAC)
        delete_hkcu_run_autostart();

        // Fast no-op when scheduled task does not exist (~20ms)
        if !schtasks_task_exists(AUTOSTART_TASK_NAME) {
            return Ok(AutostartStatus {
                enabled: false,
                task_name: AUTOSTART_TASK_NAME.to_string(),
                exe_path: exe,
                state: "Disabled".to_string(),
            });
        }

        // Try direct native schtasks delete first (~20ms)
        if schtasks_delete_task(AUTOSTART_TASK_NAME).is_ok() {
            return Ok(AutostartStatus {
                enabled: false,
                task_name: AUTOSTART_TASK_NAME.to_string(),
                exe_path: exe,
                state: "Disabled".to_string(),
            });
        }

        // Admin-owned task while non-elevated -> request one-time UAC removal
        let script = format!(
            r#"$ErrorActionPreference = 'Stop'
$t = Get-ScheduledTask -TaskName '{AUTOSTART_TASK_NAME}' -ErrorAction SilentlyContinue
if ($t) {{
    Unregister-ScheduledTask -TaskName '{AUTOSTART_TASK_NAME}' -Confirm:$false
}}
"#
        );
        run_elevated_powershell(
            &script,
            "halcyon_autostart",
            "Administrator approval was cancelled. Approve the UAC prompt to change elevated autostart.",
        )?;
        return Ok(get_autostart_sync());
    }

    // Enabling autostart:
    if crate::installer::is_current_process_elevated() {
        // Running elevated: register highest-privilege logon task natively (~30ms, no PowerShell)
        delete_hkcu_run_autostart();
        let xml = build_autostart_task_xml(&exe, true);
        if schtasks_create_from_xml(AUTOSTART_TASK_NAME, &xml).is_ok() {
            return Ok(AutostartStatus {
                enabled: true,
                task_name: AUTOSTART_TASK_NAME.to_string(),
                exe_path: exe,
                state: "Ready".to_string(),
            });
        }
        // Fallback to elevated PowerShell if XML import ever fails
        let exe_lit = crate::runner::ps_single_quoted(&exe);
        let script = format!(
            r#"$ErrorActionPreference = 'Stop'
$user = "$env:USERDOMAIN\$env:USERNAME"
$action = New-ScheduledTaskAction -Execute {exe_lit} -Argument '--minimized'
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Days 0)
Register-ScheduledTask -TaskName '{AUTOSTART_TASK_NAME}' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force -Description 'Launches Halcyon elevated at Windows sign-in.' | Out-Null
"#
        );
        run_elevated_powershell(
            &script,
            "halcyon_autostart",
            "Administrator approval was cancelled. Approve the UAC prompt to change elevated autostart.",
        )?;
        return Ok(get_autostart_sync());
    }

    // Non-elevated process: if an enabled HalcyonAutostart task already exists, keep it
    if let Some(xml) = schtasks_query_xml(AUTOSTART_TASK_NAME) {
        if is_task_xml_enabled(&xml) {
            return Ok(AutostartStatus {
                enabled: true,
                task_name: AUTOSTART_TASK_NAME.to_string(),
                exe_path: exe,
                state: "Ready".to_string(),
            });
        }
    }

    // Fast native per-user startup entry via HKCU\...\Run (~15ms, zero UAC)
    write_hkcu_run_autostart(&exe)?;
    Ok(AutostartStatus {
        enabled: true,
        task_name: AUTOSTART_TASK_NAME.to_string(),
        exe_path: exe,
        state: "Ready".to_string(),
    })
}

#[cfg(all(test, windows))]
mod elevated_launch_tests {
    use super::*;

    /// Runs the production launch line with only `-Verb RunAs` removed (no UAC prompt in
    /// tests) against a script in a folder whose name has a space and a smart quote, and
    /// checks the script really ran from a BOM-prefixed file and its exit code came back.
    #[test]
    fn script_path_with_space_and_smart_quote_launches() {
        let dir = std::env::temp_dir().join(format!(
            "halcyon elev \u{2019}q {}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).unwrap();
        let script_path = dir.join("task \u{2019}.ps1");
        let marker = dir.join("marker \u{2019}.txt");
        let script = format!(
            "Set-Content -LiteralPath {} -Value 'ran \u{0451}' -Encoding UTF8\nexit 7\n",
            crate::runner::ps_single_quoted(&marker.to_string_lossy())
        );
        fs::write(&script_path, ps1_file_bytes(&script)).unwrap();

        let cmd = elevated_file_launch_command(&script_path);
        assert!(cmd.contains(" -Verb RunAs "), "production line changed: {cmd}");
        let cmd = cmd.replace(" -Verb RunAs", "");
        let out = hidden_cmd("powershell.exe")
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &cmd])
            .output()
            .unwrap();

        let written = fs::read_to_string(&marker).unwrap_or_default();
        let _ = fs::remove_dir_all(&dir);
        assert_eq!(
            out.status.code(),
            Some(7),
            "stderr: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        assert_eq!(written.trim_start_matches('\u{feff}').trim(), "ran \u{0451}");
    }
}

#[cfg(test)]
mod yaml_tests {
    use super::*;

    fn assert_pure_crlf(text: &str) {
        assert_eq!(text.matches('\n').count(), text.matches("\r\n").count(), "mixed endings: {text:?}");
        assert!(text.ends_with("\r\n"), "{text:?}");
    }

    #[test]
    fn comment_split_respects_quoted_and_plain_scalars() {
        assert_eq!(split_yaml_value_and_comment(" 实战模拟室 # weekly"), ("实战模拟室", "# weekly"));
        assert_eq!(split_yaml_value_and_comment(" 'a # b' # c"), ("'a # b'", "# c"));
        assert_eq!(split_yaml_value_and_comment(" \"a # \\\" b\" # c"), ("\"a # \\\" b\"", "# c"));
        assert_eq!(split_yaml_value_and_comment(" 'it''s # x'"), ("'it''s # x'", ""));
        // A quote inside a plain scalar does not hide the comment after it.
        assert_eq!(split_yaml_value_and_comment(" Rock'n roll # x"), ("Rock'n roll", "# x"));
        assert_eq!(split_yaml_value_and_comment(" a#b"), ("a#b", ""));
        assert_eq!(yaml_scalar_value(" 'it''s: here' # c"), "it's: here");
    }

    #[test]
    fn written_scalars_read_back_unchanged() {
        for v in ["plain", "a # b", "#lead", "it's", "'quoted'", r"C:\Games\Zenless", "x: y", "it's: # all"] {
            for quote in [false, true] {
                let line = format!("k: {}", format_yaml_scalar(v, quote));
                assert_eq!(parse_yaml_top_level(&line).get("k").map(String::as_str), Some(v), "{line}");
            }
        }
    }

    #[test]
    fn group_apps_ignore_inline_comments() {
        let yml = "app_list:\n  - app_id: email # mail\n    enabled: true # on\n  - app_id: 'coffee'\n    enabled: false\n";
        let apps = parse_onedragon_group_apps(yml);
        assert_eq!(apps.len(), 2);
        assert_eq!((apps[0].app_id.as_str(), apps[0].enabled), ("email", true));
        assert_eq!((apps[1].app_id.as_str(), apps[1].enabled), ("coffee", false));
        let crlf = render_onedragon_group_apps(&apps, "\r\n");
        assert_pure_crlf(&crlf);
        let back = parse_onedragon_group_apps(&crlf);
        assert_eq!(back.iter().map(|a| (a.app_id.clone(), a.enabled)).collect::<Vec<_>>(),
                   vec![("email".to_string(), true), ("coffee".to_string(), false)]);
    }

    #[test]
    fn first_plan_update_preserves_crlf_on_every_exit() {
        let main = "loop: true\r\nplan_list:\r\n- tab_name: 训练\r\n  category_name: 实战模拟室 # weekly\r\n  mission_type_name: 基础材料\r\n  run_times: 3\r\n- tab_name: 训练\r\n  mission_name: second\r\n";
        let no_list = "loop: true\r\nrestore_charge: 不使用\r\n";
        let empty_list = "loop: true\r\nplan_list: []\r\nhistory_list: []\r\n";
        for doc in [main, no_list, empty_list] {
            let out = update_onedragon_first_plan(doc, "定期清剿", "a: b", "x # y");
            assert_pure_crlf(&out);
            assert_eq!(
                parse_onedragon_first_plan(&out),
                ("定期清剿".to_string(), "a: b".to_string(), "x # y".to_string()),
                "{out}"
            );
            assert_eq!(parse_yaml_top_level(&out).get("loop").map(String::as_str), Some("true"));
        }
        let out = update_onedragon_first_plan(main, "定期清剿", "", "");
        assert!(out.contains("category_name: 定期清剿 # weekly\r\n"), "comment kept: {out}");
        assert!(out.contains("  run_times: 0\r\n"), "stage change resets run_times: {out}");
        assert!(out.contains("mission_name: second"), "second item kept: {out}");
        // LF stays LF.
        let lf = update_onedragon_first_plan(&main.replace("\r\n", "\n"), "定期清剿", "", "");
        assert!(!lf.contains('\r'));
    }

    #[test]
    fn bettergi_one_dragon_roundtrip_preserves_unknown_keys() {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_bgi_od_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        let user_dir = dir.join("User");
        let od_dir = user_dir.join("OneDragon");
        fs::create_dir_all(&od_dir).unwrap();

        fs::write(
            user_dir.join("config.json"),
            r#"{
              "autoDomainConfig": { "domainName": "OldDomain", "partyName": "" },
              "selectedOneDragonFlowConfigName": "默认配置"
            }"#,
        )
        .unwrap();

        fs::write(
            od_dir.join("默认配置.json"),
            r#"{
              "TaskEnabledList": { "t1": true, "t2": false },
              "TaskOrder": ["t1", "t2"],
              "TaskDefinitions": { "t1": "领取邮件", "t2": "自动秘境" },
              "Name": "默认配置",
              "CraftingBenchCountry": "璃月",
              "DomainName": "山风的荆冕",
              "CompletionAction": "无"
            }"#,
        )
        .unwrap();

        let read = read_bettergi_from_user_dir(&user_dir).unwrap();
        let mut settings: BetterGiSettings =
            serde_json::from_value(read["settings"].clone()).unwrap();
        assert_eq!(settings.one_dragon_profile, "默认配置");
        assert_eq!(settings.domain_name, "山风的荆冕");
        assert_eq!(settings.one_dragon_completion_action, "无");
        assert_eq!(settings.one_dragon_tasks.len(), 2);
        assert!(settings.one_dragon_tasks[0].enabled);
        assert!(!settings.one_dragon_tasks[1].enabled);

        settings.one_dragon_tasks[1].enabled = true;
        settings.one_dragon_completion_action = "关闭游戏和软件".to_string();
        settings.domain_name = "芬德尼尔之顶".to_string();
        save_bettergi_to_user_dir(&user_dir, serde_json::to_value(&settings).unwrap()).unwrap();

        let saved_od: Value =
            serde_json::from_str(&fs::read_to_string(od_dir.join("默认配置.json")).unwrap())
                .unwrap();
        assert_eq!(saved_od["CraftingBenchCountry"], "璃月");
        assert_eq!(saved_od["DomainName"], "芬德尼尔之顶");
        assert_eq!(saved_od["CompletionAction"], "关闭游戏和软件");
        assert_eq!(saved_od["TaskEnabledList"]["t2"], true);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn bettergi_one_dragon_defaults_seed_only_when_missing() {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_bgi_od_seed_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        assert!(ensure_bettergi_one_dragon_defaults(&dir).unwrap());
        let profile_path = dir.join("User").join("OneDragon").join("默认配置.json");
        assert!(profile_path.exists());
        let seeded: Value =
            serde_json::from_str(&fs::read_to_string(&profile_path).unwrap()).unwrap();
        assert_eq!(seeded["CompletionAction"], "关闭游戏和软件");
        assert_eq!(seeded["TaskOrder"].as_array().unwrap().len(), 4);

        // Second call must not overwrite an existing profile.
        assert!(!ensure_bettergi_one_dragon_defaults(&dir).unwrap());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn bettergi_runtime_config_seeds_fresh_and_preserves_existing_user_choices() {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_bgi_rt_seed_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        let bgi_root = dir.join("BetterGI");
        fs::create_dir_all(&bgi_root).unwrap();
        let fake_exe = dir.join("GenshinImpact.exe");
        fs::write(&fake_exe, b"stub").unwrap();
        let exe_str = fake_exe.to_string_lossy().to_string();

        // 1. Fresh install: seeds User/config.json + User/OneDragon/默认配置.json
        assert!(ensure_bettergi_runtime_config_at(&bgi_root, Some(&exe_str)).unwrap());
        let cfg_path = bgi_root.join("User").join("config.json");
        let seeded: Value =
            serde_json::from_str(&fs::read_to_string(&cfg_path).unwrap()).unwrap();
        assert_eq!(seeded["genshinStartConfig"]["installPath"], exe_str);
        assert_eq!(seeded["genshinStartConfig"]["linkedStartEnabled"], true);
        assert_eq!(seeded["genshinStartConfig"]["autoEnterGameEnabled"], true);
        assert_eq!(seeded["genshinStartConfig"]["autoDisableGenshinHdrEnabled"], true);
        assert_eq!(seeded["autoFixWin11BitBlt"], true);
        assert_eq!(seeded["selectedOneDragonFlowConfigName"], "默认配置");
        assert!(bgi_root
            .join("User")
            .join("OneDragon")
            .join("默认配置.json")
            .is_file());

        // Second call is an idempotent no-op.
        assert!(!ensure_bettergi_runtime_config_at(&bgi_root, Some(&exe_str)).unwrap());

        // 2. Existing config with explicit user choices (linkedStartEnabled=false, custom valid exe):
        //    MUST NOT overwrite linkedStartEnabled or valid installPath or other flags.
        let custom_exe = dir.join("CustomGenshin.exe");
        fs::write(&custom_exe, b"stub2").unwrap();
        let custom_str = custom_exe.to_string_lossy().to_string();
        fs::write(
            &cfg_path,
            serde_json::to_string_pretty(&json!({
                "genshinStartConfig": {
                    "installPath": custom_str,
                    "linkedStartEnabled": false,
                    "autoEnterGameEnabled": false
                },
                "autoFixWin11BitBlt": false,
                "customUserKey": "keep-me"
            }))
            .unwrap(),
        )
        .unwrap();
        assert!(!ensure_bettergi_runtime_config_at(&bgi_root, Some(&exe_str)).unwrap());
        let preserved: Value =
            serde_json::from_str(&fs::read_to_string(&cfg_path).unwrap()).unwrap();
        assert_eq!(preserved["genshinStartConfig"]["installPath"], custom_str);
        assert_eq!(preserved["genshinStartConfig"]["linkedStartEnabled"], false);
        assert_eq!(preserved["genshinStartConfig"]["autoEnterGameEnabled"], false);
        assert_eq!(preserved["autoFixWin11BitBlt"], false);
        assert_eq!(preserved["customUserKey"], "keep-me");

        // 3. Existing config with broken installPath and absent linkedStartEnabled:
        //    backfills ONLY installPath and absent linkedStartEnabled, preserving other fields.
        fs::write(
            &cfg_path,
            serde_json::to_string_pretty(&json!({
                "genshinStartConfig": {
                    "installPath": r"Z:\DoesNotExist\GenshinImpact.exe",
                    "autoEnterGameEnabled": false
                },
                "customUserKey": "still-here"
            }))
            .unwrap(),
        )
        .unwrap();
        assert!(ensure_bettergi_runtime_config_at(&bgi_root, Some(&exe_str)).unwrap());
        let healed: Value =
            serde_json::from_str(&fs::read_to_string(&cfg_path).unwrap()).unwrap();
        assert_eq!(healed["genshinStartConfig"]["installPath"], exe_str);
        assert_eq!(healed["genshinStartConfig"]["linkedStartEnabled"], true);
        assert_eq!(healed["genshinStartConfig"]["autoEnterGameEnabled"], false);
        assert_eq!(healed["customUserKey"], "still-here");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn march7th_onedragon_and_maaend_backfill_empty_or_stale_game_paths_only() {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_bot_path_sync_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        // Create real stub game executables
        let hsr_exe = dir.join("StarRail.exe");
        let hsr_alt = dir.join("AltStarRail.exe");
        let zzz_exe = dir.join("ZenlessZoneZero.exe");
        let ef_exe = dir.join("Endfield.exe");
        for p in [&hsr_exe, &hsr_alt, &zzz_exe, &ef_exe] {
            fs::write(p, b"stub").unwrap();
        }
        let hsr_str = hsr_exe.to_string_lossy().to_string();
        let hsr_alt_str = hsr_alt.to_string_lossy().to_string();
        let zzz_str = zzz_exe.to_string_lossy().to_string();
        let ef_str = ef_exe.to_string_lossy().to_string();

        // 1. March7thAssistant config.yaml: empty game_path -> backfilled, comments & CRLF preserved
        let m7a_cfg = dir.join("config.yaml");
        fs::write(
            &m7a_cfg,
            "power_enable: true\r\ngame_path: '' # hsr exe\r\nafter_finish: None\r\n",
        )
        .unwrap();
        assert!(ensure_march7th_runtime_config_at(&m7a_cfg, Some(&hsr_str)).unwrap());
        let m7a_after = fs::read_to_string(&m7a_cfg).unwrap();
        assert_eq!(
            parse_yaml_top_level(&m7a_after).get("game_path").map(String::as_str),
            Some(hsr_str.as_str())
        );
        assert!(m7a_after.contains("# hsr exe"), "comment preserved: {m7a_after}");
        assert!(m7a_after.contains("after_finish: None"));
        // Valid path must NOT be overwritten by another valid path
        assert!(!ensure_march7th_runtime_config_at(&m7a_cfg, Some(&hsr_alt_str)).unwrap());
        // Non-existent detected exe must be ignored
        fs::write(&m7a_cfg, "game_path: ''\n").unwrap();
        assert!(
            !ensure_march7th_runtime_config_at(&m7a_cfg, Some(r"Z:\Missing\StarRail.exe"))
                .unwrap()
        );

        // 2. OneDragon config/01/game.yml: stale path -> backfilled, comments preserved
        let od_dir = dir.join("od_01");
        fs::create_dir_all(&od_dir).unwrap();
        let od_game_yml = od_dir.join("game.yml");
        fs::write(
            &od_game_yml,
            "game_language: en\ngame_path: 'Z:\\Old\\ZenlessZoneZero.exe' # zzz\n",
        )
        .unwrap();
        assert!(ensure_onedragon_runtime_config_at(&od_dir, Some(&zzz_str)).unwrap());
        let od_after = fs::read_to_string(&od_game_yml).unwrap();
        assert_eq!(
            parse_yaml_top_level(&od_after).get("game_path").map(String::as_str),
            Some(zzz_str.as_str())
        );
        assert!(od_after.contains("# zzz"));
        assert!(!ensure_onedragon_runtime_config_at(&od_dir, Some(&zzz_str)).unwrap());

        // 3. MaaEnd: Halcyon maaend_config.json + native config/mxu-MaaEnd.json
        let maaend_cfg = dir.join("maaend_config.json");
        let maaend_root = dir.join("MaaEnd");
        fs::create_dir_all(maaend_root.join("config")).unwrap();
        let mxu_path = maaend_root.join("config").join("mxu-MaaEnd.json");
        fs::write(
            &mxu_path,
            serde_json::to_string_pretty(&json!({
                "GameSettingLanguage": "EN",
                "instances": [{
                    "name": "Default",
                    "game_path": r"Z:\Stale\Endfield.exe",
                    "keep": 123
                }]
            }))
            .unwrap(),
        )
        .unwrap();

        assert!(
            ensure_maaend_runtime_config_at(&maaend_cfg, Some(&maaend_root), Some(&ef_str))
                .unwrap()
        );
        let saved_maaend: Value =
            serde_json::from_str(&fs::read_to_string(&maaend_cfg).unwrap()).unwrap();
        assert_eq!(saved_maaend["game_path"], ef_str);
        assert_eq!(saved_maaend["preset"], "DailyFull");

        let saved_mxu: Value =
            serde_json::from_str(&fs::read_to_string(&mxu_path).unwrap()).unwrap();
        assert_eq!(saved_mxu["GameSettingLanguage"], "EN");
        assert_eq!(saved_mxu["instances"][0]["game_path"], ef_str);
        assert_eq!(saved_mxu["instances"][0]["keep"], 123);

        // Second call is an idempotent no-op (existing valid paths preserved)
        assert!(
            !ensure_maaend_runtime_config_at(&maaend_cfg, Some(&maaend_root), Some(&ef_str))
                .unwrap()
        );

        let _ = fs::remove_dir_all(&dir);
    }
}
