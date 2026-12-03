use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use crate::runner::now_iso_like;

const HOYOLAB_OS_SALT: &str = "6s25p5ox5y14umn1p61aqyyvbvvl3lrt";
const USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

static DS_OS_COUNTER: AtomicU64 = AtomicU64::new(1);

/* ===========================
   UNIFIED HOYO PROFILE MODELS
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoStatItem {
    pub key: String,
    pub label: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoStatPair {
    pub name: String,
    pub value: String,
    pub rolls: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoCombatStat {
    pub name: String,
    pub base: String,
    pub bonus: String,
    pub total: String,
    pub icon_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoWeapon {
    pub id: i64,
    pub name: String,
    pub rarity: i32,
    pub rarity_label: String,
    pub level: i32,
    pub refinement: i32,
    pub icon_url: String,
    pub type_name: String,
    pub main_stat: Option<HoyoStatPair>,
    pub sub_stat: Option<HoyoStatPair>,
    pub passive_name: Option<String>,
    pub passive_desc: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoGearPiece {
    pub slot: i32,
    pub slot_name: String,
    pub category: String, // "artifact" | "relic" | "ornament" | "disc"
    pub name: String,
    pub set_name: String,
    pub rarity: i32,
    pub level: i32,
    pub icon_url: String,
    pub main_stat: Option<HoyoStatPair>,
    pub sub_stats: Vec<HoyoStatPair>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoSetBonus {
    pub name: String,
    pub count: i32,
    pub desc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoSkillEntry {
    pub name: String,
    pub kind: String,
    pub level: i32,
    pub max_level: Option<i32>,
    pub display_level: String,
    pub icon_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoRankNode {
    pub pos: i32,
    pub name: String,
    pub desc: String,
    pub icon_url: String,
    pub unlocked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoCharacter {
    pub id: i64,
    pub name: String,
    pub short_name: String,
    pub rarity: i32,
    pub rarity_label: String,
    pub level: i32,
    pub element: String,
    pub sub_element: Option<String>,
    pub role: String,
    pub faction: Option<String>,
    pub rank: i32,
    pub friendship: Option<i32>,
    pub is_featured: bool,
    pub is_support: bool,
    pub icon_url: String,
    pub portrait_url: String,
    pub detail_loaded: bool,
    pub weapon: Option<HoyoWeapon>,
    pub gear: Vec<HoyoGearPiece>,
    pub set_bonuses: Vec<HoyoSetBonus>,
    pub stats: Vec<HoyoCombatStat>,
    pub skills: Vec<HoyoSkillEntry>,
    pub ranks: Vec<HoyoRankNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoMiniAvatar {
    pub id: i64,
    pub name: String,
    pub icon_url: String,
    pub level: i32,
    pub rarity: i32,
    pub element: String,
    pub rank: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoEndgameTeamSide {
    pub label: String,
    pub score: Option<i64>,
    pub avatars: Vec<HoyoMiniAvatar>,
    pub buddy_icon: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoEndgameStage {
    pub name: String,
    pub rating: String,
    pub score: Option<i64>,
    pub rounds_or_time: Option<String>,
    pub boss_name: Option<String>,
    pub boss_icon: Option<String>,
    pub buff_name: Option<String>,
    pub sides: Vec<HoyoEndgameTeamSide>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoEndgameHighlight {
    pub label: String,
    pub value: String,
    pub avatar_id: i64,
    pub avatar_icon: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoEndgameCycle {
    pub id: String,
    pub name: String,
    pub subtitle: String,
    pub progress: i32,
    pub max_progress: i32,
    pub progress_label: String,
    pub cleared: bool,
    pub end_time: i64,
    pub total_battles: Option<i32>,
    pub total_score: Option<i64>,
    pub rank_percent: Option<String>,
    pub highlights: Vec<HoyoEndgameHighlight>,
    pub stages: Vec<HoyoEndgameStage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoOffering {
    pub name: String,
    pub level: i32,
    pub icon_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoSubArea {
    pub name: String,
    pub percent: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoExploration {
    pub id: i64,
    pub name: String,
    pub percent: f64,
    pub level: Option<i32>,
    pub icon_url: String,
    pub region_type: String,
    pub offerings: Vec<HoyoOffering>,
    pub sub_areas: Vec<HoyoSubArea>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoSereniteaHome {
    pub name: String,
    pub level: i32,
    pub comfort: i64,
    pub comfort_name: String,
    pub item_num: i64,
    pub visit_num: i64,
    pub icon_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoBangboo {
    pub id: i64,
    pub name: String,
    pub rarity: String,
    pub level: i32,
    pub star: i32,
    pub icon_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoLedgerCurrency {
    pub key: String,
    pub label: String,
    pub amount: i64,
    pub previous_amount: Option<i64>,
    pub mom_percent: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoLedgerSource {
    pub label: String,
    pub amount: i64,
    pub percent: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoMonthlyLedger {
    pub month_label: String,
    pub primary_currency_label: String,
    pub pulls_equiv: Option<i32>,
    pub currencies: Vec<HoyoLedgerCurrency>,
    pub breakdown: Vec<HoyoLedgerSource>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoLedgersBundle {
    pub connected: bool,
    pub fetched_at: String,
    pub genshin: Option<HoyoMonthlyLedger>,
    pub star_rail: Option<HoyoMonthlyLedger>,
    pub zzz: Option<HoyoMonthlyLedger>,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoTcgSummary {
    pub level: i32,
    pub avatar_cards_gained: i32,
    pub avatar_cards_total: i32,
    pub action_cards_gained: i32,
    pub action_cards_total: i32,
    pub covers: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoRogueSummary {
    pub su_blessings: i32,
    pub su_curios: i32,
    pub su_ability_tree: i32,
    pub su_clears: i32,
    pub du_season_level: i32,
    pub du_weekly_score: i32,
    pub du_weekly_score_max: i32,
    pub du_skill_tree: i32,
    pub du_tasks_finished: i32,
    pub du_tasks_total: i32,
    pub du_title: Option<String>,
    pub du_title_icon: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoHollowSummary {
    pub license_level: i32,
    pub license_max_level: i32,
    pub license_icon: String,
    pub talent_current: i32,
    pub talent_max: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoPlayerHeader {
    pub uid: String,
    pub nickname: String,
    pub level: i32,
    pub world_level: Option<i32>,
    pub world_level_name: Option<String>,
    pub region: String,
    pub region_name: String,
    pub avatar_url: String,
    pub banner_url: String,
    pub signature: String,
    pub friend_count: Option<i32>,
    pub active_days: i32,
    pub achievements: i32,
    pub character_count: i32,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoProfile {
    pub game: String,
    pub player: HoyoPlayerHeader,
    pub summary_stats: Vec<HoyoStatItem>,
    pub showcase: Vec<HoyoCharacter>,
    pub roster: Vec<HoyoCharacter>,
    pub endgame: Vec<HoyoEndgameCycle>,
    #[serde(default)]
    pub previous_endgame: Vec<HoyoEndgameCycle>,
    #[serde(default)]
    pub ledger: Option<HoyoMonthlyLedger>,
    #[serde(default)]
    pub tcg: Option<HoyoTcgSummary>,
    #[serde(default)]
    pub rogue: Option<HoyoRogueSummary>,
    #[serde(default)]
    pub hollow: Option<HoyoHollowSummary>,
    pub explorations: Vec<HoyoExploration>,
    pub oculi: Vec<HoyoStatItem>,
    pub chests: Vec<HoyoStatItem>,
    pub homes: Vec<HoyoSereniteaHome>,
    pub bangboos: Vec<HoyoBangboo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoProfileResponse {
    pub connected: bool,
    pub game: String,
    pub fetched_at: String,
    pub profile: Option<HoyoProfile>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoCharacterDetailResponse {
    pub game: String,
    pub character: Option<HoyoCharacter>,
    pub error: Option<String>,
}

/* ===========================
   STORAGE & AUTH HELPERS
=========================== */

#[derive(Debug, Clone, Deserialize)]
struct StoredHoyolabAccount {
    game: String,
    uid: String,
    nickname: String,
    region: String,
    region_name: String,
    level: i32,
}

#[derive(Debug, Clone, Deserialize)]
struct StoredHoyolab {
    cookie: String,
    accounts: Vec<StoredHoyolabAccount>,
    #[serde(default)]
    selected_uids: HashMap<String, String>,
}

fn storage_path() -> PathBuf {
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(r"C:\Automation"));
    base.join("Halcyon").join("hoyolab.json")
}

fn load_stored() -> Option<StoredHoyolab> {
    let raw = fs::read_to_string(storage_path()).ok()?;
    serde_json::from_str(&raw).ok()
}

fn resolve_account<'a>(stored: &'a StoredHoyolab, game: &str) -> Option<&'a StoredHoyolabAccount> {
    if let Some(uid) = stored.selected_uids.get(game) {
        if let Some(found) = stored.accounts.iter().find(|a| a.game == game && &a.uid == uid) {
            return Some(found);
        }
    }
    stored
        .accounts
        .iter()
        .filter(|a| a.game == game)
        .max_by_key(|a| a.level)
}

fn generate_ds_os() -> String {
    let dur = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let now = dur.as_secs();
    let nanos = dur.subsec_nanos();
    let seq = DS_OS_COUNTER.fetch_add(1, Ordering::Relaxed);
    const CHARS: &[u8] = b"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let mut seed = now
        .wrapping_mul(6364136223846793005)
        .wrapping_add(nanos as u64)
        ^ seq.wrapping_mul(0x9E3779B97F4A7C15);
    let mut r = String::with_capacity(6);
    for _ in 0..6 {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        let idx = ((seed >> 33) as usize) % CHARS.len();
        r.push(CHARS[idx] as char);
    }
    let raw = format!("salt={HOYOLAB_OS_SALT}&t={now}&r={r}");
    let digest = md5::compute(raw.as_bytes());
    format!("{now},{r},{digest:x}")
}

fn is_hoyo_auth_or_captcha(resp: &Result<Value, String>) -> bool {
    if let Ok(v) = resp {
        if let Some(rc) = v.get("retcode").and_then(|x| x.as_i64()) {
            return matches!(rc, 1034 | 10001 | -100);
        }
    }
    false
}

fn hoyolab_get(url: &str, cookie: &str) -> Result<Value, String> {
    let _permit = crate::http_client::acquire_hoyolab_slot();
    let ds = generate_ds_os();
    let resp = crate::http_client::get(
        url,
        &[
            ("Cookie", cookie),
            ("DS", &ds),
            ("x-rpc-app_version", "1.5.0"),
            ("x-rpc-client_type", "5"),
            ("x-rpc-language", "en-us"),
            ("Origin", "https://act.hoyolab.com"),
            ("Referer", "https://act.hoyolab.com/"),
            ("User-Agent", USER_AGENT),
        ],
        15,
    )
    .map_err(|e| format!("Failed to reach HoYoLAB: {e}"))?;
    if !resp.is_success() {
        return Err(format!("Network error contacting HoYoLAB (HTTP {}).", resp.status));
    }
    serde_json::from_slice(&resp.body).map_err(|e| format!("Invalid HoYoLAB JSON: {e}"))
}

fn hoyolab_post(url: &str, cookie: &str, body: &Value) -> Result<Value, String> {
    let _permit = crate::http_client::acquire_hoyolab_slot();
    let ds = generate_ds_os();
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
        15,
    )
    .map_err(|e| format!("Failed to reach HoYoLAB: {e}"))?;
    if !resp.is_success() {
        return Err(format!("Network error contacting HoYoLAB (HTTP {}).", resp.status));
    }
    serde_json::from_slice(&resp.body).map_err(|e| format!("Invalid HoYoLAB JSON: {e}"))
}

fn unwrap_hoyo_data(resp: &Value) -> Result<&Value, String> {
    let rc = resp.get("retcode").and_then(|v| v.as_i64()).unwrap_or(-1);
    if rc != 0 {
        let friendly = match rc {
            1034 => "HoYoLAB requested CAPTCHA verification. Open HoYoLAB Battle Chronicle once in your browser, then retry.".to_string(),
            10001 | -100 => "Your HoYoLAB session expired. Re-paste your HoYoLAB cookie in Settings.".to_string(),
            10102 => "Your HoYoLAB Battle Chronicle data is set to private. Enable public Battle Chronicle in HoYoLAB settings.".to_string(),
            _ => {
                let msg = resp
                    .get("message")
                    .and_then(|v| v.as_str())
                    .unwrap_or("HoYoLAB error");
                format!("HoYoLAB ({rc}): {msg}")
            }
        };
        return Err(friendly);
    }
    resp.get("data")
        .filter(|v| !v.is_null())
        .ok_or_else(|| "Empty HoYoLAB data payload.".to_string())
}

/* ===========================
   ENKA.NETWORK ENRICHMENT (BEST-EFFORT + 5m CACHE)
=========================== */

#[derive(Debug, Clone, Default)]
struct EnkaEnrichment {
    signature: String,
    world_level: Option<i32>,
    friend_count: Option<i32>,
    namecard_url: String,
    showcase_ids: Vec<i64>,
    support_ids: Vec<i64>,
    hit: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct EnkaNamecardDisk {
    fetched_at: i64,
    icons: HashMap<String, String>,
}

const ENKA_CACHE_MAX_ENTRIES: usize = 32;
const ENKA_HIT_TTL_SECS: u64 = 300;
const ENKA_MISS_TTL_SECS: u64 = 60;
const ENKA_NAMECARD_RETRY_COOLDOWN_SECS: u64 = 600;

struct EnkaNamecardState {
    icons: HashMap<String, String>,
    last_fetch: Option<Instant>,
}

fn enka_namecard_cache() -> &'static Mutex<HashMap<String, EnkaNamecardState>> {
    static CACHE: OnceLock<Mutex<HashMap<String, EnkaNamecardState>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn resolve_enka_namecard_url(game: &str, card_id: i64) -> String {
    if card_id <= 0 {
        return String::new();
    }
    let (store_key, file_name, store_url) = match game {
        "GenshinImpact" => (
            "gi",
            "enka_namecards_gi.json",
            "https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/gi/namecards.json",
        ),
        "ZenlessZoneZero" => (
            "zzz",
            "enka_namecards_zzz.json",
            "https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/zzz/namecards.json",
        ),
        _ => return String::new(),
    };

    let id_str = card_id.to_string();
    let format_icon = |icon: &str| -> String {
        let trimmed = icon.trim();
        if trimmed.is_empty() {
            return String::new();
        }
        if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
            trimmed.to_string()
        } else if trimmed.starts_with('/') {
            format!("https://enka.network{trimmed}")
        } else {
            format!("https://enka.network/ui/{trimmed}.png")
        }
    };

    if let Ok(guard) = enka_namecard_cache().lock() {
        if let Some(state) = guard.get(store_key) {
            if let Some(icon) = state.icons.get(&id_str) {
                return format_icon(icon);
            }
            // Negative-cache cooldown: don't re-fetch GitHub repeatedly on unknown card IDs
            if state
                .last_fetch
                .is_some_and(|t| t.elapsed().as_secs() < ENKA_NAMECARD_RETRY_COOLDOWN_SECS)
            {
                return String::new();
            }
        }
    }

    let cache_path = storage_path()
        .parent()
        .map(|p| p.join(file_name))
        .unwrap_or_else(|| PathBuf::from(r"C:\Automation").join(file_name));
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);

    let mut icons: HashMap<String, String> = HashMap::new();
    if let Ok(raw) = fs::read_to_string(&cache_path) {
        if let Ok(disk) = serde_json::from_str::<EnkaNamecardDisk>(&raw) {
            if !disk.icons.is_empty() && now - disk.fetched_at < 7 * 86400 {
                icons = disk.icons;
            }
        }
    }

    if icons.is_empty() || !icons.contains_key(&id_str) {
        if let Ok(resp) =
            crate::http_client::get(store_url, &[("User-Agent", "Halcyon/0.6.0")], 10)
        {
            if resp.is_success() {
                if let Ok(Value::Object(map)) = serde_json::from_slice::<Value>(&resp.body) {
                    let mut fresh = HashMap::new();
                    for (k, v) in map {
                        let ic = jstr(v.get("Icon").or_else(|| v.get("icon")));
                        if !ic.is_empty() {
                            fresh.insert(k, ic);
                        }
                    }
                    if !fresh.is_empty() {
                        icons = fresh;
                        let disk = EnkaNamecardDisk {
                            fetched_at: now,
                            icons: icons.clone(),
                        };
                        if let Ok(text) = serde_json::to_string(&disk) {
                            let _ = crate::http_client::atomic_write(&cache_path, text.as_bytes());
                        }
                    }
                }
            }
        }
    }

    let resolved = icons
        .get(&id_str)
        .map(|ic| format_icon(ic))
        .unwrap_or_default();

    if let Ok(mut guard) = enka_namecard_cache().lock() {
        guard.insert(
            store_key.to_string(),
            EnkaNamecardState {
                icons,
                last_fetch: Some(Instant::now()),
            },
        );
    }

    resolved
}

