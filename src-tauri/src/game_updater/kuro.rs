//! Native Kuro Games public CDN engine for **Wuthering Waves** (Global).
//!
//! Verified live 2026-12-03 (WuWa 3.7.1):
//! - `index.json` → `default.cdnList[] {P, url}`, `default.config {indexFile, indexFileMd5,
//!   baseUrl, version, size, unCompressSize}`, `default.resources` (`resource.json`).
//! - `config.indexFile` (MD5 == `indexFileMd5`) lists `{dest, md5, size, chunkInfos?}`; 75 of
//!   719 files carry `chunkInfos [{start, end, md5}]` (100 MiB ranges).
//! - File URL = `<mirror><config.baseUrl><dest>` (HTTP 200 + `Content-Length` confirmed).
//!
//! Not verified (no local WuWa install / endpoint unreachable from the dev machine): the CN
//! `G152` index key, the `predownload` index branch shape, and the local
//! `launcherDownloadConfig.json` / `KRInstallExternal.json` layout (read via a generic
//! `"version"` key, with Halcyon's own `.halcyon_version.json` as fallback).

use serde::Deserialize;
use std::fs::{self, OpenOptions};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use super::verifier::{ManifestFile, RepairFn, VerifyTarget};
use super::{
    commit_staged, de_u64_lenient, encode_path, format_bytes, md5_file_with_buf,
    md5_range_streaming_with_buf, parallel_for_with_state, read_version_marker,
    remove_dir_all_if_exists, remove_file_if_exists, safe_join, staging_path,
    stream_range_to_file_with_buf, version_cmp, write_version_marker, GameUpdateInfo, HashCache,
    JobCtl, CANCELLED,
};

pub const GLOBAL_INDEX_URL: &str = "https://prod-alicdn-gamestarter.kurogame.com/launcher/game/G153/50004_obOHXFrFanqsaIEOmuKroCcbZkQRBC7c/index.json";

