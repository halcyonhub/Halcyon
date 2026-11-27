import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Minus,
  X,
  Sun,
  Moon,
  Bell,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  ArrowLeft,
  ArrowRight,
} from "lucide-react";
import { isTauriEnv } from "../lib/tauri";
import { ThinkingOrb } from "./ThinkingOrb";
import { HalcyonLogo } from "./HalcyonLogo";
import { DitherTexture } from "./DitherTexture";
import { GAMES, cn, type GameId } from "../lib/utils";

interface TitlebarProps {
  activeRunGame: string | null;
  resolvedTheme: "dark" | "light";
  showThemeToggle: boolean;
  minimizeToTrayOnClose: boolean;
  showNavControls?: boolean;
  minimalOverlay?: boolean;
  animateArrive?: boolean;
  sidebarOpen?: boolean;
  canGoBack?: boolean;
  canGoForward?: boolean;
  unreadNotifications?: number;
  notificationsOpen?: boolean;
  onToggleNotifications?: () => void;
  onPeekScreen?: () => void;
  peekingScreen?: boolean;
  onToggleSidebar?: () => void;
  onGoBack?: () => void;
  onGoForward?: () => void;
  onToggleTheme: () => void;
  onClickBrand?: () => void;
  onClickActivePill?: () => void;
}

export function Titlebar({
  activeRunGame,
  resolvedTheme,
  showThemeToggle,
  minimizeToTrayOnClose,
  showNavControls = false,
  minimalOverlay = false,
  animateArrive = false,
  sidebarOpen = true,
  canGoBack = false,
  canGoForward = false,
  unreadNotifications = 0,
  notificationsOpen = false,
  onToggleNotifications,
  onPeekScreen,
  peekingScreen = false,
  onToggleSidebar,
  onGoBack,
  onGoForward,
  onToggleTheme,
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
            className="btn-press group inline-flex h-7 w-7 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            {sidebarOpen ? (
              <PanelLeftClose className="h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-out)] group-hover:-translate-x-[1px]" />
            ) : (
              <PanelLeftOpen className="h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-out)] group-hover:translate-x-[1px]" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onClickBrand}
          aria-label="Go to Overview"
          className="btn-press group inline-flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-[var(--bg-hover)]/80"
        >
          <span className="inline-flex items-center justify-center transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:-rotate-12 group-hover:scale-105 text-[var(--text-primary)]">
            <HalcyonLogo size={22} framed={false} className="shrink-0" />
          </span>
          <span className="font-brand text-[13.5px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)] -translate-y-[0.5px] transition-opacity duration-150 group-hover:opacity-100">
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
              className="btn-press group inline-flex h-7 w-7 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30 disabled:pointer-events-none"
            >
              <ArrowLeft className="h-3.5 w-3.5 transition-transform duration-180 ease-[var(--ease-out)] group-hover:-translate-x-[1.5px]" />
            </button>
            <button
              type="button"
              disabled={!canGoForward}
              onClick={onGoForward}
              aria-label="Forward"
              title="Forward (Alt+Right)"
              className="btn-press group inline-flex h-7 w-7 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30 disabled:pointer-events-none"
            >
              <ArrowRight className="h-3.5 w-3.5 transition-transform duration-180 ease-[var(--ease-out)] group-hover:translate-x-[1.5px]" />
            </button>
          </div>
        )}
      </div>

      {/* Center: Active run pill */}
      <div data-tauri-drag-region className="relative z-10 flex-1 flex justify-center">
        {runLabel && (
          <button
            type="button"
            onClick={onClickActivePill}
            className="btn-press surface-card inline-flex h-7 items-center gap-2 rounded-full pl-2.5 pr-3 text-[11.5px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
          >
            <ThinkingOrb variant="matrix" color={runColor} size="sm" />
            <span>{runLabel}</span>
          </button>
        )}
      </div>

      {/* Right: Optional theme toggle + Notification Bell + Locked Window Controls (Minimize & Close only) */}
      <div className="relative z-10 flex items-center gap-0.5">
        {showThemeToggle && (
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle theme"
            title={
              resolvedTheme === "dark"
                ? "Switch to light theme (Alpha)"
                : "Switch to dark theme"
            }
            className="btn-press inline-flex h-7 w-7 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            {resolvedTheme === "dark" ? (
              <Sun className="h-3.5 w-3.5" />
            ) : (
              <Moon className="h-3.5 w-3.5" />
            )}
          </button>
        )}

        {showNavControls && onPeekScreen && (
          <button
            type="button"
            disabled={peekingScreen}
            onClick={onPeekScreen}
            aria-label="Peek PC screen"
            title="Peek PC screen (capture live desktop snapshot)"
            className="btn-press inline-flex h-7 w-7 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            <Monitor className={cn("h-3.5 w-3.5", peekingScreen ? "animate-pulse" : "")} />
          </button>
        )}

        {showNavControls && onToggleNotifications && (
          <button
            type="button"
            onClick={onToggleNotifications}
            aria-label="Notifications"
            title={
              unreadNotifications > 0
                ? `Notifications (${unreadNotifications} unread · Ctrl+Q)`
                : "Notifications (Ctrl+Q)"
            }
            className={cn(
              "btn-press relative mr-1 inline-flex h-7 w-7 items-center justify-center rounded",
              notificationsOpen
                ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            )}
          >
            <Bell className="h-3.5 w-3.5" />
            {unreadNotifications > 0 && (
              <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#d6b46a] ring-2 ring-[var(--bg-sidebar)]" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={handleMinimize}
          aria-label="Minimize"
          title="Minimize"
          data-native-tooltip="true"
          className="btn-press inline-flex h-7 w-8 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleCloseToTray}
          aria-label={minimizeToTrayOnClose ? "Hide to tray" : "Close Halcyon"}
          title={minimizeToTrayOnClose ? "Hide to system tray" : "Quit Halcyon"}
          data-native-tooltip="true"
          className="btn-press inline-flex h-7 w-8 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
