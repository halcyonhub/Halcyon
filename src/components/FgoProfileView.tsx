import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarCheck,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  ExternalLink,
  Flame,
  Image,
  Info,
  Link2,
  Maximize2,
  RefreshCw,
  ShieldAlert,
  Timer,
  Trophy,
  Unlink,
  X,
} from "./icons";
import { toast } from "sonner";
import { MaskedUid } from "./AccountConnectPrimitives";
import { DotMatrixBar } from "./DotMatrixBar";
import { PixelLoader } from "./PixelLoader";
import {
  collapseRevealVariants,
  deckSpring,
  gentleEase,
  instantTransition,
  pillSpring,
  snappySpring,
} from "../lib/motion";
import { useVisualPrefs } from "../lib/preferences";
import {
  fetchFgoServantDetail,
  searchFgoServants,
  type FgoEventItem,
  type FgoMasterMissionGroup,
  type FgoMultiplierRow,
  type FgoNotesResponse,
  type FgoProfile,
  type FgoServantDossier,
  type FgoServantIndexEntry,
  type FgoStatus,
  type FgoSupportDeck,
  type FgoSupportServant,
} from "../lib/tauri";
import { useLiveSecondClock } from "../lib/liveStores";
import { cn } from "../lib/utils";
import { GameEnergyIcon } from "./GameEnergyIcon";
import type { SelectOption } from "./HalcyonSelect";
import { ImageLightbox, type LightboxItem } from "./ImageLightbox";
import { RollingCounter } from "./OverviewWidgets";
import { SegmentedControl, type SegmentedOption } from "./SegmentedControl";
import {
  AsciiHalftoneAccent,
  DossierMetricValue,
  EndgameResetPill,
  InspectorPagerControls,
  PortraitFrame,
  ProfileDitherOverlay,
  ProfileEmptyState,
  ProfileSkeleton,
  ProfileTabPanel,
  ProfileTabs,
  RosterToolbar,
  SafeIcon,
  formatEndgameCountdown,
  getInteractiveCardStyle,
  hashProfileDitherOffset,
  openProfileExternal,
  useTabDirection,
  type EndgameCountdownTier,
  type ProfileTabOption,
  type RosterFilterGroup,
} from "./profiles/ProfilePrimitives";

/* ===========================
   CONSTANTS & PALETTE
=========================== */

const FGO_ACCENT = "var(--fgo-accent, #86a0d4)";
const FGO_GOLD = "var(--fgo-gold, #d6b46a)";
const FGO_ARTS = "var(--fgo-arts, #6fa6d6)";
const FGO_BUSTER = "var(--fgo-buster, #d67d6b)";
const FGO_QUICK = "var(--fgo-quick, #74bfa9)";
const FGO_EXTRA = "var(--fgo-extra, #a696d6)";

const FGO_ACCENT_HEX = "#86a0d4";
const FGO_GOLD_HEX = "#d6b46a";

const CORNER_DITHER_TR_MASK =
  "radial-gradient(ellipse 86% 82% at 100% 0%, black 0%, rgba(0, 0, 0, 0.48) 44%, transparent 78%)";
const CORNER_DITHER_BR_MASK =
  "radial-gradient(ellipse 86% 86% at 100% 100%, black 0%, rgba(0, 0, 0, 0.46) 44%, transparent 78%)";

type FgoRegion = "NA" | "JP" | "CN" | "TW" | "KR";

const FGO_REGION_OPTIONS: readonly SegmentedOption<FgoRegion>[] = [
  { id: "NA", label: "NA" },
  { id: "JP", label: "JP" },
  { id: "CN", label: "CN" },
  { id: "TW", label: "TW" },
  { id: "KR", label: "KR" },
];

type FgoSubTab = "summary" | "support" | "events" | "index";
const FGO_TAB_ORDER: readonly FgoSubTab[] = [
  "summary",
  "support",
  "events",
  "index",
];

const FGO_INDEX_CLASSES = [
  "Saber",
  "Archer",
  "Lancer",
  "Rider",
  "Caster",
  "Assassin",
  "Berserker",
  "Extra",
] as const;

const FGO_STANDARD_CLASS_SET = new Set([
  "saber",
  "archer",
  "lancer",
  "rider",
  "caster",
  "assassin",
  "berserker",
]);

const FGO_INDEX_RARITIES = [
  { id: "5", label: "5★", rarities: [5] as const },
  { id: "4", label: "4★", rarities: [4] as const },
  { id: "3", label: "3★", rarities: [3] as const },
  { id: "1-2", label: "1–2★", rarities: [2, 1, 0] as const },
] as const;

type ServantIndexSortKey = "rarity" | "collection" | "atk" | "hp" | "name";

const SERVANT_INDEX_SORT_OPTIONS: SelectOption[] = [
  { value: "collection", label: "Collection No." },
  { value: "rarity", label: "Rarity" },
  { value: "atk", label: "Max ATK" },
  { value: "hp", label: "Max HP" },
  { value: "name", label: "Name (A–Z)" },
];

type ServantIndexViewMode = "cards" | "compact";

const SERVANT_INDEX_VIEW_OPTIONS: { id: ServantIndexViewMode; label: string }[] = [
  { id: "cards", label: "Cards" },
  { id: "compact", label: "Compact" },
];

function getFgoNaturalLevelCap(rarity: number): number {
  if (rarity >= 5) return 90;
  if (rarity === 4) return 80;
  if (rarity === 3) return 70;
  if (rarity === 2) return 65;
  if (rarity === 1) return 60;
  return 65;
}

const SERVANT_INDEX_PAGE_SIZE = 48;

type ServantSkillItem = FgoSupportServant["skills"][number];
type AppendSkillItem = FgoSupportServant["append_skills"][number];
type NoblePhantasmItem = NonNullable<FgoSupportServant["noble_phantasm"]>;
type CommandCodeItem = FgoSupportServant["command_codes"][number];
type SupportCeItem = NonNullable<FgoSupportServant["ce"]>;

interface LightboxState {
  src: string;
  label: string;
  items?: LightboxItem[];
  initialIndex?: number;
}

/* ===========================
   EXPORTED PROPS
=========================== */

export interface FgoProfileViewProps {
  status: FgoStatus | null;
  profile: FgoNotesResponse | null;
  syncing: boolean;
  onConnect: (input: {
    region: string;
    friendCode: string;
    masterName?: string;
    masterLevel?: number;
  }) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onRefresh: (force?: boolean) => void;
}

/* ===========================
   PURE HELPERS
=========================== */

function formatErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) return err.message.trim();
  if (typeof err === "string" && err.trim()) return err.trim();
  return fallback;
}

function normalizeRegion(raw?: string | null): FgoRegion {
  const up = (raw ?? "NA").trim().toUpperCase();
  if (up === "JP" || up === "CN" || up === "TW" || up === "KR") return up;
  return "NA";
}

function parseRayshiftRegion(input: string): FgoRegion | null {
  const m = input.match(/rayshift\.io\/(na|jp|cn|tw|kr)\b/i);
  if (!m) return null;
  return normalizeRegion(m[1]);
}

function formatClassName(raw: string): string {
  const cleaned = (raw ?? "").trim();
  if (!cleaned) return "Unknown";
  const lower = cleaned.toLowerCase().replace(/[\s_-]+/g, "");
  if (lower.startsWith("unbeast")) return "Unbeast";
  if (lower.startsWith("beast")) return "Beast";
  switch (lower) {
    case "all":
      return "All";
    case "saber":
      return "Saber";
    case "archer":
      return "Archer";
    case "lancer":
      return "Lancer";
    case "rider":
      return "Rider";
    case "caster":
      return "Caster";
    case "assassin":
      return "Assassin";
    case "berserker":
      return "Berserker";
    case "shielder":
      return "Shielder";
    case "ruler":
      return "Ruler";
    case "avenger":
      return "Avenger";
    case "mooncancer":
      return "Moon Cancer";
    case "alterego":
      return "Alter Ego";
    case "foreigner":
      return "Foreigner";
    case "pretender":
      return "Pretender";
    case "extra":
    case "extra1":
      return "Extra I";
    case "extra2":
      return "Extra II";
    case "mix":
    case "any":
      return "All Classes";
    default: {
      if (lower.startsWith("grand") && lower.length > 5) {
        const sub = formatClassName(lower.slice(5));
        return `Grand ${sub}`;
      }
      return cleaned
        .replace(/[_-]+/g, " ")
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .replace(/\b\w/g, (c) => c.toUpperCase());
    }
  }
}

function formatAttribute(raw: string): string {
  const c = (raw ?? "").trim();
  if (!c) return "";
  return c.charAt(0).toUpperCase() + c.slice(1).toLowerCase();
}

function getRarityColor(rarity: number): { cssVar: string; bright: string } {
  if (rarity >= 5) return { cssVar: FGO_GOLD, bright: FGO_GOLD_HEX };
  if (rarity === 4) return { cssVar: FGO_ACCENT, bright: FGO_ACCENT_HEX };
  if (rarity === 3) return { cssVar: "#a9b4c4", bright: "#a9b4c4" };
  return { cssVar: "#b09679", bright: "#b09679" };
}

function getCardPalette(card: string): {
  label: string;
  short: string;
  color: string;
} {
  const k = (card ?? "").trim().toLowerCase();
  if (k.includes("arts") || k === "a") {
    return { label: "Arts", short: "A", color: FGO_ARTS };
  }
  if (k.includes("buster") || k === "b") {
    return { label: "Buster", short: "B", color: FGO_BUSTER };
  }
  if (k.includes("quick") || k === "q") {
    return { label: "Quick", short: "Q", color: FGO_QUICK };
  }
  return { label: card || "Extra", short: "E", color: FGO_EXTRA };
}

function getClassColor(className: string): string {
  const k = (className ?? "").toLowerCase().replace(/[\s_-]+/g, "");
  if (k === "saber" || k === "archer" || k === "lancer") return FGO_ARTS;
  if (k === "rider" || k === "caster" || k === "assassin") return FGO_QUICK;
  if (k === "berserker") return FGO_BUSTER;
  if (
    k === "ruler" ||
    k === "avenger" ||
    k === "alterego" ||
    k === "mooncancer" ||
    k === "foreigner" ||
    k === "pretender" ||
    k === "shielder" ||
    k.startsWith("beast") ||
    k.startsWith("unbeast") ||
    k.startsWith("extra")
  ) {
    return FGO_EXTRA;
  }
  return FGO_ACCENT;
}

function formatResetHms(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

function formatWeeklyReset(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(s / 86400);
  const hrs = Math.floor((s % 86400) / 3600);
  if (days > 0) {
    return `${days}d ${hrs}h`;
  }
  return formatResetHms(s);
}

function formatResetLocalTime(
  targetMs: number,
  includeWeekday: boolean
): string {
  // Snap to the nearest minute so the local wall-clock label stays rock-solid while seconds tick
  const snapped = new Date(Math.round(targetMs / 60000) * 60000);
  const clock = snapped.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  if (!includeWeekday) return `${clock} local`;
  const weekday = snapped.toLocaleDateString(undefined, { weekday: "short" });
  return `${weekday} ${clock}`;
}

function formatUnixShortDate(unixSec: number): string | null {
  if (!unixSec || unixSec <= 0) return null;
  const ms = unixSec > 1_000_000_000_000 ? unixSec : unixSec * 1000;
  const dt = new Date(ms);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function formatEventCountdown(
  endUnix: number,
  nowMs: number
): { label: string; tier: EndgameCountdownTier } {
  if (!endUnix || endUnix <= 0) {
    return { label: "Ongoing", tier: "calm" };
  }
  const endSec = endUnix > 1_000_000_000_000 ? Math.floor(endUnix / 1000) : endUnix;
  const diff = Math.max(0, endSec - Math.floor(nowMs / 1000));
  if (diff <= 0) return { label: "Ending", tier: "critical" };
  const days = Math.floor(diff / 86400);
  const hrs = Math.floor((diff % 86400) / 3600);
  const mins = Math.floor((diff % 3600) / 60);
  const tier: EndgameCountdownTier =
    diff <= 6 * 3600
      ? "critical"
      : diff <= 24 * 3600
      ? "imminent"
      : diff <= 72 * 3600
      ? "soon"
      : "calm";
  if (days > 0) return { label: `Ends in ${days}d ${hrs}h`, tier };
  if (hrs > 0) return { label: `Ends in ${hrs}h ${mins}m`, tier };
  return { label: `Ends in ${Math.max(1, mins)}m`, tier };
}

function formatStartsIn(
  startUnix: number,
  fallbackSecs: number,
  elapsedSinceFetch: number,
  nowMs: number
): string {
  let diff = 0;
  if (startUnix > 0) {
    const startSec =
      startUnix > 1_000_000_000_000 ? Math.floor(startUnix / 1000) : startUnix;
    diff = Math.max(0, startSec - Math.floor(nowMs / 1000));
  } else if (fallbackSecs > 0) {
    diff = Math.max(0, fallbackSecs - elapsedSinceFetch);
  }
  if (diff <= 0) return "Starting soon";
  const days = Math.floor(diff / 86400);
  const hrs = Math.floor((diff % 86400) / 3600);
  const mins = Math.floor((diff % 3600) / 60);
  if (days > 0) return `Starts in ${days}d ${hrs}h`;
  if (hrs > 0) return `Starts in ${hrs}h ${mins}m`;
  return `Starts in ${Math.max(1, mins)}m`;
}

/** Isolated 1-second leaf clock for Daily / Weekly server reset timers. */
const LiveFgoResetValue = memo(function LiveFgoResetValue({
  initialSecs,
  periodSecs,
  fetchedAnchorMs,
  mode,
}: {
  initialSecs: number;
  periodSecs: number;
  fetchedAnchorMs: number;
  mode: "daily" | "weekly";
}) {
  const nowMs = useLiveSecondClock(true);
  const elapsedSinceFetch = Math.max(
    0,
    Math.floor((nowMs - fetchedAnchorMs) / 1000)
  );
  const left =
    initialSecs > 0
      ? (((initialSecs - elapsedSinceFetch) % periodSecs) + periodSecs) %
        periodSecs
      : 0;
  const resetText =
    mode === "daily" ? formatResetHms(left) : formatWeeklyReset(left);
  const localText =
    left > 0
      ? formatResetLocalTime(nowMs + left * 1000, mode === "weekly")
      : null;

  return (
    <>
      <div className="font-display mt-1 text-[21px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
        <RollingCounter value={resetText} />
      </div>
      {localText && (
        <div className="tabular-nums-ui mt-0.5 text-[10.5px] text-[var(--text-subtle)]">
          {localText}
        </div>
      )}
    </>
  );
});

/** Isolated 1-second leaf clock for live event ending & upcoming start countdowns. */
const LiveFgoEventCountdown = memo(function LiveFgoEventCountdown({
  endedAt = 0,
  startedAt = 0,
  startsInSecs = 0,
  fetchedAnchorMs = 0,
  variant = "ending",
}: {
  endedAt?: number;
  startedAt?: number;
  startsInSecs?: number;
  fetchedAnchorMs?: number;
  variant?: "ending" | "upcoming";
}) {
  const nowMs = useLiveSecondClock(true);
  if (variant === "upcoming") {
    const elapsedSinceFetch =
      fetchedAnchorMs > 0
        ? Math.max(0, Math.floor((nowMs - fetchedAnchorMs) / 1000))
        : 0;
    return (
      <span
        className="tabular-nums-ui text-[11px] font-medium"
        style={{ color: FGO_EXTRA }}
      >
        <RollingCounter
          value={formatStartsIn(
            startedAt,
            startsInSecs,
            elapsedSinceFetch,
            nowMs
          )}
        />
      </span>
    );
  }
  const cd = formatEventCountdown(endedAt, nowMs);
  return <EndgameResetPill label={cd.label} tier={cd.tier} />;
});

function getFeaturedServant(decks: FgoSupportDeck[]): FgoSupportServant | null {
  if (!decks.length) return null;
  const allServants = decks.flatMap((d) => d.servants);
  if (!allServants.length) return null;
  const allSlot = decks[0]?.servants.find(
    (s) => s.slot_class.trim().toLowerCase() === "all"
  );
  if (allSlot) return allSlot;
  return allServants.reduce((best, cur) => {
    if (cur.level !== best.level) return cur.level > best.level ? cur : best;
    if (cur.rarity !== best.rarity) return cur.rarity > best.rarity ? cur : best;
    return cur.atk > best.atk ? cur : best;
  }, allServants[0]);
}

function formatSkillLevels(levels: number[]): string {
  if (!levels || levels.length === 0) return "—";
  return levels.slice(0, 3).join(" / ");
}

function formatSkillLevelsCompact(levels: number[]): string {
  if (!levels || levels.length === 0) return "—";
  return levels.slice(0, 3).join("/");
}

function getSupportServantKey(deckKey: string, sv: FgoSupportServant): string {
  return `${deckKey}:${sv.slot_index}:${sv.servant_id}`;
}

function formatSlotShortLabel(slotClass: string, fallbackClass?: string): string {
  const raw = (slotClass || fallbackClass || "").trim();
  if (!raw) return "Extra";
  const lower = raw.toLowerCase().replace(/[\s_-]+/g, "");
  if (lower === "extra" || lower === "extra1") return "Extra";
  if (lower === "extra2") return "Extra II";
  return formatClassName(raw);
}

interface DeckInvestmentSummary {
  count: number;
  avgLv: number;
  grailed: number;
  np5: number;
  maxedSkills: number;
  engravedCcs: number;
  mlbCes: number;
}

function computeDeckInvestment(
  servants: FgoSupportServant[]
): DeckInvestmentSummary | null {
  if (!servants.length) return null;
  const totalLv = servants.reduce((sum, sv) => sum + (sv.level || 0), 0);
  const avgLv = totalLv / servants.length;
  const grailed = servants.filter(
    (sv) => sv.level > getFgoNaturalLevelCap(sv.rarity)
  ).length;
  const np5 = servants.filter((sv) => sv.np_level >= 5).length;
  const maxedSkills = servants.filter(
    (sv) =>
      sv.skill_levels.length >= 3 &&
      sv.skill_levels.slice(0, 3).every((lv) => lv >= 10)
  ).length;
  const engravedCcs = servants.reduce(
    (sum, sv) => sum + (sv.command_codes?.length ?? 0),
    0
  );
  const mlbCes = servants.filter((sv) => Boolean(sv.ce?.mlb)).length;
  return {
    count: servants.length,
    avgLv,
    grailed,
    np5,
    maxedSkills,
    engravedCcs,
    mlbCes,
  };
}

// Module-level caches so returning from Saint Graph Build Studio to the 475+ Servant Index is instant
const fgoServantIndexCache = new Map<string, FgoServantIndexEntry[]>();
const fgoServantDossierCache = new Map<string, FgoServantDossier>();

interface ServantIndexFilterState {
  query: string;
  selectedRarities: string[];
  selectedClasses: string[];
  sortBy: ServantIndexSortKey;
  viewMode: ServantIndexViewMode;
  indexPage: number;
}

type FgoStudioState =
  | {
      mode: "support";
      deckKey: string;
      index: number;
      returnTab: FgoSubTab;
    }
  | {
      mode: "compendium";
      list: FgoServantIndexEntry[];
      index: number;
      returnTab: "index";
    };

function getAscensionGallery(
  urls: string[],
  fallbackPortrait?: string | null,
  fallbackFace?: string | null
): { label: string; shortLabel: string; url: string }[] {
  const valid = (urls ?? []).filter((u) => Boolean(u && u.trim()));
  if (valid.length > 0) {
    return valid.map((url, idx) => ({
      label: idx === 3 ? "Final Ascension" : `Stage ${idx + 1}`,
      shortLabel: idx === 3 ? "Final" : `${idx + 1}`,
      url,
    }));
  }
  const single = fallbackPortrait || fallbackFace;
  if (single) {
    return [{ label: "Portrait", shortLabel: "1", url: single }];
  }
  return [];
}

function mapCommandCodesToCards(
  cards: string[],
  codes: CommandCodeItem[]
): Map<number, CommandCodeItem> {
  const map = new Map<number, CommandCodeItem>();
  if (!codes || codes.length === 0) return map;
  const looksOneBased =
    codes.every((c) => c.card_index >= 1) &&
    codes.some((c) => c.card_index === cards.length);
  for (const cc of codes) {
    const idx = looksOneBased ? cc.card_index - 1 : cc.card_index;
    if (idx >= 0 && idx < cards.length) {
      map.set(idx, cc);
    }
  }
  return map;
}

const FGO_TEXT_FIXES: readonly [RegExp, string][] = [
  [/Odile Call/gi, "Ordeal Call"],
  [/Audile Call/gi, "Ordeal Call"],
  [/\bfree quests\b/gi, "Free Quests"],
  [/\bfree quest\b/gi, "Free Quest"],
  [/\bmaster missions\b/gi, "Master Missions"],
  [/\bmaster mission\b/gi, "Master Mission"],
  [/\bcraft essence\b/gi, "Craft Essence"],
  [/\bsaint quartz\b/gi, "Saint Quartz"],
  [/\b(?:disabled|invalid)\s+for\s+1\s+horse\b/gi, "disabled if only 1 Servant"],
  [/\bfor\s+1\s+horse\b/gi, "if only 1 Servant"],
  [/\b1\s+horse\b/gi, "1 Servant"],
  [/\banti-(?:military|army|team)\s+treasure\b/gi, "Anti-Army Noble Phantasm"],
  [/\banti-personnel\s+treasure\b/gi, "Anti-Unit Noble Phantasm"],
  [/\banti-fortress\s+treasure\b/gi, "Anti-Fortress Noble Phantasm"],
  [/\banti-world\s+treasure\b/gi, "Anti-World Noble Phantasm"],
  [/\btreasure\s+(?:phantom|tool)\b/gi, "Noble Phantasm"],
  [/\btreasure\s+power\b/gi, "NP Strength"],
  [/\btreasure\s+gauge\b/gi, "NP Gauge"],
  [/\bnoble\s+phantasm\b/gi, "Noble Phantasm"],
  [/\bspecial\s+attack\s+attack\b/gi, "Special ATK"],
  [/\bspecial\s+attack\b/gi, "Special ATK"],
  [/\[(?:Disadvantages?|Demerit)\]/gi, "(Demerit)"],
  [
    /\[(?:(?:At\s+the\s+|During\s+the\s+)?Time\s+of\s+the\s+|(?:At\s+the\s+|During\s+the\s+)?)?(?:first\s+and\s+second\s+comings?|1st\s+and\s+2nd\s+Ascensions?)\]/gi,
    "[Ascension 1–2]",
  ],
  [
    /\[(?:(?:At\s+the\s+|During\s+the\s+)?Time\s+of\s+the\s+|(?:At\s+the\s+|During\s+the\s+)?)?(?:Third|3rd)\s+(?:Ascension|coming)\]/gi,
    "[Ascension 3]",
  ],
  [
    /\[(?:(?:At\s+the\s+|During\s+the\s+)?Time\s+of\s+the\s+)?First\s+(?:Ascension|coming)\]/gi,
    "[Ascension 1]",
  ],
  [
    /\[(?:(?:At\s+the\s+|During\s+the\s+)?Time\s+of\s+the\s+)?Second\s+(?:Ascension|coming)\]/gi,
    "[Ascension 2]",
  ],
];

function sanitizeFgoText(raw?: string | null): string {
  let out = (raw ?? "")
    .replace(/\u00a0/g, " ")
    .replace(/〔/g, "[")
    .replace(/〕/g, "]")
    .replace(/【/g, "[")
    .replace(/】/g, "]")
    .trim();
  if (!out) return "";
  for (const [re, rep] of FGO_TEXT_FIXES) {
    out = out.replace(re, rep);
  }
  return out.replace(/[ \t]{2,}/g, " ").trim();
}

const FGO_SMALL_WORDS = new Set([
  "a",
  "an",
  "and",
  "as",
  "at",
  "by",
  "de",
  "del",
  "der",
  "du",
  "for",
  "from",
  "in",
  "la",
  "le",
  "no",
  "nor",
  "of",
  "on",
  "or",
  "per",
  "the",
  "to",
  "van",
  "von",
  "vs",
  "vs.",
  "with",
]);

const FGO_ROMAN_OR_RANK_RE =
  /^(?:I|II|III|IV|V|VI|VII|VIII|IX|X|EX|NP|HP|ATK|DEF|CE|CC|[A-E][+\-~A-E]*)$/;

function titleCaseFgoSegment(seg: string, forceCap: boolean): string {
  if (!seg) return seg;
  const bare = seg.replace(/^[^A-Za-z0-9+~-]+|[^A-Za-z0-9+~-]+$/g, "");
  if (FGO_ROMAN_OR_RANK_RE.test(bare)) return seg;
  // Preserve intentional internal capitals (e.g. McCoy, BB, PhantasmalOS)
  if (/[A-Z]/.test(seg.slice(1))) return seg;

  const alphaIdx = seg.search(/[A-Za-z]/);
  if (alphaIdx === -1) return seg;
  const prefix = seg.slice(0, alphaIdx);
  const rest = seg.slice(alphaIdx);
  const coreLower = rest.toLowerCase().replace(/[^a-z0-9.]+$/g, "");
  if (!forceCap && FGO_SMALL_WORDS.has(coreLower)) return seg;
  if (/^[a-z]/.test(rest)) {
    return `${prefix}${rest.charAt(0).toUpperCase()}${rest.slice(1)}`;
  }
  return seg;
}

function sanitizeFgoName(raw?: string | null): string {
  const cleaned = sanitizeFgoText(raw);
  if (!cleaned) return "";
  // Don't touch untranslated CJK strings
  if (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(cleaned)) return cleaned;

  const words = cleaned.split(/\s+/);
  let forceNext = true;
  const out = words.map((word, idx) => {
    const forceCap = forceNext || idx === 0 || idx === words.length - 1;
    let formatted: string;
    if (word.includes("-") && !FGO_ROMAN_OR_RANK_RE.test(word)) {
      formatted = word
        .split("-")
        .map((part, pIdx) => titleCaseFgoSegment(part, forceCap || pIdx > 0))
        .join("-");
    } else if (word.includes("/") && !FGO_ROMAN_OR_RANK_RE.test(word)) {
      formatted = word
        .split("/")
        .map((part) => titleCaseFgoSegment(part, true))
        .join("/");
    } else {
      formatted = titleCaseFgoSegment(word, forceCap);
    }
    forceNext = /[:—–-]$/.test(word);
    return formatted;
  });

  return out.join(" ");
}

const APPEND_EXTRA_VALS = [30, 32, 34, 36, 38, 40, 42, 44, 46, 50];
const APPEND_NP_VALS = [10, 11, 12, 13, 14, 15, 16, 17, 18, 20];
const APPEND_ATK_VALS = [20, 21, 22, 23, 24, 25, 26, 27, 28, 30];

function sanitizeAppendDetail(
  raw?: string | null,
  appendName?: string,
  level?: number
): string {
  let text = raw ?? "";
  if (text.includes("{{")) {
    const lowerName = (appendName ?? "").toLowerCase();
    const lvIdx =
      level && level >= 1 && level <= 10 ? Math.round(level) - 1 : -1;

    text = text.replace(/\{\{([^}]+)\}\}(%?)/g, (_m, token: string, pct: string) => {
      const parts = token.split(":").map((s) => s.trim());
      const mod = parts[2] ?? "";
      const suffix = pct || "%";
      if (mod === "y" || lowerName.includes("magical") || lowerName.includes("load")) {
        return lvIdx >= 0
          ? `${APPEND_NP_VALS[lvIdx]}${suffix}`
          : `10–20${suffix}`;
      }
      if (lowerName.includes("extra attack")) {
        return lvIdx >= 0
          ? `${APPEND_EXTRA_VALS[lvIdx]}${suffix}`
          : `30–50${suffix}`;
      }
      if (mod === "m") {
        return lvIdx >= 0
          ? `${APPEND_ATK_VALS[lvIdx]}${suffix}`
          : `20–30${suffix}`;
      }
      return "";
    });
    // Strip any malformed leftover braces
    text = text.replace(/\{\{[^}]*\}?\}?/g, "");
  }
  return sanitizeFgoText(text);
}

