import { Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Play,
  Square,
  CheckCircle2,
  XCircle,
  Image as ImageIcon,
  RotateCcw,
  Terminal,
  SlidersHorizontal,
  FolderOpen,
  X,
  ChevronDown,
  Workflow,
  Star,
  ArrowUpRight,
  History,
  Plus,
  GripVertical,
  Gamepad2,
  CalendarCheck,
} from "./icons";
import {
  GRID_COLS,
  GRID_GAP,
  GRID_ROW_HEIGHT,
  OVERVIEW_LAYOUT_PRESETS,
  findNextFreeSlot,
  getGridRowCount,
  normalizeGridLayout,
  placeWidgetAt,
  reflowGridWidgets,
  reorderGridWidgets,
  resizeGridWidget,
  type GridWidgetItem,
} from "../lib/overviewGrid";
import { useVisualPrefs } from "../lib/preferences";
import inteyvatImg from "../assets/inteyvat.webp";
import astralExpressImg from "../assets/astral-express.webp";
import bangbooImg from "../assets/bangboo.webp";
import endfieldImg from "../assets/endfield.webp";
import arknightsImg from "../assets/arknights.webp";
import nikkeImg from "../assets/nikke.webp";
import morimensImg from "../assets/morimens.webp";
import wuwaImg from "../assets/wuwa.webp";
import fgoImg from "../assets/fgo.webp";
import silverPalaceImg from "../assets/silverpalace.webp";
import { BrailleArtCanvas } from "./BrailleArtCanvas";
import { GameEnergyIcon } from "./GameEnergyIcon";
import { LazySectionFallback } from "./LazySectionFallback";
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
  WidgetCalmState,
  WidgetFrame,
  formatEtaShort,
} from "./widgets/WidgetPrimitives";
import type { WidgetPickerReadiness } from "./widgets/WidgetPickerModal";
import { PixelLoader } from "./PixelLoader";
import {
  LiveSessionClock,
  RollingCounter,
  RollingFraction,
  RollingPlaytime,
  RollingValue,
} from "./RollingMetrics";
import {
  collapseRevealVariants,
  gentleEase,
  snappySpring,
} from "../lib/motion";
import { useSilverPalace } from "../lib/useSilverPalace";
import { silverPalaceReadiness, SILVER_PALACE_PATH_HINT } from "../lib/silverPalaceReadiness";

const loadNewOverviewWidgets = () => import("./widgets/NewOverviewWidgets");
const ActionQueueWidget = lazy(() =>
  loadNewOverviewWidgets().then((m) => ({ default: m.ActionQueueWidget }))
);
const ArknightsRiicWidget = lazy(() =>
  loadNewOverviewWidgets().then((m) => ({ default: m.ArknightsRiicWidget }))
);
const AutomationOpsWidget = lazy(() =>
  loadNewOverviewWidgets().then((m) => ({ default: m.AutomationOpsWidget }))
);
const CurrencyLedgerWidget = lazy(() =>
  loadNewOverviewWidgets().then((m) => ({ default: m.CurrencyLedgerWidget }))
);
const DailyRadarWidget = lazy(() =>
  loadNewOverviewWidgets().then((m) => ({ default: m.DailyRadarWidget }))
);
const LaunchDockWidget = lazy(() =>
  loadNewOverviewWidgets().then((m) => ({ default: m.LaunchDockWidget }))
);
const LiveScreenWidget = lazy(() =>
  loadNewOverviewWidgets().then((m) => ({ default: m.LiveScreenWidget }))
);
const PlaytimePulseWidget = lazy(() =>
  loadNewOverviewWidgets().then((m) => ({ default: m.PlaytimePulseWidget }))
);

const loadRedeemAndPityCards = () => import("./RedeemAndPityCards");
const PityTrackerWidget = lazy(() =>
  loadRedeemAndPityCards().then((m) => ({ default: m.PityTrackerWidget }))
);
const RedeemCodesWidget = lazy(() =>
  loadRedeemAndPityCards().then((m) => ({ default: m.RedeemCodesWidget }))
);

const WidgetConfigPopover = lazy(() =>
  import("./widgets/WidgetConfigPopover").then((m) => ({
    default: m.WidgetConfigPopover,
  }))
);

const WidgetPickerModal = lazy(() =>
  import("./widgets/WidgetPickerModal").then((m) => ({
    default: m.WidgetPickerModal,
  }))
);

const CONFIGURABLE_NON_GAME_WIDGETS = new Set<string>([
  "stamina_tracker",
  "endgame_tracker",
  "pity_tracker",
  "redeem_codes",
  "playtime_pulse",
  "daily_radar",
  "live_screen",
]);

function widgetHasConfig(widgetId: string): boolean {
  if (CONFIGURABLE_NON_GAME_WIDGETS.has(widgetId)) return true;
  if (!widgetId.startsWith("game_")) return false;
  const gameId = GAME_WIDGET_TO_ID[widgetId as OverviewWidgetId];
  if (gameId) return !GAMES[gameId].launcherOnly;
  return (
    widgetId !== "game_morimens" &&
    widgetId !== "game_wuwa" &&
    widgetId !== "game_fgo" &&
    widgetId !== "game_silverpalace"
  );
}

import {
  getScreenshotCacheEpoch,
  getScreenshotThumbUrl,
  openAutomationFolder,
  readScreenshotBase64,
  subscribeScreenshotCacheEpoch,
  type ArknightsNotesResponse,
  type BotUpdateInfo,
  type EndfieldNotesResponse,
  type EndgameSummaryResponse,
  type EnvironmentScan,
  type FgoNotesResponse,
  type GamePitySummary,
  type GameRunResult,
  type GameRuntimeEntry,
  type HoyolabCheckinStatus,
  type HoyolabNotesResponse,
  type MorimensNotesResponse,
  type NikkeNotesResponse,
  type RoutineDocument,
  type RunHistoryResponse,
  type RunRecord,
  type RunnerLogEvent,
  type ScheduleInfo,
  type WuwaProfile,
} from "../lib/tauri";
import {
  GAMES,
  GAME_LIST,
  cn,
  computeWuwaWaveplatesLive,
  formatCaptureDateTime,
  formatClockTime,
  formatDuration,
  formatRelativeTimestamp,
  parseCaptureTimestamp,
  type GameId,
} from "../lib/utils";
import { useLiveLogs } from "../lib/liveStores";
import type { LightboxItem } from "./ImageLightbox";

