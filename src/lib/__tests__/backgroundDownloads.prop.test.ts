// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fc from "fast-check";
import type { ActivityProgressEvent, GameUpdaterJobState } from "../tauri";
import type { BackgroundDownloadsSnapshot } from "../backgroundDownloads";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let gameProgressHandler: ((job: GameUpdaterJobState) => void) | null = null;
let activityProgressHandler: ((ev: ActivityProgressEvent) => void) | null = null;
let jobsDeferred: Deferred<GameUpdaterJobState[]> = createDeferred();
let onGameProgressDeferred: Deferred<() => void> = createDeferred();

let capturedSubscribe: ((listener: () => void) => () => void) | null = null;
let capturedGetSnapshot: (() => BackgroundDownloadsSnapshot) | null = null;

vi.mock("react", () => ({
  useSyncExternalStore: <T>(
    subscribe: (listener: () => void) => () => void,
    getSnapshot: () => T
  ): T => {
    capturedSubscribe = subscribe;
    capturedGetSnapshot = getSnapshot as unknown as () => BackgroundDownloadsSnapshot;
    return getSnapshot();
  },
}));

vi.mock("sonner", () => ({
  toast: {
    loading: vi.fn(() => "toast-id"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock("../../components/SetupDeckCard", () => ({
  formatClockTimestamp: () => "12:00:00",
}));

vi.mock("../../components/PixelLoader", () => ({
  inferPixelLoaderVariant: () => "downloading",
}));

vi.mock("../activityToast", () => ({
  formatBytes: (n: number) => `${n} B`,
  formatSpeed: (n: number) => `${n} B/s`,
  runTrackedActivity: vi.fn(async ({ run }: { run: () => Promise<unknown> }) => run()),
}));

vi.mock("../tauri", () => ({
  cancelBotDownload: vi.fn(async () => {}),
  cancelGameUpdate: vi.fn(async () => null),
  getGameUpdaterJobs: vi.fn(() => jobsDeferred.promise),
  installHalcyonUpdate: vi.fn(async () => ""),
  launchBotUpdater: vi.fn(async () => ""),
  onActivityProgress: vi.fn(async (cb: (ev: ActivityProgressEvent) => void) => {
    activityProgressHandler = cb;
    return () => {
      if (activityProgressHandler === cb) activityProgressHandler = null;
    };
  }),
  onGameUpdaterProgress: vi.fn((cb: (job: GameUpdaterJobState) => void) => {
    gameProgressHandler = cb;
    return onGameProgressDeferred.promise;
  }),
  pauseBotDownload: vi.fn(async () => {}),
  pauseGameUpdate: vi.fn(async () => null),
  resumeBotDownload: vi.fn(async () => {}),
  resumeGameUpdate: vi.fn(async () => null),
}));

function makeJob(
  gameId: string,
  overrides: Partial<GameUpdaterJobState> = {}
): GameUpdaterJobState {
  return {
    game_id: gameId,
    action: "update",
    stage: "downloading",
    message: "Downloading update 5.4",
    percent: 42,
    downloaded_bytes: 420_000,
    total_bytes: 1_000_000,
    speed_bps: 100_000,
    files_done: 1,
    files_total: 4,
    paused: false,
    running: true,
    error: null,
    ...overrides,
  };
}

async function flushMicrotasks(turns = 6): Promise<void> {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
}

const activeUnsubs: Array<() => void> = [];

async function initFreshStore() {
  vi.resetModules();
  gameProgressHandler = null;
  activityProgressHandler = null;
  capturedSubscribe = null;
  capturedGetSnapshot = null;
  jobsDeferred = createDeferred<GameUpdaterJobState[]>();
  onGameProgressDeferred = createDeferred<() => void>();

  const mod = await import("../backgroundDownloads");
  mod.useBackgroundDownloads();

  expect(capturedSubscribe).not.toBeNull();
  expect(capturedGetSnapshot).not.toBeNull();

  let notifications = 0;
  const unsub = capturedSubscribe!(() => {
    notifications += 1;
  });
  activeUnsubs.push(unsub);

  return {
    getSnapshot: () => capturedGetSnapshot!(),
    getNotificationCount: () => notifications,
    cleanup: () => {
      unsub();
    },
  };
}

beforeEach(() => {
  // ensureInitialized checks for window before subscribing; these store races need no DOM.
  vi.stubGlobal("window", globalThis);
});

afterEach(() => {
  try {
    while (activeUnsubs.length > 0) {
      const fn = activeUnsubs.pop();
      if (fn) fn();
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

const gameIdArb = fc.constantFrom(
  "GenshinImpact",
  "StarRail",
  "ZenlessZoneZero",
  "WutheringWaves",
  "Endfield",
  "Arknights",
  "Nikke"
);

const terminalStageArb = fc.constantFrom("done", "cancelled", "canceled", "error");

describe("backgroundDownloads concurrent init race invariants", () => {
  it("never resurrects a job whose terminal event arrived before initial getGameUpdaterJobs() resolved", async () => {
    await fc.assert(
      fc.asyncProperty(
        gameIdArb,
        terminalStageArb,
        fc.boolean(),
        fc.boolean(),
        async (gameId, terminalStage, emitRunningFirst, terminalBeforeListenerResolves) => {
          const harness = await initFreshStore();

          expect(gameProgressHandler).not.toBeNull();

          const emitEvents = () => {
            if (emitRunningFirst) {
              gameProgressHandler!(
                makeJob(gameId, { stage: "downloading", running: true, percent: 55 })
              );
            }
            gameProgressHandler!(
              makeJob(gameId, {
                stage: terminalStage,
                running: false,
                percent: terminalStage === "done" ? 100 : 55,
                error: terminalStage === "error" ? "network reset" : null,
              })
            );
          };

          if (terminalBeforeListenerResolves) {
            emitEvents();
            onGameProgressDeferred.resolve(() => {});
            await flushMicrotasks();
          } else {
            onGameProgressDeferred.resolve(() => {});
            await flushMicrotasks();
            emitEvents();
          }

          // Resolve initial getGameUpdaterJobs() with a stale running: true snapshot
          jobsDeferred.resolve([
            makeJob(gameId, { stage: "downloading", running: true, percent: 15 }),
          ]);
          await flushMicrotasks();

          const snap = harness.getSnapshot();
          expect(snap.items.some((it) => it.key === gameId)).toBe(false);
          expect(snap.activeCount).toBe(0);

          harness.cleanup();
        }
      ),
      { numRuns: 50 }
    );
  });

  it("hydrates genuinely running sibling jobs from getGameUpdaterJobs() while suppressing stale resurrected jobs", async () => {
    await fc.assert(
      fc.asyncProperty(
        gameIdArb,
        gameIdArb,
        terminalStageArb,
        async (finishedGameId, runningGameId, terminalStage) => {
          fc.pre(finishedGameId !== runningGameId);

          const harness = await initFreshStore();
          onGameProgressDeferred.resolve(() => {});
          await flushMicrotasks();

          // Live terminal event arrives for finishedGameId before initial snapshot resolves
          gameProgressHandler!(
            makeJob(finishedGameId, {
              stage: terminalStage,
              running: false,
              percent: terminalStage === "done" ? 100 : 30,
            })
          );

          // Stale snapshot reports BOTH games as running
          jobsDeferred.resolve([
            makeJob(finishedGameId, { stage: "downloading", running: true, percent: 20 }),
            makeJob(runningGameId, { stage: "downloading", running: true, percent: 64 }),
          ]);
          await flushMicrotasks();

          const snap = harness.getSnapshot();
          expect(snap.items.some((it) => it.key === finishedGameId)).toBe(false);
          const hydrated = snap.items.find((it) => it.key === runningGameId);
          expect(hydrated).toBeDefined();
          expect(hydrated!.percent).toBe(64);
          expect(snap.activeCount).toBe(1);

          harness.cleanup();
        }
      ),
      { numRuns: 40 }
    );
  });

  it("does not overwrite a fresher live running event with a stale getGameUpdaterJobs() snapshot", async () => {
    await fc.assert(
      fc.asyncProperty(
        gameIdArb,
        fc.integer({ min: 50, max: 99 }),
        fc.integer({ min: 1, max: 49 }),
        async (gameId, livePercent, stalePercent) => {
          const harness = await initFreshStore();
          onGameProgressDeferred.resolve(() => {});
          await flushMicrotasks();

          gameProgressHandler!(
            makeJob(gameId, { stage: "downloading", running: true, percent: livePercent })
          );

          jobsDeferred.resolve([
            makeJob(gameId, { stage: "downloading", running: true, percent: stalePercent }),
          ]);
          await flushMicrotasks();

          const snap = harness.getSnapshot();
          const item = snap.items.find((it) => it.key === gameId);
          expect(item).toBeDefined();
          expect(item!.percent).toBe(livePercent);

          harness.cleanup();
        }
      ),
      { numRuns: 40 }
    );
  });
});
