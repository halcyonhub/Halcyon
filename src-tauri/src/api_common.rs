//! Shared infrastructure for Halcyon's game-API and profile modules:
//! - App data & cache directories (using `%APPDATA%\Halcyon` with dynamic workspace fallback)
//! - Thread-safe TTL, keyed-TTL, disk-backed catalog, and region-map caches
//! - Atomic JSON file & disk snapshot helpers (always via `crate::http_client::atomic_write`)
//! - Uniform JSON extraction, URL percent-encoding/decoding, cookie parsing, and HTTP JSON helpers
//! - Pure-std SHA-1, SHA-256, HMAC-SHA1, and HMAC-SHA256 primitives

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::hash::Hash;
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock, RwLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::http_client::{self, atomic_write};

/* ===========================
   DIRECTORIES & PATHS
=========================== */

/// `%APPDATA%\Halcyon`, falling back to `<workspace_root>\Halcyon` when `APPDATA` is unset.
pub fn halcyon_data_dir() -> PathBuf {
    std::env::var_os("APPDATA")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(crate::setup_manager::automation_root_dir)
        .join("Halcyon")
}

/// `%APPDATA%\Halcyon\cache`.
pub fn halcyon_cache_dir() -> PathBuf {
    halcyon_data_dir().join("cache")
}

pub fn halcyon_data_file(name: &str) -> PathBuf {
    halcyon_data_dir().join(name)
}

pub fn halcyon_cache_file(name: &str) -> PathBuf {
    halcyon_cache_dir().join(name)
}

/* ===========================
   TIME & CIVIL DATE HELPERS
=========================== */

pub fn unix_now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn unix_now_i64() -> i64 {
    unix_now_secs() as i64
}

pub fn file_modified_unix_secs(path: &Path) -> Option<i64> {
    fs::metadata(path)
        .ok()?
        .modified()
        .ok()?
        .duration_since(UNIX_EPOCH)
        .ok()
        .map(|d| d.as_secs() as i64)
}

/// Howard Hinnant's civil-from-days inverse: days since 1970-01-01.
pub fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = y - if m <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

/* ===========================
   THREAD-SAFE GENERIC CACHES
=========================== */

/// Single-slot in-memory TTL cache backed by `OnceLock<RwLock<_>>` so it can live in a `static`.
pub struct TimedCache<T> {
    inner: OnceLock<RwLock<Option<(Instant, T)>>>,
}

impl<T> Default for TimedCache<T> {
    fn default() -> Self {
        Self::new()
    }
}

impl<T> TimedCache<T> {
    pub const fn new() -> Self {
        Self {
            inner: OnceLock::new(),
        }
    }

    fn lock(&self) -> &RwLock<Option<(Instant, T)>> {
        self.inner.get_or_init(|| RwLock::new(None))
    }

    pub fn set(&self, value: T) {
        if let Ok(mut guard) = self.lock().write() {
            *guard = Some((Instant::now(), value));
        }
    }

    pub fn clear(&self) {
        if let Ok(mut guard) = self.lock().write() {
            *guard = None;
        }
    }

    pub fn update_in_place(&self, f: impl FnOnce(&mut T)) {
        if let Ok(mut guard) = self.lock().write() {
            if let Some((_, val)) = guard.as_mut() {
                f(val);
            }
        }
    }
}

impl<T: Clone> TimedCache<T> {
    pub fn get(&self, ttl: Duration) -> Option<T> {
        let guard = self.lock().read().ok()?;
        let (at, val) = guard.as_ref()?;
        (at.elapsed() < ttl).then(|| val.clone())
    }
}

/// Keyed in-memory TTL cache backed by `OnceLock<RwLock<HashMap<K, (Instant, T)>>>`.
pub struct KeyedTimedCache<K, T> {
    inner: OnceLock<RwLock<HashMap<K, (Instant, T)>>>,
}

impl<K, T> Default for KeyedTimedCache<K, T> {
    fn default() -> Self {
        Self::new()
    }
}

impl<K, T> KeyedTimedCache<K, T> {
    pub const fn new() -> Self {
        Self {
            inner: OnceLock::new(),
        }
    }

    fn lock(&self) -> &RwLock<HashMap<K, (Instant, T)>> {
        self.inner.get_or_init(|| RwLock::new(HashMap::new()))
    }
}