#[derive(Debug, Clone, Deserialize)]
pub struct KuroIndex {
    pub default: KuroBranch,
    #[serde(default)]
    pub predownload: Option<KuroBranch>,
    #[serde(rename = "predownloadSwitch", default)]
    pub predownload_switch: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KuroBranch {
    #[serde(default)]
    pub cdn_list: Vec<KuroCdn>,
    pub config: KuroConfig,
    #[serde(default)]
    pub resources: String,
    #[serde(default)]
    pub resources_base_path: String,
    #[serde(default)]
    pub version: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct KuroCdn {
    #[serde(rename = "P", default)]
    pub p: i64,
    #[serde(default)]
    pub url: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KuroConfig {
    pub index_file: String,
    #[serde(default)]
    pub index_file_md5: String,
    pub base_url: String,
    #[serde(default)]
    pub version: String,
    #[serde(default, deserialize_with = "de_u64_lenient")]
    pub size: u64,
    #[serde(default, deserialize_with = "de_u64_lenient")]
    pub un_compress_size: u64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct KuroResourceList {
    #[serde(default)]
    pub resource: Vec<KuroResource>,
}

#[derive(Debug, Clone, Deserialize, PartialEq)]
pub struct KuroResource {
    pub dest: String,
    pub md5: String,
    #[serde(deserialize_with = "de_u64_lenient")]
    pub size: u64,
    #[serde(rename = "chunkInfos", default)]
    pub chunk_infos: Option<Vec<KuroChunk>>,
}

#[derive(Debug, Clone, Deserialize, PartialEq)]
pub struct KuroChunk {
    #[serde(deserialize_with = "de_u64_lenient")]
    pub start: u64,
    #[serde(deserialize_with = "de_u64_lenient")]
    pub end: u64,
    pub md5: String,
}

impl KuroBranch {
    pub fn target_version(&self) -> &str {
        if self.config.version.is_empty() {
            &self.version
        } else {
            &self.config.version
        }
    }
}

pub fn parse_index(body: &str) -> Result<KuroIndex, String> {
    serde_json::from_str(body).map_err(|e| format!("Invalid Kuro index.json: {e}"))
}

pub fn parse_resources(body: &str) -> Result<Vec<KuroResource>, String> {
    let list: KuroResourceList =
        serde_json::from_str(body).map_err(|e| format!("Invalid Kuro resource manifest: {e}"))?;
    Ok(list.resource)
}

/// Mirrors ordered by priority `P` (highest first), normalized to end with `/`.
pub fn sorted_mirrors(cdns: &[KuroCdn]) -> Vec<String> {
    let mut v: Vec<&KuroCdn> = cdns.iter().filter(|c| c.url.starts_with("http")).collect();
    v.sort_by(|a, b| b.p.cmp(&a.p));
    let mut out: Vec<String> = Vec::new();
    for c in v {
        let mut u = c.url.trim().to_string();
        if !u.ends_with('/') {
            u.push('/');
        }
        if !out.contains(&u) {
            out.push(u);
        }
    }
    out
}

fn join(mirror: &str, base: &str, rel: &str) -> String {
    let base = base.trim_start_matches('/');
    let base = if base.is_empty() || base.ends_with('/') { base.to_string() } else { format!("{base}/") };
    format!("{mirror}{base}{}", encode_path(rel.trim_start_matches('/')))
}

fn fetch_index() -> Result<KuroIndex, String> {
    parse_index(&super::api_get_text(GLOBAL_INDEX_URL)?)
}

/// Fetch the branch file manifest from the first healthy mirror, verifying `indexFileMd5`.
fn fetch_resources(branch: &KuroBranch) -> Result<Vec<KuroResource>, String> {
    let mirrors = sorted_mirrors(&branch.cdn_list);
    if mirrors.is_empty() {
        return Err("Kuro index lists no CDN mirrors".to_string());
    }
    let mut last_err = String::new();
    for m in &mirrors {
        let url = format!("{m}{}", branch.config.index_file.trim_start_matches('/'));
        match crate::http_client::get(&url, &[], 60) {
            Ok(resp) if resp.is_success() => {
                if !branch.config.index_file_md5.is_empty()
                    && !super::md5_hex(&resp.body).eq_ignore_ascii_case(&branch.config.index_file_md5)
                {
                    last_err = format!("{m}: manifest MD5 mismatch");
                    continue;
                }
                return parse_resources(&resp.text_lossy());
            }
            Ok(resp) => last_err = format!("{m}: HTTP {}", resp.status),
            Err(e) => last_err = format!("{m}: {e}"),
        }
    }
    Err(format!("All Kuro mirrors failed ({last_err})"))
}

/* ===========================
   LOCAL INSTALL
=========================== */

/// Resolve the game root (folder holding `Wuthering Waves.exe` and `Client/`).
pub fn install_root(exe: Option<&Path>) -> Option<PathBuf> {
    let exe = exe?;
    let mut cur = exe.parent();
    for _ in 0..6 {
        let dir = cur?;
        if dir.join("Wuthering Waves.exe").exists() || dir.join("launcherDownloadConfig.json").exists() {
            return Some(dir.to_path_buf());
        }
        cur = dir.parent();
    }
    exe.parent().filter(|p| p.is_dir()).map(Path::to_path_buf)
}

/// Installed version from Kuro launcher metadata (root or parent), else Halcyon's marker.
pub fn local_version(root: &Path) -> (Option<String>, &'static str) {
    let (v, _, src) = local_version_source(root);
    (v, src)
}

/// Like [`local_version`], also returning the launcher file the version was read from.
fn local_version_source(root: &Path) -> (Option<String>, Option<PathBuf>, &'static str) {
    let mut candidates = vec![
        root.join("launcherDownloadConfig.json"),
        root.join("KRInstallExternal.json"),
    ];
    if let Some(parent) = root.parent() {
        candidates.push(parent.join("launcherDownloadConfig.json"));
        candidates.push(parent.join("KRInstallExternal.json"));
        candidates.push(parent.join("Wuthering Waves Game").join("launcherDownloadConfig.json"));
    }
    for c in candidates {
        let Ok(raw) = fs::read(&c) else { continue };
        let Ok(v) = serde_json::from_slice::<serde_json::Value>(&raw) else { continue };
        if let Some(ver) = v.get("version").and_then(|x| x.as_str()).filter(|s| !s.trim().is_empty()) {
            return (Some(ver.trim().to_string()), Some(c), "launcher");
        }
    }
    (read_version_marker(root), None, "halcyon")
}

/// Record the new version in the same launcher file it was read from (so a stale file can never
/// outrank Halcyon's marker), plus Halcyon's own marker.
fn write_local_version(root: &Path, version: &str) -> Result<(), String> {
    let (_, source, _) = local_version_source(root);
    let cfg = source.unwrap_or_else(|| root.join("launcherDownloadConfig.json"));
    if let Ok(raw) = fs::read(&cfg) {
        if let Ok(mut v) = serde_json::from_slice::<serde_json::Value>(&raw) {
            if let Some(obj) = v.as_object_mut() {
                obj.insert("version".to_string(), serde_json::Value::String(version.to_string()));
                let json = serde_json::to_vec(&v).map_err(|e| e.to_string())?;
                crate::http_client::atomic_write(&cfg, &json)?;
            }
        }
    }
    write_version_marker(root, version)
}

pub fn check(game_id: &str, exe: Option<&Path>) -> Result<GameUpdateInfo, String> {
    let index = fetch_index()?;
    let latest = index.default.target_version().to_string();
    let mut info = GameUpdateInfo {
        game_id: game_id.to_string(),
        provider: "kuro".to_string(),
        region: "global".to_string(),
        latest_version: Some(latest.clone()),
        unpacked_bytes: index.default.config.un_compress_size,
        supports_predownload: index.predownload.is_some(),
        ..Default::default()
    };
    if let Some(pre) = index.predownload.as_ref() {
        info.predownload_version = Some(pre.target_version().to_string());
    }
    let Some(root) = install_root(exe) else {
        info.status_note = Some("Wuthering Waves folder not found — set it in Settings → Paths".to_string());
        return Ok(info);
    };
    info.install_dir = Some(root.to_string_lossy().to_string());
    info.supports_verify = true;
    let (installed, source) = local_version(&root);
    info.installed_version = installed.clone();
    match installed.as_deref() {
        Some(v) => {
            info.supports_native_update = true;
            info.update_available = version_cmp(v, &latest) == std::cmp::Ordering::Less;
            if let Some(pre) = info.predownload_version.as_deref() {
                info.predownload_available = version_cmp(v, pre) == std::cmp::Ordering::Less;
            }
            if info.update_available {
                info.status_note = Some(format!(
                    "{v} → {latest}; changed files are detected by MD5 and fetched from the fastest mirror"
                ));
            } else if source == "halcyon" {
                info.status_note = Some("Version tracked by Halcyon's marker file".to_string());
            }
        }
        None => {
            info.status_note = Some(
                "Installed version unknown (no launcherDownloadConfig.json) — run Verify & Repair once to adopt this install"
                    .to_string(),
            );
        }
    }
    Ok(info)
}

/* ===========================
   FILE SYNC (delta via MD5, chunk ranges, mirror failover)
=========================== */

struct KuroWorkerBufs {
    hash_buf: Vec<u8>,
    stream_buf: Vec<u8>,
}

impl KuroWorkerBufs {
    fn new() -> Self {
        Self {
            hash_buf: vec![0u8; 1024 * 1024],
            stream_buf: vec![0u8; 256 * 1024],
        }
    }
}

fn file_matches(
    root: &Path,
    r: &KuroResource,
    cache: &HashCache,
    ctl: Option<&JobCtl>,
    hash_buf: &mut [u8],
) -> bool {
    let Ok(full) = safe_join(root, &r.dest) else { return false };
    match fs::metadata(&full) {
        Ok(m) if m.is_file() && m.len() == r.size => cache
            .md5_of_with_buf(root, &r.dest, ctl, hash_buf)
            .map(|h| h.eq_ignore_ascii_case(&r.md5))
            .unwrap_or(false),
        _ => false,
    }
}

/// Bring one file to the manifest state via a staged `.halcyon_tmp` and atomic replace.
/// A stale resumed staging file that fails the final MD5 is discarded and fetched once more.
fn sync_file(
    ctl: &JobCtl,
    root: &Path,
    r: &KuroResource,
    mirrors: &[String],
    base_url: &str,
    predl_dir: Option<&Path>,
    bufs: &mut KuroWorkerBufs,
) -> Result<(), String> {
    match sync_file_once(ctl, root, r, mirrors, base_url, predl_dir, bufs) {
        Err(e) if e.ends_with("MD5 mismatch after download") => {
            sync_file_once(ctl, root, r, mirrors, base_url, predl_dir, bufs)
        }
        other => other,
    }
}

fn sync_file_once(
    ctl: &JobCtl,
    root: &Path,
    r: &KuroResource,
    mirrors: &[String],
    base_url: &str,
    predl_dir: Option<&Path>,
    bufs: &mut KuroWorkerBufs,
) -> Result<(), String> {
    let dest = safe_join(root, &r.dest)?;
    let tmp = staging_path(&dest);
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
    }

    // 1. Pre-downloaded copy (exact size + MD5) wins.
    if let Some(dir) = predl_dir {
        if let Ok(cached) = safe_join(dir, &r.dest) {
            if fs::metadata(&cached).map(|m| m.len() == r.size).unwrap_or(false)
                && md5_file_with_buf(&cached, None, &mut bufs.hash_buf)
                    .map(|h| h.eq_ignore_ascii_case(&r.md5))
                    .unwrap_or(false)
            {
                ctl.sub_total_bytes(r.size);
                ctl.add_work(r.size);
                return commit_staged(&cached, &dest);
            }
        }
    }

    let chunks = r.chunk_infos.as_deref().filter(|c| !c.is_empty());
    // 2. Seed the staging file: reuse a partial tmp (resume) or copy the old file for chunk reuse.
    let tmp_len = fs::metadata(&tmp).map(|m| m.len()).unwrap_or(0);
    if chunks.is_some() && tmp_len != r.size && dest.exists() {
        fs::copy(&dest, &tmp).map_err(|e| format!("stage {}: {e}", dest.display()))?;
    }
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(&tmp)
        .map_err(|e| format!("open {}: {e}", tmp.display()))?;
    let staged_len = file.metadata().map(|m| m.len()).unwrap_or(0);

    let mut last_err = String::new();
    let mut ok = false;
    for mirror in mirrors {
        let url = join(mirror, base_url, &r.dest);
        let attempt = (|| -> Result<(), String> {
            match chunks {
                Some(list) => {
                    file.set_len(r.size).map_err(|e| format!("resize {}: {e}", tmp.display()))?;
                    for c in list {
                        ctl.checkpoint()?;
                        let len = c.end.saturating_sub(c.start) + 1;
                        let intact = md5_range_streaming_with_buf(&file, c.start, len, &mut bufs.hash_buf)
                            .map(|h| h.eq_ignore_ascii_case(&c.md5))
                            .unwrap_or(false);
                        if intact {
                            ctl.sub_total_bytes(len);
                            ctl.add_work(len);
                            continue;
                        }
                        stream_range_to_file_with_buf(ctl, &url, &file, c.start, c.end, &mut bufs.stream_buf)?;
                        let h = md5_range_streaming_with_buf(&file, c.start, len, &mut bufs.hash_buf)
                            .map_err(|e| e.to_string())?;
                        if !h.eq_ignore_ascii_case(&c.md5) {
                            return Err(format!("chunk {}-{} MD5 mismatch", c.start, c.end));
                        }
                    }
                    Ok(())
                }
                None => {
                    let resume_from = if staged_len < r.size { staged_len } else { 0 };
                    if resume_from > 0 {
                        ctl.sub_total_bytes(resume_from);
                        ctl.add_work(resume_from);
                    }
                    file.set_len(r.size).map_err(|e| format!("resize {}: {e}", tmp.display()))?;
                    if r.size > 0 {
                        stream_range_to_file_with_buf(ctl, &url, &file, resume_from, r.size - 1, &mut bufs.stream_buf)?;
                    }
                    Ok(())
                }
            }
        })();
        match attempt {
            Ok(()) => {
                ok = true;
                break;
            }
            Err(e) if e == CANCELLED || ctl.is_cancelled() => {
                drop(file);
                remove_file_if_exists(&tmp);
                return Err(CANCELLED.to_string());
            }
            Err(e) => last_err = format!("{mirror}: {e}"),
        }
    }
    drop(file);
    if ctl.is_cancelled() {
        remove_file_if_exists(&tmp);
        return Err(CANCELLED.to_string());
    }
    if !ok {
        return Err(format!("{}: all mirrors failed ({last_err})", r.dest));
    }
    let h = md5_file_with_buf(&tmp, None, &mut bufs.hash_buf)?;
    if !h.eq_ignore_ascii_case(&r.md5) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("{}: MD5 mismatch after download", r.dest));
    }
    commit_staged(&tmp, &dest)
}

fn sync_files(
    ctl: &JobCtl,
    root: &Path,
    files: &[KuroResource],
    mirrors: &[String],
    base_url: &str,
    predl_dir: Option<&Path>,
) -> Result<(), String> {
    let total: u64 = files.iter().map(|f| f.size).sum();
    ctl.set_total_bytes(total);
    ctl.set_work_total(total.max(1));
    ctl.set_files_total(files.len());
    let cache = HashCache::open(root);
    let res = parallel_for_with_state(files, ctl.threads, ctl, KuroWorkerBufs::new, |bufs, r| {
        sync_file(ctl, root, r, mirrors, base_url, predl_dir, bufs)?;
        if let Ok(full) = safe_join(root, &r.dest) {
            if let Ok(meta) = fs::metadata(&full) {
                cache.store(&r.dest, &meta, &r.md5.to_ascii_lowercase());
            }
        }
        ctl.file_done();
        Ok(())
    });
    cache.flush();
    if let Err(e) = res {
        if e == CANCELLED || ctl.is_cancelled() {
            // All worker threads in `parallel_for_with_state` have exited and closed their handles.
            for r in files {
                if let Ok(dest) = safe_join(root, &r.dest) {
                    remove_file_if_exists(&staging_path(&dest));
                }
            }
            return Err(CANCELLED.to_string());
        }
        return Err(e);
    }
    Ok(())
}

fn changed_files(ctl: &JobCtl, root: &Path, all: &[KuroResource]) -> Result<Vec<KuroResource>, String> {
    let cache = HashCache::open(root);
    ctl.set_files_total(all.len());
    ctl.set_work_total(all.iter().map(|r| r.size).sum::<u64>().max(1));
    let out: Mutex<Vec<KuroResource>> = Mutex::new(Vec::new());
    let res = parallel_for_with_state(
        all,
        ctl.threads.clamp(2, 8),
        ctl,
        || vec![0u8; 1024 * 1024],
        |hash_buf, r| {
            if !file_matches(root, r, &cache, Some(ctl), hash_buf) {
                out.lock().unwrap_or_else(|p| p.into_inner()).push(r.clone());
            }
            ctl.file_done();
            Ok(())
        },
    );
    cache.flush();
    res?;
    let mut v = out.into_inner().unwrap_or_else(|p| p.into_inner());
    v.sort_by(|a, b| a.dest.cmp(&b.dest));
    Ok(v)
}

pub fn run_update(ctl: &JobCtl, game_id: &str, exe: Option<&Path>, mode: &str) -> Result<String, String> {
    let _ = game_id;
    let root = install_root(exe).ok_or("Wuthering Waves install folder not configured (Settings → Paths)")?;
    ctl.set_stage("checking", "Fetching Kuro launcher index…");
    let index = fetch_index()?;
    let (installed, _) = local_version(&root);

    if mode == "predownload" {
        let pre = index.predownload.clone().ok_or("No pre-download is currently available")?;
        let target = pre.target_version().to_string();
        let resources = fetch_resources(&pre)?;
        ctl.set_stage("checking", "Comparing local files with the pre-download manifest…");
        let changed = changed_files(ctl, &root, &resources)?;
        let predl = root.join(".halcyon_predownload");
        ctl.set_stage(
            "downloading",
            format!("Pre-downloading {} file(s) for {target}…", changed.len()),
        );
        // Download into the cache directory, mirroring the game layout.
        if let Err(e) = sync_files(
            ctl,
            &predl,
            &changed,
            &sorted_mirrors(&pre.cdn_list),
            &pre.config.base_url,
            None,
        ) {
            if e == CANCELLED || ctl.is_cancelled() {
                remove_dir_all_if_exists(&predl);
                return Err(CANCELLED.to_string());
            }
            return Err(e);
        }
        if ctl.is_cancelled() {
            remove_dir_all_if_exists(&predl);
            return Err(CANCELLED.to_string());
        }
        crate::http_client::atomic_write(
            &predl.join(".halcyon_predownload_tag.json"),
            serde_json::json!({ "tag": target }).to_string().as_bytes(),
        )?;
        return Ok(format!("Pre-download of {target} complete ({} file(s))", changed.len()));
    }

    let branch = &index.default;
    let latest = branch.target_version().to_string();
    if mode == "update" {
        let inst = installed
            .as_deref()
            .ok_or("Installed version unknown — run Verify & Repair (or install) first")?;
        if version_cmp(inst, &latest) != std::cmp::Ordering::Less {
            return Ok(format!("Already up to date ({inst})"));
        }
    }
    ctl.set_stage("checking", format!("Fetching {latest} file manifest…"));
    let resources = fetch_resources(branch)?;
    ctl.set_stage("checking", "Comparing local files (MD5, cached)…");
    let changed = changed_files(ctl, &root, &resources)?;
    let predl = root.join(".halcyon_predownload");
    let predl_opt = predl.is_dir().then_some(predl.as_path());
    let bytes: u64 = changed.iter().map(|r| r.size).sum();
    ctl.set_stage(
        "downloading",
        format!("Updating {} file(s) (≤ {}) to {latest}…", changed.len(), format_bytes(bytes)),
    );
    sync_files(ctl, &root, &changed, &sorted_mirrors(&branch.cdn_list), &branch.config.base_url, predl_opt)?;
    ctl.set_stage("installing", "Recording installed version…");
    write_local_version(&root, &latest)?;
    // Drop the pre-download cache only once consumed (its tag is not newer than `latest`).
    let predl_tag = fs::read(predl.join(".halcyon_predownload_tag.json"))
        .ok()
        .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
        .and_then(|v| v.get("tag").and_then(|t| t.as_str()).map(str::to_string));
    let consumed = predl_tag
        .as_deref()
        .is_none_or(|t| version_cmp(t, &latest) != std::cmp::Ordering::Greater);
    if predl.is_dir() && consumed {
        let _ = fs::remove_dir_all(&predl);
    }
    Ok(format!(
        "Wuthering Waves is now {latest} — {} file(s) updated, {} downloaded",
        changed.len(),
        format_bytes(ctl.downloaded())
    ))
}

pub fn verify_target(ctl: &JobCtl, game_id: &str, exe: Option<&Path>) -> Result<VerifyTarget, String> {
    let _ = (ctl, game_id);
    let root = install_root(exe).ok_or("Wuthering Waves install folder not configured (Settings → Paths)")?;
    let index = fetch_index()?;
    let branch = index.default.clone();
    let latest = branch.target_version().to_string();
    if let (Some(inst), _) = local_version(&root) {
        if version_cmp(&inst, &latest) == std::cmp::Ordering::Less {
            return Err(format!(
                "Installed {inst} is older than {latest}; Kuro only publishes the latest manifest — update instead of verifying"
            ));
        }
    }
    let resources = fetch_resources(&branch)?;
    let files = resources
        .iter()
        .map(|r| ManifestFile { path: r.dest.clone(), size: r.size, md5: r.md5.to_ascii_lowercase() })
        .collect();
    let repair_root = root.clone();
    let repair: RepairFn = Box::new(move |ctl, paths| {
        let broken: Vec<KuroResource> = resources.iter().filter(|r| paths.contains(&r.dest)).cloned().collect();
        sync_files(ctl, &repair_root, &broken, &sorted_mirrors(&branch.cdn_list), &branch.config.base_url, None)?;
        write_local_version(&repair_root, &latest)
    });
    Ok(VerifyTarget { root, files, repair })
}

#[cfg(test)]
mod tests {
    use super::*;

