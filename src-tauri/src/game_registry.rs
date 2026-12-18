use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/* ===========================
   NATIVE WINDOWS REGISTRY FFI
   (Zero-spawn, lossless 229KB+ REG_BINARY & 8-byte Unity float-as-DWORD support)
=========================== */

#[cfg(windows)]
mod win_reg {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    pub type HKEY = *mut std::ffi::c_void;
    pub const HKEY_CURRENT_USER: HKEY = 0x80000001usize as HKEY;
    pub const KEY_READ: u32 = 0x0002_0019;
    pub const KEY_WRITE: u32 = 0x0002_0006;
    pub const REG_SZ: u32 = 1;
    pub const REG_BINARY: u32 = 3;
    pub const REG_DWORD: u32 = 4;
    const ERROR_SUCCESS: i32 = 0;
    const ERROR_FILE_NOT_FOUND: i32 = 2;
    const ERROR_MORE_DATA: i32 = 234;

    #[link(name = "advapi32")]
    unsafe extern "system" {
        fn RegOpenKeyExW(
            hkey: HKEY,
            lp_sub_key: *const u16,
            ul_options: u32,
            sam_desired: u32,
            phk_result: *mut HKEY,
        ) -> i32;

        fn RegCreateKeyExW(
            hkey: HKEY,
            lp_sub_key: *const u16,
            reserved: u32,
            lp_class: *const u16,
            dw_options: u32,
            sam_desired: u32,
            lp_security_attributes: *const std::ffi::c_void,
            phk_result: *mut HKEY,
            lpdw_disposition: *mut u32,
        ) -> i32;

        fn RegQueryValueExW(
            hkey: HKEY,
            lp_value_name: *const u16,
            lp_reserved: *const u32,
            lp_type: *mut u32,
            lp_data: *mut u8,
            lpcb_data: *mut u32,
        ) -> i32;

        fn RegSetValueExW(
            hkey: HKEY,
            lp_value_name: *const u16,
            reserved: u32,
            dw_type: u32,
            lp_data: *const u8,
            cb_data: u32,
        ) -> i32;

        fn RegDeleteValueW(hkey: HKEY, lp_value_name: *const u16) -> i32;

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

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    pub struct RegKey(HKEY);

    impl RegKey {
        pub fn open_read(subkey: &str) -> Option<Self> {
            let wide = to_wide(subkey);
            let mut hkey: HKEY = std::ptr::null_mut();
            let rc = unsafe {
                RegOpenKeyExW(HKEY_CURRENT_USER, wide.as_ptr(), 0, KEY_READ, &mut hkey)
            };
            if rc == ERROR_SUCCESS {
                Some(Self(hkey))
            } else {
                None
            }
        }

        pub fn open_existing_rw(subkey: &str) -> Result<Option<Self>, String> {
            let wide = to_wide(subkey);
            let mut hkey: HKEY = std::ptr::null_mut();
            let rc = unsafe {
                RegOpenKeyExW(
                    HKEY_CURRENT_USER,
                    wide.as_ptr(),
                    0,
                    KEY_READ | KEY_WRITE,
                    &mut hkey,
                )
            };
            if rc == ERROR_SUCCESS {
                Ok(Some(Self(hkey)))
            } else if rc == ERROR_FILE_NOT_FOUND {
                Ok(None)
            } else {
                Err(format!(
                    "Failed to open registry key HKCU\\{subkey} (code {rc})"
                ))
            }
        }

        pub fn open_write(subkey: &str) -> Result<Self, String> {
            let wide = to_wide(subkey);
            let mut hkey: HKEY = std::ptr::null_mut();
            let mut disp: u32 = 0;
            let rc = unsafe {
                RegCreateKeyExW(
                    HKEY_CURRENT_USER,
                    wide.as_ptr(),
                    0,
                    std::ptr::null(),
                    0,
                    KEY_READ | KEY_WRITE,
                    std::ptr::null(),
                    &mut hkey,
                    &mut disp,
                )
            };
            if rc == ERROR_SUCCESS {
                Ok(Self(hkey))
            } else {
                Err(format!("Failed to open registry key HKCU\\{subkey} (code {rc})"))
            }
        }

        pub fn read_raw(&self, name: &str) -> Option<(u32, Vec<u8>)> {
            let wide = to_wide(name);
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
            if rc != ERROR_SUCCESS {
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
            buf.truncate(size as usize);
            Some((typ, buf))
        }

        pub fn read_u32(&self, name: &str) -> Option<u32> {
            let (_, bytes) = self.read_raw(name)?;
            if bytes.len() >= 4 {
                Some(u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
            } else {
                None
            }
        }

        pub fn read_i32(&self, name: &str) -> Option<i32> {
            self.read_u32(name).map(|v| v as i32)
        }

        pub fn read_unity_float(&self, name: &str) -> Option<f64> {
            let (_, bytes) = self.read_raw(name)?;
            if bytes.len() == 8 {
                let v = f64::from_le_bytes([
                    bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
                ]);
                if v.is_finite() {
                    return Some(v);
                }
            } else if bytes.len() == 4 {
                let v = f32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) as f64;
                if v.is_finite() {
                    return Some(v);
                }
            }
            None
        }

        pub fn read_bin_utf8(&self, name: &str) -> Option<String> {
            let (typ, bytes) = self.read_raw(name)?;
            if typ == REG_SZ {
                let u16s: Vec<u16> = bytes
                    .chunks_exact(2)
                    .map(|c| u16::from_le_bytes([c[0], c[1]]))
                    .collect();
                let s = String::from_utf16_lossy(&u16s);
                return Some(s.trim_end_matches('\0').to_string());
            }
            let end = bytes
                .iter()
                .rposition(|&b| b != 0)
                .map(|i| i + 1)
                .unwrap_or(0);
            Some(String::from_utf8_lossy(&bytes[..end]).to_string())
        }

        pub fn read_sz(&self, name: &str) -> Option<String> {
            self.read_bin_utf8(name)
        }

        pub fn write_raw(&self, name: &str, typ: u32, data: &[u8]) -> Result<(), String> {
            let wide = to_wide(name);
            let rc = unsafe {
                RegSetValueExW(
                    self.0,
                    wide.as_ptr(),
                    0,
                    typ,
                    data.as_ptr(),
                    data.len() as u32,
                )
            };
            if rc == ERROR_SUCCESS {
                Ok(())
            } else {
                Err(format!("Failed to write registry value {name} (code {rc})"))
            }
        }

        pub fn write_dword(&self, name: &str, val: u32) -> Result<(), String> {
            self.write_raw(name, REG_DWORD, &val.to_le_bytes())
        }

        pub fn write_unity_float(&self, name: &str, val: f64) -> Result<(), String> {
            // Unity PlayerPrefs.SetFloat on Windows stores 8-byte IEEE-754 f64 with type REG_DWORD
            self.write_raw(name, REG_DWORD, &val.to_le_bytes())
        }

        pub fn write_bin_utf8(&self, name: &str, s: &str) -> Result<(), String> {
            let mut bytes = s.as_bytes().to_vec();
            bytes.push(0);
            self.write_raw(name, REG_BINARY, &bytes)
        }

        pub fn write_sz(&self, name: &str, s: &str) -> Result<(), String> {
            let wide = to_wide(s);
            let bytes: Vec<u8> = wide.iter().flat_map(|u| u.to_le_bytes()).collect();
            self.write_raw(name, REG_SZ, &bytes)
        }

        pub fn delete_value(&self, name: &str) -> Result<(), String> {
            let wide = to_wide(name);
            let rc = unsafe { RegDeleteValueW(self.0, wide.as_ptr()) };
            if rc == ERROR_SUCCESS || rc == ERROR_FILE_NOT_FOUND {
                Ok(())
            } else {
                Err(format!("Failed to delete registry value {name} (code {rc})"))
            }
        }

        pub fn list_value_names(&self) -> Vec<String> {
            let mut names = Vec::new();
            let mut index: u32 = 0;
            let mut buf = vec![0u16; 512];
            loop {
                let mut name_len = buf.len() as u32;
                let rc = unsafe {
                    RegEnumValueW(
                        self.0,
                        index,
                        buf.as_mut_ptr(),
                        &mut name_len,
                        std::ptr::null(),
                        std::ptr::null_mut(),
                        std::ptr::null_mut(),
                        std::ptr::null_mut(),
                    )
                };
                if rc == ERROR_SUCCESS {
                    names.push(String::from_utf16_lossy(&buf[..name_len as usize]));
                    index += 1;
                } else if rc == ERROR_MORE_DATA {
                    if buf.len() >= 16384 {
                        index += 1;
                    } else {
                        let new_len = (buf.len() * 2).min(16384);
                        buf.resize(new_len, 0);
                    }
                } else {
                    break;
                }
            }
            names
        }
    }

    impl Drop for RegKey {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    RegCloseKey(self.0);
                }
            }
        }
    }
}

