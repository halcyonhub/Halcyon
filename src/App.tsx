import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  LayoutGrid,
  Workflow,
  Settings as SettingsIcon,
  Check,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Info,
  Search,
  History,
  ArrowDownCircle,
  FolderOpen,
  AlertCircle,
  ChevronDown,
  Trash2,
} from "lucide-react";
import { Toaster, toast } from "sonner";
import { Titlebar } from "./components/Titlebar";
import { Onboarding } from "./components/Onboarding";
import { HalcyonLogo } from "./components/HalcyonLogo";
import { gameIdToWidgetId } from "./components/OverviewWidgets";
import {
  DEFAULT_OVERVIEW_WIDGETS,
  GameDetailView,
  OverviewView,
  SettingsView,
  type OverviewWidgetInstance,
  type ThemePreference,
} from "./components/HubViews";
import {
  clampWidget,
  dedupeGridWidgets,
  resolveGridCollisions,
} from "./lib/overviewGrid";
import { RoutinesView } from "./components/RoutinesView";
import { PowerCountdownModal } from "./components/PowerCountdownModal";
import { GlobalContextMenu } from "./components/ContextMenu";
import {
  NotificationTray,
  type AppNotification,
  type NotificationKind,
} from "./components/NotificationTray";
import { ShortcutsModal } from "./components/ShortcutsModal";
import {
  DEFAULT_APP_PREFERENCES,
  VisualPrefsContext,
  resolveVisualPrefs,
  type AppPreferences,
  type WindowSizePreset,
} from "./lib/preferences";
import {
  getDefaultShortcuts,
  loadShortcuts,
  matchesShortcut,
  saveShortcuts,
  type ShortcutBinding,
  type ShortcutId,
  type ShortcutMap,
} from "./lib/shortcuts";
import {
  HistoryView,
  UpdatesView,
} from "./components/SystemViews";
import { ComingSoonView } from "./components/ComingSoonView";
import { CommandPalette, type CommandPage } from "./components/CommandPalette";
import { ImageLightbox, type LightboxItem } from "./components/ImageLightbox";
import { LiveRunDrawer } from "./components/LiveRunDrawer";
import { LogViewerModal } from "./components/LogViewerModal";
import { ThinkingOrb } from "./components/ThinkingOrb";
import { DitherTexture, SidebarPillDither } from "./components/DitherTexture";
import { GameHoverCard, type HoveredSidebarGame } from "./components/GameHoverCard";
import { TooltipLayer } from "./components/TooltipLayer";
import {
  captureDesktopScreenBase64,
  checkBotUpdates,
  checkHalcyonUpdate,
  claimEndfieldAttendance,
  claimHoyolabCheckin,
  cleanupProcesses,
  clearDiscordRpc,
  DISCORD_RPC_APPS,
  DISCORD_RPC_GAME_ASSETS,
  disconnectArknights,
  disconnectEndfield,
  disconnectHoyolab,
  disconnectNikke,
  fetchArknightsNotes,
  fetchEndfieldNotes,
  fetchHoyolabEndgame,
  fetchHoyolabNotes,
  fetchNikkeNotes,
  getActiveRoutine,
  getArknightsStatus,
  getAutostartStatus,
  getEndfieldStatus,
  getHoyolabCheckinStatus,
  getHoyolabStatus,
  getNikkeStatus,
  getPitySummary,
  getRunHistory,
  getRunnerStatus,
  getSchedule,
  getUiState,
  isTauriEnv,
  launchGame,
  listRoutines,
  listScreenshots,
  onPowerCountdown,
  onRoutineNodeState,
  onRoutineState,
  onRunnerLog,
  onRunnerState,
  openAutomationFolder,
  readBotLog,
  readRunLog,
  recoverInterruptedOverrides,
  runDailies,
  runRoutine,
  saveArknightsToken,
  saveEndfieldToken,
  saveHoyolabCookie,
  saveNikkeCookie,
  saveUiState,
  scanEnvironment,
  sendArknightsEmailCode,
  sendEndgameAlert,
  sendStaminaAlert,
  setAutostart,
  setDiscordRpc,
  setEndfieldAccount,
  setHoyolabAccount,
  setMinimizeToTray,
  setProcessLowPriority,
  setWindowSizePreset,
  stopDailies,
  stopRoutine,
  syncPityFromWebcache,
  verifyArknightsEmailCode,
  type ArknightsNotesResponse,
  type ArknightsStatus,
  type AutostartStatus,
  type BotUpdateInfo,
  type EndfieldNotesResponse,
  type EndfieldStatus,
  type EndgameSummaryResponse,
  type EnvironmentScan,
  type GamePitySummary,
  type HalcyonUpdateInfo,
  type HoyolabCheckinStatus,
  type HoyolabNotesResponse,
  type HoyolabStatus,
  type NikkeNotesResponse,
  type NikkeStatus,
  type NodeStateEvent,
  type PowerCountdownEvent,
  type RoutineDocument,
  type RunHistoryResponse,
  type RunRecord,
  type RunnerLogEvent,
  type ScheduleInfo,
  type ScreenshotEntry,
} from "./lib/tauri";
import {
  COMING_SOON_GAMES,
  COMING_SOON_LIST,
  GAMES,
  GAME_LIST,
  cn,
  type ComingSoonGameId,
  type GameId,
} from "./lib/utils";

const STORAGE_ONBOARDED = "halcyon.onboarded.v1";
const STORAGE_GAMES = "halcyon.games.v1";
const STORAGE_ENDFIELD_MIGRATED = "halcyon.endfield.migrated.v1";
const STORAGE_AK_NIKKE_MIGRATED = "halcyon.ak_nikke.migrated.v1";
const STORAGE_WIDGETS = "halcyon.overview.grid.v4";
const STORAGE_THEME = "halcyon.theme.v1";
const STORAGE_COLLAPSED = "halcyon.sidebar.collapsed.v1";
const STORAGE_SIDEBAR_OPEN = "halcyon.sidebar.open.v1";
const STORAGE_STATUS_COLLAPSED = "halcyon.statusCard.collapsed.v1";
const STORAGE_PREFS = "halcyon.prefs.v1";

function loadPrefs(): AppPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_PREFS);
    if (raw) {
      return {
        ...DEFAULT_APP_PREFERENCES,
        ...(JSON.parse(raw) as Partial<AppPreferences>),
      };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_APP_PREFERENCES };
}

function loadEnabledGames(): GameId[] {
  try {
    const raw = localStorage.getItem(STORAGE_GAMES);
    if (raw) {
      const parsed = JSON.parse(raw) as GameId[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        let next = [...parsed];
        let changed = false;
        if (!localStorage.getItem(STORAGE_ENDFIELD_MIGRATED)) {
          localStorage.setItem(STORAGE_ENDFIELD_MIGRATED, "1");
          if (!next.includes("Endfield")) {
            next.push("Endfield");
            changed = true;
          }
        }
        if (!localStorage.getItem(STORAGE_AK_NIKKE_MIGRATED)) {
          localStorage.setItem(STORAGE_AK_NIKKE_MIGRATED, "1");
          if (!next.includes("Arknights")) {
            next.push("Arknights");
            changed = true;
          }
          if (!next.includes("Nikke")) {
            next.push("Nikke");
            changed = true;
          }
        }
        if (changed) {
          localStorage.setItem(STORAGE_GAMES, JSON.stringify(next));
        }
        return next;
      }
    }
  } catch {
    // ignore
  }
  return [
    "GenshinImpact",
    "StarRail",
    "ZenlessZoneZero",
    "Endfield",
    "Arknights",
    "Nikke",
  ];
}

function normalizeGridWidgets(list: unknown): OverviewWidgetInstance[] {
  if (!Array.isArray(list)) return DEFAULT_OVERVIEW_WIDGETS;
  const valid: OverviewWidgetInstance[] = [];
  for (const item of list) {
    if (
      item &&
      typeof item === "object" &&
      typeof (item as OverviewWidgetInstance).id === "string" &&
      typeof (item as OverviewWidgetInstance).x === "number" &&
      typeof (item as OverviewWidgetInstance).y === "number" &&
      typeof (item as OverviewWidgetInstance).w === "number" &&
      typeof (item as OverviewWidgetInstance).h === "number"
    ) {
      valid.push(clampWidget(item as OverviewWidgetInstance));
    }
  }
  if (valid.length === 0) return DEFAULT_OVERVIEW_WIDGETS;
  return resolveGridCollisions(dedupeGridWidgets(valid));
}

function loadOverviewWidgets(): OverviewWidgetInstance[] {
  try {
    const raw = localStorage.getItem(STORAGE_WIDGETS);
    if (raw) {
      return normalizeGridWidgets(JSON.parse(raw));
    }
  } catch {
    // ignore
  }
  return DEFAULT_OVERVIEW_WIDGETS;
}

function loadCollapsedGroups(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(STORAGE_COLLAPSED);
    if (raw) return JSON.parse(raw) as Record<string, boolean>;
  } catch {
    // ignore
  }
  return {};
}

function loadTheme(): ThemePreference {
  const saved = localStorage.getItem(STORAGE_THEME);
  if (saved === "dark" || saved === "light" || saved === "system") return saved;
  return "dark";
}

function isSameLocalDay(iso?: string | null): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function computeNextScheduleLabel(schedule: ScheduleInfo | null): string {
  if (!schedule) return "Checking schedule...";
  if (schedule.mode === "manual") return "Manual runs only";
  if (schedule.mode === "logon") return "Runs at sign-in";
  const [hh, mm] = (schedule.time || "04:00").split(":").map(Number);
  if (Number.isNaN(hh) || Number.isNaN(mm)) return `Daily at ${schedule.time}`;
  const now = new Date();
  const next = new Date(now);
  next.setHours(hh, mm, 0, 0);
  if (next.getTime() <= now.getTime()) {
    next.setDate(next.getDate() + 1);
  }
  const diffMin = Math.max(1, Math.round((next.getTime() - now.getTime()) / 60000));
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  return `Next · ${schedule.time} (in ${h}h ${m}m)`;
}

function isComingSoonPage(p: CommandPage): p is ComingSoonGameId {
  return p in COMING_SOON_GAMES;
}