    const INDEX_FIXTURE: &str = r#"{"default":{"cdnList":[{"P":1677,"K1":1,"K2":1,"url":"https://hw-pcdownload-qcloud.aki-game.net/"},{"P":7276,"K1":1,"K2":1,"url":"https://hw-pcdownload-aws.aki-game.net/"},{"P":0,"K1":1,"K2":1,"url":"https://pcdownload-huoshan.aki-game.net/"},{"P":2177,"K1":1,"K2":1,"url":"https://hw-pcdownload-akamai.aki-game.net"}],"changelog":{},"changelogVisible":0,"config":{"indexFileMd5":"e212d672a75e441679d47af6becac9f2","unCompressSize":85880107144,"baseUrl":"launcher/game/G153/50004/3.7.1/GaUZSLrSAhPlLIGlqnOwBARuqhyqBKPA/zip/","size":85880107144,"patchType":"hotFix","indexFile":"launcher/game/G153/50004/3.7.1/GaUZSLrSAhPlLIGlqnOwBARuqhyqBKPA/resource/50004/3.7.1/indexFile.json","version":"3.7.1","patchConfig":[]},"resources":"launcher/game/G153/50004/3.7.1/GaUZSLrSAhPlLIGlqnOwBARuqhyqBKPA/resource.json","resourcesBasePath":"launcher/game/G153/50004/3.7.1/GaUZSLrSAhPlLIGlqnOwBARuqhyqBKPA/zip","version":"3.7.1"},"keyFileCheckSwitch":1,"predownloadSwitch":1}"#;

