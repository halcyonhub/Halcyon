import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  SilverPalaceInstallInfo,
  SilverPalaceLauncherCheck,
  SilverPalaceNewsResponse,
} from "../tauri";

const mockGetInstall = vi.fn<() => Promise<SilverPalaceInstallInfo>>();
const mockFetchNews = vi.fn<(force?: boolean) => Promise<SilverPalaceNewsResponse>>();
const mockCheckLauncher = vi.fn<
  (force?: boolean) => Promise<SilverPalaceLauncherCheck>
>();

vi.mock("../tauri", () => ({
  getSilverPalaceInstall: () => mockGetInstall(),
  fetchSilverPalaceNews: (force?: boolean) => mockFetchNews(force),
  checkSilverPalaceLauncher: (force?: boolean) => mockCheckLauncher(force),
}));

import {
  SILVER_PALACE_LAUNCHER_STALE_MS,
  SILVER_PALACE_NEWS_STALE_MS,
  __resetSilverPalaceStoreForTests,
  getNextSilverPalaceEventBoundaryMs,
  isSilverPalaceLauncherCheckStale,
  isSilverPalaceNewsStale,
  mergeSilverPalaceEvents,
  runCheckLauncherUpdate,
  runRefreshAll,
  runStaleRefreshOnActivate,
} from "../useSilverPalace";
import {
  isSafeElementaImageUrl,
  parseCalendarDateLocal,
} from "../../components/SilverPalaceProfileView";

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

function makeInstall(
  overrides: Partial<SilverPalaceInstallInfo> = {}
): SilverPalaceInstallInfo {
  return {
    game_installed: true,
    launcher_installed: true,
    game_root: "D:\\SilverPalace",
    game_exe: "D:\\SilverPalace\\SilverPalaceClient.exe",
    launcher_exe: "D:\\SilverPalace\\Launcher.exe",
    game_version: "1.0.0",
    game_region: "Global",
    game_environment: "Prod",
    install_date: "2026-12-01",
    launcher_version: "1.2.8",
    template_version: null,
    events: [],
    ...overrides,
  };
}

describe("Silver Palace event window boundaries", () => {
  it("excludes future events and expired events, returning only active windows sorted by end time", () => {
    const now = 1_700_000_000_000;
    const install = makeInstall({
      events: [
        {
          article_id: "1",
          title: "Expired event",
          start_time_ms: now - 10_000,
          end_time_ms: now, // exact boundary = expired
          image_url: null,
        },
        {
          article_id: "2",
          title: "Future event",
          start_time_ms: now + 60_000,
          end_time_ms: now + 3_600_000,
          image_url: null,
        },
        {
          article_id: "3",
          title: "Active later",
          start_time_ms: now - 1_000,
          end_time_ms: now + 90_000,
          image_url: null,
        },
        {
          article_id: "4",
          title: "Active sooner (open start)",
          start_time_ms: null,
          end_time_ms: now + 30_000,
          image_url: null,
        },
        {
          article_id: "5",
          title: "Zero end time",
          start_time_ms: null,
          end_time_ms: 0,
          image_url: null,
        },
      ],
    });

    const merged = mergeSilverPalaceEvents(install, null, now);
    expect(merged.map((e) => e.articleId)).toEqual(["4", "3"]);
  });

  it("computes the earliest upcoming start_time_ms or end_time_ms boundary", () => {
    const now = 1_700_000_000_000;
    const install = makeInstall({
      events: [
        {
          article_id: "1",
          title: "Past",
          start_time_ms: now - 10_000,
          end_time_ms: now - 1_000,
          image_url: null,
        },
        {
          article_id: "2",
          title: "Active",
          start_time_ms: now - 5_000,
          end_time_ms: now + 50_000,
          image_url: null,
        },
        {
          article_id: "3",
          title: "Upcoming sooner",
          start_time_ms: now + 20_000,
          end_time_ms: now + 80_000,
          image_url: null,
        },
      ],
    });

    expect(getNextSilverPalaceEventBoundaryMs(install, now)).toBe(now + 20_000);
    expect(getNextSilverPalaceEventBoundaryMs(install, now + 20_000)).toBe(
      now + 50_000
    );
    expect(getNextSilverPalaceEventBoundaryMs(install, now + 80_000)).toBeNull();
  });
});

