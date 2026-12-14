import { Suspense, lazy, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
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
  RefreshCw,
  FolderOpen,
  AlertCircle,
  ChevronDown,
} from "./components/icons";
import { BroomIcon } from "./components/BroomIcon";
import { invalidateGameProfileCache } from "./components/profiles";
import { Toaster, toast } from "sonner";
import { Titlebar } from "./components/Titlebar";
import { HalcyonLogo } from "./components/HalcyonLogo";
import { SecretField } from "./components/SecretField";
import { GameEnergyIcon } from "./components/GameEnergyIcon";
import {
  WIDGET_CATALOG,
  gameIdToWidgetId,
  type OverviewWidgetId,
  type QuickNoteItem,
  type ServerRegionKey,
} from "./components/OverviewWidgets";
import {
  DEFAULT_OVERVIEW_WIDGETS,
  OverviewView,
  type OverviewWidgetInstance,
} from "./components/HubViews";
import {
  OVERVIEW_LAYOUT_PRESETS,
  normalizeGridLayout,
} from "./lib/overviewGrid";
import { GlobalContextMenu } from "./components/ContextMenu";
import type {
  AppNotification,
  NotificationKind,
} from "./components/NotificationTray";
import {
  DEFAULT_APP_PREFERENCES,
  VisualPrefsContext,
  resolveVisualPrefs,
  useVisualPrefs,
  type AppPreferences,
  type WindowSizePreset,
} from "./lib/preferences";
import {
  clearLiveLogs,
  clearLiveNodeStates,
  computeLiveRuntimeEntry,
  getLiveNodeStatesSnapshot,
  pushLiveLog,
  setLiveNodeState,
  useVisibleInterval,
} from "./lib/liveStores";
import {
  getDefaultShortcuts,
  loadShortcuts,
  matchesShortcut,
  saveShortcuts,
  type ShortcutBinding,
  type ShortcutId,
  type ShortcutMap,
} from "./lib/shortcuts";
import type { CommandPage } from "./components/CommandPalette";
import type { LightboxItem } from "./components/ImageLightbox";
import { PixelLoader } from "./components/PixelLoader";
import { captionEase, gentleEase } from "./lib/motion";
import { DitherTexture, SidebarPillDither } from "./components/DitherTexture";
import type { HoveredSidebarGame } from "./components/GameHoverCard";
import { TooltipLayer } from "./components/TooltipLayer";
import { runTrackedActivity } from "./lib/activityToast";
import { halcyonToast, installSonnerBridge } from "./lib/halcyonToast";
import { useBackgroundDownloads } from "./lib/backgroundDownloads";
import {
  clearAppNotifications,
  closeNotificationTray,
  dismissAppNotification,
  getLogModalState,
  getPeekingScreen,
  getShortcutsModalOpen,
  pushAppNotification,
  setCommandPaletteOpen,
  setLightboxState,
  setLiveRunDrawerOpen,
  setLogModalState,
  setPeekingScreenState,
  setPowerCountdownState,
  setShortcutsModalOpen,
  toggleCommandPalette,
  toggleNotificationTray,
  useCommandPaletteOpen,
  useLightboxState,
  useLiveRunDrawerOpen,
  useLogModalState,
  useNotificationTrayOpen,
  useNotificationTrayState,
  usePeekingScreen,
  usePowerCountdownState,
  useShortcutsModalOpen,
  useUnreadNotificationCount,
} from "./lib/appStores";
import type { OnboardingCompletePayload } from "./components/Onboarding";

const SIDEBAR_PILL_SPRING = {
  type: "spring",
  stiffness: 460,
  damping: 35,
  mass: 0.68,
} as const;

const NOOP = () => {};

const preloadGameDetailView = () => import("./components/GameDetailView");
const loadNotificationTray = () => import("./components/NotificationTray");
const loadOnboarding = () => import("./components/Onboarding");
const loadInstallerViews = () => import("./components/InstallerViews");
const loadRoutinesView = () => import("./components/RoutinesView");
const preloadSettingsView = () => import("./components/SettingsView");
const loadSystemViews = () => import("./components/SystemViews");
const loadCommandPalette = () => import("./components/CommandPalette");
const loadLogViewerModal = () => import("./components/LogViewerModal");
const loadImageLightbox = () => import("./components/ImageLightbox");
const loadPowerCountdownModal = () => import("./components/PowerCountdownModal");
const loadShortcutsModal = () => import("./components/ShortcutsModal");
const loadLiveRunDrawer = () => import("./components/LiveRunDrawer");
const loadGameHoverCard = () => import("./components/GameHoverCard");

const prefetchedChunks = new WeakSet<() => Promise<unknown>>();
function prefetchChunk(loader: () => Promise<unknown>) {
  if (prefetchedChunks.has(loader)) return;
  prefetchedChunks.add(loader);
  loader().catch(() => {
    prefetchedChunks.delete(loader);
  });
}

const GameDetailView = lazy(() =>
  preloadGameDetailView().then((m) => ({ default: m.GameDetailView }))
);
const NotificationTray = lazy(() =>
  loadNotificationTray().then((m) => ({ default: m.NotificationTray }))
);
const Onboarding = lazy(() =>
  loadOnboarding().then((m) => ({ default: m.Onboarding }))
);
const UninstallHalcyonView = lazy(() =>
  loadInstallerViews().then((m) => ({
    default: m.UninstallHalcyonView,
  }))
);
const UpdateInstallerView = lazy(() =>
  loadInstallerViews().then((m) => ({
    default: m.UpdateInstallerView,
  }))
);
const RoutinesView = lazy(() =>
  loadRoutinesView().then((m) => ({ default: m.RoutinesView }))
);
const SettingsView = lazy(() =>
  preloadSettingsView().then((m) => ({ default: m.SettingsView }))
);
const HistoryView = lazy(() =>
  loadSystemViews().then((m) => ({ default: m.HistoryView }))
);
const UpdatesView = lazy(() =>
  loadSystemViews().then((m) => ({ default: m.UpdatesView }))
);
const CommandPalette = lazy(() =>
  loadCommandPalette().then((m) => ({
    default: m.CommandPalette,
  }))
);
const LogViewerModal = lazy(() =>
  loadLogViewerModal().then((m) => ({
    default: m.LogViewerModal,
  }))
);
const ImageLightbox = lazy(() =>
  loadImageLightbox().then((m) => ({
    default: m.ImageLightbox,
  }))
);
const PowerCountdownModal = lazy(() =>
  loadPowerCountdownModal().then((m) => ({
    default: m.PowerCountdownModal,
  }))
);
const ShortcutsModal = lazy(() =>
  loadShortcutsModal().then((m) => ({
    default: m.ShortcutsModal,
  }))
);
const LiveRunDrawer = lazy(() =>
  loadLiveRunDrawer().then((m) => ({
    default: m.LiveRunDrawer,
  }))
);
const GameHoverCard = lazy(() =>
  loadGameHoverCard().then((m) => ({
    default: m.GameHoverCard,
  }))
);

/**
 * Isolated Titlebar leaf that subscribes to high-churn external stores
 * (downloads, notifications badge/open, screen peek) so updates never
 * re-render the root <App /> tree.
 */
const AppTitlebar = memo(function AppTitlebar(
  props: Omit<
    ComponentProps<typeof Titlebar>,
    "activeDownloadCount" | "unreadNotifications" | "notificationsOpen" | "peekingScreen"
  >
) {
  const { activeCount } = useBackgroundDownloads();
  const unreadNotifications = useUnreadNotificationCount();
  const notificationsOpen = useNotificationTrayOpen();
  const peekingScreen = usePeekingScreen();
  return (
    <Titlebar
      {...props}
      activeDownloadCount={activeCount}
      unreadNotifications={unreadNotifications}
      notificationsOpen={notificationsOpen}
      peekingScreen={peekingScreen}
    />
  );
});

const AppCommandPaletteHost = memo(function AppCommandPaletteHost({
  onboarded,
  enabledGames,
  routines,
  activeRunGame,
  updatesCount,
  onNavigate,
  onRun,
  onRunRoutine,
  onStop,
  onCleanup,
  onOpenFolder,
  onReplayOnboarding,
}: {
  onboarded: boolean;
  enabledGames: GameId[];
  routines: RoutineDocument[];
  activeRunGame: string | null;
  updatesCount: number;
  onNavigate: (page: CommandPage) => void;
  onRun: (target: "All" | GameId) => void;
  onRunRoutine: (routineId: string) => void;
  onStop: () => void;
  onCleanup: () => void;
  onOpenFolder: () => void;
  onReplayOnboarding: () => void;
}) {
  const open = useCommandPaletteOpen();
  if (!onboarded || !open) return null;
  return (
    <Suspense fallback={null}>
      <CommandPalette
        open={open}
        onOpenChange={setCommandPaletteOpen}
        enabledGames={enabledGames}
        routines={routines}
        activeRunGame={activeRunGame}
        updatesCount={updatesCount}
        onNavigate={onNavigate}
        onRun={onRun}
        onRunRoutine={onRunRoutine}
        onStop={onStop}
        onCleanup={onCleanup}
        onOpenFolder={onOpenFolder}
        onReplayOnboarding={onReplayOnboarding}
      />
    </Suspense>
  );
});

const AppLogViewerHost = memo(function AppLogViewerHost() {
  const logModal = useLogModalState();
  const handleClose = useCallback(() => setLogModalState(null), []);
  if (!logModal) return null;
  return (
    <Suspense fallback={null}>
      <LogViewerModal
        title={logModal.title}
        path={logModal.path}
        content={logModal.content}
        loading={logModal.loading}
        gameId={logModal.gameId}
        sessions={logModal.sessions}
        initialSessionId={logModal.initialSessionId}
        onClose={handleClose}
      />
    </Suspense>
  );
});

const AppLiveRunDrawerHost = memo(function AppLiveRunDrawerHost({
  activeRunGame,
  activeRoutine,
  onPeekScreen,
  onStop,
}: {
  activeRunGame: string | null;
  activeRoutine: RoutineDocument | null;
  onPeekScreen: () => void;
  onStop: () => void;
}) {
  const open = useLiveRunDrawerOpen();
  const peekingScreen = usePeekingScreen();
  const handleClose = useCallback(() => setLiveRunDrawerOpen(false), []);
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <LiveRunDrawer
        open={open}
        activeRunGame={activeRunGame}
        activeRoutine={activeRoutine}
        peekingScreen={peekingScreen}
        onPeekScreen={onPeekScreen}
        onStop={onStop}
        onClose={handleClose}
      />
    </Suspense>
  );
});

const AppNotificationTrayHost = memo(function AppNotificationTrayHost({
  onNavigateToGame,
  onNavigateToUpdates,
}: {
  onNavigateToGame: (page: CommandPage) => void;
  onNavigateToUpdates: () => void;
}) {
  const { items, open, everOpened } = useNotificationTrayState();
  if (!everOpened && !open) return null;
  return (
    <Suspense fallback={null}>
      <NotificationTray
        open={open}
        notifications={items}
        onClose={closeNotificationTray}
        onClearAll={clearAppNotifications}
        onDismissOne={dismissAppNotification}
        onNavigateToGame={onNavigateToGame}
        onNavigateToUpdates={onNavigateToUpdates}
      />
    </Suspense>
  );
});

const AppShortcutsModalHost = memo(function AppShortcutsModalHost({
  shortcuts,
  onChangeShortcut,
  onResetDefaults,
}: {
  shortcuts: ShortcutMap;
  onChangeShortcut: (id: ShortcutId, binding: ShortcutBinding) => void;
  onResetDefaults: () => void;
}) {
  const open = useShortcutsModalOpen();
  const handleClose = useCallback(() => setShortcutsModalOpen(false), []);
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <ShortcutsModal
        open={open}
        shortcuts={shortcuts}
        onChangeShortcut={onChangeShortcut}
        onResetDefaults={onResetDefaults}
        onClose={handleClose}
      />
    </Suspense>
  );
});

const AppPowerCountdownHost = memo(function AppPowerCountdownHost() {
  const powerCountdown = usePowerCountdownState();
  const handleDismiss = useCallback(() => setPowerCountdownState(null), []);
  if (!powerCountdown?.active) return null;
  return (
    <Suspense fallback={null}>
      <PowerCountdownModal event={powerCountdown} onDismiss={handleDismiss} />
    </Suspense>
  );
});

const AppLightboxHost = memo(function AppLightboxHost() {
  const lightbox = useLightboxState();
  const handleClose = useCallback(() => setLightboxState(null), []);
  const handleRefreshLive = useCallback(async () => {
    try {
      return await captureDesktopScreenBase64();
    } catch (err) {
      halcyonToast.error("Could not refresh PC screen", {
        category: "Screen Peek",
        description:
          typeof err === "string"
            ? err
            : "Live screen capture failed on this display session.",
      });
      return null;
    }
  }, []);
  if (!lightbox) return null;
  return (
    <Suspense fallback={null}>
      <ImageLightbox
        src={lightbox.src}
        label={lightbox.label}
        filePath={lightbox.filePath}
        items={lightbox.items}
        initialIndex={lightbox.initialIndex}
        onRefreshLive={lightbox.isLiveScreen ? handleRefreshLive : undefined}
        onClose={handleClose}
      />
    </Suspense>
  );
});

