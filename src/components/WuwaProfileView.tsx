import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import NumberFlow from "@number-flow/react";
import { AnimatePresence, motion } from "motion/react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Clock,
  Compass,
  Disc3,
  Info,
  Link2,
  LogIn,
  Mail,
  Package,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Sparkles,
  Swords,
  Trophy,
  Unlink,
  Users,
} from "./icons";
import { halcyonToast } from "../lib/halcyonToast";
import {
  AccountCardActionFooter,
  ConnectedStatusIndicator,
  MaskedUid,
} from "./AccountConnectPrimitives";
import { DotMatrixBar } from "./DotMatrixBar";
import { PixelLoader } from "./PixelLoader";
import {
  collapseRevealVariants,
  instantTransition,
  pillSpring,
  snappySpring,
} from "../lib/motion";
import { useVisualPrefs } from "../lib/preferences";
import {
  disconnectWuwa,
  fetchWuwaProfile,
  getWuwaConveneCache,
  getWuwaStatus,
  openWuwaGeetest,
  syncWuwaConvene,
  wuwaLogin,
  type WuwaConveneBanner,
  type WuwaConveneSummary,
  type WuwaProfile,
  type WuwaStatus,
} from "../lib/tauri";
import {
  cn,
  computeWuwaWaveplatesLive,
  formatRelativeTimestamp,
} from "../lib/utils";
import { GameEnergyIcon } from "./GameEnergyIcon";
import { HalcyonSelect, type SelectOption } from "./HalcyonSelect";
import { RollingCounter } from "./OverviewWidgets";
import { SecretField } from "./SecretField";
import { ThinkingOrb } from "./ThinkingOrb";
import {
  AsciiHalftoneAccent,
  CORNER_DITHER_BR_MASK,
  CORNER_DITHER_TR_MASK,
  DossierMetricValue,
  FAST_NUMBER_SPIN_TIMING,
  InspectorDrawer,
  InspectorPagerControls,
  ProfileDitherOverlay,
  ProfileEmptyState,
  ProfileSkeleton,
  ProfileTabPanel,
  ProfileTabs,
  getInteractiveCardStyle,
  hashProfileDitherOffset,
  useTabDirection,
  type ProfileTabOption,
} from "./profiles/ProfilePrimitives";
import {
  ProfileColophonFooter,
  ProfileHeroHeader,
  ProfileMetaRail,
  ProfileWarningBanner,
  StudioMetaDot,
  formatDurationShort,
  formatErrorMessage,
  useLiveClockMs,
  type ProfileHeaderMetric,
} from "./profiles/ProfileStudioShell";

const WUWA_ACCENT = "var(--wuwa-accent)";
const WUWA_ACCENT_HEX = "#6db8ae";
const WUWA_GOLD = "var(--wuwa-gold)";
const WUWA_PURPLE = "var(--wuwa-purple)";

const WUWA_ELEMENT_ACCENTS: Record<number, { color: string; label: string }> = {
  1: { color: "#7eb5d6", label: "Glacio" },
  2: { color: "#d67d6b", label: "Fusion" },
  3: { color: "#ab8fd6", label: "Electro" },
  4: { color: "#74bfa9", label: "Aero" },
  5: { color: "#d6be6a", label: "Spectro" },
  6: { color: "#bf82c7", label: "Havoc" },
};

const WUWA_EXPECTED_AVG_PITY = 62.5;
const WUWA_PITY_STD_DEV = 21.5;

const WUWA_REGION_OPTIONS: SelectOption[] = [
  { value: "", label: "Auto-detect region", sublabel: "Recommended — matches your Kuro Pass server" },
  { value: "America", label: "America", sublabel: "NA / SA" },
  { value: "Europe", label: "Europe", sublabel: "EU" },
  { value: "Asia", label: "Asia", sublabel: "JP / KR / Asia" },
  { value: "SEA", label: "Southeast Asia (SEA)", sublabel: "SEA" },
  { value: "HMT", label: "HK / MO / TW (HMT)", sublabel: "HMT" },
];

const WUWA_SOFT_PITY = 65;
const WUWA_STANDARD_5STAR_RESONATORS = new Set([
  "verina",
  "calcharo",
  "encore",
  "jianxin",
  "lingyang",
]);

interface WuwaFiftyFiftyInfo {
  state: "guaranteed" | "fifty_fifty";
  label: string;
  detail: string;
}

function isStandardWuwaResonator(name: string): boolean {
  return WUWA_STANDARD_5STAR_RESONATORS.has(name.trim().toLowerCase());
}

function getWuwaFiftyFiftyStatus(
  banner: WuwaConveneBanner
): WuwaFiftyFiftyInfo | null {
  if (banner.pool_type === 1) {
    const latest = banner.five_stars?.[0];
    if (latest && isStandardWuwaResonator(latest.name)) {
      return {
        state: "guaranteed",
        label: "Guaranteed",
        detail: `Next 5★ featured guaranteed (last: ${latest.name})`,
      };
    }
    return {
      state: "fifty_fifty",
      label: "50/50",
      detail: latest
        ? `Next 5★ is 50/50 (last: ${latest.name})`
        : "Next 5★ is 50/50",
    };
  }
  if (banner.pool_type === 2) {
    return {
      state: "guaranteed",
      label: "Guaranteed",
      detail: "Featured Weapon Convene is 100% guaranteed (no 50/50)",
    };
  }
  return null;
}
const WAVEPLATE_REGEN_SEC = 360; // 1 Waveplate every 6 minutes
const STORED_WAVEPLATE_REGEN_SEC = 720; // 1 Crystal Solvent overflow every 12 minutes
const WEEKLY_CHALLENGE_MAX = 3;

const WUWA_HEADER_BANNER_MASK =
  "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.14) 18%, rgba(0,0,0,0.62) 48%, rgba(0,0,0,0.9) 78%, black 100%)";

const WUWA_HEADER_BANNER_SCRIM =
  "linear-gradient(to left, rgba(16,15,20,0.74) 0%, rgba(16,15,20,0.36) 40%, rgba(16,15,20,0.08) 70%, transparent 100%)";

type WuwaSubTab = "overview" | "convene";
const WUWA_TAB_ORDER: readonly WuwaSubTab[] = ["overview", "convene"];

/* ===========================
   HELPERS
=========================== */

function isCancelledError(msg: string): boolean {
  const low = msg.toLowerCase();
  return low.includes("cancel") || low.includes("closed");
}

function createDisconnectedWuwaStatus(hasConveneCache: boolean): WuwaStatus {
  return {
    connected: false,
    uid: null,
    name: null,
    region: null,
    level: null,
    last_synced: null,
    has_convene_cache: hasConveneCache,
  };
}

function formatFullAtClock(remainingSec: number, nowMs: number): string | null {
  if (remainingSec <= 0) return null;
  const target = new Date(nowMs + remainingSec * 1000);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date(nowMs);
  const sameDay =
    target.getFullYear() === now.getFullYear() &&
    target.getMonth() === now.getMonth() &&
    target.getDate() === now.getDate();
  const timeStr = target.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  return sameDay ? `Full today at ${timeStr}` : `Full tomorrow at ${timeStr}`;
}

