import { useEffect, useRef, useState } from "react";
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
  Pin,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  FolderOpen,
  Search,
  X,
  Zap,
  ChevronDown,
  AlertTriangle,
  Info,
} from "lucide-react";
import type { AppPreferences } from "../lib/preferences";
import inteyvatImg from "../assets/inteyvat.png";
import astralExpressImg from "../assets/astral-express.png";
import bangbooImg from "../assets/bangboo.png";
import { BrailleArtCanvas } from "./BrailleArtCanvas";
import { GameSettingsTab } from "./GameSettingsTab";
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
  type EnvironmentScan,
  type GameRunResult,
  type HoyolabNotesResponse,
  type HoyolabStatus,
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

interface OverviewViewProps {
  enabledGames: GameId[];
  pinnedGames: GameId[];
  onTogglePin: (id: GameId) => void;
  sections: OverviewSectionConfig[];
  onChangeSections: (next: OverviewSectionConfig[]) => void;
  initialLoading: boolean;
  scan: EnvironmentScan | null;
  history: RunHistoryResponse;
  schedule: ScheduleInfo | null;
  hoyolabNotes: HoyolabNotesResponse | null;
  activeRunGame: string | null;
  logs: RunnerLogEvent[];
  onRun: (target: "All" | GameId) => void;
  onStop: () => void;
  onCleanup: () => void;
  onSelectGame: (id: GameId) => void;
  onOpenScreenshot: (src: string, label: string, filePath?: string | null) => void;
  onViewRunLog: (run: RunRecord) => void;
}

