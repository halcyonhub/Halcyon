//! Native Gryphline / Hypergryph launcher API engine for **Arknights: Endfield**.
//!
//! Verified live 2026-12-03 (Endfield 1.7.2):
//! - `get_latest` returns `{action, version, request_version, pkg{packs[{url, md5,
//!   package_size}], total_size, file_path, game_files_md5, …}, patch, pre_patch}`; numbers
//!   arrive as JSON strings. With `&version=<current>` the API answers `action: 0` (up to date);
//!   older versions (1.7.1 / 1.7.0 / 1.6.0) got `action: 1` with the full 139.6 GB package and
//!   `patch: null`.
//! - `<file_path>/game_files` is the remote file manifest and its MD5 equals `game_files_md5`,
//!   but its content is encrypted, and the local `config.ini` / `game_files` are encrypted too.
//!   Halcyon therefore cannot read the installed version or verify files natively; it tracks
//!   the version in `.halcyon_version.json` after its own installs and hands repairs to the
//!   GRYPHLINK launcher.
//! - Incremental `patch` / `pre_patch` payloads were never observed, so they are reported but
//!   not applied.

use serde::Deserialize;
use std::fs::{self, OpenOptions};
use std::path::{Path, PathBuf};

use super::{
    de_u64_lenient, format_bytes, md5_file, parallel_for, read_version_marker,
    remove_dir_all_if_exists, remove_file_if_exists, safe_join, safe_join_leaf,
    stream_range_to_file, version_cmp, write_version_marker, GameUpdateInfo, JobCtl, CANCELLED,
    RANGE_IGNORED,
};

pub const GLOBAL_API: &str =
    "https://launcher.gryphline.com/api/game/get_latest?appcode=YDUTE5gscDZ229CW&channel=6&sub_channel=6";
pub const CN_API: &str =
    "https://launcher.hypergryph.com/api/game/get_latest?appcode=6LL0KJuqHBVz33WK&channel=1&sub_channel=1";

