import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  CalendarCheck,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Flame,
  Globe,
  Image,
  Info,
  Layers,
  Link2,
  Loader2,
  Maximize2,
  RefreshCw,
  Search,
  ShieldAlert,
  Timer,
  Trophy,
  Unlink,
  Users,
  X,
} from "./icons";
import { toast } from "sonner";
import {
  fetchFgoServantDetail,
  searchFgoServants,
  type FgoEventItem,
  type FgoMasterMissionGroup,
  type FgoNotesResponse,
  type FgoProfile,
  type FgoServantDossier,
  type FgoServantIndexEntry,
  type FgoStatus,
  type FgoSupportDeck,
  type FgoSupportServant,
} from "../lib/tauri";
import { useLiveSecondClock } from "../lib/liveStores";
import { cn, formatRelativeTimestamp } from "../lib/utils";
import { GameEnergyIcon } from "./GameEnergyIcon";
import { ImageLightbox, type LightboxItem } from "./ImageLightbox";
import { RollingCounter } from "./OverviewWidgets";
import { SegmentedControl, type SegmentedOption } from "./SegmentedControl";
import {
  DossierHeaderShell,
  EndgameResetPill,
  PortraitFrame,
  ProfileEmptyState,
  ProfileSkeleton,
  ProfileTabPanel,
  SafeIcon,
  formatEndgameCountdown,
  getInteractiveCardStyle,
  openProfileExternal,
  useTabDirection,
  type DossierStatCell,
  type EndgameCountdownTier,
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

const FGO_CLASS_FILTERS = [
  "All",
  "Saber",
  "Archer",
  "Lancer",
  "Rider",
  "Caster",
  "Assassin",
  "Berserker",
  "Ruler",
  "Avenger",
  "Alter Ego",
  "Moon Cancer",
  "Foreigner",
  "Pretender",
  "Beast",
  "Shielder",
] as const;

const FGO_RARITY_FILTERS = [null, 5, 4, 3, 2, 1] as const;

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
    case "beast":
    case "beasteresh":
      return "Beast";
    case "extra":
    case "extra1":
      return "Extra I";
    case "extra2":
      return "Extra II";
    case "mix":
    case "any":
      return "All Classes";
    default:
      return cleaned
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .replace(/^./, (c) => c.toUpperCase());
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
    k === "beast" ||
    k === "shielder" ||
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

function formatUnixRelative(unixSec: number): string | null {
  if (!unixSec || unixSec <= 0) return null;
  const ms = unixSec > 1_000_000_000_000 ? unixSec : unixSec * 1000;
  return formatRelativeTimestamp(new Date(ms).toISOString());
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
  return levels.slice(0, 3).join("/");
}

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

function getDitherOffset(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const x = (h >>> 0) % 240;
  const y = (((h >>> 8) ^ (h >>> 16)) >>> 0) % 240;
  return `${x}px ${y}px`;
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
    <section className="surface-card-lifted relative overflow-hidden rounded-xl">
      {/* Subtle Chaldea sapphire wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(520px 240px at 8% 0%, rgba(134, 160, 212, 0.14), transparent 72%)",
        }}
      />
      <div
        aria-hidden="true"
        className="chrome-dither pointer-events-none absolute right-0 top-0 h-32 w-56 max-w-[65%] opacity-[0.34]"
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

          <button
            type="submit"
            disabled={submitting || !friendCode.trim()}
            className="btn-press btn-tactile inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[12.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
          >
            {submitting ? (
              <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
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
          </button>
        </div>
      </form>
    </section>
  );
}

/* ===========================
   2. SHARED SERVANT INSPECTOR PRIMITIVES
=========================== */

function CommandDeckStrip({
  cards,
  commandCodes,
}: {
  cards: string[];
  commandCodes?: CommandCodeItem[];
}) {
  const codeMap = useMemo(
    () => mapCommandCodesToCards(cards, commandCodes ?? []),
    [cards, commandCodes]
  );

  if (!cards || cards.length === 0) return null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {cards.map((card, idx) => {
          const pal = getCardPalette(card);
          const cc = codeMap.get(idx);
          return (
            <div
              key={`${card}-${idx}`}
              title={
                cc
                  ? `${pal.label} · Engraved: ${cc.name}${cc.detail ? ` — ${cc.detail}` : ""}`
                  : pal.label
              }
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-semibold"
              style={{
                color: pal.color,
                backgroundColor: `color-mix(in srgb, ${pal.color} 14%, transparent)`,
                boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${pal.color} 28%, transparent)`,
              }}
            >
              <span>{pal.label}</span>
              {cc && (
                <SafeIcon
                  src={cc.icon_url}
                  alt={cc.name}
                  fallbackText="CC"
                  className="h-4 w-4 rounded-sm shrink-0"
                />
              )}
            </div>
          );
        })}
      </div>

      {commandCodes && commandCodes.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-muted)]">
          {commandCodes.map((cc, idx) => (
            <span
              key={`${cc.collection_no}-${cc.card_index}-${idx}`}
              title={cc.detail || cc.name}
              className="inline-flex items-center gap-1.5 max-w-full"
            >
              <SafeIcon
                src={cc.icon_url}
                alt={cc.name}
                fallbackText="CC"
                className="h-4 w-4 rounded-sm shrink-0"
              />
              <span className="font-medium text-[var(--text-secondary)] truncate">
                {cc.name}
              </span>
              {cc.detail && (
                <span className="text-[var(--text-subtle)] truncate max-w-[260px]">
                  · {cc.detail}
                </span>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function NoblePhantasmBand({ np }: { np: NoblePhantasmItem }) {
  const cardPal = getCardPalette(np.card);

  return (
    <div
      className="px-4 py-3 space-y-1.5"
      style={{
        background: `linear-gradient(120deg, color-mix(in srgb, ${cardPal.color} 9%, transparent) 0%, transparent 65%)`,
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span
            className="rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold leading-none"
            style={{
              color: cardPal.color,
              backgroundColor: `color-mix(in srgb, ${cardPal.color} 18%, transparent)`,
            }}
          >
            {cardPal.label} NP
          </span>
          <span className="font-display text-[14.5px] font-semibold text-[var(--text-primary)] truncate">
            {np.name}
          </span>
          {np.rank && (
            <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
              Rank {np.rank}
            </span>
          )}
          {np.np_type && (
            <span className="text-[11px] text-[var(--text-muted)]">
              {np.np_type}
            </span>
          )}
        </div>
        {np.level > 0 && (
          <span
            className="tabular-nums-ui shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold"
            style={{
              color: np.level >= 5 ? FGO_GOLD : cardPal.color,
              backgroundColor:
                np.level >= 5
                  ? "color-mix(in srgb, var(--fgo-gold, #d6b46a) 15%, transparent)"
                  : `color-mix(in srgb, ${cardPal.color} 14%, transparent)`,
            }}
          >
            NP{np.level}
          </span>
        )}
      </div>
      {np.detail && (
        <p className="m-0 text-[12px] leading-relaxed text-[var(--text-secondary)]">
          {np.detail}
        </p>
      )}
    </div>
  );
}

function ActiveSkillsGrid({
  skills,
  showLevel,
}: {
  skills: ServantSkillItem[];
  showLevel: boolean;
}) {
  if (!skills || skills.length === 0) return null;

  return (
    <div className="divide-y divide-[var(--border-hairline)]">
      <div className="flex items-center justify-between px-4 py-2 bg-[var(--bg-recessed)]/55">
        <span className="text-[12px] font-medium text-[var(--text-secondary)]">
          Active skills
        </span>
        <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
          {skills.length} skill{skills.length === 1 ? "" : "s"}
        </span>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-3 divide-y xl:divide-y-0 xl:divide-x divide-[var(--border-hairline)]">
        {skills.map((sk) => {
          const isMaxed = showLevel && sk.level >= 10;
          return (
            <div key={`sk-${sk.num}-${sk.name}`} className="p-3.5 space-y-2">
              <div className="flex items-start gap-2.5">
                <SafeIcon
                  src={sk.icon_url}
                  alt={sk.name}
                  fallbackText={`S${sk.num}`}
                  className="h-8 w-8 shrink-0 rounded-lg bg-[var(--bg-icon-well)] p-0.5"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[12.5px] font-medium text-[var(--text-primary)] leading-snug">
                      {sk.name}
                    </span>
                    {sk.upgraded && (
                      <span
                        className="rounded px-1 py-0.5 text-[9.5px] font-semibold leading-none"
                        style={{
                          color: FGO_GOLD,
                          backgroundColor:
                            "color-mix(in srgb, var(--fgo-gold, #d6b46a) 16%, transparent)",
                        }}
                      >
                        Rank Up
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                    {showLevel && sk.level > 0 && (
                      <span
                        className="tabular-nums-ui font-semibold"
                        style={{
                          color: isMaxed ? FGO_GOLD : "var(--text-secondary)",
                        }}
                      >
                        Lv. {sk.level}
                      </span>
                    )}
                    {sk.cooldown > 0 && (
                      <span className="tabular-nums-ui text-[var(--text-muted)]">
                        CD {sk.cooldown}t
                      </span>
                    )}
                  </div>
                </div>
              </div>
              {sk.detail && (
                <p className="m-0 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                  {sk.detail}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AppendSkillsStrip({
  appends,
  fallbackLevels,
  showLevel,
}: {
  appends: AppendSkillItem[];
  fallbackLevels?: number[];
  showLevel: boolean;
}) {
  const hasRich = appends && appends.length > 0;
  const hasFallback =
    !hasRich && fallbackLevels && fallbackLevels.some((lv) => lv > 0);

  if (!hasRich && !hasFallback) return null;

  return (
    <div className="px-4 py-3 space-y-2">
      <div className="text-[12px] font-medium text-[var(--text-secondary)]">
        Append skills
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {hasRich
          ? appends.map((ap) => {
              const unlocked = !showLevel || ap.level > 0;
              return (
                <div
                  key={`ap-${ap.num}-${ap.name}`}
                  title={ap.detail || ap.name}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-lg bg-[var(--bg-recessed)] px-2.5 py-1.5 text-[11.5px]",
                    unlocked ? "text-[var(--text-primary)]" : "opacity-55 text-[var(--text-muted)]"
                  )}
                >
                  <SafeIcon
                    src={ap.icon_url}
                    alt={ap.name}
                    fallbackText={`A${ap.num}`}
                    className="h-5 w-5 shrink-0 rounded"
                  />
                  <span className="truncate max-w-[180px] font-medium">
                    {ap.name}
                  </span>
                  {showLevel && (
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
              );
            })
          : fallbackLevels?.map((lv, idx) =>
              lv > 0 ? (
                <span
                  key={`ap-fb-${idx}`}
                  className="tabular-nums-ui inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-recessed)] px-2.5 py-1 text-[11.5px] text-[var(--text-secondary)]"
                >
                  <span>Append {idx + 1}</span>
                  <span
                    className="font-semibold"
                    style={{ color: lv >= 10 ? FGO_GOLD : FGO_ACCENT }}
                  >
                    Lv. {lv}
                  </span>
                </span>
              ) : null
            )}
      </div>
    </div>
  );
}

function EquippedCeBand({
  ce,
  onOpenLightbox,
}: {
  ce: SupportCeItem;
  onOpenLightbox: (state: LightboxState) => void;
}) {
  const activeEffect = ce.mlb && ce.mlb_effect ? ce.mlb_effect : ce.effect;
  const ceFullArt = ce.portrait_url || ce.face_url;
  const rarityPal = getRarityColor(ce.rarity);

  return (
    <div className="px-4 py-3.5 bg-[var(--bg-recessed)]/45">
      <div className="flex flex-col sm:flex-row items-start gap-3.5">
        <button
          type="button"
          onClick={() => {
            if (!ceFullArt) return;
            onOpenLightbox({
              src: ceFullArt,
              label: `${ce.name} (Lv. ${ce.level}${ce.mlb ? " · MLB" : ""})`,
            });
          }}
          title="Click to inspect Craft Essence artwork"
          className="btn-press group relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-[#131215] ring-1 ring-[var(--border-hairline)]"
        >
          <SafeIcon
            src={ce.face_url || ce.portrait_url}
            alt={ce.name}
            fallbackText="CE"
            fit="cover"
            className="h-full w-full transition-transform duration-200 group-hover:scale-105"
          />
          <span
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-[2px]"
            style={{ backgroundColor: rarityPal.bright }}
          />
        </button>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="text-[11px] text-[var(--text-muted)]">
                Craft Essence
              </span>
              <span className="text-[13px] font-semibold text-[var(--text-primary)] truncate">
                {ce.name}
              </span>
              <span
                className="tabular-nums-ui text-[11px] font-semibold"
                style={{ color: rarityPal.cssVar }}
              >
                {ce.rarity}★
              </span>
              {ce.mlb && (
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none"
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

            {ce.atlas_url && (
              <button
                type="button"
                onClick={() => openProfileExternal(ce.atlas_url)}
                className="btn-press inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <span>Atlas DB</span>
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

          {activeEffect && (
            <p className="m-0 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
              {activeEffect}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/* ===========================
   3. CHALDEA SERVANT INSPECTOR (SUPPORT)
=========================== */

function SupportServantInspector({
  servant,
  onClose,
  onOpenLightbox,
}: {
  servant: FgoSupportServant;
  onClose: () => void;
  onOpenLightbox: (state: LightboxState) => void;
}) {
  const stages = useMemo(
    () =>
      getAscensionGallery(
        servant.ascension_urls,
        servant.portrait_url,
        servant.face_url
      ),
    [servant.ascension_urls, servant.portrait_url, servant.face_url]
  );

  const [stageIdx, setStageIdx] = useState<number>(() =>
    Math.max(0, stages.length - 1)
  );

  useEffect(() => {
    setStageIdx(Math.max(0, stages.length - 1));
  }, [servant.servant_id, servant.slot_index, stages.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const activeStage = stages[stageIdx] ?? stages[0];
  const rarityPal = getRarityColor(servant.rarity);
  const classColor = getClassColor(servant.class_name);
  const attr = formatAttribute(servant.attribute);

  const handleOpenArt = () => {
    if (stages.length === 0) return;
    onOpenLightbox({
      src: activeStage?.url ?? stages[0].url,
      label: `${servant.name} — ${activeStage?.label ?? "Portrait"}`,
      items: stages.map((st) => ({
        src: st.url,
        label: `${servant.name} — ${st.label}`,
      })),
      initialIndex: stageIdx,
    });
  };

  return (
    <section className="animate-panel-enter surface-card-lifted overflow-hidden rounded-xl">
      <span
        aria-hidden="true"
        className="block h-[2px] w-full"
        style={{
          background: `linear-gradient(90deg, ${rarityPal.cssVar} 0%, ${classColor} 55%, transparent 100%)`,
        }}
      />

      <div className="flex flex-col md:flex-row divide-y md:divide-y-0 md:divide-x divide-[var(--border-hairline)]">
        {/* Left Saint Graph Bay — native 512:724 framing prevents horizontal clipping */}
        <div
          className="w-full md:w-[252px] lg:w-[278px] shrink-0 relative flex flex-col justify-between gap-2.5 bg-[#131215] p-3"
          style={{
            background: `radial-gradient(240px 240px at 50% 22%, color-mix(in srgb, ${rarityPal.bright} 18%, transparent), #131215 76%)`,
          }}
        >
          <div
            aria-hidden="true"
            className="chrome-dither pointer-events-none absolute inset-0 opacity-30"
            style={{ backgroundPosition: getDitherOffset(servant.name) }}
          />

          <div className="relative z-10 flex flex-col gap-2">
            <button
              type="button"
              onClick={handleOpenArt}
              title="Click to inspect full Ascension art"
              className="group/art relative aspect-[512/724] w-full max-w-[260px] mx-auto overflow-hidden rounded-xl bg-[#131215] ring-1 ring-white/10 shadow-md text-left focus-visible:outline-none"
            >
              <PortraitFrame
                src={activeStage?.url ?? servant.portrait_url ?? servant.face_url}
                fallbackSrc={servant.face_url}
                alt={servant.name}
                variant="bust"
                focalPosition="50% 50%"
                scrim={false}
                accentColor={rarityPal.bright}
                hoverScale
                className="h-full w-full !bg-transparent"
              />
              <span className="pointer-events-none absolute right-2 top-2 z-20 inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#131215]/82 text-[#c5beb4] opacity-0 ring-1 ring-white/12 transition-opacity duration-150 group-hover/art:opacity-100">
                <Maximize2 className="h-3 w-3" />
              </span>
            </button>

            {/* Ascension Stage Switcher */}
            {stages.length > 1 && (
              <div className="flex items-center gap-1 rounded-lg bg-[#1a181e]/95 p-1 ring-1 ring-white/10">
                {stages.map((st, idx) => {
                  const active = idx === stageIdx;
                  return (
                    <button
                      key={st.label}
                      type="button"
                      onClick={() => setStageIdx(idx)}
                      className={cn(
                        "btn-press flex-1 rounded-md py-1 text-[10.5px] font-medium transition-colors",
                        active
                          ? "bg-[#2d2a34] text-[#ece7df] ring-1 ring-white/12"
                          : "text-[#9e9890] hover:bg-[#232028] hover:text-[#ece7df]"
                      )}
                    >
                      {st.shortLabel}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="relative z-10 flex items-center justify-between gap-2 border-t border-white/10 pt-2 text-[10.5px] text-[#9e9890]">
            <span className="font-mono-tech">No. {servant.collection_no}</span>
            <span className="tabular-nums-ui font-medium" style={{ color: rarityPal.bright }}>
              {activeStage?.label ?? "Saint Graph"}
            </span>
          </div>
        </div>

        {/* Right Chaldea Dossier */}
        <div className="min-w-0 flex-1 divide-y divide-[var(--border-hairline)]">
          {/* Header Row */}
          <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-[18px] font-semibold leading-tight text-[var(--text-primary)]">
                  {servant.name}
                </h3>
                <span
                  className="tabular-nums-ui rounded-md px-1.5 py-0.5 text-[11px] font-semibold leading-none"
                  style={{
                    color: rarityPal.cssVar,
                    backgroundColor: `color-mix(in srgb, ${rarityPal.cssVar} 16%, transparent)`,
                  }}
                >
                  {servant.rarity}★
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] text-[var(--text-muted)]">
                <span className="font-medium" style={{ color: classColor }}>
                  {formatClassName(servant.class_name)}
                </span>
                {servant.slot_class && (
                  <>
                    <span className="text-[var(--text-subtle)]">·</span>
                    <span>Slot: {formatClassName(servant.slot_class)}</span>
                  </>
                )}
                {attr && (
                  <>
                    <span className="text-[var(--text-subtle)]">·</span>
                    <span>{attr} attribute</span>
                  </>
                )}
                {servant.collection_no > 0 && (
                  <>
                    <span className="text-[var(--text-subtle)]">·</span>
                    <span className="font-mono-tech text-[11px]">
                      No. {servant.collection_no}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {servant.atlas_url && (
                <button
                  type="button"
                  onClick={() => openProfileExternal(servant.atlas_url)}
                  className="btn-press inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <span>Atlas Academy DB</span>
                  <ExternalLink aria-hidden="true" className="h-3 w-3" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="btn-press inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
                <span>Close</span>
              </button>
            </div>
          </div>

          {/* Core Telemetry & Command Card Deck */}
          <div className="px-4 py-3 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">Level</div>
                <div className="font-display tabular-nums-ui mt-0.5 text-[17px] font-semibold leading-tight text-[var(--text-primary)]">
                  Lv. {servant.level}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Noble Phantasm
                </div>
                <div
                  className="font-display tabular-nums-ui mt-0.5 text-[17px] font-semibold leading-tight"
                  style={{ color: servant.np_level >= 5 ? FGO_GOLD : FGO_ACCENT }}
                >
                  NP{servant.np_level}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">ATK</div>
                <div className="tabular-nums-ui mt-0.5 flex flex-wrap items-baseline gap-1.5">
                  <span className="font-display text-[17px] font-semibold leading-tight text-[var(--text-primary)]">
                    {servant.atk.toLocaleString()}
                  </span>
                  {servant.fou_atk > 0 && (
                    <span
                      className="text-[11px] font-medium"
                      style={{ color: FGO_GOLD }}
                    >
                      +{servant.fou_atk.toLocaleString()} Fou
                    </span>
                  )}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">HP</div>
                <div className="tabular-nums-ui mt-0.5 flex flex-wrap items-baseline gap-1.5">
                  <span className="font-display text-[17px] font-semibold leading-tight text-[var(--text-primary)]">
                    {servant.hp.toLocaleString()}
                  </span>
                  {servant.fou_hp > 0 && (
                    <span
                      className="text-[11px] font-medium"
                      style={{ color: FGO_QUICK }}
                    >
                      +{servant.fou_hp.toLocaleString()} Fou
                    </span>
                  )}
                </div>
              </div>
            </div>

            {servant.cards.length > 0 && (
              <div className="pt-2 border-t border-[var(--border-hairline)]">
                <CommandDeckStrip
                  cards={servant.cards}
                  commandCodes={servant.command_codes}
                />
              </div>
            )}
          </div>

          {/* Noble Phantasm */}
          {servant.noble_phantasm && (
            <NoblePhantasmBand np={servant.noble_phantasm} />
          )}

          {/* Active Skills */}
          <ActiveSkillsGrid skills={servant.skills} showLevel />

          {/* Append Skills */}
          <AppendSkillsStrip
            appends={servant.append_skills}
            fallbackLevels={servant.append_levels}
            showLevel
          />

          {/* Equipped Craft Essence */}
          {servant.ce && (
            <EquippedCeBand ce={servant.ce} onOpenLightbox={onOpenLightbox} />
          )}
        </div>
      </div>
    </section>
  );
}

/* ===========================
   4. COMPENDIUM SERVANT DOSSIER (SERVANT INDEX)
=========================== */

function CompendiumServantDossier({
  dossier,
  onClose,
  onOpenLightbox,
}: {
  dossier: FgoServantDossier;
  onClose: () => void;
  onOpenLightbox: (state: LightboxState) => void;
}) {
  const stages = useMemo(
    () => getAscensionGallery(dossier.ascension_urls, null, dossier.face_url),
    [dossier.ascension_urls, dossier.face_url]
  );

  const [stageIdx, setStageIdx] = useState<number>(() =>
    Math.max(0, stages.length - 1)
  );

  useEffect(() => {
    setStageIdx(Math.max(0, stages.length - 1));
  }, [dossier.id, stages.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const activeStage = stages[stageIdx] ?? stages[0];
  const rarityPal = getRarityColor(dossier.rarity);
  const classColor = getClassColor(dossier.class_name);
  const attr = formatAttribute(dossier.attribute);
  const distinctOriginal =
    dossier.original_name &&
    dossier.original_name.trim().toLowerCase() !==
      dossier.name.trim().toLowerCase()
      ? dossier.original_name.trim()
      : null;

  const handleOpenArt = () => {
    if (stages.length === 0) return;
    onOpenLightbox({
      src: activeStage?.url ?? stages[0].url,
      label: `${dossier.name} — ${activeStage?.label ?? "Portrait"}`,
      items: stages.map((st) => ({
        src: st.url,
        label: `${dossier.name} — ${st.label}`,
      })),
      initialIndex: stageIdx,
    });
  };

  return (
    <section className="animate-panel-enter surface-card-lifted overflow-hidden rounded-xl">
      <span
        aria-hidden="true"
        className="block h-[2px] w-full"
        style={{
          background: `linear-gradient(90deg, ${rarityPal.cssVar} 0%, ${classColor} 55%, transparent 100%)`,
        }}
      />

      <div className="flex flex-col md:flex-row divide-y md:divide-y-0 md:divide-x divide-[var(--border-hairline)]">
        {/* Left Saint Graph Bay — native 512:724 framing prevents horizontal clipping */}
        <div
          className="w-full md:w-[252px] lg:w-[278px] shrink-0 relative flex flex-col justify-between gap-2.5 bg-[#131215] p-3"
          style={{
            background: `radial-gradient(240px 240px at 50% 22%, color-mix(in srgb, ${rarityPal.bright} 18%, transparent), #131215 76%)`,
          }}
        >
          <div
            aria-hidden="true"
            className="chrome-dither pointer-events-none absolute inset-0 opacity-30"
            style={{ backgroundPosition: getDitherOffset(dossier.name) }}
          />

          <div className="relative z-10 flex flex-col gap-2">
            <button
              type="button"
              onClick={handleOpenArt}
              title="Click to inspect full Ascension art"
              className="group/art relative aspect-[512/724] w-full max-w-[260px] mx-auto overflow-hidden rounded-xl bg-[#131215] ring-1 ring-white/10 shadow-md text-left focus-visible:outline-none"
            >
              <PortraitFrame
                src={activeStage?.url ?? dossier.face_url}
                fallbackSrc={dossier.face_url}
                alt={dossier.name}
                variant="bust"
                focalPosition="50% 50%"
                scrim={false}
                accentColor={rarityPal.bright}
                hoverScale
                className="h-full w-full !bg-transparent"
              />
              <span className="pointer-events-none absolute right-2 top-2 z-20 inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#131215]/82 text-[#c5beb4] opacity-0 ring-1 ring-white/12 transition-opacity duration-150 group-hover/art:opacity-100">
                <Maximize2 className="h-3 w-3" />
              </span>
            </button>

            {stages.length > 1 && (
              <div className="flex items-center gap-1 rounded-lg bg-[#1a181e]/95 p-1 ring-1 ring-white/10">
                {stages.map((st, idx) => {
                  const active = idx === stageIdx;
                  return (
                    <button
                      key={st.label}
                      type="button"
                      onClick={() => setStageIdx(idx)}
                      className={cn(
                        "btn-press flex-1 rounded-md py-1 text-[10.5px] font-medium transition-colors",
                        active
                          ? "bg-[#2d2a34] text-[#ece7df] ring-1 ring-white/12"
                          : "text-[#9e9890] hover:bg-[#232028] hover:text-[#ece7df]"
                      )}
                    >
                      {st.shortLabel}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="relative z-10 flex items-center justify-between gap-2 border-t border-white/10 pt-2 text-[10.5px] text-[#9e9890]">
            <span className="font-mono-tech">No. {dossier.collection_no}</span>
            <span className="tabular-nums-ui font-medium" style={{ color: rarityPal.bright }}>
              {activeStage?.label ?? "Saint Graph"}
            </span>
          </div>
        </div>

        {/* Right Compendium Dossier */}
        <div className="min-w-0 flex-1 divide-y divide-[var(--border-hairline)]">
          {/* Header */}
          <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-[18px] font-semibold leading-tight text-[var(--text-primary)]">
                  {dossier.name}
                </h3>
                <span
                  className="tabular-nums-ui rounded-md px-1.5 py-0.5 text-[11px] font-semibold leading-none"
                  style={{
                    color: rarityPal.cssVar,
                    backgroundColor: `color-mix(in srgb, ${rarityPal.cssVar} 16%, transparent)`,
                  }}
                >
                  {dossier.rarity}★
                </span>
                {dossier.cost > 0 && (
                  <span className="tabular-nums-ui rounded-md bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
                    Cost {dossier.cost}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] text-[var(--text-muted)]">
                <span className="font-medium" style={{ color: classColor }}>
                  {formatClassName(dossier.class_name)}
                </span>
                <span className="text-[var(--text-subtle)]">·</span>
                <span className="font-mono-tech text-[11px]">
                  No. {dossier.collection_no}
                </span>
                {attr && (
                  <>
                    <span className="text-[var(--text-subtle)]">·</span>
                    <span>{attr}</span>
                  </>
                )}
                {dossier.gender && (
                  <>
                    <span className="text-[var(--text-subtle)]">·</span>
                    <span>{formatAttribute(dossier.gender)}</span>
                  </>
                )}
                {distinctOriginal && (
                  <>
                    <span className="text-[var(--text-subtle)]">·</span>
                    <span className="text-[var(--text-subtle)] truncate max-w-[200px]">
                      {distinctOriginal}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {dossier.atlas_url && (
                <button
                  type="button"
                  onClick={() => openProfileExternal(dossier.atlas_url)}
                  className="btn-press inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <span>Atlas Academy DB</span>
                  <ExternalLink aria-hidden="true" className="h-3 w-3" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="btn-press inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
                <span>Close</span>
              </button>
            </div>
          </div>

          {/* Stats & Command Deck */}
          <div className="px-4 py-3 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Natural max level
                </div>
                <div className="font-display tabular-nums-ui mt-0.5 text-[17px] font-semibold leading-tight text-[var(--text-primary)]">
                  Lv. {dossier.lv_max}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  ATK (Base → Max)
                </div>
                <div className="tabular-nums-ui mt-0.5 flex items-baseline gap-1.5">
                  <span className="text-[12px] text-[var(--text-muted)]">
                    {dossier.atk_base.toLocaleString()} →
                  </span>
                  <span className="font-display text-[17px] font-semibold leading-tight text-[var(--text-primary)]">
                    {dossier.atk_max.toLocaleString()}
                  </span>
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  HP (Base → Max)
                </div>
                <div className="tabular-nums-ui mt-0.5 flex items-baseline gap-1.5">
                  <span className="text-[12px] text-[var(--text-muted)]">
                    {dossier.hp_base.toLocaleString()} →
                  </span>
                  <span className="font-display text-[17px] font-semibold leading-tight text-[var(--text-primary)]">
                    {dossier.hp_max.toLocaleString()}
                  </span>
                </div>
              </div>
            </div>

            {dossier.cards.length > 0 && (
              <div className="pt-2 border-t border-[var(--border-hairline)]">
                <CommandDeckStrip cards={dossier.cards} />
              </div>
            )}
          </div>

          {/* Noble Phantasm */}
          {dossier.noble_phantasm && (
            <NoblePhantasmBand np={dossier.noble_phantasm} />
          )}

          {/* Active Skills */}
          <ActiveSkillsGrid skills={dossier.skills} showLevel={false} />

          {/* Append Skills */}
          <AppendSkillsStrip appends={dossier.append_skills} showLevel={false} />

          {/* Class / Passive Skills */}
          {dossier.passive_skills.length > 0 && (
            <div className="px-4 py-3 space-y-2">
              <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                Class skills
              </div>
              <div className="flex flex-wrap gap-2">
                {dossier.passive_skills.map((ps) => (
                  <div
                    key={`ps-${ps.num}-${ps.name}`}
                    title={ps.detail || ps.name}
                    className="inline-flex items-start gap-2 rounded-lg bg-[var(--bg-recessed)] px-2.5 py-1.5 max-w-full sm:max-w-[320px]"
                  >
                    <SafeIcon
                      src={ps.icon_url}
                      alt={ps.name}
                      fallbackText="P"
                      className="mt-0.5 h-5 w-5 shrink-0 rounded"
                    />
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-medium text-[var(--text-primary)] truncate">
                        {ps.name}
                      </div>
                      {ps.detail && (
                        <div className="text-[10.5px] leading-snug text-[var(--text-muted)] line-clamp-2">
                          {ps.detail}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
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
  nowMs,
  elapsedSinceFetch,
  weeklyCheckedIds,
  onToggleWeeklyId,
  onJumpToSupport,
  onJumpToEvents,
  onOpenLightbox,
  onRefresh,
  syncing,
}: {
  data: FgoProfile;
  nowMs: number;
  elapsedSinceFetch: number;
  weeklyCheckedIds: number[];
  onToggleWeeklyId: (id: number) => void;
  onJumpToSupport: (servantKey?: string) => void;
  onJumpToEvents: () => void;
  onOpenLightbox: (state: LightboxState) => void;
  onRefresh: (force?: boolean) => void;
  syncing: boolean;
}) {
  const dailyResetLeft =
    data.daily_gate.daily_reset_in_secs > 0
      ? ((data.daily_gate.daily_reset_in_secs - elapsedSinceFetch) % 86400 +
          86400) %
        86400
      : 0;
  const weeklyResetLeft =
    data.daily_gate.weekly_reset_in_secs > 0
      ? ((data.daily_gate.weekly_reset_in_secs - elapsedSinceFetch) % 604800 +
          604800) %
        604800
      : 0;

  const dailyResetText = formatResetHms(dailyResetLeft);
  const weeklyResetText = formatWeeklyReset(weeklyResetLeft);
  const dailyLocalText =
    dailyResetLeft > 0
      ? formatResetLocalTime(nowMs + dailyResetLeft * 1000, false)
      : null;
  const weeklyLocalText =
    weeklyResetLeft > 0
      ? formatResetLocalTime(nowMs + weeklyResetLeft * 1000, true)
      : null;

  const firstDeck = data.decks[0] ?? null;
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

  return (
    <div className="space-y-4">
      {/* Row 1: Server Resets & Today's Chaldea Gate */}
      <section className="surface-card-lifted relative overflow-hidden rounded-xl grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
        <div
          aria-hidden="true"
          className="chrome-dither pointer-events-none absolute right-0 bottom-0 h-24 w-48 max-w-[60%] opacity-[0.26]"
          style={{
            maskImage: CORNER_DITHER_BR_MASK,
            WebkitMaskImage: CORNER_DITHER_BR_MASK,
            backgroundPosition: "120px 64px",
          }}
        />

        {/* Server Resets */}
        <div className="lg:col-span-6 relative z-10 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
              <CalendarClock
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: FGO_ACCENT }}
              />
              <span>Server resets</span>
            </span>
            <span className="rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
              {data.daily_gate.day_name} · {data.daily_gate.server_label}
            </span>
          </div>

          <div className="grid grid-cols-2 divide-x divide-[var(--border-hairline)]">
            <div className="pr-4">
              <div className="text-[11px] text-[var(--text-muted)]">
                Daily login reset
              </div>
              <div className="mt-0.5 text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                <RollingCounter value={dailyResetText} />
              </div>
              {dailyLocalText && (
                <div className="tabular-nums-ui mt-0.5 text-[10.5px] text-[var(--text-subtle)]">
                  {dailyLocalText}
                </div>
              )}
            </div>
            <div className="pl-4">
              <div className="text-[11px] text-[var(--text-muted)]">
                Weekly mission reset
              </div>
              <div className="mt-0.5 text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                <RollingCounter value={weeklyResetText} />
              </div>
              {weeklyLocalText && (
                <div className="tabular-nums-ui mt-0.5 text-[10.5px] text-[var(--text-subtle)]">
                  {weeklyLocalText}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Today's Chaldea Gate */}
        <div className="lg:col-span-6 relative z-10 p-4 sm:p-5 bg-[var(--bg-recessed)]/55 space-y-2.5 flex flex-col justify-center">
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

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <span className="text-[var(--text-muted)]">Ember Gathering</span>
              <div className="flex flex-wrap items-center justify-end gap-1">
                {data.daily_gate.ember_classes.length > 0 ? (
                  data.daily_gate.ember_classes.map((cls) => {
                    const cColor = getClassColor(cls);
                    return (
                      <span
                        key={cls}
                        className="rounded px-1.5 py-0.5 text-[10.5px] font-medium"
                        style={{
                          color: cColor,
                          backgroundColor: `color-mix(in srgb, ${cColor} 14%, transparent)`,
                        }}
                        >
                          {formatClassName(cls)}
                        </span>
                      );
                    })
                  ) : (
                    <span className="text-[var(--text-subtle)]">—</span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                <span className="text-[var(--text-muted)]">Training Ground</span>
                <span
                  className="rounded px-2 py-0.5 text-[10.5px] font-semibold"
                  style={{
                    color: getClassColor(data.daily_gate.training_class),
                    backgroundColor: `color-mix(in srgb, ${getClassColor(
                      data.daily_gate.training_class
                    )} 15%, transparent)`,
                  }}
                >
                  {formatClassName(data.daily_gate.training_class)}
                </span>
              </div>
            </div>
          </div>
        </section>

      {/* Row 2: Featured Support Lineup Strip */}
      <section className="surface-card rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 sm:px-5 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <Users
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0"
              style={{ color: FGO_ACCENT }}
            />
            <h3 className="text-[13px] font-medium text-[var(--text-primary)] truncate">
              {firstDeck
                ? `Featured Support Lineup · ${firstDeck.label}`
                : "Featured Support Lineup"}
            </h3>
            {firstDeck && (
              <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                {firstDeck.servants.length} Servants
              </span>
            )}
          </div>

          {firstDeck ? (
            <button
              type="button"
              onClick={() => onJumpToSupport()}
              className="btn-press inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <span>Inspect Support Setup</span>
              <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        {firstDeck && firstDeck.servants.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-9 divide-y sm:divide-y-0 divide-x divide-[var(--border-hairline)]">
            {firstDeck.servants.slice(0, 9).map((sv) => {
              const rPal = getRarityColor(sv.rarity);
              const svKey = `${firstDeck.key}:${sv.slot_index}:${sv.servant_id}`;
              return (
                <button
                  key={svKey}
                  type="button"
                  onClick={() => onJumpToSupport(svKey)}
                  title={`${sv.name} · ${formatClassName(sv.slot_class)} · Lv. ${sv.level} · NP${sv.np_level} · ${formatSkillLevels(sv.skill_levels)}`}
                  className="btn-press group flex flex-col items-center gap-1.5 p-2.5 text-center transition-colors hover:bg-[var(--bg-hover)]/65"
                >
                  <div className="relative h-12 w-12 overflow-hidden rounded-lg bg-[#131215] ring-1 ring-[var(--border-hairline)]">
                    <SafeIcon
                      src={sv.face_url || sv.portrait_url}
                      alt={sv.name}
                      fallbackText={sv.name.slice(0, 2)}
                      fit="cover"
                      className="h-full w-full transition-transform duration-150 group-hover:scale-105"
                    />
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2px]"
                      style={{ backgroundColor: rPal.bright }}
                    />
                    <span className="tabular-nums-ui absolute right-0.5 top-0.5 rounded bg-[#131215]/88 px-1 text-[9px] font-semibold text-[#ece7df]">
                      NP{sv.np_level}
                    </span>
                  </div>
                  <div className="w-full min-w-0 space-y-0.5">
                    <div className="text-[10px] text-[var(--text-subtle)] truncate">
                      {formatClassName(sv.slot_class)}
                    </div>
                    <div className="text-[11px] font-medium text-[var(--text-primary)] truncate">
                      {sv.name}
                    </div>
                    <div className="tabular-nums-ui text-[10px] text-[var(--text-muted)]">
                      Lv.{sv.level} · {formatSkillLevels(sv.skill_levels)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 bg-[var(--bg-recessed)]/45">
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
              <button
                type="button"
                disabled={syncing}
                onClick={() => onRefresh(true)}
                className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
              >
                <RefreshCw
                  aria-hidden="true"
                  className={cn("h-3 w-3", syncing ? "animate-spin" : "")}
                />
                <span>Refresh</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Row 3: Live Events & Weekly Missions Quick Glance */}
      <section className="surface-card rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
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
              {topEvents.map((ev) => {
                const cd = formatEventCountdown(ev.ended_at, nowMs);
                return (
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
                      <EndgameResetPill label={cd.label} tier={cd.tier} />
                    </div>
                  </div>
                );
              })}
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
                      {weeklyDone}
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
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                  <div
                    className="h-full rounded-full transition-[width] duration-300 ease-[var(--ease-out)]"
                    style={{
                      width: `${weeklyPct}%`,
                      backgroundColor:
                        weeklyTotal > 0 && weeklyDone >= weeklyTotal
                          ? "var(--tone-success)"
                          : FGO_ACCENT,
                    }}
                  />
                </div>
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
  selectedServantKey,
  onSelectServantKey,
  onOpenLightbox,
  onRefresh,
  syncing,
}: {
  data: FgoProfile;
  activeDeckKey: string;
  onSelectDeckKey: (key: string) => void;
  selectedServantKey: string | null;
  onSelectServantKey: (key: string | null) => void;
  onOpenLightbox: (state: LightboxState) => void;
  onRefresh: (force?: boolean) => void;
  syncing: boolean;
}) {
  const activeDeck =
    data.decks.find((d) => d.key === activeDeckKey) ?? data.decks[0] ?? null;

  const selectedServant = useMemo(() => {
    if (!activeDeck || !selectedServantKey) return null;
    return (
      activeDeck.servants.find(
        (sv) =>
          `${activeDeck.key}:${sv.slot_index}:${sv.servant_id}` ===
          selectedServantKey
      ) ?? null
    );
  }, [activeDeck, selectedServantKey]);

  if (!activeDeck) {
    return (
      <section className="surface-card-lifted relative overflow-hidden rounded-xl p-6">
        <div
          aria-hidden="true"
          className="chrome-dither pointer-events-none absolute right-0 top-0 h-28 w-52 max-w-[65%] opacity-[0.30]"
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
            <button
              type="button"
              disabled={syncing}
              onClick={() => onRefresh(true)}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
            >
              <RefreshCw
                aria-hidden="true"
                className={cn("h-3 w-3", syncing ? "animate-spin" : "")}
              />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      {/* Deck Selector & Rayshift Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {data.decks.map((deck) => {
            const active = deck.key === activeDeck.key;
            return (
              <button
                key={deck.key}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  onSelectDeckKey(deck.key);
                  onSelectServantKey(null);
                }}
                style={
                  active
                    ? {
                        color: FGO_ACCENT,
                        backgroundColor:
                          "color-mix(in srgb, var(--fgo-accent, #86a0d4) 15%, transparent)",
                        boxShadow:
                          "inset 0 0 0 1px color-mix(in srgb, var(--fgo-accent, #86a0d4) 32%, transparent)",
                      }
                    : undefined
                }
                className={cn(
                  "btn-press inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium transition-colors",
                  active
                    ? ""
                    : "border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                )}
              >
                <Layers aria-hidden="true" className="h-3 w-3 opacity-80" />
                <span>{deck.label}</span>
                <span className="tabular-nums-ui text-[10.5px] opacity-75">
                  ({deck.servants.length})
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeDeck.image_url && (
            <button
              type="button"
              onClick={() =>
                onOpenLightbox({
                  src: activeDeck.image_url,
                  label: `${data.account.master_name || "Chaldea"} — ${activeDeck.label}`,
                })
              }
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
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
            className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <span>Open on Rayshift</span>
            <ExternalLink aria-hidden="true" className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* 5-column Servant Portrait Gallery */}
      {activeDeck.servants.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {activeDeck.servants.map((sv) => {
            const svKey = `${activeDeck.key}:${sv.slot_index}:${sv.servant_id}`;
            const isSelected = selectedServantKey === svKey;
            const rarityPal = getRarityColor(sv.rarity);
            const classColor = getClassColor(sv.class_name);

            return (
              <button
                key={svKey}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectServantKey(isSelected ? null : svKey)}
                style={getInteractiveCardStyle(rarityPal.cssVar, isSelected, {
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
                  <div
                    aria-hidden="true"
                    className="chrome-dither pointer-events-none absolute inset-0 opacity-30"
                    style={{ backgroundPosition: getDitherOffset(sv.name) }}
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[2px]"
                    style={{ backgroundColor: rarityPal.bright }}
                  />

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

                  {/* Corner Badges: Slot Class (top-left) & Inspecting / NP (top-right) */}
                  <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex items-center justify-between gap-1">
                    <span
                      className="rounded-[5px] bg-[#131215]/88 px-1.5 py-0.5 text-[10px] font-semibold leading-none ring-1 ring-white/10 truncate max-w-[65%]"
                      style={{ color: classColor }}
                    >
                      {formatClassName(sv.slot_class || sv.class_name)}
                    </span>

                    {isSelected ? (
                      <span
                        className="rounded-[5px] px-1.5 py-0.5 text-[10px] font-semibold leading-none ring-1 ring-white/15"
                        style={{
                          color: "#131215",
                          backgroundColor: rarityPal.bright,
                        }}
                      >
                        Inspecting
                      </span>
                    ) : (
                      <span
                        className="tabular-nums-ui rounded-[5px] bg-[#131215]/88 px-1.5 py-0.5 text-[10px] font-semibold leading-none ring-1 ring-white/10"
                        style={{
                          color: sv.np_level >= 5 ? FGO_GOLD_HEX : "#ece7df",
                        }}
                      >
                        NP{sv.np_level}
                      </span>
                    )}
                  </div>
                </div>

                {/* Matte Cozy Dark Footer */}
                <div className="flex flex-1 flex-col justify-between border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-2.5 py-2 space-y-1.5">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1.5 min-w-0">
                      <span
                        title={sv.name}
                        className="text-[12px] font-semibold leading-tight text-[var(--text-primary)] truncate"
                      >
                        {sv.name}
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
                        {formatSkillLevels(sv.skill_levels)}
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
                        title={sv.ce.name}
                        className="text-[10.5px] text-[var(--text-muted)] truncate flex-1"
                      >
                        {sv.ce.name}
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

      {/* Rich Chaldea Servant Inspector */}
      {selectedServant && (
        <SupportServantInspector
          servant={selectedServant}
          onClose={() => onSelectServantKey(null)}
          onOpenLightbox={onOpenLightbox}
        />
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
      className="surface-card rounded-xl overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-[var(--border-hairline)]">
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
              "tabular-nums-ui shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold",
              allDone
                ? "bg-[var(--tone-success)]/15 text-[var(--tone-success)]"
                : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            )}
          >
            {completed} / {total}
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

      {expanded && (
        <div>
          <div className="h-1 w-full bg-[var(--bg-recessed)]">
            <div
              className="h-full transition-[width] duration-300 ease-[var(--ease-out)]"
              style={{
                width: `${pct}%`,
                backgroundColor: allDone ? "var(--tone-success)" : FGO_ACCENT,
              }}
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
        </div>
      )}
    </section>
  );
}

function EventsMissionsTab({
  data,
  nowMs,
  elapsedSinceFetch,
  weeklyCheckedIds,
  onToggleWeeklyId,
  onSetWeeklyIds,
  onOpenLightbox,
}: {
  data: FgoProfile;
  nowMs: number;
  elapsedSinceFetch: number;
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
            const cd = formatEventCountdown(ev.ended_at, nowMs);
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
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-medium text-[var(--text-primary)]">
                        {ev.name}
                      </span>
                      {ev.category && (
                        <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)]">
                          {ev.category}
                        </span>
                      )}
                    </div>
                    {(startLabel || endLabel) && (
                      <div className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                        {startLabel ? `${startLabel} – ` : "Ends "}
                        {endLabel || "TBD"}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <EndgameResetPill label={cd.label} tier={cd.tier} />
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
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-medium text-[var(--text-primary)]">
                        {ev.name}
                      </span>
                      {ev.category && (
                        <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)]">
                          {ev.category}
                        </span>
                      )}
                    </div>
                    {formatUnixShortDate(ev.started_at) && (
                      <div className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                        Opens {formatUnixShortDate(ev.started_at)}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className="tabular-nums-ui rounded-md px-2 py-0.5 text-[10.5px] font-medium"
                      style={{
                        color: FGO_EXTRA,
                        backgroundColor:
                          "color-mix(in srgb, var(--fgo-extra, #a696d6) 14%, transparent)",
                      }}
                    >
                      {formatStartsIn(
                        ev.started_at,
                        ev.starts_in_secs,
                        elapsedSinceFetch,
                        nowMs
                      )}
                    </span>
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

function ServantIndexTab({
  region,
  totalInRegion,
  onOpenLightbox,
}: {
  region: string;
  totalInRegion: number;
  onOpenLightbox: (state: LightboxState) => void;
}) {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [classFilter, setClassFilter] =
    useState<(typeof FGO_CLASS_FILTERS)[number]>("All");
  const [rarityFilter, setRarityFilter] = useState<number | null>(null);

  const [results, setResults] = useState<FgoServantIndexEntry[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [selectedCollectionNo, setSelectedCollectionNo] = useState<
    number | null
  >(null);
  const [dossier, setDossier] = useState<FgoServantDossier | null>(null);
  const [loadingDossier, setLoadingDossier] = useState(false);
  const [dossierError, setDossierError] = useState<string | null>(null);

  const searchReqIdRef = useRef(0);
  const detailReqIdRef = useRef(0);
  const dossierAnchorRef = useRef<HTMLDivElement | null>(null);

  // Debounce search input
  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 240);
    return () => window.clearTimeout(t);
  }, [query]);

  // Execute live Atlas Academy Servant search
  useEffect(() => {
    const reqId = ++searchReqIdRef.current;
    let active = true;
    setSearching(true);
    setSearchError(null);

    const apiClass = classFilter === "All" ? undefined : classFilter;
    const apiRarity = rarityFilter ?? undefined;

    searchFgoServants(debouncedQuery, apiClass, apiRarity, region)
      .then((list) => {
        if (!active || reqId !== searchReqIdRef.current) return;
        setResults(list);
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
  }, [debouncedQuery, classFilter, rarityFilter, region]);

  const handleInspectServant = useCallback(
    async (entry: FgoServantIndexEntry) => {
      if (selectedCollectionNo === entry.collection_no && dossier) {
        setSelectedCollectionNo(null);
        setDossier(null);
        setDossierError(null);
        return;
      }

      const reqId = ++detailReqIdRef.current;
      setSelectedCollectionNo(entry.collection_no);
      setLoadingDossier(true);
      setDossierError(null);

      window.requestAnimationFrame(() => {
        dossierAnchorRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
      });

      try {
        const detail = await fetchFgoServantDetail(entry.collection_no, region);
        if (reqId !== detailReqIdRef.current) return;
        setDossier(detail);
      } catch (err) {
        if (reqId !== detailReqIdRef.current) return;
        setDossier(null);
        setDossierError(
          formatErrorMessage(
            err,
            `Could not load Servant dossier for ${entry.name}.`
          )
        );
      } finally {
        if (reqId === detailReqIdRef.current) {
          setLoadingDossier(false);
        }
      }
    },
    [dossier, region, selectedCollectionNo]
  );

  const hasFilters =
    query.trim().length > 0 || classFilter !== "All" || rarityFilter !== null;

  return (
    <div className="space-y-4">
      {/* Search & Filter Command Bar */}
      <section className="surface-card rounded-xl overflow-hidden divide-y divide-[var(--border-hairline)]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-subtle)]"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${totalInRegion > 0 ? totalInRegion.toLocaleString() : ""} ${region} Servants by name or ID…`}
              aria-label="Search Fate/Grand Order Servants"
              className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-8 pr-8 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] focus:border-[var(--border-strong)]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-subtle)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Rarity Filter Pills */}
          <div className="flex flex-wrap items-center gap-1">
            {FGO_RARITY_FILTERS.map((r) => {
              const active = rarityFilter === r;
              const pal = r ? getRarityColor(r) : null;
              return (
                <button
                  key={r ?? "all"}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setRarityFilter(r)}
                  style={
                    active && pal
                      ? {
                          color: pal.cssVar,
                          backgroundColor: `color-mix(in srgb, ${pal.cssVar} 16%, transparent)`,
                        }
                      : undefined
                  }
                  className={cn(
                    "btn-press tabular-nums-ui rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
                    active
                      ? pal
                        ? ""
                        : "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                      : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                  )}
                >
                  {r === null ? "All ★" : `${r}★`}
                </button>
              );
            })}
          </div>
        </div>

        {/* Class Filter Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[var(--bg-recessed)]/50">
          <div className="flex flex-wrap items-center gap-1">
            {FGO_CLASS_FILTERS.map((cls) => {
              const active = classFilter === cls;
              const cColor = cls === "All" ? null : getClassColor(cls);
              return (
                <button
                  key={cls}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setClassFilter(cls)}
                  style={
                    active && cColor
                      ? {
                          color: cColor,
                          backgroundColor: `color-mix(in srgb, ${cColor} 16%, transparent)`,
                        }
                      : undefined
                  }
                  className={cn(
                    "btn-press rounded-md px-2 py-1 text-[11px] transition-colors",
                    active
                      ? cColor
                        ? "font-medium"
                        : "bg-[var(--bg-hover)] font-medium text-[var(--text-primary)]"
                      : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                  )}
                >
                  {cls}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 text-[11px] text-[var(--text-subtle)] shrink-0">
            {searching ? (
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>Searching…</span>
              </span>
            ) : (
              <span className="tabular-nums-ui">
                {results.length.toLocaleString()} shown
              </span>
            )}
            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setClassFilter("All");
                  setRarityFilter(null);
                }}
                className="btn-press text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline-offset-2 hover:underline"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Selected Compendium Servant Dossier */}
      <div ref={dossierAnchorRef} />
      {loadingDossier && (
        <section className="surface-card-lifted rounded-xl p-5 flex items-center gap-3 text-[12.5px] text-[var(--text-muted)]">
          <Loader2
            className="h-4 w-4 animate-spin shrink-0"
            style={{ color: FGO_ACCENT }}
          />
          <span>Loading full Servant dossier from Atlas Academy…</span>
        </section>
      )}
      {!loadingDossier && dossierError && (
        <section className="surface-card rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-[12px] text-[var(--tone-error)]">
          <span>{dossierError}</span>
          <button
            type="button"
            onClick={() => {
              setDossierError(null);
              setSelectedCollectionNo(null);
            }}
            className="btn-press text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            Dismiss
          </button>
        </section>
      )}
      {!loadingDossier && dossier && (
        <CompendiumServantDossier
          dossier={dossier}
          onClose={() => {
            setSelectedCollectionNo(null);
            setDossier(null);
          }}
          onOpenLightbox={onOpenLightbox}
        />
      )}

      {/* Search Results 5-Column Grid */}
      {searchError ? (
        <section className="surface-card rounded-xl px-5 py-4 text-[12px] text-[var(--tone-error)]">
          {searchError}
        </section>
      ) : results.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {results.map((sv) => {
            const isSelected = selectedCollectionNo === sv.collection_no;
            const rPal = getRarityColor(sv.rarity);
            const cColor = getClassColor(sv.class_name);

            return (
              <button
                key={`${sv.id}-${sv.collection_no}`}
                type="button"
                aria-pressed={isSelected}
                onClick={() => void handleInspectServant(sv)}
                style={getInteractiveCardStyle(rPal.cssVar, isSelected)}
                className="surface-card btn-press group flex flex-col overflow-hidden rounded-xl text-left"
              >
                <div className="flex items-center gap-2.5 p-2.5">
                  <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-[#131215] ring-1 ring-[var(--border-hairline)]">
                    <SafeIcon
                      src={sv.face_url}
                      alt={sv.name}
                      fallbackText={sv.name.slice(0, 2)}
                      fit="cover"
                      className="h-full w-full transition-transform duration-150 group-hover:scale-105"
                    />
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2px]"
                      style={{ backgroundColor: rPal.bright }}
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div
                      title={sv.name}
                      className="text-[12px] font-semibold leading-tight text-[var(--text-primary)] truncate"
                    >
                      {sv.name}
                    </div>
                    <div className="flex items-center gap-1.5 text-[10.5px]">
                      <span
                        className="tabular-nums-ui font-semibold"
                        style={{ color: rPal.cssVar }}
                      >
                        {sv.rarity}★
                      </span>
                      <span className="truncate" style={{ color: cColor }}>
                        {formatClassName(sv.class_name)}
                      </span>
                    </div>
                    <div className="font-mono-tech text-[10px] text-[var(--text-subtle)]">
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
  const [subTab, setSubTab] = useState<FgoSubTab>("summary");
  const tabDirection = useTabDirection(subTab, FGO_TAB_ORDER);

  const [editingLink, setEditingLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const [activeDeckKey, setActiveDeckKey] = useState<string>("");
  const [selectedServantKey, setSelectedServantKey] = useState<string | null>(
    null
  );
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);

  const data = profile?.profile ?? null;
  const connected = Boolean(status?.connected || profile?.connected);

  // Live 1-second clock for AP regeneration, server resets, and event countdowns
  const nowMs = useLiveSecondClock(Boolean(data));

  // Anchor fetch timestamp so relative reset durations tick smoothly
  const [fetchedAnchorMs, setFetchedAnchorMs] = useState<number>(() =>
    Date.now()
  );
  useEffect(() => {
    const parsed = profile?.fetched_at ? Date.parse(profile.fetched_at) : NaN;
    setFetchedAnchorMs(Number.isNaN(parsed) ? Date.now() : parsed);
  }, [profile?.fetched_at, data]);

  const elapsedSinceFetch = Math.max(
    0,
    Math.floor((nowMs - fetchedAnchorMs) / 1000)
  );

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

  const handleCopyFriendCode = async (code: string) => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      toast.success(`Copied Friend Code ${code}`);
      window.setTimeout(() => setCopiedCode(false), 1600);
    } catch {
      toast.error("Could not copy Friend Code");
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      await onDisconnect();
      setEditingLink(false);
      setSelectedServantKey(null);
    } catch (err) {
      toast.error(formatErrorMessage(err, "Could not disconnect FGO profile."));
    } finally {
      setDisconnecting(false);
    }
  };

  const handleJumpToSupport = useCallback(
    (servantKey?: string) => {
      if (data?.decks[0]) {
        setActiveDeckKey(data.decks[0].key);
      }
      if (servantKey) {
        setSelectedServantKey(servantKey);
      }
      setSubTab("support");
    },
    [data?.decks]
  );

  const dossierStats = useMemo<DossierStatCell[]>(() => {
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

  const headerMeta = useMemo(() => {
    if (!data) return [];
    const items: { label: string; value: string }[] = [];
    if (profile?.fetched_at) {
      items.push({
        label: "Synced",
        value: formatRelativeTimestamp(profile.fetched_at),
      });
    }
    const rayshiftRel = formatUnixRelative(data.account.last_rayshift_update);
    if (rayshiftRel) {
      items.push({
        label: "Rayshift updated",
        value: rayshiftRel,
      });
    }
    if (data.servant_count_in_region > 0) {
      items.push({
        label: `${data.account.region} Servants`,
        value: data.servant_count_in_region.toLocaleString(),
      });
    }
    return items;
  }, [data, profile?.fetched_at]);

  const tabOptions = useMemo<readonly SegmentedOption<FgoSubTab>[]>(() => {
    const activeEventCount =
      (data?.active_events.length ?? 0) + (data?.active_campaigns.length ?? 0);
    return [
      { id: "summary", label: "Summary" },
      { id: "support", label: "Support Setup" },
      {
        id: "events",
        label: "Events & Missions",
        badge: activeEventCount > 0 ? String(activeEventCount) : undefined,
      },
      { id: "index", label: "Servant Index" },
    ];
  }, [data?.active_events.length, data?.active_campaigns.length]);

  const formattedCode =
    data?.account.formatted_friend_code ||
    data?.account.friend_code ||
    status?.account?.formatted_friend_code ||
    status?.account?.friend_code ||
    "";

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
          <DossierHeaderShell
            name={data.account.master_name || "Chaldea Master"}
            avatarUrl={featuredServant?.face_url ?? null}
            avatarFallbackSrc={featuredServant?.portrait_url ?? null}
            avatarFallback={
              (data.account.master_name || "CH").slice(0, 2).toUpperCase()
            }
            avatarShape="circle"
            accentColor={FGO_ACCENT}
            backdropUrl={
              featuredServant?.narrow_url || featuredServant?.portrait_url || null
            }
            backdropFit="portrait"
            ditherCorner
            badges={
              <>
                <span
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold"
                  style={{
                    color: FGO_ACCENT,
                    backgroundColor:
                      "color-mix(in srgb, var(--fgo-accent, #86a0d4) 16%, transparent)",
                  }}
                >
                  <Globe aria-hidden="true" className="h-3 w-3" />
                  <span>{data.account.region}</span>
                </span>

                {data.account.master_level > 0 && (
                  <span className="tabular-nums-ui rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                    Master Lv. {data.account.master_level}
                  </span>
                )}

                {formattedCode && (
                  <button
                    type="button"
                    onClick={() => void handleCopyFriendCode(formattedCode)}
                    title="Copy Friend Code"
                    className="btn-press font-mono-tech inline-flex items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  >
                    <span>{formattedCode}</span>
                    {copiedCode ? (
                      <Check className="h-2.5 w-2.5 text-[var(--tone-success)]" />
                    ) : (
                      <Copy className="h-2.5 w-2.5 opacity-70" />
                    )}
                  </button>
                )}

                {data.account.rayshift_synced ? (
                  <button
                    type="button"
                    onClick={() =>
                      openProfileExternal(
                        data.account.rayshift_url || "https://rayshift.io/lookup"
                      )
                    }
                    className="btn-press inline-flex items-center gap-1 rounded-md bg-[var(--tone-success)]/14 px-2 py-0.5 text-[10.5px] font-medium text-[var(--tone-success)] hover:bg-[var(--tone-success)]/20"
                  >
                    <span>Rayshift synced</span>
                    <ExternalLink aria-hidden="true" className="h-2.5 w-2.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      openProfileExternal("https://rayshift.io/lookup")
                    }
                    className="btn-press inline-flex items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[10.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <span>Rayshift unindexed</span>
                    <ExternalLink aria-hidden="true" className="h-2.5 w-2.5" />
                  </button>
                )}

                {data.stale && (
                  <span className="rounded-md bg-[var(--tone-warning)]/14 px-2 py-0.5 text-[10.5px] font-medium text-[var(--tone-warning)]">
                    Cached
                  </span>
                )}
              </>
            }
            signature={data.account.message || null}
            meta={headerMeta}
            rightSlot={
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => onRefresh(true)}
                  className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-45"
                >
                  <RefreshCw
                    aria-hidden="true"
                    className={cn("h-3.5 w-3.5", syncing ? "animate-spin" : "")}
                  />
                  <span>{syncing ? "Syncing…" : "Refresh"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditingLink((v) => !v)}
                  title="Update Friend Code or region"
                  aria-label="Update Friend Code or region"
                  className="btn-press inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <Link2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={disconnecting}
                  onClick={() => void handleDisconnect()}
                  title="Disconnect Chaldea profile"
                  aria-label="Disconnect Chaldea profile"
                  className="btn-press inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)] disabled:opacity-45"
                >
                  <Unlink className="h-3.5 w-3.5" />
                </button>
              </div>
            }
            stats={dossierStats}
          />

          {/* Non-fatal sync warning banner */}
          {profile?.error && (
            <div className="rounded-xl border border-[var(--tone-warning)]/25 bg-[var(--tone-warning)]/10 px-4 py-2.5 text-[12px] text-[var(--tone-warning)]">
              Showing cached Chaldea telemetry — {profile.error}
            </div>
          )}

          {/* Underline Sub-Navigation */}
          <SegmentedControl
            value={subTab}
            onChange={setSubTab}
            variant="underline"
            accentColor={FGO_ACCENT}
            options={tabOptions}
          />

          {/* Sub-Tab Panels */}
          {subTab === "summary" && (
            <ProfileTabPanel tabKey="fgo-summary" direction={tabDirection}>
              <SummaryTab
                data={data}
                nowMs={nowMs}
                elapsedSinceFetch={elapsedSinceFetch}
                weeklyCheckedIds={weeklyCheckedIds}
                onToggleWeeklyId={toggleWeeklyMissionId}
                onJumpToSupport={handleJumpToSupport}
                onJumpToEvents={() => setSubTab("events")}
                onOpenLightbox={setLightbox}
                onRefresh={onRefresh}
                syncing={syncing}
              />
            </ProfileTabPanel>
          )}

          {subTab === "support" && (
            <ProfileTabPanel tabKey="fgo-support" direction={tabDirection}>
              <SupportSetupTab
                data={data}
                activeDeckKey={activeDeckKey}
                onSelectDeckKey={setActiveDeckKey}
                selectedServantKey={selectedServantKey}
                onSelectServantKey={setSelectedServantKey}
                onOpenLightbox={setLightbox}
                onRefresh={onRefresh}
                syncing={syncing}
              />
            </ProfileTabPanel>
          )}

          {subTab === "events" && (
            <ProfileTabPanel tabKey="fgo-events" direction={tabDirection}>
              <EventsMissionsTab
                data={data}
                nowMs={nowMs}
                elapsedSinceFetch={elapsedSinceFetch}
                weeklyCheckedIds={weeklyCheckedIds}
                onToggleWeeklyId={toggleWeeklyMissionId}
                onSetWeeklyIds={updateWeeklyCheckedIds}
                onOpenLightbox={setLightbox}
              />
            </ProfileTabPanel>
          )}

          {subTab === "index" && (
            <ProfileTabPanel tabKey="fgo-index" direction={tabDirection}>
              <ServantIndexTab
                region={data.account.region}
                totalInRegion={data.servant_count_in_region}
                onOpenLightbox={setLightbox}
              />
            </ProfileTabPanel>
          )}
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
