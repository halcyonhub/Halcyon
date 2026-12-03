import { getCurrentWindow } from "@tauri-apps/api/window";
import { AnimatePresence, motion } from "motion/react";
import {
  Minus,
  X,
  Bell,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  ArrowLeft,
  ArrowRight,
} from "./icons";
import { isTauriEnv } from "../lib/tauri";
import { snappySpring } from "../lib/motion";
import { PixelLoader } from "./PixelLoader";
import { HalcyonLogo } from "./HalcyonLogo";
import { DitherTexture } from "./DitherTexture";
import { GAMES, cn, type GameId } from "../lib/utils";

interface TitlebarProps {
  activeRunGame: string | null;
  minimizeToTrayOnClose: boolean;
  showNavControls?: boolean;
  minimalOverlay?: boolean;
  animateArrive?: boolean;
  sidebarOpen?: boolean;
  canGoBack?: boolean;
  canGoForward?: boolean;
  unreadNotifications?: number;
  activeDownloadCount?: number;
  notificationsOpen?: boolean;
  onToggleNotifications?: () => void;
  onPeekScreen?: () => void;
  peekingScreen?: boolean;
  onToggleSidebar?: () => void;
  onGoBack?: () => void;
  onGoForward?: () => void;
  onClickBrand?: () => void;
  onClickActivePill?: () => void;
}