#[derive(Debug, Clone, Deserialize)]
pub struct GetLatest {
    #[serde(default)]
    pub action: i64,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub request_version: String,
    #[serde(default)]
    pub pkg: Option<GryPkg>,
    /// Shape unverified (always `null` live) — kept raw.
    #[serde(default)]
    pub patch: Option<serde_json::Value>,
    /// Shape unverified (always `null` live) — kept raw.
    #[serde(default)]
    pub pre_patch: Option<serde_json::Value>,
    #[serde(default)]
    pub client_version: String,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct GryPkg {
    #[serde(default)]
    pub packs: Vec<GryPack>,
    #[serde(default, deserialize_with = "de_u64_lenient")]
    pub total_size: u64,
    #[serde(default)]
    pub file_path: String,
    #[serde(default)]
    pub game_files_md5: String,
    #[serde(default)]
    pub new_game_files_md5: String,
    #[serde(default)]
    pub package_type: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GryPack {
    pub url: String,
    #[serde(default)]
    pub md5: String,
    #[serde(default, deserialize_with = "de_u64_lenient")]
    pub package_size: u64,
}

impl GryPack {
    /// File name from the URL path (query such as CN `auth_key` stripped).
    pub fn file_name(&self) -> String {
        let path = self.url.split('?').next().unwrap_or(&self.url);
        path.rsplit('/').next().unwrap_or("pack.bin").to_string()
    }
}

pub fn parse_get_latest(body: &str) -> Result<GetLatest, String> {
    serde_json::from_str(body).map_err(|e| format!("Invalid get_latest response: {e}"))
}

fn is_cn_install(root: Option<&Path>) -> bool {
    root.map(|r| {
        let s = r.to_string_lossy().to_ascii_lowercase();
        s.contains("hypergryph") && !s.contains("gryphlink")
    })
    .unwrap_or(false)
}

fn api_url(cn: bool, version: Option<&str>) -> String {
    let base = if cn { CN_API } else { GLOBAL_API };
    match version {
        Some(v) if !v.is_empty() => format!("{base}&version={v}"),
        _ => base.to_string(),
    }
}

fn fetch_latest(cn: bool, version: Option<&str>) -> Result<GetLatest, String> {
    parse_get_latest(&super::api_get_text(&api_url(cn, version))?)
}

/// Installed version: Halcyon marker, else a `game_files` fingerprint match against the
/// latest package (`MD5(local game_files) == pkg.game_files_md5` ⇒ installed == latest).
fn installed_version(root: &Path, latest: &GetLatest) -> (Option<String>, Option<&'static str>) {
    if let Some(v) = read_version_marker(root) {
        return (Some(v), Some("halcyon"));
    }
    if let Some(pkg) = latest.pkg.as_ref() {
        if !pkg.game_files_md5.is_empty() {
            if let Ok(h) = md5_file(&root.join("game_files"), None) {
                if h.eq_ignore_ascii_case(&pkg.game_files_md5) {
                    return (Some(latest.version.clone()), Some("fingerprint"));
                }
            }
        }
    }
    (None, None)
}

pub fn check(game_id: &str, exe: Option<&Path>) -> Result<GameUpdateInfo, String> {
    let root = exe.and_then(|e| e.parent()).filter(|p| p.is_dir()).map(Path::to_path_buf);
    let cn = is_cn_install(root.as_deref());
    let latest = fetch_latest(cn, None)?;
    let mut info = GameUpdateInfo {
        game_id: game_id.to_string(),
        provider: "gryphline".to_string(),
        region: if cn { "cn" } else { "global" }.to_string(),
        latest_version: Some(latest.version.clone()),
        unpacked_bytes: latest.pkg.as_ref().map(|p| p.total_size).unwrap_or(0),
        supports_native_update: false,
        supports_verify: false,
        supports_predownload: false,
        ..Default::default()
    };
    let Some(root) = root else {
        info.status_note = Some("Endfield folder not found — set it in Settings → Paths".to_string());
        return Ok(info);
    };
    info.install_dir = Some(root.to_string_lossy().to_string());
    let (installed, source) = installed_version(&root, &latest);
    info.installed_version = installed.clone();
    match installed.as_deref() {
        Some(v) => {
            let probe = fetch_latest(cn, Some(v)).unwrap_or(latest.clone());
            info.update_available = probe.action != 0 && version_cmp(v, &probe.version) == std::cmp::Ordering::Less;
            info.predownload_available = probe.pre_patch.as_ref().is_some_and(|p| !p.is_null());
            if info.update_available {
                info.download_bytes = probe.pkg.as_ref().map(|p| p.total_size).unwrap_or(0);
            }
            info.status_note = Some(match (info.update_available, probe.patch.as_ref().is_some_and(|p| !p.is_null())) {
                (true, true) => "Incremental patch available — apply it with the GRYPHLINK launcher".to_string(),
                (true, false) => "Update available — GRYPHLINK launcher recommended (Halcyon can do a full package install)".to_string(),
                _ => format!(
                    "Up to date (version {} via {})",
                    v,
                    if source == Some("fingerprint") { "game_files fingerprint" } else { "Halcyon marker" }
                ),
            });
        }
        None => {
            info.status_note = Some(
                "Installed version unreadable (GRYPHLINK encrypts config.ini and game_files); file verify is launcher-only"
                    .to_string(),
            );
        }
    }
    Ok(info)
}

/* ===========================
   FULL PACKAGE INSTALL (parallel packs + MD5 + 7-Zip)
=========================== */

pub fn find_7z() -> Option<PathBuf> {
    for cand in [r"C:\Program Files\7-Zip\7z.exe", r"C:\Program Files (x86)\7-Zip\7z.exe"] {
        let p = PathBuf::from(cand);
        if p.exists() {
            return Some(p);
        }
    }
    let ok = crate::runner::hidden_cmd("7z")
        .arg("i")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false);
    ok.then(|| PathBuf::from("7z"))
}

/// Outcome of one staged pack transfer.
enum PackFetch {
    /// Staged file has exactly `package_size` bytes and passed every available check.
    Verified,
    /// Bytes resumed from an earlier session were unusable (failed the MD5 check, or the server
    /// cannot serve the remaining range); the tmp was discarded and progress credit returned.
    StaleResume,
}

/// Stream `pack` into `tmp`, resuming from the bytes already on disk when that is safe.
///
/// Bytes are only ever written sequentially from the end of the file (never pre-allocated), so
/// the on-disk length is exactly what was received. A resumed prefix is only trusted when the
/// pack publishes an MD5 that will vouch for it; a tmp at or beyond full length is what older
/// pre-allocating builds left behind (possibly a zero-filled tail) and is restarted.
fn fetch_pack_to_staging(
    ctl: &JobCtl,
    pack: &GryPack,
    name: &str,
    tmp: &Path,
    allow_resume: bool,
) -> Result<PackFetch, String> {
    let size = pack.package_size;
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(tmp)
        .map_err(|e| format!("open {}: {e}", tmp.display()))?;
    let on_disk = file.metadata().map(|m| m.len()).unwrap_or(0);
    let have = if allow_resume && !pack.md5.is_empty() && on_disk < size { on_disk } else { 0 };
    if have != on_disk {
        // Truncate only — never extend — so the length keeps meaning "bytes received".
        file.set_len(have).map_err(|e| format!("reset {}: {e}", tmp.display()))?;
    }
    if have > 0 {
        ctl.sub_total_bytes(have);
        ctl.add_work(have);
    }
    if have < size {
        if let Err(e) = stream_range_to_file(ctl, &pack.url, &file, have, size - 1) {
            // Bytes are appended sequentially, so the length is the credit plus what this call
            // streamed before failing (an internal retry can hit the 200 after a partial body).
            let reached = file.metadata().map(|m| m.len()).unwrap_or(have).max(have);
            drop(file);
            if e == CANCELLED || ctl.is_cancelled() {
                remove_file_if_exists(tmp);
                return Err(CANCELLED.to_string());
            }
            if have > 0 && e.contains(RANGE_IGNORED) {
                // The server cannot resume; keeping the partial would fail every later run.
                remove_file_if_exists(tmp);
                ctl.add_total_bytes(have);
                ctl.sub_work(reached);
                ctl.sub_processed_bytes(reached - have);
                return Ok(PackFetch::StaleResume);
            }
            return Err(e);
        }
    }
    drop(file);
    if ctl.is_cancelled() {
        remove_file_if_exists(tmp);
        return Err(CANCELLED.to_string());
    }
    let written = fs::metadata(tmp).map(|m| m.len()).unwrap_or(0);
    if written != size {
        remove_file_if_exists(tmp);
        return Err(format!("{name}: incomplete download ({written} / {size} bytes)"));
    }
    if !pack.md5.is_empty() {
        let h = md5_file(tmp, None)?;
        if !h.eq_ignore_ascii_case(&pack.md5) {
            remove_file_if_exists(tmp);
            if have > 0 {
                // Undo this attempt's credit; the caller downloads the pack again from byte 0.
                ctl.add_total_bytes(have);
                ctl.sub_work(size);
                ctl.sub_processed_bytes(size - have);
                return Ok(PackFetch::StaleResume);
            }
            return Err(format!("{name}: MD5 mismatch"));
        }
    }
    Ok(PackFetch::Verified)
}

fn download_pack(ctl: &JobCtl, dir: &Path, pack: &GryPack) -> Result<PathBuf, String> {
    let name = pack.file_name();
    let dest = safe_join_leaf(dir, &name)?.into_path_buf();
    if pack.package_size == 0 {
        return Err(format!("{name}: package size missing from the launcher API; refusing an unverifiable download"));
    }
    // A finished part from an earlier session (only ever created by a verified commit below).
    if fs::metadata(&dest).map(|m| m.is_file() && m.len() == pack.package_size).unwrap_or(false)
        && (pack.md5.is_empty() || md5_file(&dest, None).map(|h| h.eq_ignore_ascii_case(&pack.md5)).unwrap_or(false))
    {
        ctl.sub_total_bytes(pack.package_size);
        ctl.add_work(pack.package_size);
        return Ok(dest);
    }
    let tmp = super::staging_path(&dest);
    match fetch_pack_to_staging(ctl, pack, &name, &tmp, true)? {
        PackFetch::Verified => {}
        PackFetch::StaleResume => match fetch_pack_to_staging(ctl, pack, &name, &tmp, false)? {
            PackFetch::Verified => {}
            PackFetch::StaleResume => return Err(format!("{name}: MD5 mismatch")),
        },
    }
    super::commit_staged(&tmp, &dest)?;
    Ok(dest)
}

/// Validate every pack's file name (a single safe component) and reject duplicates, which would
/// race on one staging file. Returns the names in pack order.
fn validated_pack_names(dl_dir: &Path, packs: &[GryPack]) -> Result<Vec<String>, String> {
    let mut seen = std::collections::HashSet::new();
    let mut names = Vec::with_capacity(packs.len());
    for p in packs {
        let name = p.file_name();
        safe_join_leaf(dl_dir, &name).map_err(|e| format!("Endfield package list: {e}"))?;
        if !seen.insert(name.to_ascii_lowercase()) {
            return Err(format!("Endfield package list names {name} twice"));
        }
        names.push(name);
    }
    Ok(names)
}

/* ===========================
   ARCHIVE ENTRY VALIDATION (before 7-Zip writes anything)
=========================== */

#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct ArchiveEntry {
    path: String,
    attributes: String,
    link: Option<String>,
}