impl<K: Eq + Hash, T: Clone> KeyedTimedCache<K, T> {
    pub fn get(&self, key: &K, ttl: Duration) -> Option<T> {
        self.get_with_ttl(key, |_| ttl)
    }

    pub fn get_with_ttl<F>(&self, key: &K, ttl_fn: F) -> Option<T>
    where
        F: FnOnce(&T) -> Duration,
    {
        let guard = self.lock().read().ok()?;
        let (at, val) = guard.get(key)?;
        (at.elapsed() < ttl_fn(val)).then(|| val.clone())
    }

    pub fn insert(&self, key: K, value: T) {
        if let Ok(mut guard) = self.lock().write() {
            guard.insert(key, (Instant::now(), value));
        }
    }

    /// Insert an entry and evict the oldest entry when `max_entries` is reached.
    pub fn insert_bounded(&self, key: K, value: T, max_entries: usize)
    where
        K: Clone,
    {
        if let Ok(mut guard) = self.lock().write() {
            if !guard.contains_key(&key) && guard.len() >= max_entries {
                if let Some(oldest_key) = guard
                    .iter()
                    .min_by_key(|(_, (at, _))| *at)
                    .map(|(k, _)| k.clone())
                {
                    guard.remove(&oldest_key);
                }
            }
            guard.insert(key, (Instant::now(), value));
        }
    }

    pub fn remove(&self, key: &K) {
        if let Ok(mut guard) = self.lock().write() {
            guard.remove(key);
        }
    }

    pub fn clear(&self) {
        if let Ok(mut guard) = self.lock().write() {
            guard.clear();
        }
    }
}

/// Memory + disk catalog cache with retry-cooldown and stale-data fallback.
/// Used for game metadata tables (Arknights, NIKKE, stage/avatar catalogs) fetched from CDNs.
struct CatalogState<T> {
    data: Option<Arc<T>>,
    loaded_at: i64,
    last_fetch_attempt: Option<Instant>,
}

impl<T> Default for CatalogState<T> {
    fn default() -> Self {
        Self {
            data: None,
            loaded_at: 0,
            last_fetch_attempt: None,
        }
    }
}

pub struct CatalogCache<T> {
    inner: OnceLock<RwLock<CatalogState<T>>>,
}

impl<T> Default for CatalogCache<T> {
    fn default() -> Self {
        Self::new()
    }
}

impl<T> CatalogCache<T> {
    pub const fn new() -> Self {
        Self {
            inner: OnceLock::new(),
        }
    }

    fn lock(&self) -> &RwLock<CatalogState<T>> {
        self.inner.get_or_init(|| RwLock::new(CatalogState::default()))
    }

    /// Return a fresh in-memory `Arc<T>`, lazily loading from disk once and refreshing from
    /// the network outside the lock when `is_fresh(&val, loaded_at, now)` returns `false`.
    /// Failed or empty refreshes respect `retry_cooldown_secs` and fall back to stale data.
    pub fn get_or_refresh<IsFresh, LoadDisk, Fetch, IsUsable>(
        &self,
        retry_cooldown_secs: u64,
        is_fresh: IsFresh,
        load_disk: LoadDisk,
        fetch: Fetch,
        is_usable: IsUsable,
    ) -> Arc<T>
    where
        T: Default,
        IsFresh: Fn(&T, i64, i64) -> bool,
        LoadDisk: FnOnce() -> Option<(T, i64)>,
        Fetch: FnOnce() -> T,
        IsUsable: Fn(&T) -> bool,
    {
        let now = unix_now_i64();
        let lock = self.lock();
        let cooldown = |t: &Option<Instant>| {
            t.is_some_and(|at| at.elapsed().as_secs() < retry_cooldown_secs)
        };

        if let Ok(guard) = lock.read() {
            if let Some(ref cur) = guard.data {
                if is_fresh(cur, guard.loaded_at, now) {
                    return Arc::clone(cur);
                }
            }
        }

        if let Ok(mut guard) = lock.write() {
            if guard.data.is_none() {
                if let Some((disk_val, ts)) = load_disk() {
                    let arc = Arc::new(disk_val);
                    guard.loaded_at = ts;
                    guard.data = Some(Arc::clone(&arc));
                    if is_fresh(&arc, ts, now) {
                        return arc;
                    }
                }
            } else if let Some(ref cur) = guard.data {
                if is_fresh(cur, guard.loaded_at, now) {
                    return Arc::clone(cur);
                }
            }

            if cooldown(&guard.last_fetch_attempt) {
                return guard
                    .data
                    .as_ref()
                    .map(Arc::clone)
                    .unwrap_or_else(|| Arc::new(T::default()));
            }
            guard.last_fetch_attempt = Some(Instant::now());
        }

        let fresh = fetch();
        let usable = is_usable(&fresh);
        if let Ok(mut guard) = lock.write() {
            guard.last_fetch_attempt = Some(Instant::now());
            if usable {
                let arc = Arc::new(fresh);
                guard.data = Some(Arc::clone(&arc));
                guard.loaded_at = now;
                return arc;
            }
            if let Some(ref existing) = guard.data {
                return Arc::clone(existing);
            }
        }
        Arc::new(fresh)
    }
}

