use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{OnceLock, RwLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::http_client::{self, atomic_write};
use crate::runner::now_iso_like;

const USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

const RAYSHIFT_BASE: &str = "https://rayshift.io";
const ATLAS_API_BASE: &str = "https://api.atlasacademy.io";
const ATLAS_DB_BASE: &str = "https://apps.atlasacademy.io/db";

const AP_REGEN_INTERVAL_SECS: i64 = 300;
const PROFILE_MEM_TTL_SECS: u64 = 120;
const SERVANT_INDEX_TTL_SECS: u64 = 7 * 86_400;
const EVENTS_CACHE_TTL_SECS: u64 = 6 * 3_600;
const MISSIONS_CACHE_TTL_SECS: u64 = 6 * 3_600;
const DETAIL_BATCH_SIZE: usize = 6;
const SERVANT_DETAIL_SCHEMA_V: u8 = 2;

const SLOT_CLASSES: [&str; 9] = [
    "All",
    "Saber",
    "Archer",
    "Lancer",
    "Rider",
    "Caster",
    "Assassin",
    "Berserker",
    "Extra",
];

/// Exact Official FGO Master Level -> Max AP Table (Lv 1..200 from Atlas Academy `mstUserExp.json`).
const MAX_AP_TABLE: [i32; 200] = [
    20, 21, 22, 23, 24, 25, 26, 27, 28, 31, 32, 33, 34, 35, 38, 39, 40, 41, 42, 45,
    46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65,
    66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85,
    86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105,
    106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125,
    126, 126, 127, 127, 128, 128, 129, 129, 130, 130, 131, 131, 132, 132, 133, 133, 134, 134, 135, 135,
    136, 136, 136, 136, 137, 137, 137, 137, 138, 138, 138, 138, 139, 139, 139, 139, 140, 140, 140, 140,
    140, 140, 141, 141, 141, 141, 142, 142, 142, 142, 142, 142, 143, 143, 143, 143, 144, 144, 144, 144,
    144, 144, 145, 145, 145, 145, 146, 146, 146, 146, 146, 146, 147, 147, 147, 147, 148, 148, 148, 148,
    148, 148, 149, 149, 149, 149, 150, 150, 150, 150, 150, 150, 151, 151, 151, 151, 152, 152, 152, 152,
];

/* ===========================
   PUBLIC IPC MODELS
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FgoAccount {
    pub region: String,
    pub friend_code: String,
    pub formatted_friend_code: String,
    pub master_name: String,
    pub master_level: i64,
    pub message: String,
    pub rayshift_synced: bool,
    pub rayshift_url: String,
    pub last_login: i64,
    pub last_rayshift_update: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FgoStatus {
    pub connected: bool,
    pub account: Option<FgoAccount>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FgoApState {
    pub current_ap: i32,
    pub max_ap: i32,
    pub ap_regen_interval_secs: i64,
    pub secs_until_next_ap: i64,
    pub secs_until_full: i64,
    pub updated_at: i64,
    pub is_capped: bool,
    pub is_overflow: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FgoCommandCode {
    pub collection_no: i64,
    pub name: String,
    pub rarity: u8,
    pub icon_url: String,
    pub detail: String,
    pub card_index: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FgoSupportCe {
    pub collection_no: i64,
    pub name: String,
    pub rarity: u8,
    pub level: i32,
    pub atk: i32,
    pub hp: i32,
    pub mlb: bool,
    pub face_url: String,
    pub portrait_url: String,
    pub effect: String,
    pub mlb_effect: String,
    pub atlas_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FgoMultiplierRow {
    pub label: String,
    pub values: Vec<String>,
    /// "lv" (skill Lv.1..10), "np" (NP1..NP5), or "oc" (Overcharge 100%..500%)
    pub scaling: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FgoServantSkill {
    pub num: i32,
    pub name: String,
    pub level: i32,
    pub upgraded: bool,
    pub cooldown: i32,
    pub icon_url: String,
    pub detail: String,
    #[serde(default)]
    pub multipliers: Vec<FgoMultiplierRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FgoAppendSkill {
    pub num: i32,
    pub name: String,
    pub level: i32,
    pub icon_url: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FgoNoblePhantasm {
    pub name: String,
    pub card: String,
    pub rank: String,
    pub np_type: String,
    pub level: i32,
    pub detail: String,
    #[serde(default)]
    pub multipliers: Vec<FgoMultiplierRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FgoSupportServant {
    pub slot_index: usize,
    pub slot_class: String,
    pub collection_no: i64,
    pub servant_id: i64,
    pub name: String,
    pub class_name: String,
    pub rarity: u8,
    pub attribute: String,
    pub level: i32,
    pub np_level: i32,
    pub atk: i32,
    pub hp: i32,
    pub fou_atk: i32,
    pub fou_hp: i32,
    pub skill_levels: Vec<i32>,
    pub append_levels: Vec<i32>,
    pub cards: Vec<String>,
    pub face_url: String,
    pub portrait_url: String,
    pub ascension_urls: Vec<String>,
    pub narrow_url: String,
    pub skills: Vec<FgoServantSkill>,
    pub append_skills: Vec<FgoAppendSkill>,
    pub noble_phantasm: Option<FgoNoblePhantasm>,
    pub command_codes: Vec<FgoCommandCode>,
    pub ce: Option<FgoSupportCe>,
    pub atlas_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FgoSupportDeck {
    pub key: String,
    pub label: String,
    pub kind: String,
    pub deck_index: usize,
    pub deck_bit: u32,
    pub image_url: String,
    pub servants: Vec<FgoSupportServant>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FgoEventItem {
    pub id: i64,
    pub name: String,
    pub event_type: String,
    pub category: String,
    pub started_at: i64,
    pub ended_at: i64,
    pub ends_in_secs: i64,
    pub starts_in_secs: i64,
    pub atlas_url: String,
    #[serde(default)]
    pub banner_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FgoMasterMission {
    pub id: i64,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FgoMasterMissionGroup {
    pub id: i64,
    pub title: String,
    pub is_weekly: bool,
    pub started_at: i64,
    pub ended_at: i64,
    pub ends_in_secs: i64,
    pub missions: Vec<FgoMasterMission>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FgoDailyGate {
    pub day_name: String,
    pub server_label: String,
    pub ember_classes: Vec<String>,
    pub training_class: String,
    pub daily_reset_in_secs: i64,
    pub weekly_reset_in_secs: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FgoServantIndexEntry {
    pub id: i64,
    pub collection_no: i64,
    pub name: String,
    pub class_name: String,
    pub rarity: u8,
    pub face_url: String,
    pub atk_max: i32,
    pub hp_max: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FgoServantDossier {
    pub id: i64,
    pub collection_no: i64,
    pub name: String,
    pub original_name: String,
    pub class_name: String,
    pub rarity: u8,
    pub cost: i32,
    pub attribute: String,
    pub gender: String,
    pub atk_base: i32,
    pub atk_max: i32,
    pub hp_base: i32,
    pub hp_max: i32,
    pub lv_max: i32,
    pub cards: Vec<String>,
    pub face_url: String,
    pub ascension_urls: Vec<String>,
    pub narrow_url: String,
    pub skills: Vec<FgoServantSkill>,
    pub append_skills: Vec<FgoAppendSkill>,
    pub passive_skills: Vec<FgoServantSkill>,
    pub noble_phantasm: Option<FgoNoblePhantasm>,
    pub atlas_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FgoProfile {
    pub account: FgoAccount,
    pub ap: FgoApState,
    pub daily_gate: FgoDailyGate,
    pub decks: Vec<FgoSupportDeck>,
    pub active_events: Vec<FgoEventItem>,
    pub active_campaigns: Vec<FgoEventItem>,
    pub upcoming_events: Vec<FgoEventItem>,
    pub weekly_missions: Option<FgoMasterMissionGroup>,
    pub campaign_missions: Vec<FgoMasterMissionGroup>,
    pub servant_count_in_region: usize,
    pub stale: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FgoNotesResponse {
    pub connected: bool,
    pub fetched_at: String,
    pub profile: Option<FgoProfile>,
    pub error: Option<String>,
}

/* ===========================
   PERSISTENCE & CACHES
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct StoredFgoConfig {
    #[serde(default)]
    region: String,
    #[serde(default)]
    friend_code: String,
    #[serde(default)]
    master_name: String,
    #[serde(default)]
    master_level: i64,
    #[serde(default)]
    message: String,
    #[serde(default)]
    rayshift_synced: bool,
    #[serde(default)]
    last_login: i64,
    #[serde(default)]
    last_rayshift_update: i64,
    #[serde(default)]
    saved_ap: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    custom_max_ap: Option<i32>,
    #[serde(default)]
    ap_updated_at: i64,
}

impl StoredFgoConfig {
    fn is_connected(&self) -> bool {
        !self.region.trim().is_empty()
            && (!self.friend_code.trim().is_empty() || !self.master_name.trim().is_empty())
    }

    fn effective_max_ap(&self) -> i32 {
        self.custom_max_ap
            .filter(|&v| v > 0)
            .unwrap_or_else(|| max_ap_for_level(self.master_level))
    }

    fn to_account(&self) -> FgoAccount {
        let region = normalize_region(&self.region);
        let code = self.friend_code.trim().to_string();
        let rayshift_url = if !code.is_empty() && (region == "NA" || region == "JP") {
            format!("{RAYSHIFT_BASE}/{}/{}", region.to_ascii_lowercase(), code)
        } else {
            String::new()
        };
        FgoAccount {
            region,
            formatted_friend_code: format_friend_code(&code),
            friend_code: code,
            master_name: if self.master_name.trim().is_empty() {
                "Master".to_string()
            } else {
                self.master_name.trim().to_string()
            },
            master_level: if self.master_level > 0 {
                self.master_level
            } else {
                140
            },
            message: self.message.clone(),
            rayshift_synced: self.rayshift_synced,
            rayshift_url,
            last_login: self.last_login,
            last_rayshift_update: self.last_rayshift_update,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedServantSkill {
    num: i32,
    name: String,
    upgraded: bool,
    cooldowns: Vec<i32>,
    icon_url: String,
    detail: String,
    #[serde(default)]
    multipliers: Vec<FgoMultiplierRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedServantDetail {
    #[serde(default)]
    detail_schema_v: u8,
    id: i64,
    collection_no: i64,
    name: String,
    original_name: String,
    class_name: String,
    rarity: u8,
    cost: i32,
    attribute: String,
    gender: String,
    atk_base: i32,
    atk_max: i32,
    hp_base: i32,
    hp_max: i32,
    lv_max: i32,
    cards: Vec<String>,
    face_url: String,
    portrait_url: String,
    ascension_urls: Vec<String>,
    narrow_url: String,
    skills: Vec<CachedServantSkill>,
    append_skills: Vec<FgoAppendSkill>,
    passive_skills: Vec<FgoServantSkill>,
    noble_phantasm: Option<FgoNoblePhantasm>,
    atlas_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedEquipDetail {
    collection_no: i64,
    name: String,
    rarity: u8,
    face_url: String,
    portrait_url: String,
    effect: String,
    mlb_effect: String,
    atlas_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedCcDetail {
    collection_no: i64,
    name: String,
    rarity: u8,
    icon_url: String,
    detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct DiskTimedCache<T> {
    fetched_at: u64,
    data: T,
}

/// The last profile written by [`save_profile_cache`], already sanitized, with whether any
/// CJK text was left untranslated (computed once at write time, so a cache hit never scans).
struct MemProfile {
    at: Instant,
    profile: FgoProfile,
    needs_translation: bool,
}

static PROFILE_MEM_CACHE: OnceLock<RwLock<Option<MemProfile>>> = OnceLock::new();
static SERVANT_INDEX_MEM: OnceLock<RwLock<HashMap<String, (u64, Vec<FgoServantIndexEntry>)>>> =
    OnceLock::new();
static SERVANTS_DETAIL_MEM: OnceLock<RwLock<HashMap<String, HashMap<i64, CachedServantDetail>>>> =
    OnceLock::new();
static EQUIPS_DETAIL_MEM: OnceLock<RwLock<HashMap<String, HashMap<i64, CachedEquipDetail>>>> =
    OnceLock::new();
static CCS_DETAIL_MEM: OnceLock<RwLock<HashMap<String, HashMap<i64, CachedCcDetail>>>> =
    OnceLock::new();
static TRANSLATIONS_MEM: OnceLock<RwLock<Option<HashMap<String, String>>>> = OnceLock::new();
static EVENT_BANNERS_MEM: OnceLock<RwLock<HashMap<String, HashMap<i64, String>>>> = OnceLock::new();

fn halcyon_dir() -> PathBuf {
    let base = std::env::var("APPDATA").unwrap_or_else(|_| r"C:\Automation".to_string());
    PathBuf::from(base).join("Halcyon")
}

fn config_path() -> PathBuf {
    halcyon_dir().join("fgo.json")
}

fn profile_cache_path() -> PathBuf {
    halcyon_dir().join("fgo_profile.json")
}

fn translations_cache_path() -> PathBuf {
    halcyon_dir().join("fgo_translations.json")
}

fn event_banners_cache_path(region: &str) -> PathBuf {
    halcyon_dir().join(format!(
        "fgo_event_banners_{}.json",
        region.to_ascii_lowercase()
    ))
}

fn servant_index_cache_path(region: &str) -> PathBuf {
    halcyon_dir().join(format!(
        "fgo_servant_index_{}.json",
        region.to_ascii_lowercase()
    ))
}

fn servants_cache_path(region: &str) -> PathBuf {
    halcyon_dir().join(format!(
        "fgo_servants_cache_{}.json",
        region.to_ascii_lowercase()
    ))
}

fn equips_cache_path(region: &str) -> PathBuf {
    halcyon_dir().join(format!(
        "fgo_equips_cache_{}.json",
        region.to_ascii_lowercase()
    ))
}

fn ccs_cache_path(region: &str) -> PathBuf {
    halcyon_dir().join(format!(
        "fgo_ccs_cache_{}.json",
        region.to_ascii_lowercase()
    ))
}

fn events_cache_path(region: &str) -> PathBuf {
    let reg = region.to_ascii_lowercase();
    if reg == "na" {
        halcyon_dir().join("fgo_events_na.json")
    } else {
        halcyon_dir().join(format!("fgo_events_{reg}_en.json"))
    }
}

fn missions_cache_path(region: &str) -> PathBuf {
    halcyon_dir().join(format!(
        "fgo_missions_{}.json",
        region.to_ascii_lowercase()
    ))
}

fn now_unix_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn load_stored_config() -> StoredFgoConfig {
    fs::read_to_string(config_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_stored_config(cfg: &StoredFgoConfig) -> Result<(), String> {
    let text = serde_json::to_string_pretty(cfg)
        .map_err(|e| format!("Failed to serialize FGO config: {e}"))?;
    atomic_write(&config_path(), text.as_bytes())
        .map_err(|e| format!("Failed to write FGO config: {e}"))
}

/// Bump when `sanitize_fgo_profile_in_place` changes what it rewrites: a cache written by an
/// older sanitizer (or before this stamp existed, read as `0`) is cleaned once on load and
/// persisted back, so cache reads never re-sanitize.
const PROFILE_SANITIZE_V: u32 = 1;

/// `fgo_profile.json`: the profile, flattened so a pre-stamp file still parses (as version 0)
/// and an older build can still read a new one, plus the sanitizer version that wrote it and
/// whether CJK text was left untranslated. Never part of the `FgoProfile` IPC payload.
#[derive(Deserialize)]
struct ProfileDiskCache {
    #[serde(default)]
    sanitized_v: u32,
    #[serde(default)]
    needs_translation: bool,
    #[serde(flatten)]
    profile: FgoProfile,
}

#[derive(Serialize)]
struct ProfileDiskCacheRef<'a> {
    sanitized_v: u32,
    needs_translation: bool,
    #[serde(flatten)]
    profile: &'a FgoProfile,
}

fn write_profile_disk_cache_at(path: &Path, profile: &FgoProfile, needs_translation: bool) {
    let cache = ProfileDiskCacheRef {
        sanitized_v: PROFILE_SANITIZE_V,
        needs_translation,
        profile,
    };
    if let Ok(text) = serde_json::to_string_pretty(&cache) {
        let _ = atomic_write(path, text.as_bytes());
    }
}

/// The cached profile and its needs-translation flag. A cache from an older sanitizer is
/// sanitized here exactly once and written back clean.
fn load_profile_disk_cache_at(path: &Path) -> Option<(FgoProfile, bool)> {
    let text = fs::read_to_string(path).ok()?;
    let mut cache: ProfileDiskCache = serde_json::from_str(&text).ok()?;
    if cache.sanitized_v < PROFILE_SANITIZE_V {
        sanitize_fgo_profile_in_place(&mut cache.profile);
        cache.needs_translation = profile_has_untranslated_cjk(&cache.profile);
        write_profile_disk_cache_at(path, &cache.profile, cache.needs_translation);
    }
    Some((cache.profile, cache.needs_translation))
}

fn load_profile_disk_cache() -> Option<(FgoProfile, bool)> {
    load_profile_disk_cache_at(&profile_cache_path())
}

/// Cache a profile that has been through `translate_fgo_profile_in_place` (which always ends
/// by sanitizing): sanitizing belongs to this write path, never to cache reads.
fn save_profile_cache(profile: &FgoProfile) {
    let needs_translation = profile_has_untranslated_cjk(profile);
    if let Ok(mut guard) = PROFILE_MEM_CACHE.get_or_init(|| RwLock::new(None)).write() {
        *guard = Some(MemProfile {
            at: Instant::now(),
            profile: profile.clone(),
            needs_translation,
        });
    }
    write_profile_disk_cache_at(&profile_cache_path(), profile, needs_translation);
}

fn clear_profile_cache() {
    if let Ok(mut guard) = PROFILE_MEM_CACHE.get_or_init(|| RwLock::new(None)).write() {
        *guard = None;
    }
    let p = profile_cache_path();
    if p.exists() {
        let _ = fs::remove_file(p);
    }
}

/// The cached profile (already sanitized) and whether it still needs translating.
fn get_fresh_mem_profile() -> Option<(FgoProfile, bool)> {
    let guard = PROFILE_MEM_CACHE
        .get_or_init(|| RwLock::new(None))
        .read()
        .ok()?;
    let mem = guard.as_ref()?;
    if mem.at.elapsed() < Duration::from_secs(PROFILE_MEM_TTL_SECS) {
        Some((mem.profile.clone(), mem.needs_translation))
    } else {
        None
    }
}

/* ===========================
   AP, REGION & INPUT HELPERS
=========================== */

pub fn max_ap_for_level(level: i64) -> i32 {
    if level <= 0 {
        return 140;
    }
    let clamped = level.clamp(1, 200) as usize;
    MAX_AP_TABLE[clamped - 1]
}

pub fn compute_ap_state(saved_ap: i32, max_ap: i32, updated_at: i64, now: i64) -> FgoApState {
    let max_ap = max_ap.max(1);
    let saved_ap = saved_ap.max(0);
    if saved_ap >= max_ap {
        return FgoApState {
            current_ap: saved_ap,
            max_ap,
            ap_regen_interval_secs: AP_REGEN_INTERVAL_SECS,
            secs_until_next_ap: 0,
            secs_until_full: 0,
            updated_at,
            is_capped: true,
            is_overflow: saved_ap > max_ap,
        };
    }

    // Saturating: a corrupt or extreme timestamp must clamp, not overflow (a panic in debug
    // builds, a wrap to a negative elapsed time in release). A clock behind `updated_at`
    // counts as no time elapsed.
    let elapsed = now.saturating_sub(updated_at).max(0);
    let gained = i32::try_from(elapsed / AP_REGEN_INTERVAL_SECS).unwrap_or(i32::MAX);
    let current_ap = saved_ap.saturating_add(gained).min(max_ap);

    if current_ap >= max_ap {
        FgoApState {
            current_ap: max_ap,
            max_ap,
            ap_regen_interval_secs: AP_REGEN_INTERVAL_SECS,
            secs_until_next_ap: 0,
            secs_until_full: 0,
            updated_at,
            is_capped: true,
            is_overflow: false,
        }
    } else {
        let rem = elapsed % AP_REGEN_INTERVAL_SECS;
        let secs_until_next_ap = AP_REGEN_INTERVAL_SECS - rem;
        let missing = i64::from(max_ap - current_ap);
        let secs_until_full = (missing * AP_REGEN_INTERVAL_SECS - rem).max(0);
        FgoApState {
            current_ap,
            max_ap,
            ap_regen_interval_secs: AP_REGEN_INTERVAL_SECS,
            secs_until_next_ap,
            secs_until_full,
            updated_at,
            is_capped: false,
            is_overflow: false,
        }
    }
}

pub fn normalize_region(raw: &str) -> String {
    match raw.trim().to_ascii_uppercase().as_str() {
        "NA" | "US" | "EN" | "GLOBAL" => "NA".to_string(),
        "JP" | "JAPAN" => "JP".to_string(),
        "CN" | "CHINA" | "BILI" | "BILIBILI" => "CN".to_string(),
        "TW" | "TAIWAN" => "TW".to_string(),
        "KR" | "KOREA" => "KR".to_string(),
        _ => "NA".to_string(),
    }
}

pub fn format_friend_code(code: &str) -> String {
    let digits: String = code.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits.len() == 9 {
        format!("{},{},{}", &digits[0..3], &digits[3..6], &digits[6..9])
    } else {
        code.trim().to_string()
    }
}

/// Accepts raw codes (`031,902,622`, `031 902 622`, `031902622`), Rayshift URLs
/// (`https://rayshift.io/na/031902622`, `rayshift.io/jp/123456789`), or empty string for manual setup.
pub fn parse_fgo_input(region_hint: &str, raw_input: &str) -> Result<(String, String), String> {
    let mut region = normalize_region(region_hint);
    let trimmed = raw_input.trim();
    if trimmed.is_empty() {
        return Ok((region, String::new()));
    }

    let lower = trimmed.to_ascii_lowercase();
    if let Some(pos) = lower.find("rayshift.io/") {
        let after = &trimmed[pos + "rayshift.io/".len()..];
        let path_only = after
            .split(['?', '#'])
            .next()
            .unwrap_or(after);
        let segments: Vec<&str> = path_only
            .split('/')
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .collect();

        let mut code_found: Option<String> = None;
        for seg in &segments {
            let seg_lower = seg.to_ascii_lowercase();
            if matches!(seg_lower.as_str(), "na" | "jp" | "cn" | "tw" | "kr") {
                region = normalize_region(seg);
                continue;
            }
            let digits: String = seg.chars().filter(|c| c.is_ascii_digit()).collect();
            if digits.len() == 9 {
                code_found = Some(digits);
                break;
            }
        }
        if let Some(code) = code_found {
            return Ok((region, code));
        }
        return Err(
            "Could not find a 9-digit Friend Code in that Rayshift URL (expected e.g. https://rayshift.io/na/031902622)."
                .to_string(),
        );
    }

    let digits: String = trimmed.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits.len() == 9 {
        return Ok((region, digits));
    }

    Err(
        "Invalid FGO Friend Code. Enter a 9-digit code (e.g. 031,902,622) or paste a rayshift.io profile URL."
            .to_string(),
    )
}

/* ===========================
   DAILY CHALDEA GATE & TIMERS
=========================== */

/// 0 = Sunday, 1 = Monday, ..., 6 = Saturday (1970-01-01 was Thursday = 4).
fn weekday_from_unix(unix_secs: i64) -> u8 {
    let days = unix_secs.div_euclid(86_400);
    ((days + 4).rem_euclid(7)) as u8
}

fn secs_until_daily_reset(now: i64, reset_sec_of_day_utc: i64) -> i64 {
    let cur = now.rem_euclid(86_400);
    let mut diff = reset_sec_of_day_utc - cur;
    if diff <= 0 {
        diff += 86_400;
    }
    diff
}

fn secs_until_weekly_reset(now: i64, reset_weekday_utc: i64, reset_sec_of_day_utc: i64) -> i64 {
    const WEEK_SECS: i64 = 7 * 86_400;
    let cur_wd = i64::from(weekday_from_unix(now));
    let cur_sec = cur_wd * 86_400 + now.rem_euclid(86_400);
    let target_sec = reset_weekday_utc * 86_400 + reset_sec_of_day_utc;
    let mut diff = target_sec - cur_sec;
    if diff <= 0 {
        diff += WEEK_SECS;
    }
    diff
}

pub fn compute_daily_gate_at(region: &str, now: i64) -> FgoDailyGate {
    let reg = normalize_region(region);
    let (server_label, daily_reset_utc, weekly_wd_utc, weekly_sec_utc, quest_tz_offset_secs) =
        match reg.as_str() {
            "JP" => ("JP (UTC+9)", 19 * 3_600, 0, 15 * 3_600, 9 * 3_600),
            "CN" => ("CN (UTC+8)", 20 * 3_600, 0, 16 * 3_600, 8 * 3_600),
            "TW" => ("TW (UTC+8)", 20 * 3_600, 0, 16 * 3_600, 8 * 3_600),
            "KR" => ("KR (UTC+9)", 19 * 3_600, 0, 15 * 3_600, 9 * 3_600),
            _ => ("NA (UTC-8)", 4 * 3_600, 1, 0, -8 * 3_600),
        };

    let quest_wd = weekday_from_unix(now + quest_tz_offset_secs);
    let (day_name, ember_classes, training_class): (&str, &[&str], &str) = match quest_wd {
        1 => ("Monday", &["Lancer", "Assassin"], "Archer"),
        2 => ("Tuesday", &["Saber", "Rider"], "Lancer"),
        3 => ("Wednesday", &["Archer", "Caster"], "Berserker"),
        4 => ("Thursday", &["Lancer", "Assassin"], "Rider"),
        5 => ("Friday", &["Saber", "Rider"], "Caster"),
        6 => ("Saturday", &["Archer", "Caster"], "Assassin"),
        _ => ("Sunday", &["All Classes"], "Saber"),
    };

    FgoDailyGate {
        day_name: day_name.to_string(),
        server_label: server_label.to_string(),
        ember_classes: ember_classes.iter().map(|s| (*s).to_string()).collect(),
        training_class: training_class.to_string(),
        daily_reset_in_secs: secs_until_daily_reset(now, daily_reset_utc),
        weekly_reset_in_secs: secs_until_weekly_reset(now, weekly_wd_utc, weekly_sec_utc),
    }
}

/* ===========================
   HTML & JSON UTILITIES
=========================== */

fn json_str(val: Option<&Value>) -> String {
    match val {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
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

fn json_i32(val: Option<&Value>) -> i32 {
    json_i64(val).clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32
}

fn json_u8(val: Option<&Value>) -> u8 {
    json_i64(val).clamp(0, 255) as u8
}

fn normalize_card(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "1" | "arts" | "a" => "arts".to_string(),
        "2" | "buster" | "b" => "buster".to_string(),
        "3" | "quick" | "q" => "quick".to_string(),
        other => other.to_string(),
    }
}

fn format_class_name(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "saber" => "Saber".to_string(),
        "archer" => "Archer".to_string(),
        "lancer" => "Lancer".to_string(),
        "rider" => "Rider".to_string(),
        "caster" => "Caster".to_string(),
        "assassin" => "Assassin".to_string(),
        "berserker" => "Berserker".to_string(),
        "shielder" => "Shielder".to_string(),
        "ruler" => "Ruler".to_string(),
        "avenger" => "Avenger".to_string(),
        "mooncancer" | "moon cancer" => "Moon Cancer".to_string(),
        "alterego" | "alter ego" => "Alter Ego".to_string(),
        "foreigner" => "Foreigner".to_string(),
        "pretender" => "Pretender".to_string(),
        "beast" | "beasteresh" | "beastii" | "beastiii" | "beastiv" => "Beast".to_string(),
        "unbeast" => "Unbeast".to_string(),
        other if other.is_empty() => "Extra".to_string(),
        other => title_case_word(other),
    }
}

fn format_attribute(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "human" | "man" => "Man".to_string(),
        "sky" | "heaven" => "Sky".to_string(),
        "earth" => "Earth".to_string(),
        "star" => "Star".to_string(),
        "beast" => "Beast".to_string(),
        other if other.is_empty() => String::new(),
        other => title_case_word(other),
    }
}

