//! HoYoPlay **`getPatchBuild` (`ldiff` + HDiffPatch)** two-phase updater & pre-downloader.
//!
//! Mirrors Collapse Launcher's `SophonPatch` pipeline for Genshin Impact, Honkai: Star Rail,
//! and Zenless Zone Zero (Global + CN):
//! 1. **Phase 1 — Pure Download:** Stream deduplicated `ldiff` patch packs directly to
//!    `<root>/.halcyon_ldiff/<patch_name>` over HTTP/2 with Range-resume (no decompression
//!    or hashing blocking the network stream).
//! 2. **Phase 2 — Parallel Local Patch Apply:** Process changed assets across CPU threads
//!    (`CopyOver`, `Patch` via `hpatch`, `DownloadOver` fallback via `getBuild` chunks,
//!    and `Remove` of obsolete files).
//!
//! On `predownload`, Phase 1 downloads & verifies the `ldiff` packs and writes
//! `.halcyon_predownload/tag.json` with `"kind": "ldiff"`. A subsequent `update` reuses
//! those verified packs with 0 network transfer and jumps straight to Phase 2.

use prost::Message;
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use super::hpatch;
use super::sophon::{
    apply_tasks, build_old_index, fetch_build, join_url, load_manifests, make_task,
    predownload_marker, select_fields, split_audio_field, BranchInfo, BuildData, DownloadInfo,
    FileTask, LoadedManifest, ManifestRef, Region, SophonAsset, SophonGameDef,
};
use super::{
    api_post_text, commit_staged, de_u64_lenient, fetch_bytes, format_bytes, md5_file_checked,
    md5_hex, parallel_for, parallel_for_with_state, read_exact_at, remove_dir_all_if_exists,
    remove_file_if_exists, safe_join, safe_join_leaf, staging_path, stream_url_to_file,
    update_ini_key, validate_rel_path, version_cmp, JobCtl, SafePathError, CANCELLED,
};

/* ===========================
   PROTOBUF PATCH MANIFEST (verified against Collapse SophonPatchProto.cs + live GI/HSR/ZZZ)
=========================== */

#[derive(Clone, PartialEq, Message)]
pub struct SophonPatchProto {
    #[prost(message, repeated, tag = "1")]
    pub patch_assets: Vec<SophonPatchAssetProperty>,
    #[prost(message, repeated, tag = "2")]
    pub unused_assets: Vec<SophonUnusedAssetProperty>,
}

#[derive(Clone, PartialEq, Message)]
pub struct SophonPatchAssetProperty {
    #[prost(string, tag = "1")]
    pub asset_name: String,
    #[prost(int64, tag = "2")]
    pub asset_size: i64,
    #[prost(string, tag = "3")]
    pub asset_hash_md5: String,
    #[prost(message, repeated, tag = "4")]
    pub asset_infos: Vec<SophonPatchAssetInfo>,
}

#[derive(Clone, PartialEq, Message)]
pub struct SophonPatchAssetInfo {
    #[prost(string, tag = "1")]
    pub version_tag: String,
    #[prost(message, optional, tag = "2")]
    pub chunk: Option<SophonPatchAssetChunk>,
}

#[derive(Clone, PartialEq, Message)]
pub struct SophonPatchAssetChunk {
    #[prost(string, tag = "1")]
    pub patch_name: String,
    #[prost(string, tag = "2")]
    pub version_tag: String,
    #[prost(string, tag = "3")]
    pub build_id: String,
    #[prost(int64, tag = "4")]
    pub patch_size: i64,
    #[prost(string, tag = "5")]
    pub patch_md5: String,
    #[prost(int64, tag = "6")]
    pub patch_offset: i64,
    #[prost(int64, tag = "7")]
    pub patch_length: i64,
    #[prost(string, tag = "8")]
    pub original_file_name: String,
    #[prost(int64, tag = "9")]
    pub original_file_length: i64,
    #[prost(string, tag = "10")]
    pub original_file_md5: String,
}

#[derive(Clone, PartialEq, Message)]
pub struct SophonUnusedAssetProperty {
    #[prost(string, tag = "1")]
    pub version_tag: String,
    #[prost(message, repeated, tag = "2")]
    pub asset_infos: Vec<SophonUnusedAssetInfo>,
}

#[derive(Clone, PartialEq, Message)]
pub struct SophonUnusedAssetInfo {
    #[prost(message, repeated, tag = "1")]
    pub assets: Vec<SophonUnusedAssetFile>,
}

#[derive(Clone, PartialEq, Message)]
pub struct SophonUnusedAssetFile {
    #[prost(string, tag = "1")]
    pub file_name: String,
    #[prost(int64, tag = "2")]
    pub file_size: i64,
    #[prost(string, tag = "3")]
    pub file_md5: String,
}

/// Decode a (optionally zstd-compressed) `SophonPatchProto`, verifying decompressed MD5 when given.
pub fn decode_patch_manifest(
    raw: &[u8],
    compressed: bool,
    checksum: &str,
) -> Result<SophonPatchProto, String> {
    let data = if compressed {
        zstd::stream::decode_all(raw)
            .map_err(|e| format!("Patch manifest zstd decode failed: {e}"))?
    } else {
        raw.to_vec()
    };
    if !checksum.trim().is_empty() && !md5_hex(&data).eq_ignore_ascii_case(checksum.trim()) {
        return Err("Patch manifest checksum mismatch".to_string());
    }
    SophonPatchProto::decode(&data[..])
        .map_err(|e| format!("Patch manifest protobuf decode failed: {e}"))
}

/* ===========================
   getPatchBuild API TYPES
=========================== */