fn enka_cache() -> &'static Mutex<HashMap<String, (Instant, EnkaEnrichment)>> {
    static CACHE: OnceLock<Mutex<HashMap<String, (Instant, EnkaEnrichment)>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn fetch_enka_enrichment(game: &str, uid: &str) -> EnkaEnrichment {
    let key = format!("{game}:{uid}");
    if let Ok(guard) = enka_cache().lock() {
        if let Some((at, cached)) = guard.get(&key) {
            let ttl = if cached.hit {
                ENKA_HIT_TTL_SECS
            } else {
                ENKA_MISS_TTL_SECS
            };
            if at.elapsed().as_secs() < ttl {
                return cached.clone();
            }
        }
    }

    let url = match game {
        "GenshinImpact" => format!("https://enka.network/api/uid/{uid}?info"),
        "StarRail" => format!("https://enka.network/api/hsr/uid/{uid}?info"),
        "ZenlessZoneZero" => format!("https://enka.network/api/zzz/uid/{uid}?info"),
        _ => return EnkaEnrichment::default(),
    };

    let mut result = EnkaEnrichment::default();
    if let Ok(resp) = crate::http_client::get(&url, &[("User-Agent", "Halcyon/0.6.0")], 4) {
        if resp.is_success() {
            if let Ok(val) = serde_json::from_slice::<Value>(&resp.body) {
                match game {
                    "GenshinImpact" => {
                        if let Some(pi) = val.get("playerInfo") {
                            result.hit = true;
                            result.signature = jstr(pi.get("signature"));
                            result.world_level = jopt_i32(pi.get("worldLevel"));
                            let nc_id = ji64(pi.get("nameCardId"));
                            if nc_id > 0 {
                                result.namecard_url =
                                    resolve_enka_namecard_url("GenshinImpact", nc_id);
                            }
                            if let Some(arr) = pi.get("showAvatarInfoList").and_then(|v| v.as_array())
                            {
                                result.showcase_ids = arr
                                    .iter()
                                    .filter_map(|x| x.get("avatarId").and_then(|v| v.as_i64()))
                                    .collect();
                            }
                        }
                    }
                    "StarRail" => {
                        if let Some(di) = val.get("detailInfo") {
                            result.hit = true;
                            result.signature = jstr(di.get("signature"));
                            result.world_level = jopt_i32(di.get("worldLevel"));
                            result.friend_count = jopt_i32(di.get("friendCount"));
                            if let Some(arr) = di.get("avatarDetailList").and_then(|v| v.as_array())
                            {
                                for item in arr {
                                    if let Some(id) = item.get("avatarId").and_then(|v| v.as_i64()) {
                                        result.showcase_ids.push(id);
                                        if item
                                            .get("_assist")
                                            .and_then(|v| v.as_bool())
                                            .unwrap_or(false)
                                        {
                                            result.support_ids.push(id);
                                        }
                                    }
                                }
                            }
                        }
                    }
                    "ZenlessZoneZero" => {
                        if let Some(pi) = val.get("PlayerInfo") {
                            result.hit = true;
                            result.signature = jstr(pi.pointer("/SocialDetail/Desc"));
                            let cc_id =
                                ji64(pi.pointer("/SocialDetail/ProfileDetail/CallingCardId"));
                            if cc_id > 0 {
                                result.namecard_url =
                                    resolve_enka_namecard_url("ZenlessZoneZero", cc_id);
                            }
                            if let Some(arr) = pi
                                .pointer("/ShowcaseDetail/AvatarList")
                                .and_then(|v| v.as_array())
                            {
                                result.showcase_ids = arr
                                    .iter()
                                    .filter_map(|x| x.get("Id").and_then(|v| v.as_i64()))
                                    .collect();
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
    }

    // Cache both hits (5m) and failures/misses (60s) in a bounded 32-entry cache
    if let Ok(mut guard) = enka_cache().lock() {
        if guard.len() >= ENKA_CACHE_MAX_ENTRIES && !guard.contains_key(&key) {
            guard.retain(|_, (at, val)| {
                let ttl = if val.hit {
                    ENKA_HIT_TTL_SECS
                } else {
                    ENKA_MISS_TTL_SECS
                };
                at.elapsed().as_secs() < ttl
            });
            if guard.len() >= ENKA_CACHE_MAX_ENTRIES {
                if let Some(oldest_key) = guard
                    .iter()
                    .min_by_key(|(_, (at, _))| *at)
                    .map(|(k, _)| k.clone())
                {
                    guard.remove(&oldest_key);
                }
            }
        }
        guard.insert(key, (Instant::now(), result.clone()));
    }
    result
}

fn region_utc_offset(region: &str) -> i64 {
    let lo = region.to_lowercase();
    if lo.contains("usa") || lo.contains("america") {
        -5
    } else if lo.contains("euro") {
        1
    } else {
        8
    }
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
        let y = ji64(obj.get("year"));
        let m = ji64(obj.get("month"));
        let d = ji64(obj.get("day"));
        let h = ji64(obj.get("hour"));
        let min = ji64(obj.get("minute"));
        let sec = ji64(obj.get("second"));
        if y >= 2020 && (1..=12).contains(&m) && (1..=31).contains(&d) {
            let days = days_from_civil(y, m, d);
            return days * 86400 + h * 3600 + min * 60 + sec - utc_offset_hours * 3600;
        }
    }
    0
}

/* ===========================
   JSON & TEXT HELPERS
=========================== */

fn jstr(v: Option<&Value>) -> String {
    match v {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn ji64(v: Option<&Value>) -> i64 {
    match v {
        Some(Value::Number(n)) => n.as_i64().or_else(|| n.as_f64().map(|f| f as i64)).unwrap_or(0),
        Some(Value::String(s)) => s.trim().parse::<i64>().unwrap_or(0),
        _ => 0,
    }
}

fn ji32(v: Option<&Value>) -> i32 {
    ji64(v) as i32
}

fn jopt_i32(v: Option<&Value>) -> Option<i32> {
    match v {
        Some(Value::Number(n)) => n.as_i64().map(|x| x as i32),
        Some(Value::String(s)) => s.trim().parse::<i32>().ok(),
        _ => None,
    }
}

fn jopt_i64(v: Option<&Value>) -> Option<i64> {
    match v {
        Some(Value::Number(n)) => n.as_i64(),
        Some(Value::String(s)) => s.trim().parse::<i64>().ok(),
        _ => None,
    }
}

fn strip_rich_tags(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut in_tag = false;
    for ch in raw.chars() {
        if ch == '<' {
            in_tag = true;
            continue;
        }
        if ch == '>' && in_tag {
            in_tag = false;
            continue;
        }
        if !in_tag {
            out.push(ch);
        }
    }
    out.replace("\\n", "\n").trim().to_string()
}

fn gi_prop_name(pt: i64, prop_map: Option<&serde_json::Map<String, Value>>) -> String {
    if let Some(m) = prop_map {
        if let Some(name) = m
            .get(&pt.to_string())
            .and_then(|v| v.get("name"))
            .and_then(|v| v.as_str())
        {
            if !name.is_empty() {
                return name.to_string();
            }
        }
    }
    match pt {
        1 | 2 | 2000 => "Max HP",
        3 => "HP%",
        4 | 5 | 2001 => "ATK",
        6 => "ATK%",
        7 | 8 | 2002 => "DEF",
        9 => "DEF%",
        20 => "CRIT Rate",
        22 => "CRIT DMG",
        23 => "Energy Recharge",
        26 => "Healing Bonus",
        28 => "Elemental Mastery",
        30 => "Physical DMG",
        40 => "Pyro DMG",
        41 => "Electro DMG",
        42 => "Hydro DMG",
        43 => "Dendro DMG",
        44 => "Anemo DMG",
        45 => "Geo DMG",
        46 => "Cryo DMG",
        _ => "Stat",
    }
    .to_string()
}

fn hsr_prop_name(pt: i64, prop_map: Option<&serde_json::Map<String, Value>>) -> String {
    if let Some(m) = prop_map {
        if let Some(obj) = m.get(&pt.to_string()) {
            let n = jstr(obj.get("property_name_relic").or_else(|| obj.get("name")));
            if !n.is_empty() {
                return n;
            }
        }
    }
    match pt {
        1 | 27 | 32 => "HP",
        2 | 29 | 33 => "ATK",
        3 | 31 | 34 => "DEF",
        4 | 51 => "SPD",
        5 | 52 => "CRIT Rate",
        6 | 53 => "CRIT DMG",
        7 | 55 => "Outgoing Healing",
        8 | 54 => "Energy Regen",
        9 | 56 => "Effect Hit Rate",
        10 | 57 => "Effect RES",
        12 => "Physical DMG",
        14 => "Fire DMG",
        16 => "Ice DMG",
        18 => "Lightning DMG",
        20 => "Wind DMG",
        22 => "Quantum DMG",
        24 => "Imaginary DMG",
        58 | 59 => "Break Effect",
        _ => "Stat",
    }
    .to_string()
}

fn hsr_path_name(base_type: i64) -> String {
    match base_type {
        1 => "Destruction",
        2 => "The Hunt",
        3 => "Erudition",
        4 => "Harmony",
        5 => "Nihility",
        6 => "Preservation",
        7 => "Abundance",
        8 => "Remembrance",
        9 => "Elation",
        _ => "Trailblaze",
    }
    .to_string()
}

fn gi_weapon_type_name(wt: i64) -> String {
    match wt {
        1 => "Sword",
        10 => "Catalyst",
        11 => "Claymore",
        12 => "Bow",
        13 => "Polearm",
        _ => "Weapon",
    }
    .to_string()
}

fn zzz_element_name(et: i64, sub: i64) -> (String, Option<String>) {
    let base = match et {
        200 => "Physical",
        201 => "Fire",
        202 => "Ice",
        203 => "Electric",
        204 => "Wind",
        205 => "Ether",
        206 => "Lumiflux",
        _ => "Physical",
    }
    .to_string();
    let sub_name = match sub {
        1 => Some("Frost".to_string()),
        2 => Some("Auric Ink".to_string()),
        3 | 4 => Some("Honed Edge".to_string()),
        5 => Some("Lumiflux".to_string()),
        6 => Some("Genesis Flare".to_string()),
        _ => if et == 206 { Some("Lumiflux".to_string()) } else { None },
    };
    (base, sub_name)
}

fn zzz_profession_name(p: i64) -> String {
    match p {
        1 => "Attack",
        2 => "Stun",
        3 => "Anomaly",
        4 => "Support",
        5 => "Defense",
        6 => "Rupture",
        _ => "Agent",
    }
    .to_string()
}

fn zzz_core_letter(level: i32) -> String {
    match level {
        1 => "A".to_string(),
        2 => "B".to_string(),
        3 => "C".to_string(),
        4 => "D".to_string(),
        5 => "E".to_string(),
        n if n >= 6 => "F".to_string(),
        _ => "—".to_string(),
    }
}

fn parse_gi_detail_entry(
    entry: &Value,
    prop_map: Option<&serde_json::Map<String, Value>>,
    is_featured: bool,
) -> Option<HoyoCharacter> {
    let base = entry.get("base")?;
    let id = ji64(base.get("id"));
    let name = jstr(base.get("name"));
    if id == 0 || name.is_empty() {
        return None;
    }
    let rarity = ji32(base.get("rarity"));
    let weapon = entry.get("weapon").filter(|v| !v.is_null()).map(|w| {
        let mp = w.get("main_property").and_then(|p| {
            let val = jstr(p.get("final"));
            if val.is_empty() {
                None
            } else {
                Some(HoyoStatPair {
                    name: gi_prop_name(ji64(p.get("property_type")), prop_map),
                    value: val,
                    rolls: None,
                })
            }
        });
        let sp = w.get("sub_property").and_then(|p| {
            let val = jstr(p.get("final"));
            if val.is_empty() {
                None
            } else {
                Some(HoyoStatPair {
                    name: gi_prop_name(ji64(p.get("property_type")), prop_map),
                    value: val,
                    rolls: None,
                })
            }
        });
        HoyoWeapon {
            id: ji64(w.get("id")),
            name: jstr(w.get("name")),
            rarity: ji32(w.get("rarity")),
            rarity_label: format!("{}★", ji32(w.get("rarity"))),
            level: ji32(w.get("level")),
            refinement: ji32(w.get("affix_level")).max(1),
            icon_url: jstr(w.get("icon")),
            type_name: {
                let t = jstr(w.get("type_name"));
                if t.is_empty() {
                    gi_weapon_type_name(ji64(w.get("type")))
                } else {
                    t
                }
            },
            main_stat: mp,
            sub_stat: sp,
            passive_name: None,
            passive_desc: {
                let d = strip_rich_tags(&jstr(w.get("desc")));
                if d.is_empty() { None } else { Some(d) }
            },
        }
    });

    let mut set_counts: HashMap<String, (i32, String)> = HashMap::new();
    let gear: Vec<HoyoGearPiece> = entry
        .get("relics")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .map(|r| {
                    let pos = ji32(r.get("pos"));
                    let slot_name = {
                        let pn = jstr(r.get("pos_name"));
                        if !pn.is_empty() {
                            pn
                        } else {
                            match pos {
                                1 => "Flower",
                                2 => "Plume",
                                3 => "Sands",
                                4 => "Goblet",
                                5 => "Circlet",
                                _ => "Artifact",
                            }
                            .to_string()
                        }
                    };
                    let set_name = jstr(r.pointer("/set/name"));
                    let set_desc = r
                        .pointer("/set/affixes")
                        .and_then(|a| a.as_array())
                        .and_then(|arr| arr.last())
                        .map(|a| strip_rich_tags(&jstr(a.get("effect"))))
                        .unwrap_or_default();
                    if !set_name.is_empty() {
                        set_counts
                            .entry(set_name.clone())
                            .and_modify(|e| e.0 += 1)
                            .or_insert((1, set_desc));
                    }
                    let main_stat = r.get("main_property").and_then(|p| {
                        let v = jstr(p.get("value"));
                        if v.is_empty() {
                            None
                        } else {
                            Some(HoyoStatPair {
                                name: gi_prop_name(ji64(p.get("property_type")), prop_map),
                                value: v,
                                rolls: None,
                            })
                        }
                    });
                    let sub_stats = r
                        .get("sub_property_list")
                        .and_then(|v| v.as_array())
                        .map(|subs| {
                            subs.iter()
                                .filter_map(|p| {
                                    let v = jstr(p.get("value"));
                                    if v.is_empty() {
                                        return None;
                                    }
                                    Some(HoyoStatPair {
                                        name: gi_prop_name(ji64(p.get("property_type")), prop_map),
                                        value: v,
                                        rolls: jopt_i64(p.get("times")).filter(|&t| t > 0),
                                    })
                                })
                                .collect()
                        })
                        .unwrap_or_default();
                    HoyoGearPiece {
                        slot: pos,
                        slot_name,
                        category: "artifact".to_string(),
                        name: jstr(r.get("name")),
                        set_name,
                        rarity: ji32(r.get("rarity")),
                        level: ji32(r.get("level")),
                        icon_url: jstr(r.get("icon")),
                        main_stat,
                        sub_stats,
                    }
                })
                .collect()
        })
        .unwrap_or_default();

    let mut set_bonuses: Vec<HoyoSetBonus> = set_counts
        .into_iter()
        .filter(|(_, (cnt, _))| *cnt >= 2)
        .map(|(name, (count, desc))| HoyoSetBonus { name, count, desc })
        .collect();
    set_bonuses.sort_by(|a, b| b.count.cmp(&a.count));

    let mut stats: Vec<HoyoCombatStat> = Vec::new();
    let mut seen_stat: HashSet<i64> = HashSet::new();
    for field in [
        "selected_properties",
        "base_properties",
        "extra_properties",
        "element_properties",
    ] {
        if let Some(arr) = entry.get(field).and_then(|v| v.as_array()) {
            for p in arr {
                let pt = ji64(p.get("property_type"));
                let total = jstr(p.get("final"));
                if total.is_empty() || total == "0" || total == "0.0%" || !seen_stat.insert(pt) {
                    continue;
                }
                let icon_url = prop_map
                    .and_then(|m| m.get(&pt.to_string()))
                    .map(|v| jstr(v.get("icon")))
                    .unwrap_or_default();
                stats.push(HoyoCombatStat {
                    name: gi_prop_name(pt, prop_map),
                    base: jstr(p.get("base")),
                    bonus: jstr(p.get("add")),
                    total,
                    icon_url,
                });
            }
        }
    }

    let skills: Vec<HoyoSkillEntry> = entry
        .get("skills")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter(|s| ji64(s.get("skill_type")) == 1)
                .enumerate()
                .map(|(i, s)| {
                    let lv = ji32(s.get("level"));
                    let kind = match i {
                        0 => "Normal",
                        1 => "Skill",
                        2 => "Burst",
                        _ => "Talent",
                    }
                    .to_string();
                    HoyoSkillEntry {
                        name: jstr(s.get("name")),
                        kind,
                        level: lv,
                        max_level: Some(10),
                        display_level: format!("Lv. {lv}"),
                        icon_url: jstr(s.get("icon")),
                    }
                })
                .collect()
        })
        .unwrap_or_default();

    let ranks: Vec<HoyoRankNode> = entry
        .get("constellations")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .map(|c| HoyoRankNode {
                    pos: ji32(c.get("pos")),
                    name: jstr(c.get("name")),
                    desc: strip_rich_tags(&jstr(c.get("effect"))),
                    icon_url: jstr(c.get("icon")),
                    unlocked: c.get("is_actived").and_then(|v| v.as_bool()).unwrap_or(false),
                })
                .collect()
        })
        .unwrap_or_default();

    let icon_url = jstr(base.get("icon"));
    let portrait_url = {
        let img = jstr(base.get("image"));
        if img.is_empty() { icon_url.clone() } else { img }
    };

    let role = {
        let wt = ji64(base.get("weapon_type"));
        if wt > 0 {
            gi_weapon_type_name(wt)
        } else {
            weapon
                .as_ref()
                .map(|w| w.type_name.clone())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Weapon".to_string())
        }
    };

    Some(HoyoCharacter {
        id,
        short_name: name.clone(),
        name,
        rarity,
        rarity_label: format!("{rarity}★"),
        level: ji32(base.get("level")),
        element: jstr(base.get("element")),
        sub_element: None,
        role,
        faction: None,
        rank: ji32(base.get("actived_constellation_num")),
        friendship: jopt_i32(base.get("fetter")),
        is_featured,
        is_support: false,
        icon_url,
        portrait_url,
        detail_loaded: true,
        weapon,
        gear,
        set_bonuses,
        stats,
        skills,
        ranks,
    })
}

/* ===========================
   SHARED LEDGER & EXTRA-MODE PARSERS
=========================== */

fn format_ledger_month(v: Option<&Value>) -> String {
    const FULL: [&str; 12] = [
        "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December",
    ];
    const SHORT: [&str; 12] = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun",
        "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    let raw = jstr(v);
    let trimmed = raw.trim();
    if let Ok(m) = trimmed.parse::<usize>() {
        if (1..=12).contains(&m) {
            return FULL[m - 1].to_string();
        }
        if trimmed.len() == 6 {
            let y = &trimmed[0..4];
            if let Ok(mm) = trimmed[4..6].parse::<usize>() {
                if (1..=12).contains(&mm) {
                    return format!("{} {y}", SHORT[mm - 1]);
                }
            }
        }
    }
    if let Some((y, ms)) = trimmed.split_once('-') {
        if let Ok(mm) = ms.parse::<usize>() {
            if (1..=12).contains(&mm) {
                return format!("{} {y}", SHORT[mm - 1]);
            }
        }
    }
    "This month".to_string()
}

fn zzz_ledger_action_label(raw: &str) -> String {
    let key = raw.trim().to_ascii_lowercase();
    match key.as_str() {
        "daily_activity_rewards" | "daily_rewards" => "Daily activity".to_string(),
        "event_rewards" | "activity_rewards" => "Events".to_string(),
        "hollow_rewards" | "hollow_zero_rewards" => "Hollow Zero".to_string(),
        "shiyu_rewards" | "shiyu_defense_rewards" | "hadal_rewards" => "Shiyu Defense".to_string(),
        "deadly_assault_rewards" | "boss_rewards" => "Deadly Assault".to_string(),
        "mail_rewards" => "Mail".to_string(),
        "growth_rewards" | "agent_rewards" => "Growth & upgrades".to_string(),
        "commission_rewards" | "story_rewards" | "quest_rewards" => "Commissions & story".to_string(),
        "exploration_rewards" => "Exploration".to_string(),
        "achievement_rewards" | "medal_rewards" => "Medals".to_string(),
        "shop_rewards" | "exchange_rewards" => "Signal shop".to_string(),
        "other_rewards" | "others" | "other" => "Other".to_string(),
        _ => {
            let cleaned = key
                .trim_end_matches("_rewards")
                .trim_end_matches("_reward")
                .replace('_', " ");
            let mut ch = cleaned.chars();
            match ch.next() {
                Some(first) => format!("{}{}", first.to_ascii_uppercase(), ch.as_str()),
                None => "Other".to_string(),
            }
        }
    }
}

fn parse_gi_ledger(resp: Result<Value, String>) -> Option<HoyoMonthlyLedger> {
    let val = resp.ok()?;
    let d = unwrap_hoyo_data(&val).ok()?;
    let md = d.get("month_data")?;
    let primo = ji64(md.get("current_primogems"));
    let mora = ji64(md.get("current_mora"));
    let last_p = jopt_i64(md.get("last_primogems"));
    let last_m = jopt_i64(md.get("last_mora"));
    let primo_mom = if last_p.unwrap_or(0) > 0 {
        jopt_i32(md.get("primogem_rate"))
    } else {
        None
    };
    let mora_mom = if last_m.unwrap_or(0) > 0 {
        jopt_i32(md.get("mora_rate"))
    } else {
        None
    };
    let mut breakdown: Vec<HoyoLedgerSource> = md
        .get("group_by")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let amount = ji64(item.get("num"));
                    let percent = ji32(item.get("percent"));
                    if amount <= 0 && percent <= 0 {
                        return None;
                    }
                    let label = jstr(item.get("action"));
                    Some(HoyoLedgerSource {
                        label: if label.is_empty() { "Other".into() } else { label },
                        amount,
                        percent,
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    breakdown.sort_by(|a, b| b.percent.cmp(&a.percent).then(b.amount.cmp(&a.amount)));
    if primo == 0 && mora == 0 && breakdown.is_empty() {
        return None;
    }
    Some(HoyoMonthlyLedger {
        month_label: format_ledger_month(d.get("data_month").or_else(|| d.get("month"))),
        primary_currency_label: "Primogems".to_string(),
        pulls_equiv: (primo > 0).then(|| (primo / 160) as i32),
        currencies: vec![
            HoyoLedgerCurrency {
                key: "primogems".into(),
                label: "Primogems".into(),
                amount: primo,
                previous_amount: last_p,
                mom_percent: primo_mom,
            },
            HoyoLedgerCurrency {
                key: "mora".into(),
                label: "Mora".into(),
                amount: mora,
                previous_amount: last_m,
                mom_percent: mora_mom,
            },
        ],
        breakdown,
    })
}

fn parse_hsr_ledger(resp: Result<Value, String>) -> Option<HoyoMonthlyLedger> {
    let val = resp.ok()?;
    let d = unwrap_hoyo_data(&val).ok()?;
    let md = d.get("month_data")?;
    let jades = ji64(md.get("current_hcoin"));
    let passes = ji64(md.get("current_rails_pass"));
    let last_j = jopt_i64(md.get("last_hcoin"));
    let last_p = jopt_i64(md.get("last_rails_pass"));
    let jades_mom = if last_j.unwrap_or(0) > 0 {
        jopt_i32(md.get("hcoin_rate"))
    } else {
        None
    };
    let passes_mom = if last_p.unwrap_or(0) > 0 {
        jopt_i32(md.get("rails_rate"))
    } else {
        None
    };
    let mut breakdown: Vec<HoyoLedgerSource> = md
        .get("group_by")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let amount = ji64(item.get("num"));
                    let percent = ji32(item.get("percent"));
                    if amount <= 0 && percent <= 0 {
                        return None;
                    }
                    let label = jstr(item.get("action_name").or_else(|| item.get("action")));
                    Some(HoyoLedgerSource {
                        label: if label.is_empty() { "Other".into() } else { label },
                        amount,
                        percent,
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    breakdown.sort_by(|a, b| b.percent.cmp(&a.percent).then(b.amount.cmp(&a.amount)));
    if jades == 0 && passes == 0 && breakdown.is_empty() {
        return None;
    }
    let pulls = (jades / 160) + passes;
    Some(HoyoMonthlyLedger {
        month_label: format_ledger_month(d.get("data_month").or_else(|| d.get("month"))),
        primary_currency_label: "Stellar Jades".to_string(),
        pulls_equiv: (pulls > 0).then(|| pulls as i32),
        currencies: vec![
            HoyoLedgerCurrency {
                key: "stellar_jades".into(),
                label: "Stellar Jades".into(),
                amount: jades,
                previous_amount: last_j,
                mom_percent: jades_mom,
            },
            HoyoLedgerCurrency {
                key: "passes".into(),
                label: "Star Rail Passes".into(),
                amount: passes,
                previous_amount: last_p,
                mom_percent: passes_mom,
            },
        ],
        breakdown,
    })
}

fn parse_zzz_ledger(resp: Result<Value, String>) -> Option<HoyoMonthlyLedger> {
    let val = resp.ok()?;
    let d = unwrap_hoyo_data(&val).ok()?;
    let md = d.get("month_data")?;
    let mut poly = 0i64;
    let mut tapes = 0i64;
    let mut boopons = 0i64;
    if let Some(arr) = md.get("list").and_then(|v| v.as_array()) {
        for item in arr {
            let dt = jstr(item.get("data_type"));
            let cnt = ji64(item.get("count"));
            match dt.as_str() {
                "PolychromesData" => poly = cnt,
                "MatserTapeData" | "MasterTapeData" => tapes = cnt,
                "BooponsData" => boopons = cnt,
                _ => {}
            }
        }
    }
    let mut breakdown: Vec<HoyoLedgerSource> = md
        .get("income_components")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let amount = ji64(item.get("num"));
                    let percent = ji32(item.get("percent"));
                    if amount <= 0 && percent <= 0 {
                        return None;
                    }
                    Some(HoyoLedgerSource {
                        label: zzz_ledger_action_label(&jstr(item.get("action"))),
                        amount,
                        percent,
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    breakdown.sort_by(|a, b| b.percent.cmp(&a.percent).then(b.amount.cmp(&a.amount)));
    if poly == 0 && tapes == 0 && boopons == 0 && breakdown.is_empty() {
        return None;
    }
    let pulls = (poly / 160) + tapes;
    Some(HoyoMonthlyLedger {
        month_label: format_ledger_month(d.get("data_month").or_else(|| d.get("current_month"))),
        primary_currency_label: "Polychromes".to_string(),
        pulls_equiv: (pulls > 0).then(|| pulls as i32),
        currencies: vec![
            HoyoLedgerCurrency {
                key: "polychromes".into(),
                label: "Polychromes".into(),
                amount: poly,
                previous_amount: None,
                mom_percent: None,
            },
            HoyoLedgerCurrency {
                key: "master_tapes".into(),
                label: "Encrypted & Master Tapes".into(),
                amount: tapes,
                previous_amount: None,
                mom_percent: None,
            },
            HoyoLedgerCurrency {
                key: "boopons".into(),
                label: "Boopons".into(),
                amount: boopons,
                previous_amount: None,
                mom_percent: None,
            },
        ],
        breakdown,
    })
}

fn parse_gi_tcg(resp: Result<Value, String>) -> Option<HoyoTcgSummary> {
    let val = resp.ok()?;
    let d = unwrap_hoyo_data(&val).ok()?;
    let level = ji32(d.get("level"));
    let avatar_cards_gained = ji32(d.get("avatar_card_num_gained"));
    let avatar_cards_total = ji32(d.get("avatar_card_num_total"));
    let action_cards_gained = ji32(d.get("action_card_num_gained"));
    let action_cards_total = ji32(d.get("action_card_num_total"));
    if level == 0 && avatar_cards_gained == 0 && action_cards_gained == 0 {
        return None;
    }
    let covers: Vec<String> = d
        .get("covers")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|c| {
                    let img = jstr(c.get("image"));
                    (!img.is_empty()).then_some(img)
                })
                .take(4)
                .collect()
        })
        .unwrap_or_default();
    Some(HoyoTcgSummary {
        level,
        avatar_cards_gained,
        avatar_cards_total,
        action_cards_gained,
        action_cards_total,
        covers,
    })
}

fn parse_hsr_rogue(
    su_resp: Result<Value, String>,
    du_resp: Result<Value, String>,
) -> Option<HoyoRogueSummary> {
    let su_val = su_resp.ok();
    let su = su_val.as_ref().and_then(|v| unwrap_hoyo_data(v).ok());
    let du_val = du_resp.ok();
    let du = du_val.as_ref().and_then(|v| unwrap_hoyo_data(v).ok());
    if su.is_none() && du.is_none() {
        return None;
    }
    let su_blessings = su.map(|d| ji32(d.pointer("/basic_info/unlocked_buff_num"))).unwrap_or(0);
    let su_curios = su.map(|d| ji32(d.pointer("/basic_info/unlocked_miracle_num"))).unwrap_or(0);
    let su_ability_tree = su.map(|d| ji32(d.pointer("/basic_info/unlocked_skill_points"))).unwrap_or(0);
    let su_clears = su.map(|d| ji32(d.pointer("/current_record/basic/finish_cnt"))).unwrap_or(0);

    let du_basic = du.and_then(|d| d.get("basic"));
    let du_season_level = du_basic.map(|b| ji32(b.get("season_level"))).unwrap_or(0);
    let du_weekly_score = du_basic.map(|b| ji32(b.get("weekly_score"))).unwrap_or(0);
    let du_weekly_score_max = du_basic.map(|b| ji32(b.get("weekly_score_max"))).unwrap_or(0);
    let du_skill_tree = du_basic.map(|b| ji32(b.get("skill_tree_activated"))).unwrap_or(0);
    let du_tasks_finished = du_basic.map(|b| ji32(b.get("season_task_finished"))).unwrap_or(0);
    let du_tasks_total = du_basic.map(|b| ji32(b.get("season_task_total"))).unwrap_or(0);
    let du_title = du_basic
        .map(|b| jstr(b.pointer("/normal_record_brief/title")))
        .filter(|s| !s.is_empty());
    let du_title_icon = du_basic
        .map(|b| jstr(b.pointer("/normal_record_brief/icon")))
        .filter(|s| !s.is_empty());

    if su_blessings == 0 && su_curios == 0 && du_season_level == 0 && du_skill_tree == 0 {
        return None;
    }
    Some(HoyoRogueSummary {
        su_blessings,
        su_curios,
        su_ability_tree,
        su_clears,
        du_season_level,
        du_weekly_score,
        du_weekly_score_max,
        du_skill_tree,
        du_tasks_finished,
        du_tasks_total,
        du_title,
        du_title_icon,
    })
}

fn parse_zzz_hollow(resp: Result<Value, String>) -> Option<HoyoHollowSummary> {
    let val = resp.ok()?;
    let d = unwrap_hoyo_data(&val).ok()?;
    let license_level = ji32(d.pointer("/abyss_level/cur_level"));
    let license_max_level = ji32(d.pointer("/abyss_level/max_level"));
    let license_icon = jstr(d.pointer("/abyss_level/icon"));
    let talent_current = ji32(d.pointer("/abyss_talent/cur_talent"));
    let talent_max = ji32(d.pointer("/abyss_talent/max_talent"));
    if license_level == 0 && talent_current == 0 {
        return None;
    }
    Some(HoyoHollowSummary {
        license_level,
        license_max_level,
        license_icon,
        talent_current,
        talent_max,
    })
}

fn parse_gi_spiral_abyss(
    resp: Result<Value, String>,
    tz_off: i64,
    roster_by_id: &HashMap<i64, &HoyoCharacter>,
    is_previous: bool,
) -> Option<HoyoEndgameCycle> {
    let ab_val = resp.ok()?;
    let d = unwrap_hoyo_data(&ab_val).ok()?;
    let total_star = ji32(d.get("total_star"));
    let max_floor = jstr(d.get("max_floor"));
    let end_time = parse_hoyo_timestamp(d.get("end_time"), tz_off);
    let total_battles = jopt_i32(d.get("total_battle_times"));

    let mut highlights = Vec::new();
    for (field, label) in [
        ("damage_rank", "Strongest strike"),
        ("defeat_rank", "Most defeats"),
        ("energy_skill_rank", "Most bursts"),
        ("normal_skill_rank", "Most skills"),
    ] {
        if let Some(first) = d.get(field).and_then(|a| a.as_array()).and_then(|a| a.first()) {
            let val = ji64(first.get("value"));
            if val > 0 {
                highlights.push(HoyoEndgameHighlight {
                    label: label.to_string(),
                    value: val.to_string(),
                    avatar_id: ji64(first.get("avatar_id")),
                    avatar_icon: jstr(first.get("avatar_icon")),
                });
            }
        }
    }

    let mut stages = Vec::new();
    if let Some(floors) = d.get("floors").and_then(|v| v.as_array()) {
        for fl in floors.iter().rev() {
            let fl_idx = ji32(fl.get("index"));
            if fl_idx < 9 {
                continue;
            }
            if let Some(levels) = fl.get("levels").and_then(|v| v.as_array()) {
                for lv in levels {
                    let ch_idx = ji32(lv.get("index"));
                    let star = ji32(lv.get("star"));
                    let max_star = ji32(lv.get("max_star")).max(3);
                    let sides: Vec<HoyoEndgameTeamSide> = lv
                        .get("battles")
                        .and_then(|v| v.as_array())
                        .map(|bs| {
                            bs.iter()
                                .enumerate()
                                .map(|(bi, b)| {
                                    let avatars = b
                                        .get("avatars")
                                        .and_then(|v| v.as_array())
                                        .map(|av| {
                                            av.iter()
                                                .map(|u| {
                                                    let uid_c = ji64(u.get("id"));
                                                    let lookup = roster_by_id.get(&uid_c);
                                                    HoyoMiniAvatar {
                                                        id: uid_c,
                                                        name: lookup
                                                            .map(|x| x.name.clone())
                                                            .unwrap_or_default(),
                                                        icon_url: jstr(u.get("icon")),
                                                        level: ji32(u.get("level")),
                                                        rarity: ji32(u.get("rarity")),
                                                        element: lookup
                                                            .map(|x| x.element.clone())
                                                            .unwrap_or_default(),
                                                        rank: lookup.map(|x| x.rank),
                                                    }
                                                })
                                                .collect()
                                        })
                                        .unwrap_or_default();
                                    HoyoEndgameTeamSide {
                                        label: if bi == 0 {
                                            "First half".to_string()
                                        } else {
                                            "Second half".to_string()
                                        },
                                        score: None,
                                        avatars,
                                        buddy_icon: None,
                                    }
                                })
                                .collect()
                        })
                        .unwrap_or_default();
                    stages.push(HoyoEndgameStage {
                        name: format!("Floor {fl_idx}-{ch_idx}"),
                        rating: format!("{star}/{max_star} ★"),
                        score: None,
                        rounds_or_time: None,
                        boss_name: None,
                        boss_icon: None,
                        buff_name: None,
                        sides,
                    });
                }
            }
            if stages.len() >= 6 {
                break;
            }
        }
    }

    if is_previous && total_star == 0 && stages.is_empty() && end_time == 0 {
        return None;
    }

    Some(HoyoEndgameCycle {
        id: "spiral_abyss".to_string(),
        name: "Spiral Abyss".to_string(),
        subtitle: if max_floor.is_empty() {
            if is_previous {
                "Previous cycle".to_string()
            } else {
                "Deepest descent".to_string()
            }
        } else {
            format!("Deepest: {max_floor}")
        },
        progress: total_star,
        max_progress: 36,
        progress_label: format!("{total_star}/36 ★"),
        cleared: total_star >= 36,
        end_time,
        total_battles,
        total_score: None,
        rank_percent: None,
        highlights,
        stages,
    })
}

/* ===========================
   1. GENSHIN IMPACT PROFILE
=========================== */

fn fetch_genshin_profile(acc: &StoredHoyolabAccount, cookie: &str) -> Result<HoyoProfile, String> {
    let ck_ref = cookie;
    let uid_ref = acc.uid.as_str();
    let region_ref = acc.region.as_str();

    // Cap concurrency to 4 HoYoLAB worker threads + 1 Enka thread (5 threads total)
    let (
        (index_res, list_res, abyss_res, theater_res, stygian_res, enka),
        (abyss_prev_res, ledger_res, tcg_res),
    ) = thread::scope(|s| {
        let w1 = s.spawn(move || {
            let u1 = format!(
                "https://bbs-api-os.hoyolab.com/game_record/genshin/api/index?server={region_ref}&role_id={uid_ref}"
            );
            let idx = hoyolab_get(&u1, ck_ref);
            let u_ab_prev = format!(
                "https://bbs-api-os.hoyolab.com/game_record/genshin/api/spiralAbyss?schedule_type=2&server={region_ref}&role_id={uid_ref}"
            );
            let ab_prev = if is_hoyo_auth_or_captcha(&idx) {
                Err("Skipped after auth/captcha error".into())
            } else {
                hoyolab_get(&u_ab_prev, ck_ref)
            };
            (idx, ab_prev)
        });

        let w2 = s.spawn(move || {
            let body_list = json!({ "role_id": uid_ref, "server": region_ref, "sort_type": 1 });
            let list = hoyolab_post(
                "https://bbs-api-os.hoyolab.com/game_record/genshin/api/character/list",
                ck_ref,
                &body_list,
            );
            let u_ledger = format!(
                "https://sg-hk4e-api.hoyolab.com/event/ysledgeros/month_info?month=0&lang=en-us&uid={uid_ref}&region={region_ref}"
            );
            let ledger = if is_hoyo_auth_or_captcha(&list) {
                Err("Skipped after auth/captcha error".into())
            } else {
                hoyolab_get(&u_ledger, ck_ref)
            };
            (list, ledger)
        });

        let w3 = s.spawn(move || {
            let u_ab = format!(
                "https://bbs-api-os.hoyolab.com/game_record/genshin/api/spiralAbyss?schedule_type=1&server={region_ref}&role_id={uid_ref}"
            );
            let ab = hoyolab_get(&u_ab, ck_ref);
            let u_tcg = format!(
                "https://bbs-api-os.hoyolab.com/game_record/genshin/api/gcg/basicInfo?server={region_ref}&role_id={uid_ref}"
            );
            let tcg = if is_hoyo_auth_or_captcha(&ab) {
                Err("Skipped after auth/captcha error".into())
            } else {
                hoyolab_get(&u_tcg, ck_ref)
            };
            (ab, tcg)
        });

        let w4 = s.spawn(move || {
            let u_th = format!(
                "https://bbs-api-os.hoyolab.com/game_record/genshin/api/role_combat?server={region_ref}&role_id={uid_ref}&need_detail=true"
            );
            let th = hoyolab_get(&u_th, ck_ref);
            let u_st = format!(
                "https://bbs-api-os.hoyolab.com/game_record/genshin/api/hard_challenge?server={region_ref}&role_id={uid_ref}&need_detail=true"
            );
            let st = if is_hoyo_auth_or_captcha(&th) {
                Err("Skipped after auth/captcha error".into())
            } else {
                hoyolab_get(&u_st, ck_ref)
            };
            (th, st)
        });

        let h_enka = s.spawn(move || fetch_enka_enrichment("GenshinImpact", uid_ref));

        let (idx, ab_prev) = w1
            .join()
            .unwrap_or_else(|_| (Err("Index thread failed".into()), Err("Abyss prev failed".into())));
        let (list, ledger) = w2
            .join()
            .unwrap_or_else(|_| (Err("List thread failed".into()), Err("Ledger failed".into())));
        let (ab, tcg) = w3
            .join()
            .unwrap_or_else(|_| (Err("Abyss thread failed".into()), Err("TCG failed".into())));
        let (th, st) = w4
            .join()
            .unwrap_or_else(|_| (Err("Theater thread failed".into()), Err("Stygian thread failed".into())));
        let enka = h_enka.join().unwrap_or_default();

        ((idx, list, ab, th, st, enka), (ab_prev, ledger, tcg))
    });

    let idx_val = index_res?;
    let idx = unwrap_hoyo_data(&idx_val)?;
    let role = idx.get("role").unwrap_or(&Value::Null);
    let stats = idx.get("stats").unwrap_or(&Value::Null);

    // Parse full roster from character/list (fallback to index.avatars) without cloning Value trees
    let mut roster: Vec<HoyoCharacter> = Vec::new();
    let list_arr: Option<&[Value]> = list_res
        .as_ref()
        .ok()
        .and_then(|v| unwrap_hoyo_data(v).ok())
        .and_then(|d| {
            d.get("list")
                .or_else(|| d.get("avatars"))
                .and_then(|a| a.as_array())
                .map(Vec::as_slice)
        });
    let index_avatars: &[Value] = idx
        .get("avatars")
        .and_then(|a| a.as_array())
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let index_chosen: HashSet<i64> = index_avatars
        .iter()
        .filter(|a| a.get("is_chosen").and_then(|b| b.as_bool()).unwrap_or(false))
        .map(|a| ji64(a.get("id")))
        .collect();
    let enka_set: HashSet<i64> = enka.showcase_ids.iter().copied().collect();

    let raw_roster: &[Value] = list_arr.unwrap_or(index_avatars);
    for a in raw_roster {
        let id = ji64(a.get("id"));
        let name = jstr(a.get("name"));
        if id == 0 || name.is_empty() {
            continue;
        }
        let rarity = ji32(a.get("rarity"));
        let icon_url = jstr(a.get("icon").or_else(|| a.get("image")));
        let portrait_url = {
            let p = jstr(a.get("image").or_else(|| a.get("card_image")));
            if p.is_empty() { icon_url.clone() } else { p }
        };
        let weapon = a.get("weapon").filter(|v| !v.is_null()).map(|w| HoyoWeapon {
            id: ji64(w.get("id")),
            name: jstr(w.get("name")),
            rarity: ji32(w.get("rarity")),
            rarity_label: format!("{}★", ji32(w.get("rarity"))),
            level: ji32(w.get("level")),
            refinement: ji32(w.get("affix_level")).max(1),
            icon_url: jstr(w.get("icon")),
            type_name: gi_weapon_type_name(ji64(w.get("type"))),
            main_stat: None,
            sub_stat: None,
            passive_name: None,
            passive_desc: None,
        });
        let is_featured = enka_set.contains(&id) || index_chosen.contains(&id);
        roster.push(HoyoCharacter {
            id,
            short_name: name.clone(),
            name,
            rarity,
            rarity_label: format!("{rarity}★"),
            level: ji32(a.get("level")),
            element: jstr(a.get("element")),
            sub_element: None,
            role: gi_weapon_type_name(ji64(a.get("weapon_type"))),
            faction: None,
            rank: ji32(a.get("actived_constellation_num")),
            friendship: jopt_i32(a.get("fetter")),
            is_featured,
            is_support: false,
            icon_url,
            portrait_url,
            detail_loaded: false,
            weapon,
            gear: Vec::new(),
            set_bonuses: Vec::new(),
            stats: Vec::new(),
            skills: Vec::new(),
            ranks: Vec::new(),
        });
    }

    // Choose top 12 IDs to pre-load full builds (Enka showcase first, then index chosen, then highest level/rarity)
    let mut detail_ids: Vec<i64> = Vec::new();
    for &id in &enka.showcase_ids {
        if !detail_ids.contains(&id) && detail_ids.len() < 12 {
            detail_ids.push(id);
        }
    }
    for c in &roster {
        if c.is_featured && !detail_ids.contains(&c.id) && detail_ids.len() < 12 {
            detail_ids.push(c.id);
        }
    }
    for c in &roster {
        if !detail_ids.contains(&c.id) && detail_ids.len() < 12 {
            detail_ids.push(c.id);
        }
    }

    if !detail_ids.is_empty() {
        let body = json!({
            "role_id": acc.uid,
            "server": acc.region,
            "character_ids": detail_ids,
        });
        if let Ok(resp) = hoyolab_post(
            "https://bbs-api-os.hoyolab.com/game_record/genshin/api/character/detail",
            cookie,
            &body,
        ) {
            if let Ok(d) = unwrap_hoyo_data(&resp) {
                let prop_map = d.get("property_map").and_then(|v| v.as_object());
                if let Some(arr) = d.get("list").and_then(|v| v.as_array()) {
                    let mut detailed: HashMap<i64, HoyoCharacter> = HashMap::new();
                    for item in arr {
                        let cid = ji64(item.pointer("/base/id"));
                        let featured = enka_set.contains(&cid) || index_chosen.contains(&cid);
                        if let Some(ch) = parse_gi_detail_entry(item, prop_map, featured) {
                            detailed.insert(ch.id, ch);
                        }
                    }
                    for c in &mut roster {
                        if let Some(full) = detailed.remove(&c.id) {
                            *c = full;
                        }
                    }
                }
            }
        }
    }

    // Build showcase slice (Enka order -> featured -> top 8)
    let mut showcase: Vec<HoyoCharacter> = Vec::new();
    for &id in &enka.showcase_ids {
        if let Some(c) = roster.iter().find(|r| r.id == id) {
            showcase.push(c.clone());
        }
    }
    if showcase.is_empty() {
        showcase = roster
            .iter()
            .filter(|c| c.is_featured)
            .take(8)
            .cloned()
            .collect();
    }
    if showcase.is_empty() {
        showcase = roster.iter().take(8).cloned().collect();
    }

    // Explorations (fold parent_id != 0 child regions into their parent's sub_areas,
    // compute average % when parent has 0% like Chenyu Vale, and parse Natlan tribal reps)
    let explorations: Vec<HoyoExploration> = idx
        .get("world_explorations")
        .and_then(|v| v.as_array())
        .map(|arr| {
            let mut raw_entries: Vec<(i64, HoyoExploration)> = arr
                .iter()
                .filter_map(|e| {
                    let name = jstr(e.get("name"));
                    if name.is_empty() {
                        return None;
                    }
                    let id = ji64(e.get("id"));
                    let parent_id = ji64(e.get("parent_id"));
                    let pct = (ji64(e.get("exploration_percentage")) as f64) / 10.0;
                    let region_type = jstr(e.get("type"));
                    let mut offerings: Vec<HoyoOffering> = e
                        .get("offerings")
                        .and_then(|o| o.as_array())
                        .map(|os| {
                            os.iter()
                                .filter_map(|o| {
                                    let oname = jstr(o.get("name"));
                                    if oname.is_empty() {
                                        None
                                    } else {
                                        Some(HoyoOffering {
                                            name: oname,
                                            level: ji32(o.get("level")),
                                            icon_url: jstr(o.get("icon")),
                                        })
                                    }
                                })
                                .collect()
                        })
                        .unwrap_or_default();
                    if let Some(tribes) = e
                        .pointer("/natan_reputation/tribal_list")
                        .and_then(|v| v.as_array())
                    {
                        for t in tribes {
                            let tname = jstr(t.get("name")).trim_matches('"').trim().to_string();
                            if tname.is_empty() {
                                continue;
                            }
                            offerings.push(HoyoOffering {
                                name: tname,
                                level: ji32(t.get("level")),
                                icon_url: jstr(t.get("icon")),
                            });
                        }
                    }
                    let sub_areas: Vec<HoyoSubArea> = e
                        .get("area_exploration_list")
                        .and_then(|a| a.as_array())
                        .map(|sa| {
                            sa.iter()
                                .filter_map(|x| {
                                    let sn = jstr(x.get("name"));
                                    if sn.is_empty() {
                                        None
                                    } else {
                                        Some(HoyoSubArea {
                                            name: sn,
                                            percent: ((ji64(x.get("exploration_percentage")) as f64)
                                                / 10.0)
                                                .min(100.0),
                                        })
                                    }
                                })
                                .collect()
                        })
                        .unwrap_or_default();
                    // Only treat `level` as Reputation when HoYoLAB marks the region as Reputation
                    let rep_level = if region_type.eq_ignore_ascii_case("Reputation") {
                        jopt_i32(e.get("level")).filter(|&l| l > 0)
                    } else {
                        None
                    };
                    Some((
                        parent_id,
                        HoyoExploration {
                            id,
                            name,
                            percent: pct.min(100.0),
                            level: rep_level,
                            icon_url: jstr(e.get("icon")),
                            region_type,
                            offerings,
                            sub_areas,
                        },
                    ))
                })
                .collect();

            let parent_ids: HashSet<i64> = raw_entries
                .iter()
                .filter(|(pid, _)| *pid == 0)
                .map(|(_, exp)| exp.id)
                .collect();

            let mut children_by_parent: HashMap<i64, Vec<HoyoSubArea>> = HashMap::new();
            raw_entries.retain(|(pid, exp)| {
                if *pid > 0 && parent_ids.contains(pid) {
                    children_by_parent
                        .entry(*pid)
                        .or_default()
                        .push(HoyoSubArea {
                            name: exp.name.clone(),
                            percent: exp.percent,
                        });
                    false
                } else {
                    true
                }
            });

            raw_entries
                .into_iter()
                .map(|(_, mut exp)| {
                    if let Some(mut child_subs) = children_by_parent.remove(&exp.id) {
                        child_subs.reverse();
                        for sub in child_subs {
                            if !exp.sub_areas.iter().any(|s| s.name == sub.name) {
                                exp.sub_areas.push(sub);
                            }
                        }
                    }
                    if exp.percent <= 0.0 && !exp.sub_areas.is_empty() {
                        let avg = exp.sub_areas.iter().map(|s| s.percent).sum::<f64>()
                            / (exp.sub_areas.len() as f64);
                        exp.percent = (avg * 10.0).round() / 10.0;
                    }
                    exp
                })
                .collect()
        })
        .unwrap_or_default();

    // Oculi & Chests
    let oculi_defs = [
        ("anemoculus_number", "Anemoculi"),
        ("geoculus_number", "Geoculi"),
        ("electroculus_number", "Electroculi"),
        ("dendroculus_number", "Dendroculi"),
        ("hydroculus_number", "Hydroculi"),
        ("pyroculus_number", "Pyroculi"),
        ("moonoculus_number", "Lunoculi"),
        ("cryoculus_number", "Cryoculi"),
    ];
    let oculi: Vec<HoyoStatItem> = oculi_defs
        .iter()
        .filter_map(|(k, label)| {
            let v = ji64(stats.get(*k));
            (v > 0).then(|| HoyoStatItem {
                key: (*k).to_string(),
                label: (*label).to_string(),
                value: v.to_string(),
            })
        })
        .collect();

    let chest_defs = [
        ("luxurious_chest_number", "Luxurious"),
        ("precious_chest_number", "Precious"),
        ("exquisite_chest_number", "Exquisite"),
        ("common_chest_number", "Common"),
        ("magic_chest_number", "Remarkable"),
    ];
    let chests: Vec<HoyoStatItem> = chest_defs
        .iter()
        .filter_map(|(k, label)| {
            let v = ji64(stats.get(*k));
            (v > 0).then(|| HoyoStatItem {
                key: (*k).to_string(),
                label: (*label).to_string(),
                value: v.to_string(),
            })
        })
        .collect();

    let homes: Vec<HoyoSereniteaHome> = idx
        .get("homes")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .map(|h| HoyoSereniteaHome {
                    name: jstr(h.get("name")),
                    level: ji32(h.get("level")),
                    comfort: ji64(h.get("comfort_num")),
                    comfort_name: jstr(h.get("comfort_level_name")),
                    item_num: ji64(h.get("item_num")),
                    visit_num: ji64(h.get("visit_num")),
                    icon_url: jstr(h.get("icon")),
                })
                .collect()
        })
        .unwrap_or_default();

    // Endgame cycles: Spiral Abyss, Imaginarium Theater, Stygian Onslaught
    let mut endgame: Vec<HoyoEndgameCycle> = Vec::new();
    let mut previous_endgame: Vec<HoyoEndgameCycle> = Vec::new();
    let tz_off = region_utc_offset(&acc.region);
    let roster_by_id: HashMap<i64, &HoyoCharacter> = roster.iter().map(|c| (c.id, c)).collect();

    if let Some(c) = parse_gi_spiral_abyss(abyss_res, tz_off, &roster_by_id, false) {
        endgame.push(c);
    }
    if let Some(c) = parse_gi_spiral_abyss(abyss_prev_res, tz_off, &roster_by_id, true) {
        previous_endgame.push(c);
    }
    let ledger = parse_gi_ledger(ledger_res);
    let tcg = parse_gi_tcg(tcg_res);

    if let Ok(th_val) = theater_res {
        if let Ok(d) = unwrap_hoyo_data(&th_val) {
            if let Some(cur) = d.get("data").and_then(|v| v.as_array()).and_then(|a| a.first()) {
                let st = cur.get("stat").unwrap_or(&Value::Null);
                let act = ji32(st.get("max_round_id"));
                let tarot = ji32(st.get("tarot_finished_cnt"));
                let diff = ji32(st.get("difficulty_id"));
                let (mode_name, max_acts) = match diff {
                    1 => ("Easy Mode", 3),
                    2 => ("Normal Mode", 6),
                    3 => ("Hard Mode", 8),
                    4 => ("Visionary Mode", 10),
                    5 => ("Lunar Mode", 12),
                    _ => ("Seasonal performance", 10),
                };
                let total_acts = if diff == 5 {
                    (act + tarot).min(max_acts)
                } else {
                    act
                };
                let medal_list_cnt = st
                    .get("get_medal_round_list")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter(|x| {
                                x.as_i64().unwrap_or(0) == 1 || x.as_bool().unwrap_or(false)
                            })
                            .count() as i32
                    })
                    .unwrap_or(0);
                let stella = ji32(st.get("medal_num")).max(medal_list_cnt);
                let end_time = parse_hoyo_timestamp(
                    cur.pointer("/schedule/end_time")
                        .or_else(|| cur.pointer("/schedule/end_date_time")),
                    tz_off,
                );
                let stages: Vec<HoyoEndgameStage> = cur
                    .pointer("/detail/rounds_data")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .rev()
                            .map(|rd| {
                                let rid = ji32(rd.get("round_id"));
                                let is_tarot = rd
                                    .get("is_tarot")
                                    .and_then(|b| b.as_bool())
                                    .unwrap_or(false);
                                let tarot_no = ji32(rd.get("tarot_serial_no"));
                                let stage_name = if is_tarot {
                                    match tarot_no {
                                        1 => "Arcana I".to_string(),
                                        2 => "Arcana II".to_string(),
                                        n if n > 0 => format!("Arcana {n}"),
                                        _ => format!("Arcana (Act {rid})"),
                                    }
                                } else {
                                    format!("Act {rid}")
                                };
                                let got_medal = rd
                                    .get("is_get_medal")
                                    .and_then(|b| b.as_bool())
                                    .unwrap_or(false);
                                let boss = rd
                                    .get("enemies")
                                    .and_then(|e| e.as_array())
                                    .and_then(|e| e.first());
                                let avatars = rd
                                    .get("avatars")
                                    .and_then(|a| a.as_array())
                                    .map(|av| {
                                        av.iter()
                                            .map(|u| {
                                                let uid_c = ji64(u.get("avatar_id"));
                                                let lookup = roster_by_id.get(&uid_c);
                                                HoyoMiniAvatar {
                                                    id: uid_c,
                                                    name: {
                                                        let n = jstr(u.get("name"));
                                                        if !n.is_empty() {
                                                            n
                                                        } else {
                                                            lookup
                                                                .map(|x| x.name.clone())
                                                                .unwrap_or_default()
                                                        }
                                                    },
                                                    icon_url: jstr(u.get("image")),
                                                    level: ji32(u.get("level")),
                                                    rarity: ji32(u.get("rarity")),
                                                    element: jstr(u.get("element")),
                                                    rank: lookup.map(|x| x.rank),
                                                }
                                            })
                                            .collect()
                                    })
                                    .unwrap_or_default();
                                HoyoEndgameStage {
                                    name: stage_name,
                                    rating: if got_medal {
                                        "Stella ★".to_string()
                                    } else {
                                        "Cleared".to_string()
                                    },
                                    score: None,
                                    rounds_or_time: None,
                                    boss_name: boss
                                        .map(|b| jstr(b.get("name")))
                                        .filter(|s| !s.is_empty()),
                                    boss_icon: boss
                                        .map(|b| jstr(b.get("icon")))
                                        .filter(|s| !s.is_empty()),
                                    buff_name: None,
                                    sides: vec![HoyoEndgameTeamSide {
                                        label: "Cast".to_string(),
                                        score: None,
                                        avatars,
                                        buddy_icon: None,
                                    }],
                                }
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                endgame.push(HoyoEndgameCycle {
                    id: "imaginarium_theater".to_string(),
                    name: "Imaginarium Theater".to_string(),
                    subtitle: if stella > 0 {
                        format!("{mode_name} · {stella} Stella earned")
                    } else {
                        mode_name.to_string()
                    },
                    progress: total_acts,
                    max_progress: max_acts,
                    progress_label: format!("Act {total_acts}/{max_acts}"),
                    cleared: total_acts >= max_acts && max_acts > 0,
                    end_time,
                    total_battles: None,
                    total_score: None,
                    rank_percent: None,
                    highlights: Vec::new(),
                    stages,
                });
            }
        }
    }

    if let Ok(st_val) = stygian_res {
        if let Ok(d) = unwrap_hoyo_data(&st_val) {
            if let Some(cur) = d.get("data").and_then(|v| v.as_array()).and_then(|a| a.first()) {
                let end_time = parse_hoyo_timestamp(
                    cur.pointer("/schedule/end_time")
                        .or_else(|| cur.pointer("/schedule/end_date_time")),
                    tz_off,
                );
                let diff = ji32(cur.pointer("/single/best/difficulty"));
                let sec = ji32(cur.pointer("/single/best/second"));
                let diff_name = match diff {
                    1 => "Normal",
                    2 => "Advancing",
                    3 => "Hard",
                    4 => "Menacing",
                    5 => "Fearless",
                    6 => "Dire",
                    _ => "Not cleared",
                };
                let stages: Vec<HoyoEndgameStage> = cur
                    .pointer("/single/challenge")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .enumerate()
                            .map(|(idx, ch)| {
                                let csec = ji32(ch.get("second"));
                                let stage_name = jstr(ch.get("name"));
                                let monster_name = jstr(ch.pointer("/monster/name"));
                                let monster_lv = ji32(ch.pointer("/monster/level"));
                                let battle_num = match idx {
                                    0 => "I",
                                    1 => "II",
                                    2 => "III",
                                    _ => "",
                                };
                                let subtitle = if !monster_name.is_empty()
                                    && !monster_name.eq_ignore_ascii_case(&stage_name)
                                {
                                    Some(monster_name)
                                } else if !battle_num.is_empty() && monster_lv > 0 {
                                    Some(format!("Battle {battle_num} · Lv. {monster_lv}"))
                                } else if monster_lv > 0 {
                                    Some(format!("Lv. {monster_lv}"))
                                } else {
                                    None
                                };
                                let avatars = ch
                                    .get("teams")
                                    .and_then(|t| t.as_array())
                                    .map(|av| {
                                        av.iter()
                                            .map(|u| HoyoMiniAvatar {
                                                id: ji64(u.get("avatar_id")),
                                                name: jstr(u.get("name")),
                                                icon_url: jstr(u.get("image")),
                                                level: ji32(u.get("level")),
                                                rarity: ji32(u.get("rarity")),
                                                element: jstr(u.get("element")),
                                                rank: jopt_i32(u.get("rank")),
                                            })
                                            .collect()
                                    })
                                    .unwrap_or_default();
                                HoyoEndgameStage {
                                    name: stage_name,
                                    rating: if csec > 0 {
                                        format!("{csec}s")
                                    } else {
                                        "Cleared".to_string()
                                    },
                                    score: None,
                                    rounds_or_time: (csec > 0).then(|| format!("{csec}s")),
                                    boss_name: subtitle,
                                    boss_icon: Some(jstr(ch.pointer("/monster/icon")))
                                        .filter(|s| !s.is_empty()),
                                    buff_name: None,
                                    sides: vec![HoyoEndgameTeamSide {
                                        label: "Squad".to_string(),
                                        score: None,
                                        avatars,
                                        buddy_icon: None,
                                    }],
                                }
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                if end_time > 0 || diff > 0 || !stages.is_empty() {
                    let sched_name = jstr(cur.pointer("/schedule/name"));
                    let subtitle = if sec > 0 && !sched_name.is_empty() {
                        format!("{sched_name} · {sec}s")
                    } else if sec > 0 {
                        format!("Best time {sec}s")
                    } else if !sched_name.is_empty() {
                        sched_name
                    } else {
                        "Boss gauntlet".to_string()
                    };
                    endgame.push(HoyoEndgameCycle {
                        id: "stygian_onslaught".to_string(),
                        name: "Stygian Onslaught".to_string(),
                        subtitle,
                        progress: diff,
                        max_progress: 6,
                        progress_label: diff_name.to_string(),
                        cleared: diff >= 5,
                        end_time,
                        total_battles: None,
                        total_score: None,
                        rank_percent: None,
                        highlights: Vec::new(),
                        stages,
                    });
                }
            }
        }
    }

    let active_days = ji32(stats.get("active_day_number"));
    let achievements = ji32(stats.get("achievement_number"));
    let avatar_num = ji32(stats.get("avatar_number")).max(roster.len() as i32);
    let max_fetter = ji32(stats.get("full_fetter_avatar_num"));
    let waypoints = ji32(stats.get("way_point_number"));
    let domains = ji32(stats.get("domain_number"));
    let spiral_str = jstr(stats.get("spiral_abyss"));
    let total_chests: i64 = chests
        .iter()
        .filter_map(|c| c.value.parse::<i64>().ok())
        .sum();

    let mut summary_stats = vec![
        HoyoStatItem { key: "active_days".into(), label: "Active days".into(), value: active_days.to_string() },
        HoyoStatItem { key: "achievements".into(), label: "Achievements".into(), value: achievements.to_string() },
        HoyoStatItem { key: "characters".into(), label: "Characters".into(), value: avatar_num.to_string() },
    ];
    if !spiral_str.is_empty() {
        summary_stats.push(HoyoStatItem { key: "abyss".into(), label: "Spiral Abyss".into(), value: spiral_str });
    }
    if max_fetter > 0 {
        summary_stats.push(HoyoStatItem { key: "friendship".into(), label: "Max friendship".into(), value: max_fetter.to_string() });
    }
    if total_chests > 0 {
        summary_stats.push(HoyoStatItem { key: "chests".into(), label: "Chests opened".into(), value: total_chests.to_string() });
    }
    if waypoints > 0 {
        summary_stats.push(HoyoStatItem { key: "waypoints".into(), label: "Waypoints".into(), value: waypoints.to_string() });
    }
    if domains > 0 {
        summary_stats.push(HoyoStatItem { key: "domains".into(), label: "Domains".into(), value: domains.to_string() });
    }

    let avatar_url = jstr(role.get("game_head_icon").or_else(|| role.get("avatar_url")));
    let nickname = {
        let n = jstr(role.get("nickname"));
        if n.is_empty() { acc.nickname.clone() } else { n }
    };
    let level = ji32(role.get("level")).max(acc.level);

    Ok(HoyoProfile {
        game: "GenshinImpact".to_string(),
        player: HoyoPlayerHeader {
            uid: acc.uid.clone(),
            nickname,
            level,
            world_level: enka.world_level,
            world_level_name: enka.world_level.map(|wl| format!("WL {wl}")),
            region: acc.region.clone(),
            region_name: acc.region_name.clone(),
            avatar_url,
            banner_url: enka.namecard_url,
            signature: enka.signature,
            friend_count: enka.friend_count,
            active_days,
            achievements,
            character_count: avatar_num,
            source: if enka.hit { "hoyolab+enka" } else { "hoyolab" }.to_string(),
        },
        summary_stats,
        showcase,
        roster,
        endgame,
        previous_endgame,
        ledger,
        tcg,
        rogue: None,
        hollow: None,
        explorations,
        oculi,
        chests,
        homes,
        bangboos: Vec::new(),
    })
}

/* ===========================
   2. HONKAI: STAR RAIL PROFILE
=========================== */

fn parse_hsr_challenge_cycle(
    id: &str,
    name: &str,
    max_stars: i32,
    resp: Result<Value, String>,
    tz_off: i64,
    roster_by_id: &HashMap<i64, &HoyoCharacter>,
    is_previous: bool,
) -> Option<HoyoEndgameCycle> {
    let val = resp.ok()?;
    let d = unwrap_hoyo_data(&val).ok()?;
    let star_num = ji32(d.get("star_num"));
    let max_floor = jstr(d.get("max_floor"));
    let battle_num = jopt_i32(d.get("battle_num"));
    let end_time = parse_hoyo_timestamp(
        d.get("end_time")
            .or_else(|| d.pointer("/groups/0/end_time")),
        tz_off,
    );
    let stages: Vec<HoyoEndgameStage> = d
        .get("all_floor_detail")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .take(4)
                .map(|fl| {
                    let raw_sname = jstr(fl.get("name"));
                    let sname = raw_sname
                        .replace(")Starward", ") · Starward")
                        .replace(")  ", ") ");
                    let fstar = ji32(fl.get("star_num"));
                    let max_fstar = fstar.max(3);
                    let round_num = jopt_i32(fl.get("round_num"));
                    let total_sc = jopt_i64(fl.get("score")).filter(|&s| s > 0);
                    let mut sides = Vec::new();
                    for (node_key, label) in [("node_1", "Node 1"), ("node_2", "Node 2")] {
                        if let Some(node) = fl.get(node_key).filter(|v| !v.is_null()) {
                            let avatars: Vec<HoyoMiniAvatar> = node
                                .get("avatars")
                                .and_then(|v| v.as_array())
                                .map(|av| {
                                    av.iter()
                                        .map(|u| {
                                            let cid = ji64(u.get("id"));
                                            let lookup = roster_by_id.get(&cid);
                                            let raw_name = jstr(u.get("name"));
                                            HoyoMiniAvatar {
                                                id: cid,
                                                name: if !raw_name.is_empty() {
                                                    raw_name
                                                } else {
                                                    lookup.map(|x| x.name.clone()).unwrap_or_default()
                                                },
                                                icon_url: jstr(u.get("icon")),
                                                level: ji32(u.get("level")),
                                                rarity: ji32(u.get("rarity")),
                                                element: jstr(u.get("element")),
                                                rank: jopt_i32(u.get("rank")),
                                            }
                                        })
                                        .collect()
                                })
                                .unwrap_or_default();
                            if !avatars.is_empty() {
                                sides.push(HoyoEndgameTeamSide {
                                    label: label.to_string(),
                                    score: jopt_i64(node.get("score")).filter(|&s| s > 0),
                                    avatars,
                                    buddy_icon: None,
                                });
                            }
                        }
                    }
                    HoyoEndgameStage {
                        name: sname,
                        rating: format!("{fstar}/{max_fstar} ★"),
                        score: total_sc,
                        rounds_or_time: round_num.filter(|&r| r > 0).map(|r| format!("{r} cycles")),
                        boss_name: None,
                        boss_icon: None,
                        buff_name: None,
                        sides,
                    }
                })
                .collect()
        })
        .unwrap_or_default();

    if is_previous && star_num == 0 && stages.is_empty() && end_time == 0 {
        return None;
    }

    Some(HoyoEndgameCycle {
        id: id.to_string(),
        name: name.to_string(),
        subtitle: if max_floor.is_empty() {
            if is_previous {
                "Previous cycle".to_string()
            } else {
                "Current cycle".to_string()
            }
        } else {
            max_floor
        },
        progress: star_num,
        max_progress: max_stars,
        progress_label: format!("{star_num}/{max_stars} ★"),
        cleared: star_num >= max_stars && max_stars > 0,
        end_time,
        total_battles: battle_num,
        total_score: None,
        rank_percent: None,
        highlights: Vec::new(),
        stages,
    })
}

fn fetch_starrail_profile(acc: &StoredHoyolabAccount, cookie: &str) -> Result<HoyoProfile, String> {
    let ck_ref = cookie;
    let uid_ref = acc.uid.as_str();
    let region_ref = acc.region.as_str();

    // Cap concurrency to 4 HoYoLAB worker threads + 1 Enka thread (5 threads instead of 13)
    let (
        (idx_res, av_res, moc_res, pf_res, as_res, peak_res, enka),
        (moc_prev_res, pf_prev_res, as_prev_res, ledger_res, su_res, du_res),
    ) = thread::scope(|s| {
        let w1 = s.spawn(move || {
            let u_idx = format!(
                "https://bbs-api-os.hoyolab.com/game_record/hkrpg/api/index?server={region_ref}&role_id={uid_ref}"
            );
            let idx = hoyolab_get(&u_idx, ck_ref);
            if is_hoyo_auth_or_captcha(&idx) {
                return (
                    idx,
                    Err("Skipped after auth/captcha error".into()),
                    Err("Skipped after auth/captcha error".into()),
                );
            }
            let u_moc_p = format!(
                "https://bbs-api-os.hoyolab.com/game_record/hkrpg/api/challenge?schedule_type=2&server={region_ref}&role_id={uid_ref}&need_all=true"
            );
            let moc_p = hoyolab_get(&u_moc_p, ck_ref);
            let u_su = format!(
                "https://bbs-api-os.hoyolab.com/game_record/hkrpg/api/rogue?server={region_ref}&role_id={uid_ref}&schedule_type=3&need_detail=true"
            );
            let su = if is_hoyo_auth_or_captcha(&moc_p) {
                Err("Skipped after auth/captcha error".into())
            } else {
                hoyolab_get(&u_su, ck_ref)
            };
            (idx, moc_p, su)
        });

        let w2 = s.spawn(move || {
            let u_av = format!(
                "https://bbs-api-os.hoyolab.com/game_record/hkrpg/api/avatar/info?server={region_ref}&role_id={uid_ref}&need_wiki=true"
            );
            let av = hoyolab_get(&u_av, ck_ref);
            if is_hoyo_auth_or_captcha(&av) {
                return (
                    av,
                    Err("Skipped after auth/captcha error".into()),
                    Err("Skipped after auth/captcha error".into()),
                );
            }
            let u_pf_p = format!(
                "https://bbs-api-os.hoyolab.com/game_record/hkrpg/api/challenge_story?schedule_type=2&server={region_ref}&role_id={uid_ref}&need_all=true"
            );
            let pf_p = hoyolab_get(&u_pf_p, ck_ref);
            let u_du = format!(
                "https://bbs-api-os.hoyolab.com/game_record/hkrpg/api/rogue_tourn?server={region_ref}&role_id={uid_ref}&need_detail=true"
            );
            let du = if is_hoyo_auth_or_captcha(&pf_p) {
                Err("Skipped after auth/captcha error".into())
            } else {
                hoyolab_get(&u_du, ck_ref)
            };
            (av, pf_p, du)
        });

        let w3 = s.spawn(move || {
            let u_moc = format!(
                "https://bbs-api-os.hoyolab.com/game_record/hkrpg/api/challenge?schedule_type=1&server={region_ref}&role_id={uid_ref}&need_all=true"
            );
            let moc = hoyolab_get(&u_moc, ck_ref);
            if is_hoyo_auth_or_captcha(&moc) {
                return (
                    moc,
                    Err("Skipped after auth/captcha error".into()),
                    Err("Skipped after auth/captcha error".into()),
                );
            }
            let u_as = format!(
                "https://bbs-api-os.hoyolab.com/game_record/hkrpg/api/challenge_boss?schedule_type=1&server={region_ref}&role_id={uid_ref}&need_all=true"
            );
            let as_r = hoyolab_get(&u_as, ck_ref);
            let u_as_p = format!(
                "https://bbs-api-os.hoyolab.com/game_record/hkrpg/api/challenge_boss?schedule_type=2&server={region_ref}&role_id={uid_ref}&need_all=true"
            );
            let as_p = if is_hoyo_auth_or_captcha(&as_r) {
                Err("Skipped after auth/captcha error".into())
            } else {
                hoyolab_get(&u_as_p, ck_ref)
            };
            (moc, as_r, as_p)
        });

        let w4 = s.spawn(move || {
            let u_pf = format!(
                "https://bbs-api-os.hoyolab.com/game_record/hkrpg/api/challenge_story?schedule_type=1&server={region_ref}&role_id={uid_ref}&need_all=true"
            );
            let pf = hoyolab_get(&u_pf, ck_ref);
            if is_hoyo_auth_or_captcha(&pf) {
                return (
                    pf,
                    Err("Skipped after auth/captcha error".into()),
                    Err("Skipped after auth/captcha error".into()),
                );
            }
            let u_peak = format!(
                "https://bbs-api-os.hoyolab.com/game_record/hkrpg/api/challenge_peak?schedule_type=3&server={region_ref}&role_id={uid_ref}"
            );
            let r = hoyolab_get(&u_peak, ck_ref);
            let peak = if r.as_ref().ok().and_then(|v| unwrap_hoyo_data(v).ok()).is_some()
                || is_hoyo_auth_or_captcha(&r)
            {
                r
            } else {
                let u_fb = format!(
                    "https://bbs-api-os.hoyolab.com/game_record/hkrpg/api/challenge_peak?schedule_type=1&server={region_ref}&role_id={uid_ref}"
                );
                hoyolab_get(&u_fb, ck_ref)
            };
            let u_ledger = format!(
                "https://sg-public-api.hoyolab.com/event/srledger/month_info?uid={uid_ref}&region={region_ref}&month=&lang=en-us"
            );
            let ledger = if is_hoyo_auth_or_captcha(&peak) {
                Err("Skipped after auth/captcha error".into())
            } else {
                hoyolab_get(&u_ledger, ck_ref)
            };
            (pf, peak, ledger)
        });

        let h_enka = s.spawn(move || fetch_enka_enrichment("StarRail", uid_ref));

        let (idx, moc_p, su) = w1.join().unwrap_or_else(|_| {
            (
                Err("Index failed".into()),
                Err("MoC prev failed".into()),
                Err("SU failed".into()),
            )
        });
        let (av, pf_p, du) = w2.join().unwrap_or_else(|_| {
            (
                Err("Avatar info failed".into()),
                Err("PF prev failed".into()),
                Err("DU failed".into()),
            )
        });
        let (moc, as_r, as_p) = w3.join().unwrap_or_else(|_| {
            (
                Err("MoC failed".into()),
                Err("AS failed".into()),
                Err("AS prev failed".into()),
            )
        });
        let (pf, peak, ledger) = w4.join().unwrap_or_else(|_| {
            (
                Err("PF failed".into()),
                Err("Peak failed".into()),
                Err("Ledger failed".into()),
            )
        });
        let enka = h_enka.join().unwrap_or_default();

        ((idx, av, moc, pf, as_r, peak, enka), (moc_p, pf_p, as_p, ledger, su, du))
    });

    let idx_val = idx_res?;
    let idx = unwrap_hoyo_data(&idx_val)?;
    let stats = idx.get("stats").unwrap_or(&Value::Null);

    let index_chosen: HashSet<i64> = idx
        .get("avatar_list")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter(|a| a.get("is_chosen").and_then(|b| b.as_bool()).unwrap_or(false))
                .map(|a| ji64(a.get("id")))
                .collect()
        })
        .unwrap_or_default();
    let support_set: HashSet<i64> = enka.support_ids.iter().copied().collect();
    let showcase_set: HashSet<i64> = enka.showcase_ids.iter().copied().collect();

    let mut roster: Vec<HoyoCharacter> = Vec::new();
    if let Ok(av_val) = av_res {
        if let Ok(d) = unwrap_hoyo_data(&av_val) {
            let prop_map = d.get("property_info").and_then(|v| v.as_object());
            if let Some(arr) = d.get("avatar_list").and_then(|v| v.as_array()) {
                for a in arr {
                    let id = ji64(a.get("id"));
                    let name = jstr(a.get("name"));
                    if id == 0 || name.is_empty() {
                        continue;
                    }
                    let rarity = ji32(a.get("rarity"));
                    let path_name = hsr_path_name(ji64(a.get("base_type")));
                    let is_chosen_flag = a.get("is_chosen").and_then(|b| b.as_bool()).unwrap_or(false);
                    let is_support = support_set.contains(&id)
                        || (support_set.is_empty() && (is_chosen_flag || index_chosen.contains(&id)));
                    let is_featured = showcase_set.contains(&id) || is_support;

                    let weapon = a.get("equip").filter(|v| !v.is_null()).map(|eq| HoyoWeapon {
                        id: ji64(eq.get("id")),
                        name: jstr(eq.get("name")),
                        rarity: ji32(eq.get("rarity")),
                        rarity_label: format!("{}★", ji32(eq.get("rarity"))),
                        level: ji32(eq.get("level")),
                        refinement: ji32(eq.get("rank")).max(1),
                        icon_url: jstr(eq.get("icon")),
                        type_name: path_name.clone(),
                        main_stat: None,
                        sub_stat: None,
                        passive_name: None,
                        passive_desc: {
                            let desc = strip_rich_tags(&jstr(eq.get("desc")));
                            if desc.is_empty() { None } else { Some(desc) }
                        },
                    });

                    let mut gear: Vec<HoyoGearPiece> = Vec::new();
                    for (field, cat) in [("relics", "relic"), ("ornaments", "ornament")] {
                        if let Some(rarr) = a.get(field).and_then(|v| v.as_array()) {
                            for r in rarr {
                                let pos = ji32(r.get("pos"));
                                let slot_name = match pos {
                                    1 => "Head",
                                    2 => "Hands",
                                    3 => "Body",
                                    4 => "Feet",
                                    5 => "Planar Sphere",
                                    6 => "Link Rope",
                                    _ => "Relic",
                                }
                                .to_string();
                                let rname = jstr(r.get("name"));
                                let main_stat = r.get("main_property").and_then(|p| {
                                    let val = jstr(p.get("value"));
                                    if val.is_empty() {
                                        None
                                    } else {
                                        Some(HoyoStatPair {
                                            name: hsr_prop_name(ji64(p.get("property_type")), prop_map),
                                            value: val,
                                            rolls: None,
                                        })
                                    }
                                });
                                let sub_stats = r
                                    .get("properties")
                                    .and_then(|v| v.as_array())
                                    .map(|subs| {
                                        subs.iter()
                                            .filter_map(|p| {
                                                let val = jstr(p.get("value"));
                                                if val.is_empty() {
                                                    return None;
                                                }
                                                Some(HoyoStatPair {
                                                    name: hsr_prop_name(
                                                        ji64(p.get("property_type")),
                                                        prop_map,
                                                    ),
                                                    value: val,
                                                    rolls: jopt_i64(p.get("times"))
                                                        .filter(|&t| t > 0),
                                                })
                                            })
                                            .collect()
                                    })
                                    .unwrap_or_default();
                                gear.push(HoyoGearPiece {
                                    slot: pos,
                                    slot_name,
                                    category: cat.to_string(),
                                    name: rname,
                                    set_name: String::new(),
                                    rarity: ji32(r.get("rarity")),
                                    level: ji32(r.get("level")),
                                    icon_url: jstr(r.get("icon")),
                                    main_stat,
                                    sub_stats,
                                });
                            }
                        }
                    }

                    let combat_stats: Vec<HoyoCombatStat> = a
                        .get("properties")
                        .and_then(|v| v.as_array())
                        .map(|arr| {
                            arr.iter()
                                .filter_map(|p| {
                                    let pt = ji64(p.get("property_type"));
                                    let total = jstr(p.get("final"));
                                    if total.is_empty() || total == "0" || total == "0.0%" {
                                        return None;
                                    }
                                    Some(HoyoCombatStat {
                                        name: hsr_prop_name(pt, prop_map),
                                        base: jstr(p.get("base")),
                                        bonus: jstr(p.get("add")),
                                        total,
                                        icon_url: prop_map
                                            .and_then(|m| m.get(&pt.to_string()))
                                            .map(|v| jstr(v.get("icon")))
                                            .unwrap_or_default(),
                                    })
                                })
                                .collect()
                        })
                        .unwrap_or_default();

                    let skills: Vec<HoyoSkillEntry> = a
                        .get("skills")
                        .and_then(|v| v.as_array())
                        .map(|arr| {
                            arr.iter()
                                .filter(|s| {
                                    let pt = ji64(s.get("point_type"));
                                    pt == 2 || pt == 5
                                })
                                .enumerate()
                                .map(|(si, s)| {
                                    let lv = ji32(s.get("level"));
                                    let kind = jstr(s.get("remake"));
                                    let max_lv = if kind.contains("Basic") { 6 } else { 10 };
                                    let sname = {
                                        let n = jstr(
                                            s.pointer("/skill_stages/0/name")
                                                .or_else(|| s.get("name")),
                                        );
                                        if !n.is_empty() {
                                            n
                                        } else {
                                            format!("{}-{}", if kind.is_empty() { "Trace" } else { &kind }, si + 1)
                                        }
                                    };
                                    HoyoSkillEntry {
                                        name: sname,
                                        kind: if kind.is_empty() { "Trace".into() } else { kind },
                                        level: lv,
                                        max_level: Some(max_lv),
                                        display_level: format!("Lv. {lv}"),
                                        icon_url: jstr(s.get("item_url")),
                                    }
                                })
                                .collect()
                        })
                        .unwrap_or_default();

                    let ranks: Vec<HoyoRankNode> = a
                        .get("ranks")
                        .and_then(|v| v.as_array())
                        .map(|arr| {
                            arr.iter()
                                .map(|r| HoyoRankNode {
                                    pos: ji32(r.get("pos")),
                                    name: jstr(r.get("name")),
                                    desc: strip_rich_tags(&jstr(r.get("desc"))),
                                    icon_url: jstr(r.get("icon")),
                                    unlocked: r
                                        .get("is_unlocked")
                                        .and_then(|b| b.as_bool())
                                        .unwrap_or(false),
                                })
                                .collect()
                        })
                        .unwrap_or_default();

                    let icon_url = jstr(a.get("icon"));
                    let portrait_url = {
                        let fig = jstr(a.get("figure_path"));
                        if !fig.is_empty() {
                            fig
                        } else {
                            let p = jstr(a.get("image"));
                            if p.is_empty() { icon_url.clone() } else { p }
                        }
                    };
                    let raw_el = jstr(a.get("element"));
                    let element = match raw_el.to_ascii_lowercase().as_str() {
                        "physical" => "Physical".to_string(),
                        "fire" => "Fire".to_string(),
                        "ice" => "Ice".to_string(),
                        "lightning" | "thunder" => "Lightning".to_string(),
                        "wind" => "Wind".to_string(),
                        "quantum" => "Quantum".to_string(),
                        "imaginary" => "Imaginary".to_string(),
                        _ => raw_el,
                    };

                    roster.push(HoyoCharacter {
                        id,
                        short_name: name.clone(),
                        name,
                        rarity,
                        rarity_label: format!("{rarity}★"),
                        level: ji32(a.get("level")),
                        element,
                        sub_element: None,
                        role: path_name,
                        faction: None,
                        rank: ji32(a.get("rank")),
                        friendship: None,
                        is_featured,
                        is_support,
                        icon_url,
                        portrait_url,
                        detail_loaded: true,
                        weapon,
                        gear,
                        set_bonuses: Vec::new(),
                        stats: combat_stats,
                        skills,
                        ranks,
                    });
                }
            }
        }
    }

    // Order showcase: support units first, then Enka showcase, then top 8
    let mut showcase: Vec<HoyoCharacter> = Vec::new();
    for c in &roster {
        if c.is_support && showcase.len() < 3 {
            showcase.push(c.clone());
        }
    }
    for &id in &enka.showcase_ids {
        if !showcase.iter().any(|s| s.id == id) && showcase.len() < 8 {
            if let Some(c) = roster.iter().find(|r| r.id == id) {
                showcase.push(c.clone());
            }
        }
    }
    if showcase.is_empty() {
        showcase = roster.iter().take(8).cloned().collect();
    }

    let tz_off = region_utc_offset(&acc.region);
    let roster_by_id: HashMap<i64, &HoyoCharacter> = roster.iter().map(|c| (c.id, c)).collect();

    let mut endgame = Vec::new();
    let mut previous_endgame = Vec::new();
    if let Some(c) = parse_hsr_challenge_cycle("moc", "Memory of Chaos", 36, moc_res, tz_off, &roster_by_id, false) {
        endgame.push(c);
    }
    if let Some(c) = parse_hsr_challenge_cycle("pure_fiction", "Pure Fiction", 12, pf_res, tz_off, &roster_by_id, false) {
        endgame.push(c);
    }
    if let Some(c) = parse_hsr_challenge_cycle("apocalyptic_shadow", "Apocalyptic Shadow", 12, as_res, tz_off, &roster_by_id, false)
    {
        endgame.push(c);
    }
    if let Some(c) = parse_hsr_challenge_cycle("moc", "Memory of Chaos", 36, moc_prev_res, tz_off, &roster_by_id, true) {
        previous_endgame.push(c);
    }
    if let Some(c) = parse_hsr_challenge_cycle("pure_fiction", "Pure Fiction", 12, pf_prev_res, tz_off, &roster_by_id, true) {
        previous_endgame.push(c);
    }
    if let Some(c) = parse_hsr_challenge_cycle("apocalyptic_shadow", "Apocalyptic Shadow", 12, as_prev_res, tz_off, &roster_by_id, true)
    {
        previous_endgame.push(c);
    }
    let ledger = parse_hsr_ledger(ledger_res);
    let rogue = parse_hsr_rogue(su_res, du_res);
    if let Ok(pk_val) = peak_res {
        if let Ok(d) = unwrap_hoyo_data(&pk_val) {
            if let Some(rec) = d
                .get("challenge_peak_records")
                .and_then(|v| v.as_array())
                .and_then(|a| a.first())
            {
                let gname = jstr(rec.pointer("/group/name_mi18n"));
                let end_time = parse_hoyo_timestamp(
                    rec.pointer("/group/end_time")
                        .or_else(|| rec.pointer("/group/end_date_time")),
                    tz_off,
                );
                let mut stages = Vec::new();
                let mut total_stars = 0;
                if let Some(mobs) = rec.get("mob_records").and_then(|v| v.as_array()) {
                    for m in mobs {
                        let st = ji32(m.get("star_num"));
                        total_stars += st;
                        let avatars = m
                            .get("avatars")
                            .and_then(|a| a.as_array())
                            .map(|av| {
                                av.iter()
                                    .map(|u| {
                                        let cid = ji64(u.get("id"));
                                        let raw_name = jstr(u.get("name"));
                                        HoyoMiniAvatar {
                                            id: cid,
                                            name: if !raw_name.is_empty() {
                                                raw_name
                                            } else {
                                                roster_by_id
                                                    .get(&cid)
                                                    .map(|x| x.name.clone())
                                                    .unwrap_or_default()
                                            },
                                            icon_url: jstr(u.get("icon")),
                                            level: ji32(u.get("level")),
                                            rarity: ji32(u.get("rarity")),
                                            element: jstr(u.get("element")),
                                            rank: jopt_i32(u.get("rank")),
                                        }
                                    })
                                    .collect()
                            })
                            .unwrap_or_default();
                        stages.push(HoyoEndgameStage {
                            name: jstr(m.get("name")),
                            rating: format!("{st}/3 ★"),
                            score: None,
                            rounds_or_time: jopt_i32(m.get("round_num"))
                                .filter(|&r| r > 0)
                                .map(|r| format!("{r} cycles")),
                            boss_name: None,
                            boss_icon: None,
                            buff_name: None,
                            sides: vec![HoyoEndgameTeamSide {
                                label: "Team".into(),
                                score: None,
                                avatars,
                                buddy_icon: None,
                            }],
                        });
                    }
                }
                if let Some(boss) = rec.get("boss_record").filter(|v| !v.is_null()) {
                    let st = ji32(boss.get("star_num"));
                    total_stars += st;
                    let avatars: Vec<HoyoMiniAvatar> = boss
                        .get("avatars")
                        .and_then(|a| a.as_array())
                        .map(|av| {
                            av.iter()
                                .map(|u| {
                                    let cid = ji64(u.get("id"));
                                    let raw_name = jstr(u.get("name"));
                                    HoyoMiniAvatar {
                                        id: cid,
                                        name: if !raw_name.is_empty() {
                                            raw_name
                                        } else {
                                            roster_by_id
                                                .get(&cid)
                                                .map(|x| x.name.clone())
                                                .unwrap_or_default()
                                        },
                                        icon_url: jstr(u.get("icon")),
                                        level: ji32(u.get("level")),
                                        rarity: ji32(u.get("rarity")),
                                        element: jstr(u.get("element")),
                                        rank: jopt_i32(u.get("rank")),
                                    }
                                })
                                .collect()
                        })
                        .unwrap_or_default();
                    let bname = jstr(boss.get("name"));
                    if !bname.is_empty() || !avatars.is_empty() {
                        stages.push(HoyoEndgameStage {
                            name: if bname.is_empty() { "King in Check".into() } else { bname },
                            rating: format!("{st}/3 ★"),
                            score: None,
                            rounds_or_time: jopt_i32(boss.get("round_num"))
                                .filter(|&r| r > 0)
                                .map(|r| format!("{r} cycles")),
                            boss_name: None,
                            boss_icon: None,
                            buff_name: None,
                            sides: vec![HoyoEndgameTeamSide {
                                label: "Boss Team".into(),
                                score: None,
                                avatars,
                                buddy_icon: None,
                            }],
                        });
                    }
                }
                if !stages.is_empty() || total_stars > 0 {
                    let max_p = (stages.len() as i32 * 3).max(9);
                    endgame.push(HoyoEndgameCycle {
                        id: "anomaly_arbitration".to_string(),
                        name: "Anomaly Arbitration".to_string(),
                        subtitle: if gname.is_empty() { "Peak challenge".into() } else { gname },
                        progress: total_stars,
                        max_progress: max_p,
                        progress_label: format!("{total_stars}/{max_p} ★"),
                        cleared: total_stars >= max_p && max_p > 0,
                        end_time,
                        total_battles: None,
                        total_score: None,
                        rank_percent: None,
                        highlights: Vec::new(),
                        stages,
                    });
                }
            }
        }
    }

    let active_days = ji32(stats.get("active_days"));
    let achievements = ji32(stats.get("achievement_num"));
    let avatar_num = ji32(stats.get("avatar_num")).max(roster.len() as i32);
    let chest_num = ji32(stats.get("chest_num"));
    let abyss_proc = jstr(stats.get("abyss_process"));
    let dream_paster = ji32(stats.get("dream_paster_num"));

    let mut summary_stats = vec![
        HoyoStatItem { key: "active_days".into(), label: "Active days".into(), value: active_days.to_string() },
        HoyoStatItem { key: "achievements".into(), label: "Achievements".into(), value: achievements.to_string() },
        HoyoStatItem { key: "characters".into(), label: "Characters".into(), value: avatar_num.to_string() },
    ];
    if chest_num > 0 {
        summary_stats.push(HoyoStatItem { key: "chests".into(), label: "Treasures".into(), value: chest_num.to_string() });
    }
    if !abyss_proc.is_empty() {
        summary_stats.push(HoyoStatItem { key: "fh".into(), label: "Forgotten Hall".into(), value: abyss_proc });
    }
    if dream_paster > 0 {
        summary_stats.push(HoyoStatItem { key: "stickers".into(), label: "Dreamscape Pass".into(), value: dream_paster.to_string() });
    }

    Ok(HoyoProfile {
        game: "StarRail".to_string(),
        player: HoyoPlayerHeader {
            uid: acc.uid.clone(),
            nickname: acc.nickname.clone(),
            level: acc.level,
            world_level: enka.world_level,
            world_level_name: enka.world_level.map(|eq| format!("EQ {eq}")),
            region: acc.region.clone(),
            region_name: acc.region_name.clone(),
            avatar_url: jstr(idx.get("cur_head_icon_url")),
            banner_url: jstr(idx.get("phone_background_image_url")),
            signature: enka.signature,
            friend_count: enka.friend_count,
            active_days,
            achievements,
            character_count: avatar_num,
            source: if enka.hit { "hoyolab+enka" } else { "hoyolab" }.to_string(),
        },
        summary_stats,
        showcase,
        roster,
        endgame,
        previous_endgame,
        ledger,
        tcg: None,
        rogue,
        hollow: None,
        explorations: Vec::new(),
        oculi: Vec::new(),
        chests: Vec::new(),
        homes: Vec::new(),
        bangboos: Vec::new(),
    })
}

