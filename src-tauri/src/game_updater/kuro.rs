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
use std::fs::{self, File, OpenOptions};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use super::verifier::{ManifestFile, RepairFn, VerifyTarget};
use super::{
    commit_staged, de_u64_lenient, encode_path, format_bytes, md5_file_checked, md5_file_with_buf,
    md5_range_streaming_with_buf, parallel_for_with_state, read_exact_at, read_version_marker,
    remove_dir_all_if_exists, remove_file_if_exists, safe_join, staging_path,
    stream_range_to_file_with_buf, version_cmp, write_all_at, write_version_marker, GameUpdateInfo,
    HashCache, JobCtl, CANCELLED, RANGE_IGNORED,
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

/// Error suffix that makes a staged file be discarded and fetched once more.
const MD5_MISMATCH: &str = "MD5 mismatch after download";

/// One validated chunk: `(start, end_inclusive, len, md5)`.
type ChunkSpan<'a> = (u64, u64, u64, &'a str);

/// A chunked file whose chunks tile it exactly, deferred to the parallel chunk phase.
struct ChunkPlan<'a> {
    r: &'a KuroResource,
    dest: PathBuf,
    spans: Vec<ChunkSpan<'a>>,
}

enum Synced<'a> {
    Done,
    Chunked(ChunkPlan<'a>),
}

/// Every chunk range validated against the file (`None` = not a chunked file).
fn chunk_spans(r: &KuroResource) -> Result<Option<Vec<ChunkSpan<'_>>>, String> {
    let Some(list) = r.chunk_infos.as_deref().filter(|c| !c.is_empty()) else {
        return Ok(None);
    };
    list.iter()
        .map(|c| chunk_len(c, r.size).map(|len| (c.start, c.end, len, c.md5.as_str())))
        .collect::<Result<Vec<_>, _>>()
        .map(Some)
}

/// Chunks tile `[0, size)` exactly — no gap (a byte no chunk would supply) and no overlap
/// (two workers writing the same bytes) — so the file can be assembled from chunks alone.
fn tiles_exactly(spans: &[ChunkSpan<'_>], size: u64) -> bool {
    let mut ranges: Vec<(u64, u64)> = spans.iter().map(|&(start, end, _, _)| (start, end)).collect();
    ranges.sort_unstable();
    let mut cursor = 0u64;
    for (start, end) in ranges {
        if start != cursor {
            return false;
        }
        // `chunk_len` proved `end + 1 <= size`.
        cursor = end + 1;
    }
    cursor == size
}

/// Bring one file to the manifest state via a staged `.halcyon_tmp` and atomic replace, or
/// defer an exactly-tiled chunked file to [`sync_chunked_files`]. A pre-downloaded copy wins.
/// A stale resumed staging file that fails the final MD5 is discarded and fetched once more.
fn sync_file<'a>(
    ctl: &JobCtl,
    root: &Path,
    r: &'a KuroResource,
    mirrors: &[String],
    base_url: &str,
    predl_dir: Option<&Path>,
    bufs: &mut KuroWorkerBufs,
) -> Result<Synced<'a>, String> {
    let dest = safe_join(root, &r.dest)?;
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
                commit_staged(&cached, &dest)?;
                return Ok(Synced::Done);
            }
        }
    }

    // 2. Validate every chunk range against the file before any disk or network I/O. Gapped or
    //    overlapping layouts have no safe parallel assembly and are fetched as a whole file.
    if let Some(spans) = chunk_spans(r).map_err(|e| format!("{}: {e}", r.dest))? {
        if tiles_exactly(&spans, r.size) {
            return Ok(Synced::Chunked(ChunkPlan { r, dest: dest.to_path_buf(), spans }));
        }
    }

    // 3. Whole-file transfer.
    let tmp = staging_path(&dest);
    match sync_whole_file_once(ctl, &dest, &tmp, r, mirrors, base_url, bufs) {
        Err(e) if e.ends_with(MD5_MISMATCH) => sync_whole_file_once(ctl, &dest, &tmp, r, mirrors, base_url, bufs),
        other => other,
    }?;
    Ok(Synced::Done)
}

