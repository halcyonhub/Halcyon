//! Steam & platform-assisted titles: Morimens (Steam), Arknights (Yostar PC launcher),
//! NIKKE (Level Infinite launcher), Fate/Grand Order (Android emulator), plus the GRYPHLINK
//! launcher hand-off for Arknights: Endfield repairs.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use super::{game_display_name, GameUpdateInfo};

pub const MORIMENS_APPID: &str = "3052450";

/* ===========================
   STEAM ACF / VDF
=========================== */

/// Tokenize Valve KeyValues text (`"key" "value"`, `{`, `}`), ignoring `//` comments.
fn vdf_tokens(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut chars = text.chars().peekable();
    while let Some(&c) = chars.peek() {
        match c {
            '"' => {
                chars.next();
                let mut s = String::new();
                while let Some(ch) = chars.next() {
                    match ch {
                        '\\' => {
                            if let Some(esc) = chars.next() {
                                s.push(match esc {
                                    'n' => '\n',
                                    't' => '\t',
                                    other => other,
                                });
                            }
                        }
                        '"' => break,
                        other => s.push(other),
                    }
                }
                out.push(s);
            }
            '{' | '}' => {
                chars.next();
                out.push(c.to_string());
            }
            '/' => {
                // line comment
                while let Some(ch) = chars.next() {
                    if ch == '\n' {
                        break;
                    }
                }
            }
            _ => {
                chars.next();
            }
        }
    }
    out
}

