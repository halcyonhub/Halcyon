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

pub(crate) const BETTERGI_CONFIG_PATH: &str = r"C:\Automation\bots\BetterGI\BetterGI\User\config.json";
pub(crate) const MARCH7TH_CONFIG_PATH: &str =
    r"C:\Automation\bots\March7thAssistant\March7thAssistant_full\config.yaml";
const ONEDRAGON_ENV_ROOT: &str = r"C:\Automation\bots\OneDragon-Env";
const ONEDRAGON_FALLBACK_DIR: &str =
    r"C:\Automation\bots\OneDragon-Env\ZenlessZoneZero-OneDragon-v2.6.1-Full-Environment";
const AUTOSTART_TASK_NAME: &str = "HalcyonAutostart";

fn hidden_cmd(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

pub(crate) fn resolve_onedragon_config_dir() -> PathBuf {
    if let Ok(entries) = fs::read_dir(ONEDRAGON_ENV_ROOT) {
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
    PathBuf::from(ONEDRAGON_FALLBACK_DIR)
        .join("config")
        .join("01")
}

/* ===========================
   BETTERGI (JSON)
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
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

fn read_bettergi_sync() -> Result<Value, String> {
    let path = Path::new(BETTERGI_CONFIG_PATH);
    if !path.exists() {
        return Ok(json!({
            "exists": false,
            "path": BETTERGI_CONFIG_PATH,
            "settings": null
        }));
    }
    let raw = fs::read_to_string(path).map_err(|e| format!("Failed to read BetterGI config: {e}"))?;
    let v: Value = serde_json::from_str(raw.trim_start_matches('\u{feff}'))
        .map_err(|e| format!("Failed to parse BetterGI config.json: {e}"))?;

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
        domain_name: j_str(&v, &["autoDomainConfig", "domainName"], ""),
        party_name: j_str(&v, &["autoDomainConfig", "partyName"], ""),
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
    };

    Ok(json!({
        "exists": true,
        "path": BETTERGI_CONFIG_PATH,
        "settings": settings
    }))
}

fn save_bettergi_sync(settings_val: Value) -> Result<(), String> {
    let s: BetterGiSettings = serde_json::from_value(settings_val)
        .map_err(|e| format!("Invalid BetterGI settings payload: {e}"))?;
    let path = Path::new(BETTERGI_CONFIG_PATH);
    let raw = fs::read_to_string(path).map_err(|e| format!("Failed to read BetterGI config: {e}"))?;
    let mut v: Value = serde_json::from_str(raw.trim_start_matches('\u{feff}'))
        .map_err(|e| format!("Failed to parse BetterGI config.json: {e}"))?;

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

    let out = serde_json::to_string_pretty(&v)
        .map_err(|e| format!("Failed to serialize BetterGI config: {e}"))?;
    fs::write(path, out).map_err(|e| format!("Failed to write BetterGI config: {e}"))?;
    Ok(())
}

/* ===========================
   LINE-PRESERVING YAML HELPERS
=========================== */

fn split_yaml_value_and_comment(rest: &str) -> (&str, &str) {
    let bytes = rest.as_bytes();
    let mut in_single = false;
    let mut in_double = false;
    for i in 0..bytes.len() {
        match bytes[i] {
            b'\'' if !in_double => in_single = !in_single,
            b'"' if !in_single => in_double = !in_double,
            b'#' if !in_single && !in_double => {
                if i == 0 || bytes[i - 1].is_ascii_whitespace() {
                    return (rest[..i].trim(), &rest[i..]);
                }
            }
            _ => {}
        }
    }
    (rest.trim(), "")
}

fn unquote_yaml(s: &str) -> String {
    let trimmed = s.trim();
    if trimmed.len() >= 2 {
        if (trimmed.starts_with('\'') && trimmed.ends_with('\''))
            || (trimmed.starts_with('"') && trimmed.ends_with('"'))
        {
            return trimmed[1..trimmed.len() - 1].to_string();
        }
    }
    trimmed.to_string()
}

fn parse_yaml_top_level<'a>(content: &'a str) -> HashMap<&'a str, String> {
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
                let (val, _) = split_yaml_value_and_comment(rest);
                map.insert(key, unquote_yaml(val));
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

pub(crate) fn format_yaml_scalar(val: &str, quote_if_needed: bool) -> String {
    if !quote_if_needed {
        return val.to_string();
    }
    if val.is_empty() || val.contains(':') || val.contains('#') || val.contains('\\') {
        format!("'{}'", val.replace('\'', "''"))
    } else {
        val.to_string()
    }
}

pub(crate) fn yaml_set_keys(content: &str, updates: &[(&str, String)]) -> String {
    let line_ending = if content.contains("\r\n") { "\r\n" } else { "\n" };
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
            let (val, _) = split_yaml_value_and_comment(rest);
            return Some(unquote_yaml(val));
        }
    }
    None
}

