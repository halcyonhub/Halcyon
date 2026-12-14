//! Multi-source Windows game & emulator auto-detection.
//!
//! Resolution order for each game (first existing `.exe` wins):
//! 1. First-party launcher registry keys (HoYoPlay `HKCU`/`HKLM` `Cognosphere\HYP` & `miHoYo\HYP`)
//! 2. Windows Uninstall registry (`HKLM` 64-bit, `HKLM` WOW6432Node, `HKCU` — covers HoYoPlay,
//!    GRYPHLINK/Endfield, Arknights, NIKKE, Wuthering Waves, Morimens, MuMu/BlueStacks/LDPlayer/Nox)
//! 3. Steam `libraryfolders.vdf` (from Steam registry path)
//! 4. Epic Games Launcher manifests (`C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests\*.item`)
//! 5. Collapse Launcher `config.ini` (`GameFolder`)
//! 6. Windows `HKCU\Software\Microsoft\DirectX\UserGpuPreferences` (catches custom folders for
//!    previously launched games)
//! 7. Dynamic logical-drive probe across all mounted drives (`C:`–`Z:`)
//!
//! All Windows Registry & drive enumeration uses zero-spawn native Win32 FFI (`advapi32` /
//! `kernel32`) and completes in a few milliseconds. Results are cached briefly (30 s TTL,
//! invalidated on `paths_config_generation` bump) for repeated `scan_environment` calls while
//! explicit `auto_detect_paths` runs a fresh uncached pass.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use crate::setup_manager::{paths_config_generation, FGO_EMULATOR_CANDIDATES, GAME_EXE_PROBES};

/* ===========================
   NATIVE WIN32 REGISTRY + DRIVES FFI
=========================== */

#[cfg(windows)]
mod win_api {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    pub type HKEY = *mut std::ffi::c_void;
    pub const HKEY_CURRENT_USER: HKEY = 0x8000_0001usize as HKEY;
    pub const HKEY_LOCAL_MACHINE: HKEY = 0x8000_0002usize as HKEY;

    pub const KEY_READ: u32 = 0x0002_0019;
    pub const KEY_WOW64_64KEY: u32 = 0x0100;
    pub const KEY_WOW64_32KEY: u32 = 0x0200;

    const REG_SZ: u32 = 1;
    const REG_EXPAND_SZ: u32 = 2;
    const ERROR_SUCCESS: i32 = 0;
    const ERROR_NO_MORE_ITEMS: i32 = 259;

    const DRIVE_FIXED: u32 = 3;
    const DRIVE_REMOVABLE: u32 = 2;
    const DRIVE_REMOTE: u32 = 4;

    #[link(name = "advapi32")]
    unsafe extern "system" {
        fn RegOpenKeyExW(
            hkey: HKEY,
            lp_sub_key: *const u16,
            ul_options: u32,
            sam_desired: u32,
            phk_result: *mut HKEY,
        ) -> i32;

        fn RegQueryValueExW(
            hkey: HKEY,
            lp_value_name: *const u16,
            lp_reserved: *const u32,
            lp_type: *mut u32,
            lp_data: *mut u8,
            lpcb_data: *mut u32,
        ) -> i32;

        fn RegEnumKeyExW(
            hkey: HKEY,
            dw_index: u32,
            lp_name: *mut u16,
            lpcch_name: *mut u32,
            lp_reserved: *const u32,
            lp_class: *mut u16,
            lpcch_class: *mut u32,
            lpft_last_write_time: *mut std::ffi::c_void,
        ) -> i32;

        fn RegEnumValueW(
            hkey: HKEY,
            dw_index: u32,
            lp_value_name: *mut u16,
            lpcch_value_name: *mut u32,
            lp_reserved: *const u32,
            lp_type: *mut u32,
            lp_data: *mut u8,
            lpcb_data: *mut u32,
        ) -> i32;

        fn RegCloseKey(hkey: HKEY) -> i32;
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetLogicalDrives() -> u32;
        fn GetDriveTypeW(lp_root_path_name: *const u16) -> u32;
    }

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    pub struct RegKey(HKEY);

    impl RegKey {
        pub fn open_read(root: HKEY, subkey: &str, wow_flags: u32) -> Option<Self> {
            let wide = to_wide(subkey);
            let mut hkey: HKEY = std::ptr::null_mut();
            let rc = unsafe {
                RegOpenKeyExW(root, wide.as_ptr(), 0, KEY_READ | wow_flags, &mut hkey)
            };
            if rc == ERROR_SUCCESS {
                Some(Self(hkey))
            } else {
                None
            }
        }

        pub fn read_string(&self, value_name: &str) -> Option<String> {
            let wide = to_wide(value_name);
            let mut typ: u32 = 0;
            let mut size: u32 = 0;
            let rc = unsafe {
                RegQueryValueExW(
                    self.0,
                    wide.as_ptr(),
                    std::ptr::null(),
                    &mut typ,
                    std::ptr::null_mut(),
                    &mut size,
                )
            };
            if rc != ERROR_SUCCESS || (typ != REG_SZ && typ != REG_EXPAND_SZ) || size == 0 {
                return None;
            }
            let mut buf = vec![0u8; size as usize];
            let rc2 = unsafe {
                RegQueryValueExW(
                    self.0,
                    wide.as_ptr(),
                    std::ptr::null(),
                    &mut typ,
                    buf.as_mut_ptr(),
                    &mut size,
                )
            };
            if rc2 != ERROR_SUCCESS {
                return None;
            }
            let u16_len = (size as usize) / 2;
            let mut words = Vec::with_capacity(u16_len);
            for chunk in buf[..u16_len * 2].chunks_exact(2) {
                words.push(u16::from_le_bytes([chunk[0], chunk[1]]));
            }
            while words.last() == Some(&0) {
                words.pop();
            }
            let s = String::from_utf16_lossy(&words).trim().to_string();
            if s.is_empty() {
                None
            } else {
                Some(s)
            }
        }