/// Parse `7z l -slt` output. Entries follow the `----------` line; the blocks before it describe
/// the archive itself (and, for split volumes, the joined inner archive) — including the
/// archive's own absolute `Path =` — and are not entries.
///
/// Fails closed: inside the entry section every line must be `Key = value`, except the
/// archive-level `Warnings: N` summary 7-Zip prints after the last entry (e.g. trailing data).
/// An `Errors:` summary or any other stray line rejects the listing.
fn parse_7z_slt(listing: &str) -> Result<Vec<ArchiveEntry>, String> {
    let mut lines = listing.lines();
    if !lines.by_ref().any(|l| l.trim_end() == "----------") {
        return Err("7-Zip listing has no entry section".to_string());
    }
    let mut entries = Vec::new();
    let mut cur: Option<ArchiveEntry> = None;
    for line in lines {
        let line = line.trim_end_matches('\r');
        if line.trim().is_empty() {
            entries.extend(cur.take());
            continue;
        }
        let Some((key, value)) = line.split_once(" = ").or_else(|| line.strip_suffix(" =").map(|k| (k, ""))) else {
            if cur.is_none() && line.starts_with("Warnings: ") {
                continue;
            }
            return Err(format!("Unexpected line in 7-Zip listing: {line}"));
        };
        match key {
            "Path" => {
                entries.extend(cur.take());
                cur = Some(ArchiveEntry { path: value.to_string(), ..Default::default() });
            }
            "Attributes" => {
                if let Some(e) = cur.as_mut() {
                    e.attributes = value.to_string();
                }
            }
            "Symbolic Link" | "Hard Link" | "Link" => {
                if let Some(e) = cur.as_mut() {
                    if !value.trim().is_empty() {
                        e.link = Some(value.to_string());
                    }
                }
            }
            _ => {}
        }
    }
    entries.extend(cur);
    Ok(entries)
}

/// `true` when 7-Zip's attribute column marks a link: a POSIX mode string of type `l`
/// (`lrwxrwxrwx`), or the Windows reparse-point letter `L` (symlink / junction).
fn attributes_mark_link(attrs: &str) -> bool {
    const WIN_ATTRIB_CHARS: &str = "RHS8DAdNTsLCOIEV";
    attrs.split_whitespace().any(|tok| {
        (tok.len() == 10 && tok.starts_with('l'))
            || (tok.contains('L') && tok.chars().all(|c| WIN_ATTRIB_CHARS.contains(c)))
    })
}

/// Every entry must stay inside `root` (no traversal, absolute or device paths) and be a plain
/// file or folder — never a symlink, hard link or reparse point.
fn validate_archive_entries(root: &Path, entries: &[ArchiveEntry]) -> Result<(), String> {
    if entries.is_empty() {
        return Err("7-Zip listed no entries in the Endfield package".to_string());
    }
    for e in entries {
        safe_join(root, &e.path).map_err(|err| format!("Refusing to extract the Endfield package: {err}"))?;
        if e.link.is_some() || attributes_mark_link(&e.attributes) {
            return Err(format!("Refusing to extract the Endfield package: link entry {}", e.path));
        }
    }
    Ok(())
}