/* ===========================
   3. ZENLESS ZONE ZERO PROFILE
=========================== */

fn zzz_vertical_painting_url(icon_url: &str, api_vert: Option<&Value>, id: i64) -> String {
    // HoYoLAB's `role_square_url` reflects the agent's equipped skin (e.g.
    // `.../role_square_avatar/role_square_avatar_1191_3111911.png`), whereas
    // `role_vertical_painting_url` always points to the default outfit. Swapping
    // the path prefix preserves the equipped skin in full vertical painting art.
    if icon_url.contains("/role_square_avatar/role_square_avatar_") {
        return icon_url.replace(
            "/role_square_avatar/role_square_avatar_",
            "/role_vertical_painting/role_vertical_painting_",
        );
    }
    let p = jstr(api_vert);
    if !p.is_empty() {
        return p;
    }
    if id > 0 {
        return format!(
            "https://act-webstatic.hoyoverse.com/game_record/zzzv2/role_vertical_painting/role_vertical_painting_{id}.png"
        );
    }
    icon_url.to_string()
}

fn parse_zzz_detailed_agent(a: &Value, is_featured: bool) -> Option<HoyoCharacter> {
    let id = ji64(a.get("id"));
    let name = {
        let f = jstr(a.get("full_name_mi18n"));
        if !f.is_empty() { f } else { jstr(a.get("name_mi18n")) }
    };
    let short_name = {
        let s = jstr(a.get("name_mi18n"));
        if !s.is_empty() { s } else { name.clone() }
    };
    if id == 0 || name.is_empty() {
        return None;
    }
    let rarity_label = jstr(a.get("rarity"));
    let rarity = if rarity_label.eq_ignore_ascii_case("S") { 5 } else { 4 };
    let (element, sub_element) = zzz_element_name(ji64(a.get("element_type")), ji64(a.get("sub_element_type")));
    let role = zzz_profession_name(ji64(a.get("avatar_profession")));
    let faction = {
        let f = jstr(a.get("camp_name_mi18n"));
        if f.is_empty() { None } else { Some(f) }
    };

    let weapon = a.get("weapon").filter(|v| !v.is_null()).map(|w| {
        let main_stat = w
            .get("main_properties")
            .and_then(|v| v.as_array())
            .and_then(|arr| arr.first())
            .map(|p| HoyoStatPair {
                name: jstr(p.get("property_name")),
                value: jstr(p.get("base")),
                rolls: None,
            });
        let sub_stat = w
            .get("properties")
            .and_then(|v| v.as_array())
            .and_then(|arr| arr.first())
            .map(|p| HoyoStatPair {
                name: jstr(p.get("property_name")),
                value: jstr(p.get("base")),
                rolls: None,
            });
        let wr = jstr(w.get("rarity"));
        HoyoWeapon {
            id: ji64(w.get("id")),
            name: jstr(w.get("name")),
            rarity: if wr.eq_ignore_ascii_case("S") { 5 } else if wr.eq_ignore_ascii_case("A") { 4 } else { 3 },
            rarity_label: if wr.is_empty() { "W-Engine".into() } else { wr },
            level: ji32(w.get("level")),
            refinement: ji32(w.get("star")).max(1),
            icon_url: jstr(w.get("icon")),
            type_name: zzz_profession_name(ji64(w.get("profession"))),
            main_stat,
            sub_stat,
            passive_name: {
                let t = jstr(w.get("talent_title"));
                if t.is_empty() { None } else { Some(t) }
            },
            passive_desc: {
                let c = strip_rich_tags(&jstr(w.get("talent_content")));
                if c.is_empty() { None } else { Some(c) }
            },
        }
    });

    let mut set_map: HashMap<String, (i32, String)> = HashMap::new();
    let gear: Vec<HoyoGearPiece> = a
        .get("equip")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .map(|eq| {
                    let slot = ji32(eq.get("equipment_type"));
                    let set_name = jstr(eq.pointer("/equip_suit/name"));
                    let own = ji32(eq.pointer("/equip_suit/own"));
                    let desc = strip_rich_tags(&jstr(eq.pointer("/equip_suit/desc1")));
                    if !set_name.is_empty() {
                        set_map
                            .entry(set_name.clone())
                            .and_modify(|e| {
                                if own > e.0 {
                                    e.0 = own;
                                }
                            })
                            .or_insert((own.max(1), desc));
                    }
                    let main_stat = eq
                        .get("main_properties")
                        .and_then(|v| v.as_array())
                        .and_then(|a| a.first())
                        .map(|p| HoyoStatPair {
                            name: jstr(p.get("property_name")),
                            value: jstr(p.get("base")),
                            rolls: None,
                        });
                    let sub_stats = eq
                        .get("properties")
                        .and_then(|v| v.as_array())
                        .map(|subs| {
                            subs.iter()
                                .filter_map(|p| {
                                    let n = jstr(p.get("property_name"));
                                    let v = jstr(p.get("base"));
                                    if n.is_empty() || v.is_empty() {
                                        return None;
                                    }
                                    Some(HoyoStatPair {
                                        name: n,
                                        value: v,
                                        rolls: jopt_i64(p.get("add")).filter(|&t| t > 0),
                                    })
                                })
                                .collect()
                        })
                        .unwrap_or_default();
                    let er = jstr(eq.get("rarity"));
                    HoyoGearPiece {
                        slot,
                        slot_name: format!("Disc [{slot}]"),
                        category: "disc".to_string(),
                        name: jstr(eq.get("name")),
                        set_name,
                        rarity: if er.eq_ignore_ascii_case("S") { 5 } else { 4 },
                        level: ji32(eq.get("level")),
                        icon_url: jstr(eq.get("icon")),
                        main_stat,
                        sub_stats,
                    }
                })
                .collect()
        })
        .unwrap_or_default();

    let mut set_bonuses: Vec<HoyoSetBonus> = set_map
        .into_iter()
        .filter(|(_, (cnt, _))| *cnt >= 2)
        .map(|(name, (count, desc))| HoyoSetBonus { name, count, desc })
        .collect();
    set_bonuses.sort_by(|a, b| b.count.cmp(&a.count));

    let stats: Vec<HoyoCombatStat> = a
        .get("properties")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|p| {
                    let name = jstr(p.get("property_name"));
                    let total = jstr(p.get("final"));
                    if name.is_empty() || total.is_empty() || total == "0" || total == "0%" {
                        return None;
                    }
                    Some(HoyoCombatStat {
                        name,
                        base: jstr(p.get("base")),
                        bonus: jstr(p.get("add")),
                        total,
                        icon_url: String::new(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let skills: Vec<HoyoSkillEntry> = a
        .get("skills")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .map(|s| {
                    let st = ji64(s.get("skill_type"));
                    let lv = ji32(s.get("level"));
                    let title = jstr(s.pointer("/items/0/title"));
                    let is_core = st == 5 || title.to_lowercase().contains("core");
                    let kind = if is_core {
                        "Core".to_string()
                    } else {
                        match st {
                            0 => "Basic",
                            1 => "Special",
                            2 => "Dodge",
                            3 => "Chain",
                            6 => "Assist",
                            _ => "Skill",
                        }
                        .to_string()
                    };
                    // HoYoLAB ZZZ returns Core Skill level as 1..=7 (1=unlocked, 2=A..7=F)
                    let norm_lv = if is_core {
                        if lv > 0 { (lv - 1).clamp(0, 6) } else { 0 }
                    } else {
                        lv
                    };
                    HoyoSkillEntry {
                        name: if title.is_empty() { kind.clone() } else { title },
                        kind,
                        level: norm_lv,
                        max_level: Some(if is_core { 6 } else { 12 }),
                        display_level: if is_core {
                            zzz_core_letter(norm_lv)
                        } else {
                            format!("Lv. {norm_lv}")
                        },
                        icon_url: String::new(),
                    }
                })
                .collect()
        })
        .unwrap_or_default();

    let ranks: Vec<HoyoRankNode> = a
        .get("ranks")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .map(|r| HoyoRankNode {
                    pos: ji32(r.get("pos")),
                    name: jstr(r.get("name")),
                    desc: strip_rich_tags(&jstr(r.get("desc"))),
                    icon_url: String::new(),
                    unlocked: r
                        .get("is_unlocked")
                        .and_then(|b| b.as_bool())
                        .unwrap_or(false),
                })
                .collect()
        })
        .unwrap_or_default();

    let icon_url = jstr(a.get("role_square_url"));
    let portrait_url = zzz_vertical_painting_url(
        &icon_url,
        a.get("role_vertical_painting_url")
            .or_else(|| a.get("role_vertical_url")),
        id,
    );

    Some(HoyoCharacter {
        id,
        name,
        short_name,
        rarity,
        rarity_label: if rarity_label.is_empty() { "S".into() } else { rarity_label },
        level: ji32(a.get("level")),
        element,
        sub_element,
        role,
        faction,
        rank: ji32(a.get("rank")),
        friendship: None,
        is_featured,
        is_support: false,
        icon_url,
        portrait_url,
        detail_loaded: true,
        weapon,
        gear,
        set_bonuses,
        stats,
        skills,
        ranks,
    })
}

