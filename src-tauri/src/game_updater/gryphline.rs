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
    remove_dir_all_if_exists, remove_file_if_exists, stream_range_to_file, version_cmp,
    write_version_marker, GameUpdateInfo, JobCtl, CANCELLED,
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

fn download_pack(ctl: &JobCtl, dir: &Path, pack: &GryPack) -> Result<PathBuf, String> {
    let dest = dir.join(pack.file_name());
    if fs::metadata(&dest).map(|m| m.len() == pack.package_size).unwrap_or(false)
        && (pack.md5.is_empty() || md5_file(&dest, None).map(|h| h.eq_ignore_ascii_case(&pack.md5)).unwrap_or(false))
    {
        ctl.sub_total_bytes(pack.package_size);
        ctl.add_work(pack.package_size);
        return Ok(dest);
    }
    let tmp = super::staging_path(&dest);
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(&tmp)
        .map_err(|e| format!("open {}: {e}", tmp.display()))?;
    let have = file.metadata().map(|m| m.len()).unwrap_or(0).min(pack.package_size);
    if have > 0 {
        ctl.sub_total_bytes(have);
        ctl.add_work(have);
    }
    file.set_len(pack.package_size).map_err(|e| format!("resize {}: {e}", tmp.display()))?;
    if pack.package_size > 0 && have < pack.package_size {
        if let Err(e) = stream_range_to_file(ctl, &pack.url, &file, have, pack.package_size - 1) {
            drop(file);
            if e == CANCELLED || ctl.is_cancelled() {
                remove_file_if_exists(&tmp);
                return Err(CANCELLED.to_string());
            }
            return Err(e);
        }
    }
    drop(file);
    if ctl.is_cancelled() {
        remove_file_if_exists(&tmp);
        return Err(CANCELLED.to_string());
    }
    if !pack.md5.is_empty() {
        let h = md5_file(&tmp, None)?;
        if !h.eq_ignore_ascii_case(&pack.md5) {
            let _ = fs::remove_file(&tmp);
            return Err(format!("{}: MD5 mismatch", pack.file_name()));
        }
    }
    super::commit_staged(&tmp, &dest)?;
    Ok(dest)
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
    fs::create_dir_all(&dl_dir).map_err(|e| format!("create {}: {e}", dl_dir.display()))?;
    let total: u64 = pkg.packs.iter().map(|p| p.package_size).sum();
    ctl.set_total_bytes(total);
    ctl.set_work_total(total.max(1));
    ctl.set_files_total(pkg.packs.len());
    ctl.set_stage(
        "downloading",
        format!("Downloading {} package part(s) ({})…", pkg.packs.len(), format_bytes(total)),
    );
    download_packs(ctl, &dl_dir, &pkg.packs)?;

    let mut names: Vec<String> = pkg.packs.iter().map(|p| p.file_name()).collect();
    names.sort();
    let first = dl_dir.join(&names[0]);
    ctl.set_stage("extracting", format!("Extracting {} with 7-Zip…", names[0]));
    let mut child = crate::runner::hidden_cmd(&seven.to_string_lossy())
        .arg("x")
        .arg("-y")
        .arg(format!("-o{}", root.display()))
        .arg(&first)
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
}
