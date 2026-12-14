//! Canonical game metadata shared across `game_registry`, `game_tracker`, `runner`,
//! and `discord_webhook`.
//!
//! Keep `Endfield` ordered before `Arknights` in [`GAMES`] so loose substring matching on
//! `"Arknights: Endfield"` resolves to `"endfield"` rather than `"arknights"`.

#[derive(Debug, Clone, Copy)]
pub struct GameMeta {
    /// Canonical Halcyon GameId (e.g. `"GenshinImpact"`).
    pub id: &'static str,
    /// Lowercase canonical key used for mute lists and loose matching (e.g. `"genshinimpact"`).
    pub key: &'static str,
    /// Full display name (e.g. `"Honkai: Star Rail"`).
    pub display_name: &'static str,
    /// Short label for Discord embeds & digests (e.g. `"Star Rail"`).
    pub short_name: &'static str,
    /// Discord embed accent color (RGB hex).
    pub embed_color: u32,
    /// Lowercase substring aliases matched by [`resolve_loose`] / [`canonical_key`].
    pub aliases: &'static [&'static str],
    /// Default lowercase game process executable names tracked by `game_tracker`.
    pub process_exes: &'static [&'static str],
    /// HKCU Windows Registry subkey for graphics/display/language settings, if supported.
    pub registry_subkey: Option<&'static str>,
    /// Bot display name if this game has an automation bot (`None` for launch-only games).
    pub bot_name: Option<&'static str>,
    /// GitHub `owner/repo` for bot updates, if automated by a bot.
    pub bot_repo: Option<&'static str>,
    /// Lowercase bot window executable names hidden while automated runs execute.
    pub bot_exes: &'static [&'static str],
    /// Default fallback game executable path used during environment scan.
    pub default_game_exe: &'static str,
}

/// Default Discord embed accent color for unrecognized game names (warm cream).
pub const DEFAULT_EMBED_COLOR: u32 = 0xD7D0C5;

