//! Collapse-style multi-threaded verify & repair engine shared by every manifest-backed
//! provider (`sophon`, `kuro`).
//!
//! 1. The provider resolves a remote file manifest (`ManifestFile` list) and a repair callback.
//! 2. All files are scanned in parallel: missing → size check → streaming MD5 (1 MiB buffer),
//!    honoring pause/cancel and reporting live `files_done / files_total`.
//! 3. With `repair == true`, only the broken files are re-fetched through the provider's native
//!    CDN backend and then re-verified.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use super::{
    format_bytes, md5_file_with_buf, parallel_for_with_state, provider_for, safe_join, HashCache,
    JobCtl, Provider, VerifyFileIssue, VerifyReport,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ManifestFile {
    pub path: String,
    pub size: u64,
    pub md5: String,
}

pub type RepairFn = Box<dyn Fn(&JobCtl, &[String]) -> Result<(), String> + Send + Sync>;

pub struct VerifyTarget {
    pub root: PathBuf,
    pub files: Vec<ManifestFile>,
    pub repair: RepairFn,
}

/// Scan `files` under `root` in parallel and return every missing / mismatched file.
/// Duplicate manifest paths are scanned once.
pub fn scan_files(
    root: &Path,
    files: &[ManifestFile],
    ctl: &JobCtl,
    cache: &HashCache,
) -> Result<Vec<VerifyFileIssue>, String> {
    let mut seen = std::collections::HashSet::new();
    let files: Vec<&ManifestFile> = files.iter().filter(|f| seen.insert(f.path.as_str())).collect();
    ctl.set_files_total(files.len());
    ctl.set_work_total(files.iter().map(|f| f.size).sum::<u64>().max(1));
    let issues: Mutex<Vec<VerifyFileIssue>> = Mutex::new(Vec::new());
    // Hashing is disk-bound: cap scan concurrency below the network thread count.
    // Reuse a single 1 MiB read buffer per worker thread instead of allocating per file.
    let threads = ctl.threads.clamp(2, 8);
    parallel_for_with_state(
        &files,
        threads,
        ctl,
        || vec![0u8; 1024 * 1024],
        |buf, f: &&ManifestFile| {
            let full = safe_join(root, &f.path)?;
            let issue = match fs::metadata(&full) {
                Err(_) => {
                    ctl.add_work(f.size);
                    Some(VerifyFileIssue {
                        path: f.path.clone(),
                        kind: "missing".to_string(),
                        expected_size: f.size,
                        actual_size: 0,
                    })
                }
                Ok(meta) if !meta.is_file() => {
                    ctl.add_work(f.size);
                    Some(VerifyFileIssue {
                        path: f.path.clone(),
                        kind: "missing".to_string(),
                        expected_size: f.size,
                        actual_size: 0,
                    })
                }
                Ok(meta) if meta.len() != f.size => {
                    ctl.add_work(f.size);
                    Some(VerifyFileIssue {
                        path: f.path.clone(),
                        kind: "size_mismatch".to_string(),
                        expected_size: f.size,
                        actual_size: meta.len(),
                    })
                }
                Ok(meta) => {
                    // Verify always reads the bytes (never trusts the size+mtime cache); it only
                    // refreshes the cache so later update planning can skip re-hashing.
                    let actual = md5_file_with_buf(&full, Some(ctl), buf)?;
                    if actual.eq_ignore_ascii_case(&f.md5) {
                        cache.store(&f.path, &meta, &actual);
                        None
                    } else {
                        cache.forget(&f.path);
                        Some(VerifyFileIssue {
                            path: f.path.clone(),
                            kind: "hash_mismatch".to_string(),
                            expected_size: f.size,
                            actual_size: meta.len(),
                        })
                    }
                }
            };
            if let Some(i) = issue {
                issues.lock().unwrap_or_else(|p| p.into_inner()).push(i);
            }
            ctl.file_done();
            Ok(())
        },
    )?;
    let mut out = issues.into_inner().unwrap_or_else(|p| p.into_inner());
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

fn build_report(game_id: &str, total: usize, issues: Vec<VerifyFileIssue>) -> VerifyReport {
    let missing = issues.iter().filter(|i| i.kind == "missing").count();
    let corrupted = issues.len() - missing;
    VerifyReport {
        game_id: game_id.to_string(),
        total_files: total,
        verified_files: total - issues.len(),
        missing_files: missing,
        corrupted_files: corrupted,
        repair_bytes: issues.iter().map(|i| i.expected_size).sum(),
        issues,
        repaired_files: 0,
        duration_ms: 0,
        cancelled: false,
    }
}

/// Verify (and optionally repair) a resolved target.
pub fn verify_target(
    ctl: &JobCtl,
    game_id: &str,
    target: VerifyTarget,
    repair: bool,
) -> Result<VerifyReport, String> {
    let cache = HashCache::open(&target.root);
    ctl.set_stage(
        "verifying",
        format!("Verifying {} files…", target.files.len()),
    );
    let issues = scan_files(&target.root, &target.files, ctl, &cache);
    cache.flush();
    let issues = issues?;
    let mut report = build_report(game_id, target.files.len(), issues);

    if repair && !report.issues.is_empty() {
        let broken: Vec<String> = report.issues.iter().map(|i| i.path.clone()).collect();
        ctl.set_stage(
            "downloading",
            format!(
                "Repairing {} file(s) (up to {})…",
                broken.len(),
                format_bytes(report.repair_bytes)
            ),
        );
        (target.repair)(ctl, &broken)?;

        ctl.set_stage("verifying", "Re-verifying repaired files…");
        let recheck: Vec<ManifestFile> = target
            .files
            .iter()
            .filter(|f| broken.contains(&f.path))
            .cloned()
            .collect();
        let remaining = scan_files(&target.root, &recheck, ctl, &cache);
        cache.flush();
        let remaining = remaining?;
        report.repaired_files = broken.len() - remaining.len();
        if !remaining.is_empty() {
            return Err(format!(
                "{} file(s) still failed verification after repair (first: {})",
                remaining.len(),
                remaining[0].path
            ));
        }
    }
    Ok(report)
}

/// Provider dispatch for `verify_game_files`.
pub fn run_verify(
    ctl: &JobCtl,
    game_id: &str,
    repair: bool,
    voice_packs: Option<Vec<String>>,
) -> Result<VerifyReport, String> {
    let exe = super::configured_game_exe(game_id);
    ctl.set_stage("checking", "Fetching file manifest…");
    let target = match provider_for(game_id) {
        Some(Provider::Sophon) => super::sophon::verify_target(ctl, game_id, exe.as_deref(), voice_packs)?,
        Some(Provider::Kuro) => super::kuro::verify_target(ctl, game_id, exe.as_deref())?,
        _ => return Err(format!("Verification is not supported for {game_id}")),
    };
    verify_target(ctl, game_id, target, repair)
}

pub fn summarize(report: &VerifyReport, repair: bool) -> String {
    if report.issues.is_empty() {
        format!("All {} files verified", report.total_files)
    } else if repair {
        format!(
            "Repaired {} of {} broken file(s); {} files verified",
            report.repaired_files,
            report.issues.len(),
            report.total_files
        )
    } else {
        format!(
            "{} missing, {} corrupted of {} files ({} to repair)",
            report.missing_files,
            report.corrupted_files,
            report.total_files,
            format_bytes(report.repair_bytes)
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::game_updater::md5_hex;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_verify_{tag}_{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn fixture() -> (PathBuf, Vec<ManifestFile>) {
        let dir = temp_dir("fixture");
        let good = b"hello halcyon".to_vec();
        let corrupt_expected = b"expected content!".to_vec();
        let short_expected = b"0123456789".to_vec();
        fs::create_dir_all(dir.join("Data/Sub")).unwrap();
        fs::write(dir.join("good.bin"), &good).unwrap();
        // same size as expected, different bytes
        fs::write(dir.join("Data/corrupt.bin"), b"EXPECTED CONTENT!").unwrap();
        fs::write(dir.join("Data/Sub/short.bin"), b"01234").unwrap();
        let files = vec![
            ManifestFile { path: "good.bin".into(), size: good.len() as u64, md5: md5_hex(&good) },
            ManifestFile {
                path: "Data/corrupt.bin".into(),
                size: corrupt_expected.len() as u64,
                md5: md5_hex(&corrupt_expected),
            },
            ManifestFile {
                path: "Data/Sub/short.bin".into(),
                size: short_expected.len() as u64,
                md5: md5_hex(&short_expected),
            },
            ManifestFile { path: "Data/missing.bin".into(), size: 42, md5: "00".repeat(16) },
        ];
        (dir, files)
    }

    #[test]
    fn detects_missing_size_and_hash_mismatch() {
        let (dir, files) = fixture();
        let ctl = JobCtl::standalone("Test", "verify", 4);
        let issues = scan_files(&dir, &files, &ctl, &HashCache::disabled()).unwrap();
        let kinds: Vec<(&str, &str)> = issues.iter().map(|i| (i.path.as_str(), i.kind.as_str())).collect();
        assert_eq!(
            kinds,
            vec![
                ("Data/Sub/short.bin", "size_mismatch"),
                ("Data/corrupt.bin", "hash_mismatch"),
                ("Data/missing.bin", "missing"),
            ]
        );
        let short = issues.iter().find(|i| i.kind == "size_mismatch").unwrap();
        assert_eq!((short.expected_size, short.actual_size), (10, 5));
        let report = build_report("Test", files.len(), issues);
        assert_eq!(report.verified_files, 1);
        assert_eq!(report.missing_files, 1);
        assert_eq!(report.corrupted_files, 2);
        assert_eq!(report.repair_bytes, 17 + 10 + 42);
        let snap = ctl.snapshot();
        assert_eq!(snap.files_done, 4);
        assert_eq!(snap.files_total, 4);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn repair_redownloads_only_broken_files_and_reverifies() {
        let (dir, files) = fixture();
        let calls = Arc::new(AtomicUsize::new(0));
        let calls_in = Arc::clone(&calls);
        let root = dir.clone();
        let repair: RepairFn = Box::new(move |_ctl, paths| {
            calls_in.fetch_add(paths.len(), Ordering::SeqCst);
            assert!(!paths.iter().any(|p| p == "good.bin"));
            for p in paths {
                let content: &[u8] = match p.as_str() {
                    "Data/corrupt.bin" => b"expected content!",
                    "Data/Sub/short.bin" => b"0123456789",
                    _ => continue, // leave missing.bin unrepaired
                };
                fs::write(safe_join(&root, p).unwrap(), content).unwrap();
            }
            Ok(())
        });
        let ctl = JobCtl::standalone("Test", "repair", 4);
        let target = VerifyTarget { root: dir.clone(), files: files.clone(), repair };
        let err = verify_target(&ctl, "Test", target, true).unwrap_err();
        assert!(err.contains("Data/missing.bin"), "{err}");
        assert_eq!(calls.load(Ordering::SeqCst), 3);

        // With every broken file fixed the repair succeeds and reports 3 repaired.
        let fixed: Vec<ManifestFile> = files.into_iter().filter(|f| f.path != "Data/missing.bin").collect();
        fs::write(dir.join("Data/corrupt.bin"), b"EXPECTED CONTENT!").unwrap();
        let root2 = dir.clone();
        let repair2: RepairFn = Box::new(move |_ctl, paths| {
            for p in paths {
                fs::write(safe_join(&root2, p).unwrap(), b"expected content!").unwrap();
            }
            Ok(())
        });
        let ctl2 = JobCtl::standalone("Test", "repair", 4);
        let report = verify_target(
            &ctl2,
            "Test",
            VerifyTarget { root: dir.clone(), files: fixed, repair: repair2 },
            true,
        )
        .unwrap();
        assert_eq!(report.issues.len(), 1);
        assert_eq!(report.repaired_files, 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn hash_cache_skips_rehash_until_file_changes() {
        let dir = temp_dir("cache");
        let data = b"cache me".to_vec();
        fs::write(dir.join("a.bin"), &data).unwrap();
        let cache = HashCache::open(&dir);
        let h1 = cache.md5_of(&dir, "a.bin", None).unwrap();
        assert_eq!(h1, md5_hex(&data));
        cache.flush();
        let reopened = HashCache::open(&dir);
        let meta = fs::metadata(dir.join("a.bin")).unwrap();
        assert_eq!(reopened.lookup("a.bin", &meta), Some(h1));
        std::thread::sleep(std::time::Duration::from_millis(20));
        fs::write(dir.join("a.bin"), b"changed!!").unwrap();
        let meta2 = fs::metadata(dir.join("a.bin")).unwrap();
        assert_eq!(reopened.lookup("a.bin", &meta2), None);
        let _ = fs::remove_dir_all(&dir);
    }
}
