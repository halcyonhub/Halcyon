//! Shared security primitives for Halcyon's backend:
//!
//! * [`canonical_child_of`] confines a caller-supplied path to an allowed folder
//!   (traversal, sibling-prefix and symlink/junction escapes are all rejected).
//! * [`dpapi_encrypt_string`] / [`dpapi_decrypt_or_plain`] seal persisted credentials
//!   at rest with Windows DPAPI (current-user scope), stored as `dpapi:v1:<base64>`.
//!   [`seal_secret`] / [`unseal_secret`] wrap them with the lazy-migration rules every
//!   credential store follows.
//! * [`load_or_create_bridge_token`] / [`constant_time_eq`] back the web bridge's
//!   bearer-token authentication.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use std::fs;
use std::path::{Path, PathBuf};

/// Prefix marking a DPAPI-sealed value. The `v1` format is: current-user DPAPI blob,
/// [`DPAPI_ENTROPY`] as optional entropy, standard base64 with padding.
pub const DPAPI_PREFIX: &str = "dpapi:v1:";

/// App-specific secondary entropy so blobs are not openable by a blind
/// `CryptUnprotectData` call from unrelated software running as the same user.
const DPAPI_ENTROPY: &[u8] = b"Halcyon.credentials.v1";

const BRIDGE_TOKEN_BYTES: usize = 32;
const BRIDGE_TOKEN_HEX_LEN: usize = BRIDGE_TOKEN_BYTES * 2;
const BRIDGE_TOKEN_FILE: &str = "bridge_token";

/* ===========================
   PATH CONFINEMENT
=========================== */

/// Resolve `user_path` and return its canonical form only if it lies strictly inside `root`.
///
/// * Relative `user_path`s are resolved against `root`.
/// * Both paths are canonicalized, which resolves `..`, symlinks, junctions and other
///   reparse points, so a link that points outside `root` is rejected by the final
///   component-wise `starts_with` check (`logs_other` is never treated as inside `logs`).
/// * Missing paths are rejected (canonicalization requires the target to exist).
/// * `root` itself is not a child and is rejected.
pub fn canonical_child_of(root: &Path, user_path: &Path) -> Result<PathBuf, String> {
    let canon_root = fs::canonicalize(root)
        .map_err(|e| format!("Allowed folder is unavailable ({}): {e}", root.display()))?;
    let candidate = if user_path.is_absolute() {
        user_path.to_path_buf()
    } else {
        root.join(user_path)
    };
    let canon_user = fs::canonicalize(&candidate)
        .map_err(|_| "Requested file does not exist or is not accessible.".to_string())?;
    if canon_user == canon_root || !canon_user.starts_with(&canon_root) {
        return Err("Requested path is outside the allowed folder.".to_string());
    }
    Ok(canon_user)
}

/* ===========================
   DPAPI AT-REST SEALING
=========================== */

#[cfg(windows)]
mod dpapi {
    use std::ffi::c_void;
    use std::ptr;

    #[repr(C)]
    struct DataBlob {
        cb_data: u32,
        pb_data: *mut u8,
    }

    const CRYPTPROTECT_UI_FORBIDDEN: u32 = 0x1;

