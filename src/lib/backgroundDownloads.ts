import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import {
  cancelBotDownload,
  cancelGameUpdate,
  getGameUpdaterJobs,
  installHalcyonUpdate,
  launchBotUpdater,
  onActivityProgress,
  onGameUpdaterProgress,
  pauseBotDownload,
  pauseGameUpdate,
  resumeBotDownload,
  resumeGameUpdate,
  type ActivityProgressEvent,
  type BotUpdateInfo,
  type GameUpdaterJobState,
} from "./tauri";
import {
  formatBytes,
  formatSpeed,
  runTrackedActivity,
} from "./activityToast";
import {
  formatClockTimestamp,
  type SetupDeckStage,
} from "../components/SetupDeckCard";
import {
  inferPixelLoaderVariant,
  type PixelLoaderVariant,
} from "../components/PixelLoader";
import { GAMES, type GameId } from "./utils";

export type BackgroundDownloadRoute =
  | { kind: "updates" }
  | { kind: "game"; gameId: string };

export interface BackgroundDownloadItem {
  id: string;
  source: "game" | "bot" | "halcyon" | "activity";
  key: string;
  title: string;
  accent: string;
  stage: string;
  message: string;
  percent: number | null;
  indeterminate: boolean;
  downloadedBytes: number;
  totalBytes: number | null;
  speedBps: number;
  filesDone?: number;
  filesTotal?: number;
  paused: boolean;
  canPause: boolean;
  canCancel: boolean;
  startedAtMs: number;
  loaderVariant: PixelLoaderVariant;
  targetRoute: BackgroundDownloadRoute;
}

export interface BackgroundDownloadsSnapshot {
  items: BackgroundDownloadItem[];
  activeCount: number;
  botDeckStages: SetupDeckStage[];
  updatingAllBots: boolean;
  updatingBotKeys: Set<string>;
  updatingHalcyon: boolean;
}

interface InternalActivityRecord {
  key: string;
  source: "bot" | "halcyon" | "activity";
  displayName: string;
  accent: string;
  stage: string;
  message: string;
  percent: number | null;
  downloadedBytes: number;
  totalBytes: number | null;
  speedBps: number;
  startedAtMs: number;
  managed: boolean;
}

interface InternalGameJobRecord {
  job: GameUpdaterJobState;
  startedAtMs: number;
}

interface LiveGameJobState {
  terminal: boolean;
  updatedAtMs: number;
}

const activityRecords = new Map<string, InternalActivityRecord>();
const gameJobRecords = new Map<string, InternalGameJobRecord>();
const liveGameJobStates = new Map<string, LiveGameJobState>();
const updatingBotKeySet = new Set<string>();
const pausedActivityKeys = new Set<string>();
const listeners = new Set<() => void>();

let botDeckStagesState: SetupDeckStage[] = [];
let updatingAllBotsState = false;
let updatingHalcyonState = false;
let activeBatchBotId: string | null = null;
let batchCancelled = false;
let initialized = false;

let cachedSnapshot: BackgroundDownloadsSnapshot = {
  items: [],
  activeCount: 0,
  botDeckStages: [],
  updatingAllBots: false,
  updatingBotKeys: new Set<string>(),
  updatingHalcyon: false,
};

const CANCELLED_LOG_LINE = "Cancelled — cleaned up temp files";

function isCancelledStage(stage: string): boolean {
  const s = stage.toLowerCase();
  return s === "cancelled" || s === "canceled";
}

function formatActivityTelemetryLine(ev: ActivityProgressEvent): string {
  const stageLower = ev.stage.toLowerCase();
  if (isCancelledStage(stageLower)) {
    return CANCELLED_LOG_LINE;
  }
  if (stageLower === "paused") {
    if (ev.downloaded_bytes > 0 && ev.total_bytes && ev.total_bytes > 0) {
      return `Paused · ${formatBytes(ev.downloaded_bytes)} / ${formatBytes(ev.total_bytes)}`;
    }
    if (ev.downloaded_bytes > 0) {
      return `Paused · ${formatBytes(ev.downloaded_bytes)}`;
    }
    return "Paused";
  }
  if (ev.downloaded_bytes > 0 && ev.total_bytes && ev.total_bytes > 0) {
    const spd = formatSpeed(ev.speed_bps);
    return `${stageLower === "extracting" ? "Extracting" : "Downloading"} · ${formatBytes(
      ev.downloaded_bytes
    )} / ${formatBytes(ev.total_bytes)}${spd ? ` · ${spd}` : ""}`;
  }
  if (ev.downloaded_bytes > 0) {
    const spd = formatSpeed(ev.speed_bps);
    return `Downloading · ${formatBytes(ev.downloaded_bytes)}${spd ? ` · ${spd}` : ""}`;
  }
  return ev.message || "Updating…";
}

