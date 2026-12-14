//! Silver Palace local installation resolution, metadata parsing, launcher discovery, and launching.
//!
//! Single source of truth shared across `silver_palace_api`, `game_detect`, `runner`, and
//! `game_updater::platform`. Performs pure local filesystem I/O (zero network requests).

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

pub const BOOTSTRAPPER_EXE: &str = "SilverPalaceClient.exe";
pub const SHIPPING_EXE: &str = "SilverPalaceClient-Win64-Shipping.exe";
pub const LAUNCHER_EXE: &str = "Launcher.exe";
pub const LAUNCHER_GLOBAL_EXE: &str = "SilverPalaceLauncherGlobal.exe";
pub const MONITOR_GLOBAL_EXE: &str = "SilverPalaceMonitorGlobal.exe";
const MAX_MARKER_META_BYTES: u64 = 256 * 1024;

/// Relative game executable candidates probed across mounted drives when binding & configured paths are absent.
pub const GAME_EXE_RELATIVE_CANDIDATES: &[&str] = &[
    r"SilverPalaceLauncherGlobal\Silver Palace\SilverPalaceClient.exe",
    r"Program Files\SilverPalaceLauncherGlobal\Silver Palace\SilverPalaceClient.exe",
    r"Program Files (x86)\SilverPalaceLauncherGlobal\Silver Palace\SilverPalaceClient.exe",
    r"Games\SilverPalaceLauncherGlobal\Silver Palace\SilverPalaceClient.exe",
    r"Silver Palace\SilverPalaceClient.exe",
    r"Games\Silver Palace\SilverPalaceClient.exe",
];

/// Canonical launcher root directories probed across mounted drives (always validated via [`is_valid_launcher_root`]).
const LAUNCHER_ROOT_RELATIVE_CANDIDATES: &[&str] = &[
    r"SilverPalaceLauncherGlobal",
    r"Program Files\SilverPalaceLauncherGlobal",
    r"Program Files (x86)\SilverPalaceLauncherGlobal",
    r"Games\SilverPalaceLauncherGlobal",
];

/// Trusted Elementa CDN hosts allowed for manifest event artwork URLs.
const TRUSTED_MANIFEST_IMAGE_HOSTS: &[&str] = &[
    "s.elementagames.com",
    "p7m2vn8h.elementagames.com",
    "silverpalace.elementagames.com",
];

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SilverPalaceInstall {
    pub game_root: Option<PathBuf>,
    pub game_exe: Option<PathBuf>,
    pub launcher_exe: Option<PathBuf>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SilverPalaceGameMeta {
    pub version: Option<String>,
    pub region: Option<String>,
    pub environment: Option<String>,
    pub install_date: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SilverPalaceLauncherMeta {
    pub launcher_version: Option<String>,
    pub template_version: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SilverPalaceEvent {
    pub article_id: String,
    pub title: String,
    pub start_time_ms: Option<i64>,
    pub end_time_ms: i64,
    pub image_url: Option<String>,
}

/// `%APPDATA%\SilverPalaceLauncherGlobal`.
pub fn appdata_dir() -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|base| PathBuf::from(base).join("SilverPalaceLauncherGlobal"))
}

fn strip_utf8_bom(raw: &str) -> &str {
    raw.strip_prefix('\u{feff}').unwrap_or(raw)
}

fn first_non_empty_line(raw: &str) -> Option<&str> {
    strip_utf8_bom(raw)
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
}

fn normalize_windows_path_string(raw: &str) -> PathBuf {
    let trimmed = raw.trim();
    #[cfg(windows)]
    {
        PathBuf::from(trimmed.replace('/', "\\"))
    }
    #[cfg(not(windows))]
    {
        PathBuf::from(trimmed)
    }
}

fn non_empty_trimmed(val: Option<&serde_json::Value>) -> Option<String> {
    val.and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn read_small_text_file(path: &Path) -> Option<String> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > MAX_MARKER_META_BYTES {
        return None;
    }
    fs::read_to_string(path).ok()
}

fn is_silver_palace_identifier(raw: &str) -> bool {
    let lower = raw.trim().to_ascii_lowercase();
    lower.contains("silverpalace") || lower.contains("sdk_launchen")
}

/// Returns `true` only if `hesdk_monitor_meta.json` is valid JSON whose identity fields
/// positively identify Silver Palace (e.g. `bundle_name: "com.elementagames.silverpalace.pc"`
/// or `appId: "sdk_launchen_prod"`). Rejects generic or unrelated HeSDK games.
fn is_silver_palace_monitor_meta(path: &Path) -> bool {
    let Some(raw) = read_small_text_file(path) else {
        return false;
    };
    let Ok(val) = serde_json::from_str::<serde_json::Value>(strip_utf8_bom(&raw)) else {
        return false;
    };
    let Some(obj) = val.as_object() else {
        return false;
    };
    for key in ["bundle_name", "appName", "app_index", "appId", "app_id"] {
        if let Some(s) = obj.get(key).and_then(|v| v.as_str()) {
            if is_silver_palace_identifier(s) {
                return true;
            }
        }
    }
    false
}

/// Returns `true` only if `app.conf.dat` contains a valid Silver Palace path binding entry
/// (`SilverPalacerPath` / `SilverPalacePath`).
fn is_silver_palace_app_conf(path: &Path) -> bool {
    let Some(raw) = read_small_text_file(path) else {
        return false;
    };
    parse_binding_game_root(&raw).is_some()
}

/// Returns `true` if `dir` itself holds positive Silver Palace-specific launcher evidence:
/// - `SilverPalaceLauncherGlobal.exe` or `SilverPalaceMonitorGlobal.exe`
/// - `resource\SilverPlaceLauncher.manifest` or `resource\qss\silverplacelauncher.kuip`
/// - `hesdk_monitor_meta.json` whose JSON identity fields identify Silver Palace / `sdk_launchen`
/// - `app.conf.dat` whose JSON payload carries a Silver Palace path binding key
fn has_silver_palace_launcher_marker(dir: &Path) -> bool {
    if dir.join(LAUNCHER_GLOBAL_EXE).is_file()
        || dir.join(MONITOR_GLOBAL_EXE).is_file()
        || dir
            .join("resource")
            .join("SilverPlaceLauncher.manifest")
            .is_file()
        || dir
            .join("resource")
            .join("qss")
            .join("silverplacelauncher.kuip")
            .is_file()
    {
        return true;
    }
    if is_silver_palace_monitor_meta(&dir.join("hesdk_monitor_meta.json")) {
        return true;
    }
    if is_silver_palace_app_conf(&dir.join("app.conf.dat")) {
        return true;
    }
    false
}

fn is_version_dir_name(name: &str) -> bool {
    name.contains('.')
        && name.split('.').all(|part| {
            !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit())
        })
}

