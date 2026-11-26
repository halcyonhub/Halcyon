use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::runner::hidden_cmd;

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

fn genshin_text_from_int(n: i64) -> &'static str {
    match n {
        1 => "en",
        2 => "cn",
        3 => "cht",
        9 => "jp",
        10 => "kr",
        _ => "en",
    }
}

fn genshin_text_to_int(s: &str) -> i64 {
    match s {
        "cn" => 2,
        "cht" => 3,
        "jp" => 9,
        "kr" => 10,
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

fn get_game_display_lang_sync(game: &str) -> Result<GameDisplayLangSettings, String> {
    let reg_path = match game {
        "GenshinImpact" => r"HKCU:\Software\miHoYo\Genshin Impact",
        "StarRail" => r"HKCU:\Software\Cognosphere\Star Rail",
        "ZenlessZoneZero" => r"HKCU:\Software\miHoYo\ZenlessZoneZero",
        _ => return Err(format!("Unsupported game: {game}")),
    };

    let ps = format!(
        r#"
$path = '{reg_path}'
if (-not (Test-Path -LiteralPath $path)) {{
    [ordered]@{{ available = $false }} | ConvertTo-Json -Compress
    exit 0
}}
$reg = Get-Item -LiteralPath $path
$w = $reg.GetValue('Screenmanager Resolution Width_h182942802')
$h = $reg.GetValue('Screenmanager Resolution Height_h2627697771')
$fsMode = $reg.GetValue('Screenmanager Fullscreen mode_h3630240806')
$genBin = $reg.GetValue('GENERAL_DATA_h2389025596')
$genStr = if ($genBin -is [byte[]]) {{ [Text.Encoding]::UTF8.GetString($genBin).Trim([char]0) }} else {{ $null }}
$hsrTextBin = $reg.GetValue('LanguageSettings_LocalTextLanguage_h2764291023')
$hsrText = if ($hsrTextBin -is [byte[]]) {{ [Text.Encoding]::UTF8.GetString($hsrTextBin).Trim([char]0) }} else {{ $null }}
$hsrAudioBin = $reg.GetValue('LanguageSettings_LocalAudioLanguage_h882585060')
$hsrAudio = if ($hsrAudioBin -is [byte[]]) {{ [Text.Encoding]::UTF8.GetString($hsrAudioBin).Trim([char]0) }} else {{ $null }}
$hsrResBin = $reg.GetValue('GraphicsSettings_PCResolution_h431323223')
$hsrRes = if ($hsrResBin -is [byte[]]) {{ [Text.Encoding]::UTF8.GetString($hsrResBin).Trim([char]0) }} else {{ $null }}
[ordered]@{{
    available = $true
    width = $w
    height = $h
    fsMode = $fsMode
    genStr = $genStr
    hsrText = $hsrText
    hsrAudio = $hsrAudio
    hsrRes = $hsrRes
}} | ConvertTo-Json -Compress
"#
    );

    let out = hidden_cmd("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &ps])
        .output()
        .map_err(|e| format!("Failed to read game registry: {e}"))?;

    if !out.status.success() {
        return Err("Could not query Windows Registry for game settings".to_string());
    }

    let raw = String::from_utf8_lossy(&out.stdout);
    let v: Value = serde_json::from_str(raw.trim()).unwrap_or(Value::Null);
    if !v.get("available").and_then(|x| x.as_bool()).unwrap_or(false) {
        return Ok(GameDisplayLangSettings {
            game: game.to_string(),
            available: false,
            width: 1920,
            height: 1080,
            fullscreen: false,
            text_language: "en".to_string(),
            audio_language: "en".to_string(),
            note: Some(format!("Registry key not found ({reg_path}). Launch the game once first.")),
        });
    }

    let mut width = v.get("width").and_then(|x| x.as_i64()).unwrap_or(1920) as i32;
    let mut height = v.get("height").and_then(|x| x.as_i64()).unwrap_or(1080) as i32;
    let mut fullscreen = v.get("fsMode").and_then(|x| x.as_i64()).unwrap_or(3) != 3;
    let mut text_lang = "en".to_string();
    let mut audio_lang = "en".to_string();
    let mut note = None;

    match game {
        "GenshinImpact" => {
            if let Some(gen_str) = v.get("genStr").and_then(|x| x.as_str()) {
                if let Ok(gen_json) = serde_json::from_str::<Value>(gen_str) {
                    if let Some(tl) = gen_json.get("deviceLanguageType").and_then(|x| x.as_i64()) {
                        text_lang = genshin_text_from_int(tl).to_string();
                    }
                    if let Some(al) = gen_json
                        .get("deviceVoiceLanguageType")
                        .and_then(|x| x.as_i64())
                    {
                        audio_lang = genshin_audio_from_int(al).to_string();
                    }
                }
            }
        }
        "StarRail" => {
            if let Some(res_str) = v.get("hsrRes").and_then(|x| x.as_str()) {
                if let Ok(rj) = serde_json::from_str::<Value>(res_str) {
                    if let Some(w) = rj.get("width").and_then(|x| x.as_i64()) {
                        width = w as i32;
                    }
                    if let Some(h) = rj.get("height").and_then(|x| x.as_i64()) {
                        height = h as i32;
                    }
                    if let Some(fs) = rj.get("isFullScreen").and_then(|x| x.as_bool()) {
                        fullscreen = fs;
                    }
                }
            }
            if let Some(t) = v.get("hsrText").and_then(|x| x.as_str()) {
                if !t.is_empty() {
                    text_lang = t.to_string();
                }
            }
            if let Some(a) = v.get("hsrAudio").and_then(|x| x.as_str()) {
                if !a.is_empty() {
                    audio_lang = a.to_string();
                }
            }
        }
        "ZenlessZoneZero" => {
            note = Some(
                "Resolution & window mode are edited directly in Registry. ZZZ stores text/audio language inside encrypted GENERAL_DATA.bin (change in-game or via Collapse)."
                    .to_string(),
            );
        }
        _ => {}
    }

    Ok(GameDisplayLangSettings {
        game: game.to_string(),
        available: true,
        width: width.max(640),
        height: height.max(480),
        fullscreen,
        text_language: text_lang,
        audio_language: audio_lang,
        note,
    })
}

fn save_game_display_lang_sync(s: GameDisplayLangSettings) -> Result<(), String> {
    let reg_path = match s.game.as_str() {
        "GenshinImpact" => r"HKCU:\Software\miHoYo\Genshin Impact",
        "StarRail" => r"HKCU:\Software\Cognosphere\Star Rail",
        "ZenlessZoneZero" => r"HKCU:\Software\miHoYo\ZenlessZoneZero",
        _ => return Err(format!("Unsupported game: {}", s.game)),
    };

    let w = s.width.clamp(640, 7680);
    let h = s.height.clamp(480, 4320);
    let fs_mode = if s.fullscreen { 1 } else { 3 };
    let is_fs = if s.fullscreen { 1 } else { 0 };

    let extra_script = match s.game.as_str() {
        "GenshinImpact" => {
            let tl = genshin_text_to_int(&s.text_language);
            let al = genshin_audio_to_int(&s.audio_language);
            format!(
                r#"
Set-ItemProperty -LiteralPath $path -Name 'Screenmanager Is Fullscreen mode_h3981298716' -Value {is_fs} -Type DWord -ErrorAction Stop
$genBin = (Get-Item -LiteralPath $path).GetValue('GENERAL_DATA_h2389025596')
if ($genBin -is [byte[]]) {{
    $genStr = [Text.Encoding]::UTF8.GetString($genBin).Trim([char]0)
    $obj = $genStr | ConvertFrom-Json
    $obj.deviceLanguageType = {tl}
    $obj.deviceVoiceLanguageType = {al}
    $nextJson = ($obj | ConvertTo-Json -Compress -Depth 20) + "`0"
    Set-ItemProperty -LiteralPath $path -Name 'GENERAL_DATA_h2389025596' -Value ([Text.Encoding]::UTF8.GetBytes($nextJson)) -Type Binary -ErrorAction Stop
}}
"#
            )
        }
        "StarRail" => {
            let clean_text = s.text_language.replace('\'', "");
            let clean_audio = s.audio_language.replace('\'', "");
            let fs_bool = if s.fullscreen { "true" } else { "false" };
            format!(
                r#"
Set-ItemProperty -LiteralPath $path -Name 'Screenmanager Resolution Use Native_h1405027254' -Value 0 -Type DWord -ErrorAction SilentlyContinue
$resJson = '{{"width":{w},"height":{h},"isFullScreen":{fs_bool}}}' + "`0"
Set-ItemProperty -LiteralPath $path -Name 'GraphicsSettings_PCResolution_h431323223' -Value ([Text.Encoding]::UTF8.GetBytes($resJson)) -Type Binary -ErrorAction Stop
Set-ItemProperty -LiteralPath $path -Name 'LanguageSettings_LocalTextLanguage_h2764291023' -Value ([Text.Encoding]::UTF8.GetBytes("{clean_text}`0")) -Type Binary -ErrorAction Stop
Set-ItemProperty -LiteralPath $path -Name 'LanguageSettings_LocalAudioLanguage_h882585060' -Value ([Text.Encoding]::UTF8.GetBytes("{clean_audio}`0")) -Type Binary -ErrorAction Stop
"#
            )
        }
        "ZenlessZoneZero" => {
            r#"
Set-ItemProperty -LiteralPath $path -Name 'Screenmanager Resolution Use Native_h1405027254' -Value 0 -Type DWord -ErrorAction SilentlyContinue
"#
            .to_string()
        }
        _ => String::new(),
    };

    let ps = format!(
        r#"
$ErrorActionPreference = 'Stop'
$path = '{reg_path}'
if (-not (Test-Path -LiteralPath $path)) {{
    throw 'Game registry key not found. Launch the game at least once first.'
}}
Set-ItemProperty -LiteralPath $path -Name 'Screenmanager Resolution Width_h182942802' -Value {w} -Type DWord -ErrorAction Stop
Set-ItemProperty -LiteralPath $path -Name 'Screenmanager Resolution Height_h2627697771' -Value {h} -Type DWord -ErrorAction Stop
Set-ItemProperty -LiteralPath $path -Name 'Screenmanager Fullscreen mode_h3630240806' -Value {fs_mode} -Type DWord -ErrorAction Stop
{extra_script}
"#
    );

    let out = hidden_cmd("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &ps])
        .output()
        .map_err(|e| format!("Failed to save game registry settings: {e}"))?;

    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if err.is_empty() {
            "Failed to update Windows Registry.".to_string()
        } else {
            err.lines().next().unwrap_or(&err).to_string()
        });
    }

    Ok(())
}

#[tauri::command]
pub async fn get_game_display_lang(game: String) -> Result<GameDisplayLangSettings, String> {
    tauri::async_runtime::spawn_blocking(move || get_game_display_lang_sync(&game))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn save_game_display_lang(settings: GameDisplayLangSettings) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || save_game_display_lang_sync(settings))
        .await
        .map_err(|e| format!("Task failed: {e}"))?
}