export function Titlebar({
  activeRunGame,
  minimizeToTrayOnClose,
  showNavControls = false,
  minimalOverlay = false,
  animateArrive = false,
  sidebarOpen = true,
  canGoBack = false,
  canGoForward = false,
  unreadNotifications = 0,
  activeDownloadCount = 0,
  notificationsOpen = false,
  onToggleNotifications,
  onPeekScreen,
  peekingScreen = false,
  onToggleSidebar,
  onGoBack,
  onGoForward,
  onClickBrand,
  onClickActivePill,
}: TitlebarProps) {
  const handleMinimize = async () => {
    if (!isTauriEnv()) return;
    await getCurrentWindow().minimize();
  };

  const handleCloseToTray = async () => {
    if (!isTauriEnv()) return;
    await getCurrentWindow().close();
  };

  const runLabel =
    activeRunGame === "All"
      ? "Running all dailies"
      : activeRunGame && activeRunGame in GAMES
      ? `Running ${GAMES[activeRunGame as GameId].shortName}`
      : activeRunGame
      ? `Running ${activeRunGame}`
      : null;

  const runColor =
    activeRunGame && activeRunGame in GAMES
      ? GAMES[activeRunGame as GameId].accent
      : "#7E97B8";

  if (minimalOverlay) {
    return (
      <header
        data-tauri-drag-region
        className="pointer-events-auto absolute inset-x-0 top-0 z-30 flex h-[38px] items-center justify-end pr-1.5 select-none"
      >
        <div className="flex items-center gap-0.5 opacity-45 transition-opacity duration-200 hover:opacity-100">
          <button
            type="button"
            onClick={handleMinimize}
            aria-label="Minimize"
            title="Minimize"
            data-native-tooltip="true"
            className="btn-press inline-flex h-7 w-8 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]/70 hover:text-[var(--text-primary)]"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleCloseToTray}
            aria-label={minimizeToTrayOnClose ? "Hide to tray" : "Close Halcyon"}
            title={minimizeToTrayOnClose ? "Hide to system tray" : "Quit Halcyon"}
            data-native-tooltip="true"
            className="btn-press inline-flex h-7 w-8 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>
    );
  }

  return (
    <header
      data-tauri-drag-region
      className={cn(
        "relative h-[40px] shrink-0 flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)] pl-3.5 pr-1.5 select-none overflow-hidden",
        animateArrive ? "animate-titlebar-arrive" : ""
      )}
    >
      {/* Organic Ask-style dithered pixel cloud in the top chrome */}
      <DitherTexture
        variant="titlebar"
        className="pointer-events-none absolute inset-0 h-full w-full"
      />

      {/* Left: Sidebar toggle + Clickable Brand mark + Back/Forward navigation */}
      <div className="relative z-10 flex items-center gap-1">
        {showNavControls && (
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
            title={sidebarOpen ? "Collapse sidebar (Ctrl+B)" : "Expand sidebar (Ctrl+B)"}
            className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            {sidebarOpen ? (
              <PanelLeftClose className="h-3.5 w-3.5" />
            ) : (
              <PanelLeftOpen className="h-3.5 w-3.5" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onClickBrand}
          aria-label="Go to Overview"
          className="btn-press group inline-flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-[var(--bg-hover)]/80"
        >
          <span className="inline-flex items-center justify-center text-[var(--text-primary)]">
            <HalcyonLogo size={22} framed={false} className="shrink-0" />
          </span>
          <span className="font-brand text-[14px] font-semibold leading-none tracking-[-0.025em] text-[var(--text-primary)] -translate-y-[0.5px]">
            Halcyon
          </span>
        </button>

        {showNavControls && (
          <div className="ml-1 flex items-center gap-0.5">
            <button
              type="button"
              disabled={!canGoBack}
              onClick={onGoBack}
              aria-label="Back"
              title="Back (Alt+Left)"
              className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30 disabled:pointer-events-none"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={!canGoForward}
              onClick={onGoForward}
              aria-label="Forward"
              title="Forward (Alt+Right)"
              className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30 disabled:pointer-events-none"
            >
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Center: Active run pill */}
      <div data-tauri-drag-region className="relative z-10 flex-1 flex justify-center">
        <AnimatePresence mode="wait">
          {runLabel && (
            <motion.button
              key={runLabel}
              type="button"
              initial={{ opacity: 0, scale: 0.94, y: -3 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: -3 }}
              whileTap={{ scale: 0.96 }}
              transition={snappySpring}
              onClick={onClickActivePill}
              className="surface-card tabular-nums-ui inline-flex h-[26px] items-center gap-2 rounded-full border-white/[0.08] pl-2.5 pr-3 text-[11.5px] font-medium text-[var(--text-primary)] transition-[background-color,border-color] duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
            >
              <PixelLoader variant="configuring" color={runColor} size={13} />
              <span className="leading-none">{runLabel}</span>
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* Right: Peek Screen + Notification Bell + Locked Window Controls (Minimize & Close only) */}
      <div className="relative z-10 flex items-center gap-0.5">
        {showNavControls && onPeekScreen && (
          <button
            type="button"
            disabled={peekingScreen}
            onClick={onPeekScreen}
            aria-label="Peek PC screen"
            title="Peek PC screen (capture live desktop snapshot)"
            className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-55"
          >
            {peekingScreen ? (
              <PixelLoader variant="verifying" size={13} />
            ) : (
              <Monitor className="h-3.5 w-3.5" />
            )}
          </button>
        )}

        {showNavControls && onToggleNotifications && (
          <button
            type="button"
            onClick={onToggleNotifications}
            aria-label={
              activeDownloadCount > 0
                ? `${activeDownloadCount} active download${activeDownloadCount === 1 ? "" : "s"}`
                : "Notifications"
            }
            title={
              activeDownloadCount > 0
                ? `${activeDownloadCount} active download${activeDownloadCount === 1 ? "" : "s"} — click to view`
                : unreadNotifications > 0
                ? `Notifications (${unreadNotifications} unread, Ctrl+Q)`
                : "Notifications (Ctrl+Q)"
            }
            className={cn(
              "btn-press relative mr-1 inline-flex h-7 items-center justify-center rounded-md transition-colors",
              activeDownloadCount > 0 ? "gap-1.5 px-2" : "w-7",
              notificationsOpen
                ? "bg-[var(--bg-hover)] text-[var(--text-primary)] ring-1 ring-inset ring-white/[0.06]"
                : activeDownloadCount > 0
                ? "bg-[#d6b46a]/12 text-[#d6b46a] ring-1 ring-inset ring-[#d6b46a]/30 hover:bg-[#d6b46a]/18"
                : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            )}
          >
            {activeDownloadCount > 0 ? (
              <>
                <PixelLoader variant="downloading" color="#d6b46a" size={11} />
                <span className="tabular-nums-ui font-mono-tech text-[10.5px] font-semibold leading-none">
                  {activeDownloadCount}
                </span>
              </>
            ) : (
              <Bell className="h-3.5 w-3.5" />
            )}
            <AnimatePresence>
              {unreadNotifications > 0 && activeDownloadCount === 0 && (
                <motion.span
                  initial={{ opacity: 0, scale: 0.7 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.7 }}
                  transition={snappySpring}
                  className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--tone-warning)] ring-2 ring-[var(--bg-sidebar)]"
                />
              )}
            </AnimatePresence>
          </button>
        )}

        <div className="mx-0.5 h-3.5 w-px bg-white/[0.06]" aria-hidden="true" />

        <button
          type="button"
          onClick={handleMinimize}
          aria-label="Minimize"
          title="Minimize"
          data-native-tooltip="true"
          className="btn-press inline-flex h-7 w-8 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleCloseToTray}
          aria-label={minimizeToTrayOnClose ? "Hide to tray" : "Close Halcyon"}
          title={minimizeToTrayOnClose ? "Hide to system tray" : "Quit Halcyon"}
          data-native-tooltip="true"
          className="btn-press inline-flex h-7 w-8 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
