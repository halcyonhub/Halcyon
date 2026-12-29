//! Run `cargo kani --lib --harness kani_proofs` here. Compile the production modules
//! directly so verification needs neither the desktop app nor its build script.

#[path = "../../src/game_updater/kuro/chunk_range.rs"]
pub mod chunk_range;
#[path = "../../src/runner/phase_ratio.rs"]
pub mod phase_ratio;
#[path = "../../src/game_updater/safe_path.rs"]
pub mod safe_path;

#[cfg(kani)]
mod kani_proofs {
    use super::chunk_range::chunk_len_checked;
    use super::safe_path::validate_rel_path;
    use super::phase_ratio::scale_phase_ratio;

    /// Band-clamping and monotonicity over bounded 4-bit `done`/`total` (so CBMC's SAT solver
    /// verifies two symbolic divisions in <1s; full `u8` band + `u64::MAX` overflow-freedom is
    /// covered by `scale_phase_ratio_u64_boundaries_no_overflow`).
    #[kani::proof]
    fn scale_phase_ratio_stays_in_band() {
        let done: u8 = kani::any();
        let total: u8 = kani::any();
        let start: u8 = kani::any();
        let end: u8 = kani::any();
        kani::assume(done <= 15 && total <= 15);
        kani::assume(start <= 105 && end <= 105);
        let r = scale_phase_ratio(u64::from(done), u64::from(total), start, end);
        assert!(r <= 100);
        if total > 0 && end > start {
            assert!(r >= start.min(100) && r <= end.min(100));
            let done2: u8 = kani::any();
            kani::assume(done2 <= 15 && done2 >= done);
            assert!(scale_phase_ratio(u64::from(done2), u64::from(total), start, end) >= r);
        }
    }

    /// Overflow-freedom and band bounds at extreme `u64` boundaries for all `(start, end)`.
    #[kani::proof]
    fn scale_phase_ratio_u64_boundaries_no_overflow() {
        fn check_pair(done: u64, total: u64, start: u8, end: u8) {
            let r = scale_phase_ratio(done, total, start, end);
            assert!(r <= 100);
            if total > 0 && end > start {
                assert!(r >= start.min(100) && r <= end.min(100));
            }
        }

        let start: u8 = kani::any();
        let end: u8 = kani::any();
        check_pair(0, 0, start, end);
        check_pair(u64::MAX, 0, start, end);
        check_pair(0, u64::MAX, start, end);
        check_pair(u64::MAX - 1, u64::MAX, start, end);
        check_pair(u64::MAX, u64::MAX, start, end);
        check_pair(u64::MAX, u64::MAX - 1, start, end);
    }

    #[kani::proof]
    #[kani::unwind(6)]
    fn safe_join_stays_under_root() {
        let bytes: [u8; 4] = kani::any();
        kani::assume(bytes.iter().all(|b| b.is_ascii()));
        let raw = std::str::from_utf8(&bytes).unwrap();
        let mut emitted = 0usize;
        if let Ok(depth) = validate_rel_path(raw, |seg| {
            let b = seg.as_bytes();
            assert!(!b.is_empty() && b != b"." && b != b"..");
            assert!(!b.iter().any(|&c| {
                c < 0x20 || matches!(c, b'/' | b'\\' | b':' | b'<' | b'>' | b'"' | b'|' | b'?' | b'*')
            }));
            assert!(!seg.ends_with('.') && !seg.ends_with(' '));
            let mut stem_end = 0;
            while stem_end < b.len() && b[stem_end] != b'.' {
                stem_end += 1;
            }
            while stem_end > 0 && (b[stem_end - 1] == b' ' || b[stem_end - 1] == b'.') {
                stem_end -= 1;
            }
            let stem = &b[..stem_end];
            if stem.len() == 3 {
                let u = [
                    stem[0].to_ascii_uppercase(),
                    stem[1].to_ascii_uppercase(),
                    stem[2].to_ascii_uppercase(),
                ];
                assert!(!matches!(&u, b"CON" | b"PRN" | b"AUX" | b"NUL"));
            }
            emitted += 1;
        }) {
            assert!(depth >= 1 && depth == emitted);
            let trimmed = raw.trim_ascii();
            assert!(!trimmed.starts_with('/') && !trimmed.starts_with('\\'));
        }
    }

    /// Full 64-bit proof over `chunk_len_checked` (the allocation-free core of `chunk_len`,
    /// avoiding `format!` / `u64::fmt` loops on the `Err` path that hang CBMC).
    #[kani::proof]
    fn chunk_len_has_no_overflow() {
        let start: u64 = kani::any();
        let end: u64 = kani::any();
        let size: u64 = kani::any();
        match chunk_len_checked(start, end, size) {
            Ok(len) => {
                assert!(len >= 1);
                assert!(start <= end);
                assert!(end < size);
                assert!(start.checked_add(len).is_some_and(|e| e <= size));
            }
            Err(_) => {
                assert!(start > end || end >= size);
            }
        }
    }
}
