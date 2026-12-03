use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::PathBuf;
use std::sync::{OnceLock, RwLock};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

const YOSTAR_MD5_SALT: &str = "886c085e4a8d30a703367b120dd8353948405ec2";
const U8_HMAC_KEY: &[u8] = b"91240f70c09a08a6bc72af1a5c8d4670";
const ARKNIGHTS_UA: &str =
    "Dalvik/2.1.0 (Linux; U; Android 11; KB2000 Build/RP1A.201005.001)";

/* ===========================
   PURE-RUST SHA-1 & HMAC-SHA1
   (for Arknights u8 token sign)
=========================== */

fn sha1(data: &[u8]) -> [u8; 20] {
    let mut h0: u32 = 0x67452301;
    let mut h1: u32 = 0xEFCDAB89;
    let mut h2: u32 = 0x98BADCFE;
    let mut h3: u32 = 0x10325476;
    let mut h4: u32 = 0xC3D2E1F0;

    let bit_len = (data.len() as u64) * 8;
    let mut msg = Vec::with_capacity(data.len() + 72);
    msg.extend_from_slice(data);
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0x00);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in msg.chunks_exact(64) {
        let mut w = [0u32; 80];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }

        let (mut a, mut b, mut c, mut d, mut e) = (h0, h1, h2, h3, h4);
        for (i, &wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | ((!b) & d), 0x5A827999u32),
                20..=39 => (b ^ c ^ d, 0x6ED9EBA1u32),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1BBCDCu32),
                _ => (b ^ c ^ d, 0xCA62C1D6u32),
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }

        h0 = h0.wrapping_add(a);
        h1 = h1.wrapping_add(b);
        h2 = h2.wrapping_add(c);
        h3 = h3.wrapping_add(d);
        h4 = h4.wrapping_add(e);
    }

    let mut out = [0u8; 20];
    for (i, word) in [h0, h1, h2, h3, h4].iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

fn hmac_sha1_hex(key: &[u8], msg: &[u8]) -> String {
    let mut key_block = [0u8; 64];
    if key.len() > 64 {
        let digest = sha1(key);
        key_block[..20].copy_from_slice(&digest);
    } else {
        key_block[..key.len()].copy_from_slice(key);
    }

    let mut ipad = [0x36u8; 64];
    let mut opad = [0x5cu8; 64];
    for i in 0..64 {
        ipad[i] ^= key_block[i];
        opad[i] ^= key_block[i];
    }

    let mut inner = Vec::with_capacity(64 + msg.len());
    inner.extend_from_slice(&ipad);
    inner.extend_from_slice(msg);
    let inner_hash = sha1(&inner);

    let mut outer = Vec::with_capacity(64 + 20);
    outer.extend_from_slice(&opad);
    outer.extend_from_slice(&inner_hash);
    let final_hash = sha1(&outer);

    let mut hex = String::with_capacity(40);
    for b in final_hash {
        hex.push_str(&format!("{b:02x}"));
    }
    hex
}