interface ParsedEffectLine {
  kind: "section" | "bullet";
  text: string;
  notes: string[];
  stages?: number[];
}

const ASCENSION_SECTION_RE =
  /^(?:(?:ascension|stage)\s+(?:[1-4](?:\s*[-–~,/&]\s*[1-4])*|final)|(?:1st|2nd|3rd|4th|first|second|third|final)(?:\s*(?:&|and|[-–/])\s*(?:1st|2nd|3rd|4th|first|second|third|final))*\s+(?:ascension|stage))$/i;

function isAscensionSectionBracket(inner: string): boolean {
  return ASCENSION_SECTION_RE.test(inner.trim());
}

function parseAscensionStages(label: string): number[] {
  const lower = label.toLowerCase();
  const stages = new Set<number>();
  const rangeMatch = lower.match(/([1-4])\s*[-–~]\s*([1-4])/);
  if (rangeMatch) {
    const a = Number(rangeMatch[1]);
    const b = Number(rangeMatch[2]);
    for (let s = Math.min(a, b); s <= Math.max(a, b); s++) stages.add(s);
  }
  if (/\b(?:1st|first|1)\b/.test(lower)) stages.add(1);
  if (/\b(?:2nd|second|2)\b/.test(lower)) stages.add(2);
  if (/\b(?:3rd|third|3)\b/.test(lower)) stages.add(3);
  if (/\b(?:4th|final|4)\b/.test(lower)) stages.add(4);
  return Array.from(stages).sort((a, b) => a - b);
}

function splitAtTopLevelDelimiters(input: string): string[] {
  const parts: string[] = [];
  let current = "";
  let parenDepth = 0;
  let bracketDepth = 0;
  let angleDepth = 0;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "(") parenDepth++;
    else if (ch === ")" && parenDepth > 0) parenDepth--;
    else if (ch === "[") bracketDepth++;
    else if (ch === "]" && bracketDepth > 0) bracketDepth--;
    else if (ch === "<") angleDepth++;
    else if (ch === ">" && angleDepth > 0) angleDepth--;

    if (parenDepth === 0 && bracketDepth === 0 && angleDepth === 0) {
      const rest = input.slice(i);
      const sepMatch = rest.match(/^(?:\s+(?:&|\+|＋)\s+|;\s+)/);
      if (sepMatch) {
        if (current.trim()) parts.push(current.trim());
        current = "";
        i += sepMatch[0].length - 1;
        continue;
      }
      if (
        ch === "." &&
        i + 2 < input.length &&
        input[i + 1] === " " &&
        /[A-Z[]/.test(input[i + 2])
      ) {
        const tailWord = current.slice(-5);
        if (!/(?:^|\s)(?:Lv|No|Dr|Mr|Ms|St|vs|etc)$/i.test(tailWord)) {
          if (current.trim()) parts.push(current.trim());
          current = "";
          i += 1;
          continue;
        }
      }
    }
    current += ch;
  }

  if (current.trim()) parts.push(current.trim());
  return parts;
}

function splitAscensionSectionBrackets(segment: string): string[] {
  const out: string[] = [];
  let cursor = 0;
  let lastSplit = 0;

  while (cursor < segment.length) {
    const open = segment.indexOf("[", cursor);
    if (open === -1) break;
    const close = segment.indexOf("]", open + 1);
    if (close === -1) break;
    const inner = segment.slice(open + 1, close);
    if (isAscensionSectionBracket(inner)) {
      const before = segment.slice(lastSplit, open).trim();
      if (before) out.push(before);
      out.push(segment.slice(open, close + 1).trim());
      lastSplit = close + 1;
    }
    cursor = close + 1;
  }

  const tail = segment.slice(lastSplit).trim();
  if (tail) out.push(tail);
  return out;
}

function parseFgoEffectLines(raw: string): ParsedEffectLine[] {
  const normalized = sanitizeFgoText((raw ?? "").replace(/\r\n?/g, "\n"));
  if (!normalized) return [];

  const rawSegments = normalized
    .split("\n")
    .flatMap((line) => splitAscensionSectionBrackets(line.replace(/[ \t]+/g, " ").trim()))
    .flatMap((seg) => {
      const m = seg.match(/^\[([^\]]+)\]$/);
      if (m && isAscensionSectionBracket(m[1])) return [seg];
      return splitAtTopLevelDelimiters(seg);
    });

  const parsed: ParsedEffectLine[] = [];

  for (const seg of rawSegments) {
    let working = seg.trim();
    if (!working) continue;

    // Dedicated Ascension/Stage section header
    const exactSection = working.match(/^\[([^\]]+)\]$/);
    if (exactSection && isAscensionSectionBracket(exactSection[1])) {
      const label = exactSection[1].trim();
      parsed.push({
        kind: "section",
        text: label,
        notes: [],
        stages: parseAscensionStages(label),
      });
      continue;
    }

    const notes: string[] = [];
    working = working
      .replace(/<([^<>]+)>/g, (_m, inner: string) => {
        const cleaned = inner.trim();
        if (cleaned) notes.push(cleaned);
        return "";
      })
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([.,;:])/g, "$1")
      .trim();

    if (working && /^[a-z]/.test(working)) {
      working = working.charAt(0).toUpperCase() + working.slice(1);
    }
    working = working.replace(/\.$/, "").trim();

    if (working || notes.length > 0) {
      parsed.push({
        kind: "bullet",
        text: working,
        notes,
      });
    }
  }

  return parsed;
}

function summarizeFgoEffect(raw: string): string {
  const lines = parseFgoEffectLines(raw);
  if (lines.length === 0) return "";
  const parts: string[] = [];
  let pendingSection = "";
  for (const line of lines) {
    if (line.kind === "section") {
      pendingSection = `[${line.text}] `;
      continue;
    }
    const suffix = line.notes.length > 0 ? ` (${line.notes.join(", ")})` : "";
    parts.push(`${pendingSection}${line.text}${suffix}`);
    pendingSection = "";
  }
  return parts.join(" · ");
}

function summarizeCardDeck(cards: string[]): string {
  let b = 0;
  let a = 0;
  let q = 0;
  for (const c of cards) {
    const k = (c ?? "").trim().toLowerCase();
    if (k.includes("buster") || k === "b") b++;
    else if (k.includes("arts") || k === "a") a++;
    else if (k.includes("quick") || k === "q") q++;
  }
  const parts: string[] = [];
  if (q > 0) parts.push(`${q}Q`);
  if (a > 0) parts.push(`${a}A`);
  if (b > 0) parts.push(`${b}B`);
  return parts.join(" · ");
}

function readMissionChecklist(storageKey: string): number[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is number => typeof v === "number");
  } catch {
    return [];
  }
}

function writeMissionChecklist(storageKey: string, ids: number[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(ids));
  } catch {
    // ignore storage quota errors
  }
}

/* ===========================
   1. CHALDEA LINK CARD
=========================== */