fn sync_whole_file_once(
    ctl: &JobCtl,
    dest: &Path,
    tmp: &Path,
    r: &KuroResource,
    mirrors: &[String],
    base_url: &str,
    bufs: &mut KuroWorkerBufs,
) -> Result<(), String> {
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(tmp)
        .map_err(|e| format!("open {}: {e}", tmp.display()))?;

    // Whole-file transfers write sequentially and never pre-allocate, so a shorter staged file
    // holds exactly the bytes already received and is resumed. A full-length one is either a
    // finished-but-uncommitted transfer or an older pre-allocating build's zero-padded file —
    // only its MD5 can tell — and anything longer is stale. Untrusted tmps restart from byte 0.
    // Resumed bytes credited to progress up front (returned if a mirror forces a restart).
    let credited = std::cell::Cell::new(0u64);
    {
        let staged_len = file.metadata().map(|m| m.len()).unwrap_or(0);
        let trusted = staged_len < r.size
            || (staged_len == r.size
                && md5_range_streaming_with_buf(&file, 0, r.size, &mut bufs.hash_buf)
                    .map(|h| h.eq_ignore_ascii_case(&r.md5))
                    .unwrap_or(false));
        let resumed = if trusted {
            staged_len
        } else {
            file.set_len(0).map_err(|e| format!("reset {}: {e}", tmp.display()))?;
            0
        };
        if resumed > 0 {
            ctl.sub_total_bytes(resumed);
            ctl.add_work(resumed);
            credited.set(resumed);
        }
    }

    let mut last_err = String::new();
    let mut ok = false;
    for mirror in mirrors {
        let url = join(mirror, base_url, &r.dest);
        let attempt = (|| -> Result<(), String> {
            // Re-read per mirror: a failed mirror may already have appended bytes.
            let resume_from = file
                .metadata()
                .map(|m| m.len())
                .map_err(|e| format!("stat {}: {e}", tmp.display()))?;
            if resume_from < r.size {
                match stream_range_to_file_with_buf(ctl, &url, &file, resume_from, r.size - 1, &mut bufs.stream_buf) {
                    Err(e) if resume_from > 0 && e.contains(RANGE_IGNORED) => {
                        // This mirror cannot resume: restart the file from byte 0 on it,
                        // returning the progress credited for the discarded prefix. The
                        // length also covers bytes streamed before an internal retry hit
                        // the 200 (writes are sequential, so length = bytes received).
                        let reached = file.metadata().map(|m| m.len()).unwrap_or(resume_from).max(resume_from);
                        file.set_len(0).map_err(|e| format!("reset {}: {e}", tmp.display()))?;
                        let credit = credited.replace(0);
                        ctl.add_total_bytes(credit);
                        ctl.sub_work(reached);
                        // Only bytes streamed this session (not the credit) entered progress.
                        ctl.sub_processed_bytes(reached.saturating_sub(credit));
                        stream_range_to_file_with_buf(ctl, &url, &file, 0, r.size - 1, &mut bufs.stream_buf)?;
                    }
                    other => other?,
                }
            }
            Ok(())
        })();
        match attempt {
            Ok(()) => {
                ok = true;
                break;
            }
            Err(e) if e == CANCELLED || ctl.is_cancelled() => {
                drop(file);
                remove_file_if_exists(tmp);
                return Err(CANCELLED.to_string());
            }
            Err(e) => last_err = format!("{mirror}: {e}"),
        }
    }
    drop(file);
    if ctl.is_cancelled() {
        remove_file_if_exists(tmp);
        return Err(CANCELLED.to_string());
    }
    if !ok {
        return Err(format!("{}: all mirrors failed ({last_err})", r.dest));
    }
    let written = fs::metadata(tmp).map(|m| m.len()).unwrap_or(0);
    if written != r.size {
        remove_file_if_exists(tmp);
        // Same suffix as a hash failure so `sync_file` discards the tmp and retries fresh once.
        return Err(format!("{}: size {written} != {}; {MD5_MISMATCH}", r.dest, r.size));
    }
    let h = md5_file_with_buf(tmp, None, &mut bufs.hash_buf)?;
    if !h.eq_ignore_ascii_case(&r.md5) {
        remove_file_if_exists(tmp);
        return Err(format!("{}: {MD5_MISMATCH}", r.dest));
    }
    commit_staged(tmp, dest)
}

/* ---------- Parallel chunk assembly (large `.pak` files) ---------- */

/// Shared state of one chunked file while its chunks are fetched by the worker pool.
struct ChunkedFile<'a> {
    plan: ChunkPlan<'a>,
    tmp: PathBuf,
    handle: Mutex<Option<Arc<File>>>,
    /// The staging file already held bytes when first opened (an interrupted session).
    resumable: AtomicBool,
    remaining: AtomicUsize,
    failed: AtomicBool,
}