describe("Silver Palace staleness helpers", () => {
  it("flags news stale after 15 minutes and launcher check stale after 6 hours", () => {
    const nowMs = 1_750_000_000_000;
    const nowSec = Math.floor(nowMs / 1000);

    expect(
      isSilverPalaceNewsStale(
        {
          articles: [],
          fetched_at: nowSec - 60,
          stale: false,
          error: null,
        },
        nowMs
      )
    ).toBe(false);

    expect(
      isSilverPalaceNewsStale(
        {
          articles: [],
          fetched_at: nowSec - Math.ceil(SILVER_PALACE_NEWS_STALE_MS / 1000) - 1,
          stale: false,
          error: null,
        },
        nowMs
      )
    ).toBe(true);

    expect(
      isSilverPalaceLauncherCheckStale(
        {
          latest_version: "1.2.8",
          update_available: false,
          checked_at: nowSec - 300,
          stale: false,
          error: null,
        },
        nowMs
      )
    ).toBe(false);

    expect(
      isSilverPalaceLauncherCheckStale(
        {
          latest_version: "1.2.8",
          update_available: false,
          checked_at:
            nowSec - Math.ceil(SILVER_PALACE_LAUNCHER_STALE_MS / 1000) - 1,
          stale: false,
          error: null,
        },
        nowMs
      )
    ).toBe(true);
  });
});

describe("Silver Palace shared request ordering & activation refresh", () => {
  beforeEach(() => {
    __resetSilverPalaceStoreForTests();
    mockGetInstall.mockReset();
    mockFetchNews.mockReset();
    mockCheckLauncher.mockReset();
  });

  it("prevents an older in-flight refreshAll from overwriting a newer checkLauncherUpdate(true)", async () => {
    const oldInstall = createDeferred<SilverPalaceInstallInfo>();
    const oldNews = createDeferred<SilverPalaceNewsResponse>();
    const oldLauncher = createDeferred<SilverPalaceLauncherCheck>();

    const newInstall = createDeferred<SilverPalaceInstallInfo>();
    const newLauncher = createDeferred<SilverPalaceLauncherCheck>();

    mockGetInstall
      .mockReturnValueOnce(oldInstall.promise)
      .mockReturnValueOnce(newInstall.promise);
    mockFetchNews.mockReturnValueOnce(oldNews.promise);
    mockCheckLauncher
      .mockReturnValueOnce(oldLauncher.promise)
      .mockReturnValueOnce(newLauncher.promise);

    const refreshPromise = runRefreshAll(false);
    const checkPromise = runCheckLauncherUpdate(true);

    // Newer launcher check completes first
    newInstall.resolve(makeInstall({ launcher_version: "1.3.0" }));
    newLauncher.resolve({
      latest_version: "1.3.0",
      update_available: false,
      checked_at: 2000,
      stale: false,
      error: null,
    });
    const checkResult = await checkPromise;
    expect(checkResult?.latest_version).toBe("1.3.0");

    // Older refreshAll completes later with stale launcher info + valid news
    oldInstall.resolve(makeInstall({ launcher_version: "1.2.0" }));
    oldNews.resolve({
      articles: [
        {
          id: "101",
          title: "Official update",
          description: "Notes",
          category: "news",
          cover_url: null,
          published_at: 2000,
          publish_date: "2026-12-14",
        },
      ],
      fetched_at: 2000,
      stale: false,
      error: null,
    });
    oldLauncher.resolve({
      latest_version: "1.2.0",
      update_available: true,
      checked_at: 1000,
      stale: false,
      error: null,
    });
    await refreshPromise;

    // Verify via a subsequent non-stale activation refresh that news stayed fresh
    // and launcherCheck stayed at 1.3.0 (not overwritten by 1.2.0)
    mockGetInstall.mockResolvedValueOnce(makeInstall({ launcher_version: "1.3.0" }));
    await runStaleRefreshOnActivate(2000 * 1000 + 60_000);
    // Neither news nor launcherCheck should be refetched because both have timestamps at 2000s!
    expect(mockFetchNews).toHaveBeenCalledTimes(1);
    expect(mockCheckLauncher).toHaveBeenCalledTimes(2);
    expect(mockGetInstall).toHaveBeenCalledTimes(3);
  });

  it("refreshes only stale domains on activation while always re-reading local install", async () => {
    const baseSec = 1_750_000_000;
    mockGetInstall.mockResolvedValue(makeInstall());
    mockFetchNews.mockResolvedValue({
      articles: [],
      fetched_at: baseSec,
      stale: false,
      error: null,
    });
    mockCheckLauncher.mockResolvedValue({
      latest_version: "1.2.8",
      update_available: false,
      checked_at: baseSec,
      stale: false,
      error: null,
    });

    await runRefreshAll(false);
    expect(mockGetInstall).toHaveBeenCalledTimes(1);
    expect(mockFetchNews).toHaveBeenCalledTimes(1);
    expect(mockCheckLauncher).toHaveBeenCalledTimes(1);

    // 20 minutes later: news (>15m) is stale, launcher check (<6h) is fresh
    await runStaleRefreshOnActivate((baseSec + 20 * 60) * 1000);
    expect(mockGetInstall).toHaveBeenCalledTimes(2);
    expect(mockFetchNews).toHaveBeenCalledTimes(2);
    expect(mockFetchNews).toHaveBeenLastCalledWith(false);
    expect(mockCheckLauncher).toHaveBeenCalledTimes(1);

    // 7 hours later: launcher check (>6h) is now stale too
    await runStaleRefreshOnActivate((baseSec + 7 * 3600) * 1000);
    expect(mockGetInstall).toHaveBeenCalledTimes(3);
    expect(mockCheckLauncher).toHaveBeenCalledTimes(2);
    expect(mockCheckLauncher).toHaveBeenLastCalledWith(false);
  });
});

