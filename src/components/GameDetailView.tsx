import { Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Play,
  Square,
  Terminal,
  RefreshCw,
  X,
  ChevronRight,
  Sparkles,
  ArrowUpRight,
  History,
  Gamepad2,
  LogIn,
  Users,
} from "./icons";
import { useVisualPrefs } from "../lib/preferences";
import { formatMaskedUid } from "./AccountConnectPrimitives";
import { BrailleArtCanvas } from "./BrailleArtCanvas";
import { DotMatrixBar } from "./DotMatrixBar";
import { GameEnergyIcon } from "./GameEnergyIcon";
import {
  GameUpdateHeroControl,
  useGameUpdaterActive,
} from "./GameUpdaterPanel";
import { SegmentedControl } from "./SegmentedControl";
import { type ServerRegionKey } from "./OverviewWidgets";
import { formatEtaShort } from "./widgets/WidgetPrimitives";
import { GamePitySection } from "./RedeemAndPityCards";
import { HoyolabGameBannerStats } from "./HoyolabWidgets";
import { LazySectionFallback } from "./LazySectionFallback";
import {
  ScreenshotThumb,
  computeWuwaWaveplatesLive,
  imageFor,
  motifFor,
} from "./HubViews";
import {
  ProfileDitherOverlay,
  useTabDirection,
} from "./profiles/ProfilePrimitives";
import { PixelLoader } from "./PixelLoader";
import {
  LiveSessionClock,
  RollingCounter,
  RollingFraction,
  RollingPlaytime,
  RollingValue,
} from "./RollingMetrics";
import {
  gentleEase,
  instantTransition,
  snappySpring,
} from "../lib/motion";
import {
  cancelAccountLogin,
  getBotConfig,
  getMorimensStatus,
  getWuwaConveneCache,
  isTauriEnv,
  openAccountLogin,
  type AccountLoginProvider,
  type ArknightsNotesResponse,
  type BetterGiSettings,
  type EndfieldNotesResponse,
  type EndgameSummaryResponse,
  type EnvironmentScan,
  type FgoNotesResponse,
  type FgoStatus,
  type GamePitySummary,
  type GameProbe,
  type GameRunResult,
  type GameRuntimeEntry,
  type HoyolabCheckinStatus,
  type HoyolabNotesResponse,
  type MaaEndSettings,
  type MaaFgoSettings,
  type MaaSettings,
  type March7thSettings,
  type MorimensNotesResponse,
  type MorimensStatus,
  type NikkeNotesResponse,
  type NkasSettings,
  type OneDragonSettings,
  type RunHistoryResponse,
  type RunRecord,
  type RunnerLogEvent,
  type WuwaConveneBanner,
  type WuwaConveneSummary,
  type WuwaProfile,
  type WuwaStatus,
} from "../lib/tauri";
import {
  ARKNIGHTS_STAGES,
  ENDFIELD_PRESETS,
  FGO_CHALDEA_GATE_TYPES,
  FGO_PRESETS,
  GENSHIN_DOMAINS,
  HSR_INSTANCE_TYPES,
  HSR_STAGES_BY_TYPE,
  lookupZzzStageLabel,
} from "../lib/gameOptions";
import {
  GAMES,
  cn,
  formatCaptureDateTime,
  formatClockTime,
  formatDuration,
  formatLastPlayed,
  formatRelativeTimestamp,
  parseCaptureTimestamp,
  type GameId,
} from "../lib/utils";
import { useLiveLogs, useLiveSecondClock } from "../lib/liveStores";
import { useSilverPalace } from "../lib/useSilverPalace";
import { SILVER_PALACE_PATH_HINT } from "../lib/silverPalaceReadiness";
import type { LightboxItem } from "./ImageLightbox";
import { halcyonToast } from "../lib/halcyonToast";

const GameProfileTab = lazy(() =>
  import("./profiles").then((m) => ({ default: m.GameProfileTab }))
);
const GameSettingsTab = lazy(() =>
  import("./GameSettingsTab").then((m) => ({ default: m.GameSettingsTab }))
);
const InGameSettingsTab = lazy(() =>
  import("./InGameSettingsTab").then((m) => ({ default: m.InGameSettingsTab }))
);
const MorimensProfileView = lazy(() =>
  import("./MorimensProfileView").then((m) => ({
    default: m.MorimensProfileView,
  }))
);
const WuwaProfileView = lazy(() =>
  import("./WuwaProfileView").then((m) => ({
    default: m.WuwaProfileView,
  }))
);
const FgoProfileView = lazy(() =>
  import("./FgoProfileView").then((m) => ({ default: m.FgoProfileView }))
);
const SilverPalaceProfileView = lazy(() =>
  import("./SilverPalaceProfileView").then((m) => ({
    default: m.SilverPalaceProfileView,
  }))
);
const SilverPalaceGameTab = lazy(() =>
  import("./SilverPalaceProfileView").then((m) => ({
    default: m.SilverPalaceGameTab,
  }))
);
const SilverPalaceOverviewCard = lazy(() =>
  import("./SilverPalaceProfileView").then((m) => ({
    default: m.SilverPalaceOverviewCard,
  }))
);
function anchorFor(id: GameId): "bottom-right" | "center" {
  return id === "GenshinImpact" ? "bottom-right" : "center";
}

const EMPTY_RUNNER_LOGS: RunnerLogEvent[] = [];

const LAUNCHER_ONLY_TABS = [
  { id: "overview", label: "Overview" },
  { id: "profile", label: "Profile" },
  { id: "game_settings", label: "Game" },
] as const;

const SILVER_PALACE_TABS = [
  { id: "overview", label: "Overview" },
  { id: "profile", label: "News & events" },
  { id: "game_settings", label: "Game" },
] as const;

const GAME_DETAIL_TABS = [
  { id: "overview", label: "Overview" },
  { id: "profile", label: "Profile" },
  { id: "settings", label: "Config" },
  { id: "game_settings", label: "Game" },
] as const;

const GameSubTabPanel = memo(function GameSubTabPanel({
  tabKey,
  direction = "fade",
  children,
}: {
  tabKey: string;
  direction?: "left" | "right" | "fade";
  children: ReactNode;
}) {
  const { enableAnimations } = useVisualPrefs();
  const initialX = !enableAnimations
    ? 0
    : direction === "right"
    ? 6
    : direction === "left"
    ? -6
    : 0;

  return (
    <motion.div
      key={tabKey}
      initial={enableAnimations ? { opacity: 0, x: initialX } : false}
      animate={{ opacity: 1, x: 0 }}
      transition={
        enableAnimations
          ? { duration: 0.12, ease: gentleEase }
          : { duration: 0 }
      }
    >
      {children}
    </motion.div>
  );
});

const GameDetailLiveLogCard = memo(function GameDetailLiveLogCard({
  gameId,
  isThisRunning,
  accent,
  fallbackLogs,
}: {
  gameId: GameId;
  isThisRunning: boolean;
  accent: string;
  fallbackLogs?: RunnerLogEvent[];
}) {
  const { logs: storeLogs, seq } = useLiveLogs();
  const isLauncherOnly = Boolean(GAMES[gameId]?.launcherOnly);
  const effectiveLogs =
    seq > 0 || storeLogs.length > 0
      ? storeLogs
      : fallbackLogs ?? EMPTY_RUNNER_LOGS;

  const gameLogs = useMemo(
    () =>
      isLauncherOnly
        ? EMPTY_RUNNER_LOGS
        : effectiveLogs.filter((l) => l.game === gameId || l.game === "All"),
    [effectiveLogs, gameId, isLauncherOnly]
  );

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollRafRef = useRef<number | null>(null);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || gameLogs.length === 0) return;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop =
          scrollContainerRef.current.scrollHeight;
      }
    });
  }, [seq, gameLogs.length]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };
  }, []);

  if (isLauncherOnly || (!isThisRunning && gameLogs.length === 0)) return null;

  return (
    <section className="surface-card mt-4 rounded-2xl border border-white/[0.07] overflow-hidden">
      <div className="relative z-10 flex items-center justify-between border-b border-white/[0.06] px-5 py-3">
        <div className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--text-secondary)]">
          {isThisRunning ? (
            <PixelLoader variant="configuring" color={accent} size={14} />
          ) : (
            <Terminal className="h-3.5 w-3.5 text-[var(--text-subtle)]" />
          )}
          <span>{isThisRunning ? "Live output" : "Last session output"}</span>
        </div>
        <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
          {gameLogs.length} lines
        </span>
      </div>
      <div
        ref={scrollContainerRef}
        className="font-mono-tech max-h-[200px] overflow-y-auto px-5 py-3.5 text-[11.5px] leading-relaxed text-[var(--text-secondary)] select-text"
      >
        {gameLogs.length === 0 ? (
          <span className="text-[var(--text-subtle)]">
            Waiting for bot output...
          </span>
        ) : (
          gameLogs.slice(-80).map((entry, i) => (
            <div
              key={i}
              className={cn(
                "whitespace-pre-wrap break-words",
                entry.stream === "stderr" ? "text-[var(--tone-error)]" : ""
              )}
            >
              {entry.line}
            </div>
          ))
        )}
      </div>
    </section>
  );
});

/* ===========================
   GAME DETAIL OVERVIEW HELPERS & CARDS
=========================== */

const DETAIL_CARD_DITHER_TR_MASK =
  "radial-gradient(ellipse 85% 82% at 100% 0%, black 0%, rgba(0, 0, 0, 0.48) 44%, transparent 78%)";

const WUWA_STANDARD_5STAR_SET = new Set([
  "verina",
  "calcharo",
  "encore",
  "jianxin",
  "lingyang",
]);

interface GameResetSnapshot {
  daily: string;
  dailyLocal: string;
  weekly: string;
  weeklyLocal: string;
  regionLabel: string;
}

function getStoredOverviewRegion(): ServerRegionKey {
  try {
    const raw = localStorage.getItem("halcyon.widget.serverRegion");
    if (raw === "NA" || raw === "america") return "NA";
    if (raw === "EU" || raw === "europe") return "EU";
  } catch {
    // ignore storage access issues
  }
  return "Asia";
}

function computeGameDetailReset(
  gameId: GameId,
  opts: {
    wuwaRegion?: string | null;
    fgoRegion?: string | null;
    arknightsServer?: string | null;
    endfieldServer?: string | null;
  },
  nowMs: number
): GameResetSnapshot {
  const storedRegion = getStoredOverviewRegion();
  let offsetHours =
    storedRegion === "NA" ? -5 : storedRegion === "EU" ? 1 : 8;
  let resetHour = 4;
  let regionLabel =
    storedRegion === "NA"
      ? "America · UTC-5"
      : storedRegion === "EU"
      ? "Europe · UTC+1"
      : "Asia · UTC+8";

  if (gameId === "Arknights") {
    const s = (opts.arknightsServer ?? "").toLowerCase();
    if (s.includes("jp") || s.includes("kr")) {
      offsetHours = 9;
      regionLabel = "JP/KR · UTC+9";
    } else if (s.includes("cn") || s.includes("bili")) {
      offsetHours = 8;
      regionLabel = "CN · UTC+8";
    } else {
      offsetHours = -7;
      regionLabel = "Global · UTC-7";
    }
    resetHour = 4;
  } else if (gameId === "Nikke") {
    offsetHours = 9;
    resetHour = 5;
    regionLabel = "Global · UTC+9";
  } else if (gameId === "Morimens") {
    offsetHours = 8;
    resetHour = 4;
    regionLabel = "Global · UTC+8";
  } else if (gameId === "WutheringWaves") {
    const norm = (opts.wuwaRegion ?? "").trim().toLowerCase();
    if (norm === "america" || norm === "na" || norm === "us") {
      offsetHours = -5;
      regionLabel = "America · UTC-5";
    } else if (norm === "europe" || norm === "eu") {
      offsetHours = 1;
      regionLabel = "Europe · UTC+1";
    } else if (norm === "asia" || norm === "sea" || norm === "hmt") {
      offsetHours = 8;
      regionLabel = `${opts.wuwaRegion?.trim() || "Asia"} · UTC+8`;
    }
    resetHour = 4;
  } else if (gameId === "FateGrandOrder") {
    const norm = (opts.fgoRegion ?? "").trim().toUpperCase();
    if (norm === "JP") {
      offsetHours = 9;
      regionLabel = "JP · UTC+9";
    } else if (norm === "CN" || norm === "TW") {
      offsetHours = 8;
      regionLabel = `${norm} · UTC+8`;
    } else if (norm === "KR") {
      offsetHours = 9;
      regionLabel = "KR · UTC+9";
    } else if (norm === "NA") {
      offsetHours = 0;
      regionLabel = "NA · UTC+0";
    } else if (storedRegion === "Asia") {
      offsetHours = 9;
      regionLabel = "JP · UTC+9";
    } else {
      offsetHours = 0;
      regionLabel = "NA · UTC+0";
    }
    resetHour = 4;
  } else if (gameId === "SilverPalace") {
    if (storedRegion === "NA") {
      offsetHours = -5;
      regionLabel = "Americas · UTC-5 (provisional)";
    } else if (storedRegion === "EU") {
      offsetHours = 1;
      regionLabel = "Europe · UTC+1 (provisional)";
    } else {
      offsetHours = 8;
      regionLabel = "Asia / HK·MO·TW · UTC+8";
    }
    resetHour = 4;
  } else if (gameId === "Endfield" && opts.endfieldServer) {
    const low = opts.endfieldServer.toLowerCase();
    if (low.includes("america") || low.includes("na") || low.includes("us")) {
      offsetHours = -5;
      regionLabel = "America · UTC-5";
    } else if (low.includes("eu")) {
      offsetHours = 1;
      regionLabel = "Europe · UTC+1";
    } else if (low.includes("asia") || low.includes("tw") || low.includes("hk")) {
      offsetHours = 8;
      regionLabel = "Asia · UTC+8";
    }
  }

  const offsetMs = offsetHours * 3600 * 1000;
  const serverNow = new Date(nowMs + offsetMs);

  const nextDaily = new Date(serverNow);
  nextDaily.setUTCHours(resetHour, 0, 0, 0);
  if (nextDaily.getTime() <= serverNow.getTime()) {
    nextDaily.setUTCDate(nextDaily.getUTCDate() + 1);
  }
  const dailyDiffSec = Math.max(
    0,
    Math.floor((nextDaily.getTime() - serverNow.getTime()) / 1000)
  );
  const dailyUtcDate = new Date(nextDaily.getTime() - offsetMs);

  const nextWeekly = new Date(nextDaily);
  const dow = nextWeekly.getUTCDay();
  const daysToMon = (8 - dow) % 7;
  if (daysToMon > 0) {
    nextWeekly.setUTCDate(nextWeekly.getUTCDate() + daysToMon);
  }
  const weeklyDiffSec = Math.max(
    0,
    Math.floor((nextWeekly.getTime() - serverNow.getTime()) / 1000)
  );
  const weeklyUtcDate = new Date(nextWeekly.getTime() - offsetMs);

  const h = Math.floor(dailyDiffSec / 3600);
  const m = Math.floor((dailyDiffSec % 3600) / 60);
  const s = dailyDiffSec % 60;
  const daily = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;

  const wDays = Math.floor(weeklyDiffSec / 86400);
  const wHours = Math.floor((weeklyDiffSec % 86400) / 3600);
  const weekly = wDays > 0 ? `${wDays}d ${wHours}h` : `${wHours}h`;

  const dailyLocal = dailyUtcDate.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  const weeklyLocal = `${weeklyUtcDate.toLocaleDateString(undefined, {
    weekday: "short",
  })} ${weeklyUtcDate.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  })}`;

  return { daily, dailyLocal, weekly, weeklyLocal, regionLabel };
}