impl ChunkedFile<'_> {
    /// Open the staging file once, shared by every worker writing this file's chunks.
    ///
    /// It is never pre-sized: positional writes grow it as chunks land. A later chunk can land
    /// first, so a full-length staging file does not mean a complete one — every resumed chunk
    /// is MD5-checked before it is trusted, and the whole file is MD5-checked before commit.
    fn open(&self) -> Result<Arc<File>, String> {
        let mut guard = self.handle.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(f) = guard.as_ref() {
            return Ok(Arc::clone(f));
        }
        let staged = fs::metadata(&self.tmp).map(|m| m.len()).unwrap_or(0);
        if staged > self.plan.r.size {
            // Longer than this manifest's file: left by another version, nothing to resume.
            remove_file_if_exists(&self.tmp);
        } else if staged > 0 {
            self.resumable.store(true, Ordering::Relaxed);
        }
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(&self.tmp)
            .map_err(|e| format!("open {}: {e}", self.tmp.display()))?;
        let file = Arc::new(file);
        *guard = Some(Arc::clone(&file));
        Ok(file)
    }

    /// Drop the shared handle (required on Windows before the file is renamed or deleted).
    fn close(&self) {
        self.handle.lock().unwrap_or_else(|p| p.into_inner()).take();
    }
}

/// MD5 of `[start, start + len)` of `file` equals `md5` (a short or unreadable range does not).
fn range_matches(file: &File, start: u64, len: u64, md5: &str, buf: &mut [u8]) -> bool {
    md5_range_streaming_with_buf(file, start, len, buf)
        .map(|h| h.eq_ignore_ascii_case(md5))
        .unwrap_or(false)
}

/// Copy one chunk range from the live file into the staging file when that range is
/// unchanged (MD5 match), replacing the old upfront full-file copy. `Ok(false)` = not reusable.
fn copy_unchanged_range(
    ctl: &JobCtl,
    src_path: &Path,
    dst: &File,
    span: ChunkSpan<'_>,
    buf: &mut [u8],
) -> Result<bool, String> {
    let (start, _, len, md5) = span;
    let Ok(src) = File::open(src_path) else {
        return Ok(false);
    };
    if !range_matches(&src, start, len, md5, buf) {
        return Ok(false);
    }
    // `chunk_len` proved `start + len <= file size`, so this cannot overflow.
    let end = start + len;
    let mut pos = start;
    while pos < end {
        if ctl.is_cancelled() {
            return Err(CANCELLED.to_string());
        }
        let n = usize::try_from(end - pos).unwrap_or(usize::MAX).min(buf.len());
        if read_exact_at(&src, &mut buf[..n], pos).is_err() {
            return Ok(false);
        }
        write_all_at(dst, &buf[..n], pos).map_err(|e| format!("write staging chunk: {e}"))?;
        pos += n as u64;
    }
    Ok(true)
}

/// Download one chunk into `file` at its own offset, failing over across mirrors until the
/// chunk's MD5 matches.
fn download_chunk(
    ctl: &JobCtl,
    file: &File,
    rel: &str,
    span: ChunkSpan<'_>,
    mirrors: &[String],
    base_url: &str,
    bufs: &mut KuroWorkerBufs,
) -> Result<(), String> {
    let (start, end, len, md5) = span;
    let mut last_err = String::new();
    for mirror in mirrors {
        let url = join(mirror, base_url, rel);
        match stream_range_to_file_with_buf(ctl, &url, file, start, end, &mut bufs.stream_buf) {
            Ok(()) if range_matches(file, start, len, md5, &mut bufs.hash_buf) => return Ok(()),
            Ok(()) => last_err = format!("{mirror}: chunk {start}-{end} MD5 mismatch"),
            Err(e) if e == CANCELLED || ctl.is_cancelled() => return Err(CANCELLED.to_string()),
            Err(e) => last_err = format!("{mirror}: {e}"),
        }
    }
    Err(format!("{rel}: all mirrors failed ({last_err})"))
}

/// Bring one chunk of the staging file to the manifest state: bytes already staged by an
/// interrupted session, else the unchanged range of the live file, else a download.
fn fetch_chunk(
    ctl: &JobCtl,
    st: &ChunkedFile<'_>,
    file: &File,
    span: ChunkSpan<'_>,
    mirrors: &[String],
    base_url: &str,
    bufs: &mut KuroWorkerBufs,
) -> Result<(), String> {
    ctl.checkpoint()?;
    let (start, _, len, md5) = span;
    let reused = (st.resumable.load(Ordering::Relaxed) && range_matches(file, start, len, md5, &mut bufs.hash_buf))
        || copy_unchanged_range(ctl, &st.plan.dest, file, span, &mut bufs.hash_buf)?;
    if reused {
        ctl.sub_total_bytes(len);
        ctl.add_work(len);
        return Ok(());
    }
    download_chunk(ctl, file, &st.plan.r.dest, span, mirrors, base_url, bufs)
}