    #[link(name = "crypt32")]
    unsafe extern "system" {
        fn CryptProtectData(
            p_data_in: *const DataBlob,
            sz_data_descr: *const u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;
        fn CryptUnprotectData(
            p_data_in: *const DataBlob,
            ppsz_data_descr: *mut *mut u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn LocalFree(h_mem: *mut c_void) -> *mut c_void;
        fn GetLastError() -> u32;
    }

    fn input_blob(bytes: &[u8]) -> Result<DataBlob, String> {
        let len = u32::try_from(bytes.len())
            .map_err(|_| "Credential is too large to protect.".to_string())?;
        Ok(DataBlob {
            cb_data: len,
            // DPAPI only reads input blobs; the mutable pointer is an FFI signature artifact.
            pb_data: bytes.as_ptr() as *mut u8,
        })
    }

    /// Copy a DPAPI-allocated output blob into a Vec, then wipe and `LocalFree` it.
    ///
    /// # Safety
    /// `out` must be a blob filled in by a successful `CryptProtectData`/`CryptUnprotectData`.
    unsafe fn take_output(out: DataBlob) -> Vec<u8> {
        if out.pb_data.is_null() {
            return Vec::new();
        }
        let len = out.cb_data as usize;
        // SAFETY: DPAPI guarantees `pb_data` points to `cb_data` initialized bytes.
        let bytes = unsafe { std::slice::from_raw_parts(out.pb_data, len) }.to_vec();
        // SAFETY: same allocation; wiped byte-by-byte (volatile so it is not elided), then
        // released with LocalFree as the DPAPI contract requires.
        unsafe {
            for i in 0..len {
                ptr::write_volatile(out.pb_data.add(i), 0);
            }
            LocalFree(out.pb_data as *mut c_void);
        }
        bytes
    }

    pub fn protect(plain: &[u8]) -> Result<Vec<u8>, String> {
        let input = input_blob(plain)?;
        let entropy = input_blob(super::DPAPI_ENTROPY)?;
        let mut out = DataBlob {
            cb_data: 0,
            pb_data: ptr::null_mut(),
        };
        // SAFETY: all pointers reference live stack values/slices for the call's duration.
        let ok = unsafe {
            CryptProtectData(
                &input,
                ptr::null(),
                &entropy,
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        };
        if ok == 0 {
            // SAFETY: plain Win32 call with no arguments.
            let code = unsafe { GetLastError() };
            return Err(format!(
                "Windows DPAPI could not protect the credential (error {code})."
            ));
        }
        // SAFETY: the call succeeded, so `out` is a DPAPI-owned allocation.
        Ok(unsafe { take_output(out) })
    }

    pub fn unprotect(sealed: &[u8]) -> Result<Vec<u8>, String> {
        let input = input_blob(sealed)?;
        let entropy = input_blob(super::DPAPI_ENTROPY)?;
        let mut out = DataBlob {
            cb_data: 0,
            pb_data: ptr::null_mut(),
        };
        // SAFETY: all pointers reference live stack values/slices for the call's duration.
        let ok = unsafe {
            CryptUnprotectData(
                &input,
                ptr::null_mut(),
                &entropy,
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        };
        if ok == 0 {
            // SAFETY: plain Win32 call with no arguments.
            let code = unsafe { GetLastError() };
            return Err(format!(
                "Stored credential could not be decrypted for this Windows user (DPAPI error {code}); reconnect the account."
            ));
        }
        // SAFETY: the call succeeded, so `out` is a DPAPI-owned allocation.
        Ok(unsafe { take_output(out) })
    }
}

/// Seal `plain` with current-user DPAPI and encode it as `dpapi:v1:<base64>`.
///
/// Off Windows there is no DPAPI; the value passes through unchanged so the crate still
/// builds and tests on other hosts (Halcyon itself only ships for Windows).
pub fn dpapi_encrypt_string(plain: &str) -> Result<String, String> {
    #[cfg(windows)]
    {
        let sealed = dpapi::protect(plain.as_bytes())?;
        Ok(format!("{DPAPI_PREFIX}{}", BASE64.encode(sealed)))
    }
    #[cfg(not(windows))]
    {
        Ok(plain.to_string())
    }
}

/// Open a stored credential.
///
/// Returns `(plaintext, was_plaintext)`. Values without the `dpapi:v1:` prefix are legacy
/// plaintext and come back unchanged with `was_plaintext = true` so the caller can
/// re-save them sealed. Corrupt or foreign-user blobs return `Err`.
pub fn dpapi_decrypt_or_plain(stored: &str) -> Result<(String, bool), String> {
    let Some(encoded) = stored.strip_prefix(DPAPI_PREFIX) else {
        return Ok((stored.to_string(), true));
    };
    let sealed = BASE64
        .decode(encoded.trim())
        .map_err(|_| "Stored credential is corrupted (invalid encoding); reconnect the account.".to_string())?;
    #[cfg(windows)]
    {
        let plain = dpapi::unprotect(&sealed)?;
        let text = String::from_utf8(plain)
            .map_err(|_| "Stored credential is corrupted (not UTF-8); reconnect the account.".to_string())?;
        Ok((text, false))
    }
    #[cfg(not(windows))]
    {
        let _ = sealed;
        Err("DPAPI-sealed credentials can only be opened on Windows.".to_string())
    }
}

/// Seal a credential field for persistence. Empty values stay empty so the stores'
/// "connected" checks (which test for an empty secret) keep working.
pub fn seal_secret(plain: &str) -> Result<String, String> {
    if plain.is_empty() {
        return Ok(String::new());
    }
    dpapi_encrypt_string(plain)
}

/// Open a credential field in place after loading it from disk.
///
/// * `Ok(true)`: the field held legacy plaintext; the caller should re-save the store so
///   it is sealed (lazy migration). Never returned for empty fields or off Windows.
/// * `Ok(false)`: nothing to migrate (empty, or already sealed and now decrypted).
/// * `Err(_)`: the blob cannot be opened by this Windows user. The field is cleared so a
///   `dpapi:` blob is never sent upstream; callers treat the account as disconnected and
///   must not rewrite the file because of it.
pub fn unseal_secret(field: &mut String) -> Result<bool, String> {
    if field.is_empty() {
        return Ok(false);
    }
    match dpapi_decrypt_or_plain(field) {
        Ok((plain, was_plaintext)) => {
            *field = plain;
            Ok(was_plaintext && cfg!(windows))
        }
        Err(e) => {
            field.clear();
            Err(e)
        }
    }
}

/* ===========================
   WEB BRIDGE TOKEN
=========================== */

/// `%APPDATA%\Halcyon\bridge_token`
pub fn bridge_token_path() -> PathBuf {
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| crate::setup_manager::automation_root_dir());
    base.join("Halcyon").join(BRIDGE_TOKEN_FILE)
}

/// Load the 64-hex-char web bridge token, generating and persisting a fresh CSPRNG token
/// when the file is missing or malformed.
///
/// Returns an empty string only if the OS RNG fails; the bridge treats an empty expected
/// token as "deny every API request" rather than falling back to a weak secret.
pub fn load_or_create_bridge_token() -> String {
    match load_or_create_token_at(&bridge_token_path()) {
        Ok(token) => token,
        Err(e) => {
            eprintln!("[Halcyon Security] {e}; the web bridge API will refuse all requests.");
            String::new()
        }
    }
}

/// True for exactly 64 ASCII hex characters.
pub fn is_valid_bridge_token(token: &str) -> bool {
    token.len() == BRIDGE_TOKEN_HEX_LEN && token.bytes().all(|b| b.is_ascii_hexdigit())
}

fn read_valid_token(path: &Path) -> Option<String> {
    let raw = fs::read_to_string(path).ok()?;
    let trimmed = raw.trim();
    is_valid_bridge_token(trimmed).then(|| trimmed.to_ascii_lowercase())
}

fn load_or_create_token_at(path: &Path) -> Result<String, String> {
    if let Some(existing) = read_valid_token(path) {
        return Ok(existing);
    }
    let mut bytes = [0u8; BRIDGE_TOKEN_BYTES];
    fill_random(&mut bytes)?;
    let token = hex_encode(&bytes);
    if let Err(e) = crate::http_client::atomic_write(path, token.as_bytes()) {
        eprintln!(
            "[Halcyon Security] Could not persist the bridge token ({e}); using a session-only token."
        );
        return Ok(token);
    }
    // Another Halcyon process may have raced this write; converge on whatever won on disk.
    Ok(read_valid_token(path).unwrap_or(token))
}

fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

#[cfg(windows)]
fn fill_random(buf: &mut [u8]) -> Result<(), String> {
    use std::ffi::c_void;

    const BCRYPT_USE_SYSTEM_PREFERRED_RNG: u32 = 0x0000_0002;

    #[link(name = "bcrypt")]
    unsafe extern "system" {
        fn BCryptGenRandom(
            h_algorithm: *mut c_void,
            pb_buffer: *mut u8,
            cb_buffer: u32,
            dw_flags: u32,
        ) -> i32;
    }

    let len = u32::try_from(buf.len()).map_err(|_| "Random buffer too large.".to_string())?;
    // SAFETY: `buf` is a valid, writable slice of `len` bytes; a null algorithm handle is
    // the documented way to use the system-preferred RNG.
    let status = unsafe {
        BCryptGenRandom(
            std::ptr::null_mut(),
            buf.as_mut_ptr(),
            len,
            BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        )
    };
    if status < 0 {
        return Err(format!(
            "Windows CSPRNG (BCryptGenRandom) failed with NTSTATUS 0x{:08X}",
            status as u32
        ));
    }
    Ok(())
}

#[cfg(not(windows))]
fn fill_random(buf: &mut [u8]) -> Result<(), String> {
    use std::io::Read;
    fs::File::open("/dev/urandom")
        .and_then(|mut f| f.read_exact(buf))
        .map_err(|e| format!("OS CSPRNG (/dev/urandom) failed: {e}"))
}

/// Compare two byte strings without short-circuiting on the first mismatch.
/// Lengths are not secret (bridge tokens are fixed-length).
pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    std::hint::black_box(diff) == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(label: &str) -> Self {
            let dir = std::env::temp_dir().join(format!(
                "halcyon_security_{label}_{}",
                std::process::id()
            ));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).expect("create temp dir");
            Self(dir)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn fixture(label: &str) -> (TempDir, PathBuf, PathBuf) {
        let tmp = TempDir::new(label);
        let logs = tmp.0.join("logs");
        let other = tmp.0.join("logs_other");
        fs::create_dir_all(&logs).unwrap();
        fs::create_dir_all(&other).unwrap();
        fs::write(logs.join("run.log"), b"ok").unwrap();
        fs::write(other.join("secret.log"), b"secret").unwrap();
        (tmp, logs, other)
    }

    #[test]
    fn canonical_child_of_accepts_valid_children() {
        let (_tmp, logs, _) = fixture("valid");
        let abs = canonical_child_of(&logs, &logs.join("run.log")).expect("absolute child");
        assert_eq!(abs, fs::canonicalize(logs.join("run.log")).unwrap());
        let rel = canonical_child_of(&logs, Path::new("run.log")).expect("relative child");
        assert_eq!(rel, abs);
    }

    #[test]
    fn canonical_child_of_rejects_dotdot_traversal() {
        let (_tmp, logs, _) = fixture("dotdot");
        let traversal = logs.join("..").join("logs_other").join("secret.log");
        assert!(canonical_child_of(&logs, &traversal).is_err());
        assert!(canonical_child_of(&logs, Path::new(r"..\logs_other\secret.log")).is_err());
        assert!(canonical_child_of(&logs, Path::new("../logs_other/secret.log")).is_err());
    }

    #[test]
    fn canonical_child_of_rejects_prefix_sibling() {
        let (_tmp, logs, other) = fixture("sibling");
        // `logs_other` shares a string prefix with `logs` but is not inside it.
        assert!(canonical_child_of(&logs, &other.join("secret.log")).is_err());
    }

    #[test]
    fn canonical_child_of_rejects_missing_paths_and_root_itself() {
        let (_tmp, logs, _) = fixture("missing");
        assert!(canonical_child_of(&logs, &logs.join("nope.log")).is_err());
        assert!(canonical_child_of(&logs, &logs).is_err());
        assert!(canonical_child_of(&logs.join("no_such_root"), Path::new("run.log")).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn canonical_child_of_rejects_junction_escaping_root() {
        let (_tmp, logs, other) = fixture("junction");
        let link = logs.join("escape");
        // Directory junctions need no elevation, unlike symlinks.
        let created = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&link)
            .arg(&other)
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);
        if !created {
            eprintln!("skipping junction escape check: mklink /J unavailable");
            return;
        }
        assert!(link.join("secret.log").is_file(), "junction resolves");
        assert!(canonical_child_of(&logs, &link.join("secret.log")).is_err());
        let _ = fs::remove_dir(&link);
    }

    #[cfg(windows)]
    #[test]
    fn dpapi_round_trip_seals_and_opens() {
        let secret = "ltoken_v2=v2_abc; ltuid_v2=12345; cookie_token_v2=v2_xyz";
        let sealed = dpapi_encrypt_string(secret).expect("encrypt");
        assert!(sealed.starts_with(DPAPI_PREFIX));
        assert!(!sealed.contains("ltoken_v2"));
        let again = dpapi_encrypt_string(secret).expect("encrypt again");
        assert_ne!(sealed, again, "DPAPI output is salted per call");

        let (plain, was_plaintext) = dpapi_decrypt_or_plain(&sealed).expect("decrypt");
        assert_eq!(plain, secret);
        assert!(!was_plaintext);

        let (empty, _) =
            dpapi_decrypt_or_plain(&dpapi_encrypt_string("").expect("encrypt empty")).unwrap();
        assert_eq!(empty, "");
    }

    #[test]
    fn dpapi_detects_legacy_plaintext_for_migration() {
        let (plain, was_plaintext) = dpapi_decrypt_or_plain("plain-cookie=1").unwrap();
        assert_eq!(plain, "plain-cookie=1");
        assert!(was_plaintext);
    }

    #[test]
    fn dpapi_rejects_corrupted_blobs() {
        assert!(dpapi_decrypt_or_plain("dpapi:v1:!!!not-base64!!!").is_err());
        let garbage = format!("{DPAPI_PREFIX}{}", BASE64.encode(b"definitely not a dpapi blob"));
        assert!(dpapi_decrypt_or_plain(&garbage).is_err());
    }

    #[test]
    fn seal_and_unseal_follow_migration_rules() {
        assert_eq!(seal_secret("").unwrap(), "");

        let mut empty = String::new();
        assert_eq!(unseal_secret(&mut empty), Ok(false));
        assert!(empty.is_empty());

        let mut legacy = "token-abc".to_string();
        assert_eq!(unseal_secret(&mut legacy), Ok(cfg!(windows)));
        assert_eq!(legacy, "token-abc");

        let mut sealed = seal_secret("token-abc").unwrap();
        assert_eq!(unseal_secret(&mut sealed), Ok(false));
        assert_eq!(sealed, "token-abc");

        let mut corrupt = format!("{DPAPI_PREFIX}AAAA");
        assert!(unseal_secret(&mut corrupt).is_err());
        assert!(corrupt.is_empty(), "undecryptable blobs are never forwarded upstream");
    }

    #[test]
    fn constant_time_eq_matches_only_identical_bytes() {
        assert!(constant_time_eq(b"abc123", b"abc123"));
        assert!(!constant_time_eq(b"abc123", b"abc124"));
        assert!(!constant_time_eq(b"abc123", b"abc12"));
        assert!(!constant_time_eq(b"", b"a"));
        assert!(constant_time_eq(b"", b""));
    }

    #[test]
    fn bridge_token_is_generated_persisted_and_reused() {
        let tmp = TempDir::new("token");
        let path = tmp.0.join("Halcyon").join(BRIDGE_TOKEN_FILE);
        let first = load_or_create_token_at(&path).expect("generate");
        assert!(is_valid_bridge_token(&first));
        assert_eq!(first.len(), 64);
        assert_eq!(fs::read_to_string(&path).unwrap(), first);
        let second = load_or_create_token_at(&path).expect("reload");
        assert_eq!(first, second);
    }

    #[test]
    fn malformed_bridge_token_is_replaced() {
        let tmp = TempDir::new("token_bad");
        let path = tmp.0.join(BRIDGE_TOKEN_FILE);
        fs::write(&path, "short").unwrap();
        let token = load_or_create_token_at(&path).expect("regenerate");
        assert!(is_valid_bridge_token(&token));
        assert_ne!(token, "short");

        fs::write(&path, "z".repeat(64)).unwrap();
        let token2 = load_or_create_token_at(&path).expect("regenerate non-hex");
        assert!(is_valid_bridge_token(&token2));
    }

    #[test]
    fn hex_encode_is_lowercase_and_padded() {
        assert_eq!(hex_encode(&[0x00, 0x0f, 0xa0, 0xff]), "000fa0ff");
    }

    #[test]
    fn bridge_token_path_ends_with_halcyon_bridge_token() {
        let p = bridge_token_path();
        assert_eq!(p.file_name().and_then(|n| n.to_str()), Some(BRIDGE_TOKEN_FILE));
        assert_eq!(
            p.parent().and_then(|d| d.file_name()).and_then(|n| n.to_str()),
            Some("Halcyon")
        );
    }
}
