use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

const HOYOLAB_OS_SALT: &str = "6s25p5ox5y14umn1p61aqyyvbvvl3lrt";
const USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

fn hidden_cmd(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn storage_path() -> PathBuf {
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(r"C:\Automation"));
    base.join("Halcyon").join("hoyolab.json")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyolabAccount {
    pub game: String,
    pub uid: String,
    pub nickname: String,
    pub region: String,
    pub region_name: String,
    pub level: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredHoyolab {
    cookie: String,
    accounts: Vec<HoyolabAccount>,
    #[serde(default)]
    selected_uids: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyolabStatus {
    pub connected: bool,
    pub accounts: Vec<HoyolabAccount>,
    pub selected_uids: HashMap<String, String>,
}

fn default_selected_uids(accounts: &[HoyolabAccount]) -> HashMap<String, String> {
    let mut best: HashMap<String, &HoyolabAccount> = HashMap::new();
    for acc in accounts {
        best.entry(acc.game.clone())
            .and_modify(|cur| {
                if acc.level > cur.level {
                    *cur = acc;
                }
            })
            .or_insert(acc);
    }
    best.into_iter()
        .map(|(g, a)| (g, a.uid.clone()))
        .collect()
}

fn resolve_account<'a>(
    stored: &'a StoredHoyolab,
    game: &str,
) -> Option<&'a HoyolabAccount> {
    if let Some(uid) = stored.selected_uids.get(game) {
        if let Some(found) = stored
            .accounts
            .iter()
            .find(|a| a.game == game && &a.uid == uid)
        {
            return Some(found);
        }
    }
    stored
        .accounts
        .iter()
        .filter(|a| a.game == game)
        .max_by_key(|a| a.level)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GenshinNote {
    pub current_resin: i32,
    pub max_resin: i32,
    pub resin_recovery_time: i64,
    pub finished_task_num: i32,
    pub total_task_num: i32,
    pub is_extra_task_reward_received: bool,
    pub current_home_coin: i32,
    pub max_home_coin: i32,
    pub current_expedition_num: i32,
    pub max_expedition_num: i32,
    pub transformer_ready: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StarRailNote {
    pub current_stamina: i32,
    pub max_stamina: i32,
    pub stamina_recover_time: i64,
    pub current_reserve_stamina: i32,
    pub current_train_score: i32,
    pub max_train_score: i32,
    pub accepted_epedition_num: i32,
    pub total_expedition_num: i32,
    pub current_rogue_score: i32,
    pub max_rogue_score: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ZzzNote {
    pub energy_current: i32,
    pub energy_max: i32,
    pub energy_restore_sec: i64,
    pub vitality_current: i32,
    pub vitality_max: i32,
    pub card_sign: String,
    pub vhs_sale_state: String,
    pub bounty_num: i32,
    pub bounty_total: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyolabNotesResponse {
    pub connected: bool,
    pub fetched_at: String,
    pub genshin: Option<GenshinNote>,
    pub star_rail: Option<StarRailNote>,
    pub zzz: Option<ZzzNote>,
    pub error: Option<String>,
}

fn generate_ds() -> String {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let t = now.as_secs();
    // Deterministic-free 6-char lowercase alphanumeric salt
    let mut seed = now.as_nanos() as u64 ^ (t.wrapping_mul(6364136223846793005));
    const CHARS: &[u8] = b"abcdefghijklmnopqrstuvwxyz0123456789";
    let mut r = String::with_capacity(6);
    for _ in 0..6 {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        let idx = ((seed >> 33) as usize) % CHARS.len();
        r.push(CHARS[idx] as char);
    }
    let digest = format!(
        "{:x}",
        md5::compute(format!("salt={HOYOLAB_OS_SALT}&t={t}&r={r}"))
    );
    format!("{t},{r},{digest}")
}

fn hoyo_get(url: &str, cookie: &str) -> Result<Value, String> {
    let ds = generate_ds();
    let out = hidden_cmd("curl.exe")
        .args([
            "-sSL",
            "--max-time",
            "8",
            "-H",
            &format!("Cookie: {cookie}"),
            "-H",
            &format!("DS: {ds}"),
            "-H",
            "x-rpc-app_version: 1.5.0",
            "-H",
            "x-rpc-client_type: 5",
            "-H",
            "x-rpc-language: en-us",
            "-H",
            &format!("User-Agent: {USER_AGENT}"),
            "-H",
            "Referer: https://act.hoyolab.com/",
            "-H",
            "Origin: https://act.hoyolab.com",
            url,
        ])
        .output()
        .map_err(|e| format!("Failed to reach HoYoLAB: {e}"))?;

    if !out.status.success() {
        return Err("HoYoLAB request failed".to_string());
    }

    let text = String::from_utf8_lossy(&out.stdout);
    let parsed: Value = serde_json::from_str(text.trim())
        .map_err(|e| format!("Invalid response from HoYoLAB: {e}"))?;

    let retcode = parsed.get("retcode").and_then(|v| v.as_i64()).unwrap_or(-1);
    if retcode != 0 {
        let msg = parsed
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or("HoYoLAB API error");
        if retcode == 1034 {
            return Err("HoYoLAB triggered a CAPTCHA verification check — try again later.".to_string());
        }
        if retcode == 10001 || retcode == -100 {
            return Err("HoYoLAB cookie expired or invalid. Please reconnect in Settings.".to_string());
        }
        return Err(format!("HoYoLAB error ({retcode}): {msg}"));
    }

    Ok(parsed.get("data").cloned().unwrap_or(Value::Null))
}

fn load_stored() -> Option<StoredHoyolab> {
    let raw = fs::read_to_string(storage_path()).ok()?;
    serde_json::from_str(&raw).ok()
}

fn fetch_roles(cookie: &str) -> Result<Vec<HoyolabAccount>, String> {
    let data = hoyo_get(
        "https://api-account-os.hoyolab.com/binding/api/getUserGameRolesByCookie",
        cookie,
    )?;
    let list = data
        .get("list")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "No game accounts found for this HoYoLAB cookie".to_string())?;

    let mut accounts = Vec::new();
    for item in list {
        let biz = item.get("game_biz").and_then(|v| v.as_str()).unwrap_or("");
        let game = match biz {
            "hk4e_global" => "GenshinImpact",
            "hkrpg_global" => "StarRail",
            "nap_global" => "ZenlessZoneZero",
            _ => continue,
        };
        let uid = item
            .get("game_uid")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if uid.is_empty() {
            continue;
        }
        accounts.push(HoyolabAccount {
            game: game.to_string(),
            uid,
            nickname: item
                .get("nickname")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            region: item
                .get("region")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            region_name: item
                .get("region_name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            level: item.get("level").and_then(|v| v.as_i64()).unwrap_or(0) as i32,
        });
    }

    if accounts.is_empty() {
        return Err("No Genshin, Star Rail, or ZZZ accounts found on this HoYoLAB login.".to_string());
    }
    Ok(accounts)
}

fn parse_i32(v: &Value, key: &str) -> i32 {
    v.get(key)
        .and_then(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.parse().ok())))
        .unwrap_or(0) as i32
}

fn parse_i64(v: &Value, key: &str) -> i64 {
    v.get(key)
        .and_then(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.parse().ok())))
        .unwrap_or(0)
}

fn fetch_genshin_note(cookie: &str, acc: &HoyolabAccount) -> Result<GenshinNote, String> {
    let url = format!(
        "https://bbs-api-os.hoyolab.com/game_record/genshin/api/dailyNote?server={}&role_id={}",
        acc.region, acc.uid
    );
    let d = hoyo_get(&url, cookie)?;
    let transformer_ready = d
        .get("transformer")
        .and_then(|t| t.get("recovery_time"))
        .and_then(|r| r.get("reached"))
        .and_then(|b| b.as_bool())
        .unwrap_or(false);

    Ok(GenshinNote {
        current_resin: parse_i32(&d, "current_resin"),
        max_resin: parse_i32(&d, "max_resin").max(200),
        resin_recovery_time: parse_i64(&d, "resin_recovery_time"),
        finished_task_num: parse_i32(&d, "finished_task_num"),
        total_task_num: parse_i32(&d, "total_task_num").max(4),
        is_extra_task_reward_received: d
            .get("is_extra_task_reward_received")
            .and_then(|b| b.as_bool())
            .unwrap_or(false),
        current_home_coin: parse_i32(&d, "current_home_coin"),
        max_home_coin: parse_i32(&d, "max_home_coin"),
        current_expedition_num: parse_i32(&d, "current_expedition_num"),
        max_expedition_num: parse_i32(&d, "max_expedition_num"),
        transformer_ready,
    })
}

fn fetch_hsr_note(cookie: &str, acc: &HoyolabAccount) -> Result<StarRailNote, String> {
    let url = format!(
        "https://bbs-api-os.hoyolab.com/game_record/hkrpg/api/note?server={}&role_id={}",
        acc.region, acc.uid
    );
    let d = hoyo_get(&url, cookie)?;
    Ok(StarRailNote {
        current_stamina: parse_i32(&d, "current_stamina"),
        max_stamina: parse_i32(&d, "max_stamina").max(300),
        stamina_recover_time: parse_i64(&d, "stamina_recover_time"),
        current_reserve_stamina: parse_i32(&d, "current_reserve_stamina"),
        current_train_score: parse_i32(&d, "current_train_score"),
        max_train_score: parse_i32(&d, "max_train_score").max(500),
        accepted_epedition_num: parse_i32(&d, "accepted_epedition_num"),
        total_expedition_num: parse_i32(&d, "total_expedition_num"),
        current_rogue_score: parse_i32(&d, "current_rogue_score"),
        max_rogue_score: parse_i32(&d, "max_rogue_score"),
    })
}

fn fetch_zzz_note(cookie: &str, acc: &HoyolabAccount) -> Result<ZzzNote, String> {
    let url = format!(
        "https://sg-public-api.hoyolab.com/event/game_record_zzz/api/zzz/note?server={}&role_id={}",
        acc.region, acc.uid
    );
    let d = hoyo_get(&url, cookie)?;
    let energy = d.get("energy").unwrap_or(&Value::Null);
    let energy_prog = energy.get("progress").unwrap_or(&Value::Null);
    let vitality = d.get("vitality").unwrap_or(&Value::Null);
    let vhs = d.get("vhs_sale").unwrap_or(&Value::Null);
    let bounty = d.get("bounty_commission").unwrap_or(&Value::Null);

    Ok(ZzzNote {
        energy_current: parse_i32(energy_prog, "current"),
        energy_max: parse_i32(energy_prog, "max").max(240),
        energy_restore_sec: parse_i64(energy, "restore"),
        vitality_current: parse_i32(vitality, "current"),
        vitality_max: parse_i32(vitality, "max").max(400),
        card_sign: d
            .get("card_sign")
            .and_then(|v| v.as_str())
            .unwrap_or("CardSignNo")
            .to_string(),
        vhs_sale_state: vhs
            .get("sale_state")
            .and_then(|v| v.as_str())
            .unwrap_or("SaleStateNo")
            .to_string(),
        bounty_num: parse_i32(bounty, "num"),
        bounty_total: parse_i32(bounty, "total"),
    })
}

#[tauri::command]
pub async fn get_hoyolab_status() -> Result<HoyolabStatus, String> {
    tauri::async_runtime::spawn_blocking(|| match load_stored() {
        Some(stored) => {
            let mut selected = default_selected_uids(&stored.accounts);
            for (k, v) in stored.selected_uids {
                selected.insert(k, v);
            }
            HoyolabStatus {
                connected: !stored.cookie.trim().is_empty(),
                accounts: stored.accounts,
                selected_uids: selected,
            }
        }
        None => HoyolabStatus {
            connected: false,
            accounts: Vec::new(),
            selected_uids: HashMap::new(),
        },
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn save_hoyolab_cookie(cookie: String) -> Result<HoyolabStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let cleaned = cookie.trim().trim_matches('"').to_string();
        if cleaned.is_empty() {
            return Err("Please paste a valid HoYoLAB cookie string.".to_string());
        }
        let accounts = fetch_roles(&cleaned)?;
        let selected_uids = default_selected_uids(&accounts);
        let stored = StoredHoyolab {
            cookie: cleaned,
            accounts: accounts.clone(),
            selected_uids: selected_uids.clone(),
        };
        let path = storage_path();
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create config directory: {e}"))?;
        }
        let json_str = serde_json::to_string_pretty(&stored)
            .map_err(|e| format!("Failed to serialize HoYoLAB config: {e}"))?;
        fs::write(&path, json_str)
            .map_err(|e| format!("Failed to save HoYoLAB credentials: {e}"))?;

        Ok(HoyolabStatus {
            connected: true,
            accounts,
            selected_uids,
        })
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn set_hoyolab_account(game: String, uid: String) -> Result<HoyolabStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut stored = load_stored().ok_or_else(|| "HoYoLAB is not connected".to_string())?;
        if !stored
            .accounts
            .iter()
            .any(|a| a.game == game && a.uid == uid)
        {
            return Err("Selected account not found".to_string());
        }
        let mut selected = default_selected_uids(&stored.accounts);
        for (k, v) in stored.selected_uids.iter() {
            selected.insert(k.clone(), v.clone());
        }
        selected.insert(game, uid);
        stored.selected_uids = selected.clone();

        let path = storage_path();
        let json_str = serde_json::to_string_pretty(&stored)
            .map_err(|e| format!("Failed to serialize HoYoLAB config: {e}"))?;
        fs::write(&path, json_str)
            .map_err(|e| format!("Failed to save selected account: {e}"))?;

        Ok(HoyolabStatus {
            connected: true,
            accounts: stored.accounts,
            selected_uids: selected,
        })
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn disconnect_hoyolab() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| {
        let path = storage_path();
        if path.exists() {
            fs::remove_file(&path)
                .map_err(|e| format!("Failed to remove HoYoLAB credentials: {e}"))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

pub(crate) fn fetch_stamina_for_game_sync(game: &str) -> Result<(i32, i32, String), String> {
    if game == "Endfield" {
        return crate::endfield_api::fetch_endfield_stamina_sync();
    }
    if game == "Arknights" {
        return crate::arknights_api::fetch_arknights_stamina_sync();
    }
    let stored = load_stored().ok_or_else(|| "HoYoLAB is not connected".to_string())?;
    let acc = resolve_account(&stored, game)
        .ok_or_else(|| format!("No HoYoLAB account linked for {game}"))?;

    match game {
        "GenshinImpact" => {
            let note = fetch_genshin_note(&stored.cookie, acc)?;
            Ok((note.current_resin, note.max_resin, "Resin".to_string()))
        }
        "StarRail" => {
            let note = fetch_hsr_note(&stored.cookie, acc)?;
            Ok((
                note.current_stamina,
                note.max_stamina,
                "Trailblaze Power".to_string(),
            ))
        }
        "ZenlessZoneZero" => {
            let note = fetch_zzz_note(&stored.cookie, acc)?;
            Ok((
                note.energy_current,
                note.energy_max,
                "Battery Charge".to_string(),
            ))
        }
        _ => Err(format!("Unsupported HoYoLAB game: {game}")),
    }
}

#[tauri::command]
pub async fn fetch_hoyolab_notes() -> Result<HoyolabNotesResponse, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let Some(stored) = load_stored() else {
            return HoyolabNotesResponse {
                connected: false,
                fetched_at: String::new(),
                genshin: None,
                star_rail: None,
                zzz: None,
                error: None,
            };
        };

        let gi_acc = resolve_account(&stored, "GenshinImpact").cloned();
        let hsr_acc = resolve_account(&stored, "StarRail").cloned();
        let zzz_acc = resolve_account(&stored, "ZenlessZoneZero").cloned();

        let c1 = stored.cookie.clone();
        let c2 = stored.cookie.clone();
        let c3 = stored.cookie.clone();

        let h_gi = thread::spawn(move || gi_acc.map(|a| fetch_genshin_note(&c1, &a)));
        let h_hsr = thread::spawn(move || hsr_acc.map(|a| fetch_hsr_note(&c2, &a)));
        let h_zzz = thread::spawn(move || zzz_acc.map(|a| fetch_zzz_note(&c3, &a)));

        let mut first_err: Option<String> = None;

        let genshin = match h_gi.join().ok().flatten() {
            Some(Ok(n)) => Some(n),
            Some(Err(e)) => {
                first_err.get_or_insert(e);
                None
            }
            None => None,
        };
        let star_rail = match h_hsr.join().ok().flatten() {
            Some(Ok(n)) => Some(n),
            Some(Err(e)) => {
                first_err.get_or_insert(e);
                None
            }
            None => None,
        };
        let zzz = match h_zzz.join().ok().flatten() {
            Some(Ok(n)) => Some(n),
            Some(Err(e)) => {
                first_err.get_or_insert(e);
                None
            }
            None => None,
        };

        let fetched_at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs().to_string())
            .unwrap_or_default();

        HoyolabNotesResponse {
            connected: true,
            fetched_at,
            genshin,
            star_rail,
            zzz,
            error: first_err,
        }
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))
}

/* ===========================
   HOYOLAB DAILY WEB CHECK-IN
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct HoyolabGameCheckin {
    pub signed: bool,
    pub total_days: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct HoyolabCheckinStatus {
    pub connected: bool,
    pub genshin: Option<HoyolabGameCheckin>,
    pub star_rail: Option<HoyolabGameCheckin>,
    pub zzz: Option<HoyolabGameCheckin>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyolabCheckinResult {
    pub game: String,
    pub success: bool,
    pub already_claimed: bool,
    pub message: String,
}

fn checkin_endpoints(game: &str) -> Option<(&'static str, &'static str, &'static str, Option<&'static str>)> {
    match game {
        "GenshinImpact" => Some((
            "https://sg-hk4e-api.hoyolab.com/event/sol/info?lang=en-us&act_id=e202102251931481",
            "https://sg-hk4e-api.hoyolab.com/event/sol/sign?lang=en-us",
            "e202102251931481",
            None,
        )),
        "StarRail" => Some((
            "https://sg-public-api.hoyolab.com/event/luna/os/info?lang=en-us&act_id=e202303301540311",
            "https://sg-public-api.hoyolab.com/event/luna/os/sign?lang=en-us",
            "e202303301540311",
            None,
        )),
        "ZenlessZoneZero" => Some((
            "https://sg-public-api.hoyolab.com/event/luna/zzz/os/info?lang=en-us&act_id=e202406031448091",
            "https://sg-public-api.hoyolab.com/event/luna/zzz/os/sign?lang=en-us",
            "e202406031448091",
            Some("zzz"),
        )),
        _ => None,
    }
}

fn curl_hoyolab_checkin(
    method: &str,
    url: &str,
    cookie: &str,
    signgame: Option<&str>,
    body: Option<&str>,
) -> Result<Value, String> {
    let mut cmd = hidden_cmd("curl.exe");
    cmd.args([
        "-sS",
        "--max-time",
        "12",
        "-X",
        method,
        "-H",
        &format!("Cookie: {cookie}"),
        "-H",
        &format!("User-Agent: {USER_AGENT}"),
        "-H",
        "Origin: https://act.hoyolab.com",
        "-H",
        "Referer: https://act.hoyolab.com/",
        "-H",
        "Accept: application/json, text/plain, */*",
    ]);
    if let Some(sg) = signgame {
        cmd.args(["-H", &format!("x-rpc-signgame: {sg}")]);
    }
    if let Some(b) = body {
        cmd.args(["-H", "Content-Type: application/json", "--data-raw", b]);
    }
    cmd.arg(url);

    let out = cmd
        .output()
        .map_err(|e| format!("Failed to reach HoYoLAB check-in: {e}"))?;
    if !out.status.success() {
        return Err("HoYoLAB check-in request failed".to_string());
    }
    serde_json::from_slice(&out.stdout)
        .map_err(|e| format!("Invalid HoYoLAB check-in response: {e}"))
}

