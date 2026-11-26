import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  LayoutGrid,
  Settings as SettingsIcon,
  X,
  Copy,
  Check,
  Search,
  History,
  Clock,
  ArrowDownCircle,
  FolderOpen,
  AlertCircle,
  ChevronDown,
} from "lucide-react";
import { Toaster, toast } from "sonner";
import { Titlebar } from "./components/Titlebar";
import { Onboarding } from "./components/Onboarding";
import {
  DEFAULT_OVERVIEW_SECTIONS,
  GameDetailView,
  OverviewView,
  SettingsView,
  type OverviewSectionConfig,
  type ThemePreference,
} from "./components/HubViews";
import {
  DEFAULT_APP_PREFERENCES,
  VisualPrefsContext,
  resolveVisualPrefs,
  type AppPreferences,
} from "./lib/preferences";
import {
  HistoryView,
  ScheduleView,
  UpdatesView,
} from "./components/SystemViews";
import { ComingSoonView } from "./components/ComingSoonView";
import { CommandPalette, type CommandPage } from "./components/CommandPalette";
import { ImageLightbox } from "./components/ImageLightbox";
import { ThinkingOrb } from "./components/ThinkingOrb";
import { DitherTexture, SidebarPillDither } from "./components/DitherTexture";
import { GameHoverCard, type HoveredSidebarGame } from "./components/GameHoverCard";
import { TooltipLayer } from "./components/TooltipLayer";
import {
  checkBotUpdates,
  cleanupProcesses,
  disconnectHoyolab,
  fetchHoyolabNotes,
  getAutostartStatus,
  getHoyolabStatus,
  getRunHistory,
  getRunnerStatus,
  getSchedule,
  listScreenshots,
  onRunnerLog,
  onRunnerState,
  openAutomationFolder,
  readBotLog,
  readRunLog,
  runDailies,
  saveHoyolabCookie,
  scanEnvironment,
  setAutostart,
  setHoyolabAccount,
  setMinimizeToTray,
  stopDailies,
  type AutostartStatus,
  type BotUpdateInfo,
  type EnvironmentScan,
  type HoyolabNotesResponse,
  type HoyolabStatus,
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
const STORAGE_PINNED = "halcyon.pinned.v1";
const STORAGE_SECTIONS = "halcyon.overview.sections.v1";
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
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  return ["GenshinImpact", "StarRail", "ZenlessZoneZero"];
}