function formatJoinDate(createTime: number): string | null {
  if (!createTime || createTime <= 0) return null;
  const ms = createTime > 1_000_000_000_000 ? createTime : createTime * 1000;
  const dt = new Date(ms);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function computeStoredWaveplates(
  profile: WuwaProfile,
  nowMs: number
): { current: number; max: number; remainingSec: number } {
  const max =
    profile.max_stored_waveplates > 0 ? profile.max_stored_waveplates : 480;
  if (profile.stored_waveplates >= max) {
    return { current: max, max, remainingSec: 0 };
  }
  const ts = profile.stored_waveplates_recover_ts;
  let remainingSec = 0;
  if (ts > 1_000_000_000_000) {
    remainingSec = Math.max(0, Math.floor((ts - nowMs) / 1000));
  } else if (ts > 1_000_000_000) {
    remainingSec = Math.max(0, ts - Math.floor(nowMs / 1000));
  } else {
    const fetchedMs = Date.parse(profile.fetched_at);
    const elapsed = Number.isNaN(fetchedMs)
      ? 0
      : Math.max(0, Math.floor((nowMs - fetchedMs) / 1000));
    remainingSec =
      ts > 0
        ? Math.max(0, ts - elapsed)
        : Math.max(
            0,
            (max - profile.stored_waveplates) * STORED_WAVEPLATE_REGEN_SEC -
              elapsed
          );
  }
  const current =
    remainingSec <= 0
      ? max
      : Math.max(
          profile.stored_waveplates,
          Math.min(
            max,
            max - Math.ceil(remainingSec / STORED_WAVEPLATE_REGEN_SEC)
          )
        );
  return { current, max, remainingSec };
}

interface RarityTierRow {
  key: string;
  label: string;
  count: number;
  color: string;
}

const CHEST_TIER_META: Record<
  string,
  { label: string; order: number; color: string }
> = {
  "1": { label: "Basic", order: 1, color: "var(--text-muted)" },
  "2": { label: "Standard", order: 2, color: "var(--tone-success)" },
  "3": { label: "Advanced", order: 3, color: "var(--wuwa-purple)" },
  "4": { label: "Premium", order: 4, color: "var(--wuwa-gold)" },
  basic: { label: "Basic", order: 1, color: "var(--text-muted)" },
  standard: { label: "Standard", order: 2, color: "var(--tone-success)" },
  advanced: { label: "Advanced", order: 3, color: "var(--wuwa-purple)" },
  premium: { label: "Premium", order: 4, color: "var(--wuwa-gold)" },
};

function sumCountMap(map?: Record<string, number> | null): number {
  if (!map || typeof map !== "object") return 0;
  let total = 0;
  for (const val of Object.values(map)) {
    if (typeof val === "number" && Number.isFinite(val)) {
      total += Math.max(0, val);
    }
  }
  return total;
}

function buildTierRows(
  ...sources: (Record<string, number> | null | undefined)[]
): RarityTierRow[] {
  const merged = new Map<
    string,
    { label: string; order: number; color: string; count: number }
  >();

  for (const source of sources) {
    if (!source || typeof source !== "object") continue;
    for (const [rawKey, rawVal] of Object.entries(source)) {
      const count =
        typeof rawVal === "number" && Number.isFinite(rawVal)
          ? Math.max(0, rawVal)
          : 0;
      const norm = rawKey.trim().toLowerCase();
      const meta = CHEST_TIER_META[norm];
      const label = meta ? meta.label : rawKey;
      const key = meta ? meta.label.toLowerCase() : norm;
      const prev = merged.get(key);
      if (prev) {
        prev.count += count;
      } else {
        merged.set(key, {
          label,
          order: meta?.order ?? 10,
          color: meta?.color ?? WUWA_ACCENT,
          count,
        });
      }
    }
  }

  return Array.from(merged.entries())
    .sort((a, b) => a[1].order - b[1].order || a[1].label.localeCompare(b[1].label))
    .map(([key, item]) => ({
      key,
      label: item.label,
      count: item.count,
      color: item.color,
    }));
}

interface WuwaBannerMeta {
  label: string;
  shortLabel: string;
  color: string;
}

const WUWA_BANNER_META: Record<number, WuwaBannerMeta> = {
  1: { label: "Featured Resonator", shortLabel: "Featured", color: WUWA_GOLD },
  2: { label: "Featured Weapon", shortLabel: "Weapon", color: WUWA_ACCENT },
  3: { label: "Standard Resonator", shortLabel: "Std Res.", color: WUWA_PURPLE },
  4: { label: "Standard Weapon", shortLabel: "Std Wpn", color: "var(--tone-info)" },
  5: { label: "Novice", shortLabel: "Novice", color: "var(--text-muted)" },
  6: { label: "Choice", shortLabel: "Choice", color: "var(--text-muted)" },
};

function getBannerMeta(poolType: number): WuwaBannerMeta {
  return (
    WUWA_BANNER_META[poolType] ?? {
      label: `Pool ${poolType}`,
      shortLabel: `Pool ${poolType}`,
      color: "var(--text-muted)",
    }
  );
}

type WuwaFiftyFiftyOutcome = "won" | "lost" | "guaranteed";

const WUWA_OUTCOME_META: Record<
  WuwaFiftyFiftyOutcome,
  { label: string; shortLabel: string; letter: string; color: string }
> = {
  won: {
    label: "50/50 Won",
    shortLabel: "Won",
    letter: "W",
    color: "var(--tone-success)",
  },
  lost: {
    label: "50/50 Lost",
    shortLabel: "Lost",
    letter: "L",
    color: "var(--tone-error)",
  },
  guaranteed: {
    label: "Guaranteed",
    shortLabel: "Guar.",
    letter: "G",
    color: "var(--wuwa-accent)",
  },
};

function FiftyFiftyStatusBadge({
  state,
  label,
  title,
  className = "gap-1 text-[10.5px]",
}: {
  state: "guaranteed" | "fifty_fifty";
  label: string;
  title?: string;
  className?: string;
}) {
  const isGuaranteed = state === "guaranteed";
  return (
    <span
      title={title}
      className={cn(
        "inline-flex shrink-0 items-center font-semibold",
        isGuaranteed ? "text-[var(--tone-success)]" : "text-[var(--wuwa-gold)]",
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "h-1.5 w-1.5 shrink-0 rounded-full",
          isGuaranteed ? "bg-[var(--tone-success)]" : "bg-[var(--wuwa-gold)]"
        )}
      />
      <span>{label}</span>
    </span>
  );
}

interface WuwaAnnotatedFiveStar {
  name: string;
  resource_id: number;
  resource_type: string;
  quality: number;
  time: string;
  pity: number;
  poolType: number;
  bannerLabel: string;
  bannerShort: string;
  bannerColor: string;
  outcome: WuwaFiftyFiftyOutcome | null;
}

interface WuwaConveneAnalytics {
  totalPulls: number;
  astriteSpent: number;
  totalFiveStars: number;
  earlyFiveStars: number;
  softPityFiveStars: number;
  bestPull: WuwaAnnotatedFiveStar | null;
  avgPity5: number | null;
  luckDelta: number | null;
  luckPercentile: number | null;
  luckLabel: "Lucky" | "Average" | "Soft Pity" | null;
  luckColor: string;
  fiftyFiftyWins: number;
  fiftyFiftyLosses: number;
  fiftyFiftyRate: number | null;
  currentWinStreak: number;
  bestWinStreak: number;
  featuredResonator: WuwaConveneBanner | null;
  featuredWeapon: WuwaConveneBanner | null;
  anyFeaturedInSoftPity: boolean;
  timelinePulls: WuwaAnnotatedFiveStar[];
  outcomesByPool: Map<number, (WuwaFiftyFiftyOutcome | null)[]>;
}

function getWuwaPityColor(pity: number): string {
  if (pity <= 35) return "var(--tone-success)";
  if (pity >= WUWA_SOFT_PITY) return "var(--tone-warning)";
  return "var(--text-primary)";
}

/** Fast Abramowitz & Stegun standard normal CDF for empirical luck percentile. */
function normalCdf(z: number): number {
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
      t) *
      Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

function formatShortPullDate(timeStr: string): string {
  if (!timeStr) return "";
  const iso = timeStr.includes("T") ? timeStr : timeStr.replace(" ", "T");
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) {
    return timeStr.slice(0, 10);
  }
  return dt.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function computePool1Outcomes(
  fiveStars: WuwaConveneBanner["five_stars"]
): {
  outcomes: (WuwaFiftyFiftyOutcome | null)[];
  currentWinStreak: number;
  bestWinStreak: number;
} {
  // five_stars is newest-first; walk oldest-to-newest to distinguish true 50/50 wins from guarantees
  const outcomes: (WuwaFiftyFiftyOutcome | null)[] = new Array(fiveStars.length).fill(null);
  let guaranteedNext = false;
  let streak = 0;
  let bestWinStreak = 0;

  for (let i = fiveStars.length - 1; i >= 0; i -= 1) {
    const pull = fiveStars[i];
    if (!pull) continue;
    if (isStandardWuwaResonator(pull.name)) {
      outcomes[i] = "lost";
      guaranteedNext = true;
      streak = 0;
    } else if (guaranteedNext) {
      outcomes[i] = "guaranteed";
      guaranteedNext = false;
    } else {
      outcomes[i] = "won";
      guaranteedNext = false;
      streak += 1;
      if (streak > bestWinStreak) bestWinStreak = streak;
    }
  }
  return { outcomes, currentWinStreak: streak, bestWinStreak };
}

function computeWuwaConveneAnalytics(
  convene: WuwaConveneSummary | null
): WuwaConveneAnalytics | null {
  if (!convene || convene.total_pulls <= 0) return null;

  const banners = convene.banners ?? [];
  const featuredResonator = banners.find((b) => b.pool_type === 1) ?? null;
  const featuredWeapon = banners.find((b) => b.pool_type === 2) ?? null;

  const outcomesByPool = new Map<number, (WuwaFiftyFiftyOutcome | null)[]>();
  const timelinePulls: WuwaAnnotatedFiveStar[] = [];

  let pitySum = 0;
  let pityCount = 0;
  let earlyFiveStars = 0;
  let softPityFiveStars = 0;
  let bestPull: WuwaAnnotatedFiveStar | null = null;
  let fiftyFiftyWins = 0;
  let fiftyFiftyLosses = 0;
  let currentWinStreak = 0;
  let bestWinStreak = 0;

  for (const banner of banners) {
    const meta = getBannerMeta(banner.pool_type);
    const fiveStars = banner.five_stars ?? [];
    let poolOutcomes: (WuwaFiftyFiftyOutcome | null)[];

    if (banner.pool_type === 1) {
      const res = computePool1Outcomes(fiveStars);
      poolOutcomes = res.outcomes;
      currentWinStreak = res.currentWinStreak;
      bestWinStreak = res.bestWinStreak;
    } else if (banner.pool_type === 2) {
      poolOutcomes = fiveStars.map((): WuwaFiftyFiftyOutcome => "guaranteed");
    } else {
      poolOutcomes = fiveStars.map(() => null);
    }

    outcomesByPool.set(banner.pool_type, poolOutcomes);

    fiveStars.forEach((pull, idx) => {
      const outcome = poolOutcomes[idx] ?? null;
      const annotated: WuwaAnnotatedFiveStar = {
        ...pull,
        poolType: banner.pool_type,
        bannerLabel: banner.name || meta.label,
        bannerShort: meta.shortLabel,
        bannerColor: meta.color,
        outcome,
      };

      if (pull.pity > 0) {
        pitySum += pull.pity;
        pityCount += 1;
        if (pull.pity <= 35) earlyFiveStars += 1;
        if (pull.pity >= WUWA_SOFT_PITY) softPityFiveStars += 1;
        if (!bestPull || pull.pity < bestPull.pity) {
          bestPull = annotated;
        }
      }

      if (banner.pool_type === 1) {
        if (outcome === "won") fiftyFiftyWins += 1;
        else if (outcome === "lost") fiftyFiftyLosses += 1;
      }

      timelinePulls.push(annotated);
    });
  }

  // Sort combined timeline newest-first by timestamp string (YYYY-MM-DD HH:MM:SS sorts lexicographically)
  timelinePulls.sort((a, b) => {
    const cmp = (b.time || "").localeCompare(a.time || "");
    if (cmp !== 0) return cmp;
    return a.poolType - b.poolType;
  });

  const avgPity5 = pityCount > 0 ? pitySum / pityCount : null;
  const luckDelta = avgPity5 !== null ? WUWA_EXPECTED_AVG_PITY - avgPity5 : null;
  let luckPercentile: number | null = null;
  if (avgPity5 !== null && pityCount >= 2) {
    const se = WUWA_PITY_STD_DEV / Math.sqrt(pityCount);
    const z = (WUWA_EXPECTED_AVG_PITY - avgPity5) / se;
    luckPercentile = Math.max(1, Math.min(99, Math.round(normalCdf(z) * 100)));
  }

  let luckLabel: "Lucky" | "Average" | "Soft Pity" | null = null;
  let luckColor = "var(--text-secondary)";
  if (avgPity5 !== null) {
    if (avgPity5 < 55) {
      luckLabel = "Lucky";
      luckColor = "var(--tone-success)";
    } else if (avgPity5 <= 65) {
      luckLabel = "Average";
      luckColor = "var(--text-secondary)";
    } else {
      luckLabel = "Soft Pity";
      luckColor = "var(--tone-warning)";
    }
  }

  const totalCoinflips = fiftyFiftyWins + fiftyFiftyLosses;
  const fiftyFiftyRate =
    totalCoinflips > 0 ? Math.round((fiftyFiftyWins / totalCoinflips) * 100) : null;

  const anyFeaturedInSoftPity = Boolean(
    (featuredResonator && featuredResonator.pity_5 >= WUWA_SOFT_PITY) ||
      (featuredWeapon && featuredWeapon.pity_5 >= WUWA_SOFT_PITY)
  );

  return {
    totalPulls: convene.total_pulls,
    astriteSpent: convene.total_pulls * 160,
    totalFiveStars: timelinePulls.length,
    earlyFiveStars,
    softPityFiveStars,
    bestPull,
    avgPity5,
    luckDelta,
    luckPercentile,
    luckLabel,
    luckColor,
    fiftyFiftyWins,
    fiftyFiftyLosses,
    fiftyFiftyRate,
    currentWinStreak,
    bestWinStreak,
    featuredResonator,
    featuredWeapon,
    anyFeaturedInSoftPity,
    timelinePulls,
    outcomesByPool,
  };
}

/* ===========================
   1. KURO PASS CONNECT CARD (SETTINGS & INLINE)
=========================== */

export interface WuwaConnectCardProps {
  status?: WuwaStatus | null;
  syncing?: boolean;
  onStatusChange?: (status: WuwaStatus, profile?: WuwaProfile | null) => void;
  onDisconnect?: () => Promise<void>;
  onRefresh?: () => void;
  compact?: boolean;
}

export function WuwaConnectCard({
  status: statusProp,
  syncing = false,
  onStatusChange,
  onDisconnect,
  onRefresh,
  compact = false,
}: WuwaConnectCardProps) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const [localStatus, setLocalStatus] = useState<WuwaStatus | null>(
    statusProp ?? null
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [region, setRegion] = useState("");
  const [authStep, setAuthStep] = useState<"idle" | "signing-in" | "geetest">(
    "idle"
  );
  const [disconnecting, setDisconnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (statusProp !== undefined) {
      setLocalStatus(statusProp);
      return;
    }
    let active = true;
    getWuwaStatus()
      .then((res) => {
        if (active && mountedRef.current) setLocalStatus(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [statusProp]);

  const effectiveStatus = statusProp !== undefined ? statusProp : localStatus;
  const connected = Boolean(effectiveStatus?.connected);
  const busy = authStep !== "idle";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setErrorMsg("Enter a valid Kuro Pass email address.");
      return;
    }
    if (!password) {
      setErrorMsg("Enter your Kuro Pass password.");
      return;
    }

    setErrorMsg(null);
    setAuthStep("signing-in");

    try {
      const selectedRegion = region.trim() ? region.trim() : null;
      let res = await wuwaLogin(trimmedEmail, password, selectedRegion, null);

      if (!mountedRef.current) return;

      if (res.needs_geetest) {
        setAuthStep("geetest");
        const geetest = await openWuwaGeetest();
        if (!mountedRef.current) return;
        setAuthStep("signing-in");
        res = await wuwaLogin(trimmedEmail, password, selectedRegion, geetest);
        if (!mountedRef.current) return;
      }

      if (!res.ok) {
        const msg = res.message || "Kuro Pass sign-in failed.";
        setErrorMsg(msg);
        halcyonToast.error(msg, { category: "Profiles" });
        return;
      }

      setPassword("");
      setErrorMsg(null);

      const nextStatus: WuwaStatus = res.status ?? {
        connected: true,
        uid: res.profile?.uid ?? null,
        name: res.profile?.name ?? null,
        region: res.profile?.region ?? selectedRegion,
        level: res.profile?.level ?? null,
        last_synced: res.profile?.fetched_at ?? new Date().toISOString(),
        has_convene_cache: effectiveStatus?.has_convene_cache ?? false,
      };
      setLocalStatus(nextStatus);
      onStatusChange?.(nextStatus, res.profile ?? null);
      halcyonToast.success(
        nextStatus.name
          ? `Connected to Kuro Pass as ${nextStatus.name}`
          : "Connected to Kuro Pass",
        { category: "Profiles" }
      );
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = formatErrorMessage(err, "Could not sign in to Kuro Pass.");
      if (isCancelledError(msg)) {
        halcyonToast.info("Verification cancelled.", { category: "Profiles" });
      } else {
        setErrorMsg(msg);
        halcyonToast.error(msg, { category: "Profiles" });
      }
    } finally {
      if (mountedRef.current) {
        setAuthStep("idle");
      }
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      if (onDisconnect) {
        await onDisconnect();
      } else {
        await disconnectWuwa();
      }
      if (!mountedRef.current) return;
      const cleared = createDisconnectedWuwaStatus(
        effectiveStatus?.has_convene_cache ?? false
      );
      setLocalStatus(cleared);
      onStatusChange?.(cleared, null);
      halcyonToast.success("Disconnected Kuro Pass account", {
        category: "Profiles",
      });
    } catch (err) {
      if (!mountedRef.current) return;
      halcyonToast.error(
        formatErrorMessage(err, "Could not disconnect Kuro Pass."),
        { category: "Profiles" }
      );
    } finally {
      if (mountedRef.current) setDisconnecting(false);
    }
  };

  const quietMeta = effectiveStatus
    ? [
        effectiveStatus.level != null && effectiveStatus.level > 0
          ? `Union Lv. ${effectiveStatus.level}`
          : "",
        effectiveStatus.region ?? "",
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <section
      className={cn(
        "surface-card relative rounded-2xl border border-white/[0.07] overflow-hidden",
        showDitherTextures && "surface-dot-grid"
      )}
    >
      <ProfileDitherOverlay
        className={cn(
          "right-0 top-0 h-28 w-56 max-w-[65%]",
          connected ? "opacity-25" : "opacity-[0.34]"
        )}
        style={{
          maskImage: CORNER_DITHER_TR_MASK,
          WebkitMaskImage: CORNER_DITHER_TR_MASK,
          backgroundPosition: hashProfileDitherOffset("wuwa-connect"),
        }}
      />
      <AsciiHalftoneAccent
        variant="corner"
        className="absolute right-4 top-3.5 hidden sm:block text-right opacity-80"
      />

      <div className="relative z-10 flex items-center justify-between gap-4 border-b border-white/[0.07] px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="text-[14px] font-medium text-[var(--text-primary)] truncate">
            Wuthering Waves (Kuro Pass)
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Track live Waveplates, Pioneer Podcast, Solaris-3 exploration, and your Rover profile.
          </p>
        </div>

        {connected && (
          <ConnectedStatusIndicator className="relative z-10" />
        )}
      </div>

      {connected && effectiveStatus ? (
        <div className="relative z-10 p-5">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 min-h-[52px] rounded-xl border border-white/[0.05] bg-[var(--bg-canvas)]/45 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: WUWA_ACCENT }}
              />
              <span className="text-[13px] font-medium leading-none text-[var(--text-primary)] truncate">
                {effectiveStatus.name || "Rover"}
              </span>
              {effectiveStatus.uid && (
                <MaskedUid
                  prefix="UID"
                  uid={effectiveStatus.uid}
                  copyLabel="Wuthering Waves UID"
                />
              )}
            </div>

            {quietMeta && (
              <span className="tabular-nums-ui text-[11.5px] leading-none text-[var(--text-muted)] shrink-0">
                {quietMeta}
              </span>
            )}
          </div>

          <AccountCardActionFooter className="pt-3.5">
            <div className="flex flex-wrap items-center gap-2.5">
              {onRefresh && (
                <motion.button
                  type="button"
                  whileTap={enableAnimations ? { scale: 0.97 } : undefined}
                  transition={snappySpring}
                  disabled={syncing}
                  onClick={onRefresh}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  {syncing ? (
                    <PixelLoader variant="verifying" size={13} />
                  ) : (
                    <RefreshCw className="h-3 w-3" />
                  )}
                  <span>{syncing ? "Syncing…" : "Sync now"}</span>
                </motion.button>
              )}
              {effectiveStatus.last_synced && (
                <span className="text-[11px] text-[var(--text-subtle)]">
                  Updated {formatRelativeTimestamp(effectiveStatus.last_synced)}
                </span>
              )}
            </div>

            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.97 } : undefined}
              transition={snappySpring}
              disabled={disconnecting}
              onClick={() => void handleDisconnect()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 text-[12px] text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-hover)] disabled:opacity-45"
            >
              <Unlink className="h-3 w-3" />
              <span>{disconnecting ? "Disconnecting…" : "Disconnect"}</span>
            </motion.button>
          </AccountCardActionFooter>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className={cn("relative z-10 space-y-3.5", compact ? "p-4" : "p-5")}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="wuwa-kuro-email"
                className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]"
              >
                <Mail className="h-3 w-3 text-[var(--text-subtle)]" />
                <span>Kuro Pass Email</span>
              </label>
              <input
                id="wuwa-kuro-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={busy}
                autoComplete="username"
                placeholder="rover@example.com"
                className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none transition-colors focus:border-[var(--border-strong)] disabled:opacity-50"
              />
            </div>

            <div className="space-y-1.5">
              <span className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
                Password
              </span>
              <SecretField
                value={password}
                onChange={setPassword}
                kind="token"
                size="md"
                placeholder="Kuro Pass password"
                ariaLabel="Kuro Pass password"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1.5 w-full sm:w-auto">
              <span className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
                Region <span className="font-normal text-[var(--text-subtle)]">(optional)</span>
              </span>
              <HalcyonSelect
                value={region}
                onChange={setRegion}
                options={WUWA_REGION_OPTIONS}
                searchable={false}
                placeholder="Auto-detect region"
                className="sm:w-[220px]"
              />
            </div>

            <div className="flex items-center gap-2">
              {authStep === "geetest" ? (
                <div
                  style={{
                    borderColor: `color-mix(in srgb, ${WUWA_ACCENT} 42%, transparent)`,
                    backgroundColor: "var(--wuwa-accent-soft)",
                  }}
                  className="inline-flex h-9 items-center gap-2 rounded-lg border px-3.5 text-[12px] font-medium text-[var(--text-primary)]"
                >
                  <ThinkingOrb variant="braille" color={WUWA_ACCENT_HEX} />
                  <span>Complete verification in popup…</span>
                </div>
              ) : (
                <button
                  type="submit"
                  disabled={busy || !email.trim() || !password}
                  className="btn-press btn-tactile inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[12.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                >
                  {authStep === "signing-in" ? (
                    <>
                      <ThinkingOrb variant="braille" color="#131215" />
                      <span>Signing in…</span>
                    </>
                  ) : (
                    <>
                      <LogIn className="h-3.5 w-3.5" />
                      <span>Sign in with Kuro Pass</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)]/80 px-3 py-2 text-[12px] text-[var(--danger-text)]">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center gap-2 border-t border-white/[0.06] pt-3 text-[11.5px] text-[var(--text-muted)]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--tone-success)]" />
            <span>
              Your password is never saved — only your read-only session token stays encrypted locally.
            </span>
          </div>
        </form>
      )}
    </section>
  );
}

