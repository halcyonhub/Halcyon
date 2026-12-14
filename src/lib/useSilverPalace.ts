import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  checkSilverPalaceLauncher,
  fetchSilverPalaceNews,
  getSilverPalaceInstall,
  type SilverPalaceArticle,
  type SilverPalaceInstallInfo,
  type SilverPalaceLauncherCheck,
  type SilverPalaceNewsResponse,
} from "./tauri";

export const SILVER_PALACE_NEWS_STALE_MS = 15 * 60 * 1000;
export const SILVER_PALACE_LAUNCHER_STALE_MS = 6 * 60 * 60 * 1000;
const MAX_BOUNDARY_TIMEOUT_MS = 24 * 60 * 60 * 1000;

export interface SilverPalaceMergedEvent {
  articleId: string;
  title: string;
  description: string | null;
  category: SilverPalaceArticle["category"];
  imageUrl: string | null;
  startTimeMs: number | null;
  endTimeMs: number;
  publishDate: string | null;
  hasLiveArticle: boolean;
  expired: boolean;
}

interface SilverPalaceStoreState {
  install: SilverPalaceInstallInfo | null;
  news: SilverPalaceNewsResponse | null;
  launcherCheck: SilverPalaceLauncherCheck | null;
  loading: boolean;
  refreshing: boolean;
  checkingLauncher: boolean;
  initialized: boolean;
  error: string | null;
}

const listeners = new Set<() => void>();
let state: SilverPalaceStoreState = {
  install: null,
  news: null,
  launcherCheck: null,
  loading: false,
  refreshing: false,
  checkingLauncher: false,
  initialized: false,
  error: null,
};

// Shared monotonic request sequence counter paired with per-domain latest
// sequence numbers so concurrent refreshAll / checkLauncherUpdate / activation
// refreshes can never overwrite newer results with older in-flight responses.
let requestSeq = 0;
let latestInstallSeq = 0;
let latestNewsSeq = 0;
let latestLauncherSeq = 0;
let latestAllOpSeq = 0;
let latestLauncherOpSeq = 0;
let inFlightAll: Promise<void> | null = null;
let inFlightLauncher: Promise<SilverPalaceLauncherCheck | null> | null = null;

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function setState(patch: Partial<SilverPalaceStoreState>) {
  state = { ...state, ...patch };
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): SilverPalaceStoreState {
  return state;
}

function normalizeArticleId(raw: string | null | undefined): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  const digits = trimmed.match(/^\d+$/)?.[0];
  return digits ?? trimmed;
}

function toEpochMs(ts: number | null | undefined): number | null {
  if (typeof ts !== "number" || !Number.isFinite(ts) || ts <= 0) return null;
  return ts > 1_000_000_000_000 ? ts : ts * 1000;
}

export function isSilverPalaceNewsStale(
  news: SilverPalaceNewsResponse | null,
  nowMs = Date.now()
): boolean {
  if (!news) return true;
  if (news.stale || Boolean(news.error)) return true;
  const fetchedMs = toEpochMs(news.fetched_at);
  if (fetchedMs === null) return true;
  return nowMs - fetchedMs > SILVER_PALACE_NEWS_STALE_MS;
}

export function isSilverPalaceLauncherCheckStale(
  launcherCheck: SilverPalaceLauncherCheck | null,
  nowMs = Date.now()
): boolean {
  if (!launcherCheck) return true;
  if (launcherCheck.stale || Boolean(launcherCheck.error)) return true;
  const checkedMs = toEpochMs(launcherCheck.checked_at);
  if (checkedMs === null) return true;
  return nowMs - checkedMs > SILVER_PALACE_LAUNCHER_STALE_MS;
}