/// Final gate before a staged file replaces the live one: exact length and whole-file MD5.
/// A failing staging file is deleted so no later run resumes it.
fn verify_staged(ctl: &JobCtl, r: &KuroResource, tmp: &Path, bufs: &mut KuroWorkerBufs) -> Result<(), String> {
    let written = fs::metadata(tmp).map(|m| m.len()).unwrap_or(0);
    if written != r.size {
        remove_file_if_exists(tmp);
        return Err(format!("{}: size {written} != {}; {MD5_MISMATCH}", r.dest, r.size));
    }
    let h = md5_file_checked(tmp, ctl, &mut bufs.hash_buf)?;
    if !h.eq_ignore_ascii_case(&r.md5) {
        remove_file_if_exists(tmp);
        return Err(format!("{}: {MD5_MISMATCH}", r.dest));
    }
    Ok(())
}

/// Verify and commit a file whose last chunk just landed. If chunks that each passed their
/// own MD5 still assemble into a wrong file (stale staged bytes, an inconsistent manifest),
/// the staging file is rebuilt once purely from the network before giving up.
fn finish_chunked_file(
    ctl: &JobCtl,
    st: &ChunkedFile<'_>,
    mirrors: &[String],
    base_url: &str,
    bufs: &mut KuroWorkerBufs,
) -> Result<(), String> {
    let r = st.plan.r;
    match verify_staged(ctl, r, &st.tmp, bufs) {
        Err(e) if e.ends_with(MD5_MISMATCH) && !ctl.is_cancelled() => {
            ctl.sub_work(r.size);
            let file = OpenOptions::new()
                .read(true)
                .write(true)
                .create(true)
                .truncate(true)
                .open(&st.tmp)
                .map_err(|e| format!("open {}: {e}", st.tmp.display()))?;
            for &span in &st.plan.spans {
                ctl.checkpoint()?;
                download_chunk(ctl, &file, &r.dest, span, mirrors, base_url, bufs)?;
            }
            drop(file);
            verify_staged(ctl, r, &st.tmp, bufs)?;
        }
        other => other?,
    }
    commit_staged(&st.tmp, &st.plan.dest)
}

fn remember_hash(cache: &HashCache, root: &Path, r: &KuroResource) {
    if let Ok(full) = safe_join(root, &r.dest) {
        if let Ok(meta) = fs::metadata(&full) {
            cache.store(&r.dest, &meta, &r.md5.to_ascii_lowercase());
        }
    }
}

/// Fetch every chunk of every planned file on one worker pool (sophon-style), so a large
/// `.pak` downloads its changed chunks concurrently instead of one range at a time. The
/// worker that lands a file's last chunk verifies and commits that file.
fn sync_chunked_files(
    ctl: &JobCtl,
    root: &Path,
    plans: Vec<ChunkPlan<'_>>,
    mirrors: &[String],
    base_url: &str,
    cache: &HashCache,
) -> Result<(), String> {
    let states: Vec<ChunkedFile<'_>> = plans
        .into_iter()
        .map(|plan| ChunkedFile {
            tmp: staging_path(&plan.dest),
            handle: Mutex::new(None),
            resumable: AtomicBool::new(false),
            remaining: AtomicUsize::new(plan.spans.len()),
            failed: AtomicBool::new(false),
            plan,
        })
        .collect();
    let items: Vec<(usize, usize)> = states
        .iter()
        .enumerate()
        .flat_map(|(fi, st)| (0..st.plan.spans.len()).map(move |ci| (fi, ci)))
        .collect();
    let res = parallel_for_with_state(&items, ctl.threads, ctl, KuroWorkerBufs::new, |bufs, &(fi, ci)| {
        let st = &states[fi];
        if st.failed.load(Ordering::Relaxed) {
            return Ok(());
        }
        // The `Arc` clone is dropped when this closure returns, before `remaining` is
        // decremented, so the finishing worker holds the only other reference.
        let fetched = st
            .open()
            .and_then(|file| fetch_chunk(ctl, st, &file, st.plan.spans[ci], mirrors, base_url, bufs));
        if let Err(e) = fetched {
            st.failed.store(true, Ordering::Relaxed);
            return Err(if e == CANCELLED || ctl.is_cancelled() { CANCELLED.to_string() } else { e });
        }
        if st.remaining.fetch_sub(1, Ordering::AcqRel) == 1 {
            st.close();
            finish_chunked_file(ctl, st, mirrors, base_url, bufs)?;
            remember_hash(cache, root, st.plan.r);
            ctl.file_done();
        }
        Ok(())
    });
    // Every worker has exited; release the shared handles before any staging cleanup.
    for st in &states {
        st.close();
    }
    res
}