fn query_game_checkin_sync(cookie: &str, game: &str) -> Option<HoyolabGameCheckin> {
    let (info_url, _, _, signgame) = checkin_endpoints(game)?;
    let resp = curl_hoyolab_checkin("GET", info_url, cookie, signgame, None).ok()?;
    let retcode = resp.get("retcode").and_then(|v| v.as_i64()).unwrap_or(-1);
    if retcode != 0 {
        return None;
    }
    let data = resp.get("data")?;
    let signed = data
        .get("is_sign")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let total_days = data
        .get("total_sign_day")
        .and_then(|v| v.as_i64())
        .unwrap_or(0) as i32;
    Some(HoyolabGameCheckin { signed, total_days })
}

#[tauri::command]
pub async fn get_hoyolab_checkin_status() -> Result<HoyolabCheckinStatus, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let Some(stored) = load_stored() else {
            return HoyolabCheckinStatus::default();
        };
        let has_gi = resolve_account(&stored, "GenshinImpact").is_some();
        let has_hsr = resolve_account(&stored, "StarRail").is_some();
        let has_zzz = resolve_account(&stored, "ZenlessZoneZero").is_some();

        let c1 = stored.cookie.clone();
        let c2 = stored.cookie.clone();
        let c3 = stored.cookie.clone();

        let h1 = thread::spawn(move || {
            if has_gi {
                query_game_checkin_sync(&c1, "GenshinImpact")
            } else {
                None
            }
        });
        let h2 = thread::spawn(move || {
            if has_hsr {
                query_game_checkin_sync(&c2, "StarRail")
            } else {
                None
            }
        });
        let h3 = thread::spawn(move || {
            if has_zzz {
                query_game_checkin_sync(&c3, "ZenlessZoneZero")
            } else {
                None
            }
        });

        HoyolabCheckinStatus {
            connected: true,
            genshin: h1.join().ok().flatten(),
            star_rail: h2.join().ok().flatten(),
            zzz: h3.join().ok().flatten(),
        }
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn claim_hoyolab_checkin(game: String) -> Result<HoyolabCheckinResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let stored = load_stored().ok_or_else(|| "HoYoLAB is not connected".to_string())?;
        let (_, sign_url, act_id, signgame) = checkin_endpoints(&game)
            .ok_or_else(|| format!("Daily web check-in is not supported for {game}"))?;

        let body = format!(r#"{{"act_id":"{act_id}"}}"#);
        let resp = curl_hoyolab_checkin("POST", sign_url, &stored.cookie, signgame, Some(&body))?;
        let retcode = resp.get("retcode").and_then(|v| v.as_i64()).unwrap_or(-1);
        let msg = resp
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();

        if retcode == 0 {
            let gt_risk = resp
                .pointer("/data/is_risk")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            if gt_risk {
                return Err(
                    "HoYoLAB requested captcha verification — sign in once in your browser to clear it."
                        .to_string(),
                );
            }
            return Ok(HoyolabCheckinResult {
                game,
                success: true,
                already_claimed: false,
                message: "Claimed HoYoLAB daily web check-in!".to_string(),
            });
        }
        if retcode == -5003 || msg.to_lowercase().contains("already") {
            return Ok(HoyolabCheckinResult {
                game,
                success: true,
                already_claimed: true,
                message: "Already checked in on HoYoLAB today.".to_string(),
            });
        }

        Err(if msg.is_empty() {
            format!("HoYoLAB check-in failed (retcode {retcode})")
        } else {
            format!("HoYoLAB check-in failed: {msg}")
        })
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

/* ===========================
   ENDGAME PROGRESS & RESETS
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndgameModeEntry {
    pub id: String,
    pub game: String,
    pub name: String,
    pub progress: i32,
    pub max_progress: i32,
    pub progress_label: String,
    pub detail: String,
    pub end_time: i64,
    pub cleared: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndgameSummaryResponse {
    pub connected: bool,
    pub fetched_at: String,
    pub modes: Vec<EndgameModeEntry>,
}

fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = y - if m <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

fn parse_hoyo_timestamp(val: Option<&Value>, utc_offset_hours: i64) -> i64 {
    let Some(v) = val else { return 0 };
    if let Some(n) = v.as_i64() {
        return n;
    }
    if let Some(s) = v.as_str() {
        if let Ok(n) = s.trim().parse::<i64>() {
            return n;
        }
    }
    if let Some(obj) = v.as_object() {
        let year = obj.get("year").and_then(|x| x.as_i64()).unwrap_or(0);
        let month = obj.get("month").and_then(|x| x.as_i64()).unwrap_or(0);
        let day = obj.get("day").and_then(|x| x.as_i64()).unwrap_or(0);
        if year >= 2020 && (1..=12).contains(&month) && (1..=31).contains(&day) {
            let hour = obj.get("hour").and_then(|x| x.as_i64()).unwrap_or(4);
            let minute = obj.get("minute").and_then(|x| x.as_i64()).unwrap_or(0);
            let second = obj.get("second").and_then(|x| x.as_i64()).unwrap_or(0);
            let days = days_from_civil(year, month, day);
            return days * 86400 + (hour - utc_offset_hours) * 3600 + minute * 60 + second;
        }
    }
    0
}

fn region_utc_offset(region: &str) -> i64 {
    if region.contains("usa") || region.contains("america") {
        -5
    } else if region.contains("euro") || region.contains("eu") {
        1
    } else {
        8
    }
}

fn fetch_genshin_endgame(cookie: &str, acc: &HoyolabAccount) -> Vec<EndgameModeEntry> {
    let mut modes = Vec::new();
    let tz = region_utc_offset(&acc.region);

    // 1. Spiral Abyss
    let abyss_url = format!(
        "https://bbs-api-os.hoyolab.com/game_record/genshin/api/spiralAbyss?schedule_type=1&server={}&role_id={}",
        acc.region, acc.uid
    );
    if let Ok(d) = hoyo_get(&abyss_url, cookie) {
        let stars = parse_i32(&d, "total_star");
        let max_floor = d
            .get("max_floor")
            .and_then(|v| v.as_str())
            .unwrap_or("0-0")
            .to_string();
        let end_time = parse_hoyo_timestamp(d.get("end_time"), tz);
        modes.push(EndgameModeEntry {
            id: "gi_abyss".to_string(),
            game: "GenshinImpact".to_string(),
            name: "Spiral Abyss".to_string(),
            progress: stars,
            max_progress: 36,
            progress_label: format!("{stars} / 36 ★"),
            detail: if max_floor == "0-0" || max_floor.is_empty() {
                "Not started".to_string()
            } else {
                format!("Floor {max_floor}")
            },
            end_time,
            cleared: stars >= 36,
        });
    }

    // 2. Imaginarium Theater
    let theater_url = format!(
        "https://bbs-api-os.hoyolab.com/game_record/genshin/api/role_combat?server={}&role_id={}&need_detail=false",
        acc.region, acc.uid
    );
    if let Ok(d) = hoyo_get(&theater_url, cookie) {
        if let Some(cur) = d.get("data").and_then(|v| v.as_array()).and_then(|a| a.first()) {
            let stat = cur.get("stat").unwrap_or(&Value::Null);
            let sched = cur.get("schedule").unwrap_or(&Value::Null);
            let act = parse_i32(stat, "max_round_id");
            let stella = parse_i32(stat, "medal_num");
            let diff = parse_i32(stat, "difficulty_id");
            let max_acts = match diff {
                1 => 3,
                2 => 6,
                3 => 8,
                5 => 12,
                _ => 10,
            };
            let end_time = parse_hoyo_timestamp(
                sched.get("end_time").or_else(|| sched.get("end_date_time")),
                tz,
            );
            modes.push(EndgameModeEntry {
                id: "gi_theater".to_string(),
                game: "GenshinImpact".to_string(),
                name: "Imaginarium Theater".to_string(),
                progress: act,
                max_progress: max_acts,
                progress_label: format!("Act {act} / {max_acts}"),
                detail: if stella > 0 {
                    format!("{stella} Stella earned")
                } else if act > 0 {
                    "In progress".to_string()
                } else {
                    "Not started".to_string()
                },
                end_time,
                cleared: act >= max_acts,
            });
        }
    }

    // 3. Stygian Onslaught (hard_challenge)
    let hard_url = format!(
        "https://bbs-api-os.hoyolab.com/game_record/genshin/api/hard_challenge?server={}&role_id={}&need_detail=false",
        acc.region, acc.uid
    );
    if let Ok(d) = hoyo_get(&hard_url, cookie) {
        if let Some(cur) = d.get("data").and_then(|v| v.as_array()).and_then(|a| a.first()) {
            let sched = cur.get("schedule").unwrap_or(&Value::Null);
            let end_time = parse_hoyo_timestamp(
                sched.get("end_time").or_else(|| sched.get("end_date_time")),
                tz,
            );
            let best_diff = cur
                .pointer("/single/best/difficulty")
                .and_then(|v| v.as_i64())
                .unwrap_or(0) as i32;
            if end_time > 0 || best_diff > 0 {
                modes.push(EndgameModeEntry {
                    id: "gi_stygian".to_string(),
                    game: "GenshinImpact".to_string(),
                    name: "Stygian Onslaught".to_string(),
                    progress: best_diff,
                    max_progress: 6,
                    progress_label: if best_diff > 0 {
                        format!("Diff {best_diff} / 6")
                    } else {
                        "Not cleared".to_string()
                    },
                    detail: if best_diff >= 5 {
                        "Fearless / Dire cleared".to_string()
                    } else if best_diff >= 3 {
                        "Primogems claimed".to_string()
                    } else {
                        "Event endgame".to_string()
                    },
                    end_time,
                    cleared: best_diff >= 3,
                });
            }
        }
    }

    modes
}

fn fetch_hsr_endgame(cookie: &str, acc: &HoyolabAccount) -> Vec<EndgameModeEntry> {
    let mut modes = Vec::new();
    let tz = region_utc_offset(&acc.region);

    let endpoints = [
        (
            "hsr_moc",
            "Memory of Chaos",
            "https://bbs-api-os.hoyolab.com/game_record/hkrpg/api/challenge",
            36,
        ),
        (
            "hsr_pf",
            "Pure Fiction",
            "https://bbs-api-os.hoyolab.com/game_record/hkrpg/api/challenge_story",
            12,
        ),
        (
            "hsr_as",
            "Apocalyptic Shadow",
            "https://bbs-api-os.hoyolab.com/game_record/hkrpg/api/challenge_boss",
            12,
        ),
    ];

    for (id, name, base, max_stars) in endpoints {
        let url = format!(
            "{base}?schedule_type=1&server={}&role_id={}&need_all=true",
            acc.region, acc.uid
        );
        if let Ok(d) = hoyo_get(&url, cookie) {
            let stars = parse_i32(&d, "star_num");
            let max_floor = d
                .get("max_floor")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let end_time = parse_hoyo_timestamp(
                d.get("end_time")
                    .or_else(|| d.pointer("/groups/0/end_time")),
                tz,
            );
            modes.push(EndgameModeEntry {
                id: id.to_string(),
                game: "StarRail".to_string(),
                name: name.to_string(),
                progress: stars,
                max_progress: max_stars,
                progress_label: format!("{stars} / {max_stars} ★"),
                detail: if max_floor.is_empty() {
                    if stars > 0 {
                        "In progress".to_string()
                    } else {
                        "Not started".to_string()
                    }
                } else {
                    max_floor
                },
                end_time,
                cleared: stars >= max_stars,
            });
        }
    }

    modes
}

fn fetch_zzz_endgame(cookie: &str, acc: &HoyolabAccount) -> Vec<EndgameModeEntry> {
    let mut modes = Vec::new();
    let tz = region_utc_offset(&acc.region);

    // 1. Shiyu Defense (uses server + role_id)
    let shiyu_v2 = format!(
        "https://sg-public-api.hoyolab.com/event/game_record_zzz/api/zzz/hadal_info_v2?schedule_type=1&server={}&role_id={}",
        acc.region, acc.uid
    );
    let shiyu_v1 = format!(
        "https://sg-public-api.hoyolab.com/event/game_record_zzz/api/zzz/challenge?schedule_type=1&server={}&role_id={}",
        acc.region, acc.uid
    );
    let shiyu_data = hoyo_get(&shiyu_v2, cookie).or_else(|_| hoyo_get(&shiyu_v1, cookie));
    if let Ok(d) = shiyu_data {
        let end_time = parse_hoyo_timestamp(
            d.get("hadal_end_time")
                .or_else(|| d.get("end_time"))
                .or_else(|| d.pointer("/hadal_info_v2/hadal_end_time")),
            tz,
        );
        // Count S-rank stages across either v1 all_floor_detail or v2 rating_list/fifth_layer_detail
        let mut s_count = 0i32;
        let mut total_floors = 0i32;
        if let Some(floors) = d.get("all_floor_detail").and_then(|v| v.as_array()) {
            total_floors = floors.len() as i32;
            for f in floors {
                if f.get("rating").and_then(|v| v.as_str()) == Some("S") {
                    s_count += 1;
                }
            }
        } else if let Some(ratings) = d
            .get("rating_list")
            .or_else(|| d.pointer("/hadal_info_v2/rating_list"))
            .and_then(|v| v.as_array())
        {
            for r in ratings {
                let rating = r.get("rating").and_then(|v| v.as_str()).unwrap_or("");
                let times = parse_i32(r, "times");
                total_floors += times;
                if rating == "S" {
                    s_count += times;
                }
            }
        }
        let max_nodes = total_floors.max(7);
        modes.push(EndgameModeEntry {
            id: "zzz_shiyu".to_string(),
            game: "ZenlessZoneZero".to_string(),
            name: "Shiyu Defense".to_string(),
            progress: s_count,
            max_progress: max_nodes,
            progress_label: format!("{s_count} / {max_nodes} S"),
            detail: if s_count >= max_nodes {
                "All frontiers S-rank".to_string()
            } else if total_floors > 0 {
                format!("{total_floors} frontiers cleared")
            } else {
                "Not started".to_string()
            },
            end_time,
            cleared: s_count >= max_nodes,
        });
    }

    // 2. Deadly Assault (uses uid + region)
    let da_url = format!(
        "https://sg-public-api.hoyolab.com/event/game_record_zzz/api/zzz/mem_detail?schedule_type=1&uid={}&region={}",
        acc.uid, acc.region
    );
    if let Ok(d) = hoyo_get(&da_url, cookie) {
        let total_star = parse_i32(&d, "total_star");
        let total_score = parse_i64(&d, "total_score");
        let end_time = parse_hoyo_timestamp(
            d.get("end_time").or_else(|| d.pointer("/end_date_time")),
            tz,
        );
        modes.push(EndgameModeEntry {
            id: "zzz_deadly_assault".to_string(),
            game: "ZenlessZoneZero".to_string(),
            name: "Deadly Assault".to_string(),
            progress: total_star,
            max_progress: 9,
            progress_label: format!("{total_star} / 9 ★"),
            detail: if total_score > 0 {
                format!("Score {}", total_score)
            } else {
                "Not started".to_string()
            },
            end_time,
            cleared: total_star >= 6,
        });
    }

    modes
}

#[tauri::command]
pub async fn fetch_hoyolab_endgame() -> Result<EndgameSummaryResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(stored) = load_stored() else {
            return EndgameSummaryResponse {
                connected: false,
                fetched_at: crate::runner::now_iso_like(),
                modes: Vec::new(),
            };
        };

        let cookie = stored.cookie.clone();
        let gi = resolve_account(&stored, "GenshinImpact").cloned();
        let hsr = resolve_account(&stored, "StarRail").cloned();
        let zzz = resolve_account(&stored, "ZenlessZoneZero").cloned();

        let c1 = cookie.clone();
        let h1 = thread::spawn(move || {
            gi.map(|a| fetch_genshin_endgame(&c1, &a))
                .unwrap_or_default()
        });
        let c2 = cookie.clone();
        let h2 = thread::spawn(move || {
            hsr.map(|a| fetch_hsr_endgame(&c2, &a)).unwrap_or_default()
        });
        let c3 = cookie;
        let h3 = thread::spawn(move || {
            zzz.map(|a| fetch_zzz_endgame(&c3, &a)).unwrap_or_default()
        });

        let mut modes = Vec::new();
        modes.extend(h1.join().unwrap_or_default());
        modes.extend(h2.join().unwrap_or_default());
        modes.extend(h3.join().unwrap_or_default());

        EndgameSummaryResponse {
            connected: true,
            fetched_at: crate::runner::now_iso_like(),
            modes,
        }
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))
}

/* ===========================
   1-CLICK REDEEM CODES
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RedeemCodeEntry {
    pub code: String,
    pub game: String,
    pub rewards: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RedeemCodeResult {
    pub code: String,
    pub game: String,
    pub success: bool,
    pub already_claimed: bool,
    pub message: String,
}

fn fetch_codes_for_game(api_slug: &str, game_id: &str) -> Vec<RedeemCodeEntry> {
    let url = format!("https://hoyo-codes.seria.moe/codes?game={api_slug}");
    let out = hidden_cmd("curl.exe")
        .args([
            "-sSL",
            "--max-time",
            "8",
            "-H",
            &format!("User-Agent: {USER_AGENT}"),
            &url,
        ])
        .output();
    let Ok(o) = out else { return Vec::new() };
    if !o.status.success() {
        return Vec::new();
    }
    let raw = String::from_utf8_lossy(&o.stdout);
    let Ok(parsed) = serde_json::from_str::<Value>(raw.trim()) else {
        return Vec::new();
    };
    let Some(arr) = parsed.get("codes").and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    let mut res = Vec::new();
    for item in arr {
        let status = item.get("status").and_then(|v| v.as_str()).unwrap_or("OK");
        if !status.eq_ignore_ascii_case("OK") {
            continue;
        }
        let code = item
            .get("code")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if code.is_empty() {
            continue;
        }
        let rewards = item
            .get("rewards")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .replace(';', " · ")
            .replace('*', " ×");
        res.push(RedeemCodeEntry {
            code,
            game: game_id.to_string(),
            rewards,
        });
    }
    res
}

#[tauri::command]
pub async fn fetch_active_redeem_codes() -> Result<Vec<RedeemCodeEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let h1 = thread::spawn(|| fetch_codes_for_game("genshin", "GenshinImpact"));
        let h2 = thread::spawn(|| fetch_codes_for_game("hkrpg", "StarRail"));
        let h3 = thread::spawn(|| fetch_codes_for_game("nap", "ZenlessZoneZero"));
        let mut all = Vec::new();
        all.extend(h1.join().unwrap_or_default());
        all.extend(h2.join().unwrap_or_default());
        all.extend(h3.join().unwrap_or_default());
        all
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn redeem_hoyolab_code(game: String, code: String) -> Result<RedeemCodeResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let clean_code = code.trim().to_string();
        if clean_code.is_empty() {
            return Err("Enter a redemption code.".to_string());
        }
        let stored = load_stored().ok_or_else(|| "HoYoLAB is not connected".to_string())?;
        let acc = resolve_account(&stored, &game)
            .ok_or_else(|| format!("No {game} account found on your HoYoLAB login."))?;

        let url = match game.as_str() {
            "GenshinImpact" => format!(
                "https://sg-hk4e-api.hoyolab.com/common/apicdkey/api/webExchangeCdkey?uid={}&region={}&lang=en&cdkey={}&game_biz=hk4e_global",
                acc.uid, acc.region, clean_code
            ),
            "StarRail" => format!(
                "https://sg-hkrpg-api.hoyolab.com/common/apicdkey/api/webExchangeCdkeyHyl?uid={}&region={}&lang=en&cdkey={}&game_biz=hkrpg_global",
                acc.uid, acc.region, clean_code
            ),
            "ZenlessZoneZero" => format!(
                "https://public-operation-nap.hoyolab.com/common/apicdkey/api/webExchangeCdkeyHyl?uid={}&region={}&lang=en&cdkey={}&game_biz=nap_global",
                acc.uid, acc.region, clean_code
            ),
            _ => return Err(format!("Code redemption is not supported for {game}")),
        };

        let out = hidden_cmd("curl.exe")
            .args([
                "-sSL",
                "--max-time",
                "10",
                "-H",
                &format!("Cookie: {}", stored.cookie),
                "-H",
                &format!("User-Agent: {USER_AGENT}"),
                "-H",
                "Referer: https://act.hoyolab.com/",
                "-H",
                "Origin: https://act.hoyolab.com",
                &url,
            ])
            .output()
            .map_err(|e| format!("Failed to reach HoYoLAB redeem API: {e}"))?;

        let text = String::from_utf8_lossy(&out.stdout);
        let parsed: Value = serde_json::from_str(text.trim())
            .map_err(|e| format!("Unexpected response from HoYoLAB redeem API: {e}"))?;

        let retcode = parsed.get("retcode").and_then(|v| v.as_i64()).unwrap_or(-1);
        let msg = parsed
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();

        if retcode == 0 {
            return Ok(RedeemCodeResult {
                code: clean_code,
                game,
                success: true,
                already_claimed: false,
                message: "Redeemed! Rewards sent to in-game mail.".to_string(),
            });
        }
        if retcode == -2017 || retcode == -2018 || msg.to_lowercase().contains("already") {
            return Ok(RedeemCodeResult {
                code: clean_code,
                game,
                success: true,
                already_claimed: true,
                message: "Already redeemed on this account.".to_string(),
            });
        }
        if retcode == -2016 {
            return Err("Redemption cooldown — wait 5 seconds before redeeming the next code.".to_string());
        }
        if retcode == -2001 {
            return Err("This redemption code has expired.".to_string());
        }
        if retcode == -2003 {
            return Err("Invalid redemption code.".to_string());
        }
        if retcode == -100 || retcode == 10001 {
            return Err("HoYoLAB cookie expired or missing cookie_token_v2 — reconnect HoYoLAB in Settings.".to_string());
        }

        Err(if msg.is_empty() {
            format!("Redemption failed (retcode {retcode})")
        } else {
            msg
        })
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}
