import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { AnimatePresence, motion } from "motion/react";
import {
  Search,
  Terminal,
  CheckCircle2,
  XCircle,
  RefreshCw,
  ExternalLink,
  Clock,
  Image as ImageIcon,
  AlertCircle,
  Languages,
  ChevronDown,
  Download,
  Play,
  X,
} from "./icons";
import { PixelLoader } from "./PixelLoader";
import { GameClientsUpdatesSection } from "./GameUpdaterPanel";
import { HalcyonLogo } from "./HalcyonLogo";
import { DotMatrixBar } from "./DotMatrixBar";
import { SetupDeckCard } from "./SetupDeckCard";
import { RollingCounter } from "./OverviewWidgets";
import { SegmentedControl } from "./SegmentedControl";
import { collapseRevealVariants, snappySpring } from "../lib/motion";
import {
  formatActivityDetail,
  formatBytes,
  formatElapsed,
  useActivityProgress,
} from "../lib/activityToast";
import {
  cancelBackgroundDownload,
  dismissCompletedBotDeck,
  pauseBackgroundDownload,
  resumeBackgroundDownload,
  runBatchBotUpdateBackground,
  runBotUpdateBackground,
  runHalcyonUpdateBackground,
  useBackgroundDownloads,
} from "../lib/backgroundDownloads";
import { useLiveSecondClock } from "../lib/liveStores";
import {
  isTauriEnv,
  listRoutines,
  readScreenshotBase64,
  setSchedule,
  type BotUpdateInfo,
  type HalcyonUpdateInfo,
  type RoutineDocument,
  type RunHistoryResponse,
  type RunRecord,
  type ScheduleInfo,
  type ScreenshotEntry,
} from "../lib/tauri";
import {
  GAMES,
  GAME_LIST,
  cn,
  formatCaptureDateHeading,
  formatCaptureDateTime,
  formatCaptureTime,
  formatClockTime,
  formatDuration,
  getCaptureDateKey,
  parseCaptureTimestamp,
  type GameId,
} from "../lib/utils";
import type { LightboxItem } from "./ImageLightbox";
import { halcyonToast } from "../lib/halcyonToast";

/* ===========================
   HISTORY VIEW
=========================== */

