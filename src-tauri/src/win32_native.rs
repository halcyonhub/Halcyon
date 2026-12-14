//! Native Win32 fast paths for Halcyon (screen peek, process cleanup, UAC elevation,
//! event-driven bot window hider, and mtime-cached script queries).
//!
//! Every Win32 resource acquired here (DCs, GDI objects, process / snapshot handles, COM
//! apartments, WinEvent hooks, thread DPI contexts) is owned by an RAII guard, so an early
//! `return` or `?` can never leak it. The pure helpers (UTF-16, process-name matching,
//! command-line quoting, BGRA→JPEG, the hider's process-tree walk) are platform-independent
//! and unit tested; the FFI is compiled only on Windows, and the non-Windows stubs return
//! `Err` so every caller keeps its existing fallback.

#![cfg_attr(not(windows), allow(dead_code))]

use std::collections::HashSet;
use std::ffi::OsStr;
use std::fmt;
use std::path::Path;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use image::codecs::jpeg::JpegEncoder;
use image::ExtendedColorType;

/// Widest screen peek we ship to the UI (matches the PowerShell peek's `$maxW`).
pub(crate) const PEEK_MAX_WIDTH: u32 = 1440;
/// JPEG quality of the screen peek (matches the PowerShell peek's encoder quality).
pub(crate) const PEEK_JPEG_QUALITY: u8 = 78;

/// `$GlobalCleanupProcs` of the starter `run_gacha_dailies.ps1` (`-CleanupOnly`): process
/// names without `.exe`, matched exactly and case-insensitively like `Get-Process -Name`.
pub(crate) const GLOBAL_CLEANUP_PROCS: &[&str] = &[
    "GenshinImpact",
    "YuanShen",
    "StarRail",
    "ZenlessZoneZero",
    "Arknights",
    "Endfield",
    "MaaEnd",
    "MaaFgo",
    "mxu",
    "nikke",
    "nikke_launcher",
    "nkas",
    "MAA",
    "BetterGI",
    "March7th Assistant",
    "March7th Launcher",
    "m7a",
    "OneDragon-RuntimeLauncher",
    "OneDragon-Launcher",
    "HD-Player",
    "MuMuPlayer",
    "MuMuNxMain",
    "MuMuNxDevice",
    "dnplayer",
];

/// `$ProtectedProcs` of the same script: never terminated, even if listed above.
pub(crate) const PROTECTED_PROCS: &[&str] =
    &["Halcyon", "pwsh", "powershell", "WindowsTerminal", "conhost"];

/// Executables whose windows the bot window hider must never touch (games, launchers,
/// emulators, the shell and Halcyon itself) — the script's `$NeverHideProcs`, lowercased.
pub(crate) const EXCLUDED_GAME_AND_HOST_EXES: &[&str] = &[
    "genshinimpact.exe",
    "yuanshen.exe",
    "starrail.exe",
    "zenlesszonezero.exe",
    "bh3.exe",
    "arknights.exe",
    "arknights_en_gamelauncher.exe",
    "endfield.exe",
    "nikke.exe",
    "nikke_launcher.exe",
    "tbs_browser.exe",
    "client-win64-shipping.exe",
    "wuthering waves.exe",
    "morimens.exe",
    "silverpalaceclient-win64-shipping.exe",
    "silverpalaceclient.exe",
    "collapse.exe",
    "launcher.exe",
    "hyp.exe",
    "steam.exe",
    "steamwebhelper.exe",
    "hd-player.exe",
    "mumuplayer.exe",
    "mumunxmain.exe",
    "mumunxdevice.exe",
    "mumuvmmheadless.exe",
    "nemuplayer.exe",
    "nemuheadless.exe",
    "dnplayer.exe",
    "ldvboxheadless.exe",
    "memu.exe",
    "halcyon.exe",
    "explorer.exe",
    "dwm.exe",
];

/* ===========================
   PURE HELPERS (all platforms)
=========================== */

/// Null-terminated UTF-16 buffer for a Win32 `*W` API.
pub(crate) fn to_wide_null(s: impl AsRef<OsStr>) -> Vec<u16> {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        s.as_ref().encode_wide().chain(std::iter::once(0)).collect()
    }
    #[cfg(not(windows))]
    {
        s.as_ref()
            .to_string_lossy()
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect()
    }
}

/// The part of a fixed-size UTF-16 buffer before its first NUL.
pub(crate) fn trim_wide_nul(buf: &[u16]) -> &[u16] {
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    &buf[..end]
}

const fn ascii_lower_u16(c: u16) -> u16 {
    if c >= b'A' as u16 && c <= b'Z' as u16 {
        c + 32
    } else {
        c
    }
}

/// `wide == name`, folding ASCII case only (process names are compared like Windows does
/// for the names Halcyon lists, which are all ASCII). No allocation.
pub(crate) fn wide_eq_ignore_ascii_case(wide: &[u16], name: &str) -> bool {
    let mut expected = name.encode_utf16();
    for &w in wide {
        match expected.next() {
            Some(e) if ascii_lower_u16(w) == ascii_lower_u16(e) => {}
            _ => return false,
        }
    }
    expected.next().is_none()
}

/// `name` without a trailing `.exe` (any case) — .NET's `Process.ProcessName`.
pub(crate) fn exe_stem_wide(wide: &[u16]) -> &[u16] {
    let n = wide.len();
    if n >= 4 && wide_eq_ignore_ascii_case(&wide[n - 4..], ".exe") {
        &wide[..n - 4]
    } else {
        wide
    }
}

/// Whether a toolhelp `szExeFile` buffer names the process `stem` (`Get-Process -Name`
/// semantics: exact, case-insensitive, `.exe` stripped — `MAA` never matches `MaaEnd`).
pub(crate) fn process_stem_matches(exe_file: &[u16], stem: &str) -> bool {
    wide_eq_ignore_ascii_case(exe_stem_wide(trim_wide_nul(exe_file)), stem)
}

/// Cleanup decision for one process: `Some((index in stems, process name))` when it is to
/// be terminated. Never this process (`own_pid`), never PID 0, never a `protected` name.
pub(crate) fn cleanup_match(
    pid: u32,
    exe_file: &[u16],
    own_pid: u32,
    stems: &[&str],
    protected: &[&str],
) -> Option<(usize, String)> {
    if pid == 0 || pid == own_pid {
        return None;
    }
    if protected.iter().any(|p| process_stem_matches(exe_file, p)) {
        return None;
    }
    let idx = stems.iter().position(|s| process_stem_matches(exe_file, s))?;
    Some((idx, String::from_utf16_lossy(exe_stem_wide(trim_wide_nul(exe_file)))))
}

fn is_excluded_exe_wide(exe: &[u16]) -> bool {
    EXCLUDED_GAME_AND_HOST_EXES
        .iter()
        .any(|name| wide_eq_ignore_ascii_case(exe, name))
}

/// Append `arg` to a Windows command line so `CommandLineToArgvW` / the MSVC CRT parse it
/// back verbatim (Start-Process joins `-ArgumentList` unquoted, which split spaced args).
pub(crate) fn append_windows_arg(cmd: &mut String, arg: &str) {
    if !cmd.is_empty() {
        cmd.push(' ');
    }
    let needs_quotes = arg.is_empty() || arg.contains([' ', '\t', '\n', '\u{0B}', '"']);
    if !needs_quotes {
        cmd.push_str(arg);
        return;
    }
    cmd.push('"');
    let mut backslashes = 0usize;
    for c in arg.chars() {
        match c {
            '\\' => backslashes += 1,
            '"' => {
                // 2n+1 backslashes + quote => n literal backslashes + a literal quote.
                cmd.extend(std::iter::repeat_n('\\', backslashes + 1));
                backslashes = 0;
            }
            _ => backslashes = 0,
        }
        cmd.push(c);
    }
    // Backslashes before the closing quote must be doubled so it stays a delimiter.
    cmd.extend(std::iter::repeat_n('\\', backslashes));
    cmd.push('"');
}

/// Quote and join `args` into one Windows command-line tail.
pub(crate) fn join_windows_args<S: AsRef<str>>(args: &[S]) -> String {
    let mut cmd = String::new();
    for arg in args {
        append_windows_arg(&mut cmd, arg.as_ref());
    }
    cmd
}

/// Peek height after scaling to `max_width` — PowerShell's `[int]` cast rounds.
pub(crate) fn scaled_height(width: u32, height: u32, max_width: u32) -> u32 {
    let scaled = f64::from(height) * (f64::from(max_width) / f64::from(width));
    (scaled.round() as u32).max(1)
}

/// Area-average ("box") resampling taps for one axis, `dst <= src`: destination pixel `i`
/// covers the source span `[i*s, (i+1)*s)` with `s = src/dst`, and each overlapping source
/// pixel weighs its overlap. Returns `(first_src, weight_offset, count)` per destination
/// pixel plus the flat fixed-point weights, which sum to exactly `one` per pixel (so a
/// flat colour stays exactly that colour).
fn area_taps(src: u32, dst: u32, one: u32) -> (Vec<(u32, u32, u32)>, Vec<u32>) {
    debug_assert!(dst > 0 && dst <= src);
    let scale = f64::from(src) / f64::from(dst);
    let mut spans = Vec::with_capacity(dst as usize);
    let mut weights = Vec::with_capacity(dst as usize * (scale.ceil() as usize + 1));
    for i in 0..dst {
        let start = f64::from(i) * scale;
        let end = (f64::from(i + 1) * scale).min(f64::from(src));
        let first = start.floor() as u32;
        let last = (end.ceil() as u32).clamp(first + 1, src);
        let offset = weights.len();
        let mut sum = 0u32;
        let mut largest = offset;
        for s in first..last {
            let overlap = end.min(f64::from(s) + 1.0) - start.max(f64::from(s));
            let w = ((overlap.max(0.0) / scale) * f64::from(one)).round() as u32;
            if w > weights.get(largest).copied().unwrap_or(0) {
                largest = weights.len();
            }
            weights.push(w);
            sum += w;
        }
        // Rounding drift (at most half a unit per tap) goes to the largest tap.
        weights[largest] = (i64::from(weights[largest]) + i64::from(one) - i64::from(sum)) as u32;
        spans.push((first, offset as u32, last - first));
    }
    (spans, weights)
}

/// Downscale a top-down BGRA frame straight into packed RGB with exact area averaging
/// (alias-free, like a prefiltered bicubic for these <= 3x reductions) in fixed point:
/// one pass, no full-resolution RGB copy, no float per-pixel work.
pub(crate) fn downscale_bgra_to_rgb(
    bgra: &[u8],
    src_w: u32,
    src_h: u32,
    dst_w: u32,
    dst_h: u32,
) -> Vec<u8> {
    const H_ONE: u32 = 1 << 16; // horizontal weights: 255 * 2^16 fits u32
    const V_ONE: u32 = 1 << 14; // vertical weights: (255 << 8) * 2^14 fits u32
    let (x_spans, x_weights) = area_taps(src_w, dst_w, H_ONE);
    let (y_spans, y_weights) = area_taps(src_h, dst_h, V_ONE);
    let dw = dst_w as usize;
    let stride = src_w as usize * 4;
    let mut row = vec![0u32; dw * 3]; // one source row, horizontally reduced, value << 8
    let mut row_y = u32::MAX;
    let mut acc = vec![0u32; dw * 3];
    let mut out = Vec::with_capacity(dw * dst_h as usize * 3);
    for &(first_y, off_y, n_y) in &y_spans {
        acc.fill(0);
        for k in 0..n_y {
            let sy = first_y + k;
            let wy = y_weights[(off_y + k) as usize];
            // A source row straddling two output rows is reduced only once.
            if sy != row_y {
                let src_row = &bgra[sy as usize * stride..][..stride];
                for (px, &(first_x, off_x, n_x)) in row.chunks_exact_mut(3).zip(&x_spans) {
                    let (mut r, mut g, mut b) = (0u32, 0u32, 0u32);
                    let taps = &x_weights[off_x as usize..][..n_x as usize];
                    let src = &src_row[first_x as usize * 4..][..n_x as usize * 4];
                    for (p, &wx) in src.chunks_exact(4).zip(taps) {
                        b += u32::from(p[0]) * wx;
                        g += u32::from(p[1]) * wx;
                        r += u32::from(p[2]) * wx;
                    }
                    px[0] = (r + 128) >> 8;
                    px[1] = (g + 128) >> 8;
                    px[2] = (b + 128) >> 8;
                }
                row_y = sy;
            }
            for (a, &v) in acc.iter_mut().zip(&row) {
                *a += v * wy;
            }
        }
        out.extend(acc.iter().map(|&a| ((a + (1 << 21)) >> 22).min(255) as u8));
    }
    out
}

/// Encode a top-down 32-bit BGRA frame as JPEG: downscale to `max_width` when wider
/// (area average, fused with BGRA→RGB) or just reorder channels, then encode at
/// `quality` — entirely in memory.
pub(crate) fn encode_bgra_as_jpeg(
    bgra: &[u8],
    width: u32,
    height: u32,
    max_width: u32,
    quality: u8,
) -> Result<Vec<u8>, String> {
    if width == 0 || height == 0 {
        return Err("Screen capture returned an empty frame".to_string());
    }
    let pixels = (width as usize)
        .checked_mul(height as usize)
        .ok_or_else(|| "Screen frame is too large".to_string())?;
    let expected = pixels
        .checked_mul(4)
        .ok_or_else(|| "Screen frame is too large".to_string())?;
    if bgra.len() != expected {
        return Err(format!(
            "Screen frame size mismatch: {} bytes for {width}x{height}",
            bgra.len()
        ));
    }

    let (rgb, out_w, out_h) = if max_width > 0 && width > max_width {
        let out_h = scaled_height(width, height, max_width).min(height);
        (downscale_bgra_to_rgb(bgra, width, height, max_width, out_h), max_width, out_h)
    } else {
        let mut rgb = Vec::with_capacity(pixels * 3);
        for px in bgra.chunks_exact(4) {
            rgb.extend_from_slice(&[px[2], px[1], px[0]]);
        }
        (rgb, width, height)
    };

    let mut out = Vec::with_capacity(rgb.len() / 8);
    JpegEncoder::new_with_quality(&mut out, quality.clamp(1, 100))
        .encode(&rgb, out_w, out_h, ExtendedColorType::Rgb8)
        .map_err(|e| format!("Failed to encode screen capture: {e}"))?;
    Ok(out)
}

/// `data:image/jpeg;base64,...` for the UI.
pub(crate) fn jpeg_data_url(jpeg: &[u8]) -> String {
    format!("data:image/jpeg;base64,{}", STANDARD.encode(jpeg))
}

/* ===========================
   BOT WINDOW HIDER: PROCESS-TREE WALK (pure, reusable scratch)
=========================== */

/// One process from a toolhelp snapshot, pre-classified for the hider.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct ProcRow {
    pub pid: u32,
    pub ppid: u32,
    /// A game / emulator / host exe: never a target, and its subtree is pruned.
    pub excluded: bool,
    /// One of the game's known bot exes (a target wherever it runs, unless excluded).
    pub bot_exe: bool,
}

/// Reusable buffers for the hider's sweeps. `clear()` keeps capacity on every collection,
/// so after the first sweeps a sweep performs no heap allocation.
#[derive(Default)]
pub(crate) struct TargetScratch {
    pub rows: Vec<ProcRow>,
    pub known: HashSet<u32>,
    pub targets: HashSet<u32>,
    pub game_pids: HashSet<u32>,
    seen: HashSet<u32>,
    queue: Vec<u32>,
}

impl TargetScratch {
    pub(crate) fn begin_snapshot(&mut self) {
        self.rows.clear();
        self.known.clear();
        self.targets.clear();
        self.game_pids.clear();
    }

    pub(crate) fn push(&mut self, row: ProcRow) {
        self.known.insert(row.pid);
        self.rows.push(row);
    }

    /// Targets = every non-excluded known bot exe, plus every descendant of `root_pid`
    /// (not the root itself), pruning excluded subtrees — the previous Rust hider's rules.
    pub(crate) fn resolve_targets(&mut self, root_pid: u32) {
        for row in &self.rows {
            if row.bot_exe && !row.excluded {
                self.targets.insert(row.pid);
            }
        }
        self.rows.sort_unstable_by_key(|r| r.ppid);
        self.seen.clear();
        self.queue.clear();
        if root_pid > 0 {
            self.queue.push(root_pid);
            self.seen.insert(root_pid);
        }
        let mut head = 0;
        while head < self.queue.len() {
            let cur = self.queue[head];
            head += 1;
            let lo = self.rows.partition_point(|r| r.ppid < cur);
            let hi = lo + self.rows[lo..].partition_point(|r| r.ppid == cur);
            for i in lo..hi {
                let row = self.rows[i];
                if !self.seen.insert(row.pid) || row.excluded {
                    continue;
                }
                self.targets.insert(row.pid);
                self.queue.push(row.pid);
            }
        }
    }
}