fn percent_encode_form(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            b' ' => out.push('+'),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

fn generate_u8_sign(fields: &BTreeMap<&str, String>) -> String {
    let query = fields
        .iter()
        .map(|(k, v)| format!("{}={}", percent_encode_form(k), percent_encode_form(v)))
        .collect::<Vec<_>>()
        .join("&");
    hmac_sha1_hex(U8_HMAC_KEY, query.as_bytes())
}

/* ===========================
   DATA TYPES & STORAGE
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsAccount {
    pub uid: String,
    pub channel_uid: String,
    pub server: String,
    pub server_name: String,
    pub nickname: String,
    pub level: i64,
    #[serde(default)]
    pub email: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsStatus {
    pub connected: bool,
    pub account: Option<ArknightsAccount>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsNote {
    pub nickname: String,
    pub uid: String,
    pub server_name: String,
    pub level: i64,
    pub current_ap: i64,
    pub max_ap: i64,
    pub ap_recovery_sec: i64,
    pub last_ap_add_time: i64,
    pub lmd: i64,
    pub orundum: i64,
    pub originite_prime: i64,
    pub recruit_active: i64,
    pub recruit_total: i64,
    pub recruit_finished: i64,
    pub operator_count: i64,
    pub base_drones: i64,
    pub base_drones_max: i64,
    #[serde(default)]
    pub weekly_orundum_current: i64,
    #[serde(default)]
    pub weekly_orundum_max: i64,
    #[serde(default)]
    pub projected_while_playing: bool,
    #[serde(default)]
    pub recruit_has_top_op: bool,
    #[serde(default)]
    pub recruit_has_senior_op: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsNotesResponse {
    pub connected: bool,
    pub fetched_at: String,
    pub note: Option<ArknightsNote>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct StoredArknights {
    server: String,
    channel_uid: String,
    token: String,
    #[serde(default)]
    email: Option<String>,
    device_id: String,
    device_id2: String,
    device_id3: String,
    account: Option<ArknightsAccount>,
    #[serde(default)]
    cached_note: Option<ArknightsNote>,
    #[serde(default)]
    cached_at: String,
}

fn config_path() -> PathBuf {
    let base = std::env::var("APPDATA").unwrap_or_else(|_| r"C:\Automation".to_string());
    PathBuf::from(base).join("Halcyon").join("arknights.json")
}

/// Load Arknights credentials with the token decrypted. A legacy plaintext token is
/// re-saved sealed; a token this Windows user cannot decrypt is blanked (disconnected).
fn load_stored() -> StoredArknights {
    let Some(mut stored) = fs::read_to_string(config_path())
        .ok()
        .and_then(|s| serde_json::from_str::<StoredArknights>(&s).ok())
    else {
        return StoredArknights::default();
    };
    match crate::security::unseal_secret(&mut stored.token) {
        Ok(true) => {
            if let Err(e) = save_stored(&stored) {
                eprintln!("[Arknights] Could not migrate saved token to encrypted storage: {e}");
            }
        }
        Ok(false) => {}
        Err(e) => eprintln!("[Arknights] {e}"),
    }
    stored
}

/// Persist Arknights credentials with the token sealed via DPAPI.
fn save_stored(data: &StoredArknights) -> Result<(), String> {
    let path = config_path();
    let mut sealed = data.clone();
    sealed.token = crate::security::seal_secret(&data.token)?;
    let text = serde_json::to_string_pretty(&sealed)
        .map_err(|e| format!("Failed to serialize Arknights config: {e}"))?;
    crate::http_client::atomic_write(&path, text.as_bytes())
        .map_err(|e| format!("Failed to write Arknights config: {e}"))
}

fn now_unix_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn normalize_server(server: Option<&str>) -> &'static str {
    match server
        .unwrap_or("en")
        .trim()
        .to_ascii_lowercase()
        .as_str()
    {
        "jp" => "jp",
        "kr" => "kr",
        _ => "en",
    }
}

fn server_display_name(server: &str) -> &'static str {
    match server {
        "jp" => "Japan (Yostar)",
        "kr" => "Korea (Yostar)",
        _ => "Global (EN)",
    }
}

fn yostar_domain(server: &str) -> &'static str {
    match server {
        "jp" | "kr" => "https://jp-sdk-api.yostarplat.com",
        _ => "https://en-sdk-api.yostarplat.com",
    }
}

fn network_config_url(server: &str) -> &'static str {
    match server {
        "jp" => "https://ak-conf.arknights.jp/config/prod/official/network_config",
        "kr" => "https://ak-conf.arknights.kr/config/prod/official/network_config",
        _ => "https://ak-conf.arknights.global/config/prod/official/network_config",
    }
}

fn make_deterministic_hex(seed: &str, len: usize) -> String {
    let mut out = String::with_capacity(len);
    let mut cur = seed.to_string();
    while out.len() < len {
        let digest = format!("{:x}", md5::compute(cur.as_bytes()));
        out.push_str(&digest);
        cur = digest;
    }
    out.truncate(len);
    out
}

fn ensure_device_ids(stored: &mut StoredArknights) {
    let seed = format!(
        "{}:{}:{}",
        stored.channel_uid,
        stored.email.as_deref().unwrap_or("halcyon"),
        now_unix_secs()
    );
    if stored.device_id.is_empty() {
        stored.device_id = make_deterministic_hex(&format!("d1:{seed}"), 32);
    }
    if stored.device_id2.is_empty() {
        let digits: String = make_deterministic_hex(&format!("d2:{seed}"), 26)
            .bytes()
            .take(13)
            .map(|b| (b'0' + (b % 10)) as char)
            .collect();
        stored.device_id2 = format!("86{digits}");
    }
    if stored.device_id3.is_empty() {
        stored.device_id3 = make_deterministic_hex(&format!("d3:{seed}"), 32);
    }
}

fn build_yostarplat_auth_header(
    body: &str,
    server: &str,
    device_id: &str,
    timestamp: i64,
) -> String {
    let pid = match server {
        "jp" => "JP-AK",
        "kr" => "KR-ARKNIGHTS",
        _ => "US-ARKNIGHTS",
    };
    let lang = match server {
        "jp" => "jp",
        "kr" => "ko",
        _ => "en",
    };

    // Preserve exact key order matching ArkPRTS's linked_hash_map
    let head_json = format!(
        r#"{{"PID":"{pid}","Channel":"googleplay","Platform":"android","Version":"4.10.0","GVersionNo":"2000112","GBuildNo":"","Lang":"{lang}","DeviceID":"{device_id}","DeviceModel":"F9","UID":"","Token":"","Time":{timestamp}}}"#
    );
    let sign_input = format!("{head_json}{body}{YOSTAR_MD5_SALT}");
    let sign = format!("{:X}", md5::compute(sign_input.as_bytes()));
    format!(r#"{{"Head":{head_json},"Sign":"{sign}"}}"#)
}

/* ===========================
   HTTP HELPERS
=========================== */

fn http_get_json(url: &str) -> Result<Value, String> {
    let resp = crate::http_client::get(url, &[("User-Agent", ARKNIGHTS_UA)], 15)
        .map_err(|e| format!("Failed to call Arknights endpoint: {e}"))?;
    serde_json::from_slice(&resp.body)
        .map_err(|e| format!("Invalid JSON from Arknights server: {e}"))
}

fn http_post_json(url: &str, body_str: &str, extra_headers: &[(&str, &str)]) -> Result<Value, String> {
    let mut headers: Vec<(&str, &str)> = Vec::with_capacity(3 + extra_headers.len());
    headers.push(("Content-Type", "application/json"));
    headers.push(("X-Unity-Version", "2017.4.39f1"));
    headers.push(("User-Agent", ARKNIGHTS_UA));
    headers.extend_from_slice(extra_headers);

    let resp = crate::http_client::post_json(url, &headers, body_str, 20)
        .map_err(|e| format!("Failed to reach Arknights server: {e}"))?;
    serde_json::from_slice(&resp.body)
        .map_err(|e| format!("Unexpected response from Arknights server: {e}"))
}

fn request_yostarplat(server: &str, endpoint: &str, body: &Value, device_id: &str) -> Result<Value, String> {
    let url = format!("{}/{}", yostar_domain(server), endpoint.trim_start_matches('/'));
    let body_str = body.to_string();
    let auth = build_yostarplat_auth_header(&body_str, server, device_id, now_unix_secs());
    let resp = http_post_json(&url, &body_str, &[("Authorization", &auth)])?;

    let code = resp.get("Code").and_then(|v| v.as_i64()).unwrap_or(-1);
    if code != 200 {
        let msg = resp
            .get("Msg")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("Yostar authentication failed");
        return Err(format!("Yostar error ({code}): {msg}"));
    }
    Ok(resp)
}

#[derive(Clone)]
struct ServerDomains {
    gs: String,
    u8: String,
    res_version: String,
    client_version: String,
}

const SERVER_DOMAINS_TTL_SECS: u64 = 6 * 3600;
static SERVER_DOMAINS_CACHE: OnceLock<RwLock<HashMap<String, (Instant, ServerDomains)>>> =
    OnceLock::new();

fn server_domains_cache() -> &'static RwLock<HashMap<String, (Instant, ServerDomains)>> {
    SERVER_DOMAINS_CACHE.get_or_init(|| RwLock::new(HashMap::new()))
}

