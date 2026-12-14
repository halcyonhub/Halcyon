//! Silver Palace local install info & public Elementa API client (news list + launcher version check).
//!
//! All network calls are read-only public endpoints backed by `http_client::swr_cache` with
//! stale-on-error fallback. The launcher version check uses a redirect-disabled GET so Halcyon
//! inspects only the `Location` header and never downloads the installer binary.

use serde::{Deserialize, Serialize};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::http_client::{self, swr_cache};
use crate::silver_palace_install::{self, validate_elementa_image_url};

pub use crate::silver_palace_install::SilverPalaceEvent;

const NEWS_API_URL: &str =
    "https://silverpalace.elementagames.com/server/index.php/home/news_list?lang=en-us&page=1&size=12";
const NEWS_CACHE_NAMESPACE: &str = "silverpalace_news_en_us";
const NEWS_CACHE_KEY: &str = "en_us_p1_s12";
const NEWS_FRESH_TTL_SECS: u64 = 15 * 60;
const NEWS_TIMEOUT_SECS: u64 = 12;

const LAUNCHER_DOWNLOAD_URL: &str =
    "https://hestore.elementagames.com/api/he/download?appId=sdk_launchen_prod&source=KHNpZ21vYnx8KQ&platform=global_prod";
const LAUNCHER_CACHE_NAMESPACE: &str = "silverpalace_launcher_check";
const LAUNCHER_CACHE_KEY: &str = "global_prod";
const LAUNCHER_FRESH_TTL_SECS: u64 = 6 * 60 * 60;
const LAUNCHER_TIMEOUT_SECS: u64 = 10;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SilverPalaceInstallInfo {
    pub game_installed: bool,
    pub launcher_installed: bool,
    pub game_root: Option<String>,
    pub game_exe: Option<String>,
    pub launcher_exe: Option<String>,
    pub game_version: Option<String>,
    pub game_region: Option<String>,
    pub game_environment: Option<String>,
    pub install_date: Option<String>,
    pub launcher_version: Option<String>,
    pub template_version: Option<String>,
    pub events: Vec<SilverPalaceEvent>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SilverPalaceArticle {
    pub id: String,
    pub title: String,
    pub description: String,
    pub category: String,
    pub cover_url: Option<String>,
    pub published_at: i64,
    pub publish_date: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SilverPalaceNewsResponse {
    pub articles: Vec<SilverPalaceArticle>,
    pub fetched_at: Option<i64>,
    pub stale: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SilverPalaceLauncherCheck {
    pub latest_version: Option<String>,
    pub update_available: Option<bool>,
    pub checked_at: Option<i64>,
    pub stale: bool,
    pub error: Option<String>,
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Inspect the local Silver Palace installation, version files, and cached launcher manifest.
/// Pure local I/O — performs zero network requests.
pub fn get_silver_palace_install_sync() -> SilverPalaceInstallInfo {
    let paths_cfg = crate::setup_manager::load_paths_config_sync();
    let configured = paths_cfg
        .games
        .get("SilverPalace")
        .map(|g| g.game_exe.trim())
        .filter(|s| !s.is_empty())
        .map(Path::new);

    let install = silver_palace_install::resolve_install(configured);
    let game_meta = install
        .game_root
        .as_deref()
        .map(silver_palace_install::read_game_meta)
        .unwrap_or_default();

    let appdata = silver_palace_install::appdata_dir();
    let launcher_meta = appdata
        .as_deref()
        .map(silver_palace_install::read_launcher_meta_in)
        .unwrap_or_default();
    let events = appdata
        .as_deref()
        .map(silver_palace_install::read_manifest_events_in)
        .unwrap_or_default();

    SilverPalaceInstallInfo {
        game_installed: install.game_exe.is_some(),
        launcher_installed: install.launcher_exe.is_some(),
        game_root: install
            .game_root
            .map(|p| p.to_string_lossy().to_string()),
        game_exe: install.game_exe.map(|p| p.to_string_lossy().to_string()),
        launcher_exe: install
            .launcher_exe
            .map(|p| p.to_string_lossy().to_string()),
        game_version: game_meta.version,
        game_region: game_meta.region,
        game_environment: game_meta.environment,
        install_date: game_meta.install_date,
        launcher_version: launcher_meta.launcher_version,
        template_version: launcher_meta.template_version,
        events,
    }
}

fn normalize_category(raw: Option<&str>) -> String {
    match raw.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some("news") => "news".to_string(),
        Some("announcements") => "announcements".to_string(),
        Some("events") => "events".to_string(),
        _ => "other".to_string(),
    }
}

fn is_strict_numeric_id(raw: &str) -> bool {
    !raw.is_empty() && raw.len() <= 20 && raw.bytes().all(|b| b.is_ascii_digit())
}

fn parse_strict_numeric_id(val: Option<&serde_json::Value>) -> Option<String> {
    let raw = match val? {
        serde_json::Value::String(s) => s.trim().to_string(),
        serde_json::Value::Number(n) => n.as_u64()?.to_string(),
        _ => return None,
    };
    is_strict_numeric_id(&raw).then_some(raw)
}

/// Re-validate article IDs, categories, and `cover_url` hosts (strict HTTPS `*.elementagames.com`)
/// whenever articles are loaded back from `swr_cache` or received from an external source.
fn sanitize_articles(articles: Vec<SilverPalaceArticle>) -> Vec<SilverPalaceArticle> {
    articles
        .into_iter()
        .filter_map(|mut article| {
            let trimmed_id = article.id.trim();
            if !is_strict_numeric_id(trimmed_id) {
                return None;
            }
            if trimmed_id.len() != article.id.len() {
                article.id = trimmed_id.to_string();
            }
            article.category = normalize_category(Some(article.category.as_str()));
            article.cover_url = article
                .cover_url
                .as_deref()
                .and_then(validate_elementa_image_url);
            Some(article)
        })
        .collect()
}

fn parse_unix_i64(val: Option<&serde_json::Value>) -> i64 {
    match val {
        Some(serde_json::Value::Number(n)) => n.as_i64().unwrap_or(0),
        Some(serde_json::Value::String(s)) => s.trim().parse::<i64>().unwrap_or(0),
        _ => 0,
    }
}

/// Parse the JSON payload returned by Elementa's `news_list` endpoint.
pub fn parse_news_list_json(raw: &str) -> Result<Vec<SilverPalaceArticle>, String> {
    let val: serde_json::Value =
        serde_json::from_str(raw).map_err(|e| format!("Invalid Silver Palace news JSON: {e}"))?;
    let code = val.get("code").and_then(|v| v.as_i64()).unwrap_or(-1);
    if code != 0 {
        let desc = val
            .get("desc")
            .and_then(|v| v.as_str())
            .unwrap_or("unknown error");
        return Err(format!("Silver Palace news API error (code {code}): {desc}"));
    }

    let list = val
        .get("data")
        .and_then(|d| d.get("list"))
        .and_then(|l| l.as_array())
        .ok_or_else(|| "Silver Palace news response missing data.list".to_string())?;

    let mut articles = Vec::with_capacity(list.len());
    for item in list {
        let Some(id) = parse_strict_numeric_id(item.get("id")) else {
            continue;
        };
        let Some(title) = item
            .get("title")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
        else {
            continue;
        };
        let description = item
            .get("desc")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .unwrap_or("")
            .to_string();
        let category = normalize_category(item.get("category").and_then(|v| v.as_str()));
        let cover_url = item
            .get("banner_img")
            .and_then(|v| v.as_str())
            .and_then(validate_elementa_image_url)
            .or_else(|| {
                item.get("cover")
                    .and_then(|v| v.as_str())
                    .and_then(validate_elementa_image_url)
            });
        let published_at = parse_unix_i64(item.get("show_time"));
        let publish_date = item
            .get("publish_date")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        articles.push(SilverPalaceArticle {
            id,
            title,
            description,
            category,
            cover_url,
            published_at,
            publish_date,
        });
    }

    Ok(articles)
}

fn fetch_news_with<F>(
    cache_dir: &Path,
    force_refresh: bool,
    fetcher: F,
) -> SilverPalaceNewsResponse
where
    F: FnOnce() -> Result<Vec<SilverPalaceArticle>, String>,
{
    if !force_refresh {
        if let Some(entry) = swr_cache::read_in::<Vec<SilverPalaceArticle>>(
            cache_dir,
            NEWS_CACHE_NAMESPACE,
            NEWS_CACHE_KEY,
            Some(NEWS_FRESH_TTL_SECS),
        ) {
            return SilverPalaceNewsResponse {
                articles: sanitize_articles(entry.data),
                fetched_at: Some(entry.fetched_at as i64),
                stale: false,
                error: None,
            };
        }
    }

    match fetcher() {
        Ok(articles) => {
            let articles = sanitize_articles(articles);
            let now = now_unix_secs();
            let _ = swr_cache::write_at_in(
                cache_dir,
                NEWS_CACHE_NAMESPACE,
                NEWS_CACHE_KEY,
                &articles,
                now,
            );
            SilverPalaceNewsResponse {
                articles,
                fetched_at: Some(now as i64),
                stale: false,
                error: None,
            }
        }
        Err(err) => {
            if let Some(entry) = swr_cache::read_in::<Vec<SilverPalaceArticle>>(
                cache_dir,
                NEWS_CACHE_NAMESPACE,
                NEWS_CACHE_KEY,
                None,
            ) {
                SilverPalaceNewsResponse {
                    articles: sanitize_articles(entry.data),
                    fetched_at: Some(entry.fetched_at as i64),
                    stale: true,
                    error: Some(err),
                }
            } else {
                SilverPalaceNewsResponse {
                    articles: Vec::new(),
                    fetched_at: None,
                    stale: false,
                    error: Some(err),
                }
            }
        }
    }
}

/// Fetch official Silver Palace English news articles with 15-minute SWR cache and stale-on-error fallback.
pub fn fetch_silver_palace_news_sync(force_refresh: bool) -> SilverPalaceNewsResponse {
    fetch_news_with(&swr_cache::default_dir(), force_refresh, || {
        let resp = http_client::get(
            NEWS_API_URL,
            &[("Accept", "application/json")],
            NEWS_TIMEOUT_SECS,
        )?;
        if !resp.is_success() {
            return Err(format!(
                "Silver Palace news API returned HTTP {}",
                resp.status
            ));
        }
        parse_news_list_json(&resp.text_lossy())
    })
}

/// Strictly parse launcher version from a redirect `Location` URL whose filename matches
/// `SilverPalace_<major>.<minor>.<patch>_<build>.exe` (e.g. `SilverPalace_1.2.8_2345.exe` -> `"1.2.8.2345"`).
pub fn parse_launcher_version_from_location(location: &str) -> Option<String> {
    let trimmed = location.trim();
    if trimmed.is_empty() {
        return None;
    }
    let without_query = trimmed.split(['?', '#']).next()?;
    let filename = without_query.rsplit('/').next()?;
    let stem = filename
        .strip_prefix("SilverPalace_")?
        .strip_suffix(".exe")?;
    let (semver_part, build_part) = stem.split_once('_')?;
    if build_part.is_empty() || !build_part.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let parts: Vec<&str> = semver_part.split('.').collect();
    if parts.len() != 3
        || parts
            .iter()
            .any(|p| p.is_empty() || !p.bytes().all(|b| b.is_ascii_digit()))
    {
        return None;
    }
    Some(format!("{}.{}.{}.{}", parts[0], parts[1], parts[2], build_part))
}

fn compute_launcher_update_available(
    local_launcher_version: Option<&str>,
    latest_version: &str,
) -> Option<bool> {
    let local = local_launcher_version
        .map(str::trim)
        .filter(|s| !s.is_empty())?;
    Some(crate::game_updater::version_cmp(latest_version, local) == std::cmp::Ordering::Greater)
}

fn check_launcher_with<F>(
    cache_dir: &Path,
    force_refresh: bool,
    local_launcher_version: Option<&str>,
    fetcher: F,
) -> SilverPalaceLauncherCheck
where
    F: FnOnce() -> Result<String, String>,
{
    if !force_refresh {
        if let Some(entry) = swr_cache::read_in::<String>(
            cache_dir,
            LAUNCHER_CACHE_NAMESPACE,
            LAUNCHER_CACHE_KEY,
            Some(LAUNCHER_FRESH_TTL_SECS),
        ) {
            let update_available =
                compute_launcher_update_available(local_launcher_version, &entry.data);
            return SilverPalaceLauncherCheck {
                latest_version: Some(entry.data),
                update_available,
                checked_at: Some(entry.fetched_at as i64),
                stale: false,
                error: None,
            };
        }
    }

    match fetcher() {
        Ok(latest_version) => {
            let now = now_unix_secs();
            let _ = swr_cache::write_at_in(
                cache_dir,
                LAUNCHER_CACHE_NAMESPACE,
                LAUNCHER_CACHE_KEY,
                &latest_version,
                now,
            );
            let update_available =
                compute_launcher_update_available(local_launcher_version, &latest_version);
            SilverPalaceLauncherCheck {
                latest_version: Some(latest_version),
                update_available,
                checked_at: Some(now as i64),
                stale: false,
                error: None,
            }
        }
        Err(err) => {
            if let Some(entry) = swr_cache::read_in::<String>(
                cache_dir,
                LAUNCHER_CACHE_NAMESPACE,
                LAUNCHER_CACHE_KEY,
                None,
            ) {
                let update_available =
                    compute_launcher_update_available(local_launcher_version, &entry.data);
                SilverPalaceLauncherCheck {
                    latest_version: Some(entry.data),
                    update_available,
                    checked_at: Some(entry.fetched_at as i64),
                    stale: true,
                    error: Some(err),
                }
            } else {
                SilverPalaceLauncherCheck {
                    latest_version: None,
                    update_available: None,
                    checked_at: None,
                    stale: false,
                    error: Some(err),
                }
            }
        }
    }
}

/// Check the latest official Silver Palace launcher version via a redirect-disabled GET against
/// Elementa's launcher download endpoint (6-hour SWR cache, stale-on-error fallback).
///
/// Compares ONLY against the local `launcherVersion` from `%APPDATA%\SilverPalaceLauncherGlobal\template\version.json`.
pub fn check_silver_palace_launcher_sync(force_refresh: bool) -> SilverPalaceLauncherCheck {
    let local_launcher_version = silver_palace_install::read_local_launcher_version();
    check_launcher_with(
        &swr_cache::default_dir(),
        force_refresh,
        local_launcher_version.as_deref(),
        || {
            let (status, location) = http_client::get_no_redirect_location(
                LAUNCHER_DOWNLOAD_URL,
                &[],
                LAUNCHER_TIMEOUT_SECS,
            )?;
            if !(300..400).contains(&status) {
                return Err(format!(
                    "Expected redirect from Silver Palace launcher endpoint, got HTTP {status}"
                ));
            }
            let loc = location.ok_or_else(|| {
                "Silver Palace launcher redirect missing Location header".to_string()
            })?;
            parse_launcher_version_from_location(&loc).ok_or_else(|| {
                "Could not parse Silver Palace launcher version from redirect Location".to_string()
            })
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TMP_SEQ: AtomicU64 = AtomicU64::new(1);

    fn make_temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_sp_api_test_{}_{}_{}",
            label,
            std::process::id(),
            TMP_SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp test dir");
        dir
    }

    #[test]
    fn redirect_location_filename_parser_extracts_version_and_rejects_unexpected() {
        assert_eq!(
            parse_launcher_version_from_location(
                "https://p7m2vn8h.elementagames.com/lch/9fd4/43bb7281f969496b/cJSm2O2c/SilverPalace_1.2.8_2345.exe?"
            ),
            Some("1.2.8.2345".to_string())
        );
        assert_eq!(
            parse_launcher_version_from_location(
                "https://p7m2vn8h.elementagames.com/SilverPalace_2.0.10_98765.exe?token=abc#frag"
            ),
            Some("2.0.10.98765".to_string())
        );
        assert_eq!(
            parse_launcher_version_from_location(
                "https://p7m2vn8h.elementagames.com/OtherGame_1.2.8_2345.exe"
            ),
            None
        );
        assert_eq!(
            parse_launcher_version_from_location(
                "https://p7m2vn8h.elementagames.com/SilverPalace_1.2_2345.exe"
            ),
            None
        );
        assert_eq!(
            parse_launcher_version_from_location(
                "https://p7m2vn8h.elementagames.com/SilverPalace_1.2.8_beta.exe"
            ),
            None
        );
        assert_eq!(
            parse_launcher_version_from_location(
                "https://p7m2vn8h.elementagames.com/SilverPalace_1.2.8_2345.zip"
            ),
            None
        );
    }

    #[test]
    fn news_json_parser_normalizes_categories_filters_hosts_and_validates_code() {
        let ok_json = r#"{
            "code": 0,
            "desc": "ok",
            "data": {
                "list": [
                    {
                        "id": "292",
                        "title": "  Limited-Time Monologue  ",
                        "desc": "  Banner details  ",
                        "cover": "https://s.elementagames.com/cover.jpg",
                        "banner_img": "https://s.elementagames.com/banner.jpg",
                        "category": "events",
                        "show_time": 1797213600,
                        "publish_date": "2026-12-14"
                    },
                    {
                        "id": "236",
                        "title": "Field Manual",
                        "desc": "Read more",
                        "cover": "https://evil.example.com/bad.png",
                        "banner_img": "http://s.elementagames.com/insecure.png",
                        "category": "NEWS",
                        "show_time": 1797067800,
                        "publish_date": "2026-12-12"
                    },
                    {
                        "id": "100",
                        "title": "Misc Entry",
                        "desc": "",
                        "category": "patch_notes",
                        "show_time": 1797000000,
                        "publish_date": ""
                    },
                    {
                        "id": "bad-id",
                        "title": "Should be skipped",
                        "category": "announcements",
                        "show_time": 1797000000
                    }
                ]
            }
        }"#;

        let articles = parse_news_list_json(ok_json).expect("valid news");
        assert_eq!(articles.len(), 3);

        assert_eq!(articles[0].id, "292");
        assert_eq!(articles[0].title, "Limited-Time Monologue");
        assert_eq!(articles[0].description, "Banner details");
        assert_eq!(articles[0].category, "events");
        assert_eq!(
            articles[0].cover_url.as_deref(),
            Some("https://s.elementagames.com/banner.jpg")
        );
        assert_eq!(articles[0].published_at, 1797213600);
        assert_eq!(articles[0].publish_date.as_deref(), Some("2026-12-14"));

        assert_eq!(articles[1].category, "news");
        assert_eq!(articles[1].cover_url, None);

        assert_eq!(articles[2].category, "other");
        assert_eq!(articles[2].publish_date, None);

        let err_json = r#"{"code": 500, "desc": "maintenance"}"#;
        assert!(parse_news_list_json(err_json).is_err());
    }

    #[test]
    fn news_and_launcher_swr_cache_and_stale_fallback_work() {
        let tmp = make_temp_dir("swr");

        // 1. News fresh populate -> cache hit -> force_refresh error falls back stale
        let sample = vec![SilverPalaceArticle {
            id: "292".to_string(),
            title: "Test".to_string(),
            description: "Desc".to_string(),
            category: "events".to_string(),
            cover_url: None,
            published_at: 1797213600,
            publish_date: Some("2026-12-14".to_string()),
        }];
        let first = fetch_news_with(&tmp, false, || Ok(sample.clone()));
        assert!(!first.stale);
        assert!(first.error.is_none());
        assert_eq!(first.articles, sample);
        assert!(first.fetched_at.is_some());

        let cached = fetch_news_with(&tmp, false, || Err("should not hit network".to_string()));
        assert!(!cached.stale);
        assert!(cached.error.is_none());
        assert_eq!(cached.articles, sample);

        let stale = fetch_news_with(&tmp, true, || Err("offline".to_string()));
        assert!(stale.stale);
        assert_eq!(stale.error.as_deref(), Some("offline"));
        assert_eq!(stale.articles, sample);
        assert_eq!(stale.fetched_at, first.fetched_at);

        // 2. Launcher check compares against local launcher version (or None when unknown)
        let l1 = check_launcher_with(&tmp, false, Some("1.2.8.2345"), || {
            Ok("1.2.9.2400".to_string())
        });
        assert_eq!(l1.latest_version.as_deref(), Some("1.2.9.2400"));
        assert_eq!(l1.update_available, Some(true));
        assert!(!l1.stale);

        // Same cached latest version, but local launcher is now up to date
        let l2 = check_launcher_with(&tmp, false, Some("1.2.9.2400"), || {
            Err("should not hit network".to_string())
        });
        assert_eq!(l2.update_available, Some(false));

        // Unknown local launcher version -> update_available is None
        let l3 = check_launcher_with(&tmp, false, None, || {
            Err("should not hit network".to_string())
        });
        assert_eq!(l3.update_available, None);

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn cached_news_revalidates_cover_urls_and_numeric_ids_on_read() {
        let tmp = make_temp_dir("cache_sanitize");
        let now = now_unix_secs();

        // Seed swr_cache directly with a tampered snapshot containing untrusted cover_urls and a bad id.
        let tampered = vec![
            SilverPalaceArticle {
                id: "292".to_string(),
                title: "Trusted".to_string(),
                description: "Ok".to_string(),
                category: "events".to_string(),
                cover_url: Some("https://s.elementagames.com/valid.jpg".to_string()),
                published_at: 1797213600,
                publish_date: Some("2026-12-14".to_string()),
            },
            SilverPalaceArticle {
                id: "293".to_string(),
                title: "HTTP Evil".to_string(),
                description: "Bad scheme".to_string(),
                category: "news".to_string(),
                cover_url: Some("http://evil.example/img.png".to_string()),
                published_at: 1797213500,
                publish_date: None,
            },
            SilverPalaceArticle {
                id: "294".to_string(),
                title: "HTTPS Untrusted".to_string(),
                description: "Bad host".to_string(),
                category: "announcements".to_string(),
                cover_url: Some("https://untrusted.example/x.jpg".to_string()),
                published_at: 1797213400,
                publish_date: None,
            },
            SilverPalaceArticle {
                id: "295".to_string(),
                title: "HTTP Elementa".to_string(),
                description: "Insecure scheme on Elementa host".to_string(),
                category: "news".to_string(),
                cover_url: Some("http://s.elementagames.com/insecure.png".to_string()),
                published_at: 1797213300,
                publish_date: None,
            },
            SilverPalaceArticle {
                id: "bad-id-999".to_string(),
                title: "Non-numeric ID".to_string(),
                description: "Must be dropped".to_string(),
                category: "news".to_string(),
                cover_url: Some("https://s.elementagames.com/valid.jpg".to_string()),
                published_at: 1797213200,
                publish_date: None,
            },
        ];

        swr_cache::write_at_in(
            &tmp,
            NEWS_CACHE_NAMESPACE,
            NEWS_CACHE_KEY,
            &tampered,
            now,
        )
        .expect("seed cache");

        let assert_sanitized = |resp: &SilverPalaceNewsResponse| {
            assert_eq!(resp.articles.len(), 4, "non-numeric article id must be dropped");
            assert_eq!(resp.articles[0].id, "292");
            assert_eq!(
                resp.articles[0].cover_url.as_deref(),
                Some("https://s.elementagames.com/valid.jpg")
            );
            assert_eq!(resp.articles[1].id, "293");
            assert_eq!(resp.articles[1].cover_url, None);
            assert_eq!(resp.articles[2].id, "294");
            assert_eq!(resp.articles[2].cover_url, None);
            assert_eq!(resp.articles[3].id, "295");
            assert_eq!(resp.articles[3].cover_url, None);
        };

        // 1. Fresh cache hit must sanitize on read.
        let fresh = fetch_news_with(&tmp, false, || Err("should not hit network".to_string()));
        assert!(!fresh.stale);
        assert!(fresh.error.is_none());
        assert_sanitized(&fresh);

        // 2. Stale-on-error fallback must also sanitize on read.
        let stale = fetch_news_with(&tmp, true, || Err("offline".to_string()));
        assert!(stale.stale);
        assert_eq!(stale.error.as_deref(), Some("offline"));
        assert_sanitized(&stale);

        let _ = fs::remove_dir_all(&tmp);
    }

    /// Live read-only verification against this machine's Silver Palace install and public Elementa endpoints.
    #[test]
    #[ignore]
    fn live_silver_palace_local_install_and_public_api_read_only() {
        let info = get_silver_palace_install_sync();
        eprintln!("install={info:#?}");
        assert!(info.game_installed);
        assert!(info.launcher_installed);
        assert_eq!(
            info.game_exe.as_deref(),
            Some(r"D:\SilverPalaceLauncherGlobal\Silver Palace\SilverPalaceClient.exe")
        );
        assert_eq!(
            info.launcher_exe.as_deref(),
            Some(r"D:\SilverPalaceLauncherGlobal\Launcher.exe")
        );
        assert_eq!(info.game_version.as_deref(), Some("1.0.1.0"));
        assert_eq!(info.launcher_version.as_deref(), Some("1.2.8.2345"));
        assert!(!info.events.is_empty(), "expected local manifest events");

        let launcher_check = check_silver_palace_launcher_sync(true);
        eprintln!("launcher_check={launcher_check:#?}");
        assert!(launcher_check.error.is_none(), "launcher check error: {:?}", launcher_check.error);
        assert!(launcher_check.latest_version.is_some());

        let news = fetch_silver_palace_news_sync(true);
        eprintln!("news count={} fetched_at={:?} err={:?}", news.articles.len(), news.fetched_at, news.error);
        assert!(news.error.is_none(), "news error: {:?}", news.error);
        assert!(!news.articles.is_empty());
    }
}
