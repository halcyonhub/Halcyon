use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::hash_map::RandomState;
use std::collections::{BTreeMap, HashMap};
use std::fs::{self, OpenOptions};
use std::hash::{BuildHasher, Hasher};
use std::io::{BufRead, BufReader};
#[cfg(windows)]
use std::os::windows::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::http_client::{self, atomic_write, swr_cache};
use crate::runner::now_iso_like;
use crate::setup_manager::load_paths_config_sync;

pub const KURO_GEETEST_CAPTCHA_ID: &str = "1f4565ff7acc97b1a2fc97b921743aa4";

const KURO_CLIENT_ID: &str = "7rxmydkibzzsf12om5asjnoo";
const KURO_APP_KEY: &str = "32gh5r0p35ullmxrzzwk40ly";
const KURO_PRODUCT_KEY: &str = "5c063821193f41e09f1c4fdd7567dda3";
const KURO_PROJECT_ID: &str = "G153";
const KURO_LOGIN_PRODUCT_ID: &str = "A1730";
const KURO_TOKEN_PRODUCT_ID: &str = "A1725";
const KURO_SDK_VERSION: &str = "2.6.0h";

const URL_GAME_LOGIN: &str = "https://sdkapi.kurogame-service.com/sdkcom/v2/login/emailPwd.lg";
const URL_GAME_AUTO_LOGIN: &str = "https://sdkapi.kurogame-service.com/sdkcom/v2/login/auto.lg";
const URL_GAME_TOKEN: &str = "https://sdkapi.kurogame-service.com/sdkcom/v2/auth/getToken.lg";
const URL_OAUTH_CODE: &str = "https://sdkapi.kurogame-service.com/sdkcom/v2/user/oauth/code/generate.lg";
const URL_QUERY_PLAYER_INFO: &str = "https://pc-launcher-sdk-api.kurogame.net/game/queryPlayerInfo";
const URL_QUERY_ROLE: &str = "https://pc-launcher-sdk-api.kurogame.net/game/queryRole";
const URL_GACHA_RECORD: &str = "https://gmserver-api.aki-game2.net/gacha/record/query";

const URL_PLAYER_HEAD_RE: &str =
    "https://files.wuthery.com/p/GameData/ConfigDBParsed/PlayerHeadRe.json";
const URL_ROLE_INFO: &str =
    "https://files.wuthery.com/p/GameData/ConfigDBParsed/RoleInfo.json";
const WUTHERY_CDN_BASE: &str = "https://files.wuthery.com/p";

const PROFILE_CACHE_TTL_SECS: u64 = 120;
const GEETEST_TRIGGERED_CODE: i64 = 41000;
const KURO_RETRY_CODE: i64 = 1005;

const USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

const CONVENE_BANNERS: &[(u32, &str, u32)] = &[
    (1, "Featured Resonator", 80),
    (2, "Featured Weapon", 80),
    (3, "Standard Resonator", 80),
    (4, "Standard Weapon", 80),
    (5, "Novice", 80),
    (6, "Beginner's Choice", 80),
];

/* ===========================
   PUBLIC IPC MODELS
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WuwaStatus {
    pub connected: bool,
    pub uid: Option<String>,
    pub name: Option<String>,
    pub region: Option<String>,
    pub level: Option<u32>,
    pub last_synced: Option<String>,
    pub has_convene_cache: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WuwaGeetestResult {
    pub lot_number: String,
    pub captcha_output: String,
    pub pass_token: String,
    pub gen_time: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WuwaBattlePass {
    pub level: u32,
    pub is_open: bool,
    pub exp: u32,
    pub exp_limit: u32,
    pub week_exp: u32,
    pub week_exp_limit: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WuwaBikeInfo {
    pub level: u32,
    pub exp: u32,
    pub next_exp: u32,
    pub skins_count: u32,
    pub stickers_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WuwaMusicSummary {
    pub collected_tracks: u32,
    pub total_tracks: u32,
    pub completed_albums: u32,
    pub total_albums: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WuwaProfile {
    pub connected: bool,
    pub uid: String,
    pub name: String,
    pub region: String,
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub banner_portrait_url: Option<String>,
    #[serde(default)]
    pub avatar_element_id: Option<u32>,
    pub level: u32,
    pub world_level: u32,
    pub active_days: u32,
    pub create_time: i64,
    pub character_count: u32,
    pub sonance_casket_count: u32,
    pub waveplates: u32,
    pub max_waveplates: u32,
    pub waveplates_recover_ts: i64,
    pub stored_waveplates: u32,
    pub max_stored_waveplates: u32,
    pub stored_waveplates_recover_ts: i64,
    pub activity_points: u32,
    pub max_activity_points: u32,
    pub weekly_challenge_left: u32,
    pub chests: BTreeMap<String, u32>,
    pub basic_chests: BTreeMap<String, u32>,
    pub tidal_heritages: BTreeMap<String, u32>,
    pub battle_pass: Option<WuwaBattlePass>,
    #[serde(default)]
    pub bike: Option<WuwaBikeInfo>,
    #[serde(default)]
    pub music: Option<WuwaMusicSummary>,
    pub fetched_at: String,
    pub stale: bool,
    pub error: Option<String>,
}

impl WuwaProfile {
    fn disconnected() -> Self {
        Self {
            connected: false,
            uid: String::new(),
            name: String::new(),
            region: String::new(),
            avatar_url: None,
            banner_portrait_url: None,
            avatar_element_id: None,
            level: 0,
            world_level: 0,
            active_days: 0,
            create_time: 0,
            character_count: 0,
            sonance_casket_count: 0,
            waveplates: 0,
            max_waveplates: 240,
            waveplates_recover_ts: 0,
            stored_waveplates: 0,
            max_stored_waveplates: 480,
            stored_waveplates_recover_ts: 0,
            activity_points: 0,
            max_activity_points: 100,
            weekly_challenge_left: 0,
            chests: BTreeMap::new(),
            basic_chests: BTreeMap::new(),
            tidal_heritages: BTreeMap::new(),
            battle_pass: None,
            bike: None,
            music: None,
            fetched_at: now_iso_like(),
            stale: false,
            error: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WuwaLoginResponse {
    pub ok: bool,
    pub needs_geetest: bool,
    pub captcha_id: Option<String>,
    pub message: String,
    pub status: Option<WuwaStatus>,
    pub profile: Option<WuwaProfile>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WuwaConvenePull {
    pub name: String,
    pub resource_id: i64,
    pub resource_type: String,
    pub quality: u32,
    pub time: String,
    pub pity: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WuwaConveneBanner {
    pub pool_type: u32,
    pub name: String,
    pub total_pulls: u32,
    pub pity_5: u32,
    pub pity_4: u32,
    pub hard_pity: u32,
    pub avg_pity_5: Option<f64>,
    pub five_stars: Vec<WuwaConvenePull>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub recent_pulls: Vec<WuwaConvenePull>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WuwaConveneSummary {
    pub player_id: String,
    pub server_id: String,
    pub region: String,
    pub synced_at: String,
    pub total_pulls: u32,
    pub banners: Vec<WuwaConveneBanner>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConveneUrlParams {
    pub player_id: String,
    pub record_id: String,
    pub server_id: String,
    pub lang: String,
    pub region: String,
}

#[derive(Debug, Clone)]
pub struct RawConveneRecord {
    pub name: String,
    pub resource_id: i64,
    pub resource_type: String,
    pub quality: u32,
    pub time: String,
}

/* ===========================
   PERSISTENCE & CACHES
=========================== */

/// Stored in `%APPDATA%\Halcyon\wuwa.json`. NEVER stores plaintext password.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct StoredWuwaConfig {
    #[serde(default)]
    device_id: String,
    #[serde(default)]
    auto_token: String,
    #[serde(default)]
    access_token: String,
    #[serde(default)]
    uid: String,
    #[serde(default)]
    region: String,
    #[serde(default)]
    name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    level: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    last_synced: Option<String>,
}

impl StoredWuwaConfig {
    fn is_connected(&self) -> bool {
        !self.access_token.trim().is_empty() || !self.auto_token.trim().is_empty()
    }
}

#[derive(Debug, Clone, Default)]
struct AvatarAssets {
    avatar_url: Option<String>,
    banner_portrait_url: Option<String>,
    element_id: Option<u32>,
}

struct WuwaAvatarCatalog {
    /// PlayerHeadRe.Id -> (direct icon url, RoleSkinId)
    heads: HashMap<i64, (Option<String>, i64)>,
    /// RoleInfo.Id -> AvatarAssets
    roles_by_id: HashMap<i64, AvatarAssets>,
    /// RoleInfo.SkinId -> AvatarAssets
    roles_by_skin: HashMap<i64, AvatarAssets>,
}

static PROFILE_MEM_CACHE: OnceLock<Mutex<Option<(Instant, WuwaProfile)>>> = OnceLock::new();
static PENDING_DEVICE_ID: OnceLock<Mutex<Option<String>>> = OnceLock::new();
static AVATAR_CATALOG: OnceLock<Mutex<Option<WuwaAvatarCatalog>>> = OnceLock::new();
static UUID_COUNTER: AtomicU64 = AtomicU64::new(1);