    const RESOURCE_FIXTURE: &str = r#"{"resource":[{"dest":"Wuthering Waves.exe","md5":"2cb7eb28586274f24c9f22f6947ff81c","size":483768},{"dest":"Client/Binaries/Win64/Client-Win64-Shipping.exe","md5":"5bd71aa693f2de0ba00aafb29fb166ec","size":169207816,"chunkInfos":[{"start":0,"end":104857599,"md5":"7359edb64bc4d9b668123bcaa21f5678"},{"start":104857600,"end":169207815,"md5":"0e0e5a355323d11fd8861bd29dc36ce5"}]}]}"#;

    #[test]
    fn parses_live_index_and_orders_mirrors_by_priority() {
        let idx = parse_index(INDEX_FIXTURE).unwrap();
        assert_eq!(idx.default.target_version(), "3.7.1");
        assert_eq!(idx.default.config.un_compress_size, 85_880_107_144);
        assert_eq!(idx.predownload_switch, 1);
        assert!(idx.predownload.is_none());
        let mirrors = sorted_mirrors(&idx.default.cdn_list);
        assert_eq!(
            mirrors,
            vec![
                "https://hw-pcdownload-aws.aki-game.net/",
                "https://hw-pcdownload-akamai.aki-game.net/",
                "https://hw-pcdownload-qcloud.aki-game.net/",
                "https://pcdownload-huoshan.aki-game.net/",
            ]
        );
        let url = join(&mirrors[0], &idx.default.config.base_url, "Wuthering Waves.exe");
        assert_eq!(
            url,
            "https://hw-pcdownload-aws.aki-game.net/launcher/game/G153/50004/3.7.1/GaUZSLrSAhPlLIGlqnOwBARuqhyqBKPA/zip/Wuthering%20Waves.exe"
        );
    }

