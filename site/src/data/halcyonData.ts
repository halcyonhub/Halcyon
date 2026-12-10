export const RELEASE_MODE: "released" | "coming-soon" = "released";

export const REPO_URL = "https://github.com/halcyonhub/halcyon";
export const RELEASES_URL = "https://github.com/halcyonhub/halcyon/releases/latest";
export const BENCHMARK_URL = "https://github.com/halcyonhub/halcyon/blob/main/docs/PERFORMANCE.md";
export const FALLBACK_VERSION = "v0.6.10";
export const FALLBACK_SETUP_URL =
  "https://github.com/halcyonhub/halcyon/releases/latest/download/Halcyon_0.6.10_x64-setup.exe";
export const FALLBACK_MSI_URL =
  "https://github.com/halcyonhub/halcyon/releases/latest/download/Halcyon_0.6.10_x64_en-US.msi";
export const FALLBACK_SETUP_SIZE = "16.2 MB";
export const FALLBACK_MSI_SIZE = "8.1 MB";

export interface GameInfo {
  id: string;
  name: string;
  shortName: string;
  icon: string;
  banner: string;
  avatarShape: "round" | "square";
  accent: string;
  bot: string | null;
  summary: string;
  chips: [string, string];
  capabilities: string[];
  staminaName: string;
  staminaCurrent: number;
  staminaMax: number;
  fullIn: string;
  accountTitle: string;
  accountLevel: string;
  spotlightChar: string;
  spotlightMeta: string;
}