export function motifFor(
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
  | "silverpalace"
  | "fgo" {
  if (id === "GenshinImpact") return "genshin";
  if (id === "StarRail") return "hsr";
  if (id === "Endfield") return "endfield";
  if (id === "Arknights") return "arknights";
  if (id === "Nikke") return "nikke";
  if (id === "Morimens") return "morimens";
  if (id === "WutheringWaves") return "wuwa";
  if (id === "SilverPalace") return "silverpalace";
  if (id === "FateGrandOrder") return "fgo";
  return "zzz";
}

export function imageFor(id: GameId): string | undefined {
  if (id === "GenshinImpact") return inteyvatImg;
  if (id === "StarRail") return astralExpressImg;
  if (id === "Endfield") return endfieldImg;
  if (id === "Arknights") return arknightsImg;
  if (id === "Nikke") return nikkeImg;
  if (id === "Morimens") return morimensImg;
  if (id === "WutheringWaves") return wuwaImg;
  if (id === "SilverPalace") return silverPalaceImg;
  if (id === "FateGrandOrder") return fgoImg;
  return bangbooImg;
}

export { computeWuwaWaveplatesLive };

const EMPTY_RUNNER_LOGS: RunnerLogEvent[] = [];

function gridColLeft(col: number): string {
  return col === 0
    ? "0px"
    : `calc(${col} * (100% + ${GRID_GAP}px) / ${GRID_COLS})`;
}

function gridSpanWidth(span: number): string {
  return `calc(${span} * (100% + ${GRID_GAP}px) / ${GRID_COLS} - ${GRID_GAP}px)`;
}

interface SortableOverviewWidgetProps {
  widget: GridWidgetItem;
  index: number;
  displayW: number;
  displayH: number;
  editMode: boolean;
  isResizing: boolean;
  animateEntrance: boolean;
  enableAnimations: boolean;
  onUpdateConfig: (id: OverviewWidgetId, nextCfg: Record<string, unknown>) => void;
  onRemove: (id: OverviewWidgetId) => void;
  onStartResize: (
    widget: GridWidgetItem,
    e: ReactPointerEvent<HTMLDivElement>
  ) => void;
  children: ReactNode;
}

const SortableOverviewWidget = memo(function SortableOverviewWidget({
  widget,
  index,
  displayW,
  displayH,
  editMode,
  isResizing,
  animateEntrance,
  enableAnimations,
  onUpdateConfig,
  onRemove,
  onStartResize,
  children,
}: SortableOverviewWidgetProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: widget.id,
    disabled: !editMode || isResizing,
  });

  const sortableTransform = CSS.Transform.toString(transform);
  const layoutTransition = !editMode
    ? undefined
    : !enableAnimations
    ? "none"
    : isDragging
    ? undefined
    : [
        transition || "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
        "left 220ms var(--ease-drawer)",
        "top 220ms var(--ease-drawer)",
        "width 180ms var(--ease-drawer)",
        "height 180ms var(--ease-drawer)",
      ].join(", ");

  const topPx = widget.y * (GRID_ROW_HEIGHT + GRID_GAP);
  const heightPx = displayH * GRID_ROW_HEIGHT + (displayH - 1) * GRID_GAP;

  return (
    <div
      ref={setNodeRef}
      data-widget-id={widget.id}
      {...(editMode ? attributes : {})}
      {...(editMode ? listeners : {})}
      style={{
        left: gridColLeft(widget.x),
        top: `${topPx}px`,
        width: gridSpanWidth(displayW),
        height: `${heightPx}px`,
        transform: editMode ? sortableTransform : undefined,
        transition: layoutTransition,
        willChange: isDragging || (editMode && transform) ? "transform" : undefined,
        contain: isDragging ? undefined : "layout style",
      }}
      className={cn(
        "absolute rounded-xl outline-none",
        isDragging
          ? "z-10 opacity-35 border-2 border-dashed border-[var(--tone-info)]/55 bg-[var(--tone-info)]/8"
          : isResizing
          ? "z-30 ring-2 ring-[var(--tone-info)]/75 shadow-2xl"
          : editMode
          ? "z-20 cursor-grab active:cursor-grabbing hover:ring-1 hover:ring-[var(--border-strong)] focus-visible:ring-2 focus-visible:ring-[var(--tone-info)]/80"
          : "z-10"
      )}
    >
      {/* Top-left tactile drag handle affordance in Edit Mode */}
      {editMode && !isDragging && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-2 top-2 z-30 inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/90 px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-subtle)] shadow-sm backdrop-blur-sm"
        >
          <GripVertical className="h-3 w-3 text-[var(--text-muted)]" />
        </div>
      )}

      {/* Top-right Edit Mode controls: per-widget options popover + remove button */}
      {editMode && !isDragging && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute -right-2 -top-2 z-30 flex items-center gap-1"
        >
          {widgetHasConfig(widget.id) && (
            <Suspense fallback={null}>
              <WidgetConfigPopover
                widgetId={widget.id}
                config={widget.config}
                onChange={(nextCfg) => onUpdateConfig(widget.id, nextCfg)}
                triggerClassName="h-6 w-6 rounded-full border border-[var(--border-strong)] bg-[var(--bg-sidebar)] text-[var(--text-muted)] shadow-md hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              />
            </Suspense>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemove(widget.id);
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
      {editMode && !isDragging && (
        <span className="pointer-events-none absolute bottom-2 left-2 z-30 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/90 px-1.5 py-0.5 tabular-nums-ui text-[10px] font-medium text-[var(--text-subtle)] backdrop-blur-sm">
          {displayW}×{displayH}
        </span>
      )}

      {/* Android/Windows-style bottom-right corner drag-to-resize grip */}
      {editMode && !isDragging && (
        <div
          data-resize-handle="true"
          title="Drag corner to resize widget"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            e.preventDefault();
            onStartResize(widget, e);
          }}
          className="group/rs absolute bottom-0 right-0 z-30 flex h-7 w-7 cursor-nwse-resize items-end justify-end rounded-br-xl p-1.5"
        >
          <span className="h-3 w-3 rounded-br-[5px] border-b-2 border-r-2 border-[var(--text-subtle)] transition-colors group-hover/rs:border-[var(--tone-info)]" />
        </div>
      )}

      <div
        style={
          animateEntrance
            ? ({
                "--stagger": `${Math.min(index, 7) * 40}ms`,
              } as React.CSSProperties)
            : undefined
        }
        className={cn(
          "h-full w-full overflow-hidden rounded-xl",
          animateEntrance ? "animate-widget-arrive" : "",
          editMode ? "pointer-events-none select-none" : ""
        )}
      >
        {children}
      </div>
    </div>
  );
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
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: gentleEase }}
      className="surface-dot-grid mt-5 overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 shadow-[inset_0_1px_0_var(--surface-highlight)]"
    >
      <div className="relative z-10 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <PixelLoader
            variant="configuring"
            color={
              activeRunGame && activeRunGame in GAMES
                ? GAMES[activeRunGame as GameId].accent
                : "var(--tone-info)"
            }
            size={16}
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
        <span className="tabular-nums-ui text-[11.5px] text-[var(--text-subtle)]">
          {effectiveLogs.length} lines
        </span>
      </div>
    </motion.div>
  );
});

