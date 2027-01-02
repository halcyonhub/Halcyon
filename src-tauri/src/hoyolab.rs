use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::api_common::{
    days_from_civil, halcyon_data_file, jbool, ji32_key as parse_i32, ji64_key as parse_i64,
    load_json_file, save_json_pretty,
};
use crate::http_client::swr_cache;

const HOYOLAB_OS_SALT: &str = "6s25p5ox5y14umn1p61aqyyvbvvl3lrt";
pub(crate) const USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

static DS_COUNTER: AtomicU64 = AtomicU64::new(1);

fn storage_path() -> PathBuf {
    halcyon_data_file("hoyolab.json")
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

/// `%APPDATA%\Halcyon\hoyolab.json`. `cookie` is DPAPI-sealed on disk (see
/// [`crate::security`]); in memory it is always plaintext. Shared with `hoyo_profile`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct StoredHoyolab {
    pub(crate) cookie: String,
    pub(crate) accounts: Vec<HoyolabAccount>,
    #[serde(default)]
    pub(crate) selected_uids: HashMap<String, String>,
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

fn merge_selected_uids(
    accounts: &[HoyolabAccount],
    prior: Option<&HashMap<String, String>>,
) -> HashMap<String, String> {
    let mut selected = default_selected_uids(accounts);
    if let Some(prev) = prior {
        for (game, uid) in prev {
            if accounts.iter().any(|a| &a.game == game && &a.uid == uid) {
                selected.insert(game.clone(), uid.clone());
            }
        }
    }
    selected
}

pub(crate) fn resolve_account<'a>(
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

pub(crate) fn generate_ds() -> String {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let t = now.as_secs();
    let seq = DS_COUNTER.fetch_add(1, Ordering::Relaxed);
    // Mix monotonic counter with nanosecond clock so concurrent same-second calls never collide
    let mut seed = (now.as_nanos() as u64)
        ^ t.wrapping_mul(6364136223846793005)
        ^ seq.wrapping_mul(0x9E3779B97F4A7C15);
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

pub(crate) fn hoyo_raw_get(url: &str, cookie: &str, timeout_secs: u64) -> Result<Value, String> {
    let _permit = crate::http_client::acquire_hoyolab_slot();
    let ds = generate_ds();
    let resp = crate::http_client::get(
        url,
        &[
            ("Cookie", cookie),
            ("DS", &ds),
            ("x-rpc-app_version", "1.5.0"),
            ("x-rpc-client_type", "5"),
            ("x-rpc-language", "en-us"),
            ("User-Agent", USER_AGENT),
            ("Referer", "https://act.hoyolab.com/"),
            ("Origin", "https://act.hoyolab.com"),
        ],
        timeout_secs,
    )
    .map_err(|e| format!("Failed to reach HoYoLAB: {e}"))?;
    if !resp.is_success() {
        return Err(format!("HoYoLAB request failed (HTTP {})", resp.status));
    }
    serde_json::from_slice(&resp.body).map_err(|e| format!("Invalid response from HoYoLAB: {e}"))
}

pub(crate) fn hoyo_raw_post(
    url: &str,
    cookie: &str,
    body: &Value,
    timeout_secs: u64,
) -> Result<Value, String> {
    let _permit = crate::http_client::acquire_hoyolab_slot();
    let ds = generate_ds();
    let payload = body.to_string();
    let resp = crate::http_client::post_json(
        url,
        &[
            ("Content-Type", "application/json"),
            ("Cookie", cookie),
            ("DS", &ds),
            ("x-rpc-app_version", "1.5.0"),
            ("x-rpc-client_type", "5"),
            ("x-rpc-language", "en-us"),
            ("Origin", "https://act.hoyolab.com"),
            ("Referer", "https://act.hoyolab.com/"),
            ("User-Agent", USER_AGENT),
        ],
        &payload,
        timeout_secs,
    )
    .map_err(|e| format!("Failed to reach HoYoLAB: {e}"))?;
    if !resp.is_success() {
        return Err(format!("Network error contacting HoYoLAB (HTTP {}).", resp.status));
    }
    serde_json::from_slice(&resp.body).map_err(|e| format!("Invalid HoYoLAB JSON: {e}"))
}

fn is_hoyolab_auth_error(retcode: i64, message: &str) -> bool {
    if matches!(retcode, -100 | -1071 | 10001) {
        return true;
    }
    let lower = message.to_ascii_lowercase();
    lower.contains("please log in")
        || lower.contains("not logged in")
        || lower.contains("login required")
}

fn hoyo_get_with_code(url: &str, cookie: &str) -> Result<Value, (Option<i64>, String)> {
    let mut parsed = hoyo_raw_get(url, cookie, 8).map_err(|e| (None, e))?;

    let retcode = parsed.get("retcode").and_then(|v| v.as_i64()).unwrap_or(-1);
    if retcode != 0 {
        let msg = parsed
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or("HoYoLAB API error");
        if retcode == 1034 {
            return Err((
                Some(retcode),
                "HoYoLAB triggered a CAPTCHA verification check — try again later.".to_string(),
            ));
        }
        if is_hoyolab_auth_error(retcode, msg) {
            return Err((
                Some(retcode),
                "HoYoLAB cookie expired or invalid. Please reconnect in Settings.".to_string(),
            ));
        }
        return Err((Some(retcode), format!("HoYoLAB error ({retcode}): {msg}")));
    }

    Ok(parsed.get_mut("data").map(Value::take).unwrap_or(Value::Null))
}

fn hoyo_get(url: &str, cookie: &str) -> Result<Value, String> {
    hoyo_get_with_code(url, cookie).map_err(|(_, msg)| msg)
}

/// Load HoYoLAB credentials with the cookie decrypted. A legacy plaintext cookie is
/// re-saved sealed; a cookie this Windows user cannot decrypt reads as "not connected".
pub(crate) fn load_stored() -> Option<StoredHoyolab> {
    let mut stored: StoredHoyolab = load_json_file(&storage_path())?;
    match crate::security::unseal_secret(&mut stored.cookie) {
        Ok(true) => {
            if let Err(e) = save_stored(&stored) {
                eprintln!("[HoYoLAB] Could not migrate saved cookie to encrypted storage: {e}");
            }
        }
        Ok(false) => {}
        Err(e) => {
            eprintln!("[HoYoLAB] {e}");
            return None;
        }
    }
    Some(stored)
}

/// Persist HoYoLAB credentials with the cookie sealed via DPAPI.
fn save_stored(stored: &StoredHoyolab) -> Result<(), String> {
    let mut sealed = stored.clone();
    sealed.cookie = crate::security::seal_secret(&stored.cookie)?;
    save_json_pretty(&storage_path(), &sealed)
        .map_err(|e| format!("Failed to save HoYoLAB config: {e}"))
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

fn fetch_genshin_note(cookie: &str, acc: &HoyolabAccount) -> Result<GenshinNote, String> {
    let url = format!(
        "https://bbs-api-os.hoyolab.com/game_record/genshin/api/dailyNote?server={}&role_id={}",
        acc.region, acc.uid
    );
    let d = hoyo_get(&url, cookie)?;
    let transformer_ready = jbool(d.pointer("/transformer/recovery_time/reached"));

    Ok(GenshinNote {
        current_resin: parse_i32(&d, "current_resin"),
        max_resin: parse_i32(&d, "max_resin").max(200),
        resin_recovery_time: parse_i64(&d, "resin_recovery_time"),
        finished_task_num: parse_i32(&d, "finished_task_num"),
        total_task_num: parse_i32(&d, "total_task_num").max(4),
        is_extra_task_reward_received: jbool(d.get("is_extra_task_reward_received")),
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

pub fn get_hoyolab_status_sync() -> HoyolabStatus {
    match load_stored() {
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
    }
}

pub fn save_hoyolab_cookie_sync(cookie: String) -> Result<HoyolabStatus, String> {
    let cleaned = crate::browser_login::extract_cookie_header(&cookie);
    if cleaned.is_empty() {
        return Err("Please paste a valid HoYoLAB cookie string.".to_string());
    }
    let prior_selected = load_json_file::<StoredHoyolab>(&storage_path()).map(|s| s.selected_uids);
    let accounts = fetch_roles(&cleaned)?;
    let selected_uids = merge_selected_uids(&accounts, prior_selected.as_ref());
    let stored = StoredHoyolab {
        cookie: cleaned,
        accounts: accounts.clone(),
        selected_uids: selected_uids.clone(),
    };
    save_stored(&stored).map_err(|e| format!("Failed to save HoYoLAB credentials: {e}"))?;
    forget_snapshots();

    Ok(HoyolabStatus {
        connected: true,
        accounts,
        selected_uids,
    })
}

pub fn set_hoyolab_account_sync(game: String, uid: String) -> Result<HoyolabStatus, String> {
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

    save_stored(&stored).map_err(|e| format!("Failed to save selected account: {e}"))?;
    forget_snapshots();

    Ok(HoyolabStatus {
        connected: true,
        accounts: stored.accounts,
        selected_uids: selected,
    })
}

pub fn disconnect_hoyolab_sync() -> Result<(), String> {
    let path = storage_path();
    if path.exists() {
        fs::remove_file(&path)
            .map_err(|e| format!("Failed to remove HoYoLAB credentials: {e}"))?;
    }
    forget_snapshots();
    Ok(())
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

/// Legacy entry point: always asks HoYoLAB (and refreshes the boot snapshot).
pub fn fetch_hoyolab_notes_sync() -> HoyolabNotesResponse {
    fetch_hoyolab_notes_cached_sync(Some(true))
}

/// Real-Time Notes for the selected accounts. Unless `force_refresh` is `Some(true)`, the
/// first call of the process returns the last complete snapshot for these exact accounts
/// when it is at most [`NOTES_SWR_FRESH_SECS`] old (stale-while-revalidate boot paint,
/// carrying its original `fetched_at`); every later call reaches HoYoLAB exactly as before.
pub fn fetch_hoyolab_notes_cached_sync(force_refresh: Option<bool>) -> HoyolabNotesResponse {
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
    let key = snapshot_key(&stored);
    // Spent by the first call even when forced, so a later call never paints older data.
    let boot_call = NOTES_BOOT_GATE.take();
    if boot_call && force_refresh != Some(true) {
        if let Some(entry) = swr_cache::read::<HoyolabNotesResponse>(
            NOTES_SWR,
            &key,
            Some(NOTES_SWR_FRESH_SECS),
        ) {
            return entry.data;
        }
    }
    let fresh = fetch_notes_live(&stored);
    if notes_worth_caching(&fresh) {
        let _ = swr_cache::write(NOTES_SWR, &key, &fresh);
    }
    fresh
}

fn fetch_notes_live(stored: &StoredHoyolab) -> HoyolabNotesResponse {
    let gi_acc = resolve_account(stored, "GenshinImpact");
    let hsr_acc = resolve_account(stored, "StarRail");
    let zzz_acc = resolve_account(stored, "ZenlessZoneZero");
    let cookie = stored.cookie.as_str();

    let (gi_res, hsr_res, zzz_res) = thread::scope(|s| {
        let h_gi = gi_acc.map(|acc| s.spawn(move || fetch_genshin_note(cookie, acc)));
        let h_hsr = hsr_acc.map(|acc| s.spawn(move || fetch_hsr_note(cookie, acc)));
        let h_zzz = zzz_acc.map(|acc| s.spawn(move || fetch_zzz_note(cookie, acc)));
        (
            h_gi.and_then(|h| h.join().ok()),
            h_hsr.and_then(|h| h.join().ok()),
            h_zzz.and_then(|h| h.join().ok()),
        )
    });

    let mut first_err: Option<String> = None;

    let genshin = match gi_res {
        Some(Ok(n)) => Some(n),
        Some(Err(e)) => {
            first_err.get_or_insert(e);
            None
        }
        None => None,
    };
    let star_rail = match hsr_res {
        Some(Ok(n)) => Some(n),
        Some(Err(e)) => {
            first_err.get_or_insert(e);
            None
        }
        None => None,
    };
    let zzz = match zzz_res {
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
    let _permit = crate::http_client::acquire_hoyolab_slot();
    let mut headers: Vec<(&str, &str)> = vec![
        ("Cookie", cookie),
        ("User-Agent", USER_AGENT),
        ("Origin", "https://act.hoyolab.com"),
        ("Referer", "https://act.hoyolab.com/"),
        ("Accept", "application/json, text/plain, */*"),
    ];
    if let Some(sg) = signgame {
        headers.push(("x-rpc-signgame", sg));
    }

    let resp = match (method, body) {
        ("POST", Some(b)) => crate::http_client::post_json(url, &headers, b, 12),
        ("POST", None) => crate::http_client::post_empty(url, &headers, 12),
        _ => crate::http_client::get(url, &headers, 12),
    }
    .map_err(|e| format!("Failed to reach HoYoLAB check-in: {e}"))?;

    if !resp.is_success() {
        return Err(format!(
            "HoYoLAB check-in request failed (HTTP {})",
            resp.status
        ));
    }
    serde_json::from_slice(&resp.body)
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

pub fn get_hoyolab_checkin_status_sync() -> HoyolabCheckinStatus {
    let Some(stored) = load_stored() else {
        return HoyolabCheckinStatus::default();
    };
    let has_gi = resolve_account(&stored, "GenshinImpact").is_some();
    let has_hsr = resolve_account(&stored, "StarRail").is_some();
    let has_zzz = resolve_account(&stored, "ZenlessZoneZero").is_some();
    let cookie = stored.cookie.as_str();

    let (genshin, star_rail, zzz) = thread::scope(|s| {
        let h1 = has_gi.then(|| s.spawn(move || query_game_checkin_sync(cookie, "GenshinImpact")));
        let h2 = has_hsr.then(|| s.spawn(move || query_game_checkin_sync(cookie, "StarRail")));
        let h3 =
            has_zzz.then(|| s.spawn(move || query_game_checkin_sync(cookie, "ZenlessZoneZero")));
        (
            h1.and_then(|h| h.join().ok().flatten()),
            h2.and_then(|h| h.join().ok().flatten()),
            h3.and_then(|h| h.join().ok().flatten()),
        )
    });

    HoyolabCheckinStatus {
        connected: true,
        genshin,
        star_rail,
        zzz,
    }
}

pub fn claim_hoyolab_checkin_sync(game: String) -> Result<HoyolabCheckinResult, String> {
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
    if is_hoyolab_auth_error(retcode, &msg) {
        return Err("HoYoLAB cookie expired or invalid. Please reconnect in Settings.".to_string());
    }

    Err(if msg.is_empty() {
        format!("HoYoLAB check-in failed (retcode {retcode})")
    } else {
        format!("HoYoLAB check-in failed: {msg}")
    })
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

pub(crate) fn parse_hoyo_timestamp_with_default_hour(
    val: Option<&Value>,
    utc_offset_hours: i64,
    default_hour: i64,
) -> i64 {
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
        let year = crate::api_common::ji64(obj.get("year"));
        let month = crate::api_common::ji64(obj.get("month"));
        let day = crate::api_common::ji64(obj.get("day"));
        if year >= 2020 && (1..=12).contains(&month) && (1..=31).contains(&day) {
            let hour = crate::api_common::jopt_i64(obj.get("hour")).unwrap_or(default_hour);
            let minute = crate::api_common::ji64(obj.get("minute"));
            let second = crate::api_common::ji64(obj.get("second"));
            let days = days_from_civil(year, month, day);
            return days * 86400 + (hour - utc_offset_hours) * 3600 + minute * 60 + second;
        }
    }
    0
}

fn parse_hoyo_timestamp(val: Option<&Value>, utc_offset_hours: i64) -> i64 {
    parse_hoyo_timestamp_with_default_hour(val, utc_offset_hours, 4)
}

pub(crate) fn region_utc_offset(region: &str) -> i64 {
    let lo = region.to_ascii_lowercase();
    if lo.contains("usa") || lo.contains("america") {
        -5
    } else if lo.contains("euro") || lo.contains("eu") {
        1
    } else {
        8
    }
}

fn fetch_genshin_endgame(cookie: &str, acc: &HoyolabAccount) -> Vec<EndgameModeEntry> {
    let tz = region_utc_offset(&acc.region);
    let abyss_url = format!(
        "https://bbs-api-os.hoyolab.com/game_record/genshin/api/spiralAbyss?schedule_type=1&server={}&role_id={}",
        acc.region, acc.uid
    );
    let theater_url = format!(
        "https://bbs-api-os.hoyolab.com/game_record/genshin/api/role_combat?server={}&role_id={}&need_detail=false",
        acc.region, acc.uid
    );
    let hard_url = format!(
        "https://bbs-api-os.hoyolab.com/game_record/genshin/api/hard_challenge?server={}&role_id={}&need_detail=false",
        acc.region, acc.uid
    );

    let (abyss_res, theater_res, hard_res) = thread::scope(|s| {
        let h1 = s.spawn(|| hoyo_get(&abyss_url, cookie));
        let h2 = s.spawn(|| hoyo_get(&theater_url, cookie));
        let h3 = s.spawn(|| hoyo_get(&hard_url, cookie));
        (
            h1.join().ok().and_then(Result::ok),
            h2.join().ok().and_then(Result::ok),
            h3.join().ok().and_then(Result::ok),
        )
    });

    let mut modes = Vec::with_capacity(3);

    // 1. Spiral Abyss
    if let Some(d) = abyss_res {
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
    if let Some(d) = theater_res {
        if let Some(cur) = d.get("data").and_then(|v| v.as_array()).and_then(|a| a.first()) {
            let stat = cur.get("stat").unwrap_or(&Value::Null);
            let sched = cur.get("schedule").unwrap_or(&Value::Null);
            let act = parse_i32(stat, "max_round_id");
            let tarot = parse_i32(stat, "tarot_finished_cnt");
            let medal_list_cnt = stat
                .get("get_medal_round_list")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter(|x| x.as_i64().unwrap_or(0) == 1 || x.as_bool().unwrap_or(false))
                        .count() as i32
                })
                .unwrap_or(0);
            let stella = parse_i32(stat, "medal_num").max(medal_list_cnt);
            let diff = parse_i32(stat, "difficulty_id");
            let (mode_name, max_acts) = match diff {
                1 => ("Easy", 3),
                2 => ("Normal", 6),
                3 => ("Hard", 8),
                4 => ("Visionary", 10),
                5 => ("Lunar", 12),
                _ => ("", 10),
            };
            let total_acts = if diff == 5 {
                (act + tarot).min(max_acts)
            } else {
                act
            };
            let end_time = parse_hoyo_timestamp(
                sched.get("end_time").or_else(|| sched.get("end_date_time")),
                tz,
            );
            modes.push(EndgameModeEntry {
                id: "gi_theater".to_string(),
                game: "GenshinImpact".to_string(),
                name: "Imaginarium Theater".to_string(),
                progress: total_acts,
                max_progress: max_acts,
                progress_label: format!("Act {total_acts} / {max_acts}"),
                detail: if stella > 0 && !mode_name.is_empty() {
                    format!("{mode_name} · {stella} Stella")
                } else if stella > 0 {
                    format!("{stella} Stella earned")
                } else if total_acts > 0 {
                    if !mode_name.is_empty() {
                        format!("{mode_name} · In progress")
                    } else {
                        "In progress".to_string()
                    }
                } else {
                    "Not started".to_string()
                },
                end_time,
                cleared: total_acts >= max_acts && max_acts > 0,
            });
        }
    }

    // 3. Stygian Onslaught (hard_challenge)
    if let Some(d) = hard_res {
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
            let best_sec = cur
                .pointer("/single/best/second")
                .and_then(|v| v.as_i64())
                .unwrap_or(0) as i32;
            let diff_name = match best_diff {
                1 => "Normal",
                2 => "Advancing",
                3 => "Hard",
                4 => "Menacing",
                5 => "Fearless",
                6 => "Dire",
                _ => "Not cleared",
            };
            if end_time > 0 || best_diff > 0 {
                modes.push(EndgameModeEntry {
                    id: "gi_stygian".to_string(),
                    game: "GenshinImpact".to_string(),
                    name: "Stygian Onslaught".to_string(),
                    progress: best_diff,
                    max_progress: 6,
                    progress_label: diff_name.to_string(),
                    detail: if best_diff > 0 && best_sec > 0 {
                        format!("Best time {best_sec}s")
                    } else if best_diff >= 3 {
                        "Primogems claimed".to_string()
                    } else {
                        "Boss gauntlet".to_string()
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

    let results: Vec<(&str, &str, i32, Option<Value>)> = thread::scope(|s| {
        let handles: Vec<_> = endpoints
            .into_iter()
            .map(|(id, name, base, max_stars)| {
                let url = format!(
                    "{base}?schedule_type=1&server={}&role_id={}&need_all=true",
                    acc.region, acc.uid
                );
                s.spawn(move || (id, name, max_stars, hoyo_get(&url, cookie).ok()))
            })
            .collect();
        handles
            .into_iter()
            .filter_map(|h| h.join().ok())
            .collect()
    });

    let mut modes = Vec::with_capacity(results.len());
    for (id, name, max_stars, res) in results {
        if let Some(d) = res {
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
    let tz = region_utc_offset(&acc.region);

    let shiyu_v2 = format!(
        "https://sg-public-api.hoyolab.com/event/game_record_zzz/api/zzz/hadal_info_v2?schedule_type=1&server={}&role_id={}",
        acc.region, acc.uid
    );
    let shiyu_v1 = format!(
        "https://sg-public-api.hoyolab.com/event/game_record_zzz/api/zzz/challenge?schedule_type=1&server={}&role_id={}",
        acc.region, acc.uid
    );
    let da_url = format!(
        "https://sg-public-api.hoyolab.com/event/game_record_zzz/api/zzz/mem_detail?schedule_type=1&uid={}&region={}",
        acc.uid, acc.region
    );

    let (shiyu_data, da_data) = thread::scope(|s| {
        let h_shiyu = s.spawn(|| match hoyo_get_with_code(&shiyu_v2, cookie) {
            Ok(v) => Some(v),
            Err((Some(1034 | 10001 | -100), _)) => None,
            Err(_) => hoyo_get(&shiyu_v1, cookie).ok(),
        });
        let h_da = s.spawn(|| hoyo_get(&da_url, cookie).ok());
        (
            h_shiyu.join().ok().flatten(),
            h_da.join().ok().flatten(),
        )
    });

    let mut modes = Vec::with_capacity(2);

    // 1. Shiyu Defense (uses server + role_id)
    if let Some(d) = shiyu_data {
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
    if let Some(d) = da_data {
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

/// Legacy entry point: always asks HoYoLAB (and refreshes the boot snapshot).
pub fn fetch_hoyolab_endgame_sync() -> EndgameSummaryResponse {
    fetch_hoyolab_endgame_cached_sync(Some(true))
}

/// Endgame summary for the selected accounts, with the same once-per-process boot snapshot
/// as [`fetch_hoyolab_notes_cached_sync`] (at most [`ENDGAME_SWR_FRESH_SECS`] old).
pub fn fetch_hoyolab_endgame_cached_sync(force_refresh: Option<bool>) -> EndgameSummaryResponse {
    let Some(stored) = load_stored() else {
        return EndgameSummaryResponse {
            connected: false,
            fetched_at: crate::runner::now_iso_like(),
            modes: Vec::new(),
        };
    };
    let key = snapshot_key(&stored);
    let boot_call = ENDGAME_BOOT_GATE.take();
    if boot_call && force_refresh != Some(true) {
        if let Some(entry) = swr_cache::read::<EndgameSummaryResponse>(
            ENDGAME_SWR,
            &key,
            Some(ENDGAME_SWR_FRESH_SECS),
        ) {
            return entry.data;
        }
    }
    let (fresh, complete) = fetch_endgame_live(&stored);
    if complete {
        let _ = swr_cache::write(ENDGAME_SWR, &key, &fresh);
    }
    fresh
}

/// The live summary, and whether every resolved account contributed modes (a failed or
/// empty per-game fetch is folded into an empty list, so only a complete answer is cached).
fn fetch_endgame_live(stored: &StoredHoyolab) -> (EndgameSummaryResponse, bool) {
    let cookie = stored.cookie.as_str();
    let gi = resolve_account(stored, "GenshinImpact");
    let hsr = resolve_account(stored, "StarRail");
    let zzz = resolve_account(stored, "ZenlessZoneZero");

    let (gi_modes, hsr_modes, zzz_modes) = thread::scope(|s| {
        let h1 = gi.map(|a| s.spawn(move || fetch_genshin_endgame(cookie, a)));
        let h2 = hsr.map(|a| s.spawn(move || fetch_hsr_endgame(cookie, a)));
        let h3 = zzz.map(|a| s.spawn(move || fetch_zzz_endgame(cookie, a)));
        (
            h1.and_then(|h| h.join().ok()).unwrap_or_default(),
            h2.and_then(|h| h.join().ok()).unwrap_or_default(),
            h3.and_then(|h| h.join().ok()).unwrap_or_default(),
        )
    });

    let complete = endgame_complete(&[
        (gi.is_some(), gi_modes.len()),
        (hsr.is_some(), hsr_modes.len()),
        (zzz.is_some(), zzz_modes.len()),
    ]);

    let mut modes = Vec::with_capacity(gi_modes.len() + hsr_modes.len() + zzz_modes.len());
    modes.extend(gi_modes);
    modes.extend(hsr_modes);
    modes.extend(zzz_modes);

    let summary = EndgameSummaryResponse {
        connected: true,
        fetched_at: crate::runner::now_iso_like(),
        modes,
    };
    (summary, complete)
}

/* ---------- Disk SWR snapshots (note / endgame data only; never the cookie) ---------- */

const NOTES_SWR: &str = "hoyolab_notes";
/// A boot snapshot older than this is not shown; the network answers instead.
const NOTES_SWR_FRESH_SECS: u64 = 15 * 60;
const ENDGAME_SWR: &str = "hoyolab_endgame";
const ENDGAME_SWR_FRESH_SECS: u64 = 60 * 60;
static NOTES_BOOT_GATE: swr_cache::BootGate = swr_cache::BootGate::new();
static ENDGAME_BOOT_GATE: swr_cache::BootGate = swr_cache::BootGate::new();

fn selected_uid<'a>(stored: &'a StoredHoyolab, game: &str) -> &'a str {
    resolve_account(stored, game).map_or("", |a| a.uid.as_str())
}

/// Snapshot key: the account each game resolves to, so a changed selection (or another
/// HoYoLAB login) never paints someone else's data. Uses UIDs only, never the cookie.
fn snapshot_key(stored: &StoredHoyolab) -> String {
    swr_cache::account_key(&[
        "GenshinImpact",
        selected_uid(stored, "GenshinImpact"),
        "StarRail",
        selected_uid(stored, "StarRail"),
        "ZenlessZoneZero",
        selected_uid(stored, "ZenlessZoneZero"),
    ])
}

/// Only an error-free answer with at least one note is worth painting at boot.
fn notes_worth_caching(r: &HoyolabNotesResponse) -> bool {
    r.connected
        && r.error.is_none()
        && (r.genshin.is_some() || r.star_rail.is_some() || r.zzz.is_some())
}

/// `(account resolved, modes returned)` per game: complete when at least one account
/// resolved and every resolved account returned modes.
fn endgame_complete(per_game: &[(bool, usize)]) -> bool {
    per_game.iter().any(|&(resolved, _)| resolved)
        && per_game.iter().all(|&(resolved, n)| !resolved || n > 0)
}

fn forget_snapshots() {
    swr_cache::remove(NOTES_SWR);
    swr_cache::remove(ENDGAME_SWR);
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
    let Ok(resp) = crate::http_client::get(&url, &[("User-Agent", USER_AGENT)], 8) else {
        return Vec::new();
    };
    if !resp.is_success() {
        return Vec::new();
    }
    let Ok(parsed) = serde_json::from_slice::<Value>(&resp.body) else {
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
            .replace(';', ", ")
            .replace('*', " ×");
        res.push(RedeemCodeEntry {
            code,
            game: game_id.to_string(),
            rewards,
        });
    }
    res
}

pub fn fetch_active_redeem_codes_sync() -> Vec<RedeemCodeEntry> {
    let h1 = thread::spawn(|| fetch_codes_for_game("genshin", "GenshinImpact"));
    let h2 = thread::spawn(|| fetch_codes_for_game("hkrpg", "StarRail"));
    let h3 = thread::spawn(|| fetch_codes_for_game("nap", "ZenlessZoneZero"));
    let mut all = Vec::new();
    all.extend(h1.join().unwrap_or_default());
    all.extend(h2.join().unwrap_or_default());
    all.extend(h3.join().unwrap_or_default());
    all
}

fn percent_encode_query_value(input: &str) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(input.len());
    for byte in input.as_bytes() {
        let unreserved = byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~');
        if unreserved {
            out.push(*byte as char);
        } else {
            out.push('%');
            out.push(HEX[(byte >> 4) as usize] as char);
            out.push(HEX[(byte & 0x0F) as usize] as char);
        }
    }
    out
}

fn build_redeem_url(game: &str, uid: &str, region: &str, clean_code: &str) -> Result<String, String> {
    let encoded_code = percent_encode_query_value(clean_code);
    match game {
        "GenshinImpact" => Ok(format!(
            "https://public-operation-hk4e.hoyolab.com/common/apicdkey/api/webExchangeCdkeyHyl?uid={uid}&region={region}&lang=en&cdkey={encoded_code}&game_biz=hk4e_global"
        )),
        "StarRail" => Ok(format!(
            "https://sg-hkrpg-api.hoyolab.com/common/apicdkey/api/webExchangeCdkeyHyl?uid={uid}&region={region}&lang=en&cdkey={encoded_code}&game_biz=hkrpg_global"
        )),
        "ZenlessZoneZero" => Ok(format!(
            "https://public-operation-nap.hoyolab.com/common/apicdkey/api/webExchangeCdkeyHyl?uid={uid}&region={region}&lang=en&cdkey={encoded_code}&game_biz=nap_global"
        )),
        _ => Err(format!("Code redemption is not supported for {game}")),
    }
}

fn parse_redeem_response(
    game: String,
    clean_code: String,
    parsed: &Value,
) -> Result<RedeemCodeResult, String> {
    let retcode = parsed.get("retcode").and_then(|v| v.as_i64()).unwrap_or(-1);
    let msg = parsed
        .get("message")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let data_msg = parsed
        .get("data")
        .and_then(|d| d.get("msg"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let combined = format!("{msg} {data_msg}");
    let combined_lower = combined.to_lowercase();
    let is_async_hyl = matches!(
        game.as_str(),
        "GenshinImpact" | "StarRail" | "ZenlessZoneZero"
    );

    if retcode == -2017
        || retcode == -2018
        || combined_lower.contains("already")
        || combined_lower.contains("in use")
    {
        return Ok(RedeemCodeResult {
            code: clean_code,
            game,
            success: true,
            already_claimed: true,
            message: "Already redeemed on this account.".to_string(),
        });
    }
    if retcode == 0 {
        let message = if is_async_hyl {
            if !data_msg.is_empty() && !data_msg.eq_ignore_ascii_case("ok") {
                format!("{data_msg} (already-used codes are silently ignored in-game)")
            } else {
                "Submitted — check in-game mail (already-used codes are silently ignored in-game)."
                    .to_string()
            }
        } else {
            "Redeemed! Rewards sent to in-game mail.".to_string()
        };
        return Ok(RedeemCodeResult {
            code: clean_code,
            game,
            success: true,
            already_claimed: false,
            message,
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
    if is_hoyolab_auth_error(retcode, &combined) {
        return Err("HoYoLAB cookie expired or missing cookie_token_v2 — reconnect HoYoLAB in Settings.".to_string());
    }

    Err(if msg.is_empty() {
        format!("Redemption failed (retcode {retcode})")
    } else {
        msg
    })
}

pub fn redeem_hoyolab_code_sync(game: String, code: String) -> Result<RedeemCodeResult, String> {
    let clean_code = code.trim().to_string();
    if clean_code.is_empty() {
        return Err("Enter a redemption code.".to_string());
    }
    let stored = load_stored().ok_or_else(|| "HoYoLAB is not connected".to_string())?;
    let acc = resolve_account(&stored, &game)
        .ok_or_else(|| format!("No {game} account found on your HoYoLAB login."))?;

    let url = build_redeem_url(game.as_str(), &acc.uid, &acc.region, &clean_code)?;

    let _permit = crate::http_client::acquire_hoyolab_slot();
    let resp = crate::http_client::get(
        &url,
        &[
            ("Cookie", &stored.cookie),
            ("User-Agent", USER_AGENT),
            ("Referer", "https://act.hoyolab.com/"),
            ("Origin", "https://act.hoyolab.com"),
        ],
        10,
    )
    .map_err(|e| format!("Failed to reach HoYoLAB redeem API: {e}"))?;

    if !resp.is_success() {
        return Err(format!(
            "HoYoLAB redeem API request failed (HTTP {})",
            resp.status
        ));
    }

    let parsed: Value = serde_json::from_slice(&resp.body)
        .map_err(|e| format!("Unexpected response from HoYoLAB redeem API: {e}"))?;

    parse_redeem_response(game, clean_code, &parsed)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn account(game: &str, uid: &str, level: i32) -> HoyolabAccount {
        HoyolabAccount {
            game: game.to_string(),
            uid: uid.to_string(),
            nickname: "Traveler".to_string(),
            region: "os_usa".to_string(),
            region_name: "America".to_string(),
            level,
        }
    }

    fn stored(cookie: &str) -> StoredHoyolab {
        StoredHoyolab {
            cookie: cookie.to_string(),
            accounts: vec![
                account("GenshinImpact", "600000001", 60),
                account("GenshinImpact", "600000002", 20),
                account("StarRail", "700000001", 70),
            ],
            selected_uids: HashMap::new(),
        }
    }

    fn notes(fetched_at: &str) -> HoyolabNotesResponse {
        HoyolabNotesResponse {
            connected: true,
            fetched_at: fetched_at.to_string(),
            genshin: Some(GenshinNote {
                current_resin: 120,
                max_resin: 200,
                resin_recovery_time: 38_400,
                finished_task_num: 4,
                total_task_num: 4,
                is_extra_task_reward_received: true,
                current_home_coin: 900,
                max_home_coin: 2400,
                current_expedition_num: 5,
                max_expedition_num: 5,
                transformer_ready: false,
            }),
            star_rail: None,
            zzz: None,
            error: None,
        }
    }

    fn scratch(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_hoyolab_swr_{tag}_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn snapshot_key_follows_the_selected_accounts_and_never_the_cookie() {
        let a = stored("ltoken_v2=secret-one; ltuid_v2=1");
        let b = stored("ltoken_v2=secret-two; ltuid_v2=1");
        assert_eq!(snapshot_key(&a), snapshot_key(&b), "the cookie must not feed the key");

        let mut switched = a.clone();
        switched
            .selected_uids
            .insert("GenshinImpact".to_string(), "600000002".to_string());
        assert_ne!(snapshot_key(&a), snapshot_key(&switched));

        // A UID that moves between games is a different selection, not the same key.
        let mut moved = a.clone();
        moved.accounts = vec![account("StarRail", "600000001", 60)];
        assert_ne!(snapshot_key(&a), snapshot_key(&moved));
    }

    #[test]
    fn notes_snapshot_round_trips_with_its_original_fetch_time_and_no_secrets() {
        let dir = scratch("notes");
        let s = stored("ltoken_v2=super-secret-token; cookie_token_v2=also-secret");
        let key = snapshot_key(&s);
        let fresh = notes("1764806400");
        assert!(notes_worth_caching(&fresh));
        swr_cache::write_in(&dir, NOTES_SWR, &key, &fresh).unwrap();

        let raw = fs::read_to_string(dir.join(format!("{NOTES_SWR}.json"))).unwrap();
        assert!(!raw.contains("secret"), "a snapshot must never carry the cookie: {raw}");

        let hit = swr_cache::read_in::<HoyolabNotesResponse>(
            &dir,
            NOTES_SWR,
            &key,
            Some(NOTES_SWR_FRESH_SECS),
        )
        .expect("fresh snapshot for the same accounts");
        assert_eq!(hit.data.fetched_at, "1764806400");
        assert_eq!(hit.data.genshin.as_ref().map(|g| g.current_resin), Some(120));

        let mut other = s.clone();
        other
            .selected_uids
            .insert("GenshinImpact".to_string(), "600000002".to_string());
        assert!(
            swr_cache::read_in::<HoyolabNotesResponse>(
                &dir,
                NOTES_SWR,
                &snapshot_key(&other),
                Some(NOTES_SWR_FRESH_SECS),
            )
            .is_none(),
            "another account's snapshot is never served"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn only_complete_answers_are_cached() {
        assert!(!notes_worth_caching(&HoyolabNotesResponse {
            error: Some("retcode 10102".to_string()),
            ..notes("1")
        }));
        assert!(!notes_worth_caching(&HoyolabNotesResponse {
            genshin: None,
            ..notes("1")
        }));
        assert!(!notes_worth_caching(&HoyolabNotesResponse {
            connected: false,
            ..notes("1")
        }));

        assert!(endgame_complete(&[(true, 3), (true, 2), (false, 0)]));
        assert!(!endgame_complete(&[(true, 3), (true, 0), (false, 0)]), "a failed game");
        assert!(!endgame_complete(&[(false, 0), (false, 0), (false, 0)]), "no accounts");
    }

    #[test]
    fn endgame_snapshot_keeps_its_iso_fetch_time() {
        let dir = scratch("endgame");
        let key = snapshot_key(&stored("ltoken_v2=x"));
        let summary = EndgameSummaryResponse {
            connected: true,
            fetched_at: "2026-12-04T09:00:00".to_string(),
            modes: vec![EndgameModeEntry {
                id: "gi_abyss".to_string(),
                game: "GenshinImpact".to_string(),
                name: "Spiral Abyss".to_string(),
                progress: 33,
                max_progress: 36,
                progress_label: "Stars".to_string(),
                detail: "Floor 12".to_string(),
                end_time: 1_765_000_000,
                cleared: false,
            }],
        };
        swr_cache::write_in(&dir, ENDGAME_SWR, &key, &summary).unwrap();
        let hit = swr_cache::read_in::<EndgameSummaryResponse>(
            &dir,
            ENDGAME_SWR,
            &key,
            Some(ENDGAME_SWR_FRESH_SECS),
        )
        .unwrap();
        assert_eq!(hit.data.fetched_at, "2026-12-04T09:00:00");
        assert_eq!(hit.data.modes.len(), 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn merge_selected_uids_preserves_still_valid_selections_and_falls_back_otherwise() {
        let accounts = vec![
            account("GenshinImpact", "600000001", 60),
            account("GenshinImpact", "600000002", 20),
            account("StarRail", "700000001", 70),
            account("StarRail", "700000002", 45),
            account("ZenlessZoneZero", "100000001", 55),
        ];

        let mut prior = HashMap::new();
        // Still valid lower-level alt: must be preserved instead of reset to level-60 main.
        prior.insert("GenshinImpact".to_string(), "600000002".to_string());
        // No longer present on the new cookie: must fall back to highest-level HSR account.
        prior.insert("StarRail".to_string(), "799999999".to_string());
        // Removed game not in accounts: must not linger in selected_uids.
        prior.insert("RemovedGame".to_string(), "999".to_string());

        let merged = merge_selected_uids(&accounts, Some(&prior));
        assert_eq!(merged.get("GenshinImpact").map(String::as_str), Some("600000002"));
        assert_eq!(merged.get("StarRail").map(String::as_str), Some("700000001"));
        assert_eq!(merged.get("ZenlessZoneZero").map(String::as_str), Some("100000001"));
        assert!(!merged.contains_key("RemovedGame"));

        // With no prior state, falls back purely to default_selected_uids.
        let fresh = merge_selected_uids(&accounts, None);
        assert_eq!(fresh, default_selected_uids(&accounts));
    }

    #[test]
    fn redeem_url_uses_web_exchange_cdkey_hyl_and_encodes_cdkey() {
        assert_eq!(percent_encode_query_value("GENSHINGIFT"), "GENSHINGIFT");
        assert_eq!(
            percent_encode_query_value("CODE&uid=1#frag +/="),
            "CODE%26uid%3D1%23frag%20%2B%2F%3D"
        );

        let gi = build_redeem_url("GenshinImpact", "600000001", "os_usa", "A&B=C#D").unwrap();
        assert!(
            gi.starts_with(
                "https://public-operation-hk4e.hoyolab.com/common/apicdkey/api/webExchangeCdkeyHyl?"
            ),
            "{gi}"
        );
        assert!(gi.contains("&cdkey=A%26B%3DC%23D&game_biz=hk4e_global"), "{gi}");

        let hsr = build_redeem_url("StarRail", "700000001", "prod_official_usa", "STARRAIL").unwrap();
        assert!(
            hsr.starts_with(
                "https://sg-hkrpg-api.hoyolab.com/common/apicdkey/api/webExchangeCdkeyHyl?"
            ),
            "{hsr}"
        );
        assert!(hsr.contains("&cdkey=STARRAIL&game_biz=hkrpg_global"), "{hsr}");

        let zzz = build_redeem_url("ZenlessZoneZero", "100000001", "prod_gf_us", "ZENLESS").unwrap();
        assert!(
            zzz.starts_with(
                "https://public-operation-nap.hoyolab.com/common/apicdkey/api/webExchangeCdkeyHyl?"
            ),
            "{zzz}"
        );
        assert!(zzz.contains("&cdkey=ZENLESS&game_biz=nap_global"), "{zzz}");

        assert!(build_redeem_url("UnknownGame", "1", "r", "ABC").is_err());
    }

    #[test]
    fn redeem_response_maps_auth_errors_and_hyl_submission_states() {
        let auth_expected =
            "HoYoLAB cookie expired or missing cookie_token_v2 — reconnect HoYoLAB in Settings.";

        for (game, body) in [
            (
                "GenshinImpact",
                serde_json::json!({"retcode": -1071, "message": "Please log in to your account first", "data": null}),
            ),
            (
                "StarRail",
                serde_json::json!({"retcode": -1071, "message": "Please log in to your account first.", "data": null}),
            ),
            (
                "ZenlessZoneZero",
                serde_json::json!({"retcode": -100, "message": "Not logged in", "data": null}),
            ),
            (
                "GenshinImpact",
                serde_json::json!({"retcode": 10001, "message": "Invalid cookies", "data": null}),
            ),
            (
                "GenshinImpact",
                serde_json::json!({"retcode": -9999, "message": "PLEASE LOG IN to continue", "data": null}),
            ),
        ] {
            let err = parse_redeem_response(game.into(), "HAPPYNEWYEAR".into(), &body)
                .expect_err("expected auth error");
            assert_eq!(err, auth_expected, "game={game} body={body}");
        }

        // Async Hyl submission succeeds consistently across GI, HSR, and ZZZ.
        for game in ["GenshinImpact", "StarRail", "ZenlessZoneZero"] {
            let ok = parse_redeem_response(
                game.into(),
                "HAPPYNEWYEAR".into(),
                &serde_json::json!({"retcode": 0, "message": "OK", "data": {"msg": "OK"}}),
            )
            .expect("expected ok");
            assert!(ok.success);
            assert!(!ok.already_claimed);
            assert!(
                ok.message.contains("Submitted — check in-game mail"),
                "game={game} msg={}",
                ok.message
            );
        }

        // Already claimed and specific retcode mappings remain intact.
        let claimed = parse_redeem_response(
            "GenshinImpact".into(),
            "USED".into(),
            &serde_json::json!({"retcode": -2017, "message": "This Redemption Code is already in use", "data": null}),
        )
        .expect("expected already claimed");
        assert!(claimed.success && claimed.already_claimed);

        assert!(parse_redeem_response(
            "GenshinImpact".into(),
            "COOL".into(),
            &serde_json::json!({"retcode": -2016, "message": "Cooldown", "data": null}),
        )
        .unwrap_err()
        .contains("cooldown"));

        assert!(parse_redeem_response(
            "GenshinImpact".into(),
            "OLD".into(),
            &serde_json::json!({"retcode": -2001, "message": "Expired", "data": null}),
        )
        .unwrap_err()
        .contains("expired"));

        assert!(parse_redeem_response(
            "GenshinImpact".into(),
            "BAD".into(),
            &serde_json::json!({"retcode": -2003, "message": "Invalid", "data": null}),
        )
        .unwrap_err()
        .contains("Invalid"));

        assert!(is_hoyolab_auth_error(-1071, ""));
        assert!(is_hoyolab_auth_error(0, "Please log in to your account first"));
        assert!(!is_hoyolab_auth_error(-2003, "Invalid redemption code"));
    }
}