pub(crate) fn yaml_set_nested_map_val(content: &str, parent: &str, child_key: &str, new_val: &str) -> String {
    let line_ending = if content.contains("\r\n") { "\r\n" } else { "\n" };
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
    let path = Path::new(MARCH7TH_CONFIG_PATH);
    if !path.exists() {
        return Ok(json!({
            "exists": false,
            "path": MARCH7TH_CONFIG_PATH,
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
        "path": MARCH7TH_CONFIG_PATH,
        "settings": s
    }))
}

fn save_march7th_sync(settings_val: Value) -> Result<(), String> {
    let s: March7thSettings = serde_json::from_value(settings_val)
        .map_err(|e| format!("Invalid March7thAssistant settings payload: {e}"))?;
    let path = Path::new(MARCH7TH_CONFIG_PATH);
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
    fs::write(path, updated)
        .map_err(|e| format!("Failed to write March7thAssistant config.yaml: {e}"))?;
    Ok(())
}

/* ===========================
   ONEDRAGON ZZZ (YAML)
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OneDragonAppToggle {
    pub app_id: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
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

pub(crate) fn parse_onedragon_first_plan(content: &str) -> (String, String, String) {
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
                    category = unquote_yaml(v);
                } else if let Some(v) = rest.strip_prefix("mission_type_name:") {
                    mission_type = unquote_yaml(v);
                } else if let Some(v) = rest.strip_prefix("mission_name:") {
                    mission_name = unquote_yaml(v);
                }
            }
            continue;
        }

        if indent <= item_dash_indent && trimmed.starts_with('-') {
            break;
        }

        if let Some(v) = trimmed.strip_prefix("category_name:") {
            category = unquote_yaml(v);
        } else if let Some(v) = trimmed.strip_prefix("mission_type_name:") {
            mission_type = unquote_yaml(v);
        } else if let Some(v) = trimmed.strip_prefix("mission_name:") {
            mission_name = unquote_yaml(v);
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

pub(crate) fn update_onedragon_first_plan(
    content: &str,
    category_name: &str,
    mission_type_name: &str,
    mission_name: &str,
) -> String {
    let fmt_opt = |val: &str| {
        if val.trim().is_empty() {
            "null".to_string()
        } else {
            format_yaml_scalar(val, false)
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
        format!(
            "plan_list:\n- tab_name: 训练\n  category_name: {}\n  mission_type_name: {}\n  mission_name: {}\n  level: 默认等级\n  auto_battle_config: 全配队通用\n  run_times: 0\n  plan_times: 1\n  card_num: 默认数量\n  predefined_team_idx: -1\n  notorious_hunt_buff_num: 1",
            fmt_opt(cat),
            fmt_opt(mtype),
            fmt_opt(mname)
        )
    };

    let Some(pl_idx) = plan_list_idx else {
        let mut out = content.trim_end().to_string();
        if !out.is_empty() {
            out.push('\n');
        }
        out.push_str(&default_block(category_name, mission_type_name, mission_name));
        out.push('\n');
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
        return format!("{}\n", out_lines.join("\n"));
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
        if offset == 0 && trimmed.starts_with('-') {
            let after_dash = trimmed.trim_start_matches('-').trim();
            let dash_prefix = format!("{}- ", " ".repeat(item_dash_indent));
            if after_dash.starts_with("category_name:") {
                seen_cat = true;
                out_lines.push(format!("{dash_prefix}category_name: {}", fmt_opt(category_name)));
            } else if after_dash.starts_with("mission_type_name:") {
                seen_type = true;
                out_lines.push(format!(
                    "{dash_prefix}mission_type_name: {}",
                    fmt_opt(mission_type_name)
                ));
            } else if after_dash.starts_with("mission_name:") {
                seen_name = true;
                out_lines.push(format!("{dash_prefix}mission_name: {}", fmt_opt(mission_name)));
            } else if after_dash.starts_with("tab_name:") {
                out_lines.push(format!("{dash_prefix}tab_name: 训练"));
            } else {
                out_lines.push((*line).to_string());
            }
            continue;
        }

        if trimmed.starts_with("category_name:") {
            seen_cat = true;
            out_lines.push(format!("{key_indent}category_name: {}", fmt_opt(category_name)));
        } else if trimmed.starts_with("mission_type_name:") {
            seen_type = true;
            out_lines.push(format!(
                "{key_indent}mission_type_name: {}",
                fmt_opt(mission_type_name)
            ));
        } else if trimmed.starts_with("mission_name:") {
            seen_name = true;
            out_lines.push(format!("{key_indent}mission_name: {}", fmt_opt(mission_name)));
        } else if trimmed.starts_with("tab_name:") {
            out_lines.push(format!("{key_indent}tab_name: 训练"));
        } else if stage_changed && trimmed.starts_with("run_times:") {
            out_lines.push(format!("{key_indent}run_times: 0"));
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

    format!("{}\n", out_lines.join("\n"))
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
            current_id = Some(unquote_yaml(rest));
        } else if let Some(rest) = trimmed.strip_prefix("enabled:") {
            if let Some(id) = current_id.take() {
                let enabled = rest.trim().eq_ignore_ascii_case("true");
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
    fs::write(&game_path_file, game_updated)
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
        fs::write(&charge_file, charge_updated)
            .map_err(|e| format!("Failed to write charge_plan.yml: {e}"))?;
    }

    // 3. one_dragon/_group.yml
    let group_file = cfg_dir.join("one_dragon").join("_group.yml");
    let mut group_out = String::from("app_list:\n");
    for app in &s.apps {
        group_out.push_str(&format!(
            "  - app_id: {}\n    enabled: {}\n",
            app.app_id,
            if app.enabled { "true" } else { "false" }
        ));
    }
    if let Some(parent) = group_file.parent() {
        let _ = fs::create_dir_all(parent);
    }
    fs::write(&group_file, group_out)
        .map_err(|e| format!("Failed to write _group.yml: {e}"))?;

    Ok(())
}

/* ===========================
   MAAEND (ARKNIGHTS: ENDFIELD)
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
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
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(r"C:\Automation"));
    base.join("Halcyon").join("maaend_config.json")
}

fn read_maaend_sync() -> Result<Value, String> {
    let path = resolve_maaend_config_path();
    let settings = if path.exists() {
        fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<MaaEndSettings>(&raw).ok())
            .unwrap_or_default()
    } else {
        MaaEndSettings::default()
    };

    Ok(json!({
        "exists": true,
        "path": path.to_string_lossy(),
        "settings": settings
    }))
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
    fs::write(&path, out).map_err(|e| format!("Failed to write MaaEnd config: {e}"))
}

/* ===========================
   MAA (ARKNIGHTS)
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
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
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(r"C:\Automation"));
    base.join("Halcyon").join("maa_config.json")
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
    fs::write(&path, out).map_err(|e| format!("Failed to write MAA config: {e}"))
}

/* ===========================
   NKAS (GODDESS OF VICTORY: NIKKE)
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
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
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(r"C:\Automation"));
    base.join("Halcyon").join("nkas_config.json")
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
    fs::write(&path, out).map_err(|e| format!("Failed to write NKAS config: {e}"))
}

pub fn get_bot_config_sync(game: &str) -> Result<Value, String> {
    match game {
        "GenshinImpact" => read_bettergi_sync(),
        "StarRail" => read_march7th_sync(),
        "ZenlessZoneZero" => read_onedragon_sync(),
        "Endfield" => read_maaend_sync(),
        "Arknights" => read_maa_sync(),
        "Nikke" => read_nkas_sync(),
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
        _ => Err(format!("Unsupported game: {game}")),
    }
}

/* ===========================
   HALCYON ELEVATED AUTOSTART
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AutostartStatus {
    pub enabled: bool,
    pub task_name: String,
    pub exe_path: String,
    pub state: String,
}

pub fn get_autostart_sync() -> AutostartStatus {
    let exe = std::env::current_exe()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();

    let script = format!(
        r#"
$t = Get-ScheduledTask -TaskName '{AUTOSTART_TASK_NAME}' -ErrorAction SilentlyContinue
if (-not $t) {{
    [ordered]@{{ enabled = $false; state = 'Disabled' }} | ConvertTo-Json -Compress
    exit 0
}}
$enabled = ($t.State -ne 'Disabled')
[ordered]@{{ enabled = $enabled; state = [string]$t.State }} | ConvertTo-Json -Compress
"#
    );

    let out = hidden_cmd("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &script])
        .output();

    if let Ok(o) = out {
        if o.status.success() {
            let text = String::from_utf8_lossy(&o.stdout);
            if let Ok(v) = serde_json::from_str::<Value>(text.trim()) {
                return AutostartStatus {
                    enabled: v.get("enabled").and_then(|x| x.as_bool()).unwrap_or(false),
                    task_name: AUTOSTART_TASK_NAME.to_string(),
                    exe_path: exe,
                    state: v
                        .get("state")
                        .and_then(|x| x.as_str())
                        .unwrap_or("Unknown")
                        .to_string(),
                };
            }
        }
    }

    AutostartStatus {
        enabled: false,
        task_name: AUTOSTART_TASK_NAME.to_string(),
        exe_path: exe,
        state: "Disabled".to_string(),
    }
}

pub fn run_elevated_powershell(
    script: &str,
    tmp_prefix: &str,
    cancel_msg: &str,
) -> Result<(), String> {
    // 1. Try directly first (instant & silent if Halcyon is already running elevated)
    let out = hidden_cmd("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script])
        .output()
        .map_err(|e| format!("Failed to update Windows Task Scheduler: {e}"))?;

    if out.status.success() {
        return Ok(());
    }

    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
    let needs_uac = stderr.contains("Access is denied")
        || stderr.contains("PermissionDenied")
        || stderr.contains("0x80070005");

    if !needs_uac {
        let first_line = stderr
            .lines()
            .next()
            .unwrap_or("Failed to update Windows Task Scheduler.")
            .trim();
        return Err(first_line.to_string());
    }

    // 2. Not elevated yet -> write temp script and request one-time UAC elevation
    let tmp_path = std::env::temp_dir().join(format!("{tmp_prefix}_{}.ps1", std::process::id()));
    fs::write(&tmp_path, script)
        .map_err(|e| format!("Failed to prepare elevated script: {e}"))?;

    let tmp_escaped = tmp_path.to_string_lossy().replace('\'', "''");
    let elevate_cmd = format!(
        r#"$ErrorActionPreference = 'Stop'
$p = Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', '{tmp_escaped}')
exit $p.ExitCode
"#
    );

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
    let exe = std::env::current_exe()
        .map_err(|e| format!("Could not resolve Halcyon executable path: {e}"))?
        .to_string_lossy()
        .to_string();

    let script = if enabled {
        let escaped = exe.replace('\'', "''");
        format!(
            r#"$ErrorActionPreference = 'Stop'
$user = "$env:USERDOMAIN\$env:USERNAME"
$action = New-ScheduledTaskAction -Execute '{escaped}'
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Days 0)
Register-ScheduledTask -TaskName '{AUTOSTART_TASK_NAME}' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force -Description 'Launches Halcyon elevated at Windows sign-in.' | Out-Null
"#
        )
    } else {
        format!(
            r#"$ErrorActionPreference = 'Stop'
$t = Get-ScheduledTask -TaskName '{AUTOSTART_TASK_NAME}' -ErrorAction SilentlyContinue
if ($t) {{
    Unregister-ScheduledTask -TaskName '{AUTOSTART_TASK_NAME}' -Confirm:$false
}}
"#
        )
    };

    run_elevated_powershell(
        &script,
        "halcyon_autostart",
        "Administrator approval was cancelled. Approve the UAC prompt to change elevated autostart.",
    )?;

    Ok(get_autostart_sync())
}