/// Flatten KeyValues into `path/to/key → value` (lowercase paths, root block name dropped).
pub fn parse_vdf_flat(text: &str) -> HashMap<String, String> {
    let tokens = vdf_tokens(text);
    let mut out = HashMap::new();
    let mut stack: Vec<String> = Vec::new();
    let mut i = 0;
    while i < tokens.len() {
        let t = &tokens[i];
        if t == "}" {
            stack.pop();
            i += 1;
            continue;
        }
        if i + 1 < tokens.len() && tokens[i + 1] == "{" {
            stack.push(t.to_ascii_lowercase());
            i += 2;
            continue;
        }
        if i + 1 < tokens.len() && tokens[i + 1] != "}" {
            let path: Vec<&str> = stack.iter().skip(1).map(String::as_str).chain([t.as_str()]).collect();
            out.insert(path.join("/").to_ascii_lowercase(), tokens[i + 1].clone());
            i += 2;
            continue;
        }
        i += 1;
    }
    out
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct SteamAppState {
    pub appid: String,
    pub buildid: String,
    pub target_buildid: String,
    pub state_flags: u64,
    pub bytes_to_download: u64,
    pub bytes_downloaded: u64,
    pub installdir: String,
}

impl SteamAppState {
    /// `StateFlags` bit 2 = UpdateRequired; a differing non-zero `TargetBuildID` also means a
    /// pending update.
    pub fn update_required(&self) -> bool {
        (self.state_flags & 2) != 0
            || (!self.target_buildid.is_empty()
                && self.target_buildid != "0"
                && self.target_buildid != self.buildid)
    }

    pub fn remaining_bytes(&self) -> u64 {
        self.bytes_to_download.saturating_sub(self.bytes_downloaded)
    }
}

pub fn parse_acf(text: &str) -> SteamAppState {
    let kv = parse_vdf_flat(text);
    let num = |k: &str| kv.get(k).and_then(|v| v.trim().parse::<u64>().ok()).unwrap_or(0);
    SteamAppState {
        appid: kv.get("appid").cloned().unwrap_or_default(),
        buildid: kv.get("buildid").cloned().unwrap_or_default(),
        target_buildid: kv.get("targetbuildid").cloned().unwrap_or_default(),
        state_flags: num("stateflags"),
        bytes_to_download: num("bytestodownload"),
        bytes_downloaded: num("bytesdownloaded"),
        installdir: kv.get("installdir").cloned().unwrap_or_default(),
    }
}

/// Library roots from `libraryfolders.vdf` (`libraryfolders/<n>/path`).
pub fn parse_library_folders(text: &str) -> Vec<PathBuf> {
    let kv = parse_vdf_flat(text);
    let mut v: Vec<PathBuf> = kv
        .iter()
        .filter(|(k, _)| k.ends_with("/path") || k.chars().all(|c| c.is_ascii_digit()))
        .map(|(_, p)| PathBuf::from(p.replace("\\\\", "\\")))
        .collect();
    v.sort();
    v.dedup();
    v
}

/// Locate `appmanifest_<appid>.acf`: first from the game exe (`…/steamapps/common/<dir>/…`),
/// then from Steam's library folders.
pub fn find_app_manifest(appid: &str, exe: Option<&Path>) -> Option<PathBuf> {
    let steam_roots = [
        PathBuf::from(r"C:\Program Files (x86)\Steam"),
        PathBuf::from(r"C:\Program Files\Steam"),
    ];
    find_app_manifest_in(appid, exe, &steam_roots)
}

fn find_app_manifest_in(appid: &str, exe: Option<&Path>, steam_roots: &[PathBuf]) -> Option<PathBuf> {
    let file = format!("appmanifest_{appid}.acf");
    // Joined as a single validated leaf, so an `appid` carrying separators or `..` can never
    // resolve outside the `steamapps` folder being searched.
    let manifest_in = |steamapps: &Path| -> Option<PathBuf> {
        let cand = super::safe_join_leaf(steamapps, &file).ok()?.into_path_buf();
        cand.exists().then_some(cand)
    };
    if let Some(exe) = exe {
        let mut cur = exe.parent();
        while let Some(dir) = cur {
            if dir.file_name().map(|n| n.eq_ignore_ascii_case("steamapps")).unwrap_or(false) {
                if let Some(cand) = manifest_in(dir) {
                    return Some(cand);
                }
            }
            cur = dir.parent();
        }
    }
    for root in steam_roots {
        let steamapps = root.join("steamapps");
        if let Some(cand) = manifest_in(&steamapps) {
            return Some(cand);
        }
        if let Ok(text) = fs::read_to_string(steamapps.join("libraryfolders.vdf")) {
            for lib in parse_library_folders(&text) {
                if let Some(cand) = manifest_in(&lib.join("steamapps")) {
                    return Some(cand);
                }
            }
        }
    }
    None
}

/* ===========================
   LAUNCHER DISCOVERY
=========================== */

/// Yostar PC layout: `<root>\Arknights_EN\Arknights.exe` + `<root>\Arknights_EN_Gamelauncher\Arknights_EN_Gamelauncher.exe`.
pub fn find_yostar_launcher(exe: Option<&Path>) -> Option<PathBuf> {
    let game_dir = exe?.parent()?;
    let name = game_dir.file_name()?.to_string_lossy().to_string();
    let parent = game_dir.parent()?;
    let exact = parent
        .join(format!("{name}_Gamelauncher"))
        .join(format!("{name}_Gamelauncher.exe"));
    if exact.exists() {
        return Some(exact);
    }
    let rd = fs::read_dir(parent).ok()?;
    for entry in rd.flatten() {
        let dir = entry.path();
        let dname = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if dir.is_dir() && dname.ends_with("_gamelauncher") {
            let cand = dir.join(format!("{}.exe", entry.file_name().to_string_lossy()));
            if cand.exists() {
                return Some(cand);
            }
        }
    }
    None
}

/// Yostar launcher metadata (`game-launcher-config.json` / `manifest.json` → `version`).
pub fn yostar_version(exe: Option<&Path>) -> Option<String> {
    let dir = exe?.parent()?;
    for f in ["game-launcher-config.json", "manifest.json"] {
        if let Ok(raw) = fs::read(dir.join(f)) {
            if let Ok(v) = serde_json::from_slice::<serde_json::Value>(&raw) {
                if let Some(s) = v.get("version").and_then(|x| x.as_str()) {
                    return Some(s.to_string());
                }
            }
        }
    }
    None
}

/// GRYPHLINK / Hypergryph launcher: `<root>\Launcher.exe` above `<root>\games\<Game>\…`.
pub fn find_gryphlink_launcher(exe: Option<&Path>) -> Option<PathBuf> {
    let mut cur = exe?.parent();
    for _ in 0..4 {
        let dir = cur?;
        let cand = dir.join("Launcher.exe");
        if cand.exists() && !dir.join("Endfield.exe").exists() {
            return Some(cand);
        }
        cur = dir.parent();
    }
    None
}

fn spawn_exe(exe: &Path) -> Result<(), String> {
    let mut cmd = Command::new(exe);
    if let Some(dir) = exe.parent() {
        cmd.current_dir(dir);
    }
    match cmd.spawn() {
        Ok(_) => Ok(()),
        Err(e) if e.raw_os_error() == Some(740) => {
            // Launcher requires elevation: defer to the shell, which shows the UAC prompt.
            crate::open_path_or_url(&exe.to_string_lossy())
        }
        Err(e) => Err(format!("Failed to start {}: {e}", exe.display())),
    }
}

/* ===========================
   CHECK + OPEN
=========================== */

pub fn check(game_id: &str, exe: Option<&Path>) -> GameUpdateInfo {
    let mut info = GameUpdateInfo {
        game_id: game_id.to_string(),
        region: "global".to_string(),
        install_dir: exe
            .and_then(|e| e.parent())
            .filter(|p| p.is_dir())
            .map(|p| p.to_string_lossy().to_string()),
        ..Default::default()
    };
    match game_id {
        "Morimens" => {
            info.provider = "steam".to_string();
            match find_app_manifest(MORIMENS_APPID, exe).and_then(|p| fs::read_to_string(p).ok()) {
                Some(text) => {
                    let st = parse_acf(&text);
                    info.installed_version = Some(st.buildid.clone()).filter(|s| !s.is_empty());
                    info.latest_version = if st.update_required() && st.target_buildid != "0" && !st.target_buildid.is_empty() {
                        Some(st.target_buildid.clone())
                    } else {
                        info.installed_version.clone()
                    };
                    info.update_available = st.update_required();
                    if info.update_available {
                        info.download_bytes = st.remaining_bytes();
                    }
                    info.status_note = Some(if info.update_available {
                        "Steam has a pending update — Update opens Steam, Verify runs steam://validate".to_string()
                    } else {
                        "Managed by Steam (build id shown); Verify runs steam://validate".to_string()
                    });
                }
                None => {
                    info.status_note = Some("Steam app manifest for Morimens not found".to_string());
                }
            }
        }
        "Arknights" => {
            info.provider = "launcher".to_string();
            info.installed_version = yostar_version(exe);
            info.launcher_available = find_yostar_launcher(exe).is_some();
            info.status_note = Some(if info.launcher_available {
                "Updated by the Yostar launcher — use Open launcher".to_string()
            } else {
                "Yostar launcher not found next to the game folder".to_string()
            });
        }
        "Nikke" => {
            info.provider = "launcher".to_string();
            info.launcher_available = exe.and_then(crate::runner::resolve_nikke_launcher_exe).is_some();
            info.status_note = Some(if info.launcher_available {
                "Updated by the NIKKE (Level Infinite) launcher — use Open launcher".to_string()
            } else {
                "NIKKE launcher not found".to_string()
            });
        }
        "FateGrandOrder" => {
            info.provider = "emulator".to_string();
            let ready = exe.map(|p| p.exists()).unwrap_or(false);
            info.status_note = Some(if ready {
                "Runs inside an Android emulator — update Fate/Grand Order from the emulator's Play Store".to_string()
            } else {
                "Emulator not configured — set the emulator path in Settings → Paths".to_string()
            });
        }
        "SilverPalace" => {
            return silver_palace_update_info(crate::silver_palace_install::resolve_install(exe));
        }
        _ => {
            info.provider = "launcher".to_string();
        }
    }
    info
}

fn silver_palace_update_info(install: crate::silver_palace_install::SilverPalaceInstall) -> GameUpdateInfo {
    let root = install.game_root.as_deref().filter(|p| p.is_dir());
    let launcher_available = install.launcher_exe.is_some();
    GameUpdateInfo {
        game_id: "SilverPalace".to_string(),
        provider: "launcher".to_string(),
        region: "global".to_string(),
        install_dir: root.map(|p| p.to_string_lossy().to_string()),
        installed_version: root.and_then(|p| crate::silver_palace_install::read_game_meta(p).version),
        launcher_available,
        status_note: Some(if launcher_available {
            "Game updates are managed by the Silver Palace launcher.".to_string()
        } else {
            "Silver Palace launcher not found. Set Launcher.exe in Settings → Games & Paths.".to_string()
        }),
        ..Default::default()
    }
}

pub fn open_platform_updater(game_id: &str, action: &str, exe: Option<&Path>) -> Result<String, String> {
    let action = action.trim().to_ascii_lowercase();
    let name = game_display_name(game_id);
    match game_id {
        "Morimens" => {
            let (url, label) = if action == "verify" || action == "repair" {
                (format!("steam://validate/{MORIMENS_APPID}"), "Opened Steam file validation for Morimens")
            } else {
                (format!("steam://rungameid/{MORIMENS_APPID}"), "Opened Morimens in Steam (Steam applies pending updates)")
            };
            crate::open_path_or_url(&url)?;
            Ok(label.to_string())
        }
        "Arknights" => {
            let launcher = find_yostar_launcher(exe).ok_or("Yostar Arknights launcher not found")?;
            spawn_exe(&launcher)?;
            Ok(format!("Opened the {name} launcher"))
        }
        "Nikke" => {
            let launcher = exe
                .and_then(crate::runner::resolve_nikke_launcher_exe)
                .ok_or("NIKKE launcher not found")?;
            spawn_exe(&launcher)?;
            Ok(format!("Opened the {name} launcher"))
        }
        "Endfield" => {
            let launcher = find_gryphlink_launcher(exe).ok_or("GRYPHLINK launcher (Launcher.exe) not found")?;
            spawn_exe(&launcher)?;
            Ok("Opened the GRYPHLINK launcher".to_string())
        }
        "SilverPalace" => crate::silver_palace_install::open_silver_palace_launcher(exe),
        "FateGrandOrder" => Err(
            "Fate/Grand Order updates through the emulator's Play Store — launch the emulator from Halcyon".to_string(),
        ),
        "GenshinImpact" | "StarRail" | "ZenlessZoneZero" | "WutheringWaves" => Err(format!(
            "{name} is updated natively by Halcyon — use Update / Verify & Repair"
        )),
        _ => Err(format!("Unsupported game: {game_id}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn silver_palace_updater_requires_a_validated_launcher_independently_of_client() {
        use crate::silver_palace_install::{resolve_install_with, BOOTSTRAPPER_EXE, LAUNCHER_EXE, LAUNCHER_GLOBAL_EXE};
        let root = std::env::temp_dir().join(format!("halcyon_sp_updater_{}", std::process::id()));
        let client = root.join("Silver Palace").join(BOOTSTRAPPER_EXE);
        let launcher = root.join(LAUNCHER_EXE);
        fs::create_dir_all(client.parent().unwrap()).unwrap();
        fs::write(&client, b"").unwrap();
        fs::write(&launcher, b"").unwrap();
        let check = |exe: &Path| silver_palace_update_info(resolve_install_with(Some(exe), None, &[]));
        let client_only = check(&client);
        assert!(client_only.install_dir.is_some());
        assert!(!client_only.launcher_available);
        fs::write(root.join(LAUNCHER_GLOBAL_EXE), b"").unwrap();
        assert!(check(&client).launcher_available);
        fs::remove_file(&client).unwrap();
        let launcher_only = check(&launcher);
        assert!(launcher_only.install_dir.is_none());
        assert!(launcher_only.launcher_available);
        fs::remove_file(&launcher).unwrap();
        assert!(!check(&launcher).launcher_available);
        let _ = fs::remove_dir_all(root);
    }

    const ACF: &str = r#""AppState"
{
	"appid"		"3052450"
	"Universe"		"1"
	"LauncherPath"		"C:\\Program Files (x86)\\Steam\\steam.exe"
	"name"		"Morimens"
	"StateFlags"		"4"
	"installdir"		"Morimens"
	"buildid"		"26156818"
	"BytesToDownload"		"12417856544"
	"BytesDownloaded"		"12417856544"
	"TargetBuildID"		"26156818"
	"InstalledDepots"
	{
		"3052451"
		{
			"manifest"		"7076929542022744208"
			"size"		"16865403319"
		}
	}
	"UserConfig"
	{
		"language"		"english"
	}
}"#;

    #[test]
    fn parses_steam_acf_up_to_date() {
        let st = parse_acf(ACF);
        assert_eq!(st.appid, "3052450");
        assert_eq!(st.buildid, "26156818");
        assert_eq!(st.state_flags, 4);
        assert_eq!(st.installdir, "Morimens");
        assert!(!st.update_required());
        assert_eq!(st.remaining_bytes(), 0);
        let kv = parse_vdf_flat(ACF);
        assert_eq!(kv.get("installeddepots/3052451/manifest").map(String::as_str), Some("7076929542022744208"));
        assert_eq!(kv.get("launcherpath").map(String::as_str), Some(r"C:\Program Files (x86)\Steam\steam.exe"));
    }

    #[test]
    fn detects_pending_steam_update() {
        let pending = ACF
            .replace("\"StateFlags\"\t\t\"4\"", "\"StateFlags\"\t\t\"6\"")
            .replace("\"TargetBuildID\"\t\t\"26156818\"", "\"TargetBuildID\"\t\t\"26200000\"")
            .replace("\"BytesDownloaded\"\t\t\"12417856544\"", "\"BytesDownloaded\"\t\t\"417856544\"");
        let st = parse_acf(&pending);
        assert!(st.update_required());
        assert_eq!(st.target_buildid, "26200000");
        assert_eq!(st.remaining_bytes(), 12_000_000_000);
    }

    #[test]
    fn parses_library_folders() {
        let text = r#""libraryfolders"
{
	"0"
	{
		"path"		"C:\\Program Files (x86)\\Steam"
		"apps" { "228980" "1" }
	}
	"1"
	{
		"path"		"D:\\SteamLibrary"
	}
}"#;
        let libs = parse_library_folders(text);
        assert!(libs.contains(&PathBuf::from(r"C:\Program Files (x86)\Steam")));
        assert!(libs.contains(&PathBuf::from(r"D:\SteamLibrary")));
    }

    #[test]
    fn finds_acf_from_game_exe_and_yostar_layout() {
        let dir = std::env::temp_dir().join(format!("halcyon_platform_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let game = dir.join("steamapps/common/Morimens");
        fs::create_dir_all(&game).unwrap();
        fs::write(dir.join("steamapps/appmanifest_3052450.acf"), ACF).unwrap();
        let found = find_app_manifest(MORIMENS_APPID, Some(&game.join("Morimens.exe"))).unwrap();
        assert!(found.ends_with("appmanifest_3052450.acf"));

        let ak = dir.join("YostarGames/Arknights_EN");
        let launcher_dir = dir.join("YostarGames/Arknights_EN_Gamelauncher");
        fs::create_dir_all(&ak).unwrap();
        fs::create_dir_all(&launcher_dir).unwrap();
        fs::write(launcher_dir.join("Arknights_EN_Gamelauncher.exe"), b"").unwrap();
        fs::write(ak.join("game-launcher-config.json"), r#"{"tag":"Arknights_EN","version":"042.0.0"}"#).unwrap();
        let exe = ak.join("Arknights.exe");
        assert_eq!(find_yostar_launcher(Some(&exe)), Some(launcher_dir.join("Arknights_EN_Gamelauncher.exe")));
        assert_eq!(yostar_version(Some(&exe)).as_deref(), Some("042.0.0"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn app_manifest_lookup_cannot_escape_steamapps() {
        let dir = std::env::temp_dir().join(format!("halcyon_steam_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let root = dir.join("Steam");
        let steamapps = root.join("steamapps");
        let game_dir = steamapps.join("common").join("Morimens");
        fs::create_dir_all(&game_dir).unwrap();
        fs::write(steamapps.join("appmanifest_3052450.acf"), "\"AppState\" {}").unwrap();
        // A file that `steamapps\appmanifest_x\..\..\evil.acf` resolves to lexically.
        fs::write(root.join("evil.acf"), "planted").unwrap();
        let exe = game_dir.join("Morimens.exe");

        assert_eq!(
            find_app_manifest_in("3052450", Some(&exe), &[root.clone()]),
            Some(steamapps.join("appmanifest_3052450.acf"))
        );
        for hostile in [r"x\..\..\evil", "x/../../evil", r"..\..\evil"] {
            assert_eq!(
                find_app_manifest_in(hostile, Some(&exe), &[root.clone()]),
                None,
                "appid {hostile:?} must not resolve outside steamapps"
            );
        }
        let _ = fs::remove_dir_all(&dir);
    }
}