function loadPinnedGames(): GameId[] {
  try {
    const raw = localStorage.getItem(STORAGE_PINNED);
    if (raw) {
      const parsed = JSON.parse(raw) as GameId[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return ["GenshinImpact", "StarRail", "ZenlessZoneZero"];
}

function loadOverviewSections(): OverviewSectionConfig[] {
  try {
    const raw = localStorage.getItem(STORAGE_SECTIONS);
    if (raw) {
      const parsed = JSON.parse(raw) as OverviewSectionConfig[];
      if (Array.isArray(parsed) && parsed.length === DEFAULT_OVERVIEW_SECTIONS.length) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return DEFAULT_OVERVIEW_SECTIONS;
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
    () => localStorage.getItem(STORAGE_ONBOARDED) === "true"
  );
  const [enabledGames, setEnabledGames] = useState<GameId[]>(loadEnabledGames);
  const [pinnedGames, setPinnedGames] = useState<GameId[]>(loadPinnedGames);
  const [overviewSections, setOverviewSections] =
    useState<OverviewSectionConfig[]>(loadOverviewSections);
  const [collapsedGroups, setCollapsedGroups] =
    useState<Record<string, boolean>>(loadCollapsedGroups);
  const [statusCollapsed, setStatusCollapsed] = useState<boolean>(
    () => localStorage.getItem(STORAGE_STATUS_COLLAPSED) === "true"
  );
  const [prefs, setPrefs] = useState<AppPreferences>(loadPrefs);
  const effectiveVisualPrefs = useMemo(() => resolveVisualPrefs(prefs), [prefs]);
  const notifyOnFinishRef = useRef(prefs.notifyOnFinish);
  notifyOnFinishRef.current = prefs.notifyOnFinish;

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(
    () => localStorage.getItem(STORAGE_SIDEBAR_OPEN) !== "false"
  );
  const [navState, setNavState] = useState<{
    stack: CommandPage[];
    index: number;
  }>({ stack: ["overview"], index: 0 });
  const page = navState.stack[navState.index] ?? "overview";
  const canGoBack = navState.index > 0;
  const canGoForward = navState.index < navState.stack.length - 1;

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
    setSidebarOpen((prev) => {
      const next = !prev;
      localStorage.setItem(STORAGE_SIDEBAR_OPEN, String(next));
      return next;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        handleToggleSidebar();
      } else if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        handleGoBack();
      } else if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        handleGoForward();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleToggleSidebar, handleGoBack, handleGoForward]);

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
  const [hoyolabSyncing, setHoyolabSyncing] = useState(false);
  const [updates, setUpdates] = useState<BotUpdateInfo[] | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);

  const [activeRunGame, setActiveRunGame] = useState<string | null>(null);
  const [logs, setLogs] = useState<RunnerLogEvent[]>([]);
  const [lightbox, setLightbox] = useState<{
    src: string;
    label: string;
    filePath?: string | null;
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
      if (!nav || !btn || !sidebarOpen) {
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

  const handleTogglePin = (id: GameId) => {
    setPinnedGames((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((g) => g !== id) : [...prev, id];
      localStorage.setItem(STORAGE_PINNED, JSON.stringify(next));
      toast.message(
        exists
          ? `Unpinned ${GAMES[id].shortName} from Overview`
          : `Pinned ${GAMES[id].shortName} to Overview`
      );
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

  const handleChangeSections = (next: OverviewSectionConfig[]) => {
    setOverviewSections(next);
    localStorage.setItem(STORAGE_SECTIONS, JSON.stringify(next));
  };

  const refreshHoyolabNotes = useCallback(async (silent = true) => {
    setHoyolabSyncing(true);
    try {
      const res = await fetchHoyolabNotes();
      setHoyolabNotes(res);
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

  const refreshData = useCallback(async () => {
    try {
      const [env, hist, shots, sched, status, autoStatus, hoyoStatus] =
        await Promise.all([
          scanEnvironment(),
          getRunHistory(),
          listScreenshots(),
          getSchedule(),
          getRunnerStatus(),
          getAutostartStatus(),
          getHoyolabStatus(),
        ]);
      setScan(env);
      setHistory(hist);
      setScreenshots(shots);
      setSchedule(sched);
      setActiveRunGame(status?.game ?? null);
      setAutostartState(autoStatus);
      setHoyolabStatus(hoyoStatus);
      if (hoyoStatus.connected) {
        refreshHoyolabNotes(true);
      }
    } finally {
      setInitialLoading(false);
    }
  }, [refreshHoyolabNotes]);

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

  const handleDisconnectHoyolab = async () => {
    try {
      await disconnectHoyolab();
      setHoyolabStatus({ connected: false, accounts: [], selected_uids: {} });
      setHoyolabNotes(null);
      toast.message("Disconnected HoYoLAB");
    } catch (err) {
      toast.error(typeof err === "string" ? err : "Could not disconnect HoYoLAB");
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

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  useEffect(() => {
    let unlistenLog: (() => void) | undefined;
    let unlistenState: (() => void) | undefined;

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
        if (ev.message && notifyOnFinishRef.current) {
          if (ev.exit_code === 0) {
            toast.success(ev.message);
          } else {
            toast.message(ev.message);
          }
        }
        getRunHistory().then(setHistory).catch(() => {});
        listScreenshots().then(setScreenshots).catch(() => {});
        scanEnvironment().then(setScan).catch(() => {});
      }
    }).then((fn) => {
      unlistenState = fn;
    });

    return () => {
      unlistenLog?.();
      unlistenState?.();
    };
  }, []);

  const handleCheckUpdates = useCallback(async () => {
    setCheckingUpdates(true);
    try {
      const res = await checkBotUpdates();
      setUpdates(res);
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
    localStorage.setItem(STORAGE_PINNED, JSON.stringify(selected));
    setEnabledGames(selected);
    setPinnedGames(selected);
    setOnboarded(true);
    setPage("overview");
    refreshData();
  };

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
      toast.message(
        target === "All"
          ? "Started all dailies"
          : `Started ${GAMES[target].shortName} dailies`
      );
    } catch (err) {
      toast.error(typeof err === "string" ? err : "Failed to start dailies");
    }
  };

  const handleStop = async () => {
    try {
      await stopDailies();
      toast.message("Stopped active run");
    } catch (err) {
      toast.error(typeof err === "string" ? err : "Failed to stop run");
    }
  };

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
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <Toaster
        theme={resolvedTheme}
        position="bottom-right"
        toastOptions={{
          style: {
            background: "var(--bg-surface)",
            border: "1px solid var(--border-strong)",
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
        sidebarOpen={sidebarOpen}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        onToggleSidebar={() => {
          clearHoverTimers();
          setHoveredGame(null);
          handleToggleSidebar();
        }}
        onGoBack={handleGoBack}
        onGoForward={handleGoForward}
        onToggleTheme={handleToggleTheme}
        onClickBrand={() => {
          if (onboarded) setPage("overview");
        }}
        onClickActivePill={() => {
          if (!onboarded) return;
          if (activeRunGame && activeRunGame in GAMES) {
            setPage(activeRunGame as GameId);
          } else {
            setPage("overview");
          }
        }}
      />

      {!onboarded ? (
        <Onboarding onComplete={handleCompleteOnboarding} />
      ) : (
        <div className="flex flex-1 min-h-0">
          {/* Linear-style Left Sidebar: smoothly morphs between 232px full sidebar and 56px icon rail */}
          <aside
            className={cn(
              "sidebar-shell relative shrink-0 overflow-hidden border-r border-[var(--border-hairline)] bg-[var(--bg-sidebar)]",
              sidebarOpen ? "w-[232px]" : "w-[56px]"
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
                    className="btn-press group mb-1 inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                  >
                    <Search className="h-4 w-4 transition-transform duration-200 ease-[var(--ease-out)] group-hover:scale-110" />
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

                  <button
                    type="button"
                    onClick={() => setPage("schedule")}
                    title="Schedule"
                    aria-label="Schedule"
                    className={cn(
                      "btn-press group inline-flex h-9 w-9 items-center justify-center rounded-xl",
                      page === "schedule"
                        ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                        : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    <Clock className="h-4 w-4 transition-transform duration-250 ease-[var(--ease-out)] group-hover:rotate-12" />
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
                              ? "#10b981"
                              : todayStatus === "failed"
                              ? "#f59e0b"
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
                      <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-amber-500" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenFolder}
                    title="Open C:\Automation folder"
                    aria-label="Open C:\Automation folder"
                    className="btn-press group inline-flex h-9 w-9 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                  >
                    <FolderOpen className="h-4 w-4 transition-transform duration-200 ease-[var(--ease-out)] group-hover:-rotate-6 group-hover:scale-105" />
                  </button>
                </div>
              </div>
            ) : (
            <div className="relative flex h-full w-[232px] flex-col justify-between px-2.5 py-2.5 overflow-hidden">

            <div className="relative z-10 flex flex-col min-h-0 overflow-y-auto pr-0.5">
              {/* Top Quick Action: Ctrl+K Command Palette trigger */}
              <button
                type="button"
                onClick={() => setCmdOpen(true)}
                className="btn-press group mb-3 flex h-8 w-full shrink-0 items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12px] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              >
                <span className="flex items-center gap-2">
                  <Search className="h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-out)] group-hover:scale-110" />
                  <span>Quick actions...</span>
                </span>
                <kbd className="font-mono-tech rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1 py-0.5 text-[10px] text-[var(--text-subtle)]">
                  Ctrl K
                </kbd>
              </button>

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

                {/* HUB (Overview, History, Schedule) */}
                <div className="relative z-10">
                  <button
                    type="button"
                    onClick={() => toggleGroup("hub")}
                    className="group flex w-full items-center justify-between px-2.5 pb-1 text-[10px] font-medium tracking-[0.06em] uppercase text-[var(--text-subtle)] hover:text-[var(--text-secondary)]"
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
                          "btn-press group flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px]",
                          page === "overview"
                            ? "text-[var(--text-primary)] font-medium"
                            : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/75 hover:text-[var(--text-primary)]"
                        )}
                      >
                        <LayoutGrid className="h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-out)] group-hover:scale-110" />
                        <span>Overview</span>
                      </button>

                      <button
                        ref={(el) => {
                          sidebarItemRefs.current["history"] = el;
                        }}
                        type="button"
                        onClick={() => setPage("history")}
                        className={cn(
                          "btn-press group flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px]",
                          page === "history"
                            ? "text-[var(--text-primary)] font-medium"
                            : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/75 hover:text-[var(--text-primary)]"
                        )}
                      >
                        <History className="h-3.5 w-3.5 transition-transform duration-250 ease-[var(--ease-out)] group-hover:-rotate-45" />
                        <span>History</span>
                      </button>

                      <button
                        ref={(el) => {
                          sidebarItemRefs.current["schedule"] = el;
                        }}
                        type="button"
                        onClick={() => setPage("schedule")}
                        className={cn(
                          "btn-press group flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px]",
                          page === "schedule"
                            ? "text-[var(--text-primary)] font-medium"
                            : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/75 hover:text-[var(--text-primary)]"
                        )}
                      >
                        <Clock className="h-3.5 w-3.5 transition-transform duration-250 ease-[var(--ease-out)] group-hover:rotate-12" />
                        <span>Schedule</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* GAMES */}
                <div className="relative z-10">
                  <button
                    type="button"
                    onClick={() => toggleGroup("games")}
                    className="group flex w-full items-center justify-between px-2.5 pb-1 text-[10px] font-medium tracking-[0.06em] uppercase text-[var(--text-subtle)] hover:text-[var(--text-secondary)]"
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

                            <span className="relative z-10 flex items-center gap-2.5 truncate">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{
                                  backgroundColor:
                                    active || isRunningThis
                                      ? game.accent
                                      : "var(--border-strong)",
                                }}
                              />
                              <span className="truncate">{game.name}</span>
                            </span>

                            <span className="relative z-10 shrink-0 ml-1.5 flex items-center">
                              {isRunningThis ? (
                                <ThinkingOrb variant="braille" color={game.accent} />
                              ) : todayStatus === "success" ? (
                                <Check
                                  className="h-3.5 w-3.5 text-emerald-500"
                                  aria-label="Completed today"
                                />
                              ) : todayStatus === "failed" ? (
                                <AlertCircle
                                  className="h-3.5 w-3.5 text-amber-500"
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

                {/* COMING SOON */}
                <div className="relative z-10">
                  <button
                    type="button"
                    onClick={() => toggleGroup("comingSoon")}
                    className="group flex w-full items-center justify-between px-2.5 pb-1 text-[10px] font-medium tracking-[0.06em] uppercase text-[var(--text-subtle)] hover:text-[var(--text-secondary)]"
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

                            <span className="relative z-10 flex items-center gap-2.5 truncate">
                              <span
                                className="h-1.5 w-1.5 shrink-0 rounded-full opacity-80"
                                style={{
                                  backgroundColor: active
                                    ? game.accent
                                    : "var(--border-strong)",
                                }}
                              />
                              <span className="truncate">{game.name}</span>
                            </span>
                            <span className="relative z-10 text-[10px] text-[var(--text-subtle)] shrink-0 ml-1">
                              Soon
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
                  className="group flex w-full items-center justify-between px-2.5 pb-1 text-[10px] font-medium tracking-[0.06em] uppercase text-[var(--text-subtle)] hover:text-[var(--text-secondary)]"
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
                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-2.5 transition-colors duration-150 hover:border-[var(--border-strong)]">
                      <div className="flex items-center justify-between text-[11.5px]">
                        <span className="font-medium text-[var(--text-primary)]">
                          {completedTodayCount}/{sidebarGames.length} completed today
                        </span>
                        <span className="font-mono-tech text-[10.5px] text-[var(--text-subtle)]">
                          {progressPct}%
                        </span>
                      </div>
                      <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                        <div
                          className="h-full rounded-full bg-emerald-500/85 transition-[width] duration-300 ease-[var(--ease-out)]"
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
                  <SettingsIcon className="h-3.5 w-3.5 transition-transform duration-300 ease-[var(--ease-out)] group-hover:rotate-45" />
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
                    <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-amber-500" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleOpenFolder}
                  title="Open C:\Automation folder"
                  aria-label="Open C:\Automation folder"
                  className="btn-press group inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                >
                  <FolderOpen className="h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-out)] group-hover:-rotate-6 group-hover:scale-105" />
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
                pinnedGames={pinnedGames}
                onTogglePin={handleTogglePin}
                sections={overviewSections}
                onChangeSections={handleChangeSections}
                initialLoading={initialLoading}
                scan={scan}
                history={history}
                schedule={schedule}
                hoyolabNotes={hoyolabNotes}
                activeRunGame={activeRunGame}
                logs={logs}
                onRun={handleRun}
                onStop={handleStop}
                onCleanup={handleCleanup}
                onSelectGame={(id) => setPage(id)}
                onOpenScreenshot={(src, label, filePath) =>
                  setLightbox({ src, label, filePath })
                }
                onViewRunLog={handleViewRunLog}
              />
            )}

            {(page === "GenshinImpact" ||
              page === "StarRail" ||
              page === "ZenlessZoneZero") && (
              <GameDetailView
                gameId={page}
                pinned={pinnedGames.includes(page)}
                onTogglePin={handleTogglePin}
                scan={scan}
                history={history}
                hoyolabNotes={hoyolabNotes}
                hoyolabSyncing={hoyolabSyncing}
                onRefreshHoyolab={() => refreshHoyolabNotes(false)}
                activeRunGame={activeRunGame}
                logs={logs}
                onRun={handleRun}
                onStop={handleStop}
                onOpenScreenshot={(src, label, filePath) =>
                  setLightbox({ src, label, filePath })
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
                onOpenScreenshot={(src, label, filePath) =>
                  setLightbox({ src, label, filePath })
                }
                onViewRunLog={handleViewRunLog}
              />
            )}

            {page === "schedule" && (
              <ScheduleView
                schedule={schedule}
                onScheduleUpdated={setSchedule}
              />
            )}

            {page === "updates" && (
              <UpdatesView
                updates={updates}
                checking={checkingUpdates}
                autoTranslate={prefs.autoTranslateNotes}
                botUpdateMethod={prefs.botUpdateMethod}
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
          isRunning={
            hoveredGame.kind === "active" &&
            (activeRunGame === hoveredGame.id || activeRunGame === "All")
          }
          isPinned={
            hoveredGame.kind === "active" &&
            pinnedGames.includes(hoveredGame.id)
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
          activeRunGame={activeRunGame}
          resolvedTheme={resolvedTheme}
          onNavigate={setPage}
          onRun={handleRun}
          onStop={handleStop}
          onCleanup={handleCleanup}
          onOpenFolder={handleOpenFolder}
          onToggleTheme={handleToggleTheme}
          onReplayOnboarding={handleReplayOnboarding}
        />
      )}

      {/* Log Viewer Modal */}
      {logModal && (
        <div
          onClick={() => setLogModal(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-modal-enter relative flex max-h-[82vh] max-w-[820px] w-full flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-4 py-3">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                  {logModal.title}
                </div>
                <div className="font-mono-tech mt-0.5 text-[11px] text-[var(--text-subtle)] truncate">
                  {logModal.path}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={logModal.loading || !logModal.content}
                  onClick={handleCopyLog}
                  className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  {copiedLog ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-500" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setLogModal(null)}
                  className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {logModal.loading ? (
              <div className="flex-1 p-4 space-y-2.5 bg-[var(--bg-canvas)]">
                {[82, 65, 91, 54, 78, 88, 60].map((w, i) => (
                  <div
                    key={i}
                    className="skeleton-box h-3 rounded"
                    style={{ width: `${w}%` }}
                  />
                ))}
              </div>
            ) : (
              <pre className="font-mono-tech flex-1 overflow-auto p-4 text-[11.5px] leading-relaxed text-[var(--text-secondary)] whitespace-pre-wrap break-words select-text bg-[var(--bg-canvas)] m-0">
                {logModal.content || "(Empty log file)"}
              </pre>
            )}
          </div>
        </div>
      )}

      {/* Global In-House Tooltip Layer */}
      <TooltipLayer />

      {/* Screenshot Lightbox Modal */}
      {lightbox && (
        <ImageLightbox
          src={lightbox.src}
          label={lightbox.label}
          filePath={lightbox.filePath}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
    </VisualPrefsContext.Provider>
  );
}