fn title_case_word(s: &str) -> String {
    let mut chars = s.trim().chars();
    match chars.next() {
        None => String::new(),
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
    }
}

pub fn unescape_html(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;

    while i < bytes.len() {
        if bytes[i] == b'&' {
            if let Some(semi_rel) = input[i + 1..].find(';') {
                if semi_rel > 0 && semi_rel <= 12 {
                    let entity = &input[i + 1..i + 1 + semi_rel];
                    let decoded: Option<char> = if let Some(hex) = entity
                        .strip_prefix("#x")
                        .or_else(|| entity.strip_prefix("#X"))
                    {
                        u32::from_str_radix(hex, 16).ok().and_then(char::from_u32)
                    } else if let Some(dec) = entity.strip_prefix('#') {
                        dec.parse::<u32>().ok().and_then(char::from_u32)
                    } else {
                        match entity {
                            "amp" => Some('&'),
                            "lt" => Some('<'),
                            "gt" => Some('>'),
                            "quot" => Some('"'),
                            "apos" => Some('\''),
                            "nbsp" => Some(' '),
                            "mdash" => Some('\u{2014}'),
                            "ndash" => Some('\u{2013}'),
                            "hellip" => Some('\u{2026}'),
                            "lsquo" => Some('\u{2018}'),
                            "rsquo" => Some('\u{2019}'),
                            "ldquo" => Some('\u{201C}'),
                            "rdquo" => Some('\u{201D}'),
                            "times" => Some('\u{00D7}'),
                            _ => None,
                        }
                    };
                    if let Some(ch) = decoded {
                        out.push(ch);
                        i += semi_rel + 2;
                        continue;
                    }
                }
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn strip_html_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut in_tag = false;
    for ch in input.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    unescape_html(&out)
}

fn extract_attr(tag_or_html: &str, attr_name: &str) -> Option<String> {
    let double_pat = format!("{attr_name}=\"");
    if let Some(pos) = tag_or_html.find(&double_pat) {
        let rest = &tag_or_html[pos + double_pat.len()..];
        if let Some(end) = rest.find('"') {
            return Some(unescape_html(&rest[..end]));
        }
    }
    let single_pat = format!("{attr_name}='");
    if let Some(pos) = tag_or_html.find(&single_pat) {
        let rest = &tag_or_html[pos + single_pat.len()..];
        if let Some(end) = rest.find('\'') {
            return Some(unescape_html(&rest[..end]));
        }
    }
    None
}

fn class_contains(class_attr: &str, token: &str) -> bool {
    class_attr
        .split_ascii_whitespace()
        .any(|part| part == token)
}

/// Starting at `open_start` which points to `<div`, find the matching `</div>` using tag depth.
/// Returns the slice from `open_start` through the end of the matching `</div>`.
fn extract_balanced_div(html: &str, open_start: usize) -> Option<&str> {
    let bytes = html.as_bytes();
    let len = bytes.len();
    let mut depth = 0i32;
    let mut i = open_start;

    while i < len {
        if bytes[i] == b'<' {
            if html[i..].starts_with("<div") {
                let next = bytes.get(i + 4).copied();
                if matches!(next, Some(b' ' | b'>' | b'\t' | b'\n' | b'\r' | b'/')) {
                    depth += 1;
                    i += 4;
                    continue;
                }
            } else if html[i..].starts_with("</div") {
                let next = bytes.get(i + 5).copied();
                if matches!(next, Some(b'>' | b' ' | b'\t' | b'\n' | b'\r')) {
                    depth -= 1;
                    if let Some(gt) = html[i..].find('>') {
                        let end = i + gt + 1;
                        if depth <= 0 {
                            return Some(&html[open_start..end]);
                        }
                        i = end;
                        continue;
                    }
                }
            }
        }
        i += 1;
    }
    None
}

/// Find all top-level balanced `<div>` blocks inside `html` whose `class` attribute contains `class_token`.
fn find_divs_with_class<'a>(html: &'a str, class_token: &str) -> Vec<&'a str> {
    let mut out = Vec::new();
    let mut pos = 0usize;
    while let Some(rel) = html[pos..].find("<div") {
        let start = pos + rel;
        let Some(gt_rel) = html[start..].find('>') else {
            break;
        };
        let open_tag = &html[start..start + gt_rel + 1];
        if let Some(cls) = extract_attr(open_tag, "class") {
            if class_contains(&cls, class_token) {
                if let Some(block) = extract_balanced_div(html, start) {
                    out.push(block);
                    pos = start + block.len();
                    continue;
                }
            }
        }
        pos = start + gt_rel + 1;
    }
    out
}

fn find_first_div_with_class<'a>(html: &'a str, class_token: &str) -> Option<&'a str> {
    let mut pos = 0usize;
    while let Some(rel) = html[pos..].find("<div") {
        let start = pos + rel;
        let gt_rel = html[start..].find('>')?;
        let open_tag = &html[start..start + gt_rel + 1];
        if let Some(cls) = extract_attr(open_tag, "class") {
            if class_contains(&cls, class_token) {
                return extract_balanced_div(html, start);
            }
        }
        pos = start + gt_rel + 1;
    }
    None
}

fn extract_tag_inner_text_by_attr(html: &str, attr_key: &str, attr_val_token: &str) -> Option<String> {
    let mut pos = 0usize;
    while let Some(rel) = html[pos..].find('<') {
        let start = pos + rel;
        let gt_rel = html[start..].find('>')?;
        let open_tag = &html[start..start + gt_rel + 1];
        if open_tag.starts_with("</") || open_tag.starts_with("<!") {
            pos = start + gt_rel + 1;
            continue;
        }
        let matches = extract_attr(open_tag, attr_key)
            .map(|v| {
                if attr_key == "class" {
                    class_contains(&v, attr_val_token)
                } else {
                    v.trim() == attr_val_token
                }
            })
            .unwrap_or(false);
        if matches {
            let tag_name: String = open_tag[1..]
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric())
                .collect();
            let body_start = start + gt_rel + 1;
            let close_pat = format!("</{tag_name}>");
            if let Some(end_rel) = html[body_start..].find(&close_pat) {
                let inner = &html[body_start..body_start + end_rel];
                let clean = strip_html_tags(inner).trim().to_string();
                return Some(clean);
            }
        }
        pos = start + gt_rel + 1;
    }
    None
}

fn parse_first_int(s: &str) -> Option<i32> {
    let mut digits = String::new();
    for ch in s.chars() {
        if ch.is_ascii_digit() {
            digits.push(ch);
        } else if !digits.is_empty() && ch != ',' {
            break;
        }
    }
    if digits.is_empty() {
        None
    } else {
        digits.parse::<i32>().ok()
    }
}

fn extract_atlas_no(html: &str, segment: &str) -> Option<i64> {
    let marker = format!("/{segment}/");
    let pos = html.find(&marker)?;
    let rest = &html[pos + marker.len()..];
    let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
    if digits.is_empty() {
        None
    } else {
        digits.parse::<i64>().ok()
    }
}

/* ===========================
   RAYSHIFT.IO API & HTML PARSER
=========================== */

#[derive(Debug, Clone)]
struct RayshiftApiMeta {
    name: String,
    code: String,
    level: i64,
    last_login: i64,
    last_update: i64,
    guid: String,
}

#[derive(Debug, Clone)]
struct ParsedRayshiftServant {
    kind: String,
    deck_index: usize,
    slot_index: usize,
    collection_no: i64,
    title_name: String,
    level: i32,
    np_level: i32,
    hp: i32,
    atk: i32,
    fou_hp: i32,
    fou_atk: i32,
    skill_levels: Vec<i32>,
    skill_highlights: Vec<bool>,
    append_levels: Vec<i32>,
    cards: Vec<String>,
    command_codes: Vec<(usize, i64)>, // (card_index, cc_collection_no)
}

#[derive(Debug, Clone)]
struct ParsedRayshiftCe {
    kind: String,
    deck_index: usize,
    slot_index: usize,
    collection_no: i64,
    title_name: String,
    level: i32,
    hp: i32,
    atk: i32,
    mlb: bool,
}

#[derive(Debug, Clone)]
struct ParsedRayshiftPage {
    message: String,
    servants: Vec<ParsedRayshiftServant>,
    ces: Vec<ParsedRayshiftCe>,
}

fn fetch_rayshift_meta(region: &str, friend_code: &str) -> Result<RayshiftApiMeta, String> {
    let reg_lower = region.to_ascii_lowercase();
    let url = format!("{RAYSHIFT_BASE}/api/v1/support/decks/{reg_lower}/{friend_code}");
    let resp = http_client::get(
        &url,
        &[
            ("Accept", "application/json"),
            ("User-Agent", USER_AGENT),
        ],
        15,
    )
    .map_err(|e| format!("Rayshift API network error: {e}"))?;

    if resp.status == 404 {
        return Err("Friend Code not indexed on Rayshift.io yet.".to_string());
    }
    if !resp.is_success() {
        return Err(format!("Rayshift API returned HTTP {}.", resp.status));
    }

    let root: Value = serde_json::from_slice(&resp.body)
        .map_err(|e| format!("Invalid Rayshift JSON: {e}"))?;

    let status = json_i64(root.get("status"));
    if status != 0 && status != 200 {
        let msg = json_str(root.get("message"));
        return Err(if msg.is_empty() {
            format!("Rayshift returned status {status}.")
        } else {
            msg
        });
    }

    let r = root
        .get("response")
        .filter(|v| !v.is_null())
        .ok_or_else(|| "Rayshift response missing account payload.".to_string())?;

    let name = json_str(r.get("name"));
    let code_raw = json_str(r.get("code"));
    let code = if code_raw.is_empty() {
        friend_code.to_string()
    } else {
        code_raw.chars().filter(|c| c.is_ascii_digit()).collect()
    };
    let level = json_i64(r.get("level"));
    let last_login = json_i64(r.get("lastLogin"));
    let last_update = json_i64(r.get("lastUpdate"));
    let guid = json_str(r.get("guid"));

    Ok(RayshiftApiMeta {
        name,
        code,
        level,
        last_login,
        last_update,
        guid,
    })
}

fn fetch_rayshift_html(region: &str, friend_code: &str) -> Result<String, String> {
    let reg_lower = region.to_ascii_lowercase();
    let url = format!("{RAYSHIFT_BASE}/{reg_lower}/{friend_code}");
    let resp = http_client::get(
        &url,
        &[
            ("Accept", "text/html,application/xhtml+xml,*/*"),
            ("User-Agent", USER_AGENT),
        ],
        18,
    )
    .map_err(|e| format!("Rayshift page network error: {e}"))?;

    if !resp.is_success() {
        return Err(format!("Rayshift page returned HTTP {}.", resp.status));
    }
    Ok(resp.text_lossy())
}

/// Parse `id="_{Normal|Event}_{deck}_{slot}_{hash}"` or `id="_{Normal|Event}_{deck}_ce{slot}_{hash}"`.
fn parse_rayshift_slot_id(id: &str) -> Option<(String, usize, usize, bool)> {
    let trimmed = id.trim().trim_start_matches('_');
    let parts: Vec<&str> = trimmed.split('_').collect();
    if parts.len() < 3 {
        return None;
    }
    let kind = match parts[0].to_ascii_lowercase().as_str() {
        "normal" => "Normal".to_string(),
        "event" => "Event".to_string(),
        _ => return None,
    };
    let deck_index = parts[1].parse::<usize>().ok()?;
    let slot_raw = parts[2];
    let (is_ce, slot_num_str) = if let Some(stripped) = slot_raw.strip_prefix("ce") {
        (true, stripped)
    } else {
        (false, slot_raw)
    };
    let slot_index = slot_num_str.parse::<usize>().ok()?;
    Some((kind, deck_index, slot_index, is_ce))
}

fn parse_stat_and_fou(section: &str, label: &str) -> (i32, i32) {
    let Some(pos) = section.find(label) else {
        return (0, 0);
    };
    let after = &section[pos + label.len()..];
    // Look for `<span ...>VALUE</span>` first
    if let Some(span_rel) = after.find("<span") {
        // Ensure we don't jump past the next label (e.g. from HP into ATK)
        let prefix = &after[..span_rel];
        if !prefix.contains("ATK") && !prefix.contains("HP") {
            let span_start = span_rel;
            if let Some(gt_rel) = after[span_start..].find('>') {
                let open_tag = &after[span_start..span_start + gt_rel + 1];
                let fou = extract_attr(open_tag, "alt")
                    .and_then(|a| parse_first_int(&a))
                    .map(|raw| if raw <= 200 { raw * 10 } else { raw })
                    .unwrap_or(0);
                let body_start = span_start + gt_rel + 1;
                if let Some(end_rel) = after[body_start..].find("</span>") {
                    let val_text = strip_html_tags(&after[body_start..body_start + end_rel]);
                    let val = parse_first_int(&val_text).unwrap_or(0);
                    return (val, fou);
                }
            }
        }
    }
    let val = parse_first_int(after).unwrap_or(0);
    (val, 0)
}

fn parse_append_numbers(section: &str) -> Vec<(i32, bool)> {
    let mut out = Vec::new();
    let mut pos = 0usize;
    while let Some(rel) = section[pos..].find('<') {
        let start = pos + rel;
        let Some(gt_rel) = section[start..].find('>') else {
            break;
        };
        let open_tag = &section[start..start + gt_rel + 1];
        if !open_tag.starts_with("</") {
            if let Some(cls) = extract_attr(open_tag, "class") {
                if class_contains(&cls, "append-number") {
                    let highlighted = class_contains(&cls, "card-highlight");
                    let tag_name: String = open_tag[1..]
                        .chars()
                        .take_while(|c| c.is_ascii_alphanumeric())
                        .collect();
                    let body_start = start + gt_rel + 1;
                    let close_pat = format!("</{tag_name}>");
                    if let Some(end_rel) = section[body_start..].find(&close_pat) {
                        let raw_text =
                            strip_html_tags(&section[body_start..body_start + end_rel]);
                        let t = raw_text.trim();
                        let val = if t.is_empty() || t == "—" || t == "-" || t == "–" {
                            0
                        } else {
                            parse_first_int(t).unwrap_or(0)
                        };
                        out.push((val, highlighted));
                        pos = body_start + end_rel + close_pat.len();
                        continue;
                    }
                }
            }
        }
        pos = start + gt_rel + 1;
    }
    out
}

fn is_html_void_tag(tag: &str) -> bool {
    matches!(
        tag,
        "area"
            | "base"
            | "br"
            | "col"
            | "embed"
            | "hr"
            | "img"
            | "input"
            | "link"
            | "meta"
            | "param"
            | "source"
            | "track"
            | "wbr"
    )
}

/// Parse direct child slots inside Rayshift's `<div class="command-codes">...</div>`.
/// Each direct child element corresponds to one card slot (`0..5`), preserving exact
/// card alignment when empty placeholders (`<div class="cc-empty">`, `<span>`, etc.)
/// appear between engraved `<a href=".../command-code/<id>">` links.
fn parse_command_codes_container(container_div: &str) -> Vec<(usize, i64)> {
    let Some(open_end) = container_div.find('>') else {
        return Vec::new();
    };
    let after_open = &container_div[open_end + 1..];
    let inner = after_open.strip_suffix("</div>").unwrap_or(after_open);

    let mut out: Vec<(usize, i64)> = Vec::new();
    let mut pos = 0usize;
    let mut depth = 0usize;
    let mut child_start: Option<usize> = None;
    let mut slot_idx = 0usize;

    while pos < inner.len() && slot_idx < 5 {
        let Some(rel) = inner[pos..].find('<') else {
            break;
        };
        let tag_start = pos + rel;

        // Skip HTML comments
        if inner[tag_start..].starts_with("<!--") {
            if let Some(end_rel) = inner[tag_start + 4..].find("-->") {
                pos = tag_start + 4 + end_rel + 3;
                continue;
            } else {
                break;
            }
        }

        let Some(gt_rel) = inner[tag_start..].find('>') else {
            break;
        };
        let tag_end = tag_start + gt_rel + 1;
        let tag_text = &inner[tag_start..tag_end];

        if tag_text.starts_with("<!") {
            pos = tag_end;
            continue;
        }

        if tag_text.starts_with("</") {
            if depth > 0 {
                depth -= 1;
                if depth == 0 {
                    if let Some(start) = child_start.take() {
                        let child_slice = &inner[start..tag_end];
                        if let Some(cc_no) = extract_atlas_no(child_slice, "command-code") {
                            out.push((slot_idx, cc_no));
                        }
                        slot_idx += 1;
                    }
                }
            }
            pos = tag_end;
            continue;
        }

        let tag_name: String = tag_text[1..]
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric())
            .map(|c| c.to_ascii_lowercase())
            .collect();
        let self_closing = tag_text.ends_with("/>") || is_html_void_tag(&tag_name);

        if depth == 0 {
            if self_closing {
                if let Some(cc_no) = extract_atlas_no(tag_text, "command-code") {
                    out.push((slot_idx, cc_no));
                }
                slot_idx += 1;
            } else {
                child_start = Some(tag_start);
                depth = 1;
            }
        } else if !self_closing {
            depth += 1;
        }

        pos = tag_end;
    }

    out
}

fn parse_command_cards_and_codes(card_html: &str) -> (Vec<String>, Vec<(usize, i64)>) {
    let mut card_positions: Vec<(usize, String)> = Vec::new();
    let mut pos = 0usize;
    while let Some(rel) = card_html[pos..].find('<') {
        let start = pos + rel;
        let Some(gt_rel) = card_html[start..].find('>') else {
            break;
        };
        let open_tag = &card_html[start..start + gt_rel + 1];
        if !open_tag.starts_with("</") {
            if let Some(cls) = extract_attr(open_tag, "class") {
                if class_contains(&cls, "cc-q") {
                    card_positions.push((start, "quick".to_string()));
                } else if class_contains(&cls, "cc-a") {
                    card_positions.push((start, "arts".to_string()));
                } else if class_contains(&cls, "cc-b") {
                    card_positions.push((start, "buster".to_string()));
                }
            }
        }
        pos = start + gt_rel + 1;
        if card_positions.len() >= 5 {
            break;
        }
    }

    let cards: Vec<String> = card_positions.iter().map(|(_, c)| c.clone()).collect();
    let mut command_codes: Vec<(usize, i64)> = Vec::new();

    // Primary Rayshift layout: sibling `<div class="command-codes">...</div>` containing up to 5 slots.
    if let Some(cc_div) = find_first_div_with_class(card_html, "command-codes") {
        command_codes = parse_command_codes_container(cc_div);
    }

    // Inline fallback: `<div class="cc-a"><a href=".../command-code/95">...`
    if command_codes.is_empty() {
        if !card_positions.is_empty() {
            for (idx, (start_pos, _)) in card_positions.iter().enumerate() {
                let end_pos = card_positions
                    .get(idx + 1)
                    .map(|(p, _)| *p)
                    .unwrap_or(card_html.len());
                let slice = &card_html[*start_pos..end_pos];
                if let Some(cc_no) = extract_atlas_no(slice, "command-code") {
                    command_codes.push((idx, cc_no));
                }
            }
        } else {
            // Fallback if command codes appear without cc-q/cc-a/cc-b classes
            let marker = "/command-code/";
            let mut search_pos = 0usize;
            let mut idx = 0usize;
            while let Some(rel) = card_html[search_pos..].find(marker) {
                let rest = &card_html[search_pos + rel + marker.len()..];
                let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
                if let Ok(cc_no) = digits.parse::<i64>() {
                    command_codes.push((idx, cc_no));
                    idx += 1;
                }
                search_pos += rel + marker.len();
            }
        }
    }

    (cards, command_codes)
}

