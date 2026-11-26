import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, Square, Copy, X, Sun, Moon } from "lucide-react";
import { isTauriEnv } from "../lib/tauri";
import { ThinkingOrb } from "./ThinkingOrb";
import { HalcyonLogo } from "./HalcyonLogo";
import { DitherTexture } from "./DitherTexture";
import { GAMES, type GameId } from "../lib/utils";

interface TitlebarProps {
  activeRunGame: string | null;
  resolvedTheme: "dark" | "light";
  showThemeToggle: boolean;
  minimizeToTrayOnClose: boolean;
  onToggleTheme: () => void;
  onClickBrand?: () => void;
  onClickActivePill?: () => void;
}

export function Titlebar({
  activeRunGame,
  resolvedTheme,
  showThemeToggle,
  minimizeToTrayOnClose,
  onToggleTheme,
  onClickBrand,
  onClickActivePill,
}: TitlebarProps) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isTauriEnv()) return;
    const win = getCurrentWindow();
    win.isMaximized().then(setMaximized).catch(() => {});
  }, []);

  const handleMinimize = async () => {
    if (!isTauriEnv()) return;
    await getCurrentWindow().minimize();
  };

  const handleToggleMax = async () => {
    if (!isTauriEnv()) return;
    const win = getCurrentWindow();
    await win.toggleMaximize();
    setMaximized(await win.isMaximized());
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
      : "#60a5fa";

  return (
    <header
      data-tauri-drag-region
      className="relative h-[40px] shrink-0 flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)] pl-3.5 pr-1 select-none overflow-hidden"
    >
      {/* Organic Ask-style dithered pixel cloud in the top chrome */}
      <DitherTexture
        variant="titlebar"
        className="pointer-events-none absolute inset-0 h-full w-full"
      />

      {/* Left: Clickable Brand mark -> Overview, optically centered with hover spin */}
      <div className="relative z-10 flex items-center">
        <button
          type="button"
          onClick={onClickBrand}
          title="Go to Overview"
          className="btn-press group inline-flex items-center gap-2 rounded-md px-1.5 py-1 -ml-1.5 hover:bg-[var(--bg-hover)]/80"
        >
          <span className="inline-flex items-center justify-center transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:rotate-45 group-hover:scale-105">
            <HalcyonLogo size={18} className="shrink-0" />
          </span>
          <span className="font-brand text-[13.5px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)] -translate-y-[0.5px] transition-opacity duration-150 group-hover:opacity-100">
            Halcyon
          </span>
        </button>
      </div>

      {/* Center: Active run pill */}
      <div data-tauri-drag-region className="relative z-10 flex-1 flex justify-center">
        {runLabel && (
          <button
            type="button"
            onClick={onClickActivePill}
            className="btn-press inline-flex items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1 text-[11.5px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <ThinkingOrb variant="matrix" color={runColor} size="sm" />
            <span>{runLabel}</span>
          </button>
        )}
      </div>

      {/* Right: Optional theme toggle + Window controls */}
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
            className="btn-press mr-1 inline-flex h-7 w-7 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            {resolvedTheme === "dark" ? (
              <Sun className="h-3.5 w-3.5" />
            ) : (
              <Moon className="h-3.5 w-3.5" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={handleMinimize}
          aria-label="Minimize"
          className="btn-press inline-flex h-7 w-8 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleToggleMax}
          aria-label={maximized ? "Restore" : "Maximize"}
          className="btn-press inline-flex h-7 w-8 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          {maximized ? (
            <Copy className="h-3 w-3" />
          ) : (
            <Square className="h-3 w-3" />
          )}
        </button>
        <button
          type="button"
          onClick={handleCloseToTray}
          aria-label={minimizeToTrayOnClose ? "Hide to tray" : "Close Halcyon"}
          title={minimizeToTrayOnClose ? "Hide to system tray" : "Quit Halcyon"}
          className="btn-press inline-flex h-7 w-8 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