/// Region-partitioned `HashMap<K, V>` backed by one JSON file per region and an in-memory `RwLock`.
pub struct RegionMapCache<K, V> {
    inner: OnceLock<RwLock<HashMap<String, HashMap<K, V>>>>,
}

impl<K, V> Default for RegionMapCache<K, V> {
    fn default() -> Self {
        Self::new()
    }
}

impl<K, V> RegionMapCache<K, V> {
    pub const fn new() -> Self {
        Self {
            inner: OnceLock::new(),
        }
    }

    fn lock(&self) -> &RwLock<HashMap<String, HashMap<K, V>>> {
        self.inner.get_or_init(|| RwLock::new(HashMap::new()))
    }
}

impl<K, V> RegionMapCache<K, V>
where
    K: Eq + Hash + Clone + Serialize + DeserializeOwned,
    V: Clone + Serialize + DeserializeOwned,
{
    pub fn load(&self, region: &str, disk_path: &Path) -> HashMap<K, V> {
        let lock = self.lock();
        if let Ok(guard) = lock.read() {
            if let Some(map) = guard.get(region) {
                return map.clone();
            }
        }
        let disk: HashMap<K, V> = load_json_file(disk_path).unwrap_or_default();
        if let Ok(mut guard) = lock.write() {
            guard.insert(region.to_string(), disk.clone());
        }
        disk
    }

    pub fn save(&self, region: &str, disk_path: &Path, map: &HashMap<K, V>) {
        if let Ok(mut guard) = self.lock().write() {
            guard.insert(region.to_string(), map.clone());
        }
        let _ = save_json_file(disk_path, map);
    }

    /// Load the region's cached map, fetch any keys for which `needs_fetch` returns `true`
    /// in parallel chunks of `batch_size`, and persist updates atomically if anything changed.
    pub fn ensure_batched<Needs, Fetch>(
        &self,
        region: &str,
        disk_path: &Path,
        keys: &[K],
        batch_size: usize,
        needs_fetch: Needs,
        fetch_one: Fetch,
    ) -> HashMap<K, V>
    where
        K: Send + Sync,
        V: Send,
        Needs: Fn(&K, Option<&V>) -> bool,
        Fetch: Fn(&K) -> Option<V> + Sync,
    {
        let mut cache = self.load(region, disk_path);
        let missing: Vec<K> = keys
            .iter()
            .filter(|k| needs_fetch(k, cache.get(*k)))
            .cloned()
            .collect();
        if missing.is_empty() {
            return cache;
        }

        let mut dirty = false;
        let fetch_ref = &fetch_one;
        for chunk in missing.chunks(batch_size.max(1)) {
            let fetched: Vec<(K, Option<V>)> = std::thread::scope(|s| {
                let handles: Vec<_> = chunk
                    .iter()
                    .map(|k| {
                        let k_owned = k.clone();
                        s.spawn(move || {
                            let val = fetch_ref(&k_owned);
                            (k_owned, val)
                        })
                    })
                    .collect();
                handles.into_iter().filter_map(|h| h.join().ok()).collect()
            });
            for (k, val) in fetched {
                if let Some(v) = val {
                    cache.insert(k, v);
                    dirty = true;
                }
            }
        }
        if dirty {
            self.save(region, disk_path, &cache);
        }
        cache
    }
}

/* ===========================
   ATOMIC DISK JSON & SNAPSHOTS
=========================== */

pub fn load_json_file<T: DeserializeOwned>(path: &Path) -> Option<T> {
    let text = fs::read_to_string(path).ok()?;
    serde_json::from_str(&text).ok()
}