export default function App() {
  const [theme, setTheme] = useState<ThemePreference>(loadTheme);
  const [resolvedTheme, setResolvedTheme] = useState<"dark" | "light">("dark");
  const [onboarded, setOnboarded] = useState<boolean>(
    () => !isTauriEnv() || localStorage.getItem(STORAGE_ONBOARDED) === "true"
  );
  const [dashboardArrive, setDashboardArrive] = useState(false);
  const [bootVeil, setBootVeil] = useState<"visible" | "fading" | "hidden">(() => {
    if (!isTauriEnv()) return "hidden";
    const isOnb = localStorage.getItem(STORAGE_ONBOARDED) === "true";
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const savedPrefs = loadPrefs();
    return isOnb && !reduced && savedPrefs.enableAnimations && !savedPrefs.lowPerformanceMode
      ? "visible"
      : "hidden";
  });
  const bootMountedAtRef = useRef<number>(Date.now());
  const triggerDashboardArrive = useCallback(() => {
    setDashboardArrive(true);
    window.setTimeout(() => setDashboardArrive(false), 950);
  }, []);
  const [enabledGames, setEnabledGames] = useState<GameId[]>(loadEnabledGames);
  const [overviewWidgets, setOverviewWidgets] =
    useState<OverviewWidgetInstance[]>(loadOverviewWidgets);

  // Auto-heal legacy { id, span } widget objects preserved across Vite HMR
  useEffect(() => {
    const needsHeal = overviewWidgets.some(
      (w) =>
        typeof w?.x !== "number" ||
        typeof w?.y !== "number" ||
        typeof w?.w !== "number" ||
        typeof w?.h !== "number" ||
        Number.isNaN(w.x) ||
        Number.isNaN(w.y) ||
        Number.isNaN(w.w) ||
        Number.isNaN(w.h)
    );
    if (needsHeal) {
      const fresh = loadOverviewWidgets();
      setOverviewWidgets(fresh);
    }
  }, [overviewWidgets]);
  const [collapsedGroups, setCollapsedGroups] =
    useState<Record<string, boolean>>(loadCollapsedGroups);
  const [statusCollapsed, setStatusCollapsed] = useState<boolean>(
    () => localStorage.getItem(STORAGE_STATUS_COLLAPSED) === "true"
  );
  const [prefs, setPrefs] = useState<AppPreferences>(loadPrefs);
  const [activeRunGame, setActiveRunGame] = useState<string | null>(null);
  const effectiveVisualPrefs = useMemo(
    () => resolveVisualPrefs(prefs, activeRunGame !== null),
    [prefs, activeRunGame]
  );
  const notifyOnFinishRef = useRef(prefs.notifyOnFinish);
  notifyOnFinishRef.current = prefs.notifyOnFinish;
  const notifDeliveryRef = useRef(prefs.notificationDelivery);
  notifDeliveryRef.current = prefs.notificationDelivery;

  const [routines, setRoutines] = useState<RoutineDocument[]>([]);
  const [activeRoutineId, setActiveRoutineId] = useState<string | null>(null);
  const [liveNodeStates, setLiveNodeStates] = useState<
    Record<string, NodeStateEvent>
  >({});
  const [powerCountdown, setPowerCountdown] =
    useState<PowerCountdownEvent | null>(null);

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [shortcuts, setShortcuts] = useState<ShortcutMap>(loadShortcuts);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const pushNotification = useCallback(
    (
      title: string,
      kind: NotificationKind = "info",
      detail?: string,
      forceToast = false
    ) => {
      const entry: AppNotification = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title,
        detail,
        kind,
        timestamp: new Date().toISOString(),
        read: false,
      };
      setNotifications((prev) => [entry, ...prev].slice(0, 50));

      if (notifDeliveryRef.current === "toast" || forceToast) {
        if (kind === "success") toast.success(title);
        else if (kind === "error") toast.error(title);
        else if (kind === "warning") toast.warning(title);
        else toast.message(title);
      }
    },
    []
  );

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(
    () => localStorage.getItem(STORAGE_SIDEBAR_OPEN) !== "false"
  );
  const sidebarBeforeSettingsRef = useRef<boolean | null>(null);
  const [navState, setNavState] = useState<{
    stack: CommandPage[];
    index: number;
  }>({ stack: ["overview"], index: 0 });
  const page = navState.stack[navState.index] ?? "overview";
  const prevPageRef = useRef<CommandPage>(page);
  const canGoBack = navState.index > 0;
  const canGoForward = navState.index < navState.stack.length - 1;

  // Auto-collapse main sidebar when opening Settings so Settings' own category sidebar has full breathing room,
  // and restore it automatically when navigating away.
  useEffect(() => {
    const prev = prevPageRef.current;
    prevPageRef.current = page;
    if (page === "settings" && prev !== "settings") {
      setSidebarOpen((currentlyOpen) => {
        sidebarBeforeSettingsRef.current = currentlyOpen;
        return false;
      });
    } else if (prev === "settings" && page !== "settings") {
      const restore = sidebarBeforeSettingsRef.current;
      sidebarBeforeSettingsRef.current = null;
      if (restore === true) {
        setSidebarOpen(true);
      }
    }
  }, [page]);

  const setPage = useCallback((next: CommandPage) => {
    setNavState((prev) => {
      const current = prev.stack[prev.index];
      if (current === next) return prev;
      const trimmed = prev.stack.slice(0, prev.index + 1);
      const updated = [...trimmed, next].slice(-40);
      return { stack: updated, index: updated.length - 1 };
    });
  }, []);

  const handleGoBack = useCallback(() => {
    setNavState((prev) =>
      prev.index > 0 ? { ...prev, index: prev.index - 1 } : prev
    );
  }, []);

  const handleGoForward = useCallback(() => {
    setNavState((prev) =>
      prev.index < prev.stack.length - 1
        ? { ...prev, index: prev.index + 1 }
        : prev
    );
  }, []);

  const handleToggleSidebar = useCallback(() => {
    sidebarBeforeSettingsRef.current = null;
    setSidebarOpen((prev) => {
      const next = !prev;
      localStorage.setItem(STORAGE_SIDEBAR_OPEN, String(next));
      return next;
    });
  }, []);

  const [cmdOpen, setCmdOpen] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);

  const [scan, setScan] = useState<EnvironmentScan | null>(null);
  const [history, setHistory] = useState<RunHistoryResponse>({
    latest: null,
    runs: [],
  });
  const [screenshots, setScreenshots] = useState<ScreenshotEntry[]>([]);
  const [schedule, setSchedule] = useState<ScheduleInfo | null>(null);
  const [autostart, setAutostartState] = useState<AutostartStatus | null>(null);
  const [hoyolabStatus, setHoyolabStatus] = useState<HoyolabStatus | null>(null);
  const [hoyolabNotes, setHoyolabNotes] = useState<HoyolabNotesResponse | null>(null);
  const [endgameSummary, setEndgameSummary] = useState<EndgameSummaryResponse | null>(null);
  const [endgameSyncing, setEndgameSyncing] = useState(false);
  const [hoyolabCheckin, setHoyolabCheckin] = useState<HoyolabCheckinStatus | null>(null);
  const [claimingCheckinGame, setClaimingCheckinGame] = useState<string | null>(null);
  const [hoyolabSyncing, setHoyolabSyncing] = useState(false);
  const [peekingScreen, setPeekingScreen] = useState(false);
  const [liveRunDrawerOpen, setLiveRunDrawerOpen] = useState(false);
  const [halcyonUpdate, setHalcyonUpdate] = useState<HalcyonUpdateInfo | null>(null);
  const [pitySummary, setPitySummary] = useState<GamePitySummary[]>([]);
  const [syncingPityGame, setSyncingPityGame] = useState<string | null>(null);
  const [endfieldStatus, setEndfieldStatus] = useState<EndfieldStatus | null>(null);
  const [endfieldNotes, setEndfieldNotes] = useState<EndfieldNotesResponse | null>(null);
  const [endfieldSyncing, setEndfieldSyncing] = useState(false);
  const [nikkeStatus, setNikkeStatus] = useState<NikkeStatus | null>(null);
  const [nikkeNotes, setNikkeNotes] = useState<NikkeNotesResponse | null>(null);
  const [nikkeSyncing, setNikkeSyncing] = useState(false);
  const [arknightsStatus, setArknightsStatus] = useState<ArknightsStatus | null>(null);
  const [arknightsNotes, setArknightsNotes] = useState<ArknightsNotesResponse | null>(null);
  const [arknightsSyncing, setArknightsSyncing] = useState(false);
  const uiStateHydratedRef = useRef(false);
  const [updates, setUpdates] = useState<BotUpdateInfo[] | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);

  const [logs, setLogs] = useState<RunnerLogEvent[]>([]);
  const [lightbox, setLightbox] = useState<{
    src: string;
    label: string;
    filePath?: string | null;
    items?: LightboxItem[];
    initialIndex?: number;
    isLiveScreen?: boolean;
  } | null>(null);
  const [logModal, setLogModal] = useState<{
    title: string;
    path: string;
    content: string;
    loading: boolean;
  } | null>(null);
  const [copiedLog, setCopiedLog] = useState(false);
  const [hoveredGame, setHoveredGame] = useState<HoveredSidebarGame | null>(null);
  const hoverOpenTimerRef = useRef<number | null>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);
  const sidebarNavRef = useRef<HTMLElement | null>(null);
  const sidebarItemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [sidebarPill, setSidebarPill] = useState<{
    top: number;
    height: number;
    visible: boolean;
  }>({ top: 0, height: 0, visible: false });

  const clearHoverTimers = () => {
    if (hoverOpenTimerRef.current !== null) {
      window.clearTimeout(hoverOpenTimerRef.current);
      hoverOpenTimerRef.current = null;
    }
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  };

  const handleSidebarGameEnter = (
    target: Omit<HoveredSidebarGame, "top">,
    el: HTMLElement
  ) => {
    clearHoverTimers();
    const rect = el.getBoundingClientRect();
    const next = { ...target, top: rect.top } as HoveredSidebarGame;
    // Instant switch when gliding between games; gentle 240ms delay on initial hover
    if (hoveredGame) {
      setHoveredGame(next);
    } else {
      hoverOpenTimerRef.current = window.setTimeout(() => {
        setHoveredGame(next);
        hoverOpenTimerRef.current = null;
      }, 240);
    }
  };

  const handleSidebarGameLeave = () => {
    clearHoverTimers();
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setHoveredGame(null);
      hoverCloseTimerRef.current = null;
    }, 80);
  };

  useEffect(() => clearHoverTimers, []);

  useLayoutEffect(() => {
    const updatePill = () => {
      const nav = sidebarNavRef.current;
      const btn = sidebarItemRefs.current[page];
      // Hide selection pill immediately if the active page's sidebar group is collapsed
      const isHubPage =
        page === "overview" ||
        page === "routines" ||
        page === "history";
      const isGamePage = page in GAMES;
      const isSoonPage = isComingSoonPage(page);
      const groupCollapsed =
        (isHubPage && Boolean(collapsedGroups.hub)) ||
        (isGamePage && Boolean(collapsedGroups.games)) ||
        (isSoonPage && Boolean(collapsedGroups.comingSoon));

      if (!nav || !btn || !sidebarOpen || groupCollapsed) {
        setSidebarPill((p) => (p.visible ? { ...p, visible: false } : p));
        return;
      }
      const btnRect = btn.getBoundingClientRect();
      if (btnRect.height < 4) {
        setSidebarPill((p) => (p.visible ? { ...p, visible: false } : p));
        return;
      }
      const navRect = nav.getBoundingClientRect();
      setSidebarPill({
        top: btnRect.top - navRect.top,
        height: btnRect.height,
        visible: true,
      });
    };

    updatePill();
    // Re-measure after collapsible-grid transition settles if a group was toggled
    const t = window.setTimeout(updatePill, 240);
    return () => window.clearTimeout(t);
  }, [page, sidebarOpen, collapsedGroups, enabledGames, onboarded]);

  const hasMountedThemeRef = useRef(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const next: "dark" | "light" =
        theme === "system" ? (mq.matches ? "dark" : "light") : theme;
      const root = document.documentElement;
      const prev = root.dataset.theme;
      const shouldAnimateTheme =
        hasMountedThemeRef.current &&
        prev !== next &&
        root.dataset.reduceMotion !== "true" &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      const commit = () => {
        setResolvedTheme(next);
        root.dataset.theme = next;
      };

      if (shouldAnimateTheme) {
        const docWithVT = document as Document & {
          startViewTransition?: (cb: () => void) => unknown;
        };
        if (typeof docWithVT.startViewTransition === "function") {
          docWithVT.startViewTransition(commit);
        } else {
          root.dataset.themeTransitioning = "true";
          commit();
          window.setTimeout(() => {
            delete root.dataset.themeTransitioning;
          }, 290);
        }
      } else {
        commit();
      }
      hasMountedThemeRef.current = true;
    };
    apply();
    localStorage.setItem(STORAGE_THEME, theme);
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    if (!effectiveVisualPrefs.enableAnimations) {
      root.dataset.reduceMotion = "true";
    } else {
      delete root.dataset.reduceMotion;
    }
    if (!effectiveVisualPrefs.enableBackdropBlur) {
      root.dataset.noBlur = "true";
    } else {
      delete root.dataset.noBlur;
    }
  }, [effectiveVisualPrefs.enableAnimations, effectiveVisualPrefs.enableBackdropBlur]);

  useEffect(() => {
    setMinimizeToTray(prefs.minimizeToTrayOnClose).catch(() => {});
  }, [prefs.minimizeToTrayOnClose]);

  // Apply persisted window size preset on initial mount
  useEffect(() => {
    if (prefs.windowSize === "small") {
      setWindowSizePreset("small", true).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lower process priority when a game/routine is running (if enabled)
  useEffect(() => {
    setProcessLowPriority(
      prefs.lowerResourceUsageDuringRun && activeRunGame !== null
    ).catch(() => {});
  }, [prefs.lowerResourceUsageDuringRun, activeRunGame]);

  // Resolve the currently executing game (direct run or active game node inside a routine)
  const activeRpcGameId = useMemo<GameId | null>(() => {
    if (activeRunGame && activeRunGame in GAMES) {
      return activeRunGame as GameId;
    }
    if (activeRoutineId) {
      const routine = routines.find((r) => r.id === activeRoutineId);
      if (routine) {
        for (const node of routine.nodes) {
          const st = liveNodeStates[`${activeRoutineId}:${node.id}`];
          if (st?.status === "running" && node.type === "game") {
            const g = node.data?.gameId ?? node.data?.game;
            if (typeof g === "string" && g in GAMES) {
              return g as GameId;
            }
          }
        }
      }
    }
    return null;
  }, [activeRunGame, activeRoutineId, routines, liveNodeStates]);

  // Discord Rich Presence sync (supports all 6 games + per-game custom App IDs + auto-reconnect)
  useEffect(() => {
    if (!prefs.discordRpcEnabled) {
      clearDiscordRpc().catch(() => {});
      return;
    }

    const customOverride = /^\d{17,20}$/.test(prefs.discordRpcClientId.trim())
      ? prefs.discordRpcClientId.trim()
      : "";

    const syncRpc = () => {
      if (activeRpcGameId && prefs.discordRpcShowGame) {
        const meta = GAMES[activeRpcGameId];
        const perGameCustom = prefs.discordRpcGameClientIds?.[activeRpcGameId]?.trim() ?? "";
        const validPerGame = /^\d{17,20}$/.test(perGameCustom) ? perGameCustom : "";
        const resolvedClientId =
          validPerGame || customOverride || DISCORD_RPC_APPS[activeRpcGameId];
        const usesSharedHalcyonApp = resolvedClientId === DISCORD_RPC_APPS.Halcyon;
        setDiscordRpc({
          enabled: true,
          clientId: resolvedClientId,
          details: usesSharedHalcyonApp
            ? `${meta.name} · Automating dailies`
            : "Automating dailies",
          activityState: `${meta.botName} · Halcyon`,
          largeImage: usesSharedHalcyonApp
            ? "halcyon_logo"
            : DISCORD_RPC_GAME_ASSETS[activeRpcGameId],
          largeText: meta.name,
          smallImage: "halcyon_logo",
          smallText: "Halcyon Automation Hub",
        }).catch(() => {});
      } else if (activeRunGame || activeRoutineId) {
        const activeRoutine = activeRoutineId
          ? routines.find((r) => r.id === activeRoutineId)
          : null;
        const label = activeRoutine
          ? activeRoutine.name
          : activeRunGame === "All"
          ? "All Dailies"
          : activeRunGame && activeRunGame in GAMES
          ? GAMES[activeRunGame as GameId].name
          : activeRunGame || "Dailies";
        setDiscordRpc({
          enabled: true,
          clientId: customOverride || DISCORD_RPC_APPS.Halcyon,
          details: prefs.discordRpcShowGame ? `Running ${label}` : "Automating dailies",
          activityState: "Managed by Halcyon",
          largeImage: "halcyon_logo",
          largeText: "Halcyon Automation Hub",
        }).catch(() => {});
      } else if (prefs.discordRpcShowIdle) {
        setDiscordRpc({
          enabled: true,
          clientId: customOverride || DISCORD_RPC_APPS.Halcyon,
          details: "Idle in Halcyon",
          activityState: "Ready for daily routines",
          largeImage: "halcyon_logo",
          largeText: "Halcyon Automation Hub",
        }).catch(() => {});
      } else {
        clearDiscordRpc().catch(() => {});
      }
    };

    syncRpc();
    const timer = window.setInterval(syncRpc, 20_000);
    return () => window.clearInterval(timer);
  }, [
    prefs.discordRpcEnabled,
    prefs.discordRpcShowGame,
    prefs.discordRpcShowIdle,
    prefs.discordRpcClientId,
    prefs.discordRpcGameClientIds,
    activeRunGame,
    activeRoutineId,
    activeRpcGameId,
    routines,
  ]);

  const handleChangeWindowSize = useCallback(
    async (preset: WindowSizePreset) => {
      handleChangePrefs({ windowSize: preset });
      try {
        await setWindowSizePreset(preset, true);
      } catch (err) {
        toast.error(typeof err === "string" ? err : "Could not resize window");
      }
    },
    []
  );

  const handleChangeShortcut = useCallback(
    (id: ShortcutId, binding: ShortcutBinding) => {
      setShortcuts((prev) => {
        const next = { ...prev, [id]: binding };
        saveShortcuts(next);
        return next;
      });
    },
    []
  );

  const handleResetShortcuts = useCallback(() => {
    const defs = getDefaultShortcuts();
    setShortcuts(defs);
    saveShortcuts(defs);
    toast.message("Reset keyboard shortcuts to defaults");
  }, []);

  const handleToggleTheme = () => {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  };

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      localStorage.setItem(STORAGE_COLLAPSED, JSON.stringify(next));
      return next;
    });
  };

  const toggleStatusCollapsed = () => {
    setStatusCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem(STORAGE_STATUS_COLLAPSED, String(next));
      return next;
    });
  };

  const handleChangePrefs = (patch: Partial<AppPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(STORAGE_PREFS, JSON.stringify(next));
      return next;
    });
  };

  const handleChangeWidgets = (next: OverviewWidgetInstance[]) => {
    const clean = resolveGridCollisions(dedupeGridWidgets(next));
    setOverviewWidgets(clean);
    localStorage.setItem(STORAGE_WIDGETS, JSON.stringify(clean));
  };

  const refreshEndgameSummary = useCallback(async () => {
    setEndgameSyncing(true);
    try {
      const eg = await fetchHoyolabEndgame();
      setEndgameSummary(eg);
    } catch {
      // ignore endgame fetch errors
    } finally {
      setEndgameSyncing(false);
    }
  }, []);

  const refreshHoyolabCheckin = useCallback(async () => {
    try {
      const ci = await getHoyolabCheckinStatus();
      setHoyolabCheckin(ci);
    } catch {
      // ignore check-in status fetch errors
    }
  }, []);

  const refreshHoyolabNotes = useCallback(async (silent = true) => {
    setHoyolabSyncing(true);
    try {
      const [res, ci, eg] = await Promise.all([
        fetchHoyolabNotes(),
        getHoyolabCheckinStatus().catch(() => null),
        fetchHoyolabEndgame().catch(() => null),
      ]);
      setHoyolabNotes(res);
      if (ci) setHoyolabCheckin(ci);
      if (eg) setEndgameSummary(eg);
      if (res.error && !silent) {
        toast.error(res.error);
      } else if (!silent && res.connected) {
        toast.success("Synced HoYoLAB Real-Time Notes");
      }
    } catch (err) {
      if (!silent) {
        toast.error(typeof err === "string" ? err : "Could not sync HoYoLAB notes");
      }
    } finally {
      setHoyolabSyncing(false);
    }
  }, []);

  const refreshEndfieldNotes = useCallback(async (silent = true) => {
    setEndfieldSyncing(true);
    try {
      const res = await fetchEndfieldNotes();
      setEndfieldNotes(res);
      if (res.error && !silent) {
        toast.error(res.error);
      } else if (!silent && res.connected) {
        toast.success("Synced SKPort Endfield Notes");
      }
    } catch (err) {
      if (!silent) {
        toast.error(typeof err === "string" ? err : "Could not sync Endfield notes");
      }
    } finally {
      setEndfieldSyncing(false);
    }
  }, []);

  const refreshNikkeNotes = useCallback(async (silent = true) => {
    setNikkeSyncing(true);
    try {
      const res = await fetchNikkeNotes();
      setNikkeNotes(res);
      if (res.error && !silent) {
        toast.error(res.error);
      } else if (!silent && res.connected) {
        toast.success("Synced BlaBlaLink NIKKE profile");
      }
    } catch (err) {
      if (!silent) {
        toast.error(typeof err === "string" ? err : "Could not sync BlaBlaLink notes");
      }
    } finally {
      setNikkeSyncing(false);
    }
  }, []);

  const refreshArknightsNotes = useCallback(async (silent = true) => {
    setArknightsSyncing(true);
    try {
      const res = await fetchArknightsNotes();
      setArknightsNotes(res);
      if (res.error && !silent) {
        toast.error(res.error);
      } else if (!silent && res.connected) {
        toast.success("Synced Arknights Sanity & Base profile");
      }
    } catch (err) {
      if (!silent) {
        toast.error(typeof err === "string" ? err : "Could not sync Arknights notes");
      }
    } finally {
      setArknightsSyncing(false);
    }
  }, []);

  // Cross-device UI state sync (Desktop <-> Phone over Tailscale via %APPDATA%\Halcyon\ui_state.json)
  useEffect(() => {
    let active = true;
    getUiState()
      .then((saved) => {
        if (!active) return;
        if (saved && typeof saved === "object") {
          if (Array.isArray(saved.widgets) && saved.widgets.length > 0) {
            const norm = normalizeGridWidgets(saved.widgets);
            setOverviewWidgets(norm);
            localStorage.setItem(STORAGE_WIDGETS, JSON.stringify(norm));
          }
          if (Array.isArray(saved.enabledGames) && saved.enabledGames.length > 0) {
            const g = saved.enabledGames as GameId[];
            setEnabledGames(g);
            localStorage.setItem(STORAGE_GAMES, JSON.stringify(g));
          }
          if (
            saved.theme === "dark" ||
            saved.theme === "light" ||
            saved.theme === "system"
          ) {
            setTheme(saved.theme);
            localStorage.setItem(STORAGE_THEME, saved.theme);
          }
          if (saved.prefs && typeof saved.prefs === "object") {
            const merged = {
              ...DEFAULT_APP_PREFERENCES,
              ...(saved.prefs as Partial<AppPreferences>),
            };
            setPrefs(merged);
            localStorage.setItem(STORAGE_PREFS, JSON.stringify(merged));
          }
          if (saved.collapsedGroups && typeof saved.collapsedGroups === "object") {
            const cg = saved.collapsedGroups as Record<string, boolean>;
            setCollapsedGroups(cg);
            localStorage.setItem(STORAGE_COLLAPSED, JSON.stringify(cg));
          }
          if (saved.shortcuts && typeof saved.shortcuts === "object") {
            const sc = {
              ...getDefaultShortcuts(),
              ...(saved.shortcuts as Partial<ShortcutMap>),
            };
            setShortcuts(sc);
            saveShortcuts(sc);
          }
        }
        uiStateHydratedRef.current = true;
      })
      .catch(() => {
        uiStateHydratedRef.current = true;
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!uiStateHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      saveUiState({
        widgets: overviewWidgets,
        enabledGames,
        theme,
        prefs,
        collapsedGroups,
        shortcuts,
      }).catch(() => {});
    }, 600);
    return () => window.clearTimeout(timer);
  }, [overviewWidgets, enabledGames, theme, prefs, collapsedGroups, shortcuts]);

  const refreshData = useCallback(async () => {
    try {
      const [
        env,
        hist,
        shots,
        sched,
        status,
        autoStatus,
        hoyoStatus,
        efStatus,
        nkStatus,
        akStatus,
        routineList,
        activeRout,
      ] = await Promise.all([
        scanEnvironment(),
        getRunHistory(),
        listScreenshots(),
        getSchedule(),
        getRunnerStatus(),
        getAutostartStatus(),
        getHoyolabStatus(),
        getEndfieldStatus(),
        getNikkeStatus(),
        getArknightsStatus(),
        listRoutines(),
        getActiveRoutine(),
      ]);
      setScan(env);
      setHistory(hist);
      setScreenshots(shots);
      setSchedule(sched);
      setActiveRunGame(status?.game ?? null);
      setAutostartState(autoStatus);
      setHoyolabStatus(hoyoStatus);
      setEndfieldStatus(efStatus);
      setNikkeStatus(nkStatus);
      setArknightsStatus(akStatus);
      setRoutines(routineList);
      setActiveRoutineId(activeRout?.routineId ?? null);
      getPitySummary()
        .then(setPitySummary)
        .catch(() => {});
      if (hoyoStatus.connected) {
        refreshHoyolabNotes(true);
      }
      if (efStatus.connected) {
        refreshEndfieldNotes(true);
      }
      if (nkStatus.connected) {
        refreshNikkeNotes(true);
      }
      if (akStatus.connected) {
        refreshArknightsNotes(true);
      }
    } finally {
      setInitialLoading(false);
    }
  }, [
    refreshHoyolabNotes,
    refreshEndfieldNotes,
    refreshNikkeNotes,
    refreshArknightsNotes,
  ]);

  const handleToggleAutostart = async (enabled: boolean) => {
    try {
      const updated = await setAutostart(enabled);
      setAutostartState(updated);
      toast.success(
        updated.enabled
          ? "Enabled elevated autostart at Windows sign-in"
          : "Disabled Windows autostart"
      );
    } catch (err) {
      toast.error(
        typeof err === "string"
          ? err
          : "Run Halcyon as administrator to change elevated autostart"
      );
    }
  };

  const handleConnectHoyolab = async (cookie: string) => {
    try {
      const st = await saveHoyolabCookie(cookie);
      setHoyolabStatus(st);
      toast.success(`Connected HoYoLAB (${st.accounts.length} game account${st.accounts.length === 1 ? "" : "s"})`);
      refreshHoyolabNotes(true);
    } catch (err) {
      toast.error(typeof err === "string" ? err : "Could not connect HoYoLAB");
      throw err;
    }
  };

  const handleSelectHoyolabAccount = async (game: GameId, uid: string) => {
    try {
      const st = await setHoyolabAccount(game, uid);
      setHoyolabStatus(st);
      toast.success(`Switched ${GAMES[game].shortName} account to UID ${uid}`);
      refreshHoyolabNotes(true);
    } catch (err) {
      toast.error(
        typeof err === "string" ? err : "Could not switch HoYoLAB account"
      );
    }
  };

  const handleLaunchGame = async (target: GameId) => {
    try {
      const msg = await launchGame(target);
      toast.success(msg);
    } catch (err) {
      toast.error(typeof err === "string" ? err : `Could not launch ${GAMES[target].name}`);
    }
  };

  const handleDisconnectHoyolab = async () => {
    try {
      await disconnectHoyolab();
      setHoyolabStatus({ connected: false, accounts: [], selected_uids: {} });
      setHoyolabNotes(null);
      setHoyolabCheckin(null);
      toast.message("Disconnected HoYoLAB");
    } catch (err) {
      toast.error(typeof err === "string" ? err : "Could not disconnect HoYoLAB");
    }
  };

  const handleConnectEndfield = async (token: string) => {
    try {
      const st = await saveEndfieldToken(token);
      setEndfieldStatus(st);
      toast.success(
        `Connected SKPort (${st.accounts.length} Endfield role${st.accounts.length === 1 ? "" : "s"})`
      );
      refreshEndfieldNotes(true);
    } catch (err) {
      toast.error(typeof err === "string" ? err : "Could not connect SKPort");
      throw err;
    }
  };

  const handleSelectEndfieldAccount = async (roleId: string) => {
    try {
      const st = await setEndfieldAccount(roleId);
      setEndfieldStatus(st);
      toast.success(`Switched Endfield role to UID ${roleId}`);
      refreshEndfieldNotes(true);
    } catch (err) {
      toast.error(typeof err === "string" ? err : "Could not switch Endfield role");
    }
  };

  const handleDisconnectEndfield = async () => {
    try {
      await disconnectEndfield();
      setEndfieldStatus({ connected: false, accounts: [], selected_role_id: null });
      setEndfieldNotes(null);
      toast.message("Disconnected SKPort");
    } catch (err) {
      toast.error(typeof err === "string" ? err : "Could not disconnect SKPort");
    }
  };

  const handleClaimHoyolabCheckin = async (
    game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero"
  ) => {
    setClaimingCheckinGame(game);
    try {
      const res = await claimHoyolabCheckin(game);
      if (res.already_claimed) {
        toast.message(`${GAMES[game].shortName}: ${res.message}`);
      } else {
        toast.success(`${GAMES[game].shortName}: ${res.message}`);
      }
      await refreshHoyolabCheckin();
    } catch (err) {
      toast.error(
        typeof err === "string"
          ? err
          : `${GAMES[game].shortName} check-in failed`
      );
    } finally {
      setClaimingCheckinGame(null);
    }
  };

  const handleClaimEndfieldAttendance = async () => {
    setClaimingCheckinGame("Endfield");
    try {
      const res = await claimEndfieldAttendance();
      if (res.already_claimed) {
        toast.message(res.message);
      } else {
        toast.success(res.message);
      }
      refreshEndfieldNotes(true);
    } catch (err) {
      toast.error(typeof err === "string" ? err : "SKPort daily check-in failed");
    } finally {
      setClaimingCheckinGame(null);
    }
  };

  const handleClaimAllCheckins = async () => {
    setClaimingCheckinGame("All");
    const claimed: string[] = [];
    const errors: string[] = [];
    try {
      const hoyoTargets: Array<{
        game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero";
        signed: boolean;
        present: boolean;
      }> = [
        {
          game: "GenshinImpact",
          present: Boolean(hoyolabCheckin?.connected && hoyolabCheckin.genshin),
          signed: Boolean(hoyolabCheckin?.genshin?.signed),
        },
        {
          game: "StarRail",
          present: Boolean(hoyolabCheckin?.connected && hoyolabCheckin.star_rail),
          signed: Boolean(hoyolabCheckin?.star_rail?.signed),
        },
        {
          game: "ZenlessZoneZero",
          present: Boolean(hoyolabCheckin?.connected && hoyolabCheckin.zzz),
          signed: Boolean(hoyolabCheckin?.zzz?.signed),
        },
      ];

      for (const t of hoyoTargets) {
        if (!t.present || t.signed) continue;
        try {
          await claimHoyolabCheckin(t.game);
          claimed.push(GAMES[t.game].shortName);
        } catch (err) {
          errors.push(
            `${GAMES[t.game].shortName}: ${typeof err === "string" ? err : "failed"}`
          );
        }
      }

      if (endfieldNotes?.connected && endfieldNotes.note && !endfieldNotes.note.attendance_done) {
        try {
          await claimEndfieldAttendance();
          claimed.push("Endfield");
        } catch (err) {
          errors.push(`Endfield: ${typeof err === "string" ? err : "failed"}`);
        }
      }

      if (claimed.length > 0) {
        toast.success(`Claimed daily web check-ins: ${claimed.join(", ")}`);
      } else if (errors.length === 0) {
        toast.message("All connected daily check-ins are already claimed today");
      }
      if (errors.length > 0) {
        toast.warning(errors[0]);
      }

      await Promise.all([
        hoyolabStatus?.connected ? refreshHoyolabCheckin() : Promise.resolve(),
        endfieldStatus?.connected ? refreshEndfieldNotes(true) : Promise.resolve(),
      ]);
    } finally {
      setClaimingCheckinGame(null);
    }
  };

  // Optional once-per-day auto-claim for connected HoYoLAB & SKPort web check-ins
  const autoClaimingRef = useRef(false);
  useEffect(() => {
    if (!prefs.autoClaimDailyCheckins || autoClaimingRef.current) return;
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
      2,
      "0"
    )}-${String(now.getDate()).padStart(2, "0")}`;
    if (localStorage.getItem("halcyon.autocheckin.date") === todayKey) return;

    const pendingHoyo: Array<"GenshinImpact" | "StarRail" | "ZenlessZoneZero"> = [];
    if (hoyolabCheckin?.connected) {
      if (hoyolabCheckin.genshin && !hoyolabCheckin.genshin.signed)
        pendingHoyo.push("GenshinImpact");
      if (hoyolabCheckin.star_rail && !hoyolabCheckin.star_rail.signed)
        pendingHoyo.push("StarRail");
      if (hoyolabCheckin.zzz && !hoyolabCheckin.zzz.signed)
        pendingHoyo.push("ZenlessZoneZero");
    }
    const pendingEndfield = Boolean(
      endfieldNotes?.connected &&
        endfieldNotes.note &&
        !endfieldNotes.note.attendance_done
    );

    if (pendingHoyo.length === 0 && !pendingEndfield) return;

    autoClaimingRef.current = true;
    localStorage.setItem("halcyon.autocheckin.date", todayKey);
    (async () => {
      const done: string[] = [];
      for (const g of pendingHoyo) {
        try {
          await claimHoyolabCheckin(g);
          done.push(GAMES[g].shortName);
        } catch {
          // ignore silent background failure
        }
      }
      if (pendingEndfield) {
        try {
          await claimEndfieldAttendance();
          done.push("Endfield");
        } catch {
          // ignore
        }
      }
      if (done.length > 0) {
        pushNotification(
          `Auto-claimed daily check-ins (${done.join(", ")})`,
          "success"
        );
        if (pendingHoyo.length > 0) await refreshHoyolabCheckin();
        if (pendingEndfield) refreshEndfieldNotes(true);
      }
      autoClaimingRef.current = false;
    })();
  }, [
    prefs.autoClaimDailyCheckins,
    hoyolabCheckin,
    endfieldNotes,
    pushNotification,
    refreshHoyolabCheckin,
    refreshEndfieldNotes,
  ]);

  // Stamina / Sanity Overcap Alert watcher (throttled once per cap cycle per game)
  const alertedCapMapRef = useRef<Record<string, boolean>>({});
  useEffect(() => {
    if (!prefs.staminaAlertsEnabled) return;
    const threshold = Math.max(50, Math.min(100, prefs.staminaAlertThresholdPct ?? 90));
    const resetBelow = Math.max(20, threshold - 10);

    const checks: Array<{
      id: GameId;
      resource: string;
      cur: number;
      max: number;
      recSec: number;
    }> = [];

    if (hoyolabNotes?.connected) {
      if (hoyolabNotes.genshin) {
        checks.push({
          id: "GenshinImpact",
          resource: "Original Resin",
          cur: hoyolabNotes.genshin.current_resin,
          max: hoyolabNotes.genshin.max_resin,
          recSec: hoyolabNotes.genshin.resin_recovery_time,
        });
      }
      if (hoyolabNotes.star_rail) {
        checks.push({
          id: "StarRail",
          resource: "Trailblaze Power",
          cur: hoyolabNotes.star_rail.current_stamina,
          max: hoyolabNotes.star_rail.max_stamina,
          recSec: hoyolabNotes.star_rail.stamina_recover_time,
        });
      }
      if (hoyolabNotes.zzz) {
        checks.push({
          id: "ZenlessZoneZero",
          resource: "Battery Charge",
          cur: hoyolabNotes.zzz.energy_current,
          max: hoyolabNotes.zzz.energy_max,
          recSec: hoyolabNotes.zzz.energy_restore_sec,
        });
      }
    }
    if (endfieldNotes?.connected && endfieldNotes.note) {
      checks.push({
        id: "Endfield",
        resource: "Sanity",
        cur: endfieldNotes.note.current_sanity,
        max: endfieldNotes.note.max_sanity,
        recSec: endfieldNotes.note.sanity_recovery_sec,
      });
    }
    if (arknightsNotes?.connected && arknightsNotes.note) {
      checks.push({
        id: "Arknights",
        resource: "Sanity",
        cur: arknightsNotes.note.current_ap,
        max: arknightsNotes.note.max_ap,
        recSec: arknightsNotes.note.ap_recovery_sec,
      });
    }

    for (const c of checks) {
      if (c.max <= 0) continue;
      const pct = (c.cur / c.max) * 100;
      if (pct < resetBelow) {
        alertedCapMapRef.current[c.id] = false;
        continue;
      }
      if (pct >= threshold && !alertedCapMapRef.current[c.id]) {
        alertedCapMapRef.current[c.id] = true;
        const name = GAMES[c.id].shortName;
        pushNotification(
          `${name} ${c.resource} near cap (${c.cur}/${c.max})`,
          "warning",
          c.cur >= c.max ? "Stamina is full." : undefined,
          false
        );
        if (prefs.staminaAlertDiscord) {
          sendStaminaAlert({
            game: GAMES[c.id].name,
            resourceName: c.resource,
            current: c.cur,
            max: c.max,
            recoverySec: c.recSec,
          }).catch(() => {});
        }
      }
    }
  }, [
    prefs.staminaAlertsEnabled,
    prefs.staminaAlertThresholdPct,
    prefs.staminaAlertDiscord,
    hoyolabNotes,
    endfieldNotes,
    arknightsNotes,
    pushNotification,
  ]);

  const handleSyncPity = useCallback(
    async (game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero") => {
      setSyncingPityGame(game);
      try {
        const updated = await syncPityFromWebcache(game);
        setPitySummary((prev) => {
          const rest = prev.filter((p) => p.game !== game);
          return [...rest, updated];
        });
        toast.success(
          `Synced ${GAMES[game].shortName} pulls (${updated.total_pulls} tracked)`
        );
      } catch (err) {
        toast.error(
          typeof err === "string"
            ? err
            : `Could not sync ${GAMES[game].shortName} pity`
        );
      } finally {
        setSyncingPityGame(null);
      }
    },
    []
  );

  // Endgame Reset Reminder watcher (fires once per cycle per uncleared mode within threshold window)
  useEffect(() => {
    if (!prefs.endgameAlertsEnabled) return;
    const windowHours = Math.max(1, prefs.endgameAlertHours ?? 24);
    const nowSec = Math.floor(Date.now() / 1000);

    let alerted: Record<string, boolean> = {};
    try {
      const raw = localStorage.getItem("halcyon.endgameAlerted.v1");
      if (raw) alerted = JSON.parse(raw) as Record<string, boolean>;
    } catch {
      alerted = {};
    }

    const candidates = [...(endgameSummary?.modes ?? [])];
    if (
      arknightsNotes?.connected &&
      arknightsNotes.note &&
      (arknightsNotes.note.weekly_orundum_max ?? 0) > 0
    ) {
      const cur = arknightsNotes.note.weekly_orundum_current ?? 0;
      const max = arknightsNotes.note.weekly_orundum_max ?? 1800;
      const nowMs = Date.now();
      const offsetMs = -7 * 3600_000;
      const sNow = new Date(nowMs + offsetMs);
      const daysUntilMon = (8 - sNow.getUTCDay()) % 7;
      const target = new Date(
        Date.UTC(
          sNow.getUTCFullYear(),
          sNow.getUTCMonth(),
          sNow.getUTCDate() + daysUntilMon,
          4,
          0,
          0
        )
      );
      if (target.getTime() <= sNow.getTime()) {
        target.setUTCDate(target.getUTCDate() + 7);
      }
      candidates.push({
        id: "ak_annihilation",
        game: "Arknights",
        name: "Weekly Annihilation",
        progress: cur,
        max_progress: max,
        progress_label: `${cur} / ${max}`,
        detail: "Orundum weekly cap",
        end_time: Math.floor((target.getTime() - offsetMs) / 1000),
        cleared: cur >= max,
      });
    }

    let changed = false;
    for (const m of candidates) {
      if (m.cleared || !m.end_time || m.end_time <= nowSec) continue;
      const hoursLeft = Math.ceil((m.end_time - nowSec) / 3600);
      if (hoursLeft > windowHours) continue;
      const cycleKey = `${m.id}:${m.end_time}`;
      if (alerted[cycleKey]) continue;

      alerted[cycleKey] = true;
      changed = true;
      const gameName = GAMES[m.game]?.name ?? m.game;
      pushNotification(
        `${m.name} resets in ${hoursLeft}h (${m.progress_label})`,
        "warning",
        `${gameName} · ${m.detail}`,
        false
      );
      if (prefs.endgameAlertDiscord) {
        sendEndgameAlert({
          game: gameName,
          modeName: m.name,
          progressLabel: m.progress_label,
          hoursLeft,
        }).catch(() => {});
      }
    }

    if (changed) {
      try {
        localStorage.setItem("halcyon.endgameAlerted.v1", JSON.stringify(alerted));
      } catch {
        // ignore
      }
    }
  }, [
    prefs.endgameAlertsEnabled,
    prefs.endgameAlertHours,
    prefs.endgameAlertDiscord,
    endgameSummary,
    arknightsNotes,
    pushNotification,
  ]);

  const handlePeekScreen = useCallback(async () => {
    if (peekingScreen) return;
    setPeekingScreen(true);
    try {
      const src = await captureDesktopScreenBase64();
      const nowLabel = new Date().toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
        second: "2-digit",
      });
      setLightbox({
        src,
        label: "Live PC Screen",
        items: [{ src, label: "Live PC Screen", timestamp: `Captured ${nowLabel}` }],
        initialIndex: 0,
        isLiveScreen: true,
      });
    } catch (err) {
      toast.error(
        typeof err === "string" ? err : "Could not capture PC screen"
      );
    } finally {
      setPeekingScreen(false);
    }
  }, [peekingScreen]);

  const handleConnectNikke = async (cookie: string) => {
    try {
      const st = await saveNikkeCookie(cookie);
      setNikkeStatus(st);
      toast.success(
        `Connected BlaBlaLink${st.account?.nickname ? ` (${st.account.nickname})` : ""}`
      );
      refreshNikkeNotes(true);
    } catch (err) {
      toast.error(typeof err === "string" ? err : "Could not connect BlaBlaLink");
      throw err;
    }
  };

  const handleDisconnectNikke = async () => {
    try {
      await disconnectNikke();
      setNikkeStatus({ connected: false, account: null });
      setNikkeNotes(null);
      toast.message("Disconnected BlaBlaLink");
    } catch (err) {
      toast.error(typeof err === "string" ? err : "Could not disconnect BlaBlaLink");
    }
  };

  const handleSendArknightsCode = async (email: string, server: string) => {
    try {
      await sendArknightsEmailCode(email, server);
      toast.success(`Verification code sent to ${email}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
      throw err;
    }
  };

  const handleVerifyArknightsCode = async (
    email: string,
    code: string,
    server: string
  ) => {
    try {
      const st = await verifyArknightsEmailCode(email, code, server);
      setArknightsStatus(st);
      toast.success(
        `Connected Arknights${st.account?.nickname ? ` (${st.account.nickname})` : ""}`
      );
      refreshArknightsNotes(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
      throw err;
    }
  };

  const handleSaveArknightsToken = async (
    channelUid: string,
    token: string,
    server: string
  ) => {
    try {
      const st = await saveArknightsToken(channelUid, token, server);
      setArknightsStatus(st);
      toast.success(
        `Connected Arknights${st.account?.nickname ? ` (${st.account.nickname})` : ""}`
      );
      refreshArknightsNotes(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
      throw err;
    }
  };

  const handleDisconnectArknights = async () => {
    try {
      await disconnectArknights();
      setArknightsStatus({ connected: false, account: null });
      setArknightsNotes(null);
      toast.message("Disconnected Arknights");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  // Periodic gentle HoYoLAB sync every 15 minutes when connected
  useEffect(() => {
    if (!hoyolabStatus?.connected) return;
    const id = window.setInterval(() => {
      if (!document.hidden) {
        refreshHoyolabNotes(true);
      }
    }, 15 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [hoyolabStatus?.connected, refreshHoyolabNotes]);

  // Periodic gentle SKPort sync every 15 minutes when connected
  useEffect(() => {
    if (!endfieldStatus?.connected) return;
    const id = window.setInterval(() => {
      if (!document.hidden) {
        refreshEndfieldNotes(true);
      }
    }, 15 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [endfieldStatus?.connected, refreshEndfieldNotes]);

  // Periodic gentle BlaBlaLink sync every 15 minutes when connected
  useEffect(() => {
    if (!nikkeStatus?.connected) return;
    const id = window.setInterval(() => {
      if (!document.hidden) {
        refreshNikkeNotes(true);
      }
    }, 15 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [nikkeStatus?.connected, refreshNikkeNotes]);

  useEffect(() => {
    refreshData();
    // Crash-safe override recovery check on startup
    recoverInterruptedOverrides()
      .then((rep) => {
        if (rep.recovered) {
          pushNotification(
            rep.message || "Restored bot configs after an interrupted run.",
            "warning",
            "A previous routine did not finish cleanly; your original bot configuration files have been automatically restored.",
            true
          );
        }
      })
      .catch(() => {});
  }, [refreshData, pushNotification]);

  useEffect(() => {
    let unlistenLog: (() => void) | undefined;
    let unlistenState: (() => void) | undefined;
    let unlistenNode: (() => void) | undefined;
    let unlistenRoutine: (() => void) | undefined;
    let unlistenPower: (() => void) | undefined;

    onRunnerLog((ev) => {
      setLogs((prev) => [...prev.slice(-240), ev]);
    }).then((fn) => {
      unlistenLog = fn;
    });

    onRunnerState((ev) => {
      if (ev.running) {
        setActiveRunGame(ev.game ?? "All");
      } else {
        setActiveRunGame(null);
        if (
          ev.message &&
          notifyOnFinishRef.current &&
          !(ev.game && ev.game.startsWith("Routine:"))
        ) {
          pushNotification(
            ev.message,
            ev.exit_code === 0 ? "success" : "warning"
          );
        }
        getRunHistory().then(setHistory).catch(() => {});
        listScreenshots().then(setScreenshots).catch(() => {});
        scanEnvironment().then(setScan).catch(() => {});
      }
    }).then((fn) => {
      unlistenState = fn;
    });

    onRoutineNodeState((ev) => {
      setLiveNodeStates((prev) => ({
        ...prev,
        [`${ev.routineId}:${ev.nodeId}`]: ev,
      }));
    }).then((fn) => {
      unlistenNode = fn;
    });

    onRoutineState((ev) => {
      if (ev.running) {
        setActiveRoutineId(ev.routineId);
      } else {
        setActiveRoutineId(null);
        if (ev.message && notifyOnFinishRef.current) {
          pushNotification(
            ev.message,
            ev.hadFailure ? "warning" : "success",
            ev.hadFailure
              ? "One or more game steps failed; Sleep/Shutdown actions were automatically protected."
              : undefined
          );
        }
        getRunHistory().then(setHistory).catch(() => {});
        listScreenshots().then(setScreenshots).catch(() => {});
        scanEnvironment().then(setScan).catch(() => {});
      }
    }).then((fn) => {
      unlistenRoutine = fn;
    });

    onPowerCountdown((ev) => {
      setPowerCountdown(ev.active ? ev : null);
    }).then((fn) => {
      unlistenPower = fn;
    });

    return () => {
      unlistenLog?.();
      unlistenState?.();
      unlistenNode?.();
      unlistenRoutine?.();
      unlistenPower?.();
    };
  }, [pushNotification]);

  const handleCheckUpdates = useCallback(async () => {
    setCheckingUpdates(true);
    try {
      const [res, appUpd] = await Promise.all([
        checkBotUpdates(),
        checkHalcyonUpdate().catch(() => null),
      ]);
      setUpdates(res);
      if (appUpd) setHalcyonUpdate(appUpd);
    } catch (err) {
      toast.error(typeof err === "string" ? err : "Could not check for updates");
    } finally {
      setCheckingUpdates(false);
    }
  }, []);

  // Silent background check on launch if enabled so Titlebar pill appears automatically
  useEffect(() => {
    if (onboarded && prefs.checkUpdatesOnLaunch && updates === null && !checkingUpdates) {
      handleCheckUpdates();
    }
  }, [onboarded, prefs.checkUpdatesOnLaunch, updates, checkingUpdates, handleCheckUpdates]);

  useEffect(() => {
    if (page === "updates" && updates === null && !checkingUpdates) {
      handleCheckUpdates();
    }
  }, [page, updates, checkingUpdates, handleCheckUpdates]);

  const handleCompleteOnboarding = (selected: GameId[]) => {
    localStorage.setItem(STORAGE_ONBOARDED, "true");
    localStorage.setItem(STORAGE_GAMES, JSON.stringify(selected));
    const colsPerRow = selected.length === 1 ? 1 : selected.length === 2 ? 2 : 3;
    const perW = 6 / colsPerRow;
    const gameRows = Math.max(1, Math.ceil(selected.length / colsPerRow));
    const seededWidgets: OverviewWidgetInstance[] = [
      ...selected.map((g, i) => ({
        id: gameIdToWidgetId(g),
        x: (i % colsPerRow) * perW,
        y: Math.floor(i / colsPerRow),
        w: perW,
        h: 1,
      })),
      { id: "quick_routines", x: 0, y: gameRows, w: 3, h: 1 },
      { id: "reset_countdowns", x: 3, y: gameRows, w: 3, h: 1 },
      { id: "captures", x: 0, y: gameRows + 1, w: 6, h: 1 },
      { id: "recent_runs", x: 0, y: gameRows + 2, w: 6, h: 2 },
    ];
    localStorage.setItem(STORAGE_WIDGETS, JSON.stringify(seededWidgets));
    setEnabledGames(selected);
    setOverviewWidgets(seededWidgets);
    setOnboarded(true);
    setPage("overview");
    if (effectiveVisualPrefs.enableAnimations) {
      triggerDashboardArrive();
    }
    refreshData();
  };

  // Cold-launch boot veil: dissolves smoothly once initial scan settles (min 420ms, max 950ms)
  useEffect(() => {
    if (bootVeil !== "visible") return;
    const dismiss = () => {
      setBootVeil("fading");
      triggerDashboardArrive();
      window.setTimeout(() => setBootVeil("hidden"), 320);
    };
    const elapsed = Date.now() - bootMountedAtRef.current;
    if (!initialLoading) {
      const wait = Math.max(0, 420 - elapsed);
      const t = window.setTimeout(dismiss, wait);
      return () => window.clearTimeout(t);
    }
    const maxTimer = window.setTimeout(dismiss, Math.max(120, 950 - elapsed));
    return () => window.clearTimeout(maxTimer);
  }, [bootVeil, initialLoading, triggerDashboardArrive]);

  const handleReplayOnboarding = () => {
    setOnboarded(false);
  };

  const handleToggleGame = (id: GameId) => {
    setEnabledGames((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((g) => g !== id) : [...prev, id];
      if (next.length === 0) {
        toast.message("Keep at least one game enabled");
        return prev;
      }
      localStorage.setItem(STORAGE_GAMES, JSON.stringify(next));
      if (page === id && !next.includes(id)) {
        setPage("overview");
      }
      return next;
    });
  };

  const handleRun = async (target: "All" | GameId) => {
    setLogs([]);
    try {
      await runDailies(target);
      pushNotification(
        target === "All"
          ? "Started all dailies"
          : `Started ${GAMES[target].shortName} dailies`,
        "info"
      );
    } catch (err) {
      pushNotification(
        typeof err === "string" ? err : "Failed to start dailies",
        "error",
        undefined,
        true
      );
    }
  };

  const handleRunRoutine = useCallback(
    async (routineId: string) => {
      setLogs([]);
      try {
        const active = await runRoutine(routineId);
        setActiveRoutineId(active.routineId);
        pushNotification(`Started routine "${active.routineName}"`, "info");
      } catch (err) {
        pushNotification(
          typeof err === "string" ? err : "Failed to start routine",
          "error",
          undefined,
          true
        );
      }
    },
    [pushNotification]
  );

  const handleRunDefaultRoutine = useCallback(() => {
    const def = routines.find((r) => r.isDefault) ?? routines[0];
    if (def) {
      handleRunRoutine(def.id);
    } else {
      handleRun("All");
    }
  }, [routines, handleRunRoutine]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleStop = async () => {
    try {
      if (activeRoutineId) {
        await stopRoutine();
      } else {
        await stopDailies();
      }
      pushNotification("Stopped active run", "info");
    } catch (err) {
      pushNotification(
        typeof err === "string" ? err : "Failed to stop run",
        "error",
        undefined,
        true
      );
    }
  };

  const handleOpenNotifications = useCallback(() => {
    setNotifOpen((prev) => {
      const next = !prev;
      if (next) {
        setNotifications((list) => list.map((n) => ({ ...n, read: true })));
      }
      return next;
    });
  }, []);

  // Editable global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (shortcutsOpen) return;
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        handleGoBack();
        return;
      }
      if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        handleGoForward();
        return;
      }
      if (!prefs.shortcutsEnabled) return;

      const target = e.target as HTMLElement | null;
      const inInput = Boolean(
        target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.isContentEditable)
      );
      if (inInput && !matchesShortcut(e, shortcuts.commandPalette)) return;

      if (matchesShortcut(e, shortcuts.commandPalette)) {
        e.preventDefault();
        setCmdOpen((o) => !o);
      } else if (matchesShortcut(e, shortcuts.openShortcuts)) {
        e.preventDefault();
        setShortcutsOpen(true);
      } else if (matchesShortcut(e, shortcuts.toggleNotifications)) {
        e.preventDefault();
        handleOpenNotifications();
      } else if (matchesShortcut(e, shortcuts.toggleSidebar)) {
        e.preventDefault();
        handleToggleSidebar();
      } else if (matchesShortcut(e, shortcuts.refreshData)) {
        e.preventDefault();
        refreshData();
        toast.message("Refreshed dashboard data");
      } else if (matchesShortcut(e, shortcuts.goOverview)) {
        e.preventDefault();
        setPage("overview");
      } else if (matchesShortcut(e, shortcuts.goRoutines)) {
        e.preventDefault();
        setPage("routines");
      } else if (matchesShortcut(e, shortcuts.goHistory)) {
        e.preventDefault();
        setPage("history");
      } else if (matchesShortcut(e, shortcuts.goSettings)) {
        e.preventDefault();
        setPage("settings");
      } else if (matchesShortcut(e, shortcuts.openFolder)) {
        e.preventDefault();
        openAutomationFolder().catch(() => {});
      } else if (matchesShortcut(e, shortcuts.runDefaultRoutine)) {
        e.preventDefault();
        if (!activeRunGame) handleRunDefaultRoutine();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    shortcutsOpen,
    prefs.shortcutsEnabled,
    shortcuts,
    activeRunGame,
    handleGoBack,
    handleGoForward,
    handleToggleSidebar,
    handleOpenNotifications,
    handleRunDefaultRoutine,
    refreshData,
    setPage,
  ]);

  const handleCleanup = async () => {
    const id = toast.loading("Cleaning up leftover game processes...");
    try {
      await cleanupProcesses();
      toast.success("Cleanup complete", { id });
    } catch (err) {
      toast.error(typeof err === "string" ? err : "Cleanup failed", { id });
    }
  };

  const handleOpenFolder = async () => {
    try {
      await openAutomationFolder();
    } catch (err) {
      toast.error(typeof err === "string" ? err : "Could not open C:\\Automation");
    }
  };

  const handleViewRunLog = async (run: RunRecord) => {
    const title = `Run log · ${
      run.timestamp ? new Date(run.timestamp).toLocaleString() : "Recent run"
    }`;
    setCopiedLog(false);
    if (run.log_file) {
      setLogModal({ title, path: run.log_file, content: "", loading: true });
      try {
        const res = await readRunLog(run.log_file);
        setLogModal({ title, path: res.path, content: res.content, loading: false });
      } catch (err) {
        setLogModal({
          title,
          path: run.log_file,
          content: typeof err === "string" ? err : JSON.stringify(run, null, 2),
          loading: false,
        });
      }
    } else {
      setLogModal({
        title,
        path: "C:\\Automation\\logs",
        content: JSON.stringify(run, null, 2),
        loading: false,
      });
    }
  };

  const handleViewBotLog = async (gameId: GameId) => {
    const meta = GAMES[gameId];
    const title = `${meta.name} · ${meta.botName} log`;
    setCopiedLog(false);
    setLogModal({ title, path: "Loading...", content: "", loading: true });
    try {
      const res = await readBotLog(gameId);
      setLogModal({ title, path: res.path, content: res.content, loading: false });
    } catch (err) {
      setLogModal({
        title,
        path: "Not found",
        content: typeof err === "string" ? err : "Could not read bot log file.",
        loading: false,
      });
    }
  };

  const handleCopyLog = async () => {
    if (!logModal?.content) return;
    try {
      await navigator.clipboard.writeText(logModal.content);
      setCopiedLog(true);
      window.setTimeout(() => setCopiedLog(false), 1800);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  const todayStatusByGame = useMemo(() => {
    const map: Partial<Record<GameId, "success" | "failed">> = {};
    const allRuns = [
      ...(history.latest ? [history.latest] : []),
      ...history.runs,
    ];
    for (const run of allRuns) {
      if (!isSameLocalDay(run.timestamp)) continue;
      for (const res of run.results) {
        const id = res.game as GameId;
        if (!(id in GAMES) || map[id]) continue;
        map[id] = res.status === "success" ? "success" : "failed";
      }
    }
    return map;
  }, [history]);

  const latestRunByGame = useMemo(() => {
    const map: Partial<
      Record<GameId, { timestamp: string | null; result: RunRecord["results"][number] }>
    > = {};
    const allRuns = [
      ...(history.latest ? [history.latest] : []),
      ...history.runs,
    ];
    for (const run of allRuns) {
      for (const res of run.results) {
        const id = res.game as GameId;
        if (!(id in GAMES) || map[id]) continue;
        map[id] = { timestamp: run.timestamp, result: res };
      }
    }
    return map;
  }, [history]);

  const sidebarGames = GAME_LIST.filter((g) => enabledGames.includes(g.id));
  const completedTodayCount = sidebarGames.filter(
    (g) => todayStatusByGame[g.id] === "success"
  ).length;
  const progressPct =
    sidebarGames.length > 0
      ? Math.round((completedTodayCount / sidebarGames.length) * 100)
      : 0;
  const updatesCount = updates?.filter((u) => u.update_available).length ?? 0;

  return (
    <VisualPrefsContext.Provider value={effectiveVisualPrefs}>
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <Toaster
        theme={resolvedTheme}
        position="bottom-right"
        closeButton
        icons={{
          success: <CheckCircle2 className="h-4 w-4 text-[#82be90]" />,
          warning: <AlertTriangle className="h-4 w-4 text-[#d6b46a]" />,
          error: <XCircle className="h-4 w-4 text-[#eba5ad]" />,
          info: <Info className="h-4 w-4 text-[#7E97B8]" />,
        }}
        toastOptions={{
          style: {
            background: "var(--bg-surface)",
            border: "1px solid rgba(255, 248, 235, 0.08)",
            color: "var(--text-primary)",
          },
        }}
      />

      <Titlebar
        activeRunGame={activeRunGame}
        resolvedTheme={resolvedTheme}
        showThemeToggle={prefs.showThemeToggleInTitlebar}
        minimizeToTrayOnClose={prefs.minimizeToTrayOnClose}
        showNavControls={onboarded}
        minimalOverlay={!onboarded}
        animateArrive={onboarded && dashboardArrive}
        sidebarOpen={sidebarOpen}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        unreadNotifications={notifications.filter((n) => !n.read).length}
        notificationsOpen={notifOpen}
        onToggleNotifications={handleOpenNotifications}
        onToggleSidebar={() => {
          clearHoverTimers();
          setHoveredGame(null);
          handleToggleSidebar();
        }}
        onGoBack={handleGoBack}
        onGoForward={handleGoForward}
        onToggleTheme={handleToggleTheme}
        onPeekScreen={onboarded ? handlePeekScreen : undefined}
        peekingScreen={peekingScreen}
        onClickBrand={() => {
          if (onboarded) setPage("overview");
        }}
        onClickActivePill={() => {
          if (!onboarded) return;
          setLiveRunDrawerOpen(true);
        }}
      />

      {!onboarded ? (
        <Onboarding
          onComplete={handleCompleteOnboarding}
          onLogNotification={(title, kind, detail) =>
            pushNotification(title, kind, detail, false)
          }
        />
      ) : (
        <div className="flex flex-1 min-h-0">
          {/* Linear-style Left Sidebar: smoothly morphs between 232px full sidebar and 56px icon rail */}
          <aside
            className={cn(
              "sidebar-shell relative shrink-0 overflow-hidden border-r border-[var(--border-hairline)] bg-[var(--bg-sidebar)]",
              sidebarOpen ? "w-[232px]" : "w-[56px]",
              dashboardArrive ? "animate-sidebar-arrive" : ""
            )}
          >
            {/* Organic Ask-style dithered texture at the bottom of the sidebar */}
            <DitherTexture
              variant="sidebar"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-32 w-full"
            />

            {!sidebarOpen ? (
              /* Collapsed 56px Icon Rail */
              <div className="relative z-10 flex h-full w-[56px] flex-col items-center justify-between py-2.5">
                <div className="flex flex-col items-center gap-1.5 overflow-y-auto px-1">
                  <button
                    type="button"
                    onClick={() => setCmdOpen(true)}
                    title="Quick actions (Ctrl+K)"
                    aria-label="Quick actions"
                    className="btn-press group inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                  >
                    <Search className="h-4 w-4 transition-transform duration-200 ease-[var(--ease-out)] group-hover:scale-110" />
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenFolder}
                    title="Open C:\Automation folder"
                    aria-label="Open C:\Automation folder"
                    className="btn-press group mb-1 inline-flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                  >
                    <FolderOpen className="h-4 w-4 transition-transform duration-200 ease-[var(--ease-out)] group-hover:-rotate-6 group-hover:scale-105" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setPage("overview")}
                    title="Overview"
                    aria-label="Overview"
                    className={cn(
                      "btn-press group inline-flex h-9 w-9 items-center justify-center rounded-xl",
                      page === "overview"
                        ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                        : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    <LayoutGrid className="h-4 w-4 transition-transform duration-200 ease-[var(--ease-out)] group-hover:scale-110" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setPage("routines")}
                    title="Routines"
                    aria-label="Routines"
                    className={cn(
                      "btn-press group relative inline-flex h-9 w-9 items-center justify-center rounded-xl",
                      page === "routines"
                        ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                        : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    <Workflow className="h-4 w-4 transition-transform duration-200 ease-[var(--ease-out)] group-hover:scale-110" />
                    {activeRoutineId && (
                      <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#7E97B8]" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setPage("history")}
                    title="History"
                    aria-label="History"
                    className={cn(
                      "btn-press group inline-flex h-9 w-9 items-center justify-center rounded-xl",
                      page === "history"
                        ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                        : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    <History className="h-4 w-4 transition-transform duration-250 ease-[var(--ease-out)] group-hover:-rotate-45" />
                  </button>

                  <div className="my-1 h-px w-6 bg-[var(--border-hairline)]" />

                  {/* Active game monogram tiles */}
                  {sidebarGames.map((game) => {
                    const active = page === game.id;
                    const isRunningThis =
                      activeRunGame === game.id || activeRunGame === "All";
                    const todayStatus = todayStatusByGame[game.id];
                    const mono =
                      game.id === "GenshinImpact"
                        ? "GI"
                        : game.id === "StarRail"
                        ? "SR"
                        : game.id === "Endfield"
                        ? "EF"
                        : game.id === "Arknights"
                        ? "AK"
                        : game.id === "Nikke"
                        ? "NK"
                        : "ZZ";

                    return (
                      <button
                        key={game.id}
                        type="button"
                        onClick={() => {
                          clearHoverTimers();
                          setHoveredGame(null);
                          setPage(game.id);
                        }}
                        onMouseEnter={(e) =>
                          handleSidebarGameEnter(
                            { kind: "active", id: game.id },
                            e.currentTarget
                          )
                        }
                        onMouseLeave={handleSidebarGameLeave}
                        aria-label={game.name}
                        className={cn(
                          "btn-press group relative inline-flex h-9 w-9 items-center justify-center rounded-xl border text-[11px] font-semibold tracking-[-0.02em]",
                          active
                            ? "border-[var(--border-strong)] bg-[var(--bg-hover)] text-[var(--text-primary)]"
                            : "border-transparent text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                        )}
                      >
                        <span
                          className="font-mono-tech transition-transform duration-180 ease-[var(--ease-out)] group-hover:scale-105"
                          style={{ color: active || isRunningThis ? game.accent : undefined }}
                        >
                          {mono}
                        </span>
                        <span
                          className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor: isRunningThis
                              ? game.accent
                              : todayStatus === "success"
                              ? "#82be90"
                              : todayStatus === "failed"
                              ? "#d6b46a"
                              : game.accent,
                            opacity: active || isRunningThis || todayStatus ? 1 : 0.45,
                          }}
                        />
                      </button>
                    );
                  })}
                </div>

                {/* Bottom utility rail icons */}
                <div className="flex flex-col items-center gap-1 border-t border-[var(--border-subtle)] pt-2">
                  <button
                    type="button"
                    onClick={() => setPage("settings")}
                    title="Settings"
                    aria-label="Settings"
                    className={cn(
                      "btn-press group inline-flex h-9 w-9 items-center justify-center rounded-xl",
                      page === "settings"
                        ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                        : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    <SettingsIcon className="h-4 w-4 transition-transform duration-300 ease-[var(--ease-out)] group-hover:rotate-45" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setPage("updates")}
                    title={
                      updatesCount > 0
                        ? `Updates (${updatesCount} available)`
                        : "Updates"
                    }
                    aria-label="Updates"
                    className={cn(
                      "btn-press group relative inline-flex h-9 w-9 items-center justify-center rounded-xl",
                      page === "updates"
                        ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                        : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    <ArrowDownCircle className="h-4 w-4 transition-transform duration-200 ease-[var(--ease-out)] group-hover:translate-y-[1.5px]" />
                    {updatesCount > 0 && (
                      <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-[#d6b46a]" />
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={activeRunGame !== null}
                    onClick={handleCleanup}
                    title="Clean up leftover game & bot processes"
                    aria-label="Clean up leftover processes"
                    className="btn-press group inline-flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-35"
                  >
                    <Trash2 className="h-4 w-4 transition-transform duration-200 ease-[var(--ease-out)] group-hover:scale-105" />
                  </button>
                </div>
              </div>
            ) : (
            <div className="relative flex h-full w-[232px] flex-col justify-between px-2.5 py-2.5 overflow-hidden">

            <div className="relative z-10 flex flex-col min-h-0 overflow-y-auto pr-0.5">
              {/* Top Quick Action: Search + Open Automation Folder right beside it */}
              <div className="mb-3 flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCmdOpen(true)}
                  className="btn-press group flex h-8 flex-1 min-w-0 items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12px] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Search className="h-3.5 w-3.5 shrink-0 transition-transform duration-200 ease-[var(--ease-out)] group-hover:scale-110" />
                    <span className="truncate">Search...</span>
                  </span>
                  <kbd className="font-mono-tech shrink-0 rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--text-subtle)]">
                    Ctrl+K
                  </kbd>
                </button>
                <button
                  type="button"
                  onClick={handleOpenFolder}
                  title="Open C:\Automation folder"
                  aria-label="Open C:\Automation folder"
                  className="btn-press group inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                >
                  <FolderOpen className="h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-out)] group-hover:-rotate-6 group-hover:scale-105" />
                </button>
              </div>

              <nav ref={sidebarNavRef} className="relative space-y-3.5">
                {/* Gliding active selection highlight pill */}
                <span
                  aria-hidden="true"
                  style={{
                    transform: `translate3d(0, ${sidebarPill.top}px, 0)`,
                    height: `${sidebarPill.height}px`,
                    opacity: sidebarPill.visible ? 1 : 0,
                    transition:
                      "transform 230ms var(--ease-drawer), height 230ms var(--ease-drawer), opacity 160ms var(--ease-out)",
                  }}
                  className="pointer-events-none absolute inset-x-0 top-0 z-0 rounded-lg bg-[var(--bg-hover)]"
                />

                {/* Hub */}
                <div className="relative z-10">
                  <button
                    type="button"
                    onClick={() => toggleGroup("hub")}
                    className="group flex w-full items-center justify-between px-2.5 pb-1 text-[11px] font-medium text-[var(--text-subtle)] hover:text-[var(--text-secondary)]"
                  >
                    <span>Hub</span>
                    <ChevronDown
                      className={cn(
                        "h-3 w-3 transition-transform duration-200 ease-[var(--ease-out)]",
                        collapsedGroups.hub ? "-rotate-90" : ""
                      )}
                    />
                  </button>
                  <div className="collapsible-grid" data-open={!collapsedGroups.hub}>
                    <div className="space-y-0.5">
                      <button
                        ref={(el) => {
                          sidebarItemRefs.current["overview"] = el;
                        }}
                        type="button"
                        onClick={() => setPage("overview")}
                        className={cn(
                          "btn-press group flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px]",
                          page === "overview"
                            ? "text-[var(--text-primary)] font-medium"
                            : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/75 hover:text-[var(--text-primary)]"
                        )}
                      >
                        <span className="inline-flex w-4 shrink-0 items-center justify-center">
                          <LayoutGrid className="h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-out)] group-hover:scale-110" />
                        </span>
                        <span>Overview</span>
                      </button>

                      <button
                        ref={(el) => {
                          sidebarItemRefs.current["routines"] = el;
                        }}
                        type="button"
                        onClick={() => setPage("routines")}
                        className={cn(
                          "btn-press group flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[13px]",
                          page === "routines"
                            ? "text-[var(--text-primary)] font-medium"
                            : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/75 hover:text-[var(--text-primary)]"
                        )}
                      >
                        <span className="flex items-center gap-2">
                          <span className="inline-flex w-4 shrink-0 items-center justify-center">
                            <Workflow className="h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-out)] group-hover:scale-110" />
                          </span>
                          <span>Routines</span>
                        </span>
                        {activeRoutineId && (
                          <ThinkingOrb variant="braille" color="#7E97B8" />
                        )}
                      </button>

                      <button
                        ref={(el) => {
                          sidebarItemRefs.current["history"] = el;
                        }}
                        type="button"
                        onClick={() => setPage("history")}
                        className={cn(
                          "btn-press group flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px]",
                          page === "history"
                            ? "text-[var(--text-primary)] font-medium"
                            : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/75 hover:text-[var(--text-primary)]"
                        )}
                      >
                        <span className="inline-flex w-4 shrink-0 items-center justify-center">
                          <History className="h-3.5 w-3.5 transition-transform duration-250 ease-[var(--ease-out)] group-hover:-rotate-45" />
                        </span>
                        <span>History</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Games */}
                <div className="relative z-10">
                  <button
                    type="button"
                    onClick={() => toggleGroup("games")}
                    className="group flex w-full items-center justify-between px-2.5 pb-1 text-[11px] font-medium text-[var(--text-subtle)] hover:text-[var(--text-secondary)]"
                  >
                    <span>Games</span>
                    <ChevronDown
                      className={cn(
                        "h-3 w-3 transition-transform duration-200 ease-[var(--ease-out)]",
                        collapsedGroups.games ? "-rotate-90" : ""
                      )}
                    />
                  </button>
                  <div className="collapsible-grid" data-open={!collapsedGroups.games}>
                    <div className="space-y-0.5">
                      {sidebarGames.map((game) => {
                        const active = page === game.id;
                        const isRunningThis =
                          activeRunGame === game.id || activeRunGame === "All";
                        const todayStatus = todayStatusByGame[game.id];

                        return (
                          <button
                            key={game.id}
                            ref={(el) => {
                              sidebarItemRefs.current[game.id] = el;
                            }}
                            type="button"
                            onClick={() => {
                              clearHoverTimers();
                              setHoveredGame(null);
                              setPage(game.id);
                            }}
                            onMouseEnter={(e) =>
                              handleSidebarGameEnter(
                                { kind: "active", id: game.id },
                                e.currentTarget
                              )
                            }
                            onMouseLeave={handleSidebarGameLeave}
                            className={cn(
                              "btn-press relative overflow-hidden flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[13px]",
                              active
                                ? "text-[var(--text-primary)] font-medium"
                                : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/75 hover:text-[var(--text-primary)]"
                            )}
                          >
                            {active && (
                              <SidebarPillDither
                                gameId={game.id}
                                accent={game.accent}
                                className="pointer-events-none absolute inset-0 h-full w-full"
                              />
                            )}

                            <span className="relative z-10 flex items-center gap-2 truncate">
                              <span className="inline-flex w-4 shrink-0 items-center justify-center">
                                <span
                                  className="h-2 w-2 rounded-full"
                                  style={{
                                    backgroundColor:
                                      active || isRunningThis
                                        ? game.accent
                                        : "var(--border-strong)",
                                  }}
                                />
                              </span>
                              <span className="truncate">{game.name}</span>
                            </span>

                            <span className="relative z-10 shrink-0 ml-1.5 flex items-center">
                              {isRunningThis ? (
                                <ThinkingOrb variant="braille" color={game.accent} />
                              ) : todayStatus === "success" ? (
                                <Check
                                  className="h-3.5 w-3.5 text-[#82be90]"
                                  aria-label="Completed today"
                                />
                              ) : todayStatus === "failed" ? (
                                <AlertCircle
                                  className="h-3.5 w-3.5 text-[#d6b46a]"
                                  aria-label="Needs attention"
                                />
                              ) : null}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Coming soon */}
                <div className="relative z-10">
                  <button
                    type="button"
                    onClick={() => toggleGroup("comingSoon")}
                    className="group flex w-full items-center justify-between px-2.5 pb-1 text-[11px] font-medium text-[var(--text-subtle)] hover:text-[var(--text-secondary)]"
                  >
                    <span>Coming soon</span>
                    <ChevronDown
                      className={cn(
                        "h-3 w-3 transition-transform duration-200 ease-[var(--ease-out)]",
                        collapsedGroups.comingSoon ? "-rotate-90" : ""
                      )}
                    />
                  </button>
                  <div className="collapsible-grid" data-open={!collapsedGroups.comingSoon}>
                    <div className="space-y-0.5">
                      {COMING_SOON_LIST.map((game) => {
                        const active = page === game.id;
                        return (
                          <button
                            key={game.id}
                            ref={(el) => {
                              sidebarItemRefs.current[game.id] = el;
                            }}
                            type="button"
                            onClick={() => {
                              clearHoverTimers();
                              setHoveredGame(null);
                              setPage(game.id);
                            }}
                            onMouseEnter={(e) =>
                              handleSidebarGameEnter(
                                { kind: "comingSoon", id: game.id },
                                e.currentTarget
                              )
                            }
                            onMouseLeave={handleSidebarGameLeave}
                            className={cn(
                              "btn-press relative overflow-hidden flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[12.5px]",
                              active
                                ? "text-[var(--text-primary)] font-medium"
                                : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/75 hover:text-[var(--text-primary)]"
                            )}
                          >
                            {active && (
                              <SidebarPillDither
                                gameId={game.id}
                                accent={game.accent}
                                className="pointer-events-none absolute inset-0 h-full w-full"
                              />
                            )}

                            <span className="relative z-10 flex items-center gap-2 truncate">
                              <span className="inline-flex w-4 shrink-0 items-center justify-center">
                                <span
                                  className="h-1.5 w-1.5 rounded-full opacity-80"
                                  style={{
                                    backgroundColor: active
                                      ? game.accent
                                      : "var(--border-strong)",
                                  }}
                                />
                              </span>
                              <span className="truncate">{game.name}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

              </nav>
            </div>

            {/* Bottom: Completely Collapsible Status Card + Settings & Quick Utilities */}
            <div className="relative z-10 space-y-2 pt-2">
              <div>
                <button
                  type="button"
                  onClick={toggleStatusCollapsed}
                  className="group flex w-full items-center justify-between px-2.5 pb-1 text-[11px] font-medium text-[var(--text-subtle)] hover:text-[var(--text-secondary)]"
                >
                  <span>Today</span>
                  <ChevronDown
                    className={cn(
                      "h-3 w-3 transition-transform duration-200 ease-[var(--ease-out)]",
                      statusCollapsed ? "-rotate-90" : ""
                    )}
                  />
                </button>

                <div className="collapsible-grid" data-open={!statusCollapsed}>
                  <div>
                    <div className="surface-card rounded-xl p-2.5 transition-colors duration-150">
                      <div className="flex items-center justify-between text-[11.5px]">
                        <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                          {completedTodayCount}/{sidebarGames.length} completed today
                        </span>
                        <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                          {progressPct}%
                        </span>
                      </div>
                      <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                        <div
                          className="h-full rounded-full bg-[#82be90] transition-[width] duration-300 ease-[var(--ease-out)]"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                      <div className="mt-2 text-[11px] text-[var(--text-muted)] truncate">
                        {computeNextScheduleLabel(schedule)}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 border-t border-[var(--border-subtle)] pt-2">
                <button
                  type="button"
                  onClick={() => setPage("settings")}
                  className={cn(
                    "btn-press group flex flex-1 items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px]",
                    page === "settings"
                      ? "bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium"
                      : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                  )}
                >
                  <span className="inline-flex w-4 shrink-0 items-center justify-center">
                    <SettingsIcon className="h-3.5 w-3.5 transition-transform duration-300 ease-[var(--ease-out)] group-hover:rotate-45" />
                  </span>
                  <span>Settings</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPage("updates")}
                  title={
                    updatesCount > 0
                      ? `Updates (${updatesCount} available)`
                      : "Updates"
                  }
                  aria-label="Updates"
                  className={cn(
                    "btn-press group relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                    page === "updates"
                      ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                      : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                  )}
                >
                  <ArrowDownCircle className="h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-out)] group-hover:translate-y-[1.5px]" />
                  {updatesCount > 0 && (
                    <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#d6b46a]" />
                  )}
                </button>

                <button
                  type="button"
                  disabled={activeRunGame !== null}
                  onClick={handleCleanup}
                  title="Clean up leftover game & bot processes"
                  aria-label="Clean up leftover processes"
                  className="btn-press group inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-35"
                >
                  <Trash2 className="h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-out)] group-hover:scale-105" />
                </button>
              </div>
            </div>
            </div>
            )}
          </aside>

          {/* Main Content */}
          <main className="flex flex-1 min-w-0 flex-col bg-[var(--bg-canvas)]">
            {page === "overview" && (
              <OverviewView
                enabledGames={enabledGames}
                widgets={overviewWidgets}
                onChangeWidgets={handleChangeWidgets}
                initialLoading={initialLoading}
                animateEntrance={dashboardArrive}
                scan={scan}
                updates={updates}
                history={history}
                schedule={schedule}
                hoyolabNotes={hoyolabNotes}
                hoyolabCheckin={hoyolabCheckin}
                claimingCheckinGame={claimingCheckinGame}
                onClaimHoyolabCheckin={handleClaimHoyolabCheckin}
                onClaimEndfieldAttendance={handleClaimEndfieldAttendance}
                onClaimAllCheckins={handleClaimAllCheckins}
                hoyolabSyncing={hoyolabSyncing}
                onRefreshHoyolab={() => refreshHoyolabNotes(false)}
                endgameSummary={endgameSummary}
                endgameSyncing={endgameSyncing}
                onRefreshEndgame={refreshEndgameSummary}
                pitySummary={pitySummary}
                syncingPityGame={syncingPityGame}
                onSyncPity={handleSyncPity}
                endfieldNotes={endfieldNotes}
                endfieldSyncing={endfieldSyncing}
                onRefreshEndfield={() => refreshEndfieldNotes(false)}
                nikkeNotes={nikkeNotes}
                arknightsNotes={arknightsNotes}
                arknightsSyncing={arknightsSyncing}
                onRefreshArknights={() => refreshArknightsNotes(false)}
                routines={routines}
                activeRunGame={activeRunGame}
                logs={logs}
                onRun={handleRun}
                onRunRoutine={handleRunRoutine}
                onOpenRoutines={() => setPage("routines")}
                onOpenSettings={() => setPage("settings")}
                onOpenUpdates={() => setPage("updates")}
                onStop={handleStop}
                onCleanup={handleCleanup}
                onSelectGame={(id) => setPage(id)}
                onOpenScreenshot={(src, label, filePath, gallery) =>
                  setLightbox({
                    src,
                    label,
                    filePath,
                    items: gallery?.items,
                    initialIndex: gallery?.initialIndex,
                  })
                }
                onViewRunLog={handleViewRunLog}
              />
            )}

            {page === "routines" && (
              <RoutinesView
                routines={routines}
                onRoutinesChanged={setRoutines}
                activeRoutineId={activeRoutineId}
                isAnyRunActive={activeRunGame !== null}
                liveNodeStates={liveNodeStates}
                sidebarOpen={sidebarOpen}
                onToggleSidebar={handleToggleSidebar}
                onRunRoutine={handleRunRoutine}
                onStopRun={handleStop}
                schedule={schedule}
                onScheduleUpdated={setSchedule}
              />
            )}

            {(page === "GenshinImpact" ||
              page === "StarRail" ||
              page === "ZenlessZoneZero" ||
              page === "Endfield" ||
              page === "Arknights" ||
              page === "Nikke") && (
              <GameDetailView
                gameId={page}
                scan={scan}
                history={history}
                hoyolabNotes={hoyolabNotes}
                hoyolabCheckin={hoyolabCheckin}
                onClaimHoyolabCheckin={handleClaimHoyolabCheckin}
                hoyolabSyncing={hoyolabSyncing}
                onRefreshHoyolab={() => refreshHoyolabNotes(false)}
                endgameSummary={endgameSummary}
                endgameSyncing={endgameSyncing}
                onRefreshEndgame={refreshEndgameSummary}
                pitySummary={pitySummary}
                syncingPityGame={syncingPityGame}
                onSyncPity={handleSyncPity}
                endfieldNotes={endfieldNotes}
                endfieldSyncing={endfieldSyncing}
                onRefreshEndfield={() => refreshEndfieldNotes(false)}
                onClaimEndfieldAttendance={handleClaimEndfieldAttendance}
                nikkeNotes={nikkeNotes}
                nikkeSyncing={nikkeSyncing}
                onRefreshNikke={() => refreshNikkeNotes(false)}
                arknightsNotes={arknightsNotes}
                arknightsSyncing={arknightsSyncing}
                onRefreshArknights={() => refreshArknightsNotes(false)}
                activeRunGame={activeRunGame}
                logs={logs}
                onRun={handleRun}
                onLaunchGame={handleLaunchGame}
                onStop={handleStop}
                onOpenScreenshot={(src, label, filePath, gallery) =>
                  setLightbox({
                    src,
                    label,
                    filePath,
                    items: gallery?.items,
                    initialIndex: gallery?.initialIndex,
                  })
                }
                onViewRunLog={handleViewRunLog}
                onViewBotLog={handleViewBotLog}
              />
            )}

            {isComingSoonPage(page) && <ComingSoonView gameId={page} />}

            {page === "history" && (
              <HistoryView
                history={history}
                screenshots={screenshots}
                onRefresh={() => {
                  refreshData();
                  toast.success("Refreshed run history");
                }}
                onOpenScreenshot={(src, label, filePath, gallery) =>
                  setLightbox({
                    src,
                    label,
                    filePath,
                    items: gallery?.items,
                    initialIndex: gallery?.initialIndex,
                  })
                }
                onViewRunLog={handleViewRunLog}
              />
            )}

            {page === "updates" && (
              <UpdatesView
                updates={updates}
                halcyonUpdate={halcyonUpdate}
                checking={checkingUpdates}
                autoTranslate={prefs.autoTranslateNotes}
                botUpdateMethod={prefs.botUpdateMethod}
                botUpdateMirror={
                  prefs.botUpdateMirror === "custom"
                    ? prefs.customMirrorUrl
                    : prefs.botUpdateMirror
                }
                onCheckUpdates={handleCheckUpdates}
              />
            )}

            {page === "settings" && (
              <SettingsView
                theme={theme}
                resolvedTheme={resolvedTheme}
                onChangeTheme={setTheme}
                prefs={prefs}
                onChangePrefs={handleChangePrefs}
                onChangeWindowSize={handleChangeWindowSize}
                onOpenShortcutsModal={() => setShortcutsOpen(true)}
                onResetShortcuts={handleResetShortcuts}
                onOpenUpdates={() => setPage("updates")}
                enabledGames={enabledGames}
                onToggleGame={handleToggleGame}
                scan={scan}
                schedule={schedule}
                autostart={autostart}
                onToggleAutostart={handleToggleAutostart}
                hoyolabStatus={hoyolabStatus}
                hoyolabSyncing={hoyolabSyncing}
                onConnectHoyolab={handleConnectHoyolab}
                onSelectHoyolabAccount={handleSelectHoyolabAccount}
                onDisconnectHoyolab={handleDisconnectHoyolab}
                onRefreshHoyolab={() => refreshHoyolabNotes(false)}
                endfieldStatus={endfieldStatus}
                endfieldSyncing={endfieldSyncing}
                onConnectEndfield={handleConnectEndfield}
                onSelectEndfieldAccount={handleSelectEndfieldAccount}
                onDisconnectEndfield={handleDisconnectEndfield}
                onRefreshEndfield={() => refreshEndfieldNotes(false)}
                onClaimEndfieldAttendance={handleClaimEndfieldAttendance}
                nikkeStatus={nikkeStatus}
                nikkeSyncing={nikkeSyncing}
                onConnectNikke={handleConnectNikke}
                onDisconnectNikke={handleDisconnectNikke}
                onRefreshNikke={() => refreshNikkeNotes(false)}
                arknightsStatus={arknightsStatus}
                arknightsSyncing={arknightsSyncing}
                onSendArknightsCode={handleSendArknightsCode}
                onVerifyArknightsCode={handleVerifyArknightsCode}
                onSaveArknightsToken={handleSaveArknightsToken}
                onDisconnectArknights={handleDisconnectArknights}
                onRefreshArknights={() => refreshArknightsNotes(false)}
                onScheduleUpdated={setSchedule}
                onRefreshScan={() => {
                  refreshData();
                  toast.success("Rescanned C:\\Automation");
                }}
                onOpenFolder={handleOpenFolder}
                onCleanup={handleCleanup}
                onReplayOnboarding={handleReplayOnboarding}
              />
            )}
          </main>
        </div>
      )}

      {/* Sidebar Game Hover Card */}
      {onboarded && hoveredGame && (
        <GameHoverCard
          hovered={hoveredGame}
          sidebarOpen={sidebarOpen}
          probe={
            hoveredGame.kind === "active"
              ? scan?.games.find((g) => g.id === hoveredGame.id)
              : undefined
          }
          latestRun={
            hoveredGame.kind === "active"
              ? latestRunByGame[hoveredGame.id]
              : undefined
          }
          updateInfo={
            hoveredGame.kind === "active"
              ? updates?.find((u) => u.id === hoveredGame.id)
              : undefined
          }
          hoyolabNotes={hoyolabNotes}
          endfieldNotes={endfieldNotes}
          nikkeNotes={nikkeNotes}
          arknightsNotes={arknightsNotes}
          isRunning={
            hoveredGame.kind === "active" &&
            (activeRunGame === hoveredGame.id || activeRunGame === "All")
          }
          todayStatus={
            hoveredGame.kind === "active"
              ? todayStatusByGame[hoveredGame.id]
              : undefined
          }
        />
      )}

      {/* Ctrl+K Command Palette */}
      {onboarded && (
        <CommandPalette
          open={cmdOpen}
          onOpenChange={setCmdOpen}
          enabledGames={enabledGames}
          routines={routines}
          activeRunGame={activeRunGame}
          resolvedTheme={resolvedTheme}
          onNavigate={setPage}
          onRun={handleRun}
          onRunRoutine={handleRunRoutine}
          onStop={handleStop}
          onCleanup={handleCleanup}
          onOpenFolder={handleOpenFolder}
          onToggleTheme={handleToggleTheme}
          onReplayOnboarding={handleReplayOnboarding}
        />
      )}

      {/* Log Viewer Modal */}
      {logModal && (
        <LogViewerModal
          title={logModal.title}
          path={logModal.path}
          content={logModal.content}
          loading={logModal.loading}
          copied={copiedLog}
          onCopy={handleCopyLog}
          onClose={() => setLogModal(null)}
        />
      )}

      {/* Global In-House Tooltip Layer */}
      <TooltipLayer />

      {/* Custom Halcyon Right-Click Context Menu */}
      {onboarded && (
        <GlobalContextMenu
          canGoBack={canGoBack}
          canGoForward={canGoForward}
          isRunning={activeRunGame !== null}
          sidebarOpen={sidebarOpen}
          resolvedTheme={resolvedTheme}
          lowPerfMode={prefs.lowPerformanceMode}
          onGoBack={handleGoBack}
          onGoForward={handleGoForward}
          onRefresh={() => {
            refreshData();
            toast.message("Refreshed dashboard data");
          }}
          onOpenCommandPalette={() => setCmdOpen(true)}
          onOpenRoutines={() => setPage("routines")}
          onRunDefault={handleRunDefaultRoutine}
          onStop={handleStop}
          onToggleSidebar={handleToggleSidebar}
          onToggleTheme={handleToggleTheme}
          onToggleLowPerf={() =>
            handleChangePrefs({ lowPerformanceMode: !prefs.lowPerformanceMode })
          }
          onOpenNotifications={handleOpenNotifications}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          onCleanup={handleCleanup}
          onOpenFolder={handleOpenFolder}
        />
      )}

      {/* Live Run Console Slide-over Drawer (Titlebar running pill) */}
      <LiveRunDrawer
        open={liveRunDrawerOpen}
        activeRunGame={activeRunGame}
        activeRoutine={
          activeRoutineId
            ? routines.find((r) => r.id === activeRoutineId) ?? null
            : null
        }
        liveNodeStates={liveNodeStates}
        logs={logs}
        peekingScreen={peekingScreen}
        onPeekScreen={handlePeekScreen}
        onStop={handleStop}
        onClose={() => setLiveRunDrawerOpen(false)}
      />

      {/* Slide-over Notification Tray */}
      <NotificationTray
        open={notifOpen}
        notifications={notifications}
        onClose={() => setNotifOpen(false)}
        onClearAll={() => setNotifications([])}
        onDismissOne={(id) =>
          setNotifications((prev) => prev.filter((n) => n.id !== id))
        }
      />

      {/* Editable Keyboard Shortcuts Modal */}
      <ShortcutsModal
        open={shortcutsOpen}
        shortcuts={shortcuts}
        onChangeShortcut={handleChangeShortcut}
        onResetDefaults={handleResetShortcuts}
        onClose={() => setShortcutsOpen(false)}
      />

      {/* 30-second Cancelable Power Countdown Modal (Sleep / Shutdown) */}
      <PowerCountdownModal
        event={powerCountdown}
        onDismiss={() => setPowerCountdown(null)}
      />

      {/* Screenshot Lightbox Modal */}
      {lightbox && (
        <ImageLightbox
          src={lightbox.src}
          label={lightbox.label}
          filePath={lightbox.filePath}
          items={lightbox.items}
          initialIndex={lightbox.initialIndex}
          onRefreshLive={
            lightbox.isLiveScreen
              ? async () => {
                  try {
                    return await captureDesktopScreenBase64();
                  } catch (err) {
                    toast.error(
                      typeof err === "string"
                        ? err
                        : "Could not refresh PC screen"
                    );
                    return null;
                  }
                }
              : undefined
          }
          onClose={() => setLightbox(null)}
        />
      )}

      {/* Cold-launch boot veil (brief Halcyon orbital pulse dissolving into the dashboard) */}
      {bootVeil !== "hidden" && (
        <div
          aria-hidden="true"
          className={cn(
            "fixed inset-0 z-[90] flex items-center justify-center bg-[var(--bg-canvas)] transition-opacity duration-300 ease-[var(--ease-out)]",
            bootVeil === "fading" ? "opacity-0 pointer-events-none" : "opacity-100"
          )}
        >
          <div className="relative flex flex-col items-center">
            <span
              className="boot-veil-ring pointer-events-none absolute -inset-6 rounded-full border border-[rgba(224,226,236,0.32)]"
              style={{ borderRadius: "50%" }}
            />
            <div className="boot-veil-logo">
              <HalcyonLogo size={54} />
            </div>
          </div>
        </div>
      )}
    </div>
    </VisualPrefsContext.Provider>
  );
}