/* ===========================
   PROCESS CLEANUP REPORT
=========================== */

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct ProcessRef {
    /// Process name without `.exe`, as Windows reports it (`$p.ProcessName`).
    pub name: String,
    pub pid: u32,
}

impl fmt::Display for ProcessRef {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} (PID {})", self.name, self.pid)
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct TerminateReport {
    /// Terminated (the script's `$stopped`).
    pub stopped: Vec<ProcessRef>,
    /// Matched but not ours to end (elevated / protected): `ERROR_ACCESS_DENIED`.
    pub denied: Vec<ProcessRef>,
}

/* ===========================
   UAC ELEVATION RESULT
=========================== */

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum RunAsError {
    /// The user dismissed the UAC prompt (`ERROR_CANCELLED`, 1223).
    Cancelled,
    /// `ShellExecuteExW` failed with this Win32 error before / instead of launching.
    Failed { code: u32 },
    /// Not available on this platform.
    #[cfg_attr(windows, allow(dead_code))]
    Unsupported,
}

impl fmt::Display for RunAsError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            RunAsError::Cancelled => f.write_str("The administrator permission prompt was cancelled."),
            RunAsError::Failed { code } => {
                write!(f, "{}", std::io::Error::from_raw_os_error(*code as i32))
            }
            RunAsError::Unsupported => f.write_str("Elevated launch is only supported on Windows."),
        }
    }
}

/* ===========================
   WINDOWS TRAY HOOK & FOREGROUND ACTIVATION
=========================== */

/// Callback message id used by `tray-icon` 0.25.x on Windows (`WM_USER_TRAYICON`).
pub(crate) const WM_USER_TRAYICON: u32 = 6002;

/// Native Win32 command IDs for Halcyon's tray popup menu (`TrackPopupMenuEx` + `TPM_RETURNCMD`).
pub(crate) const TRAY_CMD_OPEN: u32 = 1001;
pub(crate) const TRAY_CMD_RUN_ALL: u32 = 1002;
pub(crate) const TRAY_CMD_QUIT: u32 = 1003;

/// High-level action derived from a Windows `WM_USER_TRAYICON` notification `lparam`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum TrayCallbackAction {
    /// Left-click release, left double-click, or keyboard/shell select -> open/focus main window.
    OpenWindow,
    /// Right-click release or context-menu request -> show native popup menu at cursor.
    ShowContextMenu,
}

/// Action selected from Halcyon's tray icon or tray context menu.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum TrayMenuAction {
    Open,
    RunAll,
    Quit,
}

impl TrayMenuAction {
    /// Map a Win32 `TrackPopupMenuEx(..., TPM_RETURNCMD)` return code to a tray action.
    pub(crate) fn from_command_id(cmd: u32) -> Option<Self> {
        match cmd {
            TRAY_CMD_OPEN => Some(Self::Open),
            TRAY_CMD_RUN_ALL => Some(Self::RunAll),
            TRAY_CMD_QUIT => Some(Self::Quit),
            _ => None,
        }
    }

    /// Map a Tauri/muda menu item id string to a tray action.
    pub(crate) fn from_menu_id(id: &str) -> Option<Self> {
        match id {
            "show" => Some(Self::Open),
            "run_all" => Some(Self::RunAll),
            "quit" => Some(Self::Quit),
            _ => None,
        }
    }
}

/// Classify a Win32 `WM_USER_TRAYICON` `lparam` into an action.
///
/// Extracts `LOWORD(lparam)` so both legacy `NOTIFYICONDATAW` (version 0, where `lparam`
/// is the mouse message directly) and `NOTIFYICON_VERSION_4` (where `LOWORD(lparam)` is
/// the notification event and `HIWORD(lparam)` is the icon id) work identically.
pub(crate) fn classify_tray_callback_lparam(lparam: isize) -> Option<TrayCallbackAction> {
    const WM_CONTEXTMENU: u32 = 0x007B;
    const WM_LBUTTONUP: u32 = 0x0202;
    const WM_LBUTTONDBLCLK: u32 = 0x0203;
    const WM_RBUTTONUP: u32 = 0x0205;
    const NIN_SELECT: u32 = 0x0400;
    const NIN_KEYSELECT: u32 = 0x0401;

    match (lparam as u32) & 0xFFFF {
        WM_LBUTTONUP | WM_LBUTTONDBLCLK | NIN_SELECT | NIN_KEYSELECT => {
            Some(TrayCallbackAction::OpenWindow)
        }
        WM_RBUTTONUP | WM_CONTEXTMENU => Some(TrayCallbackAction::ShowContextMenu),
        _ => None,
    }
}

/// Harden `tray-icon`'s hidden Windows tray HWND so right-click context menus and
/// left-click/double-click window wakes work reliably across Windows 10/11 taskbar,
/// `^` overflow flyout, elevated (Admin) mode, and zero-window tray idle:
///
/// 1. Whitelists `WM_USER_TRAYICON` (6002) and `TaskbarCreated` via
///    `ChangeWindowMessageFilterEx` so Medium-IL `explorer.exe` notifications are never
///    dropped by UIPI when Halcyon runs elevated.
/// 2. Subclasses `hwnd` to handle `WM_RBUTTONUP`/`WM_CONTEXTMENU` and
///    `WM_LBUTTONUP`/`WM_LBUTTONDBLCLK`/`NIN_SELECT`/`NIN_KEYSELECT` directly using
///    `GetCursorPos` + `TrackPopupMenuEx(..., TPM_RETURNCMD)`, bypassing `tray-icon`'s
///    `Shell_NotifyIconGetRect` early-return (`None => return 0`) and `SetForegroundWindow`
///    foreground-lock failures.
pub(crate) fn install_tray_window_hook(
    hwnd: isize,
    on_action: Box<dyn Fn(TrayMenuAction) + Send + 'static>,
) -> bool {
    #[cfg(windows)]
    {
        sys::install_tray_window_hook(hwnd, on_action)
    }
    #[cfg(not(windows))]
    {
        let _ = (hwnd, on_action);
        false
    }
}

/// Reliably unminimize, show, and bring a Win32 window to the foreground, bypassing
/// Windows's foreground lock when triggered from Explorer's tray click or a background thread.
pub(crate) fn bring_hwnd_to_foreground(hwnd: isize) -> bool {
    #[cfg(windows)]
    {
        sys::bring_hwnd_to_foreground(hwnd)
    }
    #[cfg(not(windows))]
    {
        let _ = hwnd;
        false
    }
}

/* ===========================
   PUBLIC ENTRY POINTS
=========================== */

/// Capture the primary monitor (the PowerShell peek's `PrimaryScreen.Bounds`) and return it
/// as a `data:image/jpeg;base64,...` URL, max [`PEEK_MAX_WIDTH`] wide, quality
/// [`PEEK_JPEG_QUALITY`]. `Err` (locked desktop, Session 0, non-Windows) lets the caller
/// fall back.
pub(crate) fn capture_primary_screen_jpeg_data_url() -> Result<String, String> {
    #[cfg(windows)]
    {
        let (bgra, width, height) = sys::capture_primary_screen_bgra()?;
        let jpeg = encode_bgra_as_jpeg(&bgra, width, height, PEEK_MAX_WIDTH, PEEK_JPEG_QUALITY)?;
        Ok(jpeg_data_url(&jpeg))
    }
    #[cfg(not(windows))]
    {
        Err("Native screen capture is only available on Windows".to_string())
    }
}

/// Terminate every process whose name (without `.exe`) is in `stems`, skipping `protected`
/// names and this process. Waits (bounded) for the terminated processes to exit so a
/// following launch never races a dying instance. `Err` only when the process list itself
/// is unavailable, so the caller can fall back.
pub(crate) fn terminate_processes_by_stem(
    stems: &[&str],
    protected: &[&str],
) -> Result<TerminateReport, String> {
    #[cfg(windows)]
    {
        sys::terminate_processes_by_stem(stems, protected)
    }
    #[cfg(not(windows))]
    {
        let _ = (stems, protected);
        Err("Native process cleanup is only available on Windows".to_string())
    }
}

/// Launch `exe` elevated through the UAC prompt (`ShellExecuteExW`, verb `runas`).
/// With `wait`, blocks until it exits and returns its exit code. Returns once the process
/// has started otherwise (the prompt itself is answered before this returns).
pub(crate) fn shell_execute_runas(
    exe: &Path,
    args: Option<&str>,
    work_dir: Option<&Path>,
    wait: bool,
) -> Result<Option<u32>, RunAsError> {
    #[cfg(windows)]
    {
        sys::shell_execute("runas", exe, args, work_dir, sys::SW_SHOWNORMAL, wait)
    }
    #[cfg(not(windows))]
    {
        let _ = (exe, args, work_dir, wait);
        Err(RunAsError::Unsupported)
    }
}

/// Query a Windows Scheduled Task's XML definition directly via Task Scheduler 2.0 COM
/// (`ITaskService`), avoiding the `schtasks.exe` subprocess spawn (~1-3 ms vs ~40-80 ms).
///
/// Returns `Ok(Some(xml))` if the task exists, `Ok(None)` if the task or its folder does
/// not exist (`ERROR_FILE_NOT_FOUND` / `ERROR_PATH_NOT_FOUND`), or `Err` on COM / access
/// errors so callers can fall back to `schtasks.exe`.
pub fn query_scheduled_task_xml_com(task_name: &str) -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        sys::query_scheduled_task_xml_com(task_name)
    }
    #[cfg(not(windows))]
    {
        let _ = task_name;
        Err("COM unavailable".into())
    }
}

#[cfg(windows)]
pub(crate) use sys::{spawn_bot_window_hider, BotWindowHider};

/// RAII guard that keeps the display and system awake on Windows via
/// `SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED)`
/// and restores normal sleep policy (`ES_CONTINUOUS`) on `Drop`.
///
/// Because `SetThreadExecutionState` is thread-affine on Windows, `AwakeGuard` is `!Send`
/// and uses a thread-local depth counter so nested guards on the same worker thread only
/// clear `ES_CONTINUOUS` when the outermost guard drops. No-op on non-Windows targets.
pub(crate) struct AwakeGuard {
    #[cfg(windows)]
    active: bool,
    _not_send: std::marker::PhantomData<*mut ()>,
}

impl AwakeGuard {
    pub(crate) fn acquire() -> Self {
        #[cfg(windows)]
        let active = sys::acquire_thread_awake();
        Self {
            #[cfg(windows)]
            active,
            _not_send: std::marker::PhantomData,
        }
    }

    #[cfg(test)]
    pub(crate) fn is_active(&self) -> bool {
        #[cfg(windows)]
        {
            self.active
        }
        #[cfg(not(windows))]
        {
            false
        }
    }
}

impl Drop for AwakeGuard {
    fn drop(&mut self) {
        #[cfg(windows)]
        if self.active {
            self.active = false;
            sys::release_thread_awake();
        }
    }
}

/// Put Windows into sleep (`powrprof.dll::SetSuspendState(0, 0, 0)` — true sleep, NOT hibernate).
pub fn suspend_system_sleep() -> Result<(), String> {
    #[cfg(windows)]
    {
        sys::suspend_system_sleep()
    }
    #[cfg(not(windows))]
    {
        Err("System sleep requires Windows".to_string())
    }
}

/// Lock the active Windows workstation (`user32.dll::LockWorkStation`).
pub fn lock_workstation() -> Result<(), String> {
    #[cfg(windows)]
    {
        sys::lock_workstation()
    }
    #[cfg(not(windows))]
    {
        Err("Locking the workstation requires Windows".to_string())
    }
}

/* ===========================
   WINDOWS FFI + RAII GUARDS
=========================== */

#[cfg(windows)]
mod sys {
    use super::{
        classify_tray_callback_lparam, cleanup_match, is_excluded_exe_wide, to_wide_null,
        trim_wide_nul, wide_eq_ignore_ascii_case, ProcRow, ProcessRef, RunAsError, TargetScratch,
        TerminateReport, TrayCallbackAction, TrayMenuAction, TRAY_CMD_OPEN, TRAY_CMD_QUIT,
        TRAY_CMD_RUN_ALL, WM_USER_TRAYICON,
    };
    use crate::game_tracker::win_proc;
    use std::cell::{Cell, RefCell};
    use std::ffi::{c_char, c_void};
    use std::path::Path;
    use std::ptr::{null, null_mut};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::mpsc::{self, RecvTimeoutError};
    use std::sync::Arc;
    use std::thread::{self, JoinHandle};
    use std::time::{Duration, Instant};

    pub type Handle = *mut c_void;
    pub type Hwnd = *mut c_void;
    pub type Hdc = *mut c_void;
    pub type Hgdiobj = *mut c_void;

    pub const ERROR_ACCESS_DENIED: u32 = 5;
    pub const ERROR_CANCELLED: u32 = 1223;
    const PROCESS_TERMINATE: u32 = 0x0001;
    const SYNCHRONIZE: u32 = 0x0010_0000;
    const WAIT_OBJECT_0: u32 = 0;
    const INFINITE: u32 = 0xFFFF_FFFF;

    const SM_CXSCREEN: i32 = 0;
    const SM_CYSCREEN: i32 = 1;
    const SRCCOPY: u32 = 0x00CC_0020;
    const CAPTUREBLT: u32 = 0x4000_0000;
    const DIB_RGB_COLORS: u32 = 0;
    const BI_RGB: u32 = 0;

    const SEE_MASK_NOCLOSEPROCESS: u32 = 0x0000_0040;
    const SEE_MASK_NOASYNC: u32 = 0x0000_0100;
    const SEE_MASK_FLAG_NO_UI: u32 = 0x0000_0400;
    pub type Hmenu = *mut c_void;
    type SubclassProc =
        unsafe extern "system" fn(Hwnd, u32, usize, isize, usize, usize) -> isize;

    const HALCYON_TRAY_SUBCLASS_ID: usize = 0x4841_4C43;
    const MSGFLT_ALLOW: u32 = 1;
    const WM_NULL: u32 = 0x0000;
    const WM_CONTEXTMENU: u32 = 0x007B;
    const WM_NCDESTROY: u32 = 0x0082;
    const WM_COMMAND: u32 = 0x0111;
    const SW_SHOW: i32 = 5;
    const SW_RESTORE: i32 = 9;
    const ASFW_ANY: u32 = 0xFFFF_FFFF;
    const HWND_TOPMOST: Hwnd = (-1isize) as Hwnd;
    const HWND_NOTOPMOST: Hwnd = (-2isize) as Hwnd;
    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_SHOWWINDOW: u32 = 0x0040;
    const MF_STRING: u32 = 0x0000;
    const MF_SEPARATOR: u32 = 0x0800;
    const TPM_LEFTALIGN: u32 = 0x0000;
    const TPM_RIGHTBUTTON: u32 = 0x0002;
    const TPM_BOTTOMALIGN: u32 = 0x0020;
    const TPM_RETURNCMD: u32 = 0x0100;

    pub const SW_HIDE: i32 = 0;
    pub const SW_SHOWNORMAL: i32 = 1;
    const GWL_EXSTYLE: i32 = -20;
    const WS_EX_TRANSPARENT: u32 = 0x0000_0020;
    const WS_EX_LAYERED: u32 = 0x0008_0000;

    const COINIT_MULTITHREADED: u32 = 0x0;
    const COINIT_APARTMENTTHREADED: u32 = 0x2;
    const COINIT_DISABLE_OLE1DDE: u32 = 0x4;
    const CLSCTX_INPROC_SERVER: u32 = 0x1;
    const S_OK: i32 = 0;
    const S_FALSE: i32 = 1;
    const RPC_E_CHANGED_MODE: i32 = 0x8001_0106_u32 as i32;
    const HRESULT_ERROR_FILE_NOT_FOUND: i32 = 0x8007_0002_u32 as i32;
    const HRESULT_ERROR_PATH_NOT_FOUND: i32 = 0x8007_0003_u32 as i32;
    const VT_EMPTY: u16 = 0;