pub fn save_json_file<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let text = serde_json::to_string(value)
        .map_err(|e| format!("Failed to serialize JSON: {e}"))?;
    atomic_write(path, text.as_bytes())
}

pub fn save_json_pretty<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let text = serde_json::to_string_pretty(value)
        .map_err(|e| format!("Failed to serialize JSON: {e}"))?;
    atomic_write(path, text.as_bytes())
}

pub fn remove_file_quiet(path: &Path) {
    if path.exists() {
        let _ = fs::remove_file(path);
    }
}

/// Timestamped JSON envelope for non-secret disk caches (`fetched_at` in Unix seconds).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiskSnapshot<T> {
    pub fetched_at: u64,
    pub data: T,
}

pub fn load_disk_snapshot<T: DeserializeOwned>(path: &Path) -> Option<DiskSnapshot<T>> {
    load_json_file(path)
}

pub fn save_disk_snapshot<T: Serialize>(
    path: &Path,
    data: &T,
    fetched_at: u64,
) -> Result<(), String> {
    #[derive(Serialize)]
    struct DiskSnapshotRef<'a, T> {
        fetched_at: u64,
        data: &'a T,
    }
    save_json_file(path, &DiskSnapshotRef { fetched_at, data })
}

pub fn clear_disk_snapshot(path: &Path) {
    remove_file_quiet(path);
}

/* ===========================
   JSON EXTRACTION HELPERS
=========================== */

pub fn jstr(v: Option<&Value>) -> String {
    match v {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

pub fn jopt_str(v: Option<&Value>) -> Option<String> {
    let s = jstr(v);
    (!s.is_empty()).then_some(s)
}

pub fn ji64(v: Option<&Value>) -> i64 {
    match v {
        Some(Value::Number(n)) => n
            .as_i64()
            .or_else(|| n.as_f64().map(|f| f as i64))
            .unwrap_or(0),
        Some(Value::String(s)) => s.trim().parse::<i64>().unwrap_or(0),
        _ => 0,
    }
}

pub fn ji32(v: Option<&Value>) -> i32 {
    ji64(v) as i32
}

pub fn ju64(v: Option<&Value>) -> u64 {
    ji64(v).max(0) as u64
}

pub fn ju32(v: Option<&Value>) -> u32 {
    ji64(v).max(0) as u32
}

pub fn ju8(v: Option<&Value>) -> u8 {
    ji64(v).clamp(0, u8::MAX as i64) as u8
}

pub fn jf64(v: Option<&Value>) -> f64 {
    match v {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        Some(Value::String(s)) => s.trim().parse::<f64>().unwrap_or(0.0),
        _ => 0.0,
    }
}

pub fn jbool(v: Option<&Value>) -> bool {
    match v {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_i64().unwrap_or(0) != 0,
        Some(Value::String(s)) => matches!(s.trim().to_ascii_lowercase().as_str(), "true" | "1"),
        _ => false,
    }
}

pub fn jopt_i32(v: Option<&Value>) -> Option<i32> {
    match v {
        Some(Value::Number(n)) => n.as_i64().map(|x| x as i32),
        Some(Value::String(s)) => s.trim().parse::<i32>().ok(),
        _ => None,
    }
}

pub fn jopt_i64(v: Option<&Value>) -> Option<i64> {
    match v {
        Some(Value::Number(n)) => n.as_i64().or_else(|| n.as_f64().map(|f| f as i64)),
        Some(Value::String(s)) => s.trim().parse::<i64>().ok(),
        _ => None,
    }
}

pub fn jstr_key(v: &Value, key: &str) -> String {
    jstr(v.get(key))
}

pub fn ji32_key(v: &Value, key: &str) -> i32 {
    ji32(v.get(key))
}

pub fn ji64_key(v: &Value, key: &str) -> i64 {
    ji64(v.get(key))
}

/* ===========================
   URL, COOKIE & TEXT HELPERS
=========================== */

const HEX_UPPER: &[u8; 16] = b"0123456789ABCDEF";

fn percent_encode_inner(input: &str, space_as_plus: bool) -> String {
    let mut out = String::with_capacity(input.len() + input.len() / 4);
    for b in input.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            b' ' if space_as_plus => out.push('+'),
            _ => {
                out.push('%');
                out.push(HEX_UPPER[(b >> 4) as usize] as char);
                out.push(HEX_UPPER[(b & 0x0f) as usize] as char);
            }
        }
    }
    out
}