/// Pure error kind for inclusive chunk range validation.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChunkRangeError {
    StartAfterEnd,
    ExceedsFileSize,
}

/// Allocation-free byte length check for an inclusive chunk range, rejecting inverted,
/// overflowing or out-of-file ranges.
pub fn chunk_len_checked(start: u64, end: u64, file_size: u64) -> Result<u64, ChunkRangeError> {
    if start > end {
        return Err(ChunkRangeError::StartAfterEnd);
    }
    let end_excl = end
        .checked_add(1)
        .filter(|&e| e <= file_size)
        .ok_or(ChunkRangeError::ExceedsFileSize)?;
    Ok(end_excl - start)
}

/// Byte length of an inclusive chunk range, rejecting inverted, overflowing or out-of-file ranges.
pub fn chunk_len(c: &KuroChunk, file_size: u64) -> Result<u64, String> {
    chunk_len_checked(c.start, c.end, file_size).map_err(|err| match err {
        ChunkRangeError::StartAfterEnd => {
            format!("invalid chunk range {}-{} (start after end)", c.start, c.end)
        }
        ChunkRangeError::ExceedsFileSize => {
            format!("chunk range {}-{} exceeds the {file_size}-byte file", c.start, c.end)
        }
    })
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
    // Phase 1: whole files (and pre-downloaded copies) one per worker; exactly-tiled chunked
    // files are only validated here. Phase 2: their chunks share the pool.
    // Indices (not `&KuroResource` items) so a deferred plan can borrow from `files` itself.
    let order: Vec<usize> = (0..files.len()).collect();
    let planned: Mutex<Vec<ChunkPlan<'_>>> = Mutex::new(Vec::new());
    let res = parallel_for_with_state(&order, ctl.threads, ctl, KuroWorkerBufs::new, |bufs, &i| {
        let r = &files[i];
        match sync_file(ctl, root, r, mirrors, base_url, predl_dir, bufs)? {
            Synced::Done => {
                remember_hash(&cache, root, r);
                ctl.file_done();
            }
            Synced::Chunked(plan) => planned.lock().unwrap_or_else(|p| p.into_inner()).push(plan),
        }
        Ok(())
    })
    .and_then(|()| {
        let mut plans = planned.into_inner().unwrap_or_else(|p| p.into_inner());
        plans.sort_by(|a, b| a.r.dest.cmp(&b.r.dest));
        sync_chunked_files(ctl, root, plans, mirrors, base_url, &cache)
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
        // Every real path and chunk range must pass the strict validators.
        let root = Path::new(r"C:\Games\Wuthering Waves Game");
        let mut chunked = 0;
        for r in &res {
            safe_join(root, &r.dest).unwrap_or_else(|e| panic!("{e}"));
            for c in r.chunk_infos.iter().flatten() {
                chunk_len(c, r.size).unwrap_or_else(|e| panic!("{}: {e}", r.dest));
                chunked += 1;
            }
        }
        eprintln!("kuro {}: {} files, {chunked} chunk ranges validated", idx.default.target_version(), res.len());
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

    use crate::game_updater::md5_hex;
    use crate::game_updater::test_http::RangeServer;

    fn body(len: u32) -> Vec<u8> {
        (0..len).map(|i| (i.wrapping_mul(31) % 251) as u8).collect()
    }

    fn case_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("halcyon_kuro_{tag}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("Client")).unwrap();
        dir
    }

    fn whole_file(rel: &str, data: &[u8]) -> KuroResource {
        KuroResource { dest: rel.to_string(), md5: md5_hex(data), size: data.len() as u64, chunk_infos: None }
    }

    #[test]
    fn interrupted_download_resumes_from_bytes_received() {
        use crate::game_updater::test_http::Fault;
        let data = body(300_000);
        // Session 1: the connection drops after 70 KB, then the CDN errors out (non-retryable).
        let server = RangeServer::start_with_faults(data.clone(), vec![Fault::Truncate(70_000), Fault::Status(404)]);
        let dir = case_dir("resume");
        let dest = dir.join("Client/big.pak");
        let files = [whole_file("Client/big.pak", &data)];
        let first = JobCtl::standalone("WutheringWaves", "update", 2);
        assert!(sync_files(&first, &dir, &files, &[server.base_url.clone()], "", None).is_err());
        assert_eq!(
            fs::metadata(staging_path(&dest)).unwrap().len(),
            70_000,
            "staged length must equal bytes received (no pre-allocation)"
        );

        // Session 2 picks up exactly where session 1 stopped.
        let ctl = JobCtl::standalone("WutheringWaves", "update", 2);
        sync_files(&ctl, &dir, &files, &[server.base_url.clone()], "", None).expect("resumed download completes");
        assert_eq!(server.requested_offsets(), vec![Some(0), Some(70_000), Some(70_000)], "must resume, not restart");
        assert_eq!(fs::read(&dest).unwrap(), data);
        assert!(!staging_path(&dest).exists());
        assert_eq!(ctl.downloaded(), 230_000);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn resume_against_a_server_that_ignores_range_restarts_from_zero() {
        use crate::game_updater::test_http::Fault;
        let data = body(200_000);
        let cases = [
            // The CDN answers the ranged resume with a full 200 body.
            (vec![Fault::IgnoreRange], vec![Some(60_000), Some(0)], 200_000),
            // It honours the first range, drops mid-body, then ignores the retry's range.
            (vec![Fault::Truncate(30_000), Fault::IgnoreRange], vec![Some(60_000), Some(90_000), Some(0)], 230_000),
        ];
        for (i, (faults, offsets, downloaded)) in cases.into_iter().enumerate() {
            let server = RangeServer::start_with_faults(data.clone(), faults);
            let dir = case_dir(&format!("range-ignored-{i}"));
            let dest = dir.join("Client/big.pak");
            fs::create_dir_all(dest.parent().unwrap()).unwrap();
            fs::write(staging_path(&dest), &data[..60_000]).unwrap();

            let ctl = JobCtl::standalone("WutheringWaves", "update", 2);
            sync_files(&ctl, &dir, &[whole_file("Client/big.pak", &data)], &[server.base_url.clone()], "", None)
                .expect("restarts from byte 0 instead of appending the full body");
            assert_eq!(server.requested_offsets(), offsets, "case {i}");
            assert_eq!(fs::read(&dest).unwrap(), data);
            assert_eq!(ctl.downloaded(), downloaded, "case {i}: every byte received is reported");
            let snap = ctl.snapshot();
            assert_eq!(snap.total_bytes, data.len() as u64, "case {i}: discarded resume credit is returned");
            assert_eq!(snap.percent, 100.0, "case {i}");
            let work = ctl.work_done.load(std::sync::atomic::Ordering::Relaxed);
            assert_eq!(work, data.len() as u64, "case {i}: discarded bytes leave the work counter");
            let _ = fs::remove_dir_all(&dir);
        }
    }

    #[test]
    fn sync_file_never_commits_a_preallocated_zero_filled_tmp() {
        let data = body(120_000);
        let server = RangeServer::start(data.clone());
        let dir = case_dir("prealloc");
        let dest = dir.join("Client/old.pak");
        // Older builds pre-allocated the full size, then were interrupted after 40 KB.
        let mut legacy = data[..40_000].to_vec();
        legacy.resize(data.len(), 0);
        fs::write(staging_path(&dest), &legacy).unwrap();

        let ctl = JobCtl::standalone("WutheringWaves", "update", 2);
        sync_files(&ctl, &dir, &[whole_file("Client/old.pak", &data)], &[server.base_url.clone()], "", None)
            .expect("stale tmp is discarded and the file re-downloaded");
        assert_eq!(server.requested_offsets(), vec![Some(0)]);
        assert_eq!(fs::read(&dest).unwrap(), data);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn sync_file_rejects_inverted_and_overflowing_chunk_ranges() {
        let dir = case_dir("chunks");
        let dest = dir.join("Client/c.pak");
        for (start, end, needle) in [
            (10, 5, "start after end"),
            (0, u64::MAX, "exceeds"),
            (u64::MAX, u64::MAX, "exceeds"),
            (0, 128, "exceeds"),
        ] {
            let files = vec![KuroResource {
                dest: "Client/c.pak".to_string(),
                md5: "00".repeat(16),
                size: 128,
                chunk_infos: Some(vec![KuroChunk { start, end, md5: "00".repeat(16) }]),
            }];
            let ctl = JobCtl::standalone("WutheringWaves", "update", 2);
            let err = sync_files(&ctl, &dir, &files, &["http://127.0.0.1:9/".into()], "", None)
                .expect_err("bad chunk range must be rejected");
            assert!(err.contains(needle), "{start}-{end}: {err}");
            assert!(!staging_path(&dest).exists(), "rejected before the staging file is opened");
        }
        assert_eq!(chunk_len(&KuroChunk { start: 0, end: 127, md5: String::new() }, 128), Ok(128));
        let _ = fs::remove_dir_all(&dir);
    }

    const CHUNK: usize = 50_000;

    /// A 4-chunk resource tiling `data` in `CHUNK`-byte ranges.
    fn chunked_file(rel: &str, data: &[u8]) -> KuroResource {
        let chunks = data
            .chunks(CHUNK)
            .enumerate()
            .map(|(i, c)| KuroChunk {
                start: (i * CHUNK) as u64,
                end: (i * CHUNK + c.len() - 1) as u64,
                md5: md5_hex(c),
            })
            .collect();
        KuroResource { dest: rel.to_string(), md5: md5_hex(data), size: data.len() as u64, chunk_infos: Some(chunks) }
    }

    fn sorted_offsets(server: &RangeServer) -> Vec<Option<u64>> {
        let mut v = server.requested_offsets();
        v.sort();
        v
    }

    #[test]
    fn exact_tiling_is_required_for_parallel_chunk_assembly() {
        let data = body(200_000);
        fn spans_of(r: &KuroResource) -> Vec<ChunkSpan<'_>> {
            chunk_spans(r).unwrap().unwrap()
        }
        let exact = chunked_file("a.pak", &data);
        assert!(tiles_exactly(&spans_of(&exact), 200_000));
        // Out-of-order manifests still tile.
        let mut shuffled = exact.clone();
        shuffled.chunk_infos.as_mut().unwrap().reverse();
        assert!(tiles_exactly(&spans_of(&shuffled), 200_000));
        // A gap, an overlap and a short tail do not.
        let mk = |ranges: &[(u64, u64)]| KuroResource {
            chunk_infos: Some(ranges.iter().map(|&(start, end)| KuroChunk { start, end, md5: String::new() }).collect()),
            ..exact.clone()
        };
        assert!(!tiles_exactly(&spans_of(&mk(&[(0, 99_999), (100_001, 199_999)])), 200_000));
        assert!(!tiles_exactly(&spans_of(&mk(&[(0, 100_000), (100_000, 199_999)])), 200_000));
        assert!(!tiles_exactly(&spans_of(&mk(&[(0, 99_999)])), 200_000));
        assert!(chunk_spans(&whole_file("b.pak", &data)).unwrap().is_none());
    }

    #[test]
    fn chunked_update_reuses_unchanged_local_chunks_and_downloads_only_changed_ones() {
        let data = body(4 * CHUNK as u32);
        let server = RangeServer::start(data.clone());
        let dir = case_dir("chunk-reuse");
        let dest = dir.join("Client/pakchunk0.pak");
        // The installed file differs from the new one in chunks 1 and 3 only.
        let mut old = data.clone();
        old[CHUNK + 17] ^= 0xFF;
        old[3 * CHUNK + 5] ^= 0xFF;
        fs::write(&dest, &old).unwrap();

        let ctl = JobCtl::standalone("WutheringWaves", "update", 4);
        sync_files(&ctl, &dir, &[chunked_file("Client/pakchunk0.pak", &data)], &[server.base_url.clone()], "", None)
            .expect("chunked update completes");
        assert_eq!(fs::read(&dest).unwrap(), data);
        assert!(!staging_path(&dest).exists());
        assert_eq!(
            sorted_offsets(&server),
            vec![Some(CHUNK as u64), Some(3 * CHUNK as u64)],
            "only the changed chunks are downloaded"
        );
        assert_eq!(ctl.downloaded(), 2 * CHUNK as u64);
        assert_eq!(ctl.snapshot().percent, 100.0);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn chunked_resume_checks_every_chunk_when_the_last_chunk_landed_first() {
        let data = body(4 * CHUNK as u32);
        let server = RangeServer::start(data.clone());
        let dir = case_dir("chunk-last-first");
        let dest = dir.join("Client/pakchunk1.pak");
        // An interrupted parallel session wrote only the final chunk, so the staged file already
        // has full length while chunks 0-2 are holes.
        let mut staged = vec![0u8; data.len()];
        staged[3 * CHUNK..].copy_from_slice(&data[3 * CHUNK..]);
        fs::write(staging_path(&dest), &staged).unwrap();

        let ctl = JobCtl::standalone("WutheringWaves", "update", 3);
        sync_files(&ctl, &dir, &[chunked_file("Client/pakchunk1.pak", &data)], &[server.base_url.clone()], "", None)
            .expect("resumed chunked download completes");
        assert_eq!(fs::read(&dest).unwrap(), data, "a full-length staging file is never trusted blindly");
        assert_eq!(
            sorted_offsets(&server),
            vec![Some(0), Some(CHUNK as u64), Some(2 * CHUNK as u64)],
            "the staged final chunk is reused, the holes are fetched"
        );
        assert_eq!(ctl.downloaded(), 3 * CHUNK as u64);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn interrupted_chunked_download_is_never_pre_sized_or_committed_and_resumes() {
        use crate::game_updater::test_http::Fault;
        let data = body(4 * CHUNK as u32);
        // One worker keeps the request order deterministic: chunk 0 is served (a 200 for a
        // range starting at byte 0 is accepted), chunk 1 hits a non-retryable 404.
        let server = RangeServer::start_with_faults(data.clone(), vec![Fault::IgnoreRange, Fault::Status(404)]);
        let dir = case_dir("chunk-interrupt");
        let dest = dir.join("Client/pakchunk2.pak");
        let files = [chunked_file("Client/pakchunk2.pak", &data)];

        let mut first = JobCtl::standalone("WutheringWaves", "update", 4);
        first.threads = 1; // `standalone` clamps to >= 4 workers
        assert!(sync_files(&first, &dir, &files, &[server.base_url.clone()], "", None).is_err());
        assert!(!dest.exists(), "an incomplete file is never committed");
        assert_eq!(
            fs::metadata(staging_path(&dest)).unwrap().len(),
            CHUNK as u64,
            "staging file grows with landed chunks only (no pre-allocation)"
        );

        let ctl = JobCtl::standalone("WutheringWaves", "update", 2);
        sync_files(&ctl, &dir, &files, &[server.base_url.clone()], "", None).expect("second session completes");
        assert_eq!(fs::read(&dest).unwrap(), data);
        assert!(!staging_path(&dest).exists());
        let mut second: Vec<_> = server.requested_offsets()[2..].to_vec();
        second.sort();
        assert_eq!(
            second,
            vec![Some(CHUNK as u64), Some(2 * CHUNK as u64), Some(3 * CHUNK as u64)],
            "the staged chunk 0 is verified and kept"
        );
        assert_eq!(ctl.downloaded(), 3 * CHUNK as u64);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn gapped_chunk_layout_falls_back_to_a_whole_file_download() {
        let data = body(200_000);
        let server = RangeServer::start(data.clone());
        let dir = case_dir("chunk-gap");
        let dest = dir.join("Client/gap.pak");
        let r = KuroResource {
            chunk_infos: Some(vec![KuroChunk { start: 0, end: 99_999, md5: md5_hex(&data[..100_000]) }]),
            ..whole_file("Client/gap.pak", &data)
        };
        let ctl = JobCtl::standalone("WutheringWaves", "update", 2);
        sync_files(&ctl, &dir, &[r], &[server.base_url.clone()], "", None).expect("whole-file fallback");
        assert_eq!(fs::read(&dest).unwrap(), data);
        assert_eq!(server.requested_offsets(), vec![Some(0)]);
        assert_eq!(ctl.downloaded(), 200_000);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn chunked_cancel_cleans_up_staging_files() {
        let data = body(4 * CHUNK as u32);
        let dir = case_dir("chunk-cancel");
        let dest = dir.join("Client/pakchunk3.pak");
        fs::write(staging_path(&dest), &data[..CHUNK]).unwrap();
        let ctl = JobCtl::standalone("WutheringWaves", "update", 2);
        ctl.cancel();
        let err = sync_files(&ctl, &dir, &[chunked_file("Client/pakchunk3.pak", &data)], &["http://127.0.0.1:9/".into()], "", None)
            .expect_err("must fail with CANCELLED");
        assert_eq!(err, CANCELLED);
        assert!(!staging_path(&dest).exists(), "cancel must delete chunked staging files");
        assert!(!dest.exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
