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
                "https://www.hoyolab.com/",
                "https://bbs-api-os.hoyolab.com/",
                "https://api-account-os.hoyolab.com/",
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
    try {
      if (window.top && window.top !== window) {
        window.top.postMessage({ __halcyonSkportToken: tok }, '*');
      }
    } catch (_) {}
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
      if (ev && ev.data && typeof ev.data.__halcyonSkportToken === 'string') {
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
/// - full DevTools "Request Headers" multi-line block
/// - `Copy as cURL` (`-H 'cookie: ...'`, `-b '...'`, `--cookie '...'`)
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
        for line in trimmed.lines() {
            let l = line.trim();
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

fn extract_from_curl(input: &str) -> Option<String> {
    // Collapse bash/cmd line continuations (`\` + newline or `^` + newline)
    let normalized = input
        .replace("\\\r\n", " ")
        .replace("\\\n", " ")
        .replace("^\r\n", " ")
        .replace("^\n", " ");

    // Scan quoted segments after -H / --header / -b / --cookie
    let chars: Vec<char> = normalized.chars().collect();
    let mut i = 0;
    let mut expect_cookie_arg = false;
    let mut expect_header_arg = false;

    while i < chars.len() {
        while i < chars.len() && chars[i].is_whitespace() {
            i += 1;
        }
        if i >= chars.len() {
            break;
        }

        let token = if chars[i] == '\'' || chars[i] == '"' {
            let quote = chars[i];
            i += 1;
            let mut buf = String::new();
            while i < chars.len() {
                if chars[i] == '^' && quote == '"' && i + 1 < chars.len() {
                    // Windows CMD cURL escaping (`^"` / `^%`)
                    i += 1;
                    buf.push(chars[i]);
                    i += 1;
                    continue;
                }
                if chars[i] == '\\' && quote == '"' && i + 1 < chars.len() {
                    i += 1;
                    buf.push(chars[i]);
                    i += 1;
                    continue;
                }
                if chars[i] == quote {
                    i += 1;
                    break;
                }
                buf.push(chars[i]);
                i += 1;
            }
            buf
        } else {
            let start = i;
            while i < chars.len() && !chars[i].is_whitespace() {
                i += 1;
            }
            chars[start..i].iter().collect()
        };

        if expect_cookie_arg {
            return Some(token);
        }
        if expect_header_arg {
            expect_header_arg = false;
            if let Some(rest) = strip_cookie_header_prefix(token.trim()) {
                return Some(rest.to_string());
            }
            continue;
        }

        match token.as_str() {
            "-b" | "--cookie" => expect_cookie_arg = true,
            "-H" | "--header" => expect_header_arg = true,
            _ => {}
        }
    }
    None
}

fn clean_cookie_value(raw: &str) -> String {
    raw.trim()
        .trim_matches('"')
        .trim_matches('\'')
        .replace(['\r', '\n'], "")
        .trim()
        .to_string()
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
            // Brief settle pause so companion cookies (e.g. cookie_token_v2, game_uid) finish writing
            std::thread::sleep(Duration::from_millis(1000));
            if ACTIVE_LOGIN_GEN.load(Ordering::SeqCst) != my_gen {
                return Err("Sign-in cancelled.".to_string());
            }

            let final_cookies = app
                .get_webview_window(LOGIN_WINDOW_LABEL)
                .map(|w| collect_provider_cookies(&w, &cookie_urls))
                .filter(|m| provider.has_required_cookies(m))
                .unwrap_or(cookies);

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
    let mut content_length: usize = 0;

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
                        for line in headers_str.lines().skip(1) {
                            if let Some((k, v)) = line.split_once(':') {
                                if k.trim().eq_ignore_ascii_case("content-length") {
                                    content_length = v.trim().parse::<usize>().unwrap_or(0);
                                }
                            }
                        }
                    }
                }
                if let Some(hend) = header_end {
                    if raw.len() >= hend + content_length {
                        break;
                    }
                }
                if raw.len() > 128 * 1024 {
                    break;
                }
            }
            Err(_) => break,
        }
    }

    let Some(hend) = header_end else {
        return false;
    };
    let head = String::from_utf8_lossy(&raw[..hend]);
    let first_line = head.lines().next().unwrap_or("");
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let path = parts.next().unwrap_or("/");

    if method == "POST" && path == "/result" {
        let body_end = (hend + content_length).min(raw.len());
        let body = &raw[hend..body_end];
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
    }

    #[test]
    fn provider_readiness_checks() {
        let mut hoyo = BTreeMap::new();
        hoyo.insert("ltuid_v2".into(), "123".into());
        assert!(!LoginProvider::Hoyolab.has_required_cookies(&hoyo));
        hoyo.insert("ltoken_v2".into(), "secret".into());
        assert!(LoginProvider::Hoyolab.has_required_cookies(&hoyo));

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
