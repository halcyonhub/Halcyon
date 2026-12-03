//! IPC contract parity between the three places a backend command name lives:
//!
//! 1. `src/lib.rs` — `tauri::generate_handler![...]`, what the desktop window can `invoke`;
//! 2. `src/web_bridge.rs` — the `match cmd { .. }` in `dispatch_command`, what browser mode
//!    (`POST /api/<cmd>`) can reach;
//! 3. `../src/lib/tauri.ts` — every `callBackend(..)` / `invoke(..)` the frontend makes.
//!
//! The contract: every frontend command is registered with Tauri AND routed by the bridge,
//! and every Tauri command has a bridge arm (implemented, a no-op, or an explicit
//! desktop-only error), so browser mode never falls through to "Unknown Halcyon bridge
//! command" for something the desktop app supports.
//!
//! The sources are read as text and tokenized by a small hand-written lexer (comments,
//! strings, raw strings, char literals, template and regex literals), so commented-out calls
//! and string contents never count as commands.

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;

fn read_source(rel: &str) -> String {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(rel);
    std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("cannot read {}: {e}", path.display()))
}

/* =====================================================================
   LEXERS
===================================================================== */

#[derive(Clone, Debug, PartialEq)]
enum Tok {
    Ident(String),
    /// A string literal's text between its quotes (escapes left as written).
    Str(String),
    /// `=>`, `::`, `->` or a single punctuation character.
    Punct(String),
    /// Numbers, char and byte literals, lifetimes, template and regex literals.
    Other,
}

fn is_ident_start(c: char) -> bool {
    c.is_alphabetic() || c == '_'
}

fn is_ident_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

/// Scans a quoted string starting at the opening quote `s[i]`; returns (content, index after).
fn scan_quoted(s: &[char], i: usize) -> (String, usize) {
    let quote = s[i];
    let mut j = i + 1;
    let mut out = String::new();
    while j < s.len() && s[j] != quote {
        if s[j] == '\\' && j + 1 < s.len() {
            out.push(s[j]);
            j += 1;
        }
        out.push(s[j]);
        j += 1;
    }
    assert!(j < s.len(), "unterminated string literal");
    (out, j + 1)
}

fn push_punct(s: &[char], i: usize, toks: &mut Vec<Tok>) -> usize {
    let two: String = s[i..(i + 2).min(s.len())].iter().collect();
    if matches!(two.as_str(), "=>" | "::" | "->") {
        toks.push(Tok::Punct(two));
        i + 2
    } else {
        toks.push(Tok::Punct(s[i].to_string()));
        i + 1
    }
}

fn skip_number(s: &[char], mut j: usize) -> usize {
    while j < s.len() && (is_ident_char(s[j]) || (s[j] == '.' && s.get(j + 1).is_some_and(|c| c.is_ascii_digit()))) {
        j += 1;
    }
    j
}

fn lex_rust(src: &str) -> Vec<Tok> {
    let s: Vec<char> = src.chars().collect();
    let mut toks = Vec::new();
    let mut i = 0;
    while i < s.len() {
        let c = s[i];
        let next = s.get(i + 1).copied();
        if c.is_whitespace() {
            i += 1;
        } else if c == '/' && next == Some('/') {
            while i < s.len() && s[i] != '\n' {
                i += 1;
            }
        } else if c == '/' && next == Some('*') {
            // Rust block comments nest.
            let mut depth = 0;
            loop {
                assert!(i + 1 < s.len(), "unterminated block comment");
                if s[i] == '/' && s[i + 1] == '*' {
                    depth += 1;
                    i += 2;
                } else if s[i] == '*' && s[i + 1] == '/' {
                    depth -= 1;
                    i += 2;
                    if depth == 0 {
                        break;
                    }
                } else {
                    i += 1;
                }
            }
        } else if c == '"' {
            let (text, end) = scan_quoted(&s, i);
            toks.push(Tok::Str(text));
            i = end;
        } else if c == '\'' {
            // Char literal ('x', '\'', '\u{..}') or a lifetime ('a).
            if next == Some('\\') {
                let mut j = i + 2;
                while j < s.len() && s[j] != '\'' {
                    j += if s[j] == '\\' { 2 } else { 1 };
                }
                i = j + 1;
            } else if s.get(i + 2) == Some(&'\'') {
                i += 3;
            } else {
                i += 1;
                while i < s.len() && is_ident_char(s[i]) {
                    i += 1;
                }
            }
            toks.push(Tok::Other);
        } else if is_ident_start(c) {
            let mut j = i;
            while j < s.len() && is_ident_char(s[j]) {
                j += 1;
            }
            let ident: String = s[i..j].iter().collect();
            let after = s.get(j).copied();
            if matches!(ident.as_str(), "r" | "br" | "cr") && matches!(after, Some('"') | Some('#')) {
                let mut k = j;
                while s.get(k) == Some(&'#') {
                    k += 1;
                }
                let hashes = k - j;
                assert_eq!(s.get(k), Some(&'"'), "malformed raw string");
                let start = k + 1;
                let mut end = start;
                loop {
                    assert!(end < s.len(), "unterminated raw string");
                    if s[end] == '"' && (0..hashes).all(|h| s.get(end + 1 + h) == Some(&'#')) {
                        break;
                    }
                    end += 1;
                }
                toks.push(Tok::Str(s[start..end].iter().collect()));
                i = end + 1 + hashes;
            } else if matches!(ident.as_str(), "b" | "c") && after == Some('"') {
                let (text, end) = scan_quoted(&s, j);
                toks.push(Tok::Str(text));
                i = end;
            } else if ident == "b" && after == Some('\'') {
                i = j; // the char-literal branch consumes `'x'`
            } else {
                toks.push(Tok::Ident(ident));
                i = j;
            }
        } else if c.is_ascii_digit() {
            i = skip_number(&s, i);
            toks.push(Tok::Other);
        } else {
            i = push_punct(&s, i, &mut toks);
        }
    }
    toks
}

