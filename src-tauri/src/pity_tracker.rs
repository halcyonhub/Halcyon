use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::Read;
#[cfg(windows)]
use std::os::windows::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use crate::runner::now_iso_like;
use crate::setup_manager::load_paths_config_sync;

const USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PullRecord {
    pub id: String,
    pub name: String,
    pub rank: i32,
    pub item_type: String,
    pub time: String,
    pub gacha_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FiveStarEntry {
    pub name: String,
    pub pity: i32,
    pub time: String,
    pub is_standard: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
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
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct GamePitySummary {
    #[cfg_attr(test, ts(type = "\"GenshinImpact\" | \"StarRail\" | \"ZenlessZoneZero\""))]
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
    crate::api_common::halcyon_data_dir().join("pity_cache.json")
}

fn load_cache() -> StoredPityCache {
    fs::read_to_string(cache_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_cache(cache: &StoredPityCache) -> Result<(), String> {
    let p = cache_path();
    let text =
        serde_json::to_string_pretty(cache).map_err(|e| format!("Failed to serialize cache: {e}"))?;
    crate::http_client::atomic_write(&p, text.as_bytes())
        .map_err(|e| format!("Failed to write pity cache: {e}"))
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
    let game_exe = crate::setup_manager::resolve_existing_game_exe_sync(game)
        .map(PathBuf::from)
        .or_else(|| {
            let paths = load_paths_config_sync();
            paths
                .games
                .get(game)
                .map(|g| PathBuf::from(g.game_exe.trim()))
                .filter(|p| !p.as_os_str().is_empty())
        })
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

struct TempFileGuard(PathBuf);

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

fn open_webcache_shared(data2: &Path, game: &str) -> Result<(File, Option<TempFileGuard>), String> {
    let mut opts = OpenOptions::new();
    opts.read(true);
    #[cfg(windows)]
    {
        // FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE
        opts.share_mode(0x7);
    }
    if let Ok(f) = opts.open(data2) {
        return Ok((f, None));
    }

    // Fallback: copy to a unique temp file wrapped in RAII guard so it is always cleaned up
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let tmp = std::env::temp_dir().join(format!(
        "halcyon_webcache_{game}_{}_{stamp:x}.bin",
        std::process::id()
    ));
    let guard = TempFileGuard(tmp.clone());
    fs::copy(data2, &tmp).map_err(|e| format!("Failed to read game webcache: {e}"))?;
    let f = File::open(&tmp).map_err(|e| format!("Failed to read copied webcache: {e}"))?;
    Ok((f, Some(guard)))
}

fn scan_segment_for_gacha_url(segment: &[u8], game: &str, last_found: &mut Option<String>) {
    const PREFIX: &[u8] = b"https://";
    let mut pos = 0usize;
    while pos + PREFIX.len() <= segment.len() {
        let Some(rel) = segment[pos..]
            .windows(PREFIX.len())
            .position(|w| w == PREFIX)
        else {
            break;
        };
        let start = pos + rel;
        let rest = &segment[start..];
        let url_end = rest
            .iter()
            .position(|&b| {
                b <= 0x20 || b >= 0x7f || matches!(b, b'"' | b'\'' | b'<' | b'>')
            })
            .unwrap_or(rest.len());
        if let Ok(url) = std::str::from_utf8(&rest[..url_end]) {
            let matches_game = match game {
                "GenshinImpact" => {
                    url.contains("getGachaLog")
                        && (url.contains("hk4e") || url.contains("hoyoverse.com"))
                }
                "StarRail" => {
                    (url.contains("getGachaLog") || url.contains("getLdGachaLog"))
                        && url.contains("hkrpg")
                }
                "ZenlessZoneZero" => url.contains("getGachaLog") && url.contains("nap"),
                _ => false,
            };
            if matches_game && url.contains("authkey=") {
                *last_found = Some(url.to_string());
            }
        }
        pos = start + url_end.max(PREFIX.len());
    }
}

fn extract_latest_gacha_url(data2: &Path, game: &str) -> Result<String, String> {
    let (mut file, _tmp_guard) = open_webcache_shared(data2, game)?;

    const CHUNK_SIZE: usize = 64 * 1024;
    const MAX_CARRY: usize = 16 * 1024;
    const OVERLAP: usize = 4096;

    let mut buf = vec![0u8; CHUNK_SIZE];
    let mut carry: Vec<u8> = Vec::with_capacity(MAX_CARRY);
    let mut last_found: Option<String> = None;

    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("Failed to read game webcache: {e}"))?;
        if n == 0 {
            break;
        }
        let chunk = &buf[..n];
        if let Some(first_nul) = chunk.iter().position(|&b| b == 0) {
            if !carry.is_empty() {
                carry.extend_from_slice(&chunk[..first_nul]);
                scan_segment_for_gacha_url(&carry, game, &mut last_found);
                carry.clear();
            } else if first_nul > 0 {
                scan_segment_for_gacha_url(&chunk[..first_nul], game, &mut last_found);
            }

            let mut seg_start = first_nul + 1;
            while seg_start < chunk.len() {
                if let Some(rel_nul) = chunk[seg_start..].iter().position(|&b| b == 0) {
                    if rel_nul > 0 {
                        scan_segment_for_gacha_url(
                            &chunk[seg_start..seg_start + rel_nul],
                            game,
                            &mut last_found,
                        );
                    }
                    seg_start += rel_nul + 1;
                } else {
                    let tail = &chunk[seg_start..];
                    if tail.len() <= MAX_CARRY {
                        carry.extend_from_slice(tail);
                    } else {
                        scan_segment_for_gacha_url(tail, game, &mut last_found);
                        carry.extend_from_slice(&tail[tail.len() - OVERLAP..]);
                    }
                    break;
                }
            }
        } else if carry.len() + chunk.len() <= MAX_CARRY {
            carry.extend_from_slice(chunk);
        } else {
            carry.extend_from_slice(chunk);
            scan_segment_for_gacha_url(&carry, game, &mut last_found);
            let keep = carry.len().min(OVERLAP);
            let drain_end = carry.len() - keep;
            carry.drain(..drain_end);
        }
    }

    if !carry.is_empty() {
        scan_segment_for_gacha_url(&carry, game, &mut last_found);
    }

    last_found.ok_or_else(|| {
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
    let resp = crate::http_client::get(url, &[("User-Agent", USER_AGENT)], 10)
        .map_err(|e| format!("Failed to reach HoYo gacha log API: {e}"))?;

    if !resp.is_success() {
        return Err("Network error fetching pull history.".to_string());
    }
    let parsed: Value =
        serde_json::from_slice(&resp.body).map_err(|e| format!("Invalid gacha log JSON: {e}"))?;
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

pub fn get_pity_summary_sync() -> Vec<GamePitySummary> {
    let cache = load_cache();
    ["GenshinImpact", "StarRail", "ZenlessZoneZero"]
        .into_iter()
        .map(|g| build_game_summary(&cache, g))
        .collect()
}

pub fn sync_pity_from_webcache_sync(game: String) -> Result<GamePitySummary, String> {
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
}