fn invalidate_server_domains(server: &str) {
    if let Ok(mut guard) = server_domains_cache().write() {
        guard.remove(server);
    }
}

fn load_server_domains(server: &str, force_refresh: bool) -> Result<(ServerDomains, bool), String> {
    if !force_refresh {
        if let Ok(guard) = server_domains_cache().read() {
            if let Some((at, domains)) = guard.get(server) {
                if at.elapsed().as_secs() < SERVER_DOMAINS_TTL_SECS {
                    return Ok((domains.clone(), true));
                }
            }
        }
    }

    let raw = http_get_json(network_config_url(server))?;
    let content_str = raw
        .get("content")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing network_config content".to_string())?;
    let content: Value = serde_json::from_str(content_str)
        .map_err(|e| format!("Invalid network_config payload: {e}"))?;

    let func_ver = content
        .get("funcVer")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing funcVer in network_config".to_string())?;
    let urls = content
        .pointer(&format!("/configs/{func_ver}/network"))
        .ok_or_else(|| "Missing network URLs in network_config".to_string())?;

    let gs = urls
        .get("gs")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing gs domain".to_string())?
        .trim_end_matches('/')
        .to_string();
    let u8 = urls
        .get("u8")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing u8 domain".to_string())?
        .trim_end_matches('/')
        .to_string();
    let hv_template = urls
        .get("hv")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing version URL".to_string())?;
    let version_url = hv_template.replace("{0}", "Android");

    let ver_json = http_get_json(&version_url)?;
    let res_version = ver_json
        .get("resVersion")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing resVersion".to_string())?
        .to_string();
    let client_version = ver_json
        .get("clientVersion")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing clientVersion".to_string())?
        .to_string();

    let domains = ServerDomains {
        gs,
        u8,
        res_version,
        client_version,
    };

    if let Ok(mut guard) = server_domains_cache().write() {
        guard.insert(server.to_string(), (Instant::now(), domains.clone()));
    }

    Ok((domains, false))
}

