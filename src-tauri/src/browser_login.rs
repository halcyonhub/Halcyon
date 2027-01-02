use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};

use crate::wuwa_api::{WuwaGeetestResult, KURO_GEETEST_CAPTCHA_ID};

const LOGIN_WINDOW_LABEL: &str = "account-login";
const WUWA_GEETEST_WINDOW_LABEL: &str = "wuwa-geetest";
const CHROME_UA: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

static ACTIVE_LOGIN_GEN: AtomicU64 = AtomicU64::new(0);
static ACTIVE_WUWA_GEETEST_GEN: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LoginProvider {
    Hoyolab,
    Skport,
    Blablalink,
}

impl LoginProvider {
    pub fn parse(raw: &str) -> Result<Self, String> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "hoyolab" => Ok(Self::Hoyolab),
            "skport" | "endfield" => Ok(Self::Skport),
            "blablalink" | "nikke" => Ok(Self::Blablalink),
            other => Err(format!("Unsupported login provider: {other}")),
        }
    }

    fn start_url(self) -> &'static str {
        match self {
            Self::Hoyolab => "https://www.hoyolab.com/home",
            Self::Skport => "https://www.skport.com/",
            Self::Blablalink => "https://www.blablalink.com/",
        }
    }

    fn window_title(self) -> &'static str {
        match self {
            Self::Hoyolab => "Sign in to HoYoLAB — Halcyon",
            Self::Skport => "Sign in to SKPort (Endfield) — Halcyon",
            Self::Blablalink => "Sign in to BlaBlaLink (NIKKE) — Halcyon",
        }
    }

    fn cookie_urls(self) -> &'static [&'static str] {
        match self {
            Self::Hoyolab => &[
                // Query account.hoyoverse.com first so .hoyolab.com cookies take precedence
                // on any overlapping name while still capturing SSO-only cookie_token_v2 /
                // account_id_v2 / account_mid_v2 cookies.
                "https://account.hoyoverse.com/",
                "https://www.hoyolab.com/",
                "https://act.hoyolab.com/",
                "https://bbs-api-os.hoyolab.com/",
                "https://api-account-os.hoyolab.com/",
                "https://public-operation-hk4e.hoyolab.com/",
                "https://sg-hk4e-api.hoyolab.com/",
            ],
            Self::Skport => &[
                "https://www.skport.com/",
                "https://as.gryphline.com/",
                "https://user.gryphline.com/",
            ],
            Self::Blablalink => &[
                "https://www.blablalink.com/",
                "https://api.blablalink.com/",
            ],
        }
    }

    fn has_required_cookies(self, cookies: &BTreeMap<String, String>) -> bool {
        let has_nonempty = |key: &str| {
            cookies
                .iter()
                .any(|(k, v)| k.eq_ignore_ascii_case(key) && !v.trim().is_empty())
        };
        match self {
            Self::Hoyolab => {
                let has_uid = has_nonempty("ltuid_v2")
                    || has_nonempty("account_id_v2")
                    || has_nonempty("ltuid")
                    || has_nonempty("account_id");
                let has_token = has_nonempty("ltoken_v2")
                    || has_nonempty("ltoken")
                    || has_nonempty("cookie_token_v2")
                    || has_nonempty("cookie_token");
                has_uid && has_token
            }
            Self::Skport => {
                has_nonempty("ACCOUNT_TOKEN") || extract_skport_bridge_token(cookies).is_some()
            }
            Self::Blablalink => has_nonempty("game_token") && has_nonempty("game_openid"),
        }
    }

    /// Returns true once companion cookies needed by stricter endpoints (such as
    /// `cookie_token_v2` + `account_id_v2`/`account_mid_v2` for HoYoLAB code redemption)
    /// are also present, allowing the settle window to finish immediately.
    fn has_preferred_cookies(self, cookies: &BTreeMap<String, String>) -> bool {
        let has_nonempty = |key: &str| {
            cookies
                .iter()
                .any(|(k, v)| k.eq_ignore_ascii_case(key) && !v.trim().is_empty())
        };
        match self {
            Self::Hoyolab => {
                let has_lt = (has_nonempty("ltoken_v2") || has_nonempty("ltoken"))
                    && (has_nonempty("ltuid_v2") || has_nonempty("ltuid"));
                let has_cookie_token =
                    has_nonempty("cookie_token_v2") || has_nonempty("cookie_token");
                let has_account_id = has_nonempty("account_id_v2")
                    || has_nonempty("account_id")
                    || has_nonempty("account_mid_v2");
                has_lt && has_cookie_token && has_account_id
            }
            Self::Skport | Self::Blablalink => self.has_required_cookies(cookies),
        }
    }

    /// Maximum bounded time to wait after `has_required_cookies` becomes true for
    /// companion cookies to finish writing before closing the login window anyway.
    fn companion_settle_timeout(self) -> Duration {
        match self {
            Self::Hoyolab => Duration::from_secs(6),
            Self::Skport | Self::Blablalink => Duration::from_secs(1),
        }
    }

    fn format_captured(self, cookies: &BTreeMap<String, String>) -> String {
        if self == Self::Skport {
            if let Some((_, val)) = cookies
                .iter()
                .find(|(k, v)| k.eq_ignore_ascii_case("ACCOUNT_TOKEN") && !v.trim().is_empty())
            {
                return format!("ACCOUNT_TOKEN={val}");
            }
            if let Some(val) = extract_skport_bridge_token(cookies) {
                return format!("ACCOUNT_TOKEN={val}");
            }
        }
        cookies
            .iter()
            .filter(|(k, v)| !k.starts_with("__halcyon_") && !v.trim().is_empty())
            .map(|(k, v)| format!("{k}={v}"))
            .collect::<Vec<_>>()
            .join("; ")
    }

    fn auto_open_login_script(self) -> &'static str {
        match self {
            Self::Blablalink => r#"(function(){
  if (window !== window.top) return;
  if (!/blablalink\.com$/i.test(location.hostname)) return;
  var done = false;
  var tries = 0;
  function step() {
    if (done || tries++ > 40) return;
    if (document.querySelector('.pass-login__layout, .pass-login__form')) {
      done = true;
      return;
    }
    var btns = document.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      var t = (btns[i].innerText || '').trim();
      if (/^(sign in|log in)$/i.test(t)) {
        done = true;
        btns[i].click();
        return;
      }
    }
    setTimeout(step, 300);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function(){ setTimeout(step, 500); }, { once: true });
  } else {
    setTimeout(step, 500);
  }
})();"#,
            Self::Skport => r#"(function(){
  var storageTimer = null;
  // Only SKPort / Gryphline pages may exchange the account token with each other.
  var TRUSTED_TOKEN_ORIGIN = /^https:\/\/([a-z0-9-]+\.)*(skport|gryphline)\.com$/i;
  function trustedTopOrigins() {
    try {
      var ancestors = window.location.ancestorOrigins;
      if (ancestors && ancestors.length) {
        var topOrigin = ancestors[ancestors.length - 1];
        return TRUSTED_TOKEN_ORIGIN.test(topOrigin) ? [topOrigin] : [];
      }
    } catch (_) {}
    return ['https://www.skport.com', 'https://skport.com'];
  }
  function toHex(str) {
    var out = '';
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c > 127) return '';
      out += (c < 16 ? '0' : '') + c.toString(16);
    }
    return out;
  }
  function publishToken(tok) {
    if (typeof tok !== 'string') return;
    tok = tok.trim();
    if (tok.length < 16 || tok.length > 256 || /\s/.test(tok)) return;
    var hex = toHex(tok);
    if (!hex) return;
    if (storageTimer !== null) {
      clearInterval(storageTimer);
      storageTimer = null;
    }
    try {
      document.cookie = '__halcyon_skport_token=' + hex + '; path=/; max-age=300; SameSite=Lax';
    } catch (_) {}
    if (window.top && window.top !== window) {
      // Explicit targetOrigin: the browser drops the message unless the top page is SKPort.
      var targets = trustedTopOrigins();
      for (var t = 0; t < targets.length; t++) {
        try { window.top.postMessage({ __halcyonSkportToken: tok }, targets[t]); } catch (_) {}
      }
    }
  }
  function isAuthTokenUrl(url) {
    return typeof url === 'string'
      && url.indexOf('as.gryphline.com') !== -1
      && (url.indexOf('/user/auth/') !== -1 || url.indexOf('/token') !== -1);
  }
  function inspectUrlAndBody(url, body) {
    if (!url || typeof url !== 'string') return;
    if (url.indexOf('as.gryphline.com') === -1) return;
    try {
      if (url.indexOf('/user/info/v1/basic') !== -1) {
        var m = url.match(/[?&]token=([^&#]+)/);
        if (m && m[1]) publishToken(decodeURIComponent(m[1]));
      }
      if (url.indexOf('/user/oauth2/v2/grant') !== -1 && typeof body === 'string') {
        var parsed = JSON.parse(body);
        if (parsed && typeof parsed.token === 'string') publishToken(parsed.token);
      }
    } catch (_) {}
  }
  function inspectResponseText(url, text) {
    if (!isAuthTokenUrl(url) || typeof text !== 'string') return;
    try {
      var j = JSON.parse(text);
      if (j && j.data && typeof j.data.token === 'string') {
        publishToken(j.data.token);
      }
    } catch (_) {}
  }

  // Receive token forwarded from any Gryphline auth iframe
  if (window === window.top) {
    window.addEventListener('message', function(ev) {
      if (!ev || typeof ev.origin !== 'string' || !TRUSTED_TOKEN_ORIGIN.test(ev.origin)) return;
      if (ev.data && typeof ev.data.__halcyonSkportToken === 'string') {
        publishToken(ev.data.__halcyonSkportToken);
      }
    });
  }

  // Passively observe fetch() for Gryphline ACCOUNT_TOKEN
  try {
    var origFetch = window.fetch;
    if (typeof origFetch === 'function') {
      window.fetch = function(input, init) {
        var url = typeof input === 'string' ? input : (input && input.url) || '';
        inspectUrlAndBody(url, init && init.body);
        var p = origFetch.apply(this, arguments);
        if (isAuthTokenUrl(url) && p && typeof p.then === 'function') {
          p.then(function(res) {
            try {
              res.clone().text().then(function(txt) { inspectResponseText(url, txt); }).catch(function(){});
            } catch (_) {}
          }).catch(function(){});
        }
        return p;
      };
    }
  } catch (_) {}

  // Passively observe XMLHttpRequest for Gryphline ACCOUNT_TOKEN
  try {
    var origOpen = XMLHttpRequest.prototype.open;
    var origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function(method, url) {
      this.__halcyonUrl = typeof url === 'string' ? url : String(url || '');
      return origOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function(body) {
      var url = this.__halcyonUrl || '';
      inspectUrlAndBody(url, body);
      if (isAuthTokenUrl(url)) {
        this.addEventListener('load', function() {
          try { inspectResponseText(url, this.responseText); } catch (_) {}
        });
      }
      return origSend.apply(this, arguments);
    };
  } catch (_) {}

  // Also scan storage periodically in case the site already persisted ACCOUNT_TOKEN
  function scanStorage() {
    try {
      var stores = [window.localStorage, window.sessionStorage];
      for (var s = 0; s < stores.length; s++) {
        var st = stores[s];
        if (!st) continue;
        for (var i = 0; i < st.length; i++) {
          var k = st.key(i) || '';
          if (/account_token/i.test(k)) {
            var v = st.getItem(k);
            if (v) publishToken(v.replace(/^"|"$/g, ''));
          }
        }
      }
    } catch (_) {}
  }
  storageTimer = setInterval(scanStorage, 1000);

  // Auto-open SKPort's login dialog on the main skport.com page
  if (window !== window.top) return;
  if (!/skport\.com$/i.test(location.hostname)) return;
  var openedMenu = false;
  var done = false;
  var tries = 0;
  function step() {
    if (done || tries++ > 45) return;
    if (document.querySelector('input[type="password"]')) {
      done = true;
      return;
    }
    if (!openedMenu) {
      var avatar = document.querySelector('[class*="Header__AvatarWrapper"], .header-right [class*="Avatar"]');
      if (avatar) {
        openedMenu = true;
        avatar.click();
        setTimeout(step, 250);
        return;
      }
    } else {
      var nodes = document.querySelectorAll('[class*="HAvatar__"] span, [class*="HAvatar__"] div, button, a, span');
      for (var i = nodes.length - 1; i >= 0; i--) {
        var el = nodes[i];
        if (el.children.length === 0 && /^(log in|sign in)$/i.test((el.innerText || '').trim())) {
          done = true;
          el.click();
          return;
        }
      }
    }
    setTimeout(step, 300);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function(){ setTimeout(step, 600); }, { once: true });
  } else {
    setTimeout(step, 600);
  }
})();"#,
            Self::Hoyolab => r#"(function(){
  if (window !== window.top) return;
  if (!/hoyolab\.com$/i.test(location.hostname)) return;
  function fallback() {
    var iframes = document.querySelectorAll('iframe');
    for (var i = 0; i < iframes.length; i++) {
      if ((iframes[i].src || '').indexOf('login-platform') !== -1) return;
    }
    var avatar = document.querySelector('.header-avatar');
    if (avatar) avatar.click();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function(){ setTimeout(fallback, 2200); }, { once: true });
  } else {
    setTimeout(fallback, 2200);
  }
})();"#,
        }
    }
}

