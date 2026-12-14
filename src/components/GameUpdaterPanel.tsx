import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import NumberFlow, { NumberFlowGroup } from "@number-flow/react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { AnimatePresence, motion } from "motion/react";
import useMeasure from "react-use-measure";
import { halcyonToast } from "../lib/halcyonToast";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Download,
  ExternalLink,
  FolderOpen,
  Languages,
  Play,
  RefreshCw,
  ShieldCheck,
  Wrench,
  X,
} from "./icons";
import { DotMatrixBar, type DotMatrixBarSize } from "./DotMatrixBar";
import { PixelLoader, type PixelLoaderVariant } from "./PixelLoader";
import { formatReadableActivityError } from "../lib/activityToast";
import { deckSpring, instantTransition, tickerFlowTimings } from "../lib/motion";
import { useVisualPrefs } from "../lib/preferences";
import {
  cancelGameUpdate,
  checkAllGameUpdates,
  checkGameUpdate,
  getGameUpdaterJobs,
  getGameVerifyReport,
  isTauriEnv,
  onGameUpdaterProgress,
  onGameVerifyDone,
  openGamePlatformUpdater,
  pauseGameUpdate,
  resumeGameUpdate,
  startGameUpdate,
  verifyGameFiles,
  type GameUpdateInfo,
  type GameUpdaterJobState,
  type VerifyFileIssue,
  type VerifyReport,
} from "../lib/tauri";
import { GAMES, GAME_LIST, cn, type GameId } from "../lib/utils";
import { SILVER_PALACE_PATH_HINT } from "../lib/silverPalaceReadiness";

/* ===========================
   SHARED LABELS & FORMATTERS
=========================== */

export const PROVIDER_SHORT_LABELS: Record<GameUpdateInfo["provider"], string> = {
  sophon: "Sophon",
  kuro: "Kuro CDN",
  gryphline: "Gryphline",
  steam: "Steam",
  launcher: "Launcher",
  emulator: "Emulator",
};

export const PROVIDER_FULL_LABELS: Record<GameUpdateInfo["provider"], string> = {
  sophon: "HoYoPlay Sophon",
  kuro: "Kuro Chunk CDN",
  gryphline: "Gryphline CDN",
  steam: "Steam",
  launcher: "Official Launcher",
  emulator: "Emulator",
};

export const VOICE_PACK_META: Record<string, { short: string; label: string }> = {
  "en-us": { short: "EN", label: "English" },
  "ja-jp": { short: "JP", label: "Japanese" },
  "zh-cn": { short: "CN", label: "Chinese" },
  "ko-kr": { short: "KR", label: "Korean" },
};

export function formatUpdaterBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const decimals = unit >= 3 ? 2 : unit >= 2 ? 1 : 0;
  return `${value.toFixed(decimals)} ${units[unit]}`;
}

function splitUpdaterBytes(bytes: number): {
  value: number;
  unit: string;
  decimals: number;
} {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return { value: 0, unit: "B", decimals: 0 };
  }
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const decimals = unit >= 3 ? 2 : unit >= 2 ? 1 : 0;
  return { value, unit: units[unit], decimals };
}

function AnimatedUpdaterBytes({
  bytes,
  animated,
  className,
}: {
  bytes: number;
  animated: boolean;
  className?: string;
}) {
  const { value, unit, decimals } = splitUpdaterBytes(bytes);
  return (
    <NumberFlow
      value={value}
      format={{
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }}
      suffix={` ${unit}`}
      animated={animated}
      {...tickerFlowTimings}
      className={cn("inline-flex items-center whitespace-nowrap shrink-0 tabular-nums-ui", className)}
    />
  );
}

function AnimatedUpdaterSpeed({
  bps,
  animated,
  className,
}: {
  bps: number;
  animated: boolean;
  className?: string;
}) {
  if (!Number.isFinite(bps) || bps <= 0) return null;
  const mbps = bps / (1024 * 1024);
  if (mbps >= 0.1) {
    return (
      <NumberFlow
        value={mbps}
        format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
        suffix=" MB/s"
        animated={animated}
        {...tickerFlowTimings}
        className={cn("inline-flex items-center whitespace-nowrap shrink-0 tabular-nums-ui", className)}
      />
    );
  }
  const { value, unit } = splitUpdaterBytes(bps);
  return (
    <NumberFlow
      value={value}
      format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
      suffix={` ${unit}/s`}
      animated={animated}
      {...tickerFlowTimings}
      className={cn("inline-flex items-center whitespace-nowrap shrink-0 tabular-nums-ui", className)}
    />
  );
}