/// All supported Halcyon games in canonical display/scan order.
pub const GAMES: &[GameMeta] = &[
    GameMeta {
        id: "GenshinImpact",
        key: "genshinimpact",
        display_name: "Genshin Impact",
        short_name: "Genshin",
        embed_color: 0xD6B46A, // Warm gold
        aliases: &["genshin"],
        process_exes: &["genshinimpact.exe", "yuanshen.exe"],
        registry_subkey: Some(r"Software\miHoYo\Genshin Impact"),
        bot_name: Some("BetterGI"),
        bot_repo: Some("babalae/better-genshin-impact"),
        bot_exes: &["bettergi.exe"],
        default_game_exe: r"D:\Collapse\GIGlb\Genshin Impact game\GenshinImpact.exe",
    },
    GameMeta {
        id: "StarRail",
        key: "starrail",
        display_name: "Honkai: Star Rail",
        short_name: "Star Rail",
        embed_color: 0xA696D6, // Soft lavender
        aliases: &["star rail", "starrail", "hsr"],
        process_exes: &["starrail.exe"],
        registry_subkey: Some(r"Software\Cognosphere\Star Rail"),
        bot_name: Some("March7thAssistant"),
        bot_repo: Some("moesnow/March7thAssistant"),
        bot_exes: &[
            "m7a.exe",
            "march7th assistant.exe",
            "march7th launcher.exe",
        ],
        default_game_exe: r"D:\Collapse\SRGlb\Games\StarRail.exe",
    },
    GameMeta {
        id: "ZenlessZoneZero",
        key: "zenlesszonezero",
        display_name: "Zenless Zone Zero",
        short_name: "ZZZ",
        embed_color: 0xE08E52, // Warm tangerine orange
        aliases: &["zenless", "zzz"],
        process_exes: &["zenlesszonezero.exe"],
        registry_subkey: Some(r"Software\miHoYo\ZenlessZoneZero"),
        bot_name: Some("OneDragon"),
        bot_repo: Some("OneDragon-Anything/ZenlessZoneZero-OneDragon"),
        bot_exes: &["onedragon-runtimelauncher.exe", "onedragon-launcher.exe"],
        default_game_exe: r"D:\Collapse\ZZZGlb\ZenlessZoneZero Game\ZenlessZoneZero.exe",
    },
    GameMeta {
        id: "Endfield",
        key: "endfield",
        display_name: "Arknights: Endfield",
        short_name: "Endfield",
        embed_color: 0xCFC96C, // Warm ochre
        aliases: &["endfield"],
        process_exes: &["endfield.exe"],
        registry_subkey: Some(r"Software\Gryphline\Endfield"),
        bot_name: Some("MaaEnd"),
        bot_repo: Some("MaaEnd/MaaEnd"),
        bot_exes: &["maaend.exe"],
        default_game_exe: r"D:\GRYPHLINK\games\EndField Game\Endfield.exe",
    },
    GameMeta {
        id: "Arknights",
        key: "arknights",
        display_name: "Arknights",
        short_name: "Arknights",
        embed_color: 0x62A8DC, // Cerulean blue
        aliases: &["arknights"],
        process_exes: &["arknights.exe"],
        registry_subkey: Some(r"Software\Yostar\Arknights_EN"),
        bot_name: Some("MAA"),
        bot_repo: Some("MaaAssistantArknights/MaaAssistantArknights"),
        bot_exes: &["maa.exe"],
        default_game_exe: r"D:\YostarGames\Arknights_EN\Arknights.exe",
    },
    GameMeta {
        id: "Nikke",
        key: "nikke",
        display_name: "Goddess of Victory: NIKKE",
        short_name: "NIKKE",
        embed_color: 0xE07589, // Crimson rose pink
        aliases: &["nikke"],
        process_exes: &["nikke.exe"],
        registry_subkey: Some(r"Software\com_proximabeta\NIKKE"),
        bot_name: Some("NIKKEAutoScript"),
        bot_repo: Some("megumiss/NIKKEAutoScript"),
        bot_exes: &["nkas.exe"],
        default_game_exe: r"D:\NIKKE\NIKKE\game\nikke.exe",
    },
    GameMeta {
        id: "Morimens",
        key: "morimens",
        display_name: "Morimens",
        short_name: "Morimens",
        embed_color: 0x8FB5B0, // Mist teal
        aliases: &["morimens"],
        process_exes: &["morimens.exe"],
        registry_subkey: Some(r"Software\Morimens\忘卻前夜 Morimens"),
        bot_name: None,
        bot_repo: None,
        bot_exes: &[],
        default_game_exe: r"D:\SteamLibrary\steamapps\common\Morimens\Morimens.exe",
    },
    GameMeta {
        id: "WutheringWaves",
        key: "wutheringwaves",
        display_name: "Wuthering Waves",
        short_name: "WuWa",
        embed_color: 0x6DB8AE, // Tidal jade teal
        aliases: &["wuthering", "wuwa"],
        process_exes: &["client-win64-shipping.exe"],
        registry_subkey: None,
        bot_name: None,
        bot_repo: None,
        bot_exes: &["ok-ww.exe"],
        default_game_exe: r"C:\Wuthering Waves\Wuthering Waves Game\Wuthering Waves.exe",
    },
    GameMeta {
        id: "SilverPalace",
        key: "silverpalace",
        display_name: "Silver Palace",
        short_name: "Silver Palace",
        embed_color: 0xA5B9D6, // Silver mist blue
        aliases: &["silverpalace", "silver palace", "silver_palace", "silver-palace"],
        process_exes: &["silverpalaceclient-win64-shipping.exe", "silverpalaceclient.exe"],
        registry_subkey: None,
        bot_name: None,
        bot_repo: None,
        bot_exes: &[],
        default_game_exe: "",
    },
    GameMeta {
        id: "FateGrandOrder",
        key: "fategrandorder",
        display_name: "Fate/Grand Order",
        short_name: "FGO",
        embed_color: 0x86A0D4, // Chaldea sapphire blue
        aliases: &["fate", "fgo", "grand order"],
        process_exes: &[],
        registry_subkey: None,
        bot_name: Some("MaaFgo"),
        bot_repo: Some("xlxyvergil/MaaFgo"),
        bot_exes: &["maafgo.exe", "mxu.exe"],
        default_game_exe: "",
    },
];

