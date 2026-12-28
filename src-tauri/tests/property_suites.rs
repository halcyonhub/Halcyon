//! Property suites (proptest) for Halcyon's pure backend helpers: path containment,
//! PowerShell quoting, clock parsing, and invariants distilled from historical bugs.
//!
//! Deterministic by construction: a fixed RNG seed, no failure-persistence files and 256
//! cases per property. Nothing here touches the network or spawns PowerShell; filesystem
//! use is confined to per-process temp folders that are removed afterwards.

use std::collections::BTreeSet;
use std::fs::{self, File};
use std::io;
use std::path::{Component, Path, PathBuf};

use proptest::prelude::*;
use proptest::test_runner::{RngSeed, TestCaseError, TestRunner};
use serde_json::{json, Value};

use halcyon_lib::bot_config::{
    format_yaml_scalar, parse_onedragon_first_plan, parse_yaml_top_level, update_onedragon_first_plan,
    yaml_set_keys,
};
use halcyon_lib::browser_login::extract_cookie_header;
use halcyon_lib::discord_webhook::{
    self as webhook, canonical_game_key, is_game_muted, quiet_window_contains,
    validate_discord_webhook_url, WebhookConfig,
};
use halcyon_lib::fgo_api::{compute_ap_state, format_friend_code, max_ap_for_level, parse_fgo_input};
use halcyon_lib::game_updater::kuro::{chunk_len, KuroChunk};
use halcyon_lib::game_updater::{
    md5_hex, md5_range_into, md5_range_streaming_with_buf, safe_join, safe_join_leaf,
    stream_range_to_file_with_buf, JobCtl,
};
use halcyon_lib::morimens_api::{extract_morimens_uid, strip_unity_rich_text};
use halcyon_lib::routines::{
    dry_run_routine_sync, RoutineDocument, RoutineEdge, RoutineNode, RoutinePosition,
};
use halcyon_lib::runner::{
    escape_ps_single_quoted, parse_hhmm, parse_semver_tuple, ps_single_quoted, scale_phase_ratio, SemverPre,
};
use halcyon_lib::security::canonical_child_of;
use halcyon_lib::wuwa_api::{compute_convene_banner, parse_convene_url, RawConveneRecord};

fn config() -> ProptestConfig {
    ProptestConfig {
        cases: 256,
        failure_persistence: None,
        rng_seed: RngSeed::Fixed(0x4841_4C43_594F_4E21),
        ..ProptestConfig::default()
    }
}

/// Unique, self-cleaning temp folder for one test.
struct TempDir(PathBuf);