fn fetch_zzz_profile(acc: &StoredHoyolabAccount, cookie: &str) -> Result<HoyoProfile, String> {
    let region = acc.region.as_str();
    let uid = acc.uid.as_str();
    let ck = cookie;

    // Cap concurrency to 4 HoYoLAB worker threads + 1 Enka thread (5 threads total)
    let (
        (idx_res, basic_res, shiyu_res, da_res, enka),
        (shiyu_prev_res, da_prev_res, ledger_res, hollow_res),
    ) = thread::scope(|s| {
        let w1 = s.spawn(move || {
            let u_idx = format!(
                "https://sg-public-api.hoyolab.com/event/game_record_zzz/api/zzz/index?server={region}&role_id={uid}"
            );
            let idx = hoyolab_get(&u_idx, ck);
            let u_hollow = format!(
                "https://sg-public-api.hoyolab.com/event/game_record_zzz/api/zzz/abyss_abstract?server={region}&role_id={uid}"
            );
            let hollow = if is_hoyo_auth_or_captcha(&idx) {
                Err("Skipped after auth/captcha error".into())
            } else {
                hoyolab_get(&u_hollow, ck)
            };
            (idx, hollow)
        });

        let w2 = s.spawn(move || {
            let u_basic = format!(
                "https://sg-public-api.hoyolab.com/event/game_record_zzz/api/zzz/avatar/basic?server={region}&role_id={uid}"
            );
            let basic = hoyolab_get(&u_basic, ck);
            let u_ledger = format!(
                "https://sg-public-api.hoyolab.com/event/nap_ledger/month_info?uid={uid}&region={region}&month=&lang=en-us"
            );
            let ledger = if is_hoyo_auth_or_captcha(&basic) {
                Err("Skipped after auth/captcha error".into())
            } else {
                hoyolab_get(&u_ledger, ck)
            };
            (basic, ledger)
        });

        let w3 = s.spawn(move || {
            let u_shiyu = format!(
                "https://sg-public-api.hoyolab.com/event/game_record_zzz/api/zzz/hadal_info_v2?schedule_type=1&server={region}&role_id={uid}"
            );
            let r = hoyolab_get(&u_shiyu, ck);
            let shiyu = if r.as_ref().ok().and_then(|v| unwrap_hoyo_data(v).ok()).is_some()
                || is_hoyo_auth_or_captcha(&r)
            {
                r
            } else {
                let u_fb = format!(
                    "https://sg-public-api.hoyolab.com/event/game_record_zzz/api/zzz/challenge?schedule_type=1&server={region}&role_id={uid}"
                );
                hoyolab_get(&u_fb, ck)
            };

            let shiyu_prev = if is_hoyo_auth_or_captcha(&shiyu) {
                Err("Skipped after auth/captcha error".into())
            } else {
                let u_shiyu_p = format!(
                    "https://sg-public-api.hoyolab.com/event/game_record_zzz/api/zzz/hadal_info_v2?schedule_type=2&server={region}&role_id={uid}"
                );
                let rp = hoyolab_get(&u_shiyu_p, ck);
                if rp.as_ref().ok().and_then(|v| unwrap_hoyo_data(v).ok()).is_some()
                    || is_hoyo_auth_or_captcha(&rp)
                {
                    rp
                } else {
                    let u_fb = format!(
                        "https://sg-public-api.hoyolab.com/event/game_record_zzz/api/zzz/challenge?schedule_type=2&server={region}&role_id={uid}"
                    );
                    hoyolab_get(&u_fb, ck)
                }
            };
            (shiyu, shiyu_prev)
        });

        let w4 = s.spawn(move || {
            let u_da = format!(
                "https://sg-public-api.hoyolab.com/event/game_record_zzz/api/zzz/mem_detail?schedule_type=1&uid={uid}&region={region}"
            );
            let da = hoyolab_get(&u_da, ck);
            let u_da_p = format!(
                "https://sg-public-api.hoyolab.com/event/game_record_zzz/api/zzz/mem_detail?schedule_type=2&uid={uid}&region={region}"
            );
            let da_p = if is_hoyo_auth_or_captcha(&da) {
                Err("Skipped after auth/captcha error".into())
            } else {
                hoyolab_get(&u_da_p, ck)
            };
            (da, da_p)
        });

        let h_enka = s.spawn(move || fetch_enka_enrichment("ZenlessZoneZero", uid));

        let (idx, hollow) = w1
            .join()
            .unwrap_or_else(|_| (Err("Index failed".into()), Err("Hollow failed".into())));
        let (basic, ledger) = w2
            .join()
            .unwrap_or_else(|_| (Err("Basic failed".into()), Err("Ledger failed".into())));
        let (shiyu, shiyu_prev) = w3
            .join()
            .unwrap_or_else(|_| (Err("Shiyu failed".into()), Err("Shiyu prev failed".into())));
        let (da, da_prev) = w4
            .join()
            .unwrap_or_else(|_| (Err("DA failed".into()), Err("DA prev failed".into())));
        let enka = h_enka.join().unwrap_or_default();

        ((idx, basic, shiyu, da, enka), (shiyu_prev, da_prev, ledger, hollow))
    });

    let idx_val = idx_res?;
    let idx = unwrap_hoyo_data(&idx_val)?;
    let stats = idx.get("stats").unwrap_or(&Value::Null);

    let enka_set: HashSet<i64> = enka.showcase_ids.iter().copied().collect();
    let basic_arr: &[Value] = basic_res
        .as_ref()
        .ok()
        .and_then(|v| unwrap_hoyo_data(v).ok())
        .and_then(|d| d.get("avatar_list").and_then(|a| a.as_array()).map(Vec::as_slice))
        .unwrap_or_else(|| {
            idx.get("avatar_list")
                .and_then(|a| a.as_array())
                .map(Vec::as_slice)
                .unwrap_or(&[])
        });

    let mut roster: Vec<HoyoCharacter> = basic_arr
        .iter()
        .filter_map(|a| {
            let id = ji64(a.get("id"));
            let name = {
                let f = jstr(a.get("full_name_mi18n"));
                if !f.is_empty() { f } else { jstr(a.get("name_mi18n")) }
            };
            let short_name = {
                let s = jstr(a.get("name_mi18n"));
                if !s.is_empty() { s } else { name.clone() }
            };
            if id == 0 || name.is_empty() {
                return None;
            }
            let rlabel = jstr(a.get("rarity"));
            let rarity = if rlabel.eq_ignore_ascii_case("S") { 5 } else { 4 };
            let (element, sub_element) =
                zzz_element_name(ji64(a.get("element_type")), ji64(a.get("sub_element_type")));
            let role = zzz_profession_name(ji64(a.get("avatar_profession")));
            let faction = {
                let f = jstr(a.get("camp_name_mi18n"));
                if f.is_empty() { None } else { Some(f) }
            };
            let is_chosen = a.get("is_chosen").and_then(|b| b.as_bool()).unwrap_or(false);
            let icon_url = jstr(a.get("role_square_url"));
            let portrait_url = zzz_vertical_painting_url(
                &icon_url,
                a.get("role_vertical_painting_url"),
                id,
            );
            Some(HoyoCharacter {
                id,
                name,
                short_name,
                rarity,
                rarity_label: if rlabel.is_empty() { "S".into() } else { rlabel },
                level: ji32(a.get("level")),
                element,
                sub_element,
                role,
                faction,
                rank: ji32(a.get("rank")),
                friendship: None,
                is_featured: enka_set.contains(&id) || is_chosen,
                is_support: false,
                portrait_url,
                icon_url,
                detail_loaded: false,
                weapon: None,
                gear: Vec::new(),
                set_bonuses: Vec::new(),
                stats: Vec::new(),
                skills: Vec::new(),
                ranks: Vec::new(),
            })
        })
        .collect();

    // Pre-fetch detailed builds for up to 9 featured/top agents in parallel chunks of 3
    let mut detail_ids: Vec<i64> = Vec::new();
    for &id in &enka.showcase_ids {
        if !detail_ids.contains(&id) && detail_ids.len() < 9 {
            detail_ids.push(id);
        }
    }
    for c in &roster {
        if c.is_featured && !detail_ids.contains(&c.id) && detail_ids.len() < 9 {
            detail_ids.push(c.id);
        }
    }
    for c in &roster {
        if !detail_ids.contains(&c.id) && detail_ids.len() < 9 {
            detail_ids.push(c.id);
        }
    }

    if !detail_ids.is_empty() {
        let chunks: Vec<Vec<i64>> = detail_ids.chunks(3).map(|c| c.to_vec()).collect();
        let detailed_list: Vec<HoyoCharacter> = thread::scope(|s| {
            let handles: Vec<_> = chunks
                .into_iter()
                .map(|chunk| {
                    let r_ref = region;
                    let u_ref = uid;
                    let c_ref = ck;
                    let es_ref = &enka_set;
                    s.spawn(move || {
                        let qs: String = chunk
                            .iter()
                            .map(|id| format!("&id_list[]={id}"))
                            .collect();
                        let url = format!(
                            "https://sg-public-api.hoyolab.com/event/game_record_zzz/api/zzz/avatar/info?server={r_ref}&role_id={u_ref}{qs}&need_wiki=true"
                        );
                        let mut out = Vec::new();
                        if let Ok(resp) = hoyolab_get(&url, c_ref) {
                            if let Ok(d) = unwrap_hoyo_data(&resp) {
                                if let Some(arr) = d.get("avatar_list").and_then(|v| v.as_array()) {
                                    for item in arr {
                                        let cid = ji64(item.get("id"));
                                        if let Some(ch) =
                                            parse_zzz_detailed_agent(item, es_ref.contains(&cid))
                                        {
                                            out.push(ch);
                                        }
                                    }
                                }
                            }
                        }
                        out
                    })
                })
                .collect();
            let mut merged = Vec::new();
            for h in handles {
                if let Ok(list) = h.join() {
                    merged.extend(list);
                }
            }
            merged
        });

        let mut map: HashMap<i64, HoyoCharacter> = detailed_list.into_iter().map(|c| (c.id, c)).collect();
        for c in &mut roster {
            if let Some(mut full) = map.remove(&c.id) {
                full.is_featured = c.is_featured || full.is_featured;
                *c = full;
            }
        }
    }

    // Showcase: Enka showcase -> featured -> top 6
    let mut showcase: Vec<HoyoCharacter> = Vec::new();
    for &id in &enka.showcase_ids {
        if let Some(c) = roster.iter().find(|r| r.id == id) {
            showcase.push(c.clone());
        }
    }
    if showcase.is_empty() {
        showcase = roster
            .iter()
            .filter(|c| c.is_featured)
            .take(6)
            .cloned()
            .collect();
    }
    if showcase.is_empty() {
        showcase = roster.iter().take(6).cloned().collect();
    }

    let bangboos: Vec<HoyoBangboo> = idx
        .get("buddy_list")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .map(|b| HoyoBangboo {
                    id: ji64(b.get("id")),
                    name: jstr(b.get("name")),
                    rarity: jstr(b.get("rarity")),
                    level: ji32(b.get("level")),
                    star: ji32(b.get("star")),
                    icon_url: jstr(b.get("bangboo_rectangle_url")),
                })
                .collect()
        })
        .unwrap_or_default();

    let mut endgame = Vec::new();
    let mut previous_endgame = Vec::new();
    let tz_off = region_utc_offset(&acc.region);
    let roster_by_id: HashMap<i64, &HoyoCharacter> = roster.iter().map(|c| (c.id, c)).collect();

    let parse_shiyu = |res: Result<Value, String>, is_prev: bool| -> Option<HoyoEndgameCycle> {
        let sh_val = res.ok()?;
        let d = unwrap_hoyo_data(&sh_val).ok()?;
        let end_time = parse_hoyo_timestamp(
            d.get("hadal_end_time")
                .or_else(|| d.pointer("/hadal_info_v2/hadal_end_time"))
                .or_else(|| d.get("end_time"))
                .or_else(|| d.get("end_date_time")),
            tz_off,
        );
        let mut s_ranks = 0i32;
        let mut total_nodes = 0i32;
        let mut stages = Vec::new();

        if let Some(floors) = d.get("all_floor_detail").and_then(|v| v.as_array()) {
            total_nodes = floors.len() as i32;
            for fl in floors.iter().rev() {
                let rating = jstr(fl.get("rating"));
                if rating == "S" {
                    s_ranks += 1;
                }
                let lidx = ji32(fl.get("layer_index"));
                let mut sides = Vec::new();
                for (nk, label) in [("node_1", "First half"), ("node_2", "Second half")] {
                    if let Some(n) = fl.get(nk).filter(|v| !v.is_null()) {
                        let avatars = n
                            .get("avatars")
                            .and_then(|v| v.as_array())
                            .map(|av| {
                                av.iter()
                                    .map(|u| {
                                        let cid = ji64(u.get("id"));
                                        let raw_n = jstr(u.get("name_mi18n"));
                                        HoyoMiniAvatar {
                                            id: cid,
                                            name: if !raw_n.is_empty() {
                                                raw_n
                                            } else {
                                                roster_by_id
                                                    .get(&cid)
                                                    .map(|x| x.short_name.clone())
                                                    .unwrap_or_default()
                                            },
                                            icon_url: jstr(u.get("role_square_url")),
                                            level: ji32(u.get("level")),
                                            rarity: if jstr(u.get("rarity")) == "S" { 5 } else { 4 },
                                            element: zzz_element_name(ji64(u.get("element_type")), 0).0,
                                            rank: jopt_i32(u.get("rank")),
                                        }
                                    })
                                    .collect()
                            })
                            .unwrap_or_default();
                        sides.push(HoyoEndgameTeamSide {
                            label: label.to_string(),
                            score: None,
                            avatars,
                            buddy_icon: Some(jstr(n.pointer("/buddy/bangboo_rectangle_url")))
                                .filter(|s| !s.is_empty()),
                        });
                    }
                }
                if stages.len() < 4 {
                    stages.push(HoyoEndgameStage {
                        name: format!("Frontier {lidx}"),
                        rating: if rating.is_empty() { "Cleared".into() } else { format!("Rank {rating}") },
                        score: None,
                        rounds_or_time: None,
                        boss_name: None,
                        boss_icon: None,
                        buff_name: None,
                        sides,
                    });
                }
            }
        } else if let Some(v2) = d.get("hadal_info_v2") {
            if let Some(rl) = d
                .get("rating_list")
                .or_else(|| v2.get("rating_list"))
                .and_then(|v| v.as_array())
            {
                for entry in rl {
                    let times = ji32(entry.get("times"));
                    total_nodes += times;
                    if jstr(entry.get("rating")).eq_ignore_ascii_case("S") {
                        s_ranks += times;
                    }
                }
            }
            let score = jopt_i64(v2.pointer("/fifth_layer_detail/score"));
            let rating = jstr(v2.get("rating"));
            if let Some(arr) = v2
                .pointer("/fifth_layer_detail/layer_challenge_info_list")
                .and_then(|v| v.as_array())
            {
                if total_nodes == 0 {
                    total_nodes = arr.len() as i32;
                }
                for (idx_l, item) in arr.iter().enumerate() {
                    let r = jstr(item.get("rating"));
                    if s_ranks == 0 && r == "S" {
                        s_ranks += 1;
                    }
                    let avatars = item
                        .get("avatar_list")
                        .and_then(|v| v.as_array())
                        .map(|av| {
                            av.iter()
                                .map(|u| {
                                    let cid = ji64(u.get("id"));
                                    let raw_n = jstr(u.get("name_mi18n"));
                                    HoyoMiniAvatar {
                                        id: cid,
                                        name: if !raw_n.is_empty() {
                                            raw_n
                                        } else {
                                            roster_by_id
                                                .get(&cid)
                                                .map(|x| x.short_name.clone())
                                                .unwrap_or_default()
                                        },
                                        icon_url: jstr(u.get("role_square_url")),
                                        level: ji32(u.get("level")),
                                        rarity: if jstr(u.get("rarity")) == "S" { 5 } else { 4 },
                                        element: zzz_element_name(ji64(u.get("element_type")), 0).0,
                                        rank: jopt_i32(u.get("rank")),
                                    }
                                })
                                .collect()
                        })
                        .unwrap_or_default();
                    stages.push(HoyoEndgameStage {
                        name: format!("Node {}", idx_l + 1),
                        rating: if r.is_empty() { rating.clone() } else { format!("Rank {r}") },
                        score: jopt_i64(item.get("score")).or(score),
                        rounds_or_time: None,
                        boss_name: None,
                        boss_icon: None,
                        buff_name: None,
                        sides: vec![HoyoEndgameTeamSide {
                            label: "Squad".into(),
                            score: None,
                            avatars,
                            buddy_icon: Some(jstr(item.pointer("/buddy/bangboo_rectangle_url")))
                                .filter(|s| !s.is_empty()),
                        }],
                    });
                }
            }
        }

        if is_prev && s_ranks == 0 && stages.is_empty() && end_time == 0 {
            return None;
        }
        let max_p = total_nodes.max(7);
        Some(HoyoEndgameCycle {
            id: "shiyu_defense".to_string(),
            name: "Shiyu Defense".to_string(),
            subtitle: if is_prev { "Previous cycle".into() } else { "Critical Node".into() },
            progress: s_ranks,
            max_progress: max_p,
            progress_label: format!("{s_ranks}/{max_p} S"),
            cleared: s_ranks >= max_p && max_p > 0,
            end_time,
            total_battles: None,
            total_score: None,
            rank_percent: None,
            highlights: Vec::new(),
            stages,
        })
    };

    let parse_da = |res: Result<Value, String>, is_prev: bool| -> Option<HoyoEndgameCycle> {
        let da_val = res.ok()?;
        let d = unwrap_hoyo_data(&da_val).ok()?;
        let total_star = ji32(d.get("total_star"));
        let total_score = jopt_i64(d.get("total_score")).filter(|&s| s > 0);
        let rank_pct = jopt_i64(d.get("rank_percent"))
            .filter(|&r| r > 0)
            .map(|r| format!("Top {:.1}%", (r as f64) / 100.0));
        let end_time = parse_hoyo_timestamp(
            d.get("end_time").or_else(|| d.get("end_date_time")),
            tz_off,
        );
        let stages: Vec<HoyoEndgameStage> = d
            .get("list")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .map(|item| {
                        let boss = item.get("boss").and_then(|b| b.as_array()).and_then(|a| a.first());
                        let buff = item.get("buffer").and_then(|b| b.as_array()).and_then(|a| a.first());
                        let st = ji32(item.get("star"));
                        let max_st = ji32(item.get("total_star")).max(3);
                        let sc = jopt_i64(item.get("score"));
                        let avatars = item
                            .get("avatar_list")
                            .and_then(|v| v.as_array())
                            .map(|av| {
                                av.iter()
                                    .map(|u| {
                                        let cid = ji64(u.get("id"));
                                        let raw_n = jstr(u.get("name_mi18n"));
                                        HoyoMiniAvatar {
                                            id: cid,
                                            name: if !raw_n.is_empty() {
                                                raw_n
                                            } else {
                                                roster_by_id
                                                    .get(&cid)
                                                    .map(|x| x.short_name.clone())
                                                    .unwrap_or_default()
                                            },
                                            icon_url: jstr(u.get("role_square_url")),
                                            level: ji32(u.get("level")),
                                            rarity: if jstr(u.get("rarity")) == "S" { 5 } else { 4 },
                                            element: zzz_element_name(ji64(u.get("element_type")), 0).0,
                                            rank: jopt_i32(u.get("rank")),
                                        }
                                    })
                                    .collect()
                            })
                            .unwrap_or_default();
                        let bname = boss.map(|b| jstr(b.get("name"))).unwrap_or_default();
                        HoyoEndgameStage {
                            name: if bname.is_empty() { "Boss stage".into() } else { bname.clone() },
                            rating: format!("{st}/{max_st} ★"),
                            score: sc,
                            rounds_or_time: None,
                            boss_name: if bname.is_empty() { None } else { Some(bname) },
                            boss_icon: boss.map(|b| jstr(b.get("icon"))).filter(|s| !s.is_empty()),
                            buff_name: buff.map(|b| jstr(b.get("name"))).filter(|s| !s.is_empty()),
                            sides: vec![HoyoEndgameTeamSide {
                                label: "Squad".into(),
                                score: sc,
                                avatars,
                                buddy_icon: Some(jstr(item.pointer("/buddy/bangboo_rectangle_url")))
                                    .filter(|s| !s.is_empty()),
                            }],
                        }
                    })
                    .collect()
            })
            .unwrap_or_default();
        if is_prev && total_star == 0 && stages.is_empty() && end_time == 0 {
            return None;
        }
        Some(HoyoEndgameCycle {
            id: "deadly_assault".to_string(),
            name: "Deadly Assault".to_string(),
            subtitle: rank_pct.clone().unwrap_or_else(|| {
                if is_prev { "Previous cycle".into() } else { "3-boss gauntlet".into() }
            }),
            progress: total_star,
            max_progress: 9,
            progress_label: format!("{total_star}/9 ★"),
            cleared: total_star >= 6,
            end_time,
            total_battles: None,
            total_score,
            rank_percent: rank_pct,
            highlights: Vec::new(),
            stages,
        })
    };

    if let Some(c) = parse_shiyu(shiyu_res, false) {
        endgame.push(c);
    }
    if let Some(c) = parse_da(da_res, false) {
        endgame.push(c);
    }
    if let Some(c) = parse_shiyu(shiyu_prev_res, true) {
        previous_endgame.push(c);
    }
    if let Some(c) = parse_da(da_prev_res, true) {
        previous_endgame.push(c);
    }
    let ledger = parse_zzz_ledger(ledger_res);
    let hollow = parse_zzz_hollow(hollow_res);

    let active_days = ji32(stats.get("active_days"));
    let achievements = ji32(stats.get("achievement_count"));
    let avatar_num = ji32(stats.get("avatar_num")).max(roster.len() as i32);
    let buddy_num = ji32(stats.get("buddy_num")).max(bangboos.len() as i32);
    let tower_layer = ji32(stats.get("climbing_tower_layer"));
    let world_level_name = {
        let w = jstr(stats.get("world_level_name"));
        if w.is_empty() { None } else { Some(w) }
    };

    let mut summary_stats = vec![
        HoyoStatItem { key: "active_days".into(), label: "Active days".into(), value: active_days.to_string() },
        HoyoStatItem { key: "agents".into(), label: "Agents".into(), value: avatar_num.to_string() },
        HoyoStatItem { key: "bangboo".into(), label: "Bangboo".into(), value: buddy_num.to_string() },
        HoyoStatItem { key: "achievements".into(), label: "Medals".into(), value: achievements.to_string() },
    ];
    if tower_layer > 0 {
        summary_stats.push(HoyoStatItem {
            key: "tower".into(),
            label: "Battle Tower".into(),
            value: format!("Floor {tower_layer}"),
        });
    }

    Ok(HoyoProfile {
        game: "ZenlessZoneZero".to_string(),
        player: HoyoPlayerHeader {
            uid: acc.uid.clone(),
            nickname: acc.nickname.clone(),
            level: acc.level,
            world_level: None,
            world_level_name,
            region: acc.region.clone(),
            region_name: acc.region_name.clone(),
            avatar_url: jstr(idx.get("cur_head_icon_url")),
            banner_url: enka.namecard_url,
            signature: enka.signature,
            friend_count: None,
            active_days,
            achievements,
            character_count: avatar_num,
            source: if enka.hit { "hoyolab+enka" } else { "hoyolab" }.to_string(),
        },
        summary_stats,
        showcase,
        roster,
        endgame,
        previous_endgame,
        ledger,
        tcg: None,
        rogue: None,
        hollow,
        explorations: Vec::new(),
        oculi: Vec::new(),
        chests: Vec::new(),
        homes: Vec::new(),
        bangboos,
    })
}