#[derive(Debug, Clone, Deserialize)]
struct ApiEnvelope<T> {
    retcode: i64,
    #[serde(default)]
    message: String,
    data: Option<T>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PatchBuildData {
    #[serde(default)]
    pub build_id: String,
    #[serde(default)]
    pub tag: String,
    #[serde(default)]
    pub manifests: Vec<PatchBuildManifest>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PatchBuildManifest {
    pub category_id: String,
    #[serde(default)]
    pub category_name: String,
    pub matching_field: String,
    pub manifest: ManifestRef,
    pub diff_download: DownloadInfo,
    pub manifest_download: DownloadInfo,
    #[serde(default)]
    pub stats: HashMap<String, PatchDiffStats>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PatchDiffStats {
    #[serde(default, deserialize_with = "de_u64_lenient")]
    pub compressed_size: u64,
    #[serde(default, deserialize_with = "de_u64_lenient")]
    pub uncompressed_size: u64,
    #[serde(default, deserialize_with = "de_u64_lenient")]
    pub file_count: u64,
    #[serde(default, deserialize_with = "de_u64_lenient")]
    pub chunk_count: u64,
}

pub fn patch_build_url(region: Region, branch: &BranchInfo) -> String {
    let (host, plat) = match region {
        Region::Global => ("https://sg-downloader-api.hoyoverse.com", "ddxf6vlr1reo"),
        Region::Cn => ("https://downloader-api.mihoyo.com", "ddxf5qt290cg"),
    };
    format!(
        "{host}/downloader/sophon_chunk/api/getPatchBuild?branch={}&package_id={}&password={}&plat_app={plat}",
        branch.branch, branch.package_id, branch.password
    )
}

pub fn fetch_patch_build(region: Region, branch: &BranchInfo) -> Result<PatchBuildData, String> {
    let body = api_post_text(&patch_build_url(region, branch))?;
    parse_patch_build(&body)
}

pub fn parse_patch_build(body: &str) -> Result<PatchBuildData, String> {
    let env: ApiEnvelope<PatchBuildData> =
        serde_json::from_str(body).map_err(|e| format!("Invalid getPatchBuild response: {e}"))?;
    if env.retcode != 0 {
        return Err(format!("getPatchBuild error {}: {}", env.retcode, env.message));
    }
    env.data.ok_or_else(|| "getPatchBuild returned no data".to_string())
}

/* ===========================
   LIGHTWEIGHT SIZE ESTIMATION FOR check()
=========================== */

/// Query `getPatchBuild` metadata (lightweight JSON, no protobuf manifest downloads) to estimate
/// `(download_bytes, unpacked_bytes)` for `from_tag -> branch.tag` across the installed voice packs
/// and base categories. Returns `None` if `from_tag` is not in `diff_tags` or the API fails.
pub fn estimate_patch_sizes(
    region: Region,
    branch: &BranchInfo,
    from_tag: &str,
    langs: &[String],
) -> Option<(u64, u64)> {
    if !branch.diff_tags.iter().any(|t| t == from_tag) {
        return None;
    }
    let patch_build = fetch_patch_build(region, branch).ok()?;
    Some(sum_patch_stats(&patch_build, branch, from_tag, langs))
}

pub fn sum_patch_stats(
    patch_build: &PatchBuildData,
    branch: &BranchInfo,
    from_tag: &str,
    langs: &[String],
) -> (u64, u64) {
    let base_fields: HashSet<&str> = branch
        .categories
        .iter()
        .filter(|c| c.scenarios.iter().any(|s| s == "CATEGORY_SCENARIO_BASE"))
        .map(|c| c.matching_field.as_str())
        .collect();

    // Include `game` and BASE scenario resource categories; for audio categories include
    // wanted languages whose resource suffix is selected (or empty).
    let mut selected: HashSet<&str> = HashSet::new();
    for m in &patch_build.manifests {
        let f = m.matching_field.as_str();
        if split_audio_field(f).is_some() {
            continue;
        }
        if f == "game" || base_fields.contains(f) {
            selected.insert(f);
        }
    }
    for m in &patch_build.manifests {
        if let Some((lang, suffix)) = split_audio_field(&m.matching_field) {
            if langs.iter().any(|l| l == lang) && (suffix.is_empty() || selected.contains(suffix)) {
                selected.insert(m.matching_field.as_str());
            }
        }
    }

    let mut download_bytes = 0u64;
    let mut unpacked_bytes = 0u64;
    for m in &patch_build.manifests {
        if !selected.contains(m.matching_field.as_str()) {
            continue;
        }
        if let Some(st) = m.stats.get(from_tag) {
            download_bytes = download_bytes.saturating_add(st.compressed_size);
            unpacked_bytes = unpacked_bytes.saturating_add(st.uncompressed_size);
        }
    }
    (download_bytes, unpacked_bytes)
}

/* ===========================
   PATCH PLANNING
=========================== */

pub fn ldiff_dir(root: &Path) -> PathBuf {
    root.join(".halcyon_ldiff")
}

#[derive(Clone)]
struct LoadedPatchManifest {
    meta: PatchBuildManifest,
    proto: SophonPatchProto,
}

fn fetch_patch_manifest(
    ctl: &JobCtl,
    m: &PatchBuildManifest,
) -> Result<SophonPatchProto, String> {
    if m.manifest_download.encryption != 0 {
        return Err("Encrypted Sophon patch manifests are not supported".to_string());
    }
    let url = join_url(
        &m.manifest_download.url_prefix,
        &m.manifest.id,
        &m.manifest_download.url_suffix,
    );
    let expected = (m.manifest.compressed_size > 0).then_some(m.manifest.compressed_size);
    let raw = fetch_bytes(ctl, &url, None, expected)?;
    decode_patch_manifest(&raw, m.manifest_download.compression != 0, &m.manifest.checksum)
}

fn load_patch_manifests(
    ctl: &JobCtl,
    patch_build: &PatchBuildData,
    fields: &HashSet<String>,
) -> Result<Vec<LoadedPatchManifest>, String> {
    let wanted: Vec<&PatchBuildManifest> = patch_build
        .manifests
        .iter()
        .filter(|m| fields.contains(&m.matching_field))
        .collect();
    let out: Mutex<Vec<LoadedPatchManifest>> = Mutex::new(Vec::with_capacity(wanted.len()));
    parallel_for(&wanted, ctl.threads.min(12), ctl, |m| {
        let proto = fetch_patch_manifest(ctl, m)
            .map_err(|e| format!("Patch manifest {} ({}): {e}", m.matching_field, m.category_id))?;
        out.lock()
            .unwrap_or_else(|p| p.into_inner())
            .push(LoadedPatchManifest {
                meta: (*m).clone(),
                proto,
            });
        Ok(())
    })?;
    let mut v = out.into_inner().unwrap_or_else(|p| p.into_inner());
    v.sort_by(|a, b| a.meta.category_id.cmp(&b.meta.category_id));
    Ok(v)
}

/// Normalize a manifest-relative path using [`validate_rel_path`]: validated segments joined
/// with `/` and ASCII-lowercased so case/separator differences (e.g. `a\\b.blk` vs `a/B.blk`)
/// always map to the same canonical key on Windows.
fn canonical_rel_key(rel: &str) -> Result<String, String> {
    let mut out = String::with_capacity(rel.len());
    validate_rel_path(rel, |seg| {
        if !out.is_empty() {
            out.push('/');
        }
        out.push_str(&seg.to_ascii_lowercase());
    })
    .map_err(|err| match err {
        SafePathError::Empty => "Empty manifest path".to_string(),
        SafePathError::Unsafe => format!("Rejected unsafe manifest path: {rel}"),
    })?;
    Ok(out)
}

#[derive(Deserialize)]
struct PredownloadMarker {
    #[serde(default)]
    tag: String,
    #[serde(default)]
    complete: bool,
    #[serde(default)]
    kind: String,
}

fn read_predownload_marker(root: &Path) -> Option<PredownloadMarker> {
    let raw = fs::read(predownload_marker(root)).ok()?;
    serde_json::from_slice::<PredownloadMarker>(&raw).ok()
}

/// Remove `.halcyon_ldiff/` and consumed `.halcyon_predownload/` after an update succeeds,
/// preserving both when a newer pre-download than `applied_tag` is staged on disk.
pub(super) fn cleanup_consumed_caches(root: &Path, applied_tag: &str) {
    let cached = read_predownload_marker(root);
    let has_newer_predownload = cached.as_ref().is_some_and(|m| {
        !m.tag.is_empty() && version_cmp(&m.tag, applied_tag) == std::cmp::Ordering::Greater
    });
    if !has_newer_predownload {
        remove_dir_all_if_exists(&ldiff_dir(root));
        if cached.is_some() {
            remove_dir_all_if_exists(&root.join(".halcyon_predownload"));
        }
    }
}

/// Remove `.halcyon_ldiff/` on explicit cancellation unless `.halcyon_predownload/tag.json`
/// marks a complete `ldiff` pre-download for `>= target_tag`.
fn cleanup_ldiff_on_cancel(root: &Path, target_tag: &str) {
    let preserve = read_predownload_marker(root).is_some_and(|m| {
        m.complete
            && m.kind == "ldiff"
            && !m.tag.is_empty()
            && version_cmp(&m.tag, target_tag) != std::cmp::Ordering::Less
    });
    if !preserve {
        remove_dir_all_if_exists(&ldiff_dir(root));
    }
}

/// Verify that `getPatchBuild` and `getBuild` describe the exact same target build.
fn patch_build_matches(patch_build: &PatchBuildData, new_build: &BuildData) -> bool {
    if patch_build.tag != new_build.tag {
        return false;
    }
    if !patch_build.build_id.is_empty()
        && !new_build.build_id.is_empty()
        && patch_build.build_id != new_build.build_id
    {
        return false;
    }
    true
}

#[derive(Debug, Clone)]
pub struct LdiffPack {
    pub name: String,
    pub url: String,
    pub size: u64,
    pub md5: String,
    pub local_path: PathBuf,
}

#[derive(Clone)]
enum PatchAction {
    CopyOver {
        pack_path: PathBuf,
        patch_offset: u64,
        patch_length: u64,
    },
    Patch {
        pack_path: PathBuf,
        patch_offset: u64,
        patch_length: u64,
        orig_path: PathBuf,
        orig_key: String,
        orig_size: u64,
        orig_md5: String,
    },
    DownloadOver,
}

#[derive(Clone)]
struct PlannedPatchAsset {
    rel: String,
    dest_key: String,
    dest: PathBuf,
    target_size: u64,
    target_md5: String,
    action: PatchAction,
    /// Index into `new_sel` + asset clone so any failed patch can fall back to `DownloadOver`.
    manifest_idx: usize,
    asset: SophonAsset,
}

struct PatchPlan {
    packs: Vec<LdiffPack>,
    assets: Vec<PlannedPatchAsset>,
    removals: Vec<PathBuf>,
    allow_remove_old_files: bool,
}

fn build_patch_plan(
    root: &Path,
    new_sel: &[&LoadedManifest],
    old_sel: Option<&[&LoadedManifest]>,
    patch_loaded: &[LoadedPatchManifest],
    from_tag: &str,
) -> Result<PatchPlan, String> {
    let ldiff_root = ldiff_dir(root);

    // Index old build assets by canonical lowercased path -> MD5 (matches Collapse's
    // `FilterOnlyNewerSophonPatchAssets`).
    let old_by_lower: HashMap<String, String> = match old_sel {
        Some(old) => {
            let mut m = HashMap::new();
            for lm in old {
                for a in &lm.proto.assets {
                    if let Ok(key) = canonical_rel_key(&a.name) {
                        m.insert(key, a.md5.to_ascii_lowercase());
                    }
                }
            }
            m
        }
        None => HashMap::new(),
    };

    // Check whether every selected field with assets in `new_sel` has a patch manifest.
    let patch_fields: HashSet<&str> = patch_loaded
        .iter()
        .map(|pm| pm.meta.matching_field.as_str())
        .collect();
    let allow_remove_old_files = new_sel
        .iter()
        .filter(|lm| !lm.proto.assets.is_empty())
        .all(|lm| patch_fields.contains(lm.meta.matching_field.as_str()));

    // Index patch entries matching `from_tag` by canonical lowercased target asset name.
    let mut patch_map: HashMap<String, (&PatchBuildManifest, &SophonPatchAssetChunk)> =
        HashMap::new();
    for pm in patch_loaded {
        for prop in &pm.proto.patch_assets {
            let Some(info) = prop
                .asset_infos
                .iter()
                .find(|i| i.version_tag.eq_ignore_ascii_case(from_tag))
            else {
                continue;
            };
            let Some(chunk) = info.chunk.as_ref() else {
                continue;
            };
            if let Ok(key) = canonical_rel_key(&prop.asset_name) {
                patch_map.entry(key).or_insert((&pm.meta, chunk));
            }
        }
    }

    let mut seen_assets: HashSet<String> = HashSet::new();
    let mut new_names_lower: HashSet<String> = HashSet::new();
    let mut packs_by_name: HashMap<String, LdiffPack> = HashMap::new();
    let mut assets: Vec<PlannedPatchAsset> = Vec::new();

    for (manifest_idx, lm) in new_sel.iter().enumerate() {
        for a in &lm.proto.assets {
            let dest = safe_join(root, &a.name)?.into_path_buf();
            let dest_key = canonical_rel_key(&a.name)?;
            new_names_lower.insert(dest_key.clone());
            if !seen_assets.insert(dest_key.clone()) {
                continue;
            }
            if a.size < 0 {
                return Err(format!("{}: manifest lists a negative file size", a.name));
            }
            let target_size = a.size as u64;
            let target_md5 = a.md5.to_ascii_lowercase();

            // Skip files whose non-empty MD5 is unchanged from the installed build AND already
            // exist with the expected length on disk.
            if !target_md5.is_empty() {
                if let Some(old_md5) = old_by_lower.get(&dest_key) {
                    if old_md5 == &target_md5 {
                        let local_len = fs::metadata(&dest)
                            .ok()
                            .filter(|m| m.is_file())
                            .map(|m| m.len());
                        if local_len == Some(target_size) {
                            continue;
                        }
                    }
                }
            }

            let action = if let Some((pm_meta, chunk)) = patch_map.get(&dest_key) {
                if pm_meta.diff_download.encryption != 0
                    || chunk.patch_name.trim().is_empty()
                    || chunk.patch_size < 0
                    || chunk.patch_offset < 0
                    || chunk.patch_length < 0
                {
                    PatchAction::DownloadOver
                } else {
                    let pack_path = safe_join_leaf(&ldiff_root, &chunk.patch_name)?.into_path_buf();
                    let pack_key = canonical_rel_key(&chunk.patch_name)?;
                    let pack_size = chunk.patch_size as u64;
                    let patch_offset = chunk.patch_offset as u64;
                    let patch_length = chunk.patch_length as u64;
                    let slice_valid = patch_offset
                        .checked_add(patch_length)
                        .is_some_and(|end| end <= pack_size);
                    if !slice_valid {
                        PatchAction::DownloadOver
                    } else {
                        let canonical_pack_path = packs_by_name
                            .entry(pack_key)
                            .or_insert_with(|| LdiffPack {
                                name: chunk.patch_name.clone(),
                                url: join_url(
                                    &pm_meta.diff_download.url_prefix,
                                    &chunk.patch_name,
                                    &pm_meta.diff_download.url_suffix,
                                ),
                                size: pack_size,
                                md5: chunk.patch_md5.to_ascii_lowercase(),
                                local_path: pack_path,
                            })
                            .local_path
                            .clone();
                        if chunk.original_file_name.trim().is_empty() {
                            PatchAction::CopyOver {
                                pack_path: canonical_pack_path,
                                patch_offset,
                                patch_length,
                            }
                        } else {
                            let orig_path =
                                safe_join(root, &chunk.original_file_name)?.into_path_buf();
                            let orig_key = canonical_rel_key(&chunk.original_file_name)?;
                            PatchAction::Patch {
                                pack_path: canonical_pack_path,
                                patch_offset,
                                patch_length,
                                orig_path,
                                orig_key,
                                orig_size: chunk.original_file_length.max(0) as u64,
                                orig_md5: chunk.original_file_md5.to_ascii_lowercase(),
                            }
                        }
                    }
                }
            } else {
                PatchAction::DownloadOver
            };

            assets.push(PlannedPatchAsset {
                rel: a.name.clone(),
                dest_key,
                dest,
                target_size,
                target_md5,
                action,
                manifest_idx,
                asset: a.clone(),
            });
        }
    }

    // Collect removable obsolete files from `unused_assets` matching `from_tag`,
    // never deleting any file present in the new build.
    let mut removals: Vec<PathBuf> = Vec::new();
    let mut seen_removals: HashSet<String> = HashSet::new();
    for pm in patch_loaded {
        for unused_prop in &pm.proto.unused_assets {
            if !unused_prop.version_tag.eq_ignore_ascii_case(from_tag) {
                continue;
            }
            for info in &unused_prop.asset_infos {
                for f in &info.assets {
                    let Ok(key) = canonical_rel_key(&f.file_name) else {
                        continue;
                    };
                    if new_names_lower.contains(&key) || !seen_removals.insert(key) {
                        continue;
                    }
                    if let Ok(safe) = safe_join(root, &f.file_name) {
                        removals.push(safe.into_path_buf());
                    }
                }
            }
        }
    }

    let mut packs: Vec<LdiffPack> = packs_by_name.into_values().collect();
    packs.sort_by(|a, b| a.name.cmp(&b.name));
    assets.sort_by(|a, b| a.rel.cmp(&b.rel));
    removals.sort();

    Ok(PatchPlan {
        packs,
        assets,
        removals,
        allow_remove_old_files,
    })
}

/* ===========================
   PHASE 1: PURE LDIFF DOWNLOAD
=========================== */

/// Download deduplicated `ldiff` packs in parallel with Range-resume and zero CPU blocking.
///
/// Always verifies `pack.md5` when non-empty: fresh downloads reuse the inline MD5 computed by
/// `stream_url_to_file` (avoiding a second disk read), while resumed partial files fall back to
/// `md5_file_checked`.
fn download_ldiff_packs(
    ctl: &JobCtl,
    packs: &[LdiffPack],
    verify_existing_md5: bool,
) -> Result<(), String> {
    if packs.is_empty() {
        return Ok(());
    }
    let total_bytes: u64 = packs.iter().map(|p| p.size).sum();
    ctl.set_total_bytes(total_bytes);
    ctl.set_work_total(if total_bytes > 0 { 0 } else { 1 });
    ctl.set_files_total(packs.len());

    parallel_for_with_state(
        packs,
        ctl.threads.clamp(2, 16),
        ctl,
        || vec![0u8; 512 * 1024],
        |buf, pack| {
            let mut already_complete = fs::metadata(&pack.local_path)
                .ok()
                .filter(|m| m.is_file())
                .is_some_and(|m| m.len() == pack.size && pack.size > 0);
            if already_complete && verify_existing_md5 && !pack.md5.is_empty() {
                let got = md5_file_checked(&pack.local_path, ctl, buf)?;
                if !got.eq_ignore_ascii_case(&pack.md5) {
                    remove_file_if_exists(&pack.local_path);
                    already_complete = false;
                }
            }
            if already_complete {
                ctl.add_processed_bytes(pack.size);
                ctl.file_done();
                return Ok(());
            }

            let mut attempts = 0u32;
            loop {
                attempts += 1;
                let res = stream_url_to_file(
                    ctl,
                    &pack.url,
                    &pack.local_path,
                    (pack.size > 0).then_some(pack.size),
                    buf,
                )?;
                if pack.md5.is_empty() {
                    break;
                }
                let got = match res.md5_hex {
                    Some(inline_md5) => inline_md5,
                    None => md5_file_checked(&pack.local_path, ctl, buf)?,
                };
                if got.eq_ignore_ascii_case(&pack.md5) {
                    break;
                }
                remove_file_if_exists(&pack.local_path);
                ctl.sub_downloaded(res.downloaded_bytes);
                ctl.sub_processed_bytes(res.resumed_bytes);
                ctl.sub_work(res.downloaded_bytes);
                if attempts >= 2 {
                    return Err(format!("patch pack {} MD5 mismatch after download", pack.name));
                }
            }

            ctl.file_done();
            Ok(())
        },
    )
}

/* ===========================
   PHASE 2: PARALLEL LOCAL PATCH APPLY
=========================== */

/// Per-worker open read handle cache for `.ldiff` packs (avoids hundreds of redundant `File::open`
/// syscalls while patching assets that share one pack).
struct PackHandleCache {
    handles: HashMap<PathBuf, Arc<File>>,
}

impl PackHandleCache {
    fn new() -> Self {
        Self {
            handles: HashMap::new(),
        }
    }

    fn get(&mut self, path: &Path) -> Result<Arc<File>, String> {
        if let Some(f) = self.handles.get(path) {
            return Ok(Arc::clone(f));
        }
        // Cap cached open handles per worker to keep OS handle counts modest.
        if self.handles.len() >= 16 {
            self.handles.clear();
        }
        let f = Arc::new(File::open(path).map_err(|e| format!("open {}: {e}", path.display()))?);
        self.handles.insert(path.to_path_buf(), Arc::clone(&f));
        Ok(f)
    }
}

struct ApplyScratch {
    io_buf: Vec<u8>,
    packs: PackHandleCache,
}

impl ApplyScratch {
    fn new() -> Self {
        Self {
            io_buf: vec![0u8; 256 * 1024],
            packs: PackHandleCache::new(),
        }
    }
}

/// Stream-copy `[offset, offset + len)` from `pack` to `out_file`, computing MD5 and crediting work.
fn copy_slice_and_hash(
    pack: &File,
    offset: u64,
    len: u64,
    mut out_file: File,
    ctl: &JobCtl,
    buf: &mut [u8],
) -> Result<String, String> {
    let mut ctx = md5::Context::new();
    let mut pos = offset;
    let mut rem = len;
    let mut since_cp = 0u64;
    while rem > 0 {
        let n = usize::try_from(rem).unwrap_or(usize::MAX).min(buf.len());
        read_exact_at(pack, &mut buf[..n], pos)
            .map_err(|e| format!("read ldiff slice at {pos}: {e}"))?;
        out_file
            .write_all(&buf[..n])
            .map_err(|e| format!("write CopyOver target: {e}"))?;
        ctx.consume(&buf[..n]);
        pos += n as u64;
        rem -= n as u64;
        ctl.add_work(n as u64);
        since_cp += n as u64;
        if since_cp >= 1024 * 1024 {
            since_cp = 0;
            ctl.checkpoint()?;
        }
    }
    out_file
        .flush()
        .map_err(|e| format!("flush CopyOver target: {e}"))?;
    Ok(format!("{:x}", ctx.compute()))
}

fn file_matches(
    path: &Path,
    expected_size: u64,
    expected_md5: &str,
    ctl: &JobCtl,
    buf: &mut [u8],
) -> Result<bool, String> {
    let Some(len) = fs::metadata(path)
        .ok()
        .filter(|m| m.is_file())
        .map(|m| m.len())
    else {
        return Ok(false);
    };
    if len != expected_size {
        return Ok(false);
    }
    if expected_md5.is_empty() {
        return Ok(true);
    }
    let got = md5_file_checked(path, ctl, buf)?;
    Ok(got.eq_ignore_ascii_case(expected_md5))
}

fn create_staging_file(tmp: &Path) -> Result<File, String> {
    if let Some(parent) = tmp.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
    }
    File::create(tmp).map_err(|e| format!("create {}: {e}", tmp.display()))
}

/// Apply all local patch assets (`CopyOver` and `Patch`) in parallel.
///
/// Any asset whose original file is missing/corrupted, whose patch fails, or which was marked
/// `DownloadOver` is returned in the fallback `Vec<FileTask>` to be downloaded via `getBuild` chunks.
fn apply_patch_assets(
    ctl: &JobCtl,
    root: &Path,
    new_sel: &[&LoadedManifest],
    old_sel: Option<&[&LoadedManifest]>,
    assets: &[PlannedPatchAsset],
) -> Result<(usize, Vec<FileTask>), String> {
    let total_work: u64 = assets.iter().map(|a| a.target_size).sum();
    ctl.set_total_bytes(0);
    ctl.set_work_total(total_work.max(1));
    ctl.set_files_total(assets.len());

    // Any target file that is ALSO read as an `orig_path` by a DIFFERENT asset must defer
    // its atomic commit until all parallel patch workers exit, preventing cross-file races
    // (compared by canonical lowercased relative path to handle case/separator aliases).
    let cross_originals: HashSet<String> = assets
        .iter()
        .filter_map(|a| match &a.action {
            PatchAction::Patch { orig_key, .. } if orig_key != &a.dest_key => Some(orig_key.clone()),
            _ => None,
        })
        .collect();

    let (old_index, _) = match old_sel {
        Some(old) => {
            let (idx, names) = build_old_index(root, old);
            (Some(idx), Some(names))
        }
        None => (None, None),
    };

    let deferred_commits: Mutex<Vec<(PathBuf, PathBuf)>> = Mutex::new(Vec::new());
    let fallback_tasks: Mutex<Vec<FileTask>> = Mutex::new(Vec::new());
    let active_tmps: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());
    let patched_count = AtomicUsize::new(0);

    let push_fallback = |asset: &PlannedPatchAsset| -> Result<(), String> {
        let task = make_task(root, new_sel[asset.manifest_idx], &asset.asset, old_index.as_ref())?;
        fallback_tasks
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .push(task);
        Ok(())
    };

    let worker_threads = ctl.threads.clamp(2, 16);
    let res = parallel_for_with_state(assets, worker_threads, ctl, ApplyScratch::new, |scratch, asset| {
        // Skip already-patched targets (supports seamless resume after interruption).
        if file_matches(
            &asset.dest,
            asset.target_size,
            &asset.target_md5,
            ctl,
            &mut scratch.io_buf,
        )? {
            ctl.add_work(asset.target_size);
            ctl.file_done();
            return Ok(());
        }

        match &asset.action {
            PatchAction::DownloadOver => {
                push_fallback(asset)?;
                ctl.file_done();
                Ok(())
            }
            PatchAction::CopyOver {
                pack_path,
                patch_offset,
                patch_length,
            } => {
                let tmp = staging_path(&asset.dest);
                active_tmps
                    .lock()
                    .unwrap_or_else(|p| p.into_inner())
                    .push(tmp.clone());

                let copy_res: Result<String, String> = (|| {
                    let pack = scratch.packs.get(pack_path)?;
                    let is_hdiff = hpatch::starts_with_hdiff_magic(&pack, *patch_offset, *patch_length)
                        .map_err(|e| format!("probe ldiff magic: {e}"))?;
                    let out_f = create_staging_file(&tmp)?;
                    if is_hdiff {
                        // Collapse edge case: CopyOver packed as HDIFF against 0-byte original.
                        let res = hpatch::apply_patch_slice(
                            &pack,
                            *patch_offset,
                            *patch_length,
                            None,
                            out_f,
                            ctl,
                            |n| ctl.add_work(n),
                        )?;
                        if res.bytes_written != asset.target_size {
                            return Err(format!(
                                "CopyOver HDiff size mismatch: {} != {}",
                                res.bytes_written, asset.target_size
                            ));
                        }
                        Ok(res.md5_hex)
                    } else {
                        if *patch_length != asset.target_size {
                            return Err(format!(
                                "CopyOver slice length {} != target size {}",
                                patch_length, asset.target_size
                            ));
                        }
                        copy_slice_and_hash(
                            &pack,
                            *patch_offset,
                            *patch_length,
                            out_f,
                            ctl,
                            &mut scratch.io_buf,
                        )
                    }
                })();

                match copy_res {
                    Ok(got_md5)
                        if asset.target_md5.is_empty()
                            || got_md5.eq_ignore_ascii_case(&asset.target_md5) =>
                    {
                        if cross_originals.contains(&asset.dest_key) {
                            deferred_commits
                                .lock()
                                .unwrap_or_else(|p| p.into_inner())
                                .push((tmp, asset.dest.clone()));
                        } else {
                            commit_staged(&tmp, &asset.dest)?;
                        }
                        patched_count.fetch_add(1, Ordering::Relaxed);
                        ctl.file_done();
                        Ok(())
                    }
                    Err(e) if e == CANCELLED || ctl.is_cancelled() => {
                        remove_file_if_exists(&tmp);
                        Err(CANCELLED.to_string())
                    }
                    Ok(_) | Err(_) => {
                        // Corrupt ldiff slice or verification failure: fall back cleanly to DownloadOver.
                        remove_file_if_exists(&tmp);
                        push_fallback(asset)?;
                        ctl.file_done();
                        Ok(())
                    }
                }
            }
            PatchAction::Patch {
                pack_path,
                patch_offset,
                patch_length,
                orig_path,
                orig_key: _,
                orig_size,
                orig_md5,
            } => {
                // Verify original file exists with exact size & MD5 before running HDiffPatch.
                let orig_ok = file_matches(
                    orig_path,
                    *orig_size,
                    orig_md5,
                    ctl,
                    &mut scratch.io_buf,
                )?;
                if !orig_ok {
                    push_fallback(asset)?;
                    ctl.file_done();
                    return Ok(());
                }

                let tmp = staging_path(&asset.dest);
                active_tmps
                    .lock()
                    .unwrap_or_else(|p| p.into_inner())
                    .push(tmp.clone());

                let patch_res: Result<String, String> = (|| {
                    let pack = scratch.packs.get(pack_path)?;
                    let orig_f = File::open(orig_path)
                        .map_err(|e| format!("open {}: {e}", orig_path.display()))?;
                    let out_f = create_staging_file(&tmp)?;
                    let res = hpatch::apply_patch_slice(
                        &pack,
                        *patch_offset,
                        *patch_length,
                        Some(&orig_f),
                        out_f,
                        ctl,
                        |n| ctl.add_work(n),
                    )?;
                    if res.bytes_written != asset.target_size {
                        return Err(format!(
                            "HDiff size mismatch: {} != {}",
                            res.bytes_written, asset.target_size
                        ));
                    }
                    Ok(res.md5_hex)
                })();

                match patch_res {
                    Ok(got_md5)
                        if asset.target_md5.is_empty()
                            || got_md5.eq_ignore_ascii_case(&asset.target_md5) =>
                    {
                        if cross_originals.contains(&asset.dest_key) {
                            deferred_commits
                                .lock()
                                .unwrap_or_else(|p| p.into_inner())
                                .push((tmp, asset.dest.clone()));
                        } else {
                            commit_staged(&tmp, &asset.dest)?;
                        }
                        patched_count.fetch_add(1, Ordering::Relaxed);
                        ctl.file_done();
                        Ok(())
                    }
                    Err(e) if e == CANCELLED || ctl.is_cancelled() => {
                        remove_file_if_exists(&tmp);
                        Err(CANCELLED.to_string())
                    }
                    Ok(_) | Err(_) => {
                        // Patch failure: fall back gracefully to DownloadOver for this asset.
                        remove_file_if_exists(&tmp);
                        push_fallback(asset)?;
                        ctl.file_done();
                        Ok(())
                    }
                }
            }
        }
    });

    if let Err(e) = res {
        for tmp in active_tmps.into_inner().unwrap_or_else(|p| p.into_inner()) {
            remove_file_if_exists(&tmp);
        }
        if e == CANCELLED || ctl.is_cancelled() {
            return Err(CANCELLED.to_string());
        }
        return Err(e);
    }

    for (tmp, dest) in deferred_commits.into_inner().unwrap_or_else(|p| p.into_inner()) {
        commit_staged(&tmp, &dest)?;
    }

    let mut fallbacks = fallback_tasks.into_inner().unwrap_or_else(|p| p.into_inner());
    fallbacks.sort_by(|a, b| a.rel.cmp(&b.rel));
    Ok((patched_count.load(Ordering::Relaxed), fallbacks))
}

/* ===========================
   TOP-LEVEL ENTRY POINTS
=========================== */

/// Try updating `installed -> main.tag` using HoYoPlay's `getPatchBuild` (`ldiff` + HDiffPatch)
/// two-phase pipeline.
///
/// Returns:
/// - `Ok(Some(summary))` when the patch pipeline ran to completion.
/// - `Ok(None)` when `installed` is not in `main.diff_tags` or `getPatchBuild` is unavailable
///   (caller falls back cleanly to the `getBuild` chunk path).
/// - `Err(msg)` on cancellation or fatal I/O / transfer errors.
#[allow(clippy::too_many_arguments)]
pub fn try_run_patch_update(
    ctl: &JobCtl,
    def: &SophonGameDef,
    region: Region,
    root: &Path,
    ini_path: &Path,
    main: &BranchInfo,
    installed: &str,
    langs: &[String],
) -> Result<Option<String>, String> {
    if !main.diff_tags.iter().any(|t| t == installed) {
        return Ok(None);
    }

    ctl.set_stage("checking", format!("Checking {} differential patches…", main.tag));
    let patch_build = match fetch_patch_build(region, main) {
        Ok(b) if !b.manifests.is_empty() => b,
        Ok(_) | Err(_) => return Ok(None),
    };

    ctl.set_stage("checking", format!("Fetching {} build manifests…", main.tag));
    let new_build = fetch_build(region, main, None)?;
    if !patch_build_matches(&patch_build, &new_build) {
        return Ok(None);
    }
    let new_loaded = load_manifests(ctl, &new_build, langs)?;
    let old_loaded = match fetch_build(region, main, Some(installed))
        .and_then(|b| load_manifests(ctl, &b, langs))
    {
        Ok(v) => Some(v),
        Err(e) if e == CANCELLED => return Err(e),
        Err(_) => None,
    };

    let mut fields = select_fields(&new_loaded, &main.categories, root, langs);
    if let Some(old) = old_loaded.as_ref() {
        fields.extend(select_fields(old, &main.categories, root, langs));
    }
    let new_sel: Vec<&LoadedManifest> = new_loaded
        .iter()
        .filter(|m| fields.contains(&m.meta.matching_field))
        .collect();
    let old_sel: Option<Vec<&LoadedManifest>> = old_loaded
        .as_ref()
        .map(|o| o.iter().filter(|m| fields.contains(&m.meta.matching_field)).collect());

    ctl.set_stage("checking", format!("Fetching {} patch manifests…", main.tag));
    let patch_loaded = load_patch_manifests(ctl, &patch_build, &fields)?;
    if patch_loaded.is_empty() {
        return Ok(None);
    }

    ctl.set_stage("checking", "Planning differential patch update…");
    let plan = build_patch_plan(root, &new_sel, old_sel.as_deref(), &patch_loaded, installed)?;

    let handle_cancel = |e: String| -> String {
        if e == CANCELLED || ctl.is_cancelled() {
            cleanup_ldiff_on_cancel(root, &main.tag);
            return CANCELLED.to_string();
        }
        e
    };

    // Phase 1: Pure Download of deduplicated ldiff packs (with inline MD5 verification).
    if !plan.packs.is_empty() {
        let total_ldiff: u64 = plan.packs.iter().map(|p| p.size).sum();
        ctl.set_stage(
            "downloading",
            format!(
                "Downloading {} patch pack(s) ({}) for {}…",
                plan.packs.len(),
                format_bytes(total_ldiff),
                main.tag
            ),
        );
        download_ldiff_packs(ctl, &plan.packs, true).map_err(&handle_cancel)?;
    }

    // Phase 2: Parallel local HDiffPatch / CopyOver apply.
    ctl.set_stage(
        "installing",
        format!("Applying patches to {} file(s) for {}…", plan.assets.len(), main.tag),
    );
    let (patched_local, fallbacks) =
        apply_patch_assets(ctl, root, &new_sel, old_sel.as_deref(), &plan.assets)
            .map_err(&handle_cancel)?;

    // Fallback DownloadOver for any assets missing patch entries or corrupted originals.
    let mut downloaded_over = 0usize;
    if !fallbacks.is_empty() {
        let cache_dir = root.join(".halcyon_predownload").join("chunks");
        let cache_dir_opt = cache_dir.is_dir().then_some(cache_dir.as_path());
        ctl.set_stage(
            "downloading",
            format!(
                "Downloading {} remaining file(s) for {}…",
                fallbacks.len(),
                main.tag
            ),
        );
        downloaded_over = apply_tasks(ctl, &fallbacks, cache_dir_opt).map_err(&handle_cancel)?;
    }

    if ctl.is_cancelled() {
        cleanup_ldiff_on_cancel(root, &main.tag);
        return Err(CANCELLED.to_string());
    }

    // Remove obsolete files listed in `unused_assets` for `installed`.
    if plan.allow_remove_old_files && !plan.removals.is_empty() {
        ctl.set_stage("installing", "Removing obsolete files…");
        for path in &plan.removals {
            if let Ok(meta) = fs::metadata(path) {
                let mut perms = meta.permissions();
                if perms.readonly() {
                    #[allow(clippy::permissions_set_readonly_false)]
                    perms.set_readonly(false);
                    let _ = fs::set_permissions(path, perms);
                }
            }
            let _ = fs::remove_file(path);
        }
    }

    ctl.set_stage("installing", "Writing config.ini…");
    update_ini_key(ini_path, "game_version", &main.tag)?;

    // Clean up `.halcyon_ldiff/` and consumed `.halcyon_predownload/` unless a newer
    // pre-download than `main.tag` is staged on disk.
    cleanup_consumed_caches(root, &main.tag);

    Ok(Some(format!(
        "{} is now {} — {} file(s) patched, {} downloaded",
        def.game_id,
        main.tag,
        patched_local + downloaded_over,
        format_bytes(ctl.downloaded())
    )))
}

/// Try pre-downloading `installed -> pre.tag` using HoYoPlay's `getPatchBuild` `ldiff` packs.
///
/// Returns `Ok(None)` when `installed` is not in `pre.diff_tags` or `getPatchBuild` is
/// unavailable (caller falls back to chunk pre-download).
pub fn try_run_patch_predownload(
    ctl: &JobCtl,
    region: Region,
    root: &Path,
    main: &BranchInfo,
    pre: &BranchInfo,
    installed: &str,
    langs: &[String],
) -> Result<Option<String>, String> {
    if !pre.diff_tags.iter().any(|t| t == installed) {
        return Ok(None);
    }

    ctl.set_stage("checking", format!("Checking pre-download {} patches…", pre.tag));
    let patch_build = match fetch_patch_build(region, pre) {
        Ok(b) if !b.manifests.is_empty() => b,
        Ok(_) | Err(_) => return Ok(None),
    };

    ctl.set_stage("checking", format!("Fetching pre-download {} manifests…", pre.tag));
    let new_build = fetch_build(region, pre, None)?;
    if !patch_build_matches(&patch_build, &new_build) {
        return Ok(None);
    }
    let new_loaded = load_manifests(ctl, &new_build, langs)?;
    let old_build = if installed == main.tag {
        fetch_build(region, main, None)?
    } else {
        fetch_build(region, main, Some(installed))?
    };
    let old_loaded = load_manifests(ctl, &old_build, langs)?;

    let mut fields = select_fields(&old_loaded, &main.categories, root, langs);
    fields.extend(select_fields(&new_loaded, &pre.categories, root, langs));

    let new_sel: Vec<&LoadedManifest> = new_loaded
        .iter()
        .filter(|m| fields.contains(&m.meta.matching_field))
        .collect();
    let old_sel: Vec<&LoadedManifest> = old_loaded
        .iter()
        .filter(|m| fields.contains(&m.meta.matching_field))
        .collect();

    let patch_loaded = load_patch_manifests(ctl, &patch_build, &fields)?;
    if patch_loaded.is_empty() {
        return Ok(None);
    }

    let plan = build_patch_plan(root, &new_sel, Some(&old_sel), &patch_loaded, installed)?;
    if plan.packs.is_empty() {
        return Ok(None);
    }

    let predl_root = root.join(".halcyon_predownload");
    fs::create_dir_all(&predl_root)
        .map_err(|e| format!("create {}: {e}", predl_root.display()))?;
    let marker = predownload_marker(root);
    let _ = crate::http_client::atomic_write(
        &marker,
        serde_json::json!({ "tag": pre.tag, "complete": false, "kind": "ldiff" })
            .to_string()
            .as_bytes(),
    );

    let total_ldiff: u64 = plan.packs.iter().map(|p| p.size).sum();
    ctl.set_stage(
        "downloading",
        format!(
            "Pre-downloading {} patch pack(s) ({}) for {}…",
            plan.packs.len(),
            format_bytes(total_ldiff),
            pre.tag
        ),
    );
    if let Err(e) = download_ldiff_packs(ctl, &plan.packs, true) {
        if e == CANCELLED || ctl.is_cancelled() {
            remove_dir_all_if_exists(&ldiff_dir(root));
            remove_dir_all_if_exists(&predl_root);
            return Err(CANCELLED.to_string());
        }
        return Err(e);
    }
    if ctl.is_cancelled() {
        remove_dir_all_if_exists(&ldiff_dir(root));
        remove_dir_all_if_exists(&predl_root);
        return Err(CANCELLED.to_string());
    }

    crate::http_client::atomic_write(
        &marker,
        serde_json::json!({ "tag": pre.tag, "complete": true, "kind": "ldiff" })
            .to_string()
            .as_bytes(),
    )?;

    Ok(Some(format!(
        "Pre-download of {} complete ({} patch pack(s), {} downloaded)",
        pre.tag,
        plan.packs.len(),
        format_bytes(ctl.downloaded())
    )))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::game_updater::sophon::{
        BranchCategory, BuildManifest, SophonChunk, SophonManifestProto,
    };
    use crate::game_updater::test_http::RangeServer;

    fn pack_uint(out: &mut Vec<u8>, val: u64, tag: u8, tag_bits: u8) {
        let shift = 7 - tag_bits;
        let max_first = (1u64 << shift) - 1;
        let tag_shifted = if tag_bits == 0 { 0 } else { tag << (8 - tag_bits) };
        if val <= max_first {
            out.push(tag_shifted | (val as u8));
            return;
        }
        let mut parts = Vec::new();
        let mut rem = val;
        while rem > max_first {
            parts.push((rem & 0x7F) as u8);
            rem >>= 7;
        }
        out.push(tag_shifted | (1u8 << shift) | (rem as u8));
        for (idx, &p) in parts.iter().rev().enumerate() {
            let cont = if idx + 1 < parts.len() { 0x80 } else { 0 };
            out.push(cont | p);
        }
    }

    /// Build a minimal valid zstd-compressed `HDIFF13` diff (replacing whole file or modifying bytes).
    fn make_hdiff13_zstd(old: &[u8], new_data: &[u8]) -> Vec<u8> {
        let mut rle_ctrl = Vec::new();
        if !new_data.is_empty() {
            pack_uint(&mut rle_ctrl, (new_data.len() as u64) - 1, 0, 2);
        }
        let c_rle = zstd::stream::encode_all(&rle_ctrl[..], 3).unwrap();
        let c_diff = zstd::stream::encode_all(new_data, 3).unwrap();
        let mut out = Vec::new();
        out.extend_from_slice(b"HDIFF13&zstd\0");
        for v in [
            new_data.len() as u64,
            old.len() as u64,
            0, // cover_count
            0,
            0,
            rle_ctrl.len() as u64,
            c_rle.len() as u64,
            0,
            0,
            new_data.len() as u64,
            c_diff.len() as u64,
        ] {
            pack_uint(&mut out, v, 0, 0);
        }
        out.extend_from_slice(&c_rle);
        out.extend_from_slice(&c_diff);
        out
    }

    #[test]
    fn patch_proto_roundtrip_and_stats_estimation() {
        let proto = SophonPatchProto {
            patch_assets: vec![SophonPatchAssetProperty {
                asset_name: "Game_Data/a.blk".into(),
                asset_size: 1024,
                asset_hash_md5: "deadbeef".into(),
                asset_infos: vec![SophonPatchAssetInfo {
                    version_tag: "7.2.0".into(),
                    chunk: Some(SophonPatchAssetChunk {
                        patch_name: "pack_01".into(),
                        version_tag: "7.2.0".into(),
                        build_id: "b1".into(),
                        patch_size: 500,
                        patch_md5: "cafebabe".into(),
                        patch_offset: 10,
                        patch_length: 200,
                        original_file_name: "Game_Data/a.blk".into(),
                        original_file_length: 900,
                        original_file_md5: "11223344".into(),
                    }),
                }],
            }],
            unused_assets: vec![SophonUnusedAssetProperty {
                version_tag: "7.2.0".into(),
                asset_infos: vec![SophonUnusedAssetInfo {
                    assets: vec![SophonUnusedAssetFile {
                        file_name: "Game_Data/old.blk".into(),
                        file_size: 42,
                        file_md5: "0000".into(),
                    }],
                }],
            }],
        };
        let encoded = proto.encode_to_vec();
        let zst = zstd::stream::encode_all(&encoded[..], 3).unwrap();
        let decoded = decode_patch_manifest(&zst, true, &md5_hex(&encoded)).unwrap();
        assert_eq!(decoded, proto);

        let json = r#"{
            "retcode": 0,
            "message": "OK",
            "data": {
                "build_id": "BtRW",
                "tag": "7.3.0",
                "manifests": [
                    {
                        "category_id": "10016",
                        "matching_field": "game",
                        "manifest": { "id": "m1", "checksum": "", "compressed_size": "10", "uncompressed_size": "20" },
                        "diff_download": { "compression": 0, "url_prefix": "https://cdn/d1" },
                        "manifest_download": { "compression": 1, "url_prefix": "https://cdn/m" },
                        "stats": {
                            "7.2.0": { "compressed_size": "10500", "uncompressed_size": "10500", "file_count": "10", "chunk_count": "2" }
                        }
                    },
                    {
                        "category_id": "10020",
                        "matching_field": "ja-jp",
                        "manifest": { "id": "m2", "checksum": "", "compressed_size": "10", "uncompressed_size": "20" },
                        "diff_download": { "compression": 0, "url_prefix": "https://cdn/d2" },
                        "manifest_download": { "compression": 1, "url_prefix": "https://cdn/m" },
                        "stats": {
                            "7.2.0": { "compressed_size": "600", "uncompressed_size": "600", "file_count": "2", "chunk_count": "1" }
                        }
                    },
                    {
                        "category_id": "10021",
                        "matching_field": "ko-kr",
                        "manifest": { "id": "m3", "checksum": "", "compressed_size": "10", "uncompressed_size": "20" },
                        "diff_download": { "compression": 0, "url_prefix": "https://cdn/d3" },
                        "manifest_download": { "compression": 1, "url_prefix": "https://cdn/m" },
                        "stats": {
                            "7.2.0": { "compressed_size": "99999", "uncompressed_size": "99999", "file_count": "2", "chunk_count": "1" }
                        }
                    }
                ]
            }
        }"#;
        let pb = parse_patch_build(json).unwrap();
        let branch = BranchInfo {
            package_id: "p".into(),
            branch: "main".into(),
            password: "pw".into(),
            tag: "7.3.0".into(),
            diff_tags: vec!["7.2.0".into()],
            categories: vec![BranchCategory {
                category_id: "10016".into(),
                matching_field: "game".into(),
                kind: "CATEGORY_TYPE_RESOURCE".into(),
                scenarios: vec!["CATEGORY_SCENARIO_BASE".into()],
            }],
        };
        let (dl, unp) = sum_patch_stats(&pb, &branch, "7.2.0", &["ja-jp".into()]);
        assert_eq!(dl, 11_100);
        assert_eq!(unp, 11_100);
    }