fn is_arknights_running_locally() -> bool {
    crate::game_tracker::is_process_running("Arknights.exe")
}

fn project_ap(base_ap: i64, max_ap: i64, last_add: i64, now: i64) -> (i64, i64) {
    if max_ap <= 0 {
        return (base_ap.max(0), 0);
    }
    if base_ap >= max_ap {
        return (base_ap, 0);
    }
    let elapsed = (now - last_add).max(0);
    let gained = elapsed / 360;
    let current = (base_ap + gained).min(max_ap);
    if current >= max_ap {
        return (current, 0);
    }
    let remaining_points = max_ap - current;
    let into_current_point = elapsed % 360;
    let recovery_sec = (remaining_points * 360 - into_current_point).max(0);
    (current, recovery_sec)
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

fn sync_live_account(
    stored: &StoredArknights,
) -> Result<
    (
        ArknightsAccount,
        ArknightsNote,
        Option<crate::skport_nikke_profile::ArknightsProfile>,
    ),
    String,
> {
    let server = normalize_server(Some(&stored.server));
    let (mut domains, from_cache) = load_server_domains(server, false)?;

    // 1. Exchange Yostar (channel_uid, token) -> (ak_uid, u8_token)
    let extension = format!(
        r#"{{"type":1,"uid":"{}","token":"{}"}}"#,
        stored.channel_uid, stored.token
    );
    let mut sign_fields: BTreeMap<&str, String> = BTreeMap::new();
    sign_fields.insert("appId", "1".to_string());
    sign_fields.insert("channelId", "3".to_string());
    sign_fields.insert("deviceId", stored.device_id.clone());
    sign_fields.insert("deviceId2", stored.device_id2.clone());
    sign_fields.insert("deviceId3", stored.device_id3.clone());
    sign_fields.insert("extension", extension.clone());
    sign_fields.insert("platform", "1".to_string());
    sign_fields.insert("subChannel", "3".to_string());
    sign_fields.insert("worldId", "3".to_string());
    let sign = generate_u8_sign(&sign_fields);

    let u8_body = json!({
        "appId": "1",
        "platform": 1,
        "channelId": "3",
        "subChannel": "3",
        "extension": extension,
        "worldId": "3",
        "deviceId": stored.device_id,
        "deviceId2": stored.device_id2,
        "deviceId3": stored.device_id3,
        "sign": sign,
    });
    let u8_resp = http_post_json(
        &format!("{}/user/v1/getToken", domains.u8),
        &u8_body.to_string(),
        &[],
    )?;
    let ak_uid = u8_resp
        .get("uid")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            let msg = u8_resp
                .get("msg")
                .and_then(|v| v.as_str())
                .unwrap_or("Yostar session expired — please reconnect your Arknights account.");
            msg.to_string()
        })?
        .to_string();
    let u8_token = u8_resp
        .get("token")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing u8 token from Arknights auth server".to_string())?
        .to_string();

    // 2. Account login -> session secret (if cached domains are stale on version mismatch, invalidate and retry once)
    let attempt_login = |dom: &ServerDomains| -> Result<Value, String> {
        let login_body = json!({
            "platform": 1,
            "networkVersion": "1",
            "assetsVersion": dom.res_version,
            "clientVersion": dom.client_version,
            "token": u8_token,
            "uid": ak_uid,
            "deviceId": stored.device_id,
            "deviceId2": stored.device_id2,
            "deviceId3": stored.device_id3,
        });
        http_post_json(
            &format!("{}/account/login", dom.gs),
            &login_body.to_string(),
            &[("secret", ""), ("seqnum", "1"), ("uid", &ak_uid)],
        )
    };

    let mut login_resp = attempt_login(&domains)?;
    let has_secret = login_resp
        .get("secret")
        .and_then(|v| v.as_str())
        .is_some_and(|s| !s.is_empty());
    if !has_secret && from_cache {
        invalidate_server_domains(server);
        if let Ok((fresh_domains, _)) = load_server_domains(server, true) {
            domains = fresh_domains;
            login_resp = attempt_login(&domains)?;
        }
    }

    let secret = login_resp
        .get("secret")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            let msg = login_resp
                .get("message")
                .or_else(|| login_resp.get("msg"))
                .and_then(|v| v.as_str())
                .unwrap_or("Failed to log in to Arknights game server.");
            msg.to_string()
        })?
        .to_string();

    // 3. account/syncData -> live status, sanity, recruit, base, operators
    let sync_body = json!({ "platform": 1 });
    let sync_resp = http_post_json(
        &format!("{}/account/syncData", domains.gs),
        &sync_body.to_string(),
        &[("secret", &secret), ("seqnum", "2"), ("uid", &ak_uid)],
    )?;

    let user = sync_resp
        .get("user")
        .ok_or_else(|| "Arknights syncData did not return user profile".to_string())?;
    let status = user
        .get("status")
        .ok_or_else(|| "Missing status object in Arknights syncData".to_string())?;

    let nickname = status
        .get("nickName")
        .and_then(|v| v.as_str())
        .unwrap_or("Doctor")
        .to_string();
    let nick_num = status
        .get("nickNumber")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let display_nick = if nick_num.is_empty() {
        nickname
    } else {
        format!("{nickname}#{nick_num}")
    };

    let level = json_i64(status.get("level"));
    let base_ap = json_i64(status.get("ap"));
    let max_ap = json_i64(status.get("maxAp")).max(1);
    let last_ap_add_time = json_i64(status.get("lastApAddTime"));
    let now = now_unix_secs();
    let (current_ap, ap_recovery_sec) = project_ap(base_ap, max_ap, last_ap_add_time, now);

    let lmd = json_i64(status.get("gold"));
    let orundum = json_i64(status.get("diamondShard"));
    let paid_and_free = json_i64(status.get("payDiamond")) + json_i64(status.get("freeDiamond"));
    let originite_prime = if paid_and_free > 0 {
        paid_and_free
    } else {
        json_i64(status.get("androidDiamond")) + json_i64(status.get("iosDiamond"))
    };

    let operator_count = user
        .pointer("/troop/chars")
        .and_then(|v| v.as_object())
        .map(|m| m.len() as i64)
        .unwrap_or(0);

    // Recruitment slots
    let mut recruit_total = 0i64;
    let mut recruit_active = 0i64;
    let mut recruit_finished = 0i64;
    let mut recruit_has_top_op = false;
    let mut recruit_has_senior_op = false;
    if let Some(slots) = user
        .pointer("/recruit/normal/slots")
        .and_then(|v| v.as_object())
    {
        for slot in slots.values() {
            let state = json_i64(slot.get("state"));
            // state 0 = locked, 1 = idle, 2 = recruiting, 3 = ready to claim
            if state > 0 {
                recruit_total += 1;
            }
            if state == 1 || state == 2 {
                if let Some(tags) = slot.get("tags").and_then(|v| v.as_array()) {
                    for t in tags {
                        let tid = json_i64(Some(t));
                        if tid == 11 {
                            recruit_has_top_op = true;
                        } else if tid == 14 {
                            recruit_has_senior_op = true;
                        }
                    }
                }
            }
            if state == 2 {
                let real_finish = json_i64(slot.get("realFinishTs"));
                if real_finish > 0 && real_finish <= now {
                    recruit_finished += 1;
                } else {
                    recruit_active += 1;
                }
            } else if state == 3 {
                recruit_finished += 1;
            }
        }
    }

    // RIIC Base drones (labor)
    let labor_base = json_i64(user.pointer("/building/status/labor/value"));
    let labor_max = json_i64(user.pointer("/building/status/labor/maxValue")).max(200);
    let labor_last = json_i64(user.pointer("/building/status/labor/lastUpdateTime"));
    let labor_buff = user
        .pointer("/building/status/labor/buffSpeed")
        .and_then(|v| v.as_f64())
        .unwrap_or(0.0)
        .clamp(0.0, 5.0);
    let drones_gained = if labor_last > 0 {
        ((((now - labor_last).max(0)) as f64) * (1.0 + labor_buff) / 360.0).floor() as i64
    } else {
        0
    };
    let base_drones = (labor_base + drones_gained).min(labor_max);

    // Weekly Annihilation Orundum cap
    let weekly_orundum_current = json_i64(user.pointer("/campaignsV2/campaignCurrentFee"));
    let weekly_orundum_max = json_i64(user.pointer("/campaignsV2/campaignTotalFee")).max(1800);

    let account = ArknightsAccount {
        uid: ak_uid.clone(),
        channel_uid: stored.channel_uid.clone(),
        server: server.to_string(),
        server_name: server_display_name(server).to_string(),
        nickname: display_nick.clone(),
        level,
        email: stored.email.clone(),
    };

    let note = ArknightsNote {
        nickname: display_nick,
        uid: ak_uid,
        server_name: server_display_name(server).to_string(),
        level,
        current_ap,
        max_ap,
        ap_recovery_sec,
        last_ap_add_time,
        lmd,
        orundum,
        originite_prime,
        recruit_active,
        recruit_total,
        recruit_finished,
        operator_count,
        base_drones,
        base_drones_max: labor_max,
        weekly_orundum_current,
        weekly_orundum_max,
        projected_while_playing: false,
        recruit_has_top_op,
        recruit_has_senior_op,
    };

    // Also extract and persist rich ArknightsProfile from the exact same syncData response
    let profile = crate::skport_nikke_profile::parse_arknights_profile(
        &sync_resp,
        server_display_name(server),
        &note.uid,
    );
    if let Some(ref prof) = profile {
        crate::skport_nikke_profile::save_arknights_profile_cache(
            prof,
            &crate::runner::now_iso_like(),
        );
    }

    Ok((account, note, profile))
}