fn parse_rayshift_html(html: &str) -> ParsedRayshiftPage {
    let custom_msg = extract_tag_inner_text_by_attr(html, "id", "custom-message")
        .unwrap_or_default();
    let desc_msg = extract_tag_inner_text_by_attr(html, "class", "player-description")
        .unwrap_or_default();
    let message = if !custom_msg.is_empty() {
        custom_msg
    } else {
        desc_msg
    };

    // Iterate over every `support-full-view` block (Main Deck 1-3, Event Deck 1-3),
    // skipping `support-half-view` and deduplicating by `(kind, deck_index, slot_index)`.
    let full_views = find_divs_with_class(html, "support-full-view");
    let scopes: Vec<&str> = if !full_views.is_empty() {
        full_views
    } else if let Some(half_pos) = html.find("support-half-view") {
        vec![&html[..half_pos]]
    } else {
        vec![html]
    };

    let mut seen_servants: HashSet<(String, usize, usize)> = HashSet::new();
    let mut servants = Vec::new();
    for scope_html in &scopes {
        for card in find_divs_with_class(scope_html, "svt-card") {
            let Some(inner) = find_first_div_with_class(card, "card-inner") else {
                continue;
            };
            let inner_open = inner.find('>').map(|gt| &inner[..=gt]).unwrap_or("");
            let Some(id_attr) = extract_attr(inner_open, "id") else {
                continue;
            };
            let Some((kind, deck_index, slot_index, is_ce)) = parse_rayshift_slot_id(&id_attr) else {
                continue;
            };
            if is_ce {
                continue;
            }
            if !seen_servants.insert((kind.clone(), deck_index, slot_index)) {
                continue;
            }

            let Some(collection_no) = extract_atlas_no(card, "servant") else {
                continue;
            };
            let title_name = extract_attr(inner_open, "title")
                .or_else(|| extract_attr(card, "title"))
                .unwrap_or_default();

            let (cards, command_codes) = parse_command_cards_and_codes(card);

            let main_skills = find_first_div_with_class(card, "skill-levels-main")
                .map(parse_append_numbers)
                .unwrap_or_default();
            let mut skill_levels: Vec<i32> = main_skills.iter().map(|(lv, _)| *lv).collect();
            let mut skill_highlights: Vec<bool> = main_skills.iter().map(|(_, hi)| *hi).collect();
            while skill_levels.len() < 3 {
                skill_levels.push(0);
                skill_highlights.push(false);
            }
            skill_levels.truncate(3);
            skill_highlights.truncate(3);

            let np_level = extract_tag_inner_text_by_attr(card, "class", "np-level")
                .and_then(|t| parse_first_int(&t))
                .unwrap_or(1)
                .clamp(1, 5);

            let alt_skills = find_first_div_with_class(card, "skill-levels-alt")
                .map(parse_append_numbers)
                .unwrap_or_default();
            let append_levels: Vec<i32> = alt_skills.into_iter().take(5).map(|(lv, _)| lv).collect();

            let level = extract_tag_inner_text_by_attr(card, "class", "servant-level")
                .and_then(|t| parse_first_int(&t))
                .unwrap_or(0);

            let (hp, fou_hp, atk, fou_atk) =
                if let Some(hp_atk_div) = find_first_div_with_class(card, "servant-hp-atk") {
                    let (hp, fou_hp) = parse_stat_and_fou(hp_atk_div, "HP");
                    let (atk, fou_atk) = parse_stat_and_fou(hp_atk_div, "ATK");
                    (hp, fou_hp, atk, fou_atk)
                } else {
                    (0, 0, 0, 0)
                };

            servants.push(ParsedRayshiftServant {
                kind,
                deck_index,
                slot_index,
                collection_no,
                title_name,
                level,
                np_level,
                hp,
                atk,
                fou_hp,
                fou_atk,
                skill_levels,
                skill_highlights,
                append_levels,
                cards,
                command_codes,
            });
        }
    }

    let mut seen_ces: HashSet<(String, usize, usize)> = HashSet::new();
    let mut ces = Vec::new();
    for scope_html in &scopes {
        for ce_card in find_divs_with_class(scope_html, "craft-essence") {
            let Some(inner) = find_first_div_with_class(ce_card, "craft-essence-inner") else {
                continue;
            };
            let inner_open = inner.find('>').map(|gt| &inner[..=gt]).unwrap_or("");
            let Some(id_attr) = extract_attr(inner_open, "id") else {
                continue;
            };
            let Some((kind, deck_index, slot_index, is_ce)) = parse_rayshift_slot_id(&id_attr) else {
                continue;
            };
            if !is_ce {
                continue;
            }
            if !seen_ces.insert((kind.clone(), deck_index, slot_index)) {
                continue;
            }
            let Some(collection_no) = extract_atlas_no(ce_card, "craft-essence") else {
                continue;
            };
            let title_name = extract_attr(inner_open, "title")
                .or_else(|| extract_attr(ce_card, "title"))
                .unwrap_or_default();
            let mlb = ce_card.contains("mlb-icon");

            let plain = strip_html_tags(ce_card);
            let level = plain
                .find("Lv.")
                .or_else(|| plain.find("Lv"))
                .and_then(|p| parse_first_int(&plain[p..]))
                .unwrap_or(0);
            let (hp, _) = parse_stat_and_fou(ce_card, "HP");
            let (atk, _) = parse_stat_and_fou(ce_card, "ATK");

            ces.push(ParsedRayshiftCe {
                kind,
                deck_index,
                slot_index,
                collection_no,
                title_name,
                level,
                hp,
                atk,
                mlb,
            });
        }
    }

    ParsedRayshiftPage {
        message,
        servants,
        ces,
    }
}

fn deck_bit_for(kind: &str, deck_index: usize) -> u32 {
    match (kind, deck_index) {
        ("Normal", 1) => 1,
        ("Normal", 2) => 2,
        ("Normal", 3) => 4,
        ("Event", 1) => 8,
        ("Event", 2) => 16,
        ("Event", 3) => 32,
        _ => 1u32 << ((deck_index.saturating_sub(1)).min(30) as u32),
    }
}

/* ===========================
   ATLAS ACADEMY API & CACHES
=========================== */

fn atlas_lang_query(region: &str) -> &'static str {
    if region == "NA" {
        ""
    } else {
        "?lang=en"
    }
}

fn atlas_get_json(url: &str, timeout_secs: u64) -> Result<Value, String> {
    http_client::get_json_stream::<Value>(
        url,
        &[
            ("Accept", "application/json"),
            ("User-Agent", USER_AGENT),
        ],
        timeout_secs,
    )
}

fn extract_sorted_asset_urls(map_opt: Option<&Value>) -> Vec<String> {
    let Some(Value::Object(map)) = map_opt else {
        return Vec::new();
    };
    let mut entries: Vec<(i64, String)> = map
        .iter()
        .filter_map(|(k, v)| {
            let url = v.as_str()?.trim();
            if url.is_empty() {
                return None;
            }
            let sort_key = k.parse::<i64>().unwrap_or(999);
            Some((sort_key, url.to_string()))
        })
        .collect();
    entries.sort_by_key(|(k, _)| *k);
    entries.into_iter().map(|(_, u)| u).collect()
}

fn first_asset_url(map_opt: Option<&Value>) -> String {
    extract_sorted_asset_urls(map_opt)
        .into_iter()
        .next()
        .unwrap_or_default()
}

fn format_scaled_f64(raw: f64, divisor: f64, suffix: &str) -> String {
    let val = if divisor > 0.0 { raw / divisor } else { raw };
    let rounded = (val * 100.0).round() / 100.0;
    let mut s = if (rounded - rounded.round()).abs() < 1e-6 {
        format!("{}", rounded.round() as i64)
    } else {
        let tmp = format!("{rounded:.2}");
        tmp.trim_end_matches('0').trim_end_matches('.').to_string()
    };
    if !suffix.is_empty() {
        s.push_str(suffix);
    }
    s
}

fn sval_number(sval: &Value, key: &str) -> Option<f64> {
    sval.get(key).and_then(|v| {
        v.as_f64()
            .or_else(|| v.as_i64().map(|n| n as f64))
            .or_else(|| v.as_str().and_then(|s| s.trim().parse::<f64>().ok()))
    })
}

/// Resolve Atlas Academy template placeholders such as `{{1:Value:m}}%` or `{{1:Value:y}}%`
/// using the skill's `functions[].svals` array. Never leaves raw `{{...}}` syntax in output.
fn resolve_atlas_detail_placeholders(detail: &str, functions: &[Value]) -> String {
    if !detail.contains("{{") {
        return detail.to_string();
    }

    let mut out = String::with_capacity(detail.len() + 16);
    let mut pos = 0usize;

    while let Some(open_rel) = detail[pos..].find("{{") {
        let open_idx = pos + open_rel;
        out.push_str(&detail[pos..open_idx]);

        let after_open = open_idx + 2;
        let Some(close_rel) = detail[after_open..].find("}}") else {
            // Malformed unclosed `{{`: drop the braces cleanly
            pos = after_open;
            break;
        };
        let token = detail[after_open..after_open + close_rel].trim();
        let after_close = after_open + close_rel + 2;
        let next_has_pct = detail[after_close..].starts_with('%')
            || detail[after_close..].starts_with('％');

        let parts: Vec<&str> = token.split(':').map(|s| s.trim()).collect();
        let func_idx = parts
            .first()
            .and_then(|s| s.parse::<usize>().ok())
            .and_then(|n| n.checked_sub(1));
        let field = parts.get(1).copied().unwrap_or("Value");
        let modifier = parts.get(2).copied().unwrap_or("");

        let resolved = func_idx.and_then(|idx| {
            let func = functions.get(idx)?;
            let svals = func.get("svals").and_then(|s| s.as_array())?;
            let first = sval_number(svals.first()?, field)?;
            let last = sval_number(svals.last()?, field).unwrap_or(first);
            let func_type = json_str(func.get("funcType"));

            let (divisor, is_pct) = match modifier {
                "y" => {
                    // Atlas Academy `gainNp` uses hundredths of a percent (1000..2000 -> 10%..20%),
                    // while compact fixtures may use tenths (100..200 -> 10%..20%).
                    let div = if first.abs() >= 500.0 || last.abs() >= 500.0 {
                        100.0
                    } else if func_type.starts_with("gainNp") || func_type.starts_with("lossNp") {
                        10.0
                    } else {
                        100.0
                    };
                    (div, true)
                }
                "m" => (10.0, true),
                _ if field.eq_ignore_ascii_case("Rate") => (10.0, true),
                _ if func_type.starts_with("gainNp") && field.eq_ignore_ascii_case("Value") => {
                    let div = if first.abs() >= 500.0 || last.abs() >= 500.0 {
                        100.0
                    } else {
                        10.0
                    };
                    (div, true)
                }
                _ => (1.0, false),
            };

            let suffix = if is_pct && !next_has_pct { "%" } else { "" };
            let f_str = format_scaled_f64(first, divisor, "");
            let l_str = format_scaled_f64(last, divisor, "");
            if f_str == l_str {
                Some(format!("{f_str}{suffix}"))
            } else {
                Some(format!("{f_str}–{l_str}{suffix}"))
            }
        });

        if let Some(val_str) = resolved {
            out.push_str(&val_str);
        }
        pos = after_close;
    }

    out.push_str(&detail[pos..]);
    out
}

fn clean_func_label(func: &Value, fallback: &str) -> String {
    let buff_name = func
        .get("buffs")
        .and_then(|b| b.as_array())
        .and_then(|arr| arr.first())
        .map(|b| json_str(b.get("name")))
        .unwrap_or_default()
        .replace('\n', " ");
    let buff_trimmed = buff_name.trim();
    if !buff_trimmed.is_empty() && !buff_trimmed.eq_ignore_ascii_case("none") && buff_trimmed != "なし" {
        return sanitize_fgo_name(buff_trimmed);
    }

    let popup = json_str(func.get("funcPopupText")).replace('\n', " ");
    let popup_trimmed = popup.trim();
    if !popup_trimmed.is_empty()
        && !popup_trimmed.eq_ignore_ascii_case("none")
        && popup_trimmed != "なし"
    {
        return sanitize_fgo_name(popup_trimmed);
    }

    fallback.to_string()
}

#[derive(Clone, Copy)]
enum MultiplierMetric {
    ValuePermillePct,
    ValueNpGaugePct,
    ValueFlat,
    RatePermillePct,
    CountHits,
}

fn classify_func_multiplier(func: &Value) -> Option<(String, MultiplierMetric)> {
    let func_type = json_str(func.get("funcType"));
    let ft = func_type.as_str();

    // Skip enemy-AI charge bars and purely cosmetic/non-numeric helpers
    if matches!(
        ft,
        "" | "none" | "hastenNpturn" | "changeCommandCardType" | "subState" | "moveToLastSubmember"
    ) {
        return None;
    }

    if ft.starts_with("damageNp") {
        return Some(("NP Damage".to_string(), MultiplierMetric::ValuePermillePct));
    }
    if ft.starts_with("gainNp") {
        return Some(("NP Charge".to_string(), MultiplierMetric::ValueNpGaugePct));
    }
    if ft == "lossNp" {
        return Some(("NP Drain".to_string(), MultiplierMetric::ValueNpGaugePct));
    }
    if ft == "gainStar" {
        return Some(("C. Stars".to_string(), MultiplierMetric::ValueFlat));
    }
    if ft == "lossStar" {
        return Some(("C. Star Loss".to_string(), MultiplierMetric::ValueFlat));
    }
    if ft == "gainHp" {
        return Some(("HP Recovery".to_string(), MultiplierMetric::ValueFlat));
    }
    if ft == "gainHpPer" {
        return Some(("HP Recovery".to_string(), MultiplierMetric::ValuePermillePct));
    }
    if ft == "lossHp" || ft == "lossHpSafe" {
        return Some(("HP Demerit".to_string(), MultiplierMetric::ValueFlat));
    }
    if ft == "instantDeath" {
        return Some((
            "Instant Death Chance".to_string(),
            MultiplierMetric::RatePermillePct,
        ));
    }

    if ft == "addState" || ft == "addStateShort" {
        let buff = func
            .get("buffs")
            .and_then(|b| b.as_array())
            .and_then(|arr| arr.first());
        let buff_type = buff.map(|b| json_str(b.get("type"))).unwrap_or_default();
        let bt = buff_type.as_str();
        let label = clean_func_label(func, "Effect");

        let has_value = func
            .get("svals")
            .and_then(|s| s.as_array())
            .and_then(|arr| arr.first())
            .and_then(|s0| sval_number(s0, "Value"))
            .is_some_and(|v| v.abs() > 0.0);

        if matches!(bt, "regainNp") {
            return Some((label, MultiplierMetric::ValueNpGaugePct));
        }
        if matches!(
            bt,
            "regainHp"
                | "regainStar"
                | "guts"
                | "upMaxhp"
                | "downMaxhp"
                | "addDamage"
                | "subDamage"
                | "damagePlus"
                | "damageMinus"
                | "poison"
                | "burn"
                | "curse"
        ) && has_value
        {
            return Some((label, MultiplierMetric::ValueFlat));
        }
        if matches!(bt, "specialInvincible" | "invincible" | "avoidance") && !has_value {
            return Some((label, MultiplierMetric::CountHits));
        }
        if has_value {
            return Some((label, MultiplierMetric::ValuePermillePct));
        }
        // Chance-based status effects (Stun, Charm, Skill Seal, etc.)
        return Some((label, MultiplierMetric::RatePermillePct));
    }

    None
}

fn format_metric_from_sval(sval: &Value, metric: MultiplierMetric) -> Option<String> {
    match metric {
        MultiplierMetric::ValuePermillePct => {
            let v = sval_number(sval, "Value")?;
            if v.abs() < 1e-6 {
                return None;
            }
            Some(format_scaled_f64(v, 10.0, "%"))
        }
        MultiplierMetric::ValueNpGaugePct => {
            let v = sval_number(sval, "Value")?;
            if v.abs() < 1e-6 {
                return None;
            }
            let div = if v.abs() >= 500.0 { 100.0 } else { 10.0 };
            Some(format_scaled_f64(v, div, "%"))
        }
        MultiplierMetric::ValueFlat => {
            let v = sval_number(sval, "Value")?;
            if v.abs() < 1e-6 {
                return None;
            }
            Some(format_scaled_f64(v, 1.0, ""))
        }
        MultiplierMetric::RatePermillePct => {
            let r = sval_number(sval, "Rate")?;
            if r.abs() < 1e-6 {
                return None;
            }
            Some(format_scaled_f64(r, 10.0, "%"))
        }
        MultiplierMetric::CountHits => {
            let c = sval_number(sval, "Count")?;
            if c <= 0.0 {
                return None;
            }
            Some(format!("{}×", c.round() as i64))
        }
    }
}

fn series_varies(values: &[String]) -> bool {
    values.first().is_some_and(|first| values.iter().any(|v| v != first))
}

fn push_unique_multiplier(rows: &mut Vec<FgoMultiplierRow>, row: FgoMultiplierRow) {
    if rows.len() >= 6 || row.values.is_empty() {
        return;
    }
    if !rows.iter().any(|r| {
        r.scaling == row.scaling && r.label == row.label && r.values == row.values
    }) {
        rows.push(row);
    }
}

fn extract_skill_multipliers(functions: &[Value]) -> Vec<FgoMultiplierRow> {
    let mut rows: Vec<FgoMultiplierRow> = Vec::new();
    for func in functions {
        let Some((label, metric)) = classify_func_multiplier(func) else {
            continue;
        };
        let Some(svals) = func.get("svals").and_then(|s| s.as_array()) else {
            continue;
        };
        if svals.len() < 2 {
            continue;
        }
        let formatted: Vec<String> = svals
            .iter()
            .take(10)
            .filter_map(|sv| format_metric_from_sval(sv, metric))
            .collect();
        if formatted.len() != svals.len().min(10) {
            continue;
        }
        // For Rate/Count metrics on skills, only show if they actually scale across Lv.1..10
        if matches!(
            metric,
            MultiplierMetric::RatePermillePct | MultiplierMetric::CountHits
        ) && !series_varies(&formatted)
        {
            continue;
        }
        push_unique_multiplier(
            &mut rows,
            FgoMultiplierRow {
                label,
                values: formatted,
                scaling: "lv".to_string(),
            },
        );
    }
    rows
}

fn extract_np_multipliers(functions: &[Value]) -> Vec<FgoMultiplierRow> {
    let mut rows: Vec<FgoMultiplierRow> = Vec::new();
    for func in functions {
        let Some((label, metric)) = classify_func_multiplier(func) else {
            continue;
        };
        let Some(svals) = func.get("svals").and_then(|s| s.as_array()) else {
            continue;
        };
        if svals.is_empty() {
            continue;
        }

        let np_vals: Vec<String> = svals
            .iter()
            .take(5)
            .filter_map(|sv| format_metric_from_sval(sv, metric))
            .collect();

        let oc_svals: Vec<&Value> = [
            svals.first(),
            func.get("svals2").and_then(|s| s.as_array()).and_then(|a| a.first()),
            func.get("svals3").and_then(|s| s.as_array()).and_then(|a| a.first()),
            func.get("svals4").and_then(|s| s.as_array()).and_then(|a| a.first()),
            func.get("svals5").and_then(|s| s.as_array()).and_then(|a| a.first()),
        ]
        .into_iter()
        .flatten()
        .collect();
        let oc_vals: Vec<String> = oc_svals
            .iter()
            .filter_map(|sv| format_metric_from_sval(sv, metric))
            .collect();

        let func_type = json_str(func.get("funcType"));
        let np_varies = np_vals.len() >= 2 && series_varies(&np_vals);
        let oc_varies = oc_vals.len() >= 2 && series_varies(&oc_vals);

        if np_varies || (func_type.starts_with("damageNp") && !np_vals.is_empty()) {
            push_unique_multiplier(
                &mut rows,
                FgoMultiplierRow {
                    label: label.clone(),
                    values: np_vals,
                    scaling: "np".to_string(),
                },
            );
        }
        if oc_varies {
            push_unique_multiplier(
                &mut rows,
                FgoMultiplierRow {
                    label: label.clone(),
                    values: oc_vals,
                    scaling: "oc".to_string(),
                },
            );
        }

        // Special ATK NP modifier (`Correction` in damageNpIndividual / damageNpStateIndividual)
        if func_type.starts_with("damageNp") {
            let corr_oc: Vec<String> = oc_svals
                .iter()
                .filter_map(|sv| {
                    let c = sval_number(sv, "Correction")?;
                    if c > 0.0 {
                        Some(format_scaled_f64(c, 10.0, "%"))
                    } else {
                        None
                    }
                })
                .collect();
            let corr_np: Vec<String> = svals
                .iter()
                .take(5)
                .filter_map(|sv| {
                    let c = sval_number(sv, "Correction")?;
                    if c > 0.0 {
                        Some(format_scaled_f64(c, 10.0, "%"))
                    } else {
                        None
                    }
                })
                .collect();

            if corr_oc.len() >= 2 && series_varies(&corr_oc) {
                push_unique_multiplier(
                    &mut rows,
                    FgoMultiplierRow {
                        label: "Special ATK Mod".to_string(),
                        values: corr_oc,
                        scaling: "oc".to_string(),
                    },
                );
            } else if corr_np.len() >= 2 && series_varies(&corr_np) {
                push_unique_multiplier(
                    &mut rows,
                    FgoMultiplierRow {
                        label: "Special ATK Mod".to_string(),
                        values: corr_np,
                        scaling: "np".to_string(),
                    },
                );
            }
        }
    }
    rows
}

