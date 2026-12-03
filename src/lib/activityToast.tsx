import { useEffect, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import { DotMatrixBar } from "../components/DotMatrixBar";
import {
  PixelLoader,
  inferPixelLoaderVariant,
} from "../components/PixelLoader";
import { captionEase, snappySpring } from "./motion";
import { halcyonToast } from "./halcyonToast";
import { onActivityProgress, type ActivityProgressEvent } from "./tauri";

export interface TrackedActivitySnapshot {
  key: string;
  title: string;
  stage: string;
  message: string;
  percent: number | null;
  downloaded_bytes: number;
  total_bytes: number | null;
  speed_bps: number;
  startedAtMs: number;
  accent?: string;
}

const activityMap = new Map<string, TrackedActivitySnapshot>();
const listeners = new Set<() => void>();
let unlistenPromise: Promise<() => void> | null = null;
let snapshotVersion = 0;

function notify() {
  snapshotVersion += 1;
  for (const fn of listeners) fn();
}

function ensureActivityListener() {
  if (unlistenPromise || typeof window === "undefined") return;
  unlistenPromise = onActivityProgress((ev: ActivityProgressEvent) => {
    // Game client updates render inline glowing matrix progress bars + Titlebar pill;
    // suppress duplicate floating activity toasts for them.
    if (ev.key.startsWith("game_update:")) return;
    const prev = activityMap.get(ev.key);
    if (!prev) return;
    activityMap.set(ev.key, {
      ...prev,
      title: prev.title,
      stage: ev.stage,
      message: ev.message,
      percent: ev.percent,
      downloaded_bytes: ev.downloaded_bytes,
      total_bytes: ev.total_bytes,
      speed_bps: ev.speed_bps,
    });
    notify();
  }).catch(() => () => {});
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useActivityProgress(
  key: string | null | undefined
): TrackedActivitySnapshot | null {
  useSyncExternalStore(
    subscribe,
    () => snapshotVersion,
    () => snapshotVersion
  );
  if (!key) return null;
  return activityMap.get(key) ?? null;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return idx >= 2 ? `${val.toFixed(1)} ${units[idx]}` : `${Math.round(val)} ${units[idx]}`;
}

export function formatSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps < 1024) return "";
  return `${formatBytes(bps)}/s`;
}

export function formatElapsed(ms: number): string {
  const secs = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatEta(downloaded: number, total: number | null, bps: number): string {
  if (!total || total <= downloaded || bps < 4096) return "";
  const remSec = Math.ceil((total - downloaded) / bps);
  if (remSec < 60) return `~${remSec}s left`;
  const m = Math.floor(remSec / 60);
  const s = remSec % 60;
  return `~${m}m ${String(s).padStart(2, "0")}s left`;
}

export function formatActivityDetail(a: TrackedActivitySnapshot, nowMs: number): string {
  if (a.stage === "downloading" && (a.downloaded_bytes > 0 || a.total_bytes)) {
    const parts: string[] = [];
    if (a.total_bytes && a.total_bytes > 0) {
      parts.push(`${formatBytes(a.downloaded_bytes)} / ${formatBytes(a.total_bytes)}`);
    } else {
      parts.push(formatBytes(a.downloaded_bytes));
    }
    const spd = formatSpeed(a.speed_bps);
    if (spd) parts.push(spd);
    const eta = formatEta(a.downloaded_bytes, a.total_bytes, a.speed_bps);
    if (eta) parts.push(eta);
    return parts.join(" · ");
  }
  const elapsed = formatElapsed(nowMs - a.startedAtMs);
  return `${a.message} · ${elapsed}`;
}

function stageLabel(stage: string): string {
  switch (stage) {
    case "checking":
      return "Checking";
    case "downloading":
      return "Downloading";
    case "extracting":
      return "Extracting";
    case "installing":
      return "Installing";
    case "done":
      return "Finalizing";
    default:
      return "Working";
  }
}

/** Strip ANSI codes, stack traces, and raw stderr noise into a single readable error line. */
export function formatReadableActivityError(err: unknown, fallback = "Operation failed."): string {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  // Strip ANSI escape sequences
  const cleaned = raw.replace(/\u001b\[[0-9;]*[a-zA-Z]/g, "").trim();
  if (!cleaned) return fallback;

  const lines = cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        !/^(at\s+|stack backtrace:|note:\s+run with|stderr:|stdout:|\d+:\s+0x[0-9a-f]+)/i.test(line)
    );

  const first = (lines[0] ?? cleaned.split(/\r?\n/)[0] ?? "").trim();
  if (!first) return fallback;
  return first.length > 180 ? `${first.slice(0, 177).trimEnd()}…` : first;
}

function ActivityProgressToastCard({ activityKey }: { activityKey: string }) {
  const snap = useActivityProgress(activityKey);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (activityKey.startsWith("game_update:")) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [activityKey]);

  if (activityKey.startsWith("game_update:") || !snap) return null;

  const accent = snap.accent || "#d6b46a";
  const hasPct = typeof snap.percent === "number" && Number.isFinite(snap.percent);
  const pct = hasPct ? Math.max(0, Math.min(100, Math.round(snap.percent!))) : null;
  const detail = formatActivityDetail(snap, nowMs);
  const loaderVariant = inferPixelLoaderVariant(
    snap.stage,
    snap.message,
    snap.title
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 8, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 4, scale: 0.98 }}
      transition={snappySpring}
      className="w-full"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <PixelLoader variant={loaderVariant} color={accent} size={15} />
          <span className="truncate text-[12.5px] font-semibold text-[var(--text-primary)]">
            {snap.title}
          </span>
        </div>
        <span className="tabular-nums-ui shrink-0 text-[11px] font-medium text-[var(--text-secondary)]">
          {pct !== null ? `${pct}%` : formatElapsed(nowMs - snap.startedAtMs)}
        </span>
      </div>

      {/* Tactile dot-matrix progress bar (determinate or sweeping indeterminate) */}
      <DotMatrixBar
        percent={pct !== null ? Math.max(2, pct) : 0}
        color={accent}
        size="sm"
        animated
        indeterminate={pct === null}
        simpleHeightClass="h-1.5"
        className="mt-2"
        ariaLabel={snap.title}
      />

      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
        <div className="relative shrink-0 overflow-hidden">
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span
              key={snap.stage}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: captionEase }}
              className="block font-medium text-[var(--text-secondary)]"
            >
              {stageLabel(snap.stage)}
            </motion.span>
          </AnimatePresence>
        </div>
        <span className="tabular-nums-ui min-w-0 truncate text-right">
          {detail}
        </span>
      </div>
    </motion.div>
  );
}