fn decode_hex_ascii(hex: &str) -> Option<String> {
    let h = hex.trim();
    if h.is_empty() || h.len() % 2 != 0 {
        return None;
    }
    let mut bytes = Vec::with_capacity(h.len() / 2);
    for chunk in h.as_bytes().chunks_exact(2) {
        let s = std::str::from_utf8(chunk).ok()?;
        let b = u8::from_str_radix(s, 16).ok()?;
        if !b.is_ascii_graphic() {
            return None;
        }
        bytes.push(b);
    }
    String::from_utf8(bytes).ok()
}

fn extract_skport_bridge_token(cookies: &BTreeMap<String, String>) -> Option<String> {
    cookies
        .iter()
        .find(|(k, v)| k.eq_ignore_ascii_case("__halcyon_skport_token") && !v.trim().is_empty())
        .and_then(|(_, v)| decode_hex_ascii(v))
        .filter(|s| s.len() >= 16)
}

/// Extract a clean `k=v; k2=v2` cookie string from almost anything a user might paste:
/// - raw cookie string (`ltuid_v2=...; ltoken_v2=...`)
/// - `Cookie: ...` header line
/// - full DevTools "Request Headers" multi-line block, raw (`cookie: ...`) or the default
///   view's two-line form (`cookie` on one line, its value on the next)
/// - `Copy as cURL` (bash) and `Copy as cURL (cmd)` (`-H 'cookie: ...'`, `-b '...'`,
///   `--cookie '...'`; `^"…^"` caret quoting and `^` continuations on Windows)
/// - `Copy as fetch` (`"cookie": "..."`)
pub fn extract_cookie_header(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }

    // 1. Check for cURL command (`curl '...' -H 'cookie: ...'` or `-b '...'`)
    if trimmed.starts_with("curl ") || trimmed.starts_with("curl.exe ") {
        if let Some(found) = extract_from_curl(trimmed) {
            return clean_cookie_value(&found);
        }
    }

    // 2. Check for multi-line Request Headers or JSON/fetch snippet
    if trimmed.contains('\n') || trimmed.contains('\r') {
        let lines: Vec<&str> = trimmed.lines().map(str::trim).collect();
        for (i, l) in lines.iter().enumerate() {
            if let Some(rest) = strip_cookie_header_prefix(l) {
                let cleaned = clean_cookie_value(rest);
                if !cleaned.is_empty() {
                    return cleaned;
                }
            }
            // JSON / JS object line: `"cookie": "a=b; c=d",`
            if let Some(rest) = extract_json_cookie_line(l) {
                let cleaned = clean_cookie_value(&rest);
                if !cleaned.is_empty() {
                    return cleaned;
                }
            }
            // DevTools' default (non-raw) header view copies the name and value on
            // consecutive lines: `cookie` / `ltuid_v2=1; ltoken_v2=2`.
            if is_bare_cookie_name(l) {
                if let Some(value) = lines[i + 1..].iter().find(|v| !v.is_empty()) {
                    if looks_like_cookie_pairs(value) {
                        return clean_cookie_value(value);
                    }
                }
            }
        }
    }

    // 3. Single-line `Cookie: ...` or raw cookie string
    if let Some(rest) = strip_cookie_header_prefix(trimmed) {
        return clean_cookie_value(rest);
    }

    clean_cookie_value(trimmed)
}