/* ===========================
   DATA MODELS
=========================== */

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameDisplayLangSettings {
    pub game: String,
    pub available: bool,
    pub width: i32,
    pub height: i32,
    pub fullscreen: bool,
    pub text_language: String,
    pub audio_language: String,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GenshinGraphicsSettings {
    pub gamma: f64,
    pub render_scale: i32,
    pub anti_aliasing: i32,
    pub anisotropic_filtering: i32,
    pub shadow_quality: i32,
    pub visual_effects: i32,
    pub sfx_quality: i32,
    pub environment_detail: i32,
    pub motion_blur: i32,
    pub crowd_density: i32,
    pub subsurface_scattering: i32,
    pub teammate_effects: i32,
    pub global_illumination: i32,
    pub volumetric_fog: bool,
    pub reflection: bool,
    pub bloom: bool,
    pub regional_party_bg: bool,
    pub dynamic_char_resolution: bool,
}

impl Default for GenshinGraphicsSettings {
    fn default() -> Self {
        Self {
            gamma: 2.2,
            render_scale: 3,
            anti_aliasing: 2,
            anisotropic_filtering: 5,
            shadow_quality: 4,
            visual_effects: 4,
            sfx_quality: 4,
            environment_detail: 5,
            motion_blur: 1,
            crowd_density: 2,
            subsurface_scattering: 3,
            teammate_effects: 3,
            global_illumination: 4,
            volumetric_fog: true,
            reflection: true,
            bloom: true,
            regional_party_bg: true,
            dynamic_char_resolution: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HoyoModelGraphicsSettings {
    pub render_scale: f64,
    pub aa_mode: i32,
    pub resolution_quality: i32,
    pub shadow_quality: i32,
    pub light_quality: i32,
    pub character_quality: i32,
    pub env_detail_quality: i32,
    pub reflection_quality: i32,
    pub sfx_quality: i32,
    pub bloom_quality: i32,
    pub enable_self_shadow: i32,
    pub enable_half_res_transparent: bool,
    pub dlss_quality: Option<i32>,
}

impl Default for HoyoModelGraphicsSettings {
    fn default() -> Self {
        Self {
            render_scale: 1.0,
            aa_mode: 1,
            resolution_quality: 3,
            shadow_quality: 3,
            light_quality: 3,
            character_quality: 3,
            env_detail_quality: 3,
            reflection_quality: 3,
            sfx_quality: 3,
            bloom_quality: 3,
            enable_self_shadow: 1,
            enable_half_res_transparent: false,
            dlss_quality: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndfieldGraphicsSettings {
    pub quality_preset: i32,
    pub custom_quality: bool,
    pub frame_rate_mode: i32,
    pub frame_gen: i32,
    pub chromatic_aberration: bool,
    pub controller_motion: bool,
    pub controller_trigger_effect: bool,
}

impl Default for EndfieldGraphicsSettings {
    fn default() -> Self {
        Self {
            quality_preset: 1,
            custom_quality: false,
            frame_rate_mode: 1000,
            frame_gen: 3000,
            chromatic_aberration: true,
            controller_motion: true,
            controller_trigger_effect: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArknightsGraphicsSettings {
    pub performance_rate: i32, // 0=Low, 1=Medium, 2=High
    pub antialiasing: bool,
    pub bloom: bool,
    pub pause_video_when_hidden: bool,
}

impl Default for ArknightsGraphicsSettings {
    fn default() -> Self {
        Self {
            performance_rate: 2,
            antialiasing: true,
            bloom: false,
            pause_video_when_hidden: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MorimensGraphicsSettings {
    pub graphic_quality: String,
    pub config_file_found: bool,
}

impl Default for MorimensGraphicsSettings {
    fn default() -> Self {
        Self {
            graphic_quality: "Custom".to_string(),
            config_file_found: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FullGameSettings {
    pub game: String,
    pub available: bool,
    pub registry_path: String,
    pub note: Option<String>,
    // Display & Resolution
    pub width: i32,
    pub height: i32,
    pub display_mode: String, // "windowed" | "borderless" | "fullscreen"
    pub use_custom_resolution: bool,
    pub use_resizable_window: bool,
    pub vsync: bool,
    pub fps: i32,
    pub boost_game_priority: bool,
    pub enable_hdr: bool,
    // Audio (0..=10)
    pub master_volume: i32,
    pub bgm_volume: i32,
    pub sfx_volume: i32,
    pub voice_volume: i32,
    pub full_dynamic_range: bool,
    pub use_surround_sound: bool,
    pub mute_when_minimized: bool,
    // Language
    pub text_language: String,
    pub audio_language: String,
    // Custom launch arguments
    pub use_custom_args: bool,
    pub custom_args: String,
    // Per-game graphics
    pub genshin_graphics: Option<GenshinGraphicsSettings>,
    pub hoyo_model_graphics: Option<HoyoModelGraphicsSettings>,
    pub endfield_graphics: Option<EndfieldGraphicsSettings>,
    pub arknights_graphics: Option<ArknightsGraphicsSettings>,
    #[serde(default)]
    pub morimens_graphics: Option<MorimensGraphicsSettings>,
}

fn subkey_for_game(game: &str) -> Result<&'static str, String> {
    crate::game_meta::by_id(game)
        .and_then(|g| g.registry_subkey)
        .ok_or_else(|| format!("Unsupported game: {game}"))
}

/* ===========================
   LANGUAGE MAPPINGS
=========================== */

fn genshin_text_from_int(n: i64) -> &'static str {
    match n {
        1 => "en",
        2 => "cn",
        3 => "cht",
        4 => "fr",
        5 => "de",
        6 => "es",
        7 => "pt",
        8 => "ru",
        9 => "jp",
        10 => "kr",
        11 => "th",
        12 => "vi",
        13 => "id",
        14 => "tr",
        15 => "it",
        _ => "en",
    }
}

fn genshin_text_to_int(s: &str) -> i64 {
    match s {
        "cn" => 2,
        "cht" => 3,
        "fr" => 4,
        "de" => 5,
        "es" => 6,
        "pt" => 7,
        "ru" => 8,
        "jp" => 9,
        "kr" => 10,
        "th" => 11,
        "vi" => 12,
        "id" => 13,
        "tr" => 14,
        "it" => 15,
        _ => 1,
    }
}

fn genshin_audio_from_int(n: i64) -> &'static str {
    match n {
        0 => "cn",
        1 => "en",
        2 => "jp",
        3 => "kr",
        _ => "en",
    }
}

fn genshin_audio_to_int(s: &str) -> i64 {
    match s {
        "cn" => 0,
        "jp" => 2,
        "kr" => 3,
        _ => 1,
    }
}

#[cfg_attr(not(windows), allow(dead_code))]
fn zzz_text_from_int(n: i64) -> &'static str {
    match n {
        1 => "en",
        2 => "cn",
        3 => "cht",
        4 => "fr",
        5 => "de",
        6 => "es",
        7 => "pt",
        8 => "ru",
        9 => "jp",
        10 => "kr",
        11 => "th",
        12 => "vi",
        13 => "id",
        _ => "en",
    }
}

fn zzz_text_to_int(s: &str) -> i64 {
    match s {
        "cn" => 2,
        "cht" => 3,
        "fr" => 4,
        "de" => 5,
        "es" => 6,
        "pt" => 7,
        "ru" => 8,
        "jp" => 9,
        "kr" => 10,
        "th" => 11,
        "vi" => 12,
        "id" => 13,
        _ => 1,
    }
}

#[cfg_attr(not(windows), allow(dead_code))]
fn zzz_audio_from_int(n: i64) -> &'static str {
    match n {
        1 => "en",
        2 => "cn",
        3 => "jp",
        4 => "kr",
        _ => "en",
    }
}

#[cfg_attr(not(windows), allow(dead_code))]
fn zzz_audio_to_int(s: &str) -> i64 {
    match s {
        "cn" => 2,
        "jp" => 3,
        "kr" => 4,
        _ => 1,
    }
}

/* ===========================
   ZZZ GENERAL_DATA.bin (SLEEPY CODEC)
=========================== */

/// 22-byte .NET BinaryFormatter header preceding the 7-bit LEB128 payload length in ZZZ's `GENERAL_DATA.bin`.
const ZZZ_GENERAL_DATA_HEADER: [u8; 22] = [
    0x00, 0x01, 0x00, 0x00, 0x00, 0xFF, 0xFF, 0xFF, 0xFF, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x06, 0x01, 0x00, 0x00, 0x00,
];
/// 1-byte .NET BinaryFormatter `MessageEnd` footer at the end of `GENERAL_DATA.bin`.
const ZZZ_GENERAL_DATA_FOOTER: u8 = 0x0B;
/// 29-byte repeating XOR key (UTF-8 of `"UnіtуΕnginе.GаmeΟbjeсt"`).
const ZZZ_SLEEPY_MAGIC: [u8; 29] = [
    0x55, 0x6e, 0xd1, 0x96, 0x74, 0xd1, 0x83, 0xce, 0x95, 0x6e, 0x67, 0x69, 0x6e, 0xd0, 0xb5,
    0x2e, 0x47, 0xd0, 0xb0, 0x6d, 0x65, 0xce, 0x9f, 0x62, 0x6a, 0x65, 0xd1, 0x81, 0x74,
];

/// Decode Zenless Zone Zero's `GENERAL_DATA.bin` (`Sleepy` BinaryFormatter format) into its UTF-8 JSON text.
pub(crate) fn decode_zzz_general_data_bin(data: &[u8]) -> Result<String, String> {
    if data.len() < ZZZ_GENERAL_DATA_HEADER.len() + 2 {
        return Err(format!(
            "ZZZ GENERAL_DATA.bin is too short ({} bytes)",
            data.len()
        ));
    }
    if data[..ZZZ_GENERAL_DATA_HEADER.len()] != ZZZ_GENERAL_DATA_HEADER {
        return Err("ZZZ GENERAL_DATA.bin has an unrecognized BinaryFormatter header".to_string());
    }

    // 7-bit unsigned LEB128 length of the obfuscated payload
    let mut pos = ZZZ_GENERAL_DATA_HEADER.len();
    let mut enc_len: usize = 0;
    let mut shift: u32 = 0;
    loop {
        let Some(&byte) = data.get(pos) else {
            return Err("ZZZ GENERAL_DATA.bin ended inside length varint".to_string());
        };
        pos += 1;
        if shift >= 35 {
            return Err("ZZZ GENERAL_DATA.bin length varint overflow".to_string());
        }
        let low = (byte & 0x7F) as usize;
        if shift == 28 && low > 0x0F {
            return Err("ZZZ GENERAL_DATA.bin length varint exceeds u32".to_string());
        }
        enc_len |= low << shift;
        if (byte & 0x80) == 0 {
            break;
        }
        shift += 7;
    }

    let Some(end) = pos.checked_add(enc_len) else {
        return Err("ZZZ GENERAL_DATA.bin payload length overflow".to_string());
    };
    if end.checked_add(1) != Some(data.len()) {
        return Err(format!(
            "ZZZ GENERAL_DATA.bin size mismatch: expected {} bytes, got {}",
            end.saturating_add(1),
            data.len()
        ));
    }
    if data.get(end).copied() != Some(ZZZ_GENERAL_DATA_FOOTER) {
        return Err("ZZZ GENERAL_DATA.bin missing 0x0B BinaryFormatter footer".to_string());
    }

    let enc = &data[pos..end];
    let mut out = Vec::with_capacity(enc.len());
    let mut eepy = false;
    for (i, &c) in enc.iter().enumerate() {
        let n = i % ZZZ_SLEEPY_MAGIC.len();
        let m = ZZZ_SLEEPY_MAGIC[n];
        let ch = c ^ m;
        if (m & 0xC0) == 0xC0 {
            eepy = ch != 0;
        } else {
            out.push(if eepy { ch.wrapping_add(0x40) } else { ch });
            eepy = false;
        }
    }

    String::from_utf8(out).map_err(|e| format!("Invalid UTF-8 in ZZZ GENERAL_DATA.bin: {e}"))
}

/// Encode UTF-8 JSON text into Zenless Zone Zero's `GENERAL_DATA.bin` (`Sleepy` BinaryFormatter format).
pub(crate) fn encode_zzz_general_data_bin(json: &str) -> Vec<u8> {
    let plain = json.as_bytes();
    let mut enc = Vec::with_capacity(plain.len() + plain.len() / 2 + 16);
    let mut i: usize = 0;
    let mut j: usize = 0;
    while j < plain.len() {
        let mut n = i % ZZZ_SLEEPY_MAGIC.len();
        let mut ch = plain[j];
        if (ZZZ_SLEEPY_MAGIC[n] & 0xC0) == 0xC0 {
            let eepy = if ch >= 0x40 {
                ch = ch.wrapping_sub(0x40);
                1u8
            } else {
                0u8
            };
            enc.push(eepy ^ ZZZ_SLEEPY_MAGIC[n]);
            i += 1;
            n = i % ZZZ_SLEEPY_MAGIC.len();
        }
        enc.push(ch ^ ZZZ_SLEEPY_MAGIC[n]);
        i += 1;
        j += 1;
    }

    let mut out = Vec::with_capacity(ZZZ_GENERAL_DATA_HEADER.len() + 5 + enc.len() + 1);
    out.extend_from_slice(&ZZZ_GENERAL_DATA_HEADER);

    let mut v = enc.len();
    loop {
        let mut b = (v & 0x7F) as u8;
        v >>= 7;
        if v != 0 {
            b |= 0x80;
        }
        out.push(b);
        if v == 0 {
            break;
        }
    }

    out.extend_from_slice(&enc);
    out.push(ZZZ_GENERAL_DATA_FOOTER);
    out
}

struct JsonIntFieldSpan {
    key_start: usize,
    val_start: usize,
    val_end: usize,
}

fn find_top_level_json_int_field(json: &str, field: &str) -> Option<JsonIntFieldSpan> {
    let bytes = json.as_bytes();
    let n = bytes.len();
    let mut i = 0usize;
    let mut depth: usize = 0;

    while i < n {
        match bytes[i] {
            b'{' | b'[' => {
                depth += 1;
                i += 1;
            }
            b'}' | b']' => {
                depth = depth.saturating_sub(1);
                i += 1;
            }
            b'"' => {
                let key_start = i;
                i += 1;
                let str_start = i;
                let mut escaped = false;
                while i < n {
                    let b = bytes[i];
                    if escaped {
                        escaped = false;
                        i += 1;
                    } else if b == b'\\' {
                        escaped = true;
                        i += 1;
                    } else if b == b'"' {
                        break;
                    } else {
                        i += 1;
                    }
                }
                if i >= n {
                    return None;
                }
                let str_end = i;
                i += 1;

                if depth == 1 && &bytes[str_start..str_end] == field.as_bytes() {
                    let mut j = i;
                    while j < n && matches!(bytes[j], b' ' | b'\t' | b'\r' | b'\n') {
                        j += 1;
                    }
                    if j < n && bytes[j] == b':' {
                        j += 1;
                        while j < n && matches!(bytes[j], b' ' | b'\t' | b'\r' | b'\n') {
                            j += 1;
                        }
                        let val_start = j;
                        if j < n && bytes[j] == b'-' {
                            j += 1;
                        }
                        let digits_start = j;
                        while j < n && bytes[j].is_ascii_digit() {
                            j += 1;
                        }
                        if j > digits_start
                            && (j == n || !matches!(bytes[j], b'.' | b'e' | b'E'))
                        {
                            return Some(JsonIntFieldSpan {
                                key_start,
                                val_start,
                                val_end: j,
                            });
                        }
                    }
                }
            }
            _ => {
                i += 1;
            }
        }
    }

    None
}

pub(crate) fn read_zzz_general_data_int_field(json: &str, field: &str) -> Option<i64> {
    let span = find_top_level_json_int_field(json, field)?;
    json.get(span.val_start..span.val_end)?.parse::<i64>().ok()
}

/// Losslessly patch a top-level integer field in ZZZ's `GENERAL_DATA.bin` JSON,
/// preserving exact whitespace, key order, and all other fields.
pub(crate) fn patch_zzz_general_data_int_field(json: &str, field: &str, value: i64) -> String {
    if let Some(span) = find_top_level_json_int_field(json, field) {
        let mut out = String::with_capacity(json.len() + 16);
        out.push_str(&json[..span.val_start]);
        out.push_str(&value.to_string());
        out.push_str(&json[span.val_end..]);
        return out;
    }

    if let Some(open_idx) = json.find('{') {
        let rest = &json[open_idx + 1..];
        let is_empty = rest.trim_start().starts_with('}');
        let sep = if is_empty { "" } else { "," };
        return format!("{}\"{field}\" : {value}{sep}{rest}", &json[..open_idx + 1]);
    }

    json.to_string()
}

fn remove_zzz_general_data_int_field(json: &str, field: &str) -> String {
    let Some(span) = find_top_level_json_int_field(json, field) else {
        return json.to_string();
    };
    let bytes = json.as_bytes();

    // Prefer removing the preceding comma (preserves formatting of earlier fields cleanly)
    let mut prev = span.key_start;
    while prev > 0 && matches!(bytes[prev - 1], b' ' | b'\t' | b'\r' | b'\n') {
        prev -= 1;
    }
    if prev > 0 && bytes[prev - 1] == b',' {
        let mut out = String::with_capacity(json.len());
        out.push_str(&json[..prev - 1]);
        out.push_str(&json[span.val_end..]);
        return out;
    }

    // Otherwise remove trailing comma if present
    let mut next = span.val_end;
    while next < bytes.len() && matches!(bytes[next], b' ' | b'\t' | b'\r' | b'\n') {
        next += 1;
    }
    if next < bytes.len() && bytes[next] == b',' {
        let mut out = String::with_capacity(json.len());
        out.push_str(&json[..span.key_start]);
        out.push_str(&json[next + 1..]);
        return out;
    }

    let mut out = String::with_capacity(json.len());
    out.push_str(&json[..span.key_start]);
    out.push_str(&json[span.val_end..]);
    out
}

pub(crate) fn resolve_zzz_general_data_path_from_exe(exe_path: &str) -> Option<PathBuf> {
    let trimmed = exe_path.trim();
    if trimmed.is_empty() {
        return None;
    }
    let game_dir = Path::new(trimmed).parent()?;
    if game_dir.as_os_str().is_empty() {
        return None;
    }
    Some(
        game_dir
            .join("ZenlessZoneZero_Data")
            .join("Persistent")
            .join("LocalStorage")
            .join("GENERAL_DATA.bin"),
    )
}

#[cfg_attr(not(windows), allow(dead_code))]
fn resolve_zzz_general_data_path() -> Option<PathBuf> {
    let exe = crate::setup_manager::resolve_existing_game_exe_sync("ZenlessZoneZero")?;
    resolve_zzz_general_data_path_from_exe(&exe)
}

#[cfg_attr(not(windows), allow(dead_code))]
fn read_zzz_general_data_langs_from_path(path: &Path) -> Option<(Option<String>, Option<String>)> {
    if !path.is_file() {
        return None;
    }
    let bytes = fs::read(path).ok()?;
    let json = decode_zzz_general_data_bin(&bytes).ok()?;
    let text = read_zzz_general_data_int_field(&json, "DeviceLanguageType")
        .filter(|&n| n >= 1)
        .map(|n| zzz_text_from_int(n).to_string());
    let audio = read_zzz_general_data_int_field(&json, "DeviceLanguageVoiceType")
        .filter(|&n| n >= 1)
        .map(|n| zzz_audio_from_int(n).to_string());
    Some((text, audio))
}

#[cfg_attr(not(windows), allow(dead_code))]
fn write_zzz_general_data_langs_to_path(
    path: &Path,
    text_language: Option<&str>,
    audio_language: Option<&str>,
) -> Result<(), String> {
    if !path.is_file() {
        return Ok(());
    }
    let bytes = fs::read(path)
        .map_err(|e| format!("Failed to read ZZZ GENERAL_DATA.bin ({}): {e}", path.display()))?;
    let mut json = decode_zzz_general_data_bin(&bytes)?;
    if let Some(tl) = text_language.map(str::trim).filter(|s| !s.is_empty()) {
        json = patch_zzz_general_data_int_field(&json, "DeviceLanguageType", zzz_text_to_int(tl));
    }
    if let Some(al) = audio_language.map(str::trim).filter(|s| !s.is_empty()) {
        json = patch_zzz_general_data_int_field(
            &json,
            "DeviceLanguageVoiceType",
            zzz_audio_to_int(al),
        );
    }
    let encoded = encode_zzz_general_data_bin(&json);
    crate::http_client::atomic_write(path, &encoded)
        .map_err(|e| format!("Failed to write ZZZ GENERAL_DATA.bin ({}): {e}", path.display()))
}

fn endfield_lang_from_int(n: i32) -> &'static str {
    match n {
        0 => "cn",
        1 => "en",
        2 => "jp",
        3 => "kr",
        4 => "cht",
        _ => "en",
    }
}

fn endfield_lang_to_int(s: &str) -> u32 {
    match s {
        "cn" => 0,
        "jp" => 2,
        "kr" => 3,
        "cht" => 4,
        _ => 1,
    }
}

fn genshin_fps_from_grade(v: i32) -> i32 {
    match v {
        1 => 30,
        3 => 45,
        _ => 60,
    }
}

fn genshin_fps_to_grade(fps: i32) -> i32 {
    match fps {
        30 => 1,
        45 => 3,
        _ => 2,
    }
}

fn get_volatile_grade(grades: &[Value], key: i64, default: i32) -> i32 {
    grades
        .iter()
        .find(|g| g.get("key").and_then(|k| k.as_i64()) == Some(key))
        .and_then(|g| g.get("value").and_then(|v| v.as_i64()))
        .map(|v| v as i32)
        .unwrap_or(default)
}

fn set_volatile_grade(grades: &mut Vec<Value>, key: i64, val: i32) {
    if let Some(item) = grades
        .iter_mut()
        .find(|g| g.get("key").and_then(|k| k.as_i64()) == Some(key))
    {
        if let Some(obj) = item.as_object_mut() {
            obj.insert("value".to_string(), json!(val));
        }
    } else {
        grades.push(json!({ "key": key, "value": val }));
    }
}

fn halcyon_custom_args_path(game: &str) -> PathBuf {
    crate::api_common::halcyon_data_dir().join(format!("game_args_{game}.json"))
}

fn morimens_config_path() -> Option<PathBuf> {
    if let Some(resolved) = crate::setup_manager::resolve_existing_game_exe_sync("Morimens") {
        let exe = PathBuf::from(resolved);
        if let Some(dir) = exe.parent() {
            return Some(dir.join("z1_use.cfg"));
        }
    }
    let paths = crate::setup_manager::load_paths_config_sync();
    if let Some(entry) = paths.games.get("Morimens") {
        let exe = PathBuf::from(entry.game_exe.trim());
        if let Some(dir) = exe.parent() {
            let cfg = dir.join("z1_use.cfg");
            if cfg.exists() || exe.exists() || dir.exists() {
                return Some(cfg);
            }
        }
    }
    for drive in crate::game_detect::mounted_drives() {
        for rel in [
            r"SteamLibrary\steamapps\common\Morimens\z1_use.cfg",
            r"Program Files (x86)\Steam\steamapps\common\Morimens\z1_use.cfg",
            r"Steam\steamapps\common\Morimens\z1_use.cfg",
            r"Games\Morimens\z1_use.cfg",
            r"Morimens\z1_use.cfg",
        ] {
            let candidate = PathBuf::from(format!(r"{drive}\{rel}"));
            if candidate.exists() {
                return Some(candidate);
            }
        }
    }
    None
}

fn parse_morimens_resolution(raw: &str) -> Option<(i32, i32)> {
    let normalized = raw.trim().to_ascii_lowercase();
    let (w_str, h_str) = normalized.split_once('x')?;
    let w: i32 = w_str.trim().parse().ok()?;
    let h: i32 = h_str.trim().parse().ok()?;
    if (640..=7680).contains(&w) && (480..=4320).contains(&h) {
        Some((w, h))
    } else {
        None
    }
}

fn read_morimens_vol(obj: &serde_json::Map<String, Value>, primary: &str, fallback: &str) -> Option<i32> {
    obj.get(primary)
        .or_else(|| obj.get(fallback))
        .and_then(|v| v.as_f64())
        .map(|v| (v.round() as i32).clamp(0, 10))
}

fn apply_morimens_cfg_read(
    width: &mut i32,
    height: &mut i32,
    display_mode: &mut String,
    master_volume: &mut i32,
    bgm_volume: &mut i32,
    sfx_volume: &mut i32,
    voice_volume: &mut i32,
    mute_when_minimized: &mut bool,
    text_language: &mut String,
    registry_path: &mut String,
    note: &mut Option<String>,
) -> MorimensGraphicsSettings {
    let mut gfx = MorimensGraphicsSettings::default();
    if let Some(cfg_path) = morimens_config_path() {
        if let Ok(raw) = fs::read_to_string(&cfg_path) {
            if let Ok(Value::Object(obj)) = serde_json::from_str::<Value>(&raw) {
                gfx.config_file_found = true;
                *registry_path = cfg_path.to_string_lossy().to_string();

                if let Some(res_str) = obj
                    .get("SteamSystemSetting_WindowResolution_val")
                    .and_then(|v| v.as_str())
                {
                    if let Some((w, h)) = parse_morimens_resolution(res_str) {
                        *width = w;
                        *height = h;
                    }
                }

                if let Some(ws) = obj
                    .get("SteamSystemSetting_WindowSetting_val")
                    .and_then(|v| v.as_str())
                {
                    let lower = ws.trim().to_ascii_lowercase();
                    if lower.contains("borderless") || lower.contains("fullscreenwindow") {
                        *display_mode = "borderless".to_string();
                    } else if lower.contains("full") {
                        *display_mode = "fullscreen".to_string();
                    } else if lower.contains("window") {
                        *display_mode = "windowed".to_string();
                    }
                }

                if let Some(q) = obj
                    .get("SteamSystemSetting_GraphicQuality_val")
                    .and_then(|v| v.as_str())
                {
                    let trimmed = q.trim();
                    if !trimmed.is_empty() {
                        gfx.graphic_quality = trimmed.to_string();
                    }
                }

                if let Some(v) = read_morimens_vol(&obj, "SteamSystemSetting_Volume_val", "Audio_Main_Vol_val") {
                    *master_volume = v;
                }
                if let Some(v) = read_morimens_vol(&obj, "SteamSystemSetting_Music_val", "Audio_Mus_Vol_val") {
                    *bgm_volume = v;
                }
                if let Some(v) = read_morimens_vol(&obj, "SteamSystemSetting_SoundEffect_val", "Audio_Sfx_Vol_val") {
                    *sfx_volume = v;
                }
                if let Some(v) = read_morimens_vol(&obj, "SteamSystemSetting_Voice_val", "Audio_Voc_Vol_val") {
                    *voice_volume = v;
                }

                if let Some(bg_audio) = obj
                    .get("SteamSystemSetting_WindowNotFocusVoice_val")
                    .and_then(|v| v.as_str())
                {
                    *mute_when_minimized = !bg_audio.eq_ignore_ascii_case("ContinuousSound");
                }

                if let Some(lang) = obj
                    .get("SteamSystemSetting_LanguageWord_val")
                    .and_then(|v| v.as_str())
                {
                    let trimmed = lang.trim();
                    if !trimmed.is_empty() {
                        *text_language = trimmed.to_ascii_uppercase();
                    }
                }

                *note = Some(
                    "Reads & writes Morimens graphics, audio, display, and language settings in z1_use.cfg alongside Unity display PlayerPrefs."
                        .to_string(),
                );
                return gfx;
            }
        }
    }

    if text_language == "en" {
        *text_language = "EN".to_string();
    }
    *note = Some(
        "Morimens z1_use.cfg not found in the game folder yet. Launch Morimens once (or check its executable path in Settings) to sync graphics, audio, and language settings."
            .to_string(),
    );
    gfx
}

fn save_morimens_cfg(s: &FullGameSettings, w: i32, h: i32) -> Result<(), String> {
    let Some(cfg_path) = morimens_config_path() else {
        return Ok(());
    };
    let mut root: Value = if cfg_path.exists() {
        let raw = fs::read_to_string(&cfg_path)
            .map_err(|e| format!("Failed to read Morimens z1_use.cfg: {e}"))?;
        serde_json::from_str::<Value>(&raw)
            .map_err(|e| format!("Failed to parse Morimens z1_use.cfg: {e}"))?
    } else {
        json!({})
    };

    if let Some(obj) = root.as_object_mut() {
        obj.insert(
            "SteamSystemSetting_WindowResolution_val".to_string(),
            json!(format!("{w}x{h}")),
        );

        let existing_ws = obj
            .get("SteamSystemSetting_WindowSetting_val")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let next_ws = match s.display_mode.as_str() {
            "windowed" => "Window",
            "borderless" => {
                if existing_ws.eq_ignore_ascii_case("Borderless")
                    || existing_ws.eq_ignore_ascii_case("FullScreenWindow")
                {
                    existing_ws
                } else {
                    "FullScreen"
                }
            }
            _ => "FullScreen",
        };
        obj.insert(
            "SteamSystemSetting_WindowSetting_val".to_string(),
            json!(next_ws),
        );

        if let Some(mg) = &s.morimens_graphics {
            let q = mg.graphic_quality.trim();
            if !q.is_empty() {
                obj.insert(
                    "SteamSystemSetting_GraphicQuality_val".to_string(),
                    json!(q),
                );
            }
        }

        // Preserve sub-integer volume precision when the rounded 0..10 value did not change
        let update_vol = |map: &mut serde_json::Map<String, Value>,
                          primary: &str,
                          fallback: &str,
                          target: i32| {
            let clamped = target.clamp(0, 10);
            let existing_primary_same = map
                .get(primary)
                .and_then(|v| v.as_f64())
                .is_some_and(|v| (v.round() as i32).clamp(0, 10) == clamped);
            if !existing_primary_same {
                map.insert(primary.to_string(), json!(clamped));
            }
            let existing_fallback_same = map
                .get(fallback)
                .and_then(|v| v.as_f64())
                .is_some_and(|v| (v.round() as i32).clamp(0, 10) == clamped);
            if !existing_fallback_same {
                map.insert(fallback.to_string(), json!(clamped));
            }
        };

        update_vol(obj, "SteamSystemSetting_Volume_val", "Audio_Main_Vol_val", s.master_volume);
        update_vol(obj, "SteamSystemSetting_Music_val", "Audio_Mus_Vol_val", s.bgm_volume);
        update_vol(obj, "SteamSystemSetting_SoundEffect_val", "Audio_Sfx_Vol_val", s.sfx_volume);
        update_vol(obj, "SteamSystemSetting_Voice_val", "Audio_Voc_Vol_val", s.voice_volume);

        let existing_bg = obj
            .get("SteamSystemSetting_WindowNotFocusVoice_val")
            .and_then(|v| v.as_str())
            .unwrap_or("ContinuousSound")
            .to_string();
        let next_bg = if !s.mute_when_minimized {
            "ContinuousSound".to_string()
        } else if !existing_bg.eq_ignore_ascii_case("ContinuousSound") && !existing_bg.is_empty() {
            existing_bg
        } else {
            "Mute".to_string()
        };
        obj.insert(
            "SteamSystemSetting_WindowNotFocusVoice_val".to_string(),
            json!(next_bg),
        );

        let lang = s.text_language.trim();
        if !lang.is_empty() {
            obj.insert(
                "SteamSystemSetting_LanguageWord_val".to_string(),
                json!(lang.to_ascii_uppercase()),
            );
        }
    }

    let serialized = serde_json::to_string(&root)
        .map_err(|e| format!("Failed to serialize Morimens z1_use.cfg: {e}"))?;
    let tmp = cfg_path.with_extension("cfg.tmp");
    if fs::write(&tmp, &serialized).is_ok() {
        if fs::rename(&tmp, &cfg_path).is_err() {
            let _ = fs::remove_file(&tmp);
            fs::write(&cfg_path, &serialized)
                .map_err(|e| format!("Failed to write Morimens z1_use.cfg: {e}"))?;
        }
    } else {
        fs::write(&cfg_path, &serialized)
            .map_err(|e| format!("Failed to write Morimens z1_use.cfg: {e}"))?;
    }
    Ok(())
}

/* ===========================
   READ FULL GAME SETTINGS
=========================== */

#[cfg(windows)]
pub fn get_full_game_settings_sync(game: &str) -> Result<FullGameSettings, String> {
    if matches!(game, "WutheringWaves" | "FateGrandOrder") {
        let args_file = halcyon_custom_args_path(game);
        let mut use_custom_args = false;
        let mut custom_args = String::new();
        let mut boost_game_priority = false;
        let mut width = 1920;
        let mut height = 1080;
        let mut display_mode = "borderless".to_string();
        let mut use_custom_resolution = false;
        if let Ok(raw) = fs::read_to_string(&args_file) {
            if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                use_custom_args = v
                    .get("use_custom_args")
                    .and_then(|x| x.as_bool())
                    .unwrap_or(false);
                custom_args = v
                    .get("custom_args")
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
                boost_game_priority = v
                    .get("boost_game_priority")
                    .and_then(|x| x.as_bool())
                    .unwrap_or(false);
                if let Some(w) = v.get("width").and_then(|x| x.as_i64()) {
                    width = w as i32;
                }
                if let Some(h) = v.get("height").and_then(|x| x.as_i64()) {
                    height = h as i32;
                }
                if let Some(dm) = v.get("display_mode").and_then(|x| x.as_str()) {
                    if !dm.is_empty() {
                        display_mode = dm.to_string();
                    }
                }
                use_custom_resolution = v
                    .get("use_custom_resolution")
                    .and_then(|x| x.as_bool())
                    .unwrap_or(false);
            }
        }
        let note = Some(if game == "FateGrandOrder" {
            "Fate/Grand Order runs on Android emulators (such as MuMuPlayer 12), so it has no Windows Registry graphics, audio, or language settings. Configure your emulator executable in Settings → Games & Paths, and optionally set launch flags or priority boost here."
                .to_string()
        } else {
            "Wuthering Waves stores in-game graphics and audio presets inside its Unreal Engine config. Custom launch flags (such as -dx11, -dx12, or -windowed) and process priority boost configured here are applied whenever you launch via Halcyon's Play button."
                .to_string()
        });
        return Ok(FullGameSettings {
            game: game.to_string(),
            available: true,
            registry_path: args_file.to_string_lossy().to_string(),
            note,
            width,
            height,
            display_mode,
            use_custom_resolution,
            use_resizable_window: false,
            vsync: false,
            fps: 60,
            boost_game_priority,
            enable_hdr: false,
            master_volume: 10,
            bgm_volume: 10,
            sfx_volume: 10,
            voice_volume: 10,
            full_dynamic_range: true,
            use_surround_sound: false,
            mute_when_minimized: false,
            text_language: "en".to_string(),
            audio_language: "en".to_string(),
            use_custom_args,
            custom_args,
            genshin_graphics: None,
            hoyo_model_graphics: None,
            endfield_graphics: None,
            arknights_graphics: None,
            morimens_graphics: None,
        });
    }

    let subkey = subkey_for_game(game)?;
    let full_reg = format!("HKCU\\{subkey}");

    let Some(reg) = win_reg::RegKey::open_read(subkey) else {
        // NIKKE stores most graphics inside its own client files; Morimens stores them in z1_use.cfg
        let mut use_custom_args = false;
        let mut custom_args = String::new();
        let mut boost_game_priority = false;
        if game == "Nikke" || game == "Morimens" {
            let args_file = halcyon_custom_args_path(game);
            if let Ok(raw) = fs::read_to_string(&args_file) {
                if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                    use_custom_args = v.get("use_custom_args").and_then(|x| x.as_bool()).unwrap_or(false);
                    custom_args = v.get("custom_args").and_then(|x| x.as_str()).unwrap_or("").to_string();
                    boost_game_priority = v.get("boost_game_priority").and_then(|x| x.as_bool()).unwrap_or(false);
                }
            }
        }
        let mut width = 1920;
        let mut height = 1080;
        let mut display_mode = "borderless".to_string();
        let mut master_volume = 10;
        let mut bgm_volume = 10;
        let mut sfx_volume = 10;
        let mut voice_volume = 10;
        let mut mute_when_minimized = false;
        let mut text_language = if game == "Morimens" {
            "EN".to_string()
        } else {
            "en".to_string()
        };
        let mut registry_path = full_reg.clone();
        let mut note = Some(if game == "Nikke" {
            "NIKKE stores in-game graphics inside its client profile. Display flags, custom start-up arguments, and process priority boost are applied directly when clicking Play."
                .to_string()
        } else {
            format!("Registry key not found ({full_reg}). Launch the game once first.")
        });
        let morimens_graphics = if game == "Morimens" {
            Some(apply_morimens_cfg_read(
                &mut width,
                &mut height,
                &mut display_mode,
                &mut master_volume,
                &mut bgm_volume,
                &mut sfx_volume,
                &mut voice_volume,
                &mut mute_when_minimized,
                &mut text_language,
                &mut registry_path,
                &mut note,
            ))
        } else {
            None
        };
        return Ok(FullGameSettings {
            game: game.to_string(),
            available: game == "Nikke" || game == "Morimens",
            registry_path,
            note,
            width,
            height,
            display_mode,
            use_custom_resolution: false,
            use_resizable_window: false,
            vsync: false,
            fps: 60,
            boost_game_priority,
            enable_hdr: false,
            master_volume,
            bgm_volume,
            sfx_volume,
            voice_volume,
            full_dynamic_range: true,
            use_surround_sound: false,
            mute_when_minimized,
            text_language,
            audio_language: "en".to_string(),
            use_custom_args,
            custom_args,
            genshin_graphics: if game == "GenshinImpact" {
                Some(GenshinGraphicsSettings::default())
            } else {
                None
            },
            hoyo_model_graphics: if game == "StarRail" || game == "ZenlessZoneZero" {
                Some(HoyoModelGraphicsSettings::default())
            } else {
                None
            },
            endfield_graphics: if game == "Endfield" {
                Some(EndfieldGraphicsSettings::default())
            } else {
                None
            },
            arknights_graphics: if game == "Arknights" {
                Some(ArknightsGraphicsSettings::default())
            } else {
                None
            },
            morimens_graphics,
        });
    };

    let mut width = reg
        .read_i32("Screenmanager Resolution Width_h182942802")
        .unwrap_or(1920);
    let mut height = reg
        .read_i32("Screenmanager Resolution Height_h2627697771")
        .unwrap_or(1080);
    let fs_mode = reg
        .read_i32("Screenmanager Fullscreen mode_h3630240806")
        .unwrap_or(3);
    let mut display_mode = match fs_mode {
        0 => "fullscreen".to_string(),
        1 => "borderless".to_string(),
        _ => "windowed".to_string(),
    };

    // Collapse shared launcher settings (when present on Genshin / HSR / ZZZ)
    let collapse_screen: Value = reg
        .read_bin_utf8("CollapseLauncher_ScreenSetting")
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(Value::Null);
    let collapse_misc: Value = reg
        .read_bin_utf8("CollapseLauncher_Misc")
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(Value::Null);

    let use_custom_resolution = collapse_screen
        .get("UseCustomResolution")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let use_resizable_window = collapse_screen
        .get("UseResizableWindow")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    if collapse_screen
        .get("UseBorderlessScreen")
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
    {
        display_mode = "borderless".to_string();
    } else if collapse_screen
        .get("UseExclusiveFullscreen")
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
    {
        display_mode = "fullscreen".to_string();
    }

    let mut boost_game_priority = collapse_misc
        .get("UseGameBoost")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let mut use_custom_args = collapse_misc
        .get("UseCustomArguments")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let mut custom_args = reg
        .read_sz("CollapseLauncher_CustomArgs")
        .unwrap_or_default();

    let mut vsync = false;
    let mut fps = 60;
    let mut enable_hdr = reg.read_i32("WINDOWS_HDR_ON_h3132281285").unwrap_or(0) != 0;
    let mut master_volume = 10;
    let mut bgm_volume = 10;
    let mut sfx_volume = 10;
    let mut voice_volume = 10;
    let mut full_dynamic_range = true;
    let mut use_surround_sound = false;
    let mut mute_when_minimized = false;
    let mut text_language = "en".to_string();
    let mut audio_language = "en".to_string();
    let mut note: Option<String> = None;

    let mut genshin_graphics = None;
    let mut hoyo_model_graphics = None;
    let mut endfield_graphics = None;
    let mut arknights_graphics = None;
    let mut morimens_graphics = None;
    let mut registry_path = full_reg;

    match game {
        "GenshinImpact" => {
            let mut gfx = GenshinGraphicsSettings::default();
            if let Some(gen_str) = reg.read_bin_utf8("GENERAL_DATA_h2389025596") {
                if let Ok(gen_json) = serde_json::from_str::<Value>(&gen_str) {
                    if let Some(tl) = gen_json.get("deviceLanguageType").and_then(|v| v.as_i64()) {
                        text_language = genshin_text_from_int(tl).to_string();
                    }
                    if let Some(al) = gen_json
                        .get("deviceVoiceLanguageType")
                        .and_then(|v| v.as_i64())
                    {
                        audio_language = genshin_audio_from_int(al).to_string();
                    }
                    if let Some(g) = gen_json.get("gammaValue").and_then(|v| v.as_f64()) {
                        gfx.gamma = (g * 100.0).round() / 100.0;
                    }
                    if let Some(hdr) = gen_json.get("enableHDR").and_then(|v| v.as_bool()) {
                        enable_hdr = hdr;
                    }
                    if let Some(dis) = gen_json
                        .get("disableTeamPageBackgroundSwitch")
                        .and_then(|v| v.as_bool())
                    {
                        gfx.regional_party_bg = !dis;
                    }
                    if let Some(v) = gen_json.get("volumeGlobal").and_then(|v| v.as_i64()) {
                        master_volume = v.clamp(0, 10) as i32;
                    }
                    if let Some(v) = gen_json.get("volumeMusic").and_then(|v| v.as_i64()) {
                        bgm_volume = v.clamp(0, 10) as i32;
                    }
                    if let Some(v) = gen_json.get("volumeSFX").and_then(|v| v.as_i64()) {
                        sfx_volume = v.clamp(0, 10) as i32;
                    }
                    if let Some(v) = gen_json.get("volumeVoice").and_then(|v| v.as_i64()) {
                        voice_volume = v.clamp(0, 10) as i32;
                    }
                    if let Some(v) = gen_json.get("audioDynamicRange").and_then(|v| v.as_i64()) {
                        full_dynamic_range = v == 0;
                    }
                    if let Some(v) = gen_json.get("audioOutput").and_then(|v| v.as_i64()) {
                        use_surround_sound = v == 1;
                    }
                    if let Some(v) = gen_json
                        .get("muteAudioOnAppMinimized")
                        .and_then(|v| v.as_bool())
                    {
                        mute_when_minimized = v;
                    }

                    if let Some(gd_str) = gen_json.get("graphicsData").and_then(|v| v.as_str()) {
                        if let Ok(gd) = serde_json::from_str::<Value>(gd_str) {
                            if let Some(grades) =
                                gd.get("customVolatileGrades").and_then(|v| v.as_array())
                            {
                                fps = genshin_fps_from_grade(get_volatile_grade(grades, 1, 2));
                                gfx.render_scale = get_volatile_grade(grades, 2, 3);
                                gfx.shadow_quality = get_volatile_grade(grades, 3, 4);
                                gfx.visual_effects = get_volatile_grade(grades, 4, 4);
                                gfx.sfx_quality = get_volatile_grade(grades, 5, 4);
                                gfx.environment_detail = get_volatile_grade(grades, 6, 5);
                                vsync = get_volatile_grade(grades, 7, 1) == 2;
                                gfx.anti_aliasing = get_volatile_grade(grades, 8, 2);
                                gfx.volumetric_fog = get_volatile_grade(grades, 9, 2) == 2;
                                gfx.reflection = get_volatile_grade(grades, 10, 2) == 2;
                                gfx.motion_blur = get_volatile_grade(grades, 11, 1);
                                gfx.bloom = get_volatile_grade(grades, 12, 2) == 2;
                                gfx.crowd_density = get_volatile_grade(grades, 13, 2);
                                gfx.subsurface_scattering = get_volatile_grade(grades, 15, 3);
                                gfx.teammate_effects = get_volatile_grade(grades, 16, 3);
                                gfx.anisotropic_filtering = get_volatile_grade(grades, 17, 5);
                                gfx.global_illumination = get_volatile_grade(grades, 19, 4);
                                gfx.dynamic_char_resolution =
                                    get_volatile_grade(grades, 21, 2) == 2;
                            }
                        }
                    }
                }
            }
            genshin_graphics = Some(gfx);
        }
        "StarRail" | "ZenlessZoneZero" => {
            if let Some(res_str) = reg.read_bin_utf8("GraphicsSettings_PCResolution_h431323223") {
                if let Ok(rj) = serde_json::from_str::<Value>(&res_str) {
                    if let Some(w) = rj.get("width").and_then(|v| v.as_i64()) {
                        width = w as i32;
                    }
                    if let Some(h) = rj.get("height").and_then(|v| v.as_i64()) {
                        height = h as i32;
                    }
                    if let Some(is_fs) = rj
                        .get("isFullScreen")
                        .or_else(|| rj.get("isfullScreen"))
                        .and_then(|v| v.as_bool())
                    {
                        if is_fs && display_mode == "windowed" {
                            display_mode = "fullscreen".to_string();
                        }
                    }
                }
            }

            let mut model = HoyoModelGraphicsSettings::default();
            if game == "StarRail" {
                model.dlss_quality = Some(0);
            }
            if let Some(m_str) = reg.read_bin_utf8("GraphicsSettings_Model_h2986158309") {
                if let Ok(mj) = serde_json::from_str::<Value>(&m_str) {
                    if let Some(v) = mj.get("FPS").and_then(|x| x.as_i64()) {
                        fps = v as i32;
                    }
                    if let Some(v) = mj.get("EnableVSync").and_then(|x| x.as_bool()) {
                        vsync = v;
                    }
                    if let Some(v) = mj.get("RenderScale").and_then(|x| x.as_f64()) {
                        model.render_scale = (v * 100.0).round() / 100.0;
                    }
                    if let Some(v) = mj.get("AAMode").and_then(|x| x.as_i64()) {
                        model.aa_mode = v as i32;
                    }
                    if let Some(v) = mj.get("ResolutionQuality").and_then(|x| x.as_i64()) {
                        model.resolution_quality = v as i32;
                    }
                    if let Some(v) = mj.get("ShadowQuality").and_then(|x| x.as_i64()) {
                        model.shadow_quality = v as i32;
                    }
                    if let Some(v) = mj.get("LightQuality").and_then(|x| x.as_i64()) {
                        model.light_quality = v as i32;
                    }
                    if let Some(v) = mj.get("CharacterQuality").and_then(|x| x.as_i64()) {
                        model.character_quality = v as i32;
                    }
                    if let Some(v) = mj.get("EnvDetailQuality").and_then(|x| x.as_i64()) {
                        model.env_detail_quality = v as i32;
                    }
                    if let Some(v) = mj.get("ReflectionQuality").and_then(|x| x.as_i64()) {
                        model.reflection_quality = v as i32;
                    }
                    if let Some(v) = mj.get("SFXQuality").and_then(|x| x.as_i64()) {
                        model.sfx_quality = v as i32;
                    }
                    if let Some(v) = mj.get("BloomQuality").and_then(|x| x.as_i64()) {
                        model.bloom_quality = v as i32;
                    }
                    if let Some(v) = mj.get("EnableSelfShadow").and_then(|x| x.as_i64()) {
                        model.enable_self_shadow = v as i32;
                    }
                    if let Some(v) = mj
                        .get("EnableHalfResTransparent")
                        .and_then(|x| x.as_bool())
                    {
                        model.enable_half_res_transparent = v;
                    }
                    if let Some(v) = mj.get("DlssQuality").and_then(|x| x.as_i64()) {
                        model.dlss_quality = Some(v as i32);
                    }
                }
            }
            hoyo_model_graphics = Some(model);

            master_volume = reg
                .read_i32("AudioSettings_MasterVolume_h1622207037")
                .unwrap_or(10)
                .clamp(0, 10);
            bgm_volume = reg
                .read_i32("AudioSettings_BGMVolume_h240914409")
                .unwrap_or(10)
                .clamp(0, 10);
            sfx_volume = reg
                .read_i32("AudioSettings_SFXVolume_h2753520268")
                .unwrap_or(10)
                .clamp(0, 10);
            voice_volume = reg
                .read_i32("AudioSettings_VOVolume_h805685304")
                .unwrap_or(10)
                .clamp(0, 10);
            mute_when_minimized = reg
                .read_i32("AudioSettings_MuteOnLostFocus_h155528073")
                .unwrap_or(0)
                != 0;

            if game == "StarRail" {
                if let Some(t) = reg.read_bin_utf8("LanguageSettings_LocalTextLanguage_h2764291023")
                {
                    if !t.is_empty() {
                        text_language = t;
                    }
                }
                if let Some(a) =
                    reg.read_bin_utf8("LanguageSettings_LocalAudioLanguage_h882585060")
                {
                    if !a.is_empty() {
                        audio_language = a;
                    }
                }
            } else if let Some(gd_path) = resolve_zzz_general_data_path() {
                if let Some((tl, al)) = read_zzz_general_data_langs_from_path(&gd_path) {
                    if let Some(t) = tl {
                        text_language = t;
                    }
                    if let Some(a) = al {
                        audio_language = a;
                    }
                }
            }
        }
        "Endfield" => {
            if let Some(w) = reg.read_i32("video_resolution_width_h583690364") {
                if w >= 640 {
                    width = w;
                }
            }
            if let Some(h) = reg.read_i32("video_resolution_height_h2517654917") {
                if h >= 480 {
                    height = h;
                }
            }
            let vfs = reg.read_i32("video_full_screen_h1998742411").unwrap_or(fs_mode);
            display_mode = match vfs {
                0 => "windowed".to_string(),
                2 => "fullscreen".to_string(),
                _ => "borderless".to_string(),
            };

            let frame_mode = reg
                .read_i32("video_frame_rate_8_h697513772")
                .unwrap_or(1000);
            fps = match frame_mode {
                0 => 30,
                1000 => 60,
                2000 => 120,
                _ => 60,
            };

            let to_vol = |f: Option<f64>| -> i32 {
                ((f.unwrap_or(1.0).clamp(0.0, 1.0) * 10.0).round() as i32).clamp(0, 10)
            };
            master_volume = to_vol(reg.read_unity_float("audio_global_h50590663"));
            bgm_volume = to_vol(reg.read_unity_float("audio_music_h1556961229"));
            sfx_volume = to_vol(reg.read_unity_float("audio_sfx_h3763990721"));
            voice_volume = to_vol(reg.read_unity_float("audio_voice_h1583466330"));
            mute_when_minimized = reg
                .read_i32("audio_suspend_unfocused_h977418127")
                .unwrap_or(0)
                != 0;
            use_surround_sound = reg.read_i32("audio_spatial_h1252658110").unwrap_or(0) != 0;

            text_language = endfield_lang_from_int(
                reg.read_i32("language_text_change_h1448997164")
                    .unwrap_or(1),
            )
            .to_string();
            audio_language = endfield_lang_from_int(
                reg.read_i32("language_audio_h2756590110").unwrap_or(1),
            )
            .to_string();

            // Local Halcyon custom args file for Endfield
            let args_file = halcyon_custom_args_path(game);
            if let Ok(raw) = fs::read_to_string(&args_file) {
                if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                    use_custom_args = v
                        .get("use_custom_args")
                        .and_then(|x| x.as_bool())
                        .unwrap_or(false);
                    custom_args = v
                        .get("custom_args")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string();
                    boost_game_priority = v
                        .get("boost_game_priority")
                        .and_then(|x| x.as_bool())
                        .unwrap_or(false);
                }
            }

            endfield_graphics = Some(EndfieldGraphicsSettings {
                quality_preset: reg
                    .read_i32("video_quality_main_h2648490162")
                    .unwrap_or(1),
                custom_quality: reg
                    .read_i32("video_custom_quality_h2367254986")
                    .unwrap_or(0)
                    != 0,
                frame_rate_mode: frame_mode,
                frame_gen: reg
                    .read_i32("video_quality_framegen_1_h428217478")
                    .unwrap_or(3000),
                chromatic_aberration: reg
                    .read_i32("video_quality_chromatic_aberration_1_h1000454999")
                    .unwrap_or(1000)
                    != 0,
                controller_motion: reg
                    .read_i32("controller_motion_h1825822584")
                    .unwrap_or(1)
                    != 0,
                controller_trigger_effect: reg
                    .read_i32("controller_trigger_effect_h3653092886")
                    .unwrap_or(1)
                    != 0,
            });
            note = Some(
                "Reads & writes Gryphline's Unity PlayerPrefs directly in HKCU\\Software\\Gryphline\\Endfield."
                    .to_string(),
            );
        }
        "Arknights" => {
            let mut ak = ArknightsGraphicsSettings::default();
            if let Some(cs_str) = reg.read_bin_utf8("common_setting_h2012961537") {
                if let Ok(cs) = serde_json::from_str::<Value>(&cs_str) {
                    if let Some(v) = cs.get("musicVolume").and_then(|x| x.as_f64()) {
                        bgm_volume = ((v.clamp(0.0, 1.0) * 10.0).round() as i32).clamp(0, 10);
                    }
                    if let Some(v) = cs.get("seVolume").and_then(|x| x.as_f64()) {
                        sfx_volume = ((v.clamp(0.0, 1.0) * 10.0).round() as i32).clamp(0, 10);
                    }
                    if let Some(v) = cs.get("voiceVolumn").and_then(|x| x.as_f64()) {
                        voice_volume = ((v.clamp(0.0, 1.0) * 10.0).round() as i32).clamp(0, 10);
                    }
                    if let Some(v) = cs.get("enableVSync").and_then(|x| x.as_i64()) {
                        vsync = v != 0;
                    }
                    if let Some(v) = cs.get("fpsStrategy").and_then(|x| x.as_i64()) {
                        fps = match v {
                            0 => 30,
                            1 => 60,
                            _ => 120,
                        };
                    }
                    if let Some(v) = cs.get("performanceRate").and_then(|x| x.as_i64()) {
                        ak.performance_rate = v as i32;
                    }
                    if let Some(v) = cs.get("antialiasingFlag").and_then(|x| x.as_i64()) {
                        ak.antialiasing = v != 0;
                    }
                    if let Some(v) = cs.get("bloomFlag").and_then(|x| x.as_i64()) {
                        ak.bloom = v != 0;
                    }
                    if let Some(v) = cs.get("noVideoWhenHide").and_then(|x| x.as_i64()) {
                        ak.pause_video_when_hidden = v != 0;
                    }
                    if let Some(rs) = cs.get("resolutionSetting") {
                        let is_fs = rs.get("isFullScreen").and_then(|x| x.as_i64()).unwrap_or(1) != 0;
                        let is_bl = rs.get("isBorderless").and_then(|x| x.as_i64()).unwrap_or(1) != 0;
                        display_mode = if is_bl {
                            "borderless".to_string()
                        } else if is_fs {
                            "fullscreen".to_string()
                        } else {
                            "windowed".to_string()
                        };
                    }
                }
            }
            audio_language = match reg.read_i32("KEY_GLOBAL_VOICE_LANG_h2490449076").unwrap_or(1) {
                0 => "cn",
                1 => "jp",
                2 => "en",
                3 => "kr",
                _ => "jp",
            }
            .to_string();
            text_language = "en".to_string();

            let args_file = halcyon_custom_args_path(game);
            if let Ok(raw) = fs::read_to_string(&args_file) {
                if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                    use_custom_args = v.get("use_custom_args").and_then(|x| x.as_bool()).unwrap_or(false);
                    custom_args = v.get("custom_args").and_then(|x| x.as_str()).unwrap_or("").to_string();
                    boost_game_priority = v.get("boost_game_priority").and_then(|x| x.as_bool()).unwrap_or(false);
                }
            }
            arknights_graphics = Some(ak);
            note = Some(
                "Reads & writes Yostar Arknights PC settings in HKCU\\Software\\Yostar\\Arknights_EN."
                    .to_string(),
            );
        }
        "Nikke" | "Morimens" => {
            let args_file = halcyon_custom_args_path(game);
            if let Ok(raw) = fs::read_to_string(&args_file) {
                if let Ok(v) = serde_json::from_str::<Value>(&raw) {
                    use_custom_args = v.get("use_custom_args").and_then(|x| x.as_bool()).unwrap_or(false);
                    custom_args = v.get("custom_args").and_then(|x| x.as_str()).unwrap_or("").to_string();
                    boost_game_priority = v.get("boost_game_priority").and_then(|x| x.as_bool()).unwrap_or(false);
                }
            }
            if game == "Morimens" {
                morimens_graphics = Some(apply_morimens_cfg_read(
                    &mut width,
                    &mut height,
                    &mut display_mode,
                    &mut master_volume,
                    &mut bgm_volume,
                    &mut sfx_volume,
                    &mut voice_volume,
                    &mut mute_when_minimized,
                    &mut text_language,
                    &mut registry_path,
                    &mut note,
                ));
            }
        }
        _ => {}
    }

    Ok(FullGameSettings {
        game: game.to_string(),
        available: true,
        registry_path,
        note,
        width: width.clamp(640, 7680),
        height: height.clamp(480, 4320),
        display_mode,
        use_custom_resolution,
        use_resizable_window,
        vsync,
        fps,
        boost_game_priority,
        enable_hdr,
        master_volume,
        bgm_volume,
        sfx_volume,
        voice_volume,
        full_dynamic_range,
        use_surround_sound,
        mute_when_minimized,
        text_language,
        audio_language,
        use_custom_args,
        custom_args,
        genshin_graphics,
        hoyo_model_graphics,
        endfield_graphics,
        arknights_graphics,
        morimens_graphics,
    })
}

/* ===========================
   SAVE FULL GAME SETTINGS
=========================== */

#[cfg(windows)]
pub fn save_full_game_settings_sync(s: FullGameSettings) -> Result<(), String> {
    if matches!(s.game.as_str(), "WutheringWaves" | "FateGrandOrder") {
        let args_file = halcyon_custom_args_path(&s.game);
        if let Some(parent) = args_file.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create settings dir: {e}"))?;
        }
        let payload = json!({
            "use_custom_args": s.use_custom_args,
            "custom_args": s.custom_args.trim(),
            "boost_game_priority": s.boost_game_priority,
            "width": s.width.clamp(640, 7680),
            "height": s.height.clamp(480, 4320),
            "display_mode": s.display_mode,
            "use_custom_resolution": s.use_custom_resolution,
        });
        let text = serde_json::to_string_pretty(&payload)
            .map_err(|e| format!("Failed to serialize {} settings: {e}", s.game))?;
        fs::write(&args_file, text)
            .map_err(|e| format!("Failed to save {} settings: {e}", s.game))?;
        return Ok(());
    }

    let subkey = subkey_for_game(&s.game)?;
    let reg = win_reg::RegKey::open_write(subkey)?;

    let w = s.width.clamp(640, 7680);
    let h = s.height.clamp(480, 4320);
    let unity_fs_mode: u32 = match s.display_mode.as_str() {
        "fullscreen" => 0,
        "borderless" => 1,
        _ => 3,
    };
    let is_fullscreen_bool = s.display_mode != "windowed";

    // Core Unity Screenmanager keys (shared by all 4 Unity games)
    reg.write_dword("Screenmanager Resolution Width_h182942802", w as u32)?;
    reg.write_dword("Screenmanager Resolution Height_h2627697771", h as u32)?;
    reg.write_dword("Screenmanager Fullscreen mode_h3630240806", unity_fs_mode)?;

    // Keep CollapseLauncher_* metadata in sync for HoYo games so Collapse & Halcyon agree
    if matches!(s.game.as_str(), "GenshinImpact" | "StarRail" | "ZenlessZoneZero") {
        let mut screen_obj: Value = reg
            .read_bin_utf8("CollapseLauncher_ScreenSetting")
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_else(|| json!({}));
        if let Some(m) = screen_obj.as_object_mut() {
            m.insert(
                "UseCustomResolution".to_string(),
                json!(s.use_custom_resolution),
            );
            m.insert(
                "UseExclusiveFullscreen".to_string(),
                json!(s.display_mode == "fullscreen"),
            );
            m.insert(
                "UseBorderlessScreen".to_string(),
                json!(s.display_mode == "borderless"),
            );
            m.insert(
                "UseResizableWindow".to_string(),
                json!(s.use_resizable_window),
            );
        }
        if let Ok(serialized) = serde_json::to_string(&screen_obj) {
            let _ = reg.write_bin_utf8("CollapseLauncher_ScreenSetting", &serialized);
        }

        let mut misc_obj: Value = reg
            .read_bin_utf8("CollapseLauncher_Misc")
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_else(|| json!({}));
        if let Some(m) = misc_obj.as_object_mut() {
            m.insert("UseGameBoost".to_string(), json!(s.boost_game_priority));
            m.insert("UseCustomArguments".to_string(), json!(s.use_custom_args));
        }
        if let Ok(serialized) = serde_json::to_string(&misc_obj) {
            let _ = reg.write_bin_utf8("CollapseLauncher_Misc", &serialized);
        }
        let _ = reg.write_sz("CollapseLauncher_CustomArgs", &s.custom_args);
    }

    match s.game.as_str() {
        "GenshinImpact" => {
            reg.write_dword(
                "Screenmanager Is Fullscreen mode_h3981298716",
                if is_fullscreen_bool { 1 } else { 0 },
            )?;
            reg.write_dword(
                "WINDOWS_HDR_ON_h3132281285",
                if s.enable_hdr { 1 } else { 0 },
            )?;

            if let Some(gen_str) = reg.read_bin_utf8("GENERAL_DATA_h2389025596") {
                if let Ok(mut gen_json) = serde_json::from_str::<Value>(&gen_str) {
                    if let Some(obj) = gen_json.as_object_mut() {
                        obj.insert(
                            "deviceLanguageType".to_string(),
                            json!(genshin_text_to_int(&s.text_language)),
                        );
                        obj.insert(
                            "deviceVoiceLanguageType".to_string(),
                            json!(genshin_audio_to_int(&s.audio_language)),
                        );
                        obj.insert(
                            "volumeGlobal".to_string(),
                            json!(s.master_volume.clamp(0, 10)),
                        );
                        obj.insert(
                            "volumeMusic".to_string(),
                            json!(s.bgm_volume.clamp(0, 10)),
                        );
                        obj.insert("volumeSFX".to_string(), json!(s.sfx_volume.clamp(0, 10)));
                        obj.insert(
                            "volumeVoice".to_string(),
                            json!(s.voice_volume.clamp(0, 10)),
                        );
                        obj.insert(
                            "audioDynamicRange".to_string(),
                            json!(if s.full_dynamic_range { 0 } else { 1 }),
                        );
                        obj.insert(
                            "audioOutput".to_string(),
                            json!(if s.use_surround_sound { 1 } else { 0 }),
                        );
                        obj.insert(
                            "muteAudioOnAppMinimized".to_string(),
                            json!(s.mute_when_minimized),
                        );
                        obj.insert("enableHDR".to_string(), json!(s.enable_hdr));

                        if let Some(gfx) = &s.genshin_graphics {
                            obj.insert(
                                "gammaValue".to_string(),
                                json!(gfx.gamma.clamp(1.4, 3.0)),
                            );
                            obj.insert(
                                "disableTeamPageBackgroundSwitch".to_string(),
                                json!(!gfx.regional_party_bg),
                            );

                            let mut gd: Value = obj
                                .get("graphicsData")
                                .and_then(|v| v.as_str())
                                .and_then(|raw| serde_json::from_str(raw).ok())
                                .unwrap_or_else(|| {
                                    json!({
                                        "currentVolatielGrade": -1,
                                        "customVolatileGrades": []
                                    })
                                });
                            if let Some(gd_obj) = gd.as_object_mut() {
                                gd_obj.insert("currentVolatielGrade".to_string(), json!(-1));
                                let mut grades = gd_obj
                                    .get("customVolatileGrades")
                                    .and_then(|v| v.as_array())
                                    .cloned()
                                    .unwrap_or_default();
                                set_volatile_grade(&mut grades, 1, genshin_fps_to_grade(s.fps));
                                set_volatile_grade(&mut grades, 2, gfx.render_scale);
                                set_volatile_grade(&mut grades, 3, gfx.shadow_quality);
                                set_volatile_grade(&mut grades, 4, gfx.visual_effects);
                                set_volatile_grade(&mut grades, 5, gfx.sfx_quality);
                                set_volatile_grade(&mut grades, 6, gfx.environment_detail);
                                set_volatile_grade(&mut grades, 7, if s.vsync { 2 } else { 1 });
                                set_volatile_grade(&mut grades, 8, gfx.anti_aliasing);
                                set_volatile_grade(
                                    &mut grades,
                                    9,
                                    if gfx.volumetric_fog { 2 } else { 1 },
                                );
                                set_volatile_grade(
                                    &mut grades,
                                    10,
                                    if gfx.reflection { 2 } else { 1 },
                                );
                                set_volatile_grade(&mut grades, 11, gfx.motion_blur);
                                set_volatile_grade(
                                    &mut grades,
                                    12,
                                    if gfx.bloom { 2 } else { 1 },
                                );
                                set_volatile_grade(&mut grades, 13, gfx.crowd_density);
                                set_volatile_grade(&mut grades, 15, gfx.subsurface_scattering);
                                set_volatile_grade(&mut grades, 16, gfx.teammate_effects);
                                set_volatile_grade(&mut grades, 17, gfx.anisotropic_filtering);
                                set_volatile_grade(&mut grades, 19, gfx.global_illumination);
                                set_volatile_grade(
                                    &mut grades,
                                    21,
                                    if gfx.dynamic_char_resolution { 2 } else { 1 },
                                );
                                gd_obj.insert(
                                    "customVolatileGrades".to_string(),
                                    Value::Array(grades),
                                );
                            }
                            if let Ok(gd_str) = serde_json::to_string(&gd) {
                                obj.insert("graphicsData".to_string(), Value::String(gd_str));
                            }
                        }
                    }

                    let serialized = serde_json::to_string(&gen_json)
                        .map_err(|e| format!("Failed to serialize Genshin GENERAL_DATA: {e}"))?;
                    reg.write_bin_utf8("GENERAL_DATA_h2389025596", &serialized)?;
                }
            }
        }
        "StarRail" | "ZenlessZoneZero" => {
            let _ = reg.write_dword("Screenmanager Resolution Use Native_h1405027254", 0);
            if s.game == "ZenlessZoneZero" {
                let _ = reg.write_dword("Screenmanager Resolution Width Default_h680557497", w as u32);
                let _ = reg.write_dword(
                    "Screenmanager Resolution Height Default_h1380706816",
                    h as u32,
                );
                let _ = reg.write_dword(
                    "Screenmanager Fullscreen mode Default_h401710285",
                    unity_fs_mode,
                );
                let _ = reg.write_dword(
                    "Screenmanager Resolution Use Native Default_h1405981789",
                    0,
                );
            }
            let res_json = json!({
                "width": w,
                "height": h,
                "isFullScreen": is_fullscreen_bool
            })
            .to_string();
            reg.write_bin_utf8("GraphicsSettings_PCResolution_h431323223", &res_json)?;

            // Update GraphicsSettings_Model_h2986158309 preserving any unknown fields
            if let Some(m) = &s.hoyo_model_graphics {
                let mut mj: Value = reg
                    .read_bin_utf8("GraphicsSettings_Model_h2986158309")
                    .and_then(|raw| serde_json::from_str(&raw).ok())
                    .unwrap_or_else(|| json!({}));
                if let Some(obj) = mj.as_object_mut() {
                    obj.insert("FPS".to_string(), json!(s.fps));
                    obj.insert("EnableVSync".to_string(), json!(s.vsync));
                    obj.insert("RenderScale".to_string(), json!(m.render_scale));
                    obj.insert("AAMode".to_string(), json!(m.aa_mode));
                    obj.insert("ResolutionQuality".to_string(), json!(m.resolution_quality));
                    obj.insert("ShadowQuality".to_string(), json!(m.shadow_quality));
                    obj.insert("LightQuality".to_string(), json!(m.light_quality));
                    obj.insert("CharacterQuality".to_string(), json!(m.character_quality));
                    obj.insert("EnvDetailQuality".to_string(), json!(m.env_detail_quality));
                    obj.insert("ReflectionQuality".to_string(), json!(m.reflection_quality));
                    obj.insert("SFXQuality".to_string(), json!(m.sfx_quality));
                    obj.insert("BloomQuality".to_string(), json!(m.bloom_quality));
                    obj.insert("EnableSelfShadow".to_string(), json!(m.enable_self_shadow));
                    obj.insert(
                        "EnableHalfResTransparent".to_string(),
                        json!(m.enable_half_res_transparent),
                    );
                    if let Some(dlss) = m.dlss_quality {
                        obj.insert("DlssQuality".to_string(), json!(dlss));
                    }
                }
                let serialized = serde_json::to_string(&mj)
                    .map_err(|e| format!("Failed to serialize GraphicsSettings_Model: {e}"))?;
                reg.write_bin_utf8("GraphicsSettings_Model_h2986158309", &serialized)?;
                // 0 = Custom graphics preset so the game respects GraphicsSettings_Model
                let _ = reg.write_dword("GraphicsSettings_GraphicsQuality_h523255858", 0);
            }

            // Audio
            reg.write_dword(
                "AudioSettings_MasterVolume_h1622207037",
                s.master_volume.clamp(0, 10) as u32,
            )?;
            reg.write_dword(
                "AudioSettings_BGMVolume_h240914409",
                s.bgm_volume.clamp(0, 10) as u32,
            )?;
            reg.write_dword(
                "AudioSettings_SFXVolume_h2753520268",
                s.sfx_volume.clamp(0, 10) as u32,
            )?;
            reg.write_dword(
                "AudioSettings_VOVolume_h805685304",
                s.voice_volume.clamp(0, 10) as u32,
            )?;
            if s.game == "StarRail" {
                let _ = reg.write_dword(
                    "AudioSettings_MuteOnLostFocus_h155528073",
                    if s.mute_when_minimized { 1 } else { 0 },
                );

                // Language (HSR stores text & audio language in Registry)
                if !s.text_language.trim().is_empty() {
                    reg.write_bin_utf8(
                        "LanguageSettings_LocalTextLanguage_h2764291023",
                        s.text_language.trim(),
                    )?;
                }
                if !s.audio_language.trim().is_empty() {
                    reg.write_bin_utf8(
                        "LanguageSettings_LocalAudioLanguage_h882585060",
                        s.audio_language.trim(),
                    )?;
                }
            } else if let Some(gd_path) = resolve_zzz_general_data_path() {
                // ZZZ stores text & voice language in GENERAL_DATA.bin (Sleepy codec), not Registry
                write_zzz_general_data_langs_to_path(
                    &gd_path,
                    Some(&s.text_language),
                    Some(&s.audio_language),
                )?;
            }
        }
        "Endfield" => {
            let _ = reg.write_dword("Screenmanager Resolution Use Native_h1405027254", 0);
            reg.write_dword("video_resolution_width_h583690364", w as u32)?;
            reg.write_dword("video_resolution_height_h2517654917", h as u32)?;
            let vfs: u32 = match s.display_mode.as_str() {
                "windowed" => 0,
                "fullscreen" => 2,
                _ => 1,
            };
            reg.write_dword("video_full_screen_h1998742411", vfs)?;

            if let Some(ef) = &s.endfield_graphics {
                reg.write_dword("video_quality_main_h2648490162", ef.quality_preset as u32)?;
                reg.write_dword(
                    "video_custom_quality_h2367254986",
                    if ef.custom_quality { 1 } else { 0 },
                )?;
                let fr_code: u32 = match s.fps {
                    30 => 0,
                    120 => 2000,
                    _ => ef.frame_rate_mode.max(0) as u32,
                };
                reg.write_dword("video_frame_rate_8_h697513772", fr_code)?;
                reg.write_dword("video_quality_framegen_1_h428217478", ef.frame_gen as u32)?;
                reg.write_dword(
                    "video_quality_chromatic_aberration_1_h1000454999",
                    if ef.chromatic_aberration { 1000 } else { 0 },
                )?;
                reg.write_dword(
                    "controller_motion_h1825822584",
                    if ef.controller_motion { 1 } else { 0 },
                )?;
                reg.write_dword(
                    "controller_trigger_effect_h3653092886",
                    if ef.controller_trigger_effect { 1 } else { 0 },
                )?;
            }

            // Audio (Unity 8-byte f64-as-REG_DWORD, 0.0..=1.0)
            reg.write_unity_float(
                "audio_global_h50590663",
                (s.master_volume.clamp(0, 10) as f64) / 10.0,
            )?;
            reg.write_unity_float(
                "audio_music_h1556961229",
                (s.bgm_volume.clamp(0, 10) as f64) / 10.0,
            )?;
            reg.write_unity_float(
                "audio_sfx_h3763990721",
                (s.sfx_volume.clamp(0, 10) as f64) / 10.0,
            )?;
            reg.write_unity_float(
                "audio_voice_h1583466330",
                (s.voice_volume.clamp(0, 10) as f64) / 10.0,
            )?;
            reg.write_dword(
                "audio_suspend_unfocused_h977418127",
                if s.mute_when_minimized { 1 } else { 0 },
            )?;
            reg.write_dword(
                "audio_spatial_h1252658110",
                if s.use_surround_sound { 1 } else { 0 },
            )?;

            // Language
            reg.write_dword(
                "language_text_change_h1448997164",
                endfield_lang_to_int(&s.text_language),
            )?;
            reg.write_dword(
                "language_audio_h2756590110",
                endfield_lang_to_int(&s.audio_language),
            )?;

            // Save custom args locally for Endfield
            let args_file = halcyon_custom_args_path(&s.game);
            if let Some(parent) = args_file.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let payload = json!({
                "use_custom_args": s.use_custom_args,
                "custom_args": s.custom_args,
                "boost_game_priority": s.boost_game_priority
            });
            let _ = fs::write(
                &args_file,
                serde_json::to_string_pretty(&payload).unwrap_or_default(),
            );
        }
        "Arknights" => {
            if s.display_mode == "windowed" {
                let _ = reg.write_dword("Screenmanager Resolution Window Width_h2524650974", w as u32);
                let _ = reg.write_dword("Screenmanager Resolution Window Height_h1684712807", h as u32);
            }
            let _ = reg.write_dword("Screenmanager Resolution Use Native_h1405027254", 0);
            if let Some(cs_str) = reg.read_bin_utf8("common_setting_h2012961537") {
                if let Ok(mut cs) = serde_json::from_str::<Value>(&cs_str) {
                    if let Some(obj) = cs.as_object_mut() {
                        obj.insert(
                            "musicVolume".to_string(),
                            json!((s.bgm_volume.clamp(0, 10) as f64) / 10.0),
                        );
                        obj.insert(
                            "seVolume".to_string(),
                            json!((s.sfx_volume.clamp(0, 10) as f64) / 10.0),
                        );
                        obj.insert(
                            "voiceVolumn".to_string(),
                            json!((s.voice_volume.clamp(0, 10) as f64) / 10.0),
                        );
                        obj.insert(
                            "enableVSync".to_string(),
                            json!(if s.vsync { 1 } else { 0 }),
                        );
                        let fps_strat = match s.fps {
                            30 => 0,
                            60 => 1,
                            _ => 2,
                        };
                        obj.insert("fpsStrategy".to_string(), json!(fps_strat));
                        if let Some(ak) = &s.arknights_graphics {
                            obj.insert("performanceRate".to_string(), json!(ak.performance_rate));
                            obj.insert(
                                "antialiasingFlag".to_string(),
                                json!(if ak.antialiasing { 1 } else { 0 }),
                            );
                            obj.insert("bloomFlag".to_string(), json!(if ak.bloom { 1 } else { 0 }));
                            obj.insert(
                                "noVideoWhenHide".to_string(),
                                json!(if ak.pause_video_when_hidden { 1 } else { 0 }),
                            );
                        }
                        obj.insert(
                            "resolutionSetting".to_string(),
                            json!({
                                "width": if s.display_mode == "windowed" { w } else { 0 },
                                "height": if s.display_mode == "windowed" { h } else { 0 },
                                "isFullScreen": if s.display_mode != "windowed" { 1 } else { 0 },
                                "isBorderless": if s.display_mode == "borderless" { 1 } else { 0 }
                            }),
                        );
                    }
                    if let Ok(serialized) = serde_json::to_string(&cs) {
                        reg.write_bin_utf8("common_setting_h2012961537", &serialized)?;
                    }
                }
            }
            let voice_code: u32 = match s.audio_language.as_str() {
                "cn" => 0,
                "en" => 2,
                "kr" => 3,
                _ => 1,
            };
            let _ = reg.write_dword("KEY_GLOBAL_VOICE_LANG_h2490449076", voice_code);

            let args_file = halcyon_custom_args_path(&s.game);
            if let Some(parent) = args_file.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let payload = json!({
                "use_custom_args": s.use_custom_args,
                "custom_args": s.custom_args,
                "boost_game_priority": s.boost_game_priority
            });
            let _ = fs::write(
                &args_file,
                serde_json::to_string_pretty(&payload).unwrap_or_default(),
            );
        }
        "Nikke" | "Morimens" => {
            if s.game == "Morimens" {
                save_morimens_cfg(&s, w, h)?;
            }
            let args_file = halcyon_custom_args_path(&s.game);
            if let Some(parent) = args_file.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let payload = json!({
                "use_custom_args": s.use_custom_args,
                "custom_args": s.custom_args,
                "boost_game_priority": s.boost_game_priority
            });
            let _ = fs::write(
                &args_file,
                serde_json::to_string_pretty(&payload).unwrap_or_default(),
            );
        }
        _ => {}
    }

    Ok(())
}

#[cfg(not(windows))]
pub fn get_full_game_settings_sync(game: &str) -> Result<FullGameSettings, String> {
    Err(format!("Windows Registry is not available on this OS ({game})"))
}

#[cfg(not(windows))]
pub fn save_full_game_settings_sync(_s: FullGameSettings) -> Result<(), String> {
    Err("Windows Registry is not available on this OS".to_string())
}

/* ===========================
   PUBLIC SYNC API
=========================== */

pub fn get_game_display_lang_sync(game: &str) -> Result<GameDisplayLangSettings, String> {
    let full = get_full_game_settings_sync(game)?;
    Ok(GameDisplayLangSettings {
        game: full.game,
        available: full.available,
        width: full.width,
        height: full.height,
        fullscreen: full.display_mode != "windowed",
        text_language: full.text_language,
        audio_language: full.audio_language,
        note: full.note,
    })
}

pub fn save_game_display_lang_sync(settings: GameDisplayLangSettings) -> Result<(), String> {
    let mut full = get_full_game_settings_sync(&settings.game)?;
    full.width = settings.width;
    full.height = settings.height;
    full.display_mode = if settings.fullscreen {
        "borderless".to_string()
    } else {
        "windowed".to_string()
    };
    full.text_language = settings.text_language;
    full.audio_language = settings.audio_language;
    save_full_game_settings_sync(full)
}

/* ===========================
   MANDATORY BOT-RUN DISPLAY, LANGUAGE & IN-GAME ENVIRONMENT MANAGER
   ===========================
   Verified per-game bot environment requirements:

   | GameId          | Bot                | Registry Subkey                          | Resolution & Mode        | Locked Language & Extra In-Game Settings                           |
   |-----------------|--------------------|------------------------------------------|--------------------------|--------------------------------------------------------------------|
   | GenshinImpact   | BetterGI           | HKCU\Software\miHoYo\Genshin Impact      | 1920x1080 Windowed       | Simplified Chinese (cn) + Auto-HDR off; GENERAL_DATA: inputData    |
   |                 |                    |                                          |                          | mouse sense 2 (slider 3), gammaValue 2.200000047683716,            |
   |                 |                    |                                          |                          | miniMapConfig 1 (Lock Direction)                                   |
   | StarRail        | March7thAssistant  | HKCU\Software\Cognosphere\Star Rail      | 1920x1080 Windowed       | Simplified Chinese (cn) + Auto-HDR off — required by M7A OCR       |
   | ZenlessZoneZero | OneDragon          | HKCU\Software\miHoYo\ZenlessZoneZero     | 1920x1080 Windowed       | Simplified Chinese (cn) + Auto-HDR off — required by OneDragon OCR |
   | Endfield        | MaaEnd             | HKCU\Software\Gryphline\Endfield         | 1920x1080 Windowed       | Simplified Chinese (cn) + Auto-HDR off — required by MaaEnd OCR    |
   | Arknights       | MAA                | HKCU\Software\Yostar\Arknights_EN        | 1280x720 Windowed (PC)   | UI scale 100% (uiScaler 1.0); text language unchanged (ADB skips)  |
   | Nikke           | NIKKEAutoScript    | HKCU\Software\com_proximabeta\NIKKE      | Windowed only (no res)   | Unchanged (NKAS manages 720x1280 portrait via VDD/rotation; lang   |
   |                 |                    |                                          |                          | is stored inside NIKKE's client profile, not Windows Registry)     |
   | FateGrandOrder  | MaaFgo             | None (Android emulator / ADB)            | Emulator-managed (skip)  | Emulator-managed (skip cleanly without error)                      |
*/

const ENV_BACKUP_VERSION: u32 = 1;
#[cfg(test)]
const REG_SZ_TYPE: u32 = 1;
const REG_BINARY_TYPE: u32 = 3;
const REG_DWORD_TYPE: u32 = 4;
const DIRECTX_GPU_PREFS_SUBKEY: &str = r"Software\Microsoft\DirectX\UserGpuPreferences";
const GENSHIN_BOT_GAMMA_VALUE: f64 = 2.200000047683716;
const GENSHIN_BOT_MINIMAP_LOCK: i64 = 1;
const GENSHIN_BOT_MOUSE_SENSE_INDEX: i64 = 2;
/// Arknights PC client's `common_setting.uiScaler` slider is normalized from `0.0`
/// (far left = ~90% PC default) to `1.0` (far right = 100% full mobile scale required by MAA).
const ARKNIGHTS_BOT_UI_SCALER: f64 = 1.0;
const GENSHIN_INPUT_SENSE_KEYS: [&str; 4] = [
    "mouseSenseIndex",
    "mouseSenseIndexY",
    "mouseFocusSenseIndex",
    "mouseFocusSenseIndexY",
];

/// Serializes all read-modify-write operations on `active_game_env_backup.json` within this process.
static ENV_BACKUP_FILE_LOCK: Mutex<()> = Mutex::new(());

fn env_backup_lock() -> std::sync::MutexGuard<'static, ()> {
    ENV_BACKUP_FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn active_game_env_backup_path() -> PathBuf {
    crate::api_common::halcyon_data_dir().join("active_game_env_backup.json")
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct BotEnvProfile {
    pub game: String,
    pub bot_name: Option<String>,
    pub applies: bool,
    pub width: Option<i32>,
    pub height: Option<i32>,
    pub display_mode: Option<String>,
    pub text_language: Option<String>,
    pub text_language_label: Option<String>,
    pub summary: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct BotEnvRecoveryReport {
    pub restored_games: Vec<String>,
    pub skipped_running_games: Vec<String>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
struct RegValueBackup {
    existed: bool,
    #[serde(default)]
    reg_type: u32,
    #[serde(default)]
    data_b64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
struct GenshinGeneralDataLangBackup {
    existed: bool,
    #[serde(default)]
    device_language_type: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
struct ZzzGeneralDataLangBackup {
    path: String,
    existed: bool,
    #[serde(default)]
    device_language_type: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
struct JsonFieldBackup {
    existed: bool,
    #[serde(default)]
    value: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
struct GenshinGeneralDataExtraBackup {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    gamma_value: Option<JsonFieldBackup>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    mini_map_config: Option<JsonFieldBackup>,
    #[serde(default)]
    input_data_existed: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    mouse_sense_index: Option<JsonFieldBackup>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    mouse_sense_index_y: Option<JsonFieldBackup>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    mouse_focus_sense_index: Option<JsonFieldBackup>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    mouse_focus_sense_index_y: Option<JsonFieldBackup>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
struct ArknightsResolutionBackup {
    existed: bool,
    #[serde(default)]
    value: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
struct AutoHdrBackup {
    value_name: String,
    existed: bool,
    #[serde(default)]
    original_value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct GameEnvBackupEntry {
    game: String,
    registry_subkey: String,
    created_at: String,
    #[serde(default)]
    values: BTreeMap<String, RegValueBackup>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    genshin_general_data_lang: Option<GenshinGeneralDataLangBackup>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    genshin_general_data_extra: Option<GenshinGeneralDataExtraBackup>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    zzz_general_data_lang: Option<ZzzGeneralDataLangBackup>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    arknights_resolution_setting: Option<ArknightsResolutionBackup>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    arknights_ui_scaler: Option<JsonFieldBackup>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    directx_auto_hdr: Option<AutoHdrBackup>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ActiveGameEnvBackup {
    #[serde(default = "default_env_backup_version")]
    version: u32,
    #[serde(default)]
    games: BTreeMap<String, GameEnvBackupEntry>,
}

fn default_env_backup_version() -> u32 {
    ENV_BACKUP_VERSION
}

impl Default for ActiveGameEnvBackup {
    fn default() -> Self {
        Self {
            version: ENV_BACKUP_VERSION,
            games: BTreeMap::new(),
        }
    }
}

fn language_display_label(code: &str) -> &'static str {
    match code {
        "cn" => "Simplified Chinese",
        "cht" => "Traditional Chinese",
        "en" => "English",
        "jp" => "Japanese",
        "kr" => "Korean",
        "fr" => "French",
        "de" => "German",
        "es" => "Spanish",
        "pt" => "Portuguese",
        "ru" => "Russian",
        "th" => "Thai",
        "vi" => "Vietnamese",
        "id" => "Indonesian",
        "tr" => "Turkish",
        "it" => "Italian",
        _ => "Simplified Chinese",
    }
}

/// Pure resolver used by both runtime and unit tests.
/// All bots whose OCR/template pipelines require Simplified Chinese (`GenshinImpact`,
/// `StarRail`, `ZenlessZoneZero`, `Endfield`) are strictly locked to `"cn"` + `1920x1080`
/// Windowed + Windows Auto-HDR off so user/config drift can never break automation.
pub(crate) fn build_bot_env_profile(game: &str) -> BotEnvProfile {
    let bot_name = crate::game_meta::by_id(game)
        .and_then(|g| g.bot_name)
        .map(str::to_string);

    match game {
        "GenshinImpact" => {
            let lang = "cn";
            let lang_label = language_display_label(lang);
            BotEnvProfile {
                game: game.to_string(),
                bot_name,
                applies: true,
                width: Some(1920),
                height: Some(1080),
                display_mode: Some("windowed".to_string()),
                text_language: Some(lang.to_string()),
                text_language_label: Some(lang_label.to_string()),
                summary: format!(
                    "1920×1080 Windowed · {lang_label} · Auto-HDR off · Sensitivity 3 · Default brightness · Locked minimap"
                ),
                detail: format!(
                    "Locked for BetterGI OCR and computer vision. During bot runs, Halcyon temporarily switches Genshin Impact to 1920×1080 Windowed · {lang_label} with Windows Auto-HDR off, BitBlt capture, camera sensitivity 3, default brightness, and locked minimap, then restores your personal in-game settings afterward."
                ),
            }
        }
        "StarRail" => {
            let lang = "cn";
            let lang_label = language_display_label(lang);
            BotEnvProfile {
                game: game.to_string(),
                bot_name,
                applies: true,
                width: Some(1920),
                height: Some(1080),
                display_mode: Some("windowed".to_string()),
                text_language: Some(lang.to_string()),
                text_language_label: Some(lang_label.to_string()),
                summary: format!("1920×1080 Windowed · {lang_label} · Auto-HDR off"),
                detail: format!(
                    "Locked for March7thAssistant OCR. During bot runs, Halcyon temporarily switches Honkai: Star Rail to 1920×1080 Windowed · {lang_label} with Windows Auto-HDR off, then restores your personal in-game settings afterward."
                ),
            }
        }
        "ZenlessZoneZero" => {
            let lang = "cn";
            let lang_label = language_display_label(lang);
            BotEnvProfile {
                game: game.to_string(),
                bot_name,
                applies: true,
                width: Some(1920),
                height: Some(1080),
                display_mode: Some("windowed".to_string()),
                text_language: Some(lang.to_string()),
                text_language_label: Some(lang_label.to_string()),
                summary: format!("1920×1080 Windowed · {lang_label} · Auto-HDR off"),
                detail: format!(
                    "Locked for OneDragon OCR and template matching. During bot runs, Halcyon temporarily switches Zenless Zone Zero to 1920×1080 Windowed · {lang_label} with Windows Auto-HDR off, then restores your personal in-game settings afterward."
                ),
            }
        }
        "Endfield" => {
            let lang = "cn";
            let lang_label = language_display_label(lang);
            BotEnvProfile {
                game: game.to_string(),
                bot_name,
                applies: true,
                width: Some(1920),
                height: Some(1080),
                display_mode: Some("windowed".to_string()),
                text_language: Some(lang.to_string()),
                text_language_label: Some(lang_label.to_string()),
                summary: format!(
                    "1920×1080 Windowed · {lang_label} · Auto-HDR off · Win32 Foreground"
                ),
                detail: format!(
                    "Locked for MaaEnd OCR and foreground input. During bot runs, Halcyon temporarily switches Arknights: Endfield to 1920×1080 Windowed · {lang_label} with Windows Auto-HDR off and Win32 Foreground capture, then restores your personal in-game settings afterward."
                ),
            }
        }
        "Arknights" => BotEnvProfile {
            game: game.to_string(),
            bot_name,
            applies: true,
            width: Some(1280),
            height: Some(720),
            display_mode: Some("windowed".to_string()),
            text_language: None,
            text_language_label: None,
            summary: "1280×720 Windowed · UI scale 100% (PC client)".to_string(),
            detail: "Locked for MAA on the Arknights PC client (1280×720 Windowed matches MAA's native 16:9 canvas and never gets DWM-clamped on 1080p displays). During bot runs, Halcyon temporarily switches the PC client to 1280×720 Windowed · UI scale 100% and restores your personal in-game settings afterward. Emulator/ADB setups are left untouched."
                .to_string(),
        },
        "Nikke" => BotEnvProfile {
            game: game.to_string(),
            bot_name,
            applies: true,
            width: None,
            height: None,
            display_mode: Some("windowed".to_string()),
            text_language: None,
            text_language_label: None,
            summary: "Windowed mode (portrait size managed by NKAS)".to_string(),
            detail: "During bot runs, Halcyon ensures NIKKE launches in Windowed mode and restores your display mode afterward. NKAS manages its 720×1280 portrait layout and in-game client language directly."
                .to_string(),
        },
        "FateGrandOrder" => BotEnvProfile {
            game: game.to_string(),
            bot_name,
            applies: false,
            width: None,
            height: None,
            display_mode: None,
            text_language: None,
            text_language_label: None,
            summary: "Emulator-managed (1280×720 16:9)".to_string(),
            detail: "Fate/Grand Order runs inside an Android emulator via ADB, so Halcyon does not alter Windows Registry display or language settings during MaaFgo runs."
                .to_string(),
        },
        _ => BotEnvProfile {
            game: game.to_string(),
            bot_name,
            applies: false,
            width: None,
            height: None,
            display_mode: None,
            text_language: None,
            text_language_label: None,
            summary: String::new(),
            detail: String::new(),
        },
    }
}

/// Resolve the locked bot-run display & language profile for `game`.
pub fn resolve_bot_env_profile_sync(game: &str) -> BotEnvProfile {
    build_bot_env_profile(game)
}

/// Abstraction over HKCU registry access so the crash-safe snapshot/apply/restore state
/// machine can be thoroughly unit-tested without touching the host Windows Registry.
trait RegistryKeyOps {
    fn read_raw(&self, name: &str) -> Option<(u32, Vec<u8>)>;
    fn read_bin_utf8(&self, name: &str) -> Option<String>;
    fn read_sz(&self, name: &str) -> Option<String>;
    fn write_raw(&self, name: &str, typ: u32, data: &[u8]) -> Result<(), String>;
    fn write_dword(&self, name: &str, val: u32) -> Result<(), String>;
    fn write_bin_utf8(&self, name: &str, s: &str) -> Result<(), String>;
    fn write_sz(&self, name: &str, s: &str) -> Result<(), String>;
    fn delete_value(&self, name: &str) -> Result<(), String>;
}

trait RegistryStore {
    type Key: RegistryKeyOps;
    fn open_existing_rw(&self, subkey: &str) -> Result<Option<Self::Key>, String>;
    fn open_or_create_rw(&self, subkey: &str) -> Result<Self::Key, String>;
    fn list_value_names(&self, subkey: &str) -> Vec<String>;
}

#[cfg(windows)]
impl RegistryKeyOps for win_reg::RegKey {
    fn read_raw(&self, name: &str) -> Option<(u32, Vec<u8>)> {
        win_reg::RegKey::read_raw(self, name)
    }
    fn read_bin_utf8(&self, name: &str) -> Option<String> {
        win_reg::RegKey::read_bin_utf8(self, name)
    }
    fn read_sz(&self, name: &str) -> Option<String> {
        win_reg::RegKey::read_sz(self, name)
    }
    fn write_raw(&self, name: &str, typ: u32, data: &[u8]) -> Result<(), String> {
        win_reg::RegKey::write_raw(self, name, typ, data)
    }
    fn write_dword(&self, name: &str, val: u32) -> Result<(), String> {
        win_reg::RegKey::write_dword(self, name, val)
    }
    fn write_bin_utf8(&self, name: &str, s: &str) -> Result<(), String> {
        win_reg::RegKey::write_bin_utf8(self, name, s)
    }
    fn write_sz(&self, name: &str, s: &str) -> Result<(), String> {
        win_reg::RegKey::write_sz(self, name, s)
    }
    fn delete_value(&self, name: &str) -> Result<(), String> {
        win_reg::RegKey::delete_value(self, name)
    }
}

#[cfg(windows)]
struct WinRegistryStore;

#[cfg(windows)]
impl RegistryStore for WinRegistryStore {
    type Key = win_reg::RegKey;
    fn open_existing_rw(&self, subkey: &str) -> Result<Option<Self::Key>, String> {
        win_reg::RegKey::open_existing_rw(subkey)
    }
    fn open_or_create_rw(&self, subkey: &str) -> Result<Self::Key, String> {
        win_reg::RegKey::open_write(subkey)
    }
    fn list_value_names(&self, subkey: &str) -> Vec<String> {
        win_reg::RegKey::open_read(subkey)
            .map(|k| k.list_value_names())
            .unwrap_or_default()
    }
}

#[cfg(not(windows))]
struct NoopRegistryKey;

#[cfg(not(windows))]
impl RegistryKeyOps for NoopRegistryKey {
    fn read_raw(&self, _name: &str) -> Option<(u32, Vec<u8>)> {
        None
    }
    fn read_bin_utf8(&self, _name: &str) -> Option<String> {
        None
    }
    fn read_sz(&self, _name: &str) -> Option<String> {
        None
    }
    fn write_raw(&self, _name: &str, _typ: u32, _data: &[u8]) -> Result<(), String> {
        Ok(())
    }
    fn write_dword(&self, _name: &str, _val: u32) -> Result<(), String> {
        Ok(())
    }
    fn write_bin_utf8(&self, _name: &str, _s: &str) -> Result<(), String> {
        Ok(())
    }
    fn write_sz(&self, _name: &str, _s: &str) -> Result<(), String> {
        Ok(())
    }
    fn delete_value(&self, _name: &str) -> Result<(), String> {
        Ok(())
    }
}

#[cfg(not(windows))]
struct WinRegistryStore;

#[cfg(not(windows))]
impl RegistryStore for WinRegistryStore {
    type Key = NoopRegistryKey;
    fn open_existing_rw(&self, _subkey: &str) -> Result<Option<Self::Key>, String> {
        Ok(None)
    }
    fn open_or_create_rw(&self, _subkey: &str) -> Result<Self::Key, String> {
        Ok(NoopRegistryKey)
    }
    fn list_value_names(&self, _subkey: &str) -> Vec<String> {
        Vec::new()
    }
}

fn discrete_keys_for_game(game: &str) -> &'static [&'static str] {
    match game {
        "GenshinImpact" => &[
            "Screenmanager Resolution Width_h182942802",
            "Screenmanager Resolution Height_h2627697771",
            "Screenmanager Fullscreen mode_h3630240806",
            "Screenmanager Is Fullscreen mode_h3981298716",
        ],
        "StarRail" => &[
            "Screenmanager Resolution Width_h182942802",
            "Screenmanager Resolution Height_h2627697771",
            "Screenmanager Fullscreen mode_h3630240806",
            "Screenmanager Resolution Use Native_h1405027254",
            "GraphicsSettings_PCResolution_h431323223",
            "LanguageSettings_LocalTextLanguage_h2764291023",
        ],
        "ZenlessZoneZero" => &[
            "Screenmanager Resolution Width_h182942802",
            "Screenmanager Resolution Height_h2627697771",
            "Screenmanager Resolution Width Default_h680557497",
            "Screenmanager Resolution Height Default_h1380706816",
            "Screenmanager Fullscreen mode_h3630240806",
            "Screenmanager Fullscreen mode Default_h401710285",
            "Screenmanager Resolution Use Native_h1405027254",
            "Screenmanager Resolution Use Native Default_h1405981789",
            "GraphicsSettings_PCResolution_h431323223",
        ],
        "Endfield" => &[
            "Screenmanager Resolution Width_h182942802",
            "Screenmanager Resolution Height_h2627697771",
            "Screenmanager Fullscreen mode_h3630240806",
            "Screenmanager Resolution Use Native_h1405027254",
            "video_resolution_width_h583690364",
            "video_resolution_height_h2517654917",
            "video_full_screen_h1998742411",
            "language_text_change_h1448997164",
        ],
        "Arknights" => &[
            "Screenmanager Resolution Width_h182942802",
            "Screenmanager Resolution Height_h2627697771",
            "Screenmanager Resolution Window Width_h2524650974",
            "Screenmanager Resolution Window Height_h1684712807",
            "Screenmanager Fullscreen mode_h3630240806",
            "Screenmanager Resolution Use Native_h1405027254",
        ],
        "Nikke" => &["Screenmanager Fullscreen mode_h3630240806"],
        _ => &[],
    }
}

fn load_env_backup_file(path: &Path) -> Result<ActiveGameEnvBackup, String> {
    match fs::read_to_string(path) {
        Ok(raw) => serde_json::from_str::<ActiveGameEnvBackup>(raw.trim_start_matches('\u{feff}'))
            .map_err(|e| format!("Failed to parse {}: {e}", path.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(ActiveGameEnvBackup::default()),
        Err(e) => Err(format!("Failed to read {}: {e}", path.display())),
    }
}

fn save_env_backup_file(path: &Path, backup: &ActiveGameEnvBackup) -> Result<(), String> {
    if backup.games.is_empty() {
        match fs::remove_file(path) {
            Ok(()) => return Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) => return Err(format!("Failed to remove {}: {e}", path.display())),
        }
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create backup dir {}: {e}", parent.display()))?;
    }
    let serialized = serde_json::to_string_pretty(backup)
        .map_err(|e| format!("Failed to serialize game env backup: {e}"))?;
    crate::http_client::atomic_write(path, serialized.as_bytes())
        .map_err(|e| format!("Failed to write {}: {e}", path.display()))
}

fn snapshot_json_field(obj: &serde_json::Map<String, Value>, key: &str) -> JsonFieldBackup {
    match obj.get(key) {
        Some(val) => JsonFieldBackup {
            existed: true,
            value: val.clone(),
        },
        None => JsonFieldBackup {
            existed: false,
            value: Value::Null,
        },
    }
}

fn restore_json_field(
    obj: &mut serde_json::Map<String, Value>,
    key: &str,
    backup: &JsonFieldBackup,
) {
    if backup.existed {
        obj.insert(key.to_string(), backup.value.clone());
    } else {
        obj.remove(key);
    }
}

fn snapshot_game_env<K: RegistryKeyOps>(
    game: &str,
    subkey: &str,
    reg: &K,
) -> GameEnvBackupEntry {
    let mut values = BTreeMap::new();
    for &name in discrete_keys_for_game(game) {
        if let Some((reg_type, bytes)) = reg.read_raw(name) {
            values.insert(
                name.to_string(),
                RegValueBackup {
                    existed: true,
                    reg_type,
                    data_b64: STANDARD.encode(bytes),
                },
            );
        } else {
            values.insert(
                name.to_string(),
                RegValueBackup {
                    existed: false,
                    reg_type: 0,
                    data_b64: String::new(),
                },
            );
        }
    }

    let (genshin_general_data_lang, genshin_general_data_extra) = if game == "GenshinImpact" {
        if let Some(gen_val) = reg
            .read_bin_utf8("GENERAL_DATA_h2389025596")
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        {
            let lang = match gen_val.get("deviceLanguageType").and_then(|x| x.as_i64()) {
                Some(n) => GenshinGeneralDataLangBackup {
                    existed: true,
                    device_language_type: n,
                },
                None => GenshinGeneralDataLangBackup {
                    existed: false,
                    device_language_type: 1,
                },
            };
            let extra = gen_val.as_object().map(|obj| {
                let gamma_value = Some(snapshot_json_field(obj, "gammaValue"));
                let mini_map_config = Some(snapshot_json_field(obj, "miniMapConfig"));
                let input_obj = obj
                    .get("inputData")
                    .and_then(|x| x.as_str())
                    .and_then(|raw| serde_json::from_str::<Value>(raw).ok());
                if let Some(inp) = input_obj.as_ref().and_then(|v| v.as_object()) {
                    GenshinGeneralDataExtraBackup {
                        gamma_value,
                        mini_map_config,
                        input_data_existed: true,
                        mouse_sense_index: Some(snapshot_json_field(inp, "mouseSenseIndex")),
                        mouse_sense_index_y: Some(snapshot_json_field(inp, "mouseSenseIndexY")),
                        mouse_focus_sense_index: Some(snapshot_json_field(
                            inp,
                            "mouseFocusSenseIndex",
                        )),
                        mouse_focus_sense_index_y: Some(snapshot_json_field(
                            inp,
                            "mouseFocusSenseIndexY",
                        )),
                    }
                } else {
                    GenshinGeneralDataExtraBackup {
                        gamma_value,
                        mini_map_config,
                        input_data_existed: false,
                        mouse_sense_index: None,
                        mouse_sense_index_y: None,
                        mouse_focus_sense_index: None,
                        mouse_focus_sense_index_y: None,
                    }
                }
            });
            (Some(lang), extra)
        } else {
            (None, None)
        }
    } else {
        (None, None)
    };

    let (arknights_resolution_setting, arknights_ui_scaler) = if game == "Arknights" {
        if let Some(cs_val) = reg
            .read_bin_utf8("common_setting_h2012961537")
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        {
            let res = match cs_val.get("resolutionSetting") {
                Some(rs) => ArknightsResolutionBackup {
                    existed: true,
                    value: rs.clone(),
                },
                None => ArknightsResolutionBackup {
                    existed: false,
                    value: Value::Null,
                },
            };
            let ui_scaler = cs_val
                .as_object()
                .map(|obj| snapshot_json_field(obj, "uiScaler"));
            (Some(res), ui_scaler)
        } else {
            (None, None)
        }
    } else {
        (None, None)
    };

    GameEnvBackupEntry {
        game: game.to_string(),
        registry_subkey: subkey.to_string(),
        created_at: crate::runner::now_iso_like(),
        values,
        genshin_general_data_lang,
        genshin_general_data_extra,
        zzz_general_data_lang: None,
        arknights_resolution_setting,
        arknights_ui_scaler,
        directx_auto_hdr: None,
    }
}

/// Patch Windows 11 `HKCU\Software\Microsoft\DirectX\UserGpuPreferences` semicolon-delimited
/// token strings to set `AutoHDREnable=0` while preserving all other tokens (e.g. `GpuPreference=2;`,
/// `SwapEffectUpgradeEnable=1;`). Matches the PowerShell runner helper 1:1.
pub(crate) fn patch_user_gpu_prefs_disable_auto_hdr(existing: Option<&str>) -> String {
    let mut tokens: Vec<String> = Vec::new();
    let mut found = false;
    if let Some(raw) = existing {
        for part in raw.split(';') {
            let trimmed = part.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Some((k, _)) = trimmed.split_once('=') {
                if k.trim().eq_ignore_ascii_case("AutoHDREnable") {
                    if !found {
                        tokens.push("AutoHDREnable=0".to_string());
                        found = true;
                    }
                    continue;
                }
            }
            tokens.push(trimmed.to_string());
        }
    }
    if !found {
        tokens.push("AutoHDREnable=0".to_string());
    }
    let mut out = tokens.join(";");
    out.push(';');
    out
}

fn auto_hdr_target_exe(game: &str) -> Option<String> {
    if matches!(
        game,
        "GenshinImpact" | "StarRail" | "ZenlessZoneZero" | "Endfield"
    ) {
        crate::setup_manager::resolve_existing_game_exe_sync(game)
    } else {
        None
    }
}

fn snapshot_auto_hdr<S: RegistryStore>(
    exe_path: &str,
    store: &S,
) -> Result<AutoHdrBackup, String> {
    if let Some(dx_reg) = store.open_existing_rw(DIRECTX_GPU_PREFS_SUBKEY)? {
        if let Some(orig) = dx_reg.read_sz(exe_path) {
            return Ok(AutoHdrBackup {
                value_name: exe_path.to_string(),
                existed: true,
                original_value: orig,
            });
        }
    }
    Ok(AutoHdrBackup {
        value_name: exe_path.to_string(),
        existed: false,
        original_value: String::new(),
    })
}

fn apply_auto_hdr_off<S: RegistryStore>(exe_path: &str, store: &S) -> Result<(), String> {
    let dx_reg = store.open_or_create_rw(DIRECTX_GPU_PREFS_SUBKEY)?;
    let existing = dx_reg.read_sz(exe_path);
    let patched = patch_user_gpu_prefs_disable_auto_hdr(existing.as_deref());
    dx_reg.write_sz(exe_path, &patched)
}

fn restore_auto_hdr<S: RegistryStore>(
    backup: &AutoHdrBackup,
    store: &S,
) -> Result<(), String> {
    let Some(dx_reg) = store.open_existing_rw(DIRECTX_GPU_PREFS_SUBKEY)? else {
        return Ok(());
    };
    if backup.existed {
        dx_reg.write_sz(&backup.value_name, &backup.original_value)?;
    } else {
        dx_reg.delete_value(&backup.value_name)?;
    }
    Ok(())
}

fn snapshot_zzz_general_data_lang(path: &Path) -> Result<Option<ZzzGeneralDataLangBackup>, String> {
    if !path.is_file() {
        return Ok(None);
    }
    let bytes = fs::read(path)
        .map_err(|e| format!("Failed to read ZZZ GENERAL_DATA.bin ({}): {e}", path.display()))?;
    let json = decode_zzz_general_data_bin(&bytes)?;
    let (existed, device_language_type) =
        match read_zzz_general_data_int_field(&json, "DeviceLanguageType") {
            Some(n) => (true, n),
            None => (false, 1),
        };
    Ok(Some(ZzzGeneralDataLangBackup {
        path: path.to_string_lossy().into_owned(),
        existed,
        device_language_type,
    }))
}

fn apply_zzz_general_data_lang(path: &Path, lang_int: i64) -> Result<(), String> {
    if !path.is_file() {
        return Ok(());
    }
    let bytes = fs::read(path)
        .map_err(|e| format!("Failed to read ZZZ GENERAL_DATA.bin ({}): {e}", path.display()))?;
    let json = decode_zzz_general_data_bin(&bytes)?;
    let patched = patch_zzz_general_data_int_field(&json, "DeviceLanguageType", lang_int);
    let encoded = encode_zzz_general_data_bin(&patched);
    crate::http_client::atomic_write(path, &encoded)
        .map_err(|e| format!("Failed to write ZZZ GENERAL_DATA.bin ({}): {e}", path.display()))
}

fn restore_zzz_general_data_lang(backup: &ZzzGeneralDataLangBackup) -> Result<(), String> {
    let path = Path::new(&backup.path);
    if !path.is_file() {
        return Ok(());
    }
    let bytes = fs::read(path)
        .map_err(|e| format!("Failed to read ZZZ GENERAL_DATA.bin ({}): {e}", path.display()))?;
    let json = decode_zzz_general_data_bin(&bytes)?;
    let restored = if backup.existed {
        patch_zzz_general_data_int_field(&json, "DeviceLanguageType", backup.device_language_type)
    } else {
        remove_zzz_general_data_int_field(&json, "DeviceLanguageType")
    };
    let encoded = encode_zzz_general_data_bin(&restored);
    crate::http_client::atomic_write(path, &encoded)
        .map_err(|e| format!("Failed to write ZZZ GENERAL_DATA.bin ({}): {e}", path.display()))
}

fn apply_bot_env_values<K: RegistryKeyOps>(
    profile: &BotEnvProfile,
    reg: &K,
) -> Result<(), String> {
    let w = profile.width.unwrap_or(1920) as u32;
    let h = profile.height.unwrap_or(1080) as u32;

    match profile.game.as_str() {
        "GenshinImpact" => {
            reg.write_dword("Screenmanager Resolution Width_h182942802", w)?;
            reg.write_dword("Screenmanager Resolution Height_h2627697771", h)?;
            reg.write_dword("Screenmanager Fullscreen mode_h3630240806", 3)?;
            reg.write_dword("Screenmanager Is Fullscreen mode_h3981298716", 0)?;

            if let Some(gen_str) = reg.read_bin_utf8("GENERAL_DATA_h2389025596") {
                if let Ok(mut gen_json) = serde_json::from_str::<Value>(&gen_str) {
                    if let Some(obj) = gen_json.as_object_mut() {
                        if let Some(lang) = profile.text_language.as_deref() {
                            obj.insert(
                                "deviceLanguageType".to_string(),
                                json!(genshin_text_to_int(lang)),
                            );
                        }
                        obj.insert("gammaValue".to_string(), json!(GENSHIN_BOT_GAMMA_VALUE));
                        obj.insert(
                            "miniMapConfig".to_string(),
                            json!(GENSHIN_BOT_MINIMAP_LOCK),
                        );

                        if let Some(input_str) =
                            obj.get("inputData").and_then(|v| v.as_str()).map(str::to_string)
                        {
                            if let Ok(mut inp_json) = serde_json::from_str::<Value>(&input_str) {
                                if let Some(inp_obj) = inp_json.as_object_mut() {
                                    for key in GENSHIN_INPUT_SENSE_KEYS {
                                        inp_obj.insert(
                                            key.to_string(),
                                            json!(GENSHIN_BOT_MOUSE_SENSE_INDEX),
                                        );
                                    }
                                    let inp_serialized =
                                        serde_json::to_string(&inp_json).map_err(|e| {
                                            format!("Failed to serialize Genshin inputData: {e}")
                                        })?;
                                    obj.insert(
                                        "inputData".to_string(),
                                        Value::String(inp_serialized),
                                    );
                                }
                            }
                        }

                        let serialized = serde_json::to_string(&gen_json).map_err(|e| {
                            format!("Failed to serialize Genshin GENERAL_DATA: {e}")
                        })?;
                        reg.write_bin_utf8("GENERAL_DATA_h2389025596", &serialized)?;
                    }
                }
            }
        }
        "StarRail" => {
            reg.write_dword("Screenmanager Resolution Width_h182942802", w)?;
            reg.write_dword("Screenmanager Resolution Height_h2627697771", h)?;
            reg.write_dword("Screenmanager Fullscreen mode_h3630240806", 3)?;
            reg.write_dword("Screenmanager Resolution Use Native_h1405027254", 0)?;
            let res_json = json!({
                "width": w,
                "height": h,
                "isFullScreen": false
            })
            .to_string();
            reg.write_bin_utf8("GraphicsSettings_PCResolution_h431323223", &res_json)?;
            if let Some(lang) = profile.text_language.as_deref() {
                reg.write_bin_utf8("LanguageSettings_LocalTextLanguage_h2764291023", lang)?;
            }
        }
        "ZenlessZoneZero" => {
            reg.write_dword("Screenmanager Resolution Width_h182942802", w)?;
            reg.write_dword("Screenmanager Resolution Height_h2627697771", h)?;
            reg.write_dword("Screenmanager Resolution Width Default_h680557497", w)?;
            reg.write_dword("Screenmanager Resolution Height Default_h1380706816", h)?;
            reg.write_dword("Screenmanager Fullscreen mode_h3630240806", 3)?;
            reg.write_dword("Screenmanager Fullscreen mode Default_h401710285", 3)?;
            reg.write_dword("Screenmanager Resolution Use Native_h1405027254", 0)?;
            reg.write_dword("Screenmanager Resolution Use Native Default_h1405981789", 0)?;
            let res_json = json!({
                "width": w,
                "height": h,
                "isFullScreen": false
            })
            .to_string();
            reg.write_bin_utf8("GraphicsSettings_PCResolution_h431323223", &res_json)?;
        }
        "Endfield" => {
            reg.write_dword("Screenmanager Resolution Width_h182942802", w)?;
            reg.write_dword("Screenmanager Resolution Height_h2627697771", h)?;
            reg.write_dword("Screenmanager Fullscreen mode_h3630240806", 3)?;
            reg.write_dword("Screenmanager Resolution Use Native_h1405027254", 0)?;
            reg.write_dword("video_resolution_width_h583690364", w)?;
            reg.write_dword("video_resolution_height_h2517654917", h)?;
            reg.write_dword("video_full_screen_h1998742411", 0)?;
            if let Some(lang) = profile.text_language.as_deref() {
                reg.write_dword("language_text_change_h1448997164", endfield_lang_to_int(lang))?;
            }
        }
        "Arknights" => {
            reg.write_dword("Screenmanager Resolution Width_h182942802", w)?;
            reg.write_dword("Screenmanager Resolution Height_h2627697771", h)?;
            reg.write_dword("Screenmanager Resolution Window Width_h2524650974", w)?;
            reg.write_dword("Screenmanager Resolution Window Height_h1684712807", h)?;
            reg.write_dword("Screenmanager Fullscreen mode_h3630240806", 3)?;
            reg.write_dword("Screenmanager Resolution Use Native_h1405027254", 0)?;
            if let Some(cs_str) = reg.read_bin_utf8("common_setting_h2012961537") {
                if let Ok(mut cs) = serde_json::from_str::<Value>(&cs_str) {
                    if let Some(obj) = cs.as_object_mut() {
                        obj.insert(
                            "resolutionSetting".to_string(),
                            json!({
                                "width": w,
                                "height": h,
                                "isFullScreen": 0,
                                "isBorderless": 0
                            }),
                        );
                        // Enforce 100% UI scale (slider far right = 1.0) so stock MAA templates match natively.
                        obj.insert("uiScaler".to_string(), json!(ARKNIGHTS_BOT_UI_SCALER));
                        let serialized = serde_json::to_string(&cs).map_err(|e| {
                            format!("Failed to serialize Arknights common_setting: {e}")
                        })?;
                        reg.write_bin_utf8("common_setting_h2012961537", &serialized)?;
                    }
                }
            }
        }
        "Nikke" => {
            // Only enforce Windowed mode; never overwrite resolution because NKAS
            // relies on a 720x1280 portrait layout via VDD/rotation/emulator.
            reg.write_dword("Screenmanager Fullscreen mode_h3630240806", 3)?;
        }
        _ => {}
    }

    Ok(())
}

fn restore_entry_to_registry<K: RegistryKeyOps>(
    entry: &GameEnvBackupEntry,
    reg: &K,
) -> Result<(), String> {
    for (name, val) in &entry.values {
        if val.existed {
            let bytes = STANDARD
                .decode(&val.data_b64)
                .map_err(|e| format!("Failed to decode registry backup for {name}: {e}"))?;
            let reg_type = if val.reg_type == 0 {
                if bytes.len() == 4 {
                    REG_DWORD_TYPE
                } else {
                    REG_BINARY_TYPE
                }
            } else {
                val.reg_type
            };
            reg.write_raw(name, reg_type, &bytes)?;
        } else {
            reg.delete_value(name)?;
        }
    }

    if entry.genshin_general_data_lang.is_some() || entry.genshin_general_data_extra.is_some() {
        if let Some(gen_str) = reg.read_bin_utf8("GENERAL_DATA_h2389025596") {
            if let Ok(mut gen_json) = serde_json::from_str::<Value>(&gen_str) {
                if let Some(obj) = gen_json.as_object_mut() {
                    if let Some(gl) = &entry.genshin_general_data_lang {
                        if gl.existed {
                            obj.insert(
                                "deviceLanguageType".to_string(),
                                json!(gl.device_language_type),
                            );
                        } else {
                            obj.remove("deviceLanguageType");
                        }
                    }
                    if let Some(extra) = &entry.genshin_general_data_extra {
                        if let Some(gamma) = &extra.gamma_value {
                            restore_json_field(obj, "gammaValue", gamma);
                        }
                        if let Some(minimap) = &extra.mini_map_config {
                            restore_json_field(obj, "miniMapConfig", minimap);
                        }
                        if extra.input_data_existed {
                            if let Some(input_str) =
                                obj.get("inputData").and_then(|v| v.as_str()).map(str::to_string)
                            {
                                if let Ok(mut inp_json) = serde_json::from_str::<Value>(&input_str)
                                {
                                    if let Some(inp_obj) = inp_json.as_object_mut() {
                                        if let Some(f) = &extra.mouse_sense_index {
                                            restore_json_field(inp_obj, "mouseSenseIndex", f);
                                        }
                                        if let Some(f) = &extra.mouse_sense_index_y {
                                            restore_json_field(inp_obj, "mouseSenseIndexY", f);
                                        }
                                        if let Some(f) = &extra.mouse_focus_sense_index {
                                            restore_json_field(inp_obj, "mouseFocusSenseIndex", f);
                                        }
                                        if let Some(f) = &extra.mouse_focus_sense_index_y {
                                            restore_json_field(inp_obj, "mouseFocusSenseIndexY", f);
                                        }
                                        let inp_serialized =
                                            serde_json::to_string(&inp_json).map_err(|e| {
                                                format!("Failed to serialize Genshin inputData: {e}")
                                            })?;
                                        obj.insert(
                                            "inputData".to_string(),
                                            Value::String(inp_serialized),
                                        );
                                    }
                                }
                            }
                        }
                    }
                    let serialized = serde_json::to_string(&gen_json)
                        .map_err(|e| format!("Failed to serialize Genshin GENERAL_DATA: {e}"))?;
                    reg.write_bin_utf8("GENERAL_DATA_h2389025596", &serialized)?;
                }
            }
        }
    }

    if entry.arknights_resolution_setting.is_some() || entry.arknights_ui_scaler.is_some() {
        if let Some(cs_str) = reg.read_bin_utf8("common_setting_h2012961537") {
            if let Ok(mut cs) = serde_json::from_str::<Value>(&cs_str) {
                if let Some(obj) = cs.as_object_mut() {
                    if let Some(ar) = &entry.arknights_resolution_setting {
                        if ar.existed {
                            obj.insert("resolutionSetting".to_string(), ar.value.clone());
                        } else {
                            obj.remove("resolutionSetting");
                        }
                    }
                    if let Some(ui_scaler) = &entry.arknights_ui_scaler {
                        restore_json_field(obj, "uiScaler", ui_scaler);
                    }
                    let serialized = serde_json::to_string(&cs).map_err(|e| {
                        format!("Failed to serialize Arknights common_setting: {e}")
                    })?;
                    reg.write_bin_utf8("common_setting_h2012961537", &serialized)?;
                }
            }
        }
    }

    Ok(())
}

const HOYO_TOS_PREFIXES: &[&str] = &[
    "MIHOYOSDK_PROTOCOL_SHOW_FLAG_",
    "MIHOYOSDK_PROTOCOL_",
    "MIHOYOSDK_USER_AGREEMENT_SHOW_FLAG_",
];

/// Unity's exact 32-bit djb2-XOR PlayerPrefs key hash (`<name>_h<hash>`).
pub(crate) fn unity_playerprefs_hash(name: &str) -> u32 {
    let mut h: u32 = 5381;
    for b in name.as_bytes() {
        h = h.wrapping_mul(33) ^ (*b as u32);
    }
    h
}

pub(crate) fn unity_playerprefs_key(name: &str) -> String {
    format!("{name}_h{}", unity_playerprefs_hash(name))
}

fn is_hoyo_tos_lang_code(s: &str) -> bool {
    let b = s.as_bytes();
    match b.len() {
        2 => b[0].is_ascii_lowercase() && b[1].is_ascii_lowercase(),
        5 => {
            b[0].is_ascii_lowercase()
                && b[1].is_ascii_lowercase()
                && b[2] == b'-'
                && b[3].is_ascii_lowercase()
                && b[4].is_ascii_lowercase()
        }
        _ => false,
    }
}

/// Parses a miHoYo SDK ToS/agreement PlayerPrefs registry value name into
/// `(prefix_including_trailing_underscore, lang)`.
fn parse_hoyo_tos_value_name(name: &str) -> Option<(&str, &str)> {
    let (base, hash_digits) = name.rsplit_once("_h")?;
    if hash_digits.is_empty() || !hash_digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let sep_idx = base.rfind('_')?;
    let prefix = &base[..=sep_idx];
    let lang = &base[sep_idx + 1..];
    if !HOYO_TOS_PREFIXES.iter().any(|p| prefix.starts_with(p)) {
        return None;
    }
    if !is_hoyo_tos_lang_code(lang) {
        return None;
    }
    Some((prefix, lang))
}

fn extract_hoyo_tos_major(json: &str) -> Option<i64> {
    let val: Value = serde_json::from_str(json).ok()?;
    val.get("major").and_then(|v| {
        v.as_i64()
            .or_else(|| v.as_str().and_then(|s| s.parse::<i64>().ok()))
    })
}

fn replace_hoyo_tos_language(json: &str, source_lang: &str, target_lang: &str) -> String {
    let key = "\"language\"";
    let bytes = json.as_bytes();
    let mut out = String::with_capacity(json.len() + target_lang.len());
    let mut i = 0;
    while i < bytes.len() {
        if json[i..].starts_with(key) && (i == 0 || bytes[i - 1] != b'\\') {
            let mut j = i + key.len();
            while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                j += 1;
            }
            if j < bytes.len() && bytes[j] == b':' {
                j += 1;
                while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                    j += 1;
                }
                if j < bytes.len() && bytes[j] == b'"' {
                    let val_start = j + 1;
                    let val_end = val_start + source_lang.len();
                    if val_end < bytes.len()
                        && bytes[val_end] == b'"'
                        && json.is_char_boundary(val_start)
                        && json.is_char_boundary(val_end)
                        && json[val_start..val_end].eq_ignore_ascii_case(source_lang)
                    {
                        out.push_str("\"language\":\"");
                        out.push_str(target_lang);
                        out.push('"');
                        i = val_end + 1;
                        continue;
                    }
                }
            }
        }
        let ch = json[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

/// Mirrors already-accepted non-`zh-cn` HoYoverse SDK ToS/agreement PlayerPrefs keys
/// to their `zh-cn` counterparts so switching Genshin/HSR/ZZZ to Simplified Chinese
/// for a bot run does not stall on a redundant Chinese ToS modal.
/// Never invents ToS acceptance if no existing acceptance key is present.
fn mirror_hoyo_tos_acceptance_to_zh_cn<S: RegistryStore>(store: &S, subkey: &str) {
    let value_names = store.list_value_names(subkey);
    let candidates: Vec<(String, String, String)> = value_names
        .into_iter()
        .filter_map(|name| {
            let (prefix, lang) = parse_hoyo_tos_value_name(&name)?;
            if lang == "zh-cn" {
                return None;
            }
            let target_base = format!("{prefix}zh-cn");
            let target_key = unity_playerprefs_key(&target_base);
            let src_lang = lang.to_string();
            Some((name, src_lang, target_key))
        })
        .collect();
    if candidates.is_empty() {
        return;
    }
    let Ok(Some(reg)) = store.open_existing_rw(subkey) else {
        return;
    };
    for (src_name, src_lang, target_key) in candidates {
        let Some(src_json) = reg.read_bin_utf8(&src_name) else {
            continue;
        };
        if src_json.trim().is_empty() {
            continue;
        }
        let should_write = match reg.read_bin_utf8(&target_key) {
            None => true,
            Some(existing_json) => match (
                extract_hoyo_tos_major(&src_json),
                extract_hoyo_tos_major(&existing_json),
            ) {
                (Some(src_major), Some(dst_major)) => src_major > dst_major,
                _ => false,
            },
        };
        if should_write {
            let patched = replace_hoyo_tos_language(&src_json, &src_lang, "zh-cn");
            let _ = reg.write_bin_utf8(&target_key, &patched);
        }
    }
}

fn enter_bot_env_with_store<S: RegistryStore>(
    profile: &BotEnvProfile,
    auto_hdr_exe: Option<&str>,
    zzz_general_data_path: Option<&Path>,
    backup_path: &Path,
    store: &S,
) -> Result<bool, String> {
    if !profile.applies {
        return Ok(false);
    }
    let Ok(subkey) = subkey_for_game(&profile.game) else {
        return Ok(false);
    };
    let target_hdr_exe = if matches!(
        profile.game.as_str(),
        "GenshinImpact" | "StarRail" | "ZenlessZoneZero" | "Endfield"
    ) {
        auto_hdr_exe.map(str::trim).filter(|s| !s.is_empty())
    } else {
        None
    };
    let target_zzz_gd = if profile.game == "ZenlessZoneZero" {
        zzz_general_data_path.filter(|p| p.is_file())
    } else {
        None
    };
    let reg_opt = store.open_existing_rw(subkey)?;
    if reg_opt.is_none() && target_hdr_exe.is_none() && target_zzz_gd.is_none() {
        return Ok(false);
    }

    let _lock = env_backup_lock();
    let mut backup = load_env_backup_file(backup_path).unwrap_or_default();

    // Double-crash guard: if a backup entry already exists for this game from an interrupted
    // prior run (or an outer guard), preserve the TRUE original user snapshot instead of
    // overwriting it with already-swapped bot values.
    let created_new_snapshot = if let Some(existing) = backup.games.get_mut(&profile.game) {
        let mut updated_existing = false;
        if existing.directx_auto_hdr.is_none() {
            if let Some(exe) = target_hdr_exe {
                existing.directx_auto_hdr = Some(snapshot_auto_hdr(exe, store)?);
                updated_existing = true;
            }
        }
        if existing.zzz_general_data_lang.is_none() {
            if let Some(gd_path) = target_zzz_gd {
                if let Some(snap) = snapshot_zzz_general_data_lang(gd_path)? {
                    existing.zzz_general_data_lang = Some(snap);
                    updated_existing = true;
                }
            }
        }
        if profile.game == "Arknights" {
            if let Some(ref reg) = reg_opt {
                for &name in discrete_keys_for_game("Arknights") {
                    if !existing.values.contains_key(name) {
                        let snap = if let Some((reg_type, bytes)) = reg.read_raw(name) {
                            RegValueBackup {
                                existed: true,
                                reg_type,
                                data_b64: STANDARD.encode(bytes),
                            }
                        } else {
                            RegValueBackup {
                                existed: false,
                                reg_type: 0,
                                data_b64: String::new(),
                            }
                        };
                        existing.values.insert(name.to_string(), snap);
                        updated_existing = true;
                    }
                }
                if existing.arknights_ui_scaler.is_none() {
                    if let Some(ui_snap) = reg
                        .read_bin_utf8("common_setting_h2012961537")
                        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
                        .and_then(|v| v.as_object().map(|obj| snapshot_json_field(obj, "uiScaler")))
                    {
                        existing.arknights_ui_scaler = Some(ui_snap);
                        updated_existing = true;
                    }
                }
            }
        }
        if updated_existing {
            save_env_backup_file(backup_path, &backup)?;
        }
        false
    } else {
        let mut entry = if let Some(ref reg) = reg_opt {
            snapshot_game_env(&profile.game, subkey, reg)
        } else {
            GameEnvBackupEntry {
                game: profile.game.clone(),
                registry_subkey: subkey.to_string(),
                created_at: crate::runner::now_iso_like(),
                values: BTreeMap::new(),
                genshin_general_data_lang: None,
                genshin_general_data_extra: None,
                zzz_general_data_lang: None,
                arknights_resolution_setting: None,
                arknights_ui_scaler: None,
                directx_auto_hdr: None,
            }
        };
        if let Some(gd_path) = target_zzz_gd {
            entry.zzz_general_data_lang = snapshot_zzz_general_data_lang(gd_path)?;
        }
        if let Some(exe) = target_hdr_exe {
            entry.directx_auto_hdr = Some(snapshot_auto_hdr(exe, store)?);
        }
        backup.games.insert(profile.game.clone(), entry);
        save_env_backup_file(backup_path, &backup)?;
        true
    };

    let apply_res = (|| -> Result<(), String> {
        if let Some(ref reg) = reg_opt {
            apply_bot_env_values(profile, reg)?;
            if matches!(
                profile.game.as_str(),
                "GenshinImpact" | "StarRail" | "ZenlessZoneZero"
            ) {
                mirror_hoyo_tos_acceptance_to_zh_cn(store, subkey);
            }
        }
        if let Some(gd_path) = target_zzz_gd {
            if let Some(lang) = profile.text_language.as_deref() {
                apply_zzz_general_data_lang(gd_path, zzz_text_to_int(lang))?;
            }
        }
        if let Some(exe) = target_hdr_exe {
            apply_auto_hdr_off(exe, store)?;
        }
        Ok(())
    })();

    if let Err(err) = apply_res {
        if created_new_snapshot {
            if let Some(entry) = backup.games.remove(&profile.game) {
                if let Some(ref reg) = reg_opt {
                    let _ = restore_entry_to_registry(&entry, reg);
                }
                if let Some(ref zzz_lang) = entry.zzz_general_data_lang {
                    let _ = restore_zzz_general_data_lang(zzz_lang);
                }
                if let Some(ref hdr) = entry.directx_auto_hdr {
                    let _ = restore_auto_hdr(hdr, store);
                }
                let _ = save_env_backup_file(backup_path, &backup);
            }
        }
        return Err(err);
    }

    Ok(true)
}

fn restore_bot_env_for_game_with_store<S: RegistryStore>(
    game: &str,
    backup_path: &Path,
    store: &S,
) -> Result<bool, String> {
    let _lock = env_backup_lock();
    if !backup_path.exists() {
        return Ok(false);
    }
    let mut backup = load_env_backup_file(backup_path)?;
    let Some(entry) = backup.games.get(game).cloned() else {
        return Ok(false);
    };
    if let Some(reg) = store.open_existing_rw(&entry.registry_subkey)? {
        restore_entry_to_registry(&entry, &reg)?;
    }
    if let Some(ref zzz_lang) = entry.zzz_general_data_lang {
        restore_zzz_general_data_lang(zzz_lang)?;
    }
    if let Some(ref hdr) = entry.directx_auto_hdr {
        restore_auto_hdr(hdr, store)?;
    }
    backup.games.remove(game);
    save_env_backup_file(backup_path, &backup)?;
    Ok(true)
}

fn restore_all_bot_envs_with_store<S: RegistryStore, F: Fn(&str) -> bool>(
    backup_path: &Path,
    store: &S,
    skip_running: bool,
    is_game_active: F,
) -> Result<BotEnvRecoveryReport, String> {
    let _lock = env_backup_lock();
    if !backup_path.exists() {
        return Ok(BotEnvRecoveryReport::default());
    }
    let mut backup = load_env_backup_file(backup_path)?;
    if backup.games.is_empty() {
        let _ = save_env_backup_file(backup_path, &backup);
        return Ok(BotEnvRecoveryReport::default());
    }

    let game_ids: Vec<String> = backup.games.keys().cloned().collect();
    let mut restored_games = Vec::new();
    let mut skipped_running_games = Vec::new();

    for game_id in game_ids {
        if skip_running && is_game_active(&game_id) {
            skipped_running_games.push(game_id);
            continue;
        }
        if let Some(entry) = backup.games.get(&game_id).cloned() {
            if let Some(reg) = store.open_existing_rw(&entry.registry_subkey)? {
                restore_entry_to_registry(&entry, &reg)?;
            }
            if let Some(ref zzz_lang) = entry.zzz_general_data_lang {
                restore_zzz_general_data_lang(zzz_lang)?;
            }
            if let Some(ref hdr) = entry.directx_auto_hdr {
                restore_auto_hdr(hdr, store)?;
            }
            backup.games.remove(&game_id);
            restored_games.push(game_id);
        }
    }

    save_env_backup_file(backup_path, &backup)?;

    let message = if restored_games.is_empty() {
        None
    } else {
        let names: Vec<&str> = restored_games
            .iter()
            .map(|id| crate::game_meta::display_name(id))
            .collect();
        Some(format!(
            "Restored display & in-game settings for {} after an interrupted bot run.",
            names.join(", ")
        ))
    };

    Ok(BotEnvRecoveryReport {
        restored_games,
        skipped_running_games,
        message,
    })
}

fn is_game_or_bot_running(game_id: &str) -> bool {
    let Some(meta) = crate::game_meta::by_id(game_id) else {
        return false;
    };
    meta.process_exes
        .iter()
        .chain(meta.bot_exes.iter())
        .any(|exe| crate::game_tracker::is_process_running(exe))
}

/// RAII guard for mandatory pre-run bot display & language switching.
/// Snapshots original values to `%APPDATA%\Halcyon\active_game_env_backup.json` before
/// applying, and restores on `restore_now()` or `Drop` (even on error or cancellation).
pub struct BotEnvGuard {
    game: Option<String>,
    profile: Option<BotEnvProfile>,
}

impl BotEnvGuard {
    pub fn enter(game: &str) -> Result<Self, String> {
        let profile = resolve_bot_env_profile_sync(game);
        let auto_hdr_exe = auto_hdr_target_exe(game);
        let zzz_gd_path = if game == "ZenlessZoneZero" {
            auto_hdr_exe
                .as_deref()
                .and_then(resolve_zzz_general_data_path_from_exe)
        } else {
            None
        };
        let applied = enter_bot_env_with_store(
            &profile,
            auto_hdr_exe.as_deref(),
            zzz_gd_path.as_deref(),
            &active_game_env_backup_path(),
            &WinRegistryStore,
        )?;
        if applied {
            Ok(Self {
                game: Some(game.to_string()),
                profile: Some(profile),
            })
        } else {
            Ok(Self {
                game: None,
                profile: None,
            })
        }
    }

    pub fn applied_summary(&self) -> Option<&str> {
        self.profile.as_ref().map(|p| p.summary.as_str())
    }

    pub fn restore_now(mut self) -> Result<bool, String> {
        let Some(game) = self.game.take() else {
            return Ok(false);
        };
        restore_bot_env_for_game_sync(&game)
    }
}

impl Drop for BotEnvGuard {
    fn drop(&mut self) {
        if let Some(game) = self.game.take() {
            let _ = restore_bot_env_for_game_sync(&game);
        }
    }
}

pub fn restore_bot_env_for_game_sync(game: &str) -> Result<bool, String> {
    restore_bot_env_for_game_with_store(game, &active_game_env_backup_path(), &WinRegistryStore)
}

/// Restore any leftover game display/language backups from a prior crashed or cancelled run.
/// When `skip_running` is `true`, games whose client or bot process is currently alive are
/// skipped and their backup entries preserved.
pub fn restore_all_bot_envs_sync(skip_running: bool) -> Result<BotEnvRecoveryReport, String> {
    restore_all_bot_envs_with_store(
        &active_game_env_backup_path(),
        &WinRegistryStore,
        skip_running,
        is_game_or_bot_running,
    )
}

/// Called on Halcyon startup (`CoreServices::init` -> `recover_on_startup`) to restore any
/// stale display/language backup left behind by a crash or reboot, skipping actively running games.
pub fn recover_stale_bot_envs_on_startup_sync() -> Result<BotEnvRecoveryReport, String> {
    restore_all_bot_envs_sync(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::collections::HashMap;
    use std::rc::Rc;

    #[test]
    fn test_read_installed_games_settings_smoke() {
        for g in [
            "GenshinImpact",
            "StarRail",
            "ZenlessZoneZero",
            "Endfield",
            "Arknights",
            "Nikke",
            "Morimens",
            "WutheringWaves",
            "FateGrandOrder",
        ] {
            let res = get_full_game_settings_sync(g);
            assert!(res.is_ok(), "Failed to read settings for {g}: {:?}", res);
        }
    }

    /* ===========================
       IN-MEMORY REGISTRY HARNESS
    =========================== */

    type RegMap = HashMap<String, HashMap<String, (u32, Vec<u8>)>>;

    struct MemRegStore {
        keys: Rc<RefCell<RegMap>>,
    }

    struct MemRegKey {
        subkey: String,
        keys: Rc<RefCell<RegMap>>,
    }

    impl MemRegStore {
        fn new() -> Self {
            Self {
                keys: Rc::new(RefCell::new(HashMap::new())),
            }
        }

        fn insert_subkey(&self, subkey: &str) {
            self.keys.borrow_mut().entry(subkey.to_string()).or_default();
        }

        fn set_dword(&self, subkey: &str, name: &str, val: u32) {
            self.keys
                .borrow_mut()
                .entry(subkey.to_string())
                .or_default()
                .insert(name.to_string(), (REG_DWORD_TYPE, val.to_le_bytes().to_vec()));
        }

        fn set_bin_utf8(&self, subkey: &str, name: &str, s: &str) {
            let mut bytes = s.as_bytes().to_vec();
            bytes.push(0);
            self.keys
                .borrow_mut()
                .entry(subkey.to_string())
                .or_default()
                .insert(name.to_string(), (REG_BINARY_TYPE, bytes));
        }

        fn set_sz(&self, subkey: &str, name: &str, s: &str) {
            let mut wide: Vec<u16> = s.encode_utf16().collect();
            wide.push(0);
            let bytes: Vec<u8> = wide.iter().flat_map(|u| u.to_le_bytes()).collect();
            self.keys
                .borrow_mut()
                .entry(subkey.to_string())
                .or_default()
                .insert(name.to_string(), (REG_SZ_TYPE, bytes));
        }

        fn get_dword(&self, subkey: &str, name: &str) -> Option<u32> {
            let map = self.keys.borrow();
            let (_, bytes) = map.get(subkey)?.get(name)?;
            if bytes.len() >= 4 {
                Some(u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
            } else {
                None
            }
        }

        fn get_bin_utf8(&self, subkey: &str, name: &str) -> Option<String> {
            let map = self.keys.borrow();
            let (_, bytes) = map.get(subkey)?.get(name)?;
            let end = bytes.iter().rposition(|&b| b != 0).map(|i| i + 1).unwrap_or(0);
            Some(String::from_utf8_lossy(&bytes[..end]).to_string())
        }

        fn get_sz(&self, subkey: &str, name: &str) -> Option<String> {
            let map = self.keys.borrow();
            let (typ, bytes) = map.get(subkey)?.get(name)?;
            if *typ == REG_SZ_TYPE {
                let u16s: Vec<u16> = bytes
                    .chunks_exact(2)
                    .map(|c| u16::from_le_bytes([c[0], c[1]]))
                    .collect();
                Some(String::from_utf16_lossy(&u16s).trim_end_matches('\0').to_string())
            } else {
                let end = bytes.iter().rposition(|&b| b != 0).map(|i| i + 1).unwrap_or(0);
                Some(String::from_utf8_lossy(&bytes[..end]).to_string())
            }
        }

        fn has_value(&self, subkey: &str, name: &str) -> bool {
            self.keys
                .borrow()
                .get(subkey)
                .map(|m| m.contains_key(name))
                .unwrap_or(false)
        }
    }

    impl RegistryKeyOps for MemRegKey {
        fn read_raw(&self, name: &str) -> Option<(u32, Vec<u8>)> {
            self.keys.borrow().get(&self.subkey)?.get(name).cloned()
        }

        fn read_bin_utf8(&self, name: &str) -> Option<String> {
            let (typ, bytes) = self.read_raw(name)?;
            if typ == REG_SZ_TYPE {
                let u16s: Vec<u16> = bytes
                    .chunks_exact(2)
                    .map(|c| u16::from_le_bytes([c[0], c[1]]))
                    .collect();
                return Some(String::from_utf16_lossy(&u16s).trim_end_matches('\0').to_string());
            }
            let end = bytes.iter().rposition(|&b| b != 0).map(|i| i + 1).unwrap_or(0);
            Some(String::from_utf8_lossy(&bytes[..end]).to_string())
        }

        fn read_sz(&self, name: &str) -> Option<String> {
            self.read_bin_utf8(name)
        }

        fn write_raw(&self, name: &str, typ: u32, data: &[u8]) -> Result<(), String> {
            self.keys
                .borrow_mut()
                .get_mut(&self.subkey)
                .ok_or_else(|| "missing subkey".to_string())?
                .insert(name.to_string(), (typ, data.to_vec()));
            Ok(())
        }

        fn write_dword(&self, name: &str, val: u32) -> Result<(), String> {
            self.write_raw(name, REG_DWORD_TYPE, &val.to_le_bytes())
        }

        fn write_bin_utf8(&self, name: &str, s: &str) -> Result<(), String> {
            let mut bytes = s.as_bytes().to_vec();
            bytes.push(0);
            self.write_raw(name, REG_BINARY_TYPE, &bytes)
        }

        fn write_sz(&self, name: &str, s: &str) -> Result<(), String> {
            let mut wide: Vec<u16> = s.encode_utf16().collect();
            wide.push(0);
            let bytes: Vec<u8> = wide.iter().flat_map(|u| u.to_le_bytes()).collect();
            self.write_raw(name, REG_SZ_TYPE, &bytes)
        }

        fn delete_value(&self, name: &str) -> Result<(), String> {
            if let Some(m) = self.keys.borrow_mut().get_mut(&self.subkey) {
                m.remove(name);
            }
            Ok(())
        }
    }

    impl RegistryStore for MemRegStore {
        type Key = MemRegKey;
        fn open_existing_rw(&self, subkey: &str) -> Result<Option<Self::Key>, String> {
            if self.keys.borrow().contains_key(subkey) {
                Ok(Some(MemRegKey {
                    subkey: subkey.to_string(),
                    keys: Rc::clone(&self.keys),
                }))
            } else {
                Ok(None)
            }
        }

        fn open_or_create_rw(&self, subkey: &str) -> Result<Self::Key, String> {
            self.insert_subkey(subkey);
            Ok(MemRegKey {
                subkey: subkey.to_string(),
                keys: Rc::clone(&self.keys),
            })
        }

        fn list_value_names(&self, subkey: &str) -> Vec<String> {
            let mut names: Vec<String> = self
                .keys
                .borrow()
                .get(subkey)
                .map(|m| m.keys().cloned().collect())
                .unwrap_or_default();
            names.sort();
            names
        }
    }

    fn temp_backup_file(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "halcyon_env_test_{}_{}",
            tag,
            std::process::id()
        ));
        let _ = fs::create_dir_all(&dir);
        let p = dir.join("active_game_env_backup.json");
        let _ = fs::remove_file(&p);
        p
    }

    #[test]
    fn bot_env_profile_matches_each_bots_exact_requirements() {
        // BetterGI (Genshin Impact): strictly 1920x1080 windowed + Simplified Chinese + Auto-HDR off + CV/control locks
        let gi = build_bot_env_profile("GenshinImpact");
        assert!(gi.applies);
        assert_eq!((gi.width, gi.height), (Some(1920), Some(1080)));
        assert_eq!(gi.display_mode.as_deref(), Some("windowed"));
        assert_eq!(gi.text_language.as_deref(), Some("cn"));
        assert_eq!(gi.text_language_label.as_deref(), Some("Simplified Chinese"));
        assert!(gi.summary.contains("Auto-HDR off"));
        assert!(gi.summary.contains("Sensitivity 3"));
        assert!(gi.summary.contains("Default brightness"));
        assert!(gi.summary.contains("Locked minimap"));
        assert!(gi.detail.contains("Auto-HDR off"));
        assert!(gi.detail.contains("camera sensitivity 3"));
        assert!(gi.detail.contains("default brightness"));
        assert!(gi.detail.contains("locked minimap"));

        // StarRail (March7thAssistant): strictly 1920x1080 windowed + Simplified Chinese + Auto-HDR off
        let hsr = build_bot_env_profile("StarRail");
        assert!(hsr.applies);
        assert_eq!((hsr.width, hsr.height), (Some(1920), Some(1080)));
        assert_eq!(hsr.display_mode.as_deref(), Some("windowed"));
        assert_eq!(hsr.text_language.as_deref(), Some("cn"));
        assert_eq!(hsr.text_language_label.as_deref(), Some("Simplified Chinese"));
        assert!(hsr.summary.contains("Auto-HDR off"));
        assert!(hsr.detail.contains("Auto-HDR off"));

        // ZZZ (OneDragon): strictly 1920x1080 windowed + Simplified Chinese + Auto-HDR off
        let zzz = build_bot_env_profile("ZenlessZoneZero");
        assert!(zzz.applies);
        assert_eq!((zzz.width, zzz.height), (Some(1920), Some(1080)));
        assert_eq!(zzz.display_mode.as_deref(), Some("windowed"));
        assert_eq!(zzz.text_language.as_deref(), Some("cn"));
        assert_eq!(zzz.text_language_label.as_deref(), Some("Simplified Chinese"));
        assert!(zzz.summary.contains("Auto-HDR off"));
        assert!(zzz.detail.contains("Auto-HDR off"));

        // Endfield (MaaEnd): strictly 1920x1080 windowed + Simplified Chinese + Auto-HDR off + Win32 Foreground
        let ef = build_bot_env_profile("Endfield");
        assert!(ef.applies);
        assert_eq!((ef.width, ef.height), (Some(1920), Some(1080)));
        assert_eq!(ef.display_mode.as_deref(), Some("windowed"));
        assert_eq!(ef.text_language.as_deref(), Some("cn"));
        assert_eq!(ef.text_language_label.as_deref(), Some("Simplified Chinese"));
        assert!(ef.summary.contains("Auto-HDR off"));
        assert!(ef.summary.contains("Win32 Foreground"));
        assert!(ef.detail.contains("Auto-HDR off"));

        // Arknights (MAA): 1280x720 windowed + UI scale 100% PC client, text language unchanged
        let ak = build_bot_env_profile("Arknights");
        assert!(ak.applies);
        assert_eq!((ak.width, ak.height), (Some(1280), Some(720)));
        assert_eq!(ak.display_mode.as_deref(), Some("windowed"));
        assert_eq!(ak.text_language, None);
        assert!(ak.summary.contains("1280×720 Windowed"));
        assert!(ak.summary.contains("UI scale 100%"));
        assert!(ak.detail.contains("1280×720 Windowed"));

        // NIKKE (NKAS): windowed mode only, no resolution override (portrait 720x1280 managed by NKAS)
        let nikke = build_bot_env_profile("Nikke");
        assert!(nikke.applies);
        assert_eq!((nikke.width, nikke.height), (None, None));
        assert_eq!(nikke.display_mode.as_deref(), Some("windowed"));
        assert_eq!(nikke.text_language, None);

        // FGO (MaaFgo): emulator-based, skips cleanly
        let fgo = build_bot_env_profile("FateGrandOrder");
        assert!(!fgo.applies);
    }

    #[test]
    fn genshin_snapshot_apply_restore_preserves_general_data_and_guards_double_crash() {
        let store = MemRegStore::new();
        let subkey = subkey_for_game("GenshinImpact").unwrap();
        store.set_dword(subkey, "Screenmanager Resolution Width_h182942802", 2560);
        store.set_dword(subkey, "Screenmanager Resolution Height_h2627697771", 1440);
        store.set_dword(subkey, "Screenmanager Fullscreen mode_h3630240806", 1);
        // Intentionally omit Is Fullscreen mode to verify missing keys get deleted on restore
        let orig_input_data = json!({
            "scriptVersion": "OSRELWin7.2.0",
            "mouseSensitivity": 10.0,
            "joypadSenseIndex": 4,
            "mouseSenseIndex": 4,
            "mouseSenseIndexY": 3,
            "mouseFocusSenseIndex": 0,
            "switchWalkRunByBtn": false
        })
        .to_string();
        let orig_gen = json!({
            "deviceLanguageType": 1,
            "deviceVoiceLanguageType": 2,
            "volumeGlobal": 7,
            "enableHDR": true,
            "gammaValue": 2.45,
            "miniMapConfig": 0,
            "inputData": orig_input_data,
            "customField": "keep-me"
        })
        .to_string();
        store.set_bin_utf8(subkey, "GENERAL_DATA_h2389025596", &orig_gen);

        let backup_path = temp_backup_file("genshin_double_crash");
        let profile = build_bot_env_profile("GenshinImpact");

        // Run #1: enter bot env
        assert!(enter_bot_env_with_store(&profile, None, None, &backup_path, &store).unwrap());
        assert_eq!(store.get_dword(subkey, "Screenmanager Resolution Width_h182942802"), Some(1920));
        assert_eq!(store.get_dword(subkey, "Screenmanager Resolution Height_h2627697771"), Some(1080));
        assert_eq!(store.get_dword(subkey, "Screenmanager Fullscreen mode_h3630240806"), Some(3));
        assert_eq!(store.get_dword(subkey, "Screenmanager Is Fullscreen mode_h3981298716"), Some(0));

        let mid_gen: Value =
            serde_json::from_str(&store.get_bin_utf8(subkey, "GENERAL_DATA_h2389025596").unwrap())
                .unwrap();
        assert_eq!(mid_gen["deviceLanguageType"], 2); // Simplified Chinese
        assert_eq!(mid_gen["deviceVoiceLanguageType"], 2); // Untouched JP voice
        assert_eq!(mid_gen["volumeGlobal"], 7);
        assert_eq!(mid_gen["enableHDR"], true);
        assert_eq!(mid_gen["customField"], "keep-me");
        assert_eq!(mid_gen["gammaValue"].as_f64(), Some(GENSHIN_BOT_GAMMA_VALUE));
        assert_eq!(mid_gen["miniMapConfig"], 1);

        let mid_input: Value =
            serde_json::from_str(mid_gen["inputData"].as_str().unwrap()).unwrap();
        assert_eq!(mid_input["mouseSenseIndex"], 2);
        assert_eq!(mid_input["mouseSenseIndexY"], 2);
        assert_eq!(mid_input["mouseFocusSenseIndex"], 2);
        assert_eq!(mid_input["mouseFocusSenseIndexY"], 2);
        assert_eq!(mid_input["scriptVersion"], "OSRELWin7.2.0");
        assert_eq!(mid_input["mouseSensitivity"], 10.0);
        assert_eq!(mid_input["joypadSenseIndex"], 4);
        assert_eq!(mid_input["switchWalkRunByBtn"], false);

        // Simulate crash (no restore) + game saving new fields into BOTH GENERAL_DATA and inputData during run #1
        let mut crashed_input = mid_input.clone();
        crashed_input
            .as_object_mut()
            .unwrap()
            .insert("inRunTouchpad".to_string(), json!(5));
        let mut crashed_gen = mid_gen.clone();
        crashed_gen
            .as_object_mut()
            .unwrap()
            .insert("newInRunFlag".to_string(), json!(42));
        crashed_gen
            .as_object_mut()
            .unwrap()
            .insert("inputData".to_string(), Value::String(crashed_input.to_string()));
        store.set_bin_utf8(subkey, "GENERAL_DATA_h2389025596", &crashed_gen.to_string());

        // Run #2 enters BEFORE restore happened -> double-crash guard MUST preserve original values!
        assert!(enter_bot_env_with_store(&profile, None, None, &backup_path, &store).unwrap());
        assert_eq!(store.get_dword(subkey, "Screenmanager Resolution Width_h182942802"), Some(1920));

        // Now restore completes cleanly
        assert!(restore_bot_env_for_game_with_store("GenshinImpact", &backup_path, &store).unwrap());
        assert!(!backup_path.exists(), "backup file removed when all games restored");
        assert_eq!(store.get_dword(subkey, "Screenmanager Resolution Width_h182942802"), Some(2560));
        assert_eq!(store.get_dword(subkey, "Screenmanager Resolution Height_h2627697771"), Some(1440));
        assert_eq!(store.get_dword(subkey, "Screenmanager Fullscreen mode_h3630240806"), Some(1));
        assert!(
            !store.has_value(subkey, "Screenmanager Is Fullscreen mode_h3981298716"),
            "key that did not exist before run must be deleted on restore"
        );

        let restored_gen: Value =
            serde_json::from_str(&store.get_bin_utf8(subkey, "GENERAL_DATA_h2389025596").unwrap())
                .unwrap();
        assert_eq!(restored_gen["deviceLanguageType"], 1); // Original English restored!
        assert_eq!(restored_gen["deviceVoiceLanguageType"], 2);
        assert_eq!(restored_gen["gammaValue"].as_f64(), Some(2.45));
        assert_eq!(restored_gen["miniMapConfig"], 0);
        assert_eq!(restored_gen["newInRunFlag"], 42); // In-run state preserved!

        let restored_input: Value =
            serde_json::from_str(restored_gen["inputData"].as_str().unwrap()).unwrap();
        assert_eq!(restored_input["mouseSenseIndex"], 4);
        assert_eq!(restored_input["mouseSenseIndexY"], 3);
        assert_eq!(restored_input["mouseFocusSenseIndex"], 0);
        assert!(
            restored_input.get("mouseFocusSenseIndexY").is_none(),
            "nested inputData key that did not exist before run must be deleted on restore"
        );
        assert_eq!(restored_input["scriptVersion"], "OSRELWin7.2.0");
        assert_eq!(restored_input["joypadSenseIndex"], 4);
        assert_eq!(restored_input["inRunTouchpad"], 5); // In-run inputData key preserved!

        // Second restore is an idempotent no-op
        assert!(!restore_bot_env_for_game_with_store("GenshinImpact", &backup_path, &store).unwrap());
        let _ = fs::remove_dir_all(backup_path.parent().unwrap());
    }

    #[test]
    fn genshin_general_data_preserves_string_gamma_missing_fields_and_legacy_v4_backup() {
        let store = MemRegStore::new();
        let subkey = subkey_for_game("GenshinImpact").unwrap();
        store.set_dword(subkey, "Screenmanager Resolution Width_h182942802", 1920);
        store.set_dword(subkey, "Screenmanager Resolution Height_h2627697771", 1080);
        store.set_dword(subkey, "Screenmanager Fullscreen mode_h3630240806", 3);
        // gammaValue stored as string, miniMapConfig absent, inputData absent
        store.set_bin_utf8(
            subkey,
            "GENERAL_DATA_h2389025596",
            r#"{"deviceLanguageType":9,"gammaValue":"2.5","keepMe":123}"#,
        );

        let backup_path = temp_backup_file("genshin_edge_types");
        let profile = build_bot_env_profile("GenshinImpact");

        assert!(enter_bot_env_with_store(&profile, None, None, &backup_path, &store).unwrap());
        let mid: Value =
            serde_json::from_str(&store.get_bin_utf8(subkey, "GENERAL_DATA_h2389025596").unwrap())
                .unwrap();
        assert_eq!(mid["gammaValue"].as_f64(), Some(GENSHIN_BOT_GAMMA_VALUE));
        assert_eq!(mid["miniMapConfig"], 1);
        assert!(mid.get("inputData").is_none(), "must not fabricate missing inputData");

        assert!(restore_bot_env_for_game_with_store("GenshinImpact", &backup_path, &store).unwrap());
        let restored: Value =
            serde_json::from_str(&store.get_bin_utf8(subkey, "GENERAL_DATA_h2389025596").unwrap())
                .unwrap();
        assert_eq!(restored["deviceLanguageType"], 9);
        assert_eq!(restored["gammaValue"], json!("2.5"));
        assert!(restored["gammaValue"].is_string());
        assert!(restored.get("miniMapConfig").is_none());
        assert!(restored.get("inputData").is_none());
        assert_eq!(restored["keepMe"], 123);

        // Legacy v4 backup file (only genshin_general_data_lang, no genshin_general_data_extra)
        store.set_bin_utf8(
            subkey,
            "GENERAL_DATA_h2389025596",
            r#"{"deviceLanguageType":2,"gammaValue":2.2,"miniMapConfig":0}"#,
        );
        let legacy_backup = json!({
            "version": 1,
            "games": {
                "GenshinImpact": {
                    "game": "GenshinImpact",
                    "registry_subkey": subkey,
                    "created_at": "2026-01-01T00:00:00Z",
                    "values": {},
                    "genshin_general_data_lang": {
                        "existed": true,
                        "device_language_type": 1
                    }
                }
            }
        });
        fs::write(&backup_path, serde_json::to_string_pretty(&legacy_backup).unwrap()).unwrap();
        assert!(restore_bot_env_for_game_with_store("GenshinImpact", &backup_path, &store).unwrap());
        let after_legacy: Value =
            serde_json::from_str(&store.get_bin_utf8(subkey, "GENERAL_DATA_h2389025596").unwrap())
                .unwrap();
        assert_eq!(after_legacy["deviceLanguageType"], 1);
        assert_eq!(after_legacy["gammaValue"], 2.2);
        assert_eq!(after_legacy["miniMapConfig"], 0);

        let _ = fs::remove_dir_all(backup_path.parent().unwrap());
    }

    #[test]
    fn starrail_zzz_endfield_arknights_nikke_and_fgo_roundtrip_and_startup_recovery() {
        let store = MemRegStore::new();
        let backup_path = temp_backup_file("multi_game_recovery");

        // StarRail: 3440x1440 borderless English -> 1920x1080 windowed cn -> restored
        let hsr_key = subkey_for_game("StarRail").unwrap();
        store.set_dword(hsr_key, "Screenmanager Resolution Width_h182942802", 3440);
        store.set_dword(hsr_key, "Screenmanager Resolution Height_h2627697771", 1440);
        store.set_dword(hsr_key, "Screenmanager Fullscreen mode_h3630240806", 1);
        store.set_bin_utf8(
            hsr_key,
            "GraphicsSettings_PCResolution_h431323223",
            r#"{"width":3440,"height":1440,"isFullScreen":true}"#,
        );
        store.set_bin_utf8(hsr_key, "LanguageSettings_LocalTextLanguage_h2764291023", "en");
        store.set_bin_utf8(hsr_key, "LanguageSettings_LocalAudioLanguage_h882585060", "jp");

        let hsr_profile = build_bot_env_profile("StarRail");
        assert!(enter_bot_env_with_store(&hsr_profile, None, None, &backup_path, &store).unwrap());
        assert_eq!(
            store.get_bin_utf8(hsr_key, "LanguageSettings_LocalTextLanguage_h2764291023").as_deref(),
            Some("cn")
        );
        assert_eq!(
            store.get_bin_utf8(hsr_key, "LanguageSettings_LocalAudioLanguage_h882585060").as_deref(),
            Some("jp")
        );

        // ZZZ (OneDragon): switches display (including Default Screenmanager keys) to 1920x1080 windowed
        // and text strictly to 2 (Simplified Chinese) inside GENERAL_DATA.bin (never touching HSR's registry key)
        let zzz_key = subkey_for_game("ZenlessZoneZero").unwrap();
        store.set_dword(zzz_key, "Screenmanager Resolution Width_h182942802", 2560);
        store.set_dword(zzz_key, "Screenmanager Resolution Height_h2627697771", 1440);
        store.set_dword(zzz_key, "Screenmanager Resolution Width Default_h680557497", 2560);
        store.set_dword(zzz_key, "Screenmanager Resolution Height Default_h1380706816", 1440);
        store.set_dword(zzz_key, "Screenmanager Fullscreen mode_h3630240806", 1);
        store.set_dword(zzz_key, "Screenmanager Fullscreen mode Default_h401710285", 1);
        store.set_dword(zzz_key, "Screenmanager Resolution Use Native_h1405027254", 1);
        store.set_dword(zzz_key, "Screenmanager Resolution Use Native Default_h1405981789", 1);
        let zzz_gd_path = backup_path.parent().unwrap().join("zzz_multi_GENERAL_DATA.bin");
        let zzz_orig_json = "{\r\n    \"DeviceLanguageType\"     : 1,\r\n    \"DeviceLanguageVoiceType\" : -1\r\n}";
        fs::write(&zzz_gd_path, encode_zzz_general_data_bin(zzz_orig_json)).unwrap();
        let zzz_profile = build_bot_env_profile("ZenlessZoneZero");
        assert!(
            enter_bot_env_with_store(&zzz_profile, None, Some(&zzz_gd_path), &backup_path, &store)
                .unwrap()
        );
        assert_eq!(
            store.get_dword(zzz_key, "Screenmanager Resolution Width_h182942802"),
            Some(1920)
        );
        assert_eq!(
            store.get_dword(zzz_key, "Screenmanager Resolution Width Default_h680557497"),
            Some(1920)
        );
        assert_eq!(
            store.get_dword(zzz_key, "Screenmanager Resolution Height Default_h1380706816"),
            Some(1080)
        );
        assert_eq!(
            store.get_dword(zzz_key, "Screenmanager Fullscreen mode_h3630240806"),
            Some(3)
        );
        assert_eq!(
            store.get_dword(zzz_key, "Screenmanager Fullscreen mode Default_h401710285"),
            Some(3)
        );
        assert!(
            !store.has_value(zzz_key, "LanguageSettings_LocalTextLanguage_h2764291023"),
            "ZZZ must never write Star Rail's ignored LanguageSettings_LocalTextLanguage key"
        );
        let zzz_mid_json = decode_zzz_general_data_bin(&fs::read(&zzz_gd_path).unwrap()).unwrap();
        assert_eq!(
            read_zzz_general_data_int_field(&zzz_mid_json, "DeviceLanguageType"),
            Some(2)
        );

        // Endfield -> 1920x1080 windowed + cn (0)
        let ef_key = subkey_for_game("Endfield").unwrap();
        store.set_dword(ef_key, "video_resolution_width_h583690364", 2560);
        store.set_dword(ef_key, "video_resolution_height_h2517654917", 1440);
        store.set_dword(ef_key, "video_full_screen_h1998742411", 1);
        store.set_dword(ef_key, "language_text_change_h1448997164", 1); // en
        let ef_profile = build_bot_env_profile("Endfield");
        assert!(enter_bot_env_with_store(&ef_profile, None, None, &backup_path, &store).unwrap());
        assert_eq!(store.get_dword(ef_key, "video_resolution_width_h583690364"), Some(1920));
        assert_eq!(store.get_dword(ef_key, "video_full_screen_h1998742411"), Some(0));
        assert_eq!(store.get_dword(ef_key, "language_text_change_h1448997164"), Some(0));

        // NIKKE -> windowed only, never overwrites width/height
        let nikke_key = subkey_for_game("Nikke").unwrap();
        store.set_dword(nikke_key, "Screenmanager Resolution Width_h182942802", 720);
        store.set_dword(nikke_key, "Screenmanager Resolution Height_h2627697771", 1280);
        store.set_dword(nikke_key, "Screenmanager Fullscreen mode_h3630240806", 1);
        let nikke_profile = build_bot_env_profile("Nikke");
        assert!(enter_bot_env_with_store(&nikke_profile, None, None, &backup_path, &store).unwrap());
        assert_eq!(store.get_dword(nikke_key, "Screenmanager Resolution Width_h182942802"), Some(720));
        assert_eq!(store.get_dword(nikke_key, "Screenmanager Resolution Height_h2627697771"), Some(1280));
        assert_eq!(store.get_dword(nikke_key, "Screenmanager Fullscreen mode_h3630240806"), Some(3));

        // Arknights PC client subkey absent (emulator user) -> skips cleanly without error
        let ak_profile = build_bot_env_profile("Arknights");
        assert!(!enter_bot_env_with_store(&ak_profile, None, None, &backup_path, &store).unwrap());

        // FGO -> skips cleanly without error
        let fgo_profile = build_bot_env_profile("FateGrandOrder");
        assert!(!enter_bot_env_with_store(&fgo_profile, None, None, &backup_path, &store).unwrap());

        // Startup recovery while StarRail is actively running: must skip StarRail and restore ZZZ, Endfield, Nikke!
        let report = restore_all_bot_envs_with_store(&backup_path, &store, true, |g| g == "StarRail")
            .unwrap();
        assert_eq!(report.skipped_running_games, vec!["StarRail".to_string()]);
        assert!(report.restored_games.contains(&"ZenlessZoneZero".to_string()));
        assert!(report.restored_games.contains(&"Endfield".to_string()));
        assert!(report.restored_games.contains(&"Nikke".to_string()));
        // StarRail stays at bot env until finished
        assert_eq!(
            store.get_bin_utf8(hsr_key, "LanguageSettings_LocalTextLanguage_h2764291023").as_deref(),
            Some("cn")
        );
        // ZZZ, Endfield, Nikke restored
        let zzz_restored_json =
            decode_zzz_general_data_bin(&fs::read(&zzz_gd_path).unwrap()).unwrap();
        assert_eq!(zzz_restored_json, zzz_orig_json);
        assert_eq!(
            store.get_dword(zzz_key, "Screenmanager Resolution Width Default_h680557497"),
            Some(2560)
        );
        assert_eq!(
            store.get_dword(zzz_key, "Screenmanager Fullscreen mode Default_h401710285"),
            Some(1)
        );
        assert_eq!(store.get_dword(ef_key, "video_resolution_width_h583690364"), Some(2560));
        assert_eq!(store.get_dword(ef_key, "language_text_change_h1448997164"), Some(1));
        assert_eq!(store.get_dword(nikke_key, "Screenmanager Fullscreen mode_h3630240806"), Some(1));

        // Once StarRail exits, recovery restores it and deletes backup file
        let report2 =
            restore_all_bot_envs_with_store(&backup_path, &store, true, |_| false).unwrap();
        assert_eq!(report2.restored_games, vec!["StarRail".to_string()]);
        assert_eq!(store.get_dword(hsr_key, "Screenmanager Resolution Width_h182942802"), Some(3440));
        assert_eq!(
            store.get_bin_utf8(hsr_key, "LanguageSettings_LocalTextLanguage_h2764291023").as_deref(),
            Some("en")
        );
        assert!(!backup_path.exists());

        // Arknights PC client subkey present -> updates Screenmanager Width/Height + Window Width/Height,
        // resolutionSetting (1280x720 windowed) + uiScaler (1.0 = 100% max UI scale), preserves original
        // across double-crash, and restores cleanly (both existing & absent uiScaler / Window Width/Height).
        let ak_key = subkey_for_game("Arknights").unwrap();
        store.insert_subkey(ak_key);
        store.set_dword(ak_key, "Screenmanager Resolution Width_h182942802", 2560);
        store.set_dword(ak_key, "Screenmanager Resolution Height_h2627697771", 1440);
        store.set_dword(ak_key, "Screenmanager Resolution Window Width_h2524650974", 1918);
        store.set_dword(ak_key, "Screenmanager Resolution Window Height_h1684712807", 1058);
        store.set_dword(ak_key, "Screenmanager Fullscreen mode_h3630240806", 1);
        store.set_bin_utf8(
            ak_key,
            "common_setting_h2012961537",
            r#"{"musicVolume":0.5,"uiScaler":0.0,"resolutionSetting":{"width":0,"height":0,"isFullScreen":1,"isBorderless":1}}"#,
        );
        assert!(enter_bot_env_with_store(&ak_profile, None, None, &backup_path, &store).unwrap());
        assert_eq!(store.get_dword(ak_key, "Screenmanager Resolution Width_h182942802"), Some(1280));
        assert_eq!(store.get_dword(ak_key, "Screenmanager Resolution Height_h2627697771"), Some(720));
        assert_eq!(store.get_dword(ak_key, "Screenmanager Resolution Window Width_h2524650974"), Some(1280));
        assert_eq!(store.get_dword(ak_key, "Screenmanager Resolution Window Height_h1684712807"), Some(720));
        assert_eq!(store.get_dword(ak_key, "Screenmanager Fullscreen mode_h3630240806"), Some(3));
        assert_eq!(store.get_dword(ak_key, "Screenmanager Resolution Use Native_h1405027254"), Some(0));
        let ak_mid: Value =
            serde_json::from_str(&store.get_bin_utf8(ak_key, "common_setting_h2012961537").unwrap())
                .unwrap();
        assert_eq!(ak_mid["musicVolume"], 0.5);
        assert_eq!(ak_mid["uiScaler"], 1.0);
        assert_eq!(ak_mid["resolutionSetting"]["width"], 1280);
        assert_eq!(ak_mid["resolutionSetting"]["height"], 720);
        assert_eq!(ak_mid["resolutionSetting"]["isFullScreen"], 0);
        assert_eq!(ak_mid["resolutionSetting"]["isBorderless"], 0);
        // Double-crash guard: second enter must NOT overwrite the backed-up 0.0 uiScaler or original window size
        assert!(enter_bot_env_with_store(&ak_profile, None, None, &backup_path, &store).unwrap());
        assert!(restore_bot_env_for_game_with_store("Arknights", &backup_path, &store).unwrap());
        let ak_restored: Value =
            serde_json::from_str(&store.get_bin_utf8(ak_key, "common_setting_h2012961537").unwrap())
                .unwrap();
        assert_eq!(ak_restored["musicVolume"], 0.5);
        assert_eq!(ak_restored["uiScaler"], 0.0);
        assert_eq!(ak_restored["resolutionSetting"]["isBorderless"], 1);
        assert_eq!(store.get_dword(ak_key, "Screenmanager Resolution Width_h182942802"), Some(2560));
        assert_eq!(store.get_dword(ak_key, "Screenmanager Resolution Height_h2627697771"), Some(1440));
        assert_eq!(store.get_dword(ak_key, "Screenmanager Resolution Window Width_h2524650974"), Some(1918));
        assert_eq!(store.get_dword(ak_key, "Screenmanager Resolution Window Height_h1684712807"), Some(1058));
        assert_eq!(store.get_dword(ak_key, "Screenmanager Fullscreen mode_h3630240806"), Some(1));

        // Absent uiScaler -> forced to 1.0 during bot run, then removed on restore
        store.set_bin_utf8(
            ak_key,
            "common_setting_h2012961537",
            r#"{"musicVolume":0.5,"resolutionSetting":{"width":0,"height":0,"isFullScreen":1,"isBorderless":1}}"#,
        );
        assert!(enter_bot_env_with_store(&ak_profile, None, None, &backup_path, &store).unwrap());
        let ak_absent_mid: Value =
            serde_json::from_str(&store.get_bin_utf8(ak_key, "common_setting_h2012961537").unwrap())
                .unwrap();
        assert_eq!(ak_absent_mid["uiScaler"], 1.0);
        assert!(restore_bot_env_for_game_with_store("Arknights", &backup_path, &store).unwrap());
        let ak_absent_restored: Value =
            serde_json::from_str(&store.get_bin_utf8(ak_key, "common_setting_h2012961537").unwrap())
                .unwrap();
        assert!(ak_absent_restored.get("uiScaler").is_none());

        let _ = fs::remove_dir_all(backup_path.parent().unwrap());
    }

    #[test]
    fn auto_hdr_token_patching_covers_absent_existing_and_mixed_tokens() {
        assert_eq!(patch_user_gpu_prefs_disable_auto_hdr(None), "AutoHDREnable=0;");
        assert_eq!(patch_user_gpu_prefs_disable_auto_hdr(Some("")), "AutoHDREnable=0;");
        assert_eq!(
            patch_user_gpu_prefs_disable_auto_hdr(Some("GpuPreference=2;")),
            "GpuPreference=2;AutoHDREnable=0;"
        );
        assert_eq!(
            patch_user_gpu_prefs_disable_auto_hdr(Some("GpuPreference=2")),
            "GpuPreference=2;AutoHDREnable=0;"
        );
        assert_eq!(
            patch_user_gpu_prefs_disable_auto_hdr(Some("AutoHDREnable=1;")),
            "AutoHDREnable=0;"
        );
        assert_eq!(
            patch_user_gpu_prefs_disable_auto_hdr(Some(
                "GpuPreference=2;AutoHDREnable=1;SwapEffectUpgradeEnable=1;"
            )),
            "GpuPreference=2;AutoHDREnable=0;SwapEffectUpgradeEnable=1;"
        );
        assert_eq!(
            patch_user_gpu_prefs_disable_auto_hdr(Some("GpuPreference=2;autohdrenable=1;")),
            "GpuPreference=2;AutoHDREnable=0;"
        );
        assert_eq!(
            patch_user_gpu_prefs_disable_auto_hdr(Some(
                "AutoHDREnable=1;GpuPreference=2;AutoHDREnable=2;"
            )),
            "AutoHDREnable=0;GpuPreference=2;"
        );
    }

    #[test]
    fn starrail_and_endfield_auto_hdr_snapshot_patch_double_crash_and_lossless_restore() {
        let store = MemRegStore::new();
        let backup_path = temp_backup_file("auto_hdr_roundtrip");

        // 1. StarRail: existing GpuPreference=2;AutoHDREnable=1;SwapEffectUpgradeEnable=1;
        let hsr_key = subkey_for_game("StarRail").unwrap();
        let hsr_exe = r"D:\Collapse\SRGlb\Games\StarRail.exe";
        store.set_dword(hsr_key, "Screenmanager Resolution Width_h182942802", 2560);
        store.set_sz(
            DIRECTX_GPU_PREFS_SUBKEY,
            hsr_exe,
            "GpuPreference=2;AutoHDREnable=1;SwapEffectUpgradeEnable=1;",
        );

        let hsr_profile = build_bot_env_profile("StarRail");
        assert!(
            enter_bot_env_with_store(&hsr_profile, Some(hsr_exe), None, &backup_path, &store)
                .unwrap()
        );
        assert_eq!(
            store.get_sz(DIRECTX_GPU_PREFS_SUBKEY, hsr_exe).as_deref(),
            Some("GpuPreference=2;AutoHDREnable=0;SwapEffectUpgradeEnable=1;")
        );

        // Double-crash guard: re-entering BEFORE restore must NOT overwrite the original AutoHDREnable=1 snapshot
        assert!(
            enter_bot_env_with_store(&hsr_profile, Some(hsr_exe), None, &backup_path, &store)
                .unwrap()
        );
        assert_eq!(
            store.get_sz(DIRECTX_GPU_PREFS_SUBKEY, hsr_exe).as_deref(),
            Some("GpuPreference=2;AutoHDREnable=0;SwapEffectUpgradeEnable=1;")
        );

        assert!(restore_bot_env_for_game_with_store("StarRail", &backup_path, &store).unwrap());
        assert_eq!(
            store.get_sz(DIRECTX_GPU_PREFS_SUBKEY, hsr_exe).as_deref(),
            Some("GpuPreference=2;AutoHDREnable=1;SwapEffectUpgradeEnable=1;")
        );
        assert!(!backup_path.exists());

        // 2. StarRail: existing GpuPreference=2; (no AutoHDREnable token before run) -> exact restore
        store.set_sz(DIRECTX_GPU_PREFS_SUBKEY, hsr_exe, "GpuPreference=2;");
        assert!(
            enter_bot_env_with_store(&hsr_profile, Some(hsr_exe), None, &backup_path, &store)
                .unwrap()
        );
        assert_eq!(
            store.get_sz(DIRECTX_GPU_PREFS_SUBKEY, hsr_exe).as_deref(),
            Some("GpuPreference=2;AutoHDREnable=0;")
        );
        assert!(restore_bot_env_for_game_with_store("StarRail", &backup_path, &store).unwrap());
        assert_eq!(
            store.get_sz(DIRECTX_GPU_PREFS_SUBKEY, hsr_exe).as_deref(),
            Some("GpuPreference=2;")
        );

        // 3. ZZZ & GenshinImpact: preserve existing AppStatus=4; while disabling Auto-HDR, restore losslessly
        let zzz_key = subkey_for_game("ZenlessZoneZero").unwrap();
        let zzz_exe = r"Z:\HalcyonFakeTest\ZZZGlb\ZenlessZoneZero Game\ZenlessZoneZero.exe";
        store.set_dword(zzz_key, "Screenmanager Resolution Width_h182942802", 2560);
        store.set_sz(DIRECTX_GPU_PREFS_SUBKEY, zzz_exe, "AppStatus=4;");
        let zzz_profile = build_bot_env_profile("ZenlessZoneZero");
        assert!(
            enter_bot_env_with_store(&zzz_profile, Some(zzz_exe), None, &backup_path, &store)
                .unwrap()
        );
        assert_eq!(
            store.get_sz(DIRECTX_GPU_PREFS_SUBKEY, zzz_exe).as_deref(),
            Some("AppStatus=4;AutoHDREnable=0;")
        );
        assert!(restore_bot_env_for_game_with_store("ZenlessZoneZero", &backup_path, &store).unwrap());
        assert_eq!(
            store.get_sz(DIRECTX_GPU_PREFS_SUBKEY, zzz_exe).as_deref(),
            Some("AppStatus=4;")
        );

        let gi_key = subkey_for_game("GenshinImpact").unwrap();
        let gi_exe = r"Z:\HalcyonFakeTest\GIGlb\Genshin Impact game\GenshinImpact.exe";
        store.set_dword(gi_key, "Screenmanager Resolution Width_h182942802", 2560);
        let gi_profile = build_bot_env_profile("GenshinImpact");
        assert!(
            enter_bot_env_with_store(&gi_profile, Some(gi_exe), None, &backup_path, &store)
                .unwrap()
        );
        assert_eq!(
            store.get_sz(DIRECTX_GPU_PREFS_SUBKEY, gi_exe).as_deref(),
            Some("AutoHDREnable=0;")
        );
        assert!(restore_bot_env_for_game_with_store("GenshinImpact", &backup_path, &store).unwrap());
        assert!(!store.has_value(DIRECTX_GPU_PREFS_SUBKEY, gi_exe));

        // 4. Endfield: value completely ABSENT before run -> written as AutoHDREnable=0; and DELETED on restore
        let ef_key = subkey_for_game("Endfield").unwrap();
        let ef_exe = r"Z:\HalcyonFakeTest\GRYPHLINK\games\EndField Game\Endfield.exe";
        store.set_dword(ef_key, "video_resolution_width_h583690364", 2560);
        assert!(!store.has_value(DIRECTX_GPU_PREFS_SUBKEY, ef_exe));

        let ef_profile = build_bot_env_profile("Endfield");
        assert!(
            enter_bot_env_with_store(&ef_profile, Some(ef_exe), None, &backup_path, &store)
                .unwrap()
        );
        assert_eq!(
            store.get_sz(DIRECTX_GPU_PREFS_SUBKEY, ef_exe).as_deref(),
            Some("AutoHDREnable=0;")
        );

        // Simulate crash + startup recovery
        let report =
            restore_all_bot_envs_with_store(&backup_path, &store, true, |_| false).unwrap();
        assert_eq!(report.restored_games, vec!["Endfield".to_string()]);
        assert!(
            !store.has_value(DIRECTX_GPU_PREFS_SUBKEY, ef_exe),
            "absent Auto-HDR value must be deleted on restore"
        );
        assert!(!backup_path.exists());

        let _ = fs::remove_dir_all(backup_path.parent().unwrap());
    }

    #[test]
    fn zzz_sleepy_codec_roundtrip_covers_evil_bytes_varint_and_invalid_inputs() {
        // 1. Empty, tiny, < 0x40, >= 0x40, non-ASCII UTF-8 (evil-adjacent and multi-byte),
        //    and multi-byte LEB128 varint lengths (> 127 and > 16384 bytes)
        let cases = [
            "".to_string(),
            "{}".to_string(),
            "{\r\n    \"DeviceLanguageType\"     : 1,\r\n    \"DeviceLanguageVoiceType\" : -1\r\n}"
                .to_string(),
            "0123456789 !\"#$%&'()*+,-./:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~\t\r\n"
                .to_string(),
            "{\"cn\":\"简体中文\",\"jp\":\"日本語\",\"kr\":\"한국어\",\"emoji\":\"🎮⚡\",\"edge\":\"@?~\\u0000\"}"
                .to_string(),
            format!("{{\"pad\":\"{}\",\"DeviceLanguageType\" : 9}}", "A ".repeat(200)),
            format!("{{\"big\":\"{}\",\"DeviceLanguageType\" : 13}}", "简体09@?".repeat(2500)),
        ];

        for plain in &cases {
            let encoded = encode_zzz_general_data_bin(plain);
            assert_eq!(&encoded[..22], &ZZZ_GENERAL_DATA_HEADER);
            assert_eq!(*encoded.last().unwrap(), ZZZ_GENERAL_DATA_FOOTER);
            let decoded = decode_zzz_general_data_bin(&encoded).expect("sleepy roundtrip decode");
            assert_eq!(&decoded, plain);
            // Re-encoding must be byte-for-byte deterministic
            assert_eq!(encode_zzz_general_data_bin(&decoded), encoded);
        }

        // Verify varint uses > 1 byte when payload > 127 bytes
        let medium = encode_zzz_general_data_bin(&"x".repeat(300));
        assert_ne!(medium[22] & 0x80, 0, "LEB128 length > 127 must set continuation bit");

        // 2. Malformed inputs must return Err without panicking
        assert!(decode_zzz_general_data_bin(&[]).is_err());
        assert!(decode_zzz_general_data_bin(&[0u8; 23]).is_err());
        let mut bad_hdr = encode_zzz_general_data_bin("{}");
        bad_hdr[0] = 0xFF;
        assert!(decode_zzz_general_data_bin(&bad_hdr).is_err());

        let mut bad_footer = encode_zzz_general_data_bin("{}");
        *bad_footer.last_mut().unwrap() = 0x0C;
        assert!(decode_zzz_general_data_bin(&bad_footer).is_err());

        let mut truncated = encode_zzz_general_data_bin("{\"a\":1}");
        truncated.pop();
        assert!(decode_zzz_general_data_bin(&truncated).is_err());

        let mut bad_varint = ZZZ_GENERAL_DATA_HEADER.to_vec();
        bad_varint.extend_from_slice(&[0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x0B]);
        assert!(decode_zzz_general_data_bin(&bad_varint).is_err());
    }

    #[test]
    fn zzz_general_data_snapshot_patch_double_crash_and_lossless_restore() {
        let store = MemRegStore::new();
        let backup_path = temp_backup_file("zzz_general_data_roundtrip");
        let gd_dir = backup_path.parent().unwrap();
        let gd_path = gd_dir.join("GENERAL_DATA.bin");

        let zzz_key = subkey_for_game("ZenlessZoneZero").unwrap();
        store.set_dword(zzz_key, "Screenmanager Resolution Width_h182942802", 2560);
        store.set_dword(zzz_key, "Screenmanager Resolution Height_h2627697771", 1440);
        store.set_dword(zzz_key, "Screenmanager Resolution Width Default_h680557497", 1920);
        store.set_dword(zzz_key, "Screenmanager Resolution Height Default_h1380706816", 1080);
        store.set_dword(zzz_key, "Screenmanager Fullscreen mode_h3630240806", 1);
        store.set_dword(zzz_key, "Screenmanager Fullscreen mode Default_h401710285", 3);
        store.set_dword(zzz_key, "Screenmanager Resolution Use Native_h1405027254", 1);
        store.set_dword(zzz_key, "Screenmanager Resolution Use Native Default_h1405981789", 1);

        let orig_json = concat!(
            "{\r\n",
            "    \"Nested\" : {\r\n",
            "        \"DeviceLanguageType\" : 99\r\n",
            "    },\r\n",
            "    \"EscapedNote\" : \"fake \\\"DeviceLanguageType\\\" : 77\",\r\n",
            "    \"DeviceLanguageType\"     : 1,\r\n",
            "    \"DeviceLanguageVoiceType\" : -1,\r\n",
            "    \"KeepFloat\" : 1.2500,\r\n",
            "    \"Label\" : \"绝区零\"\r\n",
            "}"
        );
        fs::write(&gd_path, encode_zzz_general_data_bin(orig_json)).unwrap();

        // Personal settings helpers read & write GENERAL_DATA.bin cleanly
        assert_eq!(
            read_zzz_general_data_langs_from_path(&gd_path),
            Some((Some("en".to_string()), None))
        );
        write_zzz_general_data_langs_to_path(&gd_path, Some("jp"), Some("kr")).unwrap();
        assert_eq!(
            read_zzz_general_data_langs_from_path(&gd_path),
            Some((Some("jp".to_string()), Some("kr".to_string())))
        );
        // Reset back to original fixture for bot-run test
        fs::write(&gd_path, encode_zzz_general_data_bin(orig_json)).unwrap();

        let profile = build_bot_env_profile("ZenlessZoneZero");
        // Run #1: enter bot env -> snapshots 1, patches to 2 (Simplified Chinese)
        assert!(
            enter_bot_env_with_store(&profile, None, Some(&gd_path), &backup_path, &store).unwrap()
        );
        let mid_json = decode_zzz_general_data_bin(&fs::read(&gd_path).unwrap()).unwrap();
        assert_eq!(
            mid_json,
            orig_json.replace(
                "\"DeviceLanguageType\"     : 1,",
                "\"DeviceLanguageType\"     : 2,"
            ),
            "patching DeviceLanguageType must preserve exact whitespace, nested keys, floats, and Unicode"
        );

        // Simulate in-run game write adding a new key while running at DeviceLanguageType = 2
        let in_run_json = mid_json.replace(
            "\"Label\" : \"绝区零\"\r\n}",
            "\"Label\" : \"绝区零\",\r\n    \"InRunFlag\" : 42\r\n}",
        );
        fs::write(&gd_path, encode_zzz_general_data_bin(&in_run_json)).unwrap();

        // Run #2 enters BEFORE restore (double-crash guard MUST preserve original snapshot = 1!)
        assert!(
            enter_bot_env_with_store(&profile, None, Some(&gd_path), &backup_path, &store).unwrap()
        );

        // Restore completes cleanly
        assert!(restore_bot_env_for_game_with_store("ZenlessZoneZero", &backup_path, &store).unwrap());
        assert!(!backup_path.exists());

        let restored_json = decode_zzz_general_data_bin(&fs::read(&gd_path).unwrap()).unwrap();
        assert_eq!(
            read_zzz_general_data_int_field(&restored_json, "DeviceLanguageType"),
            Some(1)
        );
        assert!(
            restored_json.contains("\"DeviceLanguageType\"     : 1,"),
            "exact spacing around DeviceLanguageType preserved on restore"
        );
        assert!(
            restored_json.contains("\"InRunFlag\" : 42"),
            "in-run changes made by the game must be preserved on restore"
        );
        assert!(restored_json.contains("\"DeviceLanguageType\" : 99"));
        assert!(restored_json.contains("\"KeepFloat\" : 1.2500"));

        // Verify absent DeviceLanguageType (existed=false) gets added on enter and removed on restore
        let no_lang_json = "{\r\n    \"DeviceLanguageVoiceType\" : 3,\r\n    \"Keep\" : true\r\n}";
        fs::write(&gd_path, encode_zzz_general_data_bin(no_lang_json)).unwrap();
        assert!(
            enter_bot_env_with_store(&profile, None, Some(&gd_path), &backup_path, &store).unwrap()
        );
        let mid_added = decode_zzz_general_data_bin(&fs::read(&gd_path).unwrap()).unwrap();
        assert_eq!(
            read_zzz_general_data_int_field(&mid_added, "DeviceLanguageType"),
            Some(2)
        );
        assert!(restore_bot_env_for_game_with_store("ZenlessZoneZero", &backup_path, &store).unwrap());
        let restored_removed = decode_zzz_general_data_bin(&fs::read(&gd_path).unwrap()).unwrap();
        assert_eq!(
            read_zzz_general_data_int_field(&restored_removed, "DeviceLanguageType"),
            None
        );
        let parsed: Value =
            serde_json::from_str(&restored_removed).expect("valid JSON after field removal");
        assert_eq!(parsed["DeviceLanguageVoiceType"], 3);
        assert_eq!(parsed["Keep"], true);

        let _ = fs::remove_dir_all(gd_dir);
    }

    #[test]
    fn zzz_general_data_live_file_read_only_byte_exact_roundtrip() {
        let live_path = Path::new(
            r"D:\Collapse\ZZZGlb\ZenlessZoneZero Game\ZenlessZoneZero_Data\Persistent\LocalStorage\GENERAL_DATA.bin",
        );
        if !live_path.is_file() {
            return;
        }
        let orig_bytes = fs::read(live_path).expect("read-only access to live GENERAL_DATA.bin");
        let decoded = decode_zzz_general_data_bin(&orig_bytes)
            .expect("decode live GENERAL_DATA.bin cleanly");
        assert!(
            serde_json::from_str::<Value>(&decoded).is_ok(),
            "decoded GENERAL_DATA.bin must be valid JSON"
        );
        assert!(
            read_zzz_general_data_int_field(&decoded, "DeviceLanguageType").is_some(),
            "live GENERAL_DATA.bin must contain DeviceLanguageType"
        );
        let reencoded = encode_zzz_general_data_bin(&decoded);
        assert_eq!(
            reencoded, orig_bytes,
            "Rust Sleepy codec must roundtrip live GENERAL_DATA.bin byte-for-byte"
        );
    }

    #[test]
    fn unity_playerprefs_hash_matches_verified_live_hoyo_keys() {
        let cases = [
            ("MIHOYOSDK_PROTOCOL__en", 3838456622u32),
            ("MIHOYOSDK_PROTOCOL__zh-cn", 1189219383u32),
            ("MIHOYOSDK_PROTOCOL_1_67106707_en", 819739846u32),
            ("MIHOYOSDK_PROTOCOL_1_67106707_zh-cn", 4125599519u32),
            ("MIHOYOSDK_PROTOCOL_SHOW_FLAG_1_67106707_en", 3798078697u32),
            (
                "MIHOYOSDK_PROTOCOL_SHOW_FLAG_1_67106707_zh-cn",
                1805988048u32,
            ),
            ("MIHOYOSDK_USER_AGREEMENT_SHOW_FLAG_en", 991260224u32),
            ("MIHOYOSDK_USER_AGREEMENT_SHOW_FLAG_zh-cn", 466595801u32),
        ];
        for (name, expected_hash) in cases {
            assert_eq!(
                unity_playerprefs_hash(name),
                expected_hash,
                "hash mismatch for {name}"
            );
            assert_eq!(
                unity_playerprefs_key(name),
                format!("{name}_h{expected_hash}")
            );
        }
    }

    #[test]
    fn mirror_hoyo_tos_acceptance_to_zh_cn_mirrors_updates_stale_and_never_forges() {
        let subkey = r"Software\miHoYo\ZenlessZoneZero";

        // 1. Empty registry: never invents/forges consent
        let empty_store = MemRegStore::new();
        empty_store.insert_subkey(subkey);
        empty_store.set_dword(subkey, "Screenmanager Resolution Width_h182942802", 2560);
        mirror_hoyo_tos_acceptance_to_zh_cn(&empty_store, subkey);
        assert_eq!(
            empty_store.list_value_names(subkey),
            vec!["Screenmanager Resolution Width_h182942802".to_string()],
            "must never forge ToS acceptance when no non-zh-cn keys exist"
        );

        // 2. Mirrors _en PROTOCOL, PROTOCOL_<uid>, PROTOCOL_SHOW_FLAG, and USER_AGREEMENT_SHOW_FLAG
        let store = MemRegStore::new();
        store.insert_subkey(subkey);
        let k_proto_en = unity_playerprefs_key("MIHOYOSDK_PROTOCOL__en");
        let k_proto_uid_en = unity_playerprefs_key("MIHOYOSDK_PROTOCOL_1_67106707_en");
        let k_show_en = unity_playerprefs_key("MIHOYOSDK_PROTOCOL_SHOW_FLAG_1_67106707_en");
        let k_ua_en = unity_playerprefs_key("MIHOYOSDK_USER_AGREEMENT_SHOW_FLAG_en");

        let k_proto_zh = unity_playerprefs_key("MIHOYOSDK_PROTOCOL__zh-cn");
        let k_proto_uid_zh = unity_playerprefs_key("MIHOYOSDK_PROTOCOL_1_67106707_zh-cn");
        let k_show_zh = unity_playerprefs_key("MIHOYOSDK_PROTOCOL_SHOW_FLAG_1_67106707_zh-cn");
        let k_ua_zh = unity_playerprefs_key("MIHOYOSDK_USER_AGREEMENT_SHOW_FLAG_zh-cn");

        store.set_bin_utf8(
            subkey,
            &k_proto_en,
            r#"{"id":1,"language":"en","major":20,"minimum":0}"#,
        );
        store.set_bin_utf8(
            subkey,
            &k_proto_uid_en,
            r#"{"id":2,"language" : "en","major":20,"minimum":1}"#,
        );
        store.set_bin_utf8(
            subkey,
            &k_show_en,
            r#"{"language":"en","major":20,"isShow":true}"#,
        );
        store.set_bin_utf8(subkey, &k_ua_en, r#"{"isShow":true,"isUpdate":true}"#);

        mirror_hoyo_tos_acceptance_to_zh_cn(&store, subkey);

        assert_eq!(
            store.get_bin_utf8(subkey, &k_proto_zh).as_deref(),
            Some(r#"{"id":1,"language":"zh-cn","major":20,"minimum":0}"#)
        );
        assert_eq!(
            store.get_bin_utf8(subkey, &k_proto_uid_zh).as_deref(),
            Some(r#"{"id":2,"language":"zh-cn","major":20,"minimum":1}"#)
        );
        assert_eq!(
            store.get_bin_utf8(subkey, &k_show_zh).as_deref(),
            Some(r#"{"language":"zh-cn","major":20,"isShow":true}"#)
        );
        assert_eq!(
            store.get_bin_utf8(subkey, &k_ua_zh).as_deref(),
            Some(r#"{"isShow":true,"isUpdate":true}"#)
        );

        // Verify written value is null-terminated REG_BINARY
        {
            let map = store.keys.borrow();
            let (typ, raw) = map.get(subkey).unwrap().get(&k_proto_zh).unwrap();
            assert_eq!(*typ, REG_BINARY_TYPE);
            assert_eq!(raw.last(), Some(&0u8));
        }

        // 3. Stale zh-cn major (19 < 20) gets updated; equal/newer zh-cn major is left untouched
        store.set_bin_utf8(
            subkey,
            &k_proto_zh,
            r#"{"id":1,"language":"zh-cn","major":19,"minimum":0,"stale":true}"#,
        );
        store.set_bin_utf8(
            subkey,
            &k_proto_uid_zh,
            r#"{"id":2,"language":"zh-cn","major":20,"keep":"equal"}"#,
        );
        store.set_bin_utf8(
            subkey,
            &k_show_zh,
            r#"{"language":"zh-cn","major":21,"keep":"newer"}"#,
        );

        mirror_hoyo_tos_acceptance_to_zh_cn(&store, subkey);

        assert_eq!(
            store.get_bin_utf8(subkey, &k_proto_zh).as_deref(),
            Some(r#"{"id":1,"language":"zh-cn","major":20,"minimum":0}"#),
            "stale zh-cn major (19) must be updated to en major (20)"
        );
        assert_eq!(
            store.get_bin_utf8(subkey, &k_proto_uid_zh).as_deref(),
            Some(r#"{"id":2,"language":"zh-cn","major":20,"keep":"equal"}"#),
            "equal zh-cn major (20) must be left untouched"
        );
        assert_eq!(
            store.get_bin_utf8(subkey, &k_show_zh).as_deref(),
            Some(r#"{"language":"zh-cn","major":21,"keep":"newer"}"#),
            "newer zh-cn major (21) must be left untouched"
        );

        // 4. End-to-end enter_bot_env_with_store + restore preserves mirrored zh-cn keys for GI/HSR/ZZZ
        for game in ["GenshinImpact", "StarRail", "ZenlessZoneZero"] {
            let g_subkey = subkey_for_game(game).unwrap();
            let g_store = MemRegStore::new();
            g_store.insert_subkey(g_subkey);
            g_store.set_dword(g_subkey, "Screenmanager Resolution Width_h182942802", 2560);
            g_store.set_bin_utf8(
                g_subkey,
                &k_proto_en,
                r#"{"id":7,"language":"en","major":22}"#,
            );
            g_store.set_bin_utf8(g_subkey, &k_ua_en, r#"{"isShow":true,"isUpdate":true}"#);

            let backup_path = temp_backup_file(&format!("hoyo_tos_{game}"));
            let profile = build_bot_env_profile(game);
            assert!(
                enter_bot_env_with_store(&profile, None, None, &backup_path, &g_store).unwrap()
            );
            assert_eq!(
                g_store.get_bin_utf8(g_subkey, &k_proto_zh).as_deref(),
                Some(r#"{"id":7,"language":"zh-cn","major":22}"#)
            );
            assert_eq!(
                g_store.get_bin_utf8(g_subkey, &k_ua_zh).as_deref(),
                Some(r#"{"isShow":true,"isUpdate":true}"#)
            );

            assert!(restore_bot_env_for_game_with_store(game, &backup_path, &g_store).unwrap());
            assert_eq!(
                g_store.get_dword(g_subkey, "Screenmanager Resolution Width_h182942802"),
                Some(2560)
            );
            assert_eq!(
                g_store.get_bin_utf8(g_subkey, &k_proto_zh).as_deref(),
                Some(r#"{"id":7,"language":"zh-cn","major":22}"#),
                "mirrored zh-cn ToS keys must remain after exit_bot_env for {game}"
            );
            assert_eq!(
                g_store.get_bin_utf8(g_subkey, &k_ua_zh).as_deref(),
                Some(r#"{"isShow":true,"isUpdate":true}"#)
            );
            let _ = fs::remove_file(&backup_path);
        }
    }
}