fn halcyon_dir() -> PathBuf {
    let base = std::env::var("APPDATA").unwrap_or_else(|_| r"C:\Automation".to_string());
    PathBuf::from(base).join("Halcyon")
}

fn config_path() -> PathBuf {
    halcyon_dir().join("wuwa.json")
}

fn profile_cache_path() -> PathBuf {
    halcyon_dir().join("wuwa_profile.json")
}

fn convene_cache_path() -> PathBuf {
    halcyon_dir().join("wuwa_convene.json")
}

/// Load the Kuro session with `auto_token`/`access_token` decrypted. Legacy plaintext
/// tokens are re-saved sealed; tokens this Windows user cannot decrypt are blanked
/// (the account then reads as disconnected).
fn load_stored_config() -> StoredWuwaConfig {
    let Some(mut cfg) = fs::read_to_string(config_path())
        .ok()
        .and_then(|s| serde_json::from_str::<StoredWuwaConfig>(&s).ok())
    else {
        return StoredWuwaConfig::default();
    };
    let mut migrate = false;
    for (label, field) in [
        ("auto token", &mut cfg.auto_token),
        ("access token", &mut cfg.access_token),
    ] {
        match crate::security::unseal_secret(field) {
            Ok(m) => migrate |= m,
            Err(e) => eprintln!("[Wuthering Waves] Saved {label}: {e}"),
        }
    }
    if migrate {
        if let Err(e) = save_stored_config(&cfg) {
            eprintln!("[Wuthering Waves] Could not migrate saved tokens to encrypted storage: {e}");
        }
    }
    cfg
}

/// Persist the Kuro session with both tokens sealed via DPAPI.
fn save_stored_config(cfg: &StoredWuwaConfig) -> Result<(), String> {
    let mut sealed = cfg.clone();
    sealed.auto_token = crate::security::seal_secret(&cfg.auto_token)?;
    sealed.access_token = crate::security::seal_secret(&cfg.access_token)?;
    let text = serde_json::to_string_pretty(&sealed)
        .map_err(|e| format!("Failed to serialize Wuthering Waves config: {e}"))?;
    atomic_write(&config_path(), text.as_bytes())
        .map_err(|e| format!("Failed to write Wuthering Waves config: {e}"))
}

/* ---------- Disk SWR snapshot (public profile data only; tokens live in wuwa.json) ---------- */

const PROFILE_SWR: &str = "wuwa_profile";
/// A boot snapshot older than this is not shown; the network answers instead.
const PROFILE_SWR_FRESH_SECS: u64 = 15 * 60;
static PROFILE_BOOT_GATE: swr_cache::BootGate = swr_cache::BootGate::new();

/// The last good profile for `uid`: at most `max_age_secs` old, or any age when `None`.
fn profile_snapshot_in(dir: &Path, uid: &str, max_age_secs: Option<u64>) -> Option<WuwaProfile> {
    let uid = uid.trim();
    if uid.is_empty() {
        return None;
    }
    let entry = swr_cache::read_in::<WuwaProfile>(
        dir,
        PROFILE_SWR,
        &swr_cache::account_key(&[uid]),
        max_age_secs,
    )?;
    (entry.data.connected && entry.data.uid.trim() == uid).then_some(entry.data)
}

fn remember_profile_in(dir: &Path, profile: &WuwaProfile) -> Result<(), String> {
    swr_cache::write_in(
        dir,
        PROFILE_SWR,
        &swr_cache::account_key(&[profile.uid.trim()]),
        profile,
    )
}

/// Last good profile for the error fallback: the keyed snapshot, then the pre-SWR
/// `wuwa_profile.json` an older build may have left behind.
fn load_profile_disk_cache(uid: &str) -> Option<WuwaProfile> {
    profile_snapshot_in(&swr_cache::default_dir(), uid, None).or_else(|| {
        fs::read_to_string(profile_cache_path())
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
    })
}

fn save_profile_cache(profile: &WuwaProfile) {
    // Live data now exists in this process: never paint an older disk snapshot after it.
    let _ = PROFILE_BOOT_GATE.take();
    if let Ok(mut guard) = PROFILE_MEM_CACHE
        .get_or_init(|| Mutex::new(None))
        .lock()
    {
        *guard = Some((Instant::now(), profile.clone()));
    }
    if remember_profile_in(&swr_cache::default_dir(), profile).is_ok() {
        // Superseded by the keyed snapshot.
        let _ = fs::remove_file(profile_cache_path());
    }
}

fn clear_profile_cache() {
    if let Ok(mut guard) = PROFILE_MEM_CACHE
        .get_or_init(|| Mutex::new(None))
        .lock()
    {
        *guard = None;
    }
    swr_cache::remove(PROFILE_SWR);
    let p = profile_cache_path();
    if p.exists() {
        let _ = fs::remove_file(p);
    }
}

fn get_fresh_mem_profile() -> Option<WuwaProfile> {
    let guard = PROFILE_MEM_CACHE
        .get_or_init(|| Mutex::new(None))
        .lock()
        .ok()?;
    let (ts, profile) = guard.as_ref()?;
    if ts.elapsed() < Duration::from_secs(PROFILE_CACHE_TTL_SECS) {
        Some(profile.clone())
    } else {
        None
    }
}

fn save_convene_cache(summary: &WuwaConveneSummary) -> Result<(), String> {
    let text = serde_json::to_string_pretty(summary)
        .map_err(|e| format!("Failed to serialize Convene cache: {e}"))?;
    atomic_write(&convene_cache_path(), text.as_bytes())
        .map_err(|e| format!("Failed to write Convene cache: {e}"))
}

fn has_convene_cache_file() -> bool {
    convene_cache_path().is_file()
}

fn resolve_or_create_device_id(stored: &StoredWuwaConfig) -> String {
    if !stored.device_id.trim().is_empty() {
        return stored.device_id.trim().to_string();
    }
    let lock = PENDING_DEVICE_ID.get_or_init(|| Mutex::new(None));
    if let Ok(mut guard) = lock.lock() {
        if let Some(ref existing) = *guard {
            return existing.clone();
        }
        let fresh = generate_uuid_v4_uppercase();
        *guard = Some(fresh.clone());
        return fresh;
    }
    generate_uuid_v4_uppercase()
}

/* ===========================
   CRYPTO & SIGNING (KURO SDK)
=========================== */

/// Encode plaintext password for Kuro Global SDK (`emailPwd.lg`):
/// base64-encode UTF-8 bytes, then swap `(i, i+2)` for `start=0` and `start=1` in steps of 4,
/// stopping when `i + 6 >= len`.
pub fn encode_password(password: &str) -> String {
    if password.is_empty() {
        return String::new();
    }
    let mut bytes = STANDARD.encode(password.as_bytes()).into_bytes();
    shuffle_kuro_bytes(&mut bytes, 0);
    shuffle_kuro_bytes(&mut bytes, 1);
    String::from_utf8(bytes).unwrap_or_default()
}

fn shuffle_kuro_bytes(data: &mut [u8], start: usize) {
    let len = data.len();
    let mut i = start;
    while i < len {
        if i + 2 < len {
            data.swap(i, i + 2);
        }
        if i + 6 >= len {
            break;
        }
        i += 4;
    }
}

/// Compute Kuro SDK `sign` parameter:
/// sort keys alphabetically excluding `"sign"` and `"market"`, concatenate `"{k}={v}&"`,
/// append `app_key`, compute lowercase hex MD5, then swap byte indices `(1,13)`, `(5,17)`, `(7,23)`.
pub fn encode_md5_parameter(fields: &BTreeMap<String, String>, app_key: &str) -> String {
    let mut builder = String::new();
    for (k, v) in fields {
        if k == "sign" || k == "market" {
            continue;
        }
        builder.push_str(k);
        builder.push('=');
        builder.push_str(v);
        builder.push('&');
    }
    builder.push_str(app_key);

    let mut hex = format!("{:x}", md5::compute(builder.as_bytes())).into_bytes();
    if hex.len() >= 24 {
        hex.swap(1, 13);
        hex.swap(5, 17);
        hex.swap(7, 23);
    }
    String::from_utf8(hex).unwrap_or_default()
}

#[cfg(windows)]
fn fill_random_bytes(buf: &mut [u8; 16]) -> bool {
    #[link(name = "advapi32")]
    unsafe extern "system" {
        #[link_name = "SystemFunction036"]
        fn rtl_gen_random(random_buffer: *mut u8, random_buffer_length: u32) -> u8;
    }
    unsafe { rtl_gen_random(buf.as_mut_ptr(), buf.len() as u32) != 0 }
}

#[cfg(not(windows))]
fn fill_random_bytes(_buf: &mut [u8; 16]) -> bool {
    false
}