function getWuwaFeaturedBannerInfo(summary: WuwaConveneSummary | null): {
  banner: WuwaConveneBanner;
  guaranteed: boolean;
  guaranteeLabel: string;
} | null {
  if (!summary || summary.banners.length === 0) return null;
  const featured =
    summary.banners.find((b) => b.pool_type === 1 && b.total_pulls > 0) ??
    summary.banners.find((b) => b.pool_type === 1) ??
    summary.banners.find((b) => b.total_pulls > 0) ??
    summary.banners[0];
  if (!featured) return null;
  if (featured.pool_type === 2) {
    return { banner: featured, guaranteed: true, guaranteeLabel: "Guaranteed" };
  }
  const latestFive = featured.five_stars?.[0];
  const lostLast = Boolean(
    latestFive && WUWA_STANDARD_5STAR_SET.has(latestFive.name.trim().toLowerCase())
  );
  return {
    banner: featured,
    guaranteed: lostLast,
    guaranteeLabel: lostLast ? "Guaranteed" : "50/50",
  };
}

const GameHeroResetReadout = memo(function GameHeroResetReadout({
  gameId,
  wuwaRegion,
  fgoRegion,
  arknightsServer,
  endfieldServer,
}: {
  gameId: GameId;
  wuwaRegion?: string | null;
  fgoRegion?: string | null;
  arknightsServer?: string | null;
  endfieldServer?: string | null;
}) {
  const nowMs = useLiveSecondClock(true);
  const reset = computeGameDetailReset(
    gameId,
    { wuwaRegion, fgoRegion, arknightsServer, endfieldServer },
    nowMs
  );

  return (
    <div
      className="flex flex-col gap-0.5"
      title={`${reset.regionLabel} · Daily reset at ${reset.dailyLocal} local · Weekly reset in ${reset.weekly} (${reset.weeklyLocal})`}
    >
      <span className="text-[11px] font-medium tracking-[0.02em] text-[var(--text-subtle)]">
        Daily reset
      </span>
      <span className="tabular-nums-ui text-[13px] font-medium text-[var(--text-primary)]">
        <RollingCounter value={reset.daily} />
      </span>
    </div>
  );
});

const STORAGE_OVERVIEW_CONNECT_DISMISSED = "halcyon.overviewConnectDismissed.v1";

function loadDismissedOverviewConnect(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_OVERVIEW_CONNECT_DISMISSED);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((v): v is string => typeof v === "string"))
      : new Set();
  } catch {
    return new Set();
  }
}

function saveDismissedOverviewConnect(next: Set<string>) {
  try {
    localStorage.setItem(
      STORAGE_OVERVIEW_CONNECT_DISMISSED,
      JSON.stringify(Array.from(next))
    );
  } catch {
    // ignore storage quota errors
  }
}

interface OverviewConnectMeta {
  serviceName: string;
  title: string;
  subtitle: string;
  browserProvider?: AccountLoginProvider;
}

const OVERVIEW_CONNECT_META: Partial<Record<GameId, OverviewConnectMeta>> = {
  GenshinImpact: {
    serviceName: "HoYoLAB",
    title: "Connect HoYoLAB for live notes",
    subtitle: "Original Resin, commissions, expeditions, Realm Currency, and daily check-in.",
    browserProvider: "hoyolab",
  },
  StarRail: {
    serviceName: "HoYoLAB",
    title: "Connect HoYoLAB for live notes",
    subtitle: "Trailblaze Power, Daily Training, Assignments, and daily check-in.",
    browserProvider: "hoyolab",
  },
  ZenlessZoneZero: {
    serviceName: "HoYoLAB",
    title: "Connect HoYoLAB for live notes",
    subtitle: "Battery Charge, Engagement, Video Store, Scratch Card, and daily check-in.",
    browserProvider: "hoyolab",
  },
  Endfield: {
    serviceName: "SKPort",
    title: "Connect SKPort for live notes",
    subtitle: "Sanity, Daily Activity, Protocol Pass, and daily attendance rewards.",
    browserProvider: "skport",
  },
  Arknights: {
    serviceName: "Yostar Passport",
    title: "Connect Yostar Passport for live notes",
    subtitle: "Sanity recovery, Recruitment slots, RIIC Base drones, and Orundum.",
  },
  Nikke: {
    serviceName: "BlaBlaLink",
    title: "Connect BlaBlaLink for live stats",
    subtitle: "Outpost Defense, Synchro Device, Campaign progress, and Nikke roster.",
    browserProvider: "blablalink",
  },
};