fn strip_cookie_header_prefix(line: &str) -> Option<&str> {
    let lower = line.to_ascii_lowercase();
    if lower.starts_with("cookie:") {
        Some(&line["cookie:".len()..])
    } else {
        None
    }
}

fn extract_json_cookie_line(line: &str) -> Option<String> {
    let lower = line.to_ascii_lowercase();
    let idx = lower.find("\"cookie\"")?;
    let after_key = &line[idx + "\"cookie\"".len()..];
    let colon = after_key.find(':')?;
    let val = after_key[colon + 1..].trim().trim_end_matches(',').trim();
    if val.len() >= 2 && val.starts_with('"') && val.ends_with('"') {
        Some(val[1..val.len() - 1].to_string())
    } else {
        None
    }
}

/// A bare `cookie` / `cookie:` line: the name half of DevTools' two-line header copy.
fn is_bare_cookie_name(line: &str) -> bool {
    let name = line.strip_suffix(':').unwrap_or(line).trim_end();
    name.eq_ignore_ascii_case("cookie")
}

/// `k=v[; k2=v2]`: contains `=`, and no `name:` header prefix comes before it.
fn looks_like_cookie_pairs(value: &str) -> bool {
    match (value.find('='), value.find(':')) {
        (Some(eq), Some(colon)) => eq < colon,
        (Some(_), None) => true,
        (None, _) => false,
    }
}

fn extract_from_curl(input: &str) -> Option<String> {
    let words = if is_cmd_style_curl(input) {
        split_crt_words(&decode_cmd_carets(input))
    } else {
        split_posix_words(input)
    };

    let mut it = words.iter();
    while let Some(word) = it.next() {
        let (flag, inline) = match word.split_once('=') {
            Some((f @ ("--cookie" | "--header"), v)) => (f, Some(v.to_string())),
            _ => (word.as_str(), None),
        };
        match flag {
            "-b" | "--cookie" => {
                let Some(arg) = inline.or_else(|| it.next().cloned()) else { break };
                // An argument without `=` is a cookie-jar file name, not cookie data.
                if arg.contains('=') {
                    return Some(arg);
                }
            }
            "-H" | "--header" => {
                let Some(arg) = inline.or_else(|| it.next().cloned()) else { break };
                if let Some(rest) = strip_cookie_header_prefix(arg.trim()) {
                    return Some(rest.to_string());
                }
            }
            _ => {}
        }
    }
    None
}