function ChaldeaLinkCard({
  initialRegion,
  initialFriendCode,
  initialMasterName,
  initialMasterLevel,
  isEditing,
  onCancel,
  onConnect,
}: {
  initialRegion?: string;
  initialFriendCode?: string;
  initialMasterName?: string;
  initialMasterLevel?: number;
  isEditing?: boolean;
  onCancel?: () => void;
  onConnect: FgoProfileViewProps["onConnect"];
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const [region, setRegion] = useState<FgoRegion>(() =>
    normalizeRegion(initialRegion)
  );
  const [friendCode, setFriendCode] = useState(initialFriendCode ?? "");
  const [masterName, setMasterName] = useState(initialMasterName ?? "");
  const [masterLevel, setMasterLevel] = useState(
    initialMasterLevel && initialMasterLevel > 0
      ? String(initialMasterLevel)
      : ""
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isRayshiftRegion = region === "NA" || region === "JP";

  const handleFriendCodeChange = (next: string) => {
    setFriendCode(next);
    setError(null);
    const detected = parseRayshiftRegion(next);
    if (detected) {
      setRegion(detected);
    }
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        toast.info("Your clipboard is empty");
        return;
      }
      handleFriendCodeChange(text.trim());
    } catch {
      toast.error("Could not read clipboard");
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = friendCode.trim();
    if (!trimmed) {
      setError("Enter your 9-digit Friend Code or paste a Rayshift.io profile URL.");
      return;
    }

    const parsedLevel = masterLevel.trim()
      ? Number.parseInt(masterLevel.trim(), 10)
      : undefined;
    if (
      parsedLevel !== undefined &&
      (Number.isNaN(parsedLevel) || parsedLevel < 1 || parsedLevel > 200)
    ) {
      setError("Master Level should be a number between 1 and 200.");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onConnect({
        region,
        friendCode: trimmed,
        masterName: masterName.trim() || undefined,
        masterLevel: parsedLevel,
      });
      onCancel?.();
    } catch (err) {
      setError(formatErrorMessage(err, "Could not link Chaldea profile."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      className={cn(
        "surface-card-lifted relative overflow-hidden rounded-xl border-white/[0.06]",
        showDitherTextures && "surface-dot-grid"
      )}
    >
      {/* Subtle Chaldea sapphire wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: showDitherTextures
            ? "radial-gradient(520px 240px at 8% 0%, rgba(134, 160, 212, 0.14), transparent 72%)"
            : "radial-gradient(520px 240px at 8% 0%, rgba(134, 160, 212, 0.11), transparent 70%), linear-gradient(180deg, rgba(255, 248, 235, 0.024) 0%, transparent 48%)",
        }}
      />
      <ProfileDitherOverlay
        className="right-0 top-0 h-32 w-56 max-w-[65%] opacity-[0.34]"
        style={{
          maskImage: CORNER_DITHER_TR_MASK,
          WebkitMaskImage: CORNER_DITHER_TR_MASK,
          backgroundPosition: "48px 112px",
        }}
      />

      <div className="relative z-10 border-b border-[var(--border-hairline)] px-5 py-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
              style={{
                color: FGO_ACCENT,
                backgroundColor:
                  "color-mix(in srgb, var(--fgo-accent, #86a0d4) 15%, transparent)",
              }}
            >
              <GameEnergyIcon gameId="FateGrandOrder" className="h-4 w-4" />
            </span>
            <h2 className="font-display text-[17px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
              {isEditing
                ? "Update Chaldea Master link"
                : "Link your Fate/Grand Order profile"}
            </h2>
          </div>
          <p className="mt-1.5 max-w-2xl text-[12.5px] leading-relaxed text-[var(--text-muted)]">
            Track server reset timers, active events, weekly Master
            Missions, your public Rayshift.io Support Setup, and the full Atlas Academy
            Servant index — completely read-only with no login, cookies, or transfer codes.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openProfileExternal("https://rayshift.io/lookup")}
            className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <span>Open Rayshift Lookup</span>
            <ExternalLink aria-hidden="true" className="h-3 w-3" />
          </button>
          {isEditing && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Cancel editing link"
              className="btn-press inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="relative z-10 p-5 space-y-4">
        {/* Server Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
              Server region
            </div>
            <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
              {isRayshiftRegion
                ? "Rayshift.io auto-syncs your Support Decks, Master Name, and Level on NA & JP."
                : `${region} uses Atlas Academy live events & Servant data with manual AP and Master tracking.`}
            </div>
          </div>
          <SegmentedControl
            value={region}
            options={FGO_REGION_OPTIONS}
            onChange={setRegion}
            variant="primary"
            size="sm"
          />
        </div>

        {/* Friend Code / Rayshift URL Input */}
        <div className="space-y-1.5">
          <label
            htmlFor="fgo-friend-code-input"
            className="block text-[12px] font-medium text-[var(--text-secondary)]"
          >
            Friend Code or Rayshift URL
          </label>
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <input
              id="fgo-friend-code-input"
              type="text"
              value={friendCode}
              onChange={(e) => handleFriendCodeChange(e.target.value)}
              placeholder="031,902,622 or https://rayshift.io/na/031902622"
              className="font-mono-tech h-9 flex-1 min-w-[220px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] focus:border-[var(--border-strong)]"
            />
            <button
              type="button"
              onClick={handlePaste}
              title="Paste from clipboard"
              className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <ClipboardPaste aria-hidden="true" className="h-3.5 w-3.5" />
              <span>Paste</span>
            </button>
          </div>
        </div>

        {/* Optional Master Name & Level */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2 space-y-1.5">
            <label
              htmlFor="fgo-master-name-input"
              className="block text-[12px] font-medium text-[var(--text-secondary)]"
            >
              Master name{" "}
              <span className="font-normal text-[var(--text-subtle)]">
                ({isRayshiftRegion ? "optional — auto-filled via Rayshift" : "optional"})
              </span>
            </label>
            <input
              id="fgo-master-name-input"
              type="text"
              value={masterName}
              onChange={(e) => setMasterName(e.target.value)}
              placeholder="e.g. Fujimaru"
              className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] focus:border-[var(--border-strong)]"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="fgo-master-level-input"
              className="block text-[12px] font-medium text-[var(--text-secondary)]"
            >
              Master level{" "}
              <span className="font-normal text-[var(--text-subtle)]">(optional)</span>
            </label>
            <input
              id="fgo-master-level-input"
              type="number"
              min={1}
              max={200}
              value={masterLevel}
              onChange={(e) => setMasterLevel(e.target.value)}
              placeholder="e.g. 160"
              className="tabular-nums-ui h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] focus:border-[var(--border-strong)]"
            />
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-[12px] text-[var(--danger-text)]">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-3.5">
          <div className="flex items-center gap-2 text-[11.5px] text-[var(--text-muted)]">
            <Info aria-hidden="true" className="h-3.5 w-3.5 shrink-0 opacity-80" />
            <span>
              Not seeing your Support Setup on NA/JP? Run a quick public lookup on
              Rayshift.io once so your Friend Code is indexed.
            </span>
          </div>

          <motion.button
            type="submit"
            whileTap={enableAnimations ? { scale: 0.97 } : undefined}
            transition={snappySpring}
            disabled={submitting || !friendCode.trim()}
            className="btn-tactile inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[12.5px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
          >
            {submitting ? (
              <PixelLoader variant="verifying" size={13} />
            ) : (
              <Link2 aria-hidden="true" className="h-3.5 w-3.5" />
            )}
            <span>
              {submitting
                ? "Linking Chaldea…"
                : isEditing
                ? "Save Chaldea Link"
                : "Link Chaldea Profile"}
            </span>
          </motion.button>
        </div>
      </form>
    </section>
  );
}

/* ===========================
   2. SHARED SERVANT INSPECTOR PRIMITIVES
=========================== */

type InspectorSubTab = "kit" | "passives" | "equipment";

function matchesActiveAscension(
  stages: number[] | undefined,
  activeStageIdx: number | undefined
): boolean {
  if (!stages || stages.length === 0 || activeStageIdx === undefined) return false;
  const rawStage = activeStageIdx + 1; // 1..4
  if (stages.includes(4)) {
    return stages.includes(rawStage);
  }
  // In FGO, Final Ascension (4) shares Stage 3's battle sprite & Ascension-split kit
  const effectiveStage = Math.min(rawStage, 3);
  return stages.includes(effectiveStage);
}

function ParsedEffectList({
  detail,
  dotColor,
  compact = false,
  activeStageIdx,
}: {
  detail: string;
  dotColor?: string;
  compact?: boolean;
  activeStageIdx?: number;
}) {
  const lines = useMemo(() => parseFgoEffectLines(detail), [detail]);
  if (lines.length === 0) return null;

  const hasSectionHeaders = lines.some((l) => l.kind === "section");
  const accent = dotColor ?? FGO_ACCENT;

  let currentSectionActive: boolean | null = null;

  return (
    <ul className={cn("m-0 list-none p-0", compact ? "space-y-1" : "space-y-1.5")}>
      {lines.map((line, idx) => {
        if (line.kind === "section") {
          const isActive =
            activeStageIdx !== undefined
              ? matchesActiveAscension(line.stages, activeStageIdx)
              : true;
          currentSectionActive = isActive;

          return (
            <li
              key={`sec-${idx}-${line.text}`}
              className={cn(
                "flex items-center gap-1.5 leading-none",
                idx > 0 ? (compact ? "pt-1.5" : "pt-2") : "",
                compact ? "text-[10px]" : "text-[10.5px]"
              )}
            >
              <span
                className={cn(
                  "font-semibold uppercase tracking-[0.06em]",
                  isActive ? "" : "text-[var(--text-subtle)]"
                )}
                style={isActive ? { color: accent } : undefined}
              >
                {line.text}
              </span>
              {hasSectionHeaders && activeStageIdx !== undefined && isActive && (
                <span
                  aria-hidden="true"
                  className="h-1 w-1 rounded-full"
                  style={{ backgroundColor: accent }}
                />
              )}
            </li>
          );
        }

        const dimmed =
          hasSectionHeaders &&
          activeStageIdx !== undefined &&
          currentSectionActive === false;

        return (
          <li
            key={`bul-${idx}-${line.text.slice(0, 24)}`}
            className={cn(
              "flex items-start gap-2 leading-snug transition-opacity duration-150",
              compact
                ? "text-[11px] text-[var(--text-muted)]"
                : "text-[12px] text-[var(--text-secondary)]",
              dimmed && "opacity-55"
            )}
          >
            <span
              aria-hidden="true"
              className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full opacity-75"
              style={{ backgroundColor: dotColor ?? "var(--text-subtle)" }}
            />
            <span className="min-w-0 flex-1">
              <span>{line.text}</span>
              {line.notes.length > 0 && (
                <span className="ml-1 text-[11px] text-[var(--text-subtle)]">
                  ({line.notes.join(" · ")})
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function MultiplierDisclosure({
  multipliers,
  accentColor,
  activeLevel,
  showActiveLevel = false,
  resetKey,
}: {
  multipliers?: FgoMultiplierRow[];
  accentColor: string;
  activeLevel?: number;
  showActiveLevel?: boolean;
  resetKey?: string | number;
}) {
  const { enableAnimations } = useVisualPrefs();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [resetKey]);

  const groups = useMemo(() => {
    if (!multipliers || multipliers.length === 0) return [];
    const byScaling = new Map<string, FgoMultiplierRow[]>();
    for (const row of multipliers) {
      if (!row.values || row.values.length === 0) continue;
      const key = row.scaling || "lv";
      const list = byScaling.get(key) ?? [];
      list.push(row);
      byScaling.set(key, list);
    }
    const order = ["np", "oc", "lv"];
    return Array.from(byScaling.entries()).sort((a, b) => {
      const ia = order.indexOf(a[0]);
      const ib = order.indexOf(b[0]);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  }, [multipliers]);

  if (groups.length === 0) return null;

  return (
    <div className="pt-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="btn-press inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
      >
        <span>Multipliers</span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "h-3 w-3 text-[var(--text-subtle)]",
            enableAnimations ? "transition-transform duration-150" : "transition-none",
            open && "rotate-180 text-[var(--text-secondary)]"
          )}
        />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={enableAnimations ? { height: 0, opacity: 0 } : false}
            animate={{ height: "auto", opacity: 1 }}
            exit={enableAnimations ? { height: 0, opacity: 0 } : undefined}
            transition={
              enableAnimations
                ? { duration: 0.15, ease: [0.22, 1, 0.36, 1] }
                : instantTransition
            }
            className="overflow-hidden"
          >
            <div className="mt-1.5 space-y-2">
              {groups.map(([scaling, rows]) => {
                const maxCols = Math.max(...rows.map((r) => r.values.length));
                const colHeaders = Array.from({ length: maxCols }, (_, i) => {
                  if (scaling === "np") return `NP${i + 1}`;
                  if (scaling === "oc") return `${(i + 1) * 100}%`;
                  return `${i + 1}`;
                });
                const activeColIdx =
                  showActiveLevel &&
                  activeLevel &&
                  activeLevel > 0 &&
                  (scaling === "lv" || scaling === "np")
                    ? Math.min(activeLevel, maxCols) - 1
                    : -1;
                const rowHeaderLabel =
                  scaling === "oc" ? "Overcharge" : scaling === "np" ? "NP Lv." : "Lv.";

                return (
                  <div
                    key={scaling}
                    className="overflow-x-auto rounded-lg bg-[var(--bg-recessed)]/75 ring-1 ring-[var(--border-hairline)]"
                  >
                    <table className="w-full border-collapse text-left tabular-nums-ui text-[10.5px]">
                      <thead>
                        <tr className="border-b border-[var(--border-hairline)] text-[var(--text-subtle)]">
                          <th className="whitespace-nowrap px-2.5 py-1 font-medium">
                            {rowHeaderLabel}
                          </th>
                          {colHeaders.map((h, colIdx) => {
                            const isActiveCol = colIdx === activeColIdx;
                            return (
                              <th
                                key={h}
                                className={cn(
                                  "whitespace-nowrap px-1.5 py-1 text-center font-medium",
                                  isActiveCol && "font-semibold"
                                )}
                                style={
                                  isActiveCol
                                    ? {
                                        color: accentColor,
                                        backgroundColor: `color-mix(in srgb, ${accentColor} 14%, transparent)`,
                                      }
                                    : undefined
                                }
                              >
                                {h}
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-hairline)]/60">
                        {rows.map((row, rIdx) => (
                          <tr key={`${row.label}-${rIdx}`}>
                            <td className="whitespace-nowrap px-2.5 py-1 font-medium text-[var(--text-secondary)]">
                              {sanitizeFgoName(row.label)}
                            </td>
                            {colHeaders.map((_, colIdx) => {
                              const isActiveCol = colIdx === activeColIdx;
                              const val = row.values[colIdx] ?? "—";
                              return (
                                <td
                                  key={colIdx}
                                  className={cn(
                                    "whitespace-nowrap px-1.5 py-1 text-center",
                                    isActiveCol
                                      ? "font-semibold"
                                      : "text-[var(--text-muted)]"
                                  )}
                                  style={
                                    isActiveCol
                                      ? {
                                          color: accentColor,
                                          backgroundColor: `color-mix(in srgb, ${accentColor} 12%, transparent)`,
                                        }
                                      : undefined
                                  }
                                >
                                  {val}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function CommandDeckStrip({
  cards,
  commandCodes,
  onInspectCodes,
}: {
  cards: string[];
  commandCodes?: CommandCodeItem[];
  onInspectCodes?: () => void;
}) {
  const codeMap = useMemo(
    () => mapCommandCodesToCards(cards, commandCodes ?? []),
    [cards, commandCodes]
  );
  const deckRatio = useMemo(() => summarizeCardDeck(cards), [cards]);

  if (!cards || cards.length === 0) return null;

  const engravedCount = commandCodes?.length ?? 0;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[var(--text-muted)]">
          Command deck
        </span>
        {deckRatio && (
          <span className="tabular-nums-ui text-[10.5px] text-[var(--text-subtle)]">
            {deckRatio}
          </span>
        )}
      </div>

      <div className="grid grid-cols-5 gap-1.5">
        {cards.slice(0, 5).map((card, idx) => {
          const pal = getCardPalette(card);
          const cc = codeMap.get(idx);
          return (
            <div
              key={`${card}-${idx}`}
              title={
                cc
                  ? `${pal.label} · Engraved: ${cc.name}${cc.detail ? ` — ${summarizeFgoEffect(cc.detail)}` : ""}`
                  : pal.label
              }
              className="relative flex flex-col items-center justify-center gap-0.5 overflow-hidden rounded-md px-1 py-1.5"
              style={{
                backgroundColor: `color-mix(in srgb, ${pal.color} 11%, transparent)`,
              }}
            >
              <span
                className="text-[11.5px] font-semibold leading-none"
                style={{ color: pal.color }}
              >
                {pal.short}
              </span>
              <span className="text-[9px] leading-none text-[var(--text-muted)]">
                {pal.label}
              </span>
              {cc && (
                <SafeIcon
                  src={cc.icon_url}
                  alt={cc.name}
                  fallbackText="CC"
                  className="mt-0.5 h-4 w-4 shrink-0 rounded-sm ring-1 ring-white/12"
                />
              )}
            </div>
          );
        })}
      </div>

      {engravedCount > 0 && (
        <div className="flex items-center justify-between gap-2 text-[10.5px] text-[var(--text-subtle)]">
          <span className="tabular-nums-ui">
            {engravedCount} Command Code{engravedCount === 1 ? "" : "s"} engraved
          </span>
          {onInspectCodes && (
            <button
              type="button"
              onClick={onInspectCodes}
              className="btn-press text-[10.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              View codes
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function ServantStageColumn({
  servantKey,
  direction = 1,
  name,
  rarity,
  stages,
  stageIdx,
  onSelectStage,
  fallbackFaceUrl,
  cards,
  commandCodes,
  onOpenArt,
  onInspectCodes,
  footer,
}: {
  servantKey: string | number;
  direction?: number;
  name: string;
  rarity: number;
  stages: { label: string; shortLabel: string; url: string }[];
  stageIdx: number;
  onSelectStage: (idx: number) => void;
  fallbackFaceUrl?: string | null;
  cards: string[];
  commandCodes?: CommandCodeItem[];
  onOpenArt: () => void;
  onInspectCodes?: () => void;
  footer: ReactNode;
}) {
  const { enableAnimations } = useVisualPrefs();
  const activeStage = stages[stageIdx] ?? stages[0];
  const rarityPal = getRarityColor(rarity);
  const artKey = `${servantKey}-${stageIdx}-${activeStage?.url ?? "fallback"}`;

  return (
    <div
      className="relative flex flex-col gap-2.5 bg-[var(--bg-notes-card)] p-3 lg:col-span-4 border-b lg:border-b-0 lg:border-r border-white/[0.06] transition-[background] duration-300"
      style={{
        backgroundImage: `radial-gradient(circle at 50% 22%, color-mix(in srgb, ${rarityPal.bright} 18%, transparent), var(--bg-notes-card) 76%)`,
      }}
    >
      {/* Crisp Ascension Saint Graph Portrait Plate (Overlapped Simultaneous Directional Slide) */}
      <div className="relative z-10">
        <button
          type="button"
          onClick={onOpenArt}
          aria-label="Inspect full Ascension art"
          className="group/art relative mx-auto block aspect-[512/710] w-full max-w-[252px] overflow-hidden rounded-xl bg-[#131215] text-left ring-1 ring-white/[0.09] shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-strong)]"
        >
          <AnimatePresence initial={false} custom={direction}>
            <motion.div
              key={artKey}
              custom={direction}
              initial={
                enableAnimations
                  ? { opacity: 0, x: direction * 26, scale: 1.03 }
                  : false
              }
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={
                enableAnimations
                  ? { opacity: 0, x: direction * -20, scale: 0.98 }
                  : undefined
              }
              transition={enableAnimations ? deckSpring : instantTransition}
              className="absolute inset-0 z-10"
            >
              <PortraitFrame
                src={activeStage?.url ?? fallbackFaceUrl}
                fallbackSrc={fallbackFaceUrl}
                alt={name}
                variant="bust"
                focalPosition="50% 18%"
                scrim={false}
                accentColor={rarityPal.bright}
                hoverScale
                className="!absolute inset-0 h-full w-full !bg-transparent"
              />
            </motion.div>
          </AnimatePresence>

          <span
            title="Inspect full Ascension art"
            className={cn(
              "absolute right-2.5 top-2.5 z-20 inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#131215]/84 text-[#dcd6cd] opacity-0 ring-1 ring-white/15 group-hover/art:opacity-100 group-focus-visible/art:opacity-100",
              enableAnimations ? "transition-opacity duration-150" : "transition-none"
            )}
          >
            <Maximize2 aria-hidden="true" className="h-3 w-3" />
          </span>
        </button>

        {/* Hairline Ascension 1 / 2 / 3 / Final Switcher */}
        {stages.length > 1 && (
          <div
            role="group"
            aria-label="Ascension stage"
            className="mx-auto mt-2 flex w-full max-w-[252px] items-center border-b border-white/[0.08]"
          >
            {stages.map((st, idx) => {
              const active = idx === stageIdx;
              return (
                <button
                  key={st.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectStage(idx)}
                  className={cn(
                    "relative flex-1 pb-1.5 pt-0.5 text-center text-[11.5px] font-medium transition-colors duration-150",
                    active
                      ? "text-[var(--text-primary)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  )}
                >
                  <span>{st.shortLabel}</span>
                  {active && (
                    <motion.span
                      layoutId={`fgo-asc-underline-${servantKey}`}
                      aria-hidden="true"
                      transition={enableAnimations ? pillSpring : instantTransition}
                      style={{ backgroundColor: rarityPal.cssVar }}
                      className="pointer-events-none absolute bottom-[-1px] inset-x-2 h-[2px] rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 5-Card Command Deck with Engraved Command Codes */}
      {cards.length > 0 && (
        <div className="relative z-10 border-t border-white/[0.06] pt-2.5">
          <CommandDeckStrip
            cards={cards}
            commandCodes={commandCodes}
            onInspectCodes={onInspectCodes}
          />
        </div>
      )}

      {/* Contextual Summary / Equipped Craft Essence */}
      <div className="relative z-10 border-t border-white/[0.06] pt-2.5">
        {footer}
      </div>
    </div>
  );
}

function EquippedCeCompactCard({
  ce,
  onOpenLightbox,
  onInspectFull,
}: {
  ce: SupportCeItem;
  onOpenLightbox: (state: LightboxState) => void;
  onInspectFull: () => void;
}) {
  const { enableAnimations } = useVisualPrefs();
  const activeEffect = ce.mlb && ce.mlb_effect ? ce.mlb_effect : ce.effect;
  const summary = useMemo(() => summarizeFgoEffect(activeEffect), [activeEffect]);
  const ceFullArt = ce.portrait_url || ce.face_url;
  const rarityPal = getRarityColor(ce.rarity);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[var(--text-muted)]">
          Craft Essence
        </span>
        <button
          type="button"
          onClick={onInspectFull}
          className="btn-press text-[10.5px] font-medium text-[var(--text-subtle)] hover:text-[var(--text-primary)]"
        >
          Details
        </button>
      </div>

      <div className="flex items-start gap-2.5">
        <button
          type="button"
          onClick={() => {
            if (!ceFullArt) return;
            onOpenLightbox({
              src: ceFullArt,
              label: `${ce.name} (Lv. ${ce.level}${ce.mlb ? " · MLB" : ""})`,
            });
          }}
          title="Inspect Craft Essence artwork"
          className="btn-press group relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-[#131215] ring-1 ring-[var(--border-hairline)]"
        >
          <SafeIcon
            src={ce.face_url || ce.portrait_url}
            alt={ce.name}
            fallbackText="CE"
            fit="cover"
            className={cn(
              "h-full w-full",
              enableAnimations &&
                "transition-transform duration-200 group-hover:scale-105"
            )}
          />
          <span
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-[2px]"
            style={{ backgroundColor: rarityPal.bright }}
          />
        </button>

        <div className="min-w-0 flex-1 space-y-0.5">
          <div
            title={sanitizeFgoName(ce.name)}
            className="truncate text-[12px] font-semibold leading-snug text-[var(--text-primary)]"
          >
            {sanitizeFgoName(ce.name)}
          </div>
          <div className="tabular-nums-ui flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] text-[var(--text-muted)]">
            <span className="font-medium text-[var(--text-secondary)]">
              Lv. {ce.level}
            </span>
            <span aria-hidden="true" className="text-[var(--text-subtle)]">
              ·
            </span>
            <span style={{ color: rarityPal.cssVar }}>{ce.rarity}★</span>
            {ce.mlb && (
              <>
                <span aria-hidden="true" className="text-[var(--text-subtle)]">
                  ·
                </span>
                <span className="font-semibold" style={{ color: FGO_GOLD }}>
                  MLB
                </span>
              </>
            )}
          </div>
          {(ce.atk > 0 || ce.hp > 0) && (
            <div className="tabular-nums-ui flex flex-wrap items-center gap-x-2 text-[10px] text-[var(--text-subtle)]">
              {ce.atk > 0 && <span>ATK +{ce.atk.toLocaleString()}</span>}
              {ce.hp > 0 && <span>HP +{ce.hp.toLocaleString()}</span>}
            </div>
          )}
        </div>
      </div>

      {summary && (
        <p className="m-0 line-clamp-2 text-[11px] leading-snug text-[var(--text-muted)]">
          {summary}
        </p>
      )}
    </div>
  );
}

function NoblePhantasmCard({
  np,
  activeStageIdx,
  showLevel = true,
  resetKey,
}: {
  np: NoblePhantasmItem;
  activeStageIdx?: number;
  showLevel?: boolean;
  resetKey?: string | number;
}) {
  const cardPal = getCardPalette(np.card);
  const displayName = sanitizeFgoName(np.name);
  const displayType = np.np_type ? sanitizeFgoName(np.np_type) : "";

  return (
    <div
      className="px-4 py-3.5 space-y-2"
      style={{
        background: `linear-gradient(120deg, color-mix(in srgb, ${cardPal.color} 7%, transparent) 0%, transparent 62%)`,
      }}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span
            className="text-[11px] font-semibold"
            style={{ color: cardPal.color }}
          >
            {cardPal.label} NP
          </span>
          <span className="font-display text-[14.5px] font-semibold text-[var(--text-primary)]">
            {displayName}
          </span>
          {(np.rank || displayType) && (
            <span className="inline-flex items-baseline gap-1.5 text-[11px] text-[var(--text-muted)]">
              {np.rank && (
                <span className="font-medium text-[var(--text-secondary)]">
                  Rank {np.rank}
                </span>
              )}
              {np.rank && displayType && (
                <span aria-hidden="true" className="text-[var(--text-subtle)]">
                  ·
                </span>
              )}
              {displayType && <span>{displayType}</span>}
            </span>
          )}
        </div>

        {showLevel && np.level > 0 && (
          <span
            className="font-display tabular-nums-ui shrink-0 text-[12.5px] font-semibold"
            style={{
              color: np.level >= 5 ? FGO_GOLD : cardPal.color,
            }}
          >
            NP{np.level}
          </span>
        )}
      </div>

      {np.detail && (
        <ParsedEffectList
          detail={np.detail}
          dotColor={cardPal.color}
          activeStageIdx={activeStageIdx}
        />
      )}

      {np.multipliers && np.multipliers.length > 0 && (
        <MultiplierDisclosure
          multipliers={np.multipliers}
          accentColor={cardPal.color}
          activeLevel={np.level}
          showActiveLevel={showLevel}
          resetKey={resetKey}
        />
      )}
    </div>
  );
}

function ActiveSkillsAccordion({
  skills,
  showLevel,
  resetKey,
  accentColor,
  activeStageIdx,
}: {
  skills: ServantSkillItem[];
  showLevel: boolean;
  resetKey: string | number;
  accentColor: string;
  activeStageIdx?: number;
}) {
  const { enableAnimations } = useVisualPrefs();
  const firstSkillNum = skills[0]?.num ?? 1;

  const [expandedNums, setExpandedNums] = useState<number[]>(() =>
    skills.length > 0 ? [firstSkillNum] : []
  );

  useEffect(() => {
    setExpandedNums(skills.length > 0 ? [firstSkillNum] : []);
  }, [resetKey, firstSkillNum, skills.length]);

  if (!skills || skills.length === 0) return null;

  const allExpanded =
    skills.length > 0 && skills.every((sk) => expandedNums.includes(sk.num));

  const toggleSkill = (num: number) => {
    setExpandedNums((prev) =>
      prev.includes(num) ? prev.filter((n) => n !== num) : [...prev, num]
    );
  };

  const toggleAll = () => {
    if (allExpanded) {
      setExpandedNums([]);
    } else {
      setExpandedNums(skills.map((sk) => sk.num));
    }
  };

  const levelSummary =
    showLevel && skills.some((s) => s.level > 0)
      ? skills.map((s) => (s.level > 0 ? s.level : "–")).join("/")
      : null;

  return (
    <div className="divide-y divide-[var(--border-hairline)]">
      <div className="flex items-center justify-between gap-2 bg-[var(--bg-recessed)]/45 px-4 py-2">
        <div className="flex items-center gap-2">
          <span className="text-[12px] font-medium text-[var(--text-secondary)]">
            Active skills
          </span>
          {levelSummary ? (
            <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
              {levelSummary}
            </span>
          ) : (
            <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
              {skills.length} skill{skills.length === 1 ? "" : "s"}
            </span>
          )}
        </div>
        {skills.length > 1 && (
          <button
            type="button"
            onClick={toggleAll}
            className="btn-press text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            {allExpanded ? "Collapse all" : "Expand all"}
          </button>
        )}
      </div>

      {skills.map((sk) => {
        const isOpen = expandedNums.includes(sk.num);
        const isMaxed = showLevel && sk.level >= 10;
        const displayName = sanitizeFgoName(sk.name);
        const preview = summarizeFgoEffect(sk.detail);
        const hasLevelOrCd = (showLevel && sk.level > 0) || sk.cooldown > 0;

        return (
          <div
            key={`sk-${sk.num}-${sk.name}`}
            className={cn(
              "flex items-start gap-2.5 px-4 py-2.5",
              !isOpen && "hover:bg-[var(--bg-hover)]/45",
              enableAnimations ? "transition-colors duration-150" : "transition-none"
            )}
          >
            <button
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              onClick={() => toggleSkill(sk.num)}
              className="mt-0.5 shrink-0 rounded-lg focus:outline-none"
            >
              <SafeIcon
                src={sk.icon_url}
                alt={displayName}
                fallbackText={`S${sk.num}`}
                className="h-8 w-8 rounded-lg bg-[var(--bg-icon-well)] p-0.5"
              />
            </button>

            <div className="min-w-0 flex-1">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => toggleSkill(sk.num)}
                className="group/sk flex w-full items-baseline justify-between gap-2 text-left focus-visible:outline-none"
              >
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                  <span className="text-[12.5px] font-medium leading-snug text-[var(--text-primary)] group-hover/sk:text-[var(--text-primary)]">
                    {displayName}
                  </span>
                  {sk.upgraded && (
                    <span
                      title="Rank Up strengthened skill"
                      className="text-[10.5px] font-medium leading-none"
                      style={{ color: FGO_GOLD }}
                    >
                      ↑ Rank Up
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {hasLevelOrCd && (
                    <span className="tabular-nums-ui inline-flex items-center gap-1.5 text-[11px]">
                      {showLevel && sk.level > 0 && (
                        <span
                          className="font-semibold"
                          style={{
                            color: isMaxed ? FGO_GOLD : "var(--text-secondary)",
                          }}
                        >
                          Lv. {sk.level}
                        </span>
                      )}
                      {showLevel && sk.level > 0 && sk.cooldown > 0 && (
                        <span aria-hidden="true" className="text-[var(--text-subtle)]">
                          ·
                        </span>
                      )}
                      {sk.cooldown > 0 && (
                        <span className="text-[var(--text-muted)]">
                          CD {sk.cooldown}t
                        </span>
                      )}
                    </span>
                  )}
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      "h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] group-hover/sk:text-[var(--text-secondary)]",
                      enableAnimations
                        ? "transition-transform duration-150"
                        : "transition-none",
                      isOpen && "rotate-180 text-[var(--text-secondary)]"
                    )}
                  />
                </div>
              </button>

              {!isOpen && preview && (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => toggleSkill(sk.num)}
                  className="mt-0.5 block w-full truncate text-left text-[11.5px] text-[var(--text-muted)] focus:outline-none"
                >
                  {preview}
                </button>
              )}

              <AnimatePresence initial={false}>
                {isOpen &&
                  (sk.detail || (sk.multipliers && sk.multipliers.length > 0)) && (
                    <motion.div
                      key={`sk-body-${sk.num}`}
                      initial={enableAnimations ? { height: 0, opacity: 0 } : false}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={enableAnimations ? { height: 0, opacity: 0 } : undefined}
                      transition={
                        enableAnimations
                          ? { duration: 0.16, ease: [0.22, 1, 0.36, 1] }
                          : instantTransition
                      }
                      className="overflow-hidden"
                    >
                      <div className="mt-1.5 space-y-1.5">
                        {sk.detail && (
                          <ParsedEffectList
                            detail={sk.detail}
                            dotColor={accentColor}
                            activeStageIdx={activeStageIdx}
                          />
                        )}
                        {sk.multipliers && sk.multipliers.length > 0 && (
                          <MultiplierDisclosure
                            multipliers={sk.multipliers}
                            accentColor={accentColor}
                            activeLevel={sk.level}
                            showActiveLevel={showLevel}
                            resetKey={`${resetKey}-s${sk.num}`}
                          />
                        )}
                      </div>
                    </motion.div>
                  )}
              </AnimatePresence>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function PassivesAndAppendsPanel({
  passives,
  appends,
  fallbackAppendLevels,
  showAppendLevel,
  accentColor,
}: {
  passives?: ServantSkillItem[];
  appends: AppendSkillItem[];
  fallbackAppendLevels?: number[];
  showAppendLevel: boolean;
  accentColor: string;
}) {
  const hasPassives = Boolean(passives && passives.length > 0);
  const hasRichAppends = Boolean(appends && appends.length > 0);
  const hasFallbackAppends =
    !hasRichAppends &&
    Boolean(fallbackAppendLevels && fallbackAppendLevels.some((lv) => lv > 0));

  if (!hasPassives && !hasRichAppends && !hasFallbackAppends) {
    return (
      <div className="px-4 py-6 text-[12px] text-[var(--text-muted)]">
        No Class Passives or Append Skills recorded for this Servant.
      </div>
    );
  }

  return (
    <div className="divide-y divide-[var(--border-hairline)]">
      {hasPassives && passives && (
        <div className="px-4 py-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
              Class passives
            </span>
            <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
              {passives.length} passive{passives.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {passives.map((ps) => (
              <div
                key={`ps-${ps.num}-${ps.name}`}
                className="flex items-start gap-2.5 rounded-lg bg-[var(--bg-recessed)]/65 p-2.5"
              >
                <SafeIcon
                  src={ps.icon_url}
                  alt={ps.name}
                  fallbackText="P"
                  className="mt-0.5 h-7 w-7 shrink-0 rounded-md bg-[var(--bg-icon-well)] p-0.5"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="text-[12px] font-medium leading-snug text-[var(--text-primary)]">
                    {sanitizeFgoName(ps.name)}
                  </div>
                  {ps.detail && (
                    <ParsedEffectList
                      detail={ps.detail}
                      dotColor={accentColor}
                      compact
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {(hasRichAppends || hasFallbackAppends) && (
        <div className="px-4 py-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
              Append skills
            </span>
            {hasRichAppends && (
              <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                {showAppendLevel
                  ? `${appends.filter((a) => a.level > 0).length}/${appends.length} unlocked`
                  : `${appends.length} appends`}
              </span>
            )}
          </div>

          {hasRichAppends ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {appends.map((ap) => {
                const unlocked = !showAppendLevel || ap.level > 0;
                return (
                  <div
                    key={`ap-${ap.num}-${ap.name}`}
                    className={cn(
                      "flex items-start gap-2.5 rounded-lg bg-[var(--bg-recessed)]/65 p-2.5",
                      !unlocked && "opacity-55"
                    )}
                  >
                    <SafeIcon
                      src={ap.icon_url}
                      alt={ap.name}
                      fallbackText={`A${ap.num}`}
                      className="mt-0.5 h-7 w-7 shrink-0 rounded-md bg-[var(--bg-icon-well)] p-0.5"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[12px] font-medium leading-snug text-[var(--text-primary)]">
                          {sanitizeFgoName(ap.name)}
                        </span>
                        {showAppendLevel && (
                          <span
                            className="tabular-nums-ui shrink-0 text-[11px] font-semibold"
                            style={{
                              color:
                                ap.level >= 10
                                  ? FGO_GOLD
                                  : ap.level > 0
                                  ? FGO_ACCENT
                                  : "var(--text-subtle)",
                            }}
                          >
                            {ap.level > 0 ? `Lv. ${ap.level}` : "Locked"}
                          </span>
                        )}
                      </div>
                      {ap.detail && (
                        <ParsedEffectList
                          detail={sanitizeAppendDetail(
                            ap.detail,
                            ap.name,
                            showAppendLevel ? ap.level : undefined
                          )}
                          dotColor={ap.level >= 10 ? FGO_GOLD : accentColor}
                          compact
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {fallbackAppendLevels?.map((lv, idx) =>
                lv > 0 ? (
                  <div
                    key={`ap-fb-${idx}`}
                    className="tabular-nums-ui flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-recessed)]/65 px-3 py-2 text-[11.5px] text-[var(--text-secondary)]"
                  >
                    <span>Append {idx + 1}</span>
                    <span
                      className="font-semibold"
                      style={{ color: lv >= 10 ? FGO_GOLD : FGO_ACCENT }}
                    >
                      Lv. {lv}
                    </span>
                  </div>
                ) : null
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function EquipmentDetailsPanel({
  ce,
  cards,
  commandCodes,
  onOpenLightbox,
}: {
  ce: SupportCeItem | null;
  cards: string[];
  commandCodes: CommandCodeItem[];
  onOpenLightbox: (state: LightboxState) => void;
}) {
  const { enableAnimations } = useVisualPrefs();
  const codeMap = useMemo(
    () => mapCommandCodesToCards(cards, commandCodes),
    [cards, commandCodes]
  );

  const cardByCode = useMemo(() => {
    const out = new Map<CommandCodeItem, string>();
    codeMap.forEach((cc, cardIdx) => {
      if (cards[cardIdx]) out.set(cc, cards[cardIdx]);
    });
    return out;
  }, [codeMap, cards]);

  const activeCeEffect = ce ? (ce.mlb && ce.mlb_effect ? ce.mlb_effect : ce.effect) : "";
  const ceFullArt = ce ? ce.portrait_url || ce.face_url : "";
  const ceRarityPal = ce ? getRarityColor(ce.rarity) : null;

  return (
    <div className="divide-y divide-[var(--border-hairline)]">
      {ce && ceRarityPal && (
        <div className="px-4 py-3.5 space-y-3">
          <div className="flex flex-col gap-3.5 sm:flex-row sm:items-start">
            <button
              type="button"
              onClick={() => {
                if (!ceFullArt) return;
                onOpenLightbox({
                  src: ceFullArt,
                  label: `${ce.name} (Lv. ${ce.level}${ce.mlb ? " · MLB" : ""})`,
                });
              }}
              title="Inspect Craft Essence artwork"
              className="btn-press group relative h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-[#131215] ring-1 ring-[var(--border-hairline)]"
            >
              <SafeIcon
                src={ce.face_url || ce.portrait_url}
                alt={ce.name}
                fallbackText="CE"
                fit="cover"
                className={cn(
                  "h-full w-full",
                  enableAnimations &&
                    "transition-transform duration-200 group-hover:scale-105"
                )}
              />
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-[2px]"
                style={{ backgroundColor: ceRarityPal.bright }}
              />
            </button>

            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="font-display text-[14px] font-semibold text-[var(--text-primary)]">
                    {sanitizeFgoName(ce.name)}
                  </span>
                  <span
                    className="tabular-nums-ui text-[11.5px] font-semibold"
                    style={{ color: ceRarityPal.cssVar }}
                  >
                    {ce.rarity}★
                  </span>
                  {ce.mlb && (
                    <span
                      className="text-[11px] font-semibold"
                      style={{ color: FGO_GOLD }}
                    >
                      MLB
                    </span>
                  )}
                </div>

                {ce.atlas_url && (
                  <button
                    type="button"
                    onClick={() => openProfileExternal(ce.atlas_url)}
                    className="btn-press inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <span>Atlas Academy</span>
                    <ExternalLink aria-hidden="true" className="h-3 w-3" />
                  </button>
                )}
              </div>

              <div className="tabular-nums-ui flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[var(--text-muted)]">
                <span>
                  Lv.{" "}
                  <strong className="font-medium text-[var(--text-primary)]">
                    {ce.level}
                  </strong>
                </span>
                {ce.atk > 0 && (
                  <span>
                    ATK{" "}
                    <strong className="font-medium text-[var(--text-secondary)]">
                      +{ce.atk.toLocaleString()}
                    </strong>
                  </span>
                )}
                {ce.hp > 0 && (
                  <span>
                    HP{" "}
                    <strong className="font-medium text-[var(--text-secondary)]">
                      +{ce.hp.toLocaleString()}
                    </strong>
                  </span>
                )}
              </div>

              {activeCeEffect && (
                <ParsedEffectList
                  detail={activeCeEffect}
                  dotColor={ceRarityPal.cssVar}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {commandCodes.length > 0 && (
        <div className="px-4 py-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
              Engraved command codes
            </span>
            <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
              {commandCodes.length} engraved
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {commandCodes.map((cc, idx) => {
              const cardName = cardByCode.get(cc);
              const cardPal = cardName ? getCardPalette(cardName) : null;
              return (
                <div
                  key={`${cc.collection_no}-${cc.card_index}-${idx}`}
                  className="flex items-start gap-2.5 rounded-lg bg-[var(--bg-recessed)]/65 p-2.5"
                >
                  <SafeIcon
                    src={cc.icon_url}
                    alt={cc.name}
                    fallbackText="CC"
                    className="mt-0.5 h-7 w-7 shrink-0 rounded-md bg-[var(--bg-icon-well)] p-0.5"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-1.5">
                      <span className="text-[12px] font-medium leading-snug text-[var(--text-primary)]">
                        {sanitizeFgoName(cc.name)}
                      </span>
                      {cardPal && (
                        <span
                          className="text-[10.5px] font-semibold"
                          style={{ color: cardPal.color }}
                        >
                          {cardPal.label}
                        </span>
                      )}
                    </div>
                    {cc.detail && (
                      <ParsedEffectList
                        detail={cc.detail}
                        dotColor={cardPal?.color ?? FGO_ACCENT}
                        compact
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/* ===========================
   3. REUSABLE DECK INVESTMENT RAIL & SAINT GRAPH BUILD STUDIO
=========================== */

function DeckInvestmentRail({
  investment,
  label,
}: {
  investment: DeckInvestmentSummary;
  label?: string;
}) {
  return (
    <div className="tabular-nums-ui flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-y border-white/[0.06] py-2 text-[11.5px] text-[var(--text-muted)]">
      <div className="flex flex-wrap items-center gap-y-1">
        {label && (
          <>
            <span className="font-medium text-[var(--text-secondary)]">
              {label}
            </span>
            <span aria-hidden="true" className="mx-2 text-[var(--text-subtle)]/70">
              ·
            </span>
          </>
        )}
        <span>
          Avg Lv.{" "}
          <strong
            className="font-semibold"
            style={{
              color:
                investment.avgLv >= 90 ? FGO_GOLD : "var(--text-primary)",
            }}
          >
            {Number.isInteger(investment.avgLv)
              ? investment.avgLv
              : investment.avgLv.toFixed(1)}
          </strong>
        </span>
        <span aria-hidden="true" className="mx-2 text-[var(--text-subtle)]/70">
          ·
        </span>
        <span>
          <strong
            className="font-semibold"
            style={{
              color:
                investment.grailed > 0 ? FGO_GOLD : "var(--text-secondary)",
            }}
          >
            {investment.grailed}
          </strong>{" "}
          Grailed
        </span>
        <span aria-hidden="true" className="mx-2 text-[var(--text-subtle)]/70">
          ·
        </span>
        <span>
          <strong
            className="font-semibold"
            style={{
              color: investment.np5 > 0 ? FGO_GOLD : "var(--text-secondary)",
            }}
          >
            {investment.np5}
          </strong>{" "}
          NP5
        </span>
        <span aria-hidden="true" className="mx-2 text-[var(--text-subtle)]/70">
          ·
        </span>
        <span>
          <strong
            className="font-semibold"
            style={{
              color:
                investment.maxedSkills > 0
                  ? "var(--tone-success)"
                  : "var(--text-secondary)",
            }}
          >
            {investment.maxedSkills}
          </strong>{" "}
          10/10/10
        </span>
        <span aria-hidden="true" className="mx-2 text-[var(--text-subtle)]/70">
          ·
        </span>
        <span>
          <strong className="font-semibold text-[var(--text-primary)]">
            {investment.engravedCcs}
          </strong>{" "}
          Engraved CC{investment.engravedCcs === 1 ? "" : "s"}
        </span>
        {investment.mlbCes > 0 && (
          <>
            <span aria-hidden="true" className="mx-2 text-[var(--text-subtle)]/70">
              ·
            </span>
            <span>
              <strong className="font-semibold text-[var(--text-secondary)]">
                {investment.mlbCes}
              </strong>{" "}
              MLB CE{investment.mlbCes === 1 ? "" : "s"}
            </span>
          </>
        )}
      </div>
      <span className="text-[11px] text-[var(--text-subtle)]">
        {investment.count} slot{investment.count === 1 ? "" : "s"} assigned
      </span>
    </div>
  );
}

const INSPECTOR_SUBTAB_ORDER: readonly InspectorSubTab[] = [
  "kit",
  "passives",
  "equipment",
];

function SaintGraphBuildStudio({
  supportServant,
  supportDeckLabel,
  compendiumEntry,
  compendiumDossier,
  compendiumRegion,
  loadingCompendium = false,
  compendiumError = null,
  returnLabel,
  onBack,
  pagerIndex,
  pagerTotal,
  onPrev,
  onNext,
  direction,
  onOpenLightbox,
}: {
  supportServant?: FgoSupportServant | null;
  supportDeckLabel?: string;
  compendiumEntry?: FgoServantIndexEntry | null;
  compendiumDossier?: FgoServantDossier | null;
  compendiumRegion?: string;
  loadingCompendium?: boolean;
  compendiumError?: string | null;
  returnLabel: string;
  onBack: () => void;
  pagerIndex: number;
  pagerTotal: number;
  onPrev: () => void;
  onNext: () => void;
  direction: number;
  onOpenLightbox: (state: LightboxState) => void;
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const isSupport = Boolean(supportServant);

  const displayName = supportServant
    ? sanitizeFgoName(supportServant.name)
    : sanitizeFgoName(compendiumDossier?.name ?? compendiumEntry?.name ?? "");
  const rawName =
    supportServant?.name ?? compendiumDossier?.name ?? compendiumEntry?.name ?? "";
  const rarity =
    supportServant?.rarity ??
    compendiumDossier?.rarity ??
    compendiumEntry?.rarity ??
    5;
  const className =
    supportServant?.class_name ??
    compendiumDossier?.class_name ??
    compendiumEntry?.class_name ??
    "";
  const attribute = supportServant?.attribute ?? compendiumDossier?.attribute ?? "";
  const collectionNo =
    supportServant?.collection_no ??
    compendiumDossier?.collection_no ??
    compendiumEntry?.collection_no ??
    0;
  const atlasUrl =
    supportServant?.atlas_url ?? compendiumDossier?.atlas_url ?? "";
  const fallbackFaceUrl =
    supportServant?.face_url ??
    compendiumDossier?.face_url ??
    compendiumEntry?.face_url ??
    null;

  const servantIdentityKey = supportServant
    ? `sup-${supportServant.servant_id}-${supportServant.slot_index}`
    : `idx-${compendiumEntry?.id ?? compendiumDossier?.id ?? collectionNo}`;

  const stages = useMemo(() => {
    if (supportServant) {
      return getAscensionGallery(
        supportServant.ascension_urls,
        supportServant.portrait_url,
        supportServant.face_url
      );
    }
    if (compendiumDossier) {
      return getAscensionGallery(
        compendiumDossier.ascension_urls,
        compendiumEntry
          ? getServantCharaGraphUrl(compendiumEntry, compendiumRegion ?? "NA")
          : null,
        compendiumDossier.face_url || compendiumEntry?.face_url
      );
    }
    if (compendiumEntry) {
      return getAscensionGallery(
        [],
        getServantCharaGraphUrl(compendiumEntry, compendiumRegion ?? "NA"),
        compendiumEntry.face_url
      );
    }
    return [];
  }, [supportServant, compendiumDossier, compendiumEntry, compendiumRegion]);

  const [stageIdx, setStageIdx] = useState<number>(() =>
    Math.max(0, stages.length - 1)
  );
  const [stageDir, setStageDir] = useState<number>(1);
  const [activeTab, setActiveTab] = useState<InspectorSubTab>("kit");
  const subTabDir = useTabDirection(activeTab, INSPECTOR_SUBTAB_ORDER);

  useEffect(() => {
    setStageIdx(Math.max(0, stages.length - 1));
    setStageDir(direction);
    setActiveTab("kit");
  }, [servantIdentityKey, stages.length, direction]);

  const handleSelectStage = useCallback(
    (nextIdx: number) => {
      setStageDir(nextIdx >= stageIdx ? 1 : -1);
      setStageIdx(nextIdx);
    },
    [stageIdx]
  );

  const hasPassivesOrAppends = supportServant
    ? supportServant.append_skills.length > 0 ||
      supportServant.append_levels.some((lv) => lv > 0)
    : Boolean(
        compendiumDossier &&
          (compendiumDossier.passive_skills.length > 0 ||
            compendiumDossier.append_skills.length > 0)
      );

  const hasEquipment = Boolean(
    supportServant &&
      (supportServant.ce || supportServant.command_codes.length > 0)
  );

  const subTabOptions = useMemo<readonly ProfileTabOption<InspectorSubTab>[]>(() => {
    const opts: ProfileTabOption<InspectorSubTab>[] = [
      { id: "kit", label: "Kit" },
    ];
    if (hasPassivesOrAppends) {
      const count = supportServant
        ? supportServant.append_skills.length ||
          supportServant.append_levels.filter((lv) => lv > 0).length
        : (compendiumDossier?.passive_skills.length ?? 0) +
          (compendiumDossier?.append_skills.length ?? 0);
      opts.push({
        id: "passives",
        label: "Passives & Appends",
        count: count > 0 ? count : undefined,
      });
    }
    if (hasEquipment && supportServant) {
      const eqCount =
        (supportServant.ce ? 1 : 0) + supportServant.command_codes.length;
      opts.push({
        id: "equipment",
        label: "CE & Codes",
        count: eqCount > 0 ? eqCount : undefined,
      });
    }
    return opts;
  }, [hasPassivesOrAppends, hasEquipment, supportServant, compendiumDossier]);

  useEffect(() => {
    if (!subTabOptions.some((o) => o.id === activeTab)) {
      setActiveTab("kit");
    }
  }, [subTabOptions, activeTab]);

  // Escape returns cleanly when no modal or text input is focused
  // (ArrowLeft / ArrowRight paging is handled by InspectorPagerControls)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack]);

  const activeStage = stages[stageIdx] ?? stages[0];
  const rarityPal = getRarityColor(rarity);
  const classColor = getClassColor(className);
  const formattedClass = formatClassName(className);
  const formattedSlot = supportServant?.slot_class
    ? formatSlotShortLabel(supportServant.slot_class, supportServant.class_name)
    : "";
  const attr = formatAttribute(attribute);
  const cards = supportServant?.cards ?? compendiumDossier?.cards ?? [];
  const commandCodes = supportServant?.command_codes;
  const isGrailed = Boolean(
    supportServant &&
      supportServant.level > getFgoNaturalLevelCap(supportServant.rarity)
  );

  const genderLabel = compendiumDossier?.gender
    ? formatAttribute(compendiumDossier.gender)
    : "";
  const distinctOriginal =
    compendiumDossier?.original_name &&
    compendiumDossier.original_name.trim().toLowerCase() !==
      compendiumDossier.name.trim().toLowerCase()
      ? compendiumDossier.original_name.trim()
      : null;

  const handleOpenArt = () => {
    if (stages.length === 0) return;
    onOpenLightbox({
      src: activeStage?.url ?? stages[0].url,
      label: `${rawName} — ${activeStage?.label ?? "Portrait"}`,
      items: stages.map((st) => ({
        src: st.url,
        label: `${rawName} — ${st.label}`,
      })),
      initialIndex: stageIdx,
    });
  };

  return (
    <section
      aria-label={`${displayName} Saint Graph Build Studio`}
      className="pt-1"
    >
      {/* Top Studio Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/[0.07]">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md px-2 -ml-2 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:bg-white/[0.05] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
            <span>{returnLabel}</span>
          </button>

          <span
            aria-hidden="true"
            className="h-4 w-px shrink-0 bg-white/[0.09]"
          />

          <h2 className="font-display text-[20px] font-semibold tracking-[-0.02em] leading-none text-[var(--text-primary)] truncate">
            {displayName}
          </h2>

          <div className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--text-muted)]">
            <span className="font-medium" style={{ color: classColor }}>
              {formattedClass}
            </span>
            <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
              ·
            </span>
            <span
              aria-label={`${rarity} star`}
              className="tabular-nums-ui font-semibold"
              style={{ color: rarityPal.cssVar }}
            >
              {rarity}★
            </span>

            {supportServant ? (
              <>
                <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                  ·
                </span>
                <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                  Lv. {supportServant.level}
                </span>
                <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                  ·
                </span>
                <span
                  className="tabular-nums-ui font-semibold"
                  style={{
                    color: supportServant.np_level >= 5 ? FGO_GOLD : FGO_ACCENT,
                  }}
                >
                  NP{supportServant.np_level}
                </span>
                {(supportDeckLabel || formattedSlot) && (
                  <>
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-subtle)]/65"
                    >
                      ·
                    </span>
                    <span className="text-[var(--text-subtle)]">
                      {[supportDeckLabel, formattedSlot ? `${formattedSlot} slot` : ""]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </>
                )}
              </>
            ) : (
              <>
                {attr && (
                  <>
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-subtle)]/65"
                    >
                      ·
                    </span>
                    <span>{attr}</span>
                  </>
                )}
                {collectionNo > 0 && (
                  <>
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-subtle)]/65"
                    >
                      ·
                    </span>
                    <span className="tabular-nums-ui text-[var(--text-subtle)]">
                      No. {collectionNo}
                    </span>
                  </>
                )}
              </>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {loadingCompendium && (
            <PixelLoader variant="verifying" size={12} color={FGO_ACCENT} />
          )}
          {atlasUrl && (
            <button
              type="button"
              onClick={() => openProfileExternal(atlasUrl)}
              className="btn-press inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-white/[0.05] hover:text-[var(--text-primary)]"
            >
              <span>Atlas Academy</span>
              <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
            </button>
          )}
          {pagerTotal > 1 && (
            <InspectorPagerControls
              index={pagerIndex}
              total={pagerTotal}
              onPrev={onPrev}
              onNext={onNext}
            />
          )}
        </div>
      </div>

      {/* Full-Bleed Saint Graph Studio Surface */}
      <div className="mt-4 surface-card-lifted rounded-2xl border border-white/[0.07] overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[540px]">
        {/* Left Stage: Saint Graph Art + Hairline Ascension Switcher + 5-Card Command Deck */}
        <ServantStageColumn
          servantKey={servantIdentityKey}
          direction={stageDir}
          name={rawName}
          rarity={rarity}
          stages={stages}
          stageIdx={stageIdx}
          onSelectStage={handleSelectStage}
          fallbackFaceUrl={fallbackFaceUrl}
          cards={cards}
          commandCodes={commandCodes}
          onOpenArt={handleOpenArt}
          onInspectCodes={
            hasEquipment ? () => setActiveTab("equipment") : undefined
          }
          footer={
            supportServant ? (
              supportServant.ce ? (
                <EquippedCeCompactCard
                  ce={supportServant.ce}
                  onOpenLightbox={onOpenLightbox}
                  onInspectFull={() => setActiveTab("equipment")}
                />
              ) : (
                <div className="space-y-2">
                  <div className="text-[11px] font-medium text-[var(--text-muted)]">
                    Support details
                  </div>
                  <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                    <div>
                      <dt className="text-[10px] text-[var(--text-subtle)]">
                        Active skills
                      </dt>
                      <dd className="tabular-nums-ui m-0 font-medium text-[var(--text-secondary)]">
                        {formatSkillLevels(supportServant.skill_levels)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-[var(--text-subtle)]">
                        Fou bonus
                      </dt>
                      <dd className="tabular-nums-ui m-0 font-medium text-[var(--text-secondary)]">
                        {supportServant.fou_atk > 0 || supportServant.fou_hp > 0
                          ? `+${supportServant.fou_atk.toLocaleString()} / +${supportServant.fou_hp.toLocaleString()}`
                          : "None"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-[var(--text-subtle)]">
                        Craft Essence
                      </dt>
                      <dd className="m-0 text-[var(--text-muted)]">
                        None equipped
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-[var(--text-subtle)]">
                        Saint Graph
                      </dt>
                      <dd className="m-0 font-medium text-[var(--text-secondary)]">
                        {activeStage?.label ?? "Portrait"}
                      </dd>
                    </div>
                  </dl>
                </div>
              )
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[var(--text-muted)]">
                    Saint Graph
                  </span>
                  <span className="tabular-nums-ui text-[10.5px] text-[var(--text-subtle)]">
                    {activeStage?.label ?? "Portrait"}
                  </span>
                </div>
                <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                  <div>
                    <dt className="text-[10px] text-[var(--text-subtle)]">
                      Class
                    </dt>
                    <dd
                      className="m-0 font-medium truncate"
                      style={{ color: classColor }}
                    >
                      {formattedClass}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-[var(--text-subtle)]">
                      Attribute
                    </dt>
                    <dd className="m-0 font-medium text-[var(--text-secondary)]">
                      {attr || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-[var(--text-subtle)]">
                      Gender
                    </dt>
                    <dd className="m-0 font-medium text-[var(--text-secondary)]">
                      {genderLabel || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-[var(--text-subtle)]">
                      Base stats
                    </dt>
                    <dd className="tabular-nums-ui m-0 font-medium text-[var(--text-secondary)]">
                      {compendiumDossier
                        ? `${compendiumDossier.atk_base.toLocaleString()} / ${compendiumDossier.hp_base.toLocaleString()}`
                        : "—"}
                    </dd>
                  </div>
                  {distinctOriginal && (
                    <div className="col-span-2 pt-0.5">
                      <dt className="text-[10px] text-[var(--text-subtle)]">
                        Original name
                      </dt>
                      <dd
                        title={distinctOriginal}
                        className="m-0 truncate text-[11px] text-[var(--text-muted)]"
                      >
                        {distinctOriginal}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>
            )
          }
        />

        {/* Right Editorial Sheet — Combat Telemetry, Gliding Sub-Tabs, NP/Skills/Passives/CE */}
        <motion.div
          key={`studio-sheet-${servantIdentityKey}`}
          initial={enableAnimations ? { opacity: 0, x: direction * 14 } : false}
          animate={{ opacity: 1, x: 0 }}
          transition={
            enableAnimations
              ? { duration: 0.22, ease: gentleEase }
              : instantTransition
          }
          className={cn(
            "lg:col-span-8 relative z-10 flex flex-col overflow-hidden",
            showDitherTextures && "surface-dot-grid"
          )}
        >
          <ProfileDitherOverlay
            className="right-0 top-0 h-28 w-52 max-w-[45%] opacity-[0.22]"
            style={{
              maskImage: CORNER_DITHER_TR_MASK,
              WebkitMaskImage: CORNER_DITHER_TR_MASK,
              backgroundPosition: hashProfileDitherOffset(
                `fgo-studio:${servantIdentityKey}`
              ),
            }}
          />

          {/* Top 4-Metric Combat Strip */}
          <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-y-3 sm:divide-x sm:divide-white/[0.06] border-b border-white/[0.06] px-5 py-4">
            {isSupport && supportServant ? (
              <>
                <div className="sm:pr-3 min-w-0">
                  <div className="text-[11px] font-medium text-[var(--text-subtle)]">
                    Level
                  </div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                      <DossierMetricValue value={`Lv. ${supportServant.level}`} />
                    </span>
                    {isGrailed && (
                      <span
                        className="text-[10.5px] font-semibold shrink-0"
                        style={{ color: FGO_GOLD }}
                      >
                        Grailed
                      </span>
                    )}
                  </div>
                </div>

                <div className="sm:px-4 min-w-0">
                  <div className="text-[11px] font-medium text-[var(--text-subtle)]">
                    Noble Phantasm
                  </div>
                  <div
                    className="mt-1 font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em]"
                    style={{
                      color:
                        supportServant.np_level >= 5 ? FGO_GOLD : FGO_ACCENT,
                    }}
                  >
                    <span>NP</span>
                    <DossierMetricValue value={supportServant.np_level} />
                  </div>
                </div>

                <div className="sm:px-4 min-w-0">
                  <div className="text-[11px] font-medium text-[var(--text-subtle)]">
                    ATK
                  </div>
                  <div className="mt-1 tabular-nums-ui flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                    <span className="font-display text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                      <DossierMetricValue value={supportServant.atk} />
                    </span>
                    {supportServant.fou_atk > 0 && (
                      <span
                        className="text-[10.5px] font-semibold whitespace-nowrap"
                        style={{ color: FGO_GOLD }}
                      >
                        +{supportServant.fou_atk.toLocaleString()} Fou
                      </span>
                    )}
                  </div>
                </div>

                <div className="sm:pl-4 min-w-0">
                  <div className="text-[11px] font-medium text-[var(--text-subtle)]">
                    HP
                  </div>
                  <div className="mt-1 tabular-nums-ui flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                    <span className="font-display text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                      <DossierMetricValue value={supportServant.hp} />
                    </span>
                    {supportServant.fou_hp > 0 && (
                      <span
                        className="text-[10.5px] font-semibold whitespace-nowrap"
                        style={{ color: FGO_QUICK }}
                      >
                        +{supportServant.fou_hp.toLocaleString()} Fou
                      </span>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="sm:pr-3 min-w-0">
                  <div className="text-[11px] font-medium text-[var(--text-subtle)]">
                    Max level
                  </div>
                  <div className="mt-1 font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                    <DossierMetricValue
                      value={`Lv. ${
                        compendiumDossier?.lv_max ??
                        getFgoNaturalLevelCap(rarity)
                      }`}
                    />
                  </div>
                </div>

                <div className="sm:px-4 min-w-0">
                  <div className="text-[11px] font-medium text-[var(--text-subtle)]">
                    Party cost
                  </div>
                  <div className="mt-1 font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                    {compendiumDossier && compendiumDossier.cost > 0 ? (
                      <DossierMetricValue value={compendiumDossier.cost} />
                    ) : (
                      <span>—</span>
                    )}
                  </div>
                </div>

                <div className="sm:px-4 min-w-0">
                  <div className="text-[11px] font-medium text-[var(--text-subtle)]">
                    Max ATK
                  </div>
                  <div className="mt-1 tabular-nums-ui flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                    <span className="font-display text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                      <DossierMetricValue
                        value={
                          compendiumDossier?.atk_max ??
                          compendiumEntry?.atk_max ??
                          0
                        }
                      />
                    </span>
                    {compendiumDossier && (
                      <span className="text-[10.5px] text-[var(--text-subtle)] whitespace-nowrap">
                        base {compendiumDossier.atk_base.toLocaleString()}
                      </span>
                    )}
                  </div>
                </div>

                <div className="sm:pl-4 min-w-0">
                  <div className="text-[11px] font-medium text-[var(--text-subtle)]">
                    Max HP
                  </div>
                  <div className="mt-1 tabular-nums-ui flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                    <span className="font-display text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                      <DossierMetricValue
                        value={
                          compendiumDossier?.hp_max ??
                          compendiumEntry?.hp_max ??
                          0
                        }
                      />
                    </span>
                    {compendiumDossier && (
                      <span className="text-[10.5px] text-[var(--text-subtle)] whitespace-nowrap">
                        base {compendiumDossier.hp_base.toLocaleString()}
                      </span>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Gliding Underline Sub-Tabs (Kit · Passives & Appends · CE & Codes) */}
          {subTabOptions.length > 1 && (
            <ProfileTabs
              value={activeTab}
              options={subTabOptions}
              onChange={setActiveTab}
              accentColor={rarityPal.cssVar}
              className="relative z-10 px-2"
            />
          )}

          {/* Active Sub-Tab Body */}
          <div className="relative z-10 min-w-0 flex-1">
            {!isSupport && loadingCompendium && !compendiumDossier ? (
              <div className="flex items-center gap-3 px-5 py-8 text-[12.5px] text-[var(--text-muted)]">
                <PixelLoader variant="verifying" size={14} color={FGO_ACCENT} />
                <span>Loading full Servant kit from Atlas Academy…</span>
              </div>
            ) : !isSupport && compendiumError && !compendiumDossier ? (
              <div className="px-5 py-6 text-[12px] text-[var(--tone-error)]">
                {compendiumError}
              </div>
            ) : (
              <ProfileTabPanel tabKey={`${servantIdentityKey}-${activeTab}`} direction={subTabDir}>
                {activeTab === "kit" && supportServant && (
                  <div className="divide-y divide-[var(--border-hairline)]">
                    {supportServant.noble_phantasm && (
                      <NoblePhantasmCard
                        np={supportServant.noble_phantasm}
                        activeStageIdx={stageIdx}
                        showLevel
                        resetKey={servantIdentityKey}
                      />
                    )}
                    <ActiveSkillsAccordion
                      skills={supportServant.skills}
                      showLevel
                      resetKey={servantIdentityKey}
                      accentColor={classColor}
                      activeStageIdx={stageIdx}
                    />
                  </div>
                )}

                {activeTab === "kit" && !supportServant && compendiumDossier && (
                  <div className="divide-y divide-[var(--border-hairline)]">
                    {compendiumDossier.noble_phantasm && (
                      <NoblePhantasmCard
                        np={compendiumDossier.noble_phantasm}
                        activeStageIdx={stageIdx}
                        showLevel={false}
                        resetKey={compendiumDossier.id}
                      />
                    )}
                    <ActiveSkillsAccordion
                      skills={compendiumDossier.skills}
                      showLevel={false}
                      resetKey={compendiumDossier.id}
                      accentColor={classColor}
                      activeStageIdx={stageIdx}
                    />
                  </div>
                )}

                {activeTab === "passives" && supportServant && (
                  <PassivesAndAppendsPanel
                    appends={supportServant.append_skills}
                    fallbackAppendLevels={supportServant.append_levels}
                    showAppendLevel
                    accentColor={classColor}
                  />
                )}

                {activeTab === "passives" &&
                  !supportServant &&
                  compendiumDossier && (
                    <PassivesAndAppendsPanel
                      passives={compendiumDossier.passive_skills}
                      appends={compendiumDossier.append_skills}
                      showAppendLevel={false}
                      accentColor={classColor}
                    />
                  )}

                {activeTab === "equipment" && supportServant && (
                  <EquipmentDetailsPanel
                    ce={supportServant.ce}
                    cards={supportServant.cards}
                    commandCodes={supportServant.command_codes}
                    onOpenLightbox={onOpenLightbox}
                  />
                )}
              </ProfileTabPanel>
            )}
          </div>
        </motion.div>
      </div>
    </section>
  );
}

function EventBannerRibbon({
  bannerUrl,
  name,
  compact = false,
  onOpenLightbox,
}: {
  bannerUrl?: string;
  name: string;
  compact?: boolean;
  onOpenLightbox?: (state: LightboxState) => void;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [bannerUrl]);

  if (!bannerUrl || failed) return null;

  return (
    <button
      type="button"
      onClick={() => onOpenLightbox?.({ src: bannerUrl, label: name })}
      title="Click to inspect event banner"
      className={cn(
        "btn-press group/banner block overflow-hidden text-left focus-visible:outline-none",
        compact ? "mb-2 max-w-[268px]" : "mb-2.5 w-full max-w-[368px]"
      )}
    >
      <img
        src={bannerUrl}
        alt={name}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-auto w-full object-contain transition-transform duration-150 group-hover/banner:scale-[1.015]"
      />
    </button>
  );
}

/* ===========================
   5. TAB 1 — SUMMARY
=========================== */

function SummaryTab({
  data,
  fetchedAnchorMs,
  weeklyCheckedIds,
  onToggleWeeklyId,
  onInspectSupportServant,
  onJumpToSupport,
  onJumpToEvents,
  onOpenLightbox,
  onRefresh,
  syncing,
}: {
  data: FgoProfile;
  fetchedAnchorMs: number;
  weeklyCheckedIds: number[];
  onToggleWeeklyId: (id: number) => void;
  onInspectSupportServant: (deckKey: string, servantIdx: number) => void;
  onJumpToSupport: () => void;
  onJumpToEvents: () => void;
  onOpenLightbox: (state: LightboxState) => void;
  onRefresh: (force?: boolean) => void;
  syncing: boolean;
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();

  const firstDeck = data.decks[0] ?? null;
  const spotlightServants = useMemo(
    () => (firstDeck ? firstDeck.servants.slice(0, 9) : []),
    [firstDeck]
  );

  const [spotlightIdx, setSpotlightIdx] = useState(0);
  const [spotlightDir, setSpotlightDir] = useState<1 | -1>(1);

  useEffect(() => {
    setSpotlightIdx((prev) =>
      spotlightServants.length === 0
        ? 0
        : Math.min(prev, spotlightServants.length - 1)
    );
  }, [spotlightServants.length]);

  const safeSpotlightIdx =
    spotlightServants.length > 0
      ? Math.min(spotlightIdx, spotlightServants.length - 1)
      : 0;
  const spotlightServant = spotlightServants[safeSpotlightIdx] ?? null;

  const selectSpotlightSlot = useCallback(
    (nextIdx: number) => {
      if (nextIdx === safeSpotlightIdx) return;
      setSpotlightDir(nextIdx > safeSpotlightIdx ? 1 : -1);
      setSpotlightIdx(nextIdx);
    },
    [safeSpotlightIdx]
  );

  const deckInvestment = useMemo(
    () => (firstDeck ? computeDeckInvestment(firstDeck.servants) : null),
    [firstDeck]
  );

  const topEvents = useMemo(() => {
    const combined: FgoEventItem[] = [
      ...data.active_events,
      ...data.active_campaigns,
    ];
    return combined
      .slice()
      .sort((a, b) => (a.ended_at || Infinity) - (b.ended_at || Infinity))
      .slice(0, 4);
  }, [data.active_events, data.active_campaigns]);

  const weeklyGroup = data.weekly_missions;
  const weeklyTotal = weeklyGroup?.missions.length ?? 0;
  const weeklyDone = weeklyGroup
    ? weeklyGroup.missions.filter((m) => weeklyCheckedIds.includes(m.id)).length
    : 0;
  const weeklyPct =
    weeklyTotal > 0 ? Math.min(100, Math.round((weeklyDone / weeklyTotal) * 100)) : 0;

  const spotlightRarityPal = spotlightServant
    ? getRarityColor(spotlightServant.rarity)
    : getRarityColor(5);
  const spotlightClassColor = spotlightServant
    ? getClassColor(spotlightServant.class_name)
    : FGO_ACCENT;
  const spotlightKey =
    firstDeck && spotlightServant
      ? getSupportServantKey(firstDeck.key, spotlightServant)
      : "none";
  const spotlightIsGrailed = Boolean(
    spotlightServant &&
      spotlightServant.level > getFgoNaturalLevelCap(spotlightServant.rarity)
  );
  const spotlightAllSkillsMax = Boolean(
    spotlightServant &&
      spotlightServant.skill_levels.length >= 3 &&
      spotlightServant.skill_levels.slice(0, 3).every((lv) => lv >= 10)
  );
  const spotlightCeSummary = useMemo(() => {
    if (!spotlightServant?.ce) return "";
    const active =
      spotlightServant.ce.mlb && spotlightServant.ce.mlb_effect
        ? spotlightServant.ce.mlb_effect
        : spotlightServant.ce.effect;
    return summarizeFgoEffect(active);
  }, [spotlightServant]);

  return (
    <div className="space-y-5">
      {/* BAND 1 — Full-Width Live Chaldea Support Spotlight + 9-Slot Class Selector Strip */}
      {firstDeck && spotlightServant ? (
        <div>
          <section
            aria-label="Live Chaldea support spotlight"
            className="surface-card relative rounded-2xl overflow-hidden transition-[background-image] duration-300"
            style={{
              backgroundImage: `radial-gradient(560px 360px at 18% 30%, color-mix(in srgb, ${spotlightRarityPal.bright} 16%, transparent), transparent 74%)`,
            }}
          >
            <div className="grid grid-cols-1 md:grid-cols-12 min-h-[296px]">
              {/* Left Art Plate — Overlapped Simultaneous Directional Slide (Zero Blank Flash!) */}
              <div className="relative min-h-[248px] md:min-h-[304px] md:col-span-4 overflow-hidden">
                <AnimatePresence initial={false} custom={spotlightDir}>
                  <motion.div
                    key={spotlightKey}
                    custom={spotlightDir}
                    initial={
                      enableAnimations
                        ? { opacity: 0, x: spotlightDir * 30, scale: 1.035 }
                        : false
                    }
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    exit={
                      enableAnimations
                        ? { opacity: 0, x: spotlightDir * -24, scale: 0.975 }
                        : undefined
                    }
                    transition={
                      enableAnimations ? deckSpring : instantTransition
                    }
                    className="absolute inset-0 z-10"
                  >
                    <PortraitFrame
                      src={
                        spotlightServant.portrait_url ||
                        spotlightServant.face_url
                      }
                      fallbackSrc={spotlightServant.face_url}
                      alt={spotlightServant.name}
                      variant="bust"
                      focalPosition="50% 16%"
                      scrim={false}
                      accentColor={spotlightRarityPal.bright}
                      className="!absolute inset-0 h-full w-full !bg-transparent"
                    />
                  </motion.div>
                </AnimatePresence>

                {/* Smooth right-edge gradient dissolve into --bg-surface */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-20 hidden md:block"
                  style={{
                    background:
                      "linear-gradient(to right, transparent 40%, color-mix(in srgb, var(--bg-surface) 54%, transparent) 72%, var(--bg-surface) 98%)",
                  }}
                />
                {/* Soft bottom fade */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-16"
                  style={{
                    background:
                      "linear-gradient(to top, var(--bg-surface) 0%, color-mix(in srgb, var(--bg-surface) 58%, transparent) 44%, transparent 100%)",
                  }}
                />
              </div>

              {/* Right Spotlight Build Sheet (Full 8-col Breathing Room, Crisp Directional Glide) */}
              <motion.div
                key={`fgo-spotlight-sheet-${spotlightKey}`}
                initial={
                  enableAnimations
                    ? { opacity: 0, x: spotlightDir * 14 }
                    : false
                }
                animate={{ opacity: 1, x: 0 }}
                transition={
                  enableAnimations
                    ? { duration: 0.21, ease: gentleEase }
                    : instantTransition
                }
                className={cn(
                  "md:col-span-8 relative z-20 px-6 py-4.5 flex flex-col justify-between gap-3.5 overflow-hidden",
                  showDitherTextures && "surface-dot-grid"
                )}
              >
                {/* Halcyon dither bloom + whisper ASCII halftone strictly in open negative space */}
                <ProfileDitherOverlay
                  className="right-0 top-0 h-32 w-56 max-w-[52%] opacity-[0.24]"
                  style={{
                    maskImage: CORNER_DITHER_TR_MASK,
                    WebkitMaskImage: CORNER_DITHER_TR_MASK,
                    backgroundPosition: hashProfileDitherOffset(
                      `fgo-spot:${spotlightKey}`
                    ),
                  }}
                />
                <AsciiHalftoneAccent
                  variant="corner"
                  className="absolute right-6 bottom-[54px] hidden sm:block text-right opacity-90"
                />

                {/* Header: Servant Name + Class / Stars / Lv / NP */}
                <div className="space-y-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] leading-tight text-[var(--text-primary)] truncate">
                      {sanitizeFgoName(spotlightServant.name)}
                    </h2>
                    <span className="shrink-0 text-[11px] font-medium text-[var(--text-subtle)]">
                      {firstDeck.label} ·{" "}
                      {formatSlotShortLabel(
                        spotlightServant.slot_class,
                        spotlightServant.class_name
                      )}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[var(--text-muted)]">
                    <span
                      className="font-medium"
                      style={{ color: spotlightClassColor }}
                    >
                      {formatClassName(spotlightServant.class_name)}
                    </span>
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-subtle)]/65"
                    >
                      ·
                    </span>
                    <span
                      aria-label={`${spotlightServant.rarity} star`}
                      className="tabular-nums-ui font-semibold"
                      style={{ color: spotlightRarityPal.cssVar }}
                    >
                      {spotlightServant.rarity}★
                    </span>
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-subtle)]/65"
                    >
                      ·
                    </span>
                    <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                      Lv. {spotlightServant.level}
                    </span>
                    <span
                      aria-hidden="true"
                      className="text-[var(--text-subtle)]/65"
                    >
                      ·
                    </span>
                    <span
                      className="tabular-nums-ui font-semibold"
                      style={{
                        color:
                          spotlightServant.np_level >= 5
                            ? FGO_GOLD
                            : FGO_ACCENT,
                      }}
                    >
                      NP{spotlightServant.np_level}
                    </span>
                    {spotlightServant.attribute && (
                      <>
                        <span
                          aria-hidden="true"
                          className="text-[var(--text-subtle)]/65"
                        >
                          ·
                        </span>
                        <span>{formatAttribute(spotlightServant.attribute)}</span>
                      </>
                    )}
                  </div>
                </div>

                {/* 4 Headline Combat Metrics */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-2.5 sm:divide-x sm:divide-white/[0.06] pt-0.5">
                  <div className="sm:pr-3 min-w-0">
                    <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                      Level
                    </div>
                    <div className="mt-1 flex items-baseline gap-1.5">
                      <span className="font-display tabular-nums-ui text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)] whitespace-nowrap">
                        <DossierMetricValue
                          value={`Lv. ${spotlightServant.level}`}
                        />
                      </span>
                      {spotlightIsGrailed && (
                        <span
                          className="text-[10.5px] font-semibold shrink-0"
                          style={{ color: FGO_GOLD }}
                        >
                          Grailed
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="sm:px-4 min-w-0">
                    <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                      ATK
                    </div>
                    <div className="mt-1 tabular-nums-ui flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                      <span className="font-display text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)] whitespace-nowrap">
                        <DossierMetricValue value={spotlightServant.atk} />
                      </span>
                      {spotlightServant.fou_atk > 0 && (
                        <span
                          className="text-[10.5px] font-semibold whitespace-nowrap"
                          style={{ color: FGO_GOLD }}
                        >
                          +{spotlightServant.fou_atk.toLocaleString()} Fou
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="sm:px-4 min-w-0">
                    <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                      HP
                    </div>
                    <div className="mt-1 tabular-nums-ui flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                      <span className="font-display text-[20px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)] whitespace-nowrap">
                        <DossierMetricValue value={spotlightServant.hp} />
                      </span>
                      {spotlightServant.fou_hp > 0 && (
                        <span
                          className="text-[10.5px] font-semibold whitespace-nowrap"
                          style={{ color: FGO_QUICK }}
                        >
                          +{spotlightServant.fou_hp.toLocaleString()} Fou
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="sm:pl-4 min-w-0">
                    <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
                      Active skills
                    </div>
                    <div
                      className="mt-1 font-display tabular-nums-ui text-[19px] font-semibold leading-none tracking-[-0.02em] whitespace-nowrap"
                      style={{
                        color: spotlightAllSkillsMax
                          ? FGO_GOLD
                          : "var(--text-primary)",
                      }}
                    >
                      {formatSkillLevels(spotlightServant.skill_levels)}
                    </div>
                  </div>
                </div>

                {/* Compact Equipped Craft Essence & Command Codes Row */}
                <div className="border-t border-white/[0.06] pt-3 space-y-2">
                  {spotlightServant.ce ? (
                    <div className="flex items-center gap-2.5 min-w-0">
                      <SafeIcon
                        src={
                          spotlightServant.ce.face_url ||
                          spotlightServant.ce.portrait_url
                        }
                        alt={spotlightServant.ce.name}
                        fallbackText="CE"
                        fit="cover"
                        className="h-9 w-9 shrink-0 rounded-md bg-white/[0.03] ring-1 ring-white/[0.08]"
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span
                            className="text-[12.5px] font-medium text-[var(--text-primary)] truncate"
                            title={sanitizeFgoName(spotlightServant.ce.name)}
                          >
                            {sanitizeFgoName(spotlightServant.ce.name)}
                          </span>
                          <span className="tabular-nums-ui shrink-0 text-[11px] font-medium text-[var(--text-secondary)]">
                            Lv. {spotlightServant.ce.level} ·{" "}
                            {spotlightServant.ce.rarity}★
                            {spotlightServant.ce.mlb && (
                              <span
                                className="ml-1.5 font-semibold"
                                style={{ color: FGO_GOLD }}
                              >
                                MLB
                              </span>
                            )}
                          </span>
                        </div>
                        {spotlightCeSummary && (
                          <div className="text-[11px] text-[var(--text-muted)] truncate">
                            {spotlightCeSummary}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="text-[11.5px] text-[var(--text-subtle)]">
                      No Craft Essence equipped
                    </div>
                  )}

                  {(spotlightServant.cards.length > 0 ||
                    spotlightServant.command_codes.length > 0) && (
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]">
                      {spotlightServant.cards.length > 0 && (
                        <div className="inline-flex items-center gap-1">
                          <span className="text-[var(--text-subtle)] mr-1">
                            Deck
                          </span>
                          {spotlightServant.cards
                            .slice(0, 5)
                            .map((card, idx) => {
                              const cp = getCardPalette(card);
                              return (
                                <span
                                  key={`${card}-${idx}`}
                                  title={cp.label}
                                  className="inline-flex h-4.5 w-4.5 items-center justify-center rounded text-[10px] font-semibold leading-none"
                                  style={{
                                    color: cp.color,
                                    backgroundColor: `color-mix(in srgb, ${cp.color} 14%, transparent)`,
                                  }}
                                >
                                  {cp.short}
                                </span>
                              );
                            })}
                        </div>
                      )}
                      {spotlightServant.command_codes.length > 0 && (
                        <>
                          <span
                            aria-hidden="true"
                            className="text-[var(--text-subtle)]/60"
                          >
                            ·
                          </span>
                          <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                            {spotlightServant.command_codes.length} Command Code
                            {spotlightServant.command_codes.length === 1
                              ? ""
                              : "s"}{" "}
                            engraved
                          </span>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {/* Action Footer */}
                <div className="border-t border-white/[0.06] pt-3 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onInspectSupportServant(firstDeck.key, safeSpotlightIdx)
                    }
                    className="btn-tactile btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)]"
                  >
                    <span>Inspect Saint Graph</span>
                    <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={onJumpToSupport}
                    className="btn-press inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-white/[0.05] hover:text-[var(--text-primary)]"
                  >
                    <span>Support Setup</span>
                    <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
                  </button>
                </div>
              </motion.div>
            </div>
          </section>

          {/* Compact 9-Slot Class Support Strip (Hollow Glowing layoutId Focus Ring) */}
          {spotlightServants.length > 1 && (
            <div
              role="listbox"
              aria-label="Featured support slots"
              className="mt-2.5 grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2"
            >
              {spotlightServants.map((sv, idx) => {
                const svKey = getSupportServantKey(firstDeck.key, sv);
                const isActive = idx === safeSpotlightIdx;
                const cColor = getClassColor(sv.class_name);
                const rPal = getRarityColor(sv.rarity);
                const slotLabel = formatSlotShortLabel(
                  sv.slot_class,
                  sv.class_name
                );

                return (
                  <motion.button
                    key={svKey}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    whileHover={enableAnimations ? { y: -1.5 } : undefined}
                    whileTap={enableAnimations ? { scale: 0.985 } : undefined}
                    transition={snappySpring}
                    onClick={() => selectSpotlightSlot(idx)}
                    title={`${sanitizeFgoName(sv.name)} · ${slotLabel} · Lv. ${sv.level} · NP${sv.np_level} · ${formatSkillLevelsCompact(sv.skill_levels)}`}
                    style={
                      isActive
                        ? {
                            backgroundColor: `color-mix(in srgb, ${cColor} 12%, var(--bg-elevated))`,
                          }
                        : undefined
                    }
                    className={cn(
                      "group relative flex flex-col items-center gap-1.5 rounded-xl border px-1.5 py-2 text-center transition-[background-color,border-color,color] duration-200",
                      isActive
                        ? "z-20 border-transparent text-[var(--text-primary)]"
                        : "z-0 border-white/[0.06] bg-[var(--bg-surface)]/80 text-[var(--text-secondary)] hover:border-white/[0.14] hover:bg-[var(--bg-elevated)]"
                    )}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="fgo-spotlight-active-frame"
                        aria-hidden="true"
                        transition={
                          enableAnimations ? pillSpring : instantTransition
                        }
                        style={{
                          backgroundColor: "transparent",
                          boxShadow: `inset 0 0 0 1.5px color-mix(in srgb, ${cColor} 78%, transparent), 0 0 16px -4px color-mix(in srgb, ${cColor} 36%, transparent)`,
                        }}
                        className="pointer-events-none absolute inset-0 z-20 rounded-xl"
                      />
                    )}

                    <span
                      className="relative z-10 text-[9.5px] font-medium leading-none truncate max-w-full"
                      style={{
                        color: isActive ? cColor : "var(--text-subtle)",
                      }}
                    >
                      {slotLabel}
                    </span>

                    <div className="relative z-10 h-10 w-10 shrink-0 overflow-hidden rounded-lg">
                      <PortraitFrame
                        src={sv.face_url || sv.portrait_url}
                        fallbackSrc={sv.portrait_url}
                        alt={sv.name}
                        variant="avatar"
                        isCroppedFace
                        accentColor={rPal.cssVar}
                        className="h-full w-full rounded-lg border-0 transition-transform duration-200 group-hover:scale-[1.05]"
                      />
                    </div>

                    <div className="relative z-10 w-full min-w-0 space-y-0.5">
                      <div className="line-clamp-2 min-h-[24px] text-[10.5px] font-medium leading-[1.15] text-[var(--text-primary)]">
                        {sanitizeFgoName(sv.name)}
                      </div>
                      <div className="tabular-nums-ui flex items-center justify-center gap-1 text-[9.5px] leading-none text-[var(--text-muted)]">
                        <span>Lv.{sv.level}</span>
                        <span
                          aria-hidden="true"
                          className="text-[var(--text-subtle)]/50"
                        >
                          ·
                        </span>
                        <span
                          className="font-semibold"
                          style={{
                            color: sv.np_level >= 5 ? FGO_GOLD : FGO_ACCENT,
                          }}
                        >
                          NP{sv.np_level}
                        </span>
                      </div>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <section className="surface-card rounded-2xl px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
              No Rayshift Support Decks synced yet
            </div>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              {data.account.region === "NA" || data.account.region === "JP"
                ? "Look up your Friend Code once on Rayshift.io so your public Support Setup is indexed, then click Refresh."
                : `Rayshift public support indexing covers NA and JP servers. You can still browse live ${data.account.region} events, missions, and the Servant Index here.`}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openProfileExternal("https://rayshift.io/lookup")}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <span>Index on Rayshift.io</span>
              <ExternalLink aria-hidden="true" className="h-3 w-3" />
            </button>
            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.97 } : undefined}
              transition={snappySpring}
              disabled={syncing}
              onClick={() => onRefresh(true)}
              className="btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
            >
              {syncing ? (
                <PixelLoader variant="verifying" size={12} />
              ) : (
                <RefreshCw aria-hidden="true" className="h-3 w-3" />
              )}
              <span>{syncing ? "Syncing…" : "Refresh"}</span>
            </motion.button>
          </div>
        </section>
      )}

      {/* Below the Fold — Support Deck Summary Metrics Hairline Rail */}
      {deckInvestment && firstDeck && (
        <DeckInvestmentRail
          investment={deckInvestment}
          label={firstDeck.label}
        />
      )}

      {/* BAND 2 — Server Resets & Today's Chaldea Gate */}
      <section
        className={cn(
          "surface-card relative overflow-hidden rounded-2xl border-white/[0.06] grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]",
          showDitherTextures && "surface-dot-grid"
        )}
      >
        <ProfileDitherOverlay
          className="right-0 bottom-0 h-24 w-48 max-w-[60%] opacity-[0.22]"
          style={{
            maskImage: CORNER_DITHER_BR_MASK,
            WebkitMaskImage: CORNER_DITHER_BR_MASK,
            backgroundPosition: hashProfileDitherOffset(
              `fgo-gate:${data.daily_gate.day_name}`
            ),
          }}
        />

        {/* Server Resets */}
        <div className="lg:col-span-6 relative z-10 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
              <CalendarClock
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: FGO_ACCENT }}
              />
              <span>Server resets</span>
            </span>
            <span className="text-[11px] font-medium text-[var(--text-muted)]">
              {data.daily_gate.day_name} · {data.daily_gate.server_label}
            </span>
          </div>

          <div className="grid grid-cols-2 divide-x divide-white/[0.06]">
            <div className="pr-4">
              <div className="text-[11px] font-medium text-[var(--text-subtle)]">
                Daily login reset
              </div>
              <LiveFgoResetValue
                initialSecs={data.daily_gate.daily_reset_in_secs}
                periodSecs={86400}
                fetchedAnchorMs={fetchedAnchorMs}
                mode="daily"
              />
            </div>
            <div className="pl-4">
              <div className="text-[11px] font-medium text-[var(--text-subtle)]">
                Weekly mission reset
              </div>
              <LiveFgoResetValue
                initialSecs={data.daily_gate.weekly_reset_in_secs}
                periodSecs={604800}
                fetchedAnchorMs={fetchedAnchorMs}
                mode="weekly"
              />
            </div>
          </div>
        </div>

        {/* Today's Chaldea Gate */}
        <div className="lg:col-span-6 relative z-10 p-4 sm:p-5 bg-[var(--bg-recessed)]/50 space-y-2.5 flex flex-col justify-center">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)]">
              <Flame
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: FGO_GOLD }}
              />
              <span>Today&apos;s Chaldea Gate</span>
            </span>
          </div>

          <div className="divide-y divide-white/[0.05]">
            <div className="flex flex-wrap items-baseline justify-between gap-2 py-1.5 first:pt-0 text-[12px]">
              <span className="text-[var(--text-muted)]">Ember Gathering</span>
              <div className="flex flex-wrap items-center justify-end gap-y-1">
                {data.daily_gate.ember_classes.length > 0 ? (
                  data.daily_gate.ember_classes.map((cls, idx) => {
                    const cColor = getClassColor(cls);
                    return (
                      <span key={cls} className="inline-flex items-center">
                        {idx > 0 && (
                          <span
                            aria-hidden="true"
                            className="mx-1.5 text-[var(--text-subtle)]/70 select-none"
                          >
                            ·
                          </span>
                        )}
                        <span
                          className="inline-flex items-center gap-1.5 text-[11.5px] font-medium"
                          style={{ color: cColor }}
                        >
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: cColor }}
                          />
                          <span>{formatClassName(cls)}</span>
                        </span>
                      </span>
                    );
                  })
                ) : (
                  <span className="text-[var(--text-subtle)]">—</span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-baseline justify-between gap-2 py-1.5 last:pb-0 text-[12px]">
              <span className="text-[var(--text-muted)]">Training Ground</span>
              <span
                className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold"
                style={{
                  color: getClassColor(data.daily_gate.training_class),
                }}
              >
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{
                    backgroundColor: getClassColor(
                      data.daily_gate.training_class
                    ),
                  }}
                />
                <span>{formatClassName(data.daily_gate.training_class)}</span>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* BAND 3 — Live Events & Weekly Master Missions Quick Glance */}
      <section className="surface-card rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
        {/* Left: Live Events & Campaigns */}
        <div className="lg:col-span-7 flex flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 sm:px-5 py-3">
            <span className="inline-flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
              <Trophy
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: FGO_GOLD }}
              />
              <span>Live events &amp; campaigns</span>
            </span>
            <button
              type="button"
              onClick={onJumpToEvents}
              className="btn-press inline-flex items-center gap-1 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <span>View all</span>
              <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          </div>

          {topEvents.length > 0 ? (
            <div className="divide-y divide-[var(--border-hairline)]">
              {topEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="px-4 sm:px-5 py-3"
                >
                  <EventBannerRibbon
                    bannerUrl={ev.banner_url}
                    name={ev.name}
                    compact
                    onOpenLightbox={onOpenLightbox}
                  />
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => openProfileExternal(ev.atlas_url)}
                        className="text-left text-[12.5px] font-medium text-[var(--text-primary)] hover:underline underline-offset-2 truncate block max-w-full"
                      >
                        {ev.name}
                      </button>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                        <span>{ev.category || ev.event_type || "Event"}</span>
                        {formatUnixShortDate(ev.ended_at) && (
                          <>
                            <span className="text-[var(--text-subtle)]">·</span>
                            <span>Ends {formatUnixShortDate(ev.ended_at)}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <LiveFgoEventCountdown endedAt={ev.ended_at} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="px-5 py-6 text-[12px] text-[var(--text-muted)]">
              No active events or campaigns reported for {data.account.region} right now.
            </div>
          )}
        </div>

        {/* Right: Weekly Master Missions Glance */}
        <div className="lg:col-span-5 flex flex-col bg-[var(--bg-recessed)]/45">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 sm:px-5 py-3">
            <span className="inline-flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
              <CalendarCheck
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0"
                style={{
                  color:
                    weeklyTotal > 0 && weeklyDone >= weeklyTotal
                      ? "var(--tone-success)"
                      : FGO_ACCENT,
                }}
              />
              <span>Weekly Master Missions</span>
            </span>
            <button
              type="button"
              onClick={onJumpToEvents}
              className="btn-press inline-flex items-center gap-1 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <span>Checklist</span>
              <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          </div>

          {weeklyGroup ? (
            <div className="flex-1 flex flex-col">
              <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--border-hairline)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="tabular-nums-ui flex items-baseline gap-1.5">
                    <span
                      className="font-display text-[22px] font-semibold leading-none"
                      style={{
                        color:
                          weeklyTotal > 0 && weeklyDone >= weeklyTotal
                            ? "var(--tone-success)"
                            : "var(--text-primary)",
                      }}
                    >
                      <DossierMetricValue value={weeklyDone} />
                    </span>
                    <span className="text-[12px] text-[var(--text-muted)]">
                      / {weeklyTotal} completed
                    </span>
                  </div>
                  <EndgameResetPill
                    {...formatEndgameCountdown(weeklyGroup.ended_at)}
                    cleared={weeklyTotal > 0 && weeklyDone >= weeklyTotal}
                  />
                </div>
                <DotMatrixBar
                  percent={weeklyPct}
                  color={
                    weeklyTotal > 0 && weeklyDone >= weeklyTotal
                      ? "var(--tone-success)"
                      : FGO_ACCENT
                  }
                  size="xs"
                  ariaLabel="Weekly Master Missions"
                />
              </div>

              <div className="divide-y divide-[var(--border-hairline)]">
                {weeklyGroup.missions.map((m) => {
                  const checked = weeklyCheckedIds.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      onClick={() => onToggleWeeklyId(m.id)}
                      className="btn-press flex w-full items-start gap-2.5 px-4 sm:px-5 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]/45"
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors",
                          checked
                            ? "border-[var(--tone-success)] bg-[var(--tone-success)]/20 text-[var(--tone-success)]"
                            : "border-[var(--border-strong)] bg-[var(--bg-canvas)] text-transparent"
                        )}
                      >
                        <Check className="h-3 w-3" />
                      </span>
                      <span
                        className={cn(
                          "text-[12px] leading-snug",
                          checked
                            ? "line-through text-[var(--text-subtle)]"
                            : "text-[var(--text-secondary)]"
                        )}
                      >
                        {m.detail}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="px-5 py-6 text-[12px] text-[var(--text-muted)]">
              No active weekly mission cycle returned from Atlas Academy.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

/* ===========================
   6. TAB 2 — SUPPORT SETUP
=========================== */

function SupportSetupTab({
  data,
  activeDeckKey,
  onSelectDeckKey,
  onInspectServant,
  onOpenLightbox,
  onRefresh,
  syncing,
}: {
  data: FgoProfile;
  activeDeckKey: string;
  onSelectDeckKey: (key: string) => void;
  onInspectServant: (deckKey: string, servantIndex: number) => void;
  onOpenLightbox: (state: LightboxState) => void;
  onRefresh: (force?: boolean) => void;
  syncing: boolean;
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const activeDeck =
    data.decks.find((d) => d.key === activeDeckKey) ?? data.decks[0] ?? null;

  const deckInvestment = useMemo(
    () => (activeDeck ? computeDeckInvestment(activeDeck.servants) : null),
    [activeDeck]
  );

  const deckOptions = useMemo<readonly SegmentedOption<string>[]>(
    () =>
      data.decks.map((d) => ({
        id: d.key,
        label: d.label,
      })),
    [data.decks]
  );

  if (!activeDeck) {
    return (
      <section
        className={cn(
          "surface-card-lifted relative overflow-hidden rounded-2xl border-white/[0.06] p-6",
          showDitherTextures && "surface-dot-grid"
        )}
      >
        <ProfileDitherOverlay
          className="right-0 top-0 h-28 w-52 max-w-[65%] opacity-[0.30]"
          style={{
            maskImage: CORNER_DITHER_TR_MASK,
            WebkitMaskImage: CORNER_DITHER_TR_MASK,
            backgroundPosition: "36px 96px",
          }}
        />
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-xl space-y-1">
            <h3 className="text-[14px] font-medium text-[var(--text-primary)]">
              No Support Decks indexed yet
            </h3>
            <p className="m-0 text-[12px] leading-relaxed text-[var(--text-muted)]">
              Halcyon pulls your public FGO Support Decks from Rayshift.io for NA and JP
              Friend Codes. Run a quick lookup on Rayshift.io once, then hit Refresh to
              load your Servants, skills, Command Codes, and Craft Essences.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openProfileExternal("https://rayshift.io/lookup")}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <span>Open Rayshift Lookup</span>
              <ExternalLink aria-hidden="true" className="h-3 w-3" />
            </button>
            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.97 } : undefined}
              transition={snappySpring}
              disabled={syncing}
              onClick={() => onRefresh(true)}
              className="btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
            >
              {syncing ? (
                <PixelLoader variant="verifying" size={12} />
              ) : (
                <RefreshCw aria-hidden="true" className="h-3 w-3" />
              )}
              <span>{syncing ? "Syncing…" : "Refresh"}</span>
            </motion.button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      {/* Single-Row Deck Switcher & Quiet Rayshift Actions */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <SegmentedControl
            value={activeDeck.key}
            options={deckOptions}
            onChange={(key) => onSelectDeckKey(key)}
            variant="subtle"
            size="sm"
          />
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {activeDeck.image_url && (
            <button
              type="button"
              onClick={() =>
                onOpenLightbox({
                  src: activeDeck.image_url,
                  label: `${data.account.master_name || "Chaldea"} — ${activeDeck.label}`,
                })
              }
              className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Image aria-hidden="true" className="h-3.5 w-3.5" />
              <span>View Deck Card</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              openProfileExternal(
                data.account.rayshift_url || "https://rayshift.io/lookup"
              )
            }
            className="btn-press inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <span>Rayshift</span>
            <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Compact Borderless Deck Investment Summary */}
      {deckInvestment && <DeckInvestmentRail investment={deckInvestment} />}

      {/* 5-column Servant Portrait Gallery — opens full-bleed Saint Graph Build Studio */}
      {activeDeck.servants.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {activeDeck.servants.map((sv, idx) => {
            const svKey = getSupportServantKey(activeDeck.key, sv);
            const rarityPal = getRarityColor(sv.rarity);
            const classColor = getClassColor(sv.class_name);

            return (
              <button
                key={svKey}
                type="button"
                onClick={() => onInspectServant(activeDeck.key, idx)}
                style={getInteractiveCardStyle(rarityPal.cssVar, false, {
                  topTint: true,
                })}
                className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl text-left"
              >
                {/* Bust Portrait Bay — matches native 512:724 Saint Graph proportion */}
                <div
                  className="relative aspect-[512/680] w-full overflow-hidden bg-[#131215]"
                  style={{
                    background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${rarityPal.bright} 18%, transparent), #131215 76%)`,
                  }}
                >
                  <PortraitFrame
                    src={sv.portrait_url || sv.face_url}
                    fallbackSrc={sv.face_url}
                    alt={sv.name}
                    variant="bust"
                    focalPosition="50% 14%"
                    scrim={false}
                    accentColor={rarityPal.bright}
                    hoverScale
                    className="h-full w-full !bg-transparent"
                  />

                  {/* Corner Badges: Slot Class (top-left) & NP (top-right) */}
                  <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex items-center justify-between gap-1">
                    <span
                      className="rounded-[5px] bg-[#131215]/88 px-1.5 py-0.5 text-[10px] font-semibold leading-none ring-1 ring-white/10 truncate max-w-[65%]"
                      style={{ color: classColor }}
                    >
                      {formatClassName(sv.slot_class || sv.class_name)}
                    </span>

                    <span
                      className="tabular-nums-ui rounded-[5px] bg-[#131215]/88 px-1.5 py-0.5 text-[10px] font-semibold leading-none ring-1 ring-white/10"
                      style={{
                        color: sv.np_level >= 5 ? FGO_GOLD_HEX : "#ece7df",
                      }}
                    >
                      NP{sv.np_level}
                    </span>
                  </div>
                </div>

                {/* Matte Cozy Dark Footer */}
                <div className="flex flex-1 flex-col justify-between border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-2.5 py-2 space-y-1.5">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1.5 min-w-0">
                      <span
                        title={sanitizeFgoName(sv.name)}
                        className="text-[12px] font-semibold leading-tight text-[var(--text-primary)] truncate"
                      >
                        {sanitizeFgoName(sv.name)}
                      </span>
                      <span className="tabular-nums-ui shrink-0 text-[10.5px] font-medium text-[var(--text-secondary)]">
                        Lv. {sv.level}
                      </span>
                    </div>

                    <div className="tabular-nums-ui flex items-center justify-between gap-1.5 text-[10.5px]">
                      <span
                        className="font-semibold"
                        style={{ color: rarityPal.cssVar }}
                      >
                        {sv.rarity}★
                      </span>
                      <span className="text-[var(--text-muted)]">
                        {formatSkillLevelsCompact(sv.skill_levels)}
                      </span>
                    </div>
                  </div>

                  {/* Equipped CE Mini-Row */}
                  {sv.ce ? (
                    <div className="flex items-center gap-1.5 border-t border-[var(--border-hairline)] pt-1.5 min-w-0">
                      <SafeIcon
                        src={sv.ce.face_url}
                        alt={sv.ce.name}
                        fallbackText="CE"
                        fit="cover"
                        className="h-4.5 w-4.5 shrink-0 rounded-sm"
                      />
                      <span
                        title={sanitizeFgoName(sv.ce.name)}
                        className="text-[10.5px] text-[var(--text-muted)] truncate flex-1"
                      >
                        {sanitizeFgoName(sv.ce.name)}
                      </span>
                      {sv.ce.mlb && (
                        <span
                          className="shrink-0 rounded px-1 py-0.5 text-[9px] font-semibold leading-none"
                          style={{
                            color: FGO_GOLD,
                            backgroundColor:
                              "color-mix(in srgb, var(--fgo-gold, #d6b46a) 18%, transparent)",
                          }}
                        >
                          MLB
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="border-t border-[var(--border-hairline)] pt-1.5 text-[10.5px] text-[var(--text-subtle)]">
                      No Craft Essence
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="surface-card rounded-xl px-5 py-6 text-[12px] text-[var(--text-muted)]">
          This deck currently has no Servants assigned.
        </div>
      )}
    </div>
  );
}

/* ===========================
   7. TAB 3 — EVENTS & MISSIONS
=========================== */

function MissionChecklistGroup({
  group,
  storagePrefix,
  checkedIds,
  onToggleId,
  onMarkAll,
  onClearAll,
  collapsible = false,
  defaultExpanded = true,
}: {
  group: FgoMasterMissionGroup;
  storagePrefix: string;
  checkedIds: number[];
  onToggleId: (missionId: number) => void;
  onMarkAll: () => void;
  onClearAll: () => void;
  collapsible?: boolean;
  defaultExpanded?: boolean;
}) {
  const { enableAnimations } = useVisualPrefs();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const total = group.missions.length;
  const completed = group.missions.filter((m) =>
    checkedIds.includes(m.id)
  ).length;
  const allDone = total > 0 && completed >= total;
  const pct = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;
  const timer = formatEndgameCountdown(group.ended_at);

  return (
    <section
      key={`${storagePrefix}-${group.id}`}
      className="surface-card rounded-xl border-white/[0.06] overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-white/[0.06]">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {collapsible ? (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className="btn-press inline-flex items-center gap-2 text-left min-w-0"
            >
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform duration-200",
                  expanded ? "" : "-rotate-90"
                )}
              />
              <span className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
                {group.title}
              </span>
            </button>
          ) : (
            <div className="flex items-center gap-2 min-w-0">
              <CalendarCheck
                aria-hidden="true"
                className="h-4 w-4 shrink-0"
                style={{ color: allDone ? "var(--tone-success)" : FGO_ACCENT }}
              />
              <h3 className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
                {group.title}
              </h3>
            </div>
          )}

          <span
            className={cn(
              "tabular-nums-ui shrink-0 text-[12px] font-semibold",
              allDone
                ? "text-[var(--tone-success)]"
                : "text-[var(--text-secondary)]"
            )}
          >
            <DossierMetricValue value={`${completed} / ${total}`} />
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <EndgameResetPill
            label={timer.label}
            tier={timer.tier}
            cleared={allDone}
          />
          {expanded && total > 0 && (
            <button
              type="button"
              onClick={allDone ? onClearAll : onMarkAll}
              className="btn-press rounded-md px-2 py-1 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              {allDone ? "Reset" : "Check all"}
            </button>
          )}
        </div>
      </div>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key={`mission-group-body-${group.id}`}
            variants={collapseRevealVariants}
            initial={enableAnimations ? "initial" : false}
            animate="animate"
            exit={enableAnimations ? "exit" : undefined}
            transition={enableAnimations ? undefined : instantTransition}
            className="overflow-hidden !mt-0"
          >
            <div className="px-4 py-2 bg-[var(--bg-recessed)]/50">
              <DotMatrixBar
                percent={pct}
                color={allDone ? "var(--tone-success)" : FGO_ACCENT}
                size="xs"
                simpleHeightClass="h-1"
                ariaLabel={`${group.title} progress`}
              />
            </div>

            <div className="divide-y divide-[var(--border-hairline)]">
              {group.missions.map((mission) => {
                const checked = checkedIds.includes(mission.id);
                return (
                  <button
                    key={mission.id}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => onToggleId(mission.id)}
                    className="btn-press flex w-full items-start gap-3 px-4 sm:px-5 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]/45"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors",
                        checked
                          ? "border-[var(--tone-success)] bg-[var(--tone-success)]/20 text-[var(--tone-success)]"
                          : "border-[var(--border-strong)] bg-[var(--bg-canvas)] text-transparent"
                      )}
                    >
                      <Check className="h-3 w-3" />
                    </span>
                    <span
                      className={cn(
                        "text-[12.5px] leading-relaxed",
                        checked
                          ? "line-through text-[var(--text-subtle)]"
                          : "text-[var(--text-primary)]"
                      )}
                    >
                      {mission.detail}
                    </span>
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

function EventsMissionsTab({
  data,
  fetchedAnchorMs,
  weeklyCheckedIds,
  onToggleWeeklyId,
  onSetWeeklyIds,
  onOpenLightbox,
}: {
  data: FgoProfile;
  fetchedAnchorMs: number;
  weeklyCheckedIds: number[];
  onToggleWeeklyId: (id: number) => void;
  onSetWeeklyIds: (ids: number[]) => void;
  onOpenLightbox: (state: LightboxState) => void;
}) {
  const [campaignChecks, setCampaignChecks] = useState<Record<number, number[]>>(
    () => {
      const init: Record<number, number[]> = {};
      for (const grp of data.campaign_missions) {
        init[grp.id] = readMissionChecklist(
          `halcyon.fgo.campaign_missions.${grp.id}`
        );
      }
      return init;
    }
  );

  useEffect(() => {
    const next: Record<number, number[]> = {};
    for (const grp of data.campaign_missions) {
      next[grp.id] = readMissionChecklist(
        `halcyon.fgo.campaign_missions.${grp.id}`
      );
    }
    setCampaignChecks(next);
  }, [data.campaign_missions]);

  const updateCampaignGroup = (groupId: number, ids: number[]) => {
    setCampaignChecks((prev) => ({ ...prev, [groupId]: ids }));
    writeMissionChecklist(`halcyon.fgo.campaign_missions.${groupId}`, ids);
  };

  const toggleCampaignMission = (groupId: number, missionId: number) => {
    const current = campaignChecks[groupId] ?? [];
    const next = current.includes(missionId)
      ? current.filter((x) => x !== missionId)
      : [...current, missionId];
    updateCampaignGroup(groupId, next);
  };

  const renderEventList = (
    title: string,
    items: FgoEventItem[],
    accent: string,
    emptyText: string
  ) => (
    <section className="surface-card rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 sm:px-5 py-3">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: accent }}
          />
          <h3 className="text-[13px] font-medium text-[var(--text-primary)]">
            {title}
          </h3>
        </div>
        <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
          {items.length} active
        </span>
      </div>

      {items.length > 0 ? (
        <div className="divide-y divide-[var(--border-hairline)]">
          {items.map((ev) => {
            const startLabel = formatUnixShortDate(ev.started_at);
            const endLabel = formatUnixShortDate(ev.ended_at);
            return (
              <div
                key={ev.id}
                className="px-4 sm:px-5 py-3.5"
              >
                <EventBannerRibbon
                  bannerUrl={ev.banner_url}
                  name={ev.name}
                  onOpenLightbox={onOpenLightbox}
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-[13px] font-medium text-[var(--text-primary)]">
                      {ev.name}
                    </div>
                    {(ev.category || startLabel || endLabel) && (
                      <div className="tabular-nums-ui flex flex-wrap items-center gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                        {ev.category && <span>{ev.category}</span>}
                        {ev.category && (startLabel || endLabel) && (
                          <span aria-hidden="true" className="mx-1.5 text-[var(--text-subtle)]/70">
                            ·
                          </span>
                        )}
                        {(startLabel || endLabel) && (
                          <span>
                            {startLabel ? `${startLabel} – ` : "Ends "}
                            {endLabel || "TBD"}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <LiveFgoEventCountdown endedAt={ev.ended_at} />
                    {ev.atlas_url && (
                      <button
                        type="button"
                        onClick={() => openProfileExternal(ev.atlas_url)}
                        title="Open on Atlas Academy DB"
                        className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="px-5 py-5 text-[12px] text-[var(--text-muted)]">
          {emptyText}
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-4">
      {/* Weekly Master Missions */}
      {data.weekly_missions ? (
        <MissionChecklistGroup
          group={data.weekly_missions}
          storagePrefix="weekly"
          checkedIds={weeklyCheckedIds}
          onToggleId={onToggleWeeklyId}
          onMarkAll={() =>
            onSetWeeklyIds(data.weekly_missions!.missions.map((m) => m.id))
          }
          onClearAll={() => onSetWeeklyIds([])}
        />
      ) : (
        <section className="surface-card rounded-xl px-5 py-4 text-[12px] text-[var(--text-muted)]">
          No active weekly Master Missions reported for {data.account.region}.
        </section>
      )}

      {/* Active Events & Active Campaigns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {renderEventList(
          "Active events",
          data.active_events,
          FGO_GOLD,
          `No limited-time events currently running on ${data.account.region}.`
        )}
        {renderEventList(
          "Active campaigns",
          data.active_campaigns,
          FGO_ACCENT,
          `No special campaigns currently running on ${data.account.region}.`
        )}
      </div>

      {/* Limited-Time Campaign Missions */}
      {data.campaign_missions.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between px-0.5">
            <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
              Limited-time campaign missions
            </h3>
            <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
              {data.campaign_missions.length} group
              {data.campaign_missions.length === 1 ? "" : "s"}
            </span>
          </div>
          {data.campaign_missions.map((grp, idx) => (
            <MissionChecklistGroup
              key={grp.id}
              group={grp}
              storagePrefix="campaign"
              checkedIds={campaignChecks[grp.id] ?? []}
              onToggleId={(mId) => toggleCampaignMission(grp.id, mId)}
              onMarkAll={() =>
                updateCampaignGroup(
                  grp.id,
                  grp.missions.map((m) => m.id)
                )
              }
              onClearAll={() => updateCampaignGroup(grp.id, [])}
              collapsible
              defaultExpanded={idx === 0 && data.campaign_missions.length <= 2}
            />
          ))}
        </div>
      )}

      {/* Upcoming Events Radar */}
      {data.upcoming_events.length > 0 && (
        <section className="surface-card rounded-xl overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 sm:px-5 py-3">
            <div className="flex items-center gap-2">
              <Timer
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: FGO_EXTRA }}
              />
              <h3 className="text-[13px] font-medium text-[var(--text-primary)]">
                Upcoming events radar
              </h3>
            </div>
            <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
              {data.upcoming_events.length} scheduled
            </span>
          </div>
          <div className="divide-y divide-[var(--border-hairline)]">
            {data.upcoming_events.map((ev) => (
              <div
                key={ev.id}
                className="px-4 sm:px-5 py-3.5"
              >
                <EventBannerRibbon
                  bannerUrl={ev.banner_url}
                  name={ev.name}
                  onOpenLightbox={onOpenLightbox}
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-[13px] font-medium text-[var(--text-primary)]">
                      {ev.name}
                    </div>
                    {(ev.category || formatUnixShortDate(ev.started_at)) && (
                      <div className="tabular-nums-ui flex flex-wrap items-center gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                        {ev.category && <span>{ev.category}</span>}
                        {ev.category && formatUnixShortDate(ev.started_at) && (
                          <span aria-hidden="true" className="mx-1.5 text-[var(--text-subtle)]/70">
                            ·
                          </span>
                        )}
                        {formatUnixShortDate(ev.started_at) && (
                          <span>Opens {formatUnixShortDate(ev.started_at)}</span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <LiveFgoEventCountdown
                      variant="upcoming"
                      startedAt={ev.started_at}
                      startsInSecs={ev.starts_in_secs}
                      fetchedAnchorMs={fetchedAnchorMs}
                    />
                    {ev.atlas_url && (
                      <button
                        type="button"
                        onClick={() => openProfileExternal(ev.atlas_url)}
                        title="Open on Atlas Academy DB"
                        className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/* ===========================
   8. TAB 4 — SERVANT INDEX (ATLAS ACADEMY)
=========================== */

function getServantCharaGraphUrl(
  entry: FgoServantIndexEntry,
  profileRegion: string
): string {
  const face = entry.face_url ?? "";
  let atlasRegion: "NA" | "JP";
  if (/\/JP\//i.test(face)) {
    atlasRegion = "JP";
  } else if (/\/NA\//i.test(face)) {
    atlasRegion = "NA";
  } else {
    atlasRegion = normalizeRegion(profileRegion) === "NA" ? "NA" : "JP";
  }
  return `https://static.atlasacademy.io/${atlasRegion}/CharaGraph/${entry.id}/${entry.id}a@1.png`;
}

interface IndexedFgoServant {
  entry: FgoServantIndexEntry;
  cleanName: string;
  searchHaystack: string;
  classLabel: string;
  normClass: string;
  isExtra: boolean;
  colStr: string;
  idStr: string;
}

const ServantIndexPortraitCard = memo(function ServantIndexPortraitCard({
  entry,
  cleanName,
  classLabel,
  region,
  index,
  isSelected,
  enableAnimations,
  onSelectIndex,
}: {
  entry: FgoServantIndexEntry;
  cleanName: string;
  classLabel: string;
  region: string;
  index: number;
  isSelected: boolean;
  enableAnimations: boolean;
  onSelectIndex: (index: number) => void;
}) {
  const primarySrc = getServantCharaGraphUrl(entry, region);
  const fallbackSrc = entry.face_url || null;
  const [failedPrimary, setFailedPrimary] = useState<string | null>(null);
  const [failedFallback, setFailedFallback] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const usingFallback = Boolean(
    failedPrimary === primarySrc && fallbackSrc && failedFallback !== fallbackSrc
  );
  const activeSrc =
    failedPrimary !== primarySrc
      ? primarySrc
      : fallbackSrc && failedFallback !== fallbackSrc
      ? fallbackSrc
      : null;

  useLayoutEffect(() => {
    const el = imgRef.current;
    if (el && activeSrc && el.complete && el.naturalWidth > 0) {
      setLoadedSrc(activeSrc);
    }
  }, [activeSrc]);

  const isLoaded = activeSrc !== null && loadedSrc === activeSrc;
  const rPal = getRarityColor(entry.rarity);
  const cColor = getClassColor(entry.class_name);
  const initials = cleanName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");

  const handleImgError = () => {
    if (activeSrc === primarySrc) {
      setFailedPrimary(primarySrc);
    } else if (activeSrc === fallbackSrc) {
      setFailedFallback(fallbackSrc);
    }
  };

  return (
    <button
      type="button"
      aria-pressed={isSelected}
      title={`${cleanName} — ${classLabel} (No. ${entry.collection_no})`}
      onClick={() => onSelectIndex(index)}
      style={getInteractiveCardStyle(rPal.cssVar, isSelected)}
      className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl text-left"
    >
      {/* Vertical Saint Graph Artwork Bay */}
      <div
        className="relative aspect-[5/7] w-full overflow-hidden bg-[#131215]"
        style={{
          background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${rPal.bright} 16%, transparent), #131215 76%)`,
        }}
      >
        {activeSrc ? (
          <img
            ref={imgRef}
            src={activeSrc}
            alt={cleanName}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => setLoadedSrc(activeSrc)}
            onError={handleImgError}
            className={cn(
              "h-full w-full object-cover",
              usingFallback ? "object-center" : "object-top",
              enableAnimations && "img-fade-in portrait-hover-scale",
              enableAnimations
                ? isLoaded
                  ? "opacity-100"
                  : "opacity-0"
                : "opacity-100"
            )}
          />
        ) : (
          <div
            className="flex h-full w-full items-center justify-center text-[15px] font-semibold tracking-tight"
            style={{ color: rPal.bright }}
          >
            {initials || "?"}
          </div>
        )}

        {/* Quiet Top Readability Feather */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 z-10 h-11 bg-gradient-to-b from-[#131215]/70 via-[#131215]/25 to-transparent"
        />

        {/* Quiet Top-Left Collection No. & Top-Right Rarity / Inspecting */}
        <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex items-center justify-between gap-1">
          <span className="tabular-nums-ui text-[10px] font-medium leading-none text-[#ece7df]/85 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
            No. {entry.collection_no}
          </span>
          {isSelected ? (
            <span
              className="rounded-[5px] px-1.5 py-0.5 text-[9.5px] font-semibold leading-none"
              style={{
                color: "#131215",
                backgroundColor: rPal.bright,
              }}
            >
              Inspecting
            </span>
          ) : (
            <span
              className="tabular-nums-ui text-[10.5px] font-semibold leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]"
              style={{ color: rPal.bright }}
            >
              {entry.rarity}★
            </span>
          )}
        </div>

        {/* Clean Bottom Gradient Vignette */}
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[46%] bg-gradient-to-t to-transparent",
            isSelected
              ? "from-[var(--bg-elevated)] via-[var(--bg-elevated)]/45"
              : "from-[var(--bg-surface)] via-[var(--bg-surface)]/45"
          )}
        />

        {/* Servant Name & Class anchored in the Vignette */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-2.5 pb-1.5 pt-6">
          <div className="text-[12.5px] font-semibold leading-tight text-[var(--text-primary)] truncate">
            {cleanName}
          </div>
          <div
            className="mt-0.5 text-[10.5px] font-medium leading-tight truncate"
            style={{ color: cColor }}
          >
            {classLabel}
          </div>
        </div>
      </div>

      {/* Subtle Borderless ATK / HP Footer Metadata */}
      <div className="tabular-nums-ui mt-auto flex items-center justify-between gap-2 px-2.5 pb-2 pt-1 text-[10.5px] text-[var(--text-muted)]">
        <span className="truncate">
          <span className="text-[var(--text-subtle)]">ATK </span>
          {entry.atk_max.toLocaleString()}
        </span>
        <span className="shrink-0">
          <span className="text-[var(--text-subtle)]">HP </span>
          {entry.hp_max.toLocaleString()}
        </span>
      </div>
    </button>
  );
});

function ServantIndexTab({
  region,
  totalInRegion,
  filterState,
  onChangeFilterState,
  onInspectCompendium,
}: {
  region: string;
  totalInRegion: number;
  filterState: ServantIndexFilterState;
  onChangeFilterState: (
    updater:
      | ServantIndexFilterState
      | ((prev: ServantIndexFilterState) => ServantIndexFilterState)
  ) => void;
  onInspectCompendium: (
    results: FgoServantIndexEntry[],
    index: number
  ) => void;
}) {
  const { enableAnimations } = useVisualPrefs();
  const {
    query,
    selectedRarities,
    selectedClasses,
    sortBy,
    viewMode,
    indexPage,
  } = filterState;

  const [catalog, setCatalog] = useState<FgoServantIndexEntry[]>(
    () => fgoServantIndexCache.get(region) ?? []
  );
  const [searching, setSearching] = useState(
    () => !fgoServantIndexCache.has(region)
  );
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchReqIdRef = useRef(0);

  // Load full regional Atlas Academy Servant catalog once & cache in-memory for instant filtering/sorting
  useEffect(() => {
    const cached = fgoServantIndexCache.get(region);
    if (cached) {
      setCatalog(cached);
      setSearching(false);
      setSearchError(null);
      return;
    }

    const reqId = ++searchReqIdRef.current;
    let active = true;
    setSearching(true);
    setSearchError(null);

    searchFgoServants("", undefined, undefined, region)
      .then((list) => {
        if (!active || reqId !== searchReqIdRef.current) return;
        const deduped = new Map<number, FgoServantIndexEntry>();
        for (const sv of list) {
          if (!deduped.has(sv.id)) deduped.set(sv.id, sv);
        }
        const entries = Array.from(deduped.values());
        fgoServantIndexCache.set(region, entries);
        setCatalog(entries);
      })
      .catch((err) => {
        if (!active || reqId !== searchReqIdRef.current) return;
        setSearchError(
          formatErrorMessage(err, "Could not query Atlas Academy Servant index.")
        );
      })
      .finally(() => {
        if (active && reqId === searchReqIdRef.current) {
          setSearching(false);
        }
      });

    return () => {
      active = false;
    };
  }, [region]);

  // Precompute normalized search & display metadata once per catalog load
  const indexedCatalog = useMemo<IndexedFgoServant[]>(
    () =>
      catalog.map((entry) => {
        const cleanName = sanitizeFgoName(entry.name);
        const classLabel = formatClassName(entry.class_name);
        const normClass = entry.class_name.trim().toLowerCase();
        const isExtra = !FGO_STANDARD_CLASS_SET.has(normClass);
        const colStr = String(entry.collection_no);
        const idStr = String(entry.id);
        const searchHaystack = `${entry.name}\n${cleanName}\n${classLabel}\n${normClass}`.toLowerCase();
        return {
          entry,
          cleanName,
          searchHaystack,
          classLabel,
          normClass,
          isExtra,
          colStr,
          idStr,
        };
      }),
    [catalog]
  );

  // Defer search input filtering so typing stays 60fps across all 475+ Servants
  const deferredQuery = useDeferredValue(query);

  // Expand selected rarity buckets to concrete FGO star counts
  const selectedRaritySet = useMemo(() => {
    const set = new Set<number>();
    if (selectedRarities.length === 0) return set;
    for (const id of selectedRarities) {
      const bucket = FGO_INDEX_RARITIES.find((r) => r.id === id);
      if (bucket) {
        for (const n of bucket.rarities) set.add(n);
      }
    }
    return set;
  }, [selectedRarities]);

  const selectedClassTargets = useMemo(
    () => ({
      hasExtra: selectedClasses.includes("Extra"),
      standardSet: new Set(
        selectedClasses
          .filter((cls) => cls !== "Extra")
          .map((cls) => cls.toLowerCase())
      ),
    }),
    [selectedClasses]
  );

  // Instant jank-free client-side filtering & sorting across precomputed 475+ Atlas Academy Servants
  const results = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const numericQuery = q.replace(/^#/, "");
    const hasRarityFilter = selectedRaritySet.size > 0;
    const hasClassFilter = selectedClasses.length > 0;

    const filtered = indexedCatalog.filter((item) => {
      if (hasRarityFilter && !selectedRaritySet.has(item.entry.rarity)) {
        return false;
      }
      if (hasClassFilter) {
        const matches =
          (selectedClassTargets.hasExtra && item.isExtra) ||
          selectedClassTargets.standardSet.has(item.normClass);
        if (!matches) return false;
      }
      if (q) {
        if (
          !item.searchHaystack.includes(q) &&
          item.colStr !== numericQuery &&
          !item.colStr.includes(numericQuery) &&
          item.idStr !== numericQuery
        ) {
          return false;
        }
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case "collection":
          return a.entry.collection_no - b.entry.collection_no;
        case "atk":
          if (b.entry.atk_max !== a.entry.atk_max) {
            return b.entry.atk_max - a.entry.atk_max;
          }
          return b.entry.rarity - a.entry.rarity;
        case "hp":
          if (b.entry.hp_max !== a.entry.hp_max) {
            return b.entry.hp_max - a.entry.hp_max;
          }
          return b.entry.rarity - a.entry.rarity;
        case "name":
          return a.cleanName.localeCompare(b.cleanName);
        case "rarity":
        default:
          if (b.entry.rarity !== a.entry.rarity) {
            return b.entry.rarity - a.entry.rarity;
          }
          return b.entry.collection_no - a.entry.collection_no;
      }
    });
  }, [
    indexedCatalog,
    deferredQuery,
    selectedRaritySet,
    selectedClasses.length,
    selectedClassTargets,
    sortBy,
  ]);

  const resultEntries = useMemo(
    () => results.map((item) => item.entry),
    [results]
  );

  const handleSelectResultIndex = useCallback(
    (resultIndex: number) => {
      onInspectCompendium(resultEntries, resultIndex);
    },
    [onInspectCompendium, resultEntries]
  );

  const setQuery = useCallback(
    (next: string) =>
      onChangeFilterState((prev) => ({ ...prev, query: next, indexPage: 0 })),
    [onChangeFilterState]
  );

  const toggleRarity = useCallback(
    (id: string) =>
      onChangeFilterState((prev) => ({
        ...prev,
        selectedRarities: prev.selectedRarities.includes(id)
          ? prev.selectedRarities.filter((item) => item !== id)
          : [...prev.selectedRarities, id],
        indexPage: 0,
      })),
    [onChangeFilterState]
  );

  const toggleClass = useCallback(
    (id: string) =>
      onChangeFilterState((prev) => ({
        ...prev,
        selectedClasses: prev.selectedClasses.includes(id)
          ? prev.selectedClasses.filter((item) => item !== id)
          : [...prev.selectedClasses, id],
        indexPage: 0,
      })),
    [onChangeFilterState]
  );

  const clearAllFilters = useCallback(() => {
    onChangeFilterState((prev) => ({
      ...prev,
      query: "",
      selectedRarities: [],
      selectedClasses: [],
      indexPage: 0,
    }));
  }, [onChangeFilterState]);

  const hasFilters =
    query.trim().length > 0 ||
    selectedRarities.length > 0 ||
    selectedClasses.length > 0;

  const filterGroups = useMemo<RosterFilterGroup[]>(
    () => [
      {
        id: "rarity",
        label: "Rarity",
        options: FGO_INDEX_RARITIES.map((r) => ({
          id: r.id,
          label: r.label,
          accent: getRarityColor(r.rarities[0]).cssVar,
        })),
        selected: selectedRarities,
        onToggle: toggleRarity,
        onClear: () =>
          onChangeFilterState((prev) => ({
            ...prev,
            selectedRarities: [],
            indexPage: 0,
          })),
      },
      {
        id: "class",
        label: "Class",
        options: FGO_INDEX_CLASSES.map((cls) => ({
          id: cls,
          label: cls,
          accent: cls === "Extra" ? FGO_EXTRA : getClassColor(cls),
        })),
        selected: selectedClasses,
        onToggle: toggleClass,
        onClear: () =>
          onChangeFilterState((prev) => ({
            ...prev,
            selectedClasses: [],
            indexPage: 0,
          })),
      },
    ],
    [
      selectedRarities,
      selectedClasses,
      toggleRarity,
      toggleClass,
      onChangeFilterState,
    ]
  );

  const indexPageCount = Math.max(
    1,
    Math.ceil(results.length / SERVANT_INDEX_PAGE_SIZE)
  );
  const safeIndexPage = Math.min(indexPage, indexPageCount - 1);
  const pageOffset = safeIndexPage * SERVANT_INDEX_PAGE_SIZE;
  const pagedResults = useMemo(
    () => results.slice(pageOffset, pageOffset + SERVANT_INDEX_PAGE_SIZE),
    [results, pageOffset]
  );

  return (
    <div className="space-y-4">
      {/* Unified Multi-Select Servant Index Roster Toolbar */}
      <RosterToolbar
        search={query}
        onSearchChange={setQuery}
        searchPlaceholder={`Search ${totalInRegion > 0 ? totalInRegion.toLocaleString() : ""} ${region} Servants by name, #No., or class…`}
        sortValue={sortBy}
        sortOptions={SERVANT_INDEX_SORT_OPTIONS}
        onSortChange={(val) =>
          onChangeFilterState((prev) => ({
            ...prev,
            sortBy: val as ServantIndexSortKey,
            indexPage: 0,
          }))
        }
        filterGroups={filterGroups}
        viewMode={viewMode}
        viewModeOptions={SERVANT_INDEX_VIEW_OPTIONS}
        onViewModeChange={(val) =>
          onChangeFilterState((prev) => ({
            ...prev,
            viewMode: val as ServantIndexViewMode,
          }))
        }
        totalCount={
          catalog.length > 0
            ? catalog.length
            : totalInRegion > 0
            ? totalInRegion
            : results.length
        }
        filteredCount={results.length}
        itemLabel="servants"
        hasActiveFilters={hasFilters}
        onClearAll={clearAllFilters}
        extraRight={
          searching ? (
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-subtle)]">
              <PixelLoader variant="searching" size={12} />
              <span>Loading index…</span>
            </span>
          ) : undefined
        }
      />

      {/* Search Results — Vertical Saint Graph Cards or Compact List (Opens Full-Bleed Build Studio) */}
      {searchError ? (
        <section className="surface-card rounded-xl px-5 py-4 text-[12px] text-[var(--tone-error)]">
          {searchError}
        </section>
      ) : pagedResults.length > 0 ? (
        <>
          {viewMode === "cards" ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
              {pagedResults.map((item, idx) => (
                <ServantIndexPortraitCard
                  key={`${item.entry.id}-${item.entry.collection_no}`}
                  entry={item.entry}
                  cleanName={item.cleanName}
                  classLabel={item.classLabel}
                  region={region}
                  index={pageOffset + idx}
                  isSelected={false}
                  enableAnimations={enableAnimations}
                  onSelectIndex={handleSelectResultIndex}
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
              {pagedResults.map((item, idx) => {
                const sv = item.entry;
                const rPal = getRarityColor(sv.rarity);
                const cColor = getClassColor(sv.class_name);

                return (
                  <button
                    key={`${sv.id}-${sv.collection_no}`}
                    type="button"
                    onClick={() => handleSelectResultIndex(pageOffset + idx)}
                    style={getInteractiveCardStyle(rPal.cssVar, false)}
                    className="surface-card btn-press group flex flex-col overflow-hidden rounded-xl text-left"
                  >
                    <div className="flex items-center gap-2.5 p-2.5">
                      <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-[#131215] ring-1 ring-[var(--border-hairline)]">
                        <SafeIcon
                          src={sv.face_url}
                          alt={item.cleanName}
                          fallbackText={item.cleanName.slice(0, 2)}
                          fit="cover"
                          className={cn(
                            "h-full w-full",
                            enableAnimations &&
                              "transition-transform duration-150 group-hover:scale-105"
                          )}
                        />
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div
                          title={item.cleanName}
                          className="text-[12px] font-semibold leading-tight text-[var(--text-primary)] truncate"
                        >
                          {item.cleanName}
                        </div>
                        <div className="flex items-center gap-1.5 text-[10.5px]">
                          <span
                            className="tabular-nums-ui font-semibold"
                            style={{ color: rPal.cssVar }}
                          >
                            {sv.rarity}★
                          </span>
                          <span className="truncate" style={{ color: cColor }}>
                            {item.classLabel}
                          </span>
                        </div>
                        <div className="tabular-nums-ui text-[10px] text-[var(--text-subtle)]">
                          No. {sv.collection_no}
                        </div>
                      </div>
                    </div>

                    <div className="tabular-nums-ui mt-auto flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-2.5 py-1.5 text-[10.5px] text-[var(--text-muted)]">
                      <span>ATK {sv.atk_max.toLocaleString()}</span>
                      <span>HP {sv.hp_max.toLocaleString()}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {indexPageCount > 1 && (
            <div className="flex items-center justify-between pt-1 text-[11.5px] text-[var(--text-muted)]">
              <span className="tabular-nums-ui">
                Showing {pageOffset + 1}–
                {Math.min(pageOffset + SERVANT_INDEX_PAGE_SIZE, results.length)}{" "}
                of {results.length.toLocaleString()}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeIndexPage === 0}
                  onClick={() =>
                    onChangeFilterState((prev) => ({
                      ...prev,
                      indexPage: Math.max(0, prev.indexPage - 1),
                    }))
                  }
                  className="btn-press inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11px] disabled:opacity-40 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <ChevronLeft aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Prev</span>
                </button>
                <span className="tabular-nums-ui px-1.5 text-[11px]">
                  {safeIndexPage + 1} / {indexPageCount}
                </span>
                <button
                  type="button"
                  disabled={safeIndexPage >= indexPageCount - 1}
                  onClick={() =>
                    onChangeFilterState((prev) => ({
                      ...prev,
                      indexPage: Math.min(indexPageCount - 1, prev.indexPage + 1),
                    }))
                  }
                  className="btn-press inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11px] disabled:opacity-40 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <span>Next</span>
                  <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      ) : !searching ? (
        <section className="surface-card rounded-xl px-5 py-7 text-center text-[12.5px] text-[var(--text-muted)]">
          No Servants match your current search filters.
        </section>
      ) : null}
    </div>
  );
}

/* ===========================
   9. MAIN FGO PROFILE VIEW
=========================== */

export function FgoProfileView({
  status,
  profile,
  syncing,
  onConnect,
  onDisconnect,
  onRefresh,
}: FgoProfileViewProps) {
  const { enableAnimations } = useVisualPrefs();
  const [subTab, setSubTab] = useState<FgoSubTab>("summary");
  const tabDirection = useTabDirection(subTab, FGO_TAB_ORDER);

  const [editingLink, setEditingLink] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [failedBannerUrl, setFailedBannerUrl] = useState<string | null>(null);

  const [activeDeckKey, setActiveDeckKey] = useState<string>("");
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);

  // Full-Bleed Saint Graph Build Studio state (supports both Support Servants & 475+ Compendium Servants)
  const [studioState, setStudioState] = useState<FgoStudioState | null>(null);
  const [studioDir, setStudioDir] = useState<1 | -1>(1);
  const [compendiumDossier, setCompendiumDossier] =
    useState<FgoServantDossier | null>(null);
  const [loadingCompendium, setLoadingCompendium] = useState(false);
  const [compendiumError, setCompendiumError] = useState<string | null>(null);
  const dossierReqIdRef = useRef(0);

  // Preserved Servant Index filter/pagination state across Build Studio round-trips
  const [indexFilterState, setIndexFilterState] =
    useState<ServantIndexFilterState>({
      query: "",
      selectedRarities: [],
      selectedClasses: [],
      sortBy: "rarity",
      viewMode: "cards",
      indexPage: 0,
    });

  const data = profile?.profile ?? null;
  const connected = Boolean(status?.connected || profile?.connected);

  // Anchor fetch timestamp so isolated leaf countdown timers tick smoothly without re-rendering root
  const [fetchedAnchorMs, setFetchedAnchorMs] = useState<number>(() =>
    Date.now()
  );
  useEffect(() => {
    const parsed = profile?.fetched_at ? Date.parse(profile.fetched_at) : NaN;
    setFetchedAnchorMs(Number.isNaN(parsed) ? Date.now() : parsed);
  }, [profile?.fetched_at, data]);

  // Sync active deck key when decks arrive
  useEffect(() => {
    if (!data?.decks.length) {
      setActiveDeckKey("");
      return;
    }
    setActiveDeckKey((prev) =>
      data.decks.some((d) => d.key === prev) ? prev : data.decks[0].key
    );
  }, [data?.decks]);

  // Weekly Master Missions checklist persisted in localStorage
  const weeklyId = data?.weekly_missions?.id ?? null;
  const [weeklyCheckedIds, setWeeklyCheckedIds] = useState<number[]>(() =>
    weeklyId !== null
      ? readMissionChecklist(`halcyon.fgo.weekly_missions.${weeklyId}`)
      : []
  );

  useEffect(() => {
    if (weeklyId === null) {
      setWeeklyCheckedIds([]);
      return;
    }
    setWeeklyCheckedIds(
      readMissionChecklist(`halcyon.fgo.weekly_missions.${weeklyId}`)
    );
  }, [weeklyId]);

  const updateWeeklyCheckedIds = useCallback(
    (nextIds: number[]) => {
      setWeeklyCheckedIds(nextIds);
      if (weeklyId !== null) {
        writeMissionChecklist(
          `halcyon.fgo.weekly_missions.${weeklyId}`,
          nextIds
        );
      }
    },
    [weeklyId]
  );

  const toggleWeeklyMissionId = useCallback(
    (missionId: number) => {
      const next = weeklyCheckedIds.includes(missionId)
        ? weeklyCheckedIds.filter((id) => id !== missionId)
        : [...weeklyCheckedIds, missionId];
      updateWeeklyCheckedIds(next);
    },
    [updateWeeklyCheckedIds, weeklyCheckedIds]
  );

  const featuredServant = useMemo(
    () => (data ? getFeaturedServant(data.decks) : null),
    [data]
  );

  const headerBannerUrl =
    featuredServant?.narrow_url || featuredServant?.portrait_url || null;
  const showHeaderBanner = Boolean(
    headerBannerUrl && failedBannerUrl !== headerBannerUrl
  );

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      await onDisconnect();
      setEditingLink(false);
      setStudioState(null);
    } catch (err) {
      toast.error(formatErrorMessage(err, "Could not disconnect FGO profile."));
    } finally {
      setDisconnecting(false);
    }
  };

  // Open Saint Graph Build Studio for a Support Servant (from Summary Spotlight or Support Setup)
  const openSupportStudio = useCallback(
    (deckKey: string, servantIndex: number, returnTab: FgoSubTab) => {
      setActiveDeckKey(deckKey);
      setStudioDir(1);
      setStudioState({
        mode: "support",
        deckKey,
        index: Math.max(0, servantIndex),
        returnTab,
      });
    },
    []
  );

  // Open Saint Graph Build Studio for a Compendium Servant (from 475+ Servant Index)
  const openCompendiumStudio = useCallback(
    (list: FgoServantIndexEntry[], index: number) => {
      if (!list.length) return;
      const safeIdx = Math.max(0, Math.min(index, list.length - 1));
      setStudioDir(1);
      setStudioState({
        mode: "compendium",
        list,
        index: safeIdx,
        returnTab: "index",
      });
    },
    []
  );

  const closeStudio = useCallback(() => {
    setStudioState((prev) => {
      if (prev) setSubTab(prev.returnTab);
      return null;
    });
  }, []);

  // Fetch full Atlas Academy dossier when viewing a Compendium Servant in Build Studio (cached for instant paging)
  const activeCompendiumEntry =
    studioState?.mode === "compendium"
      ? studioState.list[studioState.index] ?? null
      : null;
  const activeRegion = data?.account.region ?? "NA";

  useEffect(() => {
    if (!activeCompendiumEntry) {
      setCompendiumDossier(null);
      setLoadingCompendium(false);
      setCompendiumError(null);
      return;
    }

    const cacheKey = `${activeRegion}:${activeCompendiumEntry.collection_no}`;
    const cached = fgoServantDossierCache.get(cacheKey);
    if (cached) {
      setCompendiumDossier(cached);
      setLoadingCompendium(false);
      setCompendiumError(null);
      return;
    }

    const reqId = ++dossierReqIdRef.current;
    let active = true;
    setCompendiumDossier(null);
    setLoadingCompendium(true);
    setCompendiumError(null);

    fetchFgoServantDetail(activeCompendiumEntry.collection_no, activeRegion)
      .then((detail) => {
        if (!active || reqId !== dossierReqIdRef.current) return;
        fgoServantDossierCache.set(cacheKey, detail);
        setCompendiumDossier(detail);
      })
      .catch((err) => {
        if (!active || reqId !== dossierReqIdRef.current) return;
        setCompendiumError(
          formatErrorMessage(
            err,
            `Could not load Servant dossier for ${sanitizeFgoName(activeCompendiumEntry.name)}.`
          )
        );
      })
      .finally(() => {
        if (active && reqId === dossierReqIdRef.current) {
          setLoadingCompendium(false);
        }
      });

    return () => {
      active = false;
    };
  }, [activeCompendiumEntry, activeRegion]);

  // Resolve active Support Servant + deck for Build Studio
  const studioSupportContext = useMemo(() => {
    if (!data || studioState?.mode !== "support") return null;
    const deck =
      data.decks.find((d) => d.key === studioState.deckKey) ??
      data.decks[0] ??
      null;
    if (!deck || deck.servants.length === 0) return null;
    const safeIdx = Math.min(studioState.index, deck.servants.length - 1);
    return {
      deck,
      index: safeIdx,
      total: deck.servants.length,
      servant: deck.servants[safeIdx],
    };
  }, [data, studioState]);

  const handlePageStudio = useCallback(
    (delta: 1 | -1) => {
      if (!studioState) return;
      if (document.querySelector('[role="dialog"]')) return;
      setStudioDir(delta);

      if (studioState.mode === "support") {
        const deck =
          data?.decks.find((d) => d.key === studioState.deckKey) ??
          data?.decks[0];
        if (!deck || deck.servants.length <= 1) return;
        const len = deck.servants.length;
        const nextIdx = (((studioState.index + delta) % len) + len) % len;
        setStudioState({ ...studioState, index: nextIdx });
      } else {
        const len = studioState.list.length;
        if (len <= 1) return;
        const nextIdx = (((studioState.index + delta) % len) + len) % len;
        setStudioState({ ...studioState, index: nextIdx });
        setIndexFilterState((prev) => ({
          ...prev,
          indexPage: Math.floor(nextIdx / SERVANT_INDEX_PAGE_SIZE),
        }));
      }
    },
    [studioState, data?.decks]
  );

  const handlePrevStudio = useCallback(
    () => handlePageStudio(-1),
    [handlePageStudio]
  );
  const handleNextStudio = useCallback(
    () => handlePageStudio(1),
    [handlePageStudio]
  );

  const handleJumpToSupport = useCallback(() => {
    if (data?.decks[0]) {
      setActiveDeckKey(data.decks[0].key);
    }
    setSubTab("support");
  }, [data?.decks]);

  const headerMetrics = useMemo(() => {
    if (!data) return [];
    const totalActiveEvents =
      data.active_events.length + data.active_campaigns.length;
    const weeklyTotal = data.weekly_missions?.missions.length ?? 0;
    const weeklyDone = data.weekly_missions
      ? data.weekly_missions.missions.filter((m) =>
          weeklyCheckedIds.includes(m.id)
        ).length
      : 0;
    const weeklyComplete = weeklyTotal > 0 && weeklyDone >= weeklyTotal;

    return [
      {
        label: "Master level",
        value: `Lv. ${data.account.master_level}`,
        accent: FGO_ACCENT,
      },
      {
        label: "Support decks",
        value: data.decks.length,
        accent: undefined,
      },
      {
        label: "Active events",
        value: totalActiveEvents,
        accent: totalActiveEvents > 0 ? FGO_GOLD : undefined,
      },
      {
        label: "Weekly missions",
        value: weeklyTotal > 0 ? `${weeklyDone} / ${weeklyTotal}` : "—",
        accent: weeklyComplete ? "var(--tone-success)" : undefined,
      },
    ];
  }, [data, weeklyCheckedIds]);

  const tabOptions = useMemo<readonly ProfileTabOption<FgoSubTab>[]>(() => {
    const activeEventCount =
      (data?.active_events.length ?? 0) + (data?.active_campaigns.length ?? 0);
    return [
      { id: "summary", label: "Summary" },
      {
        id: "support",
        label: "Support Setup",
        count: data && data.decks.length > 0 ? data.decks.length : undefined,
      },
      {
        id: "events",
        label: "Events & Missions",
        count: activeEventCount > 0 ? activeEventCount : undefined,
      },
      {
        id: "index",
        label: "Servant Index",
        count:
          data && data.servant_count_in_region > 0
            ? data.servant_count_in_region.toLocaleString()
            : undefined,
      },
    ];
  }, [
    data,
    data?.active_events.length,
    data?.active_campaigns.length,
    data?.decks.length,
    data?.servant_count_in_region,
  ]);

  const formattedCode =
    data?.account.formatted_friend_code ||
    data?.account.friend_code ||
    status?.account?.formatted_friend_code ||
    status?.account?.friend_code ||
    "";

  const studioReturnLabel =
    studioState?.returnTab === "support"
      ? "Back to Support Setup"
      : studioState?.returnTab === "index"
      ? "Back to Servant Index"
      : "Back to Summary";

  const isStudioVisible = Boolean(
    studioState &&
      ((studioState.mode === "support" && studioSupportContext) ||
        (studioState.mode === "compendium" && activeCompendiumEntry))
  );

  return (
    <div className="mt-4 space-y-5 pb-6">
      {/* Disconnected or Editing Chaldea Link Card */}
      {(!connected || editingLink) && (
        <ChaldeaLinkCard
          initialRegion={data?.account.region ?? status?.account?.region}
          initialFriendCode={formattedCode}
          initialMasterName={
            data?.account.master_name ?? status?.account?.master_name
          }
          initialMasterLevel={
            data?.account.master_level ?? status?.account?.master_level
          }
          isEditing={editingLink && connected}
          onCancel={() => setEditingLink(false)}
          onConnect={onConnect}
        />
      )}

      {/* Initial Loading Skeleton */}
      {connected && !data && !profile?.error && (
        <ProfileSkeleton endgameCols={2} rosterCols={5} />
      )}

      {/* Error State when connected but no profile payload */}
      {connected && !data && profile?.error && (
        <ProfileEmptyState
          variant="error"
          title="Chaldea profile unavailable"
          description={profile.error}
          onRetry={() => onRefresh(true)}
          retrying={syncing}
        />
      )}

      {/* Connected Chaldea Master Dossier */}
      {connected && data && (
        <>
          {/* 1. Compact Single-Row Framed Chaldea Master Namecard Header */}
          <header className="surface-card-lifted relative overflow-hidden rounded-2xl border border-white/[0.07] px-5 py-3.5">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "radial-gradient(380px 140px at 14% 50%, color-mix(in srgb, var(--fgo-accent, #86a0d4) 11%, transparent), transparent 74%)",
              }}
            />
            <ProfileDitherOverlay
              className="inset-y-0 left-0 w-44 opacity-[0.22]"
              style={{
                maskImage:
                  "linear-gradient(to right, black 0%, rgba(0,0,0,0.45) 48%, transparent 100%)",
                WebkitMaskImage:
                  "linear-gradient(to right, black 0%, rgba(0,0,0,0.45) 48%, transparent 100%)",
                backgroundPosition: hashProfileDitherOffset(
                  `fgo-hdr:${formattedCode || data.account.master_name}`
                ),
              }}
            />

            {/* Right-side Faded Banner Art — uses -inset-y-px -right-px for zero 1px dark sliver at 125% DPI */}
            {showHeaderBanner && headerBannerUrl && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -inset-y-px -right-px w-[54%] overflow-hidden"
                style={{
                  maskImage:
                    "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.16) 18%, rgba(0,0,0,0.62) 48%, rgba(0,0,0,0.9) 78%, black 100%)",
                  WebkitMaskImage:
                    "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.16) 18%, rgba(0,0,0,0.62) 48%, rgba(0,0,0,0.9) 78%, black 100%)",
                }}
              >
                <img
                  src={headerBannerUrl}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setFailedBannerUrl(headerBannerUrl)}
                  className="h-full w-full object-cover object-[50%_20%] opacity-[0.40]"
                />
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      "linear-gradient(to left, rgba(16,15,20,0.88) 0%, rgba(16,15,20,0.68) 48%, rgba(16,15,20,0.28) 78%, transparent 100%)",
                  }}
                />
              </div>
            )}

            <div className="relative z-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
              {/* Left Identity */}
              <div className="flex items-center gap-3.5 min-w-0 flex-1">
                <PortraitFrame
                  src={featuredServant?.face_url ?? null}
                  fallbackSrc={featuredServant?.portrait_url ?? null}
                  alt={data.account.master_name || "Chaldea Master"}
                  fallbackText={(data.account.master_name || "CH")
                    .slice(0, 2)
                    .toUpperCase()}
                  variant="avatar"
                  shape="rounded"
                  isCroppedFace
                  accentColor={FGO_ACCENT}
                  className="h-[52px] w-[52px] shrink-0 rounded-xl border border-white/[0.12] bg-[#161519]"
                />

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                    <h1 className="font-display text-[24px] font-semibold tracking-[-0.02em] leading-tight text-[var(--text-primary)] truncate">
                      {data.account.master_name || "Chaldea Master"}
                    </h1>
                  </div>

                  {/* Compact Inline Metadata Rail (middot paired with token so it never dangles) */}
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-[var(--text-muted)] [text-shadow:0_1px_6px_rgba(12,11,14,0.85)]">
                    <span
                      className="font-semibold whitespace-nowrap"
                      style={{ color: FGO_ACCENT }}
                    >
                      {data.account.region}
                    </span>

                    {data.account.master_level > 0 && (
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        <span
                          aria-hidden="true"
                          className="text-[var(--text-subtle)]/65"
                        >
                          ·
                        </span>
                        <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                          Master Lv. {data.account.master_level}
                        </span>
                      </span>
                    )}

                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                      <span
                        aria-hidden="true"
                        className="text-[var(--text-subtle)]/65"
                      >
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          openProfileExternal(
                            data.account.rayshift_synced
                              ? data.account.rayshift_url ||
                                  "https://rayshift.io/lookup"
                              : "https://rayshift.io/lookup"
                          )
                        }
                        title={
                          data.account.rayshift_synced
                            ? "Open Support Setup on Rayshift.io"
                            : "Index your Friend Code on Rayshift.io"
                        }
                        className={cn(
                          "btn-press inline-flex items-center gap-0.5 text-[11.5px] font-medium transition-colors",
                          data.account.rayshift_synced
                            ? "text-[var(--tone-success)] hover:text-[var(--text-primary)]"
                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        )}
                      >
                        <span>
                          {data.account.rayshift_synced
                            ? "Rayshift synced"
                            : "Rayshift unindexed"}
                        </span>
                        <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
                      </button>
                    </span>

                    {formattedCode && (
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        <span
                          aria-hidden="true"
                          className="text-[var(--text-subtle)]/65"
                        >
                          ·
                        </span>
                        <MaskedUid
                          uid={formattedCode}
                          prefix="FC"
                          copyLabel="FGO Friend Code"
                        />
                      </span>
                    )}

                    {data.stale && (
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        <span
                          aria-hidden="true"
                          className="text-[var(--text-subtle)]/65"
                        >
                          ·
                        </span>
                        <span className="text-[11.5px] font-medium text-[var(--tone-warning)]">
                          Cached
                        </span>
                      </span>
                    )}
                  </div>

                  {data.account.message?.trim() && (
                    <p className="mt-1 max-w-2xl truncate text-[12px] italic text-[var(--text-muted)]/90">
                      “{data.account.message.trim()}”
                    </p>
                  )}
                </div>
              </div>

              {/* Right Inline 4-Metric Readout + Subtle Icon-Only Actions */}
              <div className="flex items-center gap-3.5 shrink-0">
                {headerMetrics.length > 0 && (
                  <div className="flex items-center divide-x divide-white/[0.1] shrink-0 [text-shadow:0_1px_8px_rgba(12,11,14,0.9)]">
                    {headerMetrics.map((m) => (
                      <div
                        key={m.label}
                        className="px-3 first:pl-0 last:pr-0 text-left"
                      >
                        <div className="text-[10.5px] font-medium leading-none text-[var(--text-secondary)]/85 whitespace-nowrap">
                          {m.label}
                        </div>
                        <div
                          className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)] whitespace-nowrap"
                          style={m.accent ? { color: m.accent } : undefined}
                        >
                          <DossierMetricValue value={m.value} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <span
                  aria-hidden="true"
                  className="hidden sm:block h-6 w-px shrink-0 bg-white/[0.1]"
                />

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setEditingLink((v) => !v)}
                    title="Update Friend Code or region"
                    aria-label="Update Friend Code or region"
                    className={cn(
                      "btn-press inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors",
                      editingLink
                        ? "bg-white/[0.1] text-[var(--text-primary)]"
                        : "text-[var(--text-muted)] hover:bg-white/[0.08] hover:text-[var(--text-primary)]"
                    )}
                  >
                    <Link2 aria-hidden="true" className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={disconnecting}
                    onClick={() => void handleDisconnect()}
                    title="Disconnect Chaldea profile"
                    aria-label="Disconnect Chaldea profile"
                    className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)] disabled:opacity-45"
                  >
                    <Unlink aria-hidden="true" className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </header>

          {/* Non-fatal sync warning banner */}
          {profile?.error && (
            <div className="rounded-xl border border-[var(--tone-warning)]/25 bg-[var(--tone-warning)]/10 px-4 py-2.5 text-[12px] text-[var(--tone-warning)]">
              Showing cached Chaldea telemetry — {profile.error}
            </div>
          )}

          {/* 2. Full-Bleed Saint Graph Build Studio OR Tabbed Profile Body */}
          <AnimatePresence mode="wait" initial={false}>
            {isStudioVisible && studioState ? (
              <motion.div
                key="fgo-build-studio"
                initial={
                  enableAnimations ? { opacity: 0, y: 10, scale: 0.99 } : false
                }
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={
                  enableAnimations
                    ? { opacity: 0, y: -6, scale: 0.992 }
                    : undefined
                }
                transition={
                  enableAnimations
                    ? { duration: 0.22, ease: gentleEase }
                    : instantTransition
                }
              >
                {studioState.mode === "support" && studioSupportContext ? (
                  <SaintGraphBuildStudio
                    supportServant={studioSupportContext.servant}
                    supportDeckLabel={studioSupportContext.deck.label}
                    returnLabel={studioReturnLabel}
                    onBack={closeStudio}
                    pagerIndex={studioSupportContext.index}
                    pagerTotal={studioSupportContext.total}
                    onPrev={handlePrevStudio}
                    onNext={handleNextStudio}
                    direction={studioDir}
                    onOpenLightbox={setLightbox}
                  />
                ) : studioState.mode === "compendium" &&
                  activeCompendiumEntry ? (
                  <SaintGraphBuildStudio
                    compendiumEntry={activeCompendiumEntry}
                    compendiumDossier={compendiumDossier}
                    compendiumRegion={data.account.region}
                    loadingCompendium={loadingCompendium}
                    compendiumError={compendiumError}
                    returnLabel={studioReturnLabel}
                    onBack={closeStudio}
                    pagerIndex={studioState.index}
                    pagerTotal={studioState.list.length}
                    onPrev={handlePrevStudio}
                    onNext={handleNextStudio}
                    direction={studioDir}
                    onOpenLightbox={setLightbox}
                  />
                ) : null}
              </motion.div>
            ) : (
              <motion.div
                key="fgo-tabbed-body"
                initial={enableAnimations ? { opacity: 0, y: 6 } : false}
                animate={{ opacity: 1, y: 0 }}
                exit={enableAnimations ? { opacity: 0, y: -6 } : undefined}
                transition={
                  enableAnimations
                    ? { duration: 0.18, ease: gentleEase }
                    : instantTransition
                }
                className="space-y-4"
              >
                {/* Gliding Underline Sub-Navigation */}
                <ProfileTabs
                  value={subTab}
                  options={tabOptions}
                  onChange={setSubTab}
                  accentColor={FGO_ACCENT}
                />

                {/* Sub-Tab Panels */}
                <ProfileTabPanel tabKey={`fgo-${subTab}`} direction={tabDirection}>
                  {subTab === "summary" && (
                    <SummaryTab
                      data={data}
                      fetchedAnchorMs={fetchedAnchorMs}
                      weeklyCheckedIds={weeklyCheckedIds}
                      onToggleWeeklyId={toggleWeeklyMissionId}
                      onInspectSupportServant={(deckKey, idx) =>
                        openSupportStudio(deckKey, idx, "summary")
                      }
                      onJumpToSupport={handleJumpToSupport}
                      onJumpToEvents={() => setSubTab("events")}
                      onOpenLightbox={setLightbox}
                      onRefresh={onRefresh}
                      syncing={syncing}
                    />
                  )}

                  {subTab === "support" && (
                    <SupportSetupTab
                      data={data}
                      activeDeckKey={activeDeckKey}
                      onSelectDeckKey={setActiveDeckKey}
                      onInspectServant={(deckKey, idx) =>
                        openSupportStudio(deckKey, idx, "support")
                      }
                      onOpenLightbox={setLightbox}
                      onRefresh={onRefresh}
                      syncing={syncing}
                    />
                  )}

                  {subTab === "events" && (
                    <EventsMissionsTab
                      data={data}
                      fetchedAnchorMs={fetchedAnchorMs}
                      weeklyCheckedIds={weeklyCheckedIds}
                      onToggleWeeklyId={toggleWeeklyMissionId}
                      onSetWeeklyIds={updateWeeklyCheckedIds}
                      onOpenLightbox={setLightbox}
                    />
                  )}

                  {subTab === "index" && (
                    <ServantIndexTab
                      region={data.account.region}
                      totalInRegion={data.servant_count_in_region}
                      filterState={indexFilterState}
                      onChangeFilterState={setIndexFilterState}
                      onInspectCompendium={openCompendiumStudio}
                    />
                  )}
                </ProfileTabPanel>
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}

      {/* Quiet Colophon Footer */}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3 text-[11.5px] text-[var(--text-subtle)]">
        <span className="inline-flex items-center gap-2">
          <ShieldAlert aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          <span>
            Read-only Chaldea companion — no account login, cookies, or transfer codes
            ever leave your device.
          </span>
        </span>
        <div className="flex items-center gap-3 text-[var(--text-muted)]">
          <button
            type="button"
            onClick={() => openProfileExternal("https://rayshift.io")}
            className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
          >
            <span>Rayshift.io</span>
            <ExternalLink aria-hidden="true" className="h-3 w-3" />
          </button>
          <span className="text-[var(--border-strong)]">·</span>
          <button
            type="button"
            onClick={() => openProfileExternal("https://apps.atlasacademy.io/db")}
            className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
          >
            <span>Atlas Academy DB</span>
            <ExternalLink aria-hidden="true" className="h-3 w-3" />
          </button>
        </div>
      </footer>

      {/* Image Lightbox for Rayshift Deck Cards, Servant Ascension Art, & Craft Essences */}
      {lightbox && (
        <ImageLightbox
          src={lightbox.src}
          label={lightbox.label}
          items={lightbox.items}
          initialIndex={lightbox.initialIndex}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
}