const GameOverviewConnectBanner = memo(function GameOverviewConnectBanner({
  gameId,
  onDirectConnect,
  onOpenSettings,
}: {
  gameId: GameId;
  onDirectConnect?: (capturedValue: string) => Promise<void>;
  onOpenSettings?: () => void;
}) {
  const { enableAnimations } = useVisualPrefs();
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() =>
    loadDismissedOverviewConnect()
  );
  const [signingIn, setSigningIn] = useState(false);

  const info = OVERVIEW_CONNECT_META[gameId];
  const visible = Boolean(info && !dismissedIds.has(gameId));
  const accent = GAMES[gameId].accent;
  const canDirectSignIn =
    isTauriEnv() && Boolean(info?.browserProvider) && Boolean(onDirectConnect);

  const handleDismiss = () => {
    const next = new Set(dismissedIds);
    next.add(gameId);
    setDismissedIds(next);
    saveDismissedOverviewConnect(next);
  };

  const handleDirectSignIn = async () => {
    if (!info?.browserProvider || !onDirectConnect) return;
    setSigningIn(true);
    try {
      const captured = await openAccountLogin(info.browserProvider);
      await onDirectConnect(captured);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.toLowerCase().includes("cancelled")) {
        halcyonToast.error(`Could not sign in to ${info.serviceName}`, {
          category: "Integrations",
          description: msg,
        });
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleCancel = async () => {
    try {
      await cancelAccountLogin();
    } catch {
      // ignore
    }
  };

  return (
    <AnimatePresence initial={false}>
      {visible && info && (
        <motion.section
          key={`connect-banner-${gameId}`}
          initial={enableAnimations ? { opacity: 0, y: 4 } : false}
          animate={{ opacity: 1, y: 0 }}
          exit={
            enableAnimations
              ? { opacity: 0, height: 0, marginTop: 0, paddingTop: 0, paddingBottom: 0 }
              : { opacity: 0 }
          }
          transition={
            enableAnimations ? { duration: 0.2, ease: gentleEase } : instantTransition
          }
          className="surface-card mt-4 overflow-hidden rounded-2xl border border-white/[0.07] px-5 py-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: accent }}
              />
              <div className="min-w-0">
                <div className="text-[13px] font-medium leading-snug text-[var(--text-primary)] truncate">
                  {info.title}
                </div>
                <p className="m-0 text-[12px] leading-snug text-[var(--text-muted)] truncate">
                  {info.subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {canDirectSignIn ? (
                signingIn ? (
                  <>
                    <div
                      style={{
                        borderColor: `${accent}55`,
                        backgroundColor: `${accent}12`,
                      }}
                      className="inline-flex h-8 items-center gap-2 rounded-lg border px-3 text-[12px] font-medium text-[var(--text-primary)]"
                    >
                      <PixelLoader variant="thinking" color={accent} size={12} />
                      <span>Waiting...</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleCancel}
                      className="btn-press inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.07] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                    >
                      <X className="h-3 w-3" />
                      <span>Cancel</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleDirectSignIn}
                      className="btn-press btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)]"
                    >
                      <LogIn className="h-3.5 w-3.5" />
                      <span>Sign in to {info.serviceName}</span>
                    </button>
                    {onOpenSettings && (
                      <button
                        type="button"
                        onClick={onOpenSettings}
                        className="btn-press inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.07] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      >
                        <span>Manual setup</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    )}
                  </>
                )
              ) : (
                onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="btn-press btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)]"
                  >
                    <span>Connect {info.serviceName}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                )
              )}

              <button
                type="button"
                onClick={handleDismiss}
                title="Dismiss"
                aria-label={`Dismiss ${info.serviceName} prompt`}
                className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-subtle)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
});

const GameOverviewPulseCard = memo(function GameOverviewPulseCard({
  gameId,
  probe,
  activeTarget,
  fgoStatus,
  fgoProfile,
  wuwaStatus,
  wuwaProfile,
  wuwaConvene,
  morimensStatus,
  morimensProfile,
  onOpenProfile,
  onOpenConfig,
  onOpenGame,
  onOpenSettings,
}: {
  gameId: "FateGrandOrder" | "WutheringWaves" | "Morimens";
  probe: GameProbe | undefined;
  activeTarget: string | null;
  fgoStatus?: FgoStatus | null;
  fgoProfile?: FgoNotesResponse | null;
  wuwaStatus?: WuwaStatus | null;
  wuwaProfile?: WuwaProfile | null;
  wuwaConvene?: WuwaConveneSummary | null;
  morimensStatus?: MorimensStatus | null;
  morimensProfile?: MorimensNotesResponse | null;
  onOpenProfile: () => void;
  onOpenConfig: () => void;
  onOpenGame: () => void;
  onOpenSettings?: () => void;
}) {
  const meta = GAMES[gameId];

  if (gameId === "FateGrandOrder") {
    const fp = fgoProfile?.profile ?? null;
    const acc = fp?.account ?? fgoStatus?.account ?? null;
    const linked = Boolean(fgoProfile?.connected || fgoStatus?.connected) && Boolean(acc);
    const ap = fp?.ap ?? null;
    const apPct =
      ap && ap.max_ap > 0
        ? Math.min(100, Math.round((ap.current_ap / ap.max_ap) * 100))
        : 0;
    const activeEventCount = fp
      ? fp.active_events.length + fp.active_campaigns.length
      : 0;
    const weeklyMissionCount = fp?.weekly_missions?.missions.length ?? 0;
    const leadEventName =
      fp?.active_events[0]?.name ?? fp?.active_campaigns[0]?.name ?? null;
    const gateClasses = fp?.daily_gate?.ember_classes?.length
      ? fp.daily_gate.ember_classes.join(" · ")
      : "Daily Ember & Training Grounds";

    return (
      <section className="mt-4">
        <div className="surface-card-lifted relative overflow-hidden rounded-2xl border border-white/[0.07] grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background: `radial-gradient(ellipse 52% 92% at 4% 0%, ${meta.accent}16, transparent 68%)`,
            }}
          />
          <ProfileDitherOverlay
            className="right-0 top-0 h-20 w-44 max-w-[45%] opacity-[0.20]"
            style={{
              maskImage: DETAIL_CARD_DITHER_TR_MASK,
              WebkitMaskImage: DETAIL_CARD_DITHER_TR_MASK,
              backgroundPosition: "88px 44px",
            }}
          />

          {/* Left hero metric stage (lg:col-span-5) */}
          <div className="relative z-10 lg:col-span-5 flex flex-col justify-between px-5 py-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-muted)]">
                  <GameEnergyIcon
                    gameId="FateGrandOrder"
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: meta.accent }}
                  />
                  <span>
                    {linked && acc ? `Master · ${acc.region}` : "Chaldea Master"}
                  </span>
                </span>
                {linked && acc?.formatted_friend_code ? (
                  <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                    ID {formatMaskedUid(acc.formatted_friend_code)}
                  </span>
                ) : (
                  <span className="text-[11px] text-[var(--text-subtle)]">
                    Rayshift &amp; Atlas
                  </span>
                )}
              </div>

              {linked && acc ? (
                <>
                  <div className="mt-2 flex items-baseline gap-2 min-w-0">
                    <div className="tabular-nums-ui flex items-baseline gap-2 min-w-0">
                      <span className="text-[26px] font-semibold leading-none tracking-[-0.03em] text-[var(--text-primary)] shrink-0">
                        Lv. {acc.master_level}
                      </span>
                      <span className="text-[13px] font-medium text-[var(--text-muted)] truncate">
                        {acc.master_name || "Master"}
                      </span>
                    </div>
                  </div>

                  {ap && ap.max_ap > 0 ? (
                    <div className="mt-3">
                      <div className="mb-1 flex items-center justify-between text-[11px]">
                        <span className="tabular-nums-ui text-[var(--text-secondary)]">
                          AP {ap.current_ap} / {ap.max_ap}
                        </span>
                        <span className="tabular-nums-ui text-[var(--text-subtle)]">
                          {ap.is_capped || ap.secs_until_full <= 0
                            ? "Full"
                            : `Full in ${formatEtaShort(ap.secs_until_full)}`}
                        </span>
                      </div>
                      <DotMatrixBar
                        percent={apPct}
                        color={meta.accent}
                        size="sm"
                        mode="liquid"
                        ticks={[25, 50, 75]}
                        ariaLabel={`AP ${ap.current_ap} of ${ap.max_ap}`}
                      />
                    </div>
                  ) : (
                    <p className="mt-2 text-[12px] leading-relaxed text-[var(--text-muted)]">
                      {fp?.daily_gate
                        ? `${fp.daily_gate.day_name} Chaldea Gate: ${fp.daily_gate.training_class}`
                        : "Friend code linked — refresh Support Lists in Profile."}
                    </p>
                  )}

                  {fp && (
                    <div className="mt-3.5 grid grid-cols-2 divide-x divide-white/[0.06] border-y border-white/[0.05] py-2.5">
                      <div className="min-w-0 pr-3">
                        <div className="text-[10.5px] font-medium leading-none text-[var(--text-subtle)] truncate">
                          AP cap
                        </div>
                        <div
                          className={cn(
                            "tabular-nums-ui mt-1.5 text-[12.5px] font-medium leading-tight truncate",
                            ap && (ap.is_capped || ap.secs_until_full <= 0)
                              ? "text-[var(--tone-warning)]"
                              : "text-[var(--text-primary)]"
                          )}
                        >
                          {ap && ap.max_ap > 0
                            ? ap.is_capped || ap.secs_until_full <= 0
                              ? `${ap.max_ap} · Full`
                              : `${ap.max_ap} max`
                            : "—"}
                        </div>
                      </div>
                      <div className="min-w-0 pl-3.5">
                        <div className="text-[10.5px] font-medium leading-none text-[var(--text-subtle)] truncate">
                          Weekly Missions
                        </div>
                        <div className="tabular-nums-ui mt-1.5 text-[12.5px] font-medium leading-tight text-[var(--text-primary)] truncate">
                          {weeklyMissionCount > 0
                            ? fp.weekly_missions && fp.weekly_missions.ends_in_secs > 0
                              ? `${weeklyMissionCount} · ${formatEtaShort(fp.weekly_missions.ends_in_secs)}`
                              : `${weeklyMissionCount} active`
                            : "—"}
                        </div>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="mt-2 text-[16px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                    Link your Friend Code
                  </div>
                  <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-muted)]">
                    Connect Rayshift &amp; Atlas Academy to track Master level, AP, active events, and Chaldea Gate schedules.
                  </p>
                </>
              )}
            </div>

            <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-white/[0.05] pt-2.5 text-[11.5px]">
              <span className="tabular-nums-ui text-[var(--text-subtle)] truncate">
                {linked && acc
                  ? acc.rayshift_synced
                    ? "Rayshift · Atlas Academy"
                    : "Atlas Academy"
                  : "Rayshift · Atlas Academy"}
              </span>
              <button
                type="button"
                onClick={onOpenProfile}
                className="btn-press group inline-flex shrink-0 items-center gap-1 font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
                style={!linked ? { color: meta.accent } : undefined}
              >
                <span>Open Profile</span>
                <ChevronRight className="h-3 w-3 text-[var(--text-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]" />
              </button>
            </div>
          </div>

          {/* Right hairline status rows (lg:col-span-7) */}
          <div className="relative z-10 lg:col-span-7 flex flex-col justify-center divide-y divide-white/[0.05]">
            <div className="flex items-center justify-between gap-3 px-5 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    fp?.daily_gate
                      ? "bg-[var(--tone-success)]"
                      : "bg-[var(--text-subtle)]/40"
                  )}
                />
                <div className="min-w-0">
                  <div className="text-[12px] font-medium leading-tight text-[var(--text-secondary)]">
                    Chaldea Gate today
                  </div>
                  <div className="mt-0.5 text-[10.5px] leading-tight text-[var(--text-subtle)] truncate">
                    {gateClasses}
                  </div>
                </div>
              </div>
              <span className="tabular-nums-ui shrink-0 text-[12.5px] font-medium text-[var(--text-primary)]">
                {fp?.daily_gate
                  ? `${fp.daily_gate.day_name} · ${fp.daily_gate.training_class}`
                  : "—"}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 px-5 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    activeEventCount > 0
                      ? "bg-[var(--tone-success)]"
                      : "bg-[var(--text-subtle)]/40"
                  )}
                />
                <div className="min-w-0">
                  <div className="text-[12px] font-medium leading-tight text-[var(--text-secondary)]">
                    Events &amp; Master Missions
                  </div>
                  <div className="mt-0.5 text-[10.5px] leading-tight text-[var(--text-subtle)] truncate">
                    {leadEventName
                      ? leadEventName
                      : weeklyMissionCount > 0
                        ? `${weeklyMissionCount} weekly Master Missions active`
                        : "Connect profile to sync live Chaldea events"}
                  </div>
                </div>
              </div>
              <span
                className={cn(
                  "tabular-nums-ui shrink-0 text-[12.5px] font-medium",
                  activeEventCount > 0
                    ? "text-[var(--text-primary)]"
                    : "text-[var(--text-muted)]"
                )}
              >
                {fp
                  ? `${activeEventCount} live${weeklyMissionCount > 0 ? ` · ${weeklyMissionCount} MM` : ""}`
                  : "—"}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 px-5 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    probe?.bot_detected
                      ? "bg-[var(--tone-success)]"
                      : "bg-[var(--tone-warning)]"
                  )}
                />
                <div className="min-w-0">
                  <div className="text-[12px] font-medium leading-tight text-[var(--text-secondary)]">
                    MaaFgo automation
                  </div>
                  <div className="mt-0.5 text-[10.5px] leading-tight text-[var(--text-subtle)] truncate">
                    {activeTarget
                      ? `Target: ${activeTarget}`
                      : probe?.bot_detected
                        ? "Ready for scheduled or one-click farming"
                        : "Install in Settings → Games & Paths"}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={cn(
                    "text-[12px] font-medium",
                    probe?.bot_detected
                      ? "text-[var(--tone-success)]"
                      : "text-[var(--tone-warning)]"
                  )}
                >
                  {probe?.bot_detected ? "Detected" : "Not installed"}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    probe?.bot_detected ? onOpenConfig() : onOpenSettings?.()
                  }
                  className="btn-press rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)]"
                >
                  {probe?.bot_detected ? "Config" : "Install"}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 px-5 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    fp && fp.decks.length > 0
                      ? "bg-[var(--tone-success)]"
                      : "bg-[var(--text-subtle)]/40"
                  )}
                />
                <div className="min-w-0">
                  <div className="text-[12px] font-medium leading-tight text-[var(--text-secondary)]">
                    Support lists
                  </div>
                  <div className="mt-0.5 text-[10.5px] leading-tight text-[var(--text-subtle)] truncate">
                    {fp
                      ? `${fp.decks.length} synced ${fp.decks.length === 1 ? "deck" : "decks"} · ${fp.servant_count_in_region.toLocaleString()} Servants indexed`
                      : "Inspect Rayshift support decks & Servant dossiers"}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenProfile}
                className="btn-press group inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <span>{linked ? "Inspect" : "Connect"}</span>
                <ChevronRight className="h-3 w-3 text-[var(--text-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]" />
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (gameId === "WutheringWaves") {
    const featured = getWuwaFeaturedBannerInfo(wuwaConvene ?? null);
    const hasPulls = Boolean(featured && (wuwaConvene?.total_pulls ?? 0) > 0);
    const hard = featured ? Math.max(1, featured.banner.hard_pity || 80) : 80;
    const pity = featured?.banner.pity_5 ?? 0;
    const pct = Math.min(100, Math.round((pity / hard) * 100));
    const softPct = Math.min(98, Math.round((65 / hard) * 100));
    const liveWp = wuwaProfile?.connected
      ? computeWuwaWaveplatesLive(wuwaProfile)
      : null;
    const wpPct = liveWp
      ? Math.min(100, Math.round((liveWp.cur / Math.max(1, liveWp.max)) * 100))
      : 0;
    const accountLinked = Boolean(wuwaProfile?.connected || wuwaStatus?.connected);
    const roverName = wuwaProfile?.name || wuwaStatus?.name || null;
    const roverLevel = wuwaProfile?.level ?? wuwaStatus?.level ?? null;
    const roverRegion = wuwaProfile?.region || wuwaStatus?.region || null;
    const activityMax = wuwaProfile?.max_activity_points || 100;
    const activityCur = wuwaProfile?.activity_points ?? 0;
    const activityPct = Math.min(100, Math.round((activityCur / Math.max(1, activityMax)) * 100));
    const activityDone = Boolean(wuwaProfile?.connected && activityCur >= activityMax);

    return (
      <section className="mt-4">
        <div className="surface-card-lifted relative overflow-hidden rounded-2xl border border-white/[0.07] grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background: `radial-gradient(ellipse 52% 92% at 4% 0%, ${meta.accent}16, transparent 68%)`,
            }}
          />
          <ProfileDitherOverlay
            className="right-0 top-0 h-20 w-44 max-w-[45%] opacity-[0.20]"
            style={{
              maskImage: DETAIL_CARD_DITHER_TR_MASK,
              WebkitMaskImage: DETAIL_CARD_DITHER_TR_MASK,
              backgroundPosition: "136px 28px",
            }}
          />

          {/* Left hero metric stage (lg:col-span-5) */}
          <div className="relative z-10 lg:col-span-5 flex flex-col justify-between px-5 py-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-muted)] truncate">
                  <Sparkles
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: meta.accent }}
                  />
                  <span className="truncate">
                    {hasPulls && featured
                      ? featured.banner.name || "Featured Resonator"
                      : accountLinked && roverLevel
                        ? "Solaris Rover"
                        : "Convene pity"}
                  </span>
                </span>
                {hasPulls && featured ? (
                  <span
                    className={cn(
                      "text-[11px] font-medium shrink-0",
                      featured.guaranteed
                        ? "text-[var(--tone-success)]"
                        : "text-[var(--text-muted)]"
                    )}
                  >
                    {featured.guaranteeLabel}
                  </span>
                ) : roverLevel ? (
                  <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)] shrink-0">
                    {roverRegion || "Kuro Pass"}
                  </span>
                ) : (
                  <span className="text-[11px] text-[var(--text-subtle)] shrink-0">
                    80 hard pity
                  </span>
                )}
              </div>

              {hasPulls && featured ? (
                <>
                  <div className="tabular-nums-ui mt-2 flex items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-1.5">
                      <span
                        className={cn(
                          "text-[26px] font-semibold leading-none tracking-[-0.03em]",
                          pity >= 65
                            ? "text-[var(--tone-warning)]"
                            : "text-[var(--text-primary)]"
                        )}
                      >
                        {pity}
                      </span>
                      <span className="text-[13px] font-medium text-[var(--text-subtle)]">
                        / {hard} 5★
                      </span>
                    </div>
                    <span className="text-[11px] text-[var(--text-subtle)]">
                      4★ {featured.banner.pity_4}/10
                    </span>
                  </div>

                  <DotMatrixBar
                    percent={pct}
                    color={pity >= 65 ? "#d6b46a" : meta.accent}
                    size="sm"
                    mode="dither"
                    ticks={[softPct]}
                    className="mt-3"
                    ariaLabel={`Convene pity ${pity} of ${hard}`}
                  />

                  <div className="mt-3.5 grid grid-cols-2 divide-x divide-white/[0.06] border-y border-white/[0.05] py-2.5">
                    <div className="min-w-0 pr-3">
                      <div className="text-[10.5px] font-medium leading-none text-[var(--text-subtle)] truncate">
                        Total pulls
                      </div>
                      <div className="tabular-nums-ui mt-1.5 text-[12.5px] font-medium leading-tight text-[var(--text-primary)] truncate">
                        {wuwaConvene!.total_pulls.toLocaleString()}
                      </div>
                    </div>
                    <div className="min-w-0 pl-3.5">
                      <div className="text-[10.5px] font-medium leading-none text-[var(--text-subtle)] truncate">
                        Avg 5★ pity
                      </div>
                      <div className="tabular-nums-ui mt-1.5 text-[12.5px] font-medium leading-tight text-[var(--text-primary)] truncate">
                        {featured.banner.avg_pity_5 != null && featured.banner.avg_pity_5 > 0
                          ? featured.banner.avg_pity_5.toFixed(1)
                          : "—"}
                      </div>
                    </div>
                  </div>
                </>
              ) : accountLinked && roverLevel ? (
                <>
                  <div className="tabular-nums-ui mt-2 flex items-baseline gap-2 min-w-0">
                    <span className="text-[26px] font-semibold leading-none tracking-[-0.03em] text-[var(--text-primary)] shrink-0">
                      Union Lv. {roverLevel}
                    </span>
                    {roverName && (
                      <span className="text-[13px] font-medium text-[var(--text-muted)] truncate">
                        {roverName}
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-[12px] leading-relaxed text-[var(--text-muted)]">
                    {wuwaProfile?.world_level
                      ? `SOL3 Phase ${wuwaProfile.world_level} · Import Convene logs in Profile to track 5★ pity.`
                      : "Import your local Convene log in Profile to track live 5★ pity and 50/50 status."}
                  </p>
                </>
              ) : (
                <>
                  <div className="mt-2 text-[16px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                    No Convene history imported yet
                  </div>
                  <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-muted)]">
                    Import from your local Wuthering Waves log or connect Kuro Pass in Profile for live Waveplates and pity.
                  </p>
                </>
              )}
            </div>

            <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-white/[0.05] pt-2.5 text-[11.5px]">
              <span className="tabular-nums-ui text-[var(--text-subtle)] truncate">
                {hasPulls && featured
                  ? `${wuwaConvene!.total_pulls.toLocaleString()} pulls tracked${
                      featured.banner.avg_pity_5 != null && featured.banner.avg_pity_5 > 0
                        ? ` · Avg ${featured.banner.avg_pity_5.toFixed(1)}`
                        : ""
                    }`
                  : wuwaProfile?.connected
                    ? `${wuwaProfile.character_count} Resonators · ${wuwaProfile.active_days}d active`
                    : "Local log import · Kuro Pass"}
              </span>
              <button
                type="button"
                onClick={onOpenProfile}
                className="btn-press group inline-flex shrink-0 items-center gap-1 font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
                style={!hasPulls && !accountLinked ? { color: meta.accent } : undefined}
              >
                <span>Open Profile</span>
                <ChevronRight className="h-3 w-3 text-[var(--text-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]" />
              </button>
            </div>
          </div>

          {/* Right hairline status rows (lg:col-span-7) */}
          <div className="relative z-10 lg:col-span-7 flex flex-col justify-center divide-y divide-white/[0.05]">
            <div className="flex items-center justify-between gap-3 px-5 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <GameEnergyIcon
                  gameId="WutheringWaves"
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: meta.accent }}
                />
                <div className="min-w-0">
                  <div className="text-[12px] font-medium leading-tight text-[var(--text-secondary)]">
                    Waveplates
                  </div>
                  <div className="mt-0.5 text-[10.5px] leading-tight text-[var(--text-subtle)] truncate">
                    {liveWp
                      ? liveWp.recoverySec <= 0
                        ? "Capped — ready to spend"
                        : `Full in ${formatEtaShort(liveWp.recoverySec)}`
                      : "Connect Kuro Pass in Profile"}
                  </div>
                </div>
              </div>
              {liveWp ? (
                <div className="flex items-center gap-2.5 shrink-0">
                  <DotMatrixBar
                    percent={wpPct}
                    color={liveWp.cur >= 200 ? "#d6b46a" : meta.accent}
                    size="xs"
                    mode="liquid"
                    className="hidden sm:block w-12"
                    ariaLabel={`Waveplates ${liveWp.cur} of ${liveWp.max}`}
                  />
                  <span
                    className={cn(
                      "tabular-nums-ui text-[12.5px] font-medium min-w-[54px] text-right",
                      liveWp.cur >= 200
                        ? "text-[var(--tone-warning)]"
                        : "text-[var(--text-primary)]"
                    )}
                  >
                    {liveWp.cur} / {liveWp.max}
                    {wuwaProfile && wuwaProfile.stored_waveplates > 0
                      ? ` +${wuwaProfile.stored_waveplates}`
                      : ""}
                  </span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onOpenProfile}
                  className="btn-press rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)] shrink-0"
                >
                  Connect
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 px-5 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    activityDone
                      ? "bg-[var(--tone-success)]"
                      : activityCur > 0
                        ? "bg-[var(--tone-warning)]/85"
                        : "bg-[var(--text-subtle)]/40"
                  )}
                />
                <div className="min-w-0">
                  <div className="text-[12px] font-medium leading-tight text-[var(--text-secondary)]">
                    Daily activity
                  </div>
                  <div className="mt-0.5 text-[10.5px] leading-tight text-[var(--text-subtle)] truncate">
                    {wuwaProfile?.connected
                      ? wuwaProfile.weekly_challenge_left > 0
                        ? `${wuwaProfile.weekly_challenge_left} weekly bosses remaining`
                        : "Weekly challenges cleared"
                      : "Daily Guidebook & weekly boss attempts"}
                  </div>
                </div>
              </div>
              {wuwaProfile?.connected ? (
                <div className="flex items-center gap-2.5 shrink-0">
                  <DotMatrixBar
                    percent={activityPct}
                    color={activityDone ? "var(--tone-success)" : meta.accent}
                    size="xs"
                    className="hidden sm:block w-12"
                    ariaLabel={`Daily activity ${activityCur} of ${activityMax}`}
                  />
                  <span
                    className={cn(
                      "tabular-nums-ui text-[12.5px] font-medium min-w-[54px] text-right",
                      activityDone
                        ? "text-[var(--tone-success)]"
                        : "text-[var(--text-primary)]"
                    )}
                  >
                    {activityCur} / {activityMax}
                  </span>
                </div>
              ) : (
                <span className="tabular-nums-ui text-[12.5px] font-medium text-[var(--text-muted)] shrink-0">
                  —
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 px-5 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    accountLinked
                      ? "bg-[var(--tone-success)]"
                      : "bg-[var(--text-subtle)]/40"
                  )}
                />
                <div className="min-w-0">
                  <div className="text-[12px] font-medium leading-tight text-[var(--text-secondary)]">
                    Rover &amp; server
                  </div>
                  <div className="mt-0.5 text-[10.5px] leading-tight text-[var(--text-subtle)] truncate">
                    {accountLinked
                      ? [
                          roverName || "Rover",
                          roverLevel ? `Union Lv. ${roverLevel}` : null,
                          wuwaProfile?.world_level ? `SOL3 ${wuwaProfile.world_level}` : null,
                          roverRegion || null,
                        ]
                          .filter(Boolean)
                          .join(" · ")
                      : "Link Kuro account for live Waveplates & stats"}
                  </div>
                </div>
              </div>
              <span
                className={cn(
                  "tabular-nums-ui shrink-0 text-[12.5px] font-medium",
                  accountLinked
                    ? "text-[var(--text-primary)]"
                    : "text-[var(--text-muted)]"
                )}
              >
                {wuwaProfile?.character_count
                  ? `${wuwaProfile.character_count} Resonators`
                  : accountLinked
                    ? "Linked"
                    : "—"}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 px-5 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    probe?.game_detected
                      ? "bg-[var(--tone-success)]"
                      : "bg-[var(--tone-warning)]"
                  )}
                />
                <div className="min-w-0">
                  <div className="text-[12px] font-medium leading-tight text-[var(--text-secondary)]">
                    Game launcher
                  </div>
                  <div className="mt-0.5 text-[10.5px] leading-tight text-[var(--text-subtle)] truncate">
                    {probe?.game_detected
                      ? "Wuthering Waves executable detected"
                      : "Set Wuthering Waves.exe path in Game tab"}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenGame}
                className="btn-press group inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <span
                  className={
                    probe?.game_detected
                      ? "text-[var(--tone-success)]"
                      : "text-[var(--tone-warning)]"
                  }
                >
                  {probe?.game_detected ? "Ready" : "Set path"}
                </span>
                <ChevronRight className="h-3 w-3 text-[var(--text-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]" />
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // Morimens
  const mp = morimensProfile?.profile ?? null;
  const linked = Boolean(morimensProfile?.connected && mp);
  const savedKeepers = morimensStatus?.accounts?.length ?? (linked ? 1 : 0);
  const rosterCount = mp ? Math.max(mp.collection_count, mp.teams.length) : 0;
  const dZone = mp?.challenges?.[0] ?? null;
  const leadStory = mp?.story?.[0] ?? null;
  const currentPeriodLabel =
    dZone?.period != null ? `Period ${dZone.period}` : null;
  const rawLatestLabel = dZone?.latest_label?.trim() || "";
  const latestMatchesCurrentPeriod =
    dZone?.period != null &&
    rawLatestLabel.replace(/[#\s]+/g, "").toLowerCase() ===
      `period${dZone.period}`;
  const latestClearPart = rawLatestLabel
    ? latestMatchesCurrentPeriod
      ? dZone?.latest_stages != null
        ? `${dZone.latest_stages} stages`
        : null
      : `Last clear ${rawLatestLabel}`
    : dZone?.latest_stages != null
      ? `${dZone.latest_stages} stages`
      : null;
  const dZoneSub = dZone
    ? [
        currentPeriodLabel,
        latestClearPart,
        dZone.ends_in > 0 ? `Ends in ${formatEtaShort(dZone.ends_in)}` : null,
      ]
        .filter(Boolean)
        .join(" · ") || dZone.subtitle
    : "Link Eremora UID to track D-Zone & D-Tide cycles";

  return (
    <section className="mt-4">
      <div className="surface-card-lifted relative overflow-hidden rounded-2xl border border-white/[0.07] grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(ellipse 52% 92% at 4% 0%, ${meta.accent}16, transparent 68%)`,
          }}
        />
        <ProfileDitherOverlay
          className="right-0 top-0 h-20 w-44 max-w-[45%] opacity-[0.20]"
          style={{
            maskImage: DETAIL_CARD_DITHER_TR_MASK,
            WebkitMaskImage: DETAIL_CARD_DITHER_TR_MASK,
            backgroundPosition: "172px 64px",
          }}
        />

        {/* Left hero metric stage (lg:col-span-5) */}
        <div className="relative z-10 lg:col-span-5 flex flex-col justify-between px-5 py-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-muted)]">
                <Users
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: meta.accent }}
                />
                <span>Eremora Keeper</span>
              </span>
              {linked && mp ? (
                <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                  UID {formatMaskedUid(mp.uid)}
                </span>
              ) : (
                <span className="text-[11px] text-[var(--text-subtle)]">
                  Eremora sync
                </span>
              )}
            </div>

            {linked && mp ? (
              <>
              <div className="mt-2.5 flex items-center gap-3 min-w-0">
                {mp.avatar_url ? (
                  <img
                    src={mp.avatar_url}
                    alt={mp.name}
                    className="h-10 w-10 shrink-0 rounded-full object-cover border border-white/[0.12] bg-[var(--bg-elevated)]"
                  />
                ) : (
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/[0.12] bg-[var(--bg-elevated)] text-[14px] font-semibold"
                    style={{ color: meta.accent }}
                  >
                    {(mp.name || "K").slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="tabular-nums-ui flex items-baseline gap-2 min-w-0">
                    <span className="text-[24px] font-semibold leading-none tracking-[-0.03em] text-[var(--text-primary)] shrink-0">
                      Lv. {mp.level}
                    </span>
                    <span className="text-[13px] font-medium text-[var(--text-muted)] truncate">
                      {mp.name}
                    </span>
                  </div>
                  <div className="tabular-nums-ui mt-1 text-[11.5px] text-[var(--text-subtle)] truncate">
                    {dZone?.period != null
                      ? `${dZone.name} · P${dZone.period}`
                      : savedKeepers > 1
                        ? `${savedKeepers} saved Keepers`
                        : "Eremora profile"}
                  </div>
                </div>
              </div>

              <div className="mt-3.5 grid grid-cols-2 divide-x divide-white/[0.06] border-y border-white/[0.05] py-2.5">
                <div className="min-w-0 pr-3">
                  <div className="text-[10.5px] font-medium leading-none text-[var(--text-subtle)] truncate">
                    Showcase
                  </div>
                  <div className="tabular-nums-ui mt-1.5 text-[12.5px] font-medium leading-tight text-[var(--text-primary)] truncate">
                    {mp.showcase
                      ? `${mp.showcase.name} · Lv. ${mp.showcase.level}`
                      : `${mp.teams.length} active squad`}
                  </div>
                </div>
                <div className="min-w-0 pl-3.5">
                  <div className="text-[10.5px] font-medium leading-none text-[var(--text-subtle)] truncate">
                    Likes &amp; Assists
                  </div>
                  <div className="tabular-nums-ui mt-1.5 text-[12.5px] font-medium leading-tight text-[var(--text-primary)] truncate">
                    {mp.likes.toLocaleString()} · {mp.assists.toLocaleString()}
                  </div>
                </div>
              </div>
              </>
            ) : (
              <>
                <div className="mt-2 text-[16px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                  Link your Eremora UID
                </div>
                <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-muted)]">
                  Connect your Keeper UID in Profile to sync your Awakener roster, Enlightenments, and D-Zone challenge scores.
                </p>
              </>
            )}
          </div>

          <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-white/[0.05] pt-2.5 text-[11.5px]">
            <span className="tabular-nums-ui text-[var(--text-subtle)] truncate">
              {linked && mp
                ? mp.frame_name || "Eremora synced"
                : "Awakeners · Enlightenments · D-Zone"}
            </span>
            <button
              type="button"
              onClick={onOpenProfile}
              className="btn-press group inline-flex shrink-0 items-center gap-1 font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
              style={!linked ? { color: meta.accent } : undefined}
            >
              <span>Open Profile</span>
              <ChevronRight className="h-3 w-3 text-[var(--text-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]" />
            </button>
          </div>
        </div>

        {/* Right hairline status rows (lg:col-span-7) */}
        <div className="relative z-10 lg:col-span-7 flex flex-col justify-center divide-y divide-white/[0.05]">
          <div className="flex items-center justify-between gap-3 px-5 py-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className={cn(
                  "h-1.5 w-1.5 shrink-0 rounded-full",
                  dZone?.latest_score != null
                    ? "bg-[var(--tone-success)]"
                    : dZone
                      ? "bg-[var(--tone-warning)]/85"
                      : "bg-[var(--text-subtle)]/40"
                )}
              />
              <div className="min-w-0">
                <div className="text-[12px] font-medium leading-tight text-[var(--text-secondary)] truncate">
                  {dZone ? dZone.name : "D-Zone & challenges"}
                </div>
                <div className="mt-0.5 text-[10.5px] leading-tight text-[var(--text-subtle)] truncate">
                  {dZoneSub}
                </div>
              </div>
            </div>
            <span
              className={cn(
                "tabular-nums-ui shrink-0 text-[12.5px] font-medium",
                dZone?.latest_score != null
                  ? "text-[var(--text-primary)]"
                  : "text-[var(--text-muted)]"
              )}
            >
              {dZone?.latest_score != null
                ? dZone.latest_score.toLocaleString()
                : dZone?.career_best != null
                  ? `Best ${dZone.career_best.toLocaleString()}`
                  : linked && mp
                    ? `${mp.challenges.length} ${mp.challenges.length === 1 ? "cycle" : "cycles"}`
                    : "—"}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 px-5 py-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className={cn(
                  "h-1.5 w-1.5 shrink-0 rounded-full",
                  rosterCount > 0
                    ? "bg-[var(--tone-success)]"
                    : "bg-[var(--text-subtle)]/40"
                )}
              />
              <div className="min-w-0">
                <div className="text-[12px] font-medium leading-tight text-[var(--text-secondary)]">
                  Awakener roster
                </div>
                <div className="mt-0.5 text-[10.5px] leading-tight text-[var(--text-subtle)] truncate">
                  {linked && mp
                    ? `${mp.teams.length} active ${mp.teams.length === 1 ? "squad" : "squads"}${savedKeepers > 1 ? ` · ${savedKeepers} Keepers` : ""}`
                    : "Sync collection, builds, and realms"}
                </div>
              </div>
            </div>
            <span
              className={cn(
                "tabular-nums-ui shrink-0 text-[12.5px] font-medium",
                rosterCount > 0
                  ? "text-[var(--text-primary)]"
                  : "text-[var(--text-muted)]"
              )}
            >
              {linked ? `${rosterCount} Awakeners` : "—"}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 px-5 py-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className={cn(
                  "h-1.5 w-1.5 shrink-0 rounded-full",
                  leadStory
                    ? leadStory.stage
                      ? "bg-[var(--tone-success)]"
                      : "bg-[var(--tone-warning)]/85"
                    : linked
                      ? "bg-[var(--tone-success)]"
                      : "bg-[var(--text-subtle)]/40"
                )}
              />
              <div className="min-w-0">
                <div className="text-[12px] font-medium leading-tight text-[var(--text-secondary)]">
                  {leadStory ? "Story progression" : "Eremora dossier"}
                </div>
                <div className="mt-0.5 text-[10.5px] leading-tight text-[var(--text-subtle)] truncate">
                  {leadStory
                    ? `${leadStory.label}${leadStory.code ? ` · ${leadStory.code}` : ""}`
                    : "Inspect builds, realms, and D-Tide teams"}
                </div>
              </div>
            </div>
            {leadStory ? (
              <span className="tabular-nums-ui shrink-0 text-[12.5px] font-medium text-[var(--text-primary)]">
                {leadStory.stage || leadStory.code || "—"}
              </span>
            ) : (
              <button
                type="button"
                onClick={onOpenProfile}
                className="btn-press group inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <span>{linked ? "Inspect" : "Connect"}</span>
                <ChevronRight className="h-3 w-3 text-[var(--text-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]" />
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 px-5 py-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className={cn(
                  "h-1.5 w-1.5 shrink-0 rounded-full",
                  probe?.game_detected
                    ? "bg-[var(--tone-success)]"
                    : "bg-[var(--tone-warning)]"
                )}
              />
              <div className="min-w-0">
                <div className="text-[12px] font-medium leading-tight text-[var(--text-secondary)]">
                  Steam launcher
                </div>
                <div className="mt-0.5 text-[10.5px] leading-tight text-[var(--text-subtle)] truncate">
                  {probe?.game_detected
                    ? "Game installation detected"
                    : "Direct Steam launch ready"}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenGame}
              className="btn-press group inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <span>Game tab</span>
              <ChevronRight className="h-3 w-3 text-[var(--text-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
});