    pub const EVENT_OBJECT_SHOW: u32 = 0x8002;
    pub const WINEVENT_OUTOFCONTEXT: u32 = 0x0000;
    pub const WINEVENT_SKIPOWNPROCESS: u32 = 0x0002;
    pub const OBJID_WINDOW: i32 = 0;
    pub const CHILDID_SELF: i32 = 0;
    const GA_ROOT: u32 = 2;
    pub const PM_NOREMOVE: u32 = 0x0000;
    pub const PM_REMOVE: u32 = 0x0001;
    pub const WM_QUIT: u32 = 0x0012;
    pub const WM_USER: u32 = 0x0400;
    pub const QS_ALLINPUT: u32 = 0x04FF;
    pub const MWMO_INPUTAVAILABLE: u32 = 0x0004;

    const DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2: isize = -4;

    const ES_SYSTEM_REQUIRED: u32 = 0x0000_0001;
    const ES_DISPLAY_REQUIRED: u32 = 0x0000_0002;
    const ES_CONTINUOUS: u32 = 0x8000_0000;

    thread_local! {
        static AWAKE_GUARD_DEPTH: Cell<usize> = const { Cell::new(0) };
    }

    pub(crate) fn acquire_thread_awake() -> bool {
        AWAKE_GUARD_DEPTH.with(|depth| {
            let cur = depth.get();
            if cur == 0 {
                let prev = unsafe {
                    SetThreadExecutionState(
                        ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED,
                    )
                };
                if prev == 0 {
                    return false;
                }
            }
            depth.set(cur + 1);
            true
        })
    }

    pub(crate) fn release_thread_awake() {
        AWAKE_GUARD_DEPTH.with(|depth| {
            let cur = depth.get();
            if cur == 0 {
                return;
            }
            let next = cur - 1;
            depth.set(next);
            if next == 0 {
                unsafe {
                    SetThreadExecutionState(ES_CONTINUOUS);
                }
            }
        });
    }

