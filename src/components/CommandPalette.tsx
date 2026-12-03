import { useContext, useEffect, useMemo } from "react";
import { Command } from "cmdk";
import { AnimatePresence, motion } from "motion/react";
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
  RotateCcw,
  Search,
} from "./icons";
import { gentleEase, instantTransition, snappySpring } from "../lib/motion";
import { VisualPrefsContext } from "../lib/preferences";
import { getRoutineColor, getRoutineIconComponent } from "../lib/routineIcons";
import type { RoutineDocument } from "../lib/tauri";
import {
  COMING_SOON_LIST,
  GAMES,
  GAME_LIST,
  cn,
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
  routines: RoutineDocument[];
  activeRunGame: string | null;
  onNavigate: (page: CommandPage) => void;
  onRun: (target: "All" | GameId) => void;
  onRunRoutine: (id: string) => void;
  onStop: () => void;
  onCleanup: () => void;
  onOpenFolder: () => void;
  onReplayOnboarding: () => void;
}

function EnterHint() {
  return (
    <kbd
      aria-hidden="true"
      className="font-mono-tech inline-flex h-[18px] min-w-[18px] items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1 text-[10px] text-[var(--text-subtle)] opacity-0 transition-opacity duration-100 group-aria-selected:opacity-100"
    >
      ↵
    </kbd>
  );
}