        pub fn enum_subkeys(&self) -> Vec<String> {
            let mut out = Vec::new();
            let mut idx: u32 = 0;
            let mut buf = vec![0u16; 512];
            loop {
                let mut len = buf.len() as u32;
                let rc = unsafe {
                    RegEnumKeyExW(
                        self.0,
                        idx,
                        buf.as_mut_ptr(),
                        &mut len,
                        std::ptr::null(),
                        std::ptr::null_mut(),
                        std::ptr::null_mut(),
                        std::ptr::null_mut(),
                    )
                };
                if rc == ERROR_NO_MORE_ITEMS {
                    break;
                }
                if rc == ERROR_SUCCESS {
                    out.push(String::from_utf16_lossy(&buf[..len as usize]));
                }
                idx += 1;
                if idx > 8192 {
                    break;
                }
            }
            out
        }

        pub fn enum_value_names(&self) -> Vec<String> {
            let mut out = Vec::new();
            let mut idx: u32 = 0;
            let mut buf = vec![0u16; 1024];
            loop {
                let mut len = buf.len() as u32;
                let rc = unsafe {
                    RegEnumValueW(
                        self.0,
                        idx,
                        buf.as_mut_ptr(),
                        &mut len,
                        std::ptr::null(),
                        std::ptr::null_mut(),
                        std::ptr::null_mut(),
                        std::ptr::null_mut(),
                    )
                };
                if rc == ERROR_NO_MORE_ITEMS {
                    break;
                }
                if rc == ERROR_SUCCESS && len > 0 {
                    out.push(String::from_utf16_lossy(&buf[..len as usize]));
                }
                idx += 1;
                if idx > 8192 {
                    break;
                }
            }
            out
        }
    }

    impl Drop for RegKey {
        fn drop(&mut self) {
            unsafe {
                RegCloseKey(self.0);
            }
        }
    }

    /// Enumerate all mounted local/removable/network drives from `C:` through `Z:`.
    pub fn list_mounted_drives() -> Vec<String> {
        let mask = unsafe { GetLogicalDrives() };
        let mut out = Vec::new();
        // Start at bit 2 ('C') to avoid legacy floppy drives A:/B:
        for bit in 2u32..26u32 {
            if (mask & (1u32 << bit)) == 0 {
                continue;
            }
            let letter = (b'A' + bit as u8) as char;
            let root = format!(r"{letter}:\");
            let wide = to_wide(&root);
            let dtype = unsafe { GetDriveTypeW(wide.as_ptr()) };
            if dtype == DRIVE_FIXED || dtype == DRIVE_REMOVABLE || dtype == DRIVE_REMOTE {
                out.push(format!("{letter}:"));
            }
        }
        if out.is_empty() {
            out.push("C:".to_string());
        }
        out
    }
}

/// Enumerate all mounted drives (`C:`..`Z:` on Windows, `["C:"]` on non-Windows).
pub(crate) fn mounted_drives() -> Vec<String> {
    #[cfg(windows)]
    {
        win_api::list_mounted_drives()
    }
    #[cfg(not(windows))]
    {
        vec!["C:".to_string()]
    }
}

/* ===========================
   UNINSTALL REGISTRY SNAPSHOT
=========================== */

#[derive(Debug, Clone)]
struct UninstallEntry {
    key_name: String,
    display_name: String,
    install_location: Option<String>,
    display_icon: Option<String>,
    uninstall_string: Option<String>,
}

impl UninstallEntry {
    /// Extract plausible installation root directories from `InstallLocation`, `DisplayIcon`,
    /// and `UninstallString` (ordered from most specific to parent).
    fn candidate_dirs(&self) -> Vec<PathBuf> {
        let mut dirs = Vec::new();
        let mut seen = HashSet::new();
        let mut push_dir = |p: PathBuf| {
            let key = p.to_string_lossy().to_ascii_lowercase();
            if !key.is_empty() && seen.insert(key) {
                dirs.push(p);
            }
        };

        if let Some(ref loc) = self.install_location {
            if let Some(clean) = clean_reg_path(loc) {
                let p = PathBuf::from(&clean);
                if p.is_dir() {
                    push_dir(p.clone());
                } else if let Some(parent) = p.parent() {
                    if parent.is_dir() {
                        push_dir(parent.to_path_buf());
                    }
                }
            }
        }
        for raw in [&self.display_icon, &self.uninstall_string]
            .into_iter()
            .flatten()
        {
            if let Some(clean) = clean_reg_path(raw) {
                let p = PathBuf::from(&clean);
                if p.is_dir() {
                    push_dir(p);
                } else if let Some(parent) = p.parent() {
                    if parent.is_dir() {
                        push_dir(parent.to_path_buf());
                    }
                }
            }
        }
        dirs
    }
}

/// Strip quotes, icon index suffixes (`,0`), and trailing command arguments from a Windows
/// registry path value (`InstallLocation`, `DisplayIcon`, `UninstallString`).
pub(crate) fn clean_reg_path(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    // Quoted executable/path: `"D:\Foo\bar.exe" /arg` or `"D:\Foo\bar.exe",0`
    let path_part = if let Some(rest) = trimmed.strip_prefix('"') {
        rest.split('"').next().unwrap_or("").trim()
    } else {
        // Strip `,0` icon index suffix if present
        let no_icon = match trimmed.rfind(',') {
            Some(idx)
                if trimmed[idx + 1..]
                    .trim()
                    .chars()
                    .all(|c| c.is_ascii_digit() || c == '-') =>
            {
                trimmed[..idx].trim()
            }
            _ => trimmed,
        };
        // If unquoted UninstallString has `.exe /S`, cut right after `.exe`
        let lower = no_icon.to_ascii_lowercase();
        if let Some(exe_idx) = lower.find(".exe") {
            &no_icon[..exe_idx + 4]
        } else {
            no_icon
        }
    };

    let cleaned = path_part.trim().trim_end_matches(['\\', '/']);
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned.to_string())
    }
}

