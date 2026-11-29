use std::collections::BTreeMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};

const LOGIN_WINDOW_LABEL: &str = "account-login";
const CHROME_UA: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

static ACTIVE_LOGIN_GEN: AtomicU64 = AtomicU64::new(0);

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
            Self::Skport => "https://game.skport.com/",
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
                "https://game.skport.com/",
                "https://www.skport.com/",
                "https://skport.com/",
                "https://zonai.skport.com/",
                "https://as.gryphline.com/",
            ],
            Self::Blablalink => &[
                "https://www.blablalink.com/",
                "https://api.blablalink.com/",
                "https://blablalink.com/",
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
            Self::Skport => has_nonempty("ACCOUNT_TOKEN"),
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
        }
        cookies
            .iter()
            .filter(|(_, v)| !v.trim().is_empty())
            .map(|(k, v)| format!("{k}={v}"))
            .collect::<Vec<_>>()
            .join("; ")
    }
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
        let _ = win.close();
    }
}

fn collect_provider_cookies(
    win: &tauri::WebviewWindow,
    provider: LoginProvider,
) -> BTreeMap<String, String> {
    let mut merged = BTreeMap::new();
    for raw_url in provider.cookie_urls() {
        if let Ok(url) = Url::parse(raw_url) {
            if let Ok(list) = win.cookies_for_url(url) {
                for c in list {
                    let name = c.name().trim().to_string();
                    let val = c.value().trim().to_string();
                    if !name.is_empty() && !val.is_empty() {
                        merged.insert(name, val);
                    }
                }
            }
        }
    }
    merged
}

pub fn open_account_login_blocking(app: AppHandle, provider_str: String) -> Result<String, String> {
    let provider = LoginProvider::parse(&provider_str)?;
    let my_gen = ACTIVE_LOGIN_GEN.fetch_add(1, Ordering::SeqCst) + 1;

    // Close any previous login window cleanly first
    if let Some(existing) = app.get_webview_window(LOGIN_WINDOW_LABEL) {
        let _ = existing.close();
        for _ in 0..20 {
            if app.get_webview_window(LOGIN_WINDOW_LABEL).is_none() {
                break;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    let start_url = Url::parse(provider.start_url())
        .map_err(|e| format!("Invalid login URL: {e}"))?;

    let win = WebviewWindowBuilder::new(&app, LOGIN_WINDOW_LABEL, WebviewUrl::External(start_url))
        .title(provider.window_title())
        .inner_size(980.0, 740.0)
        .min_inner_size(640.0, 520.0)
        .center()
        .resizable(true)
        .decorations(true)
        .incognito(true)
        .user_agent(CHROME_UA)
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
            if let Some(w) = app.get_webview_window(LOGIN_WINDOW_LABEL) {
                let _ = w.close();
            }
            return Err("Sign-in timed out after 5 minutes. Please try again.".to_string());
        }

        let Some(current_win) = app.get_webview_window(LOGIN_WINDOW_LABEL) else {
            return Err("Sign-in cancelled.".to_string());
        };

        let cookies = collect_provider_cookies(&current_win, provider);
        if provider.has_required_cookies(&cookies) {
            // Brief settle pause so companion cookies (e.g. cookie_token_v2, game_uid) finish writing
            std::thread::sleep(Duration::from_millis(1000));
            let final_cookies = app
                .get_webview_window(LOGIN_WINDOW_LABEL)
                .map(|w| collect_provider_cookies(&w, provider))
                .filter(|m| provider.has_required_cookies(m))
                .unwrap_or(cookies);

            if let Some(w) = app.get_webview_window(LOGIN_WINDOW_LABEL) {
                let _ = w.close();
            }

            let captured = provider.format_captured(&final_cookies);
            if captured.trim().is_empty() {
                return Err("Could not read session cookies from sign-in window.".to_string());
            }
            return Ok(captured);
        }

        std::thread::sleep(Duration::from_millis(550));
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