export function OverviewView({
  enabledGames,
  pinnedGames,
  onTogglePin,
  sections,
  onChangeSections,
  initialLoading,
  scan,
  history,
  schedule,
  hoyolabNotes,
  activeRunGame,
  logs,
  onRun,
  onStop,
  onCleanup,
  onSelectGame,
  onOpenScreenshot,
  onViewRunLog,
}: OverviewViewProps) {
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const isRunning = activeRunGame !== null;
  const visibleGames = GAME_LIST.filter(
    (g) => enabledGames.includes(g.id) && pinnedGames.includes(g.id)
  );
  const unpinnedEnabled = GAME_LIST.filter(
    (g) => enabledGames.includes(g.id) && !pinnedGames.includes(g.id)
  );

  const latestResultFor = (id: GameId): GameRunResult | undefined =>
    history.latest?.results.find((r) => r.game === id);

  const scheduleSummary = !schedule
    ? "Loading schedule..."
    : schedule.mode === "daily"
    ? `Scheduled daily at ${schedule.time}`
    : schedule.mode === "logon"
    ? "Scheduled at sign-in"
    : "Manual runs only";

  const moveSection = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= sections.length) return;
    const copy = [...sections];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    onChangeSections(copy);
  };

  const toggleSectionVisible = (id: OverviewSectionId) => {
    onChangeSections(
      sections.map((s) => (s.id === id ? { ...s, visible: !s.visible } : s))
    );
  };

  const renderSection = (sec: OverviewSectionConfig) => {
    if (!sec.visible) return null;

    if (sec.id === "games") {
      return (
        <section key="games" className="mt-6">
          {initialLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {[0, 1, 2].map((n) => (
                <div
                  key={n}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 min-h-[178px] flex flex-col justify-between"
                >
                  <div className="space-y-2">
                    <div className="skeleton-box h-4 w-32 rounded" />
                    <div className="skeleton-box h-3 w-20 rounded" />
                  </div>
                  <div className="space-y-2">
                    <div className="skeleton-box h-3 w-24 rounded" />
                    <div className="skeleton-box h-3 w-16 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : visibleGames.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-8 text-center">
              <p className="text-[13px] text-[var(--text-muted)]">
                No games pinned to Overview yet.
              </p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                {GAME_LIST.filter((g) => enabledGames.includes(g.id)).map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => onTogglePin(g.id)}
                    className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  >
                    <Pin className="h-3 w-3" />
                    <span>Pin {g.shortName}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {visibleGames.map((game) => {
                const probe = scan?.games.find((g) => g.id === game.id);
                const last = latestResultFor(game.id);
                const isThisRunning =
                  activeRunGame === game.id || activeRunGame === "All";
                const ok = last?.status === "success";
                const failed = last && last.status !== "success";

                return (
                  <div
                    key={game.id}
                    onClick={() => onSelectGame(game.id)}
                    className={cn(
                      "card-interactive group relative overflow-hidden rounded-xl border bg-[var(--bg-surface)] p-4 cursor-pointer",
                      isThisRunning
                        ? "border-[var(--border-strong)]"
                        : "border-[var(--border-hairline)]"
                    )}
                  >
                    {/* Right-aligned Braille/ASCII art accent */}
                    <div
                      className={cn(
                        "pointer-events-none absolute inset-y-0 right-0 w-[82%] transition-opacity duration-200",
                        isThisRunning
                          ? "opacity-100"
                          : "opacity-80 group-hover:opacity-100"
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

                    <div className="relative z-10 flex flex-col justify-between min-h-[146px]">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: game.accent }}
                            />
                            <span className="text-[14px] font-medium text-[var(--text-primary)]">
                              {game.name}
                            </span>
                          </div>
                          <div className="mt-1 text-[12px] text-[var(--text-subtle)]">
                            {game.botName}
                            {probe && !probe.bot_detected ? " · Not found" : ""}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onTogglePin(game.id);
                            }}
                            title="Unpin from Overview"
                            aria-label={`Unpin ${game.shortName} from Overview`}
                            className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)]/92 backdrop-blur-sm text-[var(--text-secondary)] shadow-sm opacity-80 group-hover:opacity-100 hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                          >
                            <Pin className="h-3 w-3 fill-current" />
                          </button>

                          <button
                            type="button"
                            disabled={isRunning}
                            onClick={(e) => {
                              e.stopPropagation();
                              onRun(game.id);
                            }}
                            title={`Run ${game.shortName} dailies`}
                            className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)]/92 backdrop-blur-sm text-[var(--text-primary)] shadow-sm hover:bg-[var(--bg-elevated)] disabled:opacity-35"
                          >
                            {isThisRunning ? (
                              <ThinkingOrb variant="braille" color={game.accent} />
                            ) : (
                              <Play className="h-3 w-3 fill-current" />
                            )}
                          </button>
                        </div>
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
              })}
            </div>
          )}
        </section>
      );
    }

    if (sec.id === "captures") {
      return (
        <section key="captures" className="mt-7">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
              Latest completion captures
            </h2>
            {history.latest?.timestamp && (
              <span className="font-mono-tech text-[11.5px] text-[var(--text-subtle)]">
                {formatClockTime(history.latest.timestamp)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {(visibleGames.length > 0
              ? visibleGames
              : GAME_LIST.filter((g) => enabledGames.includes(g.id))
            ).map((game) => {
              const probe = scan?.games.find((g) => g.id === game.id);
              const last = latestResultFor(game.id);
              const shot = last?.screenshot_path ?? probe?.latest_screenshot;
              return (
                <ScreenshotThumb
                  key={game.id}
                  path={shot}
                  label={game.name}
                  onOpen={onOpenScreenshot}
                  className="aspect-[16/9] w-full"
                />
              );
            })}
          </div>
        </section>
      );
    }

    return (
      <section key="runs" className="mt-7 pb-4">
        <h2 className="text-[14px] font-medium text-[var(--text-primary)] mb-3">
          Recent runs
        </h2>
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] divide-y divide-[var(--border-hairline)] overflow-hidden">
          {initialLoading ? (
            [0, 1, 2].map((n) => (
              <div key={n} className="flex items-center justify-between px-4 py-3.5">
                <div className="skeleton-box h-3.5 w-52 rounded" />
                <div className="skeleton-box h-3.5 w-28 rounded" />
              </div>
            ))
          ) : history.runs.length === 0 ? (
            <div className="px-4 py-6 text-center text-[13px] text-[var(--text-subtle)]">
              No run history found in C:\Automation\logs yet.
            </div>
          ) : (
            history.runs.slice(0, 6).map((run, idx) => {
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
                  className="row-interactive flex items-center justify-between px-4 py-3 text-[12.5px]"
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
      </section>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto px-7 py-6 animate-panel-enter">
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
            onClick={() => setCustomizeOpen((o) => !o)}
            className={cn(
              "btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[12.5px]",
              customizeOpen
                ? "border-[var(--border-strong)] bg-[var(--bg-hover)] text-[var(--text-primary)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            )}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Customize</span>
          </button>

          <button
            type="button"
            onClick={onCleanup}
            disabled={isRunning}
            title="Close leftover game or bot processes"
            className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clean up</span>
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
            <button
              type="button"
              onClick={() => onRun("All")}
              className="btn-press inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[13px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>Run all dailies</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Overview Customization Drawer */}
      {customizeOpen && (
        <div className="mt-4 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 animate-panel-enter">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Reorder & Hide sections */}
            <div>
              <div className="text-[12px] font-medium text-[var(--text-primary)] mb-2.5">
                Sections order & visibility
              </div>
              <div className="space-y-1.5">
                {sections.map((sec, idx) => (
                  <div
                    key={sec.id}
                    className="flex items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[12.5px]"
                  >
                    <span
                      className={
                        sec.visible
                          ? "text-[var(--text-primary)]"
                          : "text-[var(--text-subtle)] line-through"
                      }
                    >
                      {sec.label}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveSection(idx, -1)}
                        aria-label={`Move ${sec.label} up`}
                        className="btn-press inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === sections.length - 1}
                        onClick={() => moveSection(idx, 1)}
                        aria-label={`Move ${sec.label} down`}
                        className="btn-press inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleSectionVisible(sec.id)}
                        aria-label={sec.visible ? `Hide ${sec.label}` : `Show ${sec.label}`}
                        className="btn-press inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      >
                        {sec.visible ? (
                          <Eye className="h-3.5 w-3.5" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Pin / Unpin games */}
            <div>
              <div className="text-[12px] font-medium text-[var(--text-primary)] mb-2.5">
                Pinned games in Overview
              </div>
              <div className="space-y-1.5">
                {GAME_LIST.filter((g) => enabledGames.includes(g.id)).map((game) => {
                  const pinned = pinnedGames.includes(game.id);
                  return (
                    <button
                      key={game.id}
                      type="button"
                      onClick={() => onTogglePin(game.id)}
                      className="btn-press row-interactive flex w-full items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[12.5px]"
                    >
                      <span className="flex items-center gap-2 text-[var(--text-primary)]">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: game.accent }}
                        />
                        {game.name}
                      </span>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 text-[11.5px]",
                          pinned
                            ? "text-[var(--text-primary)]"
                            : "text-[var(--text-subtle)]"
                        )}
                      >
                        <Pin className={cn("h-3 w-3", pinned ? "fill-current" : "")} />
                        {pinned ? "Pinned" : "Unpinned"}
                      </span>
                    </button>
                  );
                })}
                {unpinnedEnabled.length > 0 && (
                  <p className="pt-1 text-[11px] text-[var(--text-subtle)]">
                    Unpinned games remain accessible in the sidebar.
                  </p>
                )}
              </div>
            </div>
          </div>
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

      {/* Customizable Sections */}
      {sections.map(renderSection)}
    </div>
  );
}

/* ===========================
   GAME DETAIL VIEW
=========================== */

interface GameDetailViewProps {
  gameId: GameId;
  pinned: boolean;
  onTogglePin: (id: GameId) => void;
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
  pinned,
  onTogglePin,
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
        <div className="relative z-10 p-6 max-w-[440px]">
          <div
            className="inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-[11.5px] text-[var(--text-primary)] backdrop-blur-sm"
            style={{
              borderColor: `${meta.accent}44`,
              backgroundColor: `${meta.accent}14`,
            }}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: meta.accent }}
            />
            <span>{meta.botName}</span>
            {probe && (
              <span className="text-[var(--text-muted)]">
                {probe.bot_detected ? "Ready" : "Missing"}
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
            <button
              type="button"
              onClick={() => onTogglePin(gameId)}
              title={pinned ? "Unpin from Overview" : "Pin to Overview"}
              style={
                pinned
                  ? { borderColor: `${meta.accent}55`, color: meta.accent }
                  : undefined
              }
              className={cn(
                "btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[12.5px]",
                pinned
                  ? "bg-[var(--bg-surface)]/90"
                  : "border-[var(--border-hairline)] bg-[var(--bg-surface)]/90 text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              )}
            >
              <Pin className={cn("h-3.5 w-3.5", pinned ? "fill-current" : "")} />
              <span>{pinned ? "Pinned" : "Pin"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Per-game sub-tabs: Overview vs English Bot Settings */}
      <div className="mt-5 flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-3">
        <div className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5">
          <button
            type="button"
            onClick={() => setActiveTab("overview")}
            className={cn(
              "btn-press rounded-md px-3 py-1.5 text-[12px] transition-colors duration-150",
              activeTab === "overview"
                ? "bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            )}
          >
            Overview
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("settings")}
            className={cn(
              "btn-press rounded-md px-3 py-1.5 text-[12px] transition-colors duration-150",
              activeTab === "settings"
                ? "bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            )}
          >
            Config
          </button>
        </div>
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
  enabledGames: GameId[];
  onToggleGame: (id: GameId) => void;
  scan: EnvironmentScan | null;
  schedule: ScheduleInfo | null;
  autostart: AutostartStatus | null;
  onToggleAutostart: (enabled: boolean) => Promise<void>;
  hoyolabStatus: HoyolabStatus | null;
  hoyolabSyncing: boolean;
  onConnectHoyolab: (cookie: string) => Promise<void>;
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
  enabledGames,
  onToggleGame,
  scan,
  schedule,
  autostart,
  onToggleAutostart,
  hoyolabStatus,
  hoyolabSyncing,
  onConnectHoyolab,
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
      title: "Toast notifications when runs finish",
      desc: "Display a status toast when daily automation runs complete or need attention.",
      keywords: "toast notifications alerts finish complete",
      value: prefs.notifyOnFinish,
    },
  ];

  const showThemeCard = matches(
    "appearance theme dark light system alpha color mode"
  );
  const showTitlebarThemeToggle = matches(
    "appearance show theme toggle top bar titlebar sun moon no perf impact"
  );
  const showAppearanceSection = showThemeCard || showTitlebarThemeToggle;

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
  const showHoyolabSection = matches(
    "hoyolab real-time notes resin trailblaze power battery commissions cookie account sync"
  );
  const showBehaviorSection =
    matchedBehaviorItems.length > 0 || showAutostartRow;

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

  const hasAnyMatch =
    showAppearanceSection ||
    showPerformanceSection ||
    showHoyolabSection ||
    showBehaviorSection ||
    showScheduleSection ||
    showGamesSection ||
    showMaintenanceSection;

  const enabledEffectsCount = visualEffectItems.filter((i) => i.value).length;

  return (
    <div className="flex-1 overflow-y-auto px-7 py-6 animate-panel-enter">
      <div className="max-w-[700px]">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
              Settings
            </h1>
            <p className="mt-1 text-[13px] text-[var(--text-muted)]">
              Manage appearance, performance optimizations, behavior, schedule, and active games.
            </p>
          </div>
        </div>

        {/* Settings Search Bar */}
        <div className="mt-5 relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-subtle)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search settings, performance toggles, or visual effects..."
            className="h-9 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-9 pr-9 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear settings search"
              className="btn-press absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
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

        {/* Appearance */}
        {showAppearanceSection && (
          <section className="mt-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden divide-y divide-[var(--border-hairline)]">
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
                <div className="mt-4 grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "dark", label: "Dark" },
                      { id: "light", label: "Light", badge: "Alpha" },
                      { id: "system", label: "System" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeTheme(opt.id)}
                      className={cn(
                        "btn-press inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border text-[12.5px] font-medium transition-colors duration-150",
                        theme === opt.id
                          ? "border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]"
                          : "border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      )}
                    >
                      <span>{opt.label}</span>
                      {"badge" in opt && (
                        <span
                          className={cn(
                            "rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.04em] leading-none",
                            theme === opt.id
                              ? "bg-amber-500/25 text-amber-300"
                              : "border border-amber-500/30 bg-amber-500/10 text-amber-500"
                          )}
                        >
                          {opt.badge}
                        </span>
                      )}
                    </button>
                  ))}
                </div>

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

            {showTitlebarThemeToggle && (
              <SettingSwitchRow
                title="Show theme toggle in top bar"
                desc="Adds a quick sun/moon theme button to the titlebar next to the window controls."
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

        {/* Performance & Visual Effects */}
        {showPerformanceSection && (
          <section className="mt-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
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
        )}

        {/* HoYoLAB Real-Time Notes */}
        {showHoyolabSection && (
          <HoyolabConnectCard
            status={hoyolabStatus}
            syncing={hoyolabSyncing}
            onConnect={onConnectHoyolab}
            onDisconnect={onDisconnectHoyolab}
            onRefreshNotes={onRefreshHoyolab}
          />
        )}

        {/* Behavior & Preferences */}
        {showBehaviorSection && (
          <section className="mt-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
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

            <div className="mt-4 grid grid-cols-3 gap-2">
              {(
                [
                  { id: "daily", label: "Every day" },
                  { id: "logon", label: "At sign-in" },
                  { id: "manual", label: "Manual only" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMode(opt.id)}
                  className={cn(
                    "btn-press h-9 rounded-lg border text-[12.5px] font-medium transition-colors duration-150",
                    mode === opt.id
                      ? "border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]"
                      : "border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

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
  );
}