fn parse_nice_servant(v: &Value, region: &str) -> Option<CachedServantDetail> {
    let collection_no = json_i64(v.get("collectionNo"));
    if collection_no <= 0 {
        return None;
    }
    let id = json_i64(v.get("id"));
    let name = json_str(v.get("name"));
    let original_name = {
        let orig = json_str(v.get("originalName"));
        if orig.is_empty() {
            name.clone()
        } else {
            orig
        }
    };
    let class_name = format_class_name(&json_str(v.get("className")));
    let rarity = json_u8(v.get("rarity"));
    let cost = json_i32(v.get("cost"));
    let attribute = format_attribute(&json_str(v.get("attribute")));
    let gender = title_case_word(&json_str(v.get("gender")));
    let atk_base = json_i32(v.get("atkBase"));
    let atk_max = json_i32(v.get("atkMax"));
    let hp_base = json_i32(v.get("hpBase"));
    let hp_max = json_i32(v.get("hpMax"));
    let lv_max = json_i32(v.get("lvMax"));

    let cards: Vec<String> = v
        .get("cards")
        .and_then(|c| c.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|c| c.as_str().map(normalize_card))
                .collect()
        })
        .unwrap_or_default();

    let extra = v.get("extraAssets").unwrap_or(&Value::Null);
    let faces = extract_sorted_asset_urls(extra.pointer("/faces/ascension"));
    let face_url = faces
        .get(1)
        .or_else(|| faces.first())
        .cloned()
        .unwrap_or_default();
    let ascension_urls = extract_sorted_asset_urls(extra.pointer("/charaGraph/ascension"));
    let portrait_url = ascension_urls
        .last()
        .cloned()
        .unwrap_or_else(|| face_url.clone());
    let narrows = extract_sorted_asset_urls(extra.pointer("/narrowFigure/ascension"));
    let narrow_url = narrows.last().or_else(|| narrows.first()).cloned().unwrap_or_default();

    // Pick highest priority upgraded skill per num (1..=3)
    let mut skills_by_num: HashMap<i32, Vec<&Value>> = HashMap::new();
    if let Some(arr) = v.get("skills").and_then(|s| s.as_array()) {
        for sk in arr {
            let num = json_i32(sk.get("num"));
            if (1..=3).contains(&num) {
                skills_by_num.entry(num).or_default().push(sk);
            }
        }
    }
    let mut skills: Vec<CachedServantSkill> = Vec::new();
    for num in 1..=3 {
        if let Some(mut list) = skills_by_num.remove(&num) {
            let has_multiple = list.len() > 1;
            list.sort_by_key(|sk| {
                (
                    json_i64(sk.get("priority")),
                    json_i64(sk.get("strengthStatus")),
                    json_i64(sk.get("id")),
                )
            });
            if let Some(best) = list.last() {
                let cooldowns: Vec<i32> = best
                    .get("coolDown")
                    .and_then(|c| c.as_array())
                    .map(|arr| arr.iter().map(|x| json_i32(Some(x))).collect())
                    .unwrap_or_default();
                let strength_status = json_i64(best.get("strengthStatus"));
                let funcs = best
                    .get("functions")
                    .and_then(|f| f.as_array())
                    .map(|a| a.as_slice())
                    .unwrap_or(&[]);
                let raw_detail = {
                    let d = json_str(best.get("detail"));
                    if d.is_empty() {
                        json_str(best.get("unmodifiedDetail"))
                    } else {
                        d
                    }
                };
                let resolved_detail = resolve_atlas_detail_placeholders(&raw_detail, funcs);
                let multipliers = extract_skill_multipliers(funcs);
                skills.push(CachedServantSkill {
                    num,
                    name: sanitize_fgo_name(&json_str(best.get("name"))),
                    upgraded: has_multiple || strength_status >= 2,
                    cooldowns,
                    icon_url: json_str(best.get("icon")),
                    detail: sanitize_fgo_text(&resolved_detail),
                    multipliers,
                });
            }
        }
    }

    // Append skills (`appendPassive`)
    let mut append_skills: Vec<FgoAppendSkill> = v
        .get("appendPassive")
        .and_then(|a| a.as_array())
        .map(|arr| {
            arr.iter()
                .enumerate()
                .map(|(i, item)| {
                    let num = {
                        let n = json_i32(item.get("num"));
                        if n > 0 {
                            n
                        } else {
                            (i + 1) as i32
                        }
                    };
                    let sk = item.get("skill").unwrap_or(item);
                    let funcs = sk
                        .get("functions")
                        .and_then(|f| f.as_array())
                        .map(|a| a.as_slice())
                        .unwrap_or(&[]);
                    let raw_detail = {
                        let d = json_str(sk.get("detail"));
                        if d.is_empty() {
                            json_str(sk.get("unmodifiedDetail"))
                        } else {
                            d
                        }
                    };
                    let resolved_detail = resolve_atlas_detail_placeholders(&raw_detail, funcs);
                    FgoAppendSkill {
                        num,
                        name: sanitize_fgo_name(&json_str(sk.get("name"))),
                        level: 0,
                        icon_url: json_str(sk.get("icon")),
                        detail: sanitize_fgo_text(&resolved_detail),
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    append_skills.sort_by_key(|a| a.num);

    // Class passive skills (`classPassive`)
    let passive_skills: Vec<FgoServantSkill> = v
        .get("classPassive")
        .and_then(|p| p.as_array())
        .map(|arr| {
            arr.iter()
                .enumerate()
                .map(|(i, sk)| {
                    let funcs = sk
                        .get("functions")
                        .and_then(|f| f.as_array())
                        .map(|a| a.as_slice())
                        .unwrap_or(&[]);
                    let raw_detail = {
                        let d = json_str(sk.get("detail"));
                        if d.is_empty() {
                            json_str(sk.get("unmodifiedDetail"))
                        } else {
                            d
                        }
                    };
                    let resolved_detail = resolve_atlas_detail_placeholders(&raw_detail, funcs);
                    FgoServantSkill {
                        num: (i + 1) as i32,
                        name: sanitize_fgo_name(&json_str(sk.get("name"))),
                        level: 1,
                        upgraded: false,
                        cooldown: 0,
                        icon_url: json_str(sk.get("icon")),
                        detail: sanitize_fgo_text(&resolved_detail),
                        multipliers: Vec::new(),
                    }
                })
                .collect()
        })
        .unwrap_or_default();

    // Latest priority Noble Phantasm
    let noble_phantasm = v
        .get("noblePhantasms")
        .and_then(|n| n.as_array())
        .and_then(|arr| {
            let mut candidates: Vec<&Value> = arr.iter().collect();
            candidates.sort_by_key(|np| {
                (
                    json_i64(np.get("priority")),
                    json_i64(np.get("strengthStatus")),
                    json_i64(np.get("id")),
                )
            });
            candidates.last().copied()
        })
        .map(|np| {
            let funcs = np
                .get("functions")
                .and_then(|f| f.as_array())
                .map(|a| a.as_slice())
                .unwrap_or(&[]);
            let raw_detail = {
                let d = json_str(np.get("detail"));
                if d.is_empty() {
                    json_str(np.get("unmodifiedDetail"))
                } else {
                    d
                }
            };
            let resolved_detail = resolve_atlas_detail_placeholders(&raw_detail, funcs);
            let multipliers = extract_np_multipliers(funcs);
            FgoNoblePhantasm {
                name: sanitize_fgo_name(&json_str(np.get("name"))),
                card: normalize_card(&json_str(np.get("card"))),
                rank: json_str(np.get("rank")),
                np_type: sanitize_fgo_name(&json_str(np.get("type"))),
                level: 1,
                detail: sanitize_fgo_text(&resolved_detail),
                multipliers,
            }
        });

    Some(CachedServantDetail {
        detail_schema_v: SERVANT_DETAIL_SCHEMA_V,
        id,
        collection_no,
        name: sanitize_fgo_name(&name),
        original_name,
        class_name,
        rarity,
        cost,
        attribute,
        gender,
        atk_base,
        atk_max,
        hp_base,
        hp_max,
        lv_max,
        cards,
        face_url,
        portrait_url,
        ascension_urls,
        narrow_url,
        skills,
        append_skills,
        passive_skills,
        noble_phantasm,
        atlas_url: format!("{ATLAS_DB_BASE}/{region}/servant/{collection_no}"),
    })
}

fn parse_nice_equip(v: &Value, region: &str) -> Option<CachedEquipDetail> {
    let collection_no = json_i64(v.get("collectionNo"));
    if collection_no <= 0 {
        return None;
    }
    let name = json_str(v.get("name"));
    let rarity = json_u8(v.get("rarity"));
    let extra = v.get("extraAssets").unwrap_or(&Value::Null);
    let face_url = first_asset_url(extra.pointer("/faces/equip"));
    let portrait_url = {
        let p = first_asset_url(extra.pointer("/charaGraph/equip"));
        if p.is_empty() {
            face_url.clone()
        } else {
            p
        }
    };

    let mut effect = String::new();
    let mut mlb_effect = String::new();
    if let Some(arr) = v.get("skills").and_then(|s| s.as_array()) {
        for sk in arr {
            let detail = json_str(sk.get("detail"));
            if detail.is_empty() {
                continue;
            }
            let cond_lb = json_i64(sk.get("condLimitCount"));
            if cond_lb >= 4 {
                mlb_effect = detail;
            } else if effect.is_empty() {
                effect = detail;
            } else if mlb_effect.is_empty() {
                mlb_effect = detail;
            }
        }
    }
    if mlb_effect.is_empty() {
        mlb_effect = effect.clone();
    }

    Some(CachedEquipDetail {
        collection_no,
        name,
        rarity,
        face_url,
        portrait_url,
        effect,
        mlb_effect,
        atlas_url: format!("{ATLAS_DB_BASE}/{region}/craft-essence/{collection_no}"),
    })
}

fn parse_nice_cc(v: &Value) -> Option<CachedCcDetail> {
    let collection_no = json_i64(v.get("collectionNo"));
    if collection_no <= 0 {
        return None;
    }
    let name = json_str(v.get("name"));
    let rarity = json_u8(v.get("rarity"));
    let extra = v.get("extraAssets").unwrap_or(&Value::Null);
    let icon_url = {
        let f = first_asset_url(extra.pointer("/faces/cc"));
        if !f.is_empty() {
            f
        } else {
            first_asset_url(extra.pointer("/charaGraph/cc"))
        }
    };
    let detail = v
        .get("skills")
        .and_then(|s| s.as_array())
        .and_then(|arr| arr.first())
        .map(|sk| json_str(sk.get("detail")))
        .unwrap_or_default();

    Some(CachedCcDetail {
        collection_no,
        name,
        rarity,
        icon_url,
        detail,
    })
}

fn fetch_nice_servant(region: &str, collection_no: i64) -> Option<CachedServantDetail> {
    let qs = atlas_lang_query(region);
    let url = format!("{ATLAS_API_BASE}/nice/{region}/servant/{collection_no}{qs}");
    let val = atlas_get_json(&url, 15).ok()?;
    parse_nice_servant(&val, region)
}

fn fetch_nice_equip(region: &str, collection_no: i64) -> Option<CachedEquipDetail> {
    let qs = atlas_lang_query(region);
    let url = format!("{ATLAS_API_BASE}/nice/{region}/equip/{collection_no}{qs}");
    let val = atlas_get_json(&url, 15).ok()?;
    parse_nice_equip(&val, region)
}

fn fetch_nice_cc(region: &str, collection_no: i64) -> Option<CachedCcDetail> {
    let qs = atlas_lang_query(region);
    let url = format!("{ATLAS_API_BASE}/nice/{region}/CC/{collection_no}{qs}");
    let val = atlas_get_json(&url, 15).ok()?;
    parse_nice_cc(&val)
}

fn load_region_servants_cache(region: &str) -> HashMap<i64, CachedServantDetail> {
    let mem = SERVANTS_DETAIL_MEM.get_or_init(|| RwLock::new(HashMap::new()));
    if let Ok(guard) = mem.read() {
        if let Some(map) = guard.get(region) {
            return map.clone();
        }
    }
    let disk: HashMap<i64, CachedServantDetail> = fs::read_to_string(servants_cache_path(region))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    if let Ok(mut guard) = mem.write() {
        guard.insert(region.to_string(), disk.clone());
    }
    disk
}

fn save_region_servants_cache(region: &str, map: &HashMap<i64, CachedServantDetail>) {
    let mem = SERVANTS_DETAIL_MEM.get_or_init(|| RwLock::new(HashMap::new()));
    if let Ok(mut guard) = mem.write() {
        guard.insert(region.to_string(), map.clone());
    }
    if let Ok(text) = serde_json::to_string(map) {
        let _ = atomic_write(&servants_cache_path(region), text.as_bytes());
    }
}

fn load_region_equips_cache(region: &str) -> HashMap<i64, CachedEquipDetail> {
    let mem = EQUIPS_DETAIL_MEM.get_or_init(|| RwLock::new(HashMap::new()));
    if let Ok(guard) = mem.read() {
        if let Some(map) = guard.get(region) {
            return map.clone();
        }
    }
    let disk: HashMap<i64, CachedEquipDetail> = fs::read_to_string(equips_cache_path(region))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    if let Ok(mut guard) = mem.write() {
        guard.insert(region.to_string(), disk.clone());
    }
    disk
}

fn save_region_equips_cache(region: &str, map: &HashMap<i64, CachedEquipDetail>) {
    let mem = EQUIPS_DETAIL_MEM.get_or_init(|| RwLock::new(HashMap::new()));
    if let Ok(mut guard) = mem.write() {
        guard.insert(region.to_string(), map.clone());
    }
    if let Ok(text) = serde_json::to_string(map) {
        let _ = atomic_write(&equips_cache_path(region), text.as_bytes());
    }
}

fn load_region_ccs_cache(region: &str) -> HashMap<i64, CachedCcDetail> {
    let mem = CCS_DETAIL_MEM.get_or_init(|| RwLock::new(HashMap::new()));
    if let Ok(guard) = mem.read() {
        if let Some(map) = guard.get(region) {
            return map.clone();
        }
    }
    let disk: HashMap<i64, CachedCcDetail> = fs::read_to_string(ccs_cache_path(region))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    if let Ok(mut guard) = mem.write() {
        guard.insert(region.to_string(), disk.clone());
    }
    disk
}

fn save_region_ccs_cache(region: &str, map: &HashMap<i64, CachedCcDetail>) {
    let mem = CCS_DETAIL_MEM.get_or_init(|| RwLock::new(HashMap::new()));
    if let Ok(mut guard) = mem.write() {
        guard.insert(region.to_string(), map.clone());
    }
    if let Ok(text) = serde_json::to_string(map) {
        let _ = atomic_write(&ccs_cache_path(region), text.as_bytes());
    }
}

fn ensure_servants_cached(
    region: &str,
    needed: &[i64],
) -> HashMap<i64, CachedServantDetail> {
    let mut cache = load_region_servants_cache(region);
    let missing: Vec<i64> = needed
        .iter()
        .copied()
        .filter(|no| {
            *no > 0
                && cache
                    .get(no)
                    .is_none_or(|d| d.detail_schema_v < SERVANT_DETAIL_SCHEMA_V)
        })
        .collect();
    if missing.is_empty() {
        return cache;
    }

    let mut dirty = false;
    for chunk in missing.chunks(DETAIL_BATCH_SIZE) {
        let fetched: Vec<(i64, Option<CachedServantDetail>)> = std::thread::scope(|s| {
            let handles: Vec<_> = chunk
                .iter()
                .copied()
                .map(|no| s.spawn(move || (no, fetch_nice_servant(region, no))))
                .collect();
            handles.into_iter().filter_map(|h| h.join().ok()).collect()
        });
        for (no, detail) in fetched {
            if let Some(d) = detail {
                cache.insert(no, d);
                dirty = true;
            }
        }
    }
    if dirty {
        save_region_servants_cache(region, &cache);
    }
    cache
}

fn ensure_equips_cached(region: &str, needed: &[i64]) -> HashMap<i64, CachedEquipDetail> {
    let mut cache = load_region_equips_cache(region);
    let missing: Vec<i64> = needed
        .iter()
        .copied()
        .filter(|no| *no > 0 && !cache.contains_key(no))
        .collect();
    if missing.is_empty() {
        return cache;
    }

    let mut dirty = false;
    for chunk in missing.chunks(DETAIL_BATCH_SIZE) {
        let fetched: Vec<(i64, Option<CachedEquipDetail>)> = std::thread::scope(|s| {
            let handles: Vec<_> = chunk
                .iter()
                .copied()
                .map(|no| s.spawn(move || (no, fetch_nice_equip(region, no))))
                .collect();
            handles.into_iter().filter_map(|h| h.join().ok()).collect()
        });
        for (no, detail) in fetched {
            if let Some(d) = detail {
                cache.insert(no, d);
                dirty = true;
            }
        }
    }
    if dirty {
        save_region_equips_cache(region, &cache);
    }
    cache
}

fn ensure_ccs_cached(region: &str, needed: &[i64]) -> HashMap<i64, CachedCcDetail> {
    let mut cache = load_region_ccs_cache(region);
    let missing: Vec<i64> = needed
        .iter()
        .copied()
        .filter(|no| *no > 0 && !cache.contains_key(no))
        .collect();
    if missing.is_empty() {
        return cache;
    }

    let mut dirty = false;
    for chunk in missing.chunks(DETAIL_BATCH_SIZE) {
        let fetched: Vec<(i64, Option<CachedCcDetail>)> = std::thread::scope(|s| {
            let handles: Vec<_> = chunk
                .iter()
                .copied()
                .map(|no| s.spawn(move || (no, fetch_nice_cc(region, no))))
                .collect();
            handles.into_iter().filter_map(|h| h.join().ok()).collect()
        });
        for (no, detail) in fetched {
            if let Some(d) = detail {
                cache.insert(no, d);
                dirty = true;
            }
        }
    }
    if dirty {
        save_region_ccs_cache(region, &cache);
    }
    cache
}

fn load_or_fetch_servant_index(region: &str) -> Result<Vec<FgoServantIndexEntry>, String> {
    let reg = normalize_region(region);
    let now_u64 = now_unix_secs().max(0) as u64;

    let mem = SERVANT_INDEX_MEM.get_or_init(|| RwLock::new(HashMap::new()));
    if let Ok(guard) = mem.read() {
        if let Some((ts, list)) = guard.get(&reg) {
            if now_u64.saturating_sub(*ts) < SERVANT_INDEX_TTL_SECS && !list.is_empty() {
                return Ok(list.clone());
            }
        }
    }

    let disk_path = servant_index_cache_path(&reg);
    let stale_disk = fs::read_to_string(&disk_path)
        .ok()
        .and_then(|s| serde_json::from_str::<DiskTimedCache<Vec<FgoServantIndexEntry>>>(&s).ok());
    if let Some(ref cached) = stale_disk {
        if now_u64.saturating_sub(cached.fetched_at) < SERVANT_INDEX_TTL_SECS
            && !cached.data.is_empty()
        {
            if let Ok(mut guard) = mem.write() {
                guard.insert(reg.clone(), (cached.fetched_at, cached.data.clone()));
            }
            return Ok(cached.data.clone());
        }
    }

    let fetched_val = if reg == "NA" {
        atlas_get_json(&format!("{ATLAS_API_BASE}/export/NA/basic_servant.json"), 25)
    } else {
        atlas_get_json(
            &format!("{ATLAS_API_BASE}/export/{reg}/basic_servant_lang_en.json"),
            25,
        )
        .or_else(|_| {
            atlas_get_json(
                &format!("{ATLAS_API_BASE}/export/{reg}/basic_servant.json"),
                25,
            )
        })
    };

    let arr = match fetched_val {
        Ok(Value::Array(items)) => items,
        Ok(_) => {
            if let Some(cached) = stale_disk {
                return Ok(cached.data);
            }
            return Err("Unexpected format from Atlas Academy servant index.".to_string());
        }
        Err(e) => {
            if let Some(cached) = stale_disk {
                return Ok(cached.data);
            }
            return Err(format!("Failed to load Atlas Academy servant index: {e}"));
        }
    };

    let mut entries: Vec<FgoServantIndexEntry> = Vec::with_capacity(arr.len());
    for item in arr {
        let collection_no = json_i64(item.get("collectionNo"));
        if collection_no <= 0 {
            continue;
        }
        let svt_type = json_str(item.get("type"));
        if svt_type == "enemyCollectionDetail" {
            continue;
        }
        let name = json_str(item.get("name"));
        if name.is_empty() {
            continue;
        }
        entries.push(FgoServantIndexEntry {
            id: json_i64(item.get("id")),
            collection_no,
            name,
            class_name: format_class_name(&json_str(item.get("className"))),
            rarity: json_u8(item.get("rarity")),
            face_url: json_str(item.get("face")),
            atk_max: json_i32(item.get("atkMax")),
            hp_max: json_i32(item.get("hpMax")),
        });
    }

    if let Ok(mut guard) = mem.write() {
        guard.insert(reg.clone(), (now_u64, entries.clone()));
    }
    let disk_payload = DiskTimedCache {
        fetched_at: now_u64,
        data: entries.clone(),
    };
    if let Ok(text) = serde_json::to_string(&disk_payload) {
        let _ = atomic_write(&disk_path, text.as_bytes());
    }
    Ok(entries)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct RawEventCacheEntry {
    id: i64,
    name: String,
    event_type: String,
    started_at: i64,
    ended_at: i64,
}

fn event_category_label(event_type: &str) -> &'static str {
    match event_type {
        "eventQuest" => "Event",
        "warBoard" => "Grail Front",
        "svtGet" => "Welfare",
        "boxGacha" => "Lottery",
        "loginBonus" => "Login Bonus",
        "combineCampaign" => "Enhancement",
        "questCampaign" | "questCampaignAp" => "Quest Campaign",
        "svtCampaign" => "Servant Campaign",
        "masterMission" => "Mission Campaign",
        _ => "Campaign",
    }
}

fn is_major_event_type(event_type: &str) -> bool {
    matches!(event_type, "eventQuest" | "warBoard" | "svtGet" | "boxGacha")
}

fn load_or_fetch_raw_events(region: &str, force_refresh: bool) -> Vec<RawEventCacheEntry> {
    let reg = normalize_region(region);
    let now_u64 = now_unix_secs().max(0) as u64;
    let disk_path = events_cache_path(&reg);

    let stale_disk = fs::read_to_string(&disk_path)
        .ok()
        .and_then(|s| serde_json::from_str::<DiskTimedCache<Vec<RawEventCacheEntry>>>(&s).ok());
    if !force_refresh {
        if let Some(ref cached) = stale_disk {
            if now_u64.saturating_sub(cached.fetched_at) < EVENTS_CACHE_TTL_SECS {
                return cached.data.clone();
            }
        }
    }

    let fetched = if reg == "NA" {
        atlas_get_json(&format!("{ATLAS_API_BASE}/export/NA/basic_event.json"), 20)
    } else {
        atlas_get_json(
            &format!("{ATLAS_API_BASE}/export/{reg}/basic_event_lang_en.json"),
            20,
        )
        .or_else(|_| {
            atlas_get_json(
                &format!("{ATLAS_API_BASE}/export/{reg}/basic_event.json"),
                20,
            )
        })
    };
    let Ok(Value::Array(arr)) = fetched else {
        return stale_disk.map(|c| c.data).unwrap_or_default();
    };

    let entries: Vec<RawEventCacheEntry> = arr
        .into_iter()
        .filter_map(|item| {
            let id = json_i64(item.get("id"));
            let name = json_str(item.get("name"));
            let started_at = json_i64(item.get("startedAt"));
            let ended_at = json_i64(item.get("endedAt"));
            if id <= 0 || name.is_empty() || ended_at <= started_at {
                return None;
            }
            Some(RawEventCacheEntry {
                id,
                name,
                event_type: json_str(item.get("type")),
                started_at,
                ended_at,
            })
        })
        .collect();

    let payload = DiskTimedCache {
        fetched_at: now_u64,
        data: entries.clone(),
    };
    if let Ok(text) = serde_json::to_string(&payload) {
        let _ = atomic_write(&disk_path, text.as_bytes());
    }
    entries
}

fn classify_events(
    raw: &[RawEventCacheEntry],
    region: &str,
    now: i64,
) -> (Vec<FgoEventItem>, Vec<FgoEventItem>, Vec<FgoEventItem>) {
    const ONE_YEAR: i64 = 365 * 86_400;
    const FORTY_FIVE_DAYS: i64 = 45 * 86_400;

    let mut active_events: Vec<FgoEventItem> = Vec::new();
    let mut active_campaigns_map: HashMap<String, FgoEventItem> = HashMap::new();
    let mut upcoming_map: HashMap<String, FgoEventItem> = HashMap::new();

    for ev in raw {
        let duration = ev.ended_at.saturating_sub(ev.started_at);
        if duration <= 0 || duration >= ONE_YEAR {
            continue;
        }
        let item = FgoEventItem {
            id: ev.id,
            name: ev.name.clone(),
            event_type: ev.event_type.clone(),
            category: event_category_label(&ev.event_type).to_string(),
            started_at: ev.started_at,
            ended_at: ev.ended_at,
            ends_in_secs: ev.ended_at.saturating_sub(now).max(0),
            starts_in_secs: ev.started_at.saturating_sub(now).max(0),
            atlas_url: format!("{ATLAS_DB_BASE}/{region}/event/{}", ev.id),
            banner_url: String::new(),
        };

        if ev.started_at <= now && ev.ended_at >= now {
            if is_major_event_type(&ev.event_type) {
                active_events.push(item);
            } else {
                let key = ev.name.trim().to_ascii_lowercase();
                active_campaigns_map
                    .entry(key)
                    .and_modify(|existing| {
                        if item.ended_at > existing.ended_at {
                            *existing = item.clone();
                        }
                    })
                    .or_insert(item);
            }
        } else if ev.started_at > now && ev.started_at.saturating_sub(now) <= FORTY_FIVE_DAYS {
            let key = ev.name.trim().to_ascii_lowercase();
            upcoming_map
                .entry(key)
                .and_modify(|existing| {
                    if item.started_at < existing.started_at {
                        *existing = item.clone();
                    }
                })
                .or_insert(item);
        }
    }

    active_events.sort_by_key(|e| e.ends_in_secs);
    let mut active_campaigns: Vec<FgoEventItem> = active_campaigns_map.into_values().collect();
    active_campaigns.sort_by_key(|e| e.ends_in_secs);

    let mut upcoming_events: Vec<FgoEventItem> = upcoming_map.into_values().collect();
    upcoming_events.sort_by_key(|e| e.starts_in_secs);
    upcoming_events.truncate(10);

    (active_events, active_campaigns, upcoming_events)
}

fn load_region_event_banners_cache(region: &str) -> HashMap<i64, String> {
    let reg = normalize_region(region);
    let lock = EVENT_BANNERS_MEM.get_or_init(|| RwLock::new(HashMap::new()));
    if let Ok(guard) = lock.read() {
        if let Some(map) = guard.get(&reg) {
            return map.clone();
        }
    }
    let disk: HashMap<i64, String> = fs::read_to_string(event_banners_cache_path(&reg))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    if let Ok(mut guard) = lock.write() {
        guard.insert(reg, disk.clone());
    }
    disk
}

fn save_region_event_banners_cache(region: &str, map: &HashMap<i64, String>) {
    let reg = normalize_region(region);
    let lock = EVENT_BANNERS_MEM.get_or_init(|| RwLock::new(HashMap::new()));
    if let Ok(mut guard) = lock.write() {
        guard.insert(reg.clone(), map.clone());
    }
    if let Ok(text) = serde_json::to_string(map) {
        let _ = atomic_write(&event_banners_cache_path(&reg), text.as_bytes());
    }
}

fn fetch_verified_event_banner(region: &str, event_id: i64) -> String {
    let url = format!("{ATLAS_API_BASE}/nice/{region}/event/{event_id}");
    let Ok(val) = atlas_get_json(&url, 10) else {
        return String::new();
    };
    let mut candidates: Vec<String> = Vec::new();
    for key in ["banner", "noticeBanner", "icon"] {
        let candidate = json_str(val.get(key));
        if (candidate.starts_with("http://") || candidate.starts_with("https://"))
            && !candidates.contains(&candidate)
        {
            candidates.push(candidate);
        }
    }
    for cand in candidates {
        if http_client::head_ok_image(&cand, 6) {
            return cand;
        }
    }
    String::new()
}

fn enrich_event_banners_for_lists(
    region: &str,
    active_events: &mut [FgoEventItem],
    active_campaigns: &mut [FgoEventItem],
    upcoming_events: &mut [FgoEventItem],
) -> bool {
    let mut cache = load_region_event_banners_cache(region);
    let mut needed: Vec<i64> = Vec::new();
    let mut seen: HashSet<i64> = HashSet::new();
    for ev in active_events
        .iter()
        .chain(active_campaigns.iter())
        .chain(upcoming_events.iter())
    {
        if ev.id > 0 && seen.insert(ev.id) && !cache.contains_key(&ev.id) {
            needed.push(ev.id);
        }
    }

    if !needed.is_empty() {
        let reg_owned = normalize_region(region);
        let mut dirty = false;
        for chunk in needed.chunks(DETAIL_BATCH_SIZE) {
            let fetched: Vec<(i64, String)> = std::thread::scope(|s| {
                let handles: Vec<_> = chunk
                    .iter()
                    .copied()
                    .map(|id| {
                        let r = reg_owned.as_str();
                        s.spawn(move || (id, fetch_verified_event_banner(r, id)))
                    })
                    .collect();
                handles.into_iter().filter_map(|h| h.join().ok()).collect()
            });
            for (id, banner) in fetched {
                cache.insert(id, banner);
                dirty = true;
            }
        }
        if dirty {
            save_region_event_banners_cache(region, &cache);
        }
    }

    let mut updated_any = false;
    for ev in active_events
        .iter_mut()
        .chain(active_campaigns.iter_mut())
        .chain(upcoming_events.iter_mut())
    {
        if let Some(url) = cache.get(&ev.id) {
            if ev.banner_url != *url {
                ev.banner_url = url.clone();
                updated_any = true;
            }
        }
    }
    updated_any
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct RawMissionGroup {
    id: i64,
    started_at: i64,
    ended_at: i64,
    missions: Vec<FgoMasterMission>,
}

fn load_or_fetch_raw_missions(region: &str, force_refresh: bool) -> Vec<RawMissionGroup> {
    let reg = normalize_region(region);
    let now_u64 = now_unix_secs().max(0) as u64;
    let disk_path = missions_cache_path(&reg);

    let stale_disk = fs::read_to_string(&disk_path)
        .ok()
        .and_then(|s| serde_json::from_str::<DiskTimedCache<Vec<RawMissionGroup>>>(&s).ok());
    if !force_refresh {
        if let Some(ref cached) = stale_disk {
            if now_u64.saturating_sub(cached.fetched_at) < MISSIONS_CACHE_TTL_SECS {
                return cached.data.clone();
            }
        }
    }

    let url = format!("{ATLAS_API_BASE}/export/{reg}/nice_master_mission.json");
    let fetched = atlas_get_json(&url, 25);
    let Ok(Value::Array(arr)) = fetched else {
        return stale_disk.map(|c| c.data).unwrap_or_default();
    };

    let groups: Vec<RawMissionGroup> = arr
        .into_iter()
        .filter_map(|item| {
            let id = json_i64(item.get("id"));
            let started_at = json_i64(item.get("startedAt"));
            let ended_at = json_i64(item.get("endedAt"));
            let missions: Vec<FgoMasterMission> = item
                .get("missions")
                .and_then(|m| m.as_array())
                .map(|m_arr| {
                    m_arr
                        .iter()
                        .filter_map(|m| {
                            let mid = json_i64(m.get("id"));
                            let detail = json_str(m.get("detail"));
                            if detail.is_empty() {
                                return None;
                            }
                            Some(FgoMasterMission { id: mid, detail })
                        })
                        .collect()
                })
                .unwrap_or_default();
            if id <= 0 || missions.is_empty() || ended_at <= started_at {
                return None;
            }
            Some(RawMissionGroup {
                id,
                started_at,
                ended_at,
                missions,
            })
        })
        .collect();

    let payload = DiskTimedCache {
        fetched_at: now_u64,
        data: groups.clone(),
    };
    if let Ok(text) = serde_json::to_string(&payload) {
        let _ = atomic_write(&disk_path, text.as_bytes());
    }
    groups
}

fn extract_bracket_title(missions: &[FgoMasterMission]) -> Option<String> {
    for m in missions {
        let trimmed = m.detail.trim();
        if let Some(rest) = trimmed.strip_prefix('[') {
            if let Some(end) = rest.find(']') {
                let candidate = rest[..end].trim();
                if candidate.len() >= 3 && candidate.len() <= 96 {
                    return Some(candidate.to_string());
                }
            }
        }
        if let Some(rest) = trimmed.strip_prefix('【') {
            if let Some(end) = rest.find('】') {
                let candidate = rest[..end].trim();
                if candidate.len() >= 2 && candidate.len() <= 96 {
                    return Some(candidate.to_string());
                }
            }
        }
    }
    None
}

fn classify_missions(
    raw: &[RawMissionGroup],
    now: i64,
) -> (Option<FgoMasterMissionGroup>, Vec<FgoMasterMissionGroup>) {
    const SIX_DAYS: i64 = 6 * 86_400;
    const EIGHT_DAYS: i64 = 8 * 86_400;
    const ONE_TWENTY_DAYS: i64 = 120 * 86_400;

    let mut weekly: Option<FgoMasterMissionGroup> = None;
    let mut campaigns: Vec<FgoMasterMissionGroup> = Vec::new();

    for grp in raw {
        if grp.started_at > now || grp.ended_at < now || grp.missions.is_empty() {
            continue;
        }
        let duration = grp.ended_at.saturating_sub(grp.started_at);
        let ends_in_secs = grp.ended_at.saturating_sub(now).max(0);
        let mentions_weekly = grp.missions.iter().any(|m| {
            let low = m.detail.to_ascii_lowercase();
            low.contains("week's master missions")
                || low.contains("weekly master")
                || m.detail.contains("今週のマスターミッション")
        });

        let is_weekly_candidate = (mentions_weekly && duration <= EIGHT_DAYS)
            || ((SIX_DAYS..=EIGHT_DAYS).contains(&duration)
                && (6..=10).contains(&grp.missions.len()));

        if is_weekly_candidate {
            let replace = match &weekly {
                None => true,
                Some(prev) => {
                    let prev_mentions = prev.missions.iter().any(|m| {
                        let low = m.detail.to_ascii_lowercase();
                        low.contains("week's master missions")
                            || low.contains("weekly master")
                            || m.detail.contains("今週のマスターミッション")
                    });
                    (mentions_weekly && !prev_mentions)
                        || (mentions_weekly == prev_mentions && grp.ended_at < prev.ended_at)
                }
            };
            if replace {
                weekly = Some(FgoMasterMissionGroup {
                    id: grp.id,
                    title: "Weekly Master Missions".to_string(),
                    is_weekly: true,
                    started_at: grp.started_at,
                    ended_at: grp.ended_at,
                    ends_in_secs,
                    missions: grp.missions.clone(),
                });
            }
        } else if duration > 0 && duration <= ONE_TWENTY_DAYS {
            let title = extract_bracket_title(&grp.missions)
                .unwrap_or_else(|| "Limited Master Missions".to_string());
            campaigns.push(FgoMasterMissionGroup {
                id: grp.id,
                title,
                is_weekly: false,
                started_at: grp.started_at,
                ended_at: grp.ended_at,
                ends_in_secs,
                missions: grp.missions.clone(),
            });
        }
    }

    campaigns.sort_by_key(|c| c.ends_in_secs);
    (weekly, campaigns)
}

/* ===========================
   AUTO-TRANSLATION (JP / CN / TW / KR -> EN)
=========================== */

const TRANSLATE_BATCH_SEP: &str = " ||| ";
const TRANSLATE_MAX_ITEMS_PER_BATCH: usize = 10;
const TRANSLATE_MAX_BYTES_PER_BATCH: usize = 700;

fn contains_cjk_or_kana(s: &str) -> bool {
    s.chars().any(|c| {
        matches!(
            c as u32,
            0x3040..=0x309F // Hiragana
                | 0x30A0..=0x30FF // Katakana
                | 0x31F0..=0x31FF // Katakana Phonetic Extensions
                | 0x3400..=0x4DBF // CJK Extension A
                | 0x4E00..=0x9FFF // CJK Unified Ideographs
                | 0xAC00..=0xD7AF // Hangul Syllables
                | 0xFF65..=0xFF9F // Halfwidth Katakana
        )
    })
}

fn source_lang_for_region(region: &str) -> &'static str {
    match region.trim().to_ascii_uppercase().as_str() {
        "JP" => "ja",
        "CN" => "zh-CN",
        "TW" => "zh-TW",
        "KR" => "ko",
        _ => "auto",
    }
}

fn percent_encode_query(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for b in input.as_bytes() {
        match *b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*b as char);
            }
            _ => {
                const HEX: &[u8; 16] = b"0123456789ABCDEF";
                out.push('%');
                out.push(HEX[(b >> 4) as usize] as char);
                out.push(HEX[(b & 0x0F) as usize] as char);
            }
        }
    }
    out
}

fn preprocess_fgo_terms(text: &str, src_lang: &str) -> String {
    if src_lang != "ja" {
        return text.to_string();
    }
    let replacements: &[(&str, &str)] = &[
        ("オーディール・コール", "Ordeal Call"),
        ("カルデア放送局", "Chaldea Broadcasting Station"),
        ("強化大成功・極大成功2倍", "2x Great & Super Enhancement Success"),
        ("大成功・極大成功", "Great & Super Success"),
        ("マスターミッション", "Master Mission"),
        ("フリークエスト", "Free Quest"),
        ("フリクエ", "Free Quest"),
        ("白紙化地球", "Bleached Earth"),
        ("冠位戴冠戦", "Grand Crown Battle"),
        ("クラススコア", "Class Score"),
        ("コマンドコード", "Command Code"),
        ("概念礼装", "Craft Essence"),
        ("カルデアゲート", "Chaldea Gate"),
        ("サーヴァント", "Servant"),
        ("マナプリズム", "Mana Prism"),
        ("レアプリズム", "Rare Prism"),
        ("伝承結晶", "Crystallized Lore"),
        ("聖晶石", "Saint Quartz"),
        ("絆ポイント", "Bond Points"),
        ("AP消費1/2", "1/2 AP Cost"),
        ("AP消費1/4", "1/4 AP Cost"),
        ("『魔性』", "\"Demonic\""),
        ("『猛獣』", "\"Wild Beast\""),
        ("『神性』", "\"Divine\""),
        ("『竜』", "\"Dragon\""),
        ("『王』", "\"King\""),
        ("『人型』", "\"Humanoid\""),
        ("『超巨大』", "\"Super Giant\""),
        ("『秩序』", "\"Lawful\""),
        ("『混沌』", "\"Chaotic\""),
        ("『善』", "\"Good\""),
        ("『悪』", "\"Evil\""),
        ("『中立』", "\"Neutral\""),
        ("『中庸』", "\"Balanced\""),
        ("『天』", "\"Heaven\""),
        ("『地』", "\"Earth\""),
        ("『人』", "\"Man\""),
        ("『星』", "\"Star\""),
        ("『死霊』", "\"Undead\""),
        ("〔第一・第二再臨時〕", "[Ascension 1–2]"),
        ("〔第1・第2再臨時〕", "[Ascension 1–2]"),
        ("〔第三再臨時〕", "[Ascension 3]"),
        ("〔第3再臨時〕", "[Ascension 3]"),
        ("〔第一再臨時〕", "[Ascension 1]"),
        ("〔第二再臨時〕", "[Ascension 2]"),
        ("【デメリット】", "(Demerit)"),
        ("1騎の時無効", "disabled if only 1 Servant"),
        ("1騎の時は無効", "disabled if only 1 Servant"),
        ("対軍宝具", "Anti-Army Noble Phantasm"),
        ("対人宝具", "Anti-Unit Noble Phantasm"),
        ("対城宝具", "Anti-Fortress Noble Phantasm"),
        ("対界宝具", "Anti-World Noble Phantasm"),
        ("特攻攻撃", "Special ATK"),
    ];
    let mut out = text.to_string();
    for &(from, to) in replacements {
        if out.contains(from) {
            out = out.replace(from, to);
        }
    }
    out
}

fn replace_ascii_case_insensitive(input: &str, needle: &str, replacement: &str) -> String {
    if needle.is_empty() || input.len() < needle.len() {
        return input.to_string();
    }
    let needle_lower = needle.to_ascii_lowercase();
    let input_lower = input.to_ascii_lowercase();
    if !input_lower.contains(&needle_lower) {
        return input.to_string();
    }

    let mut out = String::with_capacity(input.len());
    let mut pos = 0usize;
    while pos < input.len() {
        if let Some(rel) = input_lower[pos..].find(&needle_lower) {
            let match_start = pos + rel;
            let match_end = match_start + needle_lower.len();
            // Ensure UTF-8 char boundaries before slicing `input`
            if input.is_char_boundary(match_start) && input.is_char_boundary(match_end) {
                out.push_str(&input[pos..match_start]);
                out.push_str(replacement);
                pos = match_end;
            } else {
                let ch_len = input[pos..].chars().next().map(|c| c.len_utf8()).unwrap_or(1);
                out.push_str(&input[pos..pos + ch_len]);
                pos += ch_len;
            }
        } else {
            out.push_str(&input[pos..]);
            break;
        }
    }
    out
}

fn sanitize_fgo_text(text: &str) -> String {
    let mut out = text
        .replace('〔', "[")
        .replace('〕', "]")
        .replace('【', "[")
        .replace('】', "]")
        .trim()
        .to_string();
    if out.is_empty() {
        return out;
    }

    let ci_fixes: &[(&str, &str)] = &[
        ("Odile Call", "Ordeal Call"),
        ("Audile Call", "Ordeal Call"),
        ("Ordeal call", "Ordeal Call"),
        ("free quests", "Free Quests"),
        ("free quest", "Free Quest"),
        ("master missions", "Master Missions"),
        ("master mission", "Master Mission"),
        ("craft essence", "Craft Essence"),
        ("saint quartz", "Saint Quartz"),
        ("disabled for 1 horse", "disabled if only 1 Servant"),
        ("invalid for 1 horse", "disabled if only 1 Servant"),
        ("for 1 horse", "if only 1 Servant"),
        ("1 horse", "1 Servant"),
        ("Anti-military treasure", "Anti-Army Noble Phantasm"),
        ("Anti-army treasure", "Anti-Army Noble Phantasm"),
        ("Anti-personnel treasure", "Anti-Unit Noble Phantasm"),
        ("Anti-fortress treasure", "Anti-Fortress Noble Phantasm"),
        ("Anti-world treasure", "Anti-World Noble Phantasm"),
        ("Anti-team treasure", "Anti-Army Noble Phantasm"),
        ("treasure phantom", "Noble Phantasm"),
        ("treasure tool", "Noble Phantasm"),
        ("treasure power", "NP Strength"),
        ("treasure gauge", "NP Gauge"),
        ("noble phantasm", "Noble Phantasm"),
        ("special attack attack", "Special ATK"),
        ("special attack", "Special ATK"),
        ("[Disadvantages]", "(Demerit)"),
        ("[Disadvantage]", "(Demerit)"),
        ("[Demerit]", "(Demerit)"),
        ("[At the time of the first and second comings]", "[Ascension 1–2]"),
        ("[During the first and second comings]", "[Ascension 1–2]"),
        ("[Time of the first and second comings]", "[Ascension 1–2]"),
        ("[First and second comings]", "[Ascension 1–2]"),
        ("[Time of the 1st and 2nd Ascensions]", "[Ascension 1–2]"),
        ("[At the time of the Third Ascension]", "[Ascension 3]"),
        ("[During the Third Ascension]", "[Ascension 3]"),
        ("[Time of the Third Ascension]", "[Ascension 3]"),
        ("[At the time of the third coming]", "[Ascension 3]"),
        ("[Time of the third coming]", "[Ascension 3]"),
        ("[Time of the 3rd Ascension]", "[Ascension 3]"),
        ("[Time of the First Ascension]", "[Ascension 1]"),
        ("[Time of the Second Ascension]", "[Ascension 2]"),
    ];

    for &(from, to) in ci_fixes {
        out = replace_ascii_case_insensitive(&out, from, to);
    }

    while out.contains("  ") {
        out = out.replace("  ", " ");
    }
    out.trim().to_string()
}

fn is_fgo_small_word(lower: &str) -> bool {
    matches!(
        lower,
        "a" | "an"
            | "and"
            | "as"
            | "at"
            | "by"
            | "de"
            | "del"
            | "der"
            | "du"
            | "for"
            | "from"
            | "in"
            | "la"
            | "le"
            | "no"
            | "nor"
            | "of"
            | "on"
            | "or"
            | "per"
            | "the"
            | "to"
            | "van"
            | "von"
            | "vs"
            | "vs."
            | "with"
    )
}

fn is_fgo_roman_or_rank(token: &str) -> bool {
    let trimmed = token.trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != '+' && c != '-' && c != '~');
    if trimmed.is_empty() {
        return false;
    }
    if matches!(
        trimmed,
        "I" | "II" | "III" | "IV" | "V" | "VI" | "VII" | "VIII" | "IX" | "X" | "EX" | "NP" | "HP" | "ATK" | "DEF" | "CE" | "CC"
    ) {
        return true;
    }
    // FGO rank suffix like A, A+, A++, B-, E~A++
    let bytes = trimmed.as_bytes();
    if matches!(bytes[0], b'A'..=b'E')
        && bytes[1..]
            .iter()
            .all(|b| matches!(*b, b'+' | b'-' | b'~' | b'A'..=b'E'))
    {
        return true;
    }
    false
}