/* ===========================
   PUBLIC SYNC ENTRY POINTS
=========================== */

pub fn fetch_hoyo_profile_sync(game: &str) -> HoyoProfileResponse {
    let now = now_iso_like();
    let Some(stored) = load_stored() else {
        return HoyoProfileResponse {
            connected: false,
            game: game.to_string(),
            fetched_at: now,
            profile: None,
            error: None,
        };
    };
    if stored.cookie.trim().is_empty() {
        return HoyoProfileResponse {
            connected: false,
            game: game.to_string(),
            fetched_at: now,
            profile: None,
            error: None,
        };
    }
    let Some(acc) = resolve_account(&stored, game) else {
        return HoyoProfileResponse {
            connected: true,
            game: game.to_string(),
            fetched_at: now,
            profile: None,
            error: Some(format!("No linked {game} account found on your HoYoLAB cookie.")),
        };
    };

    let res = match game {
        "GenshinImpact" => fetch_genshin_profile(acc, &stored.cookie),
        "StarRail" => fetch_starrail_profile(acc, &stored.cookie),
        "ZenlessZoneZero" => fetch_zzz_profile(acc, &stored.cookie),
        _ => Err(format!("Unsupported HoYo profile game: {game}")),
    };

    match res {
        Ok(profile) => HoyoProfileResponse {
            connected: true,
            game: game.to_string(),
            fetched_at: now,
            profile: Some(profile),
            error: None,
        },
        Err(err) => HoyoProfileResponse {
            connected: true,
            game: game.to_string(),
            fetched_at: now,
            profile: None,
            error: Some(err),
        },
    }
}