/// Chrome's "Copy as cURL (cmd)" wraps every argument as `^"…^"` and joins them with
/// ` ^` + newline; the bash flavour never does either.
fn is_cmd_style_curl(cmd: &str) -> bool {
    let first_arg = cmd
        .split_once(char::is_whitespace)
        .map_or("", |(_, rest)| rest)
        .trim_start();
    first_arg.starts_with("^\"") || cmd.contains("^\n") || cmd.contains("^\r\n")
}

/// Undo cmd.exe's own layer: outside a `"…"` region `^x` is a literal `x` and `^` before a
/// line break is a continuation. Inside one, `^` is literal (older DevTools quoted with
/// plain `"`). The result is a command line for the MS C runtime's argument splitter.
fn decode_cmd_carets(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut in_quotes = false;
    let mut chars = input.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' => {
                in_quotes = !in_quotes;
                out.push(c);
            }
            '^' if !in_quotes => match chars.next() {
                Some('\r') => {
                    if chars.peek() == Some(&'\n') {
                        chars.next();
                    }
                    out.push(' ');
                }
                Some('\n') => out.push(' '),
                Some(escaped) => out.push(escaped),
                None => {}
            },
            _ => out.push(c),
        }
    }
    out
}

/// Split a command line the way the MS C runtime builds `argv`: whitespace separates words
/// outside `"…"`, and `2n` / `2n+1` backslashes before a `"` mean `n` backslashes plus a
/// quote toggle / a literal `"`. Other backslashes are literal.
fn split_crt_words(input: &str) -> Vec<String> {
    let chars: Vec<char> = input.chars().collect();
    let mut words = Vec::new();
    let mut cur = String::new();
    let mut in_word = false;
    let mut in_quotes = false;
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c == '\\' {
            let run = chars[i..].iter().take_while(|&&ch| ch == '\\').count();
            in_word = true;
            if chars.get(i + run) == Some(&'"') {
                cur.push_str(&"\\".repeat(run / 2));
                if run % 2 == 1 {
                    cur.push('"');
                    i += run + 1;
                } else {
                    // The quote itself toggles on the next iteration.
                    i += run;
                }
            } else {
                cur.push_str(&"\\".repeat(run));
                i += run;
            }
            continue;
        }
        if c == '"' {
            in_quotes = !in_quotes;
            in_word = true;
        } else if c.is_whitespace() && !in_quotes {
            if in_word {
                words.push(std::mem::take(&mut cur));
                in_word = false;
            }
        } else {
            cur.push(c);
            in_word = true;
        }
        i += 1;
    }
    if in_word {
        words.push(cur);
    }
    words
}

/// Split a POSIX-shell (bash) command line into words: `'…'`, `"…"`, `$'…'` (ANSI-C quoting,
/// which DevTools uses for values containing `'`, `!` or control characters), backslash
/// escapes and `\` + newline continuations. Adjacent quoted segments join into one word.
fn split_posix_words(input: &str) -> Vec<String> {
    let chars: Vec<char> = input.chars().collect();
    let mut words = Vec::new();
    let mut cur = String::new();
    let mut in_word = false;
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        match c {
            '\\' => {
                match (chars.get(i + 1), chars.get(i + 2)) {
                    (Some('\n'), _) => i += 2,
                    (Some('\r'), Some('\n')) => i += 3,
                    (Some(&next), _) => {
                        cur.push(next);
                        in_word = true;
                        i += 2;
                    }
                    (None, _) => i += 1,
                }
                continue;
            }
            '\'' => {
                in_word = true;
                i += 1;
                while i < chars.len() && chars[i] != '\'' {
                    cur.push(chars[i]);
                    i += 1;
                }
            }
            '$' if chars.get(i + 1) == Some(&'\'') => {
                in_word = true;
                i = read_ansi_c_quoted(&chars, i + 2, &mut cur);
                continue;
            }
            '"' => {
                in_word = true;
                i += 1;
                while i < chars.len() && chars[i] != '"' {
                    if chars[i] == '\\' {
                        match (chars.get(i + 1), chars.get(i + 2)) {
                            (Some(&n @ ('\\' | '"' | '$' | '`')), _) => {
                                cur.push(n);
                                i += 2;
                                continue;
                            }
                            (Some('\n'), _) => {
                                i += 2;
                                continue;
                            }
                            (Some('\r'), Some('\n')) => {
                                i += 3;
                                continue;
                            }
                            _ => {}
                        }
                    }
                    cur.push(chars[i]);
                    i += 1;
                }
            }
            c if c.is_whitespace() => {
                if in_word {
                    words.push(std::mem::take(&mut cur));
                    in_word = false;
                }
            }
            _ => {
                cur.push(c);
                in_word = true;
            }
        }
        // Step past the current character (or a closing quote).
        i += 1;
    }
    if in_word {
        words.push(cur);
    }
    words
}

/// Read the body of a `$'…'` word starting at `i` (just past the opening quote) into `out`;
/// returns the index after the closing quote.
fn read_ansi_c_quoted(chars: &[char], mut i: usize, out: &mut String) -> usize {
    while i < chars.len() {
        let c = chars[i];
        if c == '\'' {
            return i + 1;
        }
        if c != '\\' || i + 1 >= chars.len() {
            out.push(c);
            i += 1;
            continue;
        }
        let esc = chars[i + 1];
        i += 2;
        match esc {
            'n' => out.push('\n'),
            'r' => out.push('\r'),
            't' => out.push('\t'),
            'x' | 'u' | 'U' => {
                let max = match esc {
                    'x' => 2,
                    'u' => 4,
                    _ => 8,
                };
                let hex: String = chars[i..]
                    .iter()
                    .take(max)
                    .take_while(|ch| ch.is_ascii_hexdigit())
                    .collect();
                match u32::from_str_radix(&hex, 16).ok().and_then(char::from_u32) {
                    Some(ch) => {
                        out.push(ch);
                        i += hex.len();
                    }
                    None => {
                        out.push('\\');
                        out.push(esc);
                    }
                }
            }
            '\\' | '\'' | '"' | '?' => out.push(esc),
            other => {
                out.push('\\');
                out.push(other);
            }
        }
    }
    i
}