/// Skips a template literal starting at the backtick `s[i]`, including nested `${ .. }`
/// expressions (which may hold strings and further templates). Returns the index after it.
fn skip_template(s: &[char], i: usize) -> usize {
    let mut j = i + 1;
    loop {
        assert!(j < s.len(), "unterminated template literal");
        match s[j] {
            '\\' => j += 2,
            '`' => return j + 1,
            '$' if s.get(j + 1) == Some(&'{') => {
                j += 2;
                let mut depth = 1;
                while depth > 0 {
                    assert!(j < s.len(), "unterminated template expression");
                    match s[j] {
                        '{' => {
                            depth += 1;
                            j += 1;
                        }
                        '}' => {
                            depth -= 1;
                            j += 1;
                        }
                        '"' | '\'' => j = scan_quoted(s, j).1,
                        '`' => j = skip_template(s, j),
                        _ => j += 1,
                    }
                }
            }
            _ => j += 1,
        }
    }
}

/// Whether a `/` after `prev` starts a regex literal rather than a division.
fn slash_starts_regex(prev: Option<&Tok>) -> bool {
    match prev {
        None => true,
        Some(Tok::Punct(p)) => !matches!(p.as_str(), ")" | "]" | "}"),
        Some(Tok::Ident(w)) => matches!(
            w.as_str(),
            "return" | "typeof" | "case" | "do" | "else" | "in" | "of" | "new" | "delete" | "void" | "throw" | "yield" | "await"
        ),
        Some(Tok::Str(_)) | Some(Tok::Other) => false,
    }
}

fn lex_ts(src: &str) -> Vec<Tok> {
    let s: Vec<char> = src.chars().collect();
    let mut toks: Vec<Tok> = Vec::new();
    let mut i = 0;
    while i < s.len() {
        let c = s[i];
        let next = s.get(i + 1).copied();
        if c.is_whitespace() {
            i += 1;
        } else if c == '/' && next == Some('/') {
            while i < s.len() && s[i] != '\n' {
                i += 1;
            }
        } else if c == '/' && next == Some('*') {
            i += 2;
            while i + 1 < s.len() && !(s[i] == '*' && s[i + 1] == '/') {
                i += 1;
            }
            i += 2;
        } else if c == '"' || c == '\'' {
            let (text, end) = scan_quoted(&s, i);
            toks.push(Tok::Str(text));
            i = end;
        } else if c == '`' {
            i = skip_template(&s, i);
            toks.push(Tok::Other);
        } else if c == '/' && slash_starts_regex(toks.last()) {
            let mut j = i + 1;
            let mut in_class = false;
            while j < s.len() && (in_class || s[j] != '/') {
                match s[j] {
                    '\\' => j += 1,
                    '[' => in_class = true,
                    ']' => in_class = false,
                    '\n' => panic!("unterminated regex literal"),
                    _ => {}
                }
                j += 1;
            }
            i = j + 1;
            while i < s.len() && s[i].is_ascii_alphabetic() {
                i += 1; // flags
            }
            toks.push(Tok::Other);
        } else if is_ident_start(c) || c == '$' {
            let mut j = i;
            while j < s.len() && (is_ident_char(s[j]) || s[j] == '$') {
                j += 1;
            }
            toks.push(Tok::Ident(s[i..j].iter().collect()));
            i = j;
        } else if c.is_ascii_digit() {
            i = skip_number(&s, i);
            toks.push(Tok::Other);
        } else {
            i = push_punct(&s, i, &mut toks);
        }
    }
    toks
}