export function CommandPalette({
  open,
  onOpenChange,
  enabledGames,
  routines,
  activeRunGame,
  onNavigate,
  onRun,
  onRunRoutine,
  onStop,
  onCleanup,
  onOpenFolder,
  onReplayOnboarding,
}: CommandPaletteProps) {
  const visualPrefs = useContext(VisualPrefsContext);
  const allowBlur = visualPrefs.enableBackdropBlur;
  const allowAnim = visualPrefs.enableAnimations;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const sortedRoutines = useMemo(() => {
    return [...routines].sort(
      (a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault))
    );
  }, [routines]);

  const isRunning = activeRunGame !== null;
  const visibleGames = GAME_LIST.filter((g) => enabledGames.includes(g.id));

  const runAndClose = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };

  const itemClass =
    "group flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] text-[var(--text-secondary)] cursor-pointer transition-colors duration-100 aria-selected:bg-white/[0.06] aria-selected:text-[var(--text-primary)]";

  const groupHeadingClass =
    "[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:tracking-[0.02em] [&_[cmdk-group-heading]]:text-[var(--text-subtle)]";

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="command-palette-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={allowAnim ? { duration: 0.14, ease: gentleEase } : instantTransition}
          onClick={() => onOpenChange(false)}
          className={cn(
            "fixed inset-0 z-50 flex items-start justify-center bg-black/58 pt-[14vh] px-4",
            allowBlur ? "backdrop-blur-[3px]" : ""
          )}
        >
          <motion.div
            key="command-palette-dialog"
            initial={allowAnim ? { opacity: 0, scale: 0.96, y: -6 } : { opacity: 1 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={allowAnim ? { opacity: 0, scale: 0.97, y: -4 } : { opacity: 0 }}
            transition={allowAnim ? snappySpring : instantTransition}
            onClick={(e) => e.stopPropagation()}
            className="surface-card w-full max-w-[528px] overflow-hidden rounded-2xl border border-white/[0.07] shadow-[var(--shadow-modal)]"
          >
            <Command label="Halcyon command palette">
              <div className="surface-dot-grid relative flex items-center gap-2.5 border-b border-white/[0.07] px-3.5 py-3">
                <Search className="relative z-10 h-4 w-4 text-[var(--text-subtle)] shrink-0" />
                <Command.Input
                  autoFocus
                  placeholder="Search routines, games, actions, or pages..."
                  className="relative z-10 w-full bg-transparent text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none"
                />
                <kbd className="relative z-10 font-mono-tech rounded border border-white/[0.07] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-subtle)]">
                  Esc
                </kbd>
              </div>

          <Command.List className="max-h-[330px] overflow-y-auto p-2 space-y-2">
            <Command.Empty className="flex flex-col items-center justify-center py-9 text-center">
              <span
                aria-hidden="true"
                className="font-mono-tech text-[10px] text-[var(--text-subtle)] opacity-60"
              >
                ·  ∘  ┄┄┄┄┄┄┄  ∘  ·
              </span>
              <span className="mt-2 text-[12.5px] text-[var(--text-subtle)]">
                Nothing matched that query
              </span>
            </Command.Empty>

            <Command.Group heading="Actions" className={groupHeadingClass}>
              {isRunning ? (
                <Command.Item
                  value="stop active run dailies"
                  onSelect={() => runAndClose(onStop)}
                  className={itemClass}
                >
                  <span className="flex items-center gap-2">
                    <span className="inline-flex w-4 shrink-0 items-center justify-center">
                      <Square className="h-3.5 w-3.5 text-[var(--tone-error)] fill-current" />
                    </span>
                    <span>Stop active run</span>
                  </span>
                  <EnterHint />
                </Command.Item>
              ) : sortedRoutines.length > 0 ? (
                sortedRoutines.map((routine) => {
                  const RIcon = getRoutineIconComponent(routine.icon);
                  const rColor = getRoutineColor(routine.color);
                  return (
                    <Command.Item
                      key={`routine-${routine.id}`}
                      value={`run ${routine.name} routine dailies ${routine.isDefault ? "default" : ""}`}
                      onSelect={() => runAndClose(() => onRunRoutine(routine.id))}
                      className={itemClass}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="inline-flex w-4 shrink-0 items-center justify-center">
                          <RIcon
                            className="h-3.5 w-3.5"
                            style={{ color: rColor }}
                          />
                        </span>
                        <span className="truncate">Run {routine.name}</span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        {routine.isDefault && (
                          <span className="text-[11px] text-[var(--text-subtle)]">
                            Default
                          </span>
                        )}
                        <EnterHint />
                      </span>
                    </Command.Item>
                  );
                })
              ) : (
                <Command.Item
                  value="run all dailies start"
                  onSelect={() => runAndClose(() => onRun("All"))}
                  className={itemClass}
                >
                  <span className="flex items-center gap-2">
                    <span className="inline-flex w-4 shrink-0 items-center justify-center">
                      <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current" />
                    </span>
                    <span>Run all dailies</span>
                  </span>
                  <EnterHint />
                </Command.Item>
              )}

              {!isRunning &&
                visibleGames
                  .filter((game) => !game.launcherOnly)
                  .map((game) => (
                  <Command.Item
                    key={`run-${game.id}`}
                    value={`run ${game.name} ${game.shortName} ${game.botName}`}
                    onSelect={() => runAndClose(() => onRun(game.id))}
                    className={itemClass}
                  >
                    <span className="flex items-center gap-2">
                      <span className="inline-flex w-4 shrink-0 items-center justify-center">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: game.accent }}
                        />
                      </span>
                      <span>Run {game.name}</span>
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className="text-[11.5px] text-[var(--text-subtle)]">
                        {game.botName}
                      </span>
                      <EnterHint />
                    </span>
                  </Command.Item>
                ))}

              <Command.Item
                value="clean up leftover processes kill"
                onSelect={() => runAndClose(onCleanup)}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <span className="inline-flex w-4 shrink-0 items-center justify-center">
                    <Trash2 className="h-3.5 w-3.5" />
                  </span>
                  <span>Clean up leftover processes</span>
                </span>
                <EnterHint />
              </Command.Item>

              <Command.Item
                value="open automation folder explorer"
                onSelect={() => runAndClose(onOpenFolder)}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <span className="inline-flex w-4 shrink-0 items-center justify-center">
                    <FolderOpen className="h-3.5 w-3.5" />
                  </span>
                  <span>Open Halcyon folder</span>
                </span>
                <EnterHint />
              </Command.Item>
            </Command.Group>

            <Command.Group heading="Navigate" className={groupHeadingClass}>
              <Command.Item
                value="go to overview home hub"
                onSelect={() => runAndClose(() => onNavigate("overview"))}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <span className="inline-flex w-4 shrink-0 items-center justify-center">
                    <LayoutGrid className="h-3.5 w-3.5" />
                  </span>
                  <span>Overview</span>
                </span>
                <EnterHint />
              </Command.Item>

              <Command.Item
                value="go to routines schedule reset countdown task visual graph builder nodes workflow"
                onSelect={() => runAndClose(() => onNavigate("routines"))}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <span className="inline-flex w-4 shrink-0 items-center justify-center">
                    <Workflow className="h-3.5 w-3.5" />
                  </span>
                  <span>Routines &amp; Schedule</span>
                </span>
                <EnterHint />
              </Command.Item>

              {visibleGames.map((game) => (
                <Command.Item
                  key={`nav-${game.id}`}
                  value={`go to ${game.name} ${game.shortName}`}
                  onSelect={() => runAndClose(() => onNavigate(game.id))}
                  className={itemClass}
                >
                  <span className="flex items-center gap-2">
                    <span className="inline-flex w-4 shrink-0 items-center justify-center">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: GAMES[game.id].accent }}
                      />
                    </span>
                    <span>{game.name}</span>
                  </span>
                  <EnterHint />
                </Command.Item>
              ))}

              {COMING_SOON_LIST.length > 0 &&
                COMING_SOON_LIST.map((game) => (
                  <Command.Item
                    key={`soon-${game.id}`}
                    value={`coming soon ${game.name} ${game.shortName} ${game.botName}`}
                    onSelect={() => runAndClose(() => onNavigate(game.id))}
                    className={itemClass}
                  >
                    <span className="flex items-center gap-2">
                      <span className="inline-flex w-4 shrink-0 items-center justify-center">
                        <span
                          className="h-2 w-2 rounded-full opacity-75"
                          style={{ backgroundColor: game.accent }}
                        />
                      </span>
                      <span>{game.name}</span>
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] text-[var(--text-subtle)]">
                        Coming soon
                      </span>
                      <EnterHint />
                    </span>
                  </Command.Item>
                ))}

              <Command.Item
                value="go to history logs screenshots"
                onSelect={() => runAndClose(() => onNavigate("history"))}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <span className="inline-flex w-4 shrink-0 items-center justify-center">
                    <History className="h-3.5 w-3.5" />
                  </span>
                  <span>History</span>
                </span>
                <EnterHint />
              </Command.Item>

              <Command.Item
                value="go to updates version github"
                onSelect={() => runAndClose(() => onNavigate("updates"))}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <span className="inline-flex w-4 shrink-0 items-center justify-center">
                    <ArrowDownCircle className="h-3.5 w-3.5" />
                  </span>
                  <span>Updates</span>
                </span>
                <EnterHint />
              </Command.Item>

              <Command.Item
                value="go to settings preferences"
                onSelect={() => runAndClose(() => onNavigate("settings"))}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <span className="inline-flex w-4 shrink-0 items-center justify-center">
                    <Settings className="h-3.5 w-3.5" />
                  </span>
                  <span>Settings</span>
                </span>
                <EnterHint />
              </Command.Item>
            </Command.Group>

            <Command.Group heading="Preferences" className={groupHeadingClass}>
              <Command.Item
                value="replay onboarding setup wizard"
                onSelect={() => runAndClose(onReplayOnboarding)}
                className={itemClass}
              >
                <span className="flex items-center gap-2">
                  <span className="inline-flex w-4 shrink-0 items-center justify-center">
                    <RotateCcw className="h-3.5 w-3.5" />
                  </span>
                  <span>Replay onboarding</span>
                </span>
                <EnterHint />
              </Command.Item>
            </Command.Group>
          </Command.List>

          {/* Slim keyboard-hints footer */}
          <div className="flex items-center justify-between border-t border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/60 px-3.5 py-2 text-[11px] text-[var(--text-subtle)]">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <kbd className="font-mono-tech rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1 py-0.5 text-[9.5px] leading-none">
                  ↑↓
                </kbd>
                <span>Navigate</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <kbd className="font-mono-tech rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1 py-0.5 text-[9.5px] leading-none">
                  ↵
                </kbd>
                <span>Select</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <kbd className="font-mono-tech rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1 py-0.5 text-[9.5px] leading-none">
                  Esc
                </kbd>
                <span>Close</span>
              </span>
            </div>
            <span className="font-mono-tech tabular-nums-ui text-[10px] opacity-75">Ctrl+K</span>
          </div>
        </Command>
      </motion.div>
    </motion.div>
      )}
    </AnimatePresence>
  );
}