fn clean_cookie_value(raw: &str) -> String {
    let mut v = raw.trim();
    // Peel matching outer quote pairs only, so a quoted last cookie (`d="q"`) keeps its quotes.
    while let (Some(first @ ('"' | '\'')), Some(last)) = (v.chars().next(), v.chars().last()) {
        if v.len() < 2 || first != last {
            break;
        }
        v = v[1..v.len() - 1].trim();
    }
    v.replace(['\r', '\n'], "").trim().to_string()
}

pub fn cancel_account_login_impl(app: &AppHandle) {
    ACTIVE_LOGIN_GEN.fetch_add(1, Ordering::SeqCst);
    if let Some(win) = app.get_webview_window(LOGIN_WINDOW_LABEL) {
        let _ = win.destroy();
    }
}

fn collect_provider_cookies(
    win: &tauri::WebviewWindow,
    cookie_urls: &[Url],
) -> BTreeMap<String, String> {
    let mut merged = BTreeMap::new();
    for url in cookie_urls {
        if let Ok(list) = win.cookies_for_url(url.clone()) {
            for c in list {
                let name = c.name().trim().to_string();
                let val = c.value().trim().to_string();
                if !name.is_empty() && !val.is_empty() {
                    merged.insert(name, val);
                }
            }
        }
    }
    merged
}

fn should_continue_settling(
    provider: LoginProvider,
    cookies: &BTreeMap<String, String>,
    elapsed: Duration,
) -> bool {
    if elapsed >= provider.companion_settle_timeout() {
        return false;
    }
    match provider {
        LoginProvider::Hoyolab => !provider.has_preferred_cookies(cookies),
        LoginProvider::Skport | LoginProvider::Blablalink => false,
    }
}