fn generate_uuid_v4_uppercase() -> String {
    let mut bytes = [0u8; 16];
    if !fill_random_bytes(&mut bytes) {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let seq = UUID_COUNTER.fetch_add(1, Ordering::Relaxed);
        let mut h1 = RandomState::new().build_hasher();
        h1.write_u128(now);
        h1.write_u64(seq);
        h1.write_u32(std::process::id());
        let a = h1.finish();
        let mut h2 = RandomState::new().build_hasher();
        h2.write_u64(a);
        h2.write_u64(seq.wrapping_mul(0x9E37_79B9_7F4A_7C15));
        let b = h2.finish();
        bytes[..8].copy_from_slice(&a.to_le_bytes());
        bytes[8..].copy_from_slice(&b.to_le_bytes());
    }
    // RFC 4122 version 4 & variant 1
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;

    format!(
        "{:02X}{:02X}{:02X}{:02X}-{:02X}{:02X}-{:02X}{:02X}-{:02X}{:02X}-{:02X}{:02X}{:02X}{:02X}{:02X}{:02X}",
        bytes[0],
        bytes[1],
        bytes[2],
        bytes[3],
        bytes[4],
        bytes[5],
        bytes[6],
        bytes[7],
        bytes[8],
        bytes[9],
        bytes[10],
        bytes[11],
        bytes[12],
        bytes[13],
        bytes[14],
        bytes[15],
    )
}

/* ===========================
   HTTP & ENCODING HELPERS
=========================== */

fn encode_form_component(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            b' ' => out.push('+'),
            other => {
                out.push('%');
                let hi = other >> 4;
                let lo = other & 0x0f;
                out.push(hex_upper(hi));
                out.push(hex_upper(lo));
            }
        }
    }
    out
}