describe("Silver Palace date parsing & defensive image host validation", () => {
  it("parses YYYY-MM-DD as a local calendar date without UTC timezone shift", () => {
    const d = parseCalendarDateLocal("2026-12-14");
    expect(d).not.toBeNull();
    expect(d!.getFullYear()).toBe(2026);
    expect(d!.getMonth()).toBe(11);
    expect(d!.getDate()).toBe(14);
    expect(d!.getHours()).toBe(0);

    // Rejects invalid calendar dates
    expect(parseCalendarDateLocal("2026-02-31")).toBeNull();
    expect(parseCalendarDateLocal("")).toBeNull();
  });

  it("allows only https elementagames.com and *.elementagames.com image URLs", () => {
    expect(
      isSafeElementaImageUrl("https://elementagames.com/assets/cover.webp")
    ).toBe(true);
    expect(
      isSafeElementaImageUrl(
        "https://cdn.silverpalace.elementagames.com/news/123.png"
      )
    ).toBe(true);

    // Reject plaintext http, spoofing hosts, userinfo tricks, and non-https schemes
    expect(
      isSafeElementaImageUrl("http://cdn.elementagames.com/news/123.png")
    ).toBe(false);
    expect(
      isSafeElementaImageUrl("https://evilelementagames.com/news/123.png")
    ).toBe(false);
    expect(
      isSafeElementaImageUrl("https://elementagames.com.evil.org/news/123.png")
    ).toBe(false);
    expect(
      isSafeElementaImageUrl("https://elementagames.com@evil.org/news/123.png")
    ).toBe(false);
    expect(isSafeElementaImageUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeElementaImageUrl("data:image/png;base64,AAAA")).toBe(false);
    expect(isSafeElementaImageUrl(null)).toBe(false);
    expect(isSafeElementaImageUrl("")).toBe(false);
  });
});