function MeasuredCollapsePanel({
  open,
  animated,
  className,
  children,
}: {
  open: boolean;
  animated: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const [measureRef, bounds] = useMeasure({ offsetSize: true });
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{
            height: bounds.height > 0 ? bounds.height : "auto",
            opacity: 1,
          }}
          exit={{ height: 0, opacity: 0 }}
          transition={animated ? deckSpring : instantTransition}
          className={cn("overflow-hidden", className)}
        >
          <div ref={measureRef}>{children}</div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function VirtualizedVerifyIssuesList({
  issues,
}: {
  issues: VerifyFileIssue[];
}) {
  const parentRef = useRef<HTMLDivElement | null>(null);
  const rowVirtualizer = useVirtualizer({
    count: issues.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 28,
    overscan: 10,
  });

  return (
    <div
      ref={parentRef}
      className="max-h-56 overflow-y-auto"
    >
      <div
        className="relative w-full"
        style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
      >
        {rowVirtualizer.getVirtualItems().map((virtualRow) => {
          const issue = issues[virtualRow.index];
          if (!issue) return null;
          return (
            <div
              key={issue.path}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                height: `${virtualRow.size}px`,
                transform: `translateY(${virtualRow.start}px)`,
              }}
              className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-3.5 text-[11px]"
            >
              <span
                className="font-mono-tech text-[var(--text-secondary)] truncate"
                title={issue.path}
              >
                {issue.path}
              </span>
              <div className="flex items-center gap-2 shrink-0 tabular-nums-ui">
                {issue.expected_size > 0 && (
                  <span className="text-[10.5px] text-[var(--text-subtle)]">
                    {issue.kind === "missing"
                      ? formatUpdaterBytes(issue.expected_size)
                      : `${formatUpdaterBytes(issue.actual_size)} / ${formatUpdaterBytes(issue.expected_size)}`}
                  </span>
                )}
                <IssueKindBadge kind={issue.kind} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function formatUpdaterSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return "";
  return `${formatUpdaterBytes(bps)}/s`;
}

export function formatUpdaterEta(
  downloadedBytes: number,
  totalBytes: number,
  speedBps: number
): string | null {
  if (
    !Number.isFinite(speedBps) ||
    speedBps <= 0 ||
    !Number.isFinite(totalBytes) ||
    totalBytes <= downloadedBytes
  ) {
    return null;
  }
  const sec = Math.ceil((totalBytes - downloadedBytes) / speedBps);
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  const remSec = sec % 60;
  if (mins < 60) return `${mins}m ${remSec.toString().padStart(2, "0")}s`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins.toString().padStart(2, "0")}m`;
}

export function loaderVariantForJob(job: GameUpdaterJobState): PixelLoaderVariant {
  if (job.action === "verify" || job.action === "repair") return "verifying";
  const stage = job.stage.toLowerCase();
  if (
    stage.includes("extract") ||
    stage.includes("unpack") ||
    stage.includes("patch") ||
    stage.includes("merge")
  ) {
    return "extracting";
  }
  if (
    job.action === "update" ||
    job.action === "predownload" ||
    job.action === "install"
  ) {
    return "downloading";
  }
  return "thinking";
}

export function actionLabelForJob(job: GameUpdaterJobState): string {
  if (job.paused) return "Paused";
  switch (job.action) {
    case "update":
      return "Updating";
    case "predownload":
      return "Pre-downloading";
    case "install":
      return "Installing";
    case "verify":
      return "Verifying";
    case "repair":
      return "Repairing";
    default:
      return "Working";
  }
}

export function stageTitleForJob(
  job: GameUpdaterJobState,
  info?: GameUpdateInfo | null
): string {
  const stage = job.stage.toLowerCase();
  let title: string;
  switch (job.action) {
    case "update": {
      const ver = info?.latest_version;
      if (stage.includes("extract") || stage.includes("install") || stage.includes("patch")) {
        title = ver ? `Installing ${ver}` : "Installing update";
      } else {
        title = ver ? `Updating to ${ver}` : "Updating client";
      }
      break;
    }
    case "predownload": {
      const ver = info?.predownload_version ?? info?.latest_version;
      title = ver ? `Pre-downloading ${ver}` : "Pre-downloading resources";
      break;
    }
    case "install": {
      const ver = info?.latest_version;
      title = ver ? `Installing ${ver}` : "Installing client";
      break;
    }
    case "verify":
      title = "Verifying files";
      break;
    case "repair":
      title = stage.includes("download") ? "Repairing files" : "Verifying & repairing";
      break;
    default:
      title = job.message || "Working";
      break;
  }
  return job.paused ? `Paused · ${title}` : title;
}

function useThrottledUpdaterJob(
  job: GameUpdaterJobState,
  intervalMs = 380
): GameUpdaterJobState {
  const [displayJob, setDisplayJob] = useState<GameUpdaterJobState>(job);
  const displayRef = useRef<GameUpdaterJobState>(job);
  const lastEmitRef = useRef<number>(Date.now());
  const pendingRef = useRef<GameUpdaterJobState | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const prev = displayRef.current;
    const immediate =
      job.game_id !== prev.game_id ||
      job.action !== prev.action ||
      job.stage !== prev.stage ||
      job.paused !== prev.paused ||
      job.running !== prev.running ||
      job.percent >= 100 ||
      (prev.percent === 0 && job.percent > 0);

    const now = Date.now();
    const elapsed = now - lastEmitRef.current;

    if (immediate || elapsed >= intervalMs) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      pendingRef.current = null;
      lastEmitRef.current = now;
      displayRef.current = job;
      setDisplayJob(job);
      return;
    }

    pendingRef.current = job;
    if (timerRef.current === null) {
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        if (pendingRef.current) {
          lastEmitRef.current = Date.now();
          displayRef.current = pendingRef.current;
          setDisplayJob(pendingRef.current);
          pendingRef.current = null;
        }
      }, intervalMs - elapsed);
    }
  }, [job, intervalMs]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  return displayJob;
}

function UpdaterActiveJobCard({
  job,
  info,
  accent,
  animated,
  barSize = "md",
  onPause,
  onResume,
  onCancel,
  className,
}: {
  job: GameUpdaterJobState;
  info?: GameUpdateInfo | null;
  accent: string;
  animated: boolean;
  barSize?: DotMatrixBarSize;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  className?: string;
}) {
  const displayJob = useThrottledUpdaterJob(job, 380);
  const pct = Math.max(0, Math.min(100, Math.round(displayJob.percent)));
  const eta = formatUpdaterEta(
    displayJob.downloaded_bytes,
    displayJob.total_bytes,
    displayJob.speed_bps
  );
  const canPause =
    displayJob.action === "update" ||
    displayJob.action === "predownload" ||
    displayJob.action === "install";
  const stageTitle = stageTitleForJob(displayJob, info);
  const isIndeterminate = displayJob.total_bytes === 0 && displayJob.files_total === 0;

  return (
    <div
      className={cn(
        "rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/82 px-3.5 py-3 space-y-2.5",
        className
      )}
    >
      {/* Header line: loader + crisp stage title on left · % + Pause/Resume + Cancel on right */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <PixelLoader
            variant={loaderVariantForJob(displayJob)}
            color={accent}
            size={barSize === "sm" ? 13 : 15}
            paused={displayJob.paused}
          />
          <span
            className="truncate text-[12.5px] font-medium text-[var(--text-primary)]"
            title={displayJob.message || stageTitle}
          >
            {stageTitle}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <NumberFlow
            value={pct}
            suffix="%"
            animated={animated}
            {...tickerFlowTimings}
            className="inline-flex items-center whitespace-nowrap shrink-0 tabular-nums-ui font-mono-tech text-[12px] font-semibold text-[var(--text-primary)]"
          />
          <div className="ml-1 flex shrink-0 items-center gap-1 border-l border-[var(--border-hairline)] pl-1.5">
            {canPause && (
              <button
                type="button"
                onClick={displayJob.paused ? onResume : onPause}
                title={displayJob.paused ? "Resume download" : "Pause download"}
                className="btn-press inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                {displayJob.paused ? (
                  <Play className="h-3 w-3 translate-x-[0.5px] fill-current" />
                ) : (
                  <PauseBarsIcon className="h-3 w-3" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onCancel}
              title="Cancel job"
              className="btn-press inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Middle glowing Bayer dot-matrix bar */}
      <DotMatrixBar
        percent={pct}
        color={accent}
        mode="matrix"
        size={barSize}
        animated={!displayJob.paused}
        indeterminate={isIndeterminate}
        ariaLabel={stageTitle}
      />

      {/* Footer telemetry line: bytes/files on left · speed + ETA on right */}
      <NumberFlowGroup>
        <div className="flex items-center justify-between gap-3 text-[11.5px] text-[var(--text-muted)] tabular-nums-ui">
          <div className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
            {displayJob.total_bytes > 0 ? (
              <>
                <AnimatedUpdaterBytes
                  bytes={displayJob.downloaded_bytes}
                  animated={animated}
                  className="text-[var(--text-secondary)]"
                />
                <span className="shrink-0 text-[var(--text-subtle)]">/</span>
                <span className="inline-flex items-center whitespace-nowrap shrink-0 tabular-nums-ui">
                  {formatUpdaterBytes(displayJob.total_bytes)}
                </span>
              </>
            ) : displayJob.files_total > 0 ? (
              <>
                <NumberFlow
                  value={displayJob.files_done}
                  animated={animated}
                  {...tickerFlowTimings}
                  className="inline-flex items-center whitespace-nowrap shrink-0 tabular-nums-ui text-[var(--text-secondary)]"
                />
                <span className="shrink-0 text-[var(--text-subtle)]">/</span>
                <span className="inline-flex items-center whitespace-nowrap shrink-0 tabular-nums-ui">
                  {displayJob.files_total.toLocaleString()}
                </span>
                <span className="shrink-0 whitespace-nowrap">files</span>
              </>
            ) : (
              <span className="truncate text-[var(--text-subtle)]">
                {displayJob.message || "Preparing…"}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
            {displayJob.paused ? (
              <span className="inline-flex items-center whitespace-nowrap shrink-0 text-[var(--text-subtle)]">
                Paused
              </span>
            ) : (
              <>
                {displayJob.speed_bps > 0 && (
                  <AnimatedUpdaterSpeed
                    bps={displayJob.speed_bps}
                    animated={animated}
                    className="font-mono-tech text-[var(--text-secondary)]"
                  />
                )}
                {displayJob.speed_bps > 0 && eta && (
                  <span className="shrink-0 text-[var(--text-subtle)]">·</span>
                )}
                {eta && (
                  <span className="inline-flex items-center whitespace-nowrap shrink-0">
                    {eta} left
                  </span>
                )}
                {!displayJob.speed_bps &&
                  !eta &&
                  displayJob.total_bytes > 0 &&
                  displayJob.files_total > 0 && (
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
                      <NumberFlow
                        value={displayJob.files_done}
                        animated={animated}
                        {...tickerFlowTimings}
                        className="inline-flex items-center whitespace-nowrap shrink-0 tabular-nums-ui text-[var(--text-secondary)]"
                      />
                      <span className="shrink-0 text-[var(--text-subtle)]">/</span>
                      <span className="inline-flex items-center whitespace-nowrap shrink-0 tabular-nums-ui">
                        {displayJob.files_total.toLocaleString()}
                      </span>
                      <span className="shrink-0 whitespace-nowrap">files</span>
                    </span>
                  )}
              </>
            )}
          </div>
        </div>
      </NumberFlowGroup>
    </div>
  );
}

function PauseBarsIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <rect x="3.5" y="2.5" width="3.2" height="11" rx="0.9" />
      <rect x="9.3" y="2.5" width="3.2" height="11" rx="0.9" />
    </svg>
  );
}

export interface RecentlyCompletedEntry {
  version: string | null;
  action: string;
  message: string;
  finishedAt: number;
}

function completionTitleForEntry(entry: RecentlyCompletedEntry): string {
  switch (entry.action) {
    case "update":
      return entry.version ? `Updated to v${entry.version}` : "Game files updated";
    case "predownload":
      return "Pre-download ready";
    case "install":
      return entry.version ? `Installed v${entry.version}` : "Client installed";
    case "repair":
      return "Files repaired";
    default:
      return "Update complete";
  }
}

function CompletionCheckmark({ animated }: { animated: boolean }) {
  return (
    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#82be90]/14">
      <svg
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
        className="h-3 w-3 text-[#82be90]"
      >
        <motion.path
          d="M3.5 8.5L6.5 11.5L12.5 4.75"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={
            animated
              ? { pathLength: 0, opacity: 0.4 }
              : { pathLength: 1, opacity: 1 }
          }
          animate={{ pathLength: 1, opacity: 1 }}
          transition={
            animated
              ? { duration: 0.36, ease: [0.22, 1, 0.36, 1], delay: 0.05 }
              : instantTransition
          }
        />
      </svg>
    </span>
  );
}

function UpdaterCompletedJobCard({
  entry,
  animated,
  barSize = "md",
  className,
}: {
  entry: RecentlyCompletedEntry;
  animated: boolean;
  barSize?: DotMatrixBarSize;
  className?: string;
}) {
  const title = completionTitleForEntry(entry);

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-xl border border-[#82be90]/25 bg-[var(--bg-canvas)]/82 px-3.5 py-3 space-y-2.5",
        className
      )}
    >
      {/* Subtle one-shot metallic sheen sweep */}
      {animated && (
        <motion.div
          aria-hidden="true"
          initial={{ x: "-115%", opacity: 0.85 }}
          animate={{ x: "135%", opacity: 0 }}
          transition={{ duration: 0.95, ease: [0.22, 1, 0.36, 1], delay: 0.08 }}
          className="pointer-events-none absolute inset-y-0 left-0 w-2/3 -skew-x-12"
          style={{
            background:
              "linear-gradient(90deg, transparent 0%, rgba(130, 190, 144, 0.08) 45%, rgba(255, 255, 255, 0.07) 52%, transparent 100%)",
          }}
        />
      )}

      {/* Serene completion header */}
      <div className="relative flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <CompletionCheckmark animated={animated} />
          <span className="truncate font-sans text-[12.5px] font-medium text-[var(--text-primary)]">
            {title}
          </span>
        </div>

        <span className="inline-flex shrink-0 items-center whitespace-nowrap font-mono-tech tabular-nums-ui text-[12px] font-semibold text-[#82be90]">
          100%
        </span>
      </div>

      {/* Progress bar settled calmly at 100% */}
      <DotMatrixBar
        percent={100}
        color="#82be90"
        mode="matrix"
        size={barSize}
        animated={false}
        ariaLabel={title}
      />
    </div>
  );
}

/* ===========================
   SHARED CLIENT-SIDE STORE
=========================== */

const infoCache = new Map<string, GameUpdateInfo>();
const jobCache = new Map<string, GameUpdaterJobState>();
const verifyCache = new Map<string, VerifyReport>();
const recentlyCompletedCache = new Map<string, RecentlyCompletedEntry>();
const recentlyCompletedTimers = new Map<string, number>();
const visibleProgressCardCounts = new Map<string, number>();
const listeners = new Set<() => void>();

const COMPLETION_DWELL_MS = 2600;

let globalEventsBound = false;

function notifyStore() {
  for (const fn of listeners) {
    fn();
  }
}

function registerVisibleProgressCard(gameId: string): () => void {
  visibleProgressCardCounts.set(
    gameId,
    (visibleProgressCardCounts.get(gameId) ?? 0) + 1
  );
  return () => {
    const next = (visibleProgressCardCounts.get(gameId) ?? 1) - 1;
    if (next <= 0) {
      visibleProgressCardCounts.delete(gameId);
    } else {
      visibleProgressCardCounts.set(gameId, next);
    }
  };
}

function useTrackVisibleProgressCard(gameId: string, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    return registerVisibleProgressCard(gameId);
  }, [gameId, enabled]);
}

function clearRecentlyCompleted(gameId: string, notify = false) {
  const existingTimer = recentlyCompletedTimers.get(gameId);
  if (existingTimer !== undefined) {
    window.clearTimeout(existingTimer);
    recentlyCompletedTimers.delete(gameId);
  }
  const removed = recentlyCompletedCache.delete(gameId);
  if (removed && notify) {
    notifyStore();
  }
}

function recordRecentlyCompleted(
  gameId: string,
  entry: RecentlyCompletedEntry
) {
  const existingTimer = recentlyCompletedTimers.get(gameId);
  if (existingTimer !== undefined) {
    window.clearTimeout(existingTimer);
  }
  recentlyCompletedCache.set(gameId, entry);
  const timer = window.setTimeout(() => {
    recentlyCompletedTimers.delete(gameId);
    if (recentlyCompletedCache.delete(gameId)) {
      notifyStore();
    }
  }, COMPLETION_DWELL_MS);
  recentlyCompletedTimers.set(gameId, timer);
}

function ensureGlobalUpdaterEvents() {
  if (globalEventsBound || !isTauriEnv()) return;
  globalEventsBound = true;

  getGameUpdaterJobs()
    .then((jobs) => {
      for (const j of jobs) {
        jobCache.set(j.game_id, j);
      }
      notifyStore();
    })
    .catch(() => {});

  onGameUpdaterProgress((job) => {
    const prev = jobCache.get(job.game_id);
    if (job.running) {
      clearRecentlyCompleted(job.game_id, false);
    }
    jobCache.set(job.game_id, job);

    // Completion dwell, smart toast suppression, and version refresh when a job finishes.
    if (prev?.running && !job.running) {
      const displayName =
        GAMES[job.game_id as GameId]?.name ??
        GAMES[job.game_id as GameId]?.shortName ??
        job.game_id;

      if (job.error) {
        clearRecentlyCompleted(job.game_id, false);
        halcyonToast.error(`${displayName} update failed`, {
          category: "Updater",
          description: formatReadableActivityError(
            job.error,
            "The client update could not finish. Retry or check the installation folder."
          ),
        });
      } else if (job.stage !== "cancelled") {
        const cachedInfo = infoCache.get(job.game_id);
        const completedVersion =
          job.action === "predownload"
            ? cachedInfo?.predownload_version ?? cachedInfo?.latest_version ?? null
            : cachedInfo?.latest_version ?? cachedInfo?.installed_version ?? null;

        if (
          job.action === "update" ||
          job.action === "predownload" ||
          job.action === "install" ||
          job.action === "repair"
        ) {
          recordRecentlyCompleted(job.game_id, {
            version: completedVersion,
            action: job.action,
            message: job.message || "",
            finishedAt: Date.now(),
          });
        }

        const isViewingProgressCard =
          (visibleProgressCardCounts.get(job.game_id) ?? 0) > 0;
        if (!isViewingProgressCard) {
          const title =
            job.action === "predownload"
              ? `${displayName} pre-download ready`
              : job.action === "install"
              ? `${displayName} installed`
              : job.action === "verify"
              ? `${displayName} files verified`
              : job.action === "repair"
              ? `${displayName} files repaired`
              : `${displayName} updated`;
          const description =
            job.action === "predownload"
              ? completedVersion
                ? `Version ${completedVersion} files are staged and ready for launch day.`
                : "Upcoming patch files are staged and ready for launch day."
              : job.action === "install"
              ? completedVersion
                ? `Game client v${completedVersion} finished installing cleanly.`
                : "Game client finished installing cleanly."
              : job.action === "verify"
              ? "File integrity verification finished with no further action needed."
              : job.action === "repair"
              ? "Missing or corrupted game files were verified and repaired."
              : completedVersion
              ? `Client patched to v${completedVersion} and ready to launch.`
              : "Client files are patched and up to date.";
          halcyonToast.success(title, {
            category: "Updater",
            description,
          });
        }

        checkGameUpdate(job.game_id)
          .then((fresh) => {
            infoCache.set(fresh.game_id, fresh);
            notifyStore();
          })
          .catch(() => {});
      }
    }

    notifyStore();
  }).catch(() => {});

  onGameVerifyDone((report) => {
    verifyCache.set(report.game_id, report);
    notifyStore();
  }).catch(() => {});
}

export function setCachedGameUpdateInfo(info: GameUpdateInfo) {
  infoCache.set(info.game_id, info);
  notifyStore();
}

export function setCachedGameUpdateInfos(infos: GameUpdateInfo[]) {
  for (const info of infos) {
    infoCache.set(info.game_id, info);
  }
  notifyStore();
}

export function useGameUpdaterState(gameId: GameId) {
  const [, setTick] = useState(0);
  const [checking, setChecking] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const checkedOnceRef = useRef<Set<string>>(new Set());
  const currentGameIdRef = useRef<GameId>(gameId);
  const reqIdRef = useRef(0);
  currentGameIdRef.current = gameId;

  useEffect(() => {
    ensureGlobalUpdaterEvents();
    const onUpdate = () => setTick((t) => t + 1);
    listeners.add(onUpdate);
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  const refresh = useCallback(
    async (silent = false) => {
      if (!isTauriEnv()) return;
      const targetGameId = gameId;
      const reqId = ++reqIdRef.current;
      setChecking(true);
      setCheckError(null);
      try {
        const res = await checkGameUpdate(targetGameId);
        infoCache.set(targetGameId, res);
        notifyStore();
      } catch (err) {
        const msg = formatReadableActivityError(err, "Could not check for updates.");
        if (currentGameIdRef.current === targetGameId && reqIdRef.current === reqId) {
          setCheckError(msg);
        }
        if (!silent) {
          const gameName = GAMES[targetGameId]?.shortName ?? targetGameId;
          halcyonToast.error(`${gameName} update check failed`, {
            category: "Updater",
            description: msg,
          });
        }
      } finally {
        if (currentGameIdRef.current === targetGameId && reqIdRef.current === reqId) {
          setChecking(false);
        }
      }
    },
    [gameId]
  );

  // Reset per-game transient UI state and hydrate initial update status & last verify report
  useEffect(() => {
    reqIdRef.current += 1;
    setChecking(false);
    setActionBusy(false);
    setCheckError(null);
    if (!isTauriEnv()) return;
    if (!verifyCache.has(gameId)) {
      getGameVerifyReport(gameId)
        .then((rep) => {
          if (rep) {
            verifyCache.set(gameId, rep);
            notifyStore();
          }
        })
        .catch(() => {});
    }
    if (!infoCache.has(gameId) && !checkedOnceRef.current.has(gameId)) {
      checkedOnceRef.current.add(gameId);
      void refresh(true);
    }
  }, [gameId, refresh]);

  const info = infoCache.get(gameId) ?? null;
  const job = jobCache.get(gameId) ?? null;
  const verifyReport = verifyCache.get(gameId) ?? null;
  const recentlyCompleted = recentlyCompletedCache.get(gameId) ?? null;

  const runUpdate = useCallback(
    async (mode: "update" | "predownload" | "install", voicePacks?: string[]) => {
      if (!isTauriEnv()) return;
      const targetGameId = gameId;
      setActionBusy(true);
      try {
        clearRecentlyCompleted(targetGameId, false);
        const nextJob = await startGameUpdate(targetGameId, mode, voicePacks);
        jobCache.set(targetGameId, nextJob);
        notifyStore();
      } catch (err) {
        const gameName = GAMES[targetGameId]?.shortName ?? targetGameId;
        halcyonToast.error(`Could not start ${gameName} update`, {
          category: "Updater",
          description: formatReadableActivityError(
            err,
            "Failed to start the download. Check your connection and disk space."
          ),
        });
      } finally {
        if (currentGameIdRef.current === targetGameId) {
          setActionBusy(false);
        }
      }
    },
    [gameId]
  );

  const runVerify = useCallback(
    async (repair: boolean, voicePacks?: string[]) => {
      if (!isTauriEnv()) return;
      const targetGameId = gameId;
      setActionBusy(true);
      try {
        clearRecentlyCompleted(targetGameId, false);
        const nextJob = await verifyGameFiles(targetGameId, repair, voicePacks);
        jobCache.set(targetGameId, nextJob);
        notifyStore();
      } catch (err) {
        const gameName = GAMES[targetGameId]?.shortName ?? targetGameId;
        halcyonToast.error(`Could not verify ${gameName} files`, {
          category: "Updater",
          description: formatReadableActivityError(
            err,
            "Unable to start file verification. Confirm the game folder is accessible."
          ),
        });
      } finally {
        if (currentGameIdRef.current === targetGameId) {
          setActionBusy(false);
        }
      }
    },
    [gameId]
  );

  const pause = useCallback(async () => {
    try {
      await pauseGameUpdate(gameId);
    } catch (err) {
      halcyonToast.error("Could not pause download", {
        category: "Updater",
        description: formatReadableActivityError(
          err,
          "The active update job did not accept the pause request."
        ),
      });
    }
  }, [gameId]);

  const resume = useCallback(async () => {
    try {
      await resumeGameUpdate(gameId);
    } catch (err) {
      halcyonToast.error("Could not resume download", {
        category: "Updater",
        description: formatReadableActivityError(
          err,
          "The paused update job could not be resumed right now."
        ),
      });
    }
  }, [gameId]);

  const cancel = useCallback(async () => {
    try {
      await cancelGameUpdate(gameId);
    } catch (err) {
      halcyonToast.error("Could not cancel update", {
        category: "Updater",
        description: formatReadableActivityError(
          err,
          "The active update job could not be stopped cleanly."
        ),
      });
    }
  }, [gameId]);

  const openPlatform = useCallback(
    async (action: "verify" | "update") => {
      const targetGameId = gameId;
      setActionBusy(true);
      const gameName = GAMES[targetGameId]?.shortName ?? targetGameId;
      try {
        const msg = await openGamePlatformUpdater(targetGameId, action);
        if (msg) {
          halcyonToast.success(`Opened ${gameName} launcher`, {
            category: "Updater",
            description: msg,
          });
        }
      } catch (err) {
        halcyonToast.error(`Could not open ${gameName} launcher`, {
          category: "Updater",
          description: formatReadableActivityError(
            err,
            "Verify the launcher or platform path in Settings → Paths."
          ),
        });
      } finally {
        if (currentGameIdRef.current === targetGameId) {
          setActionBusy(false);
        }
      }
    },
    [gameId]
  );

  return {
    info,
    job,
    verifyReport,
    recentlyCompleted,
    checking,
    actionBusy,
    checkError,
    refresh,
    runUpdate,
    runVerify,
    pause,
    resume,
    cancel,
    openPlatform,
  };
}

export function useAllGameUpdaters() {
  const [, setTick] = useState(0);
  const [checkingAll, setCheckingAll] = useState(false);

  useEffect(() => {
    ensureGlobalUpdaterEvents();
    const onUpdate = () => setTick((t) => t + 1);
    listeners.add(onUpdate);
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  const checkAll = useCallback(async (silent = false) => {
    if (!isTauriEnv()) return [];
    setCheckingAll(true);
    try {
      const list = await checkAllGameUpdates();
      setCachedGameUpdateInfos(list);
      return list;
    } catch (err) {
      if (!silent) {
        halcyonToast.error("Game update check failed", {
          category: "Updater",
          description: formatReadableActivityError(
            err,
            "Could not reach update servers for your installed games."
          ),
        });
      }
      return [];
    } finally {
      setCheckingAll(false);
    }
  }, []);

  const infos = Array.from(infoCache.values());
  const jobs = new Map(jobCache);
  const recentlyCompleted = new Map(recentlyCompletedCache);

  return { infos, jobs, recentlyCompleted, checkingAll, checkAll };
}

function isBlockingGameUpdaterJob(job?: GameUpdaterJobState): boolean {
  if (!job?.running) return false;
  return (
    job.action === "update" ||
    job.action === "repair" ||
    job.action === "install"
  );
}

/**
 * Returns true while the given game has an active running `update`, `repair`,
 * or `install` job (excludes background `predownload` and read-only `verify`).
 */
export function useGameUpdaterActive(gameId: GameId): boolean {
  const [active, setActive] = useState<boolean>(() =>
    isBlockingGameUpdaterJob(jobCache.get(gameId))
  );

  useEffect(() => {
    ensureGlobalUpdaterEvents();
    const sync = () => {
      const next = isBlockingGameUpdaterJob(jobCache.get(gameId));
      setActive((prev) => (prev === next ? prev : next));
    };
    sync();
    listeners.add(sync);
    return () => {
      listeners.delete(sync);
    };
  }, [gameId]);

  return active;
}

/* ===========================
   1. HERO CONTROL (GameDetailView)
=========================== */

export type GameUpdateHeroLayout = "inline" | "eyebrow" | "action" | "progress";

export function GameUpdateHeroControl({
  gameId,
  layout = "inline",
}: {
  gameId: GameId;
  layout?: GameUpdateHeroLayout;
}) {
  const { enableAnimations } = useVisualPrefs();
  const meta = GAMES[gameId] ?? GAMES.GenshinImpact;
  const {
    info,
    job,
    recentlyCompleted,
    checking,
    actionBusy,
    runUpdate,
    pause,
    resume,
    cancel,
    openPlatform,
  } = useGameUpdaterState(gameId);
  const [dismissedError, setDismissedError] = useState<string | null>(null);

  useTrackVisibleProgressCard(gameId, layout === "progress" && isTauriEnv());

  useEffect(() => {
    setDismissedError(null);
  }, [gameId, job?.error, job?.running]);

  if (!isTauriEnv()) return null;

  const providerLabel = info ? PROVIDER_SHORT_LABELS[info.provider] ?? info.provider : "";
  const hasNativeUpdate = Boolean(info?.supports_native_update && info?.update_available);
  const hasNativePredownload = Boolean(
    info?.supports_predownload && info?.predownload_available && !hasNativeUpdate
  );

  /* ---------- LAYOUT: EYEBROW (quiet borderless inline version metadata) ---------- */
  if (layout === "eyebrow") {
    if (!info) return null;
    const showUpdate = Boolean(info.update_available && info.latest_version);
    const showPredownload = Boolean(
      !showUpdate && info.predownload_available && info.predownload_version
    );
    const showInstalled = Boolean(
      !showUpdate && !showPredownload && info.installed_version
    );
    if (!showUpdate && !showPredownload && !showInstalled) return null;

    return (
      <span
        className="inline-flex items-center gap-x-2 whitespace-nowrap"
        title={
          info.status_note ??
          `${PROVIDER_FULL_LABELS[info.provider]} (${info.region.toUpperCase()})`
        }
      >
        <span className="text-[var(--text-subtle)]/70" aria-hidden="true">
          ·
        </span>
        {showUpdate ? (
          <span className="font-mono-tech tabular-nums-ui text-[#e2c275]">
            {info.installed_version
              ? `v${info.installed_version} → ${info.latest_version}`
              : `v${info.latest_version}`}
          </span>
        ) : showPredownload ? (
          <span className="inline-flex items-center gap-x-1.5 text-[#9db6d6]">
            <span className="font-mono-tech tabular-nums-ui">
              v{info.predownload_version}
            </span>
            <span className="text-[var(--text-subtle)]/70" aria-hidden="true">
              ·
            </span>
            <span>Pre-download ready</span>
          </span>
        ) : (
          <span className="font-mono-tech tabular-nums-ui text-[var(--text-subtle)]">
            v{info.installed_version}
          </span>
        )}
      </span>
    );
  }

  /* ---------- LAYOUT: ACTION (contextual hero action button only) ---------- */
  if (layout === "action") {
    if (job?.running || !info) return null;

    if (hasNativeUpdate) {
      return (
        <button
          type="button"
          disabled={actionBusy}
          onClick={() => void runUpdate("update")}
          title={
            info.download_bytes > 0
              ? `Download & patch ${meta.shortName} (${formatUpdaterBytes(info.download_bytes)})`
              : `Update ${meta.shortName}`
          }
          className="btn-press inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#d6b46a]/38 bg-[#d6b46a]/14 px-3.5 text-[12.5px] font-medium text-[#e6c989] hover:bg-[#d6b46a]/22 disabled:opacity-45"
        >
          <Download className="h-3.5 w-3.5 shrink-0" />
          <span>
            {info.latest_version ? `Update to ${info.latest_version}` : "Update"}
          </span>
          {info.download_bytes > 0 && (
            <span className="tabular-nums-ui text-[11px] opacity-80">
              ({formatUpdaterBytes(info.download_bytes)})
            </span>
          )}
        </button>
      );
    }

    if (hasNativePredownload) {
      return (
        <button
          type="button"
          disabled={actionBusy}
          onClick={() => void runUpdate("predownload")}
          title={`Pre-download upcoming ${meta.shortName} v${info.predownload_version ?? ""} resources`}
          className="btn-press inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#7e97b8]/35 bg-[#7e97b8]/14 px-3.5 text-[12.5px] font-medium text-[#a8c1e0] hover:bg-[#7e97b8]/22 disabled:opacity-45"
        >
          <Download className="h-3.5 w-3.5 shrink-0" />
          <span>Pre-download</span>
        </button>
      );
    }

    if (info.provider === "steam") {
      return (
        <div className="inline-flex shrink-0 items-center gap-2">
          {info.update_available && (
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void openPlatform("update")}
              title={`Open Steam to apply the pending ${meta.shortName} update`}
              className="btn-press inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#d6b46a]/38 bg-[#d6b46a]/14 px-3.5 text-[12.5px] font-medium text-[#e6c989] hover:bg-[#d6b46a]/22 disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>Update in Steam</span>
            </button>
          )}
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => void openPlatform("verify")}
            title="Open Steam file integrity verification"
            className="btn-press surface-card inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-45"
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span>Verify in Steam</span>
          </button>
        </div>
      );
    }

    if (
      info.provider === "launcher" &&
      gameId !== "SilverPalace" &&
      info.launcher_available
    ) {
      return (
        <button
          type="button"
          disabled={actionBusy}
          onClick={() => void openPlatform("update")}
          title={`Open ${meta.shortName} official launcher`}
          className="btn-press surface-card inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-45"
        >
          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
          <span>Open launcher</span>
        </button>
      );
    }

    return null;
  }

  /* ---------- LAYOUT: PROGRESS (full-width docked Cozy Dark progress card, 0px when idle) ---------- */
  if (layout === "progress") {
    const showRunning = Boolean(job?.running);
    const showCompleted = Boolean(!showRunning && recentlyCompleted);
    const showError = Boolean(
      !showRunning && !showCompleted && job?.error && dismissedError !== job.error
    );
    const open = showRunning || showCompleted || showError;

    return (
      <MeasuredCollapsePanel open={open} animated={enableAnimations}>
        <div className="pt-3">
          {showRunning && job ? (
            <UpdaterActiveJobCard
              job={job}
              info={info}
              accent={meta.accent}
              animated={enableAnimations}
              barSize="md"
              onPause={() => void pause()}
              onResume={() => void resume()}
              onCancel={() => void cancel()}
              className="w-full border-[var(--border-subtle)] bg-[var(--bg-surface)]/92"
            />
          ) : showCompleted && recentlyCompleted ? (
            <UpdaterCompletedJobCard
              entry={recentlyCompleted}
              animated={enableAnimations}
              barSize="md"
              className="w-full bg-[var(--bg-surface)]/92"
            />
          ) : showError && job?.error ? (
            <div className="flex w-full items-start justify-between gap-3 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)]/75 px-3.5 py-2.5 text-[12px] text-[var(--danger-text)]">
              <div className="flex min-w-0 items-start gap-2">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="leading-relaxed">
                  {formatReadableActivityError(job.error, "Update failed.")}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDismissedError(job.error)}
                title="Dismiss error"
                className="btn-press inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--danger-text)]/80 hover:bg-[var(--danger-hover)] hover:text-[var(--danger-text)]"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : null}
        </div>
      </MeasuredCollapsePanel>
    );
  }

  /* ---------- LAYOUT: INLINE (default, backward compatible) ---------- */
  if (job?.running) {
    return (
      <UpdaterActiveJobCard
        job={job}
        info={info}
        accent={meta.accent}
        animated={enableAnimations}
        barSize="sm"
        onPause={() => void pause()}
        onResume={() => void resume()}
        onCancel={() => void cancel()}
        className="w-full max-w-md"
      />
    );
  }

  // Initial check shimmer
  if (checking && !info) {
    return (
      <span className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/75 px-3 text-[11.5px] text-[var(--text-subtle)]">
        <PixelLoader variant="searching" size={12} />
        <span>Checking client…</span>
      </span>
    );
  }

  if (!info) return null;

  return (
    <div className="inline-flex flex-wrap items-center gap-2">
      {/* Subtle version + provider pill */}
      <span
        className={cn(
          "tabular-nums-ui inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px]",
          info.update_available
            ? "border-[#d6b46a]/30 bg-[#d6b46a]/10 text-[#e6c989]"
            : info.predownload_available
            ? "border-[#7e97b8]/30 bg-[#7e97b8]/10 text-[#9db6d6]"
            : "border-[var(--border-hairline)] bg-[var(--bg-canvas)]/80 text-[var(--text-muted)]"
        )}
        title={info.status_note ?? `${PROVIDER_FULL_LABELS[info.provider]} (${info.region.toUpperCase()})`}
      >
        <span className="font-mono-tech">
          {info.update_available && info.latest_version ? (
            <>
              Update {info.installed_version ? `${info.installed_version} → ` : ""}
              <strong className="font-semibold text-[#f0d89e]">
                {info.latest_version}
              </strong>
            </>
          ) : info.predownload_available && info.predownload_version ? (
            <>Pre-download v{info.predownload_version}</>
          ) : info.installed_version ? (
            <>v{info.installed_version}</>
          ) : (
            <>{info.install_dir ? "Client detected" : "Not detected"}</>
          )}
        </span>
        <span className="rounded-md bg-[var(--bg-surface)]/90 px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-subtle)]">
          {providerLabel}
        </span>
      </span>

      {/* Primary contextual action */}
      {hasNativeUpdate && (
        <button
          type="button"
          disabled={actionBusy}
          onClick={() => void runUpdate("update")}
          title={
            info.download_bytes > 0
              ? `Download & patch ${meta.shortName} (${formatUpdaterBytes(info.download_bytes)})`
              : `Update ${meta.shortName}`
          }
          className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#d6b46a]/38 bg-[#d6b46a]/14 px-3.5 text-[12.5px] font-medium text-[#e6c989] hover:bg-[#d6b46a]/22 disabled:opacity-45"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Update</span>
          {info.download_bytes > 0 && (
            <span className="tabular-nums-ui text-[11px] opacity-80">
              ({formatUpdaterBytes(info.download_bytes)})
            </span>
          )}
        </button>
      )}

      {hasNativePredownload && (
        <button
          type="button"
          disabled={actionBusy}
          onClick={() => void runUpdate("predownload")}
          title={`Pre-download upcoming ${meta.shortName} v${info.predownload_version ?? ""} resources`}
          className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#7e97b8]/35 bg-[#7e97b8]/14 px-3.5 text-[12.5px] font-medium text-[#a8c1e0] hover:bg-[#7e97b8]/22 disabled:opacity-45"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Pre-download</span>
        </button>
      )}

      {info.provider === "steam" && info.update_available && (
        <button
          type="button"
          disabled={actionBusy}
          onClick={() => void openPlatform("update")}
          title={`Open Steam to apply the pending ${meta.shortName} update`}
          className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#d6b46a]/38 bg-[#d6b46a]/14 px-3.5 text-[12.5px] font-medium text-[#e6c989] hover:bg-[#d6b46a]/22 disabled:opacity-45"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Update in Steam</span>
        </button>
      )}

      {info.provider === "steam" && (
        <button
          type="button"
          disabled={actionBusy}
          onClick={() => void openPlatform("verify")}
          title="Open Steam file integrity verification"
          className="btn-press surface-card inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-45"
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>Verify in Steam</span>
        </button>
      )}

      {info.provider === "launcher" &&
        gameId !== "SilverPalace" &&
        info.launcher_available && (
        <button
          type="button"
          disabled={actionBusy}
          onClick={() => void openPlatform("update")}
          title={`Open ${meta.shortName} official launcher`}
          className="btn-press surface-card inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-45"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span>Open launcher</span>
        </button>
      )}
    </div>
  );
}

/* ===========================
   2. FILES & INTEGRITY CARD (InGameSettingsTab)
=========================== */

function IssueKindBadge({ kind }: { kind: VerifyFileIssue["kind"] }) {
  if (kind === "missing") {
    return (
      <span className="rounded-full bg-[#d6b46a]/14 px-2 py-0.5 text-[10px] font-medium text-[#e6c989]">
        Missing
      </span>
    );
  }
  if (kind === "size_mismatch") {
    return (
      <span className="rounded-full bg-[#eba5ad]/14 px-2 py-0.5 text-[10px] font-medium text-[#eba5ad]">
        Size mismatch
      </span>
    );
  }
  return (
    <span className="rounded-full bg-[#eba5ad]/14 px-2 py-0.5 text-[10px] font-medium text-[#eba5ad]">
      Hash mismatch
    </span>
  );
}

export function GameFilesIntegrityCard({ gameId }: { gameId: GameId }) {
  const { enableAnimations } = useVisualPrefs();
  const meta = GAMES[gameId] ?? GAMES.GenshinImpact;
  const {
    info,
    job,
    verifyReport,
    recentlyCompleted,
    checking,
    actionBusy,
    checkError,
    refresh,
    runUpdate,
    runVerify,
    pause,
    resume,
    cancel,
    openPlatform,
  } = useGameUpdaterState(gameId);

  useTrackVisibleProgressCard(gameId, isTauriEnv());

  const [selectedVoices, setSelectedVoices] = useState<string[]>([]);
  const [voicesDirty, setVoicesDirty] = useState(false);
  const [issuesOpen, setIssuesOpen] = useState(false);

  // Sync default voice packs from backend info until user customizes them
  useEffect(() => {
    setVoicesDirty(false);
    setIssuesOpen(false);
  }, [gameId]);

  useEffect(() => {
    if (!info || voicesDirty) return;
    if (info.installed_voice_packs.length > 0) {
      setSelectedVoices(info.installed_voice_packs);
    } else if (info.available_voice_packs.length > 0) {
      setSelectedVoices(
        info.available_voice_packs.includes("en-us")
          ? ["en-us"]
          : [info.available_voice_packs[0]]
      );
    } else {
      setSelectedVoices([]);
    }
  }, [info, voicesDirty]);

  const toggleVoice = (pack: string) => {
    setVoicesDirty(true);
    setSelectedVoices((prev) =>
      prev.includes(pack)
        ? prev.length > 1
          ? prev.filter((p) => p !== pack)
          : prev
        : [...prev, pack]
    );
  };

  const voiceArg = useMemo(
    () => (selectedVoices.length > 0 ? selectedVoices : undefined),
    [selectedVoices]
  );

  if (!isTauriEnv()) return null;

  const isRunning = Boolean(job?.running);
  const providerFull = info ? PROVIDER_FULL_LABELS[info.provider] : "Detecting…";
  const regionLabel = info ? (info.region === "cn" ? "CN" : "Global") : null;
  const issueCount = verifyReport?.issues.length ?? 0;

  return (
    <section className="surface-card rounded-xl overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-icon-well)]"
            style={{ color: meta.accent }}
          >
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[13.5px] font-medium text-[var(--text-primary)]">
                Game Client &amp; File Integrity
              </h3>
              <span className="rounded-full bg-white/[0.05] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                {providerFull}
              </span>
              {regionLabel && (
                <span
                  className="font-mono-tech rounded-full px-2 py-0.5 text-[10px] font-medium"
                  style={{
                    backgroundColor: `${meta.accent}1a`,
                    color: meta.accent,
                  }}
                >
                  {regionLabel}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
              {info?.provider === "launcher"
                ? "Updates and file verification are handled by the official launcher."
                : info?.provider === "emulator"
                ? "Updates and installs are managed inside your Android emulator."
                : "Check for client patches, pre-download upcoming versions, or verify & repair game files."}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={checking || isRunning}
          onClick={() => void refresh(false)}
          className="btn-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-45"
        >
          {checking ? (
            <PixelLoader variant="searching" size={12} />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          <span>{checking ? "Checking…" : "Check for Updates"}</span>
        </button>
      </div>

      {/* Body */}
      <div className="space-y-3.5 p-4">
        {/* Version & size telemetry strip */}
        <div className="surface-segmented-strip tabular-nums-ui flex flex-wrap items-center divide-x divide-[var(--border-hairline)] overflow-hidden rounded-lg text-[11.5px] text-[var(--text-muted)]">
          <span className="inline-flex items-center gap-1.5 px-3 py-2">
            <span className="text-[var(--text-subtle)]">Installed</span>
            <strong className="font-mono-tech font-medium text-[var(--text-primary)]">
              {info?.installed_version ? `v${info.installed_version}` : "Not detected"}
            </strong>
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-2">
            <span className="text-[var(--text-subtle)]">Latest</span>
            <strong
              className={cn(
                "font-mono-tech font-medium",
                info?.update_available
                  ? "text-[#e6c989]"
                  : info?.latest_version
                  ? "text-[#82be90]"
                  : "text-[var(--text-secondary)]"
              )}
            >
              {info?.latest_version ? `v${info.latest_version}` : "—"}
            </strong>
          </span>
          {info?.predownload_available && info.predownload_version && (
            <span className="inline-flex items-center gap-1.5 px-3 py-2">
              <span className="text-[var(--text-subtle)]">Pre-download</span>
              <strong className="font-mono-tech font-medium text-[#9db6d6]">
                v{info.predownload_version}
              </strong>
            </span>
          )}
          {info && info.download_bytes > 0 && (
            <span className="inline-flex items-center gap-1.5 px-3 py-2">
              <span className="text-[var(--text-subtle)]">Patch size</span>
              <strong className="font-medium text-[var(--text-primary)]">
                {formatUpdaterBytes(info.download_bytes)}
              </strong>
              {info.unpacked_bytes > 0 && (
                <span className="text-[10.5px] text-[var(--text-subtle)]">
                  ({formatUpdaterBytes(info.unpacked_bytes)} unpacked)
                </span>
              )}
            </span>
          )}
        </div>

        {/* Install path & status note */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 px-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
            <span
              className="font-mono-tech text-[11.5px] text-[var(--text-secondary)] truncate"
              title={info?.install_dir ?? "Install directory not configured"}
            >
              {info?.install_dir ?? "Install directory not detected — set path in Settings → Games & Paths"}
            </span>
          </div>
          {info?.status_note && (
            <span className="text-[11px] text-[var(--text-subtle)]">
              {info.status_note}
            </span>
          )}
        </div>

        {checkError && (
          <div className="flex items-start gap-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)]/70 px-3 py-2 text-[12px] text-[var(--danger-text)]">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{checkError}</span>
          </div>
        )}

        {/* Voiceover pack selector pills */}
        {info && info.available_voice_packs.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 text-[12px] text-[var(--text-muted)]">
              <Languages className="h-3.5 w-3.5 text-[var(--text-subtle)]" />
              <span>Voiceover packs</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {info.available_voice_packs.map((pack) => {
                const key = pack.toLowerCase();
                const vm = VOICE_PACK_META[key] ?? {
                  short: pack.toUpperCase(),
                  label: pack,
                };
                const active = selectedVoices.includes(pack);
                const installed = info.installed_voice_packs.includes(pack);
                return (
                  <button
                    key={pack}
                    type="button"
                    disabled={isRunning}
                    onClick={() => toggleVoice(pack)}
                    title={`${vm.label}${installed ? " (installed)" : ""}`}
                    className={cn(
                      "btn-press inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition-colors disabled:opacity-45",
                      active
                        ? "border-[var(--border-strong)] bg-[var(--seg-active-bg)] text-[var(--text-primary)]"
                        : "border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    )}
                    style={
                      active
                        ? {
                            borderColor: `${meta.accent}55`,
                            backgroundColor: `${meta.accent}18`,
                            color: meta.accent,
                          }
                        : undefined
                    }
                  >
                    <span>{vm.short}</span>
                    {installed && (
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{
                          backgroundColor: active ? meta.accent : "#82be90",
                        }}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Live job progress & completion dwell panel */}
        <MeasuredCollapsePanel
          open={Boolean(job?.running || recentlyCompleted)}
          animated={enableAnimations}
        >
          {job?.running ? (
            <UpdaterActiveJobCard
              job={job}
              info={info}
              accent={meta.accent}
              animated={enableAnimations}
              barSize="md"
              onPause={() => void pause()}
              onResume={() => void resume()}
              onCancel={() => void cancel()}
            />
          ) : recentlyCompleted ? (
            <UpdaterCompletedJobCard
              entry={recentlyCompleted}
              animated={enableAnimations}
              barSize="md"
            />
          ) : null}
        </MeasuredCollapsePanel>

        {/* Last job error */}
        {job?.error && !job.running && (
          <div className="flex items-start gap-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)]/75 px-3 py-2 text-[12px] text-[var(--danger-text)]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              {formatReadableActivityError(job.error, "Update failed.")}
            </span>
          </div>
        )}

        {/* Action buttons */}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {info?.supports_native_update && (
            <>
              {info.update_available ? (
                <button
                  type="button"
                  disabled={isRunning || actionBusy}
                  onClick={() => void runUpdate("update", voiceArg)}
                  className="btn-press btn-tactile inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>
                    Update to v{info.latest_version ?? "latest"}
                  </span>
                </button>
              ) : !info.install_dir ? (
                <button
                  type="button"
                  disabled={isRunning || actionBusy}
                  onClick={() => void runUpdate("install", voiceArg)}
                  className="btn-press btn-tactile inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Install client</span>
                </button>
              ) : null}

              {info.supports_predownload && info.predownload_available && (
                <button
                  type="button"
                  disabled={isRunning || actionBusy}
                  onClick={() => void runUpdate("predownload", voiceArg)}
                  className="btn-press inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#7e97b8]/35 bg-[#7e97b8]/14 px-3 text-[12.5px] font-medium text-[#a8c1e0] hover:bg-[#7e97b8]/22 disabled:opacity-45"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Pre-download v{info.predownload_version}</span>
                </button>
              )}
            </>
          )}

          {info?.supports_verify && (
            <>
              <button
                type="button"
                disabled={isRunning || actionBusy || !info.install_dir}
                onClick={() => void runVerify(false, voiceArg)}
                title="Scan game files against official manifest without modifying files"
                className="btn-press inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-45"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Verify only</span>
              </button>
              <button
                type="button"
                disabled={isRunning || actionBusy || !info.install_dir}
                onClick={() => void runVerify(true, voiceArg)}
                title="Scan game files and automatically re-download any missing or corrupted files"
                className="btn-press inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:opacity-45"
              >
                <Wrench className="h-3.5 w-3.5" style={{ color: meta.accent }} />
                <span>Verify &amp; Repair Files</span>
              </button>
            </>
          )}

          {info?.provider === "steam" && info.update_available && (
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void openPlatform("update")}
              className="btn-press btn-tactile inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Update in Steam</span>
              <ExternalLink className="h-3 w-3 opacity-70" />
            </button>
          )}

          {info?.provider === "steam" && (
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void openPlatform("verify")}
              className="btn-press inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:opacity-45"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Verify in Steam</span>
              <ExternalLink className="h-3 w-3 text-[var(--text-subtle)]" />
            </button>
          )}

          {info?.provider === "launcher" && (
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void openPlatform("update")}
              className="btn-press inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:opacity-45"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open Official Launcher</span>
            </button>
          )}
        </div>

        {/* Verify Report Summary Strip */}
        {verifyReport && (
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/65 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
              <NumberFlowGroup>
                <div className="tabular-nums-ui flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px]">
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 font-medium text-[var(--text-primary)]">
                    {issueCount === 0 && !verifyReport.cancelled ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#82be90]" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#d6b46a]" />
                    )}
                    <span className="inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                      <span>Verified</span>
                      <strong className="inline-flex items-center whitespace-nowrap shrink-0 text-[#82be90]">
                        <NumberFlow
                          value={verifyReport.verified_files}
                          animated={enableAnimations}
                          {...tickerFlowTimings}
                          className="inline-flex items-center whitespace-nowrap shrink-0 tabular-nums-ui"
                        />
                      </strong>
                      <span className="text-[var(--text-subtle)]">/</span>
                      <NumberFlow
                        value={verifyReport.total_files}
                        animated={enableAnimations}
                        {...tickerFlowTimings}
                        className="inline-flex items-center whitespace-nowrap shrink-0 tabular-nums-ui"
                      />
                    </span>
                  </span>

                  <span className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-[var(--text-muted)]">
                    <span>Missing:</span>
                    <strong
                      className={cn(
                        "inline-flex items-center whitespace-nowrap shrink-0",
                        verifyReport.missing_files > 0
                          ? "text-[#e6c989]"
                          : "text-[var(--text-secondary)]"
                      )}
                    >
                      <NumberFlow
                        value={verifyReport.missing_files}
                        animated={enableAnimations}
                        {...tickerFlowTimings}
                        className="inline-flex items-center whitespace-nowrap shrink-0 tabular-nums-ui"
                      />
                    </strong>
                  </span>

                  <span className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-[var(--text-muted)]">
                    <span>Corrupted:</span>
                    <strong
                      className={cn(
                        "inline-flex items-center whitespace-nowrap shrink-0",
                        verifyReport.corrupted_files > 0
                          ? "text-[#eba5ad]"
                          : "text-[var(--text-secondary)]"
                      )}
                    >
                      <NumberFlow
                        value={verifyReport.corrupted_files}
                        animated={enableAnimations}
                        {...tickerFlowTimings}
                        className="inline-flex items-center whitespace-nowrap shrink-0 tabular-nums-ui"
                      />
                    </strong>
                  </span>

                  {verifyReport.repair_bytes > 0 && (
                    <span className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-[var(--text-muted)]">
                      <span>Repair size:</span>
                      <strong className="inline-flex items-center whitespace-nowrap shrink-0 text-[var(--text-primary)]">
                        <AnimatedUpdaterBytes
                          bytes={verifyReport.repair_bytes}
                          animated={enableAnimations}
                        />
                      </strong>
                    </span>
                  )}

                  {verifyReport.repaired_files > 0 && (
                    <span className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-full bg-[#82be90]/12 px-2 py-0.5 text-[10.5px] font-medium text-[#82be90]">
                      <span>Repaired</span>
                      <NumberFlow
                        value={verifyReport.repaired_files}
                        animated={enableAnimations}
                        {...tickerFlowTimings}
                        className="inline-flex items-center whitespace-nowrap shrink-0 tabular-nums-ui"
                      />
                      <span>files</span>
                    </span>
                  )}

                  {verifyReport.cancelled && (
                    <span className="inline-flex items-center whitespace-nowrap shrink-0 rounded-full bg-white/[0.05] px-2 py-0.5 text-[10.5px] text-[var(--text-subtle)]">
                      Cancelled
                    </span>
                  )}

                  <span className="inline-flex items-center whitespace-nowrap shrink-0 text-[10.5px] text-[var(--text-subtle)]">
                    {(verifyReport.duration_ms / 1000).toFixed(1)}s
                  </span>
                </div>
              </NumberFlowGroup>

              <div className="flex items-center gap-2 shrink-0">
                {issueCount > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setIssuesOpen((v) => !v)}
                      className="btn-press inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    >
                      <ChevronDown
                        className={cn(
                          "h-3 w-3 transition-transform duration-150",
                          issuesOpen ? "" : "-rotate-90"
                        )}
                      />
                      <span>
                        {issuesOpen ? "Hide" : "Show"} {issueCount} flagged
                      </span>
                    </button>
                    {info?.supports_verify && (
                      <button
                        type="button"
                        disabled={isRunning || actionBusy}
                        onClick={() => void runVerify(true, voiceArg)}
                        className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md border border-[#d6b46a]/35 bg-[#d6b46a]/14 px-2.5 text-[11.5px] font-medium text-[#e6c989] hover:bg-[#d6b46a]/22 disabled:opacity-45"
                      >
                        <Wrench className="h-3 w-3" />
                        <span>
                          Repair {issueCount}{" "}
                          {issueCount === 1 ? "file" : "files"}
                        </span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Collapsible virtualized flagged files list */}
            <MeasuredCollapsePanel
              open={issuesOpen && issueCount > 0}
              animated={enableAnimations}
              className="border-t border-[var(--border-subtle)]"
            >
              <VirtualizedVerifyIssuesList issues={verifyReport.issues} />
            </MeasuredCollapsePanel>
          </div>
        )}
      </div>
    </section>
  );
}

/* ===========================
   3. GAME CLIENTS SECTION (UpdatesView)
=========================== */

export interface GameClientsUpdatesSectionProps {
  enabledGames?: GameId[];
}

export function GameClientsUpdatesSection({
  enabledGames,
}: GameClientsUpdatesSectionProps = {}) {
  const { enableAnimations } = useVisualPrefs();
  const { infos, jobs, recentlyCompleted, checkingAll, checkAll } =
    useAllGameUpdaters();
  const [batchUpdatingGames, setBatchUpdatingGames] = useState(false);
  const [busyGameId, setBusyGameId] = useState<string | null>(null);
  const autoCheckedRef = useRef(false);

  const enabledSet = useMemo(
    () => (enabledGames ? new Set<string>(enabledGames) : null),
    [enabledGames]
  );

  useEffect(() => {
    if (!isTauriEnv()) return;
    const trackedIds = enabledGames ?? GAME_LIST.map((g) => g.id);
    const cleanups = trackedIds.map((id) => registerVisibleProgressCard(id));
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [enabledGames]);

  useEffect(() => {
    if (!isTauriEnv() || autoCheckedRef.current) return;
    autoCheckedRef.current = true;
    if (infos.length === 0) {
      void checkAll(true);
    } else if (!enabledSet || enabledSet.has("SilverPalace")) {
      // The client cache can outlive Launcher.exe. Recheck local files on entry.
      const previous = infoCache.get("SilverPalace");
      void checkGameUpdate("SilverPalace").then((fresh) => {
        if (infoCache.get("SilverPalace") === previous) setCachedGameUpdateInfo(fresh);
      }).catch(() => {});
    }
  }, [checkAll, enabledSet, infos.length]);

  const orderedInfos = useMemo(() => {
    const map = new Map<string, GameUpdateInfo>();
    for (const info of infos) {
      if (enabledSet && !enabledSet.has(info.game_id)) continue;
      map.set(info.game_id, info);
    }
    const ordered: GameUpdateInfo[] = [];
    for (const g of GAME_LIST) {
      if (enabledSet && !enabledSet.has(g.id)) continue;
      const found = map.get(g.id);
      if (found) ordered.push(found);
    }
    for (const info of infos) {
      if (enabledSet && !enabledSet.has(info.game_id)) continue;
      if (!ordered.some((o) => o.game_id === info.game_id)) {
        ordered.push(info);
      }
    }
    return ordered;
  }, [infos, enabledSet]);

  const outdatedNative = useMemo(
    () =>
      orderedInfos.filter(
        (info) => info.supports_native_update && info.update_available
      ),
    [orderedInfos]
  );

  const handleUpdateAllOutdated = async () => {
    if (batchUpdatingGames || outdatedNative.length === 0) return;
    setBatchUpdatingGames(true);
    try {
      for (const info of outdatedNative) {
        try {
          clearRecentlyCompleted(info.game_id, false);
          const job = await startGameUpdate(info.game_id, "update");
          jobCache.set(info.game_id, job);
          notifyStore();
        } catch (err) {
          const gameName =
            GAMES[info.game_id as GameId]?.name ??
            GAMES[info.game_id as GameId]?.shortName ??
            info.game_id;
          halcyonToast.error(`Could not start ${gameName} update`, {
            category: "Updater",
            description: formatReadableActivityError(
              err,
              "Failed to queue this client update."
            ),
          });
        }
      }
    } finally {
      setBatchUpdatingGames(false);
    }
  };

  const handleStartSingle = async (
    gameId: string,
    mode: "update" | "predownload" | "install"
  ) => {
    setBusyGameId(gameId);
    try {
      clearRecentlyCompleted(gameId, false);
      const job = await startGameUpdate(gameId, mode);
      jobCache.set(gameId, job);
      notifyStore();
    } catch (err) {
      const gameName = GAMES[gameId as GameId]?.shortName ?? gameId;
      halcyonToast.error(`Could not start ${gameName} update`, {
        category: "Updater",
        description: formatReadableActivityError(
          err,
          "Failed to start the download. Check your connection and disk space."
        ),
      });
    } finally {
      setBusyGameId(null);
    }
  };

  const handleVerifySingle = async (gameId: string) => {
    setBusyGameId(gameId);
    try {
      clearRecentlyCompleted(gameId, false);
      const job = await verifyGameFiles(gameId, true);
      jobCache.set(gameId, job);
      notifyStore();
    } catch (err) {
      const gameName = GAMES[gameId as GameId]?.shortName ?? gameId;
      halcyonToast.error(`Could not verify ${gameName} files`, {
        category: "Updater",
        description: formatReadableActivityError(
          err,
          "Unable to inspect this game's installation folder."
        ),
      });
    } finally {
      setBusyGameId(null);
    }
  };

  const handlePlatformAction = async (
    gameId: string,
    action: "verify" | "update"
  ) => {
    setBusyGameId(gameId);
    const gameName = GAMES[gameId as GameId]?.shortName ?? gameId;
    try {
      const msg = await openGamePlatformUpdater(gameId, action);
      if (msg) {
        halcyonToast.success(`Opened ${gameName} launcher`, {
          category: "Updater",
          description: msg,
        });
      }
    } catch (err) {
      halcyonToast.error(`Could not open ${gameName} launcher`, {
        category: "Updater",
        description: formatReadableActivityError(
          err,
          "Verify the launcher or platform path in Settings → Paths."
        ),
      });
    } finally {
      setBusyGameId(null);
    }
  };

  if (!isTauriEnv()) return null;

  return (
    <section className="mt-6">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[13.5px] font-medium text-[var(--text-primary)]">
            Game Clients
          </h2>
          <p className="text-[11.5px] text-[var(--text-muted)]">
            Built-in client patching, pre-downloads, and file verification across your installed games.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {outdatedNative.length > 0 && (
            <button
              type="button"
              disabled={batchUpdatingGames || checkingAll}
              onClick={() => void handleUpdateAllOutdated()}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#d6b46a]/35 bg-[#d6b46a]/12 px-3 text-[12px] font-medium text-[#e6c989] hover:bg-[#d6b46a]/20 disabled:opacity-45"
            >
              {batchUpdatingGames ? (
                <PixelLoader variant="downloading" color="#e6c989" size={12} />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span className="inline-flex items-center whitespace-nowrap shrink-0">
                Update all outdated (
                <NumberFlow
                  value={outdatedNative.length}
                  animated={enableAnimations}
                  {...tickerFlowTimings}
                  className="inline-flex items-center whitespace-nowrap shrink-0 tabular-nums-ui"
                />
                )
              </span>
            </button>
          )}
          <button
            type="button"
            disabled={checkingAll}
            onClick={() => void checkAll(false)}
            className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-45"
          >
            {checkingAll ? (
              <PixelLoader variant="searching" size={12} />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>{checkingAll ? "Checking…" : "Check all games"}</span>
          </button>
        </div>
      </div>

      {checkingAll && orderedInfos.length === 0 ? (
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
              </div>
            </div>
          ))}
        </div>
      ) : enabledGames && enabledGames.length === 0 ? (
        <div className="surface-card rounded-xl px-5 py-7 text-center text-[12.5px] text-[var(--text-muted)]">
          No games are currently enabled. Turn on games in{" "}
          <strong className="text-[var(--text-primary)]">Settings → Games &amp; Paths</strong>{" "}
          to track client updates here.
        </div>
      ) : orderedInfos.length === 0 ? (
        <div className="surface-card rounded-xl px-5 py-7 text-center text-[12.5px] text-[var(--text-muted)]">
          Click <strong className="text-[var(--text-primary)]">Check all games</strong> to inspect installed game client versions and available patches.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {orderedInfos.map((info) => {
            const gameMeta = GAMES[info.game_id as GameId];
            const accent = gameMeta?.accent ?? "#d6b46a";
            const name = gameMeta?.name ?? info.game_id;
            const job = jobs.get(info.game_id) ?? null;
            const completed = recentlyCompleted.get(info.game_id) ?? null;
            const isRunning = Boolean(job?.running);
            const isBusy = busyGameId === info.game_id;
            const isInstalled = Boolean(info.install_dir || info.installed_version);
            const isVerifiedUpToDate =
              isInstalled &&
              info.latest_version != null &&
              info.provider !== "launcher" &&
              info.provider !== "emulator";
            const providerShort =
              PROVIDER_SHORT_LABELS[info.provider] ?? info.provider;
            const statusSubtitle = info.status_note
              ? info.status_note.replace(/\s+/g, " ").trim()
              : info.install_dir
              ? "Client detected"
              : "Not detected";

            const hasNativeUpdateAction =
              info.supports_native_update && info.update_available;
            const hasNativePredownloadAction =
              info.supports_predownload && info.predownload_available;
            const hasNativeVerifyAction = Boolean(
              info.supports_verify && info.install_dir
            );
            const hasSteamUpdateAction =
              info.provider === "steam" && info.update_available;
            const hasSteamVerifyAction = info.provider === "steam";
            const hasLauncherAction =
              info.provider === "launcher" && info.launcher_available === true;
            const missingPalaceLauncher =
              info.game_id === "SilverPalace" && !hasLauncherAction;
            const hasAnyAction =
              !isRunning &&
              (hasNativeUpdateAction ||
                hasNativePredownloadAction ||
                hasNativeVerifyAction ||
                hasSteamUpdateAction ||
                hasSteamVerifyAction ||
                hasLauncherAction);

            return (
              <div
                key={info.game_id}
                className={cn(
                  "surface-card rounded-xl p-3.5 flex flex-col justify-between gap-2.5",
                  (isRunning || completed) && "md:col-span-2"
                )}
              >
                {/* Header row: game identity on left, truthful status pill on right */}
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: accent }}
                      />
                      <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                        {name}
                      </span>
                    </div>

                    {!isRunning && (
                      <div className="shrink-0">
                        {info.update_available ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#d6b46a]/14 px-2 py-0.5 text-[10.5px] font-medium text-[#e6c989]">
                            <Download className="h-2.5 w-2.5" />
                            Update available
                          </span>
                        ) : info.predownload_available ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#7e97b8]/14 px-2 py-0.5 text-[10.5px] font-medium text-[#9db6d6]">
                            <Download className="h-2.5 w-2.5" />
                            Pre-download ready
                          </span>
                        ) : hasLauncherAction || missingPalaceLauncher ? (
                          <span className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-glyph-well)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                            {missingPalaceLauncher
                              ? isInstalled ? "Client only" : "Launcher missing"
                              : isInstalled ? "Launcher managed" : "Launcher ready"}
                          </span>
                        ) : info.provider === "emulator" && isInstalled ? (
                          <span className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-glyph-well)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                            Emulator managed
                          </span>
                        ) : isVerifiedUpToDate ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#82be90]/12 px-2 py-0.5 text-[10.5px] font-medium text-[var(--tone-success)]">
                            <CheckCircle2 className="h-2.5 w-2.5" />
                            Up to date
                          </span>
                        ) : isInstalled ? (
                          <span className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-glyph-well)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                            Installed
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-[var(--bg-glyph-well)] px-2 py-0.5 text-[10.5px] text-[var(--text-subtle)]">
                            Not installed
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Provider / region + version or status line */}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-[var(--text-muted)] min-w-0">
                    <span className="shrink-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-glyph-well)] px-1.5 py-[1px] text-[10px] font-medium text-[var(--text-subtle)]">
                      {providerShort} · {info.region.toUpperCase()}
                    </span>

                    {missingPalaceLauncher ? (
                      <span className="text-[var(--text-subtle)]">
                        {info.installed_version && `v${info.installed_version} · `}
                        {SILVER_PALACE_PATH_HINT}
                      </span>
                    ) : info.update_available && info.latest_version ? (
                      <span className="font-mono-tech tabular-nums-ui truncate">
                        {info.installed_version
                          ? `v${info.installed_version}`
                          : "Not installed"}{" "}
                        <span className="text-[var(--text-subtle)]">→</span>{" "}
                        <span className="font-medium text-[#e6c989]">
                          v{info.latest_version}
                        </span>
                        {info.download_bytes > 0 && (
                          <span className="ml-1.5 text-[var(--text-subtle)]">
                            ({formatUpdaterBytes(info.download_bytes)})
                          </span>
                        )}
                      </span>
                    ) : info.installed_version ? (
                      <span className="font-mono-tech tabular-nums-ui truncate">
                        v{info.installed_version}
                        {info.predownload_available && info.predownload_version && (
                          <span className="ml-1.5 text-[#9db6d6]">
                            · Pre-download v{info.predownload_version}
                          </span>
                        )}
                      </span>
                    ) : (
                      <span
                        className="truncate text-[var(--text-subtle)]"
                        title={statusSubtitle}
                      >
                        {statusSubtitle}
                      </span>
                    )}
                  </div>
                </div>

                {/* Compact action bar */}
                {hasAnyAction && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {hasNativeUpdateAction && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleStartSingle(info.game_id, "update")}
                        className="btn-press btn-tactile inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-2.5 text-[11.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
                      >
                        <Download className="h-3 w-3" />
                        <span>Update</span>
                      </button>
                    )}

                    {hasNativePredownloadAction && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handleStartSingle(info.game_id, "predownload")
                        }
                        className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg border border-[#7e97b8]/35 bg-[#7e97b8]/14 px-2.5 text-[11.5px] font-medium text-[#a8c1e0] hover:bg-[#7e97b8]/22 disabled:opacity-45"
                      >
                        <Download className="h-3 w-3" />
                        <span>Pre-download</span>
                      </button>
                    )}

                    {hasNativeVerifyAction && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleVerifySingle(info.game_id)}
                        title="Verify & repair game files"
                        className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-45"
                      >
                        <ShieldCheck className="h-3 w-3" />
                        <span>Verify</span>
                      </button>
                    )}

                    {hasSteamUpdateAction && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handlePlatformAction(info.game_id, "update")
                        }
                        className="btn-press btn-tactile inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-2.5 text-[11.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
                      >
                        <Download className="h-3 w-3" />
                        <span>Update in Steam</span>
                      </button>
                    )}

                    {hasSteamVerifyAction && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handlePlatformAction(info.game_id, "verify")
                        }
                        className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-45"
                      >
                        <ShieldCheck className="h-3 w-3" />
                        <span>Verify in Steam</span>
                      </button>
                    )}

                    {hasLauncherAction && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handlePlatformAction(info.game_id, "update")
                        }
                        className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-45"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>Open launcher</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Live inline job progress & completion dwell */}
                <MeasuredCollapsePanel
                  open={Boolean(isRunning || completed)}
                  animated={enableAnimations}
                >
                  {isRunning && job ? (
                    <UpdaterActiveJobCard
                      job={job}
                      info={info}
                      accent={accent}
                      animated={enableAnimations}
                      barSize="sm"
                      onPause={() => void pauseGameUpdate(info.game_id)}
                      onResume={() => void resumeGameUpdate(info.game_id)}
                      onCancel={() => void cancelGameUpdate(info.game_id)}
                    />
                  ) : completed ? (
                    <UpdaterCompletedJobCard
                      entry={completed}
                      animated={enableAnimations}
                      barSize="sm"
                    />
                  ) : null}
                </MeasuredCollapsePanel>

                {job?.error && !job.running && (
                  <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--danger-text)]">
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                    <span className="truncate">
                      {formatReadableActivityError(job.error, "Update failed.")}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