/// RFC 3986 percent-encoding (`%20` for spaces).
pub fn percent_encode(input: &str) -> String {
    percent_encode_inner(input, false)
}

/// `application/x-www-form-urlencoded` percent-encoding (`+` for spaces).
pub fn percent_encode_form(input: &str) -> String {
    percent_encode_inner(input, true)
}

fn from_hex_byte(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

/// Percent-decode a string, optionally translating `+` into spaces (for query/form components).
pub fn percent_decode(input: &str, plus_as_space: bool) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (from_hex_byte(bytes[i + 1]), from_hex_byte(bytes[i + 2]))
            {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        } else if plus_as_space && bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Look up a `name=value` entry inside a `;`-delimited Cookie header (case-insensitive name match).
pub fn parse_cookie_value(cookie: &str, name: &str) -> Option<String> {
    for part in cookie.split(';') {
        if let Some((k, v)) = part.trim().split_once('=') {
            if k.trim().eq_ignore_ascii_case(name) {
                let cleaned = v.trim().trim_matches('"').to_string();
                if !cleaned.is_empty() {
                    return Some(cleaned);
                }
            }
        }
    }
    None
}

/// Strip `<...>` HTML or rich-text markup tags without altering inner text.
pub fn strip_angle_tags(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut in_tag = false;
    for ch in raw.chars() {
        match ch {
            '<' => in_tag = true,
            '>' if in_tag => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out
}

pub fn title_case_ascii(s: &str) -> String {
    let mut chars = s.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => String::new(),
    }
}

/* ===========================
   HTTP JSON / TEXT HELPERS
=========================== */

pub fn http_get_json(url: &str, headers: &[(&str, &str)], timeout_secs: u64) -> Result<Value, String> {
    let resp = http_client::get(url, headers, timeout_secs)?;
    if !resp.is_success() {
        return Err(format!("HTTP {}", resp.status));
    }
    serde_json::from_slice(&resp.body).map_err(|e| format!("Invalid JSON: {e}"))
}

pub fn http_post_json_val(
    url: &str,
    headers: &[(&str, &str)],
    body: &Value,
    timeout_secs: u64,
) -> Result<Value, String> {
    let payload = body.to_string();
    let resp = http_client::post_json(url, headers, &payload, timeout_secs)?;
    if !resp.is_success() {
        return Err(format!("HTTP {}", resp.status));
    }
    serde_json::from_slice(&resp.body).map_err(|e| format!("Invalid JSON: {e}"))
}

pub fn http_get_text(url: &str, headers: &[(&str, &str)], timeout_secs: u64) -> Result<String, String> {
    let resp = http_client::get(url, headers, timeout_secs)?;
    if !resp.is_success() {
        return Err(format!("HTTP {}", resp.status));
    }
    Ok(resp.text_lossy())
}

/* ===========================
   PURE-STD CRYPTO (SHA-1 / SHA-256 / HMAC)
=========================== */

pub fn sha1(data: &[u8]) -> [u8; 20] {
    let (mut h0, mut h1, mut h2, mut h3, mut h4): (u32, u32, u32, u32, u32) = (
        0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0,
    );

    let bit_len = (data.len() as u64) * 8;
    let mut msg = Vec::with_capacity(data.len() + 72);
    msg.extend_from_slice(data);
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0x00);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in msg.chunks_exact(64) {
        let mut w = [0u32; 80];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }

        let (mut a, mut b, mut c, mut d, mut e) = (h0, h1, h2, h3, h4);
        for (i, &wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | ((!b) & d), 0x5A827999u32),
                20..=39 => (b ^ c ^ d, 0x6ED9EBA1u32),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1BBCDCu32),
                _ => (b ^ c ^ d, 0xCA62C1D6u32),
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }

        h0 = h0.wrapping_add(a);
        h1 = h1.wrapping_add(b);
        h2 = h2.wrapping_add(c);
        h3 = h3.wrapping_add(d);
        h4 = h4.wrapping_add(e);
    }

    let mut out = [0u8; 20];
    for (i, word) in [h0, h1, h2, h3, h4].iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

const SHA256_K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

