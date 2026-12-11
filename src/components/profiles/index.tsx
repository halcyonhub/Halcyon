import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { GAMES, type GameId } from "../../lib/utils";
import {
  fetchArknightsProfile,
  fetchEndfieldProfile,
  fetchHoyoProfile,
  fetchNikkeProfile,
  type ArknightsProfileResponse,
  type EndgameModeEntry,
  type EndfieldProfileResponse,
  type HoyoProfileResponse,
  type NikkeProfileResponse,
} from "../../lib/tauri";
import { ProfileEmptyState, ProfileSkeleton } from "./ProfilePrimitives";

const GenshinProfileView = lazy(() =>
  import("./GenshinProfileView").then((m) => ({ default: m.GenshinProfileView }))
);
const StarRailProfileView = lazy(() =>
  import("./StarRailProfileView").then((m) => ({ default: m.StarRailProfileView }))
);
const ZzzProfileView = lazy(() =>
  import("./ZzzProfileView").then((m) => ({ default: m.ZzzProfileView }))
);
const ArknightsProfileView = lazy(() =>
  import("./ArknightsProfileView").then((m) => ({ default: m.ArknightsProfileView }))
);
const EndfieldProfileView = lazy(() =>
  import("./EndfieldProfileView").then((m) => ({ default: m.EndfieldProfileView }))
);
const NikkeProfileView = lazy(() =>
  import("./NikkeProfileView").then((m) => ({ default: m.NikkeProfileView }))
);

type CachedEntry = {
  fetchedAtMs: number;
  hoyo?: HoyoProfileResponse;
  arknights?: ArknightsProfileResponse;
  endfield?: EndfieldProfileResponse;
  nikke?: NikkeProfileResponse;
};

const PROFILE_CACHE_TTL_MS = 10 * 60 * 1000;
const profileCache = new Map<GameId, CachedEntry>();

export function invalidateGameProfileCache(gameId?: GameId) {
  if (gameId) profileCache.delete(gameId);
  else profileCache.clear();
}