/// List `archive` with 7-Zip (UTF-8 console output) and validate every entry against `root`.
fn check_archive_entries(seven: &Path, archive: &Path, root: &Path) -> Result<usize, String> {
    let out = crate::runner::hidden_cmd(&seven.to_string_lossy())
        .args(["l", "-slt", "-sccUTF-8"])
        .arg(archive)
        .output()
        .map_err(|e| format!("Failed to run 7-Zip: {e}"))?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(format!(
            "7-Zip could not list {} (exit {:?}): {}",
            archive.display(),
            out.status.code(),
            stderr.trim()
        ));
    }
    let entries = parse_7z_slt(&String::from_utf8_lossy(&out.stdout))?;
    validate_archive_entries(root, &entries)?;
    Ok(entries.len())
}

fn download_packs(ctl: &JobCtl, dl_dir: &Path, packs: &[GryPack]) -> Result<(), String> {
    let res = parallel_for(packs, ctl.threads.min(8), ctl, |p| {
        download_pack(ctl, dl_dir, p)?;
        ctl.file_done();
        Ok(())
    });
    if let Err(e) = res {
        if e == CANCELLED || ctl.is_cancelled() {
            // All worker threads in `parallel_for` have exited and closed their file handles.
            remove_dir_all_if_exists(dl_dir);
            return Err(CANCELLED.to_string());
        }
        return Err(e);
    }
    if ctl.is_cancelled() {
        remove_dir_all_if_exists(dl_dir);
        return Err(CANCELLED.to_string());
    }
    Ok(())
}

pub fn run_update(ctl: &JobCtl, game_id: &str, exe: Option<&Path>, mode: &str) -> Result<String, String> {
    let _ = game_id;
    if mode == "predownload" {
        return Err("Endfield pre-download is handled by the GRYPHLINK launcher".to_string());
    }
    if mode == "update" {
        return Err(
            "Endfield updates are applied by the GRYPHLINK launcher (incremental patch format not yet verified). Use open_game_platform_updater, or mode \"install\" for a full package install."
                .to_string(),
        );
    }
    let root = exe
        .and_then(|e| e.parent())
        .map(Path::to_path_buf)
        .ok_or("Endfield install folder not configured (Settings → Paths)")?;
    fs::create_dir_all(&root).map_err(|e| format!("create {}: {e}", root.display()))?;
    let seven = find_7z().ok_or("7-Zip (7z.exe) is required to extract Endfield packages — install 7-Zip first")?;
    ctl.set_stage("checking", "Fetching Endfield package list…");
    let latest = fetch_latest(is_cn_install(Some(&root)), None)?;
    let pkg = latest.pkg.clone().ok_or("get_latest returned no package")?;
    if pkg.packs.is_empty() {
        return Err("get_latest returned no package parts".to_string());
    }
    let dl_dir = root.join(".halcyon_download");
    let mut names = validated_pack_names(&dl_dir, &pkg.packs)?;
    fs::create_dir_all(&dl_dir).map_err(|e| format!("create {}: {e}", dl_dir.display()))?;
    let total = pkg
        .packs
        .iter()
        .try_fold(0u64, |acc, p| acc.checked_add(p.package_size))
        .ok_or("Endfield package sizes overflow")?;
    ctl.set_total_bytes(total);
    ctl.set_work_total(total.max(1));
    ctl.set_files_total(pkg.packs.len());
    ctl.set_stage(
        "downloading",
        format!("Downloading {} package part(s) ({})…", pkg.packs.len(), format_bytes(total)),
    );
    download_packs(ctl, &dl_dir, &pkg.packs)?;

    names.sort();
    let first = safe_join_leaf(&dl_dir, &names[0])?;
    ctl.set_stage("extracting", format!("Checking {} contents…", names[0]));
    let entry_count = check_archive_entries(&seven, first.as_path(), &root)?;
    if ctl.is_cancelled() {
        remove_dir_all_if_exists(&dl_dir);
        return Err(CANCELLED.to_string());
    }
    ctl.set_stage(
        "extracting",
        format!("Extracting {} ({entry_count} entries) with 7-Zip…", names[0]),
    );
    let mut child = crate::runner::hidden_cmd(&seven.to_string_lossy())
        .arg("x")
        .arg("-y")
        .arg(format!("-o{}", root.display()))
        .arg(first.as_path())
        .spawn()
        .map_err(|e| format!("Failed to run 7-Zip: {e}"))?;
    let status = loop {
        if ctl.is_cancelled() {
            let _ = child.kill();
            let _ = child.wait();
            remove_dir_all_if_exists(&dl_dir);
            return Err(CANCELLED.to_string());
        }
        match child.try_wait() {
            Ok(Some(st)) => break st,
            Ok(None) => std::thread::sleep(std::time::Duration::from_millis(80)),
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("Failed waiting for 7-Zip: {e}"));
            }
        }
    };
    if !status.success() {
        return Err(format!("7-Zip extraction failed (exit {:?}); downloaded parts kept for retry", status.code()));
    }
    write_version_marker(&root, &latest.version)?;
    remove_dir_all_if_exists(&dl_dir);
    Ok(format!("Arknights: Endfield {} installed ({} downloaded)", latest.version, format_bytes(ctl.downloaded())))
}

#[cfg(test)]
mod tests {
    use super::*;