/* ===========================
   2. LIVE WAVEPLATES & CRYSTAL SOLVENT CARD
=========================== */

function WaveplatesCard({
  profile,
}: {
  profile: WuwaProfile;
}) {
  const { showDitherTextures } = useVisualPrefs();
  // Visibility-aware 15s regen ticker scoped strictly to mounted WaveplatesCard
  const nowMs = useLiveClockMs(
    15_000,
    true,
    `${profile.fetched_at}:${profile.waveplates}:${profile.stored_waveplates}`
  );

  const primaryLive = computeWuwaWaveplatesLive(profile, nowMs);
  const maxPrimary = primaryLive.max;
  const primary = {
    current: primaryLive.cur,
    remainingSec: primaryLive.recoverySec,
    nextPointSec:
      primaryLive.recoverySec > 0
        ? primaryLive.recoverySec % WAVEPLATE_REGEN_SEC || WAVEPLATE_REGEN_SEC
        : 0,
  };

  const stored = computeStoredWaveplates(profile, nowMs);
  const maxStored = stored.max;

  const primaryPct = Math.min(100, Math.round((primary.current / maxPrimary) * 100));
  const storedPct = Math.min(100, Math.round((stored.current / maxStored) * 100));
  const isFull = primary.current >= maxPrimary;
  const isNearCap = !isFull && primaryPct >= 90;
  const fullAtLabel = formatFullAtClock(primary.remainingSec, nowMs);

  const primaryColor = isFull
    ? "var(--tone-warning)"
    : isNearCap
    ? "var(--tone-warning)"
    : WUWA_ACCENT;

  return (
    <section
      className={cn(
        "surface-card-lifted relative overflow-hidden rounded-2xl border border-white/[0.07]",
        showDitherTextures && "surface-dot-grid"
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: showDitherTextures
            ? `radial-gradient(460px 180px at 8% 0%, color-mix(in srgb, ${WUWA_ACCENT} 12%, transparent), transparent 72%)`
            : `radial-gradient(480px 180px at 8% 0%, color-mix(in srgb, ${WUWA_ACCENT} 10%, transparent), transparent 70%), linear-gradient(180deg, rgba(255, 248, 235, 0.022) 0%, transparent 44%)`,
        }}
      />
      <ProfileDitherOverlay
        className="right-0 top-0 h-28 w-52 max-w-[60%] opacity-[0.28]"
        style={{
          maskImage: CORNER_DITHER_TR_MASK,
          WebkitMaskImage: CORNER_DITHER_TR_MASK,
          backgroundPosition: hashProfileDitherOffset(`wp:${profile.uid || "rover"}`),
        }}
      />

      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]">
        {/* Primary Waveplates */}
        <div className="lg:col-span-7 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg"
                style={{
                  color: WUWA_ACCENT,
                  backgroundColor: "var(--wuwa-accent-soft)",
                }}
              >
                <GameEnergyIcon gameId="WutheringWaves" className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-[13.5px] font-medium text-[var(--text-primary)] leading-tight">
                  Waveplates
                </h3>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Regenerates 1 every 6m
                </div>
              </div>
            </div>

            <span
              className={cn(
                "tabular-nums-ui inline-flex items-center gap-1.5 text-[11.5px] font-medium",
                isFull
                  ? "text-[var(--tone-warning)]"
                  : "text-[var(--text-secondary)]"
              )}
            >
              {isFull ? (
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--tone-warning)]"
                />
              ) : (
                <Clock aria-hidden="true" className="h-3 w-3 shrink-0 opacity-75" />
              )}
              {isFull ? (
                <span>Capped (overflowing)</span>
              ) : (
                <RollingCounter
                  value={`Full in ${formatDurationShort(primary.remainingSec, "Full")}`}
                />
              )}
            </span>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="tabular-nums-ui flex items-baseline gap-1.5">
                <span
                  className="font-display text-[28px] font-semibold leading-none tracking-[-0.03em]"
                  style={{ color: primaryColor }}
                >
                  <DossierMetricValue value={primary.current} />
                </span>
                <span className="text-[13.5px] text-[var(--text-muted)]">
                  / {maxPrimary}
                </span>
              </div>

              <div className="tabular-nums-ui text-[11.5px] text-[var(--text-muted)]">
                {isFull ? (
                  "Spend to avoid overflow"
                ) : fullAtLabel ? (
                  fullAtLabel
                ) : (
                  <RollingCounter
                    value={`+1 in ${formatDurationShort(primary.nextPointSec, "Full")}`}
                  />
                )}
              </div>
            </div>

            <DotMatrixBar
              percent={primaryPct}
              color={primaryColor}
              size="sm"
              mode="liquid"
              ticks={[25, 50, 75]}
              simpleHeightClass="h-2"
              ariaLabel={`Waveplates ${primary.current} of ${maxPrimary}`}
            />
          </div>
        </div>

        {/* Crystal Solvent / Stored Waveplates */}
        <div className="lg:col-span-5 p-4 sm:p-5 flex flex-col justify-between gap-3 bg-[var(--bg-recessed)]/45">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                Crystal Solvent
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Reserve overflow · 1 per 12m
              </div>
            </div>
            <span className="tabular-nums-ui text-[11.5px] font-medium text-[var(--text-muted)]">
              <DossierMetricValue value={`${storedPct}%`} />
            </span>
          </div>

          <div className="space-y-2">
            <div className="tabular-nums-ui flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1.5">
                <span className="font-display text-[22px] font-semibold leading-none text-[var(--text-primary)]">
                  <DossierMetricValue value={stored.current} />
                </span>
                <span className="text-[12px] text-[var(--text-muted)]">
                  / {maxStored}
                </span>
              </div>
              <span className="text-[11px] text-[var(--text-subtle)]">
                {stored.current >= maxStored ? (
                  "Reserve full"
                ) : isFull && stored.remainingSec > 0 ? (
                  <RollingCounter
                    value={`Full in ${formatDurationShort(stored.remainingSec, "Full")}`}
                  />
                ) : (
                  "Accumulates when capped"
                )}
              </span>
            </div>

            <DotMatrixBar
              percent={storedPct}
              color={WUWA_PURPLE}
              size="sm"
              mode="liquid"
              simpleHeightClass="h-1.5"
              ariaLabel={`Crystal Solvent reserve ${stored.current} of ${maxStored}`}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

/* ===========================
   3. DAILY & WEEKLY TELEMETRY STRIP
=========================== */

function TelemetryStrip({ profile }: { profile: WuwaProfile }) {
  const maxAct =
    profile.max_activity_points > 0 ? profile.max_activity_points : 100;
  const actPct = Math.min(100, Math.round((profile.activity_points / maxAct) * 100));
  const dailyDone = profile.activity_points >= maxAct;

  const weeklyLeft = Math.max(0, profile.weekly_challenge_left);
  const weeklyClaimed = Math.max(0, WEEKLY_CHALLENGE_MAX - weeklyLeft);
  const weeklyDone = weeklyLeft === 0;

  const bp = profile.battle_pass;
  const bpWeekLimit = bp && bp.week_exp_limit > 0 ? bp.week_exp_limit : 10000;
  const bpWeekPct = bp
    ? Math.min(100, Math.round((bp.week_exp / bpWeekLimit) * 100))
    : 0;
  const bpWeekDone = bp ? bp.week_exp >= bpWeekLimit : false;

  return (
    <section
      aria-label="Daily and weekly activity telemetry"
      className="surface-card relative overflow-hidden rounded-2xl border border-white/[0.07]"
    >
      <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-white/[0.06]">
        {/* Daily Activity */}
        <div className="p-4 sm:px-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
              <CheckCircle2
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: dailyDone ? "var(--tone-success)" : WUWA_ACCENT }}
              />
              <span>Daily Activity</span>
            </span>
            <span
              className={cn(
                "tabular-nums-ui inline-flex items-center gap-1.5 text-[11px] font-medium",
                dailyDone
                  ? "text-[var(--tone-success)]"
                  : "text-[var(--text-muted)]"
              )}
            >
              {dailyDone && (
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--tone-success)]"
                />
              )}
              <span>
                {dailyDone ? "Complete" : `${Math.max(0, maxAct - profile.activity_points)} left`}
              </span>
            </span>
          </div>

          <div className="space-y-2">
            <div className="tabular-nums-ui flex items-baseline gap-1.5">
              <span
                className="font-display text-[22px] font-semibold leading-none tracking-[-0.02em]"
                style={{ color: dailyDone ? "var(--tone-success)" : "var(--text-primary)" }}
              >
                <DossierMetricValue value={profile.activity_points} />
              </span>
              <span className="text-[12px] text-[var(--text-muted)]">/ {maxAct}</span>
            </div>

            <DotMatrixBar
              percent={actPct}
              color={dailyDone ? "var(--tone-success)" : WUWA_ACCENT}
              size="xs"
              ariaLabel={`Daily Activity ${profile.activity_points} of ${maxAct}`}
            />
          </div>
        </div>

        {/* Weekly Boss Challenges */}
        <div className="p-4 sm:px-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
              <Swords
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: weeklyDone ? "var(--tone-success)" : WUWA_GOLD }}
              />
              <span>Weekly Challenges</span>
            </span>
            <span
              className={cn(
                "tabular-nums-ui inline-flex items-center gap-1.5 text-[11px] font-medium",
                weeklyDone
                  ? "text-[var(--tone-success)]"
                  : "text-[var(--text-muted)]"
              )}
            >
              {weeklyDone && (
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--tone-success)]"
                />
              )}
              <span>{weeklyDone ? "All claimed" : `${weeklyLeft} remaining`}</span>
            </span>
          </div>

          <div className="space-y-2.5">
            <div className="tabular-nums-ui flex items-baseline gap-1.5">
              <span
                className="font-display text-[22px] font-semibold leading-none tracking-[-0.02em]"
                style={{ color: weeklyDone ? "var(--tone-success)" : "var(--text-primary)" }}
              >
                <DossierMetricValue value={weeklyLeft} />
              </span>
              <span className="text-[12px] text-[var(--text-muted)]">
                / {WEEKLY_CHALLENGE_MAX} left
              </span>
            </div>

            <div className="flex items-center gap-1.5" aria-hidden="true">
              {Array.from({ length: WEEKLY_CHALLENGE_MAX }).map((_, idx) => {
                const claimed = idx < weeklyClaimed;
                return (
                  <span
                    key={idx}
                    className="h-1.5 flex-1 rounded-full transition-colors"
                    style={{
                      backgroundColor: claimed
                        ? "var(--tone-success)"
                        : "var(--bg-elevated)",
                    }}
                  />
                );
              })}
            </div>
          </div>
        </div>

        {/* Pioneer Podcast (Battle Pass) */}
        <div className="p-4 sm:px-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
              <Trophy className="h-3.5 w-3.5 shrink-0" style={{ color: WUWA_GOLD }} />
              <span>Pioneer Podcast</span>
            </span>
            {bp ? (
              <span
                className={cn(
                  "tabular-nums-ui inline-flex items-center gap-1.5 text-[11px] font-medium",
                  bp.is_open
                    ? "text-[var(--wuwa-accent)]"
                    : "text-[var(--text-muted)]"
                )}
              >
                {bp.is_open && (
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--wuwa-accent)]"
                  />
                )}
                <span>{bp.is_open ? "Active" : "Ended"}</span>
              </span>
            ) : (
              <span className="text-[11px] text-[var(--text-subtle)]">
                Unavailable
              </span>
            )}
          </div>

          {bp ? (
            <div className="space-y-2">
              <div className="tabular-nums-ui flex items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-1.5">
                  <span className="font-display text-[22px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                    <DossierMetricValue value={`Lv. ${bp.level}`} />
                  </span>
                  {bp.exp_limit > 0 && (
                    <span className="text-[11px] text-[var(--text-subtle)]">
                      ({bp.exp}/{bp.exp_limit} XP)
                    </span>
                  )}
                </div>
                <span
                  className={cn(
                    "text-[11px]",
                    bpWeekDone
                      ? "font-medium text-[var(--tone-success)]"
                      : "text-[var(--text-muted)]"
                  )}
                >
                  {bp.week_exp.toLocaleString()} / {bpWeekLimit.toLocaleString()} wk
                </span>
              </div>

              <DotMatrixBar
                percent={bpWeekPct}
                color={bpWeekDone ? "var(--tone-success)" : WUWA_GOLD}
                size="xs"
                ariaLabel="Pioneer Podcast weekly XP"
              />
            </div>
          ) : (
            <div className="text-[12px] text-[var(--text-muted)]">
              No active Battle Pass telemetry reported.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/* ===========================
   4. SOLARIS-3 EXPLORATION & COLLECTION DOSSIER
=========================== */

function RarityBreakdownColumn({
  title,
  icon,
  rows,
  total,
  emptyText,
}: {
  title: string;
  icon?: ReactNode;
  rows: readonly RarityTierRow[];
  total: number;
  emptyText: string;
}) {
  return (
    <div className="lg:col-span-4 p-4 sm:p-5 space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-muted)]">
          {icon}
          <span>{title}</span>
        </span>
        <span className="font-display tabular-nums-ui text-[14px] font-semibold text-[var(--text-primary)]">
          <DossierMetricValue value={total} />
        </span>
      </div>

      {rows.length > 0 ? (
        <div className="space-y-2">
          {rows.map((row) => {
            const share =
              total > 0 ? Math.round((row.count / total) * 100) : 0;
            return (
              <div key={row.key} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: row.color }}
                    />
                    <span className="text-[var(--text-secondary)] truncate">
                      {row.label}
                    </span>
                  </span>
                  <span className="tabular-nums-ui font-medium text-[var(--text-primary)] shrink-0">
                    {row.count.toLocaleString()}
                  </span>
                </div>
                <DotMatrixBar
                  percent={Math.max(row.count > 0 ? 3 : 0, share)}
                  color={row.color}
                  size="xs"
                  simpleHeightClass="h-1"
                  ariaLabel={`${row.label} ${row.count}`}
                />
              </div>
            );
          })}
        </div>
      ) : (
        <p className="m-0 text-[12px] text-[var(--text-muted)]">{emptyText}</p>
      )}
    </div>
  );
}

