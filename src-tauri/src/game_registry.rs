use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;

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
    match game {
        "GenshinImpact" => Ok(r"Software\miHoYo\Genshin Impact"),
        "StarRail" => Ok(r"Software\Cognosphere\Star Rail"),
        "ZenlessZoneZero" => Ok(r"Software\miHoYo\ZenlessZoneZero"),
        "Endfield" => Ok(r"Software\Gryphline\Endfield"),
        "Arknights" => Ok(r"Software\Yostar\Arknights_EN"),
        "Nikke" => Ok(r"Software\com_proximabeta\NIKKE"),
        "Morimens" => Ok(r"Software\Morimens\忘卻前夜 Morimens"),
        _ => Err(format!("Unsupported game: {game}")),
    }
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
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from(r"C:\Automation"));
    base.join("Halcyon").join(format!("game_args_{game}.json"))
}

fn morimens_config_path() -> Option<PathBuf> {
    let paths = crate::setup_manager::load_paths_config_sync();
    if let Some(entry) = paths.games.get("Morimens") {
        let exe = PathBuf::from(entry.game_exe.trim());
        if let Some(dir) = exe.parent() {
            let cfg = dir.join("z1_use.cfg");
            if cfg.exists() {
                return Some(cfg);
            }
            if exe.exists() || dir.exists() {
                return Some(cfg);
            }
        }
    }
    for drive in ['C', 'D', 'E', 'F', 'G'] {
        for rel in [
            r"SteamLibrary\steamapps\common\Morimens\z1_use.cfg",
            r"Program Files (x86)\Steam\steamapps\common\Morimens\z1_use.cfg",
            r"Steam\steamapps\common\Morimens\z1_use.cfg",
            r"Games\Morimens\z1_use.cfg",
            r"Morimens\z1_use.cfg",
        ] {
            let candidate = PathBuf::from(format!("{drive}:\\{rel}"));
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

            if let Some(t) = reg.read_bin_utf8("LanguageSettings_LocalTextLanguage_h2764291023") {
                if !t.is_empty() {
                    text_language = t;
                }
            }
            if let Some(a) = reg.read_bin_utf8("LanguageSettings_LocalAudioLanguage_h882585060") {
                if !a.is_empty() {
                    audio_language = a;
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
            }

            // Language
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
fn save_full_game_settings_sync(_s: FullGameSettings) -> Result<(), String> {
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

#[cfg(test)]
mod tests {
    use super::*;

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
}