function stageVerbForActivity(stage: string): string {
  switch (stage.toLowerCase()) {
    case "checking":
      return "Checking…";
    case "downloading":
      return "Downloading…";
    case "paused":
      return "Paused";
    case "cancelled":
    case "canceled":
      return "Cancelled";
    case "extracting":
      return "Extracting…";
    case "installing":
      return "Installing…";
    case "verifying":
      return "Verifying…";
    default:
      return "Updating…";
  }
}

function loaderVariantForGameJob(job: GameUpdaterJobState): PixelLoaderVariant {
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

function stagePhraseForGameJob(job: GameUpdaterJobState): string {
  if (job.paused) return "Paused";
  const stage = job.stage.toLowerCase();
  const verMatch = job.message?.match(/\b(?:to\s+)?v?(\d+\.\d+(?:\.\d+)?)\b/i);
  const ver = verMatch?.[1];
  switch (job.action) {
    case "update":
      if (stage.includes("extract") || stage.includes("install") || stage.includes("patch")) {
        return ver ? `Installing ${ver}` : "Installing update";
      }
      return ver ? `Updating to ${ver}` : "Updating client";
    case "predownload":
      return ver ? `Pre-downloading ${ver}` : "Pre-downloading";
    case "install":
      return ver ? `Installing ${ver}` : "Installing client";
    case "verify":
      return "Verifying files";
    case "repair":
      return stage.includes("download") ? "Repairing files" : "Verifying & repairing";
    default:
      return job.message || "Working";
  }
}

function isTerminalStage(stage: string): boolean {
  const s = stage.toLowerCase();
  return s === "done" || s === "error" || s === "cancelled" || s === "canceled";
}

function buildItems(): BackgroundDownloadItem[] {
  const list: BackgroundDownloadItem[] = [];

  for (const { job, startedAtMs } of gameJobRecords.values()) {
    const gameMeta = job.game_id in GAMES ? GAMES[job.game_id as GameId] : null;
    const gameName = gameMeta?.name ?? job.game_id;
    const accent = gameMeta?.accent ?? "#d6b46a";
    const indeterminate =
      job.total_bytes === 0 &&
      job.files_total === 0 &&
      (!Number.isFinite(job.percent) || job.percent <= 0);
    const pct = indeterminate
      ? null
      : Math.max(0, Math.min(100, Math.round(job.percent)));
    const canPause =
      job.action === "update" ||
      job.action === "predownload" ||
      job.action === "install";

    list.push({
      id: `game:${job.game_id}`,
      source: "game",
      key: job.game_id,
      title: `${gameName} · ${stagePhraseForGameJob(job)}`,
      accent,
      stage: job.stage,
      message: job.message,
      percent: pct,
      indeterminate,
      downloadedBytes: job.downloaded_bytes,
      totalBytes: job.total_bytes > 0 ? job.total_bytes : null,
      speedBps: job.speed_bps,
      filesDone: job.files_done,
      filesTotal: job.files_total,
      paused: job.paused,
      canPause,
      canCancel: true,
      startedAtMs,
      loaderVariant: loaderVariantForGameJob(job),
      targetRoute: { kind: "game", gameId: job.game_id },
    });
  }

  for (const rec of activityRecords.values()) {
    const hasPct = typeof rec.percent === "number" && Number.isFinite(rec.percent);
    const pct = hasPct ? Math.max(0, Math.min(100, Math.round(rec.percent!))) : null;
    const isPaused =
      rec.stage.toLowerCase() === "paused" || pausedActivityKeys.has(rec.key);
    const stageVerb = stageVerbForActivity(isPaused ? "paused" : rec.stage);

    list.push({
      id: `activity:${rec.key}`,
      source: rec.source,
      key: rec.key,
      title: `${rec.displayName} · ${stageVerb}`,
      accent: rec.accent,
      stage: isPaused ? "paused" : rec.stage,
      message: rec.message,
      percent: pct,
      indeterminate: pct === null,
      downloadedBytes: rec.downloadedBytes,
      totalBytes: rec.totalBytes,
      speedBps: isPaused ? 0 : rec.speedBps,
      paused: isPaused,
      canPause: true,
      canCancel: true,
      startedAtMs: rec.startedAtMs,
      loaderVariant: inferPixelLoaderVariant(rec.stage, rec.message, rec.displayName),
      targetRoute: { kind: "updates" },
    });
  }

  list.sort((a, b) => a.startedAtMs - b.startedAtMs);
  return list;
}

function notify() {
  const items = buildItems();
  cachedSnapshot = {
    items,
    activeCount: items.length,
    botDeckStages: botDeckStagesState,
    updatingAllBots: updatingAllBotsState,
    updatingBotKeys: new Set(updatingBotKeySet),
    updatingHalcyon: updatingHalcyonState,
  };
  for (const fn of listeners) fn();
}

function upsertGameJob(job: GameUpdaterJobState) {
  const terminal = !job.running || isTerminalStage(job.stage);
  liveGameJobStates.set(job.game_id, {
    terminal,
    updatedAtMs: Date.now(),
  });
  if (terminal) {
    if (gameJobRecords.delete(job.game_id)) {
      notify();
    }
    return;
  }
  const existing = gameJobRecords.get(job.game_id);
  gameJobRecords.set(job.game_id, {
    job,
    startedAtMs: existing?.startedAtMs ?? Date.now(),
  });
  notify();
}

function handleActivityProgressEvent(ev: ActivityProgressEvent) {
  if (ev.key.startsWith("game_update:")) return;

  const stageLower = ev.stage.toLowerCase();

  if (stageLower === "paused") {
    pausedActivityKeys.add(ev.key);
  }

  if (isCancelledStage(stageLower)) {
    pausedActivityKeys.delete(ev.key);
    activityRecords.delete(ev.key);
    if (activeBatchBotId && ev.key === activeBatchBotId) {
      const ts = formatClockTimestamp();
      botDeckStagesState = botDeckStagesState.map((s) =>
        s.id === ev.key
          ? {
              ...s,
              status: "error",
              logLine: CANCELLED_LOG_LINE,
              timestamp: ts,
            }
          : s
      );
    }
    notify();
    return;
  }

  // Keep the persistent SetupDeckCard in sync during batch bot updates
  if (activeBatchBotId && ev.key === activeBatchBotId) {
    const ts = formatClockTimestamp();
    const effectiveEv =
      pausedActivityKeys.has(ev.key) && stageLower !== "paused"
        ? { ...ev, stage: "paused", speed_bps: 0 }
        : ev;
    const line = formatActivityTelemetryLine(effectiveEv);
    const pct =
      typeof ev.percent === "number" && Number.isFinite(ev.percent)
        ? Math.max(0, Math.min(100, ev.percent))
        : null;
    botDeckStagesState = botDeckStagesState.map((s) =>
      s.id === ev.key && s.status === "active"
        ? {
            ...s,
            progress: pct !== null ? pct : s.progress,
            logLine: line,
            timestamp: ts,
          }
        : s
    );
  }

  if (isTerminalStage(stageLower)) {
    pausedActivityKeys.delete(ev.key);
    const existing = activityRecords.get(ev.key);
    if (existing && !existing.managed) {
      activityRecords.delete(ev.key);
      notify();
    } else if (activeBatchBotId && ev.key === activeBatchBotId) {
      notify();
    }
    return;
  }

  const existing = activityRecords.get(ev.key);
  if (existing) {
    activityRecords.set(ev.key, {
      ...existing,
      stage: ev.stage,
      message: ev.message,
      percent: ev.percent,
      downloadedBytes: ev.downloaded_bytes,
      totalBytes: ev.total_bytes,
      speedBps: ev.speed_bps,
    });
    notify();
    return;
  }

  // Unmanaged activity:progress event (e.g. install_dep:*, halcyon_update:*, bot_update:*)
  const isHalcyon =
    ev.key === "halcyon:self-update" || ev.key.startsWith("halcyon_update:");
  const isBot = ev.key.startsWith("bot_update:") || ev.key in GAMES;
  const accent =
    ev.key in GAMES ? GAMES[ev.key as GameId].accent : "#d6b46a";

  activityRecords.set(ev.key, {
    key: ev.key,
    source: isHalcyon ? "halcyon" : isBot ? "bot" : "activity",
    displayName: ev.title || ev.key,
    accent,
    stage: ev.stage,
    message: ev.message,
    percent: ev.percent,
    downloadedBytes: ev.downloaded_bytes,
    totalBytes: ev.total_bytes,
    speedBps: ev.speed_bps,
    startedAtMs: Date.now(),
    managed: false,
  });
  notify();
}

function ensureInitialized() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  const initStartedAtMs = Date.now();
  void onActivityProgress(handleActivityProgressEvent).catch(() => {});
  void onGameUpdaterProgress(upsertGameJob)
    .catch(() => {})
    .then(() =>
      getGameUpdaterJobs().then((jobs) => {
        let changed = false;
        for (const job of jobs) {
          if (!job.running || isTerminalStage(job.stage)) continue;
          const live = liveGameJobStates.get(job.game_id);
          if (live && (live.terminal || live.updatedAtMs >= initStartedAtMs)) {
            continue;
          }
          if (gameJobRecords.has(job.game_id)) continue;
          gameJobRecords.set(job.game_id, {
            job,
            startedAtMs: Date.now(),
          });
          changed = true;
        }
        if (changed) notify();
      })
    )
    .catch(() => {});
}

