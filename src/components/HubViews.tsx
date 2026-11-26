import { useEffect, useMemo, useRef, useState } from "react";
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
  AlertTriangle,
  Info,
  Workflow,
  Keyboard,
  Star,
  Bell,
  ArrowDownCircle,
  Monitor,
  Radio,
  Plus,
  GripVertical,
} from "lucide-react";
import {
  GRID_COLS,
  GRID_GAP,
  GRID_ROW_HEIGHT,
  clampWidget,
  dedupeGridWidgets,
  findNextFreeSlot,
  getGridRowCount,
  moveGridWidget,
  resizeGridWidget,
  resolveGridCollisions,
} from "../lib/overviewGrid";
import type { AppPreferences, WindowSizePreset } from "../lib/preferences";
import inteyvatImg from "../assets/inteyvat.png";
import astralExpressImg from "../assets/astral-express.png";
import bangbooImg from "../assets/bangboo.png";
import { BrailleArtCanvas } from "./BrailleArtCanvas";
import { DitherTexture } from "./DitherTexture";
import { GameSettingsTab } from "./GameSettingsTab";
import { HalcyonLogo } from "./HalcyonLogo";
import { SegmentedControl } from "./SegmentedControl";
import { getRoutineColor, getRoutineIconComponent } from "../lib/routineIcons";
import {
  AddWidgetModal,
  BotHealthWidget,
  DEFAULT_OVERVIEW_WIDGETS,
  GAME_WIDGET_TO_ID,
  QuickNotesWidget,
  QuickRoutinesWidget,
  ResetCountdownsWidget,
  StaminaTrackerWidget,
  TodayProgressWidget,
  WIDGET_CATALOG,
  type OverviewWidgetId,
  type OverviewWidgetInstance,
} from "./OverviewWidgets";
import {
  HoyolabCompactStats,
  HoyolabConnectCard,
  HoyolabGameBannerStats,
} from "./HoyolabWidgets";
import { ThinkingOrb } from "./ThinkingOrb";
import {
  readScreenshotBase64,
  setSchedule,
  type AutostartStatus,
  type BotUpdateInfo,
  type EnvironmentScan,
  type GameRunResult,
  type HoyolabNotesResponse,
  type HoyolabStatus,
  type RoutineDocument,
  type RunHistoryResponse,
  type RunRecord,
  type RunnerLogEvent,
  type ScheduleInfo,
} from "../lib/tauri";
import {
  GAMES,
  GAME_LIST,
  cn,
  formatClockTime,
  formatDuration,
  formatRelativeTimestamp,
  type GameId,
} from "../lib/utils";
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

function motifFor(id: GameId): "genshin" | "hsr" | "zzz" {
  if (id === "GenshinImpact") return "genshin";
  if (id === "StarRail") return "hsr";
  return "zzz";
}

function imageFor(id: GameId): string | undefined {
  if (id === "GenshinImpact") return inteyvatImg;
  if (id === "StarRail") return astralExpressImg;
  return bangbooImg;
}

function anchorFor(id: GameId): "bottom-right" | "center" {
  return id === "GenshinImpact" ? "bottom-right" : "center";
}

function ScreenshotThumb({
  path,
  label,
  onOpen,
  className,
}: {
  path: string | null | undefined;
  label: string;
  onOpen: (src: string, label: string, filePath?: string | null) => void;
  className?: string;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(path));

  useEffect(() => {
    let active = true;
    setSrc(null);
    if (!path) {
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
  }, [path]);

  if (loading) {
    return (
      <div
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
        "btn-press card-interactive group relative overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]",
        className
      )}
    >
      <img
        src={src}
        alt={label}
        className="h-full w-full object-cover opacity-95 transition-opacity duration-150 group-hover:opacity-100"
      />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent px-2.5 py-2 text-left">
        <span className="text-[11px] font-medium text-white">{label}</span>
      </div>
    </button>
  );
}

/* ===========================
   OVERVIEW VIEW
=========================== */

export { DEFAULT_OVERVIEW_WIDGETS, type OverviewWidgetInstance };

interface OverviewViewProps {
  enabledGames: GameId[];
  widgets: OverviewWidgetInstance[];
  onChangeWidgets: (next: OverviewWidgetInstance[]) => void;
  initialLoading: boolean;
  scan: EnvironmentScan | null;
  updates: BotUpdateInfo[] | null;
  history: RunHistoryResponse;
  schedule: ScheduleInfo | null;
  hoyolabNotes: HoyolabNotesResponse | null;
  hoyolabSyncing: boolean;
  onRefreshHoyolab: () => void;
  routines: RoutineDocument[];
  activeRunGame: string | null;
  logs: RunnerLogEvent[];
  onRun: (target: "All" | GameId) => void;
  onRunRoutine: (id: string) => void;
  onOpenRoutines: () => void;
  onOpenSettings: () => void;
  onOpenUpdates: () => void;
  onStop: () => void;
  onCleanup: () => void;
  onSelectGame: (id: GameId) => void;
  onOpenScreenshot: (src: string, label: string, filePath?: string | null) => void;
  onViewRunLog: (run: RunRecord) => void;
}

