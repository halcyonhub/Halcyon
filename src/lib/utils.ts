import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export type GameId =
  | "GenshinImpact"
  | "StarRail"
  | "ZenlessZoneZero"
  | "Endfield"
  | "Arknights"
  | "Nikke"
  | "Morimens"
  | "WutheringWaves"
  | "SilverPalace"
  | "FateGrandOrder";

export interface GameMeta {
  id: GameId;
  name: string;
  shortName: string;
  botName: string;
  accent: string;
  accentSoft: string;
  tagline: string;
  launcherOnly?: boolean;
  statusBadge?: {
    label: string;
    detail?: string;
  };
}

export const GAMES: Record<GameId, GameMeta> = {
  GenshinImpact: {
    id: "GenshinImpact",
    name: "Genshin Impact",
    shortName: "Genshin",
    botName: "BetterGI",
    accent: "#d6b46a",
    accentSoft: "rgba(214, 180, 106, 0.14)",
    tagline: "Commissions, resin, and expeditions",
  },
  StarRail: {
    id: "StarRail",
    name: "Honkai: Star Rail",
    shortName: "Star Rail",
    botName: "March7thAssistant",
    accent: "#a696d6",
    accentSoft: "rgba(166, 150, 214, 0.14)",
    tagline: "Daily training, Trailblaze Power, and assignments",
  },
  ZenlessZoneZero: {
    id: "ZenlessZoneZero",
    name: "Zenless Zone Zero",
    shortName: "ZZZ",
    botName: "OneDragon",
    accent: "#e08e52",
    accentSoft: "rgba(224, 142, 82, 0.14)",
    tagline: "Scratch card, coffee, video store, and Battery Charge",
  },
  Endfield: {
    id: "Endfield",
    name: "Arknights: Endfield",
    shortName: "Endfield",
    botName: "MaaEnd",
    accent: "#cfc96c",
    accentSoft: "rgba(207, 201, 108, 0.14)",
    tagline: "Protocol Space, Dijiang base, deliveries, and daily check-in",
  },
  Arknights: {
    id: "Arknights",
    name: "Arknights",
    shortName: "Arknights",
    botName: "MAA",
    accent: "#62a8dc",
    accentSoft: "rgba(98, 168, 220, 0.14)",
    tagline: "Sanity farming, base rotation, recruitment, and Integrated Strategies",
  },
  Nikke: {
    id: "Nikke",
    name: "Goddess of Victory: NIKKE",
    shortName: "NIKKE",
    botName: "NIKKEAutoScript",
    accent: "#e07589",
    accentSoft: "rgba(224, 117, 137, 0.14)",
    tagline: "Outpost dispatch, Advise, Simulation Room, Tribe Tower, and Arena",
  },
  Morimens: {
    id: "Morimens",
    name: "Morimens",
    shortName: "Morimens",
    botName: "Launcher only",
    accent: "#8fb5b0",
    accentSoft: "rgba(143, 181, 176, 0.14)",
    tagline: "Direct game launcher and live Keeper profile",
    launcherOnly: true,
  },
  WutheringWaves: {
    id: "WutheringWaves",
    name: "Wuthering Waves",
    shortName: "WuWa",
    botName: "Launcher & profile",
    accent: "#6db8ae",
    accentSoft: "rgba(109, 184, 174, 0.14)",
    tagline: "Direct launcher, live Waveplates, Rover profile, and Convene history",
    launcherOnly: true,
  },
  SilverPalace: {
    id: "SilverPalace",
    name: "Silver Palace",
    shortName: "Silver Palace",
    botName: "Official launcher",
    accent: "#a5b9d6",
    accentSoft: "rgba(165, 185, 214, 0.14)",
    tagline: "Official launcher, news, and event countdowns",
    launcherOnly: true,
  },
  FateGrandOrder: {
    id: "FateGrandOrder",
    name: "Fate/Grand Order",
    shortName: "FGO",
    botName: "MaaFgo",
    accent: "#86a0d4",
    accentSoft: "rgba(134, 160, 212, 0.14)",
    tagline: "Daily farming, Master profile, Support Lists, and Servant index",
    statusBadge: {
      label: "Preview",
      detail: "Early access",
    },
  },
};