fn hex_upper(nibble: u8) -> char {
    match nibble {
        0..=9 => (b'0' + nibble) as char,
        10..=15 => (b'A' + (nibble - 10)) as char,
        _ => '0',
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (from_hex(bytes[i + 1]), from_hex(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        } else if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn from_hex(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn encode_form_body(fields: &BTreeMap<String, String>) -> String {
    let mut out = String::new();
    for (idx, (k, v)) in fields.iter().enumerate() {
        if idx > 0 {
            out.push('&');
        }
        out.push_str(&encode_form_component(k));
        out.push('=');
        out.push_str(&encode_form_component(v));
    }
    out
}

fn post_kuro_form(url: &str, fields: &BTreeMap<String, String>) -> Result<Value, String> {
    let body = encode_form_body(fields);
    let resp = http_client::post_bytes(
        url,
        &[
            ("Accept", "application/json, text/plain, */*"),
            ("User-Agent", USER_AGENT),
        ],
        "application/x-www-form-urlencoded",
        body.as_bytes(),
        18,
    )
    .map_err(|e| format!("Kuro SDK network error: {e}"))?;

    if !resp.is_success() {
        return Err(format!("Kuro SDK returned HTTP {}.", resp.status));
    }
    let text = resp.text_lossy();
    serde_json::from_str::<Value>(&text)
        .map_err(|e| format!("Invalid JSON response from Kuro SDK: {e}"))
}

fn post_kuro_json(url: &str, payload: &Value) -> Result<Value, String> {
    let body = serde_json::to_string(payload)
        .map_err(|e| format!("Failed to serialize Kuro request: {e}"))?;
    let resp = http_client::post_json(
        url,
        &[
            ("Accept", "application/json, text/plain, */*"),
            ("User-Agent", USER_AGENT),
        ],
        &body,
        18,
    )
    .map_err(|e| format!("Kuro API network error: {e}"))?;

    if !resp.is_success() {
        return Err(format!("Kuro API returned HTTP {}.", resp.status));
    }
    let text = resp.text_lossy();
    serde_json::from_str::<Value>(&text)
        .map_err(|e| format!("Invalid JSON response from Kuro API: {e}"))
}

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

fn json_u32(val: Option<&Value>) -> u32 {
    json_i64(val).max(0) as u32
}

fn json_bool(val: Option<&Value>) -> bool {
    match val {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_i64().unwrap_or(0) != 0,
        Some(Value::String(s)) => matches!(s.trim().to_ascii_lowercase().as_str(), "true" | "1"),
        _ => false,
    }
}

fn parse_timestamp_secs(val: Option<&Value>) -> i64 {
    let raw = json_i64(val);
    if raw > 100_000_000_000 {
        raw / 1000
    } else {
        raw.max(0)
    }
}

fn parse_u32_map(val: Option<&Value>) -> BTreeMap<String, u32> {
    let mut out = BTreeMap::new();
    if let Some(Value::Object(map)) = val {
        for (k, v) in map {
            out.insert(k.clone(), json_u32(Some(v)));
        }
    }
    out
}

fn kuro_sdk_error_code(rsp: &Value) -> Option<i64> {
    let v = rsp.get("codes").or_else(|| rsp.get("code"))?;
    if v.is_null() {
        return None;
    }
    let code = json_i64(Some(v));
    if code == 0 {
        None
    } else {
        Some(code)
    }
}

fn kuro_error_message(rsp: &Value, fallback_code: i64) -> String {
    let raw = json_str(rsp.get("msg").or_else(|| rsp.get("message")));
    if !raw.is_empty() {
        return match raw.as_str() {
            "系统异常" => "Kuro server returned a temporary system error.".to_string(),
            "请求游戏获取日志异常!" => {
                "Convene URL expired — open Convene History in Wuthering Waves and try again."
                    .to_string()
            }
            _ => raw,
        };
    }
    format!("Kuro API error (code {fallback_code}).")
}

/* ===========================
   AVATAR RESOLUTION (WUTHERY)
=========================== */

fn ue_asset_path_to_cdn_url(asset: &str) -> Option<String> {
    let trimmed = asset.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return Some(trimmed.to_string());
    }
    let path = trimmed.trim_start_matches('/');
    // UE asset path format: GameData/.../T_IconName.T_IconName -> GameData/.../T_IconName.png
    let normalized = if let Some(slash_idx) = path.rfind('/') {
        let dir = &path[..=slash_idx];
        let file = &path[slash_idx + 1..];
        let stem = if let Some(dot_idx) = file.find('.') {
            &file[..dot_idx]
        } else {
            file
        };
        if stem.is_empty() {
            return None;
        }
        format!("{dir}{stem}.png")
    } else {
        let stem = path.split('.').next().unwrap_or(path);
        if stem.is_empty() {
            return None;
        }
        format!("{stem}.png")
    };
    Some(format!("{WUTHERY_CDN_BASE}/{normalized}"))
}

fn lookup_avatar_assets(cat: &WuwaAvatarCatalog, head_photo_id: i64) -> AvatarAssets {
    let mut direct_icon: Option<String> = None;
    let mut role_skin_id: i64 = 0;

    if let Some((icon, skin_id)) = cat.heads.get(&head_photo_id) {
        direct_icon = icon.clone();
        role_skin_id = *skin_id;
    }

    let role_assets = (role_skin_id > 0)
        .then(|| cat.roles_by_skin.get(&role_skin_id))
        .flatten()
        .or_else(|| cat.roles_by_id.get(&head_photo_id))
        .or_else(|| {
            // PlayerHeadRe IDs for Resonators follow 8200xxxx / 8201xxxx where xxxx is RoleInfo.Id
            let derived_role_id = head_photo_id % 10_000;
            (derived_role_id > 0)
                .then(|| cat.roles_by_id.get(&derived_role_id))
                .flatten()
        })
        .cloned()
        .unwrap_or_default();

    AvatarAssets {
        avatar_url: direct_icon.or(role_assets.avatar_url),
        banner_portrait_url: role_assets.banner_portrait_url,
        element_id: role_assets.element_id,
    }
}

fn fetch_json_array(url: &str) -> Option<Vec<Value>> {
    let resp = http_client::get(
        url,
        &[
            ("Accept", "application/json"),
            ("User-Agent", USER_AGENT),
        ],
        8,
    )
    .ok()?;
    if !resp.is_success() {
        return None;
    }
    serde_json::from_slice::<Vec<Value>>(&resp.body).ok()
}

fn resolve_avatar_assets(head_photo_id: i64) -> AvatarAssets {
    if head_photo_id <= 0 {
        return AvatarAssets::default();
    }
    let lock = AVATAR_CATALOG.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = lock.lock() {
        if let Some(ref cat) = *guard {
            return lookup_avatar_assets(cat, head_photo_id);
        }
    }

    // Fetch PlayerHeadRe.json and RoleInfo.json in parallel (once per process lifetime)
    let (heads_json, roles_json) = std::thread::scope(|s| {
        let h1 = s.spawn(|| fetch_json_array(URL_PLAYER_HEAD_RE));
        let h2 = s.spawn(|| fetch_json_array(URL_ROLE_INFO));
        (h1.join().ok().flatten(), h2.join().ok().flatten())
    });

    if heads_json.is_none() && roles_json.is_none() {
        return AvatarAssets::default();
    }

    let mut heads = HashMap::new();
    if let Some(items) = heads_json {
        heads.reserve(items.len());
        for item in &items {
            let id = json_i64(item.get("Id"));
            if id <= 0 {
                continue;
            }
            let skin_id = json_i64(item.get("RoleSkinId"));
            let icon_raw = [
                "RoleHeadIconLarge",
                "RoleHeadIconCircle",
                "Icon",
                "IconMiddle",
                "IconSmall",
                "RoleHeadIcon",
            ]
            .iter()
            .map(|k| json_str(item.get(*k)))
            .find(|s| !s.is_empty());
            let icon_url = icon_raw.and_then(|raw| ue_asset_path_to_cdn_url(&raw));
            heads.insert(id, (icon_url, skin_id));
        }
    }

    let mut roles_by_id = HashMap::new();
    let mut roles_by_skin = HashMap::new();
    if let Some(items) = roles_json {
        roles_by_id.reserve(items.len());
        roles_by_skin.reserve(items.len());
        for item in &items {
            let id = json_i64(item.get("Id"));
            if id <= 0 {
                continue;
            }
            let skin_id = json_i64(item.get("SkinId"));
            let avatar_raw = [
                "RoleHeadIconLarge",
                "RoleHeadIconCircle",
                "RoleHeadIconBig",
                "Card",
                "RoleHeadIcon",
            ]
            .iter()
            .map(|k| json_str(item.get(*k)))
            .find(|s| !s.is_empty());
            let banner_raw = ["FormationRoleCard"]
                .iter()
                .map(|k| json_str(item.get(*k)))
                .find(|s| !s.is_empty());
            let el = json_u32(item.get("ElementId"));
            let assets = AvatarAssets {
                avatar_url: avatar_raw.and_then(|raw| ue_asset_path_to_cdn_url(&raw)),
                banner_portrait_url: banner_raw.and_then(|raw| ue_asset_path_to_cdn_url(&raw)),
                element_id: (el > 0).then_some(el),
            };
            if skin_id > 0 {
                roles_by_skin.insert(skin_id, assets.clone());
            }
            roles_by_id.insert(id, assets);
        }
    }

    let catalog = WuwaAvatarCatalog {
        heads,
        roles_by_id,
        roles_by_skin,
    };
    let found = lookup_avatar_assets(&catalog, head_photo_id);
    if let Ok(mut guard) = lock.lock() {
        *guard = Some(catalog);
    }
    found
}

/* ===========================
   KURO GLOBAL SDK FLOWS
=========================== */

fn kuro_get_game_token(code: &str, device_id: &str) -> Result<String, String> {
    let mut fields = BTreeMap::new();
    fields.insert("client_id".to_string(), KURO_CLIENT_ID.to_string());
    fields.insert("deviceNum".to_string(), device_id.to_string());
    fields.insert("client_secret".to_string(), KURO_APP_KEY.to_string());
    fields.insert("code".to_string(), code.to_string());
    fields.insert("productId".to_string(), KURO_TOKEN_PRODUCT_ID.to_string());
    fields.insert("projectId".to_string(), KURO_PROJECT_ID.to_string());
    fields.insert("redirect_uri".to_string(), "1".to_string());
    fields.insert("grant_type".to_string(), "authorization_code".to_string());
    let sign = encode_md5_parameter(&fields, KURO_APP_KEY);
    fields.insert("sign".to_string(), sign);

    let rsp = post_kuro_form(URL_GAME_TOKEN, &fields)?;
    if let Some(code) = kuro_sdk_error_code(&rsp) {
        return Err(kuro_error_message(&rsp, code));
    }
    let access_token = json_str(rsp.get("access_token"));
    if access_token.is_empty() {
        return Err("Kuro token exchange did not return an access_token.".to_string());
    }
    Ok(access_token)
}

fn kuro_auto_login(auto_token: &str, device_id: &str) -> Result<(String, String), String> {
    let mut fields = BTreeMap::new();
    fields.insert("token".to_string(), auto_token.to_string());
    fields.insert("client_id".to_string(), KURO_CLIENT_ID.to_string());
    fields.insert("deviceNum".to_string(), device_id.to_string());
    fields.insert("sdkVersion".to_string(), KURO_SDK_VERSION.to_string());
    fields.insert("productId".to_string(), KURO_LOGIN_PRODUCT_ID.to_string());
    fields.insert("projectId".to_string(), KURO_PROJECT_ID.to_string());
    fields.insert("redirect_uri".to_string(), "1".to_string());
    fields.insert("response_type".to_string(), "code".to_string());
    fields.insert("channelId".to_string(), "171".to_string());
    let sign = encode_md5_parameter(&fields, KURO_APP_KEY);
    fields.insert("sign".to_string(), sign);

    let rsp = post_kuro_form(URL_GAME_AUTO_LOGIN, &fields)?;
    if let Some(code) = kuro_sdk_error_code(&rsp) {
        return Err(kuro_error_message(&rsp, code));
    }
    let code = json_str(rsp.get("code"));
    let next_auto = {
        let a = json_str(rsp.get("auto_token"));
        if !a.is_empty() {
            a
        } else {
            let t = json_str(rsp.get("token"));
            if !t.is_empty() {
                t
            } else {
                auto_token.to_string()
            }
        }
    };
    if code.is_empty() {
        return Err("Kuro auto-login expired. Please sign in again.".to_string());
    }
    Ok((code, next_auto))
}

fn kuro_generate_oauth_code(access_token: &str, device_id: &str) -> Result<String, String> {
    let mut fields = BTreeMap::new();
    fields.insert("client_id".to_string(), KURO_CLIENT_ID.to_string());
    fields.insert("deviceNum".to_string(), device_id.to_string());
    fields.insert("client_secret".to_string(), KURO_APP_KEY.to_string());
    fields.insert("access_token".to_string(), access_token.to_string());
    fields.insert("productId".to_string(), KURO_TOKEN_PRODUCT_ID.to_string());
    fields.insert("projectId".to_string(), KURO_PROJECT_ID.to_string());
    fields.insert("redirect_uri".to_string(), "1".to_string());
    fields.insert("scope".to_string(), "launcher".to_string());

    let rsp = post_kuro_form(URL_OAUTH_CODE, &fields)?;
    if let Some(code) = kuro_sdk_error_code(&rsp) {
        return Err(kuro_error_message(&rsp, code));
    }
    let oauth_code = json_str(rsp.get("oauthCode"));
    if oauth_code.is_empty() {
        return Err("Kuro OAuth exchange did not return an oauthCode.".to_string());
    }
    Ok(oauth_code)
}

#[derive(Debug, Clone)]
struct LauncherPlayerInfo {
    region: String,
    uid: String,
    name: String,
    level: u32,
    head_photo: i64,
}

fn parse_embedded_json(val: &Value) -> Option<Value> {
    match val {
        Value::String(s) => serde_json::from_str::<Value>(s).ok(),
        Value::Object(_) => Some(val.clone()),
        _ => None,
    }
}

fn kuro_query_player_info(oauth_code: &str) -> Result<Vec<LauncherPlayerInfo>, String> {
    let payload = json!({ "oauthCode": oauth_code });
    let mut last_err = String::new();

    for attempt in 0..4 {
        let rsp = post_kuro_json(URL_QUERY_PLAYER_INFO, &payload)?;
        let code = json_i64(rsp.get("code"));
        if code == KURO_RETRY_CODE && attempt < 3 {
            std::thread::sleep(Duration::from_millis(250));
            continue;
        }
        if code != 0 {
            last_err = kuro_error_message(&rsp, code);
            return Err(last_err);
        }
        let Some(data_map) = rsp.get("data").and_then(|d| d.as_object()) else {
            return Err("No Wuthering Waves character found on this Kuro account.".to_string());
        };
        let mut roles = Vec::new();
        for (region, raw_val) in data_map {
            let Some(obj) = parse_embedded_json(raw_val) else {
                continue;
            };
            let uid = json_str(obj.get("roleId"));
            if uid.is_empty() {
                continue;
            }
            roles.push(LauncherPlayerInfo {
                region: region.clone(),
                uid,
                name: json_str(obj.get("roleName")),
                level: json_u32(obj.get("level")),
                head_photo: json_i64(obj.get("headPhoto")),
            });
        }
        if roles.is_empty() {
            return Err("No Wuthering Waves character found on this Kuro account.".to_string());
        }
        return Ok(roles);
    }

    Err(if last_err.is_empty() {
        "Failed to query Kuro player info after retries.".to_string()
    } else {
        last_err
    })
}

fn normalize_region_alias(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "na" | "us" | "america" | "americas" => "america".to_string(),
        "eu" | "europe" => "europe".to_string(),
        "asia" => "asia".to_string(),
        "sea" | "southeast asia" => "sea".to_string(),
        "hmt" | "hk" | "tw" | "mo" | "hk/mo/tw" => "hmt".to_string(),
        other => other.to_string(),
    }
}

fn select_player_role<'a>(
    roles: &'a [LauncherPlayerInfo],
    preferred_region: Option<&str>,
) -> &'a LauncherPlayerInfo {
    if let Some(pref) = preferred_region.map(str::trim).filter(|s| !s.is_empty()) {
        let target = normalize_region_alias(pref);
        if let Some(found) = roles
            .iter()
            .find(|r| normalize_region_alias(&r.region) == target)
        {
            return found;
        }
    }
    roles
        .iter()
        .max_by_key(|r| r.level)
        .unwrap_or(&roles[0])
}