function ExplorationDossier({ profile }: { profile: WuwaProfile }) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const chestRows = useMemo(
    () => buildTierRows(profile.chests, profile.basic_chests),
    [profile.chests, profile.basic_chests]
  );
  const totalChests = useMemo(
    () => chestRows.reduce((acc, r) => acc + r.count, 0),
    [chestRows]
  );

  const tidalRows = useMemo(
    () => buildTierRows(profile.tidal_heritages),
    [profile.tidal_heritages]
  );
  const totalTidal = useMemo(
    () => tidalRows.reduce((acc, r) => acc + r.count, 0),
    [tidalRows]
  );

  const joinDate = formatJoinDate(profile.create_time);

  return (
    <section
      className={cn(
        "surface-card relative overflow-hidden rounded-2xl border border-white/[0.07]",
        showDitherTextures && "surface-dot-grid"
      )}
    >
      <ProfileDitherOverlay
        className="right-0 bottom-0 h-28 w-52 max-w-[60%] opacity-[0.24]"
        style={{
          maskImage: CORNER_DITHER_BR_MASK,
          WebkitMaskImage: CORNER_DITHER_BR_MASK,
          backgroundPosition: hashProfileDitherOffset(`exp:${profile.uid || "sol3"}`),
        }}
      />

      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 sm:px-5 py-3">
        <div className="flex items-center gap-2.5">
          <Compass className="h-3.5 w-3.5 shrink-0" style={{ color: WUWA_ACCENT }} />
          <h3 className="text-[13px] font-medium text-[var(--text-primary)]">
            Solaris-3 Exploration &amp; Collection
          </h3>
          <AsciiHalftoneAccent
            variant="rail"
            className="hidden sm:block opacity-75"
          />
        </div>
        {joinDate && (
          <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
            Awakened {joinDate} · {profile.active_days.toLocaleString()} active days
          </span>
        )}
      </div>

      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]">
        {/* Account & Collection Totals — open hairline 2x2 readout (zero nested boxed cards) */}
        <div className="lg:col-span-4 p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="text-[11.5px] font-medium text-[var(--text-muted)]">
            Collection
          </div>
          <div className="grid grid-cols-2 divide-x divide-white/[0.06] border-t border-white/[0.06]">
            <div className="pr-3 py-3 border-b border-white/[0.06]">
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <Users className="h-3 w-3 shrink-0" style={{ color: WUWA_ACCENT }} />
                <span>Resonators</span>
              </div>
              <div className="font-display tabular-nums-ui mt-1.5 text-[21px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                <DossierMetricValue value={profile.character_count} />
              </div>
            </div>

            <div className="pl-3.5 py-3 border-b border-white/[0.06]">
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <Sparkles className="h-3 w-3 shrink-0" style={{ color: WUWA_GOLD }} />
                <span>Sonance Caskets</span>
              </div>
              <div className="font-display tabular-nums-ui mt-1.5 text-[21px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                <DossierMetricValue value={profile.sonance_casket_count} />
              </div>
            </div>

            <div className="pr-3 pt-3">
              <div className="text-[11px] text-[var(--text-muted)]">
                Active Days
              </div>
              <div className="font-display tabular-nums-ui mt-1.5 text-[19px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                <DossierMetricValue value={profile.active_days} />
              </div>
            </div>

            <div className="pl-3.5 pt-3">
              <div className="text-[11px] text-[var(--text-muted)]">
                SOL3 Phase
              </div>
              <div className="font-display tabular-nums-ui mt-1.5 text-[19px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
                {profile.world_level > 0 ? (
                  <NumberFlow
                    value={profile.world_level}
                    prefix="Phase "
                    animated={enableAnimations}
                    spinTiming={FAST_NUMBER_SPIN_TIMING}
                  />
                ) : (
                  "—"
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Supply Chests by Rarity */}
        <RarityBreakdownColumn
          title="Supply Chests"
          icon={<Package className="h-3 w-3 shrink-0" />}
          rows={chestRows}
          total={totalChests}
          emptyText="No supply chest breakdown reported yet."
        />

        {/* Tidal Heritages */}
        <RarityBreakdownColumn
          title="Tidal Heritages"
          rows={tidalRows}
          total={totalTidal}
          emptyText="No Tidal Heritage records reported yet."
        />
      </div>
    </section>
  );
}

/* ===========================
   5. CONVENE COMMAND CENTER & PITY TRACKER
=========================== */

function ForecastBannerCell({
  label,
  banner,
  accentColor,
  cellPad,
  onSelectPool,
}: {
  label: string;
  banner: WuwaConveneBanner | null;
  accentColor: string;
  cellPad: string;
  onSelectPool?: (poolType: number) => void;
}) {
  const ff = banner ? getWuwaFiftyFiftyStatus(banner) : null;
  const hardPity = banner && banner.hard_pity > 0 ? banner.hard_pity : 80;
  const pct = banner ? Math.min(100, Math.round((banner.pity_5 / hardPity) * 100)) : 0;
  const softPct = Math.min(98, Math.max(2, (WUWA_SOFT_PITY / hardPity) * 100));
  const inSoft = Boolean(banner && banner.pity_5 >= WUWA_SOFT_PITY);

  return (
    <button
      type="button"
      disabled={!onSelectPool || !banner}
      onClick={() => banner && onSelectPool?.(banner.pool_type)}
      className={cn(
        cellPad,
        "min-w-0 flex flex-col justify-between gap-1.5 text-left transition-colors",
        onSelectPool && banner
          ? "cursor-pointer hover:bg-white/[0.03]"
          : "cursor-default"
      )}
    >
      <div className="flex items-center justify-between gap-1.5 text-[11px] text-[var(--text-muted)]">
        <span className="truncate">{label}</span>
        {ff && <FiftyFiftyStatusBadge state={ff.state} label={ff.label} />}
      </div>
      <div className="space-y-1.5">
        <div className="flex items-baseline gap-1">
          <span
            className={cn(
              "font-display tabular-nums-ui text-[19px] font-semibold leading-none tracking-[-0.025em]",
              inSoft
                ? "text-[var(--tone-warning)]"
                : "text-[var(--text-primary)]"
            )}
          >
            {banner ? banner.pity_5 : "—"}
          </span>
          {banner && (
            <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
              / {hardPity} pity
            </span>
          )}
        </div>
        {banner && (
          <DotMatrixBar
            percent={pct}
            color={inSoft ? "var(--tone-warning)" : accentColor}
            size="xs"
            ticks={[softPct]}
            simpleHeightClass="h-1"
            ariaLabel={`${label} pity ${banner.pity_5} of ${hardPity}`}
          />
        )}
      </div>
      <div
        className={cn(
          "tabular-nums-ui text-[10.5px] truncate",
          inSoft
            ? "font-medium text-[var(--tone-warning)]"
            : "text-[var(--text-subtle)]"
        )}
      >
        {banner
          ? inSoft
            ? `In Soft Pity (${Math.max(0, hardPity - banner.pity_5)} to Hard)`
            : `${Math.max(0, WUWA_SOFT_PITY - banner.pity_5)} to Soft (${WUWA_SOFT_PITY}+)`
          : "No pulls synced"}
      </div>
    </button>
  );
}