pub fn open_account_login_blocking(app: AppHandle, provider_str: String) -> Result<String, String> {
    let provider = LoginProvider::parse(&provider_str)?;
    let my_gen = ACTIVE_LOGIN_GEN.fetch_add(1, Ordering::SeqCst) + 1;

    // Destroy any previous login window cleanly first (bypasses beforeunload traps)
    if let Some(existing) = app.get_webview_window(LOGIN_WINDOW_LABEL) {
        let _ = existing.destroy();
        for _ in 0..20 {
            if app.get_webview_window(LOGIN_WINDOW_LABEL).is_none() {
                break;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    let start_url = Url::parse(provider.start_url())
        .map_err(|e| format!("Invalid login URL: {e}"))?;
    let cookie_urls: Vec<Url> = provider
        .cookie_urls()
        .iter()
        .filter_map(|raw| Url::parse(raw).ok())
        .collect();

    let win = WebviewWindowBuilder::new(&app, LOGIN_WINDOW_LABEL, WebviewUrl::External(start_url))
        .title(provider.window_title())
        .inner_size(1240.0, 820.0)
        .min_inner_size(640.0, 520.0)
        .center()
        .resizable(true)
        .decorations(true)
        .incognito(true)
        .user_agent(CHROME_UA)
        .initialization_script(provider.auto_open_login_script())
        .build()
        .map_err(|e| format!("Could not open sign-in window: {e}"))?;

    let _ = win.set_focus();

    let started = Instant::now();
    let timeout = Duration::from_secs(300);

    loop {
        if ACTIVE_LOGIN_GEN.load(Ordering::SeqCst) != my_gen {
            return Err("Sign-in cancelled.".to_string());
        }

        if started.elapsed() > timeout {
            if ACTIVE_LOGIN_GEN.load(Ordering::SeqCst) == my_gen {
                if let Some(w) = app.get_webview_window(LOGIN_WINDOW_LABEL) {
                    let _ = w.destroy();
                }
            }
            return Err("Sign-in timed out after 5 minutes. Please try again.".to_string());
        }

        let Some(current_win) = app.get_webview_window(LOGIN_WINDOW_LABEL) else {
            return Err("Sign-in cancelled.".to_string());
        };

        let cookies = collect_provider_cookies(&current_win, &cookie_urls);
        if provider.has_required_cookies(&cookies) {
            // Brief initial settle pause, then a bounded wait for companion cookies
            // (e.g. HoYoLAB cookie_token_v2 / account_id_v2 / account_mid_v2) to finish writing.
            let settle_started = Instant::now();
            let mut final_cookies = cookies;
            std::thread::sleep(Duration::from_millis(1000));
            loop {
                if ACTIVE_LOGIN_GEN.load(Ordering::SeqCst) != my_gen {
                    return Err("Sign-in cancelled.".to_string());
                }

                let Some(w) = app.get_webview_window(LOGIN_WINDOW_LABEL) else {
                    break;
                };

                let latest = collect_provider_cookies(&w, &cookie_urls);
                if provider.has_required_cookies(&latest) {
                    final_cookies = latest;
                }

                if !should_continue_settling(provider, &final_cookies, settle_started.elapsed()) {
                    break;
                }
                std::thread::sleep(Duration::from_millis(350));
            }

            if ACTIVE_LOGIN_GEN.load(Ordering::SeqCst) == my_gen {
                if let Some(w) = app.get_webview_window(LOGIN_WINDOW_LABEL) {
                    let _ = w.destroy();
                }
            }

            let captured = provider.format_captured(&final_cookies);
            if captured.trim().is_empty() {
                return Err("Could not read session cookies from sign-in window.".to_string());
            }
            return Ok(captured);
        }

        std::thread::sleep(Duration::from_millis(950));
    }
}

/* ===========================
   WUTHERING WAVES GEETEST V4
=========================== */

fn sanitize_geetest_lang(lang: Option<String>) -> &'static str {
    match lang
        .as_deref()
        .map(str::trim)
        .unwrap_or("en")
        .to_ascii_lowercase()
        .as_str()
    {
        "zh-cn" | "zh-hans" | "zh" | "zho" => "zho",
        "zh-tw" | "zh-hk" | "zh-hant" => "zho-tw",
        "ja" | "jp" | "jpn" => "jpn",
        "ko" | "kr" | "kor" => "kor",
        "fr" | "fra" => "fra",
        "de" | "deu" => "deu",
        "es" | "spa" => "spa",
        _ => "eng",
    }
}

fn build_wuwa_geetest_html(captcha_id: &str, lang: &str) -> String {
    format!(
        r#"<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="referrer" content="no-referrer" />
  <title>Kuro Verification</title>
  <style>
    * {{ box-sizing: border-box; }}
    html, body {{
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      background: #141210;
      color: #ece5d8;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
    }}
    .wrap {{
      width: 100%;
      max-width: 360px;
      padding: 24px;
      text-align: center;
    }}
    .badge {{
      display: inline-block;
      font-size: 11px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #6db8ae;
      background: rgba(109, 184, 174, 0.12);
      border: 1px solid rgba(109, 184, 174, 0.28);
      border-radius: 999px;
      padding: 4px 10px;
      margin-bottom: 14px;
    }}
    h1 {{
      margin: 0 0 8px 0;
      font-size: 18px;
      font-weight: 600;
      color: #ece5d8;
    }}
    p {{
      margin: 0 0 18px 0;
      font-size: 13px;
      line-height: 1.5;
      color: #a9a195;
    }}
    .btn {{
      display: none;
      margin: 0 auto;
      padding: 9px 18px;
      border-radius: 8px;
      border: 1px solid rgba(109, 184, 174, 0.45);
      background: rgba(109, 184, 174, 0.16);
      color: #ece5d8;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
    }}
    .btn:hover {{ background: rgba(109, 184, 174, 0.26); }}
  </style>
  <script src="https://static.geetest.com/v4/gt4.js"></script>
</head>
<body>
  <div class="wrap">
    <div class="badge">Kuro Account</div>
    <h1>Verification Required</h1>
    <p id="status">Loading Kuro verification challenge...</p>
    <button id="retry" class="btn" type="button">Show Verification</button>
  </div>
  <script>
    (function() {{
      var statusEl = document.getElementById('status');
      var retryBtn = document.getElementById('retry');
      var captchaInstance = null;

      function setStatus(msg) {{
        if (statusEl) statusEl.textContent = msg;
      }}

      retryBtn.addEventListener('click', function() {{
        if (captchaInstance) {{
          retryBtn.style.display = 'none';
          setStatus('Complete the slider to continue signing in.');
          captchaInstance.showCaptcha();
        }} else {{
          location.reload();
        }}
      }});

      if (typeof window.initGeetest4 !== 'function') {{
        setStatus('Could not load GeeTest script. Check your network connection.');
        retryBtn.textContent = 'Retry';
        retryBtn.style.display = 'inline-block';
        return;
      }}

      window.initGeetest4(
        {{
          captchaId: "{captcha_id}",
          product: "bind",
          language: "{lang}"
        }},
        function(captcha) {{
          captchaInstance = captcha;
          captcha.onReady(function() {{
            setStatus('Complete the slider to continue signing in.');
            captcha.showCaptcha();
          }});
          captcha.onSuccess(function() {{
            var result = captcha.getValidate();
            setStatus('Verification complete — signing in...');
            retryBtn.style.display = 'none';
            fetch('/result', {{
              method: 'POST',
              headers: {{ 'Content-Type': 'application/json' }},
              body: JSON.stringify(result || {{}})
            }}).catch(function() {{
              setStatus('Could not return verification result. Please close and retry.');
            }});
          }});
          captcha.onClose(function() {{
            setStatus('Verification paused. Click below to reopen or close this window to cancel.');
            retryBtn.textContent = 'Show Verification';
            retryBtn.style.display = 'inline-block';
          }});
          captcha.onError(function(err) {{
            setStatus('Verification error: ' + ((err && err.msg) || 'Please try again.'));
            retryBtn.textContent = 'Retry';
            retryBtn.style.display = 'inline-block';
          }});
        }}
      );
    }})();
  </script>
</body>
</html>"#
    )
}

/// Largest GeeTest callback request accepted (headers + JSON body); real results are < 2 KiB.
const MAX_GEETEST_REQUEST_BYTES: usize = 128 * 1024;

/// End offset of the request body, or `None` when `Content-Length` would overflow or push
/// the request past [`MAX_GEETEST_REQUEST_BYTES`].
fn geetest_body_end(header_end: usize, content_length: usize) -> Option<usize> {
    header_end
        .checked_add(content_length)
        .filter(|&end| end <= MAX_GEETEST_REQUEST_BYTES)
}

fn handle_geetest_http_conn(
    mut stream: TcpStream,
    html: &str,
    tx: &mpsc::Sender<WuwaGeetestResult>,
) -> bool {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));

    let mut raw = Vec::with_capacity(4096);
    let mut chunk = [0u8; 2048];
    let mut header_end: Option<usize> = None;
    let mut body_end: Option<usize> = None;

    loop {
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                raw.extend_from_slice(&chunk[..n]);
                if header_end.is_none() {
                    if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                        let hend = pos + 4;
                        header_end = Some(hend);
                        let headers_str = String::from_utf8_lossy(&raw[..pos]);
                        let mut content_length: usize = 0;
                        for line in headers_str.lines().skip(1) {
                            if let Some((k, v)) = line.split_once(':') {
                                if k.trim().eq_ignore_ascii_case("content-length") {
                                    content_length = v.trim().parse::<usize>().unwrap_or(0);
                                }
                            }
                        }
                        let Some(end) = geetest_body_end(hend, content_length) else {
                            let _ = stream.write_all(
                                b"HTTP/1.1 413 Payload Too Large
Content-Length: 0
Connection: close

",
                            );
                            let _ = stream.flush();
                            return false;
                        };
                        body_end = Some(end);
                    }
                }
                if body_end.is_some_and(|end| raw.len() >= end) {
                    break;
                }
                if raw.len() > MAX_GEETEST_REQUEST_BYTES {
                    break;
                }
            }
            Err(_) => break,
        }
    }

    let (Some(hend), Some(body_end)) = (header_end, body_end) else {
        return false;
    };
    let head = String::from_utf8_lossy(&raw[..hend]);
    let first_line = head.lines().next().unwrap_or("");
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let path = parts.next().unwrap_or("/");

    if method == "POST" && path == "/result" {
        // hend <= body_end (checked above) and hend <= raw.len() (headers were found in raw).
        let body = &raw[hend..body_end.min(raw.len())];
        if let Ok(res) = serde_json::from_slice::<WuwaGeetestResult>(body) {
            if !res.lot_number.trim().is_empty()
                && !res.captcha_output.trim().is_empty()
                && !res.pass_token.trim().is_empty()
                && !res.gen_time.trim().is_empty()
            {
                let _ = stream.write_all(
                    b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 11\r\nConnection: close\r\n\r\n{\"ok\":true}",
                );
                let _ = stream.flush();
                let _ = tx.send(res);
                return true;
            }
        }
        let _ = stream.write_all(
            b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
        );
        let _ = stream.flush();
        return false;
    }

    if path == "/favicon.ico" {
        let _ = stream.write_all(
            b"HTTP/1.1 204 No Content\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
        );
        let _ = stream.flush();
        return false;
    }

    let resp = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        html.len(),
        html
    );
    let _ = stream.write_all(resp.as_bytes());
    let _ = stream.flush();
    false
}