export function OverviewView({
  enabledGames,
  widgets,
  onChangeWidgets,
  initialLoading,
  scan,
  updates,
  history,
  schedule,
  hoyolabNotes,
  hoyolabSyncing,
  onRefreshHoyolab,
  routines,
  activeRunGame,
  logs,
  onRun,
  onRunRoutine,
  onOpenRoutines,
  onOpenSettings,
  onOpenUpdates,
  onStop,
  onCleanup,
  onSelectGame,
  onOpenScreenshot,
  onViewRunLog,
}: OverviewViewProps) {
  const [editMode, setEditMode] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);

  // Defensively ensure every widget has valid finite grid coordinates (handles HMR seamlessly)
  const safeWidgets = useMemo(() => {
    const valid = widgets.every(
      (w) =>
        typeof w?.x === "number" &&
        typeof w?.y === "number" &&
        typeof w?.w === "number" &&
        typeof w?.h === "number" &&
        !Number.isNaN(w.x) &&
        !Number.isNaN(w.y) &&
        !Number.isNaN(w.w) &&
        !Number.isNaN(w.h)
    );
    if (valid) return dedupeGridWidgets(widgets);
    const rebuilt: OverviewWidgetInstance[] = [];
    for (const raw of widgets) {
      if (!raw?.id || rebuilt.some((r) => r.id === raw.id)) continue;
      const meta = WIDGET_CATALOG.find((c) => c.id === raw.id);
      if (!meta) continue;
      const slot = findNextFreeSlot(rebuilt, meta.defaultW, meta.defaultH);
      rebuilt.push(
        clampWidget(
          { id: raw.id, x: slot.x, y: slot.y, w: meta.defaultW, h: meta.defaultH },
          meta
        )
      );
    }
    return rebuilt.length > 0
      ? resolveGridCollisions(rebuilt)
      : DEFAULT_OVERVIEW_WIDGETS;
  }, [widgets]);

  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const [gridWidth, setGridWidth] = useState<number>(920);
  const [interaction, setInteraction] = useState<
    | {
        kind: "drag";
        id: OverviewWidgetId;
        dx: number;
        dy: number;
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
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setGridWidth(w);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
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
  const activeGames = GAME_LIST.filter((g) => enabledGames.includes(g.id));

  const latestResultFor = (id: GameId): GameRunResult | undefined =>
    history.latest?.results.find((r) => r.game === id);

  const scheduleSummary = !schedule
    ? "Loading schedule..."
    : schedule.mode === "daily"
    ? `Scheduled daily at ${schedule.time}`
    : schedule.mode === "logon"
    ? "Scheduled at sign-in"
    : "Manual runs only";

  const handleAddWidget = (id: OverviewWidgetId) => {
    if (safeWidgets.some((w) => w.id === id)) return;
    const meta = WIDGET_CATALOG.find((c) => c.id === id);
    const w = meta?.defaultW ?? 3;
    const h = meta?.defaultH ?? 1;
    const slot = findNextFreeSlot(safeWidgets, w, h);
    onChangeWidgets([...safeWidgets, { id, x: slot.x, y: slot.y, w, h }]);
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
      interactionRef.current = null;
      setInteraction(null);
      return;
    }

    const onPointerMove = (e: PointerEvent) => {
      const st = interactionRef.current;
      if (!st) return;
      const dx = e.clientX - st.startClientX;
      const dy = e.clientY - st.startClientY;
      if (!st.active) {
        if (Math.hypot(dx, dy) < 5) return;
        st.active = true;
      }

      const colWidth =
        (Math.max(320, gridWidthRef.current) - GRID_GAP * (GRID_COLS - 1)) /
        GRID_COLS;
      const stepX = colWidth + GRID_GAP;
      const stepY = GRID_ROW_HEIGHT + GRID_GAP;

      if (st.kind === "drag") {
        const nextX = Math.max(
          0,
          Math.min(GRID_COLS - st.origW, Math.round(st.origX + dx / stepX))
        );
        const nextY = Math.max(0, Math.round(st.origY + dy / stepY));
        st.targetX = nextX;
        st.targetY = nextY;
        setInteraction({
          kind: "drag",
          id: st.id,
          dx,
          dy,
          targetX: nextX,
          targetY: nextY,
          w: st.origW,
          h: st.origH,
        });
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
    };

    const onPointerUp = () => {
      const st = interactionRef.current;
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
          const meta = WIDGET_CATALOG.find((c) => c.id === st.id);
          const next = resizeGridWidget(
            widgetsRef.current,
            st.id,
            st.targetW,
            st.targetH,
            meta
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
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [editMode]);

  const renderWidgetBody = (id: OverviewWidgetId) => {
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

      const probe = scan?.games.find((g) => g.id === game.id);
      const last = latestResultFor(game.id);
      const isThisRunning = activeRunGame === game.id || activeRunGame === "All";
      const ok = last?.status === "success";
      const failed = last && last.status !== "success";

      return (
        <div
          onClick={() => onSelectGame(game.id)}
          className={cn(
            "card-interactive group relative h-full overflow-hidden rounded-xl border bg-[var(--bg-surface)] p-4 cursor-pointer",
            isThisRunning
              ? "border-[var(--border-strong)]"
              : "border-[var(--border-hairline)]"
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
                    style={{ backgroundColor: game.accent }}
                  />
                  <span className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                    {game.name}
                  </span>
                </div>
                <div className="mt-1 text-[12px] text-[var(--text-subtle)] truncate">
                  {game.botName}
                  {probe && !probe.bot_detected ? " · Not found" : ""}
                </div>
              </div>

              <button
                type="button"
                disabled={isRunning}
                onClick={(e) => {
                  e.stopPropagation();
                  onRun(game.id);
                }}
                title={`Run ${game.shortName} dailies`}
                className="btn-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)]/92 backdrop-blur-sm text-[var(--text-primary)] shadow-sm hover:bg-[var(--bg-elevated)] disabled:opacity-35"
              >
                {isThisRunning ? (
                  <ThinkingOrb variant="braille" color={game.accent} />
                ) : (
                  <Play className="h-3 w-3 fill-current" />
                )}
              </button>
            </div>

            <div className="mt-8 flex items-end justify-between">
              <div>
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
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                      <span className="text-emerald-500">Completed</span>
                    </>
                  ) : failed ? (
                    <>
                      <XCircle className="h-3.5 w-3.5 text-rose-500" />
                      <span className="text-rose-500">Needs attention</span>
                    </>
                  ) : (
                    <>
                      <Clock className="h-3.5 w-3.5 text-[var(--text-subtle)]" />
                      <span className="text-[var(--text-subtle)]">Idle</span>
                    </>
                  )}
                </div>
                <div className="font-mono-tech mt-1 text-[11.5px] text-[var(--text-muted)]">
                  {last?.duration_sec
                    ? formatDuration(last.duration_sec)
                    : "No runs yet"}
                </div>
                {hoyolabNotes?.connected && (
                  <div className="mt-1.5">
                    <HoyolabCompactStats
                      gameId={game.id}
                      notes={hoyolabNotes}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (id === "stamina_tracker") {
      return (
        <StaminaTrackerWidget
          notes={hoyolabNotes}
          syncing={hoyolabSyncing}
          onRefresh={onRefreshHoyolab}
          onOpenSettings={onOpenSettings}
        />
      );
    }

    if (id === "quick_routines") {
      return (
        <QuickRoutinesWidget
          routines={routines}
          isRunning={isRunning}
          onRunRoutine={onRunRoutine}
          onOpenRoutines={onOpenRoutines}
        />
      );
    }

    if (id === "reset_countdowns") {
      return <ResetCountdownsWidget />;
    }

    if (id === "today_progress") {
      return (
        <TodayProgressWidget enabledGames={enabledGames} history={history} />
      );
    }

    if (id === "bot_health") {
      return (
        <BotHealthWidget
          scan={scan}
          updates={updates}
          onOpenUpdates={onOpenUpdates}
        />
      );
    }

    if (id === "quick_notes") {
      return <QuickNotesWidget />;
    }

    if (id === "captures") {
      return (
        <div className="h-full flex flex-col rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 overflow-hidden">
          <div className="flex items-center justify-between mb-2.5 shrink-0">
            <h2 className="text-[13px] font-medium text-[var(--text-primary)]">
              Latest completion captures
            </h2>
            {history.latest?.timestamp && (
              <span className="font-mono-tech text-[11px] text-[var(--text-subtle)]">
                {formatClockTime(history.latest.timestamp)}
              </span>
            )}
          </div>

          <div className="grid flex-1 min-h-0 grid-cols-1 md:grid-cols-3 gap-3">
            {activeGames.map((game) => {
              const probe = scan?.games.find((g) => g.id === game.id);
              const last = latestResultFor(game.id);
              const shot = last?.screenshot_path ?? probe?.latest_screenshot;
              return (
                <ScreenshotThumb
                  key={game.id}
                  path={shot}
                  label={game.name}
                  onOpen={onOpenScreenshot}
                  className="h-full w-full min-h-[96px]"
                />
              );
            })}
          </div>
        </div>
      );
    }

    return (
      <div className="h-full flex flex-col rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-2.5 shrink-0">
          <h2 className="text-[13px] font-medium text-[var(--text-primary)]">
            Recent runs
          </h2>
          <span className="font-mono-tech text-[11px] text-[var(--text-subtle)]">
            {history.runs.length} total
          </span>
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
          {initialLoading ? (
            [0, 1, 2].map((n) => (
              <div key={n} className="flex items-center justify-between px-4 py-3.5">
                <div className="skeleton-box h-3.5 w-52 rounded" />
                <div className="skeleton-box h-3.5 w-28 rounded" />
              </div>
            ))
          ) : history.runs.length === 0 ? (
            <div className="px-4 py-8 text-center text-[12.5px] text-[var(--text-subtle)]">
              No run history found in C:\Automation\logs yet.
            </div>
          ) : (
            history.runs.slice(0, 8).map((run, idx) => {
              const totalSec = run.results.reduce(
                (acc, r) => acc + (r.duration_sec ?? 0),
                0
              );
              const passed = run.results.filter((r) => r.status === "success").length;
              const total = run.results.length;
              const allOk = run.exit_code === 0 && passed === total;

              return (
                <div
                  key={`${run.timestamp ?? idx}-${idx}`}
                  className="row-interactive flex items-center justify-between px-4 py-2.5 text-[12.5px]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {allOk ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    )}
                    <span className="text-[var(--text-primary)] truncate">
                      {run.results.length > 0
                        ? run.results
                            .map((r) =>
                              r.game in GAMES
                                ? GAMES[r.game as GameId].shortName
                                : r.display_name || r.game
                            )
                            .join(", ")
                        : run.mode || "Daily run"}
                    </span>
                    <span className="text-[var(--text-subtle)] shrink-0">
                      {passed}/{total} completed
                    </span>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="font-mono-tech flex items-center gap-3.5 text-[11.5px] text-[var(--text-muted)]">
                      <span>{formatDuration(totalSec)}</span>
                      <span className="text-[var(--text-subtle)]">
                        {formatClockTime(run.timestamp)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onViewRunLog(run)}
                      className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                    >
                      <Terminal className="h-3 w-3" />
                      <span>View logs</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="relative flex-1 overflow-y-auto px-7 py-6 animate-panel-enter">
      {/* Subtle Halcyon ASCII & dither backdrop behind the Overview widget grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-y-0 right-0 left-[56px] top-[40px] z-0 overflow-hidden select-none opacity-45"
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
          <h1 className="text-[22px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
            Overview
          </h1>
          <p className="mt-1 text-[13px] text-[var(--text-muted)]">
            {scheduleSummary}
            {history.latest?.timestamp
              ? ` · Last run ${formatRelativeTimestamp(history.latest.timestamp)}`
              : ""}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setGalleryOpen(true)}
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

          <button
            type="button"
            onClick={onCleanup}
            disabled={isRunning}
            title="Close leftover game or bot processes"
            className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Clean up</span>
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
                className="btn-press inline-flex h-9 items-center gap-2 rounded-l-lg bg-[var(--btn-primary-bg)] pl-3.5 pr-3 text-[13px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>
                  {defaultRoutine ? `Run ${defaultRoutine.name}` : "Run all dailies"}
                </span>
              </button>
              <button
                type="button"
                aria-label="Choose routine to run"
                aria-expanded={routineMenuOpen}
                onClick={() => setRoutineMenuOpen((o) => !o)}
                className="btn-press inline-flex h-9 w-8 items-center justify-center rounded-r-lg border-l border-black/15 bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
              >
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 transition-transform duration-150",
                    routineMenuOpen ? "rotate-180" : ""
                  )}
                />
              </button>

              {routineMenuOpen && (
                <div className="animate-modal-enter absolute right-0 top-[calc(100%+6px)] z-40 w-[252px] overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)]/98 p-1.5 shadow-2xl backdrop-blur-md">
                  <div className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.06em] text-[var(--text-subtle)]">
                    Saved Routines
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
                          <Star className="h-2.5 w-2.5 shrink-0 text-amber-400 fill-amber-400" />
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
                    <Play className="h-3 w-3 fill-current" />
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
              Drag any widget to reorder, click width to resize, or add individual game &amp; utility widgets.
            </span>
          </div>

          <button
            type="button"
            onClick={() => setGalleryOpen(true)}
            className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[11.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
          >
            <Plus className="h-3 w-3" />
            <span>Browse widget gallery</span>
          </button>
        </div>
      )}

      {/* Live running banner */}
      {isRunning && (
        <div className="mt-5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <ThinkingOrb
                variant="matrix"
                color={
                  activeRunGame && activeRunGame in GAMES
                    ? GAMES[activeRunGame as GameId].accent
                    : "#60a5fa"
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
                  {logs.length > 0
                    ? logs[logs.length - 1].line
                    : "Launching bot process..."}
                </div>
              </div>
            </div>
            <span className="font-mono-tech text-[11.5px] text-[var(--text-subtle)]">
              {logs.length} lines
            </span>
          </div>
        </div>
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
              {/* Visible dotted set-grid slots in Edit Mode */}
              {editMode &&
                Array.from({ length: totalRows * GRID_COLS }).map((_, idx) => {
                  const col = idx % GRID_COLS;
                  const row = Math.floor(idx / GRID_COLS);
                  return (
                    <div
                      key={`slot-${col}-${row}`}
                      aria-hidden="true"
                      style={{
                        left: `${col * stepX}px`,
                        top: `${row * stepY}px`,
                        width: `${colW}px`,
                        height: `${GRID_ROW_HEIGHT}px`,
                      }}
                      className="pointer-events-none absolute rounded-xl border border-dashed border-[var(--border-hairline)]/80 bg-[var(--bg-surface)]/20"
                    />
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
                  className="pointer-events-none absolute z-10 flex items-end justify-end rounded-xl border-2 border-dashed border-sky-400/75 bg-sky-500/10 p-2.5 transition-all duration-120 ease-[var(--ease-out)]"
                >
                  <span className="font-mono-tech rounded-md border border-sky-400/50 bg-[var(--bg-sidebar)]/90 px-2 py-0.5 text-[10.5px] font-medium text-sky-400 shadow-sm">
                    {interaction.kind === "drag"
                      ? `Drop (${interaction.targetX + 1}, ${interaction.targetY + 1})`
                      : `${interaction.targetW}×${interaction.targetH}`}
                  </span>
                </div>
              )}

              {/* Positioned Widgets */}
              {safeWidgets.map((w) => {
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
                      transform: isDragging
                        ? `translate3d(${interaction.dx}px, ${interaction.dy}px, 0) scale(1.018)`
                        : undefined,
                      transition: isDragging
                        ? "box-shadow 140ms ease"
                        : "left 220ms var(--ease-drawer), top 220ms var(--ease-drawer), width 180ms var(--ease-drawer), height 180ms var(--ease-drawer), transform 180ms var(--ease-out)",
                    }}
                    className={cn(
                      "absolute rounded-xl",
                      isDragging
                        ? "z-30 cursor-grabbing shadow-[0_24px_54px_rgba(0,0,0,0.65)] ring-2 ring-sky-400/80"
                        : isResizing
                        ? "z-30 ring-2 ring-sky-400/80 shadow-2xl"
                        : editMode
                        ? "z-20 cursor-grab hover:ring-1 hover:ring-[var(--border-strong)]"
                        : "z-10"
                    )}
                  >
                    {/* iOS-style corner remove button (never overlaps widget title!) */}
                    {editMode && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveWidget(w.id);
                        }}
                        title="Remove widget"
                        aria-label="Remove widget"
                        className="btn-press absolute -right-2 -top-2 z-30 inline-flex h-6 w-6 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-sidebar)] text-[var(--text-muted)] shadow-md hover:border-rose-500/60 hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
                      >
                        <X className="h-3 w-3" />
                      </button>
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
                        <span className="h-3 w-3 rounded-br-[5px] border-b-2 border-r-2 border-[var(--text-subtle)] transition-colors group-hover/rs:border-sky-400" />
                      </div>
                    )}

                    <div
                      className={cn(
                        "h-full w-full overflow-hidden rounded-xl",
                        editMode ? "pointer-events-none select-none" : ""
                      )}
                    >
                      {renderWidgetBody(w.id)}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Dashed "+ Add widget" bar at bottom when editing or empty */}
            {(editMode || safeWidgets.length === 0) && (
              <button
                type="button"
                onClick={() => setGalleryOpen(true)}
                className="btn-press mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)]/50 py-5 text-[13px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-4 w-4" />
                <span>Add widget to Overview</span>
              </button>
            )}
          </div>
        );
      })()}

      {/* Intuitive Widget Gallery Modal */}
      <AddWidgetModal
        open={galleryOpen}
        activeWidgets={safeWidgets}
        onAdd={handleAddWidget}
        onRemove={handleRemoveWidget}
        onResetDefaults={() => onChangeWidgets(DEFAULT_OVERVIEW_WIDGETS)}
        onClose={() => setGalleryOpen(false)}
      />
      </div>
    </div>
  );
}

/* ===========================
   GAME DETAIL VIEW
=========================== */

interface GameDetailViewProps {
  gameId: GameId;
  scan: EnvironmentScan | null;
  history: RunHistoryResponse;
  hoyolabNotes: HoyolabNotesResponse | null;
  hoyolabSyncing: boolean;
  onRefreshHoyolab: () => void;
  activeRunGame: string | null;
  logs: RunnerLogEvent[];
  onRun: (target: GameId) => void;
  onStop: () => void;
  onOpenScreenshot: (src: string, label: string, filePath?: string | null) => void;
  onViewRunLog: (run: RunRecord) => void;
  onViewBotLog: (gameId: GameId) => void;
}

export function GameDetailView({
  gameId,
  scan,
  history,
  hoyolabNotes,
  hoyolabSyncing,
  onRefreshHoyolab,
  activeRunGame,
  logs,
  onRun,
  onStop,
  onOpenScreenshot,
  onViewRunLog,
  onViewBotLog,
}: GameDetailViewProps) {
  const [activeTab, setActiveTab] = useState<"overview" | "settings">("overview");
  const meta = GAMES[gameId];

  useEffect(() => {
    setActiveTab("overview");
  }, [gameId]);
  const probe = scan?.games.find((g) => g.id === gameId);
  const isRunningAny = activeRunGame !== null;
  const isThisRunning = activeRunGame === gameId || activeRunGame === "All";
  const logEndRef = useRef<HTMLDivElement | null>(null);

  const gameRuns = history.runs
    .map((run) => {
      const r = run.results.find((item) => item.game === gameId);
      return r ? { run, timestamp: run.timestamp, result: r } : null;
    })
    .filter(
      (x): x is { run: RunRecord; timestamp: string | null; result: GameRunResult } =>
        x !== null
    );

  const latest =
    history.latest?.results.find((r) => r.game === gameId) ??
    gameRuns[0]?.result;

  const gameLogs = logs.filter(
    (l) => l.game === gameId || l.game === "All"
  );

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [gameLogs.length]);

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
          {/* Bespoke split telemetry chip for bot engine & live status */}
          <div className="inline-flex items-stretch overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)]/88 shadow-md backdrop-blur-md">
            <span
              aria-hidden="true"
              className="w-[3px] shrink-0"
              style={{ backgroundColor: meta.accent }}
            />
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] font-medium tracking-[-0.01em] text-[var(--text-primary)]">
              <Cpu className="h-3 w-3 shrink-0" style={{ color: meta.accent }} />
              <span>{meta.botName}</span>
            </span>
            <span className="w-px self-stretch bg-[var(--border-hairline)]" />
            {isThisRunning ? (
              <span
                className="font-mono-tech inline-flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.07em]"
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
                <span className="font-mono-tech inline-flex items-center gap-1.5 bg-emerald-500/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.07em] text-emerald-400">
                  <span className="relative flex h-1.5 w-1.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-55" />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  </span>
                  <span>Online</span>
                </span>
              ) : (
                <span className="font-mono-tech inline-flex items-center gap-1.5 bg-rose-500/12 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.07em] text-rose-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
                  <span>Missing</span>
                </span>
              )
            ) : (
              <span className="font-mono-tech inline-flex items-center gap-1.5 bg-[var(--bg-elevated)]/60 px-2.5 py-1 text-[10px] uppercase tracking-[0.07em] text-[var(--text-subtle)]">
                <span>Checking</span>
              </span>
            )}
          </div>

          <h1 className="mt-3 text-[26px] font-medium tracking-[-0.03em] text-[var(--text-primary)]">
            {meta.name}
          </h1>
          <p className="mt-1 text-[13px] text-[var(--text-muted)] leading-relaxed">
            {meta.tagline}
          </p>

          <div className="mt-5 flex items-center gap-2.5">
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
                style={{
                  backgroundColor: meta.accent,
                  color: "#111110",
                }}
                className="btn-press inline-flex h-9 items-center gap-2 rounded-lg px-4 text-[13px] font-medium hover:brightness-110 disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Run {meta.shortName}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onViewBotLog(gameId)}
              className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]/90 px-3.5 text-[12.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <Terminal className="h-3.5 w-3.5" />
              <span>View logs</span>
            </button>
          </div>
        </div>
      </div>

      {/* Per-game sub-tabs: Overview vs Config */}
      <div className="mt-5 flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-3">
        <SegmentedControl
          value={activeTab}
          onChange={setActiveTab}
          options={[
            { id: "overview", label: "Overview" },
            { id: "settings", label: "Config" },
          ]}
        />
      </div>

      {activeTab === "settings" ? (
        <GameSettingsTab gameId={gameId} />
      ) : (
        <>
          <HoyolabGameBannerStats
            gameId={gameId}
            notes={hoyolabNotes}
            loading={hoyolabSyncing}
            onRefresh={onRefreshHoyolab}
          />

          {/* Live console when running or logs present */}
      {(isThisRunning || gameLogs.length > 0) && (
        <section className="mt-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-2.5">
            <div className="flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)]">
              {isThisRunning ? (
                <ThinkingOrb variant="matrix" color={meta.accent} size="sm" />
              ) : (
                <Terminal className="h-3.5 w-3.5 text-[var(--text-subtle)]" />
              )}
              <span>{isThisRunning ? "Live output" : "Last session output"}</span>
            </div>
            <span className="font-mono-tech text-[11px] text-[var(--text-subtle)]">
              {gameLogs.length} lines
            </span>
          </div>
          <div className="font-mono-tech max-h-[200px] overflow-y-auto p-3.5 text-[11.5px] leading-relaxed text-[var(--text-secondary)] select-text">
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
                    entry.stream === "stderr" ? "text-rose-500" : ""
                  )}
                >
                  {entry.line}
                </div>
              ))
            )}
            <div ref={logEndRef} />
          </div>
        </section>
      )}

      {/* Two-column details: Latest screenshot + Recent runs */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-5 gap-4 pb-4">
        <div className="lg:col-span-2">
          <h2 className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--text-primary)] mb-2.5">
            <span
              className="h-3 w-[2.5px] rounded-full"
              style={{ backgroundColor: meta.accent }}
            />
            <span>Latest capture</span>
          </h2>
          <ScreenshotThumb
            path={latestShot}
            label={`${meta.name} completion`}
            onOpen={onOpenScreenshot}
            className="aspect-[16/10] w-full"
          />
          {latest && (
            <div className="mt-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5 space-y-2 text-[12px]">
              <div className="flex justify-between">
                <span className="text-[var(--text-subtle)]">Last status</span>
                <span
                  className={
                    latest.status === "success"
                      ? "text-emerald-500"
                      : "text-rose-500"
                  }
                >
                  {latest.status === "success" ? "Completed" : latest.status}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-subtle)]">Duration</span>
                <span className="font-mono-tech text-[var(--text-primary)]">
                  {formatDuration(latest.duration_sec)}
                </span>
              </div>
              {latest.cleaned_procs && (
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--text-subtle)] shrink-0">
                    Cleaned up
                  </span>
                  <span className="font-mono-tech text-[var(--text-secondary)] truncate">
                    {latest.cleaned_procs}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="lg:col-span-3">
          <h2 className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--text-primary)] mb-2.5">
            <span
              className="h-3 w-[2.5px] rounded-full"
              style={{ backgroundColor: meta.accent }}
            />
            <span>Run history</span>
          </h2>
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] divide-y divide-[var(--border-hairline)] overflow-hidden">
            {gameRuns.length === 0 ? (
              <div className="px-4 py-8 text-center text-[13px] text-[var(--text-subtle)]">
                No recorded runs for {meta.shortName} yet.
              </div>
            ) : (
              gameRuns.slice(0, 8).map((entry, idx) => (
                <div
                  key={`${entry.timestamp ?? idx}-${idx}`}
                  className="flex items-center justify-between px-4 py-3 text-[12.5px]"
                >
                  <div className="flex items-center gap-2.5">
                    {entry.result.status === "success" ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 text-rose-500" />
                    )}
                    <span className="text-[var(--text-primary)]">
                      {entry.result.status === "success"
                        ? "Completed"
                        : entry.result.error || entry.result.status}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="font-mono-tech flex items-center gap-3 text-[11.5px] text-[var(--text-muted)]">
                      <span>{formatDuration(entry.result.duration_sec)}</span>
                      <span className="text-[var(--text-subtle)]">
                        {formatClockTime(entry.timestamp)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onViewRunLog(entry.run)}
                      className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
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
        </>
      )}
    </div>
  );
}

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
      ? "text-emerald-500"
      : impact.level === "high"
      ? "text-amber-500"
      : impact.level === "med"
      ? "text-amber-500/75"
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
  const [noteOpen, setNoteOpen] = useState(false);

  return (
    <div
      className={cn(
        "flex items-center justify-between gap-4 px-5 py-3.5 transition-opacity duration-150",
        disabled ? "opacity-45" : ""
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
              title="Why this is important (click to read)"
              aria-label={`Why ${title} is important`}
              aria-expanded={noteOpen}
              className={cn(
                "btn-press inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10.5px] font-medium leading-none transition-colors duration-150",
                noteOpen
                  ? "border-amber-500/50 bg-amber-500/20 text-amber-400"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-500 hover:border-amber-500/50 hover:bg-amber-500/15"
              )}
            >
              <Info className="h-3 w-3" />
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
              <div className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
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
            ? "border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] hover:brightness-110"
            : "border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
        )}
      >
        <span
          className={cn(
            "switch-thumb inline-block h-3.5 w-3.5 rounded-full group-hover/sw:scale-105",
            checked
              ? "translate-x-[18px] bg-[var(--btn-primary-text)]"
              : "translate-x-[2px] bg-[var(--text-subtle)] group-hover/sw:bg-[var(--text-secondary)]"
          )}
        />
      </button>
    </div>
  );
}