impl TempDir {
    fn new(tag: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("halcyon_prop_{tag}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// Short arbitrary strings that include control characters and astral code points.
fn any_short_string(max: usize) -> impl Strategy<Value = String> {
    prop::collection::vec(any::<char>(), 0..max).prop_map(String::from_iter)
}

/* =====================================================================
   A. PATH CONTAINMENT — security::canonical_child_of, safe_join(_leaf)
===================================================================== */

const DEVICE_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$", "COM0", "COM1", "COM2", "COM3", "COM4", "COM5",
    "COM6", "COM7", "COM8", "COM9", "COM¹", "COM²", "COM³", "LPT0", "LPT1", "LPT2", "LPT3", "LPT4",
    "LPT5", "LPT6", "LPT7", "LPT8", "LPT9", "LPT¹", "LPT²", "LPT³",
];

/// Spec for one untrusted segment: Windows resolves a device name with any extension and
/// strips trailing dots/spaces, so all of these alias something other than a plain child.
fn segment_is_unsafe(seg: &str) -> bool {
    let stem = seg.split('.').next().unwrap_or(seg).trim_end_matches([' ', '.']);
    seg == ".."
        || seg.ends_with('.')
        || seg.ends_with(' ')
        || seg
            .chars()
            .any(|c| (c as u32) < 0x20 || matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*'))
        || DEVICE_NAMES.iter().any(|d| d.eq_ignore_ascii_case(stem))
}

fn device_segment() -> impl Strategy<Value = String> {
    (
        prop::sample::select(DEVICE_NAMES),
        any::<bool>(),
        prop::sample::select(&["", ".txt", ".", " ", " .log", "...", ".tar.gz", "  "][..]),
    )
        .prop_map(|(d, lower, suffix)| {
            let d = if lower { d.to_lowercase() } else { d.to_string() };
            format!("{d}{suffix}")
        })
}

fn safe_segment() -> impl Strategy<Value = String> {
    "[A-Za-z0-9_-]{1,10}(\\.[A-Za-z0-9]{1,4})?".prop_filter("device names are unsafe", |s| !segment_is_unsafe(s))
}

fn hostile_segment() -> impl Strategy<Value = String> {
    prop_oneof![
        3 => prop::sample::select(
            &["..", ".", "...", ".. ", " ..", ". .", "C:", "c:", "C:x", "file:stream", "a::$DATA", "~", ".git"][..]
        )
        .prop_map(String::from),
        3 => device_segment(),
        2 => (
            "[a-z]{0,3}",
            prop::sample::select(&['<', '>', ':', '"', '|', '?', '*', '\0', '\u{1}', '\u{1f}', '\t', '\n'][..]),
            "[a-z]{0,3}"
        )
            .prop_map(|(a, c, b)| format!("{a}{c}{b}")),
        2 => "[a-z]{1,4}[. ]{1,3}",
        4 => safe_segment(),
        1 => any_short_string(6),
    ]
}

fn joined_path(seg: impl Strategy<Value = String>) -> impl Strategy<Value = String> {
    (
        prop::collection::vec((seg, prop::sample::select(&["/", "\\", "//", "\\\\", "/./", "\\.\\"][..])), 0..6),
        prop::sample::select(&["", "", "", "/", "\\", "C:", "C:\\", "\\\\?\\", "\\\\server\\share\\", " ", "./"][..]),
    )
        .prop_map(|(parts, lead)| {
            let mut s = lead.to_string();
            for (i, (seg, sep)) in parts.iter().enumerate() {
                if i > 0 {
                    s.push_str(sep);
                }
                s.push_str(seg);
            }
            s
        })
}

/// `p` is `root` plus at least one plain, safe, normal component.
fn check_strictly_inside(root: &Path, p: &Path) -> Result<(), TestCaseError> {
    prop_assert!(p.starts_with(root), "{} escaped {}", p.display(), root.display());
    let rest: Vec<Component> = p.components().skip(root.components().count()).collect();
    prop_assert!(!rest.is_empty(), "{} resolved to the root itself", p.display());
    for c in rest {
        match c {
            Component::Normal(n) => {
                let n = n.to_str().expect("utf-8 segment");
                prop_assert!(!segment_is_unsafe(n), "unsafe segment {n:?} in {}", p.display());
            }
            other => prop_assert!(false, "non-normal component {other:?} in {}", p.display()),
        }
    }
    Ok(())
}

const LEXICAL_ROOT: &str = r"C:\Games\Root";

proptest! {
    #![proptest_config(config())]

    #[test]
    fn safe_join_never_escapes_root(raw in prop_oneof![3 => joined_path(hostile_segment()), 1 => any_short_string(24)]) {
        let root = Path::new(LEXICAL_ROOT);
        let trimmed = raw.trim();
        let segments: Vec<&str> = trimmed.split(['/', '\\']).filter(|s| !s.is_empty() && *s != ".").collect();
        let must_reject = segments.is_empty()
            || trimmed.starts_with(['/', '\\'])
            || segments.iter().any(|s| segment_is_unsafe(s));
        match safe_join(root, &raw) {
            Ok(p) => {
                prop_assert!(!must_reject, "accepted unsafe {raw:?} -> {}", p.display());
                check_strictly_inside(root, &p)?;
            }
            Err(_) => prop_assert!(must_reject, "rejected safe {raw:?}"),
        }
        match safe_join_leaf(root, &raw) {
            Ok(p) => {
                prop_assert!(!raw.contains(['/', '\\']), "leaf accepted separator in {raw:?}");
                prop_assert_eq!(p.parent(), Some(root));
                check_strictly_inside(root, &p)?;
            }
            Err(_) => prop_assert!(must_reject || raw.contains(['/', '\\'])),
        }
    }

    #[test]
    fn safe_join_accepts_clean_relative_paths(
        segs in prop::collection::vec(safe_segment(), 1..6),
        seps in prop::collection::vec(prop::sample::select(&["/", "\\"][..]), 6),
    ) {
        let root = Path::new(LEXICAL_ROOT);
        let mut raw = String::new();
        let mut expected = root.to_path_buf();
        for (i, s) in segs.iter().enumerate() {
            if i > 0 {
                raw.push_str(seps[i]);
            }
            raw.push_str(s);
            expected.push(s);
        }
        let joined = safe_join(root, &raw).map_err(TestCaseError::fail)?;
        prop_assert_eq!(joined.as_path(), expected.as_path());
        let leaf = safe_join_leaf(root, &segs[0]).map_err(TestCaseError::fail)?;
        let want_leaf = root.join(&segs[0]);
        prop_assert_eq!(leaf.as_path(), want_leaf.as_path());
    }
}

/// Real-filesystem containment: `root` holds `a.txt` and `sub/b.txt`; next to it sit a
/// prefix-sharing sibling (`root_sibling/secret.txt`), `outside.txt` and, where the OS
/// allows it, a junction `root/link` pointing at the sibling.
#[test]
fn canonical_child_of_never_returns_a_path_outside_root() {
    let tmp = TempDir::new("canon");
    let base = &tmp.0;
    let root = base.join("root");
    fs::create_dir_all(root.join("sub")).unwrap();
    fs::create_dir_all(base.join("root_sibling")).unwrap();
    fs::write(root.join("a.txt"), b"a").unwrap();
    fs::write(root.join("sub").join("b.txt"), b"b").unwrap();
    fs::write(base.join("root_sibling").join("secret.txt"), b"s").unwrap();
    fs::write(base.join("outside.txt"), b"o").unwrap();
    #[cfg(windows)]
    let _ = std::process::Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(root.join("link"))
        .arg(base.join("root_sibling"))
        .output();

    let canon_root = fs::canonicalize(&root).unwrap();
    let allowed: BTreeSet<PathBuf> = [root.join("a.txt"), root.join("sub"), root.join("sub").join("b.txt")]
        .iter()
        .map(|p| fs::canonicalize(p).unwrap())
        .collect();

    // Positive controls.
    assert!(canonical_child_of(&root, Path::new("sub/b.txt")).is_ok());
    assert!(canonical_child_of(&root, &root.join("a.txt")).is_ok());
    // Fixed escapes.
    for bad in ["..", ".", "", "../outside.txt", "../root_sibling/secret.txt", "link/secret.txt", "sub/../.."] {
        assert!(canonical_child_of(&root, Path::new(bad)).is_err(), "{bad:?} must be rejected");
    }

    let segment = prop::sample::select(
        &[
            "..", ".", "a.txt", "sub", "b.txt", "root", "root_sibling", "secret.txt", "outside.txt", "link",
            "CON", "NUL", "nul.txt", "AUX", "PRN", "COM1", "LPT1", "a.txt.", "a.txt ", "sub.", "C:", "<x>",
            "a?b", "*",
        ][..],
    );
    let relative = (
        prop::collection::vec((segment, prop::sample::select(&["/", "\\"][..])), 1..6),
        any::<bool>(),
    );
    let base_for_abs = base.clone();
    let candidates = relative.prop_map(move |(parts, abs)| {
        let mut s = String::new();
        for (i, (seg, sep)) in parts.iter().enumerate() {
            if i > 0 {
                s.push_str(sep);
            }
            s.push_str(seg);
        }
        if abs {
            base_for_abs.join(&s)
        } else {
            PathBuf::from(s)
        }
    });

    let mut runner = TestRunner::new(config());
    runner
        .run(&candidates, |user_path| {
            if let Ok(p) = canonical_child_of(&root, &user_path) {
                prop_assert!(p.starts_with(&canon_root) && p != canon_root, "{} escaped", p.display());
                prop_assert!(allowed.contains(&p), "{} -> unexpected {}", user_path.display(), p.display());
            }
            Ok(())
        })
        .unwrap();
}

/* =====================================================================
   B. POWERSHELL QUOTING & CLOCK PARSING
===================================================================== */

fn is_ps_quote(c: char) -> bool {
    matches!(c, '\'' | '\u{2018}' | '\u{2019}' | '\u{201A}' | '\u{201B}')
}

/// Reference model of PowerShell's single-quoted literal scanner: any of the five quote
/// characters opens/closes, two in a row are one literal quote. Returns the decoded value
/// and the remaining text, or `None` for an unterminated literal.
fn read_ps_literal(s: &str) -> Option<(String, &str)> {
    let mut chars = s.char_indices();
    let (_, open) = chars.next()?;
    if !is_ps_quote(open) {
        return None;
    }
    let mut chars = chars.peekable();
    let mut value = String::new();
    while let Some((i, c)) = chars.next() {
        if !is_ps_quote(c) {
            value.push(c);
            continue;
        }
        match chars.peek() {
            Some(&(_, next)) if is_ps_quote(next) => {
                value.push(next);
                chars.next();
            }
            _ => return Some((value, &s[i + c.len_utf8()..])),
        }
    }
    None
}

fn hostile_text() -> impl Strategy<Value = String> {
    prop::collection::vec(
        prop_oneof![
            3 => any::<char>(),
            4 => prop::sample::select(
                &['\'', '\u{2018}', '\u{2019}', '\u{201A}', '\u{201B}', '\r', '\n', '\0', ';', '$', '(', ')', '`', '"', '#', ' ', '\u{7f}', '\u{85}'][..]
            ),
        ],
        0..40,
    )
    .prop_map(String::from_iter)
}

/// Exact-format reference for `runner::parse_hhmm`: `HH:MM`, two ASCII digits per half.
fn runner_hhmm_spec(s: &str) -> Option<String> {
    let t = s.trim();
    let b = t.as_bytes();
    let digits = |i: usize| b[i].is_ascii_digit();
    if b.len() != 5 || b[2] != b':' || !(digits(0) && digits(1) && digits(3) && digits(4)) {
        return None;
    }
    let h = (b[0] - b'0') * 10 + (b[1] - b'0');
    let m = (b[3] - b'0') * 10 + (b[4] - b'0');
    (h <= 23 && m <= 59).then(|| t.to_string())
}

/// Reference for `discord_webhook::parse_hhmm`: exactly one `:`, each half 1–2 ASCII digits.
fn webhook_hhmm_spec(s: &str) -> Option<u32> {
    let (h, m) = s.trim().split_once(':')?;
    let ok = |p: &str| (1..=2).contains(&p.len()) && p.bytes().all(|b| b.is_ascii_digit());
    if !ok(h) || !ok(m) {
        return None;
    }
    let (h, m): (u32, u32) = (h.parse().ok()?, m.parse().ok()?);
    (h < 24 && m < 60).then_some(h * 60 + m)
}

fn clock_like() -> impl Strategy<Value = String> {
    let half = prop_oneof![
        "[0-9]{0,3}",
        prop::sample::select(&["٣", "+1", "-1", " 1", "1 ", "a", "0x1", "²"][..]).prop_map(String::from),
    ];
    let pad = prop::sample::select(&["", "", " ", "\t", "\u{a0}", "\n"][..]);
    (pad.clone(), half.clone(), prop::sample::select(&[":", ":", ":", "::", ";", "：", ""][..]), half, "(:[0-9]{1,2})?", pad)
        .prop_map(|(a, h, sep, m, extra, b)| format!("{a}{h}{sep}{m}{extra}{b}"))
}

proptest! {
    #![proptest_config(config())]

    #[test]
    fn ps_single_quoted_is_one_closed_literal_that_round_trips(s in hostile_text()) {
        let lit = ps_single_quoted(&s);
        let expected: String = s.chars().filter(|c| !c.is_control()).collect();
        prop_assert!(lit.starts_with('\'') && lit.ends_with('\''));
        prop_assert!(!lit.chars().any(char::is_control), "control char survived in {lit:?}");
        let (value, rest) = read_ps_literal(&lit).ok_or_else(|| TestCaseError::fail("unterminated literal"))?;
        prop_assert_eq!(rest, "", "literal closed early: {:?}", lit);
        prop_assert_eq!(value, expected);
        let body = escape_ps_single_quoted(&s);
        prop_assert_eq!(&lit[1..lit.len() - 1], body.as_str());
    }

    #[test]
    fn runner_parse_hhmm_accepts_exactly_two_digit_24h_clock(s in prop_oneof![clock_like(), any_short_string(8)]) {
        prop_assert_eq!(parse_hhmm(&s), runner_hhmm_spec(&s), "input {:?}", s);
    }

    #[test]
    fn webhook_parse_hhmm_accepts_one_or_two_digit_halves(s in prop_oneof![clock_like(), any_short_string(8)]) {
        prop_assert_eq!(webhook::parse_hhmm(&s), webhook_hhmm_spec(&s), "input {:?}", s);
    }
}

#[test]
fn clock_parsers_agree_with_their_specs_exhaustively() {
    // Every `DD:DD` string, and every minute of the day in canonical form.
    for h in 0..100u32 {
        for m in 0..100u32 {
            let s = format!("{h:02}:{m:02}");
            assert_eq!(parse_hhmm(&s), runner_hhmm_spec(&s), "{s}");
            assert_eq!(webhook::parse_hhmm(&s), webhook_hhmm_spec(&s), "{s}");
            let short = format!("{h}:{m}");
            assert_eq!(webhook::parse_hhmm(&short), webhook_hhmm_spec(&short), "{short}");
        }
    }
    for minute in 0..1440u32 {
        let s = format!("{:02}:{:02}", minute / 60, minute % 60);
        assert_eq!(webhook::parse_hhmm(&s), Some(minute));
        assert_eq!(parse_hhmm(&s).as_deref(), Some(s.as_str()));
    }
}

/* =====================================================================
   C1. BROWSER LOGIN — cookie extraction from pasted headers / cURL / fetch
===================================================================== */

fn cookie_value() -> impl Strategy<Value = String> {
    prop::collection::vec(("[A-Za-z_][A-Za-z0-9_]{0,10}", "[A-Za-z0-9_.%-]{1,16}"), 1..5)
        .prop_map(|kv| kv.iter().map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>().join("; "))
}

fn cookie_header_name() -> impl Strategy<Value = &'static str> {
    prop::sample::select(&["Cookie", "cookie", "COOKIE", "CooKie"][..])
}

fn other_header() -> impl Strategy<Value = String> {
    (
        "[A-Za-z][A-Za-z-]{0,14}".prop_filter("not the cookie header", |n| !n.eq_ignore_ascii_case("cookie")),
        "[A-Za-z0-9 ;=/.,*()-]{0,20}",
    )
        .prop_map(|(n, v)| format!("{n}: {v}"))
}

/// Cookie strings over the full RFC 6265 cookie-octet alphabet (shell- and cmd-special
/// characters included), plus an optional RFC-quoted last value.
fn rfc_cookie_value() -> impl Strategy<Value = String> {
    (
        prop::collection::vec(("[A-Za-z_][A-Za-z0-9_]{0,10}", "[A-Za-z0-9_.%&^!|<>()*+/:?@~'=$`{}#\\[\\]-]{1,16}"), 1..5),
        prop::option::of("[A-Za-z0-9%^&!]{0,8}"),
    )
        .prop_map(|(kv, quoted_tail)| {
            let mut pairs: Vec<String> = kv.iter().map(|(k, v)| format!("{k}={v}")).collect();
            if let Some(q) = quoted_tail {
                pairs.push(format!("q=\"{q}\""));
            }
            pairs.join("; ")
        })
}

/// Reference encoder: DevTools' `escapeStringWin` ("Copy as cURL (cmd)").
fn chrome_escape_win(s: &str) -> String {
    let safe = |c: char| c.is_ascii_alphanumeric() || c.is_whitespace() || "_-:=+~'/.,?;()*`".contains(c);
    let crt = s.replace('\\', "\\\\").replace('"', "\\\"");
    let caret: Vec<char> = crt
        .chars()
        .flat_map(|c| if safe(c) { vec![c] } else { vec!['^', c] })
        .collect();
    let mut out = String::new();
    for (i, &c) in caret.iter().enumerate() {
        out.push(c);
        // `%` before an env-var-like character becomes `%^` so cmd cannot expand it.
        if c == '%' && caret.get(i + 1).is_some_and(|n| n.is_ascii_alphanumeric() || *n == '_') {
            out.push('^');
        }
    }
    format!("^\"{}^\"", out.replace("\r\n", "\n").replace('\n', "^\n\n"))
}

/// Reference encoder: DevTools' `escapeStringPosix` ("Copy as cURL (bash)").
fn chrome_escape_posix(s: &str) -> String {
    let special = |c: char| c == '!' || (c as u32) < 0x20 || (0x7f..=0x9f).contains(&(c as u32));
    if !s.chars().any(|c| c == '\'' || special(c)) {
        return format!("'{s}'");
    }
    let mut out = String::from("$'");
    for c in s.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            '\'' => out.push_str("\\'"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            c if special(c) => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('\'');
    out
}

/// One `name` / `value` pair of DevTools' default (two-line) request-header copy.
fn two_line_header() -> impl Strategy<Value = (String, String)> {
    (
        prop_oneof![
            prop::sample::select(&[":authority", ":method", ":path", ":scheme", "accept", "user-agent", "referer"][..])
                .prop_map(String::from),
            "[a-z][a-z-]{0,14}".prop_filter("not the cookie header", |n| !n.eq_ignore_ascii_case("cookie")),
        ],
        "[A-Za-z0-9 ;=/.,*()-]{1,20}",
    )
}

proptest! {
    #![proptest_config(config())]

    #[test]
    fn cookie_extracted_from_cmd_style_curl(
        v in rfc_cookie_value(),
        name in cookie_header_name(),
        use_b in any::<bool>(),
        nl in prop::sample::select(&["\n", "\r\n"][..]),
        exe in prop::sample::select(&["curl", "curl.exe"][..]),
        extra in prop::collection::vec(other_header(), 0..3),
    ) {
        let cont = format!(" ^{nl}  ");
        let mut cmd = format!("{exe} {}", chrome_escape_win("https://bbs-api-os.hoyolab.com/game_record/app/genshin/api/dailyNote?role_id=1&server=os_asia"));
        for h in &extra {
            cmd.push_str(&format!("{cont}-H {}", chrome_escape_win(h)));
        }
        if use_b {
            cmd.push_str(&format!("{cont}-b {}", chrome_escape_win(&v)));
        } else {
            cmd.push_str(&format!("{cont}-H {}", chrome_escape_win(&format!("{name}: {v}"))));
        }
        cmd.push_str(&format!("{cont}--compressed"));
        prop_assert_eq!(extract_cookie_header(&cmd), v, "{}", cmd);
    }

    #[test]
    fn cookie_extracted_from_bash_curl_with_devtools_quoting(
        v in rfc_cookie_value(),
        name in cookie_header_name(),
        use_b in any::<bool>(),
        cont in prop::sample::select(&[" ", " \\\n  ", " \\\r\n  "][..]),
    ) {
        let arg = if use_b { format!("-b {}", chrome_escape_posix(&v)) } else { format!("-H {}", chrome_escape_posix(&format!("{name}: {v}"))) };
        let cmd = format!("curl 'https://www.hoyolab.com/'{cont}-H 'accept: */*'{cont}{arg}{cont}--compressed");
        prop_assert_eq!(extract_cookie_header(&cmd), v, "{}", cmd);
    }

    #[test]
    fn cookie_extracted_from_two_line_devtools_header_copy(
        v in cookie_value(),
        name in prop::sample::select(&["cookie", "Cookie", "cookie:", "COOKIE:"][..]),
        before in prop::collection::vec(two_line_header(), 0..5),
        after in prop::collection::vec(two_line_header(), 0..5),
        crlf in any::<bool>(),
    ) {
        let mut lines = Vec::new();
        for (n, val) in &before {
            lines.push(n.clone());
            lines.push(val.clone());
        }
        lines.push(name.to_string());
        lines.push(v.clone());
        for (n, val) in &after {
            lines.push(n.clone());
            lines.push(val.clone());
        }
        let block = lines.join(if crlf { "\r\n" } else { "\n" });
        prop_assert_eq!(extract_cookie_header(&block), v, "{}", block);
    }

    #[test]
    fn cookie_extracted_from_raw_or_single_header(
        v in cookie_value(),
        name in cookie_header_name(),
        style in 0..4usize,
        pad in prop::sample::select(&["", " ", "  ", "\t"][..]),
        outer in prop::sample::select(&["", " ", "\n", " \t "][..]),
    ) {
        let raw = match style {
            0 => v.clone(),
            1 => format!("{name}:{pad}{v}"),
            2 => format!("\"{v}\""),
            _ => format!("'{v}'"),
        };
        prop_assert_eq!(extract_cookie_header(&format!("{outer}{raw}{outer}")), v);
    }

    #[test]
    fn cookie_extracted_from_multiline_request_headers_in_any_order(
        v in cookie_value(),
        name in cookie_header_name(),
        before in prop::collection::vec(other_header(), 0..5),
        after in prop::collection::vec(other_header(), 0..5),
        request_line in any::<bool>(),
        crlf in any::<bool>(),
        indent in prop::sample::select(&["", "", " ", "    "][..]),
        sep in prop::sample::select(&[" ", "", "  "][..]),
    ) {
        let mut lines = Vec::new();
        if request_line {
            lines.push("GET /api/game_record/note HTTP/2".to_string());
        }
        lines.extend(before);
        lines.push(format!("{name}:{sep}{v}"));
        lines.extend(after);
        let nl = if crlf { "\r\n" } else { "\n" };
        let block = lines.iter().map(|l| format!("{indent}{l}")).collect::<Vec<_>>().join(nl);
        prop_assert_eq!(extract_cookie_header(&block), v);
    }

    #[test]
    fn cookie_extracted_from_bash_style_curl(
        v in cookie_value(),
        name in cookie_header_name(),
        q in prop::sample::select(&['\'', '"'][..]),
        cont in prop::sample::select(&[" ", " \\\n  ", " \\\r\n  "][..]),
        header_flag in prop::sample::select(&["-H", "--header"][..]),
        cookie_flag in prop::sample::select(&["", "-b", "--cookie"][..]),
        exe in prop::sample::select(&["curl", "curl.exe"][..]),
        extra in prop::collection::vec(other_header(), 0..3),
    ) {
        let mut cmd = format!("{exe} {q}https://bbs-api-os.hoyolab.com/game_record/app/genshin/api/dailyNote?role_id=1{q}");
        for h in &extra {
            cmd.push_str(&format!("{cont}{header_flag} {q}{h}{q}"));
        }
        if cookie_flag.is_empty() {
            cmd.push_str(&format!("{cont}{header_flag} {q}{name}: {v}{q}"));
        } else {
            cmd.push_str(&format!("{cont}{cookie_flag} {q}{v}{q}"));
        }
        cmd.push_str(&format!("{cont}--compressed"));
        prop_assert_eq!(extract_cookie_header(&cmd), v);
    }

    #[test]
    fn cookie_extracted_from_copy_as_fetch(
        v in cookie_value(),
        key in prop::sample::select(&["cookie", "Cookie"][..]),
        pos in 0..3usize,
    ) {
        let mut headers = vec![
            "\"accept\": \"application/json\",".to_string(),
            "\"x-rpc-language\": \"en-us\",".to_string(),
        ];
        headers.insert(pos, format!("\"{key}\": \"{v}\","));
        let snippet = format!(
            "fetch(\"https://sg-public-api.hoyolab.com/event/sol/info\", {{\n  \"headers\": {{\n    {}\n  }},\n  \"method\": \"GET\"\n}});",
            headers.join("\n    ")
        );
        prop_assert_eq!(extract_cookie_header(&snippet), v);
    }
}

/* =====================================================================
   C2. ONEDRAGON charge_plan.yml — first-plan parse/update round trip
===================================================================== */

const RESTORE_CHARGE_ENUM: &[&str] = &["不使用", "使用储蓄电量", "使用以太电池", "同时使用储蓄电量和以太电池"];

fn plan_value() -> impl Strategy<Value = String> {
    prop_oneof![
        prop::sample::select(
            &["实战模拟室", "代理人方案培养", "定期清剿", "专业挑战室", "恶名狩猎", "区域巡防", "Combat Simulation", "Notorious Hunt", "基础材料", "击破站场"][..]
        )
        .prop_map(String::from),
        "[A-Za-z\u{4e00}-\u{4e40}][A-Za-z0-9 \u{4e00}-\u{4e40}]{0,8}[A-Za-z0-9\u{4e00}-\u{4e40}]",
    ]
    .prop_filter("YAML null sentinel", |v| !v.eq_ignore_ascii_case("null"))
}

#[derive(Debug, Clone)]
enum Scalar {
    Plain(String),
    Single(String),
    Double(String),
    Null,
    Tilde,
    Missing,
}

impl Scalar {
    fn render(&self) -> Option<String> {
        match self {
            Scalar::Plain(v) => Some(v.clone()),
            Scalar::Single(v) => Some(format!("'{v}'")),
            Scalar::Double(v) => Some(format!("\"{v}\"")),
            Scalar::Null => Some("null".into()),
            Scalar::Tilde => Some("~".into()),
            Scalar::Missing => None,
        }
    }
    fn parsed(&self) -> String {
        match self {
            Scalar::Plain(v) | Scalar::Single(v) | Scalar::Double(v) => v.clone(),
            _ => String::new(),
        }
    }
}

fn scalar() -> impl Strategy<Value = Scalar> {
    prop_oneof![
        4 => plan_value().prop_map(Scalar::Plain),
        2 => plan_value().prop_map(Scalar::Single),
        2 => plan_value().prop_map(Scalar::Double),
        // A `#` inside quotes is data, never a comment.
        1 => plan_value().prop_map(|v| Scalar::Single(format!("{v} # {v}"))),
        1 => plan_value().prop_map(|v| Scalar::Double(format!("{v} #x"))),
        1 => Just(Scalar::Null),
        1 => Just(Scalar::Tilde),
        1 => Just(Scalar::Missing),
    ]
}

/// An optional inline comment after a value: plain, tab-separated, or one containing quotes.
fn inline_comment() -> impl Strategy<Value = &'static str> {
    prop::sample::select(&["", "", "", " # weekly", "\t# note", " #'quoted' \"too\"", "  # 每周"][..])
}

#[derive(Debug, Clone)]
struct ChargePlanDoc {
    text: String,
    expected: (String, String, String),
    restore: String,
    crlf: bool,
}

const SECOND_ITEM_MARK: &str = "SECOND_ITEM_MARK";

fn charge_plan_doc() -> impl Strategy<Value = ChargePlanDoc> {
    (
        (scalar(), scalar(), scalar()),
        (inline_comment(), inline_comment(), inline_comment()),
        Just(vec![
            "tab_name: 训练", "@cat", "@type", "@name", "level: 默认等级", "run_times: 3", "plan_times: 1",
        ])
        .prop_shuffle(),
        prop::sample::select(&[0usize, 2][..]),
        prop::collection::vec((0..9usize, 0..7usize), 0..4),
        prop::sample::select(RESTORE_CHARGE_ENUM),
        any::<bool>(),
        any::<bool>(),
        any::<bool>(),
    )
        .prop_map(|((cat, typ, name), (cc, tc, nc), keys, dash, comments, restore, quote_restore, crlf, trailing_top)| {
            let mut item: Vec<String> = Vec::new();
            for key in keys {
                let line = match key {
                    "@cat" => cat.render().map(|v| format!("category_name: {v}{cc}")),
                    "@type" => typ.render().map(|v| format!("mission_type_name: {v}{tc}")),
                    "@name" => name.render().map(|v| format!("mission_name: {v}{nc}")),
                    other => Some(other.to_string()),
                };
                if let Some(line) = line {
                    item.push(line);
                }
            }
            let pad = " ".repeat(dash);
            let mut lines = vec![
                "# OneDragon charge plan".to_string(),
                "loop: true".to_string(),
                if quote_restore { format!("restore_charge: '{restore}'") } else { format!("restore_charge: {restore}") },
                "plan_list:".to_string(),
            ];
            let first_item_start = lines.len();
            for (i, l) in item.iter().enumerate() {
                lines.push(if i == 0 { format!("{pad}- {l}") } else { format!("{pad}  {l}") });
            }
            // Full-line comments and blank lines anywhere inside the first item.
            for (at, ind) in comments {
                let at = first_item_start + 1 + at.min(item.len().saturating_sub(1));
                lines.insert(at, if ind == 6 { String::new() } else { format!("{}# note {ind}", " ".repeat(ind)) });
            }
            lines.push(format!("{pad}- tab_name: 训练"));
            lines.push(format!("{pad}  category_name: 恶名狩猎"));
            lines.push(format!("{pad}  mission_name: {SECOND_ITEM_MARK}"));
            if trailing_top {
                lines.push("history_list: []".to_string());
            }
            let nl = if crlf { "\r\n" } else { "\n" };
            let mut text = lines.join(nl);
            text.push_str(nl);
            let cat_parsed = cat.parsed();
            ChargePlanDoc {
                text,
                expected: (
                    if cat_parsed.is_empty() { "区域巡防".to_string() } else { cat_parsed },
                    typ.parsed(),
                    name.parsed(),
                ),
                restore: restore.to_string(),
                crlf,
            }
        })
}

proptest! {
    #![proptest_config(config())]

    #[test]
    fn onedragon_first_plan_parses_across_indent_quotes_and_comments(doc in charge_plan_doc()) {
        prop_assert_eq!(parse_onedragon_first_plan(&doc.text), doc.expected.clone(), "{}", doc.text);
    }

    #[test]
    fn onedragon_plan_update_round_trips_and_preserves_restore_charge(
        doc in charge_plan_doc(),
        cat in prop_oneof![plan_value(), Just(String::new())],
        typ in prop_oneof![
            plan_value(),
            Just(String::new()),
            plan_value().prop_map(|v| format!("{v} # {v}")),
            plan_value().prop_map(|v| format!("{v}: x")),
        ],
        name in prop_oneof![plan_value(), Just(String::new()), plan_value().prop_map(|v| format!("#{v}"))],
    ) {
        let updated = update_onedragon_first_plan(&doc.text, &cat, &typ, &name);
        let want_cat = if cat.is_empty() { "区域巡防".to_string() } else { cat.clone() };
        prop_assert_eq!(parse_onedragon_first_plan(&updated), (want_cat, typ, name), "{}", updated);
        let top = parse_yaml_top_level(&updated);
        prop_assert_eq!(top.get("restore_charge").map(String::as_str), Some(doc.restore.as_str()));
        prop_assert_eq!(top.get("loop").map(String::as_str), Some("true"));
        prop_assert!(updated.contains(SECOND_ITEM_MARK), "second plan item lost:\n{}", updated);
        // The file's line endings survive the rewrite: CRLF stays pure CRLF, LF stays LF.
        if doc.crlf {
            prop_assert_eq!(updated.matches('\n').count(), updated.matches("\r\n").count(), "CRLF lost:\n{:?}", updated);
        } else {
            prop_assert!(!updated.contains('\r'), "CR introduced:\n{:?}", updated);
        }
        let nl = if doc.crlf { "\r\n" } else { "\n" };
        prop_assert!(updated.ends_with(nl), "missing final line ending: {:?}", updated);
    }

    /// Both writers together, as `save_onedragon_sync` applies them, keep CRLF intact.
    #[test]
    fn onedragon_save_pipeline_preserves_line_endings(
        doc in charge_plan_doc(),
        restore in prop::sample::select(RESTORE_CHARGE_ENUM),
        cat in plan_value(),
    ) {
        let step1 = yaml_set_keys(&doc.text, &[("loop", "false".to_string()), ("restore_charge", format_yaml_scalar(restore, false))]);
        let step2 = update_onedragon_first_plan(&step1, &cat, "", "");
        let lf_only = step2.replace("\r\n", "");
        if doc.crlf {
            prop_assert!(!lf_only.contains('\n') && !lf_only.contains('\r'), "mixed endings:\n{:?}", step2);
        } else {
            prop_assert!(!step2.contains('\r'));
        }
        let top = parse_yaml_top_level(&step2);
        prop_assert_eq!(top.get("restore_charge").map(String::as_str), Some(restore));
        prop_assert_eq!(parse_onedragon_first_plan(&step2).0, cat);
    }

    #[test]
    fn restore_charge_enum_survives_yaml_set_keys(
        doc in charge_plan_doc(),
        new_restore in prop::sample::select(RESTORE_CHARGE_ENUM),
    ) {
        let updated = yaml_set_keys(&doc.text, &[("restore_charge", format_yaml_scalar(new_restore, false))]);
        let top = parse_yaml_top_level(&updated);
        prop_assert_eq!(top.get("restore_charge").map(String::as_str), Some(new_restore));
        prop_assert_eq!(parse_onedragon_first_plan(&updated), doc.expected.clone());
        prop_assert_eq!(updated.lines().count(), doc.text.lines().count());
        if doc.crlf {
            prop_assert_eq!(updated.matches('\n').count(), updated.matches("\r\n").count(), "line endings mixed");
        }
    }
}

/// Newer OneDragon stages switch through `update_onedragon_first_plan` deterministically:
/// `run_times` resets only on a real stage change, while the nested top-level
/// `area_patrol_double_reward_config` keeps its own stage and `run_times`.
#[test]
fn onedragon_first_plan_switches_reset_run_times_only_when_stage_changes() {
    let doc = |category: &str, stage: &str, run_times: u32| {
        format!(
            "loop: true
restore_charge: 不使用
area_patrol_double_reward_config:
  tab_name: 训练
  category_name: 区域巡防
  mission_type_name: 迅脊与裂爪
  mission_name: null
  level: 默认等级
  auto_battle_config: 全配队通用
  run_times: 4
  plan_times: 1
plan_list:
- tab_name: 训练
  category_name: {0}
  mission_type_name: {1}
  mission_name: null
  level: 默认等级
  auto_battle_config: 全配队通用
  run_times: {2}
  plan_times: 1
- tab_name: 训练
  category_name: 恶名狩猎
  mission_type_name: 新生之结·无名容盏
  mission_name: null
  run_times: 7
  plan_times: 1
",
            category,
            stage,
            run_times,
        )
    };

    const STAGES: [(&str, &str); 3] = [
        ("区域巡防", "扈从与私兵"),
        ("专业挑战室", "复写体·僭越者"),
        ("恶名狩猎", "新生之结·无名容盏"),
    ];
    for (i, &(cat, stage)) in STAGES.iter().enumerate() {
        let (prev_cat, prev_stage) = STAGES[(i + STAGES.len() - 1) % STAGES.len()];
        let switched = update_onedragon_first_plan(&doc(prev_cat, prev_stage, 3), cat, stage, "");
        assert_eq!(
            parse_onedragon_first_plan(&switched),
            (cat.to_string(), stage.to_string(), String::new()),
            "switching {prev_cat}/{prev_stage} -> {cat}/{stage}:\n{switched}"
        );
        assert_eq!(switched, doc(cat, stage, 0), "switch resets first-plan run_times only:\n{switched}");
        let progressed = doc(cat, stage, 5);
        let same = update_onedragon_first_plan(&progressed, cat, stage, "");
        assert_eq!(
            parse_onedragon_first_plan(&same),
            (cat.to_string(), stage.to_string(), String::new()),
            "same stage {cat}/{stage}:\n{same}"
        );
        assert_eq!(same, progressed, "same stage keeps run_times:\n{same}");
    }
}

/* =====================================================================
   C3. RUNNER — semver ordering and phase progress scaling
===================================================================== */

fn version_string() -> impl Strategy<Value = String> {
    let part = prop_oneof![
        4 => (0u64..1000).prop_map(|n| n.to_string()),
        1 => any::<u64>().prop_map(|n| n.to_string()),
        1 => Just("18446744073709551616".to_string()),
        1 => "[0-9]{0,2}[a-z-]{1,4}[0-9]{0,2}",
    ];
    prop_oneof![
        4 => (
            prop::sample::select(&["", "v", "V", " v", "vv"][..]),
            prop::collection::vec(part, 1..6),
            prop::sample::select(&["", "-beta.1", "+build.5", "-rc1", " "][..]),
        )
            .prop_map(|(pre, parts, post)| format!("{pre}{}{post}", parts.join("."))),
        1 => any_short_string(12),
    ]
}

proptest! {
    #![proptest_config(config())]

    #[test]
    fn semver_order_is_a_total_preorder(a in version_string(), b in version_string(), c in version_string()) {
        let (pa, pb, pc) = (parse_semver_tuple(&a), parse_semver_tuple(&b), parse_semver_tuple(&c));
        prop_assert_eq!(pa.cmp(&pa), std::cmp::Ordering::Equal);
        prop_assert_eq!(pa.cmp(&pb), pb.cmp(&pa).reverse());
        if pa <= pb && pb <= pc {
            prop_assert!(pa <= pc);
        }
    }

    #[test]
    fn semver_compares_numerically_not_lexically(
        x in prop::collection::vec(0u64..100_000, 3..=4),
        y in prop::collection::vec(0u64..100_000, 3..=4),
        px in prop::sample::select(&["", "v", "V"][..]),
        py in prop::sample::select(&["", "v", "V"][..]),
    ) {
        let s = |pre: &str, v: &[u64]| format!("{pre}{}", v.iter().map(u64::to_string).collect::<Vec<_>>().join("."));
        let tuple = |v: &[u64]| (v[0], v[1], v[2], v.get(3).copied().unwrap_or(0));
        let key = parse_semver_tuple(&s(px, &x));
        prop_assert_eq!(key.core, tuple(&x));
        prop_assert_eq!(key.pre, SemverPre::Release);
        prop_assert_eq!(
            parse_semver_tuple(&s(px, &x)).cmp(&parse_semver_tuple(&s(py, &y))),
            tuple(&x).cmp(&tuple(&y))
        );
    }

    #[test]
    fn semver_prerelease_sorts_below_its_release_and_above_the_previous_one(
        x in prop::collection::vec(0u64..1000, 3..=4),
        pre in prop::sample::select(&[
            "alpha", "alpha.1", "alpha.beta", "beta", "beta.2", "beta.11", "rc", "rc1", "rc2", "rc10",
            "rc.1", "1", "0.3", "RC1", "preview-2", "dev",
        ][..]),
        build in prop::sample::select(&["", "+build.5", "+sha.0a1b2c"][..]),
        glued in any::<bool>(),
    ) {
        let core = x.iter().map(u64::to_string).collect::<Vec<_>>().join(".");
        let release = parse_semver_tuple(&format!("v{core}"));
        let pre_tag = if glued && pre.starts_with(|c: char| c.is_ascii_alphabetic()) {
            format!("{core}{pre}{build}")
        } else {
            format!("{core}-{pre}{build}")
        };
        let pre_key = parse_semver_tuple(&pre_tag);
        prop_assert!(pre_key < release, "{pre_tag} must sort below {core}");
        prop_assert_eq!(pre_key.core, release.core);
        prop_assert_eq!(&pre_key, &parse_semver_tuple(&pre_tag.split('+').next().unwrap()), "build metadata ignored");
        prop_assert_eq!(&release, &parse_semver_tuple(&format!("{core}{build}")));
        // Any pre-release of a later patch is above this release.
        let mut next = x.clone();
        next[2] += 1;
        let next_core = next.iter().map(u64::to_string).collect::<Vec<_>>().join(".");
        let next_pre = format!("{next_core}-{pre}");
        prop_assert!(parse_semver_tuple(&next_pre) > release, "{} must sort above {}", next_pre, core);
    }
}

#[test]
fn semver_precedence_follows_the_spec_chain() {
    // SemVer 2.0 §11.4 example, plus natural order for unpadded release-candidate counters.
    let chain = [
        "1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2",
        "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0-rc1", "1.0.0-rc2", "1.0.0-rc10", "1.0.0", "1.0.1-alpha",
        "1.0.1", "1.0.1.1",
    ];
    for w in chain.windows(2) {
        assert!(parse_semver_tuple(w[0]) < parse_semver_tuple(w[1]), "{} < {}", w[0], w[1]);
    }
    assert!(parse_semver_tuple("0.6.0-rc1") < parse_semver_tuple("v0.6.0"));
    assert!(parse_semver_tuple("0.6.0rc1") < parse_semver_tuple("0.6.0"));
    assert_eq!(parse_semver_tuple("1.0.0+build.1"), parse_semver_tuple("1.0.0"));
    assert_eq!(parse_semver_tuple("18446744073709551616.0.0").core.0, u64::MAX, "overflow saturates");
}

proptest! {
    #![proptest_config(config())]

    #[test]
    fn phase_ratio_stays_in_band_and_is_monotonic(
        a in any::<u64>(),
        b in any::<u64>(),
        total in prop_oneof![Just(0u64), 1u64..10_000, any::<u64>(), Just(u64::MAX)],
        start in any::<u8>(),
        end in any::<u8>(),
    ) {
        let (lo, hi) = (a.min(b), a.max(b));
        let r_lo = scale_phase_ratio(lo, total, start, end);
        let r_hi = scale_phase_ratio(hi, total, start, end);
        prop_assert!(r_lo <= 100 && r_hi <= 100);
        prop_assert!(r_lo <= r_hi, "not monotonic: {lo}->{r_lo}, {hi}->{r_hi}");
        if total == 0 || end <= start {
            prop_assert_eq!(r_lo, start.min(100));
            prop_assert_eq!(r_hi, start.min(100));
        } else {
            let band = start.min(100)..=end.min(100);
            prop_assert!(band.contains(&r_lo) && band.contains(&r_hi));
            prop_assert_eq!(scale_phase_ratio(0, total, start, end), start.min(100));
            prop_assert_eq!(scale_phase_ratio(total, total, start, end), end.min(100));
            prop_assert_eq!(scale_phase_ratio(u64::MAX, total, start, end), end.min(100));
        }
    }
}

/* =====================================================================
   C4. ROUTINES — dry-run graph walk always terminates within 64 hops
===================================================================== */

const NODE_TYPES: &[&str] = &["trigger", "game", "condition", "action", "mystery", "", "Game"];
const HANDLES: &[Option<&str>] = &[None, Some(""), Some("out"), Some("success"), Some("true"), Some("false"), Some("weird")];

fn node(id: &str, node_type: &str, data: Value) -> RoutineNode {
    RoutineNode {
        id: id.to_string(),
        node_type: node_type.to_string(),
        position: RoutinePosition { x: 0.0, y: 0.0 },
        data,
    }
}

fn edge(i: usize, source: &str, target: &str, handle: Option<&str>) -> RoutineEdge {
    RoutineEdge {
        id: format!("e{i}"),
        source: source.to_string(),
        target: target.to_string(),
        source_handle: handle.map(str::to_string),
        target_handle: None,
        label: None,
    }
}

fn routine(nodes: Vec<RoutineNode>, edges: Vec<RoutineEdge>) -> RoutineDocument {
    RoutineDocument {
        id: "prop".into(),
        name: "prop".into(),
        description: None,
        icon: None,
        color: None,
        is_default: false,
        updated_at: String::new(),
        nodes,
        edges,
    }
}

/// Condition data limited to offline condition kinds (`stamina` would hit HoYoLAB and
/// `bot_ready` scans the disk).
fn offline_node_data() -> impl Strategy<Value = Value> {
    (
        prop::sample::select(&[None, Some("day_of_week"), Some("nonsense"), Some("")][..]),
        prop::collection::vec(0u64..20, 0..4),
        prop::sample::select(&["GenshinImpact", "StarRail", "ZenlessZoneZero"][..]),
    )
        .prop_map(|(kind, days, game)| {
            let mut v = json!({ "weekdays": days, "gameId": game });
            if let Some(k) = kind {
                v["conditionType"] = json!(k);
            }
            v
        })
}

fn random_routine() -> impl Strategy<Value = RoutineDocument> {
    (1usize..100).prop_flat_map(|n| {
        (
            prop::collection::vec((prop::sample::select(NODE_TYPES), offline_node_data(), prop::option::weighted(0.1, 0..n)), n),
            0..=n,
            prop::collection::vec((0..n, prop_oneof![9 => (0..n).prop_map(Some), 1 => Just(None)], prop::sample::select(HANDLES)), 0..3 * n),
            prop::collection::vec(prop::sample::select(HANDLES), n),
            any::<bool>(),
        )
            .prop_map(move |(specs, chain, random_edges, chain_handles, with_trigger)| {
                let ids: Vec<String> = specs
                    .iter()
                    .enumerate()
                    .map(|(i, (_, _, dup))| match dup {
                        Some(j) => format!("n{j}"),
                        None => format!("n{i}"),
                    })
                    .collect();
                let nodes: Vec<RoutineNode> = specs
                    .iter()
                    .enumerate()
                    .map(|(i, (ty, data, _))| {
                        let ty = if i == 0 && with_trigger {
                            "trigger"
                        } else if (1..chain).contains(&i) {
                            "game"
                        } else {
                            *ty
                        };
                        node(&ids[i], ty, data.clone())
                    })
                    .collect();
                let mut edges = Vec::new();
                for i in 1..chain {
                    edges.push(edge(edges.len(), &ids[i - 1], &ids[i], chain_handles[i]));
                }
                for (src, tgt, h) in random_edges {
                    let target = tgt.map_or_else(|| format!("ghost{src}"), |t| ids[t].clone());
                    edges.push(edge(edges.len(), &ids[src], &target, h));
                }
                routine(nodes, edges)
            })
    })
}

proptest! {
    #![proptest_config(config())]

    #[test]
    fn dry_run_terminates_within_64_hops_on_any_graph(doc in random_routine()) {
        let has_trigger = doc.nodes.iter().any(|n| n.node_type == "trigger");
        let all_ids: BTreeSet<String> = doc.nodes.iter().map(|n| n.id.clone()).collect();
        // With duplicate ids the walker resolves an edge target to the first node carrying it.
        let mut node_types: std::collections::BTreeMap<String, String> = std::collections::BTreeMap::new();
        for n in &doc.nodes {
            node_types.entry(n.id.clone()).or_insert_with(|| n.node_type.clone());
        }
        match dry_run_routine_sync(doc) {
            Err(e) => prop_assert!(!has_trigger, "unexpected error {e}"),
            Ok(r) => {
                prop_assert!(has_trigger);
                let walked: Vec<&str> = r.nodes.iter().filter(|x| x.status != "skipped").map(|x| x.node_id.as_str()).collect();
                prop_assert!(walked.len() <= 65, "walked {} nodes", walked.len());
                let unique: BTreeSet<&str> = walked.iter().copied().collect();
                prop_assert_eq!(unique.len(), walked.len(), "a node was visited twice");
                let planned = r.nodes.iter().filter(|x| x.status == "running").count();
                prop_assert!(planned <= 64);
                // Every node id is reported: walked (any type, including an extra trigger or
                // an unknown type passed through) or skipped. Only game nodes are planned.
                let reported: BTreeSet<String> = r.nodes.iter().map(|x| x.node_id.clone()).collect();
                prop_assert_eq!(&reported, &all_ids, "dry-run report is missing node ids");
                for x in &r.nodes {
                    prop_assert!(
                        matches!(x.status.as_str(), "success" | "running" | "skipped"),
                        "unexpected status {:?} for {}", x.status, x.node_id
                    );
                    if x.status == "running" {
                        prop_assert_eq!(node_types[&x.node_id].as_str(), "game");
                    }
                }
            }
        }
    }
}

/// A node of a non-walkable type reached by an edge (an extra trigger, an unknown or empty
/// type) is reported and passed through, as the live run does, so the dry run neither hides
/// it nor stops short of the games after it.
#[test]
fn dry_run_reports_every_node() {
    let doc = routine(
        vec![node("n0", "trigger", json!({})), node("n1", "trigger", json!({}))],
        vec![edge(0, "n0", "n1", None)],
    );
    let r = dry_run_routine_sync(doc).unwrap();
    assert!(r.nodes.iter().any(|x| x.node_id == "n1"), "n1 missing: {:?}", r.nodes);

    for odd in ["trigger", "mystery", "", "Game"] {
        let doc = routine(
            vec![
                node("t", "trigger", json!({})),
                node("x", odd, json!({})),
                node("g", "game", json!({ "gameId": "StarRail" })),
            ],
            vec![edge(0, "t", "x", Some("out")), edge(1, "x", "g", Some("out"))],
        );
        let r = dry_run_routine_sync(doc).unwrap();
        let status = |id: &str| r.nodes.iter().find(|n| n.node_id == id).map(|n| n.status.clone());
        assert_eq!(status("x").as_deref(), Some("success"), "{odd:?}: {:?}", r.nodes);
        assert_eq!(status("g").as_deref(), Some("running"), "{odd:?} must pass through: {:?}", r.nodes);
        assert_eq!(r.nodes.len(), 3, "each node reported once: {:?}", r.nodes);
        assert!(r.summary.contains("StarRail"), "{}", r.summary);
    }
}

#[test]
fn dry_run_caps_long_chains_and_cycles_at_64_hops() {
    for (len, cyclic) in [(10usize, false), (64, false), (65, false), (200, false), (200, true)] {
        let mut nodes = vec![node("t", "trigger", json!({}))];
        let mut edges = vec![edge(0, "t", "g0", Some("out"))];
        for i in 0..len {
            nodes.push(node(&format!("g{i}"), "game", json!({ "gameId": "StarRail" })));
            let next = if i + 1 < len { format!("g{}", i + 1) } else if cyclic { "g0".into() } else { continue };
            edges.push(edge(edges.len(), &format!("g{i}"), &next, Some("success")));
        }
        let r = dry_run_routine_sync(routine(nodes, edges)).unwrap();
        let planned = r.nodes.iter().filter(|x| x.status == "running").count();
        assert_eq!(planned, len.min(64), "len={len} cyclic={cyclic}");
        assert_eq!(r.nodes.len(), len + 1, "every node reported once");
    }
}

/* =====================================================================
   C5. DISCORD WEBHOOK — quiet hours, mute canonicalization, URL validation
===================================================================== */

/// Independent circular formulation: `now` is in `[start, end)` measured clockwise.
fn quiet_spec(start: u32, end: u32, now: u32) -> bool {
    start != end && (now + 1440 - start) % 1440 < (end + 1440 - start) % 1440
}

#[test]
fn quiet_window_matches_circular_spec_for_all_minute_pairs() {
    for start in 0..1440u32 {
        for end in 0..1440u32 {
            for now in [0, 1, 719, 1438, 1439, start, (start + 1439) % 1440, end, (end + 1439) % 1440, (start + end) / 2] {
                assert_eq!(
                    quiet_window_contains(start, end, now),
                    quiet_spec(start, end, now),
                    "start={start} end={end} now={now}"
                );
            }
        }
    }
}

const GAME_ALIASES: &[(&str, &[&str])] = &[
    ("genshinimpact", &["GenshinImpact", "Genshin Impact", "Genshin", "genshin_impact"]),
    ("starrail", &["StarRail", "Honkai: Star Rail", "Star Rail", "HSR"]),
    ("zenlesszonezero", &["ZenlessZoneZero", "Zenless Zone Zero", "ZZZ"]),
    ("endfield", &["Endfield", "Arknights: Endfield", "ArknightsEndfield"]),
    ("arknights", &["Arknights"]),
    ("nikke", &["NIKKE", "Goddess of Victory: NIKKE", "nikke"]),
    ("morimens", &["Morimens"]),
    ("wutheringwaves", &["WutheringWaves", "Wuthering Waves", "WuWa"]),
    ("silverpalace", &["SilverPalace", "Silver Palace", "silver_palace", "silver-palace"]),
    ("fategrandorder", &["FateGrandOrder", "Fate/Grand Order", "FGO"]),
];

fn game_alias() -> impl Strategy<Value = (usize, String)> {
    (0..GAME_ALIASES.len()).prop_flat_map(|g| {
        (
            Just(g),
            prop::sample::select(GAME_ALIASES[g].1),
            prop::sample::select(&[0u8, 1, 2][..]),
            prop::sample::select(&["", " ", "  ", "\t"][..]),
        )
            .prop_map(|(g, alias, case, pad)| {
                let a = match case {
                    0 => alias.to_string(),
                    1 => alias.to_lowercase(),
                    _ => alias.to_uppercase(),
                };
                (g, format!("{pad}{a}{pad}"))
            })
    })
}

proptest! {
    #![proptest_config(config())]

    #[test]
    fn quiet_window_matches_circular_spec(start in 0u32..1440, end in 0u32..1440, now in 0u32..1440) {
        prop_assert_eq!(quiet_window_contains(start, end, now), quiet_spec(start, end, now));
    }

    #[test]
    fn game_mutes_canonicalize_across_aliases(a in game_alias(), b in game_alias()) {
        let (ga, alias_a) = a;
        let (gb, alias_b) = b;
        prop_assert_eq!(canonical_game_key(&alias_a), GAME_ALIASES[ga].0);
        let cfg = WebhookConfig { muted_games: vec![alias_a.clone()], ..WebhookConfig::default() };
        prop_assert_eq!(is_game_muted(&cfg, &alias_b), ga == gb, "muted {:?}, game {:?}", alias_a, alias_b);
        prop_assert!(!is_game_muted(&WebhookConfig::default(), &alias_b));
    }

    #[test]
    fn webhook_url_validation_accepts_and_normalizes_well_formed_urls(
        host in prop::sample::select(&["discord.com", "discordapp.com", "canary.discord.com", "ptb.discord.com"][..]),
        upper in any::<bool>(),
        id in "[0-9]{1,25}",
        token in "[A-Za-z0-9_-]{1,128}",
        slash in any::<bool>(),
        query in prop::collection::vec(
            prop_oneof![
                "[0-9]{1,25}".prop_map(|v| format!("thread_id={v}")),
                prop::sample::select(&["wait=true", "wait=false", "with_components=true", "with_components=false"][..]).prop_map(String::from),
            ],
            0..3,
        ),
    ) {
        let h = if upper { host.to_uppercase() } else { host.to_string() };
        let q = if query.is_empty() { String::new() } else { format!("?{}", query.join("&")) };
        let raw = format!("https://{h}/api/webhooks/{id}/{token}{}{q}", if slash { "/" } else { "" });
        let normalized = validate_discord_webhook_url(&raw).map_err(TestCaseError::fail)?;
        prop_assert_eq!(&normalized, &format!("https://{host}/api/webhooks/{id}/{token}{q}"));
        prop_assert_eq!(validate_discord_webhook_url(&normalized), Ok(normalized.clone()), "not idempotent");
    }

    #[test]
    fn webhook_url_validation_rejects_traversal_and_smuggling(
        id in "[0-9]{1,25}",
        token in "[A-Za-z0-9_-]{1,64}",
        mutation in 0..16usize,
    ) {
        let base = format!("https://discord.com/api/webhooks/{id}/{token}");
        let bad = match mutation {
            0 => format!("https://discord.com/api/webhooks/{id}/../{token}"),
            1 => format!("{base}/.."),
            2 => format!("https://discord.com/api/webhooks/{id}/{token}%2e%2e"),
            3 => format!("https://user@discord.com/api/webhooks/{id}/{token}"),
            4 => format!("https://discord.com:443/api/webhooks/{id}/{token}"),
            5 => format!("{base}#frag"),
            6 => format!("{base}/extra"),
            7 => format!("{base}?redirect=https://evil.example"),
            8 => format!("{base}?thread_id=1&url=http://evil.example"),
            9 => format!("http://discord.com/api/webhooks/{id}/{token}"),
            10 => format!("https://discord.com.evil.example/api/webhooks/{id}/{token}"),
            11 => format!("https://discord.com/api/webhooks/{id}/to ken{token}"),
            12 => format!("https://discord.com/api/webhooks/{id}\\{token}"),
            13 => format!("https://discord.com/api/webhooks/{id}/{token}\u{0}"),
            14 => format!("https://discord.com/api/webhooks/{id}/{token}?thread_id=1&thread_id=abc"),
            _ => format!("https://discord.com/api//webhooks/{id}/{token}"),
        };
        prop_assert!(validate_discord_webhook_url(&bad).is_err(), "accepted {bad:?}");
    }

    #[test]
    fn webhook_url_validation_output_is_always_canonical(raw in prop_oneof![
        any_short_string(80),
        "https://(discord\\.com|evil\\.example)/api/webhooks/[0-9.]{0,4}/[A-Za-z0-9_./%?&=#@-]{0,20}",
    ]) {
        if let Ok(n) = validate_discord_webhook_url(&raw) {
            prop_assert!(n.starts_with("https://") && n.contains("/api/webhooks/"));
            prop_assert!(!n.contains("..") && !n.contains('#') && !n.contains('@'));
            prop_assert!(!n.chars().any(|c| c.is_whitespace() || c.is_control()));
            prop_assert_eq!(validate_discord_webhook_url(&n), Ok(n.clone()));
        }
    }
}

/* =====================================================================
   C6. GAME UPDATER — chunk ranges, MD5 ranges and checked arithmetic
===================================================================== */

fn edge_u64() -> impl Strategy<Value = u64> {
    prop_oneof![
        any::<u64>(),
        0u64..64,
        (0u64..64).prop_map(|d| u64::MAX - d),
        prop::sample::select(&[0u64, 1, u64::MAX / 2, u64::MAX / 2 + 1, u32::MAX as u64, u64::MAX][..]),
    ]
}

/// Deterministic 4 KiB fixture shared by the range properties.
fn fixture_bytes() -> Vec<u8> {
    (0..4096u32).map(|i| (i.wrapping_mul(2_654_435_761) >> 13) as u8).collect()
}

proptest! {
    #![proptest_config(config())]

    #[test]
    fn kuro_chunk_len_rejects_inverted_overflowing_and_out_of_file_ranges(
        start in edge_u64(),
        end in edge_u64(),
        file_size in edge_u64(),
    ) {
        let c = KuroChunk { start, end, md5: String::new() };
        let valid = start <= end && end < file_size;
        match chunk_len(&c, file_size) {
            Ok(len) => {
                prop_assert!(valid, "accepted {start}-{end} in {file_size}");
                prop_assert_eq!(len, end - start + 1);
                prop_assert!(start.checked_add(len).is_some_and(|e| e <= file_size));
            }
            Err(_) => prop_assert!(!valid, "rejected valid {start}-{end} in {file_size}"),
        }
    }
}

#[test]
fn md5_ranges_are_checked_and_never_panic() {
    let tmp = TempDir::new("md5range");
    let data = fixture_bytes();
    let path = tmp.0.join("f.bin");
    fs::write(&path, &data).unwrap();
    let file = File::open(&path).unwrap();
    let len = data.len() as u64;

    let mut runner = TestRunner::new(config());
    let strategy = (
        prop_oneof![0u64..=len + 8, edge_u64()],
        prop_oneof![0u64..=len + 8, edge_u64()],
        1usize..64,
    );
    runner
        .run(&strategy, |(offset, n, buf_len)| {
            let mut buf = vec![0u8; buf_len];
            let res = md5_range_streaming_with_buf(&file, offset, n, &mut buf);
            match offset.checked_add(n) {
                None => prop_assert_eq!(res.map_err(|e| e.kind()), Err(io::ErrorKind::InvalidInput)),
                Some(end) if end <= len => {
                    let want = md5_hex(&data[offset as usize..end as usize]);
                    prop_assert_eq!(res.map_err(|e| e.to_string()), Ok(want.clone()));
                    // `md5_range_into` sizes its buffer from `n`, so it is only exercised on
                    // in-file ranges here (see the review note on unbounded lengths).
                    let mut vbuf = Vec::new();
                    prop_assert_eq!(md5_range_into(&file, offset, n, &mut vbuf).map_err(|e| e.to_string()), Ok(want));
                }
                Some(_) if n == 0 => prop_assert_eq!(res.map_err(|e| e.to_string()), Ok(md5_hex(b""))),
                Some(_) => prop_assert!(res.is_err(), "read past EOF at {offset}+{n}"),
            }
            // Overflowing pairs are rejected before any allocation.
            if offset.checked_add(n).is_none() {
                let mut vbuf = Vec::new();
                prop_assert_eq!(md5_range_into(&file, offset, n, &mut vbuf).map_err(|e| e.kind()), Err(io::ErrorKind::InvalidInput));
            }
            Ok(())
        })
        .unwrap();
}

#[test]
fn stream_range_rejects_inverted_and_overflowing_ranges_before_any_request() {
    let tmp = TempDir::new("streamrange");
    let path = tmp.0.join("f.bin");
    fs::write(&path, b"0123456789").unwrap();
    let file = fs::OpenOptions::new().read(true).write(true).open(&path).unwrap();
    let ctl = JobCtl::standalone("PropTest", "update", 1);
    let invalid = prop_oneof![
        (edge_u64(), edge_u64()).prop_filter_map("inverted", |(a, b)| (a > b).then_some((a, b))),
        edge_u64().prop_map(|s| (s, u64::MAX)),
    ];
    let mut runner = TestRunner::new(config());
    runner
        .run(&invalid, |(start, end)| {
            let started = std::time::Instant::now();
            let mut buf = [0u8; 16];
            let err = stream_range_to_file_with_buf(&ctl, "http://127.0.0.1:9/x", &file, start, end, &mut buf)
                .expect_err("invalid range must be rejected");
            prop_assert!(err.contains("Invalid byte range"), "{err}");
            prop_assert!(started.elapsed() < std::time::Duration::from_millis(200));
            Ok(())
        })
        .unwrap();
}

/* =====================================================================
   C7. FGO — AP regeneration math and friend-code parsing
===================================================================== */

proptest! {
    #![proptest_config(config())]

    #[test]
    fn ap_state_is_bounded_consistent_and_monotonic(
        saved in -10i32..=300,
        max_ap in -5i32..=200,
        updated_at in 0i64..=4_102_444_800,
        d1 in -100_000i64..=2_000_000,
        d2 in 0i64..=2_000_000,
    ) {
        let max_eff = max_ap.max(1);
        let now1 = updated_at + d1;
        let s1 = compute_ap_state(saved, max_ap, updated_at, now1);
        prop_assert_eq!(s1.max_ap, max_eff);
        prop_assert!(s1.current_ap >= 0 && s1.current_ap <= saved.max(max_eff));
        prop_assert_eq!(s1.is_capped, s1.current_ap >= max_eff);
        prop_assert_eq!(s1.is_overflow, saved > max_eff);
        if s1.is_capped {
            prop_assert_eq!((s1.secs_until_next_ap, s1.secs_until_full), (0, 0));
        } else {
            let interval = s1.ap_regen_interval_secs;
            prop_assert!((1..=interval).contains(&s1.secs_until_next_ap));
            prop_assert!(s1.secs_until_full >= s1.secs_until_next_ap);
            prop_assert_eq!(
                s1.secs_until_full,
                i64::from(max_eff - s1.current_ap - 1) * interval + s1.secs_until_next_ap
            );
            // Waiting out the reported time fills the bar exactly then, not a second earlier
            // (only without clock skew: a `now` before `updated_at` counts as no time elapsed).
            if d1 >= 0 {
                prop_assert!(compute_ap_state(saved, max_ap, updated_at, now1 + s1.secs_until_full).is_capped);
                prop_assert!(!compute_ap_state(saved, max_ap, updated_at, now1 + s1.secs_until_full - 1).is_capped);
            }
        }
        let s2 = compute_ap_state(saved, max_ap, updated_at, now1 + d2);
        prop_assert!(s2.current_ap >= s1.current_ap, "AP went down as time passed");
    }

    /// Same invariants over the whole `i64`/`i32` domain (corrupt or hostile saved
    /// timestamps): never a panic in debug or a wrap in release. The test's own arithmetic is
    /// checked/saturating so it cannot overflow either.
    #[test]
    fn ap_state_holds_its_invariants_across_the_full_integer_range(
        saved in prop_oneof![any::<i32>(), Just(i32::MIN), Just(i32::MAX), -5i32..300],
        max_ap in prop_oneof![any::<i32>(), Just(i32::MIN), Just(i32::MAX), -5i32..200],
        updated_at in prop_oneof![any::<i64>(), Just(i64::MIN), Just(i64::MAX), -10i64..10],
        now in prop_oneof![any::<i64>(), Just(i64::MIN), Just(i64::MAX), -10i64..10],
        later in prop_oneof![0i64..=i64::MAX, Just(i64::MAX), 0i64..1_000_000],
    ) {
        let max_eff = max_ap.max(1);
        let s = compute_ap_state(saved, max_ap, updated_at, now);
        prop_assert_eq!(s.max_ap, max_eff);
        prop_assert!(s.current_ap >= 0 && s.current_ap <= saved.max(max_eff));
        prop_assert_eq!(s.is_capped, s.current_ap >= max_eff);
        prop_assert_eq!(s.is_overflow, saved > max_eff);
        if s.is_capped {
            prop_assert_eq!((s.secs_until_next_ap, s.secs_until_full), (0, 0));
        } else {
            let interval = s.ap_regen_interval_secs;
            prop_assert!((1..=interval).contains(&s.secs_until_next_ap));
            prop_assert_eq!(
                s.secs_until_full,
                i64::from(max_eff - s.current_ap - 1) * interval + s.secs_until_next_ap
            );
            if now >= updated_at {
                if let Some(full_at) = now.checked_add(s.secs_until_full) {
                    prop_assert!(compute_ap_state(saved, max_ap, updated_at, full_at).is_capped);
                    prop_assert!(!compute_ap_state(saved, max_ap, updated_at, full_at - 1).is_capped);
                }
            }
        }
        let s2 = compute_ap_state(saved, max_ap, updated_at, now.saturating_add(later));
        prop_assert!(s2.current_ap >= s.current_ap, "AP went down as time passed");
    }

    #[test]
    fn friend_codes_parse_from_any_separator_style_and_rayshift_url(
        digits in "[0-9]{9}",
        sep in prop::sample::select(&["", ",", " ", "-", ", "][..]),
        hint in prop::sample::select(&["NA", "na", "US", "JP", "japan", "CN", "bili", "TW", "KR", "korea", "", "xx"][..]),
        url_region in prop::sample::select(&[None, Some("na"), Some("jp"), Some("CN"), Some("tw"), Some("Kr")][..]),
        scheme in prop::sample::select(&["https://", "http://", "", "https://www."][..]),
        tail in prop::sample::select(&["", "/", "?x=1", "#top", "/profile"][..]),
        pad in prop::sample::select(&["", " ", "\t"][..]),
    ) {
        let region_of = |s: &str| halcyon_lib::fgo_api::normalize_region(s);
        let grouped = format!("{}{sep}{}{sep}{}", &digits[0..3], &digits[3..6], &digits[6..9]);
        prop_assert_eq!(
            parse_fgo_input(hint, &format!("{pad}{grouped}{pad}")),
            Ok((region_of(hint), digits.clone()))
        );
        let formatted = format_friend_code(&grouped);
        prop_assert_eq!(formatted.len(), 11);
        prop_assert_eq!(formatted.replace(',', ""), digits.clone());

        let path = match url_region { Some(r) => format!("{r}/{digits}"), None => digits.clone() };
        let url = format!("{pad}{scheme}rayshift.io/{path}{tail}{pad}");
        let want_region = url_region.map_or_else(|| region_of(hint), region_of);
        prop_assert_eq!(parse_fgo_input(hint, &url), Ok((want_region, digits)));
    }

    #[test]
    fn fgo_input_parsing_never_panics_and_only_yields_nine_digit_codes(
        hint in any_short_string(6),
        raw in prop_oneof![any_short_string(40), "(https://)?rayshift\\.io/[a-z0-9/?#, ]{0,24}"],
    ) {
        if let Ok((region, code)) = parse_fgo_input(&hint, &raw) {
            prop_assert!(["NA", "JP", "CN", "TW", "KR"].contains(&region.as_str()));
            prop_assert!(code.is_empty() || (code.len() == 9 && code.bytes().all(|b| b.is_ascii_digit())));
        }
    }
}

#[test]
fn max_ap_table_is_positive_and_monotonic() {
    let mut prev = 0;
    for level in 1..=210i64 {
        let ap = max_ap_for_level(level);
        assert!(ap > 0, "level {level}");
        assert!(ap >= prev, "max AP drops at level {level}");
        prev = ap;
    }
    assert_eq!(max_ap_for_level(i64::MIN), max_ap_for_level(0));
    assert_eq!(max_ap_for_level(i64::MAX), max_ap_for_level(200));
}

/* =====================================================================
   C8. MORIMENS — UID extraction and Unity rich-text stripping
===================================================================== */

#[derive(Debug, Clone)]
enum RichPart {
    Text(String),
    Color { tag: String, normalized: Option<String> },
    Other(String),
}

fn rich_part() -> impl Strategy<Value = RichPart> {
    let hex = |n: usize| proptest::string::string_regex(&format!("[0-9a-fA-F]{{{n}}}")).unwrap();
    prop_oneof![
        4 => "[A-Za-z0-9 \u{4e00}-\u{4e40}]{1,6}".prop_map(RichPart::Text),
        2 => (prop_oneof![hex(3), hex(6), hex(8), "[0-9a-fA-F]{1,2}", "[0-9a-fA-F]{4,5}", "[g-z]{3}"],
              prop::sample::select(&["#", "color=#", "COLOR=#"][..]),
              prop::sample::select(&["", " "][..]))
            .prop_map(|(h, prefix, sp)| {
                let normalized = if !h.chars().all(|c| c.is_ascii_hexdigit()) {
                    None
                } else {
                    match h.len() {
                        3 => {
                            let c: Vec<char> = h.chars().collect();
                            Some(format!("#{0}{0}{1}{1}{2}{2}", c[0], c[1], c[2]))
                        }
                        6 | 8 => Some(format!("#{}", &h[..6])),
                        _ => None,
                    }
                };
                RichPart::Color { tag: format!("<{sp}{prefix}{h}{sp}>"), normalized }
            }),
        2 => prop::sample::select(&["</color>", "<b>", "</b>", "<i>", "<size=24>", "</size>", "<>"][..])
            .prop_map(|t| RichPart::Other(t.to_string())),
    ]
}

proptest! {
    #![proptest_config(config())]

    #[test]
    fn unity_rich_text_strips_every_tag_and_reports_the_first_valid_color(
        parts in prop::collection::vec(rich_part(), 0..10),
        outer in prop::sample::select(&["", " ", "  "][..]),
    ) {
        let mut raw = String::from(outer);
        let mut text = String::new();
        let mut color: Option<String> = None;
        for p in &parts {
            match p {
                RichPart::Text(t) => {
                    raw.push_str(t);
                    text.push_str(t);
                }
                RichPart::Color { tag, normalized } => {
                    raw.push_str(tag);
                    if color.is_none() {
                        color = normalized.clone();
                    }
                }
                RichPart::Other(t) => raw.push_str(t),
            }
        }
        raw.push_str(outer);
        let (name, got_color) = strip_unity_rich_text(&raw);
        let want = if text.trim().is_empty() { raw.trim().to_string() } else { text.trim().to_string() };
        prop_assert_eq!(name, want);
        prop_assert_eq!(got_color, color);
    }

    #[test]
    fn unity_rich_text_never_leaves_a_closed_tag(raw in prop_oneof![any_short_string(30), "[<>#a-f0-9 =/]{0,30}"]) {
        let (name, _) = strip_unity_rich_text(&raw);
        if name != raw.trim() {
            if let Some(lt) = name.find('<') {
                prop_assert!(!name[lt..].contains('>'), "tag survived in {name:?}");
            }
        }
    }

    #[test]
    fn morimens_uid_extracted_from_plain_ids_and_eremora_urls(
        uid in "[0-9]{5,16}",
        style in 0..4usize,
        tail in prop::sample::select(&["", "/", "/challenges/dzone", "?tab=1"][..]),
        pad in prop::sample::select(&["", " ", "\n"][..]),
    ) {
        let raw = match style {
            0 => uid.clone(),
            1 => format!("https://eremora.com/u/{uid}{tail}"),
            2 => format!("eremora.com/u/{uid}{tail}"),
            _ => format!("UID: {uid}"),
        };
        prop_assert_eq!(extract_morimens_uid(&format!("{pad}{raw}{pad}")), Ok(uid));
    }

    #[test]
    fn morimens_uid_is_always_digits(raw in prop_oneof![
        any_short_string(30),
        "(https://eremora\\.com)?/u/[0-9a-z]{0,12}",
        "(https://eremora\\.com)?/u/[0-9]{0,40}(/[a-z0-9]{0,6})?(\\?r=[0-9]{0,9})?",
        "[0-9 ]{0,40}",
    ]) {
        if let Ok(uid) = extract_morimens_uid(&raw) {
            prop_assert!((5..=16).contains(&uid.len()) && uid.bytes().all(|b| b.is_ascii_digit()), "{uid:?}");
        }
    }

    /// A profile link yields exactly the digit run after `/u/` when it is 5..=16 long, and an
    /// error otherwise, never digits gathered from the host, path or query.
    #[test]
    fn morimens_url_uid_is_the_bounded_digit_run_after_u(
        digits in "[0-9]{0,40}",
        host in prop::sample::select(&["https://eremora.com", "eremora.com", "http://www.eremora.com", "https://eremora.com:443", ""][..]),
        tail in prop::sample::select(&["", "/", "?ref=123456", "/challenges/9999999", "#top"][..]),
    ) {
        let res = extract_morimens_uid(&format!("{host}/u/{digits}{tail}"));
        if (5..=16).contains(&digits.len()) {
            prop_assert_eq!(res, Ok(digits));
        } else {
            prop_assert!(res.is_err(), "{:?} accepted for a {}-digit /u/ run", res, digits.len());
        }
    }
}

/* =====================================================================
   C9. WUTHERING WAVES — Convene URL parsing and pity invariants
===================================================================== */

const KNOWN_SERVERS: &[(&str, &str)] = &[
    ("591d6af3a3090d8ea00d8f86cf6d7501", "America"),
    ("86d52186155b148b5c138ceb41be9650", "Asia"),
    ("6eb2a235b30d05efd77bedb5cf60999e", "Europe"),
    ("919752ae5ea09c1ced910dd668a63ffb", "HMT"),
    ("10cd7254d57e58ae560b15d51e34b4c8", "SEA"),
];

fn percent_encode_some(s: &str, mask: u64) -> String {
    s.bytes()
        .enumerate()
        .map(|(i, b)| if (mask >> (i % 64)) & 1 == 1 { format!("%{b:02X}") } else { (b as char).to_string() })
        .collect()
}

proptest! {
    #![proptest_config(config())]

    #[test]
    fn convene_url_parses_in_any_param_order_and_encoding(
        server in prop_oneof![prop::sample::select(KNOWN_SERVERS).prop_map(|(id, r)| (id.to_string(), r.to_string())),
                              "[0-9a-f]{32}".prop_map(|id| (id, "Global".to_string()))],
        player_id in "[0-9]{1,12}",
        record_id in "[a-z0-9]{1,32}",
        lang in prop::option::of(prop::sample::select(&["en", "ja", "zh-Hans", "ko", "de"][..])),
        mask in any::<u64>(),
        extra in prop::collection::vec(prop::sample::select(&["gacha_id=100001", "gacha_type=1", "svr_area=global", "foo="][..]), 0..3),
        base in prop::sample::select(&[
            "https://aki-gm-resources-oversea.aki-game.net/aki/gacha/index.html#/record?",
            "https://aki-gm-resources.aki-game.com/aki/gacha/index.html#/record?",
            // A real query before the fragment, and parameters in a plain query.
            "https://aki-gm-resources-oversea.aki-game.net/aki/gacha/index.html?v=2#/record?",
            "https://aki-gm-resources.aki-game.com/aki/gacha/index.html?platform=PC&v=1.4#/record?",
            "https://aki-gm-resources-oversea.aki-game.net/aki/gacha/record?",
        ][..]),
        wrap in prop::sample::select(&["", "\"", "'"][..]),
        order in Just((0..7usize).collect::<Vec<_>>()).prop_shuffle(),
    ) {
        let (svr_id, region) = server;
        let mut params = vec![
            format!("svr_id={}", percent_encode_some(&svr_id, mask)),
            format!("player_id={}", percent_encode_some(&player_id, mask.rotate_left(17))),
            format!("record_id={}", percent_encode_some(&record_id, mask.rotate_left(33))),
        ];
        if let Some(l) = lang {
            params.push(format!("lang={l}"));
        }
        params.extend(extra.iter().map(|s| s.to_string()));
        let ordered: Vec<&String> = order.iter().filter_map(|&i| params.get(i)).collect();
        let url = format!(" {wrap}{base}{}{wrap} ", ordered.iter().map(|s| s.as_str()).collect::<Vec<_>>().join("&"));
        let p = parse_convene_url(&url).map_err(TestCaseError::fail)?;
        prop_assert_eq!(p.server_id, svr_id);
        prop_assert_eq!(p.player_id, player_id);
        prop_assert_eq!(p.record_id, record_id);
        prop_assert_eq!(p.lang, lang.unwrap_or("en"));
        prop_assert_eq!(p.region, region);
    }

    #[test]
    fn convene_url_parsing_never_panics(raw in prop_oneof![any_short_string(60), "[a-z:/#?&=%0-9_]{0,60}"]) {
        if let Ok(p) = parse_convene_url(&raw) {
            prop_assert!(!p.player_id.is_empty() && !p.record_id.is_empty() && !p.server_id.is_empty());
        }
    }

    #[test]
    fn convene_pity_counts_are_conserved_and_within_hard_pity(
        (hard, segments, trailing) in prop::sample::select(&[50u32, 70, 80][..]).prop_flat_map(|hard| {
            let run = prop::collection::vec(any::<bool>(), 0..hard as usize);
            (Just(hard), prop::collection::vec(run.clone(), 0..6), run)
        }),
    ) {
        // Chronological history: each segment is its non-5★ pulls (true = 4★) then a 5★.
        let mut chrono: Vec<u32> = Vec::new();
        let mut five_pities = Vec::new();
        for seg in &segments {
            chrono.extend(seg.iter().map(|&four| if four { 4 } else { 3 }));
            chrono.push(5);
            five_pities.push(seg.len() as u32 + 1);
        }
        chrono.extend(trailing.iter().map(|&four| if four { 4 } else { 3 }));
        let newest_first: Vec<RawConveneRecord> = chrono
            .iter()
            .enumerate()
            .rev()
            .map(|(i, &q)| RawConveneRecord {
                name: format!("pull{i}"),
                resource_id: i as i64,
                resource_type: "Resonators".into(),
                quality: q,
                time: format!("t{i:05}"),
            })
            .collect();
        let b = compute_convene_banner(1, "Featured", hard, &newest_first);
        prop_assert_eq!(b.total_pulls as usize, chrono.len());
        prop_assert_eq!(b.pity_5, trailing.len() as u32);
        prop_assert!(b.pity_5 < hard && b.pity_4 <= b.pity_5);
        let got: Vec<u32> = b.five_stars.iter().rev().map(|p| p.pity).collect();
        prop_assert_eq!(&got, &five_pities);
        prop_assert!(got.iter().all(|&p| (1..=hard).contains(&p)));
        prop_assert_eq!(got.iter().sum::<u32>() + b.pity_5, b.total_pulls, "every pull counted exactly once");
        match b.avg_pity_5 {
            None => prop_assert!(got.is_empty()),
            Some(avg) => {
                let (lo, hi) = (*got.iter().min().unwrap() as f64, *got.iter().max().unwrap() as f64);
                prop_assert!(avg >= lo - 0.05 && avg <= hi + 0.05, "avg {avg} outside [{lo}, {hi}]");
            }
        }
        prop_assert_eq!(b.recent_pulls.len(), chrono.len().min(50));
        if let Some(first) = b.recent_pulls.first() {
            prop_assert_eq!(&first.name, &format!("pull{}", chrono.len() - 1), "recent pulls are newest-first");
        }
    }
}

/* =====================================================================
   REGRESSIONS — counterexamples first found while writing these suites (each was a
   `#[ignore]`d known gap until its owning module was fixed). Kept as fixed, readable cases
   next to the broader properties above that now cover the same ground.
===================================================================== */

/// Chrome's "Copy as cURL (cmd)" wraps every argument as `^"…^"`; the cookie header used to
/// be missed and the whole command came back as the "cookie".
#[test]
fn gap_cookie_from_cmd_style_curl() {
    let cmd = "curl ^\"https://www.hoyolab.com/^\" ^\n  -H ^\"accept: */*^\" ^\n  -H ^\"cookie: ltuid_v2=1; ltoken_v2=2^\" ^\n  --compressed";
    assert_eq!(extract_cookie_header(cmd), "ltuid_v2=1; ltoken_v2=2");
}

/// DevTools' non-raw "Request Headers" copy puts each name and value on separate lines.
#[test]
fn gap_cookie_from_two_line_devtools_copy() {
    let block = "accept\n*/*\ncookie\nltuid_v2=1; ltoken_v2=2\nuser-agent\nMozilla/5.0";
    assert_eq!(extract_cookie_header(block), "ltuid_v2=1; ltoken_v2=2");
}

/// The `/u/` branch has the same 5..=16 bound as the raw-digits branch.
#[test]
fn gap_morimens_url_uid_is_length_bounded() {
    let long = "1".repeat(40);
    assert!(extract_morimens_uid(&format!("https://eremora.com/u/{long}")).is_err());
}

/// `now - updated_at` was raw `i64` arithmetic: corrupt timestamps overflowed (a panic in
/// debug builds, a silent wrap in release).
#[test]
fn gap_ap_state_extreme_timestamps() {
    let s = compute_ap_state(10, 140, i64::MIN, i64::MAX);
    assert!(s.current_ap <= 140);
    assert!(s.is_capped);
    let skewed = compute_ap_state(10, 140, i64::MAX, i64::MIN);
    assert_eq!(skewed.current_ap, 10, "a clock behind the save counts as no time elapsed");
}

/// Inline `# comments` after a plan value were kept as part of the value.
#[test]
fn gap_onedragon_inline_comment() {
    let doc = "plan_list:\n- tab_name: 训练\n  category_name: 实战模拟室 # weekly\n  mission_type_name: 基础材料\n";
    assert_eq!(parse_onedragon_first_plan(doc).0, "实战模拟室");
}

/// A pre-release suffix was ignored, so `0.6.0-rc1` -> `0.6.0` was not offered as an update.
#[test]
fn gap_semver_prerelease_to_release() {
    assert!(parse_semver_tuple("0.6.0") > parse_semver_tuple("0.6.0-rc1"));
}

/// A real query before the `#/record?` fragment used to swallow the first fragment parameter.
#[test]
fn gap_convene_url_with_query_before_fragment() {
    let url = "https://aki-gm-resources-oversea.aki-game.net/aki/gacha/index.html?v=2#/record?svr_id=591d6af3a3090d8ea00d8f86cf6d7501&player_id=1&record_id=r";
    let p = parse_convene_url(url).expect("query before the fragment");
    assert_eq!((p.server_id.as_str(), p.player_id.as_str(), p.record_id.as_str()), ("591d6af3a3090d8ea00d8f86cf6d7501", "1", "r"));
}