pub(crate) fn fetch_arknights_stamina_sync() -> Result<(i32, i32, String), String> {
    let mut stored = load_stored();
    if stored.channel_uid.is_empty() || stored.token.is_empty() {
        return Err("Arknights (Yostar Passport) is not connected".to_string());
    }
    if is_arknights_running_locally() {
        if let Some(cached) = stored.cached_note.clone() {
            let (cur, _) = project_ap(
                cached.current_ap,
                cached.max_ap,
                cached.last_ap_add_time,
                now_unix_secs(),
            );
            return Ok((cur as i32, cached.max_ap as i32, "Sanity".to_string()));
        }
        return Err("Arknights is open and no cached Sanity snapshot is available yet.".to_string());
    }
    let (account, note, _) = sync_live_account(&stored)?;
    stored.account = Some(account);
    stored.cached_note = Some(note.clone());
    stored.cached_at = crate::runner::now_iso_like();
    let _ = save_stored(&stored);
    Ok((note.current_ap as i32, note.max_ap as i32, "Sanity".to_string()))
}

/* ===========================
   PUBLIC SYNC API
=========================== */

pub fn get_arknights_status_sync() -> ArknightsStatus {
    let stored = load_stored();
    let connected = !stored.channel_uid.is_empty() && !stored.token.is_empty();
    ArknightsStatus {
        connected,
        account: if connected { stored.account } else { None },
    }
}