interface SettingsViewProps {
  theme: ThemePreference;
  resolvedTheme: "dark" | "light";
  onChangeTheme: (next: ThemePreference) => void;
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
  onScheduleUpdated: (next: ScheduleInfo) => void;
  onRefreshScan: () => void;
  onOpenFolder: () => void;
  onCleanup: () => void;
  onReplayOnboarding: () => void;
}

export function SettingsView({
  theme,
  resolvedTheme,
  onChangeTheme,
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
  onScheduleUpdated,
  onRefreshScan,
  onOpenFolder,
  onCleanup,
  onReplayOnboarding,
}: SettingsViewProps) {
  const [mode, setMode] = useState<"daily" | "logon" | "manual">(
    schedule?.mode ?? "daily"
  );
  const [time, setTime] = useState(schedule?.time ?? "04:00");
  const [saving, setSaving] = useState(false);
  const [savingAutostart, setSavingAutostart] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [effectsSubmenuOpen, setEffectsSubmenuOpen] = useState(true);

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
      | "lowerResourceUsageDuringRun"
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
      key: "lowerResourceUsageDuringRun",
      title: "Lower Halcyon resource usage while a game is running",
      desc: "Automatically lowers process priority and pauses UI animations/blur whenever a bot or routine is active so games run smoothly.",
      keywords: "lower resource usage cpu ram priority background game launched",
      value: prefs.lowerResourceUsageDuringRun,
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

  const showThemeCard = matches(
    "appearance theme dark light system alpha color mode"
  );
  const showWindowSizeRow = matches(
    "appearance window size preset default small 1180 760 940 620 lock collapse"
  );
  const showTitlebarThemeToggle = matches(
    "appearance show theme toggle top bar titlebar sun moon no perf impact"
  );
  const showAppearanceSection =
    showThemeCard || showWindowSizeRow || showTitlebarThemeToggle;

  const showShortcutsSection = matches(
    "keyboard shortcuts hotkeys keybindings edit reset ctrl"
  );
  const showDiscordRpcSection = matches(
    "discord rich presence rpc status game idle activity"
  );

  const showLowPerfMaster = matches(
    "performance low performance mode fast boost potato optimize fps lag cpu gpu increases performance"
  );
  const matchedVisualEffects = visualEffectItems.filter((item) =>
    matches(
      "performance visual effects optimizations lowers performance",
      item.title,
      item.desc,
      item.keywords
    )
  );
  const showPerformanceSection =
    showLowPerfMaster || matchedVisualEffects.length > 0;
  const effectiveSubmenuOpen = q
    ? matchedVisualEffects.length > 0
    : effectsSubmenuOpen;

  const matchedBehaviorItems = behaviorItems.filter((item) =>
    matches("behavior preferences", item.title, item.desc, item.keywords)
  );
  const showAutostartRow = matches(
    "behavior autostart startup windows sign-in logon elevated admin task scheduler launch halcyon"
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
  const showBehaviorSection =
    matchedBehaviorItems.length > 0 ||
    showAutostartRow ||
    showNotifDeliveryRow ||
    showUpdateSourceRow;

  const showScheduleSection = matches(
    "daily schedule windows task scheduler hermesgachadailies time logon manual"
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
  const showMaintenanceSection =
    showFolderRow || showCleanupRow || showOnboardingRow;

  const showGeneralGroup =
    showAppearanceSection || showBehaviorSection || showShortcutsSection;
  const showIntegrationsGroup = showHoyolabSection || showDiscordRpcSection;
  const showAutomationGroup =
    showGamesSection || showScheduleSection || showMaintenanceSection;

  const hasAnyMatch =
    showGeneralGroup ||
    showIntegrationsGroup ||
    showPerformanceSection ||
    showAutomationGroup;

  const enabledEffectsCount = visualEffectItems.filter((i) => i.value).length;

  return (
    <div className="flex-1 overflow-y-auto px-6 py-6 animate-panel-enter">
      <div className="mx-auto flex max-w-[1040px] flex-col lg:flex-row lg:items-start gap-6">
        {/* Left Main Settings Column */}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-[22px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
                Settings
              </h1>
              <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                Manage appearance, window size, shortcuts, Discord RPC, performance, and automation behavior.
              </p>
            </div>
          </div>

          {!hasAnyMatch && (
            <div className="mt-6 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-10 text-center">
              <p className="text-[13px] text-[var(--text-muted)]">
                No settings match <span className="text-[var(--text-primary)]">&ldquo;{searchQuery}&rdquo;</span>.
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

          {/* GROUP 1: GENERAL */}
          {showGeneralGroup && (
            <div className="mt-6">
              <div className="mb-2.5 px-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text-subtle)]">
                General
              </div>
              <div className="space-y-4">
          {/* Appearance & Window Size */}
          {showAppearanceSection && (
            <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden divide-y divide-[var(--border-hairline)]">
              {showThemeCard && (
                <div className="p-5">
                  <div>
                    <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                      Appearance
                    </h2>
                    <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                      Choose dark, light, or follow your Windows theme.
                    </p>
                  </div>
                  <SegmentedControl
                    className="mt-4"
                    fullWidth
                    size="md"
                    variant="primary"
                    value={theme}
                    onChange={onChangeTheme}
                    options={[
                      { id: "dark", label: "Dark" },
                      { id: "light", label: "Light", badge: "Alpha" },
                      { id: "system", label: "System" },
                    ]}
                  />

                  {/* Light mode alpha warning */}
                  <div
                    className={cn(
                      "mt-3 flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-[12px] leading-relaxed",
                      theme === "light" || resolvedTheme === "light"
                        ? "border-amber-500/35 bg-amber-500/10 text-amber-500"
                        : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)]"
                    )}
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                    <span>
                      <strong className="font-medium text-[var(--text-primary)]">
                        Light mode is in alpha
                      </strong>{" "}
                      and currently looks rough in places. Dark mode is recommended for the best visual quality.
                    </span>
                  </div>
                </div>
              )}

              {showWindowSizeRow && (
                <div className="px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
                        <Monitor className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                        <span>Window size</span>
                      </div>
                      <div className="mt-0.5 text-[12px] leading-relaxed text-[var(--text-muted)]">
                        Locked launcher frame (no accidental resize or maximize). Swap cleanly between Default and Small.
                      </div>
                    </div>
                    <SegmentedControl
                      size="sm"
                      variant="primary"
                      value={prefs.windowSize}
                      onChange={onChangeWindowSize}
                      options={[
                        { id: "default", label: "Default · 1180×760" },
                        { id: "small", label: "Small · 940×620", badge: "Alpha" },
                      ]}
                    />
                  </div>

                  {/* Small window alpha warning */}
                  <div
                    className={cn(
                      "mt-3 flex items-start gap-2.5 rounded-lg border px-3 py-2 text-[12px] leading-relaxed",
                      prefs.windowSize === "small"
                        ? "border-amber-500/35 bg-amber-500/10 text-amber-500"
                        : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)]"
                    )}
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                    <span>
                      <strong className="font-medium text-[var(--text-primary)]">
                        Small screen mode is in alpha
                      </strong>{" "}
                      — tighter layouts like the Routines canvas and multi-column widgets may feel cramped at 940×620. Default (1180×760) is recommended.
                    </span>
                  </div>
                </div>
              )}

              {showTitlebarThemeToggle && (
                <SettingSwitchRow
                  title="Show theme toggle in top bar"
                  desc="Adds a quick sun/moon theme button to the titlebar next to the notification bell."
                  checked={prefs.showThemeToggleInTitlebar}
                  onToggle={() =>
                    onChangePrefs({
                      showThemeToggleInTitlebar: !prefs.showThemeToggleInTitlebar,
                    })
                  }
                />
              )}
            </section>
          )}

          {/* Keyboard Shortcuts (Collapse-style) */}
          {showShortcutsSection && (
            <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden divide-y divide-[var(--border-hairline)]">
              <SettingSwitchRow
                title="Keyboard shortcuts"
                desc="Enable editable global keyboard shortcuts for quick navigation, notifications, and running routines."
                checked={prefs.shortcutsEnabled}
                onToggle={() =>
                  onChangePrefs({ shortcutsEnabled: !prefs.shortcutsEnabled })
                }
              />
              <div className="flex flex-wrap items-center gap-2 px-5 py-3.5 bg-[var(--bg-canvas)]/35">
                <button
                  type="button"
                  onClick={onOpenShortcutsModal}
                  className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <Keyboard className="h-3.5 w-3.5" />
                  <span>Show &amp; edit shortcuts</span>
                </button>
                <button
                  type="button"
                  onClick={onResetShortcuts}
                  className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset to defaults</span>
                </button>
              </div>
            </section>
          )}
              </div>
            </div>
          )}

          {/* GROUP 2: INTEGRATIONS */}
          {showIntegrationsGroup && (
            <div className="mt-7">
              <div className="mb-2.5 px-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text-subtle)]">
                Integrations
              </div>
              <div className="space-y-4">
                {showHoyolabSection && (
                  <HoyolabConnectCard
                    status={hoyolabStatus}
                    syncing={hoyolabSyncing}
                    onConnect={onConnectHoyolab}
                    onSelectAccount={onSelectHoyolabAccount}
                    onDisconnect={onDisconnectHoyolab}
                    onRefreshNotes={onRefreshHoyolab}
                  />
                )}

                {showDiscordRpcSection && (
                  <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
                    <div className="px-5 py-4 border-b border-[var(--border-hairline)]">
                      <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
                        <Radio className="h-3.5 w-3.5 text-indigo-400" />
                        <span>Discord Rich Presence</span>
                      </h2>
                      <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                        Connects directly to your local Discord desktop client via IPC to display active dailies and routines.
                      </p>
                    </div>
                    <div className="divide-y divide-[var(--border-hairline)]">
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
                        desc="Displays the active game or routine name while automation runs."
                        checked={prefs.discordRpcShowGame}
                        disabled={!prefs.discordRpcEnabled}
                        onToggle={() =>
                          onChangePrefs({ discordRpcShowGame: !prefs.discordRpcShowGame })
                        }
                      />
                      <SettingSwitchRow
                        title="Show RPC when idling"
                        desc="Keep a quiet Halcyon idle status visible on Discord when no routine is running."
                        checked={prefs.discordRpcShowIdle}
                        disabled={!prefs.discordRpcEnabled}
                        onToggle={() =>
                          onChangePrefs({ discordRpcShowIdle: !prefs.discordRpcShowIdle })
                        }
                      />
                      {prefs.discordRpcEnabled && (
                        <div className="px-5 py-3.5 bg-[var(--bg-canvas)]/35 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                                Discord Application Client ID{" "}
                                <span className="text-[11px] font-normal text-amber-400">
                                  (Required)
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                                Discord IPC requires a real numeric App ID from the Discord Developer Portal (create a free app named &ldquo;Halcyon&rdquo; and paste its Application ID here).
                              </div>
                            </div>
                            <input
                              type="text"
                              value={prefs.discordRpcClientId}
                              onChange={(e) =>
                                onChangePrefs({ discordRpcClientId: e.target.value })
                              }
                              placeholder="e.g. 1314289104210000000"
                              className="font-mono-tech h-8 w-[210px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
                            />
                          </div>
                          {!/^\d{17,20}$/.test(prefs.discordRpcClientId.trim()) && (
                            <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11.5px] text-amber-400">
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              <span>
                                Paste a valid 17–20 digit Discord Application ID above for Rich Presence to show up in your local Discord client.
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </section>
                )}
              </div>
            </div>
          )}

          {/* GROUP 3: PERFORMANCE */}
          {showPerformanceSection && (
            <div className="mt-7">
              <div className="mb-2.5 px-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text-subtle)]">
                Performance
              </div>
            <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
                  <Zap className="h-3.5 w-3.5 text-emerald-500" />
                  <span>Performance &amp; visual effects</span>
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                  Tune animations, artwork canvases, and GPU effects for responsiveness.
                </p>
              </div>
            </div>

            {showLowPerfMaster && (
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

            {/* Collapsible Submenu for individual visual optimizations */}
            {matchedVisualEffects.length > 0 && (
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
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
                        : "border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                    )}
                  >
                    {prefs.lowPerformanceMode
                      ? "All off (Low performance mode)"
                      : `${enabledEffectsCount} of ${visualEffectItems.length} enabled`}
                  </span>
                </button>

                <div className="collapsible-grid" data-open={effectiveSubmenuOpen}>
                  <div className="border-t border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] bg-[var(--bg-canvas)]/25">
                    {prefs.lowPerformanceMode && (
                      <div className="px-5 py-2.5 text-[11.5px] text-[var(--text-muted)] bg-[var(--bg-elevated)]/45">
                        These options are automatically switched off while{" "}
                        <span className="font-medium text-[var(--text-primary)]">
                          Low performance mode
                        </span>{" "}
                        is enabled. Turn it off above to customize them individually.
                      </div>
                    )}
                    {matchedVisualEffects.map((item) => (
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
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>
            </div>
          )}

        {/* GROUP 4: BEHAVIOR & SYSTEM */}
        {(showBehaviorSection || showAutomationGroup) && (
          <div className="mt-7">
            <div className="mb-2.5 px-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text-subtle)]">
              Automation &amp; System
            </div>
            <div className="space-y-4">
        {/* Behavior & Preferences */}
        {showBehaviorSection && (
          <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-hairline)]">
              <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                Behavior
              </h2>
              <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                Control autostart, tray behavior, background update checks, patch note translation, and notifications.
              </p>
            </div>
            <div className="divide-y divide-[var(--border-hairline)]">
              {showAutostartRow && (
                <SettingSwitchRow
                  title="Start Halcyon with Windows (elevated)"
                  desc="Registers the HalcyonAutostart Task Scheduler entry so Halcyon launches automatically at sign-in with administrator privileges and no UAC prompt."
                  importantNote="Why this is important: BetterGI, March7thAssistant, and OneDragon all need administrator privileges to send automated inputs to games and manage Windows Task Scheduler. Turning this on lets Halcyon start elevated silently at sign-in so scheduled dailies, bot updates, and one-click runs work reliably without UAC popups blocking them."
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
              {matchedBehaviorItems.map((item) => (
                <SettingSwitchRow
                  key={item.key}
                  title={item.title}
                  desc={item.desc}
                  checked={item.value}
                  onToggle={() => onChangePrefs({ [item.key]: !item.value })}
                />
              ))}
              {showNotifDeliveryRow && (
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
                    options={[
                      { id: "tray", label: "Quiet Tray" },
                      { id: "toast", label: "Pop-up Toasts" },
                    ]}
                  />
                </div>
              )}
              {showUpdateSourceRow && (
                <>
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
                      options={[
                        { id: "silent", label: "Git / GitHub (Silent)" },
                        { id: "launcher", label: "Bot updater" },
                      ]}
                    />
                  </div>
                  {prefs.botUpdateMethod === "silent" && (
                    <div className="space-y-2.5 px-5 py-3.5 bg-[var(--bg-canvas)]/35">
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
                          options={[
                            { id: "github", label: "GitHub" },
                            { id: "ghproxy", label: "Cloudflare Proxy" },
                            { id: "custom", label: "Custom" },
                          ]}
                        />
                      </div>
                      {prefs.botUpdateMirror === "custom" && (
                        <input
                          type="text"
                          value={prefs.customMirrorUrl}
                          onChange={(e) =>
                            onChangePrefs({ customMirrorUrl: e.target.value })
                          }
                          placeholder="https://mirror.example.com"
                          className="font-mono-tech h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
                        />
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        )}

        {/* Windows Task Scheduler */}
        {showScheduleSection && (
          <section className="mt-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                  Daily schedule
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                  Windows Task Scheduler job{" "}
                  <span className="font-mono-tech text-[var(--text-secondary)]">
                    HermesGachaDailies
                  </span>
                </p>
              </div>
              {schedule?.state && (
                <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11.5px] text-[var(--text-secondary)]">
                  {schedule.state}
                </span>
              )}
            </div>

            <SegmentedControl
              className="mt-4"
              fullWidth
              size="md"
              variant="primary"
              value={mode}
              onChange={setMode}
              options={[
                { id: "daily", label: "Every day" },
                { id: "logon", label: "At sign-in" },
                { id: "manual", label: "Manual only" },
              ]}
            />

            {mode === "daily" && (
              <div className="mt-3 flex items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
                <span className="text-[12.5px] text-[var(--text-secondary)]">
                  Run time
                </span>
                <input
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="font-mono-tech rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[12.5px] text-[var(--text-primary)] outline-none"
                />
              </div>
            )}

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveSchedule}
                className="btn-press inline-flex h-8 items-center rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
              >
                {saving ? "Saving..." : "Save schedule"}
              </button>
            </div>
          </section>
        )}

        {/* Enabled Games */}
        {showGamesSection && (
          <section className="mt-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-hairline)]">
              <div>
                <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                  Games
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                  Choose which games appear in your sidebar and overview.
                </p>
              </div>
              <button
                type="button"
                onClick={onRefreshScan}
                className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Rescan</span>
              </button>
            </div>

            <div className="divide-y divide-[var(--border-hairline)]">
              {matchedGames.map((game) => {
                const probe = scan?.games.find((g) => g.id === game.id);
                const enabled = enabledGames.includes(game.id);
                return (
                  <div
                    key={game.id}
                    className="flex items-center justify-between px-5 py-3.5"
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
                        <div className="font-mono-tech mt-1 text-[11px] text-[var(--text-subtle)] truncate">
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
                        "btn-press relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150",
                        enabled
                          ? "border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)]"
                          : "border-[var(--border-strong)] bg-[var(--bg-elevated)]"
                      )}
                    >
                      <span
                        className={cn(
                          "inline-block h-3.5 w-3.5 rounded-full transition-transform duration-150",
                          enabled
                            ? "translate-x-[18px] bg-[var(--btn-primary-text)]"
                            : "translate-x-[2px] bg-[var(--text-subtle)]"
                        )}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Maintenance & Setup */}
        {showMaintenanceSection && (
          <section className="mt-4 mb-6 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden divide-y divide-[var(--border-hairline)]">
            {showFolderRow && (
              <div className="p-5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                    Automation folder
                  </h2>
                  <p className="font-mono-tech mt-0.5 text-[12px] text-[var(--text-muted)] truncate">
                    {scan?.automation_root ?? "C:\\Automation"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenFolder}
                  className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 text-[12.5px] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>Open folder</span>
                </button>
              </div>
            )}

            {showCleanupRow && (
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
                  className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 text-[12.5px] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clean up</span>
                </button>
              </div>
            )}

            {showOnboardingRow && (
              <div className="p-5 flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                    Setup wizard
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                    Re-run the welcome screen, game detection, and bot verification.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onReplayOnboarding}
                  className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 text-[12.5px] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Replay onboarding</span>
                </button>
              </div>
            )}
          </section>
        )}
            </div>
          </div>
        )}
        </div>

        {/* Right Sticky About & Search Rail (Collapse-style) */}
        <aside className="w-full lg:w-[264px] shrink-0 lg:sticky lg:top-0 space-y-3.5 pb-6">
          {/* Search box */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-subtle)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Type to search..."
              className="h-9 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-9 pr-8 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear settings search"
                className="btn-press absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-5 w-5 items-center justify-center rounded text-[var(--text-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-subtle)] px-0.5">
            About
          </div>

          {/* About Halcyon Card */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <HalcyonLogo size={26} />
                <div>
                  <div className="font-brand text-[14px] font-semibold leading-tight text-[var(--text-primary)]">
                    Halcyon
                  </div>
                  <div className="font-mono-tech text-[11px] text-[var(--text-muted)]">
                    v0.1.0 · Phase 3
                  </div>
                </div>
              </div>
              <span className="rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-medium text-emerald-500">
                Stable
              </span>
            </div>

            <p className="text-[11.5px] leading-relaxed text-[var(--text-muted)]">
              Unified gacha automation hub with Visual Routines, crash-safe config overrides, and HoYoLAB Real-Time Notes.
            </p>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono-tech rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]">
                Tauri v2 · Rust
              </span>
              <span className="font-mono-tech rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]">
                {prefs.windowSize === "small" ? "940×620" : "1180×760"}
              </span>
            </div>
          </div>

          {/* Integrated Automation Stack Card */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-2.5">
            <div className="text-[12px] font-medium text-[var(--text-primary)]">
              Integrated bots &amp; stack
            </div>
            <div className="space-y-1.5 text-[11.5px] text-[var(--text-muted)]">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: GAMES.GenshinImpact.accent }} />
                  <span>BetterGI</span>
                </span>
                <span className="text-[10.5px] text-[var(--text-subtle)]">Genshin</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: GAMES.StarRail.accent }} />
                  <span>March7thAssistant</span>
                </span>
                <span className="text-[10.5px] text-[var(--text-subtle)]">Star Rail</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: GAMES.ZenlessZoneZero.accent }} />
                  <span>OneDragon</span>
                </span>
                <span className="text-[10.5px] text-[var(--text-subtle)]">ZZZ</span>
              </div>
            </div>
          </div>

          {/* Quick Utility Links */}
          <div className="space-y-0.5 pt-1">
            <button
              type="button"
              onClick={onOpenUpdates}
              className="btn-press flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
            >
              <ArrowDownCircle className="h-3.5 w-3.5" />
              <span>Check for bot updates</span>
            </button>
            <button
              type="button"
              onClick={onOpenShortcutsModal}
              className="btn-press flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
            >
              <Keyboard className="h-3.5 w-3.5" />
              <span>Keyboard shortcuts</span>
            </button>
            <button
              type="button"
              onClick={onOpenFolder}
              className="btn-press flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Open C:\Automation</span>
            </button>
            <button
              type="button"
              onClick={onCleanup}
              className="btn-press flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clean up processes</span>
            </button>
            <button
              type="button"
              onClick={onReplayOnboarding}
              className="btn-press flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Replay setup wizard</span>
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
