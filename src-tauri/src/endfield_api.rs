use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

const GRYPHLINE_APP_CODE: &str = "6eb76d4e13aa36e6";
const SKPORT_PLATFORM: &str = "3";
const SKPORT_VNAME: &str = "1.0.0";
const SKPORT_APP_UA: &str =
    "Skport/0.7.0 (com.gryphline.skport; build:700089; Android 33; ) Okhttp/5.1.0";
const CRED_TTL_SECS: u64 = 25 * 60;

/* ===========================
   PURE-RUST SHA-256 & HMAC-SHA256
=========================== */

const SHA256_K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

fn sha256(data: &[u8]) -> [u8; 32] {
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];

    let bit_len = (data.len() as u64) * 8;
    let mut msg = Vec::with_capacity(data.len() + 72);
    msg.extend_from_slice(data);
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0x00);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in msg.chunks_exact(64) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let t1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(SHA256_K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let t2 = s0.wrapping_add(maj);

            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(t1);
            d = c;
            c = b;
            b = a;
            a = t1.wrapping_add(t2);
        }

        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
        h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g);
        h[7] = h[7].wrapping_add(hh);
    }

    let mut out = [0u8; 32];
    for (i, word) in h.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

fn hmac_sha256_hex(key: &[u8], msg: &[u8]) -> String {
    let mut key_block = [0u8; 64];
    if key.len() > 64 {
        let digest = sha256(key);
        key_block[..32].copy_from_slice(&digest);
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
    let inner_hash = sha256(&inner);

    let mut outer = Vec::with_capacity(64 + 32);
    outer.extend_from_slice(&opad);
    outer.extend_from_slice(&inner_hash);
    let final_hash = sha256(&outer);

    let mut hex = String::with_capacity(64);
    for b in final_hash {
        hex.push_str(&format!("{:02x}", b));
    }
    hex
}

fn generate_sign_v2(path: &str, body_or_query: &str, timestamp: &str, salt: &str) -> String {
    let header_json = format!(
        r#"{{"platform":"{}","timestamp":"{}","dId":"","vName":"{}"}}"#,
        SKPORT_PLATFORM, timestamp, SKPORT_VNAME
    );
    let payload = format!("{path}{body_or_query}{timestamp}{header_json}");
    let hmac_hex = hmac_sha256_hex(salt.as_bytes(), payload.as_bytes());
    format!("{:x}", md5::compute(hmac_hex.as_bytes()))
}

fn generate_sign_v1(timestamp: &str, cred: &str) -> String {
    format!("{:x}", md5::compute(format!("timestamp={timestamp}&cred={cred}")))
}

fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 3);
    for &b in input.as_bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex_str) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(v) = u8::from_str_radix(hex_str, 16) {
                    out.push(v);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn extract_account_token(raw: &str) -> String {
    let extracted = crate::browser_login::extract_cookie_header(raw);
    let trimmed = extracted.trim().trim_matches('"').trim_matches('\'');
    // Accept full Cookie string (or cURL / Request Headers) containing ACCOUNT_TOKEN=... or a bare token
    if trimmed.contains("ACCOUNT_TOKEN=") || trimmed.contains("account_token=") {
        for part in trimmed.split(';') {
            let p = part.trim();
            if let Some(val) = p
                .strip_prefix("ACCOUNT_TOKEN=")
                .or_else(|| p.strip_prefix("account_token="))
            {
                let v = val.trim().trim_matches('"');
                return percent_decode(v);
            }
        }
    }
    percent_decode(trimmed)
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/* ===========================
   DATA TYPES & STORAGE
=========================== */

fn storage_path() -> PathBuf {
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(r"C:\Automation"));
    base.join("Halcyon").join("skport.json")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndfieldAccount {
    pub role_id: String,
    pub server_id: String,
    pub server_name: String,
    pub nickname: String,
    pub level: i32,
    pub sk_game_role: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredSkport {
    account_token: String,
    #[serde(default)]
    cred: String,
    #[serde(default)]
    salt: String,
    #[serde(default)]
    user_id: String,
    #[serde(default)]
    obtained_at: u64,
    #[serde(default)]
    accounts: Vec<EndfieldAccount>,
    #[serde(default)]
    selected_role_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndfieldStatus {
    pub connected: bool,
    pub accounts: Vec<EndfieldAccount>,
    pub selected_role_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndfieldNote {
    pub nickname: String,
    pub server_name: String,
    pub level: i32,
    pub world_level: i32,
    pub current_sanity: i32,
    pub max_sanity: i32,
    pub sanity_recovery_sec: i64,
    pub daily_activation: i32,
    pub max_daily_activation: i32,
    pub bp_level: i32,
    pub bp_max_level: i32,
    pub char_count: i32,
    pub weapon_count: i32,
    pub spaceship_rooms: i32,
    pub attendance_done: bool,
    pub attendance_days: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndfieldNotesResponse {
    pub connected: bool,
    pub fetched_at: String,
    pub note: Option<EndfieldNote>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndfieldAttendanceResult {
    pub success: bool,
    pub already_claimed: bool,
    pub message: String,
    pub awards: Vec<String>,
}

/// Load SKPort credentials with `account_token`, `cred` and `salt` decrypted. Legacy
/// plaintext values are re-saved sealed. An undecryptable `account_token` reads as "not
/// connected"; an undecryptable `cred`/`salt` is blanked so it is re-granted from the token.
fn load_stored() -> Option<StoredSkport> {
    let raw = fs::read_to_string(storage_path()).ok()?;
    let mut stored: StoredSkport = serde_json::from_str(&raw).ok()?;
    let mut migrate = match crate::security::unseal_secret(&mut stored.account_token) {
        Ok(m) => m,
        Err(e) => {
            eprintln!("[SKPort] {e}");
            return None;
        }
    };
    for (label, field) in [("cred", &mut stored.cred), ("salt", &mut stored.salt)] {
        match crate::security::unseal_secret(field) {
            Ok(m) => migrate |= m,
            Err(e) => eprintln!("[SKPort] Session {label}: {e}"),
        }
    }
    if migrate {
        if let Err(e) = save_stored(&stored) {
            eprintln!("[SKPort] Could not migrate saved credentials to encrypted storage: {e}");
        }
    }
    Some(stored)
}

/// Persist SKPort credentials with `account_token`, `cred` and `salt` sealed via DPAPI.
fn save_stored(stored: &StoredSkport) -> Result<(), String> {
    let path = storage_path();
    let mut sealed = stored.clone();
    sealed.account_token = crate::security::seal_secret(&stored.account_token)?;
    sealed.cred = crate::security::seal_secret(&stored.cred)?;
    sealed.salt = crate::security::seal_secret(&stored.salt)?;
    let json_str = serde_json::to_string_pretty(&sealed)
        .map_err(|e| format!("Failed to serialize SKPort config: {e}"))?;
    crate::http_client::atomic_write(&path, json_str.as_bytes())
        .map_err(|e| format!("Failed to save SKPort credentials: {e}"))
}

fn resolve_account<'a>(stored: &'a StoredSkport) -> Option<&'a EndfieldAccount> {
    if let Some(sel) = &stored.selected_role_id {
        if let Some(found) = stored.accounts.iter().find(|a| &a.role_id == sel) {
            return Some(found);
        }
    }
    stored.accounts.iter().max_by_key(|a| a.level)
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

/* ===========================
   HTTP & OAUTH HELPERS
=========================== */

fn curl_json(
    method: &str,
    url: &str,
    headers: &[(&str, String)],
    body: Option<&str>,
) -> Result<Value, String> {
    let hdr_refs: Vec<(&str, &str)> = headers.iter().map(|(k, v)| (*k, v.as_str())).collect();
    let resp = match (method, body) {
        ("POST", Some(b)) => crate::http_client::post_json(url, &hdr_refs, b, 10),
        ("POST", None) => crate::http_client::post_empty(url, &hdr_refs, 10),
        _ => crate::http_client::get(url, &hdr_refs, 10),
    }
    .map_err(|e| format!("Failed to reach SKPort/Gryphline: {e}"))?;

    serde_json::from_slice::<Value>(&resp.body)
        .map_err(|e| format!("Invalid JSON response from SKPort: {e}"))
}

fn perform_oauth(account_token: &str) -> Result<(String, String, String), String> {
    // 1. Validate ACCOUNT_TOKEN
    let basic_url = format!(
        "https://as.gryphline.com/user/info/v1/basic?token={}",
        percent_encode(account_token)
    );
    let basic = curl_json(
        "GET",
        &basic_url,
        &[
            ("Content-Type", "application/json".to_string()),
            ("Accept", "application/json".to_string()),
        ],
        None,
    )?;
    if basic.get("status").and_then(|v| v.as_i64()).unwrap_or(-1) != 0 {
        let msg = basic
            .get("msg")
            .and_then(|v| v.as_str())
            .unwrap_or("Invalid or expired ACCOUNT_TOKEN");
        return Err(format!("Gryphline auth failed: {msg}"));
    }

    // 2. Grant OAuth code
    let grant_body = json!({
        "token": account_token,
        "appCode": GRYPHLINE_APP_CODE,
        "type": 0
    })
    .to_string();
    let grant = curl_json(
        "POST",
        "https://as.gryphline.com/user/oauth2/v2/grant",
        &[
            ("Content-Type", "application/json".to_string()),
            ("Accept", "application/json".to_string()),
        ],
        Some(&grant_body),
    )?;
    let code = grant
        .get("data")
        .and_then(|d| d.get("code"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            let msg = grant
                .get("msg")
                .and_then(|v| v.as_str())
                .unwrap_or("Failed to obtain OAuth grant code");
            format!("Gryphline OAuth grant failed: {msg}")
        })?
        .to_string();

    // 3. Exchange grant code for SKPort cred + signing salt
    let cred_body = json!({
        "code": code,
        "kind": 1
    })
    .to_string();
    let cred_resp = curl_json(
        "POST",
        "https://zonai.skport.com/web/v1/user/auth/generate_cred_by_code",
        &[
            ("Content-Type", "application/json".to_string()),
            ("Accept", "application/json".to_string()),
            ("platform", SKPORT_PLATFORM.to_string()),
            ("Origin", "https://www.skport.com".to_string()),
            ("Referer", "https://www.skport.com/".to_string()),
        ],
        Some(&cred_body),
    )?;
    if cred_resp.get("code").and_then(|v| v.as_i64()).unwrap_or(-1) != 0 {
        let msg = cred_resp
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or("SKPort cred exchange failed");
        return Err(format!("SKPort auth failed: {msg}"));
    }

    let data = cred_resp.get("data").unwrap_or(&Value::Null);
    let cred = data
        .get("cred")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let salt = data
        .get("token")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let user_id = data
        .get("userId")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    if cred.is_empty() || salt.is_empty() {
        return Err("SKPort did not return a valid cred/salt pair".to_string());
    }

    Ok((cred, salt, user_id))
}

fn ensure_fresh_creds(stored: &mut StoredSkport, force: bool) -> Result<(), String> {
    let now = now_unix_secs();
    let fresh = !force
        && !stored.cred.is_empty()
        && !stored.salt.is_empty()
        && now.saturating_sub(stored.obtained_at) < CRED_TTL_SECS;
    if fresh {
        return Ok(());
    }
    let (cred, salt, user_id) = perform_oauth(&stored.account_token)?;
    stored.cred = cred;
    stored.salt = salt;
    stored.user_id = user_id;
    stored.obtained_at = now;
    let _ = save_stored(stored);
    Ok(())
}

fn skport_request(
    method: &str,
    path: &str,
    query: &str,
    body: Option<&str>,
    cred: &str,
    salt: &str,
    sk_game_role: Option<&str>,
    use_v2: bool,
) -> Result<Value, String> {
    let ts = now_unix_secs().to_string();
    let sign_body = if let Some(b) = body { b } else { query };
    let sign = if use_v2 && !salt.is_empty() {
        generate_sign_v2(path, sign_body, &ts, salt)
    } else {
        generate_sign_v1(&ts, cred)
    };

    let url = if query.is_empty() {
        format!("https://zonai.skport.com{path}")
    } else {
        format!("https://zonai.skport.com{path}?{query}")
    };

    let mut headers: Vec<(&str, String)> = vec![
        ("Content-Type", "application/json".to_string()),
        ("Accept", "application/json".to_string()),
        ("cred", cred.to_string()),
        ("platform", SKPORT_PLATFORM.to_string()),
        ("timestamp", ts),
        ("vname", SKPORT_VNAME.to_string()),
        ("sign", sign),
        ("sk-language", "en".to_string()),
        ("User-Agent", SKPORT_APP_UA.to_string()),
        ("Origin", "https://game.skport.com".to_string()),
        ("Referer", "https://game.skport.com/".to_string()),
    ];
    if let Some(role) = sk_game_role {
        headers.push(("sk-game-role", role.to_string()));
    }

    curl_json(method, &url, &headers, body)
}

fn fetch_bound_accounts(cred: &str, salt: &str) -> Result<Vec<EndfieldAccount>, String> {
    let resp = skport_request(
        "GET",
        "/api/v1/game/player/binding",
        "",
        None,
        cred,
        salt,
        None,
        true,
    )?;
    let code = resp.get("code").and_then(|v| v.as_i64()).unwrap_or(-1);
    if code != 0 {
        let msg = resp
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or("Failed to fetch bound Endfield roles");
        return Err(format!("SKPort binding error ({code}): {msg}"));
    }

    let list = resp
        .get("data")
        .and_then(|d| d.get("list"))
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let mut accounts: Vec<EndfieldAccount> = Vec::new();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();

    for app in list {
        let app_code = app.get("appCode").and_then(|v| v.as_str()).unwrap_or("");
        if !app_code.eq_ignore_ascii_case("endfield") {
            continue;
        }
        let bindings = app
            .get("bindingList")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();

        for binding in bindings {
            let mut role_candidates: Vec<Value> = Vec::new();
            if let Some(roles) = binding.get("roles").and_then(|v| v.as_array()) {
                role_candidates.extend(roles.iter().cloned());
            }
            if let Some(def) = binding.get("defaultRole") {
                if def.is_object() {
                    role_candidates.push(def.clone());
                }
            }
            if role_candidates.is_empty() && binding.get("uid").is_some() {
                role_candidates.push(binding.clone());
            }

            for r in role_candidates {
                let role_id = r
                    .get("roleId")
                    .or_else(|| r.get("uid"))
                    .and_then(|v| {
                        v.as_str()
                            .map(|s| s.to_string())
                            .or_else(|| v.as_i64().map(|n| n.to_string()))
                    })
                    .unwrap_or_default();
                if role_id.is_empty() {
                    continue;
                }
                let server_id = r
                    .get("serverId")
                    .and_then(|v| {
                        v.as_str()
                            .map(|s| s.to_string())
                            .or_else(|| v.as_i64().map(|n| n.to_string()))
                    })
                    .unwrap_or_else(|| "2".to_string());
                let key = format!("{role_id}_{server_id}");
                if !seen.insert(key) {
                    continue;
                }
                let nickname = r
                    .get("nickname")
                    .or_else(|| r.get("nickName"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("Endministrator")
                    .to_string();
                let server_name = r
                    .get("serverName")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Global")
                    .to_string();
                let level = parse_i32(&r, "level");
                let sk_game_role = format!("3_{role_id}_{server_id}");

                accounts.push(EndfieldAccount {
                    role_id,
                    server_id,
                    server_name,
                    nickname,
                    level,
                    sk_game_role,
                });
            }
        }
    }

    if accounts.is_empty() {
        return Err(
            "No Arknights: Endfield roles found on this SKPort account. Log into SKPort and bind your Endfield character first."
                .to_string(),
        );
    }

    Ok(accounts)
}

fn fetch_attendance_status(cred: &str, salt: &str, sk_game_role: &str) -> (bool, i32) {
    let resp = skport_request(
        "GET",
        "/web/v1/game/endfield/attendance",
        "",
        None,
        cred,
        salt,
        Some(sk_game_role),
        false,
    );
    let Ok(val) = resp else {
        return (false, 0);
    };
    if val.get("code").and_then(|v| v.as_i64()).unwrap_or(-1) != 0 {
        return (false, 0);
    }
    let data = val.get("data").unwrap_or(&Value::Null);
    let has_today = data
        .get("hasToday")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let days = data
        .get("calendar")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter(|item| item.get("done").and_then(|b| b.as_bool()).unwrap_or(false))
                .count() as i32
        })
        .unwrap_or(0);
    (has_today, days)
}

fn fetch_card_and_attendance(
    stored: &mut StoredSkport,
    include_attendance: bool,
) -> Result<(EndfieldAccount, Value, bool, i32), String> {
    ensure_fresh_creds(stored, false)?;
    let acc = resolve_account(stored)
        .cloned()
        .ok_or_else(|| "No Endfield role linked on this SKPort account".to_string())?;

    let (mut resp, mut attendance) = if include_attendance {
        let cred = stored.cred.as_str();
        let salt = stored.salt.as_str();
        let role = acc.sk_game_role.as_str();
        std::thread::scope(|s| {
            let h_card = s.spawn(|| {
                skport_request(
                    "GET",
                    "/api/v1/game/endfield/card/detail",
                    "",
                    None,
                    cred,
                    salt,
                    Some(role),
                    true,
                )
            });
            let h_att = s.spawn(|| fetch_attendance_status(cred, salt, role));
            (
                h_card
                    .join()
                    .unwrap_or_else(|_| Err("SKPort card thread panicked".to_string())),
                h_att.join().unwrap_or((false, 0)),
            )
        })
    } else {
        let r = skport_request(
            "GET",
            "/api/v1/game/endfield/card/detail",
            "",
            None,
            &stored.cred,
            &stored.salt,
            Some(&acc.sk_game_role),
            true,
        );
        (r, (false, 0))
    };

    let mut resp_val = resp?;
    // Retry once with freshly refreshed OAuth credentials if SKPort signals expired/unauthorized
    let mut code = resp_val.get("code").and_then(|v| v.as_i64()).unwrap_or(-1);
    if code == 10001 || code == 10002 || code == 401 || code == 403 {
        ensure_fresh_creds(stored, true)?;
        if include_attendance {
            let cred = stored.cred.as_str();
            let salt = stored.salt.as_str();
            let role = acc.sk_game_role.as_str();
            let (retry_card, retry_att) = std::thread::scope(|s| {
                let h_card = s.spawn(|| {
                    skport_request(
                        "GET",
                        "/api/v1/game/endfield/card/detail",
                        "",
                        None,
                        cred,
                        salt,
                        Some(role),
                        true,
                    )
                });
                let h_att = s.spawn(|| fetch_attendance_status(cred, salt, role));
                (
                    h_card
                        .join()
                        .unwrap_or_else(|_| Err("SKPort card thread panicked".to_string())),
                    h_att.join().unwrap_or((false, 0)),
                )
            });
            resp = retry_card;
            attendance = retry_att;
        } else {
            resp = skport_request(
                "GET",
                "/api/v1/game/endfield/card/detail",
                "",
                None,
                &stored.cred,
                &stored.salt,
                Some(&acc.sk_game_role),
                true,
            );
        }
        resp_val = resp?;
        code = resp_val.get("code").and_then(|v| v.as_i64()).unwrap_or(-1);
    }

    if code != 0 {
        let msg = resp_val
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or("SKPort API error");
        return Err(format!("SKPort error ({code}): {msg}"));
    }

    let detail = resp_val
        .get_mut("data")
        .and_then(|d| d.get_mut("detail"))
        .map(Value::take)
        .filter(|v| !v.is_null())
        .ok_or_else(|| "SKPort returned an empty Endfield card payload".to_string())?;

    Ok((acc, detail, attendance.0, attendance.1))
}

fn fetch_card_detail_sync(stored: &mut StoredSkport) -> Result<EndfieldNote, String> {
    let (acc, detail, attendance_done, attendance_days) =
        fetch_card_and_attendance(stored, true)?;
    let base = detail.get("base").unwrap_or(&Value::Null);
    let dungeon = detail.get("dungeon").unwrap_or(&Value::Null);
    let daily = detail.get("dailyMission").unwrap_or(&Value::Null);
    let bp = detail.get("bpSystem").unwrap_or(&Value::Null);
    let spaceship_rooms = detail
        .get("spaceShip")
        .and_then(|s| s.get("rooms"))
        .and_then(|r| r.as_array())
        .map(|a| a.len() as i32)
        .unwrap_or(0);

    let cur_sanity = parse_i32(dungeon, "curStamina");
    let max_sanity = parse_i32(dungeon, "maxStamina").max(240);
    let max_ts = parse_i64(dungeon, "maxTs");
    let now = now_unix_secs() as i64;
    let sanity_recovery_sec = if cur_sanity >= max_sanity || max_ts <= now {
        0
    } else {
        max_ts - now
    };

    Ok(EndfieldNote {
        nickname: base
            .get("name")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(&acc.nickname)
            .to_string(),
        server_name: base
            .get("serverName")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(&acc.server_name)
            .to_string(),
        level: parse_i32(base, "level").max(acc.level),
        world_level: parse_i32(base, "worldLevel"),
        current_sanity: cur_sanity,
        max_sanity,
        sanity_recovery_sec,
        daily_activation: parse_i32(daily, "dailyActivation"),
        max_daily_activation: parse_i32(daily, "maxDailyActivation").max(100),
        bp_level: parse_i32(bp, "curLevel"),
        bp_max_level: parse_i32(bp, "maxLevel").max(60),
        char_count: parse_i32(base, "charNum"),
        weapon_count: parse_i32(base, "weaponNum"),
        spaceship_rooms,
        attendance_done,
        attendance_days,
    })
}

pub fn fetch_endfield_profile_sync() -> crate::skport_nikke_profile::EndfieldProfileResponse {
    use crate::skport_nikke_profile::{parse_endfield_profile, EndfieldProfileResponse};

    let now = crate::runner::now_iso_like();
    let Some(mut stored) = load_stored() else {
        return EndfieldProfileResponse {
            connected: false,
            fetched_at: now,
            profile: None,
            error: None,
        };
    };
    if stored.account_token.trim().is_empty() {
        return EndfieldProfileResponse {
            connected: false,
            fetched_at: now,
            profile: None,
            error: None,
        };
    }

    match fetch_card_and_attendance(&mut stored, true) {
        Ok((acc, detail, attendance_done, attendance_days)) => {
            let profile = parse_endfield_profile(
                &detail,
                &acc.role_id,
                &acc.nickname,
                &acc.server_name,
                acc.level,
                attendance_done,
                attendance_days,
            );
            EndfieldProfileResponse {
                connected: true,
                fetched_at: now,
                profile: Some(profile),
                error: None,
            }
        }
        Err(err) => EndfieldProfileResponse {
            connected: true,
            fetched_at: now,
            profile: None,
            error: Some(err),
        },
    }
}

pub(crate) fn fetch_endfield_stamina_sync() -> Result<(i32, i32, String), String> {
    let mut stored =
        load_stored().ok_or_else(|| "SKPort (Endfield) is not connected".to_string())?;
    let (_acc, detail, _, _) = fetch_card_and_attendance(&mut stored, false)?;
    let dungeon = detail.get("dungeon").unwrap_or(&Value::Null);
    let cur_sanity = parse_i32(dungeon, "curStamina");
    let max_sanity = parse_i32(dungeon, "maxStamina").max(240);
    Ok((cur_sanity, max_sanity, "Sanity".to_string()))
}

/* ===========================
   PUBLIC SYNC API
=========================== */

pub fn get_endfield_status_sync() -> EndfieldStatus {
    match load_stored() {
        Some(stored) => {
            let selected = stored
                .selected_role_id
                .clone()
                .or_else(|| resolve_account(&stored).map(|a| a.role_id.clone()));
            EndfieldStatus {
                connected: !stored.account_token.trim().is_empty(),
                accounts: stored.accounts,
                selected_role_id: selected,
            }
        }
        None => EndfieldStatus {
            connected: false,
            accounts: Vec::new(),
            selected_role_id: None,
        },
    }
}

pub fn save_endfield_token_sync(token: String) -> Result<EndfieldStatus, String> {
    let account_token = extract_account_token(&token);
    if account_token.is_empty() {
        return Err("Please paste your SKPort ACCOUNT_TOKEN or Cookie string.".to_string());
    }

    let (cred, salt, user_id) = perform_oauth(&account_token)?;
    let accounts = fetch_bound_accounts(&cred, &salt)?;
    let selected_role_id = accounts
        .iter()
        .max_by_key(|a| a.level)
        .map(|a| a.role_id.clone());

    let stored = StoredSkport {
        account_token,
        cred,
        salt,
        user_id,
        obtained_at: now_unix_secs(),
        accounts: accounts.clone(),
        selected_role_id: selected_role_id.clone(),
    };
    save_stored(&stored)?;

    Ok(EndfieldStatus {
        connected: true,
        accounts,
        selected_role_id,
    })
}

pub fn set_endfield_account_sync(role_id: String) -> Result<EndfieldStatus, String> {
    let mut stored =
        load_stored().ok_or_else(|| "SKPort (Endfield) is not connected".to_string())?;
    if !stored.accounts.iter().any(|a| a.role_id == role_id) {
        return Err("Selected Endfield role not found".to_string());
    }
    stored.selected_role_id = Some(role_id.clone());
    save_stored(&stored)?;

    Ok(EndfieldStatus {
        connected: true,
        accounts: stored.accounts,
        selected_role_id: Some(role_id),
    })
}

pub fn disconnect_endfield_sync() -> Result<(), String> {
    let path = storage_path();
    if path.exists() {
        fs::remove_file(&path)
            .map_err(|e| format!("Failed to remove SKPort credentials: {e}"))?;
    }
    Ok(())
}

pub fn fetch_endfield_notes_sync() -> EndfieldNotesResponse {
    let Some(mut stored) = load_stored() else {
        return EndfieldNotesResponse {
            connected: false,
            fetched_at: String::new(),
            note: None,
            error: None,
        };
    };

    let fetched_at = now_unix_secs().to_string();
    match fetch_card_detail_sync(&mut stored) {
        Ok(note) => EndfieldNotesResponse {
            connected: true,
            fetched_at,
            note: Some(note),
            error: None,
        },
        Err(err) => EndfieldNotesResponse {
            connected: true,
            fetched_at,
            note: None,
            error: Some(err),
        },
    }
}

pub fn claim_endfield_attendance_sync() -> Result<EndfieldAttendanceResult, String> {
    let mut stored =
        load_stored().ok_or_else(|| "SKPort (Endfield) is not connected".to_string())?;
    ensure_fresh_creds(&mut stored, false)?;
    let acc = resolve_account(&stored)
        .cloned()
        .ok_or_else(|| "No Endfield role linked".to_string())?;

    let resp = skport_request(
        "POST",
        "/web/v1/game/endfield/attendance",
        "",
        None,
        &stored.cred,
        &stored.salt,
        Some(&acc.sk_game_role),
        true,
    )?;

    let code = resp.get("code").and_then(|v| v.as_i64()).unwrap_or(-1);
    let msg = resp
        .get("message")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    if code == 10001 || msg.to_lowercase().contains("already") {
        return Ok(EndfieldAttendanceResult {
            success: true,
            already_claimed: true,
            message: "Already checked in on SKPort today.".to_string(),
            awards: Vec::new(),
        });
    }

    if code != 0 {
        return Err(format!(
            "SKPort check-in failed ({code}): {}",
            if msg.is_empty() { "Unknown error" } else { &msg }
        ));
    }

    let mut awards = Vec::new();
    if let Some(arr) = resp
        .get("data")
        .and_then(|d| d.get("awardIds"))
        .and_then(|v| v.as_array())
    {
        let map = resp
            .get("data")
            .and_then(|d| d.get("resourceInfoMap"))
            .and_then(|v| v.as_object());
        for item in arr {
            let id = item.get("id").and_then(|v| v.as_str()).unwrap_or("");
            if let Some(info) = map.and_then(|m| m.get(id)) {
                let name = info.get("name").and_then(|v| v.as_str()).unwrap_or("Reward");
                let count = info.get("count").and_then(|v| v.as_i64()).unwrap_or(1);
                awards.push(format!("{name} ×{count}"));
            }
        }
    }

    Ok(EndfieldAttendanceResult {
        success: true,
        already_claimed: false,
        message: if awards.is_empty() {
            "Checked in on SKPort!".to_string()
        } else {
            format!("Checked in! Received {}", awards.join(", "))
        },
        awards,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sha256_and_hmac() {
        // Known FIPS 180-4 vector for "abc"
        let h = sha256(b"abc");
        let hex: String = h.iter().map(|b| format!("{:02x}", b)).collect();
        assert_eq!(
            hex,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        // RFC 4231 Test Case 2: key="Jefe", data="what do ya want for nothing?"
        assert_eq!(
            hmac_sha256_hex(b"Jefe", b"what do ya want for nothing?"),
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
    }

    #[test]
    fn test_extract_token() {
        assert_eq!(
            extract_account_token("foo=1; ACCOUNT_TOKEN=abc%2B123; bar=2"),
            "abc+123"
        );
        assert_eq!(extract_account_token("rawTokenValue"), "rawTokenValue");
    }
}
