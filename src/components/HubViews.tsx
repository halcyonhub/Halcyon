import { Suspense, lazy, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Play,
  Square,
  CheckCircle2,
  XCircle,
  Clock,
  Image as ImageIcon,
  RotateCcw,
  Trash2,
  Terminal,
  RefreshCw,
  Cpu,
  SlidersHorizontal,
  FolderOpen,
  Search,
  X,
  Zap,
  ChevronDown,
  Info,
  Workflow,
  Keyboard,
  Star,
  Bell,
  ArrowDownCircle,
  ArrowUpRight,
  History,
  Monitor,
  Radio,
  Plus,
  GripVertical,
  Gamepad2,
  CalendarCheck,
  Palette,
  Sliders,
  Link2,
  Wifi,
  Wrench,
  Download,
  Upload,
  ShieldCheck,
} from "./icons";
import {
  GRID_COLS,
  GRID_GAP,
  GRID_ROW_HEIGHT,
  OVERVIEW_LAYOUT_PRESETS,
  findNextFreeSlot,
  getGridRowCount,
  moveGridWidget,
  normalizeGridLayout,
  placeWidgetAt,
  resizeGridWidget,
  type GridWidgetItem,
} from "../lib/overviewGrid";
import type { AppPreferences, WindowSizePreset } from "../lib/preferences";
import inteyvatImg from "../assets/inteyvat.webp";
import astralExpressImg from "../assets/astral-express.webp";
import bangbooImg from "../assets/bangboo.webp";
import endfieldImg from "../assets/endfield.webp";
import arknightsImg from "../assets/arknights.webp";
import nikkeImg from "../assets/nikke.webp";
import morimensImg from "../assets/morimens.webp";
import wuwaImg from "../assets/wuwa.webp";
import fgoImg from "../assets/fgo.webp";
import { GameOverviewConnectBanner } from "./AccountConnectPrimitives";
import { BrailleArtCanvas } from "./BrailleArtCanvas";
import { DitherTexture } from "./DitherTexture";
import { GameEnergyIcon } from "./GameEnergyIcon";
import { HalcyonLogo } from "./HalcyonLogo";
import { SegmentedControl } from "./SegmentedControl";
import {
  SetupDeckCard,
  createInstallStages,
  useActivityDeck,
  type SetupDeckStage,
} from "./SetupDeckCard";
import { getRoutineColor, getRoutineIconComponent } from "../lib/routineIcons";
import {
  BotHealthWidget,
  DEFAULT_OVERVIEW_WIDGETS,
  DailyCheckinsWidget,
  EndgameTrackerWidget,
  GAME_WIDGET_TO_ID,
  QuickNotesWidget,
  QuickRoutinesWidget,
  ResetCountdownsWidget,
  StaminaTrackerWidget,
  TodayProgressWidget,
  WIDGET_CATALOG,
  widgetIcon,
  type OverviewWidgetId,
  type OverviewWidgetInstance,
  type QuickNoteItem,
  type ServerRegionKey,
} from "./OverviewWidgets";
import {
  ActionQueueWidget,
  ArknightsRiicWidget,
  AutomationOpsWidget,
  CurrencyLedgerWidget,
  DailyRadarWidget,
  LaunchDockWidget,
  LiveScreenWidget,
  PlaytimePulseWidget,
} from "./widgets/NewOverviewWidgets";
import {
  WidgetCalmState,
  WidgetFrame,
  formatEtaShort,
} from "./widgets/WidgetPrimitives";
import type { WidgetPickerReadiness } from "./widgets/WidgetPickerModal";
import {
  WidgetConfigPopover,
  widgetHasConfig,
} from "./widgets/WidgetConfigPopover";
import {
  GamePitySection,
  PityTrackerWidget,
  RedeemCodesWidget,
} from "./RedeemAndPityCards";
import {
  BlablalinkConnectCard,
  HoyolabCompactStats,
  HoyolabConnectCard,
  HoyolabGameBannerStats,
  SkportConnectCard,
} from "./HoyolabWidgets";
import { ProfileTabPanel, useTabDirection } from "./profiles/ProfilePrimitives";
import { ThinkingOrb } from "./ThinkingOrb";

const GameProfileTab = lazy(() =>
  import("./profiles").then((m) => ({ default: m.GameProfileTab }))
);

