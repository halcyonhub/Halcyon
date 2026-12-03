import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BellOff,
  Camera,
  Check,
  Clock,
  Coins,
  Copy,
  Factory,
  FolderOpen,
  Inbox,
  Maximize2,
  Moon,
  Play,
  Radar,
  RefreshCw,
  Rocket,
  Send,
  SlidersHorizontal,
  Square,
  Trash2,
  Wifi,
  X,
} from "../icons";
import { halcyonToast } from "../../lib/halcyonToast";
import { DotMatrixBar } from "../DotMatrixBar";
import { GameEnergyIcon } from "../GameEnergyIcon";
import { PixelLoader } from "../PixelLoader";
import {
  LiveSessionClock,
  RollingCounter,
  RollingFraction,
  RollingPlaytime,
  RollingValue,
} from "../RollingMetrics";
import { SegmentedControl } from "../SegmentedControl";
import { gentleEase, snappySpring } from "../../lib/motion";
import {
  captureDesktopScreenBase64,
  cleanupProcesses,
  fetchActiveRedeemCodes,
  fetchHoyoLedgers,
  getCachedArknightsProfile,
  getRemoteAccessStatus,
  getSchedule,
  getUiState,
  getWebhookConfig,
  openAutomationFolder,
  saveWebhookConfig,
  sendStaminaDigest,
  setTailscaleServe,
  type ArknightsNotesResponse,
  type ArknightsProfile,
  type ArknightsProfileResponse,
  type ArknightsRecruitSlot,
  type EndfieldNotesResponse,
  type EndgameSummaryResponse,
  type FgoNotesResponse,
  type GameRuntimeEntry,
  type HoyoLedgersBundle,
  type HoyoMonthlyLedger,
  type HoyolabCheckinStatus,
  type HoyolabNotesResponse,
  type MorimensNotesResponse,
  type NikkeNotesResponse,
  type NikkeProfileResponse,
  type RemoteAccessStatus,
  type RunHistoryResponse,
  type RunRecord,
  type ScheduleInfo,
  type StaminaDigestEntry,
  type WebhookConfig,
  type WuwaProfile,
} from "../../lib/tauri";
import {
  GAMES,
  GAME_LIST,
  cn,
  formatPlaytime,
  formatRelativeTimestamp,
  type GameId,
} from "../../lib/utils";
import { cachedFetch, primeCache } from "../../lib/fetchCache";
import {
  computeLiveRuntimeEntry,
  useVisibleInterval,
} from "../../lib/liveStores";
import {
  WidgetCalmState,
  WidgetFrame,
  formatEtaShort,
  useContainerSize,
  type WidgetConfigProps,
  type WidgetSizeProps,
} from "./WidgetPrimitives";

const PLAYTIME_RANGE_OPTIONS: readonly { id: PlaytimeRange; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "7d", label: "7d" },
  { id: "all", label: "All" },
];

const CURRENCY_MODE_OPTIONS: readonly { id: "income" | "stash"; label: string }[] = [
  { id: "income", label: "Income" },
  { id: "stash", label: "Stash" },
];

const LIVE_SCREEN_POLL_OPTIONS: readonly {
  id: ScreenPollInterval;
  label: string;
}[] = [
  { id: "manual", label: "Manual" },
  { id: "10s", label: "10s" },
  { id: "30s", label: "30s" },
];

/* ===========================
   SHARED LOCAL HELPERS
=========================== */

function MiniSwitch({
  checked,
  disabled,
  label,
  onToggle,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        "btn-press relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full border transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40",
        checked
          ? "border-transparent bg-[var(--switch-on-bg)]"
          : "border-[var(--border-strong)] bg-[var(--bg-sidebar)]"
      )}
    >
      <span
        className={cn(
          "switch-thumb pointer-events-none block h-[12px] w-[12px] rounded-full shadow-sm",
          checked
            ? "translate-x-[16px] bg-[var(--switch-thumb-on)]"
            : "translate-x-[2px] bg-[var(--text-muted)]"
        )}
      />
    </button>
  );
}

const REDEEMED_STORAGE_KEY = "halcyon.redeemedCodes.v1";

function readRedeemedCodeSet(): Set<string> {
  try {
    const raw = localStorage.getItem(REDEEMED_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed.map(String));
    }
  } catch {
    // ignore storage errors
  }
  return new Set();
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 100_000) return `${Math.round(n / 1_000)}k`;
  return n.toLocaleString();
}