/// Union of all bot window executable names used when hiding windows for multi-game (`"All"`) runs.
pub const ALL_BOT_EXES: &[&str] = &[
    "bettergi.exe",
    "m7a.exe",
    "march7th assistant.exe",
    "march7th launcher.exe",
    "onedragon-runtimelauncher.exe",
    "onedragon-launcher.exe",
    "maa.exe",
    "maaend.exe",
    "nkas.exe",
    "maafgo.exe",
    "mxu.exe",
    "ok-ww.exe",
];

/// Union of all automated game executable names used for foreground focus handoff when a
/// foreground bot window is hidden during multi-game (`"All"`) runs.
pub const ALL_GAME_EXES: &[&str] = &[
    "genshinimpact.exe",
    "yuanshen.exe",
    "starrail.exe",
    "zenlesszonezero.exe",
    "endfield.exe",
    "arknights.exe",
    "nikke.exe",
    "morimens.exe",
    "client-win64-shipping.exe",
    "wuthering waves.exe",
    "silverpalaceclient-win64-shipping.exe",
    "silverpalaceclient.exe",
];

/// Exact lookup by canonical Halcyon GameId (e.g. `"GenshinImpact"`).
pub fn by_id(id: &str) -> Option<&'static GameMeta> {
    GAMES.iter().find(|g| g.id == id)
}

/// Loose case-insensitive lookup by GameId, display name, or known alias substring.
pub fn resolve_loose(raw: &str) -> Option<&'static GameMeta> {
    let lower = raw.trim().to_lowercase();
    if lower.is_empty() {
        return None;
    }
    GAMES
        .iter()
        .find(|g| g.aliases.iter().any(|alias| lower.contains(alias)))
}

/// Lowercase canonical key (`"genshinimpact"`, `"starrail"`, ...) or `""` if unrecognized.
pub fn canonical_key(raw: &str) -> &'static str {
    resolve_loose(raw).map(|g| g.key).unwrap_or("")
}

/// Display name for a canonical GameId, falling back to `game` itself if unknown.
pub fn display_name(game: &str) -> &str {
    by_id(game).map(|g| g.display_name).unwrap_or(game)
}

/// Compact short name for a game ID or display string, falling back to `raw` if unknown.
pub fn short_name(raw: &str) -> String {
    resolve_loose(raw)
        .map(|g| g.short_name.to_string())
        .unwrap_or_else(|| raw.to_string())
}

/// Discord embed accent color for a game ID or display string.
pub fn embed_color(name_or_id: &str) -> u32 {
    resolve_loose(name_or_id)
        .map(|g| g.embed_color)
        .unwrap_or(DEFAULT_EMBED_COLOR)
}

/// Bot display name for a canonical GameId (`"BetterGI"`, ...), or `"Bot"` if none.
pub fn bot_display_name(game: &str) -> &'static str {
    by_id(game).and_then(|g| g.bot_name).unwrap_or("Bot")
}

/// Bot process executable names to hide during automated runs for `game`, falling back to
/// [`ALL_BOT_EXES`] for `"All"` or games without a dedicated bot exe list.
pub fn bot_exes_for_game(game: &str) -> &'static [&'static str] {
    by_id(game)
        .map(|g| g.bot_exes)
        .filter(|exes| !exes.is_empty())
        .unwrap_or(ALL_BOT_EXES)
}

/// Game process executable names eligible to receive foreground focus handoff if a foreground
/// bot window is hidden during automated runs for `game`.
pub fn process_exes_for_game(game: &str) -> &'static [&'static str] {
    by_id(game)
        .map(|g| g.process_exes)
        .filter(|exes| !exes.is_empty())
        .unwrap_or(ALL_GAME_EXES)
}

/// Emulator executable names that host Fate/Grand Order (matches `setup_manager.rs`'s
/// `$GameExeNamesByGame['FateGrandOrder']`). Used only for foreground focus handoff,
/// NOT for game playtime tracking (`GameMeta::process_exes` stays empty for FGO so
/// opening an emulator for another app never falsely counts as FGO playtime).
pub const FGO_EMULATOR_EXES: &[&str] = &[
    "MuMuPlayer.exe",
    "MuMuNxMain.exe",
    "dnplayer.exe",
    "HD-Player.exe",
    "MEmu.exe",
];