export function getNextSilverPalaceEventBoundaryMs(
  install: SilverPalaceInstallInfo | null,
  nowMs = Date.now()
): number | null {
  const events = install?.events ?? [];
  let nextBoundary: number | null = null;

  for (const ev of events) {
    const endTimeMs = Number.isFinite(ev.end_time_ms) ? ev.end_time_ms : 0;
    if (endTimeMs <= nowMs) continue;

    if (nextBoundary === null || endTimeMs < nextBoundary) {
      nextBoundary = endTimeMs;
    }

    const startTimeMs =
      typeof ev.start_time_ms === "number" && Number.isFinite(ev.start_time_ms)
        ? ev.start_time_ms
        : null;
    if (startTimeMs !== null && startTimeMs > nowMs && startTimeMs < endTimeMs) {
      if (nextBoundary === null || startTimeMs < nextBoundary) {
        nextBoundary = startTimeMs;
      }
    }
  }

  return nextBoundary;
}

function buildNewsErrorFallback(reason: unknown): SilverPalaceNewsResponse {
  return (
    state.news ?? {
      articles: [],
      fetched_at: null,
      stale: true,
      error:
        reason instanceof Error
          ? reason.message
          : typeof reason === "string"
          ? reason
          : "Unable to load official Silver Palace feed.",
    }
  );
}

function buildLauncherErrorFallback(reason: unknown): SilverPalaceLauncherCheck {
  return {
    latest_version: state.launcherCheck?.latest_version ?? null,
    update_available: state.launcherCheck?.update_available ?? null,
    checked_at: state.launcherCheck?.checked_at ?? null,
    stale: true,
    error:
      reason instanceof Error
        ? reason.message
        : typeof reason === "string"
        ? reason
        : "Could not check launcher version.",
  };
}

export async function runRefreshAll(force: boolean): Promise<void> {
  if (!force && inFlightAll) {
    return inFlightAll;
  }

  const seq = ++requestSeq;
  latestAllOpSeq = seq;
  latestInstallSeq = seq;
  latestNewsSeq = seq;
  latestLauncherSeq = seq;

  const isInitial = !state.initialized;
  setState({
    loading: isInitial,
    refreshing: !isInitial,
    error: null,
  });

  const promise = (async () => {
    try {
      const [installRes, newsRes, launcherRes] = await Promise.allSettled([
        getSilverPalaceInstall(),
        fetchSilverPalaceNews(force),
        checkSilverPalaceLauncher(force),
      ]);

      const patch: Partial<SilverPalaceStoreState> = {};

      if (seq === latestInstallSeq && installRes.status === "fulfilled") {
        patch.install = installRes.value;
      }

      if (seq === latestNewsSeq) {
        patch.news =
          newsRes.status === "fulfilled"
            ? newsRes.value
            : buildNewsErrorFallback(newsRes.reason);
      }

      if (seq === latestLauncherSeq && launcherRes.status === "fulfilled") {
        patch.launcherCheck = launcherRes.value;
      }

      if (seq === latestAllOpSeq) {
        patch.loading = false;
        patch.refreshing = false;
        patch.initialized = true;
        patch.error =
          installRes.status === "rejected" &&
          newsRes.status === "rejected" &&
          launcherRes.status === "rejected"
            ? installRes.reason instanceof Error
              ? installRes.reason.message
              : "Could not reach Silver Palace backend."
            : null;
      }

      if (Object.keys(patch).length > 0) {
        setState(patch);
      }
    } catch (err) {
      if (seq !== latestAllOpSeq) return;
      setState({
        loading: false,
        refreshing: false,
        initialized: true,
        error:
          err instanceof Error
            ? err.message
            : "Could not refresh Silver Palace data.",
      });
    } finally {
      if (seq === latestAllOpSeq) {
        inFlightAll = null;
      }
    }
  })();

  inFlightAll = promise;
  return promise;
}