pub fn sha256(data: &[u8]) -> [u8; 32] {
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];

    let bit_len = (data.len() as u64) * 8;
    let mut msg = Vec::with_capacity(data.len() + 72);
    msg.extend_from_slice(data);
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0x00);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in msg.chunks_exact(64) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let t1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(SHA256_K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let t2 = s0.wrapping_add(maj);

            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(t1);
            d = c;
            c = b;
            b = a;
            a = t1.wrapping_add(t2);
        }

        for (slot, delta) in h.iter_mut().zip([a, b, c, d, e, f, g, hh]) {
            *slot = slot.wrapping_add(delta);
        }
    }

    let mut out = [0u8; 32];
    for (i, word) in h.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

fn hmac_hex<const N: usize>(hash: fn(&[u8]) -> [u8; N], key: &[u8], msg: &[u8]) -> String {
    let mut key_block = [0u8; 64];
    if key.len() > 64 {
        let digest = hash(key);
        key_block[..N].copy_from_slice(&digest);
    } else {
        key_block[..key.len()].copy_from_slice(key);
    }

    let mut ipad = [0x36u8; 64];
    let mut opad = [0x5cu8; 64];
    for i in 0..64 {
        ipad[i] ^= key_block[i];
        opad[i] ^= key_block[i];
    }

    let mut inner = Vec::with_capacity(64 + msg.len());
    inner.extend_from_slice(&ipad);
    inner.extend_from_slice(msg);
    let inner_hash = hash(&inner);

    let mut outer = Vec::with_capacity(64 + N);
    outer.extend_from_slice(&opad);
    outer.extend_from_slice(&inner_hash);
    let final_hash = hash(&outer);

    let mut hex = String::with_capacity(N * 2);
    for b in final_hash {
        hex.push_str(&format!("{b:02x}"));
    }
    hex
}

pub fn hmac_sha1_hex(key: &[u8], msg: &[u8]) -> String {
    hmac_hex(sha1, key, msg)
}

pub fn hmac_sha256_hex(key: &[u8], msg: &[u8]) -> String {
    hmac_hex(sha256, key, msg)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn crypto_rfc_vectors() {
        assert_eq!(
            hmac_sha1_hex(b"key", b"The quick brown fox jumps over the lazy dog"),
            "de7c9b85b8b78aa6bc8a7a36f70a90701c9db4d9"
        );
        let h256: String = sha256(b"abc").iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(
            h256,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            hmac_sha256_hex(b"key", b"The quick brown fox jumps over the lazy dog"),
            "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8"
        );
    }

    #[test]
    fn json_and_percent_helpers_work() {
        let v = json!({ "s": " hi ", "n": 42, "f": 3.5, "b": "true", "ns": " 7 " });
        assert_eq!(jstr(v.get("s")), "hi");
        assert_eq!(jstr(v.get("n")), "42");
        assert_eq!(ji64(v.get("ns")), 7);
        assert_eq!(jf64(v.get("f")), 3.5);
        assert!(jbool(v.get("b")));
        assert_eq!(percent_encode("a b+c"), "a%20b%2Bc");
        assert_eq!(percent_encode_form("a b+c"), "a+b%2Bc");
        assert_eq!(percent_decode("a+b%2Bc", true), "a b+c");
        assert_eq!(percent_decode("a+b%20c", false), "a+b c");
        assert_eq!(parse_cookie_value("foo=1; Bar=\"baz\"", "bar").as_deref(), Some("baz"));
        assert_eq!(strip_angle_tags("<b>Hello</b> <i>world</i>"), "Hello world");
    }

    #[test]
    fn timed_and_keyed_caches_respect_ttl_and_bounds() {
        let tc: TimedCache<i32> = TimedCache::new();
        assert_eq!(tc.get(Duration::from_secs(60)), None);
        tc.set(99);
        assert_eq!(tc.get(Duration::from_secs(60)), Some(99));
        tc.clear();
        assert_eq!(tc.get(Duration::from_secs(60)), None);

        let kc: KeyedTimedCache<String, i32> = KeyedTimedCache::new();
        kc.insert_bounded("a".into(), 1, 2);
        kc.insert_bounded("b".into(), 2, 2);
        kc.insert_bounded("c".into(), 3, 2);
        assert_eq!(kc.get(&"c".into(), Duration::from_secs(60)), Some(3));
        assert!(kc.lock().read().unwrap().len() <= 2);
    }
}