    const LIVE_FIXTURE: &str = r#"{"action":1,"version":"1.7.2","request_version":"","pkg":{"packs":[{"url":"https://beyond.hg-cdn.com/YDUTE5gscDZ229CW/1.7/update/6/6/Windows/1.7.2_0JZrgEJ21r1lBwTl/packs/Beyond_Release_v1d7-Rel-os-11793826-1_prod_obt_official.zip.001","md5":"1b8b35c7808d1c114665ca24c453cd4b","package_size":"1073741824"},{"url":"https://beyond.hg-cdn.com/YDUTE5gscDZ229CW/1.7/update/6/6/Windows/1.7.2_0JZrgEJ21r1lBwTl/packs/Beyond_Release_v1d7-Rel-os-11793826-1_prod_obt_official.zip.002","md5":"4fa3b776f886a3f33513ea4ae86a4dae","package_size":"1073741824"}],"total_size":"139623810121","file_path":"https://beyond.hg-cdn.com/YDUTE5gscDZ229CW/1.7/update/6/6/Windows/1.7.2_0JZrgEJ21r1lBwTl/files","url":"","md5":"","package_size":"0","file_id":"0","sub_channel":"6","game_files_md5":"f610574a6888953d6995ccfa790a47e7","new_game_files_md5":"","package_type":"ALL_PACKAGE"},"other_pkgs":[],"patch":null,"state":0,"launcher_action":0,"pre_patch":null,"client_version":"1.7.2","package_splitting":-1,"local_version_tip":0}"#;

    #[test]
    fn parses_live_get_latest() {
        let r = parse_get_latest(LIVE_FIXTURE).unwrap();
        assert_eq!(r.action, 1);
        assert_eq!(r.version, "1.7.2");
        assert!(r.patch.as_ref().map(|p| p.is_null()).unwrap_or(true));
        let pkg = r.pkg.unwrap();
        assert_eq!(pkg.total_size, 139_623_810_121);
        assert_eq!(pkg.packs.len(), 2);
        assert_eq!(pkg.packs[0].package_size, 1_073_741_824);
        assert_eq!(pkg.packs[1].file_name(), "Beyond_Release_v1d7-Rel-os-11793826-1_prod_obt_official.zip.002");
        assert_eq!(pkg.game_files_md5, "f610574a6888953d6995ccfa790a47e7");
        assert_eq!(pkg.package_type, "ALL_PACKAGE");
    }

    #[test]
    fn parses_up_to_date_answer_and_cn_pack_names() {
        let up = r#"{"action":0,"version":"1.7.2","request_version":"1.7.2","pkg":{"packs":[],"total_size":"0","file_path":"x","game_files_md5":"f6"},"patch":null,"pre_patch":null}"#;
        let r = parse_get_latest(up).unwrap();
        assert_eq!(r.action, 0);
        assert_eq!(r.request_version, "1.7.2");
        let cn = GryPack {
            url: "https://beyond.hycdn.cn/a/packs/Beyond_Release.zip.001?auth_key=1796217985-4a63-0-1d40".into(),
            md5: String::new(),
            package_size: 0,
        };
        assert_eq!(cn.file_name(), "Beyond_Release.zip.001");
        assert!(api_url(false, Some("1.7.1")).ends_with("&sub_channel=6&version=1.7.1"));
        assert!(api_url(true, None).starts_with("https://launcher.hypergryph.com/"));
        assert!(is_cn_install(Some(Path::new(r"D:\Hypergryph\games\Endfield"))));
        assert!(!is_cn_install(Some(Path::new(r"D:\GRYPHLINK\games\EndField Game"))));
    }