/// Strictly validates that `dir` is an official Silver Palace launcher root containing `Launcher.exe`
/// plus positive Silver Palace-specific launcher evidence (either directly in `dir` or inside an
/// immediate versioned subdirectory such as `1.2.8.2345\`).
///
/// Rejects arbitrary generic folders that merely contain an unrelated `Launcher.exe`,
/// `Uninstaller.exe`, or an unrelated game's `hesdk_monitor_meta.json`.
pub fn is_valid_launcher_root(dir: &Path) -> bool {
    if !dir.join(LAUNCHER_EXE).is_file() {
        return false;
    }
    if has_silver_palace_launcher_marker(dir) {
        return true;
    }
    let Ok(rd) = fs::read_dir(dir) else {
        return false;
    };
    for entry in rd.flatten() {
        if !entry.file_name().to_str().is_some_and(is_version_dir_name) {
            continue;
        }
        let p = entry.path();
        if p.is_dir() && has_silver_palace_launcher_marker(&p) {
            return true;
        }
    }
    false
}

fn validated_launcher_in(dir: &Path) -> Option<PathBuf> {
    is_valid_launcher_root(dir).then(|| dir.join(LAUNCHER_EXE))
}

fn game_inside_launcher_root(launcher_root: &Path) -> Option<(PathBuf, PathBuf)> {
    let game_root = launcher_root.join("Silver Palace");
    let bootstrapper = game_root.join(BOOTSTRAPPER_EXE);
    if bootstrapper.is_file() {
        Some((game_root, bootstrapper))
    } else {
        None
    }
}

/// Normalize a user-configured path pointing at any of:
/// 1. Bootstrapper: `<game_root>\SilverPalaceClient.exe`
/// 2. Shipping exe: `<game_root>\SilverPalace\Binaries\Win64\SilverPalaceClient-Win64-Shipping.exe`
/// 3. Official launcher: `<launcher_root>\Launcher.exe`
/// 4. Versioned launcher exe: `<launcher_root>\<ver>\SilverPalaceLauncherGlobal.exe` (or direct)
/// 5. A directory matching `<game_root>` or `<launcher_root>`.
pub fn normalize_configured_path(configured: &Path) -> SilverPalaceInstall {
    let mut out = SilverPalaceInstall::default();
    if configured.as_os_str().is_empty() {
        return out;
    }

    if configured.is_dir() {
        let bootstrapper = configured.join(BOOTSTRAPPER_EXE);
        if bootstrapper.is_file() {
            out.game_root = Some(configured.to_path_buf());
            out.game_exe = Some(bootstrapper);
            if let Some(parent) = configured.parent() {
                out.launcher_exe = validated_launcher_in(parent);
            }
            return out;
        }
        if let Some(launcher) = validated_launcher_in(configured) {
            out.launcher_exe = Some(launcher);
            if let Some((gr, ge)) = game_inside_launcher_root(configured) {
                out.game_root = Some(gr);
                out.game_exe = Some(ge);
            }
        }
        return out;
    }

    if !configured.is_file() {
        return out;
    }

    let fname_lower = configured
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    if fname_lower == BOOTSTRAPPER_EXE.to_ascii_lowercase() {
        if let Some(game_root) = configured.parent() {
            out.game_root = Some(game_root.to_path_buf());
            out.game_exe = Some(configured.to_path_buf());
            if let Some(parent) = game_root.parent() {
                out.launcher_exe = validated_launcher_in(parent);
            }
        }
        return out;
    }

    if fname_lower == SHIPPING_EXE.to_ascii_lowercase() {
        // Expected layout: <game_root>\SilverPalace\Binaries\Win64\SilverPalaceClient-Win64-Shipping.exe
        let maybe_game_root = configured
            .parent() // Win64
            .and_then(Path::parent) // Binaries
            .and_then(Path::parent) // SilverPalace
            .and_then(Path::parent); // <game_root>
        if let Some(game_root) = maybe_game_root {
            let bootstrapper = game_root.join(BOOTSTRAPPER_EXE);
            if bootstrapper.is_file() {
                out.game_root = Some(game_root.to_path_buf());
                out.game_exe = Some(bootstrapper);
                if let Some(parent) = game_root.parent() {
                    out.launcher_exe = validated_launcher_in(parent);
                }
                return out;
            }
            // If game_root has SilverPalace\Binaries\Win64 structure even without bootstrapper
            out.game_root = Some(game_root.to_path_buf());
            out.game_exe = Some(configured.to_path_buf());
            if let Some(parent) = game_root.parent() {
                out.launcher_exe = validated_launcher_in(parent);
            }
        }
        return out;
    }

    if fname_lower == LAUNCHER_EXE.to_ascii_lowercase() {
        if let Some(launcher_root) = configured.parent() {
            if let Some(launcher) = validated_launcher_in(launcher_root) {
                out.launcher_exe = Some(launcher);
                if let Some((gr, ge)) = game_inside_launcher_root(launcher_root) {
                    out.game_root = Some(gr);
                    out.game_exe = Some(ge);
                }
            }
        }
        return out;
    }

    if fname_lower == LAUNCHER_GLOBAL_EXE.to_ascii_lowercase() {
        // Could be <launcher_root>\<ver>\SilverPalaceLauncherGlobal.exe or <launcher_root>\SilverPalaceLauncherGlobal.exe
        if let Some(parent) = configured.parent() {
            let candidate_root = if validated_launcher_in(parent).is_some() {
                Some(parent)
            } else {
                parent.parent().filter(|gp| validated_launcher_in(gp).is_some())
            };
            if let Some(launcher_root) = candidate_root {
                out.launcher_exe = Some(launcher_root.join(LAUNCHER_EXE));
                if let Some((gr, ge)) = game_inside_launcher_root(launcher_root) {
                    out.game_root = Some(gr);
                    out.game_exe = Some(ge);
                }
            }
        }
    }

    out
}