export const GAMES_DATA: GameInfo[] = [
  {
    id: "genshin",
    name: "Genshin Impact",
    shortName: "Genshin",
    icon: "./assets/icon-genshin.jpg",
    banner: "./assets/banner-genshin.jpg",
    avatarShape: "round",
    accent: "#d6b46a",
    bot: "BetterGI",
    summary: "Overnight commissions, domains, and expeditions paired with live Resin notes and registry HDR.",
    chips: ["BetterGI bot", "Resin & registry HDR"],
    capabilities: [
      "BetterGI daily bot",
      "Resin & Abyss live notes",
      "Registry graphics & HDR",
      "Auto-updater & check-in",
    ],
    staminaName: "Original Resin",
    staminaCurrent: 184,
    staminaMax: 200,
    fullIn: "2h 08m",
    accountTitle: "Traveler",
    accountLevel: "AR 60 · WL 9",
    spotlightChar: "Arlecchino",
    spotlightMeta: "Lv. 90 · C1 · 84.6% CR / 212.4% CD",
  },
  {
    id: "hsr",
    name: "Honkai: Star Rail",
    shortName: "Star Rail",
    icon: "./assets/icon-hsr.jpg",
    banner: "./assets/banner-hsr.jpg",
    avatarShape: "round",
    accent: "#ab8fd6",
    bot: "March 7th Assistant",
    summary: "Automated Trailblaze runs and Simulated Universe with 120 FPS, DLSS, and Warp pity tracking.",
    chips: ["March 7th bot", "120 FPS & DLSS"],
    capabilities: [
      "March 7th daily bot",
      "120 FPS & DLSS settings",
      "Trailblaze & Endgame notes",
      "Auto-updater & check-in",
    ],
    staminaName: "Trailblaze Power",
    staminaCurrent: 226,
    staminaMax: 300,
    fullIn: "7h 24m",
    accountTitle: "Trailblazer",
    accountLevel: "TB 70 · EQ 6",
    spotlightChar: "Acheron",
    spotlightMeta: "Lv. 80 · E2S1 · 78.2% CR / 234.8% CD",
  },
  {
    id: "zzz",
    name: "Zenless Zone Zero",
    shortName: "ZZZ",
    icon: "./assets/icon-zzz.jpg",
    banner: "./assets/banner-zzz.jpg",
    avatarShape: "round",
    accent: "#e08e52",
    bot: "OneDragon",
    summary: "Daily errands, scratch cards, and Hollow runs alongside Unlimited FPS and Battery Charge notes.",
    chips: ["OneDragon bot", "Unlimited FPS"],
    capabilities: [
      "OneDragon daily bot",
      "Unlimited FPS settings",
      "Battery & Shiyu live notes",
      "Auto-updater & check-in",
    ],
    staminaName: "Battery Charge",
    staminaCurrent: 196,
    staminaMax: 240,
    fullIn: "4h 24m",
    accountTitle: "Proxy",
    accountLevel: "IK 60 · Legendary",
    spotlightChar: "Miyabi",
    spotlightMeta: "Lv. 60 · M0W1 · Frost Anomaly Build",
  },
  {
    id: "endfield",
    name: "Arknights: Endfield",
    shortName: "Endfield",
    icon: "./assets/icon-endfield.jpg",
    banner: "./assets/banner-endfield.jpg",
    avatarShape: "square",
    accent: "#cfc96c",
    bot: "MaaEnd",
    summary: "Protocol Space and Dijiang base runs with SKPort Sanity, Frame Gen presets, and silent patches.",
    chips: ["MaaEnd bot", "Frame Gen & SKPort"],
    capabilities: [
      "MaaEnd daily bot",
      "SKPort Sanity & check-in",
      "Frame Gen & 120 FPS config",
      "Background patcher",
    ],
    staminaName: "Sanity",
    staminaCurrent: 158,
    staminaMax: 240,
    fullIn: "8h 12m",
    accountTitle: "Endministrator",
    accountLevel: "Lv. 54 · Talos-II",
    spotlightChar: "Perlica",
    spotlightMeta: "Lv. 80 · Protocol Resonance Build",
  },
  {
    id: "arknights",
    name: "Arknights",
    shortName: "Arknights",
    icon: "./assets/icon-arknights.jpg",
    banner: "./assets/banner-arknights.jpg",
    avatarShape: "square",
    accent: "#62a8dc",
    bot: "MAA",
    summary: "Sanity farming, base rotations, and recruit sweeps with Doctor roster and 120 FPS config.",
    chips: ["MAA daily bot", "Doctor profile"],
    capabilities: [
      "MAA daily bot",
      "Doctor profile & roster",
      "120 FPS display config",
      "Playtime & session logs",
    ],
    staminaName: "Sanity",
    staminaCurrent: 118,
    staminaMax: 135,
    fullIn: "1h 42m",
    accountTitle: "Doctor",
    accountLevel: "Lv. 120 · Rhodes Island",
    spotlightChar: "Wis'adel",
    spotlightMeta: "E2 Lv. 90 · S3M3 · Module Lv. 3",
  },
  {
    id: "wuwa",
    name: "Wuthering Waves",
    shortName: "WuWa",
    icon: "./assets/icon-wuwa.jpg",
    banner: "./assets/banner-wuwa.jpg",
    avatarShape: "round",
    accent: "#6db8ae",
    bot: null,
    summary: "Direct launch, live Waveplates, Rover Resonator profile, launch flags, and background Kuro patching.",
    chips: ["Launcher & profile", "Kuro patcher"],
    capabilities: [
      "Rover profile & Resonators",
      "Pre-launch config & flags",
      "Session playtime tracking",
      "Background Kuro patcher",
    ],
    staminaName: "Waveplates",
    staminaCurrent: 204,
    staminaMax: 240,
    fullIn: "3h 36m",
    accountTitle: "Rover",
    accountLevel: "UL 80 · SOL3 Rank 8",
    spotlightChar: "Camellya",
    spotlightMeta: "Lv. 90 · S0R1 · Havoc Eclipse",
  },
  {
    id: "nikke",
    name: "Goddess of Victory: NIKKE",
    shortName: "NIKKE",
    icon: "./assets/icon-nikke.jpg",
    banner: "./assets/banner-nikke.jpg",
    avatarShape: "square",
    accent: "#e07589",
    bot: "NIKKEAutoScript",
    summary: "Outpost dispatch, Advise, Simulation Room, and Tribe Tower paired with Commander Overload studio.",
    chips: ["NIKKEAutoScript", "Overload studio"],
    capabilities: [
      "NIKKEAutoScript bot",
      "Commander & Overload studio",
      "Display & CLI launch flags",
      "Session playtime logs",
    ],
    staminaName: "Outpost Defense",
    staminaCurrent: 82,
    staminaMax: 100,
    fullIn: "4h 18m",
    accountTitle: "Commander",
    accountLevel: "Lv. 342 · Synchro 315",
    spotlightChar: "Cinderella",
    spotlightMeta: "Core +2 · 4x Overload Gear",
  },
  {
    id: "morimens",
    name: "Morimens",
    shortName: "Morimens",
    icon: "./assets/icon-morimens.jpg",
    banner: "./assets/banner-morimens.jpg",
    avatarShape: "round",
    accent: "#8fb5b0",
    bot: null,
    summary: "Direct game launch, Keeper profile, Skill Deck inspector, z1_use.cfg config editor, and playtime.",
    chips: ["Launcher & profile", "z1_use.cfg editor"],
    capabilities: [
      "Keeper & Skill Deck view",
      "z1_use.cfg config editor",
      "Language & quality presets",
      "Session playtime tracking",
    ],
    staminaName: "Silver Key",
    staminaCurrent: 164,
    staminaMax: 240,
    fullIn: "6h 20m",
    accountTitle: "Keeper",
    accountLevel: "Lv. 68 · Mythag Univ.",
    spotlightChar: "Tawil",
    spotlightMeta: "Lv. 70 · E3 · Chaos Realm",
  },
  {
    id: "fgo",
    name: "Fate/Grand Order",
    shortName: "FGO",
    icon: "./assets/icon-fgo.jpg",
    banner: "./assets/banner-fgo.jpg",
    avatarShape: "square",
    accent: "#86a0d4",
    bot: "MaaFgo (Preview)",
    summary: "Daily farming preview alongside Master profile, 9-slot Support Lineup, and Saint Graph.",
    chips: ["MaaFgo preview", "9-slot Support"],
    capabilities: [
      "MaaFgo preview bot",
      "9-slot Support Lineup",
      "Saint Graph build studio",
      "AP timer & tracking",
    ],
    staminaName: "Action Points",
    staminaCurrent: 129,
    staminaMax: 142,
    fullIn: "1h 05m",
    accountTitle: "Master",
    accountLevel: "Lv. 160 · Chaldea",
    spotlightChar: "Morgan",
    spotlightMeta: "Lv. 120 · NP5 · 10/10/10",
  },
];