    #[test]
    fn two_phase_patch_pipeline_handles_copyover_hdiff_patch_fallback_and_remove() {
        let dir = std::env::temp_dir().join(format!("halcyon_sophon_patch_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        // Prepare files:
        // 1. unchanged.bin: identical between 7.2.0 and 7.3.0 (must be skipped!)
        // 2. patched.bin: old -> new via HDIFF13&zstd
        // 3. copy_raw.bin: CopyOver raw bytes inside ldiff pack
        // 4. copy_hdiff.bin: CopyOver HDIFF13&zstd against 0-byte original (HSR/ZZZ pattern)
        // 5. corrupt_orig.bin: original on disk is damaged -> must fall back to DownloadOver!
        // 6. obsolete.bin: in unused_assets for 7.2.0, NOT in new manifest -> must be removed!
        let unchanged = b"unchanged-content-12345".to_vec();
        let old_patched = b"old-patched-content-000".to_vec();
        let new_patched = b"new-patched-content-730-updated!".to_vec();
        let copy_raw = b"raw-copyover-payload-bytes".to_vec();
        let copy_hdiff_target = b"hdiff-copyover-empty-orig-payload-730".to_vec();
        let corrupt_target = b"recovered-via-downloadover-chunk".to_vec();
        let corrupt_chunk_zst = zstd::stream::encode_all(&corrupt_target[..], 3).unwrap();

        fs::write(dir.join("unchanged.bin"), &unchanged).unwrap();
        fs::write(dir.join("patched.bin"), &old_patched).unwrap();
        fs::write(dir.join("corrupt_orig.bin"), b"corrupted-local-bytes").unwrap();
        fs::write(dir.join("obsolete.bin"), b"delete-me").unwrap();

        // Pack all 3 slices into ONE deduplicated ldiff blob!
        let hdiff_patched = make_hdiff13_zstd(&old_patched, &new_patched);
        let hdiff_copyover = make_hdiff13_zstd(&[], &copy_hdiff_target);
        let mut ldiff_blob = Vec::new();
        let off_patched = ldiff_blob.len() as i64;
        ldiff_blob.extend_from_slice(&hdiff_patched);
        let off_raw = ldiff_blob.len() as i64;
        ldiff_blob.extend_from_slice(&copy_raw);
        let off_hdiff_copy = ldiff_blob.len() as i64;
        ldiff_blob.extend_from_slice(&hdiff_copyover);
        let ldiff_md5 = md5_hex(&ldiff_blob);
        let ldiff_size = ldiff_blob.len() as i64;

        let ldiff_srv = RangeServer::start(ldiff_blob.clone());
        let chunk_srv = RangeServer::start(corrupt_chunk_zst.clone());

        let old_loaded = LoadedManifest {
            meta: BuildManifest {
                category_id: "1".into(),
                matching_field: "game".into(),
                manifest: ManifestRef { id: "old".into(), checksum: String::new(), compressed_size: 0, uncompressed_size: 0 },
                chunk_download: DownloadInfo { encryption: 0, compression: 1, url_prefix: chunk_srv.base_url.clone(), url_suffix: String::new() },
                manifest_download: DownloadInfo { encryption: 0, compression: 1, url_prefix: String::new(), url_suffix: String::new() },
                stats: None,
            },
            proto: SophonManifestProto {
                assets: vec![SophonAsset {
                    name: "unchanged.bin".into(),
                    chunks: vec![],
                    size: unchanged.len() as i64,
                    md5: md5_hex(&unchanged),
                }],
            },
        };

        let new_loaded = LoadedManifest {
            meta: BuildManifest {
                category_id: "1".into(),
                matching_field: "game".into(),
                manifest: ManifestRef { id: "new".into(), checksum: String::new(), compressed_size: 0, uncompressed_size: 0 },
                chunk_download: DownloadInfo { encryption: 0, compression: 1, url_prefix: chunk_srv.base_url.clone(), url_suffix: String::new() },
                manifest_download: DownloadInfo { encryption: 0, compression: 1, url_prefix: String::new(), url_suffix: String::new() },
                stats: None,
            },
            proto: SophonManifestProto {
                assets: vec![
                    SophonAsset { name: "unchanged.bin".into(), chunks: vec![], size: unchanged.len() as i64, md5: md5_hex(&unchanged) },
                    SophonAsset { name: "patched.bin".into(), chunks: vec![], size: new_patched.len() as i64, md5: md5_hex(&new_patched) },
                    SophonAsset { name: "copy_raw.bin".into(), chunks: vec![], size: copy_raw.len() as i64, md5: md5_hex(&copy_raw) },
                    SophonAsset { name: "copy_hdiff.bin".into(), chunks: vec![], size: copy_hdiff_target.len() as i64, md5: md5_hex(&copy_hdiff_target) },
                    SophonAsset {
                        name: "corrupt_orig.bin".into(),
                        chunks: vec![SophonChunk {
                            name: "c_corrupt".into(),
                            decompressed_md5: md5_hex(&corrupt_target),
                            offset: 0,
                            compressed_size: corrupt_chunk_zst.len() as i64,
                            decompressed_size: corrupt_target.len() as i64,
                            unverified_hash64: 0,
                            compressed_md5: md5_hex(&corrupt_chunk_zst),
                        }],
                        size: corrupt_target.len() as i64,
                        md5: md5_hex(&corrupt_target),
                    },
                ],
            },
        };

        let patch_loaded = LoadedPatchManifest {
            meta: PatchBuildManifest {
                category_id: "1".into(),
                category_name: "game".into(),
                matching_field: "game".into(),
                manifest: ManifestRef { id: "pm".into(), checksum: String::new(), compressed_size: 0, uncompressed_size: 0 },
                diff_download: DownloadInfo { encryption: 0, compression: 1, url_prefix: ldiff_srv.base_url.clone(), url_suffix: String::new() },
                manifest_download: DownloadInfo { encryption: 0, compression: 1, url_prefix: String::new(), url_suffix: String::new() },
                stats: HashMap::new(),
            },
            proto: SophonPatchProto {
                patch_assets: vec![
                    SophonPatchAssetProperty {
                        asset_name: "patched.bin".into(),
                        asset_size: new_patched.len() as i64,
                        asset_hash_md5: md5_hex(&new_patched),
                        asset_infos: vec![SophonPatchAssetInfo {
                            version_tag: "7.2.0".into(),
                            chunk: Some(SophonPatchAssetChunk {
                                patch_name: "pack_a.ldiff".into(),
                                version_tag: "7.2.0".into(),
                                build_id: "b".into(),
                                patch_size: ldiff_size,
                                patch_md5: ldiff_md5.clone(),
                                patch_offset: off_patched,
                                patch_length: hdiff_patched.len() as i64,
                                original_file_name: "patched.bin".into(),
                                original_file_length: old_patched.len() as i64,
                                original_file_md5: md5_hex(&old_patched),
                            }),
                        }],
                    },
                    SophonPatchAssetProperty {
                        asset_name: "copy_raw.bin".into(),
                        asset_size: copy_raw.len() as i64,
                        asset_hash_md5: md5_hex(&copy_raw),
                        asset_infos: vec![SophonPatchAssetInfo {
                            version_tag: "7.2.0".into(),
                            chunk: Some(SophonPatchAssetChunk {
                                patch_name: "pack_a.ldiff".into(),
                                version_tag: "7.2.0".into(),
                                build_id: "b".into(),
                                patch_size: ldiff_size,
                                patch_md5: ldiff_md5.clone(),
                                patch_offset: off_raw,
                                patch_length: copy_raw.len() as i64,
                                original_file_name: String::new(),
                                original_file_length: 0,
                                original_file_md5: String::new(),
                            }),
                        }],
                    },
                    SophonPatchAssetProperty {
                        asset_name: "copy_hdiff.bin".into(),
                        asset_size: copy_hdiff_target.len() as i64,
                        asset_hash_md5: md5_hex(&copy_hdiff_target),
                        asset_infos: vec![SophonPatchAssetInfo {
                            version_tag: "7.2.0".into(),
                            chunk: Some(SophonPatchAssetChunk {
                                patch_name: "pack_a.ldiff".into(),
                                version_tag: "7.2.0".into(),
                                build_id: "b".into(),
                                patch_size: ldiff_size,
                                patch_md5: ldiff_md5.clone(),
                                patch_offset: off_hdiff_copy,
                                patch_length: hdiff_copyover.len() as i64,
                                original_file_name: String::new(),
                                original_file_length: 0,
                                original_file_md5: String::new(),
                            }),
                        }],
                    },
                    SophonPatchAssetProperty {
                        asset_name: "corrupt_orig.bin".into(),
                        asset_size: corrupt_target.len() as i64,
                        asset_hash_md5: md5_hex(&corrupt_target),
                        asset_infos: vec![SophonPatchAssetInfo {
                            version_tag: "7.2.0".into(),
                            chunk: Some(SophonPatchAssetChunk {
                                patch_name: "pack_a.ldiff".into(),
                                version_tag: "7.2.0".into(),
                                build_id: "b".into(),
                                patch_size: ldiff_size,
                                patch_md5: ldiff_md5,
                                patch_offset: off_patched,
                                patch_length: hdiff_patched.len() as i64,
                                original_file_name: "corrupt_orig.bin".into(),
                                original_file_length: 999,
                                original_file_md5: "00000000000000000000000000000000".into(),
                            }),
                        }],
                    },
                ],
                unused_assets: vec![SophonUnusedAssetProperty {
                    version_tag: "7.2.0".into(),
                    asset_infos: vec![SophonUnusedAssetInfo {
                        assets: vec![
                            SophonUnusedAssetFile { file_name: "obsolete.bin".into(), file_size: 9, file_md5: String::new() },
                            // Safety: even if listed here, a file still in new_loaded must NEVER be removed!
                            SophonUnusedAssetFile { file_name: "unchanged.bin".into(), file_size: 23, file_md5: String::new() },
                        ],
                    }],
                }],
            },
        };

        let new_sel = [&new_loaded];
        let old_sel = [&old_loaded];
        let plan = build_patch_plan(&dir, &new_sel, Some(&old_sel), &[patch_loaded], "7.2.0").unwrap();
        // 4 changed assets (unchanged.bin skipped!) sharing 1 deduplicated ldiff pack.
        assert_eq!(plan.packs.len(), 1);
        assert_eq!(plan.assets.len(), 4);
        assert_eq!(plan.removals, vec![dir.join("obsolete.bin")]);

        let ctl = JobCtl::standalone("GenshinImpact", "update", 4);
        // Phase 1: Pure download (1 HTTP request for the deduplicated ldiff pack).
        download_ldiff_packs(&ctl, &plan.packs, true).unwrap();
        assert_eq!(ldiff_srv.requested_offsets().len(), 1);
        assert_eq!(ctl.downloaded(), ldiff_blob.len() as u64);

        // Phase 1 re-run (predownload consumption): 0 extra network requests!
        download_ldiff_packs(&ctl, &plan.packs, true).unwrap();
        assert_eq!(ldiff_srv.requested_offsets().len(), 1);

        // Phase 2: Parallel apply + DownloadOver fallback for corrupt_orig.bin.
        let (patched, fallbacks) =
            apply_patch_assets(&ctl, &dir, &new_sel, Some(&old_sel), &plan.assets).unwrap();
        assert_eq!(patched, 3);
        assert_eq!(fallbacks.len(), 1);
        assert_eq!(fallbacks[0].rel, "corrupt_orig.bin");

        let recovered = apply_tasks(&ctl, &fallbacks, None).unwrap();
        assert_eq!(recovered, 1);

        // Verify all target files on disk.
        assert_eq!(fs::read(dir.join("unchanged.bin")).unwrap(), unchanged);
        assert_eq!(fs::read(dir.join("patched.bin")).unwrap(), new_patched);
        assert_eq!(fs::read(dir.join("copy_raw.bin")).unwrap(), copy_raw);
        assert_eq!(fs::read(dir.join("copy_hdiff.bin")).unwrap(), copy_hdiff_target);
        assert_eq!(fs::read(dir.join("corrupt_orig.bin")).unwrap(), corrupt_target);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn canonical_paths_prevent_false_removal_and_defer_cross_original_on_case_mismatch() {
        let dir = std::env::temp_dir().join(format!("halcyon_patch_canon_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("a")).unwrap();
        fs::create_dir_all(dir.join("old")).unwrap();

        let orig_b = b"ORIGINAL_B_CONTENT_1234567890".to_vec();
        let new_b = b"UPDATED_B_CONTENT_NEW_VERSION!".to_vec();
        let new_c = b"DERIVED_C_FROM_ORIGINAL_B_DATA!!".to_vec();
        fs::write(dir.join("a").join("B.blk"), &orig_b).unwrap();
        fs::write(dir.join("old").join("gone.blk"), b"bye").unwrap();

        let hdiff_b = make_hdiff13_zstd(&orig_b, &new_b);
        let hdiff_c = make_hdiff13_zstd(&orig_b, &new_c);
        let mut ldiff_blob = Vec::new();
        let off_b = ldiff_blob.len() as i64;
        ldiff_blob.extend_from_slice(&hdiff_b);
        let off_c = ldiff_blob.len() as i64;
        ldiff_blob.extend_from_slice(&hdiff_c);
        let ldiff_md5 = md5_hex(&ldiff_blob);
        let ldiff_size = ldiff_blob.len() as i64;

        let ldiff_srv = RangeServer::start(ldiff_blob);

        let new_loaded = LoadedManifest {
            meta: BuildManifest {
                category_id: "1".into(),
                matching_field: "game".into(),
                manifest: ManifestRef { id: "new".into(), checksum: String::new(), compressed_size: 0, uncompressed_size: 0 },
                chunk_download: DownloadInfo { encryption: 0, compression: 1, url_prefix: String::new(), url_suffix: String::new() },
                manifest_download: DownloadInfo { encryption: 0, compression: 1, url_prefix: String::new(), url_suffix: String::new() },
                stats: None,
            },
            proto: SophonManifestProto {
                assets: vec![
                    SophonAsset { name: "a/B.blk".into(), chunks: vec![], size: new_b.len() as i64, md5: md5_hex(&new_b) },
                    SophonAsset { name: "c.blk".into(), chunks: vec![], size: new_c.len() as i64, md5: md5_hex(&new_c) },
                ],
            },
        };

        let patch_loaded = LoadedPatchManifest {
            meta: PatchBuildManifest {
                category_id: "1".into(),
                category_name: "game".into(),
                matching_field: "game".into(),
                manifest: ManifestRef { id: "pm".into(), checksum: String::new(), compressed_size: 0, uncompressed_size: 0 },
                diff_download: DownloadInfo { encryption: 0, compression: 1, url_prefix: ldiff_srv.base_url.clone(), url_suffix: String::new() },
                manifest_download: DownloadInfo { encryption: 0, compression: 1, url_prefix: String::new(), url_suffix: String::new() },
                stats: HashMap::new(),
            },
            proto: SophonPatchProto {
                patch_assets: vec![
                    // Backslash + lowercase asset_name + uppercase pack name
                    SophonPatchAssetProperty {
                        asset_name: r"a\b.blk".into(),
                        asset_size: new_b.len() as i64,
                        asset_hash_md5: md5_hex(&new_b),
                        asset_infos: vec![SophonPatchAssetInfo {
                            version_tag: "7.2.0".into(),
                            chunk: Some(SophonPatchAssetChunk {
                                patch_name: "Pack_A.ldiff".into(),
                                version_tag: "7.2.0".into(),
                                build_id: "b".into(),
                                patch_size: ldiff_size,
                                patch_md5: ldiff_md5.clone(),
                                patch_offset: off_b,
                                patch_length: hdiff_b.len() as i64,
                                original_file_name: r"a\b.blk".into(),
                                original_file_length: orig_b.len() as i64,
                                original_file_md5: md5_hex(&orig_b),
                            }),
                        }],
                    },
                    // Cross-original referencing `a\b.blk` (case & separator mismatch with `a/B.blk`)
                    // plus lowercase pack name `pack_a.ldiff` (must deduplicate with `Pack_A.ldiff`).
                    SophonPatchAssetProperty {
                        asset_name: "C.BLK".into(),
                        asset_size: new_c.len() as i64,
                        asset_hash_md5: md5_hex(&new_c),
                        asset_infos: vec![SophonPatchAssetInfo {
                            version_tag: "7.2.0".into(),
                            chunk: Some(SophonPatchAssetChunk {
                                patch_name: "pack_a.ldiff".into(),
                                version_tag: "7.2.0".into(),
                                build_id: "b".into(),
                                patch_size: ldiff_size,
                                patch_md5: ldiff_md5,
                                patch_offset: off_c,
                                patch_length: hdiff_c.len() as i64,
                                original_file_name: r"a\b.blk".into(),
                                original_file_length: orig_b.len() as i64,
                                original_file_md5: md5_hex(&orig_b),
                            }),
                        }],
                    },
                ],
                unused_assets: vec![SophonUnusedAssetProperty {
                    version_tag: "7.2.0".into(),
                    asset_infos: vec![SophonUnusedAssetInfo {
                        assets: vec![
                            // Must NOT remove live `a/B.blk` despite backslash & case mismatch!
                            SophonUnusedAssetFile { file_name: r"a\b.blk".into(), file_size: 1, file_md5: String::new() },
                            // Duplicate removals under different case/sep must deduplicate.
                            SophonUnusedAssetFile { file_name: r"old\gone.blk".into(), file_size: 3, file_md5: String::new() },
                            SophonUnusedAssetFile { file_name: "OLD/GONE.BLK".into(), file_size: 3, file_md5: String::new() },
                        ],
                    }],
                }],
            },
        };

        let new_sel = [&new_loaded];
        let plan = build_patch_plan(&dir, &new_sel, None, &[patch_loaded], "7.2.0").unwrap();
        assert_eq!(plan.packs.len(), 1, "Pack_A.ldiff and pack_a.ldiff must deduplicate");
        assert_eq!(plan.removals, vec![dir.join("old").join("gone.blk")], "a\\b.blk must not falsely remove a/B.blk");

        let ctl = JobCtl::standalone("GenshinImpact", "update", 4);
        download_ldiff_packs(&ctl, &plan.packs, true).unwrap();
        let (patched, fallbacks) = apply_patch_assets(&ctl, &dir, &new_sel, None, &plan.assets).unwrap();
        assert_eq!(patched, 2);
        assert!(fallbacks.is_empty(), "cross-original commit must defer on case mismatch so c.blk reads original a/B.blk");
        assert_eq!(fs::read(dir.join("a").join("B.blk")).unwrap(), new_b);
        assert_eq!(fs::read(dir.join("c.blk")).unwrap(), new_c);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn download_ldiff_packs_recovers_corrupt_partial_prefix_without_double_counting() {
        let dir = std::env::temp_dir().join(format!("halcyon_ldiff_corrupt_prefix_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let body: Vec<u8> = (0..64_000u32).map(|i| (i.wrapping_mul(29) & 0xFF) as u8).collect();
        let srv = RangeServer::start(body.clone());
        let local_path = dir.join("pack_a.ldiff");
        // Seed a corrupt partial prefix (first 16 KiB corrupted) so resume produces a bad file.
        fs::write(&local_path, vec![0xEEu8; 16_000]).unwrap();

        let pack = LdiffPack {
            name: "pack_a.ldiff".into(),
            url: srv.base_url.clone(),
            size: body.len() as u64,
            md5: md5_hex(&body),
            local_path: local_path.clone(),
        };
        let ctl = JobCtl::standalone("StarRail", "update", 2);
        download_ldiff_packs(&ctl, &[pack], true).unwrap();

        assert_eq!(fs::read(&local_path).unwrap(), body);
        assert_eq!(
            srv.requested_offsets(),
            vec![Some(16_000), None],
            "first attempt resumes partial prefix, MD5 check catches corruption, retry re-downloads from 0"
        );
        assert_eq!(
            ctl.downloaded(),
            body.len() as u64,
            "corrupt resumed download bytes must be subtracted so ctl.downloaded() is not double-counted"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn build_alignment_encryption_empty_md5_and_ldiff_cleanup_guards() {
        use crate::game_updater::sophon::BuildData;

        // 1) build_id / tag alignment checks
        let pb = PatchBuildData { build_id: "100".into(), tag: "7.3.0".into(), manifests: vec![] };
        let nb_ok = BuildData { build_id: "100".into(), tag: "7.3.0".into(), manifests: vec![] };
        let nb_empty_id = BuildData { build_id: String::new(), tag: "7.3.0".into(), manifests: vec![] };
        let nb_bad_id = BuildData { build_id: "101".into(), tag: "7.3.0".into(), manifests: vec![] };
        let nb_bad_tag = BuildData { build_id: "100".into(), tag: "7.4.0".into(), manifests: vec![] };
        assert!(patch_build_matches(&pb, &nb_ok));
        assert!(patch_build_matches(&pb, &nb_empty_id));
        assert!(!patch_build_matches(&pb, &nb_bad_id));
        assert!(!patch_build_matches(&pb, &nb_bad_tag));

        // 2) diff_download.encryption != 0 falls back to DownloadOver, and empty target_md5 is not skipped
        let dir = std::env::temp_dir().join(format!("halcyon_patch_guards_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("nomd5.bin"), b"1234").unwrap();

        let old_loaded = LoadedManifest {
            meta: BuildManifest {
                category_id: "1".into(),
                matching_field: "game".into(),
                manifest: ManifestRef { id: "o".into(), checksum: String::new(), compressed_size: 0, uncompressed_size: 0 },
                chunk_download: DownloadInfo { encryption: 0, compression: 1, url_prefix: String::new(), url_suffix: String::new() },
                manifest_download: DownloadInfo { encryption: 0, compression: 1, url_prefix: String::new(), url_suffix: String::new() },
                stats: None,
            },
            proto: SophonManifestProto {
                assets: vec![SophonAsset { name: "nomd5.bin".into(), chunks: vec![], size: 4, md5: String::new() }],
            },
        };
        let new_loaded = LoadedManifest {
            meta: old_loaded.meta.clone(),
            proto: SophonManifestProto {
                assets: vec![SophonAsset { name: "nomd5.bin".into(), chunks: vec![], size: 4, md5: String::new() }],
            },
        };
        let enc_patch = LoadedPatchManifest {
            meta: PatchBuildManifest {
                category_id: "1".into(),
                category_name: "game".into(),
                matching_field: "game".into(),
                manifest: ManifestRef { id: "p".into(), checksum: String::new(), compressed_size: 0, uncompressed_size: 0 },
                diff_download: DownloadInfo { encryption: 1, compression: 1, url_prefix: "http://127.0.0.1:9".into(), url_suffix: String::new() },
                manifest_download: DownloadInfo { encryption: 0, compression: 1, url_prefix: String::new(), url_suffix: String::new() },
                stats: HashMap::new(),
            },
            proto: SophonPatchProto {
                patch_assets: vec![SophonPatchAssetProperty {
                    asset_name: "nomd5.bin".into(),
                    asset_size: 4,
                    asset_hash_md5: String::new(),
                    asset_infos: vec![SophonPatchAssetInfo {
                        version_tag: "7.2.0".into(),
                        chunk: Some(SophonPatchAssetChunk {
                            patch_name: "enc.ldiff".into(),
                            version_tag: "7.2.0".into(),
                            build_id: "b".into(),
                            patch_size: 100,
                            patch_md5: String::new(),
                            patch_offset: 0,
                            patch_length: 10,
                            original_file_name: String::new(),
                            original_file_length: 0,
                            original_file_md5: String::new(),
                        }),
                    }],
                }],
                unused_assets: vec![],
            },
        };
        let plan = build_patch_plan(&dir, &[&new_loaded], Some(&[&old_loaded]), &[enc_patch], "7.2.0").unwrap();
        assert_eq!(plan.assets.len(), 1, "empty target_md5 must never be skipped as unchanged");
        assert!(plan.packs.is_empty(), "encrypted diff_download must not schedule ldiff pack downloads");
        assert!(matches!(plan.assets[0].action, PatchAction::DownloadOver));

        // 3) cleanup_consumed_caches preserves newer predownload caches and removes consumed ones
        let ldiff = ldiff_dir(&dir);
        let predl = dir.join(".halcyon_predownload");
        fs::create_dir_all(&ldiff).unwrap();
        fs::create_dir_all(&predl).unwrap();
        fs::write(predownload_marker(&dir), r#"{"tag":"7.4.0","complete":true,"kind":"ldiff"}"#).unwrap();
        cleanup_consumed_caches(&dir, "7.3.0");
        assert!(ldiff.is_dir(), "newer predownload ldiff dir must be preserved");
        assert!(predl.is_dir(), "newer predownload marker dir must be preserved");

        // On cancel with complete ldiff predownload >= main.tag, preserve .halcyon_ldiff/
        cleanup_ldiff_on_cancel(&dir, "7.3.0");
        assert!(ldiff.is_dir());

        // Consumed cache (tag == 7.4.0) is removed
        cleanup_consumed_caches(&dir, "7.4.0");
        assert!(!ldiff.exists());
        assert!(!predl.exists());

        // On cancel with incomplete predownload, .halcyon_ldiff/ is removed
        fs::create_dir_all(&ldiff).unwrap();
        fs::create_dir_all(&predl).unwrap();
        fs::write(predownload_marker(&dir), r#"{"tag":"7.4.0","complete":false,"kind":"ldiff"}"#).unwrap();
        cleanup_ldiff_on_cancel(&dir, "7.4.0");
        assert!(!ldiff.exists());

        let _ = fs::remove_dir_all(&dir);
    }

    /// Live read-only check (network): fetch `getPatchBuild`, verify `estimate_patch_sizes`
    /// and decode a real `SophonPatchProto` manifest over HTTP/2 for GI, HSR, and ZZZ.
    #[test]
    #[ignore]
    fn live_patch_build_manifests_decode_for_gi_hsr_zzz() {
        use crate::game_updater::sophon::game_def;
        for game_id in ["GenshinImpact", "StarRail", "ZenlessZoneZero"] {
            let def = game_def(game_id).unwrap();
            let branches_url = format!(
                "https://sg-hyp-api.hoyoverse.com/hyp/hyp-connect/api/getGameBranches?launcher_id=VYTpXlbWo8&game_ids[]={}",
                def.global_id
            );
            let body = crate::game_updater::api_get_text(&branches_url).unwrap();
            let entry = crate::game_updater::sophon::parse_branches(&body, def.global_id).unwrap();
            let main = entry.main.expect("main branch");
            let from = main.diff_tags.first().expect("diff_tag");
            let pb = fetch_patch_build(Region::Global, &main).expect("getPatchBuild");
            assert!(!pb.manifests.is_empty(), "{game_id}: empty manifests");
            let (dl, unp) = sum_patch_stats(&pb, &main, from, &["en-us".to_string()]);
            assert!(dl > 0, "{game_id}: expected non-zero patch download size");
            let game_m = pb
                .manifests
                .iter()
                .find(|m| m.matching_field == "game")
                .expect("game manifest");
            let ctl = JobCtl::standalone(game_id, "update", 4);
            let proto = fetch_patch_manifest(&ctl, game_m).expect("decode SophonPatchProto");
            assert!(!proto.patch_assets.is_empty(), "{game_id}: empty patch_assets");
            eprintln!(
                "{game_id} {from} -> {}: {} manifests, game patch_assets={}, unused_props={}, est en-us+base={} (unpacked {})",
                main.tag,
                pb.manifests.len(),
                proto.patch_assets.len(),
                proto.unused_assets.len(),
                format_bytes(dl),
                format_bytes(unp)
            );
        }
    }
}