/// Parse `%APPDATA%\SilverPalaceLauncherGlobal\game_install_binding.conf.dat` contents and return
/// the bound game root directory (does not check disk existence).
///
/// Format: optional UTF-8 BOM, line 1 is a JSON array of objects containing the official typo key
/// `SilverPalacerPath` (with `SilverPalacePath` fallback), line 2 is a SHA-256 checksum (ignored).
pub fn parse_binding_game_root(content: &str) -> Option<PathBuf> {
    let line = first_non_empty_line(content)?;
    let parsed: serde_json::Value = serde_json::from_str(line).ok()?;
    let items = parsed.as_array()?;

    // Prefer the official `SilverPalacerPath` typo key; fall back to `SilverPalacePath`.
    for key in ["SilverPalacerPath", "SilverPalacePath"] {
        for obj in items {
            if let Some(raw_path) = non_empty_trimmed(obj.get(key)) {
                return Some(normalize_windows_path_string(&raw_path));
            }
        }
    }
    None
}

/// Detect `<game_root>\SilverPalaceClient.exe` from `<appdata>\game_install_binding.conf.dat`,
/// validating that the bootstrapper executable actually exists on disk.
pub fn detect_from_binding_in(appdata: &Path) -> Option<PathBuf> {
    let binding_path = appdata.join("game_install_binding.conf.dat");
    let raw = fs::read_to_string(binding_path).ok()?;
    let game_root = parse_binding_game_root(&raw)?;
    let exe = game_root.join(BOOTSTRAPPER_EXE);
    exe.is_file().then_some(exe)
}

/// Detect Silver Palace's canonical bootstrapper exe from `%APPDATA%\SilverPalaceLauncherGlobal\game_install_binding.conf.dat`.
pub fn detect_from_binding() -> Option<String> {
    let appdata = appdata_dir()?;
    detect_from_binding_in(&appdata).map(|p| p.to_string_lossy().to_string())
}

/// Resolve game root, canonical game executable, and validated official launcher executable using
/// injectable inputs (configured exe, appdata directory, and mounted drive roots such as `["C:", "D:"]`).
pub fn resolve_install_with(
    configured_exe: Option<&Path>,
    appdata: Option<&Path>,
    drives: &[String],
) -> SilverPalaceInstall {
    let mut out = configured_exe
        .map(normalize_configured_path)
        .unwrap_or_default();

    // 1. Game discovery: binding file -> canonical mounted-drive probes
    if out.game_exe.is_none() {
        if let Some(exe) = appdata.and_then(detect_from_binding_in) {
            out.game_root = exe.parent().map(Path::to_path_buf);
            out.game_exe = Some(exe);
        }
    }
    if out.game_exe.is_none() {
        'game_probe: for drive in drives {
            for rel in GAME_EXE_RELATIVE_CANDIDATES {
                let candidate = PathBuf::from(format!(r"{drive}\{rel}"));
                if candidate.is_file() {
                    out.game_root = candidate.parent().map(Path::to_path_buf);
                    out.game_exe = Some(candidate);
                    break 'game_probe;
                }
            }
        }
    }

    // 2. Launcher discovery: sibling parent of game_root (strictly validated) -> canonical drive probes
    if out.launcher_exe.is_none() {
        if let Some(parent) = out.game_root.as_deref().and_then(Path::parent) {
            out.launcher_exe = validated_launcher_in(parent);
        }
    }
    if out.launcher_exe.is_none() {
        'launcher_probe: for drive in drives {
            for rel in LAUNCHER_ROOT_RELATIVE_CANDIDATES {
                let dir = PathBuf::from(format!(r"{drive}\{rel}"));
                if let Some(launcher) = validated_launcher_in(&dir) {
                    out.launcher_exe = Some(launcher);
                    if out.game_exe.is_none() {
                        if let Some((gr, ge)) = game_inside_launcher_root(&dir) {
                            out.game_root = Some(gr);
                            out.game_exe = Some(ge);
                        }
                    }
                    break 'launcher_probe;
                }
            }
        }
    }

    out
}

