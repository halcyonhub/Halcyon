import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Download,
  FolderOpen,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from "./icons";
import { onActivityProgress } from "../lib/tauri";
import { cn } from "../lib/utils";
import { DotMatrixBar } from "./DotMatrixBar";

export type SetupDeckStageStatus = "pending" | "active" | "done" | "error";

export type SetupDeckStageIcon =
  | "prepare"
  | "migrate"
  | "install"
  | "register"
  | "verify"
  | "cleanup"
  | "done";

export interface SetupDeckStage {
  id: string;
  label: string;
  /** Halcyon mineral accent color for this stage. */
  accent: string;
  icon: SetupDeckStageIcon;
  status: SetupDeckStageStatus;
  /** Elapsed duration in seconds once completed. */
  durationSec?: number;
  /** Timestamp when this stage became active (ms since epoch) for live ticking. */
  startedAtMs?: number;
  /**
   * Optional per-stage 0..100 progress. Leave `null`/`undefined` for smooth
   * organic 0% -> 100% per-stage sweep.
   */
  progress?: number | null;
  /** Monospace live log message shown in the active card footer. */
  logLine?: string;
  /** HH:MM:SS.mmm timestamp shown beside the log message. */
  timestamp?: string;
}

export interface SetupDeckCardProps {
  stages: SetupDeckStage[];
  /** Compact height variant for inline cards (e.g. Onboarding verify step). */
  compact?: boolean;
  className?: string;
}