fn title_case_segment(seg: &str, force_cap: bool) -> String {
    if seg.is_empty() || is_fgo_roman_or_rank(seg) {
        return seg.to_string();
    }
    // Preserve words that already contain intentional internal uppercase (e.g. McCoy, BB, PhantasmalOS)
    let mut chars = seg.chars();
    let first_ch = chars.next();
    if chars.any(|c| c.is_ascii_uppercase()) {
        return seg.to_string();
    }

    // Separate leading non-alphabetic punctuation (e.g. `(`, `"`, `[`)
    let alpha_start = seg.find(|c: char| c.is_alphabetic());
    let Some(alpha_idx) = alpha_start else {
        return seg.to_string();
    };
    let prefix = &seg[..alpha_idx];
    let rest = &seg[alpha_idx..];
    let lower = rest.to_ascii_lowercase();
    let core_lower = lower.trim_end_matches(|c: char| !c.is_ascii_alphanumeric() && c != '.');

    if !force_cap && is_fgo_small_word(core_lower) {
        return seg.to_string();
    }

    if let Some(ch) = rest.chars().next() {
        if ch.is_ascii_lowercase() {
            let mut out = String::with_capacity(seg.len());
            out.push_str(prefix);
            out.push(ch.to_ascii_uppercase());
            out.push_str(&rest[ch.len_utf8()..]);
            return out;
        }
    }
    let _ = first_ch;
    seg.to_string()
}

fn sanitize_fgo_name(name: &str) -> String {
    let cleaned = sanitize_fgo_text(name);
    if cleaned.is_empty() || contains_cjk_or_kana(&cleaned) {
        return cleaned;
    }

    let words: Vec<&str> = cleaned.split_whitespace().collect();
    let mut out_words: Vec<String> = Vec::with_capacity(words.len());
    let mut force_next = true;

    for (idx, word) in words.iter().enumerate() {
        let is_edge = idx == 0 || idx + 1 == words.len();
        let force_cap = force_next || is_edge;
        if word.contains('-') && !is_fgo_roman_or_rank(word) {
            let parts: Vec<String> = word
                .split('-')
                .enumerate()
                .map(|(p_idx, part)| title_case_segment(part, force_cap || p_idx > 0))
                .collect();
            out_words.push(parts.join("-"));
        } else if word.contains('/') && !is_fgo_roman_or_rank(word) {
            let parts: Vec<String> = word
                .split('/')
                .map(|part| title_case_segment(part, true))
                .collect();
            out_words.push(parts.join("/"));
        } else {
            out_words.push(title_case_segment(word, force_cap));
        }

        force_next = word.ends_with(':')
            || word.ends_with('—')
            || *word == "-"
            || *word == "–"
            || *word == "—";
    }

    out_words.join(" ")
}

fn postprocess_fgo_translation(text: &str) -> String {
    sanitize_fgo_text(text)
}

fn load_translations_cache() -> HashMap<String, String> {
    let lock = TRANSLATIONS_MEM.get_or_init(|| RwLock::new(None));
    if let Ok(guard) = lock.read() {
        if let Some(ref map) = *guard {
            return map.clone();
        }
    }
    let disk: HashMap<String, String> = fs::read_to_string(translations_cache_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    if let Ok(mut guard) = lock.write() {
        *guard = Some(disk.clone());
    }
    disk
}

fn save_translations_cache(entries: &HashMap<String, String>) {
    let lock = TRANSLATIONS_MEM.get_or_init(|| RwLock::new(None));
    let merged = if let Ok(mut guard) = lock.write() {
        let map = guard.get_or_insert_with(HashMap::new);
        for (k, v) in entries {
            map.insert(k.clone(), v.clone());
        }
        map.clone()
    } else {
        entries.clone()
    };
    if let Ok(text) = serde_json::to_string(&merged) {
        let _ = atomic_write(&translations_cache_path(), text.as_bytes());
    }
}

fn google_translate_single(text: &str, src_lang: &str) -> Option<String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }
    let prepared = preprocess_fgo_terms(trimmed, src_lang);
    if !contains_cjk_or_kana(&prepared) {
        return Some(postprocess_fgo_translation(&prepared));
    }
    let encoded = percent_encode_query(&prepared);
    let url = format!(
        "https://translate.googleapis.com/translate_a/single?client=gtx&sl={src_lang}&tl=en&dt=t&q={encoded}"
    );
    let resp = http_client::get(
        &url,
        &[
            ("User-Agent", USER_AGENT),
            ("Accept", "application/json"),
        ],
        10,
    )
    .ok()?;
    if !resp.is_success() {
        return None;
    }
    let val: Value = serde_json::from_slice(&resp.body).ok()?;
    let sentences = val.get(0)?.as_array()?;
    let mut joined = String::new();
    for seg in sentences {
        if let Some(part) = seg.get(0).and_then(|v| v.as_str()) {
            joined.push_str(part);
        }
    }
    let cleaned = postprocess_fgo_translation(&joined);
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned)
    }
}