/// Resolve the live Silver Palace installation on the current machine.
pub fn resolve_install(configured_exe: Option<&Path>) -> SilverPalaceInstall {
    let appdata = appdata_dir();
    let drives = crate::game_detect::mounted_drives();
    resolve_install_with(configured_exe, appdata.as_deref(), &drives)
}

/// Parse `<game_root>\SDKGamedata\Version\game.conf.dat`.
///
/// Format: optional UTF-8 BOM, line 1 is a JSON array of single-key objects, line 2 is a checksum.
pub fn parse_game_conf(content: &str) -> SilverPalaceGameMeta {
    let mut meta = SilverPalaceGameMeta::default();
    let Some(line) = first_non_empty_line(content) else {
        return meta;
    };
    let Ok(parsed) = serde_json::from_str::<serde_json::Value>(line) else {
        return meta;
    };
    let Some(items) = parsed.as_array() else {
        return meta;
    };

    for item in items {
        let Some(obj) = item.as_object() else {
            continue;
        };
        if meta.version.is_none() {
            meta.version = non_empty_trimmed(obj.get("gamePackageVersion"));
        }
        if meta.region.is_none() {
            meta.region = non_empty_trimmed(obj.get("gamePackageRegion"));
        }
        if meta.environment.is_none() {
            meta.environment = non_empty_trimmed(obj.get("gamePackageEnv"));
        }
        if meta.install_date.is_none() {
            meta.install_date = non_empty_trimmed(obj.get("GameInstallTime"));
        }
    }
    meta
}

/// Read `<game_root>\SDKGamedata\Version\game.conf.dat` (read-only, never mutates the file).
pub fn read_game_meta(game_root: &Path) -> SilverPalaceGameMeta {
    let path = game_root
        .join("SDKGamedata")
        .join("Version")
        .join("game.conf.dat");
    fs::read_to_string(path)
        .map(|raw| parse_game_conf(&raw))
        .unwrap_or_default()
}

/// Parse `%APPDATA%\SilverPalaceLauncherGlobal\template\version.json`.
pub fn parse_template_version(content: &str) -> SilverPalaceLauncherMeta {
    let Ok(val) = serde_json::from_str::<serde_json::Value>(strip_utf8_bom(content)) else {
        return SilverPalaceLauncherMeta::default();
    };
    SilverPalaceLauncherMeta {
        launcher_version: non_empty_trimmed(val.get("launcherVersion")),
        template_version: non_empty_trimmed(val.get("templateVersion")),
    }
}

/// Read `<appdata>\template\version.json`.
pub fn read_launcher_meta_in(appdata: &Path) -> SilverPalaceLauncherMeta {
    let path = appdata.join("template").join("version.json");
    fs::read_to_string(path)
        .map(|raw| parse_template_version(&raw))
        .unwrap_or_default()
}

/// Read the local installed launcher version (`launcherVersion`) from `%APPDATA%\SilverPalaceLauncherGlobal\template\version.json`.
pub fn read_local_launcher_version() -> Option<String> {
    let appdata = appdata_dir()?;
    read_launcher_meta_in(&appdata).launcher_version
}

/// Strictly extract numeric article ID from an official Silver Palace news link, e.g.:
/// `https://silverpalace.elementagames.com/en-us/newsDetail?id=268` -> `Some("268")`.
pub fn extract_official_article_id(raw_url: &str) -> Option<String> {
    let trimmed = raw_url.trim();
    let rest = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("HTTPS://"))?;

    let slash_idx = rest.find('/')?;
    let host = &rest[..slash_idx];
    if !host.eq_ignore_ascii_case("silverpalace.elementagames.com") {
        return None;
    }

    let path_and_query = &rest[slash_idx..];
    let without_frag = path_and_query.split('#').next()?;
    let (path, query) = without_frag.split_once('?')?;
    if !path.ends_with("/newsDetail") {
        return None;
    }

    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == "id"
                && !v.is_empty()
                && v.len() <= 20
                && v.bytes().all(|b| b.is_ascii_digit())
            {
                return Some(v.to_string());
            }
        }
    }
    None
}

/// Extract lowercase host from an HTTPS URL (rejecting non-HTTPS, credentials, whitespace, or ports).
fn extract_https_host(raw_url: &str) -> Option<String> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() || trimmed.chars().any(char::is_whitespace) {
        return None;
    }
    let rest = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("HTTPS://"))?;
    let authority = rest.split(['/', '?', '#']).next()?;
    if authority.is_empty() || authority.contains('@') || authority.contains(':') {
        return None;
    }
    if !authority
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-')
    {
        return None;
    }
    Some(authority.to_ascii_lowercase())
}

/// Validate an image URL for manifest events against the explicit Elementa host allowlist.
pub fn validate_manifest_image_url(raw_url: &str) -> Option<String> {
    let host = extract_https_host(raw_url)?;
    TRUSTED_MANIFEST_IMAGE_HOSTS
        .contains(&host.as_str())
        .then(|| raw_url.trim().to_string())
}