export const GAME_LIST: GameMeta[] = [
  GAMES.GenshinImpact,
  GAMES.StarRail,
  GAMES.ZenlessZoneZero,
  GAMES.Endfield,
  GAMES.Arknights,
  GAMES.Nikke,
  GAMES.Morimens,
  GAMES.WutheringWaves,
  GAMES.SilverPalace,
  GAMES.FateGrandOrder,
];

export const AUTOMATED_GAME_LIST: GameMeta[] = GAME_LIST.filter(
  (g) => !g.launcherOnly
);

// Signature miniature ASCII/symbol texture shown softly inside the active sidebar pill
export const SIDEBAR_GAME_ASCII: Record<GameId, string> = {
  GenshinImpact: "· ✦ · ✧ ✿ · ✦ ·",
  StarRail: "⋆ · ═◈═ · ⋆ · ✧",
  ZenlessZoneZero: "░▒▓ 01 ▓▒░ ▸ ░",
  Endfield: "⊞ · ⌖ · ⊞ · ⌖",
  Arknights: "◆ ░ ◈ ░ ◆ ░ ◈",
  Nikke: "┼ ╌ ◎ ╌ ┼ ╌ ◎",
  Morimens: "☽ · ◈ · ☾ · ✦",
  WutheringWaves: "∿ ∼ 〰 ∼ ∿ ∼ 〰",
  SilverPalace: "◷ · ◇ · ◴ · ◇",
  FateGrandOrder: "⊹ ✧ ❖ ✧ ⊹ ✧ ❖",
};

