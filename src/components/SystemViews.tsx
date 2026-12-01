import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  Search,
  Terminal,
  CheckCircle2,
  XCircle,
  RefreshCw,
  ExternalLink,
  Clock,
  AlertCircle,
  Languages,
  ChevronDown,
  Download,
} from "./icons";
import { ThinkingOrb } from "./ThinkingOrb";
import { HalcyonLogo } from "./HalcyonLogo";
import { DitherTexture } from "./DitherTexture";
import { DotMatrixBar } from "./DotMatrixBar";
import {
  SetupDeckCard,
  formatClockTimestamp,
  type SetupDeckStage,
} from "./SetupDeckCard";
import { RollingCounter } from "./OverviewWidgets";
import { SegmentedControl } from "./SegmentedControl";
import {
  formatActivityDetail,
  formatBytes,
  formatElapsed,
  formatSpeed,
  runTrackedActivity,
  useActivityProgress,
} from "../lib/activityToast";
import { useLiveSecondClock } from "../lib/liveStores";
import {
  installHalcyonUpdate,
  isTauriEnv,
  launchBotUpdater,
  onActivityProgress,
  readScreenshotBase64,
  setSchedule,
  type ActivityProgressEvent,
  type BotUpdateInfo,
  type HalcyonUpdateInfo,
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
import { toast } from "sonner";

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
    readScreenshotBase64(entry.path)
      .then((d) => {
        if (active) setSrc(d);
      })
      .catch(() => {});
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
      className="btn-press surface-card card-interactive group flex w-full flex-col overflow-hidden rounded-xl text-left"
    >
      {/* Clean unobstructed screenshot frame */}
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-[var(--bg-sidebar)]">
        {src ? (
          <img
            src={src}
            alt={`${gameName} ${entry.timestamp_label}`}
            className="h-full w-full object-cover opacity-95 transition-[opacity,transform] duration-200 group-hover:opacity-100 group-hover:scale-[1.015]"
          />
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
      const hasSuccess =
        run.exit_code === 0 &&
        (run.results.length === 0 ||
          run.results.some((r) => r.status === "success"));

      if (ts && !Number.isNaN(ts.getTime())) {
        if (hasSuccess) {
          const key = `${ts.getFullYear()}-${String(ts.getMonth() + 1).padStart(
            2,
            "0"
          )}-${String(ts.getDate()).padStart(2, "0")}`;
          successDays.add(key);
        }
        if (ts.getTime() >= sevenDaysAgo) {
          recentTotal += 1;
          if (hasSuccess) recentPassed += 1;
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
        <div className="mt-4 surface-card rounded-xl grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)] overflow-hidden">
          <div className="px-4 py-3">
            <div className="text-[11px] text-[var(--text-subtle)]">Daily streak</div>
            <div className="tabular-nums-ui mt-0.5 text-[16px] font-semibold text-[var(--text-primary)]">
              {stats.streak} {stats.streak === 1 ? "day" : "days"}
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-[11px] text-[var(--text-subtle)]">7-day pass rate</div>
            <div
              className={cn(
                "tabular-nums-ui mt-0.5 text-[16px] font-semibold",
                stats.passRate === null
                  ? "text-[var(--text-muted)]"
                  : stats.passRate >= 85
                  ? "text-[#82be90]"
                  : "text-[#d6b46a]"
              )}
            >
              {stats.passRate !== null ? `${stats.passRate}%` : "—"}
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-[11px] text-[var(--text-subtle)]">Avg run duration</div>
            <div className="tabular-nums-ui mt-0.5 text-[16px] font-semibold text-[var(--text-primary)]">
              {stats.avgDuration > 0 ? formatDuration(stats.avgDuration) : "—"}
            </div>
          </div>
          <div className="px-4 py-3">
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
            <div className="relative overflow-hidden px-4 py-12 text-center bg-[var(--bg-sidebar)]">
              <DitherTexture
                variant="sidebar"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full opacity-70"
              />
              <pre
                aria-hidden="true"
                className="font-mono-tech relative z-10 m-0 select-none text-[10px] leading-[1.35] text-[var(--text-subtle)] opacity-75"
              >
{`      ·  .   ✦   .  ·
   ┄┄┄┄╱───────────╲┄┄┄┄
      │  0 records  │
      ╲─────────────╱`}
              </pre>
              <p className="relative z-10 mt-3 text-[13px] font-medium text-[var(--text-secondary)]">
                No matching runs found
              </p>
              <p className="relative z-10 mt-0.5 text-[11.5px] text-[var(--text-subtle)]">
                Completed dailies and visual routines will log here automatically.
              </p>
            </div>
          ) : (
            visibleRuns.map((run, idx) => {
              const totalSec = run.results.reduce(
                (acc, r) => acc + (r.duration_sec ?? 0),
                0
              );
              const passed = run.results.filter(
                (r) => r.status === "success"
              ).length;
              const total = run.results.length;
              const allOk = run.exit_code === 0 && passed === total;

              return (
                <div
                  key={`${run.timestamp ?? idx}-${idx}`}
                  className="row-interactive flex items-center justify-between gap-4 px-4 py-2.5 text-[12.5px]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {allOk ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#82be90]" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 shrink-0 text-[#d6b46a]" />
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

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="flex items-center gap-3.5 text-[11.5px] text-[var(--text-muted)]">
                      <span className="tabular-nums-ui">{formatDuration(totalSec)}</span>
                      <span className="font-mono-tech text-[11px] text-[var(--text-subtle)]">
                        {formatClockTime(run.timestamp)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onViewRunLog(run)}
                      className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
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
            <div className="relative overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-4 py-12 text-center">
              <DitherTexture
                variant="sidebar"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full opacity-70"
              />
              <pre
                aria-hidden="true"
                className="font-mono-tech relative z-10 m-0 select-none text-[10px] leading-[1.35] text-[var(--text-subtle)] opacity-75"
              >
{`     ┌─────── ✦ ───────┐
     │   ·  ∘   ∘  ·   │
     │   no captures   │
     └─────────────────┘`}
              </pre>
              <p className="relative z-10 mt-3 text-[13px] font-medium text-[var(--text-secondary)]">
                No matching completion captures
              </p>
              <p className="relative z-10 mt-0.5 text-[11.5px] text-[var(--text-subtle)]">
                End-of-run screenshots appear here after bots finish.
              </p>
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

type ServerRegion = "asia" | "europe" | "america";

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
  // HoYoverse (Genshin, HSR, ZZZ), Endfield & Wuthering Waves: 04:00 in selected region server time
  const offset = REGION_OFFSET_HOURS[region].utcOffset;
  return {
    ...computeNextResetAtUtcHour(4 - offset, now),
    serverClock: "04:00 Server",
  };
}

interface ScheduleViewProps {
  schedule: ScheduleInfo | null;
  onScheduleUpdated: (next: ScheduleInfo) => void;
}

export function ScheduleView({
  schedule,
  onScheduleUpdated,
}: ScheduleViewProps) {
  const [region, setRegion] = useState<ServerRegion>(() => {
    const saved = localStorage.getItem("halcyon.region.v1");
    if (saved === "asia" || saved === "europe" || saved === "america") return saved;
    return "asia";
  });
  const nowMs = useLiveSecondClock(true);
  const now = useMemo(() => new Date(nowMs), [nowMs]);
  const [mode, setMode] = useState<"daily" | "logon" | "manual">(
    schedule?.mode ?? "daily"
  );
  const [time, setTime] = useState(schedule?.time ?? "04:00");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (schedule) {
      setMode(schedule.mode);
      if (schedule.time) setTime(schedule.time);
    }
  }, [schedule]);

  const handleRegionChange = (next: ServerRegion) => {
    setRegion(next);
    localStorage.setItem("halcyon.region.v1", next);
  };

  const regionResetInfo = computeNextResetAtUtcHour(
    4 - REGION_OFFSET_HOURS[region].utcOffset,
    now
  );

  const handleSave = async () => {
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
        <section className="relative mt-6 overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] p-5">
          <DitherTexture
            variant="sidebar"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full opacity-75"
          />
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                  Daily server resets
                </h2>
                <span className="font-mono-tech rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-subtle)]">
                  04:00 server
                </span>
              </div>
              <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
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
              <span className="rounded-full bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)]">
                {schedule.state}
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

          {mode === "daily" && (
            <div className="mt-3 flex items-center justify-between rounded-lg bg-[var(--bg-sidebar)] px-3.5 py-2">
              <span className="text-[12.5px] text-[var(--text-secondary)]">
                Daily start time
              </span>
              <input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="tabular-nums-ui rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[12.5px] text-[var(--text-primary)] outline-none"
              />
            </div>
          )}

          <div className="mt-4 flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="btn-press btn-tactile inline-flex h-8 items-center rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
            >
              {saving ? "Saving..." : "Save schedule"}
            </button>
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

function resolveUpdateStageIndex(stage: string): number {
  switch (stage) {
    case "extracting":
    case "installing":
    case "done":
      return 2;
    case "downloading":
      return 1;
    default:
      return 0;
  }
}

function UpdateMatrixProgress({
  activityKey,
  accent,
  fallbackMessage,
}: {
  activityKey: string;
  accent: string;
  fallbackMessage?: string;
}) {
  const snap = useActivityProgress(activityKey);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  const hasPct =
    snap !== null &&
    typeof snap.percent === "number" &&
    Number.isFinite(snap.percent);
  const pct = hasPct ? Math.max(2, Math.min(100, Math.round(snap!.percent!))) : null;
  const stageIdx = resolveUpdateStageIndex(snap?.stage ?? "checking");
  const detail = snap
    ? formatActivityDetail(snap, nowMs)
    : fallbackMessage ?? "Connecting to GitHub Releases…";
  const elapsedLabel = snap ? formatElapsed(nowMs - snap.startedAtMs) : "0s";

  return (
    <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-recessed)]/70 px-4 py-3 space-y-2">
      {/* Compact ASCII stage breadcrumb + live percentage/elapsed */}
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
        <span className="font-mono-tech tabular-nums-ui text-[11.5px] font-medium text-[var(--text-primary)]">
          {pct !== null ? `${pct}%` : elapsedLabel}
        </span>
      </div>

      {/* Halcyon Aurora Tide ASCII/Dot-Matrix progress field */}
      <DotMatrixBar
        percent={pct ?? 0}
        color={accent}
        size="md"
        mode="matrix"
        indeterminate={pct === null}
        animated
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

interface UpdatesViewProps {
  updates: BotUpdateInfo[] | null;
  halcyonUpdate?: HalcyonUpdateInfo | null;
  checking: boolean;
  autoTranslate: boolean;
  botUpdateMethod: "silent" | "launcher";
  botUpdateMirror?: string;
  onCheckUpdates: () => void;
}

export function UpdatesView({
  updates,
  halcyonUpdate,
  checking,
  autoTranslate,
  botUpdateMethod,
  botUpdateMirror,
  onCheckUpdates,
}: UpdatesViewProps) {
  const [showOriginal, setShowOriginal] = useState<Record<string, boolean>>({});
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [updatingBot, setUpdatingBot] = useState<Record<string, boolean>>({});
  const [updatingHalcyon, setUpdatingHalcyon] = useState(false);
  const [batchUpdating, setBatchUpdating] = useState(false);
  const [batchDeckStages, setBatchDeckStages] = useState<SetupDeckStage[]>([]);

  const formatUpdateTelemetry = (ev: ActivityProgressEvent): string => {
    if (ev.downloaded_bytes > 0 && ev.total_bytes && ev.total_bytes > 0) {
      const spd = formatSpeed(ev.speed_bps);
      return `${ev.stage === "extracting" ? "Extracting" : "Downloading"} · ${formatBytes(
        ev.downloaded_bytes
      )} / ${formatBytes(ev.total_bytes)}${spd ? ` · ${spd}` : ""}`;
    }
    if (ev.downloaded_bytes > 0) {
      const spd = formatSpeed(ev.speed_bps);
      return `Downloading · ${formatBytes(ev.downloaded_bytes)}${spd ? ` · ${spd}` : ""}`;
    }
    return ev.message || "Updating…";
  };

  const handleUpdateAllBots = async () => {
    if (batchUpdating || needsUpdate.length === 0) return;
    const targets = [...needsUpdate];
    setBatchUpdating(true);

    const startNow = Date.now();
    setBatchDeckStages([
      ...targets.map((bot, idx) => {
        const accent =
          bot.id in GAMES ? GAMES[bot.id as GameId].accent : "#d6b46a";
        return {
          id: bot.id,
          label: `Updating ${bot.bot_name}`,
          accent,
          icon: "install" as const,
          status: (idx === 0 ? "active" : "pending") as SetupDeckStage["status"],
          startedAtMs: idx === 0 ? startNow : undefined,
          progress: null,
          logLine:
            idx === 0 ? `Fetching ${bot.latest_version ?? "latest"} release…` : undefined,
          timestamp: idx === 0 ? formatClockTimestamp() : undefined,
        };
      }),
      {
        id: "done",
        label: "All updated",
        accent: "#82be90",
        icon: "done" as const,
        status: "pending" as const,
      },
    ]);

    let activeBotId = targets[0].id;
    let unlisten: (() => void) | null = null;
    try {
      unlisten = await onActivityProgress((ev) => {
        if (ev.key !== activeBotId) return;
        const ts = formatClockTimestamp();
        const line = formatUpdateTelemetry(ev);
        const pct =
          typeof ev.percent === "number" && Number.isFinite(ev.percent)
            ? Math.max(0, Math.min(100, ev.percent))
            : null;
        setBatchDeckStages((prev) =>
          prev.map((s) =>
            s.id === ev.key && s.status === "active"
              ? {
                  ...s,
                  progress: pct !== null ? pct : s.progress,
                  logLine: line,
                  timestamp: ts,
                }
              : s
          )
        );
      });
    } catch {
      // Fallback to smooth sweep
    }

    let okCount = 0;
    try {
      for (let i = 0; i < targets.length; i++) {
        const bot = targets[i];
        activeBotId = bot.id;
        setUpdatingBot((prev) => ({ ...prev, [bot.id]: true }));
        const stageStart = Date.now();
        const tsStart = formatClockTimestamp();
        setBatchDeckStages((prev) =>
          prev.map((s, idx) => {
            if (idx < i && s.status !== "done") {
              return { ...s, status: "done", progress: 100 };
            }
            if (s.id === bot.id) {
              return {
                ...s,
                status: "active",
                startedAtMs: stageStart,
                progress: null,
                logLine: `Downloading ${bot.bot_name} ${bot.latest_version ?? ""}…`,
                timestamp: tsStart,
              };
            }
            return s;
          })
        );

        try {
          await launchBotUpdater(bot.id, botUpdateMethod, botUpdateMirror);
          okCount += 1;
          const dur = Math.max(0.2, (Date.now() - stageStart) / 1000);
          setBatchDeckStages((prev) =>
            prev.map((s) =>
              s.id === bot.id
                ? {
                    ...s,
                    status: "done",
                    durationSec: dur,
                    progress: 100,
                    logLine: `${bot.bot_name} updated`,
                    timestamp: formatClockTimestamp(),
                  }
                : s
            )
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          setBatchDeckStages((prev) =>
            prev.map((s) =>
              s.id === bot.id
                ? {
                    ...s,
                    status: "error",
                    durationSec: Math.max(0.2, (Date.now() - stageStart) / 1000),
                    logLine: msg,
                    timestamp: formatClockTimestamp(),
                  }
                : s
            )
          );
          toast.error(`${bot.bot_name} update failed`, { description: msg });
          return;
        } finally {
          setUpdatingBot((prev) => ({ ...prev, [bot.id]: false }));
        }
      }

      setBatchDeckStages((prev) =>
        prev.map((s) =>
          s.id === "done"
            ? {
                ...s,
                status: "done",
                progress: 100,
                logLine: `Updated ${okCount} bot${okCount === 1 ? "" : "s"} to latest releases`,
                timestamp: formatClockTimestamp(),
              }
            : s
        )
      );
      toast.success(`Updated ${okCount} bot${okCount === 1 ? "" : "s"}`);
      onCheckUpdates();
    } finally {
      if (unlisten) unlisten();
      setBatchUpdating(false);
    }
  };

  const toggleOriginal = (id: string) => {
    setShowOriginal((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const isExpanded = (bot: BotUpdateInfo) => {
    if (bot.id in expandedCards) return expandedCards[bot.id];
    // Updates available default to expanded; up-to-date default to collapsed
    return bot.update_available;
  };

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
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }, []);

  const handleInstallHalcyonUpdate = async () => {
    if (updatingHalcyon) return;
    setUpdatingHalcyon(true);
    try {
      await runTrackedActivity({
        key: "halcyon:self-update",
        title: "Updating Halcyon",
        initialMessage: "Fetching latest release from GitHub…",
        accent: "#d6b46a",
        run: () => installHalcyonUpdate(),
      });
    } catch {
      // Error toast already shown by runTrackedActivity
    } finally {
      setUpdatingHalcyon(false);
    }
  };

  const handleRunUpdater = async (bot: BotUpdateInfo) => {
    if (updatingBot[bot.id]) return;
    setUpdatingBot((prev) => ({ ...prev, [bot.id]: true }));
    const accent = bot.id in GAMES ? GAMES[bot.id as GameId].accent : undefined;
    const isMissing = !bot.installed_version && !bot.error;
    try {
      if (botUpdateMethod === "launcher") {
        const toastId = toast.loading(`Launching ${bot.bot_name} updater...`);
        try {
          const msg = await launchBotUpdater(bot.id, botUpdateMethod, botUpdateMirror);
          toast.success(msg, { id: toastId });
        } catch (err) {
          toast.error(
            typeof err === "string" ? err : `Could not update ${bot.bot_name}`,
            { id: toastId }
          );
        }
      } else {
        await runTrackedActivity({
          key: bot.id,
          title: `${isMissing ? "Installing" : "Updating"} ${bot.bot_name}`,
          initialMessage: "Fetching latest release from GitHub…",
          accent,
          run: () => launchBotUpdater(bot.id, botUpdateMethod, botUpdateMirror),
        });
        onCheckUpdates();
      }
    } catch {
      // Error toast already shown by runTrackedActivity
    } finally {
      setUpdatingBot((prev) => ({ ...prev, [bot.id]: false }));
    }
  };

  const needsUpdate = (updates ?? []).filter((b) => b.update_available);
  const upToDate = (updates ?? []).filter((b) => !b.update_available);

  const renderBotCard = (bot: BotUpdateInfo) => {
    const accent = bot.id in GAMES ? GAMES[bot.id as GameId].accent : "#8b8b99";
    const expanded = isExpanded(bot);
    const useOriginal = showOriginal[bot.id] ?? !autoTranslate;
    const isMissing = !bot.installed_version && !bot.error;

    return (
      <div
        key={bot.id}
        className="surface-card card-interactive rounded-xl overflow-hidden"
      >
        <div className="flex items-center justify-between gap-4 px-4 py-3">
          <button
            type="button"
            onClick={() => toggleExpand(bot)}
            className="flex flex-1 items-start gap-3 text-left min-w-0"
          >
            <ChevronDown
              className={cn(
                "mt-1 h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] transition-transform duration-150",
                expanded ? "" : "-rotate-90"
              )}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: accent }}
                />
                <span className="text-[14px] font-medium text-[var(--text-primary)]">
                  {bot.bot_name}
                </span>
                <span className="text-[12px] text-[var(--text-subtle)]">
                  {bot.game_name}
                </span>
              </div>

              <div className="font-mono-tech mt-1.5 flex flex-wrap items-center gap-2.5 text-[12px]">
                {bot.update_available && bot.installed_version && bot.latest_version ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="text-[var(--text-muted)]">
                      {bot.installed_version}
                    </span>
                    <span className="text-[var(--text-subtle)]">→</span>
                    <span className="font-medium text-[#d6b46a]">
                      {bot.latest_version}
                    </span>
                  </span>
                ) : (
                  <>
                    <span className="text-[var(--text-muted)]">
                      Installed:{" "}
                      <span className="text-[var(--text-primary)]">
                        {bot.installed_version ?? "Not installed"}
                      </span>
                    </span>
                    <span className="text-[var(--text-muted)]">
                      Latest:{" "}
                      <span className="text-[var(--text-primary)]">
                        {bot.latest_version ?? "—"}
                      </span>
                    </span>
                  </>
                )}
                {bot.published_at && (
                  <span className="text-[var(--text-subtle)]">
                    · {formatClockTime(bot.published_at)}
                  </span>
                )}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {bot.error ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#d6b46a]/25 bg-[#d6b46a]/10 px-2.5 py-0.5 text-[11.5px] text-[#d6b46a]">
                <AlertCircle className="h-3 w-3" />
                {bot.error.toLowerCase().includes("rate limit")
                  ? "Rate limited"
                  : "Offline"}
              </span>
            ) : isMissing ? (
              <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11.5px] text-[var(--text-muted)]">
                Not installed
              </span>
            ) : bot.update_available ? (
              <span className="rounded-full border border-[#d6b46a]/30 bg-[#d6b46a]/10 px-2.5 py-0.5 text-[11.5px] text-[#d6b46a]">
                Update available
              </span>
            ) : bot.latest_version ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#82be90]/25 bg-[#82be90]/10 px-2.5 py-0.5 text-[11.5px] text-[#82be90]">
                <CheckCircle2 className="h-3 w-3" />
                Up to date
              </span>
            ) : null}

            {(bot.update_available || isMissing) && (
              <button
                type="button"
                disabled={Boolean(updatingBot[bot.id])}
                onClick={() => handleRunUpdater(bot)}
                className="btn-press btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-60"
              >
                {updatingBot[bot.id] ? (
                  <>
                    <ThinkingOrb variant="braille" color="currentColor" />
                    <span>{isMissing ? "Installing..." : "Updating..."}</span>
                  </>
                ) : (
                  <>
                    <Download className="h-3 w-3" />
                    <span>{isMissing ? "Install" : "Update"}</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => handleOpenRelease(bot.release_url)}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <span>Release</span>
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>
        </div>

        {updatingBot[bot.id] && !batchUpdating && (
          <UpdateMatrixProgress
            activityKey={bot.id}
            accent={accent}
            fallbackMessage={`Fetching ${bot.bot_name} release from GitHub…`}
          />
        )}

        {(bot.error || bot.notes_en || bot.notes) && (
          <div className="collapsible-grid" data-open={expanded}>
            <div>
              <div className="border-t border-[var(--border-subtle)] px-4 pb-4 pt-3">
                {bot.error && (
                  <div className="text-[12px] text-[#d6b46a]">{bot.error}</div>
                )}

                {(bot.notes_en || bot.notes) && (
                  <div>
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
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto px-7 py-6 animate-panel-enter">
      <div className="max-w-[740px]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-medium tracking-[-0.025em] text-[var(--text-primary)]">
              Updates
            </h1>
            <p className="mt-1 text-[13px] text-[var(--text-muted)]">
              Check Halcyon and your automation bots against the latest releases.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {botUpdateMethod === "silent" && needsUpdate.length >= 2 && (
              <button
                type="button"
                disabled={batchUpdating || checking}
                onClick={handleUpdateAllBots}
                className="btn-press inline-flex h-9 items-center gap-2 rounded-lg border border-[#d6b46a]/35 bg-[#d6b46a]/12 px-3.5 text-[12.5px] font-medium text-[#d6b46a] hover:bg-[#d6b46a]/18 disabled:opacity-50"
              >
                {batchUpdating ? (
                  <>
                    <ThinkingOrb variant="braille" color="#d6b46a" />
                    <span>Updating all...</span>
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    <span>Update all ({needsUpdate.length})</span>
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              disabled={checking || batchUpdating}
              onClick={onCheckUpdates}
              className="btn-press btn-tactile inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[13px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-50"
            >
              {checking ? (
                <>
                  <ThinkingOrb variant="braille" color="currentColor" />
                  <span>Checking...</span>
                </>
              ) : (
                <>
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Check for updates</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Batch Update 3D Deployment Deck */}
        {batchDeckStages.length > 0 && (
          <div className="mt-5">
            <SetupDeckCard stages={batchDeckStages} />
          </div>
        )}

        {/* Halcyon App status card (expandable patch notes just like bot cards) */}
        {(() => {
          const halcyonVersion = halcyonUpdate?.current_version ?? "0.5.0";
          const halcyonLatest = halcyonUpdate?.latest_version ?? halcyonVersion;
          const halcyonNotes =
            halcyonUpdate?.release_notes ||
            "### Highlights\n- **Built-In Self-Installer & Unified Workspace** — Cozy Dark self-installer, dynamic `C:\\Halcyon` unified workspace with folder picker, and one-click legacy `C:\\Automation` migration.\n- **Dithered Liquid Stamina Bars & 3D Setup Deck** — `DotMatrixBar` stamina meters across widgets & profiles, interactive 3D `SetupDeckCard`, and visual-effects performance toggle in Settings -> Appearance.\n- **Stealth Bot Window Hiding & Auto-Minimize** — Hides bot windows and auto-minimizes Halcyon to tray during automation runs.\n- **Updater & Lightbox Fixes** — Private-repo `gh` auth fallback for the in-app self-updater and fixed lightbox screenshot timestamps defaulting to year `2001`.";
          const halcyonExpanded =
            "__halcyon__" in expandedCards
              ? expandedCards["__halcyon__"]
              : Boolean(halcyonUpdate?.update_available);
          const toggleHalcyonExpand = () =>
            setExpandedCards((prev) => ({
              ...prev,
              __halcyon__: !halcyonExpanded,
            }));

          return (
            <section className="surface-card card-interactive relative mt-5 rounded-xl overflow-hidden">
              <div
                aria-hidden="true"
                className="chrome-dither pointer-events-none absolute right-0 top-0 h-24 w-48 max-w-[55%] opacity-[0.26]"
                style={{
                  maskImage:
                    "radial-gradient(ellipse 86% 84% at 100% 0%, black 0%, rgba(0,0,0,0.45) 45%, transparent 78%)",
                  WebkitMaskImage:
                    "radial-gradient(ellipse 86% 84% at 100% 0%, black 0%, rgba(0,0,0,0.45) 45%, transparent 78%)",
                }}
              />
              <div className="relative z-10 flex items-center justify-between gap-4 px-4 py-3.5">
                <button
                  type="button"
                  onClick={toggleHalcyonExpand}
                  className="flex flex-1 items-start gap-3 text-left min-w-0"
                >
                  <ChevronDown
                    className={cn(
                      "mt-2 h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] transition-transform duration-150",
                      halcyonExpanded ? "" : "-rotate-90"
                    )}
                  />
                  <HalcyonLogo size={32} className="shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-brand text-[14.5px] font-semibold text-[var(--text-primary)]">
                        Halcyon
                      </span>
                      <span className="text-[12px] text-[var(--text-subtle)]">
                        Desktop hub
                      </span>
                    </div>
                    <div className="font-mono-tech mt-1 flex flex-wrap items-center gap-2.5 text-[12px]">
                      {halcyonUpdate?.update_available ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="text-[var(--text-muted)]">
                            v{halcyonVersion}
                          </span>
                          <span className="text-[var(--text-subtle)]">→</span>
                          <span className="font-medium text-[#d6b46a]">
                            v{halcyonLatest}
                          </span>
                        </span>
                      ) : (
                        <>
                          <span className="text-[var(--text-muted)]">
                            Installed:{" "}
                            <span className="text-[var(--text-primary)]">
                              v{halcyonVersion}
                            </span>
                          </span>
                          <span className="text-[var(--text-muted)]">
                            Latest:{" "}
                            <span className="text-[var(--text-primary)]">
                              v{halcyonLatest}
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
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  {halcyonUpdate?.update_available ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d6b46a]/30 bg-[#d6b46a]/12 px-2.5 py-0.5 text-[11.5px] text-[#d6b46a]">
                      <Download className="h-3 w-3" />
                      v{halcyonUpdate.latest_version} ready
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#82be90]/25 bg-[#82be90]/10 px-2.5 py-0.5 text-[11.5px] text-[#82be90]">
                      <CheckCircle2 className="h-3 w-3" />
                      Up to date
                    </span>
                  )}
                  {halcyonUpdate?.update_available && (
                    <button
                      type="button"
                      disabled={updatingHalcyon}
                      onClick={handleInstallHalcyonUpdate}
                      className="btn-press btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-60"
                    >
                      {updatingHalcyon ? (
                        <>
                          <ThinkingOrb variant="braille" color="currentColor" />
                          <span>Updating...</span>
                        </>
                      ) : (
                        <>
                          <Download className="h-3 w-3" />
                          <span>Update</span>
                        </>
                      )}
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

              {updatingHalcyon && (
                <UpdateMatrixProgress
                  activityKey="halcyon:self-update"
                  accent="#d6b46a"
                  fallbackMessage="Fetching latest Halcyon release from GitHub…"
                />
              )}

              <div className="collapsible-grid" data-open={halcyonExpanded}>
                <div>
                  <div className="border-t border-[var(--border-subtle)] px-4 pb-4 pt-3">
                    {halcyonUpdate?.error && (
                      <div className="mb-2 text-[12px] text-[#d6b46a]">
                        {halcyonUpdate.error}
                      </div>
                    )}
                    <ReleaseNotesBody
                      text={halcyonNotes}
                      accent="#d6b46a"
                      onOpenUrl={handleOpenRelease}
                    />
                  </div>
                </div>
              </div>
            </section>
          );
        })()}

        {/* Bot Releases */}
        <div className="mt-6 space-y-5 pb-6">
          {checking && !updates ? (
            <div className="space-y-3">
              {[0, 1, 2].map((n) => (
                <div
                  key={n}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between">
                    <div className="space-y-2">
                      <div className="skeleton-box h-4 w-40 rounded" />
                      <div className="skeleton-box h-3 w-56 rounded" />
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="skeleton-box h-6 w-20 rounded-full" />
                      <div className="skeleton-box h-8 w-20 rounded-lg" />
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 space-y-2">
                    <div className="skeleton-box h-3 w-5/6 rounded" />
                    <div className="skeleton-box h-3 w-2/3 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : !updates ? (
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-10 text-center text-[13px] text-[var(--text-muted)]">
              Click Check for updates to compare your installed bots with GitHub Releases.
            </div>
          ) : (
            <>
              {needsUpdate.length > 0 && (
                <div>
                  <div className="mb-2.5 text-[11.5px] font-medium text-[var(--text-subtle)]">
                    Updates available ({needsUpdate.length})
                  </div>
                  <div className="space-y-3">{needsUpdate.map(renderBotCard)}</div>
                </div>
              )}

              {upToDate.length > 0 && (
                <div>
                  <div className="mb-2.5 text-[11.5px] font-medium text-[var(--text-subtle)]">
                    Up to date ({upToDate.length})
                  </div>
                  <div className="space-y-2.5">{upToDate.map(renderBotCard)}</div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
