use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, OnceLock, RwLock};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

const CATALOG_TTL_SECS: i64 = 7 * 86400;
const CATALOG_RETRY_COOLDOWN_SECS: u64 = 600;

const AK_CATALOG_SCHEMA_VERSION: u32 = 3;
const AK_CHAR_TABLE_URL: &str =
    "https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/master/en/gamedata/excel/character_table.json";
const AK_UNIEQUIP_TABLE_URL: &str =
    "https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/master/en/gamedata/excel/uniequip_table.json";
const AK_SKIN_TABLE_URL: &str =
    "https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/master/en/gamedata/excel/skin_table.json";
const AK_ITEM_TABLE_URL: &str =
    "https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/master/en/gamedata/excel/item_table.json";
const AK_GACHA_TABLE_URL: &str =
    "https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/master/en/gamedata/excel/gacha_table.json";
const AK_CHAR_TABLE_FALLBACK_URL: &str =
    "https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData_YoStar/main/en_US/gamedata/excel/character_table.json";
const AK_UNIEQUIP_TABLE_FALLBACK_URL: &str =
    "https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData_YoStar/main/en_US/gamedata/excel/uniequip_table.json";
const AK_SKIN_TABLE_FALLBACK_URL: &str =
    "https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData_YoStar/main/en_US/gamedata/excel/skin_table.json";
const AK_ITEM_TABLE_FALLBACK_URL: &str =
    "https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData_YoStar/main/en_US/gamedata/excel/item_table.json";
const AK_GACHA_TABLE_FALLBACK_URL: &str =
    "https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData_YoStar/main/en_US/gamedata/excel/gacha_table.json";
const AK_MAX_BASE_AP: f64 = 8_640_000.0;
const AK_ART_BASE: &str =
    "https://raw.githubusercontent.com/yuanyan3060/ArknightsGameResource/main";
const AK_FEXLI_AVATAR_BASE: &str =
    "https://raw.githubusercontent.com/fexli/ArknightsResource/main/avatar";
const NIKKE_CATALOG_URL: &str = "https://nkas.pages.dev/nk_data/blablalink/nikke_list.json";
const NIKKE_HARMONY_URL: &str = "https://nkas.pages.dev/nk_data/blablalink/harmony_list.json";
const NIKKE_FAVORITE_URL: &str = "https://nkas.pages.dev/nk_data/blablalink/favorite_list.json";

fn now_unix_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn halcyon_data_dir() -> PathBuf {
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(r"C:\Automation"));
    base.join("Halcyon")
}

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
        Some(Value::Number(n)) => n.as_i64().or_else(|| n.as_f64().map(|f| f as i64)),
        Some(Value::String(s)) => s.trim().parse::<i64>().ok(),
        _ => None,
    }
}