#[cfg(windows)]
fn collect_uninstall_entries() -> Vec<UninstallEntry> {
    use win_api::{
        RegKey, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_WOW64_32KEY, KEY_WOW64_64KEY,
    };

    const UNINSTALL_SUBKEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
    let hives = [
        (HKEY_LOCAL_MACHINE, UNINSTALL_SUBKEY, KEY_WOW64_64KEY),
        (HKEY_LOCAL_MACHINE, UNINSTALL_SUBKEY, KEY_WOW64_32KEY),
        (HKEY_CURRENT_USER, UNINSTALL_SUBKEY, 0),
    ];

    let mut entries = Vec::new();
    for (root, subkey, flags) in hives {
        let Some(parent) = RegKey::open_read(root, subkey, flags) else {
            continue;
        };
        for child_name in parent.enum_subkeys() {
            let full_subkey = format!(r"{subkey}\{child_name}");
            let Some(child) = RegKey::open_read(root, &full_subkey, flags) else {
                continue;
            };
            let display_name = child.read_string("DisplayName").unwrap_or_default();
            let install_location = child.read_string("InstallLocation");
            let display_icon = child.read_string("DisplayIcon");
            let uninstall_string = child.read_string("UninstallString");
            if display_name.is_empty()
                && install_location.is_none()
                && display_icon.is_none()
                && uninstall_string.is_none()
            {
                continue;
            }
            entries.push(UninstallEntry {
                key_name: child_name,
                display_name,
                install_location,
                display_icon,
                uninstall_string,
            });
        }
    }
    entries
}

#[cfg(not(windows))]
fn collect_uninstall_entries() -> Vec<UninstallEntry> {
    Vec::new()
}

/* ===========================
   SOURCE 1: HOYOPLAY REGISTRY
=========================== */

/// Return relative executable candidates inside a HoYo game directory (or parent folder).
fn hoyo_exe_rels(game: &str) -> &'static [&'static str] {
    match game {
        "GenshinImpact" => &[
            "GenshinImpact.exe",
            "YuanShen.exe",
            r"Genshin Impact game\GenshinImpact.exe",
            r"Genshin Impact Game\GenshinImpact.exe",
            r"Genshin Impact game\YuanShen.exe",
            r"games\Genshin Impact game\GenshinImpact.exe",
            r"games\Genshin Impact Game\GenshinImpact.exe",
            r"games\Genshin Impact game\YuanShen.exe",
        ],
        "StarRail" => &[
            "StarRail.exe",
            r"Games\StarRail.exe",
            r"Star Rail Games\StarRail.exe",
            r"games\Star Rail Games\StarRail.exe",
            r"games\Star Rail\StarRail.exe",
        ],
        "ZenlessZoneZero" => &[
            "ZenlessZoneZero.exe",
            r"ZenlessZoneZero Game\ZenlessZoneZero.exe",
            r"games\ZenlessZoneZero Game\ZenlessZoneZero.exe",
        ],
        _ => &[],
    }
}

fn hoyo_biz_keys(game: &str) -> &'static [&'static str] {
    match game {
        "GenshinImpact" => &["hk4e_global", "hk4e_cn", "hk4e_bilibili"],
        "StarRail" => &["hkrpg_global", "hkrpg_cn", "hkrpg_bilibili"],
        "ZenlessZoneZero" => &["nap_global", "nap_cn", "nap_bilibili"],
        _ => &[],
    }
}

fn first_existing_file_in_dir(dir: &Path, rels: &[&str]) -> Option<String> {
    for rel in rels {
        let cand = dir.join(rel);
        if cand.is_file() {
            return Some(cand.to_string_lossy().to_string());
        }
    }
    None
}

#[cfg(windows)]
fn detect_hoyoplay_registry_games() -> HashMap<String, String> {
    use win_api::{
        RegKey, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_WOW64_32KEY, KEY_WOW64_64KEY,
    };

    let mut found = HashMap::new();
    let hyp_roots = [
        (HKEY_CURRENT_USER, r"Software\Cognosphere\HYP", 0),
        (HKEY_CURRENT_USER, r"Software\miHoYo\HYP", 0),
        (HKEY_LOCAL_MACHINE, r"Software\Cognosphere\HYP", KEY_WOW64_64KEY),
        (HKEY_LOCAL_MACHINE, r"Software\Cognosphere\HYP", KEY_WOW64_32KEY),
        (HKEY_LOCAL_MACHINE, r"Software\miHoYo\HYP", KEY_WOW64_64KEY),
        (HKEY_LOCAL_MACHINE, r"Software\miHoYo\HYP", KEY_WOW64_32KEY),
    ];

    let mut launcher_dirs: Vec<PathBuf> = Vec::new();

    for (root, base_key, flags) in hyp_roots {
        let Some(hyp_key) = RegKey::open_read(root, base_key, flags) else {
            continue;
        };
        if let Some(ip) = hyp_key
            .read_string("InstallPath")
            .and_then(|s| clean_reg_path(&s))
        {
            let p = PathBuf::from(ip);
            if p.is_dir() {
                launcher_dirs.push(p);
            }
        }

        // Enumerate version subkeys (e.g. `1_0`, `1_1`)
        for ver in hyp_key.enum_subkeys() {
            let ver_path = format!(r"{base_key}\{ver}");
            let Some(ver_key) = RegKey::open_read(root, &ver_path, flags) else {
                continue;
            };
            if let Some(ip) = ver_key
                .read_string("InstallPath")
                .and_then(|s| clean_reg_path(&s))
            {
                let p = PathBuf::from(ip);
                if p.is_dir() {
                    launcher_dirs.push(p);
                }
            }

            for game in ["GenshinImpact", "StarRail", "ZenlessZoneZero"] {
                if found.contains_key(game) {
                    continue;
                }
                for biz in hoyo_biz_keys(game) {
                    let biz_path = format!(r"{ver_path}\{biz}");
                    let Some(biz_key) = RegKey::open_read(root, &biz_path, flags) else {
                        continue;
                    };
                    for val_name in ["GameInstallPath", "InstallPath"] {
                        if let Some(raw_dir) = biz_key.read_string(val_name) {
                            if let Some(clean_dir) = clean_reg_path(&raw_dir) {
                                if let Some(exe) =
                                    first_existing_file_in_dir(Path::new(&clean_dir), hoyo_exe_rels(game))
                                {
                                    found.insert(game.to_string(), exe);
                                    break;
                                }
                            }
                        }
                    }
                    if found.contains_key(game) {
                        break;
                    }
                }
            }
        }
    }

    // Fallback: if HoYoPlay's launcher InstallPath was found, check its default `<dir>\games\...`
    for dir in launcher_dirs {
        for game in ["GenshinImpact", "StarRail", "ZenlessZoneZero"] {
            if found.contains_key(game) {
                continue;
            }
            if let Some(exe) = first_existing_file_in_dir(&dir, hoyo_exe_rels(game)) {
                found.insert(game.to_string(), exe);
            }
        }
    }

    found
}

