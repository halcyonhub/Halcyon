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
import {
  WIDGET_CATALOG,
  gameIdToWidgetId,
  type OverviewWidgetId,
  type QuickNoteItem,
  type ServerRegionKey,
} from "./components/OverviewWidgets";
import {
  DEFAULT_OVERVIEW_WIDGETS,
  GameDetailView,
  OverviewView,
  SettingsView,
  type OverviewWidgetInstance,
} from "./components/HubViews";
import {
  OVERVIEW_LAYOUT_PRESETS,
  normalizeGridLayout,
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
  DISCORD_RPC_HALCYON_ICON,
  disconnectArknights,
  disconnectEndfield,
  disconnectHoyolab,
  disconnectMorimens,
  disconnectNikke,
  fetchArknightsNotes,
  fetchEndfieldNotes,
  fetchHoyolabEndgame,
  fetchHoyolabNotes,
  fetchMorimensProfile,
  fetchNikkeNotes,
  getActiveRoutine,
  getArknightsStatus,
  getAutostartStatus,
  getEndfieldStatus,
  getGameRuntimeStatus,
  getHoyolabCheckinStatus,
  getHoyolabStatus,
  getMorimensStatus,
  getNikkeStatus,
  getPitySummary,
  getRunHistory,
  getRunnerStatus,
  getSchedule,
  getUiState,
  isTauriEnv,
  getWebhookConfig,
  launchBotUpdater,
  launchGame,
  listRoutines,
  listScreenshots,
  onGameRuntime,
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
  saveMorimensUid,
  saveNikkeCookie,
  saveUiState,
  scanEnvironment,
  sendArknightsEmailCode,
  sendEndgameAlert,
  sendStaminaAlert,
  sendStaminaDigest,
  setAutostart,
  setDiscordRpc,
  setEndfieldAccount,
  setHoyolabAccount,
  setMinimizeToTray,
  setProcessLowPriority,
  setWindowSizePreset,
  stopDailies,
  stopGame,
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
  type WebhookConfig,
  type GameRuntimeEntry,
  type HalcyonUpdateInfo,
  type HoyolabCheckinStatus,
  type HoyolabNotesResponse,
  type HoyolabStatus,
  type MorimensNotesResponse,
  type MorimensStatus,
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
const STORAGE_MORIMENS_MIGRATED = "halcyon.morimens.migrated.v1";
const STORAGE_MORIMENS_UI_MIGRATED = "halcyon.morimens.ui_migrated.v1";
const STORAGE_WIDGETS = "halcyon.overview.grid.v4";
const STORAGE_COLLAPSED = "halcyon.sidebar.collapsed.v1";
const STORAGE_SIDEBAR_OPEN = "halcyon.sidebar.open.v1";
const STORAGE_PREFS = "halcyon.prefs.v1";
const STORAGE_SERVER_REGION = "halcyon.widget.serverRegion";
const STORAGE_SERVER_REGION_LEGACY = "halcyon_server_region";
const STORAGE_QUICK_NOTES = "halcyon.widget.checklist.v1";
const STORAGE_QUICK_NOTES_LEGACY = "halcyon_quick_notes";
const STORAGE_NOTES_UI_MIGRATED = "halcyon.quickNotes.ui_migrated.v1";
const STORAGE_REGION_UI_MIGRATED = "halcyon.serverRegion.ui_migrated.v1";

const DEFAULT_QUICK_NOTES: QuickNoteItem[] = [
  {
    id: "1",
    text: "Check weekly bosses before Monday reset",
    done: false,
    weekly: true,
  },
  {
    id: "2",
    text: "Spend HoYoLAB overflow resin / battery",
    done: false,
  },
];

function getWidgetLimits(id: OverviewWidgetId) {
  return WIDGET_CATALOG.find((c) => c.id === id);
}

function normalizeServerRegion(raw: unknown): ServerRegionKey {
  if (typeof raw !== "string") return "Asia";
  const lower = raw.trim().toLowerCase();
  if (lower === "na" || lower === "america" || lower === "us") return "NA";
  if (lower === "eu" || lower === "europe") return "EU";
  return "Asia";
}

function serverRegionStorageAlias(region: ServerRegionKey): string {
  if (region === "NA") return "america";
  if (region === "EU") return "europe";
  return "asia";
}

function loadLocalServerRegion(): ServerRegionKey | null {
  try {
    const raw =
      localStorage.getItem(STORAGE_SERVER_REGION) ??
      localStorage.getItem(STORAGE_SERVER_REGION_LEGACY);
    if (raw) return normalizeServerRegion(raw);
  } catch {
    // ignore
  }
  return null;
}

function loadServerRegion(): ServerRegionKey {
  return loadLocalServerRegion() ?? "Asia";
}

function sanitizeQuickNotes(raw: unknown): QuickNoteItem[] {
  if (!Array.isArray(raw)) return [];
  const out: QuickNoteItem[] = [];
  for (const item of raw) {
    if (
      item &&
      typeof item === "object" &&
      typeof (item as QuickNoteItem).id === "string" &&
      typeof (item as QuickNoteItem).text === "string"
    ) {
      const rec = item as QuickNoteItem;
      const next: QuickNoteItem = {
        id: rec.id,
        text: rec.text,
        done: Boolean(rec.done),
      };
      if (typeof rec.game === "string" && rec.game in GAMES) {
        next.game = rec.game as GameId;
      }
      if (typeof rec.weekly === "boolean") {
        next.weekly = rec.weekly;
      }
      out.push(next);
    }
  }
  return out;
}

function loadLocalQuickNotes(): QuickNoteItem[] | null {
  try {
    const raw =
      localStorage.getItem(STORAGE_QUICK_NOTES) ??
      localStorage.getItem(STORAGE_QUICK_NOTES_LEGACY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return sanitizeQuickNotes(parsed);
    }
  } catch {
    // ignore
  }
  return null;
}

function loadQuickNotes(): QuickNoteItem[] {
  return loadLocalQuickNotes() ?? DEFAULT_QUICK_NOTES;
}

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
        if (!localStorage.getItem(STORAGE_MORIMENS_MIGRATED)) {
          localStorage.setItem(STORAGE_MORIMENS_MIGRATED, "1");
          if (!next.includes("Morimens")) {
            next.push("Morimens");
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
    "Morimens",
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
      const raw = item as OverviewWidgetInstance;
      const cfg =
        raw.config && typeof raw.config === "object" && !Array.isArray(raw.config)
          ? { ...raw.config }
          : undefined;
      valid.push(
        cfg !== undefined
          ? { id: raw.id, x: raw.x, y: raw.y, w: raw.w, h: raw.h, config: cfg }
          : { id: raw.id, x: raw.x, y: raw.y, w: raw.w, h: raw.h }
      );
    }
  }
  if (valid.length === 0) return DEFAULT_OVERVIEW_WIDGETS;
  return normalizeGridLayout(valid, getWidgetLimits);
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

function isComingSoonPage(p: CommandPage): p is ComingSoonGameId {
  return p in COMING_SOON_GAMES;
}

export default function App() {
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
  const [prefs, setPrefs] = useState<AppPreferences>(loadPrefs);
  const [serverRegion, setServerRegion] = useState<ServerRegionKey>(loadServerRegion);
  const [quickNotes, setQuickNotes] = useState<QuickNoteItem[]>(loadQuickNotes);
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
  const [settingsInitialCategory, setSettingsInitialCategory] = useState<
    "appearance" | "accounts"
  >("appearance");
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
  const [morimensStatus, setMorimensStatus] = useState<MorimensStatus | null>(null);
  const [morimensProfile, setMorimensProfile] = useState<MorimensNotesResponse | null>(null);
  const [morimensSyncing, setMorimensSyncing] = useState(false);
  const [gameRuntimeMap, setGameRuntimeMap] = useState<Record<string, GameRuntimeEntry>>({});
  const [runtimeSyncedAtMs, setRuntimeSyncedAtMs] = useState<number>(() => Date.now());
  const [runtimeNowMs, setRuntimeNowMs] = useState<number>(() => Date.now());
  const [launchingGame, setLaunchingGame] = useState<GameId | null>(null);
  const [stoppingGame, setStoppingGame] = useState<GameId | null>(null);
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
  const sidebarRailRef = useRef<HTMLDivElement | null>(null);
  const sidebarScrollRef = useRef<HTMLDivElement | null>(null);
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
      const rail = sidebarRailRef.current;
      const btn = sidebarItemRefs.current[page];
      // Hide selection pill immediately if the active page's sidebar group is collapsed
      const isHubPage =
        page === "overview" ||
        page === "routines" ||
        page === "history";
      const isGamePage = page in GAMES;
      const isSoonPage = isComingSoonPage(page);
      const isFooterPage = page === "updates" || page === "settings";
      const groupCollapsed =
        (isHubPage && sidebarOpen && Boolean(collapsedGroups.hub)) ||
        (isGamePage && sidebarOpen && Boolean(collapsedGroups.games)) ||
        (isSoonPage && (!sidebarOpen || Boolean(collapsedGroups.comingSoon)));

      if (!rail || !btn || groupCollapsed) {
        setSidebarPill((p) => (p.visible ? { ...p, visible: false } : p));
        return;
      }
      const btnRect = btn.getBoundingClientRect();
      if (btnRect.height < 4) {
        setSidebarPill((p) => (p.visible ? { ...p, visible: false } : p));
        return;
      }
      // Hide pill cleanly if a scrollable middle item is scrolled out of the viewport
      if (!isFooterPage && sidebarScrollRef.current) {
        const scrollRect = sidebarScrollRef.current.getBoundingClientRect();
        if (
          btnRect.bottom <= scrollRect.top + 2 ||
          btnRect.top >= scrollRect.bottom - 2
        ) {
          setSidebarPill((p) => (p.visible ? { ...p, visible: false } : p));
          return;
        }
      }
      const railRect = rail.getBoundingClientRect();
      setSidebarPill({
        top: btnRect.top - railRect.top,
        height: btnRect.height,
        visible: true,
      });
    };

    updatePill();
    const rail = sidebarRailRef.current;
    const nav = sidebarNavRef.current;
    const scrollEl = sidebarScrollRef.current;
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(updatePill);
      if (rail) ro.observe(rail);
      if (nav) ro.observe(nav);
    }
    scrollEl?.addEventListener("scroll", updatePill, { passive: true });
    // Re-measure after collapsible-grid transition settles if a group or rail was toggled
    const t = window.setTimeout(updatePill, 240);
    return () => {
      window.clearTimeout(t);
      scrollEl?.removeEventListener("scroll", updatePill);
      ro?.disconnect();
    };
  }, [page, sidebarOpen, collapsedGroups, enabledGames, onboarded]);

  useEffect(() => {
    document.documentElement.dataset.theme = "dark";
  }, []);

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

  // Resolve the currently automated game (direct bot run or active game node inside a routine)
  const activeBotRpcGameId = useMemo<GameId | null>(() => {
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

  // Resolve any tracked game currently being played (covers all 7 games including launcher-only Morimens)
  const activePlayingRpcGameId = useMemo<GameId | null>(() => {
    for (const g of GAME_LIST) {
      if (gameRuntimeMap[g.id]?.running) {
        return g.id;
      }
    }
    return null;
  }, [gameRuntimeMap]);

  // Discord Rich Presence sync (supports all 7 games + live playing + per-game custom App IDs + auto-reconnect)
  useEffect(() => {
    if (!prefs.discordRpcEnabled) {
      clearDiscordRpc().catch(() => {});
      return;
    }

    const customOverride = /^\d{17,20}$/.test(prefs.discordRpcClientId.trim())
      ? prefs.discordRpcClientId.trim()
      : "";

    const resolveAccountOverlay = (
      gid: GameId
    ): {
      identity?: string;
      largeText?: string;
      buttons?: Array<{ label: string; url: string }>;
    } => {
      if (!prefs.discordRpcShowAccountDetails) return {};
      const meta = GAMES[gid];

      const pickHoyolabAccount = (gameKey: string) => {
        if (!hoyolabStatus?.connected) return null;
        const selectedUid = hoyolabStatus.selected_uids?.[gameKey];
        const matching = hoyolabStatus.accounts.filter((a) => a.game === gameKey);
        return (
          matching.find((a) => a.uid === selectedUid) ?? matching[0] ?? null
        );
      };

      if (gid === "GenshinImpact") {
        const acc = pickHoyolabAccount("GenshinImpact");
        if (!acc) return {};
        const lv = acc.level > 0 ? `AR ${acc.level}` : "";
        const identity = [acc.nickname, lv].filter(Boolean).join(" · ");
        return {
          identity: identity || undefined,
          largeText: identity || meta.name,
          buttons: acc.uid
            ? [{ label: "View Profile", url: `https://enka.network/u/${acc.uid}` }]
            : undefined,
        };
      }

      if (gid === "StarRail") {
        const acc = pickHoyolabAccount("StarRail");
        if (!acc) return {};
        const lv = acc.level > 0 ? `TL ${acc.level}` : "";
        const identity = [acc.nickname, lv].filter(Boolean).join(" · ");
        return {
          identity: identity || undefined,
          largeText: identity || meta.name,
          buttons: acc.uid
            ? [{ label: "View Profile", url: `https://enka.network/hsr/${acc.uid}` }]
            : undefined,
        };
      }

      if (gid === "ZenlessZoneZero") {
        const acc = pickHoyolabAccount("ZenlessZoneZero");
        if (!acc) return {};
        const lv = acc.level > 0 ? `IK ${acc.level}` : "";
        const identity = [acc.nickname, lv].filter(Boolean).join(" · ");
        return {
          identity: identity || undefined,
          largeText: identity || meta.name,
          buttons: acc.uid
            ? [{ label: "View Profile", url: `https://enka.network/zzz/${acc.uid}` }]
            : undefined,
        };
      }

      if (gid === "Endfield") {
        const n = endfieldNotes?.connected ? endfieldNotes.note : null;
        const acc = endfieldStatus?.connected
          ? endfieldStatus.accounts.find(
              (a) => a.role_id === endfieldStatus.selected_role_id
            ) ?? endfieldStatus.accounts[0] ?? null
          : null;
        if (!n && !acc) return {};
        const levelVal = n?.level || acc?.level || 0;
        const lv = levelVal > 0 ? `Lv. ${levelVal}` : "";
        const nick = n?.nickname || acc?.nickname || "";
        const identity = [nick, lv].filter(Boolean).join(" · ");
        return {
          identity: identity || undefined,
          largeText: identity || meta.name,
        };
      }

      if (gid === "Arknights") {
        const n = arknightsNotes?.connected ? arknightsNotes.note : null;
        const acc = arknightsStatus?.connected ? arknightsStatus.account : null;
        if (!n && !acc) return {};
        const levelVal = n?.level || acc?.level || 0;
        const lv = levelVal > 0 ? `Lv. ${levelVal}` : "";
        const nick = n?.nickname || acc?.nickname || "";
        const doctor = nick ? `Dr. ${nick}` : "";
        const identity = [doctor, lv].filter(Boolean).join(" · ");
        return {
          identity: identity || undefined,
          largeText: identity || meta.name,
        };
      }

      if (gid === "Nikke") {
        const n = nikkeNotes?.connected ? nikkeNotes.note : null;
        const acc = nikkeStatus?.connected ? nikkeStatus.account : null;
        if (!n && !acc) return {};
        const cmdLv = n?.commander_level || acc?.commander_level || 0;
        const lv = cmdLv > 0 ? `Lv. ${cmdLv}` : "";
        const nick = n?.nickname || acc?.nickname || "";
        const identity = [nick, lv].filter(Boolean).join(" · ");
        return {
          identity: identity || undefined,
          largeText: identity || meta.name,
        };
      }

      if (gid === "Morimens") {
        const p = morimensProfile?.connected ? morimensProfile.profile : null;
        const acc = morimensStatus?.connected ? morimensStatus.account : null;
        if (!p && !acc) return {};
        const levelVal = p?.level || acc?.level || 0;
        const lv = levelVal > 0 ? `Lv. ${levelVal}` : "";
        const nick = p?.name || acc?.name || "";
        const uid = p?.uid || acc?.uid || "";
        const identity = [nick, lv].filter(Boolean).join(" · ");
        return {
          identity: identity || undefined,
          largeText: identity || meta.name,
          buttons: uid
            ? [{ label: "View Profile", url: `https://eremora.com/u/${uid}` }]
            : undefined,
        };
      }

      return {};
    };

    const syncRpc = () => {
      const targetGameId = activeBotRpcGameId ?? activePlayingRpcGameId;
      const isAutomatingGame = activeBotRpcGameId !== null;

      if (targetGameId && prefs.discordRpcShowGame) {
        const meta = GAMES[targetGameId];
        const perGameCustom = prefs.discordRpcGameClientIds?.[targetGameId]?.trim() ?? "";
        const validPerGame = /^\d{17,20}$/.test(perGameCustom) ? perGameCustom : "";
        const resolvedClientId =
          validPerGame || customOverride || DISCORD_RPC_APPS[targetGameId];
        const usesSharedHalcyonApp = resolvedClientId === DISCORD_RPC_APPS.Halcyon;
        const accountOverlay = resolveAccountOverlay(targetGameId);
        const details = isAutomatingGame
          ? usesSharedHalcyonApp
            ? `${meta.name} · Automating dailies`
            : "Automating dailies"
          : usesSharedHalcyonApp
            ? `${meta.name} · In Game`
            : "In Game";
        const activityState = isAutomatingGame
          ? accountOverlay.identity ?? meta.botName
          : accountOverlay.identity ?? "";
        setDiscordRpc({
          enabled: true,
          clientId: resolvedClientId,
          details,
          activityState,
          largeImage: DISCORD_RPC_GAME_ASSETS[targetGameId],
          largeText: accountOverlay.largeText ?? meta.name,
          smallImage: DISCORD_RPC_HALCYON_ICON,
          smallText: "Halcyon",
          buttons: accountOverlay.buttons,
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
          activityState: "",
          largeImage: DISCORD_RPC_HALCYON_ICON,
          largeText: "Halcyon",
        }).catch(() => {});
      } else if (prefs.discordRpcShowIdle) {
        setDiscordRpc({
          enabled: true,
          clientId: customOverride || DISCORD_RPC_APPS.Halcyon,
          details: "Idle in Halcyon",
          activityState: "Ready for daily routines",
          largeImage: DISCORD_RPC_HALCYON_ICON,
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
    prefs.discordRpcShowAccountDetails,
    prefs.discordRpcShowIdle,
    prefs.discordRpcClientId,
    prefs.discordRpcGameClientIds,
    activeRunGame,
    activeRoutineId,
    activeBotRpcGameId,
    activePlayingRpcGameId,
    hoyolabStatus,
    hoyolabNotes,
    endfieldStatus,
    endfieldNotes,
    arknightsStatus,
    arknightsNotes,
    nikkeStatus,
    nikkeNotes,
    morimensStatus,
    morimensProfile,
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

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      localStorage.setItem(STORAGE_COLLAPSED, JSON.stringify(next));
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

  const handleChangeWidgets = useCallback((next: OverviewWidgetInstance[]) => {
    const clean = normalizeGridLayout(next, getWidgetLimits);
    setOverviewWidgets(clean);
    localStorage.setItem(STORAGE_WIDGETS, JSON.stringify(clean));
  }, []);

  const handleApplyLayoutPreset = useCallback(
    (presetId: string) => {
      const preset = OVERVIEW_LAYOUT_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      const clean = normalizeGridLayout(preset.widgets, getWidgetLimits);
      setOverviewWidgets(clean);
      localStorage.setItem(STORAGE_WIDGETS, JSON.stringify(clean));
      toast.success(`Applied "${preset.name}" layout`);
    },
    []
  );

  const handleServerRegionChange = useCallback((next: ServerRegionKey) => {
    const normalized = normalizeServerRegion(next);
    setServerRegion(normalized);
    try {
      localStorage.setItem(
        STORAGE_SERVER_REGION,
        serverRegionStorageAlias(normalized)
      );
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleChangeQuickNotes = useCallback((next: QuickNoteItem[]) => {
    setQuickNotes(next);
    try {
      localStorage.setItem(STORAGE_QUICK_NOTES, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, []);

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

  const refreshMorimensProfile = useCallback(async (silent = true) => {
    setMorimensSyncing(true);
    try {
      const res = await fetchMorimensProfile();
      setMorimensProfile(res);
      if (res.error && !silent) {
        toast.error(res.error);
      } else if (!silent && res.connected) {
        toast.success("Synced Morimens profile via Eremora");
      }
    } catch (err) {
      if (!silent) {
        toast.error(
          err instanceof Error
            ? err.message
            : typeof err === "string"
            ? err
            : "Could not sync Morimens profile"
        );
      }
    } finally {
      setMorimensSyncing(false);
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
            const g = [...(saved.enabledGames as GameId[])];
            if (!localStorage.getItem(STORAGE_MORIMENS_UI_MIGRATED)) {
              localStorage.setItem(STORAGE_MORIMENS_UI_MIGRATED, "1");
              if (!g.includes("Morimens")) {
                g.push("Morimens");
              }
            }
            setEnabledGames(g);
            localStorage.setItem(STORAGE_GAMES, JSON.stringify(g));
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

          // Hydrate & migrate serverRegion from ui_state.json
          const rawSavedRegion =
            saved.serverRegion ?? saved.server_region ?? undefined;
          const localRegion = loadLocalServerRegion();
          const regionMigrated =
            localStorage.getItem(STORAGE_REGION_UI_MIGRATED) === "1";
          if (typeof rawSavedRegion === "string" && rawSavedRegion.trim()) {
            const remoteRegion = normalizeServerRegion(rawSavedRegion);
            if (!regionMigrated && remoteRegion === "Asia" && localRegion && localRegion !== "Asia") {
              localStorage.setItem(STORAGE_REGION_UI_MIGRATED, "1");
              setServerRegion(localRegion);
              saveUiState({ serverRegion: localRegion }).catch(() => {});
            } else {
              if (!regionMigrated) {
                localStorage.setItem(STORAGE_REGION_UI_MIGRATED, "1");
              }
              setServerRegion(remoteRegion);
              try {
                localStorage.setItem(
                  STORAGE_SERVER_REGION,
                  serverRegionStorageAlias(remoteRegion)
                );
              } catch {
                // ignore
              }
            }
          } else if (localRegion) {
            localStorage.setItem(STORAGE_REGION_UI_MIGRATED, "1");
            setServerRegion(localRegion);
            saveUiState({ serverRegion: localRegion }).catch(() => {});
          }

          // Hydrate & migrate quickNotes from ui_state.json (preserving local game/weekly metadata)
          const rawSavedNotes =
            saved.quickNotes ?? saved.quick_notes ?? undefined;
          const localNotes = loadLocalQuickNotes();
          const localMetaById = new Map<string, QuickNoteItem>();
          if (localNotes) {
            for (const ln of localNotes) {
              localMetaById.set(ln.id, ln);
            }
          }
          const notesMigrated =
            localStorage.getItem(STORAGE_NOTES_UI_MIGRATED) === "1";

          const serializeQuickNotes = (list: QuickNoteItem[]) =>
            list.map(({ id, text, done, game, weekly }) => ({
              id,
              text,
              done,
              ...(game ? { game } : {}),
              ...(typeof weekly === "boolean" ? { weekly } : {}),
            }));

          const applyMondayWeeklyReset = (
            list: QuickNoteItem[]
          ): { next: QuickNoteItem[]; changed: boolean } => {
            try {
              const now = new Date();
              const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
              const day = d.getDay();
              d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
              const currentKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
              const weekStorageKey = "halcyon.widget.checklist.weekKey";
              const prevKey = localStorage.getItem(weekStorageKey);
              localStorage.setItem(weekStorageKey, currentKey);
              if (prevKey && prevKey !== currentKey && list.some((it) => it.weekly && it.done)) {
                return {
                  next: list.map((it) => (it.weekly && it.done ? { ...it, done: false } : it)),
                  changed: true,
                };
              }
            } catch {
              // ignore storage errors
            }
            return { next: list, changed: false };
          };

          if (Array.isArray(rawSavedNotes)) {
            const sanitizedRemote = sanitizeQuickNotes(rawSavedNotes);
            const isRustDefaultSeed =
              sanitizedRemote.length === 2 &&
              sanitizedRemote[0].id === "1" &&
              sanitizedRemote[1].id === "2" &&
              !sanitizedRemote[0].done &&
              !sanitizedRemote[1].done &&
              sanitizedRemote[0].text === "Check weekly bosses before Monday reset";

            if (
              !notesMigrated &&
              localNotes &&
              localNotes.length > 0 &&
              (sanitizedRemote.length === 0 || isRustDefaultSeed)
            ) {
              localStorage.setItem(STORAGE_NOTES_UI_MIGRATED, "1");
              const { next: finalNotes } = applyMondayWeeklyReset(localNotes);
              setQuickNotes(finalNotes);
              saveUiState({
                quickNotes: serializeQuickNotes(finalNotes),
              }).catch(() => {});
            } else {
              if (!notesMigrated) {
                localStorage.setItem(STORAGE_NOTES_UI_MIGRATED, "1");
              }
              const mergedNotes = sanitizedRemote.map((item) => {
                const localMeta = localMetaById.get(item.id);
                const merged: QuickNoteItem = { ...item };
                if (localMeta?.game && !merged.game) {
                  merged.game = localMeta.game;
                }
                if (typeof localMeta?.weekly === "boolean" && merged.weekly === undefined) {
                  merged.weekly = localMeta.weekly;
                } else if (
                  merged.weekly === undefined &&
                  merged.id === "1" &&
                  merged.text === "Check weekly bosses before Monday reset"
                ) {
                  merged.weekly = true;
                }
                return merged;
              });
              const { next: finalNotes, changed: weeklyChanged } =
                applyMondayWeeklyReset(mergedNotes);
              setQuickNotes(finalNotes);
              try {
                localStorage.setItem(
                  STORAGE_QUICK_NOTES,
                  JSON.stringify(finalNotes)
                );
              } catch {
                // ignore
              }
              if (weeklyChanged) {
                saveUiState({
                  quickNotes: serializeQuickNotes(finalNotes),
                }).catch(() => {});
              }
            }
          } else if (!notesMigrated && localNotes && localNotes.length > 0) {
            localStorage.setItem(STORAGE_NOTES_UI_MIGRATED, "1");
            const { next: finalNotes } = applyMondayWeeklyReset(localNotes);
            setQuickNotes(finalNotes);
            saveUiState({
              quickNotes: serializeQuickNotes(finalNotes),
            }).catch(() => {});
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
        theme: "dark",
        prefs,
        collapsedGroups,
        shortcuts,
        serverRegion,
        quickNotes: quickNotes.map(({ id, text, done, game, weekly }) => ({
          id,
          text,
          done,
          ...(game ? { game } : {}),
          ...(typeof weekly === "boolean" ? { weekly } : {}),
        })),
      }).catch(() => {});
    }, 600);
    return () => window.clearTimeout(timer);
  }, [
    overviewWidgets,
    enabledGames,
    prefs,
    collapsedGroups,
    shortcuts,
    serverRegion,
    quickNotes,
  ]);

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
        moriStatus,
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
        getMorimensStatus(),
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
      setMorimensStatus(moriStatus);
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
      if (moriStatus.connected) {
        refreshMorimensProfile(true);
      }
    } finally {
      setInitialLoading(false);
    }
  }, [
    refreshHoyolabNotes,
    refreshEndfieldNotes,
    refreshNikkeNotes,
    refreshArknightsNotes,
    refreshMorimensProfile,
  ]);

  const handleToggleAutostart = async (enabled: boolean) => {
    try {
      const updated = await setAutostart(enabled);
      setAutostartState(updated);
      toast.success(
        updated.enabled
          ? "Enabled Windows autostart at sign-in"
          : "Disabled Windows autostart"
      );
    } catch (err) {
      toast.error(
        typeof err === "string"
          ? err
          : "Could not update Windows startup setting"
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
    setLaunchingGame(target);
    try {
      const msg = await launchGame(target);
      toast.success(msg);
      // Poll runtime status promptly so the button flips to Running / Close quickly
      window.setTimeout(() => {
        getGameRuntimeStatus()
          .then((snap) => {
            setGameRuntimeMap(snap.games);
            setRuntimeSyncedAtMs(Date.now());
            if (snap.games[target]?.running) {
              setLaunchingGame((cur) => (cur === target ? null : cur));
            }
          })
          .catch(() => {});
      }, 1600);
      window.setTimeout(() => {
        setLaunchingGame((cur) => (cur === target ? null : cur));
      }, 8000);
    } catch (err) {
      setLaunchingGame((cur) => (cur === target ? null : cur));
      toast.error(
        err instanceof Error
          ? err.message
          : typeof err === "string"
          ? err
          : `Could not launch ${GAMES[target].name}`
      );
    }
  };

  const handleStopGame = async (target: GameId) => {
    setStoppingGame(target);
    try {
      const msg = await stopGame(target);
      toast.message(msg);
      const snap = await getGameRuntimeStatus().catch(() => null);
      if (snap) {
        setGameRuntimeMap(snap.games);
        setRuntimeSyncedAtMs(Date.now());
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : typeof err === "string"
          ? err
          : `Could not close ${GAMES[target].name}`
      );
    } finally {
      setStoppingGame((cur) => (cur === target ? null : cur));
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

  // Keep WebhookConfig cached so stamina/endgame watchers respect cooldown, batching & muted games
  const [webhookCfg, setWebhookCfg] = useState<WebhookConfig | null>(null);
  useEffect(() => {
    let active = true;
    getWebhookConfig()
      .then((c) => {
        if (active) setWebhookCfg(c);
      })
      .catch(() => {});
    const onUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<WebhookConfig>).detail;
      if (detail) setWebhookCfg(detail);
    };
    window.addEventListener("halcyon:webhook-config-updated", onUpdated);
    return () => {
      active = false;
      window.removeEventListener("halcyon:webhook-config-updated", onUpdated);
    };
  }, []);

  // Stamina / Sanity Overcap Alert watcher (persisted cooldown + optional digest bundling)
  useEffect(() => {
    if (!prefs.staminaAlertsEnabled) return;
    const threshold = Math.max(50, Math.min(100, prefs.staminaAlertThresholdPct ?? 90));
    const resetBelow = Math.max(20, threshold - 10);
    const cooldownHours = webhookCfg?.stamina_cooldown_hours ?? 0;
    const cooldownMs = cooldownHours > 0 ? cooldownHours * 3600 * 1000 : 0;
    const batchDigest = webhookCfg?.batch_stamina_alerts ?? true;
    const mutedSet = new Set(
      (webhookCfg?.muted_games ?? []).map((g) => g.toLowerCase())
    );
    const nowMs = Date.now();

    type StaminaAlertRecord = { atMs: number; capped: boolean };
    let records: Record<string, StaminaAlertRecord> = {};
    try {
      const raw = localStorage.getItem("halcyon.staminaAlertedAt.v2");
      if (raw) records = JSON.parse(raw) as Record<string, StaminaAlertRecord>;
    } catch {
      records = {};
    }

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

    const discordBatch: Array<{
      game_id: string;
      game: string;
      resource_name: string;
      current: number;
      max: number;
      recovery_sec: number;
    }> = [];
    let changed = false;

    for (const c of checks) {
      if (c.max <= 0) continue;
      const pct = (c.cur / c.max) * 100;
      const rec = records[c.id];
      if (pct < resetBelow) {
        if (rec?.capped) {
          records[c.id] = { atMs: rec.atMs, capped: false };
          changed = true;
        }
        continue;
      }
      if (pct >= threshold) {
        const shouldFire =
          cooldownMs > 0
            ? !rec || nowMs - rec.atMs >= cooldownMs
            : !rec?.capped;
        if (!shouldFire) continue;

        records[c.id] = { atMs: nowMs, capped: true };
        changed = true;

        const shortName = GAMES[c.id].shortName;
        pushNotification(
          `${shortName} ${c.resource} near cap (${c.cur}/${c.max})`,
          "warning",
          c.cur >= c.max ? "Stamina is full." : undefined,
          false
        );

        const isMuted =
          mutedSet.has(c.id.toLowerCase()) ||
          mutedSet.has(GAMES[c.id].name.toLowerCase());
        if (prefs.staminaAlertDiscord && !isMuted) {
          discordBatch.push({
            game_id: c.id,
            game: GAMES[c.id].name,
            resource_name: c.resource,
            current: c.cur,
            max: c.max,
            recovery_sec: c.recSec,
          });
        }
      }
    }

    if (changed) {
      try {
        localStorage.setItem("halcyon.staminaAlertedAt.v2", JSON.stringify(records));
      } catch {
        // ignore storage quota errors
      }
    }

    if (discordBatch.length > 0) {
      if (batchDigest && discordBatch.length >= 2) {
        sendStaminaDigest(discordBatch).catch(() => {});
      } else {
        for (const item of discordBatch) {
          sendStaminaAlert({
            game: item.game,
            resourceName: item.resource_name,
            current: item.current,
            max: item.max,
            recoverySec: item.recovery_sec,
          }).catch(() => {});
        }
      }
    }
  }, [
    prefs.staminaAlertsEnabled,
    prefs.staminaAlertThresholdPct,
    prefs.staminaAlertDiscord,
    webhookCfg,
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

  const handleConnectMorimens = async (uid: string) => {
    try {
      const st = await saveMorimensUid(uid);
      setMorimensStatus(st);
      toast.success(
        `Linked Morimens profile${st.account?.name ? ` (${st.account.name})` : ""}`
      );
      refreshMorimensProfile(true);
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : typeof err === "string"
          ? err
          : "Could not link Morimens UID"
      );
      throw err;
    }
  };

  const handleDisconnectMorimens = async () => {
    try {
      await disconnectMorimens();
      setMorimensStatus({ connected: false, account: null });
      setMorimensProfile(null);
      toast.message("Disconnected Morimens profile");
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : typeof err === "string"
          ? err
          : "Could not disconnect Morimens"
      );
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

  // Live game process watcher & playtime sync (Steam / Collapse style)
  useEffect(() => {
    let mounted = true;
    let unlisten: (() => void) | null = null;

    const applySnapshot = (games: Record<string, GameRuntimeEntry>) => {
      if (!mounted) return;
      setGameRuntimeMap(games);
      setRuntimeSyncedAtMs(Date.now());
      setRuntimeNowMs(Date.now());
      setLaunchingGame((cur) => (cur && games[cur]?.running ? null : cur));
      setStoppingGame((cur) => (cur && !games[cur]?.running ? null : cur));
    };

    getGameRuntimeStatus()
      .then((snap) => applySnapshot(snap.games))
      .catch(() => {});

    onGameRuntime((snap) => applySnapshot(snap.games))
      .then((fn) => {
        if (mounted) unlisten = fn;
        else fn();
      })
      .catch(() => {});

    const pollId = window.setInterval(() => {
      if (!document.hidden) {
        getGameRuntimeStatus()
          .then((snap) => applySnapshot(snap.games))
          .catch(() => {});
      }
    }, 15_000);

    return () => {
      mounted = false;
      window.clearInterval(pollId);
      unlisten?.();
    };
  }, []);

  const anyGameRunning = useMemo(
    () => Object.values(gameRuntimeMap).some((g) => g.running),
    [gameRuntimeMap]
  );

  useEffect(() => {
    if (!anyGameRunning) return;
    const id = window.setInterval(() => {
      setRuntimeNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [anyGameRunning]);

  const liveGameRuntime = useMemo<Record<string, GameRuntimeEntry>>(() => {
    const extraSecs = Math.max(0, Math.floor((runtimeNowMs - runtimeSyncedAtMs) / 1000));
    if (extraSecs === 0 || !anyGameRunning) return gameRuntimeMap;
    const out: Record<string, GameRuntimeEntry> = {};
    for (const [k, entry] of Object.entries(gameRuntimeMap)) {
      out[k] = entry.running
        ? {
            ...entry,
            current_session_secs: entry.current_session_secs + extraSecs,
            total_seconds: entry.total_seconds + extraSecs,
            today_seconds: entry.today_seconds + extraSecs,
            week_seconds: entry.week_seconds + extraSecs,
          }
        : entry;
    }
    return out;
  }, [gameRuntimeMap, runtimeNowMs, runtimeSyncedAtMs, anyGameRunning]);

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

  const handleLaunchBotUpdater = useCallback(
    async (game: GameId) => {
      const meta = GAMES[game];
      const method = prefs.botUpdateMethod;
      const mirror =
        prefs.botUpdateMirror === "custom"
          ? prefs.customMirrorUrl
          : prefs.botUpdateMirror;
      const toastId = toast.loading(
        method === "launcher"
          ? `Launching ${meta.botName} updater...`
          : `Updating ${meta.botName} silently via Git / GitHub...`
      );
      try {
        const msg = await launchBotUpdater(game, method, mirror);
        toast.success(msg, { id: toastId });
        if (method === "silent") {
          handleCheckUpdates();
        }
      } catch (err) {
        toast.error(
          typeof err === "string" ? err : `Could not update ${meta.botName}`,
          { id: toastId }
        );
      }
    },
    [
      prefs.botUpdateMethod,
      prefs.botUpdateMirror,
      prefs.customMirrorUrl,
      handleCheckUpdates,
    ]
  );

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
  const updatesCount = updates?.filter((u) => u.update_available).length ?? 0;

  return (
    <VisualPrefsContext.Provider value={effectiveVisualPrefs}>
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <Toaster
        theme="dark"
        position="bottom-right"
        closeButton
        icons={{
          success: <CheckCircle2 className="h-4 w-4 text-[var(--tone-success)]" />,
          warning: <AlertTriangle className="h-4 w-4 text-[var(--tone-warning)]" />,
          error: <XCircle className="h-4 w-4 text-[var(--tone-error)]" />,
          info: <Info className="h-4 w-4 text-[var(--tone-info)]" />,
          loading: (
            <span className="inline-flex h-4 w-4 items-center justify-center">
              <ThinkingOrb variant="braille" color="#d6b46a" size="md" />
            </span>
          ),
        }}
        toastOptions={{
          style: {
            background: "var(--bg-surface)",
            color: "var(--text-primary)",
          },
        }}
      />

      <Titlebar
        activeRunGame={activeRunGame}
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
          prefs={prefs}
          autostart={autostart}
          onApplyPrefs={handleChangePrefs}
          onAutostartUpdated={setAutostartState}
          onScheduleUpdated={setSchedule}
          onComplete={handleCompleteOnboarding}
          onLogNotification={(title, kind, detail) =>
            pushNotification(title, kind, detail, false)
          }
        />
      ) : (
        <div className="relative flex flex-1 min-h-0 bg-[var(--bg-sidebar)]">
          {/* Stationary sidebar underneath: main page curtains smoothly over it between 232px and 56px icon rail */}
          <aside
            className={cn(
              "sidebar-shell relative z-0 shrink-0 overflow-hidden bg-[var(--bg-sidebar)]",
              sidebarOpen ? "w-[232px]" : "w-[56px]",
              dashboardArrive ? "animate-sidebar-arrive" : ""
            )}
          >
            {/* Organic Ask-style dithered texture at the bottom of the sidebar */}
            <DitherTexture
              variant="sidebar"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-32 w-full"
            />

            {/* Unified stationary 232px sidebar: every icon sits in the exact left 12px..44px lane so expanding/collapsing morphs seamlessly with zero jump */}
            <div
              ref={sidebarRailRef}
              className="relative z-10 flex h-full w-[232px] flex-col justify-between px-3 py-2.5 overflow-hidden"
            >
              {/* Single gliding active selection highlight pill covering Hub, Games, Updates & Settings */}
              <span
                aria-hidden="true"
                style={{
                  transform: `translate3d(0, ${sidebarPill.top}px, 0)`,
                  height: `${sidebarPill.height}px`,
                  width: sidebarOpen
                    ? page === "settings"
                      ? "170px"
                      : "208px"
                    : "32px",
                  opacity: sidebarPill.visible ? 1 : 0,
                  transition:
                    "transform 220ms var(--ease-drawer), height 220ms var(--ease-drawer), width 220ms var(--ease-drawer), opacity 160ms var(--ease-out)",
                }}
                className="pointer-events-none absolute left-3 top-0 z-0 rounded-lg bg-[var(--bg-hover)]"
              />

              {/* Top: Search + Open Automation folder (folder curtains under <main> when collapsed) */}
              <div className="relative z-10 mb-2.5 flex shrink-0 items-center">
                <button
                  type="button"
                  onClick={() => setCmdOpen(true)}
                  title={!sidebarOpen ? "Quick actions (Ctrl+K)" : undefined}
                  aria-label="Quick actions"
                  className={cn(
                    "btn-press flex h-8 shrink-0 items-center overflow-hidden rounded-lg border text-[12px] text-[var(--text-muted)] transition-[width,background-color,border-color,color] duration-[220ms] ease-[var(--ease-drawer)] hover:text-[var(--text-primary)]",
                    sidebarOpen
                      ? "w-[170px] border-[var(--border-hairline)] bg-[var(--bg-surface)] pr-2 hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                      : "w-8 border-transparent bg-transparent hover:bg-[var(--bg-elevated)]"
                  )}
                >
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center">
                    <Search className="h-3.5 w-3.5" />
                  </span>
                  <span
                    className={cn(
                      "flex flex-1 min-w-0 items-center justify-between gap-2 transition-opacity duration-150",
                      sidebarOpen ? "opacity-100" : "opacity-0 pointer-events-none"
                    )}
                  >
                    <span className="truncate">Search...</span>
                    <kbd className="font-mono-tech shrink-0 rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--text-subtle)]">
                      Ctrl+K
                    </kbd>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenFolder}
                  tabIndex={sidebarOpen ? 0 : -1}
                  aria-hidden={!sidebarOpen}
                  title="Open C:\Automation folder"
                  aria-label="Open C:\Automation folder"
                  className={cn(
                    "btn-press ml-1.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-opacity duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]",
                    sidebarOpen ? "opacity-100" : "opacity-0 pointer-events-none"
                  )}
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Scrollable middle navigation: Hub, Games, Coming soon */}
              <div
                ref={sidebarScrollRef}
                className={cn(
                  "relative z-10 flex flex-1 flex-col min-h-0 overflow-y-auto",
                  sidebarOpen ? "pr-0.5" : "no-scrollbar"
                )}
              >
                <nav ref={sidebarNavRef} className="relative space-y-2.5">
                  {/* Hub */}
                  <div className="relative z-10">
                    <div className="collapsible-grid" data-open={sidebarOpen}>
                      <div>
                        <button
                          type="button"
                          onClick={() => toggleGroup("hub")}
                          tabIndex={sidebarOpen ? 0 : -1}
                          className="group flex w-[208px] items-center justify-between px-2 pb-1 text-[11px] font-medium text-[var(--text-subtle)] hover:text-[var(--text-secondary)]"
                        >
                          <span>Hub</span>
                          <ChevronDown
                            className={cn(
                              "h-3 w-3 transition-transform duration-200 ease-[var(--ease-out)]",
                              collapsedGroups.hub ? "-rotate-90" : ""
                            )}
                          />
                        </button>
                      </div>
                    </div>
                    <div
                      className="collapsible-grid"
                      data-open={!sidebarOpen || !collapsedGroups.hub}
                    >
                      <div className="space-y-1">
                        <button
                          ref={(el) => {
                            sidebarItemRefs.current["overview"] = el;
                          }}
                          type="button"
                          onClick={() => setPage("overview")}
                          title={!sidebarOpen ? "Overview" : undefined}
                          aria-label="Overview"
                          className={cn(
                            "btn-press flex h-8 items-center overflow-hidden rounded-lg text-[13px] transition-[width,background-color,color] duration-[220ms] ease-[var(--ease-drawer)]",
                            sidebarOpen ? "w-[208px] pr-2.5" : "w-8",
                            page === "overview"
                              ? "text-[var(--text-primary)] font-medium"
                              : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/75 hover:text-[var(--text-primary)]"
                          )}
                        >
                          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center">
                            <LayoutGrid className="h-[15px] w-[15px]" />
                          </span>
                          <span
                            className={cn(
                              "truncate transition-opacity duration-150",
                              sidebarOpen ? "opacity-100" : "opacity-0 pointer-events-none"
                            )}
                          >
                            Overview
                          </span>
                        </button>

                        <button
                          ref={(el) => {
                            sidebarItemRefs.current["routines"] = el;
                          }}
                          type="button"
                          onClick={() => setPage("routines")}
                          title={!sidebarOpen ? "Routines" : undefined}
                          aria-label="Routines"
                          className={cn(
                            "btn-press flex h-8 items-center overflow-hidden rounded-lg text-[13px] transition-[width,background-color,color] duration-[220ms] ease-[var(--ease-drawer)]",
                            sidebarOpen ? "w-[208px] pr-2.5" : "w-8",
                            page === "routines"
                              ? "text-[var(--text-primary)] font-medium"
                              : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/75 hover:text-[var(--text-primary)]"
                          )}
                        >
                          <span className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center">
                            <Workflow className="h-[15px] w-[15px]" />
                            {activeRoutineId && !sidebarOpen && (
                              <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--tone-info)]" />
                            )}
                          </span>
                          <span
                            className={cn(
                              "flex flex-1 min-w-0 items-center justify-between gap-2 transition-opacity duration-150",
                              sidebarOpen ? "opacity-100" : "opacity-0 pointer-events-none"
                            )}
                          >
                            <span className="truncate">Routines</span>
                            {activeRoutineId && (
                              <ThinkingOrb variant="braille" color="#7E97B8" />
                            )}
                          </span>
                        </button>

                        <button
                          ref={(el) => {
                            sidebarItemRefs.current["history"] = el;
                          }}
                          type="button"
                          onClick={() => setPage("history")}
                          title={!sidebarOpen ? "History" : undefined}
                          aria-label="History"
                          className={cn(
                            "btn-press flex h-8 items-center overflow-hidden rounded-lg text-[13px] transition-[width,background-color,color] duration-[220ms] ease-[var(--ease-drawer)]",
                            sidebarOpen ? "w-[208px] pr-2.5" : "w-8",
                            page === "history"
                              ? "text-[var(--text-primary)] font-medium"
                              : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/75 hover:text-[var(--text-primary)]"
                          )}
                        >
                          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center">
                            <History className="h-[15px] w-[15px]" />
                          </span>
                          <span
                            className={cn(
                              "truncate transition-opacity duration-150",
                              sidebarOpen ? "opacity-100" : "opacity-0 pointer-events-none"
                            )}
                          >
                            History
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Subtle hairline separator visible in collapsed rail between Hub and Games */}
                  <div
                    aria-hidden="true"
                    className={cn(
                      "h-px bg-[var(--border-hairline)] transition-[width,opacity,margin] duration-[200ms] ease-[var(--ease-out)]",
                      sidebarOpen ? "my-0 w-0 opacity-0" : "my-1.5 w-8 opacity-100"
                    )}
                  />

                  {/* Games — dot glides smoothly to corner badge while monogram fades in on collapse */}
                  <div className="relative z-10">
                    <div className="collapsible-grid" data-open={sidebarOpen}>
                      <div>
                        <button
                          type="button"
                          onClick={() => toggleGroup("games")}
                          tabIndex={sidebarOpen ? 0 : -1}
                          className="group flex w-[208px] items-center justify-between px-2 pb-1 text-[11px] font-medium text-[var(--text-subtle)] hover:text-[var(--text-secondary)]"
                        >
                          <span>Games</span>
                          <ChevronDown
                            className={cn(
                              "h-3 w-3 transition-transform duration-200 ease-[var(--ease-out)]",
                              collapsedGroups.games ? "-rotate-90" : ""
                            )}
                          />
                        </button>
                      </div>
                    </div>
                    <div
                      className="collapsible-grid"
                      data-open={!sidebarOpen || !collapsedGroups.games}
                    >
                      <div className="space-y-1">
                        {sidebarGames.map((game) => {
                          const active = page === game.id;
                          const isBotRunningThis =
                            activeRunGame === game.id || activeRunGame === "All";
                          const isGameOpenThis = Boolean(liveGameRuntime[game.id]?.running);
                          const isRunningThis = isBotRunningThis || isGameOpenThis;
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
                              : game.id === "Morimens"
                              ? "MR"
                              : "ZZ";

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
                              aria-label={game.name}
                              className={cn(
                                "btn-press relative flex h-8 items-center overflow-hidden rounded-lg text-[13px] transition-[width,background-color,color] duration-[220ms] ease-[var(--ease-drawer)]",
                                sidebarOpen ? "w-[208px] pr-2.5" : "w-8",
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

                              {/* Anchored 32x32 morphing slot: center dot <-> monogram + corner status dot */}
                              <span className="relative z-10 inline-flex h-8 w-8 shrink-0 items-center justify-center">
                                <span
                                  aria-hidden={sidebarOpen}
                                  className={cn(
                                    "font-mono-tech text-[10.5px] font-semibold leading-none tracking-[-0.02em] transition-[opacity,transform] duration-[200ms] ease-[var(--ease-out)]",
                                    sidebarOpen
                                      ? "opacity-0 scale-75"
                                      : "opacity-100 scale-100"
                                  )}
                                  style={{
                                    color: active || isRunningThis ? game.accent : undefined,
                                  }}
                                >
                                  {mono}
                                </span>
                                <span
                                  className="pointer-events-none absolute h-2 w-2 rounded-full transition-[transform,background-color,opacity] duration-[220ms] ease-[var(--ease-drawer)]"
                                  style={{
                                    transform: sidebarOpen
                                      ? "translate3d(0, 0, 0) scale(1)"
                                      : "translate3d(10px, -10px, 0) scale(0.75)",
                                    backgroundColor: sidebarOpen
                                      ? active || isRunningThis
                                        ? game.accent
                                        : "var(--border-strong)"
                                      : isRunningThis
                                      ? game.accent
                                      : todayStatus === "success"
                                      ? "var(--tone-success)"
                                      : todayStatus === "failed"
                                      ? "var(--tone-warning)"
                                      : game.accent,
                                    opacity: sidebarOpen
                                      ? 1
                                      : active || isRunningThis || todayStatus
                                      ? 1
                                      : 0.5,
                                  }}
                                />
                              </span>

                              <span
                                className={cn(
                                  "relative z-10 flex flex-1 min-w-0 items-center justify-between gap-1.5 transition-opacity duration-150",
                                  sidebarOpen ? "opacity-100" : "opacity-0 pointer-events-none"
                                )}
                              >
                                <span className="truncate">{game.name}</span>
                                <span className="shrink-0 flex items-center">
                                  {isRunningThis ? (
                                    <ThinkingOrb variant="braille" color={game.accent} />
                                  ) : todayStatus === "success" ? (
                                    <Check
                                      className="h-3.5 w-3.5 text-[var(--tone-success)]"
                                      aria-label="Completed today"
                                    />
                                  ) : todayStatus === "failed" ? (
                                    <AlertCircle
                                      className="h-3.5 w-3.5 text-[var(--tone-warning)]"
                                      aria-label="Needs attention"
                                    />
                                  ) : null}
                                </span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Coming soon — smoothly folds away in collapsed icon rail */}
                  <div className="collapsible-grid relative z-10" data-open={sidebarOpen}>
                    <div>
                      <button
                        type="button"
                        onClick={() => toggleGroup("comingSoon")}
                        tabIndex={sidebarOpen ? 0 : -1}
                        className="group flex w-[208px] items-center justify-between px-2 pb-1 text-[11px] font-medium text-[var(--text-subtle)] hover:text-[var(--text-secondary)]"
                      >
                        <span>Coming soon</span>
                        <ChevronDown
                          className={cn(
                            "h-3 w-3 transition-transform duration-200 ease-[var(--ease-out)]",
                            collapsedGroups.comingSoon ? "-rotate-90" : ""
                          )}
                        />
                      </button>
                      <div
                        className="collapsible-grid"
                        data-open={!collapsedGroups.comingSoon}
                      >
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
                                tabIndex={sidebarOpen ? 0 : -1}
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
                                  "btn-press relative overflow-hidden flex h-8 w-[208px] items-center rounded-lg pr-2.5 text-[12.5px]",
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
                                <span className="relative z-10 inline-flex h-8 w-8 shrink-0 items-center justify-center">
                                  <span
                                    className="h-1.5 w-1.5 rounded-full opacity-80"
                                    style={{
                                      backgroundColor: active
                                        ? game.accent
                                        : "var(--border-strong)",
                                    }}
                                  />
                                </span>
                                <span className="relative z-10 truncate">{game.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                </nav>
              </div>

              {/* Bottom: Unified Updates & Settings Rail */}
              <div className="relative z-10 shrink-0 pt-2">
                {/* Morphing bottom divider */}
                <div
                  aria-hidden="true"
                  className={cn(
                    "mb-2 h-px bg-[var(--border-subtle)] transition-[width] duration-[220ms] ease-[var(--ease-drawer)]",
                    sidebarOpen ? "w-[208px]" : "w-8"
                  )}
                />

                <div className="space-y-1">
                  {/* Updates — stays anchored in the left 32px lane & participates in gliding sidebarPill */}
                  <button
                    ref={(el) => {
                      sidebarItemRefs.current["updates"] = el;
                    }}
                    type="button"
                    onClick={() => setPage("updates")}
                    title={
                      !sidebarOpen
                        ? updatesCount > 0
                          ? `Updates (${updatesCount} available)`
                          : "Updates"
                        : undefined
                    }
                    aria-label="Updates"
                    className={cn(
                      "btn-press relative z-10 flex h-8 items-center overflow-hidden rounded-lg text-[13px] transition-[width,background-color,color] duration-[220ms] ease-[var(--ease-drawer)]",
                      sidebarOpen ? "w-[208px]" : "w-8",
                      page === "updates"
                        ? "text-[var(--text-primary)] font-medium"
                        : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/75 hover:text-[var(--text-primary)]"
                    )}
                  >
                    <span className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center">
                      <ArrowDownCircle className="h-[15px] w-[15px]" />
                      {!sidebarOpen && updatesCount > 0 && (
                        <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--tone-warning)]" />
                      )}
                    </span>
                    <span
                      className={cn(
                        "flex flex-1 min-w-0 items-center justify-between transition-opacity duration-150",
                        sidebarOpen ? "opacity-100" : "opacity-0 pointer-events-none"
                      )}
                    >
                      <span className="truncate">Updates</span>
                      {updatesCount > 0 && (
                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center">
                          <span className="tabular-nums-ui inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-md bg-[var(--tone-warning)]/14 px-1 text-[10.5px] font-medium leading-none text-[var(--tone-warning)]">
                            {updatesCount}
                          </span>
                        </span>
                      )}
                    </span>
                  </button>

                  {/* Settings (anchored at left & participates in gliding sidebarPill) + Cleanup (curtains under <main> when collapsed) */}
                  <div className="flex items-center">
                    <button
                      ref={(el) => {
                        sidebarItemRefs.current["settings"] = el;
                      }}
                      type="button"
                      onClick={() => {
                        setSettingsInitialCategory("appearance");
                        setPage("settings");
                      }}
                      title={!sidebarOpen ? "Settings" : undefined}
                      aria-label="Settings"
                      className={cn(
                        "btn-press relative z-10 flex h-8 shrink-0 items-center overflow-hidden rounded-lg text-[13px] transition-[width,background-color,color] duration-[220ms] ease-[var(--ease-drawer)]",
                        sidebarOpen ? "w-[170px] pr-2.5" : "w-8",
                        page === "settings"
                          ? "text-[var(--text-primary)] font-medium"
                          : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/75 hover:text-[var(--text-primary)]"
                      )}
                    >
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center">
                        <SettingsIcon className="h-[15px] w-[15px]" />
                      </span>
                      <span
                        className={cn(
                          "truncate transition-opacity duration-150",
                          sidebarOpen ? "opacity-100" : "opacity-0 pointer-events-none"
                        )}
                      >
                        Settings
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={activeRunGame !== null}
                      onClick={handleCleanup}
                      tabIndex={sidebarOpen ? 0 : -1}
                      aria-hidden={!sidebarOpen}
                      title="Clean up leftover game & bot processes"
                      aria-label="Clean up leftover processes"
                      className={cn(
                        "btn-press ml-1.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-opacity duration-150 hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-35",
                        sidebarOpen ? "opacity-100" : "opacity-0 pointer-events-none"
                      )}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </aside>

          {/* Main Content — elevated curtain sheet that slides smoothly over the stationary sidebar */}
          <main className="sidebar-curtain-page relative z-10 flex flex-1 min-w-0 flex-col border-l border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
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
                accountConnected={{
                  hoyolab: hoyolabStatus ? hoyolabStatus.connected : null,
                  endfield: endfieldStatus ? endfieldStatus.connected : null,
                  arknights: arknightsStatus ? arknightsStatus.connected : null,
                  nikke: nikkeStatus ? nikkeStatus.connected : null,
                  morimens: morimensStatus ? morimensStatus.connected : null,
                }}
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
                morimensProfile={morimensProfile}
                arknightsNotes={arknightsNotes}
                arknightsSyncing={arknightsSyncing}
                onRefreshArknights={() => refreshArknightsNotes(false)}
                routines={routines}
                activeRunGame={activeRunGame}
                logs={logs}
                onRun={handleRun}
                onLaunchGame={handleLaunchGame}
                onStopGame={handleStopGame}
                gameRuntime={liveGameRuntime}
                launchingGame={launchingGame}
                stoppingGame={stoppingGame}
                onRunRoutine={handleRunRoutine}
                activeRoutineId={activeRoutineId}
                onStopRoutine={handleStop}
                serverRegion={serverRegion}
                onServerRegionChange={handleServerRegionChange}
                quickNotes={quickNotes}
                onChangeQuickNotes={handleChangeQuickNotes}
                autoClaimDailyCheckins={prefs.autoClaimDailyCheckins}
                halcyonUpdateAvailable={
                  halcyonUpdate?.update_available
                    ? halcyonUpdate.latest_version
                    : null
                }
                onOpenRoutines={() => setPage("routines")}
                onOpenHistory={() => setPage("history")}
                onOpenSettings={() => {
                  setSettingsInitialCategory("accounts");
                  setPage("settings");
                }}
                onOpenUpdates={() => setPage("updates")}
                onLaunchUpdater={handleLaunchBotUpdater}
                onApplyLayoutPreset={handleApplyLayoutPreset}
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
              page === "Nikke" ||
              page === "Morimens") && (
              <GameDetailView
                gameId={page}
                accountConnected={
                  page === "Endfield"
                    ? endfieldStatus
                      ? endfieldStatus.connected
                      : null
                    : page === "Nikke"
                    ? nikkeStatus
                      ? nikkeStatus.connected
                      : null
                    : page === "Morimens"
                    ? morimensStatus
                      ? morimensStatus.connected
                      : null
                    : page === "Arknights"
                    ? arknightsStatus
                      ? arknightsStatus.connected
                      : null
                    : hoyolabStatus
                    ? hoyolabStatus.connected
                    : null
                }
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
                morimensProfile={morimensProfile}
                morimensSyncing={morimensSyncing}
                onConnectMorimens={handleConnectMorimens}
                onDisconnectMorimens={handleDisconnectMorimens}
                onRefreshMorimens={() => refreshMorimensProfile(false)}
                arknightsNotes={arknightsNotes}
                arknightsSyncing={arknightsSyncing}
                onRefreshArknights={() => refreshArknightsNotes(false)}
                activeRunGame={activeRunGame}
                logs={logs}
                onRun={handleRun}
                onLaunchGame={handleLaunchGame}
                onStopGame={handleStopGame}
                gameRuntime={liveGameRuntime[page] ?? null}
                isLaunchingGame={launchingGame === page}
                isStoppingGame={stoppingGame === page}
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
                onConnectHoyolab={handleConnectHoyolab}
                onConnectEndfield={handleConnectEndfield}
                onConnectNikke={handleConnectNikke}
                onOpenSettings={() => {
                  setSettingsInitialCategory("accounts");
                  setPage("settings");
                }}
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
                morimensStatus={morimensStatus}
                morimensSyncing={morimensSyncing}
                onConnectMorimens={handleConnectMorimens}
                onDisconnectMorimens={handleDisconnectMorimens}
                onRefreshMorimens={() => refreshMorimensProfile(false)}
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
                initialCategory={settingsInitialCategory}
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
          morimensProfile={morimensProfile}
          arknightsNotes={arknightsNotes}
          runtime={
            hoveredGame.kind === "active"
              ? liveGameRuntime[hoveredGame.id]
              : undefined
          }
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
          onNavigate={setPage}
          onRun={handleRun}
          onRunRoutine={handleRunRoutine}
          onStop={handleStop}
          onCleanup={handleCleanup}
          onOpenFolder={handleOpenFolder}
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
              className="boot-veil-ring pointer-events-none absolute -inset-6 rounded-full border border-[var(--border-strong)]"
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