function formatClockOnly(date: Date): string {
  return date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function computeWuwaWaveplatesState(
  profile: WuwaProfile,
  nowMs = Date.now()
): { cur: number; max: number; recoverySec: number } {
  const max = profile.max_waveplates > 0 ? profile.max_waveplates : 240;
  if (profile.waveplates >= max) {
    return { cur: max, max, recoverySec: 0 };
  }
  const ts = profile.waveplates_recover_ts;
  let recoverySec = 0;
  if (ts > 1_000_000_000_000) {
    recoverySec = Math.max(0, Math.floor((ts - nowMs) / 1000));
  } else if (ts > 1_000_000_000) {
    recoverySec = Math.max(0, ts - Math.floor(nowMs / 1000));
  } else {
    const fetchedMs = Date.parse(profile.fetched_at);
    const elapsed = Number.isNaN(fetchedMs)
      ? 0
      : Math.max(0, Math.floor((nowMs - fetchedMs) / 1000));
    recoverySec =
      ts > 0
        ? Math.max(0, ts - elapsed)
        : Math.max(0, (max - profile.waveplates) * 360 - elapsed);
  }
  const cur =
    recoverySec <= 0
      ? max
      : Math.max(profile.waveplates, Math.min(max, max - Math.ceil(recoverySec / 360)));
  return { cur, max, recoverySec };
}

/* ===========================
   1. ACTION QUEUE WIDGET (action_queue)
=========================== */

export interface ActionQueueWidgetProps
  extends WidgetSizeProps,
    WidgetConfigProps {
  enabledGames: GameId[];
  hoyolabNotes?: HoyolabNotesResponse | null;
  hoyolabCheckin?: HoyolabCheckinStatus | null;
  claimingCheckinGame?: string | null;
  onClaimHoyolabCheckin?: (
    game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero"
  ) => Promise<void>;
  onClaimEndfieldAttendance?: () => Promise<void>;
  onClaimAllCheckins?: () => Promise<void>;
  endfieldNotes?: EndfieldNotesResponse | null;
  arknightsNotes?: ArknightsNotesResponse | null;
  morimensProfile?: MorimensNotesResponse | null;
  wuwaProfile?: WuwaProfile | null;
  fgoProfile?: FgoNotesResponse | null;
  endgameSummary?: EndgameSummaryResponse | null;
  history?: RunHistoryResponse | null;
  unredeemedCodesCount?: number;
  isRunning?: boolean;
  onSelectGame: (id: GameId) => void;
  onRunGame?: (id: GameId) => void;
  onViewRunLog?: (run: RunRecord) => void;
  onOpenRedeemCodes?: () => void;
}

interface ActionQueueItem {
  id: string;
  priority: number;
  tone: "error" | "warning" | "info" | "success";
  game?: GameId;
  accent: string;
  title: string;
  detail: string;
  onClick?: () => void;
  actionLabel?: string;
  actionDisabled?: boolean;
  onAction?: () => void;
}

export function ActionQueueWidget({
  cols = 3,
  rows = 1,
  config,
  enabledGames,
  hoyolabNotes,
  hoyolabCheckin,
  claimingCheckinGame,
  onClaimHoyolabCheckin,
  onClaimEndfieldAttendance,
  onClaimAllCheckins,
  endfieldNotes,
  arknightsNotes,
  morimensProfile,
  wuwaProfile,
  fgoProfile,
  endgameSummary,
  history,
  unredeemedCodesCount,
  isRunning,
  onSelectGame,
  onRunGame,
  onViewRunLog,
  onOpenRedeemCodes,
}: ActionQueueWidgetProps) {
  const [fetchedUnredeemedCount, setFetchedUnredeemedCount] = useState(0);

  const staminaThreshold =
    typeof config?.staminaThreshold === "number" &&
    config.staminaThreshold >= 50 &&
    config.staminaThreshold <= 100
      ? config.staminaThreshold
      : 85;

  // Compute unredeemed promo code count lazily if not passed from parent
  useEffect(() => {
    if (typeof unredeemedCodesCount === "number") return;
    if (!hoyolabNotes?.connected) {
      setFetchedUnredeemedCount(0);
      return;
    }
    let active = true;
    Promise.all([
      cachedFetch("active-redeem-codes", 5 * 60_000, fetchActiveRedeemCodes),
      cachedFetch("ui-state", 15_000, getUiState).catch(() => null),
    ])
      .then(([codes, uiState]) => {
        if (!active) return;
        const claimed = readRedeemedCodeSet();
        const remoteClaimed = Array.isArray(uiState?.redeemedCodes)
          ? (uiState.redeemedCodes as unknown[])
          : Array.isArray(uiState?.redeemed_codes)
          ? (uiState.redeemed_codes as unknown[])
          : [];
        for (const item of remoteClaimed) {
          if (typeof item === "string") claimed.add(item);
        }
        const claimedUpper = new Set(Array.from(claimed, (k) => k.toUpperCase()));
        const enabledSet = new Set(enabledGames);
        const unclaimed = codes.filter((c) => {
          const upper = c.code.toUpperCase();
          return (
            enabledSet.has(c.game) &&
            !claimed.has(`${c.game}:${upper}`) &&
            !claimed.has(`${c.game}:${c.code}`) &&
            !claimedUpper.has(`${c.game.toUpperCase()}:${upper}`) &&
            !claimedUpper.has(upper)
          );
        });
        setFetchedUnredeemedCount(unclaimed.length);
      })
      .catch(() => {
        if (active) setFetchedUnredeemedCount(0);
      });
    return () => {
      active = false;
    };
  }, [unredeemedCodesCount, hoyolabNotes?.connected, enabledGames]);

  const effectiveUnredeemed =
    typeof unredeemedCodesCount === "number"
      ? unredeemedCodesCount
      : fetchedUnredeemedCount;

  const { items, unclaimedCheckinCount } = useMemo(() => {
    const list: ActionQueueItem[] = [];
    const enabledSet = new Set(enabledGames);
    const nowSec = Math.floor(Date.now() / 1000);
    let pendingCheckins = 0;

    // 1. Recent failed runs (within last 24h)
    const latestRun = history?.latest ?? history?.runs?.[0] ?? null;
    if (latestRun) {
      const tsMs = latestRun.timestamp ? Date.parse(latestRun.timestamp) : NaN;
      const within24h =
        Number.isNaN(tsMs) || Date.now() - tsMs <= 24 * 3600 * 1000;
      if (within24h) {
        for (const res of latestRun.results) {
          const st = res.status.toLowerCase();
          const failed =
            st === "failed" ||
            st === "error" ||
            (res.exit_code != null && res.exit_code !== 0 && st !== "skipped");
          if (!failed) continue;
          const gid = res.game as GameId;
          const meta = gid in GAMES ? GAMES[gid] : null;
          list.push({
            id: `fail-${res.game}`,
            priority: 1,
            tone: "error",
            game: meta?.id,
            accent: "var(--tone-error)",
            title: `${meta?.shortName ?? res.display_name ?? res.game} run failed`,
            detail: latestRun.timestamp
              ? `Last run ${formatRelativeTimestamp(latestRun.timestamp)}`
              : "Check automation log for details",
            onClick: meta ? () => onSelectGame(meta.id) : undefined,
            actionLabel:
              onViewRunLog && latestRun.log_file
                ? "View log"
                : meta && onRunGame && !meta.launcherOnly
                ? "Retry"
                : undefined,
            actionDisabled:
              !(onViewRunLog && latestRun.log_file) && Boolean(isRunning),
            onAction:
              onViewRunLog && latestRun.log_file
                ? () => onViewRunLog(latestRun)
                : meta && onRunGame && !meta.launcherOnly
                ? () => onRunGame(meta.id)
                : undefined,
          });
        }
      }
    }

    // 2. Arknights Top / Senior Op tags & finished recruits
    if (
      enabledSet.has("Arknights") &&
      arknightsNotes?.connected &&
      arknightsNotes.note
    ) {
      const ak = arknightsNotes.note;
      if (ak.recruit_has_top_op || ak.recruit_has_senior_op) {
        const isTop = Boolean(ak.recruit_has_top_op);
        list.push({
          id: "ak-rare-tag",
          priority: 2,
          tone: "warning",
          game: "Arknights",
          accent: isTop ? "var(--ak-6star)" : "var(--ak-5star)",
          title: isTop
            ? "Top Operator recruitment tag"
            : "Senior Operator recruitment tag",
          detail: "Lock tags in Arknights before refreshing",
          onClick: () => onSelectGame("Arknights"),
        });
      }
      if (ak.recruit_finished > 0) {
        list.push({
          id: "ak-recruit-ready",
          priority: 4,
          tone: "info",
          game: "Arknights",
          accent: GAMES.Arknights.accent,
          title: `${ak.recruit_finished} Arknights recruit${ak.recruit_finished === 1 ? "" : "s"} finished`,
          detail: `${ak.recruit_active} still in progress`,
          onClick: () => onSelectGame("Arknights"),
          actionLabel: onRunGame ? "Run MAA" : undefined,
          actionDisabled: Boolean(isRunning),
          onAction: onRunGame ? () => onRunGame("Arknights") : undefined,
        });
      }
    }

    // 3. Unclaimed web check-ins (1-click Claim)
    const checkinDefs: Array<{
      id: "GenshinImpact" | "StarRail" | "ZenlessZoneZero" | "Endfield";
      connected: boolean;
      signed: boolean;
      source: string;
      onClaim?: () => Promise<void>;
    }> = [
      {
        id: "GenshinImpact",
        connected: Boolean(hoyolabCheckin?.connected && hoyolabCheckin.genshin),
        signed: Boolean(hoyolabCheckin?.genshin?.signed),
        source: "HoYoLAB",
        onClaim: onClaimHoyolabCheckin
          ? () => onClaimHoyolabCheckin("GenshinImpact")
          : undefined,
      },
      {
        id: "StarRail",
        connected: Boolean(
          hoyolabCheckin?.connected && hoyolabCheckin.star_rail
        ),
        signed: Boolean(hoyolabCheckin?.star_rail?.signed),
        source: "HoYoLAB",
        onClaim: onClaimHoyolabCheckin
          ? () => onClaimHoyolabCheckin("StarRail")
          : undefined,
      },
      {
        id: "ZenlessZoneZero",
        connected: Boolean(hoyolabCheckin?.connected && hoyolabCheckin.zzz),
        signed: Boolean(hoyolabCheckin?.zzz?.signed),
        source: "HoYoLAB",
        onClaim: onClaimHoyolabCheckin
          ? () => onClaimHoyolabCheckin("ZenlessZoneZero")
          : undefined,
      },
      {
        id: "Endfield",
        connected: Boolean(endfieldNotes?.connected && endfieldNotes.note),
        signed: Boolean(endfieldNotes?.note?.attendance_done),
        source: "SKPort",
        onClaim: onClaimEndfieldAttendance,
      },
    ];

    for (const ci of checkinDefs) {
      if (!enabledSet.has(ci.id) || !ci.connected || ci.signed) continue;
      pendingCheckins += 1;
      const meta = GAMES[ci.id];
      const busy =
        claimingCheckinGame === ci.id || claimingCheckinGame === "All";
      list.push({
        id: `checkin-${ci.id}`,
        priority: 3,
        tone: "success",
        game: ci.id,
        accent: meta.accent,
        title: `${meta.shortName} daily check-in`,
        detail: `${ci.source} attendance unclaimed today`,
        onClick: () => onSelectGame(ci.id),
        actionLabel: busy ? "Claiming..." : "Claim",
        actionDisabled: Boolean(claimingCheckinGame) || !ci.onClaim,
        onAction: ci.onClaim ? () => void ci.onClaim!() : undefined,
      });
    }

    // 4. Stamina >= threshold% or full
    const staminaRows: Array<{
      id: GameId;
      resource: string;
      cur: number;
      max: number;
      recoverySec: number;
    }> = [];

    if (enabledSet.has("GenshinImpact") && hoyolabNotes?.genshin) {
      staminaRows.push({
        id: "GenshinImpact",
        resource: "Resin",
        cur: hoyolabNotes.genshin.current_resin,
        max: hoyolabNotes.genshin.max_resin,
        recoverySec: hoyolabNotes.genshin.resin_recovery_time,
      });
    }
    if (enabledSet.has("StarRail") && hoyolabNotes?.star_rail) {
      staminaRows.push({
        id: "StarRail",
        resource: "Trailblaze Power",
        cur: hoyolabNotes.star_rail.current_stamina,
        max: hoyolabNotes.star_rail.max_stamina,
        recoverySec: hoyolabNotes.star_rail.stamina_recover_time,
      });
    }
    if (enabledSet.has("ZenlessZoneZero") && hoyolabNotes?.zzz) {
      staminaRows.push({
        id: "ZenlessZoneZero",
        resource: "Battery Charge",
        cur: hoyolabNotes.zzz.energy_current,
        max: hoyolabNotes.zzz.energy_max,
        recoverySec: hoyolabNotes.zzz.energy_restore_sec,
      });
    }
    if (enabledSet.has("Endfield") && endfieldNotes?.note) {
      staminaRows.push({
        id: "Endfield",
        resource: "Sanity",
        cur: endfieldNotes.note.current_sanity,
        max: endfieldNotes.note.max_sanity,
        recoverySec: endfieldNotes.note.sanity_recovery_sec,
      });
    }
    if (enabledSet.has("Arknights") && arknightsNotes?.note) {
      staminaRows.push({
        id: "Arknights",
        resource: "Sanity",
        cur: arknightsNotes.note.current_ap,
        max: arknightsNotes.note.max_ap,
        recoverySec: arknightsNotes.note.ap_recovery_sec,
      });
    }
    if (enabledSet.has("WutheringWaves") && wuwaProfile?.connected) {
      const wuwaLive = computeWuwaWaveplatesState(wuwaProfile);
      staminaRows.push({
        id: "WutheringWaves",
        resource: "Waveplates",
        cur: wuwaLive.cur,
        max: wuwaLive.max,
        recoverySec: wuwaLive.recoverySec,
      });
    }
    for (const s of staminaRows) {
      if (s.max <= 0) continue;
      const pct = (s.cur / s.max) * 100;
      const isWuwaNearCap = s.id === "WutheringWaves" && s.cur >= 200;
      if (pct < staminaThreshold && !isWuwaNearCap) continue;
      const isFull = s.cur >= s.max || s.recoverySec <= 0;
      const meta = GAMES[s.id];
      list.push({
        id: `stamina-${s.id}`,
        priority: isFull ? 2 : 5,
        tone: isFull ? "warning" : "info",
        game: s.id,
        accent: meta.accent,
        title: `${meta.shortName} ${s.resource} ${isFull ? "capped" : `${Math.round(pct)}%`}`,
        detail: isFull
          ? `${s.cur}/${s.max} — full now`
          : `${s.cur}/${s.max} — full in ${formatEtaShort(s.recoverySec)}`,
        onClick: () => onSelectGame(s.id),
        actionLabel: onRunGame && !meta.launcherOnly ? "Run" : undefined,
        actionDisabled: Boolean(isRunning),
        onAction:
          onRunGame && !meta.launcherOnly ? () => onRunGame(s.id) : undefined,
      });
    }

    // 4b. Wuthering Waves unfinished Daily Activity
    if (
      enabledSet.has("WutheringWaves") &&
      wuwaProfile?.connected &&
      wuwaProfile.max_activity_points > 0 &&
      wuwaProfile.activity_points < wuwaProfile.max_activity_points
    ) {
      list.push({
        id: "wuwa-daily-activity",
        priority: 5,
        tone: "info",
        game: "WutheringWaves",
        accent: GAMES.WutheringWaves.accent,
        title: "WuWa Daily Activity unfinished",
        detail: `${wuwaProfile.activity_points}/${wuwaProfile.max_activity_points} activity points`,
        onClick: () => onSelectGame("WutheringWaves"),
      });
    }

    // 5. Endgame < 48h & uncleared
    for (const mode of endgameSummary?.modes ?? []) {
      if (mode.cleared || !enabledSet.has(mode.game) || !mode.end_time) continue;
      const remaining = mode.end_time - nowSec;
      if (remaining <= 0 || remaining > 48 * 3600) continue;
      const meta = GAMES[mode.game];
      list.push({
        id: `endgame-${mode.id}`,
        priority: remaining < 12 * 3600 ? 2 : 4,
        tone: "warning",
        game: mode.game,
        accent: meta.accent,
        title: `${mode.name} resets soon`,
        detail: `${mode.progress_label} · ${formatEtaShort(remaining)} left`,
        onClick: () => onSelectGame(mode.game),
      });
    }

    // 5b. Morimens challenges < 48h & uncleared
    if (
      enabledSet.has("Morimens") &&
      morimensProfile?.connected &&
      morimensProfile.profile?.challenges
    ) {
      for (const ch of morimensProfile.profile.challenges) {
        const cleared = ch.latest_score != null && ch.latest_score > 0;
        if (cleared) continue;
        const remaining =
          ch.end_time > 0 ? ch.end_time - nowSec : ch.ends_in;
        if (remaining <= 0 || remaining > 48 * 3600) continue;
        list.push({
          id: `morimens-challenge-${ch.id}`,
          priority: remaining < 12 * 3600 ? 2 : 4,
          tone: "warning",
          game: "Morimens",
          accent: GAMES.Morimens.accent,
          title: `${ch.name} resets soon`,
          detail: `${ch.latest_label || ch.subtitle || "Morimens"} · ${formatEtaShort(remaining)} left`,
          onClick: () => onSelectGame("Morimens"),
        });
      }
    }

    // 5c. FGO active events ending within 48h
    if (
      enabledSet.has("FateGrandOrder") &&
      fgoProfile?.connected &&
      fgoProfile.profile?.active_events
    ) {
      for (const ev of fgoProfile.profile.active_events) {
        const remaining =
          ev.ended_at > 0 ? ev.ended_at - nowSec : ev.ends_in_secs;
        if (remaining <= 0 || remaining > 48 * 3600) continue;
        list.push({
          id: `fgo-event-${ev.id}`,
          priority: remaining < 12 * 3600 ? 2 : 4,
          tone: "warning",
          game: "FateGrandOrder",
          accent: GAMES.FateGrandOrder.accent,
          title: `${ev.name} ends soon`,
          detail: `FGO ${fgoProfile.profile.account.region} · ${formatEtaShort(remaining)} left`,
          onClick: () => onSelectGame("FateGrandOrder"),
        });
      }
    }

    // 6. Unredeemed promo codes count
    if (effectiveUnredeemed > 0) {
      list.push({
        id: "redeem-codes",
        priority: 6,
        tone: "info",
        accent: "var(--tone-warning)",
        title: `${effectiveUnredeemed} promo code${effectiveUnredeemed === 1 ? "" : "s"} unclaimed`,
        detail: "Active livestream & HoYoLAB gift codes",
        onClick: onOpenRedeemCodes ?? (() => onSelectGame("GenshinImpact")),
        actionLabel: onOpenRedeemCodes ? "Open" : undefined,
        onAction: onOpenRedeemCodes,
      });
    }

    list.sort((a, b) => a.priority - b.priority);
    return { items: list, unclaimedCheckinCount: pendingCheckins };
  }, [
    enabledGames,
    history,
    arknightsNotes,
    hoyolabCheckin,
    claimingCheckinGame,
    onClaimHoyolabCheckin,
    onClaimEndfieldAttendance,
    endfieldNotes,
    hoyolabNotes,
    staminaThreshold,
    endgameSummary,
    morimensProfile,
    wuwaProfile,
    fgoProfile,
    effectiveUnredeemed,
    isRunning,
    onSelectGame,
    onRunGame,
    onViewRunLog,
    onOpenRedeemCodes,
  ]);

  const compactRow = rows === 1;
  const gridCols =
    cols >= 6 && items.length >= 3 && compactRow
      ? 3
      : cols >= 4 && items.length > 1
      ? 2
      : 1;
  const multiCol = gridCols > 1;

  return (
    <WidgetFrame
      title="Action queue"
      icon={<Inbox />}
      ditherCorner={items.length > 0 && items.length <= 2 ? "br" : "none"}
      ditherOffset="36px 92px"
      ditherClassName="opacity-[0.22]"
      badge={
        items.length > 0 ? (
          <span className="tabular-nums-ui inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--tone-warning)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-warning)]" />
            <RollingValue value={items.length} />
          </span>
        ) : null
      }
      actions={
        unclaimedCheckinCount >= 2 && onClaimAllCheckins ? (
          <motion.button
            type="button"
            disabled={Boolean(claimingCheckinGame)}
            whileTap={!claimingCheckinGame ? { scale: 0.97 } : undefined}
            onClick={() => void onClaimAllCheckins()}
            className="btn-tactile inline-flex h-6 items-center gap-1.5 rounded-md bg-[var(--btn-primary-bg)] px-2.5 text-[11px] font-medium text-[var(--btn-primary-text)] transition-colors duration-150 hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
          >
            {claimingCheckinGame === "All" && (
              <PixelLoader variant="configuring" size={11} />
            )}
            <span className="tabular-nums-ui">
              {claimingCheckinGame === "All" ? (
                "Claiming..."
              ) : (
                <>
                  Claim all (
                  <RollingValue value={unclaimedCheckinCount} />
                  )
                </>
              )}
            </span>
          </motion.button>
        ) : null
      }
    >
      {items.length === 0 ? (
        <WidgetCalmState
          title="All clear"
          subtitle="Nothing urgent until next reset"
          ditherOffset="36px 92px"
          ditherClassName="opacity-[0.36]"
        />
      ) : (
        <div
          className={cn(
            "flex-1 min-h-0 overflow-y-auto pb-0.5 pr-0.5",
            gridCols === 3
              ? "grid grid-cols-3 content-start gap-x-3"
              : gridCols === 2
              ? "grid grid-cols-2 content-start gap-x-4"
              : "divide-y divide-[var(--border-subtle)]"
          )}
        >
          {items.map((item) => (
            <div
              key={item.id}
              className={cn(
                "row-interactive group flex items-center justify-between gap-2 rounded-md px-1.5",
                compactRow ? "py-1.5" : "py-2",
                multiCol ? "border-b border-[var(--border-subtle)]" : ""
              )}
            >
              <button
                type="button"
                onClick={item.onClick}
                disabled={!item.onClick}
                className="flex min-w-0 flex-1 items-start gap-2 text-left disabled:cursor-default"
              >
                <span
                  className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: item.accent }}
                />
                <div className="min-w-0 flex-1">
                  <div
                    className={cn(
                      "truncate text-[12px] font-medium",
                      item.tone === "error"
                        ? "text-[var(--tone-error)]"
                        : "text-[var(--text-primary)]"
                    )}
                  >
                    {item.title}
                  </div>
                  <div className="tabular-nums-ui truncate text-[11px] text-[var(--text-muted)]">
                    {item.detail}
                  </div>
                </div>
              </button>

              {item.actionLabel && item.onAction && (
                <button
                  type="button"
                  disabled={item.actionDisabled}
                  onClick={(e) => {
                    e.stopPropagation();
                    item.onAction?.();
                  }}
                  className="btn-press inline-flex h-6 shrink-0 items-center rounded-md bg-[var(--bg-elevated)] px-2 text-[11px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                >
                  {item.actionLabel}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </WidgetFrame>
  );
}

/* ===========================
   2. LAUNCH DOCK WIDGET (launch_dock)
=========================== */

export interface LaunchDockWidgetProps
  extends WidgetSizeProps,
    WidgetConfigProps {
  enabledGames: GameId[];
  hoyolabNotes?: HoyolabNotesResponse | null;
  endfieldNotes?: EndfieldNotesResponse | null;
  arknightsNotes?: ArknightsNotesResponse | null;
  nikkeNotes?: NikkeNotesResponse | null;
  morimensProfile?: MorimensNotesResponse | null;
  wuwaProfile?: WuwaProfile | null;
  fgoProfile?: FgoNotesResponse | null;
  gameRuntime?: Record<string, GameRuntimeEntry>;
  runtimeSyncedAtMs?: number;
  activeRunGame?: string | null;
  launchingGame?: GameId | null;
  stoppingGame?: GameId | null;
  onSelectGame: (id: GameId) => void;
  onRunGame: (id: GameId) => void;
  onLaunchGame: (id: GameId) => void;
  onStopGame?: (id: GameId) => void;
}

interface LaunchDockReadout {
  text: string;
  compactText?: string;
  tone: "live" | "bot" | "warn" | "muted";
  runningEntry?: GameRuntimeEntry;
  progressPct?: number;
  capped?: boolean;
}

export function LaunchDockWidget({
  cols = 6,
  rows = 1,
  enabledGames,
  hoyolabNotes,
  endfieldNotes,
  arknightsNotes,
  nikkeNotes,
  morimensProfile,
  wuwaProfile,
  fgoProfile,
  gameRuntime,
  runtimeSyncedAtMs,
  activeRunGame,
  launchingGame,
  stoppingGame,
  onSelectGame,
  onRunGame,
  onLaunchGame,
  onStopGame,
}: LaunchDockWidgetProps) {
  const games = useMemo(
    () => GAME_LIST.filter((g) => enabledGames.includes(g.id)),
    [enabledGames]
  );

  const { ref: gridRef, width: gridW, height: gridH } =
    useContainerSize<HTMLDivElement>();

  const fallbackSyncRef = useRef<number>(Date.now());
  useEffect(() => {
    fallbackSyncRef.current = Date.now();
  }, [gameRuntime]);
  const effectiveSyncedAtMs = runtimeSyncedAtMs ?? fallbackSyncRef.current;

  const getReadout = (id: GameId): LaunchDockReadout => {
    const rt = gameRuntime?.[id];
    if (rt?.running) {
      return { text: "", tone: "live", runningEntry: rt };
    }
    if (activeRunGame === id || activeRunGame === "All") {
      return { text: "Automating...", tone: "bot" };
    }
    if (id === "GenshinImpact" && hoyolabNotes?.genshin) {
      const g = hoyolabNotes.genshin;
      const pct = g.max_resin > 0 ? Math.min(100, Math.round((g.current_resin / g.max_resin) * 100)) : 0;
      const capped = g.max_resin > 0 && (g.current_resin >= g.max_resin || pct >= 95);
      return {
        text: `${g.current_resin}/${g.max_resin} Original Resin`,
        compactText: `${g.current_resin}/${g.max_resin} Resin`,
        tone: pct >= 85 ? "warn" : "muted",
        progressPct: pct,
        capped,
      };
    }
    if (id === "StarRail" && hoyolabNotes?.star_rail) {
      const h = hoyolabNotes.star_rail;
      const pct = h.max_stamina > 0 ? Math.min(100, Math.round((h.current_stamina / h.max_stamina) * 100)) : 0;
      const capped = h.max_stamina > 0 && (h.current_stamina >= h.max_stamina || pct >= 95);
      return {
        text: `${h.current_stamina}/${h.max_stamina} Trailblaze Power`,
        compactText: `${h.current_stamina}/${h.max_stamina} TP`,
        tone: pct >= 85 ? "warn" : "muted",
        progressPct: pct,
        capped,
      };
    }
    if (id === "ZenlessZoneZero" && hoyolabNotes?.zzz) {
      const z = hoyolabNotes.zzz;
      const pct = z.energy_max > 0 ? Math.min(100, Math.round((z.energy_current / z.energy_max) * 100)) : 0;
      const capped = z.energy_max > 0 && (z.energy_current >= z.energy_max || pct >= 95);
      return {
        text: `${z.energy_current}/${z.energy_max} Battery Charge`,
        compactText: `${z.energy_current}/${z.energy_max} Battery`,
        tone: pct >= 85 ? "warn" : "muted",
        progressPct: pct,
        capped,
      };
    }
    if (id === "Endfield" && endfieldNotes?.note) {
      const e = endfieldNotes.note;
      const pct = e.max_sanity > 0 ? Math.min(100, Math.round((e.current_sanity / e.max_sanity) * 100)) : 0;
      const capped = e.max_sanity > 0 && (e.current_sanity >= e.max_sanity || pct >= 95);
      return {
        text: `${e.current_sanity}/${e.max_sanity} Sanity`,
        tone: pct >= 85 ? "warn" : "muted",
        progressPct: pct,
        capped,
      };
    }
    if (id === "Arknights" && arknightsNotes?.note) {
      const a = arknightsNotes.note;
      const pct = a.max_ap > 0 ? Math.min(100, Math.round((a.current_ap / a.max_ap) * 100)) : 0;
      const capped = a.max_ap > 0 && (a.current_ap >= a.max_ap || pct >= 95);
      return {
        text: `${a.current_ap}/${a.max_ap} Sanity`,
        tone: pct >= 85 ? "warn" : "muted",
        progressPct: pct,
        capped,
      };
    }
    if (id === "Nikke" && nikkeNotes?.note) {
      return { text: `Outpost Lv.${nikkeNotes.note.outpost_level}`, tone: "muted" };
    }
    if (id === "Morimens" && morimensProfile?.profile) {
      return { text: `Keeper Lv.${morimensProfile.profile.level}`, tone: "muted" };
    }
    if (id === "WutheringWaves" && wuwaProfile?.connected) {
      const live = computeWuwaWaveplatesState(wuwaProfile);
      const pct = live.max > 0 ? Math.min(100, Math.round((live.cur / live.max) * 100)) : 0;
      const capped = live.max > 0 && (live.cur >= live.max || pct >= 95);
      return {
        text: `${live.cur}/${live.max} Waveplates`,
        compactText: `${live.cur}/${live.max} WP`,
        tone: live.cur >= 200 || pct >= 85 ? "warn" : "muted",
        progressPct: pct,
        capped,
      };
    }
    if (id === "FateGrandOrder" && fgoProfile?.connected && fgoProfile.profile) {
      const acc = fgoProfile.profile.account;
      return {
        text: `Master Lv.${acc.master_level} · ${acc.region}`,
        compactText: `Lv.${acc.master_level} · ${acc.region}`,
        tone: "muted",
      };
    }
    return { text: GAMES[id].botName, tone: "muted" };
  };

  // Container-aware responsive grid geometry:
  // - Never slices the 2nd row in half at rows === 1 (~120px body)
  // - Fills tall containers cleanly without leaving dead black voids
  const layout = useMemo(() => {
    const count = Math.max(1, games.length);
    const effW = gridW > 0 ? gridW : Math.max(280, cols * 168);
    const effH = gridH > 0 ? gridH : Math.max(114, rows * 188 + (rows - 1) * 14 - 68);
    const isShort = effH <= 148;

    if (isShort) {
      const gap = 6;
      const singleTileW = (effW - (count - 1) * gap) / count;
      if (singleTileW >= 126) {
        return {
          colCount: count,
          gap,
          density: "standard" as const,
          tileWidth: singleTileW,
          gridTemplateRows: "minmax(0, 1fr)",
          gridAutoRows: undefined as string | undefined,
          scrollable: false,
        };
      }
      const twoRowCols = Math.ceil(count / 2);
      const twoRowTileW = (effW - (twoRowCols - 1) * gap) / twoRowCols;
      if (twoRowTileW >= 112) {
        return {
          colCount: twoRowCols,
          gap,
          density: "compact" as const,
          tileWidth: twoRowTileW,
          gridTemplateRows: "repeat(2, minmax(0, 1fr))",
          gridAutoRows: undefined as string | undefined,
          scrollable: false,
        };
      }
      // Narrow 1-row dock with many games: exact 55px tile height so 2 full rows (116px)
      // display completely uncut inside 120px and remaining rows scroll cleanly below.
      const scrollCols = Math.max(2, Math.floor((effW + gap) / 132));
      const tileW = (effW - (scrollCols - 1) * gap) / scrollCols;
      return {
        colCount: scrollCols,
        gap,
        density: "compact" as const,
        tileWidth: tileW,
        gridTemplateRows: undefined as string | undefined,
        gridAutoRows: "55px",
        scrollable: true,
      };
    }

    // Taller dock (rows >= 2, ~322px body): pick a balanced column count that fills the space cleanly
    const gap = 8;
    const minTileW = 148;
    const maxCols = Math.max(2, Math.min(count, Math.floor((effW + gap) / minTileW)));
    let bestCols = maxCols;
    let bestScore = Number.POSITIVE_INFINITY;

    for (let c = 2; c <= maxCols; c++) {
      const r = Math.ceil(count / c);
      const rowH = (effH - (r - 1) * gap) / r;
      if (rowH < 66) continue;
      const trailingEmpty = r * c - count;
      const heightPenalty = Math.abs(rowH - 94) / 30;
      const score = trailingEmpty * 1.4 + heightPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestCols = c;
      }
    }

    const rowCount = Math.ceil(count / bestCols);
    const tileWidth = (effW - (bestCols - 1) * gap) / bestCols;
    const fitsWithoutScroll = rowCount * 66 + (rowCount - 1) * gap <= effH;

    return {
      colCount: bestCols,
      gap,
      density: "standard" as const,
      tileWidth,
      gridTemplateRows: fitsWithoutScroll
        ? `repeat(${rowCount}, minmax(68px, 120px))`
        : undefined,
      gridAutoRows: fitsWithoutScroll ? undefined : "72px",
      scrollable: !fitsWithoutScroll,
    };
  }, [games.length, gridW, gridH, cols, rows]);

  const isCompact = layout.density === "compact";
  const showFullLabel = !isCompact && layout.tileWidth >= 190;
  const inlineRightActions = layout.tileWidth >= 176;

  return (
    <WidgetFrame
      title="Quick launch"
      icon={<Rocket />}
      badge={
        <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
          <RollingValue value={games.length} />
        </span>
      }
    >
      {games.length === 0 ? (
        <WidgetCalmState
          title="No games enabled"
          subtitle="Turn on games in Settings to pin them to the launch dock"
        />
      ) : (
        <div
          ref={gridRef}
          style={{
            gridTemplateColumns: `repeat(${layout.colCount}, minmax(0, 1fr))`,
            gridTemplateRows: layout.gridTemplateRows,
            gridAutoRows: layout.gridAutoRows,
            gap: `${layout.gap}px`,
          }}
          className={cn(
            "grid flex-1 min-h-0",
            layout.scrollable ? "overflow-y-auto content-start pr-0.5 pb-0.5" : "overflow-hidden"
          )}
        >
          {games.map((g) => {
            const rt = gameRuntime?.[g.id];
            const isPlaying = Boolean(rt?.running);
            const isLaunching = launchingGame === g.id;
            const isStopping = stoppingGame === g.id;
            const readout = getReadout(g.id);
            const displayReadout =
              showFullLabel || !readout.compactText
                ? readout.text
                : readout.compactText;

            return (
              <div
                key={g.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectGame(g.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectGame(g.id);
                  }
                }}
                className={cn(
                  "surface-strip group relative flex min-w-0 cursor-pointer flex-col justify-between overflow-hidden rounded-lg text-left transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]",
                  isCompact ? "px-2.5 py-1.5" : "px-3 py-2.5"
                )}
              >
                {/* Top row: real GameEnergyIcon + crisp game title + subtle right-edge Play/actions */}
                <div className="relative z-10 flex min-w-0 items-center justify-between gap-1.5">
                  <span className="flex min-w-0 items-center gap-1.5">
                    {isCompact ? (
                      <GameEnergyIcon
                        gameId={g.id}
                        className="h-3.5 w-3.5 shrink-0 transition-transform duration-150 group-hover:scale-105"
                        style={{
                          color: isPlaying ? "var(--tone-success)" : g.accent,
                        }}
                      />
                    ) : (
                      <span
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--bg-glyph-well)] transition-colors duration-150 group-hover:bg-[var(--bg-icon-well)]"
                        style={{
                          color: isPlaying ? "var(--tone-success)" : g.accent,
                        }}
                      >
                        <GameEnergyIcon gameId={g.id} className="h-3.5 w-3.5" />
                      </span>
                    )}
                    <span className="truncate text-[12px] font-medium tracking-[-0.01em] text-[var(--text-primary)]">
                      {g.shortName}
                    </span>
                    {isPlaying && (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--tone-success)]"
                        title="Currently running"
                      />
                    )}
                  </span>

                  {/* Subtle right-edge Play / Stop / Run controls on hover (never collides with readout when wide) */}
                  {inlineRightActions ? (
                    <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
                      {!g.launcherOnly && (
                        <button
                          type="button"
                          disabled={Boolean(activeRunGame)}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRunGame(g.id);
                          }}
                          title={`Run ${g.botName}`}
                          className="btn-press inline-flex h-[22px] items-center gap-1 rounded bg-[var(--bg-surface)] px-1.5 text-[10.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
                        >
                          <span>Run</span>
                        </button>
                      )}
                      {isPlaying && onStopGame ? (
                        <button
                          type="button"
                          disabled={isStopping}
                          onClick={(e) => {
                            e.stopPropagation();
                            onStopGame(g.id);
                          }}
                          title={`Stop ${g.shortName}`}
                          aria-label={`Stop ${g.shortName}`}
                          className="btn-press inline-flex h-[22px] w-[22px] items-center justify-center rounded border border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)] hover:bg-[var(--danger-hover)] disabled:opacity-40"
                        >
                          <Square className="h-2.5 w-2.5 fill-current" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isLaunching}
                          onClick={(e) => {
                            e.stopPropagation();
                            onLaunchGame(g.id);
                          }}
                          title={`Launch ${g.shortName}`}
                          aria-label={`Launch ${g.shortName}`}
                          className="btn-press inline-flex h-[22px] w-[22px] items-center justify-center rounded bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                        >
                          <Play className="h-2.5 w-2.5 translate-x-[0.5px] fill-current" />
                        </button>
                      )}
                    </div>
                  ) : (
                    <span
                      aria-hidden="true"
                      className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-[var(--text-muted)] opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                    >
                      <Play className="h-2.5 w-2.5 fill-current" />
                    </span>
                  )}
                </div>

                {/* Bottom row: live stamina / session readout (+ hover action bar on narrow tiles) */}
                <div
                  className={cn(
                    "relative z-10 flex min-w-0 items-center justify-between gap-1",
                    isCompact ? "mt-0.5" : "mt-1.5"
                  )}
                >
                  <span
                    className={cn(
                      "tabular-nums-ui truncate text-[10.5px] transition-opacity duration-150",
                      !inlineRightActions &&
                        "group-hover:opacity-0 group-focus-within:opacity-0",
                      readout.tone === "live"
                        ? "font-medium text-[var(--tone-success)]"
                        : readout.tone === "bot"
                        ? "text-[var(--tone-info)]"
                        : readout.tone === "warn"
                        ? "font-medium text-[var(--tone-warning)]"
                        : "text-[var(--text-muted)]"
                    )}
                  >
                    {readout.runningEntry ? (
                      <LiveSessionClock
                        entry={readout.runningEntry}
                        runtimeSyncedAtMs={effectiveSyncedAtMs}
                        prefix="Playing · "
                      />
                    ) : (
                      displayReadout
                    )}
                  </span>

                  {/* Narrow-tile hover action bar */}
                  {!inlineRightActions && (
                    <div className="pointer-events-none absolute inset-x-0 -bottom-0.5 flex items-center gap-1 opacity-0 transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100">
                      {!g.launcherOnly && (
                        <button
                          type="button"
                          disabled={Boolean(activeRunGame)}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRunGame(g.id);
                          }}
                          title={`Run ${g.botName}`}
                          className="btn-press inline-flex h-[20px] flex-1 items-center justify-center gap-1 rounded bg-[var(--bg-surface)] px-1.5 text-[10px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
                        >
                          <Play className="h-2 w-2 fill-current" />
                          <span>Run</span>
                        </button>
                      )}

                      {isPlaying && onStopGame ? (
                        <button
                          type="button"
                          disabled={isStopping}
                          onClick={(e) => {
                            e.stopPropagation();
                            onStopGame(g.id);
                          }}
                          title={`Stop ${g.shortName}`}
                          className="btn-press inline-flex h-[20px] flex-1 items-center justify-center gap-1 rounded border border-[var(--danger-border)] bg-[var(--danger-bg)] px-1.5 text-[10px] font-medium text-[var(--danger-text)] hover:bg-[var(--danger-hover)] disabled:opacity-40"
                        >
                          <Square className="h-2 w-2 fill-current" />
                          <span>{isStopping ? "..." : "Stop"}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isLaunching}
                          onClick={(e) => {
                            e.stopPropagation();
                            onLaunchGame(g.id);
                          }}
                          title={`Launch ${g.shortName}`}
                          className="btn-press inline-flex h-[20px] flex-1 items-center justify-center gap-1 rounded bg-[var(--btn-primary-bg)] px-1.5 text-[10px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                        >
                          <Play className="h-2 w-2 fill-current" />
                          <span>{isLaunching ? "..." : "Play"}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Razor-thin 2px bottom stamina fill progress hairline (amber when capped) */}
                {readout.progressPct !== undefined && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-white/[0.045]"
                  >
                    <div
                      className="h-full transition-[width] duration-300 ease-out"
                      style={{
                        width: `${readout.progressPct}%`,
                        backgroundColor: readout.capped
                          ? "var(--tone-warning)"
                          : g.accent,
                        opacity: readout.capped ? 0.92 : 0.72,
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </WidgetFrame>
  );
}

/* ===========================
   3. PLAYTIME PULSE WIDGET (playtime_pulse)
=========================== */

export interface PlaytimePulseWidgetProps
  extends WidgetSizeProps,
    WidgetConfigProps {
  gameRuntime?: Record<string, GameRuntimeEntry>;
  runtimeSyncedAtMs?: number;
  enabledGames: GameId[];
  launchingGame?: GameId | null;
  stoppingGame?: GameId | null;
  onLaunchGame: (id: GameId) => void;
  onStopGame?: (id: GameId) => void;
  onSelectGame: (id: GameId) => void;
}

type PlaytimeRange = "today" | "7d" | "all";

function parseInitialRange(config?: Record<string, unknown>): PlaytimeRange {
  const raw = config?.range ?? config?.defaultRange;
  if (raw === "today") return "today";
  if (raw === "total" || raw === "all") return "all";
  if (raw === "week" || raw === "7d") return "7d";
  return "7d";
}

function extractRecentDays(entry: GameRuntimeEntry | undefined): number[] | null {
  if (!entry) return null;
  const raw = (entry as unknown as Record<string, unknown>).recent_days;
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const values: number[] = [];
  for (const item of raw) {
    if (typeof item === "number" && Number.isFinite(item)) {
      values.push(Math.max(0, item));
    } else if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      const sec =
        typeof rec.seconds === "number"
          ? rec.seconds
          : typeof rec.duration_sec === "number"
          ? rec.duration_sec
          : 0;
      values.push(Math.max(0, sec));
    }
  }
  return values.length > 0 ? values.slice(-7) : null;
}

export function PlaytimePulseWidget({
  cols = 3,
  rows: gridRows = 2,
  config,
  gameRuntime,
  runtimeSyncedAtMs,
  enabledGames,
  launchingGame,
  stoppingGame,
  onLaunchGame,
  onStopGame,
  onSelectGame,
}: PlaytimePulseWidgetProps) {
  const [range, setRange] = useState<PlaytimeRange>(() =>
    parseInitialRange(config)
  );
  const [summaryNowMs, setSummaryNowMs] = useState(() => Date.now());
  const fallbackSyncRef = useRef<number>(Date.now());

  useEffect(() => {
    const now = Date.now();
    fallbackSyncRef.current = now;
    setSummaryNowMs(now);
  }, [gameRuntime]);

  const effectiveSyncedAtMs = runtimeSyncedAtMs ?? fallbackSyncRef.current;

  const cfgRange = config?.range ?? config?.defaultRange;
  useEffect(() => {
    if (cfgRange !== undefined) {
      setRange(parseInitialRange(config));
    }
  }, [cfgRange]);

  const activeRunning = useMemo(
    () =>
      GAME_LIST.filter((g) => Boolean(gameRuntime?.[g.id]?.running)).map(
        (g) => ({
          meta: g,
          entry: gameRuntime![g.id]!,
        })
      ),
    [gameRuntime]
  );

  // Playtime totals/bars display minute-level values; update every 30s only while visible & running.
  useVisibleInterval(
    () => setSummaryNowMs(Date.now()),
    activeRunning.length > 0 ? 30_000 : null,
    true
  );

  const { rows, totalSec, maxSec, allTimeTotal } = useMemo(() => {
    const enabledSet = new Set(enabledGames);
    const list = GAME_LIST.filter(
      (g) =>
        enabledSet.has(g.id) ||
        Boolean(gameRuntime?.[g.id]?.running) ||
        (gameRuntime?.[g.id]?.total_seconds ?? 0) > 0
    ).map((meta) => {
      const rawEntry = gameRuntime?.[meta.id];
      const entry = computeLiveRuntimeEntry(
        rawEntry,
        effectiveSyncedAtMs,
        summaryNowMs
      );
      const sec =
        range === "today"
          ? entry?.today_seconds ?? 0
          : range === "7d"
          ? entry?.week_seconds ?? 0
          : entry?.total_seconds ?? 0;
      const recentDays = extractRecentDays(entry);
      return {
        meta,
        entry,
        sec,
        allSec: entry?.total_seconds ?? 0,
        recentDays,
      };
    });

    list.sort((a, b) => {
      if (Boolean(a.entry?.running) !== Boolean(b.entry?.running)) {
        return a.entry?.running ? -1 : 1;
      }
      return b.sec - a.sec;
    });

    const sum = list.reduce((acc, r) => acc + r.sec, 0);
    const allSum = list.reduce((acc, r) => acc + r.allSec, 0);
    const top = list.reduce((m, r) => Math.max(m, r.sec), 0);

    return { rows: list, totalSec: sum, maxSec: top, allTimeTotal: allSum };
  }, [enabledGames, gameRuntime, range, effectiveSyncedAtMs, summaryNowMs]);

  const showSparkline = cols >= 3;

  return (
    <WidgetFrame
      title="Playtime"
      icon={<Activity />}
      ditherCorner={totalSec === 0 && activeRunning.length === 0 ? "none" : "br"}
      ditherOffset="174px 48px"
      ditherClassName="opacity-[0.26]"
      badge={
        totalSec > 0 ? (
          <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
            <RollingPlaytime seconds={totalSec} />
          </span>
        ) : null
      }
      actions={
        <SegmentedControl
          size="sm"
          value={range}
          onChange={setRange}
          options={PLAYTIME_RANGE_OPTIONS}
        />
      }
    >
      {/* Active playing banner across all enabled games */}
      {activeRunning.length > 0 && (
        <div
          className={cn(
            "surface-segmented-strip shrink-0 divide-y divide-[var(--border-subtle)] rounded-lg px-2.5",
            gridRows === 1 ? "mb-1.5 py-1" : "mb-2 py-1.5"
          )}
        >
          {activeRunning.map(({ meta, entry }) => {
            const isStopping = stoppingGame === meta.id;
            return (
              <div
                key={meta.id}
                className="flex items-center justify-between gap-2 py-1"
              >
                <button
                  type="button"
                  onClick={() => onSelectGame(meta.id)}
                  className="flex min-w-0 items-center gap-2 text-left"
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: "var(--tone-success)" }}
                  />
                  <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                    {meta.shortName}
                  </span>
                  <span className="text-[10.5px] font-medium text-[var(--tone-success)]">
                    Playing
                  </span>
                </button>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="tabular-nums-ui font-mono-tech text-[11.5px] font-medium text-[var(--text-primary)]">
                    <LiveSessionClock
                      entry={entry}
                      runtimeSyncedAtMs={effectiveSyncedAtMs}
                    />
                  </span>
                  {onStopGame && (
                    <button
                      type="button"
                      disabled={isStopping}
                      onClick={() => onStopGame(meta.id)}
                      title={`Stop ${meta.shortName}`}
                      className="btn-press inline-flex h-5 items-center gap-1 rounded border border-[var(--danger-border)] bg-[var(--danger-bg)] px-1.5 text-[10.5px] font-medium text-[var(--danger-text)] hover:bg-[var(--danger-hover)] disabled:opacity-45"
                    >
                      <Square className="h-2 w-2 fill-current" />
                      <span>{isStopping ? "..." : "Stop"}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {totalSec === 0 && activeRunning.length === 0 ? (
        <WidgetCalmState
          compact={gridRows === 1}
          title={
            range === "today"
              ? "No playtime logged today"
              : range === "7d"
              ? "No playtime in the last 7 days"
              : "No playtime tracked yet"
          }
          subtitle="Playtime records automatically whenever a game is running"
          action={
            range !== "all" && allTimeTotal > 0 ? (
              <button
                type="button"
                onClick={() => setRange("all")}
                className="btn-press inline-flex h-7 items-center rounded-lg bg-[var(--bg-elevated)] px-3 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                View all-time ({formatPlaytime(allTimeTotal)})
              </button>
            ) : null
          }
        />
      ) : (
        <div className="flex-1 min-h-0 divide-y divide-[var(--border-subtle)] overflow-y-auto pb-0.5 pr-0.5">
          {rows.map(({ meta, entry, sec, recentDays }) => {
            const isPlaying = Boolean(entry?.running);
            const isLaunching = launchingGame === meta.id;
            const isStopping = stoppingGame === meta.id;
            const sharePct =
              maxSec > 0 ? Math.max(sec > 0 ? 4 : 0, Math.round((sec / maxSec) * 100)) : 0;
            const sparkMax = recentDays
              ? Math.max(1, ...recentDays)
              : 1;

            return (
              <div
                key={meta.id}
                className={cn(
                  "row-interactive group flex items-center gap-2.5 rounded-md px-1.5",
                  gridRows === 1 ? "py-1.5" : "py-2"
                )}
              >
                <button
                  type="button"
                  onClick={() => onSelectGame(meta.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center justify-between gap-2 text-[11.5px]">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: isPlaying
                            ? "var(--tone-success)"
                            : meta.accent,
                        }}
                      />
                      <span className="truncate font-medium text-[var(--text-primary)]">
                        {meta.shortName}
                      </span>
                    </span>

                    <div className="flex shrink-0 items-center gap-2">
                      {showSparkline && recentDays && (
                        <span
                          aria-label="7-day activity"
                          className="inline-flex h-3.5 items-end gap-[2px]"
                        >
                          {recentDays.map((daySec, idx) => {
                            const hPct =
                              daySec > 0
                                ? Math.max(18, Math.round((daySec / sparkMax) * 100))
                                : 10;
                            return (
                              <span
                                key={idx}
                                className="w-[3px] rounded-full"
                                style={{
                                  height: `${hPct}%`,
                                  backgroundColor:
                                    daySec > 0
                                      ? meta.accent
                                      : "var(--border-hairline)",
                                  opacity: daySec > 0 ? 0.78 : 1,
                                }}
                              />
                            );
                          })}
                        </span>
                      )}

                      <span className="tabular-nums-ui min-w-[46px] text-right text-[11px] font-medium text-[var(--text-secondary)]">
                        <RollingPlaytime seconds={sec} />
                      </span>
                    </div>
                  </div>

                  <DotMatrixBar
                    percent={sharePct}
                    color={meta.accent}
                    size="xs"
                    className="mt-1"
                    ariaLabel={`${meta.shortName} playtime share`}
                  />
                </button>

                {isPlaying && onStopGame ? (
                  <button
                    type="button"
                    disabled={isStopping}
                    onClick={() => onStopGame(meta.id)}
                    title={`Stop ${meta.shortName}`}
                    aria-label={`Stop ${meta.shortName}`}
                    className="btn-press inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)] hover:bg-[var(--danger-hover)] disabled:opacity-40"
                  >
                    <Square className="h-2.5 w-2.5 fill-current" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isLaunching}
                    onClick={() => onLaunchGame(meta.id)}
                    title={`Launch ${meta.shortName}`}
                    aria-label={`Launch ${meta.shortName}`}
                    className="btn-press inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    <Play className="h-2.5 w-2.5 fill-current" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </WidgetFrame>
  );
}

/* ===========================
   4. DAILY RADAR WIDGET (daily_radar)
=========================== */

export interface DailyRadarWidgetProps
  extends WidgetSizeProps,
    WidgetConfigProps {
  hoyolabNotes?: HoyolabNotesResponse | null;
  endfieldNotes?: EndfieldNotesResponse | null;
  arknightsNotes?: ArknightsNotesResponse | null;
  wuwaProfile?: WuwaProfile | null;
  fgoProfile?: FgoNotesResponse | null;
  enabledGames: GameId[];
  onSelectGame: (id: GameId) => void;
  onRefreshNotes?: () => void;
  refreshingNotes?: boolean;
  onOpenSettings?: () => void;
}

interface RadarItem {
  id: string;
  game: GameId;
  label: string;
  value: string;
  pending: boolean;
  tone: "warning" | "info" | "success" | "muted";
}

export function DailyRadarWidget({
  cols = 3,
  rows = 2,
  config,
  hoyolabNotes,
  endfieldNotes,
  arknightsNotes,
  wuwaProfile,
  fgoProfile,
  enabledGames,
  onSelectGame,
  onRefreshNotes,
  refreshingNotes,
  onOpenSettings,
}: DailyRadarWidgetProps) {
  const cfgFilter = config?.filter ?? config?.filterMode;
  const [filter, setFilter] = useState<"pending" | "all">(() =>
    cfgFilter === "all" ? "all" : "pending"
  );

  useEffect(() => {
    if (cfgFilter === "all" || cfgFilter === "pending") {
      setFilter(cfgFilter);
    }
  }, [cfgFilter]);

  const anyConnected = Boolean(
    hoyolabNotes?.connected ||
      endfieldNotes?.connected ||
      arknightsNotes?.connected ||
      wuwaProfile?.connected ||
      fgoProfile?.connected
  );

  const allItems = useMemo<RadarItem[]>(() => {
    const list: RadarItem[] = [];
    const enabledSet = new Set(enabledGames);

    // Genshin Impact
    if (
      enabledSet.has("GenshinImpact") &&
      hoyolabNotes?.connected &&
      hoyolabNotes.genshin
    ) {
      const g = hoyolabNotes.genshin;
      const coinRatio =
        g.max_home_coin > 0 ? g.current_home_coin / g.max_home_coin : 0;
      const commDone =
        g.total_task_num > 0 && g.finished_task_num >= g.total_task_num;

      list.push(
        {
          id: "gi-transformer",
          game: "GenshinImpact",
          label: "Parametric Transformer",
          value: g.transformer_ready ? "Ready" : "Cooling",
          pending: g.transformer_ready,
          tone: g.transformer_ready ? "warning" : "muted",
        },
        {
          id: "gi-realm",
          game: "GenshinImpact",
          label: "Realm Currency",
          value: `${g.current_home_coin}/${g.max_home_coin}`,
          pending: coinRatio >= 0.8,
          tone:
            coinRatio >= 1
              ? "warning"
              : coinRatio >= 0.8
              ? "info"
              : "muted",
        },
        {
          id: "gi-expeditions",
          game: "GenshinImpact",
          label: "Expeditions",
          value: `${g.current_expedition_num}/${g.max_expedition_num}`,
          pending:
            g.max_expedition_num > 0 &&
            g.current_expedition_num < g.max_expedition_num,
          tone:
            g.max_expedition_num > 0 &&
            g.current_expedition_num < g.max_expedition_num
              ? "warning"
              : "success",
        },
        {
          id: "gi-katheryne",
          game: "GenshinImpact",
          label: "Katheryne bonus",
          value: g.is_extra_task_reward_received
            ? "Claimed"
            : commDone
            ? "Claim ready"
            : `${g.finished_task_num}/${g.total_task_num} tasks`,
          pending: !g.is_extra_task_reward_received,
          tone: g.is_extra_task_reward_received
            ? "success"
            : commDone
            ? "warning"
            : "muted",
        }
      );
    }

    // Honkai: Star Rail
    if (
      enabledSet.has("StarRail") &&
      hoyolabNotes?.connected &&
      hoyolabNotes.star_rail
    ) {
      const h = hoyolabNotes.star_rail;
      const rogueDone =
        h.max_rogue_score > 0 && h.current_rogue_score >= h.max_rogue_score;
      const assignPending =
        h.total_expedition_num > 0 &&
        h.accepted_epedition_num < h.total_expedition_num;

      list.push(
        {
          id: "hsr-reserved",
          game: "StarRail",
          label: "Reserved Trailblaze Power",
          value: `${h.current_reserve_stamina}/2400`,
          pending: h.current_reserve_stamina >= 240,
          tone:
            h.current_reserve_stamina >= 1800
              ? "warning"
              : h.current_reserve_stamina >= 240
              ? "info"
              : "muted",
        },
        {
          id: "hsr-assignments",
          game: "StarRail",
          label: "Assignments",
          value: `${h.accepted_epedition_num}/${h.total_expedition_num}`,
          pending: assignPending,
          tone: assignPending ? "warning" : "success",
        },
        {
          id: "hsr-rogue",
          game: "StarRail",
          label: "Weekly SU / DU",
          value: rogueDone
            ? "Capped"
            : `${h.current_rogue_score.toLocaleString()}/${h.max_rogue_score.toLocaleString()}`,
          pending: !rogueDone && h.max_rogue_score > 0,
          tone: rogueDone ? "success" : "info",
        }
      );
    }

    // Zenless Zone Zero
    if (
      enabledSet.has("ZenlessZoneZero") &&
      hoyolabNotes?.connected &&
      hoyolabNotes.zzz
    ) {
      const z = hoyolabNotes.zzz;
      const scratchDone = z.card_sign === "CardSignDone";
      const storeOpen =
        z.vhs_sale_state === "SaleStateDoing" ||
        z.vhs_sale_state === "SaleStateDone";
      const bountyDone = z.bounty_total > 0 && z.bounty_num >= z.bounty_total;

      list.push(
        {
          id: "zzz-scratch",
          game: "ZenlessZoneZero",
          label: "Scratch Card",
          value: scratchDone ? "Scratched" : "Unclaimed",
          pending: !scratchDone,
          tone: scratchDone ? "success" : "warning",
        },
        {
          id: "zzz-store",
          game: "ZenlessZoneZero",
          label: "Video Store",
          value: storeOpen ? "Open" : "Closed",
          pending: !storeOpen,
          tone: storeOpen ? "success" : "warning",
        },
        {
          id: "zzz-bounties",
          game: "ZenlessZoneZero",
          label: "Hollow Zero Bounties",
          value: `${z.bounty_num}/${z.bounty_total}`,
          pending: !bountyDone && z.bounty_total > 0,
          tone: bountyDone ? "success" : "info",
        }
      );
    }

    // Arknights: Endfield
    if (
      enabledSet.has("Endfield") &&
      endfieldNotes?.connected &&
      endfieldNotes.note
    ) {
      const e = endfieldNotes.note;
      const bpDone = e.bp_max_level > 0 && e.bp_level >= e.bp_max_level;
      list.push({
        id: "ef-bp",
        game: "Endfield",
        label: "Protocol Pass",
        value: bpDone ? "Max Lv." : `Lv.${e.bp_level}/${e.bp_max_level}`,
        pending: !bpDone && e.bp_max_level > 0,
        tone: bpDone ? "success" : "info",
      });
    }

    // Arknights
    if (
      enabledSet.has("Arknights") &&
      arknightsNotes?.connected &&
      arknightsNotes.note
    ) {
      const a = arknightsNotes.note;
      const droneRatio =
        a.base_drones_max > 0 ? a.base_drones / a.base_drones_max : 0;
      const rareTag = Boolean(a.recruit_has_top_op || a.recruit_has_senior_op);

      list.push(
        {
          id: "ak-drones",
          game: "Arknights",
          label: "RIIC Base Drones",
          value: `${a.base_drones}/${a.base_drones_max}`,
          pending: droneRatio >= 0.85,
          tone:
            droneRatio >= 1
              ? "warning"
              : droneRatio >= 0.85
              ? "info"
              : "muted",
        },
        {
          id: "ak-recruit-tags",
          game: "Arknights",
          label: "Recruitment tags",
          value: a.recruit_has_top_op
            ? "Top Operator"
            : a.recruit_has_senior_op
            ? "Senior Operator"
            : a.recruit_finished > 0
            ? `${a.recruit_finished} ready`
            : `${a.recruit_active}/${a.recruit_total} active`,
          pending: rareTag || a.recruit_finished > 0,
          tone: rareTag
            ? "warning"
            : a.recruit_finished > 0
            ? "info"
            : "muted",
        }
      );
    }

    // Wuthering Waves
    if (enabledSet.has("WutheringWaves") && wuwaProfile?.connected) {
      const maxAct =
        wuwaProfile.max_activity_points > 0 ? wuwaProfile.max_activity_points : 100;
      const actDone = wuwaProfile.activity_points >= maxAct;
      const weeklyLeft = Math.max(0, wuwaProfile.weekly_challenge_left);

      list.push(
        {
          id: "wuwa-liveness",
          game: "WutheringWaves",
          label: "Daily Activity",
          value: actDone
            ? `${wuwaProfile.activity_points}/${maxAct}`
            : `${wuwaProfile.activity_points}/${maxAct}`,
          pending: !actDone,
          tone: actDone ? "success" : "warning",
        },
        {
          id: "wuwa-weekly-challenges",
          game: "WutheringWaves",
          label: "Weekly Challenges",
          value: weeklyLeft > 0 ? `${weeklyLeft} left` : "Cleared",
          pending: weeklyLeft > 0,
          tone: weeklyLeft > 0 ? "info" : "success",
        }
      );

      if (wuwaProfile.battle_pass?.is_open) {
        const bp = wuwaProfile.battle_pass;
        const weekCap = bp.week_exp_limit > 0 && bp.week_exp >= bp.week_exp_limit;
        list.push({
          id: "wuwa-pioneer-podcast",
          game: "WutheringWaves",
          label: "Pioneer Podcast",
          value: weekCap
            ? `Weekly cap · Lv.${bp.level}`
            : `${bp.week_exp.toLocaleString()}/${bp.week_exp_limit.toLocaleString()} XP`,
          pending: !weekCap && bp.week_exp_limit > 0,
          tone: weekCap ? "success" : "info",
        });
      }
    }

    // Fate/Grand Order
    if (
      enabledSet.has("FateGrandOrder") &&
      fgoProfile?.connected &&
      fgoProfile.profile
    ) {
      const fp = fgoProfile.profile;
      const nowSec = Math.floor(Date.now() / 1000);
      if (fp.weekly_missions) {
        const wm = fp.weekly_missions;
        const remaining =
          wm.ended_at > 0 ? wm.ended_at - nowSec : wm.ends_in_secs;
        const endingSoon = remaining > 0 && remaining <= 48 * 3600;
        list.push({
          id: "fgo-weekly-missions",
          game: "FateGrandOrder",
          label: "Weekly Master Missions",
          value:
            remaining > 0
              ? `${wm.missions.length} tasks · ${formatEtaShort(remaining)} left`
              : `${wm.missions.length} tasks`,
          pending: true,
          tone: endingSoon ? "warning" : "info",
        });
      }

      if (fp.daily_gate) {
        const dg = fp.daily_gate;
        const embers = dg.ember_classes.slice(0, 3).join("/");
        list.push({
          id: "fgo-chaldea-gate",
          game: "FateGrandOrder",
          label: `Chaldea Gate (${dg.day_name})`,
          value: embers
            ? `${dg.training_class} · ${embers}`
            : dg.training_class,
          pending: false,
          tone: "muted",
        });
      }
    }

    return list;
  }, [enabledGames, hoyolabNotes, endfieldNotes, arknightsNotes, wuwaProfile, fgoProfile]);

  const pendingCount = useMemo(
    () => allItems.filter((i) => i.pending).length,
    [allItems]
  );

  const visibleItems = useMemo(
    () => (filter === "pending" ? allItems.filter((i) => i.pending) : allItems),
    [allItems, filter]
  );

  const filterOptions = useMemo(
    () => [
      {
        id: "pending" as const,
        label: "Pending",
        badge: pendingCount > 0 ? String(pendingCount) : undefined,
      },
      { id: "all" as const, label: "All" },
    ],
    [pendingCount]
  );

  const twoCol = cols >= 4 && visibleItems.length > 1;
  const compactRow = rows === 1;

  return (
    <WidgetFrame
      title="Daily radar"
      icon={<Radar />}
      ditherCorner={
        anyConnected && visibleItems.length > 0 && visibleItems.length <= 4
          ? "bl"
          : "none"
      }
      ditherOffset="110px 204px"
      ditherClassName="opacity-[0.24]"
      actions={
        <>
          {anyConnected && (
            <SegmentedControl
              size="sm"
              value={filter}
              onChange={setFilter}
              options={filterOptions}
            />
          )}
          {onRefreshNotes && anyConnected && (
            <motion.button
              type="button"
              disabled={refreshingNotes}
              whileTap={!refreshingNotes ? { scale: 0.94 } : undefined}
              onClick={onRefreshNotes}
              title="Refresh notes"
              aria-label="Refresh notes"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-45"
            >
              {refreshingNotes ? (
                <PixelLoader variant="verifying" size={12} />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
            </motion.button>
          )}
        </>
      }
    >
      {!anyConnected ? (
        <WidgetCalmState
          title="No game accounts linked"
          subtitle="Connect HoYoLAB, SKPort, or Yostar Passport to surface passive timers"
          action={
            onOpenSettings ? (
              <button
                type="button"
                onClick={onOpenSettings}
                className="btn-press inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-3 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <span>Open Game Accounts</span>
                <ArrowUpRight className="h-3 w-3" />
              </button>
            ) : null
          }
        />
      ) : visibleItems.length === 0 ? (
        <WidgetCalmState
          title="No side chores pending"
          subtitle="Switch to All to inspect every passive timer"
          action={
            allItems.length > 0 ? (
              <button
                type="button"
                onClick={() => setFilter("all")}
                className="btn-press inline-flex h-7 items-center rounded-lg bg-[var(--bg-elevated)] px-3 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                Show all (
                <RollingValue value={allItems.length} />
                )
              </button>
            ) : null
          }
        />
      ) : (
        <div
          className={cn(
            "flex-1 min-h-0 overflow-y-auto pb-0.5 pr-0.5",
            twoCol
              ? "grid grid-cols-2 content-start gap-x-4"
              : "divide-y divide-[var(--border-subtle)]"
          )}
        >
          {visibleItems.map((item) => {
            const meta = GAMES[item.game];
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectGame(item.game)}
                className={cn(
                  "row-interactive flex w-full items-center justify-between gap-2 rounded-md px-1.5 text-left",
                  compactRow ? "py-1.5" : "py-2",
                  twoCol ? "border-b border-[var(--border-subtle)]" : ""
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: meta.accent }}
                  />
                  {compactRow ? (
                    <span className="flex min-w-0 items-baseline gap-1.5">
                      <span className="truncate text-[11.5px] font-medium text-[var(--text-primary)]">
                        {item.label}
                      </span>
                      <span className="shrink-0 text-[10px] text-[var(--text-subtle)]">
                        {meta.shortName}
                      </span>
                    </span>
                  ) : (
                    <span className="min-w-0">
                      <span className="block truncate text-[12px] font-medium text-[var(--text-primary)]">
                        {item.label}
                      </span>
                      <span className="block truncate text-[10.5px] text-[var(--text-subtle)]">
                        {meta.shortName}
                      </span>
                    </span>
                  )}
                </span>

                <span
                  className={cn(
                    "tabular-nums-ui shrink-0 text-[11px] font-medium",
                    item.tone === "warning"
                      ? "text-[var(--tone-warning)]"
                      : item.tone === "success"
                      ? "text-[var(--tone-success)]"
                      : item.tone === "info"
                      ? "text-[var(--text-secondary)]"
                      : "text-[var(--text-subtle)]"
                  )}
                >
                  {item.value}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </WidgetFrame>
  );
}

/* ===========================
   5. CURRENCY LEDGER WIDGET (currency_ledger)
=========================== */

export interface CurrencyLedgerWidgetProps
  extends WidgetSizeProps,
    WidgetConfigProps {
  enabledGames?: GameId[];
  hoyolabConnected?: boolean;
  arknightsNotes?: ArknightsNotesResponse | null;
  nikkeNotes?: NikkeNotesResponse | null;
  nikkeProfile?: NikkeProfileResponse | null;
  onSelectGame: (id: GameId) => void;
  onOpenSettings?: () => void;
}

type HoyoGameKey = "GenshinImpact" | "StarRail" | "ZenlessZoneZero";

interface NormalizedHoyoLedgers {
  connected: boolean;
  byGame: Partial<Record<HoyoGameKey, HoyoMonthlyLedger>>;
}

function normalizeHoyoLedgers(raw: unknown): NormalizedHoyoLedgers {
  const byGame: Partial<Record<HoyoGameKey, HoyoMonthlyLedger>> = {};
  if (!raw || typeof raw !== "object") {
    return { connected: false, byGame };
  }
  const obj = raw as Record<string, unknown>;
  const assignIfLedger = (key: HoyoGameKey, val: unknown) => {
    if (
      val &&
      typeof val === "object" &&
      Array.isArray((val as HoyoMonthlyLedger).currencies)
    ) {
      byGame[key] = val as HoyoMonthlyLedger;
    }
  };

  assignIfLedger("GenshinImpact", obj.genshin ?? obj.GenshinImpact);
  assignIfLedger("StarRail", obj.star_rail ?? obj.StarRail);
  assignIfLedger("ZenlessZoneZero", obj.zzz ?? obj.ZenlessZoneZero);

  if (obj.ledgers && typeof obj.ledgers === "object") {
    if (Array.isArray(obj.ledgers)) {
      for (const entry of obj.ledgers) {
        if (entry && typeof entry === "object") {
          const rec = entry as Record<string, unknown>;
          const g = rec.game as HoyoGameKey | undefined;
          if (
            g === "GenshinImpact" ||
            g === "StarRail" ||
            g === "ZenlessZoneZero"
          ) {
            assignIfLedger(g, rec.ledger ?? rec);
          }
        }
      }
    } else {
      const m = obj.ledgers as Record<string, unknown>;
      assignIfLedger("GenshinImpact", m.genshin ?? m.GenshinImpact);
      assignIfLedger("StarRail", m.star_rail ?? m.StarRail);
      assignIfLedger("ZenlessZoneZero", m.zzz ?? m.ZenlessZoneZero);
    }
  }

  const hasAny = Object.keys(byGame).length > 0;
  const connected =
    typeof obj.connected === "boolean" ? obj.connected || hasAny : hasAny;
  return { connected, byGame };
}

export function CurrencyLedgerWidget({
  cols = 3,
  rows = 2,
  config,
  enabledGames,
  hoyolabConnected,
  arknightsNotes,
  nikkeNotes,
  nikkeProfile,
  onSelectGame,
  onOpenSettings,
}: CurrencyLedgerWidgetProps) {
  const [mode, setMode] = useState<"income" | "stash">(() =>
    config?.defaultMode === "stash" ? "stash" : "income"
  );
  const [ledgers, setLedgers] = useState<NormalizedHoyoLedgers | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const mountedRef = useRef(true);
  const reqIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (config?.defaultMode === "income" || config?.defaultMode === "stash") {
      setMode(config.defaultMode);
    }
  }, [config?.defaultMode]);

  const fetchLedgers = useCallback(
    async (force = false) => {
      if (hoyolabConnected === false) {
        setLedgers({ connected: false, byGame: {} });
        return;
      }
      const reqId = ++reqIdRef.current;
      setLoading(true);
      setLoadFailed(false);
      try {
        const raw: HoyoLedgersBundle = await cachedFetch(
          "hoyo-ledgers",
          5 * 60_000,
          fetchHoyoLedgers,
          force
        );
        if (!mountedRef.current || reqId !== reqIdRef.current) return;
        setLedgers(normalizeHoyoLedgers(raw));
      } catch {
        if (!mountedRef.current || reqId !== reqIdRef.current) return;
        setLoadFailed(true);
      } finally {
        if (mountedRef.current && reqId === reqIdRef.current) {
          setLoading(false);
        }
      }
    },
    [hoyolabConnected]
  );

  useEffect(() => {
    void fetchLedgers(false);
  }, [fetchLedgers]);

  const incomeRows = useMemo(() => {
    const order: HoyoGameKey[] = [
      "GenshinImpact",
      "StarRail",
      "ZenlessZoneZero",
    ];
    const enabledSet = enabledGames ? new Set(enabledGames) : null;
    const result: Array<{
      game: HoyoGameKey;
      monthLabel: string;
      currencyLabel: string;
      amount: number;
      ticketCount: number;
      ticketLabel: string;
      pullsFromPrimary: number;
      pulls: number;
      momPercent: number | null;
      breakdown: HoyoMonthlyLedger["breakdown"];
    }> = [];

    for (const gid of order) {
      if (enabledSet && !enabledSet.has(gid)) continue;
      const ledger = ledgers?.byGame[gid];
      if (!ledger) continue;
      const primary = ledger.currencies[0];
      const amount = Math.max(0, primary?.amount ?? 0);
      const ticketCurrency = ledger.currencies.find(
        (c) => c.key === "passes" || c.key === "master_tapes"
      );
      const ticketCount = Math.max(0, ticketCurrency?.amount ?? 0);
      const ticketLabel =
        gid === "StarRail"
          ? ticketCount === 1
            ? "Pass"
            : "Passes"
          : ticketCount === 1
          ? "Tape"
          : "Tapes";
      const pullsFromPrimary = Math.floor(amount / 160);
      const pulls = pullsFromPrimary + ticketCount;
      result.push({
        game: gid,
        monthLabel: ledger.month_label,
        currencyLabel:
          primary?.label || ledger.primary_currency_label || "Currency",
        amount,
        ticketCount,
        ticketLabel,
        pullsFromPrimary,
        pulls,
        momPercent: primary?.mom_percent ?? null,
        breakdown: ledger.breakdown ?? [],
      });
    }
    return result;
  }, [ledgers, enabledGames]);

  const totalIncomePulls = useMemo(
    () => incomeRows.reduce((s, r) => s + r.pulls, 0),
    [incomeRows]
  );

  const topBreakdownRow = useMemo(() => {
    const withSources = incomeRows.filter((r) => r.breakdown.length > 0);
    if (withSources.length === 0) return null;
    return withSources.reduce((best, cur) =>
      cur.pulls > best.pulls ? cur : best
    );
  }, [incomeRows]);

  const compactRow = rows === 1;
  const monthBadge = incomeRows[0]?.monthLabel;

  const hasAkStash = Boolean(arknightsNotes?.connected && arknightsNotes.note);
  const hasNikkeCurrencies = Boolean(nikkeProfile?.profile?.currencies);
  const hasNikkeFallback = Boolean(nikkeNotes?.connected && nikkeNotes.note);
  const hasAnyStash = hasAkStash || hasNikkeCurrencies || hasNikkeFallback;

  return (
    <WidgetFrame
      title="Currency ledger"
      icon={<Coins />}
      ditherCorner={
        (mode === "income" ? !loading && incomeRows.length > 0 : hasAnyStash)
          ? "br"
          : "none"
      }
      ditherOffset="52px 136px"
      ditherClassName="opacity-[0.24]"
      badge={
        mode === "income" && monthBadge ? (
          <span className="text-[10.5px] text-[var(--text-subtle)]">
            {monthBadge}
          </span>
        ) : null
      }
      actions={
        <>
          <SegmentedControl
            size="sm"
            value={mode}
            onChange={setMode}
            options={CURRENCY_MODE_OPTIONS}
          />
          {mode === "income" && (
            <motion.button
              type="button"
              disabled={loading}
              whileTap={!loading ? { scale: 0.94 } : undefined}
              onClick={() => void fetchLedgers(true)}
              title="Refresh monthly income"
              aria-label="Refresh monthly income"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-45"
            >
              {loading ? (
                <PixelLoader variant="verifying" size={12} />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
            </motion.button>
          )}
        </>
      }
    >
      {mode === "income" ? (
        loading && incomeRows.length === 0 ? (
          <div className="space-y-2.5 py-1">
            <div className="skeleton-box h-8 w-full rounded-lg" />
            <div className="skeleton-box h-8 w-full rounded-lg" />
            <div className="skeleton-box h-8 w-full rounded-lg" />
          </div>
        ) : incomeRows.length === 0 ? (
          <WidgetCalmState
            title={
              loadFailed
                ? "Monthly ledger unavailable"
                : "No monthly income synced"
            }
            subtitle={
              loadFailed
                ? "Could not reach HoYoLAB traveler diaries right now"
                : "Connect HoYoLAB in Settings to view Primogems, Stellar Jades & Polychromes"
            }
            action={
              loadFailed ? (
                <button
                  type="button"
                  onClick={() => void fetchLedgers(true)}
                  className="btn-press inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-3 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Try again</span>
                </button>
              ) : onOpenSettings ? (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="btn-press inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-3 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <span>Open Game Accounts</span>
                  <ArrowUpRight className="h-3 w-3" />
                </button>
              ) : null
            }
          />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            {!compactRow && incomeRows.length > 1 && (
              <div className="surface-segmented-strip flex shrink-0 items-center justify-between rounded-lg px-3 py-1.5">
                <span className="text-[11px] text-[var(--text-muted)]">
                  Combined this month
                </span>
                <span className="tabular-nums-ui text-[12.5px] font-semibold text-[var(--text-primary)]">
                  ~<RollingValue value={totalIncomePulls} /> pulls
                </span>
              </div>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
              <div className="divide-y divide-[var(--border-subtle)]">
                {incomeRows.map((row) => {
                  const meta = GAMES[row.game];
                  const detailTitle =
                    row.ticketCount > 0
                      ? `${row.amount.toLocaleString()} ${row.currencyLabel} (~${row.pullsFromPrimary} pulls) + ${row.ticketCount} ${row.ticketLabel} = ~${row.pulls} pulls`
                      : `${row.amount.toLocaleString()} ${row.currencyLabel} (~${row.pulls} pulls)`;

                  return (
                    <button
                      key={row.game}
                      type="button"
                      title={detailTitle}
                      onClick={() => onSelectGame(row.game)}
                      className={cn(
                        "row-interactive flex w-full items-center justify-between gap-2 rounded-md px-1.5 text-left",
                        compactRow ? "py-1.5" : "py-2"
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: meta.accent }}
                        />
                        {compactRow ? (
                          <div className="flex min-w-0 items-baseline gap-1.5">
                            <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                              {meta.shortName}
                            </span>
                            <span className="tabular-nums-ui truncate text-[10.5px] text-[var(--text-subtle)]">
                              {row.ticketCount > 0
                                ? `+${row.ticketCount} ${row.ticketLabel}`
                                : row.currencyLabel}
                            </span>
                          </div>
                        ) : (
                          <div className="min-w-0">
                            <div className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                              {meta.shortName}
                            </div>
                            <div className="tabular-nums-ui truncate text-[10.5px] text-[var(--text-subtle)]">
                              {row.ticketCount > 0
                                ? `${row.currencyLabel} + ${row.ticketCount} ${row.ticketLabel}`
                                : row.currencyLabel}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2 text-right">
                        {compactRow ? (
                          <div className="tabular-nums-ui flex items-baseline gap-1.5">
                            <span className="text-[11.5px] font-medium text-[var(--text-primary)]">
                              <RollingValue value={row.amount} />
                            </span>
                            <span className="text-[10.5px] text-[var(--text-muted)]">
                              ~<RollingValue value={row.pulls} />p
                            </span>
                          </div>
                        ) : (
                          <div>
                            <div className="tabular-nums-ui text-[12px] font-medium text-[var(--text-primary)]">
                              <RollingValue value={row.amount} />
                              {row.ticketCount > 0 && (
                                <span className="ml-1 text-[10.5px] font-normal text-[var(--text-muted)]">
                                  +{row.ticketCount}
                                </span>
                              )}
                            </div>
                            <div className="tabular-nums-ui text-[10.5px] text-[var(--text-muted)]">
                              ~<RollingValue value={row.pulls} /> pulls
                            </div>
                          </div>
                        )}
                        {row.momPercent != null && (
                          <span
                            className={cn(
                              "tabular-nums-ui min-w-[36px] text-right text-[11px] font-medium",
                              row.momPercent > 0
                                ? "text-[var(--tone-success)]"
                                : row.momPercent < 0
                                ? "text-[var(--tone-warning)]"
                                : "text-[var(--text-subtle)]"
                            )}
                          >
                            <RollingValue
                              value={row.momPercent}
                              format={{ signDisplay: "exceptZero" }}
                              suffix="%"
                            />
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Tall-mode income source breakdown (fills rows >= 2 with useful telemetry instead of dead void) */}
              {!compactRow && topBreakdownRow && (
                <div className="mt-2.5 border-t border-[var(--border-hairline)] pt-2">
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-[10.5px] text-[var(--text-subtle)]">
                    <span className="truncate">
                      Top sources · {GAMES[topBreakdownRow.game].shortName}
                    </span>
                    <span className="tabular-nums-ui shrink-0">
                      {topBreakdownRow.currencyLabel}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {topBreakdownRow.breakdown.slice(0, 3).map((src) => (
                      <div key={src.label} className="space-y-0.5">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate text-[var(--text-secondary)]">
                            {src.label}
                          </span>
                          <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-muted)]">
                            {src.amount.toLocaleString()} · {src.percent}%
                          </span>
                        </div>
                        <DotMatrixBar
                          percent={Math.min(100, Math.max(4, src.percent))}
                          color={GAMES[topBreakdownRow.game].accent}
                          size="xs"
                          ariaLabel={`${src.label} ${src.percent}%`}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )
      ) : !hasAnyStash ? (
        <WidgetCalmState
          title="No currency stash linked"
          subtitle="Connect Arknights or NIKKE in Settings to track Orundum, OP, Gems & Vouchers"
          action={
            onOpenSettings ? (
              <button
                type="button"
                onClick={onOpenSettings}
                className="btn-press inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-3 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <span>Open Game Accounts</span>
                <ArrowUpRight className="h-3 w-3" />
              </button>
            ) : null
          }
        />
      ) : (
        <div
          className={cn(
            "flex-1 min-h-0 overflow-y-auto pr-0.5",
            compactRow
              ? "divide-y divide-[var(--border-subtle)]"
              : "flex flex-col gap-2"
          )}
        >
          {hasAkStash && arknightsNotes?.note && (() => {
            const ak = arknightsNotes.note;
            const orundumPulls = Math.floor(ak.orundum / 600);
            const totalWithOp = Math.floor(
              (ak.orundum + ak.originite_prime * 180) / 600
            );
            return (
              <button
                type="button"
                onClick={() => onSelectGame("Arknights")}
                className={cn(
                  "row-interactive block w-full text-left",
                  compactRow
                    ? "rounded-md px-1.5 py-2"
                    : "surface-strip rounded-lg px-3 py-2.5"
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-primary)]">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: GAMES.Arknights.accent }}
                    />
                    <span>Arknights</span>
                  </span>
                  <span className="tabular-nums-ui text-[12px] font-semibold text-[var(--text-primary)]">
                    ~<RollingValue value={orundumPulls} /> pulls
                  </span>
                </div>
                {compactRow ? (
                  <div className="tabular-nums-ui mt-0.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 pl-3.5 text-[11px] text-[var(--text-muted)]">
                    <span>
                      <RollingValue value={ak.orundum} /> Orundum ·{" "}
                      <RollingValue value={ak.originite_prime} /> OP
                      {cols >= 4 ? ` · ${formatCompactCount(ak.lmd)} LMD` : ""}
                    </span>
                    {ak.originite_prime > 0 && (
                      <span className="text-[10.5px] text-[var(--text-subtle)]">
                        ~<RollingValue value={totalWithOp} /> w/ OP
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="tabular-nums-ui mt-2 grid grid-cols-3 gap-2 border-t border-[var(--border-subtle)] pt-2">
                    <div>
                      <div className="text-[10px] text-[var(--text-subtle)]">Orundum</div>
                      <div className="text-[11.5px] font-medium text-[var(--text-primary)]">
                        <RollingValue value={ak.orundum} />
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-subtle)]">Originite Prime</div>
                      <div className="text-[11.5px] font-medium text-[var(--text-primary)]">
                        <RollingValue value={ak.originite_prime} />
                        {ak.originite_prime > 0 && (
                          <span className="ml-1 text-[10px] font-normal text-[var(--text-subtle)]">
                            (~{totalWithOp})
                          </span>
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-subtle)]">LMD</div>
                      <div className="text-[11.5px] font-medium text-[var(--text-primary)]">
                        {formatCompactCount(ak.lmd)}
                      </div>
                    </div>
                  </div>
                )}
              </button>
            );
          })()}

          {(hasNikkeCurrencies || hasNikkeFallback) && (
            <button
              type="button"
              onClick={() => onSelectGame("Nikke")}
              className={cn(
                "row-interactive block w-full text-left",
                compactRow
                  ? "rounded-md px-1.5 py-2"
                  : "surface-strip rounded-lg px-3 py-2.5"
              )}
            >
              {nikkeProfile?.profile?.currencies ? (
                (() => {
                  const c = nikkeProfile.profile.currencies;
                  const gems = c.free_gems + c.paid_gems;
                  const pulls = Math.floor(gems / 300) + c.adv_recruit_vouchers;
                  return (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-primary)]">
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: GAMES.Nikke.accent }}
                          />
                          <span>NIKKE</span>
                        </span>
                        <span className="tabular-nums-ui text-[12px] font-semibold text-[var(--text-primary)]">
                          ~<RollingValue value={pulls} /> pulls
                        </span>
                      </div>
                      {compactRow ? (
                        <div className="tabular-nums-ui mt-0.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 pl-3.5 text-[11px] text-[var(--text-muted)]">
                          <span>
                            <RollingValue value={gems} /> Gems ·{" "}
                            <RollingValue value={c.adv_recruit_vouchers} /> Adv. ·{" "}
                            <RollingValue value={c.recruit_vouchers} /> Std.
                          </span>
                          <span className="text-[10.5px] text-[var(--text-subtle)]">
                            <RollingValue value={c.gold_mileage} /> Gold Mileage
                          </span>
                        </div>
                      ) : (
                        <div className="tabular-nums-ui mt-2 grid grid-cols-3 gap-2 border-t border-[var(--border-subtle)] pt-2">
                          <div>
                            <div className="text-[10px] text-[var(--text-subtle)]">Gems</div>
                            <div className="text-[11.5px] font-medium text-[var(--text-primary)]">
                              <RollingValue value={gems} />
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-[var(--text-subtle)]">Vouchers</div>
                            <div className="text-[11.5px] font-medium text-[var(--text-primary)]">
                              <RollingValue value={c.adv_recruit_vouchers} />
                              <span className="text-[10px] font-normal text-[var(--text-subtle)]">
                                {" "}/ {c.recruit_vouchers} std
                              </span>
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-[var(--text-subtle)]">Gold Mileage</div>
                            <div className="text-[11.5px] font-medium text-[var(--text-primary)]">
                              <RollingValue value={c.gold_mileage} />
                            </div>
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-primary)]">
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: GAMES.Nikke.accent }}
                      />
                      <span>NIKKE</span>
                    </span>
                    <span className="tabular-nums-ui text-[11px] text-[var(--text-secondary)]">
                      Outpost Lv.{nikkeNotes?.note?.outpost_level ?? 0}
                    </span>
                  </div>
                  <div className="mt-1 pl-3.5 text-[11px] text-[var(--text-subtle)]">
                    Open NIKKE Profile to sync Gems &amp; Recruit Vouchers
                  </div>
                </>
              )}
            </button>
          )}
        </div>
      )}
    </WidgetFrame>
  );
}

/* ===========================
   6. ARKNIGHTS RIIC WIDGET (arknights_riic)
=========================== */

export interface ArknightsRiicWidgetProps
  extends WidgetSizeProps,
    WidgetConfigProps {
  arknightsNotes?: ArknightsNotesResponse | null;
  arknightsProfile?: ArknightsProfileResponse | null;
  isRunning?: boolean;
  onRunGame?: (id: GameId) => void;
  onSelectGame: (id: GameId) => void;
  onOpenSettings?: () => void;
}

function unwrapArknightsProfile(raw: unknown): ArknightsProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if ("profile" in obj) {
    const inner = obj.profile;
    return inner && typeof inner === "object" ? (inner as ArknightsProfile) : null;
  }
  if (typeof obj.uid === "string") {
    return raw as ArknightsProfile;
  }
  return null;
}

export function ArknightsRiicWidget({
  cols = 3,
  rows = 2,
  arknightsNotes,
  arknightsProfile,
  isRunning,
  onRunGame,
  onSelectGame,
  onOpenSettings,
}: ArknightsRiicWidgetProps) {
  const [cachedProfile, setCachedProfile] = useState<ArknightsProfile | null>(
    null
  );
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const { ref: bodyRef, width: bodyW, height: bodyH } =
    useContainerSize<HTMLDivElement>();

  useEffect(() => {
    if (arknightsProfile?.profile) {
      setCachedProfile(arknightsProfile.profile);
      return;
    }
    if (arknightsNotes && !arknightsNotes.connected) {
      setCachedProfile(null);
      return;
    }
    let active = true;
    getCachedArknightsProfile()
      .then((raw) => {
        if (active) setCachedProfile(unwrapArknightsProfile(raw));
      })
      .catch(() => {
        if (active) setCachedProfile(null);
      });
    return () => {
      active = false;
    };
  }, [arknightsProfile, arknightsNotes?.connected, arknightsNotes?.fetched_at]);

  const profile = arknightsProfile?.profile ?? cachedProfile;
  const note = arknightsNotes?.note ?? null;
  const connected = Boolean(arknightsNotes?.connected || profile);

  const recruitSlots = useMemo<ArknightsRecruitSlot[]>(
    () => (profile?.recruit_slots ?? []).slice(0, 4),
    [profile]
  );
  const training = profile?.base?.training ?? null;

  const hasActiveTimers = useMemo(() => {
    const recruiting = recruitSlots.some(
      (s) => s.state === "recruiting" && s.finish_ts > nowSec
    );
    const trainingActive =
      training?.state === "training" && training.finish_ts > nowSec;
    const dronesRegen =
      Boolean(profile?.base?.drones_max) &&
      (profile?.base?.drones_full_ts ?? 0) > nowSec;
    return recruiting || trainingActive || dronesRegen;
  }, [recruitSlots, training, profile?.base, nowSec]);

  useVisibleInterval(
    () => setNowSec(Math.floor(Date.now() / 1000)),
    hasActiveTimers ? 30_000 : null,
    true
  );

  const drones = useMemo(() => {
    const b = profile?.base;
    if (b && b.drones_max && b.drones_max > 0) {
      const max = b.drones_max;
      const baseVal = b.drones_base_value ?? b.drones_current ?? 0;
      const lastTs = b.drones_last_update_ts ?? 0;
      const regenSec = b.drones_regen_sec ?? 360;
      let current = b.drones_current ?? baseVal;
      if (lastTs > 0 && regenSec > 0 && nowSec > lastTs) {
        current = Math.min(max, baseVal + Math.floor((nowSec - lastTs) / regenSec));
      }
      const fullEta =
        b.drones_full_ts && b.drones_full_ts > nowSec
          ? b.drones_full_ts - nowSec
          : 0;
      return { current, max, fullEta };
    }
    if (note && note.base_drones_max > 0) {
      const missing = Math.max(0, note.base_drones_max - note.base_drones);
      return {
        current: note.base_drones,
        max: note.base_drones_max,
        fullEta: missing * 360,
      };
    }
    return null;
  }, [profile?.base, note, nowSec]);

  const tiredCount = profile?.base?.tired_count ?? 0;
  const hasRareTag = Boolean(
    note?.recruit_has_top_op ||
      note?.recruit_has_senior_op ||
      recruitSlots.some((s) => s.has_top_operator || s.has_senior_operator)
  );
  const hasTopOp = Boolean(
    note?.recruit_has_top_op || recruitSlots.some((s) => s.has_top_operator)
  );

  // Build 4 display slots (from cached profile, or synthesized fallback from arknightsNotes)
  const slotCards = useMemo(() => {
    if (recruitSlots.length > 0) {
      return [0, 1, 2, 3].map((idx) => {
        const s = recruitSlots[idx];
        if (!s) {
          return {
            key: `slot-${idx + 1}`,
            slotNumber: idx + 1,
            stateLabel: "Idle",
            tone: "muted" as const,
            rareTag: null as "Top Op" | "Senior Op" | null,
            tagHint: null as string | null,
          };
        }
        const isReady =
          s.state === "ready" ||
          (s.state === "recruiting" && s.finish_ts > 0 && s.finish_ts <= nowSec);
        const rareTag: "Top Op" | "Senior Op" | null = s.has_top_operator
          ? "Top Op"
          : s.has_senior_operator
          ? "Senior Op"
          : null;
        const selectedNames = s.tags
          .filter((t) => t.selected || t.tier === "top" || t.tier === "senior")
          .map((t) => t.name)
          .slice(0, 2);

        return {
          key: `slot-${s.slot_id}`,
          slotNumber: idx + 1,
          stateLabel:
            s.state === "locked"
              ? "Locked"
              : isReady
              ? "Ready"
              : s.state === "recruiting" && s.finish_ts > nowSec
              ? formatEtaShort(s.finish_ts - nowSec)
              : "Idle",
          tone:
            s.state === "locked"
              ? ("muted" as const)
              : isReady
              ? ("success" as const)
              : s.state === "recruiting"
              ? ("info" as const)
              : ("muted" as const),
          rareTag,
          tagHint: selectedNames.length > 0 ? selectedNames.join(", ") : null,
        };
      });
    }

    if (note) {
      const total = Math.max(4, note.recruit_total || 4);
      const finished = note.recruit_finished;
      const active = note.recruit_active;
      return [0, 1, 2, 3].map((idx) => {
        const locked = idx >= total;
        const isReady = idx < finished;
        const isActive = !isReady && idx < finished + active;
        return {
          key: `fallback-${idx + 1}`,
          slotNumber: idx + 1,
          stateLabel: locked
            ? "Locked"
            : isReady
            ? "Ready"
            : isActive
            ? "In progress"
            : "Idle",
          tone: locked
            ? ("muted" as const)
            : isReady
            ? ("success" as const)
            : isActive
            ? ("info" as const)
            : ("muted" as const),
          rareTag:
            idx === 0 && hasRareTag
              ? ((hasTopOp ? "Top Op" : "Senior Op") as "Top Op" | "Senior Op")
              : null,
          tagHint: null,
        };
      });
    }
    return [];
  }, [recruitSlots, note, nowSec, hasRareTag, hasTopOp]);

  const trainingReady =
    training &&
    (training.state === "ready" ||
      (training.state === "training" &&
        training.finish_ts > 0 &&
        training.finish_ts <= nowSec));

  const compact = rows === 1 || (bodyH > 0 && bodyH < 155);
  const widePanel = bodyW > 0 ? bodyW >= 320 : cols >= 3;

  return (
    <WidgetFrame
      title="Arknights RIIC & recruit"
      icon={<Factory />}
      onTitleClick={() => onSelectGame("Arknights")}
      badge={
        tiredCount > 0 ? (
          <span className="tabular-nums-ui inline-flex items-center gap-1 text-[11px] font-medium text-[var(--tone-warning)]">
            <AlertTriangle className="h-3 w-3" />
            <span>
              <RollingValue value={tiredCount} /> fatigued
            </span>
          </span>
        ) : hasRareTag ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ak-6star)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--ak-6star)]" />
            <span>{hasTopOp ? "Top Op" : "Senior Op"}</span>
          </span>
        ) : null
      }
      actions={
        onRunGame && connected ? (
          <motion.button
            type="button"
            disabled={isRunning}
            whileTap={!isRunning ? { scale: 0.97 } : undefined}
            onClick={() => onRunGame("Arknights")}
            className="inline-flex h-6 items-center gap-1 rounded-md border border-white/[0.06] bg-[var(--bg-elevated)] px-2 text-[11px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] transition-colors duration-150 hover:border-white/[0.12] hover:bg-[var(--bg-hover)] disabled:opacity-40"
          >
            <Play className="h-2.5 w-2.5 fill-current" />
            <span>Run MAA</span>
          </motion.button>
        ) : null
      }
    >
      {!connected ? (
        <WidgetCalmState
          title="Arknights not linked"
          subtitle="Connect Yostar Passport in Settings to monitor RIIC Drones, Mastery & Recruitment"
          ditherOffset="94px 18px"
          action={
            onOpenSettings ? (
              <button
                type="button"
                onClick={onOpenSettings}
                className="btn-press inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-3 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <span>Open Game Accounts</span>
                <ArrowUpRight className="h-3 w-3" />
              </button>
            ) : null
          }
        />
      ) : (
        <div
          ref={bodyRef}
          className={cn(
            "flex min-h-0 flex-1 flex-col overflow-hidden",
            compact ? "gap-1.5" : "gap-2.5"
          )}
        >
          {/* Drones + Mastery Training strip */}
          <div
            className={cn(
              "surface-segmented-strip grid shrink-0 rounded-lg",
              compact ? "p-2" : "p-2.5",
              widePanel
                ? "grid-cols-2 divide-x divide-[var(--border-hairline)] gap-0"
                : "grid-cols-1 divide-y divide-[var(--border-hairline)] gap-1.5"
            )}
          >
            {/* RIIC Drones */}
            <div className={cn("min-w-0", widePanel ? "pr-2.5" : "pb-1")}>
              <div className="flex items-center justify-between gap-1.5 text-[11px]">
                <span className="truncate text-[var(--text-muted)]">
                  {compact ? "Drones" : "Base Drones"}
                </span>
                <span className="tabular-nums-ui inline-flex shrink-0 items-baseline gap-1 font-medium text-[var(--text-primary)]">
                  {drones ? (
                    <>
                      <RollingFraction
                        current={drones.current}
                        max={drones.max}
                        currentClassName={
                          drones.current >= drones.max
                            ? "text-[var(--tone-warning)]"
                            : "text-[var(--text-primary)]"
                        }
                      />
                      {compact && (
                        <span className="text-[10px] font-normal text-[var(--text-subtle)]">
                          {drones.fullEta <= 0
                            ? "· Full"
                            : `· ${formatEtaShort(drones.fullEta)}`}
                        </span>
                      )}
                    </>
                  ) : (
                    "—"
                  )}
                </span>
              </div>
              {drones && (
                <>
                  <DotMatrixBar
                    percent={Math.min(
                      100,
                      Math.round((drones.current / Math.max(1, drones.max)) * 100)
                    )}
                    color={
                      drones.current >= drones.max
                        ? "var(--tone-warning)"
                        : GAMES.Arknights.accent
                    }
                    size="xs"
                    mode="liquid"
                    className={compact ? "mt-1" : "mt-1.5"}
                    ariaLabel={`Base drones ${drones.current} of ${drones.max}`}
                  />
                  {!compact && (
                    <div className="tabular-nums-ui mt-1 text-[10.5px] text-[var(--text-subtle)]">
                      {drones.fullEta <= 0 ? (
                        "Drones full"
                      ) : (
                        <>
                          Full in <RollingCounter value={formatEtaShort(drones.fullEta)} />
                        </>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Mastery Training */}
            <div className={cn("min-w-0", widePanel ? "pl-2.5" : "pt-1")}>
              <div className="flex items-center justify-between gap-1.5 text-[11px]">
                <span className="truncate text-[var(--text-muted)]">
                  {compact ? "Mastery" : "Mastery training"}
                </span>
                {training && training.state !== "idle" && training.trainee_name ? (
                  <span
                    className={cn(
                      "tabular-nums-ui shrink-0 font-medium",
                      trainingReady
                        ? "text-[var(--tone-success)]"
                        : "text-[var(--text-secondary)]"
                    )}
                  >
                    {trainingReady
                      ? "Ready"
                      : training.finish_ts > nowSec
                      ? formatEtaShort(training.finish_ts - nowSec)
                      : "Active"}
                  </span>
                ) : (
                  <span className="shrink-0 text-[10.5px] text-[var(--text-subtle)]">
                    Idle
                  </span>
                )}
              </div>
              <div
                className={cn(
                  "truncate font-medium text-[var(--text-primary)]",
                  compact ? "mt-0.5 text-[11px]" : "mt-1 text-[11.5px]"
                )}
              >
                {training && training.state !== "idle" && training.trainee_name
                  ? `${training.trainee_name} · S${training.skill_index} M${training.target_mastery}`
                  : profile
                  ? "Training room open"
                  : "Open Profile to sync room"}
              </div>
              {!compact && tiredCount > 0 && (
                <div className="tabular-nums-ui mt-0.5 truncate text-[10.5px] text-[var(--tone-warning)]">
                  {tiredCount} operator{tiredCount === 1 ? "" : "s"} need dorm rotation
                </div>
              )}
            </div>
          </div>

          {/* All 4 Recruitment Slots */}
          <div
            className={cn(
              "grid min-h-0 flex-1",
              compact
                ? widePanel
                  ? "grid-cols-4 gap-1.5"
                  : "grid-cols-2 grid-rows-2 gap-1"
                : cols >= 5
                ? "grid-cols-4 gap-2"
                : "grid-cols-2 grid-rows-2 gap-2"
            )}
          >
            {slotCards.map((slot) => {
              const isRare = Boolean(slot.rareTag);
              const ultraCompactSlot = compact && !widePanel;
              return (
                <button
                  key={slot.key}
                  type="button"
                  onClick={() => onSelectGame("Arknights")}
                  style={
                    isRare
                      ? {
                          backgroundColor: "rgba(214, 155, 98, 0.12)",
                          borderColor: "rgba(214, 155, 98, 0.34)",
                        }
                      : undefined
                  }
                  className={cn(
                    "surface-strip btn-press flex min-w-0 flex-col justify-between rounded-lg text-left transition-colors hover:border-[var(--border-strong)]",
                    ultraCompactSlot
                      ? "justify-center px-2 py-1"
                      : compact
                      ? "px-2 py-1.5"
                      : "px-3 py-2.5"
                  )}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-subtle)]">
                      {ultraCompactSlot ? `S${slot.slotNumber}` : `Slot ${slot.slotNumber}`}
                    </span>
                    {slot.rareTag ? (
                      <span className="inline-flex min-w-0 items-center gap-1 truncate text-[10.5px] font-semibold text-[var(--ak-6star)]">
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ak-6star)]" />
                        <span className="truncate">{slot.rareTag}</span>
                      </span>
                    ) : (
                      <span
                        className={cn(
                          "tabular-nums-ui truncate text-[11px] font-medium",
                          slot.tone === "success"
                            ? "text-[var(--tone-success)]"
                            : slot.tone === "info"
                            ? "text-[var(--text-primary)]"
                            : "text-[var(--text-subtle)]"
                        )}
                      >
                        {slot.stateLabel}
                      </span>
                    )}
                  </div>
                  {!ultraCompactSlot && (
                    <div className="mt-1 truncate text-[10.5px] text-[var(--text-muted)]">
                      {slot.tagHint
                        ? slot.tagHint
                        : slot.rareTag
                        ? slot.stateLabel
                        : !compact
                        ? slot.tone === "success"
                          ? "Ready to hire"
                          : slot.tone === "info"
                          ? "Recruiting"
                          : "Open slot"
                        : null}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </WidgetFrame>
  );
}

/* ===========================
   7. AUTOMATION OPS WIDGET (automation_ops)
=========================== */

export interface AutomationOpsWidgetProps
  extends WidgetSizeProps,
    WidgetConfigProps {
  isRunning?: boolean;
  schedule?: ScheduleInfo | null;
  hoyolabNotes?: HoyolabNotesResponse | null;
  endfieldNotes?: EndfieldNotesResponse | null;
  arknightsNotes?: ArknightsNotesResponse | null;
  wuwaProfile?: WuwaProfile | null;
  fgoProfile?: FgoNotesResponse | null;
  onOpenSettings: () => void;
}

function describeScheduleMode(info: ScheduleInfo | null): string {
  if (!info || !info.exists || info.mode === "manual") return "Manual only";
  if (info.mode === "logon") return "At Windows sign-in";
  return `Daily at ${info.time || "04:00"}`;
}

export function AutomationOpsWidget({
  cols = 3,
  rows = 1,
  isRunning,
  schedule: scheduleProp,
  hoyolabNotes,
  endfieldNotes,
  arknightsNotes,
  wuwaProfile,
  onOpenSettings,
}: AutomationOpsWidgetProps) {
  const [schedule, setSchedule] = useState<ScheduleInfo | null>(
    scheduleProp ?? null
  );
  const [remote, setRemote] = useState<RemoteAccessStatus | null>(null);
  const [webhook, setWebhook] = useState<WebhookConfig | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const { ref: opsBodyRef, width: opsW, height: opsH } =
    useContainerSize<HTMLDivElement>();
  const mountedRef = useRef(true);
  const reqIdRef = useRef(0);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (scheduleProp) setSchedule(scheduleProp);
  }, [scheduleProp]);

  const loadState = useCallback(async () => {
    const reqId = ++reqIdRef.current;
    const [schedRes, remoteRes, hookRes] = await Promise.allSettled([
      cachedFetch("ops:schedule", 30_000, getSchedule),
      cachedFetch("ops:remote-access", 30_000, getRemoteAccessStatus),
      cachedFetch("ops:webhook-config", 30_000, getWebhookConfig),
    ]);
    if (!mountedRef.current || reqId !== reqIdRef.current) return;
    if (schedRes.status === "fulfilled") setSchedule(schedRes.value);
    if (remoteRes.status === "fulfilled") setRemote(remoteRes.value);
    if (hookRes.status === "fulfilled") setWebhook(hookRes.value);
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const handleToggleTailscale = async () => {
    if (!remote || busyKey) return;
    setBusyKey("tailscale");
    try {
      const next = await setTailscaleServe(!remote.tailscale_serve_active);
      primeCache("ops:remote-access", next, 30_000);
      if (!mountedRef.current) return;
      setRemote(next);
      halcyonToast.success(
        next.tailscale_serve_active
          ? "Remote access enabled"
          : "Remote access paused",
        {
          category: "Remote Access",
          description: next.tailscale_serve_active
            ? "Halcyon is now reachable over your Tailscale network."
            : "Tailscale Serve stopped serving Halcyon.",
        }
      );
    } catch {
      halcyonToast.error("Could not update Tailscale Serve", {
        category: "Remote Access",
        description: "Verify Tailscale is running and try again.",
      });
    } finally {
      if (mountedRef.current) setBusyKey(null);
    }
  };

  const handleCopyRemoteUrl = async () => {
    const url = remote?.https_url || remote?.http_ip_url;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      if (!mountedRef.current) return;
      setCopiedUrl(true);
      halcyonToast.success("Copied remote access URL", {
        category: "Clipboard",
        description: url,
      });
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        copiedTimerRef.current = null;
        if (mountedRef.current) setCopiedUrl(false);
      }, 1800);
    } catch {
      halcyonToast.error("Could not copy URL", {
        category: "Clipboard",
        description: "Clipboard access was blocked by the system.",
      });
    }
  };

  const handlePatchWebhook = async (
    key: "quiet" | "silent",
    patch: Partial<WebhookConfig>
  ) => {
    if (!webhook || busyKey) return;
    setBusyKey(key);
    try {
      const saved = await saveWebhookConfig({ ...webhook, ...patch });
      primeCache("ops:webhook-config", saved, 30_000);
      if (!mountedRef.current) return;
      setWebhook(saved);
    } catch {
      halcyonToast.error("Could not save Discord webhook preference", {
        category: "Discord",
        description: "Check your Discord webhook configuration in Settings.",
      });
    } finally {
      if (mountedRef.current) setBusyKey(null);
    }
  };

  const handleSendDigest = async () => {
    if (busyKey) return;
    const entries: StaminaDigestEntry[] = [];
    if (hoyolabNotes?.genshin) {
      entries.push({
        game_id: "GenshinImpact",
        game: "Genshin Impact",
        resource_name: "Original Resin",
        current: hoyolabNotes.genshin.current_resin,
        max: hoyolabNotes.genshin.max_resin,
        recovery_sec: hoyolabNotes.genshin.resin_recovery_time,
      });
    }
    if (hoyolabNotes?.star_rail) {
      entries.push({
        game_id: "StarRail",
        game: "Honkai: Star Rail",
        resource_name: "Trailblaze Power",
        current: hoyolabNotes.star_rail.current_stamina,
        max: hoyolabNotes.star_rail.max_stamina,
        recovery_sec: hoyolabNotes.star_rail.stamina_recover_time,
      });
    }
    if (hoyolabNotes?.zzz) {
      entries.push({
        game_id: "ZenlessZoneZero",
        game: "Zenless Zone Zero",
        resource_name: "Battery Charge",
        current: hoyolabNotes.zzz.energy_current,
        max: hoyolabNotes.zzz.energy_max,
        recovery_sec: hoyolabNotes.zzz.energy_restore_sec,
      });
    }
    if (endfieldNotes?.note) {
      entries.push({
        game_id: "Endfield",
        game: "Arknights: Endfield",
        resource_name: "Sanity",
        current: endfieldNotes.note.current_sanity,
        max: endfieldNotes.note.max_sanity,
        recovery_sec: endfieldNotes.note.sanity_recovery_sec,
      });
    }
    if (arknightsNotes?.note) {
      entries.push({
        game_id: "Arknights",
        game: "Arknights",
        resource_name: "Sanity",
        current: arknightsNotes.note.current_ap,
        max: arknightsNotes.note.max_ap,
        recovery_sec: arknightsNotes.note.ap_recovery_sec,
      });
    }
    if (wuwaProfile?.connected) {
      const live = computeWuwaWaveplatesState(wuwaProfile);
      entries.push({
        game_id: "WutheringWaves",
        game: "Wuthering Waves",
        resource_name: "Waveplates",
        current: live.cur,
        max: live.max,
        recovery_sec: live.recoverySec,
      });
    }
    if (entries.length === 0) {
      halcyonToast.info("No live stamina data loaded", {
        category: "Discord",
        description: "Sync at least one game account before sending a digest.",
      });
      return;
    }

    setBusyKey("digest");
    try {
      const sent = await sendStaminaDigest(entries);
      if (sent) {
        halcyonToast.success("Stamina digest sent", {
          category: "Discord",
          description: `Posted live status for ${entries.length} game${entries.length === 1 ? "" : "s"} to Discord.`,
        });
      } else {
        halcyonToast.info("Discord webhook is muted or disabled", {
          category: "Discord",
          description: "Enable your webhook or turn off Quiet Hours to deliver digests.",
        });
      }
    } catch {
      halcyonToast.error("Could not send stamina digest", {
        category: "Discord",
        description: "Check your Discord webhook URL and internet connection.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCleanup = async () => {
    if (busyKey) return;
    setBusyKey("cleanup");
    try {
      const msg = await cleanupProcesses();
      halcyonToast.success("Process cleanup finished", {
        category: "Automation",
        description: msg || "Terminated any leftover bot or game processes.",
      });
    } catch {
      halcyonToast.error("Could not clean up processes", {
        category: "Automation",
        description: "Try running Halcyon as Administrator if elevated processes remain.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleOpenFolder = async () => {
    try {
      await openAutomationFolder();
    } catch {
      halcyonToast.error("Could not open workspace folder", {
        category: "Workspace",
        description: "Verify your Halcyon workspace path in Settings.",
      });
    }
  };

  const tailscaleAvailable = Boolean(
    remote?.tailscale_installed && remote?.tailscale_online
  );
  const remoteUrl = remote?.https_url || remote?.http_ip_url || null;
  const webhookReady = Boolean(webhook?.url && webhook.url.trim().length > 0);
  const wide = cols >= 4 || (opsW > 0 && opsW >= 540);
  const compactRow = rows === 1 || (opsH > 0 && opsH < 150);
  const headerUtilityActions = compactRow && !wide;

  return (
    <WidgetFrame
      title="Automation ops"
      icon={<SlidersHorizontal />}
      ditherCorner="tr"
      ditherOffset="14px 190px"
      ditherClassName="opacity-[0.28]"
      badge={
        isRunning ? (
          <span className="status-pill-subtle bg-[var(--tone-info)]/10 text-[10.5px] text-[var(--tone-info)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-info)]" />
            <span>Running</span>
          </span>
        ) : null
      }
      actions={
        <div className="flex items-center gap-1">
          {headerUtilityActions && (
            <>
              <button
                type="button"
                disabled={busyKey === "digest" || !webhookReady}
                onClick={() => void handleSendDigest()}
                title="Send stamina digest to Discord"
                aria-label="Send stamina digest to Discord"
                className="btn-press inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-35"
              >
                {busyKey === "digest" ? (
                  <PixelLoader variant="configuring" size={11} />
                ) : (
                  <Send className="h-3 w-3" />
                )}
              </button>
              <button
                type="button"
                disabled={busyKey === "cleanup"}
                onClick={() => void handleCleanup()}
                title="Clean leftover bot processes"
                aria-label="Clean leftover bot processes"
                className="btn-press inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-35"
              >
                {busyKey === "cleanup" ? (
                  <PixelLoader variant="configuring" size={11} />
                ) : (
                  <Trash2 className="h-3 w-3" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void handleOpenFolder()}
                title="Open workspace folder"
                aria-label="Open workspace folder"
                className="btn-press inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <FolderOpen className="h-3 w-3" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            className="btn-press inline-flex items-center gap-1 pl-0.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <span>Settings</span>
            <ArrowUpRight className="h-3 w-3" />
          </button>
        </div>
      }
    >
      <div
        ref={opsBodyRef}
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden pr-0.5",
          headerUtilityActions
            ? "justify-center pb-0.5"
            : "justify-between gap-2 pb-0.5"
        )}
      >
        <div
          className={cn(
            wide
              ? "grid grid-cols-2 gap-x-4 divide-y divide-[var(--border-subtle)] sm:divide-y-0"
              : "divide-y divide-[var(--border-subtle)]"
          )}
        >
          {/* Left column: Schedule + Tailscale */}
          <div className="divide-y divide-[var(--border-subtle)]">
            <div
              className={cn(
                "flex items-center justify-between gap-2",
                compactRow ? "py-[5px]" : "py-1.5"
              )}
            >
              <div className="flex min-w-0 items-center gap-2">
                <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                {compactRow ? (
                  <div className="flex min-w-0 items-baseline gap-1.5">
                    <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                      {describeScheduleMode(schedule)}
                    </span>
                    <span className="font-mono-tech truncate text-[10.5px] text-[var(--text-subtle)]">
                      {schedule?.next_run ? `· ${schedule.next_run}` : "· No schedule"}
                    </span>
                  </div>
                ) : (
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                      {describeScheduleMode(schedule)}
                    </div>
                    <div className="font-mono-tech truncate text-[10.5px] text-[var(--text-subtle)]">
                      {schedule?.next_run
                        ? `Next: ${schedule.next_run}`
                        : "No upcoming scheduled run"}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div
              className={cn(
                "flex items-center justify-between gap-2",
                compactRow ? "py-[5px]" : "py-1.5"
              )}
            >
              <div className="flex min-w-0 items-center gap-2">
                <Wifi
                  className={cn(
                    "h-3.5 w-3.5 shrink-0",
                    remote?.tailscale_serve_active
                      ? "text-[var(--tone-success)]"
                      : "text-[var(--text-muted)]"
                  )}
                />
                {compactRow ? (
                  <div className="flex min-w-0 items-baseline gap-1.5">
                    <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                      Tailscale
                    </span>
                    <span className="truncate text-[10.5px] text-[var(--text-subtle)]">
                      {!remote
                        ? "Checking..."
                        : remote.tailscale_serve_active
                        ? "Active"
                        : remote.tailscale_online
                        ? "Ready"
                        : "Offline"}
                    </span>
                  </div>
                ) : (
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                      Tailscale Serve
                    </div>
                    <div className="truncate text-[10.5px] text-[var(--text-subtle)]">
                      {!remote
                        ? "Checking status..."
                        : !remote.tailscale_installed
                        ? "Tailscale not installed"
                        : !remote.tailscale_online
                        ? "Tailscale offline"
                        : remote.tailscale_serve_active
                        ? "Remote HTTPS active"
                        : "Ready to share over Tailnet"}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {remote?.tailscale_serve_active && remoteUrl && (
                  <button
                    type="button"
                    onClick={() => void handleCopyRemoteUrl()}
                    title={`Copy ${remoteUrl}`}
                    className="btn-press inline-flex h-5 items-center gap-1 rounded bg-[var(--bg-elevated)] px-1.5 text-[10px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  >
                    {copiedUrl ? (
                      <Check className="h-2.5 w-2.5 text-[var(--tone-success)]" />
                    ) : (
                      <Copy className="h-2.5 w-2.5" />
                    )}
                    <span>{copiedUrl ? "Copied" : "Copy"}</span>
                  </button>
                )}
                <MiniSwitch
                  checked={Boolean(remote?.tailscale_serve_active)}
                  disabled={!tailscaleAvailable || busyKey === "tailscale"}
                  label="Toggle Tailscale Serve"
                  onToggle={() => void handleToggleTailscale()}
                />
              </div>
            </div>
          </div>

          {/* Right column: Discord Quiet Hours + @silent */}
          <div className="divide-y divide-[var(--border-subtle)]">
            <div
              className={cn(
                "flex items-center justify-between gap-2",
                compactRow ? "py-[5px]" : "py-1.5"
              )}
            >
              <div className="flex min-w-0 items-center gap-2">
                <Moon className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                {compactRow ? (
                  <div className="flex min-w-0 items-baseline gap-1.5">
                    <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                      Quiet Hours
                    </span>
                    <span className="font-mono-tech truncate text-[10.5px] text-[var(--text-subtle)]">
                      {webhookReady
                        ? `${webhook?.quiet_start ?? "23:00"}–${webhook?.quiet_end ?? "07:00"}`
                        : "Not linked"}
                    </span>
                  </div>
                ) : (
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                      Quiet Hours
                    </div>
                    <div className="font-mono-tech truncate text-[10.5px] text-[var(--text-subtle)]">
                      {webhookReady
                        ? `${webhook?.quiet_start ?? "23:00"}–${webhook?.quiet_end ?? "07:00"}`
                        : "Configure webhook in Settings"}
                    </div>
                  </div>
                )}
              </div>
              <MiniSwitch
                checked={Boolean(webhook?.quiet_hours_enabled)}
                disabled={!webhookReady || busyKey === "quiet"}
                label="Toggle Discord Quiet Hours"
                onToggle={() =>
                  void handlePatchWebhook("quiet", {
                    quiet_hours_enabled: !webhook?.quiet_hours_enabled,
                  })
                }
              />
            </div>

            <div
              className={cn(
                "flex items-center justify-between gap-2",
                compactRow ? "py-[5px]" : "py-1.5"
              )}
            >
              <div className="flex min-w-0 items-center gap-2">
                <BellOff className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                {compactRow ? (
                  <div className="flex min-w-0 items-baseline gap-1.5">
                    <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                      @silent delivery
                    </span>
                    <span className="truncate text-[10.5px] text-[var(--text-subtle)]">
                      No pings
                    </span>
                  </div>
                ) : (
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                      @silent delivery
                    </div>
                    <div className="truncate text-[10.5px] text-[var(--text-subtle)]">
                      Post embeds without push pings
                    </div>
                  </div>
                )}
              </div>
              <MiniSwitch
                checked={Boolean(webhook?.suppress_notifications)}
                disabled={!webhookReady || busyKey === "silent"}
                label="Toggle Discord silent notifications"
                onToggle={() =>
                  void handlePatchWebhook("silent", {
                    suppress_notifications: !webhook?.suppress_notifications,
                  })
                }
              />
            </div>
          </div>
        </div>

        {/* Quick action bar (shown inline in body when tall or wide; moved to header icons in 3×1/2×1 so Row 4 never slices) */}
        {!headerUtilityActions && (
          <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-2">
            <motion.button
              type="button"
              disabled={busyKey === "digest" || !webhookReady}
              whileTap={busyKey !== "digest" && webhookReady ? { scale: 0.97 } : undefined}
              onClick={() => void handleSendDigest()}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.06] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] shadow-[inset_0_1px_0_var(--surface-highlight)] transition-colors duration-150 hover:border-white/[0.12] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              {busyKey === "digest" ? (
                <PixelLoader variant="configuring" size={12} />
              ) : (
                <Send className="h-3 w-3" />
              )}
              <span>{busyKey === "digest" ? "Sending..." : "Send digest"}</span>
            </motion.button>

            <motion.button
              type="button"
              disabled={busyKey === "cleanup"}
              whileTap={busyKey !== "cleanup" ? { scale: 0.97 } : undefined}
              onClick={() => void handleCleanup()}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.06] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] shadow-[inset_0_1px_0_var(--surface-highlight)] transition-colors duration-150 hover:border-white/[0.12] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              {busyKey === "cleanup" ? (
                <PixelLoader variant="configuring" size={12} />
              ) : (
                <Trash2 className="h-3 w-3" />
              )}
              <span>
                {busyKey === "cleanup" ? "Cleaning..." : "Clean processes"}
              </span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => void handleOpenFolder()}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.06] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] shadow-[inset_0_1px_0_var(--surface-highlight)] transition-colors duration-150 hover:border-white/[0.12] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <FolderOpen className="h-3 w-3" />
              <span>Open folder</span>
            </motion.button>
          </div>
        )}
      </div>
    </WidgetFrame>
  );
}

/* ===========================
   8. LIVE SCREEN WIDGET (live_screen)
=========================== */

export interface LiveScreenWidgetProps
  extends WidgetSizeProps,
    WidgetConfigProps {
  isRunning: boolean;
  activeRunGame?: string | null;
  onStopDailies?: () => void;
  onOpenLightbox?: (
    src: string,
    label: string,
    timestamp?: string | null
  ) => void;
}

type ScreenPollInterval = "manual" | "10s" | "30s";

function parsePollInterval(config?: Record<string, unknown>): ScreenPollInterval {
  const raw = config?.autoRefreshSec ?? config?.pollInterval;
  if (raw === 10 || raw === "10" || raw === "10s") return "10s";
  if (raw === 30 || raw === "30" || raw === "30s") return "30s";
  return "manual";
}

export function LiveScreenWidget({
  cols = 3,
  rows = 2,
  config,
  isRunning,
  activeRunGame,
  onStopDailies,
  onOpenLightbox,
}: LiveScreenWidgetProps) {
  const [pollMode, setPollMode] = useState<ScreenPollInterval>(() =>
    parsePollInterval(config)
  );
  const [frameSrc, setFrameSrc] = useState<string | null>(null);
  const [capturedAt, setCapturedAt] = useState<Date | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expandedOpen, setExpandedOpen] = useState(false);
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const cfgPoll = config?.autoRefreshSec ?? config?.pollInterval;
  useEffect(() => {
    if (cfgPoll !== undefined) {
      setPollMode(parsePollInterval(config));
    }
  }, [cfgPoll]);

  const captureFrame = useCallback(async (silent = false) => {
    if (inFlightRef.current) return;
    if (silent && typeof document !== "undefined" && document.hidden) return;
    inFlightRef.current = true;
    setCapturing(true);
    try {
      const dataUrl = await captureDesktopScreenBase64();
      if (!mountedRef.current) return;
      setFrameSrc(dataUrl);
      setCapturedAt(new Date());
      setErrorMsg(null);
    } catch {
      if (!mountedRef.current) return;
      setErrorMsg("Could not capture desktop screen");
      if (!silent) {
        halcyonToast.error("Could not capture desktop screen", {
          category: "Capture",
          description: "Screen capture failed — make sure the desktop session is unlocked.",
        });
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) {
        setCapturing(false);
      }
    }
  }, []);

  const pollDelayMs =
    pollMode === "10s" ? 10_000 : pollMode === "30s" ? 30_000 : null;

  useEffect(() => {
    if (pollDelayMs === null) return;
    if (typeof document === "undefined" || !document.hidden) {
      void captureFrame(true);
    }
  }, [pollDelayMs, captureFrame]);

  useVisibleInterval(
    () => {
      void captureFrame(true);
    },
    pollDelayMs,
    true
  );

  useEffect(() => {
    if (!expandedOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpandedOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expandedOpen]);

  const activeLabel = useMemo(() => {
    if (activeRunGame && activeRunGame in GAMES) {
      return `Live screen · ${GAMES[activeRunGame as GameId].shortName}`;
    }
    if (activeRunGame) return `Live screen · ${activeRunGame}`;
    return "Live desktop screen";
  }, [activeRunGame]);

  const handleExpand = () => {
    if (!frameSrc) return;
    if (onOpenLightbox) {
      onOpenLightbox(frameSrc, activeLabel, capturedAt?.toISOString() ?? null);
    } else {
      setExpandedOpen(true);
    }
  };

  return (
    <>
      <WidgetFrame
        title="Live screen"
        icon={<Camera />}
        badge={
          isRunning ? (
            <span className="status-pill-subtle bg-[var(--tone-info)]/10 text-[10.5px] text-[var(--tone-info)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-info)]" />
              <span>
                {activeRunGame && activeRunGame in GAMES
                  ? GAMES[activeRunGame as GameId].shortName
                  : "Running"}
              </span>
            </span>
          ) : null
        }
        actions={
          <>
            <SegmentedControl
              size="sm"
              value={pollMode}
              onChange={setPollMode}
              options={LIVE_SCREEN_POLL_OPTIONS}
            />
            <motion.button
              type="button"
              disabled={capturing}
              whileTap={!capturing ? { scale: 0.97 } : undefined}
              onClick={() => void captureFrame(false)}
              title="Capture desktop now"
              aria-label="Capture desktop now"
              className={cn(
                "inline-flex h-6 items-center justify-center rounded-md border border-white/[0.06] bg-[var(--bg-elevated)] text-[11px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] transition-colors duration-150 hover:border-white/[0.12] hover:bg-[var(--bg-hover)] disabled:opacity-45",
                cols <= 2 ? "w-6 px-0" : "gap-1.5 px-2"
              )}
            >
              {capturing ? (
                <PixelLoader variant="verifying" size={12} />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              {cols > 2 && <span>Capture now</span>}
            </motion.button>
            {isRunning && onStopDailies && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={onStopDailies}
                className="inline-flex h-6 items-center gap-1 rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2 text-[11px] font-medium text-[var(--danger-text)] transition-colors duration-150 hover:bg-[var(--danger-hover)]"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
                <span>Stop run</span>
              </motion.button>
            )}
          </>
        }
      >
        {!frameSrc ? (
          <WidgetCalmState
            compact={rows === 1}
            title={errorMsg ? "Capture unavailable" : "Desktop preview paused"}
            subtitle={
              errorMsg ??
              "Take an on-demand frame or switch to 10s / 30s auto-refresh"
            }
            className="surface-strip rounded-lg"
            ditherOffset="138px 72px"
            ditherClassName="opacity-[0.38]"
            action={
              <motion.button
                type="button"
                disabled={capturing}
                whileTap={!capturing ? { scale: 0.97 } : undefined}
                onClick={() => void captureFrame(false)}
                className="btn-tactile inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3 text-[11.5px] font-medium text-[var(--btn-primary-text)] transition-colors duration-150 hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
              >
                {capturing ? (
                  <PixelLoader variant="verifying" size={13} />
                ) : (
                  <Camera className="h-3.5 w-3.5" />
                )}
                <span>{capturing ? "Capturing..." : "Capture now"}</span>
              </motion.button>
            }
          />
        ) : (
          <div
            role="button"
            tabIndex={0}
            onClick={handleExpand}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                handleExpand();
              }
            }}
            className="surface-strip group relative flex min-h-0 flex-1 cursor-zoom-in items-center justify-center overflow-hidden rounded-lg bg-[var(--bg-canvas)]"
          >
            <img
              src={frameSrc}
              alt={activeLabel}
              draggable={false}
              className="h-full w-full object-contain transition-opacity duration-150"
            />

            {/* Timestamp pill */}
            {capturedAt && (
              <span className="font-mono-tech tabular-nums-ui pointer-events-none absolute bottom-2 left-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/85 px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
                {formatClockOnly(capturedAt)}
                {pollMode !== "manual" ? ` · auto ${pollMode}` : ""}
              </span>
            )}

            {/* Expand hint */}
            <span className="pointer-events-none absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/85 px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)] opacity-0 transition-opacity duration-150 group-hover:opacity-100">
              <Maximize2 className="h-2.5 w-2.5" />
              <span>Expand</span>
            </span>
          </div>
        )}
      </WidgetFrame>

      {/* Fallback lightbox when onOpenLightbox prop is omitted (portaled to document.body) */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {expandedOpen && frameSrc && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease: gentleEase }}
                onClick={() => setExpandedOpen(false)}
                className="fixed inset-0 z-[70] flex items-center justify-center bg-black/78 p-5"
              >
                <motion.div
                  initial={{ opacity: 0, scale: 0.96, y: 6 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{
                    opacity: 0,
                    scale: 0.97,
                    y: 4,
                    transition: { duration: 0.13, ease: "easeOut" },
                  }}
                  transition={snappySpring}
                  onClick={(e) => e.stopPropagation()}
                  className="relative flex max-h-[90vh] max-w-[92vw] flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[var(--bg-canvas)] shadow-[var(--shadow-modal)]"
                >
                  <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-4 py-2.5">
                    <div className="flex items-center gap-2 text-[12px]">
                      <span className="font-medium text-[var(--text-primary)]">
                        {activeLabel}
                      </span>
                      {capturedAt && (
                        <span className="font-mono-tech tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                          {formatClockOnly(capturedAt)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <motion.button
                        type="button"
                        disabled={capturing}
                        whileTap={!capturing ? { scale: 0.97 } : undefined}
                        onClick={() => void captureFrame(false)}
                        className="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/[0.06] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] font-medium text-[var(--text-primary)] transition-colors duration-150 hover:bg-[var(--bg-hover)] disabled:opacity-45"
                      >
                        {capturing ? (
                          <PixelLoader variant="verifying" size={12} />
                        ) : (
                          <RefreshCw className="h-3 w-3" />
                        )}
                        <span>Refresh</span>
                      </motion.button>
                      <button
                        type="button"
                        onClick={() => setExpandedOpen(false)}
                        aria-label="Close live screen preview"
                        className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div className="flex min-h-0 flex-1 items-center justify-center p-3">
                    <img
                      src={frameSrc}
                      alt={activeLabel}
                      className="max-h-[78vh] max-w-[86vw] object-contain"
                    />
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