const AppBridgePairingHost = memo(function AppBridgePairingHost() {
  const authRequired = useSyncExternalStore(
    subscribeBridgeAuth,
    getBridgeAuthRequired,
    () => false
  );
  const [tokenInput, setTokenInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (isTauriEnv() || !authRequired) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const extracted = extractBridgeTokenFromInput(tokenInput);
    if (!extracted) {
      setError("Paste your bridge token or Tailscale pairing link.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setBridgeToken(extracted);
    try {
      await bootstrapAppState();
      setTokenInput("");
    } catch {
      setError("That token was rejected by the Halcyon bridge (HTTP 401). Copy a fresh pairing link from Settings → Remote access on your PC.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bridge-pair-title"
      className="fixed inset-0 z-[85] flex items-center justify-center bg-[var(--bg-canvas)]/90 px-4 backdrop-blur-md"
    >
      <form
        onSubmit={(e) => {
          void handleSubmit(e);
        }}
        className="w-full max-w-[440px] rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 shadow-2xl"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
            <HalcyonLogo size={24} />
          </div>
          <div className="min-w-0">
            <h2
              id="bridge-pair-title"
              className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]"
            >
              Pair this browser with Halcyon
            </h2>
            <p className="text-[12px] text-[var(--text-muted)]">
              Enter your local bridge token to unlock your accounts and controls.
            </p>
          </div>
        </div>

        <div className="mt-5 space-y-2">
          <label className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
            Bridge token or pairing link
          </label>
          <SecretField
            value={tokenInput}
            onChange={(val) => {
              setTokenInput(val);
              if (error) setError(null);
            }}
            placeholder="Paste token or https://…/#token=…"
            kind="token"
            ariaLabel="Halcyon bridge token or pairing link"
          />
          <p className="text-[11px] leading-relaxed text-[var(--text-subtle)]">
            On your PC, open <span className="text-[var(--text-secondary)]">Settings → Remote access</span> and click{" "}
            <span className="text-[var(--text-secondary)]">Copy pairing link</span>, or read{" "}
            <code className="rounded bg-[var(--bg-elevated)] px-1 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
              %APPDATA%\Halcyon\bridge_token
            </code>
            .
          </p>
        </div>

        {error && (
          <p className="mt-3 rounded-lg border border-[var(--status-error)]/30 bg-[var(--status-error)]/10 px-3 py-2 text-[11.5px] text-[var(--status-error)]">
            {error}
          </p>
        )}

        <div className="mt-5 flex justify-end">
          <button
            type="submit"
            disabled={submitting || !tokenInput.trim()}
            className={cn(
              "inline-flex items-center justify-center rounded-lg px-4 py-2 text-[12.5px] font-medium transition-colors",
              "bg-[var(--accent-primary)] text-[var(--bg-canvas)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
            )}
          >
            {submitting ? "Connecting…" : "Pair browser"}
          </button>
        </div>
      </form>
    </div>
  );
});

type ViewLoadingVariant =
  | "settings"
  | "routines"
  | "history"
  | "updates"
  | "game"
  | "default";

function ViewLoadingFallback({
  variant = "default",
}: {
  variant?: ViewLoadingVariant;
}) {
  if (variant === "settings") {
    return (
      <div
        aria-hidden="true"
        className="flex flex-1 min-h-0 overflow-hidden bg-[var(--bg-canvas)]"
      >
        {/* Left Settings Category Rail */}
        <aside className="hidden sm:flex w-[228px] shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/55">
          <div className="px-3.5 pt-4 pb-3 space-y-2.5 border-b border-white/[0.06]">
            <div className="skeleton-box h-4 w-16 rounded" />
            <div className="skeleton-box h-8 w-full rounded-lg" />
          </div>
          <div className="flex-1 px-2.5 py-3 space-y-5">
            {[3, 3, 2].map((count, groupIdx) => (
              <div key={groupIdx} className="space-y-1.5">
                <div className="mx-2.5 skeleton-box h-2.5 w-16 rounded" />
                {Array.from({ length: count }).map((_, itemIdx) => (
                  <div
                    key={itemIdx}
                    className="flex items-center gap-2.5 px-2.5 py-1.5"
                  >
                    <div className="skeleton-box h-3.5 w-3.5 rounded" />
                    <div className="skeleton-box h-3 w-24 rounded" />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </aside>

        {/* Right Settings Pane */}
        <div className="flex-1 min-w-0 overflow-y-auto px-7 py-6">
          <div className="max-w-[760px] space-y-5 pb-10">
            {/* Page title + subtitle */}
            <div className="border-b border-white/[0.06] pb-4 space-y-2">
              <div className="skeleton-box h-6 w-36 rounded-md" />
              <div className="skeleton-box h-3.5 w-72 max-w-full rounded" />
            </div>

            {/* Segmented category / quick control strip */}
            <div className="surface-card rounded-2xl border border-white/[0.07] px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="skeleton-box h-3.5 w-28 rounded" />
                <div className="skeleton-box h-3 w-64 max-w-full rounded" />
              </div>
              <div className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-sidebar)] p-1 ring-1 ring-white/[0.05]">
                <div className="skeleton-box h-6 w-24 rounded-md" />
                <div className="skeleton-box h-6 w-24 rounded-md" />
              </div>
            </div>

            {/* 2 stacked hairline setting groups */}
            {[3, 4].map((rows, groupIdx) => (
              <div
                key={groupIdx}
                className="surface-card overflow-hidden rounded-2xl border border-white/[0.07] divide-y divide-white/[0.06]"
              >
                <div className="px-5 py-4 space-y-1.5">
                  <div className="skeleton-box h-4 w-40 rounded" />
                  <div className="skeleton-box h-3 w-64 max-w-full rounded" />
                </div>
                {Array.from({ length: rows }).map((_, rowIdx) => (
                  <div
                    key={rowIdx}
                    className="flex items-center justify-between gap-4 px-5 py-4"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="skeleton-box h-3.5 w-44 rounded" />
                      <div className="skeleton-box h-2.5 w-72 max-w-full rounded" />
                    </div>
                    <div className="skeleton-box h-5 w-9 shrink-0 rounded-full" />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (variant === "routines") {
    return (
      <div
        aria-hidden="true"
        className="flex flex-1 min-h-0 flex-col overflow-hidden bg-[var(--bg-canvas)]"
      >
        {/* Top Routines Header Bar */}
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <div className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-sidebar)] p-1 ring-1 ring-white/[0.05]">
              <div className="skeleton-box h-6 w-16 rounded-md" />
              <div className="skeleton-box h-6 w-18 rounded-md" />
            </div>
            <div className="skeleton-box h-8 w-52 rounded-xl" />
          </div>
          <div className="flex items-center gap-2">
            <div className="skeleton-box h-8 w-20 rounded-lg" />
            <div className="skeleton-box h-8 w-24 rounded-lg" />
          </div>
        </div>

        {/* Left Routine Sidebar List + Right Visual Canvas Frame */}
        <div className="flex flex-1 min-h-0 overflow-hidden">
          <aside className="hidden md:flex w-[228px] shrink-0 flex-col border-r border-white/[0.06] bg-[var(--bg-sidebar)]/55 p-3 space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <div className="skeleton-box h-3 w-20 rounded" />
              <div className="skeleton-box h-6 w-6 rounded-md" />
            </div>
            <div className="space-y-1.5">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="surface-card rounded-xl border border-white/[0.06] px-3 py-2.5 space-y-1.5"
                >
                  <div className="flex items-center gap-2">
                    <div className="skeleton-box h-5 w-5 rounded-md shrink-0" />
                    <div className="skeleton-box h-3.5 w-28 rounded" />
                  </div>
                  <div className="skeleton-box h-2.5 w-20 rounded" />
                </div>
              ))}
            </div>
          </aside>

          {/* Visual Canvas Frame */}
          <div className="flex-1 min-w-0 p-4">
            <div className="surface-card surface-dot-grid relative flex h-full w-full items-center justify-center rounded-2xl border border-white/[0.07] p-6">
              <div className="flex flex-wrap items-center justify-center gap-5">
                {[0, 1, 2].map((nodeIdx) => (
                  <div key={nodeIdx} className="flex items-center gap-5">
                    <div className="surface-card w-[188px] rounded-2xl border border-white/[0.08] p-3.5 space-y-2.5">
                      <div className="flex items-center gap-2">
                        <div className="skeleton-box h-6 w-6 rounded-lg shrink-0" />
                        <div className="skeleton-box h-3.5 w-24 rounded" />
                      </div>
                      <div className="skeleton-box h-2.5 w-32 rounded" />
                    </div>
                    {nodeIdx < 2 && (
                      <div className="hidden sm:block h-[2px] w-8 rounded-full bg-white/[0.08]" />
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (variant === "history") {
    return (
      <div
        aria-hidden="true"
        className="flex-1 overflow-y-auto bg-[var(--bg-canvas)] px-7 py-6"
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="skeleton-box h-6 w-28 rounded-md" />
            <div className="skeleton-box h-3.5 w-80 max-w-full rounded" />
          </div>
          <div className="flex items-center gap-2.5">
            <div className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-sidebar)] p-1 ring-1 ring-white/[0.05]">
              <div className="skeleton-box h-6 w-20 rounded-md" />
              <div className="skeleton-box h-6 w-24 rounded-md" />
            </div>
            <div className="skeleton-box h-8 w-20 rounded-lg" />
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="mt-4 surface-card overflow-hidden rounded-2xl border border-white/[0.07] grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06]">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="px-4 py-3.5 space-y-2">
              <div className="skeleton-box h-2.5 w-20 rounded" />
              <div className="skeleton-box h-5 w-16 rounded" />
            </div>
          ))}
        </div>

        {/* Filter bar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="skeleton-box h-8 w-72 max-w-full rounded-lg" />
          <div className="flex items-center gap-1.5">
            <div className="skeleton-box h-7 w-14 rounded-lg" />
            <div className="skeleton-box h-7 w-18 rounded-lg" />
            <div className="skeleton-box h-7 w-16 rounded-lg" />
          </div>
        </div>

        {/* Hairline run log rows */}
        <div className="mt-4 surface-card overflow-hidden rounded-2xl border border-white/[0.07] divide-y divide-white/[0.06]">
          {[0, 1, 2, 3, 4].map((row) => (
            <div
              key={row}
              className="flex items-center justify-between gap-4 px-5 py-3.5"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="skeleton-box h-4 w-4 rounded-full shrink-0" />
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="skeleton-box h-3.5 w-44 rounded" />
                  <div className="skeleton-box h-2.5 w-60 max-w-full rounded" />
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <div className="skeleton-box h-3 w-16 rounded" />
                <div className="skeleton-box h-7 w-16 rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (variant === "updates") {
    return (
      <div
        aria-hidden="true"
        className="flex-1 overflow-y-auto bg-[var(--bg-canvas)] px-7 py-6"
      >
        <div className="max-w-[740px] space-y-5">
          {/* Header */}
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-2">
              <div className="skeleton-box h-6 w-28 rounded-md" />
              <div className="skeleton-box h-3.5 w-80 max-w-full rounded" />
            </div>
            <div className="skeleton-box h-8 w-32 rounded-lg shrink-0" />
          </div>

          {/* Halcyon App Release Banner */}
          <div className="surface-card rounded-2xl border border-white/[0.07] px-5 py-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="skeleton-box h-9 w-9 rounded-xl shrink-0" />
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="skeleton-box h-4 w-36 rounded" />
                <div className="skeleton-box h-3 w-56 max-w-full rounded" />
              </div>
            </div>
            <div className="skeleton-box h-7 w-24 rounded-lg shrink-0" />
          </div>

          {/* Bot / Game Version Matrix Rows */}
          <div className="surface-card overflow-hidden rounded-2xl border border-white/[0.07] divide-y divide-white/[0.06]">
            {[0, 1, 2, 3, 4].map((row) => (
              <div
                key={row}
                className="flex items-center justify-between gap-4 px-5 py-3.5"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="skeleton-box h-4 w-4 rounded shrink-0" />
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="skeleton-box h-3.5 w-40 rounded" />
                    <div className="skeleton-box h-2.5 w-52 max-w-full rounded" />
                  </div>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <div className="skeleton-box h-5 w-16 rounded-md" />
                  <div className="skeleton-box h-7 w-20 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (variant === "game") {
    return (
      <div
        aria-hidden="true"
        className="flex-1 overflow-y-auto bg-[var(--bg-canvas)] px-7 py-6"
      >
        {/* Game Hero Banner (h-[196px] rounded-2xl) */}
        <div className="surface-card-lifted flex h-[196px] flex-col justify-between overflow-hidden rounded-2xl border border-white/[0.07] px-7 py-6">
          <div className="space-y-2.5">
            <div className="skeleton-box h-3 w-28 rounded" />
            <div className="skeleton-box h-7 w-56 rounded-md" />
          </div>
          <div className="flex items-center gap-2.5">
            <div className="skeleton-box h-9 w-28 rounded-lg" />
            <div className="skeleton-box h-9 w-24 rounded-lg" />
            <div className="skeleton-box h-9 w-20 rounded-lg" />
          </div>
          <div className="flex items-center gap-6">
            {[0, 1, 2].map((m) => (
              <div key={m} className="space-y-1">
                <div className="skeleton-box h-2.5 w-14 rounded" />
                <div className="skeleton-box h-3.5 w-16 rounded" />
              </div>
            ))}
          </div>
        </div>

        {/* Tab Strip */}
        <div className="mt-5 flex items-center justify-between gap-3 border-b border-white/[0.06] pb-3">
          <div className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-sidebar)] p-1 ring-1 ring-white/[0.05]">
            <div className="skeleton-box h-6 w-20 rounded-md" />
            <div className="skeleton-box h-6 w-16 rounded-md" />
            <div className="skeleton-box h-6 w-16 rounded-md" />
            <div className="skeleton-box h-6 w-16 rounded-md" />
          </div>
          <div className="skeleton-box h-7 w-20 rounded-lg" />
        </div>

        {/* 2-Column Telemetry Card */}
        <div className="mt-4 surface-card overflow-hidden rounded-2xl border border-white/[0.07] grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]">
          <div className="lg:col-span-5 px-5 py-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="skeleton-box h-3.5 w-28 rounded" />
              <div className="skeleton-box h-3 w-16 rounded" />
            </div>
            <div className="skeleton-box h-7 w-32 rounded-md" />
            <div className="skeleton-box h-2 w-full rounded-full" />
          </div>
          <div className="lg:col-span-7 divide-y divide-white/[0.06]">
            {[0, 1, 2].map((row) => (
              <div
                key={row}
                className="flex items-center justify-between gap-4 px-5 py-3.5"
              >
                <div className="skeleton-box h-3.5 w-32 rounded" />
                <div className="skeleton-box h-3.5 w-24 rounded" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="flex flex-1 min-h-0 items-center justify-center bg-[var(--bg-canvas)] px-7 py-6"
    >
      <div className="surface-card w-full max-w-[460px] overflow-hidden rounded-2xl border border-white/[0.07] divide-y divide-white/[0.06]">
        <div className="flex items-center justify-between gap-3 px-5 py-4">
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="skeleton-box h-4 w-36 rounded" />
            <div className="skeleton-box h-3 w-56 max-w-full rounded" />
          </div>
          <PixelLoader variant="thinking" color="#9e9890" size={14} />
        </div>
        <div className="px-5 py-4 space-y-2.5">
          <div className="skeleton-box h-3 w-full rounded" />
          <div className="skeleton-box h-3 w-4/5 rounded" />
        </div>
      </div>
    </div>
  );
}
import {
  bootstrapAppState,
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
  disconnectFgo,
  disconnectHoyolab,
  disconnectMorimens,
  disconnectNikke,
  disconnectWuwa,
  extractBridgeTokenFromInput,
  fetchArknightsNotes,
  fetchEndfieldNotes,
  fetchFgoProfile,
  fetchHoyolabEndgame,
  fetchHoyolabNotes,
  fetchMorimensProfile,
  fetchNikkeNotes,
  fetchWuwaProfile,
  getActiveRoutine,
  getArknightsStatus,
  getAutostartStatus,
  getBridgeAuthRequired,
  getEndfieldStatus,
  getFgoStatus,
  getGameRuntimeStatus,
  getHoyolabCheckinStatus,
  getHoyolabStatus,
  getInstallStatus,
  getLogSessions,
  getMorimensStatus,
  getNikkeStatus,
  getPitySummary,
  getRunHistory,
  getRunnerStatus,
  getSchedule,
  getUiState,
  getWuwaStatus,
  invalidateScreenshotCache,
  isTauriEnv,
  getWebhookConfig,
  handoffToInstalledHalcyon,
  launchBotUpdater,
  launchGame,
  listRoutines,
  listScreenshots,
  onBridgeTokenPaired,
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
  saveFgoAccount,
  saveHoyolabCookie,
  saveMorimensUid,
  saveNikkeCookie,
  saveUiState,
  updateGameSelection,
  type GameSelectionChange,
  scanEnvironment,
  sendArknightsEmailCode,
  sendEndgameAlert,
  sendStaminaAlert,
  sendStaminaDigest,
  setAutostart,
  setBridgeToken,
  setDiscordRpc,
  setEndfieldAccount,
  setHoyolabAccount,
  setMinimizeToTray,
  quitApp,
  setProcessLowPriority,
  setWindowSizePreset,
  subscribeBridgeAuth,
  stopDailies,
  stopGame,
  stopRoutine,
  syncPityFromWebcache,
  verifyArknightsEmailCode,
  type ActiveRoutineRun,
  type AppBootstrapSnapshot,
  type ArknightsNotesResponse,
  type ArknightsStatus,
  type AutostartStatus,
  type BotUpdateInfo,
  type EndfieldNotesResponse,
  type EndfieldStatus,
  type EndgameSummaryResponse,
  type EnvironmentScan,
  type FgoNotesResponse,
  type FgoStatus,
  type GamePitySummary,
  type WebhookConfig,
  type GameRuntimeEntry,
  type HalcyonUpdateInfo,
  type HoyolabCheckinStatus,
  type HoyolabNotesResponse,
  type HoyolabStatus,
  type InstallStatus,
  type LogSession,
  type MorimensNotesResponse,
  type MorimensStatus,
  type NikkeNotesResponse,
  type NikkeStatus,
  type RoutineDocument,
  type RunHistoryResponse,
  type RunRecord,
  type ScheduleInfo,
  type ScreenshotEntry,
  type UiState,
  type WuwaProfile,
  type WuwaStatus,
} from "./lib/tauri";
import { diffUiPreferences } from "./lib/uiStatePatch";
import {
  GAMES,
  GAME_LIST,
  cn,
  computeWuwaWaveplatesLive,
  countAvailableUpdates,
  formatUpdatesTooltip,
  type GameId,
} from "./lib/utils";

const STORAGE_ONBOARDED = "halcyon.onboarded.v1";
const STORAGE_GAMES = "halcyon.games.v1";
const STORAGE_ENDFIELD_MIGRATED = "halcyon.endfield.migrated.v1";
const STORAGE_AK_NIKKE_MIGRATED = "halcyon.ak_nikke.migrated.v1";
const STORAGE_MORIMENS_MIGRATED = "halcyon.morimens.migrated.v1";
const STORAGE_MORIMENS_UI_MIGRATED = "halcyon.morimens.ui_migrated.v1";
const STORAGE_WUWA_MIGRATED = "halcyon.wuwa.migrated.v1";
const STORAGE_WUWA_UI_MIGRATED = "halcyon.wuwa.ui_migrated.v1";
const STORAGE_FGO_MIGRATED = "halcyon.fgo.migrated.v1";
const STORAGE_FGO_UI_MIGRATED = "halcyon.fgo.ui_migrated.v1";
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
const STORAGE_SEEN_UPDATE_SIG = "halcyon.updates.seenSig.v1";
const STORAGE_AUTO_CHECKIN_DATES = "halcyon.autocheckin.dates.v2";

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

function serverRegionStorageAlias(
  region: ServerRegionKey
): "asia" | "europe" | "america" {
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
        if (!localStorage.getItem(STORAGE_WUWA_MIGRATED)) {
          localStorage.setItem(STORAGE_WUWA_MIGRATED, "1");
          if (!next.includes("WutheringWaves")) {
            next.push("WutheringWaves");
            changed = true;
          }
        }
        if (!localStorage.getItem(STORAGE_FGO_MIGRATED)) {
          localStorage.setItem(STORAGE_FGO_MIGRATED, "1");
          if (!next.includes("FateGrandOrder")) {
            next.push("FateGrandOrder");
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
    "WutheringWaves",
    "SilverPalace",
    "FateGrandOrder",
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

function runtimeMapsEqual(
  a: Record<string, GameRuntimeEntry>,
  b: Record<string, GameRuntimeEntry>
): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const k of bKeys) {
    const ea = a[k];
    const eb = b[k];
    if (!ea) return false;
    if (
      ea.running !== eb.running ||
      ea.current_session_secs !== eb.current_session_secs ||
      ea.total_seconds !== eb.total_seconds ||
      ea.today_seconds !== eb.today_seconds ||
      ea.week_seconds !== eb.week_seconds ||
      ea.last_played_at !== eb.last_played_at ||
      ea.sessions !== eb.sessions ||
      ea.session_started_at !== eb.session_started_at ||
      ea.pids.length !== eb.pids.length
    ) {
      return false;
    }
    for (let i = 0; i < eb.pids.length; i++) {
      if (ea.pids[i] !== eb.pids[i]) return false;
    }
  }
  return true;
}

function serializeQuickNotesForSync(list: QuickNoteItem[]) {
  return list.map(({ id, text, done, game, weekly }) => ({
    id,
    text,
    done,
    ...(game ? { game } : {}),
    ...(typeof weekly === "boolean" ? { weekly } : {}),
  }));
}

interface AppSidebarProps {
  page: CommandPage;
  sidebarOpen: boolean;
  dashboardArrive: boolean;
  collapsedGroups: Record<string, boolean>;
  enabledGames: GameId[];
  activeRunGame: string | null;
  activeRoutineId: string | null;
  gameRuntimeMap: Record<string, GameRuntimeEntry>;
  runtimeSyncedAtMs: number;
  todayStatusByGame: Partial<Record<GameId, "success" | "failed">>;
  latestRunByGame: Partial<
    Record<GameId, { timestamp: string | null; result: RunRecord["results"][number] }>
  >;
  hasAvailableUpdate: boolean;
  showUpdateDot: boolean;
  checkingUpdates: boolean;
  updatesTooltip: string;
  updates: BotUpdateInfo[] | null;
  scan: EnvironmentScan | null;
  hoyolabNotes: HoyolabNotesResponse | null;
  endfieldNotes: EndfieldNotesResponse | null;
  nikkeNotes: NikkeNotesResponse | null;
  morimensProfile: MorimensNotesResponse | null;
  wuwaProfile: WuwaProfile | null;
  fgoProfile: FgoNotesResponse | null;
  arknightsNotes: ArknightsNotesResponse | null;
  onSelectPage: (page: CommandPage) => void;
  onOpenUpdates: () => void;
  onOpenSettingsAppearance: () => void;
  onOpenCommandPalette: () => void;
  onOpenFolder: () => void;
  onCleanup: () => void;
  onToggleGroup: (key: string) => void;
}

const AppSidebar = memo(function AppSidebar({
  page,
  sidebarOpen,
  dashboardArrive,
  collapsedGroups,
  enabledGames,
  activeRunGame,
  activeRoutineId,
  gameRuntimeMap,
  runtimeSyncedAtMs,
  todayStatusByGame,
  latestRunByGame,
  hasAvailableUpdate,
  showUpdateDot,
  checkingUpdates,
  updatesTooltip,
  updates,
  scan,
  hoyolabNotes,
  endfieldNotes,
  nikkeNotes,
  morimensProfile,
  wuwaProfile,
  fgoProfile,
  arknightsNotes,
  onSelectPage,
  onOpenUpdates,
  onOpenSettingsAppearance,
  onOpenCommandPalette,
  onOpenFolder,
  onCleanup,
  onToggleGroup,
}: AppSidebarProps) {
  const { enableAnimations, showSidebarHoverCards, showSidebarMotifArt } =
    useVisualPrefs();
  const [hoveredGame, setHoveredGame] = useState<HoveredSidebarGame | null>(null);
  const hoverOpenTimerRef = useRef<number | null>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);
  const sidebarRailRef = useRef<HTMLDivElement | null>(null);
  const sidebarScrollRef = useRef<HTMLDivElement | null>(null);
  const sidebarNavRef = useRef<HTMLElement | null>(null);
  const sidebarItemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [sidebarPill, setSidebarPill] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    visible: boolean;
  }>({ left: 12, top: 0, width: 0, height: 0, visible: false });

  const sidebarGames = useMemo(
    () => GAME_LIST.filter((g) => enabledGames.includes(g.id)),
    [enabledGames]
  );

  const clearHoverTimers = useCallback(() => {
    if (hoverOpenTimerRef.current !== null) {
      window.clearTimeout(hoverOpenTimerRef.current);
      hoverOpenTimerRef.current = null;
    }
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearHoverTimers();
    setHoveredGame(null);
  }, [page, sidebarOpen, showSidebarHoverCards, clearHoverTimers]);

  useEffect(() => clearHoverTimers, [clearHoverTimers]);

  const handleSidebarGameEnter = (
    target: Omit<HoveredSidebarGame, "top">,
    el: HTMLElement
  ) => {
    clearHoverTimers();
    if (target.kind === "active") {
      prefetchChunk(preloadGameDetailView);
    }
    if (!showSidebarHoverCards) {
      return;
    }
    prefetchChunk(loadGameHoverCard);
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

  useLayoutEffect(() => {
    let pillRaf = 0;

    const updatePillNow = () => {
      const rail = sidebarRailRef.current;
      const btn = sidebarItemRefs.current[page];
      // Hide selection pill immediately if the active page's sidebar group is collapsed
      const isHubPage =
        page === "overview" ||
        page === "routines" ||
        page === "history";
      const isGamePage = page in GAMES;
      const isFooterPage = page === "updates" || page === "settings";
      const groupCollapsed =
        (isHubPage && sidebarOpen && Boolean(collapsedGroups.hub)) ||
        (isGamePage && sidebarOpen && Boolean(collapsedGroups.games));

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
      const nextLeft = Math.round((btnRect.left - railRect.left) * 10) / 10;
      const nextTop = Math.round((btnRect.top - railRect.top) * 10) / 10;
      const nextWidth = Math.round(btnRect.width * 10) / 10;
      const nextHeight = Math.round(btnRect.height * 10) / 10;
      setSidebarPill((p) =>
        p.visible &&
        p.left === nextLeft &&
        p.top === nextTop &&
        p.width === nextWidth &&
        p.height === nextHeight
          ? p
          : {
              left: nextLeft,
              top: nextTop,
              width: nextWidth,
              height: nextHeight,
              visible: true,
            }
      );
    };

    const schedulePillUpdate = () => {
      if (pillRaf) return;
      pillRaf = window.requestAnimationFrame(() => {
        pillRaf = 0;
        updatePillNow();
      });
    };

    updatePillNow();
    const rail = sidebarRailRef.current;
    const nav = sidebarNavRef.current;
    const scrollEl = sidebarScrollRef.current;
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(schedulePillUpdate);
      if (rail) ro.observe(rail);
      if (nav) ro.observe(nav);
    }
    scrollEl?.addEventListener("scroll", schedulePillUpdate, { passive: true });
    // Re-measure after collapsible-grid transition settles if a group or rail was toggled
    const t = window.setTimeout(schedulePillUpdate, 240);
    return () => {
      window.clearTimeout(t);
      if (pillRaf) window.cancelAnimationFrame(pillRaf);
      scrollEl?.removeEventListener("scroll", schedulePillUpdate);
      ro?.disconnect();
    };
  }, [page, sidebarOpen, collapsedGroups, enabledGames]);

  const hoveredRuntime =
    hoveredGame?.kind === "active"
      ? computeLiveRuntimeEntry(
          gameRuntimeMap[hoveredGame.id],
          runtimeSyncedAtMs,
          Date.now()
        )
      : undefined;

  return (
    <>
      {/* Stationary fixed-width sidebar underneath: main page curtains smoothly over it on the GPU compositor */}
      <aside
        className={cn(
          "absolute inset-y-0 left-0 z-0 w-[232px] overflow-hidden bg-[var(--bg-sidebar)]",
          dashboardArrive ? "animate-sidebar-arrive" : ""
        )}
      >
        {/* Fixed 232px wrapper so DitherTexture never resizes or recomputes FBM noise on sidebar toggle */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-0 h-32 w-[232px] overflow-hidden"
        >
          <DitherTexture
            variant="sidebar"
            className="h-full w-full"
          />
        </div>

        {/* Unified stationary 232px sidebar: every icon sits in the exact left 12px..44px lane so expanding/collapsing morphs seamlessly with zero jump */}
        <div
          ref={sidebarRailRef}
          className="relative z-10 flex h-full w-[232px] flex-col justify-between px-3 py-2.5 overflow-hidden"
        >
          {/* Single gliding active selection highlight pill covering Hub, Games, Updates & Settings */}
          <motion.span
            aria-hidden="true"
            initial={false}
            animate={{
              x: sidebarPill.left,
              y: sidebarPill.top,
              width: sidebarPill.width,
              height: sidebarPill.height,
              opacity: sidebarPill.visible ? 1 : 0,
            }}
            transition={enableAnimations ? SIDEBAR_PILL_SPRING : { duration: 0 }}
            className="pointer-events-none absolute left-0 top-0 z-0 rounded-lg bg-[var(--bg-hover)] shadow-[inset_0_1px_0_var(--surface-highlight)]"
          />

          {/* Top: Search + Open Automation folder (folder curtains under <main> when collapsed) */}
          <div className="relative z-10 mb-2.5 flex shrink-0 items-center">
            <button
              type="button"
              onClick={onOpenCommandPalette}
              onMouseEnter={() => prefetchChunk(loadCommandPalette)}
              onFocus={() => prefetchChunk(loadCommandPalette)}
              title={!sidebarOpen ? "Quick actions (Ctrl+K)" : undefined}
              aria-label="Quick actions"
              className={cn(
                "btn-press flex h-8 shrink-0 items-center overflow-hidden rounded-lg border text-[12px] text-[var(--text-muted)] transition-[background-color,border-color,color] duration-150 hover:text-[var(--text-primary)]",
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
              onClick={onOpenFolder}
              tabIndex={sidebarOpen ? 0 : -1}
              aria-hidden={!sidebarOpen}
              title="Open Halcyon folder"
              aria-label="Open Halcyon folder"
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
            className="relative z-10 flex flex-1 flex-col min-h-0 overflow-y-auto no-scrollbar"
          >
            <nav ref={sidebarNavRef} className="relative space-y-2.5">
              {/* Hub */}
              <div className="relative z-10">
                <div className="collapsible-grid" data-open={sidebarOpen}>
                  <div>
                    <button
                      type="button"
                      onClick={() => onToggleGroup("hub")}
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
                      onClick={() => onSelectPage("overview")}
                      title={!sidebarOpen ? "Overview" : undefined}
                      aria-label="Overview"
                      className={cn(
                        "btn-press flex h-8 items-center overflow-hidden rounded-lg text-[13px] transition-[background-color,color] duration-150",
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
                      onClick={() => onSelectPage("routines")}
                      onMouseEnter={() => prefetchChunk(loadRoutinesView)}
                      onFocus={() => prefetchChunk(loadRoutinesView)}
                      title={!sidebarOpen ? "Routines" : undefined}
                      aria-label="Routines"
                      className={cn(
                        "btn-press flex h-8 items-center overflow-hidden rounded-lg text-[13px] transition-[background-color,color] duration-150",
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
                          <PixelLoader variant="configuring" color="#7E97B8" size={13} />
                        )}
                      </span>
                    </button>

                    <button
                      ref={(el) => {
                        sidebarItemRefs.current["history"] = el;
                      }}
                      type="button"
                      onClick={() => onSelectPage("history")}
                      onMouseEnter={() => prefetchChunk(loadSystemViews)}
                      onFocus={() => prefetchChunk(loadSystemViews)}
                      title={!sidebarOpen ? "History" : undefined}
                      aria-label="History"
                      className={cn(
                        "btn-press flex h-8 items-center overflow-hidden rounded-lg text-[13px] transition-[background-color,color] duration-150",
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
                      onClick={() => onToggleGroup("games")}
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
                        activeRunGame === game.id ||
                        (!game.launcherOnly && activeRunGame === "All");
                      const isGameOpenThis = Boolean(gameRuntimeMap[game.id]?.running);
                      const isRunningThis = isBotRunningThis || isGameOpenThis;
                      const todayStatus = todayStatusByGame[game.id];

                      return (
                        <button
                          key={game.id}
                          data-context-game={game.id}
                          ref={(el) => {
                            sidebarItemRefs.current[game.id] = el;
                          }}
                          type="button"
                          onClick={() => {
                            clearHoverTimers();
                            setHoveredGame(null);
                            onSelectPage(game.id);
                          }}
                          onMouseEnter={(e) =>
                            handleSidebarGameEnter(
                              { kind: "active", id: game.id },
                              e.currentTarget
                            )
                          }
                          onFocus={() => prefetchChunk(preloadGameDetailView)}
                          onMouseLeave={handleSidebarGameLeave}
                          aria-label={game.name}
                          className={cn(
                            "btn-press relative flex h-8 items-center overflow-hidden rounded-lg text-[13px] transition-[background-color,color] duration-150",
                            sidebarOpen ? "w-[208px] pr-2.5" : "w-8",
                            active
                              ? "text-[var(--text-primary)] font-medium"
                              : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/80 hover:text-[var(--text-primary)]"
                          )}
                        >
                          {active && showSidebarMotifArt && (
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute left-0 top-0 h-full w-[208px]"
                            >
                              <SidebarPillDither
                                gameId={game.id}
                                accent={game.accent}
                                hasTrailingBadge={Boolean(game.statusBadge && !isRunningThis)}
                                className="h-full w-full"
                              />
                            </div>
                          )}

                          {/* Anchored 32x32 morphing slot: center dot (expanded) <-> crisp game emblem (collapsed) */}
                          <span className="relative z-10 inline-flex h-8 w-8 shrink-0 items-center justify-center">
                            <span
                              aria-hidden={sidebarOpen}
                              className={cn(
                                "inline-flex items-center justify-center transition-[opacity,transform,color] duration-[200ms] ease-[var(--ease-out)]",
                                sidebarOpen
                                  ? "opacity-0 scale-75"
                                  : "opacity-100 scale-100"
                              )}
                              style={{
                                color:
                                  active || isRunningThis
                                    ? game.accent
                                    : undefined,
                              }}
                            >
                              <GameEnergyIcon
                                gameId={game.id}
                                className={cn(
                                  "h-[16px] w-[16px] transition-opacity duration-150",
                                  active || isRunningThis
                                    ? "opacity-100"
                                    : "opacity-80 group-hover:opacity-100"
                                )}
                              />
                            </span>
                            <span
                              className="pointer-events-none absolute h-2 w-2 rounded-full transition-[transform,background-color,opacity] duration-[220ms] ease-[var(--ease-drawer)]"
                              style={{
                                transform: sidebarOpen
                                  ? "translate3d(0, 0, 0) scale(1)"
                                  : "translate3d(9px, -9px, 0) scale(0.7)",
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
                                  : isRunningThis || todayStatus
                                  ? 1
                                  : 0,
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
                            <span className="shrink-0 flex items-center gap-1.5">
                              {game.statusBadge && !isRunningThis && (
                                <span
                                  title={
                                    game.statusBadge.detail
                                      ? `${game.statusBadge.label} · ${game.statusBadge.detail}`
                                      : game.statusBadge.label
                                  }
                                  className="text-[10.5px] font-normal italic tracking-[0.01em] text-[var(--text-subtle)]"
                                >
                                  {game.statusBadge.label}
                                </span>
                              )}
                              {isRunningThis ? (
                                <PixelLoader variant="configuring" color={game.accent} size={13} />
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
            </nav>
          </div>

          {/* Bottom: Unified Settings + Updates (2-state) + Cleanup (Broom) Footer */}
          <div className="relative z-10 shrink-0 pt-2">
            {/* Bottom divider */}
            <div
              aria-hidden="true"
              className={cn(
                "mb-2 h-px bg-[var(--border-subtle)]",
                sidebarOpen ? "w-[208px]" : "w-8"
              )}
            />

            <div
              className={cn(
                "flex",
                sidebarOpen
                  ? "w-[208px] flex-row items-center gap-1.5"
                  : "w-8 flex-col items-center gap-1"
              )}
            >
              {/* Settings (flex-1 expanded, 32px icon collapsed; participates in gliding sidebarPill) */}
              <button
                ref={(el) => {
                  sidebarItemRefs.current["settings"] = el;
                }}
                type="button"
                onClick={onOpenSettingsAppearance}
                onMouseEnter={() => prefetchChunk(preloadSettingsView)}
                onFocus={() => prefetchChunk(preloadSettingsView)}
                title={!sidebarOpen ? "Settings" : undefined}
                aria-label="Settings"
                className={cn(
                  "btn-press relative z-10 flex h-8 items-center overflow-hidden rounded-lg text-[13px] transition-[background-color,color] duration-150",
                  sidebarOpen ? "min-w-0 flex-1 pr-2.5" : "w-8 shrink-0",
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

              {/* Updates (T3-style 2-state icon + dismissible 7px amber dot; participates in gliding sidebarPill) */}
              <button
                ref={(el) => {
                  sidebarItemRefs.current["updates"] = el;
                }}
                type="button"
                onClick={onOpenUpdates}
                onMouseEnter={() => prefetchChunk(loadSystemViews)}
                onFocus={() => prefetchChunk(loadSystemViews)}
                title={updatesTooltip}
                aria-label={updatesTooltip}
                className={cn(
                  "btn-press relative z-10 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-[background-color,color] duration-150",
                  hasAvailableUpdate
                    ? page === "updates"
                      ? "text-[var(--tone-warning)]"
                      : "text-[var(--tone-warning)] hover:bg-[var(--tone-warning)]/12"
                    : page === "updates"
                    ? "text-[var(--text-primary)]"
                    : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/75 hover:text-[var(--text-primary)]"
                )}
              >
                {hasAvailableUpdate ? (
                  <ArrowDownCircle className="h-[15px] w-[15px]" />
                ) : (
                  <RefreshCw
                    className={cn(
                      "h-[15px] w-[15px]",
                      checkingUpdates ? "animate-spin" : ""
                    )}
                  />
                )}
                {showUpdateDot && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute right-[5px] top-[5px] h-[7px] w-[7px] rounded-full bg-[var(--tone-warning)] ring-2 ring-[var(--bg-sidebar)]"
                  />
                )}
              </button>

              {/* Process Cleanup (BroomIcon) */}
              <button
                type="button"
                disabled={activeRunGame !== null}
                onClick={onCleanup}
                title="Clean up leftover game & bot processes"
                aria-label="Clean up leftover processes"
                className="btn-press relative z-10 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-[background-color,color] duration-150 hover:bg-[var(--bg-elevated)]/75 hover:text-[var(--text-primary)] disabled:opacity-35"
              >
                <BroomIcon className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Sidebar Game Hover Card */}
      {showSidebarHoverCards && hoveredGame && (
        <Suspense fallback={null}>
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
            wuwaProfile={wuwaProfile}
            fgoProfile={fgoProfile}
            arknightsNotes={arknightsNotes}
            runtime={hoveredRuntime}
            isRunning={
              hoveredGame.kind === "active" &&
              (activeRunGame === hoveredGame.id ||
                (!GAMES[hoveredGame.id].launcherOnly && activeRunGame === "All"))
            }
            todayStatus={
              hoveredGame.kind === "active"
                ? todayStatusByGame[hoveredGame.id]
                : undefined
            }
          />
        </Suspense>
      )}
    </>
  );
});

interface GameAccountSyncMeta {
  connected?: boolean;
  error?: string | null;
}

interface UseGameAccountSyncOptions<TArgs extends unknown[], TData> {
  fetcher: (...args: TArgs) => Promise<TData>;
  apply: (data: TData) => void;
  getMeta: (data: TData) => GameAccountSyncMeta;
  isSilent: (...args: TArgs) => boolean;
  toasts: {
    errorTitle: string;
    successTitle: string;
    successDescription: string;
    catchTitle: string;
    catchFallback: string;
  };
}

function useGameAccountSync<TArgs extends unknown[], TData>(
  options: UseGameAccountSyncOptions<TArgs, TData>
) {
  const [syncing, setSyncing] = useState(false);
  const mountedRef = useRef(true);
  const reqIdRef = useRef(0);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      reqIdRef.current += 1;
    };
  }, []);

  const invalidate = useCallback(() => {
    reqIdRef.current += 1;
    setSyncing(false);
  }, []);

  const sync = useCallback(async (...args: TArgs) => {
    const reqId = ++reqIdRef.current;
    setSyncing(true);
    const { fetcher, apply, getMeta, isSilent, toasts } = optionsRef.current;
    const silent = isSilent(...args);
    try {
      const data = await fetcher(...args);
      if (!mountedRef.current || reqId !== reqIdRef.current) return;
      apply(data);
      const meta = getMeta(data);
      if (meta.error && !silent) {
        halcyonToast.error(toasts.errorTitle, {
          category: "Profiles",
          description: meta.error,
        });
      } else if (!silent && meta.connected) {
        halcyonToast.success(toasts.successTitle, {
          category: "Profiles",
          description: toasts.successDescription,
        });
      }
    } catch (err) {
      if (!mountedRef.current || reqId !== reqIdRef.current) return;
      if (!silent) {
        halcyonToast.error(toasts.catchTitle, {
          category: "Profiles",
          description:
            err instanceof Error
              ? err.message
              : typeof err === "string"
              ? err
              : toasts.catchFallback,
        });
      }
    } finally {
      if (mountedRef.current && reqId === reqIdRef.current) {
        setSyncing(false);
      }
    }
  }, []);

  return { syncing, sync, invalidate };
}

export default function App() {
  const [onboarded, setOnboarded] = useState<boolean>(
    () => !isTauriEnv() || localStorage.getItem(STORAGE_ONBOARDED) === "true"
  );
  const [installStatus, setInstallStatus] = useState<InstallStatus | null>(null);
  const [installerForceOnboarding, setInstallerForceOnboarding] = useState(false);
  const [showUninstallView, setShowUninstallView] = useState(false);

  const refreshInstallStatus = useCallback(() => {
    getInstallStatus()
      .then((st) => {
        setInstallStatus(st);
        if (st.is_installer_launch || st.is_uninstall_launch) {
          setBootVeil("hidden");
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    installSonnerBridge();
  }, []);

  const [prefs, setPrefs] = useState<AppPreferences>(loadPrefs);
  const [dashboardArrive, setDashboardArrive] = useState(false);
  const [bootVeil, setBootVeil] = useState<"visible" | "fading" | "hidden">(() => {
    if (!isTauriEnv()) return "hidden";
    const isOnb = localStorage.getItem(STORAGE_ONBOARDED) === "true";
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    return isOnb && !reduced && prefs.enableAnimations && !prefs.lowPerformanceMode
      ? "visible"
      : "hidden";
  });
  const bootMountedAtRef = useRef<number>(Date.now());
  const dashboardArriveTimerRef = useRef<number | null>(null);
  const bootVeilHideTimerRef = useRef<number | null>(null);
  const deferRefreshAfterOnboardingRef = useRef<boolean>(false);
  const triggerDashboardArrive = useCallback(() => {
    setDashboardArrive(true);
    if (dashboardArriveTimerRef.current !== null) {
      window.clearTimeout(dashboardArriveTimerRef.current);
    }
    dashboardArriveTimerRef.current = window.setTimeout(() => {
      dashboardArriveTimerRef.current = null;
      setDashboardArrive(false);
    }, 950);
  }, []);

  useEffect(() => {
    return () => {
      if (dashboardArriveTimerRef.current !== null) {
        window.clearTimeout(dashboardArriveTimerRef.current);
      }
      if (bootVeilHideTimerRef.current !== null) {
        window.clearTimeout(bootVeilHideTimerRef.current);
      }
    };
  }, []);

  const [enabledGames, setEnabledGames] = useState<GameId[]>(loadEnabledGames);
  const [migratedGames, setMigratedGames] = useState<string[]>([]);
  const [uiStateHydrated, setUiStateHydrated] = useState(false);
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
  const [serverRegion, setServerRegion] = useState<ServerRegionKey>(loadServerRegion);
  const [quickNotes, setQuickNotes] = useState<QuickNoteItem[]>(loadQuickNotes);
  const [activeRunGame, setActiveRunGame] = useState<string | null>(null);
  const [gameRuntimeMap, setGameRuntimeMap] = useState<Record<string, GameRuntimeEntry>>({});
  const [runtimeSyncedAtMs, setRuntimeSyncedAtMs] = useState<number>(() => Date.now());
  const gameRuntimeMapRef = useRef(gameRuntimeMap);
  gameRuntimeMapRef.current = gameRuntimeMap;

  const anyGameRunning = useMemo(
    () => Object.values(gameRuntimeMap).some((g) => g.running),
    [gameRuntimeMap]
  );

  const isLowResourceActive =
    prefs.lowerResourceUsageDuringRun &&
    (activeRunGame !== null || anyGameRunning);

  // Idle-warm secondary view & modal chunks after initial dashboard paint settles
  // so clicking secondary tabs feels instantaneous while startup JS stays lean.
  useEffect(() => {
    if (!onboarded || prefs.lowPerformanceMode || isLowResourceActive) return;

    type IdleWindow = Window & {
      requestIdleCallback?: (
        cb: () => void,
        opts?: { timeout?: number }
      ) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const win = window as IdleWindow;
    let cancelled = false;
    let idleId1: number | null = null;
    let idleId2: number | null = null;
    let wave2Timer: number | null = null;

    const scheduleIdle = (cb: () => void, fallbackMs: number) => {
      if (typeof win.requestIdleCallback === "function") {
        return {
          kind: "idle" as const,
          id: win.requestIdleCallback(cb, { timeout: 3500 }),
        };
      }
      return {
        kind: "timeout" as const,
        id: window.setTimeout(cb, fallbackMs),
      };
    };

    let idleHandle1: { kind: "idle" | "timeout"; id: number } | null = null;
    let idleHandle2: { kind: "idle" | "timeout"; id: number } | null = null;

    const startTimer = window.setTimeout(() => {
      if (cancelled) return;
      idleHandle1 = scheduleIdle(() => {
        if (cancelled) return;
        prefetchChunk(preloadGameDetailView);
        prefetchChunk(loadSystemViews);
        prefetchChunk(loadCommandPalette);
        prefetchChunk(loadGameHoverCard);
        prefetchChunk(loadLiveRunDrawer);

        wave2Timer = window.setTimeout(() => {
          if (cancelled) return;
          idleHandle2 = scheduleIdle(() => {
            if (cancelled) return;
            prefetchChunk(loadRoutinesView);
            prefetchChunk(preloadSettingsView);
            prefetchChunk(loadNotificationTray);
            prefetchChunk(loadShortcutsModal);
            prefetchChunk(loadLogViewerModal);
            prefetchChunk(loadImageLightbox);
          }, 500);
          idleId2 = idleHandle2.id;
        }, 1200);
      }, 400);
      idleId1 = idleHandle1.id;
    }, 1500);

    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
      if (wave2Timer !== null) window.clearTimeout(wave2Timer);
      if (idleHandle1 && idleId1 !== null) {
        if (idleHandle1.kind === "idle") win.cancelIdleCallback?.(idleId1);
        else window.clearTimeout(idleId1);
      }
      if (idleHandle2 && idleId2 !== null) {
        if (idleHandle2.kind === "idle") win.cancelIdleCallback?.(idleId2);
        else window.clearTimeout(idleId2);
      }
    };
  }, [onboarded, prefs.lowPerformanceMode, isLowResourceActive]);

  const effectiveVisualPrefs = useMemo(
    () =>
      resolveVisualPrefs(
        {
          ...DEFAULT_APP_PREFERENCES,
          lowPerformanceMode: prefs.lowPerformanceMode,
          lowerResourceUsageDuringRun: prefs.lowerResourceUsageDuringRun,
          shimmerAsciiArt: prefs.shimmerAsciiArt,
          showBrailleArt: prefs.showBrailleArt,
          showDitherTextures: prefs.showDitherTextures,
          showMatrixProgressBars: prefs.showMatrixProgressBars,
          enableBackdropBlur: prefs.enableBackdropBlur,
          enableAnimations: prefs.enableAnimations,
          highDpiCanvas: prefs.highDpiCanvas,
          maskUidsByDefault: prefs.maskUidsByDefault,
          enableRollingNumbers: prefs.enableRollingNumbers,
          showSidebarHoverCards: prefs.showSidebarHoverCards,
          showSidebarMotifArt: prefs.showSidebarMotifArt,
        },
        isLowResourceActive
      ),
    [
      prefs.lowPerformanceMode,
      prefs.lowerResourceUsageDuringRun,
      prefs.shimmerAsciiArt,
      prefs.showBrailleArt,
      prefs.showDitherTextures,
      prefs.showMatrixProgressBars,
      prefs.enableBackdropBlur,
      prefs.enableAnimations,
      prefs.highDpiCanvas,
      prefs.maskUidsByDefault,
      prefs.enableRollingNumbers,
      prefs.showSidebarHoverCards,
      prefs.showSidebarMotifArt,
      isLowResourceActive,
    ]
  );
  const notifyOnFinishRef = useRef(prefs.notifyOnFinish);
  notifyOnFinishRef.current = prefs.notifyOnFinish;
  const notifDeliveryRef = useRef(prefs.notificationDelivery);
  notifDeliveryRef.current = prefs.notificationDelivery;

  const [routines, setRoutines] = useState<RoutineDocument[]>([]);
  const routinesRef = useRef(routines);
  routinesRef.current = routines;
  const [activeRoutineId, setActiveRoutineId] = useState<string | null>(null);
  const [activeRoutineGame, setActiveRoutineGame] = useState<GameId | null>(null);

  const [shortcuts, setShortcuts] = useState<ShortcutMap>(loadShortcuts);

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
      pushAppNotification(entry);

      if (notifDeliveryRef.current === "toast" || forceToast) {
        const opts = detail ? { description: detail } : undefined;
        if (kind === "success") halcyonToast.success(title, opts);
        else if (kind === "error") halcyonToast.error(title, opts);
        else if (kind === "warning") halcyonToast.warning(title, opts);
        else halcyonToast.info(title, opts);
      }
    },
    []
  );

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(
    () => localStorage.getItem(STORAGE_SIDEBAR_OPEN) !== "false"
  );
  const [settingsInitialCategory, setSettingsInitialCategory] = useState<
    "appearance" | "accounts" | "games_paths"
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
  const [halcyonUpdate, setHalcyonUpdate] = useState<HalcyonUpdateInfo | null>(null);
  const [pitySummary, setPitySummary] = useState<GamePitySummary[]>([]);
  const [syncingPityGame, setSyncingPityGame] = useState<string | null>(null);
  const [endfieldStatus, setEndfieldStatus] = useState<EndfieldStatus | null>(null);
  const [endfieldNotes, setEndfieldNotes] = useState<EndfieldNotesResponse | null>(null);
  const [nikkeStatus, setNikkeStatus] = useState<NikkeStatus | null>(null);
  const [nikkeNotes, setNikkeNotes] = useState<NikkeNotesResponse | null>(null);
  const [morimensStatus, setMorimensStatus] = useState<MorimensStatus | null>(null);
  const [morimensProfile, setMorimensProfile] = useState<MorimensNotesResponse | null>(null);
  const [wuwaStatus, setWuwaStatus] = useState<WuwaStatus | null>(null);
  const [wuwaProfile, setWuwaProfile] = useState<WuwaProfile | null>(null);
  const [fgoStatus, setFgoStatus] = useState<FgoStatus | null>(null);
  const [fgoProfile, setFgoProfile] = useState<FgoNotesResponse | null>(null);
  const [launchingGame, setLaunchingGame] = useState<GameId | null>(null);
  const [stoppingGame, setStoppingGame] = useState<GameId | null>(null);
  const [arknightsStatus, setArknightsStatus] = useState<ArknightsStatus | null>(null);
  const [arknightsNotes, setArknightsNotes] = useState<ArknightsNotesResponse | null>(null);
  const profileSyncMountedRef = useRef(true);
  useEffect(() => {
    profileSyncMountedRef.current = true;
    return () => {
      profileSyncMountedRef.current = false;
    };
  }, []);
  const uiStateHydratedRef = useRef(false);
  const userMutatedUiStateRef = useRef<
    Set<
      | "widgets"
      | "enabledGames"
      | "migratedGames"
      | "prefs"
      | "collapsedGroups"
      | "shortcuts"
      | "serverRegion"
      | "quickNotes"
    >
  >(new Set());
  const latestUiStateRef = useRef({
    overviewWidgets,
    enabledGames,
    migratedGames,
    prefs,
    collapsedGroups,
    shortcuts,
    serverRegion,
    quickNotes,
  });
  latestUiStateRef.current = {
    overviewWidgets,
    enabledGames,
    migratedGames,
    prefs,
    collapsedGroups,
    shortcuts,
    serverRegion,
    quickNotes,
  };
  const lastSavedUiStateRef = useRef<UiState>({});
  const gameSelectionQueue = useRef(Promise.resolve());

  // Serialize this device's edits. A late migration response must never replace
  // a newer optimistic toggle, and the backend applies each change to live state.
  const changeGameSelection = useCallback((change: GameSelectionChange) => {
    const pending = gameSelectionQueue.current
      .then(() => updateGameSelection(change))
      .then((selection) => {
        if (gameSelectionQueue.current !== settled) return;
        latestUiStateRef.current.enabledGames = selection.enabledGames;
        latestUiStateRef.current.migratedGames = selection.migratedGames;
        setEnabledGames(selection.enabledGames);
        setMigratedGames(selection.migratedGames);
        localStorage.setItem(STORAGE_GAMES, JSON.stringify(selection.enabledGames));
      });
    const settled = pending.catch(() => {
      if (change.kind === "setEnabled") {
        halcyonToast.error("Could not save active games", { category: "Settings" });
      }
    });
    gameSelectionQueue.current = settled;
    return pending;
  }, []);
  const [updates, setUpdates] = useState<BotUpdateInfo[] | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const checkingUpdatesRef = useRef(false);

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

  // Lower process priority when a game/bot/routine is running (if enabled)
  useEffect(() => {
    setProcessLowPriority(isLowResourceActive).catch(() => {});
  }, [isLowResourceActive]);

  // Resolve the currently automated game (direct bot run or active game node inside a routine)
  const activeBotRpcGameId = useMemo<GameId | null>(() => {
    if (activeRunGame && activeRunGame in GAMES) {
      return activeRunGame as GameId;
    }
    if (activeRoutineId) {
      if (activeRoutineGame) return activeRoutineGame;
      const routine = routines.find((r) => r.id === activeRoutineId);
      if (routine) {
        const nodeStates = getLiveNodeStatesSnapshot();
        for (const node of routine.nodes) {
          const st = nodeStates[`${activeRoutineId}:${node.id}`];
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
  }, [activeRunGame, activeRoutineId, activeRoutineGame, routines]);

  // Resolve any tracked game currently being played (covers all 7 games including launcher-only Morimens)
  const activePlayingRpcGameId = useMemo<GameId | null>(() => {
    for (const g of GAME_LIST) {
      if (gameRuntimeMap[g.id]?.running) {
        return g.id;
      }
    }
    return null;
  }, [gameRuntimeMap]);

  const rpcTargetGameId = activeBotRpcGameId ?? activePlayingRpcGameId;

  const rpcAccountOverlay = useMemo<{
    identity?: string;
    largeText?: string;
    buttons?: Array<{ label: string; url: string }>;
  }>(() => {
    if (
      !prefs.discordRpcEnabled ||
      !prefs.discordRpcShowGame ||
      !prefs.discordRpcShowAccountDetails ||
      !rpcTargetGameId
    ) {
      return {};
    }
    const gid = rpcTargetGameId;
    const meta = GAMES[gid];

    const pickHoyolabAccount = (gameKey: string) => {
      if (!hoyolabStatus?.connected) return null;
      const selectedUid = hoyolabStatus.selected_uids?.[gameKey];
      const matching = hoyolabStatus.accounts.filter((a) => a.game === gameKey);
      return matching.find((a) => a.uid === selectedUid) ?? matching[0] ?? null;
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

    if (gid === "WutheringWaves") {
      const p = wuwaProfile?.connected ? wuwaProfile : null;
      const st = wuwaStatus?.connected ? wuwaStatus : null;
      if (!p && !st) return {};
      const nick = p?.name || st?.name || "";
      const levelVal = p?.level || st?.level || 0;
      const lv = levelVal > 0 ? `UL ${levelVal}` : "";
      const wp = p
        ? `${p.waveplates}/${p.max_waveplates > 0 ? p.max_waveplates : 240} WP`
        : "";
      const identity = [nick, lv, wp].filter(Boolean).join(" · ");
      return {
        identity: identity || undefined,
        largeText: identity || meta.name,
      };
    }

    if (gid === "FateGrandOrder") {
      const fp = fgoProfile?.connected ? fgoProfile.profile : null;
      const acc = fp?.account ?? (fgoStatus?.connected ? fgoStatus.account : null);
      if (!fp && !acc) return {};
      const nick = acc?.master_name || "Master";
      const levelVal = acc?.master_level || 0;
      const lv = levelVal > 0 ? `Lv. ${levelVal}` : "";
      const region = acc?.region || "";
      const deckLabel =
        fp && fp.decks.length > 0
          ? `${fp.decks.length} support ${fp.decks.length === 1 ? "deck" : "decks"}`
          : "";
      const identity = [nick, lv, region, deckLabel].filter(Boolean).join(" · ");
      const rayshiftUrl = acc?.rayshift_url?.trim() || "";
      return {
        identity: identity || undefined,
        largeText: identity || meta.name,
        buttons: rayshiftUrl
          ? [{ label: "View Profile", url: rayshiftUrl }]
          : undefined,
      };
    }

    return {};
  }, [
    prefs.discordRpcEnabled,
    prefs.discordRpcShowGame,
    prefs.discordRpcShowAccountDetails,
    rpcTargetGameId,
    hoyolabStatus,
    endfieldStatus,
    endfieldNotes,
    arknightsStatus,
    arknightsNotes,
    nikkeStatus,
    nikkeNotes,
    morimensStatus,
    morimensProfile,
    wuwaStatus,
    wuwaProfile,
    fgoStatus,
    fgoProfile,
  ]);

  const rpcActiveRoutineName = useMemo(() => {
    if (!activeRoutineId) return null;
    return routines.find((r) => r.id === activeRoutineId)?.name ?? null;
  }, [activeRoutineId, routines]);

  const discordRpcPayload = useMemo(() => {
    if (!prefs.discordRpcEnabled) return null;

    const customOverride = /^\d{17,20}$/.test(prefs.discordRpcClientId.trim())
      ? prefs.discordRpcClientId.trim()
      : "";
    const isAutomatingGame = activeBotRpcGameId !== null;

    if (rpcTargetGameId && prefs.discordRpcShowGame) {
      const meta = GAMES[rpcTargetGameId];
      const perGameCustom = prefs.discordRpcGameClientIds?.[rpcTargetGameId]?.trim() ?? "";
      const validPerGame = /^\d{17,20}$/.test(perGameCustom) ? perGameCustom : "";
      const resolvedClientId =
        validPerGame || customOverride || DISCORD_RPC_APPS[rpcTargetGameId];
      const usesSharedHalcyonApp = resolvedClientId === DISCORD_RPC_APPS.Halcyon;
      const details = isAutomatingGame
        ? usesSharedHalcyonApp
          ? `${meta.name} · Automating dailies`
          : "Automating dailies"
        : usesSharedHalcyonApp
          ? `${meta.name} · In Game`
          : "In Game";
      const activityState = isAutomatingGame
        ? rpcAccountOverlay.identity ?? meta.botName
        : rpcAccountOverlay.identity ?? "";
      return {
        enabled: true as const,
        clientId: resolvedClientId,
        details,
        activityState,
        largeImage: DISCORD_RPC_GAME_ASSETS[rpcTargetGameId],
        largeText: rpcAccountOverlay.largeText ?? meta.name,
        smallImage: DISCORD_RPC_HALCYON_ICON,
        smallText: "Halcyon",
        buttons: rpcAccountOverlay.buttons,
      };
    }

    if (activeRunGame || activeRoutineId) {
      const label = rpcActiveRoutineName
        ? rpcActiveRoutineName
        : activeRunGame === "All"
        ? "All Dailies"
        : activeRunGame && activeRunGame in GAMES
        ? GAMES[activeRunGame as GameId].name
        : activeRunGame || "Dailies";
      return {
        enabled: true as const,
        clientId: customOverride || DISCORD_RPC_APPS.Halcyon,
        details: prefs.discordRpcShowGame ? `Running ${label}` : "Automating dailies",
        activityState: "",
        largeImage: DISCORD_RPC_HALCYON_ICON,
        largeText: "Halcyon",
      };
    }

    if (prefs.discordRpcShowIdle) {
      return {
        enabled: true as const,
        clientId: customOverride || DISCORD_RPC_APPS.Halcyon,
        details: "Idle in Halcyon",
        activityState: "Ready for daily routines",
        largeImage: DISCORD_RPC_HALCYON_ICON,
        largeText: "Halcyon Automation Hub",
      };
    }

    return null;
  }, [
    prefs.discordRpcEnabled,
    prefs.discordRpcShowGame,
    prefs.discordRpcShowIdle,
    prefs.discordRpcClientId,
    prefs.discordRpcGameClientIds,
    activeRunGame,
    activeRoutineId,
    activeBotRpcGameId,
    rpcTargetGameId,
    rpcActiveRoutineName,
    rpcAccountOverlay,
  ]);

  const discordRpcPayloadKey = useMemo(
    () => (discordRpcPayload ? JSON.stringify(discordRpcPayload) : ""),
    [discordRpcPayload]
  );
  const discordRpcPayloadRef = useRef(discordRpcPayload);
  discordRpcPayloadRef.current = discordRpcPayload;
  const wasDiscordRpcActiveRef = useRef(false);

  // Discord Rich Presence sync: memoized payload key, clear ONCE on idle with NO 20s idle timer
  useEffect(() => {
    if (!discordRpcPayloadKey) {
      if (wasDiscordRpcActiveRef.current) {
        wasDiscordRpcActiveRef.current = false;
        clearDiscordRpc().catch(() => {});
      }
      return;
    }

    wasDiscordRpcActiveRef.current = true;
    const syncRpc = () => {
      const payload = discordRpcPayloadRef.current;
      if (!payload) return;
      setDiscordRpc(payload).catch(() => {});
    };

    syncRpc();
    const timer = window.setInterval(syncRpc, 20_000);
    return () => window.clearInterval(timer);
  }, [discordRpcPayloadKey]);

  const handleChangePrefs = useCallback((patch: Partial<AppPreferences>) => {
    userMutatedUiStateRef.current.add("prefs");
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(STORAGE_PREFS, JSON.stringify(next));
      if (
        "hideBotWindows" in patch ||
        "minimizeToTrayDuringRun" in patch ||
        "minimizeToTrayOnClose" in patch ||
        "lowerResourceUsageDuringRun" in patch ||
        "windowSize" in patch ||
        "discordRpcEnabled" in patch ||
        "discordRpcShowGame" in patch ||
        "discordRpcShowAccountDetails" in patch ||
        "discordRpcShowIdle" in patch ||
        "discordRpcClientId" in patch ||
        "discordRpcGameClientIds" in patch ||
        "autoUpdateGamesBeforeDailies" in patch ||
        "gameUpdaterMaxThreads" in patch ||
        "gameUpdaterSpeedLimitMbps" in patch
      ) {
        lastSavedUiStateRef.current.prefs = next;
        saveUiState({ prefs: next }).catch(() => {});
      }
      return next;
    });
  }, []);

  const handleChangeWindowSize = useCallback(
    async (preset: WindowSizePreset) => {
      handleChangePrefs({ windowSize: preset });
      try {
        await setWindowSizePreset(preset, true);
      } catch (err) {
        halcyonToast.error("Could not resize window", {
          category: "Settings",
          description:
            typeof err === "string"
              ? err
              : "Failed to apply the selected window size preset.",
        });
      }
    },
    [handleChangePrefs]
  );

  const handleChangeShortcut = useCallback(
    (id: ShortcutId, binding: ShortcutBinding) => {
      userMutatedUiStateRef.current.add("shortcuts");
      setShortcuts((prev) => {
        const next = { ...prev, [id]: binding };
        saveShortcuts(next);
        return next;
      });
    },
    []
  );

  const handleResetShortcuts = useCallback(() => {
    userMutatedUiStateRef.current.add("shortcuts");
    const defs = getDefaultShortcuts();
    setShortcuts(defs);
    saveShortcuts(defs);
    halcyonToast.info("Keyboard shortcuts reset", {
      category: "Settings",
      description: "Restored all global and navigation bindings to defaults.",
    });
  }, []);

  const toggleGroup = useCallback((key: string) => {
    userMutatedUiStateRef.current.add("collapsedGroups");
    setCollapsedGroups((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      localStorage.setItem(STORAGE_COLLAPSED, JSON.stringify(next));
      return next;
    });
  }, []);

  const handleChangeWidgets = useCallback((next: OverviewWidgetInstance[]) => {
    userMutatedUiStateRef.current.add("widgets");
    const clean = normalizeGridLayout(next, getWidgetLimits);
    setOverviewWidgets(clean);
    localStorage.setItem(STORAGE_WIDGETS, JSON.stringify(clean));
  }, []);

  const handleApplyLayoutPreset = useCallback(
    (presetId: string) => {
      const preset = OVERVIEW_LAYOUT_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      userMutatedUiStateRef.current.add("widgets");
      const clean = normalizeGridLayout(preset.widgets, getWidgetLimits);
      setOverviewWidgets(clean);
      localStorage.setItem(STORAGE_WIDGETS, JSON.stringify(clean));
      halcyonToast.success(`Applied "${preset.name}" layout`, {
        category: "Dashboard",
        description: "Overview widget grid updated and saved.",
      });
    },
    []
  );

  const handleServerRegionChange = useCallback((next: ServerRegionKey) => {
    userMutatedUiStateRef.current.add("serverRegion");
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

  const handleScheduleServerRegionChange = useCallback(
    (next: "asia" | "europe" | "america") => {
      handleServerRegionChange(normalizeServerRegion(next));
    },
    [handleServerRegionChange]
  );

  const handleChangeQuickNotes = useCallback((next: QuickNoteItem[]) => {
    userMutatedUiStateRef.current.add("quickNotes");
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
      const eg = await fetchHoyolabEndgame(true);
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

  const {
    syncing: hoyolabSyncing,
    sync: refreshHoyolabNotes,
    invalidate: invalidateHoyolabSync,
  } = useGameAccountSync<[silent?: boolean], [HoyolabNotesResponse, HoyolabCheckinStatus | null, EndgameSummaryResponse | null]>({
    fetcher: (silent = true) =>
      Promise.all([
        fetchHoyolabNotes(!silent),
        getHoyolabCheckinStatus().catch(() => null),
        fetchHoyolabEndgame(!silent).catch(() => null),
      ]),
    apply: ([res, ci, eg]) => {
      setHoyolabNotes(res);
      if (ci) setHoyolabCheckin(ci);
      if (eg) setEndgameSummary(eg);
    },
    getMeta: ([res]) => res,
    isSilent: (silent = true) => silent,
    toasts: {
      errorTitle: "HoYoLAB sync failed",
      successTitle: "Synced HoYoLAB Real-Time Notes",
      successDescription: "Refreshed stamina, commissions, and endgame timers.",
      catchTitle: "Could not sync HoYoLAB notes",
      catchFallback: "Check your HoYoLAB connection and try again.",
    },
  });

  const {
    syncing: endfieldSyncing,
    sync: refreshEndfieldNotes,
    invalidate: invalidateEndfieldSync,
  } = useGameAccountSync<[silent?: boolean], EndfieldNotesResponse>({
    fetcher: () => fetchEndfieldNotes(),
    apply: setEndfieldNotes,
    getMeta: (res) => res,
    isSilent: (silent = true) => silent,
    toasts: {
      errorTitle: "Endfield sync failed",
      successTitle: "Synced SKPort Endfield Notes",
      successDescription: "Updated sanity, daily attendance, and base status.",
      catchTitle: "Could not sync Endfield notes",
      catchFallback: "Check your SKPort token and try again.",
    },
  });

  const {
    syncing: nikkeSyncing,
    sync: refreshNikkeNotes,
    invalidate: invalidateNikkeSync,
  } = useGameAccountSync<[silent?: boolean], NikkeNotesResponse>({
    fetcher: () => fetchNikkeNotes(),
    apply: setNikkeNotes,
    getMeta: (res) => res,
    isSilent: (silent = true) => silent,
    toasts: {
      errorTitle: "BlaBlaLink sync failed",
      successTitle: "Synced BlaBlaLink NIKKE profile",
      successDescription: "Updated outpost defense and commander stats.",
      catchTitle: "Could not sync BlaBlaLink notes",
      catchFallback: "Check your BlaBlaLink session and try again.",
    },
  });

  const {
    syncing: morimensSyncing,
    sync: refreshMorimensProfile,
    invalidate: invalidateMorimensSync,
  } = useGameAccountSync<[silent?: boolean], [MorimensNotesResponse, MorimensStatus | null]>({
    fetcher: (silent = true) =>
      Promise.all([
        fetchMorimensProfile(!silent),
        getMorimensStatus().catch(() => null),
      ]),
    apply: ([res, latestStatus]) => {
      setMorimensProfile(res);
      if (latestStatus) {
        setMorimensStatus(latestStatus);
      }
    },
    getMeta: ([res]) => res,
    isSilent: (silent = true) => silent,
    toasts: {
      errorTitle: "Morimens sync failed",
      successTitle: "Synced Morimens profile",
      successDescription: "Fetched latest Keeper stats via Eremora.",
      catchTitle: "Could not sync Morimens profile",
      catchFallback: "Check your Morimens UID and try again.",
    },
  });

  const {
    syncing: wuwaSyncing,
    sync: handleSyncWuwa,
    invalidate: invalidateWuwaSync,
  } = useGameAccountSync<[force?: boolean, silent?: boolean], WuwaProfile>({
    fetcher: (force = false) => fetchWuwaProfile(force),
    apply: (res) => {
      setWuwaProfile(res);
      if (res.connected) {
        setWuwaStatus((prev) => ({
          connected: true,
          uid: res.uid || prev?.uid || null,
          name: res.name || prev?.name || null,
          region: res.region || prev?.region || null,
          level: res.level || prev?.level || null,
          last_synced: res.fetched_at || prev?.last_synced || null,
          has_convene_cache: prev?.has_convene_cache ?? false,
        }));
      }
    },
    getMeta: (res) => res,
    isSilent: (_force = false, silent = false) => silent,
    toasts: {
      errorTitle: "Wuthering Waves sync failed",
      successTitle: "Synced Wuthering Waves profile",
      successDescription: "Refreshed Waveplate and Rover data via Kuro Pass.",
      catchTitle: "Could not sync Wuthering Waves profile",
      catchFallback: "Check your Kuro Pass session and try again.",
    },
  });

  const handleWuwaStatusChange = useCallback(
    (nextStatus: WuwaStatus, nextProfile?: WuwaProfile | null) => {
      invalidateGameProfileCache("WutheringWaves");
      setWuwaStatus(nextStatus);
      if (!nextStatus.connected) {
        invalidateWuwaSync();
        setWuwaProfile(null);
        return;
      }
      if (nextProfile) {
        setWuwaProfile(nextProfile);
      } else {
        void handleSyncWuwa(false, true);
      }
    },
    [handleSyncWuwa, invalidateWuwaSync]
  );

  const handleDisconnectWuwa = useCallback(async () => {
    await disconnectWuwa();
    if (!profileSyncMountedRef.current) return;
    invalidateWuwaSync();
    invalidateGameProfileCache("WutheringWaves");
    setWuwaStatus((prev) => ({
      connected: false,
      uid: null,
      name: null,
      region: null,
      level: null,
      last_synced: null,
      has_convene_cache: prev?.has_convene_cache ?? false,
    }));
    setWuwaProfile(null);
  }, [invalidateWuwaSync]);

  const {
    syncing: fgoSyncing,
    sync: refreshFgoProfile,
    invalidate: invalidateFgoSync,
  } = useGameAccountSync<[silent?: boolean, force?: boolean], FgoNotesResponse>({
    fetcher: (_silent = true, force = false) => fetchFgoProfile(force),
    apply: (res) => {
      setFgoProfile(res);
      if (res.connected && res.profile) {
        setFgoStatus({
          connected: true,
          account: res.profile.account,
        });
      }
    },
    getMeta: (res) => res,
    isSilent: (silent = true) => silent,
    toasts: {
      errorTitle: "Fate/Grand Order sync failed",
      successTitle: "Synced Fate/Grand Order profile",
      successDescription: "Refreshed AP tracker, support roster, and events.",
      catchTitle: "Could not sync Fate/Grand Order profile",
      catchFallback: "Try syncing your Master profile again shortly.",
    },
  });

  const handleConnectFgo = useCallback(
    async (input: {
      region: string;
      friendCode: string;
      masterName?: string;
      masterLevel?: number;
    }) => {
      try {
        const st = await saveFgoAccount(
          input.region,
          input.friendCode,
          input.masterName,
          input.masterLevel
        );
        if (!profileSyncMountedRef.current) return;
        invalidateGameProfileCache("FateGrandOrder");
        setFgoStatus(st);
        halcyonToast.success("Linked Fate/Grand Order Master", {
          category: "Profiles",
          description: st.account?.master_name
            ? `Connected as ${st.account.master_name} (${input.region.toUpperCase()}).`
            : `Connected Master profile on ${input.region.toUpperCase()}.`,
        });
        void refreshFgoProfile(true, true);
      } catch (err) {
        halcyonToast.error("Could not link Fate/Grand Order account", {
          category: "Profiles",
          description:
            err instanceof Error
              ? err.message
              : typeof err === "string"
              ? err
              : "Check your region and friend code, then try again.",
        });
        throw err;
      }
    },
    [refreshFgoProfile]
  );

  const handleDisconnectFgo = useCallback(async () => {
    try {
      await disconnectFgo();
      if (!profileSyncMountedRef.current) return;
      invalidateFgoSync();
      invalidateGameProfileCache("FateGrandOrder");
      setFgoStatus({ connected: false, account: null });
      setFgoProfile(null);
      halcyonToast.info("Disconnected Fate/Grand Order", {
        category: "Profiles",
        description: "Removed your saved Master link from Halcyon.",
      });
    } catch (err) {
      halcyonToast.error("Could not disconnect Fate/Grand Order", {
        category: "Profiles",
        description:
          err instanceof Error
            ? err.message
            : typeof err === "string"
            ? err
            : "Please try disconnecting again.",
      });
    }
  }, [invalidateFgoSync]);

  const {
    syncing: arknightsSyncing,
    sync: refreshArknightsNotes,
    invalidate: invalidateArknightsSync,
  } = useGameAccountSync<[silent?: boolean], ArknightsNotesResponse>({
    fetcher: () => fetchArknightsNotes(),
    apply: setArknightsNotes,
    getMeta: (res) => res,
    isSilent: (silent = true) => silent,
    toasts: {
      errorTitle: "Arknights sync failed",
      successTitle: "Synced Arknights profile",
      successDescription: "Updated Sanity, Base production, and weekly Orundum.",
      catchTitle: "Could not sync Arknights notes",
      catchFallback: "Check your Yostar session and try again.",
    },
  });

  // Cross-device UI state sync (Desktop <-> Phone over Tailscale via %APPDATA%\Halcyon\ui_state.json)
  // Hydrated from the single-round-trip bootstrap snapshot (with getUiState fallback).
  const hydrateUiStateFromSaved = useCallback(
    (saved: UiState | null | undefined) => {
        const mutated = userMutatedUiStateRef.current;
        const current = latestUiStateRef.current;
        let hydratedWidgets = current.overviewWidgets;
        let hydratedPrefs = current.prefs;
        let hydratedCollapsed = current.collapsedGroups;
        let hydratedShortcuts = current.shortcuts;
        let hydratedRegion = current.serverRegion;
        let hydratedNotes = current.quickNotes;

        if (saved && typeof saved === "object") {
          if (!mutated.has("migratedGames")) {
            const rawMigrated = Array.isArray(saved.migratedGames)
              ? Array.from(
                  new Set(
                    saved.migratedGames.filter(
                      (v): v is string => typeof v === "string" && v.length > 0
                    )
                  )
                )
              : [];
            setMigratedGames(rawMigrated);
          }
          if (
            !mutated.has("widgets") &&
            Array.isArray(saved.widgets) &&
            saved.widgets.length > 0
          ) {
            const norm = normalizeGridWidgets(saved.widgets);
            hydratedWidgets = norm;
            setOverviewWidgets(norm);
            localStorage.setItem(STORAGE_WIDGETS, JSON.stringify(norm));
          }
          if (
            !mutated.has("enabledGames") &&
            Array.isArray(saved.enabledGames) &&
            saved.enabledGames.length > 0
          ) {
            const g = saved.enabledGames as GameId[];
            const legacyGames: GameId[] = [];
            for (const [key, id] of [
              [STORAGE_MORIMENS_UI_MIGRATED, "Morimens"],
              [STORAGE_WUWA_UI_MIGRATED, "WutheringWaves"],
              [STORAGE_FGO_UI_MIGRATED, "FateGrandOrder"],
            ] as const) {
              if (!localStorage.getItem(key)) {
                localStorage.setItem(key, "1");
                if (!g.includes(id)) legacyGames.push(id);
              }
            }
            if (legacyGames.length) {
              void changeGameSelection({ kind: "migrate", games: legacyGames });
            }
            setEnabledGames(g);
            localStorage.setItem(STORAGE_GAMES, JSON.stringify(g));
          }
          if (
            !mutated.has("prefs") &&
            saved.prefs &&
            typeof saved.prefs === "object"
          ) {
            const merged = {
              ...DEFAULT_APP_PREFERENCES,
              ...(saved.prefs as Partial<AppPreferences>),
            };
            hydratedPrefs = merged;
            setPrefs(merged);
            localStorage.setItem(STORAGE_PREFS, JSON.stringify(merged));
          }
          if (
            !mutated.has("collapsedGroups") &&
            saved.collapsedGroups &&
            typeof saved.collapsedGroups === "object"
          ) {
            const cg = saved.collapsedGroups as Record<string, boolean>;
            hydratedCollapsed = cg;
            setCollapsedGroups(cg);
            localStorage.setItem(STORAGE_COLLAPSED, JSON.stringify(cg));
          }
          if (
            !mutated.has("shortcuts") &&
            saved.shortcuts &&
            typeof saved.shortcuts === "object"
          ) {
            const sc = {
              ...getDefaultShortcuts(),
              ...(saved.shortcuts as Partial<ShortcutMap>),
            };
            hydratedShortcuts = sc;
            setShortcuts(sc);
            saveShortcuts(sc);
          }

          // Hydrate & migrate serverRegion from ui_state.json
          if (!mutated.has("serverRegion")) {
            const rawSavedRegion =
              saved.serverRegion ?? saved.server_region ?? undefined;
            const localRegion = loadLocalServerRegion();
            const regionMigrated =
              localStorage.getItem(STORAGE_REGION_UI_MIGRATED) === "1";
            if (typeof rawSavedRegion === "string" && rawSavedRegion.trim()) {
              const remoteRegion = normalizeServerRegion(rawSavedRegion);
              if (!regionMigrated && remoteRegion === "Asia" && localRegion && localRegion !== "Asia") {
                localStorage.setItem(STORAGE_REGION_UI_MIGRATED, "1");
                hydratedRegion = localRegion;
                setServerRegion(localRegion);
                saveUiState({ serverRegion: localRegion }).catch(() => {});
              } else {
                if (!regionMigrated) {
                  localStorage.setItem(STORAGE_REGION_UI_MIGRATED, "1");
                }
                hydratedRegion = remoteRegion;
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
              hydratedRegion = localRegion;
              setServerRegion(localRegion);
              saveUiState({ serverRegion: localRegion }).catch(() => {});
            }
          }

          // Hydrate & migrate quickNotes from ui_state.json (preserving local game/weekly metadata)
          if (!mutated.has("quickNotes")) {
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
                hydratedNotes = finalNotes;
                setQuickNotes(finalNotes);
                saveUiState({
                  quickNotes: serializeQuickNotesForSync(finalNotes),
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
                hydratedNotes = finalNotes;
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
                    quickNotes: serializeQuickNotesForSync(finalNotes),
                  }).catch(() => {});
                }
              }
            } else if (!notesMigrated && localNotes && localNotes.length > 0) {
              localStorage.setItem(STORAGE_NOTES_UI_MIGRATED, "1");
              const { next: finalNotes } = applyMondayWeeklyReset(localNotes);
              hydratedNotes = finalNotes;
              setQuickNotes(finalNotes);
              saveUiState({
                quickNotes: serializeQuickNotesForSync(finalNotes),
              }).catch(() => {});
            }
          }
        }
        const preferences = {
          widgets: hydratedWidgets,
          prefs: hydratedPrefs,
          collapsedGroups: hydratedCollapsed,
          shortcuts: hydratedShortcuts,
          serverRegion: hydratedRegion,
          quickNotes: serializeQuickNotesForSync(hydratedNotes),
        };
        const patch = diffUiPreferences(lastSavedUiStateRef.current, preferences, mutated);
        lastSavedUiStateRef.current = preferences;
        uiStateHydratedRef.current = true;
        setUiStateHydrated(true);
        if (Object.keys(patch).length) {
          saveUiState(patch).catch(() => {});
        }
    },
    [changeGameSelection]
  );

  // The scan establishes eligibility only. The store checks the shared marker
  // and returns the current selection even if another device already opted out.
  const silverPalaceMigrationPending = useRef(false);
  useEffect(() => {
    if (!onboarded || !uiStateHydrated || silverPalaceMigrationPending.current) return;
    if (migratedGames.includes("SilverPalace")) return;
    if (!scan?.games.some((g) => g.id === "SilverPalace" && g.game_detected)) return;
    silverPalaceMigrationPending.current = true;
    void changeGameSelection({ kind: "migrate", games: ["SilverPalace"] })
      .catch(() => {})
      .finally(() => {
        silverPalaceMigrationPending.current = false;
      });
  }, [onboarded, uiStateHydrated, scan, migratedGames, changeGameSelection]);

  useEffect(() => {
    if (!uiStateHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      const current = latestUiStateRef.current;
      const preferences = {
        widgets: current.overviewWidgets,
        prefs: current.prefs,
        collapsedGroups: current.collapsedGroups,
        shortcuts: current.shortcuts,
        serverRegion: current.serverRegion,
        quickNotes: serializeQuickNotesForSync(current.quickNotes),
      };
      const patch = diffUiPreferences(lastSavedUiStateRef.current, preferences);
      if (!Object.keys(patch).length) return;
      lastSavedUiStateRef.current = preferences;
      saveUiState(patch).catch(() => {});
    }, 600);
    return () => window.clearTimeout(timer);
  }, [overviewWidgets, prefs, collapsedGroups, shortcuts, serverRegion, quickNotes]);

  const initialBootstrapPromiseRef = useRef<Promise<AppBootstrapSnapshot | null> | null>(null);
  const getInitialBootstrap = useCallback(() => {
    if (!initialBootstrapPromiseRef.current) {
      initialBootstrapPromiseRef.current = bootstrapAppState().catch(() => null);
    }
    return initialBootstrapPromiseRef.current;
  }, []);

  const hydrateActiveRoutine = useCallback(
    (
      activeRout: ActiveRoutineRun | null | undefined,
      routineDocs?: RoutineDocument[] | null
    ) => {
      if (!activeRout) {
        setActiveRoutineId(null);
        setActiveRoutineGame(null);
        return;
      }
      setActiveRoutineId(activeRout.routineId);
      const entries = Object.entries(activeRout.nodeStates ?? {});
      for (const [nodeId, status] of entries) {
        setLiveNodeState(`${activeRout.routineId}:${nodeId}`, {
          routineId: activeRout.routineId,
          nodeId,
          status,
        });
      }
      const docs = routineDocs ?? routinesRef.current;
      const doc = docs.find((r) => r.id === activeRout.routineId);
      if (doc) {
        let runningGame: GameId | null = null;
        for (const [nodeId, status] of entries) {
          if (status !== "running") continue;
          const node = doc.nodes.find((n) => n.id === nodeId);
          if (node?.type === "game") {
            const g = node.data?.gameId ?? node.data?.game;
            if (typeof g === "string" && g in GAMES) {
              runningGame = g as GameId;
              break;
            }
          }
        }
        setActiveRoutineGame(runningGame);
      }
    },
    []
  );

  const refreshData = useCallback(async (bootstrap?: AppBootstrapSnapshot | null) => {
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
        wwStatus,
        fgoSt,
        routineList,
        activeRout,
      ] = await Promise.all([
        bootstrap?.environment != null
          ? Promise.resolve(bootstrap.environment)
          : scanEnvironment().catch(() => null),
        bootstrap?.run_history != null
          ? Promise.resolve(bootstrap.run_history)
          : getRunHistory().catch(() => null),
        listScreenshots().catch(() => null),
        getSchedule().catch(() => null),
        bootstrap != null
          ? Promise.resolve(bootstrap.active_run)
          : getRunnerStatus().catch(() => null),
        getAutostartStatus().catch(() => null),
        getHoyolabStatus().catch(() => null),
        getEndfieldStatus().catch(() => null),
        getNikkeStatus().catch(() => null),
        getArknightsStatus().catch(() => null),
        getMorimensStatus().catch(() => null),
        getWuwaStatus().catch(() => null),
        getFgoStatus().catch(() => null),
        listRoutines().catch(() => null),
        bootstrap != null
          ? Promise.resolve(bootstrap.active_routine)
          : getActiveRoutine().catch(() => null),
      ]);
      if (env) setScan(env);
      if (hist) setHistory(hist);
      if (shots) setScreenshots(shots);
      if (sched) setSchedule(sched);
      setActiveRunGame(status?.game ?? null);
      if (autoStatus) setAutostartState(autoStatus);
      if (hoyoStatus) setHoyolabStatus(hoyoStatus);
      if (efStatus) setEndfieldStatus(efStatus);
      if (nkStatus) setNikkeStatus(nkStatus);
      if (akStatus) setArknightsStatus(akStatus);
      if (moriStatus) setMorimensStatus(moriStatus);
      if (wwStatus) {
        setWuwaStatus(wwStatus);
      }
      if (fgoSt) {
        setFgoStatus(fgoSt);
      }
      if (routineList) setRoutines(routineList);
      hydrateActiveRoutine(activeRout, routineList);
      if (bootstrap?.power_countdown?.active) {
        setPowerCountdownState(bootstrap.power_countdown);
      }
      if (bootstrap?.pity_summary != null) {
        setPitySummary(bootstrap.pity_summary);
      } else {
        getPitySummary()
          .then(setPitySummary)
          .catch(() => {});
      }
      if (hoyoStatus?.connected) {
        refreshHoyolabNotes(true);
      }
      if (efStatus?.connected) {
        refreshEndfieldNotes(true);
      }
      if (nkStatus?.connected) {
        refreshNikkeNotes(true);
      }
      if (akStatus?.connected) {
        refreshArknightsNotes(true);
      }
      if (moriStatus?.connected) {
        refreshMorimensProfile(true);
      }
      if (wwStatus?.connected) {
        void handleSyncWuwa(false, true);
      }
      if (fgoSt?.connected) {
        void refreshFgoProfile(true, false);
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
    handleSyncWuwa,
    refreshFgoProfile,
    hydrateActiveRoutine,
  ]);

  const handleToggleAutostart = async (enabled: boolean) => {
    try {
      const updated = await setAutostart(enabled);
      setAutostartState(updated);
      halcyonToast.success(
        updated.enabled ? "Windows autostart enabled" : "Windows autostart disabled",
        {
          category: "Settings",
          description: updated.enabled
            ? "Halcyon will launch automatically at Windows sign-in."
            : "Removed Halcyon from Windows startup apps.",
        }
      );
    } catch (err) {
      halcyonToast.error("Could not update Windows startup", {
        category: "Settings",
        description:
          typeof err === "string"
            ? err
            : "Failed to toggle the Windows sign-in autostart entry.",
      });
    }
  };

  const handleConnectHoyolab = useCallback(
    async (cookie: string) => {
      try {
        const st = await saveHoyolabCookie(cookie);
        if (!profileSyncMountedRef.current) return;
        invalidateGameProfileCache("GenshinImpact");
        invalidateGameProfileCache("StarRail");
        invalidateGameProfileCache("ZenlessZoneZero");
        setHoyolabStatus(st);
        halcyonToast.success("Connected HoYoLAB", {
          category: "Profiles",
          description: `Linked ${st.accounts.length} game account${st.accounts.length === 1 ? "" : "s"} and started initial sync.`,
        });
        refreshHoyolabNotes(true);
      } catch (err) {
        halcyonToast.error("Could not connect HoYoLAB", {
          category: "Profiles",
          description:
            typeof err === "string"
              ? err
              : "Verify your HoYoLAB cookie and try again.",
        });
        throw err;
      }
    },
    [refreshHoyolabNotes]
  );

  const handleSelectHoyolabAccount = useCallback(
    async (game: GameId, uid: string) => {
      try {
        const st = await setHoyolabAccount(game, uid);
        if (!profileSyncMountedRef.current) return;
        invalidateGameProfileCache(game);
        setHoyolabStatus(st);
        halcyonToast.success(`Switched ${GAMES[game].shortName} account`, {
          category: "Profiles",
          description: `Active UID set to ${uid}. Refreshing Real-Time Notes.`,
        });
        refreshHoyolabNotes(true);
      } catch (err) {
        halcyonToast.error("Could not switch HoYoLAB account", {
          category: "Profiles",
          description:
            typeof err === "string"
              ? err
              : "Failed to update the selected HoYoLAB UID.",
        });
      }
    },
    [refreshHoyolabNotes]
  );

  const applyRuntimeSnapshot = useCallback(
    (games: Record<string, GameRuntimeEntry>) => {
      if (!runtimeMapsEqual(gameRuntimeMapRef.current, games)) {
        gameRuntimeMapRef.current = games;
        setGameRuntimeMap(games);
        setRuntimeSyncedAtMs(Date.now());
      }
      setLaunchingGame((cur) => (cur && games[cur]?.running ? null : cur));
      setStoppingGame((cur) => (cur && !games[cur]?.running ? null : cur));
    },
    []
  );

  const handleLaunchGame = useCallback(async (target: GameId) => {
    setLaunchingGame(target);
    try {
      const msg = await launchGame(target);
      halcyonToast.success(
        target === "SilverPalace"
          ? "Opened Silver Palace Launcher"
          : `Launched ${GAMES[target].shortName}`,
        {
          category: "Automation",
          description: msg,
        }
      );
      // Poll runtime status promptly so the button flips to Running / Close quickly
      window.setTimeout(() => {
        getGameRuntimeStatus()
          .then((snap) => {
            applyRuntimeSnapshot(snap.games);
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
      halcyonToast.error(`Could not launch ${GAMES[target].name}`, {
        category: "Automation",
        description:
          err instanceof Error
            ? err.message
            : typeof err === "string"
            ? err
            : "Verify the configured game executable path.",
      });
    }
  }, [applyRuntimeSnapshot]);

  const handleStopGame = useCallback(async (target: GameId) => {
    setStoppingGame(target);
    try {
      const msg = await stopGame(target);
      halcyonToast.info(`Closed ${GAMES[target].shortName}`, {
        category: "Automation",
        description: msg,
      });
      const snap = await getGameRuntimeStatus().catch(() => null);
      if (snap) {
        applyRuntimeSnapshot(snap.games);
      }
    } catch (err) {
      halcyonToast.error(`Could not close ${GAMES[target].name}`, {
        category: "Automation",
        description:
          err instanceof Error
            ? err.message
            : typeof err === "string"
            ? err
            : "The game process may require administrator privileges to close.",
      });
    } finally {
      setStoppingGame((cur) => (cur === target ? null : cur));
    }
  }, [applyRuntimeSnapshot]);

  const handleDisconnectHoyolab = useCallback(async () => {
    try {
      await disconnectHoyolab();
      if (!profileSyncMountedRef.current) return;
      invalidateHoyolabSync();
      invalidateGameProfileCache("GenshinImpact");
      invalidateGameProfileCache("StarRail");
      invalidateGameProfileCache("ZenlessZoneZero");
      setHoyolabStatus({ connected: false, accounts: [], selected_uids: {} });
      setHoyolabNotes(null);
      setHoyolabCheckin(null);
      setEndgameSummary(null);
      halcyonToast.info("Disconnected HoYoLAB", {
        category: "Profiles",
        description: "Cleared saved HoYoLAB credentials and cached notes.",
      });
    } catch (err) {
      halcyonToast.error("Could not disconnect HoYoLAB", {
        category: "Profiles",
        description:
          typeof err === "string"
            ? err
            : "Failed to remove stored HoYoLAB credentials.",
      });
    }
  }, [invalidateHoyolabSync]);

  const handleConnectEndfield = useCallback(
    async (token: string) => {
      try {
        const st = await saveEndfieldToken(token);
        if (!profileSyncMountedRef.current) return;
        invalidateGameProfileCache("Endfield");
        setEndfieldStatus(st);
        halcyonToast.success("Connected SKPort", {
          category: "Profiles",
          description: `Linked ${st.accounts.length} Endfield role${st.accounts.length === 1 ? "" : "s"} and started syncing.`,
        });
        refreshEndfieldNotes(true);
      } catch (err) {
        halcyonToast.error("Could not connect SKPort", {
          category: "Profiles",
          description:
            typeof err === "string"
              ? err
              : "Verify your SKPort token and try again.",
        });
        throw err;
      }
    },
    [refreshEndfieldNotes]
  );

  const handleSelectEndfieldAccount = useCallback(
    async (roleId: string) => {
      try {
        const st = await setEndfieldAccount(roleId);
        if (!profileSyncMountedRef.current) return;
        invalidateGameProfileCache("Endfield");
        setEndfieldStatus(st);
        halcyonToast.success("Switched Endfield role", {
          category: "Profiles",
          description: `Active role UID set to ${roleId}.`,
        });
        refreshEndfieldNotes(true);
      } catch (err) {
        halcyonToast.error("Could not switch Endfield role", {
          category: "Profiles",
          description:
            typeof err === "string"
              ? err
              : "Failed to update the selected Endfield role.",
        });
      }
    },
    [refreshEndfieldNotes]
  );

  const handleDisconnectEndfield = useCallback(async () => {
    try {
      await disconnectEndfield();
      if (!profileSyncMountedRef.current) return;
      invalidateEndfieldSync();
      invalidateGameProfileCache("Endfield");
      setEndfieldStatus({ connected: false, accounts: [], selected_role_id: null });
      setEndfieldNotes(null);
      halcyonToast.info("Disconnected SKPort", {
        category: "Profiles",
        description: "Cleared saved SKPort token and Endfield notes.",
      });
    } catch (err) {
      halcyonToast.error("Could not disconnect SKPort", {
        category: "Profiles",
        description:
          typeof err === "string"
            ? err
            : "Failed to remove stored SKPort credentials.",
      });
    }
  }, [invalidateEndfieldSync]);

  const hoyolabCheckinRef = useRef(hoyolabCheckin);
  hoyolabCheckinRef.current = hoyolabCheckin;
  const endfieldNotesRef = useRef(endfieldNotes);
  endfieldNotesRef.current = endfieldNotes;
  const hoyolabStatusRef = useRef(hoyolabStatus);
  hoyolabStatusRef.current = hoyolabStatus;
  const endfieldStatusRef = useRef(endfieldStatus);
  endfieldStatusRef.current = endfieldStatus;

  const handleClaimHoyolabCheckin = useCallback(
    async (game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero") => {
      setClaimingCheckinGame(game);
      try {
        const res = await claimHoyolabCheckin(game);
        if (res.already_claimed) {
          halcyonToast.info(`${GAMES[game].shortName} check-in already claimed`, {
            category: "Profiles",
            description: res.message,
          });
        } else {
          halcyonToast.success(`Claimed ${GAMES[game].shortName} check-in`, {
            category: "Profiles",
            description: res.message,
          });
        }
        await refreshHoyolabCheckin();
      } catch (err) {
        halcyonToast.error(`${GAMES[game].shortName} check-in failed`, {
          category: "Profiles",
          description:
            typeof err === "string"
              ? err
              : "Could not reach HoYoLAB daily check-in.",
        });
      } finally {
        setClaimingCheckinGame(null);
      }
    },
    [refreshHoyolabCheckin]
  );

  const handleClaimEndfieldAttendance = useCallback(async () => {
    setClaimingCheckinGame("Endfield");
    try {
      const res = await claimEndfieldAttendance();
      if (res.already_claimed) {
        halcyonToast.info("Endfield attendance already claimed", {
          category: "Profiles",
          description: res.message,
        });
      } else {
        halcyonToast.success("Claimed Endfield attendance", {
          category: "Profiles",
          description: res.message,
        });
      }
      refreshEndfieldNotes(true);
    } catch (err) {
      halcyonToast.error("SKPort daily check-in failed", {
        category: "Profiles",
        description:
          typeof err === "string"
            ? err
            : "Could not submit SKPort daily attendance.",
      });
    } finally {
      setClaimingCheckinGame(null);
    }
  }, [refreshEndfieldNotes]);

  const handleClaimAllCheckins = useCallback(async () => {
    setClaimingCheckinGame("All");
    const claimed: string[] = [];
    const errors: string[] = [];
    const latestHoyolabCheckin = hoyolabCheckinRef.current;
    const latestEndfieldNotes = endfieldNotesRef.current;
    try {
      const tasks: Array<{ label: string; run: () => Promise<unknown> }> = [];
      const hoyoTargets: Array<{
        game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero";
        signed: boolean;
        present: boolean;
      }> = [
        {
          game: "GenshinImpact",
          present: Boolean(
            latestHoyolabCheckin?.connected && latestHoyolabCheckin.genshin
          ),
          signed: Boolean(latestHoyolabCheckin?.genshin?.signed),
        },
        {
          game: "StarRail",
          present: Boolean(
            latestHoyolabCheckin?.connected && latestHoyolabCheckin.star_rail
          ),
          signed: Boolean(latestHoyolabCheckin?.star_rail?.signed),
        },
        {
          game: "ZenlessZoneZero",
          present: Boolean(
            latestHoyolabCheckin?.connected && latestHoyolabCheckin.zzz
          ),
          signed: Boolean(latestHoyolabCheckin?.zzz?.signed),
        },
      ];

      for (const t of hoyoTargets) {
        if (!t.present || t.signed) continue;
        tasks.push({
          label: GAMES[t.game].shortName,
          run: () => claimHoyolabCheckin(t.game),
        });
      }

      if (
        latestEndfieldNotes?.connected &&
        latestEndfieldNotes.note &&
        !latestEndfieldNotes.note.attendance_done
      ) {
        tasks.push({
          label: "Endfield",
          run: () => claimEndfieldAttendance(),
        });
      }

      const settled = await Promise.allSettled(tasks.map((task) => task.run()));
      settled.forEach((result, idx) => {
        const label = tasks[idx].label;
        if (result.status === "fulfilled") {
          claimed.push(label);
        } else {
          const err = result.reason;
          errors.push(
            `${label}: ${
              err instanceof Error
                ? err.message
                : typeof err === "string"
                ? err
                : "failed"
            }`
          );
        }
      });

      if (claimed.length > 0) {
        halcyonToast.success("Claimed daily web check-ins", {
          category: "Profiles",
          description: `Collected daily rewards for ${claimed.join(", ")}.`,
        });
      } else if (errors.length === 0) {
        halcyonToast.info("Daily check-ins up to date", {
          category: "Profiles",
          description: "All connected daily check-ins are already claimed today.",
        });
      }
      if (errors.length > 0) {
        halcyonToast.warning("Some daily check-ins failed", {
          category: "Profiles",
          description: errors.join(" · "),
        });
      }

      await Promise.all([
        hoyolabStatusRef.current?.connected
          ? refreshHoyolabCheckin()
          : Promise.resolve(),
        endfieldStatusRef.current?.connected
          ? refreshEndfieldNotes(true)
          : Promise.resolve(),
      ]);
    } finally {
      setClaimingCheckinGame(null);
    }
  }, [refreshHoyolabCheckin, refreshEndfieldNotes]);

  // Optional once-per-day auto-claim for connected HoYoLAB & SKPort web check-ins (per-game stamped after settlement)
  const autoClaimingRef = useRef(false);
  useEffect(() => {
    if (!prefs.autoClaimDailyCheckins || autoClaimingRef.current) return;
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
      2,
      "0"
    )}-${String(now.getDate()).padStart(2, "0")}`;

    type AutoCheckinKey =
      | "GenshinImpact"
      | "StarRail"
      | "ZenlessZoneZero"
      | "Endfield";

    const readStampedDates = (): Partial<Record<AutoCheckinKey, string>> => {
      try {
        const raw = localStorage.getItem(STORAGE_AUTO_CHECKIN_DATES);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            return parsed as Partial<Record<AutoCheckinKey, string>>;
          }
        }
      } catch {
        // ignore corrupt storage
      }
      return {};
    };

    const writeStampedDates = (next: Partial<Record<AutoCheckinKey, string>>) => {
      try {
        localStorage.setItem(STORAGE_AUTO_CHECKIN_DATES, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
    };

    const stamped = readStampedDates();
    let stampedDirty = false;
    const pendingHoyo: Array<"GenshinImpact" | "StarRail" | "ZenlessZoneZero"> = [];

    if (hoyolabCheckin?.connected) {
      const hoyoEntries: Array<{
        key: "GenshinImpact" | "StarRail" | "ZenlessZoneZero";
        present: boolean;
        signed: boolean;
      }> = [
        {
          key: "GenshinImpact",
          present: Boolean(hoyolabCheckin.genshin),
          signed: Boolean(hoyolabCheckin.genshin?.signed),
        },
        {
          key: "StarRail",
          present: Boolean(hoyolabCheckin.star_rail),
          signed: Boolean(hoyolabCheckin.star_rail?.signed),
        },
        {
          key: "ZenlessZoneZero",
          present: Boolean(hoyolabCheckin.zzz),
          signed: Boolean(hoyolabCheckin.zzz?.signed),
        },
      ];

      for (const entry of hoyoEntries) {
        if (!entry.present) continue;
        if (entry.signed) {
          if (stamped[entry.key] !== todayKey) {
            stamped[entry.key] = todayKey;
            stampedDirty = true;
          }
        } else if (stamped[entry.key] !== todayKey) {
          pendingHoyo.push(entry.key);
        }
      }
    }

    let pendingEndfield = false;
    if (endfieldNotes?.connected && endfieldNotes.note) {
      if (endfieldNotes.note.attendance_done) {
        if (stamped.Endfield !== todayKey) {
          stamped.Endfield = todayKey;
          stampedDirty = true;
        }
      } else if (stamped.Endfield !== todayKey) {
        pendingEndfield = true;
      }
    }

    if (stampedDirty) {
      writeStampedDates(stamped);
    }

    if (pendingHoyo.length === 0 && !pendingEndfield) return;

    autoClaimingRef.current = true;
    (async () => {
      try {
        const tasks: Array<{
          key: AutoCheckinKey;
          label: string;
          run: () => Promise<unknown>;
        }> = pendingHoyo.map((g) => ({
          key: g,
          label: GAMES[g].shortName,
          run: () => claimHoyolabCheckin(g),
        }));
        if (pendingEndfield) {
          tasks.push({
            key: "Endfield",
            label: "Endfield",
            run: () => claimEndfieldAttendance(),
          });
        }
        const settled = await Promise.allSettled(tasks.map((task) => task.run()));
        const done: string[] = [];
        const nextStamped = readStampedDates();
        let updatedStamped = false;
        let anyHoyoDone = false;
        let endfieldDone = false;

        settled.forEach((result, idx) => {
          if (result.status === "fulfilled") {
            const task = tasks[idx];
            done.push(task.label);
            nextStamped[task.key] = todayKey;
            updatedStamped = true;
            if (task.key === "Endfield") {
              endfieldDone = true;
            } else {
              anyHoyoDone = true;
            }
          }
        });

        if (updatedStamped) {
          writeStampedDates(nextStamped);
        }

        if (done.length > 0) {
          pushNotification(
            `Auto-claimed daily check-ins (${done.join(", ")})`,
            "success"
          );
          await Promise.all([
            anyHoyoDone ? refreshHoyolabCheckin() : Promise.resolve(),
            endfieldDone ? refreshEndfieldNotes(true) : Promise.resolve(),
          ]);
        }
      } finally {
        autoClaimingRef.current = false;
      }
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
    const onUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<WebhookConfig>).detail;
      if (detail) setWebhookCfg(detail);
    };
    window.addEventListener("halcyon:webhook-config-updated", onUpdated);
    return () => {
      window.removeEventListener("halcyon:webhook-config-updated", onUpdated);
    };
  }, []);

  // Single-round-trip cold-boot hydration (falls back cleanly to individual IPCs on failure)
  useEffect(() => {
    let active = true;
    getInitialBootstrap().then((snap) => {
      if (!active) return;
      if (snap) {
        setInstallStatus(snap.install_status);
        if (
          snap.install_status.is_installer_launch ||
          snap.install_status.is_uninstall_launch
        ) {
          setBootVeil("hidden");
        }
        hydrateUiStateFromSaved(snap.ui_state);
        setWebhookCfg(snap.webhook_config);
        applyRuntimeSnapshot(snap.runtime_status.games);
        if (snap.environment) {
          setScan(snap.environment);
        }
        if (snap.run_history) {
          setHistory(snap.run_history);
        }
        setActiveRunGame(snap.active_run?.game ?? null);
        hydrateActiveRoutine(snap.active_routine);
        setPowerCountdownState(
          snap.power_countdown?.active ? snap.power_countdown : null
        );
        if (snap.pity_summary) {
          setPitySummary(snap.pity_summary);
        }
        return;
      }

      // Graceful fallback if bootstrap_app_state is unavailable
      refreshInstallStatus();
      getUiState()
        .then((saved) => {
          if (active) hydrateUiStateFromSaved(saved);
        })
        .catch(() => {
          if (active) hydrateUiStateFromSaved(null);
        });
      getWebhookConfig()
        .then((c) => {
          if (active) setWebhookCfg(c);
        })
        .catch(() => {});
      getGameRuntimeStatus()
        .then((rt) => {
          if (active) applyRuntimeSnapshot(rt.games);
        })
        .catch(() => {});
    });
    return () => {
      active = false;
    };
  }, [
    getInitialBootstrap,
    hydrateUiStateFromSaved,
    applyRuntimeSnapshot,
    refreshInstallStatus,
    hydrateActiveRoutine,
  ]);

  useEffect(() => {
    if (isTauriEnv()) return;
    return onBridgeTokenPaired(() => {
      initialBootstrapPromiseRef.current = null;
      void bootstrapAppState()
        .then((snap) => {
          setInstallStatus(snap.install_status);
          hydrateUiStateFromSaved(snap.ui_state);
          setWebhookCfg(snap.webhook_config);
          applyRuntimeSnapshot(snap.runtime_status.games);
          setActiveRunGame(snap.active_run?.game ?? null);
          hydrateActiveRoutine(snap.active_routine);
          setPowerCountdownState(
            snap.power_countdown?.active ? snap.power_countdown : null
          );
          void refreshData(snap);
        })
        .catch(() => {
          void refreshData(null);
        });
    });
  }, [
    hydrateUiStateFromSaved,
    applyRuntimeSnapshot,
    hydrateActiveRoutine,
    refreshData,
  ]);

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
    if (wuwaProfile?.connected) {
      const live = computeWuwaWaveplatesLive(wuwaProfile, nowMs);
      checks.push({
        id: "WutheringWaves",
        resource: "Waveplates",
        cur: live.cur,
        max: live.max,
        recSec: live.recoverySec,
      });
    }
    if (fgoProfile?.connected && fgoProfile.profile?.ap) {
      const ap = fgoProfile.profile.ap;
      checks.push({
        id: "FateGrandOrder",
        resource: "AP",
        cur: ap.current_ap,
        max: ap.max_ap,
        recSec: ap.secs_until_full,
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
    wuwaProfile,
    fgoProfile,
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
        halcyonToast.success(`Synced ${GAMES[game].shortName} pulls`, {
          category: "Profiles",
          description: `${updated.total_pulls} total pulls tracked from game webcache.`,
        });
      } catch (err) {
        halcyonToast.error(`Could not sync ${GAMES[game].shortName} pity`, {
          category: "Profiles",
          description:
            typeof err === "string"
              ? err
              : "Open the in-game wish history page first, then retry.",
        });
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
    if (getPeekingScreen()) return;
    setPeekingScreenState(true);
    try {
      const src = await captureDesktopScreenBase64();
      const nowLabel = new Date().toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
        second: "2-digit",
      });
      setLightboxState({
        src,
        label: "Live PC Screen",
        items: [{ src, label: "Live PC Screen", timestamp: `Captured ${nowLabel}` }],
        initialIndex: 0,
        isLiveScreen: true,
      });
    } catch (err) {
      halcyonToast.error("Could not capture PC screen", {
        category: "Screen Peek",
        description:
          typeof err === "string"
            ? err
            : "Desktop capture failed on this display session.",
      });
    } finally {
      setPeekingScreenState(false);
    }
  }, []);

  const handleConnectNikke = useCallback(
    async (cookie: string) => {
      try {
        const st = await saveNikkeCookie(cookie);
        if (!profileSyncMountedRef.current) return;
        invalidateGameProfileCache("Nikke");
        setNikkeStatus(st);
        halcyonToast.success("Connected BlaBlaLink", {
          category: "Profiles",
          description: st.account?.nickname
            ? `Linked commander ${st.account.nickname} and started syncing.`
            : "Linked NIKKE profile and started syncing.",
        });
        refreshNikkeNotes(true);
      } catch (err) {
        halcyonToast.error("Could not connect BlaBlaLink", {
          category: "Profiles",
          description:
            typeof err === "string"
              ? err
              : "Verify your BlaBlaLink cookie and try again.",
        });
        throw err;
      }
    },
    [refreshNikkeNotes]
  );

  const handleDisconnectNikke = useCallback(async () => {
    try {
      await disconnectNikke();
      if (!profileSyncMountedRef.current) return;
      invalidateNikkeSync();
      invalidateGameProfileCache("Nikke");
      setNikkeStatus({ connected: false, account: null });
      setNikkeNotes(null);
      halcyonToast.info("Disconnected BlaBlaLink", {
        category: "Profiles",
        description: "Cleared saved BlaBlaLink session and cached notes.",
      });
    } catch (err) {
      halcyonToast.error("Could not disconnect BlaBlaLink", {
        category: "Profiles",
        description:
          typeof err === "string"
            ? err
            : "Failed to remove stored BlaBlaLink credentials.",
      });
    }
  }, [invalidateNikkeSync]);

  const handleConnectMorimens = useCallback(
    async (uid: string) => {
      try {
        const st = await saveMorimensUid(uid);
        if (!profileSyncMountedRef.current) return;
        invalidateGameProfileCache("Morimens");
        setMorimensStatus(st);
        halcyonToast.success("Linked Morimens profile", {
          category: "Profiles",
          description: st.account?.name
            ? `Connected Keeper ${st.account.name} via Eremora.`
            : "Connected Keeper UID via Eremora.",
        });
        refreshMorimensProfile(true);
      } catch (err) {
        halcyonToast.error("Could not link Morimens UID", {
          category: "Profiles",
          description:
            err instanceof Error
              ? err.message
              : typeof err === "string"
              ? err
              : "Check your Morimens UID and try again.",
        });
        throw err;
      }
    },
    [refreshMorimensProfile]
  );

  const handleDisconnectMorimens = useCallback(async () => {
    try {
      await disconnectMorimens();
      if (!profileSyncMountedRef.current) return;
      invalidateMorimensSync();
      invalidateGameProfileCache("Morimens");
      setMorimensStatus({ connected: false, account: null });
      setMorimensProfile(null);
      halcyonToast.info("Disconnected Morimens profile", {
        category: "Profiles",
        description: "Removed your saved Morimens UID from Halcyon.",
      });
    } catch (err) {
      halcyonToast.error("Could not disconnect Morimens", {
        category: "Profiles",
        description:
          err instanceof Error
            ? err.message
            : typeof err === "string"
            ? err
            : "Failed to clear Morimens profile link.",
      });
    }
  }, [invalidateMorimensSync]);

  const handleSendArknightsCode = async (email: string, server: string) => {
    try {
      await sendArknightsEmailCode(email, server);
      halcyonToast.success("Verification code sent", {
        category: "Profiles",
        description: `Sent Yostar sign-in code to ${email}.`,
      });
    } catch (err) {
      halcyonToast.error("Could not send verification code", {
        category: "Profiles",
        description: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  };

  const handleVerifyArknightsCode = useCallback(
    async (email: string, code: string, server: string) => {
      try {
        const st = await verifyArknightsEmailCode(email, code, server);
        if (!profileSyncMountedRef.current) return;
        invalidateGameProfileCache("Arknights");
        setArknightsStatus(st);
        halcyonToast.success("Connected Arknights", {
          category: "Profiles",
          description: st.account?.nickname
            ? `Linked Doctor ${st.account.nickname} and started syncing.`
            : "Linked Arknights account and started syncing.",
        });
        refreshArknightsNotes(true);
      } catch (err) {
        halcyonToast.error("Arknights verification failed", {
          category: "Profiles",
          description: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }
    },
    [refreshArknightsNotes]
  );

  const handleSaveArknightsToken = useCallback(
    async (channelUid: string, token: string, server: string) => {
      try {
        const st = await saveArknightsToken(channelUid, token, server);
        if (!profileSyncMountedRef.current) return;
        invalidateGameProfileCache("Arknights");
        setArknightsStatus(st);
        halcyonToast.success("Connected Arknights", {
          category: "Profiles",
          description: st.account?.nickname
            ? `Linked Doctor ${st.account.nickname} via token.`
            : "Linked Arknights token and started syncing.",
        });
        refreshArknightsNotes(true);
      } catch (err) {
        halcyonToast.error("Could not save Arknights token", {
          category: "Profiles",
          description: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }
    },
    [refreshArknightsNotes]
  );

  const handleDisconnectArknights = useCallback(async () => {
    try {
      await disconnectArknights();
      if (!profileSyncMountedRef.current) return;
      invalidateArknightsSync();
      invalidateGameProfileCache("Arknights");
      setArknightsStatus({ connected: false, account: null });
      setArknightsNotes(null);
      halcyonToast.info("Disconnected Arknights", {
        category: "Profiles",
        description: "Cleared saved Yostar credentials and Sanity cache.",
      });
    } catch (err) {
      halcyonToast.error("Could not disconnect Arknights", {
        category: "Profiles",
        description: err instanceof Error ? err.message : String(err),
      });
    }
  }, [invalidateArknightsSync]);

  // Live game process watcher & playtime sync (push-first on desktop; visibility-aware resync)
  // Initial snapshot is hydrated via bootstrapAppState() above.
  useEffect(() => {
    let mounted = true;
    let unlisten: (() => void) | null = null;

    const safeApply = (games: Record<string, GameRuntimeEntry>) => {
      if (!mounted) return;
      applyRuntimeSnapshot(games);
    };

    onGameRuntime((snap) => safeApply(snap.games))
      .then((fn) => {
        if (mounted) unlisten = fn;
        else fn();
      })
      .catch(() => {});

    const onVisibilityChange = () => {
      if (!document.hidden) {
        getGameRuntimeStatus()
          .then((snap) => safeApply(snap.games))
          .catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      mounted = false;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      unlisten?.();
    };
  }, [applyRuntimeSnapshot]);

  // Web-bridge fallback poll only when not in native Tauri desktop mode
  useVisibleInterval(
    () => {
      getGameRuntimeStatus()
        .then((snap) => applyRuntimeSnapshot(snap.games))
        .catch(() => {});
    },
    isTauriEnv() ? null : 15_000,
    false
  );

  // Periodic gentle HoYoLAB sync every 15 minutes when connected & visible
  useVisibleInterval(
    () => {
      refreshHoyolabNotes(true);
    },
    hoyolabStatus?.connected ? 15 * 60 * 1000 : null,
    true
  );

  // Periodic gentle SKPort sync every 15 minutes when connected & visible
  useVisibleInterval(
    () => {
      refreshEndfieldNotes(true);
    },
    endfieldStatus?.connected ? 15 * 60 * 1000 : null,
    true
  );

  // Periodic gentle BlaBlaLink sync every 15 minutes when connected & visible
  useVisibleInterval(
    () => {
      refreshNikkeNotes(true);
    },
    nikkeStatus?.connected ? 15 * 60 * 1000 : null,
    true
  );

  // Periodic gentle Wuthering Waves sync every 15 minutes when connected & visible
  useVisibleInterval(
    () => {
      void handleSyncWuwa(false, true);
    },
    wuwaStatus?.connected ? 15 * 60 * 1000 : null,
    true
  );

  // Periodic gentle Fate/Grand Order sync every 15 minutes when connected & visible
  useVisibleInterval(
    () => {
      void refreshFgoProfile(true, false);
    },
    fgoStatus?.connected ? 15 * 60 * 1000 : null,
    true
  );

  // Periodic gentle Arknights (Yostar Passport) sync every 15 minutes when connected & visible
  useVisibleInterval(
    () => {
      refreshArknightsNotes(true);
    },
    arknightsStatus?.connected ? 15 * 60 * 1000 : null,
    true
  );

  // Periodic gentle Morimens (Eremora) sync every 15 minutes when connected & visible
  useVisibleInterval(
    () => {
      refreshMorimensProfile(true);
    },
    morimensStatus?.connected ? 15 * 60 * 1000 : null,
    true
  );

  // Crash-safe override recovery check once on startup
  useEffect(() => {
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
  }, [pushNotification]);

  // Skip startup refreshData while Onboarding is mounted (Onboarding performs its own initial scan).
  // After finishing Onboarding, defer the full background refresh until the dashboardArrive entrance settles (~1080ms)
  // so 15+ IPC calls & cascading React re-renders never stall the entrance animation.
  const usedBootstrapForInitialRefreshRef = useRef(false);
  useEffect(() => {
    if (!onboarded) return;
    if (deferRefreshAfterOnboardingRef.current) {
      deferRefreshAfterOnboardingRef.current = false;
      const timer = window.setTimeout(() => {
        void refreshData();
      }, 1080);
      return () => window.clearTimeout(timer);
    }
    if (!usedBootstrapForInitialRefreshRef.current) {
      let cancelled = false;
      getInitialBootstrap().then((snap) => {
        if (cancelled) return;
        usedBootstrapForInitialRefreshRef.current = true;
        void refreshData(snap);
      });
      return () => {
        cancelled = true;
      };
    }
    void refreshData();
  }, [onboarded, refreshData, getInitialBootstrap]);

  useEffect(() => {
    let active = true;
    let unlistenLog: (() => void) | undefined;
    let unlistenState: (() => void) | undefined;
    let unlistenNode: (() => void) | undefined;
    let unlistenRoutine: (() => void) | undefined;
    let unlistenPower: (() => void) | undefined;

    onRunnerLog((ev) => {
      if (!active) return;
      pushLiveLog(ev);
    })
      .then((fn) => {
        if (active) unlistenLog = fn;
        else fn();
      })
      .catch(() => {});

    onRunnerState((ev) => {
      if (!active) return;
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
        invalidateScreenshotCache();
        getRunHistory().then(setHistory).catch(() => {});
        listScreenshots().then(setScreenshots).catch(() => {});
        scanEnvironment().then(setScan).catch(() => {});
      }
    })
      .then((fn) => {
        if (active) unlistenState = fn;
        else fn();
      })
      .catch(() => {});

    onRoutineNodeState((ev) => {
      if (!active) return;
      setLiveNodeState(`${ev.routineId}:${ev.nodeId}`, ev);
      if (ev.status === "running") {
        const routine = routinesRef.current.find((r) => r.id === ev.routineId);
        const node = routine?.nodes.find((n) => n.id === ev.nodeId);
        if (node?.type === "game") {
          const g = node.data?.gameId ?? node.data?.game;
          if (typeof g === "string" && g in GAMES) {
            setActiveRoutineGame(g as GameId);
          }
        }
      }
    })
      .then((fn) => {
        if (active) unlistenNode = fn;
        else fn();
      })
      .catch(() => {});

    onRoutineState((ev) => {
      if (!active) return;
      if (ev.running) {
        setActiveRoutineId(ev.routineId);
      } else {
        setActiveRoutineId(null);
        setActiveRoutineGame(null);
        if (ev.message && notifyOnFinishRef.current) {
          pushNotification(
            ev.message,
            ev.hadFailure ? "warning" : "success",
            ev.hadFailure
              ? "One or more game steps failed; Sleep/Shutdown actions were automatically protected."
              : undefined
          );
        }
        invalidateScreenshotCache();
        getRunHistory().then(setHistory).catch(() => {});
        listScreenshots().then(setScreenshots).catch(() => {});
        scanEnvironment().then(setScan).catch(() => {});
      }
    })
      .then((fn) => {
        if (active) unlistenRoutine = fn;
        else fn();
      })
      .catch(() => {});

    onPowerCountdown((ev) => {
      if (!active) return;
      setPowerCountdownState(ev.active ? ev : null);
    })
      .then((fn) => {
        if (active) unlistenPower = fn;
        else fn();
      })
      .catch(() => {});

    return () => {
      active = false;
      unlistenLog?.();
      unlistenState?.();
      unlistenNode?.();
      unlistenRoutine?.();
      unlistenPower?.();
    };
  }, [pushNotification]);

  const runUpdateCheck = useCallback(async (silent: boolean) => {
    if (checkingUpdatesRef.current) return;
    checkingUpdatesRef.current = true;
    setCheckingUpdates(true);
    try {
      const [botResult, appResult] = await Promise.allSettled([
        checkBotUpdates(),
        checkHalcyonUpdate(),
      ]);
      if (botResult.status === "fulfilled") {
        setUpdates(botResult.value);
      }
      if (appResult.status === "fulfilled") {
        setHalcyonUpdate(appResult.value);
      }
      if (!silent && botResult.status === "rejected") {
        const err = botResult.reason;
        halcyonToast.error(
          appResult.status === "fulfilled"
            ? "Bot update check failed"
            : "Update check failed",
          {
            category: "Updates",
            description:
              typeof err === "string"
                ? err
                : "Unable to reach GitHub Releases right now. Try again shortly.",
          }
        );
      }
    } finally {
      checkingUpdatesRef.current = false;
      setCheckingUpdates(false);
    }
  }, []);

  const handleCheckUpdates = useCallback(() => {
    void runUpdateCheck(false);
  }, [runUpdateCheck]);

  const handleLaunchBotUpdater = useCallback(
    async (game: GameId) => {
      const meta = GAMES[game];
      const method = prefs.botUpdateMethod;
      const mirror =
        prefs.botUpdateMirror === "custom"
          ? prefs.customMirrorUrl
          : prefs.botUpdateMirror;
      if (method === "launcher") {
        const toastId = toast.loading(`Launching ${meta.botName} updater...`);
        try {
          const msg = await launchBotUpdater(game, method, mirror);
          halcyonToast.success(`${meta.botName} updater launched`, {
            id: toastId,
            category: "Updates",
            description: msg,
          });
        } catch (err) {
          halcyonToast.error(`Could not update ${meta.botName}`, {
            id: toastId,
            category: "Updates",
            description:
              typeof err === "string"
                ? err
                : "Failed to start the external bot updater.",
          });
        }
      } else {
        try {
          await runTrackedActivity({
            key: game,
            title: `Updating ${meta.botName}`,
            initialMessage: "Fetching latest release from GitHub…",
            accent: meta.accent,
            run: () => launchBotUpdater(game, method, mirror),
          });
          handleCheckUpdates();
        } catch {
          // Error toast already shown by runTrackedActivity
        }
      }
    },
    [
      prefs.botUpdateMethod,
      prefs.botUpdateMirror,
      prefs.customMirrorUrl,
      handleCheckUpdates,
    ]
  );

  // Silent background check on launch if enabled so the Updates icon badge appears automatically
  const launchUpdateAttemptedRef = useRef(false);
  useEffect(() => {
    if (
      onboarded &&
      !dashboardArrive &&
      prefs.checkUpdatesOnLaunch &&
      (updates === null || halcyonUpdate === null) &&
      !checkingUpdates &&
      !launchUpdateAttemptedRef.current
    ) {
      launchUpdateAttemptedRef.current = true;
      void runUpdateCheck(true);
    }
  }, [
    onboarded,
    dashboardArrive,
    prefs.checkUpdatesOnLaunch,
    updates,
    halcyonUpdate,
    checkingUpdates,
    runUpdateCheck,
  ]);

  // Periodic background check (every 4h) while the app stays open so new Halcyon & bot releases surface automatically
  useEffect(() => {
    if (!onboarded || !prefs.checkUpdatesOnLaunch) return;
    const id = window.setInterval(() => {
      void runUpdateCheck(true);
    }, 4 * 60 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [onboarded, prefs.checkUpdatesOnLaunch, runUpdateCheck]);

  const updatesPageAttemptedRef = useRef(false);
  useEffect(() => {
    if (
      page === "updates" &&
      (updates === null || halcyonUpdate === null) &&
      !checkingUpdates &&
      !updatesPageAttemptedRef.current
    ) {
      updatesPageAttemptedRef.current = true;
      void runUpdateCheck(true);
    }
  }, [page, updates, halcyonUpdate, checkingUpdates, runUpdateCheck]);

  const handleCompleteOnboarding = useCallback(
    async (
      selected: GameId[],
      handoffExe?: string | null,
      hydrated?: OnboardingCompletePayload
    ) => {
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

      // Hydrate Dashboard synchronously from Onboarding's already-fresh state so cards render
      // immediately without skeleton-to-card pop-in or mid-animation IPC storms.
      if (hydrated?.scan) {
        setScan(hydrated.scan);
      }
      if (hydrated?.schedule) {
        setSchedule(hydrated.schedule);
      }
      if (hydrated?.autostart) {
        setAutostartState(hydrated.autostart);
      }
      setInitialLoading(false);
      deferRefreshAfterOnboardingRef.current = true;

      const prevMigrated = latestUiStateRef.current.migratedGames;
      const nextMigrated = prevMigrated.includes("SilverPalace")
        ? prevMigrated
        : [...prevMigrated, "SilverPalace"];
      latestUiStateRef.current.enabledGames = selected;
      latestUiStateRef.current.migratedGames = nextMigrated;
      latestUiStateRef.current.overviewWidgets = seededWidgets;
      userMutatedUiStateRef.current.add("enabledGames");
      userMutatedUiStateRef.current.add("migratedGames");
      userMutatedUiStateRef.current.add("widgets");
      setEnabledGames(selected);
      setMigratedGames(nextMigrated);
      setOverviewWidgets(seededWidgets);
      setOnboarded(true);
      setPage("overview");

      lastSavedUiStateRef.current.widgets = seededWidgets;
      const save = gameSelectionQueue.current.then(() =>
        saveUiState({
          onboarded: true,
          enabledGames: selected,
          migratedGames: nextMigrated,
          widgets: seededWidgets,
        })
      );
      gameSelectionQueue.current = save.catch(() => {});
      if (handoffExe) {
        try {
          await save;
          await handoffToInstalledHalcyon(handoffExe);
          return;
        } catch (err) {
          halcyonToast.error("Could not launch installed Halcyon", {
            category: "Workspace",
            description: err instanceof Error ? err.message : String(err),
          });
        }
      }

      if (effectiveVisualPrefs.enableAnimations) {
        triggerDashboardArrive();
      }
    },
    [effectiveVisualPrefs.enableAnimations, setPage, triggerDashboardArrive]
  );

  // Cold-launch boot veil: dissolves immediately once initial scan settles (safety max 950ms)
  useEffect(() => {
    if (bootVeil !== "visible") return;
    const dismiss = () => {
      setBootVeil("fading");
      triggerDashboardArrive();
      if (bootVeilHideTimerRef.current !== null) {
        window.clearTimeout(bootVeilHideTimerRef.current);
      }
      bootVeilHideTimerRef.current = window.setTimeout(() => {
        bootVeilHideTimerRef.current = null;
        setBootVeil("hidden");
      }, 320);
    };
    if (!initialLoading) {
      dismiss();
      return;
    }
    const elapsed = Date.now() - bootMountedAtRef.current;
    const maxTimer = window.setTimeout(dismiss, Math.max(120, 950 - elapsed));
    return () => window.clearTimeout(maxTimer);
  }, [bootVeil, initialLoading, triggerDashboardArrive]);

  const handleReplayOnboarding = useCallback(() => {
    setOnboarded(false);
  }, []);

  const handleToggleGame = useCallback(
    (id: GameId) => {
      const prev = latestUiStateRef.current.enabledGames;
      const exists = prev.includes(id);
      const next = exists ? prev.filter((g) => g !== id) : [...prev, id];
      if (next.length === 0) {
        halcyonToast.info("Keep at least one game enabled", {
          category: "Settings",
          description: "Enable another title before hiding your last active game.",
        });
        return;
      }
      latestUiStateRef.current.enabledGames = next;
      localStorage.setItem(STORAGE_GAMES, JSON.stringify(next));
      userMutatedUiStateRef.current.add("enabledGames");
      userMutatedUiStateRef.current.add("migratedGames");
      setEnabledGames(next);
      void changeGameSelection({ kind: "setEnabled", game: id, enabled: !exists });
      if (page === id && !next.includes(id)) {
        setPage("overview");
      }
    },
    [changeGameSelection, page, setPage]
  );

  const handleRun = useCallback(
    async (target: "All" | GameId) => {
      clearLiveLogs();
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
    },
    [pushNotification]
  );

  const handleRunRoutine = useCallback(
    async (routineId: string) => {
      clearLiveLogs();
      clearLiveNodeStates();
      setActiveRoutineGame(null);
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
  }, [routines, handleRunRoutine, handleRun]);

  const handleStop = useCallback(async () => {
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
  }, [activeRoutineId, pushNotification]);

  const handleOpenNotifications = useCallback(() => {
    toggleNotificationTray();
  }, []);

  // Editable global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (getShortcutsModalOpen()) return;
      if (e.altKey && e.key === "F4" && isTauriEnv()) {
        e.preventDefault();
        void quitApp();
        return;
      }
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
        toggleCommandPalette();
      } else if (matchesShortcut(e, shortcuts.openShortcuts)) {
        e.preventDefault();
        setShortcutsModalOpen(true);
      } else if (matchesShortcut(e, shortcuts.toggleNotifications)) {
        e.preventDefault();
        handleOpenNotifications();
      } else if (matchesShortcut(e, shortcuts.toggleSidebar)) {
        e.preventDefault();
        handleToggleSidebar();
      } else if (matchesShortcut(e, shortcuts.refreshData)) {
        e.preventDefault();
        refreshData();
        halcyonToast.info("Refreshed dashboard data", {
          category: "Dashboard",
          description: "Rescanned environment, run history, and synced profiles.",
        });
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

  const handleCleanup = useCallback(async () => {
    const id = toast.loading("Cleaning up leftover game processes...");
    try {
      await cleanupProcesses();
      halcyonToast.success("Cleanup complete", {
        id,
        category: "Automation",
        description: "Cleared leftover game and automation helper processes.",
      });
    } catch (err) {
      halcyonToast.error("Cleanup failed", {
        id,
        category: "Automation",
        description:
          typeof err === "string"
            ? err
            : "Could not terminate all leftover processes.",
      });
    }
  }, []);

  const handleOpenFolder = useCallback(async () => {
    try {
      await openAutomationFolder();
    } catch (err) {
      halcyonToast.error("Could not open Halcyon folder", {
        category: "Workspace",
        description:
          typeof err === "string"
            ? err
            : "Verify that your Halcyon workspace folder exists on disk.",
      });
    }
  }, []);

  const automationRootRef = useRef("C:\\Halcyon");
  automationRootRef.current = scan?.automation_root ?? "C:\\Halcyon";

  const logModalReqIdRef = useRef(0);

  const pickInitialRunSessionId = useCallback(
    (sessions: LogSession[], run: RunRecord): string | undefined => {
      if (sessions.length === 0) return undefined;
      const matching = sessions.filter(
        (s) =>
          (run.log_file && s.run_record?.log_file === run.log_file) ||
          (run.timestamp && s.run_record?.timestamp === run.timestamp)
      );
      const pool = matching.length > 0 ? matching : sessions;
      const failedOrStale = pool.find(
        (s) =>
          Boolean(s.stale_bot_log_notice) ||
          (s.exit_code != null && s.exit_code !== 0) ||
          s.status === "failed" ||
          s.status === "error" ||
          s.status === "timeout"
      );
      return (failedOrStale ?? pool[0])?.id;
    },
    []
  );

  const handleViewRunLog = useCallback(
    async (run: RunRecord) => {
      const reqId = ++logModalReqIdRef.current;
      const title = `Run log · ${
        run.timestamp ? new Date(run.timestamp).toLocaleString() : "Recent run"
      }`;
      const singleGameId: GameId | undefined =
        run.results.length === 1 && run.results[0].game in GAMES
          ? (run.results[0].game as GameId)
          : undefined;
      const runFile = run.log_file ?? undefined;
      const fallbackPath = runFile ?? `${automationRootRef.current}\\logs`;

      setLogModalState({
        title,
        path: fallbackPath,
        content: "",
        loading: true,
        gameId: singleGameId,
        runFile,
      });

      const [sessionsRes, rawRes] = await Promise.allSettled([
        getLogSessions(singleGameId ?? null, runFile ?? null),
        runFile ? readRunLog(runFile) : Promise.resolve(null),
      ]);

      if (logModalReqIdRef.current !== reqId || !getLogModalState()) return;

      const sessions =
        sessionsRes.status === "fulfilled" ? sessionsRes.value : [];
      const rawLog = rawRes.status === "fulfilled" ? rawRes.value : null;
      const initialSessionId = pickInitialRunSessionId(sessions, run);
      const initialSession = sessions.find((s) => s.id === initialSessionId);

      const fallbackContent =
        rawLog?.content ??
        (rawRes.status === "rejected" && typeof rawRes.reason === "string"
          ? rawRes.reason
          : JSON.stringify(run, null, 2));

      setLogModalState({
        title,
        path: rawLog?.path || initialSession?.source_path || fallbackPath,
        content: fallbackContent,
        loading: false,
        gameId: singleGameId,
        runFile,
        sessions,
        initialSessionId,
      });
    },
    [pickInitialRunSessionId]
  );

  const handleViewBotLog = useCallback(async (gameId: GameId) => {
    const reqId = ++logModalReqIdRef.current;
    const meta = GAMES[gameId];
    const title = `${meta.name} · ${meta.botName} log`;
    setLogModalState({
      title,
      path: "Loading...",
      content: "",
      loading: true,
      gameId,
    });

    const [sessionsRes, rawRes] = await Promise.allSettled([
      getLogSessions(gameId, null),
      readBotLog(gameId),
    ]);

    if (logModalReqIdRef.current !== reqId || !getLogModalState()) return;

    const sessions =
      sessionsRes.status === "fulfilled" ? sessionsRes.value : [];
    const rawLog = rawRes.status === "fulfilled" ? rawRes.value : null;

    if (sessions.length > 0) {
      const initialSession = sessions[0];
      setLogModalState({
        title,
        path: initialSession.source_path || rawLog?.path || "Bot log",
        content: rawLog?.content ?? initialSession.content,
        loading: false,
        gameId,
        sessions,
        initialSessionId: initialSession.id,
      });
      return;
    }

    if (rawLog) {
      setLogModalState({
        title,
        path: rawLog.path,
        content: rawLog.content,
        loading: false,
        gameId,
        sessions: [],
      });
      return;
    }

    const errMsg =
      rawRes.status === "rejected" && typeof rawRes.reason === "string"
        ? rawRes.reason
        : sessionsRes.status === "rejected" &&
          typeof sessionsRes.reason === "string"
        ? sessionsRes.reason
        : "Could not read bot log file.";

    setLogModalState({
      title,
      path: "Not found",
      content: errMsg,
      loading: false,
      gameId,
      sessions: [],
    });
  }, []);

  const handleOpenScreenshot = useCallback(
    (
      src: string,
      label: string,
      filePath?: string | null,
      gallery?: { items: LightboxItem[]; initialIndex: number }
    ) => {
      setLightboxState({
        src,
        label,
        filePath,
        items: gallery?.items,
        initialIndex: gallery?.initialIndex,
      });
    },
    []
  );

  const handlePreviewContextImage = useCallback(
    (src: string, meta?: { alt?: string; path?: string | null }) => {
      setLightboxState({
        src,
        label: meta?.alt || "Image",
        filePath: meta?.path ?? null,
      });
    },
    []
  );

  const handleOpenCommandPalette = useCallback(() => setCommandPaletteOpen(true), []);
  const handleOpenRoutines = useCallback(() => setPage("routines"), [setPage]);
  const handleOpenHistory = useCallback(() => setPage("history"), [setPage]);
  const handleOpenSettingsAccounts = useCallback(() => {
    setSettingsInitialCategory("accounts");
    setPage("settings");
  }, [setPage]);
  const handleOpenSettingsGamesPaths = useCallback(() => {
    setSettingsInitialCategory("games_paths");
    setPage("settings");
  }, [setPage]);
  const handleOpenSettingsAppearance = useCallback(() => {
    setSettingsInitialCategory("appearance");
    setPage("settings");
  }, [setPage]);
  const handleRefreshHoyolabManual = useCallback(
    () => refreshHoyolabNotes(false),
    [refreshHoyolabNotes]
  );
  const handleRefreshEndfieldManual = useCallback(
    () => refreshEndfieldNotes(false),
    [refreshEndfieldNotes]
  );
  const handleRefreshArknightsManual = useCallback(
    () => refreshArknightsNotes(false),
    [refreshArknightsNotes]
  );
  const handleRefreshNikkeManual = useCallback(
    () => refreshNikkeNotes(false),
    [refreshNikkeNotes]
  );
  const handleRefreshMorimensManual = useCallback(
    () => refreshMorimensProfile(false),
    [refreshMorimensProfile]
  );
  const handleSyncWuwaManual = useCallback(
    (force = true) => handleSyncWuwa(force, false),
    [handleSyncWuwa]
  );
  const handleRefreshFgoManual = useCallback(
    (force = true) => {
      void refreshFgoProfile(false, force);
    },
    [refreshFgoProfile]
  );

  const accountConnectedMap = useMemo(
    () => ({
      hoyolab: hoyolabStatus ? hoyolabStatus.connected : null,
      endfield: endfieldStatus ? endfieldStatus.connected : null,
      arknights: arknightsStatus ? arknightsStatus.connected : null,
      nikke: nikkeStatus ? nikkeStatus.connected : null,
      morimens: morimensStatus ? morimensStatus.connected : null,
      wuwa: wuwaStatus ? wuwaStatus.connected : null,
      fgo: fgoStatus ? fgoStatus.connected : null,
    }),
    [
      hoyolabStatus?.connected,
      endfieldStatus?.connected,
      arknightsStatus?.connected,
      nikkeStatus?.connected,
      morimensStatus?.connected,
      wuwaStatus?.connected,
      fgoStatus?.connected,
    ]
  );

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

  const relevantBotUpdates = useMemo(
    () =>
      updates?.filter(
        (u) => enabledGames.includes(u.id as GameId) && u.update_available
      ) ?? [],
    [updates, enabledGames]
  );

  const updatesCount = useMemo(
    () =>
      countAvailableUpdates({
        botUpdates: relevantBotUpdates,
        halcyonUpdate,
      }),
    [relevantBotUpdates, halcyonUpdate]
  );

  const hasAvailableUpdate = updatesCount > 0;

  const updateSignature = useMemo(() => {
    const halcyonPart = halcyonUpdate?.update_available
      ? halcyonUpdate.latest_version ?? "available"
      : "";
    const botsPart = relevantBotUpdates
      .map((b) => `${b.id}:${b.latest_version ?? "available"}`)
      .sort()
      .join(",");
    return `halcyon:${halcyonPart}|bots:${botsPart}`;
  }, [halcyonUpdate, relevantBotUpdates]);

  const [seenUpdateSig, setSeenUpdateSig] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_SEEN_UPDATE_SIG) ?? "";
    } catch {
      return "";
    }
  });

  const latestUpdateSigRef = useRef({ hasAvailableUpdate, updateSignature });
  latestUpdateSigRef.current = { hasAvailableUpdate, updateSignature };

  const markUpdatesSeen = useCallback(() => {
    const { hasAvailableUpdate: hasUpd, updateSignature: sig } =
      latestUpdateSigRef.current;
    if (!hasUpd) return;
    setSeenUpdateSig((prev) => {
      if (prev === sig) return prev;
      try {
        localStorage.setItem(STORAGE_SEEN_UPDATE_SIG, sig);
      } catch {
        // ignore storage errors
      }
      return sig;
    });
  }, []);

  useEffect(() => {
    if (page === "updates" && hasAvailableUpdate) {
      markUpdatesSeen();
    }
  }, [page, hasAvailableUpdate, updateSignature, markUpdatesSeen]);

  const showUpdateDot =
    hasAvailableUpdate && seenUpdateSig !== updateSignature;

  const updatesTooltip = useMemo(
    () =>
      formatUpdatesTooltip({
        botUpdates: relevantBotUpdates,
        halcyonUpdate,
      }),
    [relevantBotUpdates, halcyonUpdate]
  );

  const handleOpenUpdates = useCallback(() => {
    markUpdatesSeen();
    setPage("updates");
  }, [markUpdatesSeen, setPage]);

  // Zero-reflow FLIP GPU curtain: <main> changes layout width ONCE (frame 0) and slides 100% on the GPU compositor
  const mainCurtainRef = useRef<HTMLElement | null>(null);
  const prevSidebarOpenRef = useRef(sidebarOpen);
  const sidebarFlipCleanupRef = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    const prevOpen = prevSidebarOpenRef.current;
    prevSidebarOpenRef.current = sidebarOpen;
    if (prevOpen === sidebarOpen) return;

    const main = mainCurtainRef.current;
    if (!main) return;

    // Measure any in-flight transform first so rapid toggles stay smoothly interruptible
    let currentTx = 0;
    const computedTransform = window.getComputedStyle(main).transform;
    if (computedTransform && computedTransform !== "none") {
      try {
        currentTx = new DOMMatrixReadOnly(computedTransform).m41;
      } catch {
        currentTx = 0;
      }
    }

    sidebarFlipCleanupRef.current?.();
    sidebarFlipCleanupRef.current = null;

    if (!effectiveVisualPrefs.enableAnimations) {
      main.style.transition = "";
      main.style.transform = "";
      main.style.overflowX = "";
      main.style.willChange = "";
      delete main.dataset.animating;
      return;
    }

    // Expanding (56 -> 232): marginLeft moved +176px right, so invert by -176px -> 0
    // Collapsing (232 -> 56): marginLeft moved -176px left, so invert by +176px -> 0
    const deltaX = sidebarOpen ? -176 : 176;
    const startX = currentTx + deltaX;

    main.style.transition = "none";
    main.style.transform = `translate3d(${startX}px, 0, 0)`;
    main.style.overflowX = "hidden";
    main.style.willChange = "transform";
    main.dataset.animating = "true";

    // Single style flush so the inverted start frame commits before animating to 0
    void main.offsetWidth;

    main.style.transition = "";
    main.style.transform = "translate3d(0, 0, 0)";

    let finished = false;
    let fallbackTimer = 0;

    const cleanup = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(fallbackTimer);
      main.removeEventListener("transitionend", onTransitionEnd);
      main.style.transition = "";
      main.style.transform = "";
      main.style.overflowX = "";
      main.style.willChange = "";
      delete main.dataset.animating;
      if (sidebarFlipCleanupRef.current === cleanup) {
        sidebarFlipCleanupRef.current = null;
      }
    };

    const onTransitionEnd = (e: TransitionEvent) => {
      if (e.target === main && e.propertyName === "transform") {
        cleanup();
      }
    };

    main.addEventListener("transitionend", onTransitionEnd);
    fallbackTimer = window.setTimeout(cleanup, 280);
    sidebarFlipCleanupRef.current = cleanup;
  }, [sidebarOpen, effectiveVisualPrefs.enableAnimations]);

  useEffect(() => {
    return () => {
      sidebarFlipCleanupRef.current?.();
    };
  }, []);

  const halcyonUpdateAvailable = halcyonUpdate?.update_available
    ? halcyonUpdate.latest_version
    : null;

  const runningGamesKey = useMemo(
    () =>
      Object.entries(gameRuntimeMap)
        .filter(([, entry]) => Boolean(entry?.running))
        .map(([id]) => id)
        .sort()
        .join(","),
    [gameRuntimeMap]
  );

  const runningGamesMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    if (runningGamesKey) {
      for (const id of runningGamesKey.split(",")) {
        map[id] = true;
      }
    }
    return map;
  }, [runningGamesKey]);

  const handleClickBrand = useCallback(() => {
    if (onboarded) setPage("overview");
  }, [onboarded, setPage]);

  const handleClickActivePill = useCallback(() => {
    if (!onboarded) return;
    setLiveRunDrawerOpen(true);
  }, [onboarded]);

  const handleOpenShortcuts = useCallback(() => setShortcutsModalOpen(true), []);
  const handleToggleLowPerf = useCallback(() => {
    handleChangePrefs({ lowPerformanceMode: !prefs.lowPerformanceMode });
  }, [handleChangePrefs, prefs.lowPerformanceMode]);
  const handleRefreshDashboard = useCallback(() => {
    refreshData();
    halcyonToast.info("Refreshed dashboard data", {
      category: "Dashboard",
      description: "Rescanned environment, run history, and synced profiles.",
    });
  }, [refreshData]);

  const activeRoutineDoc = useMemo(
    () =>
      activeRoutineId
        ? routines.find((r) => r.id === activeRoutineId) ?? null
        : null,
    [activeRoutineId, routines]
  );

  return (
    <VisualPrefsContext.Provider value={effectiveVisualPrefs}>
    <MotionConfig reducedMotion={effectiveVisualPrefs.enableAnimations ? "user" : "always"}>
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
              <PixelLoader variant="thinking" color="#d6b46a" size={14} />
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

      {installStatus?.is_uninstall_launch || showUninstallView ? (
        <Suspense fallback={<ViewLoadingFallback />}>
          <UninstallHalcyonView
            status={installStatus}
            onCancel={
              showUninstallView && !installStatus?.is_uninstall_launch
                ? () => setShowUninstallView(false)
                : undefined
            }
          />
        </Suspense>
      ) : installStatus?.is_installer_launch &&
        installStatus.existing_install_detected &&
        !installerForceOnboarding ? (
        <Suspense fallback={<ViewLoadingFallback />}>
          <UpdateInstallerView
            status={installStatus}
            onRunFullOnboarding={() => {
              setInstallerForceOnboarding(true);
              setOnboarded(false);
            }}
          />
        </Suspense>
      ) : !onboarded || installStatus?.is_installer_launch ? (
        <>
          <AppTitlebar
            activeRunGame={activeRunGame}
            minimizeToTrayOnClose={prefs.minimizeToTrayOnClose}
            showNavControls={false}
            minimalOverlay={true}
            animateArrive={false}
            sidebarOpen={sidebarOpen}
            canGoBack={canGoBack}
            canGoForward={canGoForward}
            onToggleNotifications={handleOpenNotifications}
            onToggleSidebar={handleToggleSidebar}
            onGoBack={handleGoBack}
            onGoForward={handleGoForward}
            onPeekScreen={undefined}
            onClickBrand={NOOP}
            onClickActivePill={NOOP}
          />
          <Suspense fallback={<ViewLoadingFallback />}>
            <Onboarding
              prefs={prefs}
              autostart={autostart}
              installStatus={installStatus}
              onApplyPrefs={handleChangePrefs}
              onAutostartUpdated={setAutostartState}
              onScheduleUpdated={setSchedule}
              onComplete={handleCompleteOnboarding}
              onLogNotification={(title, kind, detail) =>
                pushNotification(title, kind, detail, false)
              }
            />
          </Suspense>
        </>
      ) : (
        <>
          <AppTitlebar
            activeRunGame={activeRunGame}
            minimizeToTrayOnClose={prefs.minimizeToTrayOnClose}
            showNavControls={onboarded}
            minimalOverlay={!onboarded}
            animateArrive={onboarded && dashboardArrive}
            sidebarOpen={sidebarOpen}
            canGoBack={canGoBack}
            canGoForward={canGoForward}
            onToggleNotifications={handleOpenNotifications}
            onToggleSidebar={handleToggleSidebar}
            onGoBack={handleGoBack}
            onGoForward={handleGoForward}
            onPeekScreen={onboarded ? handlePeekScreen : undefined}
            onClickBrand={handleClickBrand}
            onClickActivePill={handleClickActivePill}
          />
          <div className="relative flex flex-1 min-h-0 overflow-hidden bg-[var(--bg-canvas)]">
          <AppSidebar
            page={page}
            sidebarOpen={sidebarOpen}
            dashboardArrive={dashboardArrive}
            collapsedGroups={collapsedGroups}
            enabledGames={enabledGames}
            activeRunGame={activeRunGame}
            activeRoutineId={activeRoutineId}
            gameRuntimeMap={gameRuntimeMap}
            runtimeSyncedAtMs={runtimeSyncedAtMs}
            todayStatusByGame={todayStatusByGame}
            latestRunByGame={latestRunByGame}
            hasAvailableUpdate={hasAvailableUpdate}
            showUpdateDot={showUpdateDot}
            checkingUpdates={checkingUpdates}
            updatesTooltip={updatesTooltip}
            updates={updates}
            scan={scan}
            hoyolabNotes={hoyolabNotes}
            endfieldNotes={endfieldNotes}
            nikkeNotes={nikkeNotes}
            morimensProfile={morimensProfile}
            wuwaProfile={wuwaProfile}
            fgoProfile={fgoProfile}
            arknightsNotes={arknightsNotes}
            onSelectPage={setPage}
            onOpenUpdates={handleOpenUpdates}
            onOpenSettingsAppearance={handleOpenSettingsAppearance}
            onOpenCommandPalette={handleOpenCommandPalette}
            onOpenFolder={handleOpenFolder}
            onCleanup={handleCleanup}
            onToggleGroup={toggleGroup}
          />

          {/* Main Content — elevated GPU curtain sheet that slides smoothly over the stationary sidebar */}
          <main
            ref={mainCurtainRef}
            style={{ marginLeft: sidebarOpen ? 232 : 56 }}
            className="sidebar-curtain-page relative z-10 flex flex-1 min-w-0 flex-col border-l border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
          >
            {(() => {
              const pageTransitionKey =
                page in GAMES ? "game" : page;

              return (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={pageTransitionKey}
                initial={
                  effectiveVisualPrefs.enableAnimations
                    ? { opacity: 0, y: 4 }
                    : false
                }
                animate={{
                  opacity: 1,
                  y: 0,
                  transition: effectiveVisualPrefs.enableAnimations
                    ? { duration: 0.12, ease: gentleEase }
                    : { duration: 0 },
                }}
                exit={
                  effectiveVisualPrefs.enableAnimations
                    ? {
                        opacity: 0,
                        transition: {
                          duration: 0.08,
                          ease: captionEase,
                        },
                      }
                    : { opacity: 1, transition: { duration: 0 } }
                }
                className="flex flex-1 min-h-0 flex-col"
              >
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
                accountConnected={accountConnectedMap}
                hoyolabNotes={hoyolabNotes}
                hoyolabCheckin={hoyolabCheckin}
                claimingCheckinGame={claimingCheckinGame}
                onClaimHoyolabCheckin={handleClaimHoyolabCheckin}
                onClaimEndfieldAttendance={handleClaimEndfieldAttendance}
                onClaimAllCheckins={handleClaimAllCheckins}
                hoyolabSyncing={hoyolabSyncing}
                onRefreshHoyolab={handleRefreshHoyolabManual}
                endgameSummary={endgameSummary}
                endgameSyncing={endgameSyncing}
                onRefreshEndgame={refreshEndgameSummary}
                pitySummary={pitySummary}
                syncingPityGame={syncingPityGame}
                onSyncPity={handleSyncPity}
                endfieldNotes={endfieldNotes}
                endfieldSyncing={endfieldSyncing}
                onRefreshEndfield={handleRefreshEndfieldManual}
                nikkeNotes={nikkeNotes}
                morimensProfile={morimensProfile}
                wuwaProfile={wuwaProfile}
                wuwaSyncing={wuwaSyncing}
                onSyncWuwa={handleSyncWuwaManual}
                fgoProfile={fgoProfile}
                fgoSyncing={fgoSyncing}
                onRefreshFgo={handleRefreshFgoManual}
                arknightsNotes={arknightsNotes}
                arknightsSyncing={arknightsSyncing}
                onRefreshArknights={handleRefreshArknightsManual}
                routines={routines}
                activeRunGame={activeRunGame}
                onRun={handleRun}
                onLaunchGame={handleLaunchGame}
                onStopGame={handleStopGame}
                gameRuntime={gameRuntimeMap}
                runtimeSyncedAtMs={runtimeSyncedAtMs}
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
                halcyonUpdateAvailable={halcyonUpdateAvailable}
                onOpenRoutines={handleOpenRoutines}
                onOpenHistory={handleOpenHistory}
                onOpenSettings={handleOpenSettingsAccounts}
                onOpenUpdates={handleOpenUpdates}
                onLaunchUpdater={handleLaunchBotUpdater}
                onApplyLayoutPreset={handleApplyLayoutPreset}
                onStop={handleStop}
                onCleanup={handleCleanup}
                onSelectGame={setPage}
                onOpenScreenshot={handleOpenScreenshot}
                onViewRunLog={handleViewRunLog}
              />
            )}

            {page === "routines" && (
              <Suspense fallback={<ViewLoadingFallback variant="routines" />}>
                <RoutinesView
                  routines={routines}
                  onRoutinesChanged={setRoutines}
                  activeRoutineId={activeRoutineId}
                  isAnyRunActive={activeRunGame !== null}
                  sidebarOpen={sidebarOpen}
                  onToggleSidebar={handleToggleSidebar}
                  onRunRoutine={handleRunRoutine}
                  onStopRun={handleStop}
                  schedule={schedule}
                  onScheduleUpdated={setSchedule}
                  serverRegion={serverRegionStorageAlias(serverRegion)}
                  onServerRegionChange={handleScheduleServerRegionChange}
                />
              </Suspense>
            )}

            {(page === "GenshinImpact" ||
              page === "StarRail" ||
              page === "ZenlessZoneZero" ||
              page === "Endfield" ||
              page === "Arknights" ||
              page === "Nikke" ||
              page === "Morimens" ||
              page === "WutheringWaves" ||
              page === "FateGrandOrder" ||
              page === "SilverPalace") && (
              <Suspense fallback={<ViewLoadingFallback variant="game" />}>
                <GameDetailView
                  gameId={page}
                  accountConnected={
                    page === "SilverPalace"
                      ? null
                      : page === "Endfield"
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
                      : page === "WutheringWaves"
                      ? wuwaStatus
                        ? wuwaStatus.connected
                        : null
                      : page === "FateGrandOrder"
                      ? fgoStatus
                        ? fgoStatus.connected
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
                  onRefreshHoyolab={handleRefreshHoyolabManual}
                  endgameSummary={endgameSummary}
                  endgameSyncing={endgameSyncing}
                  onRefreshEndgame={refreshEndgameSummary}
                  pitySummary={pitySummary}
                  syncingPityGame={syncingPityGame}
                  onSyncPity={handleSyncPity}
                  endfieldNotes={endfieldNotes}
                  endfieldSyncing={endfieldSyncing}
                  onRefreshEndfield={handleRefreshEndfieldManual}
                  onClaimEndfieldAttendance={handleClaimEndfieldAttendance}
                  nikkeNotes={nikkeNotes}
                  nikkeSyncing={nikkeSyncing}
                  onRefreshNikke={handleRefreshNikkeManual}
                  morimensProfile={morimensProfile}
                  morimensSyncing={morimensSyncing}
                  onConnectMorimens={handleConnectMorimens}
                  onDisconnectMorimens={handleDisconnectMorimens}
                  onRefreshMorimens={handleRefreshMorimensManual}
                  wuwaStatus={wuwaStatus}
                  wuwaProfile={wuwaProfile}
                  wuwaSyncing={wuwaSyncing}
                  onSyncWuwa={handleSyncWuwaManual}
                  onWuwaStatusChange={handleWuwaStatusChange}
                  onDisconnectWuwa={handleDisconnectWuwa}
                  fgoStatus={fgoStatus}
                  fgoProfile={fgoProfile}
                  fgoSyncing={fgoSyncing}
                  onConnectFgo={handleConnectFgo}
                  onDisconnectFgo={handleDisconnectFgo}
                  onRefreshFgo={handleRefreshFgoManual}
                  arknightsNotes={arknightsNotes}
                  arknightsSyncing={arknightsSyncing}
                  onRefreshArknights={handleRefreshArknightsManual}
                  activeRunGame={activeRunGame}
                  onRun={handleRun}
                  onLaunchGame={handleLaunchGame}
                  onStopGame={handleStopGame}
                  gameRuntime={gameRuntimeMap[page] ?? null}
                  runtimeSyncedAtMs={runtimeSyncedAtMs}
                  isLaunchingGame={launchingGame === page}
                  isStoppingGame={stoppingGame === page}
                  onStop={handleStop}
                  onOpenScreenshot={handleOpenScreenshot}
                  onViewRunLog={handleViewRunLog}
                  onViewBotLog={handleViewBotLog}
                  onConnectHoyolab={handleConnectHoyolab}
                  onConnectEndfield={handleConnectEndfield}
                  onConnectNikke={handleConnectNikke}
                  onOpenSettings={handleOpenSettingsAccounts}
                  onOpenGamePathsSettings={handleOpenSettingsGamesPaths}
                />
              </Suspense>
            )}

            {page === "history" && (
              <Suspense fallback={<ViewLoadingFallback variant="history" />}>
                <HistoryView
                  history={history}
                  screenshots={screenshots}
                  onRefresh={() => {
                    refreshData();
                    halcyonToast.success("Refreshed run history", {
                      category: "History",
                      description: "Reloaded recent runs and captured screenshots.",
                    });
                  }}
                  onOpenScreenshot={handleOpenScreenshot}
                  onViewRunLog={handleViewRunLog}
                />
              </Suspense>
            )}

            {page === "updates" && (
              <Suspense fallback={<ViewLoadingFallback variant="updates" />}>
                <UpdatesView
                  updates={updates}
                  enabledGames={enabledGames}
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
              </Suspense>
            )}

            {page === "settings" && (
              <Suspense fallback={<ViewLoadingFallback variant="settings" />}>
                <SettingsView
                prefs={prefs}
                onChangePrefs={handleChangePrefs}
                onChangeWindowSize={handleChangeWindowSize}
                shortcuts={shortcuts}
                onChangeShortcut={handleChangeShortcut}
                onResetShortcuts={handleResetShortcuts}
                onOpenUpdates={handleOpenUpdates}
                halcyonUpdateAvailable={halcyonUpdateAvailable}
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
                onRefreshHoyolab={handleRefreshHoyolabManual}
                endfieldStatus={endfieldStatus}
                endfieldSyncing={endfieldSyncing}
                onConnectEndfield={handleConnectEndfield}
                onSelectEndfieldAccount={handleSelectEndfieldAccount}
                onDisconnectEndfield={handleDisconnectEndfield}
                onRefreshEndfield={handleRefreshEndfieldManual}
                onClaimEndfieldAttendance={handleClaimEndfieldAttendance}
                nikkeStatus={nikkeStatus}
                nikkeSyncing={nikkeSyncing}
                onConnectNikke={handleConnectNikke}
                onDisconnectNikke={handleDisconnectNikke}
                onRefreshNikke={handleRefreshNikkeManual}
                morimensStatus={morimensStatus}
                morimensSyncing={morimensSyncing}
                onConnectMorimens={handleConnectMorimens}
                onDisconnectMorimens={handleDisconnectMorimens}
                onRefreshMorimens={handleRefreshMorimensManual}
                wuwaStatus={wuwaStatus}
                wuwaSyncing={wuwaSyncing}
                onWuwaStatusChange={handleWuwaStatusChange}
                onDisconnectWuwa={handleDisconnectWuwa}
                onSyncWuwa={handleSyncWuwaManual}
                fgoStatus={fgoStatus}
                fgoSyncing={fgoSyncing}
                onConnectFgo={handleConnectFgo}
                onDisconnectFgo={handleDisconnectFgo}
                onRefreshFgo={handleRefreshFgoManual}
                arknightsStatus={arknightsStatus}
                arknightsSyncing={arknightsSyncing}
                onSendArknightsCode={handleSendArknightsCode}
                onVerifyArknightsCode={handleVerifyArknightsCode}
                onSaveArknightsToken={handleSaveArknightsToken}
                onDisconnectArknights={handleDisconnectArknights}
                onRefreshArknights={handleRefreshArknightsManual}
                onScheduleUpdated={setSchedule}
                onRefreshScan={() => {
                  refreshData();
                  halcyonToast.success("Workspace rescanned", {
                    category: "Workspace",
                    description: `Scanned ${scan?.automation_root ?? "C:\\Halcyon"} for installed bots and configs.`,
                  });
                }}
                installStatus={installStatus}
                onRefreshInstallStatus={refreshInstallStatus}
                onOpenFolder={handleOpenFolder}
                onCleanup={handleCleanup}
                onReplayOnboarding={handleReplayOnboarding}
                onUninstallHalcyon={() => setShowUninstallView(true)}
                initialCategory={settingsInitialCategory}
              />
              </Suspense>
            )}
              </motion.div>
            </AnimatePresence>
              );
            })()}
          </main>
        </div>
        </>
      )}

      {/* Ctrl+K Command Palette */}
      <AppCommandPaletteHost
        onboarded={onboarded}
        enabledGames={enabledGames}
        routines={routines}
        activeRunGame={activeRunGame}
        updatesCount={updatesCount}
        onNavigate={setPage}
        onRun={handleRun}
        onRunRoutine={handleRunRoutine}
        onStop={handleStop}
        onCleanup={handleCleanup}
        onOpenFolder={handleOpenFolder}
        onReplayOnboarding={handleReplayOnboarding}
      />

      {/* Log Viewer Modal */}
      <AppLogViewerHost />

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
          currentGameId={page in GAMES ? (page as GameId) : null}
          runningGames={runningGamesMap}
          silverPalaceLauncherReady={scan?.games.find((g) => g.id === "SilverPalace")?.bot_detected}
          onGoBack={handleGoBack}
          onGoForward={handleGoForward}
          onRefresh={handleRefreshDashboard}
          onOpenCommandPalette={handleOpenCommandPalette}
          onOpenRoutines={handleOpenRoutines}
          onRunDefault={handleRunDefaultRoutine}
          onStop={handleStop}
          onToggleSidebar={handleToggleSidebar}
          onToggleLowPerf={handleToggleLowPerf}
          onOpenNotifications={handleOpenNotifications}
          onOpenShortcuts={handleOpenShortcuts}
          onCleanup={handleCleanup}
          onOpenFolder={handleOpenFolder}
          onSelectGame={setPage}
          onLaunchGame={handleLaunchGame}
          onStopGame={handleStopGame}
          onRunGame={handleRun}
          onCheckGameUpdates={handleOpenUpdates}
          onPreviewImage={handlePreviewContextImage}
        />
      )}

      {/* Live Run Console Slide-over Drawer (Titlebar running pill) */}
      <AppLiveRunDrawerHost
        activeRunGame={activeRunGame}
        activeRoutine={activeRoutineDoc}
        onPeekScreen={handlePeekScreen}
        onStop={handleStop}
      />

      {/* Slide-over Notification Tray (lazy-mounted on first open) */}
      <AppNotificationTrayHost
        onNavigateToGame={setPage}
        onNavigateToUpdates={handleOpenUpdates}
      />

      {/* Editable Keyboard Shortcuts Modal */}
      <AppShortcutsModalHost
        shortcuts={shortcuts}
        onChangeShortcut={handleChangeShortcut}
        onResetDefaults={handleResetShortcuts}
      />

      {/* 30-second Cancelable Power Countdown Modal (Sleep / Shutdown) */}
      <AppPowerCountdownHost />

      {/* Screenshot Lightbox Modal */}
      <AppLightboxHost />

      {/* Remote Browser Pairing Gate (shown when HTTP bridge returns 401) */}
      <AppBridgePairingHost />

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
    </MotionConfig>
    </VisualPrefsContext.Provider>
  );
}