function subscribe(listener: () => void) {
  ensureInitialized();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): BackgroundDownloadsSnapshot {
  ensureInitialized();
  return cachedSnapshot;
}

export function useBackgroundDownloads(): BackgroundDownloadsSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export async function runBotUpdateBackground({
  bot,
  method,
  mirror,
  onComplete,
}: {
  bot: BotUpdateInfo;
  method: "silent" | "launcher";
  mirror?: string;
  onComplete?: () => void;
}): Promise<void> {
  ensureInitialized();
  if (updatingBotKeySet.has(bot.id)) return;

  updatingBotKeySet.add(bot.id);
  const accent = bot.id in GAMES ? GAMES[bot.id as GameId].accent : "#d6b46a";
  const isMissing = !bot.installed_version && !bot.error;

  if (method === "launcher") {
    notify();
    const toastId = toast.loading(`Launching ${bot.bot_name} updater...`);
    try {
      const msg = await launchBotUpdater(bot.id, method, mirror);
      toast.success(msg, { id: toastId });
    } catch (err) {
      toast.error(
        typeof err === "string" ? err : `Could not update ${bot.bot_name}`,
        { id: toastId }
      );
    } finally {
      updatingBotKeySet.delete(bot.id);
      notify();
    }
    return;
  }

  activityRecords.set(bot.id, {
    key: bot.id,
    source: "bot",
    displayName: bot.bot_name,
    accent,
    stage: "checking",
    message: "Fetching latest release from GitHub…",
    percent: null,
    downloadedBytes: 0,
    totalBytes: null,
    speedBps: 0,
    startedAtMs: Date.now(),
    managed: true,
  });
  notify();

  try {
    await runTrackedActivity({
      key: bot.id,
      title: `${isMissing ? "Installing" : "Updating"} ${bot.bot_name}`,
      initialMessage: "Fetching latest release from GitHub…",
      accent,
      suppressToast: true,
      run: () => launchBotUpdater(bot.id, method, mirror),
    });
    onComplete?.();
  } catch {
    // Error toast already shown by runTrackedActivity
  } finally {
    pausedActivityKeys.delete(bot.id);
    updatingBotKeySet.delete(bot.id);
    activityRecords.delete(bot.id);
    notify();
  }
}

