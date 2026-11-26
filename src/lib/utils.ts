import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export type GameId = "GenshinImpact" | "StarRail" | "ZenlessZoneZero";

export interface GameMeta {
  id: GameId;
  name: string;
  shortName: string;
  botName: string;
  accent: string;
  accentSoft: string;
  tagline: string;
}

export const GAMES: Record<GameId, GameMeta> = {
  GenshinImpact: {
    id: "GenshinImpact",
    name: "Genshin Impact",
    shortName: "Genshin",
    botName: "BetterGI",
    accent: "#d6b46a",
    accentSoft: "rgba(214, 180, 106, 0.14)",
    tagline: "Commissions, resin, and expeditions via BetterGI",
  },
  StarRail: {
    id: "StarRail",
    name: "Honkai: Star Rail",
    shortName: "Star Rail",
    botName: "March7thAssistant",
    accent: "#a696d6",
    accentSoft: "rgba(166, 150, 214, 0.14)",
    tagline: "Daily training, trailblaze power, and assignments",
  },
  ZenlessZoneZero: {
    id: "ZenlessZoneZero",
    name: "Zenless Zone Zero",
    shortName: "ZZZ",
    botName: "OneDragon",
    accent: "#82be90",
    accentSoft: "rgba(130, 190, 144, 0.14)",
    tagline: "Scratch card, coffee, video store, and battery charge",
  },
};

export const GAME_LIST: GameMeta[] = [
  GAMES.GenshinImpact,
  GAMES.StarRail,
  GAMES.ZenlessZoneZero,
];

export type ComingSoonGameId =
  | "Arknights"
  | "Endfield"
  | "FateGrandOrder"
  | "WutheringWaves"
  | "Nikke";

export interface ComingSoonGameMeta {
  id: ComingSoonGameId;
  name: string;
  shortName: string;
  botName: string;
  framework: string;
  repoUrl: string;
  accent: string;
  tagline: string;
  description: string;
  features: string[];
  platforms: string;
}

export const COMING_SOON_GAMES: Record<ComingSoonGameId, ComingSoonGameMeta> = {
  Arknights: {
    id: "Arknights",
    name: "Arknights",
    shortName: "Arknights",
    botName: "MAA (MaaAssistantArknights)",
    framework: "MaaFramework",
    repoUrl: "https://github.com/MaaAssistantArknights/MaaAssistantArknights",
    accent: "#75a3cf",
    tagline: "Sanity spending, base rotation, recruitment, and IS grinding",
    description:
      "The gold standard of gacha automation. Handles sanity spending, automatic base rotation & efficiency calculation, public recruitment with auto-refresh and high-star alerts, daily rewards, Integrated Strategies grinding, and auto-loading JSON stage clears.",
    features: [
      "Sanity spending & JSON stage auto-clears",
      "Automatic base rotation & efficiency optimization",
      "Public recruitment with auto-refresh & high-star alerts",
      "Integrated Strategies (roguelike) grinding",
      "Supports EN / JP / KR / TW / CN servers",
    ],
    platforms: "PC & Android Emulators",
  },
  Endfield: {
    id: "Endfield",
    name: "Arknights: Endfield",
    shortName: "Endfield",
    botName: "MaaEnd",
    framework: "MaaFramework",
    repoUrl: "https://github.com/MaaEnd/MaaEnd",
    accent: "#cfc96c",
    tagline: "Combat assists, stamina farming, Dijiang base, and delivery runs",
    description:
      "Built on MaaFramework for Arknights: Endfield. Automates combat assists, daily stamina farming, resource gathering routes, Dijiang base/ship management, puzzle solving, and trading/delivery runs.",
    features: [
      "Daily stamina & material farming",
      "Resource gathering routes & combat assists",
      "Dijiang base & ship management",
      "Puzzle solving & trading/delivery runs",
      "Cross-platform PC, Android & Linux support",
    ],
    platforms: "PC, Android & Linux",
  },
  FateGrandOrder: {
    id: "FateGrandOrder",
    name: "Fate/Grand Order",
    shortName: "FGO",
    botName: "MaaFgo",
    framework: "MaaFramework",
    repoUrl: "https://github.com/MaaXYZ/MaaFramework",
    accent: "#86a0d4",
    tagline: "Node farming, skill rotations, support selection, and lottery boxes",
    description:
      "Powered by MaaFramework for Fate/Grand Order. Automates farming nodes, scripted skill rotations, support Servant & Craft Essence selection, lottery box openings, and friend point gacha.",
    features: [
      "Automated farming nodes & skill rotations",
      "Smart support Servant & CE matching",
      "Lottery box opening & friend point gacha",
      "Native MaaFramework CV pipeline",
      "Supports NA / JP / CN / TW / KR servers",
    ],
    platforms: "Android Emulators (MuMuPlayer)",
  },
  WutheringWaves: {
    id: "WutheringWaves",
    name: "Wuthering Waves",
    shortName: "WuWa",
    botName: "ok-wuthering-waves (ok-ww)",
    framework: "ok-script CV",
    repoUrl: "https://github.com/ok-oldking/ok-wuthering-waves",
    accent: "#6db8ae",
    tagline: "Background mode, auto-combat, Tacet Fields, and Echo merging",
    description:
      "Built on the ok-script CV framework. Supports true background mode while minimized or occluded, auto-combat with character recognition, daily tasks, Tacet Field & material domain farming, and Echo merging/enhancing.",
    features: [
      "Background mode (runs while minimized/occluded)",
      "Auto-combat with character recognition",
      "Daily tasks, Tacet Fields & material domains",
      "Automated Echo merging & enhancing",
      "Fast native Windows CV capture",
    ],
    platforms: "Windows PC",
  },
  Nikke: {
    id: "Nikke",
    name: "Goddess of Victory: NIKKE",
    shortName: "NIKKE",
    botName: "NIKKEAutoScript (NKAS)",
    framework: "Alas / NKAS",
    repoUrl: "https://github.com/megumiss/NIKKEAutoScript",
    accent: "#cf7d84",
    tagline: "Outpost dispatch, Advise, Simulation Room, Tribe Tower, and Arena",
    description:
      "Supports both the PC client (including background/virtual display operation) and Android emulators. Automates Outpost defense & dispatch, Advise sessions, Simulation Room, Tribe Tower, Arena, shop purchases, and event sweeps.",
    features: [
      "PC client & virtual display background mode",
      "Outpost defense, dispatch & Advise sessions",
      "Simulation Room, Tribe Tower & Arena",
      "Daily shop purchases & event sweeps",
      "Android emulator fallback supported",
    ],
    platforms: "Windows PC & Android Emulators",
  },
};

