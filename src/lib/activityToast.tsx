import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { ThinkingOrb } from "../components/ThinkingOrb";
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

function formatEta(downloaded: number, total: number | null, bps: number): string {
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

function ActivityProgressToastCard({ activityKey }: { activityKey: string }) {
  const snap = useActivityProgress(activityKey);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  if (!snap) return null;

  const accent = snap.accent || "var(--accent)";
  const hasPct = typeof snap.percent === "number" && Number.isFinite(snap.percent);
  const pct = hasPct ? Math.max(0, Math.min(100, Math.round(snap.percent!))) : null;
  const detail = formatActivityDetail(snap, nowMs);

  return (
    <div className="w-full" role="status" aria-live="polite">
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <ThinkingOrb variant="matrix" color={accent} size="sm" />
          <span className="truncate text-[12.5px] font-semibold text-[var(--text-primary)]">
            {snap.title}
          </span>
        </div>
        <span className="tabular-nums-ui shrink-0 text-[11px] font-medium text-[var(--text-secondary)]">
          {pct !== null ? `${pct}%` : formatElapsed(nowMs - snap.startedAtMs)}
        </span>
      </div>

      {/* Tactile progress bar (determinate or sliding indeterminate) */}
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]">
        {pct !== null ? (
          <div
            className="h-full rounded-full transition-[width] duration-200 ease-out"
            style={{
              width: `${Math.max(2, pct)}%`,
              backgroundColor: accent,
            }}
          />
        ) : (
          <div
            className="progress-indeterminate-bar h-full rounded-full"
            style={{ backgroundColor: accent }}
          />
        )}
      </div>

      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
        <span className="shrink-0 font-medium text-[var(--text-secondary)]">
          {stageLabel(snap.stage)}
        </span>
        <span className="tabular-nums-ui min-w-0 truncate text-right">
          {detail}
        </span>
      </div>
    </div>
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

  const accent = snap.accent || "var(--accent)";
  const hasPct = typeof snap.percent === "number" && Number.isFinite(snap.percent);
  const pct = hasPct ? Math.max(0, Math.min(100, Math.round(snap.percent!))) : null;
  const detail = formatActivityDetail(snap, nowMs);

  return (
    <div className={className ?? "mt-1.5 space-y-1"}>
      <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]">
        {pct !== null ? (
          <div
            className="h-full rounded-full transition-[width] duration-200 ease-out"
            style={{ width: `${Math.max(2, pct)}%`, backgroundColor: accent }}
          />
        ) : (
          <div
            className="progress-indeterminate-bar h-full rounded-full"
            style={{ backgroundColor: accent }}
          />
        )}
      </div>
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

export async function runTrackedActivity<T>({
  key,
  title,
  initialMessage,
  accent,
  run,
  formatSuccess,
}: {
  key: string;
  title: string;
  initialMessage: string;
  accent?: string;
  run: () => Promise<T>;
  formatSuccess?: (result: T) => string;
}): Promise<T> {
  ensureActivityListener();
  const startedAtMs = Date.now();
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

  const toastId = toast.custom(() => <ActivityProgressToastCard activityKey={key} />, {
    duration: Infinity,
    className: "halcyon-progress-toast",
    closeButton: false,
  });

  try {
    const res = await run();
    activityMap.delete(key);
    notify();
    const okMsg = formatSuccess
      ? formatSuccess(res)
      : typeof res === "string"
        ? res
        : `${title} complete`;
    toast.dismiss(toastId);
    toast.success(okMsg);
    return res;
  } catch (err) {
    activityMap.delete(key);
    notify();
    toast.dismiss(toastId);
    toast.error(err instanceof Error ? err.message : String(err));
    throw err;
  }
}