fn kuro_query_role(oauth_code: &str, player_id: &str, region: &str) -> Result<Value, String> {
    let player_id_val: Value = player_id
        .trim()
        .parse::<i64>()
        .map(Value::from)
        .unwrap_or_else(|_| Value::String(player_id.trim().to_string()));
    let payload = json!({
        "oauthCode": oauth_code,
        "playerId": player_id_val,
        "region": region,
    });

    for attempt in 0..4 {
        let rsp = post_kuro_json(URL_QUERY_ROLE, &payload)?;
        let code = json_i64(rsp.get("code"));
        if code == KURO_RETRY_CODE && attempt < 3 {
            std::thread::sleep(Duration::from_millis(250));
            continue;
        }
        if code != 0 {
            return Err(kuro_error_message(&rsp, code));
        }
        let Some(data_map) = rsp.get("data").and_then(|d| d.as_object()) else {
            return Err("Kuro role query returned empty data.".to_string());
        };
        let raw_role = data_map
            .get(region)
            .or_else(|| data_map.values().next())
            .ok_or_else(|| format!("Kuro role data missing for region {region}."))?;
        return parse_embedded_json(raw_role)
            .ok_or_else(|| "Failed to parse Kuro role JSON payload.".to_string());
    }

    Err("Failed to query Kuro role info after retries.".to_string())
}

fn build_profile_from_kuro(player: &LauncherPlayerInfo, role_json: &Value) -> WuwaProfile {
    let base = role_json.get("Base").unwrap_or(&Value::Null);
    let bp_raw = role_json.get("BattlePass").filter(|v| v.is_object());

    let uid = {
        let s = json_str(base.get("Id"));
        if !s.is_empty() && s != "0" {
            s
        } else {
            player.uid.clone()
        }
    };
    let name = {
        let s = json_str(base.get("Name"));
        if !s.is_empty() {
            s
        } else {
            player.name.clone()
        }
    };
    let level = {
        let lv = json_u32(base.get("Level"));
        if lv > 0 {
            lv
        } else {
            player.level
        }
    };
    let max_waveplates = {
        let m = json_u32(base.get("MaxEnergy"));
        if m > 0 { m } else { 240 }
    };
    let max_stored_waveplates = {
        let m = json_u32(base.get("MaxStoreEnergy"));
        if m > 0 { m } else { 480 }
    };
    let max_activity_points = {
        let m = json_u32(base.get("LivenessMaxCount"));
        if m > 0 { m } else { 100 }
    };

    let battle_pass = bp_raw.map(|bp| WuwaBattlePass {
        level: json_u32(bp.get("Level")),
        is_open: json_bool(bp.get("IsOpen")),
        exp: json_u32(bp.get("Exp")),
        exp_limit: json_u32(bp.get("ExpLimit")),
        week_exp: json_u32(bp.get("WeekExp")),
        week_exp_limit: json_u32(bp.get("WeekMaxExp")),
    });

    let bike = role_json.get("MotorData").and_then(|m| {
        let level = json_u32(m.get("Level"));
        let exp = json_u32(m.get("Exp"));
        let next_exp = json_u32(m.get("NextExp"));
        let skins_count = m
            .get("Skins")
            .and_then(|v| v.as_array())
            .map(|a| a.len() as u32)
            .unwrap_or(0);
        let stickers_count = m
            .get("Stickers")
            .and_then(|v| v.as_array())
            .map(|a| a.len() as u32)
            .unwrap_or(0);
        if level == 0 && skins_count == 0 && stickers_count == 0 {
            None
        } else {
            Some(WuwaBikeInfo {
                level,
                exp,
                next_exp,
                skins_count,
                stickers_count,
            })
        }
    });

    let music = role_json
        .get("MusicData")
        .and_then(|m| m.get("Albums"))
        .and_then(|v| v.as_array())
        .and_then(|albums| {
            if albums.is_empty() {
                return None;
            }
            let mut collected_tracks = 0u32;
            let mut total_tracks = 0u32;
            let mut completed_albums = 0u32;
            for album in albums {
                let c = json_u32(album.get("Count"));
                let t = json_u32(album.get("TotalCount"));
                collected_tracks = collected_tracks.saturating_add(c);
                total_tracks = total_tracks.saturating_add(t);
                if t > 0 && c >= t {
                    completed_albums += 1;
                }
            }
            Some(WuwaMusicSummary {
                collected_tracks,
                total_tracks,
                completed_albums,
                total_albums: albums.len() as u32,
            })
        });

    let avatar_assets = resolve_avatar_assets(player.head_photo);

    WuwaProfile {
        connected: true,
        uid,
        name,
        region: player.region.clone(),
        avatar_url: avatar_assets.avatar_url,
        banner_portrait_url: avatar_assets.banner_portrait_url,
        avatar_element_id: avatar_assets.element_id,
        level,
        world_level: json_u32(base.get("WorldLevel")),
        active_days: json_u32(base.get("ActiveDays")),
        create_time: parse_timestamp_secs(
            base.get("CreatTime").or_else(|| base.get("CreateTime")),
        ),
        character_count: json_u32(base.get("RoleNum")),
        sonance_casket_count: json_u32(base.get("SoundBox")),
        waveplates: json_u32(base.get("Energy")),
        max_waveplates,
        waveplates_recover_ts: parse_timestamp_secs(base.get("EnergyRecoverTime")),
        stored_waveplates: json_u32(base.get("StoreEnergy")),
        max_stored_waveplates,
        stored_waveplates_recover_ts: parse_timestamp_secs(base.get("StoreEnergyRecoverTime")),
        activity_points: json_u32(base.get("Liveness")),
        max_activity_points,
        weekly_challenge_left: json_u32(base.get("WeeklyInstCount")),
        chests: parse_u32_map(base.get("Boxes")),
        basic_chests: parse_u32_map(base.get("BasicBoxes")),
        tidal_heritages: parse_u32_map(base.get("PhantomBoxes")),
        battle_pass,
        bike,
        music,
        fetched_at: now_iso_like(),
        stale: false,
        error: None,
    }
}

fn fetch_profile_with_oauth(
    oauth_code: &str,
    preferred_region: Option<&str>,
) -> Result<WuwaProfile, String> {
    let roles = kuro_query_player_info(oauth_code)?;
    let selected = select_player_role(&roles, preferred_region);
    let role_json = kuro_query_role(oauth_code, &selected.uid, &selected.region)?;
    Ok(build_profile_from_kuro(selected, &role_json))
}

fn refresh_tokens_and_fetch_profile(cfg: &mut StoredWuwaConfig) -> Result<WuwaProfile, String> {
    if cfg.auto_token.trim().is_empty() {
        return Err("Kuro session expired. Please sign in again.".to_string());
    }
    let device_id = resolve_or_create_device_id(cfg);
    let (code, next_auto) = kuro_auto_login(&cfg.auto_token, &device_id)?;
    let next_access = kuro_get_game_token(&code, &device_id)?;
    let oauth_code = kuro_generate_oauth_code(&next_access, &device_id)?;

    cfg.device_id = device_id;
    cfg.auto_token = next_auto;
    cfg.access_token = next_access;

    let preferred = if cfg.region.trim().is_empty() {
        None
    } else {
        Some(cfg.region.as_str())
    };
    fetch_profile_with_oauth(&oauth_code, preferred)
}

fn status_from_stored(cfg: &StoredWuwaConfig) -> WuwaStatus {
    let has_convene_cache = has_convene_cache_file();
    if !cfg.is_connected() {
        return WuwaStatus {
            connected: false,
            uid: None,
            name: None,
            region: None,
            level: None,
            last_synced: None,
            has_convene_cache,
        };
    }
    WuwaStatus {
        connected: true,
        uid: (!cfg.uid.is_empty()).then(|| cfg.uid.clone()),
        name: (!cfg.name.is_empty()).then(|| cfg.name.clone()),
        region: (!cfg.region.is_empty()).then(|| cfg.region.clone()),
        level: cfg.level,
        last_synced: cfg.last_synced.clone(),
        has_convene_cache,
    }
}

/* ===========================
   PUBLIC AUTH & PROFILE API
=========================== */

pub fn get_wuwa_status_sync() -> WuwaStatus {
    let cfg = load_stored_config();
    status_from_stored(&cfg)
}