fn google_translate_chunk(items: &[String], src_lang: &str) -> Vec<(String, String)> {
    if items.is_empty() {
        return Vec::new();
    }
    if items.len() == 1 {
        return google_translate_single(&items[0], src_lang)
            .map(|tr| vec![(items[0].clone(), tr)])
            .unwrap_or_default();
    }

    let prepared: Vec<String> = items
        .iter()
        .map(|s| preprocess_fgo_terms(s.trim(), src_lang))
        .collect();
    let joined_query = prepared.join(&format!("\n{TRANSLATE_BATCH_SEP}\n"));
    let encoded = percent_encode_query(&joined_query);
    let url = format!(
        "https://translate.googleapis.com/translate_a/single?client=gtx&sl={src_lang}&tl=en&dt=t&q={encoded}"
    );

    if let Ok(resp) = http_client::get(
        &url,
        &[
            ("User-Agent", USER_AGENT),
            ("Accept", "application/json"),
        ],
        12,
    ) {
        if resp.is_success() {
            if let Ok(val) = serde_json::from_slice::<Value>(&resp.body) {
                if let Some(sentences) = val.get(0).and_then(|v| v.as_array()) {
                    let mut combined = String::new();
                    for seg in sentences {
                        if let Some(part) = seg.get(0).and_then(|v| v.as_str()) {
                            combined.push_str(part);
                        }
                    }
                    let parts: Vec<&str> = combined.split("|||").collect();
                    if parts.len() == items.len() {
                        let mut out = Vec::with_capacity(items.len());
                        for (orig, tr_part) in items.iter().zip(parts.into_iter()) {
                            let cleaned = postprocess_fgo_translation(tr_part);
                            if !cleaned.is_empty() {
                                out.push((orig.clone(), cleaned));
                            }
                        }
                        return out;
                    }
                }
            }
        }
    }

    // Fallback: translate each item individually if batch alignment did not match 1:1
    let mut out = Vec::new();
    for orig in items {
        if let Some(tr) = google_translate_single(orig, src_lang) {
            out.push((orig.clone(), tr));
        }
    }
    out
}

fn translate_texts_to_english(region: &str, texts: &[String]) -> HashMap<String, String> {
    let src_lang = source_lang_for_region(region);
    let mut cache = load_translations_cache();
    let mut results: HashMap<String, String> = HashMap::new();
    let mut missing: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    for raw in texts {
        let trimmed = raw.trim();
        if trimmed.is_empty() || !contains_cjk_or_kana(trimmed) {
            continue;
        }
        if !seen.insert(trimmed.to_string()) {
            continue;
        }
        let cache_key = format!("{src_lang}:{trimmed}");
        if let Some(hit) = cache.get(&cache_key) {
            results.insert(trimmed.to_string(), hit.clone());
        } else {
            missing.push(trimmed.to_string());
        }
    }

    if missing.is_empty() {
        return results;
    }

    // Group into safe batches (keep strings containing "|||" as singletons)
    let mut batches: Vec<Vec<String>> = Vec::new();
    let mut current: Vec<String> = Vec::new();
    let mut current_bytes: usize = 0;

    for item in missing {
        if item.contains("|||") || item.len() >= TRANSLATE_MAX_BYTES_PER_BATCH {
            if !current.is_empty() {
                batches.push(std::mem::take(&mut current));
                current_bytes = 0;
            }
            batches.push(vec![item]);
            continue;
        }
        if !current.is_empty()
            && (current.len() >= TRANSLATE_MAX_ITEMS_PER_BATCH
                || current_bytes + item.len() > TRANSLATE_MAX_BYTES_PER_BATCH)
        {
            batches.push(std::mem::take(&mut current));
            current_bytes = 0;
        }
        current_bytes += item.len() + 8;
        current.push(item);
    }
    if !current.is_empty() {
        batches.push(current);
    }

    let mut newly_translated: HashMap<String, String> = HashMap::new();
    for wave in batches.chunks(4) {
        let wave_results: Vec<Vec<(String, String)>> = std::thread::scope(|s| {
            let handles: Vec<_> = wave
                .iter()
                .map(|batch| s.spawn(move || google_translate_chunk(batch, src_lang)))
                .collect();
            handles
                .into_iter()
                .filter_map(|h| h.join().ok())
                .collect()
        });
        for pairs in wave_results {
            for (orig, tr) in pairs {
                let cache_key = format!("{src_lang}:{orig}");
                newly_translated.insert(cache_key.clone(), tr.clone());
                cache.insert(cache_key, tr.clone());
                results.insert(orig, tr);
            }
        }
    }

    if !newly_translated.is_empty() {
        save_translations_cache(&newly_translated);
    }

    results
}

fn apply_tr(field: &mut String, map: &HashMap<String, String>) {
    let key = field.trim();
    if let Some(tr) = map.get(key) {
        *field = tr.clone();
    }
}

fn profile_has_untranslated_cjk(profile: &FgoProfile) -> bool {
    if profile.active_events.iter().any(|e| contains_cjk_or_kana(&e.name))
        || profile.active_campaigns.iter().any(|e| contains_cjk_or_kana(&e.name))
        || profile.upcoming_events.iter().any(|e| contains_cjk_or_kana(&e.name))
    {
        return true;
    }
    if let Some(ref w) = profile.weekly_missions {
        if w.missions.iter().any(|m| contains_cjk_or_kana(&m.detail)) {
            return true;
        }
    }
    if profile.campaign_missions.iter().any(|g| {
        contains_cjk_or_kana(&g.title)
            || g.missions.iter().any(|m| contains_cjk_or_kana(&m.detail))
    }) {
        return true;
    }
    for deck in &profile.decks {
        for svt in &deck.servants {
            if contains_cjk_or_kana(&svt.name)
                || svt.skills.iter().any(|sk| {
                    contains_cjk_or_kana(&sk.name)
                        || contains_cjk_or_kana(&sk.detail)
                        || sk.multipliers.iter().any(|m| contains_cjk_or_kana(&m.label))
                })
                || svt.append_skills.iter().any(|ap| contains_cjk_or_kana(&ap.name) || contains_cjk_or_kana(&ap.detail))
                || svt.noble_phantasm.as_ref().is_some_and(|np| {
                    contains_cjk_or_kana(&np.name)
                        || contains_cjk_or_kana(&np.np_type)
                        || contains_cjk_or_kana(&np.detail)
                        || np.multipliers.iter().any(|m| contains_cjk_or_kana(&m.label))
                })
                || svt.command_codes.iter().any(|cc| contains_cjk_or_kana(&cc.name) || contains_cjk_or_kana(&cc.detail))
                || svt.ce.as_ref().is_some_and(|ce| {
                    contains_cjk_or_kana(&ce.name)
                        || contains_cjk_or_kana(&ce.effect)
                        || contains_cjk_or_kana(&ce.mlb_effect)
                })
            {
                return true;
            }
        }
    }
    false
}

fn sanitize_fgo_profile_in_place(profile: &mut FgoProfile) {
    for e in &mut profile.active_events {
        e.name = sanitize_fgo_text(&e.name);
    }
    for e in &mut profile.active_campaigns {
        e.name = sanitize_fgo_text(&e.name);
    }
    for e in &mut profile.upcoming_events {
        e.name = sanitize_fgo_text(&e.name);
    }
    if let Some(ref mut w) = profile.weekly_missions {
        for m in &mut w.missions {
            m.detail = sanitize_fgo_text(&m.detail);
        }
    }
    for g in &mut profile.campaign_missions {
        g.title = sanitize_fgo_text(&g.title);
        for m in &mut g.missions {
            m.detail = sanitize_fgo_text(&m.detail);
        }
    }
    for deck in &mut profile.decks {
        for svt in &mut deck.servants {
            svt.name = sanitize_fgo_name(&svt.name);
            for sk in &mut svt.skills {
                sk.name = sanitize_fgo_name(&sk.name);
                sk.detail = sanitize_fgo_text(&sk.detail);
                for row in &mut sk.multipliers {
                    row.label = sanitize_fgo_name(&row.label);
                }
            }
            for ap in &mut svt.append_skills {
                ap.name = sanitize_fgo_name(&ap.name);
                ap.detail = sanitize_fgo_text(&ap.detail);
            }
            if let Some(ref mut np) = svt.noble_phantasm {
                np.name = sanitize_fgo_name(&np.name);
                np.np_type = sanitize_fgo_name(&np.np_type);
                np.detail = sanitize_fgo_text(&np.detail);
                for row in &mut np.multipliers {
                    row.label = sanitize_fgo_name(&row.label);
                }
            }
            for cc in &mut svt.command_codes {
                cc.name = sanitize_fgo_name(&cc.name);
                cc.detail = sanitize_fgo_text(&cc.detail);
            }
            if let Some(ref mut ce) = svt.ce {
                ce.name = sanitize_fgo_name(&ce.name);
                ce.effect = sanitize_fgo_text(&ce.effect);
                ce.mlb_effect = sanitize_fgo_text(&ce.mlb_effect);
            }
        }
    }
}

fn sanitize_servant_dossier_in_place(dossier: &mut FgoServantDossier) {
    dossier.name = sanitize_fgo_name(&dossier.name);
    for sk in &mut dossier.skills {
        sk.name = sanitize_fgo_name(&sk.name);
        sk.detail = sanitize_fgo_text(&sk.detail);
        for row in &mut sk.multipliers {
            row.label = sanitize_fgo_name(&row.label);
        }
    }
    for ap in &mut dossier.append_skills {
        ap.name = sanitize_fgo_name(&ap.name);
        ap.detail = sanitize_fgo_text(&ap.detail);
    }
    for ps in &mut dossier.passive_skills {
        ps.name = sanitize_fgo_name(&ps.name);
        ps.detail = sanitize_fgo_text(&ps.detail);
    }
    if let Some(ref mut np) = dossier.noble_phantasm {
        np.name = sanitize_fgo_name(&np.name);
        np.np_type = sanitize_fgo_name(&np.np_type);
        np.detail = sanitize_fgo_text(&np.detail);
        for row in &mut np.multipliers {
            row.label = sanitize_fgo_name(&row.label);
        }
    }
}

fn translate_fgo_profile_in_place(profile: &mut FgoProfile) {
    if !profile_has_untranslated_cjk(profile) {
        sanitize_fgo_profile_in_place(profile);
        return;
    }
    let mut texts: Vec<String> = Vec::new();
    let push_if_cjk = |v: &mut Vec<String>, s: &str| {
        if contains_cjk_or_kana(s) {
            v.push(s.to_string());
        }
    };

    for e in &profile.active_events {
        push_if_cjk(&mut texts, &e.name);
    }
    for e in &profile.active_campaigns {
        push_if_cjk(&mut texts, &e.name);
    }
    for e in &profile.upcoming_events {
        push_if_cjk(&mut texts, &e.name);
    }
    if let Some(ref w) = profile.weekly_missions {
        for m in &w.missions {
            push_if_cjk(&mut texts, &m.detail);
        }
    }
    for g in &profile.campaign_missions {
        push_if_cjk(&mut texts, &g.title);
        for m in &g.missions {
            push_if_cjk(&mut texts, &m.detail);
        }
    }
    for deck in &profile.decks {
        for svt in &deck.servants {
            push_if_cjk(&mut texts, &svt.name);
            for sk in &svt.skills {
                push_if_cjk(&mut texts, &sk.name);
                push_if_cjk(&mut texts, &sk.detail);
                for row in &sk.multipliers {
                    push_if_cjk(&mut texts, &row.label);
                }
            }
            for ap in &svt.append_skills {
                push_if_cjk(&mut texts, &ap.name);
                push_if_cjk(&mut texts, &ap.detail);
            }
            if let Some(ref np) = svt.noble_phantasm {
                push_if_cjk(&mut texts, &np.name);
                push_if_cjk(&mut texts, &np.np_type);
                push_if_cjk(&mut texts, &np.detail);
                for row in &np.multipliers {
                    push_if_cjk(&mut texts, &row.label);
                }
            }
            for cc in &svt.command_codes {
                push_if_cjk(&mut texts, &cc.name);
                push_if_cjk(&mut texts, &cc.detail);
            }
            if let Some(ref ce) = svt.ce {
                push_if_cjk(&mut texts, &ce.name);
                push_if_cjk(&mut texts, &ce.effect);
                push_if_cjk(&mut texts, &ce.mlb_effect);
            }
        }
    }

    let map = translate_texts_to_english(&profile.account.region, &texts);
    if !map.is_empty() {
        for e in &mut profile.active_events {
            apply_tr(&mut e.name, &map);
        }
        for e in &mut profile.active_campaigns {
            apply_tr(&mut e.name, &map);
        }
        for e in &mut profile.upcoming_events {
            apply_tr(&mut e.name, &map);
        }
        if let Some(ref mut w) = profile.weekly_missions {
            for m in &mut w.missions {
                apply_tr(&mut m.detail, &map);
            }
        }
        for g in &mut profile.campaign_missions {
            apply_tr(&mut g.title, &map);
            for m in &mut g.missions {
                apply_tr(&mut m.detail, &map);
            }
        }
        for deck in &mut profile.decks {
            for svt in &mut deck.servants {
                apply_tr(&mut svt.name, &map);
                for sk in &mut svt.skills {
                    apply_tr(&mut sk.name, &map);
                    apply_tr(&mut sk.detail, &map);
                    for row in &mut sk.multipliers {
                        apply_tr(&mut row.label, &map);
                    }
                }
                for ap in &mut svt.append_skills {
                    apply_tr(&mut ap.name, &map);
                    apply_tr(&mut ap.detail, &map);
                }
                if let Some(ref mut np) = svt.noble_phantasm {
                    apply_tr(&mut np.name, &map);
                    apply_tr(&mut np.np_type, &map);
                    apply_tr(&mut np.detail, &map);
                    for row in &mut np.multipliers {
                        apply_tr(&mut row.label, &map);
                    }
                }
                for cc in &mut svt.command_codes {
                    apply_tr(&mut cc.name, &map);
                    apply_tr(&mut cc.detail, &map);
                }
                if let Some(ref mut ce) = svt.ce {
                    apply_tr(&mut ce.name, &map);
                    apply_tr(&mut ce.effect, &map);
                    apply_tr(&mut ce.mlb_effect, &map);
                }
            }
        }
    }
    sanitize_fgo_profile_in_place(profile);
}

fn translate_servant_dossier_in_place(dossier: &mut FgoServantDossier, region: &str) {
    let mut texts: Vec<String> = Vec::new();
    let push_if_cjk = |v: &mut Vec<String>, s: &str| {
        if contains_cjk_or_kana(s) {
            v.push(s.to_string());
        }
    };
    push_if_cjk(&mut texts, &dossier.name);
    for sk in &dossier.skills {
        push_if_cjk(&mut texts, &sk.name);
        push_if_cjk(&mut texts, &sk.detail);
        for row in &sk.multipliers {
            push_if_cjk(&mut texts, &row.label);
        }
    }
    for ap in &dossier.append_skills {
        push_if_cjk(&mut texts, &ap.name);
        push_if_cjk(&mut texts, &ap.detail);
    }
    for ps in &dossier.passive_skills {
        push_if_cjk(&mut texts, &ps.name);
        push_if_cjk(&mut texts, &ps.detail);
    }
    if let Some(ref np) = dossier.noble_phantasm {
        push_if_cjk(&mut texts, &np.name);
        push_if_cjk(&mut texts, &np.np_type);
        push_if_cjk(&mut texts, &np.detail);
        for row in &np.multipliers {
            push_if_cjk(&mut texts, &row.label);
        }
    }
    if !texts.is_empty() {
        let map = translate_texts_to_english(region, &texts);
        if !map.is_empty() {
            apply_tr(&mut dossier.name, &map);
            for sk in &mut dossier.skills {
                apply_tr(&mut sk.name, &map);
                apply_tr(&mut sk.detail, &map);
                for row in &mut sk.multipliers {
                    apply_tr(&mut row.label, &map);
                }
            }
            for ap in &mut dossier.append_skills {
                apply_tr(&mut ap.name, &map);
                apply_tr(&mut ap.detail, &map);
            }
            for ps in &mut dossier.passive_skills {
                apply_tr(&mut ps.name, &map);
                apply_tr(&mut ps.detail, &map);
            }
            if let Some(ref mut np) = dossier.noble_phantasm {
                apply_tr(&mut np.name, &map);
                apply_tr(&mut np.np_type, &map);
                apply_tr(&mut np.detail, &map);
                for row in &mut np.multipliers {
                    apply_tr(&mut row.label, &map);
                }
            }
        }
    }
    sanitize_servant_dossier_in_place(dossier);
}

/* ===========================
   DECK ASSEMBLY
=========================== */

fn cooldown_for_level(cooldowns: &[i32], level: i32) -> i32 {
    if cooldowns.is_empty() {
        return 0;
    }
    let idx = if level <= 0 {
        0
    } else {
        (level as usize).saturating_sub(1).min(cooldowns.len() - 1)
    };
    cooldowns[idx]
}

fn build_support_decks(
    region: &str,
    friend_code: &str,
    guid: &str,
    parsed: &ParsedRayshiftPage,
) -> Vec<FgoSupportDeck> {
    if parsed.servants.is_empty() {
        return Vec::new();
    }

    let mut svt_nos: HashSet<i64> = HashSet::new();
    let mut ce_nos: HashSet<i64> = HashSet::new();
    let mut cc_nos: HashSet<i64> = HashSet::new();

    for s in &parsed.servants {
        if s.collection_no > 0 {
            svt_nos.insert(s.collection_no);
        }
        for &(_, cc_no) in &s.command_codes {
            if cc_no > 0 {
                cc_nos.insert(cc_no);
            }
        }
    }
    for ce in &parsed.ces {
        if ce.collection_no > 0 {
            ce_nos.insert(ce.collection_no);
        }
    }

    let svt_vec: Vec<i64> = svt_nos.into_iter().collect();
    let ce_vec: Vec<i64> = ce_nos.into_iter().collect();
    let cc_vec: Vec<i64> = cc_nos.into_iter().collect();

    let (svt_map, ce_map, cc_map) = std::thread::scope(|s| {
        let h_svt = s.spawn(|| ensure_servants_cached(region, &svt_vec));
        let h_ce = s.spawn(|| ensure_equips_cached(region, &ce_vec));
        let h_cc = s.spawn(|| ensure_ccs_cached(region, &cc_vec));
        (
            h_svt.join().unwrap_or_default(),
            h_ce.join().unwrap_or_default(),
            h_cc.join().unwrap_or_default(),
        )
    });

    let mut ce_lookup: HashMap<(String, usize, usize), &ParsedRayshiftCe> = HashMap::new();
    for ce in &parsed.ces {
        ce_lookup.insert((ce.kind.clone(), ce.deck_index, ce.slot_index), ce);
    }

    let mut decks_map: HashMap<(String, usize), Vec<FgoSupportServant>> = HashMap::new();

    for raw in &parsed.servants {
        let slot_class = SLOT_CLASSES
            .get(raw.slot_index)
            .copied()
            .unwrap_or("Extra")
            .to_string();
        let detail = svt_map.get(&raw.collection_no);

        let name = detail
            .map(|d| d.name.clone())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| {
                if !raw.title_name.is_empty() {
                    raw.title_name.clone()
                } else {
                    format!("Servant #{}", raw.collection_no)
                }
            });

        let cards = if !raw.cards.is_empty() {
            raw.cards.clone()
        } else {
            detail.map(|d| d.cards.clone()).unwrap_or_default()
        };

        let skills: Vec<FgoServantSkill> = detail
            .map(|d| {
                d.skills
                    .iter()
                    .enumerate()
                    .map(|(i, sk)| {
                        let lv = raw.skill_levels.get(i).copied().unwrap_or(1);
                        let hi = raw.skill_highlights.get(i).copied().unwrap_or(false);
                        FgoServantSkill {
                            num: sk.num,
                            name: sk.name.clone(),
                            level: lv,
                            upgraded: sk.upgraded || hi,
                            cooldown: cooldown_for_level(&sk.cooldowns, lv),
                            icon_url: sk.icon_url.clone(),
                            detail: sk.detail.clone(),
                            multipliers: sk.multipliers.clone(),
                        }
                    })
                    .collect()
            })
            .unwrap_or_default();

        let append_skills: Vec<FgoAppendSkill> = detail
            .map(|d| {
                d.append_skills
                    .iter()
                    .enumerate()
                    .map(|(i, ap)| FgoAppendSkill {
                        num: ap.num,
                        name: ap.name.clone(),
                        level: raw.append_levels.get(i).copied().unwrap_or(0),
                        icon_url: ap.icon_url.clone(),
                        detail: ap.detail.clone(),
                    })
                    .collect()
            })
            .unwrap_or_default();

        let noble_phantasm = detail.and_then(|d| d.noble_phantasm.clone()).map(|mut np| {
            np.level = raw.np_level;
            np
        });

        let command_codes: Vec<FgoCommandCode> = raw
            .command_codes
            .iter()
            .map(|&(card_index, cc_no)| {
                if let Some(c) = cc_map.get(&cc_no) {
                    FgoCommandCode {
                        collection_no: cc_no,
                        name: c.name.clone(),
                        rarity: c.rarity,
                        icon_url: c.icon_url.clone(),
                        detail: c.detail.clone(),
                        card_index,
                    }
                } else {
                    FgoCommandCode {
                        collection_no: cc_no,
                        name: format!("Command Code #{cc_no}"),
                        rarity: 0,
                        icon_url: String::new(),
                        detail: String::new(),
                        card_index,
                    }
                }
            })
            .collect();

        let ce = ce_lookup
            .get(&(raw.kind.clone(), raw.deck_index, raw.slot_index))
            .map(|raw_ce| {
                let info = ce_map.get(&raw_ce.collection_no);
                FgoSupportCe {
                    collection_no: raw_ce.collection_no,
                    name: info
                        .map(|i| i.name.clone())
                        .filter(|s| !s.is_empty())
                        .unwrap_or_else(|| {
                            if !raw_ce.title_name.is_empty() {
                                raw_ce.title_name.clone()
                            } else {
                                format!("Craft Essence #{}", raw_ce.collection_no)
                            }
                        }),
                    rarity: info.map(|i| i.rarity).unwrap_or(0),
                    level: raw_ce.level,
                    atk: raw_ce.atk,
                    hp: raw_ce.hp,
                    mlb: raw_ce.mlb,
                    face_url: info.map(|i| i.face_url.clone()).unwrap_or_default(),
                    portrait_url: info.map(|i| i.portrait_url.clone()).unwrap_or_default(),
                    effect: info.map(|i| i.effect.clone()).unwrap_or_default(),
                    mlb_effect: info.map(|i| i.mlb_effect.clone()).unwrap_or_default(),
                    atlas_url: info
                        .map(|i| i.atlas_url.clone())
                        .unwrap_or_else(|| {
                            format!("{ATLAS_DB_BASE}/{region}/craft-essence/{}", raw_ce.collection_no)
                        }),
                }
            });

        let svt = FgoSupportServant {
            slot_index: raw.slot_index,
            slot_class,
            collection_no: raw.collection_no,
            servant_id: detail.map(|d| d.id).unwrap_or(0),
            name,
            class_name: detail
                .map(|d| d.class_name.clone())
                .unwrap_or_else(|| "Extra".to_string()),
            rarity: detail.map(|d| d.rarity).unwrap_or(0),
            attribute: detail.map(|d| d.attribute.clone()).unwrap_or_default(),
            level: raw.level,
            np_level: raw.np_level,
            atk: raw.atk,
            hp: raw.hp,
            fou_atk: raw.fou_atk,
            fou_hp: raw.fou_hp,
            skill_levels: raw.skill_levels.clone(),
            append_levels: raw.append_levels.clone(),
            cards,
            face_url: detail.map(|d| d.face_url.clone()).unwrap_or_default(),
            portrait_url: detail.map(|d| d.portrait_url.clone()).unwrap_or_default(),
            ascension_urls: detail.map(|d| d.ascension_urls.clone()).unwrap_or_default(),
            narrow_url: detail.map(|d| d.narrow_url.clone()).unwrap_or_default(),
            skills,
            append_skills,
            noble_phantasm,
            command_codes,
            ce,
            atlas_url: detail
                .map(|d| d.atlas_url.clone())
                .unwrap_or_else(|| format!("{ATLAS_DB_BASE}/{region}/servant/{}", raw.collection_no)),
        };

        decks_map
            .entry((raw.kind.clone(), raw.deck_index))
            .or_default()
            .push(svt);
    }

    let reg_lower = region.to_ascii_lowercase();
    let mut decks: Vec<FgoSupportDeck> = decks_map
        .into_iter()
        .map(|((kind, deck_index), mut servants)| {
            servants.sort_by_key(|s| s.slot_index);
            let deck_bit = deck_bit_for(&kind, deck_index);
            let image_url = if !guid.is_empty() && !friend_code.is_empty() {
                format!(
                    "{RAYSHIFT_BASE}/static/images/deck-gen/{reg_lower}/{friend_code}/{guid}/{deck_bit}/9.png"
                )
            } else {
                String::new()
            };
            FgoSupportDeck {
                key: format!("{}_{}", kind.to_ascii_lowercase(), deck_index),
                label: format!("{kind} {deck_index}"),
                kind,
                deck_index,
                deck_bit,
                image_url,
                servants,
            }
        })
        .collect();

    decks.sort_by_key(|d| (if d.kind == "Normal" { 0usize } else { 1usize }, d.deck_index));
    decks
}

