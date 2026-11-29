import { useCallback, useEffect, useRef, useState } from "react";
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
import { GameEndgameStrip } from "../HoyolabWidgets";
import { GenshinProfileView } from "./GenshinProfileView";
import { StarRailProfileView } from "./StarRailProfileView";
import { ZzzProfileView } from "./ZzzProfileView";
import { ArknightsProfileView } from "./ArknightsProfileView";
import { EndfieldProfileView } from "./EndfieldProfileView";
import { NikkeProfileView } from "./NikkeProfileView";
import { ProfileEmptyState, ProfileSkeleton } from "./ProfilePrimitives";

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

  const load = useCallback(
    async (force: boolean) => {
      const existing = profileCache.get(gameId);
      if (
        !force &&
        existing &&
        Date.now() - existing.fetchedAtMs < PROFILE_CACHE_TTL_MS
      ) {
        setEntry(existing);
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
        if (
          gameId === "GenshinImpact" ||
          gameId === "StarRail" ||
          gameId === "ZenlessZoneZero"
        ) {
          const res = await fetchHoyoProfile(gameId);
          fetchedAt = res.fetched_at;
          next = { fetchedAtMs: Date.now(), hoyo: res };
        } else if (gameId === "Arknights") {
          const res = await fetchArknightsProfile();
          fetchedAt = res.fetched_at;
          next = { fetchedAtMs: Date.now(), arknights: res };
        } else if (gameId === "Endfield") {
          const res = await fetchEndfieldProfile();
          fetchedAt = res.fetched_at;
          next = { fetchedAtMs: Date.now(), endfield: res };
        } else if (gameId === "Nikke") {
          const res = await fetchNikkeProfile();
          fetchedAt = res.fetched_at;
          next = { fetchedAtMs: Date.now(), nikke: res };
        } else {
          return;
        }
        profileCache.set(gameId, next);
        setEntry(next);
        onSyncRef.current?.(false, fetchedAt);
      } catch (err) {
        setError(
          typeof err === "string"
            ? err
            : `Could not load ${GAMES[gameId].name} profile.`
        );
        onSyncRef.current?.(false);
      } finally {
        setLoading(false);
      }
    },
    [gameId]
  );

  useEffect(() => {
    const isForcedRefresh = refreshNonce !== lastNonceRef.current && refreshNonce > 0;
    lastNonceRef.current = refreshNonce;
    setEntry(profileCache.get(gameId) ?? null);
    load(isForcedRefresh);
  }, [gameId, refreshNonce, load]);

  const gameModes = endgameModes.filter((m) => m.game === gameId);

  // Skeleton only on initial cold load (stale-while-revalidate preserves loaded view during refresh)
  if (!entry && loading) {
    return (
      <div className="mt-4 space-y-5">
        {gameModes.length > 0 && (
          <GameEndgameStrip gameId={gameId} modes={endgameModes} />
        )}
        <ProfileSkeleton
          endgameCols={gameId === "ZenlessZoneZero" ? 2 : gameId === "StarRail" ? 4 : 3}
          rosterCols={gameId === "Nikke" ? 5 : gameId === "Arknights" ? 3 : 4}
        />
      </div>
    );
  }

  if (error && !entry) {
    return (
      <div className="mt-4 space-y-4">
        {gameModes.length > 0 && (
          <GameEndgameStrip gameId={gameId} modes={endgameModes} />
        )}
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
        <div className="mt-4 space-y-4">
          {gameModes.length > 0 && (
            <GameEndgameStrip gameId={gameId} modes={endgameModes} />
          )}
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
        <div className="mt-4 space-y-4">
          {gameModes.length > 0 && (
            <GameEndgameStrip gameId={gameId} modes={endgameModes} />
          )}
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
    if (gameId === "GenshinImpact") {
      return (
        <div className="pb-6">
          <GenshinProfileView
            key={res.profile.player.uid}
            profile={res.profile}
            fallbackModes={gameModes}
          />
        </div>
      );
    }
    if (gameId === "StarRail") {
      return (
        <div className="pb-6">
          <StarRailProfileView
            key={res.profile.player.uid}
            profile={res.profile}
            fallbackModes={gameModes}
          />
        </div>
      );
    }
    return (
      <div className="pb-6">
        <ZzzProfileView
          key={res.profile.player.uid}
          profile={res.profile}
          fallbackModes={gameModes}
        />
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
        <ArknightsProfileView key={res.profile.uid} profile={res.profile} />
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
        <EndfieldProfileView key={res.profile.role_id} profile={res.profile} />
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
        <NikkeProfileView key={res.profile.game_uid} profile={res.profile} />
      </div>
    );
  }

  return null;
}

export { ProfileTabPanel, useTabDirection } from "./ProfilePrimitives";
