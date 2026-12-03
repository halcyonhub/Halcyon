import { useEffect, useMemo, useState } from "react";
import NumberFlow from "@number-flow/react";
import { AnimatePresence, motion } from "motion/react";
import {
  Bell,
  CheckCircle2,
  AlertTriangle,
  Info,
  XCircle,
  X,
  Trash2,
  Play,
} from "./icons";
import { DitherTexture } from "./DitherTexture";
import { DotMatrixBar } from "./DotMatrixBar";
import { PixelLoader } from "./PixelLoader";
import { SegmentedControl } from "./SegmentedControl";
import {
  cancelBackgroundDownload,
  pauseBackgroundDownload,
  resumeBackgroundDownload,
  useBackgroundDownloads,
  type BackgroundDownloadItem,
} from "../lib/backgroundDownloads";
import { formatBytes, formatElapsed, formatSpeed } from "../lib/activityToast";
import {
  HALCYON_TOAST_TONES,
  clearToastHistory,
  markAllToastHistoryRead,
  removeToastHistoryEntry,
  useSonnerHistorySync,
  useToastHistory,
  type ActivityLogEntry,
} from "../lib/halcyonToast";
import {
  collapseRevealVariants,
  deckSpring,
  gentleEase,
  tickerFlowTimings,
} from "../lib/motion";
import {
  GAMES,
  cn,
  formatClockTime,
  formatRelativeTimestamp,
  type GameId,
} from "../lib/utils";

export type NotificationKind = "success" | "info" | "warning" | "error";

export interface AppNotification {
  id: string;
  title: string;
  detail?: string;
  kind: NotificationKind;
  timestamp: string;
  read: boolean;
}

interface NotificationTrayProps {
  open: boolean;
  notifications: AppNotification[];
  onClose: () => void;
  onClearAll: () => void;
  onDismissOne: (id: string) => void;
  onNavigateToGame?: (gameId: GameId) => void;
  onNavigateToUpdates?: () => void;
}

const QUIET_ASCII_ART = [
  "          ·  .   ✦   .  ·          ",
  "       .  ·  ∘  ─┼─  ∘  ·  .       ",
  "     ·   ∘  ·    │    ·  ∘   ·     ",
  "   ·   ·   ·  · ╱ ╲ ·  ·   ·   ·   ",
  "   ┄┄┄┄┄┄┄┄┄┄┄┄╱───╲┄┄┄┄┄┄┄┄┄┄┄┄   ",
  "        ·  ·  ·  ┴  ·  ·  ·        ",
].join("\n");

const FAST_FLOW_TIMINGS = tickerFlowTimings;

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

function formatCompactBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let val = bytes;
  let unit = 0;
  while (val >= 1024 && unit < units.length - 1) {
    val /= 1024;
    unit += 1;
  }
  const decimals = unit >= 3 ? 2 : unit >= 2 ? 1 : 0;
  return `${val.toFixed(decimals)} ${units[unit]}`;
}