/// Executable names eligible to receive foreground focus handoff when a foreground bot
/// window is hidden during automated runs for `game`.
///
/// For `"FateGrandOrder"`, returns [`FGO_EMULATOR_EXES`] so MaaFgo hands focus back to
/// the Android emulator hosting FGO without polluting FGO's playtime tracker; all other
/// games delegate to [`process_exes_for_game`].
pub fn focus_handoff_exes_for_game(game: &str) -> &'static [&'static str] {
    if game == "FateGrandOrder" {
        FGO_EMULATOR_EXES
    } else {
        process_exes_for_game(game)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn games_table_has_unique_ids_and_keys() {
        assert_eq!(GAMES.len(), 10);
        let ids: HashSet<_> = GAMES.iter().map(|g| g.id).collect();
        let keys: HashSet<_> = GAMES.iter().map(|g| g.key).collect();
        assert_eq!(ids.len(), GAMES.len());
        assert_eq!(keys.len(), GAMES.len());
    }

    #[test]
    fn canonical_key_resolves_aliases_and_endfield_before_arknights() {
        assert_eq!(canonical_key("GenshinImpact"), "genshinimpact");
        assert_eq!(canonical_key("Genshin Impact"), "genshinimpact");
        assert_eq!(canonical_key("HSR"), "starrail");
        assert_eq!(canonical_key("Honkai: Star Rail"), "starrail");
        assert_eq!(canonical_key("ZZZ"), "zenlesszonezero");
        assert_eq!(canonical_key("Arknights: Endfield"), "endfield");
        assert_eq!(canonical_key("Arknights"), "arknights");
        assert_eq!(canonical_key("Goddess of Victory: NIKKE"), "nikke");
        assert_eq!(canonical_key("Morimens"), "morimens");
        assert_eq!(canonical_key("WuWa"), "wutheringwaves");
        assert_eq!(canonical_key("Fate/Grand Order"), "fategrandorder");
        assert_eq!(canonical_key("FGO"), "fategrandorder");
        assert_eq!(canonical_key("SilverPalace"), "silverpalace");
        assert_eq!(canonical_key("Silver Palace"), "silverpalace");
        assert_eq!(canonical_key("silver_palace"), "silverpalace");
        assert_eq!(canonical_key("silver-palace"), "silverpalace");
        assert_eq!(canonical_key("sp"), "");
        assert_eq!(canonical_key("unknown game"), "");
    }

    #[test]
    fn all_bot_exes_covers_every_game_bot_exe() {
        for g in GAMES {
            for exe in g.bot_exes {
                assert!(ALL_BOT_EXES.contains(exe), "missing {exe} in ALL_BOT_EXES");
            }
        }
        assert_eq!(bot_exes_for_game("GenshinImpact"), &["bettergi.exe"]);
        assert_eq!(bot_exes_for_game("All"), ALL_BOT_EXES);
        assert_eq!(bot_exes_for_game("Morimens"), ALL_BOT_EXES);
    }

    #[test]
    fn focus_handoff_exes_uses_fgo_emulators_and_delegates_other_games() {
        assert_eq!(
            focus_handoff_exes_for_game("FateGrandOrder"),
            &[
                "MuMuPlayer.exe",
                "MuMuNxMain.exe",
                "dnplayer.exe",
                "HD-Player.exe",
                "MEmu.exe",
            ]
        );
        // Playtime tracking must still see an empty process_exes list for FGO.
        assert!(by_id("FateGrandOrder").unwrap().process_exes.is_empty());

        assert_eq!(
            focus_handoff_exes_for_game("GenshinImpact"),
            process_exes_for_game("GenshinImpact")
        );
        assert_eq!(
            focus_handoff_exes_for_game("StarRail"),
            &["starrail.exe"]
        );
        assert_eq!(focus_handoff_exes_for_game("All"), ALL_GAME_EXES);
        assert_eq!(focus_handoff_exes_for_game("UnknownGame"), ALL_GAME_EXES);
    }
}
