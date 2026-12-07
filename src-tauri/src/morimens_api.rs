use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::http_client::swr_cache;

const EREMORA_BASE: &str = "https://eremora.com";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MorimensAccount {
    pub uid: String,
    pub name: String,
    pub level: i64,
    pub note: String,
    pub avatar_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MorimensStatus {
    pub connected: bool,
    pub account: Option<MorimensAccount>,
    #[serde(default)]
    pub accounts: Vec<MorimensAccount>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MorimensTalent {
    pub kind: String,
    pub level: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MorimensEnlightenmentNode {
    pub name: String,
    pub desc: String,
    pub unlocked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MorimensCardSlot {
    pub name: String,
    pub cost: Option<i64>,
    pub level: i64,
    pub desc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MorimensAwakener {
    pub id: i64,
    pub name: String,
    pub level: i64,
    pub potency_level: i64,
    pub rarity: String,
    pub realm: String,
    pub role: String,
    pub image_url: String,
    pub mini_url: String,
    pub enlight_unlocked: i64,
    pub enlight_total: i64,
    pub talents: Vec<MorimensTalent>,
    pub enlightenment: Vec<MorimensEnlightenmentNode>,
    pub cards: Vec<MorimensCardSlot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MorimensStatEntry {
    pub key: String,
    pub label: String,
    pub value: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MorimensStoryProgress {
    pub key: String,
    pub label: String,
    pub code: String,
    pub stage: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MorimensChallengeStage {
    pub name: String,
    pub score: i64,
    pub rec_level: Option<i64>,
    pub keeper_skill: String,
    pub team: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MorimensChallengeCycle {
    pub id: String,
    pub name: String,
    pub subtitle: String,
    pub period: Option<i64>,
    pub end_time: i64,
    pub ends_in: i64,
    pub career_best: Option<i64>,
    pub latest_score: Option<i64>,
    pub latest_stages: Option<i64>,
    pub latest_label: String,
    pub keeper_skill: String,
    pub latest_team: Vec<String>,
    pub stages: Vec<MorimensChallengeStage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MorimensProfile {
    pub uid: String,
    pub name: String,
    pub raw_name: String,
    pub name_color: Option<String>,
    pub level: i64,
    pub note: String,
    pub birthday: String,
    pub collection_count: i64,
    pub last_online: i64,
    pub avatar_name: String,
    pub avatar_url: String,
    pub frame_name: String,
    pub frame_url: String,
    pub likes: i64,
    pub visitors: i64,
    pub following: i64,
    pub assists: i64,
    pub followers: i64,
    pub showcase: Option<MorimensAwakener>,
    pub teams: Vec<MorimensAwakener>,
    pub stats: Vec<MorimensStatEntry>,
    pub extra_progress: Vec<MorimensStatEntry>,
    pub story: Vec<MorimensStoryProgress>,
    pub challenges: Vec<MorimensChallengeCycle>,
    #[serde(default)]
    pub team_avatars: HashMap<String, String>,
    pub eremora_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MorimensNotesResponse {
    pub connected: bool,
    pub fetched_at: String,
    pub profile: Option<MorimensProfile>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct StoredMorimens {
    uid: String,
    account: Option<MorimensAccount>,
    #[serde(default)]
    accounts: Vec<MorimensAccount>,
}

impl StoredMorimens {
    fn normalize(&mut self) {
        self.uid = self.uid.trim().to_string();

        // Deduplicate saved accounts by UID while preserving insertion order and dropping blank UIDs
        let mut deduped: Vec<MorimensAccount> = Vec::with_capacity(self.accounts.len());
        for mut acc in self.accounts.drain(..) {
            let trimmed_uid = acc.uid.trim().to_string();
            if trimmed_uid.is_empty() {
                continue;
            }
            acc.uid = trimmed_uid;
            if let Some(existing) = deduped.iter_mut().find(|a| a.uid == acc.uid) {
                *existing = acc;
            } else {
                deduped.push(acc);
            }
        }
        self.accounts = deduped;

        // Migrate / seed legacy single-account JSON into `accounts`
        if let Some(ref mut acc) = self.account {
            acc.uid = acc.uid.trim().to_string();
            if !acc.uid.is_empty() && !self.accounts.iter().any(|a| a.uid == acc.uid) {
                self.accounts.push(acc.clone());
            }
            if self.uid.is_empty() && !acc.uid.is_empty() {
                self.uid = acc.uid.clone();
            }
        }

        // Backfill active `account` from `accounts` if active `uid` is present
        if !self.uid.is_empty() && self.account.is_none() {
            if let Some(found) = self.accounts.iter().find(|a| a.uid == self.uid).cloned() {
                self.account = Some(found);
            }
        }
    }

    fn upsert_account(&mut self, mut account: MorimensAccount, make_active: bool) {
        self.normalize();
        account.uid = account.uid.trim().to_string();
        if let Some(existing) = self.accounts.iter_mut().find(|a| a.uid == account.uid) {
            *existing = account.clone();
        } else if !account.uid.is_empty() {
            self.accounts.push(account.clone());
        }
        if make_active {
            self.uid = account.uid.clone();
            self.account = Some(account);
        } else if self.uid == account.uid {
            self.account = Some(account);
        }
    }

    fn select_uid(&mut self, raw_uid: &str) -> Result<(), String> {
        self.normalize();
        let target = raw_uid.trim();
        let found = self
            .accounts
            .iter()
            .find(|a| a.uid == target)
            .cloned()
            .ok_or_else(|| format!("Saved Morimens profile with UID {target} was not found."))?;
        self.uid = found.uid.clone();
        self.account = Some(found);
        Ok(())
    }

    fn remove_uid(&mut self, raw_uid: &str) -> Result<(), String> {
        self.normalize();
        let target = raw_uid.trim();
        let before_len = self.accounts.len();
        self.accounts.retain(|a| a.uid != target);
        let removed_any = self.accounts.len() != before_len || self.uid == target;
        if !removed_any {
            return Err(format!("Saved Morimens profile with UID {target} was not found."));
        }
        if self.uid == target {
            if let Some(next) = self.accounts.first().cloned() {
                self.uid = next.uid.clone();
                self.account = Some(next);
            } else {
                self.uid.clear();
                self.account = None;
            }
        }
        Ok(())
    }

    fn to_status(&self) -> MorimensStatus {
        if self.uid.trim().is_empty() {
            return MorimensStatus {
                connected: false,
                account: None,
                accounts: self.accounts.clone(),
            };
        }
        MorimensStatus {
            connected: true,
            account: self.account.clone(),
            accounts: self.accounts.clone(),
        }
    }
}

fn config_path() -> PathBuf {
    let base = std::env::var("APPDATA").unwrap_or_else(|_| r"C:\Automation".to_string());
    PathBuf::from(base).join("Halcyon").join("morimens.json")
}

fn load_stored() -> StoredMorimens {
    let path = config_path();
    let mut stored: StoredMorimens = fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    stored.normalize();
    stored
}

fn save_stored(data: &StoredMorimens) -> Result<(), String> {
    let path = config_path();
    let text = serde_json::to_string_pretty(data)
        .map_err(|e| format!("Failed to serialize Morimens config: {e}"))?;
    crate::http_client::atomic_write(&path, text.as_bytes())
        .map_err(|e| format!("Failed to write Morimens config: {e}"))
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Accept either a raw UID ("101498467") or an Eremora profile URL ("https://eremora.com/u/101498467").
/// Accepted Morimens UID length, for raw digits and `/u/<uid>` profile links alike.
const MORIMENS_UID_LEN: std::ops::RangeInclusive<usize> = 5..=16;

pub fn extract_morimens_uid(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Enter your Morimens UID or paste an eremora.com/u/<uid> link.".to_string());
    }
    // A profile link: the UID is exactly the digit run after `/u/`. Never fall back to
    // gathering digits from the rest of the URL (host, query), which would stitch a bogus UID.
    if let Some(pos) = trimmed.find("/u/") {
        let after = &trimmed[pos + 3..];
        let digits: String = after.chars().take_while(|c| c.is_ascii_digit()).collect();
        if !MORIMENS_UID_LEN.contains(&digits.len()) {
            return Err(
                "Invalid Morimens profile link: the UID after /u/ must be 5–16 digits (e.g. eremora.com/u/101498467)."
                    .to_string(),
            );
        }
        return Ok(digits);
    }
    let digits: String = trimmed.chars().filter(|c| c.is_ascii_digit()).collect();
    if !MORIMENS_UID_LEN.contains(&digits.len()) {
        return Err(
            "Invalid Morimens UID. Enter your numeric in-game UID (e.g. 101498467) or an eremora.com profile URL."
                .to_string(),
        );
    }
    Ok(digits)
}

/// Strip Unity rich-text tags like `<#f9b>Lilith` or `<color=#ff99bb>Lilith</color>`.
/// Also returns the first hex color found if valid (normalized to `#RRGGBB`).
pub fn strip_unity_rich_text(raw: &str) -> (String, Option<String>) {
    let mut clean = String::with_capacity(raw.len());
    let mut color: Option<String> = None;
    let chars: Vec<char> = raw.chars().collect();
    let mut i = 0;

    while i < chars.len() {
        if chars[i] == '<' {
            if let Some(rel_end) = chars[i + 1..].iter().position(|&c| c == '>') {
                let tag: String = chars[i + 1..i + 1 + rel_end].iter().collect();
                let t = tag.trim();
                if color.is_none() {
                    let hex_candidate = t
                        .strip_prefix('#')
                        .or_else(|| t.strip_prefix("color=#"))
                        .or_else(|| t.strip_prefix("COLOR=#"));
                    if let Some(hex) = hex_candidate {
                        let hex = hex.trim();
                        if hex.len() == 3 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
                            let h: Vec<char> = hex.chars().collect();
                            color = Some(format!(
                                "#{}{}{}{}{}{}",
                                h[0], h[0], h[1], h[1], h[2], h[2]
                            ));
                        } else if (hex.len() == 6 || hex.len() == 8)
                            && hex.chars().all(|c| c.is_ascii_hexdigit())
                        {
                            color = Some(format!("#{}", &hex[..6]));
                        }
                    }
                }
                i += rel_end + 2;
                continue;
            }
        }
        clean.push(chars[i]);
        i += 1;
    }

    let final_name = clean.trim().to_string();
    (
        if final_name.is_empty() {
            raw.trim().to_string()
        } else {
            final_name
        },
        color,
    )
}

/// Unflatten a SvelteKit `devalue` array (`nodes[i].data`) into standard JSON `Value`
/// with memoization so shared DAG subtrees are expanded at most once.
pub fn unflatten_devalue(pool: &[Value]) -> Value {
    if pool.is_empty() {
        return Value::Null;
    }
    let mut memo: Vec<Option<Value>> = vec![None; pool.len()];
    let mut visiting: Vec<bool> = vec![false; pool.len()];
    unflatten_idx_memo(pool, 0, 0, &mut memo, &mut visiting)
}

fn unflatten_idx_memo(
    pool: &[Value],
    idx: i64,
    depth: usize,
    memo: &mut [Option<Value>],
    visiting: &mut [bool],
) -> Value {
    if depth > 28 || idx < 0 {
        return Value::Null;
    }
    let u = idx as usize;
    let Some(slot) = pool.get(u) else {
        return Value::Null;
    };
    if let Some(cached) = &memo[u] {
        return cached.clone();
    }
    if visiting[u] {
        return Value::Null;
    }
    visiting[u] = true;
    let resolved = match slot {
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_) => slot.clone(),
        Value::Array(items) => {
            let mut out = Vec::with_capacity(items.len());
            for item in items {
                if let Some(n) = item.as_i64() {
                    out.push(unflatten_idx_memo(pool, n, depth + 1, memo, visiting));
                } else {
                    out.push(item.clone());
                }
            }
            Value::Array(out)
        }
        Value::Object(map) => {
            let mut out = serde_json::Map::with_capacity(map.len());
            for (k, v) in map {
                let resolved_val = if let Some(n) = v.as_i64() {
                    unflatten_idx_memo(pool, n, depth + 1, memo, visiting)
                } else {
                    v.clone()
                };
                out.insert(k.clone(), resolved_val);
            }
            Value::Object(out)
        }
    };
    visiting[u] = false;
    memo[u] = Some(resolved.clone());
    resolved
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

fn json_opt_i64(val: Option<&Value>) -> Option<i64> {
    match val {
        Some(Value::Number(n)) => n.as_i64().or_else(|| n.as_f64().map(|f| f as i64)),
        Some(Value::String(s)) => s.trim().parse::<i64>().ok(),
        _ => None,
    }
}

fn json_str(val: Option<&Value>) -> String {
    match val {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn resolve_media_url(media_base: &str, rel: &str) -> String {
    let trimmed = rel.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return trimmed.to_string();
    }
    let base = media_base.trim_end_matches('/');
    let path = trimmed.trim_start_matches('/');
    if base.is_empty() {
        String::new()
    } else {
        format!("{base}/{path}")
    }
}

fn http_get_text(url: &str, timeout_secs: u64) -> Result<String, String> {
    let resp = crate::http_client::get(
        url,
        &[
            ("Accept", "application/json, text/plain, */*"),
            ("Referer", "https://eremora.com/"),
            (
                "User-Agent",
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            ),
        ],
        timeout_secs,
    )
    .map_err(|e| format!("Eremora network error: {e}"))?;

    if resp.status == 404 {
        return Err("Morimens UID not found on Eremora. Double-check your in-game UID.".to_string());
    }
    if resp.status >= 400 {
        return Err(format!(
            "Eremora returned HTTP {}. Try again shortly.",
            resp.status
        ));
    }
    let body = resp.text_lossy();
    let trimmed = body.trim();
    if trimmed.is_empty() {
        return Err("Empty response from Eremora.".to_string());
    }
    Ok(trimmed.to_string())
}

fn parse_awakener(v: &Value, media_base: &str) -> Option<MorimensAwakener> {
    let awaker = v.get("awaker")?;
    if awaker.is_null() {
        return None;
    }
    let name = json_str(awaker.get("name"));
    if name.is_empty() {
        return None;
    }
    let id = json_i64(awaker.get("id"));
    let level = json_i64(v.get("level"));
    let potency_level = json_i64(v.get("potency_level"));
    let rarity = json_str(awaker.get("rarity"));
    let realm = json_str(awaker.pointer("/realm/name"));
    let role = json_str(awaker.get("role"));
    let image_url = resolve_media_url(media_base, &json_str(awaker.get("image")));
    let mini_url = resolve_media_url(media_base, &json_str(awaker.get("mini")));

    let talents: Vec<MorimensTalent> = v
        .get("talents")
        .and_then(|t| t.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let kind = json_str(item.get("kind"));
                    if kind.is_empty() {
                        return None;
                    }
                    Some(MorimensTalent {
                        kind,
                        level: json_i64(item.get("lv")),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let enlightenment: Vec<MorimensEnlightenmentNode> = v
        .get("enlightenment")
        .and_then(|e| e.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let ename = json_str(item.get("name"));
                    if ename.is_empty() {
                        return None;
                    }
                    Some(MorimensEnlightenmentNode {
                        name: ename,
                        desc: json_str(item.get("desc")),
                        unlocked: item
                            .get("unlocked")
                            .and_then(|b| b.as_bool())
                            .unwrap_or(false),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let enlight_unlocked = enlightenment.iter().filter(|e| e.unlocked).count() as i64;
    let enlight_total = enlightenment.len() as i64;

    let cards: Vec<MorimensCardSlot> = v
        .get("slots")
        .and_then(|s| s.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let cname = json_str(item.get("name"));
                    if cname.is_empty() {
                        return None;
                    }
                    Some(MorimensCardSlot {
                        name: cname,
                        cost: json_opt_i64(item.get("cost")),
                        level: json_i64(item.get("level")),
                        desc: json_str(item.get("desc")),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    Some(MorimensAwakener {
        id,
        name,
        level,
        potency_level,
        rarity,
        realm,
        role,
        image_url,
        mini_url,
        enlight_unlocked,
        enlight_total,
        talents,
        enlightenment,
        cards,
    })
}

fn pool_field_idx(pool: &[Value], obj_idx: i64, key: &str) -> Option<i64> {
    if obj_idx < 0 {
        return None;
    }
    pool.get(obj_idx as usize)?
        .as_object()?
        .get(key)?
        .as_i64()
}

fn fetch_challenge_details(uid: &str) -> Option<Value> {
    // /challenges/pdive/__data.json returns NDJSON whose chunk includes both `abyss` (D-Zone) and `daily` (Phantasmal Dive).
    // Walk directly to `data.profile.challenges` in the devalue pool so we skip unflattening the huge `dzoneCatalog`.
    let url = format!("{EREMORA_BASE}/u/{uid}/challenges/pdive/__data.json");
    let raw = http_get_text(&url, 10).ok()?;
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(parsed) = serde_json::from_str::<Value>(trimmed) {
            if parsed.get("type").and_then(|t| t.as_str()) == Some("chunk") {
                if let Some(pool) = parsed.get("data").and_then(|d| d.as_array()) {
                    let data_idx = pool_field_idx(pool, 0, "data")?;
                    let profile_idx = pool_field_idx(pool, data_idx, "profile")?;
                    let challenges_idx = pool_field_idx(pool, profile_idx, "challenges")?;
                    let mut memo: Vec<Option<Value>> = vec![None; pool.len()];
                    let mut visiting: Vec<bool> = vec![false; pool.len()];
                    return Some(unflatten_idx_memo(
                        pool,
                        challenges_idx,
                        0,
                        &mut memo,
                        &mut visiting,
                    ));
                }
            }
        }
    }
    None
}

fn fetch_profile_from_eremora(uid: &str) -> Result<(MorimensAccount, MorimensProfile), String> {
    let url = format!("{EREMORA_BASE}/u/{uid}/__data.json");
    // Parallelize primary profile fetch and D-Zone / Phantasmal Dive challenge fetch
    let (raw_res, prefetched_challenges) = std::thread::scope(|s| {
        let h_profile = s.spawn(|| http_get_text(&url, 15));
        let h_challenges = s.spawn(|| fetch_challenge_details(uid));
        (
            h_profile
                .join()
                .unwrap_or_else(|_| Err("Profile fetch thread panicked.".to_string())),
            h_challenges.join().ok().flatten(),
        )
    });
    let raw = raw_res?;

    // SvelteKit __data.json may be single JSON or NDJSON; first line is the primary data payload
    let first_line = raw.lines().next().unwrap_or(&raw).trim();
    let root: Value = serde_json::from_str(first_line)
        .map_err(|e| format!("Unexpected response format from Eremora: {e}"))?;

    let nodes = root
        .get("nodes")
        .and_then(|n| n.as_array())
        .ok_or_else(|| "Eremora returned no profile data nodes.".to_string())?;

    let media_base = nodes
        .first()
        .and_then(|n| n.get("data"))
        .and_then(|d| d.as_array())
        .map(|pool| {
            if let Some(idx) = pool_field_idx(pool, 0, "mediaBase") {
                if idx >= 0 {
                    json_str(pool.get(idx as usize))
                } else {
                    String::new()
                }
            } else {
                let v = unflatten_devalue(pool);
                json_str(v.get("mediaBase"))
            }
        })
        .unwrap_or_default();

    let page_node = nodes
        .get(1)
        .ok_or_else(|| "Morimens profile node missing from Eremora response.".to_string())?;

    if page_node.get("type").and_then(|t| t.as_str()) == Some("error") {
        return Err("Morimens UID not found on Eremora. Double-check your in-game UID.".to_string());
    }

    let pool = page_node
        .get("data")
        .and_then(|d| d.as_array())
        .ok_or_else(|| "Morimens profile data missing from Eremora.".to_string())?;

    // Targeted memoized expansion of only `profile` and `challengeSchedule` from slot 0
    let mut memo: Vec<Option<Value>> = vec![None; pool.len()];
    let mut visiting: Vec<bool> = vec![false; pool.len()];
    let profile_owned = if let Some(pidx) = pool_field_idx(pool, 0, "profile") {
        unflatten_idx_memo(pool, pidx, 0, &mut memo, &mut visiting)
    } else {
        unflatten_idx_memo(pool, 0, 0, &mut memo, &mut visiting)
            .get("profile")
            .cloned()
            .unwrap_or(Value::Null)
    };
    let schedule_owned = if let Some(sidx) = pool_field_idx(pool, 0, "challengeSchedule") {
        unflatten_idx_memo(pool, sidx, 0, &mut memo, &mut visiting)
    } else {
        Value::Null
    };
    let profile_val = if profile_owned.is_null() {
        return Err("Morimens account not found on Eremora.".to_string());
    } else {
        &profile_owned
    };

    let header = profile_val
        .get("header")
        .filter(|v| !v.is_null())
        .ok_or_else(|| "Morimens profile header is unavailable for this UID.".to_string())?;

    let resolved_uid = {
        let s = json_str(header.get("uid"));
        if s.is_empty() {
            uid.to_string()
        } else {
            s
        }
    };
    let raw_name = json_str(header.get("name"));
    let (clean_name, name_color) = strip_unity_rich_text(&raw_name);
    let level = json_i64(header.get("level"));
    let note = json_str(header.get("note"));
    let birthday = json_str(header.get("birthday"));
    let collection_count = json_i64(header.get("collection_count"));
    let last_online = json_i64(header.get("last_online"));

    let avatar_name = json_str(header.pointer("/avatar/name"));
    let avatar_url = resolve_media_url(&media_base, &json_str(header.pointer("/avatar/image")));
    let frame_name = json_str(header.pointer("/frame/name"));
    let frame_url = resolve_media_url(&media_base, &json_str(header.pointer("/frame/image")));

    let counts = profile_val.get("counts").unwrap_or(&Value::Null);
    let likes = json_i64(counts.get("good"));
    let visitors = json_i64(counts.get("visiters"));
    let following = json_i64(counts.get("attention"));
    let assists = json_i64(counts.get("assist"));
    let followers = json_i64(counts.get("followers"));

    let showcase = profile_val
        .get("showcase")
        .and_then(|s| parse_awakener(s, &media_base));

    let teams: Vec<MorimensAwakener> = profile_val
        .get("teams")
        .and_then(|t| t.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| parse_awakener(item, &media_base))
                .collect()
        })
        .unwrap_or_default();

    let progression = profile_val.get("progression").unwrap_or(&Value::Null);
    let stats: Vec<MorimensStatEntry> = progression
        .get("stats")
        .and_then(|s| s.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let key = json_str(item.get("key"));
                    let label = json_str(item.get("label"));
                    if label.is_empty() {
                        return None;
                    }
                    Some(MorimensStatEntry {
                        key,
                        label,
                        value: json_i64(item.get("value")),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let story: Vec<MorimensStoryProgress> = progression
        .get("story")
        .and_then(|s| s.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let label = json_str(item.get("label"));
                    let code = json_str(item.get("code"));
                    if label.is_empty() && code.is_empty() {
                        return None;
                    }
                    Some(MorimensStoryProgress {
                        key: json_str(item.get("key")),
                        label,
                        code,
                        stage: json_str(item.get("stage")),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    // Extended career records from `progression.raw` (extra details beyond in-game profile)
    let raw_prog = progression.get("raw").unwrap_or(&Value::Null);
    let extra_defs: &[(&str, &str)] = &[
        ("RailWayLv", "Hectic Skybound Rail Lv"),
        ("DreamDiveLevel", "Dream Dive Lv"),
        ("DarkRealm", "Dark Realm"),
        ("ConsciousDive", "Conscious Dive"),
        ("PropagationFrenzy", "Propagation Frenzy"),
        ("DreamWorld", "Dream World"),
        ("TrialPlay", "Trial Play Clears"),
        ("LargeSubplot", "Large Subplots"),
        ("LargeSubplotHard", "Large Subplots (Hard)"),
        ("SmallSubplot", "Small Subplots"),
        ("SmallSubplotHard", "Small Subplots (Hard)"),
        ("SpecialTaskRecord", "Special Tasks"),
        ("MultiDimensionLink", "Multi-Dimension Link"),
    ];
    let mut extra_progress: Vec<MorimensStatEntry> = Vec::new();
    for &(key, label) in extra_defs {
        if let Some(val) = json_opt_i64(raw_prog.get(key)) {
            if val > 0 {
                extra_progress.push(MorimensStatEntry {
                    key: key.to_string(),
                    label: label.to_string(),
                    value: val,
                });
            }
        }
    }

    let stat_lookup: HashMap<String, i64> = stats
        .iter()
        .map(|s| (s.key.clone(), s.value))
        .collect();

    // Use parallel-fetched D-Zone + Phantasmal Dive challenge runs (re-fetch only if UID canonicalized differently)
    let challenge_details = if resolved_uid == uid {
        prefetched_challenges
    } else {
        fetch_challenge_details(&resolved_uid).or(prefetched_challenges)
    };
    let schedule = &schedule_owned;

    let mut challenges: Vec<MorimensChallengeCycle> = Vec::new();

    // 1. D-Zone (Dissoluted Abyss)
    let dzone_sched = schedule.get("dzone").unwrap_or(&Value::Null);
    let latest_abyss = challenge_details
        .as_ref()
        .and_then(|c| c.get("abyss"))
        .and_then(|a| a.as_array())
        .and_then(|arr| arr.first());

    let mut team_avatars: HashMap<String, String> = HashMap::new();
    let mut record_avatar = |name: &str, url: &str| {
        let key = name.trim().to_lowercase();
        if !key.is_empty() && !url.is_empty() {
            team_avatars.entry(key).or_insert_with(|| url.to_string());
        }
    };
    if let Some(ref s) = showcase {
        record_avatar(&s.name, &s.mini_url);
    }
    for t in &teams {
        record_avatar(&t.name, &t.mini_url);
    }

    let mut dzone_stages: Vec<MorimensChallengeStage> = Vec::new();
    let mut dzone_latest_team: Vec<String> = Vec::new();
    let mut dzone_keeper = String::new();
    if let Some(abyss) = latest_abyss {
        if let Some(stage_arr) = abyss.get("stages").and_then(|s| s.as_array()) {
            for st in stage_arr {
                let sname = json_str(st.pointer("/stage/name"));
                let score = json_i64(st.get("score"));
                let rec_level = json_opt_i64(st.pointer("/stage/rec_level"));
                let keeper_skill = json_str(st.pointer("/team/keeper_skill/name"));
                let team: Vec<String> = st
                    .pointer("/team/awakers")
                    .and_then(|a| a.as_array())
                    .map(|list| {
                        list.iter()
                            .filter_map(|x| {
                                let n = json_str(x.pointer("/awaker/name"));
                                if n.is_empty() {
                                    return None;
                                }
                                let mini = resolve_media_url(
                                    &media_base,
                                    &json_str(x.pointer("/awaker/mini")),
                                );
                                record_avatar(&n, &mini);
                                Some(n)
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                if dzone_latest_team.is_empty() && !team.is_empty() {
                    dzone_latest_team = team.clone();
                    dzone_keeper = keeper_skill.clone();
                }
                dzone_stages.push(MorimensChallengeStage {
                    name: sname,
                    score,
                    rec_level,
                    keeper_skill,
                    team,
                });
            }
        }
    }

    let dzone_period = json_opt_i64(dzone_sched.get("period"));
    let dzone_name = {
        let n = json_str(dzone_sched.get("name"));
        if n.is_empty() {
            "Dissoluted Abyss".to_string()
        } else {
            n
        }
    };
    let latest_abyss_period = latest_abyss.and_then(|a| json_opt_i64(a.pointer("/activity/period")));
    challenges.push(MorimensChallengeCycle {
        id: "dzone".to_string(),
        name: "D-Zone".to_string(),
        subtitle: match dzone_period {
            Some(p) => format!("{dzone_name} · Period #{p}"),
            None => dzone_name,
        },
        period: dzone_period,
        end_time: json_i64(dzone_sched.get("end")),
        ends_in: json_i64(dzone_sched.get("ends_in")),
        career_best: stat_lookup.get("AbyssChallengeLifeMaxScore").copied(),
        latest_score: latest_abyss.and_then(|a| json_opt_i64(a.get("max_score"))),
        latest_stages: latest_abyss.and_then(|a| json_opt_i64(a.get("stage_count"))),
        latest_label: match latest_abyss_period {
            Some(p) => format!("Period #{p}"),
            None => String::new(),
        },
        keeper_skill: dzone_keeper,
        latest_team: dzone_latest_team,
        stages: dzone_stages,
    });

    // 2. Phantasmal Dive (Daily)
    let daily_sched = schedule.get("daily").unwrap_or(&Value::Null);
    let latest_daily = challenge_details
        .as_ref()
        .and_then(|c| c.get("daily"))
        .and_then(|d| d.as_array())
        .and_then(|arr| arr.first());
    let pdive_team: Vec<String> = latest_daily
        .and_then(|d| d.pointer("/team/awakers"))
        .and_then(|a| a.as_array())
        .map(|list| {
            list.iter()
                .filter_map(|x| {
                    let n = json_str(x.pointer("/awaker/name"));
                    if n.is_empty() {
                        return None;
                    }
                    let mini = resolve_media_url(
                        &media_base,
                        &json_str(x.pointer("/awaker/mini")),
                    );
                    record_avatar(&n, &mini);
                    Some(n)
                })
                .collect()
        })
        .unwrap_or_default();
    let pdive_keeper = latest_daily
        .map(|d| json_str(d.pointer("/team/keeper_skill/name")))
        .unwrap_or_default();
    let pdive_season = latest_daily
        .map(|d| json_str(d.get("season_name")))
        .unwrap_or_default();

    challenges.push(MorimensChallengeCycle {
        id: "pdive".to_string(),
        name: "Phantasmal Dive".to_string(),
        subtitle: if pdive_season.is_empty() {
            "Rotating seasonal dive".to_string()
        } else {
            pdive_season.clone()
        },
        period: latest_daily.and_then(|d| json_opt_i64(d.get("season_ordinal"))),
        end_time: json_i64(daily_sched.get("end")),
        ends_in: json_i64(daily_sched.get("ends_in")),
        career_best: stat_lookup.get("DailyChallengeLifeMaxScore").copied(),
        latest_score: None,
        latest_stages: None,
        latest_label: pdive_season,
        keeper_skill: pdive_keeper,
        latest_team: pdive_team,
        stages: Vec::new(),
    });

    // 3. Hectic Skybound Rail
    let rail_sched = schedule.get("railway").unwrap_or(&Value::Null);
    challenges.push(MorimensChallengeCycle {
        id: "railway".to_string(),
        name: "Hectic Skybound Rail".to_string(),
        subtitle: "Endgame rail expedition".to_string(),
        period: json_opt_i64(rail_sched.get("period")),
        end_time: json_i64(rail_sched.get("end")),
        ends_in: json_i64(rail_sched.get("ends_in")),
        career_best: json_opt_i64(raw_prog.get("RailWayLv")).filter(|&v| v > 0),
        latest_score: None,
        latest_stages: None,
        latest_label: String::new(),
        keeper_skill: String::new(),
        latest_team: Vec::new(),
        stages: Vec::new(),
    });

    let account = MorimensAccount {
        uid: resolved_uid.clone(),
        name: clean_name.clone(),
        level,
        note: note.clone(),
        avatar_url: avatar_url.clone(),
    };

    let profile = MorimensProfile {
        uid: resolved_uid.clone(),
        name: clean_name,
        raw_name,
        name_color,
        level,
        note,
        birthday,
        collection_count,
        last_online,
        avatar_name,
        avatar_url,
        frame_name,
        frame_url,
        likes,
        visitors,
        following,
        assists,
        followers,
        showcase,
        teams,
        stats,
        extra_progress,
        story,
        challenges,
        team_avatars,
        eremora_url: format!("{EREMORA_BASE}/u/{resolved_uid}"),
    };

    Ok((account, profile))
}

pub fn get_morimens_status_sync() -> MorimensStatus {
    load_stored().to_status()
}

pub fn save_morimens_uid_sync(raw_uid: String) -> Result<MorimensStatus, String> {
    let uid = extract_morimens_uid(&raw_uid)?;
    let (account, _profile) = fetch_profile_from_eremora(&uid)?;
    let mut stored = load_stored();
    stored.upsert_account(account, true);
    save_stored(&stored)?;
    Ok(stored.to_status())
}

pub fn select_morimens_uid_sync(uid: String) -> Result<MorimensStatus, String> {
    let mut stored = load_stored();
    stored.select_uid(&uid)?;
    save_stored(&stored)?;
    swr_cache::remove(PROFILE_SWR);
    Ok(stored.to_status())
}

pub fn remove_morimens_uid_sync(uid: String) -> Result<MorimensStatus, String> {
    let mut stored = load_stored();
    stored.remove_uid(&uid)?;
    save_stored(&stored)?;
    swr_cache::remove(PROFILE_SWR);
    Ok(stored.to_status())
}

pub fn disconnect_morimens_sync() -> Result<(), String> {
    let path = config_path();
    if path.exists() {
        fs::remove_file(path).map_err(|e| format!("Could not remove Morimens config: {e}"))?;
    }
    swr_cache::remove(PROFILE_SWR);
    Ok(())
}

/* ---------- Disk SWR snapshot (public Eremora profile data only; no credentials) ---------- */

const PROFILE_SWR: &str = "morimens_profile";
/// A boot snapshot older than this is not shown; the network answers instead.
const PROFILE_SWR_FRESH_SECS: u64 = 30 * 60;
static PROFILE_BOOT_GATE: swr_cache::BootGate = swr_cache::BootGate::new();

/// The last good profile for `uid`, if written within [`PROFILE_SWR_FRESH_SECS`], with its
/// original `fetched_at`.
fn profile_snapshot_in(dir: &std::path::Path, uid: &str) -> Option<MorimensNotesResponse> {
    let entry = swr_cache::read_in::<MorimensProfile>(
        dir,
        PROFILE_SWR,
        &swr_cache::account_key(&[uid]),
        Some(PROFILE_SWR_FRESH_SECS),
    )?;
    (entry.data.uid.trim() == uid.trim()).then(|| MorimensNotesResponse {
        connected: true,
        fetched_at: entry.fetched_at.to_string(),
        profile: Some(entry.data),
        error: None,
    })
}

fn remember_profile_in(dir: &std::path::Path, uid: &str, profile: &MorimensProfile, fetched_at: u64) {
    let _ = swr_cache::write_at_in(dir, PROFILE_SWR, &swr_cache::account_key(&[uid]), profile, fetched_at);
}

/// Legacy entry point: always asks Eremora (and refreshes the boot snapshot).
pub fn fetch_morimens_profile_sync() -> MorimensNotesResponse {
    fetch_morimens_profile_cached_sync(Some(true))
}

/// Fetch the active profile. Unless `force_refresh` is `Some(true)`, the first call of the
/// process returns the last good snapshot for this UID when it is at most 30 minutes old
/// (stale-while-revalidate boot paint); every later call reaches Eremora exactly as before.
pub fn fetch_morimens_profile_cached_sync(force_refresh: Option<bool>) -> MorimensNotesResponse {
    let mut stored = load_stored();
    if stored.uid.trim().is_empty() {
        return MorimensNotesResponse {
            connected: false,
            fetched_at: String::new(),
            profile: None,
            error: None,
        };
    }

    // Spent by the first call even when forced, so a later call never paints older data.
    let boot_call = PROFILE_BOOT_GATE.take();
    if boot_call && force_refresh != Some(true) {
        if let Some(snapshot) = profile_snapshot_in(&swr_cache::default_dir(), &stored.uid) {
            return snapshot;
        }
    }

    match fetch_profile_from_eremora(&stored.uid) {
        Ok((account, profile)) => {
            stored.upsert_account(account, true);
            let _ = save_stored(&stored);
            let fetched_at = now_unix_secs();
            remember_profile_in(&swr_cache::default_dir(), &stored.uid, &profile, fetched_at);
            MorimensNotesResponse {
                connected: true,
                fetched_at: fetched_at.to_string(),
                profile: Some(profile),
                error: None,
            }
        }
        Err(err) => MorimensNotesResponse {
            connected: true,
            fetched_at: now_unix_secs().to_string(),
            profile: None,
            error: Some(err),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn extracts_uid_from_plain_or_url() {
        assert_eq!(extract_morimens_uid("101498467").unwrap(), "101498467");
        assert_eq!(
            extract_morimens_uid("https://eremora.com/u/101498467").unwrap(),
            "101498467"
        );
        assert_eq!(
            extract_morimens_uid("https://eremora.com/u/101498467/challenges/dzone").unwrap(),
            "101498467"
        );
        assert!(extract_morimens_uid("abc").is_err());
        // The `/u/` branch has the same 5..=16 bound and never stitches digits from
        // elsewhere in the link.
        assert!(extract_morimens_uid(&format!("https://eremora.com/u/{}", "1".repeat(17))).is_err());
        assert!(extract_morimens_uid("https://eremora.com/u/12?ref=345678").is_err());
        assert_eq!(
            extract_morimens_uid(&format!("eremora.com/u/{}", "9".repeat(16))).unwrap(),
            "9".repeat(16)
        );
    }

    #[test]
    fn strips_unity_color_tags() {
        let (name, color) = strip_unity_rich_text("<#f9b>Lilith");
        assert_eq!(name, "Lilith");
        assert_eq!(color.as_deref(), Some("#ff99bb"));

        let (name2, color2) = strip_unity_rich_text("<color=#a696d6>Keeper</color>");
        assert_eq!(name2, "Keeper");
        assert_eq!(color2.as_deref(), Some("#a696d6"));
    }

    #[test]
    fn unflattens_sveltekit_devalue_pool() {
        let pool = vec![
            json!({"uid": 1, "header": 2}),
            json!(101498467),
            json!({"name": 3, "tags": 4, "missing": -1}),
            json!("Lilith"),
            json!([5, 6]),
            json!("Chaos"),
            json!("SSR"),
        ];
        let val = unflatten_devalue(&pool);
        assert_eq!(val["uid"], json!(101498467));
        assert_eq!(val["header"]["name"], json!("Lilith"));
        assert_eq!(val["header"]["tags"], json!(["Chaos", "SSR"]));
        assert!(val["header"]["missing"].is_null());
    }

    fn sample_account(uid: &str, name: &str, level: i64) -> MorimensAccount {
        MorimensAccount {
            uid: uid.to_string(),
            name: name.to_string(),
            level,
            note: String::new(),
            avatar_url: format!("https://eremora.com/avatar/{uid}.png"),
        }
    }

    #[test]
    fn migrates_legacy_single_account_json() {
        let legacy_json = r#"{
            "uid": "101498467",
            "account": {
                "uid": "101498467",
                "name": "Lilith",
                "level": 64,
                "note": "Mythag Keeper",
                "avatar_url": "https://eremora.com/avatar/101498467.png"
            }
        }"#;
        let mut stored: StoredMorimens =
            serde_json::from_str(legacy_json).expect("legacy json should deserialize");
        assert!(stored.accounts.is_empty());

        stored.normalize();
        assert_eq!(stored.uid, "101498467");
        assert_eq!(stored.accounts.len(), 1);
        assert_eq!(stored.accounts[0].uid, "101498467");
        assert_eq!(stored.accounts[0].name, "Lilith");

        let status = stored.to_status();
        assert!(status.connected);
        assert_eq!(status.account.as_ref().map(|a| a.uid.as_str()), Some("101498467"));
        assert_eq!(status.accounts.len(), 1);
    }

    #[test]
    fn upserts_and_switches_multiple_profiles() {
        let mut stored = StoredMorimens::default();
        stored.upsert_account(sample_account("101498467", "Lilith", 64), true);
        stored.upsert_account(sample_account("202509911", "Ramona", 52), true);

        assert_eq!(stored.uid, "202509911");
        assert_eq!(stored.accounts.len(), 2);
        assert_eq!(stored.accounts[0].uid, "101498467");
        assert_eq!(stored.accounts[1].uid, "202509911");

        // Upsert an existing UID with fresh level/name — updates in place without duplicating
        stored.upsert_account(sample_account("101498467", "Lilith Prime", 65), true);
        assert_eq!(stored.accounts.len(), 2);
        assert_eq!(stored.uid, "101498467");
        assert_eq!(stored.accounts[0].name, "Lilith Prime");
        assert_eq!(stored.accounts[0].level, 65);

        // Instant switch to second saved profile
        stored.select_uid("202509911").expect("select existing uid");
        let status = stored.to_status();
        assert!(status.connected);
        assert_eq!(status.account.as_ref().map(|a| a.uid.as_str()), Some("202509911"));
        assert_eq!(status.account.as_ref().map(|a| a.name.as_str()), Some("Ramona"));
        assert_eq!(status.accounts.len(), 2);

        // Unknown UID fails cleanly
        assert!(stored.select_uid("999999999").is_err());
    }

    #[test]
    fn removes_profiles_with_active_fallback_and_clean_disconnect() {
        let mut stored = StoredMorimens::default();
        stored.upsert_account(sample_account("101498467", "Lilith", 64), true);
        stored.upsert_account(sample_account("202509911", "Ramona", 52), true);
        stored.upsert_account(sample_account("303610022", "Tawil", 70), true);
        stored.select_uid("202509911").unwrap();

        // Removing an inactive profile leaves active profile untouched
        stored.remove_uid("303610022").expect("remove inactive");
        assert_eq!(stored.uid, "202509911");
        assert_eq!(stored.accounts.len(), 2);

        // Removing the active profile falls back to the next remaining saved profile
        stored.remove_uid("202509911").expect("remove active");
        let after_active = stored.to_status();
        assert!(after_active.connected);
        assert_eq!(after_active.account.as_ref().map(|a| a.uid.as_str()), Some("101498467"));
        assert_eq!(after_active.accounts.len(), 1);

        // Removing the last remaining profile disconnects cleanly
        stored.remove_uid("101498467").expect("remove last");
        let after_last = stored.to_status();
        assert!(!after_last.connected);
        assert!(after_last.account.is_none());
        assert!(after_last.accounts.is_empty());
        assert!(stored.uid.is_empty());

        // Removing an absent UID returns an error
        assert!(stored.remove_uid("101498467").is_err());
    }

    #[test]
    #[ignore]
    fn live_fetch_eremora_sample_profile() {
        let (acct, prof) = fetch_profile_from_eremora("101498467").expect("fetch sample profile");
        println!(
            "Account: {} (Lv. {}, UID {}, color={:?})",
            acct.name, acct.level, acct.uid, prof.name_color
        );
        println!(
            "Showcase: {:?} | Teams: {} | Stats: {} | Extra: {} | Story: {} | Challenges: {}",
            prof.showcase.as_ref().map(|s| (&s.name, s.level, s.potency_level)),
            prof.teams.len(),
            prof.stats.len(),
            prof.extra_progress.len(),
            prof.story.len(),
            prof.challenges.len(),
        );
        for c in &prof.challenges {
            println!(
                "  Challenge {}: best={:?} latest={:?} stages={} team={:?}",
                c.name,
                c.career_best,
                c.latest_score,
                c.stages.len(),
                c.latest_team
            );
        }
        assert_eq!(acct.uid, "101498467");
        assert_eq!(acct.name, "Lilith");
        assert!(!prof.teams.is_empty());
        assert!(!prof.stats.is_empty());
        assert!(!prof.story.is_empty());
        assert_eq!(prof.challenges.len(), 3);
    }

    fn profile_for(uid: &str) -> MorimensProfile {
        MorimensProfile {
            uid: uid.to_string(),
            name: "Lilith".to_string(),
            raw_name: "<#f9b>Lilith".to_string(),
            name_color: Some("#ff99bb".to_string()),
            level: 60,
            note: String::new(),
            birthday: String::new(),
            collection_count: 42,
            last_online: 1_700_000_000,
            avatar_name: String::new(),
            avatar_url: String::new(),
            frame_name: String::new(),
            frame_url: String::new(),
            likes: 1,
            visitors: 2,
            following: 3,
            assists: 4,
            followers: 5,
            showcase: None,
            teams: Vec::new(),
            stats: Vec::new(),
            extra_progress: Vec::new(),
            story: Vec::new(),
            challenges: Vec::new(),
            team_avatars: HashMap::new(),
            eremora_url: format!("{EREMORA_BASE}/u/{uid}"),
        }
    }

    #[test]
    fn profile_swr_snapshot_round_trips_per_uid_with_its_original_fetch_time() {
        let dir = std::env::temp_dir().join(format!("halcyon_morimens_swr_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let fetched_at = now_unix_secs() - 120;
        remember_profile_in(&dir, "101498467", &profile_for("101498467"), fetched_at);

        let snap = profile_snapshot_in(&dir, "101498467").expect("fresh snapshot");
        assert!(snap.connected);
        assert!(snap.error.is_none());
        assert_eq!(snap.fetched_at, fetched_at.to_string(), "original fetch time, never re-stamped");
        assert_eq!(snap.profile.unwrap().collection_count, 42);

        // Another saved UID never sees it; an old snapshot is not painted.
        assert!(profile_snapshot_in(&dir, "202020202").is_none());
        remember_profile_in(&dir, "101498467", &profile_for("101498467"), now_unix_secs() - PROFILE_SWR_FRESH_SECS - 60);
        assert!(profile_snapshot_in(&dir, "101498467").is_none());

        // The on-disk envelope holds public profile fields only.
        let raw = fs::read_to_string(dir.join(format!("{PROFILE_SWR}.json"))).unwrap();
        assert!(!raw.to_ascii_lowercase().contains("cookie") && !raw.to_ascii_lowercase().contains("token"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn boot_gate_opens_exactly_once() {
        let gate = swr_cache::BootGate::new();
        assert!(gate.take());
        assert!(!gate.take());
        assert!(!gate.take());
    }
}
