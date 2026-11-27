use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Duration;

use crate::runner::{hidden_cmd, now_iso_like};
use crate::setup_manager::load_paths_config_sync;

const USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PullRecord {
    pub id: String,
    pub name: String,
    pub rank: i32,
    pub item_type: String,
    pub time: String,
    pub gacha_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FiveStarEntry {
    pub name: String,
    pub pity: i32,
    pub time: String,
    pub is_standard: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BannerPitySummary {
    pub key: String,
    pub label: String,
    pub current_pity: i32,
    pub hard_pity: i32,
    pub four_star_pity: i32,
    pub total_pulls: i32,
    pub avg_pity: Option<f64>,
    pub guaranteed: bool,
    pub recent_five_stars: Vec<FiveStarEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GamePitySummary {
    pub game: String,
    pub synced_at: Option<String>,
    pub total_pulls: i32,
    pub banners: Vec<BannerPitySummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct StoredPityCache {
    #[serde(default)]
    synced_at: HashMap<String, String>,
    /// game -> banner_key -> pulls (newest first by id)
    #[serde(default)]
    pulls: HashMap<String, HashMap<String, Vec<PullRecord>>>,
}

fn cache_path() -> PathBuf {
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(r"C:\Automation"));
    base.join("Halcyon").join("pity_cache.json")
}

fn load_cache() -> StoredPityCache {
    fs::read_to_string(cache_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_cache(cache: &StoredPityCache) -> Result<(), String> {
    let p = cache_path();
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Could not create config dir: {e}"))?;
    }
    let text =
        serde_json::to_string_pretty(cache).map_err(|e| format!("Failed to serialize cache: {e}"))?;
    fs::write(p, text).map_err(|e| format!("Failed to write pity cache: {e}"))
}

fn is_standard_five_star(game: &str, name: &str) -> bool {
    let n = name.trim().to_ascii_lowercase();
    match game {
        "GenshinImpact" => matches!(
            n.as_str(),
            "diluc"
                | "jean"
                | "qiqi"
                | "mona"
                | "keqing"
                | "tighnari"
                | "dehya"
                | "yumemizuki mizuki"
                | "mizuki"
                | "amos' bow"
                | "skyward harp"
                | "lost prayer to the sacred winds"
                | "skyward atlas"
                | "primordial jade winged-spear"
                | "skyward spine"
                | "wolf's gravestone"
                | "skyward pride"
                | "skyward blade"
                | "aquila favonia"
        ),
        "StarRail" => matches!(
            n.as_str(),
            "himeko"
                | "welt"
                | "bronya"
                | "gepard"
                | "clara"
                | "yanqing"
                | "bailu"
                | "night on the milky way"
                | "in the name of the world"
                | "but the battle isn't over"
                | "moment of victory"
                | "something irreplaceable"
                | "sleep like the dead"
                | "time waits for no one"
        ),
        "ZenlessZoneZero" => matches!(
            n.as_str(),
            "nekomata"
                | "soldier 11"
                | "koleda"
                | "lycaon"
                | "grace"
                | "rina"
                | "steel cushion"
                | "the brimstone"
                | "hellfire gears"
                | "the restrained"
                | "fusion compiler"
                | "weeping cradle"
        ),
        _ => false,
    }
}

struct BannerSpec {
    key: &'static str,
    label: &'static str,
    gacha_type: &'static str,
    hard_pity: i32,
    high_rank: i32,
    mid_rank: i32,
    has_5050: bool,
}

fn banner_specs(game: &str) -> Vec<BannerSpec> {
    match game {
        "GenshinImpact" => vec![
            BannerSpec {
                key: "character",
                label: "Character Event",
                gacha_type: "301",
                hard_pity: 90,
                high_rank: 5,
                mid_rank: 4,
                has_5050: true,
            },
            BannerSpec {
                key: "weapon",
                label: "Weapon Event",
                gacha_type: "302",
                hard_pity: 80,
                high_rank: 5,
                mid_rank: 4,
                has_5050: false,
            },
            BannerSpec {
                key: "standard",
                label: "Standard Wish",
                gacha_type: "200",
                hard_pity: 90,
                high_rank: 5,
                mid_rank: 4,
                has_5050: false,
            },
        ],
        "StarRail" => vec![
            BannerSpec {
                key: "character",
                label: "Character Event",
                gacha_type: "11",
                hard_pity: 90,
                high_rank: 5,
                mid_rank: 4,
                has_5050: true,
            },
            BannerSpec {
                key: "weapon",
                label: "Light Cone Event",
                gacha_type: "12",
                hard_pity: 80,
                high_rank: 5,
                mid_rank: 4,
                has_5050: true,
            },
            BannerSpec {
                key: "standard",
                label: "Stellar Warp",
                gacha_type: "1",
                hard_pity: 90,
                high_rank: 5,
                mid_rank: 4,
                has_5050: false,
            },
        ],
        "ZenlessZoneZero" => vec![
            BannerSpec {
                key: "character",
                label: "Exclusive Channel",
                gacha_type: "2",
                hard_pity: 90,
                high_rank: 4,
                mid_rank: 3,
                has_5050: true,
            },
            BannerSpec {
                key: "weapon",
                label: "W-Engine Channel",
                gacha_type: "3",
                hard_pity: 80,
                high_rank: 4,
                mid_rank: 3,
                has_5050: true,
            },
            BannerSpec {
                key: "bangboo",
                label: "Bangboo Channel",
                gacha_type: "5",
                hard_pity: 80,
                high_rank: 4,
                mid_rank: 3,
                has_5050: false,
            },
            BannerSpec {
                key: "standard",
                label: "Stable Channel",
                gacha_type: "1",
                hard_pity: 90,
                high_rank: 4,
                mid_rank: 3,
                has_5050: false,
            },
        ],
        _ => Vec::new(),
    }
}

fn summarize_banner(game: &str, spec: &BannerSpec, pulls_newest_first: &[PullRecord]) -> BannerPitySummary {
    // Chronological order (oldest -> newest) for accurate pity counting
    let mut chrono: Vec<&PullRecord> = pulls_newest_first.iter().collect();
    chrono.sort_by(|a, b| a.id.len().cmp(&b.id.len()).then_with(|| a.id.cmp(&b.id)));

    let mut since_high = 0i32;
    let mut since_mid = 0i32;
    let mut five_stars: Vec<FiveStarEntry> = Vec::new();

    for p in &chrono {
        since_high += 1;
        since_mid += 1;
        if p.rank >= spec.high_rank {
            five_stars.push(FiveStarEntry {
                name: p.name.clone(),
                pity: since_high,
                time: p.time.clone(),
                is_standard: spec.has_5050 && is_standard_five_star(game, &p.name),
            });
            since_high = 0;
            since_mid = 0;
        } else if p.rank >= spec.mid_rank {
            since_mid = 0;
        }
    }

    let guaranteed = spec.has_5050 && five_stars.last().map(|f| f.is_standard).unwrap_or(false);
    let avg_pity = if five_stars.is_empty() {
        None
    } else {
        let sum: i32 = five_stars.iter().map(|f| f.pity).sum();
        Some((sum as f64 / five_stars.len() as f64 * 10.0).round() / 10.0)
    };

    five_stars.reverse();
    five_stars.truncate(8);

    BannerPitySummary {
        key: spec.key.to_string(),
        label: spec.label.to_string(),
        current_pity: since_high,
        hard_pity: spec.hard_pity,
        four_star_pity: since_mid,
        total_pulls: chrono.len() as i32,
        avg_pity,
        guaranteed,
        recent_five_stars: five_stars,
    }
}

fn find_webcache_data2(game: &str) -> Result<PathBuf, String> {
    let paths = load_paths_config_sync();
    let game_exe = paths
        .games
        .get(game)
        .map(|g| PathBuf::from(&g.game_exe))
        .ok_or_else(|| format!("No game path configured for {game}"))?;
    let game_dir = game_exe
        .parent()
        .ok_or_else(|| format!("Invalid game path for {game}"))?;

    let data_dir_name = match game {
        "GenshinImpact" => "GenshinImpact_Data",
        "StarRail" => "StarRail_Data",
        "ZenlessZoneZero" => "ZenlessZoneZero_Data",
        _ => return Err(format!("Pity tracker is not supported for {game}")),
    };

    let webcaches = game_dir.join(data_dir_name).join("webCaches");
    if !webcaches.is_dir() {
        return Err(format!(
            "webCaches folder not found at {}. Open the in-game Wish/Warp/Signal history once first.",
            webcaches.display()
        ));
    }

    // Find newest version folder (e.g. 2.28.0.0) containing Cache/Cache_Data/data_2
    let mut candidates: Vec<(std::time::SystemTime, PathBuf)> = Vec::new();
    let direct = webcaches.join("Cache").join("Cache_Data").join("data_2");
    if direct.is_file() {
        if let Ok(meta) = fs::metadata(&direct) {
            if let Ok(modified) = meta.modified() {
                candidates.push((modified, direct));
            }
        }
    }
    if let Ok(entries) = fs::read_dir(&webcaches) {
        for entry in entries.flatten() {
            let p = entry.path().join("Cache").join("Cache_Data").join("data_2");
            if p.is_file() {
                if let Ok(meta) = fs::metadata(&p) {
                    if let Ok(modified) = meta.modified() {
                        candidates.push((modified, p));
                    }
                }
            }
        }
    }

    candidates.sort_by(|a, b| b.0.cmp(&a.0));
    candidates
        .into_iter()
        .next()
        .map(|(_, p)| p)
        .ok_or_else(|| {
            "No browser cache found yet. Open the in-game Wish/Warp/Signal Search history page once, then click Sync Pity.".to_string()
        })
}

fn extract_latest_gacha_url(data2: &Path, game: &str) -> Result<String, String> {
    // Copy to temp so reading succeeds even while the game holds a handle on data_2
    let tmp = std::env::temp_dir().join(format!("halcyon_webcache_{game}.bin"));
    fs::copy(data2, &tmp).map_err(|e| format!("Failed to read game webcache: {e}"))?;
    let bytes = fs::read(&tmp).map_err(|e| format!("Failed to read copied webcache: {e}"))?;
    let _ = fs::remove_file(&tmp);

    // Scan chunks split by NUL bytes for the newest gacha log URL
    let text = String::from_utf8_lossy(&bytes);
    let mut found: Vec<String> = Vec::new();
    for segment in text.split('\0') {
        if let Some(idx) = segment.find("https://") {
            let candidate = &segment[idx..];
            let url_end = candidate
                .find(|c: char| c.is_whitespace() || c == '"' || c == '\'' || c == '<' || c == '>')
                .unwrap_or(candidate.len());
            let url = &candidate[..url_end];
            let matches_game = match game {
                "GenshinImpact" => {
                    url.contains("getGachaLog") && (url.contains("hk4e") || url.contains("hoyoverse.com"))
                }
                "StarRail" => {
                    (url.contains("getGachaLog") || url.contains("getLdGachaLog"))
                        && url.contains("hkrpg")
                }
                "ZenlessZoneZero" => {
                    url.contains("getGachaLog") && url.contains("nap")
                }
                _ => false,
            };
            if matches_game && url.contains("authkey=") {
                found.push(url.to_string());
            }
        }
    }

    found.pop().ok_or_else(|| {
        "No Wish/Warp/Signal Search URL found in cache. Open your in-game pull history page (scroll 1 page), then click Sync Pity again.".to_string()
    })
}

fn strip_and_rebuild_url(base_url: &str, gacha_type: &str, end_id: &str, game: &str) -> String {
    let (prefix, query) = base_url.split_once('?').unwrap_or((base_url, ""));
    let mut params: Vec<(String, String)> = Vec::new();
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        if matches!(
            k,
            "gacha_type" | "real_gacha_type" | "page" | "size" | "end_id" | "init_log_gacha_type"
        ) {
            continue;
        }
        params.push((k.to_string(), v.to_string()));
    }
    params.push(("gacha_type".to_string(), gacha_type.to_string()));
    if game == "ZenlessZoneZero" {
        params.push(("real_gacha_type".to_string(), gacha_type.to_string()));
    }
    params.push(("size".to_string(), "20".to_string()));
    params.push(("end_id".to_string(), end_id.to_string()));

    let qs = params
        .into_iter()
        .map(|(k, v)| format!("{k}={v}"))
        .collect::<Vec<_>>()
        .join("&");
    format!("{prefix}?{qs}")
}

fn fetch_gacha_page(url: &str) -> Result<Vec<PullRecord>, String> {
    let out = hidden_cmd("curl.exe")
        .args([
            "-sSL",
            "--max-time",
            "10",
            "-H",
            &format!("User-Agent: {USER_AGENT}"),
            url,
        ])
        .output()
        .map_err(|e| format!("Failed to reach HoYo gacha log API: {e}"))?;

    if !out.status.success() {
        return Err("Network error fetching pull history.".to_string());
    }
    let raw = String::from_utf8_lossy(&out.stdout);
    let parsed: Value =
        serde_json::from_str(raw.trim()).map_err(|e| format!("Invalid gacha log JSON: {e}"))?;
    let retcode = parsed.get("retcode").and_then(|v| v.as_i64()).unwrap_or(-1);
    if retcode != 0 {
        let msg = parsed
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or("API error");
        if retcode == -101 {
            return Err("Authkey expired — open your in-game pull history page once, then click Sync Pity again.".to_string());
        }
        if retcode == -110 {
            return Err("Rate limited by HoYo API — wait a few seconds and retry.".to_string());
        }
        return Err(format!("Gacha log API error ({retcode}): {msg}"));
    }

    let list = parsed
        .pointer("/data/list")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let mut records = Vec::with_capacity(list.len());
    for item in list {
        let id = item
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if id.is_empty() {
            continue;
        }
        let name = item
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("Unknown")
            .to_string();
        let rank = item
            .get("rank_type")
            .and_then(|v| v.as_str().and_then(|s| s.parse().ok()).or_else(|| v.as_i64()))
            .unwrap_or(3) as i32;
        let item_type = item
            .get("item_type")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let time = item
            .get("time")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let gacha_type = item
            .get("gacha_type")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        records.push(PullRecord {
            id,
            name,
            rank,
            item_type,
            time,
            gacha_type,
        });
    }
    Ok(records)
}

fn build_game_summary(cache: &StoredPityCache, game: &str) -> GamePitySummary {
    let specs = banner_specs(game);
    let game_map = cache.pulls.get(game);
    let mut banners = Vec::new();
    let mut total_pulls = 0i32;

    for spec in &specs {
        let list = game_map
            .and_then(|m| m.get(spec.key))
            .map(|v| v.as_slice())
            .unwrap_or(&[]);
        let summary = summarize_banner(game, spec, list);
        total_pulls += summary.total_pulls;
        banners.push(summary);
    }

    GamePitySummary {
        game: game.to_string(),
        synced_at: cache.synced_at.get(game).cloned(),
        total_pulls,
        banners,
    }
}

#[tauri::command]
pub async fn get_pity_summary() -> Result<Vec<GamePitySummary>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let cache = load_cache();
        ["GenshinImpact", "StarRail", "ZenlessZoneZero"]
            .into_iter()
            .map(|g| build_game_summary(&cache, g))
            .collect()
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))
}