export const COMING_SOON_LIST: ComingSoonGameMeta[] = [
  COMING_SOON_GAMES.Arknights,
  COMING_SOON_GAMES.Endfield,
  COMING_SOON_GAMES.FateGrandOrder,
  COMING_SOON_GAMES.WutheringWaves,
  COMING_SOON_GAMES.Nikke,
];

// Signature miniature ASCII/symbol texture shown softly inside the active sidebar pill
export const SIDEBAR_GAME_ASCII: Record<GameId | ComingSoonGameId, string> = {
  GenshinImpact: "· ✦ · ✧ ✿ · ✦ ·",
  StarRail: "⋆ · ═◈═ · ⋆ · ✧",
  ZenlessZoneZero: "░▒▓ 01 ▓▒░ ▸ ░",
  Arknights: "◆ ░ ◈ ░ ◆ ░ ◈",
  Endfield: "⊞ · ⌖ · ⊞ · ⌖",
  FateGrandOrder: "⊹ ✧ ❖ ✧ ⊹ ✧ ❖",
  WutheringWaves: "∿ ∼ 〰 ∼ ∿ ∼ 〰",
  Nikke: "┼ ╌ ◎ ╌ ┼ ╌ ◎",
};

export function formatDuration(seconds?: number | null): string {
  if (seconds == null || Number.isNaN(seconds)) return "—";
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs.toString().padStart(2, "0")}s`;
}

export function formatRelativeTimestamp(iso?: string | null): string {
  if (!iso) return "Never";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function formatClockTime(iso?: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function parseCaptureTimestamp(input?: string | null): Date | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Match "YYYY-MM-DD HH:MM" or "YYYY-MM-DD_HH-MM-SS"
  const hyphenMatch = trimmed.match(
    /(\d{4})-(\d{2})-(\d{2})[ T_](\d{2})[:-](\d{2})(?:[:-](\d{2}))?/
  );
  if (hyphenMatch) {
    const [, y, mo, d, h, mi, s] = hyphenMatch;
    const dt = new Date(
      Number(y),
      Number(mo) - 1,
      Number(d),
      Number(h),
      Number(mi),
      s ? Number(s) : 0
    );
    if (!Number.isNaN(dt.getTime())) return dt;
  }

  // Match compact filename stamp "YYYYMMDD_HHMMSS" or "YYYYMMDD-HHMM"
  const compactMatch = trimmed.match(
    /(\d{4})(\d{2})(\d{2})[_-](\d{2})(\d{2})(\d{2})?/
  );
  if (compactMatch) {
    const [, y, mo, d, h, mi, s] = compactMatch;
    const dt = new Date(
      Number(y),
      Number(mo) - 1,
      Number(d),
      Number(h),
      Number(mi),
      s ? Number(s) : 0
    );
    if (!Number.isNaN(dt.getTime())) return dt;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatCaptureDateHeading(date: Date): string {
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

export function formatCaptureTime(date: Date): string {
  const h24 = date.getHours();
  const m = date.getMinutes().toString().padStart(2, "0");
  const period = h24 >= 12 ? "pm" : "am";
  const h12 = h24 % 12 || 12;
  return `${h12}:${m} ${period}`;
}

export function formatCaptureDateTime(date: Date): string {
  return `${formatCaptureDateHeading(date)}, ${formatCaptureTime(date)}`;
}

export function getCaptureDateKey(date: Date): string {
  const y = date.getFullYear();
  const mo = (date.getMonth() + 1).toString().padStart(2, "0");
  const d = date.getDate().toString().padStart(2, "0");
  return `${y}-${mo}-${d}`;
}