export async function runCheckLauncherUpdate(
  force: boolean
): Promise<SilverPalaceLauncherCheck | null> {
  if (!force && inFlightLauncher) {
    return inFlightLauncher;
  }

  const seq = ++requestSeq;
  latestLauncherOpSeq = seq;
  latestInstallSeq = seq;
  latestLauncherSeq = seq;
  setState({ checkingLauncher: true });

  const promise = (async () => {
    try {
      const [installRes, checkRes] = await Promise.allSettled([
        getSilverPalaceInstall(),
        checkSilverPalaceLauncher(force),
      ]);

      const patch: Partial<SilverPalaceStoreState> = {};

      if (seq === latestInstallSeq && installRes.status === "fulfilled") {
        patch.install = installRes.value;
      }

      let returnedCheck: SilverPalaceLauncherCheck | null = state.launcherCheck;
      if (seq === latestLauncherSeq) {
        const nextCheck =
          checkRes.status === "fulfilled"
            ? checkRes.value
            : buildLauncherErrorFallback(checkRes.reason);
        patch.launcherCheck = nextCheck;
        returnedCheck = nextCheck;
      }

      if (seq === latestLauncherOpSeq) {
        patch.checkingLauncher = false;
      }

      if (Object.keys(patch).length > 0) {
        setState(patch);
      }
      return returnedCheck;
    } catch (err) {
      const patch: Partial<SilverPalaceStoreState> = {};
      let returnedCheck: SilverPalaceLauncherCheck | null = state.launcherCheck;
      if (seq === latestLauncherSeq) {
        const fallback = buildLauncherErrorFallback(err);
        patch.launcherCheck = fallback;
        returnedCheck = fallback;
      }
      if (seq === latestLauncherOpSeq) {
        patch.checkingLauncher = false;
      }
      if (Object.keys(patch).length > 0) {
        setState(patch);
      }
      return returnedCheck;
    } finally {
      if (seq === latestLauncherOpSeq) {
        inFlightLauncher = null;
      }
    }
  })();

  inFlightLauncher = promise;
  return promise;
}

export async function runStaleRefreshOnActivate(
  nowMs = Date.now()
): Promise<void> {
  if (inFlightAll) {
    return inFlightAll;
  }

  const needNews = isSilverPalaceNewsStale(state.news, nowMs);
  const needLauncher =
    !inFlightLauncher &&
    isSilverPalaceLauncherCheckStale(state.launcherCheck, nowMs);

  const seq = ++requestSeq;
  latestInstallSeq = seq;
  if (needNews) latestNewsSeq = seq;
  if (needLauncher) latestLauncherSeq = seq;

  const [installRes, newsRes, launcherRes] = await Promise.allSettled([
    getSilverPalaceInstall(),
    needNews ? fetchSilverPalaceNews(false) : Promise.resolve(null),
    needLauncher ? checkSilverPalaceLauncher(false) : Promise.resolve(null),
  ]);

  const patch: Partial<SilverPalaceStoreState> = {};
  if (seq === latestInstallSeq && installRes.status === "fulfilled") {
    patch.install = installRes.value;
  }
  if (needNews && seq === latestNewsSeq) {
    if (newsRes.status === "fulfilled" && newsRes.value !== null) {
      patch.news = newsRes.value;
    } else if (newsRes.status === "rejected") {
      patch.news = buildNewsErrorFallback(newsRes.reason);
    }
  }
  if (needLauncher && seq === latestLauncherSeq) {
    if (launcherRes.status === "fulfilled" && launcherRes.value !== null) {
      patch.launcherCheck = launcherRes.value;
    }
  }

  if (Object.keys(patch).length > 0) {
    setState(patch);
  }
}