const WidgetPickerModal = lazy(() =>
  import("./widgets/WidgetPickerModal").then((m) => ({
    default: m.WidgetPickerModal,
  }))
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
const MorimensConnectCard = lazy(() =>
  import("./MorimensProfileView").then((m) => ({
    default: m.MorimensConnectCard,
  }))
);
const WuwaProfileView = lazy(() =>
  import("./WuwaProfileView").then((m) => ({
    default: m.WuwaProfileView,
  }))
);
const WuwaConnectCard = lazy(() =>
  import("./WuwaProfileView").then((m) => ({
    default: m.WuwaConnectCard,
  }))
);
const FgoProfileView = lazy(() =>
  import("./FgoProfileView").then((m) => ({ default: m.FgoProfileView }))
);
const PathsAndSetupCard = lazy(() =>
  import("./PathsSetupCard").then((m) => ({ default: m.PathsAndSetupCard }))
);
const ArknightsConnectCard = lazy(() =>
  import("./IntegrationsCards").then((m) => ({
    default: m.ArknightsConnectCard,
  }))
);
const FgoConnectCard = lazy(() =>
  import("./IntegrationsCards").then((m) => ({
    default: m.FgoConnectCard,
  }))
);
const DiscordRpcPreview = lazy(() =>
  import("./IntegrationsCards").then((m) => ({ default: m.DiscordRpcPreview }))
);
const DiscordWebhookCard = lazy(() =>
  import("./IntegrationsCards").then((m) => ({ default: m.DiscordWebhookCard }))
);
const RemoteAccessCard = lazy(() =>
  import("./IntegrationsCards").then((m) => ({ default: m.RemoteAccessCard }))
);

function LazySectionFallback({ heightClass = "h-44" }: { heightClass?: string }) {
  return (
    <div
      className={cn(
        "skeleton-box w-full rounded-xl border border-[var(--border-hairline)]",
        heightClass
      )}
    />
  );
}
import {
  exportHalcyonBackup,
  getBotConfig,
  importHalcyonBackup,
  migrateLegacyInstall,
  openAutomationFolder,
  pickFolder,
  readScreenshotBase64,
  setSchedule,
  type ArknightsNotesResponse,
  type ArknightsStatus,
  type AutostartStatus,
  type BetterGiSettings,
  type BotUpdateInfo,
  type EndfieldNotesResponse,
  type EndfieldStatus,
  type EndgameSummaryResponse,
  type EnvironmentScan,
  type FgoNotesResponse,
  type FgoStatus,
  type GamePitySummary,
  type GameRunResult,
  type GameRuntimeEntry,
  type HoyolabCheckinStatus,
  type HoyolabNotesResponse,
  type HoyolabStatus,
  type InstallStatus,
  type MaaEndSettings,
  type MaaFgoSettings,
  type MaaSettings,
  type March7thSettings,
  type NikkeNotesResponse,
  type NikkeStatus,
  type MorimensNotesResponse,
  type MorimensStatus,
  type NkasSettings,
  type OneDragonSettings,
  type RoutineDocument,
  type RunHistoryResponse,
  type RunRecord,
  type RunnerLogEvent,
  type ScheduleInfo,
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
  GAME_LIST,
  cn,
  formatCaptureDateTime,
  formatClockTime,
  formatDuration,
  formatLastPlayed,
  formatPlaytime,
  formatRelativeTimestamp,
  formatSessionClock,
  parseCaptureTimestamp,
  type GameId,
} from "../lib/utils";
import {
  computeLiveRuntimeEntry,
  useLiveLogs,
  useLiveSecondClock,
} from "../lib/liveStores";
import type { LightboxItem } from "./ImageLightbox";
import { toast } from "sonner";

export type ThemePreference = "dark" | "light" | "system";

export type OverviewSectionId = "games" | "captures" | "runs";

export interface OverviewSectionConfig {
  id: OverviewSectionId;
  label: string;
  visible: boolean;
}

export const DEFAULT_OVERVIEW_SECTIONS: OverviewSectionConfig[] = [
  { id: "games", label: "Pinned games", visible: true },
  { id: "captures", label: "Latest captures", visible: true },
  { id: "runs", label: "Recent runs", visible: true },
];

function motifFor(
  id: GameId
):
  | "genshin"
  | "hsr"
  | "zzz"
  | "endfield"
  | "arknights"
  | "nikke"
  | "morimens"
  | "wuwa"
  | "fgo" {
  if (id === "GenshinImpact") return "genshin";
  if (id === "StarRail") return "hsr";
  if (id === "Endfield") return "endfield";
  if (id === "Arknights") return "arknights";
  if (id === "Nikke") return "nikke";
  if (id === "Morimens") return "morimens";
  if (id === "WutheringWaves") return "wuwa";
  if (id === "FateGrandOrder") return "fgo";
  return "zzz";
}

function imageFor(id: GameId): string | undefined {
  if (id === "GenshinImpact") return inteyvatImg;
  if (id === "StarRail") return astralExpressImg;
  if (id === "Endfield") return endfieldImg;
  if (id === "Arknights") return arknightsImg;
  if (id === "Nikke") return nikkeImg;
  if (id === "Morimens") return morimensImg;
  if (id === "WutheringWaves") return wuwaImg;
  if (id === "FateGrandOrder") return fgoImg;
  return bangbooImg;
}

function computeWuwaWaveplatesLive(
  profile: WuwaProfile,
  nowMs = Date.now()
): { cur: number; max: number; recoverySec: number } {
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

function anchorFor(id: GameId): "bottom-right" | "center" {
  return id === "GenshinImpact" ? "bottom-right" : "center";
}

const EMPTY_RUNNER_LOGS: RunnerLogEvent[] = [];

const LAUNCHER_ONLY_TABS = [
  { id: "overview", label: "Overview" },
  { id: "game_settings", label: "Game" },
] as const;

const WUWA_TABS = [
  { id: "overview", label: "Profile" },
  { id: "game_settings", label: "Settings" },
] as const;

const GAME_DETAIL_TABS = [
  { id: "overview", label: "Overview" },
  { id: "profile", label: "Profile" },
  { id: "settings", label: "Config" },
  { id: "game_settings", label: "Game" },
] as const;

const WINDOW_SIZE_OPTIONS = [
  { id: "default", label: "Default · 1180×760" },
  { id: "small", label: "Small · 940×620", badge: "Alpha" },
] as const;

const NOTIF_DELIVERY_OPTIONS = [
  { id: "tray", label: "Quiet Tray" },
  { id: "toast", label: "Pop-up Toasts" },
] as const;

const BOT_UPDATE_METHOD_OPTIONS = [
  { id: "silent", label: "Git / GitHub (Silent)" },
  { id: "launcher", label: "Bot updater" },
] as const;

const BOT_UPDATE_MIRROR_OPTIONS = [
  { id: "github", label: "GitHub" },
  { id: "ghproxy", label: "Cloudflare Proxy" },
  { id: "custom", label: "Custom" },
] as const;

const STAMINA_THRESHOLD_OPTIONS = [
  { id: "80", label: "80%" },
  { id: "85", label: "85%" },
  { id: "90", label: "90%" },
  { id: "95", label: "95%" },
  { id: "100", label: "Full" },
] as const;

const ENDGAME_ALERT_HOURS_OPTIONS = [
  { id: "12", label: "12 hours" },
  { id: "24", label: "24 hours" },
  { id: "48", label: "48 hours" },
] as const;

const SCHEDULE_MODE_OPTIONS = [
  { id: "daily", label: "Every day" },
  { id: "logon", label: "At sign-in" },
  { id: "manual", label: "Manual only" },
] as const;

const LiveSessionClock = memo(function LiveSessionClock({
  entry,
  runtimeSyncedAtMs,
}: {
  entry: GameRuntimeEntry | null | undefined;
  runtimeSyncedAtMs: number;
}) {
  const isRunning = Boolean(entry?.running);
  const nowMs = useLiveSecondClock(isRunning);
  const live = computeLiveRuntimeEntry(
    entry ?? undefined,
    runtimeSyncedAtMs,
    nowMs
  );
  return <>{formatSessionClock(live?.current_session_secs ?? 0)}</>;
});

const OverviewLiveRunBanner = memo(function OverviewLiveRunBanner({
  activeRunGame,
  fallbackLogs,
}: {
  activeRunGame: string;
  fallbackLogs?: RunnerLogEvent[];
}) {
  const { logs: storeLogs, seq } = useLiveLogs();
  const effectiveLogs =
    seq > 0 || storeLogs.length > 0
      ? storeLogs
      : fallbackLogs ?? EMPTY_RUNNER_LOGS;

  return (
    <div className="mt-5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <ThinkingOrb
            variant="matrix"
            color={
              activeRunGame && activeRunGame in GAMES
                ? GAMES[activeRunGame as GameId].accent
                : "#7E97B8"
            }
            size="md"
          />
          <div>
            <div className="text-[13.5px] font-medium text-[var(--text-primary)]">
              {activeRunGame === "All"
                ? "Running all configured dailies"
                : `Running ${
                    activeRunGame in GAMES
                      ? GAMES[activeRunGame as GameId].name
                      : activeRunGame
                  }`}
            </div>
            <div className="font-mono-tech mt-0.5 text-[11.5px] text-[var(--text-muted)] truncate max-w-[560px]">
              {effectiveLogs.length > 0
                ? effectiveLogs[effectiveLogs.length - 1].line
                : "Launching bot process..."}
            </div>
          </div>
        </div>
        <span className="font-mono-tech text-[11.5px] text-[var(--text-subtle)]">
          {effectiveLogs.length} lines
        </span>
      </div>
    </div>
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
  const effectiveLogs =
    seq > 0 || storeLogs.length > 0
      ? storeLogs
      : fallbackLogs ?? EMPTY_RUNNER_LOGS;

  const gameLogs = useMemo(
    () => effectiveLogs.filter((l) => l.game === gameId || l.game === "All"),
    [effectiveLogs, gameId]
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

  if (!isThisRunning && gameLogs.length === 0) return null;

  return (
    <section className="mt-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-2.5">
        <div className="flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)]">
          {isThisRunning ? (
            <ThinkingOrb variant="matrix" color={accent} size="sm" />
          ) : (
            <Terminal className="h-3.5 w-3.5 text-[var(--text-subtle)]" />
          )}
          <span>{isThisRunning ? "Live output" : "Last session output"}</span>
        </div>
        <span className="font-mono-tech text-[11px] text-[var(--text-subtle)]">
          {gameLogs.length} lines
        </span>
      </div>
      <div
        ref={scrollContainerRef}
        className="font-mono-tech max-h-[200px] overflow-y-auto p-3.5 text-[11.5px] leading-relaxed text-[var(--text-secondary)] select-text"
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

const ScreenshotThumb = memo(function ScreenshotThumb({
  path,
  label,
  relativeTime,
  status,
  onOpen,
  className,
}: {
  path: string | null | undefined;
  label: string;
  relativeTime?: string | null;
  status?: "success" | "failed" | null;
  onOpen: (src: string, label: string, filePath?: string | null) => void;
  className?: string;
}) {
  const placeholderRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState<boolean>(
    () => typeof IntersectionObserver === "undefined"
  );
  const [src, setSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    if (inView || !path) return;
    const el = placeholderRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setInView(true);
            io.disconnect();
            break;
          }
        }
      },
      { rootMargin: "200px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [inView, path]);

  useEffect(() => {
    let active = true;
    setSrc(null);
    if (!path || !inView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    readScreenshotBase64(path)
      .then((dataUrl) => {
        if (active) setSrc(dataUrl);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [path, inView]);

  if (path && (!inView || loading)) {
    return (
      <div
        ref={placeholderRef}
        className={cn(
          "skeleton-box rounded-lg border border-[var(--border-hairline)]",
          className
        )}
        aria-label="Loading screenshot"
      />
    );
  }

  if (!path || !src) {
    return (
      <div
        className={cn(
          "flex flex-col items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-subtle)]",
          className
        )}
      >
        <ImageIcon className="h-4 w-4" />
        <span className="text-[11.5px]">No screenshot yet</span>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onOpen(src, label, path)}
      className={cn(
        "btn-press group relative overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] transition-colors duration-150 hover:border-[var(--border-strong)]",
        className
      )}
    >
      <img
        src={src}
        alt={label}
        className="h-full w-full object-cover opacity-95 transition-opacity duration-150 group-hover:opacity-100"
      />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-black/85 via-black/35 to-transparent px-2.5 py-2 text-left">
        <span className="flex min-w-0 items-center gap-1.5">
          {status && (
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{
                backgroundColor:
                  status === "success"
                    ? "var(--tone-success)"
                    : "var(--tone-error)",
              }}
            />
          )}
          <span className="truncate text-[11px] font-medium text-[#ece7df]">
            {label}
          </span>
        </span>
        {relativeTime && (
          <span className="tabular-nums-ui shrink-0 text-[10px] text-[#ece7df]/75">
            {relativeTime}
          </span>
        )}
      </div>
    </button>
  );
});

/* ===========================
   OVERVIEW VIEW
=========================== */

export { DEFAULT_OVERVIEW_WIDGETS, type OverviewWidgetInstance };

interface OverviewViewProps {
  enabledGames: GameId[];
  widgets: OverviewWidgetInstance[];
  onChangeWidgets: (next: OverviewWidgetInstance[]) => void;
  initialLoading: boolean;
  animateEntrance?: boolean;
  scan: EnvironmentScan | null;
  updates: BotUpdateInfo[] | null;
  history: RunHistoryResponse;
  schedule: ScheduleInfo | null;
  accountConnected?: {
    hoyolab: boolean | null;
    endfield: boolean | null;
    arknights: boolean | null;
    nikke: boolean | null;
    morimens: boolean | null;
    wuwa: boolean | null;
    fgo: boolean | null;
  };
  hoyolabNotes: HoyolabNotesResponse | null;
  hoyolabCheckin?: HoyolabCheckinStatus | null;
  claimingCheckinGame?: string | null;
  onClaimHoyolabCheckin?: (
    game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero"
  ) => Promise<void>;
  onClaimEndfieldAttendance?: () => Promise<void>;
  onClaimAllCheckins?: () => Promise<void>;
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
  nikkeNotes?: NikkeNotesResponse | null;
  morimensProfile?: MorimensNotesResponse | null;
  wuwaProfile?: WuwaProfile | null;
  wuwaSyncing?: boolean;
  onSyncWuwa?: (force?: boolean) => Promise<void> | void;
  fgoProfile?: FgoNotesResponse | null;
  fgoSyncing?: boolean;
  onRefreshFgo?: (force?: boolean) => void;
  arknightsNotes?: ArknightsNotesResponse | null;
  arknightsSyncing?: boolean;
  onRefreshArknights?: () => void;
  routines: RoutineDocument[];
  activeRoutineId?: string | null;
  activeRunGame: string | null;
  logs?: RunnerLogEvent[];
  serverRegion?: ServerRegionKey;
  onServerRegionChange?: (region: ServerRegionKey) => void;
  quickNotes?: QuickNoteItem[];
  onChangeQuickNotes?: (next: QuickNoteItem[]) => void;
  autoClaimDailyCheckins?: boolean;
  halcyonUpdateAvailable?: string | null;
  onRun: (target: "All" | GameId) => void;
  onLaunchGame: (target: GameId) => void;
  onStopGame?: (target: GameId) => void;
  gameRuntime?: Record<string, GameRuntimeEntry>;
  runtimeSyncedAtMs?: number;
  launchingGame?: GameId | null;
  stoppingGame?: GameId | null;
  onRunRoutine: (id: string) => void;
  onStopRoutine?: () => void;
  onOpenRoutines: () => void;
  onOpenHistory?: () => void;
  onOpenSettings: () => void;
  onOpenUpdates: () => void;
  onLaunchUpdater?: (game: GameId) => void;
  onApplyLayoutPreset?: (presetId: string) => void;
  onStop: () => void;
  onCleanup: () => void;
  onSelectGame: (id: GameId) => void;
  onOpenScreenshot: (
    src: string,
    label: string,
    filePath?: string | null,
    gallery?: { items: LightboxItem[]; initialIndex: number }
  ) => void;
  onViewRunLog: (run: RunRecord) => void;
}

export const OverviewView = memo(function OverviewView({
  enabledGames,
  widgets,
  onChangeWidgets,
  initialLoading,
  animateEntrance = false,
  scan,
  updates,
  history,
  schedule,
  accountConnected,
  hoyolabNotes,
  hoyolabCheckin,
  claimingCheckinGame,
  onClaimHoyolabCheckin,
  onClaimEndfieldAttendance,
  onClaimAllCheckins,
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
  nikkeNotes,
  morimensProfile,
  wuwaProfile,
  wuwaSyncing,
  onSyncWuwa,
  fgoProfile,
  fgoSyncing,
  onRefreshFgo,
  arknightsNotes,
  arknightsSyncing,
  onRefreshArknights,
  routines,
  activeRoutineId,
  activeRunGame,
  logs,
  serverRegion,
  onServerRegionChange,
  quickNotes,
  onChangeQuickNotes,
  autoClaimDailyCheckins,
  halcyonUpdateAvailable,
  onRun,
  onLaunchGame,
  onStopGame,
  gameRuntime,
  runtimeSyncedAtMs,
  launchingGame,
  stoppingGame,
  onRunRoutine,
  onStopRoutine,
  onOpenRoutines,
  onOpenHistory,
  onOpenSettings,
  onOpenUpdates,
  onLaunchUpdater,
  onApplyLayoutPreset,
  onStop,
  onCleanup: _onCleanup,
  onSelectGame,
  onOpenScreenshot,
  onViewRunLog,
}: OverviewViewProps) {
  void _onCleanup;
  const [editMode, setEditMode] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [targetSlot, setTargetSlot] = useState<{ x: number; y: number } | null>(
    null
  );

  const getWidgetLimits = (id: OverviewWidgetId) =>
    WIDGET_CATALOG.find((c) => c.id === id);

  // Defensively ensure every widget has valid finite grid coordinates & catalog clamping while preserving config
  const safeWidgets = useMemo(() => {
    const normalized = normalizeGridLayout(widgets, getWidgetLimits);
    return normalized.length > 0 ? normalized : DEFAULT_OVERVIEW_WIDGETS;
  }, [widgets]);

  const activeWidgetIds = useMemo(
    () => new Set<string>(safeWidgets.map((w) => w.id)),
    [safeWidgets]
  );

  const pickerPresets = useMemo(
    () =>
      OVERVIEW_LAYOUT_PRESETS.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        count: p.widgets.length,
      })),
    []
  );

  const readinessMap = useMemo<Partial<Record<string, WidgetPickerReadiness>>>(
    () => {
      const hoyoReady = Boolean(hoyolabNotes?.connected);
      const skportReady = Boolean(endfieldNotes?.connected);
      const akReady = Boolean(arknightsNotes?.connected);
      const nikkeReady = Boolean(nikkeNotes?.connected);
      const moriReady = Boolean(morimensProfile?.connected);
      const wuwaReady = Boolean(wuwaProfile?.connected);
      const fgoReady = Boolean(fgoProfile?.connected);
      const anyStamina = hoyoReady || skportReady || akReady || wuwaReady || fgoReady;
      const anyCheckin = hoyoReady || skportReady;
      const anyEndgame =
        Boolean(endgameSummary?.connected) || hoyoReady || akReady || moriReady;
      const anyCurrency = hoyoReady || akReady || nikkeReady;
      const anyPity = (pitySummary ?? []).some((p) => p.total_pulls > 0);

      const map: Partial<Record<string, WidgetPickerReadiness>> = {
        action_queue:
          anyStamina || history.runs.length > 0
            ? { ready: true, label: "Live ready" }
            : { ready: false, label: "Needs linked account" },
        stamina_tracker: anyStamina
          ? { ready: true, label: "Live ready" }
          : { ready: false, label: "Needs HoYo / SKPort / AK / WuWa / FGO" },
        endgame_tracker: anyEndgame
          ? { ready: true, label: "Live ready" }
          : { ready: false, label: "Needs HoYoLAB / AK / Morimens" },
        daily_checkins: anyCheckin
          ? { ready: true, label: "Live ready" }
          : { ready: false, label: "Needs HoYoLAB / SKPort" },
        redeem_codes: hoyoReady
          ? { ready: true, label: "Live ready" }
          : { ready: false, label: "Needs HoYoLAB" },
        pity_tracker: anyPity
          ? { ready: true, label: "Cache synced" }
          : { ready: false, label: "Sync webcache" },
        daily_radar: anyStamina
          ? { ready: true, label: "Live ready" }
          : { ready: false, label: "Needs HoYo / SKPort / AK / WuWa / FGO" },
        currency_ledger: anyCurrency
          ? { ready: true, label: "Live ready" }
          : { ready: false, label: "Needs HoYoLAB / AK / NIKKE" },
        arknights_riic: akReady
          ? { ready: true, label: "Live ready" }
          : { ready: false, label: "Needs Yostar Passport" },
        launch_dock: { ready: true, label: "Ready" },
        playtime_pulse: { ready: true, label: "Ready" },
        quick_routines: { ready: true, label: "Ready" },
        reset_countdowns: { ready: true, label: "Ready" },
        today_progress: { ready: true, label: "Ready" },
        bot_health: { ready: true, label: "Ready" },
        captures: { ready: true, label: "Ready" },
        recent_runs: { ready: true, label: "Ready" },
        automation_ops: { ready: true, label: "Ready" },
        live_screen: { ready: true, label: "Ready" },
        quick_notes: { ready: true, label: "Ready" },
      };

      for (const [wid, gid] of Object.entries(GAME_WIDGET_TO_ID)) {
        if (!gid) continue;
        const probe = scan?.games.find((g) => g.id === gid);
        const meta = GAMES[gid];
        if (meta.launcherOnly) {
          if (gid === "WutheringWaves") {
            map[wid] =
              wuwaReady || probe?.game_detected
                ? { ready: true, label: wuwaReady ? "Live ready" : "Detected" }
                : { ready: false, label: "Sign in Kuro Pass" };
          } else if (gid === "FateGrandOrder") {
            map[wid] =
              fgoReady || probe?.game_detected
                ? { ready: true, label: fgoReady ? "Live ready" : "Detected" }
                : { ready: false, label: "Link Friend Code" };
          } else {
            map[wid] =
              moriReady || probe?.game_detected
                ? { ready: true, label: moriReady ? "Live ready" : "Detected" }
                : { ready: false, label: "Link Morimens UID" };
          }
        } else {
          map[wid] = probe?.bot_detected
            ? { ready: true, label: "Bot ready" }
            : { ready: false, label: `Needs ${meta.botName}` };
        }
      }

      return map;
    },
    [
      hoyolabNotes?.connected,
      endfieldNotes?.connected,
      arknightsNotes?.connected,
      nikkeNotes?.connected,
      morimensProfile?.connected,
      wuwaProfile?.connected,
      fgoProfile?.connected,
      endgameSummary?.connected,
      pitySummary,
      history.runs.length,
      scan,
    ]
  );

  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const widgetElRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const fallbackRuntimeSyncRef = useRef<number>(Date.now());
  useEffect(() => {
    fallbackRuntimeSyncRef.current = Date.now();
  }, [gameRuntime]);
  const effectiveRuntimeSyncedAtMs =
    runtimeSyncedAtMs ?? fallbackRuntimeSyncRef.current;

  const [gridWidth, setGridWidth] = useState<number>(920);
  const [interaction, setInteraction] = useState<
    | {
        kind: "drag";
        id: OverviewWidgetId;
        targetX: number;
        targetY: number;
        w: number;
        h: number;
      }
    | {
        kind: "resize";
        id: OverviewWidgetId;
        x: number;
        y: number;
        targetW: number;
        targetH: number;
      }
    | null
  >(null);
  const interactionRef = useRef<{
    kind: "drag" | "resize";
    id: OverviewWidgetId;
    startClientX: number;
    startClientY: number;
    dx: number;
    dy: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    targetX: number;
    targetY: number;
    targetW: number;
    targetH: number;
    active: boolean;
  } | null>(null);
  const [routineMenuOpen, setRoutineMenuOpen] = useState(false);
  const routineMenuRef = useRef<HTMLDivElement | null>(null);
  const isRunning = activeRunGame !== null;
  const defaultRoutine =
    routines.find((r) => r.isDefault) ?? routines[0] ?? null;

  useEffect(() => {
    const el = gridContainerRef.current;
    if (!el) return;
    let rafId: number | null = null;
    const commitWidth = () => {
      rafId = null;
      const w = Math.round(el.clientWidth);
      if (w > 0) {
        setGridWidth((prev) => (prev === w ? prev : w));
      }
    };
    commitWidth();
    const scheduleMeasure = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(commitWidth);
    };
    const ro = new ResizeObserver(scheduleMeasure);
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  useEffect(() => {
    if (!routineMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (
        routineMenuRef.current &&
        !routineMenuRef.current.contains(e.target as Node)
      ) {
        setRoutineMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [routineMenuOpen]);

  const activeGames = useMemo(
    () => GAME_LIST.filter((g) => enabledGames.includes(g.id)),
    [enabledGames]
  );

  const scanGameMap = useMemo(() => {
    const m = new Map<string, EnvironmentScan["games"][number]>();
    for (const g of scan?.games ?? []) m.set(g.id, g);
    return m;
  }, [scan]);

  const latestResultMap = useMemo(() => {
    const m = new Map<string, GameRunResult>();
    for (const r of history.latest?.results ?? []) m.set(r.game, r);
    return m;
  }, [history.latest]);

  const latestResultFor = (id: GameId): GameRunResult | undefined =>
    latestResultMap.get(id);

  const validCaptures = useMemo(() => {
    const automatedActive = activeGames.filter((g) => !g.launcherOnly);
    return automatedActive
      .map((game) => {
        const probe = scanGameMap.get(game.id);
        const last = latestResultMap.get(game.id);
        const shot = last?.screenshot_path ?? probe?.latest_screenshot ?? null;
        if (!shot) return null;
        const parsed =
          parseCaptureTimestamp(shot) ??
          parseCaptureTimestamp(history.latest?.timestamp);
        const status: "success" | "failed" | null = last
          ? last.status === "success"
            ? "success"
            : "failed"
          : null;
        return {
          game,
          shot,
          timestamp: parsed ? formatCaptureDateTime(parsed) : null,
          relativeTime: parsed
            ? formatRelativeTimestamp(parsed.toISOString())
            : null,
          status,
        };
      })
      .filter((e): e is NonNullable<typeof e> => e !== null);
  }, [activeGames, scanGameMap, latestResultMap, history.latest?.timestamp]);

  const recentRunsSummary = useMemo(
    () =>
      history.runs.slice(0, 20).map((run) => {
        const totalSec = run.results.reduce(
          (acc, r) => acc + (r.duration_sec ?? 0),
          0
        );
        const passed = run.results.filter((r) => r.status === "success").length;
        const total = run.results.length;
        const allOk = run.exit_code === 0 && passed === total;
        return { run, totalSec, passed, total, allOk };
      }),
    [history.runs]
  );

  const scheduleSummary = !schedule
    ? "Loading schedule..."
    : schedule.mode === "daily"
    ? `Scheduled daily at ${schedule.time}`
    : schedule.mode === "logon"
    ? "Scheduled at sign-in"
    : "Manual runs only";

  const handleAddWidget = (
    rawId: string,
    slot?: { x: number; y: number } | null
  ) => {
    const id = rawId as OverviewWidgetId;
    if (safeWidgets.some((w) => w.id === id)) return;
    const meta = WIDGET_CATALOG.find((c) => c.id === id);
    const w = meta?.defaultW ?? 3;
    const h = meta?.defaultH ?? 1;
    const resolvedSlot = slot ?? targetSlot;
    if (resolvedSlot) {
      onChangeWidgets(
        placeWidgetAt(
          safeWidgets,
          { id, x: resolvedSlot.x, y: resolvedSlot.y, w, h },
          getWidgetLimits
        )
      );
      setTargetSlot(null);
    } else {
      const free = findNextFreeSlot(safeWidgets, w, h);
      onChangeWidgets([...safeWidgets, { id, x: free.x, y: free.y, w, h }]);
    }
  };

  const handleAddMultipleWidgets = (ids: string[]) => {
    let current = [...safeWidgets];
    let added = false;
    for (const rawId of ids) {
      const id = rawId as OverviewWidgetId;
      if (current.some((w) => w.id === id)) continue;
      const meta = WIDGET_CATALOG.find((c) => c.id === id);
      const w = meta?.defaultW ?? 3;
      const h = meta?.defaultH ?? 1;
      const free = findNextFreeSlot(current, w, h);
      current = [...current, { id, x: free.x, y: free.y, w, h }];
      added = true;
    }
    if (added) {
      onChangeWidgets(current);
    }
  };

  const handleUpdateWidgetConfig = (
    id: OverviewWidgetId,
    nextCfg: Record<string, unknown>
  ) => {
    onChangeWidgets(
      safeWidgets.map((w) => (w.id === id ? { ...w, config: nextCfg } : w))
    );
  };

  const handleApplyPreset = (presetId: string) => {
    if (onApplyLayoutPreset) {
      onApplyLayoutPreset(presetId);
    } else {
      const preset = OVERVIEW_LAYOUT_PRESETS.find((p) => p.id === presetId);
      if (preset) {
        onChangeWidgets(normalizeGridLayout(preset.widgets, getWidgetLimits));
      }
    }
    setTargetSlot(null);
    setGalleryOpen(false);
  };

  const handleRemoveWidget = (id: OverviewWidgetId) => {
    onChangeWidgets(safeWidgets.filter((w) => w.id !== id));
  };

  const widgetsRef = useRef(safeWidgets);
  widgetsRef.current = safeWidgets;
  const onChangeWidgetsRef = useRef(onChangeWidgets);
  onChangeWidgetsRef.current = onChangeWidgets;
  const gridWidthRef = useRef(gridWidth);
  gridWidthRef.current = gridWidth;

  // iOS/Android-style set-grid pointer drag & corner resize (zero ping-ponging, 100% WebView2 native)
  useEffect(() => {
    if (!editMode) {
      if (interactionRef.current?.kind === "drag") {
        const el = widgetElRefs.current[interactionRef.current.id];
        if (el) el.style.transform = "";
      }
      interactionRef.current = null;
      setInteraction(null);
      return;
    }

    let dragRafId: number | null = null;
    let draggedEl: HTMLDivElement | null = null;

    const applyDragTransform = () => {
      dragRafId = null;
      const st = interactionRef.current;
      if (!st || st.kind !== "drag" || !st.active) return;
      const el = widgetElRefs.current[st.id];
      if (el) {
        el.style.transform = `translate3d(${st.dx}px, ${st.dy}px, 0) scale(1.018)`;
        draggedEl = el;
      }
    };

    const clearDragTransform = () => {
      if (dragRafId !== null) {
        window.cancelAnimationFrame(dragRafId);
        dragRafId = null;
      }
      if (draggedEl) {
        draggedEl.style.transform = "";
        draggedEl = null;
      }
      const st = interactionRef.current;
      if (st) {
        const el = widgetElRefs.current[st.id];
        if (el) el.style.transform = "";
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const st = interactionRef.current;
      if (!st) return;
      const dx = e.clientX - st.startClientX;
      const dy = e.clientY - st.startClientY;
      let justActivated = false;
      if (!st.active) {
        if (Math.hypot(dx, dy) < 5) return;
        st.active = true;
        justActivated = true;
      }

      st.dx = dx;
      st.dy = dy;

      const colWidth =
        (Math.max(320, gridWidthRef.current) - GRID_GAP * (GRID_COLS - 1)) /
        GRID_COLS;
      const stepX = colWidth + GRID_GAP;
      const stepY = GRID_ROW_HEIGHT + GRID_GAP;

      if (st.kind === "drag") {
        if (dragRafId === null) {
          dragRafId = window.requestAnimationFrame(applyDragTransform);
        }
        const nextX = Math.max(
          0,
          Math.min(GRID_COLS - st.origW, Math.round(st.origX + dx / stepX))
        );
        const nextY = Math.max(0, Math.round(st.origY + dy / stepY));
        if (justActivated || nextX !== st.targetX || nextY !== st.targetY) {
          st.targetX = nextX;
          st.targetY = nextY;
          setInteraction({
            kind: "drag",
            id: st.id,
            targetX: nextX,
            targetY: nextY,
            w: st.origW,
            h: st.origH,
          });
        }
      } else {
        const meta = WIDGET_CATALOG.find((c) => c.id === st.id);
        const minW = meta?.minW ?? 2;
        const maxW = Math.min(GRID_COLS - st.origX, meta?.maxW ?? GRID_COLS);
        const minH = meta?.minH ?? 1;
        const maxH = meta?.maxH ?? 3;
        const nextW = Math.max(
          minW,
          Math.min(maxW, Math.round(st.origW + dx / stepX))
        );
        const nextH = Math.max(
          minH,
          Math.min(maxH, Math.round(st.origH + dy / stepY))
        );
        if (justActivated || nextW !== st.targetW || nextH !== st.targetH) {
          st.targetW = nextW;
          st.targetH = nextH;
          setInteraction({
            kind: "resize",
            id: st.id,
            x: st.origX,
            y: st.origY,
            targetW: nextW,
            targetH: nextH,
          });
        }
      }
    };

    const onPointerUp = () => {
      const st = interactionRef.current;
      clearDragTransform();
      if (st?.active) {
        if (st.kind === "drag") {
          const next = moveGridWidget(
            widgetsRef.current,
            st.id,
            st.targetX,
            st.targetY
          );
          onChangeWidgetsRef.current(next);
        } else {
          const next = resizeGridWidget(
            widgetsRef.current,
            st.id,
            st.targetW,
            st.targetH,
            getWidgetLimits
          );
          onChangeWidgetsRef.current(next);
        }
      }
      interactionRef.current = null;
      setInteraction(null);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      clearDragTransform();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [editMode]);

  const renderWidgetBody = (
    item: GridWidgetItem,
    cols: number,
    rows: number
  ) => {
    const id = item.id;
    const config = item.config;
    const mappedGameId = GAME_WIDGET_TO_ID[id];
    if (mappedGameId) {
      const game = GAMES[mappedGameId];
      if (initialLoading) {
        return (
          <div className="h-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 min-h-[178px] flex flex-col justify-between">
            <div className="space-y-2">
              <div className="skeleton-box h-4 w-32 rounded" />
              <div className="skeleton-box h-3 w-20 rounded" />
            </div>
            <div className="space-y-2">
              <div className="skeleton-box h-3 w-24 rounded" />
              <div className="skeleton-box h-3 w-16 rounded" />
            </div>
          </div>
        );
      }

      const probe = scanGameMap.get(game.id);
      const last = latestResultFor(game.id);
      const isThisRunning = activeRunGame === game.id || activeRunGame === "All";
      const runtime = gameRuntime?.[game.id] ?? null;
      const isGameOpen = Boolean(runtime?.running);
      const isLaunchingThis = launchingGame === game.id;
      const isStoppingThis = stoppingGame === game.id;
      const ok = last?.status === "success";
      const failed = last && last.status !== "success";
      const quickAction = config?.quickAction === "launch" ? "launch" : "run";
      const isExpanded = rows >= 2;

      // Connected stamina info for bottom hairline micro-bar & expanded telemetry
      let staminaInfo: {
        label: string;
        cur: number;
        max: number;
        recoverySec: number;
      } | null = null;
      let extraCue: string | null = null;

      if (game.id === "GenshinImpact" && hoyolabNotes?.connected && hoyolabNotes.genshin) {
        const g = hoyolabNotes.genshin;
        staminaInfo = {
          label: "Resin",
          cur: g.current_resin,
          max: g.max_resin,
          recoverySec: g.resin_recovery_time,
        };
        extraCue = g.transformer_ready
          ? "Transformer ready"
          : `${g.finished_task_num}/${g.total_task_num} commissions · ${g.current_expedition_num}/${g.max_expedition_num} exp`;
      } else if (game.id === "StarRail" && hoyolabNotes?.connected && hoyolabNotes.star_rail) {
        const h = hoyolabNotes.star_rail;
        staminaInfo = {
          label: "Trailblaze Power",
          cur: h.current_stamina,
          max: h.max_stamina,
          recoverySec: h.stamina_recover_time,
        };
        extraCue =
          h.current_reserve_stamina > 0
            ? `+${h.current_reserve_stamina} reserve · ${h.current_train_score}/${h.max_train_score} training`
            : `${h.current_train_score}/${h.max_train_score} training · ${h.accepted_epedition_num}/${h.total_expedition_num} assign`;
      } else if (game.id === "ZenlessZoneZero" && hoyolabNotes?.connected && hoyolabNotes.zzz) {
        const z = hoyolabNotes.zzz;
        staminaInfo = {
          label: "Battery Charge",
          cur: z.energy_current,
          max: z.energy_max,
          recoverySec: z.energy_restore_sec,
        };
        extraCue = `${z.vitality_current}/${z.vitality_max} daily · ${z.bounty_num}/${z.bounty_total} bounties`;
      } else if (game.id === "Endfield" && endfieldNotes?.connected && endfieldNotes.note) {
        const e = endfieldNotes.note;
        staminaInfo = {
          label: "Sanity",
          cur: e.current_sanity,
          max: e.max_sanity,
          recoverySec: e.sanity_recovery_sec,
        };
        extraCue = `${e.daily_activation}/${e.max_daily_activation} daily · BP Lv.${e.bp_level}`;
      } else if (game.id === "Arknights" && arknightsNotes?.connected && arknightsNotes.note) {
        const a = arknightsNotes.note;
        staminaInfo = {
          label: "Sanity",
          cur: a.current_ap,
          max: a.max_ap,
          recoverySec: a.ap_recovery_sec,
        };
        extraCue = `Drones ${a.base_drones}/${a.base_drones_max} · ${a.recruit_finished} recruit ready`;
      } else if (game.id === "Nikke" && nikkeNotes?.connected && nikkeNotes.note) {
        extraCue = `Outpost Lv.${nikkeNotes.note.outpost_level} · Synchro Lv.${nikkeNotes.note.synchro_level}`;
      } else if (game.id === "Morimens" && morimensProfile?.connected && morimensProfile.profile) {
        extraCue = `Keeper Lv.${morimensProfile.profile.level} · ${morimensProfile.profile.collection_count.toLocaleString()} collected`;
      } else if (game.id === "WutheringWaves" && wuwaProfile?.connected) {
        const live = computeWuwaWaveplatesLive(wuwaProfile);
        const maxAct =
          wuwaProfile.max_activity_points > 0 ? wuwaProfile.max_activity_points : 100;
        staminaInfo = {
          label: "Waveplates",
          cur: live.cur,
          max: live.max,
          recoverySec: live.recoverySec,
        };
        extraCue =
          wuwaProfile.stored_waveplates > 0
            ? `+${wuwaProfile.stored_waveplates} solvent · ${wuwaProfile.activity_points}/${maxAct} activity`
            : `${wuwaProfile.activity_points}/${maxAct} activity · UL ${wuwaProfile.level}`;
      } else if (game.id === "FateGrandOrder" && fgoProfile?.connected && fgoProfile.profile) {
        const fp = fgoProfile.profile;
        const activeCount = fp.active_events.length + fp.active_campaigns.length;
        extraCue = [
          `Lv. ${fp.account.master_level}`,
          fp.account.region,
          fp.decks.length > 0
            ? `${fp.decks.length} ${fp.decks.length === 1 ? "deck" : "decks"}`
            : null,
          activeCount > 0 ? `${activeCount} active` : null,
        ]
          .filter(Boolean)
          .join(" · ");
      }

      const staminaPct =
        staminaInfo && staminaInfo.max > 0
          ? Math.min(100, Math.round((staminaInfo.cur / staminaInfo.max) * 100))
          : null;
      const staminaNearCap = staminaPct !== null && staminaPct >= 85;

      const akRareTag =
        game.id === "Arknights" && arknightsNotes?.connected && arknightsNotes.note
          ? arknightsNotes.note.recruit_has_top_op
            ? "Top Op"
            : arknightsNotes.note.recruit_has_senior_op
            ? "Senior Op"
            : null
          : null;

      const renderLaunchOrStopButton = (isSecondary: boolean) =>
        isGameOpen ? (
          <button
            type="button"
            disabled={isStoppingThis}
            onClick={(e) => {
              e.stopPropagation();
              onStopGame?.(game.id);
            }}
            title={`Close ${game.name}`}
            aria-label={`Close ${game.name}`}
            className={cn(
              "btn-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)] hover:bg-[var(--danger-hover)] disabled:opacity-45",
              isSecondary ? "transition-opacity duration-150" : ""
            )}
          >
            <Square className="h-3 w-3 fill-current" />
          </button>
        ) : (
          <button
            type="button"
            disabled={isLaunchingThis}
            onClick={(e) => {
              e.stopPropagation();
              onLaunchGame(game.id);
            }}
            title={`Launch ${game.name}`}
            aria-label={`Launch ${game.name}`}
            className={cn(
              "btn-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-opacity duration-150 disabled:opacity-45",
              isSecondary
                ? "bg-[var(--bg-sidebar)]/85 text-[var(--text-muted)] opacity-0 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] group-hover:opacity-100 focus-visible:opacity-100"
                : "bg-[var(--bg-elevated)]/95 text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)]"
            )}
          >
            {isLaunchingThis ? (
              <ThinkingOrb variant="braille" color={game.accent} />
            ) : (
              <Gamepad2
                className="h-3.5 w-3.5"
                style={isSecondary ? undefined : { color: game.accent }}
              />
            )}
          </button>
        );

      const renderRunBotButton = (isSecondary: boolean) => (
        <button
          type="button"
          disabled={isRunning}
          onClick={(e) => {
            e.stopPropagation();
            onRun(game.id);
          }}
          title={`Run ${game.shortName} dailies`}
          aria-label={`Run ${game.shortName} dailies`}
          className={cn(
            "btn-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-opacity duration-150 disabled:opacity-35",
            isSecondary
              ? "bg-[var(--bg-sidebar)]/85 text-[var(--text-muted)] opacity-0 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] group-hover:opacity-100 focus-visible:opacity-100"
              : "bg-[var(--bg-elevated)]/95 text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)]"
          )}
        >
          {isThisRunning ? (
            <ThinkingOrb variant="braille" color={game.accent} />
          ) : (
            <Play className="h-3 w-3 translate-x-[0.5px] fill-current" />
          )}
        </button>
      );

      return (
        <div
          onClick={() => onSelectGame(game.id)}
          className={cn(
            "surface-card card-interactive group relative h-full overflow-hidden rounded-xl p-4 cursor-pointer",
            isThisRunning ? "ring-1 ring-[var(--border-strong)]" : ""
          )}
        >
          {/* Right-aligned Braille/ASCII art accent */}
          <div
            className={cn(
              "pointer-events-none absolute inset-y-0 right-0 w-[82%] transition-opacity duration-200",
              isThisRunning ? "opacity-100" : "opacity-80 group-hover:opacity-100"
            )}
            style={{
              maskImage:
                "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.25) 28%, rgba(0,0,0,0.75) 56%, black 85%)",
              WebkitMaskImage:
                "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.25) 28%, rgba(0,0,0,0.75) 56%, black 85%)",
            }}
          >
            <BrailleArtCanvas
              imageSrc={imageFor(game.id)}
              motif={motifFor(game.id)}
              anchor="center"
              active={isThisRunning}
              density="card"
              className="h-full w-full"
            />
          </div>

          <div className="relative z-10 flex h-full flex-col justify-between min-h-[146px]">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{
                      backgroundColor: isGameOpen
                        ? "var(--tone-success)"
                        : game.accent,
                    }}
                  />
                  <span className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                    {game.name}
                  </span>
                  {game.statusBadge && (
                    <span
                      title={
                        game.statusBadge.detail
                          ? `${game.statusBadge.label} · ${game.statusBadge.detail}`
                          : game.statusBadge.label
                      }
                      className="shrink-0 rounded-full border border-[var(--tone-warning)]/25 bg-[var(--tone-warning)]/12 px-2 py-0.5 text-[10px] font-medium leading-none text-[var(--tone-warning)]"
                    >
                      {game.statusBadge.label}
                    </span>
                  )}
                </div>
                <div className="mt-1 flex items-center gap-2 text-[12px] text-[var(--text-muted)]">
                  <span className="truncate">
                    {game.launcherOnly
                      ? probe?.game_detected
                        ? "Direct launcher"
                        : game.id === "WutheringWaves"
                        ? "Path not set"
                        : game.id === "FateGrandOrder"
                        ? "Chaldea hub"
                        : "Steam launcher"
                      : `${game.botName}${probe && !probe.bot_detected ? " (not found)" : ""}`}
                  </span>
                  {isGameOpen && !game.launcherOnly && (
                    <span className="tabular-nums-ui inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--tone-success)]/14 px-2 py-0.5 text-[10.5px] font-medium text-[var(--tone-success)] backdrop-blur-sm">
                      <span>Playing</span>
                      <span>
                        <LiveSessionClock
                          entry={runtime}
                          runtimeSyncedAtMs={effectiveRuntimeSyncedAtMs}
                        />
                      </span>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {game.launcherOnly ? (
                  renderLaunchOrStopButton(false)
                ) : quickAction === "launch" ? (
                  <>
                    {renderRunBotButton(true)}
                    {renderLaunchOrStopButton(false)}
                  </>
                ) : (
                  <>
                    {renderLaunchOrStopButton(true)}
                    {renderRunBotButton(false)}
                  </>
                )}
              </div>
            </div>

            {/* Expanded telemetry details when stretched to 2 rows (non-duplicate, borderless hairline) */}
            {isExpanded && (staminaInfo || extraCue || (runtime && runtime.total_seconds > 0)) && (
              <div className="my-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-y border-[var(--border-subtle)] py-2.5 text-[11.5px]">
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  {staminaInfo && (
                    <span className="tabular-nums-ui text-[var(--text-secondary)]">
                      <span className="text-[var(--text-muted)]">{staminaInfo.label}:</span>{" "}
                      <span
                        className={cn(
                          "font-medium",
                          staminaNearCap
                            ? "text-[var(--tone-warning)]"
                            : "text-[var(--text-primary)]"
                        )}
                      >
                        {staminaInfo.recoverySec <= 0
                          ? "Full"
                          : `Full in ${formatEtaShort(staminaInfo.recoverySec)}`}
                      </span>
                    </span>
                  )}
                  {extraCue && (
                    <span className="tabular-nums-ui truncate text-[var(--text-muted)]">
                      {extraCue}
                    </span>
                  )}
                </div>
                {runtime && runtime.total_seconds > 0 && (
                  <span className="tabular-nums-ui shrink-0 text-[11px] text-[var(--text-subtle)]">
                    {runtime.today_seconds > 0
                      ? `${formatPlaytime(runtime.today_seconds)} today · `
                      : ""}
                    {formatPlaytime(runtime.total_seconds)} total
                  </span>
                )}
              </div>
            )}

            <div className="mt-auto flex items-end justify-between gap-2 pt-3">
              <div className="min-w-0">
                {game.launcherOnly ? (
                  <>
                    <div className="flex items-center gap-1.5 text-[12px]">
                      {isGameOpen ? (
                        <>
                          <ThinkingOrb variant="matrix" color={game.accent} size="sm" />
                          <span
                            className="tabular-nums-ui inline-flex items-baseline gap-1.5 font-medium"
                            style={{ color: game.accent }}
                          >
                            <span>Playing</span>
                            <span className="opacity-85">
                              <LiveSessionClock
                                entry={runtime}
                                runtimeSyncedAtMs={effectiveRuntimeSyncedAtMs}
                              />
                            </span>
                          </span>
                        </>
                      ) : (
                        <>
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: game.accent }}
                          />
                          {game.id === "WutheringWaves" ? (
                            wuwaProfile?.connected ? (
                              <span className="flex items-baseline gap-2 min-w-0">
                                <span className="truncate text-[var(--text-secondary)]">
                                  {wuwaProfile.name || "Rover"}
                                </span>
                                {wuwaProfile.level > 0 && (
                                  <span className="tabular-nums-ui shrink-0 text-[11px] text-[var(--text-muted)]">
                                    UL {wuwaProfile.level}
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="text-[var(--text-secondary)]">
                                Kuro Pass &amp; Convene
                              </span>
                            )
                          ) : game.id === "FateGrandOrder" ? (
                            fgoProfile?.connected && fgoProfile.profile ? (
                              <span className="flex items-baseline gap-2 min-w-0">
                                <span className="truncate text-[var(--text-secondary)]">
                                  {fgoProfile.profile.account.master_name || "Master"}
                                </span>
                                {fgoProfile.profile.account.master_level > 0 && (
                                  <span className="tabular-nums-ui shrink-0 text-[11px] text-[var(--text-muted)]">
                                    Lv. {fgoProfile.profile.account.master_level}
                                  </span>
                                )}
                                <span className="font-mono-tech shrink-0 text-[10.5px] text-[var(--text-subtle)]">
                                  {fgoProfile.profile.account.region}
                                </span>
                              </span>
                            ) : (
                              <span className="text-[var(--text-secondary)]">
                                Rayshift &amp; Atlas Academy
                              </span>
                            )
                          ) : morimensProfile?.profile ? (
                            <span className="flex items-baseline gap-2 min-w-0">
                              <span className="truncate text-[var(--text-secondary)]">
                                {morimensProfile.profile.name}
                              </span>
                              <span className="tabular-nums-ui shrink-0 text-[11px] text-[var(--text-muted)]">
                                Lv. {morimensProfile.profile.level}
                              </span>
                            </span>
                          ) : (
                            <span className="text-[var(--text-secondary)]">
                              Profile viewer
                            </span>
                          )}
                        </>
                      )}
                    </div>
                    <div className="tabular-nums-ui mt-1 text-[11.5px] text-[var(--text-muted)]">
                      {runtime && runtime.total_seconds > 0
                        ? `${formatPlaytime(runtime.total_seconds)} played${
                            runtime.today_seconds > 0
                              ? ` (${formatPlaytime(runtime.today_seconds)} today)`
                              : ""
                          }`
                        : game.id === "WutheringWaves"
                        ? wuwaProfile?.connected && staminaInfo
                          ? `${staminaInfo.cur}/${staminaInfo.max} Waveplates`
                          : "Sign in via Kuro Pass"
                        : game.id === "FateGrandOrder"
                        ? fgoProfile?.connected && fgoProfile.profile && staminaInfo
                          ? `${staminaInfo.cur}/${staminaInfo.max} AP · ${fgoProfile.profile.daily_gate.training_class}`
                          : "Link Friend Code"
                        : morimensProfile?.profile
                        ? `${morimensProfile.profile.collection_count.toLocaleString()} collected`
                        : "Link UID via Eremora"}
                    </div>
                    {game.id === "WutheringWaves" && wuwaProfile?.connected && staminaInfo && (
                      <div className="tabular-nums-ui mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                        <GameEnergyIcon
                          gameId="WutheringWaves"
                          className="h-3 w-3 shrink-0"
                          style={{ color: game.accent }}
                        />
                        <span
                          className={cn(
                            "font-medium",
                            staminaNearCap
                              ? "text-[var(--tone-warning)]"
                              : "text-[var(--text-secondary)]"
                          )}
                        >
                          {staminaInfo.cur}/{staminaInfo.max}
                        </span>
                        {wuwaProfile.stored_waveplates > 0 && (
                          <span className="text-[var(--text-subtle)]">
                            +{wuwaProfile.stored_waveplates}
                          </span>
                        )}
                      </div>
                    )}
                    {game.id === "FateGrandOrder" &&
                      fgoProfile?.connected &&
                      fgoProfile.profile &&
                      staminaInfo && (
                        <div className="tabular-nums-ui mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                          <GameEnergyIcon
                            gameId="FateGrandOrder"
                            className="h-3 w-3 shrink-0"
                            style={{ color: game.accent }}
                          />
                          <span
                            className={cn(
                              "font-medium",
                              staminaNearCap
                                ? "text-[var(--tone-warning)]"
                                : "text-[var(--text-secondary)]"
                            )}
                          >
                            {staminaInfo.cur}/{staminaInfo.max} AP
                          </span>
                          {fgoProfile.profile.decks.length > 0 && (
                            <span className="text-[var(--text-subtle)]">
                              · {fgoProfile.profile.decks.length}{" "}
                              {fgoProfile.profile.decks.length === 1 ? "deck" : "decks"}
                            </span>
                          )}
                        </div>
                      )}
                  </>
                ) : (
                  <>
                    <div className="flex items-center gap-1.5 text-[12px]">
                      {isThisRunning ? (
                        <>
                          <ThinkingOrb
                            variant="matrix"
                            color={game.accent}
                            size="sm"
                          />
                          <span style={{ color: game.accent }}>Running</span>
                        </>
                      ) : ok ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--tone-success)]" />
                          <span className="text-[var(--tone-success)]">Completed</span>
                        </>
                      ) : failed ? (
                        <>
                          <XCircle className="h-3.5 w-3.5 text-[var(--tone-error)]" />
                          <span className="text-[var(--tone-error)]">Needs attention</span>
                        </>
                      ) : (
                        <>
                          <Clock className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                          <span className="text-[var(--text-muted)]">Idle</span>
                        </>
                      )}
                    </div>
                    <div className="tabular-nums-ui mt-1 text-[11.5px] text-[var(--text-muted)]">
                      {last?.duration_sec
                        ? formatDuration(last.duration_sec)
                        : "No runs yet"}
                    </div>
                  </>
                )}
                {(hoyolabNotes?.connected ||
                  (game.id === "Endfield" && endfieldNotes?.connected) ||
                  (game.id === "Nikke" && nikkeNotes?.connected) ||
                  (game.id === "Arknights" && arknightsNotes?.connected)) && (
                  <div className="mt-1.5">
                    <HoyolabCompactStats
                      gameId={game.id}
                      notes={hoyolabNotes}
                      endfieldNotes={endfieldNotes}
                      nikkeNotes={nikkeNotes}
                      arknightsNotes={arknightsNotes}
                    />
                  </div>
                )}
                {game.id === "FateGrandOrder" &&
                  fgoProfile?.connected &&
                  fgoProfile.profile && (
                    <div className="tabular-nums-ui mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                      <GameEnergyIcon
                        gameId="FateGrandOrder"
                        className="h-3 w-3 shrink-0"
                        style={{ color: game.accent }}
                      />
                      <span className="truncate font-medium text-[var(--text-secondary)]">
                        {fgoProfile.profile.account.master_name || "Master"}
                      </span>
                      {fgoProfile.profile.account.master_level > 0 && (
                        <span>Lv.{fgoProfile.profile.account.master_level}</span>
                      )}
                      <span className="font-mono-tech text-[10px] text-[var(--text-subtle)]">
                        {fgoProfile.profile.account.region}
                      </span>
                    </div>
                  )}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {akRareTag && (
                  <span
                    title={`${akRareTag} recruitment tag spotted in Arknights`}
                    className="inline-flex h-5 shrink-0 items-center rounded-full bg-[var(--tone-warning)]/16 px-2 text-[10px] font-medium text-[var(--tone-warning)] backdrop-blur-sm"
                  >
                    {akRareTag}
                  </span>
                )}

                {(() => {
                  let ci: { signed: boolean; onClaim?: () => Promise<void> } | null = null;
                  if (
                    game.id === "GenshinImpact" &&
                    hoyolabCheckin?.connected &&
                    hoyolabCheckin.genshin
                  ) {
                    ci = {
                      signed: hoyolabCheckin.genshin.signed,
                      onClaim: onClaimHoyolabCheckin
                        ? () => onClaimHoyolabCheckin("GenshinImpact")
                        : undefined,
                    };
                  } else if (
                    game.id === "StarRail" &&
                    hoyolabCheckin?.connected &&
                    hoyolabCheckin.star_rail
                  ) {
                    ci = {
                      signed: hoyolabCheckin.star_rail.signed,
                      onClaim: onClaimHoyolabCheckin
                        ? () => onClaimHoyolabCheckin("StarRail")
                        : undefined,
                    };
                  } else if (
                    game.id === "ZenlessZoneZero" &&
                    hoyolabCheckin?.connected &&
                    hoyolabCheckin.zzz
                  ) {
                    ci = {
                      signed: hoyolabCheckin.zzz.signed,
                      onClaim: onClaimHoyolabCheckin
                        ? () => onClaimHoyolabCheckin("ZenlessZoneZero")
                        : undefined,
                    };
                  } else if (
                    game.id === "Endfield" &&
                    endfieldNotes?.connected &&
                    endfieldNotes.note
                  ) {
                    ci = {
                      signed: endfieldNotes.note.attendance_done,
                      onClaim: onClaimEndfieldAttendance,
                    };
                  }
                  if (!ci) return null;
                  if (ci.signed) {
                    return (
                      <span
                        title="Daily web check-in claimed"
                        className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-[var(--tone-success)]/14 px-2 text-[10px] font-medium text-[var(--tone-success)] backdrop-blur-sm"
                      >
                        <CheckCircle2 className="h-2.5 w-2.5" />
                        <span>Checked in</span>
                      </span>
                    );
                  }
                  if (!ci.onClaim) return null;
                  const claiming =
                    claimingCheckinGame === game.id || claimingCheckinGame === "All";
                  return (
                    <button
                      type="button"
                      disabled={Boolean(claimingCheckinGame)}
                      onClick={(e) => {
                        e.stopPropagation();
                        void ci?.onClaim?.();
                      }}
                      title={`Claim ${game.shortName} daily web check-in`}
                      className="btn-press inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-[var(--bg-elevated)]/95 px-2 text-[10.5px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)] disabled:opacity-45"
                    >
                      <CalendarCheck className="h-3 w-3 text-[var(--tone-success)]" />
                      <span>{claiming ? "Claiming..." : "Check in"}</span>
                    </button>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (id === "action_queue") {
      return (
        <ActionQueueWidget
          cols={cols}
          rows={rows}
          config={config}
          enabledGames={enabledGames}
          hoyolabNotes={hoyolabNotes}
          hoyolabCheckin={hoyolabCheckin}
          claimingCheckinGame={claimingCheckinGame}
          onClaimHoyolabCheckin={onClaimHoyolabCheckin}
          onClaimEndfieldAttendance={onClaimEndfieldAttendance}
          onClaimAllCheckins={onClaimAllCheckins}
          endfieldNotes={endfieldNotes}
          arknightsNotes={arknightsNotes}
          morimensProfile={morimensProfile}
          wuwaProfile={wuwaProfile}
          fgoProfile={fgoProfile}
          endgameSummary={endgameSummary}
          history={history}
          isRunning={isRunning}
          onSelectGame={onSelectGame}
          onRunGame={(g) => onRun(g)}
          onViewRunLog={onViewRunLog}
          onOpenRedeemCodes={() => {
            if (!safeWidgets.some((w) => w.id === "redeem_codes")) {
              handleAddWidget("redeem_codes");
            } else {
              const el = document.querySelector('[data-widget-id="redeem_codes"]');
              el?.scrollIntoView({ behavior: "smooth", block: "center" });
            }
          }}
        />
      );
    }

    if (id === "launch_dock") {
      return (
        <LaunchDockWidget
          cols={cols}
          rows={rows}
          config={config}
          enabledGames={enabledGames}
          hoyolabNotes={hoyolabNotes}
          endfieldNotes={endfieldNotes}
          arknightsNotes={arknightsNotes}
          nikkeNotes={nikkeNotes}
          morimensProfile={morimensProfile}
          wuwaProfile={wuwaProfile}
          fgoProfile={fgoProfile}
          gameRuntime={gameRuntime}
          runtimeSyncedAtMs={effectiveRuntimeSyncedAtMs}
          activeRunGame={activeRunGame}
          launchingGame={launchingGame}
          stoppingGame={stoppingGame}
          onSelectGame={onSelectGame}
          onRunGame={(g) => onRun(g)}
          onLaunchGame={onLaunchGame}
          onStopGame={onStopGame}
        />
      );
    }

    if (id === "playtime_pulse") {
      return (
        <PlaytimePulseWidget
          cols={cols}
          rows={rows}
          config={config}
          gameRuntime={gameRuntime}
          runtimeSyncedAtMs={effectiveRuntimeSyncedAtMs}
          enabledGames={enabledGames}
          launchingGame={launchingGame}
          stoppingGame={stoppingGame}
          onLaunchGame={onLaunchGame}
          onStopGame={onStopGame}
          onSelectGame={onSelectGame}
        />
      );
    }

    if (id === "daily_radar") {
      return (
        <DailyRadarWidget
          cols={cols}
          rows={rows}
          config={config}
          hoyolabNotes={hoyolabNotes}
          endfieldNotes={endfieldNotes}
          arknightsNotes={arknightsNotes}
          wuwaProfile={wuwaProfile}
          fgoProfile={fgoProfile}
          enabledGames={enabledGames}
          onSelectGame={onSelectGame}
          onRefreshNotes={() => {
            if (hoyolabNotes?.connected) onRefreshHoyolab();
            if (endfieldNotes?.connected) onRefreshEndfield?.();
            if (arknightsNotes?.connected) onRefreshArknights?.();
            if (wuwaProfile?.connected) void onSyncWuwa?.(true);
            if (fgoProfile?.connected) onRefreshFgo?.(true);
          }}
          refreshingNotes={
            hoyolabSyncing ||
            Boolean(endfieldSyncing) ||
            Boolean(arknightsSyncing) ||
            Boolean(wuwaSyncing) ||
            Boolean(fgoSyncing)
          }
          onOpenSettings={onOpenSettings}
        />
      );
    }

    if (id === "currency_ledger") {
      return (
        <CurrencyLedgerWidget
          cols={cols}
          rows={rows}
          config={config}
          enabledGames={enabledGames}
          hoyolabConnected={Boolean(hoyolabNotes?.connected)}
          arknightsNotes={arknightsNotes}
          nikkeNotes={nikkeNotes}
          onSelectGame={onSelectGame}
          onOpenSettings={onOpenSettings}
        />
      );
    }

    if (id === "arknights_riic") {
      return (
        <ArknightsRiicWidget
          cols={cols}
          rows={rows}
          config={config}
          arknightsNotes={arknightsNotes}
          isRunning={isRunning}
          onRunGame={(g) => onRun(g)}
          onSelectGame={onSelectGame}
          onOpenSettings={onOpenSettings}
        />
      );
    }

    if (id === "automation_ops") {
      return (
        <AutomationOpsWidget
          cols={cols}
          rows={rows}
          config={config}
          isRunning={isRunning}
          schedule={schedule}
          hoyolabNotes={hoyolabNotes}
          endfieldNotes={endfieldNotes}
          arknightsNotes={arknightsNotes}
          wuwaProfile={wuwaProfile}
          fgoProfile={fgoProfile}
          onOpenSettings={onOpenSettings}
        />
      );
    }

    if (id === "live_screen") {
      return (
        <LiveScreenWidget
          cols={cols}
          rows={rows}
          config={config}
          isRunning={isRunning}
          activeRunGame={activeRunGame}
          onStopDailies={onStop}
          onOpenLightbox={(src, label, timestamp) =>
            onOpenScreenshot(src, label, null, {
              items: [{ src, label, timestamp: timestamp ?? undefined }],
              initialIndex: 0,
            })
          }
        />
      );
    }

    if (id === "stamina_tracker") {
      return (
        <StaminaTrackerWidget
          cols={cols}
          rows={rows}
          config={config}
          notes={hoyolabNotes}
          endfieldNotes={endfieldNotes}
          arknightsNotes={arknightsNotes}
          wuwaProfile={wuwaProfile}
          fgoProfile={fgoProfile}
          anyAccountConnected={Boolean(
            accountConnected?.hoyolab === true ||
              accountConnected?.endfield === true ||
              accountConnected?.arknights === true ||
              accountConnected?.wuwa === true ||
              accountConnected?.fgo === true
          )}
          enabledGames={enabledGames}
          syncing={
            hoyolabSyncing ||
            Boolean(endfieldSyncing) ||
            Boolean(arknightsSyncing) ||
            Boolean(wuwaSyncing) ||
            Boolean(fgoSyncing)
          }
          onRefresh={() => {
            if (accountConnected?.hoyolab === true || hoyolabNotes?.connected) onRefreshHoyolab();
            if (accountConnected?.endfield === true || endfieldNotes?.connected) onRefreshEndfield?.();
            if (accountConnected?.arknights === true || arknightsNotes?.connected) onRefreshArknights?.();
            if (accountConnected?.wuwa === true || wuwaProfile?.connected) void onSyncWuwa?.(true);
            if (accountConnected?.fgo === true || fgoProfile?.connected) onRefreshFgo?.(true);
          }}
          onOpenSettings={onOpenSettings}
          onSelectGame={onSelectGame}
        />
      );
    }

    if (id === "endgame_tracker") {
      return (
        <EndgameTrackerWidget
          cols={cols}
          rows={rows}
          config={config}
          endgame={endgameSummary}
          arknightsNotes={arknightsNotes}
          morimensProfile={morimensProfile}
          enabledGames={enabledGames}
          syncing={_endgameSyncing || Boolean(arknightsSyncing)}
          onRefresh={() => {
            onRefreshEndgame?.();
            if (arknightsNotes?.connected) onRefreshArknights?.();
          }}
          onOpenSettings={onOpenSettings}
          onSelectGame={onSelectGame}
        />
      );
    }

    if (id === "daily_checkins") {
      return (
        <DailyCheckinsWidget
          cols={cols}
          rows={rows}
          config={config}
          hoyolabCheckin={hoyolabCheckin}
          endfieldNotes={endfieldNotes}
          claimingGame={claimingCheckinGame}
          autoClaimEnabled={autoClaimDailyCheckins}
          onClaimHoyolab={onClaimHoyolabCheckin}
          onClaimEndfield={onClaimEndfieldAttendance}
          onClaimAll={onClaimAllCheckins}
          onOpenSettings={onOpenSettings}
          onSelectGame={onSelectGame}
        />
      );
    }

    if (id === "redeem_codes") {
      return (
        <RedeemCodesWidget
          cols={cols}
          rows={rows}
          config={config}
          connected={accountConnected?.hoyolab === true || Boolean(hoyolabNotes?.connected)}
          onOpenSettings={onOpenSettings}
        />
      );
    }

    if (id === "pity_tracker") {
      return (
        <PityTrackerWidget
          cols={cols}
          rows={rows}
          config={config}
          summaries={pitySummary ?? []}
          syncingGame={syncingPityGame ?? null}
          enabledGames={enabledGames}
          onSelectGame={onSelectGame}
          onSync={async (g) => {
            if (onSyncPity) await onSyncPity(g);
          }}
        />
      );
    }

    if (id === "quick_routines") {
      return (
        <QuickRoutinesWidget
          cols={cols}
          rows={rows}
          config={config}
          routines={routines}
          isRunning={isRunning}
          activeRoutineId={activeRoutineId}
          onRunRoutine={onRunRoutine}
          onStopRoutine={onStopRoutine}
          onOpenRoutines={onOpenRoutines}
        />
      );
    }

    if (id === "reset_countdowns") {
      return (
        <ResetCountdownsWidget
          cols={cols}
          rows={rows}
          config={config}
          serverRegion={serverRegion}
          wuwaRegion={wuwaProfile?.region ?? null}
          fgoRegion={fgoProfile?.profile?.account.region ?? null}
          onServerRegionChange={onServerRegionChange}
        />
      );
    }

    if (id === "today_progress") {
      return (
        <TodayProgressWidget
          cols={cols}
          rows={rows}
          config={config}
          enabledGames={enabledGames}
          history={history}
          hoyolabNotes={hoyolabNotes}
          endfieldNotes={endfieldNotes}
          gameRuntime={gameRuntime}
          onRunGame={(g) => onRun(g)}
          onRunRemaining={(pending) => {
            if (pending.length === 1) onRun(pending[0]);
            else onRun("All");
          }}
          onSelectGame={onSelectGame}
        />
      );
    }

    if (id === "bot_health") {
      return (
        <BotHealthWidget
          cols={cols}
          rows={rows}
          config={config}
          scan={scan}
          updates={updates}
          enabledGames={enabledGames}
          halcyonUpdateAvailable={halcyonUpdateAvailable}
          onOpenUpdates={onOpenUpdates}
          onOpenSettings={onOpenSettings}
          onLaunchUpdater={onLaunchUpdater}
        />
      );
    }

    if (id === "quick_notes") {
      return (
        <QuickNotesWidget
          cols={cols}
          rows={rows}
          config={config}
          items={quickNotes}
          onChangeItems={onChangeQuickNotes}
        />
      );
    }

    if (id === "captures") {
      const useHorizontalStrip =
        cols >= 6 && rows === 1 && validCaptures.length > 4;
      const gridColsClass =
        cols <= 3
          ? "grid-cols-2"
          : cols <= 5
          ? "grid-cols-3"
          : validCaptures.length <= 2
          ? "grid-cols-2"
          : validCaptures.length === 3
          ? "grid-cols-3"
          : "grid-cols-4";

      return (
        <WidgetFrame
          title="Latest completion captures"
          icon={<ImageIcon />}
          badge={
            validCaptures.length > 0 ? (
              <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                {validCaptures.length}
              </span>
            ) : null
          }
          actions={
            <button
              type="button"
              onClick={() => void openAutomationFolder().catch(() => {})}
              title="Open C:\Automation folder"
              className="btn-press inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <FolderOpen className="h-3 w-3" />
              <span>Open folder</span>
            </button>
          }
        >
          {validCaptures.length === 0 ? (
            <WidgetCalmState
              title="No captures yet"
              subtitle="Completion screenshots appear here after automated runs finish"
            />
          ) : useHorizontalStrip ? (
            <div className="flex flex-1 min-h-0 gap-2.5 overflow-x-auto pb-0.5">
              {validCaptures.map(
                ({ game, shot, relativeTime, status }) => (
                  <ScreenshotThumb
                    key={game.id}
                    path={shot}
                    label={game.shortName}
                    relativeTime={relativeTime}
                    status={status}
                    onOpen={(loadedSrc, lbl, fp) => {
                      const initialIndex = Math.max(
                        0,
                        validCaptures.findIndex((c) => c.shot === shot)
                      );
                      const items: LightboxItem[] = validCaptures.map(
                        (c, idx) => ({
                          src: idx === initialIndex ? loadedSrc : undefined,
                          label: c.game.name,
                          timestamp: c.timestamp,
                          filePath: c.shot,
                        })
                      );
                      onOpenScreenshot(loadedSrc, lbl, fp, {
                        items,
                        initialIndex,
                      });
                    }}
                    className="h-full w-[220px] shrink-0 min-h-[92px]"
                  />
                )
              )}
            </div>
          ) : (
            <div
              className={cn(
                "grid flex-1 min-h-0 gap-2.5 overflow-y-auto pr-0.5",
                gridColsClass
              )}
            >
              {validCaptures.map(
                ({ game, shot, relativeTime, status }) => (
                  <ScreenshotThumb
                    key={game.id}
                    path={shot}
                    label={cols <= 3 ? game.shortName : game.name}
                    relativeTime={relativeTime}
                    status={status}
                    onOpen={(loadedSrc, lbl, fp) => {
                      const initialIndex = Math.max(
                        0,
                        validCaptures.findIndex((c) => c.shot === shot)
                      );
                      const items: LightboxItem[] = validCaptures.map(
                        (c, idx) => ({
                          src: idx === initialIndex ? loadedSrc : undefined,
                          label: c.game.name,
                          timestamp: c.timestamp,
                          filePath: c.shot,
                        })
                      );
                      onOpenScreenshot(loadedSrc, lbl, fp, {
                        items,
                        initialIndex,
                      });
                    }}
                    className="h-full w-full min-h-[92px]"
                  />
                )
              )}
            </div>
          )}
        </WidgetFrame>
      );
    }

    const compactRuns = cols <= 4;

    return (
      <WidgetFrame
        title="Recent runs"
        icon={<History />}
        badge={
          history.runs.length > 0 ? (
            <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
              {history.runs.length} total
            </span>
          ) : null
        }
        actions={
          onOpenHistory ? (
            <button
              type="button"
              onClick={onOpenHistory}
              className="btn-press inline-flex items-center gap-1 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <span>View all</span>
              <ArrowUpRight className="h-3 w-3" />
            </button>
          ) : null
        }
        bodyClassName="-mx-1.5"
      >
        {initialLoading ? (
          <div className="divide-y divide-[var(--border-subtle)] px-1.5">
            {[0, 1, 2].map((n) => (
              <div key={n} className="flex items-center justify-between py-3">
                <div className="skeleton-box h-3.5 w-48 rounded" />
                <div className="skeleton-box h-3.5 w-24 rounded" />
              </div>
            ))}
          </div>
        ) : history.runs.length === 0 ? (
          <WidgetCalmState
            title="No run history yet"
            subtitle="Completed daily and routine runs from C:\Automation\logs appear here"
          />
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[var(--border-subtle)] px-1.5 pr-1">
            {recentRunsSummary.map(({ run, totalSec, passed, total, allOk }, idx) => {
              return (
                <div
                  key={`${run.timestamp ?? idx}-${idx}`}
                  className="row-interactive flex items-center justify-between gap-2.5 rounded-md px-2 py-2 text-[12px]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {allOk ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--tone-success)]" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 shrink-0 text-[var(--tone-error)]" />
                    )}
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      {run.results.length > 0 ? (
                        run.results.map((r, rIdx) => {
                          const okRes = r.status === "success";
                          const short =
                            r.game in GAMES
                              ? GAMES[r.game as GameId].shortName
                              : r.display_name || r.game;
                          return (
                            <span
                              key={`${r.game}-${rIdx}`}
                              className={cn(
                                "inline-flex items-center gap-1 text-[12px]",
                                okRes
                                  ? "text-[var(--text-primary)]"
                                  : "text-[var(--tone-error)] font-medium"
                              )}
                            >
                              <span
                                className="h-1.5 w-1.5 shrink-0 rounded-full"
                                style={{
                                  backgroundColor: okRes
                                    ? "var(--tone-success)"
                                    : "var(--tone-error)",
                                }}
                              />
                              <span>{short}</span>
                            </span>
                          );
                        })
                      ) : (
                        <span className="truncate text-[var(--text-primary)]">
                          {run.mode || "Daily run"}
                        </span>
                      )}
                    </div>
                    {!compactRuns && total > 0 && (
                      <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)] shrink-0">
                        {passed}/{total}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <div className="flex items-center gap-2.5 text-[11px] text-[var(--text-muted)]">
                      {!compactRuns && (
                        <span className="tabular-nums-ui">
                          {formatDuration(totalSec)}
                        </span>
                      )}
                      <span className="font-mono-tech text-[10.5px] text-[var(--text-subtle)]">
                        {formatClockTime(run.timestamp)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onViewRunLog(run)}
                      className="btn-press inline-flex h-6 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                    >
                      <Terminal className="h-3 w-3" />
                      <span>{compactRuns ? "Log" : "View logs"}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </WidgetFrame>
    );
  };

  return (
    <div className="relative flex-1 overflow-y-auto px-7 py-6 animate-panel-enter">
      {/* Subtle Halcyon ASCII & dither backdrop behind the Overview widget grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden select-none opacity-45"
        style={{
          maskImage:
            "radial-gradient(ellipse 85% 80% at 72% 28%, black 0%, rgba(0,0,0,0.45) 55%, transparent 100%)",
          WebkitMaskImage:
            "radial-gradient(ellipse 85% 80% at 72% 28%, black 0%, rgba(0,0,0,0.45) 55%, transparent 100%)",
        }}
      >
        <DitherTexture
          variant="sidebar"
          className="absolute inset-x-0 bottom-0 h-56 w-full opacity-55"
        />
        <pre className="font-mono-tech absolute right-6 top-4 m-0 text-[10.5px] leading-[1.45] tracking-[0.14em] text-[var(--text-subtle)]/35 whitespace-pre">
{`  ·   .   ∘   ·   ✦   ·   ∘   .   ·   .   ∘   ·   ·   .   ∘   ·   ✦   ·
    .   ·   ─┼─   ·   .   ·   ∘   ·   .   ·   ·   .   ∘   ·   ─┼─   ·
  ∘   ·   ·  │  ·   ∘   ·   .   ·   ✦   ·   ∘   ·   .   ·   ·  │  ·   ∘
    ·   .   ╱ ╲   .   ·   ∘   ·   .   ·   ·   .   ·   ∘   ·   ╱ ╲   .
  ·   ┄┄┄┄┄╱───╲┄┄┄┄┄   ·   .   ∘   ·   ·   .   ·   ┄┄┄┄┄┄┄┄┄╱───╲┄┄┄┄
    .   ·   · ┴ ·   ·   ∘   ·   .   ·   ∘   ·   .   ·   ·   ·  ┴  ·
  ·   ∘   ·   .   ·   ·   .   ✦   ·   .   ·   ∘   ·   ·   .   ·   ∘   ·`}
        </pre>
      </div>

      {/* Foreground Overview content */}
      <div className="relative z-10">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-[23px] font-semibold leading-[1.15] tracking-[-0.028em] text-[var(--text-primary)]">
            Overview
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-[var(--text-muted)]">
            <span>{scheduleSummary}</span>
            {history.latest?.timestamp && (
              <span className="text-[var(--text-subtle)]">
                Last run {formatRelativeTimestamp(history.latest.timestamp)}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setTargetSlot(null);
              setGalleryOpen(true);
            }}
            className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add widget</span>
          </button>

          <button
            type="button"
            onClick={() => setEditMode((o) => !o)}
            className={cn(
              "btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[12.5px]",
              editMode
                ? "border-[var(--border-strong)] bg-[var(--bg-hover)] text-[var(--text-primary)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            )}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>{editMode ? "Done editing" : "Edit layout"}</span>
          </button>

          {isRunning ? (
            <button
              type="button"
              onClick={onStop}
              className="btn-press inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 text-[13px] font-medium text-[var(--danger-text)] hover:bg-[var(--danger-hover)]"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Stop run</span>
            </button>
          ) : (
            <div ref={routineMenuRef} className="relative inline-flex">
              <button
                type="button"
                onClick={() =>
                  defaultRoutine
                    ? onRunRoutine(defaultRoutine.id)
                    : onRun("All")
                }
                className="btn-press btn-tactile inline-flex h-9 items-center gap-2 rounded-l-lg bg-[var(--btn-primary-bg)] pl-3 pr-3.5 text-[13px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
              >
                <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current" />
                <span>
                  {defaultRoutine ? `Run ${defaultRoutine.name}` : "Run all dailies"}
                </span>
              </button>
              <button
                type="button"
                aria-label="Choose routine to run"
                aria-expanded={routineMenuOpen}
                onClick={() => setRoutineMenuOpen((o) => !o)}
                className="btn-press btn-tactile inline-flex h-9 w-8 items-center justify-center rounded-r-lg border-l border-black/15 bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
              >
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 transition-transform duration-150",
                    routineMenuOpen ? "rotate-180" : ""
                  )}
                />
              </button>

              {routineMenuOpen && (
                <div className="animate-popover-top-right surface-card absolute right-0 top-[calc(100%+6px)] z-40 w-[252px] overflow-hidden rounded-xl p-1.5 shadow-[var(--shadow-popover)]">
                  <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-subtle)]">
                    Saved routines
                  </div>
                  {routines.map((r) => {
                    const RIcon = getRoutineIconComponent(r.icon);
                    const rColor = getRoutineColor(r.color);
                    return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        setRoutineMenuOpen(false);
                        onRunRoutine(r.id);
                      }}
                      className="btn-press flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <RIcon className="h-3.5 w-3.5 shrink-0" style={{ color: rColor }} />
                        <span className="truncate font-medium">{r.name}</span>
                        {r.isDefault && (
                          <Star className="h-2.5 w-2.5 shrink-0 text-[var(--tone-warning)] fill-[var(--tone-warning)]" />
                        )}
                      </span>
                      <span className="font-mono-tech text-[10px] text-[var(--text-subtle)] shrink-0">
                        {r.nodes.filter((n) => n.type === "game").length}g
                      </span>
                    </button>
                    );
                  })}

                  <div className="my-1 h-px bg-[var(--border-hairline)]" />

                  <button
                    type="button"
                    onClick={() => {
                      setRoutineMenuOpen(false);
                      onRun("All");
                    }}
                    className="btn-press flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  >
                    <Play className="h-3 w-3 translate-x-[0.5px] fill-current" />
                    <span>Run all dailies (direct)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setRoutineMenuOpen(false);
                      onOpenRoutines();
                    }}
                    className="btn-press flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  >
                    <Workflow className="h-3 w-3" />
                    <span>Edit routines…</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Compact Edit Layout Hint Bar */}
      {editMode && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 animate-panel-enter">
          <div className="flex items-center gap-2 text-[12px] text-[var(--text-muted)]">
            <GripVertical className="h-3.5 w-3.5 text-[var(--text-subtle)]" />
            <span>
              Drag any widget to reorder, drag bottom-right corner to resize, or add individual game &amp; utility widgets.
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              setTargetSlot(null);
              setGalleryOpen(true);
            }}
            className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[11.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
          >
            <Plus className="h-3 w-3" />
            <span>Browse widget gallery</span>
          </button>
        </div>
      )}

      {/* Live running banner */}
      {isRunning && activeRunGame && (
        <OverviewLiveRunBanner
          activeRunGame={activeRunGame}
          fallbackLogs={logs}
        />
      )}

      {/* iOS/Android-Style Fixed-Slot 6-Column Widget Grid */}
      {(() => {
        const extraRows = editMode ? 1 : 0;
        const dragExtra =
          interaction?.kind === "drag"
            ? interaction.targetY + interaction.h
            : interaction?.kind === "resize"
            ? interaction.y + interaction.targetH
            : 0;
        const totalRows = Math.max(
          getGridRowCount(safeWidgets, extraRows),
          dragExtra
        );
        const colW =
          (Math.max(320, gridWidth) - GRID_GAP * (GRID_COLS - 1)) / GRID_COLS;
        const stepX = colW + GRID_GAP;
        const stepY = GRID_ROW_HEIGHT + GRID_GAP;
        const canvasHeight =
          totalRows * GRID_ROW_HEIGHT + Math.max(0, totalRows - 1) * GRID_GAP;

        return (
          <div className="mt-6 pb-8">
            <div
              ref={gridContainerRef}
              style={{ height: `${canvasHeight}px` }}
              className="relative w-full transition-[height] duration-200 ease-[var(--ease-out)]"
            >
              {/* Visible dotted set-grid slots in Edit Mode (unoccupied slots accept "+ Add here") */}
              {editMode &&
                Array.from({ length: totalRows * GRID_COLS }).map((_, idx) => {
                  const col = idx % GRID_COLS;
                  const row = Math.floor(idx / GRID_COLS);
                  const occupied = safeWidgets.some(
                    (w) =>
                      col >= w.x &&
                      col < w.x + w.w &&
                      row >= w.y &&
                      row < w.y + w.h
                  );
                  const slotStyle = {
                    left: `${col * stepX}px`,
                    top: `${row * stepY}px`,
                    width: `${colW}px`,
                    height: `${GRID_ROW_HEIGHT}px`,
                  };

                  if (occupied || interaction) {
                    return (
                      <div
                        key={`slot-${col}-${row}`}
                        aria-hidden="true"
                        style={slotStyle}
                        className="pointer-events-none absolute rounded-xl border border-dashed border-[var(--border-hairline)]/80 bg-[var(--bg-surface)]/20"
                      />
                    );
                  }

                  return (
                    <button
                      key={`slot-${col}-${row}`}
                      type="button"
                      onClick={() => {
                        setTargetSlot({ x: col, y: row });
                        setGalleryOpen(true);
                      }}
                      title={`Add widget at column ${col + 1}, row ${row + 1}`}
                      style={slotStyle}
                      className="btn-press group/slot absolute z-10 flex items-center justify-center rounded-xl border border-dashed border-[var(--border-hairline)]/80 bg-[var(--bg-surface)]/20 text-[var(--text-subtle)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)]/55 hover:text-[var(--text-primary)]"
                    >
                      <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-sidebar)]/85 px-2 py-1 text-[11px] font-medium opacity-0 shadow-sm transition-opacity duration-150 group-hover/slot:opacity-100 group-focus-visible/slot:opacity-100">
                        <Plus className="h-3 w-3" />
                        <span>Add here</span>
                      </span>
                    </button>
                  );
                })}

              {/* Snapped Target Ghost Preview while dragging or resizing */}
              {interaction && (
                <div
                  aria-hidden="true"
                  style={
                    interaction.kind === "drag"
                      ? {
                          left: `${interaction.targetX * stepX}px`,
                          top: `${interaction.targetY * stepY}px`,
                          width: `${
                            interaction.w * colW + (interaction.w - 1) * GRID_GAP
                          }px`,
                          height: `${
                            interaction.h * GRID_ROW_HEIGHT +
                            (interaction.h - 1) * GRID_GAP
                          }px`,
                        }
                      : {
                          left: `${interaction.x * stepX}px`,
                          top: `${interaction.y * stepY}px`,
                          width: `${
                            interaction.targetW * colW +
                            (interaction.targetW - 1) * GRID_GAP
                          }px`,
                          height: `${
                            interaction.targetH * GRID_ROW_HEIGHT +
                            (interaction.targetH - 1) * GRID_GAP
                          }px`,
                        }
                  }
                  className="pointer-events-none absolute z-10 flex items-end justify-end rounded-xl border-2 border-dashed border-[#7E97B8]/70 bg-[#7E97B8]/10 p-2.5 transition-[left,top,width,height] duration-[120ms] ease-[var(--ease-out)]"
                >
                  <span className="font-mono-tech rounded-md border border-[#7E97B8]/45 bg-[var(--bg-sidebar)]/90 px-2 py-0.5 text-[10.5px] font-medium text-[#7E97B8] shadow-sm">
                    {interaction.kind === "drag"
                      ? `Drop (${interaction.targetX + 1}, ${interaction.targetY + 1})`
                      : `${interaction.targetW}×${interaction.targetH}`}
                  </span>
                </div>
              )}

              {/* Positioned Widgets */}
              {safeWidgets.map((w, wIdx) => {
                const isDragging =
                  interaction?.kind === "drag" && interaction.id === w.id;
                const isResizing =
                  interaction?.kind === "resize" && interaction.id === w.id;
                const displayW = isResizing ? interaction.targetW : w.w;
                const displayH = isResizing ? interaction.targetH : w.h;

                const left = w.x * stepX;
                const top = w.y * stepY;
                const widthPx = displayW * colW + (displayW - 1) * GRID_GAP;
                const heightPx =
                  displayH * GRID_ROW_HEIGHT + (displayH - 1) * GRID_GAP;

                return (
                  <div
                    key={w.id}
                    ref={(node) => {
                      widgetElRefs.current[w.id] = node;
                    }}
                    data-widget-id={w.id}
                    onPointerDown={(e) => {
                      if (!editMode || e.button !== 0) return;
                      if ((e.target as HTMLElement).closest("button, [data-resize-handle]")) {
                        return;
                      }
                      e.preventDefault();
                      interactionRef.current = {
                        kind: "drag",
                        id: w.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        dx: 0,
                        dy: 0,
                        origX: w.x,
                        origY: w.y,
                        origW: w.w,
                        origH: w.h,
                        targetX: w.x,
                        targetY: w.y,
                        targetW: w.w,
                        targetH: w.h,
                        active: false,
                      };
                    }}
                    style={{
                      left: `${left}px`,
                      top: `${top}px`,
                      width: `${widthPx}px`,
                      height: `${heightPx}px`,
                      willChange: isDragging ? "transform" : undefined,
                      transition: isDragging
                        ? "box-shadow 140ms ease"
                        : "left 220ms var(--ease-drawer), top 220ms var(--ease-drawer), width 180ms var(--ease-drawer), height 180ms var(--ease-drawer), transform 180ms var(--ease-out)",
                    }}
                    className={cn(
                      "absolute rounded-xl",
                      isDragging
                        ? "z-30 cursor-grabbing shadow-[0_24px_54px_rgba(0,0,0,0.65)] ring-2 ring-[#7E97B8]/75"
                        : isResizing
                        ? "z-30 ring-2 ring-[#7E97B8]/75 shadow-2xl"
                        : editMode
                        ? "z-20 cursor-grab hover:ring-1 hover:ring-[var(--border-strong)]"
                        : "z-10"
                    )}
                  >
                    {/* Top-right Edit Mode controls: per-widget options popover + remove button */}
                    {editMode && (
                      <div className="absolute -right-2 -top-2 z-30 flex items-center gap-1">
                        {widgetHasConfig(w.id) && (
                          <WidgetConfigPopover
                            widgetId={w.id}
                            config={w.config}
                            onChange={(nextCfg) =>
                              handleUpdateWidgetConfig(w.id, nextCfg)
                            }
                            triggerClassName="h-6 w-6 rounded-full border border-[var(--border-strong)] bg-[var(--bg-sidebar)] text-[var(--text-muted)] shadow-md hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                          />
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveWidget(w.id);
                          }}
                          title="Remove widget"
                          aria-label="Remove widget"
                          className="btn-press inline-flex h-6 w-6 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-sidebar)] text-[var(--text-muted)] shadow-md hover:border-[var(--danger-border)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    )}

                    {/* Subtle size badge in edit mode (bottom-left) */}
                    {editMode && (
                      <span className="pointer-events-none absolute bottom-2 left-2 z-30 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/90 px-1.5 py-0.5 font-mono-tech text-[10px] text-[var(--text-subtle)] backdrop-blur-sm">
                        {displayW}×{displayH}
                      </span>
                    )}

                    {/* Android/Windows-style bottom-right corner drag-to-resize grip */}
                    {editMode && (
                      <div
                        data-resize-handle="true"
                        title="Drag corner to resize widget"
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          e.preventDefault();
                          interactionRef.current = {
                            kind: "resize",
                            id: w.id,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            dx: 0,
                            dy: 0,
                            origX: w.x,
                            origY: w.y,
                            origW: w.w,
                            origH: w.h,
                            targetX: w.x,
                            targetY: w.y,
                            targetW: w.w,
                            targetH: w.h,
                            active: false,
                          };
                        }}
                        className="group/rs absolute bottom-0 right-0 z-30 flex h-7 w-7 cursor-nwse-resize items-end justify-end rounded-br-xl p-1.5"
                      >
                        <span className="h-3 w-3 rounded-br-[5px] border-b-2 border-r-2 border-[var(--text-subtle)] transition-colors group-hover/rs:border-[#7E97B8]" />
                      </div>
                    )}

                    <div
                      style={
                        animateEntrance
                          ? ({
                              "--stagger": `${Math.min(wIdx, 7) * 40}ms`,
                            } as React.CSSProperties)
                          : undefined
                      }
                      className={cn(
                        "h-full w-full overflow-hidden rounded-xl",
                        animateEntrance ? "animate-widget-arrive" : "",
                        editMode ? "pointer-events-none select-none" : ""
                      )}
                    >
                      {renderWidgetBody(w, displayW, displayH)}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Dashed "+ Add widget" bar at bottom when editing or empty */}
            {(editMode || safeWidgets.length === 0) && (
              <button
                type="button"
                onClick={() => {
                  setTargetSlot(null);
                  setGalleryOpen(true);
                }}
                className="btn-press mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)]/50 py-5 text-[13px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-4 w-4" />
                <span>Add widget to Overview</span>
              </button>
            )}
          </div>
        );
      })()}

      {/* Revamped Widget Picker Modal */}
      {galleryOpen && (
        <Suspense fallback={null}>
          <WidgetPickerModal
            open={galleryOpen}
            onClose={() => {
              setGalleryOpen(false);
              setTargetSlot(null);
            }}
            catalog={WIDGET_CATALOG}
            activeWidgetIds={activeWidgetIds}
            enabledGames={enabledGames}
            readinessMap={readinessMap}
            targetSlot={targetSlot}
            presets={pickerPresets}
            onAdd={handleAddWidget}
            onAddMultiple={handleAddMultipleWidgets}
            onApplyPreset={handleApplyPreset}
            renderIcon={(wid, accent) => {
              const Icon = widgetIcon(wid);
              return <Icon className="h-4 w-4" style={{ color: accent }} />;
            }}
          />
        </Suspense>
      )}
      </div>
    </div>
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
}: GameDetailViewProps) {
  const [activeTab, setActiveTab] = useState<
    "overview" | "profile" | "settings" | "game_settings"
  >("overview");
  const [profileRefreshNonce, setProfileRefreshNonce] = useState(0);
  const [profileSyncing, setProfileSyncing] = useState(false);
  const [profileSyncedAt, setProfileSyncedAt] = useState<string>("");
  const [activeTarget, setActiveTarget] = useState<string | null>(null);
  const meta = GAMES[gameId];
  const tabDirection = useTabDirection(activeTab, [
    "overview",
    "profile",
    "settings",
    "game_settings",
  ] as const);

  useEffect(() => {
    setActiveTab("overview");
    setProfileRefreshNonce(0);
    setProfileSyncing(false);
    setProfileSyncedAt("");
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
            s.daily_battle && s.chaldea_gate_type !== "None"
              ? FGO_CHALDEA_GATE_TYPES.find((g) => g.value === s.chaldea_gate_type)?.label
              : null;
          setActiveTarget(
            gateLabel ? `${presetLabel} · ${gateLabel}` : presetLabel
          );
        }
      } catch {
        if (alive) setActiveTarget(null);
      }
    })();
    return () => {
      alive = false;
    };
  }, [gameId, activeTab]);

  const rawNotesConnected =
    gameId === "Endfield"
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
  const notesConnected = accountConnected === true || rawNotesConnected;
  const notesSyncing =
    gameId === "Endfield"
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
    gameId === "Endfield"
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
  const isRunningAny = activeRunGame !== null;
  const isThisRunning = activeRunGame === gameId || activeRunGame === "All";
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
    <div className="flex-1 overflow-y-auto px-7 py-6 animate-panel-enter">
      {/* Collapse-style atmospheric Braille/ASCII hero banner with subtle game-specific accent glow */}
      <div className="relative overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-banner)] min-h-[214px] flex items-center">
        {/* Soft left atmospheric radial glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(ellipse 58% 95% at 6% 14%, ${meta.accent}18, transparent 70%)`,
          }}
        />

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

        {/* Left foreground controls */}
        <div className="relative z-10 p-6 max-w-[460px]">
          {/* Telemetry chip for bot engine OR launcher-only status */}
          <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-stretch overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/90 shadow-sm">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] font-medium tracking-[-0.01em] text-[var(--text-primary)]">
              {meta.launcherOnly ? (
                <Gamepad2 className="h-3 w-3 shrink-0" style={{ color: meta.accent }} />
              ) : (
                <Cpu className="h-3 w-3 shrink-0" style={{ color: meta.accent }} />
              )}
              <span>{meta.botName}</span>
            </span>
            <span className="w-px self-stretch bg-[var(--border-hairline)]" />
            {meta.launcherOnly ? (
              gameRuntime?.running ? (
                <span
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[10.5px] font-medium"
                  style={{
                    backgroundColor: `${meta.accent}1a`,
                    color: meta.accent,
                  }}
                >
                  <ThinkingOrb variant="braille" color={meta.accent} />
                  <span>Playing</span>
                </span>
              ) : probe ? (
                probe.game_detected ? (
                  <span className="inline-flex items-center gap-1.5 bg-[var(--tone-success)]/12 px-2.5 py-1 text-[10.5px] font-medium text-[var(--tone-success)]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-success)]" />
                    <span>Installed</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 bg-[var(--tone-warning)]/12 px-2.5 py-1 text-[10.5px] font-medium text-[var(--tone-warning)]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-warning)]" />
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
                <span className="inline-flex items-center gap-1.5 bg-[var(--bg-elevated)]/60 px-2.5 py-1 text-[10.5px] text-[var(--text-subtle)]">
                  <span>Checking</span>
                </span>
              )
            ) : isThisRunning ? (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[10.5px] font-medium"
                style={{
                  backgroundColor: `${meta.accent}1a`,
                  color: meta.accent,
                }}
              >
                <ThinkingOrb variant="braille" color={meta.accent} />
                <span>Active</span>
              </span>
            ) : probe ? (
              probe.bot_detected ? (
                <span className="inline-flex items-center gap-1.5 bg-[var(--tone-success)]/12 px-2.5 py-1 text-[10.5px] font-medium text-[var(--tone-success)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-success)]" />
                  <span>Online</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 bg-[var(--tone-error)]/12 px-2.5 py-1 text-[10.5px] font-medium text-[var(--tone-error)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-error)]" />
                  <span>Missing</span>
                </span>
              )
            ) : (
              <span className="inline-flex items-center gap-1.5 bg-[var(--bg-elevated)]/60 px-2.5 py-1 text-[10.5px] text-[var(--text-subtle)]">
                <span>Checking</span>
              </span>
            )}
          </div>
          {meta.statusBadge && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--tone-warning)]/25 bg-[var(--tone-warning)]/12 px-2.5 py-1 text-[10.5px] font-medium text-[var(--tone-warning)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-warning)]" />
              <span>
                {meta.statusBadge.label}
                {meta.statusBadge.detail ? ` · ${meta.statusBadge.detail}` : ""}
              </span>
            </span>
          )}
          </div>

          <h1 className="font-display mt-3 text-[28px] font-semibold leading-[1.1] tracking-[-0.032em] text-[var(--text-primary)]">
            {meta.name}
          </h1>
          <p className="mt-1 text-[13px] text-[var(--text-muted)] leading-relaxed">
            {meta.tagline}
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            {gameRuntime?.running ? (
              <>
                <button
                  type="button"
                  disabled={isStoppingGame}
                  onClick={() => onStopGame?.(gameId)}
                  title={`Close ${meta.name}`}
                  className="btn-press inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 text-[13px] font-medium text-[var(--danger-text)] hover:bg-[var(--danger-hover)] disabled:opacity-45"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>{isStoppingGame ? "Closing..." : "Stop"}</span>
                </button>
                <span
                  className="tabular-nums-ui inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/85 px-3 text-[12px] font-medium"
                  style={{ color: meta.accent }}
                >
                  <ThinkingOrb variant="braille" color={meta.accent} />
                  <span>Running</span>
                  <span className="opacity-85">
                    <LiveSessionClock
                      entry={gameRuntime}
                      runtimeSyncedAtMs={effectiveRuntimeSyncedAtMs}
                    />
                  </span>
                </span>
              </>
            ) : (
              <button
                type="button"
                disabled={
                  isLaunchingGame ||
                  (!meta.launcherOnly && probe ? !probe.game_detected : false)
                }
                onClick={() => onLaunchGame(gameId)}
                style={{
                  backgroundColor: meta.accent,
                  color: "#131215",
                }}
                title={
                  meta.launcherOnly
                    ? `Launch ${meta.name}`
                    : `Launch ${meta.name} directly (no bot)`
                }
                className="btn-press btn-tactile inline-flex h-9 items-center gap-2 rounded-lg px-4 text-[13px] font-medium hover:brightness-105 disabled:opacity-45"
              >
                {isLaunchingGame ? (
                  <ThinkingOrb variant="braille" color="#131215" />
                ) : (
                  <Gamepad2 className="h-3.5 w-3.5" />
                )}
                <span>{isLaunchingGame ? "Launching..." : "Play"}</span>
              </button>
            )}

            {gameId === "WutheringWaves" &&
              wuwaProfile?.connected &&
              (() => {
                const live = computeWuwaWaveplatesLive(wuwaProfile);
                const isNearCap = live.cur >= 200 || live.cur >= live.max;
                return (
                  <span
                    className="tabular-nums-ui inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/85 px-3 text-[12px] font-medium text-[var(--text-secondary)]"
                    title={
                      live.recoverySec <= 0
                        ? "Waveplates capped"
                        : `Full in ${formatEtaShort(live.recoverySec)}`
                    }
                  >
                    <GameEnergyIcon
                      gameId="WutheringWaves"
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: meta.accent }}
                    />
                    <span
                      className={cn(
                        "font-semibold",
                        isNearCap
                          ? "text-[var(--tone-warning)]"
                          : "text-[var(--text-primary)]"
                      )}
                    >
                      {live.cur}/{live.max}
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      Waveplates
                    </span>
                    {wuwaProfile.stored_waveplates > 0 && (
                      <span
                        className="rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                        style={{
                          backgroundColor: `${meta.accent}1f`,
                          color: meta.accent,
                        }}
                      >
                        +{wuwaProfile.stored_waveplates}
                      </span>
                    )}
                  </span>
                );
              })()}

            {gameId === "FateGrandOrder" &&
              fgoProfile?.connected &&
              fgoProfile.profile &&
              (() => {
                const fp = fgoProfile.profile;
                const activeCount =
                  fp.active_events.length + fp.active_campaigns.length;
                return (
                  <span
                    className="tabular-nums-ui inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/85 px-3 text-[12px] font-medium text-[var(--text-secondary)]"
                    title={`${fp.account.master_name} · ${fp.decks.length} support decks`}
                  >
                    <GameEnergyIcon
                      gameId="FateGrandOrder"
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: meta.accent }}
                    />
                    <span className="font-semibold text-[var(--text-primary)]">
                      Lv. {fp.account.master_level}
                    </span>
                    {activeCount > 0 && (
                      <span className="text-[11px] text-[var(--text-muted)]">
                        · {activeCount} live
                      </span>
                    )}
                    <span
                      className="font-mono-tech rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                      style={{
                        backgroundColor: `${meta.accent}1f`,
                        color: meta.accent,
                      }}
                    >
                      {fp.account.region}
                    </span>
                  </span>
                );
              })()}

            {!meta.launcherOnly && (
              <>
                {isThisRunning ? (
                  <button
                    type="button"
                    onClick={onStop}
                    className="btn-press inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 text-[13px] font-medium text-[var(--danger-text)] hover:bg-[var(--danger-hover)]"
                  >
                    <ThinkingOrb variant="matrix" color={meta.accent} size="sm" />
                    <span>Stop run</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isRunningAny}
                    onClick={() => onRun(gameId)}
                    title={`Run ${meta.shortName} automated dailies via ${meta.botName}`}
                    className="btn-press surface-card inline-flex h-9 items-center gap-2 rounded-lg pl-3 pr-3.5 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                  >
                    <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current" style={{ color: meta.accent }} />
                    <span>Run dailies</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onViewBotLog(gameId)}
                  className="btn-press surface-card inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <Terminal className="h-3.5 w-3.5" />
                  <span>View logs</span>
                </button>
              </>
            )}
          </div>

          {/* Steam / Collapse-style Playtime & Last Played telemetry strip (shown for all games) */}
          <div className="tabular-nums-ui mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3 w-3 text-[var(--text-subtle)]" />
              <span>Playtime</span>
              <strong className="font-medium text-[var(--text-primary)]">
                {gameRuntime && gameRuntime.total_seconds > 0
                  ? formatPlaytime(gameRuntime.total_seconds)
                  : "0m"}
              </strong>
            </span>
            {gameRuntime && gameRuntime.today_seconds > 0 && (
              <span>
                Today{" "}
                <strong className="font-medium text-[var(--text-secondary)]">
                  {formatPlaytime(gameRuntime.today_seconds)}
                </strong>
              </span>
            )}
            {gameRuntime && gameRuntime.week_seconds > gameRuntime.today_seconds && (
              <span>
                7d{" "}
                <strong className="font-medium text-[var(--text-secondary)]">
                  {formatPlaytime(gameRuntime.week_seconds)}
                </strong>
              </span>
            )}
            <span>
              Last played{" "}
              <strong className="font-medium text-[var(--text-secondary)]">
                {gameRuntime?.running
                  ? "Now"
                  : formatLastPlayed(gameRuntime?.last_played_at)}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {/* Per-game sub-tabs: Overview | Profile | Config | Game + sync status & refresh */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-2.5">
        <SegmentedControl
          value={
            meta.launcherOnly &&
            (activeTab === "settings" || activeTab === "profile")
              ? "overview"
              : activeTab
          }
          onChange={setActiveTab}
          options={
            gameId === "WutheringWaves"
              ? WUWA_TABS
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
                activeTab === "profile" && gameId !== "FateGrandOrder"
                  ? profileSyncing
                  : notesSyncing
              }
              onClick={() => {
                if (activeTab === "profile" && gameId !== "FateGrandOrder") {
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
              <RefreshCw
                className={cn(
                  "h-3 w-3",
                  (activeTab === "profile" && gameId !== "FateGrandOrder"
                    ? profileSyncing
                    : notesSyncing)
                    ? "animate-spin"
                    : ""
                )}
              />
              <span>
                {(activeTab === "profile" && gameId !== "FateGrandOrder"
                  ? profileSyncing
                  : notesSyncing)
                  ? "Syncing..."
                  : "Refresh"}
              </span>
            </button>
          </div>
        )}
      </div>

      {!meta.launcherOnly && activeTab === "profile" ? (
        <ProfileTabPanel tabKey={`${gameId}-profile`} direction={tabDirection}>
          <Suspense fallback={<LazySectionFallback heightClass="mt-4 h-72" />}>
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
            ) : (
              <GameProfileTab
                gameId={gameId}
                endgameModes={endgameSummary?.modes ?? []}
                refreshNonce={profileRefreshNonce}
                onOpenSettings={onOpenSettings}
                onSyncStateChange={(syncing, syncedAt) => {
                  setProfileSyncing(syncing);
                  if (syncedAt) setProfileSyncedAt(syncedAt);
                }}
              />
            )}
          </Suspense>
        </ProfileTabPanel>
      ) : !meta.launcherOnly && activeTab === "settings" ? (
        <ProfileTabPanel tabKey={`${gameId}-settings`} direction={tabDirection}>
          <Suspense fallback={<LazySectionFallback heightClass="mt-4 h-64" />}>
            <GameSettingsTab gameId={gameId} />
          </Suspense>
        </ProfileTabPanel>
      ) : activeTab === "game_settings" ? (
        <ProfileTabPanel tabKey={`${gameId}-game`} direction={tabDirection}>
          {(gameId === "WutheringWaves" || gameId === "FateGrandOrder") && (
            <div className="mt-4 surface-strip flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 text-[12px]">
              <div className="min-w-0">
                <div className="font-medium text-[var(--text-primary)]">
                  {gameId === "FateGrandOrder"
                    ? "Emulator or shortcut executable path"
                    : "Wuthering Waves executable path"}
                </div>
                <div className="font-mono-tech mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                  {probe?.game_exe ||
                    (gameId === "FateGrandOrder"
                      ? "Not set — optionally configure MuMuPlayer, BlueStacks, or a shortcut in Settings → Games & Paths"
                      : "Not detected — configure Wuthering Waves.exe in Settings → Games & Paths")}
                </div>
              </div>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="btn-press inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                >
                  <span>Configure path</span>
                  <ArrowUpRight className="h-3 w-3" />
                </button>
              )}
            </div>
          )}
          <Suspense fallback={<LazySectionFallback heightClass="mt-4 h-64" />}>
            <InGameSettingsTab gameId={gameId} />
          </Suspense>
        </ProfileTabPanel>
      ) : gameId === "Morimens" ? (
        <ProfileTabPanel tabKey="morimens-overview" direction={tabDirection}>
          <Suspense fallback={<LazySectionFallback heightClass="mt-4 h-72" />}>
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
          </Suspense>
        </ProfileTabPanel>
      ) : gameId === "WutheringWaves" ? (
        <ProfileTabPanel tabKey="wuwa-overview" direction={tabDirection}>
          <Suspense fallback={<LazySectionFallback heightClass="mt-4 h-72" />}>
            <WuwaProfileView
              status={wuwaStatus ?? null}
              profile={wuwaProfile ?? null}
              syncing={Boolean(wuwaSyncing)}
              onStatusChange={onWuwaStatusChange}
              onRefresh={() => onSyncWuwa?.(true)}
              onDisconnect={onDisconnectWuwa}
              onOpenSettings={onOpenSettings}
            />
          </Suspense>
        </ProfileTabPanel>
      ) : (
        <ProfileTabPanel tabKey={`${gameId}-overview`} direction={tabDirection}>
          {gameId === "FateGrandOrder" && (
            <div className="mt-4 surface-card-lifted rounded-xl px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
                  <span>MaaFgo automation</span>
                  <span
                    className={cn(
                      "rounded-md px-2 py-0.5 text-[10.5px] font-medium",
                      probe?.bot_detected
                        ? "bg-[var(--tone-success)]/14 text-[var(--tone-success)]"
                        : "bg-[var(--tone-warning)]/14 text-[var(--tone-warning)]"
                    )}
                  >
                    {probe?.bot_detected ? "Detected" : "Not installed"}
                  </span>
                  {activeTarget && (
                    <span className="rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                      {activeTarget}
                    </span>
                  )}
                </div>
                <p className="text-[12px] text-[var(--text-muted)]">
                  {probe?.bot_detected
                    ? `Ready at ${probe.bot_exe} — configure presets, Chaldea Gate targets, and ADB connection in Config.`
                    : "Install MaaFgo (xlxyvergil/MaaFgo) in one click from Settings → Games & Paths, or set its path manually."}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveTab("profile")}
                  className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <span>Chaldea Profile</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    probe?.bot_detected
                      ? setActiveTab("settings")
                      : onOpenSettings?.()
                  }
                  className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
                >
                  <span>
                    {probe?.bot_detected ? "Configure MaaFgo" : "Install MaaFgo"}
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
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

          <GamePitySection
            gameId={gameId}
            summary={(pitySummary ?? []).find((p) => p.game === gameId) ?? null}
            syncing={syncingPityGame === gameId}
            onSync={async (g) => {
              if (onSyncPity) await onSyncPity(g);
            }}
          />

          {/* Live console when running or logs present (isolated subscriber to useLiveLogs) */}
          <GameDetailLiveLogCard
            gameId={gameId}
            isThisRunning={isThisRunning}
            accent={meta.accent}
            fallbackLogs={logs}
          />

      {/* Two-column details: Latest screenshot + Recent runs */}
      <div className="mt-5 grid grid-cols-1 lg:grid-cols-5 gap-4 pb-4">
        <div className="lg:col-span-2">
          <h2 className="text-[13px] font-medium text-[var(--text-secondary)] mb-2">
            Latest capture
          </h2>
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
                    timestamp: parsed ? formatCaptureDateTime(parsed) : null,
                    filePath: fp,
                  },
                ],
                initialIndex: 0,
              });
            }}
            className="aspect-[16/10] w-full"
          />
          {latest && (
            <div className="surface-strip mt-2.5 rounded-[10px] divide-y divide-[var(--border-subtle)] text-[12px] overflow-hidden">
              <div className="flex justify-between px-3.5 py-2">
                <span className="text-[var(--text-subtle)]">Last status</span>
                <span
                  className={
                    latest.status === "success"
                      ? "text-[var(--tone-success)]"
                      : "text-[var(--tone-error)]"
                  }
                >
                  {latest.status === "success" ? "Completed" : latest.status}
                </span>
              </div>
              <div className="flex justify-between px-3.5 py-2">
                <span className="text-[var(--text-subtle)]">Duration</span>
                <span className="tabular-nums-ui text-[var(--text-primary)]">
                  {formatDuration(latest.duration_sec)}
                </span>
              </div>
              {latest.cleaned_procs && (
                <div className="flex justify-between gap-2 px-3.5 py-2">
                  <span className="text-[var(--text-subtle)] shrink-0">
                    Cleaned up
                  </span>
                  <span className="font-mono-tech text-[11px] text-[var(--text-secondary)] truncate">
                    {latest.cleaned_procs}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="lg:col-span-3">
          <h2 className="text-[13px] font-medium text-[var(--text-secondary)] mb-2">
            Run history
          </h2>
          <div className="surface-card rounded-xl divide-y divide-[var(--border-subtle)] overflow-hidden">
            {gameRuns.length === 0 ? (
              <div className="px-4 py-8 text-center text-[13px] text-[var(--text-subtle)]">
                No recorded runs for {meta.shortName} yet.
              </div>
            ) : (
              gameRuns.slice(0, 8).map((entry, idx) => (
                <div
                  key={`${entry.timestamp ?? idx}-${idx}`}
                  className="row-interactive flex items-center justify-between px-4 py-2.5 text-[12.5px]"
                >
                  <div className="flex items-center gap-2.5">
                    {entry.result.status === "success" ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--tone-success)]" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 text-[var(--tone-error)]" />
                    )}
                    <span className="text-[var(--text-primary)]">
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
                      <span className="font-mono-tech text-[11px] text-[var(--text-subtle)]">
                        {formatClockTime(entry.timestamp)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onViewRunLog(entry.run)}
                      className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    >
                      <Terminal className="h-3 w-3" />
                      <span>Logs</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
        </ProfileTabPanel>
      )}
    </div>
  );
});