    pub fn suspend_system_sleep() -> Result<(), String> {
        // bHibernate = FALSE (0): true sleep (S3 / Modern Standby), NOT hibernate.
        // bForce = FALSE (0), bWakeupEventsDisabled = FALSE (0) so scheduled wake timers still work.
        let ok = unsafe { SetSuspendState(0, 0, 0) };
        if ok == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!("SetSuspendState failed (Win32 error {err})"));
        }
        Ok(())
    }

    pub fn lock_workstation() -> Result<(), String> {
        let ok = unsafe { LockWorkStation() };
        if ok == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!("LockWorkStation failed (Win32 error {err})"));
        }
        Ok(())
    }

    /// Upper bound on waiting for terminated processes to actually exit.
    const TERMINATE_EXIT_WAIT: Duration = Duration::from_millis(3000);
    /// Fallback sweep cadence with the WinEvent hook active (catches missed / pre-existing windows).
    const FALLBACK_SWEEP_INTERVAL: Duration = Duration::from_millis(450);
    /// Sweep cadence if the hook cannot be installed (still slower than the old 60 ms loop).
    const HOOKLESS_SWEEP_INTERVAL: Duration = Duration::from_millis(120);
    /// Event-triggered re-snapshots are coalesced to at most one per this window.
    const SWEEP_COALESCE: Duration = Duration::from_millis(40);
    const HIDER_READY_TIMEOUT: Duration = Duration::from_millis(2000);
    const HIDER_STOP_TIMEOUT: Duration = Duration::from_millis(1500);

    #[repr(C)]
    pub struct BitmapInfoHeader {
        pub bi_size: u32,
        pub bi_width: i32,
        pub bi_height: i32,
        pub bi_planes: u16,
        pub bi_bit_count: u16,
        pub bi_compression: u32,
        pub bi_size_image: u32,
        pub bi_x_pels_per_meter: i32,
        pub bi_y_pels_per_meter: i32,
        pub bi_clr_used: u32,
        pub bi_clr_important: u32,
    }

    #[repr(C)]
    pub struct BitmapInfo {
        pub header: BitmapInfoHeader,
        /// `bmiColors`; unused for 32-bit `BI_RGB`, sized for three masks as slack.
        pub colors: [u32; 3],
    }

    #[repr(C)]
    pub struct ShellExecuteInfoW {
        pub cb_size: u32,
        pub f_mask: u32,
        pub hwnd: Hwnd,
        pub lp_verb: *const u16,
        pub lp_file: *const u16,
        pub lp_parameters: *const u16,
        pub lp_directory: *const u16,
        pub n_show: i32,
        pub h_inst_app: *mut c_void,
        pub lp_id_list: *mut c_void,
        pub lp_class: *const u16,
        pub hkey_class: *mut c_void,
        pub dw_hot_key: u32,
        pub h_icon_or_monitor: *mut c_void,
        pub h_process: Handle,
    }

    #[repr(C)]
    pub struct Point {
        pub x: i32,
        pub y: i32,
    }

    #[repr(C)]
    pub struct Msg {
        pub hwnd: Hwnd,
        pub message: u32,
        pub w_param: usize,
        pub l_param: isize,
        pub time: u32,
        pub pt: Point,
        pub l_private: u32,
    }

    impl Msg {
        pub const fn zeroed() -> Self {
            Self {
                hwnd: null_mut(),
                message: 0,
                w_param: 0,
                l_param: 0,
                time: 0,
                pt: Point { x: 0, y: 0 },
                l_private: 0,
            }
        }
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct Guid {
        pub data1: u32,
        pub data2: u16,
        pub data3: u16,
        pub data4: [u8; 8],
    }

    /// `CLSID_TaskScheduler = {0f87369f-a4e5-4cfc-bd3e-73e6154572dd}`
    const CLSID_TASK_SCHEDULER: Guid = Guid {
        data1: 0x0f87_369f,
        data2: 0xa4e5,
        data3: 0x4cfc,
        data4: [0xbd, 0x3e, 0x73, 0xe6, 0x15, 0x45, 0x72, 0xdd],
    };

    /// `IID_ITaskService = {2faba4c7-4da9-4013-9697-20cc3fd40f85}`
    const IID_ITASK_SERVICE: Guid = Guid {
        data1: 0x2fab_a4c7,
        data2: 0x4da9,
        data3: 0x4013,
        data4: [0x96, 0x97, 0x20, 0xcc, 0x3f, 0xd4, 0x0f, 0x85],
    };

    /// Win32 `VARIANT` (24 bytes on x86_64, 16 bytes on x86).
    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct Variant {
        pub vt: u16,
        pub reserved1: u16,
        pub reserved2: u16,
        pub reserved3: u16,
        #[cfg(target_pointer_width = "64")]
        pub data: [u64; 2],
        #[cfg(target_pointer_width = "32")]
        pub data: [u64; 1],
    }

    impl Variant {
        pub const fn empty() -> Self {
            Self {
                vt: VT_EMPTY,
                reserved1: 0,
                reserved2: 0,
                reserved3: 0,
                #[cfg(target_pointer_width = "64")]
                data: [0; 2],
                #[cfg(target_pointer_width = "32")]
                data: [0; 1],
            }
        }
    }

    pub type WinEventProc = unsafe extern "system" fn(Handle, u32, Hwnd, i32, i32, u32, u32);
    type WndEnumProc = unsafe extern "system" fn(Hwnd, isize) -> i32;
    type SetThreadDpiAwarenessContextFn = unsafe extern "system" fn(isize) -> isize;

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn CloseHandle(h_object: Handle) -> i32;
        fn GetLastError() -> u32;
        fn GetCurrentProcessId() -> u32;
        pub fn GetCurrentThreadId() -> u32;
        fn OpenProcess(desired_access: u32, inherit_handle: i32, process_id: u32) -> Handle;
        fn TerminateProcess(h_process: Handle, exit_code: u32) -> i32;
        fn WaitForSingleObject(h_handle: Handle, milliseconds: u32) -> u32;
        fn GetExitCodeProcess(h_process: Handle, exit_code: *mut u32) -> i32;
        fn GetModuleHandleW(module_name: *const u16) -> *mut c_void;
        fn GetProcAddress(module: *mut c_void, proc_name: *const c_char) -> *mut c_void;
        fn SetThreadExecutionState(es_flags: u32) -> u32;
    }

    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetDC(hwnd: Hwnd) -> Hdc;
        fn ReleaseDC(hwnd: Hwnd, hdc: Hdc) -> i32;
        fn GetSystemMetrics(index: i32) -> i32;
        fn EnumWindows(enum_func: WndEnumProc, l_param: isize) -> i32;
        fn GetWindowThreadProcessId(hwnd: Hwnd, process_id: *mut u32) -> u32;
        fn IsWindowVisible(hwnd: Hwnd) -> i32;
        fn GetWindowLongW(hwnd: Hwnd, n_index: i32) -> i32;
        fn ShowWindowAsync(hwnd: Hwnd, cmd_show: i32) -> i32;
        fn GetAncestor(hwnd: Hwnd, flags: u32) -> Hwnd;
        pub fn SetWinEventHook(
            event_min: u32,
            event_max: u32,
            hmod_win_event_proc: *mut c_void,
            win_event_proc: Option<WinEventProc>,
            id_process: u32,
            id_thread: u32,
            flags: u32,
        ) -> Handle;
        fn UnhookWinEvent(hook: Handle) -> i32;
        pub fn PeekMessageW(msg: *mut Msg, hwnd: Hwnd, filter_min: u32, filter_max: u32, remove: u32) -> i32;
        pub fn TranslateMessage(msg: *const Msg) -> i32;
        pub fn DispatchMessageW(msg: *const Msg) -> isize;
        pub fn MsgWaitForMultipleObjectsEx(
            count: u32,
            handles: *const Handle,
            milliseconds: u32,
            wake_mask: u32,
            flags: u32,
        ) -> u32;
        fn PostThreadMessageW(thread_id: u32, msg: u32, w_param: usize, l_param: isize) -> i32;
        fn ChangeWindowMessageFilterEx(
            hwnd: Hwnd,
            message: u32,
            action: u32,
            change_filter_struct: *mut c_void,
        ) -> i32;
        fn RegisterWindowMessageW(lp_string: *const u16) -> u32;
        fn GetCursorPos(lp_point: *mut Point) -> i32;
        fn GetForegroundWindow() -> Hwnd;
        fn SetForegroundWindow(hwnd: Hwnd) -> i32;
        fn BringWindowToTop(hwnd: Hwnd) -> i32;
        fn AttachThreadInput(id_attach: u32, id_attach_to: u32, f_attach: i32) -> i32;
        fn AllowSetForegroundWindow(dw_process_id: u32) -> i32;
        fn IsIconic(hwnd: Hwnd) -> i32;
        fn ShowWindow(hwnd: Hwnd, n_cmd_show: i32) -> i32;
        fn SetWindowPos(
            hwnd: Hwnd,
            hwnd_insert_after: Hwnd,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            u_flags: u32,
        ) -> i32;
        fn PostMessageW(hwnd: Hwnd, msg: u32, w_param: usize, l_param: isize) -> i32;
        fn CreatePopupMenu() -> Hmenu;
        fn DestroyMenu(h_menu: Hmenu) -> i32;
        fn AppendMenuW(
            h_menu: Hmenu,
            u_flags: u32,
            u_id_new_item: usize,
            lp_new_item: *const u16,
        ) -> i32;
        fn SetMenuDefaultItem(h_menu: Hmenu, u_item: u32, f_by_pos: u32) -> i32;
        fn TrackPopupMenuEx(
            h_menu: Hmenu,
            u_flags: u32,
            x: i32,
            y: i32,
            hwnd: Hwnd,
            lptpm: *mut c_void,
        ) -> i32;
        fn LockWorkStation() -> i32;
    }

    #[link(name = "powrprof")]
    unsafe extern "system" {
        fn SetSuspendState(hibernate: u8, force_critical: u8, disable_wake_event: u8) -> u8;
    }

    #[link(name = "comctl32")]
    unsafe extern "system" {
        fn SetWindowSubclass(
            hwnd: Hwnd,
            pfn_subclass: Option<SubclassProc>,
            u_id_subclass: usize,
            dw_ref_data: usize,
        ) -> i32;
        fn GetWindowSubclass(
            hwnd: Hwnd,
            pfn_subclass: Option<SubclassProc>,
            u_id_subclass: usize,
            pdw_ref_data: *mut usize,
        ) -> i32;
        fn RemoveWindowSubclass(
            hwnd: Hwnd,
            pfn_subclass: Option<SubclassProc>,
            u_id_subclass: usize,
        ) -> i32;
        fn DefSubclassProc(hwnd: Hwnd, u_msg: u32, w_param: usize, l_param: isize) -> isize;
    }

    #[link(name = "gdi32")]
    unsafe extern "system" {
        fn CreateCompatibleDC(hdc: Hdc) -> Hdc;
        fn CreateCompatibleBitmap(hdc: Hdc, cx: i32, cy: i32) -> Hgdiobj;
        fn SelectObject(hdc: Hdc, obj: Hgdiobj) -> Hgdiobj;
        fn BitBlt(
            hdc: Hdc,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            hdc_src: Hdc,
            x1: i32,
            y1: i32,
            rop: u32,
        ) -> i32;
        fn GetDIBits(
            hdc: Hdc,
            hbm: Hgdiobj,
            start: u32,
            lines: u32,
            bits: *mut c_void,
            bmi: *mut BitmapInfo,
            usage: u32,
        ) -> i32;
        fn DeleteDC(hdc: Hdc) -> i32;
        fn DeleteObject(obj: Hgdiobj) -> i32;
    }

    #[link(name = "shell32")]
    unsafe extern "system" {
        fn ShellExecuteExW(info: *mut ShellExecuteInfoW) -> i32;
    }

    #[link(name = "ole32")]
    unsafe extern "system" {
        fn CoInitializeEx(reserved: *mut c_void, co_init: u32) -> i32;
        fn CoUninitialize();
        fn CoCreateInstance(
            rclsid: *const Guid,
            p_unk_outer: *mut c_void,
            dw_cls_context: u32,
            riid: *const Guid,
            ppv: *mut *mut c_void,
        ) -> i32;
    }

    #[link(name = "oleaut32")]
    unsafe extern "system" {
        fn SysAllocString(psz: *const u16) -> *mut u16;
        fn SysFreeString(bstr: *mut u16);
        fn SysStringLen(bstr: *const u16) -> u32;
    }

    fn last_error() -> u32 {
        unsafe { GetLastError() }
    }

    fn os_error_text(code: u32) -> String {
        std::io::Error::from_raw_os_error(code as i32).to_string()
    }

    /* ---------- RAII guards ---------- */

    /// Kernel handle closed with `CloseHandle` (null / `INVALID_HANDLE_VALUE` are inert).
    pub struct OwnedHandle(pub Handle);

    impl OwnedHandle {
        fn is_valid(&self) -> bool {
            !self.0.is_null() && self.0 != win_proc::INVALID_HANDLE_VALUE
        }
    }

    impl Drop for OwnedHandle {
        fn drop(&mut self) {
            if self.is_valid() {
                unsafe {
                    CloseHandle(self.0);
                }
            }
        }
    }

    /// `GetDC(NULL)`, released with `ReleaseDC`.
    struct ScreenDc(Hdc);

    impl ScreenDc {
        fn acquire() -> Result<Self, String> {
            let hdc = unsafe { GetDC(null_mut()) };
            if hdc.is_null() {
                return Err("GetDC(NULL) failed (no interactive desktop?)".to_string());
            }
            Ok(Self(hdc))
        }
    }

    impl Drop for ScreenDc {
        fn drop(&mut self) {
            unsafe {
                ReleaseDC(null_mut(), self.0);
            }
        }
    }

    /// `CreateCompatibleDC`, destroyed with `DeleteDC`.
    struct MemDc(Hdc);

    impl MemDc {
        fn compatible_with(screen: &ScreenDc) -> Result<Self, String> {
            let hdc = unsafe { CreateCompatibleDC(screen.0) };
            if hdc.is_null() {
                return Err("CreateCompatibleDC failed".to_string());
            }
            Ok(Self(hdc))
        }
    }

    impl Drop for MemDc {
        fn drop(&mut self) {
            unsafe {
                DeleteDC(self.0);
            }
        }
    }

    /// `CreateCompatibleBitmap`, destroyed with `DeleteObject` (after deselection).
    struct GdiBitmap(Hgdiobj);

    impl GdiBitmap {
        fn compatible_with(screen: &ScreenDc, width: i32, height: i32) -> Result<Self, String> {
            let hbm = unsafe { CreateCompatibleBitmap(screen.0, width, height) };
            if hbm.is_null() {
                return Err(format!("CreateCompatibleBitmap({width}x{height}) failed"));
            }
            Ok(Self(hbm))
        }
    }

    impl Drop for GdiBitmap {
        fn drop(&mut self) {
            unsafe {
                DeleteObject(self.0);
            }
        }
    }

    /// `SelectObject(dc, obj)`; restores the DC's previous object on drop.
    struct SelectedObject {
        hdc: Hdc,
        previous: Hgdiobj,
    }

    impl SelectedObject {
        fn select(dc: &MemDc, bitmap: &GdiBitmap) -> Result<Self, String> {
            let previous = unsafe { SelectObject(dc.0, bitmap.0) };
            // HGDI_ERROR is (HGDIOBJ)-1; NULL is failure for non-region objects.
            if previous.is_null() || previous as isize == -1 {
                return Err("SelectObject failed".to_string());
            }
            Ok(Self { hdc: dc.0, previous })
        }
    }

    impl Drop for SelectedObject {
        fn drop(&mut self) {
            unsafe {
                SelectObject(self.hdc, self.previous);
            }
        }
    }

    /// Per-monitor-v2 DPI awareness for this thread only, restored on drop, so the capture
    /// reads physical pixels even when the process itself is DPI-unaware (headless bridge,
    /// tests). Resolved dynamically: older Windows builds simply skip it.
    struct ThreadDpiAwareness(Option<(SetThreadDpiAwarenessContextFn, isize)>);

    impl ThreadDpiAwareness {
        fn per_monitor_v2() -> Self {
            let user32 = to_wide_null("user32.dll");
            let module = unsafe { GetModuleHandleW(user32.as_ptr()) };
            if module.is_null() {
                return Self(None);
            }
            let proc_addr = unsafe { GetProcAddress(module, c"SetThreadDpiAwarenessContext".as_ptr()) };
            if proc_addr.is_null() {
                return Self(None);
            }
            let set_ctx: SetThreadDpiAwarenessContextFn = unsafe { std::mem::transmute(proc_addr) };
            let previous = unsafe { set_ctx(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
            if previous == 0 {
                return Self(None);
            }
            Self(Some((set_ctx, previous)))
        }
    }

    impl Drop for ThreadDpiAwareness {
        fn drop(&mut self) {
            if let Some((set_ctx, previous)) = self.0 {
                unsafe {
                    set_ctx(previous);
                }
            }
        }
    }

    /// Single-threaded COM apartment for `ShellExecuteExW`; balanced `CoUninitialize`.
    struct ComApartment(bool);

    impl ComApartment {
        fn init_sta() -> Self {
            let hr = unsafe {
                CoInitializeEx(null_mut(), COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE)
            };
            // S_OK / S_FALSE must be balanced; RPC_E_CHANGED_MODE (< 0) must not.
            Self(hr >= 0)
        }
    }

    impl Drop for ComApartment {
        fn drop(&mut self) {
            if self.0 {
                unsafe {
                    CoUninitialize();
                }
            }
        }
    }

    /// Multithreaded COM apartment guard for Task Scheduler COM calls; calls
    /// `CoUninitialize` on drop only if `CoInitializeEx` returned `S_OK` or `S_FALSE`.
    /// Tolerates `RPC_E_CHANGED_MODE` (thread already initialized as STA) without calling
    /// `CoUninitialize`.
    struct ComInitGuard {
        should_uninit: bool,
    }

    impl ComInitGuard {
        fn init_mta() -> Result<Self, String> {
            let hr = unsafe { CoInitializeEx(null_mut(), COINIT_MULTITHREADED) };
            if hr == S_OK || hr == S_FALSE {
                Ok(Self { should_uninit: true })
            } else if hr == RPC_E_CHANGED_MODE {
                Ok(Self { should_uninit: false })
            } else {
                Err(format!("CoInitializeEx(MTA) failed: 0x{:08X}", hr as u32))
            }
        }
    }

    impl Drop for ComInitGuard {
        fn drop(&mut self) {
            if self.should_uninit {
                unsafe {
                    CoUninitialize();
                }
            }
        }
    }

    /// Owning COM interface pointer; invokes `IUnknown::Release` (vtable slot 2) on drop.
    struct ComPtr(*mut c_void);

    impl ComPtr {
        fn from_raw(ptr: *mut c_void) -> Option<Self> {
            (!ptr.is_null()).then_some(Self(ptr))
        }

        fn as_ptr(&self) -> *mut c_void {
            self.0
        }

        /// Safety: `self.0` must point to a valid COM interface whose vtable contains `index`.
        unsafe fn vtable_slot(&self, index: usize) -> *const c_void {
            let vtbl = unsafe { *(self.0 as *const *const *const c_void) };
            unsafe { *vtbl.add(index) }
        }
    }

    impl Drop for ComPtr {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    type ReleaseFn = unsafe extern "system" fn(*mut c_void) -> u32;
                    let release: ReleaseFn = std::mem::transmute(self.vtable_slot(2));
                    release(self.0);
                }
            }
        }
    }

    /// Owning `BSTR` allocated by `SysAllocString` or returned by COM; freed with
    /// `SysFreeString` on drop.
    struct BStr(*mut u16);

    impl BStr {
        fn new(s: &str) -> Result<Self, String> {
            let wide = to_wide_null(s);
            let ptr = unsafe { SysAllocString(wide.as_ptr()) };
            if ptr.is_null() {
                return Err("SysAllocString returned null".to_string());
            }
            Ok(Self(ptr))
        }

        fn from_raw(ptr: *mut u16) -> Option<Self> {
            (!ptr.is_null()).then_some(Self(ptr))
        }

        fn as_ptr(&self) -> *mut u16 {
            self.0
        }

        fn to_string_lossy(&self) -> String {
            let len = unsafe { SysStringLen(self.0) } as usize;
            if len == 0 {
                return String::new();
            }
            let slice = unsafe { std::slice::from_raw_parts(self.0, len) };
            String::from_utf16_lossy(slice)
        }
    }

    impl Drop for BStr {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    SysFreeString(self.0);
                }
            }
        }
    }

    /// `SetWinEventHook`, removed with `UnhookWinEvent` on drop (on the installing thread).
    pub struct WinEventHook(Handle);

    impl WinEventHook {
        pub fn install_object_show(callback: WinEventProc, skip_own_process: bool) -> Option<Self> {
            let flags = WINEVENT_OUTOFCONTEXT
                | if skip_own_process { WINEVENT_SKIPOWNPROCESS } else { 0 };
            let hook = unsafe {
                SetWinEventHook(
                    EVENT_OBJECT_SHOW,
                    EVENT_OBJECT_SHOW,
                    null_mut(),
                    Some(callback),
                    0,
                    0,
                    flags,
                )
            };
            (!hook.is_null()).then_some(Self(hook))
        }
    }

    impl Drop for WinEventHook {
        fn drop(&mut self) {
            unsafe {
                UnhookWinEvent(self.0);
            }
        }
    }

    /// `CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS)`, closed on drop.
    struct ProcessSnapshot(OwnedHandle);

    impl ProcessSnapshot {
        fn take() -> Result<Self, String> {
            let snap = OwnedHandle(unsafe {
                win_proc::CreateToolhelp32Snapshot(win_proc::TH32CS_SNAPPROCESS, 0)
            });
            if !snap.is_valid() {
                return Err(format!(
                    "Process snapshot failed: {}",
                    os_error_text(last_error())
                ));
            }
            Ok(Self(snap))
        }

        /// Visit every process entry (one stack `PROCESSENTRY32W`, no heap allocation).
        fn for_each(&self, mut visit: impl FnMut(&win_proc::ProcessEntry32W)) {
            let mut entry = win_proc::ProcessEntry32W::zeroed();
            if unsafe { win_proc::Process32FirstW(self.0 .0, &mut entry) } == 0 {
                return;
            }
            loop {
                visit(&entry);
                entry.dw_size = std::mem::size_of::<win_proc::ProcessEntry32W>() as u32;
                if unsafe { win_proc::Process32NextW(self.0 .0, &mut entry) } == 0 {
                    break;
                }
            }
        }
    }

    /* ---------- 1. Screen peek ---------- */

    /// Primary monitor as a top-down 32-bit BGRA buffer.
    pub fn capture_primary_screen_bgra() -> Result<(Vec<u8>, u32, u32), String> {
        let _dpi = ThreadDpiAwareness::per_monitor_v2();
        let (width, height) = unsafe { (GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN)) };
        if width <= 0 || height <= 0 || width > 32_768 || height > 32_768 {
            return Err(format!("Primary screen has an invalid size ({width}x{height})"));
        }

        // Declaration order = reverse drop order: selection, bitmap, memory DC, screen DC.
        let screen = ScreenDc::acquire()?;
        let mem = MemDc::compatible_with(&screen)?;
        let bitmap = GdiBitmap::compatible_with(&screen, width, height)?;
        let selection = SelectedObject::select(&mem, &bitmap)?;

        let blitted =
            unsafe { BitBlt(mem.0, 0, 0, width, height, screen.0, 0, 0, SRCCOPY | CAPTUREBLT) };
        if blitted == 0 {
            return Err(format!(
                "BitBlt from the desktop failed (is the PC unlocked?): {}",
                os_error_text(last_error())
            ));
        }
        // GetDIBits requires the bitmap to not be selected into any DC.
        drop(selection);

        let mut info = BitmapInfo {
            header: BitmapInfoHeader {
                bi_size: std::mem::size_of::<BitmapInfoHeader>() as u32,
                bi_width: width,
                bi_height: -height, // negative => top-down rows
                bi_planes: 1,
                bi_bit_count: 32,
                bi_compression: BI_RGB,
                bi_size_image: 0,
                bi_x_pels_per_meter: 0,
                bi_y_pels_per_meter: 0,
                bi_clr_used: 0,
                bi_clr_important: 0,
            },
            colors: [0; 3],
        };
        let len = (width as usize) * (height as usize) * 4;
        let mut bgra = vec![0u8; len];
        let lines = unsafe {
            GetDIBits(
                screen.0,
                bitmap.0,
                0,
                height as u32,
                bgra.as_mut_ptr().cast(),
                &mut info,
                DIB_RGB_COLORS,
            )
        };
        if lines != height {
            return Err(format!("GetDIBits copied {lines} of {height} scan lines"));
        }
        Ok((bgra, width as u32, height as u32))
    }

    /* ---------- 2. Process cleanup ---------- */

    pub fn terminate_processes_by_stem(
        stems: &[&str],
        protected: &[&str],
    ) -> Result<TerminateReport, String> {
        let own_pid = unsafe { GetCurrentProcessId() };
        let mut matched: Vec<(usize, u32, String)> = Vec::new();
        {
            let snapshot = ProcessSnapshot::take()?;
            snapshot.for_each(|entry| {
                let pid = entry.th32_process_id;
                if let Some((idx, name)) =
                    cleanup_match(pid, &entry.sz_exe_file, own_pid, stems, protected)
                {
                    matched.push((idx, pid, name));
                }
            });
        }
        // Script order: by listed name, then by PID.
        matched.sort_unstable_by_key(|(idx, pid, _)| (*idx, *pid));

        let mut report = TerminateReport::default();
        let mut exiting: Vec<OwnedHandle> = Vec::new();
        for (_, pid, name) in matched {
            let mut process = OwnedHandle(unsafe { OpenProcess(PROCESS_TERMINATE | SYNCHRONIZE, 0, pid) });
            let mut can_wait = true;
            if !process.is_valid() && last_error() == ERROR_ACCESS_DENIED {
                process = OwnedHandle(unsafe { OpenProcess(PROCESS_TERMINATE, 0, pid) });
                can_wait = false;
            }
            if !process.is_valid() {
                if last_error() == ERROR_ACCESS_DENIED {
                    report.denied.push(ProcessRef { name, pid });
                }
                // Anything else (ERROR_INVALID_PARAMETER) means it already exited.
                continue;
            }
            if unsafe { TerminateProcess(process.0, 1) } != 0 {
                report.stopped.push(ProcessRef { name, pid });
                if can_wait {
                    exiting.push(process);
                }
                continue;
            }
            let err = last_error();
            // TerminateProcess on an already-exiting process also reports ACCESS_DENIED.
            let already_gone =
                can_wait && unsafe { WaitForSingleObject(process.0, 0) } == WAIT_OBJECT_0;
            if err == ERROR_ACCESS_DENIED && !already_gone {
                report.denied.push(ProcessRef { name, pid });
            }
        }

        let deadline = Instant::now() + TERMINATE_EXIT_WAIT;
        for process in &exiting {
            let left = deadline.saturating_duration_since(Instant::now());
            let ms = left.as_millis().min(u128::from(INFINITE - 1)) as u32;
            unsafe {
                WaitForSingleObject(process.0, ms);
            }
        }
        Ok(report)
    }

    /* ---------- 3. UAC elevation ---------- */

    /// `ShellExecuteExW(verb)` on a dedicated STA thread (as .NET's `Process.Start` does),
    /// with `SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI` (+ `NOCLOSEPROCESS` when waiting).
    pub fn shell_execute(
        verb: &str,
        exe: &Path,
        args: Option<&str>,
        work_dir: Option<&Path>,
        show: i32,
        wait: bool,
    ) -> Result<Option<u32>, RunAsError> {
        let verb_w = to_wide_null(verb);
        let file_w = to_wide_null(exe.as_os_str());
        let params_w = args.filter(|a| !a.is_empty()).map(to_wide_null);
        let dir_w = work_dir.map(|d| to_wide_null(d.as_os_str()));

        thread::scope(|scope| {
            scope
                .spawn(|| {
                    let _com = ComApartment::init_sta();
                    let mut info = ShellExecuteInfoW {
                        cb_size: std::mem::size_of::<ShellExecuteInfoW>() as u32,
                        f_mask: SEE_MASK_NOASYNC
                            | SEE_MASK_FLAG_NO_UI
                            | if wait { SEE_MASK_NOCLOSEPROCESS } else { 0 },
                        hwnd: null_mut(),
                        lp_verb: verb_w.as_ptr(),
                        lp_file: file_w.as_ptr(),
                        lp_parameters: params_w.as_ref().map_or(null(), |p| p.as_ptr()),
                        lp_directory: dir_w.as_ref().map_or(null(), |d| d.as_ptr()),
                        n_show: show,
                        h_inst_app: null_mut(),
                        lp_id_list: null_mut(),
                        lp_class: null(),
                        hkey_class: null_mut(),
                        dw_hot_key: 0,
                        h_icon_or_monitor: null_mut(),
                        h_process: null_mut(),
                    };
                    let ok = unsafe { ShellExecuteExW(&mut info) };
                    // Read the error before any other call can overwrite it.
                    let err = if ok == 0 { last_error() } else { 0 };
                    let process = OwnedHandle(info.h_process);
                    if ok == 0 {
                        return Err(if err == ERROR_CANCELLED {
                            RunAsError::Cancelled
                        } else {
                            RunAsError::Failed { code: err }
                        });
                    }
                    if !wait || !process.is_valid() {
                        // No handle when the shell reused an existing instance (DDE).
                        return Ok(None);
                    }
                    unsafe {
                        WaitForSingleObject(process.0, INFINITE);
                    }
                    let mut code = 0u32;
                    if unsafe { GetExitCodeProcess(process.0, &mut code) } == 0 {
                        return Ok(None);
                    }
                    Ok(Some(code))
                })
                .join()
                .unwrap_or(Err(RunAsError::Failed { code: 0 }))
        })
    }

    /* ---------- 4. Event-driven bot window hider ---------- */

    struct HiderState {
        root_pid: u32,
        extra_bot_exes: &'static [&'static str],
        game_exes: &'static [&'static str],
        scratch: TargetScratch,
        /// A window of a process newer than the last snapshot was shown: re-snapshot soon.
        dirty: bool,
        last_sweep: Option<Instant>,
    }

    impl HiderState {
        fn refresh_targets(&mut self) -> bool {
            let Ok(snapshot) = ProcessSnapshot::take() else {
                return false;
            };
            let extra = self.extra_bot_exes;
            let games = self.game_exes;
            let scratch = &mut self.scratch;
            scratch.begin_snapshot();
            snapshot.for_each(|entry| {
                let exe = trim_wide_nul(&entry.sz_exe_file);
                let excluded = is_excluded_exe_wide(exe);
                let bot_exe = !excluded && extra.iter().any(|n| wide_eq_ignore_ascii_case(exe, n));
                if games.iter().any(|n| wide_eq_ignore_ascii_case(exe, n)) {
                    scratch.game_pids.insert(entry.th32_process_id);
                }
                scratch.push(ProcRow {
                    pid: entry.th32_process_id,
                    ppid: entry.th32_parent_process_id,
                    excluded,
                    bot_exe,
                });
            });
            drop(snapshot);
            scratch.resolve_targets(self.root_pid);
            true
        }

        fn hide_visible_targets(&self) {
            if self.scratch.targets.is_empty() {
                return;
            }
            unsafe {
                let mut ctx = HidePassCtx {
                    targets: &self.scratch.targets,
                    game_pids: &self.scratch.game_pids,
                    foreground: GetForegroundWindow(),
                    hid_foreground: false,
                    first_game_hwnd: null_mut(),
                    first_game_pid: 0,
                };
                EnumWindows(enum_hide_target_window, (&mut ctx as *mut HidePassCtx) as isize);
                if ctx.hid_foreground && !ctx.first_game_hwnd.is_null() {
                    let _ = AllowSetForegroundWindow(ctx.first_game_pid);
                    let _ = SetForegroundWindow(ctx.first_game_hwnd);
                }
            }
        }

        fn sweep(&mut self) {
            self.dirty = false;
            self.last_sweep = Some(Instant::now());
            if self.refresh_targets() {
                self.hide_visible_targets();
            }
        }
    }

    struct HidePassCtx<'a> {
        targets: &'a std::collections::HashSet<u32>,
        game_pids: &'a std::collections::HashSet<u32>,
        foreground: Hwnd,
        hid_foreground: bool,
        first_game_hwnd: Hwnd,
        first_game_pid: u32,
    }

    struct FindGameCtx<'a> {
        game_pids: &'a std::collections::HashSet<u32>,
        found_hwnd: Hwnd,
        found_pid: u32,
    }

    /// Click-through layered overlays (`WS_EX_TRANSPARENT | WS_EX_LAYERED`, e.g. BetterGI's
    /// `MaskWindow` or March7th's live log HUD) must not be hidden by the hider: doing so
    /// fights the bot's overlay loop every frame and causes DWM focus churn.
    unsafe fn is_click_through_overlay(hwnd: Hwnd) -> bool {
        let ex_style = unsafe { GetWindowLongW(hwnd, GWL_EXSTYLE) } as u32;
        const OVERLAY_FLAGS: u32 = WS_EX_TRANSPARENT | WS_EX_LAYERED;
        (ex_style & OVERLAY_FLAGS) == OVERLAY_FLAGS
    }

    unsafe extern "system" fn enum_find_game_window(hwnd: Hwnd, l_param: isize) -> i32 {
        unsafe {
            if IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 {
                return 1;
            }
            let ctx = &mut *(l_param as *mut FindGameCtx<'_>);
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid != 0 && ctx.game_pids.contains(&pid) && !is_click_through_overlay(hwnd) {
                ctx.found_hwnd = hwnd;
                ctx.found_pid = pid;
                return 0;
            }
        }
        1
    }

    unsafe fn focus_first_game_window(game_pids: &std::collections::HashSet<u32>) {
        if game_pids.is_empty() {
            return;
        }
        let mut ctx = FindGameCtx {
            game_pids,
            found_hwnd: null_mut(),
            found_pid: 0,
        };
        unsafe {
            EnumWindows(enum_find_game_window, (&mut ctx as *mut FindGameCtx<'_>) as isize);
            if !ctx.found_hwnd.is_null() {
                let _ = AllowSetForegroundWindow(ctx.found_pid);
                let _ = SetForegroundWindow(ctx.found_hwnd);
            }
        }
    }

    thread_local! {
        static HIDER_STATE: RefCell<Option<HiderState>> = const { RefCell::new(None) };
    }

    fn with_hider_state<R>(f: impl FnOnce(&mut HiderState) -> R) -> Option<R> {
        HIDER_STATE.with(|cell| {
            let mut guard = cell.try_borrow_mut().ok()?;
            guard.as_mut().map(f)
        })
    }

    unsafe extern "system" fn enum_hide_target_window(hwnd: Hwnd, l_param: isize) -> i32 {
        unsafe {
            if IsWindowVisible(hwnd) == 0 {
                return 1;
            }
            let ctx = &mut *(l_param as *mut HidePassCtx<'_>);
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid == 0 {
                return 1;
            }
            if ctx.targets.contains(&pid) {
                if is_click_through_overlay(hwnd) {
                    return 1;
                }
                if hwnd == ctx.foreground {
                    ctx.hid_foreground = true;
                }
                ShowWindowAsync(hwnd, SW_HIDE);
            } else if ctx.first_game_hwnd.is_null()
                && ctx.game_pids.contains(&pid)
                && IsIconic(hwnd) == 0
                && !is_click_through_overlay(hwnd)
            {
                ctx.first_game_hwnd = hwnd;
                ctx.first_game_pid = pid;
            }
        }
        1
    }

    /// `EVENT_OBJECT_SHOW` callback (runs on the hider thread while it pumps messages).
    /// Hides a known target's top-level window immediately; a window from a process newer
    /// than the last snapshot only marks the state dirty for a coalesced re-snapshot.
    unsafe extern "system" fn on_object_show(
        _hook: Handle,
        event: u32,
        hwnd: Hwnd,
        id_object: i32,
        id_child: i32,
        _event_thread: u32,
        _event_time: u32,
    ) {
        if event != EVENT_OBJECT_SHOW
            || id_object != OBJID_WINDOW
            || id_child != CHILDID_SELF
            || hwnd.is_null()
        {
            return;
        }
        unsafe {
            if GetAncestor(hwnd, GA_ROOT) != hwnd {
                return; // child controls: only top-level windows matter
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid == 0 {
                return;
            }
            with_hider_state(|state| {
                if state.scratch.targets.contains(&pid) {
                    if is_click_through_overlay(hwnd) {
                        return;
                    }
                    let was_fg = GetForegroundWindow() == hwnd;
                    ShowWindowAsync(hwnd, SW_HIDE);
                    if was_fg {
                        focus_first_game_window(&state.scratch.game_pids);
                    }
                } else if !state.scratch.known.contains(&pid) {
                    state.dirty = true;
                }
            });
        }
    }

    fn hider_thread_main(
        root_pid: u32,
        extra_bot_exes: &'static [&'static str],
        game_exes: &'static [&'static str],
        stop: Arc<AtomicBool>,
        ready_tx: mpsc::Sender<u32>,
        done_tx: mpsc::Sender<()>,
    ) {
        let mut msg = Msg::zeroed();
        // Create this thread's message queue before publishing its id, so the guard's
        // PostThreadMessageW(WM_QUIT) can never be lost.
        unsafe {
            PeekMessageW(&mut msg, null_mut(), WM_USER, WM_USER, PM_NOREMOVE);
        }
        HIDER_STATE.with(|cell| {
            *cell.borrow_mut() = Some(HiderState {
                root_pid,
                extra_bot_exes,
                game_exes,
                scratch: TargetScratch::default(),
                dirty: false,
                last_sweep: None,
            });
        });
        let hook = WinEventHook::install_object_show(on_object_show, true);
        let _ = ready_tx.send(unsafe { GetCurrentThreadId() });

        let fallback = if hook.is_some() {
            FALLBACK_SWEEP_INTERVAL
        } else {
            HOOKLESS_SWEEP_INTERVAL
        };
        let mut next_fallback = Instant::now(); // first sweep immediately
        'pump: loop {
            if stop.load(Ordering::Acquire) {
                break;
            }
            let now = Instant::now();
            let (dirty, last_sweep) =
                with_hider_state(|s| (s.dirty, s.last_sweep)).unwrap_or((false, None));
            let coalesced = last_sweep.is_none_or(|t| now.duration_since(t) >= SWEEP_COALESCE);
            if now >= next_fallback || (dirty && coalesced) {
                with_hider_state(HiderState::sweep);
                next_fallback = Instant::now() + fallback;
            }

            let mut deadline = next_fallback;
            if let Some((true, Some(t))) = with_hider_state(|s| (s.dirty, s.last_sweep)) {
                deadline = deadline.min(t + SWEEP_COALESCE);
            }
            let wait_ms = deadline
                .saturating_duration_since(Instant::now())
                .as_millis()
                .min(u128::from(INFINITE - 1)) as u32;
            unsafe {
                MsgWaitForMultipleObjectsEx(0, null(), wait_ms, QS_ALLINPUT, MWMO_INPUTAVAILABLE);
            }
            // Dispatching delivers the queued out-of-context WinEvents to `on_object_show`.
            while unsafe { PeekMessageW(&mut msg, null_mut(), 0, 0, PM_REMOVE) } != 0 {
                if msg.message == WM_QUIT {
                    break 'pump;
                }
                unsafe {
                    TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }
            }
        }

        drop(hook); // UnhookWinEvent before reporting done
        HIDER_STATE.with(|cell| {
            if let Ok(mut state) = cell.try_borrow_mut() {
                *state = None;
            }
        });
        let _ = done_tx.send(());
    }

    /// Owns the hider thread. Dropping it signals stop, posts `WM_QUIT`, and joins the
    /// thread (bounded); the thread always unhooks before it reports done.
    pub struct BotWindowHider {
        stop: Arc<AtomicBool>,
        thread_id: u32,
        done_rx: mpsc::Receiver<()>,
        handle: Option<JoinHandle<()>>,
    }

    impl Drop for BotWindowHider {
        fn drop(&mut self) {
            self.stop.store(true, Ordering::Release);
            if self.thread_id != 0 {
                unsafe {
                    PostThreadMessageW(self.thread_id, WM_QUIT, 0, 0);
                }
            }
            let Some(handle) = self.handle.take() else {
                return;
            };
            match self.done_rx.recv_timeout(HIDER_STOP_TIMEOUT) {
                Ok(()) | Err(RecvTimeoutError::Disconnected) => {
                    let _ = handle.join();
                }
                // Still stuck in a Win32 call: detach. It sees `stop` at its next wake
                // (≤ one fallback interval) and unhooks itself on the way out.
                Err(RecvTimeoutError::Timeout) => {}
            }
        }
    }

    /// Start the event-driven hider for `root_pid`'s bot tree plus `extra_bot_exes`, handing
    /// foreground focus back to any running `game_exes` window if a hidden bot window was active.
    pub fn spawn_bot_window_hider(
        root_pid: u32,
        extra_bot_exes: &'static [&'static str],
        game_exes: &'static [&'static str],
    ) -> Option<BotWindowHider> {
        let stop = Arc::new(AtomicBool::new(false));
        let (ready_tx, ready_rx) = mpsc::channel::<u32>();
        let (done_tx, done_rx) = mpsc::channel::<()>();
        let stop_flag = Arc::clone(&stop);
        let handle = thread::Builder::new()
            .name("halcyon-bot-window-hider".to_string())
            .spawn(move || {
                hider_thread_main(root_pid, extra_bot_exes, game_exes, stop_flag, ready_tx, done_tx)
            })
            .ok()?;
        let thread_id = ready_rx.recv_timeout(HIDER_READY_TIMEOUT).unwrap_or(0);
        Some(BotWindowHider {
            stop,
            thread_id,
            done_rx,
            handle: Some(handle),
        })
    }

    /* ---------- 5. Task Scheduler 2.0 COM query ---------- */

    /// Query a registered task's XML via `ITaskService` -> `ITaskFolder` -> `IRegisteredTask`.
    ///
    /// Vtable indices verified against Windows SDK `taskschd.h` (`IUnknown` 0..2, `IDispatch` 3..6):
    /// - `ITaskService::GetFolder` = 7
    /// - `ITaskService::Connect` = 10
    /// - `ITaskFolder::GetTask` = 13
    /// - `IRegisteredTask::get_Xml` = 20
    pub fn query_scheduled_task_xml_com(task_name: &str) -> Result<Option<String>, String> {
        let trimmed = task_name.trim();
        if trimmed.is_empty() {
            return Ok(None);
        }

        // Declaration order ensures all COM interfaces are Released before CoUninitialize runs.
        let _com = ComInitGuard::init_mta()?;

        let mut service_raw: *mut c_void = null_mut();
        let hr = unsafe {
            CoCreateInstance(
                &CLSID_TASK_SCHEDULER,
                null_mut(),
                CLSCTX_INPROC_SERVER,
                &IID_ITASK_SERVICE,
                &mut service_raw,
            )
        };
        if hr < 0 {
            return Err(format!(
                "CoCreateInstance(TaskScheduler) failed: 0x{:08X}",
                hr as u32
            ));
        }
        let service = ComPtr::from_raw(service_raw)
            .ok_or_else(|| "CoCreateInstance(TaskScheduler) returned null".to_string())?;

        // ITaskService::Connect(VT_EMPTY, VT_EMPTY, VT_EMPTY, VT_EMPTY) — slot 10
        type ConnectFn =
            unsafe extern "system" fn(*mut c_void, Variant, Variant, Variant, Variant) -> i32;
        let empty = Variant::empty();
        let hr = unsafe {
            let connect: ConnectFn = std::mem::transmute(service.vtable_slot(10));
            connect(service.as_ptr(), empty, empty, empty, empty)
        };
        if hr < 0 {
            return Err(format!("ITaskService::Connect failed: 0x{:08X}", hr as u32));
        }

        // ITaskService::GetFolder("\\") — slot 7
        type GetFolderFn =
            unsafe extern "system" fn(*mut c_void, *mut u16, *mut *mut c_void) -> i32;
        let root_bstr = BStr::new("\\")?;
        let mut folder_raw: *mut c_void = null_mut();
        let hr = unsafe {
            let get_folder: GetFolderFn = std::mem::transmute(service.vtable_slot(7));
            get_folder(service.as_ptr(), root_bstr.as_ptr(), &mut folder_raw)
        };
        if hr < 0 {
            return Err(format!(
                "ITaskService::GetFolder(\\) failed: 0x{:08X}",
                hr as u32
            ));
        }
        let folder = ComPtr::from_raw(folder_raw)
            .ok_or_else(|| "ITaskService::GetFolder(\\) returned null".to_string())?;

        // ITaskFolder::GetTask(task_name) — slot 13
        type GetTaskFn =
            unsafe extern "system" fn(*mut c_void, *mut u16, *mut *mut c_void) -> i32;
        let task_bstr = BStr::new(trimmed)?;
        let mut task_raw: *mut c_void = null_mut();
        let hr = unsafe {
            let get_task: GetTaskFn = std::mem::transmute(folder.vtable_slot(13));
            get_task(folder.as_ptr(), task_bstr.as_ptr(), &mut task_raw)
        };
        if hr == HRESULT_ERROR_FILE_NOT_FOUND || hr == HRESULT_ERROR_PATH_NOT_FOUND {
            return Ok(None);
        }
        if hr < 0 {
            return Err(format!(
                "ITaskFolder::GetTask({trimmed}) failed: 0x{:08X}",
                hr as u32
            ));
        }
        let task = ComPtr::from_raw(task_raw)
            .ok_or_else(|| format!("ITaskFolder::GetTask({trimmed}) returned null"))?;

        // IRegisteredTask::get_Xml(&mut xml_bstr) — slot 20
        type GetXmlFn = unsafe extern "system" fn(*mut c_void, *mut *mut u16) -> i32;
        let mut xml_raw: *mut u16 = null_mut();
        let hr = unsafe {
            let get_xml: GetXmlFn = std::mem::transmute(task.vtable_slot(20));
            get_xml(task.as_ptr(), &mut xml_raw)
        };
        if hr < 0 {
            return Err(format!(
                "IRegisteredTask::get_Xml({trimmed}) failed: 0x{:08X}",
                hr as u32
            ));
        }
        let Some(xml_bstr) = BStr::from_raw(xml_raw) else {
            return Ok(None);
        };
        let xml = xml_bstr.to_string_lossy();
        if xml.trim().is_empty() {
            Ok(None)
        } else {
            Ok(Some(xml))
        }
    }

    /* ---------- 6. Tray window hook & foreground activation ---------- */

    /// `CreatePopupMenu()`, destroyed with `DestroyMenu` on drop.
    pub(crate) struct OwnedMenu(Hmenu);

    impl OwnedMenu {
        pub(crate) fn create_tray_popup() -> Option<Self> {
            let hmenu = unsafe { CreatePopupMenu() };
            if hmenu.is_null() {
                return None;
            }
            let menu = Self(hmenu);
            let open_label = to_wide_null("Open Halcyon");
            let run_all_label = to_wide_null("Run all dailies");
            let quit_label = to_wide_null("Quit Halcyon");
            unsafe {
                AppendMenuW(menu.0, MF_STRING, TRAY_CMD_OPEN as usize, open_label.as_ptr());
                SetMenuDefaultItem(menu.0, TRAY_CMD_OPEN, 0);
                AppendMenuW(
                    menu.0,
                    MF_STRING,
                    TRAY_CMD_RUN_ALL as usize,
                    run_all_label.as_ptr(),
                );
                AppendMenuW(menu.0, MF_SEPARATOR, 0, null());
                AppendMenuW(menu.0, MF_STRING, TRAY_CMD_QUIT as usize, quit_label.as_ptr());
            }
            Some(menu)
        }

        #[cfg(test)]
        pub(crate) fn as_raw(&self) -> Hmenu {
            self.0
        }
    }

    impl Drop for OwnedMenu {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    DestroyMenu(self.0);
                }
            }
        }
    }

    /// RAII guard for `AttachThreadInput(from, to, TRUE)` -> detaches on drop.
    struct AttachedThreadInput {
        from: u32,
        to: u32,
        active: bool,
    }

    impl AttachedThreadInput {
        fn attach(from: u32, to: u32) -> Self {
            let active = if from != 0 && to != 0 && from != to {
                unsafe { AttachThreadInput(from, to, 1) != 0 }
            } else {
                false
            };
            Self { from, to, active }
        }
    }

    impl Drop for AttachedThreadInput {
        fn drop(&mut self) {
            if self.active {
                unsafe {
                    AttachThreadInput(self.from, self.to, 0);
                }
            }
        }
    }

    struct MenuOpenGuard<'a>(&'a Cell<bool>);

    impl Drop for MenuOpenGuard<'_> {
        fn drop(&mut self) {
            self.0.set(false);
        }
    }

    struct TrayHookState {
        on_action: Box<dyn Fn(TrayMenuAction) + Send + 'static>,
        menu_open: Cell<bool>,
    }

    fn force_foreground_hwnd(hwnd: Hwnd) -> bool {
        if hwnd.is_null() {
            return false;
        }
        unsafe {
            let _ = AllowSetForegroundWindow(ASFW_ANY);
            if SetForegroundWindow(hwnd) != 0 {
                return true;
            }
            let fg = GetForegroundWindow();
            let cur_tid = GetCurrentThreadId();
            let fg_tid = if fg.is_null() {
                0
            } else {
                GetWindowThreadProcessId(fg, null_mut())
            };
            let _attached = AttachedThreadInput::attach(cur_tid, fg_tid);
            let _ = BringWindowToTop(hwnd);
            SetForegroundWindow(hwnd) != 0
        }
    }

    pub fn bring_hwnd_to_foreground(raw_hwnd: isize) -> bool {
        if raw_hwnd == 0 {
            return false;
        }
        let hwnd = raw_hwnd as Hwnd;
        unsafe {
            let cmd = if IsIconic(hwnd) != 0 { SW_RESTORE } else { SW_SHOW };
            let _ = ShowWindow(hwnd, cmd);
            let _ = BringWindowToTop(hwnd);
            if force_foreground_hwnd(hwnd) {
                return true;
            }
            // Last-resort Z-order nudge if an elevated/locked window held foreground focus:
            // lift to topmost and immediately drop back to normal so Halcyon surfaces cleanly.
            let flags = SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW;
            let _ = SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, flags);
            let _ = SetWindowPos(hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, flags);
            let _ = SetForegroundWindow(hwnd);
            GetForegroundWindow() == hwnd
        }
    }

    fn show_native_tray_menu(hwnd: Hwnd) -> Option<TrayMenuAction> {
        let menu = OwnedMenu::create_tray_popup()?;
        let mut pt = Point { x: 0, y: 0 };
        unsafe {
            let _ = GetCursorPos(&mut pt);
        }
        let _ = force_foreground_hwnd(hwnd);
        let selected = unsafe {
            TrackPopupMenuEx(
                menu.0,
                TPM_LEFTALIGN | TPM_BOTTOMALIGN | TPM_RIGHTBUTTON | TPM_RETURNCMD,
                pt.x,
                pt.y,
                hwnd,
                null_mut(),
            )
        };
        // Microsoft KB135788: post a benign WM_NULL after TrackPopupMenuEx so the taskbar
        // finalizes the task switch and subsequent right-clicks open immediately.
        unsafe {
            let _ = PostMessageW(hwnd, WM_NULL, 0, 0);
        }
        drop(menu);
        (selected > 0)
            .then_some(selected as u32)
            .and_then(TrayMenuAction::from_command_id)
    }

    unsafe extern "system" fn halcyon_tray_subclass_proc(
        hwnd: Hwnd,
        msg: u32,
        w_param: usize,
        l_param: isize,
        u_id_subclass: usize,
        dw_ref_data: usize,
    ) -> isize {
        if msg == WM_NCDESTROY {
            unsafe {
                RemoveWindowSubclass(hwnd, Some(halcyon_tray_subclass_proc), u_id_subclass);
                if dw_ref_data != 0 {
                    drop(Box::from_raw(dw_ref_data as *mut TrayHookState));
                }
                return DefSubclassProc(hwnd, msg, w_param, l_param);
            }
        }

        if msg == WM_USER_TRAYICON && dw_ref_data != 0 {
            let state = unsafe { &*(dw_ref_data as *const TrayHookState) };
            match classify_tray_callback_lparam(l_param) {
                Some(TrayCallbackAction::OpenWindow) => {
                    let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                        (state.on_action)(TrayMenuAction::Open);
                    }));
                    return 0;
                }
                Some(TrayCallbackAction::ShowContextMenu) => {
                    if state.menu_open.get() {
                        return 0;
                    }
                    state.menu_open.set(true);
                    let guard = MenuOpenGuard(&state.menu_open);
                    let action = show_native_tray_menu(hwnd);
                    drop(guard);
                    if let Some(action) = action {
                        let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                            (state.on_action)(action);
                        }));
                    }
                    return 0;
                }
                None => {}
            }
        }

        unsafe { DefSubclassProc(hwnd, msg, w_param, l_param) }
    }

    pub fn install_tray_window_hook(
        raw_hwnd: isize,
        on_action: Box<dyn Fn(TrayMenuAction) + Send + 'static>,
    ) -> bool {
        if raw_hwnd == 0 {
            return false;
        }
        let hwnd = raw_hwnd as Hwnd;

        unsafe {
            // Allow tray notifications and Explorer restart messages through UIPI so
            // elevated (Admin) Halcyon receives clicks from Medium-IL explorer.exe.
            let _ = ChangeWindowMessageFilterEx(hwnd, WM_USER_TRAYICON, MSGFLT_ALLOW, null_mut());
            let _ = ChangeWindowMessageFilterEx(hwnd, WM_CONTEXTMENU, MSGFLT_ALLOW, null_mut());
            let _ = ChangeWindowMessageFilterEx(hwnd, WM_COMMAND, MSGFLT_ALLOW, null_mut());
            let taskbar_created = RegisterWindowMessageW(to_wide_null("TaskbarCreated").as_ptr());
            if taskbar_created != 0 {
                let _ =
                    ChangeWindowMessageFilterEx(hwnd, taskbar_created, MSGFLT_ALLOW, null_mut());
            }

            // Reclaim any prior state if re-installed on the same HWND.
            let mut prev_ref_data: usize = 0;
            let had_prev = GetWindowSubclass(
                hwnd,
                Some(halcyon_tray_subclass_proc),
                HALCYON_TRAY_SUBCLASS_ID,
                &mut prev_ref_data,
            ) != 0;

            let state_ptr = Box::into_raw(Box::new(TrayHookState {
                on_action,
                menu_open: Cell::new(false),
            }));
            let installed = SetWindowSubclass(
                hwnd,
                Some(halcyon_tray_subclass_proc),
                HALCYON_TRAY_SUBCLASS_ID,
                state_ptr as usize,
            ) != 0;
            if !installed {
                drop(Box::from_raw(state_ptr));
                return false;
            }
            if had_prev && prev_ref_data != 0 {
                drop(Box::from_raw(prev_ref_data as *mut TrayHookState));
            }
            true
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().collect()
    }

    /// The names inside a `$Name = @( "a", "b", ... )` block of the starter runner script.
    fn script_list(var: &str) -> Vec<String> {
        let script = crate::setup_manager::STARTER_RUNNER_SCRIPT;
        let start = script
            .find(&format!("{var} = @("))
            .unwrap_or_else(|| panic!("{var} missing from the starter script"));
        let body = &script[start + var.len() + 5..];
        let body = &body[..body.find(')').expect("list closes")];
        body.split(',')
            .map(|s| s.trim().trim_matches('"').to_string())
            .filter(|s| !s.is_empty())
            .collect()
    }

    #[test]
    fn to_wide_null_terminates_and_keeps_code_points() {
        assert_eq!(to_wide_null("abc"), vec![97, 98, 99, 0]);
        assert_eq!(to_wide_null(""), vec![0]);
        assert_eq!(to_wide_null("ё’"), vec![0x0451, 0x2019, 0]);
        assert_eq!(to_wide_null("😀"), vec![0xD83D, 0xDE00, 0]);
        let p = std::path::Path::new(r"C:\Users\O’Brien\x.exe");
        let w = to_wide_null(p.as_os_str());
        assert_eq!(w.last(), Some(&0));
        assert_eq!(String::from_utf16(&w[..w.len() - 1]).unwrap(), r"C:\Users\O’Brien\x.exe");
    }

    #[test]
    fn process_name_matching_is_exact_and_ascii_case_insensitive() {
        let mut buf = [0u16; 260];
        let name = wide("BetterGI.exe");
        buf[..name.len()].copy_from_slice(&name);
        assert!(process_stem_matches(&buf, "bettergi"));
        assert!(process_stem_matches(&buf, "BETTERGI"));
        assert!(!process_stem_matches(&buf, "BetterGI.ex"));
        assert!(!process_stem_matches(&buf, "Better"));

        assert!(process_stem_matches(&wide("March7th Assistant.EXE"), "march7th assistant"));
        assert!(process_stem_matches(&wide("MAA.exe"), "MAA"));
        assert!(!process_stem_matches(&wide("MaaEnd.exe"), "MAA"));
        assert!(!process_stem_matches(&wide("nikke_launcher.exe"), "nikke"));
        assert!(process_stem_matches(&wide("nikke.exe"), "NIKKE"));
        // A process without an .exe suffix keeps its full name.
        assert!(process_stem_matches(&wide("dnplayer"), "dnplayer"));
        // Non-ASCII is compared exactly (no case folding beyond ASCII).
        assert!(process_stem_matches(&wide("демо.exe"), "демо"));
        assert!(!process_stem_matches(&wide("ДЕМО.exe"), "демо"));

        assert!(wide_eq_ignore_ascii_case(&wide("HD-Player.exe"), "hd-player.exe"));
        assert!(!wide_eq_ignore_ascii_case(&wide("HD-Player.exe"), "hd-player.ex"));
        assert!(!wide_eq_ignore_ascii_case(&wide("HD-Player.ex"), "hd-player.exe"));
        assert!(is_excluded_exe_wide(&wide("GenshinImpact.EXE")));
        assert!(!is_excluded_exe_wide(&wide("BetterGI.exe")));
    }

    #[test]
    fn native_lists_match_the_starter_runner_script() {
        assert_eq!(script_list("$GlobalCleanupProcs"), GLOBAL_CLEANUP_PROCS);
        assert_eq!(script_list("$ProtectedProcs"), PROTECTED_PROCS);
        let never_hide: Vec<String> = script_list("$NeverHideProcs")
            .into_iter()
            .map(|s| s.to_ascii_lowercase())
            .collect();
        assert_eq!(never_hide, EXCLUDED_GAME_AND_HOST_EXES);
    }

    #[test]
    fn windows_arg_quoting_follows_crt_rules() {
        assert_eq!(join_windows_args::<&str>(&[]), "");
        assert_eq!(join_windows_args(&["-popupwindow"]), "-popupwindow");
        assert_eq!(
            join_windows_args(&["-screen-width", "1920", "a b", ""]),
            r#"-screen-width 1920 "a b" """#
        );
        assert_eq!(join_windows_args(&[r#"x"y"#]), r#""x\"y""#);
        assert_eq!(join_windows_args(&[r"C:\dir with space\"]), r#""C:\dir with space\\""#);
        assert_eq!(join_windows_args(&[r#"a\"b"#]), r#""a\\\"b""#);
        assert_eq!(join_windows_args(&[r"C:\no\spaces\"]), r"C:\no\spaces\");
    }

    #[cfg(windows)]
    #[test]
    fn windows_arg_quoting_round_trips_through_command_line_to_argv() {
        use std::ffi::c_void;
        #[link(name = "shell32")]
        unsafe extern "system" {
            fn CommandLineToArgvW(cmd_line: *const u16, num_args: *mut i32) -> *mut *mut u16;
        }
        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn LocalFree(mem: *mut c_void) -> *mut c_void;
        }
        let args = [
            "plain",
            "with space",
            "",
            r#"quote"inside"#,
            r"trailing\",
            r"C:\dir with space\",
            r#"back\\"slash"#,
            "tab\there",
            "ünïcødé ’q’",
            "-ArgumentList",
        ];
        let cmd = format!("prog.exe {}", join_windows_args(&args));
        let wide_cmd = to_wide_null(&cmd);
        let mut argc = 0i32;
        let argv = unsafe { CommandLineToArgvW(wide_cmd.as_ptr(), &mut argc) };
        assert!(!argv.is_null());
        let parsed: Vec<String> = (0..argc as usize)
            .map(|i| unsafe {
                let p = *argv.add(i);
                let mut len = 0;
                while *p.add(len) != 0 {
                    len += 1;
                }
                String::from_utf16_lossy(std::slice::from_raw_parts(p, len))
            })
            .collect();
        unsafe {
            LocalFree(argv.cast());
        }
        assert_eq!(parsed[0], "prog.exe");
        assert_eq!(&parsed[1..], &args.map(String::from)[..], "cmd: {cmd}");
    }

    fn synthetic_bgra(width: u32, height: u32) -> Vec<u8> {
        let mut buf = Vec::with_capacity((width * height * 4) as usize);
        for y in 0..height {
            for x in 0..width {
                buf.extend_from_slice(&[(x % 256) as u8, (y % 256) as u8, ((x + y) % 256) as u8, 0]);
            }
        }
        buf
    }

    #[test]
    fn bgra_frame_downscales_and_encodes_as_jpeg() {
        let bgra = synthetic_bgra(2000, 1000);
        let jpeg = encode_bgra_as_jpeg(&bgra, 2000, 1000, PEEK_MAX_WIDTH, PEEK_JPEG_QUALITY).unwrap();
        assert_eq!(&jpeg[..3], &[0xFF, 0xD8, 0xFF], "JPEG SOI + marker");
        assert_eq!(&jpeg[jpeg.len() - 2..], &[0xFF, 0xD9], "JPEG EOI");
        let decoded =
            image::load_from_memory_with_format(&jpeg, image::ImageFormat::Jpeg).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (1440, 720));

        // Narrower than the cap: kept at native size.
        let small = encode_bgra_as_jpeg(&synthetic_bgra(320, 200), 320, 200, PEEK_MAX_WIDTH, 78).unwrap();
        let decoded = image::load_from_memory_with_format(&small, image::ImageFormat::Jpeg).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (320, 200));

        let url = jpeg_data_url(&small);
        assert!(url.starts_with("data:image/jpeg;base64,/9j/"), "{}", &url[..40]);
    }

    #[test]
    fn bgra_channel_order_becomes_rgb() {
        // Pure blue in BGRA (B=255, G=0, R=0) must come back blue, not red.
        let bgra: Vec<u8> = std::iter::repeat_n([255u8, 0, 0, 0], 64 * 64).flatten().collect();
        let jpeg = encode_bgra_as_jpeg(&bgra, 64, 64, PEEK_MAX_WIDTH, 95).unwrap();
        let rgb = image::load_from_memory_with_format(&jpeg, image::ImageFormat::Jpeg)
            .unwrap()
            .to_rgb8();
        let px = rgb.get_pixel(32, 32);
        assert!(px[2] > 200 && px[0] < 40 && px[1] < 40, "expected blue, got {px:?}");
    }

    fn bgra_from_rgb(pixels: &[[u8; 3]]) -> Vec<u8> {
        pixels.iter().flat_map(|&[r, g, b]| [b, g, r, 0]).collect()
    }

    #[test]
    fn area_downscale_is_exact_for_flat_colour_and_whole_blocks() {
        // A flat colour survives any ratio exactly (weights sum to exactly one).
        for (sw, sh, dw, dh) in [(2560, 1440, 1440, 810), (3440, 1440, 1440, 603), (7, 5, 3, 2)] {
            let src = bgra_from_rgb(&vec![[10, 200, 30]; (sw * sh) as usize]);
            let out = downscale_bgra_to_rgb(&src, sw, sh, dw, dh);
            assert_eq!(out.len(), (dw * dh * 3) as usize);
            assert!(out.chunks_exact(3).all(|p| p == [10, 200, 30]), "{sw}x{sh}->{dw}x{dh}");
        }
        // 2x2 blocks average exactly: 4x2 -> 2x1.
        let src = bgra_from_rgb(&[
            [0, 0, 0], [100, 0, 0], [200, 0, 0], [40, 0, 0],
            [0, 0, 0], [100, 0, 0], [200, 0, 0], [40, 0, 0],
        ]);
        let out = downscale_bgra_to_rgb(&src, 4, 2, 2, 1);
        assert_eq!(out, vec![50, 0, 0, 120, 0, 0]);
    }

    #[test]
    fn area_downscale_weights_fractional_coverage() {
        // 3 -> 2: out0 = (0*1 + 90*0.5)/1.5 = 30, out1 = (90*0.5 + 180*1)/1.5 = 150.
        let src = bgra_from_rgb(&[[0, 0, 0], [90, 0, 0], [180, 0, 0]]);
        let out = downscale_bgra_to_rgb(&src, 3, 1, 2, 1);
        assert!((i32::from(out[0]) - 30).abs() <= 1, "{out:?}");
        assert!((i32::from(out[3]) - 150).abs() <= 1, "{out:?}");
        // Channels stay in place (BGRA in, RGB out).
        let src = bgra_from_rgb(&[[1, 2, 3], [5, 6, 7]]);
        assert_eq!(downscale_bgra_to_rgb(&src, 2, 1, 1, 1), vec![3, 4, 5]);
    }

    #[test]
    fn bgra_encode_rejects_bad_frames() {
        assert!(encode_bgra_as_jpeg(&[], 0, 10, 1440, 78).is_err());
        assert!(encode_bgra_as_jpeg(&[0u8; 15], 2, 2, 1440, 78).is_err());
    }

    #[test]
    fn scaled_height_rounds_like_powershell_int_cast() {
        assert_eq!(scaled_height(2560, 1440, 1440), 810);
        assert_eq!(scaled_height(3840, 2160, 1440), 810);
        assert_eq!(scaled_height(3440, 1440, 1440), 603); // 602.79 rounds up
        assert_eq!(scaled_height(1920, 1080, 1440), 810);
        assert_eq!(scaled_height(100_000, 1, 1440), 1);
    }

    fn row(pid: u32, ppid: u32, excluded: bool, bot_exe: bool) -> ProcRow {
        ProcRow { pid, ppid, excluded, bot_exe }
    }

    fn load(scratch: &mut TargetScratch, rows: &[ProcRow]) {
        scratch.begin_snapshot();
        for r in rows {
            scratch.push(*r);
        }
    }

    #[test]
    fn hider_targets_descendants_and_bot_exes_but_prunes_excluded_subtrees() {
        let rows = [
            row(4, 0, false, false),
            row(100, 4, false, false),   // root: the runner (never a target itself)
            row(200, 100, false, false), // bot launcher
            row(210, 200, false, false), // bot worker
            row(300, 200, true, false),  // game: excluded
            row(310, 300, false, false), // under the game: pruned
            row(900, 4, false, true),    // known bot exe elsewhere
            row(901, 4, true, true),     // bot-exe name but excluded
            row(950, 4, false, false),   // unrelated
        ];
        let mut scratch = TargetScratch::default();
        load(&mut scratch, &rows);
        scratch.resolve_targets(100);
        let mut targets: Vec<u32> = scratch.targets.iter().copied().collect();
        targets.sort_unstable();
        assert_eq!(targets, vec![200, 210, 900]);
        assert!(scratch.known.contains(&950) && scratch.known.contains(&310));

        // Re-running on the same input reuses every buffer: no reallocation.
        let caps = (
            scratch.rows.capacity(),
            scratch.known.capacity(),
            scratch.targets.capacity(),
            scratch.seen.capacity(),
            scratch.queue.capacity(),
        );
        for _ in 0..3 {
            load(&mut scratch, &rows);
            scratch.resolve_targets(100);
        }
        assert_eq!(
            caps,
            (
                scratch.rows.capacity(),
                scratch.known.capacity(),
                scratch.targets.capacity(),
                scratch.seen.capacity(),
                scratch.queue.capacity(),
            )
        );

        // No root (pid 0): only the standalone bot exe.
        load(&mut scratch, &rows);
        scratch.resolve_targets(0);
        assert_eq!(scratch.targets.iter().copied().collect::<Vec<_>>(), vec![900]);
    }

    #[test]
    fn run_as_error_messages_are_user_facing() {
        assert!(RunAsError::Cancelled.to_string().contains("cancelled"));
        assert!(!RunAsError::Failed { code: 2 }.to_string().is_empty());
        let r = ProcessRef { name: "BetterGI".into(), pid: 42 };
        assert_eq!(r.to_string(), "BetterGI (PID 42)");
    }

    #[cfg(windows)]
    #[test]
    fn ffi_struct_layouts_match_the_windows_abi() {
        use std::mem::size_of;
        assert_eq!(size_of::<sys::BitmapInfoHeader>(), 40);
        assert_eq!(size_of::<sys::Guid>(), 16);
        #[cfg(target_pointer_width = "64")]
        {
            assert_eq!(size_of::<sys::ShellExecuteInfoW>(), 112);
            assert_eq!(size_of::<sys::Msg>(), 48);
            assert_eq!(size_of::<sys::Variant>(), 24);
        }
        #[cfg(target_pointer_width = "32")]
        {
            assert_eq!(size_of::<sys::ShellExecuteInfoW>(), 60);
            assert_eq!(size_of::<sys::Msg>(), 28);
            assert_eq!(size_of::<sys::Variant>(), 16);
        }
    }

    /// The non-elevated twin of the `runas` path ("open" verb, no UAC): wait + exit code +
    /// working directory with a space and a smart quote all round-trip.
    #[cfg(windows)]
    #[test]
    fn shell_execute_waits_and_returns_exit_code() {
        let dir = std::env::temp_dir().join(format!("halcyon shex \u{2019}q {}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let cmd = std::env::var("ComSpec").unwrap_or_else(|_| r"C:\Windows\System32\cmd.exe".into());
        let marker = "halcyon_shex_marker.txt";
        let res = sys::shell_execute(
            "open",
            std::path::Path::new(&cmd),
            Some(&format!("/d /c \"echo ok> {marker} & exit 7\"")),
            Some(&dir),
            sys::SW_HIDE,
            true,
        );
        let wrote = dir.join(marker).is_file();
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(res, Ok(Some(7)));
        assert!(wrote, "process did not start in the requested working directory");
    }

    #[cfg(windows)]
    #[test]
    fn shell_execute_reports_launch_failure_without_ui() {
        let missing = std::env::temp_dir().join("halcyon_definitely_missing_9f3e.exe");
        let res = sys::shell_execute("open", &missing, None, None, sys::SW_HIDE, true);
        assert!(
            matches!(res, Err(RunAsError::Failed { code }) if code != 0),
            "{res:?}"
        );
    }

    /// Sleeps when spawned as a cleanup probe; a no-op otherwise.
    #[test]
    #[ignore = "helper process for native_cleanup_terminates_matches_but_never_itself"]
    fn cleanup_probe_child_sleep() {
        if std::env::var_os("HALCYON_CLEANUP_PROBE").is_some() {
            std::thread::sleep(std::time::Duration::from_secs(30));
        }
    }

    #[test]
    fn cleanup_match_skips_self_pid_zero_and_protected_names() {
        let own = 4242;
        let stems = GLOBAL_CLEANUP_PROCS;
        let bettergi_idx = stems.iter().position(|s| s.eq_ignore_ascii_case("BetterGI")).unwrap();
        let m7a_idx = stems
            .iter()
            .position(|s| s.eq_ignore_ascii_case("March7th Assistant"))
            .unwrap();
        assert_eq!(
            cleanup_match(77, &wide("BetterGI.exe"), own, stems, PROTECTED_PROCS),
            Some((bettergi_idx, "BetterGI".to_string()))
        );
        assert_eq!(
            cleanup_match(78, &wide("march7th assistant.EXE"), own, stems, PROTECTED_PROCS),
            Some((m7a_idx, "march7th assistant".to_string()))
        );
        // Our own PID is never a match, whatever its name.
        assert_eq!(cleanup_match(own, &wide("BetterGI.exe"), own, stems, PROTECTED_PROCS), None);
        assert_eq!(cleanup_match(0, &wide("BetterGI.exe"), own, stems, PROTECTED_PROCS), None);
        // Protected wins over listed.
        assert_eq!(cleanup_match(79, &wide("BetterGI.exe"), own, stems, &["bettergi"]), None);
        assert_eq!(cleanup_match(80, &wide("Halcyon.exe"), own, &["Halcyon"], PROTECTED_PROCS), None);
        // Exact names only.
        assert_eq!(cleanup_match(81, &wide("MaaEndHelper.exe"), own, stems, PROTECTED_PROCS), None);
        assert_eq!(cleanup_match(82, &wide("explorer.exe"), own, stems, PROTECTED_PROCS), None);
    }

    /// Spawns a uniquely named copy of this test binary (so no other process on the machine
    /// — a parallel `cargo test`, a real game or bot — can share its name), then cleans up by
    /// that name: the child must be terminated and reaped promptly, and we must survive.
    #[cfg(windows)]
    #[test]
    fn native_cleanup_terminates_matches_but_never_itself() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .subsec_nanos();
        let stem = format!("halcyon_cleanup_probe_{}_{nanos}", std::process::id());
        let exe = std::env::temp_dir().join(format!("{stem}.exe"));
        std::fs::copy(std::env::current_exe().unwrap(), &exe).unwrap();
        struct RemoveOnDrop(std::path::PathBuf);
        impl Drop for RemoveOnDrop {
            fn drop(&mut self) {
                for _ in 0..20 {
                    if std::fs::remove_file(&self.0).is_ok() || !self.0.exists() {
                        return;
                    }
                    std::thread::sleep(std::time::Duration::from_millis(50));
                }
            }
        }
        let _cleanup = RemoveOnDrop(exe.clone());
        let mut child = std::process::Command::new(&exe)
            .args([
                "win32_native::tests::cleanup_probe_child_sleep",
                "--exact",
                "--ignored",
                "--nocapture",
            ])
            .env("HALCYON_CLEANUP_PROBE", "1")
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .unwrap();
        std::thread::sleep(std::time::Duration::from_millis(300));

        // Protected names are skipped even when listed.
        let protected = terminate_processes_by_stem(&[stem.as_str()], &[stem.as_str()]).unwrap();
        assert!(protected.stopped.is_empty() && protected.denied.is_empty());
        assert!(child.try_wait().unwrap().is_none(), "protected child was terminated");

        let started = std::time::Instant::now();
        let report = terminate_processes_by_stem(&[stem.as_str()], PROTECTED_PROCS).unwrap();
        let own = std::process::id();
        assert!(report.stopped.iter().all(|p| p.pid != own) && report.denied.iter().all(|p| p.pid != own));
        assert!(
            report.stopped.iter().any(|p| p.pid == child.id()),
            "child not stopped: {report:?}"
        );
        let status = child.wait().unwrap();
        assert_eq!(status.code(), Some(1));
        assert!(started.elapsed() < std::time::Duration::from_secs(3));
    }

    /// The hider's wake mechanism: an out-of-context `EVENT_OBJECT_SHOW` hook must wake
    /// `MsgWaitForMultipleObjectsEx` and be dispatched long before the fallback timeout.
    #[cfg(windows)]
    #[test]
    fn object_show_hook_wakes_the_message_wait() {
        use std::ffi::c_void;
        use std::sync::atomic::{AtomicIsize, Ordering};
        use std::time::{Duration, Instant};

        static TARGET: AtomicIsize = AtomicIsize::new(0);
        static SEEN: AtomicIsize = AtomicIsize::new(0);

        unsafe extern "system" fn record(
            _hook: sys::Handle,
            event: u32,
            hwnd: sys::Hwnd,
            id_object: i32,
            id_child: i32,
            _thread: u32,
            _time: u32,
        ) {
            if event == sys::EVENT_OBJECT_SHOW
                && id_object == sys::OBJID_WINDOW
                && id_child == sys::CHILDID_SELF
                && hwnd as isize == TARGET.load(Ordering::SeqCst)
            {
                SEEN.store(hwnd as isize, Ordering::SeqCst);
            }
        }

        #[link(name = "user32")]
        unsafe extern "system" {
            fn CreateWindowExW(
                ex_style: u32,
                class_name: *const u16,
                window_name: *const u16,
                style: u32,
                x: i32,
                y: i32,
                w: i32,
                h: i32,
                parent: *mut c_void,
                menu: *mut c_void,
                instance: *mut c_void,
                param: *mut c_void,
            ) -> *mut c_void;
            fn ShowWindow(hwnd: *mut c_void, cmd: i32) -> i32;
            fn DestroyWindow(hwnd: *mut c_void) -> i32;
        }

        let (ready_tx, ready_rx) = std::sync::mpsc::channel::<()>();
        let (go_tx, go_rx) = std::sync::mpsc::channel::<isize>();
        let waiter = std::thread::spawn(move || {
            let mut msg = sys::Msg::zeroed();
            unsafe {
                sys::PeekMessageW(&mut msg, std::ptr::null_mut(), sys::WM_USER, sys::WM_USER, sys::PM_NOREMOVE);
            }
            // Same-process events are needed here, so no WINEVENT_SKIPOWNPROCESS.
            let hook = sys::WinEventHook::install_object_show(record, false).expect("hook installs");
            ready_tx.send(()).unwrap();
            let target = go_rx.recv().unwrap();
            let started = Instant::now();
            while SEEN.load(Ordering::SeqCst) != target && started.elapsed() < Duration::from_secs(5) {
                unsafe {
                    sys::MsgWaitForMultipleObjectsEx(0, std::ptr::null(), 5000, sys::QS_ALLINPUT, sys::MWMO_INPUTAVAILABLE);
                    while sys::PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, sys::PM_REMOVE) != 0 {
                        sys::TranslateMessage(&msg);
                        sys::DispatchMessageW(&msg);
                    }
                }
            }
            drop(hook);
            (SEEN.load(Ordering::SeqCst) == target, started.elapsed())
        });
        ready_rx.recv().unwrap();

        const WS_POPUP: u32 = 0x8000_0000;
        const WS_EX_TOOLWINDOW: u32 = 0x0000_0080;
        const WS_EX_NOACTIVATE: u32 = 0x0800_0000;
        const SW_SHOWNOACTIVATE: i32 = 4;
        let class = to_wide_null("STATIC");
        let title = to_wide_null("halcyon-hook-probe");
        let hwnd = unsafe {
            CreateWindowExW(
                WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                class.as_ptr(),
                title.as_ptr(),
                WS_POPUP,
                -32000,
                -32000,
                1,
                1,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            )
        };
        assert!(!hwnd.is_null());
        TARGET.store(hwnd as isize, Ordering::SeqCst);
        go_tx.send(hwnd as isize).unwrap();
        unsafe {
            ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        }
        let (seen, elapsed) = waiter.join().unwrap();
        unsafe {
            DestroyWindow(hwnd);
        }
        assert!(seen, "EVENT_OBJECT_SHOW never delivered");
        assert!(elapsed < Duration::from_millis(400), "woke late: {elapsed:?}");
    }

    /// Spawn → drop must join promptly via WM_QUIT (well under the 450 ms fallback sweep).
    #[cfg(windows)]
    #[test]
    fn bot_window_hider_stops_promptly_and_joins() {
        let hider = spawn_bot_window_hider(u32::MAX - 7, &["halcyon-no-such-bot.exe"], &[]).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(120));
        let started = std::time::Instant::now();
        drop(hider);
        let elapsed = started.elapsed();
        assert!(elapsed < std::time::Duration::from_millis(400), "drop took {elapsed:?}");
    }

    #[cfg(windows)]
    mod probe_window {
        use std::ffi::c_void;

        #[link(name = "user32")]
        unsafe extern "system" {
            fn CreateWindowExW(
                ex_style: u32,
                class_name: *const u16,
                window_name: *const u16,
                style: u32,
                x: i32,
                y: i32,
                w: i32,
                h: i32,
                parent: *mut c_void,
                menu: *mut c_void,
                instance: *mut c_void,
                param: *mut c_void,
            ) -> *mut c_void;
            fn ShowWindow(hwnd: *mut c_void, cmd: i32) -> i32;
            pub fn DestroyWindow(hwnd: *mut c_void) -> i32;
            pub fn IsWindowVisible(hwnd: *mut c_void) -> i32;
        }

        /// A 1x1 off-screen, non-activating tool window: harmless to show in tests.
        pub fn create(show: bool) -> *mut c_void {
            const WS_POPUP: u32 = 0x8000_0000;
            const WS_EX_TOOLWINDOW: u32 = 0x0000_0080;
            const WS_EX_NOACTIVATE: u32 = 0x0800_0000;
            const SW_SHOWNOACTIVATE: i32 = 4;
            let class = super::to_wide_null("STATIC");
            let title = super::to_wide_null("halcyon-hider-probe");
            let hwnd = unsafe {
                CreateWindowExW(
                    WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                    class.as_ptr(),
                    title.as_ptr(),
                    WS_POPUP,
                    -32000,
                    -32000,
                    1,
                    1,
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                )
            };
            assert!(!hwnd.is_null(), "CreateWindowExW failed");
            if show {
                unsafe {
                    ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                }
            }
            hwnd
        }
    }

    /// Child half of `hider_hides_a_new_descendant_window_via_the_event_path`: shows a
    /// window, prints its handle, then pumps messages (ShowWindowAsync is applied by the
    /// owning thread) until killed.
    #[cfg(windows)]
    #[test]
    #[ignore = "helper process for hider_hides_a_new_descendant_window_via_the_event_path"]
    fn hider_probe_child_window() {
        if std::env::var_os("HALCYON_HIDER_PROBE").is_none() {
            return;
        }
        use std::io::Write;
        let hwnd = probe_window::create(true);
        println!("HWND={}", hwnd as isize);
        let _ = std::io::stdout().flush();
        let mut msg = sys::Msg::zeroed();
        let started = std::time::Instant::now();
        while started.elapsed() < std::time::Duration::from_secs(10) {
            unsafe {
                sys::MsgWaitForMultipleObjectsEx(0, std::ptr::null(), 100, sys::QS_ALLINPUT, sys::MWMO_INPUTAVAILABLE);
                while sys::PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, sys::PM_REMOVE) != 0 {
                    sys::TranslateMessage(&msg);
                    sys::DispatchMessageW(&msg);
                }
            }
        }
        unsafe {
            probe_window::DestroyWindow(hwnd);
        }
    }

    /// End to end: with the hider rooted at this process, a descendant process that starts
    /// *after* the hider (unknown PID → dirty → coalesced re-snapshot) and shows a window
    /// gets it hidden well before the 450 ms fallback sweep could have done it.
    #[cfg(windows)]
    #[test]
    fn hider_hides_a_new_descendant_window_via_the_event_path() {
        use std::io::BufRead;
        use std::time::{Duration, Instant};
        let hider = spawn_bot_window_hider(std::process::id(), &[], &[]).unwrap();
        std::thread::sleep(Duration::from_millis(80)); // initial sweep done
        let mut child = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "win32_native::tests::hider_probe_child_window",
                "--exact",
                "--ignored",
                "--nocapture",
                "--test-threads=1",
            ])
            .env("HALCYON_HIDER_PROBE", "1")
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::null())
            .spawn()
            .unwrap();
        let stdout = child.stdout.take().unwrap();
        let mut hwnd: isize = 0;
        for line in std::io::BufReader::new(stdout).lines().map_while(Result::ok) {
            // The harness may prefix the line with "test <name> ... ".
            if let Some(pos) = line.find("HWND=") {
                let digits: String = line[pos + 5..]
                    .chars()
                    .take_while(|c| c.is_ascii_digit() || *c == '-')
                    .collect();
                hwnd = digits.parse().unwrap();
                break;
            }
        }
        let shown_at = Instant::now();
        assert_ne!(hwnd, 0, "child never reported its window");
        let mut hidden_after = None;
        while shown_at.elapsed() < Duration::from_secs(2) {
            if unsafe { probe_window::IsWindowVisible(hwnd as *mut std::ffi::c_void) } == 0 {
                hidden_after = Some(shown_at.elapsed());
                break;
            }
            std::thread::sleep(Duration::from_millis(2));
        }
        drop(hider);
        let _ = child.kill();
        let _ = child.wait();
        let hidden_after = hidden_after.expect("descendant window was never hidden");
        println!("descendant window hidden {hidden_after:?} after it was shown");
        assert!(
            hidden_after < Duration::from_millis(150),
            "hidden only after {hidden_after:?} (fallback-sweep speed, not event-driven)"
        );
    }

    #[cfg(windows)]
    #[test]
    fn com_task_scheduler_returns_none_quickly_for_nonexistent_task() {
        // Warm COM/taskschd.dll on this thread once, then measure the steady-state probe.
        let first = query_scheduled_task_xml_com("HalcyonNonExistentComProbe_99999");
        assert_eq!(first, Ok(None));

        let started = std::time::Instant::now();
        let res = query_scheduled_task_xml_com("HalcyonNonExistentComProbe_99999");
        let elapsed = started.elapsed();
        assert_eq!(res, Ok(None));
        assert!(
            elapsed < std::time::Duration::from_millis(50),
            "COM nonexistent task probe took {elapsed:?} (expected <50ms)"
        );

        // Missing nested subfolder must also map ERROR_PATH_NOT_FOUND -> Ok(None).
        let nested = query_scheduled_task_xml_com(
            r"\HalcyonNonExistentFolder_99999\HalcyonNonExistentComProbe_99999",
        );
        assert_eq!(nested, Ok(None));
    }

    #[cfg(windows)]
    #[test]
    fn com_task_scheduler_queries_real_windows_task_and_matches_schtasks() {
        // Built-in Windows tasks readable without elevation across Windows 10/11.
        let candidates = [
            r"\Microsoft\Windows\Time Synchronization\SynchronizeTime",
            r"\Microsoft\Windows\Defrag\ScheduledDefrag",
            r"\Microsoft\Windows\Windows Error Reporting\QueueReporting",
        ];

        let mut matched_any = false;
        for task in candidates {
            let cli = std::process::Command::new("schtasks.exe")
                .args(["/Query", "/TN", task, "/XML"])
                .output()
                .expect("schtasks.exe runnable");
            if !cli.status.success() {
                continue;
            }
            let cli_xml = String::from_utf8_lossy(&cli.stdout).to_string();
            let com_xml = query_scheduled_task_xml_com(task)
                .unwrap_or_else(|e| panic!("COM query failed for {task}: {e}"))
                .unwrap_or_else(|| panic!("COM returned None for existing task {task}"));

            // Relative path (without leading backslash) must resolve identically from root `\`.
            let rel_task = task.trim_start_matches('\\');
            let rel_xml = query_scheduled_task_xml_com(rel_task)
                .unwrap_or_else(|e| panic!("COM query failed for {rel_task}: {e}"))
                .unwrap_or_else(|| panic!("COM returned None for relative path {rel_task}"));
            assert_eq!(rel_xml, com_xml);

            assert!(
                com_xml.contains("<Task") && com_xml.contains("</Task>"),
                "unexpected COM XML for {task}: {com_xml}"
            );
            assert_eq!(
                crate::bot_config::is_task_xml_enabled(&com_xml),
                crate::bot_config::is_task_xml_enabled(&cli_xml),
                "enabled state mismatch between COM and schtasks.exe for {task}"
            );

            // Also verify STA-initialized thread handles RPC_E_CHANGED_MODE safely.
            let task_owned = task.to_string();
            let sta_res = std::thread::spawn(move || {
                // Initialize STA first so ComInitGuard::init_mta hits RPC_E_CHANGED_MODE.
                #[link(name = "ole32")]
                unsafe extern "system" {
                    fn CoInitializeEx(reserved: *mut std::ffi::c_void, co_init: u32) -> i32;
                    fn CoUninitialize();
                }
                let hr = unsafe { CoInitializeEx(std::ptr::null_mut(), 0x2) };
                let out = query_scheduled_task_xml_com(&task_owned);
                if hr >= 0 {
                    unsafe { CoUninitialize() };
                }
                out
            })
            .join()
            .expect("STA test thread joined");
            let sta_xml = sta_res
                .expect("COM query on STA thread succeeded")
                .expect("STA thread found existing task");
            assert_eq!(sta_xml, com_xml);

            matched_any = true;
            break;
        }
        assert!(
            matched_any,
            "none of the standard built-in Windows tasks were readable via schtasks.exe"
        );
    }

    #[cfg(windows)]
    #[test]
    fn awake_guard_acquires_nests_and_releases_cleanly_on_worker_thread() {
        std::thread::spawn(|| {
            let outer = AwakeGuard::acquire();
            assert!(outer.is_active(), "outer AwakeGuard must activate on Windows");
            {
                let inner = AwakeGuard::acquire();
                assert!(inner.is_active(), "nested AwakeGuard must activate cleanly");
            }
            // Dropping inner must not prematurely clear ES_CONTINUOUS; re-acquiring still works.
            let third = AwakeGuard::acquire();
            assert!(third.is_active());
            drop(third);
            drop(outer);
        })
        .join()
        .expect("awake guard test thread joined");
    }

    #[test]
    fn tray_callback_lparam_classification_handles_legacy_and_v4_notifications() {
        // Legacy NOTIFYICONDATAW (uVersion == 0): raw WM_* messages in lparam
        assert_eq!(
            classify_tray_callback_lparam(0x0202), // WM_LBUTTONUP
            Some(TrayCallbackAction::OpenWindow)
        );
        assert_eq!(
            classify_tray_callback_lparam(0x0203), // WM_LBUTTONDBLCLK
            Some(TrayCallbackAction::OpenWindow)
        );
        assert_eq!(
            classify_tray_callback_lparam(0x0400), // NIN_SELECT
            Some(TrayCallbackAction::OpenWindow)
        );
        assert_eq!(
            classify_tray_callback_lparam(0x0401), // NIN_KEYSELECT
            Some(TrayCallbackAction::OpenWindow)
        );
        assert_eq!(
            classify_tray_callback_lparam(0x0205), // WM_RBUTTONUP
            Some(TrayCallbackAction::ShowContextMenu)
        );
        assert_eq!(
            classify_tray_callback_lparam(0x007B), // WM_CONTEXTMENU
            Some(TrayCallbackAction::ShowContextMenu)
        );

        // NOTIFYICON_VERSION_4: HIWORD holds icon id, LOWORD holds event id
        let v4_right_up = ((42usize << 16) | 0x0205) as isize;
        let v4_context = ((7usize << 16) | 0x007B) as isize;
        let v4_left_up = ((99usize << 16) | 0x0202) as isize;
        assert_eq!(
            classify_tray_callback_lparam(v4_right_up),
            Some(TrayCallbackAction::ShowContextMenu)
        );
        assert_eq!(
            classify_tray_callback_lparam(v4_context),
            Some(TrayCallbackAction::ShowContextMenu)
        );
        assert_eq!(
            classify_tray_callback_lparam(v4_left_up),
            Some(TrayCallbackAction::OpenWindow)
        );

        // Non-activating mouse messages pass through untouched
        for ignored in [0x0000isize, 0x0200, 0x0201, 0x0204, 0x0207, 0x0208] {
            assert_eq!(
                classify_tray_callback_lparam(ignored),
                None,
                "expected lparam 0x{ignored:X} to be ignored"
            );
        }
    }

    #[test]
    fn tray_menu_action_maps_win32_commands_and_tauri_menu_ids() {
        assert_eq!(TrayMenuAction::from_command_id(TRAY_CMD_OPEN), Some(TrayMenuAction::Open));
        assert_eq!(
            TrayMenuAction::from_command_id(TRAY_CMD_RUN_ALL),
            Some(TrayMenuAction::RunAll)
        );
        assert_eq!(TrayMenuAction::from_command_id(TRAY_CMD_QUIT), Some(TrayMenuAction::Quit));
        assert_eq!(TrayMenuAction::from_command_id(0), None);
        assert_eq!(TrayMenuAction::from_command_id(9999), None);

        assert_eq!(TrayMenuAction::from_menu_id("show"), Some(TrayMenuAction::Open));
        assert_eq!(TrayMenuAction::from_menu_id("run_all"), Some(TrayMenuAction::RunAll));
        assert_eq!(TrayMenuAction::from_menu_id("quit"), Some(TrayMenuAction::Quit));
        assert_eq!(TrayMenuAction::from_menu_id("unknown"), None);
        assert_eq!(TrayMenuAction::from_menu_id(""), None);
    }

    #[cfg(windows)]
    #[test]
    fn win32_tray_popup_menu_contains_expected_items_and_default_action() {
        #[link(name = "user32")]
        unsafe extern "system" {
            fn GetMenuItemCount(h_menu: sys::Hmenu) -> i32;
            fn GetMenuItemID(h_menu: sys::Hmenu, n_pos: i32) -> u32;
            fn GetMenuDefaultItem(h_menu: sys::Hmenu, f_by_pos: u32, gmdi_flags: u32) -> u32;
        }

        let menu = sys::OwnedMenu::create_tray_popup().expect("CreatePopupMenu succeeded");
        let raw = menu.as_raw();
        // Open Halcyon, Run all dailies, separator, Quit Halcyon
        assert_eq!(unsafe { GetMenuItemCount(raw) }, 4);
        assert_eq!(unsafe { GetMenuItemID(raw, 0) }, TRAY_CMD_OPEN);
        assert_eq!(unsafe { GetMenuItemID(raw, 1) }, TRAY_CMD_RUN_ALL);
        assert_eq!(unsafe { GetMenuItemID(raw, 2) }, 0); // separator
        assert_eq!(unsafe { GetMenuItemID(raw, 3) }, TRAY_CMD_QUIT);
        assert_eq!(unsafe { GetMenuDefaultItem(raw, 0, 0) }, TRAY_CMD_OPEN);
        drop(menu);
    }

    #[cfg(windows)]
    #[test]
    fn win32_tray_hook_dispatches_open_events_and_cleans_up_on_ncdestroy() {
        use std::sync::{
            atomic::{AtomicBool, AtomicUsize, Ordering},
            Arc,
        };

        #[link(name = "user32")]
        unsafe extern "system" {
            fn SendMessageW(hwnd: *mut std::ffi::c_void, msg: u32, w: usize, l: isize) -> isize;
        }

        struct DropFlag(Arc<AtomicBool>);
        impl Drop for DropFlag {
            fn drop(&mut self) {
                self.0.store(true, Ordering::SeqCst);
            }
        }

        // Rejects null handles cleanly.
        assert!(!install_tray_window_hook(0, Box::new(|_| {})));
        assert!(!bring_hwnd_to_foreground(0));

        let hwnd = probe_window::create(false);
        let open_count = Arc::new(AtomicUsize::new(0));
        let dropped = Arc::new(AtomicBool::new(false));

        let open_count_cb = Arc::clone(&open_count);
        let drop_flag = DropFlag(Arc::clone(&dropped));
        assert!(install_tray_window_hook(
            hwnd as isize,
            Box::new(move |action| {
                let _keep = &drop_flag;
                if action == TrayMenuAction::Open {
                    open_count_cb.fetch_add(1, Ordering::SeqCst);
                }
            }),
        ));

        unsafe {
            // Left-click release, double-click, and keyboard select all trigger OpenWindow
            SendMessageW(hwnd, WM_USER_TRAYICON, 0, 0x0202); // WM_LBUTTONUP
            SendMessageW(hwnd, WM_USER_TRAYICON, 0, 0x0203); // WM_LBUTTONDBLCLK
            SendMessageW(hwnd, WM_USER_TRAYICON, 0, 0x0400); // NIN_SELECT
            SendMessageW(hwnd, WM_USER_TRAYICON, 0, 0x0401); // NIN_KEYSELECT
            // Hover / button-down must NOT trigger OpenWindow
            SendMessageW(hwnd, WM_USER_TRAYICON, 0, 0x0200); // WM_MOUSEMOVE
            SendMessageW(hwnd, WM_USER_TRAYICON, 0, 0x0201); // WM_LBUTTONDOWN
        }
        assert_eq!(open_count.load(Ordering::SeqCst), 4);
        assert!(!dropped.load(Ordering::SeqCst));

        // Destroying the window triggers WM_NCDESTROY, removing the subclass and dropping state.
        unsafe {
            probe_window::DestroyWindow(hwnd);
        }
        assert!(
            dropped.load(Ordering::SeqCst),
            "TrayHookState must be freed on WM_NCDESTROY"
        );
    }
}