pub fn fetch_hoyo_character_detail_sync(
    game: &str,
    character_id: i64,
) -> HoyoCharacterDetailResponse {
    let Some(stored) = load_stored() else {
        return HoyoCharacterDetailResponse {
            game: game.to_string(),
            character: None,
            error: Some("HoYoLAB is not connected.".to_string()),
        };
    };
    let Some(acc) = resolve_account(&stored, game) else {
        return HoyoCharacterDetailResponse {
            game: game.to_string(),
            character: None,
            error: Some("No linked account found.".to_string()),
        };
    };

    match game {
        "GenshinImpact" => {
            let body = json!({
                "role_id": acc.uid,
                "server": acc.region,
                "character_ids": [character_id],
            });
            match hoyolab_post(
                "https://bbs-api-os.hoyolab.com/game_record/genshin/api/character/detail",
                &stored.cookie,
                &body,
            ) {
                Ok(resp) => match unwrap_hoyo_data(&resp) {
                    Ok(d) => {
                        let prop_map = d.get("property_map").and_then(|v| v.as_object());
                        let ch = d
                            .get("list")
                            .and_then(|v| v.as_array())
                            .and_then(|a| a.first())
                            .and_then(|item| parse_gi_detail_entry(item, prop_map, false));
                        HoyoCharacterDetailResponse {
                            game: game.to_string(),
                            character: ch,
                            error: None,
                        }
                    }
                    Err(e) => HoyoCharacterDetailResponse {
                        game: game.to_string(),
                        character: None,
                        error: Some(e),
                    },
                },
                Err(e) => HoyoCharacterDetailResponse {
                    game: game.to_string(),
                    character: None,
                    error: Some(e),
                },
            }
        }
        "ZenlessZoneZero" => {
            let url = format!(
                "https://sg-public-api.hoyolab.com/event/game_record_zzz/api/zzz/avatar/info?server={}&role_id={}&id_list[]={character_id}&need_wiki=true",
                acc.region, acc.uid
            );
            match hoyolab_get(&url, &stored.cookie) {
                Ok(resp) => match unwrap_hoyo_data(&resp) {
                    Ok(d) => {
                        let ch = d
                            .get("avatar_list")
                            .and_then(|v| v.as_array())
                            .and_then(|a| a.first())
                            .and_then(|item| parse_zzz_detailed_agent(item, false));
                        HoyoCharacterDetailResponse {
                            game: game.to_string(),
                            character: ch,
                            error: None,
                        }
                    }
                    Err(e) => HoyoCharacterDetailResponse {
                        game: game.to_string(),
                        character: None,
                        error: Some(e),
                    },
                },
                Err(e) => HoyoCharacterDetailResponse {
                    game: game.to_string(),
                    character: None,
                    error: Some(e),
                },
            }
        }
        _ => HoyoCharacterDetailResponse {
            game: game.to_string(),
            character: None,
            error: Some("On-demand character detail is already bundled for this game.".to_string()),
        },
    }
}