#[tauri::command]
pub async fn sync_pity_from_webcache(game: String) -> Result<GamePitySummary, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let specs = banner_specs(&game);
        if specs.is_empty() {
            return Err(format!("Pity tracker is not supported for {game}"));
        }

        let data2 = find_webcache_data2(&game)?;
        let base_url = extract_latest_gacha_url(&data2, &game)?;

        let mut cache = load_cache();
        let game_entry = cache.pulls.entry(game.clone()).or_default();

        for spec in &specs {
            let existing = game_entry.entry(spec.key.to_string()).or_default();
            let known_ids: HashSet<String> = existing.iter().map(|r| r.id.clone()).collect();
            let mut newly_fetched: Vec<PullRecord> = Vec::new();
            let mut end_id = "0".to_string();

            // Up to 35 pages (700 pulls) per banner per sync; stops immediately upon hitting cached history
            for _page in 0..35 {
                let url = strip_and_rebuild_url(&base_url, spec.gacha_type, &end_id, &game);
                let records = fetch_gacha_page(&url)?;
                if records.is_empty() {
                    break;
                }
                let mut hit_known = false;
                for rec in &records {
                    if known_ids.contains(&rec.id) {
                        hit_known = true;
                        break;
                    }
                    newly_fetched.push(rec.clone());
                }
                if hit_known || records.len() < 20 {
                    break;
                }
                if let Some(last) = records.last() {
                    end_id = last.id.clone();
                } else {
                    break;
                }
                thread::sleep(Duration::from_millis(260));
            }

            if !newly_fetched.is_empty() {
                newly_fetched.extend(existing.drain(..));
                // Deduplicate and keep newest first
                let mut seen = HashSet::new();
                newly_fetched.retain(|r| seen.insert(r.id.clone()));
                newly_fetched.sort_by(|a, b| {
                    b.id.len()
                        .cmp(&a.id.len())
                        .then_with(|| b.id.cmp(&a.id))
                });
                *existing = newly_fetched;
            }
            thread::sleep(Duration::from_millis(220));
        }

        cache.synced_at.insert(game.clone(), now_iso_like());
        save_cache(&cache)?;
        Ok(build_game_summary(&cache, &game))
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}