export function GameProfileTab({
  gameId,
  endgameModes,
  refreshNonce = 0,
  onOpenSettings,
  onSyncStateChange,
}: {
  gameId: GameId;
  endgameModes: EndgameModeEntry[];
  refreshNonce?: number;
  onOpenSettings?: () => void;
  onSyncStateChange?: (syncing: boolean, syncedAt?: string) => void;
}) {
  const [entry, setEntry] = useState<CachedEntry | null>(
    () => profileCache.get(gameId) ?? null
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const onSyncRef = useRef(onSyncStateChange);
  onSyncRef.current = onSyncStateChange;
  const lastNonceRef = useRef<number>(refreshNonce);
  const requestIdRef = useRef<number>(0);
  const mountedRef = useRef<boolean>(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
    };
  }, []);

  const load = useCallback(
    async (force: boolean) => {
      const reqId = ++requestIdRef.current;
      const targetGameId = gameId;
      const existing = profileCache.get(targetGameId);
      if (
        !force &&
        existing &&
        Date.now() - existing.fetchedAtMs < PROFILE_CACHE_TTL_MS
      ) {
        setEntry(existing);
        setLoading(false);
        setError(null);
        const cachedAt =
          existing.hoyo?.fetched_at ||
          existing.arknights?.fetched_at ||
          existing.endfield?.fetched_at ||
          existing.nikke?.fetched_at ||
          "";
        onSyncRef.current?.(false, cachedAt);
        return;
      }

      setLoading(true);
      onSyncRef.current?.(true);
      setError(null);

      try {
        let next: CachedEntry;
        let fetchedAt = "";
        let cacheable = false;
        if (
          targetGameId === "GenshinImpact" ||
          targetGameId === "StarRail" ||
          targetGameId === "ZenlessZoneZero"
        ) {
          const res = await fetchHoyoProfile(targetGameId);
          fetchedAt = res.fetched_at;
          next = { fetchedAtMs: Date.now(), hoyo: res };
          cacheable = res.connected && res.profile != null;
        } else if (targetGameId === "Arknights") {
          const res = await fetchArknightsProfile();
          fetchedAt = res.fetched_at;
          next = { fetchedAtMs: Date.now(), arknights: res };
          cacheable = res.connected && res.profile != null;
        } else if (targetGameId === "Endfield") {
          const res = await fetchEndfieldProfile();
          fetchedAt = res.fetched_at;
          next = { fetchedAtMs: Date.now(), endfield: res };
          cacheable = res.connected && res.profile != null;
        } else if (targetGameId === "Nikke") {
          const res = await fetchNikkeProfile();
          fetchedAt = res.fetched_at;
          next = { fetchedAtMs: Date.now(), nikke: res };
          cacheable = res.connected && res.profile != null;
        } else {
          if (mountedRef.current && requestIdRef.current === reqId) {
            onSyncRef.current?.(false);
          }
          return;
        }
        if (cacheable) {
          profileCache.set(targetGameId, next);
        } else {
          profileCache.delete(targetGameId);
        }
        if (!mountedRef.current || requestIdRef.current !== reqId) return;
        setEntry(next);
        onSyncRef.current?.(false, fetchedAt);
      } catch (err) {
        if (!mountedRef.current || requestIdRef.current !== reqId) return;
        setError(
          typeof err === "string"
            ? err
            : `Could not load ${GAMES[targetGameId].name} profile.`
        );
        onSyncRef.current?.(false);
      } finally {
        if (mountedRef.current && requestIdRef.current === reqId) {
          setLoading(false);
        }
      }
    },
    [gameId]
  );

  useEffect(() => {
    const isForcedRefresh = refreshNonce !== lastNonceRef.current && refreshNonce > 0;
    lastNonceRef.current = refreshNonce;
    setEntry(profileCache.get(gameId) ?? null);
    setError(null);
    void load(isForcedRefresh);
    return () => {
      requestIdRef.current += 1;
    };
  }, [gameId, refreshNonce, load]);

  const gameModes = endgameModes.filter((m) => m.game === gameId);

  const skeletonProps: {
    endgameCols: number;
    rosterCols: number;
    selectorCols: number;
    avatarShape: "circle" | "rounded";
  } =
    gameId === "ZenlessZoneZero"
      ? { endgameCols: 2, rosterCols: 4, selectorCols: 4, avatarShape: "circle" }
      : gameId === "StarRail"
      ? { endgameCols: 4, rosterCols: 4, selectorCols: 4, avatarShape: "circle" }
      : gameId === "Arknights"
      ? { endgameCols: 3, rosterCols: 3, selectorCols: 4, avatarShape: "rounded" }
      : gameId === "Endfield"
      ? { endgameCols: 3, rosterCols: 4, selectorCols: 4, avatarShape: "rounded" }
      : gameId === "Nikke"
      ? { endgameCols: 3, rosterCols: 5, selectorCols: 5, avatarShape: "rounded" }
      : { endgameCols: 3, rosterCols: 4, selectorCols: 4, avatarShape: "circle" };

  // Skeleton only on initial cold load (stale-while-revalidate preserves loaded view during refresh)
  if (!entry && loading) {
    return (
      <div className="mt-2 pb-6">
        <ProfileSkeleton {...skeletonProps} />
      </div>
    );
  }

  if (error && !entry) {
    return (
      <div className="mt-4 pb-6">
        <ProfileEmptyState
          variant="error"
          title={`Couldn't load ${GAMES[gameId].name} profile`}
          description={error}
          onRetry={() => load(true)}
          retrying={loading}
          onOpenSettings={onOpenSettings}
        />
      </div>
    );
  }

  // HoYo Games
  if (
    gameId === "GenshinImpact" ||
    gameId === "StarRail" ||
    gameId === "ZenlessZoneZero"
  ) {
    const res = entry?.hoyo;
    if (!res || !res.connected) {
      return (
        <div className="mt-4 pb-6">
          <ProfileEmptyState
            variant="disconnected"
            title="Connect HoYoLAB to view your profile"
            description={`Link your HoYoLAB account in Settings to display your ${GAMES[gameId].name} dossier, character builds, exploration, and live endgame clear logs.`}
            onOpenSettings={onOpenSettings}
          />
        </div>
      );
    }
    if (!res.profile) {
      return (
        <div className="mt-4 pb-6">
          <ProfileEmptyState
            variant="error"
            title={`${GAMES[gameId].shortName} profile unavailable`}
            description={
              res.error ||
              "Make sure your HoYoLAB Battle Chronicle is enabled and your cookie is up to date."
            }
            onRetry={() => load(true)}
            retrying={loading}
            onOpenSettings={onOpenSettings}
          />
        </div>
      );
    }
    const suspenseFallback = (
      <div className="mt-2">
        <ProfileSkeleton {...skeletonProps} />
      </div>
    );
    if (gameId === "GenshinImpact") {
      return (
        <div className="pb-6">
          <Suspense fallback={suspenseFallback}>
            <GenshinProfileView
              key={res.profile.player.uid}
              profile={res.profile}
              fallbackModes={gameModes}
            />
          </Suspense>
        </div>
      );
    }
    if (gameId === "StarRail") {
      return (
        <div className="pb-6">
          <Suspense fallback={suspenseFallback}>
            <StarRailProfileView
              key={res.profile.player.uid}
              profile={res.profile}
              fallbackModes={gameModes}
            />
          </Suspense>
        </div>
      );
    }
    return (
      <div className="pb-6">
        <Suspense fallback={suspenseFallback}>
          <ZzzProfileView
            key={res.profile.player.uid}
            profile={res.profile}
            fallbackModes={gameModes}
          />
        </Suspense>
      </div>
    );
  }

  // Arknights
  if (gameId === "Arknights") {
    const res = entry?.arknights;
    if (!res || !res.connected) {
      return (
        <div className="mt-4 pb-6">
          <ProfileEmptyState
            variant="disconnected"
            title="Connect Yostar Passport to view your Rhodes Island dossier"
            description="Sign in to Arknights in Settings to display your Doctor profile, Support Units, Elite 2 operators, Medals, Annihilation, and Integrated Strategies."
            onOpenSettings={onOpenSettings}
          />
        </div>
      );
    }
    if (!res.profile) {
      return (
        <div className="mt-4 pb-6">
          <ProfileEmptyState
            variant="error"
            title="Arknights dossier unavailable"
            description={res.error || "Could not load your Arknights profile snapshot."}
            onRetry={() => load(true)}
            retrying={loading}
            onOpenSettings={onOpenSettings}
          />
        </div>
      );
    }
    return (
      <div className="pb-6">
        <Suspense
          fallback={
            <div className="mt-2">
              <ProfileSkeleton
                endgameCols={3}
                rosterCols={3}
                selectorCols={4}
                avatarShape="rounded"
              />
            </div>
          }
        >
          <ArknightsProfileView key={res.profile.uid} profile={res.profile} />
        </Suspense>
      </div>
    );
  }

  // Arknights: Endfield
  if (gameId === "Endfield") {
    const res = entry?.endfield;
    if (!res || !res.connected) {
      return (
        <div className="mt-4 pb-6">
          <ProfileEmptyState
            variant="disconnected"
            title="Connect SKPort to view your Endfield dossier"
            description="Link your SKPort account in Settings to inspect your Endministrator profile, Field Squad, weapons, Protocol gear, Talos-II domains, and Dijiang modules."
            onOpenSettings={onOpenSettings}
          />
        </div>
      );
    }
    if (!res.profile) {
      return (
        <div className="mt-4 pb-6">
          <ProfileEmptyState
            variant="error"
            title="Endfield dossier unavailable"
            description={res.error || "Could not load your SKPort Endfield card."}
            onRetry={() => load(true)}
            retrying={loading}
            onOpenSettings={onOpenSettings}
          />
        </div>
      );
    }
    return (
      <div className="pb-6">
        <Suspense
          fallback={
            <div className="mt-2">
              <ProfileSkeleton
                endgameCols={3}
                rosterCols={4}
                selectorCols={4}
                avatarShape="rounded"
              />
            </div>
          }
        >
          <EndfieldProfileView key={res.profile.role_id} profile={res.profile} />
        </Suspense>
      </div>
    );
  }

  // NIKKE
  if (gameId === "Nikke") {
    const res = entry?.nikke;
    if (!res || !res.connected) {
      return (
        <div className="mt-4 pb-6">
          <ProfileEmptyState
            variant="disconnected"
            title="Connect BlaBlaLink to view your Commander file"
            description="Link your BlaBlaLink cookie in Settings to view your Commander level, Synchro Device, Top-5 Squad CP, Towers, Recycling Room, and Overload gear."
            onOpenSettings={onOpenSettings}
          />
        </div>
      );
    }
    if (!res.profile) {
      return (
        <div className="mt-4 pb-6">
          <ProfileEmptyState
            variant="error"
            title="NIKKE Commander file unavailable"
            description={res.error || "Could not load your BlaBlaLink profile."}
            onRetry={() => load(true)}
            retrying={loading}
            onOpenSettings={onOpenSettings}
          />
        </div>
      );
    }
    return (
      <div className="pb-6">
        <Suspense
          fallback={
            <div className="mt-2">
              <ProfileSkeleton
                endgameCols={3}
                rosterCols={5}
                selectorCols={5}
                avatarShape="rounded"
              />
            </div>
          }
        >
          <NikkeProfileView key={res.profile.game_uid} profile={res.profile} />
        </Suspense>
      </div>
    );
  }

  return null;
}

export { ProfileTabPanel, useTabDirection } from "./ProfilePrimitives";