pub fn send_arknights_email_code_sync(
    email: String,
    server: Option<String>,
) -> Result<(), String> {
    let clean_email = email.trim().to_string();
    if !clean_email.contains('@') {
        return Err("Enter a valid Yostar account email address.".to_string());
    }
    let srv = normalize_server(server.as_deref());
    let mut stored = load_stored();
    stored.server = srv.to_string();
    stored.email = Some(clean_email.clone());
    ensure_device_ids(&mut stored);
    let _ = save_stored(&stored);

    let body = json!({
        "Account": clean_email,
        "Randstr": "",
        "Ticket": "",
    });
    request_yostarplat(srv, "yostar/send-code", &body, &stored.device_id)?;
    Ok(())
}

pub fn verify_arknights_email_code_sync(
    email: String,
    code: String,
    server: Option<String>,
) -> Result<ArknightsStatus, String> {
    let clean_email = email.trim().to_string();
    let clean_code = code.trim().to_string();
    if clean_email.is_empty() || clean_code.is_empty() {
        return Err("Enter both your email and the 6-digit verification code.".to_string());
    }
    let srv = normalize_server(server.as_deref());
    let mut stored = load_stored();
    stored.server = srv.to_string();
    stored.email = Some(clean_email.clone());
    ensure_device_ids(&mut stored);

    // Step 1: yostar/get-auth
    let auth_resp = request_yostarplat(
        srv,
        "yostar/get-auth",
        &json!({ "Account": clean_email, "Code": clean_code }),
        &stored.device_id,
    )?;
    let email_token = auth_resp
        .pointer("/Data/Token")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Invalid or expired verification code.".to_string())?
        .to_string();

    // Step 2: user/login -> permanent (channel_uid, token)
    let login_resp = request_yostarplat(
        srv,
        "user/login",
        &json!({
            "CheckAccount": 0,
            "Geetest": {
                "CaptchaID": Value::Null,
                "CaptchaOutput": Value::Null,
                "GenTime": Value::Null,
                "LotNumber": Value::Null,
                "PassToken": Value::Null,
            },
            "OpenID": clean_email,
            "Secret": "",
            "Token": email_token,
            "Type": "yostar",
            "UserName": clean_email,
        }),
        &stored.device_id,
    )?;

    let channel_uid = login_resp
        .pointer("/Data/UserInfo/ID")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Yostar login did not return a User ID.".to_string())?
        .to_string();
    let permanent_token = login_resp
        .pointer("/Data/UserInfo/Token")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Yostar login did not return a session token.".to_string())?
        .to_string();

    stored.channel_uid = channel_uid;
    stored.token = permanent_token;

    // Fetch live profile right away (unless game is currently open)
    if !is_arknights_running_locally() {
        if let Ok((account, note, _)) = sync_live_account(&stored) {
            stored.account = Some(account);
            stored.cached_note = Some(note);
            stored.cached_at = crate::runner::now_iso_like();
        }
    }
    save_stored(&stored)?;

    Ok(ArknightsStatus {
        connected: true,
        account: stored.account,
    })
}