/* ===========================
   GAME DETAIL VIEW
=========================== */

interface GameDetailViewProps {
  gameId: GameId;
  accountConnected?: boolean | null;
  scan: EnvironmentScan | null;
  history: RunHistoryResponse;
  hoyolabNotes: HoyolabNotesResponse | null;
  hoyolabCheckin?: HoyolabCheckinStatus | null;
  onClaimHoyolabCheckin?: (
    game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero"
  ) => Promise<void>;
  hoyolabSyncing: boolean;
  onRefreshHoyolab: () => void;
  endgameSummary?: EndgameSummaryResponse | null;
  endgameSyncing?: boolean;
  onRefreshEndgame?: () => void;
  pitySummary?: GamePitySummary[];
  syncingPityGame?: string | null;
  onSyncPity?: (
    game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero"
  ) => Promise<void>;
  endfieldNotes?: EndfieldNotesResponse | null;
  endfieldSyncing?: boolean;
  onRefreshEndfield?: () => void;
  onClaimEndfieldAttendance?: () => Promise<void>;
  nikkeNotes?: NikkeNotesResponse | null;
  nikkeSyncing?: boolean;
  onRefreshNikke?: () => void;
  morimensProfile?: MorimensNotesResponse | null;
  morimensSyncing?: boolean;
  onConnectMorimens?: (uid: string) => Promise<void>;
  onDisconnectMorimens?: () => Promise<void>;
  onRefreshMorimens?: () => void;
  wuwaStatus?: WuwaStatus | null;
  wuwaProfile?: WuwaProfile | null;
  wuwaSyncing?: boolean;
  onSyncWuwa?: (force?: boolean) => Promise<void> | void;
  onWuwaStatusChange?: (status: WuwaStatus, profile?: WuwaProfile | null) => void;
  onDisconnectWuwa?: () => Promise<void>;
  fgoStatus?: FgoStatus | null;
  fgoProfile?: FgoNotesResponse | null;
  fgoSyncing?: boolean;
  onConnectFgo?: (input: {
    region: string;
    friendCode: string;
    masterName?: string;
    masterLevel?: number;
  }) => Promise<void>;
  onDisconnectFgo?: () => Promise<void>;
  onRefreshFgo?: (force?: boolean) => void;
  arknightsNotes?: ArknightsNotesResponse | null;
  arknightsSyncing?: boolean;
  onRefreshArknights?: () => void;
  activeRunGame: string | null;
  logs?: RunnerLogEvent[];
  onRun: (target: GameId) => void;
  onLaunchGame: (target: GameId) => void;
  onStopGame?: (target: GameId) => void;
  gameRuntime?: GameRuntimeEntry | null;
  runtimeSyncedAtMs?: number;
  isLaunchingGame?: boolean;
  isStoppingGame?: boolean;
  onStop: () => void;
  onOpenScreenshot: (
    src: string,
    label: string,
    filePath?: string | null,
    gallery?: { items: LightboxItem[]; initialIndex: number }
  ) => void;
  onViewRunLog: (run: RunRecord) => void;
  onViewBotLog: (gameId: GameId) => void;
  onConnectHoyolab?: (cookie: string) => Promise<void>;
  onConnectEndfield?: (token: string) => Promise<void>;
  onConnectNikke?: (cookie: string) => Promise<void>;
  onOpenSettings?: () => void;
  onOpenGamePathsSettings?: () => void;
}