export function InlineActivityBar({
  activityKey,
  className,
}: {
  activityKey: string;
  className?: string;
}) {
  const snap = useActivityProgress(activityKey);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!snap) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [Boolean(snap)]);

  if (!snap) return null;

  const accent = snap.accent || "#d6b46a";
  const hasPct = typeof snap.percent === "number" && Number.isFinite(snap.percent);
  const pct = hasPct ? Math.max(0, Math.min(100, Math.round(snap.percent!))) : null;
  const detail = formatActivityDetail(snap, nowMs);

  return (
    <div className={className ?? "mt-1.5 space-y-1"}>
      <DotMatrixBar
        percent={pct !== null ? Math.max(2, pct) : 0}
        color={accent}
        size="xs"
        animated
        indeterminate={pct === null}
        simpleHeightClass="h-1"
        ariaLabel={snap.title}
      />
      <div className="tabular-nums-ui flex items-center justify-between gap-2 text-[10.5px] text-[var(--text-muted)]">
        <span className="truncate">
          {stageLabel(snap.stage)} · {detail}
        </span>
        <span className="shrink-0 font-medium text-[var(--text-secondary)]">
          {pct !== null ? `${pct}%` : formatElapsed(nowMs - snap.startedAtMs)}
        </span>
      </div>
    </div>
  );
}

function inferActivityCategory(key: string, title: string): string {
  const hay = `${key} ${title}`.toLowerCase();
  if (
    hay.includes("update") ||
    hay.includes("halcyon:self") ||
    hay.includes("release") ||
    hay.includes("bot")
  ) {
    return "Updates";
  }
  if (hay.includes("routine") || hay.includes("workflow")) {
    return "Routines";
  }
  if (hay.includes("install") || hay.includes("migrat") || hay.includes("setup")) {
    return "Workspace";
  }
  if (hay.includes("schedule")) {
    return "Schedule";
  }
  return "Activity";
}

export async function runTrackedActivity<T>({
  key,
  title,
  initialMessage,
  accent,
  run,
  formatSuccess,
  suppressToast = false,
}: {
  key: string;
  title: string;
  initialMessage: string;
  accent?: string;
  run: () => Promise<T>;
  formatSuccess?: (result: T) => string;
  /** Keep live activityMap state & completion/error toasts, but skip the floating progress toast. */
  suppressToast?: boolean;
}): Promise<T> {
  ensureActivityListener();
  const isGameUpdate = key.startsWith("game_update:");
  const skipFloatingToast = isGameUpdate || suppressToast;
  const startedAtMs = Date.now();
  const category = inferActivityCategory(key, title);
  if (!isGameUpdate) {
    activityMap.set(key, {
      key,
      title,
      stage: "checking",
      message: initialMessage,
      percent: null,
      downloaded_bytes: 0,
      total_bytes: null,
      speed_bps: 0,
      startedAtMs,
      accent,
    });
    notify();
  }

  const toastId = skipFloatingToast
    ? undefined
    : toast.custom(() => <ActivityProgressToastCard activityKey={key} />, {
        duration: Infinity,
        className: "halcyon-progress-toast",
        closeButton: false,
      });

  try {
    const res = await run();
    if (!isGameUpdate) {
      activityMap.delete(key);
      notify();
    }
    const elapsed = formatElapsed(Date.now() - startedAtMs);
    const okMsg = formatSuccess
      ? formatSuccess(res)
      : typeof res === "string"
        ? res
        : `${title} complete`;
    if (toastId !== undefined) toast.dismiss(toastId);

    const trimmedMsg = okMsg.trim();
    const fallbackComplete = `${title} complete`;
    if (!trimmedMsg || trimmedMsg.toLowerCase() === fallbackComplete.toLowerCase()) {
      halcyonToast.success(fallbackComplete, {
        category,
        description: `Completed cleanly in ${elapsed}.`,
      });
    } else if (trimmedMsg.length <= 52) {
      halcyonToast.success(trimmedMsg, {
        category,
        description:
          trimmedMsg.toLowerCase() === title.toLowerCase()
            ? `Completed cleanly in ${elapsed}.`
            : `${title} finished in ${elapsed}.`,
      });
    } else {
      halcyonToast.success(fallbackComplete, {
        category,
        description: `${trimmedMsg} · ${elapsed}`,
      });
    }
    return res;
  } catch (err) {
    if (!isGameUpdate) {
      activityMap.delete(key);
      notify();
    }
    if (toastId !== undefined) toast.dismiss(toastId);
    const readable = formatReadableActivityError(err, `${title} failed.`);
    const failTitle = `${title} failed`;
    halcyonToast.error(failTitle, {
      category,
      description:
        readable.replace(/\.$/, "").toLowerCase() === failTitle.toLowerCase()
          ? "Check the live logs or retry when ready."
          : readable,
    });
    throw err;
  }
}
