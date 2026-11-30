import { useEffect, useRef, useSyncExternalStore } from "react";
import type {
  GameRuntimeEntry,
  NodeStateEvent,
  RunnerLogEvent,
} from "./tauri";

/* ===========================
   LIVE LOGS EXTERNAL STORE
=========================== */

const MAX_LIVE_LOGS = 250;
const LOG_FLUSH_MS = 100;

export interface LiveLogsSnapshot {
  logs: RunnerLogEvent[];
  seq: number;
}

const logListeners = new Set<() => void>();
let logBuffer: RunnerLogEvent[] = [];
let pendingLogs: RunnerLogEvent[] = [];
let logSeq = 0;
let logsSnapshot: LiveLogsSnapshot = { logs: [], seq: 0 };
let lastLogFlushMs = 0;
let logFlushTimer: number | null = null;
let logFlushRaf: number | null = null;

function emitLogListeners() {
  for (const listener of logListeners) {
    listener();
  }
}

function flushLiveLogs() {
  if (logFlushTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(logFlushTimer);
    logFlushTimer = null;
  }
  if (logFlushRaf !== null && typeof window !== "undefined") {
    window.cancelAnimationFrame(logFlushRaf);
    logFlushRaf = null;
  }
  if (pendingLogs.length === 0) return;

  const batch = pendingLogs;
  pendingLogs = [];

  if (batch.length >= MAX_LIVE_LOGS) {
    logBuffer = batch.slice(-MAX_LIVE_LOGS);
  } else {
    const combinedLen = logBuffer.length + batch.length;
    if (combinedLen > MAX_LIVE_LOGS) {
      logBuffer = logBuffer.slice(combinedLen - MAX_LIVE_LOGS).concat(batch);
    } else {
      logBuffer = logBuffer.concat(batch);
    }
  }

  logSeq += batch.length;
  lastLogFlushMs = Date.now();
  logsSnapshot = { logs: logBuffer, seq: logSeq };
  emitLogListeners();
}

function scheduleLogFlush() {
  if (logFlushTimer !== null || logFlushRaf !== null) return;
  if (typeof window === "undefined") {
    flushLiveLogs();
    return;
  }

  const elapsed = Date.now() - lastLogFlushMs;
  const hidden = typeof document !== "undefined" && document.hidden;

  if (!hidden && elapsed >= LOG_FLUSH_MS && typeof window.requestAnimationFrame === "function") {
    logFlushRaf = window.requestAnimationFrame(() => {
      logFlushRaf = null;
      flushLiveLogs();
    });
    return;
  }

  const waitMs = Math.max(16, LOG_FLUSH_MS - elapsed);
  logFlushTimer = window.setTimeout(() => {
    logFlushTimer = null;
    const isHidden = typeof document !== "undefined" && document.hidden;
    if (!isHidden && typeof window.requestAnimationFrame === "function") {
      logFlushRaf = window.requestAnimationFrame(() => {
        logFlushRaf = null;
        flushLiveLogs();
      });
    } else {
      flushLiveLogs();
    }
  }, waitMs);
}

export function pushLiveLog(entry: RunnerLogEvent): void {
  pendingLogs.push(entry);
  scheduleLogFlush();
}

export function clearLiveLogs(): void {
  if (logFlushTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(logFlushTimer);
    logFlushTimer = null;
  }
  if (logFlushRaf !== null && typeof window !== "undefined") {
    window.cancelAnimationFrame(logFlushRaf);
    logFlushRaf = null;
  }
  pendingLogs = [];
  if (logBuffer.length === 0 && logsSnapshot.logs.length === 0) return;
  logBuffer = [];
  logSeq += 1;
  lastLogFlushMs = Date.now();
  logsSnapshot = { logs: [], seq: logSeq };
  emitLogListeners();
}

export function getLiveLogsSnapshot(): LiveLogsSnapshot {
  return logsSnapshot;
}

function subscribeLiveLogs(listener: () => void): () => void {
  logListeners.add(listener);
  return () => {
    logListeners.delete(listener);
  };
}

export function useLiveLogs(): LiveLogsSnapshot {
  return useSyncExternalStore(
    subscribeLiveLogs,
    getLiveLogsSnapshot,
    getLiveLogsSnapshot
  );
}

/* ===========================
   LIVE NODE STATES STORE
=========================== */

const nodeListeners = new Set<() => void>();
let pendingNodeStates: Record<string, NodeStateEvent> | null = null;
let nodeStatesSnapshot: Record<string, NodeStateEvent> = {};
let nodeFlushRaf: number | null = null;
let nodeFlushTimer: number | null = null;

function emitNodeListeners() {
  for (const listener of nodeListeners) {
    listener();
  }
}

function flushLiveNodeStates() {
  if (nodeFlushRaf !== null && typeof window !== "undefined") {
    window.cancelAnimationFrame(nodeFlushRaf);
    nodeFlushRaf = null;
  }
  if (nodeFlushTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(nodeFlushTimer);
    nodeFlushTimer = null;
  }
  if (!pendingNodeStates) return;

  const updates = pendingNodeStates;
  pendingNodeStates = null;

  let changed = false;
  for (const [k, evt] of Object.entries(updates)) {
    const prev = nodeStatesSnapshot[k];
    if (
      !prev ||
      prev.status !== evt.status ||
      prev.detail !== evt.detail ||
      prev.routineId !== evt.routineId ||
      prev.nodeId !== evt.nodeId
    ) {
      changed = true;
      break;
    }
  }
  if (!changed) return;

  nodeStatesSnapshot = { ...nodeStatesSnapshot, ...updates };
  emitNodeListeners();
}