/* ===========================
   SETTINGS VIEW
=========================== */

interface PerfImpactMeta {
  direction: "up" | "down";
  level: "boost" | "low" | "med" | "high";
  label: string;
}

function PerfImpactTag({ impact }: { impact: PerfImpactMeta }) {
  const tone =
    impact.level === "boost"
      ? "text-[#82be90]"
      : impact.level === "high"
      ? "text-[#d6b46a]"
      : impact.level === "med"
      ? "text-[#d6b46a]/80"
      : "text-[var(--text-subtle)]";

  return (
    <span
      title={
        impact.direction === "up"
          ? "Increases performance when enabled"
          : `Lowers performance when enabled (${impact.label})`
      }
      className={cn(
        "font-mono-tech inline-flex items-center gap-0.5 text-[11px] leading-none",
        tone
      )}
    >
      <span>{impact.direction === "up" ? "↑" : "↓"}</span>
      <span>{impact.label}</span>
    </span>
  );
}

function SettingSwitchRow({
  title,
  desc,
  checked,
  impact,
  importantNote,
  disabled = false,
  overriddenLabel,
  onToggle,
}: {
  title: string;
  desc: string;
  checked: boolean;
  impact?: PerfImpactMeta;
  importantNote?: string;
  disabled?: boolean;
  overriddenLabel?: string;
  onToggle: () => void;
}) {
  const [noteOpen, setNoteOpen] = useState(true);

  return (
    <div
      className={cn(
        "flex items-center justify-between gap-4 px-5 py-3 transition-[background-color,opacity] duration-150",
        disabled ? "opacity-45" : "hover:bg-[var(--bg-elevated)]/35"
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13.5px] font-medium text-[var(--text-primary)]">
            {title}
          </span>
          {importantNote && (
            <button
              type="button"
              onClick={() => setNoteOpen((o) => !o)}
              title="Why this is important (click to toggle)"
              aria-label={`Why ${title} is important`}
              aria-expanded={noteOpen}
              className={cn(
                "btn-press inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-medium leading-none transition-colors duration-150",
                noteOpen
                  ? "border-[#d6b46a]/28 bg-[#d6b46a]/10 text-[#d6b46a]"
                  : "border-[#d6b46a]/20 bg-[#d6b46a]/6 text-[#d6b46a]/80 hover:border-[#d6b46a]/30 hover:bg-[#d6b46a]/12"
              )}
            >
              <ShieldCheck className="h-3 w-3 shrink-0" />
              <span>Important</span>
            </button>
          )}
          {impact && <PerfImpactTag impact={impact} />}
          {disabled && overriddenLabel && (
            <span className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-subtle)] leading-none">
              {overriddenLabel}
            </span>
          )}
        </div>
        <div className="mt-0.5 text-[12px] text-[var(--text-muted)] leading-relaxed">
          {desc}
        </div>
        {importantNote && (
          <div className="collapsible-grid" data-open={noteOpen}>
            <div>
              <div className="mt-2 rounded-lg border border-[#d6b46a]/22 bg-[#d6b46a]/8 px-3 py-2 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                {importantNote}
              </div>
            </div>
          </div>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={onToggle}
        className={cn(
          "btn-press group/sw relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150",
          disabled ? "cursor-not-allowed" : "cursor-pointer",
          checked
            ? "border-[var(--switch-on-bg)] bg-[var(--switch-on-bg)] hover:brightness-105"
            : "border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:border-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
        )}
      >
        <span
          className={cn(
            "switch-thumb inline-block h-3.5 w-3.5 rounded-full group-hover/sw:scale-105",
            checked
              ? "translate-x-[18px] bg-[var(--switch-thumb-on)]"
              : "translate-x-[2px] bg-[var(--text-subtle)] group-hover/sw:bg-[var(--text-secondary)]"
          )}
        />
      </button>
    </div>
  );
}

interface SettingsViewProps {
  prefs: AppPreferences;
  onChangePrefs: (patch: Partial<AppPreferences>) => void;
  onChangeWindowSize: (preset: WindowSizePreset) => void;
  onOpenShortcutsModal: () => void;
  onResetShortcuts: () => void;
  onOpenUpdates: () => void;
  enabledGames: GameId[];
  onToggleGame: (id: GameId) => void;
  scan: EnvironmentScan | null;
  schedule: ScheduleInfo | null;
  autostart: AutostartStatus | null;
  onToggleAutostart: (enabled: boolean) => Promise<void>;
  hoyolabStatus: HoyolabStatus | null;
  hoyolabSyncing: boolean;
  onConnectHoyolab: (cookie: string) => Promise<void>;
  onSelectHoyolabAccount: (game: GameId, uid: string) => Promise<void>;
  onDisconnectHoyolab: () => Promise<void>;
  onRefreshHoyolab: () => void;
  endfieldStatus: EndfieldStatus | null;
  endfieldSyncing: boolean;
  onConnectEndfield: (token: string) => Promise<void>;
  onSelectEndfieldAccount: (roleId: string) => Promise<void>;
  onDisconnectEndfield: () => Promise<void>;
  onRefreshEndfield: () => void;
  onClaimEndfieldAttendance: () => Promise<void>;
  nikkeStatus: NikkeStatus | null;
  nikkeSyncing: boolean;
  onConnectNikke: (cookie: string) => Promise<void>;
  onDisconnectNikke: () => Promise<void>;
  onRefreshNikke: () => void;
  morimensStatus: MorimensStatus | null;
  morimensSyncing: boolean;
  onConnectMorimens: (uid: string) => Promise<void>;
  onDisconnectMorimens: () => Promise<void>;
  onRefreshMorimens: () => void;
  wuwaStatus: WuwaStatus | null;
  wuwaSyncing: boolean;
  onWuwaStatusChange: (status: WuwaStatus, profile?: WuwaProfile | null) => void;
  onDisconnectWuwa: () => Promise<void>;
  onSyncWuwa: (force?: boolean) => Promise<void> | void;
  fgoStatus: FgoStatus | null;
  fgoSyncing: boolean;
  onConnectFgo: (input: {
    region: string;
    friendCode: string;
    masterName?: string;
    masterLevel?: number;
  }) => Promise<void>;
  onDisconnectFgo: () => Promise<void>;
  onRefreshFgo: (force?: boolean) => void;
  arknightsStatus: ArknightsStatus | null;
  arknightsSyncing: boolean;
  onSendArknightsCode: (email: string, server: string) => Promise<void>;
  onVerifyArknightsCode: (email: string, code: string, server: string) => Promise<void>;
  onSaveArknightsToken: (channelUid: string, token: string, server: string) => Promise<void>;
  onDisconnectArknights: () => Promise<void>;
  onRefreshArknights: () => void;
  onScheduleUpdated: (next: ScheduleInfo) => void;
  onRefreshScan: () => void;
  installStatus?: InstallStatus | null;
  onRefreshInstallStatus?: () => void;
  onOpenFolder: () => void;
  onCleanup: () => void;
  onReplayOnboarding: () => void;
  initialCategory?: "appearance" | "accounts";
}

export function SettingsView({
  prefs,
  onChangePrefs,
  onChangeWindowSize,
  onOpenShortcutsModal,
  onResetShortcuts,
  onOpenUpdates,
  enabledGames,
  onToggleGame,
  scan,
  schedule,
  autostart,
  onToggleAutostart,
  hoyolabStatus,
  hoyolabSyncing,
  onConnectHoyolab,
  onSelectHoyolabAccount,
  onDisconnectHoyolab,
  onRefreshHoyolab,
  endfieldStatus,
  endfieldSyncing,
  onConnectEndfield,
  onSelectEndfieldAccount,
  onDisconnectEndfield,
  onRefreshEndfield,
  onClaimEndfieldAttendance,
  nikkeStatus,
  nikkeSyncing,
  onConnectNikke,
  onDisconnectNikke,
  onRefreshNikke,
  morimensStatus,
  morimensSyncing,
  onConnectMorimens,
  onDisconnectMorimens,
  onRefreshMorimens,
  wuwaStatus,
  wuwaSyncing,
  onWuwaStatusChange,
  onDisconnectWuwa,
  onSyncWuwa,
  fgoStatus,
  fgoSyncing,
  onConnectFgo,
  onDisconnectFgo,
  onRefreshFgo,
  arknightsStatus,
  arknightsSyncing,
  onSendArknightsCode,
  onVerifyArknightsCode,
  onSaveArknightsToken,
  onDisconnectArknights,
  onRefreshArknights,
  onScheduleUpdated,
  onRefreshScan,
  installStatus,
  onRefreshInstallStatus,
  onOpenFolder,
  onCleanup,
  onReplayOnboarding,
  initialCategory = "appearance",
}: SettingsViewProps) {
  const [migrateTarget, setMigrateTarget] = useState("C:\\Halcyon");
  const [migratingLegacy, setMigratingLegacy] = useState(false);
  const [migrateDeckStages, setMigrateDeckStages] = useState<SetupDeckStage[]>([]);
  const migrateDeck = useActivityDeck(
    "halcyon:migrate",
    migratingLegacy,
    migrateDeckStages,
    setMigrateDeckStages
  );
  const [mode, setMode] = useState<"daily" | "logon" | "manual">(
    schedule?.mode ?? "daily"
  );
  const [time, setTime] = useState(schedule?.time ?? "04:00");
  const [saving, setSaving] = useState(false);
  const [savingAutostart, setSavingAutostart] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [effectsSubmenuOpen, setEffectsSubmenuOpen] = useState(true);
  type SettingsCategoryId =
    | "appearance"
    | "behavior"
    | "shortcuts"
    | "accounts"
    | "discord"
    | "remote"
    | "games_paths"
    | "schedule"
    | "maintenance"
    | "about";
  const categoryOrder: readonly SettingsCategoryId[] = [
    "appearance",
    "behavior",
    "shortcuts",
    "accounts",
    "discord",
    "remote",
    "games_paths",
    "schedule",
    "maintenance",
    "about",
  ];
  const [activeCategory, setActiveCategory] =
    useState<SettingsCategoryId>(initialCategory);
  const prevCategoryRef = useRef<SettingsCategoryId>(initialCategory);
  const paneDirectionRef = useRef<"down" | "up" | "fade">("fade");
  const paneScrollRef = useRef<HTMLDivElement | null>(null);
  const navListRef = useRef<HTMLDivElement | null>(null);
  const navItemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const hasMeasuredRailPillRef = useRef(false);
  const [railPill, setRailPill] = useState<{
    top: number;
    height: number;
    visible: boolean;
    animate: boolean;
  }>({ top: 0, height: 0, visible: false, animate: false });

  const selectCategory = (next: SettingsCategoryId) => {
    if (searchQuery) {
      paneDirectionRef.current = "fade";
      setSearchQuery("");
    } else if (next !== activeCategory) {
      const prevIdx = categoryOrder.indexOf(prevCategoryRef.current);
      const nextIdx = categoryOrder.indexOf(next);
      paneDirectionRef.current =
        prevIdx >= 0 && nextIdx >= 0 && prevIdx !== nextIdx
          ? nextIdx > prevIdx
            ? "down"
            : "up"
          : "fade";
    }
    prevCategoryRef.current = next;
    setActiveCategory(next);
  };

  useEffect(() => {
    if (paneScrollRef.current) {
      paneScrollRef.current.scrollTop = 0;
    }
  }, [activeCategory]);

  useEffect(() => {
    if (schedule) {
      setMode(schedule.mode);
      if (schedule.time) setTime(schedule.time);
    }
  }, [schedule]);

  const handleSaveSchedule = async () => {
    setSaving(true);
    try {
      const updated = await setSchedule(mode, time);
      onScheduleUpdated(updated);
      toast.success("Schedule updated in Windows Task Scheduler");
    } catch (err) {
      toast.error(
        typeof err === "string"
          ? err
          : "Could not update Windows Task Scheduler"
      );
    } finally {
      setSaving(false);
    }
  };

  const q = searchQuery.trim().toLowerCase();
  const matches = (...fields: string[]) => {
    if (!q) return true;
    return fields.join(" ").toLowerCase().includes(q);
  };

  const visualEffectItems: Array<{
    key:
      | "shimmerAsciiArt"
      | "showBrailleArt"
      | "showDitherTextures"
      | "showMatrixProgressBars"
      | "enableBackdropBlur"
      | "enableAnimations"
      | "highDpiCanvas";
    title: string;
    desc: string;
    keywords: string;
    impact: PerfImpactMeta;
    value: boolean;
  }> = [
    {
      key: "shimmerAsciiArt",
      title: "Shimmering ASCII art",
      desc: "Animates twinkling Braille dots and cursor glow on game cards and hero banners. Off by default to keep idle CPU usage at zero.",
      keywords: "shimmer sparkle ascii braille art animation fps cpu",
      impact: { direction: "down", level: "high", label: "High CPU" },
      value: prefs.shimmerAsciiArt,
    },
    {
      key: "showBrailleArt",
      title: "Braille ASCII artwork",
      desc: "Renders stippled Unicode Braille art on game cards, banners, and onboarding tiles. Turning off shows clean lightweight surfaces.",
      keywords: "braille ascii art artwork banner card canvas ram cpu",
      impact: { direction: "down", level: "med", label: "Med CPU/RAM" },
      value: prefs.showBrailleArt,
    },
    {
      key: "showDitherTextures",
      title: "Dithered chrome textures",
      desc: "Draws generative halftone pixel clouds in the titlebar, sidebar footer, and active game pills.",
      keywords: "dither texture halftone titlebar sidebar chrome canvas",
      impact: { direction: "down", level: "low", label: "Low CPU" },
      value: prefs.showDitherTextures,
    },
    {
      key: "showMatrixProgressBars",
      title: "Dithered liquid & matrix bars",
      desc: "Animates stamina gauges with dithered liquid waves and setup cards with aurora pixel matrices. Turn off for simple solid bars.",
      keywords: "dot matrix led grid liquid dither progress bar stamina resin power sanity simple bar performance",
      impact: { direction: "down", level: "low", label: "Low GPU" },
      value: prefs.showMatrixProgressBars,
    },
    {
      key: "enableBackdropBlur",
      title: "Glassmorphism & backdrop blur",
      desc: "Applies frosted-glass backdrop blur to modals, lightbox controls, and floating card buttons.",
      keywords: "blur glassmorphism backdrop filter gpu transparency",
      impact: { direction: "down", level: "med", label: "Med GPU" },
      value: prefs.enableBackdropBlur,
    },
    {
      key: "enableAnimations",
      title: "UI animations & transitions",
      desc: "Enables page entrance transitions, hover lifts, loading shimmers, orbiting glows, and spinner animations.",
      keywords: "animation motion transition hover lift reduce motion gpu",
      impact: { direction: "down", level: "low", label: "Low GPU" },
      value: prefs.enableAnimations,
    },
    {
      key: "highDpiCanvas",
      title: "HiDPI (2×) canvas rendering",
      desc: "Renders artwork canvases at up to 2× pixel density on sharp displays. Turning off uses 1× scaling for faster redraws.",
      keywords: "hidpi retina dpr resolution 2x canvas gpu memory",
      impact: { direction: "down", level: "med", label: "Med GPU/RAM" },
      value: prefs.highDpiCanvas,
    },
  ];

  const behaviorItems: Array<{
    key:
      | "minimizeToTrayOnClose"
      | "minimizeToTrayDuringRun"
      | "hideBotWindows"
      | "lowerResourceUsageDuringRun"
      | "autoClaimDailyCheckins"
      | "checkUpdatesOnLaunch"
      | "autoTranslateNotes"
      | "notifyOnFinish";
    title: string;
    desc: string;
    keywords: string;
    value: boolean;
  }> = [
    {
      key: "minimizeToTrayOnClose",
      title: "Minimize to system tray when closed",
      desc: "Hides Halcyon to the system tray instead of exiting when you click Close.",
      keywords: "minimize close tray exit quit window background",
      value: prefs.minimizeToTrayOnClose,
    },
    {
      key: "minimizeToTrayDuringRun",
      title: "Minimize Halcyon to tray during automation",
      desc: "Automatically hides Halcyon to the system tray while a daily run or routine is active, and brings it back when finished.",
      keywords: "minimize tray automation run routine hide restore background focus",
      value: prefs.minimizeToTrayDuringRun,
    },
    {
      key: "hideBotWindows",
      title: "Hide bot windows during automation",
      desc: "Completely hides community bot GUIs and console windows while dailies or routines run so only the game stays visible.",
      keywords: "hide bot windows gui console headless silent bettergi march7th onedragon maa maafgo nkas",
      value: prefs.hideBotWindows,
    },
    {
      key: "lowerResourceUsageDuringRun",
      title: "Lower Halcyon resource usage while a game is running",
      desc: "Automatically lowers process priority and pauses UI animations/blur whenever a bot or routine is active so games run smoothly.",
      keywords: "lower resource usage cpu ram priority background game launched",
      value: prefs.lowerResourceUsageDuringRun,
    },
    {
      key: "autoClaimDailyCheckins",
      title: "Auto-claim daily web check-ins",
      desc: "Quietly claims unclaimed HoYoLAB (Genshin, Star Rail, ZZZ) and SKPort (Endfield) daily web attendance rewards once per day.",
      keywords: "auto claim daily web check-in attendance hoyolab skport rewards",
      value: prefs.autoClaimDailyCheckins,
    },
    {
      key: "checkUpdatesOnLaunch",
      title: "Check for bot updates on launch",
      desc: "Quietly checks GitHub Releases in the background on startup and highlights the Updates icon when a new bot release is ready.",
      keywords: "updates launch startup github check network background",
      value: prefs.checkUpdatesOnLaunch,
    },
    {
      key: "autoTranslateNotes",
      title: "Auto-translate Chinese patch notes",
      desc: "Show English translations by default on the Updates page (you can still toggle original notes per bot).",
      keywords: "translate chinese english patch notes release updates",
      value: prefs.autoTranslateNotes,
    },
    {
      key: "notifyOnFinish",
      title: "Record run completion notifications",
      desc: "Logs run completion and warning notices into the Notification Tray (and optional toasts).",
      keywords: "toast notifications alerts finish complete bell tray",
      value: prefs.notifyOnFinish,
    },
  ];

  const showWindowSizeRow = matches(
    "appearance window size preset default small 1180 760 940 620 lock collapse"
  );

  const showShortcutsSection = matches(
    "keyboard shortcuts hotkeys keybindings edit reset ctrl"
  );
  const showDiscordRpcSection = matches(
    "discord rich presence rpc status game idle activity"
  );

  const showLowPerfMaster = matches(
    "appearance performance low performance mode fast boost potato optimize fps lag cpu gpu increases performance"
  );
  const matchedVisualEffects = visualEffectItems.filter((item) =>
    matches(
      "appearance performance visual effects optimizations lowers performance",
      item.title,
      item.desc,
      item.keywords
    )
  );
  const showVisualEffectsSection =
    showLowPerfMaster || matchedVisualEffects.length > 0;
  const showAppearanceSection = showWindowSizeRow || showVisualEffectsSection;
  const effectiveSubmenuOpen = q
    ? matchedVisualEffects.length > 0
    : effectsSubmenuOpen;

  const matchedBehaviorItems = behaviorItems.filter((item) =>
    matches("behavior preferences", item.title, item.desc, item.keywords)
  );
  const showAutostartRow = matches(
    "behavior autostart startup windows sign-in logon webhook alerts scheduled tasks dailies routines launch halcyon"
  );
  const showNotifDeliveryRow = matches(
    "behavior notification delivery quiet tray bell toast popup disturb"
  );
  const showUpdateSourceRow = matches(
    "behavior bot update source download method git github silent launcher updater cdn mirror cloudflare ghproxy"
  );
  const showHoyolabSection = matches(
    "hoyolab real-time notes resin trailblaze power battery commissions cookie account sync"
  );
  const showSkportSection = matches(
    "skport gryphline endfield arknights real-time notes sanity check-in attendance token account sync"
  );
  const showBlablalinkSection = matches(
    "blablalink shiftypad nikke level infinite outpost synchro campaign cookie account sync"
  );
  const showMorimensSection = matches(
    "morimens eremora uid keeper awakener d-zone phantasmal dive profile account sync"
  );
  const showWuwaSection = matches(
    "wuthering waves wuwa kuro pass rover waveplates crystal solvent pioneer podcast convene solaris profile account sync"
  );
  const showFgoSection = matches(
    "fgo fate grand order chaldea rayshift atlas academy servant support friend code master ap profile account sync"
  );
  const showArknightsSection = matches(
    "arknights yostar passport sanity doctor recruitment orundum lmd drones email code token sync"
  );
  const showWebhookSection = matches(
    "discord webhook notifications alerts embed screenshot failure routine ping channel quiet hours silent cooldown digest compact preview mute"
  );
  const showRemoteAccessSection = matches(
    "remote access tailscale phone mobile safari web bridge https url"
  );
  const showBehaviorSection =
    matchedBehaviorItems.length > 0 ||
    showAutostartRow ||
    showNotifDeliveryRow ||
    showUpdateSourceRow;

  const showScheduleSection = matches(
    "daily schedule windows task scheduler halcyon time logon manual"
  );

  const matchedGames = GAME_LIST.filter((g) =>
    matches("games sidebar overview", g.name, g.shortName, g.botName)
  );
  const showGamesSection = matchedGames.length > 0;

  const showFolderRow = matches(
    "maintenance automation folder c:\\automation open explorer"
  );
  const showCleanupRow = matches(
    "maintenance process cleanup terminate kill leftover bot"
  );
  const showOnboardingRow = matches(
    "maintenance setup wizard replay onboarding welcome"
  );
  const showMigrateRow = matches(
    "maintenance migrate legacy automation c:\\automation c:\\halcyon folder move upgrade"
  );
  const showMaintenanceSection =
    showFolderRow || showCleanupRow || showOnboardingRow || showMigrateRow;

  const showPathsSection = matches(
    "paths setup prerequisites winget powershell 7-zip git python install bot executable auto-detect folder"
  );
  const showAboutSection = matches(
    "about halcyon version v0.4.2 connected bots bettergi march7th onedragon maaend maa nikkeautoscript updates"
  );

  const isSearching = q.length > 0;
  const visible = (cat: SettingsCategoryId, matched: boolean) =>
    isSearching ? matched : activeCategory === cat;

  const hasAnyMatch =
    !isSearching ||
    showAppearanceSection ||
    showBehaviorSection ||
    showShortcutsSection ||
    showHoyolabSection ||
    showSkportSection ||
    showBlablalinkSection ||
    showMorimensSection ||
    showWuwaSection ||
    showFgoSection ||
    showArknightsSection ||
    showWebhookSection ||
    showDiscordRpcSection ||
    showRemoteAccessSection ||
    showGamesSection ||
    showPathsSection ||
    showScheduleSection ||
    showMaintenanceSection ||
    showAboutSection;

  const enabledEffectsCount = visualEffectItems.filter((i) => i.value).length;

  const categoryMeta: Record<
    SettingsCategoryId,
    { title: string; subtitle: string }
  > = {
    appearance: {
      title: "Appearance",
      subtitle:
        "Window sizing, visual effects, artwork canvases, blur, and animations.",
    },
    behavior: {
      title: "Behavior",
      subtitle:
        "Autostart, tray minimization, daily web check-ins, notifications, and bot updates.",
    },
    shortcuts: {
      title: "Keyboard shortcuts",
      subtitle: "Global hotkeys for quick navigation, routines, and actions.",
    },
    accounts: {
      title: "Game accounts",
      subtitle:
        "Connect HoYoLAB, SKPort, BlaBlaLink, Yostar Passport, Eremora, Kuro Pass, and FGO for live stamina and profiles.",
    },
    discord: {
      title: "Discord & alerts",
      subtitle: "Run completion webhooks and local Discord Rich Presence status.",
    },
    remote: {
      title: "Remote access",
      subtitle: "Access Halcyon from your phone or tablet over Tailscale HTTPS.",
    },
    games_paths: {
      title: "Games & paths",
      subtitle:
        "Toggle active games, install prerequisites or bots, and configure executable paths.",
    },
    schedule: {
      title: "Daily schedule",
      subtitle: "Automated daily or sign-in runs via Windows Task Scheduler.",
    },
    maintenance: {
      title: "Maintenance",
      subtitle: "Open the automation workspace, clean up stalled processes, or replay setup.",
    },
    about: {
      title: "About Halcyon",
      subtitle: "Version details, connected bot engines, and quick tools.",
    },
  };

  const navGroups: Array<{
    group: string;
    items: Array<{
      id: SettingsCategoryId;
      label: string;
      icon: typeof Palette;
      badge?: string;
    }>;
  }> = [
    {
      group: "General",
      items: [
        { id: "appearance", label: "Appearance", icon: Palette },
        { id: "behavior", label: "Behavior", icon: Sliders },
        { id: "shortcuts", label: "Shortcuts", icon: Keyboard },
      ],
    },
    {
      group: "Integrations",
      items: [
        { id: "accounts", label: "Game accounts", icon: Link2 },
        { id: "discord", label: "Discord & alerts", icon: Radio },
        { id: "remote", label: "Remote access", icon: Wifi },
      ],
    },
    {
      group: "Automation",
      items: [
        { id: "games_paths", label: "Games & paths", icon: FolderOpen },
        { id: "schedule", label: "Schedule", icon: Clock },
        { id: "maintenance", label: "Maintenance", icon: Wrench },
      ],
    },
    {
      group: "System",
      items: [{ id: "about", label: "About", icon: Info }],
    },
  ];

  const activeMeta = categoryMeta[activeCategory];

  useLayoutEffect(() => {
    const updateRailPill = () => {
      const listEl = navListRef.current;
      const btn = navItemRefs.current[activeCategory];
      if (!listEl || !btn || isSearching) {
        setRailPill((prev) =>
          prev.visible ? { ...prev, visible: false, animate: true } : prev
        );
        return;
      }
      const listRect = listEl.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      const nextTop = btnRect.top - listRect.top;
      const nextHeight = btnRect.height;
      const shouldAnimate = hasMeasuredRailPillRef.current;
      hasMeasuredRailPillRef.current = true;
      setRailPill((prev) =>
        prev.top === nextTop &&
        prev.height === nextHeight &&
        prev.visible &&
        prev.animate === shouldAnimate
          ? prev
          : {
              top: nextTop,
              height: nextHeight,
              visible: true,
              animate: shouldAnimate,
            }
      );
    };

    updateRailPill();
    const listEl = navListRef.current;
    if (!listEl || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(updateRailPill);
    ro.observe(listEl);
    return () => ro.disconnect();
  }, [activeCategory, isSearching]);

  const paneAnimClass = isSearching
    ? "animate-tab-enter-fade"
    : paneDirectionRef.current === "down"
    ? "animate-settings-enter-down"
    : paneDirectionRef.current === "up"
    ? "animate-settings-enter-up"
    : "animate-tab-enter-fade";

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden animate-panel-enter">
      {/* Left Settings Category Rail (Discord / T3 Code style) */}
      <aside className="flex w-[228px] shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/55">
        <div className="px-3.5 pt-4 pb-3 space-y-2.5 border-b border-[var(--border-subtle)]">
          <div className="px-1 text-[13px] font-medium text-[var(--text-primary)]">
            Settings
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-subtle)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search settings..."
              className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-8 pr-7 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none transition-colors duration-150 focus:border-[var(--border-strong)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear settings search"
                className="btn-press animate-tab-enter-fade absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-5 w-5 items-center justify-center rounded text-[var(--text-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3">
          <div ref={navListRef} className="relative space-y-4">
            {/* Gliding active category highlight pill */}
            {railPill.height > 0 && (
              <span
                aria-hidden="true"
                style={{
                  transform: `translate3d(0, ${railPill.top}px, 0)`,
                  height: `${railPill.height}px`,
                  opacity: railPill.visible ? 1 : 0,
                  transition: railPill.animate
                    ? "transform 220ms var(--ease-drawer), height 220ms var(--ease-drawer), opacity 160ms var(--ease-out)"
                    : "none",
                }}
                className="pointer-events-none absolute inset-x-0 top-0 z-0 rounded-lg bg-[var(--bg-hover)] shadow-[inset_0_1px_0_var(--surface-highlight)]"
              />
            )}

            {navGroups.map((g) => (
              <div key={g.group} className="relative z-10">
                <div className="px-2.5 pb-1 text-[11px] font-medium text-[var(--text-subtle)]">
                  {g.group}
                </div>
                <div className="space-y-0.5">
                  {g.items.map((item) => {
                    const Icon = item.icon;
                    const selected = !isSearching && activeCategory === item.id;
                    return (
                      <button
                        key={item.id}
                        ref={(el) => {
                          navItemRefs.current[item.id] = el;
                        }}
                        type="button"
                        onClick={() => selectCategory(item.id)}
                        className={cn(
                          "btn-press relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors duration-150",
                          selected
                            ? "font-medium text-[var(--text-primary)]"
                            : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/70 hover:text-[var(--text-primary)]"
                        )}
                      >
                        <Icon
                          className={cn(
                            "h-3.5 w-3.5 shrink-0 transition-colors duration-150",
                            selected
                              ? "text-[var(--text-primary)]"
                              : "text-[var(--text-muted)]"
                          )}
                        />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </nav>

        <div className="border-t border-[var(--border-subtle)] px-3.5 py-2.5 flex items-center justify-between gap-2">
          <span className="font-mono-tech text-[10.5px] text-[var(--text-subtle)]">
            Halcyon v0.4.2
          </span>
          <button
            type="button"
            onClick={onOpenUpdates}
            className="btn-press inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <ArrowDownCircle className="h-3 w-3" />
            <span>Updates</span>
          </button>
        </div>
      </aside>

      {/* Right Focused Category Pane */}
      <div
        ref={paneScrollRef}
        className="flex-1 min-w-0 overflow-y-auto px-7 py-6"
      >
        <div
          key={isSearching ? "search" : activeCategory}
          className={cn("max-w-[760px] pb-10 space-y-5", paneAnimClass)}
        >
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--border-hairline)] pb-4">
            <div>
              <h1 className="text-[20px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
                {isSearching ? "Search results" : activeMeta.title}
              </h1>
              <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
                {isSearching
                  ? `Showing matching settings for "${searchQuery.trim()}"`
                  : activeMeta.subtitle}
              </p>
            </div>
            {isSearching && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="btn-press inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3 w-3" />
                <span>Clear search</span>
              </button>
            )}
          </div>

          {!hasAnyMatch && (
            <div className="surface-card animate-tab-enter-fade rounded-xl px-5 py-10 text-center">
              <p className="text-[13px] text-[var(--text-muted)]">
                No settings match{" "}
                <span className="text-[var(--text-primary)]">
                  &ldquo;{searchQuery}&rdquo;
                </span>
                .
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="btn-press mt-3 inline-flex h-8 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                Clear search
              </button>
            </div>
          )}

          {/* Appearance */}
          {visible("appearance", showAppearanceSection) && (
            <div className="space-y-4">
              {(!isSearching || showWindowSizeRow) && (
                <section className="surface-card rounded-xl overflow-hidden divide-y divide-[var(--border-subtle)]">
                  <div className="px-5 py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
                          <Monitor className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                          <span>Window size</span>
                        </div>
                        <div className="mt-0.5 text-[12px] leading-relaxed text-[var(--text-muted)]">
                          Fixed launcher frame without accidental resize or maximize.
                        </div>
                      </div>
                      <SegmentedControl
                        size="sm"
                        variant="primary"
                        value={prefs.windowSize}
                        onChange={onChangeWindowSize}
                        options={WINDOW_SIZE_OPTIONS}
                      />
                    </div>
                    <p className="mt-2 text-[11.5px] text-[var(--text-subtle)]">
                      Small screen mode is in alpha and may feel tighter on dense views like Routines.
                    </p>
                  </div>
                </section>
              )}

              {(!isSearching || showVisualEffectsSection) && (
                <section className="surface-card rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
                    <div>
                      <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
                        <Zap className="h-3.5 w-3.5 text-[#82be90]" />
                        <span>Visual effects &amp; performance</span>
                      </h2>
                      <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                        Tune animations, artwork canvases, dithered bars, and GPU effects.
                      </p>
                    </div>
                  </div>

                  {(!isSearching || showLowPerfMaster) && (
                    <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/45">
                      <SettingSwitchRow
                        title="Low performance mode"
                        desc="Automatically disables all heavy visual effects, ASCII artwork, blur, animations, and HiDPI rendering for the fastest possible performance."
                        checked={prefs.lowPerformanceMode}
                        impact={{
                          direction: "up",
                          level: "boost",
                          label: "Boosts performance",
                        }}
                        onToggle={() =>
                          onChangePrefs({
                            lowPerformanceMode: !prefs.lowPerformanceMode,
                          })
                        }
                      />
                    </div>
                  )}

                  {(isSearching ? matchedVisualEffects : visualEffectItems).length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setEffectsSubmenuOpen((o) => !o)}
                        className="row-interactive flex w-full items-center justify-between gap-3 px-5 py-3 text-left"
                      >
                        <div className="flex items-center gap-2">
                          <ChevronDown
                            className={cn(
                              "h-3.5 w-3.5 text-[var(--text-subtle)] transition-transform duration-150",
                              effectiveSubmenuOpen ? "" : "-rotate-90"
                            )}
                          />
                          <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                            Visual effects &amp; optimizations
                          </span>
                        </div>
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[11px]",
                            prefs.lowPerformanceMode
                              ? "border-[#82be90]/30 bg-[#82be90]/10 text-[#82be90]"
                              : "border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                          )}
                        >
                          {prefs.lowPerformanceMode
                            ? "All off (Low performance mode)"
                            : `${enabledEffectsCount} of ${visualEffectItems.length} enabled`}
                        </span>
                      </button>

                      <div className="collapsible-grid" data-open={effectiveSubmenuOpen}>
                        <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/25">
                          <div
                            className="collapsible-grid"
                            data-open={prefs.lowPerformanceMode}
                          >
                            <div>
                              <div className="border-b border-[var(--border-subtle)] px-5 py-2.5 text-[11.5px] text-[var(--text-muted)] bg-[var(--bg-elevated)]/45">
                                These options are automatically switched off while{" "}
                                <span className="font-medium text-[var(--text-primary)]">
                                  Low performance mode
                                </span>{" "}
                                is enabled. Turn it off above to customize them individually.
                              </div>
                            </div>
                          </div>
                          <div className="divide-y divide-[var(--border-subtle)]">
                            {(isSearching ? matchedVisualEffects : visualEffectItems).map(
                              (item) => (
                                <SettingSwitchRow
                                  key={item.key}
                                  title={item.title}
                                  desc={item.desc}
                                  checked={prefs.lowPerformanceMode ? false : item.value}
                                  impact={item.impact}
                                  disabled={prefs.lowPerformanceMode}
                                  overriddenLabel="Auto off"
                                  onToggle={() =>
                                    onChangePrefs({ [item.key]: !item.value })
                                  }
                                />
                              )
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}

          {/* Behavior */}
          {visible("behavior", showBehaviorSection) && (
            <section className="surface-card rounded-xl overflow-hidden divide-y divide-[var(--border-subtle)]">
              {(!isSearching || showAutostartRow) && (
                <SettingSwitchRow
                  title="Start Halcyon with Windows"
                  desc="Launches Halcyon automatically when you sign in to Windows."
                  importantNote="Keep this enabled so Halcyon stays ready in the background to send Discord webhook updates (stamina alerts, endgame resets, daily digests), claim daily web check-ins, and run your scheduled tasks and routines automatically."
                  checked={autostart?.enabled ?? false}
                  disabled={savingAutostart}
                  onToggle={async () => {
                    setSavingAutostart(true);
                    try {
                      await onToggleAutostart(!(autostart?.enabled ?? false));
                    } finally {
                      setSavingAutostart(false);
                    }
                  }}
                />
              )}
              {(isSearching ? matchedBehaviorItems : behaviorItems).map((item) => (
                <SettingSwitchRow
                  key={item.key}
                  title={item.title}
                  desc={item.desc}
                  checked={item.value}
                  onToggle={() => onChangePrefs({ [item.key]: !item.value })}
                />
              ))}
              {(!isSearching || showNotifDeliveryRow) && (
                <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)]">
                      <Bell className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                      <span>Notification delivery</span>
                    </div>
                    <div className="mt-0.5 text-[12px] leading-relaxed text-[var(--text-muted)]">
                      {prefs.notificationDelivery === "tray"
                        ? "Quiet mode: notifications collect silently in the top-right Notification Tray so they never interrupt you."
                        : "Shows bottom-right pop-up toasts in addition to logging into the Notification Tray."}
                    </div>
                  </div>
                  <SegmentedControl
                    size="sm"
                    variant="primary"
                    value={prefs.notificationDelivery}
                    onChange={(v) => onChangePrefs({ notificationDelivery: v })}
                    options={NOTIF_DELIVERY_OPTIONS}
                  />
                </div>
              )}
              {(!isSearching || showUpdateSourceRow) && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5">
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium text-[var(--text-primary)]">
                        Bot update source
                      </div>
                      <div className="mt-0.5 text-[12px] leading-relaxed text-[var(--text-muted)]">
                        {prefs.botUpdateMethod === "silent"
                          ? "Updates OneDragon via git and BetterGI / March7thAssistant directly from GitHub Releases in the background without opening their apps."
                          : "Launches each bot's built-in updater or launcher window instead."}
                      </div>
                    </div>
                    <SegmentedControl
                      size="sm"
                      variant="primary"
                      value={prefs.botUpdateMethod}
                      onChange={(v) => onChangePrefs({ botUpdateMethod: v })}
                      options={BOT_UPDATE_METHOD_OPTIONS}
                    />
                  </div>
                  <div
                    className="collapsible-grid"
                    data-open={prefs.botUpdateMethod === "silent"}
                  >
                    <div>
                      <div className="border-t border-[var(--border-subtle)] px-5 py-3.5 bg-[var(--bg-canvas)]/35">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                              Repository download CDN / mirror
                            </div>
                            <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                              Route bot archive downloads &amp; git fetches through a mirror if GitHub is slow or blocked.
                            </div>
                          </div>
                          <SegmentedControl
                            size="sm"
                            variant="primary"
                            value={prefs.botUpdateMirror}
                            onChange={(v) => onChangePrefs({ botUpdateMirror: v })}
                            options={BOT_UPDATE_MIRROR_OPTIONS}
                          />
                        </div>
                        <div
                          className="collapsible-grid"
                          data-open={prefs.botUpdateMirror === "custom"}
                        >
                          <div>
                            <div className="pt-2.5">
                              <input
                                type="text"
                                value={prefs.customMirrorUrl}
                                onChange={(e) =>
                                  onChangePrefs({ customMirrorUrl: e.target.value })
                                }
                                placeholder="https://mirror.example.com"
                                className="font-mono-tech h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none transition-colors duration-150 focus:border-[var(--border-strong)]"
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Shortcuts */}
          {visible("shortcuts", showShortcutsSection) && (
            <section className="surface-card rounded-xl overflow-hidden divide-y divide-[var(--border-subtle)]">
              <SettingSwitchRow
                title="Keyboard shortcuts"
                desc="Enable editable global keyboard shortcuts for quick navigation, notifications, and running routines."
                checked={prefs.shortcutsEnabled}
                onToggle={() =>
                  onChangePrefs({ shortcutsEnabled: !prefs.shortcutsEnabled })
                }
              />
              <div className="flex flex-wrap items-center gap-2 px-5 py-3 bg-[var(--bg-sidebar)]/50">
                <button
                  type="button"
                  onClick={onOpenShortcutsModal}
                  className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-3.5 text-[12px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)]"
                >
                  <Keyboard className="h-3.5 w-3.5" />
                  <span>Show &amp; edit shortcuts</span>
                </button>
                <button
                  type="button"
                  onClick={onResetShortcuts}
                  className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset to defaults</span>
                </button>
              </div>
            </section>
          )}

          {/* Game Accounts */}
          {visible(
            "accounts",
            !q ||
              showHoyolabSection ||
              showSkportSection ||
              showArknightsSection ||
              showBlablalinkSection ||
              showMorimensSection ||
              showWuwaSection ||
              showFgoSection ||
              matches("privacy local token cookie password security data server")
          ) && (
            <div className="surface-strip flex items-start gap-3 rounded-xl px-4 py-3.5">
              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#82be90]/12 text-[#82be90]">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                  100% local — nothing ever gets sent to us
                </div>
                <p className="m-0 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                  Halcyon has no backend server, no telemetry, and never collects or stores any of your account info. Sign-in windows connect directly to each game&apos;s official site — Halcyon never sees your password, keeps your session strictly on this PC, and never shares anything with us or any third party.
                </p>
              </div>
            </div>
          )}
          {visible("accounts", showHoyolabSection) && (
            <HoyolabConnectCard
              status={hoyolabStatus}
              syncing={hoyolabSyncing}
              onConnect={onConnectHoyolab}
              onSelectAccount={onSelectHoyolabAccount}
              onDisconnect={onDisconnectHoyolab}
              onRefreshNotes={onRefreshHoyolab}
            />
          )}
          {visible("accounts", showSkportSection) && (
            <SkportConnectCard
              status={endfieldStatus}
              syncing={endfieldSyncing}
              onConnect={onConnectEndfield}
              onSelectAccount={onSelectEndfieldAccount}
              onDisconnect={onDisconnectEndfield}
              onRefreshNotes={onRefreshEndfield}
              onClaimAttendance={onClaimEndfieldAttendance}
            />
          )}
          {visible("accounts", showArknightsSection) && (
            <Suspense fallback={<LazySectionFallback heightClass="h-36" />}>
              <ArknightsConnectCard
                status={arknightsStatus}
                syncing={arknightsSyncing}
                onSendCode={onSendArknightsCode}
                onVerifyCode={onVerifyArknightsCode}
                onSaveToken={onSaveArknightsToken}
                onDisconnect={onDisconnectArknights}
                onRefreshNotes={onRefreshArknights}
              />
            </Suspense>
          )}
          {visible("accounts", showBlablalinkSection) && (
            <BlablalinkConnectCard
              status={nikkeStatus}
              syncing={nikkeSyncing}
              onConnect={onConnectNikke}
              onDisconnect={onDisconnectNikke}
              onRefreshNotes={onRefreshNikke}
            />
          )}
          {visible("accounts", showMorimensSection) && (
            <Suspense fallback={<LazySectionFallback heightClass="h-32" />}>
              <MorimensConnectCard
                status={morimensStatus}
                syncing={morimensSyncing}
                onConnect={onConnectMorimens}
                onDisconnect={onDisconnectMorimens}
                onRefresh={onRefreshMorimens}
              />
            </Suspense>
          )}
          {visible("accounts", showWuwaSection) && (
            <Suspense fallback={<LazySectionFallback heightClass="h-36" />}>
              <WuwaConnectCard
                status={wuwaStatus}
                syncing={wuwaSyncing}
                onStatusChange={onWuwaStatusChange}
                onDisconnect={onDisconnectWuwa}
                onRefresh={() => void onSyncWuwa(true)}
              />
            </Suspense>
          )}
          {visible("accounts", showFgoSection) && (
            <Suspense fallback={<LazySectionFallback heightClass="h-36" />}>
              <FgoConnectCard
                status={fgoStatus}
                syncing={fgoSyncing}
                onConnect={onConnectFgo}
                onDisconnect={onDisconnectFgo}
                onRefresh={() => onRefreshFgo(true)}
              />
            </Suspense>
          )}

          {/* Discord & Alerts */}
          {visible("discord", showWebhookSection) && (
            <Suspense fallback={<LazySectionFallback heightClass="h-44" />}>
              <DiscordWebhookCard />
            </Suspense>
          )}
          {visible(
            "discord",
            matches(
              "stamina sanity overcap alerts resin trailblaze battery waveplates ap fgo discord threshold notify"
            )
          ) && (
            <section className="surface-card rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--border-hairline)]">
                <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
                  <Bell className="h-3.5 w-3.5 text-[#d6b46a]" />
                  <span>Stamina &amp; Sanity overcap alerts</span>
                </h2>
                <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                  Notify you once per cap cycle when Resin, Trailblaze Power, Battery Charge, Sanity, Waveplates, or FGO AP approaches full.
                </p>
              </div>
              <div className="divide-y divide-[var(--border-subtle)]">
                <SettingSwitchRow
                  title="Enable overcap alerts"
                  desc="Logs an alert into Halcyon's Notification Tray whenever any connected game reaches your threshold."
                  checked={prefs.staminaAlertsEnabled}
                  onToggle={() =>
                    onChangePrefs({
                      staminaAlertsEnabled: !prefs.staminaAlertsEnabled,
                    })
                  }
                />
                <div
                  className={cn(
                    "flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 transition-opacity",
                    !prefs.staminaAlertsEnabled && "opacity-45 pointer-events-none"
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-[var(--text-primary)]">
                      Alert threshold
                    </div>
                    <div className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                      Trigger once stamina/sanity reaches this percentage of cap.
                    </div>
                  </div>
                  <SegmentedControl
                    size="sm"
                    variant="primary"
                    value={String(prefs.staminaAlertThresholdPct ?? 90)}
                    onChange={(v) =>
                      onChangePrefs({ staminaAlertThresholdPct: Number(v) })
                    }
                    options={STAMINA_THRESHOLD_OPTIONS}
                  />
                </div>
                <SettingSwitchRow
                  title="Also forward alerts to Discord webhook"
                  desc="Sends a warm-gold stamina embed to your configured Discord webhook channel."
                  checked={prefs.staminaAlertDiscord}
                  disabled={!prefs.staminaAlertsEnabled}
                  onToggle={() =>
                    onChangePrefs({
                      staminaAlertDiscord: !prefs.staminaAlertDiscord,
                    })
                  }
                />
              </div>
            </section>
          )}
          {visible(
            "discord",
            matches(
              "endgame reset reminders abyss moc pure fiction apocalyptic shadow shiyu deadly assault annihilation discord alert"
            )
          ) && (
            <section className="surface-card rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--border-hairline)]">
                <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
                  <Clock className="h-3.5 w-3.5 text-[#d6b46a]" />
                  <span>Endgame reset reminders</span>
                </h2>
                <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                  Warn you once per cycle when an uncleared endgame mode (Spiral Abyss, Theater, MoC, Pure Fiction, Apocalyptic Shadow, Shiyu, Deadly Assault, or Annihilation) is about to reset.
                </p>
              </div>
              <div className="divide-y divide-[var(--border-subtle)]">
                <SettingSwitchRow
                  title="Enable endgame reset reminders"
                  desc="Checks active endgame reset timers and alerts your Notification Tray when uncleared modes are running out of time."
                  checked={prefs.endgameAlertsEnabled}
                  onToggle={() =>
                    onChangePrefs({
                      endgameAlertsEnabled: !prefs.endgameAlertsEnabled,
                    })
                  }
                />
                <div
                  className={cn(
                    "flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 transition-opacity",
                    !prefs.endgameAlertsEnabled && "opacity-45 pointer-events-none"
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-[var(--text-primary)]">
                      Reminder window
                    </div>
                    <div className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                      Notify when an uncleared mode has less than this many hours left.
                    </div>
                  </div>
                  <SegmentedControl
                    size="sm"
                    variant="primary"
                    value={String(prefs.endgameAlertHours ?? 24)}
                    onChange={(v) =>
                      onChangePrefs({ endgameAlertHours: Number(v) })
                    }
                    options={ENDGAME_ALERT_HOURS_OPTIONS}
                  />
                </div>
                <SettingSwitchRow
                  title="Also forward reminders to Discord webhook"
                  desc="Sends an endgame reset warning embed to your configured Discord webhook."
                  checked={prefs.endgameAlertDiscord}
                  disabled={!prefs.endgameAlertsEnabled}
                  onToggle={() =>
                    onChangePrefs({
                      endgameAlertDiscord: !prefs.endgameAlertDiscord,
                    })
                  }
                />
              </div>
            </section>
          )}
          {visible("discord", showDiscordRpcSection) && (
            <section className="surface-card rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--border-hairline)]">
                <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
                  <Radio className="h-3.5 w-3.5 text-[#a696d6]" />
                  <span>Discord Rich Presence</span>
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                  Connects directly to your local Discord desktop client via IPC to display active dailies and routines.
                </p>
              </div>
              <div className="divide-y divide-[var(--border-subtle)]">
                <SettingSwitchRow
                  title="Show Discord Presence"
                  desc="Enables Discord Rich Presence whenever Discord is open on this PC."
                  checked={prefs.discordRpcEnabled}
                  onToggle={() =>
                    onChangePrefs({ discordRpcEnabled: !prefs.discordRpcEnabled })
                  }
                />
                <SettingSwitchRow
                  title="Show current game / routine on Discord status"
                  desc="Displays the active game or routine while you play or run automation."
                  checked={prefs.discordRpcShowGame}
                  disabled={!prefs.discordRpcEnabled}
                  onToggle={() =>
                    onChangePrefs({ discordRpcShowGame: !prefs.discordRpcShowGame })
                  }
                />
                <SettingSwitchRow
                  title="Show linked account details on Discord"
                  desc="Opt-in: displays your in-game name & level and adds a View Profile button (Enka.Network / Eremora) when that game's account is connected."
                  checked={prefs.discordRpcShowAccountDetails}
                  disabled={!prefs.discordRpcEnabled || !prefs.discordRpcShowGame}
                  onToggle={() =>
                    onChangePrefs({
                      discordRpcShowAccountDetails:
                        !prefs.discordRpcShowAccountDetails,
                    })
                  }
                />
                <SettingSwitchRow
                  title="Show RPC when idling"
                  desc='Keep a Halcyon idle status visible on Discord when no game or routine is running. Note: turning this on will show "Playing Halcyon" all the time while Halcyon runs in the system tray.'
                  checked={prefs.discordRpcShowIdle}
                  disabled={!prefs.discordRpcEnabled}
                  onToggle={() =>
                    onChangePrefs({ discordRpcShowIdle: !prefs.discordRpcShowIdle })
                  }
                />
              </div>
              <div
                className="collapsible-grid"
                data-open={prefs.discordRpcEnabled}
              >
                <div>
                  <div className="border-t border-[var(--border-subtle)] px-5 py-4 bg-[var(--bg-canvas)]/25 space-y-3">
                    {prefs.discordRpcEnabled && (
                      <Suspense fallback={<LazySectionFallback heightClass="h-28" />}>
                        <DiscordRpcPreview
                          enabled={prefs.discordRpcEnabled}
                          showGame={prefs.discordRpcShowGame}
                          showAccountDetails={prefs.discordRpcShowAccountDetails}
                          showIdle={prefs.discordRpcShowIdle}
                        />
                      </Suspense>
                    )}
                    <div className="text-[11.5px] text-[var(--text-muted)]">
                      Supports all 9 games (Genshin, Star Rail, ZZZ, Endfield, Arknights, NIKKE, Morimens, Wuthering Waves, Fate/Grand Order) &mdash; shows active game &amp; bot status automatically whenever Discord is open on this PC.
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Remote Access */}
          {visible("remote", showRemoteAccessSection) && (
            <Suspense fallback={<LazySectionFallback heightClass="h-36" />}>
              <RemoteAccessCard />
            </Suspense>
          )}

          {/* Games & Paths */}
          {visible("games_paths", showGamesSection) && (
            <section className="surface-card rounded-xl overflow-hidden">
              <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-hairline)]">
                <div>
                  <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                    Active games
                  </h2>
                  <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                    Choose which games appear in your sidebar and overview.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onRefreshScan}
                  className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-2.5 text-[12px] text-[var(--text-secondary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Rescan</span>
                </button>
              </div>

              <div className="divide-y divide-[var(--border-subtle)]">
                {(isSearching ? matchedGames : GAME_LIST).map((game) => {
                  const probe = scan?.games.find((g) => g.id === game.id);
                  const enabled = enabledGames.includes(game.id);
                  return (
                    <div
                      key={game.id}
                      className="flex items-center justify-between px-5 py-3 transition-colors duration-150 hover:bg-[var(--bg-elevated)]/35"
                    >
                      <div className="min-w-0 pr-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: game.accent }}
                          />
                          <span className="text-[13.5px] font-medium text-[var(--text-primary)]">
                            {game.name}
                          </span>
                          <span className="text-[12px] text-[var(--text-subtle)]">
                            {game.botName}
                          </span>
                        </div>
                        {probe && (
                          <div className="font-mono-tech mt-0.5 text-[11px] text-[var(--text-subtle)] truncate">
                            {probe.bot_exe}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        onClick={() => onToggleGame(game.id)}
                        className={cn(
                          "btn-press group/sw relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150",
                          enabled
                            ? "border-[var(--switch-on-bg)] bg-[var(--switch-on-bg)] hover:brightness-105"
                            : "border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:border-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                        )}
                      >
                        <span
                          className={cn(
                            "switch-thumb inline-block h-3.5 w-3.5 rounded-full group-hover/sw:scale-105",
                            enabled
                              ? "translate-x-[18px] bg-[var(--switch-thumb-on)]"
                              : "translate-x-[2px] bg-[var(--text-subtle)] group-hover/sw:bg-[var(--text-secondary)]"
                          )}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
          {visible("games_paths", showPathsSection) && (
            <Suspense fallback={<LazySectionFallback heightClass="h-44" />}>
              <PathsAndSetupCard onPathsChanged={onRefreshScan} />
            </Suspense>
          )}

          {/* Schedule */}
          {visible("schedule", showScheduleSection) && (
            <section className="surface-card rounded-xl p-5">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-[13.5px] font-medium text-[var(--text-primary)]">
                    Daily schedule
                  </h2>
                  <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                    Managed via Windows Task Scheduler
                  </p>
                </div>
                {schedule?.state && (
                  <span className="rounded-full bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)]">
                    {schedule.state}
                  </span>
                )}
              </div>

              <SegmentedControl
                className="mt-3.5"
                fullWidth
                size="md"
                variant="primary"
                value={mode}
                onChange={setMode}
                options={SCHEDULE_MODE_OPTIONS}
              />

              <div className="collapsible-grid" data-open={mode === "daily"}>
                <div>
                  <div className="mt-3 flex items-center justify-between rounded-lg bg-[var(--bg-sidebar)] px-3.5 py-2">
                    <span className="text-[12.5px] text-[var(--text-secondary)]">
                      Run time
                    </span>
                    <input
                      type="time"
                      value={time}
                      onChange={(e) => setTime(e.target.value)}
                      className="tabular-nums-ui rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[12.5px] text-[var(--text-primary)] outline-none transition-colors duration-150 focus:border-[var(--border-strong)]"
                    />
                  </div>
                </div>
              </div>

              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveSchedule}
                  className="btn-press btn-tactile inline-flex h-8 items-center rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                >
                  {saving ? "Saving..." : "Save schedule"}
                </button>
              </div>
            </section>
          )}

          {/* Maintenance */}
          {visible("maintenance", showMaintenanceSection) && (
            <section className="surface-card rounded-xl overflow-hidden divide-y divide-[var(--border-subtle)]">
              {(!isSearching || showFolderRow) && (
                <div className="p-5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                      Halcyon folder
                    </h2>
                    <p className="font-mono-tech mt-0.5 text-[12px] text-[var(--text-muted)] truncate">
                      {scan?.automation_root ?? "C:\\Halcyon"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenFolder}
                    className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-3.5 text-[12.5px] text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)]"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>Open folder</span>
                  </button>
                </div>
              )}

              {installStatus?.legacy_detected && (!isSearching || showMigrateRow) && (
                <div className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                          Migrate legacy build
                        </h2>
                        <span className="rounded-full border border-[#d6b46a]/30 bg-[#d6b46a]/10 px-2 py-0.5 text-[10.5px] font-medium text-[#d6b46a]">
                          Legacy detected
                        </span>
                      </div>
                      <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                        Moves{" "}
                        <span className="font-mono-tech text-[var(--text-secondary)]">
                          {installStatus.legacy_workspace_dir ?? "C:\\Automation"}
                        </span>{" "}
                        (bots, logs, screenshots, and runner scripts) into one unified folder, updates scheduled tasks, and cleans up the old installer copy.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={migrateTarget}
                      onChange={(e) => setMigrateTarget(e.target.value)}
                      placeholder="C:\Halcyon"
                      className="font-mono-tech h-8.5 min-w-[200px] flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
                    />
                    <button
                      type="button"
                      disabled={migratingLegacy}
                      onClick={async () => {
                        try {
                          const picked = await pickFolder(
                            "Choose new unified Halcyon folder",
                            migrateTarget
                          );
                          if (picked) setMigrateTarget(picked);
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : String(err));
                        }
                      }}
                      className="btn-press inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>Browse…</span>
                    </button>
                    <button
                      type="button"
                      disabled={migratingLegacy || !migrateTarget.trim()}
                      onClick={async () => {
                        setMigrateDeckStages(createInstallStages(true));
                        setMigratingLegacy(true);
                        try {
                          const res = await migrateLegacyInstall(migrateTarget, true);
                          migrateDeck.markAllDone(res.message);
                          toast.success(res.message);
                          onRefreshScan();
                          onRefreshInstallStatus?.();
                        } catch (err) {
                          const msg = err instanceof Error ? err.message : String(err);
                          migrateDeck.markError(msg);
                          toast.error(msg);
                        } finally {
                          setMigratingLegacy(false);
                        }
                      }}
                      className="btn-press btn-tactile inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                    >
                      <span>{migratingLegacy ? "Migrating..." : "Migrate now"}</span>
                    </button>
                  </div>
                  {migrateDeckStages.length > 0 && (
                    <div className="pt-2">
                      <SetupDeckCard stages={migrateDeckStages} />
                    </div>
                  )}
                </div>
              )}

              {(!isSearching || showCleanupRow) && (
                <div className="p-5 flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                      Process cleanup
                    </h2>
                    <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                      Terminate leftover game or bot processes if a run stalled.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onCleanup}
                    className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-3.5 text-[12.5px] text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Clean up</span>
                  </button>
                </div>
              )}

              {(!isSearching || showOnboardingRow) && (
                <div className="p-5 flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                      Setup wizard
                    </h2>
                    <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                      Re-run the welcome screen, prerequisite installer, and bot verification.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onReplayOnboarding}
                    className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-3.5 text-[12.5px] text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Replay onboarding</span>
                  </button>
                </div>
              )}

              {(!isSearching ||
                matches("backup export import restore json routines settings migrate")) && (
                <div className="p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                      Backup &amp; restore
                    </h2>
                    <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                      Export or restore routines, custom paths, widget layout, and preferences as JSON (excludes login tokens and webhooks).
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const text = await exportHalcyonBackup();
                          const blob = new Blob([text], {
                            type: "application/json",
                          });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement("a");
                          const dateStr = new Date().toISOString().slice(0, 10);
                          a.href = url;
                          a.download = `halcyon-backup-${dateStr}.json`;
                          a.click();
                          URL.revokeObjectURL(url);
                          toast.success("Exported Halcyon backup JSON");
                        } catch (err) {
                          toast.error(
                            typeof err === "string"
                              ? err
                              : "Could not export backup"
                          );
                        }
                      }}
                      className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Export</span>
                    </button>
                    <label className="btn-press inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)]">
                      <Upload className="h-3.5 w-3.5" />
                      <span>Import</span>
                      <input
                        type="file"
                        accept=".json,application/json"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file) return;
                          try {
                            const text = await file.text();
                            const msg = await importHalcyonBackup(text);
                            toast.success(`${msg} Reloading...`);
                            window.setTimeout(() => window.location.reload(), 650);
                          } catch (err) {
                            toast.error(
                              typeof err === "string"
                                ? err
                                : "Could not import backup"
                            );
                          }
                        }}
                      />
                    </label>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* About */}
          {visible("about", showAboutSection) && (
            <div className="space-y-4">
              <div className="surface-card rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <HalcyonLogo size={28} />
                    <div>
                      <div className="font-brand text-[15px] font-semibold leading-tight text-[var(--text-primary)]">
                        Halcyon
                      </div>
                      <div className="font-mono-tech text-[11px] text-[var(--text-subtle)]">
                        v0.4.2
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenUpdates}
                    className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)]"
                  >
                    <ArrowDownCircle className="h-3.5 w-3.5" />
                    <span>Check bot updates</span>
                  </button>
                </div>

                <p className="text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                  Unified gacha launcher &amp; automation hub across 9 games with Visual Routines, native game settings, live HoYoLAB, SKPort, BlaBlaLink, Yostar Passport, Eremora, Kuro Pass &amp; Rayshift/Atlas Academy profiles, Discord notifications, and Tailscale remote access.
                </p>
              </div>

              <div className="surface-card rounded-xl p-5 space-y-3">
                <div className="text-[13px] font-medium text-[var(--text-primary)]">
                  Connected bots
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[12px] text-[var(--text-muted)]">
                  {GAME_LIST.map((g) => {
                    const probe = scan?.games.find((x) => x.id === g.id);
                    return (
                      <div
                        key={g.id}
                        className="flex items-center justify-between rounded-lg bg-[var(--bg-sidebar)]/70 px-3 py-2"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: g.accent }}
                          />
                          <span className="truncate font-medium text-[var(--text-secondary)]">
                            {g.botName}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "text-[11px] shrink-0",
                            probe?.bot_detected
                              ? "text-[#82be90]"
                              : "text-[var(--text-subtle)]"
                          )}
                        >
                          {g.shortName}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