export function formatClockTimestamp(date = new Date()): string {
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const pad3 = (n: number) => String(n).padStart(3, "0");
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(
    date.getSeconds()
  )}.${pad3(date.getMilliseconds())}`;
}

function formatTabDuration(sec: number | undefined): string {
  if (typeof sec !== "number" || !Number.isFinite(sec) || sec <= 0) return "0.1s";
  if (sec < 10) return `${sec.toFixed(1)}s`;
  return `${Math.round(sec)}s`;
}

function formatLiveDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0s";
  return `${Math.floor(sec)}s`;
}

function StageGlyph({
  icon,
  color,
  muted,
  doneBadge,
  error,
}: {
  icon: SetupDeckStageIcon;
  color: string;
  muted?: boolean;
  doneBadge?: boolean;
  error?: boolean;
}) {
  if (doneBadge) {
    return (
      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--text-primary)] text-[var(--bg-canvas)] shadow-[0_0_12px_rgba(242,237,228,0.2)]">
        <Check className="h-3 w-3 stroke-[2.8]" />
      </span>
    );
  }
  const cls = "h-3.5 w-3.5 shrink-0 transition-colors duration-200";
  const style = {
    color: error ? "#d4787e" : muted ? "var(--text-subtle)" : color,
  };
  switch (icon) {
    case "prepare":
      return <Wrench className={cls} style={style} />;
    case "migrate":
      return <RefreshCw className={cls} style={style} />;
    case "install":
      return <Download className={cls} style={style} />;
    case "register":
      return <ShieldCheck className={cls} style={style} />;
    case "verify":
      return <FolderOpen className={cls} style={style} />;
    case "cleanup":
      return <Trash2 className={cls} style={style} />;
    case "done":
      return <Sparkles className={cls} style={style} />;
  }
}

function MiniRadialSpinner({
  accent,
  percent,
  determinate,
  done,
  error,
}: {
  accent: string;
  percent: number | null | undefined;
  determinate?: boolean;
  done?: boolean;
  error?: boolean;
}) {
  if (error) {
    return (
      <span className="inline-flex h-4 w-4 items-center justify-center text-[#d4787e]">
        <X className="h-3.5 w-3.5 stroke-[2.2]" />
      </span>
    );
  }
  if (done) return null;

  const r = 6;
  const circ = 2 * Math.PI * r;
  const clamped =
    typeof percent === "number" && Number.isFinite(percent)
      ? Math.max(determinate ? 4 : 12, Math.min(100, percent))
      : 32;
  const dashOffset = circ * (1 - clamped / 100);

  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      className={cn("shrink-0", !determinate && "animate-spin")}
      style={!determinate ? { animationDuration: "1.25s" } : undefined}
      aria-hidden="true"
    >
      <circle
        cx="8"
        cy="8"
        r={r}
        fill="none"
        stroke="var(--border-strong)"
        strokeWidth="1.6"
      />
      <circle
        cx="8"
        cy="8"
        r={r}
        fill="none"
        stroke={accent}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeDasharray={circ}
        strokeDashoffset={dashOffset}
        transform="rotate(-90 8 8)"
        style={
          determinate
            ? { transition: "stroke-dashoffset 180ms cubic-bezier(0.22, 1, 0.36, 1)" }
            : undefined
        }
      />
    </svg>
  );
}

/**
 * Physical 3D stacked deck progress card in Halcyon's Cozy Dark aesthetic.
 * Every stage card stays mounted in a fixed-stage stack and physically slides
 * upward via GPU-composited `transform` & `opacity` transitions (no layout jolt!).
 */
export function SetupDeckCard({
  stages,
  compact = false,
  className,
}: SetupDeckCardProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [inspectedStageId, setInspectedStageId] = useState<string | null>(null);
  const [hoveredTabId, setHoveredTabId] = useState<string | null>(null);

  const hasActiveStage = stages.some((s) => s.status === "active");

  // Smooth 50ms tick while active so per-stage progress & elapsed timer feel silky
  useEffect(() => {
    if (!hasActiveStage) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 50);
    return () => window.clearInterval(id);
  }, [hasActiveStage]);

  const { activeIdx, isSummaryDone, totalDurationSec } = useMemo(() => {
    const idx = stages.findIndex(
      (s) => s.status === "active" || s.status === "error"
    );
    if (idx >= 0) {
      return {
        activeIdx: idx,
        isSummaryDone: false,
        totalDurationSec: 0,
      };
    }
    const lastIdx = Math.max(0, stages.length - 1);
    const prior = stages.slice(0, lastIdx);
    const total = prior.reduce((acc, s) => acc + (s.durationSec ?? 0.2), 0);
    return {
      activeIdx: lastIdx,
      isSummaryDone: stages[lastIdx]?.status === "done",
      totalDurationSec: Math.max(0.1, total),
    };
  }, [stages]);

  useEffect(() => {
    setInspectedStageId(null);
  }, [activeIdx]);

  if (stages.length === 0) return null;

  const visibleCompletedCount = Math.min(3, activeIdx);
  const visibleUpcomingCount = Math.min(
    3,
    Math.max(0, stages.length - 1 - activeIdx)
  );

  // Reserve stable vertical space so cards glide smoothly without jolting content below
  const cardHeightPx = compact ? 118 : 144;
  const tabStepPx = 33;
  const maxTopTabs = Math.min(3, Math.max(0, stages.length - 1));
  const topHeadroomPx = visibleCompletedCount * tabStepPx;
  const bottomPeekPx = visibleUpcomingCount * 7;

  const inspectedStage = inspectedStageId
    ? stages.find((s) => s.id === inspectedStageId) ?? null
    : null;

  return (
    <div
      className={cn("w-full max-w-[540px] select-none", className)}
      style={{
        paddingTop: `${topHeadroomPx}px`,
        paddingBottom: `${Math.max(6, bottomPeekPx)}px`,
        transition:
          "padding-top 420ms cubic-bezier(0.22, 1, 0.36, 1), padding-bottom 420ms cubic-bezier(0.22, 1, 0.36, 1)",
      }}
    >
      <div
        className="relative w-full"
        style={{ height: `${cardHeightPx}px` }}
      >
        {stages.map((stage, idx) => {
          const rel = idx - activeIdx; // < 0 completed above, 0 active front, > 0 upcoming below
          const isCompleted = rel < 0;
          const isFront = rel === 0;
          const isUpcoming = rel > 0;
          const isError = stage.status === "error";
          const isTerminalDone = isFront && isSummaryDone && !isError;

          const depthAbove = isCompleted ? -rel : 0; // 1 = directly behind front
          const depthBelow = isUpcoming ? rel : 0; // 1 = directly underneath front

          // Hide cards beyond 3 deep in either direction smoothly
          const isHidden = depthAbove > 3 || depthBelow > 3;

          const isHoveredTab = isCompleted && hoveredTabId === stage.id;
          const isSelectedTab = isCompleted && inspectedStageId === stage.id;

          let translateY = 0;
          let scale = 1;
          let opacity = 1;
          let zIndex = 30;

          if (isCompleted) {
            const lift = isHoveredTab || isSelectedTab ? 4 : 0;
            translateY = -(depthAbove * tabStepPx + lift);
            scale = Math.max(0.84, 1 - depthAbove * 0.042);
            opacity = isHidden
              ? 0
              : Math.max(0.58, 0.96 - (depthAbove - 1) * 0.14);
            zIndex = 20 - depthAbove;
          } else if (isUpcoming) {
            translateY = depthBelow * 8;
            scale = Math.max(0.86, 1 - depthBelow * 0.042);
            opacity = isHidden
              ? 0
              : Math.max(0.45, 0.9 - (depthBelow - 1) * 0.18);
            zIndex = 20 - depthBelow;
          }

          const liveElapsedSec =
            stage.status === "active" && stage.startedAtMs
              ? Math.max(0, (nowMs - stage.startedAtMs) / 1000)
              : stage.durationSec ?? 0;

          // Per-stage smooth progress sweep 0% -> 95% (or explicit per-stage % when provided)
          const stagePercent = (() => {
            if (isCompleted) return 100;
            if (isUpcoming) return 0;
            if (isError) {
              return typeof stage.progress === "number"
                ? Math.max(22, Math.min(78, stage.progress))
                : 52;
            }
            if (typeof stage.progress === "number") {
              return Math.max(4, Math.min(100, stage.progress));
            }
            // Smooth continuous organic forward fill across the stage (0% -> 95%)
            return Math.min(95, (1 - Math.exp(-liveElapsedSec / 1.45)) * 96);
          })();

          const activeAccent = isError ? "#d4787e" : stage.accent;
          const priorCompletedStages = isTerminalDone
            ? stages.slice(0, activeIdx)
            : [];

          const footerTimestamp =
            isFront && inspectedStage
              ? inspectedStage.timestamp ?? stage.timestamp
              : stage.timestamp;
          const footerMessage =
            isFront && inspectedStage
              ? `${inspectedStage.label}: ${
                  inspectedStage.logLine ??
                  `Completed in ${formatTabDuration(inspectedStage.durationSec)}`
                }`
              : isTerminalDone
              ? stage.logLine ||
                `Ready in ${
                  totalDurationSec < 10
                    ? totalDurationSec.toFixed(1)
                    : Math.round(totalDurationSec)
                }s`
              : stage.logLine;

          return (
            <div
              key={stage.id}
              onClick={
                isCompleted
                  ? () =>
                      setInspectedStageId((prev) =>
                        prev === stage.id ? null : stage.id
                      )
                  : undefined
              }
              onMouseEnter={
                isCompleted ? () => setHoveredTabId(stage.id) : undefined
              }
              onMouseLeave={
                isCompleted
                  ? () =>
                      setHoveredTabId((prev) =>
                        prev === stage.id ? null : prev
                      )
                  : undefined
              }
              style={{
                height: `${cardHeightPx}px`,
                transform: `translate3d(0, ${translateY}px, 0) scale(${scale})`,
                transformOrigin: isUpcoming ? "center bottom" : "center top",
                opacity,
                zIndex,
                pointerEvents: isHidden || isUpcoming ? "none" : "auto",
                transition:
                  "transform 440ms cubic-bezier(0.22, 1, 0.36, 1), opacity 320ms ease, border-color 280ms ease, box-shadow 280ms ease",
              }}
              className={cn(
                "absolute inset-x-0 top-0 flex flex-col justify-between overflow-hidden rounded-[14px] border bg-[var(--bg-surface)]",
                compact ? "px-3.5 py-3" : "px-4 py-3.5",
                isCompleted && "cursor-pointer",
                isFront && isError
                  ? "border-[#d4787e]/55 shadow-[inset_0_1px_0_var(--surface-highlight),0_0_24px_rgba(212,120,126,0.16),0_16px_34px_rgba(0,0,0,0.48)]"
                  : isFront
                  ? "border-[var(--border-strong)] shadow-[inset_0_1px_0_var(--surface-highlight),0_16px_36px_rgba(0,0,0,0.46)]"
                  : isSelectedTab
                  ? "border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-[inset_0_1px_0_var(--surface-highlight)]"
                  : "border-[var(--border-strong)]/60 bg-[var(--bg-elevated)]/75 shadow-[inset_0_1px_0_var(--surface-highlight)]"
              )}
            >
              {/* Top Header Row — visible both when front AND as the peeking tab when stacked above */}
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <StageGlyph
                    icon={stage.icon}
                    color={activeAccent}
                    muted={isCompleted && !isSelectedTab && !isHoveredTab}
                    doneBadge={isTerminalDone}
                    error={isError}
                  />
                  <span
                    className={cn(
                      "truncate font-medium tracking-[-0.015em] transition-colors duration-200",
                      isFront ? "text-[13.5px]" : "text-[12.5px]",
                      isError
                        ? "text-[#ebb0b5]"
                        : isFront
                        ? "text-[var(--text-primary)]"
                        : isSelectedTab || isHoveredTab
                        ? "text-[var(--text-secondary)]"
                        : "text-[var(--text-muted)]"
                    )}
                  >
                    {stage.label}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={cn(
                      "font-mono-tech tabular-nums-ui text-[11.5px]",
                      isError
                        ? "text-[#d4787e]"
                        : isFront
                        ? "text-[var(--text-muted)]"
                        : "text-[var(--text-subtle)]"
                    )}
                  >
                    {isTerminalDone
                      ? formatTabDuration(totalDurationSec)
                      : isCompleted
                      ? formatTabDuration(stage.durationSec)
                      : formatLiveDuration(liveElapsedSec)}
                  </span>
                  {isFront && (
                    <MiniRadialSpinner
                      accent={activeAccent}
                      percent={isTerminalDone ? 100 : stagePercent}
                      determinate={typeof stage.progress === "number"}
                      done={isTerminalDone}
                      error={isError}
                    />
                  )}
                </div>
              </div>

              {/* Middle Body — only active/rendered when front card (prevents extra canvas overhead on stacked tabs) */}
              <div
                className="transition-opacity duration-200"
                style={{ opacity: isFront ? 1 : 0 }}
              >
                {isFront &&
                  (isTerminalDone && priorCompletedStages.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {priorCompletedStages.map((s) => {
                        const selected = inspectedStageId === s.id;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() =>
                              setInspectedStageId((prev) =>
                                prev === s.id ? null : s.id
                              )
                            }
                            className={cn(
                              "btn-press inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] transition-colors duration-150",
                              selected
                                ? "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                                : "border-[var(--border-hairline)] bg-[var(--bg-recessed)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-secondary)]"
                            )}
                          >
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: s.accent }}
                            />
                            <span>{s.label}</span>
                            <span className="font-mono-tech tabular-nums-ui text-[var(--text-subtle)]">
                              {formatTabDuration(s.durationSec)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <DotMatrixBar
                      percent={stagePercent}
                      color={activeAccent}
                      size={compact ? "md" : "deck"}
                      mode="matrix"
                      variant={isError ? "error" : "default"}
                      animated
                      ariaLabel={stage.label}
                    />
                  ))}
              </div>

              {/* Bottom Telemetry Footer */}
              <div
                className="flex items-center gap-2.5 text-[11.5px] leading-tight min-w-0 transition-opacity duration-200"
                style={{ opacity: isFront ? 1 : 0 }}
              >
                {footerTimestamp && (
                  <span className="font-mono-tech tabular-nums-ui shrink-0 text-[var(--text-secondary)]/85">
                    {footerTimestamp}
                  </span>
                )}
                <span
                  className={cn(
                    "font-mono-tech truncate",
                    isError ? "text-[#d4787e]" : "text-[var(--text-muted)]"
                  )}
                >
                  {footerMessage ?? ""}
                </span>
              </div>
            </div>
          );
        })}

        {/* Subtle invisible spacer reference for max top stack awareness */}
        <span className="sr-only" data-max-tabs={maxTopTabs} />
      </div>
    </div>
  );
}

export function createInstallStages(includeMigrate: boolean): SetupDeckStage[] {
  const now = Date.now();
  const ts = formatClockTimestamp();
  const stages: SetupDeckStage[] = [
    {
      id: "preparing",
      label: "Preparing",
      accent: "#7e97b8", // Halcyon mineral slate-blue
      icon: "prepare",
      status: "active",
      startedAtMs: now,
      progress: null,
      logLine: "Creating Halcyon workspace folders and runner scaffold…",
      timestamp: ts,
    },
  ];
  if (includeMigrate) {
    stages.push({
      id: "migrating",
      label: "Migrating",
      accent: "#a893c7", // warm amethyst
      icon: "migrate",
      status: "pending",
    });
  }
  stages.push(
    {
      id: "installing",
      label: "Installing",
      accent: "#c9889e", // dusty rose-quartz
      icon: "install",
      status: "pending",
    },
    {
      id: "registering",
      label: "Registering",
      accent: "#d6b46a", // warm Halcyon brass-gold
      icon: "register",
      status: "pending",
    },
    {
      id: "done",
      label: "Ready",
      accent: "#82be90", // sage mineral green
      icon: "done",
      status: "pending",
    }
  );
  return stages;
}

export function createUninstallStages(): SetupDeckStage[] {
  const now = Date.now();
  const ts = formatClockTimestamp();
  return [
    {
      id: "stopping",
      label: "Stopping",
      accent: "#7e97b8",
      icon: "prepare",
      status: "active",
      startedAtMs: now,
      progress: null,
      logLine: "Closing background Halcyon processes…",
      timestamp: ts,
    },
    {
      id: "registering",
      label: "Unregistering",
      accent: "#d6b46a",
      icon: "register",
      status: "pending",
    },
    {
      id: "cleanup",
      label: "Cleaning up",
      accent: "#d4787e",
      icon: "cleanup",
      status: "pending",
    },
  ];
}

/**
 * Subscribe a `SetupDeckStage[]` array to live backend `activity:progress` events
 * matching `activityKey`, with smooth per-stage pacing so even sub-100ms filesystem steps
 * visibly sweep their matrix and glide cleanly up into the deck stack.
 */
export function useActivityDeck(
  activityKey: string,
  active: boolean,
  stages: SetupDeckStage[],
  setStages: React.Dispatch<React.SetStateAction<SetupDeckStage[]>>
) {
  const queueRef = useRef<
    Array<{ stageId: string; message: string; ts: string; realAtMs: number }>
  >([]);
  const lastAdvanceRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const STAGE_MIN_DWELL_MS = 650;

  const applyImmediate = useCallback(
    (stageId: string, message: string, ts: string, realAtMs: number) => {
      const displayNow = Date.now();
      setStages((prev) => {
        const targetIdx = prev.findIndex((s) => s.id === stageId);
        if (targetIdx < 0) return prev;
        return prev.map((s, idx) => {
          if (idx < targetIdx) {
            const dur =
              s.status === "done" && typeof s.durationSec === "number"
                ? s.durationSec
                : s.startedAtMs
                ? Math.max(0.1, (realAtMs - s.startedAtMs) / 1000)
                : 0.2;
            return { ...s, status: "done", durationSec: dur, progress: 100 };
          }
          if (idx === targetIdx) {
            const isTerminalDone = stageId === "done";
            return {
              ...s,
              status: isTerminalDone ? "done" : "active",
              // Fresh start timestamp when card becomes visually active so its bar fills cleanly 0% -> 100%!
              startedAtMs: s.status === "active" ? s.startedAtMs ?? displayNow : displayNow,
              durationSec: isTerminalDone
                ? s.startedAtMs
                  ? Math.max(0.1, (realAtMs - s.startedAtMs) / 1000)
                  : 0.2
                : s.durationSec,
              // Always null for running stages so each card sweeps cleanly 0% -> 100% independently
              progress: isTerminalDone ? 100 : null,
              logLine: message || s.logLine,
              timestamp: ts,
            };
          }
          return s;
        });
      });
    },
    [setStages]
  );

  const drainQueue = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const next = queueRef.current.shift();
    if (!next) return;

    applyImmediate(next.stageId, next.message, next.ts, next.realAtMs);
    lastAdvanceRef.current = Date.now();

    if (queueRef.current.length > 0) {
      timerRef.current = window.setTimeout(drainQueue, STAGE_MIN_DWELL_MS);
    }
  }, [applyImmediate]);

  const enqueueStageEvent = useCallback(
    (stageId: string, message: string) => {
      const now = Date.now();
      const ts = formatClockTimestamp();
      const tail = queueRef.current[queueRef.current.length - 1];
      if (tail && tail.stageId === stageId) {
        tail.message = message || tail.message;
        tail.ts = ts;
        return;
      }
      queueRef.current.push({ stageId, message, ts, realAtMs: now });

      if (timerRef.current === null) {
        const sinceLast = now - lastAdvanceRef.current;
        const waitMs =
          lastAdvanceRef.current === 0
            ? 0
            : Math.max(0, STAGE_MIN_DWELL_MS - sinceLast);
        if (waitMs === 0) {
          drainQueue();
        } else {
          timerRef.current = window.setTimeout(drainQueue, waitMs);
        }
      }
    },
    [drainQueue]
  );

  useEffect(() => {
    if (!active) return;
    queueRef.current = [];
    lastAdvanceRef.current = Date.now();
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    onActivityProgress((ev) => {
      if (cancelled || ev.key !== activityKey) return;
      enqueueStageEvent(ev.stage, ev.message);
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [active, activityKey, enqueueStageEvent]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const markError = useCallback(
    (errMsg: string) => {
      queueRef.current = [];
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const ts = formatClockTimestamp();
      setStages((prev) => {
        const idx = prev.findIndex((s) => s.status === "active");
        const target = idx >= 0 ? idx : prev.length - 1;
        return prev.map((s, i) =>
          i === target
            ? { ...s, status: "error", logLine: errMsg, timestamp: ts }
            : s
        );
      });
    },
    [setStages]
  );

  const markAllDone = useCallback(
    (message: string) => {
      enqueueStageEvent("done", message);
    },
    [enqueueStageEvent]
  );

  return { stages, markError, markAllDone };
}