function ConveneForecastHeroStrip({
  analytics,
  onSelectPool,
  compact = false,
}: {
  analytics: WuwaConveneAnalytics;
  onSelectPool?: (poolType: number) => void;
  compact?: boolean;
}) {
  const { showDitherTextures } = useVisualPrefs();

  const luckSubline = useMemo(() => {
    const bits: string[] = [];
    if (analytics.luckPercentile !== null) {
      const topPct = Math.max(1, 100 - analytics.luckPercentile + 1);
      bits.push(
        analytics.luckPercentile >= 50
          ? `Top ${topPct}% luck`
          : `${analytics.luckPercentile}th pct luck`
      );
    } else if (analytics.luckDelta !== null) {
      bits.push(
        analytics.luckDelta >= 0
          ? `${analytics.luckDelta.toFixed(1)} under avg`
          : `${Math.abs(analytics.luckDelta).toFixed(1)} over avg`
      );
    }
    if (analytics.earlyFiveStars > 0) {
      bits.push(`${analytics.earlyFiveStars} early ≤35`);
    } else if (analytics.totalFiveStars > 0) {
      bits.push(`${analytics.totalFiveStars} five-star${analytics.totalFiveStars === 1 ? "" : "s"}`);
    }
    return bits.length > 0 ? bits.join(" · ") : "No 5★ pulls yet";
  }, [analytics]);

  const fiftyFiftySubline = useMemo(() => {
    if (analytics.fiftyFiftyWins + analytics.fiftyFiftyLosses === 0) {
      return "Featured Resonator coinflips";
    }
    const parts: string[] = [];
    if (analytics.currentWinStreak > 0) {
      parts.push(`Streak ${analytics.currentWinStreak}W`);
    }
    if (analytics.bestWinStreak > 0 && analytics.bestWinStreak !== analytics.currentWinStreak) {
      parts.push(`Best ${analytics.bestWinStreak}W`);
    }
    if (parts.length === 0) {
      return "Featured Resonator coinflips";
    }
    return parts.join(" · ");
  }, [analytics]);

  const cellPad = compact ? "px-4 py-3" : "px-4 sm:px-5 py-3.5";

  return (
    <section
      aria-label="Convene forecast and luck telemetry"
      className={cn(
        "surface-card-lifted relative overflow-hidden rounded-2xl border border-white/[0.07]",
        showDitherTextures && "surface-dot-grid"
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(420px 160px at 8% 0%, color-mix(in srgb, ${WUWA_GOLD} 8%, transparent), transparent 72%)`,
        }}
      />
      <ProfileDitherOverlay
        className="right-0 top-0 h-24 w-48 max-w-[55%] opacity-[0.22]"
        style={{
          maskImage: CORNER_DITHER_TR_MASK,
          WebkitMaskImage: CORNER_DITHER_TR_MASK,
          backgroundPosition: hashProfileDitherOffset(`forecast:${analytics.totalPulls}`),
        }}
      />

      <div className="relative z-10 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 divide-y md:divide-y-0 divide-x divide-white/[0.06]">
        {/* 1. Average 5★ Pity & Luck Rating */}
        <div className={cn(cellPad, "min-w-0 flex flex-col justify-between gap-1.5")}>
          <div className="flex items-center justify-between gap-1.5 text-[11px] text-[var(--text-muted)]">
            <span className="truncate">Luck &amp; avg 5★</span>
            {analytics.luckLabel && (
              <span
                className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-semibold"
                style={{ color: analytics.luckColor }}
              >
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: analytics.luckColor }}
                />
                <span>{analytics.luckLabel}</span>
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
            <span
              className="font-display tabular-nums-ui text-[19px] font-semibold leading-none tracking-[-0.025em]"
              style={{ color: analytics.luckColor }}
            >
              {analytics.avgPity5 !== null
                ? analytics.avgPity5.toFixed(1)
                : "—"}
            </span>
            {analytics.avgPity5 !== null && (
              <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                avg pity
              </span>
            )}
          </div>
          <div className="tabular-nums-ui text-[10.5px] text-[var(--text-subtle)] truncate" title={luckSubline}>
            {luckSubline}
          </div>
        </div>

        {/* 2. 50/50 Win Rate & Streak */}
        <div className={cn(cellPad, "min-w-0 flex flex-col justify-between gap-1.5")}>
          <div className="text-[11px] text-[var(--text-muted)] truncate">
            50/50 win rate
          </div>
          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
            <span
              className="font-display tabular-nums-ui text-[19px] font-semibold leading-none tracking-[-0.025em]"
              style={{
                color:
                  analytics.fiftyFiftyRate === null
                    ? "var(--text-secondary)"
                    : analytics.fiftyFiftyRate >= 60
                    ? "var(--tone-success)"
                    : analytics.fiftyFiftyRate >= 45
                    ? "var(--text-primary)"
                    : "var(--tone-warning)",
              }}
            >
              {analytics.fiftyFiftyRate !== null
                ? `${analytics.fiftyFiftyRate}%`
                : "—"}
            </span>
            {analytics.fiftyFiftyWins + analytics.fiftyFiftyLosses > 0 && (
              <span className="tabular-nums-ui text-[11px] font-medium text-[var(--text-secondary)]">
                {analytics.fiftyFiftyWins}W / {analytics.fiftyFiftyLosses}L
              </span>
            )}
          </div>
          <div className="tabular-nums-ui text-[10.5px] text-[var(--text-subtle)] truncate">
            {fiftyFiftySubline}
          </div>
        </div>

        {/* 3. Featured Resonator Status */}
        <ForecastBannerCell
          label="Featured Resonator"
          banner={analytics.featuredResonator}
          accentColor={WUWA_GOLD}
          cellPad={cellPad}
          onSelectPool={onSelectPool}
        />

        {/* 4. Featured Weapon Status */}
        <ForecastBannerCell
          label="Featured Weapon"
          banner={analytics.featuredWeapon}
          accentColor={WUWA_ACCENT}
          cellPad={cellPad}
          onSelectPool={onSelectPool}
        />

        {/* 5. Total Astrite Equivalent Spent & Best Pull */}
        <div
          className={cn(
            cellPad,
            "col-span-2 md:col-span-1 min-w-0 flex flex-col justify-between gap-1.5 border-t border-white/[0.06] md:border-t-0"
          )}
        >
          <div className="text-[11px] text-[var(--text-muted)] truncate">
            Astrite equivalent
          </div>
          <div className="font-display tabular-nums-ui text-[19px] font-semibold leading-none tracking-[-0.025em] text-[var(--wuwa-gold)]">
            <DossierMetricValue value={analytics.astriteSpent} />
          </div>
          <div className="tabular-nums-ui text-[10.5px] text-[var(--text-subtle)] truncate">
            {analytics.bestPull
              ? `Best: ${analytics.bestPull.name} @ ${analytics.bestPull.pity}`
              : `${analytics.totalPulls.toLocaleString()} pull${analytics.totalPulls === 1 ? "" : "s"} × 160`}
          </div>
        </div>
      </div>
    </section>
  );
}

function FiveStarLuckTimeline({
  pulls,
  title = "5★ pull luck timeline",
  showBannerTag = false,
  onSelectPool,
  embedded = false,
}: {
  pulls: WuwaAnnotatedFiveStar[];
  title?: string;
  showBannerTag?: boolean;
  onSelectPool?: (poolType: number) => void;
  embedded?: boolean;
}) {
  if (pulls.length === 0) return null;

  const softMarkerPct = (WUWA_SOFT_PITY / 80) * 100;

  const content = (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
            {title}
          </span>
          <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
            {pulls.length} recorded
          </span>
          {!embedded && (
            <AsciiHalftoneAccent
              variant="rail"
              className="hidden md:block opacity-75"
            />
          )}
        </div>

        <div className="tabular-nums-ui flex flex-wrap items-center gap-3 text-[10.5px] text-[var(--text-subtle)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-success)]" />
            <span>Early ≤35</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--text-primary)]/80" />
            <span>Normal</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-warning)]" />
            <span>Soft 65+</span>
          </span>
        </div>
      </div>

      {/* Unified Hairline-Divided Horizontal 5★ Pull Rail (Zero Nested Boxed Cards) */}
      <div className="overflow-hidden rounded-xl border border-white/[0.06] bg-[var(--bg-recessed)]/45">
        <div className="flex items-stretch divide-x divide-white/[0.06] overflow-x-auto no-scrollbar">
          {pulls.slice(0, 24).map((pull, idx) => {
            const pityColor = getWuwaPityColor(pull.pity);
            const isEarly = pull.pity > 0 && pull.pity <= 35;
            const barPct = Math.min(100, Math.max(6, Math.round((pull.pity / 80) * 100)));
            const outcomeMeta = pull.outcome ? WUWA_OUTCOME_META[pull.outcome] : null;
            const outcomeLabel = outcomeMeta?.label ?? null;
            const outcomeShort = outcomeMeta?.shortLabel ?? (isEarly ? "Early" : null);
            const outcomeColor = outcomeMeta?.color ?? "var(--tone-success)";
            const shortDate = formatShortPullDate(pull.time);
            const InteractiveTag = onSelectPool ? "button" : "div";

            return (
              <InteractiveTag
                key={`${pull.poolType}-${pull.resource_id}-${pull.time}-${idx}`}
                {...(onSelectPool
                  ? {
                      type: "button" as const,
                      onClick: () => onSelectPool(pull.poolType),
                    }
                  : {})}
                title={`${pull.name} · ${pull.pity} pity · ${pull.bannerLabel}${
                  outcomeLabel ? ` · ${outcomeLabel}` : ""
                }${pull.time ? ` (${pull.time})` : ""}`}
                className={cn(
                  "flex w-[144px] shrink-0 flex-col justify-between gap-2 px-3 py-2.5 text-left transition-colors",
                  onSelectPool && "cursor-pointer hover:bg-white/[0.035]"
                )}
              >
                {/* Top Row: Pity Number + Clean Accent Dot & Status */}
                <div className="flex items-baseline justify-between gap-1.5">
                  <span
                    className="font-display tabular-nums-ui text-[18px] font-semibold leading-none tracking-[-0.025em]"
                    style={{ color: pityColor }}
                  >
                    {pull.pity}
                  </span>

                  {outcomeShort ? (
                    <span
                      className="inline-flex items-center gap-1 text-[10px] font-semibold leading-none truncate"
                      style={{ color: outcomeColor }}
                    >
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: outcomeColor }}
                      />
                      <span>{outcomeShort}</span>
                    </span>
                  ) : showBannerTag ? (
                    <span
                      className="text-[10px] font-medium leading-none truncate"
                      style={{ color: pull.bannerColor }}
                    >
                      {pull.bannerShort}
                    </span>
                  ) : null}
                </div>

                {/* Proportional Pity Gauge with Soft-Pity Reference Notch */}
                <div className="relative h-[3px] w-full overflow-hidden rounded-full bg-white/[0.07]">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${barPct}%`,
                      backgroundColor: pityColor,
                    }}
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 bottom-0 w-px bg-white/[0.24]"
                    style={{ left: `${softMarkerPct}%` }}
                  />
                </div>

                {/* Name + Date / Pool Subline */}
                <div className="min-w-0">
                  <div className="text-[11.5px] font-medium leading-tight text-[var(--text-primary)] truncate">
                    {pull.name}
                  </div>
                  <div className="tabular-nums-ui mt-0.5 flex items-center justify-between gap-1 text-[10px] text-[var(--text-subtle)]">
                    <span className="truncate">
                      {showBannerTag ? pull.bannerShort : shortDate || "5★"}
                    </span>
                    {showBannerTag && shortDate && (
                      <span className="shrink-0">{shortDate}</span>
                    )}
                  </div>
                </div>
              </InteractiveTag>
            );
          })}
        </div>
      </div>
    </div>
  );

  if (embedded) return content;

  return (
    <section className="surface-card rounded-2xl border border-white/[0.07] px-4 sm:px-5 py-4">
      {content}
    </section>
  );
}

function ConveneBannerCard({
  banner,
  outcomes,
  isSelected,
  onSelect,
}: {
  banner: WuwaConveneBanner;
  outcomes?: (WuwaFiftyFiftyOutcome | null)[];
  isSelected: boolean;
  onSelect: () => void;
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const hardPity = banner.hard_pity > 0 ? banner.hard_pity : 80;
  const pct = Math.min(100, Math.round((banner.pity_5 / hardPity) * 100));
  const softPct = Math.min(98, Math.max(2, (WUWA_SOFT_PITY / hardPity) * 100));
  const inSoftPity = banner.pity_5 >= WUWA_SOFT_PITY;
  const pullsToSoft = Math.max(0, WUWA_SOFT_PITY - banner.pity_5);
  const pullsToHard = Math.max(0, hardPity - banner.pity_5);
  const badge = getBannerMeta(banner.pool_type);
  const accent = inSoftPity ? "var(--tone-warning)" : badge.color;
  const fiftyFifty = getWuwaFiftyFiftyStatus(banner);
  const fiveStars = banner.five_stars ?? [];
  const isSparse = fiveStars.length === 0;

  return (
    <button
      type="button"
      aria-pressed={isSelected}
      onClick={onSelect}
      style={getInteractiveCardStyle(accent, isSelected)}
      className={cn(
        "surface-card btn-press relative flex flex-col justify-between overflow-hidden rounded-2xl border border-white/[0.07] text-left",
        showDitherTextures && "surface-dot-grid"
      )}
    >
      {/* Hollow z-20 glowing focus ring when selected (zero edge-clinging top bars) */}
      {isSelected && (
        <motion.span
          layoutId="wuwa-convene-focus-ring"
          aria-hidden="true"
          transition={enableAnimations ? pillSpring : instantTransition}
          className="pointer-events-none absolute inset-0 z-20 rounded-2xl"
          style={{
            boxShadow: `inset 0 0 0 1.5px ${accent}, 0 0 18px -6px color-mix(in srgb, ${accent} 45%, transparent)`,
          }}
        />
      )}

      {isSparse && (
        <ProfileDitherOverlay
          className="right-0 bottom-0 h-24 w-44 max-w-[75%] opacity-25"
          style={{
            maskImage: CORNER_DITHER_BR_MASK,
            WebkitMaskImage: CORNER_DITHER_BR_MASK,
            backgroundPosition: hashProfileDitherOffset(`pool:${banner.pool_type}`),
          }}
        />
      )}

      <div className="relative z-10 p-4 sm:px-5 space-y-3 w-full">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
              {banner.name || badge.label}
            </h3>
            <div className="tabular-nums-ui mt-0.5 text-[11px] text-[var(--text-muted)]">
              {banner.total_pulls.toLocaleString()} pull
              {banner.total_pulls === 1 ? "" : "s"}
              {banner.avg_pity_5 != null && (
                <span> · Avg 5★ {banner.avg_pity_5.toFixed(1)}</span>
              )}
            </div>
          </div>

          <div className="shrink-0 flex flex-col items-end gap-0.5 text-right">
            {fiftyFifty ? (
              <FiftyFiftyStatusBadge
                state={fiftyFifty.state}
                label={fiftyFifty.label}
                title={fiftyFifty.detail}
                className="gap-1.5 text-[11px] tracking-tight"
              />
            ) : (
              <span
                className="text-[11px] font-medium"
                style={{ color: badge.color }}
              >
                {badge.label.split(" ")[0]}
              </span>
            )}
            {inSoftPity && (
              <span className="tabular-nums-ui text-[10px] font-semibold text-[var(--tone-warning)]">
                Soft Pity ({WUWA_SOFT_PITY}+)
              </span>
            )}
          </div>
        </div>

        {/* 5-star & 4-star pity counters */}
        <div className="space-y-2">
          <div className="tabular-nums-ui flex items-baseline justify-between gap-2">
            <div>
              <span
                className={cn(
                  "font-display text-[26px] font-semibold leading-none tracking-[-0.025em]",
                  inSoftPity
                    ? "text-[var(--tone-warning)]"
                    : "text-[var(--text-primary)]"
                )}
              >
                <DossierMetricValue value={banner.pity_5} />
              </span>
              <span className="ml-1 text-[11.5px] text-[var(--text-subtle)]">
                / {hardPity} 5★
              </span>
            </div>

            <span className="tabular-nums-ui text-[11px] font-medium text-[var(--text-muted)]">
              4★{" "}
              <span className="text-[var(--text-secondary)]">
                {banner.pity_4}/10
              </span>
            </span>
          </div>

          <div title={`Soft pity begins at ${WUWA_SOFT_PITY}+ · Hard pity at ${hardPity}`}>
            <DotMatrixBar
              percent={pct}
              color={accent}
              size="xs"
              ticks={[softPct]}
              ariaLabel={`${banner.name || badge.label} pity ${banner.pity_5} of ${hardPity}`}
            />
          </div>

          {/* Crystal-clear Soft Pity (65+) / Hard Pity (80) proximity */}
          <div className="tabular-nums-ui flex items-center justify-between gap-2 text-[10.5px]">
            <span
              className={cn(
                inSoftPity
                  ? "font-semibold text-[var(--tone-warning)]"
                  : "text-[var(--text-muted)]"
              )}
            >
              {inSoftPity
                ? `In Soft Pity (${WUWA_SOFT_PITY}+)`
                : `${pullsToSoft} to Soft (${WUWA_SOFT_PITY}+)`}
            </span>
            <span className="text-[var(--text-subtle)]">
              {pullsToHard === 0
                ? `At Hard (${hardPity})`
                : `${pullsToHard} to Hard (${hardPity})`}
            </span>
          </div>
        </div>
      </div>

      {/* Hairline-separated compact recent 5★ preview (zero nested boxed cards) */}
      <div className="relative z-10 w-full border-t border-white/[0.06] bg-[var(--bg-recessed)]/40 px-4 sm:px-5 py-2.5">
        {fiveStars.length > 0 ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {fiveStars.slice(0, 4).map((pull, idx) => {
              const pityColor = getWuwaPityColor(pull.pity);
              const outcome = outcomes?.[idx] ?? null;
              const outcomeMeta = outcome ? WUWA_OUTCOME_META[outcome] : null;
              const outcomeTitle = outcomeMeta ? ` · ${outcomeMeta.label}` : "";
              return (
                <span
                  key={`${pull.resource_id}-${pull.time}-${idx}`}
                  title={`${pull.name} at ${pull.pity} pity${outcomeTitle} (${pull.time})`}
                  className="inline-flex max-w-[140px] items-center gap-1.5 text-[11px]"
                >
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: pityColor }}
                  />
                  <span className="truncate text-[var(--text-secondary)]">
                    {pull.name}
                  </span>
                  <span
                    className="tabular-nums-ui shrink-0 font-semibold"
                    style={{ color: pityColor }}
                  >
                    {pull.pity}
                  </span>
                  {banner.pool_type === 1 && outcomeMeta && (
                    <span
                      className="text-[9.5px] font-semibold leading-none shrink-0"
                      style={{ color: outcomeMeta.color }}
                    >
                      {outcomeMeta.letter}
                    </span>
                  )}
                </span>
              );
            })}
            {fiveStars.length > 4 && (
              <span className="tabular-nums-ui text-[10.5px] text-[var(--text-subtle)]">
                +{fiveStars.length - 4} more
              </span>
            )}
          </div>
        ) : (
          <div className="text-[11px] text-[var(--text-subtle)]">
            No 5★ pulls recorded in this pool yet.
          </div>
        )}
      </div>
    </button>
  );
}