pub fn save_arknights_token_sync(
    channel_uid: String,
    token: String,
    server: Option<String>,
) -> Result<ArknightsStatus, String> {
    let uid = channel_uid.trim().to_string();
    let tok = token.trim().to_string();
    if uid.is_empty() || tok.is_empty() {
        return Err("Both Yostar UID and Token are required.".to_string());
    }
    let srv = normalize_server(server.as_deref());
    let mut stored = load_stored();
    stored.server = srv.to_string();
    stored.channel_uid = uid;
    stored.token = tok;
    ensure_device_ids(&mut stored);

    let (account, note, _) = sync_live_account(&stored)?;
    stored.account = Some(account.clone());
    stored.cached_note = Some(note);
    stored.cached_at = crate::runner::now_iso_like();
    save_stored(&stored)?;

    Ok(ArknightsStatus {
        connected: true,
        account: Some(account),
    })
}

pub fn disconnect_arknights_sync() -> Result<(), String> {
    let path = config_path();
    if path.exists() {
        fs::remove_file(path)
            .map_err(|e| format!("Failed to remove Arknights config: {e}"))?;
    }
    crate::skport_nikke_profile::clear_arknights_profile_cache();
    Ok(())
}

pub fn fetch_arknights_notes_sync() -> ArknightsNotesResponse {
    let mut stored = load_stored();
    if stored.channel_uid.is_empty() || stored.token.is_empty() {
        return ArknightsNotesResponse {
            connected: false,
            fetched_at: String::new(),
            note: None,
            error: None,
        };
    }

    // Never kick an active Arknights PC client session — project Sanity from last sync instead
    if is_arknights_running_locally() {
        if let Some(mut cached) = stored.cached_note.clone() {
            let (cur, rec) = project_ap(
                cached.current_ap,
                cached.max_ap,
                cached.last_ap_add_time,
                now_unix_secs(),
            );
            cached.current_ap = cur;
            cached.ap_recovery_sec = rec;
            cached.projected_while_playing = true;
            return ArknightsNotesResponse {
                connected: true,
                fetched_at: if stored.cached_at.is_empty() {
                    crate::runner::now_iso_like()
                } else {
                    stored.cached_at
                },
                note: Some(cached),
                error: None,
            };
        }
        return ArknightsNotesResponse {
            connected: true,
            fetched_at: String::new(),
            note: None,
            error: Some(
                "Arknights is currently running — sync paused so your active session is not disconnected."
                    .to_string(),
            ),
        };
    }

    match sync_live_account(&stored) {
        Ok((account, note, _)) => {
            let now_str = crate::runner::now_iso_like();
            stored.account = Some(account);
            stored.cached_note = Some(note.clone());
            stored.cached_at = now_str.clone();
            let _ = save_stored(&stored);
            ArknightsNotesResponse {
                connected: true,
                fetched_at: now_str,
                note: Some(note),
                error: None,
            }
        }
        Err(err) => ArknightsNotesResponse {
            connected: true,
            fetched_at: stored.cached_at,
            note: stored.cached_note,
            error: Some(err),
        },
    }
}