fn eval_ledger_response(
    game_label: &str,
    resp: Result<Value, String>,
    parser: fn(Result<Value, String>) -> Option<HoyoMonthlyLedger>,
    errors: &mut Vec<String>,
) -> Option<HoyoMonthlyLedger> {
    match resp {
        Ok(val) => match unwrap_hoyo_data(&val) {
            Ok(_) => parser(Ok(val)),
            Err(e) => {
                errors.push(format!("{game_label}: {e}"));
                None
            }
        },
        Err(e) => {
            errors.push(format!("{game_label}: {e}"));
            None
        }
    }
}

/// Fetch only the 3 HoYoLAB monthly ledger endpoints (Genshin, HSR, ZZZ) in parallel.
/// Does not query character rosters, endgame cycles, or Enka.Network.
pub fn fetch_hoyo_ledgers() -> Result<HoyoLedgersBundle, String> {
    let fetched_at = now_iso_like();
    let Some(stored) = load_stored() else {
        return Ok(HoyoLedgersBundle {
            connected: false,
            fetched_at,
            genshin: None,
            star_rail: None,
            zzz: None,
            errors: Vec::new(),
        });
    };
    let cookie = stored.cookie.trim();
    if cookie.is_empty() {
        return Ok(HoyoLedgersBundle {
            connected: false,
            fetched_at,
            genshin: None,
            star_rail: None,
            zzz: None,
            errors: Vec::new(),
        });
    }

    let gi_acc = resolve_account(&stored, "GenshinImpact");
    let hsr_acc = resolve_account(&stored, "StarRail");
    let zzz_acc = resolve_account(&stored, "ZenlessZoneZero");

    let (gi_res, hsr_res, zzz_res) = thread::scope(|s| {
        let h_gi = gi_acc.map(|acc| {
            let uid = acc.uid.as_str();
            let region = acc.region.as_str();
            s.spawn(move || {
                let url = format!(
                    "https://sg-hk4e-api.hoyolab.com/event/ysledgeros/month_info?month=0&lang=en-us&uid={uid}&region={region}"
                );
                hoyolab_get(&url, cookie)
            })
        });

        let h_hsr = hsr_acc.map(|acc| {
            let uid = acc.uid.as_str();
            let region = acc.region.as_str();
            s.spawn(move || {
                let url = format!(
                    "https://sg-public-api.hoyolab.com/event/srledger/month_info?uid={uid}&region={region}&month=&lang=en-us"
                );
                hoyolab_get(&url, cookie)
            })
        });

        let h_zzz = zzz_acc.map(|acc| {
            let uid = acc.uid.as_str();
            let region = acc.region.as_str();
            s.spawn(move || {
                let url = format!(
                    "https://sg-public-api.hoyolab.com/event/nap_ledger/month_info?uid={uid}&region={region}&month=&lang=en-us"
                );
                hoyolab_get(&url, cookie)
            })
        });

        (
            h_gi.map(|h| h.join().unwrap_or_else(|_| Err("Ledger task panicked".into()))),
            h_hsr.map(|h| h.join().unwrap_or_else(|_| Err("Ledger task panicked".into()))),
            h_zzz.map(|h| h.join().unwrap_or_else(|_| Err("Ledger task panicked".into()))),
        )
    });

    let mut errors = Vec::new();
    let genshin = gi_res.and_then(|res| {
        eval_ledger_response("Genshin Impact", res, parse_gi_ledger, &mut errors)
    });
    let star_rail = hsr_res.and_then(|res| {
        eval_ledger_response("Honkai: Star Rail", res, parse_hsr_ledger, &mut errors)
    });
    let zzz = zzz_res.and_then(|res| {
        eval_ledger_response("Zenless Zone Zero", res, parse_zzz_ledger, &mut errors)
    });

    Ok(HoyoLedgersBundle {
        connected: true,
        fetched_at,
        genshin,
        star_rail,
        zzz,
        errors,
    })
}