export const GameDetailView = memo(function GameDetailView({
  gameId,
  accountConnected = null,
  scan,
  history,
  hoyolabNotes,
  hoyolabCheckin,
  onClaimHoyolabCheckin,
  hoyolabSyncing,
  onRefreshHoyolab,
  endgameSummary,
  endgameSyncing: _endgameSyncing,
  onRefreshEndgame,
  pitySummary,
  syncingPityGame,
  onSyncPity,
  endfieldNotes,
  endfieldSyncing,
  onRefreshEndfield,
  onClaimEndfieldAttendance,
  nikkeNotes,
  nikkeSyncing,
  onRefreshNikke,
  morimensProfile,
  morimensSyncing,
  onConnectMorimens,
  onDisconnectMorimens,
  onRefreshMorimens,
  wuwaStatus,
  wuwaProfile,
  wuwaSyncing,
  onSyncWuwa,
  onWuwaStatusChange,
  onDisconnectWuwa,
  fgoStatus,
  fgoProfile,
  fgoSyncing,
  onConnectFgo,
  onDisconnectFgo,
  onRefreshFgo,
  arknightsNotes,
  arknightsSyncing,
  onRefreshArknights,
  activeRunGame,
  logs,
  onRun,
  onLaunchGame,
  onStopGame,
  gameRuntime,
  runtimeSyncedAtMs,
  isLaunchingGame = false,
  isStoppingGame = false,
  onStop,
  onOpenScreenshot,
  onViewRunLog,
  onViewBotLog,
  onConnectHoyolab,
  onConnectEndfield,
  onConnectNikke,
  onOpenSettings,
  onOpenGamePathsSettings,
}: GameDetailViewProps) {
  const { enableAnimations, showBrailleArt, showDitherTextures } = useVisualPrefs();
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [tabState, setTabState] = useState<{
    gameId: GameId;
    tab: "overview" | "profile" | "settings" | "game_settings";
  }>({ gameId, tab: "overview" });
  const activeTab = tabState.gameId === gameId ? tabState.tab : "overview";
  const setActiveTab = useCallback(
    (next: "overview" | "profile" | "settings" | "game_settings") => {
      setTabState({ gameId, tab: next });
    },
    [gameId]
  );
  const [profileRefreshNonce, setProfileRefreshNonce] = useState(0);
  const [profileSyncState, setProfileSyncState] = useState<{
    gameId: GameId;
    syncing: boolean;
    syncedAt: string;
  }>({ gameId, syncing: false, syncedAt: "" });
  const profileSyncing =
    profileSyncState.gameId === gameId ? profileSyncState.syncing : false;
  const profileSyncedAt =
    profileSyncState.gameId === gameId ? profileSyncState.syncedAt : "";
  const [activeTargetState, setActiveTargetState] = useState<{
    gameId: GameId;
    label: string | null;
  }>({ gameId, label: null });
  const activeTarget =
    activeTargetState.gameId === gameId ? activeTargetState.label : null;
  const setActiveTarget = useCallback(
    (label: string | null) => {
      setActiveTargetState({ gameId, label });
    },
    [gameId]
  );
  const [wuwaConvene, setWuwaConvene] = useState<WuwaConveneSummary | null>(null);
  const [morimensStatus, setMorimensStatus] = useState<MorimensStatus | null>(null);
  const gameUpdateActive = useGameUpdaterActive(gameId);
  const meta = GAMES[gameId];
  const tabDirection = useTabDirection(activeTab, [
    "overview",
    "profile",
    "settings",
    "game_settings",
  ] as const);

  useEffect(() => {
    setProfileRefreshNonce(0);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [gameId]);

  useEffect(() => {
    if (activeTab !== "overview") return;
    let alive = true;
    (async () => {
      try {
        if (gameId === "GenshinImpact") {
          const res = await getBotConfig<BetterGiSettings>("GenshinImpact");
          if (!alive) return;
          const domain = res.settings?.domain_name?.trim();
          const label = domain
            ? GENSHIN_DOMAINS.find((d) => d.value === domain)?.label ?? domain
            : "Not set";
          setActiveTarget(label);
        } else if (gameId === "StarRail") {
          const res = await getBotConfig<March7thSettings>("StarRail");
          if (!alive) return;
          const s = res.settings;
          if (!s) {
            setActiveTarget(null);
            return;
          }
          const stageList = HSR_STAGES_BY_TYPE[s.instance_type] ?? [];
          const stageLabel =
            stageList.find((st) => st.value === s.instance_name)?.label ??
            s.instance_name?.trim() ??
            HSR_INSTANCE_TYPES.find((t) => t.value === s.instance_type)?.label ??
            "Not set";
          setActiveTarget(stageLabel || "Not set");
        } else if (gameId === "ZenlessZoneZero") {
          const res = await getBotConfig<OneDragonSettings>("ZenlessZoneZero");
          if (!alive) return;
          const s = res.settings;
          if (!s) {
            setActiveTarget(null);
            return;
          }
          const stage = lookupZzzStageLabel(
            s.charge_category || "区域巡防",
            s.charge_mission_type || "",
            s.charge_mission_name || ""
          );
          setActiveTarget(
            s.charge_plan_loop ? stage : `${stage} (Daily errands)`
          );
        } else if (gameId === "Endfield") {
          const res = await getBotConfig<MaaEndSettings>("Endfield");
          if (!alive) return;
          const s = res.settings;
          if (!s) {
            setActiveTarget(null);
            return;
          }
          const presetLabel =
            ENDFIELD_PRESETS.find((p) => p.value === s.preset)?.label ?? s.preset;
          setActiveTarget(
            s.protocol_space ? `${presetLabel} · Protocol Space` : presetLabel
          );
        } else if (gameId === "Arknights") {
          const res = await getBotConfig<MaaSettings>("Arknights");
          if (!alive) return;
          const s = res.settings;
          if (!s) {
            setActiveTarget(null);
            return;
          }
          const stageLabel =
            ARKNIGHTS_STAGES.find((st) => st.value === s.stage)?.label ??
            (s.stage || "1-7");
          setActiveTarget(stageLabel);
        } else if (gameId === "Nikke") {
          const res = await getBotConfig<NkasSettings>("Nikke");
          if (!alive) return;
          const s = res.settings;
          if (!s) {
            setActiveTarget(null);
            return;
          }
          const enabledTasks = [
            s.outpost_reward && "Outpost",
            s.simulation_room && "Sim Room",
            s.interception && "Interception",
            s.rookie_arena && "Arena",
          ].filter(Boolean);
          setActiveTarget(
            enabledTasks.length > 0 ? enabledTasks.join(" · ") : "Daily routine"
          );
        } else if (gameId === "FateGrandOrder") {
          const res = await getBotConfig<MaaFgoSettings>("FateGrandOrder");
          if (!alive) return;
          const s = res.settings;
          if (!s) {
            setActiveTarget(null);
            return;
          }
          const presetLabel =
            FGO_PRESETS.find((p) => p.value === s.preset)?.label ?? s.preset;
          const gateLabel =
            s.preset !== "EventShopExchange" &&
            s.daily_battle &&
            s.chaldea_gate_type !== "None"
              ? FGO_CHALDEA_GATE_TYPES.find((g) => g.value === s.chaldea_gate_type)?.label
              : null;
          setActiveTarget(
            gateLabel ? `${presetLabel} · ${gateLabel}` : presetLabel
          );
        } else if (gameId === "WutheringWaves") {
          const cached = await getWuwaConveneCache();
          if (alive) setWuwaConvene(cached);
        } else if (gameId === "Morimens") {
          const st = await getMorimensStatus();
          if (alive) setMorimensStatus(st);
        }
      } catch {
        if (alive) setActiveTarget(null);
      }
    })();
    return () => {
      alive = false;
    };
  }, [gameId, activeTab, morimensProfile?.fetched_at, wuwaStatus?.has_convene_cache]);

  const silverPalace = useSilverPalace(gameId === "SilverPalace");

  const rawNotesConnected =
    gameId === "SilverPalace"
      ? false
      : gameId === "Endfield"
      ? Boolean(endfieldNotes?.connected)
      : gameId === "Nikke"
      ? Boolean(nikkeNotes?.connected)
      : gameId === "Morimens"
      ? Boolean(morimensProfile?.connected)
      : gameId === "WutheringWaves"
      ? Boolean(wuwaStatus?.connected || wuwaProfile?.connected)
      : gameId === "FateGrandOrder"
      ? Boolean(fgoStatus?.connected || fgoProfile?.connected)
      : gameId === "Arknights"
      ? Boolean(arknightsNotes?.connected)
      : Boolean(hoyolabNotes?.connected);
  const notesConnected =
    gameId === "SilverPalace" ? false : accountConnected === true || rawNotesConnected;
  const notesSyncing =
    gameId === "SilverPalace"
      ? silverPalace.refreshing || silverPalace.loading
      : gameId === "Endfield"
      ? Boolean(endfieldSyncing)
      : gameId === "Nikke"
      ? Boolean(nikkeSyncing)
      : gameId === "Morimens"
      ? Boolean(morimensSyncing)
      : gameId === "WutheringWaves"
      ? Boolean(wuwaSyncing)
      : gameId === "FateGrandOrder"
      ? Boolean(fgoSyncing)
      : gameId === "Arknights"
      ? Boolean(arknightsSyncing)
      : hoyolabSyncing;
  const showConnectBanner =
    accountConnected === false &&
    !rawNotesConnected &&
    !notesSyncing &&
    !meta.launcherOnly &&
    gameId !== "FateGrandOrder";
  const handleRefreshNotes =
    gameId === "SilverPalace"
      ? () => void silverPalace.refreshAll(true)
      : gameId === "Endfield"
      ? () => onRefreshEndfield?.()
      : gameId === "Nikke"
      ? () => onRefreshNikke?.()
      : gameId === "Morimens"
      ? () => onRefreshMorimens?.()
      : gameId === "WutheringWaves"
      ? () => void onSyncWuwa?.(true)
      : gameId === "FateGrandOrder"
      ? () => onRefreshFgo?.(true)
      : gameId === "Arknights"
      ? () => onRefreshArknights?.()
      : () => {
          onRefreshHoyolab();
          onRefreshEndgame?.();
        };

  const syncedLabel = useMemo(() => {
    const raw =
      activeTab === "profile" && profileSyncedAt.trim()
        ? profileSyncedAt.trim()
        : gameId === "Endfield"
        ? endfieldNotes?.fetched_at?.trim()
        : gameId === "Nikke"
        ? nikkeNotes?.fetched_at?.trim()
        : gameId === "Morimens"
        ? morimensProfile?.fetched_at?.trim()
        : gameId === "WutheringWaves"
        ? (wuwaProfile?.fetched_at ?? wuwaStatus?.last_synced ?? "")?.trim()
        : gameId === "FateGrandOrder"
        ? fgoProfile?.fetched_at?.trim()
        : gameId === "Arknights"
        ? arknightsNotes?.fetched_at?.trim()
        : hoyolabNotes?.fetched_at?.trim();
    if (!raw) return null;
    const asNum = Number(raw);
    const iso =
      Number.isFinite(asNum) && asNum > 1_000_000_000
        ? new Date(asNum * 1000).toISOString()
        : raw;
    const rel = formatRelativeTimestamp(iso);
    if (!rel || rel === "Never") return null;
    return rel === "Just now" ? "Synced just now" : `Synced ${rel}`;
  }, [
    activeTab,
    profileSyncedAt,
    gameId,
    hoyolabNotes?.fetched_at,
    endfieldNotes?.fetched_at,
    nikkeNotes?.fetched_at,
    morimensProfile?.fetched_at,
    wuwaProfile?.fetched_at,
    wuwaStatus?.last_synced,
    fgoProfile?.fetched_at,
    arknightsNotes?.fetched_at,
  ]);
  const probe = scan?.games.find((g) => g.id === gameId);
  // This page refreshes its local installation on activation and manual refresh.
  const missingPalaceLauncher = gameId === "SilverPalace" &&
    !(silverPalace.install?.launcher_installed ?? probe?.bot_detected);
  const isRunningAny = activeRunGame !== null;
  const isThisRunning =
    activeRunGame === gameId || (!meta.launcherOnly && activeRunGame === "All");
  const fallbackRuntimeSyncRef = useRef<number>(Date.now());
  useEffect(() => {
    fallbackRuntimeSyncRef.current = Date.now();
  }, [gameRuntime]);
  const effectiveRuntimeSyncedAtMs =
    runtimeSyncedAtMs ?? fallbackRuntimeSyncRef.current;

  const gameRuns = useMemo(
    () =>
      history.runs
        .map((run) => {
          const r = run.results.find((item) => item.game === gameId);
          return r ? { run, timestamp: run.timestamp, result: r } : null;
        })
        .filter(
          (
            x
          ): x is {
            run: RunRecord;
            timestamp: string | null;
            result: GameRunResult;
          } => x !== null
        ),
    [history.runs, gameId]
  );

  const latest = useMemo(
    () =>
      history.latest?.results.find((r) => r.game === gameId) ??
      gameRuns[0]?.result,
    [history.latest, gameId, gameRuns]
  );

  const latestShot = latest?.screenshot_path ?? probe?.latest_screenshot;

  return (
    <div
      ref={scrollContainerRef}
      className="flex-1 overflow-y-auto px-7 py-6"
    >
      {/* Halcyon Editorial Hero Launchpad — Braille artwork right, architectural controls & telemetry left */}
      <div className="relative overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-banner)] shadow-[inset_0_1px_0_var(--surface-highlight)] min-h-[220px] flex items-center">
        {/* Soft left atmospheric radial glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(ellipse 56% 96% at 6% 12%, ${meta.accent}1b, transparent 70%)`,
          }}
        />

        {/* Subtle bottom-edge ordered dither texture when dither textures are enabled */}
        {showDitherTextures && (
          <div
            aria-hidden="true"
            className="chrome-dither pointer-events-none absolute inset-x-0 bottom-0 h-16 opacity-30"
            style={{
              maskImage:
                "linear-gradient(to top, rgba(0,0,0,0.8) 0%, transparent 100%)",
              WebkitMaskImage:
                "linear-gradient(to top, rgba(0,0,0,0.8) 0%, transparent 100%)",
            }}
          />
        )}

        {/* Right art stage: BrailleArtCanvas untouched when enabled; architectural drafting fallback when disabled */}
        {showBrailleArt ? (
          <div
            className="absolute inset-y-0 right-0 w-[74%]"
            style={{
              maskImage:
                "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 26%, black 58%)",
              WebkitMaskImage:
                "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 26%, black 58%)",
            }}
          >
            <BrailleArtCanvas
              imageSrc={imageFor(gameId)}
              motif={motifFor(gameId)}
              anchor={anchorFor(gameId)}
              active={isThisRunning}
              density="banner"
              className="h-full w-full"
            />
          </div>
        ) : (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-[56%] overflow-hidden select-none"
          >
            <div
              className="absolute inset-0"
              style={{
                background: `radial-gradient(ellipse 76% 92% at 88% 54%, ${meta.accent}1f, transparent 72%)`,
              }}
            />
            <div
              className="absolute inset-0 opacity-[0.045]"
              style={{
                backgroundImage:
                  "linear-gradient(to right, var(--text-primary) 1px, transparent 1px), linear-gradient(to bottom, var(--text-primary) 1px, transparent 1px)",
                backgroundSize: "32px 32px",
                maskImage:
                  "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.5) 40%, black 100%)",
                WebkitMaskImage:
                  "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.5) 40%, black 100%)",
              }}
            />
            <span className="font-display absolute -bottom-4 right-5 text-[88px] font-semibold leading-none tracking-[-0.045em] text-[var(--text-primary)] opacity-[0.045]">
              {meta.shortName}
            </span>
          </div>
        )}

        {/* Left foreground editorial launchpad */}
        <div className="relative z-10 w-full max-w-[580px] px-7 py-6">
          {/* Top Eyebrow Line: borderless architectural colophon */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-[var(--text-muted)]">
            <span
              aria-hidden="true"
              className="h-2.5 w-[2px] shrink-0 rounded-full"
              style={{ backgroundColor: meta.accent }}
            />
            <span className="text-[11.5px] font-medium tracking-[0.02em] text-[var(--text-secondary)]">
              {meta.botName}
            </span>
            <span className="text-[var(--text-subtle)]/70" aria-hidden="true">
              ·
            </span>
            {meta.launcherOnly ? (
              gameRuntime?.running ? (
                <span
                  className="inline-flex items-center gap-1.5 font-medium"
                  style={{ color: meta.accent }}
                >
                  <PixelLoader variant="thinking" color={meta.accent} size={11} />
                  <span>Playing</span>
                </span>
              ) : gameId === "SilverPalace" ? (
                silverPalace.install ? (
                  silverPalace.install.game_installed &&
                  silverPalace.install.launcher_installed ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#82be90]" />
                      <span>Installed</span>
                    </span>
                  ) : silverPalace.install.game_installed ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#d6b46a]" />
                      <span>Launcher missing</span>
                    </span>
                  ) : silverPalace.install.launcher_installed ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#82be90]" />
                      <span>Launcher ready</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#d6b46a]" />
                      <span>Not installed</span>
                    </span>
                  )
                ) : silverPalace.loading ? (
                  <span className="text-[var(--text-subtle)]">Checking</span>
                ) : probe ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#d6b46a]" />
                    <span>{probe.bot_detected ? "Launcher ready" : probe.game_detected ? "Client only" : "Not installed"}</span>
                  </span>
                ) : (
                  <span className="text-[var(--text-subtle)]">Checking</span>
                )
              ) : probe ? (
                probe.game_detected ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#82be90]" />
                    <span>Installed</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#d6b46a]" />
                    <span>
                      {gameId === "WutheringWaves"
                        ? "Not detected"
                        : gameId === "FateGrandOrder"
                        ? fgoStatus?.connected || fgoProfile?.connected
                          ? fgoProfile?.profile?.account.region ||
                            fgoStatus?.account?.region ||
                            "Linked"
                          : "Emulator optional"
                        : "Steam launch"}
                    </span>
                  </span>
                )
              ) : (
                <span className="text-[var(--text-subtle)]">Checking</span>
              )
            ) : isThisRunning ? (
              <span
                className="inline-flex items-center gap-1.5 font-medium"
                style={{ color: meta.accent }}
              >
                <PixelLoader variant="configuring" color={meta.accent} size={11} />
                <span>Active</span>
              </span>
            ) : probe ? (
              probe.bot_detected ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#82be90]" />
                  <span>Online</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-error)]" />
                  <span>Missing</span>
                </span>
              )
            ) : (
              <span className="text-[var(--text-subtle)]">Checking</span>
            )}

            {meta.statusBadge && (
              <>
                <span className="text-[var(--text-subtle)]/70" aria-hidden="true">
                  ·
                </span>
                <span className="text-[11px] italic font-normal text-[var(--text-subtle)]">
                  {meta.statusBadge.label}
                  {meta.statusBadge.detail ? ` · ${meta.statusBadge.detail}` : ""}
                </span>
              </>
            )}

            <GameUpdateHeroControl gameId={gameId} layout="eyebrow" />
          </div>

          {/* Editorial Title & Subtitle Block */}
          <div className="mt-3">
            <h1 className="font-display text-[30px] font-semibold leading-[1.08] tracking-[-0.03em] text-[var(--text-primary)]">
              {meta.name}
            </h1>
            <p className="mt-1.5 max-w-[440px] text-[13px] leading-[1.5] text-[var(--text-muted)]">
              {meta.tagline}
            </p>
          </div>

          {/* Unified Primary Action Dock */}
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {gameRuntime?.running ? (
              <button
                type="button"
                disabled={isStoppingGame}
                onClick={() => onStopGame?.(gameId)}
                title={`Close ${meta.name}`}
                className="btn-press inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 text-[13px] font-medium text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-hover)] disabled:opacity-45"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>{isStoppingGame ? "Closing..." : "Stop"}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={
                  gameUpdateActive ||
                  isLaunchingGame ||
                  missingPalaceLauncher ||
                  (!meta.launcherOnly && probe ? !probe.game_detected : false)
                }
                onClick={() => onLaunchGame(gameId)}
                style={{
                  backgroundColor: meta.accent,
                  color: "#131215",
                }}
                title={
                  gameUpdateActive
                    ? "Wait for game update to finish"
                    : missingPalaceLauncher
                    ? SILVER_PALACE_PATH_HINT
                    : gameId === "SilverPalace"
                    ? "Open Silver Palace Official Launcher"
                    : meta.launcherOnly
                    ? `Launch ${meta.name}`
                    : `Launch ${meta.name} directly (no bot)`
                }
                data-tooltip={
                  gameUpdateActive
                    ? "Wait for game update to finish"
                    : undefined
                }
                className="btn-press btn-tactile inline-flex h-9 items-center gap-2 rounded-lg px-4 text-[13px] font-medium hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isLaunchingGame ? (
                  <PixelLoader variant="thinking" color="#131215" size={13} />
                ) : (
                  <Gamepad2 className="h-3.5 w-3.5" />
                )}
                <span>
                  {gameId === "SilverPalace"
                    ? isLaunchingGame
                      ? "Opening..."
                      : "Open Launcher"
                    : isLaunchingGame
                    ? "Launching..."
                    : "Play"}
                </span>
              </button>
            )}

            <GameUpdateHeroControl gameId={gameId} layout="action" />

            {!meta.launcherOnly && (
              <>
                {isThisRunning ? (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    transition={snappySpring}
                    onClick={onStop}
                    className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3.5 text-[13px] font-medium text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-hover)]"
                  >
                    <PixelLoader variant="configuring" color={meta.accent} size={13} />
                    <span>Stop run</span>
                  </motion.button>
                ) : (() => {
                  const botMissing = Boolean(probe && !probe.bot_detected);
                  const runDisabled = isRunningAny || gameUpdateActive || botMissing;
                  const runTooltip = gameUpdateActive
                    ? "Wait for game update to finish"
                    : botMissing
                      ? `Install ${meta.botName} in Settings → Games & Paths`
                      : undefined;
                  return (
                    <motion.button
                      type="button"
                      disabled={runDisabled}
                      whileTap={runDisabled ? undefined : { scale: 0.97 }}
                      transition={snappySpring}
                      onClick={() => onRun(gameId)}
                      title={
                        runTooltip ??
                        `Run ${meta.shortName} automated dailies via ${meta.botName}`
                      }
                      data-tooltip={runTooltip}
                      className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/85 pl-3 pr-3.5 text-[12.5px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Play
                        className="h-3.5 w-3.5 translate-x-[0.5px] fill-current"
                        style={{ color: meta.accent }}
                      />
                      <span>Run dailies</span>
                    </motion.button>
                  );
                })()}
                <button
                  type="button"
                  onClick={() => onViewBotLog(gameId)}
                  className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)]/75 hover:text-[var(--text-primary)]"
                >
                  <Terminal className="h-3.5 w-3.5 opacity-80" />
                  <span>View logs</span>
                </button>
              </>
            )}
          </div>

          {/* Borderless Editorial Telemetry Rail (no horizontal divider slicing across Braille artwork) */}
          <div className="mt-6 flex max-w-[540px] flex-wrap items-center gap-x-6 gap-y-2.5">
            {gameRuntime?.running && (
              <div className="flex flex-col gap-0.5">
                <span className="text-[11px] font-medium tracking-[0.02em] text-[var(--text-subtle)]">
                  Session
                </span>
                <span
                  className="tabular-nums-ui inline-flex items-center gap-1.5 text-[13px] font-medium"
                  style={{ color: meta.accent }}
                >
                  <PixelLoader variant="thinking" color={meta.accent} size={11} />
                  <LiveSessionClock
                    entry={gameRuntime}
                    runtimeSyncedAtMs={effectiveRuntimeSyncedAtMs}
                  />
                </span>
              </div>
            )}

            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] font-medium tracking-[0.02em] text-[var(--text-subtle)]">
                Playtime
              </span>
              <span className="tabular-nums-ui text-[13px] font-medium text-[var(--text-primary)]">
                <RollingPlaytime
                  seconds={gameRuntime?.total_seconds}
                  animated={enableAnimations}
                />
              </span>
            </div>

            {gameRuntime && gameRuntime.today_seconds > 0 && (
              <div className="flex flex-col gap-0.5">
                <span className="text-[11px] font-medium tracking-[0.02em] text-[var(--text-subtle)]">
                  Today
                </span>
                <span className="tabular-nums-ui text-[13px] font-medium text-[var(--text-primary)]">
                  <RollingPlaytime
                    seconds={gameRuntime.today_seconds}
                    animated={enableAnimations}
                  />
                </span>
              </div>
            )}

            {gameRuntime && gameRuntime.week_seconds > gameRuntime.today_seconds && (
              <div className="flex flex-col gap-0.5">
                <span className="text-[11px] font-medium tracking-[0.02em] text-[var(--text-subtle)]">
                  7d
                </span>
                <span className="tabular-nums-ui text-[13px] font-medium text-[var(--text-primary)]">
                  <RollingPlaytime
                    seconds={gameRuntime.week_seconds}
                    animated={enableAnimations}
                  />
                </span>
              </div>
            )}

            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] font-medium tracking-[0.02em] text-[var(--text-subtle)]">
                Last played
              </span>
              <span className="tabular-nums-ui text-[13px] font-medium text-[var(--text-primary)]">
                {gameRuntime?.running
                  ? "Now"
                  : formatLastPlayed(gameRuntime?.last_played_at)}
              </span>
            </div>

            <GameHeroResetReadout
              gameId={gameId}
              wuwaRegion={wuwaProfile?.region ?? wuwaStatus?.region}
              fgoRegion={
                fgoProfile?.profile?.account.region ?? fgoStatus?.account?.region
              }
              arknightsServer={arknightsNotes?.note?.server_name}
              endfieldServer={endfieldNotes?.note?.server_name}
            />

            {gameId === "WutheringWaves" &&
              wuwaProfile?.connected &&
              (() => {
                const live = computeWuwaWaveplatesLive(wuwaProfile);
                const isNearCap = live.cur >= 200 || live.cur >= live.max;
                return (
                  <div
                    className="flex flex-col gap-0.5"
                    title={
                      live.recoverySec <= 0
                        ? "Waveplates capped"
                        : `Full in ${formatEtaShort(live.recoverySec)}`
                    }
                  >
                    <span className="text-[11px] font-medium tracking-[0.02em] text-[var(--text-subtle)]">
                      Waveplates
                    </span>
                    <span className="tabular-nums-ui inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)]">
                      <GameEnergyIcon
                        gameId="WutheringWaves"
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: meta.accent }}
                      />
                      <RollingFraction
                        current={live.cur}
                        max={live.max}
                        currentClassName={
                          isNearCap
                            ? "text-[var(--tone-warning)]"
                            : "text-[var(--text-primary)]"
                        }
                        maxClassName="text-[var(--text-subtle)]"
                      />
                      {wuwaProfile.stored_waveplates > 0 && (
                        <span
                          className="text-[11.5px] font-medium leading-none"
                          style={{ color: meta.accent }}
                        >
                          <RollingValue
                            value={wuwaProfile.stored_waveplates}
                            prefix="+"
                          />
                        </span>
                      )}
                    </span>
                  </div>
                );
              })()}
          </div>
        </div>
      </div>

      {/* Full-width docked live update/verify progress card (0px when idle) */}
      <GameUpdateHeroControl gameId={gameId} layout="progress" />

      {/* Per-game sub-tabs: Overview | Profile | Config | Game + sync status & refresh */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-2.5">
        <SegmentedControl
          value={
            meta.launcherOnly && activeTab === "settings"
              ? "overview"
              : activeTab
          }
          onChange={setActiveTab}
          options={
            gameId === "SilverPalace"
              ? SILVER_PALACE_TABS
              : meta.launcherOnly
              ? LAUNCHER_ONLY_TABS
              : GAME_DETAIL_TABS
          }
        />

        {(activeTab === "overview" || activeTab === "profile") && notesConnected && (
          <div className="flex items-center gap-2.5">
            {syncedLabel && (
              <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                {syncedLabel}
              </span>
            )}
            <button
              type="button"
              disabled={
                activeTab === "profile" &&
                gameId !== "FateGrandOrder" &&
                gameId !== "Morimens" &&
                gameId !== "WutheringWaves"
                  ? profileSyncing
                  : notesSyncing
              }
              onClick={() => {
                if (
                  activeTab === "profile" &&
                  gameId !== "FateGrandOrder" &&
                  gameId !== "Morimens" &&
                  gameId !== "WutheringWaves"
                ) {
                  setProfileRefreshNonce((n) => n + 1);
                  if (
                    gameId === "GenshinImpact" ||
                    gameId === "StarRail" ||
                    gameId === "ZenlessZoneZero"
                  ) {
                    onRefreshEndgame?.();
                  }
                } else {
                  handleRefreshNotes();
                }
              }}
              className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              {(activeTab === "profile" &&
              gameId !== "FateGrandOrder" &&
              gameId !== "Morimens" &&
              gameId !== "WutheringWaves"
                ? profileSyncing
                : notesSyncing) ? (
                <PixelLoader variant="verifying" size={12} color="currentColor" />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              <span>
                {(activeTab === "profile" &&
                gameId !== "FateGrandOrder" &&
                gameId !== "Morimens" &&
                gameId !== "WutheringWaves"
                  ? profileSyncing
                  : notesSyncing)
                  ? "Syncing..."
                  : "Refresh"}
              </span>
            </button>
          </div>
        )}
      </div>

      {activeTab === "profile" ? (
        <GameSubTabPanel tabKey={`${gameId}-profile`} direction={tabDirection}>
          <Suspense fallback={<LazySectionFallback variant="profile" className="mt-4" />}>
            {gameId === "FateGrandOrder" ? (
              <FgoProfileView
                status={fgoStatus ?? null}
                profile={fgoProfile ?? null}
                syncing={Boolean(fgoSyncing)}
                onConnect={async (input) => {
                  if (onConnectFgo) await onConnectFgo(input);
                }}
                onDisconnect={async () => {
                  if (onDisconnectFgo) await onDisconnectFgo();
                }}
                onRefresh={(force) => onRefreshFgo?.(force)}
              />
            ) : gameId === "Morimens" ? (
              <MorimensProfileView
                notes={morimensProfile ?? null}
                accountConnected={accountConnected}
                syncing={Boolean(morimensSyncing)}
                onConnectUid={async (uid) => {
                  if (onConnectMorimens) await onConnectMorimens(uid);
                }}
                onDisconnect={async () => {
                  if (onDisconnectMorimens) await onDisconnectMorimens();
                }}
                onRefresh={() => onRefreshMorimens?.()}
              />
            ) : gameId === "WutheringWaves" ? (
              <WuwaProfileView
                status={wuwaStatus ?? null}
                profile={wuwaProfile ?? null}
                syncing={Boolean(wuwaSyncing)}
                onStatusChange={onWuwaStatusChange}
                onRefresh={() => onSyncWuwa?.(true)}
                onDisconnect={onDisconnectWuwa}
                onOpenSettings={onOpenSettings}
              />
            ) : gameId === "SilverPalace" ? (
              <SilverPalaceProfileView
                install={silverPalace.install}
                news={silverPalace.news}
                mergedEvents={silverPalace.mergedEvents}
                loading={silverPalace.loading}
                refreshing={silverPalace.refreshing}
                error={silverPalace.error}
                onRefresh={silverPalace.refreshAll}
              />
            ) : (
              <GameProfileTab
                gameId={gameId}
                endgameModes={endgameSummary?.modes ?? []}
                refreshNonce={profileRefreshNonce}
                onOpenSettings={onOpenSettings}
                onSyncStateChange={(syncing, syncedAt) => {
                  setProfileSyncState((prev) => ({
                    gameId,
                    syncing,
                    syncedAt:
                      syncedAt ??
                      (prev.gameId === gameId ? prev.syncedAt : ""),
                  }));
                }}
              />
            )}
          </Suspense>
        </GameSubTabPanel>
      ) : !meta.launcherOnly && activeTab === "settings" ? (
        <GameSubTabPanel tabKey={`${gameId}-settings`} direction={tabDirection}>
          <Suspense fallback={<LazySectionFallback variant="config" className="mt-4" />}>
            <GameSettingsTab gameId={gameId} />
          </Suspense>
        </GameSubTabPanel>
      ) : activeTab === "game_settings" ? (
        <GameSubTabPanel tabKey={`${gameId}-game`} direction={tabDirection}>
          {gameId === "SilverPalace" ? (
            <Suspense fallback={<LazySectionFallback variant="config" className="mt-4" />}>
              <SilverPalaceGameTab
                install={silverPalace.install}
                launcherCheck={silverPalace.launcherCheck}
                loading={silverPalace.loading}
                checkingLauncher={silverPalace.checkingLauncher}
                detectedGameExe={probe?.game_detected ? probe.game_exe : null}
                isLaunching={isLaunchingGame}
                onCheckLauncherUpdate={silverPalace.checkLauncherUpdate}
                onLaunchLauncher={() => onLaunchGame("SilverPalace")}
                onOpenSettings={onOpenGamePathsSettings ?? onOpenSettings}
              />
            </Suspense>
          ) : (
            <>
              {(gameId === "WutheringWaves" || gameId === "FateGrandOrder") && (
                <div className="mt-4 surface-strip flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 text-[12px]">
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--text-primary)]">
                      {gameId === "FateGrandOrder"
                        ? "Emulator or shortcut executable path"
                        : "Wuthering Waves executable path"}
                    </div>
                    <div
                      className={cn(
                        "mt-0.5 truncate text-[11px] text-[var(--text-muted)]",
                        probe?.game_exe && "font-mono-tech"
                      )}
                    >
                      {probe?.game_exe ||
                        (gameId === "FateGrandOrder"
                          ? "Not set — optionally configure MuMuPlayer, BlueStacks, or a shortcut in Settings → Games & Paths"
                          : "Not detected — configure Wuthering Waves.exe in Settings → Games & Paths")}
                    </div>
                  </div>
                  {(onOpenGamePathsSettings ?? onOpenSettings) && (
                    <button
                      type="button"
                      onClick={onOpenGamePathsSettings ?? onOpenSettings}
                      className="btn-press inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                    >
                      <span>Configure path</span>
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  )}
                </div>
              )}
              <Suspense fallback={<LazySectionFallback variant="config" className="mt-4" />}>
                <InGameSettingsTab gameId={gameId} />
              </Suspense>
            </>
          )}
        </GameSubTabPanel>
      ) : (
        <GameSubTabPanel tabKey={`${gameId}-overview`} direction={tabDirection}>
          {/* Zone 1: Live Game Telemetry Hero (ALL Games) */}
          {gameId === "SilverPalace" ? (
            <Suspense fallback={<LazySectionFallback variant="profile" className="mt-4" />}>
              <SilverPalaceOverviewCard
                install={silverPalace.install}
                news={silverPalace.news}
                launcherCheck={silverPalace.launcherCheck}
                mergedEvents={silverPalace.mergedEvents}
                loading={silverPalace.loading}
                gameDetected={Boolean(probe?.game_detected)}
                onOpenNewsTab={() => setActiveTab("profile")}
                onOpenGameTab={() => setActiveTab("game_settings")}
              />
            </Suspense>
          ) : gameId === "FateGrandOrder" ||
          gameId === "WutheringWaves" ||
          gameId === "Morimens" ? (
            <GameOverviewPulseCard
              gameId={gameId}
              probe={probe}
              activeTarget={activeTarget}
              fgoStatus={fgoStatus}
              fgoProfile={fgoProfile}
              wuwaStatus={wuwaStatus}
              wuwaProfile={wuwaProfile}
              wuwaConvene={wuwaConvene}
              morimensStatus={morimensStatus}
              morimensProfile={morimensProfile}
              onOpenProfile={() => setActiveTab("profile")}
              onOpenConfig={() => setActiveTab("settings")}
              onOpenGame={() => setActiveTab("game_settings")}
              onOpenSettings={onOpenGamePathsSettings ?? onOpenSettings}
            />
          ) : (
            <>
              {showConnectBanner && (
                <GameOverviewConnectBanner
                  gameId={gameId}
                  onDirectConnect={
                    gameId === "Endfield"
                      ? onConnectEndfield
                      : gameId === "Nikke"
                        ? onConnectNikke
                        : gameId === "GenshinImpact" ||
                            gameId === "StarRail" ||
                            gameId === "ZenlessZoneZero"
                          ? onConnectHoyolab
                          : undefined
                  }
                  onOpenSettings={onOpenSettings}
                />
              )}

              <HoyolabGameBannerStats
                gameId={gameId}
                notes={hoyolabNotes}
                hoyolabCheckin={hoyolabCheckin}
                endfieldNotes={endfieldNotes}
                nikkeNotes={nikkeNotes}
                arknightsNotes={arknightsNotes}
                loading={notesSyncing}
                onRefresh={handleRefreshNotes}
                onClaimHoyolabCheckin={onClaimHoyolabCheckin}
                onClaimEndfieldAttendance={onClaimEndfieldAttendance}
                activeTarget={activeTarget}
                onOpenConfig={() => setActiveTab("settings")}
                hideHeader
              />
            </>
          )}

          {/* Full-width Banner Pity strip for GI / HSR / ZZZ (keeps 3-column banner cards spacious) */}
          <GamePitySection
            gameId={gameId}
            summary={(pitySummary ?? []).find((p) => p.game === gameId) ?? null}
            syncing={syncingPityGame === gameId}
            onSync={async (g) => {
              if (onSyncPity) await onSyncPity(g);
            }}
          />

          {/* Live console when running or logs present (automated games only) */}
          {!meta.launcherOnly && (
            <GameDetailLiveLogCard
              gameId={gameId}
              isThisRunning={isThisRunning}
              accent={meta.accent}
              fallbackLogs={logs}
            />
          )}

          {/* Activity & Captures Footer */}
          {meta.launcherOnly ? (
            (() => {
              const hasTrackedPlaytime = Boolean(
                gameRuntime &&
                  (gameRuntime.running ||
                    gameRuntime.total_seconds > 0 ||
                    gameRuntime.sessions > 0 ||
                    gameRuntime.last_played_at !== null)
              );
              const activeRecentDays = (gameRuntime?.recent_days ?? [])
                .filter((d) => d.seconds > 0)
                .slice(-7)
                .reverse();

              if (!hasTrackedPlaytime) {
                return (
                  <div className="mt-4 mb-4 surface-card rounded-2xl border border-white/[0.07] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <History className="h-4 w-4 shrink-0 text-[var(--text-subtle)]" />
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                          No recorded play sessions for {meta.shortName} yet
                        </div>
                        <div className="text-[11.5px] text-[var(--text-subtle)] truncate">
                          Launch {meta.name} from Halcyon to track playtime and recent sessions.
                        </div>
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <section className="mt-4 mb-4 surface-card rounded-2xl border border-white/[0.07] overflow-hidden">
                  <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <History className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
                      <h2 className="text-[13px] font-medium text-[var(--text-primary)]">
                        Play activity
                      </h2>
                    </div>
                    <span className="tabular-nums-ui text-[11.5px] text-[var(--text-subtle)] shrink-0">
                      {gameRuntime?.running
                        ? "Session in progress"
                        : gameRuntime && gameRuntime.sessions > 0
                        ? `${gameRuntime.sessions} ${
                            gameRuntime.sessions === 1 ? "session" : "sessions"
                          } · Last played ${formatLastPlayed(
                            gameRuntime.last_played_at
                          )}`
                        : `Last played ${formatLastPlayed(
                            gameRuntime?.last_played_at
                          )}`}
                    </span>
                  </div>

                  {activeRecentDays.length > 0 ? (
                    <div className="divide-y divide-white/[0.05]">
                      {activeRecentDays.map((day) => {
                        const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(day.date);
                        const dayDate = m
                          ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
                          : null;
                        const dayLabel =
                          dayDate && !Number.isNaN(dayDate.getTime())
                            ? dayDate.toLocaleDateString(undefined, {
                                weekday: "short",
                                month: "short",
                                day: "numeric",
                              })
                            : day.date;
                        return (
                          <div
                            key={day.date}
                            className="flex items-center justify-between gap-3 px-5 py-2.5 text-[12px]"
                          >
                            <span className="text-[var(--text-secondary)]">
                              {dayLabel}
                            </span>
                            <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                              <RollingPlaytime
                                seconds={day.seconds}
                                animated={false}
                              />
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-[12px] text-[var(--text-muted)]">
                      <span>Tracked local playtime</span>
                      <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                        <RollingPlaytime
                          seconds={gameRuntime?.total_seconds}
                          animated={false}
                        />
                      </span>
                    </div>
                  )}
                </section>
              );
            })()
          ) : !latestShot && gameRuns.length === 0 ? (
            <div className="mt-4 mb-4 surface-card rounded-2xl border border-white/[0.07] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <History className="h-4 w-4 shrink-0 text-[var(--text-subtle)]" />
                <div className="min-w-0">
                  <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    No recorded runs or captures for {meta.shortName} yet
                  </div>
                  <div className="text-[11.5px] text-[var(--text-subtle)] truncate">
                    Completed runs and end-of-run screenshots will appear here automatically.
                  </div>
                </div>
              </div>

              {probe?.bot_detected ? (
                <button
                  type="button"
                  disabled={isRunningAny || gameUpdateActive}
                  onClick={() => onRun(gameId)}
                  className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                >
                  <Play
                    className="h-3 w-3 fill-current"
                    style={{ color: meta.accent }}
                  />
                  <span>Run dailies</span>
                </button>
              ) : probe?.game_detected ? (
                <button
                  type="button"
                  disabled={
                    isLaunchingGame ||
                    gameUpdateActive ||
                    Boolean(gameRuntime?.running)
                  }
                  onClick={() => onLaunchGame(gameId)}
                  className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                >
                  <Gamepad2
                    className="h-3.5 w-3.5"
                    style={{ color: meta.accent }}
                  />
                  <span>{gameRuntime?.running ? "Playing" : "Play"}</span>
                </button>
              ) : null}
            </div>
          ) : (
            <section className="mt-4 mb-4 surface-card rounded-2xl border border-white/[0.07] overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3">
                <div className="flex items-center gap-2 min-w-0">
                  <History className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
                  <h2 className="text-[13px] font-medium text-[var(--text-primary)]">
                    Activity &amp; captures
                  </h2>
                </div>
                <span className="tabular-nums-ui text-[11.5px] text-[var(--text-subtle)] shrink-0">
                  {gameRuns.length > 0
                    ? `${gameRuns.length} ${gameRuns.length === 1 ? "run" : "runs"}${latestShot ? " · Latest capture ready" : ""}`
                    : "Latest capture ready"}
                </span>
              </div>

              {latestShot ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]">
                  {/* Left: Latest capture preview (lg:col-span-5) */}
                  <div className="lg:col-span-5 flex flex-col gap-3 p-4">
                    <div className="flex items-center justify-between gap-2 text-[11.5px]">
                      <span className="font-medium text-[var(--text-secondary)]">
                        Latest capture
                      </span>
                      {latest && (
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 font-medium",
                            latest.status === "success"
                              ? "text-[var(--tone-success)]"
                              : "text-[var(--tone-error)]"
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              latest.status === "success"
                                ? "bg-[var(--tone-success)]"
                                : "bg-[var(--tone-error)]"
                            )}
                          />
                          <span>
                            {latest.status === "success"
                              ? "Completed"
                              : latest.status}
                          </span>
                        </span>
                      )}
                    </div>

                    <ScreenshotThumb
                      path={latestShot}
                      label={meta.name}
                      onOpen={(loadedSrc, lbl, fp) => {
                        const parsed =
                          parseCaptureTimestamp(fp) ??
                          parseCaptureTimestamp(gameRuns[0]?.timestamp);
                        onOpenScreenshot(loadedSrc, lbl, fp, {
                          items: [
                            {
                              src: loadedSrc,
                              label: meta.name,
                              timestamp: parsed
                                ? formatCaptureDateTime(parsed)
                                : null,
                              filePath: fp,
                            },
                          ],
                          initialIndex: 0,
                        });
                      }}
                      className="aspect-[16/10] w-full"
                    />

                    {latest && (
                      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-white/[0.05] pt-2.5 text-[11.5px]">
                        <div className="flex items-center gap-1.5 text-[var(--text-subtle)]">
                          <span>Duration</span>
                          <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                            {formatDuration(latest.duration_sec)}
                          </span>
                        </div>
                        {latest.cleaned_procs ? (
                          <div
                            className="flex items-center gap-1.5 min-w-0 text-[var(--text-subtle)]"
                            title={`Cleaned up: ${latest.cleaned_procs}`}
                          >
                            <span className="shrink-0">Cleaned</span>
                            <span className="font-mono-tech text-[11px] text-[var(--text-secondary)] truncate max-w-[180px]">
                              {latest.cleaned_procs}
                            </span>
                          </div>
                        ) : gameRuns[0]?.timestamp ? (
                          <span className="tabular-nums-ui text-[var(--text-subtle)]">
                            {formatClockTime(gameRuns[0].timestamp)}
                          </span>
                        ) : null}
                      </div>
                    )}
                  </div>

                  {/* Right: Hairline Recent runs list (lg:col-span-7) */}
                  <div className="lg:col-span-7 flex flex-col">
                    <div className="flex items-center justify-between gap-2 border-b border-white/[0.05] px-5 py-2.5 text-[11.5px]">
                      <span className="font-medium text-[var(--text-secondary)]">
                        Recent runs
                      </span>
                      {gameRuns.length > 0 && (
                        <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                          Showing {Math.min(gameRuns.length, 8)} of{" "}
                          {gameRuns.length}
                        </span>
                      )}
                    </div>

                    {gameRuns.length === 0 ? (
                      <div className="flex flex-1 items-center px-5 py-6 text-[12px] text-[var(--text-subtle)]">
                        No recorded runs for {meta.shortName} yet. Completed runs will appear here automatically.
                      </div>
                    ) : (
                      <div className="divide-y divide-white/[0.05]">
                        {gameRuns.slice(0, 8).map((entry, idx) => (
                          <div
                            key={`${entry.timestamp ?? idx}-${idx}`}
                            className="row-interactive flex items-center justify-between gap-3 px-5 py-2.5 text-[12.5px]"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                aria-hidden="true"
                                className={cn(
                                  "h-1.5 w-1.5 shrink-0 rounded-full",
                                  entry.result.status === "success"
                                    ? "bg-[var(--tone-success)]"
                                    : "bg-[var(--tone-error)]"
                                )}
                              />
                              <span className="text-[var(--text-primary)] truncate">
                                {entry.result.status === "success"
                                  ? "Completed"
                                  : entry.result.error || entry.result.status}
                              </span>
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              <div className="flex items-center gap-3 text-[11.5px] text-[var(--text-muted)]">
                                <span className="tabular-nums-ui">
                                  {formatDuration(entry.result.duration_sec)}
                                </span>
                                <span className="tabular-nums-ui text-[11.5px] text-[var(--text-subtle)]">
                                  {formatClockTime(entry.timestamp)}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => onViewRunLog(entry.run)}
                                className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md border border-white/[0.06] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                              >
                                <Terminal className="h-3 w-3" />
                                <span>Logs</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-white/[0.05]">
                  {gameRuns.slice(0, 8).map((entry, idx) => (
                    <div
                      key={`${entry.timestamp ?? idx}-${idx}`}
                      className="row-interactive flex items-center justify-between gap-3 px-5 py-2.5 text-[12.5px]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "h-1.5 w-1.5 shrink-0 rounded-full",
                            entry.result.status === "success"
                              ? "bg-[var(--tone-success)]"
                              : "bg-[var(--tone-error)]"
                          )}
                        />
                        <span className="text-[var(--text-primary)] truncate">
                          {entry.result.status === "success"
                            ? "Completed"
                            : entry.result.error || entry.result.status}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="flex items-center gap-3 text-[11.5px] text-[var(--text-muted)]">
                          <span className="tabular-nums-ui">
                            {formatDuration(entry.result.duration_sec)}
                          </span>
                          <span className="tabular-nums-ui text-[11.5px] text-[var(--text-subtle)]">
                            {formatClockTime(entry.timestamp)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onViewRunLog(entry.run)}
                          className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md border border-white/[0.06] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                        >
                          <Terminal className="h-3 w-3" />
                          <span>Logs</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </GameSubTabPanel>
      )}
    </div>
  );
});