/* =========================================================
   1. ARKNIGHTS PROFILE (YOSTAR SYNC DATA + STATIC CATALOG)
========================================================= */

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsOperatorSkill {
    pub skill_id: String,
    pub index: i32,
    pub specialize_level: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsOperator {
    pub inst_id: String,
    pub char_id: String,
    pub name: String,
    pub rarity: i32,
    pub profession: String,
    pub sub_profession: String,
    pub level: i32,
    pub evolve_phase: i32,
    pub potential_rank: i32,
    pub trust_pct: i32,
    pub main_skill_lvl: i32,
    pub default_skill_index: i32,
    pub skills: Vec<ArknightsOperatorSkill>,
    pub skin_id: String,
    #[serde(default)]
    pub skin_name: Option<String>,
    #[serde(default)]
    pub skin_group: Option<String>,
    pub current_equip: Option<String>,
    pub equip_level: Option<i32>,
    #[serde(default)]
    pub module_name: Option<String>,
    #[serde(default)]
    pub module_code: Option<String>,
    #[serde(default)]
    pub module_count: i32,
    pub star_mark: bool,
    pub gain_time: i64,
    pub avatar_url: String,
    pub portrait_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsRecruitTag {
    pub id: i32,
    pub name: String,
    pub selected: bool,
    pub tier: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsRecruitSlot {
    pub slot_id: i32,
    pub state: String,
    pub start_ts: i64,
    pub finish_ts: i64,
    pub duration_sec: i64,
    pub tags: Vec<ArknightsRecruitTag>,
    pub has_top_operator: bool,
    pub has_senior_operator: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsBaseOperator {
    pub inst_id: String,
    pub char_id: String,
    pub name: String,
    pub rarity: i32,
    pub avatar_url: String,
    pub morale_pct: i32,
    pub morale_pts: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsBaseRoom {
    pub slot_id: String,
    pub room_type: String,
    pub label: String,
    pub level: i32,
    pub detail: String,
    pub operators: Vec<ArknightsBaseOperator>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsTrainingStatus {
    pub state: String,
    pub trainee_inst_id: Option<String>,
    pub trainee_name: Option<String>,
    pub trainee_avatar_url: Option<String>,
    pub trainee_rarity: i32,
    pub trainer_inst_id: Option<String>,
    pub trainer_name: Option<String>,
    pub trainer_avatar_url: Option<String>,
    pub skill_index: i32,
    pub target_mastery: i32,
    pub speed: f64,
    pub finish_ts: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsDepotItem {
    pub item_id: String,
    pub name: String,
    pub count: i64,
    pub rarity: i32,
    pub category: String,
    pub icon_url: String,
    pub sort_id: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsSandboxSummary {
    pub season_id: String,
    pub name: String,
    pub days_survived: i32,
    pub base_level: i32,
    pub tech_unlocked: i32,
    pub trophies_unlocked: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsCrisisSeason {
    pub season_id: String,
    pub name: String,
    pub max_score: i32,
    pub stages_cleared: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsCrisisV2Summary {
    pub current_season: String,
    pub seasons: Vec<ArknightsCrisisSeason>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsMedals {
    pub total_unlocked: i32,
    pub trimmed_count: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsIsTheme {
    pub theme_id: String,
    pub name: String,
    pub reward_level: i32,
    pub invested_ingots: i64,
    pub relics_unlocked: i32,
    pub endings_unlocked: i32,
    pub clear_count: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsSssTower {
    pub towers_cleared: i32,
    pub total_towers: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsBaseSummary {
    pub control_center_level: i32,
    pub total_rooms: i32,
    pub dorm_count: i32,
    pub factory_count: i32,
    pub trading_count: i32,
    pub furniture_owned: i32,
    #[serde(default)]
    pub drones_current: i64,
    #[serde(default)]
    pub drones_max: i64,
    #[serde(default)]
    pub drones_last_update_ts: i64,
    #[serde(default)]
    pub drones_base_value: i64,
    #[serde(default)]
    pub drones_regen_sec: i64,
    #[serde(default)]
    pub drones_full_ts: i64,
    #[serde(default)]
    pub tired_count: i32,
    #[serde(default)]
    pub hire_refresh_count: i32,
    #[serde(default)]
    pub rooms: Vec<ArknightsBaseRoom>,
    #[serde(default)]
    pub training: Option<ArknightsTrainingStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsProfile {
    pub uid: String,
    pub nickname: String,
    pub server_name: String,
    pub level: i32,
    pub resume: String,
    pub register_ts: i64,
    pub days_active: i32,
    pub main_stage_progress: String,
    pub lmd: i64,
    pub orundum: i64,
    pub originite_prime: i64,
    pub headhunting_tickets: i32,
    pub ten_roll_tickets: i32,
    pub yellow_certs: i32,
    pub green_certs: i32,
    pub operator_count: i32,
    pub e2_count: i32,
    pub m3_skill_count: i32,
    pub max_trust_count: i32,
    pub skin_count: i32,
    pub stages_cleared: i32,
    pub weekly_orundum_current: i64,
    pub weekly_orundum_max: i64,
    #[serde(default)]
    pub avatar_url: String,
    #[serde(default)]
    pub banner_url: String,
    pub secretary: Option<ArknightsOperator>,
    pub support_units: Vec<ArknightsOperator>,
    pub operators: Vec<ArknightsOperator>,
    pub medals: ArknightsMedals,
    pub integrated_strategies: Vec<ArknightsIsTheme>,
    pub sss_tower: Option<ArknightsSssTower>,
    pub base: Option<ArknightsBaseSummary>,
    #[serde(default)]
    pub recruit_slots: Vec<ArknightsRecruitSlot>,
    #[serde(default)]
    pub depot: Vec<ArknightsDepotItem>,
    #[serde(default)]
    pub sandbox: Option<ArknightsSandboxSummary>,
    #[serde(default)]
    pub crisis_v2: Option<ArknightsCrisisV2Summary>,
    pub cached_while_playing: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsProfileResponse {
    pub connected: bool,
    pub fetched_at: String,
    pub profile: Option<ArknightsProfile>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct AkCatalogEntry {
    name: String,
    rarity: i32,
    profession: String,
    sub_profession: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct AkModuleCatalogEntry {
    name: String,
    type_name1: String,
    #[serde(default)]
    type_name2: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct AkSkinCatalogEntry {
    name: String,
    #[serde(default)]
    group_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct AkItemCatalogEntry {
    name: String,
    rarity: i32,
    icon_id: String,
    classify_type: String,
    item_type: String,
    #[serde(default)]
    sort_id: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct AkCatalogDisk {
    #[serde(default)]
    schema_version: u32,
    fetched_at: i64,
    chars: HashMap<String, AkCatalogEntry>,
    #[serde(default)]
    modules: HashMap<String, AkModuleCatalogEntry>,
    #[serde(default)]
    skins: HashMap<String, AkSkinCatalogEntry>,
    #[serde(default)]
    items: HashMap<String, AkItemCatalogEntry>,
    #[serde(default)]
    recruit_tags: HashMap<i32, String>,
}

fn ak_fallback_recruit_tag_name(id: i32) -> Option<&'static str> {
    Some(match id {
        1 => "Guard",
        2 => "Sniper",
        3 => "Defender",
        4 => "Medic",
        5 => "Supporter",
        6 => "Caster",
        7 => "Specialist",
        8 => "Vanguard",
        9 => "Melee",
        10 => "Ranged",
        11 => "Top Operator",
        12 => "Crowd-Control",
        13 => "Nuker",
        14 => "Senior Operator",
        15 => "Healing",
        16 => "Support",
        17 => "Starter",
        18 => "DP-Recovery",
        19 => "DPS",
        20 => "Survival",
        21 => "AoE",
        22 => "Defense",
        23 => "Slow",
        24 => "Debuff",
        25 => "Fast-Redeploy",
        26 => "Shift",
        27 => "Summon",
        28 => "Robot",
        29 => "Elemental",
        _ => return None,
    })
}

fn ak_recruit_tag_tier(id: i32) -> &'static str {
    match id {
        11 => "top",
        14 => "senior",
        28 => "robot",
        12 | 13 | 27 => "rare",
        _ => "normal",
    }
}

fn ak_format_module_code(t1: &str, t2: Option<&str>) -> Option<String> {
    if t1.eq_ignore_ascii_case("ORIGINAL") {
        return None;
    }
    match t2.map(str::trim).filter(|s| !s.is_empty()) {
        Some("X") | Some("x") => Some("MOD-X".to_string()),
        Some("Y") | Some("y") => Some("MOD-Y".to_string()),
        Some("D") | Some("d") | Some("DELTA") | Some("Δ") => Some("MOD-Δ".to_string()),
        Some("A") | Some("a") | Some("α") => Some("MOD-α".to_string()),
        Some("B") | Some("b") | Some("β") => Some("MOD-β".to_string()),
        Some(s) => Some(format!("MOD-{s}")),
        None if !t1.is_empty() => Some(format!("MOD-{t1}")),
        None => None,
    }
}

fn fetch_typed_json_stream<T: DeserializeOwned>(url: &str) -> Option<T> {
    crate::http_client::get_json_stream(url, &[("User-Agent", "Halcyon/0.6.2")], 20).ok()
}

#[derive(Deserialize)]
#[serde(untagged)]
enum RawAkRarity {
    Str(String),
    Num(i64),
}

impl RawAkRarity {
    fn to_tier(&self) -> i32 {
        match self {
            RawAkRarity::Str(s) => s
                .strip_prefix("TIER_")
                .and_then(|n| n.parse::<i32>().ok())
                .unwrap_or(1),
            RawAkRarity::Num(n) => (*n + 1) as i32,
        }
    }
}

#[derive(Deserialize)]
struct RawAkChar {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    rarity: Option<RawAkRarity>,
    #[serde(default)]
    profession: Option<String>,
    #[serde(default, rename = "subProfessionId")]
    sub_profession_id: Option<String>,
}

#[derive(Deserialize)]
struct RawAkEquipTable {
    #[serde(default, rename = "equipDict")]
    equip_dict: HashMap<String, RawAkEquip>,
}

#[derive(Deserialize)]
struct RawAkEquip {
    #[serde(default, rename = "uniEquipName")]
    uni_equip_name: Option<String>,
    #[serde(default, rename = "typeName1")]
    type_name1: Option<String>,
    #[serde(default, rename = "typeName2")]
    type_name2: Option<String>,
}

#[derive(Deserialize)]
struct RawAkSkinTable {
    #[serde(default, rename = "charSkins")]
    char_skins: HashMap<String, RawAkSkin>,
}

#[derive(Deserialize)]
struct RawAkSkin {
    #[serde(default, rename = "displaySkin")]
    display_skin: Option<RawAkDisplaySkin>,
}

#[derive(Deserialize)]
struct RawAkDisplaySkin {
    #[serde(default, rename = "skinName")]
    skin_name: Option<String>,
    #[serde(default, rename = "skinGroupName")]
    skin_group_name: Option<String>,
}

#[derive(Deserialize)]
struct RawAkItemTable {
    #[serde(default)]
    items: HashMap<String, RawAkItem>,
}

#[derive(Deserialize)]
struct RawAkItem {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    rarity: Option<RawAkRarity>,
    #[serde(default, rename = "iconId")]
    icon_id: Option<String>,
    #[serde(default, rename = "classifyType")]
    classify_type: Option<String>,
    #[serde(default, rename = "itemType")]
    item_type: Option<String>,
    #[serde(default, rename = "sortId")]
    sort_id: Option<i32>,
}

#[derive(Deserialize)]
struct RawAkGachaTable {
    #[serde(default, rename = "gachaTags")]
    gacha_tags: Vec<RawAkGachaTag>,
}

#[derive(Deserialize)]
struct RawAkGachaTag {
    #[serde(default, rename = "tagId")]
    tag_id: Option<i32>,
    #[serde(default, rename = "tagName")]
    tag_name: Option<String>,
}

fn ak_catalog_path() -> PathBuf {
    halcyon_data_dir().join("arknights_catalog.json")
}

fn ak_profile_cache_path() -> PathBuf {
    halcyon_data_dir().join("arknights_profile.json")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct AkProfileDisk {
    fetched_at: String,
    profile: ArknightsProfile,
}

#[derive(Serialize)]
struct AkProfileDiskRef<'a> {
    fetched_at: &'a str,
    profile: &'a ArknightsProfile,
}

pub fn save_arknights_profile_cache(profile: &ArknightsProfile, fetched_at: &str) {
    let path = ak_profile_cache_path();
    let disk = AkProfileDiskRef {
        fetched_at,
        profile,
    };
    if let Ok(text) = serde_json::to_string(&disk) {
        let _ = crate::http_client::atomic_write(&path, text.as_bytes());
    }
}

pub fn clear_arknights_profile_cache() {
    let path = ak_profile_cache_path();
    if path.exists() {
        let _ = fs::remove_file(path);
    }
}

pub fn load_arknights_profile_cache() -> Option<(String, ArknightsProfile)> {
    let raw = fs::read_to_string(ak_profile_cache_path()).ok()?;
    let disk: AkProfileDisk = serde_json::from_str(&raw).ok()?;
    Some((disk.fetched_at, disk.profile))
}

fn ak_profession_display(raw: &str) -> String {
    match raw {
        "PIONEER" => "Vanguard",
        "WARRIOR" => "Guard",
        "TANK" => "Defender",
        "SNIPER" => "Sniper",
        "CASTER" => "Caster",
        "MEDIC" => "Medic",
        "SUPPORT" => "Supporter",
        "SPECIAL" => "Specialist",
        other => other,
    }
    .to_string()
}

#[derive(Default)]
struct AkCatalogCacheState {
    catalog: Option<Arc<AkCatalogDisk>>,
    last_fetch_attempt: Option<Instant>,
}

static AK_CATALOG_CACHE: OnceLock<RwLock<AkCatalogCacheState>> = OnceLock::new();

fn is_valid_ak_catalog(disk: &AkCatalogDisk, now: i64) -> bool {
    disk.schema_version == AK_CATALOG_SCHEMA_VERSION
        && !disk.chars.is_empty()
        && now - disk.fetched_at < CATALOG_TTL_SECS
}

fn load_or_fetch_arknights_catalog() -> Arc<AkCatalogDisk> {
    let now = now_unix_secs();
    let lock = AK_CATALOG_CACHE.get_or_init(|| RwLock::new(AkCatalogCacheState::default()));

    // Fast path: in-memory Arc cache hit
    if let Ok(guard) = lock.read() {
        if let Some(ref cat) = guard.catalog {
            if is_valid_ak_catalog(cat, now) {
                return Arc::clone(cat);
            }
        }
    }

    let path = ak_catalog_path();
    let mut old_disk: Option<Arc<AkCatalogDisk>> = None;

    if let Ok(mut guard) = lock.write() {
        if let Some(ref cat) = guard.catalog {
            if is_valid_ak_catalog(cat, now) {
                return Arc::clone(cat);
            }
            old_disk = Some(Arc::clone(cat));
        } else if let Some(disk) = fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<AkCatalogDisk>(&raw).ok())
        {
            let arc = Arc::new(disk);
            guard.catalog = Some(Arc::clone(&arc));
            if is_valid_ak_catalog(&arc, now) {
                return arc;
            }
            old_disk = Some(arc);
        }

        // Retry cooldown guard: avoid hammering GitHub if a recent fetch failed
        if guard
            .last_fetch_attempt
            .is_some_and(|t| t.elapsed().as_secs() < CATALOG_RETRY_COOLDOWN_SECS)
        {
            return old_disk.unwrap_or_else(|| Arc::new(AkCatalogDisk::default()));
        }
        guard.last_fetch_attempt = Some(Instant::now());
    }

    let (chars_val, equips_val, skins_val, items_val, gacha_val) = std::thread::scope(|s| {
        let h1 = s.spawn(|| {
            fetch_typed_json_stream::<HashMap<String, RawAkChar>>(AK_CHAR_TABLE_URL)
                .or_else(|| {
                    fetch_typed_json_stream::<HashMap<String, RawAkChar>>(
                        AK_CHAR_TABLE_FALLBACK_URL,
                    )
                })
        });
        let h2 = s.spawn(|| {
            fetch_typed_json_stream::<RawAkEquipTable>(AK_UNIEQUIP_TABLE_URL)
                .or_else(|| fetch_typed_json_stream::<RawAkEquipTable>(AK_UNIEQUIP_TABLE_FALLBACK_URL))
        });
        let h3 = s.spawn(|| {
            fetch_typed_json_stream::<RawAkSkinTable>(AK_SKIN_TABLE_URL)
                .or_else(|| fetch_typed_json_stream::<RawAkSkinTable>(AK_SKIN_TABLE_FALLBACK_URL))
        });
        let h4 = s.spawn(|| {
            fetch_typed_json_stream::<RawAkItemTable>(AK_ITEM_TABLE_URL)
                .or_else(|| fetch_typed_json_stream::<RawAkItemTable>(AK_ITEM_TABLE_FALLBACK_URL))
        });
        let h5 = s.spawn(|| {
            fetch_typed_json_stream::<RawAkGachaTable>(AK_GACHA_TABLE_URL)
                .or_else(|| fetch_typed_json_stream::<RawAkGachaTable>(AK_GACHA_TABLE_FALLBACK_URL))
        });
        (
            h1.join().ok().flatten(),
            h2.join().ok().flatten(),
            h3.join().ok().flatten(),
            h4.join().ok().flatten(),
            h5.join().ok().flatten(),
        )
    });

    let mut disk = AkCatalogDisk {
        schema_version: AK_CATALOG_SCHEMA_VERSION,
        fetched_at: now,
        chars: HashMap::new(),
        modules: HashMap::new(),
        skins: HashMap::new(),
        items: HashMap::new(),
        recruit_tags: HashMap::new(),
    };

    if let Some(map) = chars_val {
        disk.chars.reserve(map.len() / 2);
        for (cid, item) in map {
            if !cid.starts_with("char_") {
                continue;
            }
            let name = item.name.as_deref().map(str::trim).unwrap_or("").to_string();
            if name.is_empty() {
                continue;
            }
            let rarity = item.rarity.as_ref().map(RawAkRarity::to_tier).unwrap_or(1);
            let profession = ak_profession_display(item.profession.as_deref().unwrap_or("").trim());
            let sub_profession = item
                .sub_profession_id
                .as_deref()
                .map(str::trim)
                .unwrap_or("")
                .to_string();
            disk.chars.insert(
                cid,
                AkCatalogEntry {
                    name,
                    rarity,
                    profession,
                    sub_profession,
                },
            );
        }
    }

    if let Some(eq_table) = equips_val {
        disk.modules.reserve(eq_table.equip_dict.len());
        for (eid, item) in eq_table.equip_dict {
            let name = item
                .uni_equip_name
                .as_deref()
                .map(str::trim)
                .unwrap_or("")
                .to_string();
            let type_name1 = item
                .type_name1
                .as_deref()
                .map(str::trim)
                .unwrap_or("")
                .to_string();
            let type_name2 = item
                .type_name2
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from);
            if !name.is_empty() || !type_name1.is_empty() {
                disk.modules.insert(
                    eid,
                    AkModuleCatalogEntry {
                        name,
                        type_name1,
                        type_name2,
                    },
                );
            }
        }
    }

    if let Some(sk_table) = skins_val {
        disk.skins.reserve(sk_table.char_skins.len());
        for (sid, item) in sk_table.char_skins {
            let Some(ds) = item.display_skin else {
                continue;
            };
            let name = ds
                .skin_name
                .as_deref()
                .map(str::trim)
                .unwrap_or("")
                .to_string();
            if name.is_empty() {
                continue;
            }
            let group_name = ds
                .skin_group_name
                .as_deref()
                .map(str::trim)
                .unwrap_or("")
                .to_string();
            disk.skins
                .insert(sid, AkSkinCatalogEntry { name, group_name });
        }
    }

    if let Some(it_table) = items_val {
        for (iid, item) in it_table.items {
            let classify = item
                .classify_type
                .as_deref()
                .map(str::trim)
                .unwrap_or("")
                .to_string();
            if classify != "MATERIAL" && classify != "CONSUME" && classify != "NORMAL" {
                continue;
            }
            let itype = item
                .item_type
                .as_deref()
                .map(str::trim)
                .unwrap_or("")
                .to_string();
            if matches!(
                itype.as_str(),
                "CHAR"
                    | "SKIN"
                    | "FURN"
                    | "MEDAL"
                    | "NONE"
                    | "PLAYER_AVATAR"
                    | "NAME_CARD_SKIN"
                    | "ACTIVITY_POTENTIAL"
                    | "MINI_ACTIVITY"
                    | "UNI_COLLECTION"
                    | "RENAMING_CARD"
                    | "EXP_PLAYER"
                    | "EP_BREAK"
                    | "ACTIVITY_ITEM"
            ) {
                continue;
            }
            if iid.starts_with("p_char_")
                || iid.starts_with("furni_")
                || iid.starts_with("tier_")
                || iid.starts_with("avatar_")
                || iid.starts_with("clue_")
                || iid.starts_with("sandbox_")
            {
                continue;
            }
            let name = item.name.as_deref().map(str::trim).unwrap_or("").to_string();
            let icon_id = item
                .icon_id
                .as_deref()
                .map(str::trim)
                .unwrap_or("")
                .to_string();
            if name.is_empty() || icon_id.is_empty() {
                continue;
            }
            disk.items.insert(
                iid,
                AkItemCatalogEntry {
                    name,
                    rarity: item.rarity.as_ref().map(RawAkRarity::to_tier).unwrap_or(1),
                    icon_id,
                    classify_type: classify,
                    item_type: itype,
                    sort_id: item.sort_id.unwrap_or(0),
                },
            );
        }
    }

    if let Some(gacha_table) = gacha_val {
        for t in gacha_table.gacha_tags {
            let tid = t.tag_id.unwrap_or(0);
            let tname = t
                .tag_name
                .as_deref()
                .map(str::trim)
                .unwrap_or("")
                .to_string();
            if tid > 0 && !tname.is_empty() {
                disk.recruit_tags.insert(tid, tname);
            }
        }
    }

    if !disk.chars.is_empty() {
        if let Ok(text) = serde_json::to_string(&disk) {
            let _ = crate::http_client::atomic_write(&path, text.as_bytes());
        }
        let arc = Arc::new(disk);
        if let Ok(mut guard) = lock.write() {
            guard.catalog = Some(Arc::clone(&arc));
            guard.last_fetch_attempt = Some(Instant::now());
        }
        return arc;
    }

    if let Ok(mut guard) = lock.write() {
        guard.last_fetch_attempt = Some(Instant::now());
    }
    old_disk.unwrap_or_else(|| Arc::new(disk))
}

fn ak_favor_to_trust_pct(fp: i64) -> i32 {
    if fp <= 0 {
        return 0;
    }
    if fp >= 25570 {
        return 200;
    }
    if fp >= 10070 {
        return (100 + (fp - 10070) / 155).min(200) as i32;
    }
    // Smooth interpolation between official Arknights trust checkpoints
    let pts: &[(i64, i32)] = &[
        (0, 0),
        (804, 25),
        (2732, 50),
        (6195, 75),
        (10070, 100),
    ];
    for win in pts.windows(2) {
        let (x0, y0) = win[0];
        let (x1, y1) = win[1];
        if fp >= x0 && fp <= x1 {
            let frac = (fp - x0) as f64 / (x1 - x0).max(1) as f64;
            return y0 + (frac * (y1 - y0) as f64).round() as i32;
        }
    }
    0
}

fn ak_format_stage(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed.strip_prefix("main_") {
        rest.to_string()
    } else {
        trimmed.to_string()
    }
}

fn ak_fallback_name(char_id: &str) -> String {
    // e.g. "char_002_amiya" -> "Amiya"
    let tail = char_id.rsplit('_').next().unwrap_or(char_id);
    let mut chars = tail.chars();
    match chars.next() {
        Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
        None => char_id.to_string(),
    }
}

pub fn parse_arknights_profile(
    sync_resp: &Value,
    server_name: &str,
    fallback_uid: &str,
) -> Option<ArknightsProfile> {
    let user = sync_resp.get("user")?;
    let status = user.get("status").unwrap_or(&Value::Null);
    let uid = {
        let s = jstr(status.get("uid"));
        if s.is_empty() { fallback_uid.to_string() } else { s }
    };
    let nick = jstr(status.get("nickName"));
    let nick_num = jstr(status.get("nickNumber"));
    let nickname = if nick_num.is_empty() {
        if nick.is_empty() { "Doctor".to_string() } else { nick }
    } else {
        format!("{nick}#{nick_num}")
    };
    let level = ji32(status.get("level"));
    let resume = jstr(status.get("resume"));
    let register_ts = ji64(status.get("registerTs"));
    let now = now_unix_secs();
    let days_active = if register_ts > 0 && now > register_ts {
        ((now - register_ts) / 86400).max(1) as i32
    } else {
        0
    };
    let main_stage_progress = ak_format_stage(&jstr(status.get("mainStageProgress")));
    let lmd = ji64(status.get("gold"));
    let orundum = ji64(status.get("diamondShard"));
    let paid_and_free = ji64(status.get("payDiamond")) + ji64(status.get("freeDiamond"));
    let originite_prime = if paid_and_free > 0 {
        paid_and_free
    } else {
        ji64(status.get("androidDiamond")) + ji64(status.get("iosDiamond"))
    };
    let headhunting_tickets = ji32(status.get("gachaTicket"));
    let ten_roll_tickets = ji32(status.get("tenGachaTicket"));
    let yellow_certs = ji32(status.get("hggShard"));
    let green_certs = ji32(status.get("lggShard"));

    let catalog = load_or_fetch_arknights_catalog();
    let mut operators: Vec<ArknightsOperator> = Vec::new();
    let mut inst_to_idx: HashMap<String, usize> = HashMap::new();
    let mut char_to_idx: HashMap<String, usize> = HashMap::new();
    let mut e2_count = 0i32;
    let mut m3_skill_count = 0i32;
    let mut max_trust_count = 0i32;

    if let Some(chars_obj) = user.pointer("/troop/chars").and_then(|v| v.as_object()) {
        operators.reserve(chars_obj.len());
        inst_to_idx.reserve(chars_obj.len());
        char_to_idx.reserve(chars_obj.len());
        for (inst_id, c) in chars_obj {
            let char_id = jstr(c.get("charId"));
            if char_id.is_empty() {
                continue;
            }
            let cat = catalog.chars.get(&char_id);
            let name = cat
                .map(|e| e.name.clone())
                .unwrap_or_else(|| ak_fallback_name(&char_id));
            let rarity = cat.map(|e| e.rarity).unwrap_or(5);
            let profession = cat
                .map(|e| e.profession.clone())
                .unwrap_or_else(|| "Operator".to_string());
            let sub_profession = cat.map(|e| e.sub_profession.clone()).unwrap_or_default();

            let evolve_phase = ji32(c.get("evolvePhase"));
            let potential_rank = ji32(c.get("potentialRank"));
            let trust_pct = ak_favor_to_trust_pct(ji64(c.get("favorPoint")));
            if evolve_phase >= 2 {
                e2_count += 1;
            }
            if trust_pct >= 200 {
                max_trust_count += 1;
            }

            let skills: Vec<ArknightsOperatorSkill> = c
                .get("skills")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .enumerate()
                        .map(|(idx, s)| {
                            let m = ji32(s.get("specializeLevel"));
                            if m >= 3 {
                                m3_skill_count += 1;
                            }
                            ArknightsOperatorSkill {
                                skill_id: jstr(s.get("skillId")),
                                index: (idx + 1) as i32,
                                specialize_level: m,
                            }
                        })
                        .collect()
                })
                .unwrap_or_default();

            let current_equip = {
                let eq = jstr(c.get("currentEquip"));
                if eq.is_empty() { None } else { Some(eq) }
            };
            let equip_level = current_equip.as_ref().and_then(|eq_id| {
                c.get("equip")
                    .and_then(|m| m.get(eq_id))
                    .and_then(|e| jopt_i32(e.get("level")))
            });
            let (module_name, module_code) = current_equip
                .as_ref()
                .and_then(|eq_id| catalog.modules.get(eq_id))
                .map(|m| {
                    let code = ak_format_module_code(&m.type_name1, m.type_name2.as_deref());
                    let mname = if code.is_some() && !m.name.is_empty() {
                        Some(m.name.clone())
                    } else {
                        None
                    };
                    (mname, code)
                })
                .unwrap_or((None, None));
            let module_count = c
                .get("equip")
                .and_then(|v| v.as_object())
                .map(|m| {
                    m.iter()
                        .filter(|(eid, ev)| {
                            let unlocked = !ev
                                .get("locked")
                                .and_then(|b| b.as_bool())
                                .unwrap_or(true);
                            let non_orig = catalog
                                .modules
                                .get(*eid)
                                .map(|mc| !mc.type_name1.eq_ignore_ascii_case("ORIGINAL"))
                                .unwrap_or(!eid.starts_with("uniequip_001_"));
                            unlocked && non_orig
                        })
                        .count() as i32
                })
                .unwrap_or(0);

            let skin_id = jstr(c.get("skin"));
            let (skin_name, skin_group) = catalog
                .skins
                .get(&skin_id)
                .map(|sk| {
                    (
                        Some(sk.name.clone()),
                        (!sk.group_name.is_empty()).then(|| sk.group_name.clone()),
                    )
                })
                .unwrap_or((None, None));

            let avatar_suffix = if evolve_phase >= 2 { "_2" } else { "" };
            let portrait_suffix = if evolve_phase >= 2 { "_2" } else { "_1" };
            let avatar_url = format!("{AK_ART_BASE}/avatar/{char_id}{avatar_suffix}.png");
            let portrait_url = format!("{AK_ART_BASE}/portrait/{char_id}{portrait_suffix}.png");

            let op = ArknightsOperator {
                inst_id: inst_id.clone(),
                char_id: char_id.clone(),
                name,
                rarity,
                profession,
                sub_profession,
                level: ji32(c.get("level")),
                evolve_phase,
                potential_rank,
                trust_pct,
                main_skill_lvl: ji32(c.get("mainSkillLvl")),
                default_skill_index: ji32(c.get("defaultSkillIndex")),
                skills,
                skin_id,
                skin_name,
                skin_group,
                current_equip,
                equip_level,
                module_name,
                module_code,
                module_count,
                star_mark: ji32(c.get("starMark")) > 0,
                gain_time: ji64(c.get("gainTime")),
                avatar_url,
                portrait_url,
            };
            let idx = operators.len();
            operators.push(op);
            char_to_idx.entry(char_id).or_insert(idx);
            inst_to_idx.insert(inst_id.clone(), idx);
        }
    }

    let operator_count = operators.len() as i32;
    let sec_char_id = jstr(status.get("secretary"));
    let sec_skin_id = jstr(status.get("secretarySkinId"));
    let secretary = char_to_idx.get(&sec_char_id).map(|&idx| operators[idx].clone());

    // Respect the Doctor's equipped profile icon (status.avatar) & assistant skin art
    let encode_ak_skin = |skin: &str| -> String {
        skin.replace('#', "%23").replace('@', "%40")
    };
    let sec_skin_encoded = if !sec_skin_id.is_empty() {
        encode_ak_skin(&sec_skin_id)
    } else {
        String::new()
    };
    let avatar_type = jstr(status.pointer("/avatar/type")).to_uppercase();
    let avatar_id = jstr(status.pointer("/avatar/id"));
    let avatar_url = if !avatar_id.is_empty()
        && avatar_type != "ASSISTANT"
        && !avatar_id.starts_with("avatar_ass_")
    {
        // Custom unlocked profile icon (SPECIAL / ACTIVITY / DEFAULT / PAID / etc.)
        format!("{AK_FEXLI_AVATAR_BASE}/DEFAULT/{avatar_id}.png")
    } else if !sec_skin_encoded.is_empty() {
        format!("{AK_ART_BASE}/avatar/{sec_skin_encoded}.png")
    } else {
        secretary
            .as_ref()
            .map(|s| s.avatar_url.clone())
            .unwrap_or_default()
    };
    let banner_url = if !sec_skin_encoded.is_empty() {
        format!("{AK_ART_BASE}/portrait/{sec_skin_encoded}.png")
    } else {
        secretary
            .as_ref()
            .map(|s| s.portrait_url.clone())
            .unwrap_or_default()
    };

    let mut support_units: Vec<ArknightsOperator> = Vec::new();
    if let Some(arr) = user.pointer("/social/assistCharList").and_then(|v| v.as_array()) {
        for item in arr {
            let iid = jstr(item.get("charInstId"));
            if let Some(&idx) = inst_to_idx.get(&iid) {
                let mut op = operators[idx].clone();
                if let Some(si) = jopt_i32(item.get("skillIndex")) {
                    op.default_skill_index = si;
                }
                support_units.push(op);
            }
        }
    }

    let skin_count = user
        .pointer("/skin/characterSkins")
        .and_then(|v| v.as_object())
        .map(|m| m.len() as i32)
        .unwrap_or(0);

    let mut medals_total = 0i32;
    let mut medals_trimmed = 0i32;
    if let Some(m_obj) = user.pointer("/medal/medals").and_then(|v| v.as_object()) {
        for (k, v) in m_obj {
            let fts = ji64(v.get("fts"));
            let rts = ji64(v.get("rts"));
            let val = ji32(v.get("val"));
            if fts > 0 || rts > 0 {
                medals_total += 1;
                if k.ends_with("Trim") || val >= 2 {
                    medals_trimmed += 1;
                }
            }
        }
    }

    let stages_cleared = user
        .pointer("/dungeon/stages")
        .and_then(|v| v.as_object())
        .map(|m| {
            m.values()
                .filter(|st| ji32(st.get("state")) >= 2)
                .count() as i32
        })
        .unwrap_or(0);

    let weekly_orundum_current = ji64(user.pointer("/campaignsV2/campaignCurrentFee"));
    let weekly_orundum_max = ji64(user.pointer("/campaignsV2/campaignTotalFee")).max(1800);

    // Integrated Strategies themes (IS2..IS6)
    let is_names = [
        ("rogue_1", "IS#2 Phantom & Crimson Solitaire"),
        ("rogue_2", "IS#3 Mizuki & Caerula Arbor"),
        ("rogue_3", "IS#4 Expeditioner's Joklumarkar"),
        ("rogue_4", "IS#5 Sarkaz's Furnaceside Fables"),
        ("rogue_5", "IS#6 Sui's Garden of Grotesqueries"),
    ];
    let mut integrated_strategies = Vec::new();
    if let Some(outer) = user.pointer("/rlv2/outer").and_then(|v| v.as_object()) {
        for (tid, tname) in is_names {
            if let Some(theme) = outer.get(tid) {
                let reward_level = {
                    let direct = ji32(theme.pointer("/bp/level"));
                    if direct > 0 {
                        direct
                    } else if let Some(rw) = theme.pointer("/bp/reward").and_then(|v| v.as_object()) {
                        let max_num = rw
                            .iter()
                            .filter(|(_, v)| ji32(Some(*v)) >= 1)
                            .filter_map(|(k, _)| {
                                k.rsplit('_').next().and_then(|n| n.parse::<i32>().ok())
                            })
                            .max()
                            .unwrap_or(0);
                        let claimed = rw.values().filter(|v| ji32(Some(v)) >= 1).count() as i32;
                        max_num.max(claimed)
                    } else {
                        0
                    }
                };
                let invested_ingots = ji64(theme.pointer("/bank/current"));
                let relics_unlocked = theme
                    .pointer("/collect/relic")
                    .and_then(|v| v.as_object())
                    .map(|m| m.values().filter(|x| ji32(x.get("state")) >= 2).count() as i32)
                    .unwrap_or(0);
                let ending_cnt_map = theme
                    .pointer("/record/endingCnt")
                    .and_then(|v| v.as_object());
                let endings_from_record = ending_cnt_map
                    .map(|m| m.values().filter(|v| ji32(Some(v)) > 0).count() as i32)
                    .unwrap_or(0);
                let endings_from_endbook = theme
                    .pointer("/collect/endBook")
                    .and_then(|v| v.as_object())
                    .map(|m| {
                        let mut distinct: HashSet<String> = HashSet::new();
                        for (k, v) in m {
                            if ji32(v.get("state")) >= 1 {
                                // e.g. endbook_rogue_4_1_1 -> group by "endbook_rogue_4_1"
                                if let Some((prefix, _)) = k.rsplit_once('_') {
                                    distinct.insert(prefix.to_string());
                                } else {
                                    distinct.insert(k.clone());
                                }
                            }
                        }
                        distinct.len() as i32
                    })
                    .unwrap_or(0);
                let endings_from_collect = theme
                    .pointer("/collect/ending")
                    .and_then(|v| v.as_object())
                    .map(|m| m.values().filter(|x| ji32(x.get("state")) >= 2).count() as i32)
                    .unwrap_or(0);
                let endings_unlocked = endings_from_record
                    .max(endings_from_endbook)
                    .max(endings_from_collect);
                let clear_count = ending_cnt_map
                    .map(|m| m.values().map(|v| ji32(Some(v)).max(0)).sum::<i32>())
                    .filter(|&n| n > 0)
                    .unwrap_or_else(|| ji32(theme.pointer("/record/stageCnt")));
                if reward_level > 0 || relics_unlocked > 0 || endings_unlocked > 0 || clear_count > 0 {
                    integrated_strategies.push(ArknightsIsTheme {
                        theme_id: tid.to_string(),
                        name: tname.to_string(),
                        reward_level,
                        invested_ingots,
                        relics_unlocked,
                        endings_unlocked,
                        clear_count,
                    });
                }
            }
        }
    }

    // Stationary Security Service (SSS)
    let sss_tower = user
        .pointer("/tower/outer/towers")
        .and_then(|v| v.as_object())
        .map(|m| {
            let total = m.len() as i32;
            let cleared = m
                .values()
                .filter(|t| {
                    ji32(t.get("best")) > 0
                        || t.get("isClear").and_then(|b| b.as_bool()).unwrap_or(false)
                })
                .count() as i32;
            ArknightsSssTower {
                towers_cleared: cleared,
                total_towers: total,
            }
        })
        .filter(|s| s.total_towers > 0);

    // Live Recruitment Slots (user.recruit.normal.slots)
    let mut recruit_slots: Vec<ArknightsRecruitSlot> = Vec::new();
    if let Some(slots_obj) = user
        .pointer("/recruit/normal/slots")
        .and_then(|v| v.as_object())
    {
        let mut keys: Vec<(i32, &String, &Value)> = slots_obj
            .iter()
            .map(|(k, v)| (k.parse::<i32>().unwrap_or(99), k, v))
            .collect();
        keys.sort_by_key(|(n, _, _)| *n);
        for (idx, (_, _, slot)) in keys.into_iter().enumerate() {
            let raw_state = ji32(slot.get("state"));
            let start_ts = ji64(slot.get("startTs"));
            let real_finish = ji64(slot.get("realFinishTs"));
            let max_finish = ji64(slot.get("maxFinishTs"));
            let finish_ts = if real_finish > 0 { real_finish } else { max_finish };
            let duration_sec = ji64(slot.get("durationInSec"));
            let state = match raw_state {
                0 => "locked",
                1 => "idle",
                3 => "ready",
                2 => {
                    if finish_ts > 0 && finish_ts <= now {
                        "ready"
                    } else {
                        "recruiting"
                    }
                }
                _ => "idle",
            }
            .to_string();

            let mut selected_ids: HashSet<i32> = HashSet::new();
            if let Some(sarr) = slot.get("selectTags").and_then(|v| v.as_array()) {
                for item in sarr {
                    let tid = if let Some(obj) = item.as_object() {
                        ji32(obj.get("tagId"))
                    } else {
                        ji32(Some(item))
                    };
                    if tid > 0 {
                        selected_ids.insert(tid);
                    }
                }
            }

            let mut has_top = false;
            let mut has_senior = false;
            let tags: Vec<ArknightsRecruitTag> = slot
                .get("tags")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|t| {
                            let tid = ji32(Some(t));
                            if tid <= 0 {
                                return None;
                            }
                            if tid == 11 {
                                has_top = true;
                            } else if tid == 14 {
                                has_senior = true;
                            }
                            let name = catalog
                                .recruit_tags
                                .get(&tid)
                                .cloned()
                                .or_else(|| ak_fallback_recruit_tag_name(tid).map(String::from))
                                .unwrap_or_else(|| format!("Tag #{tid}"));
                            Some(ArknightsRecruitTag {
                                id: tid,
                                name,
                                selected: selected_ids.contains(&tid),
                                tier: ak_recruit_tag_tier(tid).to_string(),
                            })
                        })
                        .collect()
                })
                .unwrap_or_default();

            recruit_slots.push(ArknightsRecruitSlot {
                slot_id: (idx + 1) as i32,
                state,
                start_ts,
                finish_ts,
                duration_sec,
                tags,
                has_top_operator: has_top,
                has_senior_operator: has_senior,
            });
        }
    }

    // Live RIIC Base Monitor (drones, rooms, morale, mastery training)
    let base = user.pointer("/building").and_then(|bldg| {
        let rooms_obj = bldg.get("rooms").and_then(|v| v.as_object())?;
        let cc_from_rooms = rooms_obj
            .get("CONTROL")
            .and_then(|v| v.as_object())
            .and_then(|m| m.values().next())
            .map(|r| ji32(r.get("level")))
            .unwrap_or(0);
        let cc_from_slots = bldg
            .get("roomSlots")
            .and_then(|v| v.as_object())
            .map(|slots| {
                slots
                    .values()
                    .filter(|s| jstr(s.get("roomId")).eq_ignore_ascii_case("CONTROL"))
                    .map(|s| ji32(s.get("level")))
                    .max()
                    .unwrap_or(0)
            })
            .unwrap_or(0);
        let cc_lv = cc_from_rooms.max(cc_from_slots);
        let dorm_count = rooms_obj
            .get("DORMITORY")
            .and_then(|v| v.as_object())
            .map(|m| m.len() as i32)
            .unwrap_or(0);
        let factory_count = rooms_obj
            .get("MANUFACTURE")
            .and_then(|v| v.as_object())
            .map(|m| m.len() as i32)
            .unwrap_or(0);
        let trading_count = rooms_obj
            .get("TRADING")
            .and_then(|v| v.as_object())
            .map(|m| m.len() as i32)
            .unwrap_or(0);
        let total_rooms: i32 = rooms_obj
            .values()
            .filter_map(|v| v.as_object())
            .map(|m| m.len() as i32)
            .sum();
        let furniture_owned = bldg
            .get("furniture")
            .and_then(|v| v.as_object())
            .map(|m| m.len() as i32)
            .unwrap_or(0);

        let labor = bldg.pointer("/status/labor").unwrap_or(&Value::Null);
        let drones_base_value = ji64(labor.get("value"));
        let drones_max = ji64(labor.get("maxValue")).max(200);
        let drones_last_update_ts = ji64(labor.get("lastUpdateTime"));
        let buff_speed = labor
            .get("buffSpeed")
            .and_then(|v| v.as_f64())
            .unwrap_or(0.0)
            .clamp(0.0, 5.0);
        let rate = (1.0 + buff_speed) / 360.0;
        let drones_regen_sec = (360.0 / (1.0 + buff_speed)).round().max(60.0) as i64;
        let gained = if drones_last_update_ts > 0 {
            (((now - drones_last_update_ts).max(0) as f64) * rate).floor() as i64
        } else {
            0
        };
        let drones_current = (drones_base_value + gained).min(drones_max);
        let drones_full_ts = if drones_current >= drones_max || rate <= 0.0 {
            0
        } else {
            now + (((drones_max - drones_current) as f64) / rate).ceil() as i64
        };

        let bldg_chars = bldg.get("chars").and_then(|v| v.as_object());
        let mut tired_count = 0i32;
        let mut hire_refresh_count = 0i32;

        let mut parsed_rooms: Vec<(usize, String, ArknightsBaseRoom)> = Vec::new();
        if let Some(slots) = bldg.get("roomSlots").and_then(|v| v.as_object()) {
            for (slot_id, s) in slots {
                let room_type = jstr(s.get("roomId"));
                if room_type.is_empty()
                    || room_type == "CORRIDOR"
                    || room_type == "ELEVATOR"
                    || room_type == "NONE"
                {
                    continue;
                }
                let rdetail = rooms_obj
                    .get(&room_type)
                    .and_then(|m| m.as_object())
                    .and_then(|m| m.get(slot_id));
                let level = ji32(s.get("level"))
                    .max(rdetail.map(|r| ji32(r.get("level"))).unwrap_or(0));

                let mut ops = Vec::new();
                if let Some(ids) = s.get("charInstIds").and_then(|v| v.as_array()) {
                    for idv in ids {
                        let iid = ji64(Some(idv));
                        if iid <= 0 {
                            continue;
                        }
                        let iid_str = iid.to_string();
                        if let Some(&op_idx) = inst_to_idx.get(&iid_str) {
                            let op = &operators[op_idx];
                            let ap = bldg_chars
                                .and_then(|bc| bc.get(&iid_str))
                                .map(|c| ji64(c.get("ap")))
                                .unwrap_or(AK_MAX_BASE_AP as i64);
                            let morale_pct = ((ap as f64 / AK_MAX_BASE_AP) * 100.0)
                                .clamp(0.0, 100.0)
                                .round() as i32;
                            let morale_pts =
                                ((ap as f64 / 360_000.0).round() as i32).clamp(0, 24);
                            if room_type != "DORMITORY" && morale_pct < 20 {
                                tired_count += 1;
                            }
                            ops.push(ArknightsBaseOperator {
                                inst_id: op.inst_id.clone(),
                                char_id: op.char_id.clone(),
                                name: op.name.clone(),
                                rarity: op.rarity,
                                avatar_url: op.avatar_url.clone(),
                                morale_pct,
                                morale_pts,
                            });
                        }
                    }
                }

                let detail = match room_type.as_str() {
                    "MANUFACTURE" => {
                        let formula = rdetail.map(|r| jstr(r.get("formulaId"))).unwrap_or_default();
                        let prod = match formula.as_str() {
                            "1" => "Pure Gold",
                            "2" => "Tactical Battle Record",
                            "3" => "Frontline Battle Record",
                            "4" => "Strategic Battle Record",
                            "5" | "6" => "Originium Shard",
                            "7" | "8" | "9" | "10" => "Dualchip",
                            _ => "Production",
                        };
                        let cap = rdetail.map(|r| ji32(r.get("capacity"))).unwrap_or(0);
                        let out_cnt = rdetail
                            .map(|r| {
                                ji32(
                                    r.get("outputSolutionCnt")
                                        .or_else(|| r.get("completeWorkTime")),
                                )
                            })
                            .unwrap_or(0);
                        if cap > 0 && out_cnt > 0 && out_cnt <= cap {
                            format!("{prod} · {out_cnt}/{cap}")
                        } else {
                            prod.to_string()
                        }
                    }
                    "TRADING" => {
                        let strat = rdetail.map(|r| jstr(r.get("strategy"))).unwrap_or_default();
                        let mode = if strat == "O_DIAMOND" { "Orundum" } else { "LMD" };
                        let stock = rdetail
                            .and_then(|r| r.get("stock"))
                            .and_then(|v| v.as_array())
                            .map(|a| a.len())
                            .unwrap_or(0);
                        let limit = rdetail.map(|r| ji32(r.get("stockLimit"))).unwrap_or(0);
                        if limit > 0 {
                            format!("{mode} · {stock}/{limit} orders")
                        } else {
                            mode.to_string()
                        }
                    }
                    "DORMITORY" => {
                        let comfort = rdetail.map(|r| ji32(r.get("comfort"))).unwrap_or(0);
                        if comfort > 0 {
                            format!("Comfort {comfort}")
                        } else {
                            "Rest".to_string()
                        }
                    }
                    "HIRE" => {
                        let rc = rdetail.map(|r| ji32(r.get("refreshCount"))).unwrap_or(0);
                        hire_refresh_count = hire_refresh_count.max(rc);
                        format!("{rc} refresh{}", if rc == 1 { "" } else { "es" })
                    }
                    "CONTROL" => "Command hub".to_string(),
                    "POWER" => "Drone power".to_string(),
                    "MEETING" => "Clue exchange".to_string(),
                    "WORKSHOP" => "Material synthesis".to_string(),
                    "TRAINING" => "Skill mastery".to_string(),
                    _ => String::new(),
                };

                let (rank, base_label) = match room_type.as_str() {
                    "CONTROL" => (0, "Control Center"),
                    "TRADING" => (1, "Trading Post"),
                    "MANUFACTURE" => (2, "Factory"),
                    "POWER" => (3, "Power Plant"),
                    "DORMITORY" => (4, "Dormitory"),
                    "TRAINING" => (5, "Training Room"),
                    "MEETING" => (6, "Reception Room"),
                    "HIRE" => (7, "HR Office"),
                    "WORKSHOP" => (8, "Workshop"),
                    _ => (9, room_type.as_str()),
                };

                let label = base_label.to_string();
                parsed_rooms.push((
                    rank,
                    slot_id.clone(),
                    ArknightsBaseRoom {
                        slot_id: slot_id.clone(),
                        room_type,
                        label,
                        level,
                        detail,
                        operators: ops,
                    },
                ));
            }
        }
        parsed_rooms.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.cmp(&b.1)));
        let mut type_totals: HashMap<String, usize> = HashMap::new();
        for (_, _, rm) in &parsed_rooms {
            *type_totals.entry(rm.room_type.clone()).or_insert(0) += 1;
        }
        let mut type_seen: HashMap<String, usize> = HashMap::new();
        let rooms: Vec<ArknightsBaseRoom> = parsed_rooms
            .into_iter()
            .map(|(_, _, mut rm)| {
                let total = *type_totals.get(&rm.room_type).unwrap_or(&1);
                if total > 1 {
                    let idx = type_seen.entry(rm.room_type.clone()).or_insert(0);
                    *idx += 1;
                    rm.label = format!("{} {}", rm.label, *idx);
                }
                rm
            })
            .collect();

        // Active Mastery Training Room
        let training = rooms_obj
            .get("TRAINING")
            .and_then(|v| v.as_object())
            .and_then(|m| m.values().next())
            .map(|r| {
                let trainee_iid = jstr(r.pointer("/trainee/charInstId"));
                let trainer_iid = jstr(r.pointer("/trainer/charInstId"));
                if trainee_iid.is_empty() || trainee_iid == "0" || trainee_iid == "-1" {
                    return ArknightsTrainingStatus {
                        state: "idle".to_string(),
                        trainee_inst_id: None,
                        trainee_name: None,
                        trainee_avatar_url: None,
                        trainee_rarity: 0,
                        trainer_inst_id: None,
                        trainer_name: None,
                        trainer_avatar_url: None,
                        skill_index: 0,
                        target_mastery: 0,
                        speed: 1.0,
                        finish_ts: 0,
                    };
                }
                let trainee = inst_to_idx.get(&trainee_iid).map(|&i| &operators[i]);
                let trainer = (!trainer_iid.is_empty() && trainer_iid != "0" && trainer_iid != "-1")
                    .then(|| inst_to_idx.get(&trainer_iid).map(|&i| &operators[i]))
                    .flatten();
                let target_skill = jopt_i32(r.pointer("/trainee/targetSkill")).unwrap_or(0);
                let skill_index = (target_skill + 1).clamp(1, 3);
                let cur_m = trainee
                    .and_then(|op| op.skills.get(target_skill.max(0) as usize))
                    .map(|s| s.specialize_level)
                    .unwrap_or(0);
                let target_mastery = (cur_m + 1).clamp(1, 3);
                let speed = r
                    .get("speed")
                    .or_else(|| r.pointer("/trainee/speed"))
                    .or_else(|| r.pointer("/buff/speed"))
                    .and_then(|v| v.as_f64())
                    .filter(|&x| x > 0.0)
                    .unwrap_or(1.0);
                let last_ts = ji64(r.get("lastUpdateTime"));
                let remain_secs = jopt_i64(
                    r.get("remainSecs")
                        .or_else(|| r.pointer("/trainee/remainSecs")),
                );
                let remain_pts = jopt_i64(r.pointer("/trainee/remainPoint"));
                let finish_ts = if let Some(rs) = remain_secs.filter(|&x| x > 0) {
                    if last_ts > 0 { last_ts + rs } else { now + rs }
                } else if let Some(rp) = remain_pts.filter(|&x| x > 0) {
                    let secs = ((rp as f64) / (speed * 1000.0)).ceil() as i64;
                    if last_ts > 0 { last_ts + secs } else { now + secs }
                } else {
                    0
                };
                let raw_state = ji32(r.get("state"));
                let zero_remaining = remain_secs == Some(0) || remain_pts == Some(0);
                let state = if raw_state == 2
                    || zero_remaining
                    || (finish_ts > 0 && finish_ts <= now)
                {
                    "ready"
                } else {
                    "training"
                }
                .to_string();

                ArknightsTrainingStatus {
                    state,
                    trainee_inst_id: Some(trainee_iid),
                    trainee_name: trainee.map(|o| o.name.clone()),
                    trainee_avatar_url: trainee.map(|o| o.avatar_url.clone()),
                    trainee_rarity: trainee.map(|o| o.rarity).unwrap_or(0),
                    trainer_inst_id: trainer.map(|o| o.inst_id.clone()),
                    trainer_name: trainer.map(|o| o.name.clone()),
                    trainer_avatar_url: trainer.map(|o| o.avatar_url.clone()),
                    skill_index,
                    target_mastery,
                    speed,
                    finish_ts,
                }
            });

        Some(ArknightsBaseSummary {
            control_center_level: cc_lv,
            total_rooms,
            dorm_count,
            factory_count,
            trading_count,
            furniture_owned,
            drones_current,
            drones_max,
            drones_last_update_ts,
            drones_base_value,
            drones_regen_sec,
            drones_full_ts,
            tired_count,
            hire_refresh_count,
            rooms,
            training,
        })
    });

    // Material Warehouse / Depot (user.inventory resolved via item_table.json)
    let mut depot: Vec<ArknightsDepotItem> = Vec::new();
    if let Some(inv) = user.get("inventory").and_then(|v| v.as_object()) {
        for (iid, val) in inv {
            let count = ji64(Some(val));
            if count <= 0 {
                continue;
            }
            let Some(meta) = catalog.items.get(iid) else {
                continue;
            };
            let category = if meta.classify_type == "CONSUME"
                || matches!(
                    meta.item_type.as_str(),
                    "AP_SUPPLY"
                        | "TKT_RECRUIT"
                        | "TKT_INST_FIN"
                        | "TKT_GACHA"
                        | "TKT_GACHA_10"
                        | "TKT_TRY"
                        | "VOUCHER_PICK"
                        | "VOUCHER_SKIN"
                        | "OPTIONAL_VOUCHER_PICK"
                ) {
                "consumable"
            } else if meta.item_type == "CARD_EXP"
                || iid.starts_with("200")
                || iid.starts_with("32")
                || iid.starts_with("33")
            {
                "chips_books"
            } else if meta.item_type == "MATERIAL"
                && (iid.starts_with("30") || iid.starts_with("31") || iid.starts_with("mod_"))
            {
                "upgrade"
            } else {
                "other"
            };
            depot.push(ArknightsDepotItem {
                item_id: iid.clone(),
                name: meta.name.clone(),
                count,
                rarity: meta.rarity,
                category: category.to_string(),
                icon_url: format!("{AK_ART_BASE}/item/{}.png", meta.icon_id),
                sort_id: meta.sort_id,
            });
        }
    }
    depot.sort_by(|a, b| {
        b.rarity
            .cmp(&a.rarity)
            .then(a.sort_id.cmp(&b.sort_id))
            .then(b.count.cmp(&a.count))
            .then(a.name.cmp(&b.name))
    });

    // Reclamation Algorithm (sandboxPerm)
    let sandbox = user
        .pointer("/sandboxPerm/template/SANDBOX_V2")
        .and_then(|v| v.as_object())
        .and_then(|m| {
            let (sid, val) = m
                .get_key_value("sandbox_1")
                .or_else(|| m.iter().next())?;
            let days_survived = ji32(
                val.pointer("/status/day")
                    .or_else(|| val.pointer("/main/game/day")),
            );
            let base_level = ji32(
                val.pointer("/base/baseLv")
                    .or_else(|| val.pointer("/main/base/baseLv")),
            );
            let tech_unlocked = val
                .pointer("/tech/unlock")
                .or_else(|| val.pointer("/main/tech/unlock"))
                .and_then(|v| v.as_object().map(|o| o.len()).or_else(|| v.as_array().map(|a| a.len())))
                .unwrap_or(0) as i32;
            let trophies_unlocked = val
                .pointer("/trophy")
                .or_else(|| val.pointer("/quest"))
                .and_then(|v| v.as_object())
                .map(|o| o.len() as i32)
                .unwrap_or(0);
            if days_survived == 0 && base_level == 0 && tech_unlocked == 0 && trophies_unlocked == 0 {
                return None;
            }
            let name = match sid.as_str() {
                "sandbox_1" => "Tales Within the Sand".to_string(),
                other => format!("Reclamation ({other})"),
            };
            Some(ArknightsSandboxSummary {
                season_id: sid.clone(),
                name,
                days_survived,
                base_level,
                tech_unlocked,
                trophies_unlocked,
            })
        });

    // Contingency Contract V2 (crisisV2)
    let crisis_v2 = user.pointer("/crisisV2").and_then(|cv| {
        let current = jstr(cv.get("current"));
        let mut seasons: Vec<ArknightsCrisisSeason> = Vec::new();
        if let Some(map) = cv
            .get("seasons")
            .or_else(|| cv.get("seasonRecord"))
            .and_then(|v| v.as_object())
        {
            for (sid, sval) in map {
                let max_score = ji32(
                    sval.get("maxScore")
                        .or_else(|| sval.get("score"))
                        .or_else(|| sval.pointer("/permanent/score")),
                );
                let stages_cleared = sval
                    .get("mapDetailDataMap")
                    .and_then(|v| v.as_object())
                    .map(|m| m.len() as i32)
                    .unwrap_or(0);
                let sname = if sid.contains("season_1") {
                    "CC#1 Pyrolysis".to_string()
                } else if sid.contains("season_2") {
                    "CC#2 Underdawn".to_string()
                } else if sid.contains("season_3") {
                    "CC#3".to_string()
                } else {
                    sid.clone()
                };
                if max_score > 0 || stages_cleared > 0 {
                    seasons.push(ArknightsCrisisSeason {
                        season_id: sid.clone(),
                        name: sname,
                        max_score,
                        stages_cleared,
                    });
                }
            }
        }
        if current.is_empty() && seasons.is_empty() {
            None
        } else {
            Some(ArknightsCrisisV2Summary {
                current_season: current,
                seasons,
            })
        }
    });

    // Sort operators only after inst_to_idx lookups (base rooms / training) are complete
    operators.sort_by(|a, b| {
        b.evolve_phase
            .cmp(&a.evolve_phase)
            .then(b.rarity.cmp(&a.rarity))
            .then(b.level.cmp(&a.level))
            .then(b.potential_rank.cmp(&a.potential_rank))
            .then(a.name.cmp(&b.name))
    });

    Some(ArknightsProfile {
        uid,
        nickname,
        server_name: server_name.to_string(),
        level,
        resume,
        register_ts,
        days_active,
        main_stage_progress,
        lmd,
        orundum,
        originite_prime,
        headhunting_tickets,
        ten_roll_tickets,
        yellow_certs,
        green_certs,
        operator_count,
        e2_count,
        m3_skill_count,
        max_trust_count,
        skin_count,
        stages_cleared,
        weekly_orundum_current,
        weekly_orundum_max,
        avatar_url,
        banner_url,
        secretary,
        support_units,
        operators,
        medals: ArknightsMedals {
            total_unlocked: medals_total,
            trimmed_count: medals_trimmed,
        },
        integrated_strategies,
        sss_tower,
        base,
        recruit_slots,
        depot,
        sandbox,
        crisis_v2,
        cached_while_playing: false,
    })
}

/* =========================================================
   2. ARKNIGHTS: ENDFIELD PROFILE (SKPORT CARD/DETAIL)
========================================================= */

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndfieldSkill {
    pub id: String,
    pub name: String,
    pub skill_type: String,
    pub level: i32,
    pub max_level: i32,
    pub icon_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndfieldWeapon {
    pub id: String,
    pub name: String,
    pub rarity: i32,
    pub weapon_type: String,
    pub level: i32,
    pub refine_level: i32,
    pub breakthrough_level: i32,
    pub icon_url: String,
    pub gem_icon_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndfieldEquip {
    pub slot: String,
    pub name: String,
    pub rarity: i32,
    pub level: i32,
    pub icon_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndfieldOperator {
    pub id: String,
    pub name: String,
    pub rarity: i32,
    pub profession: String,
    pub property: String,
    pub weapon_type: String,
    pub level: i32,
    pub evolve_phase: i32,
    pub potential_level: i32,
    pub is_featured: bool,
    pub avatar_sq_url: String,
    pub avatar_rt_url: String,
    pub illustration_url: String,
    pub skills: Vec<EndfieldSkill>,
    pub weapon: Option<EndfieldWeapon>,
    pub equips: Vec<EndfieldEquip>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndfieldAchieveMedal {
    pub name: String,
    pub icon_url: String,
    pub tier: i32,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
pub struct EndfieldCountProgress {
    pub count: i32,
    pub total: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndfieldZoneProgress {
    pub level_id: String,
    pub name: String,
    pub chests: EndfieldCountProgress,
    pub equip_chests: EndfieldCountProgress,
    pub puzzles: EndfieldCountProgress,
    pub pieces: EndfieldCountProgress,
    pub blackboxes: EndfieldCountProgress,
    pub trstars: EndfieldCountProgress,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndfieldSettlement {
    pub id: String,
    pub name: String,
    pub level: i32,
    #[serde(default)]
    pub remain_money: i64,
    #[serde(default)]
    pub money_max: i64,
    #[serde(default)]
    pub officer_avatar_url: String,
    #[serde(default)]
    pub officer_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndfieldDomain {
    pub domain_id: String,
    pub name: String,
    pub level: i32,
    pub chests: i32,
    #[serde(default)]
    pub chests_total: i32,
    #[serde(default)]
    pub equip_chests: i32,
    #[serde(default)]
    pub equip_chests_total: i32,
    pub puzzles: i32,
    #[serde(default)]
    pub puzzles_total: i32,
    pub pieces: i32,
    #[serde(default)]
    pub pieces_total: i32,
    pub blackboxes: i32,
    #[serde(default)]
    pub blackboxes_total: i32,
    #[serde(default)]
    pub trstars: i32,
    #[serde(default)]
    pub trstars_total: i32,
    pub settlements: Vec<EndfieldSettlement>,
    #[serde(default)]
    pub zones: Vec<EndfieldZoneProgress>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndfieldRoomCrew {
    pub char_id: String,
    #[serde(default)]
    pub operator_id: Option<String>,
    pub name: String,
    pub rarity: i32,
    pub avatar_url: String,
    pub physical_strength: i32,
    pub favorability: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndfieldSpaceshipRoom {
    pub id: String,
    pub room_type: i32,
    pub name: String,
    pub level: i32,
    pub crew_count: i32,
    #[serde(default)]
    pub crew: Vec<EndfieldRoomCrew>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndfieldProfile {
    pub role_id: String,
    pub nickname: String,
    pub server_name: String,
    pub avatar_url: String,
    pub level: i32,
    pub world_level: i32,
    pub create_time: i64,
    pub days_active: i32,
    pub main_mission: String,
    pub char_count: i32,
    pub weapon_count: i32,
    pub doc_count: i32,
    pub achievement_count: i32,
    pub achieve_medals: Vec<EndfieldAchieveMedal>,
    pub daily_activation: i32,
    pub max_daily_activation: i32,
    pub weekly_activation: Option<i32>,
    pub max_weekly_activation: Option<i32>,
    pub bp_level: i32,
    pub bp_max_level: i32,
    pub attendance_done: bool,
    pub attendance_days: i32,
    pub operators: Vec<EndfieldOperator>,
    pub domains: Vec<EndfieldDomain>,
    pub spaceship_rooms: Vec<EndfieldSpaceshipRoom>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndfieldProfileResponse {
    pub connected: bool,
    pub fetched_at: String,
    pub profile: Option<EndfieldProfile>,
    pub error: Option<String>,
}

fn ef_avatar_key(url: &str) -> String {
    let base = url.split('?').next().unwrap_or(url).trim();
    if base.is_empty() {
        return String::new();
    }
    base.rsplit('/')
        .next()
        .filter(|s| !s.is_empty())
        .unwrap_or(base)
        .to_ascii_lowercase()
}

fn ef_physical_strength(v: Option<&Value>) -> i32 {
    match v {
        Some(Value::Number(n)) => {
            if let Some(i) = n.as_i64() {
                i as i32
            } else if let Some(f) = n.as_f64() {
                if f > 0.0 && f < 1.0 {
                    (f * 100.0).round() as i32
                } else {
                    f.round() as i32
                }
            } else {
                0
            }
        }
        Some(Value::String(s)) => {
            if let Ok(i) = s.trim().parse::<i32>() {
                i
            } else if let Ok(f) = s.trim().parse::<f64>() {
                if f > 0.0 && f < 1.0 {
                    (f * 100.0).round() as i32
                } else {
                    f.round() as i32
                }
            } else {
                0
            }
        }
        _ => 0,
    }
}

fn parse_ef_progress(v: Option<&Value>) -> EndfieldCountProgress {
    if let Some(obj) = v.and_then(|x| x.as_object()) {
        EndfieldCountProgress {
            count: ji32(obj.get("count")),
            total: ji32(obj.get("total")),
        }
    } else {
        EndfieldCountProgress {
            count: ji32(v),
            total: 0,
        }
    }
}

fn ef_room_display_name(id: &str, name: &str, room_type: i32) -> String {
    if !name.trim().is_empty() {
        return name.trim().to_string();
    }
    let lo = id.to_ascii_lowercase();
    if lo.contains("control") {
        "Control Nexus".into()
    } else if lo.contains("manu") {
        "Manufacturing".into()
    } else if lo.contains("grow") {
        "Growth Cabin".into()
    } else if lo.contains("recep") {
        "Reception Room".into()
    } else if lo.contains("guest") || lo.contains("lounge") {
        "Guest Room".into()
    } else if lo.contains("dorm") || lo.contains("rest") {
        "Rest Cabin".into()
    } else if lo.contains("clue") {
        "Clue Room".into()
    } else if lo.contains("workshop") {
        "Workshop".into()
    } else if lo.contains("office") || lo.contains("hr") {
        "HR Office".into()
    } else {
        match room_type {
            0 => "Control Nexus",
            1 => "Manufacturing",
            2 => "Growth Cabin",
            3 => "Reception Room",
            4 => "Workshop",
            5 => "Guest Room",
            _ => "Dijiang Module",
        }
        .to_string()
    }
}

fn ef_fallback_label(raw: &str) -> String {
    let tail = raw.rsplit('_').next().unwrap_or(raw).trim();
    if tail.is_empty() {
        return raw.to_string();
    }
    let mut ch = tail.chars();
    match ch.next() {
        Some(first) => format!("{}{}", first.to_ascii_uppercase(), ch.as_str()),
        None => raw.to_string(),
    }
}

fn ef_rarity_num(v: Option<&Value>) -> i32 {
    if let Some(obj) = v.and_then(|x| x.as_object()) {
        if let Some(val) = obj.get("value").and_then(|x| x.as_str()) {
            if let Ok(n) = val.trim().parse::<i32>() {
                return n;
            }
        }
        if let Some(key) = obj.get("key").and_then(|x| x.as_str()) {
            let digits: String = key.chars().filter(|c| c.is_ascii_digit()).collect();
            if let Ok(n) = digits.parse::<i32>() {
                return n;
            }
        }
    }
    ji32(v).max(4)
}

pub fn parse_endfield_profile(
    detail: &Value,
    fallback_role_id: &str,
    fallback_nick: &str,
    fallback_server: &str,
    fallback_level: i32,
    attendance_done: bool,
    attendance_days: i32,
) -> EndfieldProfile {
    let base = detail.get("base").unwrap_or(&Value::Null);
    let daily = detail.get("dailyMission").unwrap_or(&Value::Null);
    let weekly = detail.get("weeklyMission").unwrap_or(&Value::Null);
    let bp = detail.get("bpSystem").unwrap_or(&Value::Null);
    let achieve = detail.get("achieve").unwrap_or(&Value::Null);

    let role_id = {
        let r = jstr(base.get("roleId"));
        if r.is_empty() { fallback_role_id.to_string() } else { r }
    };
    let nickname = {
        let n = jstr(base.get("name"));
        if n.is_empty() { fallback_nick.to_string() } else { n }
    };
    let server_name = {
        let s = jstr(base.get("serverName"));
        if s.is_empty() { fallback_server.to_string() } else { s }
    };
    let avatar_url = jstr(base.get("avatarUrl"));
    let level = ji32(base.get("level")).max(fallback_level);
    let world_level = ji32(base.get("worldLevel"));
    let create_time = ji64(base.get("createTime"));
    let now = now_unix_secs();
    let days_active = if create_time > 0 && now > create_time {
        ((now - create_time) / 86400).max(1) as i32
    } else {
        0
    };
    let main_mission = jstr(base.pointer("/mainMission/description"));
    let char_count = ji32(base.get("charNum"));
    let weapon_count = ji32(base.get("weaponNum"));
    let doc_count = ji32(base.get("docNum"));

    let featured_ids: HashSet<String> = detail
        .pointer("/config/charIds")
        .and_then(|v| v.as_array())
        .map(|arr| arr.iter().map(|x| jstr(Some(x))).filter(|s| !s.is_empty()).collect())
        .unwrap_or_default();

    let mut op_by_id: HashMap<String, usize> = HashMap::new();
    let mut op_by_avatar: HashMap<String, usize> = HashMap::new();
    let mut operators: Vec<EndfieldOperator> = Vec::new();
    if let Some(arr) = detail.get("chars").and_then(|v| v.as_array()) {
        operators.reserve(arr.len());
        for c in arr {
            let cd = c.get("charData").unwrap_or(&Value::Null);
            let id = jstr(c.get("id").or_else(|| cd.get("id")));
            let name = jstr(cd.get("name"));
            if name.is_empty() {
                continue;
            }
            let user_skills = c.get("userSkills").and_then(|v| v.as_object());
            let skills: Vec<EndfieldSkill> = cd
                .get("skills")
                .and_then(|v| v.as_array())
                .map(|sarr| {
                    sarr.iter()
                        .filter_map(|sk| {
                            let sid = jstr(sk.get("id"));
                            let sname = jstr(sk.get("name"));
                            if sname.is_empty() {
                                return None;
                            }
                            let us = user_skills.and_then(|m| m.get(&sid));
                            Some(EndfieldSkill {
                                id: sid,
                                name: sname,
                                skill_type: jstr(sk.pointer("/type/value")),
                                level: us.map(|u| ji32(u.get("level"))).unwrap_or(1),
                                max_level: us.map(|u| ji32(u.get("maxLevel"))).unwrap_or(10),
                                icon_url: jstr(sk.get("iconUrl")),
                            })
                        })
                        .collect()
                })
                .unwrap_or_default();

            let weapon = c.get("weapon").filter(|v| !v.is_null()).and_then(|w| {
                let wd = w.get("weaponData").unwrap_or(&Value::Null);
                let wname = jstr(wd.get("name"));
                if wname.is_empty() {
                    return None;
                }
                Some(EndfieldWeapon {
                    id: jstr(wd.get("id")),
                    name: wname,
                    rarity: ef_rarity_num(wd.get("rarity")),
                    weapon_type: jstr(wd.pointer("/type/value").or_else(|| wd.get("type"))),
                    level: ji32(w.get("level")),
                    refine_level: ji32(w.get("refineLevel")),
                    breakthrough_level: ji32(w.get("breakthroughLevel")),
                    icon_url: jstr(wd.get("iconUrl")),
                    gem_icon_url: jstr(w.pointer("/gem/icon")),
                })
            });

            let mut equips = Vec::new();
            for (field, slot_label, inner_key) in [
                ("bodyEquip", "Body", "equipData"),
                ("armEquip", "Arm", "equipData"),
                ("firstAccessory", "Accessory I", "equipData"),
                ("secondAccessory", "Accessory II", "equipData"),
                ("tacticalItem", "Tactical", "itemData"),
            ] {
                if let Some(eq) = c.get(field).filter(|v| !v.is_null()) {
                    let ed = eq
                        .get(inner_key)
                        .or_else(|| eq.get("tacticalItemData"))
                        .unwrap_or(eq);
                    let ename = jstr(ed.get("name"));
                    if !ename.is_empty() {
                        equips.push(EndfieldEquip {
                            slot: slot_label.to_string(),
                            name: ename,
                            rarity: ef_rarity_num(ed.get("rarity")),
                            level: ji32(ed.get("level").or_else(|| eq.get("level"))),
                            icon_url: jstr(ed.get("iconUrl")),
                        });
                    }
                }
            }

            let cd_id = jstr(cd.get("id"));
            let rarity = ef_rarity_num(cd.get("rarity"));
            let avatar_sq_url = jstr(cd.get("avatarSqUrl"));
            let avatar_rt_url = jstr(cd.get("avatarRtUrl"));
            let idx = operators.len();
            if !id.is_empty() {
                op_by_id.insert(id.clone(), idx);
            }
            if !cd_id.is_empty() {
                op_by_id.insert(cd_id.clone(), idx);
            }
            let k_sq = ef_avatar_key(&avatar_sq_url);
            if !k_sq.is_empty() {
                op_by_avatar.insert(k_sq, idx);
            }
            let k_rt = ef_avatar_key(&avatar_rt_url);
            if !k_rt.is_empty() {
                op_by_avatar.entry(k_rt).or_insert(idx);
            }

            operators.push(EndfieldOperator {
                is_featured: featured_ids.contains(&id)
                    || (!cd_id.is_empty() && featured_ids.contains(&cd_id)),
                id,
                name,
                rarity,
                profession: jstr(cd.pointer("/profession/value")),
                property: jstr(cd.pointer("/property/value")),
                weapon_type: jstr(cd.pointer("/weaponType/value")),
                level: ji32(c.get("level")),
                evolve_phase: ji32(c.get("evolvePhase")),
                potential_level: ji32(c.get("potentialLevel")),
                avatar_sq_url,
                avatar_rt_url,
                illustration_url: jstr(cd.get("illustrationUrl")),
                skills,
                weapon,
                equips,
            });
        }
    }

    let domains: Vec<EndfieldDomain> = detail
        .get("domain")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|dom| {
                    let name = jstr(dom.get("name"));
                    if name.is_empty() {
                        return None;
                    }
                    let mut col_by_level: HashMap<String, &Value> = HashMap::new();
                    if let Some(cols) = dom.get("collections").and_then(|v| v.as_array()) {
                        for col in cols {
                            let lid = jstr(col.get("levelId"));
                            if !lid.is_empty() {
                                col_by_level.insert(lid, col);
                            }
                        }
                    }

                    let mut zones: Vec<EndfieldZoneProgress> = Vec::new();
                    if let Some(lvs) = dom.get("levels").and_then(|v| v.as_array()) {
                        for lv in lvs {
                            let lid = jstr(lv.get("levelId"));
                            let zname = {
                                let n = jstr(lv.get("name"));
                                if !n.is_empty() { n } else { ef_fallback_label(&lid) }
                            };
                            if lid.is_empty() && zname.is_empty() {
                                continue;
                            }
                            let col = col_by_level.get(&lid).copied();
                            let pick = |field: &str| {
                                let mut p = parse_ef_progress(lv.get(field));
                                if p.count == 0 && p.total == 0 {
                                    if let Some(c) = col {
                                        p.count = ji32(c.get(field));
                                    }
                                }
                                p
                            };
                            zones.push(EndfieldZoneProgress {
                                level_id: lid,
                                name: zname,
                                chests: pick("trchestCount"),
                                equip_chests: pick("equipTrchestCount"),
                                puzzles: pick("puzzleCount"),
                                pieces: pick("pieceCount"),
                                blackboxes: pick("blackboxCount"),
                                trstars: pick("trstarCount"),
                            });
                        }
                    } else if let Some(cols) = dom.get("collections").and_then(|v| v.as_array()) {
                        for col in cols {
                            let lid = jstr(col.get("levelId"));
                            if lid.is_empty() {
                                continue;
                            }
                            zones.push(EndfieldZoneProgress {
                                level_id: lid.clone(),
                                name: ef_fallback_label(&lid),
                                chests: EndfieldCountProgress { count: ji32(col.get("trchestCount")), total: 0 },
                                equip_chests: EndfieldCountProgress { count: ji32(col.get("equipTrchestCount")), total: 0 },
                                puzzles: EndfieldCountProgress { count: ji32(col.get("puzzleCount")), total: 0 },
                                pieces: EndfieldCountProgress { count: ji32(col.get("pieceCount")), total: 0 },
                                blackboxes: EndfieldCountProgress { count: ji32(col.get("blackboxCount")), total: 0 },
                                trstars: EndfieldCountProgress { count: ji32(col.get("trstarCount")), total: 0 },
                            });
                        }
                    }

                    let mut chests = 0;
                    let mut chests_total = 0;
                    let mut equip_chests = 0;
                    let mut equip_chests_total = 0;
                    let mut puzzles = 0;
                    let mut puzzles_total = 0;
                    let mut pieces = 0;
                    let mut pieces_total = 0;
                    let mut blackboxes = 0;
                    let mut blackboxes_total = 0;
                    let mut trstars = 0;
                    let mut trstars_total = 0;
                    for z in &zones {
                        chests += z.chests.count;
                        chests_total += z.chests.total;
                        equip_chests += z.equip_chests.count;
                        equip_chests_total += z.equip_chests.total;
                        puzzles += z.puzzles.count;
                        puzzles_total += z.puzzles.total;
                        pieces += z.pieces.count;
                        pieces_total += z.pieces.total;
                        blackboxes += z.blackboxes.count;
                        blackboxes_total += z.blackboxes.total;
                        trstars += z.trstars.count;
                        trstars_total += z.trstars.total;
                    }

                    let settlements = dom
                        .get("settlements")
                        .and_then(|v| v.as_array())
                        .map(|sarr| {
                            sarr.iter()
                                .filter_map(|st| {
                                    let sn = jstr(st.get("name"));
                                    if sn.is_empty() {
                                        return None;
                                    }
                                    let officer_avatar_url = jstr(st.get("officerCharAvatar"));
                                    let officer_id = jstr(
                                        st.get("officerCharId")
                                            .or_else(|| st.get("officerCharIds")),
                                    );
                                    let officer_name = op_by_id
                                        .get(&officer_id)
                                        .or_else(|| op_by_avatar.get(&ef_avatar_key(&officer_avatar_url)))
                                        .map(|&idx| operators[idx].name.clone());
                                    Some(EndfieldSettlement {
                                        id: jstr(st.get("id")),
                                        name: sn,
                                        level: ji32(st.get("level")),
                                        remain_money: ji64(st.get("remainMoney")),
                                        money_max: ji64(st.get("moneyMax")),
                                        officer_avatar_url,
                                        officer_name,
                                    })
                                })
                                .collect()
                        })
                        .unwrap_or_default();

                    Some(EndfieldDomain {
                        domain_id: jstr(dom.get("domainId")),
                        name,
                        level: ji32(dom.get("level")),
                        chests,
                        chests_total,
                        equip_chests,
                        equip_chests_total,
                        puzzles,
                        puzzles_total,
                        pieces,
                        pieces_total,
                        blackboxes,
                        blackboxes_total,
                        trstars,
                        trstars_total,
                        settlements,
                        zones,
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let mut spaceship_rooms: Vec<EndfieldSpaceshipRoom> = detail
        .pointer("/spaceShip/rooms")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .map(|rm| {
                    let rid = jstr(rm.get("id"));
                    let rt = ji32(rm.get("type"));
                    let rname = ef_room_display_name(&rid, &jstr(rm.get("name")), rt);
                    let crew: Vec<EndfieldRoomCrew> = rm
                        .get("chars")
                        .and_then(|v| v.as_array())
                        .map(|carr| {
                            carr.iter()
                                .map(|ch| {
                                    let cid = jstr(ch.get("charId"));
                                    let raw_av = jstr(ch.get("avatarUrl"));
                                    let matched = op_by_id
                                        .get(&cid)
                                        .or_else(|| op_by_avatar.get(&ef_avatar_key(&raw_av)))
                                        .map(|&idx| &operators[idx]);
                                    EndfieldRoomCrew {
                                        operator_id: matched.map(|m| m.id.clone()),
                                        name: matched
                                            .map(|m| m.name.clone())
                                            .unwrap_or_else(|| ef_fallback_label(&cid)),
                                        rarity: matched.map(|m| m.rarity).unwrap_or(0),
                                        avatar_url: if !raw_av.is_empty() {
                                            raw_av
                                        } else {
                                            matched.map(|m| m.avatar_sq_url.clone()).unwrap_or_default()
                                        },
                                        char_id: cid,
                                        physical_strength: ef_physical_strength(
                                            ch.get("physicalStrength"),
                                        ),
                                        favorability: ji32(ch.get("favorability")),
                                    }
                                })
                                .collect()
                        })
                        .unwrap_or_default();
                    let crew_count = crew.len() as i32;
                    EndfieldSpaceshipRoom {
                        id: rid,
                        room_type: rt,
                        name: rname,
                        level: ji32(rm.get("level")),
                        crew_count,
                        crew,
                    }
                })
                .collect()
        })
        .unwrap_or_default();

    // Disambiguate duplicate room names (e.g. two Manufacturing cabins -> Manufacturing 1, Manufacturing 2)
    let mut room_name_counts: HashMap<String, usize> = HashMap::new();
    for rm in &spaceship_rooms {
        *room_name_counts.entry(rm.name.clone()).or_insert(0) += 1;
    }
    let mut room_name_seen: HashMap<String, usize> = HashMap::new();
    for rm in &mut spaceship_rooms {
        if *room_name_counts.get(&rm.name).unwrap_or(&1) > 1 {
            let idx = room_name_seen.entry(rm.name.clone()).or_insert(0);
            *idx += 1;
            rm.name = format!("{} {}", rm.name, *idx);
        }
    }

    let achievement_count = ji32(achieve.get("count"));
    let achieve_medals: Vec<EndfieldAchieveMedal> = achieve
        .get("display")
        .or_else(|| achieve.get("achieveMedals"))
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|m| {
                    let n = jstr(m.get("name"));
                    if n.is_empty() {
                        None
                    } else {
                        Some(EndfieldAchieveMedal {
                            name: n,
                            icon_url: jstr(m.get("iconUrl").or_else(|| m.get("icon"))),
                            tier: ji32(m.get("tier").or_else(|| m.get("level"))),
                        })
                    }
                })
                .collect()
        })
        .unwrap_or_default();

    operators.sort_by(|a, b| {
        b.is_featured
            .cmp(&a.is_featured)
            .then(b.level.cmp(&a.level))
            .then(b.rarity.cmp(&a.rarity))
            .then(a.name.cmp(&b.name))
    });

    EndfieldProfile {
        role_id,
        nickname,
        server_name,
        avatar_url,
        level,
        world_level,
        create_time,
        days_active,
        main_mission,
        char_count: char_count.max(operators.len() as i32),
        weapon_count,
        doc_count,
        achievement_count,
        achieve_medals,
        daily_activation: ji32(daily.get("dailyActivation")),
        max_daily_activation: ji32(daily.get("maxDailyActivation")).max(100),
        weekly_activation: jopt_i32(weekly.get("score").or_else(|| weekly.get("weeklyActivation"))),
        max_weekly_activation: jopt_i32(
            weekly.get("total").or_else(|| weekly.get("maxWeeklyActivation")),
        ),
        bp_level: ji32(bp.get("curLevel")),
        bp_max_level: ji32(bp.get("maxLevel")).max(60),
        attendance_done,
        attendance_days,
        operators,
        domains,
        spaceship_rooms,
    }
}

/* =========================================================
   3. NIKKE PROFILE (BLABLALINK)
========================================================= */

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NikkeEquipment {
    pub slot: String,
    pub tier: i32,
    pub level: i32,
    pub is_overload: bool,
    pub effects: Vec<String>,
    #[serde(default)]
    pub effect_levels: Vec<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NikkeCurrencies {
    pub paid_gems: i64,
    pub free_gems: i64,
    pub credits: i64,
    pub battle_data: i64,
    pub core_dust: i64,
    pub recruit_vouchers: i64,
    pub adv_recruit_vouchers: i64,
    pub silver_mileage: i64,
    pub gold_mileage: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NikkeSimOverclock {
    pub current_sub_season: i32,
    pub latest_season: i32,
    pub all_time_best: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NikkeMemorialCount {
    pub category: String,
    pub count: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NikkeOutpostDetails {
    pub infra_core_level: i32,
    pub synchro_slots_used: i32,
    pub jukebox_count: i32,
    pub tactic_academy_class: i32,
    pub tactic_academy_lesson: i32,
    pub lost_relics_total: i32,
    pub memorial_counts: Vec<NikkeMemorialCount>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NikkeUnit {
    pub name_code: i64,
    pub resource_id: String,
    pub name: String,
    pub rarity: String,
    pub manufacturer: String,
    pub class_name: String,
    pub element: String,
    pub weapon_type: String,
    pub burst: String,
    pub level: i32,
    pub combat: i64,
    pub limit_break: i32,
    pub core_level: i32,
    pub bond_level: Option<i32>,
    pub skill1_lv: Option<i32>,
    pub skill2_lv: Option<i32>,
    pub burst_lv: Option<i32>,
    pub cube_name: Option<String>,
    pub cube_level: Option<i32>,
    #[serde(default)]
    pub favorite_item_name: Option<String>,
    #[serde(default)]
    pub favorite_item_rarity: Option<String>,
    pub favorite_item_phase: Option<i32>,
    pub favorite_item_level: Option<i32>,
    pub equipments: Vec<NikkeEquipment>,
    pub avatar_url: String,
    pub portrait_url: String,
    #[serde(default)]
    pub detail_loaded: bool,
    #[serde(default)]
    pub equipped_costume: Option<String>,
    #[serde(default)]
    pub arena_combat: Option<i64>,
    #[serde(default)]
    pub arena_cube_name: Option<String>,
    #[serde(default)]
    pub arena_cube_level: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NikkeTowers {
    pub tribe: Option<i32>,
    pub elysion: Option<i32>,
    pub missilis: Option<i32>,
    pub tetra: Option<i32>,
    pub pilgrim: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NikkeRecycleRoom {
    pub general: i32,
    pub attacker: i32,
    pub defender: i32,
    pub supporter: i32,
    #[serde(default)]
    pub elysion: i32,
    #[serde(default)]
    pub missilis: i32,
    #[serde(default)]
    pub tetra: i32,
    #[serde(default)]
    pub pilgrim: i32,
    #[serde(default)]
    pub abnormal: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NikkeProfile {
    pub nickname: String,
    pub game_uid: String,
    pub server_name: String,
    pub avatar_url: String,
    pub commander_level: i32,
    pub synchro_level: i32,
    pub outpost_level: i32,
    pub union_name: String,
    pub union_level: Option<i32>,
    pub normal_campaign: String,
    pub hard_campaign: String,
    pub nikke_count: i32,
    pub costume_count: Option<i32>,
    pub top_combat: i64,
    pub towers: Option<NikkeTowers>,
    pub recycle_room: Option<NikkeRecycleRoom>,
    #[serde(default)]
    pub currencies: Option<NikkeCurrencies>,
    #[serde(default)]
    pub sim_overclock: Option<NikkeSimOverclock>,
    #[serde(default)]
    pub outpost_details: Option<NikkeOutpostDetails>,
    #[serde(default)]
    pub pinned_combat: i64,
    #[serde(default)]
    pub pinned_squad: Vec<NikkeUnit>,
    pub top_squad: Vec<NikkeUnit>,
    pub roster: Vec<NikkeUnit>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NikkeProfileResponse {
    pub connected: bool,
    pub fetched_at: String,
    pub profile: Option<NikkeProfile>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NikkeUnitDetailPatch {
    pub name_code: i64,
    pub bond_level: Option<i32>,
    pub skill1_lv: Option<i32>,
    pub skill2_lv: Option<i32>,
    pub burst_lv: Option<i32>,
    pub cube_name: Option<String>,
    pub cube_level: Option<i32>,
    pub arena_combat: Option<i64>,
    pub arena_cube_name: Option<String>,
    pub arena_cube_level: Option<i32>,
    pub favorite_item_name: Option<String>,
    pub favorite_item_rarity: Option<String>,
    pub favorite_item_phase: Option<i32>,
    pub favorite_item_level: Option<i32>,
    pub equipments: Vec<NikkeEquipment>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NikkeCharacterDetailResponse {
    pub name_code: i64,
    pub detail: Option<NikkeUnitDetailPatch>,
    pub error: Option<String>,
}

fn nikke_burst_label(raw: &str) -> String {
    let up = raw.trim().to_uppercase();
    if up.contains("ALL") {
        "All".to_string()
    } else if up.contains('1') || up == "I" {
        "I".to_string()
    } else if up.contains('2') || up == "II" {
        "II".to_string()
    } else if up.contains('3') || up == "III" {
        "III".to_string()
    } else {
        raw.trim().to_string()
    }
}

fn nikke_manufacturer_label(raw: &str) -> String {
    let lo = raw.trim().to_lowercase();
    if lo.contains("elys") || lo == "1" {
        "Elysion".to_string()
    } else if lo.contains("miss") || lo == "2" {
        "Missilis".to_string()
    } else if lo.contains("tetr") || lo == "3" {
        "Tetra".to_string()
    } else if lo.contains("pilg") || lo == "4" {
        "Pilgrim".to_string()
    } else if lo.contains("abno") || lo == "5" {
        "Abnormal".to_string()
    } else if raw.trim().is_empty() {
        "Ark".to_string()
    } else {
        raw.trim().to_string()
    }
}

fn nikke_element_label(v: Option<&Value>) -> String {
    let s = jstr(v);
    match s.to_lowercase().as_str() {
        "100001" | "fire" => "Fire".into(),
        "200001" | "water" => "Water".into(),
        "300001" | "wind" => "Wind".into(),
        "400001" | "electronic" | "electric" => "Electric".into(),
        "500001" | "iron" => "Iron".into(),
        _ => s,
    }
}

fn nikke_format_resource_id(raw: &str) -> String {
    let t = raw.trim();
    if t.is_empty() {
        return String::new();
    }
    if t.starts_with('c') {
        t.to_string()
    } else if t.chars().all(|c| c.is_ascii_digit()) {
        format!("c{:0>3}", t)
    } else {
        t.to_string()
    }
}

fn nikke_cube_name_from_id(cid: i64) -> Option<String> {
    if cid <= 0 {
        return None;
    }
    let mapped = match cid {
        1 | 1001 => "Assault",
        2 | 1002 => "Onslaught",
        3 | 1003 => "Resilience",
        4 | 1004 => "Bastion",
        5 | 1005 => "Adjutant",
        6 | 1006 => "Wingman",
        7 | 1007 => "Quantum",
        8 | 1008 => "Vigor",
        9 | 1009 => "Endurance",
        10 | 1010 => "Healing",
        11 | 1011 => "Tempering",
        12 | 1012 => "Destruction",
        _ => return Some(format!("Cube #{cid}")),
    };
    Some(mapped.to_string())
}

fn nikke_cube_name(det: &Value) -> Option<String> {
    let explicit = jstr(det.get("cube_name").or_else(|| det.pointer("/harmony_cube/name")));
    if !explicit.is_empty() && explicit != "0" && !explicit.chars().all(|c| c.is_ascii_digit()) {
        return Some(explicit);
    }
    let cid = ji64(det.get("cube_id").or_else(|| det.pointer("/harmony_cube/cube_id")));
    nikke_cube_name_from_id(cid)
}

fn jloc_str(v: Option<&Value>) -> String {
    let Some(val) = v else { return String::new() };
    if let Some(obj) = val.as_object() {
        for key in ["en", "EN", "en_US", "en-us"] {
            if let Some(s) = obj.get(key).and_then(|x| x.as_str()) {
                if !s.trim().is_empty() {
                    return s.trim().to_string();
                }
            }
        }
        for v in obj.values() {
            if let Some(s) = v.as_str() {
                if !s.trim().is_empty() {
                    return s.trim().to_string();
                }
            }
        }
        return String::new();
    }
    jstr(Some(val))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct NikkeCatalogUnit {
    name: String,
    resource_id: String,
    rarity: String,
    manufacturer: String,
    class_name: String,
    element: String,
    weapon_type: String,
    burst: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct NikkeCatalogFav {
    name: String,
    rarity: String,
    kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct NikkeCatalogDisk {
    fetched_at: i64,
    units: HashMap<i64, NikkeCatalogUnit>,
    cubes: HashMap<i64, String>,
    favorites: HashMap<i64, NikkeCatalogFav>,
    #[serde(default)]
    costumes: HashMap<i64, String>,
}

fn nikke_catalog_path() -> PathBuf {
    halcyon_data_dir().join("nikke_catalog.json")
}

fn fetch_json_url(url: &str) -> Option<Value> {
    let resp = crate::http_client::get(url, &[("User-Agent", "Halcyon/0.6.2")], 12).ok()?;
    if !resp.is_success() {
        return None;
    }
    serde_json::from_slice::<Value>(&resp.body).ok()
}

#[derive(Default)]
struct NikkeCatalogCacheState {
    catalog: Option<Arc<NikkeCatalogDisk>>,
    last_fetch_attempt: Option<Instant>,
}

static NIKKE_CATALOG_CACHE: OnceLock<RwLock<NikkeCatalogCacheState>> = OnceLock::new();

fn is_valid_nikke_catalog(disk: &NikkeCatalogDisk, now: i64) -> bool {
    !disk.units.is_empty() && !disk.costumes.is_empty() && now - disk.fetched_at < CATALOG_TTL_SECS
}

fn load_or_fetch_nikke_catalog() -> Arc<NikkeCatalogDisk> {
    let now = now_unix_secs();
    let lock = NIKKE_CATALOG_CACHE.get_or_init(|| RwLock::new(NikkeCatalogCacheState::default()));

    if let Ok(guard) = lock.read() {
        if let Some(ref cat) = guard.catalog {
            if is_valid_nikke_catalog(cat, now) {
                return Arc::clone(cat);
            }
        }
    }

    let path = nikke_catalog_path();
    let mut old_disk: Option<Arc<NikkeCatalogDisk>> = None;

    if let Ok(mut guard) = lock.write() {
        if let Some(ref cat) = guard.catalog {
            if is_valid_nikke_catalog(cat, now) {
                return Arc::clone(cat);
            }
            old_disk = Some(Arc::clone(cat));
        } else if let Some(disk) = fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<NikkeCatalogDisk>(&raw).ok())
        {
            let arc = Arc::new(disk);
            guard.catalog = Some(Arc::clone(&arc));
            if is_valid_nikke_catalog(&arc, now) {
                return arc;
            }
            old_disk = Some(arc);
        }

        if guard
            .last_fetch_attempt
            .is_some_and(|t| t.elapsed().as_secs() < CATALOG_RETRY_COOLDOWN_SECS)
        {
            return old_disk.unwrap_or_else(|| Arc::new(NikkeCatalogDisk::default()));
        }
        guard.last_fetch_attempt = Some(Instant::now());
    }

    let (units_val, cubes_val, favs_val) = std::thread::scope(|s| {
        let h1 = s.spawn(|| fetch_json_url(NIKKE_CATALOG_URL));
        let h2 = s.spawn(|| fetch_json_url(NIKKE_HARMONY_URL));
        let h3 = s.spawn(|| fetch_json_url(NIKKE_FAVORITE_URL));
        (
            h1.join().ok().flatten(),
            h2.join().ok().flatten(),
            h3.join().ok().flatten(),
        )
    });

    let mut disk = NikkeCatalogDisk {
        fetched_at: now,
        units: HashMap::new(),
        cubes: HashMap::new(),
        favorites: HashMap::new(),
        costumes: HashMap::new(),
    };

    if let Some(arr) = units_val.as_ref().and_then(|v| v.as_array()) {
        for item in arr {
            let code = ji64(item.get("name_code"));
            if code <= 0 {
                continue;
            }
            let name = {
                let n = jstr(item.pointer("/name_localkey/name"));
                if !n.is_empty() {
                    n
                } else {
                    jloc_str(item.get("name").or_else(|| item.get("name_localkey")))
                }
            };
            let res_id = nikke_format_resource_id(&jstr(item.get("resource_id")));
            if let Some(cos_arr) = item.get("costumes").and_then(|v| v.as_array()) {
                for cos in cos_arr {
                    let cid = ji64(cos.get("id"));
                    let cname = jloc_str(
                        cos.get("costume_name_locale")
                            .or_else(|| cos.get("name_localkey"))
                            .or_else(|| cos.get("name")),
                    );
                    if cid > 0 && !cname.is_empty() {
                        disk.costumes.insert(cid, cname);
                    }
                }
            }
            disk.units.insert(
                code,
                NikkeCatalogUnit {
                    name,
                    resource_id: res_id,
                    rarity: jstr(item.get("original_rare").or_else(|| item.get("rarity"))),
                    manufacturer: nikke_manufacturer_label(&jstr(
                        item.get("corporation").or_else(|| item.get("manufacturer")),
                    )),
                    class_name: jstr(item.get("class")),
                    element: nikke_element_label(item.get("element")),
                    weapon_type: jstr(item.get("weapon").or_else(|| item.get("shot_type"))),
                    burst: nikke_burst_label(&jstr(item.get("use_burst_skill"))),
                },
            );
        }
    }

    if let Some(arr) = cubes_val.as_ref().and_then(|v| v.as_array()) {
        for item in arr {
            let id = ji64(item.get("id"));
            let name = jstr(item.get("name"));
            if id > 0 && !name.is_empty() {
                disk.cubes.insert(id, name);
            }
        }
    }

    if let Some(arr) = favs_val.as_ref().and_then(|v| v.as_array()) {
        for item in arr {
            let id = ji64(item.get("id"));
            let name = jstr(item.get("name"));
            if id > 0 && !name.is_empty() {
                disk.favorites.insert(
                    id,
                    NikkeCatalogFav {
                        name,
                        rarity: jstr(item.get("rare")),
                        kind: jstr(item.get("type")),
                    },
                );
            }
        }
    }

    if !disk.units.is_empty() {
        if let Ok(text) = serde_json::to_string(&disk) {
            let _ = crate::http_client::atomic_write(&path, text.as_bytes());
        }
        let arc = Arc::new(disk);
        if let Ok(mut guard) = lock.write() {
            guard.catalog = Some(Arc::clone(&arc));
            guard.last_fetch_attempt = Some(Instant::now());
        }
        return arc;
    }

    if let Ok(mut guard) = lock.write() {
        guard.last_fetch_attempt = Some(Instant::now());
    }
    old_disk.unwrap_or_else(|| Arc::new(disk))
}

fn format_nikke_ol_effect(eff_id: i64, state_effects: &HashMap<String, Value>) -> Option<(String, i32)> {
    if eff_id <= 0 {
        return None;
    }
    let eff = state_effects.get(&eff_id.to_string())?;
    let fd = eff
        .get("function_details")
        .and_then(|v| v.as_array())
        .and_then(|a| a.first())?;
    let ftype = jstr(fd.get("function_type"));
    let raw_val = ji64(fd.get("function_value"));
    let lv = ji32(fd.get("level"));
    let pct = (raw_val.abs() as f64) / 100.0;
    let label = match ftype.as_str() {
        "IncElementDmg" => "Elemental DMG",
        "StatAtk" => "ATK",
        "StatDef" => "DEF",
        "StatAmmoLoad" => "Max Ammo",
        "StatCritical" => "Crit Rate",
        "StatCriticalDamage" => "Crit DMG",
        "StatChargeTime" => "Charge Speed",
        "StatChargeDamage" => "Charge DMG",
        "StatAccuracyCircle" => "Hit Rate",
        other if !other.is_empty() => other,
        _ => return None,
    };
    Some((format!("{label} +{pct:.2}%"), lv))
}

fn parse_nikke_unit_detail(
    name_code: i64,
    d: &Value,
    state_effects: &HashMap<String, Value>,
    catalog: &NikkeCatalogDisk,
) -> NikkeUnitDetailPatch {
    let equipments: Vec<NikkeEquipment> = if let Some(arr) =
        d.get("equipments").and_then(|v| v.as_array())
    {
        arr.iter()
            .enumerate()
            .map(|(idx, eq)| {
                let slot = match idx {
                    0 => "Head",
                    1 => "Torso",
                    2 => "Arm",
                    3 => "Leg",
                    _ => "Gear",
                }
                .to_string();
                let tier = ji32(eq.get("tier"));
                let is_ol = eq
                    .get("is_overload")
                    .and_then(|b| b.as_bool())
                    .unwrap_or(tier >= 10);
                let effects = eq
                    .get("options")
                    .or_else(|| eq.get("state_effects"))
                    .and_then(|v| v.as_array())
                    .map(|opts| {
                        opts.iter()
                            .filter_map(|o| {
                                let s = jstr(
                                    o.get("name")
                                        .or_else(|| o.get("desc"))
                                        .or_else(|| o.get("text")),
                                );
                                (!s.is_empty()).then_some(s)
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                NikkeEquipment {
                    slot,
                    tier,
                    level: ji32(eq.get("lv").or_else(|| eq.get("level"))),
                    is_overload: is_ol,
                    effects,
                    effect_levels: Vec::new(),
                }
            })
            .collect()
    } else {
        let mut out = Vec::new();
        for (prefix, slot_label) in [
            ("head", "Head"),
            ("torso", "Torso"),
            ("arm", "Arm"),
            ("leg", "Leg"),
        ] {
            let tid = ji64(d.get(&format!("{prefix}_equip_tid")));
            let tier = ji32(d.get(&format!("{prefix}_equip_tier")));
            let lv = ji32(d.get(&format!("{prefix}_equip_lv")));
            if tid <= 0 && tier <= 0 {
                continue;
            }
            let mut effects = Vec::new();
            let mut effect_levels = Vec::new();
            for opt_idx in 1..=3 {
                let oid = ji64(d.get(&format!("{prefix}_equip_option{opt_idx}_id")));
                if let Some((text, olv)) = format_nikke_ol_effect(oid, state_effects) {
                    effects.push(text);
                    effect_levels.push(olv);
                }
            }
            out.push(NikkeEquipment {
                slot: slot_label.to_string(),
                tier,
                level: lv,
                is_overload: tier >= 10 || !effects.is_empty(),
                effects,
                effect_levels,
            });
        }
        out
    };

    let cube_tid = ji64(d.get("harmony_cube_tid").or_else(|| d.get("cube_id")));
    let cube_name = if cube_tid > 0 {
        catalog
            .cubes
            .get(&cube_tid)
            .cloned()
            .or_else(|| nikke_cube_name(d))
    } else {
        nikke_cube_name(d)
    };
    let cube_level = jopt_i32(
        d.get("harmony_cube_lv")
            .or_else(|| d.get("cube_level"))
            .or_else(|| d.get("cube_lv"))
            .or_else(|| d.pointer("/harmony_cube/level")),
    )
    .filter(|&v| v > 0);

    let arena_combat = jopt_i64(d.get("arena_combat")).filter(|&v| v > 0);
    let arena_cube_tid = ji64(d.get("arena_harmony_cube_tid"));
    let arena_cube_name = (arena_cube_tid > 0)
        .then(|| {
            catalog
                .cubes
                .get(&arena_cube_tid)
                .cloned()
                .or_else(|| nikke_cube_name_from_id(arena_cube_tid))
        })
        .flatten();
    let arena_cube_level = jopt_i32(d.get("arena_harmony_cube_lv")).filter(|&v| v > 0);

    let fav_tid = ji64(d.get("favorite_item_tid"));
    let fav_cat = (fav_tid > 0).then(|| catalog.favorites.get(&fav_tid)).flatten();
    let favorite_item_name = fav_cat.map(|f| f.name.clone());
    let favorite_item_rarity = fav_cat.map(|f| f.rarity.clone()).filter(|s| !s.is_empty());
    let favorite_item_phase = jopt_i32(d.pointer("/favorite_item/phase")).filter(|&v| v > 0);
    let favorite_item_level = jopt_i32(
        d.get("favorite_item_lv")
            .or_else(|| d.pointer("/favorite_item/level")),
    )
    .filter(|&v| v > 0 || fav_tid > 0);

    NikkeUnitDetailPatch {
        name_code,
        bond_level: jopt_i32(d.get("attractive_lv").or_else(|| d.get("attract_lv")))
            .filter(|&v| v > 0),
        skill1_lv: jopt_i32(d.get("skill1_lv")).filter(|&v| v > 0),
        skill2_lv: jopt_i32(d.get("skill2_lv")).filter(|&v| v > 0),
        burst_lv: jopt_i32(d.get("ulti_skill_lv")).filter(|&v| v > 0),
        cube_name,
        cube_level,
        arena_combat,
        arena_cube_name,
        arena_cube_level,
        favorite_item_name,
        favorite_item_rarity,
        favorite_item_phase,
        favorite_item_level,
        equipments,
    }
}

pub fn parse_nikke_unit_detail_standalone(
    name_code: i64,
    det: &Value,
    state_effects: &HashMap<String, Value>,
) -> NikkeUnitDetailPatch {
    let catalog = load_or_fetch_nikke_catalog();
    parse_nikke_unit_detail(name_code, det, state_effects, &catalog)
}

fn format_nikke_memorial_category(raw: &str) -> String {
    match raw.trim() {
        "HandWriting" => "Handwriting".into(),
        "CallLog" => "Call Logs".into(),
        "Data" => "Data".into(),
        "OldTales" => "Old Tales".into(),
        "UnbreakableSphere" => "Unbreakable Sphere".into(),
        other => other.to_string(),
    }
}

pub fn parse_nikke_profile(
    basic: &Value,
    outpost: &Value,
    chars_arr: &[Value],
    details_map: &HashMap<i64, Value>,
    state_effects: &HashMap<String, Value>,
    nickname: String,
    game_uid: String,
    server_name: String,
    commander_level: i32,
    synchro_level: i32,
    outpost_level: i32,
    union_name: String,
    normal_campaign: String,
    hard_campaign: String,
) -> NikkeProfile {
    let catalog = load_or_fetch_nikke_catalog();
    let avatar_url = jstr(basic.get("avatar_url").or_else(|| basic.get("icon_url")));
    let union_level = jopt_i32(basic.get("union_level").or_else(|| basic.pointer("/union/level")))
        .filter(|&v| v > 0);
    let costume_count = jopt_i32(
        basic
            .get("character_costume_count")
            .or_else(|| basic.get("costume_count")),
    )
    .filter(|&v| v > 0);

    let currencies = basic.get("currencies").and_then(|cv| {
        let mut paid_gems = 0i64;
        let mut free_gems = 0i64;
        let mut credits = 0i64;
        let mut battle_data = 0i64;
        let mut core_dust = 0i64;
        let mut recruit_vouchers = 0i64;
        let mut adv_recruit_vouchers = 0i64;
        let mut silver_mileage = 0i64;
        let mut gold_mileage = 0i64;
        let mut any = false;
        let mut apply = |ty: i64, val: i64| {
            any = true;
            match ty {
                98 => paid_gems = val,
                99 => free_gems = val,
                1000 => credits = val,
                2000 => battle_data = val,
                3000 => core_dust = val,
                5100 => recruit_vouchers = val,
                5200 => adv_recruit_vouchers = val,
                11000 => silver_mileage = val,
                12000 => gold_mileage = val,
                _ => {}
            }
        };
        if let Some(arr) = cv.as_array() {
            for item in arr {
                let ty = ji64(
                    item.get("type")
                        .or_else(|| item.get("currency_type"))
                        .or_else(|| item.get("id")),
                );
                let val = ji64(
                    item.get("value")
                        .or_else(|| item.get("count"))
                        .or_else(|| item.get("amount")),
                );
                if ty > 0 {
                    apply(ty, val);
                }
            }
        } else if let Some(obj) = cv.as_object() {
            for (k, v) in obj {
                if let Ok(ty) = k.parse::<i64>() {
                    apply(ty, ji64(Some(v)));
                }
            }
        }
        any.then_some(NikkeCurrencies {
            paid_gems,
            free_gems,
            credits,
            battle_data,
            core_dust,
            recruit_vouchers,
            adv_recruit_vouchers,
            silver_mileage,
            gold_mileage,
        })
    });

    let sim_overclock = {
        let has_any = basic.get("sim_room_overclock_current_sub_season_high_score").is_some()
            || basic.get("sim_room_overclock_latest_season_high_score").is_some()
            || basic.get("sim_room_overclock_high_score_history").is_some();
        if has_any {
            let current_sub_season =
                ji32(basic.get("sim_room_overclock_current_sub_season_high_score"));
            let latest_season = ji32(basic.get("sim_room_overclock_latest_season_high_score"));
            let hist_best = match basic.get("sim_room_overclock_high_score_history") {
                Some(Value::Array(arr)) => arr
                    .iter()
                    .map(|x| {
                        ji32(
                            x.get("score")
                                .or_else(|| x.get("high_score"))
                                .or(Some(x)),
                        )
                    })
                    .max()
                    .unwrap_or(0),
                other => ji32(other),
            };
            let all_time_best = hist_best.max(current_sub_season).max(latest_season);
            Some(NikkeSimOverclock {
                current_sub_season,
                latest_season,
                all_time_best,
            })
        } else {
            None
        }
    };

    let outpost_details = {
        let infra_core_level = ji32(outpost.get("infra_core_level"));
        let synchro_slots_used = ji32(outpost.get("synchro_nonempty_slot_count"));
        let jukebox_count = ji32(outpost.get("jukebox_count"));
        let raw_ta_class = ji32(outpost.get("tactic_academy_class"));
        let raw_ta_lesson = ji32(outpost.get("tactic_academy_lesson"));
        // BlaBlaLink encodes Tactics Academy as class*1000 (e.g. 13000 -> Class 13)
        // and lesson as class*1000 + lesson (e.g. 13003 -> Lesson 3).
        let tactic_academy_class = if raw_ta_class >= 1000 {
            raw_ta_class / 1000
        } else {
            raw_ta_class
        };
        let tactic_academy_lesson = if raw_ta_lesson >= 1000 {
            raw_ta_lesson % 1000
        } else {
            raw_ta_lesson
        };
        let mut lost_relics_total = 0i32;
        let memorial_counts: Vec<NikkeMemorialCount> = outpost
            .get("memorial_counts")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|m| {
                        let cnt = ji32(m.get("count"));
                        if cnt <= 0 {
                            return None;
                        }
                        lost_relics_total += cnt;
                        Some(NikkeMemorialCount {
                            category: format_nikke_memorial_category(&jstr(m.get("category"))),
                            count: cnt,
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();
        if infra_core_level > 0
            || synchro_slots_used > 0
            || jukebox_count > 0
            || tactic_academy_class > 0
            || lost_relics_total > 0
        {
            Some(NikkeOutpostDetails {
                infra_core_level,
                synchro_slots_used,
                jukebox_count,
                tactic_academy_class,
                tactic_academy_lesson,
                lost_relics_total,
                memorial_counts,
            })
        } else {
            None
        }
    };

    let tribe = jopt_i32(
        basic
            .get("progress_tribe_tower")
            .or_else(|| basic.pointer("/tower/tribe"))
            .or_else(|| basic.pointer("/tower/tribe_tower")),
    )
    .filter(|&v| v > 0);
    let elysion = jopt_i32(
        basic
            .get("progress_elysion_tower")
            .or_else(|| basic.pointer("/tower/elysion"))
            .or_else(|| basic.pointer("/tower/manufacturer_tower/elysion")),
    )
    .filter(|&v| v > 0);
    let missilis = jopt_i32(
        basic
            .get("progress_missilis_tower")
            .or_else(|| basic.pointer("/tower/missilis"))
            .or_else(|| basic.pointer("/tower/manufacturer_tower/missilis")),
    )
    .filter(|&v| v > 0);
    let tetra = jopt_i32(
        basic
            .get("progress_tetra_tower")
            .or_else(|| basic.pointer("/tower/tetra"))
            .or_else(|| basic.pointer("/tower/manufacturer_tower/tetra")),
    )
    .filter(|&v| v > 0);
    let pilgrim = jopt_i32(
        basic
            .get("progress_pilgrim_tower")
            .or_else(|| basic.pointer("/tower/pilgrim"))
            .or_else(|| basic.pointer("/tower/manufacturer_tower/pilgrim")),
    )
    .filter(|&v| v > 0);

    let towers = if tribe.is_some()
        || elysion.is_some()
        || missilis.is_some()
        || tetra.is_some()
        || pilgrim.is_some()
    {
        Some(NikkeTowers {
            tribe,
            elysion,
            missilis,
            tetra,
            pilgrim,
        })
    } else {
        None
    };

    let recycle_room = {
        let mut g = 0i32;
        let mut a = 0i32;
        let mut d = 0i32;
        let mut s = 0i32;
        let mut m_elysion = 0i32;
        let mut m_missilis = 0i32;
        let mut m_tetra = 0i32;
        let mut m_pilgrim = 0i32;
        let mut m_abnormal = 0i32;
        if let Some(arr) = outpost
            .get("recycle_room_researches")
            .and_then(|v| v.as_array())
        {
            for item in arr {
                let tid = ji64(item.get("tid"));
                let lv = ji32(item.get("lv"));
                match tid {
                    1001 => g = lv,
                    1101 => a = lv,
                    1102 => d = lv,
                    1103 => s = lv,
                    1201 => m_elysion = lv,
                    1202 => m_missilis = lv,
                    1203 => m_tetra = lv,
                    1204 => m_pilgrim = lv,
                    1205 => m_abnormal = lv,
                    _ => {}
                }
            }
        } else if let Some(rc) = outpost
            .get("recycle_level")
            .or_else(|| outpost.get("recycling_room"))
        {
            g = ji32(rc.get("general"));
            a = ji32(rc.get("attacker"));
            d = ji32(rc.get("defender"));
            s = ji32(rc.get("supporter"));
        }
        if g > 0
            || a > 0
            || d > 0
            || s > 0
            || m_elysion > 0
            || m_missilis > 0
            || m_tetra > 0
            || m_pilgrim > 0
            || m_abnormal > 0
        {
            Some(NikkeRecycleRoom {
                general: g,
                attacker: a,
                defender: d,
                supporter: s,
                elysion: m_elysion,
                missilis: m_missilis,
                tetra: m_tetra,
                pilgrim: m_pilgrim,
                abnormal: m_abnormal,
            })
        } else {
            None
        }
    };

    let mut roster: Vec<NikkeUnit> = chars_arr
        .iter()
        .filter_map(|c| {
            let name_code = ji64(c.get("name_code"));
            let cat = catalog.units.get(&name_code);
            let name = {
                let from_api = jloc_str(c.get("name").or_else(|| c.get("name_localkey")));
                if !from_api.is_empty() {
                    from_api
                } else if let Some(cu) = cat {
                    cu.name.clone()
                } else {
                    String::new()
                }
            };
            if name.is_empty() && name_code == 0 {
                return None;
            }
            let res_id = {
                let raw = nikke_format_resource_id(&jstr(c.get("resource_id")));
                if !raw.is_empty() {
                    raw
                } else {
                    cat.map(|cu| cu.resource_id.clone()).unwrap_or_default()
                }
            };
            let (avatar_url, portrait_url) = if !res_id.is_empty() {
                (
                    crate::nikke_api::blablalink_ingame_resource_url(&format!(
                        "character/si/si_{res_id}_00_s.webp"
                    )),
                    crate::nikke_api::blablalink_ingame_resource_url(&format!(
                        "character/mi/mi_{res_id}_00_s.webp"
                    )),
                )
            } else {
                (String::new(), String::new())
            };

            let det = details_map.get(&name_code);
            let patch = det.map(|d| parse_nikke_unit_detail(name_code, d, state_effects, &catalog));

            let costume_id = {
                let cid = ji64(c.get("costume_id"));
                if cid > 0 {
                    cid
                } else {
                    det.map(|d| ji64(d.get("costume_tid").or_else(|| d.get("costume_id"))))
                        .unwrap_or(0)
                }
            };
            let equipped_costume = (costume_id > 0)
                .then(|| catalog.costumes.get(&costume_id).cloned())
                .flatten()
                .filter(|s| !s.is_empty());

            let raw_manuf = jstr(c.get("corporation").or_else(|| c.get("manufacturer")));
            let manufacturer = if !raw_manuf.is_empty() {
                nikke_manufacturer_label(&raw_manuf)
            } else {
                cat.map(|cu| cu.manufacturer.clone())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| "Ark".to_string())
            };
            let rarity = {
                let r = jstr(c.get("original_rare").or_else(|| c.get("rarity")));
                if !r.is_empty() { r } else { cat.map(|cu| cu.rarity.clone()).unwrap_or_default() }
            };
            let class_name = {
                let cl = jstr(c.get("class"));
                if !cl.is_empty() { cl } else { cat.map(|cu| cu.class_name.clone()).unwrap_or_default() }
            };
            let element = {
                let el = nikke_element_label(c.get("element").or_else(|| c.get("element_id")));
                if !el.is_empty() { el } else { cat.map(|cu| cu.element.clone()).unwrap_or_default() }
            };
            let weapon_type = {
                let wt = jstr(c.get("shot_type").or_else(|| c.get("weapon_type")));
                if !wt.is_empty() { wt } else { cat.map(|cu| cu.weapon_type.clone()).unwrap_or_default() }
            };
            let burst = {
                let b = nikke_burst_label(&jstr(
                    c.get("use_burst_skill").or_else(|| c.get("burst")),
                ));
                if !b.is_empty() { b } else { cat.map(|cu| cu.burst.clone()).unwrap_or_default() }
            };

            let (
                p_bond,
                p_skill1,
                p_skill2,
                p_burst,
                p_cube_name,
                p_cube_level,
                p_fav_name,
                p_fav_rarity,
                p_fav_phase,
                p_fav_level,
                p_equipments,
                p_arena_combat,
                p_arena_cube_name,
                p_arena_cube_level,
            ) = match patch {
                Some(p) => (
                    p.bond_level,
                    p.skill1_lv,
                    p.skill2_lv,
                    p.burst_lv,
                    p.cube_name,
                    p.cube_level,
                    p.favorite_item_name,
                    p.favorite_item_rarity,
                    p.favorite_item_phase,
                    p.favorite_item_level,
                    p.equipments,
                    p.arena_combat,
                    p.arena_cube_name,
                    p.arena_cube_level,
                ),
                None => (
                    None,
                    None,
                    None,
                    None,
                    None,
                    None,
                    None,
                    None,
                    None,
                    None,
                    Vec::new(),
                    None,
                    None,
                    None,
                ),
            };

            Some(NikkeUnit {
                name_code,
                resource_id: res_id,
                name: if name.is_empty() { format!("Nikke #{name_code}") } else { name },
                rarity,
                manufacturer,
                class_name,
                element,
                weapon_type,
                burst,
                level: ji32(c.get("lv").or_else(|| c.get("level"))),
                combat: ji64(c.get("combat")),
                limit_break: ji32(c.get("limit_break").or_else(|| c.get("grade"))),
                core_level: ji32(c.get("core").or_else(|| c.get("core_level"))),
                bond_level: p_bond
                    .or_else(|| jopt_i32(c.get("attractive_lv").or_else(|| c.get("attract_lv"))))
                    .filter(|&v| v > 0),
                skill1_lv: p_skill1
                    .or_else(|| jopt_i32(c.get("skill1_lv")))
                    .filter(|&v| v > 0),
                skill2_lv: p_skill2
                    .or_else(|| jopt_i32(c.get("skill2_lv")))
                    .filter(|&v| v > 0),
                burst_lv: p_burst
                    .or_else(|| jopt_i32(c.get("ulti_skill_lv")))
                    .filter(|&v| v > 0),
                cube_name: p_cube_name,
                cube_level: p_cube_level,
                favorite_item_name: p_fav_name,
                favorite_item_rarity: p_fav_rarity,
                favorite_item_phase: p_fav_phase,
                favorite_item_level: p_fav_level,
                equipments: p_equipments,
                avatar_url,
                portrait_url,
                detail_loaded: det.is_some(),
                equipped_costume,
                arena_combat: p_arena_combat,
                arena_cube_name: p_arena_cube_name,
                arena_cube_level: p_arena_cube_level,
            })
        })
        .collect();

    roster.sort_by(|a, b| b.combat.cmp(&a.combat).then(b.level.cmp(&a.level)));
    let nikke_count = if !roster.is_empty() {
        roster.len() as i32
    } else {
        ji32(basic.get("character_count"))
    };
    let top_squad: Vec<NikkeUnit> = roster.iter().take(5).cloned().collect();
    let top_combat: i64 = top_squad.iter().map(|u| u.combat).sum();

    let by_code: HashMap<i64, &NikkeUnit> = roster.iter().map(|u| (u.name_code, u)).collect();
    let mut pinned_pairs: Vec<(i32, i64)> = basic
        .get("profile_team")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .enumerate()
                .filter_map(|(idx, item)| {
                    let code = ji64(item.get("name_code"));
                    if code <= 0 {
                        return None;
                    }
                    let slot = jopt_i32(item.get("slot"))
                        .filter(|&s| s > 0)
                        .unwrap_or((idx + 1) as i32);
                    Some((slot, code))
                })
                .collect()
        })
        .unwrap_or_default();
    pinned_pairs.sort_by_key(|(s, _)| *s);
    let mut pinned_squad: Vec<NikkeUnit> = Vec::new();
    let mut seen_pinned: HashSet<i64> = HashSet::new();
    for (_, code) in pinned_pairs {
        if seen_pinned.insert(code) {
            if let Some(u) = by_code.get(&code) {
                pinned_squad.push((*u).clone());
            }
        }
    }
    let raw_team_cp = ji64(basic.get("team_combat"));
    let pinned_combat = if raw_team_cp > 0 {
        raw_team_cp
    } else {
        pinned_squad.iter().map(|u| u.combat).sum()
    };

    NikkeProfile {
        nickname,
        game_uid,
        server_name,
        avatar_url,
        commander_level,
        synchro_level,
        outpost_level,
        union_name,
        union_level,
        normal_campaign,
        hard_campaign,
        nikke_count,
        costume_count,
        top_combat,
        towers,
        recycle_room,
        currencies,
        sim_overclock,
        outpost_details,
        pinned_combat,
        pinned_squad,
        top_squad,
        roster,
    }
}