pub fn wuwa_login_sync(
    email: String,
    password: String,
    region: Option<String>,
    geetest: Option<WuwaGeetestResult>,
) -> Result<WuwaLoginResponse, String> {
    let email_clean = email.trim();
    if email_clean.is_empty() {
        return Err("Enter your Kuro Games account email.".to_string());
    }
    if password.is_empty() {
        return Err("Enter your Kuro Games account password.".to_string());
    }

    let existing = load_stored_config();
    let device_id = resolve_or_create_device_id(&existing);

    let mut fields = BTreeMap::new();
    fields.insert("__e__".to_string(), "1".to_string());
    fields.insert("email".to_string(), email_clean.to_string());
    fields.insert("client_id".to_string(), KURO_CLIENT_ID.to_string());
    fields.insert("deviceNum".to_string(), device_id.clone());
    fields.insert("password".to_string(), encode_password(&password));
    fields.insert("platform".to_string(), "PC".to_string());
    fields.insert("productId".to_string(), KURO_LOGIN_PRODUCT_ID.to_string());
    fields.insert("productKey".to_string(), KURO_PRODUCT_KEY.to_string());
    fields.insert("projectId".to_string(), KURO_PROJECT_ID.to_string());
    fields.insert("redirect_uri".to_string(), "1".to_string());
    fields.insert("response_type".to_string(), "code".to_string());
    fields.insert("sdkVersion".to_string(), KURO_SDK_VERSION.to_string());
    fields.insert("channelId".to_string(), "240".to_string());

    // Sign MUST be computed BEFORE appending GeeTest verification fields (matches Wuthery/kuro.py)
    let sign = encode_md5_parameter(&fields, KURO_APP_KEY);
    fields.insert("sign".to_string(), sign);

    if let Some(gt) = geetest {
        fields.insert("geetestCaptchaOutput".to_string(), gt.captcha_output);
        fields.insert("geetestGenTime".to_string(), gt.gen_time);
        fields.insert("geetestLotNumber".to_string(), gt.lot_number);
        fields.insert("geetestPassToken".to_string(), gt.pass_token);
    }

    let rsp = post_kuro_form(URL_GAME_LOGIN, &fields)?;

    if let Some(err_code) = kuro_sdk_error_code(&rsp) {
        if err_code == GEETEST_TRIGGERED_CODE {
            return Ok(WuwaLoginResponse {
                ok: false,
                needs_geetest: true,
                captcha_id: Some(KURO_GEETEST_CAPTCHA_ID.to_string()),
                message: "Complete Kuro verification slider".to_string(),
                status: None,
                profile: None,
            });
        }
        return Ok(WuwaLoginResponse {
            ok: false,
            needs_geetest: false,
            captcha_id: None,
            message: kuro_error_message(&rsp, err_code),
            status: None,
            profile: None,
        });
    }

    let code = json_str(rsp.get("code"));
    if code.is_empty() {
        return Ok(WuwaLoginResponse {
            ok: false,
            needs_geetest: false,
            captcha_id: None,
            message: "Kuro login succeeded without an authorization code.".to_string(),
            status: None,
            profile: None,
        });
    }

    let auto_token = {
        let a = json_str(rsp.get("auto_token"));
        if !a.is_empty() {
            a
        } else {
            json_str(rsp.get("token"))
        }
    };

    let access_token = kuro_get_game_token(&code, &device_id)?;
    let oauth_code = kuro_generate_oauth_code(&access_token, &device_id)?;
    let profile = fetch_profile_with_oauth(&oauth_code, region.as_deref())?;

    let stored = StoredWuwaConfig {
        device_id,
        auto_token,
        access_token,
        uid: profile.uid.clone(),
        region: profile.region.clone(),
        name: profile.name.clone(),
        level: Some(profile.level),
        last_synced: Some(profile.fetched_at.clone()),
    };
    save_stored_config(&stored)?;
    save_profile_cache(&profile);

    if let Ok(mut guard) = PENDING_DEVICE_ID
        .get_or_init(|| Mutex::new(None))
        .lock()
    {
        *guard = None;
    }

    let status = status_from_stored(&stored);
    Ok(WuwaLoginResponse {
        ok: true,
        needs_geetest: false,
        captcha_id: None,
        message: format!("Connected as {} (UID {})", profile.name, profile.uid),
        status: Some(status),
        profile: Some(profile),
    })
}

pub fn fetch_wuwa_profile_sync(force_refresh: Option<bool>) -> Result<WuwaProfile, String> {
    let mut cfg = load_stored_config();
    if !cfg.is_connected() {
        return Ok(WuwaProfile::disconnected());
    }

    let force = force_refresh.unwrap_or(false);
    // Spent by the first connected call even when forced, so only a cold start (before
    // this process has any live data) may paint the last good profile from disk.
    let boot_call = PROFILE_BOOT_GATE.take();
    if !force {
        if let Some(fresh) = get_fresh_mem_profile() {
            return Ok(fresh);
        }
        if boot_call {
            if let Some(snapshot) = profile_snapshot_in(
                &swr_cache::default_dir(),
                &cfg.uid,
                Some(PROFILE_SWR_FRESH_SECS),
            ) {
                return Ok(snapshot);
            }
        }
    }

    let device_id = resolve_or_create_device_id(&cfg);
    let preferred: Option<String> = if cfg.region.trim().is_empty() {
        None
    } else {
        Some(cfg.region.clone())
    };

    let live_res = (|| -> Result<WuwaProfile, String> {
        if !cfg.access_token.trim().is_empty() {
            if let Ok(oauth_code) = kuro_generate_oauth_code(&cfg.access_token, &device_id) {
                if let Ok(profile) = fetch_profile_with_oauth(&oauth_code, preferred.as_deref()) {
                    return Ok(profile);
                }
            }
        }
        // Seamless auto-refresh via auto.lg -> getToken.lg -> oauth/code/generate.lg
        refresh_tokens_and_fetch_profile(&mut cfg)
    })();

    match live_res {
        Ok(profile) => {
            cfg.uid = profile.uid.clone();
            cfg.name = profile.name.clone();
            cfg.region = profile.region.clone();
            cfg.level = Some(profile.level);
            cfg.last_synced = Some(profile.fetched_at.clone());
            let _ = save_stored_config(&cfg);
            save_profile_cache(&profile);
            Ok(profile)
        }
        Err(err) => {
            if let Some(mut cached) = load_profile_disk_cache(&cfg.uid) {
                cached.stale = true;
                cached.error = Some(err);
                return Ok(cached);
            }
            Err(err)
        }
    }
}

pub fn disconnect_wuwa_sync() -> Result<(), String> {
    let p = config_path();
    if p.exists() {
        fs::remove_file(p)
            .map_err(|e| format!("Could not remove Wuthering Waves config: {e}"))?;
    }
    clear_profile_cache();
    if let Ok(mut guard) = PENDING_DEVICE_ID
        .get_or_init(|| Mutex::new(None))
        .lock()
    {
        *guard = None;
    }
    Ok(())
}

/* ===========================
   CONVENE PITY TRACKER
=========================== */

fn server_id_to_region(server_id: &str) -> &'static str {
    match server_id.trim() {
        "591d6af3a3090d8ea00d8f86cf6d7501" => "America",
        "86d52186155b148b5c138ceb41be9650" => "Asia",
        "6eb2a235b30d05efd77bedb5cf60999e" => "Europe",
        "919752ae5ea09c1ced910dd668a63ffb" => "HMT",
        "10cd7254d57e58ae560b15d51e34b4c8" => "SEA",
        _ => "Global",
    }
}

/// Parse a Wuthering Waves Convene history URL (including hash-fragment `#/record?...` URLs).
pub fn parse_convene_url(raw: &str) -> Result<ConveneUrlParams, String> {
    let trimmed = raw.trim().trim_matches('"').trim_matches('\'');
    if trimmed.is_empty() {
        return Err("Paste a valid Wuthering Waves Convene history URL.".to_string());
    }
    // The record parameters live in the SPA fragment (`index.html#/record?svr_id=…`), and the
    // page URL itself may carry an unrelated query first (`index.html?v=2#/record?…`). Read
    // the real query, then the fragment's, letting the fragment win on a repeated key.
    let (page, fragment) = match trimmed.split_once('#') {
        Some((page, frag)) => (page, Some(frag)),
        None => (trimmed, None),
    };
    let page_query = page.split_once('?').map(|(_, q)| q);
    let fragment_query = fragment.and_then(|f| f.split_once('?')).map(|(_, q)| q);
    if page_query.is_none() && fragment_query.is_none() {
        return Err("Convene URL is missing query parameters.".to_string());
    }

    let mut params = HashMap::<String, String>::new();
    for query in [page_query, fragment_query].into_iter().flatten() {
        for pair in query.split('&') {
            if let Some((k, v)) = pair.split_once('=') {
                let key = percent_decode(k.trim());
                let val = percent_decode(v.trim());
                if !key.is_empty() && !val.is_empty() {
                    params.insert(key, val);
                }
            }
        }
    }

    let player_id = params
        .get("player_id")
        .cloned()
        .ok_or_else(|| "Convene URL is missing `player_id`.".to_string())?;
    let record_id = params
        .get("record_id")
        .cloned()
        .ok_or_else(|| "Convene URL is missing `record_id`.".to_string())?;
    let server_id = params
        .get("svr_id")
        .cloned()
        .ok_or_else(|| "Convene URL is missing `svr_id`.".to_string())?;
    let lang = params
        .get("lang")
        .cloned()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "en".to_string());
    let region = server_id_to_region(&server_id).to_string();

    Ok(ConveneUrlParams {
        player_id,
        record_id,
        server_id,
        lang,
        region,
    })
}