export const FAQ_ITEMS = [
  {
    q: "Is Halcyon safe to use with my games?",
    a: "Halcyon never injects code, hooks game memory, or touches anti-cheat. Daily runs delegate to open-source community bots using standard input, and every command is inspectable in the repository.",
  },
  {
    q: "Where are my cookies, settings, and profiles stored?",
    a: "Everything stays local in %APPDATA%\\Halcyon. There are no accounts, cloud sync, or telemetry, and profile or check-in requests go straight from your PC to HoYoLAB or SKPort.",
  },
  {
    q: "Does Halcyon have to stay open for scheduled runs?",
    a: "No. Halcyon registers a native Windows Task Scheduler entry, so you can quit the app completely and Windows will still wake your routine on time, patch each game, and sleep afterward.",
  },
  {
    q: "Do I have to configure every bot and launcher manually?",
    a: "No. Halcyon auto-detects installed games, downloads or updates supported bots into your workspace folder, and lets you chain routines visually without writing scripts.",
  },
  {
    q: "What happens if a bot fails or stalls overnight?",
    a: "Each bot runs in an isolated child process with a timeout. If a step stalls, Halcyon closes it cleanly, logs a screenshot to Discord, and continues the queue.",
  },
  {
    q: "Is Halcyon affiliated with HoYoverse, Hypergryph, or Kuro Games?",
    a: "No. Halcyon is an independent open-source project under AGPL-3.0, unaffiliated with any game publisher.",
  },
];

export const COMMUNITY_BOTS = [
  { name: "BetterGI", href: "https://github.com/babalae/better-genshin-impact" },
  { name: "March7thAssistant", href: "https://github.com/moesnow/March7thAssistant" },
  { name: "OneDragon", href: "https://github.com/OneDragon-Anything/ZenlessZoneZero-OneDragon" },
  { name: "MAA & MaaEnd", href: "https://github.com/MaaAssistantArknights/MaaAssistantArknights" },
  { name: "NIKKEAutoScript", href: "https://github.com/megumiss/NIKKEAutoScript" },
  { name: "MaaFgo", href: "https://github.com/xlxyvergil/MaaFgo" },
] as const;

export type FootprintId = "tray" | "active" | "electron";

export interface FootprintProfile {
  id: FootprintId;
  shortLabel: string;
  title: string;
  ramMb: number;
  ramRange: string;
  deltaLabel: string;
  pct: number;
  color: string;
  coldBoot: string;
  idleCpu: string;
  scheduler: string;
  summary: string;
}

export const FOOTPRINT_PROFILES: readonly FootprintProfile[] = [
  {
    id: "tray",
    shortLabel: "Halcyon background (Rust)",
    title: "Halcyon headless / background Rust mode",
    ramMb: 11,
    ramRange: "~11 MB",
    deltaLabel: "96% lighter than Electron",
    pct: 5,
    color: "var(--tone-success)",
    coldBoot: "Instant wake",
    idleCpu: "< 0.1% idle CPU",
    scheduler: "Zero WebView2",
    summary:
      "Pure native Rust background mode with zero WebView2 (~11 MB working set, 2 MB private) and native Win32 COM scheduling.",
  },
  {
    id: "active",
    shortLabel: "Halcyon active (Dashboard)",
    title: "Halcyon dashboard open with live widgets",
    ramMb: 78,
    ramRange: "~78 MB",
    deltaLabel: "70% lighter than Electron",
    pct: 32,
    color: "var(--accent-planet)",
    coldBoot: "< 1s cold boot",
    idleCpu: "Native Tauri v2",
    scheduler: "Live UI & widgets",
    summary:
      "Full dashboard open with live stamina widgets, pity history, and visual routines (~78 MB host plus OS-shared WebView2).",
  },
  {
    id: "electron",
    shortLabel: "Typical Electron hub",
    title: "Bundled Chromium / Electron desktop hubs",
    ramMb: 260,
    ramRange: "150 to 350+ MB",
    deltaLabel: "Bundled Chromium baseline",
    pct: 100,
    color: "var(--text-muted)",
    coldBoot: "2 to 4s cold boot",
    idleCpu: "Bundled Chromium",
    scheduler: "Background renderer",
    summary:
      "Shipping a private Chromium engine burns hundreds of megabytes of RAM even while sitting idle in the tray.",
  },
];