    #[test]
    fn parses_resource_manifest_with_chunk_infos() {
        let res = parse_resources(RESOURCE_FIXTURE).unwrap();
        assert_eq!(res.len(), 2);
        assert!(res[0].chunk_infos.is_none());
        let chunks = res[1].chunk_infos.as_ref().unwrap();
        assert_eq!(chunks.len(), 2);
        assert_eq!(chunks[1].start, 104_857_600);
        assert_eq!(chunks[1].end + 1, res[1].size);
    }

    #[test]
    fn local_version_prefers_launcher_config_then_marker() {
        let dir = std::env::temp_dir().join(format!("halcyon_kuro_ver_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let game = dir.join("Wuthering Waves Game");
        fs::create_dir_all(&game).unwrap();
        fs::write(game.join("Wuthering Waves.exe"), b"").unwrap();
        assert_eq!(install_root(Some(&game.join("Client/Binaries/Win64/Client-Win64-Shipping.exe"))), Some(game.clone()));
        assert_eq!(local_version(&game).0, None);
        write_version_marker(&game, "3.6.0").unwrap();
        assert_eq!(local_version(&game), (Some("3.6.0".to_string()), "halcyon"));
        fs::write(game.join("launcherDownloadConfig.json"), r#"{"version":"3.7.0","appId":"50004"}"#).unwrap();
        assert_eq!(local_version(&game), (Some("3.7.0".to_string()), "launcher"));
        write_local_version(&game, "3.7.1").unwrap();
        let v: serde_json::Value = serde_json::from_slice(&fs::read(game.join("launcherDownloadConfig.json")).unwrap()).unwrap();
        assert_eq!(v["version"], "3.7.1");
        assert_eq!(v["appId"], "50004");

        // A version read from a parent-folder launcher file is written back to that same file.
        fs::remove_file(game.join("launcherDownloadConfig.json")).unwrap();
        fs::write(dir.join("KRInstallExternal.json"), r#"{"version":"3.6.5","other":1}"#).unwrap();
        assert_eq!(local_version(&game), (Some("3.6.5".to_string()), "launcher"));
        write_local_version(&game, "3.7.1").unwrap();
        assert_eq!(local_version(&game), (Some("3.7.1".to_string()), "launcher"));
        let p: serde_json::Value = serde_json::from_slice(&fs::read(dir.join("KRInstallExternal.json")).unwrap()).unwrap();
        assert_eq!(p["other"], 1);
        let _ = fs::remove_dir_all(&dir);
    }

    /// Live check (network): fetch the real index + manifest through the mirror failover path.
    #[test]
    #[ignore]
    fn live_index_and_manifest() {
        let idx = fetch_index().unwrap();
        let res = fetch_resources(&idx.default).unwrap();
        assert!(res.len() > 100);
        assert!(res.iter().any(|r| r.dest == "Wuthering Waves.exe"));
    }

    #[test]
    fn sync_files_cancel_cleans_up_staging_files() {
        let dir = std::env::temp_dir().join(format!("halcyon_kuro_cancel_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("Client")).unwrap();

        let rel = "Client/partial.pak";
        let dest = dir.join("Client/partial.pak");
        let tmp = staging_path(&dest);
        fs::write(&tmp, vec![0x55u8; 128]).unwrap();
        assert!(tmp.exists());

        let files = vec![KuroResource {
            dest: rel.to_string(),
            md5: "00000000000000000000000000000000".to_string(),
            size: 128,
            chunk_infos: None,
        }];
        let ctl = JobCtl::standalone("WutheringWaves", "update", 2);
        ctl.cancel();
        let err = sync_files(&ctl, &dir, &files, &["http://127.0.0.1:9/".into()], "", None)
            .expect_err("must fail with CANCELLED");
        assert_eq!(err, CANCELLED);
        assert!(!tmp.exists(), "cancel must delete Kuro .halcyon_tmp staging files");
        let _ = fs::remove_dir_all(&dir);
    }
}