export async function runBatchBotUpdateBackground({
  targets,
  method,
  mirror,
  onComplete,
}: {
  targets: BotUpdateInfo[];
  method: "silent" | "launcher";
  mirror?: string;
  onComplete?: () => void;
}): Promise<void> {
  ensureInitialized();
  if (updatingAllBotsState || targets.length === 0) return;

  const queue = [...targets];
  updatingAllBotsState = true;
  batchCancelled = false;
  const startNow = Date.now();

  botDeckStagesState = [
    ...queue.map((bot, idx) => {
      const accent = bot.id in GAMES ? GAMES[bot.id as GameId].accent : "#d6b46a";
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
  ];
  notify();

  let okCount = 0;
  try {
    for (let i = 0; i < queue.length; i++) {
      if (batchCancelled) break;

      const bot = queue[i];
      const accent = bot.id in GAMES ? GAMES[bot.id as GameId].accent : "#d6b46a";
      activeBatchBotId = bot.id;
      updatingBotKeySet.add(bot.id);
      const stageStart = Date.now();
      const tsStart = formatClockTimestamp();

      activityRecords.set(bot.id, {
        key: bot.id,
        source: "bot",
        displayName: bot.bot_name,
        accent,
        stage: "downloading",
        message: `Downloading ${bot.bot_name} ${bot.latest_version ?? ""}…`.trim(),
        percent: null,
        downloadedBytes: 0,
        totalBytes: null,
        speedBps: 0,
        startedAtMs: stageStart,
        managed: true,
      });

      botDeckStagesState = botDeckStagesState.map((s, idx) => {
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
      });
      notify();

      try {
        await launchBotUpdater(bot.id, method, mirror);
        if (batchCancelled) {
          botDeckStagesState = botDeckStagesState.map((s) =>
            s.id === bot.id
              ? {
                  ...s,
                  status: "error",
                  durationSec: Math.max(0.2, (Date.now() - stageStart) / 1000),
                  logLine: CANCELLED_LOG_LINE,
                  timestamp: formatClockTimestamp(),
                }
              : s
          );
          return;
        }
        okCount += 1;
        const dur = Math.max(0.2, (Date.now() - stageStart) / 1000);
        botDeckStagesState = botDeckStagesState.map((s) =>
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
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isCancelled = batchCancelled || /cancel/i.test(msg);
        if (isCancelled) {
          batchCancelled = true;
        }
        botDeckStagesState = botDeckStagesState.map((s) =>
          s.id === bot.id
            ? {
                ...s,
                status: "error",
                durationSec: Math.max(0.2, (Date.now() - stageStart) / 1000),
                logLine: isCancelled ? CANCELLED_LOG_LINE : msg,
                timestamp: formatClockTimestamp(),
              }
            : s
        );
        if (isCancelled) {
          toast.info(`${bot.bot_name} update cancelled`, {
            description: "Cleaned up temporary files.",
          });
        } else {
          toast.error(`${bot.bot_name} update failed`, { description: msg });
        }
        return;
      } finally {
        pausedActivityKeys.delete(bot.id);
        updatingBotKeySet.delete(bot.id);
        activityRecords.delete(bot.id);
        notify();
      }
    }

    if (batchCancelled) return;

    botDeckStagesState = botDeckStagesState.map((s) =>
      s.id === "done"
        ? {
            ...s,
            status: "done",
            progress: 100,
            logLine: `Updated ${okCount} bot${okCount === 1 ? "" : "s"} to latest releases`,
            timestamp: formatClockTimestamp(),
          }
        : s
    );
    toast.success(`Updated ${okCount} bot${okCount === 1 ? "" : "s"}`);
    onComplete?.();
  } finally {
    activeBatchBotId = null;
    updatingAllBotsState = false;
    batchCancelled = false;
    notify();
  }
}

export async function runHalcyonUpdateBackground(): Promise<void> {
  ensureInitialized();
  if (updatingHalcyonState) return;

  const key = "halcyon:self-update";
  updatingHalcyonState = true;
  activityRecords.set(key, {
    key,
    source: "halcyon",
    displayName: "Halcyon",
    accent: "#d6b46a",
    stage: "checking",
    message: "Fetching latest release from GitHub…",
    percent: null,
    downloadedBytes: 0,
    totalBytes: null,
    speedBps: 0,
    startedAtMs: Date.now(),
    managed: true,
  });
  notify();

  try {
    await runTrackedActivity({
      key,
      title: "Updating Halcyon",
      initialMessage: "Fetching latest release from GitHub…",
      accent: "#d6b46a",
      suppressToast: true,
      run: () => installHalcyonUpdate(),
    });
  } catch {
    // Error toast already shown by runTrackedActivity
  } finally {
    pausedActivityKeys.delete(key);
    updatingHalcyonState = false;
    activityRecords.delete(key);
    notify();
  }
}

export async function pauseBackgroundDownload(
  item: Pick<BackgroundDownloadItem, "source" | "key">
): Promise<void> {
  if (item.source === "game") {
    try {
      const updated = await pauseGameUpdate(item.key);
      if (updated) upsertGameJob(updated);
    } catch {
      // Backend error or already finished
    }
    return;
  }

  pausedActivityKeys.add(item.key);
  const existing = activityRecords.get(item.key);
  if (existing) {
    activityRecords.set(item.key, {
      ...existing,
      speedBps: 0,
    });
  }
  if (activeBatchBotId === item.key) {
    const ts = formatClockTimestamp();
    const pausedLine =
      existing && existing.downloadedBytes > 0 && existing.totalBytes && existing.totalBytes > 0
        ? `Paused · ${formatBytes(existing.downloadedBytes)} / ${formatBytes(existing.totalBytes)}`
        : existing && existing.downloadedBytes > 0
        ? `Paused · ${formatBytes(existing.downloadedBytes)}`
        : "Paused";
    botDeckStagesState = botDeckStagesState.map((s) =>
      s.id === item.key && s.status === "active"
        ? { ...s, logLine: pausedLine, timestamp: ts }
        : s
    );
  }
  notify();

  try {
    await pauseBotDownload(item.key);
  } catch {
    pausedActivityKeys.delete(item.key);
    notify();
  }
}

export async function resumeBackgroundDownload(
  item: Pick<BackgroundDownloadItem, "source" | "key">
): Promise<void> {
  if (item.source === "game") {
    try {
      const updated = await resumeGameUpdate(item.key);
      if (updated) upsertGameJob(updated);
    } catch {
      // Backend error or already finished
    }
    return;
  }

  pausedActivityKeys.delete(item.key);
  const existing = activityRecords.get(item.key);
  if (existing && existing.stage.toLowerCase() === "paused") {
    activityRecords.set(item.key, {
      ...existing,
      stage: "downloading",
    });
  }
  if (activeBatchBotId === item.key) {
    botDeckStagesState = botDeckStagesState.map((s) =>
      s.id === item.key && s.status === "active"
        ? {
            ...s,
            logLine: "Resuming download…",
            timestamp: formatClockTimestamp(),
          }
        : s
    );
  }
  notify();

  try {
    await resumeBotDownload(item.key);
  } catch {
    // Ignore if already completed or cancelled
  }
}

export async function cancelBackgroundDownload(
  item: Pick<BackgroundDownloadItem, "source" | "key">
): Promise<void> {
  if (item.source === "game") {
    try {
      const updated = await cancelGameUpdate(item.key);
      if (updated) upsertGameJob(updated);
    } catch {
      // Backend error or already finished
    }
    return;
  }

  if (
    updatingAllBotsState &&
    (activeBatchBotId === item.key ||
      botDeckStagesState.some((s) => s.id === item.key))
  ) {
    batchCancelled = true;
  }
  pausedActivityKeys.delete(item.key);

  if (activeBatchBotId === item.key) {
    botDeckStagesState = botDeckStagesState.map((s) =>
      s.id === item.key && s.status === "active"
        ? {
            ...s,
            logLine: "Cancelling & cleaning up temp files…",
            timestamp: formatClockTimestamp(),
          }
        : s
    );
    notify();
  }

  try {
    await cancelBotDownload(item.key);
  } catch {
    // Ignore if already completed
  }
}

export function dismissCompletedBotDeck(): void {
  if (updatingAllBotsState) return;
  if (botDeckStagesState.length === 0) return;
  botDeckStagesState = [];
  notify();
}