export function mergeSilverPalaceEvents(
  install: SilverPalaceInstallInfo | null,
  news: SilverPalaceNewsResponse | null,
  nowMs = Date.now()
): SilverPalaceMergedEvent[] {
  const localEvents = install?.events ?? [];
  if (localEvents.length === 0) return [];

  const articlesById = new Map<string, SilverPalaceArticle>();
  for (const article of news?.articles ?? []) {
    const key = normalizeArticleId(article.id);
    if (key) articlesById.set(key, article);
  }

  const seen = new Set<string>();
  const merged: SilverPalaceMergedEvent[] = [];

  for (const ev of localEvents) {
    const id = normalizeArticleId(ev.article_id);
    const dedupKey = id || `${ev.title}:${ev.end_time_ms}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const startTimeMs =
      typeof ev.start_time_ms === "number" && Number.isFinite(ev.start_time_ms)
        ? ev.start_time_ms
        : null;
    const endTimeMs = Number.isFinite(ev.end_time_ms) ? ev.end_time_ms : 0;

    // Strictly active window: already started (or unbounded start) and not yet ended.
    const notStartedYet = startTimeMs !== null && startTimeMs > nowMs;
    const expired = endTimeMs <= 0 || endTimeMs <= nowMs;
    if (notStartedYet || expired) continue;

    const matched = id ? articlesById.get(id) : undefined;
    const title = matched?.title?.trim() || ev.title.trim();
    if (!title) continue;

    merged.push({
      articleId: id,
      title,
      description: matched?.description?.trim() || null,
      category: matched?.category ?? "events",
      imageUrl: matched?.cover_url || ev.image_url || null,
      startTimeMs,
      endTimeMs,
      publishDate: matched?.publish_date ?? null,
      hasLiveArticle: Boolean(matched),
      expired: false,
    });
  }

  merged.sort((a, b) => a.endTimeMs - b.endTimeMs);
  return merged;
}

export function __resetSilverPalaceStoreForTests() {
  state = {
    install: null,
    news: null,
    launcherCheck: null,
    loading: false,
    refreshing: false,
    checkingLauncher: false,
    initialized: false,
    error: null,
  };
  requestSeq = 0;
  latestInstallSeq = 0;
  latestNewsSeq = 0;
  latestLauncherSeq = 0;
  latestAllOpSeq = 0;
  latestLauncherOpSeq = 0;
  inFlightAll = null;
  inFlightLauncher = null;
  emit();
}

export function useSilverPalace(active: boolean) {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const wasActiveRef = useRef(false);
  const [boundaryEpoch, setBoundaryEpoch] = useState(0);

  useEffect(() => {
    const wasActive = wasActiveRef.current;
    wasActiveRef.current = active;
    if (!active) return;

    if (!state.initialized) {
      if (!inFlightAll) {
        void runRefreshAll(false);
      }
      return;
    }

    if (!wasActive) {
      setBoundaryEpoch(Date.now());
      void runStaleRefreshOnActivate();
    }
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const nowMs = Date.now();
    const nextBoundary = getNextSilverPalaceEventBoundaryMs(snap.install, nowMs);
    if (nextBoundary === null) return;

    const remainingMs = nextBoundary - nowMs;
    const delayMs = Math.min(
      Math.max(50, remainingMs + 50),
      MAX_BOUNDARY_TIMEOUT_MS
    );
    const timer = window.setTimeout(() => {
      setBoundaryEpoch(Date.now());
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [active, snap.install, boundaryEpoch]);

  const refreshAll = useCallback(async (force = false) => {
    await runRefreshAll(force);
  }, []);

  const checkLauncherUpdate = useCallback(async (force = true) => {
    return runCheckLauncherUpdate(force);
  }, []);

  const mergedEvents = useMemo(() => {
    const nowMs =
      boundaryEpoch > 0 ? Math.max(Date.now(), boundaryEpoch) : Date.now();
    return mergeSilverPalaceEvents(snap.install, snap.news, nowMs);
  }, [snap.install, snap.news, boundaryEpoch]);

  return {
    install: snap.install,
    news: snap.news,
    launcherCheck: snap.launcherCheck,
    loading: snap.loading,
    refreshing: snap.refreshing,
    checkingLauncher: snap.checkingLauncher,
    initialized: snap.initialized,
    error: snap.error,
    mergedEvents,
    refreshAll,
    checkLauncherUpdate,
  };
}