export const ScreenshotThumb = memo(function ScreenshotThumb({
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
  const cacheEpoch = useSyncExternalStore(
    subscribeScreenshotCacheEpoch,
    getScreenshotCacheEpoch,
    getScreenshotCacheEpoch
  );
  const imgRef = useRef<HTMLImageElement | null>(null);
  const fallbackAttemptedKeyRef = useRef<string>("");
  const reqIdRef = useRef<number>(0);

  const sourceKey = path ? `${path}\0${cacheEpoch}` : "";
  const primaryUrl = useMemo(
    () => (path ? getScreenshotThumbUrl(path, cacheEpoch) : null),
    [path, cacheEpoch]
  );

  const [fallbackState, setFallbackState] = useState<{
    key: string;
    src: string;
  } | null>(null);
  const [loadedKey, setLoadedKey] = useState<string>("");
  const [failedKey, setFailedKey] = useState<string>("");

  const fallbackSrc =
    fallbackState?.key === sourceKey ? fallbackState.src : null;
  const activeSrc = fallbackSrc ?? primaryUrl;
  const loaded = loadedKey === sourceKey && Boolean(activeSrc);
  const failed = failedKey === sourceKey;

  useEffect(() => {
    const img = imgRef.current;
    if (sourceKey && img && img.complete && img.naturalWidth > 0) {
      setLoadedKey(sourceKey);
    }
  }, [sourceKey, activeSrc]);

  const handleImageError = useCallback(() => {
    if (!path || !sourceKey) {
      setFailedKey(sourceKey);
      return;
    }
    if (fallbackAttemptedKeyRef.current !== sourceKey) {
      fallbackAttemptedKeyRef.current = sourceKey;
      const reqId = ++reqIdRef.current;
      const targetKey = sourceKey;
      readScreenshotBase64(path)
        .then((dataUrl) => {
          if (reqId !== reqIdRef.current) return;
          if (dataUrl) {
            setFallbackState({ key: targetKey, src: dataUrl });
          } else {
            setFailedKey(targetKey);
          }
        })
        .catch(() => {
          if (reqId === reqIdRef.current) {
            setFailedKey(targetKey);
          }
        });
      return;
    }
    setFailedKey(sourceKey);
  }, [path, sourceKey]);

  if (!path || !activeSrc || failed) {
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
      onClick={() => onOpen(activeSrc, label, path)}
      className={cn(
        "btn-press group relative overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] transition-colors duration-150 hover:border-[var(--border-strong)]",
        className
      )}
    >
      {!loaded && (
        <div
          aria-hidden="true"
          className="skeleton-box pointer-events-none absolute inset-0"
        />
      )}
      <img
        ref={imgRef}
        src={activeSrc}
        alt={label}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoadedKey(sourceKey)}
        onError={handleImageError}
        className={cn(
          "h-full w-full object-cover transition-opacity duration-200",
          loaded ? "opacity-95 group-hover:opacity-100" : "opacity-0"
        )}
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
          <span className="truncate text-[11px] font-medium text-[var(--text-primary)]">
            {label}
          </span>
        </span>
        {relativeTime && (
          <span className="tabular-nums-ui shrink-0 text-[10px] text-[var(--text-primary)]/75">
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
  const { install: silverPalaceInstall } = useSilverPalace(false);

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
          } else if (gid === "SilverPalace") {
            const palace = silverPalaceReadiness(probe, silverPalaceInstall);
            map[wid] = {
              ready: true, // Public news works without a local install.
              label: palace.client || palace.launcher ? palace.label : "News & events",
            };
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
      silverPalaceInstall,
    ]
  );

  const { enableAnimations, showBrailleArt, showDitherTextures } = useVisualPrefs();
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const fallbackRuntimeSyncRef = useRef<number>(Date.now());
  useEffect(() => {
    fallbackRuntimeSyncRef.current = Date.now();
  }, [gameRuntime]);
  const effectiveRuntimeSyncedAtMs =
    runtimeSyncedAtMs ?? fallbackRuntimeSyncRef.current;

  const [activeDrag, setActiveDrag] = useState<{
    id: OverviewWidgetId;
    containerWidth: number;
  } | null>(null);
  const activeDragId = activeDrag?.id ?? null;
  const [resizeInteraction, setResizeInteraction] = useState<{
    id: OverviewWidgetId;
    x: number;
    y: number;
    targetW: number;
    targetH: number;
  } | null>(null);
  const resizeInteractionRef = useRef<{
    id: OverviewWidgetId;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    targetW: number;
    targetH: number;
    active: boolean;
  } | null>(null);
  const dndSensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );
  const widgetIds = useMemo(() => safeWidgets.map((w) => w.id), [safeWidgets]);
  const activeDragWidget = useMemo(
    () =>
      activeDragId
        ? safeWidgets.find((w) => w.id === activeDragId) ?? null
        : null,
    [activeDragId, safeWidgets]
  );
  const [routineMenuOpen, setRoutineMenuOpen] = useState(false);
  const routineMenuRef = useRef<HTMLDivElement | null>(null);
  const isRunning = activeRunGame !== null;
  const defaultRoutine =
    routines.find((r) => r.isDefault) ?? routines[0] ?? null;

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

  const scheduleTargetSuffix =
    schedule?.target_kind === "routine" ? " (routine)" : "";
  const scheduleSummary = !schedule
    ? "Loading schedule..."
    : schedule.mode === "daily"
    ? `Scheduled daily at ${schedule.time}${scheduleTargetSuffix}`
    : schedule.mode === "logon"
    ? `Scheduled at sign-in${scheduleTargetSuffix}`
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

  const widgetsRef = useRef(safeWidgets);
  widgetsRef.current = safeWidgets;
  const onChangeWidgetsRef = useRef(onChangeWidgets);
  onChangeWidgetsRef.current = onChangeWidgets;

  const handleUpdateWidgetConfig = useCallback(
    (id: OverviewWidgetId, nextCfg: Record<string, unknown>) => {
      onChangeWidgetsRef.current(
        widgetsRef.current.map((w) =>
          w.id === id ? { ...w, config: nextCfg } : w
        )
      );
    },
    []
  );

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

  const handleRemoveWidget = useCallback((id: OverviewWidgetId) => {
    onChangeWidgetsRef.current(
      widgetsRef.current.filter((w) => w.id !== id)
    );
  }, []);

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const containerWidth = Math.max(
      320,
      gridContainerRef.current?.clientWidth ?? 920
    );
    setActiveDrag({
      id: String(event.active.id) as OverviewWidgetId,
      containerWidth,
    });
  }, []);

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event;
    setActiveDrag(null);
    if (!over || active.id === over.id) return;
    const currentWidgets = widgetsRef.current;
    const oldIndex = currentWidgets.findIndex((w) => w.id === active.id);
    const newIndex = currentWidgets.findIndex((w) => w.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;

    const activeWidget = currentWidgets[oldIndex];
    const overWidget = currentWidgets[newIndex];
    if (activeWidget.w === overWidget.w && activeWidget.h === overWidget.h) {
      onChangeWidgetsRef.current(
        reorderGridWidgets(
          currentWidgets,
          activeWidget.id,
          overWidget.id,
          getWidgetLimits
        )
      );
    } else {
      const reordered = arrayMove(currentWidgets, oldIndex, newIndex);
      onChangeWidgetsRef.current(reflowGridWidgets(reordered, getWidgetLimits));
    }
  }, []);

  const handleDragCancel = useCallback(() => {
    setActiveDrag(null);
  }, []);

  const handleStartResize = useCallback(
    (w: GridWidgetItem, e: ReactPointerEvent<HTMLDivElement>) => {
      resizeInteractionRef.current = {
        id: w.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: w.x,
        origY: w.y,
        origW: w.w,
        origH: w.h,
        targetW: w.w,
        targetH: w.h,
        active: false,
      };
    },
    []
  );

  // Bottom-right corner drag-to-resize (snaps cleanly to 6-column grid cells)
  useEffect(() => {
    if (!editMode) {
      resizeInteractionRef.current = null;
      setResizeInteraction(null);
      setActiveDrag(null);
      return;
    }

    const onPointerMove = (e: PointerEvent) => {
      const st = resizeInteractionRef.current;
      if (!st) return;
      const dx = e.clientX - st.startClientX;
      const dy = e.clientY - st.startClientY;
      let justActivated = false;
      if (!st.active) {
        if (Math.hypot(dx, dy) < 5) return;
        st.active = true;
        justActivated = true;
      }

      const measuredWidth = Math.max(
        320,
        gridContainerRef.current?.clientWidth ?? 920
      );
      const colWidth =
        (measuredWidth - GRID_GAP * (GRID_COLS - 1)) / GRID_COLS;
      const stepX = colWidth + GRID_GAP;
      const stepY = GRID_ROW_HEIGHT + GRID_GAP;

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
        setResizeInteraction({
          id: st.id,
          x: st.origX,
          y: st.origY,
          targetW: nextW,
          targetH: nextH,
        });
      }
    };

    const onPointerUp = () => {
      const st = resizeInteractionRef.current;
      if (st?.active) {
        const next = resizeGridWidget(
          widgetsRef.current,
          st.id,
          st.targetW,
          st.targetH,
          getWidgetLimits
        );
        onChangeWidgetsRef.current(next);
      }
      resizeInteractionRef.current = null;
      setResizeInteraction(null);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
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
      const palace = game.id === "SilverPalace"
        ? silverPalaceReadiness(probe, silverPalaceInstall)
        : null;
      const last = latestResultFor(game.id);
      const isThisRunning =
        activeRunGame === game.id || (!game.launcherOnly && activeRunGame === "All");
      const runtime = gameRuntime?.[game.id] ?? null;
      const isGameOpen = Boolean(runtime?.running);
      const isLaunchingThis = launchingGame === game.id;
      const isStoppingThis = stoppingGame === game.id;
      const ok = last?.status === "success";
      const failed = last && last.status !== "success";
      const quickAction = config?.quickAction === "launch" ? "launch" : "run";
      const isExpanded = rows >= 2;

      // Connected stamina & secondary telemetry tailored per game
      let staminaInfo: {
        shortLabel: string;
        cur: number;
        max: number;
        recoverySec: number;
      } | null = null;
      let expandedCue: string | null = null;

      if (game.id === "GenshinImpact" && hoyolabNotes?.connected && hoyolabNotes.genshin) {
        const g = hoyolabNotes.genshin;
        staminaInfo = {
          shortLabel: "Original Resin",
          cur: g.current_resin,
          max: g.max_resin,
          recoverySec: g.resin_recovery_time,
        };
        expandedCue = `${g.current_expedition_num}/${g.max_expedition_num} expeditions${
          g.transformer_ready ? " · Transformer ready" : ""
        }`;
      } else if (game.id === "StarRail" && hoyolabNotes?.connected && hoyolabNotes.star_rail) {
        const h = hoyolabNotes.star_rail;
        staminaInfo = {
          shortLabel: "Trailblaze Power",
          cur: h.current_stamina,
          max: h.max_stamina,
          recoverySec: h.stamina_recover_time,
        };
        expandedCue = `${h.accepted_epedition_num}/${h.total_expedition_num} assignments`;
      } else if (game.id === "ZenlessZoneZero" && hoyolabNotes?.connected && hoyolabNotes.zzz) {
        const z = hoyolabNotes.zzz;
        staminaInfo = {
          shortLabel: "Battery Charge",
          cur: z.energy_current,
          max: z.energy_max,
          recoverySec: z.energy_restore_sec,
        };
        expandedCue = `${z.bounty_num}/${z.bounty_total} bounties`;
      } else if (game.id === "Endfield" && endfieldNotes?.connected && endfieldNotes.note) {
        const e = endfieldNotes.note;
        staminaInfo = {
          shortLabel: "Sanity",
          cur: e.current_sanity,
          max: e.max_sanity,
          recoverySec: e.sanity_recovery_sec,
        };
        expandedCue = `BP Lv.${e.bp_level}`;
      } else if (game.id === "Arknights" && arknightsNotes?.connected && arknightsNotes.note) {
        const a = arknightsNotes.note;
        staminaInfo = {
          shortLabel: "Sanity",
          cur: a.current_ap,
          max: a.max_ap,
          recoverySec: a.ap_recovery_sec,
        };
        expandedCue = `${a.recruit_finished} recruit ready`;
      } else if (game.id === "Nikke" && nikkeNotes?.connected && nikkeNotes.note) {
        const n = nikkeNotes.note;
        expandedCue = [
          n.normal_campaign ? `Campaign ${n.normal_campaign}` : null,
          n.commander_level > 0 ? `Cmdr Lv.${n.commander_level}` : null,
        ]
          .filter(Boolean)
          .join(" · ") || null;
      } else if (game.id === "Morimens" && morimensProfile?.connected && morimensProfile.profile) {
        expandedCue = `UID ${morimensProfile.profile.uid}`;
      } else if (game.id === "WutheringWaves" && wuwaProfile?.connected) {
        const live = computeWuwaWaveplatesLive(wuwaProfile);
        staminaInfo = {
          shortLabel: "Waveplates",
          cur: live.cur,
          max: live.max,
          recoverySec: live.recoverySec,
        };
        expandedCue = wuwaProfile.level > 0 ? `Union Lv.${wuwaProfile.level}` : null;
      } else if (game.id === "FateGrandOrder" && fgoProfile?.connected && fgoProfile.profile) {
        const fp = fgoProfile.profile;
        expandedCue = fp.daily_gate?.training_class
          ? `${fp.daily_gate.training_class} training`
          : null;
      } else if (palace) {
        expandedCue = palace.launcher
          ? "Official launcher · News & events"
          : palace.client ? "Client installed · Launcher missing" : "Official news & event countdowns";
      }

      const staminaPct =
        staminaInfo && staminaInfo.max > 0
          ? Math.min(100, Math.round((staminaInfo.cur / staminaInfo.max) * 100))
          : null;
      const staminaNearCap = staminaPct !== null && staminaPct >= 85;
      const displayTitle = game.id === "Nikke" ? "NIKKE" : game.name;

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
            disabled={isLaunchingThis || palace?.launcher === false}
            onClick={(e) => {
              e.stopPropagation();
              onLaunchGame(game.id);
            }}
            title={palace && !palace.launcher ? SILVER_PALACE_PATH_HINT : `Launch ${game.name}`}
            aria-label={`Launch ${game.name}`}
            className={cn(
              "btn-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-[opacity,background-color,color] duration-150 disabled:opacity-45",
              isSecondary
                ? "bg-[var(--bg-sidebar)]/80 text-[var(--text-muted)] opacity-75 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] group-hover:opacity-100 focus-visible:opacity-100"
                : "bg-[var(--bg-elevated)]/95 text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)]"
            )}
          >
            {isLaunchingThis ? (
              <PixelLoader variant="thinking" color={game.accent} size={13} />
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
            "btn-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-[opacity,background-color,color] duration-150 disabled:opacity-35",
            isSecondary
              ? "bg-[var(--bg-sidebar)]/80 text-[var(--text-muted)] opacity-75 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] group-hover:opacity-100 focus-visible:opacity-100"
              : "bg-[var(--bg-elevated)]/95 text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)]"
          )}
        >
          {isThisRunning ? (
            <PixelLoader variant="configuring" color={game.accent} size={13} />
          ) : (
            <Play className="h-3 w-3 translate-x-[0.5px] fill-current" />
          )}
        </button>
      );

      // Zone 2 — Focal hero metric (keeps max-width clear of right Braille art)
      const renderHeroMetric = () => {
        if (staminaInfo) {
          return (
            <div>
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <GameEnergyIcon
                  gameId={game.id}
                  className="h-3 w-3 shrink-0"
                  style={{ color: game.accent }}
                />
                <span className="truncate">{staminaInfo.shortLabel}</span>
                <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                  ·
                </span>
                {staminaInfo.recoverySec <= 0 ? (
                  <span className="shrink-0 font-medium text-[var(--tone-warning)]">
                    Full
                  </span>
                ) : (
                  <RollingCounter
                    value={formatEtaShort(staminaInfo.recoverySec)}
                    className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-subtle)]"
                  />
                )}
              </div>
              <div className="mt-1 text-[21px] leading-none font-semibold tracking-[-0.03em] tabular-nums-ui">
                <RollingFraction
                  current={staminaInfo.cur}
                  max={staminaInfo.max}
                  currentClassName={
                    staminaNearCap
                      ? "text-[var(--tone-warning)]"
                      : "text-[var(--text-primary)]"
                  }
                  maxClassName="text-[12.5px] font-normal text-[var(--text-subtle)]"
                />
              </div>
              <div className="mt-2 h-[2.5px] w-full max-w-[144px] overflow-hidden rounded-full bg-[var(--text-primary)]/[0.08]">
                <div
                  className="h-full rounded-full transition-[width] duration-300 ease-out"
                  style={{
                    width: `${staminaPct ?? 0}%`,
                    backgroundColor: staminaNearCap
                      ? "var(--tone-warning)"
                      : game.accent,
                  }}
                />
              </div>
            </div>
          );
        }

        if (game.id === "Nikke" && nikkeNotes?.connected && nikkeNotes.note) {
          const n = nikkeNotes.note;
          return (
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">Outpost</div>
              <div className="mt-1 flex items-baseline gap-1 text-[21px] leading-none font-semibold tracking-[-0.03em] tabular-nums-ui text-[var(--text-primary)]">
                <span className="text-[12.5px] font-medium text-[var(--text-muted)]">
                  Lv.
                </span>
                <RollingValue value={n.outpost_level} />
              </div>
              <div className="mt-1.5 text-[11px] tabular-nums-ui text-[var(--text-muted)]">
                Sync{" "}
                <RollingValue
                  value={n.synchro_level}
                  className="font-medium text-[var(--text-secondary)]"
                />
              </div>
            </div>
          );
        }

        if (
          game.id === "Morimens" &&
          morimensProfile?.connected &&
          morimensProfile.profile
        ) {
          const mp = morimensProfile.profile;
          return (
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">Collected</div>
              <div className="mt-1 text-[21px] leading-none font-semibold tracking-[-0.03em] tabular-nums-ui text-[var(--text-primary)]">
                <RollingValue value={mp.collection_count} />
              </div>
              <div className="mt-1.5 truncate text-[11px] tabular-nums-ui text-[var(--text-muted)]">
                {mp.name} · Lv. {mp.level}
              </div>
            </div>
          );
        }

        if (
          game.id === "FateGrandOrder" &&
          fgoProfile?.connected &&
          fgoProfile.profile
        ) {
          const fp = fgoProfile.profile;
          const activeCount =
            fp.active_events.length + fp.active_campaigns.length;
          const hasAp =
            fp.ap && fp.ap.max_ap > 0 && fp.ap.updated_at > 0;
          return (
            <div>
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <span className="truncate">
                  {fp.account.master_name || "Master"}
                </span>
                <span className="shrink-0 text-[10.5px] font-medium tracking-[0.02em] text-[var(--text-subtle)]">
                  {fp.account.region}
                </span>
              </div>
              <div className="mt-1 flex items-baseline gap-1 text-[21px] leading-none font-semibold tracking-[-0.03em] tabular-nums-ui text-[var(--text-primary)]">
                <span className="text-[12.5px] font-medium text-[var(--text-muted)]">
                  Lv.
                </span>
                <RollingValue value={fp.account.master_level} />
              </div>
              {hasAp ? (
                <div className="mt-1.5 flex items-center gap-1 text-[11px] tabular-nums-ui text-[var(--text-muted)]">
                  <span>AP</span>
                  <RollingFraction
                    current={fp.ap.current_ap}
                    max={fp.ap.max_ap}
                    currentClassName="font-medium text-[var(--text-secondary)]"
                  />
                </div>
              ) : activeCount > 0 ? (
                <div className="mt-1.5 text-[11px] tabular-nums-ui text-[var(--text-muted)]">
                  <RollingValue
                    value={activeCount}
                    className="font-medium text-[var(--text-secondary)]"
                  />{" "}
                  active {activeCount === 1 ? "event" : "events"}
                </div>
              ) : null}
            </div>
          );
        }

        // Disconnected / unlinked calm fallback (never dead Idle / No runs yet)
        if (ok) {
          return (
            <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--tone-success)]">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>Completed</span>
              {last?.duration_sec ? (
                <span className="tabular-nums-ui font-normal text-[11.5px] text-[var(--text-muted)]">
                  · {formatDuration(last.duration_sec)}
                </span>
              ) : null}
            </div>
          );
        }

        if (runtime && runtime.total_seconds > 0) {
          return (
            <div className="flex items-baseline gap-1.5">
              <span className="text-[19px] leading-none font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
                <RollingPlaytime seconds={runtime.total_seconds} />
              </span>
              <span className="text-[11.5px] text-[var(--text-subtle)]">
                played
              </span>
            </div>
          );
        }

        if (palace) {
          return (
            <div className="text-[12px] text-[var(--text-secondary)]">
              {palace.launcher
                ? "Official launcher ready"
                : palace.client ? "Client detected" : "News & event countdowns"}
            </div>
          );
        }

        return (
          <div className="text-[12px] text-[var(--text-subtle)]">
            {!game.launcherOnly && probe?.bot_detected
              ? "Ready to run"
              : "Connect profile for live stats"}
          </div>
        );
      };

      // Zone 3 — Tailored single-line bottom telemetry
      const renderBottomTelemetry = () => {
        if (game.id === "GenshinImpact" && hoyolabNotes?.connected && hoyolabNotes.genshin) {
          const g = hoyolabNotes.genshin;
          if (g.transformer_ready) {
            return (
              <span className="text-[var(--tone-warning)]">
                Transformer ready
              </span>
            );
          }
          const done =
            g.total_task_num > 0 && g.finished_task_num >= g.total_task_num;
          return (
            <span className={done ? "text-[var(--tone-success)]/90" : undefined}>
              {g.finished_task_num}/{g.total_task_num} tasks
            </span>
          );
        }

        if (game.id === "StarRail" && hoyolabNotes?.connected && hoyolabNotes.star_rail) {
          const h = hoyolabNotes.star_rail;
          const done =
            h.max_train_score > 0 && h.current_train_score >= h.max_train_score;
          return (
            <>
              <span className={done ? "text-[var(--tone-success)]/90" : undefined}>
                {h.current_train_score}/{h.max_train_score} training
              </span>
              {h.current_reserve_stamina > 0 && (
                <span className="text-[var(--text-subtle)]">
                  {" "}
                  · +{h.current_reserve_stamina} reserve
                </span>
              )}
            </>
          );
        }

        if (game.id === "ZenlessZoneZero" && hoyolabNotes?.connected && hoyolabNotes.zzz) {
          const z = hoyolabNotes.zzz;
          const done =
            z.vitality_max > 0 && z.vitality_current >= z.vitality_max;
          return (
            <span className={done ? "text-[var(--tone-success)]/90" : undefined}>
              {z.vitality_current}/{z.vitality_max} daily
            </span>
          );
        }

        if (game.id === "Endfield" && endfieldNotes?.connected && endfieldNotes.note) {
          const e = endfieldNotes.note;
          const done =
            e.max_daily_activation > 0 &&
            e.daily_activation >= e.max_daily_activation;
          return (
            <span className={done ? "text-[var(--tone-success)]/90" : undefined}>
              {e.daily_activation}/{e.max_daily_activation} daily
            </span>
          );
        }

        if (game.id === "Arknights" && arknightsNotes?.connected && arknightsNotes.note) {
          const a = arknightsNotes.note;
          return (
            <span>
              Lv. {a.level} · Drones {a.base_drones}/{a.base_drones_max}
            </span>
          );
        }

        if (game.id === "Nikke" && nikkeNotes?.connected && nikkeNotes.note) {
          const n = nikkeNotes.note;
          if (last?.duration_sec) {
            return <span>Last run · {formatDuration(last.duration_sec)}</span>;
          }
          if (n.nikke_count > 0) {
            return (
              <span>
                {n.nikke_count} Nikkes
                {n.normal_campaign ? ` · ${n.normal_campaign}` : ""}
              </span>
            );
          }
          if (runtime && runtime.today_seconds > 0) {
            return (
              <span>
                <RollingPlaytime seconds={runtime.today_seconds} /> today
              </span>
            );
          }
          return <span>Blablalink synced</span>;
        }

        if (game.id === "WutheringWaves" && wuwaProfile?.connected) {
          const maxAct =
            wuwaProfile.max_activity_points > 0
              ? wuwaProfile.max_activity_points
              : 100;
          const done = wuwaProfile.activity_points >= maxAct;
          return (
            <>
              <span className={done ? "text-[var(--tone-success)]/90" : undefined}>
                {wuwaProfile.activity_points}/{maxAct} activity
              </span>
              {wuwaProfile.stored_waveplates > 0 && (
                <span className="text-[var(--text-subtle)]">
                  {" "}
                  · +{wuwaProfile.stored_waveplates} stored
                </span>
              )}
            </>
          );
        }

        if (
          game.id === "Morimens" &&
          morimensProfile?.connected &&
          morimensProfile.profile
        ) {
          if (runtime && runtime.today_seconds > 0) {
            return (
              <span>
                <RollingPlaytime seconds={runtime.today_seconds} /> today
              </span>
            );
          }
          if (runtime && runtime.total_seconds > 0) {
            return (
              <span>
                <RollingPlaytime seconds={runtime.total_seconds} /> played
              </span>
            );
          }
          return <span>Eremora synced</span>;
        }

        if (
          game.id === "FateGrandOrder" &&
          fgoProfile?.connected &&
          fgoProfile.profile
        ) {
          const fp = fgoProfile.profile;
          const activeCount =
            fp.active_events.length + fp.active_campaigns.length;
          const parts = [
            activeCount > 0 ? `${activeCount} live` : null,
            fp.decks.length > 0
              ? `${fp.decks.length} ${fp.decks.length === 1 ? "deck" : "decks"}`
              : null,
          ].filter(Boolean);
          return <span>{parts.length > 0 ? parts.join(" · ") : "Rayshift synced"}</span>;
        }

        if (runtime && runtime.today_seconds > 0) {
          return (
            <span>
              <RollingPlaytime seconds={runtime.today_seconds} /> today
            </span>
          );
        }

        if (last?.duration_sec) {
          return <span>Last run · {formatDuration(last.duration_sec)}</span>;
        }

        if (palace) {
          return (
            <span className="text-[var(--text-subtle)]">{palace.footer}</span>
          );
        }

        return (
          <span className="text-[var(--text-subtle)]">
            {probe?.bot_detected ? "Bot ready" : "Open game hub"}
          </span>
        );
      };

      return (
        <div
          onClick={() => onSelectGame(game.id)}
          className={cn(
            "surface-card card-interactive group relative h-full overflow-hidden rounded-xl p-4 cursor-pointer",
            isThisRunning ? "ring-1 ring-[var(--border-strong)]" : ""
          )}
        >
          {/* Right-aligned Braille/ASCII art accent (or lightweight architectural fallback when Braille art is disabled) */}
          {showBrailleArt ? (
            <>
              <div
                className={cn(
                  "pointer-events-none absolute inset-y-0 right-0 w-[72%] transition-opacity duration-200",
                  isThisRunning ? "opacity-80" : "opacity-65 group-hover:opacity-80"
                )}
                style={{
                  maskImage:
                    "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.22) 30%, rgba(0,0,0,0.72) 58%, black 88%)",
                  WebkitMaskImage:
                    "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.22) 30%, rgba(0,0,0,0.72) 58%, black 88%)",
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
              {/* Protective top-left & bottom scrim so setup status and footer telemetry stay razor-legible over bright artwork */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    "linear-gradient(to bottom, transparent 48%, color-mix(in srgb, var(--bg-surface) 78%, transparent) 78%, color-mix(in srgb, var(--bg-surface) 95%, transparent) 100%), radial-gradient(ellipse 74% 58% at 0% 0%, color-mix(in srgb, var(--bg-surface) 92%, transparent) 0%, color-mix(in srgb, var(--bg-surface) 60%, transparent) 54%, transparent 100%)",
                }}
              />
            </>
          ) : (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden select-none"
            >
              <div
                className="absolute inset-0"
                style={{
                  background: `radial-gradient(ellipse 68% 88% at 92% 18%, ${game.accent}18, transparent 68%)`,
                }}
              />
              <span className="font-display absolute -bottom-2 right-2.5 text-[42px] font-semibold leading-none tracking-[-0.04em] text-[var(--text-primary)] opacity-[0.04]">
                {game.shortName}
              </span>
            </div>
          )}

          <div className="relative z-10 flex h-full flex-col min-h-[146px]">
            {/* Zone 1 — Clean Identity Header */}
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "h-1.5 w-1.5 shrink-0 rounded-full",
                      isGameOpen && enableAnimations ? "animate-pulse" : ""
                    )}
                    style={{
                      backgroundColor: isGameOpen
                        ? "var(--tone-success)"
                        : game.accent,
                    }}
                  />
                  <span
                    title={game.name}
                    className="truncate text-[13.5px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]"
                  >
                    {displayTitle}
                  </span>
                  {game.statusBadge && (
                    <span
                      title={
                        game.statusBadge.detail
                          ? `${game.statusBadge.label} · ${game.statusBadge.detail}`
                          : game.statusBadge.label
                      }
                      className="shrink-0 text-[11px] italic font-normal leading-none text-[var(--text-subtle)]"
                    >
                      {game.statusBadge.label}
                    </span>
                  )}
                </div>

                <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] min-w-0">
                  {isThisRunning ? (
                    <>
                      <PixelLoader
                        variant="configuring"
                        color={game.accent}
                        size={11}
                      />
                      <span
                        className="truncate font-medium"
                        style={{ color: game.accent }}
                      >
                        Running dailies
                      </span>
                    </>
                  ) : isGameOpen ? (
                    <span className="tabular-nums-ui inline-flex min-w-0 items-center gap-1.5 font-medium text-[var(--tone-success)]">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--tone-success)]" />
                      <span className="shrink-0">Playing</span>
                      <LiveSessionClock
                        entry={runtime}
                        runtimeSyncedAtMs={effectiveRuntimeSyncedAtMs}
                      />
                    </span>
                  ) : failed ? (
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-[var(--tone-error)]">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--tone-error)]" />
                      <span className="truncate">Needs attention</span>
                    </span>
                  ) : (
                    <>
                      <span className="truncate text-[var(--text-muted)]">
                        {game.launcherOnly ? "Direct launcher" : game.botName}
                      </span>
                      {!game.launcherOnly && probe && !probe.bot_detected && (
                        <span className="shrink-0 text-[var(--text-subtle)]">
                          · Setup needed
                        </span>
                      )}
                    </>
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

            {/* Zone 2 — Focal Hero Metric (middle-left, clear of right Braille art) */}
            <div className="my-auto max-w-[66%] py-2.5">{renderHeroMetric()}</div>

            {/* Expanded 2-row non-duplicate extra details */}
            {isExpanded &&
              (expandedCue || (runtime && runtime.total_seconds > 0)) && (
                <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-[var(--border-subtle)]/50 pt-2 text-[11px]">
                  {expandedCue ? (
                    <span className="tabular-nums-ui truncate text-[var(--text-muted)]">
                      {expandedCue}
                    </span>
                  ) : (
                    <span />
                  )}
                  {runtime && runtime.total_seconds > 0 && (
                    <span className="tabular-nums-ui shrink-0 text-[var(--text-subtle)]">
                      {runtime.today_seconds > 0 && (
                        <>
                          <RollingPlaytime seconds={runtime.today_seconds} />{" "}
                          today ·{" "}
                        </>
                      )}
                      <RollingPlaytime seconds={runtime.total_seconds} /> total
                    </span>
                  )}
                </div>
              )}

            {/* Zone 3 — Quiet Bottom Telemetry & Action Rail */}
            <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--border-subtle)]/55 pt-2.5">
              <div className="tabular-nums-ui min-w-0 truncate text-[11px] text-[var(--text-muted)]">
                {renderBottomTelemetry()}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {akRareTag && (
                  <span
                    title={`${akRareTag} recruitment tag spotted in Arknights`}
                    className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[var(--tone-warning)]"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-warning)]" />
                    <span>{akRareTag}</span>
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
                        className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[var(--tone-success)]/85"
                      >
                        <CheckCircle2 className="h-3 w-3" />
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
                      className="btn-press inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-[var(--bg-elevated)]/95 px-2 text-[11px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)] disabled:opacity-45"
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
        <Suspense fallback={<LazySectionFallback variant="card" heightClass="h-44" />}>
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
        </Suspense>
      );
    }

    if (id === "launch_dock") {
      return (
        <Suspense fallback={<LazySectionFallback variant="card" heightClass="h-44" />}>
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
        </Suspense>
      );
    }

    if (id === "playtime_pulse") {
      return (
        <Suspense fallback={<LazySectionFallback variant="card" heightClass="h-44" />}>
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
        </Suspense>
      );
    }

    if (id === "daily_radar") {
      return (
        <Suspense fallback={<LazySectionFallback variant="card" heightClass="h-44" />}>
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
        </Suspense>
      );
    }

    if (id === "currency_ledger") {
      return (
        <Suspense fallback={<LazySectionFallback variant="card" heightClass="h-44" />}>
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
        </Suspense>
      );
    }

    if (id === "arknights_riic") {
      return (
        <Suspense fallback={<LazySectionFallback variant="card" heightClass="h-44" />}>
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
        </Suspense>
      );
    }

    if (id === "automation_ops") {
      return (
        <Suspense fallback={<LazySectionFallback variant="card" heightClass="h-44" />}>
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
        </Suspense>
      );
    }

    if (id === "live_screen") {
      return (
        <Suspense fallback={<LazySectionFallback variant="card" heightClass="h-44" />}>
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
        </Suspense>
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
        <Suspense fallback={<LazySectionFallback variant="card" heightClass="h-44" />}>
          <RedeemCodesWidget
            cols={cols}
            rows={rows}
            config={config}
            connected={accountConnected?.hoyolab === true || Boolean(hoyolabNotes?.connected)}
            onOpenSettings={onOpenSettings}
          />
        </Suspense>
      );
    }

    if (id === "pity_tracker") {
      return (
        <Suspense fallback={<LazySectionFallback variant="card" heightClass="h-44" />}>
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
        </Suspense>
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
            subtitle="Completed daily and routine runs appear here."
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
                        <RollingFraction
                          current={passed}
                          max={total}
                          currentClassName="text-[var(--text-secondary)]"
                        />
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
                      <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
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
    <div className="relative flex-1 overflow-y-auto px-7 py-6">
      {/* Subtle Halcyon ASCII & dither backdrop behind the Overview widget grid (clean hairline wash fallback when visual effects are off) */}
      {showBrailleArt || showDitherTextures ? (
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
          {showDitherTextures && (
            <div
              aria-hidden="true"
              className="chrome-dither pointer-events-none absolute inset-x-0 bottom-0 h-56 w-full opacity-55"
              style={{
                maskImage:
                  "linear-gradient(to top, black 0%, rgba(0, 0, 0, 0.45) 55%, transparent 100%)",
                WebkitMaskImage:
                  "linear-gradient(to top, black 0%, rgba(0, 0, 0, 0.45) 55%, transparent 100%)",
              }}
            />
          )}
          {showBrailleArt && (
            <pre className="font-mono-tech absolute right-6 top-4 m-0 text-[10.5px] leading-[1.45] tracking-[0.14em] text-[var(--text-subtle)]/35 whitespace-pre">
{`  ·   .   ∘   ·   ✦   ·   ∘   .   ·   .   ∘   ·   ·   .   ∘   ·   ✦   ·
    .   ·   ─┼─   ·   .   ·   ∘   ·   .   ·   ·   .   ∘   ·   ─┼─   ·
  ∘   ·   ·  │  ·   ∘   ·   .   ·   ✦   ·   ∘   ·   .   ·   ·  │  ·   ∘
    ·   .   ╱ ╲   .   ·   ∘   ·   .   ·   ·   .   ·   ∘   ·   ╱ ╲   .
  ·   ┄┄┄┄┄╱───╲┄┄┄┄┄   ·   .   ∘   ·   ·   .   ·   ┄┄┄┄┄┄┄┄┄╱───╲┄┄┄┄
    .   ·   · ┴ ·   ·   ∘   ·   .   ·   ∘   ·   .   ·   ·   ·  ┴  ·
  ·   ∘   ·   .   ·   ·   .   ✦   ·   .   ·   ∘   ·   ·   .   ·   ∘   ·`}
            </pre>
          )}
        </div>
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 z-0 h-44 select-none"
          style={{
            background:
              "radial-gradient(ellipse 68% 90% at 84% 0%, rgba(214, 180, 106, 0.05), transparent 70%)",
          }}
        />
      )}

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
              <span className="tabular-nums-ui text-[var(--text-subtle)]">
                Last run {formatRelativeTimestamp(history.latest.timestamp)}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            transition={snappySpring}
            onClick={() => {
              setTargetSlot(null);
              setGalleryOpen(true);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12.5px] text-[var(--text-secondary)] shadow-[inset_0_1px_0_var(--surface-highlight)] transition-[border-color,color,background-color] duration-150 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add widget</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            transition={snappySpring}
            onClick={() => setEditMode((o) => !o)}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[12.5px] transition-[border-color,color,background-color] duration-150",
              editMode
                ? "border-[var(--border-strong)] bg-[var(--bg-hover)] text-[var(--text-primary)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            )}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>{editMode ? "Done editing" : "Edit layout"}</span>
          </motion.button>

          {isRunning ? (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              transition={snappySpring}
              onClick={onStop}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 text-[13px] font-medium text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-hover)]"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Stop run</span>
            </motion.button>
          ) : (
            <div ref={routineMenuRef} className="relative inline-flex">
              <motion.button
                type="button"
                whileTap={{ scale: 0.975 }}
                transition={snappySpring}
                onClick={() =>
                  defaultRoutine
                    ? onRunRoutine(defaultRoutine.id)
                    : onRun("All")
                }
                className="btn-tactile inline-flex h-9 items-center gap-2 rounded-l-lg bg-[var(--btn-primary-bg)] pl-3 pr-3.5 text-[13px] font-medium text-[var(--btn-primary-text)] transition-colors duration-150 hover:bg-[var(--btn-primary-hover)]"
              >
                <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current" />
                <span>
                  {defaultRoutine ? `Run ${defaultRoutine.name}` : "Run all dailies"}
                </span>
              </motion.button>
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

              <AnimatePresence>
                {routineMenuOpen && (
                  <motion.div
                    key="overview-routine-menu"
                    initial={{ opacity: 0, y: -4, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.96 }}
                    transition={{ duration: 0.16, ease: gentleEase }}
                    style={{ transformOrigin: "top right" }}
                    className="surface-card absolute right-0 top-[calc(100%+6px)] z-40 w-[252px] overflow-hidden rounded-xl border-[var(--border-strong)] p-1.5 shadow-[var(--shadow-popover)]"
                  >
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
                        <span className="tabular-nums-ui text-[10.5px] font-medium text-[var(--text-subtle)] shrink-0">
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
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>

      {/* Compact Edit Layout Hint Bar */}
      <AnimatePresence initial={false}>
        {editMode && (
          <motion.div
            key="edit-layout-hint-bar"
            variants={collapseRevealVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            className="overflow-hidden"
          >
            <div className="surface-card surface-dot-grid mt-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border-[var(--border-strong)] px-4 py-2.5">
              <div className="relative z-10 flex items-center gap-2 text-[12px] text-[var(--text-muted)]">
                <GripVertical className="h-3.5 w-3.5 text-[var(--text-subtle)]" />
                <span>
                  Drag any widget to reorder, drag bottom-right corner to resize, or add individual game &amp; utility widgets.
                </span>
              </div>

              <div className="relative z-10 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleApplyPreset("balanced")}
                  title="Reset Overview to the default Balanced Hub layout"
                  className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset layout</span>
                </button>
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
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Live running banner */}
      <AnimatePresence>
        {isRunning && activeRunGame && (
          <OverviewLiveRunBanner
            key="overview-live-run-banner"
            activeRunGame={activeRunGame}
            fallbackLogs={logs}
          />
        )}
      </AnimatePresence>

      {/* iOS/Android-Style Fixed-Slot 6-Column Widget Grid with @dnd-kit Sortable Reordering */}
      {(() => {
        const extraRows = editMode ? 1 : 0;
        const resizeExtra = resizeInteraction
          ? resizeInteraction.y + resizeInteraction.targetH
          : 0;
        const totalRows = Math.max(
          getGridRowCount(safeWidgets, extraRows),
          resizeExtra
        );
        const stepY = GRID_ROW_HEIGHT + GRID_GAP;
        const canvasHeight =
          totalRows * GRID_ROW_HEIGHT + Math.max(0, totalRows - 1) * GRID_GAP;
        const isInteracting = activeDragId !== null || resizeInteraction !== null;
        const dragColW = activeDrag
          ? (activeDrag.containerWidth - GRID_GAP * (GRID_COLS - 1)) / GRID_COLS
          : 0;
        const overlayWidthPx =
          activeDrag && activeDragWidget
            ? activeDragWidget.w * dragColW + (activeDragWidget.w - 1) * GRID_GAP
            : 0;
        const overlayHeightPx = activeDragWidget
          ? activeDragWidget.h * GRID_ROW_HEIGHT +
            (activeDragWidget.h - 1) * GRID_GAP
          : 0;

        return (
          <div className="mt-6 pb-8">
            <DndContext
              sensors={dndSensors}
              collisionDetection={closestCenter}
              onDragStart={handleDragStart}
              onDragEnd={handleDragEnd}
              onDragCancel={handleDragCancel}
            >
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
                      left: gridColLeft(col),
                      top: `${row * stepY}px`,
                      width: gridSpanWidth(1),
                      height: `${GRID_ROW_HEIGHT}px`,
                    };

                    if (occupied || isInteracting) {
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

                {/* Snapped Target Ghost Preview while resizing */}
                {resizeInteraction && (
                  <div
                    aria-hidden="true"
                    style={{
                      left: gridColLeft(resizeInteraction.x),
                      top: `${resizeInteraction.y * stepY}px`,
                      width: gridSpanWidth(resizeInteraction.targetW),
                      height: `${
                        resizeInteraction.targetH * GRID_ROW_HEIGHT +
                        (resizeInteraction.targetH - 1) * GRID_GAP
                      }px`,
                    }}
                    className="pointer-events-none absolute z-10 flex items-end justify-end rounded-xl border-2 border-dashed border-[var(--tone-info)]/70 bg-[var(--tone-info)]/10 p-2.5 transition-[left,top,width,height] duration-[120ms] ease-[var(--ease-out)]"
                  >
                    <span className="tabular-nums-ui rounded-md border border-[var(--tone-info)]/45 bg-[var(--bg-sidebar)]/90 px-2 py-0.5 text-[10.5px] font-medium text-[var(--tone-info)] shadow-sm">
                      {resizeInteraction.targetW}×{resizeInteraction.targetH}
                    </span>
                  </div>
                )}

                {/* Positioned Sortable Widgets */}
                <SortableContext
                  items={widgetIds}
                  strategy={rectSortingStrategy}
                >
                  {safeWidgets.map((w, wIdx) => {
                    const isResizing = resizeInteraction?.id === w.id;
                    const displayW = isResizing
                      ? resizeInteraction.targetW
                      : w.w;
                    const displayH = isResizing
                      ? resizeInteraction.targetH
                      : w.h;

                    return (
                      <SortableOverviewWidget
                        key={w.id}
                        widget={w}
                        index={wIdx}
                        displayW={displayW}
                        displayH={displayH}
                        editMode={editMode}
                        isResizing={isResizing}
                        animateEntrance={animateEntrance}
                        enableAnimations={enableAnimations}
                        onUpdateConfig={handleUpdateWidgetConfig}
                        onRemove={handleRemoveWidget}
                        onStartResize={handleStartResize}
                      >
                        {renderWidgetBody(w, displayW, displayH)}
                      </SortableOverviewWidget>
                    );
                  })}
                </SortableContext>
              </div>

              {/* Elevated Cozy Dark DragOverlay Preview */}
              <DragOverlay
                dropAnimation={
                  enableAnimations
                    ? {
                        duration: 210,
                        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
                      }
                    : null
                }
              >
                {activeDragWidget ? (
                  <div
                    style={{
                      width: `${overlayWidthPx}px`,
                      height: `${overlayHeightPx}px`,
                    }}
                    className={cn(
                      "relative cursor-grabbing rounded-xl ring-1 ring-[var(--tone-info)]/70 shadow-[0_24px_56px_rgba(0,0,0,0.62),0_0_0_1px_rgba(126,151,184,0.22)]",
                      enableAnimations ? "scale-[1.02]" : ""
                    )}
                  >
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute left-2 top-2 z-30 inline-flex items-center gap-1 rounded-md border border-[var(--tone-info)]/40 bg-[var(--bg-sidebar)]/95 px-1.5 py-0.5 text-[10px] font-medium text-[var(--tone-info)] shadow-sm backdrop-blur-sm"
                    >
                      <GripVertical className="h-3 w-3" />
                    </div>
                    <span className="pointer-events-none absolute bottom-2 left-2 z-30 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/90 px-1.5 py-0.5 tabular-nums-ui text-[10px] font-medium text-[var(--text-subtle)] backdrop-blur-sm">
                      {activeDragWidget.w}×{activeDragWidget.h}
                    </span>
                    <div className="pointer-events-none h-full w-full select-none overflow-hidden rounded-xl">
                      {renderWidgetBody(
                        activeDragWidget,
                        activeDragWidget.w,
                        activeDragWidget.h
                      )}
                    </div>
                  </div>
                ) : null}
              </DragOverlay>
            </DndContext>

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