fn candidate_client_log_paths() -> Vec<PathBuf> {
    let mut candidates = Vec::<PathBuf>::new();
    let mut push_unique = |p: PathBuf| {
        if p.is_file()
            && !candidates.iter().any(|existing| {
                existing
                    .to_string_lossy()
                    .eq_ignore_ascii_case(&p.to_string_lossy())
            })
        {
            candidates.push(p);
        }
    };

    // 1. Walk up from configured PathsConfig.games["WutheringWaves"].game_exe
    let paths_cfg = load_paths_config_sync();
    if let Some(entry) = paths_cfg.games.get("WutheringWaves") {
        let configured = entry.game_exe.trim();
        if !configured.is_empty() {
            let mut cur = Path::new(configured).parent();
            for _ in 0..6 {
                let Some(dir) = cur else { break };
                push_unique(dir.join(r"Client\Saved\Logs\Client.log"));
                push_unique(dir.join(r"Wuthering Waves Game\Client\Saved\Logs\Client.log"));
                push_unique(dir.join(r"Saved\Logs\Client.log"));
                cur = dir.parent();
            }
        }
    }

    // 2. Standard Windows install locations across C:, D:, E:, F:
    let rels = [
        r"Wuthering Waves\Wuthering Waves Game\Client\Saved\Logs\Client.log",
        r"Wuthering Waves\Client\Saved\Logs\Client.log",
        r"Program Files\Wuthering Waves\Wuthering Waves Game\Client\Saved\Logs\Client.log",
        r"Program Files\Epic Games\WutheringWavesj3oWh\Wuthering Waves Game\Client\Saved\Logs\Client.log",
        r"Program Files\Epic Games\WutheringWaves\Wuthering Waves Game\Client\Saved\Logs\Client.log",
        r"Games\Wuthering Waves\Wuthering Waves Game\Client\Saved\Logs\Client.log",
        r"SteamLibrary\steamapps\common\Wuthering Waves\Wuthering Waves Game\Client\Saved\Logs\Client.log",
        r"Program Files (x86)\Steam\steamapps\common\Wuthering Waves\Wuthering Waves Game\Client\Saved\Logs\Client.log",
        r"Steam\steamapps\common\Wuthering Waves\Wuthering Waves Game\Client\Saved\Logs\Client.log",
    ];
    for drive in ["C:", "D:", "E:", "F:"] {
        for rel in rels {
            push_unique(PathBuf::from(format!(r"{drive}\{rel}")));
        }
    }

    // Prefer the most recently modified Client.log first
    candidates.sort_by(|a, b| {
        let ma = fs::metadata(a).and_then(|m| m.modified()).ok();
        let mb = fs::metadata(b).and_then(|m| m.modified()).ok();
        mb.cmp(&ma)
    });
    candidates
}

fn extract_convene_url_from_line(line: &str) -> Option<ConveneUrlParams> {
    let marker = line.find("aki-gm-resources")?;
    let prefix = &line[..marker];
    let start = prefix
        .rfind("https://")
        .or_else(|| prefix.rfind("http://"))?;
    let rest = &line[start..];
    let end = rest
        .find(|c: char| {
            c.is_whitespace() || matches!(c, '"' | '\'' | '>' | ')' | ']' | ',' | '`')
        })
        .unwrap_or(rest.len());
    let candidate = &rest[..end];
    if candidate.contains("record_id=")
        && candidate.contains("player_id=")
        && candidate.contains("svr_id=")
    {
        parse_convene_url(candidate).ok()
    } else {
        None
    }
}

fn scan_client_log_for_convene_url(path: &Path) -> Result<Option<ConveneUrlParams>, String> {
    let mut opts = OpenOptions::new();
    opts.read(true);
    #[cfg(windows)]
    {
        // FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE
        opts.share_mode(0x7);
    }
    let file = opts
        .open(path)
        .map_err(|e| format!("Could not open {}: {e}", path.display()))?;
    let mut reader = BufReader::with_capacity(64 * 1024, file);
    let mut buf = Vec::with_capacity(4096);
    let mut latest: Option<ConveneUrlParams> = None;

    loop {
        buf.clear();
        let read = reader
            .read_until(b'\n', &mut buf)
            .map_err(|e| format!("Failed reading {}: {e}", path.display()))?;
        if read == 0 {
            break;
        }
        let line = String::from_utf8_lossy(&buf);
        if line.contains("aki-gm-resources") {
            if let Some(parsed) = extract_convene_url_from_line(&line) {
                latest = Some(parsed);
            }
        }
    }

    Ok(latest)
}

fn discover_convene_params(manual_url: Option<String>) -> Result<ConveneUrlParams, String> {
    if let Some(raw) = manual_url {
        if !raw.trim().is_empty() {
            return parse_convene_url(&raw);
        }
    }

    let logs = candidate_client_log_paths();
    if logs.is_empty() {
        return Err(
            "Could not find Wuthering Waves Client.log. Configure the game path in Settings or paste a Convene URL manually."
                .to_string(),
        );
    }

    for log_path in &logs {
        if let Ok(Some(params)) = scan_client_log_for_convene_url(log_path) {
            return Ok(params);
        }
    }

    Err(
        "No Convene history URL found in Client.log. Open the Convene History screen inside Wuthering Waves once, then sync again."
            .to_string(),
    )
}

fn query_convene_banner_raw(
    params: &ConveneUrlParams,
    pool_type: u32,
) -> Result<Vec<RawConveneRecord>, String> {
    let payload = json!({
        "playerId": params.player_id,
        "languageCode": params.lang,
        "cardPoolType": pool_type,
        "recordId": params.record_id,
        "serverId": params.server_id,
        "cardPoolId": "",
    });
    let rsp = post_kuro_json(URL_GACHA_RECORD, &payload)?;
    let code = json_i64(rsp.get("code"));
    if code != 0 {
        return Err(kuro_error_message(&rsp, code));
    }
    let items = rsp
        .get("data")
        .and_then(|d| d.as_array())
        .cloned()
        .unwrap_or_default();

    let records = items
        .into_iter()
        .map(|item| RawConveneRecord {
            name: json_str(item.get("name")),
            resource_id: json_i64(item.get("resourceId")),
            resource_type: json_str(item.get("resourceType")),
            quality: json_u32(item.get("qualityLevel")),
            time: json_str(item.get("time")),
        })
        .collect();
    Ok(records)
}

/// Compute exact 5★ / 4★ pity and average 5★ pity for a single Convene banner.
/// Expects `raw_newest_first` ordered newest-first (as returned by Kuro's gacha API).
pub fn compute_convene_banner(
    pool_type: u32,
    name: &str,
    hard_pity: u32,
    raw_newest_first: &[RawConveneRecord],
) -> WuwaConveneBanner {
    let mut pity_5: u32 = 0;
    let mut pity_4: u32 = 0;
    let mut five_stars = Vec::<WuwaConvenePull>::new();
    let mut all_chrono = Vec::<WuwaConvenePull>::with_capacity(raw_newest_first.len());

    // Iterate chronologically (oldest -> newest)
    for rec in raw_newest_first.iter().rev() {
        pity_5 += 1;
        pity_4 += 1;

        let pull_pity = if rec.quality >= 5 {
            pity_5
        } else if rec.quality == 4 {
            pity_4
        } else {
            1
        };

        let pull = WuwaConvenePull {
            name: rec.name.clone(),
            resource_id: rec.resource_id,
            resource_type: rec.resource_type.clone(),
            quality: rec.quality,
            time: rec.time.clone(),
            pity: pull_pity,
        };

        if rec.quality >= 5 {
            five_stars.push(pull.clone());
            pity_5 = 0;
            pity_4 = 0;
        } else if rec.quality == 4 {
            pity_4 = 0;
        }

        all_chrono.push(pull);
    }

    let avg_pity_5 = if five_stars.is_empty() {
        None
    } else {
        let sum: u32 = five_stars.iter().map(|f| f.pity).sum();
        Some((sum as f64 / five_stars.len() as f64 * 10.0).round() / 10.0)
    };

    // Present five_stars and recent_pulls newest-first
    five_stars.reverse();
    all_chrono.reverse();
    all_chrono.truncate(50);

    WuwaConveneBanner {
        pool_type,
        name: name.to_string(),
        total_pulls: raw_newest_first.len() as u32,
        pity_5,
        pity_4,
        hard_pity,
        avg_pity_5,
        five_stars,
        recent_pulls: all_chrono,
    }
}

pub fn sync_wuwa_convene_sync(manual_url: Option<String>) -> Result<WuwaConveneSummary, String> {
    let params = discover_convene_params(manual_url)?;

    let results: Vec<Result<WuwaConveneBanner, String>> = std::thread::scope(|s| {
        let handles: Vec<_> = CONVENE_BANNERS
            .iter()
            .map(|&(pool_type, label, hard_pity)| {
                let p = &params;
                s.spawn(move || {
                    let raw = query_convene_banner_raw(p, pool_type)?;
                    Ok(compute_convene_banner(pool_type, label, hard_pity, &raw))
                })
            })
            .collect();

        handles
            .into_iter()
            .map(|h| {
                h.join()
                    .unwrap_or_else(|_| Err("Convene query thread panicked.".to_string()))
            })
            .collect()
    });

    let mut banners = Vec::with_capacity(CONVENE_BANNERS.len());
    for res in results {
        banners.push(res?);
    }
    let total_pulls: u32 = banners.iter().map(|b| b.total_pulls).sum();

    let summary = WuwaConveneSummary {
        player_id: params.player_id,
        server_id: params.server_id,
        region: params.region,
        synced_at: now_iso_like(),
        total_pulls,
        banners,
    };

    save_convene_cache(&summary)?;
    Ok(summary)
}