function ConveneTabSection({
  convene,
  analytics,
  syncing,
  onSync,
  selectedPoolType,
  onSelectPoolType,
}: {
  convene: WuwaConveneSummary | null;
  analytics: WuwaConveneAnalytics | null;
  syncing: boolean;
  onSync: (manualUrl?: string | null) => Promise<void>;
  selectedPoolType: number | null;
  onSelectPoolType: (poolType: number | null) => void;
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const [manualOpen, setManualOpen] = useState(false);
  const [manualUrl, setManualUrl] = useState("");

  const visibleBanners = useMemo(() => {
    if (!convene?.banners?.length) return [];
    const ordered = [...convene.banners].sort((a, b) => a.pool_type - b.pool_type);
    return ordered.filter((b) => b.total_pulls > 0 || b.pool_type <= 4);
  }, [convene]);

  const selectedBannerIndex = useMemo(
    () =>
      selectedPoolType !== null
        ? visibleBanners.findIndex((b) => b.pool_type === selectedPoolType)
        : -1,
    [visibleBanners, selectedPoolType]
  );

  const selectedBanner =
    selectedBannerIndex >= 0 ? visibleBanners[selectedBannerIndex] ?? null : null;

  const selectedBannerTimeline = useMemo<WuwaAnnotatedFiveStar[]>(() => {
    if (!selectedBanner) return [];
    const meta = getBannerMeta(selectedBanner.pool_type);
    const outcomes = analytics?.outcomesByPool.get(selectedBanner.pool_type);
    return (selectedBanner.five_stars ?? []).map((pull, idx) => ({
      ...pull,
      poolType: selectedBanner.pool_type,
      bannerLabel: selectedBanner.name || meta.label,
      bannerShort: meta.shortLabel,
      bannerColor: meta.color,
      outcome: outcomes?.[idx] ?? null,
    }));
  }, [selectedBanner, analytics]);

  const handlePageBanner = useCallback(
    (delta: -1 | 1) => {
      if (visibleBanners.length <= 1 || selectedBannerIndex < 0) return;
      const nextIdx =
        (selectedBannerIndex + delta + visibleBanners.length) %
        visibleBanners.length;
      const next = visibleBanners[nextIdx];
      if (next) onSelectPoolType(next.pool_type);
    },
    [visibleBanners, selectedBannerIndex, onSelectPoolType]
  );

  const handlePrevBanner = useCallback(() => handlePageBanner(-1), [handlePageBanner]);
  const handleNextBanner = useCallback(() => handlePageBanner(1), [handlePageBanner]);

  const selectedBannerCopyText = useMemo(() => {
    if (!selectedBanner) return null;
    const hardPity = selectedBanner.hard_pity > 0 ? selectedBanner.hard_pity : 80;
    const badge = getBannerMeta(selectedBanner.pool_type);
    const ff = getWuwaFiftyFiftyStatus(selectedBanner);
    const parts: string[] = [
      `WuWa ${selectedBanner.name || badge.label}`,
      `5★ Pity ${selectedBanner.pity_5}/${hardPity}${
        selectedBanner.pity_5 >= WUWA_SOFT_PITY
          ? " (Soft Pity)"
          : ` (${WUWA_SOFT_PITY - selectedBanner.pity_5} to Soft)`
      }`,
      `4★ ${selectedBanner.pity_4}/10`,
    ];
    if (ff) parts.push(ff.label);
    parts.push(`${selectedBanner.total_pulls.toLocaleString()} pulls`);
    if (selectedBanner.avg_pity_5 != null) {
      parts.push(`Avg 5★ ${selectedBanner.avg_pity_5.toFixed(1)}`);
    }
    if (selectedBanner.five_stars.length > 0) {
      const recent = selectedBanner.five_stars
        .slice(0, 5)
        .map((p) => `${p.name} (${p.pity})`)
        .join(", ");
      parts.push(`Recent 5★: ${recent}`);
    }
    return parts.join(" · ");
  }, [selectedBanner]);

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        halcyonToast.info("Your clipboard is empty", { category: "Profiles" });
        return;
      }
      setManualUrl(text.trim());
      halcyonToast.success("Pasted Convene URL from clipboard", {
        category: "Profiles",
      });
    } catch {
      halcyonToast.error("Couldn't read clipboard — press Ctrl+V instead", {
        category: "Profiles",
      });
    }
  };

  const handleManualSync = async () => {
    const trimmed = manualUrl.trim();
    if (!trimmed) {
      halcyonToast.error("Paste your Convene history URL first", {
        category: "Profiles",
      });
      return;
    }
    await onSync(trimmed);
  };

  const hasData = Boolean(convene && convene.total_pulls > 0 && visibleBanners.length > 0);

  return (
    <div className="space-y-4">
      {/* Action Header Bar */}
      <section
        className={cn(
          "surface-card relative overflow-hidden rounded-2xl border border-white/[0.07] px-4 sm:px-5 py-3.5",
          showDitherTextures && "surface-dot-grid"
        )}
      >
        <ProfileDitherOverlay
          className="right-0 top-0 h-24 w-48 max-w-[60%] opacity-[0.24]"
          style={{
            maskImage: CORNER_DITHER_TR_MASK,
            WebkitMaskImage: CORNER_DITHER_TR_MASK,
            backgroundPosition: hashProfileDitherOffset("convene-hdr"),
          }}
        />

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <Sparkles
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: WUWA_ACCENT }}
              />
              <h3 className="text-[13.5px] font-medium text-[var(--text-primary)]">
                Convene History &amp; Pity
              </h3>
              <AsciiHalftoneAccent
                variant="rail"
                className="hidden sm:block opacity-75"
              />
            </div>
            {convene?.synced_at ? (
              <ProfileMetaRail
                className="tabular-nums-ui mt-1 gap-x-2 [text-shadow:none]"
                items={[
                  <span>{convene.total_pulls.toLocaleString()} total pulls</span>,
                  convene.region ? (
                    <span className="text-[var(--text-secondary)]">
                      {convene.region}
                    </span>
                  ) : null,
                  convene.player_id ? (
                    <MaskedUid
                      uid={convene.player_id}
                      prefix="UID"
                      copyLabel="Wuthering Waves UID"
                    />
                  ) : null,
                  <span>Synced {formatRelativeTimestamp(convene.synced_at)}</span>,
                ]}
              />
            ) : (
              <div className="tabular-nums-ui mt-1 text-[12px] text-[var(--text-muted)]">
                Reads your local{" "}
                <span className="font-mono-tech text-[var(--text-secondary)]">
                  Client.log
                </span>{" "}
                — works standalone even without signing into Kuro Pass.
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.97 } : undefined}
              transition={snappySpring}
              disabled={syncing}
              onClick={() => void onSync(null)}
              className="btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
            >
              {syncing ? (
                <PixelLoader variant="verifying" size={13} />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>{syncing ? "Syncing…" : "Sync from Client.log"}</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.97 } : undefined}
              transition={snappySpring}
              onClick={() => setManualOpen((v) => !v)}
              aria-expanded={manualOpen}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.06] bg-[var(--bg-elevated)] px-2.5 text-[12px] text-[var(--text-secondary)] transition-colors hover:border-white/[0.12] hover:text-[var(--text-primary)]"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Manual URL</span>
              <ChevronDown
                className={cn(
                  "h-3 w-3 transition-transform duration-150",
                  manualOpen ? "rotate-180" : ""
                )}
              />
            </motion.button>
          </div>
        </div>

        {/* Collapsible manual Convene URL paste bar (clean hairline separator, zero nested boxes) */}
        <AnimatePresence initial={false}>
          {manualOpen && (
            <motion.div
              key="wuwa-manual-url"
              variants={collapseRevealVariants}
              initial={enableAnimations ? "initial" : false}
              animate="animate"
              exit={enableAnimations ? "exit" : undefined}
              transition={enableAnimations ? undefined : instantTransition}
              className="overflow-hidden"
            >
              <div className="relative z-10 mt-3 border-t border-white/[0.06] pt-3 space-y-2">
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <input
                    type="text"
                    value={manualUrl}
                    onChange={(e) => setManualUrl(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleManualSync();
                      }
                    }}
                    aria-label="Wuthering Waves Convene history URL"
                    placeholder="https://aki-gm-resources-oversea.aki-game.net/aki/gacha/index.html#/record?..."
                    className="font-mono-tech h-8 flex-1 min-w-[200px] rounded-lg border border-white/[0.06] bg-[var(--bg-canvas)] px-2.5 text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-white/[0.16]"
                  />
                  <button
                    type="button"
                    onClick={() => void handlePaste()}
                    className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.06] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-white/[0.12] hover:text-[var(--text-primary)]"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    <span>Paste</span>
                  </button>
                  <button
                    type="button"
                    disabled={syncing || !manualUrl.trim()}
                    onClick={() => void handleManualSync()}
                    className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[11.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                  >
                    <span>Sync URL</span>
                  </button>
                </div>
                <p className="m-0 text-[11px] text-[var(--text-subtle)]">
                  Tip: Open <strong className="font-medium text-[var(--text-secondary)]">Convene → History</strong> in-game first so Wuthering Waves writes a fresh link to <span className="font-mono-tech">Client.log</span>.
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      {/* Banners or Warm Editorial Empty State */}
      {hasData ? (
        <div className="space-y-4">
          {/* Next 5★ Forecast, Luck Rating & 50/50 Editorial Band */}
          {analytics && (
            <ConveneForecastHeroStrip
              analytics={analytics}
              onSelectPool={(poolType) =>
                onSelectPoolType(selectedPoolType === poolType ? null : poolType)
              }
            />
          )}

          {/* Account-Wide Visual 5★ Pull Timeline */}
          {analytics && analytics.timelinePulls.length > 0 && (
            <FiveStarLuckTimeline
              pulls={analytics.timelinePulls}
              title="5★ pull luck timeline"
              showBannerTag
              onSelectPool={(poolType) => onSelectPoolType(poolType)}
            />
          )}

          {/* Live Banner Pity Trackers */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {visibleBanners.map((banner) => (
              <ConveneBannerCard
                key={banner.pool_type}
                banner={banner}
                outcomes={analytics?.outcomesByPool.get(banner.pool_type)}
                isSelected={selectedPoolType === banner.pool_type}
                onSelect={() =>
                  onSelectPoolType(
                    selectedPoolType === banner.pool_type ? null : banner.pool_type
                  )
                }
              />
            ))}
          </div>

          {(() => {
            const b = selectedBanner;
            const badge = b ? getBannerMeta(b.pool_type) : null;
            const ff = b ? getWuwaFiftyFiftyStatus(b) : null;
            const hardPity = b && b.hard_pity > 0 ? b.hard_pity : 80;
            const inSoft = b ? b.pity_5 >= WUWA_SOFT_PITY : false;
            const poolOutcomes = b
              ? analytics?.outcomesByPool.get(b.pool_type)
              : undefined;
            return (
              <InspectorDrawer
                open={Boolean(b)}
                title={b?.name || badge?.label || ""}
                subtitle={
                  b
                    ? `${b.total_pulls.toLocaleString()} total pulls · ${(
                        b.total_pulls * 160
                      ).toLocaleString()} Astrites${
                        b.avg_pity_5 != null ? ` · Avg 5★ ${b.avg_pity_5.toFixed(1)}` : ""
                      }`
                    : undefined
                }
                accentColor={inSoft ? "var(--tone-warning)" : badge?.color || WUWA_ACCENT}
                headerMeta={
                  b && (
                    <InspectorPagerControls
                      index={Math.max(0, selectedBannerIndex)}
                      total={visibleBanners.length}
                      onPrev={handlePrevBanner}
                      onNext={handleNextBanner}
                      buildSummaryText={selectedBannerCopyText}
                      buildLabel="Copy pity"
                    />
                  )
                }
                badge={
                  b && ff ? (
                    <FiftyFiftyStatusBadge
                      state={ff.state}
                      label={ff.label}
                      className="gap-1.5 text-[11px]"
                    />
                  ) : undefined
                }
                onClose={() => onSelectPoolType(null)}
              >
                {b && (
                  <div className="p-4 sm:p-5 space-y-4">
                    {/* Pity & 50/50 Status Summary Strip (Hairline-divided, zero nested cards) */}
                    <div className="surface-segmented-strip grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 divide-x divide-white/[0.06] rounded-xl overflow-hidden">
                      <div className="px-3.5 py-2.5">
                        <div className="text-[10.5px] text-[var(--text-muted)]">5★ Pity</div>
                        <div
                          className={cn(
                            "font-display tabular-nums-ui mt-0.5 text-[18px] font-semibold leading-none",
                            inSoft ? "text-[var(--tone-warning)]" : "text-[var(--text-primary)]"
                          )}
                        >
                          {b.pity_5}
                          <span className="ml-1 text-[11px] font-normal text-[var(--text-subtle)]">
                            / {hardPity}
                          </span>
                        </div>
                      </div>
                      <div className="px-3.5 py-2.5">
                        <div className="text-[10.5px] text-[var(--text-muted)]">
                          Soft Pity ({WUWA_SOFT_PITY}+)
                        </div>
                        <div
                          className={cn(
                            "font-display tabular-nums-ui mt-0.5 text-[16px] font-semibold leading-none",
                            inSoft ? "text-[var(--tone-warning)]" : "text-[var(--text-primary)]"
                          )}
                        >
                          {inSoft ? "Active" : `${WUWA_SOFT_PITY - b.pity_5} pulls`}
                        </div>
                      </div>
                      <div className="px-3.5 py-2.5">
                        <div className="text-[10.5px] text-[var(--text-muted)]">
                          Hard Pity ({hardPity})
                        </div>
                        <div className="font-display tabular-nums-ui mt-0.5 text-[16px] font-semibold leading-none text-[var(--text-primary)]">
                          {Math.max(0, hardPity - b.pity_5)} pulls
                        </div>
                      </div>
                      <div className="px-3.5 py-2.5">
                        <div className="text-[10.5px] text-[var(--text-muted)]">Next 5★ Status</div>
                        <div
                          className={cn(
                            "font-display mt-0.5 text-[16px] font-semibold leading-none",
                            ff?.state === "guaranteed"
                              ? "text-[var(--tone-success)]"
                              : ff?.state === "fifty_fifty"
                              ? "text-[var(--wuwa-gold)]"
                              : "text-[var(--text-secondary)]"
                          )}
                        >
                          {ff ? ff.label : "Standard"}
                        </div>
                      </div>
                    </div>

                    {/* Visual Horizontal 5★ Pull Timeline inside Inspector */}
                    {selectedBannerTimeline.length > 0 && (
                      <FiveStarLuckTimeline
                        pulls={selectedBannerTimeline}
                        title={`${b.name || badge?.label} 5★ timeline`}
                        embedded
                      />
                    )}

                    {/* Full 5-star Pull History Ledger (Clean Hairline Rows, Zero Pill Soup) */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11.5px]">
                        <span className="font-medium text-[var(--text-secondary)]">
                          5★ Convene ledger ({b.five_stars.length})
                        </span>
                        {b.pool_type === 1 && b.five_stars.length > 0 && (
                          <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                            {b.five_stars.filter((p) => !isStandardWuwaResonator(p.name)).length}{" "}
                            featured ·{" "}
                            {b.five_stars.filter((p) => isStandardWuwaResonator(p.name)).length}{" "}
                            standard
                          </span>
                        )}
                      </div>
                      {b.five_stars.length > 0 ? (
                        <div className="overflow-hidden rounded-xl border border-white/[0.06] bg-[var(--bg-recessed)]/40">
                          <div className="grid grid-cols-1 md:grid-cols-2 divide-y divide-white/[0.05] md:divide-x">
                            {b.five_stars.map((pull, idx) => {
                              const outcome = poolOutcomes?.[idx] ?? null;
                              const outcomeMeta = outcome
                                ? WUWA_OUTCOME_META[outcome]
                                : null;
                              const pityColor = getWuwaPityColor(pull.pity);
                              const barPct = Math.min(
                                100,
                                Math.max(6, Math.round((pull.pity / hardPity) * 100))
                              );
                              const isEarly = pull.pity > 0 && pull.pity <= 35;
                              return (
                                <div
                                  key={`${pull.resource_id}-${pull.time}-${idx}`}
                                  className="flex items-center justify-between gap-3 px-3.5 py-2 text-[12px]"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <span
                                      aria-hidden="true"
                                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                                      style={{ backgroundColor: pityColor }}
                                    />
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-2 min-w-0">
                                        <span className="font-medium text-[var(--text-primary)] truncate">
                                          {pull.name}
                                        </span>
                                        {b.pool_type === 1 && outcomeMeta ? (
                                          <span
                                            className="shrink-0 text-[10.5px] font-medium"
                                            style={{ color: outcomeMeta.color }}
                                          >
                                            {outcomeMeta.label}
                                          </span>
                                        ) : isEarly ? (
                                          <span className="shrink-0 text-[10.5px] font-medium text-[var(--tone-success)]">
                                            Early gold
                                          </span>
                                        ) : null}
                                      </div>
                                      {pull.time && (
                                        <div className="tabular-nums-ui text-[10.5px] text-[var(--text-subtle)]">
                                          {pull.time}
                                        </div>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2.5 shrink-0">
                                    <div
                                      aria-hidden="true"
                                      className="hidden sm:block h-[3px] w-14 overflow-hidden rounded-full bg-white/[0.07]"
                                    >
                                      <div
                                        className="h-full rounded-full"
                                        style={{
                                          width: `${barPct}%`,
                                          backgroundColor: pityColor,
                                        }}
                                      />
                                    </div>
                                    <span
                                      className="tabular-nums-ui min-w-[24px] text-right font-display text-[14px] font-semibold leading-none"
                                      style={{ color: pityColor }}
                                    >
                                      {pull.pity}
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-white/[0.05] bg-[var(--bg-recessed)]/40 px-3.5 py-3 text-[12px] text-[var(--text-muted)]">
                          No 5★ pulls recorded in this Convene pool yet.
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </InspectorDrawer>
            );
          })()}
        </div>
      ) : (
        <section
          className={cn(
            "surface-card relative overflow-hidden rounded-2xl border border-white/[0.07] px-6 py-7",
            showDitherTextures && "surface-dot-grid"
          )}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background: `radial-gradient(460px 220px at 14% 0%, color-mix(in srgb, ${WUWA_ACCENT} 10%, transparent), transparent 74%)`,
            }}
          />
          <ProfileDitherOverlay
            className="right-0 bottom-0 h-32 w-60 max-w-[60%] opacity-[0.28]"
            style={{
              maskImage: CORNER_DITHER_BR_MASK,
              WebkitMaskImage: CORNER_DITHER_BR_MASK,
              backgroundPosition: hashProfileDitherOffset("convene-empty"),
            }}
          />
          <AsciiHalftoneAccent
            variant="cosmos"
            className="absolute right-6 top-5 hidden sm:block text-right opacity-85"
          />

          <div className="relative z-10 max-w-xl space-y-4">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 text-[11.5px] font-medium text-[var(--wuwa-accent)]">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>Solaris-3 Convene Telemetry</span>
              </div>
              <h3 className="font-display text-[19px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                Import your Convene pulls to unlock live pity &amp; luck analytics
              </h3>
              <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                Track 5★ &amp; 4★ pity across Character, Weapon, Standard, and Novice banners — complete with Soft Pity (65+) proximity, 50/50 streak tracking, and your full 5★ pull timeline.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-white/[0.06] pt-3.5 text-[12px]">
              <div className="space-y-0.5">
                <div className="font-medium text-[var(--text-primary)]">
                  1. Open Convene History in-game
                </div>
                <p className="m-0 text-[11.5px] text-[var(--text-muted)]">
                  Opening <span className="text-[var(--text-secondary)]">Convene → History</span> on PC writes a fresh record link to <span className="font-mono-tech text-[var(--text-secondary)]">Client.log</span>.
                </p>
              </div>
              <div className="space-y-0.5">
                <div className="font-medium text-[var(--text-primary)]">
                  2. Sync directly or paste your link
                </div>
                <p className="m-0 text-[11.5px] text-[var(--text-muted)]">
                  Works standalone even before connecting Kuro Pass — your pull ledger stays cached locally.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <motion.button
                type="button"
                whileTap={enableAnimations ? { scale: 0.97 } : undefined}
                transition={snappySpring}
                disabled={syncing}
                onClick={() => void onSync(null)}
                className="btn-tactile inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[12.5px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
              >
                {syncing ? (
                  <PixelLoader variant="verifying" size={13} />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                <span>{syncing ? "Scanning Client.log…" : "Sync from Client.log"}</span>
              </motion.button>

              <button
                type="button"
                onClick={() => setManualOpen(true)}
                className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[var(--bg-elevated)] px-3.5 text-[12px] text-[var(--text-secondary)] transition-colors hover:border-white/[0.14] hover:text-[var(--text-primary)]"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>Paste Manual URL</span>
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

/* ===========================
   6. MAIN DEDICATED PROFILE VIEW
=========================== */

export interface WuwaProfileViewProps {
  status?: WuwaStatus | null;
  profile?: WuwaProfile | null;
  syncing?: boolean;
  onStatusChange?: (status: WuwaStatus, profile?: WuwaProfile | null) => void;
  onRefresh?: () => Promise<void> | void;
  onDisconnect?: () => Promise<void>;
  onOpenSettings?: () => void;
}

export function WuwaProfileView({
  status: statusProp,
  profile: profileProp,
  syncing: syncingProp = false,
  onStatusChange,
  onRefresh,
  onDisconnect,
  onOpenSettings,
}: WuwaProfileViewProps) {
  const { showDitherTextures } = useVisualPrefs();
  const [subTab, setSubTab] = useState<WuwaSubTab>("overview");
  const tabDirection = useTabDirection(subTab, WUWA_TAB_ORDER);

  const [localStatus, setLocalStatus] = useState<WuwaStatus | null>(
    statusProp ?? null
  );
  const [localProfile, setLocalProfile] = useState<WuwaProfile | null>(
    profileProp ?? null
  );
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);

  const [convene, setConvene] = useState<WuwaConveneSummary | null>(null);
  const [syncingConvene, setSyncingConvene] = useState(false);
  const [selectedConvenePool, setSelectedConvenePool] = useState<number | null>(null);

  const mountedRef = useRef(true);
  const profileReqIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      profileReqIdRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (statusProp !== undefined) setLocalStatus(statusProp);
  }, [statusProp]);

  useEffect(() => {
    if (profileProp !== undefined) setLocalProfile(profileProp);
  }, [profileProp]);

  const effectiveStatus = statusProp !== undefined ? statusProp : localStatus;
  const effectiveProfile = profileProp !== undefined ? profileProp : localProfile;
  const isConnected = Boolean(effectiveStatus?.connected || effectiveProfile?.connected);
  const isSyncingProfile = syncingProp || loadingProfile;

  const loadProfile = useCallback(
    async (force: boolean) => {
      const reqId = ++profileReqIdRef.current;
      setLoadingProfile(true);
      setProfileError(null);
      try {
        const res = await fetchWuwaProfile(force);
        if (!mountedRef.current || reqId !== profileReqIdRef.current) return;
        setLocalProfile(res);
        if (res.connected) {
          const nextStatus: WuwaStatus = {
            connected: true,
            uid: res.uid || effectiveStatus?.uid || null,
            name: res.name || effectiveStatus?.name || null,
            region: res.region || effectiveStatus?.region || null,
            level: res.level || effectiveStatus?.level || null,
            last_synced: res.fetched_at || effectiveStatus?.last_synced || null,
            has_convene_cache: Boolean(convene || effectiveStatus?.has_convene_cache),
          };
          setLocalStatus(nextStatus);
          onStatusChange?.(nextStatus, res);
        }
      } catch (err) {
        if (!mountedRef.current || reqId !== profileReqIdRef.current) return;
        setProfileError(
          formatErrorMessage(err, "Could not load Wuthering Waves profile.")
        );
      } finally {
        if (mountedRef.current && reqId === profileReqIdRef.current) {
          setLoadingProfile(false);
        }
      }
    },
    [convene, effectiveStatus, onStatusChange]
  );

  // Initial load: Convene cache (always standalone) + status/profile if uncontrolled
  useEffect(() => {
    let active = true;

    getWuwaConveneCache()
      .then((cached) => {
        if (active && mountedRef.current && cached) {
          setConvene(cached);
        }
      })
      .catch(() => {});

    if (statusProp === undefined) {
      getWuwaStatus()
        .then((st) => {
          if (!active || !mountedRef.current) return;
          setLocalStatus(st);
          if (st.connected && profileProp === undefined) {
            void loadProfile(false);
          }
        })
        .catch(() => {});
    } else if (statusProp?.connected && !profileProp && profileProp !== undefined) {
      // Parent owns status & profile, trigger initial fetch only if local fallback needed
    } else if (statusProp?.connected && profileProp === undefined) {
      void loadProfile(false);
    }

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRefresh = async () => {
    if (onRefresh) {
      await onRefresh();
      return;
    }
    await loadProfile(true);
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      if (onDisconnect) {
        await onDisconnect();
      } else {
        await disconnectWuwa();
      }
      if (!mountedRef.current) return;
      const cleared = createDisconnectedWuwaStatus(Boolean(convene));
      setLocalStatus(cleared);
      setLocalProfile(null);
      setProfileError(null);
      onStatusChange?.(cleared, null);
      halcyonToast.success("Disconnected Kuro Pass account", {
        category: "Profiles",
      });
    } catch (err) {
      if (!mountedRef.current) return;
      halcyonToast.error(
        formatErrorMessage(err, "Could not disconnect Kuro Pass."),
        { category: "Profiles" }
      );
    } finally {
      if (mountedRef.current) setDisconnecting(false);
    }
  };

  const handleConnected = (nextStatus: WuwaStatus, nextProfile?: WuwaProfile | null) => {
    setLocalStatus(nextStatus);
    if (nextProfile) {
      setLocalProfile(nextProfile);
    } else if (nextStatus.connected && profileProp === undefined) {
      void loadProfile(true);
    }
    onStatusChange?.(nextStatus, nextProfile ?? null);
  };

  const handleSyncConvene = async (manualUrl?: string | null) => {
    setSyncingConvene(true);
    try {
      const summary = await syncWuwaConvene(manualUrl ?? null);
      if (!mountedRef.current) return;
      setConvene(summary);
      halcyonToast.success(
        `Synced ${summary.total_pulls.toLocaleString()} Convene pull${
          summary.total_pulls === 1 ? "" : "s"
        }`,
        { category: "Profiles" }
      );
    } catch (err) {
      if (!mountedRef.current) return;
      halcyonToast.error(
        formatErrorMessage(
          err,
          "Couldn't find a Convene URL in Client.log. Open Convene History in-game first or paste the URL manually."
        ),
        { category: "Profiles" }
      );
    } finally {
      if (mountedRef.current) setSyncingConvene(false);
    }
  };

  const conveneAnalytics = useMemo(
    () => computeWuwaConveneAnalytics(convene),
    [convene]
  );

  const roverAccent = useMemo(() => {
    if (
      effectiveProfile?.avatar_element_id &&
      WUWA_ELEMENT_ACCENTS[effectiveProfile.avatar_element_id]
    ) {
      return WUWA_ELEMENT_ACCENTS[effectiveProfile.avatar_element_id].color;
    }
    return WUWA_ACCENT;
  }, [effectiveProfile?.avatar_element_id]);

  const headerMetrics = useMemo<ProfileHeaderMetric[]>(() => {
    if (isConnected && effectiveProfile) {
      const totalChests =
        sumCountMap(effectiveProfile.chests) +
        sumCountMap(effectiveProfile.basic_chests);
      const totalTidal = sumCountMap(effectiveProfile.tidal_heritages);
      return [
        {
          label: "Resonators",
          value: effectiveProfile.character_count,
          accent: roverAccent,
        },
        { label: "Supply Chests", value: totalChests },
        { label: "Sonance Caskets", value: effectiveProfile.sonance_casket_count },
        conveneAnalytics
          ? {
              label: "Convene Pulls",
              value: conveneAnalytics.totalPulls,
              accent: WUWA_GOLD,
            }
          : { label: "Tidal Heritages", value: totalTidal },
      ];
    }

    if (conveneAnalytics) {
      return [
        {
          label: "Total Pulls",
          value: conveneAnalytics.totalPulls,
          accent: WUWA_ACCENT,
        },
        {
          label: "5★ Pulled",
          value: conveneAnalytics.totalFiveStars,
          accent: WUWA_GOLD,
        },
        {
          label: "Avg 5★ Pity",
          value:
            conveneAnalytics.avgPity5 !== null
              ? conveneAnalytics.avgPity5.toFixed(1)
              : "—",
          accent: conveneAnalytics.luckColor,
        },
        {
          label: "50/50 Win",
          value:
            conveneAnalytics.fiftyFiftyRate !== null
              ? `${conveneAnalytics.fiftyFiftyRate}%`
              : "—",
        },
      ];
    }

    return [];
  }, [isConnected, effectiveProfile, conveneAnalytics, roverAccent]);

  const headerBannerUrl =
    isConnected && effectiveProfile?.banner_portrait_url
      ? effectiveProfile.banner_portrait_url
      : null;

  const showRoverHeader = Boolean(
    (isConnected && effectiveProfile) || (!isConnected && convene && conveneAnalytics)
  );

  const handleJumpToConvenePool = useCallback((poolType: number) => {
    setSelectedConvenePool(poolType);
    setSubTab("convene");
  }, []);

  const tabOptions = useMemo<readonly ProfileTabOption<WuwaSubTab>[]>(
    () => [
      { id: "overview", label: "Summary" },
      {
        id: "convene",
        label: "Convene & Pity",
        count:
          convene && convene.total_pulls > 0
            ? convene.total_pulls.toLocaleString()
            : undefined,
        badge: conveneAnalytics?.anyFeaturedInSoftPity ? "Soft Pity" : undefined,
      },
    ],
    [convene, conveneAnalytics?.anyFeaturedInSoftPity]
  );

  const roverDisplayName =
    (isConnected && (effectiveProfile?.name || effectiveStatus?.name)) || "Rover";
  const roverUid =
    (isConnected && (effectiveProfile?.uid || effectiveStatus?.uid)) ||
    convene?.player_id ||
    null;
  const roverRegion =
    (isConnected && (effectiveProfile?.region || effectiveStatus?.region)) ||
    convene?.region ||
    null;

  return (
    <div className="mt-2 space-y-4 pb-6">
      {/* 1. Compact Single-Row Framed Rover Namecard Header */}
      {showRoverHeader && (
        <ProfileHeroHeader
          accentColor={roverAccent}
          ditherSeed={`wuwa-hdr:${roverUid || roverDisplayName}`}
          bannerUrl={headerBannerUrl}
          bannerResetKey={roverUid}
          bannerWidthClass="w-[64%]"
          bannerObjectPosition="50% 18%"
          bannerOpacityClass="opacity-[0.54]"
          bannerMask={WUWA_HEADER_BANNER_MASK}
          bannerScrim={WUWA_HEADER_BANNER_SCRIM}
          fallbackRightBackground={`radial-gradient(360px 140px at 88% 40%, color-mix(in srgb, ${WUWA_GOLD} 10%, transparent), transparent 72%)`}
          fallbackRightDitherSeed={`wuwa-hdr-r:${roverUid || "sol3"}`}
          avatar={{
            src: isConnected ? effectiveProfile?.avatar_url : null,
            alt: roverDisplayName,
            fallbackText: roverDisplayName || "RV",
            shape: "circle",
            accentColor: roverAccent,
            className:
              "h-[52px] w-[52px] shrink-0 rounded-full border-0 ring-1 ring-white/[0.12]",
          }}
          title={roverDisplayName}
          titleExtra={
            isConnected && effectiveProfile?.stale ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--tone-warning)]">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-[var(--tone-warning)]"
                />
                <span>Cached</span>
              </span>
            ) : undefined
          }
          metaRail={
            <ProfileMetaRail
              items={[
                isConnected && effectiveProfile && effectiveProfile.level > 0 ? (
                  <span
                    className="tabular-nums-ui font-medium"
                    style={{ color: roverAccent }}
                  >
                    Union Lv. {effectiveProfile.level}
                  </span>
                ) : (
                  <span className="font-medium text-[var(--wuwa-accent)]">
                    Convene Ledger
                  </span>
                ),
                isConnected &&
                effectiveProfile &&
                effectiveProfile.world_level > 0 ? (
                  <span className="tabular-nums-ui text-[var(--text-secondary)]">
                    SOL3 Phase {effectiveProfile.world_level}
                  </span>
                ) : null,
                roverRegion ? <span>{roverRegion}</span> : null,
                isConnected &&
                effectiveProfile &&
                effectiveProfile.active_days > 0 ? (
                  <span className="tabular-nums-ui">
                    Active {effectiveProfile.active_days.toLocaleString()}d
                  </span>
                ) : null,
                roverUid ? (
                  <MaskedUid
                    uid={roverUid}
                    prefix="UID"
                    copyLabel="Wuthering Waves UID"
                  />
                ) : null,
                isConnected && effectiveProfile?.fetched_at ? (
                  <span className="tabular-nums-ui text-[var(--text-subtle)]">
                    Synced {formatRelativeTimestamp(effectiveProfile.fetched_at)}
                  </span>
                ) : !isConnected && convene?.synced_at ? (
                  <span className="tabular-nums-ui text-[var(--text-subtle)]">
                    Synced {formatRelativeTimestamp(convene.synced_at)}
                  </span>
                ) : null,
                isConnected && effectiveProfile ? (
                  <button
                    type="button"
                    disabled={isSyncingProfile}
                    onClick={() => void handleRefresh()}
                    className="btn-press inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] disabled:opacity-45"
                  >
                    {isSyncingProfile ? (
                      <PixelLoader variant="verifying" size={11} />
                    ) : (
                      <RefreshCw aria-hidden="true" className="h-3 w-3" />
                    )}
                    <span>{isSyncingProfile ? "Syncing…" : "Refresh"}</span>
                  </button>
                ) : null,
                isConnected && effectiveProfile ? (
                  <button
                    type="button"
                    disabled={disconnecting}
                    onClick={() => void handleDisconnect()}
                    title="Disconnect Kuro Pass"
                    aria-label="Disconnect Kuro Pass"
                    className="btn-press inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--text-subtle)] transition-colors hover:text-[var(--danger-text)] disabled:opacity-45"
                  >
                    <Unlink aria-hidden="true" className="h-3 w-3" />
                    <span>
                      {disconnecting ? "Disconnecting…" : "Disconnect"}
                    </span>
                  </button>
                ) : null,
              ]}
            />
          }
          metrics={headerMetrics}
        />
      )}

      {/* 2. Gliding Underline Profile Tabs (Fixed position below header — zero vertical/diagonal underline jump) */}
      <ProfileTabs
        value={subTab}
        options={tabOptions}
        onChange={setSubTab}
        accentColor={roverAccent}
      />

      {/* 3. Smooth Directional Tab Panel */}
      <ProfileTabPanel
        tabKey={subTab}
        direction={tabDirection}
        className="space-y-4"
      >
        {subTab === "overview" ? (
          !isConnected ? (
            <div className="space-y-4">
              {conveneAnalytics && (
                <ConveneForecastHeroStrip
                  analytics={conveneAnalytics}
                  onSelectPool={handleJumpToConvenePool}
                  compact
                />
              )}
              <WuwaConnectCard
                status={effectiveStatus}
                syncing={isSyncingProfile}
                onStatusChange={handleConnected}
                onDisconnect={handleDisconnect}
                onRefresh={() => void handleRefresh()}
              />
              <section
                className={cn(
                  "surface-card relative overflow-hidden rounded-2xl border border-white/[0.07] px-5 py-3.5",
                  showDitherTextures && "surface-dot-grid"
                )}
              >
                <ProfileDitherOverlay
                  className="right-0 bottom-0 h-20 w-44 max-w-[55%] opacity-[0.22]"
                  style={{
                    maskImage: CORNER_DITHER_BR_MASK,
                    WebkitMaskImage: CORNER_DITHER_BR_MASK,
                    backgroundPosition: hashProfileDitherOffset("wuwa-convene-cta"),
                  }}
                />
                <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 text-[12px] text-[var(--text-muted)]">
                  <span>
                    Just want pull history? Track Convene 5★/4★ pity directly from your local{" "}
                    <span className="font-mono-tech text-[var(--text-secondary)]">Client.log</span>{" "}
                    without signing in.
                  </span>
                  <button
                    type="button"
                    onClick={() => setSubTab("convene")}
                    className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text-primary)] transition-colors hover:border-white/[0.14]"
                  >
                    <Sparkles className="h-3.5 w-3.5" style={{ color: WUWA_ACCENT }} />
                    <span>Open Convene &amp; Pity</span>
                    <ChevronRight className="h-3.5 w-3.5 opacity-65" />
                  </button>
                </div>
              </section>
            </div>
          ) : !effectiveProfile && isSyncingProfile ? (
            <ProfileSkeleton endgameCols={3} rosterCols={4} />
          ) : !effectiveProfile ? (
            <ProfileEmptyState
              variant="error"
              title="Wuthering Waves dossier unavailable"
              description={
                profileError ||
                "Could not fetch live telemetry from Kuro's Global launcher API. Try refreshing or re-authenticating in Settings."
              }
              onRetry={() => void handleRefresh()}
              retrying={isSyncingProfile}
              onOpenSettings={onOpenSettings}
            />
          ) : (
            <div className="space-y-4">
              {effectiveProfile.error && (
                <ProfileWarningBanner>
                  Showing cached data — {effectiveProfile.error}
                </ProfileWarningBanner>
              )}

              {conveneAnalytics && (
                <ConveneForecastHeroStrip
                  analytics={conveneAnalytics}
                  onSelectPool={handleJumpToConvenePool}
                  compact
                />
              )}

              <WaveplatesCard profile={effectiveProfile} />
              <TelemetryStrip profile={effectiveProfile} />
              <ExplorationDossier profile={effectiveProfile} />

              {(effectiveProfile.bike || effectiveProfile.music) && (
                <section
                  className={cn(
                    "surface-card relative overflow-hidden rounded-2xl border border-white/[0.07]",
                    showDitherTextures && "surface-dot-grid"
                  )}
                >
                  <ProfileDitherOverlay
                    className="right-0 bottom-0 h-24 w-48 max-w-[55%] opacity-[0.22]"
                    style={{
                      maskImage: CORNER_DITHER_BR_MASK,
                      WebkitMaskImage: CORNER_DITHER_BR_MASK,
                      backgroundPosition: hashProfileDitherOffset(
                        `extras:${effectiveProfile.uid || "sol3"}`
                      ),
                    }}
                  />
                  <div
                    className={cn(
                      "relative z-10 grid grid-cols-1 divide-y divide-white/[0.06]",
                      effectiveProfile.bike &&
                        effectiveProfile.music &&
                        "md:grid-cols-2 md:divide-y-0 md:divide-x"
                    )}
                  >
                    {effectiveProfile.bike && (
                      <div className="p-4 sm:px-5 space-y-3">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[var(--text-primary)]">
                            <Rocket className="h-3.5 w-3.5" style={{ color: WUWA_ACCENT }} />
                            <span>Expedition Motorbike</span>
                          </span>
                          <span className="font-display tabular-nums-ui text-[13.5px] font-semibold text-[var(--wuwa-accent)]">
                            <DossierMetricValue value={`Lv. ${effectiveProfile.bike.level}`} />
                          </span>
                        </div>
                        {effectiveProfile.bike.next_exp > 0 && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                              <span>Upgrade XP</span>
                              <span className="tabular-nums-ui text-[var(--text-secondary)]">
                                {effectiveProfile.bike.exp.toLocaleString()} /{" "}
                                {effectiveProfile.bike.next_exp.toLocaleString()}
                              </span>
                            </div>
                            <DotMatrixBar
                              percent={Math.min(
                                100,
                                Math.round(
                                  (effectiveProfile.bike.exp /
                                    Math.max(1, effectiveProfile.bike.next_exp)) *
                                    100
                                )
                              )}
                              color={WUWA_ACCENT_HEX}
                              size="xs"
                              ariaLabel="Upgrade XP"
                            />
                          </div>
                        )}
                        <div className="flex items-center gap-2.5 text-[11.5px] text-[var(--text-muted)]">
                          <span className="tabular-nums-ui">
                            <strong className="font-medium text-[var(--text-primary)]">
                              {effectiveProfile.bike.skins_count}
                            </strong>{" "}
                            skin{effectiveProfile.bike.skins_count === 1 ? "" : "s"}
                          </span>
                          <StudioMetaDot />
                          <span className="tabular-nums-ui">
                            <strong className="font-medium text-[var(--text-primary)]">
                              {effectiveProfile.bike.stickers_count}
                            </strong>{" "}
                            decal{effectiveProfile.bike.stickers_count === 1 ? "" : "s"}
                          </span>
                        </div>
                      </div>
                    )}

                    {effectiveProfile.music && (() => {
                      const music = effectiveProfile.music;
                      const trackPct = Math.min(
                        100,
                        Math.round(
                          (music.collected_tracks /
                            Math.max(1, music.total_tracks)) *
                            100
                        )
                      );
                      return (
                        <div className="p-4 sm:px-5 space-y-3">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[var(--text-primary)]">
                              <Disc3 className="h-3.5 w-3.5" style={{ color: WUWA_PURPLE }} />
                              <span>Melody Box</span>
                            </span>
                            <span className="tabular-nums-ui text-[11.5px] font-medium text-[var(--text-secondary)]">
                              <DossierMetricValue
                                value={`${music.completed_albums} / ${music.total_albums} albums`}
                              />
                            </span>
                          </div>
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                              <span>Tracks collected</span>
                              <span className="tabular-nums-ui text-[var(--text-secondary)]">
                                {music.collected_tracks} / {music.total_tracks} ({trackPct}%)
                              </span>
                            </div>
                            <DotMatrixBar
                              percent={trackPct}
                              color="var(--wuwa-purple)"
                              size="xs"
                              ariaLabel="Tracks collected"
                            />
                          </div>
                          <div className="text-[11.5px] text-[var(--text-muted)]">
                            Solaris-3 soundtrack records unlocked across{" "}
                            <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                              {music.total_albums}
                            </span>{" "}
                            albums
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </section>
              )}
            </div>
          )
        ) : (
          <ConveneTabSection
            convene={convene}
            analytics={conveneAnalytics}
            syncing={syncingConvene}
            onSync={handleSyncConvene}
            selectedPoolType={selectedConvenePool}
            onSelectPoolType={setSelectedConvenePool}
          />
        )}
      </ProfileTabPanel>

      {/* Quiet bottom colophon footnote (matching Morimens' anti-script policy notice) */}
      <ProfileColophonFooter
        notice="Launcher & companion viewer only — automated runners are disabled to respect Kuro Games' Wuthering Waves Fair Play Policy and protect your account from bans."
        right={
          <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
            <Info aria-hidden="true" className="h-3 w-3 shrink-0 opacity-80" />
            <span>Read-only Global Launcher API &amp; local Client.log</span>
          </span>
        }
      />
    </div>
  );
}