fn ident(t: &Tok, name: &str) -> bool {
    matches!(t, Tok::Ident(w) if w == name)
}

fn punct(t: &Tok, p: &str) -> bool {
    matches!(t, Tok::Punct(x) if x == p)
}

fn opens(t: &Tok) -> bool {
    matches!(t, Tok::Punct(p) if matches!(p.as_str(), "(" | "[" | "{"))
}

fn closes(t: &Tok) -> bool {
    matches!(t, Tok::Punct(p) if matches!(p.as_str(), ")" | "]" | "}"))
}

/* =====================================================================
   EXTRACTORS
===================================================================== */

/// Command names in `tauri::generate_handler![..]` (the last segment of each path).
fn tauri_commands(lib_rs: &str) -> Vec<String> {
    let toks = lex_rust(lib_rs);
    let start = (0..toks.len().saturating_sub(2))
        .find(|&i| ident(&toks[i], "generate_handler") && punct(&toks[i + 1], "!") && opens(&toks[i + 2]))
        .expect("`generate_handler!` not found in lib.rs");
    let mut out = Vec::new();
    let mut last_ident: Option<String> = None;
    let mut depth = 0usize;
    let mut i = start + 2;
    loop {
        let t = &toks[i];
        if opens(t) {
            depth += 1;
            // `#[cfg(..)]`-style attributes on an entry are skipped whole.
            if depth == 2 && punct(t, "[") && i > 0 && punct(&toks[i - 1], "#") {
                let mut d = 1;
                while d > 0 {
                    i += 1;
                    d += usize::from(opens(&toks[i]));
                    d -= usize::from(closes(&toks[i]));
                }
                depth -= 1;
            }
        } else if closes(t) {
            depth -= 1;
            if depth == 0 {
                out.extend(last_ident.take());
                return out;
            }
        } else if depth == 1 {
            match t {
                Tok::Ident(w) => last_ident = Some(w.clone()),
                Tok::Punct(p) if p == "," => out.extend(last_ident.take()),
                Tok::Punct(p) if p == "::" || p == "#" => {}
                other => panic!("unexpected token in generate_handler!: {other:?}"),
            }
        }
        i += 1;
    }
}

/// String-literal arm patterns of the `match cmd { .. }` in `fn dispatch_command`, plus the
/// number of non-literal (catch-all / binding) arms.
fn bridge_commands(web_bridge_rs: &str) -> (Vec<String>, usize) {
    let toks = lex_rust(web_bridge_rs);
    let func = (0..toks.len() - 1)
        .find(|&i| ident(&toks[i], "fn") && ident(&toks[i + 1], "dispatch_command"))
        .expect("`fn dispatch_command` not found in web_bridge.rs");
    let open = (func..toks.len() - 2)
        .find(|&i| ident(&toks[i], "match") && ident(&toks[i + 1], "cmd") && punct(&toks[i + 2], "{"))
        .map(|i| i + 2)
        .expect("`match cmd {` not found in dispatch_command");
    let mut names = Vec::new();
    let mut fallbacks = 0;
    let mut depth = 1usize;
    // An arm pattern can start right after the match's `{`, after a `,` ending an expression
    // arm, or after the `}` ending a block arm.
    let mut arm_start = true;
    let mut i = open + 1;
    while depth > 0 {
        let t = &toks[i];
        if depth == 1 && arm_start {
            arm_start = false;
            if let Tok::Str(_) = t {
                let mut pats = Vec::new();
                let mut j = i;
                while let Tok::Str(name) = &toks[j] {
                    pats.push(name.clone());
                    if !punct(&toks[j + 1], "|") {
                        j += 1;
                        break;
                    }
                    j += 2;
                }
                if punct(&toks[j], "=>") || ident(&toks[j], "if") {
                    names.extend(pats);
                    i = j;
                    continue;
                }
            } else if (matches!(t, Tok::Ident(_)) || punct(t, "_")) && punct(&toks[i + 1], "=>") {
                fallbacks += 1;
            }
        }
        if opens(t) {
            depth += 1;
        } else if closes(t) {
            depth -= 1;
            arm_start = depth == 1 && punct(t, "}");
        } else if depth == 1 && punct(t, ",") {
            arm_start = true;
        }
        i += 1;
    }
    (names, fallbacks)
}