function GalleryCard({
  entry,
  onSelect,
}: {
  entry: ScreenshotEntry;
  onSelect: (src: string) => void;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [visible, setVisible] = useState(false);
  const ref = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { rootMargin: "180px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setFailed(false);
    readScreenshotBase64(entry.path)
      .then((d) => {
        if (!active) return;
        if (d) {
          setSrc(d);
        } else {
          setFailed(true);
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [entry.path, visible]);

  const gameName =
    entry.game in GAMES ? GAMES[entry.game as GameId].shortName : entry.game;
  const accent =
    entry.game in GAMES ? GAMES[entry.game as GameId].accent : "#9e9890";
  const parsedDate = parseCaptureTimestamp(entry.timestamp_label) ?? parseCaptureTimestamp(entry.filename);
  const timeText = parsedDate ? formatCaptureTime(parsedDate) : entry.timestamp_label;

  return (
    <button
      ref={ref}
      type="button"
      disabled={!src}
      onClick={() => src && onSelect(src)}
      className="btn-press surface-card card-interactive group flex w-full flex-col overflow-hidden rounded-xl text-left disabled:cursor-default"
    >
      {/* Clean unobstructed screenshot frame */}
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-[var(--bg-sidebar)]">
        {src ? (
          <img
            src={src}
            alt={`${gameName} ${entry.timestamp_label}`}
            className="h-full w-full object-cover opacity-95 transition-[opacity,transform] duration-200 group-hover:opacity-100 group-hover:scale-[1.015]"
          />
        ) : failed ? (
          <div
            className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[var(--bg-sidebar)] px-3 text-center text-[var(--text-subtle)]"
            aria-label="Capture unavailable"
          >
            <ImageIcon className="h-4 w-4 opacity-55" />
            <span className="text-[11px]">Capture unavailable</span>
          </div>
        ) : (
          <div className="skeleton-box h-full w-full" aria-label="Loading capture" />
        )}
      </div>

      {/* Slim borderless matte footer strip */}
      <div className="flex items-center justify-between gap-2 bg-[var(--bg-surface)] px-3 py-2 transition-colors duration-150 group-hover:bg-[var(--bg-hover)]/75">
        <span className="flex items-center gap-1.5 min-w-0 text-[12px] font-medium text-[var(--text-primary)]">
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: accent }}
          />
          <span className="truncate">{gameName}</span>
        </span>
        <span className="tabular-nums-ui shrink-0 text-[11px] text-[var(--text-muted)]">
          {timeText}
        </span>
      </div>
    </button>
  );
}

type RunOutcome = "passed" | "partial" | "failed";

function classifyRunOutcome(run: RunRecord): {
  outcome: RunOutcome;
  passed: number;
  total: number;
} {
  const total = run.results.length;
  const passed = run.results.filter((r) => r.status === "success").length;
  if (run.exit_code === 0 && total > 0 && passed === total) {
    return { outcome: "passed", passed, total };
  }
  if (passed > 0 && passed < total) {
    return { outcome: "partial", passed, total };
  }
  if (passed > 0 && run.exit_code !== 0) {
    return { outcome: "partial", passed, total };
  }
  return { outcome: "failed", passed, total };
}

interface HistoryViewProps {
  history: RunHistoryResponse;
  screenshots: ScreenshotEntry[];
  onRefresh: () => void;
  onOpenScreenshot: (
    src: string,
    label: string,
    filePath?: string | null,
    gallery?: { items: LightboxItem[]; initialIndex: number }
  ) => void;
  onViewRunLog: (run: RunRecord) => void;
}

export function HistoryView({
  history,
  screenshots,
  onRefresh,
  onOpenScreenshot,
  onViewRunLog,
}: HistoryViewProps) {
  const [query, setQuery] = useState("");
  const [gameFilter, setGameFilter] = useState<"all" | GameId>("all");
  const [tab, setTab] = useState<"runs" | "screenshots">("runs");
  const [runLimit, setRunLimit] = useState(30);
  const [shotLimit, setShotLimit] = useState(9);

  useEffect(() => {
    setRunLimit(30);
  }, [query, gameFilter]);

  const filteredRuns = useMemo(() => {
    const q = query.trim().toLowerCase();
    return history.runs.filter((run) => {
      if (
        gameFilter !== "all" &&
        !run.results.some((r) => r.game === gameFilter)
      ) {
        return false;
      }
      if (!q) return true;
      const hay = [
        run.timestamp ?? "",
        run.mode ?? "",
        ...run.results.map(
          (r) =>
            `${r.game} ${r.display_name ?? ""} ${r.status} ${r.error ?? ""}`
        ),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [history.runs, query, gameFilter]);

  const visibleRuns = useMemo(
    () => filteredRuns.slice(0, runLimit),
    [filteredRuns, runLimit]
  );

  const filteredShots = useMemo(() => {
    const q = query.trim().toLowerCase();
    return screenshots.filter((s) => {
      if (gameFilter !== "all" && s.game !== gameFilter) return false;
      if (!q) return true;
      return `${s.game} ${s.timestamp_label} ${s.filename}`
        .toLowerCase()
        .includes(q);
    });
  }, [screenshots, query, gameFilter]);

  const visibleShots = useMemo(
    () => filteredShots.slice(0, shotLimit),
    [filteredShots, shotLimit]
  );

  const groupedShots = useMemo(() => {
    const groups: Array<{
      key: string;
      heading: string;
      entries: Array<{ shot: ScreenshotEntry; flatIndex: number }>;
    }> = [];
    const byKey = new Map<string, (typeof groups)[number]>();

    visibleShots.forEach((shot, flatIndex) => {
      const parsed =
        parseCaptureTimestamp(shot.timestamp_label) ??
        parseCaptureTimestamp(shot.filename);
      const key = parsed ? getCaptureDateKey(parsed) : "other";
      const heading = parsed ? formatCaptureDateHeading(parsed) : "Earlier";
      let group = byKey.get(key);
      if (!group) {
        group = { key, heading, entries: [] };
        byKey.set(key, group);
        groups.push(group);
      }
      group.entries.push({ shot, flatIndex });
    });

    return groups;
  }, [visibleShots]);

  const lightboxGalleryItems = useMemo<LightboxItem[]>(
    () =>
      filteredShots.map((shot) => {
        const fullName =
          shot.game in GAMES ? GAMES[shot.game as GameId].name : shot.game;
        const parsed =
          parseCaptureTimestamp(shot.timestamp_label) ??
          parseCaptureTimestamp(shot.filename);
        return {
          label: fullName,
          timestamp: parsed
            ? formatCaptureDateTime(parsed)
            : shot.timestamp_label,
          filePath: shot.path,
        };
      }),
    [filteredShots]
  );

  const stats = useMemo(() => {
    const runs = history.runs;
    const now = new Date();
    const sevenDaysAgo = now.getTime() - 7 * 86400_000;

    // Consecutive local days with at least one successful run
    const successDays = new Set<string>();
    let recentTotal = 0;
    let recentPassed = 0;
    let durSum = 0;
    let durCount = 0;

    for (const run of runs) {
      const ts = run.timestamp ? new Date(run.timestamp) : null;
      const isFullPass = classifyRunOutcome(run).outcome === "passed";

      if (ts && !Number.isNaN(ts.getTime())) {
        if (isFullPass) {
          const key = `${ts.getFullYear()}-${String(ts.getMonth() + 1).padStart(
            2,
            "0"
          )}-${String(ts.getDate()).padStart(2, "0")}`;
          successDays.add(key);
        }
        if (ts.getTime() >= sevenDaysAgo) {
          recentTotal += 1;
          if (isFullPass) recentPassed += 1;
        }
      }

      const runSec = run.results.reduce((acc, r) => acc + (r.duration_sec ?? 0), 0);
      if (runSec > 0) {
        durSum += runSec;
        durCount += 1;
      }
    }

    let streak = 0;
    const cursor = new Date(now);
    const fmt = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
        d.getDate()
      ).padStart(2, "0")}`;
    // Allow streak to start from today OR yesterday (if today's run hasn't happened yet)
    if (!successDays.has(fmt(cursor))) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (successDays.has(fmt(cursor))) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }

    const passRate =
      recentTotal > 0 ? Math.round((recentPassed / recentTotal) * 100) : null;
    const avgDuration = durCount > 0 ? durSum / durCount : 0;

    return {
      streak,
      passRate,
      recentTotal,
      avgDuration,
      totalRuns: runs.length,
    };
  }, [history.runs]);

  return (
    <div className="flex-1 overflow-y-auto px-7 py-6 animate-panel-enter">
      {/* Header row with Runs | Captures view switcher separated from filters below */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
            History
          </h1>
          <p className="mt-1 text-[13px] text-[var(--text-muted)]">
            Search past daily runs and browse completion screenshots across days.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <SegmentedControl
            value={tab}
            onChange={setTab}
            options={[
              { id: "runs", label: `Runs (${filteredRuns.length})` },
              { id: "screenshots", label: `Captures (${filteredShots.length})` },
            ]}
          />

          <button
            type="button"
            onClick={onRefresh}
            className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Compact History Summary Strip */}
      {history.runs.length > 0 && (
        <div className="mt-4 surface-segmented-strip surface-dot-grid rounded-xl grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)] overflow-hidden">
          <div className="relative z-10 px-4 py-3">
            <div className="text-[11px] text-[var(--text-subtle)]">Daily streak</div>
            <div className="tabular-nums-ui mt-0.5 text-[16px] font-semibold text-[var(--text-primary)]">
              {stats.streak} {stats.streak === 1 ? "day" : "days"}
            </div>
          </div>
          <div className="relative z-10 px-4 py-3">
            <div className="text-[11px] text-[var(--text-subtle)]">7-day pass rate</div>
            <div
              className={cn(
                "tabular-nums-ui mt-0.5 text-[16px] font-semibold",
                stats.passRate === null
                  ? "text-[var(--text-muted)]"
                  : stats.passRate >= 85
                  ? "text-[var(--tone-success)]"
                  : stats.passRate >= 50
                  ? "text-[var(--tone-warning)]"
                  : "text-[var(--tone-error)]"
              )}
            >
              {stats.passRate !== null ? `${stats.passRate}%` : "—"}
            </div>
          </div>
          <div className="relative z-10 px-4 py-3">
            <div className="text-[11px] text-[var(--text-subtle)]">Avg run duration</div>
            <div className="tabular-nums-ui mt-0.5 text-[16px] font-semibold text-[var(--text-primary)]">
              {stats.avgDuration > 0 ? formatDuration(stats.avgDuration) : "—"}
            </div>
          </div>
          <div className="relative z-10 px-4 py-3">
            <div className="text-[11px] text-[var(--text-subtle)]">Logged runs</div>
            <div className="tabular-nums-ui mt-0.5 text-[16px] font-semibold text-[var(--text-primary)]">
              {stats.totalRuns}
            </div>
          </div>
        </div>
      )}

      {/* Dedicated filter bar: search + game filter pills */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-[340px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-subtle)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by game, date, or status..."
            className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-8 pr-3 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
          />
        </div>

        <SegmentedControl
          value={gameFilter}
          onChange={setGameFilter}
          options={[
            { id: "all", label: "All" },
            ...GAME_LIST.map((g) => ({ id: g.id, label: g.shortName })),
          ]}
        />
      </div>

      {tab === "runs" ? (
        <div className="surface-card mt-4 rounded-xl divide-y divide-[var(--border-subtle)] overflow-hidden">
          {filteredRuns.length === 0 ? (
            <div className="relative overflow-hidden px-4 py-14 text-center bg-[var(--bg-sidebar)]">
              <div
                aria-hidden="true"
                className="chrome-dither pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full opacity-55"
                style={{
                  maskImage:
                    "linear-gradient(to top, black 0%, rgba(0, 0, 0, 0.45) 55%, transparent 100%)",
                  WebkitMaskImage:
                    "linear-gradient(to top, black 0%, rgba(0, 0, 0, 0.45) 55%, transparent 100%)",
                }}
              />
              <div className="relative z-10 mx-auto flex flex-col items-center">
                <div className="flex items-center gap-3 text-[var(--text-subtle)]/55">
                  <span className="h-px w-8 bg-gradient-to-r from-transparent to-[var(--border-strong)]" />
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)]">
                    <Clock className="h-4 w-4" />
                  </span>
                  <span className="h-px w-8 bg-gradient-to-l from-transparent to-[var(--border-strong)]" />
                </div>
                <p className="mt-3.5 text-[13.5px] font-medium tracking-[-0.01em] text-[var(--text-secondary)]">
                  No matching runs found
                </p>
                <p className="mt-1 max-w-[320px] text-[12px] leading-relaxed text-[var(--text-subtle)]">
                  Completed dailies and visual routines will log here automatically.
                </p>
              </div>
            </div>
          ) : (
            visibleRuns.map((run, idx) => {
              const totalSec = run.results.reduce(
                (acc, r) => acc + (r.duration_sec ?? 0),
                0
              );
              const { outcome, passed, total } = classifyRunOutcome(run);

              return (
                <div
                  key={`${run.timestamp ?? idx}-${idx}`}
                  className="row-interactive flex items-center justify-between gap-4 px-4 py-2.5 text-[12.5px]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {outcome === "passed" ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--tone-success)]" />
                    ) : outcome === "partial" ? (
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[var(--tone-warning)]" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 shrink-0 text-[var(--tone-error)]" />
                    )}
                    <div className="min-w-0">
                      <div className="text-[var(--text-primary)] truncate">
                        {run.results.length > 0
                          ? run.results
                              .map((r) =>
                                r.game in GAMES
                                  ? GAMES[r.game as GameId].shortName
                                  : r.display_name || r.game
                              )
                              .join(", ")
                          : run.mode || "Daily run"}
                      </div>
                      <div className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                        {passed}/{total} completed
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3.5 shrink-0">
                    <span
                      className={cn(
                        "tabular-nums-ui hidden sm:inline-flex items-center gap-1.5 text-[11.5px] font-medium",
                        outcome === "passed"
                          ? "text-[var(--tone-success)]"
                          : outcome === "partial"
                          ? "text-[var(--tone-warning)]"
                          : "text-[var(--tone-error)]"
                      )}
                    >
                      <span
                        className={cn(
                          "h-1.5 w-1.5 rounded-full",
                          outcome === "passed"
                            ? "bg-[var(--tone-success)]"
                            : outcome === "partial"
                            ? "bg-[var(--tone-warning)]"
                            : "bg-[var(--tone-error)]"
                        )}
                      />
                      <span>
                        {outcome === "passed"
                          ? "Passed"
                          : outcome === "partial"
                          ? "Partial"
                          : "Failed"}
                      </span>
                    </span>
                    <div className="flex items-center gap-3 text-[11.5px] text-[var(--text-muted)]">
                      <span className="tabular-nums-ui">{formatDuration(totalSec)}</span>
                      <span className="tabular-nums-ui text-[11.5px] text-[var(--text-subtle)]">
                        {formatClockTime(run.timestamp)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onViewRunLog(run)}
                      className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md border border-white/[0.06] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    >
                      <Terminal className="h-3 w-3" />
                      <span>View logs</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
          {filteredRuns.length > runLimit && (
            <div className="flex justify-center px-4 py-3">
              <button
                type="button"
                onClick={() => setRunLimit((n) => n + 30)}
                className="btn-press inline-flex h-8 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                Show more ({filteredRuns.length - runLimit} remaining)
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-5 pb-6 space-y-5">
          {filteredShots.length === 0 ? (
            <div className="relative overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-4 py-14 text-center">
              <div
                aria-hidden="true"
                className="chrome-dither pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full opacity-55"
                style={{
                  maskImage:
                    "linear-gradient(to top, black 0%, rgba(0, 0, 0, 0.45) 55%, transparent 100%)",
                  WebkitMaskImage:
                    "linear-gradient(to top, black 0%, rgba(0, 0, 0, 0.45) 55%, transparent 100%)",
                }}
              />
              <div className="relative z-10 mx-auto flex flex-col items-center">
                <div className="flex items-center gap-3 text-[var(--text-subtle)]/55">
                  <span className="h-px w-8 bg-gradient-to-r from-transparent to-[var(--border-strong)]" />
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)]">
                    <ImageIcon className="h-4 w-4" />
                  </span>
                  <span className="h-px w-8 bg-gradient-to-l from-transparent to-[var(--border-strong)]" />
                </div>
                <p className="mt-3.5 text-[13.5px] font-medium tracking-[-0.01em] text-[var(--text-secondary)]">
                  No matching completion captures
                </p>
                <p className="mt-1 max-w-[320px] text-[12px] leading-relaxed text-[var(--text-subtle)]">
                  End-of-run screenshots appear here after bots finish.
                </p>
              </div>
            </div>
          ) : (
            groupedShots.map((group) => (
              <section key={group.key}>
                <div className="mb-2.5 flex items-center gap-2.5">
                  <h2 className="text-[12px] font-medium text-[var(--text-muted)]">
                    {group.heading}
                  </h2>
                  <div className="h-px flex-1 bg-[var(--border-subtle)]" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {group.entries.map(({ shot, flatIndex }) => (
                    <GalleryCard
                      key={shot.path}
                      entry={shot}
                      onSelect={(loadedSrc) => {
                        const items = lightboxGalleryItems.map((item, idx) =>
                          idx === flatIndex ? { ...item, src: loadedSrc } : item
                        );
                        const active = items[flatIndex];
                        onOpenScreenshot(
                          loadedSrc,
                          active?.label ?? shot.game,
                          shot.path,
                          { items, initialIndex: flatIndex }
                        );
                      }}
                    />
                  ))}
                </div>
              </section>
            ))
          )}
          {filteredShots.length > shotLimit && (
            <div className="pt-1 flex justify-center">
              <button
                type="button"
                onClick={() => setShotLimit((n) => n + 9)}
                className="btn-press inline-flex h-8 items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                Load more ({filteredShots.length - shotLimit} remaining)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ===========================
   SCHEDULE VIEW
=========================== */

export type ServerRegion = "asia" | "europe" | "america";

function parseScheduleServerRegion(
  raw: string | null | undefined
): ServerRegion | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase();
  if (lower === "asia") return "asia";
  if (lower === "europe" || lower === "eu") return "europe";
  if (lower === "america" || lower === "na" || lower === "us") return "america";
  return null;
}

const REGION_OFFSET_HOURS: Record<ServerRegion, { label: string; utcOffset: number }> = {
  asia: { label: "Asia (UTC+8)", utcOffset: 8 },
  europe: { label: "Europe (UTC+1)", utcOffset: 1 },
  america: { label: "America (UTC-5)", utcOffset: -5 },
};

const LOCAL_RESET_TIME_FMT = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
});

function computeNextResetAtUtcHour(resetUtcHour: number, now: Date) {
  const hour = ((resetUtcHour % 24) + 24) % 24;
  const target = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      hour,
      0,
      0,
      0
    )
  );
  if (target.getTime() <= now.getTime()) {
    target.setUTCDate(target.getUTCDate() + 1);
  }
  const diffSec = Math.max(0, Math.floor((target.getTime() - now.getTime()) / 1000));
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  return {
    countdown: `${h}h ${m.toString().padStart(2, "0")}m ${s.toString().padStart(2, "0")}s`,
    localTime: LOCAL_RESET_TIME_FMT.format(target),
  };
}

function computeGameReset(gameId: GameId, region: ServerRegion, now: Date) {
  // Arknights Global (YoStar EN): fixed 04:00 UTC-7 (11:00 UTC, no DST)
  if (gameId === "Arknights") {
    return {
      ...computeNextResetAtUtcHour(11, now),
      serverClock: "04:00 UTC-7",
    };
  }
  // Goddess of Victory: NIKKE: fixed 05:00 UTC+9 KST/JST (20:00 UTC, no DST)
  if (gameId === "Nikke") {
    return {
      ...computeNextResetAtUtcHour(20, now),
      serverClock: "05:00 UTC+9",
    };
  }
  // Morimens: fixed 09:00 UTC+8 (01:00 UTC, no DST)
  if (gameId === "Morimens") {
    return {
      ...computeNextResetAtUtcHour(1, now),
      serverClock: "09:00 UTC+8",
    };
  }
  // Fate/Grand Order: NA daily login reset 04:00 UTC; JP 19:00 UTC (04:00 JST)
  if (gameId === "FateGrandOrder") {
    if (region === "asia") {
      return {
        ...computeNextResetAtUtcHour(19, now),
        serverClock: "19:00 UTC (JP)",
      };
    }
    return {
      ...computeNextResetAtUtcHour(4, now),
      serverClock: "04:00 UTC (NA)",
    };
  }
  // HoYoverse (Genshin, HSR, ZZZ), Endfield, Wuthering Waves & Silver Palace: 04:00 in selected region server time
  const offset = REGION_OFFSET_HOURS[region].utcOffset;
  return {
    ...computeNextResetAtUtcHour(4 - offset, now),
    serverClock: "04:00 Server",
  };
}

interface ScheduleViewProps {
  schedule: ScheduleInfo | null;
  onScheduleUpdated: (next: ScheduleInfo) => void;
  serverRegion?: ServerRegion;
  onServerRegionChange?: (r: ServerRegion) => void;
}

export function ScheduleView({
  schedule,
  onScheduleUpdated,
  serverRegion,
  onServerRegionChange,
}: ScheduleViewProps) {
  const [localRegion, setLocalRegion] = useState<ServerRegion>(() => {
    try {
      return (
        parseScheduleServerRegion(
          localStorage.getItem("halcyon.widget.serverRegion")
        ) ??
        parseScheduleServerRegion(localStorage.getItem("halcyon.region.v1")) ??
        "asia"
      );
    } catch {
      return "asia";
    }
  });
  const region: ServerRegion = serverRegion ?? localRegion;
  const nowMs = useLiveSecondClock(true);
  const now = useMemo(() => new Date(nowMs), [nowMs]);
  const [mode, setMode] = useState<"daily" | "logon" | "manual">(
    schedule?.mode ?? "daily"
  );
  const [time, setTime] = useState(schedule?.time ?? "04:00");
  const [targetKind, setTargetKind] = useState<"sequence" | "routine">(
    schedule?.target_kind ?? "sequence"
  );
  const [routineId, setRoutineId] = useState<string>(schedule?.routine_id ?? "");
  const [routines, setRoutines] = useState<RoutineDocument[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    listRoutines()
      .then((list) => {
        if (!active) return;
        setRoutines(list);
        setRoutineId((prev) => prev || list[0]?.id || "");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (schedule) {
      setMode(schedule.mode);
      if (schedule.time) setTime(schedule.time);
      setTargetKind(schedule.target_kind ?? "sequence");
      if (schedule.routine_id) setRoutineId(schedule.routine_id);
    }
  }, [schedule]);

  const selectedRoutine = routines.find((r) => r.id === routineId) ?? null;
  const routineMissing = mode !== "manual" && targetKind === "routine" && !routineId;

  const handleRegionChange = (next: ServerRegion) => {
    setLocalRegion(next);
    try {
      localStorage.setItem("halcyon.widget.serverRegion", next);
      localStorage.setItem("halcyon.region.v1", next);
    } catch {
      // ignore storage errors
    }
    onServerRegionChange?.(next);
  };

  const regionResetInfo = computeNextResetAtUtcHour(
    4 - REGION_OFFSET_HOURS[region].utcOffset,
    now
  );

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await setSchedule(
        mode,
        time,
        targetKind,
        targetKind === "routine" ? routineId || null : null
      );
      onScheduleUpdated(updated);
      const targetDesc =
        targetKind === "routine"
          ? `routine "${selectedRoutine?.name ?? routineId}"`
          : "configured games in sequence";
      if (mode === "manual") {
        halcyonToast.success("Schedule updated", {
          category: "Schedule",
          description:
            "Switched to manual runs — Windows Task Scheduler trigger cleared.",
        });
      } else if (mode === "logon") {
        halcyonToast.success("Sign-in schedule armed", {
          category: "Schedule",
          description: `Windows Task Scheduler will run ${targetDesc} automatically at Windows sign-in.`,
        });
      } else {
        halcyonToast.success("Daily schedule armed", {
          category: "Schedule",
          description: `Windows Task Scheduler will run ${targetDesc} every day at ${time}.`,
        });
      }
    } catch (err) {
      const reason =
        typeof err === "string" && err.trim()
          ? err.trim()
          : err instanceof Error && err.message.trim()
            ? err.message.trim()
            : "Could not update Windows Task Scheduler. Try running Halcyon as administrator.";
      halcyonToast.error("Schedule update failed", {
        category: "Schedule",
        description: reason,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-7 py-6 animate-panel-enter">
      <div className="max-w-[740px]">
        <h1 className="text-[22px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
          Schedule
        </h1>
        <p className="mt-1 text-[13px] text-[var(--text-muted)]">
          Server daily reset countdowns and automatic Windows Task Scheduler timing.
        </p>

        {/* Server reset countdowns */}
        <section className="surface-dot-grid relative mt-6 overflow-hidden rounded-xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-5 shadow-[inset_0_1px_0_var(--surface-highlight)]">
          <div
            aria-hidden="true"
            className="chrome-dither pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full opacity-75"
            style={{
              maskImage:
                "linear-gradient(to top, black 0%, rgba(0, 0, 0, 0.45) 55%, transparent 100%)",
              WebkitMaskImage:
                "linear-gradient(to top, black 0%, rgba(0, 0, 0, 0.45) 55%, transparent 100%)",
            }}
          />
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                  Daily server resets
                </h2>
                <span className="status-pill-subtle font-mono-tech tabular-nums-ui bg-[var(--bg-surface)] text-[var(--text-subtle)]">
                  04:00 server
                </span>
              </div>
              <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)] tabular-nums-ui">
                {REGION_OFFSET_HOURS[region].label} resets at {regionResetInfo.localTime} your local time · Fixed-clock games shown per server
              </p>
            </div>

            <SegmentedControl
              value={region}
              onChange={handleRegionChange}
              options={[
                { id: "asia", label: REGION_OFFSET_HOURS.asia.label },
                { id: "europe", label: REGION_OFFSET_HOURS.europe.label },
                { id: "america", label: REGION_OFFSET_HOURS.america.label },
              ]}
            />
          </div>

          <div className="relative z-10 mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {GAME_LIST.map((game) => {
              const info = computeGameReset(game.id, region, now);
              return (
                <div
                  key={game.id}
                  className="surface-card rounded-xl p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: game.accent }}
                      />
                      <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                        {game.shortName}
                      </span>
                    </div>
                    <span className="font-mono-tech shrink-0 text-[10px] text-[var(--text-subtle)]">
                      {info.serverClock}
                    </span>
                  </div>
                  <div className="mt-2.5 text-[18px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                    <RollingCounter value={info.countdown} />
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--text-subtle)]">
                    <Clock className="h-3 w-3" />
                    <span>Next reset · {info.localTime}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Task Scheduler config */}
        <section className="surface-card mt-4 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[13.5px] font-medium text-[var(--text-primary)]">
                Automatic run schedule
              </h2>
              <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                Managed via Windows Task Scheduler
              </p>
            </div>
            {schedule?.state && (
              <span className="status-pill-subtle bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    schedule.state.toLowerCase().includes("ready") ||
                      schedule.state.toLowerCase().includes("running")
                      ? "bg-[#82be90]"
                      : "bg-[var(--text-subtle)]"
                  )}
                />
                <span>{schedule.state}</span>
              </span>
            )}
          </div>

          <SegmentedControl
            className="mt-3.5"
            fullWidth
            size="md"
            variant="primary"
            value={mode}
            onChange={setMode}
            options={[
              { id: "daily", label: "Every day" },
              { id: "logon", label: "At sign-in" },
              { id: "manual", label: "Manual only" },
            ]}
          />

          <AnimatePresence initial={false}>
            {mode === "daily" && (
              <motion.div
                key="daily-time-picker"
                variants={collapseRevealVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="overflow-hidden"
              >
                <div className="flex items-center justify-between rounded-lg border border-white/[0.05] bg-[var(--bg-sidebar)] px-3.5 py-2.5">
                  <span className="text-[12.5px] text-[var(--text-secondary)]">
                    Daily start time
                  </span>
                  <input
                    type="time"
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className="tabular-nums-ui rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[12.5px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence initial={false}>
            {mode !== "manual" && (
              <motion.div
                key="schedule-target-picker"
                variants={collapseRevealVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="overflow-hidden"
              >
                <div className="mt-3 rounded-lg border border-white/[0.05] bg-[var(--bg-sidebar)] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12.5px] text-[var(--text-secondary)]">
                      What to run
                    </span>
                    <SegmentedControl
                      size="sm"
                      variant="subtle"
                      value={targetKind}
                      onChange={setTargetKind}
                      options={[
                        { id: "sequence", label: "Games in sequence" },
                        { id: "routine", label: "Specific routine" },
                      ]}
                    />
                  </div>
                  {targetKind === "sequence" ? (
                    <p className="mt-2 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                      Runs each enabled game bot one by one in sequence using its saved default config.
                    </p>
                  ) : routines.length > 0 ? (
                    <div className="mt-2.5 flex items-center justify-between gap-3">
                      <span className="text-[12px] text-[var(--text-muted)]">
                        Routine
                      </span>
                      <select
                        value={routineId}
                        onChange={(e) => setRoutineId(e.target.value)}
                        className="max-w-[280px] flex-1 truncate rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
                      >
                        {routines.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <p className="mt-2 text-[11.5px] text-[var(--text-muted)]">
                      No saved routines yet. Create one in the Routines tab first.
                    </p>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="mt-4 flex justify-end">
            <motion.button
              type="button"
              disabled={saving || routineMissing}
              whileTap={saving || routineMissing ? undefined : { scale: 0.97 }}
              transition={snappySpring}
              onClick={handleSave}
              className="btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
            >
              {saving && <PixelLoader variant="configuring" size={12} color="currentColor" />}
              <span>{saving ? "Saving…" : "Save schedule"}</span>
            </motion.button>
          </div>
        </section>
      </div>
    </div>
  );
}

/* ===========================
   UPDATES VIEW
=========================== */

const HALCYON_GITHUB_URL = "https://github.com/halcyonhub/Halcyon";

function renderInlineMarkdown(
  text: string,
  onOpenUrl: (url: string) => void
) {
  // Tokenize [label](url), **bold**, and `code`
  const tokenRegex = /(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*\*[^*]+\*\*|`[^`]+`)/g;
  const parts = text.split(tokenRegex);
  return parts.map((part, idx) => {
    const linkMatch = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (linkMatch) {
      return (
        <button
          key={idx}
          type="button"
          onClick={() => onOpenUrl(linkMatch[2])}
          className="text-[var(--text-primary)] underline decoration-[var(--border-strong)] underline-offset-2 hover:decoration-[var(--text-primary)]"
        >
          {linkMatch[1]}
        </button>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-medium text-[var(--text-primary)]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="font-mono-tech rounded bg-[var(--bg-elevated)] px-1 py-0.5 text-[11px] text-[var(--text-primary)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

const ReleaseNotesBody = memo(function ReleaseNotesBody({
  text,
  accent,
  onOpenUrl,
}: {
  text: string;
  accent: string;
  onOpenUrl: (url: string) => void;
}) {
  const blocks = useMemo(() => {
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    const parsed: Array<
      | { kind: "heading"; text: string }
      | { kind: "bullet"; text: string }
      | { kind: "ordered"; num: string; text: string }
      | { kind: "para"; text: string }
    > = [];

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;

      const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
      if (headingMatch) {
        parsed.push({ kind: "heading", text: headingMatch[1].trim() });
        continue;
      }

      const bulletMatch = line.match(/^[-*•·]\s+(.+)$/);
      if (bulletMatch) {
        parsed.push({ kind: "bullet", text: bulletMatch[1].trim() });
        continue;
      }

      const orderedMatch = line.match(/^(\d+)[.)]\s+(.+)$/);
      if (orderedMatch) {
        parsed.push({
          kind: "ordered",
          num: orderedMatch[1],
          text: orderedMatch[2].trim(),
        });
        continue;
      }

      // Merge continuation lines into the previous bullet/paragraph if appropriate
      const prev = parsed[parsed.length - 1];
      if (prev && (prev.kind === "bullet" || prev.kind === "ordered")) {
        prev.text = `${prev.text} ${line}`;
      } else {
        parsed.push({ kind: "para", text: line });
      }
    }
    return parsed;
  }, [text]);

  return (
    <div className="max-h-[260px] overflow-y-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-3 text-[12.5px] leading-[1.6] text-[var(--text-secondary)] select-text space-y-2">
      {blocks.map((block, i) => {
        if (block.kind === "heading") {
          return (
            <div
              key={i}
              className="pt-1 first:pt-0 text-[12px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]"
            >
              {renderInlineMarkdown(block.text, onOpenUrl)}
            </div>
          );
        }
        if (block.kind === "bullet") {
          return (
            <div key={i} className="flex items-start gap-2.5">
              <span
                className="mt-[8px] h-1.5 w-1.5 shrink-0 rounded-full opacity-80"
                style={{ backgroundColor: accent }}
              />
              <span className="min-w-0 break-words">
                {renderInlineMarkdown(block.text, onOpenUrl)}
              </span>
            </div>
          );
        }
        if (block.kind === "ordered") {
          return (
            <div key={i} className="flex items-start gap-2">
              <span className="font-mono-tech mt-[1px] text-[11px] text-[var(--text-subtle)] shrink-0">
                {block.num}.
              </span>
              <span className="min-w-0 break-words">
                {renderInlineMarkdown(block.text, onOpenUrl)}
              </span>
            </div>
          );
        }
        return (
          <p key={i} className="m-0 break-words">
            {renderInlineMarkdown(block.text, onOpenUrl)}
          </p>
        );
      })}
    </div>
  );
});

const UPDATE_STAGES = [
  { id: "fetch", label: "01 Fetch" },
  { id: "download", label: "02 Download" },
  { id: "apply", label: "03 Apply" },
] as const;

function PauseBarsIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 12 12"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <rect x="2" y="1.75" width="2.75" height="8.5" rx="0.8" />
      <rect x="7.25" y="1.75" width="2.75" height="8.5" rx="0.8" />
    </svg>
  );
}

function resolveUpdateStageIndex(stage: string): number {
  switch (stage) {
    case "extracting":
    case "installing":
    case "done":
      return 2;
    case "downloading":
    case "paused":
      return 1;
    default:
      return 0;
  }
}

function UpdateMatrixProgress({
  activityKey,
  accent,
  fallbackMessage,
  paused = false,
  onTogglePause,
  onCancel,
}: {
  activityKey: string;
  accent: string;
  fallbackMessage?: string;
  paused?: boolean;
  onTogglePause?: () => void;
  onCancel?: () => void;
}) {
  const snap = useActivityProgress(activityKey);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (paused) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [paused]);

  const hasPct =
    snap !== null &&
    typeof snap.percent === "number" &&
    Number.isFinite(snap.percent);
  const pct = hasPct ? Math.max(2, Math.min(100, Math.round(snap!.percent!))) : null;
  const stageIdx = resolveUpdateStageIndex(snap?.stage ?? "checking");
  const detail = paused
    ? snap && snap.downloaded_bytes > 0 && snap.total_bytes && snap.total_bytes > 0
      ? `Paused · ${formatBytes(snap.downloaded_bytes)} / ${formatBytes(snap.total_bytes)}`
      : snap && snap.downloaded_bytes > 0
      ? `Paused · ${formatBytes(snap.downloaded_bytes)}`
      : "Paused"
    : snap
    ? formatActivityDetail(snap, nowMs)
    : fallbackMessage ?? "Connecting to GitHub Releases…";
  const elapsedLabel = snap ? formatElapsed(nowMs - snap.startedAtMs) : "0s";

  return (
    <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-recessed)]/70 px-4 py-3 space-y-2">
      {/* Compact ASCII stage breadcrumb + live percentage/elapsed + inline controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="font-mono-tech flex items-center gap-2">
          {UPDATE_STAGES.map((st, idx) => {
            const done = idx < stageIdx;
            const active = idx === stageIdx;
            return (
              <span key={st.id} className="inline-flex items-center gap-1.5">
                {idx > 0 && (
                  <span className="text-[var(--text-subtle)]/50">·</span>
                )}
                <span
                  className={cn(
                    "transition-colors duration-200",
                    active
                      ? "font-medium text-[var(--text-primary)]"
                      : done
                      ? "text-[var(--text-secondary)]"
                      : "text-[var(--text-subtle)]/65"
                  )}
                  style={active ? { color: accent } : undefined}
                >
                  {st.label}
                </span>
              </span>
            );
          })}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="font-mono-tech tabular-nums-ui text-[11.5px] font-medium text-[var(--text-primary)]">
            {pct !== null ? `${pct}%` : elapsedLabel}
          </span>
          {(onTogglePause || onCancel) && (
            <div className="ml-0.5 flex shrink-0 items-center gap-0.5 border-l border-white/[0.08] pl-1.5">
              {onTogglePause && (
                <button
                  type="button"
                  onClick={onTogglePause}
                  aria-label={paused ? "Resume" : "Pause"}
                  title={paused ? "Resume" : "Pause"}
                  className="btn-press inline-flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:bg-white/[0.08] hover:text-[var(--text-primary)]"
                >
                  {paused ? (
                    <Play className="h-2.5 w-2.5 translate-x-[0.5px] fill-current" />
                  ) : (
                    <PauseBarsIcon className="h-2.5 w-2.5" />
                  )}
                </button>
              )}
              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  aria-label="Cancel & clean up"
                  title="Cancel & clean up"
                  className="btn-press inline-flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Halcyon Aurora Tide ASCII/Dot-Matrix progress field */}
      <DotMatrixBar
        percent={pct ?? 0}
        color={accent}
        size="md"
        mode="matrix"
        indeterminate={pct === null}
        animated={!paused}
        ariaLabel={snap?.title ?? "Update progress"}
      />

      {/* Live monospace transfer telemetry */}
      <div className="font-mono-tech tabular-nums-ui flex items-center justify-between gap-3 text-[11px] text-[var(--text-muted)]">
        <span className="truncate">{detail}</span>
        {pct !== null && (
          <span className="shrink-0 text-[var(--text-subtle)]">{elapsedLabel}</span>
        )}
      </div>
    </div>
  );
}

type BotCardStatus = "update_available" | "up_to_date" | "error" | "not_installed";

const BOT_STATUS_ORDER: Record<BotCardStatus, number> = {
  update_available: 0,
  up_to_date: 1,
  error: 2,
  not_installed: 3,
};

function classifyBotStatus(bot: BotUpdateInfo): BotCardStatus {
  if (bot.error != null) return "error";
  if (bot.update_available) return "update_available";
  if (!bot.installed_version) return "not_installed";
  if (bot.latest_version) return "up_to_date";
  return "error";
}

interface UpdatesViewProps {
  updates: BotUpdateInfo[] | null;
  halcyonUpdate?: HalcyonUpdateInfo | null;
  checking: boolean;
  autoTranslate: boolean;
  botUpdateMethod: "silent" | "launcher";
  botUpdateMirror?: string;
  enabledGames?: GameId[];
  onCheckUpdates: () => void;
}

export function UpdatesView({
  updates,
  halcyonUpdate,
  checking,
  autoTranslate,
  botUpdateMethod,
  botUpdateMirror,
  enabledGames,
  onCheckUpdates,
}: UpdatesViewProps) {
  const [showOriginal, setShowOriginal] = useState<Record<string, boolean>>({});
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [showOtherBots, setShowOtherBots] = useState(false);
  const manualCheckPendingRef = useRef(false);
  const prevCheckingRef = useRef(checking);
  const {
    items: backgroundItems,
    botDeckStages: batchDeckStages,
    updatingAllBots: batchUpdating,
    updatingBotKeys,
    updatingHalcyon,
  } = useBackgroundDownloads();

  const activeBatchStage = batchDeckStages.find((s) => s.status === "active");
  const activeBatchItem = activeBatchStage
    ? backgroundItems.find((item) => item.key === activeBatchStage.id)
    : undefined;
  const batchPaused = Boolean(activeBatchItem?.paused);

  const enabledGameSet = useMemo(
    () => (enabledGames ? new Set<string>(enabledGames) : null),
    [enabledGames]
  );

  const { selectedBots, otherBots } = useMemo(() => {
    const all = updates ?? [];
    const sortBots = (list: BotUpdateInfo[]) =>
      [...list].sort((a, b) => {
        const diff =
          BOT_STATUS_ORDER[classifyBotStatus(a)] -
          BOT_STATUS_ORDER[classifyBotStatus(b)];
        if (diff !== 0) return diff;
        return a.bot_name.localeCompare(b.bot_name);
      });

    if (!enabledGameSet) {
      return { selectedBots: sortBots(all), otherBots: [] as BotUpdateInfo[] };
    }
    const sel: BotUpdateInfo[] = [];
    const oth: BotUpdateInfo[] = [];
    for (const bot of all) {
      if (enabledGameSet.has(bot.id)) {
        sel.push(bot);
      } else {
        oth.push(bot);
      }
    }
    return { selectedBots: sortBots(sel), otherBots: sortBots(oth) };
  }, [updates, enabledGameSet]);

  const selectedBotCounts = useMemo(() => {
    let updateAvailable = 0;
    let upToDate = 0;
    let error = 0;
    let notInstalled = 0;
    for (const bot of selectedBots) {
      const status = classifyBotStatus(bot);
      if (status === "update_available") updateAvailable += 1;
      else if (status === "up_to_date") upToDate += 1;
      else if (status === "error") error += 1;
      else notInstalled += 1;
    }
    return { updateAvailable, upToDate, error, notInstalled };
  }, [selectedBots]);

  const selectedNeedsUpdate = useMemo(
    () => selectedBots.filter((b) => classifyBotStatus(b) === "update_available"),
    [selectedBots]
  );

  useEffect(() => {
    const wasChecking = prevCheckingRef.current;
    prevCheckingRef.current = checking;

    if (!wasChecking || checking || !manualCheckPendingRef.current) return;
    manualCheckPendingRef.current = false;

    const appHasUpdate = Boolean(halcyonUpdate?.update_available);
    const botUpdateCount = updates ? selectedNeedsUpdate.length : 0;
    const botErrorCount = updates
      ? selectedBots.filter((b) => b.error != null).length
      : 0;
    const botsIncomplete =
      !updates || (selectedBots.length > 0 && botErrorCount > 0);
    const halcyonIncomplete = !halcyonUpdate || Boolean(halcyonUpdate.error);

    if (appHasUpdate || botUpdateCount > 0) {
      const parts: string[] = [];
      if (appHasUpdate) {
        parts.push(
          halcyonUpdate?.latest_version
            ? `Halcyon v${halcyonUpdate.latest_version}`
            : "Halcyon"
        );
      }
      if (botUpdateCount > 0) {
        parts.push(
          `${botUpdateCount} automation ${botUpdateCount === 1 ? "bot" : "bots"}`
        );
      }
      halcyonToast.info("Updates available", {
        category: "Updates",
        description: `${parts.join(" and ")} ${parts.length > 1 || botUpdateCount > 1 ? "are" : "is"} ready to install.`,
      });
    } else if (botsIncomplete || halcyonIncomplete) {
      halcyonToast.warning("Update check incomplete", {
        category: "Updates",
        description: !updates
          ? "Automation bot releases could not be checked. Check your connection or rate limit."
          : "GitHub Releases could not be reached for all targets. Check your connection or rate limit.",
      });
    } else {
      const versionTag = halcyonUpdate.current_version
        ? `Halcyon v${halcyonUpdate.current_version}`
        : "Halcyon";
      const description =
        selectedBots.length > 0
          ? `Checked ${versionTag} and ${selectedBots.length} automation ${selectedBots.length === 1 ? "bot" : "bots"} against GitHub Releases.`
          : `${versionTag} is up to date against GitHub Releases.`;
      halcyonToast.success("Everything is up to date", {
        category: "Updates",
        description,
      });
    }
  }, [checking, updates, halcyonUpdate, selectedBots, selectedNeedsUpdate]);

  const handleManualCheckUpdates = () => {
    if (checking || batchUpdating) return;
    manualCheckPendingRef.current = true;
    onCheckUpdates();
  };

  const handleUpdateAllBots = () => {
    if (batchUpdating || selectedNeedsUpdate.length === 0) return;
    void runBatchBotUpdateBackground({
      targets: selectedNeedsUpdate,
      method: botUpdateMethod,
      mirror: botUpdateMirror,
      onComplete: onCheckUpdates,
    });
  };

  const toggleOriginal = (id: string) => {
    setShowOriginal((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const isExpanded = (bot: BotUpdateInfo) => Boolean(expandedCards[bot.id]);

  const toggleExpand = (bot: BotUpdateInfo) => {
    const current = isExpanded(bot);
    setExpandedCards((prev) => ({ ...prev, [bot.id]: !current }));
  };

  const handleOpenRelease = useCallback(async (url: string) => {
    try {
      if (isTauriEnv()) {
        await openUrl(url);
      } else {
        window.open(url, "_blank", "noopener,noreferrer");
      }
    } catch {
      try {
        window.open(url, "_blank", "noopener,noreferrer");
      } catch {
        halcyonToast.error("Could not open release page", {
          category: "Updates",
          description: "Unable to launch your browser for this release link.",
        });
      }
    }
  }, []);

  const handleInstallHalcyonUpdate = () => {
    if (updatingHalcyon) return;
    void runHalcyonUpdateBackground();
  };

  const handleRunUpdater = (bot: BotUpdateInfo) => {
    if (updatingBotKeys.has(bot.id)) return;
    void runBotUpdateBackground({
      bot,
      method: botUpdateMethod,
      mirror: botUpdateMirror,
      onComplete: onCheckUpdates,
    });
  };

  const totalReadyUpdates =
    (halcyonUpdate?.update_available ? 1 : 0) + selectedNeedsUpdate.length;
  const summaryStatus: "checking" | "updates" | "attention" | "up_to_date" | "unchecked" =
    checking
      ? "checking"
      : totalReadyUpdates > 0
      ? "updates"
      : !halcyonUpdate && !updates
      ? "unchecked"
      : !halcyonUpdate ||
        Boolean(halcyonUpdate.error) ||
        !updates ||
        selectedBotCounts.error > 0
      ? "attention"
      : "up_to_date";

  const renderBotCard = (bot: BotUpdateInfo) => {
    const accent = bot.id in GAMES ? GAMES[bot.id as GameId].accent : "#8b8b99";
    const status = classifyBotStatus(bot);
    const expanded = isExpanded(bot);
    const useOriginal = showOriginal[bot.id] ?? !autoTranslate;
    const isUpdatingThisBot = updatingBotKeys.has(bot.id) && !batchUpdating;
    const botItem = backgroundItems.find((item) => item.key === bot.id);
    const botPaused = Boolean(botItem?.paused);
    const hasNotes = Boolean(bot.notes_en || bot.notes);
    const canInstallOrUpdate =
      status === "update_available" || status === "not_installed";

    return (
      <div
        key={bot.id}
        className={cn(
          "surface-card rounded-xl overflow-hidden flex flex-col justify-between transition-colors",
          status === "update_available" && "border-[#d6b46a]/35",
          status === "error" && "border-[#d6b46a]/20",
          (expanded || isUpdatingThisBot) && "md:col-span-2"
        )}
      >
        <div className="flex flex-1 flex-col justify-between gap-2.5 p-3.5">
          {/* Top identity + truthful status pill */}
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: accent }}
                />
                <span className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
                  {bot.bot_name}
                </span>
                <span className="text-[11.5px] text-[var(--text-subtle)] truncate">
                  {bot.game_name}
                </span>
              </div>

              <div className="shrink-0">
                {status === "update_available" ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#d6b46a]/30 bg-[#d6b46a]/12 px-2 py-0.5 text-[10.5px] font-medium text-[#e5bf6a]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#e5bf6a]" />
                    <span>Update available</span>
                  </span>
                ) : status === "up_to_date" ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#7fd19c]/25 bg-[#7fd19c]/10 px-2 py-0.5 text-[10.5px] font-medium text-[var(--tone-success)]">
                    <CheckCircle2 className="h-2.5 w-2.5" />
                    <span>Up to date</span>
                  </span>
                ) : status === "error" ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#d6b46a]/25 bg-[#d6b46a]/10 px-2 py-0.5 text-[10.5px] font-medium text-[#e5bf6a]">
                    <AlertCircle className="h-2.5 w-2.5" />
                    <span>Check failed</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-glyph-well)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-subtle)]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--text-subtle)]/70" />
                    <span>Not installed</span>
                  </span>
                )}
              </div>
            </div>

            {/* Version + release date metadata */}
            <div className="font-mono-tech tabular-nums-ui flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[var(--text-muted)]">
              {status === "update_available" &&
              bot.installed_version &&
              bot.latest_version ? (
                <span className="inline-flex items-center gap-1.5">
                  <span>{bot.installed_version}</span>
                  <span className="text-[var(--text-subtle)]">→</span>
                  <span className="font-medium text-[#e5bf6a]">
                    {bot.latest_version}
                  </span>
                </span>
              ) : bot.installed_version ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="text-[var(--text-primary)]">
                    {bot.installed_version}
                  </span>
                  {bot.latest_version &&
                    bot.latest_version !== bot.installed_version && (
                      <span className="text-[var(--text-subtle)]">
                        · Latest {bot.latest_version}
                      </span>
                    )}
                </span>
              ) : bot.latest_version ? (
                <span>Latest {bot.latest_version}</span>
              ) : (
                <span className="text-[var(--text-subtle)]">
                  Latest version unavailable
                </span>
              )}
              {bot.published_at && (
                <span className="text-[var(--text-subtle)]">
                  · {formatClockTime(bot.published_at)}
                </span>
              )}
            </div>

            {bot.error && (
              <div
                className="text-[11.5px] text-[#e5bf6a]/90 truncate"
                title={bot.error}
              >
                {bot.error}
              </div>
            )}
          </div>

          {/* Crisp per-bot actions */}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {canInstallOrUpdate && (
              <motion.button
                type="button"
                disabled={updatingBotKeys.has(bot.id)}
                whileTap={updatingBotKeys.has(bot.id) ? undefined : { scale: 0.97 }}
                transition={snappySpring}
                onClick={() => handleRunUpdater(bot)}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium transition-colors disabled:opacity-60",
                  status === "update_available"
                    ? "btn-tactile bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
                    : "btn-press border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
                )}
              >
                {updatingBotKeys.has(bot.id) ? (
                  <>
                    <PixelLoader
                      variant="downloading"
                      size={12}
                      color="currentColor"
                      paused={botPaused}
                    />
                    <span>
                      {botPaused
                        ? "Paused"
                        : status === "not_installed"
                        ? "Installing…"
                        : "Updating…"}
                    </span>
                  </>
                ) : (
                  <>
                    <Download className="h-3 w-3" />
                    <span>{status === "not_installed" ? "Install" : "Update"}</span>
                  </>
                )}
              </motion.button>
            )}

            {hasNotes && (
              <button
                type="button"
                onClick={() => toggleExpand(bot)}
                aria-expanded={expanded}
                className="btn-press inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <ChevronDown
                  className={cn(
                    "h-3 w-3 text-[var(--text-subtle)] transition-transform duration-150",
                    expanded ? "" : "-rotate-90"
                  )}
                />
                <span>Release notes</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleOpenRelease(bot.release_url)}
              className="btn-press inline-flex h-7 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <span>Release</span>
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>
        </div>

        <AnimatePresence initial={false}>
          {isUpdatingThisBot && (
            <motion.div
              key="bot-update-progress"
              variants={collapseRevealVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="overflow-hidden !mt-0"
            >
              <UpdateMatrixProgress
                activityKey={bot.id}
                accent={accent}
                fallbackMessage={`Fetching ${bot.bot_name} release from GitHub…`}
                paused={botPaused}
                onTogglePause={() => {
                  const target = botItem ?? { source: "bot" as const, key: bot.id };
                  void (botPaused
                    ? resumeBackgroundDownload(target)
                    : pauseBackgroundDownload(target));
                }}
                onCancel={() => {
                  const target = botItem ?? { source: "bot" as const, key: bot.id };
                  void cancelBackgroundDownload(target);
                }}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {hasNotes && (
          <div className="collapsible-grid" data-open={expanded}>
            <div>
              <div className="border-t border-[var(--border-subtle)] px-3.5 pb-3.5 pt-3">
                {bot.notes_en && bot.notes && (
                  <div className="mb-1.5 flex items-center justify-between text-[11px] text-[var(--text-subtle)]">
                    <span className="inline-flex items-center gap-1.5">
                      <Languages className="h-3 w-3" />
                      <span>
                        {useOriginal
                          ? "Original release notes"
                          : "Auto-translated to English"}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleOriginal(bot.id)}
                      className="btn-press text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-2"
                    >
                      {useOriginal ? "Show English" : "Show original"}
                    </button>
                  </div>
                )}
                <ReleaseNotesBody
                  text={(useOriginal ? bot.notes : bot.notes_en ?? bot.notes) ?? ""}
                  accent={accent}
                  onOpenUrl={handleOpenRelease}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto px-7 py-6 animate-panel-enter">
      <div className="max-w-[900px]">
        {/* Header & compact status summary */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[22px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
                Updates
              </h1>
              <span
                className={cn(
                  "status-pill-subtle tabular-nums-ui",
                  summaryStatus === "updates"
                    ? "border-[#d6b46a]/30 bg-[#d6b46a]/12 text-[#e5bf6a]"
                    : summaryStatus === "up_to_date"
                    ? "border-[#7fd19c]/25 bg-[#7fd19c]/10 text-[var(--tone-success)]"
                    : summaryStatus === "attention"
                    ? "border-[#d6b46a]/25 bg-[#d6b46a]/10 text-[#e5bf6a]"
                    : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                )}
              >
                {summaryStatus === "checking" ? (
                  <>
                    <PixelLoader variant="verifying" size={10} color="currentColor" />
                    <span>Checking releases…</span>
                  </>
                ) : summaryStatus === "updates" ? (
                  <>
                    <span className="h-1.5 w-1.5 rounded-full bg-[#e5bf6a]" />
                    <span>
                      {totalReadyUpdates}{" "}
                      {totalReadyUpdates === 1 ? "update" : "updates"} ready
                    </span>
                  </>
                ) : summaryStatus === "up_to_date" ? (
                  <>
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-success)]" />
                    <span>Everything up to date</span>
                  </>
                ) : summaryStatus === "attention" ? (
                  <>
                    <AlertCircle className="h-3 w-3" />
                    <span>Check incomplete</span>
                  </>
                ) : (
                  <>
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--text-subtle)]" />
                    <span>Not checked</span>
                  </>
                )}
              </span>
            </div>
            <p className="mt-1 text-[13px] text-[var(--text-muted)]">
              Track Halcyon, game clients, and automation bots for your selected games.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {botUpdateMethod === "silent" && selectedNeedsUpdate.length >= 2 && (
              <motion.button
                type="button"
                disabled={batchUpdating || checking}
                whileTap={batchUpdating || checking ? undefined : { scale: 0.97 }}
                transition={snappySpring}
                onClick={handleUpdateAllBots}
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#d6b46a]/35 bg-[#d6b46a]/12 px-3.5 text-[12.5px] font-medium text-[#e5bf6a] transition-colors hover:bg-[#d6b46a]/18 disabled:opacity-50"
              >
                {batchUpdating ? (
                  <>
                    <PixelLoader
                      variant="downloading"
                      size={13}
                      color="#e5bf6a"
                      paused={batchPaused}
                    />
                    <span>{batchPaused ? "Paused" : "Updating all…"}</span>
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    <span className="tabular-nums-ui">
                      Update all ({selectedNeedsUpdate.length})
                    </span>
                  </>
                )}
              </motion.button>
            )}
            <motion.button
              type="button"
              disabled={checking || batchUpdating}
              whileTap={checking || batchUpdating ? undefined : { scale: 0.97 }}
              transition={snappySpring}
              onClick={handleManualCheckUpdates}
              className="btn-tactile inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[13px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-50"
            >
              {checking ? (
                <>
                  <PixelLoader variant="verifying" size={13} color="currentColor" />
                  <span>Checking…</span>
                </>
              ) : (
                <>
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Check all</span>
                </>
              )}
            </motion.button>
          </div>
        </div>

        {/* Batch Update 3D Deployment Deck */}
        {batchDeckStages.length > 0 && (
          <div className="mt-5 space-y-1.5">
            <SetupDeckCard
              stages={batchDeckStages}
              className="max-w-none"
              paused={batchPaused}
              onTogglePause={
                batchUpdating && activeBatchStage
                  ? () => {
                      const target = activeBatchItem ?? {
                        source: "bot" as const,
                        key: activeBatchStage.id,
                      };
                      void (batchPaused
                        ? resumeBackgroundDownload(target)
                        : pauseBackgroundDownload(target));
                    }
                  : undefined
              }
              onCancel={
                batchUpdating && activeBatchStage
                  ? () => {
                      const target = activeBatchItem ?? {
                        source: "bot" as const,
                        key: activeBatchStage.id,
                      };
                      void cancelBackgroundDownload(target);
                    }
                  : undefined
              }
            />
            {!batchUpdating && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={dismissCompletedBotDeck}
                  className="btn-press text-[11px] text-[var(--text-subtle)] transition-colors hover:text-[var(--text-secondary)]"
                >
                  Dismiss update deck
                </button>
              </div>
            )}
          </div>
        )}

        {/* Hero Halcyon Release Card */}
        {(() => {
          const installedVersion = halcyonUpdate?.current_version ?? null;
          const latestVersion = halcyonUpdate?.latest_version ?? null;
          const hasHalcyonNotes = Boolean(halcyonUpdate?.release_notes);
          const hasHalcyonDetails = Boolean(
            halcyonUpdate?.release_notes || halcyonUpdate?.error
          );
          const halcyonExpanded =
            "__halcyon__" in expandedCards
              ? expandedCards["__halcyon__"]
              : false;
          const halcyonItem = backgroundItems.find(
            (item) => item.key === "halcyon:self-update"
          );
          const halcyonPaused = Boolean(halcyonItem?.paused);
          const toggleHalcyonExpand = () =>
            setExpandedCards((prev) => ({
              ...prev,
              __halcyon__: !halcyonExpanded,
            }));

          return (
            <section
              className={cn(
                "surface-card surface-dot-grid relative mt-5 rounded-xl overflow-hidden",
                halcyonUpdate?.update_available && "border-[#d6b46a]/35"
              )}
            >
              <div
                aria-hidden="true"
                className="chrome-dither pointer-events-none absolute right-0 top-0 h-28 w-56 max-w-[55%] opacity-[0.26]"
                style={{
                  maskImage:
                    "radial-gradient(ellipse 86% 84% at 100% 0%, black 0%, rgba(0,0,0,0.45) 45%, transparent 78%)",
                  WebkitMaskImage:
                    "radial-gradient(ellipse 86% 84% at 100% 0%, black 0%, rgba(0,0,0,0.45) 45%, transparent 78%)",
                }}
              />
              <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 px-4 py-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-icon-well)]">
                    <HalcyonLogo size={28} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-brand text-[15px] font-semibold text-[var(--text-primary)]">
                        Halcyon
                      </span>
                      <span className="text-[12px] text-[var(--text-subtle)]">
                        Desktop hub
                      </span>
                      {checking ? (
                        <span className="status-pill-subtle bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                          <PixelLoader
                            variant="verifying"
                            size={10}
                            color="currentColor"
                          />
                          <span>Checking...</span>
                        </span>
                      ) : !halcyonUpdate ? (
                        <span className="status-pill-subtle bg-[var(--bg-elevated)] text-[var(--text-muted)]">
                          <span className="h-1.5 w-1.5 rounded-full bg-[var(--text-subtle)]" />
                          <span>Not checked</span>
                        </span>
                      ) : halcyonUpdate.error ? (
                        <span className="status-pill-subtle border-[#d6b46a]/25 bg-[#d6b46a]/10 text-[#e5bf6a]">
                          <AlertCircle className="h-3 w-3" />
                          <span>
                            {halcyonUpdate.error.toLowerCase().includes("rate limit")
                              ? "Rate limited"
                              : "Offline"}
                          </span>
                        </span>
                      ) : halcyonUpdate.update_available ? (
                        <span className="status-pill-subtle border-[#d6b46a]/35 bg-[#d6b46a]/12 text-[#e5bf6a]">
                          <span className="h-1.5 w-1.5 rounded-full bg-[#e5bf6a]" />
                          <span>Update available</span>
                        </span>
                      ) : (
                        <span className="status-pill-subtle border-[#7fd19c]/25 bg-[#7fd19c]/10 text-[var(--tone-success)]">
                          <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-success)]" />
                          <span>Up to date</span>
                        </span>
                      )}
                    </div>

                    <div className="font-mono-tech tabular-nums-ui mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px]">
                      {halcyonUpdate?.update_available &&
                      installedVersion &&
                      latestVersion ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="text-[var(--text-muted)]">
                            v{installedVersion}
                          </span>
                          <span className="text-[var(--text-subtle)]">→</span>
                          <span className="font-medium text-[#e5bf6a]">
                            v{latestVersion}
                          </span>
                        </span>
                      ) : (
                        <>
                          <span className="text-[var(--text-muted)]">
                            Installed:{" "}
                            <span className="text-[var(--text-primary)]">
                              {installedVersion ? `v${installedVersion}` : "—"}
                            </span>
                          </span>
                          <span className="text-[var(--text-muted)]">
                            Latest:{" "}
                            <span className="text-[var(--text-primary)]">
                              {latestVersion ? `v${latestVersion}` : "—"}
                            </span>
                          </span>
                        </>
                      )}
                      {halcyonUpdate?.published_at && (
                        <span className="text-[var(--text-subtle)]">
                          · {formatClockTime(halcyonUpdate.published_at)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {halcyonUpdate?.update_available && (
                    <motion.button
                      type="button"
                      disabled={updatingHalcyon}
                      whileTap={updatingHalcyon ? undefined : { scale: 0.97 }}
                      transition={snappySpring}
                      onClick={handleInstallHalcyonUpdate}
                      className="btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-60"
                    >
                      {updatingHalcyon ? (
                        <>
                          <PixelLoader
                            variant="downloading"
                            size={13}
                            color="currentColor"
                            paused={halcyonPaused}
                          />
                          <span>{halcyonPaused ? "Paused" : "Updating…"}</span>
                        </>
                      ) : (
                        <>
                          <Download className="h-3 w-3" />
                          <span>Update now</span>
                        </>
                      )}
                    </motion.button>
                  )}

                  {hasHalcyonDetails && (
                    <button
                      type="button"
                      onClick={toggleHalcyonExpand}
                      aria-expanded={halcyonExpanded}
                      className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                    >
                      <ChevronDown
                        className={cn(
                          "h-3 w-3 text-[var(--text-subtle)] transition-transform duration-150",
                          halcyonExpanded ? "" : "-rotate-90"
                        )}
                      />
                      <span>{hasHalcyonNotes ? "Release notes" : "Details"}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      handleOpenRelease(halcyonUpdate?.release_url ?? HALCYON_GITHUB_URL)
                    }
                    className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  >
                    <span>Release</span>
                    <ExternalLink className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <AnimatePresence initial={false}>
                {updatingHalcyon && (
                  <motion.div
                    key="halcyon-update-progress"
                    variants={collapseRevealVariants}
                    initial="initial"
                    animate="animate"
                    exit="exit"
                    className="overflow-hidden !mt-0"
                  >
                    <UpdateMatrixProgress
                      activityKey="halcyon:self-update"
                      accent="#d6b46a"
                      fallbackMessage="Fetching latest Halcyon release from GitHub…"
                      paused={halcyonPaused}
                      onTogglePause={() => {
                        const target = halcyonItem ?? {
                          source: "halcyon" as const,
                          key: "halcyon:self-update",
                        };
                        void (halcyonPaused
                          ? resumeBackgroundDownload(target)
                          : pauseBackgroundDownload(target));
                      }}
                      onCancel={() => {
                        const target = halcyonItem ?? {
                          source: "halcyon" as const,
                          key: "halcyon:self-update",
                        };
                        void cancelBackgroundDownload(target);
                      }}
                    />
                  </motion.div>
                )}
              </AnimatePresence>

              {hasHalcyonDetails && (
                <div className="collapsible-grid" data-open={halcyonExpanded}>
                  <div>
                    <div className="border-t border-[var(--border-subtle)] px-4 pb-4 pt-3">
                      {halcyonUpdate?.error && (
                        <div className="mb-2 text-[12px] text-[#e5bf6a]">
                          {halcyonUpdate.error}
                        </div>
                      )}
                      {halcyonUpdate?.release_notes && (
                        <ReleaseNotesBody
                          text={halcyonUpdate.release_notes}
                          accent="#d6b46a"
                          onOpenUrl={handleOpenRelease}
                        />
                      )}
                    </div>
                  </div>
                </div>
              )}
            </section>
          );
        })()}

        {/* Game Clients */}
        <GameClientsUpdatesSection enabledGames={enabledGames} />

        {/* Automation Bots */}
        <section className="mt-6 pb-6">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[13.5px] font-medium text-[var(--text-primary)]">
                Automation Bots
              </h2>
              <p className="text-[11.5px] text-[var(--text-muted)]">
                GitHub release checks and one-click updates for your selected games.
              </p>
            </div>

            {updates && selectedBots.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums-ui">
                {selectedBotCounts.updateAvailable > 0 && (
                  <span className="status-pill-subtle border-[#d6b46a]/30 bg-[#d6b46a]/12 text-[#e5bf6a]">
                    {selectedBotCounts.updateAvailable}{" "}
                    {selectedBotCounts.updateAvailable === 1 ? "update" : "updates"}
                  </span>
                )}
                {selectedBotCounts.upToDate > 0 && (
                  <span className="status-pill-subtle border-[#7fd19c]/25 bg-[#7fd19c]/10 text-[var(--tone-success)]">
                    {selectedBotCounts.upToDate} up to date
                  </span>
                )}
                {selectedBotCounts.error > 0 && (
                  <span className="status-pill-subtle border-[#d6b46a]/25 bg-[#d6b46a]/10 text-[#e5bf6a]">
                    {selectedBotCounts.error} failed
                  </span>
                )}
                {selectedBotCounts.notInstalled > 0 && (
                  <span className="status-pill-subtle bg-[var(--bg-elevated)] text-[var(--text-subtle)]">
                    {selectedBotCounts.notInstalled} not installed
                  </span>
                )}
              </div>
            )}
          </div>

          {checking && !updates ? (
            <div className="space-y-3">
              <div className="surface-card surface-dot-grid flex items-center gap-2.5 rounded-xl px-4 py-3 text-[12px] text-[var(--text-muted)]">
                <PixelLoader variant="verifying" size={14} color="#d6b46a" />
                <span>Checking GitHub Releases for automation bots…</span>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {[0, 1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="surface-card rounded-xl p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="skeleton-box h-3.5 w-32 rounded" />
                      <div className="skeleton-box h-5 w-20 rounded-full" />
                    </div>
                    <div className="skeleton-box h-3 w-44 rounded" />
                    <div className="flex items-center gap-2 pt-0.5">
                      <div className="skeleton-box h-7 w-20 rounded-lg" />
                      <div className="skeleton-box h-7 w-16 rounded-lg" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : !updates ? (
            <div className="surface-card surface-dot-grid rounded-xl px-5 py-8 text-center text-[12.5px] text-[var(--text-muted)]">
              Click <strong className="text-[var(--text-primary)]">Check all</strong> to compare your installed automation bots with GitHub Releases.
            </div>
          ) : selectedBots.length === 0 ? (
            <div className="surface-card rounded-xl px-5 py-7 text-center text-[12.5px] text-[var(--text-muted)]">
              {enabledGames && enabledGames.length === 0
                ? "No games are currently enabled in your sidebar. Turn on games in Settings → Games & Paths to track automation bots here."
                : "No automation bots are available for your currently selected sidebar games."}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {selectedBots.map(renderBotCard)}
            </div>
          )}

          {updates && otherBots.length > 0 && (
            <div className="mt-4">
              <button
                type="button"
                onClick={() => setShowOtherBots((prev) => !prev)}
                aria-expanded={showOtherBots}
                className="btn-press inline-flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/70 px-3 py-1.5 text-[12px] text-[var(--text-muted)] transition-colors hover:border-[var(--border-hairline)] hover:text-[var(--text-secondary)]"
              >
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 transition-transform duration-150",
                    showOtherBots ? "" : "-rotate-90"
                  )}
                />
                <span>
                  {showOtherBots
                    ? `Hide ${otherBots.length} other ${otherBots.length === 1 ? "game" : "games"} not in your sidebar`
                    : `Show ${otherBots.length} other ${otherBots.length === 1 ? "game" : "games"} not in your sidebar`}
                </span>
              </button>

              <div className="collapsible-grid" data-open={showOtherBots}>
                <div>
                  <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                    {otherBots.map(renderBotCard)}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
