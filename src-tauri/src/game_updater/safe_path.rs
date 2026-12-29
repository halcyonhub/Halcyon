use std::path::{Path, PathBuf};

/// A filesystem path proven to stay inside a root directory.
///
/// The only constructors are [`safe_join`] and [`safe_join_leaf`], so holding one means an
/// untrusted manifest, chunk, archive-entry or URL-derived string was validated before it
/// reached the disk. Derefs to [`Path`] for every read-only use.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SafeRelPath(PathBuf);

impl SafeRelPath {
    pub fn as_path(&self) -> &Path {
        &self.0
    }

    pub fn into_path_buf(self) -> PathBuf {
        self.0
    }
}

impl std::ops::Deref for SafeRelPath {
    type Target = Path;

    fn deref(&self) -> &Path {
        &self.0
    }
}

impl AsRef<Path> for SafeRelPath {
    fn as_ref(&self) -> &Path {
        &self.0
    }
}

/// Pure error kind for [`safe_join_checked`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SafePathError {
    Empty,
    Unsafe,
}

/// `true` when `part` (one path segment) names a Windows DOS device such as `NUL`, `com1.bin`
/// or `Aux .txt` (the stem before the first `.`, trailing spaces/dots ignored, case-insensitive).
/// Covers `CON`, `PRN`, `AUX`, `NUL`, `CONIN$`, `CONOUT$`, `COM0`–`COM9`, `COM¹`–`COM³`,
/// `LPT0`–`LPT9`, and `LPT¹`–`LPT³` using pure byte-slice operations.
fn is_windows_reserved_name(part: &str) -> bool {
    let bytes = part.as_bytes();
    let mut stem_end = 0;
    while stem_end < bytes.len() && bytes[stem_end] != b'.' {
        stem_end += 1;
    }
    while stem_end > 0 && (bytes[stem_end - 1] == b' ' || bytes[stem_end - 1] == b'.') {
        stem_end -= 1;
    }
    let b = &bytes[..stem_end];
    match b.len() {
        3 => {
            let u = [
                b[0].to_ascii_uppercase(),
                b[1].to_ascii_uppercase(),
                b[2].to_ascii_uppercase(),
            ];
            matches!(&u, b"CON" | b"PRN" | b"AUX" | b"NUL")
        }
        4 => {
            let p = [
                b[0].to_ascii_uppercase(),
                b[1].to_ascii_uppercase(),
                b[2].to_ascii_uppercase(),
            ];
            matches!(&p, b"COM" | b"LPT") && b[3].is_ascii_digit()
        }
        5 => {
            let p = [
                b[0].to_ascii_uppercase(),
                b[1].to_ascii_uppercase(),
                b[2].to_ascii_uppercase(),
            ];
            matches!(&p, b"COM" | b"LPT")
                && matches!(&b[3..5], b"\xC2\xB9" | b"\xC2\xB2" | b"\xC2\xB3")
        }
        6 => b.eq_ignore_ascii_case(b"CONIN$"),
        7 => b.eq_ignore_ascii_case(b"CONOUT$"),
        _ => false,
    }
}

/// Validate a single path segment taken from an untrusted string.
fn validate_segment(part: &str) -> bool {
    let bytes = part.as_bytes();
    if bytes.is_empty()
        || bytes == b"."
        || bytes == b".."
        // Win32 silently strips trailing dots and spaces (`".. "` → `".."`, `"a."` → `"a"`),
        // so such segments alias other names or escape the root.
        || bytes[bytes.len() - 1] == b'.'
        || bytes[bytes.len() - 1] == b' '
    {
        return false;
    }
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        if b < 0x20 || matches!(b, b'<' | b'>' | b':' | b'"' | b'|' | b'?' | b'*') {
            return false;
        }
        i += 1;
    }
    !is_windows_reserved_name(part)
}

/// Pure, zero-allocation relative-path validator behind [`safe_join`], invoking `on_segment`
/// for each validated path component and returning the number of emitted segments.
pub fn validate_rel_path(rel: &str, mut on_segment: impl FnMut(&str)) -> Result<usize, SafePathError> {
    let trimmed = if rel.is_ascii() { rel.trim_ascii() } else { rel.trim() };
    let bytes = trimmed.as_bytes();
    if bytes.is_empty() {
        return Err(SafePathError::Empty);
    }
    if bytes[0] == b'/' || bytes[0] == b'\\' {
        return Err(SafePathError::Unsafe);
    }
    let mut depth = 0usize;
    let mut start = 0usize;
    let mut i = 0usize;
    while i <= bytes.len() {
        if i == bytes.len() || bytes[i] == b'/' || bytes[i] == b'\\' {
            let part = &trimmed[start..i];
            if !part.is_empty() && part != "." {
                if !validate_segment(part) {
                    return Err(SafePathError::Unsafe);
                }
                on_segment(part);
                depth += 1;
            }
            start = i + 1;
        }
        i += 1;
    }
    if depth == 0 {
        return Err(SafePathError::Unsafe);
    }
    Ok(depth)
}

/// Core path validator behind [`safe_join`], returning a structured error without formatting.
pub fn safe_join_checked(root: &Path, rel: &str) -> Result<SafeRelPath, SafePathError> {
    let mut out = root.to_path_buf();
    validate_rel_path(rel, |part| out.push(part))?;
    Ok(SafeRelPath(out))
}

/// Join a manifest-relative path onto `root`, rejecting traversal (`..`, with `/` or `\`
/// separators), absolute and UNC paths, drive prefixes / alternate data streams, Windows device
/// names (`CON`, `NUL.txt`, `com1`…), trailing-dot/space aliases, invalid characters and empty
/// paths.
pub fn safe_join(root: &Path, rel: &str) -> Result<SafeRelPath, String> {
    safe_join_checked(root, rel).map_err(|err| match err {
        SafePathError::Empty => "Empty manifest path".to_string(),
        SafePathError::Unsafe => format!("Rejected unsafe manifest path: {rel}"),
    })
}

/// Join a single untrusted file name (CDN chunk name, package part name) onto `root`.
/// Like [`safe_join`] but also rejects any `/` or `\` separator, so the result is always a
/// direct child of `root`.
pub fn safe_join_leaf(root: &Path, name: &str) -> Result<SafeRelPath, String> {
    if name.contains(['/', '\\']) {
        return Err(format!("Rejected unsafe file name: {name}"));
    }
    safe_join(root, name)
}