function scheduleNodeFlush() {
  if (nodeFlushRaf !== null || nodeFlushTimer !== null) return;
  if (typeof window === "undefined") {
    flushLiveNodeStates();
    return;
  }
  const hidden = typeof document !== "undefined" && document.hidden;
  if (!hidden && typeof window.requestAnimationFrame === "function") {
    nodeFlushRaf = window.requestAnimationFrame(() => {
      nodeFlushRaf = null;
      flushLiveNodeStates();
    });
  } else {
    nodeFlushTimer = window.setTimeout(() => {
      nodeFlushTimer = null;
      flushLiveNodeStates();
    }, 16);
  }
}

export function setLiveNodeState(key: string, evt: NodeStateEvent): void {
  if (!pendingNodeStates) {
    pendingNodeStates = {};
  }
  pendingNodeStates[key] = evt;
  scheduleNodeFlush();
}

export function clearLiveNodeStates(): void {
  if (nodeFlushRaf !== null && typeof window !== "undefined") {
    window.cancelAnimationFrame(nodeFlushRaf);
    nodeFlushRaf = null;
  }
  if (nodeFlushTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(nodeFlushTimer);
    nodeFlushTimer = null;
  }
  pendingNodeStates = null;
  if (Object.keys(nodeStatesSnapshot).length === 0) return;
  nodeStatesSnapshot = {};
  emitNodeListeners();
}

export function getLiveNodeStatesSnapshot(): Record<string, NodeStateEvent> {
  return nodeStatesSnapshot;
}

function subscribeLiveNodeStates(listener: () => void): () => void {
  nodeListeners.add(listener);
  return () => {
    nodeListeners.delete(listener);
  };
}

export function useLiveNodeStates(): Record<string, NodeStateEvent> {
  return useSyncExternalStore(
    subscribeLiveNodeStates,
    getLiveNodeStatesSnapshot,
    getLiveNodeStatesSnapshot
  );
}

/* ===========================
   VISIBILITY-AWARE INTERVAL
=========================== */

export function useVisibleInterval(
  callback: () => void,
  delayMs: number | null,
  fireOnVisible = true
): void {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;

  useEffect(() => {
    if (delayMs === null || delayMs <= 0) return;
    if (typeof window === "undefined") return;

    let timerId: number | null = null;
    let lastTickAt = Date.now();

    const stop = () => {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
    };

    const start = () => {
      if (timerId !== null) return;
      if (typeof document !== "undefined" && document.hidden) return;
      timerId = window.setInterval(() => {
        lastTickAt = Date.now();
        callbackRef.current();
      }, delayMs);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stop();
      } else {
        const now = Date.now();
        if (fireOnVisible && now - lastTickAt >= delayMs) {
          lastTickAt = now;
          callbackRef.current();
        }
        start();
      }
    };

    start();
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }

    return () => {
      stop();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
    };
  }, [delayMs, fireOnVisible]);
}

/* ===========================
   SHARED 1s LIVE CLOCK
=========================== */

const clockListeners = new Set<() => void>();
let clockNowMs = Date.now();
let clockIntervalId: number | null = null;
let clockVisBound = false;

function tickSharedClock() {
  clockNowMs = Date.now();
  for (const listener of clockListeners) {
    listener();
  }
}

function stopSharedClockTimer() {
  if (clockIntervalId !== null && typeof window !== "undefined") {
    window.clearInterval(clockIntervalId);
    clockIntervalId = null;
  }
}

function startSharedClockTimer() {
  if (
    clockIntervalId !== null ||
    typeof window === "undefined" ||
    clockListeners.size === 0 ||
    (typeof document !== "undefined" && document.hidden)
  ) {
    return;
  }
  clockIntervalId = window.setInterval(tickSharedClock, 1000);
}

function onSharedClockVisibilityChange() {
  if (typeof document === "undefined") return;
  if (document.hidden) {
    stopSharedClockTimer();
  } else if (clockListeners.size > 0) {
    tickSharedClock();
    startSharedClockTimer();
  }
}

function subscribeSharedClock(listener: () => void): () => void {
  if (clockListeners.size === 0) {
    clockNowMs = Date.now();
  }
  clockListeners.add(listener);
  if (!clockVisBound && typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onSharedClockVisibilityChange);
    clockVisBound = true;
  }
  startSharedClockTimer();

  return () => {
    clockListeners.delete(listener);
    if (clockListeners.size === 0) {
      stopSharedClockTimer();
      if (clockVisBound && typeof document !== "undefined") {
        document.removeEventListener(
          "visibilitychange",
          onSharedClockVisibilityChange
        );
        clockVisBound = false;
      }
    }
  };
}

function noopSubscribe(): () => void {
  return () => {};
}

function getSharedClockSnapshot(): number {
  return clockNowMs;
}

export function useLiveSecondClock(enabled: boolean): number {
  return useSyncExternalStore(
    enabled ? subscribeSharedClock : noopSubscribe,
    getSharedClockSnapshot,
    getSharedClockSnapshot
  );
}

/* ===========================
   LIVE RUNTIME HELPER
=========================== */

export function computeLiveRuntimeEntry(
  entry: GameRuntimeEntry | undefined,
  syncedAtMs: number,
  nowMs: number
): GameRuntimeEntry | undefined {
  if (!entry || !entry.running) return entry;
  const extraSecs = Math.max(0, Math.floor((nowMs - syncedAtMs) / 1000));
  if (extraSecs === 0) return entry;
  return {
    ...entry,
    current_session_secs: entry.current_session_secs + extraSecs,
    total_seconds: entry.total_seconds + extraSecs,
    today_seconds: entry.today_seconds + extraSecs,
    week_seconds: entry.week_seconds + extraSecs,
  };
}