/// Open a small centered WebView2 window rendering official GeeTest v4 (`gt4.js`) so the user
/// can complete Kuro's slider verification directly, then return the resulting validation payload.
pub fn open_wuwa_geetest_blocking(
    app: AppHandle,
    lang: Option<String>,
) -> Result<WuwaGeetestResult, String> {
    let my_gen = ACTIVE_WUWA_GEETEST_GEN.fetch_add(1, Ordering::SeqCst) + 1;

    if let Some(existing) = app.get_webview_window(WUWA_GEETEST_WINDOW_LABEL) {
        let _ = existing.destroy();
        for _ in 0..20 {
            if app.get_webview_window(WUWA_GEETEST_WINDOW_LABEL).is_none() {
                break;
            }
            std::thread::sleep(Duration::from_millis(40));
        }
    }

    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("Failed to start local verification host: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Failed to inspect local verification port: {e}"))?
        .port();
    let _ = listener.set_nonblocking(true);

    let html = build_wuwa_geetest_html(KURO_GEETEST_CAPTCHA_ID, sanitize_geetest_lang(lang));
    let stop_flag = Arc::new(AtomicBool::new(false));
    let server_stop = Arc::clone(&stop_flag);
    let (tx, rx) = mpsc::channel::<WuwaGeetestResult>();

    std::thread::spawn(move || {
        while !server_stop.load(Ordering::Relaxed) {
            match listener.accept() {
                Ok((stream, _)) => {
                    if handle_geetest_http_conn(stream, &html, &tx) {
                        break;
                    }
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(25));
                }
                Err(_) => break,
            }
        }
    });

    let start_url = Url::parse(&format!("http://127.0.0.1:{port}/"))
        .map_err(|e| format!("Invalid verification URL: {e}"))?;

    let win = match WebviewWindowBuilder::new(
        &app,
        WUWA_GEETEST_WINDOW_LABEL,
        WebviewUrl::External(start_url),
    )
    .title("Kuro Verification")
    .inner_size(440.0, 500.0)
    .center()
    .resizable(false)
    .decorations(true)
    .incognito(true)
    .user_agent(CHROME_UA)
    .build()
    {
        Ok(w) => w,
        Err(e) => {
            stop_flag.store(true, Ordering::Relaxed);
            return Err(format!("Could not open Kuro verification window: {e}"));
        }
    };

    let _ = win.set_focus();

    let started = Instant::now();
    let timeout = Duration::from_secs(180);

    loop {
        if let Ok(result) = rx.try_recv() {
            stop_flag.store(true, Ordering::Relaxed);
            if ACTIVE_WUWA_GEETEST_GEN.load(Ordering::SeqCst) == my_gen {
                if let Some(w) = app.get_webview_window(WUWA_GEETEST_WINDOW_LABEL) {
                    let _ = w.destroy();
                }
            }
            return Ok(result);
        }

        if ACTIVE_WUWA_GEETEST_GEN.load(Ordering::SeqCst) != my_gen {
            stop_flag.store(true, Ordering::Relaxed);
            return Err("Kuro verification cancelled.".to_string());
        }

        if started.elapsed() > timeout {
            stop_flag.store(true, Ordering::Relaxed);
            if ACTIVE_WUWA_GEETEST_GEN.load(Ordering::SeqCst) == my_gen {
                if let Some(w) = app.get_webview_window(WUWA_GEETEST_WINDOW_LABEL) {
                    let _ = w.destroy();
                }
            }
            return Err("Kuro verification timed out. Please try again.".to_string());
        }

        if app.get_webview_window(WUWA_GEETEST_WINDOW_LABEL).is_none() {
            stop_flag.store(true, Ordering::Relaxed);
            return Err("Kuro verification cancelled.".to_string());
        }

        std::thread::sleep(Duration::from_millis(80));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn geetest_body_end_rejects_overflow_and_oversize() {
        assert_eq!(geetest_body_end(120, 0), Some(120));
        assert_eq!(geetest_body_end(120, 300), Some(420));
        assert_eq!(geetest_body_end(120, usize::MAX), None);
        assert_eq!(geetest_body_end(usize::MAX, 1), None);
        assert_eq!(geetest_body_end(120, MAX_GEETEST_REQUEST_BYTES), None);
        assert_eq!(
            geetest_body_end(0, MAX_GEETEST_REQUEST_BYTES),
            Some(MAX_GEETEST_REQUEST_BYTES)
        );
    }

    #[test]
    fn skport_token_relay_checks_message_origins() {
        let script = LoginProvider::Skport.auto_open_login_script();
        assert!(!script.contains("postMessage({ __halcyonSkportToken: tok }, '*')"));
        assert!(script.contains("TRUSTED_TOKEN_ORIGIN.test(ev.origin)"));
        assert!(script.contains(r"/^https:\/\/([a-z0-9-]+\.)*(skport|gryphline)\.com$/i"));
    }

    #[test]
    fn extracts_raw_and_prefixed_cookie() {
        assert_eq!(
            extract_cookie_header("Cookie: ltuid_v2=123; ltoken_v2=abc"),
            "ltuid_v2=123; ltoken_v2=abc"
        );
        assert_eq!(
            extract_cookie_header("  \"game_token=tok; game_openid=oid\"  "),
            "game_token=tok; game_openid=oid"
        );
    }

    #[test]
    fn extracts_from_multiline_request_headers() {
        let headers = "GET /api/test HTTP/2\nHost: bbs-api-os.hoyolab.com\nCookie: ltuid_v2=999; ltoken_v2=xyz\nUser-Agent: Mozilla/5.0";
        assert_eq!(
            extract_cookie_header(headers),
            "ltuid_v2=999; ltoken_v2=xyz"
        );
    }

    #[test]
    fn extracts_from_curl_bash_and_cookie_flag() {
        let curl_h = "curl 'https://api.blablalink.com/api/user/CheckLogin' \\\n  -H 'accept: application/json' \\\n  -H 'cookie: game_token=aaa; game_openid=bbb' \\\n  -H 'origin: https://www.blablalink.com'";
        assert_eq!(
            extract_cookie_header(curl_h),
            "game_token=aaa; game_openid=bbb"
        );

        let curl_b = "curl 'https://www.hoyolab.com/' -b 'ltuid_v2=1; ltoken_v2=2'";
        assert_eq!(extract_cookie_header(curl_b), "ltuid_v2=1; ltoken_v2=2");

        // A literal `^` inside bash quotes is data, not a cmd escape.
        let caret = "curl 'https://x.example/' -H 'cookie: a=b^c; d=e'";
        assert_eq!(extract_cookie_header(caret), "a=b^c; d=e");

        // `$'…'` ANSI-C quoting (DevTools' bash output for values with `'` or `!`).
        let ansi = "curl 'https://x.example/' \\\n  -H $'cookie: a=it\\'s; b=hi\\u0021' \\\n  --compressed";
        assert_eq!(extract_cookie_header(ansi), "a=it's; b=hi!");

        // `-b cookies.txt` names a cookie jar, so keep looking for a real cookie header.
        let jar = "curl 'https://x.example/' -b jar.txt -H 'Cookie: a=1'";
        assert_eq!(extract_cookie_header(jar), "a=1");
        let inline = "curl 'https://x.example/' --cookie='a=1; b=2'";
        assert_eq!(extract_cookie_header(inline), "a=1; b=2");
    }

    #[test]
    fn extracts_from_curl_cmd_caret_quoting() {
        // Chrome "Copy as cURL (cmd)": `^"…^"` arguments, `^` continuations, caret escapes,
        // `%^` before an env-var-like character and `^\^"` for a literal quote.
        for nl in ["\n", "\r\n"] {
            let cmd = format!(
                "curl ^\"https://www.hoyolab.com/^\" ^{nl}  -H ^\"accept: */*^\" ^{nl}  -H ^\"cookie: a=1^&2; b=^%^2F; c=x^^y; d=^\\^\"q^\\^\"^\" ^{nl}  --compressed"
            );
            assert_eq!(extract_cookie_header(&cmd), "a=1&2; b=%2F; c=x^y; d=\"q\"", "{cmd:?}");
        }
        // Older DevTools cmd output: plain `"` quoting, `"%"` to break env-var expansion.
        let old = "curl \"https://www.hoyolab.com/\" ^\n -H \"Cookie: a=1\"%\"2F; b=2\" --compressed";
        assert_eq!(extract_cookie_header(old), "a=1%2F; b=2");
    }

    #[test]
    fn extracts_from_two_line_devtools_header_copy() {
        let block = ":authority\nbbs-api-os.hoyolab.com\naccept\n*/*\ncookie\nltuid_v2=1; ltoken_v2=2\nuser-agent\nMozilla/5.0";
        assert_eq!(extract_cookie_header(block), "ltuid_v2=1; ltoken_v2=2");
        let crlf = "Accept\r\n*/*\r\nCookie:\r\nltuid_v2=1; ltoken_v2=2\r\n";
        assert_eq!(extract_cookie_header(crlf), "ltuid_v2=1; ltoken_v2=2");
        // A bare `cookie` followed by another header's `name: value` line is not a value.
        let not_value = "cookie\nuser-agent: x=y\nltuid_v2=1";
        assert_ne!(extract_cookie_header(not_value), "user-agent: x=y");
    }

    #[test]
    fn provider_readiness_checks() {
        let mut hoyo = BTreeMap::new();
        hoyo.insert("ltuid_v2".into(), "123".into());
        assert!(!LoginProvider::Hoyolab.has_required_cookies(&hoyo));
        hoyo.insert("ltoken_v2".into(), "secret".into());
        assert!(LoginProvider::Hoyolab.has_required_cookies(&hoyo));
        // ltoken_v2 + ltuid_v2 alone should keep settling until cookie_token_v2 + account_id_v2 arrive
        // or the bounded settle timeout elapses.
        assert!(!LoginProvider::Hoyolab.has_preferred_cookies(&hoyo));
        assert!(should_continue_settling(
            LoginProvider::Hoyolab,
            &hoyo,
            Duration::from_secs(1)
        ));
        assert!(!should_continue_settling(
            LoginProvider::Hoyolab,
            &hoyo,
            LoginProvider::Hoyolab.companion_settle_timeout()
        ));

        // Once cookie_token_v2 + account_id_v2 (or account_mid_v2) appear, settling ends immediately.
        hoyo.insert("cookie_token_v2".into(), "ctok".into());
        assert!(!LoginProvider::Hoyolab.has_preferred_cookies(&hoyo));
        hoyo.insert("account_id_v2".into(), "123".into());
        assert!(LoginProvider::Hoyolab.has_preferred_cookies(&hoyo));
        assert!(!should_continue_settling(
            LoginProvider::Hoyolab,
            &hoyo,
            Duration::from_secs(1)
        ));

        let mut hoyo_mid = BTreeMap::new();
        hoyo_mid.insert("ltuid_v2".into(), "123".into());
        hoyo_mid.insert("ltoken_v2".into(), "secret".into());
        hoyo_mid.insert("cookie_token_v2".into(), "ctok".into());
        hoyo_mid.insert("account_mid_v2".into(), "mid_abc".into());
        assert!(LoginProvider::Hoyolab.has_preferred_cookies(&hoyo_mid));

        let urls = LoginProvider::Hoyolab.cookie_urls();
        assert_eq!(urls.first().copied(), Some("https://account.hoyoverse.com/"));
        assert!(urls.contains(&"https://act.hoyolab.com/"));
        assert!(urls.contains(&"https://public-operation-hk4e.hoyolab.com/"));
        assert!(urls.contains(&"https://sg-hk4e-api.hoyolab.com/"));

        let mut skport = BTreeMap::new();
        skport.insert("ACCOUNT_TOKEN".into(), "tok123".into());
        assert!(LoginProvider::Skport.has_required_cookies(&skport));
        assert_eq!(
            LoginProvider::Skport.format_captured(&skport),
            "ACCOUNT_TOKEN=tok123"
        );

        let mut blabla = BTreeMap::new();
        blabla.insert("game_token".into(), "gt".into());
        assert!(!LoginProvider::Blablalink.has_required_cookies(&blabla));
        blabla.insert("game_openid".into(), "oid".into());
        assert!(LoginProvider::Blablalink.has_required_cookies(&blabla));
    }
}