export function formatDuration(seconds?: number | null): string {
  if (seconds == null || Number.isNaN(seconds)) return "—";
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs.toString().padStart(2, "0")}s`;
}

export function formatPlaytime(seconds?: number | null): string {
  if (!seconds || seconds <= 0 || Number.isNaN(seconds)) return "0m";
  const total = Math.floor(seconds);
  if (total < 60) return "< 1m";
  if (total < 3600) {
    return `${Math.floor(total / 60)}m`;
  }
  const hrs = total / 3600;
  if (hrs < 10) {
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return `${hrs.toFixed(1)} hrs`;
}

export function formatSessionClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  }
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function formatLastPlayed(unixSec?: number | null): string {
  if (!unixSec || unixSec <= 0) return "Never";
  return formatRelativeTimestamp(new Date(unixSec * 1000).toISOString());
}

const SHORT_MONTH_DAY_FMT = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});

const CLOCK_TIME_FMT = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const CAPTURE_HEADING_SAME_YEAR_FMT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});

const CAPTURE_HEADING_WITH_YEAR_FMT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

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
  return SHORT_MONTH_DAY_FMT.format(date);
}

export function formatClockTime(iso?: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return CLOCK_TIME_FMT.format(date);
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

  // Avoid V8 defaulting year-less strings like "Dec 1 · 5:20 am" to year 2001.
  if (!/\b\d{4}\b/.test(trimmed)) return null;

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatCaptureDateHeading(date: Date): string {
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  return sameYear
    ? CAPTURE_HEADING_SAME_YEAR_FMT.format(date)
    : CAPTURE_HEADING_WITH_YEAR_FMT.format(date);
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

export interface WuwaWaveplateSource {
  waveplates: number;
  max_waveplates: number;
  waveplates_recover_ts: number;
  fetched_at: string;
}

export interface LiveEnergyState {
  cur: number;
  max: number;
  recoverySec: number;
}

export function computeWuwaWaveplatesLive(
  profile: WuwaWaveplateSource,
  nowMs = Date.now()
): LiveEnergyState {
  const max = profile.max_waveplates > 0 ? profile.max_waveplates : 240;
  if (profile.waveplates >= max) {
    return { cur: max, max, recoverySec: 0 };
  }
  const ts = profile.waveplates_recover_ts;
  let recoverySec = 0;
  if (ts > 1_000_000_000_000) {
    recoverySec = Math.max(0, Math.floor((ts - nowMs) / 1000));
  } else if (ts > 1_000_000_000) {
    recoverySec = Math.max(0, ts - Math.floor(nowMs / 1000));
  } else {
    const fetchedMs = Date.parse(profile.fetched_at);
    const elapsed = Number.isNaN(fetchedMs)
      ? 0
      : Math.max(0, Math.floor((nowMs - fetchedMs) / 1000));
    recoverySec =
      ts > 0
        ? Math.max(0, ts - elapsed)
        : Math.max(0, (max - profile.waveplates) * 360 - elapsed);
  }
  const cur =
    recoverySec <= 0
      ? max
      : Math.max(
          profile.waveplates,
          Math.min(max, max - Math.ceil(recoverySec / 360))
        );
  return { cur, max, recoverySec };
}

export function formatRecoveryEta(sec: number): string {
  if (sec <= 0) return "Full";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return `${h}h ${m}m to full`;
  return m > 0 ? `${m}m to full` : "<1m to full";
}

export interface LiveGameStaminaSources {
  hoyolabNotes?: {
    genshin?: {
      current_resin: number;
      max_resin: number;
      resin_recovery_time: number;
    } | null;
    star_rail?: {
      current_stamina: number;
      max_stamina: number;
      stamina_recover_time: number;
    } | null;
    zzz?: {
      energy_current: number;
      energy_max: number;
      energy_restore_sec: number;
    } | null;
  } | null;
  endfieldNotes?: {
    note?: {
      current_sanity: number;
      max_sanity: number;
      sanity_recovery_sec: number;
    } | null;
  } | null;
  arknightsNotes?: {
    note?: {
      current_ap: number;
      max_ap: number;
      ap_recovery_sec: number;
    } | null;
  } | null;
  wuwaProfile?: (WuwaWaveplateSource & { connected: boolean }) | null;
  fgoProfile?: {
    connected: boolean;
    profile?: {
      ap?: {
        current_ap: number;
        max_ap: number;
        ap_regen_interval_secs?: number;
        secs_until_full: number;
        updated_at: number;
        is_capped: boolean;
        is_overflow?: boolean;
      } | null;
    } | null;
  } | null;
}

export interface LiveGameStaminaSnapshot extends LiveEnergyState {
  id: GameId;
  order: number;
  resourceName: string;
}

export function collectLiveGameStamina(
  sources: LiveGameStaminaSources,
  options?: {
    enabledSet?: ReadonlySet<GameId> | null;
    elapsedSec?: number;
    nowMs?: number;
  }
): LiveGameStaminaSnapshot[] {
  const enabledSet = options?.enabledSet ?? null;
  const elapsedSec = options?.elapsedSec ?? 0;
  const nowMs = options?.nowMs ?? Date.now();
  const list: LiveGameStaminaSnapshot[] = [];

  if (
    sources.hoyolabNotes?.genshin &&
    (!enabledSet || enabledSet.has("GenshinImpact"))
  ) {
    const g = sources.hoyolabNotes.genshin;
    list.push({
      id: "GenshinImpact",
      order: 0,
      resourceName: "Original Resin",
      cur: g.current_resin,
      max: g.max_resin,
      recoverySec: Math.max(0, g.resin_recovery_time - elapsedSec),
    });
  }

  if (
    sources.hoyolabNotes?.star_rail &&
    (!enabledSet || enabledSet.has("StarRail"))
  ) {
    const h = sources.hoyolabNotes.star_rail;
    list.push({
      id: "StarRail",
      order: 1,
      resourceName: "Trailblaze Power",
      cur: h.current_stamina,
      max: h.max_stamina,
      recoverySec: Math.max(0, h.stamina_recover_time - elapsedSec),
    });
  }

  if (
    sources.hoyolabNotes?.zzz &&
    (!enabledSet || enabledSet.has("ZenlessZoneZero"))
  ) {
    const z = sources.hoyolabNotes.zzz;
    list.push({
      id: "ZenlessZoneZero",
      order: 2,
      resourceName: "Battery Charge",
      cur: z.energy_current,
      max: z.energy_max,
      recoverySec: Math.max(0, z.energy_restore_sec - elapsedSec),
    });
  }

  if (
    sources.endfieldNotes?.note &&
    (!enabledSet || enabledSet.has("Endfield"))
  ) {
    const e = sources.endfieldNotes.note;
    list.push({
      id: "Endfield",
      order: 3,
      resourceName: "Sanity",
      cur: e.current_sanity,
      max: e.max_sanity,
      recoverySec: Math.max(0, e.sanity_recovery_sec - elapsedSec),
    });
  }

  if (
    sources.arknightsNotes?.note &&
    (!enabledSet || enabledSet.has("Arknights"))
  ) {
    const a = sources.arknightsNotes.note;
    list.push({
      id: "Arknights",
      order: 4,
      resourceName: "Sanity",
      cur: a.current_ap,
      max: a.max_ap,
      recoverySec: Math.max(0, a.ap_recovery_sec - elapsedSec),
    });
  }

  if (
    sources.wuwaProfile?.connected &&
    (!enabledSet || enabledSet.has("WutheringWaves"))
  ) {
    const live = computeWuwaWaveplatesLive(sources.wuwaProfile, nowMs);
    list.push({
      id: "WutheringWaves",
      order: 5,
      resourceName: "Waveplates",
      cur: live.cur,
      max: live.max,
      recoverySec: live.recoverySec,
    });
  }

  if (
    sources.fgoProfile?.connected &&
    sources.fgoProfile.profile?.ap &&
    sources.fgoProfile.profile.ap.max_ap > 0 &&
    (!enabledSet || enabledSet.has("FateGrandOrder"))
  ) {
    const ap = sources.fgoProfile.profile.ap;
    const max = ap.max_ap;
    const interval =
      ap.ap_regen_interval_secs && ap.ap_regen_interval_secs > 0
        ? ap.ap_regen_interval_secs
        : 300;
    const isFull =
      ap.is_capped ||
      Boolean(ap.is_overflow) ||
      ap.current_ap >= max ||
      ap.secs_until_full <= 0;
    const recoverySec = isFull ? 0 : Math.max(0, ap.secs_until_full - elapsedSec);
    const cur = isFull
      ? ap.current_ap
      : recoverySec <= 0
      ? max
      : Math.max(
          ap.current_ap,
          Math.min(max, max - Math.ceil(recoverySec / interval))
        );
    list.push({
      id: "FateGrandOrder",
      order: 6,
      resourceName: "AP",
      cur,
      max,
      recoverySec,
    });
  }

  return list;
}

export interface UpdateBadgeSources {
  botUpdates?: ReadonlyArray<{ update_available: boolean }> | null;
  halcyonUpdate?: {
    update_available: boolean;
    latest_version?: string | null;
  } | null;
}

export function countAvailableUpdates({
  botUpdates,
  halcyonUpdate,
}: UpdateBadgeSources): number {
  const botCount = botUpdates?.filter((u) => u.update_available).length ?? 0;
  const appCount = halcyonUpdate?.update_available ? 1 : 0;
  return botCount + appCount;
}

export function formatUpdatesTooltip({
  botUpdates,
  halcyonUpdate,
}: UpdateBadgeSources): string {
  const botCount = botUpdates?.filter((u) => u.update_available).length ?? 0;
  const appAvailable = Boolean(halcyonUpdate?.update_available);
  if (!appAvailable && botCount === 0) return "Updates";

  const parts: string[] = [];
  if (appAvailable) {
    const ver = halcyonUpdate?.latest_version?.trim();
    parts.push(
      ver
        ? `Halcyon ${ver.startsWith("v") || ver.startsWith("V") ? ver : `v${ver}`}`
        : "Halcyon"
    );
  }
  if (botCount > 0) {
    parts.push(`${botCount} bot${botCount === 1 ? "" : "s"}`);
  }
  return `Updates (${parts.join(", ")} available)`;
}