/// Frontend command calls: `callBackend<..>("cmd", ..)` / `invoke<..>("cmd", ..)`. Returns the
/// literal command names and a description of every call whose first argument is not a
/// string literal.
fn frontend_commands(tauri_ts: &str) -> (Vec<String>, Vec<String>) {
    let toks = lex_ts(tauri_ts);
    let mut names = Vec::new();
    let mut dynamic = Vec::new();
    for i in 0..toks.len() {
        if !(ident(&toks[i], "callBackend") || ident(&toks[i], "invoke")) {
            continue;
        }
        if i > 0 && (ident(&toks[i - 1], "function") || punct(&toks[i - 1], ".")) {
            continue; // the wrapper's own definition, or an unrelated method
        }
        let mut j = i + 1;
        if punct(&toks[j], "<") {
            // Generic arguments; `=>` in an arrow type is a single token, not a `>`.
            let mut angle = 0i32;
            loop {
                if punct(&toks[j], "<") {
                    angle += 1;
                } else if punct(&toks[j], ">") {
                    angle -= 1;
                    if angle == 0 {
                        break;
                    }
                }
                j += 1;
            }
            j += 1;
        }
        if !punct(&toks[j], "(") {
            continue; // e.g. the `import { invoke }` specifier
        }
        match &toks[j + 1] {
            Tok::Str(name) => names.push(name.clone()),
            other => dynamic.push(format!("{other:?}")),
        }
    }
    (names, dynamic)
}

/// The string elements of `const <name> = new Set([ .. ])` in tauri.ts.
fn ts_string_set(tauri_ts: &str, name: &str) -> Vec<String> {
    let toks = lex_ts(tauri_ts);
    let start = (0..toks.len() - 5)
        .find(|&i| {
            ident(&toks[i], name)
                && punct(&toks[i + 1], "=")
                && ident(&toks[i + 2], "new")
                && ident(&toks[i + 3], "Set")
                && punct(&toks[i + 4], "(")
                && punct(&toks[i + 5], "[")
        })
        .unwrap_or_else(|| panic!("`const {name} = new Set([..])` not found in tauri.ts"));
    toks[start + 6..]
        .iter()
        .take_while(|t| !punct(t, "]"))
        .filter_map(|t| match t {
            Tok::Str(s) => Some(s.clone()),
            _ => None,
        })
        .collect()
}

struct Sources {
    tauri: Vec<String>,
    bridge: Vec<String>,
    bridge_fallbacks: usize,
    frontend: Vec<String>,
    frontend_dynamic: Vec<String>,
    tauri_ts: String,
}

fn sources() -> Sources {
    let tauri = tauri_commands(&read_source("src/lib.rs"));
    let (bridge, bridge_fallbacks) = bridge_commands(&read_source("src/web_bridge.rs"));
    let tauri_ts = read_source("../src/lib/tauri.ts");
    let (frontend, frontend_dynamic) = frontend_commands(&tauri_ts);
    Sources { tauri, bridge, bridge_fallbacks, frontend, frontend_dynamic, tauri_ts }
}

fn duplicates(names: &[String]) -> Vec<&String> {
    let mut seen = BTreeMap::new();
    for n in names {
        *seen.entry(n).or_insert(0) += 1;
    }
    seen.into_iter().filter(|&(_, c)| c > 1).map(|(n, _)| n).collect()
}

fn missing<'a>(from: &'a [String], set: &[String]) -> BTreeSet<&'a String> {
    let set: BTreeSet<&String> = set.iter().collect();
    from.iter().filter(|n| !set.contains(n)).collect()
}

/* =====================================================================
   TESTS
===================================================================== */

