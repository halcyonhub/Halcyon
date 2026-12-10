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

/// Return the parent directory of `bot_exe` followed by up to `max_ancestors`
/// ancestor directories (e.g. `max_ancestors = 2` yields parent, grandparent,
/// great-grandparent).
fn bot_exe_candidate_dirs(bot_exe: &str, max_ancestors: usize) -> Vec<PathBuf> {
    let trimmed = bot_exe.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    let mut dirs = Vec::new();
    let mut cur = Path::new(trimmed).parent();
    for _ in 0..=max_ancestors {
        let Some(d) = cur else {
            break;
        };
        if d.as_os_str().is_empty() {
            break;
        }
        dirs.push(d.to_path_buf());
        cur = d.parent();
    }
    dirs
}

fn custom_bot_exe_for(game_id: &str) -> Option<String> {
    crate::setup_manager::load_paths_config_sync()
        .games
        .get(game_id)
        .map(|g| g.bot_exe.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn is_wrapper_script(path: &str) -> bool {
    Path::new(path.trim())
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("cmd") || e.eq_ignore_ascii_case("bat"))
        .unwrap_or(false)
}

/// Extract an explicit target directory from a `.cmd`/`.bat` wrapper script
/// (e.g. `set "OD=C:\...\ZenlessZoneZero-OneDragon"` or `cd /d "C:\...\March7thAssistant"`).
/// Ignores unresolved `%VAR%` placeholders.
fn extract_wrapper_target_dir(wrapper_path: &str) -> Option<PathBuf> {
    if !is_wrapper_script(wrapper_path) {
        return None;
    }
    let raw = fs::read_to_string(wrapper_path.trim()).ok()?;
    let mut od_var: Option<String> = None;
    let mut cd_dir: Option<String> = None;

    for line in raw.lines() {
        let trimmed = line.trim();
        let lower = trimmed.to_ascii_lowercase();
        if lower.starts_with("rem ") || lower.starts_with("::") {
            continue;
        }
        if lower.starts_with("set ") {
            let rest = trimmed[4..].trim();
            let inner = rest
                .strip_prefix('"')
                .and_then(|s| s.strip_suffix('"'))
                .unwrap_or(rest);
            if let Some((k, v)) = inner.split_once('=') {
                if k.trim().eq_ignore_ascii_case("OD") {
                    let val = v.trim().trim_matches('"').trim();
                    if !val.is_empty() && !val.contains('%') {
                        od_var = Some(val.to_string());
                    }
                }
            }
        } else if lower.starts_with("cd ") {
            let mut rest = trimmed[3..].trim();
            if rest.len() >= 2 && rest[..2].eq_ignore_ascii_case("/d") {
                rest = rest[2..].trim();
            }
            // Strip trailing `|| ...` or `&& ...` command chaining.
            let before_chain = rest
                .split("||")
                .next()
                .unwrap_or(rest)
                .split("&&")
                .next()
                .unwrap_or(rest)
                .trim();
            let val = before_chain.trim_matches('"').trim();
            if !val.is_empty() && !val.contains('%') {
                cd_dir = Some(val.to_string());
            }
        }
    }

    od_var.or(cd_dir).map(PathBuf::from)
}

fn is_bettergi_root_dir(dir: &Path) -> bool {
    dir.is_dir()
        && (dir.join("User").join("config.json").is_file()
            || dir.join("BetterGI.exe").is_file())
}

pub(crate) fn resolve_bettergi_root_from(
    custom_bot_exe: Option<&str>,
    bots_dir: &Path,
) -> Option<PathBuf> {
    if let Some(exe) = custom_bot_exe.map(str::trim).filter(|s| !s.is_empty()) {
        let candidates = bot_exe_candidate_dirs(exe, 2);
        if let Some(dir) = candidates
            .iter()
            .find(|d| d.join("User").join("config.json").is_file())
        {
            return Some(dir.clone());
        }
        if let Some(dir) = candidates.iter().find(|d| is_bettergi_root_dir(d)) {
            return Some(dir.clone());
        }
        let custom_path = Path::new(exe);
        if custom_path.is_file() && !is_wrapper_script(exe) {
            if let Some(parent) = custom_path.parent() {
                return Some(parent.to_path_buf());
            }
        }
    }

    let nested = bots_dir.join("BetterGI").join("BetterGI");
    let flat = bots_dir.join("BetterGI");
    for cand in [&nested, &flat] {
        if cand.join("User").join("config.json").is_file() {
            return Some(cand.clone());
        }
    }
    for cand in [nested, flat] {
        if is_bettergi_root_dir(&cand) {
            return Some(cand);
        }
    }
    None
}

pub(crate) fn resolve_bettergi_root_dir() -> Option<PathBuf> {
    let custom_exe = custom_bot_exe_for("GenshinImpact");
    resolve_bettergi_root_from(custom_exe.as_deref(), &crate::setup_manager::bots_dir())
}

pub(crate) fn bettergi_user_dir() -> PathBuf {
    if let Some(root) = resolve_bettergi_root_dir() {
        return root.join("User");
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

fn is_march7th_root_dir(dir: &Path) -> bool {
    dir.is_dir()
        && (dir.join("config.yaml").is_file()
            || dir.join("March7th Assistant.exe").is_file()
            || dir.join("m7a.exe").is_file()
            || dir.join("March7th Launcher.exe").is_file())
}

pub(crate) fn resolve_march7th_root_from(
    custom_bot_exe: Option<&str>,
    bots_dir: &Path,
) -> Option<PathBuf> {
    if let Some(exe) = custom_bot_exe.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(target) = extract_wrapper_target_dir(exe) {
            if is_march7th_root_dir(&target) {
                return Some(target);
            }
        }
        let candidates = bot_exe_candidate_dirs(exe, 2);
        if let Some(dir) = candidates.iter().find(|d| d.join("config.yaml").is_file()) {
            return Some(dir.clone());
        }
        if let Some(dir) = candidates.iter().find(|d| is_march7th_root_dir(d)) {
            return Some(dir.clone());
        }
    }

    let full = bots_dir
        .join("March7thAssistant")
        .join("March7thAssistant_full");
    let flat = bots_dir.join("March7thAssistant");
    for cand in [&full, &flat] {
        if cand.join("config.yaml").is_file() {
            return Some(cand.clone());
        }
    }
    for cand in [full, flat] {
        if is_march7th_root_dir(&cand) {
            return Some(cand);
        }
    }
    None
}

pub(crate) fn resolve_march7th_root_dir() -> Option<PathBuf> {
    let custom_exe = custom_bot_exe_for("StarRail");
    resolve_march7th_root_from(custom_exe.as_deref(), &crate::setup_manager::bots_dir())
}

pub(crate) fn march7th_config_path() -> PathBuf {
    if let Some(root) = resolve_march7th_root_dir() {
        return root.join("config.yaml");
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

fn is_onedragon_exe_root(dir: &Path) -> bool {
    dir.is_dir()
        && (dir.join("OneDragon-RuntimeLauncher.exe").is_file()
            || dir.join("OneDragon-Launcher.exe").is_file())
}

fn is_onedragon_root_dir(dir: &Path) -> bool {
    dir.is_dir()
        && (dir.join("config").join("01").is_dir()
            || is_onedragon_exe_root(dir)
            || dir.join("config").is_dir())
}

pub(crate) fn resolve_onedragon_root_from(
    custom_bot_exe: Option<&str>,
    bots_dir: &Path,
) -> Option<PathBuf> {
    // 1. Check wrapper script target dir (`set "OD=..."` / `cd /d "..."`), then custom bot_exe
    //    parent and up to 2 ancestor directories.
    if let Some(exe) = custom_bot_exe.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(target) = extract_wrapper_target_dir(exe) {
            if is_onedragon_root_dir(&target) {
                return Some(target);
            }
        }
        let candidates = bot_exe_candidate_dirs(exe, 2);
        if let Some(dir) = candidates
            .iter()
            .find(|d| d.join("config").join("01").is_dir())
        {
            return Some(dir.clone());
        }
        if let Some(dir) = candidates.iter().find(|d| is_onedragon_exe_root(d)) {
            return Some(dir.clone());
        }
        if let Some(dir) = candidates
            .iter()
            .find(|d| d.as_path() != bots_dir && d.join("config").is_dir())
        {
            return Some(dir.clone());
        }
    }

    // 2. Check <bots_dir>\OneDragon-Env\ZenlessZoneZero-OneDragon* (and any OneDragon root inside),
    //    <bots_dir>\OneDragon, and <bots_dir>\OneDragon-Env.
    let env_root = bots_dir.join("OneDragon-Env");
    let mut env_subdirs: Vec<PathBuf> = fs::read_dir(&env_root)
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_dir())
        .collect();
    env_subdirs.sort();

    // Pass 2a: existing config\01 directory
    for p in &env_subdirs {
        let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if (name.starts_with("ZenlessZoneZero-OneDragon") || is_onedragon_exe_root(p))
            && p.join("config").join("01").is_dir()
        {
            return Some(p.clone());
        }
    }
    for direct in [bots_dir.join("OneDragon"), env_root.clone()] {
        if direct.join("config").join("01").is_dir() {
            return Some(direct);
        }
    }

    // Pass 2b: fresh OneDragon install root (even if config\01 hasn't been created yet)
    for p in &env_subdirs {
        let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if name.starts_with("ZenlessZoneZero-OneDragon") && is_onedragon_root_dir(p) {
            return Some(p.clone());
        }
    }
    for p in &env_subdirs {
        if is_onedragon_exe_root(p) {
            return Some(p.clone());
        }
    }
    for direct in [bots_dir.join("OneDragon"), env_root] {
        if is_onedragon_root_dir(&direct) {
            return Some(direct);
        }
    }

    None
}

pub(crate) fn resolve_onedragon_root_dir() -> Option<PathBuf> {
    let custom_exe = custom_bot_exe_for("ZenlessZoneZero");
    resolve_onedragon_root_from(custom_exe.as_deref(), &crate::setup_manager::bots_dir())
}

pub(crate) fn resolve_onedragon_config_dir_from(
    custom_bot_exe: Option<&str>,
    bots_dir: &Path,
) -> PathBuf {
    if let Some(root) = resolve_onedragon_root_from(custom_bot_exe, bots_dir) {
        return root.join("config").join("01");
    }
    bots_dir
        .join("OneDragon-Env")
        .join("ZenlessZoneZero-OneDragon-v2.6.1-Full-Environment")
        .join("config")
        .join("01")
}

pub(crate) fn resolve_onedragon_config_dir() -> PathBuf {
    let custom_exe = custom_bot_exe_for("ZenlessZoneZero");
    resolve_onedragon_config_dir_from(custom_exe.as_deref(), &crate::setup_manager::bots_dir())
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

fn default_true() -> bool {
    true
}

fn default_bettergi_capture_mode() -> String {
    "BitBlt".to_string()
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
    #[serde(default = "default_true")]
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
    #[serde(default = "default_bettergi_capture_mode")]
    pub capture_mode: String,
    #[serde(default = "default_true")]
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
        auto_disable_hdr: true,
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
        capture_mode: "BitBlt".to_string(),
        auto_fix_win11_bitblt: true,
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

fn read_bettergi_from(
    custom_bot_exe: Option<&str>,
    bots_dir: &Path,
    detected_game_exe: Option<&str>,
) -> Result<Value, String> {
    let Some(root) = resolve_bettergi_root_from(custom_bot_exe, bots_dir) else {
        let fallback_cfg = bots_dir
            .join("BetterGI")
            .join("BetterGI")
            .join("User")
            .join("config.json");
        return Ok(json!({
            "exists": false,
            "path": fallback_cfg.to_string_lossy(),
            "settings": null
        }));
    };
    let user_dir = root.join("User");
    let _ = ensure_bettergi_runtime_config_at(&root, detected_game_exe);
    read_bettergi_from_user_dir(&user_dir)
}

fn read_bettergi_sync() -> Result<Value, String> {
    let custom_exe = custom_bot_exe_for("GenshinImpact");
    let bots = crate::setup_manager::bots_dir();
    let detected_exe = crate::setup_manager::resolve_existing_game_exe_sync("GenshinImpact");
    read_bettergi_from(custom_exe.as_deref(), &bots, detected_exe.as_deref())
}

fn save_bettergi_to_user_dir(user_dir: &Path, settings_val: Value) -> Result<(), String> {
    let s: BetterGiSettings = serde_json::from_value(settings_val)
        .map_err(|e| format!("Invalid BetterGI settings payload: {e}"))?;
    fs::create_dir_all(user_dir)
        .map_err(|e| format!("Failed to create BetterGI User directory: {e}"))?;
    let path_buf = user_dir.join("config.json");
    let path = path_buf.as_path();
    let mut v: Value = if path.is_file() {
        let raw = fs::read_to_string(path)
            .map_err(|e| format!("Failed to read BetterGI config: {e}"))?;
        serde_json::from_str(raw.trim_start_matches('\u{feff}'))
            .map_err(|e| format!("Failed to parse BetterGI config.json: {e}"))?
    } else {
        json!({})
    };

    let active_profile = sanitize_profile_filename(&s.one_dragon_profile);

    j_set(&mut v, &["genshinStartConfig", "autoEnterGameEnabled"], json!(s.auto_enter_game));
    j_set(&mut v, &["genshinStartConfig", "linkedStartEnabled"], json!(s.linked_start));
    // Locked visual/capture/OCR requirements so BetterGI never breaks mid-run.
    j_set(&mut v, &["genshinStartConfig", "autoDisableGenshinHdrEnabled"], json!(true));
    j_set(&mut v, &["genshinStartConfig", "installPath"], json!(s.install_path));
    j_set(&mut v, &["otherConfig", "gameCultureInfoName"], json!("zh-Hans"));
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
    j_set(&mut v, &["captureMode"], json!("BitBlt"));
    j_set(&mut v, &["autoFixWin11BitBlt"], json!(true));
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
    let custom_exe = custom_bot_exe_for("GenshinImpact");
    let bots = crate::setup_manager::bots_dir();
    let Some(root) = resolve_bettergi_root_from(custom_exe.as_deref(), &bots) else {
        let fallback_cfg = bots
            .join("BetterGI")
            .join("BetterGI")
            .join("User")
            .join("config.json");
        return Err(format!(
            "BetterGI config not found: {}",
            fallback_cfg.display()
        ));
    };
    let user_dir = root.join("User");
    if !user_dir.join("config.json").is_file() {
        let detected_exe = crate::setup_manager::resolve_existing_game_exe_sync("GenshinImpact");
        ensure_bettergi_runtime_config_at(&root, detected_exe.as_deref())?;
    }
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
    let raw_lines: Vec<&str> = content.lines().collect();

    let mut parent_idx: Option<usize> = None;
    for (i, line) in raw_lines.iter().enumerate() {
        if line.starts_with(&parent_prefix) {
            parent_idx = Some(i);
            break;
        }
    }

    let Some(p_idx) = parent_idx else {
        let mut out = content.trim_end().to_string();
        if !out.is_empty() {
            out.push_str(line_ending);
        }
        out.push_str(&format!("{parent}:{line_ending}  {child_key}: {new_val}{line_ending}"));
        return out;
    };

    let mut out_lines: Vec<String> = Vec::with_capacity(raw_lines.len() + 1);
    for line in &raw_lines[..p_idx] {
        out_lines.push((*line).to_string());
    }

    // Handle inline empty map like `instance_names: {}` (with optional trailing comment).
    let parent_rest = &raw_lines[p_idx][parent_prefix.len()..];
    let (parent_val, parent_comment) = split_yaml_value_and_comment(parent_rest);
    if parent_val == "{}" {
        if parent_comment.is_empty() {
            out_lines.push(parent_prefix.clone());
        } else {
            out_lines.push(format!("{parent_prefix} {parent_comment}"));
        }
    } else {
        out_lines.push(raw_lines[p_idx].to_string());
    }

    // Scan the parent's block to find either an existing child_key or the end of the block.
    let mut block_end = raw_lines.len();
    let mut child_indent = "  ".to_string();
    let mut replaced = false;
    let mut last_content_out_idx = out_lines.len();

    for (offset, line) in raw_lines[(p_idx + 1)..].iter().enumerate() {
        let i = p_idx + 1 + offset;
        if !line.is_empty()
            && !line.starts_with(' ')
            && !line.starts_with('\t')
            && !line.starts_with('#')
        {
            block_end = i;
            break;
        }
        let indent_len = line.len() - line.trim_start().len();
        let indent = &line[..indent_len];
        let trimmed = &line[indent_len..];
        if !trimmed.is_empty() && !trimmed.starts_with('#') && indent_len > 0 {
            child_indent = indent.to_string();
        }
        if !replaced {
            if let Some(rest) = trimmed.strip_prefix(&child_prefix) {
                replaced = true;
                let (_, comment) = split_yaml_value_and_comment(rest);
                if comment.is_empty() {
                    out_lines.push(format!("{indent}{child_key}: {new_val}"));
                } else {
                    out_lines.push(format!("{indent}{child_key}: {new_val} {comment}"));
                }
                last_content_out_idx = out_lines.len();
                continue;
            }
        }
        out_lines.push((*line).to_string());
        if !trimmed.is_empty() {
            last_content_out_idx = out_lines.len();
        }
    }

    if !replaced {
        out_lines.insert(last_content_out_idx, format!("{child_indent}{child_key}: {new_val}"));
    }

    for line in &raw_lines[block_end..] {
        out_lines.push((*line).to_string());
    }

    let mut out = out_lines.join(line_ending);
    if content.ends_with('\n') || !replaced {
        out.push_str(line_ending);
    }
    out
}

fn read_march7th_from(
    custom_bot_exe: Option<&str>,
    bots_dir: &Path,
    detected_game_exe: Option<&str>,
) -> Result<Value, String> {
    let Some(root) = resolve_march7th_root_from(custom_bot_exe, bots_dir) else {
        let fallback_cfg = bots_dir
            .join("March7thAssistant")
            .join("March7thAssistant_full")
            .join("config.yaml");
        return Ok(json!({
            "exists": false,
            "path": fallback_cfg.to_string_lossy(),
            "settings": null
        }));
    };
    let path_buf = root.join("config.yaml");
    let path = path_buf.as_path();
    let path_str = path_buf.to_string_lossy().to_string();
    if !path.is_file() {
        let _ = ensure_march7th_runtime_config_at(path, detected_game_exe);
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

fn read_march7th_sync() -> Result<Value, String> {
    let custom_exe = custom_bot_exe_for("StarRail");
    let bots = crate::setup_manager::bots_dir();
    let detected_exe = crate::setup_manager::resolve_existing_game_exe_sync("StarRail");
    read_march7th_from(custom_exe.as_deref(), &bots, detected_exe.as_deref())
}

fn save_march7th_to(
    custom_bot_exe: Option<&str>,
    bots_dir: &Path,
    settings_val: Value,
) -> Result<(), String> {
    let s: March7thSettings = serde_json::from_value(settings_val)
        .map_err(|e| format!("Invalid March7thAssistant settings payload: {e}"))?;
    let Some(root) = resolve_march7th_root_from(custom_bot_exe, bots_dir) else {
        let fallback_cfg = bots_dir
            .join("March7thAssistant")
            .join("March7thAssistant_full")
            .join("config.yaml");
        return Err(format!(
            "March7thAssistant config not found: {}",
            fallback_cfg.display()
        ));
    };
    let path_buf = root.join("config.yaml");
    let path = path_buf.as_path();
    if !path.is_file() {
        ensure_march7th_runtime_config_at(path, None)?;
    }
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

fn save_march7th_sync(settings_val: Value) -> Result<(), String> {
    let custom_exe = custom_bot_exe_for("StarRail");
    let bots = crate::setup_manager::bots_dir();
    save_march7th_to(custom_exe.as_deref(), &bots, settings_val)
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

fn default_onedragon_language() -> String {
    "cn".to_string()
}

/// Real OneDragon v2.6+ `DEFAULT_GROUP = True` core daily routine modules in exact
/// OneDragon `PRIORITY` order (email 200 -> ridu_weekly 900).
const DEFAULT_ONEDRAGON_GROUP_APPS: &[(&str, bool)] = &[
    ("email", true),
    ("daily_signin", true),
    ("random_play", true),
    ("coffee", true),
    ("charge_plan", true),
    ("engagement_reward", true),
    ("city_fund", true),
    ("ridu_weekly", true),
];

pub(crate) fn default_onedragon_group_apps() -> Vec<OneDragonAppToggle> {
    DEFAULT_ONEDRAGON_GROUP_APPS
        .iter()
        .map(|(app_id, enabled)| OneDragonAppToggle {
            app_id: (*app_id).to_string(),
            enabled: *enabled,
        })
        .collect()
}

/// Starter `config/01/one_dragon/charge_plan.yml` matching OneDragon's `ChargePlanItem` schema.
fn default_onedragon_charge_plan_yaml() -> String {
    [
        "loop: true",
        "restore_charge: 不使用",
        "plan_list:",
        "- tab_name: 训练",
        "  category_name: 区域巡防",
        "  mission_type_name: 迅脊与裂爪",
        "  mission_name: null",
        "  level: 默认等级",
        "  auto_battle_config: 全配队通用",
        "  run_times: 0",
        "  plan_times: 1",
        "  card_num: 默认数量",
        "  predefined_team_idx: -1",
        "  notorious_hunt_buff_num: 1",
        "",
    ]
    .join("\n")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct OneDragonSettings {
    #[serde(default = "default_onedragon_language")]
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
    #[serde(default)]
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
    let mut in_app_list = false;
    let mut current_id: Option<String> = None;
    let mut current_enabled: Option<bool> = None;

    let flush = |apps: &mut Vec<OneDragonAppToggle>,
                 id: &mut Option<String>,
                 enabled: &mut Option<bool>| {
        if let Some(app_id) = id.take().filter(|s| !s.trim().is_empty()) {
            apps.push(OneDragonAppToggle {
                app_id,
                enabled: enabled.take().unwrap_or(true),
            });
        } else {
            *enabled = None;
        }
    };

    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let indent = line.len() - line.trim_start().len();
        if !in_app_list {
            if indent == 0 && trimmed.starts_with("app_list:") {
                in_app_list = true;
            }
            continue;
        }
        if indent == 0 && !trimmed.starts_with('-') {
            break;
        }

        let body = if let Some(after_dash) = trimmed.strip_prefix('-') {
            flush(&mut apps, &mut current_id, &mut current_enabled);
            after_dash.trim()
        } else {
            trimmed
        };

        if let Some(rest) = body.strip_prefix("app_id:") {
            let val = yaml_scalar_value(rest);
            if !val.is_empty() {
                current_id = Some(val);
            }
        } else if let Some(rest) = body.strip_prefix("enabled:") {
            // `enabled: true  # note` is still enabled.
            current_enabled = Some(yaml_scalar_value(rest).eq_ignore_ascii_case("true"));
        }
    }
    flush(&mut apps, &mut current_id, &mut current_enabled);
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

fn normalize_onedragon_region(raw: &str) -> String {
    let cleaned = raw.trim().to_ascii_lowercase().replace('-', "_");
    match cleaned.as_str() {
        "" | "asia" => "asia".to_string(),
        "us" | "america" | "na" => "us".to_string(),
        "eu" | "europe" => "eu".to_string(),
        "twhkmo" | "tw" | "hk" | "mo" | "sar" => "twhkmo".to_string(),
        "cn" | "china" => "cn".to_string(),
        "cn_b" | "cnb" | "bilibili" => "cn_b".to_string(),
        _ => cleaned,
    }
}

fn read_onedragon_from(
    custom_bot_exe: Option<&str>,
    bots_dir: &Path,
    detected_game_exe: Option<&str>,
) -> Result<Value, String> {
    let Some(root) = resolve_onedragon_root_from(custom_bot_exe, bots_dir) else {
        let fallback_cfg = resolve_onedragon_config_dir_from(custom_bot_exe, bots_dir);
        return Ok(json!({
            "exists": false,
            "path": fallback_cfg.to_string_lossy(),
            "settings": null
        }));
    };
    let cfg_dir = root.join("config").join("01");
    let _ = ensure_onedragon_runtime_config_at(&cfg_dir, detected_game_exe);

    let account_yml = fs::read_to_string(cfg_dir.join("game_account.yml")).unwrap_or_default();
    let legacy_game_yml = fs::read_to_string(cfg_dir.join("game.yml")).unwrap_or_default();
    let charge_yml =
        fs::read_to_string(cfg_dir.join("one_dragon").join("charge_plan.yml")).unwrap_or_default();
    let group_yml =
        fs::read_to_string(cfg_dir.join("one_dragon").join("_group.yml")).unwrap_or_default();

    let account_map = parse_yaml_top_level(&account_yml);
    let legacy_game_map = parse_yaml_top_level(&legacy_game_yml);
    let charge_map = parse_yaml_top_level(&charge_yml);

    let od_str = |key: &str, default: &str| -> String {
        let v = yaml_map_str(&account_map, key, "");
        if !v.is_empty() {
            return v;
        }
        yaml_map_str(&legacy_game_map, key, default)
    };

    let (charge_category, charge_mission_type, charge_mission_name) =
        parse_onedragon_first_plan(&charge_yml);

    let parsed_apps = parse_onedragon_group_apps(&group_yml);
    let apps = if parsed_apps.is_empty() {
        default_onedragon_group_apps()
    } else {
        parsed_apps
    };

    let s = OneDragonSettings {
        // Locked to Simplified Chinese (`cn`) — OneDragon's OCR & templates require CN UI.
        game_language: "cn".to_string(),
        game_region: normalize_onedragon_region(&od_str("game_region", "asia")),
        game_path: od_str("game_path", ""),
        charge_plan_loop: yaml_map_bool(&charge_map, "loop", true),
        restore_charge: yaml_map_str(&charge_map, "restore_charge", "不使用"),
        charge_category,
        charge_mission_type,
        charge_mission_name,
        apps,
    };

    Ok(json!({
        "exists": true,
        "path": cfg_dir.to_string_lossy(),
        "settings": s
    }))
}

fn read_onedragon_sync() -> Result<Value, String> {
    let custom_exe = custom_bot_exe_for("ZenlessZoneZero");
    let bots = crate::setup_manager::bots_dir();
    let detected_exe = crate::setup_manager::resolve_existing_game_exe_sync("ZenlessZoneZero");
    read_onedragon_from(custom_exe.as_deref(), &bots, detected_exe.as_deref())
}

fn save_onedragon_to(
    custom_bot_exe: Option<&str>,
    bots_dir: &Path,
    settings_val: Value,
) -> Result<(), String> {
    let s: OneDragonSettings = serde_json::from_value(settings_val)
        .map_err(|e| format!("Invalid OneDragon settings payload: {e}"))?;
    let Some(root) = resolve_onedragon_root_from(custom_bot_exe, bots_dir) else {
        let fallback_cfg = resolve_onedragon_config_dir_from(custom_bot_exe, bots_dir);
        return Err(format!(
            "OneDragon config folder not found: {}",
            fallback_cfg.display()
        ));
    };
    let cfg_dir = root.join("config").join("01");
    fs::create_dir_all(&cfg_dir)
        .map_err(|e| format!("Failed to create OneDragon config folder: {e}"))?;

    // 1. game_account.yml (OneDragon GameAccountConfig: platform, game_language, game_region, game_path)
    // Always enforce `game_language: cn` because OneDragon's OCR/templates only work reliably in CN.
    let account_file = cfg_dir.join("game_account.yml");
    let account_raw = fs::read_to_string(&account_file).unwrap_or_default();
    let account_map = parse_yaml_top_level(&account_raw);
    let mut account_updates: Vec<(&str, String)> = Vec::with_capacity(4);
    if !account_map.contains_key("platform") {
        account_updates.push(("platform", "PC".to_string()));
    }
    let norm_region = normalize_onedragon_region(&s.game_region);
    account_updates.push(("game_language", "cn".to_string()));
    account_updates.push(("game_region", format_yaml_scalar(&norm_region, false)));
    account_updates.push(("game_path", format_yaml_scalar(&s.game_path, true)));
    let account_updated = yaml_set_keys(&account_raw, &account_updates);
    crate::http_client::atomic_write(&account_file, account_updated.as_bytes())
        .map_err(|e| format!("Failed to write game_account.yml: {e}"))?;

    // 2. one_dragon/charge_plan.yml — always create if missing so fresh OneDragon installs persist
    let one_dragon_dir = cfg_dir.join("one_dragon");
    fs::create_dir_all(&one_dragon_dir)
        .map_err(|e| format!("Failed to create OneDragon one_dragon folder: {e}"))?;
    let charge_file = one_dragon_dir.join("charge_plan.yml");
    let charge_raw = fs::read_to_string(&charge_file).unwrap_or_default();
    let restore_val = if s.restore_charge.trim().is_empty() {
        "不使用"
    } else {
        s.restore_charge.trim()
    };
    let mut charge_updated = yaml_set_keys(
        &charge_raw,
        &[
            (
                "loop",
                if s.charge_plan_loop { "true" } else { "false" }.to_string(),
            ),
            ("restore_charge", format_yaml_scalar(restore_val, false)),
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

    // 3. one_dragon/_group.yml
    let group_file = one_dragon_dir.join("_group.yml");
    let group_existing = fs::read_to_string(&group_file).unwrap_or_default();
    let apps_to_write = if s.apps.is_empty() {
        let existing_apps = parse_onedragon_group_apps(&group_existing);
        if existing_apps.is_empty() {
            default_onedragon_group_apps()
        } else {
            existing_apps
        }
    } else {
        s.apps
    };
    let group_out = render_onedragon_group_apps(&apps_to_write, yaml_line_ending(&group_existing));
    crate::http_client::atomic_write(&group_file, group_out.as_bytes())
        .map_err(|e| format!("Failed to write _group.yml: {e}"))?;

    Ok(())
}

fn save_onedragon_sync(settings_val: Value) -> Result<(), String> {
    let custom_exe = custom_bot_exe_for("ZenlessZoneZero");
    let bots = crate::setup_manager::bots_dir();
    save_onedragon_to(custom_exe.as_deref(), &bots, settings_val)
}

/* ===========================
   MAAEND (ARKNIGHTS: ENDFIELD)
=========================== */

fn default_maaend_controller_mode() -> String {
    "Win32-Front".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct MaaEndSettings {
    pub preset: String,
    #[serde(default = "default_maaend_controller_mode")]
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

fn is_maaend_root_dir(dir: &Path) -> bool {
    dir.is_dir()
        && (dir.join("MaaEnd.exe").is_file()
            || dir.join("MFAAvalonia.exe").is_file()
            || dir.join("MaaPiCli.exe").is_file()
            || dir.join("config").join("mxu-MaaEnd.json").is_file()
            || dir.join("config").join("config.json").is_file())
}

pub(crate) fn resolve_maaend_root_from(
    custom_bot_exe: Option<&str>,
    bots_dir: &Path,
) -> Option<PathBuf> {
    if let Some(exe) = custom_bot_exe.map(str::trim).filter(|s| !s.is_empty()) {
        let candidates = bot_exe_candidate_dirs(exe, 2);
        if let Some(dir) = candidates.iter().find(|d| is_maaend_root_dir(d)) {
            return Some(dir.clone());
        }
        if is_wrapper_script(exe) {
            if let Some(parent) = Path::new(exe).parent() {
                let sibling = parent.join("MaaEnd");
                if is_maaend_root_dir(&sibling) {
                    return Some(sibling);
                }
            }
        } else if Path::new(exe).is_file() {
            if let Some(parent) = Path::new(exe).parent() {
                return Some(parent.to_path_buf());
            }
        }
    }
    let default_root = bots_dir.join("MaaEnd");
    if is_maaend_root_dir(&default_root) {
        return Some(default_root);
    }
    None
}

pub(crate) fn resolve_maaend_root_opt() -> Option<PathBuf> {
    let custom_exe = custom_bot_exe_for("Endfield");
    resolve_maaend_root_from(custom_exe.as_deref(), &crate::setup_manager::bots_dir())
}

fn read_maaend_from(
    config_path: &Path,
    maaend_root: Option<&Path>,
    detected_game_exe: Option<&str>,
) -> Result<Value, String> {
    if !config_path.is_file() && maaend_root.is_none() {
        return Ok(json!({
            "exists": false,
            "path": config_path.to_string_lossy(),
            "settings": null
        }));
    }
    if config_path.is_file() || maaend_root.is_some() {
        let _ = ensure_maaend_runtime_config_at(config_path, maaend_root, detected_game_exe);
    }
    let mut settings = if config_path.is_file() {
        fs::read_to_string(config_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<MaaEndSettings>(&raw).ok())
            .unwrap_or_default()
    } else {
        let mut defaults = MaaEndSettings::default();
        if let Some(exe) = normalize_existing_file(detected_game_exe) {
            defaults.game_path = exe.to_string();
        }
        defaults
    };
    settings.controller_mode = "Win32-Front".to_string();

    Ok(json!({
        "exists": true,
        "path": config_path.to_string_lossy(),
        "settings": settings
    }))
}

fn read_maaend_sync() -> Result<Value, String> {
    let path = resolve_maaend_config_path();
    let root = resolve_maaend_root_opt();
    let detected = crate::setup_manager::resolve_existing_game_exe_sync("Endfield");
    read_maaend_from(&path, root.as_deref(), detected.as_deref())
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
            "otherConfig": {
                "gameCultureInfoName": "zh-Hans"
            },
            "captureMode": "BitBlt",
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

        // Enforce required visual/capture/OCR settings so BetterGI never breaks on run.
        if !j_bool(&v, &["genshinStartConfig", "autoDisableGenshinHdrEnabled"], false) {
            j_set(&mut v, &["genshinStartConfig", "autoDisableGenshinHdrEnabled"], json!(true));
            dirty = true;
        }
        if j_str(&v, &["otherConfig", "gameCultureInfoName"], "") != "zh-Hans" {
            j_set(&mut v, &["otherConfig", "gameCultureInfoName"], json!("zh-Hans"));
            dirty = true;
        }
        if j_str(&v, &["captureMode"], "") != "BitBlt" {
            j_set(&mut v, &["captureMode"], json!("BitBlt"));
            dirty = true;
        }
        if !j_bool(&v, &["autoFixWin11BitBlt"], false) {
            j_set(&mut v, &["autoFixWin11BitBlt"], json!(true));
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

/// Seed a minimal valid March7thAssistant `config.yaml` on fresh installs, or non-destructively
/// backfill `game_path` when it is empty, missing, or points to a non-existent file while
/// Halcyon has a valid `StarRail.exe`.
pub(crate) fn ensure_march7th_runtime_config_at(
    config_path: &Path,
    detected_game_exe: Option<&str>,
) -> Result<bool, String> {
    let valid_exe = normalize_existing_file(detected_game_exe);
    if !config_path.is_file() {
        if let Some(parent) = config_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create March7thAssistant config dir: {e}"))?;
        }
        let game_path_val = valid_exe
            .map(|exe| format_yaml_scalar(exe, false))
            .unwrap_or_else(|| "''".to_string());
        let seed = format!(
            "power_enable: true\n\
             instance_type: 拟造花萼（赤）\n\
             instance_names:\n\
             \x20\x20拟造花萼（金）: 回忆之蕾\n\
             \x20\x20拟造花萼（赤）: 渡画泉隐\n\
             \x20\x20凝滞虚影: 吞噬之形\n\
             \x20\x20侵蚀隧洞: 密伶之径\n\
             \x20\x20饰品提取: 戏剧中人\n\
             \x20\x20历战余响: 贪欢的月亮\n\
             calyx_golden_preference: Jarilo-VI\n\
             use_reserved_trailblaze_power: false\n\
             use_fuel: false\n\
             echo_of_war_enable: false\n\
             borrow_enable: true\n\
             daily_enable: true\n\
             daily_material_enable: true\n\
             reward_enable: true\n\
             reward_dispatch_enable: true\n\
             reward_mail_enable: true\n\
             reward_assist_enable: true\n\
             reward_quest_enable: true\n\
             reward_srpass_enable: true\n\
             reward_redemption_code_enable: true\n\
             activity_enable: true\n\
             activity_dailycheckin_enable: true\n\
             weekly_divergent_enable: false\n\
             currencywars_enable: false\n\
             forgottenhall_enable: false\n\
             purefiction_enable: false\n\
             apocalyptic_enable: false\n\
             relic_bag_cleanup_enable: false\n\
             break_down_level_four_relicset: false\n\
             after_finish: None\n\
             log_overlay_enable: true\n\
             exit_after_failure: true\n\
             check_update: true\n\
             game_path: {game_path_val}\n"
        );
        crate::http_client::atomic_write(config_path, seed.as_bytes())
            .map_err(|e| format!("Failed to write March7thAssistant seed config.yaml: {e}"))?;
        return Ok(true);
    }
    let Some(exe) = valid_exe else {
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

/// Seed a minimal valid OneDragon `config/01/game_account.yml` (OneDragon's `GameAccountConfig`)
/// plus starter `config/01/one_dragon/_group.yml` and `charge_plan.yml` on fresh installs,
/// migrate legacy `game.yml` account keys from older Halcyon versions, or non-destructively
/// backfill `game_path` when it is empty, missing, or points to a non-existent file while
/// Halcyon has a valid `ZenlessZoneZero.exe`. Never clobbers existing user customizations.
pub(crate) fn ensure_onedragon_runtime_config_at(
    cfg_dir: &Path,
    detected_game_exe: Option<&str>,
) -> Result<bool, String> {
    let valid_exe = normalize_existing_file(detected_game_exe);
    let account_yml = cfg_dir.join("game_account.yml");
    let legacy_game_yml = cfg_dir.join("game.yml");
    let legacy_raw = fs::read_to_string(&legacy_game_yml).unwrap_or_default();
    let legacy_map = parse_yaml_top_level(&legacy_raw);
    let legacy_exe = legacy_map
        .get("game_path")
        .and_then(|p| normalize_existing_file(Some(p.as_str())))
        .map(str::to_string);
    let fallback_exe = legacy_exe.as_deref().or(valid_exe);
    let mut changed = false;

    if !account_yml.is_file() {
        fs::create_dir_all(cfg_dir)
            .map_err(|e| format!("Failed to create OneDragon config dir: {e}"))?;
        // Always lock OneDragon to Simplified Chinese (`cn`) because its OCR/template pipeline
        // requires the CN UI; never inherit or seed `en`.
        let region = legacy_map
            .get("game_region")
            .map(|s| normalize_onedragon_region(s))
            .unwrap_or_else(|| "asia".to_string());
        let game_path_val = fallback_exe
            .map(|exe| format_yaml_scalar(exe, true))
            .unwrap_or_else(|| "''".to_string());
        let seed = format!(
            "platform: PC\ngame_language: cn\ngame_region: {region}\ngame_path: {game_path_val}\n"
        );
        crate::http_client::atomic_write(&account_yml, seed.as_bytes())
            .map_err(|e| format!("Failed to write OneDragon seed game_account.yml: {e}"))?;
        changed = true;
    } else {
        let raw = fs::read_to_string(&account_yml)
            .map_err(|e| format!("Failed to read OneDragon game_account.yml: {e}"))?;
        let map = parse_yaml_top_level(&raw);
        let cur_lang = yaml_map_str(&map, "game_language", "");
        let cur_path = yaml_map_str(&map, "game_path", "");

        let mut updates: Vec<(&str, String)> = Vec::with_capacity(4);
        if !map.contains_key("platform") {
            updates.push(("platform", "PC".to_string()));
        }
        if cur_lang != "cn" {
            updates.push(("game_language", "cn".to_string()));
        }
        if !map.contains_key("game_region") {
            if let Some(legacy_region) = legacy_map.get("game_region") {
                let norm = normalize_onedragon_region(legacy_region);
                updates.push(("game_region", format_yaml_scalar(&norm, false)));
            }
        }
        if is_missing_or_stale_file(&cur_path) {
            if let Some(exe) = fallback_exe {
                updates.push(("game_path", format_yaml_scalar(exe, true)));
            }
        }
        if !updates.is_empty() {
            let updated = yaml_set_keys(&raw, &updates);
            crate::http_client::atomic_write(&account_yml, updated.as_bytes())
                .map_err(|e| format!("Failed to write OneDragon game_account.yml: {e}"))?;
            changed = true;
        }
    }

    // Seed starter `one_dragon/_group.yml` (when missing OR empty `app_list:`) and
    // `one_dragon/charge_plan.yml` (when missing) without ever clobbering existing user files.
    let one_dragon_dir = cfg_dir.join("one_dragon");
    let group_yml = one_dragon_dir.join("_group.yml");
    let group_needs_seed = if !group_yml.is_file() {
        true
    } else {
        let existing = fs::read_to_string(&group_yml).unwrap_or_default();
        parse_onedragon_group_apps(&existing).is_empty()
    };
    if group_needs_seed {
        fs::create_dir_all(&one_dragon_dir)
            .map_err(|e| format!("Failed to create OneDragon one_dragon dir: {e}"))?;
        let seed_group = render_onedragon_group_apps(&default_onedragon_group_apps(), "\n");
        crate::http_client::atomic_write(&group_yml, seed_group.as_bytes())
            .map_err(|e| format!("Failed to write OneDragon seed _group.yml: {e}"))?;
        changed = true;
    }

    let charge_yml = one_dragon_dir.join("charge_plan.yml");
    if !charge_yml.is_file() {
        fs::create_dir_all(&one_dragon_dir)
            .map_err(|e| format!("Failed to create OneDragon one_dragon dir: {e}"))?;
        let seed_charge = default_onedragon_charge_plan_yaml();
        crate::http_client::atomic_write(&charge_yml, seed_charge.as_bytes())
            .map_err(|e| format!("Failed to write OneDragon seed charge_plan.yml: {e}"))?;
        changed = true;
    }

    Ok(changed)
}

/// Ensure `bots/run_zzz_onedragon.cmd` exists and launches OneDragon in unattended one-dragon
/// mode (`-o --close-game`) rather than opening the interactive GUI.
/// Repairs previously auto-generated Halcyon wrappers that invoked `OneDragon-RuntimeLauncher.exe`
/// or `OneDragon-Launcher.exe` without `-o` / `--onedragon`, while preserving custom wrappers
/// (e.g. direct `zzz_application_launcher.py -c` scripts or wrappers already passing `-o`).
pub(crate) fn ensure_onedragon_wrapper_at(bots_dir: &Path, od_dir: &Path) -> Result<bool, String> {
    if !is_onedragon_exe_root(od_dir) {
        return Ok(false);
    }
    let wrapper = bots_dir.join("run_zzz_onedragon.cmd");
    if wrapper.is_file() {
        let existing = fs::read_to_string(&wrapper).unwrap_or_default();
        let lower = existing.to_ascii_lowercase();
        let invokes_exe_launcher = lower.contains("onedragon-runtimelauncher.exe")
            || lower.contains("onedragon-launcher.exe");
        let has_onedragon_flag = existing
            .split_whitespace()
            .any(|tok| tok.eq_ignore_ascii_case("-o") || tok.eq_ignore_ascii_case("--onedragon"));
        if !invokes_exe_launcher || has_onedragon_flag {
            return Ok(false);
        }
    }
    fs::create_dir_all(bots_dir)
        .map_err(|e| format!("Failed to create bots directory: {e}"))?;
    let dir_display = od_dir.to_string_lossy();
    let script = format!(
        "@echo off\r\ncd /d \"{dir_display}\" || exit /b 2\r\nif exist \"OneDragon-RuntimeLauncher.exe\" (\r\n  \"OneDragon-RuntimeLauncher.exe\" -o --close-game %*\r\n  exit /b %ERRORLEVEL%\r\n)\r\nif exist \"OneDragon-Launcher.exe\" (\r\n  \"OneDragon-Launcher.exe\" -o --close-game %*\r\n  exit /b %ERRORLEVEL%\r\n)\r\nexit /b 2\r\n"
    );
    crate::http_client::atomic_write(&wrapper, script.as_bytes())
        .map_err(|e| format!("Failed to write run_zzz_onedragon.cmd: {e}"))?;
    Ok(true)
}

/// Ensure `bots/run_hsr_dailies.cmd` exists on fresh March7thAssistant installs so Halcyon runs
/// unattended `m7a.exe power` + `m7a.exe daily` instead of opening the interactive GUI.
/// Never overwrites an existing wrapper.
pub(crate) fn ensure_march7th_wrapper_at(bots_dir: &Path, m7a_dir: &Path) -> Result<bool, String> {
    if !m7a_dir.join("m7a.exe").is_file() && !m7a_dir.join("March7th Assistant.exe").is_file() {
        return Ok(false);
    }
    let wrapper = bots_dir.join("run_hsr_dailies.cmd");
    if wrapper.is_file() {
        return Ok(false);
    }
    fs::create_dir_all(bots_dir)
        .map_err(|e| format!("Failed to create bots directory: {e}"))?;
    let dir_display = m7a_dir.to_string_lossy();
    let script = format!(
        "@echo off\r\ncd /d \"{dir_display}\" || exit /b 2\r\nif exist \"m7a.exe\" (\r\n  \"m7a.exe\" power --after-finish None\r\n  if errorlevel 1 exit /b %ERRORLEVEL%\r\n  \"m7a.exe\" daily --after-finish None\r\n  exit /b %ERRORLEVEL%\r\n)\r\n\"March7th Assistant.exe\" %*\r\nexit /b %ERRORLEVEL%\r\n"
    );
    crate::http_client::atomic_write(&wrapper, script.as_bytes())
        .map_err(|e| format!("Failed to write run_hsr_dailies.cmd: {e}"))?;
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
    let valid_exe = normalize_existing_file(detected_game_exe);
    let mut changed = false;

    if maaend_config_path.is_file() {
        let raw = fs::read_to_string(maaend_config_path)
            .map_err(|e| format!("Failed to read MaaEnd config: {e}"))?;
        let mut v: Value = serde_json::from_str(raw.trim_start_matches('\u{feff}'))
            .map_err(|e| format!("Failed to parse MaaEnd config: {e}"))?;
        let mut dirty = false;
        if let Some(exe) = valid_exe {
            let cur = j_str(&v, &["game_path"], "");
            if is_missing_or_stale_file(&cur) {
                j_set(&mut v, &["game_path"], json!(exe));
                dirty = true;
            }
        }
        // MaaEnd v3.4+ only supports Win32-Front on Windows PC (background controller is deprecated).
        if j_str(&v, &["controller_mode"], "") != "Win32-Front" {
            j_set(&mut v, &["controller_mode"], json!("Win32-Front"));
            dirty = true;
        }
        if dirty {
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
        let mut defaults = MaaEndSettings::default();
        if let Some(exe) = valid_exe {
            defaults.game_path = exe.to_string();
        }
        let out = serde_json::to_string_pretty(&defaults)
            .map_err(|e| format!("Failed to serialize MaaEnd defaults: {e}"))?;
        crate::http_client::atomic_write(maaend_config_path, out.as_bytes())
            .map_err(|e| format!("Failed to write MaaEnd defaults: {e}"))?;
        changed = true;
    }

    if let (Some(root), Some(exe)) = (maaend_root, valid_exe) {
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

/// Seed Halcyon's `maa_config.json` on fresh MAA installs, or non-destructively backfill
/// an empty/broken `game_path` when Halcyon has a valid `Arknights.exe`.
pub(crate) fn ensure_maa_runtime_config_at(
    maa_config_path: &Path,
    maa_root: Option<&Path>,
    detected_game_exe: Option<&str>,
) -> Result<bool, String> {
    let valid_exe = normalize_existing_file(detected_game_exe);
    if maa_config_path.is_file() {
        let Some(exe) = valid_exe else {
            return Ok(false);
        };
        let raw = fs::read_to_string(maa_config_path)
            .map_err(|e| format!("Failed to read MAA config: {e}"))?;
        let mut v: Value = serde_json::from_str(raw.trim_start_matches('\u{feff}'))
            .map_err(|e| format!("Failed to parse MAA config: {e}"))?;
        let cur = j_str(&v, &["game_path"], "");
        if is_missing_or_stale_file(&cur) {
            j_set(&mut v, &["game_path"], json!(exe));
            let out = serde_json::to_string_pretty(&v)
                .map_err(|e| format!("Failed to serialize MAA config: {e}"))?;
            crate::http_client::atomic_write(maa_config_path, out.as_bytes())
                .map_err(|e| format!("Failed to write MAA config: {e}"))?;
            return Ok(true);
        }
        return Ok(false);
    }
    if maa_root.map(|r| r.exists()).unwrap_or(false) {
        if let Some(parent) = maa_config_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create Halcyon config folder: {e}"))?;
        }
        let mut defaults = MaaSettings::default();
        if let Some(exe) = valid_exe {
            defaults.game_path = exe.to_string();
        }
        let out = serde_json::to_string_pretty(&defaults)
            .map_err(|e| format!("Failed to serialize MAA defaults: {e}"))?;
        crate::http_client::atomic_write(maa_config_path, out.as_bytes())
            .map_err(|e| format!("Failed to write MAA defaults: {e}"))?;
        return Ok(true);
    }
    Ok(false)
}

/// Seed Halcyon's `nkas_config.json` on fresh NKAS installs, or non-destructively backfill
/// an empty/broken `game_path` when Halcyon has a valid `nikke.exe`.
pub(crate) fn ensure_nkas_runtime_config_at(
    nkas_config_path: &Path,
    nkas_root: Option<&Path>,
    detected_game_exe: Option<&str>,
) -> Result<bool, String> {
    let valid_exe = normalize_existing_file(detected_game_exe);
    if nkas_config_path.is_file() {
        let Some(exe) = valid_exe else {
            return Ok(false);
        };
        let raw = fs::read_to_string(nkas_config_path)
            .map_err(|e| format!("Failed to read NKAS config: {e}"))?;
        let mut v: Value = serde_json::from_str(raw.trim_start_matches('\u{feff}'))
            .map_err(|e| format!("Failed to parse NKAS config: {e}"))?;
        let cur = j_str(&v, &["game_path"], "");
        if is_missing_or_stale_file(&cur) {
            j_set(&mut v, &["game_path"], json!(exe));
            let out = serde_json::to_string_pretty(&v)
                .map_err(|e| format!("Failed to serialize NKAS config: {e}"))?;
            crate::http_client::atomic_write(nkas_config_path, out.as_bytes())
                .map_err(|e| format!("Failed to write NKAS config: {e}"))?;
            return Ok(true);
        }
        return Ok(false);
    }
    if nkas_root.map(|r| r.exists()).unwrap_or(false) {
        if let Some(parent) = nkas_config_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create Halcyon config folder: {e}"))?;
        }
        let mut defaults = NkasSettings::default();
        if let Some(exe) = valid_exe {
            defaults.game_path = exe.to_string();
        }
        let out = serde_json::to_string_pretty(&defaults)
            .map_err(|e| format!("Failed to serialize NKAS defaults: {e}"))?;
        crate::http_client::atomic_write(nkas_config_path, out.as_bytes())
            .map_err(|e| format!("Failed to write NKAS defaults: {e}"))?;
        return Ok(true);
    }
    Ok(false)
}

/// Seed Halcyon's `maafgo_config.json` (and MaaFgo's `config/mxu-MaaFgo.json`) on fresh
/// MaaFgo installs without overwriting existing user customizations.
pub(crate) fn ensure_maafgo_runtime_config_at(
    maafgo_config_path: &Path,
    maafgo_root: Option<&Path>,
) -> Result<bool, String> {
    let mut changed = false;
    let settings = if maafgo_config_path.is_file() {
        fs::read_to_string(maafgo_config_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<MaaFgoSettings>(&raw).ok())
            .unwrap_or_default()
    } else if maafgo_root.map(|r| r.exists()).unwrap_or(false) {
        if let Some(parent) = maafgo_config_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create Halcyon config folder: {e}"))?;
        }
        let defaults = MaaFgoSettings::default();
        let out = serde_json::to_string_pretty(&defaults)
            .map_err(|e| format!("Failed to serialize MaaFgo defaults: {e}"))?;
        crate::http_client::atomic_write(maafgo_config_path, out.as_bytes())
            .map_err(|e| format!("Failed to write MaaFgo defaults: {e}"))?;
        changed = true;
        defaults
    } else {
        return Ok(false);
    };

    if let Some(root) = maafgo_root.filter(|r| r.exists()) {
        let mxu_path = root.join("config").join("mxu-MaaFgo.json");
        if !mxu_path.is_file() {
            let _ = sync_mxu_maafgo_config_at(root, &settings)?;
            changed = true;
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
            let Some(root) = resolve_bettergi_root_dir() else {
                return Ok(false);
            };
            ensure_bettergi_runtime_config_at(&root, detected_exe.as_deref())
        }
        "StarRail" => {
            let Some(root) = resolve_march7th_root_dir() else {
                return Ok(false);
            };
            let cfg_changed = ensure_march7th_runtime_config_at(
                &root.join("config.yaml"),
                detected_exe.as_deref(),
            )?;
            let wrapper_changed =
                ensure_march7th_wrapper_at(&crate::setup_manager::bots_dir(), &root)
                    .unwrap_or(false);
            Ok(cfg_changed || wrapper_changed)
        }
        "ZenlessZoneZero" => {
            let Some(root) = resolve_onedragon_root_dir() else {
                return Ok(false);
            };
            let cfg_changed = ensure_onedragon_runtime_config_at(
                &root.join("config").join("01"),
                detected_exe.as_deref(),
            )?;
            let wrapper_changed =
                ensure_onedragon_wrapper_at(&crate::setup_manager::bots_dir(), &root)
                    .unwrap_or(false);
            Ok(cfg_changed || wrapper_changed)
        }
        "Endfield" => {
            let root = resolve_maaend_root_opt();
            ensure_maaend_runtime_config_at(
                &resolve_maaend_config_path(),
                root.as_deref(),
                detected_exe.as_deref(),
            )
        }
        "Arknights" => {
            let root = resolve_maa_root_opt();
            ensure_maa_runtime_config_at(
                &resolve_maa_config_path(),
                root.as_deref(),
                detected_exe.as_deref(),
            )
        }
        "Nikke" => {
            let root = resolve_nkas_root_opt();
            ensure_nkas_runtime_config_at(
                &resolve_nkas_config_path(),
                root.as_deref(),
                detected_exe.as_deref(),
            )
        }
        "FateGrandOrder" => {
            let root = resolve_maafgo_root_opt();
            ensure_maafgo_runtime_config_at(&resolve_maafgo_config_path(), root.as_deref())
        }
        _ => Ok(false),
    }
}

/// Backfill missing or broken `game_exe` paths and seed missing first-run configs across all
/// supported bots without clobbering existing valid configs.
/// Returns the list of game IDs whose bot config was updated.
pub fn sync_all_bot_game_paths_if_missing() -> Vec<String> {
    let mut updated = Vec::new();
    for game in [
        "GenshinImpact",
        "StarRail",
        "ZenlessZoneZero",
        "Endfield",
        "Arknights",
        "Nikke",
        "FateGrandOrder",
    ] {
        if matches!(ensure_bot_runtime_config_ready(game), Ok(true)) {
            updated.push(game.to_string());
        }
    }
    updated
}

fn save_maaend_to(path: &Path, settings_val: Value) -> Result<(), String> {
    let mut s: MaaEndSettings = serde_json::from_value(settings_val)
        .map_err(|e| format!("Invalid MaaEnd settings payload: {e}"))?;
    // Locked to Win32-Front (sole working Windows PC controller in MaaEnd).
    s.controller_mode = "Win32-Front".to_string();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create Halcyon config folder: {e}"))?;
    }
    let out = serde_json::to_string_pretty(&s)
        .map_err(|e| format!("Failed to serialize MaaEnd config: {e}"))?;
    crate::http_client::atomic_write(path, out.as_bytes())
        .map_err(|e| format!("Failed to write MaaEnd config: {e}"))
}

fn save_maaend_sync(settings_val: Value) -> Result<(), String> {
    let path = resolve_maaend_config_path();
    save_maaend_to(&path, settings_val)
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

fn is_maa_root_dir(dir: &Path) -> bool {
    dir.is_dir()
        && (dir.join("MAA.exe").is_file()
            || dir.join("MaaCore.dll").is_file()
            || dir.join("config").join("gui.json").is_file())
}

pub(crate) fn resolve_maa_root_from(
    custom_bot_exe: Option<&str>,
    bots_dir: &Path,
) -> Option<PathBuf> {
    if let Some(exe) = custom_bot_exe.map(str::trim).filter(|s| !s.is_empty()) {
        let candidates = bot_exe_candidate_dirs(exe, 2);
        if let Some(dir) = candidates.iter().find(|d| is_maa_root_dir(d)) {
            return Some(dir.clone());
        }
        if is_wrapper_script(exe) {
            if let Some(parent) = Path::new(exe).parent() {
                let sibling = parent.join("MAA");
                if is_maa_root_dir(&sibling) {
                    return Some(sibling);
                }
            }
        } else if Path::new(exe).is_file() {
            if let Some(parent) = Path::new(exe).parent() {
                return Some(parent.to_path_buf());
            }
        }
    }
    for cand in [
        bots_dir.join("MAA"),
        bots_dir.join("MAA").join("MAA"),
    ] {
        if is_maa_root_dir(&cand) {
            return Some(cand);
        }
    }
    None
}

pub(crate) fn resolve_maa_root_opt() -> Option<PathBuf> {
    let custom_exe = custom_bot_exe_for("Arknights");
    resolve_maa_root_from(custom_exe.as_deref(), &crate::setup_manager::bots_dir())
}

fn read_maa_from(
    config_path: &Path,
    maa_root: Option<&Path>,
    detected_game_exe: Option<&str>,
) -> Result<Value, String> {
    if !config_path.is_file() && maa_root.is_none() {
        return Ok(json!({
            "exists": false,
            "path": config_path.to_string_lossy(),
            "settings": null
        }));
    }
    if !config_path.is_file() && maa_root.is_some() {
        let _ = ensure_maa_runtime_config_at(config_path, maa_root, detected_game_exe);
    }
    let settings = if config_path.is_file() {
        fs::read_to_string(config_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<MaaSettings>(&raw).ok())
            .unwrap_or_default()
    } else {
        let mut defaults = MaaSettings::default();
        if let Some(exe) = normalize_existing_file(detected_game_exe) {
            defaults.game_path = exe.to_string();
        }
        defaults
    };
    Ok(json!({
        "exists": true,
        "path": config_path.to_string_lossy(),
        "settings": settings
    }))
}

fn read_maa_sync() -> Result<Value, String> {
    let path = resolve_maa_config_path();
    let root = resolve_maa_root_opt();
    let detected = crate::setup_manager::resolve_existing_game_exe_sync("Arknights");
    read_maa_from(&path, root.as_deref(), detected.as_deref())
}

fn save_maa_to(path: &Path, settings_val: Value) -> Result<(), String> {
    let s: MaaSettings = serde_json::from_value(settings_val)
        .map_err(|e| format!("Invalid MAA settings payload: {e}"))?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create Halcyon config folder: {e}"))?;
    }
    let out = serde_json::to_string_pretty(&s)
        .map_err(|e| format!("Failed to serialize MAA config: {e}"))?;
    crate::http_client::atomic_write(path, out.as_bytes())
        .map_err(|e| format!("Failed to write MAA config: {e}"))
}

fn save_maa_sync(settings_val: Value) -> Result<(), String> {
    let path = resolve_maa_config_path();
    save_maa_to(&path, settings_val)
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

fn is_nkas_root_dir(dir: &Path) -> bool {
    dir.is_dir()
        && [
            "nkas.exe",
            "NKAS.exe",
            "nkas-win-x64.exe",
            "gui.py",
            "nkas.py",
            "launcher.bat",
            "nkas.bat",
        ]
        .iter()
        .any(|m| dir.join(m).is_file())
}

pub(crate) fn resolve_nkas_root_from(
    custom_bot_exe: Option<&str>,
    bots_dir: &Path,
) -> Option<PathBuf> {
    if let Some(exe) = custom_bot_exe.map(str::trim).filter(|s| !s.is_empty()) {
        let candidates = bot_exe_candidate_dirs(exe, 2);
        if let Some(dir) = candidates.iter().find(|d| is_nkas_root_dir(d)) {
            return Some(dir.clone());
        }
        if is_wrapper_script(exe) {
            if let Some(parent) = Path::new(exe).parent() {
                let sibling = parent.join("NKAS");
                if is_nkas_root_dir(&sibling) {
                    return Some(sibling);
                }
            }
        } else if Path::new(exe).is_file() {
            if let Some(parent) = Path::new(exe).parent() {
                return Some(parent.to_path_buf());
            }
        }
    }
    let base = bots_dir.join("NKAS");
    if is_nkas_root_dir(&base) {
        return Some(base);
    }
    let mut subdirs: Vec<PathBuf> = fs::read_dir(&base)
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_dir())
        .collect();
    subdirs.sort();
    for p in subdirs {
        if is_nkas_root_dir(&p) {
            return Some(p);
        }
    }
    None
}

pub(crate) fn resolve_nkas_root_opt() -> Option<PathBuf> {
    let custom_exe = custom_bot_exe_for("Nikke");
    resolve_nkas_root_from(custom_exe.as_deref(), &crate::setup_manager::bots_dir())
}

fn read_nkas_from(
    config_path: &Path,
    nkas_root: Option<&Path>,
    detected_game_exe: Option<&str>,
) -> Result<Value, String> {
    if !config_path.is_file() && nkas_root.is_none() {
        return Ok(json!({
            "exists": false,
            "path": config_path.to_string_lossy(),
            "settings": null
        }));
    }
    if !config_path.is_file() && nkas_root.is_some() {
        let _ = ensure_nkas_runtime_config_at(config_path, nkas_root, detected_game_exe);
    }
    let settings = if config_path.is_file() {
        fs::read_to_string(config_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<NkasSettings>(&raw).ok())
            .unwrap_or_default()
    } else {
        let mut defaults = NkasSettings::default();
        if let Some(exe) = normalize_existing_file(detected_game_exe) {
            defaults.game_path = exe.to_string();
        }
        defaults
    };
    Ok(json!({
        "exists": true,
        "path": config_path.to_string_lossy(),
        "settings": settings
    }))
}

fn read_nkas_sync() -> Result<Value, String> {
    let path = resolve_nkas_config_path();
    let root = resolve_nkas_root_opt();
    let detected = crate::setup_manager::resolve_existing_game_exe_sync("Nikke");
    read_nkas_from(&path, root.as_deref(), detected.as_deref())
}

fn save_nkas_to(path: &Path, settings_val: Value) -> Result<(), String> {
    let s: NkasSettings = serde_json::from_value(settings_val)
        .map_err(|e| format!("Invalid NKAS settings payload: {e}"))?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create Halcyon config folder: {e}"))?;
    }
    let out = serde_json::to_string_pretty(&s)
        .map_err(|e| format!("Failed to serialize NKAS config: {e}"))?;
    crate::http_client::atomic_write(path, out.as_bytes())
        .map_err(|e| format!("Failed to write NKAS config: {e}"))
}

fn save_nkas_sync(settings_val: Value) -> Result<(), String> {
    let path = resolve_nkas_config_path();
    save_nkas_to(&path, settings_val)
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
    pub apple_refill_fallback: bool,
    pub event_entry_index: String,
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
            apple_refill_fallback: false,
            event_entry_index: "1".to_string(),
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

fn is_maafgo_root_dir(dir: &Path) -> bool {
    dir.is_dir()
        && (dir.join("MaaFgo.exe").is_file()
            || dir.join("mxu.exe").is_file()
            || dir.join("MFAAvalonia.exe").is_file()
            || dir.join("MaaPiCli.exe").is_file()
            || dir.join("config").join("mxu-MaaFgo.json").is_file())
}

pub(crate) fn resolve_maafgo_root_from(
    custom_bot_exe: Option<&str>,
    bots_dir: &Path,
) -> Option<PathBuf> {
    if let Some(exe) = custom_bot_exe.map(str::trim).filter(|s| !s.is_empty()) {
        let candidates = bot_exe_candidate_dirs(exe, 2);
        if let Some(dir) = candidates.iter().find(|d| is_maafgo_root_dir(d)) {
            return Some(dir.clone());
        }
        if is_wrapper_script(exe) {
            if let Some(parent) = Path::new(exe).parent() {
                let sibling = parent.join("MaaFgo");
                if is_maafgo_root_dir(&sibling) {
                    return Some(sibling);
                }
            }
        } else if Path::new(exe).is_file() {
            if let Some(parent) = Path::new(exe).parent() {
                return Some(parent.to_path_buf());
            }
        }
    }
    let default_root = bots_dir.join("MaaFgo");
    if is_maafgo_root_dir(&default_root) {
        return Some(default_root);
    }
    None
}

pub(crate) fn resolve_maafgo_root_opt() -> Option<PathBuf> {
    let custom_exe = custom_bot_exe_for("FateGrandOrder");
    resolve_maafgo_root_from(custom_exe.as_deref(), &crate::setup_manager::bots_dir())
}

fn resolve_maafgo_root() -> PathBuf {
    resolve_maafgo_root_opt().unwrap_or_else(|| crate::setup_manager::bots_dir().join("MaaFgo"))
}

fn resolve_maafgo_battle_dir() -> PathBuf {
    resolve_maafgo_root().join("config").join("Battle")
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
pub(crate) fn sync_mxu_maafgo_config_at(
    maafgo_root: &Path,
    s: &MaaFgoSettings,
) -> Result<PathBuf, String> {
    let mxu_path = maafgo_root.join("config").join("mxu-MaaFgo.json");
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
    if apple_case != "none" {
        battle_opts.insert(
            "消耗完后吃其他苹果".to_string(),
            mxu_switch(s.apple_refill_fallback),
        );
    }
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
        let event_entry_idx = s
            .event_entry_index
            .trim()
            .parse::<u32>()
            .ok()
            .filter(|&n| n >= 1)
            .unwrap_or(1)
            .to_string();
        battle_opts.insert(
            "活动处于主界面第几个".to_string(),
            mxu_input("event_entry_index", &event_entry_idx),
        );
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

fn read_maafgo_from(config_path: &Path, maafgo_root: Option<&Path>) -> Result<Value, String> {
    if !config_path.is_file() && maafgo_root.is_none() {
        return Ok(json!({
            "exists": false,
            "path": config_path.to_string_lossy(),
            "settings": null
        }));
    }
    if !config_path.is_file() && maafgo_root.is_some() {
        let _ = ensure_maafgo_runtime_config_at(config_path, maafgo_root);
    }
    let settings = if config_path.is_file() {
        fs::read_to_string(config_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<MaaFgoSettings>(&raw).ok())
            .unwrap_or_default()
    } else {
        MaaFgoSettings::default()
    };
    Ok(json!({
        "exists": true,
        "path": config_path.to_string_lossy(),
        "settings": settings
    }))
}

fn read_maafgo_sync() -> Result<Value, String> {
    let path = resolve_maafgo_config_path();
    let root = resolve_maafgo_root_opt();
    read_maafgo_from(&path, root.as_deref())
}

fn save_maafgo_to(
    path: &Path,
    maafgo_root: Option<&Path>,
    settings_val: Value,
) -> Result<(), String> {
    let s: MaaFgoSettings = serde_json::from_value(settings_val)
        .map_err(|e| format!("Invalid MaaFgo settings payload: {e}"))?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create Halcyon config folder: {e}"))?;
    }
    let out = serde_json::to_string_pretty(&s)
        .map_err(|e| format!("Failed to serialize MaaFgo config: {e}"))?;
    crate::http_client::atomic_write(path, out.as_bytes())
        .map_err(|e| format!("Failed to write MaaFgo config: {e}"))?;

    // Also sync directly into MaaFgo's MXU instance config if MaaFgo folder exists
    if let Some(root) = maafgo_root.filter(|r| r.exists()) {
        let _ = sync_mxu_maafgo_config_at(root, &s);
    }
    Ok(())
}

fn save_maafgo_sync(settings_val: Value) -> Result<(), String> {
    let path = resolve_maafgo_config_path();
    let root = resolve_maafgo_root();
    save_maafgo_to(&path, Some(&root), settings_val)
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
        //    MUST preserve linkedStartEnabled, autoEnterGameEnabled, valid installPath, and custom keys
        //    while auto-enforcing locked visual/capture/OCR requirements.
        let custom_exe = dir.join("CustomGenshin.exe");
        fs::write(&custom_exe, b"stub2").unwrap();
        let custom_str = custom_exe.to_string_lossy().to_string();
        fs::write(
            &cfg_path,
            serde_json::to_string_pretty(&json!({
                "genshinStartConfig": {
                    "installPath": custom_str,
                    "linkedStartEnabled": false,
                    "autoEnterGameEnabled": false,
                    "autoDisableGenshinHdrEnabled": true
                },
                "otherConfig": {
                    "gameCultureInfoName": "zh-Hans"
                },
                "captureMode": "BitBlt",
                "autoFixWin11BitBlt": true,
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
        assert_eq!(preserved["autoFixWin11BitBlt"], true);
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

        // 2. OneDragon config/01/game_account.yml: stale path + legacy `en` language -> healed to `cn` + valid path, comments preserved
        let od_dir = dir.join("od_01");
        fs::create_dir_all(&od_dir).unwrap();
        let od_account_yml = od_dir.join("game_account.yml");
        fs::write(
            &od_account_yml,
            "platform: PC\ngame_language: en\ngame_path: 'Z:\\Old\\ZenlessZoneZero.exe' # zzz\n",
        )
        .unwrap();
        assert!(ensure_onedragon_runtime_config_at(&od_dir, Some(&zzz_str)).unwrap());
        let od_after = fs::read_to_string(&od_account_yml).unwrap();
        let od_map = parse_yaml_top_level(&od_after);
        assert_eq!(od_map.get("game_language").map(String::as_str), Some("cn"));
        assert_eq!(od_map.get("game_path").map(String::as_str), Some(zzz_str.as_str()));
        assert!(od_after.contains("# zzz"));
        assert!(!ensure_onedragon_runtime_config_at(&od_dir, Some(&zzz_str)).unwrap());

        // 2a. Existing game_account.yml with VALID game_path but `game_language: en` MUST still auto-heal to `cn`
        fs::write(
            &od_account_yml,
            format!("platform: PC\ngame_language: en\ngame_region: asia\ngame_path: '{zzz_str}'\n"),
        )
        .unwrap();
        assert!(ensure_onedragon_runtime_config_at(&od_dir, Some(&zzz_str)).unwrap());
        let od_healed = fs::read_to_string(&od_account_yml).unwrap();
        let od_healed_map = parse_yaml_top_level(&od_healed);
        assert_eq!(od_healed_map.get("game_language").map(String::as_str), Some("cn"));
        assert_eq!(od_healed_map.get("game_region").map(String::as_str), Some("asia"));
        assert_eq!(od_healed_map.get("game_path").map(String::as_str), Some(zzz_str.as_str()));
        assert!(!ensure_onedragon_runtime_config_at(&od_dir, Some(&zzz_str)).unwrap());

        // 2b. Legacy Halcyon config/01/game.yml (when game_account.yml is missing) migrates into game_account.yml with locked `cn`
        let od_legacy_dir = dir.join("od_legacy_01");
        fs::create_dir_all(&od_legacy_dir).unwrap();
        fs::write(
            od_legacy_dir.join("game.yml"),
            format!("game_language: en\ngame_region: america\ngame_path: '{zzz_str}'\n"),
        )
        .unwrap();
        assert!(ensure_onedragon_runtime_config_at(&od_legacy_dir, None).unwrap());
        let migrated_raw = fs::read_to_string(od_legacy_dir.join("game_account.yml")).unwrap();
        let migrated_map = parse_yaml_top_level(&migrated_raw);
        assert_eq!(migrated_map.get("platform").map(String::as_str), Some("PC"));
        assert_eq!(migrated_map.get("game_language").map(String::as_str), Some("cn"));
        assert_eq!(migrated_map.get("game_region").map(String::as_str), Some("us"));
        assert_eq!(migrated_map.get("game_path").map(String::as_str), Some(zzz_str.as_str()));
        assert!(!ensure_onedragon_runtime_config_at(&od_legacy_dir, None).unwrap());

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

    #[test]
    fn onedragon_resolution_and_fresh_install_seeding() {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_od_resolve_seed_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        let bots_dir = dir.join("bots");
        fs::create_dir_all(bots_dir.join("OneDragon-Env")).unwrap();
        let zzz_exe = dir.join("ZenlessZoneZero.exe");
        fs::write(&zzz_exe, b"stub").unwrap();
        let zzz_str = zzz_exe.to_string_lossy().to_string();

        // 1. Absent OneDragon (empty OneDragon-Env dir) MUST return exists: false
        assert!(resolve_onedragon_root_from(None, &bots_dir).is_none());
        let absent = read_onedragon_from(None, &bots_dir, Some(&zzz_str)).unwrap();
        assert_eq!(absent["exists"], false);
        assert!(absent["settings"].is_null());

        // 2. Fresh OneDragon install in OneDragon-Env\ZenlessZoneZero-OneDragon-v2.9.0 without config\01
        let od_root = bots_dir
            .join("OneDragon-Env")
            .join("ZenlessZoneZero-OneDragon-v2.9.0");
        fs::create_dir_all(&od_root).unwrap();
        fs::write(od_root.join("OneDragon-RuntimeLauncher.exe"), b"stub").unwrap();
        let wrapper = bots_dir.join("run_zzz_onedragon.cmd");
        fs::write(&wrapper, b"@echo off\r\n").unwrap();
        let wrapper_str = wrapper.to_string_lossy().to_string();

        assert_eq!(
            resolve_onedragon_root_from(Some(&wrapper_str), &bots_dir),
            Some(od_root.clone())
        );
        let fresh_read =
            read_onedragon_from(Some(&wrapper_str), &bots_dir, Some(&zzz_str)).unwrap();
        assert_eq!(fresh_read["exists"], true);
        assert_eq!(fresh_read["settings"]["game_language"], "cn");
        assert_eq!(fresh_read["settings"]["game_region"], "asia");
        assert_eq!(fresh_read["settings"]["game_path"], zzz_str);
        assert!(od_root.join("config").join("01").join("game_account.yml").is_file());

        // 3. Custom bot_exe nested inside a custom OneDragon root (2 ancestors up, no config\01 yet)
        let custom_root = dir.join("CustomOneDragon");
        let nested_cmd = custom_root.join("tools").join("bin").join("launch.cmd");
        fs::create_dir_all(nested_cmd.parent().unwrap()).unwrap();
        fs::write(&nested_cmd, b"@echo off\r\n").unwrap();
        fs::write(custom_root.join("OneDragon-Launcher.exe"), b"stub").unwrap();
        let nested_str = nested_cmd.to_string_lossy().to_string();

        assert_eq!(
            resolve_onedragon_root_from(Some(&nested_str), &bots_dir),
            Some(custom_root.clone())
        );
        // Attempting to save `"game_language": "en"` MUST still write `"cn"` on disk and on read-back
        let save_payload = json!({
            "game_language": "en",
            "game_region": "america",
            "game_path": zzz_str,
            "charge_plan_loop": true,
            "restore_charge": "不使用",
            "charge_category": "",
            "charge_mission_type": "",
            "charge_mission_name": "",
            "apps": [{ "app_id": "email", "enabled": true }]
        });
        save_onedragon_to(Some(&nested_str), &bots_dir, save_payload).unwrap();
        let custom_account_raw =
            fs::read_to_string(custom_root.join("config").join("01").join("game_account.yml"))
                .unwrap();
        assert_eq!(
            parse_yaml_top_level(&custom_account_raw)
                .get("game_language")
                .map(String::as_str),
            Some("cn")
        );
        let custom_read = read_onedragon_from(Some(&nested_str), &bots_dir, None).unwrap();
        assert_eq!(custom_read["exists"], true);
        assert_eq!(custom_read["settings"]["game_language"], "cn");
        assert_eq!(custom_read["settings"]["game_region"], "us");
        assert_eq!(custom_read["settings"]["game_path"], zzz_str);
        assert!(custom_root
            .join("config")
            .join("01")
            .join("game_account.yml")
            .is_file());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn all_sibling_bots_fresh_install_seeding_and_absent_detection() {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_all_bots_seed_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        let bots_dir = dir.join("bots");
        let data_dir = dir.join("data");
        fs::create_dir_all(&bots_dir).unwrap();
        fs::create_dir_all(&data_dir).unwrap();

        let gi_exe = dir.join("GenshinImpact.exe");
        let hsr_exe = dir.join("StarRail.exe");
        let ef_exe = dir.join("Endfield.exe");
        let ak_exe = dir.join("Arknights.exe");
        let nikke_exe = dir.join("nikke.exe");
        for p in [&gi_exe, &hsr_exe, &ef_exe, &ak_exe, &nikke_exe] {
            fs::write(p, b"stub").unwrap();
        }
        let gi_s = gi_exe.to_string_lossy().to_string();
        let hsr_s = hsr_exe.to_string_lossy().to_string();
        let ef_s = ef_exe.to_string_lossy().to_string();
        let ak_s = ak_exe.to_string_lossy().to_string();
        let nikke_s = nikke_exe.to_string_lossy().to_string();

        // 1. Absent bots MUST all report exists: false and create no config files
        assert_eq!(read_bettergi_from(None, &bots_dir, Some(&gi_s)).unwrap()["exists"], false);
        assert_eq!(read_march7th_from(None, &bots_dir, Some(&hsr_s)).unwrap()["exists"], false);
        let maaend_cfg = data_dir.join("maaend_config.json");
        let maa_cfg = data_dir.join("maa_config.json");
        let nkas_cfg = data_dir.join("nkas_config.json");
        let maafgo_cfg = data_dir.join("maafgo_config.json");
        assert_eq!(read_maaend_from(&maaend_cfg, None, Some(&ef_s)).unwrap()["exists"], false);
        assert_eq!(read_maa_from(&maa_cfg, None, Some(&ak_s)).unwrap()["exists"], false);
        assert_eq!(read_nkas_from(&nkas_cfg, None, Some(&nikke_s)).unwrap()["exists"], false);
        assert_eq!(read_maafgo_from(&maafgo_cfg, None).unwrap()["exists"], false);
        assert!(!maaend_cfg.exists() && !maa_cfg.exists() && !nkas_cfg.exists() && !maafgo_cfg.exists());

        // 2. BetterGI fresh install (flat BetterGI\BetterGI.exe, no User\config.json)
        let bgi_root = bots_dir.join("BetterGI");
        fs::create_dir_all(&bgi_root).unwrap();
        fs::write(bgi_root.join("BetterGI.exe"), b"stub").unwrap();
        let bgi_res = read_bettergi_from(None, &bots_dir, Some(&gi_s)).unwrap();
        assert_eq!(bgi_res["exists"], true);
        assert_eq!(bgi_res["settings"]["install_path"], gi_s);
        assert!(bgi_root.join("User").join("config.json").is_file());

        // 3. March7thAssistant fresh install via custom bot_exe (no config.yaml yet)
        let m7a_custom = dir.join("CustomM7A");
        fs::create_dir_all(&m7a_custom).unwrap();
        let m7a_exe = m7a_custom.join("March7th Assistant.exe");
        fs::write(&m7a_exe, b"stub").unwrap();
        let m7a_exe_s = m7a_exe.to_string_lossy().to_string();
        let m7a_res = read_march7th_from(Some(&m7a_exe_s), &bots_dir, Some(&hsr_s)).unwrap();
        assert_eq!(m7a_res["exists"], true);
        assert_eq!(m7a_res["settings"]["game_path"], hsr_s);
        assert!(m7a_custom.join("config.yaml").is_file());

        // 4. MaaEnd fresh install via .cmd wrapper pointing to sibling MaaEnd dir
        let maaend_root = bots_dir.join("MaaEnd");
        fs::create_dir_all(&maaend_root).unwrap();
        fs::write(maaend_root.join("MaaEnd.exe"), b"stub").unwrap();
        let ef_cmd = bots_dir.join("run_endfield_dailies.cmd");
        fs::write(&ef_cmd, b"@echo off\r\n").unwrap();
        let ef_cmd_s = ef_cmd.to_string_lossy().to_string();
        let resolved_ef = resolve_maaend_root_from(Some(&ef_cmd_s), &bots_dir);
        assert_eq!(resolved_ef, Some(maaend_root.clone()));
        let ef_res =
            read_maaend_from(&maaend_cfg, resolved_ef.as_deref(), Some(&ef_s)).unwrap();
        assert_eq!(ef_res["exists"], true);
        assert_eq!(ef_res["settings"]["game_path"], ef_s);
        assert!(maaend_cfg.is_file());

        // 5. MAA fresh install
        let maa_root = bots_dir.join("MAA");
        fs::create_dir_all(&maa_root).unwrap();
        fs::write(maa_root.join("MAA.exe"), b"stub").unwrap();
        let resolved_maa = resolve_maa_root_from(None, &bots_dir);
        assert_eq!(resolved_maa, Some(maa_root));
        let maa_res = read_maa_from(&maa_cfg, resolved_maa.as_deref(), Some(&ak_s)).unwrap();
        assert_eq!(maa_res["exists"], true);
        assert_eq!(maa_res["settings"]["game_path"], ak_s);
        assert!(maa_cfg.is_file());

        // 6. NKAS fresh install inside versioned subdir bots\NKAS\NKAS_v1
        let nkas_root = bots_dir.join("NKAS").join("NKAS_v1");
        fs::create_dir_all(&nkas_root).unwrap();
        fs::write(nkas_root.join("nkas.exe"), b"stub").unwrap();
        let resolved_nkas = resolve_nkas_root_from(None, &bots_dir);
        assert_eq!(resolved_nkas, Some(nkas_root));
        let nkas_res =
            read_nkas_from(&nkas_cfg, resolved_nkas.as_deref(), Some(&nikke_s)).unwrap();
        assert_eq!(nkas_res["exists"], true);
        assert_eq!(nkas_res["settings"]["game_path"], nikke_s);
        assert!(nkas_cfg.is_file());

        // 7. MaaFgo fresh install via .cmd wrapper -> seeds maafgo_config.json & mxu-MaaFgo.json
        let maafgo_root = bots_dir.join("MaaFgo");
        fs::create_dir_all(&maafgo_root).unwrap();
        fs::write(maafgo_root.join("MaaFgo.exe"), b"stub").unwrap();
        let fgo_cmd = bots_dir.join("run_fgo_dailies.cmd");
        fs::write(&fgo_cmd, b"@echo off\r\n").unwrap();
        let fgo_cmd_s = fgo_cmd.to_string_lossy().to_string();
        let resolved_fgo = resolve_maafgo_root_from(Some(&fgo_cmd_s), &bots_dir);
        assert_eq!(resolved_fgo, Some(maafgo_root.clone()));
        let fgo_res = read_maafgo_from(&maafgo_cfg, resolved_fgo.as_deref()).unwrap();
        assert_eq!(fgo_res["exists"], true);
        assert!(maafgo_cfg.is_file());
        assert!(maafgo_root.join("config").join("mxu-MaaFgo.json").is_file());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn onedragon_wrapper_seeds_repairs_legacy_gui_and_preserves_custom_scripts() {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_test_onedragon_wrapper_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        let bots_dir = dir.join("bots");
        let od_root = bots_dir.join("OneDragon-Env").join("ZenlessZoneZero-OneDragon");
        fs::create_dir_all(&od_root).unwrap();
        fs::write(od_root.join("OneDragon-RuntimeLauncher.exe"), b"stub").unwrap();
        let wrapper = bots_dir.join("run_zzz_onedragon.cmd");

        // 1. Fresh install creates wrapper passing -o --close-game
        assert!(ensure_onedragon_wrapper_at(&bots_dir, &od_root).unwrap());
        let created = fs::read_to_string(&wrapper).unwrap();
        assert!(created.contains("\"OneDragon-RuntimeLauncher.exe\" -o --close-game %*"));
        assert!(!created.contains("start \"\" /wait"));

        // 2. Idempotent once fixed
        assert!(!ensure_onedragon_wrapper_at(&bots_dir, &od_root).unwrap());

        // 3. Repairs broken legacy v0.6.x wrapper that opened GUI without -o
        let legacy = "@echo off\r\ncd /d \"C:\\Halcyon\\bots\\OneDragon-Env\\ZenlessZoneZero-OneDragon\"\r\nif exist \"OneDragon-RuntimeLauncher.exe\" (\r\n  start \"\" /wait \"OneDragon-RuntimeLauncher.exe\" %*\r\n) else (\r\n  start \"\" /wait \"OneDragon-Launcher.exe\" %*\r\n)\r\n";
        fs::write(&wrapper, legacy).unwrap();
        assert!(ensure_onedragon_wrapper_at(&bots_dir, &od_root).unwrap());
        let repaired = fs::read_to_string(&wrapper).unwrap();
        assert!(repaired.contains("\"OneDragon-RuntimeLauncher.exe\" -o --close-game %*"));

        // 4. Preserves custom python source launcher wrapper untouched
        let custom = "@echo off\r\n\"%OD%\\.venv\\Scripts\\python.exe\" \"%OD%\\src\\zzz_od\\application\\zzz_application_launcher.py\" -c\r\n";
        fs::write(&wrapper, custom).unwrap();
        assert!(!ensure_onedragon_wrapper_at(&bots_dir, &od_root).unwrap());
        assert_eq!(fs::read_to_string(&wrapper).unwrap(), custom);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn march7th_wrapper_seeds_once_and_preserves_existing() {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_test_march7th_wrapper_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        let bots_dir = dir.join("bots");
        let m7a_root = bots_dir.join("March7thAssistant").join("March7thAssistant_full");
        fs::create_dir_all(&m7a_root).unwrap();
        fs::write(m7a_root.join("m7a.exe"), b"stub").unwrap();
        let wrapper = bots_dir.join("run_hsr_dailies.cmd");

        assert!(ensure_march7th_wrapper_at(&bots_dir, &m7a_root).unwrap());
        let created = fs::read_to_string(&wrapper).unwrap();
        assert!(created.contains("\"m7a.exe\" power --after-finish None"));
        assert!(created.contains("\"m7a.exe\" daily --after-finish None"));

        let custom = "@echo off\r\necho custom\r\n";
        fs::write(&wrapper, custom).unwrap();
        assert!(!ensure_march7th_wrapper_at(&bots_dir, &m7a_root).unwrap());
        assert_eq!(fs::read_to_string(&wrapper).unwrap(), custom);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn bettergi_and_maaend_auto_enforce_locked_visual_and_control_settings() {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_test_locked_bot_cfg_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        // 1. BetterGI: auto-heals drifted language/HDR/capture settings on ensure AND enforces on save
        let bgi_root = dir.join("BetterGI");
        let bgi_user = bgi_root.join("User");
        fs::create_dir_all(&bgi_user).unwrap();
        let gi_exe = dir.join("GenshinImpact.exe");
        fs::write(&gi_exe, b"stub").unwrap();
        let gi_str = gi_exe.to_string_lossy().to_string();

        let drifted_bgi = json!({
            "genshinStartConfig": {
                "installPath": gi_str,
                "linkedStartEnabled": true,
                "autoEnterGameEnabled": true,
                "autoDisableGenshinHdrEnabled": false
            },
            "otherConfig": {
                "gameCultureInfoName": "en"
            },
            "captureMode": "WindowsGraphicsCapture",
            "autoFixWin11BitBlt": false,
            "selectedOneDragonFlowConfigName": "默认配置"
        });
        fs::write(
            bgi_user.join("config.json"),
            serde_json::to_string_pretty(&drifted_bgi).unwrap(),
        )
        .unwrap();

        assert!(ensure_bettergi_runtime_config_at(&bgi_root, Some(&gi_str)).unwrap());
        let healed_bgi: Value =
            serde_json::from_str(&fs::read_to_string(bgi_user.join("config.json")).unwrap())
                .unwrap();
        assert_eq!(healed_bgi["genshinStartConfig"]["autoDisableGenshinHdrEnabled"], true);
        assert_eq!(healed_bgi["otherConfig"]["gameCultureInfoName"], "zh-Hans");
        assert_eq!(healed_bgi["captureMode"], "BitBlt");
        assert_eq!(healed_bgi["autoFixWin11BitBlt"], true);
        assert!(!ensure_bettergi_runtime_config_at(&bgi_root, Some(&gi_str)).unwrap());

        let mut bgi_payload = read_bettergi_from_user_dir(&bgi_user).unwrap()["settings"].clone();
        bgi_payload["auto_disable_hdr"] = json!(false);
        bgi_payload["capture_mode"] = json!("WindowsGraphicsCapture");
        bgi_payload["auto_fix_win11_bitblt"] = json!(false);
        save_bettergi_to_user_dir(&bgi_user, bgi_payload).unwrap();
        let saved_bgi: Value =
            serde_json::from_str(&fs::read_to_string(bgi_user.join("config.json")).unwrap())
                .unwrap();
        assert_eq!(saved_bgi["genshinStartConfig"]["autoDisableGenshinHdrEnabled"], true);
        assert_eq!(saved_bgi["otherConfig"]["gameCultureInfoName"], "zh-Hans");
        assert_eq!(saved_bgi["captureMode"], "BitBlt");
        assert_eq!(saved_bgi["autoFixWin11BitBlt"], true);

        // 2. MaaEnd: auto-heals deprecated Win32-Window-Background on ensure AND enforces Win32-Front on save
        let ef_exe = dir.join("Endfield.exe");
        fs::write(&ef_exe, b"stub").unwrap();
        let ef_str = ef_exe.to_string_lossy().to_string();
        let maaend_cfg = dir.join("maaend_config.json");
        let mut drifted_ef = MaaEndSettings::default();
        drifted_ef.game_path = ef_str.clone();
        drifted_ef.controller_mode = "Win32-Window-Background".to_string();
        fs::write(&maaend_cfg, serde_json::to_string_pretty(&drifted_ef).unwrap()).unwrap();

        assert!(ensure_maaend_runtime_config_at(&maaend_cfg, None, Some(&ef_str)).unwrap());
        let healed_ef: MaaEndSettings =
            serde_json::from_str(&fs::read_to_string(&maaend_cfg).unwrap()).unwrap();
        assert_eq!(healed_ef.controller_mode, "Win32-Front");
        assert!(!ensure_maaend_runtime_config_at(&maaend_cfg, None, Some(&ef_str)).unwrap());

        let mut bad_save = drifted_ef;
        bad_save.controller_mode = "Win32-Window".to_string();
        save_maaend_to(&maaend_cfg, serde_json::to_value(&bad_save).unwrap()).unwrap();
        let saved_ef: MaaEndSettings =
            serde_json::from_str(&fs::read_to_string(&maaend_cfg).unwrap()).unwrap();
        assert_eq!(saved_ef.controller_mode, "Win32-Front");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn onedragon_fresh_install_populates_modules_and_persists_all_fields_roundtrip() {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_od_fresh_roundtrip_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        let bots_dir = dir.join("bots");
        let od_root = bots_dir
            .join("OneDragon-Env")
            .join("ZenlessZoneZero-OneDragon-v2.6.1");
        fs::create_dir_all(&od_root).unwrap();
        fs::write(od_root.join("OneDragon-Launcher.exe"), b"stub").unwrap();
        let zzz_exe = dir.join("ZenlessZoneZero.exe");
        fs::write(&zzz_exe, b"stub").unwrap();
        let zzz_str = zzz_exe.to_string_lossy().to_string();

        // 1. Fresh install (no config/01 or one_dragon/ at all) -> returns non-empty default apps + starter charge plan
        let fresh = read_onedragon_from(None, &bots_dir, Some(&zzz_str)).unwrap();
        assert_eq!(fresh["exists"], true);
        let fresh_settings: OneDragonSettings =
            serde_json::from_value(fresh["settings"].clone()).unwrap();
        assert!(!fresh_settings.apps.is_empty(), "fresh install must populate default modules");
        assert!(fresh_settings.apps.iter().any(|a| a.app_id == "charge_plan" && a.enabled));
        assert!(fresh_settings.apps.iter().any(|a| a.app_id == "daily_signin" && a.enabled));
        assert!(fresh_settings.apps.iter().any(|a| a.app_id == "coffee" && a.enabled));
        assert_eq!(fresh_settings.charge_category, "区域巡防");
        assert_eq!(fresh_settings.charge_mission_type, "迅脊与裂爪");
        assert!(od_root.join("config").join("01").join("one_dragon").join("_group.yml").is_file());
        assert!(od_root.join("config").join("01").join("one_dragon").join("charge_plan.yml").is_file());

        // 2. Save directly onto a brand-new root with NO one_dragon/ dir at all (tests silent-skip regression!)
        let fresh2_root = dir.join("FreshOneDragonSaveFirst");
        fs::create_dir_all(&fresh2_root).unwrap();
        let fresh2_exe = fresh2_root.join("OneDragon-Launcher.exe");
        fs::write(&fresh2_exe, b"stub").unwrap();
        let fresh2_exe_s = fresh2_exe.to_string_lossy().to_string();

        let mut mutated = fresh_settings;
        mutated.game_region = "eu".to_string();
        mutated.game_path = zzz_str.clone();
        mutated.charge_plan_loop = false;
        mutated.restore_charge = "使用储蓄电量".to_string();
        mutated.charge_category = "实战模拟室".to_string();
        mutated.charge_mission_type = "基础材料".to_string();
        mutated.charge_mission_name = "调查专项".to_string();
        mutated.apps[0].enabled = false;
        mutated.apps.push(OneDragonAppToggle {
            app_id: "notorious_hunt".to_string(),
            enabled: true,
        });

        save_onedragon_to(
            Some(&fresh2_exe_s),
            &bots_dir,
            serde_json::to_value(&mutated).unwrap(),
        )
        .unwrap();

        let charge_path = fresh2_root
            .join("config")
            .join("01")
            .join("one_dragon")
            .join("charge_plan.yml");
        assert!(charge_path.is_file(), "save_onedragon_to must create charge_plan.yml on fresh install");
        let charge_raw = fs::read_to_string(&charge_path).unwrap();
        assert!(charge_raw.contains("tab_name: 训练"));
        assert!(charge_raw.contains("auto_battle_config: 全配队通用"));
        assert!(charge_raw.contains("card_num: 默认数量"));

        let read_back = read_onedragon_from(Some(&fresh2_exe_s), &bots_dir, None).unwrap();
        let back: OneDragonSettings =
            serde_json::from_value(read_back["settings"].clone()).unwrap();
        assert_eq!(back.game_language, "cn");
        assert_eq!(back.game_region, "eu");
        assert_eq!(back.game_path, zzz_str);
        assert!(!back.charge_plan_loop);
        assert_eq!(back.restore_charge, "使用储蓄电量");
        assert_eq!(back.charge_category, "实战模拟室");
        assert_eq!(back.charge_mission_type, "基础材料");
        assert_eq!(back.charge_mission_name, "调查专项");
        assert_eq!(back.apps.len(), mutated.apps.len());
        assert!(!back.apps[0].enabled);
        assert!(back.apps.iter().any(|a| a.app_id == "notorious_hunt" && a.enabled));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn onedragon_empty_plan_list_empty_group_and_yaml_order_handling() {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_od_edge_cases_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        let bots_dir = dir.join("bots");
        let od_root = bots_dir.join("OneDragon");
        let one_dragon_dir = od_root.join("config").join("01").join("one_dragon");
        fs::create_dir_all(&one_dragon_dir).unwrap();
        fs::write(od_root.join("OneDragon-Launcher.exe"), b"stub").unwrap();

        // 1. Existing charge_plan.yml with `plan_list: []` and empty `_group.yml` (`app_list:\n`)
        fs::write(
            one_dragon_dir.join("charge_plan.yml"),
            "loop: true\nrestore_charge: 不使用\nplan_list: []\n",
        )
        .unwrap();
        fs::write(one_dragon_dir.join("_group.yml"), "app_list:\n").unwrap();

        let healed_read = read_onedragon_from(None, &bots_dir, None).unwrap();
        let mut s: OneDragonSettings =
            serde_json::from_value(healed_read["settings"].clone()).unwrap();
        assert!(
            !s.apps.is_empty(),
            "empty _group.yml must be healed with default modules"
        );

        // Saving into `plan_list: []` must insert the first ChargePlanItem cleanly
        s.charge_category = "专业挑战室".to_string();
        s.charge_mission_type = "伐木机".to_string();
        s.charge_mission_name = String::new();
        s.restore_charge = "使用以太电池".to_string();
        // Also test disabling all modules: ensure_onedragon_runtime_config_at must respect explicit `enabled: false`
        for app in &mut s.apps {
            app.enabled = false;
        }
        save_onedragon_to(None, &bots_dir, serde_json::to_value(&s).unwrap()).unwrap();

        let after = read_onedragon_from(None, &bots_dir, None).unwrap();
        let back: OneDragonSettings =
            serde_json::from_value(after["settings"].clone()).unwrap();
        assert_eq!(back.charge_category, "专业挑战室");
        assert_eq!(back.charge_mission_type, "伐木机");
        assert_eq!(back.charge_mission_name, "");
        assert_eq!(back.restore_charge, "使用以太电池");
        assert_eq!(back.apps.len(), s.apps.len());
        assert!(
            back.apps.iter().all(|a| !a.enabled),
            "explicitly disabled modules must not be overwritten with enabled defaults"
        );

        // 2. parse_onedragon_group_apps handles reversed key order & standalone `-`
        let reordered = "app_list:\n  - enabled: false\n    app_id: email\n  -\n    app_id: coffee # boost\n    enabled: true\n";
        let parsed = parse_onedragon_group_apps(reordered);
        assert_eq!(parsed.len(), 2);
        assert_eq!((parsed[0].app_id.as_str(), parsed[0].enabled), ("email", false));
        assert_eq!((parsed[1].app_id.as_str(), parsed[1].enabled), ("coffee", true));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn wrapper_script_target_dir_resolves_exact_onedragon_and_march7th_root() {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_wrapper_target_resolve_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        let bots_dir = dir.join("bots");
        let od_env = bots_dir
            .join("OneDragon-Env")
            .join("ZenlessZoneZero-OneDragon-v2.5");
        let od_direct = bots_dir.join("OneDragon");
        fs::create_dir_all(od_env.join("config").join("01")).unwrap();
        fs::create_dir_all(od_direct.join("config").join("01")).unwrap();

        // Wrapper explicitly pointing at bots\OneDragon must win over OneDragon-Env scan
        let od_cmd = bots_dir.join("run_zzz_onedragon.cmd");
        fs::write(
            &od_cmd,
            format!("@echo off\r\nset \"OD={}\"\r\ncd /d \"%OD%\" || exit /b 2\r\n", od_direct.display()),
        )
        .unwrap();
        let od_cmd_s = od_cmd.to_string_lossy().to_string();
        assert_eq!(
            resolve_onedragon_root_from(Some(&od_cmd_s), &bots_dir),
            Some(od_direct)
        );

        // March7th wrapper with `cd /d "..."` pointing at custom dir must win
        let m7a_default = bots_dir.join("March7thAssistant");
        let m7a_custom = dir.join("CustomM7A");
        fs::create_dir_all(&m7a_default).unwrap();
        fs::create_dir_all(&m7a_custom).unwrap();
        fs::write(m7a_default.join("m7a.exe"), b"stub").unwrap();
        fs::write(m7a_custom.join("m7a.exe"), b"stub").unwrap();
        let m7a_cmd = bots_dir.join("run_hsr_dailies.cmd");
        fs::write(
            &m7a_cmd,
            format!("@echo off\r\ncd /d \"{}\" || exit /b 2\r\n\"m7a.exe\" daily\r\n", m7a_custom.display()),
        )
        .unwrap();
        let m7a_cmd_s = m7a_cmd.to_string_lossy().to_string();
        assert_eq!(
            resolve_march7th_root_from(Some(&m7a_cmd_s), &bots_dir),
            Some(m7a_custom)
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn all_sibling_bots_save_and_read_roundtrip() {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_sibling_roundtrip_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        let bots_dir = dir.join("bots");
        let data_dir = dir.join("data");
        fs::create_dir_all(&bots_dir).unwrap();
        fs::create_dir_all(&data_dir).unwrap();

        // 1. March7thAssistant: fresh install + legacy config without `instance_names:` must both persist `instance_name`
        let m7a_root = bots_dir.join("March7thAssistant");
        fs::create_dir_all(&m7a_root).unwrap();
        fs::write(m7a_root.join("m7a.exe"), b"stub").unwrap();
        let m7a_fresh = read_march7th_from(None, &bots_dir, None).unwrap();
        let mut m7a_s: March7thSettings =
            serde_json::from_value(m7a_fresh["settings"].clone()).unwrap();
        assert_eq!(m7a_s.instance_name, "渡画泉隐");

        // Overwrite with minimal config lacking `instance_names:` entirely to verify nested insert
        fs::write(
            m7a_root.join("config.yaml"),
            "power_enable: true\ninstance_type: 侵蚀隧洞\nafter_finish: None\n",
        )
        .unwrap();
        m7a_s.instance_type = "侵蚀隧洞".to_string();
        m7a_s.instance_name = "密伶之径".to_string();
        m7a_s.echo_of_war_enable = true;
        save_march7th_to(None, &bots_dir, serde_json::to_value(&m7a_s).unwrap()).unwrap();
        let m7a_back: March7thSettings = serde_json::from_value(
            read_march7th_from(None, &bots_dir, None).unwrap()["settings"].clone(),
        )
        .unwrap();
        assert_eq!(m7a_back.instance_type, "侵蚀隧洞");
        assert_eq!(m7a_back.instance_name, "密伶之径");
        assert!(m7a_back.echo_of_war_enable);

        // Now switch to a brand-new category key not yet under `instance_names:`
        let mut m7a_s2 = m7a_back;
        m7a_s2.instance_type = "饰品提取".to_string();
        m7a_s2.instance_name = "戏剧中人".to_string();
        save_march7th_to(None, &bots_dir, serde_json::to_value(&m7a_s2).unwrap()).unwrap();
        let m7a_back2: March7thSettings = serde_json::from_value(
            read_march7th_from(None, &bots_dir, None).unwrap()["settings"].clone(),
        )
        .unwrap();
        assert_eq!(m7a_back2.instance_type, "饰品提取");
        assert_eq!(m7a_back2.instance_name, "戏剧中人");

        // 2. BetterGI: fresh install read -> mutate -> save -> read back identically
        let bgi_root = bots_dir.join("BetterGI");
        fs::create_dir_all(&bgi_root).unwrap();
        fs::write(bgi_root.join("BetterGI.exe"), b"stub").unwrap();
        let bgi_fresh = read_bettergi_from(None, &bots_dir, None).unwrap();
        let mut bgi_s: BetterGiSettings =
            serde_json::from_value(bgi_fresh["settings"].clone()).unwrap();
        assert!(!bgi_s.one_dragon_tasks.is_empty());
        bgi_s.domain_name = "山风的荆冕".to_string();
        bgi_s.party_name = "Neuvillette".to_string();
        bgi_s.auto_skip_enabled = false;
        bgi_s.one_dragon_tasks[0].enabled = false;
        save_bettergi_to_user_dir(&bgi_root.join("User"), serde_json::to_value(&bgi_s).unwrap())
            .unwrap();
        let bgi_back: BetterGiSettings = serde_json::from_value(
            read_bettergi_from(None, &bots_dir, None).unwrap()["settings"].clone(),
        )
        .unwrap();
        assert_eq!(bgi_back.domain_name, "山风的荆冕");
        assert_eq!(bgi_back.party_name, "Neuvillette");
        assert!(!bgi_back.auto_skip_enabled);
        assert!(!bgi_back.one_dragon_tasks[0].enabled);

        // 3. MaaEnd round-trip
        let ef_cfg = data_dir.join("maaend_config.json");
        let ef_root = bots_dir.join("MaaEnd");
        fs::create_dir_all(&ef_root).unwrap();
        fs::write(ef_root.join("MaaEnd.exe"), b"stub").unwrap();
        let mut ef_s: MaaEndSettings = serde_json::from_value(
            read_maaend_from(&ef_cfg, Some(&ef_root), None).unwrap()["settings"].clone(),
        )
        .unwrap();
        ef_s.preset = "QuickDaily".to_string();
        ef_s.protocol_space_runs = "3".to_string();
        save_maaend_to(&ef_cfg, serde_json::to_value(&ef_s).unwrap()).unwrap();
        let ef_back: MaaEndSettings = serde_json::from_value(
            read_maaend_from(&ef_cfg, Some(&ef_root), None).unwrap()["settings"].clone(),
        )
        .unwrap();
        assert_eq!(ef_back.preset, "QuickDaily");
        assert_eq!(ef_back.protocol_space_runs, "3");
        assert_eq!(ef_back.controller_mode, "Win32-Front");

        // 4. MAA round-trip
        let maa_cfg = data_dir.join("maa_config.json");
        let maa_root = bots_dir.join("MAA");
        fs::create_dir_all(&maa_root).unwrap();
        fs::write(maa_root.join("MAA.exe"), b"stub").unwrap();
        let mut maa_s: MaaSettings = serde_json::from_value(
            read_maa_from(&maa_cfg, Some(&maa_root), None).unwrap()["settings"].clone(),
        )
        .unwrap();
        maa_s.stage = "CE-6".to_string();
        maa_s.use_medicine = 2;
        save_maa_to(&maa_cfg, serde_json::to_value(&maa_s).unwrap()).unwrap();
        let maa_back: MaaSettings = serde_json::from_value(
            read_maa_from(&maa_cfg, Some(&maa_root), None).unwrap()["settings"].clone(),
        )
        .unwrap();
        assert_eq!(maa_back.stage, "CE-6");
        assert_eq!(maa_back.use_medicine, 2);

        // 5. NKAS round-trip
        let nkas_cfg = data_dir.join("nkas_config.json");
        let nkas_root = bots_dir.join("NKAS");
        fs::create_dir_all(&nkas_root).unwrap();
        fs::write(nkas_root.join("nkas.exe"), b"stub").unwrap();
        let mut nkas_s: NkasSettings = serde_json::from_value(
            read_nkas_from(&nkas_cfg, Some(&nkas_root), None).unwrap()["settings"].clone(),
        )
        .unwrap();
        nkas_s.server = "jp".to_string();
        nkas_s.simulation_room = false;
        save_nkas_to(&nkas_cfg, serde_json::to_value(&nkas_s).unwrap()).unwrap();
        let nkas_back: NkasSettings = serde_json::from_value(
            read_nkas_from(&nkas_cfg, Some(&nkas_root), None).unwrap()["settings"].clone(),
        )
        .unwrap();
        assert_eq!(nkas_back.server, "jp");
        assert!(!nkas_back.simulation_room);

        // 6. MaaFgo round-trip (+ MXU sync)
        let fgo_cfg = data_dir.join("maafgo_config.json");
        let fgo_root = bots_dir.join("MaaFgo");
        fs::create_dir_all(&fgo_root).unwrap();
        fs::write(fgo_root.join("MaaFgo.exe"), b"stub").unwrap();
        let mut fgo_s: MaaFgoSettings = serde_json::from_value(
            read_maafgo_from(&fgo_cfg, Some(&fgo_root)).unwrap()["settings"].clone(),
        )
        .unwrap();
        fgo_s.run_count = "5".to_string();
        fgo_s.apple_refill = "Gold".to_string();
        save_maafgo_to(&fgo_cfg, Some(&fgo_root), serde_json::to_value(&fgo_s).unwrap()).unwrap();
        let fgo_back: MaaFgoSettings = serde_json::from_value(
            read_maafgo_from(&fgo_cfg, Some(&fgo_root)).unwrap()["settings"].clone(),
        )
        .unwrap();
        assert_eq!(fgo_back.run_count, "5");
        assert_eq!(fgo_back.apple_refill, "Gold");
        assert!(fgo_root.join("config").join("mxu-MaaFgo.json").is_file());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn maafgo_legacy_config_defaults_new_v2048_fields() {
        // Legacy maafgo_config.json without `apple_refill_fallback` or `event_entry_index`
        let legacy_json = r#"{
            "preset": "EventFarming",
            "resource_pack": "JP",
            "battle_mode": "Native",
            "chaldea_gate_type": "Ember",
            "run_count": "5",
            "apple_refill": "Gold",
            "battle_plan": "",
            "card_strategy": "balanced",
            "fill_priority": "chain",
            "preferred_dps_slot": "auto",
            "support_mode": "first",
            "auto_cast_extra_skills": true,
            "auto_login": true,
            "free_fp_summon": true,
            "craft_blue_apples": false,
            "daily_battle": true,
            "claim_present_box": false,
            "stop_at_max_bond": true,
            "skip_story": true,
            "connect_method": "MuMu",
            "adb_address": "127.0.0.1:16384",
            "emulator_path": "",
            "after_finish": "CloseGame"
        }"#;
        let parsed: MaaFgoSettings = serde_json::from_str(legacy_json).unwrap();
        assert!(!parsed.apple_refill_fallback);
        assert_eq!(parsed.event_entry_index, "1");
        assert_eq!(parsed.preset, "EventFarming");
        assert_eq!(parsed.apple_refill, "Gold");
    }

    #[test]
    fn maafgo_mxu_sync_apple_fallback_and_event_entry_index() {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_maafgo_v2048_sync_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let read_battle_opts = |root: &Path| -> Value {
            let raw = fs::read_to_string(root.join("config").join("mxu-MaaFgo.json")).unwrap();
            let v: Value = serde_json::from_str(&raw).unwrap();
            let inst = v["instances"]
                .as_array()
                .unwrap()
                .iter()
                .find(|i| i["id"] == "halcyon-default")
                .unwrap();
            let task = inst["tasks"]
                .as_array()
                .unwrap()
                .iter()
                .find(|t| t["id"] == "halcyon-battle")
                .unwrap();
            task["optionValues"].clone()
        };

        // 1. apple_refill == "None": omits 消耗完后吃其他苹果; non-EventFarming omits 活动处于主界面第几个
        let mut s = MaaFgoSettings::default();
        s.apple_refill = "None".to_string();
        s.apple_refill_fallback = true;
        s.preset = "DailyFull".to_string();
        sync_mxu_maafgo_config_at(&dir, &s).unwrap();
        let opts = read_battle_opts(&dir);
        assert_eq!(opts["吃苹果"], json!({ "type": "select", "caseName": "none" }));
        assert!(opts.get("消耗完后吃其他苹果").is_none());
        assert!(opts.get("活动处于主界面第几个").is_none());

        // 2. apple_refill selected + EventFarming with valid index "3"
        s.apple_refill = "Silver".to_string();
        s.apple_refill_fallback = true;
        s.preset = "EventFarming".to_string();
        s.event_entry_index = "3".to_string();
        sync_mxu_maafgo_config_at(&dir, &s).unwrap();
        let opts = read_battle_opts(&dir);
        assert_eq!(opts["吃苹果"], json!({ "type": "select", "caseName": "silver" }));
        assert_eq!(
            opts["消耗完后吃其他苹果"],
            json!({ "type": "switch", "value": true })
        );
        assert_eq!(
            opts["活动处于主界面第几个"],
            json!({ "type": "input", "values": { "event_entry_index": "3" } })
        );

        // 3. apple_refill_fallback = false still emits switch(false) when apple is selected;
        //    zero / invalid event_entry_index values clamp to "1"
        s.apple_refill_fallback = false;
        for invalid in ["0", "-2", "", "abc"] {
            s.event_entry_index = invalid.to_string();
            sync_mxu_maafgo_config_at(&dir, &s).unwrap();
            let opts = read_battle_opts(&dir);
            assert_eq!(
                opts["消耗完后吃其他苹果"],
                json!({ "type": "switch", "value": false })
            );
            assert_eq!(
                opts["活动处于主界面第几个"],
                json!({ "type": "input", "values": { "event_entry_index": "1" } })
            );
        }

        let _ = fs::remove_dir_all(&dir);
    }
}