    #[test]
    fn download_packs_cancel_removes_staging_directory() {
        let dir = std::env::temp_dir().join(format!("halcyon_gryph_cancel_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let dl_dir = dir.join(".halcyon_download");
        fs::create_dir_all(&dl_dir).unwrap();
        fs::write(dl_dir.join("Beyond_Release.zip.001"), vec![1u8; 64]).unwrap();
        fs::write(dl_dir.join("Beyond_Release.zip.002.halcyon_tmp"), vec![2u8; 32]).unwrap();
        assert!(dl_dir.exists());

        let packs = vec![GryPack {
            url: "http://127.0.0.1:9/Beyond_Release.zip.002".into(),
            md5: String::new(),
            package_size: 1024,
        }];
        let ctl = JobCtl::standalone("Endfield", "install", 2);
        ctl.cancel();
        let err = download_packs(&ctl, &dl_dir, &packs).expect_err("must fail with CANCELLED");
        assert_eq!(err, CANCELLED);
        assert!(
            !dl_dir.exists(),
            "cancel must remove entire .halcyon_download directory and partial packs"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    use crate::game_updater::test_http::RangeServer;
    use crate::game_updater::{md5_hex, staging_path};

    fn body(len: u32) -> Vec<u8> {
        (0..len).map(|i| (i.wrapping_mul(17) % 253) as u8).collect()
    }

    fn case_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("halcyon_gryph_{tag}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn pack(server: &RangeServer, data: &[u8], md5: bool) -> GryPack {
        GryPack {
            url: format!("{}packs/Beyond_Release.zip.001?auth_key=abc", server.base_url),
            md5: if md5 { md5_hex(data) } else { String::new() },
            package_size: data.len() as u64,
        }
    }

    #[test]
    fn interrupted_pack_download_resumes_from_bytes_received() {
        use crate::game_updater::test_http::Fault;
        let data = body(400_000);
        // Session 1: the connection drops after 150 KB, then the CDN errors out (non-retryable).
        let server = RangeServer::start_with_faults(data.clone(), vec![Fault::Truncate(150_000), Fault::Status(404)]);
        let dir = case_dir("resume");
        let tmp = staging_path(&dir.join("Beyond_Release.zip.001"));
        let first = JobCtl::standalone("Endfield", "install", 2);
        assert!(download_pack(&first, &dir, &pack(&server, &data, true)).is_err());
        assert_eq!(
            fs::metadata(&tmp).unwrap().len(),
            150_000,
            "staged length must equal bytes received (no zero pre-allocation)"
        );

        // Session 2 resumes from the on-disk length and the MD5 vouches for the whole part.
        let ctl = JobCtl::standalone("Endfield", "install", 2);
        let dest = download_pack(&ctl, &dir, &pack(&server, &data, true)).expect("resumes and verifies");
        assert_eq!(server.requested_offsets(), vec![Some(0), Some(150_000), Some(150_000)]);
        assert_eq!(fs::read(&dest).unwrap(), data);
        assert!(!tmp.exists());
        assert_eq!(ctl.downloaded(), 250_000);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn download_pack_never_commits_a_preallocated_zero_filled_tmp() {
        let data = body(200_000);
        let server = RangeServer::start(data.clone());
        let dir = case_dir("prealloc");
        let tmp = staging_path(&dir.join("Beyond_Release.zip.001"));
        // Older builds called `set_len(package_size)` first, then got interrupted.
        let mut legacy = data[..60_000].to_vec();
        legacy.resize(data.len(), 0);
        for with_md5 in [false, true] {
            fs::write(&tmp, &legacy).unwrap();
            let _ = fs::remove_file(dir.join("Beyond_Release.zip.001"));
            let ctl = JobCtl::standalone("Endfield", "install", 2);
            let dest = download_pack(&ctl, &dir, &pack(&server, &data, with_md5)).expect("re-downloads");
            assert_eq!(fs::read(&dest).unwrap(), data, "md5={with_md5}: zero-filled tail must never be committed");
        }
        assert_eq!(server.requested_offsets(), vec![Some(0), Some(0)]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn download_pack_without_md5_does_not_trust_partial_bytes() {
        let data = body(90_000);
        let server = RangeServer::start(data.clone());
        let dir = case_dir("nomd5");
        let tmp = staging_path(&dir.join("Beyond_Release.zip.001"));
        fs::write(&tmp, vec![0xEEu8; 30_000]).unwrap();
        let ctl = JobCtl::standalone("Endfield", "install", 2);
        let dest = download_pack(&ctl, &dir, &pack(&server, &data, false)).unwrap();
        assert_eq!(server.requested_offsets(), vec![Some(0)]);
        assert_eq!(fs::read(&dest).unwrap(), data);
        // A part with no size can never be verified.
        let zero = GryPack { package_size: 0, ..pack(&server, &data, false) };
        assert!(download_pack(&ctl, &dir, &zero).unwrap_err().contains("package size"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn download_pack_restarts_once_when_resumed_bytes_fail_md5() {
        let data = body(180_000);
        let server = RangeServer::start(data.clone());
        let dir = case_dir("stale");
        let tmp = staging_path(&dir.join("Beyond_Release.zip.001"));
        fs::write(&tmp, vec![0x42u8; 50_000]).unwrap(); // partial bytes from some other build
        let ctl = JobCtl::standalone("Endfield", "install", 2);
        ctl.set_total_bytes(data.len() as u64);
        ctl.set_work_total(data.len() as u64);
        let dest = download_pack(&ctl, &dir, &pack(&server, &data, true)).expect("restarts and verifies");
        assert_eq!(server.requested_offsets(), vec![Some(50_000), Some(0)]);
        assert_eq!(fs::read(&dest).unwrap(), data);
        let snap = ctl.snapshot();
        assert_eq!(snap.total_bytes, data.len() as u64, "discarded resume credit is returned");
        assert_eq!(snap.percent, 100.0);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn resume_against_a_server_that_ignores_range_restarts_from_zero() {
        use crate::game_updater::test_http::Fault;
        let data = body(160_000);
        let cases = [
            // The CDN answers the ranged resume with a full 200 body.
            (vec![Fault::IgnoreRange], vec![Some(40_000), Some(0)]),
            // It honours the first range, drops mid-body, then ignores the retry's range.
            (vec![Fault::Truncate(25_000), Fault::IgnoreRange], vec![Some(40_000), Some(65_000), Some(0)]),
        ];
        for (i, (faults, offsets)) in cases.into_iter().enumerate() {
            let server = RangeServer::start_with_faults(data.clone(), faults);
            let dir = case_dir(&format!("range-ignored-{i}"));
            let tmp = staging_path(&dir.join("Beyond_Release.zip.001"));
            fs::write(&tmp, &data[..40_000]).unwrap(); // a genuine prefix from an earlier session
            let ctl = JobCtl::standalone("Endfield", "install", 2);
            ctl.set_total_bytes(data.len() as u64);
            ctl.set_work_total(data.len() as u64);
            let dest = download_pack(&ctl, &dir, &pack(&server, &data, true)).expect("restarts and verifies");
            assert_eq!(server.requested_offsets(), offsets, "case {i}");
            assert_eq!(fs::read(&dest).unwrap(), data);
            let snap = ctl.snapshot();
            assert_eq!(snap.total_bytes, data.len() as u64, "case {i}: discarded resume credit is returned");
            assert_eq!(snap.percent, 100.0, "case {i}");
            let work = ctl.work_done.load(std::sync::atomic::Ordering::Relaxed);
            assert_eq!(work, data.len() as u64, "case {i}: discarded bytes leave the work counter");
            let _ = fs::remove_dir_all(&dir);
        }
    }

    #[test]
    fn pack_names_from_urls_are_validated_and_unique() {
        let dir = Path::new(r"C:\Games\Endfield\.halcyon_download");
        let mk = |url: &str| GryPack { url: url.into(), md5: String::new(), package_size: 1 };
        assert!(validated_pack_names(dir, &[mk("https://x/p/a.zip.001"), mk("https://x/p/a.zip.002")]).is_ok());
        for evil in ["https://x/p/..", r"https://x/p/a\..\..\evil.dll", "https://x/p/", "https://x/p/NUL", "https://x/p/a.zip.001."] {
            assert!(validated_pack_names(dir, &[mk(evil)]).is_err(), "{evil} must be rejected");
            let ctl = JobCtl::standalone("Endfield", "install", 1);
            assert!(download_pack(&ctl, dir, &mk(evil)).is_err());
        }
        assert!(validated_pack_names(dir, &[mk("https://x/a/p.001"), mk("https://y/b/P.001")]).is_err());
    }

    /// Real `7z l -slt -sccUTF-8` output (7-Zip 26.06) for a 3-volume split zip, trimmed to the
    /// fields the parser reads. The archive's own absolute `Path =` precedes `----------`.
    const SPLIT_LISTING: &str = "7-Zip 26.06 (x64) : Copyright (c) 1999-2026 Igor Pavlov : 2026-11-06\r\n\r\nScanning the drive for archives:\r\n1 file, 8192 bytes (8 KiB)\r\n\r\nListing archive: C:\\Temp\\7ztest\\split.zip.001\r\n\r\n--\r\nPath = C:\\Temp\\7ztest\\split.zip.001\r\nType = Split\r\nPhysical Size = 8192\r\nVolumes = 3\r\nTotal Physical Size = 20586\r\n----\r\nPath = split.zip\r\nSize = 20586\r\n--\r\nPath = split.zip\r\nType = zip\r\nPhysical Size = 20586\r\n\r\n----------\r\nPath = a.txt\r\nFolder = -\r\nSize = 7\r\nCreated = \r\nAttributes = A\r\nCRC = 46CE8AAC\r\n\r\nPath = Sub Dir\r\nFolder = +\r\nSize = 0\r\nAttributes = D\r\n\r\nPath = Sub Dir\\b.bin\r\nFolder = -\r\nSize = 5002\r\nAttributes = A\r\n\r\nPath = Sub Dir\\rand.bin\r\nFolder = -\r\nSize = 20000\r\nAttributes = A\r\nOffset = 148\r\n\r\n";

    /// Real attribute/path lines (7-Zip 26.06) for a crafted zip with a POSIX symlink and
    /// traversal / device-name entries.
    const EVIL_LISTING: &str = "--\nPath = C:\\Temp\\evil.zip\nType = zip\n\n----------\nPath = ok\\file.txt\nFolder = -\nAttributes =  01800000\n\nPath = ok\\link\nFolder = -\nAttributes =  lrwxrwxrwx\n\nPath = ..\\evil.txt\nFolder = -\nAttributes =  01800000\n\nPath = dir\\..\\..\\evil2.txt\nFolder = -\nAttributes =  01800000\n\nPath = NUL.txt\nFolder = -\nAttributes =  01800000\n\n";

    #[test]
    fn slt_listing_parses_entries_after_the_header_only() {
        let entries = parse_7z_slt(SPLIT_LISTING).unwrap();
        let paths: Vec<&str> = entries.iter().map(|e| e.path.as_str()).collect();
        assert_eq!(paths, vec!["a.txt", "Sub Dir", r"Sub Dir\b.bin", r"Sub Dir\rand.bin"]);
        assert_eq!(entries[1].attributes, "D");
        let root = Path::new(r"D:\GRYPHLINK\games\EndField Game");
        validate_archive_entries(root, &entries).expect("plain package validates");
        assert!(parse_7z_slt("no separator here\nPath = x\n").is_err());
        assert!(validate_archive_entries(root, &[]).is_err());

        // Archive-level warning summary after the last entry (e.g. trailing data) is tolerated.
        let warned = format!("{SPLIT_LISTING}\nWarnings: 1\n");
        assert_eq!(parse_7z_slt(&warned).unwrap().len(), 4);
        // Anything else that is not `Key = value` fails closed.
        let stray = "----------\nPath = a.txt\nsafe\\..\\..\\evil.dll\nAttributes = A\n\n";
        assert!(parse_7z_slt(stray).unwrap_err().contains("Unexpected line"));
        let warning_inside_entry = "----------\nPath = a.txt\nWarnings: 1\n\n";
        assert!(parse_7z_slt(warning_inside_entry).is_err());
        let errors = "----------\nPath = a.txt\nAttributes = A\n\nErrors: 1\n";
        assert!(parse_7z_slt(errors).unwrap_err().contains("Errors: 1"));
    }

    #[test]
    fn slt_listing_rejects_traversal_device_and_link_entries() {
        let root = Path::new(r"D:\GRYPHLINK\games\EndField Game");
        let entries = parse_7z_slt(EVIL_LISTING).unwrap();
        assert_eq!(entries.len(), 5);
        validate_archive_entries(root, &entries[..1]).expect("the ordinary file is fine");
        for e in &entries[1..] {
            let err = validate_archive_entries(root, std::slice::from_ref(e)).expect_err(&e.path);
            assert!(err.starts_with("Refusing to extract"), "{err}");
        }
        assert!(attributes_mark_link(" lrwxrwxrwx"));
        assert!(attributes_mark_link("AL"), "Windows reparse point");
        assert!(!attributes_mark_link("A -rw-r--r--"));
        assert!(!attributes_mark_link(" 01800000"));
        assert!(!attributes_mark_link("D"));
        // Formats that print an explicit link target are rejected too (not reproducible here).
        let tar_like = "----------\nPath = a/link\nSymbolic Link = /etc/passwd\nAttributes = A\n\n";
        assert!(validate_archive_entries(root, &parse_7z_slt(tar_like).unwrap()).is_err());
    }

    /// Round trip through the real 7-Zip binary when it is installed: build a split zip, list it,
    /// and validate it exactly as `run_update` does before extracting.
    #[test]
    fn real_7z_listing_of_split_package_validates() {
        let Some(seven) = find_7z() else {
            eprintln!("7-Zip not installed; skipping");
            return;
        };
        let dir = case_dir("7z");
        let src = dir.join("src");
        fs::create_dir_all(src.join("Data Dir")).unwrap();
        fs::write(src.join("Endfield.exe"), b"exe").unwrap();
        fs::write(src.join("Data Dir").join("blob.bin"), body(40_000)).unwrap();
        let archive = dir.join("pkg.zip");
        let status = crate::runner::hidden_cmd(&seven.to_string_lossy())
            .current_dir(&src)
            .args(["a", "-tzip", "-mx0", "-v16k", "-bso0", "-bsp0"])
            .arg(&archive)
            .arg("*")
            .status()
            .unwrap();
        assert!(status.success());
        let first = dir.join("pkg.zip.001");
        assert!(first.exists());
        let n = check_archive_entries(&seven, &first, &dir.join("install")).expect("validates");
        assert_eq!(n, 3, "Endfield.exe, Data Dir, Data Dir\\blob.bin");
        let _ = fs::remove_dir_all(&dir);
    }

    fn crc32(data: &[u8]) -> u32 {
        let mut crc = !0u32;
        for &b in data {
            crc ^= u32::from(b);
            for _ in 0..8 {
                crc = if crc & 1 != 0 { (crc >> 1) ^ 0xEDB8_8320 } else { crc >> 1 };
            }
        }
        !crc
    }

    /// Minimal stored (uncompressed) zip. Each entry is `(name, data, unix_mode)`; a mode is
    /// recorded as Unix external attributes, the way Linux/macOS zip tools store symlinks.
    fn stored_zip(entries: &[(&str, &[u8], u32)]) -> Vec<u8> {
        fn u16le(v: &mut Vec<u8>, x: u16) {
            v.extend_from_slice(&x.to_le_bytes());
        }
        fn u32le(v: &mut Vec<u8>, x: u32) {
            v.extend_from_slice(&x.to_le_bytes());
        }
        let mut out = Vec::new();
        let mut central = Vec::new();
        for &(name, data, mode) in entries {
            let offset = out.len() as u32;
            let (crc, len) = (crc32(data), data.len() as u32);
            u32le(&mut out, 0x0403_4b50);
            for x in [10u16, 0x0800, 0, 0, 0x21] {
                u16le(&mut out, x); // version, UTF-8 flag, stored, time, date
            }
            for x in [crc, len, len] {
                u32le(&mut out, x);
            }
            u16le(&mut out, name.len() as u16);
            u16le(&mut out, 0);
            out.extend_from_slice(name.as_bytes());
            out.extend_from_slice(data);

            u32le(&mut central, 0x0201_4b50);
            for x in [0x031E_u16, 10, 0x0800, 0, 0, 0x21] {
                u16le(&mut central, x); // made by Unix, needed, flags, stored, time, date
            }
            for x in [crc, len, len] {
                u32le(&mut central, x);
            }
            for x in [name.len() as u16, 0, 0, 0, 0] {
                u16le(&mut central, x);
            }
            u32le(&mut central, mode << 16);
            u32le(&mut central, offset);
            central.extend_from_slice(name.as_bytes());
        }
        let cd_offset = out.len() as u32;
        out.extend_from_slice(&central);
        u32le(&mut out, 0x0605_4b50);
        for x in [0u16, 0, entries.len() as u16, entries.len() as u16] {
            u16le(&mut out, x);
        }
        u32le(&mut out, central.len() as u32);
        u32le(&mut out, cd_offset);
        u16le(&mut out, 0);
        out
    }

    /// Hostile archives listed by the real 7-Zip binary must be refused before `7z x` runs.
    #[test]
    fn real_7z_refuses_link_traversal_and_device_entries() {
        let Some(seven) = find_7z() else {
            eprintln!("7-Zip not installed; skipping");
            return;
        };
        const FILE: u32 = 0o100_644;
        const LINK: u32 = 0o120_777;
        let dir = case_dir("7z-evil");
        let root = dir.join("install");
        let check = |name: &str, bytes: Vec<u8>| {
            let archive = dir.join(name);
            fs::write(&archive, bytes).unwrap();
            check_archive_entries(&seven, &archive, &root)
        };

        let benign = stored_zip(&[("ok/file.txt", b"hello", FILE)]);
        assert_eq!(check("benign.zip", benign.clone()).expect("plain archive validates"), 1);
        // Trailing bytes make 7-Zip print an archive-level `Warnings: 1` (exit 0): still fine.
        let mut trailing = benign;
        trailing.extend_from_slice(b"trailing junk after the archive");
        assert_eq!(check("trailing.zip", trailing).expect("warning summary tolerated"), 1);

        let hostile: [(&str, Vec<u8>); 4] = [
            ("symlink.zip", stored_zip(&[("ok/file.txt", b"hi", FILE), ("ok/link", b"../../../Windows", LINK)])),
            ("traversal.zip", stored_zip(&[("ok/file.txt", b"hi", FILE), ("../evil.txt", b"x", FILE)])),
            ("nested.zip", stored_zip(&[("dir/../../evil.txt", b"x", FILE)])),
            ("device.zip", stored_zip(&[("ok/file.txt", b"hi", FILE), ("data/NUL.txt", b"x", FILE)])),
        ];
        for (name, bytes) in hostile {
            let err = check(name, bytes).expect_err(name);
            assert!(err.starts_with("Refusing to extract"), "{name}: {err}");
        }
        let _ = fs::remove_dir_all(&dir);
    }
}