/// Validate an image URL on HTTPS `*.elementagames.com` (or `elementagames.com`).
pub fn validate_elementa_image_url(raw_url: &str) -> Option<String> {
    let host = extract_https_host(raw_url)?;
    let trusted = host == "elementagames.com" || host.ends_with(".elementagames.com");
    trusted.then(|| raw_url.trim().to_string())
}

fn pick_lang_entry(item: &serde_json::Value) -> Option<&serde_json::Value> {
    let langs = item.get("langs")?.as_object()?;
    if let Some(en) = langs.get("en_US") {
        return Some(en);
    }
    langs.values().next()
}

fn extract_entry_image_url(lang_entry: &serde_json::Value) -> Option<String> {
    let img = lang_entry.get("image")?;
    let raw = img
        .as_str()
        .or_else(|| img.get("cdn").and_then(|v| v.as_str()))?;
    validate_manifest_image_url(raw)
}

/// Parse timed events from `%APPDATA%\SilverPalaceLauncherGlobal\template\manifest.json`.
///
/// Combines `modules.active` (higher priority on duplicate `article_id`) and
/// `modules.announcements`, enriching missing artwork from `modules.carousel` by `article_id`,
/// and sorts ascending by `end_time_ms`.
pub fn parse_manifest_events(content: &str) -> Vec<SilverPalaceEvent> {
    let Ok(root) = serde_json::from_str::<serde_json::Value>(strip_utf8_bom(content)) else {
        return Vec::new();
    };
    let Some(modules) = root.get("modules") else {
        return Vec::new();
    };

    // Index carousel artwork by numeric article_id so active/announcement entries can enrich thumbnails.
    let mut carousel_images: HashMap<String, String> = HashMap::new();
    if let Some(carousel) = modules.get("carousel").and_then(|v| v.as_array()) {
        for item in carousel {
            let Some(lang) = pick_lang_entry(item) else {
                continue;
            };
            let link = lang
                .get("image")
                .and_then(|img| img.get("link"))
                .and_then(|v| v.as_str())
                .or_else(|| lang.get("link").and_then(|v| v.as_str()));
            let Some(article_id) = link.and_then(extract_official_article_id) else {
                continue;
            };
            if let Some(img_url) = extract_entry_image_url(lang) {
                carousel_images.entry(article_id).or_insert(img_url);
            }
        }
    }

    let mut seen_ids: HashSet<String> = HashSet::new();
    let mut events: Vec<SilverPalaceEvent> = Vec::new();

    // Process `active` before `announcements` so `active` wins on duplicate `article_id`.
    for section in ["active", "announcements"] {
        let Some(entries) = modules.get(section).and_then(|v| v.as_array()) else {
            continue;
        };
        for item in entries {
            let Some(end_time_ms) = item.get("endTime").and_then(|v| v.as_i64()) else {
                continue;
            };
            if end_time_ms <= 0 {
                continue;
            }
            let start_time_ms = item
                .get("startTime")
                .and_then(|v| v.as_i64())
                .filter(|&t| t > 0);
            let Some(lang) = pick_lang_entry(item) else {
                continue;
            };
            let Some(title) = non_empty_trimmed(lang.get("content")) else {
                continue;
            };
            let Some(article_id) = lang
                .get("link")
                .and_then(|v| v.as_str())
                .and_then(extract_official_article_id)
            else {
                continue;
            };
            if !seen_ids.insert(article_id.clone()) {
                continue;
            }
            let image_url =
                extract_entry_image_url(lang).or_else(|| carousel_images.get(&article_id).cloned());
            events.push(SilverPalaceEvent {
                article_id,
                title,
                start_time_ms,
                end_time_ms,
                image_url,
            });
        }
    }

    events.sort_by(|a, b| {
        a.end_time_ms
            .cmp(&b.end_time_ms)
            .then_with(|| a.article_id.cmp(&b.article_id))
    });
    events
}

/// Read timed events from `<appdata>\template\manifest.json`.
pub fn read_manifest_events_in(appdata: &Path) -> Vec<SilverPalaceEvent> {
    let path = appdata.join("template").join("manifest.json");
    fs::read_to_string(path)
        .map(|raw| parse_manifest_events(&raw))
        .unwrap_or_default()
}