fn refresh_dynamic_fields(profile: &mut FgoProfile, stored: &StoredFgoConfig, now: i64) {
    profile.ap = compute_ap_state(
        stored.saved_ap,
        stored.effective_max_ap(),
        stored.ap_updated_at,
        now,
    );
    profile.daily_gate = compute_daily_gate_at(&profile.account.region, now);
    for ev in &mut profile.active_events {
        ev.ends_in_secs = ev.ended_at.saturating_sub(now).max(0);
        ev.starts_in_secs = 0;
    }
    for ev in &mut profile.active_campaigns {
        ev.ends_in_secs = ev.ended_at.saturating_sub(now).max(0);
        ev.starts_in_secs = 0;
    }
    for ev in &mut profile.upcoming_events {
        ev.starts_in_secs = ev.started_at.saturating_sub(now).max(0);
        ev.ends_in_secs = ev.ended_at.saturating_sub(now).max(0);
    }
    if let Some(ref mut w) = profile.weekly_missions {
        w.ends_in_secs = w.ended_at.saturating_sub(now).max(0);
    }
    for c in &mut profile.campaign_missions {
        c.ends_in_secs = c.ended_at.saturating_sub(now).max(0);
    }
}

/* ===========================
   PUBLIC API FUNCTIONS
=========================== */

pub fn get_fgo_status_sync() -> FgoStatus {
    let stored = load_stored_config();
    if !stored.is_connected() {
        return FgoStatus {
            connected: false,
            account: None,
        };
    }
    FgoStatus {
        connected: true,
        account: Some(stored.to_account()),
    }
}

pub fn save_fgo_account_sync(
    region: &str,
    friend_code: &str,
    master_name: Option<String>,
    master_level: Option<i64>,
) -> Result<FgoStatus, String> {
    let (norm_region, mut parsed_code) = parse_fgo_input(region, friend_code)?;
    let supplied_name = master_name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let supplied_level = master_level.filter(|&lv| lv > 0);

    if parsed_code.is_empty() && supplied_name.is_none() {
        return Err(
            "Enter your 9-digit Friend Code (or a Rayshift URL), or provide a Master Name for manual tracking."
                .to_string(),
        );
    }

    let prev = load_stored_config();
    let same_account =
        prev.is_connected() && prev.region == norm_region && prev.friend_code == parsed_code;

    let mut resolved_name = supplied_name.clone().unwrap_or_default();
    let mut resolved_level = supplied_level.unwrap_or(140);
    let mut rayshift_synced = false;
    let mut last_login = 0i64;
    let mut last_rayshift_update = 0i64;

    if !parsed_code.is_empty() && (norm_region == "NA" || norm_region == "JP") {
        if let Ok(meta) = fetch_rayshift_meta(&norm_region, &parsed_code) {
            if meta.code.len() == 9 {
                parsed_code = meta.code;
            }
            if !meta.name.is_empty() {
                resolved_name = meta.name;
            }
            if meta.level > 0 {
                resolved_level = meta.level;
            }
            last_login = meta.last_login;
            last_rayshift_update = meta.last_update;
            rayshift_synced = true;
        }
    }

    if resolved_name.is_empty() {
        resolved_name = if same_account && !prev.master_name.is_empty() {
            prev.master_name.clone()
        } else {
            "Master".to_string()
        };
    }

    let now = now_unix_secs();
    let default_max = max_ap_for_level(resolved_level);
    let (saved_ap, custom_max_ap, ap_updated_at) = if same_account && prev.ap_updated_at > 0 {
        (prev.saved_ap, prev.custom_max_ap, prev.ap_updated_at)
    } else {
        (default_max, None, now)
    };

    let next = StoredFgoConfig {
        region: norm_region,
        friend_code: parsed_code,
        master_name: resolved_name,
        master_level: resolved_level,
        message: if same_account {
            prev.message
        } else {
            String::new()
        },
        rayshift_synced,
        last_login,
        last_rayshift_update,
        saved_ap,
        custom_max_ap,
        ap_updated_at,
    };

    save_stored_config(&next)?;
    clear_profile_cache();

    Ok(FgoStatus {
        connected: true,
        account: Some(next.to_account()),
    })
}

pub fn disconnect_fgo_sync() -> Result<(), String> {
    let cfg = config_path();
    if cfg.exists() {
        fs::remove_file(&cfg)
            .map_err(|e| format!("Failed to remove FGO config: {e}"))?;
    }
    clear_profile_cache();
    Ok(())
}

pub fn fetch_fgo_profile_sync(force_refresh: Option<bool>) -> FgoNotesResponse {
    let force = force_refresh.unwrap_or(false);
    let mut stored = load_stored_config();
    if !stored.is_connected() {
        return FgoNotesResponse {
            connected: false,
            fetched_at: now_iso_like(),
            profile: None,
            error: None,
        };
    }

    let now = now_unix_secs();
    if !force {
        if let Some((mut cached, needs_translation)) = get_fresh_mem_profile() {
            if cached.account.region == stored.region
                && cached.account.friend_code == stored.friend_code
            {
                refresh_dynamic_fields(&mut cached, &stored, now);
                // Sanitized when it was cached; only text left untranslated then is retried.
                let mut cache_dirty = false;
                if needs_translation {
                    translate_fgo_profile_in_place(&mut cached);
                    cache_dirty = true;
                }
                let reg_for_banners = cached.account.region.clone();
                if enrich_event_banners_for_lists(
                    &reg_for_banners,
                    &mut cached.active_events,
                    &mut cached.active_campaigns,
                    &mut cached.upcoming_events,
                ) {
                    cache_dirty = true;
                }
                if cache_dirty {
                    save_profile_cache(&cached);
                }
                return FgoNotesResponse {
                    connected: true,
                    fetched_at: now_iso_like(),
                    profile: Some(cached),
                    error: None,
                };
            }
        }
    }

    let region = normalize_region(&stored.region);
    let friend_code = stored.friend_code.clone();
    let supports_rayshift = !friend_code.is_empty() && (region == "NA" || region == "JP");

    let (rs_meta_res, rs_html_res, raw_events, raw_missions, svt_index_res) =
        std::thread::scope(|s| {
            let h_meta = supports_rayshift
                .then(|| s.spawn(|| fetch_rayshift_meta(&region, &friend_code)));
            let h_html = supports_rayshift
                .then(|| s.spawn(|| fetch_rayshift_html(&region, &friend_code)));
            let h_events = s.spawn(|| load_or_fetch_raw_events(&region, force));
            let h_missions = s.spawn(|| load_or_fetch_raw_missions(&region, force));
            let h_index = s.spawn(|| load_or_fetch_servant_index(&region));

            (
                h_meta.and_then(|h| h.join().ok()),
                h_html.and_then(|h| h.join().ok()),
                h_events.join().unwrap_or_default(),
                h_missions.join().unwrap_or_default(),
                h_index.join().unwrap_or_else(|_| Err("Thread panicked".to_string())),
            )
        });

    let mut non_fatal_error: Option<String> = None;
    let mut guid = String::new();
    let mut decks: Vec<FgoSupportDeck> = Vec::new();
    let mut config_dirty = false;

    if supports_rayshift {
        match rs_meta_res {
            Some(Ok(meta)) => {
                if !meta.name.is_empty() && meta.name != stored.master_name {
                    stored.master_name = meta.name;
                    config_dirty = true;
                }
                if meta.level > 0 && meta.level != stored.master_level {
                    stored.master_level = meta.level;
                    config_dirty = true;
                }
                if meta.last_login != stored.last_login {
                    stored.last_login = meta.last_login;
                    config_dirty = true;
                }
                if meta.last_update != stored.last_rayshift_update {
                    stored.last_rayshift_update = meta.last_update;
                    config_dirty = true;
                }
                if !stored.rayshift_synced {
                    stored.rayshift_synced = true;
                    config_dirty = true;
                }
                guid = meta.guid;
            }
            Some(Err(e)) => {
                non_fatal_error = Some(e);
            }
            None => {}
        }

        if let Some(Ok(html)) = rs_html_res {
            let parsed = parse_rayshift_html(&html);
            if !parsed.message.is_empty() && parsed.message != stored.message {
                stored.message = parsed.message.clone();
                config_dirty = true;
            }
            decks = build_support_decks(&region, &friend_code, &guid, &parsed);
            if !decks.is_empty() && !stored.rayshift_synced {
                stored.rayshift_synced = true;
                config_dirty = true;
            }
        }
    }

    if config_dirty {
        let _ = save_stored_config(&stored);
    }

    let (mut active_events, mut active_campaigns, mut upcoming_events) =
        classify_events(&raw_events, &region, now);
    enrich_event_banners_for_lists(
        &region,
        &mut active_events,
        &mut active_campaigns,
        &mut upcoming_events,
    );
    let (weekly_missions, campaign_missions) = classify_missions(&raw_missions, now);
    let servant_count_in_region = svt_index_res.as_ref().map(|v| v.len()).unwrap_or(0);

    // If Rayshift failed AND we have previously cached decks for this same account, preserve them as stale
    let mut stale = false;
    if decks.is_empty() && supports_rayshift && non_fatal_error.is_some() {
        if let Some((prev_profile, _)) = load_profile_disk_cache() {
            if prev_profile.account.region == region
                && prev_profile.account.friend_code == friend_code
                && !prev_profile.decks.is_empty()
            {
                decks = prev_profile.decks;
                stale = true;
            }
        }
    }

    let ap = compute_ap_state(
        stored.saved_ap,
        stored.effective_max_ap(),
        stored.ap_updated_at,
        now,
    );
    let daily_gate = compute_daily_gate_at(&region, now);

    let mut profile = FgoProfile {
        account: stored.to_account(),
        ap,
        daily_gate,
        decks,
        active_events,
        active_campaigns,
        upcoming_events,
        weekly_missions,
        campaign_missions,
        servant_count_in_region,
        stale,
    };

    translate_fgo_profile_in_place(&mut profile);

    if !stale {
        save_profile_cache(&profile);
    }

    FgoNotesResponse {
        connected: true,
        fetched_at: now_iso_like(),
        profile: Some(profile),
        error: non_fatal_error,
    }
}

pub fn update_fgo_ap_sync(current_ap: i32, max_ap: Option<i32>) -> Result<FgoApState, String> {
    let mut stored = load_stored_config();
    if !stored.is_connected() {
        return Err("Fate/Grand Order is not connected.".to_string());
    }
    let clamped_ap = current_ap.clamp(0, 9_999);
    if let Some(m) = max_ap {
        if m > 0 {
            stored.custom_max_ap = Some(m.clamp(20, 999));
        } else {
            stored.custom_max_ap = None;
        }
    }
    let now = now_unix_secs();
    stored.saved_ap = clamped_ap;
    stored.ap_updated_at = now;
    save_stored_config(&stored)?;

    let ap_state = compute_ap_state(stored.saved_ap, stored.effective_max_ap(), now, now);

    // Keep cached profile in sync
    if let Ok(mut guard) = PROFILE_MEM_CACHE.get_or_init(|| RwLock::new(None)).write() {
        if let Some(mem) = guard.as_mut() {
            mem.profile.ap = ap_state.clone();
        }
    }
    if let Some((mut disk, needs_translation)) = load_profile_disk_cache() {
        disk.ap = ap_state.clone();
        write_profile_disk_cache_at(&profile_cache_path(), &disk, needs_translation);
    }

    Ok(ap_state)
}

pub fn search_fgo_servants_sync(
    query: &str,
    class_name: Option<&str>,
    rarity: Option<u8>,
    region: Option<&str>,
) -> Result<Vec<FgoServantIndexEntry>, String> {
    let resolved_region = region
        .map(normalize_region)
        .unwrap_or_else(|| {
            let stored = load_stored_config();
            if stored.is_connected() {
                normalize_region(&stored.region)
            } else {
                "NA".to_string()
            }
        });

    let index = load_or_fetch_servant_index(&resolved_region)?;
    let q = query.trim().to_ascii_lowercase();
    let class_filter = class_name
        .map(|s| s.trim().to_ascii_lowercase().replace(' ', ""))
        .filter(|s| !s.is_empty() && s != "all");

    let mut matches: Vec<FgoServantIndexEntry> = index
        .into_iter()
        .filter(|entry| {
            if let Some(r) = rarity {
                if entry.rarity != r {
                    return false;
                }
            }
            if let Some(ref cf) = class_filter {
                let ec = entry.class_name.to_ascii_lowercase().replace(' ', "");
                if ec != *cf {
                    return false;
                }
            }
            if q.is_empty() {
                return true;
            }
            entry.name.to_ascii_lowercase().contains(&q)
                || entry.class_name.to_ascii_lowercase().contains(&q)
                || entry.collection_no.to_string() == q
        })
        .collect();

    matches.sort_by(|a, b| {
        if !q.is_empty() {
            let a_exact = a.name.to_ascii_lowercase() == q;
            let b_exact = b.name.to_ascii_lowercase() == q;
            if a_exact != b_exact {
                return b_exact.cmp(&a_exact);
            }
            let a_prefix = a.name.to_ascii_lowercase().starts_with(&q);
            let b_prefix = b.name.to_ascii_lowercase().starts_with(&q);
            if a_prefix != b_prefix {
                return b_prefix.cmp(&a_prefix);
            }
        }
        b.rarity
            .cmp(&a.rarity)
            .then_with(|| b.collection_no.cmp(&a.collection_no))
    });

    matches.truncate(80);
    let cjk_names: Vec<String> = matches
        .iter()
        .filter(|e| contains_cjk_or_kana(&e.name))
        .map(|e| e.name.clone())
        .collect();
    if !cjk_names.is_empty() {
        let tr_map = translate_texts_to_english(&resolved_region, &cjk_names);
        for entry in &mut matches {
            apply_tr(&mut entry.name, &tr_map);
        }
    }
    for entry in &mut matches {
        entry.name = sanitize_fgo_name(&entry.name);
    }
    Ok(matches)
}

pub fn fetch_fgo_servant_detail_sync(
    collection_no: i64,
    region: Option<&str>,
) -> Result<FgoServantDossier, String> {
    if collection_no <= 0 {
        return Err("Invalid Servant collection number.".to_string());
    }
    let resolved_region = region
        .map(normalize_region)
        .unwrap_or_else(|| {
            let stored = load_stored_config();
            if stored.is_connected() {
                normalize_region(&stored.region)
            } else {
                "NA".to_string()
            }
        });

    let cache = ensure_servants_cached(&resolved_region, &[collection_no]);
    let detail = cache.get(&collection_no).ok_or_else(|| {
        format!(
            "Servant #{collection_no} was not found in Atlas Academy ({resolved_region})."
        )
    })?;

    let skills: Vec<FgoServantSkill> = detail
        .skills
        .iter()
        .map(|sk| FgoServantSkill {
            num: sk.num,
            name: sk.name.clone(),
            level: 10,
            upgraded: sk.upgraded,
            cooldown: cooldown_for_level(&sk.cooldowns, 10),
            icon_url: sk.icon_url.clone(),
            detail: sk.detail.clone(),
            multipliers: sk.multipliers.clone(),
        })
        .collect();

    let append_skills: Vec<FgoAppendSkill> = detail
        .append_skills
        .iter()
        .map(|ap| FgoAppendSkill {
            num: ap.num,
            name: ap.name.clone(),
            level: 10,
            icon_url: ap.icon_url.clone(),
            detail: ap.detail.clone(),
        })
        .collect();

    let mut dossier = FgoServantDossier {
        id: detail.id,
        collection_no: detail.collection_no,
        name: detail.name.clone(),
        original_name: detail.original_name.clone(),
        class_name: detail.class_name.clone(),
        rarity: detail.rarity,
        cost: detail.cost,
        attribute: detail.attribute.clone(),
        gender: detail.gender.clone(),
        atk_base: detail.atk_base,
        atk_max: detail.atk_max,
        hp_base: detail.hp_base,
        hp_max: detail.hp_max,
        lv_max: detail.lv_max,
        cards: detail.cards.clone(),
        face_url: detail.face_url.clone(),
        ascension_urls: detail.ascension_urls.clone(),
        narrow_url: detail.narrow_url.clone(),
        skills,
        append_skills,
        passive_skills: detail.passive_skills.clone(),
        noble_phantasm: detail.noble_phantasm.clone(),
        atlas_url: detail.atlas_url.clone(),
    };
    translate_servant_dossier_in_place(&mut dossier, &resolved_region);
    Ok(dossier)
}

#[allow(dead_code)]
pub(crate) fn fetch_fgo_stamina_sync() -> Result<(i32, i32, String), String> {
    let stored = load_stored_config();
    if !stored.is_connected() {
        return Err("Fate/Grand Order is not connected.".to_string());
    }
    let ap = compute_ap_state(
        stored.saved_ap,
        stored.effective_max_ap(),
        stored.ap_updated_at,
        now_unix_secs(),
    );
    Ok((ap.current_ap, ap.max_ap, "AP".to_string()))
}