#[cfg(not(windows))]
fn detect_hoyoplay_registry_games() -> HashMap<String, String> {
    HashMap::new()
}

/* ===========================
   SOURCE 2: UNINSTALL REGISTRY MATCHING
=========================== */

fn probe_game_in_dir_and_parent(dir: &Path, rels: &[&str]) -> Option<String> {
    if let Some(exe) = first_existing_file_in_dir(dir, rels) {
        return Some(exe);
    }
    if let Some(parent) = dir.parent() {
        if let Some(exe) = first_existing_file_in_dir(parent, rels) {
            return Some(exe);
        }
    }
    None
}

fn detect_from_uninstall(entries: &[UninstallEntry], found: &mut HashMap<String, String>) {
    for entry in entries {
        let name_l = entry.display_name.to_ascii_lowercase();
        let key_l = entry.key_name.to_ascii_lowercase();
        let dirs = entry.candidate_dirs();
        if dirs.is_empty() {
            continue;
        }

        // HoYoPlay unified launcher -> check all 3 HoYo games inside its folder
        if name_l.contains("hoyoplay") || key_l.starts_with("hyp_") || key_l == "hyp" {
            for game in ["GenshinImpact", "StarRail", "ZenlessZoneZero"] {
                if found.contains_key(game) {
                    continue;
                }
                for dir in &dirs {
                    if let Some(exe) = probe_game_in_dir_and_parent(dir, hoyo_exe_rels(game)) {
                        found.insert(game.to_string(), exe);
                        break;
                    }
                }
            }
        }

        // Individual HoYo games
        if !found.contains_key("GenshinImpact")
            && (name_l.contains("genshin impact") || key_l.contains("genshin"))
        {
            for dir in &dirs {
                if let Some(exe) = probe_game_in_dir_and_parent(dir, hoyo_exe_rels("GenshinImpact"))
                {
                    found.insert("GenshinImpact".to_string(), exe);
                    break;
                }
            }
        }
        if !found.contains_key("StarRail")
            && (name_l.contains("star rail") || key_l.contains("star rail"))
        {
            for dir in &dirs {
                if let Some(exe) = probe_game_in_dir_and_parent(dir, hoyo_exe_rels("StarRail")) {
                    found.insert("StarRail".to_string(), exe);
                    break;
                }
            }
        }
        if !found.contains_key("ZenlessZoneZero")
            && (name_l.contains("zenless") || key_l.contains("zenless"))
        {
            for dir in &dirs {
                if let Some(exe) =
                    probe_game_in_dir_and_parent(dir, hoyo_exe_rels("ZenlessZoneZero"))
                {
                    found.insert("ZenlessZoneZero".to_string(), exe);
                    break;
                }
            }
        }

        // GRYPHLINK / Arknights: Endfield
        if !found.contains_key("Endfield")
            && (name_l.contains("gryphlink")
                || name_l.contains("endfield")
                || key_l.contains("gryphlink")
                || key_l.contains("endfield"))
        {
            const RELS: &[&str] = &[
                r"games\EndField Game\Endfield.exe",
                r"EndField Game\Endfield.exe",
                "Endfield.exe",
            ];
            for dir in &dirs {
                if let Some(exe) = probe_game_in_dir_and_parent(dir, RELS) {
                    found.insert("Endfield".to_string(), exe);
                    break;
                }
            }
        }

        // Arknights PC client (Yostar)
        if !found.contains_key("Arknights")
            && name_l.contains("arknights")
            && !name_l.contains("endfield")
        {
            const RELS: &[&str] = &[
                "Arknights.exe",
                r"Arknights_EN\Arknights.exe",
                r"Arknights_EN_Gamelauncher\Arknights_EN\Arknights.exe",
                r"Arknights_EN_Gamelauncher\Arknights.exe",
            ];
            for dir in &dirs {
                if let Some(exe) = probe_game_in_dir_and_parent(dir, RELS) {
                    found.insert("Arknights".to_string(), exe);
                    break;
                }
            }
        }

        // GODDESS OF VICTORY: NIKKE
        if !found.contains_key("Nikke") && (name_l.contains("nikke") || key_l.contains("nikke")) {
            const RELS: &[&str] = &[
                r"NIKKE\game\nikke.exe",
                r"game\nikke.exe",
                "nikke.exe",
            ];
            for dir in &dirs {
                if let Some(exe) = probe_game_in_dir_and_parent(dir, RELS) {
                    found.insert("Nikke".to_string(), exe);
                    break;
                }
            }
        }

        // Wuthering Waves (prefer actual game exe over launcher.exe)
        if !found.contains_key("WutheringWaves")
            && (name_l.contains("wuthering waves") || key_l.contains("wuthering"))
        {
            const RELS: &[&str] = &[
                r"Wuthering Waves Game\Wuthering Waves.exe",
                r"Wuthering Waves Game\Client\Binaries\Win64\Client-Win64-Shipping.exe",
                "Wuthering Waves.exe",
                r"Client\Binaries\Win64\Client-Win64-Shipping.exe",
                "launcher.exe",
            ];
            for dir in &dirs {
                if let Some(exe) = probe_game_in_dir_and_parent(dir, RELS) {
                    found.insert("WutheringWaves".to_string(), exe);
                    break;
                }
            }
        }

        // Morimens
        if !found.contains_key("Morimens") && name_l.contains("morimens") {
            const RELS: &[&str] = &["Morimens.exe"];
            for dir in &dirs {
                if let Some(exe) = probe_game_in_dir_and_parent(dir, RELS) {
                    found.insert("Morimens".to_string(), exe);
                    break;
                }
            }
        }
    }
}

