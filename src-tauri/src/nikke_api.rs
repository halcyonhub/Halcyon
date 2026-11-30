use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::runner::hidden_cmd;

const BLABLA_PLAYER_INFO_URL: &str =
    "https://api.blablalink.com/api/ugc/direct/standalonesite/User/GetUserGamePlayerInfo";
const BLABLA_CHECK_LOGIN_URL: &str = "https://api.blablalink.com/api/user/CheckLogin";
const BLABLA_USER_INFO_NEW_URL: &str =
    "https://api.blablalink.com/api/ugc/proxy/standalonesite/User/GetUserInfoNew";
const BLABLA_BASIC_INFO_URL: &str =
    "https://api.blablalink.com/api/game/proxy/Game/GetUserProfileBasicInfo";
const BLABLA_OUTPOST_INFO_URL: &str =
    "https://api.blablalink.com/api/game/proxy/Game/GetUserProfileOutpostInfo";
const BLABLA_CHARACTERS_URL: &str =
    "https://api.blablalink.com/api/game/proxy/Game/GetUserCharacters";
const BLABLA_MAINLINE_CATALOG_URL: &str =
    "https://sg-tools-cdn.blablalink.com/xx-97/b32816a11f83865b09bcf95e67ca83ae.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NikkeAccount {
    pub game_uid: String,
    pub area_id: i64,
    pub server_name: String,
    pub nickname: String,
    pub commander_level: i64,
    pub intl_openid: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NikkeStatus {
    pub connected: bool,
    pub account: Option<NikkeAccount>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NikkeNote {
    pub nickname: String,
    pub game_uid: String,
    pub server_name: String,
    pub commander_level: i64,
    pub synchro_level: i64,
    pub outpost_level: i64,
    pub normal_campaign: String,
    pub hard_campaign: String,
    pub nikke_count: i64,
    pub top_combat: i64,
    pub union_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NikkeNotesResponse {
    pub connected: bool,
    pub fetched_at: String,
    pub note: Option<NikkeNote>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct StoredNikke {
    cookie: String,
    account: Option<NikkeAccount>,
}

fn config_path() -> PathBuf {
    let base = std::env::var("APPDATA").unwrap_or_else(|_| r"C:\Automation".to_string());
    PathBuf::from(base).join("Halcyon").join("blablalink.json")
}

fn stage_cache_path() -> PathBuf {
    let base = std::env::var("APPDATA").unwrap_or_else(|_| r"C:\Automation".to_string());
    PathBuf::from(base)
        .join("Halcyon")
        .join("blablalink_stages.json")
}

fn avatar_cache_path() -> PathBuf {
    let base = std::env::var("APPDATA").unwrap_or_else(|_| r"C:\Automation".to_string());
    PathBuf::from(base)
        .join("Halcyon")
        .join("blablalink_avatars.json")
}

/// Official ShiftyPad static game resource path hashing used by sg-tools-cdn.blablalink.com
pub(crate) fn blablalink_ingame_resource_url(rel_path: &str) -> String {
    const LARGE_PRIMES: [i64; 6] = [
        224737,
        1000639,
        2654435761,
        2654435769,
        1000621,
        4294967291,
    ];
    let clean = rel_path.trim_start_matches('/');
    let parts: Vec<&str> = clean.split('/').filter(|s| !s.is_empty()).collect();
    if parts.is_empty() {
        return String::new();
    }

    let djb2_mod = |s: &str, prime: i64| -> i64 {
        let mut h: i64 = prime;
        for b in s.encode_utf16() {
            h = ((h.wrapping_mul(33).wrapping_add(b as i64)) as i32) as i64;
        }
        ((h % prime) + prime) % prime
    };

    let mut out_parts: Vec<String> = Vec::with_capacity(parts.len());
    for (idx, seg) in parts.iter().enumerate() {
        if idx + 1 == parts.len() {
            let ext = seg
                .split_once('.')
                .map(|(_, rest)| rest)
                .unwrap_or("");
            let digest = format!("{:x}", md5::compute(clean.as_bytes()));
            if ext.is_empty() {
                out_parts.push(digest);
            } else {
                out_parts.push(format!("{digest}.{ext}"));
            }
        } else {
            let prime = LARGE_PRIMES[idx.min(LARGE_PRIMES.len() - 1)];
            let r = djb2_mod(clean, prime);
            let c1 = (b'a' + ((r / 26) % 26) as u8) as char;
            let c2 = (b'a' + (r % 26) as u8) as char;
            let num = (r % 99) as u64;
            out_parts.push(format!("{c1}{c2}-{num:02}"));
        }
    }

    format!("https://sg-tools-cdn.blablalink.com/{}", out_parts.join("/"))
}

fn fetch_avatar_map_from_cdn() -> HashMap<i64, (i64, i64)> {
    let url = blablalink_ingame_resource_url("character/character_avatar_map.json");
    let Ok(res) = hidden_cmd("curl.exe")
        .args(["-sSL", "--max-time", "12", &url])
        .output()
    else {
        return HashMap::new();
    };
    if !res.status.success() {
        return HashMap::new();
    }
    let Ok(Value::Array(arr)) = serde_json::from_slice::<Value>(&res.stdout) else {
        return HashMap::new();
    };
    let mut map: HashMap<i64, (i64, i64)> = HashMap::new();
    for item in arr {
        let id = json_i64(item.get("id"));
        let resource_id = json_i64(item.get("resource_id"));
        let costume_index = json_i64(item.get("costume_index"));
        if id > 0 && resource_id > 0 {
            map.insert(id, (resource_id, costume_index.max(0)));
        }
    }
    if !map.is_empty() {
        let cache = avatar_cache_path();
        if let Some(parent) = cache.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let string_keyed: HashMap<String, (i64, i64)> =
            map.iter().map(|(k, &v)| (k.to_string(), v)).collect();
        if let Ok(text) = serde_json::to_string(&string_keyed) {
            let _ = fs::write(&cache, text);
        }
    }
    map
}

fn load_cached_avatar_map() -> HashMap<i64, (i64, i64)> {
    let cache = avatar_cache_path();
    let Ok(raw) = fs::read_to_string(&cache) else {
        return HashMap::new();
    };
    let Ok(parsed) = serde_json::from_str::<HashMap<String, (i64, i64)>>(&raw) else {
        return HashMap::new();
    };
    parsed
        .into_iter()
        .filter_map(|(k, v)| k.parse::<i64>().ok().map(|id| (id, v)))
        .collect()
}

fn resolve_ingame_icon_url(icon_id: i64) -> Option<String> {
    if icon_id <= 0 {
        return None;
    }
    let cached = load_cached_avatar_map();
    let entry = cached.get(&icon_id).copied().or_else(|| {
        let fresh = fetch_avatar_map_from_cdn();
        fresh.get(&icon_id).copied()
    })?;
    let (resource_id, costume_index) = entry;
    let rel = format!("character/si/si_c{resource_id:03}_{costume_index:02}_s.webp");
    Some(blablalink_ingame_resource_url(&rel))
}

fn load_stored() -> StoredNikke {
    let path = config_path();
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_stored(data: &StoredNikke) -> Result<(), String> {
    let path = config_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Could not create config dir: {e}"))?;
    }
    let text = serde_json::to_string_pretty(data)
        .map_err(|e| format!("Failed to serialize BlaBlaLink config: {e}"))?;
    fs::write(path, text).map_err(|e| format!("Failed to write BlaBlaLink config: {e}"))
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn normalize_cookie(raw: &str) -> String {
    crate::browser_login::extract_cookie_header(raw)
}

fn parse_cookie_value(cookie: &str, name: &str) -> Option<String> {
    for part in cookie.split(';') {
        let kv = part.trim();
        if let Some((k, v)) = kv.split_once('=') {
            if k.trim().eq_ignore_ascii_case(name) {
                let val = v.trim().trim_matches('"');
                if !val.is_empty() {
                    return Some(val.to_string());
                }
            }
        }
    }
    None
}

fn area_id_to_server_name(area_id: i64) -> String {
    match area_id {
        81 => "Japan".to_string(),
        82 => "Korea".to_string(),
        83 => "North America".to_string(),
        84 => "Global".to_string(),
        85 => "SEA".to_string(),
        86 => "HK / MO / TW".to_string(),
        n if n > 0 => format!("Server {n}"),
        _ => "Global".to_string(),
    }
}

fn json_i64(val: Option<&Value>) -> i64 {
    match val {
        Some(Value::Number(n)) => n
            .as_i64()
            .or_else(|| n.as_f64().map(|f| f as i64))
            .unwrap_or(0),
        Some(Value::String(s)) => s.trim().parse::<i64>().unwrap_or(0),
        _ => 0,
    }
}

fn json_str(val: Option<&Value>) -> String {
    match val {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn api_code(val: &Value) -> String {
    let c = val
        .get("code")
        .or_else(|| val.get("retcode"))
        .or_else(|| val.get("ret_code"));
    json_str(c)
}

fn api_ok(val: &Value) -> bool {
    api_code(val) == "0"
}

fn post_blablalink(url: &str, cookie: &str, body: &Value) -> Result<Value, String> {
    let body_str = body.to_string();
    let out = hidden_cmd("curl.exe")
        .args([
            "-sS",
            "--max-time",
            "15",
            "-X",
            "POST",
            "-H",
            "Content-Type: application/json",
            "-H",
            "Accept: application/json",
            "-H",
            "Origin: https://www.blablalink.com",
            "-H",
            "Referer: https://www.blablalink.com/",
            "-H",
            "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "-H",
            &format!("Cookie: {cookie}"),
            "--data-raw",
            &body_str,
            url,
        ])
        .output()
        .map_err(|e| format!("Failed to reach BlaBlaLink API: {e}"))?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "Network error contacting BlaBlaLink.".to_string()
        } else {
            format!("BlaBlaLink network error: {stderr}")
        });
    }

    let raw = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if raw.is_empty() {
        return Err("Empty response from BlaBlaLink API.".to_string());
    }

    serde_json::from_str::<Value>(&raw)
        .map_err(|e| format!("Unexpected response from BlaBlaLink: {e}"))
}

fn post_blablalink_retry(url: &str, cookie: &str, body: &Value, attempts: usize) -> Option<Value> {
    let max_tries = attempts.max(1);
    let mut last: Option<Value> = None;
    for attempt in 0..max_tries {
        if attempt > 0 {
            std::thread::sleep(std::time::Duration::from_millis(450 * attempt as u64));
        }
        if let Ok(v) = post_blablalink(url, cookie, body) {
            if api_ok(&v) {
                return Some(v);
            }
            last = Some(v);
        }
    }
    last
}

fn fetch_player_info_with_recovery(cookie: &str) -> Result<(Value, String), String> {
    let cookie_openid = parse_cookie_value(cookie, "game_openid").unwrap_or_default();
    let mut resp = post_blablalink(BLABLA_PLAYER_INFO_URL, cookie, &json!({}))?;
    let mut effective_openid = cookie_openid.clone();

    if api_ok(&resp) && json_i64(resp.pointer("/data/area_id")) > 0 {
        return Ok((resp, effective_openid));
    }

    // Recovery 1: pass game_openid cookie explicitly
    if !cookie_openid.is_empty() {
        if let Ok(r2) = post_blablalink(
            BLABLA_PLAYER_INFO_URL,
            cookie,
            &json!({ "intl_openid": cookie_openid }),
        ) {
            if api_ok(&r2) && json_i64(r2.pointer("/data/area_id")) > 0 {
                return Ok((r2, effective_openid));
            }
            resp = r2;
        }
    }

    // Recovery 2: resolve canonical intl_openid via GetUserInfoNew
    if let Ok(uinfo) = post_blablalink(BLABLA_USER_INFO_NEW_URL, cookie, &json!({})) {
        let canonical = json_str(
            uinfo
                .pointer("/data/info/intl_openid")
                .or_else(|| uinfo.pointer("/data/intl_openid")),
        );
        if !canonical.is_empty() {
            effective_openid = canonical.clone();
            if let Ok(r3) = post_blablalink(
                BLABLA_PLAYER_INFO_URL,
                cookie,
                &json!({ "intl_openid": canonical }),
            ) {
                if api_ok(&r3) && json_i64(r3.pointer("/data/area_id")) > 0 {
                    return Ok((r3, effective_openid));
                }
                resp = r3;
            }
        }
    }

    // Distinguish expired session vs unbound game account
    if let Ok(login_resp) = post_blablalink(BLABLA_CHECK_LOGIN_URL, cookie, &json!({})) {
        if !api_ok(&login_resp) {
            return Err(
                "BlaBlaLink session cookie expired or invalid. Sign in at blablalink.com and copy a fresh Cookie header."
                    .to_string(),
            );
        }
    }

    let msg = json_str(resp.get("message").or_else(|| resp.get("msg")));
    let code = api_code(&resp);
    Err(if msg.is_empty() {
        format!("Could not read NIKKE player profile from BlaBlaLink (code {code}). Make sure your NIKKE account is linked in ShiftyPad.")
    } else {
        format!("BlaBlaLink error ({code}): {msg}")
    })
}

fn to_short_stage(name: &str) -> String {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let first = trimmed.split_whitespace().next().unwrap_or("");
    first.replace('–', "-")
}

fn collect_stage_map(node: &Value, out: &mut HashMap<String, String>) {
    match node {
        Value::Array(arr) => {
            for item in arr {
                collect_stage_map(item, out);
            }
        }
        Value::Object(map) => {
            let name = map
                .get("name_short")
                .and_then(|v| v.as_str())
                .or_else(|| map.get("name").and_then(|v| v.as_str()))
                .or_else(|| map.get("title").and_then(|v| v.as_str()))
                .or_else(|| {
                    map.get("name_localkey")
                        .and_then(|v| v.as_object())
                        .and_then(|o| o.values().find_map(|x| x.as_str()))
                });

            if let Some(name_str) = name {
                let short = to_short_stage(name_str);
                if !short.is_empty() {
                    for key in ["id", "stage_id", "progress_id", "campaign_id"] {
                        let id_str = json_str(map.get(key));
                        if !id_str.is_empty() && id_str != "0" {
                            out.entry(id_str).or_insert_with(|| short.clone());
                        }
                    }
                }
            }

            for val in map.values() {
                collect_stage_map(val, out);
            }
        }
        _ => {}
    }
}

fn load_or_fetch_stage_map() -> HashMap<String, String> {
    let cache = stage_cache_path();
    if let Ok(raw) = fs::read_to_string(&cache) {
        if let Ok(parsed) = serde_json::from_str::<HashMap<String, String>>(&raw) {
            if !parsed.is_empty() {
                return parsed;
            }
        }
    }

    let out = hidden_cmd("curl.exe")
        .args(["-sSL", "--max-time", "12", BLABLA_MAINLINE_CATALOG_URL])
        .output();

    if let Ok(res) = out {
        if res.status.success() {
            if let Ok(val) = serde_json::from_slice::<Value>(&res.stdout) {
                let mut map = HashMap::new();
                collect_stage_map(&val, &mut map);
                if !map.is_empty() {
                    if let Some(parent) = cache.parent() {
                        let _ = fs::create_dir_all(parent);
                    }
                    if let Ok(text) = serde_json::to_string(&map) {
                        let _ = fs::write(&cache, text);
                    }
                    return map;
                }
            }
        }
    }

    HashMap::new()
}

fn format_nikke_campaign_stage(id: i64, stage_map: &HashMap<String, String>) -> String {
    if let Some(mapped) = stage_map.get(&id.to_string()) {
        if !mapped.trim().is_empty() {
            return mapped.clone();
        }
    }
    // NIKKE campaign stage IDs encode [6=Normal | 7=Hard] + [3-digit chapter] + [3-digit stage]
    // e.g. 6041023 -> 41-23, 7021041 -> 21-41
    if (6_000_000..8_000_000).contains(&id) {
        let chapter = (id % 1_000_000) / 1_000;
        let stage = id % 1_000;
        if chapter > 0 && stage > 0 {
            return format!("{chapter}-{stage}");
        }
    }
    format!("Stage {id}")
}

fn resolve_account_and_note(cookie: &str) -> Result<(NikkeAccount, NikkeNote), String> {
    let (player_resp, openid) = fetch_player_info_with_recovery(cookie)?;
    let pdata = player_resp.get("data").unwrap_or(&Value::Null);
    let area_id = json_i64(pdata.get("area_id"));
    let fallback_name = json_str(pdata.get("role_name"));
    let game_uid = {
        let from_resp = json_str(pdata.get("game_uid").or_else(|| pdata.get("uid")));
        if !from_resp.is_empty() {
            from_resp
        } else {
            parse_cookie_value(cookie, "game_uid").unwrap_or_default()
        }
    };

    let mut proxy_body = json!({ "nikke_area_id": area_id });
    if !openid.is_empty() {
        proxy_body["intl_open_id"] = json!(openid);
    }

    // Fetch BasicInfo, OutpostInfo, and Character Roster (with transient retry)
    let basic_resp = post_blablalink_retry(BLABLA_BASIC_INFO_URL, cookie, &proxy_body, 2);
    let outpost_resp = post_blablalink_retry(BLABLA_OUTPOST_INFO_URL, cookie, &proxy_body, 2);
    let chars_resp = post_blablalink_retry(BLABLA_CHARACTERS_URL, cookie, &proxy_body, 3);

    let basic = basic_resp
        .as_ref()
        .and_then(|v| v.pointer("/data/basic_info"))
        .unwrap_or(&Value::Null);
    let outpost = outpost_resp
        .as_ref()
        .and_then(|v| v.pointer("/data/outpost_info"))
        .unwrap_or(&Value::Null);

    let nickname = {
        let n = json_str(basic.get("nickname"));
        if !n.is_empty() {
            n
        } else if !fallback_name.is_empty() {
            fallback_name
        } else {
            "Commander".to_string()
        }
    };
    let final_area_id = {
        let a = json_i64(basic.get("area_id"));
        if a > 0 { a } else { area_id }
    };
    let server_name = area_id_to_server_name(final_area_id);
    let commander_level = json_i64(
        basic
            .get("commander_level")
            .or_else(|| basic.get("level"))
            .or_else(|| basic.get("lv")),
    );
    let union_name = json_str(basic.get("union_name").or_else(|| basic.get("guild_name")));

    let synchro_level = json_i64(outpost.get("synchro_level"));
    let outpost_level = json_i64(
        outpost
            .get("outpost_battle_level")
            .or_else(|| outpost.get("outpost_level")),
    );

    let normal_id = json_i64(
        basic
            .get("progress_normal_campaign")
            .or_else(|| basic.get("progress_campaign_normal"))
            .or_else(|| basic.get("progress_normal")),
    );
    let hard_id = json_i64(
        basic
            .get("progress_hard_campaign")
            .or_else(|| basic.get("progress_campaign_hard"))
            .or_else(|| basic.get("progress_hard")),
    );

    let (normal_campaign, hard_campaign) = if normal_id > 0 || hard_id > 0 {
        let stage_map = load_or_fetch_stage_map();
        let norm = if normal_id > 0 {
            format_nikke_campaign_stage(normal_id, &stage_map)
        } else {
            String::new()
        };
        let hard = if hard_id > 0 {
            format_nikke_campaign_stage(hard_id, &stage_map)
        } else {
            String::new()
        };
        (norm, hard)
    } else {
        (String::new(), String::new())
    };

    let (nikke_count, top_combat) = chars_resp
        .as_ref()
        .and_then(|v| v.pointer("/data/characters"))
        .and_then(|v| v.as_array())
        .map(|arr| {
            let count = arr.len() as i64;
            let mut combats: Vec<i64> = arr
                .iter()
                .map(|c| json_i64(c.get("combat")))
                .filter(|&cp| cp > 0)
                .collect();
            combats.sort_unstable_by(|a, b| b.cmp(a));
            // Sum of top 5 Nikkes gives approximate main squad CP
            let squad_cp: i64 = combats.into_iter().take(5).sum();
            (count, squad_cp)
        })
        .unwrap_or((0, 0));

    let account = NikkeAccount {
        game_uid: game_uid.clone(),
        area_id: final_area_id,
        server_name: server_name.clone(),
        nickname: nickname.clone(),
        commander_level,
        intl_openid: openid,
    };

    let note = NikkeNote {
        nickname,
        game_uid,
        server_name,
        commander_level,
        synchro_level,
        outpost_level,
        normal_campaign,
        hard_campaign,
        nikke_count,
        top_combat,
        union_name,
    };

    Ok((account, note))
}

pub fn get_nikke_status_sync() -> NikkeStatus {
    let stored = load_stored();
    if stored.cookie.trim().is_empty() {
        return NikkeStatus {
            connected: false,
            account: None,
        };
    }
    NikkeStatus {
        connected: true,
        account: stored.account,
    }
}

pub fn save_nikke_cookie_sync(cookie: String) -> Result<NikkeStatus, String> {
    let cleaned = normalize_cookie(&cookie);
    if cleaned.is_empty() {
        return Err("Paste your blablalink.com Cookie header first.".to_string());
    }
    let (account, _note) = resolve_account_and_note(&cleaned)?;
    let stored = StoredNikke {
        cookie: cleaned,
        account: Some(account.clone()),
    };
    save_stored(&stored)?;
    Ok(NikkeStatus {
        connected: true,
        account: Some(account),
    })
}

pub fn disconnect_nikke_sync() -> Result<(), String> {
    let path = config_path();
    if path.exists() {
        fs::remove_file(path).map_err(|e| format!("Could not remove BlaBlaLink config: {e}"))?;
    }
    Ok(())
}

pub fn fetch_nikke_notes_sync() -> NikkeNotesResponse {
    let mut stored = load_stored();
    if stored.cookie.trim().is_empty() {
        return NikkeNotesResponse {
            connected: false,
            fetched_at: String::new(),
            note: None,
            error: None,
        };
    }

    match resolve_account_and_note(&stored.cookie) {
        Ok((account, note)) => {
            stored.account = Some(account);
            let _ = save_stored(&stored);
            NikkeNotesResponse {
                connected: true,
                fetched_at: now_unix_secs().to_string(),
                note: Some(note),
                error: None,
            }
        }
        Err(err) => NikkeNotesResponse {
            connected: true,
            fetched_at: now_unix_secs().to_string(),
            note: None,
            error: Some(err),
        },
    }
}

const BLABLA_CHAR_DETAILS_URL: &str =
    "https://api.blablalink.com/api/game/proxy/Game/GetUserCharacterDetails";

pub fn fetch_nikke_profile_sync() -> crate::skport_nikke_profile::NikkeProfileResponse {
    use crate::skport_nikke_profile::{parse_nikke_profile, NikkeProfileResponse};

    let now = crate::runner::now_iso_like();
    let stored = load_stored();
    if stored.cookie.trim().is_empty() {
        return NikkeProfileResponse {
            connected: false,
            fetched_at: now,
            profile: None,
            error: None,
        };
    }
    let cookie = &stored.cookie;
    let (player_resp, openid) = match fetch_player_info_with_recovery(cookie) {
        Ok(v) => v,
        Err(err) => {
            return NikkeProfileResponse {
                connected: true,
                fetched_at: now,
                profile: None,
                error: Some(err),
            };
        }
    };

    let pdata = player_resp.get("data").unwrap_or(&Value::Null);
    let area_id = json_i64(pdata.get("area_id"));
    let fallback_name = json_str(pdata.get("role_name"));
    let game_uid = {
        let from_resp = json_str(pdata.get("game_uid").or_else(|| pdata.get("uid")));
        if !from_resp.is_empty() {
            from_resp
        } else {
            parse_cookie_value(cookie, "game_uid").unwrap_or_default()
        }
    };

    let mut proxy_body = json!({ "nikke_area_id": area_id });
    if !openid.is_empty() {
        proxy_body["intl_open_id"] = json!(openid);
    }

    let basic_resp = post_blablalink_retry(BLABLA_BASIC_INFO_URL, cookie, &proxy_body, 2);
    let outpost_resp = post_blablalink_retry(BLABLA_OUTPOST_INFO_URL, cookie, &proxy_body, 2);
    let mut chars_resp = post_blablalink_retry(BLABLA_CHARACTERS_URL, cookie, &proxy_body, 3);

    let basic = basic_resp
        .as_ref()
        .and_then(|v| v.pointer("/data/basic_info"))
        .unwrap_or(&Value::Null);
    let outpost = outpost_resp
        .as_ref()
        .and_then(|v| v.pointer("/data/outpost_info"))
        .unwrap_or(&Value::Null);
    let expected_chars = json_i64(basic.get("character_count"));
    let mut chars_arr: Vec<Value> = chars_resp
        .as_ref()
        .and_then(|v| v.pointer("/data/characters"))
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    if chars_arr.is_empty() && expected_chars > 0 {
        for retry in 1..=2 {
            std::thread::sleep(std::time::Duration::from_millis(600 * retry));
            chars_resp = post_blablalink_retry(BLABLA_CHARACTERS_URL, cookie, &proxy_body, 1);
            chars_arr = chars_resp
                .as_ref()
                .and_then(|v| v.pointer("/data/characters"))
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            if !chars_arr.is_empty() {
                break;
            }
        }
    }

    let nickname = {
        let n = json_str(basic.get("nickname"));
        if !n.is_empty() {
            n
        } else if !fallback_name.is_empty() {
            fallback_name
        } else {
            "Commander".to_string()
        }
    };
    let final_area_id = {
        let a = json_i64(basic.get("area_id"));
        if a > 0 { a } else { area_id }
    };
    let server_name = area_id_to_server_name(final_area_id);
    let commander_level = json_i64(
        basic
            .get("commander_level")
            .or_else(|| basic.get("level"))
            .or_else(|| basic.get("lv")),
    ) as i32;
    let union_name = json_str(basic.get("union_name").or_else(|| basic.get("guild_name")));
    let synchro_level = json_i64(outpost.get("synchro_level")) as i32;
    let outpost_level = json_i64(
        outpost
            .get("outpost_battle_level")
            .or_else(|| outpost.get("outpost_level")),
    ) as i32;

    let normal_id = json_i64(
        basic
            .get("progress_normal_campaign")
            .or_else(|| basic.get("progress_campaign_normal"))
            .or_else(|| basic.get("progress_normal")),
    );
    let hard_id = json_i64(
        basic
            .get("progress_hard_campaign")
            .or_else(|| basic.get("progress_campaign_hard"))
            .or_else(|| basic.get("progress_hard")),
    );
    let (normal_campaign, hard_campaign) = if normal_id > 0 || hard_id > 0 {
        let stage_map = load_or_fetch_stage_map();
        let norm = if normal_id > 0 {
            format_nikke_campaign_stage(normal_id, &stage_map)
        } else {
            String::new()
        };
        let hard = if hard_id > 0 {
            format_nikke_campaign_stage(hard_id, &stage_map)
        } else {
            String::new()
        };
        (norm, hard)
    } else {
        (String::new(), String::new())
    };

    // Best-effort fetch of skills/overload gear/cube: prioritize pinned profile_team, then top CP up to 20
    let mut top_codes: Vec<i64> = Vec::new();
    if let Some(team_arr) = basic.get("profile_team").and_then(|v| v.as_array()) {
        for item in team_arr {
            let code = json_i64(item.get("name_code"));
            if code > 0 && !top_codes.contains(&code) {
                top_codes.push(code);
            }
        }
    }
    let mut ranked: Vec<(i64, i64)> = chars_arr
        .iter()
        .filter_map(|c| {
            let code = json_i64(c.get("name_code"));
            (code > 0).then_some((code, json_i64(c.get("combat"))))
        })
        .collect();
    ranked.sort_unstable_by(|a, b| b.1.cmp(&a.1));
    for (code, _) in ranked {
        if top_codes.len() >= 20 {
            break;
        }
        if !top_codes.contains(&code) {
            top_codes.push(code);
        }
    }

    if stored.account.is_none() && final_area_id > 0 {
        let mut updated = stored.clone();
        updated.account = Some(NikkeAccount {
            game_uid: game_uid.clone(),
            area_id: final_area_id,
            server_name: server_name.clone(),
            nickname: nickname.clone(),
            commander_level: commander_level as i64,
            intl_openid: openid.clone(),
        });
        let _ = save_stored(&updated);
    }

    let mut details_map: HashMap<i64, Value> = HashMap::new();
    let mut state_effects_map: HashMap<String, Value> = HashMap::new();
    if !top_codes.is_empty() {
        let mut detail_body = json!({
            "nikke_area_id": final_area_id,
            "name_codes": top_codes,
        });
        if !openid.is_empty() {
            detail_body["intl_open_id"] = json!(openid);
        }
        if let Ok(det_resp) = post_blablalink(BLABLA_CHAR_DETAILS_URL, cookie, &detail_body) {
            if let Some(arr) = det_resp
                .pointer("/data/character_details")
                .or_else(|| det_resp.pointer("/data/characters"))
                .and_then(|v| v.as_array())
            {
                for item in arr {
                    let code = json_i64(item.get("name_code"));
                    if code > 0 {
                        details_map.insert(code, item.clone());
                    }
                }
            }
            if let Some(effs) = det_resp
                .pointer("/data/state_effects")
                .and_then(|v| v.as_array())
            {
                for eff in effs {
                    let id = json_str(eff.get("id"));
                    if !id.is_empty() {
                        state_effects_map.insert(id, eff.clone());
                    }
                }
            }
        }
    }

    let mut profile = parse_nikke_profile(
        basic,
        outpost,
        &chars_arr,
        &details_map,
        &state_effects_map,
        nickname,
        game_uid,
        server_name,
        commander_level,
        synchro_level,
        outpost_level,
        union_name,
        normal_campaign,
        hard_campaign,
    );

    let icon_id = json_i64(basic.get("icon_id"));
    if let Some(ingame_av) = resolve_ingame_icon_url(icon_id) {
        profile.avatar_url = ingame_av;
    }

    if profile.avatar_url.is_empty() {
        if let Ok(uinfo) = post_blablalink(BLABLA_USER_INFO_NEW_URL, cookie, &json!({})) {
            let av = json_str(
                uinfo
                    .pointer("/data/info/avatar")
                    .or_else(|| uinfo.pointer("/data/avatar")),
            );
            if !av.is_empty() {
                profile.avatar_url = av;
            }
        }
    }
    if profile.avatar_url.is_empty() {
        if let Some(u) = profile.pinned_squad.first().or_else(|| profile.top_squad.first()) {
            if !u.avatar_url.is_empty() {
                profile.avatar_url = u.avatar_url.clone();
            }
        }
    }

    NikkeProfileResponse {
        connected: true,
        fetched_at: now,
        profile: Some(profile),
        error: None,
    }
}

pub fn fetch_nikke_character_detail_sync(
    name_code: i64,
) -> crate::skport_nikke_profile::NikkeCharacterDetailResponse {
    use crate::skport_nikke_profile::{
        parse_nikke_unit_detail_standalone, NikkeCharacterDetailResponse,
    };

    if name_code <= 0 {
        return NikkeCharacterDetailResponse {
            name_code,
            detail: None,
            error: Some("Invalid Nikke ID.".to_string()),
        };
    }

    let stored = load_stored();
    if stored.cookie.trim().is_empty() {
        return NikkeCharacterDetailResponse {
            name_code,
            detail: None,
            error: Some("BlaBlaLink is not connected.".to_string()),
        };
    }
    let cookie = &stored.cookie;

    let (mut area_id, mut openid, used_cache) = match stored.account.as_ref() {
        Some(acc) if acc.area_id > 0 => (acc.area_id, acc.intl_openid.clone(), true),
        _ => match fetch_player_info_with_recovery(cookie) {
            Ok((player_resp, oid)) => {
                let pdata = player_resp.get("data").unwrap_or(&Value::Null);
                (json_i64(pdata.get("area_id")), oid, false)
            }
            Err(err) => {
                return NikkeCharacterDetailResponse {
                    name_code,
                    detail: None,
                    error: Some(err),
                };
            }
        },
    };

    let fetch_once = |aid: i64, oid: &str| -> Result<Value, String> {
        let mut body = json!({
            "nikke_area_id": aid,
            "name_codes": [name_code],
        });
        if !oid.is_empty() {
            body["intl_open_id"] = json!(oid);
        }
        post_blablalink(BLABLA_CHAR_DETAILS_URL, cookie, &body)
    };

    let mut det_resp = match fetch_once(area_id, &openid) {
        Ok(v) => v,
        Err(err) => {
            return NikkeCharacterDetailResponse {
                name_code,
                detail: None,
                error: Some(err),
            };
        }
    };

    if !api_ok(&det_resp) && used_cache {
        if let Ok((player_resp, oid)) = fetch_player_info_with_recovery(cookie) {
            let pdata = player_resp.get("data").unwrap_or(&Value::Null);
            let fresh_area = json_i64(pdata.get("area_id"));
            if fresh_area > 0 {
                area_id = fresh_area;
                openid = oid;
                if let Ok(retry) = fetch_once(area_id, &openid) {
                    det_resp = retry;
                }
            }
        }
    }

    if !api_ok(&det_resp) {
        let code = api_code(&det_resp);
        let msg = json_str(det_resp.get("message").or_else(|| det_resp.get("msg")));
        return NikkeCharacterDetailResponse {
            name_code,
            detail: None,
            error: Some(if msg.is_empty() {
                format!("BlaBlaLink detail lookup failed (code {code}).")
            } else {
                format!("BlaBlaLink error ({code}): {msg}")
            }),
        };
    }

    let mut state_effects_map: HashMap<String, Value> = HashMap::new();
    if let Some(effs) = det_resp
        .pointer("/data/state_effects")
        .and_then(|v| v.as_array())
    {
        for eff in effs {
            let id = json_str(eff.get("id"));
            if !id.is_empty() {
                state_effects_map.insert(id, eff.clone());
            }
        }
    }

    let matched = det_resp
        .pointer("/data/character_details")
        .or_else(|| det_resp.pointer("/data/characters"))
        .and_then(|v| v.as_array())
        .and_then(|arr| {
            arr.iter()
                .find(|item| json_i64(item.get("name_code")) == name_code)
                .or_else(|| arr.first())
        });

    match matched {
        Some(det) => NikkeCharacterDetailResponse {
            name_code,
            detail: Some(parse_nikke_unit_detail_standalone(
                name_code,
                det,
                &state_effects_map,
            )),
            error: None,
        },
        None => NikkeCharacterDetailResponse {
            name_code,
            detail: None,
            error: Some("No tactical detail returned for this Nikke.".to_string()),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_nikke_cookie_and_stage_helpers() {
        let raw = "Cookie: game_uid=123456; game_openid=29080-998877; game_token=abc";
        let norm = normalize_cookie(raw);
        assert_eq!(parse_cookie_value(&norm, "game_uid").as_deref(), Some("123456"));
        assert_eq!(
            parse_cookie_value(&norm, "game_openid").as_deref(),
            Some("29080-998877")
        );
        assert_eq!(area_id_to_server_name(84), "Global");
        assert_eq!(area_id_to_server_name(85), "SEA");
        assert_eq!(to_short_stage("40-22B-1 STAGE"), "40-22B-1");
        assert_eq!(
            blablalink_ingame_resource_url("character/character_avatar_map.json"),
            "https://sg-tools-cdn.blablalink.com/kw-85/7548a00f7a945550ddf0958a80abce46.json"
        );
        assert_eq!(
            blablalink_ingame_resource_url("character/si/si_c233_01_s.webp"),
            "https://sg-tools-cdn.blablalink.com/ys-58/fn-11/68d1c98b88a372bcc9cbd7383f2cf555.webp"
        );
    }
}