pub fn get_wuwa_convene_cache_sync() -> Option<WuwaConveneSummary> {
    fs::read_to_string(convene_cache_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
}

/* ===========================
   UNIT TESTS
=========================== */

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn profile_swr_snapshot_is_per_uid_and_honours_its_age_limit() {
        let dir = std::env::temp_dir().join(format!("halcyon_wuwa_swr_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let mut profile = WuwaProfile::disconnected();
        profile.connected = true;
        profile.uid = "500123456".to_string();
        profile.name = "Rover".to_string();
        profile.waveplates = 180;
        profile.fetched_at = "2026-12-04T08:00:00".to_string();
        remember_profile_in(&dir, &profile).unwrap();

        let hit = profile_snapshot_in(&dir, " 500123456 ", Some(PROFILE_SWR_FRESH_SECS))
            .expect("fresh snapshot for the same UID");
        assert_eq!(hit.waveplates, 180);
        assert_eq!(hit.fetched_at, "2026-12-04T08:00:00", "original fetch time is kept");
        assert!(!hit.stale && hit.error.is_none());

        assert!(profile_snapshot_in(&dir, "500999999", None).is_none(), "other UID");
        assert!(profile_snapshot_in(&dir, "", None).is_none(), "no UID, no snapshot");

        // Backdate the envelope: too old for a boot paint, still good as an error fallback.
        let path = dir.join(format!("{PROFILE_SWR}.json"));
        let mut env: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        let old = env["fetched_at"].as_u64().unwrap() - PROFILE_SWR_FRESH_SECS - 60;
        env["fetched_at"] = json!(old);
        atomic_write(&path, env.to_string().as_bytes()).unwrap();
        assert!(profile_snapshot_in(&dir, "500123456", Some(PROFILE_SWR_FRESH_SECS)).is_none());
        assert!(profile_snapshot_in(&dir, "500123456", None).is_some());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn encode_password_matches_kuro_py_shuffle() {
        assert_eq!(encode_password(""), "");

        // "abc" -> base64 "YWJj" (len 4):
        // start=0: i=0 swaps (0,2) -> "JWYj", i+6=6>=4 breaks
        // start=1: i=1 swaps (1,3) -> "JjYW", i+6=7>=4 breaks
        assert_eq!(encode_password("abc"), "JjYW");

        // "password" -> base64 "cGFzc3dvcmQ=" (len 12):
        // start=0: swap(0,2), swap(4,6), swap(8,10) -> "FGczd3cvQmc="
        // start=1: swap(1,3), swap(5,7), swap(9,11) -> "FzcGdvc3Q=cm"
        assert_eq!(encode_password("password"), "FzcGdvc3Q=cm");
    }

    #[test]
    fn encode_md5_parameter_sorts_excludes_and_swaps_indices() {
        let mut fields = BTreeMap::new();
        fields.insert("b".to_string(), "2".to_string());
        fields.insert("a".to_string(), "1".to_string());
        fields.insert("sign".to_string(), "should_ignore".to_string());
        fields.insert("market".to_string(), "should_ignore".to_string());

        let app_key = "secret";
        // Raw string to hash: "a=1&b=2&secret"
        let mut expected = format!("{:x}", md5::compute("a=1&b=2&secret")).into_bytes();
        expected.swap(1, 13);
        expected.swap(5, 17);
        expected.swap(7, 23);
        let expected_str = String::from_utf8(expected).unwrap();

        assert_eq!(encode_md5_parameter(&fields, app_key), expected_str);
        assert_eq!(expected_str.len(), 32);
    }

    #[test]
    fn parse_convene_url_handles_hash_fragment_and_regions() {
        let url = "https://aki-gm-resources-oversea.aki-game.net/aki/gacha/index.html#/record?svr_id=591d6af3a3090d8ea00d8f86cf6d7501&player_id=500123456&lang=en&gacha_id=100001&gacha_type=1&svr_area=global&record_id=deadbeef1234";
        let parsed = parse_convene_url(url).expect("should parse valid convene url");
        assert_eq!(parsed.player_id, "500123456");
        assert_eq!(parsed.record_id, "deadbeef1234");
        assert_eq!(parsed.server_id, "591d6af3a3090d8ea00d8f86cf6d7501");
        assert_eq!(parsed.lang, "en");
        assert_eq!(parsed.region, "America");

        // Line extraction from Unreal Client.log
        let log_line = r#"[2026.05.01-12.00.00:000][123]LogWeb: OpenUrl "https://aki-gm-resources-oversea.aki-game.net/aki/gacha/index.html#/record?svr_id=86d52186155b148b5c138ceb41be9650&player_id=700999&record_id=abc999&lang=ja""#;
        let from_log = extract_convene_url_from_line(log_line).expect("should extract from log");
        assert_eq!(from_log.player_id, "700999");
        assert_eq!(from_log.region, "Asia");
        assert_eq!(from_log.lang, "ja");

        // Missing record_id errors cleanly
        assert!(parse_convene_url("https://example.com/#/record?player_id=1&svr_id=2").is_err());

        // A real query before the fragment no longer swallows the first fragment parameter,
        // and the fragment wins on a repeated key.
        let with_page_query = "https://aki-gm-resources-oversea.aki-game.net/aki/gacha/index.html?v=2&lang=de#/record?svr_id=591d6af3a3090d8ea00d8f86cf6d7501&player_id=1&record_id=r&lang=ja";
        let p = parse_convene_url(with_page_query).expect("query before fragment");
        assert_eq!((p.server_id.as_str(), p.player_id.as_str(), p.record_id.as_str()), ("591d6af3a3090d8ea00d8f86cf6d7501", "1", "r"));
        assert_eq!(p.lang, "ja");
        // Parameters in a plain query (no fragment) still parse.
        let plain = parse_convene_url("https://example.com/record?svr_id=x&player_id=2&record_id=q").expect("plain query");
        assert_eq!((p.region.as_str(), plain.player_id.as_str()), ("America", "2"));
        assert!(parse_convene_url("https://example.com/index.html#/record").is_err());
    }

    #[test]
    fn compute_convene_banner_calculates_exact_pity_and_avg() {
        // Construct 9 pulls chronologically (oldest -> newest):
        // #1: 3* -> pity5=1, pity4=1
        // #2: 4* -> pity5=2, pity4=0 (pulled at 4* pity 2)
        // #3: 3* -> pity5=3, pity4=1
        // #4: 5* (Jiyan) -> pulled at pity 4! resets pity5=0, pity4=0
        // #5: 3* -> pity5=1, pity4=1
        // #6: 5* (Encore) -> pulled at pity 2! resets pity5=0, pity4=0
        // #7: 3* -> pity5=1, pity4=1
        // #8: 4* -> pity5=2, pity4=0
        // #9: 3* -> pity5=3, pity4=1
        let mk = |name: &str, id: i64, q: u32, t: &str| RawConveneRecord {
            name: name.to_string(),
            resource_id: id,
            resource_type: if id >= 100_000 {
                "Weapons".to_string()
            } else {
                "Resonators".to_string()
            },
            quality: q,
            time: t.to_string(),
        };

        // API returns newest-first: #9 down to #1
        let raw_newest_first = vec![
            mk("Sword 3", 210003, 3, "2026-01-01 00:09:00"),
            mk("Sanhua", 1102, 4, "2026-01-01 00:08:00"),
            mk("Sword 2", 210002, 3, "2026-01-01 00:07:00"),
            mk("Encore", 1203, 5, "2026-01-01 00:06:00"),
            mk("Sword 1", 210001, 3, "2026-01-01 00:05:00"),
            mk("Jiyan", 1404, 5, "2026-01-01 00:04:00"),
            mk("Rectifier 2", 210004, 3, "2026-01-01 00:03:00"),
            mk("Mortefi", 1204, 4, "2026-01-01 00:02:00"),
            mk("Rectifier 1", 210005, 3, "2026-01-01 00:01:00"),
        ];

        let banner = compute_convene_banner(1, "Featured Resonator", 80, &raw_newest_first);
        assert_eq!(banner.pool_type, 1);
        assert_eq!(banner.hard_pity, 80);
        assert_eq!(banner.total_pulls, 9);
        assert_eq!(banner.pity_5, 3);
        assert_eq!(banner.pity_4, 1);
        assert_eq!(banner.avg_pity_5, Some(3.0)); // (4 + 2) / 2 = 3.0
        assert_eq!(banner.five_stars.len(), 2);
        // Newest-first order: Encore (pity 2), then Jiyan (pity 4)
        assert_eq!(banner.five_stars[0].name, "Encore");
        assert_eq!(banner.five_stars[0].pity, 2);
        assert_eq!(banner.five_stars[1].name, "Jiyan");
        assert_eq!(banner.five_stars[1].pity, 4);
        assert_eq!(banner.recent_pulls.len(), 9);
        assert_eq!(banner.recent_pulls[0].name, "Sword 3");
    }
}
