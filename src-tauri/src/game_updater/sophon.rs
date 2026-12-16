//! Native HoYoPlay **Sophon** engine for Genshin Impact, Honkai: Star Rail and Zenless Zone Zero
//! (Global + CN). Works on both HoYoPlay and Collapse Launcher install directories.
//!
//! Protocol (verified live 2026-12-03 against HSR 4.7.0, GI 7.2.0 and ZZZ 3.4.0 / 3.3.0):
//! - `getGameBranches` → `main` / `pre_download` branch (`package_id`, `password`, `tag`, categories).
//! - `getBuild[&tag=<old>]` → per-category manifests (`manifest_download` / `chunk_download`
//!   URL prefixes). Passing `tag=` returns the manifests of an older (installed) build, which is
//!   what makes exact manifest-diff updates possible.
//! - Manifest = zstd-compressed protobuf; MD5 of the *decompressed* bytes == `manifest.checksum`.
//! - Chunk = zstd frame at `<chunk url_prefix>/<chunk name>`; field 7 is the MD5 of the
//!   compressed bytes, field 2 the MD5 of the decompressed bytes (both checked against a live
//!   14-byte chunk).

use prost::Message;
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use super::sophon_patch;
use super::verifier::{ManifestFile, RepairFn, VerifyTarget};
use super::{
    commit_staged, de_u64_lenient, fetch_bytes, fetch_bytes_into, format_bytes, md5_file_checked,
    md5_hex, md5_range_into, parallel_for, parallel_for_with_state, read_ini,
    remove_dir_all_if_exists, remove_file_if_exists, safe_join, safe_join_leaf, set_file_sparse,
    staging_path, update_ini_key, version_cmp, write_all_at, GameUpdateInfo, HashCache, JobCtl,
    SafeRelPath, CANCELLED,
};

/* ===========================
   PROTOBUF MANIFEST (wire tags verified against live manifests)
=========================== */

/// `SophonManifestProto { repeated SophonAsset assets = 1; }`
#[derive(Clone, PartialEq, Message)]
pub struct SophonManifestProto {
    #[prost(message, repeated, tag = "1")]
    pub assets: Vec<SophonAsset>,
}

/// Observed tags: 1 name, 2 chunks, 4 size, 5 md5. (No tag 3 appeared in any GI/HSR/ZZZ manifest.)
#[derive(Clone, PartialEq, Message)]
pub struct SophonAsset {
    #[prost(string, tag = "1")]
    pub name: String,
    #[prost(message, repeated, tag = "2")]
    pub chunks: Vec<SophonChunk>,
    #[prost(int64, tag = "4")]
    pub size: i64,
    #[prost(string, tag = "5")]
    pub md5: String,
}

#[derive(Clone, PartialEq, Message)]
pub struct SophonChunk {
    /// Chunk object name on the CDN (`<16 hex>_<decompressed md5>`).
    #[prost(string, tag = "1")]
    pub name: String,
    /// MD5 of the decompressed chunk bytes.
    #[prost(string, tag = "2")]
    pub decompressed_md5: String,
    /// Byte offset of the decompressed chunk within the target file.
    #[prost(int64, tag = "3")]
    pub offset: i64,
    /// Size of the compressed (zstd) chunk on the CDN.
    #[prost(int64, tag = "4")]
    pub compressed_size: i64,
    /// Size of the decompressed chunk written to the file.
    #[prost(int64, tag = "5")]
    pub decompressed_size: i64,
    /// 64-bit hash varint of unconfirmed meaning (likely xxh64 of the compressed bytes).
    /// Decoded for completeness, never relied upon.
    #[prost(uint64, tag = "6")]
    pub unverified_hash64: u64,
    /// MD5 of the compressed chunk bytes.
    #[prost(string, tag = "7")]
    pub compressed_md5: String,
}

/// Decode a (optionally zstd-compressed) manifest, checking the decompressed MD5 when given.
pub fn decode_manifest(
    raw: &[u8],
    compressed: bool,
    checksum: &str,
) -> Result<SophonManifestProto, String> {
    let data = if compressed {
        zstd::stream::decode_all(raw).map_err(|e| format!("Manifest zstd decode failed: {e}"))?
    } else {
        raw.to_vec()
    };
    if !checksum.trim().is_empty() && !md5_hex(&data).eq_ignore_ascii_case(checksum.trim()) {
        return Err("Manifest checksum mismatch".to_string());
    }
    SophonManifestProto::decode(&data[..]).map_err(|e| format!("Manifest protobuf decode failed: {e}"))
}

/* ===========================
   HOYOPLAY API TYPES
=========================== */