/// Detect Android emulator executable (for FGO) from Windows Uninstall entries.
pub(crate) fn detect_fgo_emulator_from_uninstall() -> Option<String> {
    let entries = collect_uninstall_entries();
    const EMU_RELS: &[&str] = &[
        r"nx_main\MuMuNxMain.exe",
        r"nx_device\12.0\shell\MuMuNxDevice.exe",
        r"nx_device\15.0\shell\MuMuNxDevice.exe",
        r"shell\MuMuPlayer.exe",
        "MuMuNxMain.exe",
        "MuMuPlayer.exe",
        "HD-Player.exe",
        "dnplayer.exe",
        r"bin\Nox.exe",
        "Nox.exe",
    ];
    for entry in &entries {
        let name_l = entry.display_name.to_ascii_lowercase();
        if !(name_l.contains("mumu")
            || name_l.contains("bluestacks")
            || name_l.contains("ldplayer")
            || name_l.contains("nox"))
        {
            continue;
        }
        for dir in entry.candidate_dirs() {
            if let Some(exe) = probe_game_in_dir_and_parent(&dir, EMU_RELS) {
                return Some(exe);
            }
        }
    }
    None
}

/* ===========================
   SOURCE 3: STEAM LIBRARYFOLDERS.VDF
=========================== */

/// Parse Valve VDF `libraryfolders.vdf` text and extract all `"path"` entries.
pub(crate) fn parse_steam_library_paths(vdf_content: &str) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for line in vdf_content.lines() {
        let trimmed = line.trim();
        // Match lines like: `"path"		"D:\\SteamLibrary"`
        let Some(rest) = trimmed
            .strip_prefix("\"path\"")
            .or_else(|| trimmed.strip_prefix("\"Path\""))
        else {
            continue;
        };
        let rest = rest.trim();
        let Some(after_open) = rest.strip_prefix('"') else {
            continue;
        };
        let Some(end_idx) = after_open.rfind('"') else {
            continue;
        };
        let raw_val = &after_open[..end_idx];
        let unescaped = raw_val.replace(r"\\", r"\");
        let cleaned = unescaped.trim().trim_end_matches(['\\', '/']).to_string();
        if !cleaned.is_empty() && seen.insert(cleaned.to_ascii_lowercase()) {
            out.push(PathBuf::from(cleaned));
        }
    }
    out
}