function formatCompactEta(
  downloaded: number,
  total: number | null,
  bps: number
): string {
  if (!total || total <= downloaded || bps < 4096) return "";
  const remSec = Math.ceil((total - downloaded) / bps);
  if (remSec < 60) return `${remSec}s`;
  const mins = Math.floor(remSec / 60);
  const secs = remSec % 60;
  if (mins < 60) return `${mins}m ${String(secs).padStart(2, "0")}s`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${String(remMins).padStart(2, "0")}m`;
}

function formatDownloadTelemetry(
  item: BackgroundDownloadItem,
  nowMs: number
): string {
  if (item.paused) {
    if (item.totalBytes && item.totalBytes > 0) {
      return `Paused · ${formatCompactBytes(item.downloadedBytes)} / ${formatCompactBytes(item.totalBytes)}`;
    }
    if (item.downloadedBytes > 0) {
      return `Paused · ${formatCompactBytes(item.downloadedBytes)}`;
    }
    return "Paused";
  }

  if (item.totalBytes && item.totalBytes > 0) {
    const parts: string[] = [
      `${formatCompactBytes(item.downloadedBytes)} / ${formatCompactBytes(item.totalBytes)}`,
    ];
    const spd = formatSpeed(item.speedBps);
    if (spd) parts.push(spd);
    const eta = formatCompactEta(item.downloadedBytes, item.totalBytes, item.speedBps);
    if (eta) parts.push(eta);
    return parts.join(" · ");
  }

  if (item.filesTotal && item.filesTotal > 0) {
    const parts: string[] = [
      `${(item.filesDone ?? 0).toLocaleString()} / ${item.filesTotal.toLocaleString()} files`,
    ];
    const spd = formatSpeed(item.speedBps);
    if (spd) parts.push(spd);
    return parts.join(" · ");
  }

  if (item.downloadedBytes > 0) {
    const parts: string[] = [formatBytes(item.downloadedBytes)];
    const spd = formatSpeed(item.speedBps);
    if (spd) parts.push(spd);
    return parts.join(" · ");
  }

  const elapsed = formatElapsed(nowMs - item.startedAtMs);
  return item.message ? `${item.message} · ${elapsed}` : `Working · ${elapsed}`;
}

function ActiveDownloadCard({
  item,
  nowMs,
  onSelect,
}: {
  item: BackgroundDownloadItem;
  nowMs: number;
  onSelect: (item: BackgroundDownloadItem) => void;
}) {
  const pct = item.percent;
  const telemetry = formatDownloadTelemetry(item, nowMs);

  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4, transition: { duration: 0.14, ease: gentleEase } }}
      transition={{ duration: 0.18, ease: gentleEase }}
      role="button"
      tabIndex={0}
      onClick={() => onSelect(item)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(item);
        }
      }}
      className="group cursor-pointer rounded-xl border border-white/[0.07] bg-[var(--bg-canvas)]/75 px-3 py-2.5 space-y-2 transition-colors hover:border-white/[0.14] hover:bg-[var(--bg-elevated)]/55 focus:outline-none focus-visible:ring-1 focus-visible:ring-white/25"
    >
      {/* Top line: PixelLoader + title · % + inline Pause/Cancel */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <PixelLoader
            variant={item.loaderVariant}
            color={item.accent}
            size={12}
            paused={item.paused}
          />
          <span
            className="truncate text-[12px] font-medium text-[var(--text-primary)]"
            title={item.title}
          >
            {item.title}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {pct !== null ? (
            <NumberFlow
              value={pct}
              suffix="%"
              {...FAST_FLOW_TIMINGS}
              className="inline-flex items-center whitespace-nowrap shrink-0 tabular-nums-ui font-mono-tech text-[11px] font-semibold text-[var(--text-primary)]"
            />
          ) : (
            <span className="tabular-nums-ui font-mono-tech text-[10.5px] text-[var(--text-subtle)]">
              {formatElapsed(nowMs - item.startedAtMs)}
            </span>
          )}

          {(item.canPause || item.canCancel) && (
            <div className="ml-0.5 flex shrink-0 items-center gap-0.5 border-l border-white/[0.07] pl-1">
              {item.canPause && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void (item.paused
                      ? resumeBackgroundDownload(item)
                      : pauseBackgroundDownload(item));
                  }}
                  aria-label={item.paused ? "Resume" : "Pause"}
                  title={item.paused ? "Resume" : "Pause"}
                  className="btn-press inline-flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:bg-white/[0.08] hover:text-[var(--text-primary)]"
                >
                  {item.paused ? (
                    <Play className="h-2.5 w-2.5 translate-x-[0.5px] fill-current" />
                  ) : (
                    <PauseBarsIcon className="h-2.5 w-2.5" />
                  )}
                </button>
              )}
              {item.canCancel && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void cancelBackgroundDownload(item);
                  }}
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

      {/* Compact glowing dot-matrix progress bar */}
      <DotMatrixBar
        percent={pct ?? 0}
        color={item.accent}
        mode="matrix"
        size="xs"
        animated={!item.paused}
        indeterminate={item.indeterminate}
        ariaLabel={item.title}
      />

      {/* Clean 1-line telemetry */}
      <div
        className="font-mono-tech tabular-nums-ui truncate text-[10.5px] text-[var(--text-muted)]"
        title={telemetry}
      >
        {telemetry}
      </div>
    </motion.div>
  );
}

type TrayTab = "alerts" | "activity";
type ActivityFilter = "all" | "errors";

function ActivityLogRow({
  entry,
  onRemove,
}: {
  entry: ActivityLogEntry;
  onRemove: (id: string) => void;
}) {
  const tone = HALCYON_TOAST_TONES[entry.kind];
  const exactClock = formatClockTime(entry.timestamp);

  const icon = (() => {
    switch (entry.kind) {
      case "success":
        return <CheckCircle2 className="h-3.5 w-3.5" />;
      case "warning":
        return <AlertTriangle className="h-3.5 w-3.5" />;
      case "error":
        return <XCircle className="h-3.5 w-3.5" />;
      default:
        return <Info className="h-3.5 w-3.5" />;
    }
  })();

  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, y: -5 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: 18, transition: { duration: 0.14, ease: gentleEase } }}
      transition={{ duration: 0.16, ease: gentleEase }}
      className={cn(
        "group relative px-4 py-3 pl-4 transition-colors duration-150 hover:bg-white/[0.03]",
        !entry.read && "bg-[var(--bg-elevated)]/30"
      )}
    >
      {/* Subtle 2px mineral edge rail matching Halcyon toasts */}
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-y-2.5 left-0 w-[2px] rounded-r-full transition-opacity duration-150",
          entry.kind === "error" || entry.kind === "warning"
            ? "opacity-75 group-hover:opacity-100"
            : "opacity-35 group-hover:opacity-85"
        )}
        style={{ backgroundColor: tone.accent }}
      />

      <div className="flex items-start gap-2.5">
        <div
          aria-hidden="true"
          className="mt-0.5 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[7px] border"
          style={{
            backgroundColor: tone.badgeBg,
            borderColor: tone.badgeBorder,
            color: tone.accent,
          }}
        >
          {icon}
        </div>

        <div className="min-w-0 flex-1 pr-6">
          <div className="tabular-nums-ui flex items-center gap-1.5 text-[10.5px] font-medium tracking-[0.02em]">
            <span className="truncate" style={{ color: tone.accent }}>
              {entry.category}
            </span>
            <span aria-hidden="true" className="text-[var(--text-subtle)]/60">
              ·
            </span>
            <span
              className="shrink-0 normal-case tracking-normal text-[var(--text-subtle)]"
              title={exactClock}
            >
              {formatRelativeTimestamp(entry.timestamp)}
            </span>
          </div>

          <div className="mt-0.5 text-[12.5px] font-medium leading-snug text-[var(--text-primary)] break-words">
            {entry.title}
          </div>

          {entry.description && (
            <div className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--text-muted)] break-words">
              {entry.description}
            </div>
          )}
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.94 }}
          onClick={() => onRemove(entry.id)}
          aria-label="Remove log entry"
          className="absolute right-2.5 top-2.5 inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-subtle)] opacity-0 transition-opacity group-hover:opacity-100 hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
        >
          <X className="h-3 w-3" />
        </motion.button>
      </div>
    </motion.div>
  );
}

export function NotificationTray({
  open,
  notifications,
  onClose,
  onClearAll,
  onDismissOne,
  onNavigateToGame,
  onNavigateToUpdates,
}: NotificationTrayProps) {
  useSonnerHistorySync();
  const { items: activeDownloads } = useBackgroundDownloads();
  const {
    entries: activityEntries,
    unreadCount: unreadActivityCount,
    errorCount: activityErrorCount,
  } = useToastHistory();
  const [activeTab, setActiveTab] = useState<TrayTab>("alerts");
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!open || activeDownloads.length === 0) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [open, activeDownloads.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (open && activeTab === "activity" && unreadActivityCount > 0) {
      markAllToastHistoryRead();
    }
  }, [open, activeTab, unreadActivityCount]);

  const visibleActivity = useMemo(
    () =>
      activityFilter === "errors"
        ? activityEntries.filter((e) => e.kind === "error")
        : activityEntries,
    [activityEntries, activityFilter]
  );

  const handleSelectDownload = (item: BackgroundDownloadItem) => {
    if (item.targetRoute.kind === "game" && item.targetRoute.gameId in GAMES) {
      onNavigateToGame?.(item.targetRoute.gameId as GameId);
    } else {
      onNavigateToUpdates?.();
    }
    onClose();
  };

  const iconFor = (kind: NotificationKind) => {
    switch (kind) {
      case "success":
        return <CheckCircle2 className="h-4 w-4 shrink-0 text-[#82be90]" />;
      case "warning":
        return <AlertTriangle className="h-4 w-4 shrink-0 text-[#d6b46a]" />;
      case "error":
        return <XCircle className="h-4 w-4 shrink-0 text-[#eba5ad]" />;
      default:
        return <Info className="h-4 w-4 shrink-0 text-[#7E97B8]" />;
    }
  };

  const hasDownloads = activeDownloads.length > 0;
  const headerBadgeCount =
    activeTab === "alerts" ? notifications.length : activityEntries.length;
  const isAlertsCompletelyEmpty =
    activeTab === "alerts" && notifications.length === 0 && !hasDownloads;
  const isActivityCompletelyEmpty =
    activeTab === "activity" && activityEntries.length === 0 && !hasDownloads;

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 top-[40px] z-50 overflow-hidden">
          {/* Subtle click-away scrim with smooth fade */}
          <motion.div
            key="notification-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: gentleEase }}
            onClick={onClose}
            className="absolute inset-0 bg-black/32"
          />

          {/* Right-docked slide-out drawer mirroring Halcyon's sidebar chrome */}
          <motion.aside
            key="notification-drawer"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%", transition: { duration: 0.2, ease: gentleEase } }}
            transition={deckSpring}
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-y-0 right-0 flex w-[348px] max-w-[92vw] flex-col overflow-hidden border-l border-white/[0.07] bg-[var(--bg-sidebar)] shadow-[-16px_0_40px_rgba(0,0,0,0.45)]"
          >
            {/* Bottom organic dither texture matching the left sidebar */}
            <DitherTexture
              variant="sidebar"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-44 w-full"
            />

            {/* Header */}
            <div className="surface-dot-grid relative z-10 flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
              <div className="relative z-10 flex items-center gap-2">
                <Bell className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <span className="text-[13px] font-medium tracking-[-0.01em] text-[var(--text-primary)]">
                  Notifications
                </span>
                {headerBadgeCount > 0 && (
                  <span className="tabular-nums-ui text-[11px] font-medium text-[var(--text-subtle)]">
                    {headerBadgeCount}
                  </span>
                )}
              </div>
              <div className="relative z-10 flex items-center gap-1.5">
                <SegmentedControl
                  value={activeTab}
                  onChange={setActiveTab}
                  size="sm"
                  variant="primary"
                  className="border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/75"
                  options={[
                    {
                      id: "alerts",
                      label: "Alerts",
                      badge:
                        notifications.length > 0
                          ? String(notifications.length)
                          : undefined,
                    },
                    {
                      id: "activity",
                      label: "Log",
                    },
                  ]}
                />
                {activeTab === "alerts" && notifications.length > 0 && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={onClearAll}
                    title="Clear all alerts"
                    aria-label="Clear all alerts"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </motion.button>
                )}
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={onClose}
                  aria-label="Close notifications"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </motion.button>
              </div>
            </div>

            {/* Pinned Active Downloads Section */}
            <AnimatePresence initial={false}>
              {hasDownloads && (
                <motion.div
                  key="active-downloads-section"
                  variants={collapseRevealVariants}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                  className="relative z-10 shrink-0 overflow-hidden !mt-0 border-b border-white/[0.07] bg-[var(--bg-recessed)]/50"
                >
                  <div className="px-3.5 py-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-medium tracking-[0.01em] text-[var(--text-secondary)]">
                          Active downloads
                        </span>
                        <span className="tabular-nums-ui text-[10.5px] font-medium text-[#d6b46a]">
                          · {activeDownloads.length}
                        </span>
                      </div>
                      <span className="text-[10px] text-[var(--text-subtle)]">
                        Click to open
                      </span>
                    </div>

                    <div className="space-y-2 max-h-[260px] overflow-y-auto pr-0.5">
                      <AnimatePresence initial={false}>
                        {activeDownloads.map((item) => (
                          <ActiveDownloadCard
                            key={item.id}
                            item={item}
                            nowMs={nowMs}
                            onSelect={handleSelectDownload}
                          />
                        ))}
                      </AnimatePresence>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Activity log filter & quiet clear toolbar */}
            {activeTab === "activity" && activityEntries.length > 0 && (
              <div className="relative z-10 flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-recessed)]/35 px-3.5 py-2">
                <SegmentedControl
                  value={activityFilter}
                  onChange={setActivityFilter}
                  size="sm"
                  options={[
                    {
                      id: "all",
                      label: `All (${activityEntries.length})`,
                    },
                    {
                      id: "errors",
                      label:
                        activityErrorCount > 0
                          ? `Errors (${activityErrorCount})`
                          : "Errors",
                    },
                  ]}
                />

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={() => {
                    clearToastHistory();
                    setActivityFilter("all");
                  }}
                  className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] text-[var(--text-subtle)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Clear log</span>
                </motion.button>
              </div>
            )}

            {/* Feed */}
            <div
              className={cn(
                "relative z-10 flex-1 overflow-y-auto",
                isAlertsCompletelyEmpty || isActivityCompletelyEmpty ? "p-3" : ""
              )}
            >
              {activeTab === "alerts" ? (
                isAlertsCompletelyEmpty ? (
                  <div className="flex h-full flex-col items-center justify-center px-5 text-center">
                    <pre
                      aria-hidden="true"
                      className="font-mono-tech m-0 select-none text-[10.5px] leading-[1.35] text-[var(--text-subtle)] opacity-75"
                    >
                      {QUIET_ASCII_ART}
                    </pre>
                    <p className="mt-4 text-[13px] font-medium text-[var(--text-secondary)]">
                      All quiet
                    </p>
                    <p className="mt-1 max-w-[230px] text-[11.5px] leading-relaxed text-[var(--text-subtle)]">
                      Run completions, routine warnings, and recovery notices collect quietly here.
                    </p>
                    {activityEntries.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveTab("activity")}
                        className="btn-press mt-3.5 inline-flex h-7 items-center gap-1.5 rounded-md border border-white/[0.07] bg-[var(--bg-elevated)]/75 px-2.5 text-[11px] text-[var(--text-secondary)] transition-colors hover:border-white/[0.14] hover:text-[var(--text-primary)]"
                      >
                        <span className="tabular-nums-ui">
                          View {activityEntries.length} in Activity log
                        </span>
                      </button>
                    )}
                  </div>
                ) : notifications.length === 0 ? (
                  <div className="px-4 py-6 text-center text-[11.5px] text-[var(--text-subtle)]">
                    No recent alerts — active downloads stay pinned above.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-hairline)]">
                    <AnimatePresence initial={false}>
                      {notifications.map((n) => (
                        <motion.div
                          key={n.id}
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{
                            opacity: 0,
                            x: 18,
                            transition: { duration: 0.15, ease: gentleEase },
                          }}
                          transition={{ duration: 0.18, ease: gentleEase }}
                          className={cn(
                            "group relative px-4 py-3 transition-colors duration-150 hover:bg-white/[0.03]",
                            !n.read && "bg-[var(--bg-elevated)]/30"
                          )}
                        >
                          <div className="flex items-start gap-2.5">
                            <div className="mt-0.5">{iconFor(n.kind)}</div>
                            <div className="min-w-0 flex-1 pr-6">
                              <div className="text-[12.5px] font-medium text-[var(--text-primary)] leading-snug">
                                {n.title}
                              </div>
                              {n.detail && (
                                <div className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                                  {n.detail}
                                </div>
                              )}
                              <div className="font-mono-tech tabular-nums-ui mt-1 text-[10.5px] text-[var(--text-subtle)]">
                                {formatRelativeTimestamp(n.timestamp)}
                              </div>
                            </div>
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.94 }}
                              onClick={() => onDismissOne(n.id)}
                              aria-label="Dismiss notification"
                              className="absolute right-2.5 top-2.5 inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-subtle)] opacity-0 transition-opacity group-hover:opacity-100 hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
                            >
                              <X className="h-3 w-3" />
                            </motion.button>
                          </div>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  </div>
                )
              ) : isActivityCompletelyEmpty ? (
                <div className="flex h-full flex-col items-center justify-center px-5 text-center">
                  <pre
                    aria-hidden="true"
                    className="font-mono-tech m-0 select-none text-[10.5px] leading-[1.35] text-[var(--text-subtle)] opacity-75"
                  >
                    {QUIET_ASCII_ART}
                  </pre>
                  <p className="mt-4 text-[13px] font-medium text-[var(--text-secondary)]">
                    All quiet
                  </p>
                  <p className="mt-1 max-w-[238px] text-[11.5px] leading-relaxed text-[var(--text-subtle)]">
                    Toasts, schedule changes, and completed actions are recorded here so nothing slips past.
                  </p>
                </div>
              ) : activityEntries.length === 0 ? (
                <div className="px-4 py-6 text-center text-[11.5px] text-[var(--text-subtle)]">
                  No activity logged yet — active downloads stay pinned above.
                </div>
              ) : visibleActivity.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-5 py-10 text-center">
                  <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    No errors logged
                  </p>
                  <p className="mt-1 max-w-[220px] text-[11.5px] leading-relaxed text-[var(--text-subtle)]">
                    Every recent toast completed without errors.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActivityFilter("all")}
                    className="btn-press mt-3 inline-flex h-7 items-center rounded-md border border-white/[0.07] bg-[var(--bg-elevated)]/75 px-2.5 text-[11px] text-[var(--text-secondary)] transition-colors hover:border-white/[0.14] hover:text-[var(--text-primary)]"
                  >
                    Show all activity
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)]">
                  <AnimatePresence initial={false}>
                    {visibleActivity.map((entry) => (
                      <ActivityLogRow
                        key={entry.id}
                        entry={entry}
                        onRemove={removeToastHistoryEntry}
                      />
                    ))}
                  </AnimatePresence>
                </div>
              )}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