#[derive(Debug, Clone, Deserialize)]
struct ApiEnvelope<T> {
    retcode: i64,
    #[serde(default)]
    message: String,
    data: Option<T>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BranchesData {
    #[serde(default)]
    pub game_branches: Vec<GameBranchEntry>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GameRef {
    pub id: String,
    #[serde(default)]
    pub biz: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GameBranchEntry {
    pub game: GameRef,
    pub main: Option<BranchInfo>,
    #[serde(default)]
    pub pre_download: Option<BranchInfo>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BranchInfo {
    pub package_id: String,
    pub branch: String,
    pub password: String,
    pub tag: String,
    #[serde(default)]
    pub diff_tags: Vec<String>,
    #[serde(default)]
    pub categories: Vec<BranchCategory>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BranchCategory {
    pub category_id: String,
    pub matching_field: String,
    #[serde(rename = "type", default)]
    pub kind: String,
    #[serde(default)]
    pub scenarios: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BuildData {
    #[serde(default)]
    pub build_id: String,
    pub tag: String,
    #[serde(default)]
    pub manifests: Vec<BuildManifest>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BuildManifest {
    pub category_id: String,
    pub matching_field: String,
    pub manifest: ManifestRef,
    pub chunk_download: DownloadInfo,
    pub manifest_download: DownloadInfo,
    #[serde(default)]
    pub stats: Option<BuildStats>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ManifestRef {
    pub id: String,
    #[serde(default)]
    pub checksum: String,
    #[serde(default, deserialize_with = "de_u64_lenient")]
    pub compressed_size: u64,
    #[serde(default, deserialize_with = "de_u64_lenient")]
    pub uncompressed_size: u64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DownloadInfo {
    #[serde(default)]
    pub encryption: i64,
    #[serde(default)]
    pub compression: i64,
    pub url_prefix: String,
    #[serde(default)]
    pub url_suffix: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BuildStats {
    #[serde(default, deserialize_with = "de_u64_lenient")]
    pub compressed_size: u64,
    #[serde(default, deserialize_with = "de_u64_lenient")]
    pub uncompressed_size: u64,
}

/* ===========================
   GAME DEFINITIONS + LOCAL DETECTION
=========================== */

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Region {
    Global,
    Cn,
}

impl Region {
    pub fn as_str(self) -> &'static str {
        match self {
            Region::Global => "global",
            Region::Cn => "cn",
        }
    }
}

pub struct SophonGameDef {
    pub game_id: &'static str,
    pub global_id: &'static str,
    pub cn_id: &'static str,
    /// Data dir names (global, cn) used to find voice-pack markers.
    pub data_dirs: (&'static str, &'static str),
    /// Marker file (relative to the data dir) listing installed voice languages, one per line.
    pub voice_marker: &'static str,
}

pub const GAMES: &[SophonGameDef] = &[
    SophonGameDef {
        game_id: "GenshinImpact",
        global_id: "gopR6Cufr3",
        cn_id: "1Z8W5NHUQb",
        data_dirs: ("GenshinImpact_Data", "YuanShen_Data"),
        voice_marker: "Persistent/audio_lang_14",
    },
    SophonGameDef {
        game_id: "StarRail",
        global_id: "4ziysqXOQ8",
        cn_id: "64kMb5iAWu",
        data_dirs: ("StarRail_Data", "StarRail_Data"),
        voice_marker: "Persistent/AudioLaucherRecord.txt",
    },
    SophonGameDef {
        game_id: "ZenlessZoneZero",
        global_id: "U5hbdsT9W7",
        cn_id: "x6znKlJ0xK",
        data_dirs: ("ZenlessZoneZero_Data", "ZenlessZoneZero_Data"),
        voice_marker: "Persistent/audio_lang_launcher",
    },
];

pub fn game_def(game_id: &str) -> Result<&'static SophonGameDef, String> {
    GAMES
        .iter()
        .find(|g| g.game_id == game_id)
        .ok_or_else(|| format!("{game_id} is not a Sophon game"))
}

fn branches_url(region: Region, game_id: &str) -> String {
    match region {
        Region::Global => format!(
            "https://sg-hyp-api.hoyoverse.com/hyp/hyp-connect/api/getGameBranches?launcher_id=VYTpXlbWo8&game_ids[]={game_id}"
        ),
        Region::Cn => format!(
            "https://hyp-api.mihoyo.com/hyp/hyp-connect/api/getGameBranches?launcher_id=jGHBHlcOq1&game_ids[]={game_id}"
        ),
    }
}

fn build_url(region: Region, branch: &BranchInfo, tag: Option<&str>) -> String {
    let (host, plat) = match region {
        Region::Global => ("https://sg-downloader-api.hoyoverse.com", "ddxf6vlr1reo"),
        Region::Cn => ("https://downloader-api.mihoyo.com", "ddxf5qt290cg"),
    };
    let mut url = format!(
        "{host}/downloader/sophon_chunk/api/getBuild?branch={}&package_id={}&password={}&plat_app={plat}",
        branch.branch, branch.package_id, branch.password
    );
    if let Some(t) = tag {
        url.push_str("&tag=");
        url.push_str(t);
    }
    url
}

/// Detect region from exe name, `config.ini` (`game_biz`, `cps`) — Global by default.
pub fn detect_region(root: &Path, ini: &HashMap<String, String>) -> Region {
    if root.join("YuanShen.exe").exists() {
        return Region::Cn;
    }
    if root.join("GenshinImpact.exe").exists() {
        return Region::Global;
    }
    if let Some(biz) = ini.get("game_biz") {
        if biz.to_ascii_lowercase().ends_with("_cn") {
            return Region::Cn;
        }
        if biz.to_ascii_lowercase().ends_with("_global") {
            return Region::Global;
        }
    }
    if let Some(cps) = ini.get("cps") {
        let c = cps.to_ascii_lowercase();
        if c.contains("mihoyo") || c == "pcgw" || c.contains("bilibili") {
            return Region::Cn;
        }
    }
    Region::Global
}

/// Map a launcher voice-language label (`English(US)`, `Japanese`, `En`, `jp`, …) to a Sophon
/// matching field (`en-us`, `ja-jp`, `zh-cn`, `ko-kr`).
pub fn voice_code(label: &str) -> Option<&'static str> {
    let l = label.trim().trim_matches('"').to_ascii_lowercase();
    match l.as_str() {
        "english(us)" | "english" | "en" | "en-us" => Some("en-us"),
        "japanese" | "jp" | "ja" | "ja-jp" => Some("ja-jp"),
        "chinese" | "chinese(prc)" | "cn" | "zh" | "zh-cn" => Some("zh-cn"),
        "korean" | "kr" | "ko" | "ko-kr" => Some("ko-kr"),
        _ => None,
    }
}

/// Installed voice packs from launcher marker files (not folders: GI keeps stale `Chinese/`
/// directories even when only English/Japanese are installed).
pub fn detect_voice_packs(def: &SophonGameDef, root: &Path) -> Vec<String> {
    fn push(found: &mut Vec<String>, code: &str) {
        if !found.iter().any(|c| c == code) {
            found.push(code.to_string());
        }
    }
    let mut found: Vec<String> = Vec::new();
    for data in [def.data_dirs.0, def.data_dirs.1] {
        let marker = root.join(data).join(def.voice_marker);
        if let Ok(text) = fs::read_to_string(&marker) {
            for line in text.lines() {
                if let Some(code) = voice_code(line) {
                    push(&mut found, code);
                }
            }
        }
    }
    if found.is_empty() {
        // Fallback: root-level `Audio_<Language>_pkg_version` files.
        if let Ok(rd) = fs::read_dir(root) {
            for entry in rd.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if let Some(rest) = name.strip_prefix("Audio_") {
                    if let Some(lang) = rest.strip_suffix("_pkg_version") {
                        if let Some(code) = voice_code(lang) {
                            push(&mut found, code);
                        }
                    }
                }
            }
        }
    }
    found.sort();
    found
}

/// Split an audio matching field (`ja-jp` / `ja-jp-10101`) into (lang, resource suffix).
pub(super) fn split_audio_field(field: &str) -> Option<(&str, &str)> {
    let b = field.as_bytes();
    if b.len() >= 5
        && b[2] == b'-'
        && b[..2].iter().all(|c| c.is_ascii_lowercase())
        && b[3..5].iter().all(|c| c.is_ascii_lowercase())
        && (b.len() == 5 || b[5] == b'-')
    {
        let suffix = if b.len() > 6 { &field[6..] } else { "" };
        Some((&field[..5], suffix))
    } else {
        None
    }
}

/* ===========================
   API CALLS
=========================== */

fn fetch_branch_entry(region: Region, def: &SophonGameDef) -> Result<GameBranchEntry, String> {
    let gid = match region {
        Region::Global => def.global_id,
        Region::Cn => def.cn_id,
    };
    let body = super::api_get_text(&branches_url(region, gid))?;
    parse_branches(&body, gid)
}

pub fn parse_branches(body: &str, game_api_id: &str) -> Result<GameBranchEntry, String> {
    let env: ApiEnvelope<BranchesData> =
        serde_json::from_str(body).map_err(|e| format!("Invalid getGameBranches response: {e}"))?;
    if env.retcode != 0 {
        return Err(format!("getGameBranches error {}: {}", env.retcode, env.message));
    }
    env.data
        .and_then(|d| d.game_branches.into_iter().find(|g| g.game.id == game_api_id))
        .ok_or_else(|| "Game branch not found in getGameBranches response".to_string())
}

pub(super) fn fetch_build(region: Region, branch: &BranchInfo, tag: Option<&str>) -> Result<BuildData, String> {
    let body = super::api_get_text(&build_url(region, branch, tag))?;
    let env: ApiEnvelope<BuildData> =
        serde_json::from_str(&body).map_err(|e| format!("Invalid getBuild response: {e}"))?;
    if env.retcode != 0 {
        return Err(format!("getBuild error {}: {}", env.retcode, env.message));
    }
    env.data.ok_or_else(|| "getBuild returned no data".to_string())
}

pub(super) fn join_url(prefix: &str, name: &str, suffix: &str) -> String {
    format!("{}/{}{}", prefix.trim_end_matches('/'), name, suffix)
}

fn fetch_manifest(ctl: &JobCtl, m: &BuildManifest) -> Result<SophonManifestProto, String> {
    if m.manifest_download.encryption != 0 {
        return Err("Encrypted Sophon manifests are not supported".to_string());
    }
    let url = join_url(&m.manifest_download.url_prefix, &m.manifest.id, &m.manifest_download.url_suffix);
    let expected = (m.manifest.compressed_size > 0).then_some(m.manifest.compressed_size);
    let raw = fetch_bytes(ctl, &url, None, expected)?;
    decode_manifest(&raw, m.manifest_download.compression != 0, &m.manifest.checksum)
}

/* ===========================
   CATEGORY SELECTION
=========================== */

#[derive(Clone)]
pub struct LoadedManifest {
    pub meta: BuildManifest,
    pub proto: SophonManifestProto,
}

/// Fetch manifests for every category that could be selected (skipping audio for
/// languages that are not wanted), in parallel.
pub(super) fn load_manifests(ctl: &JobCtl, build: &BuildData, langs: &[String]) -> Result<Vec<LoadedManifest>, String> {
    let wanted: Vec<&BuildManifest> = build
        .manifests
        .iter()
        .filter(|m| match split_audio_field(&m.matching_field) {
            Some((lang, _)) => langs.iter().any(|l| l == lang),
            None => true,
        })
        .collect();
    let out: Mutex<Vec<LoadedManifest>> = Mutex::new(Vec::with_capacity(wanted.len()));
    parallel_for(&wanted, ctl.threads.min(12), ctl, |m| {
        let proto = fetch_manifest(ctl, m)
            .map_err(|e| format!("Manifest {} ({}): {e}", m.matching_field, m.category_id))?;
        out.lock().unwrap_or_else(|p| p.into_inner()).push(LoadedManifest {
            meta: (*m).clone(),
            proto,
        });
        Ok(())
    })?;
    let mut v = out.into_inner().unwrap_or_else(|p| p.into_inner());
    v.sort_by(|a, b| a.meta.category_id.cmp(&b.meta.category_id));
    Ok(v)
}

/// Category selection rule (validated read-only on a real ZZZ 3.3.0 Collapse install: 13,209
/// selected files, 0 missing):
/// - resource `game` always;
/// - other resource categories when they have the BASE scenario or any of their files exist;
/// - audio `<lang>[-<resource>]` when `<lang>` is wanted and its resource suffix is selected.
pub fn select_fields(
    loaded: &[LoadedManifest],
    categories: &[BranchCategory],
    root: &Path,
    langs: &[String],
) -> HashSet<String> {
    let base: HashSet<&str> = categories
        .iter()
        .filter(|c| c.scenarios.iter().any(|s| s == "CATEGORY_SCENARIO_BASE"))
        .map(|c| c.matching_field.as_str())
        .collect();
    let mut fields: HashSet<String> = HashSet::new();
    for lm in loaded {
        let f = lm.meta.matching_field.as_str();
        if split_audio_field(f).is_some() {
            continue;
        }
        let include = f == "game"
            || base.contains(f)
            || lm
                .proto
                .assets
                .iter()
                .any(|a| safe_join(root, &a.name).map(|p| p.exists()).unwrap_or(false));
        if include {
            fields.insert(f.to_string());
        }
    }
    for lm in loaded {
        if let Some((lang, suffix)) = split_audio_field(&lm.meta.matching_field) {
            if langs.iter().any(|l| l == lang) && (suffix.is_empty() || fields.contains(suffix)) {
                fields.insert(lm.meta.matching_field.clone());
            }
        }
    }
    fields
}

/* ===========================
   CHECK
=========================== */

struct LocalInstall {
    root: PathBuf,
    ini: HashMap<String, String>,
    installed: Option<String>,
    region: Region,
    voices: Vec<String>,
}

fn local_install(def: &SophonGameDef, exe: Option<&Path>) -> Option<LocalInstall> {
    let root = exe?.parent()?.to_path_buf();
    if !root.is_dir() {
        return None;
    }
    let ini = read_ini(&root.join("config.ini"));
    let installed = ini
        .get("game_version")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let region = detect_region(&root, &ini);
    let voices = detect_voice_packs(def, &root);
    Some(LocalInstall { root, ini, installed, region, voices })
}

pub(super) fn predownload_marker(root: &Path) -> PathBuf {
    root.join(".halcyon_predownload").join("tag.json")
}

fn predownload_complete_tag(root: &Path) -> Option<String> {
    let raw = fs::read(predownload_marker(root)).ok()?;
    let v: serde_json::Value = serde_json::from_slice(&raw).ok()?;
    if v.get("complete").and_then(|c| c.as_bool()) == Some(true) {
        v.get("tag").and_then(|t| t.as_str()).map(|s| s.to_string())
    } else {
        None
    }
}

pub fn check(game_id: &str, exe: Option<&Path>) -> Result<GameUpdateInfo, String> {
    let def = game_def(game_id)?;
    let local = local_install(def, exe);
    let region = local.as_ref().map(|l| l.region).unwrap_or(Region::Global);
    let entry = fetch_branch_entry(region, def)?;
    let main = entry.main.as_ref().ok_or("No main branch published")?;

    let mut info = GameUpdateInfo {
        game_id: game_id.to_string(),
        provider: "sophon".to_string(),
        region: region.as_str().to_string(),
        latest_version: Some(main.tag.clone()),
        supports_predownload: true,
        ..Default::default()
    };
    let mut langs: Vec<String> = main
        .categories
        .iter()
        .filter(|c| c.kind == "CATEGORY_TYPE_AUDIO")
        .filter_map(|c| split_audio_field(&c.matching_field).map(|(l, _)| l.to_string()))
        .collect();
    langs.sort();
    langs.dedup();
    info.available_voice_packs = langs;

    let Some(local) = local else {
        info.status_note = Some("Game install folder not found — set it in Settings → Paths".to_string());
        return Ok(info);
    };
    info.install_dir = Some(local.root.to_string_lossy().to_string());
    info.installed_voice_packs = local.voices.clone();
    info.installed_version = local.installed.clone();
    let _ = &local.ini;

    match local.installed.as_deref() {
        Some(installed) => {
            info.update_available = version_cmp(installed, &main.tag) == std::cmp::Ordering::Less;
            info.supports_native_update = true;
            info.supports_verify = true;
            if info.update_available {
                if let Some((dl, unp)) =
                    sophon_patch::estimate_patch_sizes(local.region, main, installed, &local.voices)
                {
                    if dl > 0 {
                        info.download_bytes = dl;
                        info.unpacked_bytes = unp;
                        info.status_note = Some(format!(
                            "{installed} → {} ({} differential patch)",
                            main.tag,
                            format_bytes(dl)
                        ));
                    }
                }
                if info.status_note.is_none() {
                    info.status_note = Some(format!(
                        "{installed} → {} (only changed chunks are downloaded; exact size is computed when the update starts)",
                        main.tag
                    ));
                }
            }
        }
        None => {
            info.status_note = Some(
                "config.ini has no game_version — run a repair/install to adopt this folder".to_string(),
            );
        }
    }
    if let Some(pre) = entry.pre_download.as_ref() {
        info.predownload_version = Some(pre.tag.clone());
        let already = predownload_complete_tag(&local.root).as_deref() == Some(pre.tag.as_str());
        info.predownload_available = local.installed.as_deref() != Some(pre.tag.as_str()) && !already;
        if info.predownload_available && info.download_bytes == 0 {
            if let Some(inst) = local.installed.as_deref() {
                if let Some((dl, unp)) =
                    sophon_patch::estimate_patch_sizes(local.region, pre, inst, &local.voices)
                {
                    if dl > 0 {
                        info.download_bytes = dl;
                        info.unpacked_bytes = unp;
                    }
                }
            }
        }
    }
    Ok(info)
}

/* ===========================
   PLANNING
=========================== */

#[derive(Clone)]
pub(super) struct PlannedChunk {
    chunk: SophonChunk,
    url: String,
    /// Local (file, offset) locations that may already hold this chunk's decompressed bytes.
    candidates: Vec<(PathBuf, u64)>,
}

#[derive(Clone)]
pub(super) struct FileTask {
    pub(super) rel: String,
    dest: PathBuf,
    size: u64,
    /// Whole-file MD5 from the manifest (may be empty).
    md5: String,
    chunks: Vec<PlannedChunk>,
}

pub(super) type OldIndex = HashMap<String, (PathBuf, u64)>;

pub(super) fn build_old_index(root: &Path, old: &[&LoadedManifest]) -> (OldIndex, HashMap<String, String>) {
    let mut by_md5: OldIndex = HashMap::new();
    let mut by_name: HashMap<String, String> = HashMap::new();
    for lm in old {
        for a in &lm.proto.assets {
            by_name.insert(a.name.clone(), a.md5.to_ascii_lowercase());
            let Ok(path) = safe_join(root, &a.name).map(SafeRelPath::into_path_buf) else { continue };
            for c in &a.chunks {
                by_md5
                    .entry(c.decompressed_md5.to_ascii_lowercase())
                    .or_insert_with(|| (path.clone(), c.offset.max(0) as u64));
            }
        }
    }
    (by_md5, by_name)
}

pub(super) fn make_task(
    root: &Path,
    lm: &LoadedManifest,
    asset: &SophonAsset,
    old_index: Option<&OldIndex>,
) -> Result<FileTask, String> {
    let dest = safe_join(root, &asset.name)?.into_path_buf();
    let dest_exists = old_index.is_none() && dest.exists();
    let mut chunks: Vec<PlannedChunk> = asset
        .chunks
        .iter()
        .map(|c| {
            let mut candidates = Vec::new();
            match old_index {
                Some(idx) => {
                    // Only probe local disk when the installed build manifest confirms this exact
                    // chunk MD5 exists locally — eliminates guaranteed-miss reads on changed chunks.
                    if let Some((p, off)) = idx.get(&c.decompressed_md5.to_ascii_lowercase()) {
                        candidates.push((p.clone(), *off));
                    }
                }
                None => {
                    // Repair / unknown old version: probe the same offset in `dest` if present.
                    if dest_exists {
                        candidates.push((dest.clone(), c.offset.max(0) as u64));
                    }
                }
            }
            PlannedChunk {
                url: join_url(&lm.meta.chunk_download.url_prefix, &c.name, &lm.meta.chunk_download.url_suffix),
                chunk: c.clone(),
                candidates,
            }
        })
        .collect();
    // Process chunks in ascending offset order to keep staging file writes sequential.
    chunks.sort_by_key(|pc| pc.chunk.offset);
    if asset.size < 0 {
        return Err(format!("{}: manifest lists a negative file size", asset.name));
    }
    Ok(FileTask {
        rel: asset.name.clone(),
        dest,
        size: asset.size as u64,
        md5: asset.md5.to_ascii_lowercase(),
        chunks,
    })
}

/// Plan the file tasks required to bring `root` to `new` manifests.
///
/// With the installed build's manifests (`old`) available, files whose MD5 is unchanged and
/// present with the right size are skipped without reading them, and changed files reuse
/// chunks from any local file by decompressed MD5. Without `old`, every file is size+MD5
/// checked (hash-cached) and only mismatching files are rebuilt.
fn plan_tasks(
    ctl: &JobCtl,
    root: &Path,
    new: &[&LoadedManifest],
    old: Option<&[&LoadedManifest]>,
    cache: &HashCache,
) -> Result<Vec<FileTask>, String> {
    let (old_index, old_names) = match old {
        Some(o) => {
            let (i, n) = build_old_index(root, o);
            (Some(i), Some(n))
        }
        None => (None, None),
    };
    // The same path may appear in more than one selected category: plan it once (first wins),
    // otherwise two tasks would race on one staging file.
    let mut seen: HashSet<&str> = HashSet::new();
    let pairs: Vec<(&LoadedManifest, &SophonAsset)> = new
        .iter()
        .flat_map(|lm| lm.proto.assets.iter().map(move |a| (*lm, a)))
        .filter(|(_, a)| seen.insert(a.name.as_str()))
        .collect();
    ctl.set_files_total(pairs.len());
    ctl.set_work_total(0);
    let tasks: Mutex<Vec<FileTask>> = Mutex::new(Vec::new());
    parallel_for_with_state(
        &pairs,
        ctl.threads.clamp(2, 8),
        ctl,
        || vec![0u8; 1024 * 1024],
        |hash_buf, (lm, asset)| {
            let dest = safe_join(root, &asset.name)?;
            let size = asset.size.max(0) as u64;
            let local_len = fs::metadata(&dest).ok().filter(|m| m.is_file()).map(|m| m.len());
            let unchanged = match (&old_names, local_len) {
                (Some(names), Some(len)) => {
                    len == size
                        && names
                            .get(&asset.name)
                            .is_some_and(|m| m.eq_ignore_ascii_case(&asset.md5))
                }
                (None, Some(len)) => {
                    len == size
                        && cache
                            .md5_of_with_buf(root, &asset.name, None, hash_buf)
                            .map(|h| h.eq_ignore_ascii_case(&asset.md5))
                            .unwrap_or(false)
                }
                (_, None) => false,
            };
            if !unchanged {
                let task = make_task(root, lm, asset, old_index.as_ref())?;
                tasks.lock().unwrap_or_else(|p| p.into_inner()).push(task);
            }
            ctl.file_done();
            Ok(())
        },
    )?;
    let mut v = tasks.into_inner().unwrap_or_else(|p| p.into_inner());
    v.sort_by(|a, b| a.rel.cmp(&b.rel));
    Ok(v)
}

/* ===========================
   APPLY (chunk-level, parallel, staged + atomic replace)
=========================== */

struct FileState {
    tmp: PathBuf,
    handle: Mutex<Option<Arc<File>>>,
    /// The staging file existed with the right length before this session (resume).
    resumable: AtomicBool,
    /// The staging file was marked NTFS sparse before `set_len` to prevent zero-fill stalls.
    sparse: AtomicBool,
    /// Chunks tile `[0, size)` exactly, so per-chunk MD5s prove every byte of the file.
    exact_layout: bool,
    remaining: AtomicUsize,
    failed: AtomicBool,
}

/// Check a file's chunk layout before any I/O: offsets and sizes must be non-negative and every
/// chunk must lie inside `[0, size)`. Returns `true` when the chunks tile the file exactly (no
/// gaps, no overlaps), i.e. when the per-chunk MD5s alone prove the assembled file.
fn chunk_layout_is_exact(task: &FileTask) -> Result<bool, String> {
    let mut spans: Vec<(u64, u64)> = Vec::with_capacity(task.chunks.len());
    for pc in &task.chunks {
        let c = &pc.chunk;
        if c.offset < 0 || c.decompressed_size < 0 || c.compressed_size < 0 {
            return Err(format!("{}: chunk {} has a negative offset or size", task.rel, c.name));
        }
        let start = c.offset as u64;
        let end = start
            .checked_add(c.decompressed_size as u64)
            .filter(|&e| e <= task.size)
            .ok_or_else(|| {
                format!(
                    "{}: chunk {} ({} + {} bytes) lies outside the {}-byte file",
                    task.rel, c.name, c.offset, c.decompressed_size, task.size
                )
            })?;
        spans.push((start, end));
    }
    spans.sort_unstable();
    let mut cursor = 0u64;
    for (start, end) in spans {
        if start != cursor {
            return Ok(false);
        }
        cursor = end;
    }
    Ok(cursor == task.size)
}

/// Final gate before a staged file replaces the live one: exact length, plus a whole-file MD5
/// whenever the per-chunk MD5s do not already prove every byte (inexact layout, or a staging
/// file resumed from an earlier session). A failing tmp is deleted so no later run resumes it.
fn verify_assembled(ctl: &JobCtl, task: &FileTask, st: &FileState, buf: &mut [u8]) -> Result<(), String> {
    let len = fs::metadata(&st.tmp)
        .map(|m| m.len())
        .map_err(|e| format!("stat {}: {e}", st.tmp.display()))?;
    if len != task.size {
        remove_file_if_exists(&st.tmp);
        return Err(format!("{}: assembled size {len} != {} bytes", task.rel, task.size));
    }
    let needs_full_md5 = !st.exact_layout || st.resumable.load(Ordering::Relaxed);
    if needs_full_md5 && !task.md5.is_empty() {
        let h = md5_file_checked(&st.tmp, ctl, buf)?;
        if !h.eq_ignore_ascii_case(&task.md5) {
            remove_file_if_exists(&st.tmp);
            return Err(format!("{}: file MD5 mismatch after assembly", task.rel));
        }
    }
    Ok(())
}

impl FileState {
    fn open(&self, size: u64) -> Result<Arc<File>, String> {
        let mut guard = self.handle.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(f) = guard.as_ref() {
            return Ok(Arc::clone(f));
        }
        if let Some(parent) = self.tmp.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
        }
        let existing_len = fs::metadata(&self.tmp).ok().map(|m| m.len());
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(&self.tmp)
            .map_err(|e| format!("open {}: {e}", self.tmp.display()))?;
        if existing_len == Some(size) {
            self.resumable.store(true, Ordering::Relaxed);
            #[cfg(windows)]
            {
                use std::os::windows::fs::MetadataExt;
                const FILE_ATTRIBUTE_SPARSE_FILE: u32 = 0x0200;
                if file
                    .metadata()
                    .ok()
                    .is_some_and(|m| (m.file_attributes() & FILE_ATTRIBUTE_SPARSE_FILE) != 0)
                {
                    self.sparse.store(true, Ordering::Relaxed);
                }
            }
        } else {
            // Mark newly pre-allocated multi-chunk staging files sparse on Windows NTFS so
            // out-of-order writes at high offsets do not trigger synchronous multi-GB zero-fills.
            if size >= 1024 * 1024 && set_file_sparse(&file, true) {
                self.sparse.store(true, Ordering::Relaxed);
            }
            file.set_len(size)
                .map_err(|e| format!("pre-allocate {}: {e}", self.tmp.display()))?;
        }
        let f = Arc::new(file);
        *guard = Some(Arc::clone(&f));
        Ok(f)
    }

    fn close_and_finalize(&self) {
        let mut guard = self.handle.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(f) = guard.as_ref() {
            if self.sparse.swap(false, Ordering::Relaxed) && self.exact_layout {
                let _ = set_file_sparse(f, false);
            }
        }
        *guard = None;
    }

    fn close(&self) {
        let mut guard = self.handle.lock().unwrap_or_else(|p| p.into_inner());
        *guard = None;
    }
}

const MAX_RETAINED_CHUNK_BUF: usize = 16 * 1024 * 1024;
const MAX_CACHED_LOCAL_HANDLES: usize = 32;

/// Per-worker reusable scratch buffers, zstd decompression context, and cached read handles
/// for local chunk reuse. Eliminates per-chunk heap allocations and tens of thousands of
/// repeated `File::open` syscalls across large updates.
struct ChunkScratch {
    read_buf: Vec<u8>,
    raw_buf: Vec<u8>,
    dec_buf: Vec<u8>,
    decompressor: Option<zstd::bulk::Decompressor<'static>>,
    local_files: HashMap<PathBuf, (Arc<File>, u64)>,
}

impl ChunkScratch {
    fn new() -> Self {
        Self {
            read_buf: vec![0u8; 256 * 1024],
            raw_buf: Vec::new(),
            dec_buf: Vec::new(),
            decompressor: zstd::bulk::Decompressor::new().ok(),
            local_files: HashMap::new(),
        }
    }

    fn open_local(&mut self, path: &Path) -> Option<(Arc<File>, u64)> {
        if let Some((f, len)) = self.local_files.get(path) {
            return Some((Arc::clone(f), *len));
        }
        let f = File::open(path).ok()?;
        let len = f.metadata().ok()?.len();
        if self.local_files.len() >= MAX_CACHED_LOCAL_HANDLES {
            self.local_files.clear();
        }
        let arc = Arc::new(f);
        self.local_files.insert(path.to_path_buf(), (Arc::clone(&arc), len));
        Some((arc, len))
    }

    fn trim_outliers(&mut self) {
        if self.raw_buf.capacity() > MAX_RETAINED_CHUNK_BUF {
            self.raw_buf.clear();
            self.raw_buf.shrink_to(4 * 1024 * 1024);
        }
        if self.dec_buf.capacity() > MAX_RETAINED_CHUNK_BUF {
            self.dec_buf.clear();
            self.dec_buf.shrink_to(4 * 1024 * 1024);
        }
    }
}

fn read_file_into(path: &Path, buf: &mut Vec<u8>) -> std::io::Result<()> {
    buf.clear();
    let mut f = File::open(path)?;
    if let Ok(meta) = f.metadata() {
        let len = meta.len() as usize;
        if buf.capacity() < len {
            buf.reserve(len);
        }
    }
    f.read_to_end(buf)?;
    Ok(())
}

fn read_candidate_cached(
    scratch: &mut ChunkScratch,
    path: &Path,
    offset: u64,
    len: u64,
    want_md5: &str,
) -> bool {
    let Some((f, file_len)) = scratch.open_local(path) else { return false };
    let Some(end) = offset.checked_add(len) else { return false };
    if end > file_len {
        return false;
    }
    match md5_range_into(&f, offset, len, &mut scratch.dec_buf) {
        Ok(h) => h.eq_ignore_ascii_case(want_md5),
        Err(_) => false,
    }
}

fn decompress_chunk_into(
    compressed: &[u8],
    c: &SophonChunk,
    decompressor: &mut Option<zstd::bulk::Decompressor<'static>>,
    out: &mut Vec<u8>,
) -> Result<(), String> {
    // Skip a redundant pre-decode MD5 over compressed bytes on the hot path: zstd frame decoding
    // plus exact decompressed size + decompressed MD5 already prove byte-for-byte integrity.
    // Check compressed_md5 only on failure for clearer error diagnostics.
    let compressed_mismatch = || {
        !c.compressed_md5.is_empty()
            && !md5_hex(compressed).eq_ignore_ascii_case(&c.compressed_md5)
    };
    let expected = c.decompressed_size.max(0) as usize;
    let mut decoded_fast = false;
    if let Some(dec) = decompressor.as_mut() {
        out.clear();
        out.resize(expected, 0);
        if let Ok(n) = dec.decompress_to_buffer(compressed, out.as_mut_slice()) {
            if n == expected {
                decoded_fast = true;
            }
        }
    }
    if !decoded_fast {
        out.clear();
        if out.capacity() < expected {
            out.reserve(expected);
        }
        if let Err(e) = zstd::stream::copy_decode(compressed, &mut *out) {
            if compressed_mismatch() {
                return Err(format!("chunk {} compressed MD5 mismatch", c.name));
            }
            return Err(format!("chunk {} zstd decode failed: {e}", c.name));
        }
    }
    if out.len() as i64 != c.decompressed_size {
        if compressed_mismatch() {
            return Err(format!("chunk {} compressed MD5 mismatch", c.name));
        }
        return Err(format!("chunk {} decompressed size mismatch", c.name));
    }
    if !md5_hex(out).eq_ignore_ascii_case(&c.decompressed_md5) {
        if compressed_mismatch() {
            return Err(format!("chunk {} compressed MD5 mismatch", c.name));
        }
        return Err(format!("chunk {} decompressed MD5 mismatch", c.name));
    }
    Ok(())
}

#[cfg(test)]
fn decompress_chunk(compressed: &[u8], c: &SophonChunk) -> Result<Vec<u8>, String> {
    let mut decompressor = zstd::bulk::Decompressor::new().ok();
    let mut out = Vec::new();
    decompress_chunk_into(compressed, c, &mut decompressor, &mut out)?;
    Ok(out)
}

/// Try resolving chunk bytes locally (existing files via cached handles → pre-download chunk cache).
/// Returns `Ok(true)` if `scratch.dec_buf` now holds the verified decompressed chunk.
fn try_resolve_local_chunk(
    pc: &PlannedChunk,
    cache_dir: Option<&Path>,
    scratch: &mut ChunkScratch,
) -> bool {
    let c = &pc.chunk;
    let dlen = c.decompressed_size.max(0) as u64;
    for (path, off) in &pc.candidates {
        if read_candidate_cached(scratch, path, *off, dlen, &c.decompressed_md5) {
            return true;
        }
    }
    if let Some(cached) = cache_dir.and_then(|dir| safe_join_leaf(dir, &c.name).ok()) {
        if read_file_into(&cached, &mut scratch.raw_buf).is_ok()
            && decompress_chunk_into(
                &scratch.raw_buf,
                c,
                &mut scratch.decompressor,
                &mut scratch.dec_buf,
            )
            .is_ok()
        {
            return true;
        }
    }
    false
}

/// Download a chunk from the CDN into `scratch.dec_buf` with up to 3 verification retries.
fn download_chunk_into(
    ctl: &JobCtl,
    pc: &PlannedChunk,
    scratch: &mut ChunkScratch,
) -> Result<(), String> {
    let c = &pc.chunk;
    let clen = c.compressed_size.max(0) as u64;
    let mut attempts = 0;
    loop {
        attempts += 1;
        fetch_bytes_into(
            ctl,
            &pc.url,
            None,
            (clen > 0).then_some(clen),
            &mut scratch.read_buf,
            &mut scratch.raw_buf,
        )?;
        match decompress_chunk_into(
            &scratch.raw_buf,
            c,
            &mut scratch.decompressor,
            &mut scratch.dec_buf,
        ) {
            Ok(()) => return Ok(()),
            Err(e) if attempts < 3 => {
                ctl.sub_downloaded(scratch.raw_buf.len() as u64);
                let _ = e;
                continue;
            }
            Err(e) => {
                ctl.sub_downloaded(scratch.raw_buf.len() as u64);
                return Err(e);
            }
        }
    }
}

pub(super) fn apply_tasks(ctl: &JobCtl, tasks: &[FileTask], cache_dir: Option<&Path>) -> Result<usize, String> {
    // Validate every layout before touching the disk or network: out-of-file chunks would
    // extend the staging file, and gaps could only be proven by a whole-file MD5.
    let mut states: Vec<FileState> = Vec::with_capacity(tasks.len());
    let mut file_resumable: Vec<bool> = Vec::with_capacity(tasks.len());
    for t in tasks {
        if t.chunks.is_empty() && t.size > 0 {
            return Err(format!("{}: manifest lists no chunks for a {}-byte file", t.rel, t.size));
        }
        let exact_layout = chunk_layout_is_exact(t)?;
        if !exact_layout && t.md5.is_empty() {
            return Err(format!(
                "{}: chunks do not cover the file exactly and the manifest has no file MD5",
                t.rel
            ));
        }
        let tmp = staging_path(&t.dest);
        let resumable = fs::metadata(&tmp).ok().is_some_and(|m| m.len() == t.size);
        file_resumable.push(resumable);
        states.push(FileState {
            tmp,
            handle: Mutex::new(None),
            resumable: AtomicBool::new(resumable),
            sparse: AtomicBool::new(false),
            exact_layout,
            remaining: AtomicUsize::new(t.chunks.len()),
            failed: AtomicBool::new(false),
        });
    }
    ctl.set_files_total(tasks.len());

    // Chunkless (empty) files are materialized directly.
    for (t, st) in tasks.iter().zip(&states) {
        if t.chunks.is_empty() {
            if let Err(e) = ctl.checkpoint() {
                if e == CANCELLED || ctl.is_cancelled() {
                    for s in &states {
                        s.close();
                        remove_file_if_exists(&s.tmp);
                    }
                    return Err(CANCELLED.to_string());
                }
                return Err(e);
            }
            if let Some(parent) = st.tmp.parent() {
                fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
            }
            File::create(&st.tmp).map_err(|e| format!("create {}: {e}", st.tmp.display()))?;
            commit_staged(&st.tmp, &t.dest)?;
            ctl.file_done();
        }
    }

    // Partition chunks into local-reuse candidates vs guaranteed network downloads so:
    // 1. Local disk copies never starve network sockets.
    // 2. `ctl.total_bytes` reflects ONLY actual network bytes to download (never inflated by
    //    locally reused chunks).
    let mut local_items: Vec<(usize, usize)> = Vec::new();
    let mut net_items: Vec<(usize, usize)> = Vec::new();
    for (fi, t) in tasks.iter().enumerate() {
        let resumable = file_resumable[fi];
        for (ci, pc) in t.chunks.iter().enumerate() {
            let has_cache = cache_dir
                .and_then(|d| safe_join_leaf(d, &pc.chunk.name).ok())
                .is_some_and(|p| p.is_file());
            if resumable || !pc.candidates.is_empty() || has_cache {
                local_items.push((fi, ci));
            } else {
                net_items.push((fi, ci));
            }
        }
    }

    let committed = AtomicUsize::new(0);
    let cleanup_on_err = |e: String, states: &[FileState]| -> String {
        for st in states {
            st.close();
        }
        if e == CANCELLED || ctl.is_cancelled() {
            for st in states {
                remove_file_if_exists(&st.tmp);
            }
            return CANCELLED.to_string();
        }
        e
    };

    // Phase A: Local chunk reuse & staging resume (pure local I/O with cached open handles).
    if !local_items.is_empty() {
        let local_work: u64 = local_items
            .iter()
            .map(|&(fi, ci)| tasks[fi].chunks[ci].chunk.decompressed_size.max(0) as u64)
            .sum();
        ctl.set_total_bytes(0);
        ctl.set_work_total(local_work.max(1));

        let missed_local: Mutex<Vec<(usize, usize)>> = Mutex::new(Vec::new());
        let ready_to_commit: Mutex<Vec<usize>> = Mutex::new(Vec::new());
        let local_res = parallel_for_with_state(
            &local_items,
            ctl.threads.clamp(2, 8),
            ctl,
            ChunkScratch::new,
            |scratch, &(fi, ci)| {
                let task = &tasks[fi];
                let st = &states[fi];
                if st.failed.load(Ordering::Relaxed) {
                    return Ok(());
                }
                let pc = &task.chunks[ci];
                let c = &pc.chunk;
                let offset = c.offset.max(0) as u64;
                let dlen = c.decompressed_size.max(0) as u64;
                let file = st.open(task.size)?;
                let already = st.resumable.load(Ordering::Relaxed)
                    && md5_range_into(&file, offset, dlen, &mut scratch.dec_buf)
                        .map(|h| h.eq_ignore_ascii_case(&c.decompressed_md5))
                        .unwrap_or(false);
                if !already {
                    if try_resolve_local_chunk(pc, cache_dir, scratch) {
                        write_all_at(&file, &scratch.dec_buf, offset)
                            .map_err(|e| format!("write {}: {e}", st.tmp.display()))?;
                    } else {
                        scratch.trim_outliers();
                        drop(file);
                        missed_local
                            .lock()
                            .unwrap_or_else(|p| p.into_inner())
                            .push((fi, ci));
                        return Ok(());
                    }
                }
                scratch.trim_outliers();
                ctl.add_work(dlen);
                drop(file);
                if st.remaining.fetch_sub(1, Ordering::AcqRel) == 1 {
                    st.close_and_finalize();
                    verify_assembled(ctl, task, st, &mut scratch.read_buf)?;
                    // Defer `commit_staged` until all Phase A workers exit and drop their
                    // cached `ChunkScratch::local_files` read handles (prevents Windows
                    // ERROR_ACCESS_DENIED on self-reuse and races on cross-file reuse).
                    ready_to_commit
                        .lock()
                        .unwrap_or_else(|p| p.into_inner())
                        .push(fi);
                }
                Ok(())
            },
        );
        if let Err(e) = local_res {
            return Err(cleanup_on_err(e, &states));
        }
        for fi in ready_to_commit.into_inner().unwrap_or_else(|p| p.into_inner()) {
            if let Err(e) = ctl.checkpoint() {
                return Err(cleanup_on_err(e, &states));
            }
            if let Err(e) = commit_staged(&states[fi].tmp, &tasks[fi].dest) {
                return Err(cleanup_on_err(e, &states));
            }
            committed.fetch_add(1, Ordering::Relaxed);
            ctl.file_done();
        }
        let mut missed = missed_local.into_inner().unwrap_or_else(|p| p.into_inner());
        if !missed.is_empty() {
            net_items.append(&mut missed);
            net_items.sort_unstable();
        }
    }

    // Phase B: Network chunk downloads (exact network byte total, zero local I/O contention).
    if !net_items.is_empty() {
        let net_total_compressed: u64 = net_items
            .iter()
            .map(|&(fi, ci)| tasks[fi].chunks[ci].chunk.compressed_size.max(0) as u64)
            .sum();
        let net_total_decomp: u64 = net_items
            .iter()
            .map(|&(fi, ci)| tasks[fi].chunks[ci].chunk.decompressed_size.max(0) as u64)
            .sum();
        ctl.set_total_bytes(net_total_compressed);
        if net_total_compressed > 0 {
            ctl.set_work_total(0);
        } else {
            ctl.set_work_total(net_total_decomp.max(1));
        }

        let net_res = parallel_for_with_state(
            &net_items,
            ctl.threads,
            ctl,
            ChunkScratch::new,
            |scratch, &(fi, ci)| {
                let task = &tasks[fi];
                let st = &states[fi];
                if st.failed.load(Ordering::Relaxed) {
                    return Ok(());
                }
                let pc = &task.chunks[ci];
                let c = &pc.chunk;
                let offset = c.offset.max(0) as u64;
                let dlen = c.decompressed_size.max(0) as u64;
                if let Err(e) = download_chunk_into(ctl, pc, scratch) {
                    st.failed.store(true, Ordering::Relaxed);
                    if e == CANCELLED || ctl.is_cancelled() {
                        return Err(CANCELLED.to_string());
                    }
                    return Err(format!("{}: {e}", task.rel));
                }
                let file = st.open(task.size)?;
                write_all_at(&file, &scratch.dec_buf, offset)
                    .map_err(|e| format!("write {}: {e}", st.tmp.display()))?;
                scratch.trim_outliers();
                ctl.add_work(dlen);
                drop(file);
                if st.remaining.fetch_sub(1, Ordering::AcqRel) == 1 {
                    st.close_and_finalize();
                    verify_assembled(ctl, task, st, &mut scratch.read_buf)?;
                    commit_staged(&st.tmp, &task.dest)?;
                    committed.fetch_add(1, Ordering::Relaxed);
                    ctl.file_done();
                }
                Ok(())
            },
        );
        if let Err(e) = net_res {
            return Err(cleanup_on_err(e, &states));
        }
    }

    Ok(committed.load(Ordering::Relaxed) + tasks.iter().filter(|t| t.chunks.is_empty()).count())
}

/* ===========================
   UPDATE / PREDOWNLOAD / INSTALL
=========================== */

fn wanted_langs(local_voices: &[String], requested: Option<Vec<String>>) -> Vec<String> {
    let mut langs: Vec<String> = match requested {
        Some(v) if !v.is_empty() => v
            .iter()
            .filter_map(|s| voice_code(s).map(|c| c.to_string()).or_else(|| {
                split_audio_field(s).map(|(l, _)| l.to_string())
            }))
            .collect(),
        _ => local_voices.to_vec(),
    };
    langs.sort();
    langs.dedup();
    langs
}

fn require_root(def: &SophonGameDef, exe: Option<&Path>, mode: &str) -> Result<PathBuf, String> {
    let root = exe
        .and_then(|e| e.parent())
        .map(Path::to_path_buf)
        .ok_or_else(|| format!("{} install folder is not configured (Settings → Paths)", def.game_id))?;
    if mode == "install" {
        fs::create_dir_all(&root).map_err(|e| format!("create {}: {e}", root.display()))?;
    } else if !root.is_dir() {
        return Err(format!("Install folder not found: {}", root.display()));
    }
    Ok(root)
}

pub fn run_update(
    ctl: &JobCtl,
    game_id: &str,
    exe: Option<&Path>,
    mode: &str,
    voice_packs: Option<Vec<String>>,
) -> Result<String, String> {
    let def = game_def(game_id)?;
    let root = require_root(def, exe, mode)?;
    let ini_path = root.join("config.ini");
    let ini = read_ini(&ini_path);
    let installed = ini.get("game_version").cloned().filter(|s| !s.trim().is_empty());
    let region = detect_region(&root, &ini);
    let langs = wanted_langs(&detect_voice_packs(def, &root), voice_packs);

    ctl.set_stage("checking", "Checking HoYoPlay branches…");
    let entry = fetch_branch_entry(region, def)?;
    let main = entry.main.clone().ok_or("No main branch published")?;

    if mode == "predownload" {
        let pre = entry
            .pre_download
            .clone()
            .ok_or("No pre-download is currently available")?;
        let installed = installed.ok_or("Installed version unknown — cannot plan a pre-download")?;
        if let Some(summary) =
            sophon_patch::try_run_patch_predownload(ctl, region, &root, &main, &pre, &installed, &langs)?
        {
            return Ok(summary);
        }
        return predownload(ctl, region, &root, &main, &pre, &installed, &langs);
    }

    if mode == "update" {
        let Some(inst) = installed.as_deref() else {
            return Err("Installed version unknown (config.ini has no game_version) — use repair/install".to_string());
        };
        if version_cmp(inst, &main.tag) != std::cmp::Ordering::Less {
            return Ok(format!("Already up to date ({inst})"));
        }
        if let Some(summary) =
            sophon_patch::try_run_patch_update(ctl, def, region, &root, &ini_path, &main, inst, &langs)?
        {
            return Ok(summary);
        }
    }

    ctl.set_stage("checking", format!("Fetching {} build manifests…", main.tag));
    let new_build = fetch_build(region, &main, None)?;
    let new_loaded = load_manifests(ctl, &new_build, &langs)?;
    let old_loaded = match installed.as_deref() {
        Some(inst) if mode == "update" && inst != main.tag => {
            ctl.set_stage("checking", format!("Fetching installed {inst} manifests…"));
            match fetch_build(region, &main, Some(inst)).and_then(|b| load_manifests(ctl, &b, &langs)) {
                Ok(v) => Some(v),
                Err(e) if e == CANCELLED => return Err(e),
                Err(_) => None,
            }
        }
        _ => None,
    };

    let mut fields = select_fields(&new_loaded, &main.categories, &root, &langs);
    if let Some(old) = old_loaded.as_ref() {
        fields.extend(select_fields(old, &main.categories, &root, &langs));
    }
    let new_sel: Vec<&LoadedManifest> = new_loaded.iter().filter(|m| fields.contains(&m.meta.matching_field)).collect();
    let old_sel: Option<Vec<&LoadedManifest>> = old_loaded
        .as_ref()
        .map(|o| o.iter().filter(|m| fields.contains(&m.meta.matching_field)).collect());

    ctl.set_stage("checking", "Comparing local files with the new manifest…");
    let cache = HashCache::open(&root);
    let tasks = plan_tasks(ctl, &root, &new_sel, old_sel.as_deref(), &cache);
    cache.flush();
    let tasks = tasks?;

    let cache_dir = root.join(".halcyon_predownload").join("chunks");
    let cache_dir_opt = cache_dir.is_dir().then_some(cache_dir.as_path());
    let fresh_dl: u64 = tasks
        .iter()
        .flat_map(|t| t.chunks.iter())
        .filter(|c| c.candidates.is_empty())
        .map(|c| c.chunk.compressed_size.max(0) as u64)
        .sum();
    ctl.set_stage(
        "downloading",
        format!(
            "Patching {} file(s) to {} ({} to download)…",
            tasks.len(),
            main.tag,
            format_bytes(fresh_dl)
        ),
    );
    let written = apply_tasks(ctl, &tasks, cache_dir_opt)?;

    // Remove files that disappeared between builds (only with a trustworthy old manifest).
    if let Some(old) = old_sel.as_ref() {
        ctl.set_stage("installing", "Removing obsolete files…");
        let new_names: HashSet<&str> = new_sel
            .iter()
            .flat_map(|m| m.proto.assets.iter().map(|a| a.name.as_str()))
            .collect();
        for lm in old {
            for a in &lm.proto.assets {
                if !new_names.contains(a.name.as_str()) {
                    if let Ok(p) = safe_join(&root, &a.name) {
                        let _ = fs::remove_file(p);
                    }
                }
            }
        }
    }

    ctl.set_stage("installing", "Writing config.ini…");
    update_ini_key(&ini_path, "game_version", &main.tag)?;
    // Drop consumed `.halcyon_predownload/` and `.halcyon_ldiff/` caches unless a newer
    // pre-download than `main.tag` is staged on disk.
    sophon_patch::cleanup_consumed_caches(&root, &main.tag);
    Ok(format!(
        "{} is now {} — {} file(s) patched, {} downloaded",
        def.game_id,
        main.tag,
        written,
        format_bytes(ctl.downloaded())
    ))
}

fn predownload(
    ctl: &JobCtl,
    region: Region,
    root: &Path,
    main: &BranchInfo,
    pre: &BranchInfo,
    installed: &str,
    langs: &[String],
) -> Result<String, String> {
    ctl.set_stage("checking", format!("Fetching pre-download {} manifests…", pre.tag));
    let new_build = fetch_build(region, pre, None)?;
    let new_loaded = load_manifests(ctl, &new_build, langs)?;
    let old_build = if installed == main.tag {
        fetch_build(region, main, None)?
    } else {
        fetch_build(region, main, Some(installed))?
    };
    let old_loaded = load_manifests(ctl, &old_build, langs)?;
    let mut fields = select_fields(&old_loaded, &main.categories, root, langs);
    fields.extend(select_fields(&new_loaded, &pre.categories, root, langs));

    let mut have: HashSet<String> = HashSet::new();
    for lm in old_loaded.iter().filter(|m| fields.contains(&m.meta.matching_field)) {
        for a in &lm.proto.assets {
            for c in &a.chunks {
                have.insert(c.decompressed_md5.to_ascii_lowercase());
            }
        }
    }
    let mut seen: HashSet<String> = HashSet::new();
    let mut needed: Vec<(SophonChunk, String)> = Vec::new();
    for lm in new_loaded.iter().filter(|m| fields.contains(&m.meta.matching_field)) {
        for a in &lm.proto.assets {
            for c in &a.chunks {
                if !have.contains(&c.decompressed_md5.to_ascii_lowercase()) && seen.insert(c.name.clone()) {
                    let url = join_url(&lm.meta.chunk_download.url_prefix, &c.name, &lm.meta.chunk_download.url_suffix);
                    needed.push((c.clone(), url));
                }
            }
        }
    }

    let predl_root = root.join(".halcyon_predownload");
    let dir = predl_root.join("chunks");
    fs::create_dir_all(&dir).map_err(|e| format!("create {}: {e}", dir.display()))?;
    let marker = predownload_marker(root);
    let _ = crate::http_client::atomic_write(
        &marker,
        serde_json::json!({ "tag": pre.tag, "complete": false }).to_string().as_bytes(),
    );
    let total: u64 = needed.iter().map(|(c, _)| c.compressed_size.max(0) as u64).sum();
    ctl.set_total_bytes(total);
    ctl.set_work_total(if total > 0 { 0 } else { 1 });
    ctl.set_files_total(needed.len());
    ctl.set_stage(
        "downloading",
        format!("Pre-downloading {} chunk(s) ({}) for {}…", needed.len(), format_bytes(total), pre.tag),
    );
    let res = parallel_for_with_state(&needed, ctl.threads, ctl, ChunkScratch::new, |scratch, (c, url)| {
        let path = safe_join_leaf(&dir, &c.name)?;
        let clen = c.compressed_size.max(0) as u64;
        let cached_ok = fs::metadata(&path).map(|m| m.len() == clen).unwrap_or(false)
            && read_file_into(&path, &mut scratch.raw_buf).is_ok()
            && md5_hex(&scratch.raw_buf).eq_ignore_ascii_case(&c.compressed_md5);
        if cached_ok {
            ctl.add_processed_bytes(clen);
        } else {
            fetch_bytes_into(
                ctl,
                url,
                None,
                (clen > 0).then_some(clen),
                &mut scratch.read_buf,
                &mut scratch.raw_buf,
            )?;
            if !md5_hex(&scratch.raw_buf).eq_ignore_ascii_case(&c.compressed_md5) {
                return Err(format!("chunk {} MD5 mismatch", c.name));
            }
            crate::http_client::atomic_write(&path, &scratch.raw_buf)?;
        }
        scratch.trim_outliers();
        ctl.add_work(clen);
        ctl.file_done();
        Ok(())
    });
    if let Err(e) = res {
        if e == CANCELLED || ctl.is_cancelled() {
            // All worker threads have exited; remove the entire pre-download cache.
            remove_dir_all_if_exists(&predl_root);
            return Err(CANCELLED.to_string());
        }
        return Err(e);
    }
    if ctl.is_cancelled() {
        remove_dir_all_if_exists(&predl_root);
        return Err(CANCELLED.to_string());
    }
    crate::http_client::atomic_write(
        &marker,
        serde_json::json!({ "tag": pre.tag, "complete": true }).to_string().as_bytes(),
    )?;
    Ok(format!(
        "Pre-download of {} complete ({} chunk(s), {} downloaded)",
        pre.tag,
        needed.len(),
        format_bytes(ctl.downloaded())
    ))
}

/* ===========================
   VERIFY / REPAIR
=========================== */

pub fn verify_target(
    ctl: &JobCtl,
    game_id: &str,
    exe: Option<&Path>,
    voice_packs: Option<Vec<String>>,
) -> Result<VerifyTarget, String> {
    let def = game_def(game_id)?;
    let root = require_root(def, exe, "verify")?;
    let ini = read_ini(&root.join("config.ini"));
    let installed = ini
        .get("game_version")
        .cloned()
        .filter(|s| !s.trim().is_empty())
        .ok_or("Installed version unknown (config.ini has no game_version)")?;
    let region = detect_region(&root, &ini);
    let langs = wanted_langs(&detect_voice_packs(def, &root), voice_packs);
    let entry = fetch_branch_entry(region, def)?;
    let main = entry.main.ok_or("No main branch published")?;
    let tag = (installed != main.tag).then_some(installed.as_str());
    ctl.set_stage("checking", format!("Fetching {installed} manifests…"));
    let build = fetch_build(region, &main, tag)?;
    let loaded = load_manifests(ctl, &build, &langs)?;
    let fields = select_fields(&loaded, &main.categories, &root, &langs);
    let selected: Vec<LoadedManifest> = loaded
        .into_iter()
        .filter(|m| fields.contains(&m.meta.matching_field))
        .collect();
    let files: Vec<ManifestFile> = selected
        .iter()
        .flat_map(|m| m.proto.assets.iter())
        .map(|a| ManifestFile {
            path: a.name.clone(),
            size: a.size.max(0) as u64,
            md5: a.md5.to_ascii_lowercase(),
        })
        .collect();
    let selected = Arc::new(selected);
    let repair_root = root.clone();
    let repair: RepairFn = Box::new(move |ctl, paths| repair_assets(ctl, &repair_root, &selected, paths));
    Ok(VerifyTarget { root, files, repair })
}

/// Rebuild only `paths` from `selected` manifests, reusing intact chunks of the damaged files.
fn repair_assets(ctl: &JobCtl, root: &Path, selected: &[LoadedManifest], paths: &[String]) -> Result<(), String> {
    let mut wanted: HashSet<&str> = paths.iter().map(String::as_str).collect();
    let mut tasks = Vec::new();
    for lm in selected {
        for a in &lm.proto.assets {
            // `remove` plans each path once even if two categories list it.
            if wanted.remove(a.name.as_str()) {
                tasks.push(make_task(root, lm, a, None)?);
            }
        }
    }
    apply_tasks(ctl, &tasks, None).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Real top-level `assets` record (field 1) copied byte-for-byte from the live HSR 4.7.0
    /// `zh-cn` manifest (`manifest_d661cb6b87d9177d_538657f961efa5766813f93b24963fb4`).
    const LIVE_ASSET_RECORD_HEX: &str = "0a93020a70537461725261696c5f446174612f50657273697374656e742f417564696f2f417564696f5061636b6167652f57696e646f77732f4368696e65736528505243292f45787465726e616c305f37366566353332656566646566623630326364343534383635656461303136372e68617368127b0a31336433353061643362626637306662375f373231356565396337643964633232396432393231613430653839396563356612203732313565653963376439646332323964323932316134306538393965633566200e28013a20386336336132396636353532313835636339613462303435633131313165306520012a203732313565653963376439646332323964323932316134306538393965633566";

    /// The live 14-byte CDN chunk `3d350ad3bbf70fb7_7215ee9c7d9dc229d2921a40e899ec5f`.
    const LIVE_CHUNK_HEX: &str = "28b52ffd0400090000208d6368b6";

    fn unhex(s: &str) -> Vec<u8> {
        (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
    }

    #[test]
    fn decodes_live_manifest_record_with_verified_field_numbers() {
        let raw = unhex(LIVE_ASSET_RECORD_HEX);
        let m = decode_manifest(&raw, false, "").expect("decodes");
        assert_eq!(m.assets.len(), 1);
        let a = &m.assets[0];
        assert_eq!(
            a.name,
            "StarRail_Data/Persistent/Audio/AudioPackage/Windows/Chinese(PRC)/External0_76ef532eefdefb602cd454865eda0167.hash"
        );
        assert_eq!(a.size, 1);
        assert_eq!(a.md5, "7215ee9c7d9dc229d2921a40e899ec5f");
        assert_eq!(a.chunks.len(), 1);
        let c = &a.chunks[0];
        assert_eq!(c.name, "3d350ad3bbf70fb7_7215ee9c7d9dc229d2921a40e899ec5f");
        assert_eq!(c.decompressed_md5, "7215ee9c7d9dc229d2921a40e899ec5f");
        assert_eq!(c.offset, 0);
        assert_eq!(c.compressed_size, 14);
        assert_eq!(c.decompressed_size, 1);
        assert_eq!(c.compressed_md5, "8c63a29f6552185cc9a4b045c1111e0e");
    }

    #[test]
    fn live_chunk_matches_manifest_hashes_and_decompresses() {
        let m = decode_manifest(&unhex(LIVE_ASSET_RECORD_HEX), false, "").unwrap();
        let c = &m.assets[0].chunks[0];
        let raw = unhex(LIVE_CHUNK_HEX);
        assert_eq!(raw.len() as i64, c.compressed_size);
        assert_eq!(md5_hex(&raw), c.compressed_md5);
        let out = decompress_chunk(&raw, c).expect("verified decompress");
        assert_eq!(out.len(), 1);
        assert_eq!(md5_hex(&out), c.decompressed_md5);
        // Tampered bytes are rejected by the compressed MD5 check.
        let mut bad = raw.clone();
        bad[13] ^= 0xff;
        assert!(decompress_chunk(&bad, c).is_err());
    }

    #[test]
    fn zstd_manifest_roundtrip_enforces_checksum() {
        let raw = unhex(LIVE_ASSET_RECORD_HEX);
        let compressed = zstd::stream::encode_all(&raw[..], 3).unwrap();
        let checksum = md5_hex(&raw);
        let m = decode_manifest(&compressed, true, &checksum).expect("checksum ok");
        assert_eq!(m.assets.len(), 1);
        assert!(decode_manifest(&compressed, true, "00000000000000000000000000000000").is_err());
    }

    #[test]
    fn region_and_voice_detection() {
        let dir = std::env::temp_dir().join(format!("halcyon_sophon_detect_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("GenshinImpact_Data/Persistent")).unwrap();
        fs::create_dir_all(dir.join("GenshinImpact_Data/StreamingAssets/AudioAssets/Chinese")).unwrap();
        fs::write(dir.join("GenshinImpact.exe"), b"").unwrap();
        fs::write(dir.join("GenshinImpact_Data/Persistent/audio_lang_14"), "Japanese\r\nEnglish(US)\r\n").unwrap();
        let mut ini = HashMap::new();
        ini.insert("cps".to_string(), "hoyoverse".to_string());
        assert_eq!(detect_region(&dir, &ini), Region::Global);
        let def = game_def("GenshinImpact").unwrap();
        // Stale Chinese/ folder must not count as installed.
        assert_eq!(detect_voice_packs(def, &dir), vec!["en-us".to_string(), "ja-jp".to_string()]);

        let mut cn = HashMap::new();
        cn.insert("cps".to_string(), "hyp_mihoyo".to_string());
        let empty = dir.join("none");
        fs::create_dir_all(&empty).unwrap();
        assert_eq!(detect_region(&empty, &cn), Region::Cn);
        fs::write(empty.join("YuanShen.exe"), b"").unwrap();
        assert_eq!(detect_region(&empty, &HashMap::new()), Region::Cn);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn audio_field_split_and_branch_parsing() {
        assert_eq!(split_audio_field("ja-jp"), Some(("ja-jp", "")));
        assert_eq!(split_audio_field("ja-jp-10101"), Some(("ja-jp", "10101")));
        assert_eq!(split_audio_field("game"), None);
        assert_eq!(split_audio_field("10101"), None);
        assert_eq!(split_audio_field("30102002"), None);

        let body = r#"{"retcode":0,"message":"OK","data":{"game_branches":[{"game":{"id":"4ziysqXOQ8","biz":"hkrpg_global"},"main":{"package_id":"PePf9OoV54","branch":"main","password":"E6RCs6eKqXNC","tag":"4.7.0","diff_tags":["4.6.0"],"categories":[{"category_id":"10049","matching_field":"game","type":"CATEGORY_TYPE_RESOURCE","scenarios":["CATEGORY_SCENARIO_FULL"]},{"category_id":"10051","matching_field":"en-us","type":"CATEGORY_TYPE_AUDIO","scenarios":["CATEGORY_SCENARIO_FULL"]}],"required_client_version":"1.16.1.364"},"pre_download":null,"enable_base_pkg_predownload":false}]}}"#;
        let entry = parse_branches(body, "4ziysqXOQ8").unwrap();
        let main = entry.main.unwrap();
        assert_eq!(main.tag, "4.7.0");
        assert_eq!(main.diff_tags, vec!["4.6.0".to_string()]);
        assert_eq!(main.categories.len(), 2);
        assert!(entry.pre_download.is_none());
        assert!(build_url(Region::Global, &main, Some("4.6.0")).ends_with("plat_app=ddxf6vlr1reo&tag=4.6.0"));
    }

    fn loaded(field: &str, names: &[&str]) -> LoadedManifest {
        LoadedManifest {
            meta: BuildManifest {
                category_id: field.to_string(),
                matching_field: field.to_string(),
                manifest: ManifestRef { id: String::new(), checksum: String::new(), compressed_size: 0, uncompressed_size: 0 },
                chunk_download: DownloadInfo { encryption: 0, compression: 1, url_prefix: "https://x".into(), url_suffix: String::new() },
                manifest_download: DownloadInfo { encryption: 0, compression: 1, url_prefix: "https://x".into(), url_suffix: String::new() },
                stats: None,
            },
            proto: SophonManifestProto {
                assets: names
                    .iter()
                    .map(|n| SophonAsset { name: n.to_string(), chunks: vec![], size: 0, md5: String::new() })
                    .collect(),
            },
        }
    }

    #[test]
    fn selection_rule_matches_zzz_layout() {
        let dir = std::env::temp_dir().join(format!("halcyon_sophon_select_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("Data")).unwrap();
        fs::write(dir.join("Data/present.blk"), b"x").unwrap();
        let cats = vec![
            BranchCategory { category_id: "1".into(), matching_field: "game".into(), kind: "CATEGORY_TYPE_RESOURCE".into(), scenarios: vec![] },
            BranchCategory { category_id: "2".into(), matching_field: "10100".into(), kind: "CATEGORY_TYPE_RESOURCE".into(), scenarios: vec!["CATEGORY_SCENARIO_BASE".into()] },
        ];
        let set = vec![
            loaded("game", &["Game.exe"]),
            loaded("10100", &["Data/base_missing.blk"]),  // BASE → included
            loaded("10200", &["Data/present.blk"]),       // files present → included
            loaded("10300", &["Data/absent.blk"]),        // optional + absent → excluded
            loaded("ja-jp", &["Audio/ja.pck"]),
            loaded("ja-jp-10200", &["Audio/ja_10200.pck"]),
            loaded("ja-jp-10300", &["Audio/ja_10300.pck"]),
            loaded("ko-kr", &["Audio/ko.pck"]),
        ];
        let fields = select_fields(&set, &cats, &dir, &["ja-jp".to_string()]);
        let mut v: Vec<_> = fields.into_iter().collect();
        v.sort();
        assert_eq!(v, vec!["10100", "10200", "game", "ja-jp", "ja-jp-10200"]);
        let _ = fs::remove_dir_all(&dir);
    }

    /// End-to-end staged apply on a temp dir: one chunk reused from an old local file, one
    /// resumed from a partial staging file — no network involved.
    #[test]
    fn apply_reuses_local_chunks_and_commits_atomically() {
        let dir = std::env::temp_dir().join(format!("halcyon_sophon_apply_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let part_a = b"AAAAAAAAAAAAAAAA".to_vec();
        let part_b = b"BBBBBBBB".to_vec();
        // Old file holds part_b at offset 4 of a different file.
        let mut old = b"zzzz".to_vec();
        old.extend_from_slice(&part_b);
        fs::write(dir.join("old.bin"), &old).unwrap();
        // Staging file from an interrupted session already holds part_a.
        let dest = dir.join("sub/new.bin");
        fs::create_dir_all(dir.join("sub")).unwrap();
        let mut staged = part_a.clone();
        staged.extend_from_slice(&[0u8; 8]);
        fs::write(staging_path(&dest), &staged).unwrap();

        let chunk = |name: &str, data: &[u8], off: i64| SophonChunk {
            name: name.into(),
            decompressed_md5: md5_hex(data),
            offset: off,
            compressed_size: 0,
            decompressed_size: data.len() as i64,
            unverified_hash64: 0,
            compressed_md5: String::new(),
        };
        let mut whole = part_a.clone();
        whole.extend_from_slice(&part_b);
        let task = FileTask {
            rel: "sub/new.bin".into(),
            dest: dest.clone(),
            size: 24,
            // Resumed staging file → the whole-file MD5 gate runs and must pass.
            md5: md5_hex(&whole),
            chunks: vec![
                PlannedChunk { chunk: chunk("a", &part_a, 0), url: "http://127.0.0.1:9/never".into(), candidates: vec![] },
                PlannedChunk {
                    chunk: chunk("b", &part_b, 16),
                    url: "http://127.0.0.1:9/never".into(),
                    candidates: vec![(dir.join("old.bin"), 4)],
                },
            ],
        };
        let ctl = JobCtl::standalone("Test", "update", 4);
        let n = apply_tasks(&ctl, &[task], None).expect("applies without network");
        assert_eq!(n, 1);
        let mut expected = part_a.clone();
        expected.extend_from_slice(&part_b);
        assert_eq!(fs::read(&dest).unwrap(), expected);
        assert!(!staging_path(&dest).exists());
        assert_eq!(ctl.downloaded(), 0);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn apply_reused_chunks_keep_total_bytes_stable_and_percent_consistent() {
        let dir = std::env::temp_dir().join(format!("halcyon_sophon_progress_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let cache_dir = dir.join("cache");
        fs::create_dir_all(&cache_dir).unwrap();
        let part_a = b"AAAAAAAAAAAAAAAA".to_vec();
        let part_b = b"BBBBBBBB".to_vec();
        let part_c = b"CCCCCCCCCCCC".to_vec();

        // part_b in an old local file.
        fs::write(dir.join("old.bin"), &part_b).unwrap();
        // part_c compressed in pre-download cache.
        let part_c_zstd = zstd::stream::encode_all(&part_c[..], 3).unwrap();
        fs::write(cache_dir.join("chunk_c"), &part_c_zstd).unwrap();

        // part_a already in staging file (resume).
        let dest = dir.join("sub/rebuilt.bin");
        fs::create_dir_all(dir.join("sub")).unwrap();
        let mut staged = part_a.clone();
        staged.extend_from_slice(&[0u8; 20]);
        fs::write(staging_path(&dest), &staged).unwrap();

        let task = FileTask {
            rel: "sub/rebuilt.bin".into(),
            dest: dest.clone(),
            size: 36,
            md5: String::new(),
            chunks: vec![
                PlannedChunk {
                    chunk: SophonChunk {
                        name: "chunk_a".into(),
                        decompressed_md5: md5_hex(&part_a),
                        offset: 0,
                        compressed_size: 100,
                        decompressed_size: part_a.len() as i64,
                        unverified_hash64: 0,
                        compressed_md5: String::new(),
                    },
                    url: "http://127.0.0.1:9/never".into(),
                    candidates: vec![],
                },
                PlannedChunk {
                    chunk: SophonChunk {
                        name: "chunk_b".into(),
                        decompressed_md5: md5_hex(&part_b),
                        offset: 16,
                        compressed_size: 200,
                        decompressed_size: part_b.len() as i64,
                        unverified_hash64: 0,
                        compressed_md5: String::new(),
                    },
                    url: "http://127.0.0.1:9/never".into(),
                    candidates: vec![(dir.join("old.bin"), 0)],
                },
                PlannedChunk {
                    chunk: SophonChunk {
                        name: "chunk_c".into(),
                        decompressed_md5: md5_hex(&part_c),
                        offset: 24,
                        compressed_size: part_c_zstd.len() as i64,
                        decompressed_size: part_c.len() as i64,
                        unverified_hash64: 0,
                        compressed_md5: md5_hex(&part_c_zstd),
                    },
                    url: "http://127.0.0.1:9/never".into(),
                    candidates: vec![],
                },
            ],
        };
        let ctl = JobCtl::standalone("ZenlessZoneZero", "update", 4);
        let n = apply_tasks(&ctl, &[task], Some(&cache_dir)).expect("applies from local + cache");
        assert_eq!(n, 1);
        let snap = ctl.snapshot();
        // Locally reused & cached chunks must NEVER inflate network `total_bytes`.
        assert_eq!(snap.total_bytes, 0, "local-only chunks must not inflate network total_bytes");
        assert_eq!(snap.percent, 100.0);
        assert_eq!(ctl.downloaded(), 0, "reused chunks must not count as network traffic");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn make_task_skips_guaranteed_miss_candidates_when_old_index_is_known() {
        let dir = temp_case("old_index_candidates");
        let existing_file = dir.join("changed.blk");
        fs::write(&existing_file, b"old-bytes").unwrap();

        let reused_bytes = b"reused-chunk-123".to_vec();
        let fresh_bytes = b"brand-new-chunk!".to_vec();
        let reused_md5 = md5_hex(&reused_bytes);
        let fresh_md5 = md5_hex(&fresh_bytes);

        let lm = LoadedManifest {
            meta: BuildManifest {
                category_id: "1".into(),
                matching_field: "game".into(),
                manifest: ManifestRef { id: String::new(), checksum: String::new(), compressed_size: 0, uncompressed_size: 0 },
                chunk_download: DownloadInfo { encryption: 0, compression: 1, url_prefix: "https://cdn".into(), url_suffix: String::new() },
                manifest_download: DownloadInfo { encryption: 0, compression: 1, url_prefix: "https://cdn".into(), url_suffix: String::new() },
                stats: None,
            },
            proto: SophonManifestProto { assets: vec![] },
        };
        let asset = SophonAsset {
            name: "changed.blk".into(),
            size: 32,
            md5: String::new(),
            chunks: vec![
                // Deliberately reversed offset order to verify ascending-offset sorting too.
                SophonChunk {
                    name: "fresh".into(),
                    decompressed_md5: fresh_md5,
                    offset: 16,
                    compressed_size: 10,
                    decompressed_size: 16,
                    unverified_hash64: 0,
                    compressed_md5: String::new(),
                },
                SophonChunk {
                    name: "reused".into(),
                    decompressed_md5: reused_md5.clone(),
                    offset: 0,
                    compressed_size: 10,
                    decompressed_size: 16,
                    unverified_hash64: 0,
                    compressed_md5: String::new(),
                },
            ],
        };

        let mut old_idx: OldIndex = HashMap::new();
        old_idx.insert(reused_md5, (existing_file.clone(), 0));

        // With old_index present: ONLY the confirmed reused chunk has a local candidate.
        let t_with_old = make_task(&dir, &lm, &asset, Some(&old_idx)).unwrap();
        assert_eq!(t_with_old.chunks[0].chunk.offset, 0);
        assert_eq!(t_with_old.chunks[1].chunk.offset, 16);
        assert_eq!(t_with_old.chunks[0].candidates.len(), 1);
        assert!(t_with_old.chunks[1].candidates.is_empty(), "changed chunk must not probe old disk bytes");

        // Without old_index (repair mode): both chunks probe `(dest, offset)` because `dest` exists.
        let t_repair = make_task(&dir, &lm, &asset, None).unwrap();
        assert_eq!(t_repair.chunks[0].candidates, vec![(existing_file.clone(), 0)]);
        assert_eq!(t_repair.chunks[1].candidates, vec![(existing_file, 16)]);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn apply_mixed_local_and_network_chunks_reports_exact_network_total() {
        use crate::game_updater::test_http::RangeServer;

        let dir = temp_case("mixed_local_net");
        let local_part = b"LOCAL_CHUNK_DATA".to_vec();
        let net_part = b"NETWORK_CHUNK_16".to_vec();
        let net_zst = zstd::stream::encode_all(&net_part[..], 3).unwrap();
        let srv = RangeServer::start(net_zst.clone());

        fs::write(dir.join("old.bin"), &local_part).unwrap();
        let dest = dir.join("out.bin");
        let mut expected = local_part.clone();
        expected.extend_from_slice(&net_part);

        let task = FileTask {
            rel: "out.bin".into(),
            dest: dest.clone(),
            size: expected.len() as u64,
            md5: md5_hex(&expected),
            chunks: vec![
                PlannedChunk {
                    chunk: SophonChunk {
                        name: "c_local".into(),
                        decompressed_md5: md5_hex(&local_part),
                        offset: 0,
                        compressed_size: 9999, // inflated if mistakenly counted!
                        decompressed_size: local_part.len() as i64,
                        unverified_hash64: 0,
                        compressed_md5: String::new(),
                    },
                    url: "http://127.0.0.1:9/never".into(),
                    candidates: vec![(dir.join("old.bin"), 0)],
                },
                PlannedChunk {
                    chunk: SophonChunk {
                        name: "c_net".into(),
                        decompressed_md5: md5_hex(&net_part),
                        offset: local_part.len() as i64,
                        compressed_size: net_zst.len() as i64,
                        decompressed_size: net_part.len() as i64,
                        unverified_hash64: 0,
                        compressed_md5: md5_hex(&net_zst),
                    },
                    url: srv.base_url.clone(),
                    candidates: vec![],
                },
            ],
        };

        let ctl = JobCtl::standalone("GenshinImpact", "update", 4);
        assert_eq!(apply_tasks(&ctl, &[task], None).unwrap(), 1);
        let snap = ctl.snapshot();
        assert_eq!(snap.total_bytes, net_zst.len() as u64, "total_bytes must equal only network bytes");
        assert_eq!(ctl.downloaded(), net_zst.len() as u64);
        assert_eq!(fs::read(&dest).unwrap(), expected);
        let _ = fs::remove_dir_all(&dir);
    }

    /// Live check (network): decode the real HSR `zh-cn` manifest end to end.
    /// Run with `cargo test game_updater -- --ignored`.
    #[test]
    #[ignore]
    fn live_hsr_audio_manifest_decodes() {
        let def = game_def("StarRail").unwrap();
        let entry = fetch_branch_entry(Region::Global, def).unwrap();
        let main = entry.main.unwrap();
        let build = fetch_build(Region::Global, &main, None).unwrap();
        let m = build.manifests.iter().find(|m| m.matching_field == "zh-cn").unwrap();
        let ctl = JobCtl::standalone("StarRail", "verify", 4);
        let proto = fetch_manifest(&ctl, m).unwrap();
        assert!(proto.assets.len() > 100);
        assert!(proto.assets.iter().all(|a| a.chunks.iter().all(|c| !c.compressed_md5.is_empty())));
    }

    /// Live, read-only dry run: plan the real installed-ZZZ → latest delta without applying.
    /// Set `HALCYON_ZZZ_ROOT` to the install folder.
    #[test]
    #[ignore]
    fn live_zzz_delta_plan_dry_run() {
        let Ok(root) = std::env::var("HALCYON_ZZZ_ROOT") else { return };
        let root = PathBuf::from(root);
        let def = game_def("ZenlessZoneZero").unwrap();
        let ini = read_ini(&root.join("config.ini"));
        let installed = ini.get("game_version").cloned().unwrap();
        let langs = detect_voice_packs(def, &root);
        let entry = fetch_branch_entry(detect_region(&root, &ini), def).unwrap();
        let main = entry.main.unwrap();
        let ctl = JobCtl::standalone("ZenlessZoneZero", "update", 16);
        let new_loaded = load_manifests(&ctl, &fetch_build(Region::Global, &main, None).unwrap(), &langs).unwrap();
        let old_loaded = load_manifests(&ctl, &fetch_build(Region::Global, &main, Some(&installed)).unwrap(), &langs).unwrap();
        let mut fields = select_fields(&new_loaded, &main.categories, &root, &langs);
        fields.extend(select_fields(&old_loaded, &main.categories, &root, &langs));
        let new_sel: Vec<&LoadedManifest> = new_loaded.iter().filter(|m| fields.contains(&m.meta.matching_field)).collect();
        let old_sel: Vec<&LoadedManifest> = old_loaded.iter().filter(|m| fields.contains(&m.meta.matching_field)).collect();
        let tasks = plan_tasks(&ctl, &root, &new_sel, Some(&old_sel), &HashCache::disabled()).unwrap();
        let mut names: HashSet<&str> = HashSet::new();
        let dupes = new_sel
            .iter()
            .flat_map(|m| m.proto.assets.iter())
            .filter(|a| !names.insert(a.name.as_str()))
            .count();
        eprintln!("duplicate asset paths across selected categories: {dupes}");
        let (old_index, _) = build_old_index(&root, &old_sel);
        let mut reusable = 0u64;
        let mut fresh = 0u64;
        for t in &tasks {
            for c in &t.chunks {
                if old_index.contains_key(&c.chunk.decompressed_md5.to_ascii_lowercase()) {
                    reusable += c.chunk.decompressed_size as u64;
                } else {
                    fresh += c.chunk.compressed_size as u64;
                }
            }
        }
        let full: u64 = new_sel.iter().flat_map(|m| m.proto.assets.iter()).map(|a| a.size as u64).sum();
        eprintln!(
            "{installed} -> {}: {} selected categories, {} files to patch; ~{} to download, {} reusable locally; full install {}",
            main.tag,
            fields.len(),
            tasks.len(),
            format_bytes(fresh),
            format_bytes(reusable),
            format_bytes(full)
        );
        assert!(tasks.len() < new_sel.iter().map(|m| m.proto.assets.len()).sum::<usize>());
    }

    /// Live end-to-end (network, temp dir only): repair three small real HSR files from the CDN
    /// through the chunk pipeline, then verify them with the shared verifier.
    #[test]
    #[ignore]
    fn live_repair_three_small_files_into_temp_dir() {
        let def = game_def("StarRail").unwrap();
        let entry = fetch_branch_entry(Region::Global, def).unwrap();
        let main = entry.main.unwrap();
        let build = fetch_build(Region::Global, &main, None).unwrap();
        let ctl = JobCtl::standalone("StarRail", "repair", 8);
        let loaded = load_manifests(&ctl, &build, &["zh-cn".to_string()]).unwrap();
        let lm = loaded.into_iter().find(|m| m.meta.matching_field == "zh-cn").unwrap();
        let mut small: Vec<&SophonAsset> = lm.proto.assets.iter().filter(|a| a.size > 0 && a.size < 64 * 1024).collect();
        small.sort_by_key(|a| a.size);
        let mut picked: Vec<String> = small.iter().rev().take(3).map(|a| a.name.clone()).collect();
        assert_eq!(picked.len(), 3);
        // Plus the smallest multi-chunk asset: proves chunk offsets (field 3) and assembly.
        let multi = lm
            .proto
            .assets
            .iter()
            .filter(|a| a.chunks.len() >= 2)
            .min_by_key(|a| a.size)
            .expect("a multi-chunk asset");
        assert!(multi.chunks.iter().any(|c| c.offset > 0));
        eprintln!("multi-chunk asset: {} ({} bytes, {} chunks)", multi.name, multi.size, multi.chunks.len());
        picked.push(multi.name.clone());
        let dir = std::env::temp_dir().join(format!("halcyon_live_repair_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        repair_assets(&ctl, &dir, std::slice::from_ref(&lm), &picked).unwrap();
        let files: Vec<ManifestFile> = lm
            .proto
            .assets
            .iter()
            .filter(|a| picked.contains(&a.name))
            .map(|a| ManifestFile { path: a.name.clone(), size: a.size as u64, md5: a.md5.clone() })
            .collect();
        let issues = super::super::verifier::scan_files(&dir, &files, &ctl, &HashCache::disabled()).unwrap();
        assert!(issues.is_empty(), "{issues:?}");
        assert!(ctl.downloaded() > 0);
        eprintln!("repaired {picked:?}, downloaded {} bytes", ctl.downloaded());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn apply_tasks_cancel_cleans_up_staging_files() {
        let dir = std::env::temp_dir().join(format!("halcyon_sophon_cancel_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("sub")).unwrap();

        let dest = dir.join("sub/partial.bin");
        let tmp = staging_path(&dest);
        // Simulate an in-progress .halcyon_tmp file on disk before cancel.
        fs::write(&tmp, vec![0xAAu8; 64]).unwrap();
        assert!(tmp.exists());

        let task = FileTask {
            rel: "sub/partial.bin".into(),
            dest: dest.clone(),
            size: 64,
            md5: String::new(),
            chunks: vec![PlannedChunk {
                chunk: SophonChunk {
                    name: "chunk_cancel".into(),
                    decompressed_md5: md5_hex(&[0xBBu8; 64]),
                    offset: 0,
                    compressed_size: 32,
                    decompressed_size: 64,
                    unverified_hash64: 0,
                    compressed_md5: String::new(),
                },
                url: "http://127.0.0.1:9/never".into(),
                candidates: vec![],
            }],
        };
        let ctl = JobCtl::standalone("StarRail", "update", 2);
        ctl.cancel();
        let err = apply_tasks(&ctl, &[task], None).expect_err("must fail with CANCELLED");
        assert_eq!(err, CANCELLED);
        assert!(!tmp.exists(), "cancel must delete .halcyon_tmp staging files");
        assert!(!dest.exists(), "cancelled file must not be committed");
        let _ = fs::remove_dir_all(&dir);
    }

    fn plain_chunk(name: &str, data: &[u8], offset: i64) -> SophonChunk {
        SophonChunk {
            name: name.into(),
            decompressed_md5: md5_hex(data),
            offset,
            compressed_size: 0,
            decompressed_size: data.len() as i64,
            unverified_hash64: 0,
            compressed_md5: String::new(),
        }
    }

    fn local_task(dest: &Path, size: u64, md5: String, chunks: Vec<(SophonChunk, Vec<(PathBuf, u64)>)>) -> FileTask {
        FileTask {
            rel: dest.file_name().unwrap().to_string_lossy().to_string(),
            dest: dest.to_path_buf(),
            size,
            md5,
            chunks: chunks
                .into_iter()
                .map(|(chunk, candidates)| PlannedChunk { chunk, url: "http://127.0.0.1:9/never".into(), candidates })
                .collect(),
        }
    }

    fn temp_case(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("halcyon_sophon_{tag}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn apply_rejects_bad_chunk_layouts_before_any_io() {
        let dir = temp_case("layout");
        let dest = dir.join("f.bin");
        let a = [7u8; 16];
        let ctl = JobCtl::standalone("Test", "update", 2);
        let cases: Vec<(FileTask, &str)> = vec![
            // Chunk runs past the end of the file.
            (local_task(&dest, 24, String::new(), vec![(plain_chunk("oob", &a, 16), vec![])]), "outside"),
            // Offset + size overflows / lands far outside the file.
            (
                local_task(&dest, 24, String::new(), vec![(SophonChunk { offset: i64::MAX, ..plain_chunk("huge", &a, 0) }, vec![])]),
                "outside",
            ),
            (local_task(&dest, 24, String::new(), vec![(plain_chunk("neg", &a, -4), vec![])]), "negative"),
            // Gap [16, 24) with no file MD5 to prove it.
            (local_task(&dest, 24, String::new(), vec![(plain_chunk("gap", &a, 0), vec![])]), "do not cover"),
            // A non-empty file with no chunks at all.
            (local_task(&dest, 24, md5_hex(&[0u8; 24]), vec![]), "no chunks"),
        ];
        for (task, needle) in cases {
            let err = apply_tasks(&ctl, &[task], None).expect_err("bad layout must be rejected");
            assert!(err.contains(needle), "{err} should mention {needle}");
            assert!(!staging_path(&dest).exists(), "rejected before any staging file is created");
            assert!(!dest.exists());
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn apply_gap_layout_is_committed_only_when_whole_file_md5_matches() {
        let dir = temp_case("gap");
        let part_a = b"AAAAAAAAAAAAAAAA".to_vec();
        fs::write(dir.join("old.bin"), &part_a).unwrap();
        let dest = dir.join("gap.bin");
        let ctl = JobCtl::standalone("Test", "update", 2);

        // Wrong whole-file MD5: the chunk verifies, the gap does not → rejected, tmp discarded.
        let bad = local_task(
            &dest,
            24,
            md5_hex(b"not the file"),
            vec![(plain_chunk("a", &part_a, 0), vec![(dir.join("old.bin"), 0)])],
        );
        let err = apply_tasks(&ctl, &[bad], None).expect_err("gap bytes are unproven");
        assert!(err.contains("file MD5 mismatch"), "{err}");
        assert!(!dest.exists(), "corrupt assembly must never be committed");
        assert!(!staging_path(&dest).exists(), "failed tmp must not be resumable");

        // Matching whole-file MD5 (gap legitimately zero) → committed.
        let mut expected = part_a.clone();
        expected.extend_from_slice(&[0u8; 8]);
        let good = local_task(
            &dest,
            24,
            md5_hex(&expected),
            vec![(plain_chunk("a", &part_a, 0), vec![(dir.join("old.bin"), 0)])],
        );
        assert_eq!(apply_tasks(&ctl, &[good], None).expect("verified by file MD5"), 1);
        assert_eq!(fs::read(&dest).unwrap(), expected);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn apply_resumed_staging_file_is_rechecked_against_whole_file_md5() {
        let dir = temp_case("resumed");
        let part_a = b"AAAAAAAAAAAAAAAA".to_vec();
        let dest = dir.join("resumed.bin");
        // Full-length staging file from an earlier session already holding the chunk.
        fs::write(staging_path(&dest), &part_a).unwrap();
        let ctl = JobCtl::standalone("Test", "update", 2);
        let task = local_task(&dest, 16, md5_hex(b"manifest says otherwise"), vec![(plain_chunk("a", &part_a, 0), vec![])]);
        let err = apply_tasks(&ctl, &[task], None).expect_err("resumed file must pass the file MD5");
        assert!(err.contains("file MD5 mismatch"), "{err}");
        assert!(!dest.exists());
        assert!(!staging_path(&dest).exists());
        let _ = fs::remove_dir_all(&dir);
    }

    /// Live (network, read-only): every asset name, chunk name and chunk layout in every
    /// manifest of the current GI / HSR / ZZZ builds must pass the strict path and layout
    /// validators, or real updates would be refused.
    #[test]
    #[ignore]
    fn live_all_manifests_pass_path_and_layout_validation() {
        let root = Path::new(r"C:\Games\Root");
        for game in ["GenshinImpact", "StarRail", "ZenlessZoneZero"] {
            let def = game_def(game).unwrap();
            let main = fetch_branch_entry(Region::Global, def).unwrap().main.unwrap();
            let build = fetch_build(Region::Global, &main, None).unwrap();
            let ctl = JobCtl::standalone(game, "verify", 8);
            let (mut assets, mut chunks, mut inexact) = (0usize, 0usize, 0usize);
            for m in &build.manifests {
                let lm = LoadedManifest { meta: m.clone(), proto: fetch_manifest(&ctl, m).unwrap() };
                for a in &lm.proto.assets {
                    assets += 1;
                    chunks += a.chunks.len();
                    safe_join(root, &a.name).unwrap_or_else(|e| panic!("{game}: {e}"));
                    for c in &a.chunks {
                        safe_join_leaf(root, &c.name).unwrap_or_else(|e| panic!("{game}: {e}"));
                    }
                    let task = make_task(root, &lm, a, None).unwrap_or_else(|e| panic!("{game}: {e}"));
                    if !chunk_layout_is_exact(&task).unwrap_or_else(|e| panic!("{game}: {e}")) {
                        inexact += 1;
                        assert!(!task.md5.is_empty(), "{game}: {} inexact layout without MD5", a.name);
                    }
                }
            }
            eprintln!(
                "{game} {}: {} manifests, {assets} assets, {chunks} chunks, {inexact} inexact layouts",
                main.tag,
                build.manifests.len()
            );
        }
    }

    #[test]
    fn apply_phase_a_self_and_cross_file_reuse_commits_after_handles_drop() {
        let dir = temp_case("phase_a_self_and_cross");

        // 1) Self-reuse: `self_reuse.bin` already exists on disk and its new version reuses
        //    both chunks from its own existing `dest`, completing 100% in Phase A.
        let part_a = b"CHUNK_A_16_BYTES".to_vec();
        let part_b = b"CHUNK_B_16_BYTES".to_vec();
        let self_dest = dir.join("self_reuse.bin");
        let mut old_self = part_a.clone();
        old_self.extend_from_slice(&part_b);
        fs::write(&self_dest, &old_self).unwrap();

        let mut new_self = part_b.clone();
        new_self.extend_from_slice(&part_a);
        let t_self = local_task(
            &self_dest,
            new_self.len() as u64,
            md5_hex(&new_self),
            vec![
                (plain_chunk("self_b", &part_b, 0), vec![(self_dest.clone(), 16)]),
                (plain_chunk("self_a", &part_a, 16), vec![(self_dest.clone(), 0)]),
            ],
        );

        // 2) Cross-file swap in Phase A: `cross_a.bin` reuses from `cross_b.bin` and vice versa
        //    concurrently across multiple workers.
        let cross_a_dest = dir.join("cross_a.bin");
        let cross_b_dest = dir.join("cross_b.bin");
        let data_x = b"CROSS_FILE_X_DATA".to_vec();
        let data_y = b"CROSS_FILE_Y_DATA".to_vec();
        fs::write(&cross_a_dest, &data_x).unwrap();
        fs::write(&cross_b_dest, &data_y).unwrap();

        let t_cross_a = local_task(
            &cross_a_dest,
            data_y.len() as u64,
            md5_hex(&data_y),
            vec![(plain_chunk("from_b", &data_y, 0), vec![(cross_b_dest.clone(), 0)])],
        );
        let t_cross_b = local_task(
            &cross_b_dest,
            data_x.len() as u64,
            md5_hex(&data_x),
            vec![(plain_chunk("from_a", &data_x, 0), vec![(cross_a_dest.clone(), 0)])],
        );

        let ctl = JobCtl::standalone("GenshinImpact", "update", 4);
        let written = apply_tasks(&ctl, &[t_self, t_cross_a, t_cross_b], None)
            .expect("Phase A commits must succeed without Windows lock conflict or cross-file race");
        assert_eq!(written, 3);
        assert_eq!(fs::read(&self_dest).unwrap(), new_self);
        assert_eq!(fs::read(&cross_a_dest).unwrap(), data_y);
        assert_eq!(fs::read(&cross_b_dest).unwrap(), data_x);
        assert!(!staging_path(&self_dest).exists());
        assert!(!staging_path(&cross_a_dest).exists());
        assert!(!staging_path(&cross_b_dest).exists());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn predownload_chunk_names_must_be_single_safe_components() {
        let dir = Path::new(r"C:\Games\X\.halcyon_predownload\chunks");
        assert!(safe_join_leaf(dir, "3d350ad3bbf70fb7_7215ee9c7d9dc229d2921a40e899ec5f").is_ok());
        assert!(safe_join_leaf(dir, "../../GenshinImpact.exe").is_err());
        assert!(safe_join_leaf(dir, r"..\..\evil.dll").is_err());
        assert!(safe_join_leaf(dir, "sub/chunk").is_err());
        assert!(safe_join_leaf(dir, "NUL").is_err());
    }
}