pub fn fetch_arknights_profile_sync() -> crate::skport_nikke_profile::ArknightsProfileResponse {
    use crate::skport_nikke_profile::{
        load_arknights_profile_cache, ArknightsProfileResponse,
    };

    let mut stored = load_stored();
    if stored.channel_uid.is_empty() || stored.token.is_empty() {
        return ArknightsProfileResponse {
            connected: false,
            fetched_at: String::new(),
            profile: None,
            error: None,
        };
    }

    // Never kick an active Arknights PC session — serve cached profile when game is open
    if is_arknights_running_locally() {
        if let Some((fetched_at, mut profile)) = load_arknights_profile_cache() {
            profile.cached_while_playing = true;
            return ArknightsProfileResponse {
                connected: true,
                fetched_at,
                profile: Some(profile),
                error: None,
            };
        }
        return ArknightsProfileResponse {
            connected: true,
            fetched_at: String::new(),
            profile: None,
            error: Some(
                "Arknights is currently running — profile sync is paused so your active session is not disconnected."
                    .to_string(),
            ),
        };
    }

    match sync_live_account(&stored) {
        Ok((account, note, profile)) => {
            let now_str = crate::runner::now_iso_like();
            stored.account = Some(account);
            stored.cached_note = Some(note);
            stored.cached_at = now_str.clone();
            let _ = save_stored(&stored);
            if let Some(profile) = profile {
                return ArknightsProfileResponse {
                    connected: true,
                    fetched_at: now_str,
                    profile: Some(profile),
                    error: None,
                };
            }
            ArknightsProfileResponse {
                connected: true,
                fetched_at: now_str,
                profile: None,
                error: Some("Could not parse Arknights profile from syncData.".to_string()),
            }
        }
        Err(err) => {
            if let Some((fetched_at, profile)) = load_arknights_profile_cache() {
                return ArknightsProfileResponse {
                    connected: true,
                    fetched_at,
                    profile: Some(profile),
                    error: Some(err),
                };
            }
            ArknightsProfileResponse {
                connected: true,
                fetched_at: String::new(),
                profile: None,
                error: Some(err),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_hmac_sha1_and_yostar_header() {
        // RFC 2202 test vector 2: key = "Jefe", data = "what do ya want for nothing?"
        let mac = hmac_sha1_hex(b"Jefe", b"what do ya want for nothing?");
        assert_eq!(mac, "effcdf6ae5eb2fa2d27416d5f184df9c259a7c79");

        let header = build_yostarplat_auth_header(r#"{"Account":"a@b.c"}"#, "en", "dev-1", 1700000000);
        assert!(header.contains(r#""PID":"US-ARKNIGHTS""#));
        assert!(header.contains(r#""Sign":""#));

        let (cur, rec) = project_ap(100, 135, 1000, 1000 + 720);
        assert_eq!(cur, 102);
        assert_eq!(rec, 33 * 360);
    }
}