/// Shared launcher spawn helper used by both `runner::launch_game_sync` and
/// `game_updater::platform::open_platform_updater`.
///
/// Spawns the validated official `Launcher.exe` with `--from-shortcut` and its parent directory as
/// working directory, preserving Win32 UAC `ERROR_ELEVATION_REQUIRED` (740) elevation fallback.
pub fn open_silver_palace_launcher(configured_exe: Option<&Path>) -> Result<String, String> {
    let install = resolve_install(configured_exe);
    let launcher_exe = install.launcher_exe.ok_or_else(|| {
        "Silver Palace launcher not found. Set your Silver Palace executable path in Settings → Games & Paths."
            .to_string()
    })?;

    let mut cmd = Command::new(&launcher_exe);
    if let Some(dir) = launcher_exe.parent() {
        cmd.current_dir(dir);
    }
    cmd.arg("--from-shortcut");

    match cmd.spawn() {
        Ok(_) => Ok("Opened Silver Palace Launcher".to_string()),
        Err(e) if e.raw_os_error() == Some(740) => {
            match crate::win32_native::shell_execute_runas(
                &launcher_exe,
                Some("--from-shortcut"),
                launcher_exe.parent(),
                false,
            ) {
                Ok(_) => Ok("Opened Silver Palace Launcher".to_string()),
                Err(crate::win32_native::RunAsError::Cancelled) => Err(
                    "Silver Palace Launcher requires administrator permission — launch cancelled."
                        .to_string(),
                ),
                Err(_) => {
                    Err("Failed to launch Silver Palace Launcher as administrator.".to_string())
                }
            }
        }
        Err(e) => Err(format!(
            "Failed to launch Silver Palace Launcher ({}): {e}",
            launcher_exe.display()
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TMP_SEQ: AtomicU64 = AtomicU64::new(1);

    fn make_temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_sp_test_{}_{}_{}",
            label,
            std::process::id(),
            TMP_SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp test dir");
        dir
    }

    fn touch(path: &Path) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("create parent dirs");
        }
        fs::write(path, b"test").expect("write stub file");
    }

    #[test]
    fn binding_parser_handles_bom_checksum_typo_fallback_and_malformed() {
        let official = "\u{feff}[{\"SilverPalacerPath\":\"D:\\\\SilverPalaceLauncherGlobal\\\\Silver Palace\",\"version\":1}]\ne6e5425a6f21bb83d20d5e15e76d319f2abd7af3a65ea485409ac162b56d1daf\n";
        let root = parse_binding_game_root(official).expect("official binding");
        assert_eq!(
            root,
            normalize_windows_path_string(r"D:\SilverPalaceLauncherGlobal\Silver Palace")
        );

        let fallback_key = "[{\"SilverPalacePath\":\"E:/Games/Silver Palace\"}]\nchecksum\n";
        let root2 = parse_binding_game_root(fallback_key).expect("fallback key");
        assert_eq!(root2, normalize_windows_path_string(r"E:\Games\Silver Palace"));

        assert_eq!(parse_binding_game_root(""), None);
        assert_eq!(parse_binding_game_root("not json"), None);
        assert_eq!(parse_binding_game_root("[{\"SilverPalacerPath\":\"   \"}]"), None);
        assert_eq!(parse_binding_game_root("{}"), None);
    }

    #[test]
    fn binding_detection_validates_bootstrapper_exists() {
        let tmp = make_temp_dir("binding");
        let appdata = tmp.join("appdata");
        let game_dir = tmp.join("Silver Palace");
        fs::create_dir_all(&appdata).unwrap();
        let json_path = game_dir.to_string_lossy().replace('\\', "\\\\");
        fs::write(
            appdata.join("game_install_binding.conf.dat"),
            format!("[{{\"SilverPalacerPath\":\"{json_path}\",\"version\":1}}]\ndeadbeef\n"),
        )
        .unwrap();

        // Missing exe -> rejected
        assert_eq!(detect_from_binding_in(&appdata), None);

        // Create bootstrapper -> accepted
        let exe = game_dir.join(BOOTSTRAPPER_EXE);
        touch(&exe);
        assert_eq!(detect_from_binding_in(&appdata), Some(exe));

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn game_conf_folds_single_key_object_array_with_bom_and_checksum() {
        let raw = "\u{feff}[{\"gamePackageEnv\":\"Release\"},{\"gamePackageVersion\":\"1.0.1.0\"},{\"pakRV\":\"\"},{\"SilverPalacerPath\":\"D:/SilverPalaceLauncherGlobal/Silver Palace\"},{\"gamePackageRegion\":\"glb_release\"},{\"GameInstallTime\":\"2026-12-14\"}]\n6383448eff91bddfe1722327f7963f72ea01dfca103c4c2c2c99d73571ea9002\n";
        let meta = parse_game_conf(raw);
        assert_eq!(meta.version.as_deref(), Some("1.0.1.0"));
        assert_eq!(meta.region.as_deref(), Some("glb_release"));
        assert_eq!(meta.environment.as_deref(), Some("Release"));
        assert_eq!(meta.install_date.as_deref(), Some("2026-12-14"));

        let empty = parse_game_conf("not valid json");
        assert_eq!(empty, SilverPalaceGameMeta::default());
    }

    #[test]
    fn manifest_events_extract_validate_enrich_dedup_and_sort() {
        let raw = r#"{
            "modules": {
                "carousel": [
                    {
                        "langs": {
                            "en_US": {
                                "image": {
                                    "cdn": "https://p7m2vn8h.elementagames.com/lch/banner_268.jpg",
                                    "link": "https://silverpalace.elementagames.com/en-us/newsDetail?id=268"
                                }
                            }
                        }
                    },
                    {
                        "langs": {
                            "en_US": {
                                "image": {
                                    "cdn": "https://evil.example.com/spoof.jpg",
                                    "link": "https://silverpalace.elementagames.com/en-us/newsDetail?id=256"
                                }
                            }
                        }
                    }
                ],
                "active": [
                    {
                        "startTime": 1797213600000,
                        "endTime": 1800827999000,
                        "langs": {
                            "en_US": {
                                "content": "New Discount Packs Overview",
                                "link": "https://silverpalace.elementagames.com/en-us/newsDetail?id=268"
                            }
                        }
                    },
                    {
                        "startTime": 1797213600000,
                        "endTime": 1800999999000,
                        "langs": {
                            "en_US": {
                                "content": "Non-numeric ID should be rejected",
                                "link": "https://silverpalace.elementagames.com/en-us/newsDetail?id=abc123"
                            }
                        }
                    },
                    {
                        "startTime": 1797213600000,
                        "endTime": 1800999999000,
                        "langs": {
                            "en_US": {
                                "content": "Untrusted host should be rejected",
                                "link": "https://evil.example.com/en-us/newsDetail?id=999"
                            }
                        }
                    }
                ],
                "announcements": [
                    {
                        "startTime": 1797213600000,
                        "endTime": 1800827999000,
                        "langs": {
                            "en_US": {
                                "content": "Duplicate Announcement Title (must lose to active)",
                                "link": "https://silverpalace.elementagames.com/en-us/newsDetail?id=268"
                            }
                        }
                    },
                    {
                        "startTime": null,
                        "endTime": 1799035199000,
                        "langs": {
                            "en_US": {
                                "content": "Limited-Time Repertoire",
                                "link": "https://silverpalace.elementagames.com/en-us/newsDetail?id=256"
                            }
                        }
                    }
                ]
            }
        }"#;

        let events = parse_manifest_events(raw);
        assert_eq!(events.len(), 2);
        // Sorted by end_time_ms ascending: 256 comes before 268
        assert_eq!(events[0].article_id, "256");
        assert_eq!(events[0].start_time_ms, None);
        assert_eq!(events[0].end_time_ms, 1799035199000);
        // Untrusted carousel image host rejected -> None
        assert_eq!(events[0].image_url, None);

        // Deduplicated: `active` title won over `announcements`, enriched with trusted carousel CDN image
        assert_eq!(events[1].article_id, "268");
        assert_eq!(events[1].title, "New Discount Packs Overview");
        assert_eq!(events[1].start_time_ms, Some(1797213600000));
        assert_eq!(
            events[1].image_url.as_deref(),
            Some("https://p7m2vn8h.elementagames.com/lch/banner_268.jpg")
        );
    }

    #[test]
    fn layout_normalization_handles_bootstrapper_shipping_launcher_and_rejects_unrelated_launcher() {
        let tmp = make_temp_dir("layout");

        // Valid official layout:
        // <tmp>/SilverPalaceLauncherGlobal/Launcher.exe
        // <tmp>/SilverPalaceLauncherGlobal/1.2.8.2345/SilverPalaceLauncherGlobal.exe
        // <tmp>/SilverPalaceLauncherGlobal/Silver Palace/SilverPalaceClient.exe
        // <tmp>/SilverPalaceLauncherGlobal/Silver Palace/SilverPalace/Binaries/Win64/SilverPalaceClient-Win64-Shipping.exe
        let launcher_root = tmp.join("SilverPalaceLauncherGlobal");
        let launcher_exe = launcher_root.join(LAUNCHER_EXE);
        let versioned_exe = launcher_root.join("1.2.8.2345").join(LAUNCHER_GLOBAL_EXE);
        let game_root = launcher_root.join("Silver Palace");
        let bootstrapper = game_root.join(BOOTSTRAPPER_EXE);
        let shipping = game_root
            .join("SilverPalace")
            .join("Binaries")
            .join("Win64")
            .join(SHIPPING_EXE);

        touch(&launcher_exe);
        touch(&versioned_exe);
        touch(&bootstrapper);
        touch(&shipping);

        // 1. Bootstrapper path
        let from_boot = normalize_configured_path(&bootstrapper);
        assert_eq!(from_boot.game_root.as_deref(), Some(game_root.as_path()));
        assert_eq!(from_boot.game_exe.as_deref(), Some(bootstrapper.as_path()));
        assert_eq!(from_boot.launcher_exe.as_deref(), Some(launcher_exe.as_path()));

        // 2. Shipping exe path normalizes back to canonical bootstrapper & launcher
        let from_ship = normalize_configured_path(&shipping);
        assert_eq!(from_ship.game_root.as_deref(), Some(game_root.as_path()));
        assert_eq!(from_ship.game_exe.as_deref(), Some(bootstrapper.as_path()));
        assert_eq!(from_ship.launcher_exe.as_deref(), Some(launcher_exe.as_path()));

        // 3. Official Launcher.exe path
        let from_launcher = normalize_configured_path(&launcher_exe);
        assert_eq!(from_launcher.game_root.as_deref(), Some(game_root.as_path()));
        assert_eq!(from_launcher.game_exe.as_deref(), Some(bootstrapper.as_path()));
        assert_eq!(from_launcher.launcher_exe.as_deref(), Some(launcher_exe.as_path()));

        // 4. Versioned SilverPalaceLauncherGlobal.exe path
        let from_ver = normalize_configured_path(&versioned_exe);
        assert_eq!(from_ver.game_root.as_deref(), Some(game_root.as_path()));
        assert_eq!(from_ver.game_exe.as_deref(), Some(bootstrapper.as_path()));
        assert_eq!(from_ver.launcher_exe.as_deref(), Some(launcher_exe.as_path()));

        // 5. Split layout with an unrelated generic Launcher.exe next to game_root MUST be rejected
        let games_dir = tmp.join("Games");
        let unrelated_launcher = games_dir.join(LAUNCHER_EXE);
        let split_game_root = games_dir.join("Silver Palace");
        let split_bootstrapper = split_game_root.join(BOOTSTRAPPER_EXE);
        touch(&unrelated_launcher);
        touch(&split_bootstrapper);

        assert!(!is_valid_launcher_root(&games_dir));
        let from_split = normalize_configured_path(&split_bootstrapper);
        assert_eq!(from_split.game_root.as_deref(), Some(split_game_root.as_path()));
        assert_eq!(from_split.game_exe.as_deref(), Some(split_bootstrapper.as_path()));
        assert_eq!(from_split.launcher_exe, None);

        let from_unrelated = normalize_configured_path(&unrelated_launcher);
        assert_eq!(from_unrelated, SilverPalaceInstall::default());

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn launcher_version_directories_require_two_or_more_ascii_numeric_parts() {
        for name in ["0.1", "1.2.8.2345"] {
            assert!(is_version_dir_name(name));
        }
        for name in ["", "1234", ".1", "1.", "1..2", "1.2-beta", "v1.2", "1.２"] {
            assert!(!is_version_dir_name(name), "{name:?}");
        }
    }

    #[test]
    fn shared_games_parent_cannot_borrow_a_child_launchers_markers() {
        let tmp = make_temp_dir("shared_parent");
        let games = tmp.join("Games");
        let official = games.join("SilverPalaceLauncherGlobal");
        touch(&games.join(LAUNCHER_EXE));
        touch(&official.join(LAUNCHER_EXE));
        touch(&official.join("1.2.8.2345").join(LAUNCHER_GLOBAL_EXE));
        assert!(is_valid_launcher_root(&official));
        assert!(!is_valid_launcher_root(&games));

        // A direct marker in the official folder still belongs to that folder alone.
        touch(&official.join(MONITOR_GLOBAL_EXE));
        assert!(!is_valid_launcher_root(&games));
        assert_eq!(normalize_configured_path(&games.join(LAUNCHER_EXE)).launcher_exe, None);
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn launcher_root_validation_requires_silver_palace_specific_evidence() {
        let tmp = make_temp_dir("launcher_strict");

        // 1a. Real structure: Launcher.exe + <ver>/SilverPalaceLauncherGlobal.exe -> accepted
        let by_exe = tmp.join("valid_by_exe");
        touch(&by_exe.join(LAUNCHER_EXE));
        touch(&by_exe.join("1.2.8.2345").join(LAUNCHER_GLOBAL_EXE));
        assert!(is_valid_launcher_root(&by_exe));

        // 1b. Real structure: Launcher.exe + <ver>/resource/SilverPlaceLauncher.manifest -> accepted
        let by_manifest = tmp.join("valid_by_manifest");
        touch(&by_manifest.join(LAUNCHER_EXE));
        touch(
            &by_manifest
                .join("1.2.8.2345")
                .join("resource")
                .join("SilverPlaceLauncher.manifest"),
        );
        assert!(is_valid_launcher_root(&by_manifest));

        // 1c. Real structure: Launcher.exe + <ver>/hesdk_monitor_meta.json identifying Silver Palace -> accepted
        let by_meta = tmp.join("valid_by_meta");
        touch(&by_meta.join(LAUNCHER_EXE));
        let meta_path = by_meta.join("1.2.8.2345").join("hesdk_monitor_meta.json");
        fs::create_dir_all(meta_path.parent().unwrap()).unwrap();
        fs::write(
            &meta_path,
            r#"{"app_id":"etlog","bundle_name":"com.elementagames.silverpalace.pc"}"#,
        )
        .unwrap();
        assert!(is_valid_launcher_root(&by_meta));

        // 1d. Real structure: Launcher.exe + <ver>/app.conf.dat with SilverPalacerPath -> accepted
        let by_conf = tmp.join("valid_by_conf");
        touch(&by_conf.join(LAUNCHER_EXE));
        let conf_path = by_conf.join("1.2.8.2345").join("app.conf.dat");
        fs::create_dir_all(conf_path.parent().unwrap()).unwrap();
        fs::write(
            &conf_path,
            "[{\"SilverPalacerPath\":\"D:/SilverPalaceLauncherGlobal/Silver Palace\"}]\ndeadbeef\n",
        )
        .unwrap();
        assert!(is_valid_launcher_root(&by_conf));

        // 2. Generic Launcher.exe + unrelated sub/hesdk_monitor_meta.json -> REJECTED
        let unrelated_meta_dir = tmp.join("unrelated_hesdk");
        touch(&unrelated_meta_dir.join(LAUNCHER_EXE));
        let bad_meta = unrelated_meta_dir
            .join("sub")
            .join("hesdk_monitor_meta.json");
        fs::create_dir_all(bad_meta.parent().unwrap()).unwrap();
        fs::write(&bad_meta, r#"{"appId":"other_game","bundle_name":"com.other.game"}"#).unwrap();
        assert!(!is_valid_launcher_root(&unrelated_meta_dir));

        // 2b. Generic Launcher.exe + non-JSON/stub hesdk_monitor_meta.json -> REJECTED
        let stub_meta_dir = tmp.join("stub_hesdk");
        touch(&stub_meta_dir.join(LAUNCHER_EXE));
        touch(&stub_meta_dir.join("sub").join("hesdk_monitor_meta.json"));
        assert!(!is_valid_launcher_root(&stub_meta_dir));

        // 3. Unrelated folder with Launcher.exe + Uninstaller.exe (even if folder name contains SilverPalace) -> REJECTED
        let generic_uninstaller = tmp.join("OtherLauncher");
        touch(&generic_uninstaller.join(LAUNCHER_EXE));
        touch(&generic_uninstaller.join("Uninstaller.exe"));
        assert!(!is_valid_launcher_root(&generic_uninstaller));

        let spoofed_name = tmp.join("SilverPalaceFake");
        touch(&spoofed_name.join(LAUNCHER_EXE));
        touch(&spoofed_name.join("Uninstaller.exe"));
        assert!(!is_valid_launcher_root(&spoofed_name));

        let _ = fs::remove_dir_all(&tmp);
    }
}
