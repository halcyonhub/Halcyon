import { useEffect } from "react";
import { Command } from "cmdk";
import {
  Play,
  Square,
  Trash2,
  FolderOpen,
  LayoutGrid,
  Workflow,
  History,
  ArrowDownCircle,
  Settings,
  Sun,
  Moon,
  RotateCcw,
  Search,
} from "lucide-react";
import {
  COMING_SOON_LIST,
  GAMES,
  GAME_LIST,
  type ComingSoonGameId,
  type GameId,
} from "../lib/utils";

export type CommandPage =
  | "overview"
  | "routines"
  | GameId
  | ComingSoonGameId
  | "history"
  | "updates"
  | "settings";

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  enabledGames: GameId[];
  activeRunGame: string | null;
  resolvedTheme: "dark" | "light";
  onNavigate: (page: CommandPage) => void;
  onRun: (target: "All" | GameId) => void;
  onStop: () => void;
  onCleanup: () => void;
  onOpenFolder: () => void;
  onToggleTheme: () => void;
  onReplayOnboarding: () => void;
}

export function CommandPalette({
  open,
  onOpenChange,
  enabledGames,
  activeRunGame,
  resolvedTheme,
  onNavigate,
  onRun,
  onStop,
  onCleanup,
  onOpenFolder,
  onToggleTheme,
  onReplayOnboarding,
}: CommandPaletteProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      } else if (e.key === "Escape" && open) {
        e.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  if (!open) return null;

  const isRunning = activeRunGame !== null;
  const visibleGames = GAME_LIST.filter((g) => enabledGames.includes(g.id));

  const runAndClose = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };

  const itemClass =
    "flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] text-[var(--text-secondary)] cursor-pointer aria-selected:bg-[var(--bg-hover)] aria-selected:text-[var(--text-primary)]";

  return (
    <div
      onClick={() => onOpenChange(false)}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 pt-[14vh] px-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[520px] overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl"
      >
        <Command label="Halcyon command palette">
          <div className="flex items-center gap-2.5 border-b border-[var(--border-hairline)] px-3.5 py-3">
            <Search className="h-4 w-4 text-[var(--text-subtle)] shrink-0" />
            <Command.Input
              autoFocus
              placeholder="Search games, actions, or pages..."
              className="w-full bg-transparent text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none"
            />
            <kbd className="font-mono-tech rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-subtle)]">
              Esc
            </kbd>
          </div>

          <Command.List className="max-h-[340px] overflow-y-auto p-2 space-y-2">
            <Command.Empty className="py-8 text-center text-[13px] text-[var(--text-subtle)]">
              No matching commands.
            </Command.Empty>

            <Command.Group
              heading="Actions"
              className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-[var(--text-subtle)]"
            >
              {isRunning ? (
                <Command.Item
                  value="stop active run dailies"
                  onSelect={() => runAndClose(onStop)}
                  className={itemClass}
                >
                  <span className="flex items-center gap-2.5">
                    <Square className="h-3.5 w-3.5 text-rose-500 fill-current" />
                    <span>Stop active run</span>
                  </span>
                </Command.Item>
              ) : (
                <Command.Item
                  value="run all dailies start"
                  onSelect={() => runAndClose(() => onRun("All"))}
                  className={itemClass}
                >
                  <span className="flex items-center gap-2.5">
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>Run all dailies</span>
                  </span>
                </Command.Item>
              )}

              {!isRunning &&
                visibleGames.map((game) => (
                  <Command.Item
                    key={`run-${game.id}`}
                    value={`run ${game.name} ${game.shortName} ${game.botName}`}
                    onSelect={() => runAndClose(() => onRun(game.id))}
                    className={itemClass}
                  >
                    <span className="flex items-center gap-2.5">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: game.accent }}
                      />
                      <span>Run {game.name}</span>
                    </span>
                    <span className="text-[11.5px] text-[var(--text-subtle)]">
                      {game.botName}
                    </span>
                  </Command.Item>
                ))}

              <Command.Item
                value="clean up leftover processes kill"
                onSelect={() => runAndClose(onCleanup)}
                className={itemClass}
              >
                <span className="flex items-center gap-2.5">
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clean up leftover processes</span>
                </span>
              </Command.Item>

              <Command.Item
                value="open automation folder explorer"
                onSelect={() => runAndClose(onOpenFolder)}
                className={itemClass}
              >
                <span className="flex items-center gap-2.5">
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>Open C:\Automation folder</span>
                </span>
              </Command.Item>
            </Command.Group>

            <Command.Group
              heading="Navigate"
              className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-[var(--text-subtle)]"
            >
              <Command.Item
                value="go to overview home hub"
                onSelect={() => runAndClose(() => onNavigate("overview"))}
                className={itemClass}
              >
                <span className="flex items-center gap-2.5">
                  <LayoutGrid className="h-3.5 w-3.5" />
                  <span>Overview</span>
                </span>
              </Command.Item>

              <Command.Item
                value="go to routines schedule reset countdown task visual graph builder nodes workflow"
                onSelect={() => runAndClose(() => onNavigate("routines"))}
                className={itemClass}
              >
                <span className="flex items-center gap-2.5">
                  <Workflow className="h-3.5 w-3.5" />
                  <span>Routines &amp; Schedule</span>
                </span>
              </Command.Item>

              {visibleGames.map((game) => (
                <Command.Item
                  key={`nav-${game.id}`}
                  value={`go to ${game.name} ${game.shortName}`}
                  onSelect={() => runAndClose(() => onNavigate(game.id))}
                  className={itemClass}
                >
                  <span className="flex items-center gap-2.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: GAMES[game.id].accent }}
                    />
                    <span>{game.name}</span>
                  </span>
                </Command.Item>
              ))}

              {COMING_SOON_LIST.map((game) => (
                <Command.Item
                  key={`soon-${game.id}`}
                  value={`coming soon ${game.name} ${game.shortName} ${game.botName}`}
                  onSelect={() => runAndClose(() => onNavigate(game.id))}
                  className={itemClass}
                >
                  <span className="flex items-center gap-2.5">
                    <span
                      className="h-2 w-2 rounded-full opacity-75"
                      style={{ backgroundColor: game.accent }}
                    />
                    <span>{game.name}</span>
                  </span>
                  <span className="text-[11px] text-[var(--text-subtle)]">
                    Coming soon
                  </span>
                </Command.Item>
              ))}

              <Command.Item
                value="go to history logs screenshots"
                onSelect={() => runAndClose(() => onNavigate("history"))}
                className={itemClass}
              >
                <span className="flex items-center gap-2.5">
                  <History className="h-3.5 w-3.5" />
                  <span>History</span>
                </span>
              </Command.Item>

              <Command.Item
                value="go to updates version github"
                onSelect={() => runAndClose(() => onNavigate("updates"))}
                className={itemClass}
              >
                <span className="flex items-center gap-2.5">
                  <ArrowDownCircle className="h-3.5 w-3.5" />
                  <span>Updates</span>
                </span>
              </Command.Item>

              <Command.Item
                value="go to settings preferences"
                onSelect={() => runAndClose(() => onNavigate("settings"))}
                className={itemClass}
              >
                <span className="flex items-center gap-2.5">
                  <Settings className="h-3.5 w-3.5" />
                  <span>Settings</span>
                </span>
              </Command.Item>
            </Command.Group>

            <Command.Group
              heading="Preferences"
              className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-[var(--text-subtle)]"
            >
              <Command.Item
                value="toggle theme dark light mode"
                onSelect={() => runAndClose(onToggleTheme)}
                className={itemClass}
              >
                <span className="flex items-center gap-2.5">
                  {resolvedTheme === "dark" ? (
                    <Sun className="h-3.5 w-3.5" />
                  ) : (
                    <Moon className="h-3.5 w-3.5" />
                  )}
                  <span>
                    Switch to {resolvedTheme === "dark" ? "light" : "dark"} theme
                  </span>
                </span>
              </Command.Item>

              <Command.Item
                value="replay onboarding setup wizard"
                onSelect={() => runAndClose(onReplayOnboarding)}
                className={itemClass}
              >
                <span className="flex items-center gap-2.5">
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Replay onboarding</span>
                </span>
              </Command.Item>
            </Command.Group>
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