/* ===========================
   UNIT TESTS
=========================== */

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_friend_codes_and_rayshift_urls() {
        assert_eq!(
            parse_fgo_input("NA", "031,902,622").unwrap(),
            ("NA".to_string(), "031902622".to_string())
        );
        assert_eq!(
            parse_fgo_input("NA", "031 902 622").unwrap(),
            ("NA".to_string(), "031902622".to_string())
        );
        assert_eq!(
            parse_fgo_input("NA", "031902622").unwrap(),
            ("NA".to_string(), "031902622".to_string())
        );
        assert_eq!(
            parse_fgo_input("NA", "https://rayshift.io/jp/123456789").unwrap(),
            ("JP".to_string(), "123456789".to_string())
        );
        assert_eq!(
            parse_fgo_input("JP", "https://rayshift.io/na/031,902,622?tab=normal").unwrap(),
            ("NA".to_string(), "031902622".to_string())
        );
        assert_eq!(
            parse_fgo_input("CN", "").unwrap(),
            ("CN".to_string(), String::new())
        );
        assert!(parse_fgo_input("NA", "12345").is_err());
        assert_eq!(format_friend_code("031902622"), "031,902,622");
    }

    #[test]
    fn max_ap_table_boundaries_and_defaults() {
        assert_eq!(max_ap_for_level(0), 140);
        assert_eq!(max_ap_for_level(-5), 140);
        assert_eq!(max_ap_for_level(1), 20);
        assert_eq!(max_ap_for_level(100), 125);
        assert_eq!(max_ap_for_level(140), 140);
        assert_eq!(max_ap_for_level(170), 146);
        assert_eq!(max_ap_for_level(200), 152);
        assert_eq!(max_ap_for_level(999), 152);
    }

    #[test]
    fn ap_regen_and_overflow_math() {
        // Normal regen: 100/140 after 650s -> +2 AP (102/140), 250s to next, 38*300 - 50 = 11350s to full
        let s1 = compute_ap_state(100, 140, 1_000, 1_650);
        assert_eq!(s1.current_ap, 102);
        assert_eq!(s1.max_ap, 140);
        assert_eq!(s1.secs_until_next_ap, 250);
        assert_eq!(s1.secs_until_full, 11_350);
        assert!(!s1.is_capped);
        assert!(!s1.is_overflow);

        // Capped naturally via regen
        let s2 = compute_ap_state(138, 140, 1_000, 1_000 + 900);
        assert_eq!(s2.current_ap, 140);
        assert_eq!(s2.secs_until_next_ap, 0);
        assert_eq!(s2.secs_until_full, 0);
        assert!(s2.is_capped);
        assert!(!s2.is_overflow);

        // Overflow from Golden Apple preserved without clamping down
        let s3 = compute_ap_state(280, 142, 1_000, 5_000);
        assert_eq!(s3.current_ap, 280);
        assert_eq!(s3.secs_until_next_ap, 0);
        assert_eq!(s3.secs_until_full, 0);
        assert!(s3.is_capped);
        assert!(s3.is_overflow);
    }

    #[test]
    fn parses_rayshift_html_servant_ce_and_ignores_half_view() {
        let html = r#"
        <html>
          <body>
            <h5 class="player-description">Welcome to Chaldea &amp; Co.</h5>
            <span id="custom-message">Castoria &amp; Oberon &#x27;25 &#xE9;lite</span>
            <div class="support-full-view">
              <div class="svt-card">
                <div class="card-inner" id="_Normal_1_5_abc123" title="Altria Caster">
                  <a href="https://apps.atlasacademy.io/db/#/NA/servant/284">Atlas</a>
                  <div class="command-cards">
                    <div class="cc-q"></div>
                    <div class="cc-a"><a href="https://apps.atlasacademy.io/db/#/NA/command-code/95">CC</a></div>
                    <div class="cc-a"></div>
                    <div class="cc-a"></div>
                    <div class="cc-b"></div>
                  </div>
                  <div class="skill-levels-main">
                    <span class="append-number card-highlight">10</span>
                    <span class="append-number">10</span>
                    <span class="append-number">10</span>
                  </div>
                  <div class="np-level">NP 5</div>
                  <div class="skill-levels-alt">
                    <span class="append-number">—</span>
                    <span class="append-number">10</span>
                    <span class="append-number">&#x2014;</span>
                    <span class="append-number">6</span>
                    <span class="append-number">1</span>
                  </div>
                  <div class="servant-level">Lv. 100</div>
                  <div class="servant-hp-atk">
                    HP <span class="fou-gold" alt="200">18432</span>
                    ATK <span class="fou-gold" alt="200">13598</span>
                  </div>
                </div>
              </div>
              <div class="ce-container">
                <div class="craft-essence">
                  <div class="craft-essence-inner" id="_Normal_1_ce5_def456" title="Chaldea Teatime">
                    <a href="https://apps.atlasacademy.io/db/#/NA/craft-essence/883">CE</a>
                    <span class="mlb-icon"></span>
                    <div>Lv. 100</div>
                    <div>HP <span>1000</span> ATK <span>1000</span></div>
                  </div>
                </div>
              </div>
            </div>
            <div class="support-half-view">
              <div class="svt-card">
                <div class="card-inner" id="_Normal_1_5_dup" title="Duplicate">
                  <a href="https://apps.atlasacademy.io/db/#/NA/servant/284">Dup</a>
                </div>
              </div>
            </div>
          </body>
        </html>
        "#;

        let parsed = parse_rayshift_html(html);
        assert_eq!(parsed.message, "Castoria & Oberon '25 élite");
        assert_eq!(parsed.servants.len(), 1);
        assert_eq!(parsed.ces.len(), 1);

        let svt = &parsed.servants[0];
        assert_eq!(svt.kind, "Normal");
        assert_eq!(svt.deck_index, 1);
        assert_eq!(svt.slot_index, 5);
        assert_eq!(svt.collection_no, 284);
        assert_eq!(svt.title_name, "Altria Caster");
        assert_eq!(svt.level, 100);
        assert_eq!(svt.np_level, 5);
        assert_eq!(svt.hp, 18432);
        assert_eq!(svt.fou_hp, 2000);
        assert_eq!(svt.atk, 13598);
        assert_eq!(svt.fou_atk, 2000);
        assert_eq!(svt.skill_levels, vec![10, 10, 10]);
        assert_eq!(svt.skill_highlights, vec![true, false, false]);
        assert_eq!(svt.append_levels, vec![0, 10, 0, 6, 1]);
        assert_eq!(svt.cards, vec!["quick", "arts", "arts", "arts", "buster"]);
        assert_eq!(svt.command_codes, vec![(1, 95)]);

        let ce = &parsed.ces[0];
        assert_eq!(ce.kind, "Normal");
        assert_eq!(ce.deck_index, 1);
        assert_eq!(ce.slot_index, 5);
        assert_eq!(ce.collection_no, 883);
        assert_eq!(ce.title_name, "Chaldea Teatime");
        assert_eq!(ce.level, 100);
        assert_eq!(ce.hp, 1000);
        assert_eq!(ce.atk, 1000);
        assert!(ce.mlb);
    }

    #[test]
    fn daily_gate_schedule_and_resets() {
        // 2025-01-06 00:00:00 UTC is Monday (1736121600)
        // Let's verify: 1736121600 / 86400 = 20094; (20094 + 4) % 7 = 20098 % 7 = 1 (Monday)
        let mon_00_utc: i64 = 1_736_121_600;
        assert_eq!(weekday_from_unix(mon_00_utc), 1);

        // At Monday 00:00 UTC:
        // NA UTC-8 is Sunday 16:00 -> Sunday (All Classes, Saber)
        // NA daily login reset is 04:00 UTC -> 4h (14400s) away
        // NA weekly reset is Monday 00:00 UTC -> exactly now, so next week (604800s)
        let na_sun = compute_daily_gate_at("NA", mon_00_utc);
        assert_eq!(na_sun.day_name, "Sunday");
        assert_eq!(na_sun.ember_classes, vec!["All Classes"]);
        assert_eq!(na_sun.training_class, "Saber");
        assert_eq!(na_sun.daily_reset_in_secs, 4 * 3_600);
        assert_eq!(na_sun.weekly_reset_in_secs, 7 * 86_400);

        // At Monday 10:00 UTC:
        // NA UTC-8 is Monday 02:00 -> Monday (Lancer/Assassin, Archer)
        // JP UTC+9 is Monday 19:00 -> Monday (Lancer/Assassin, Archer), daily reset 19:00 UTC -> 9h away
        let mon_10_utc = mon_00_utc + 10 * 3_600;
        let na_mon = compute_daily_gate_at("NA", mon_10_utc);
        assert_eq!(na_mon.day_name, "Monday");
        assert_eq!(na_mon.ember_classes, vec!["Lancer", "Assassin"]);
        assert_eq!(na_mon.training_class, "Archer");

        let jp_mon = compute_daily_gate_at("JP", mon_10_utc);
        assert_eq!(jp_mon.day_name, "Monday");
        assert_eq!(jp_mon.server_label, "JP (UTC+9)");
        assert_eq!(jp_mon.daily_reset_in_secs, 9 * 3_600);
    }

    #[test]
    #[ignore = "hits live Rayshift.io and Atlas Academy APIs"]
    fn live_end_to_end_na_profile_and_compendium() {
        let status = save_fgo_account_sync("NA", "031,902,622", None, None)
            .expect("save_fgo_account_sync failed");
        assert!(status.connected);
        let acct = status.account.expect("account missing");
        assert_eq!(acct.region, "NA");
        assert_eq!(acct.friend_code, "031902622");
        assert!(acct.rayshift_synced, "expected Rayshift sync to succeed");
        assert!(acct.master_level > 0, "expected positive Master Level");

        let resp = fetch_fgo_profile_sync(Some(true));
        assert!(resp.connected);
        let profile = resp.profile.expect("profile missing");
        assert!(!profile.decks.is_empty(), "expected parsed support decks");
        let first_deck = &profile.decks[0];
        assert!(!first_deck.servants.is_empty(), "expected servants in deck 1");
        let first_svt = &first_deck.servants[0];
        assert!(first_svt.collection_no > 0);
        assert!(!first_svt.portrait_url.is_empty(), "expected Atlas portrait URL");
        assert!(!first_svt.skills.is_empty(), "expected enriched skills");
        assert!(first_svt.noble_phantasm.is_some(), "expected enriched NP");
        assert!(profile.servant_count_in_region > 300, "expected 300+ NA servants");

        let hits = search_fgo_servants_sync("Altria", None, Some(5), Some("NA"))
            .expect("search_fgo_servants_sync failed");
        assert!(!hits.is_empty(), "expected Altria search hits");

        let dossier = fetch_fgo_servant_detail_sync(first_svt.collection_no, Some("NA"))
            .expect("fetch_fgo_servant_detail_sync failed");
        assert!(!dossier.ascension_urls.is_empty(), "expected ascension art URLs");
        assert!(!dossier.skills.is_empty(), "expected dossier skills");

        let updated_ap = update_fgo_ap_sync(80, None).expect("update_fgo_ap_sync failed");
        assert_eq!(updated_ap.current_ap, 80);
        assert!(updated_ap.max_ap >= 125);

        eprintln!(
            "LIVE FGO OK: {} (Lv.{}) | {} decks ({} svts in deck 1, first: {} Lv.{} NP{} CE={:?}) | {} active events, {} campaigns, weekly={} | {} index servants",
            profile.account.master_name,
            profile.account.master_level,
            profile.decks.len(),
            first_deck.servants.len(),
            first_svt.name,
            first_svt.level,
            first_svt.np_level,
            first_svt.ce.as_ref().map(|c| format!("{} Lv.{} MLB={}", c.name, c.level, c.mlb)),
            profile.active_events.len(),
            profile.active_campaigns.len(),
            profile.weekly_missions.as_ref().map(|w| w.missions.len()).unwrap_or(0),
            profile.servant_count_in_region
        );
    }

    #[test]
    fn cjk_detection_and_fgo_glossary_helpers() {
        assert!(!contains_cjk_or_kana("AP Cost 1/2 & Master Missions"));
        assert!(contains_cjk_or_kana("強化大成功・極大成功2倍!"));
        assert!(contains_cjk_or_kana("「オーディール・コール」でフリクエ3回クリア"));
        assert!(contains_cjk_or_kana("칼데아"));

        let pre = preprocess_fgo_terms("「オーディール・コール」でフリクエ3回クリア", "ja");
        assert!(pre.contains("Ordeal Call"));
        assert!(pre.contains("Free Quest"));
        assert_eq!(
            postprocess_fgo_translation("Clear 3 free quests in Odile Call"),
            "Clear 3 Free Quests in Ordeal Call"
        );
        assert_eq!(percent_encode_query("A B&C"), "A%20B%26C");
    }

    #[test]
    fn parses_rayshift_sibling_command_codes_div_all_five_slots() {
        let html = r#"
        <div class="support-full-view">
          <div class="svt-card">
            <div class="card-inner" id="_Normal_1_0_abc999" title="Sen no Rikyu">
              <a href="https://apps.atlasacademy.io/db/#/JP/servant/361">Atlas</a>
              <div class="command-cards">
                <div class="cc-q"></div>
                <div class="cc-q"></div>
                <div class="cc-a"></div>
                <div class="cc-b"></div>
                <div class="cc-b"></div>
              </div>
              <div class="command-codes">
                <a class="cc-74 cc-i cc no-highlight" href="https://apps.atlasacademy.io/db/#/JP/command-code/74"></a>
                <a class="cc-95 cc-i cc no-highlight" href="https://apps.atlasacademy.io/db/#/JP/command-code/95"></a>
                <a class="cc-112 cc-i cc no-highlight" href="https://apps.atlasacademy.io/db/#/JP/command-code/112"></a>
                <a class="cc-128 cc-i cc no-highlight" href="https://apps.atlasacademy.io/db/#/JP/command-code/128"></a>
                <a class="cc-144 cc-i cc no-highlight" href="https://apps.atlasacademy.io/db/#/JP/command-code/144"></a>
              </div>
              <div class="servant-level">Lv. 120</div>
              <div class="np-level">NP 5</div>
            </div>
          </div>
        </div>
        "#;

        let parsed = parse_rayshift_html(html);
        assert_eq!(parsed.servants.len(), 1);
        let svt = &parsed.servants[0];
        assert_eq!(svt.cards, vec!["quick", "quick", "arts", "buster", "buster"]);
        assert_eq!(
            svt.command_codes,
            vec![(0, 74), (1, 95), (2, 112), (3, 128), (4, 144)]
        );

        // Also verify sparse placeholders preserve exact card slot alignment
        let sparse_html = r#"
          <div class="command-cards">
            <div class="cc-q"></div>
            <div class="cc-a"></div>
            <div class="cc-a"></div>
            <div class="cc-b"></div>
            <div class="cc-b"></div>
          </div>
          <div class="command-codes">
            <div class="cc-empty"></div>
            <a class="cc-i cc" href="https://apps.atlasacademy.io/db/#/JP/command-code/74"><img src="x.png"></a>
            <span class="cc-empty"></span>
            <a class="cc-i cc" href="https://apps.atlasacademy.io/db/#/JP/command-code/128"></a>
            <div class="cc-empty"></div>
          </div>
        "#;
        let (sparse_cards, sparse_ccs) = parse_command_cards_and_codes(sparse_html);
        assert_eq!(sparse_cards.len(), 5);
        assert_eq!(sparse_ccs, vec![(1, 74), (3, 128)]);
    }

    #[test]
    fn resolves_atlas_append_placeholders_and_extracts_multipliers() {
        let sample = serde_json::json!({
            "id": 999001,
            "collectionNo": 999,
            "name": "dynamite rikyu",
            "className": "berserker",
            "rarity": 5,
            "cost": 16,
            "attribute": "man",
            "gender": "female",
            "atkBase": 1800,
            "atkMax": 12000,
            "hpBase": 2000,
            "hpMax": 14000,
            "lvMax": 90,
            "cards": ["quick", "quick", "arts", "buster", "buster"],
            "skills": [
                {
                    "num": 1,
                    "priority": 1,
                    "name": "power of light A",
                    "coolDown": [8,8,8,8,8,7,7,7,7,6],
                    "icon": "https://example.com/s1.png",
                    "detail": "[Time of the first and second comings] Increases ATK [Disadvantages] disabled for 1 horse",
                    "functions": [
                        {
                            "funcType": "addStateShort",
                            "funcPopupText": "ATK Up",
                            "buffs": [{ "name": "ATK Up", "type": "upAtk" }],
                            "svals": [
                                {"Value": 200}, {"Value": 210}, {"Value": 220}, {"Value": 230}, {"Value": 240},
                                {"Value": 250}, {"Value": 260}, {"Value": 270}, {"Value": 280}, {"Value": 300}
                            ]
                        },
                        {
                            "funcType": "gainNp",
                            "funcPopupText": "NP Gain",
                            "buffs": [],
                            "svals": [
                                {"Value": 2000}, {"Value": 2100}, {"Value": 2200}, {"Value": 2300}, {"Value": 2400},
                                {"Value": 2500}, {"Value": 2600}, {"Value": 2700}, {"Value": 2800}, {"Value": 3000}
                            ]
                        }
                    ]
                }
            ],
            "appendPassive": [
                {
                    "num": 1,
                    "skill": {
                        "name": "Extra Attack Boost",
                        "icon": "https://example.com/a1.png",
                        "detail": "Increase Extra Attack Card's effectiveness by {{1:Value:m}}% for yourself",
                        "functions": [{
                            "funcType": "addStateShort",
                            "svals": [{"Value": 300}, {"Value": 500}]
                        }]
                    }
                },
                {
                    "num": 2,
                    "skill": {
                        "name": "Load Magical Energy",
                        "icon": "https://example.com/a2.png",
                        "detail": "Begin battle with NP charged at {{1:Value:y}}% for yourself",
                        "functions": [{
                            "funcType": "gainNp",
                            "svals": [{"Value": 1000}, {"Value": 2000}]
                        }]
                    }
                },
                {
                    "num": 3,
                    "skill": {
                        "name": "Anti-Saber (ATK Up)",
                        "icon": "https://example.com/a3.png",
                        "detail": "Increase ATK against [Saber] class by {{1:Value:m}}% for yourself",
                        "functions": [{
                            "funcType": "addStateShort",
                            "svals": [{"Value": 200}, {"Value": 300}]
                        }]
                    }
                }
            ],
            "noblePhantasms": [
                {
                    "id": 1,
                    "priority": 1,
                    "name": "Yamatai combination B",
                    "card": "quick",
                    "rank": "EX",
                    "type": "Anti-military treasure",
                    "detail": "[Time of the Third Ascension] Powerful special attack attack against [Human] enemies",
                    "functions": [
                        {
                            "funcType": "damageNp",
                            "svals": [
                                {"Value": 6000}, {"Value": 8000}, {"Value": 9000}, {"Value": 9500}, {"Value": 10000}
                            ],
                            "svals2": [{"Value": 6000}],
                            "svals3": [{"Value": 6000}],
                            "svals4": [{"Value": 6000}],
                            "svals5": [{"Value": 6000}]
                        },
                        {
                            "funcType": "addStateShort",
                            "buffs": [{ "name": "NP Strength Up", "type": "upNpdamage" }],
                            "svals": [{"Value": 100}, {"Value": 100}, {"Value": 100}, {"Value": 100}, {"Value": 100}],
                            "svals2": [{"Value": 150}],
                            "svals3": [{"Value": 200}],
                            "svals4": [{"Value": 250}],
                            "svals5": [{"Value": 300}]
                        }
                    ]
                }
            ]
        });

        let parsed = parse_nice_servant(&sample, "JP").expect("expected parsed servant");
        assert_eq!(parsed.name, "Dynamite Rikyu");
        assert_eq!(parsed.skills[0].name, "Power of Light A");
        assert_eq!(
            parsed.skills[0].detail,
            "[Ascension 1–2] Increases ATK (Demerit) disabled if only 1 Servant"
        );
        assert_eq!(parsed.skills[0].multipliers.len(), 2);
        assert_eq!(parsed.skills[0].multipliers[0].label, "ATK Up");
        assert_eq!(parsed.skills[0].multipliers[0].scaling, "lv");
        assert_eq!(parsed.skills[0].multipliers[0].values[0], "20%");
        assert_eq!(parsed.skills[0].multipliers[0].values[9], "30%");
        assert_eq!(parsed.skills[0].multipliers[1].label, "NP Charge");
        assert_eq!(parsed.skills[0].multipliers[1].values[0], "20%");
        assert_eq!(parsed.skills[0].multipliers[1].values[9], "30%");

        assert_eq!(
            parsed.append_skills[0].detail,
            "Increase Extra Attack Card's effectiveness by 30–50% for yourself"
        );
        assert_eq!(
            parsed.append_skills[1].detail,
            "Begin battle with NP charged at 10–20% for yourself"
        );
        assert_eq!(
            parsed.append_skills[2].detail,
            "Increase ATK against [Saber] class by 20–30% for yourself"
        );
        assert!(!parsed.append_skills.iter().any(|a| a.detail.contains("{{")));

        let np = parsed.noble_phantasm.expect("expected NP");
        assert_eq!(np.name, "Yamatai Combination B");
        assert_eq!(np.np_type, "Anti-Army Noble Phantasm");
        assert_eq!(
            np.detail,
            "[Ascension 3] Powerful Special ATK against [Human] enemies"
        );
        assert_eq!(np.multipliers.len(), 2);
        assert_eq!(np.multipliers[0].scaling, "np");
        assert_eq!(
            np.multipliers[0].values,
            vec!["600%", "800%", "900%", "950%", "1000%"]
        );
        assert_eq!(np.multipliers[1].scaling, "oc");
        assert_eq!(
            np.multipliers[1].values,
            vec!["10%", "15%", "20%", "25%", "30%"]
        );
    }

    fn cache_fixture(mission_detail: &str, event_name: &str) -> FgoProfile {
        let stored = StoredFgoConfig {
            region: "NA".to_string(),
            friend_code: "123456789".to_string(),
            ..Default::default()
        };
        FgoProfile {
            account: stored.to_account(),
            ap: compute_ap_state(100, 144, 0, 0),
            daily_gate: compute_daily_gate_at("NA", 0),
            decks: Vec::new(),
            active_events: vec![FgoEventItem {
                id: 80_001,
                name: event_name.to_string(),
                event_type: "eventQuest".to_string(),
                category: "event".to_string(),
                started_at: 0,
                ended_at: 0,
                ends_in_secs: 0,
                starts_in_secs: 0,
                atlas_url: String::new(),
                banner_url: String::new(),
            }],
            active_campaigns: Vec::new(),
            upcoming_events: Vec::new(),
            weekly_missions: Some(FgoMasterMissionGroup {
                id: 1,
                title: "Weekly Missions".to_string(),
                is_weekly: true,
                started_at: 0,
                ended_at: 0,
                ends_in_secs: 0,
                missions: vec![FgoMasterMission {
                    id: 1,
                    detail: mission_detail.to_string(),
                }],
            }),
            campaign_missions: Vec::new(),
            servant_count_in_region: 0,
            stale: false,
        }
    }

    #[test]
    fn legacy_profile_cache_is_sanitized_once_on_load_and_persisted_back_clean() {
        let dir = std::env::temp_dir().join(format!("halcyon_fgo_cache_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("fgo_profile.json");

        // A pre-stamp cache: the raw `FgoProfile`, written before sanitizing moved to writes.
        let raw = "Disabled for 1 horse; Anti-military treasure; treasure phantom; special attack attack";
        let legacy = cache_fixture(raw, "Summer Event");
        atomic_write(&path, serde_json::to_string_pretty(&legacy).unwrap().as_bytes()).unwrap();

        let (migrated, needs_translation) = load_profile_disk_cache_at(&path).unwrap();
        let clean = "disabled if only 1 Servant; Anti-Army Noble Phantasm; Noble Phantasm; Special ATK";
        assert_eq!(migrated.weekly_missions.as_ref().unwrap().missions[0].detail, clean);
        assert!(!needs_translation);

        // Persisted back stamped and clean, with no extra field leaking into the profile JSON.
        let on_disk: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(on_disk["sanitized_v"], PROFILE_SANITIZE_V);
        assert_eq!(on_disk["weekly_missions"]["missions"][0]["detail"], clean);
        let ipc = serde_json::to_value(&migrated).unwrap();
        assert!(ipc.get("sanitized_v").is_none() && ipc.get("needs_translation").is_none());

        // Idempotent: a stamped cache is returned as written and not rewritten.
        let before = fs::read_to_string(&path).unwrap();
        let (again, _) = load_profile_disk_cache_at(&path).unwrap();
        assert_eq!(serde_json::to_value(&again).unwrap(), ipc);
        assert_eq!(fs::read_to_string(&path).unwrap(), before);
        let mut twice = migrated.clone();
        sanitize_fgo_profile_in_place(&mut twice);
        assert_eq!(serde_json::to_value(&twice).unwrap(), ipc, "sanitizing is idempotent");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn untranslated_text_is_flagged_at_write_time() {
        let dir = std::env::temp_dir().join(format!("halcyon_fgo_cache_cjk_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("fgo_profile.json");

        let jp = cache_fixture("Clear 10 quests", "\u{9ec4}\u{91d1}\u{306e}\u{9b42}");
        atomic_write(&path, serde_json::to_string(&jp).unwrap().as_bytes()).unwrap();
        let (_, needs_translation) = load_profile_disk_cache_at(&path).unwrap();
        assert!(needs_translation, "legacy migration flags CJK left in the cache");

        write_profile_disk_cache_at(&path, &cache_fixture("Clear 10 quests", "Summer"), false);
        let (profile, needs_translation) = load_profile_disk_cache_at(&path).unwrap();
        assert!(!needs_translation);
        assert_eq!(profile.active_events[0].name, "Summer");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn sanitizes_fgo_names_and_jp_translation_quirks() {
        assert_eq!(sanitize_fgo_name("dynamite rikyu"), "Dynamite Rikyu");
        assert_eq!(sanitize_fgo_name("power of light A"), "Power of Light A");
        assert_eq!(sanitize_fgo_name("power of darkness B"), "Power of Darkness B");
        assert_eq!(sanitize_fgo_name("Yamatai combination B"), "Yamatai Combination B");
        assert_eq!(sanitize_fgo_name("Sen no Rikyu"), "Sen no Rikyu");
        assert_eq!(sanitize_fgo_name("charisma of hope A++"), "Charisma of Hope A++");
        assert_eq!(sanitize_fgo_name("king of heroes EX"), "King of Heroes EX");
        assert_eq!(
            sanitize_fgo_text("Disabled for 1 horse; Anti-military treasure; treasure phantom; special attack attack"),
            "disabled if only 1 Servant; Anti-Army Noble Phantasm; Noble Phantasm; Special ATK"
        );
        assert_eq!(
            sanitize_fgo_text("[Time of the first and second comings] Grants buff [Disadvantages] [Time of the Third Ascension] Deals damage"),
            "[Ascension 1–2] Grants buff (Demerit) [Ascension 3] Deals damage"
        );
    }

    #[test]
    #[ignore = "hits live Atlas Academy JP + Google Translate APIs"]
    fn live_jp_auto_translation_events_missions_and_servant() {
        let _ = save_fgo_account_sync("JP", "", Some("Master".to_string()), Some(166))
            .expect("save JP manual account failed");
        let resp = fetch_fgo_profile_sync(Some(true));
        let profile = resp.profile.expect("JP profile missing");
        let weekly = profile.weekly_missions.as_ref().expect("JP weekly missions missing");
        assert!(!weekly.missions.is_empty());
        for m in &weekly.missions {
            assert!(
                !contains_cjk_or_kana(&m.detail),
                "expected translated JP mission, got: {}",
                m.detail
            );
        }
        for e in &profile.active_events {
            assert!(
                !contains_cjk_or_kana(&e.name),
                "expected translated JP event, got: {}",
                e.name
            );
        }
        let solomon = fetch_fgo_servant_detail_sync(453, Some("JP"))
            .expect("fetch JP servant 453 failed");
        for sk in &solomon.skills {
            assert!(
                !contains_cjk_or_kana(&sk.detail),
                "expected translated JP skill detail, got: {}",
                sk.detail
            );
        }
        eprintln!(
            "LIVE JP TRANSLATED OK: events={:?} | weekly0={:?} | svt453={} skill1={:?}",
            profile.active_events.iter().take(3).map(|e| &e.name).collect::<Vec<_>>(),
            weekly.missions.first().map(|m| &m.detail),
            solomon.name,
            solomon.skills.first().map(|s| (&s.name, &s.detail))
        );
    }
}