fn steam_library_roots() -> Vec<PathBuf> {
    let mut steam_roots: Vec<PathBuf> = Vec::new();
    #[cfg(windows)]
    {
        use win_api::{
            RegKey, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_WOW64_32KEY, KEY_WOW64_64KEY,
        };
        for (root, key, val, flags) in [
            (HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath", 0),
            (
                HKEY_LOCAL_MACHINE,
                r"Software\Valve\Steam",
                "InstallPath",
                KEY_WOW64_32KEY,
            ),
            (
                HKEY_LOCAL_MACHINE,
                r"Software\Valve\Steam",
                "InstallPath",
                KEY_WOW64_64KEY,
            ),
        ] {
            if let Some(rk) = RegKey::open_read(root, key, flags) {
                if let Some(path) = rk.read_string(val).and_then(|s| clean_reg_path(&s)) {
                    let p = PathBuf::from(path.replace('/', r"\"));
                    if p.is_dir() {
                        steam_roots.push(p);
                    }
                }
            }
        }
    }
    let default_steam = PathBuf::from(r"C:\Program Files (x86)\Steam");
    if default_steam.is_dir() {
        steam_roots.push(default_steam);
    }

    let mut libs = Vec::new();
    let mut seen = HashSet::new();
    let mut push_lib = |p: PathBuf| {
        let key = p.to_string_lossy().to_ascii_lowercase();
        if !key.is_empty() && seen.insert(key) {
            libs.push(p);
        }
    };

    for root in steam_roots {
        push_lib(root.clone());
        let vdf = root.join("steamapps").join("libraryfolders.vdf");
        if let Ok(raw) = fs::read_to_string(&vdf) {
            for lib in parse_steam_library_paths(&raw) {
                push_lib(lib);
            }
        }
    }
    libs
}

fn detect_from_steam(found: &mut HashMap<String, String>) {
    if found.contains_key("Morimens") && found.contains_key("WutheringWaves") {
        return;
    }
    for lib in steam_library_roots() {
        let common = lib.join("steamapps").join("common");
        if !found.contains_key("Morimens") {
            let cand = common.join("Morimens").join("Morimens.exe");
            if cand.is_file() {
                found.insert("Morimens".to_string(), cand.to_string_lossy().to_string());
            }
        }
        if !found.contains_key("WutheringWaves") {
            for rel in [
                r"Wuthering Waves\Wuthering Waves Game\Wuthering Waves.exe",
                r"Wuthering Waves\Wuthering Waves Game\Client\Binaries\Win64\Client-Win64-Shipping.exe",
                r"Wuthering Waves\Wuthering Waves.exe",
            ] {
                let cand = common.join(rel);
                if cand.is_file() {
                    found.insert(
                        "WutheringWaves".to_string(),
                        cand.to_string_lossy().to_string(),
                    );
                    break;
                }
            }
        }
    }
}

/* ===========================
   SOURCE 4: EPIC GAMES MANIFESTS
=========================== */

/// Parse a single Epic Games `.item` manifest JSON into `(game_id, install_location)`.
pub(crate) fn parse_epic_manifest(raw: &str) -> Option<(&'static str, PathBuf)> {
    let val: serde_json::Value = serde_json::from_str(raw).ok()?;
    let install_loc = val.get("InstallLocation")?.as_str()?.trim();
    if install_loc.is_empty() {
        return None;
    }
    let display = val
        .get("DisplayName")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let app_name = val
        .get("AppName")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    let game_id = if display.contains("genshin") {
        "GenshinImpact"
    } else if display.contains("star rail") {
        "StarRail"
    } else if display.contains("zenless") {
        "ZenlessZoneZero"
    } else if display.contains("wuthering waves") || app_name.contains("wuthering") {
        "WutheringWaves"
    } else {
        return None;
    };

    Some((game_id, PathBuf::from(install_loc)))
}

fn detect_from_epic_manifests(found: &mut HashMap<String, String>) {
    let program_data =
        std::env::var("PROGRAMDATA").unwrap_or_else(|_| r"C:\ProgramData".to_string());
    let manifests_dir = PathBuf::from(program_data)
        .join("Epic")
        .join("EpicGamesLauncher")
        .join("Data")
        .join("Manifests");
    let Ok(rd) = fs::read_dir(&manifests_dir) else {
        return;
    };
    for entry in rd.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("item") {
            continue;
        }
        let Ok(raw) = fs::read_to_string(&path) else {
            continue;
        };
        let Some((game_id, install_dir)) = parse_epic_manifest(&raw) else {
            continue;
        };
        if found.contains_key(game_id) {
            continue;
        }
        let rels: &[&str] = match game_id {
            "WutheringWaves" => &[
                r"Wuthering Waves Game\Wuthering Waves.exe",
                r"Wuthering Waves Game\Client\Binaries\Win64\Client-Win64-Shipping.exe",
                "Wuthering Waves.exe",
            ],
            _ => hoyo_exe_rels(game_id),
        };
        if let Some(exe) = first_existing_file_in_dir(&install_dir, rels) {
            found.insert(game_id.to_string(), exe);
        }
    }
}

/* ===========================
   SOURCE 5: COLLAPSE LAUNCHER CONFIG
=========================== */

/// Extract `GameFolder` from Collapse Launcher's `config.ini`.
pub(crate) fn parse_collapse_game_folder(ini_raw: &str) -> Option<PathBuf> {
    for line in ini_raw.lines() {
        let trimmed = line.trim();
        if let Some((k, v)) = trimmed.split_once('=') {
            if k.trim().eq_ignore_ascii_case("GameFolder") {
                let val = v.trim().trim_matches('"');
                if !val.is_empty() {
                    return Some(PathBuf::from(val));
                }
            }
        }
    }
    None
}

fn detect_from_collapse_config(found: &mut HashMap<String, String>) {
    if found.contains_key("GenshinImpact")
        && found.contains_key("StarRail")
        && found.contains_key("ZenlessZoneZero")
    {
        return;
    }
    let mut ini_paths = Vec::new();
    for env_var in ["LOCALAPPDATA", "APPDATA"] {
        if let Ok(base) = std::env::var(env_var) {
            ini_paths.push(
                PathBuf::from(&base)
                    .join("CollapseLauncher")
                    .join("config.ini"),
            );
            ini_paths.push(
                PathBuf::from(&base)
                    .join("Collapse")
                    .join("config.ini"),
            );
        }
    }
    for ini_path in ini_paths {
        let Ok(raw) = fs::read_to_string(&ini_path) else {
            continue;
        };
        let Some(game_folder) = parse_collapse_game_folder(&raw) else {
            continue;
        };
        let probes: &[(&str, &[&str])] = &[
            (
                "GenshinImpact",
                &[
                    r"GIGlb\Genshin Impact game\GenshinImpact.exe",
                    r"GIGlb\Genshin Impact Game\GenshinImpact.exe",
                    r"GICN\Genshin Impact game\YuanShen.exe",
                ],
            ),
            (
                "StarRail",
                &[
                    r"SRGlb\Games\StarRail.exe",
                    r"SRGlb\Star Rail Games\StarRail.exe",
                    r"SRCN\Games\StarRail.exe",
                ],
            ),
            (
                "ZenlessZoneZero",
                &[
                    r"ZZZGlb\ZenlessZoneZero Game\ZenlessZoneZero.exe",
                    r"ZZZCN\ZenlessZoneZero Game\ZenlessZoneZero.exe",
                ],
            ),
        ];
        for (game, rels) in probes {
            if found.contains_key(*game) {
                continue;
            }
            if let Some(exe) = first_existing_file_in_dir(&game_folder, rels) {
                found.insert((*game).to_string(), exe);
            }
        }
    }
}

/* ===========================
   SOURCE 6: WINDOWS USERGPUPREFERENCES
=========================== */

/// Map canonical executable filename (lowercased) to Halcyon game ID.
fn game_id_for_exe_filename(filename_lower: &str) -> Option<&'static str> {
    match filename_lower {
        "genshinimpact.exe" | "yuanshen.exe" => Some("GenshinImpact"),
        "starrail.exe" => Some("StarRail"),
        "zenlesszonezero.exe" => Some("ZenlessZoneZero"),
        "endfield.exe" => Some("Endfield"),
        "arknights.exe" => Some("Arknights"),
        "nikke.exe" => Some("Nikke"),
        "morimens.exe" => Some("Morimens"),
        "wuthering waves.exe" => Some("WutheringWaves"),
        "silverpalaceclient-win64-shipping.exe" | "silverpalaceclient.exe" => Some("SilverPalace"),
        _ => None,
    }
}

#[cfg(windows)]
fn detect_from_gpu_preferences(found: &mut HashMap<String, String>) {
    use win_api::{RegKey, HKEY_CURRENT_USER};

    let Some(rk) = RegKey::open_read(
        HKEY_CURRENT_USER,
        r"Software\Microsoft\DirectX\UserGpuPreferences",
        0,
    ) else {
        return;
    };

    for val_name in rk.enum_value_names() {
        let p = Path::new(&val_name);
        let Some(fname) = p.file_name().and_then(|f| f.to_str()) else {
            continue;
        };
        let Some(game_id) = game_id_for_exe_filename(&fname.to_ascii_lowercase()) else {
            continue;
        };
        if found.contains_key(game_id) {
            continue;
        }
        if p.is_file() {
            found.insert(game_id.to_string(), val_name);
        }
    }
}

#[cfg(not(windows))]
fn detect_from_gpu_preferences(_found: &mut HashMap<String, String>) {}

/* ===========================
   SOURCE 7: ALL MOUNTED DRIVES FALLBACK
=========================== */

pub(crate) fn first_existing_across_all_drives(rel_candidates: &[&str]) -> Option<String> {
    let drives = mounted_drives();
    for drive in &drives {
        for rel in rel_candidates {
            let full = format!(r"{drive}\{rel}");
            if Path::new(&full).is_file() {
                return Some(full);
            }
        }
    }
    None
}

/* ===========================
   UNIFIED DETECTION + TTL CACHE
=========================== */

const DETECT_CACHE_TTL: Duration = Duration::from_secs(30);
static DETECT_CACHE: OnceLock<Mutex<Option<(u64, Instant, HashMap<String, String>)>>> =
    OnceLock::new();

/// Run a fresh, uncached multi-source scan for all supported games.
pub(crate) fn detect_all_games_uncached() -> HashMap<String, String> {
    // 1. First-party HoYoPlay registry (highest authority for GI/HSR/ZZZ)
    let mut found = detect_hoyoplay_registry_games();

    // 2. Windows Uninstall registry (HoYoPlay, GRYPHLINK, Arknights, NIKKE, WuWa, Morimens)
    let uninstall_entries = collect_uninstall_entries();
    detect_from_uninstall(&uninstall_entries, &mut found);

    // 3. Steam libraryfolders.vdf (Morimens, Wuthering Waves)
    detect_from_steam(&mut found);

    // 4. Epic Games manifests (GI, HSR, ZZZ, Wuthering Waves)
    detect_from_epic_manifests(&mut found);

    // 5. Collapse Launcher config.ini (GI, HSR, ZZZ)
    detect_from_collapse_config(&mut found);

    // 5b. Silver Palace launcher install binding (%APPDATA%\SilverPalaceLauncherGlobal\game_install_binding.conf.dat)
    if !found.contains_key("SilverPalace") {
        if let Some(sp_exe) = crate::silver_palace_install::detect_from_binding() {
            found.insert("SilverPalace".to_string(), sp_exe);
        }
    }

    // 6. Windows UserGpuPreferences (custom install folders for previously launched games)
    detect_from_gpu_preferences(&mut found);

    // 7. Fallback: probe common relative paths across ALL mounted drives (C:..Z:)
    for (id, g_cands, _) in GAME_EXE_PROBES {
        if *id == "FateGrandOrder" || found.contains_key(*id) {
            continue;
        }
        if let Some(exe) = first_existing_across_all_drives(g_cands) {
            found.insert((*id).to_string(), exe);
        }
    }

    // FGO emulator (Uninstall -> drives -> MaaFgo config)
    if let Some(emu) = detect_fgo_emulator_from_uninstall()
        .or_else(|| first_existing_across_all_drives(FGO_EMULATOR_CANDIDATES))
    {
        found.insert("FateGrandOrder".to_string(), emu);
    }

    found
}

/// Cached multi-source game detection (30 s TTL, invalidated when `paths.json` changes).
pub(crate) fn detect_all_games_cached() -> HashMap<String, String> {
    let cur_gen = paths_config_generation();
    let cache = DETECT_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some((cached_gen, at, ref map)) = *guard {
            if cached_gen == cur_gen && at.elapsed() < DETECT_CACHE_TTL {
                return map.clone();
            }
        }
    }
    let fresh = detect_all_games_uncached();
    if let Ok(mut guard) = cache.lock() {
        *guard = Some((cur_gen, Instant::now(), fresh.clone()));
    }
    fresh
}