#[test]
fn extractors_ignore_comments_strings_and_nested_matches() {
    let lib = r##"
        // tauri::generate_handler![not_this_one]
        fn x() {
            let _ = '"'; let _ = r#"generate_handler!["also_not"]"#;
            builder.invoke_handler(tauri::generate_handler![
                a::b::first, // trailing comment, then_not_this
                /* block /* nested */ comment */ second,
                #[cfg(windows)]
                third
            ]);
        }
    "##;
    assert_eq!(tauri_commands(lib), ["first", "second", "third"]);

    let bridge = r##"
        fn other() { match cmd { "elsewhere" => 1, _ => 2 } }
        fn dispatch_command(cmd: &str) -> R {
            match cmd {
                // "commented" => nope,
                "one" => to_json(f(a, "not_a_pattern")),
                "two" | "three" => {
                    match inner { "nested" => x, _ => y }
                }
                "four" if ready => { let c = '"'; let s = r#""fake" =>"#; Ok(c) }
                "five" => Err("a \"quoted\" => message".to_string()),
                _ => Err(format!("Unknown: {cmd}")),
            }
        }
    "##;
    let (names, fallbacks) = bridge_commands(bridge);
    assert_eq!(names, ["one", "two", "three", "four", "five"]);
    assert_eq!(fallbacks, 1);

    let ts = r#"
        import { invoke } from "@tauri-apps/api/core";
        // callBackend("commented_out")
        /* invoke("block_commented") */
        async function callBackend<T>(cmd: string): Promise<T> { return invoke<T>(cmd); }
        const re = /"invoke\("regex"\)/g; const half = 1 / 2;
        const t = `${a ? `${invoke}` : "callBackend('in_template')"}`;
        export const f = () => callBackend<{ cb: () => void; m: Map<string, number[]> }>("typed", { x: 1 });
        export const g = () => invoke<void>('single_quoted');
        export const h = () => callBackend("plain");
    "#;
    let (names, dynamic) = frontend_commands(ts);
    assert_eq!(names, ["typed", "single_quoted", "plain"]);
    assert_eq!(dynamic, [format!("{:?}", Tok::Ident("cmd".into()))]);
}

#[test]
fn command_lists_are_complete_and_unique() {
    let s = sources();
    assert!(s.tauri.len() >= 100, "only {} Tauri commands parsed", s.tauri.len());
    assert!(s.bridge.len() >= 100, "only {} bridge arms parsed", s.bridge.len());
    assert!(s.frontend.len() >= 100, "only {} frontend calls parsed", s.frontend.len());
    assert_eq!(duplicates(&s.tauri), Vec::<&String>::new(), "commands registered twice in lib.rs");
    assert_eq!(duplicates(&s.bridge), Vec::<&String>::new(), "unreachable duplicate arms in web_bridge.rs");
    assert_eq!(s.bridge_fallbacks, 1, "dispatch_command must end in exactly one catch-all arm");
    // The frontend may call a command from several helpers, but every call must name its
    // command literally so this test can check it. The only exception is `callBackend`
    // forwarding its own `cmd` parameter to `invoke`.
    assert_eq!(
        s.frontend_dynamic,
        [format!("{:?}", Tok::Ident("cmd".into()))],
        "a frontend IPC call with a non-literal command name cannot be checked"
    );
}

#[test]
fn every_frontend_command_is_registered_and_bridged() {
    let s = sources();
    let unregistered = missing(&s.frontend, &s.tauri);
    assert!(unregistered.is_empty(), "tauri.ts calls commands missing from lib.rs generate_handler!: {unregistered:?}");
    let unbridged = missing(&s.frontend, &s.bridge);
    assert!(unbridged.is_empty(), "tauri.ts calls commands with no web_bridge.rs arm: {unbridged:?}");
}

#[test]
fn every_tauri_command_has_a_bridge_arm() {
    let s = sources();
    let unbridged = missing(&s.tauri, &s.bridge);
    assert!(
        unbridged.is_empty(),
        "commands registered in lib.rs with no web_bridge.rs arm (add the route, or an explicit \
         desktop-only error arm): {unbridged:?}"
    );
    // The reverse: a bridge-only arm is a command the desktop window cannot invoke.
    let bridge_only = missing(&s.bridge, &s.tauri);
    assert!(bridge_only.is_empty(), "web_bridge.rs routes commands lib.rs never registers: {bridge_only:?}");
}

#[test]
fn bridge_timeout_tiers_name_real_commands() {
    let s = sources();
    for set in ["LONG_BRIDGE_COMMANDS", "VERY_LONG_BRIDGE_COMMANDS"] {
        let names = ts_string_set(&s.tauri_ts, set);
        assert!(!names.is_empty(), "{set} parsed empty");
        let stale = missing(&names, &s.bridge);
        assert!(stale.is_empty(), "{set} lists commands the bridge does not route: {stale:?}");
    }
}