/// Detect a single game's executable using the cached multi-source scan.
pub(crate) fn detect_game_exe_cached(game: &str) -> Option<String> {
    detect_all_games_cached()
        .remove(game)
        .filter(|p| Path::new(p).is_file())
}

/// Populate the cache with a fresh scan (used by explicit `auto_detect_paths_sync`).
pub(crate) fn refresh_and_detect_all_games() -> HashMap<String, String> {
    let cur_gen = paths_config_generation();
    let fresh = detect_all_games_uncached();
    let cache = DETECT_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(mut guard) = cache.lock() {
        *guard = Some((cur_gen, Instant::now(), fresh.clone()));
    }
    fresh
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clean_reg_path_strips_quotes_icon_index_and_exe_args() {
        assert_eq!(
            clean_reg_path(r#""D:\Program Files\HoYoPlay\launcher.exe",0"#).as_deref(),
            Some(r"D:\Program Files\HoYoPlay\launcher.exe")
        );
        assert_eq!(
            clean_reg_path(r"D:\NIKKE\launcher\nikke_launcher.exe,0").as_deref(),
            Some(r"D:\NIKKE\launcher\nikke_launcher.exe")
        );
        assert_eq!(
            clean_reg_path(r"D:\GRYPHLINK\unins000.exe /SILENT").as_deref(),
            Some(r"D:\GRYPHLINK\unins000.exe")
        );
        assert_eq!(
            clean_reg_path(r"D:\SteamLibrary\steamapps\common\Morimens\").as_deref(),
            Some(r"D:\SteamLibrary\steamapps\common\Morimens")
        );
        assert_eq!(clean_reg_path("   "), None);
    }

    #[test]
    fn parse_steam_library_paths_handles_multiple_libraries_and_escaped_slashes() {
        let vdf = r#"
"libraryfolders"
{
	"0"
	{
		"path"		"C:\\Program Files (x86)\\Steam"
		"label"		""
	}
	"1"
	{
		"path"		"H:\\SteamLibrary"
		"label"		"Games"
	}
}
"#;
        let libs = parse_steam_library_paths(vdf);
        assert_eq!(
            libs,
            vec![
                PathBuf::from(r"C:\Program Files (x86)\Steam"),
                PathBuf::from(r"H:\SteamLibrary"),
            ]
        );
    }

    #[test]
    fn parse_epic_manifest_maps_supported_games() {
        let raw = r#"{
            "DisplayName": "Wuthering Waves",
            "AppName": "WutheringWavesj3oWh",
            "InstallLocation": "H:\\EpicGames\\WutheringWavesj3oWh"
        }"#;
        let parsed = parse_epic_manifest(raw);
        assert_eq!(
            parsed,
            Some((
                "WutheringWaves",
                PathBuf::from(r"H:\EpicGames\WutheringWavesj3oWh")
            ))
        );

        let gi = r#"{
            "DisplayName": "Genshin Impact",
            "AppName": "41869934302e4b8cafac2d3c0e7c293d",
            "InstallLocation": "E:\\Epic\\GenshinImpact"
        }"#;
        assert_eq!(
            parse_epic_manifest(gi),
            Some(("GenshinImpact", PathBuf::from(r"E:\Epic\GenshinImpact")))
        );

        let unrelated = r#"{"DisplayName": "Fortnite", "InstallLocation": "C:\\Fortnite"}"#;
        assert_eq!(parse_epic_manifest(unrelated), None);
    }

    #[test]
    fn parse_collapse_game_folder_reads_ini_key() {
        let ini = "[app]\nTheme=Dark\nGameFolder=E:\\Games\\Collapse\n";
        assert_eq!(
            parse_collapse_game_folder(ini),
            Some(PathBuf::from(r"E:\Games\Collapse"))
        );
    }

    #[test]
    fn detect_from_uninstall_finds_hoyoplay_and_sibling_launchers() {
        let base = std::env::temp_dir().join(format!(
            "halcyon_game_detect_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&base);

        // Simulate custom-drive HoYoPlay install
        let hyp_dir = base.join("HoYoPlay");
        let gi_exe = hyp_dir
            .join("games")
            .join("Genshin Impact game")
            .join("GenshinImpact.exe");
        let hsr_exe = hyp_dir
            .join("games")
            .join("Star Rail Games")
            .join("StarRail.exe");
        let zzz_exe = hyp_dir
            .join("games")
            .join("ZenlessZoneZero Game")
            .join("ZenlessZoneZero.exe");
        // Simulate NIKKE with DisplayIcon in sibling `launcher/` folder
        let nikke_root = base.join("NIKKE");
        let nikke_launcher = nikke_root.join("launcher").join("nikke_launcher.exe");
        let nikke_exe = nikke_root.join("NIKKE").join("game").join("nikke.exe");
        // Simulate GRYPHLINK
        let gryph_root = base.join("GRYPHLINK");
        let ef_exe = gryph_root
            .join("games")
            .join("EndField Game")
            .join("Endfield.exe");

        for f in [&gi_exe, &hsr_exe, &zzz_exe, &nikke_launcher, &nikke_exe, &ef_exe] {
            fs::create_dir_all(f.parent().unwrap()).unwrap();
            fs::write(f, b"").unwrap();
        }

        let entries = vec![
            UninstallEntry {
                key_name: "HYP_1_0_global".into(),
                display_name: "HoYoPlay".into(),
                install_location: Some(hyp_dir.to_string_lossy().into_owned()),
                display_icon: None,
                uninstall_string: None,
            },
            UninstallEntry {
                key_name: "NIKKE".into(),
                display_name: "NIKKE".into(),
                install_location: None,
                display_icon: Some(nikke_launcher.to_string_lossy().into_owned()),
                uninstall_string: None,
            },
            UninstallEntry {
                key_name: "GRYPHLINK".into(),
                display_name: "GRYPHLINK".into(),
                install_location: Some(gryph_root.to_string_lossy().into_owned()),
                display_icon: None,
                uninstall_string: None,
            },
        ];

        let mut found = HashMap::new();
        detect_from_uninstall(&entries, &mut found);

        assert_eq!(
            found.get("GenshinImpact").map(String::as_str),
            Some(gi_exe.to_string_lossy().as_ref())
        );
        assert_eq!(
            found.get("StarRail").map(String::as_str),
            Some(hsr_exe.to_string_lossy().as_ref())
        );
        assert_eq!(
            found.get("ZenlessZoneZero").map(String::as_str),
            Some(zzz_exe.to_string_lossy().as_ref())
        );
        assert_eq!(
            found.get("Nikke").map(String::as_str),
            Some(nikke_exe.to_string_lossy().as_ref())
        );
        assert_eq!(
            found.get("Endfield").map(String::as_str),
            Some(ef_exe.to_string_lossy().as_ref())
        );

        let _ = fs::remove_dir_all(&base);
    }
}
