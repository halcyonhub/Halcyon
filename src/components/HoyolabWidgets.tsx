import { useState } from "react";
import { motion } from "motion/react";
import {
  CheckCircle2,
  ChevronRight,
  RefreshCw,
  Unlink,
} from "./icons";
import type {
  ArknightsNotesResponse,
  EndfieldNotesResponse,
  EndfieldStatus,
  EndgameModeEntry,
  HoyolabCheckinStatus,
  HoyolabNotesResponse,
  HoyolabStatus,
  NikkeNotesResponse,
  NikkeStatus,
} from "../lib/tauri";
import { useVisualPrefs } from "../lib/preferences";
import { GAMES, cn, type GameId } from "../lib/utils";
import {
  AccountCardActionFooter,
  BrowserAccountConnectFlow,
  ConnectedStatusIndicator,
  MaskedUid,
  formatMaskedUid,
} from "./AccountConnectPrimitives";
import { DotMatrixBar } from "./DotMatrixBar";
import { GameEnergyIcon } from "./GameEnergyIcon";
import { HalcyonSelect, type SelectOption } from "./HalcyonSelect";
import { PixelLoader } from "./PixelLoader";
import {
  CORNER_DITHER_TR_MASK,
  ProfileDitherOverlay,
  hashProfileDitherOffset,
} from "./profiles/ProfilePrimitives";

const HOYO_DITHER_TR_MASK =
  "radial-gradient(ellipse 85% 82% at 100% 0%, black 0%, rgba(0, 0, 0, 0.48) 44%, transparent 78%)";
const HOYO_DITHER_BR_MASK =
  "radial-gradient(ellipse 84% 84% at 100% 100%, black 0%, rgba(0, 0, 0, 0.46) 44%, transparent 78%)";

function formatShortServerName(serverName?: string | null): string {
  const trimmed = (serverName ?? "").trim();
  if (!trimmed) return "";
  return trimmed.replace(/\s+Server$/i, "").trim() || trimmed;
}

function hashHoyolabDitherOffset(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const x = (h >>> 0) % 240;
  const y = (((h >>> 8) ^ (h >>> 16)) >>> 0) % 240;
  return `${x}px ${y}px`;
}

function formatRecoverCountdown(seconds: number): string {
  if (!seconds || seconds <= 0) return "Full";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h <= 0) return `Full in ${m}m`;
  return `Full in ${h}h ${m}m`;
}

/* ===========================
   COMPACT PILL (Overview cards & Sidebar Hover Cards)
=========================== */

export function HoyolabCompactStats({
  gameId,
  notes,
  endfieldNotes,
  nikkeNotes,
  arknightsNotes,
}: {
  gameId: GameId;
  notes: HoyolabNotesResponse | null;
  endfieldNotes?: EndfieldNotesResponse | null;
  nikkeNotes?: NikkeNotesResponse | null;
  arknightsNotes?: ArknightsNotesResponse | null;
}) {
  if (gameId === "Arknights") {
    if (!arknightsNotes?.connected || !arknightsNotes.note) return null;
    const a = arknightsNotes.note;
    return (
      <div className="tabular-nums-ui flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px]">
        <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
          <GameEnergyIcon gameId="Arknights" className="h-3.5 w-3.5 shrink-0" style={{ color: GAMES.Arknights.accent }} />
          {a.current_ap}/{a.max_ap}
        </span>
        {a.recruit_finished > 0 ? (
          <span className="inline-flex items-center gap-1 text-[var(--tone-success)]">
            <CheckCircle2 className="h-3 w-3" />
            {a.recruit_finished} recruit ready
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
            Lv.{a.level}
          </span>
        )}
      </div>
    );
  }

  if (gameId === "Nikke") {
    if (!nikkeNotes?.connected || !nikkeNotes.note) return null;
    const n = nikkeNotes.note;
    return (
      <div className="tabular-nums-ui flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px]">
        <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
          <GameEnergyIcon gameId="Nikke" className="h-3.5 w-3.5 shrink-0" style={{ color: GAMES.Nikke.accent }} />
          Outpost Lv.{n.outpost_level}
        </span>
        {n.synchro_level > 0 && (
          <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
            Sync {n.synchro_level}
          </span>
        )}
      </div>
    );
  }

  if (gameId === "Endfield") {
    if (!endfieldNotes?.connected || !endfieldNotes.note) return null;
    const e = endfieldNotes.note;
    const dailyDone = e.max_daily_activation > 0 && e.daily_activation >= e.max_daily_activation;
    return (
      <div className="tabular-nums-ui flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px]">
        <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
          <GameEnergyIcon gameId="Endfield" className="h-3.5 w-3.5 shrink-0" style={{ color: GAMES.Endfield.accent }} />
          {e.current_sanity}/{e.max_sanity}
        </span>
        <span
          className={cn(
            "inline-flex items-center gap-1",
            dailyDone ? "text-[var(--tone-success)]" : "text-[var(--text-muted)]"
          )}
        >
          {dailyDone && <CheckCircle2 className="h-3 w-3" />}
          {e.daily_activation}/{e.max_daily_activation}
        </span>
      </div>
    );
  }

  if (!notes?.connected) return null;

  if (gameId === "GenshinImpact" && notes.genshin) {
    const g = notes.genshin;
    const commDone = g.finished_task_num >= g.total_task_num;
    return (
      <div className="tabular-nums-ui flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px]">
        <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
          <GameEnergyIcon gameId="GenshinImpact" className="h-3.5 w-3.5 shrink-0" style={{ color: GAMES.GenshinImpact.accent }} />
          {g.current_resin}/{g.max_resin}
        </span>
        <span
          className={cn(
            "inline-flex items-center gap-1",
            commDone ? "text-[var(--tone-success)]" : "text-[var(--text-muted)]"
          )}
        >
          {commDone && <CheckCircle2 className="h-3 w-3" />}
          {g.finished_task_num}/{g.total_task_num} tasks
        </span>
      </div>
    );
  }

  if (gameId === "StarRail" && notes.star_rail) {
    const h = notes.star_rail;
    const dailyDone = h.current_train_score >= h.max_train_score;
    return (
      <div className="tabular-nums-ui flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px]">
        <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
          <GameEnergyIcon gameId="StarRail" className="h-3.5 w-3.5 shrink-0" style={{ color: GAMES.StarRail.accent }} />
          {h.current_stamina}/{h.max_stamina}
        </span>
        <span
          className={cn(
            "inline-flex items-center gap-1",
            dailyDone ? "text-[var(--tone-success)]" : "text-[var(--text-muted)]"
          )}
        >
          {dailyDone && <CheckCircle2 className="h-3 w-3" />}
          {h.current_train_score}/{h.max_train_score}
        </span>
      </div>
    );
  }

  if (gameId === "ZenlessZoneZero" && notes.zzz) {
    const z = notes.zzz;
    const engDone = z.vitality_current >= z.vitality_max;
    return (
      <div className="tabular-nums-ui flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px]">
        <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
          <GameEnergyIcon gameId="ZenlessZoneZero" className="h-3.5 w-3.5 shrink-0" style={{ color: GAMES.ZenlessZoneZero.accent }} />
          {z.energy_current}/{z.energy_max}
        </span>
        <span
          className={cn(
            "inline-flex items-center gap-1",
            engDone ? "text-[var(--tone-success)]" : "text-[var(--text-muted)]"
          )}
        >
          {engDone && <CheckCircle2 className="h-3 w-3" />}
          {z.vitality_current}/{z.vitality_max}
        </span>
      </div>
    );
  }

  return null;
}

/* ===========================
   GAME DETAIL TELEMETRY STRIP
=========================== */

type SecondaryNoteStatus = "done" | "partial" | "idle";

interface PrimarySubMetric {
  label: string;
  value: string;
  tone?: "success" | "warning" | "accent";
}

interface PrimaryStaminaMeta {
  label: string;
  current: number;
  max: number;
  sub: string;
  pct: number;
  capacityNote: string;
  subMetrics?: PrimarySubMetric[];
}

function formatFullAtClock(recoverSec: number): string {
  if (!Number.isFinite(recoverSec) || recoverSec <= 0) return "Capped now";
  const target = new Date(Date.now() + recoverSec * 1000);
  const now = new Date();
  const sameDay =
    target.getFullYear() === now.getFullYear() &&
    target.getMonth() === now.getMonth() &&
    target.getDate() === now.getDate();
  const timeStr = target.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
  return sameDay ? `Today ${timeStr}` : `Tomorrow ${timeStr}`;
}

interface SecondaryNoteTile {
  label: string;
  value: string;
  sub: string;
  pct?: number;
  status: SecondaryNoteStatus;
}

export function HoyolabGameBannerStats({
  gameId,
  notes,
  hoyolabCheckin,
  endfieldNotes,
  nikkeNotes,
  arknightsNotes,
  loading,
  onRefresh,
  onClaimHoyolabCheckin,
  onClaimEndfieldAttendance,
  activeTarget,
  onOpenConfig,
  hideHeader = false,
}: {
  gameId: GameId;
  notes: HoyolabNotesResponse | null;
  hoyolabCheckin?: HoyolabCheckinStatus | null;
  endfieldNotes?: EndfieldNotesResponse | null;
  nikkeNotes?: NikkeNotesResponse | null;
  arknightsNotes?: ArknightsNotesResponse | null;
  loading: boolean;
  onRefresh: () => void;
  onClaimHoyolabCheckin?: (
    game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero"
  ) => Promise<void>;
  onClaimEndfieldAttendance?: () => Promise<void>;
  activeTarget?: string | null;
  onOpenConfig?: () => void;
  hideHeader?: boolean;
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const [claimingCheckin, setClaimingCheckin] = useState(false);

  if (gameId === "Endfield") {
    if (!endfieldNotes?.connected) return null;
  } else if (gameId === "Nikke") {
    if (!nikkeNotes?.connected) return null;
  } else if (gameId === "Arknights") {
    if (!arknightsNotes?.connected) return null;
  } else if (!notes?.connected) {
    return null;
  }

  const accent = GAMES[gameId].accent;
  let primary: PrimaryStaminaMeta | null = null;
  const secondary: Array<SecondaryNoteTile & { actionLabel?: string; onAction?: () => void }> = [];

  if (gameId === "Arknights" && arknightsNotes?.note) {
    const a = arknightsNotes.note;
    const runs18 = Math.floor(a.current_ap / 18);
    const runs6 = Math.floor(a.current_ap / 6);
    const capacityNote = a.projected_while_playing
      ? "Projected while Arknights is open"
      : runs18 > 0
      ? `${runs18}× 18-Sanity ${runs18 === 1 ? "run" : "runs"} ready`
      : runs6 > 0
      ? `${runs6}× 1-7 ${runs6 === 1 ? "run" : "runs"} ready`
      : "Recharging Sanity";

    primary = {
      label: "Sanity",
      current: a.current_ap,
      max: a.max_ap,
      sub: formatRecoverCountdown(a.ap_recovery_sec),
      pct: a.max_ap > 0 ? Math.min(100, Math.round((a.current_ap / a.max_ap) * 100)) : 0,
      capacityNote,
      subMetrics: [
        {
          label: a.ap_recovery_sec > 0 ? "Full at" : "Sanity cap",
          value: formatFullAtClock(a.ap_recovery_sec),
          tone: a.ap_recovery_sec <= 0 ? "warning" : undefined,
        },
        {
          label: "Doctor rank",
          value: `Lv. ${a.level} · ${a.operator_count} Ops`,
        },
      ],
    };

    const recruitBusy = a.recruit_active + a.recruit_finished;
    const dronesFull = a.base_drones_max > 0 && a.base_drones >= a.base_drones_max;

    secondary.push(
      {
        label: "Recruitment",
        value:
          a.recruit_finished > 0
            ? `${a.recruit_finished} ready`
            : `${recruitBusy} / ${Math.max(1, a.recruit_total)}`,
        sub: a.recruit_has_top_op
          ? "Top Operator tag waiting"
          : a.recruit_has_senior_op
          ? "Senior Operator tag waiting"
          : a.recruit_finished > 0
          ? `${a.recruit_active} still in progress`
          : "Active recruitment slots",
        pct:
          a.recruit_total > 0
            ? Math.min(100, Math.round((recruitBusy / a.recruit_total) * 100))
            : 0,
        status: a.recruit_finished > 0 ? "done" : recruitBusy > 0 ? "partial" : "idle",
      },
      {
        label: "RIIC Base Drones",
        value: `${a.base_drones} / ${a.base_drones_max}`,
        sub: dronesFull ? "Drones full" : `Doctor Lv. ${a.level}, ${a.operator_count} operators`,
        pct:
          a.base_drones_max > 0
            ? Math.min(100, Math.round((a.base_drones / a.base_drones_max) * 100))
            : 0,
        status: dronesFull ? "done" : a.base_drones > 0 ? "partial" : "idle",
      },
      {
        label: "Orundum & LMD",
        value: `${a.orundum.toLocaleString()} Orundum`,
        sub: `${a.lmd.toLocaleString()} LMD, ${a.originite_prime} OP`,
        status: a.orundum >= 6000 ? "done" : "partial",
      }
    );

    if ((a.weekly_orundum_max ?? 0) > 0) {
      const cur = a.weekly_orundum_current ?? 0;
      const max = a.weekly_orundum_max ?? 1800;
      secondary.push({
        label: "Weekly Annihilation",
        value: `${cur} / ${max}`,
        sub: cur >= max ? "Weekly Orundum capped" : "Orundum remaining this week",
        pct: Math.min(100, Math.round((cur / max) * 100)),
        status: cur >= max ? "done" : cur > 0 ? "partial" : "idle",
      });
    }
  } else if (gameId === "Nikke" && nikkeNotes?.note) {
    const n = nikkeNotes.note;
    const nextTier = Math.max(100, Math.ceil((n.outpost_level + 1) / 50) * 50);
    const pct = Math.min(100, Math.round((n.outpost_level / nextTier) * 100));
    const cpLabel =
      n.top_combat > 0
        ? `Top 5 CP ${n.top_combat.toLocaleString()}`
        : `Commander Lv. ${n.commander_level}`;

    primary = {
      label: "Outpost Defense",
      current: n.outpost_level,
      max: nextTier,
      sub: n.server_name,
      pct,
      capacityNote: cpLabel,
      subMetrics: [
        {
          label: "Top 5 Squad CP",
          value: n.top_combat > 0 ? n.top_combat.toLocaleString() : "—",
          tone: n.top_combat > 0 ? "accent" : undefined,
        },
        {
          label: "Next milestone",
          value: `Lv. ${nextTier} (${Math.max(0, nextTier - n.outpost_level)} left)`,
        },
      ],
    };

    secondary.push(
      {
        label: "Synchro Device",
        value: `Lv. ${n.synchro_level}`,
        sub:
          n.commander_level > 0
            ? `Commander Lv. ${n.commander_level}`
            : n.nickname,
        status: n.synchro_level >= 200 ? "done" : "partial",
      },
      {
        label: "Campaign Progress",
        value: n.normal_campaign || "—",
        sub: n.hard_campaign ? `Hard ${n.hard_campaign}` : "Normal story",
        status: n.normal_campaign ? "partial" : "idle",
      },
      {
        label: "Nikke Roster",
        value: n.nikke_count > 0 ? `${n.nikke_count} Nikkes` : "Synced",
        sub: n.union_name
          ? `Union: ${n.union_name}`
          : n.game_uid
          ? `UID ${formatMaskedUid(n.game_uid)}`
          : "Linked",
        status: n.nikke_count > 0 ? "done" : "idle",
      }
    );
  } else if (gameId === "Endfield" && endfieldNotes?.note) {
    const e = endfieldNotes.note;
    const runs40 = Math.floor(e.current_sanity / 40);
    const runs20 = Math.floor(e.current_sanity / 20);
    const capacityNote =
      runs40 > 0
        ? `${runs40}× 40-Sanity ${runs40 === 1 ? "run" : "runs"} ready`
        : runs20 > 0
        ? `${runs20}× 20-Sanity ${runs20 === 1 ? "run" : "runs"} ready`
        : "Recharging Sanity";

    primary = {
      label: "Sanity",
      current: e.current_sanity,
      max: e.max_sanity,
      sub: formatRecoverCountdown(e.sanity_recovery_sec),
      pct: e.max_sanity > 0 ? Math.min(100, Math.round((e.current_sanity / e.max_sanity) * 100)) : 0,
      capacityNote,
      subMetrics: [
        {
          label: e.sanity_recovery_sec > 0 ? "Full at" : "Sanity cap",
          value: formatFullAtClock(e.sanity_recovery_sec),
          tone: e.sanity_recovery_sec <= 0 ? "warning" : undefined,
        },
        {
          label: "Authority",
          value: `Lv. ${e.level}${e.world_level > 0 ? ` · WL ${e.world_level}` : ""}`,
        },
      ],
    };

    const dailyDone = e.max_daily_activation > 0 && e.daily_activation >= e.max_daily_activation;
    const bpDone = e.bp_max_level > 0 && e.bp_level >= e.bp_max_level;

    secondary.push(
      {
        label: "Daily Activity",
        value: `${e.daily_activation} / ${e.max_daily_activation}`,
        sub: dailyDone ? "Completed today" : "In progress",
        pct:
          e.max_daily_activation > 0
            ? Math.min(100, Math.round((e.daily_activation / e.max_daily_activation) * 100))
            : 0,
        status: dailyDone ? "done" : e.daily_activation > 0 ? "partial" : "idle",
      },
      {
        label: "Protocol Pass",
        value: `Lv. ${e.bp_level} / ${e.bp_max_level}`,
        sub: `Auth Lv. ${e.level}${e.world_level > 0 ? `, World Lv. ${e.world_level}` : ""}`,
        pct:
          e.bp_max_level > 0
            ? Math.min(100, Math.round((e.bp_level / e.bp_max_level) * 100))
            : 0,
        status: bpDone ? "done" : e.bp_level > 0 ? "partial" : "idle",
      },
      {
        label: "SKPort Check-in",
        value: e.attendance_done ? "Signed in" : "Pending",
        sub:
          e.attendance_days > 0
            ? `${e.attendance_days} ${e.attendance_days === 1 ? "day" : "days"} this month`
            : "Monthly web rewards",
        status: e.attendance_done ? "done" : "idle",
        actionLabel: !e.attendance_done && onClaimEndfieldAttendance ? (claimingCheckin ? "Claiming..." : "Claim") : undefined,
        onAction:
          !e.attendance_done && onClaimEndfieldAttendance
            ? async () => {
                setClaimingCheckin(true);
                try {
                  await onClaimEndfieldAttendance();
                } finally {
                  setClaimingCheckin(false);
                }
              }
            : undefined,
      }
    );
  } else if (gameId === "GenshinImpact" && notes?.genshin) {
    const g = notes.genshin;
    const runs40 = Math.floor(g.current_resin / 40);
    const runs20 = Math.floor(g.current_resin / 20);
    const capacityNote =
      runs40 > 0
        ? `${runs40}× 40-Resin ${runs40 === 1 ? "run" : "runs"} ready`
        : runs20 > 0
        ? `${runs20}× 20-Resin ${runs20 === 1 ? "run" : "runs"} ready`
        : "Recharging Resin";

    primary = {
      label: "Original Resin",
      current: g.current_resin,
      max: g.max_resin,
      sub: formatRecoverCountdown(g.resin_recovery_time),
      pct: g.max_resin > 0 ? Math.min(100, Math.round((g.current_resin / g.max_resin) * 100)) : 0,
      capacityNote,
      subMetrics: [
        {
          label: g.resin_recovery_time > 0 ? "Full at" : "Resin cap",
          value: formatFullAtClock(g.resin_recovery_time),
          tone: g.resin_recovery_time <= 0 ? "warning" : undefined,
        },
        {
          label: "Transformer",
          value: g.transformer_ready ? "Ready to use" : "On cooldown",
          tone: g.transformer_ready ? "success" : undefined,
        },
      ],
    };

    const commDone = g.total_task_num > 0 && g.finished_task_num >= g.total_task_num;
    const expFull = g.max_expedition_num > 0 && g.current_expedition_num >= g.max_expedition_num;
    const coinFull = g.max_home_coin > 0 && g.current_home_coin >= g.max_home_coin;

    secondary.push(
      {
        label: "Daily Commissions",
        value: `${g.finished_task_num} / ${g.total_task_num}`,
        sub: g.is_extra_task_reward_received
          ? "Bonus claimed"
          : commDone
          ? "Bonus ready at Katheryne"
          : "In progress",
        pct: g.total_task_num > 0 ? Math.min(100, Math.round((g.finished_task_num / g.total_task_num) * 100)) : 0,
        status: commDone ? "done" : g.finished_task_num > 0 ? "partial" : "idle",
      },
      {
        label: "Expeditions",
        value: `${g.current_expedition_num} / ${g.max_expedition_num}`,
        sub: expFull ? "All slots dispatched" : "Active dispatches",
        pct: g.max_expedition_num > 0 ? Math.min(100, Math.round((g.current_expedition_num / g.max_expedition_num) * 100)) : 0,
        status: expFull ? "done" : g.current_expedition_num > 0 ? "partial" : "idle",
      },
      {
        label: "Realm Currency",
        value: `${g.current_home_coin} / ${g.max_home_coin}`,
        sub: "Serenitea Pot",
        pct: g.max_home_coin > 0 ? Math.min(100, Math.round((g.current_home_coin / g.max_home_coin) * 100)) : 0,
        status: coinFull ? "done" : g.current_home_coin > 0 ? "partial" : "idle",
      }
    );

    if (hoyolabCheckin?.connected && hoyolabCheckin.genshin) {
      const ci = hoyolabCheckin.genshin;
      secondary.push({
        label: "HoYoLAB Check-in",
        value: ci.signed ? "Signed in" : "Pending",
        sub:
          ci.total_days > 0
            ? `${ci.total_days} ${ci.total_days === 1 ? "day" : "days"} this month`
            : "Monthly web rewards",
        status: ci.signed ? "done" : "idle",
        actionLabel:
          !ci.signed && onClaimHoyolabCheckin
            ? claimingCheckin
              ? "Claiming..."
              : "Claim"
            : undefined,
        onAction:
          !ci.signed && onClaimHoyolabCheckin
            ? async () => {
                setClaimingCheckin(true);
                try {
                  await onClaimHoyolabCheckin("GenshinImpact");
                } finally {
                  setClaimingCheckin(false);
                }
              }
            : undefined,
      });
    }
  } else if (gameId === "StarRail" && notes?.star_rail) {
    const h = notes.star_rail;
    const runs60 = Math.floor(h.current_stamina / 60);
    const runs40 = Math.floor(h.current_stamina / 40);
    const hasRuns = runs60 > 0 || runs40 > 0;
    const baseCap =
      runs60 > 0
        ? `${runs60}× 60-Trailblaze Power ${runs60 === 1 ? "run" : "runs"}`
        : runs40 > 0
        ? `${runs40}× 40-Trailblaze Power ${runs40 === 1 ? "run" : "runs"}`
        : "Recharging Trailblaze Power";
    const capacityNote =
      h.current_reserve_stamina > 0
        ? `${baseCap} (+${h.current_reserve_stamina.toLocaleString()} Reserved)`
        : hasRuns
        ? `${baseCap} ready`
        : baseCap;

    primary = {
      label: "Trailblaze Power",
      current: h.current_stamina,
      max: h.max_stamina,
      sub: formatRecoverCountdown(h.stamina_recover_time),
      pct: h.max_stamina > 0 ? Math.min(100, Math.round((h.current_stamina / h.max_stamina) * 100)) : 0,
      capacityNote,
      subMetrics: [
        {
          label: h.stamina_recover_time > 0 ? "Full at" : "Power cap",
          value: formatFullAtClock(h.stamina_recover_time),
          tone: h.stamina_recover_time <= 0 ? "warning" : undefined,
        },
        {
          label: "Reserved Power",
          value: `${h.current_reserve_stamina.toLocaleString()} / 2,400`,
          tone: h.current_reserve_stamina > 0 ? "accent" : undefined,
        },
      ],
    };

    const trainDone = h.max_train_score > 0 && h.current_train_score >= h.max_train_score;
    const assignFull = h.total_expedition_num > 0 && h.accepted_epedition_num >= h.total_expedition_num;
    const rogueDone = h.max_rogue_score > 0 && h.current_rogue_score >= h.max_rogue_score;

    secondary.push(
      {
        label: "Daily Training",
        value: `${h.current_train_score} / ${h.max_train_score}`,
        sub: trainDone ? "Completed today" : "In progress",
        pct: h.max_train_score > 0 ? Math.min(100, Math.round((h.current_train_score / h.max_train_score) * 100)) : 0,
        status: trainDone ? "done" : h.current_train_score > 0 ? "partial" : "idle",
      },
      {
        label: "Assignments",
        value: `${h.accepted_epedition_num} / ${h.total_expedition_num}`,
        sub: "Active dispatches",
        pct: h.total_expedition_num > 0 ? Math.min(100, Math.round((h.accepted_epedition_num / h.total_expedition_num) * 100)) : 0,
        status: assignFull ? "done" : h.accepted_epedition_num > 0 ? "partial" : "idle",
      },
      {
        label: "Simulated / Divergent",
        value: `${h.current_rogue_score} / ${h.max_rogue_score}`,
        sub: "Weekly points",
        pct: h.max_rogue_score > 0 ? Math.min(100, Math.round((h.current_rogue_score / h.max_rogue_score) * 100)) : 0,
        status: rogueDone ? "done" : h.current_rogue_score > 0 ? "partial" : "idle",
      }
    );

    if (hoyolabCheckin?.connected && hoyolabCheckin.star_rail) {
      const ci = hoyolabCheckin.star_rail;
      secondary.push({
        label: "HoYoLAB Check-in",
        value: ci.signed ? "Signed in" : "Pending",
        sub:
          ci.total_days > 0
            ? `${ci.total_days} ${ci.total_days === 1 ? "day" : "days"} this month`
            : "Monthly web rewards",
        status: ci.signed ? "done" : "idle",
        actionLabel:
          !ci.signed && onClaimHoyolabCheckin
            ? claimingCheckin
              ? "Claiming..."
              : "Claim"
            : undefined,
        onAction:
          !ci.signed && onClaimHoyolabCheckin
            ? async () => {
                setClaimingCheckin(true);
                try {
                  await onClaimHoyolabCheckin("StarRail");
                } finally {
                  setClaimingCheckin(false);
                }
              }
            : undefined,
      });
    }
  } else if (gameId === "ZenlessZoneZero" && notes?.zzz) {
    const z = notes.zzz;
    const scratchDone = z.card_sign === "CardSignDone";
    const storeOpen = z.vhs_sale_state === "SaleStateDoing" || z.vhs_sale_state === "SaleStateDone";
    const runs60 = Math.floor(z.energy_current / 60);
    const runs20 = Math.floor(z.energy_current / 20);
    const capacityNote =
      runs60 > 0
        ? `${runs60}× 60-Battery Charge ${runs60 === 1 ? "run" : "runs"} ready`
        : runs20 > 0
        ? `${runs20}× 20-Battery Charge ${runs20 === 1 ? "run" : "runs"} ready`
        : "Recharging Battery Charge";

    primary = {
      label: "Battery Charge",
      current: z.energy_current,
      max: z.energy_max,
      sub: formatRecoverCountdown(z.energy_restore_sec),
      pct: z.energy_max > 0 ? Math.min(100, Math.round((z.energy_current / z.energy_max) * 100)) : 0,
      capacityNote,
      subMetrics: [
        {
          label: z.energy_restore_sec > 0 ? "Full at" : "Battery cap",
          value: formatFullAtClock(z.energy_restore_sec),
          tone: z.energy_restore_sec <= 0 ? "warning" : undefined,
        },
        {
          label: "Video Store",
          value: storeOpen ? "Open for business" : "Closed",
          tone: storeOpen ? "success" : undefined,
        },
      ],
    };

    const engDone = z.vitality_max > 0 && z.vitality_current >= z.vitality_max;
    const bountyDone = z.bounty_total > 0 && z.bounty_num >= z.bounty_total;

    secondary.push(
      {
        label: "Daily Engagement",
        value: `${z.vitality_current} / ${z.vitality_max}`,
        sub: engDone ? "Completed today" : "In progress",
        pct: z.vitality_max > 0 ? Math.min(100, Math.round((z.vitality_current / z.vitality_max) * 100)) : 0,
        status: engDone ? "done" : z.vitality_current > 0 ? "partial" : "idle",
      },
      {
        label: "Scratch Card & Store",
        value: scratchDone ? "Scratched" : "Pending",
        sub: storeOpen ? "Video Store active" : "Video Store closed",
        status: scratchDone && storeOpen ? "done" : scratchDone || storeOpen ? "partial" : "idle",
      },
      {
        label: "Bounty Commissions",
        value: `${z.bounty_num} / ${z.bounty_total}`,
        sub: "Weekly Hollow Zero",
        pct: z.bounty_total > 0 ? Math.min(100, Math.round((z.bounty_num / z.bounty_total) * 100)) : 0,
        status: bountyDone ? "done" : z.bounty_num > 0 ? "partial" : "idle",
      }
    );

    if (hoyolabCheckin?.connected && hoyolabCheckin.zzz) {
      const ci = hoyolabCheckin.zzz;
      secondary.push({
        label: "HoYoLAB Check-in",
        value: ci.signed ? "Signed in" : "Pending",
        sub:
          ci.total_days > 0
            ? `${ci.total_days} ${ci.total_days === 1 ? "day" : "days"} this month`
            : "Monthly web rewards",
        status: ci.signed ? "done" : "idle",
        actionLabel:
          !ci.signed && onClaimHoyolabCheckin
            ? claimingCheckin
              ? "Claiming..."
              : "Claim"
            : undefined,
        onAction:
          !ci.signed && onClaimHoyolabCheckin
            ? async () => {
                setClaimingCheckin(true);
                try {
                  await onClaimHoyolabCheckin("ZenlessZoneZero");
                } finally {
                  setClaimingCheckin(false);
                }
              }
            : undefined,
      });
    }
  }

  if (!primary) return null;

  return (
    <section className={hideHeader ? "mt-3.5" : "mt-5"}>
      {!hideHeader && (
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">
            HoYoLAB Real-Time Notes
          </span>
          <motion.button
            type="button"
            whileTap={enableAnimations ? { scale: 0.97 } : undefined}
            disabled={loading}
            onClick={onRefresh}
            className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            {loading ? (
              <PixelLoader variant="verifying" size={12} />
            ) : (
              <RefreshCw className="h-2.5 w-2.5" />
            )}
            <span>{loading ? "Syncing..." : "Refresh"}</span>
          </motion.button>
        </div>
      )}

      {/* Flagship editorial telemetry card: atmospheric accent tint + 2-column hairline split */}
      <div className="surface-card-lifted relative overflow-hidden rounded-2xl border border-white/[0.07]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(440px 210px at 14% 26%, color-mix(in srgb, ${accent} 10%, transparent), transparent 74%)`,
          }}
        />

        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]">
          {/* Left Stamina / Energy Hero */}
          <div className="relative overflow-hidden lg:col-span-5 flex flex-col justify-between px-5 py-4">
            {showDitherTextures && (
              <ProfileDitherOverlay
                className="right-0 top-[34px] h-[42px] w-40 max-w-[44%] opacity-[0.24]"
                style={{
                  maskImage: CORNER_DITHER_TR_MASK,
                  WebkitMaskImage: CORNER_DITHER_TR_MASK,
                  backgroundPosition: hashProfileDitherOffset(`notes:${gameId}`),
                }}
              />
            )}

            <div className="relative z-10">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
                  <GameEnergyIcon
                    gameId={gameId}
                    className="h-4 w-4 shrink-0"
                    style={{ color: accent }}
                  />
                  <span>{primary.label}</span>
                </span>
                <span
                  className={cn(
                    "tabular-nums-ui text-[11.5px] font-medium shrink-0",
                    primary.sub === "Full"
                      ? "text-[var(--tone-warning)]"
                      : "text-[var(--text-subtle)]"
                  )}
                >
                  {primary.sub}
                </span>
              </div>

              <div className="font-display tabular-nums-ui mt-2 flex items-baseline gap-1.5">
                <span className="text-[26px] font-semibold leading-none tracking-[-0.025em] text-[var(--text-primary)]">
                  {primary.current}
                </span>
                <span className="text-[13.5px] font-medium leading-none text-[var(--text-subtle)]">
                  / {primary.max}
                </span>
              </div>

              {/* Matte dithered liquid stamina gauge (reverts to solid bar when toggled off in Appearance) */}
              <DotMatrixBar
                percent={primary.pct}
                color={accent}
                size="sm"
                mode="liquid"
                ticks={[25, 50, 75]}
                className="mt-3"
                ariaLabel={`${primary.label} ${primary.current} of ${primary.max}`}
              />

              {/* Crisp 2-column hairline telemetry strip filling the left stage cleanly */}
              {primary.subMetrics && primary.subMetrics.length > 0 && (
                <div className="mt-3.5 grid grid-cols-2 divide-x divide-white/[0.06] border-y border-white/[0.05] py-2.5">
                  {primary.subMetrics.map((m, idx) => (
                    <div
                      key={m.label}
                      className={cn(
                        "min-w-0",
                        idx === 0 ? "pr-3" : "pl-3.5"
                      )}
                    >
                      <div className="text-[10.5px] font-medium leading-none text-[var(--text-subtle)] truncate">
                        {m.label}
                      </div>
                      <div
                        className={cn(
                          "tabular-nums-ui mt-1.5 text-[12.5px] font-medium leading-tight truncate",
                          m.tone === "success"
                            ? "text-[var(--tone-success)]"
                            : m.tone === "warning"
                            ? "text-[var(--tone-warning)]"
                            : m.tone !== "accent" && "text-[var(--text-primary)]"
                        )}
                        style={m.tone === "accent" ? { color: accent } : undefined}
                      >
                        {m.value}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Clean bottom whisper: active bot target + ready runs / overflow reserve */}
            <div className="relative z-10 mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px]">
              {activeTarget ? (
                onOpenConfig ? (
                  <button
                    type="button"
                    onClick={onOpenConfig}
                    title={`Active target: ${activeTarget} (open Config)`}
                    className="btn-press group inline-flex items-center gap-1 min-w-0 max-w-full text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                  >
                    <span className="text-[var(--text-subtle)] shrink-0">Target:</span>
                    <span className="truncate font-medium text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]">
                      {activeTarget}
                    </span>
                    <ChevronRight className="h-3 w-3 shrink-0 text-[var(--text-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]" />
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 min-w-0 max-w-full text-[var(--text-muted)]">
                    <span className="text-[var(--text-subtle)] shrink-0">Target:</span>
                    <span className="truncate font-medium text-[var(--text-secondary)]">
                      {activeTarget}
                    </span>
                  </span>
                )
              ) : null}

              <span className="tabular-nums-ui text-[var(--text-subtle)] shrink-0">
                {primary.capacityNote}
              </span>
            </div>
          </div>

          {/* Right Live Checklist — hairline-divided rows with slim progress tracks */}
          <div className="lg:col-span-7 flex flex-col justify-center divide-y divide-white/[0.05]">
            {secondary.map((tile) => {
              const hasInlineAction = Boolean(tile.actionLabel && tile.onAction);
              return (
                <div
                  key={tile.label}
                  className="flex items-center justify-between gap-3 px-5 py-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "h-1.5 w-1.5 shrink-0 rounded-full",
                        tile.status === "done"
                          ? "bg-[var(--tone-success)]"
                          : tile.status === "partial"
                          ? "bg-[var(--tone-warning)]/85"
                          : "bg-white/[0.22]"
                      )}
                    />
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-medium leading-tight text-[var(--text-primary)]">
                        {tile.label}
                      </div>
                      <div className="mt-0.5 text-[11px] leading-tight text-[var(--text-subtle)] truncate">
                        {tile.sub}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {tile.pct !== undefined && (
                      <div
                        aria-hidden="true"
                        className="hidden sm:block h-[3px] w-16 overflow-hidden rounded-full bg-white/[0.07]"
                      >
                        <div
                          className="h-full rounded-full transition-[width] duration-300 ease-[var(--ease-out)]"
                          style={{
                            width: `${Math.max(0, Math.min(100, tile.pct))}%`,
                            backgroundColor:
                              tile.status === "done"
                                ? "var(--tone-success)"
                                : accent,
                          }}
                        />
                      </div>
                    )}

                    {hasInlineAction ? (
                      <button
                        type="button"
                        disabled={claimingCheckin}
                        onClick={tile.onAction}
                        className="btn-press inline-flex h-6 min-w-[60px] items-center justify-center rounded-md border border-white/[0.08] bg-[var(--bg-elevated)] px-2.5 text-[11px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-45"
                      >
                        {tile.actionLabel}
                      </button>
                    ) : (
                      <span
                        className={cn(
                          "tabular-nums-ui text-[12.5px] font-medium min-w-[78px] text-right",
                          tile.status === "done"
                            ? "text-[var(--tone-success)]"
                            : tile.status === "partial"
                            ? "text-[var(--text-primary)]"
                            : "text-[var(--text-muted)]"
                        )}
                      >
                        {tile.value}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ===========================
   PER-GAME ENDGAME & RESETS STRIP
=========================== */

function formatEndgameCountdown(endTimeSec: number): {
  label: string;
  urgent: boolean;
} {
  if (!endTimeSec || endTimeSec <= 0) return { label: "—", urgent: false };
  const diff = endTimeSec - Math.floor(Date.now() / 1000);
  if (diff <= 0) return { label: "Resetting", urgent: true };
  const d = Math.floor(diff / 86400);
  const h = Math.floor((diff % 86400) / 3600);
  const m = Math.floor((diff % 3600) / 60);
  if (d > 0) return { label: `Resets in ${d}d ${h}h`, urgent: d < 2 };
  if (h > 0) return { label: `Resets in ${h}h ${m}m`, urgent: true };
  return { label: `Resets in ${m}m`, urgent: true };
}

export function GameEndgameStrip({
  gameId,
  modes,
}: {
  gameId: GameId;
  modes: EndgameModeEntry[];
}) {
  const { showDitherTextures } = useVisualPrefs();
  const filtered = modes.filter((m) => m.game === gameId);
  if (filtered.length === 0) return null;
  const accent = GAMES[gameId].accent;

  return (
    <div className="surface-strip relative mt-3 rounded-[10px] overflow-hidden grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-hairline)]">
      {showDitherTextures && (
        <div
          aria-hidden="true"
          className="chrome-dither pointer-events-none absolute right-0 top-0 h-20 w-44 max-w-[58%] opacity-[0.26]"
          style={{
            maskImage: HOYO_DITHER_TR_MASK,
            WebkitMaskImage: HOYO_DITHER_TR_MASK,
            backgroundPosition: hashHoyolabDitherOffset(`endgame-strip:${gameId}`),
          }}
        />
      )}
      {filtered.map((mode) => {
        const pct =
          mode.max_progress > 0
            ? Math.min(100, Math.round((mode.progress / mode.max_progress) * 100))
            : 0;
        const reset = formatEndgameCountdown(mode.end_time);
        const isSparse = !mode.cleared && mode.progress <= 0;
        return (
          <div
            key={mode.id}
            className="relative overflow-hidden px-3.5 py-2.5 flex flex-col justify-between gap-2"
          >
            {showDitherTextures && isSparse && (
              <div
                aria-hidden="true"
                className="chrome-dither pointer-events-none absolute right-0 bottom-0 h-16 w-32 max-w-[75%] opacity-[0.28]"
                style={{
                  maskImage: HOYO_DITHER_BR_MASK,
                  WebkitMaskImage: HOYO_DITHER_BR_MASK,
                  backgroundPosition: hashHoyolabDitherOffset(`endgame-cell:${mode.id}`),
                }}
              />
            )}
            <div className="relative z-10 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-[var(--text-primary)] truncate">
                  {mode.name}
                </div>
                <div className="text-[10.5px] text-[var(--text-subtle)] truncate">
                  {mode.detail}
                </div>
              </div>
              <span
                className={cn(
                  "tabular-nums-ui shrink-0 text-[12px] font-semibold",
                  mode.cleared ? "text-[var(--tone-success)]" : "text-[var(--text-primary)]"
                )}
              >
                {mode.progress_label}
              </span>
            </div>

            <div className="relative z-10 space-y-1">
              <DotMatrixBar
                percent={pct}
                color={mode.cleared ? "var(--tone-success)" : accent}
                size="xs"
                ariaLabel={`${mode.name} ${mode.progress_label}`}
              />
              <div
                className={cn(
                  "tabular-nums-ui text-[10.5px]",
                  !mode.cleared && reset.urgent
                    ? "text-[var(--tone-warning)]"
                    : "text-[var(--text-subtle)]"
                )}
              >
                {reset.label}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ===========================
   HOYOLAB SETTINGS CONNECT CARD
=========================== */

export function HoyolabConnectCard({
  status,
  syncing,
  onConnect,
  onSelectAccount,
  onDisconnect,
  onRefreshNotes,
}: {
  status: HoyolabStatus | null;
  syncing: boolean;
  onConnect: (cookie: string) => Promise<void>;
  onSelectAccount: (game: GameId, uid: string) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onRefreshNotes: () => void;
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const [switchingGame, setSwitchingGame] = useState<GameId | null>(null);

  const handleSwitchAccount = async (
    gameId: GameId,
    nextUid: string,
    currentUid: string
  ) => {
    if (!nextUid || nextUid === currentUid || switchingGame === gameId) return;
    setSwitchingGame(gameId);
    try {
      await onSelectAccount(gameId, nextUid);
    } finally {
      setSwitchingGame((prev) => (prev === gameId ? null : prev));
    }
  };

  const gameRows = status?.connected
    ? (["GenshinImpact", "StarRail", "ZenlessZoneZero"] as const)
        .map((gameId) => {
          const accounts = status.accounts.filter((a) => a.game === gameId);
          if (accounts.length === 0) return null;
          const selectedUid = status.selected_uids?.[gameId] ?? accounts[0].uid;
          const activeAccount =
            accounts.find((a) => a.uid === selectedUid) ?? accounts[0];
          return { gameId, accounts, activeAccount };
        })
        .filter((row): row is NonNullable<typeof row> => row !== null)
    : [];

  return (
    <section className="surface-card relative rounded-xl border border-white/[0.07] overflow-hidden">
      {showDitherTextures && (
        <div
          aria-hidden="true"
          className={cn(
            "chrome-dither pointer-events-none absolute right-0 top-0 h-28 w-56 max-w-[65%]",
            status?.connected ? "opacity-25" : "opacity-[0.32]"
          )}
          style={{
            maskImage: HOYO_DITHER_TR_MASK,
            WebkitMaskImage: HOYO_DITHER_TR_MASK,
            backgroundPosition: "36px 20px",
          }}
        />
      )}
      <div
        className={cn(
          "relative z-10 flex items-center justify-between gap-4 border-b border-white/[0.07] px-5 py-3.5",
          showDitherTextures && "surface-dot-grid"
        )}
      >
        <div className="relative z-10">
          <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
            HoYoLAB Real-Time Notes
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Show live Original Resin, Trailblaze Power, Battery Charge, and daily commission progress.
          </p>
        </div>
        {status?.connected && (
          <ConnectedStatusIndicator className="relative z-10" />
        )}
      </div>

      {status?.connected ? (
        <div className="relative z-10 p-5">
          {gameRows.length > 0 ? (
            <div className="space-y-2">
              {gameRows.map(({ gameId, accounts, activeAccount }) => {
                const gameMeta = GAMES[gameId];
                const serverLabel = formatShortServerName(
                  activeAccount.region_name || activeAccount.region
                );
                const quietMeta = [
                  activeAccount.level > 0 ? `Lv. ${activeAccount.level}` : "",
                  serverLabel,
                ]
                  .filter(Boolean)
                  .join(" · ");

                const accountOptions: SelectOption[] =
                  accounts.length > 1
                    ? accounts.map((acc) => {
                        const accServer = formatShortServerName(
                          acc.region_name || acc.region
                        );
                        const accLevel = acc.level > 0 ? `Lv. ${acc.level}` : "";
                        const accName = acc.nickname || gameMeta.shortName;
                        return {
                          value: acc.uid,
                          label: [accServer, accLevel, accName]
                            .filter(Boolean)
                            .join(" · "),
                          sublabel: `UID ${formatMaskedUid(acc.uid)}`,
                        };
                      })
                    : [];

                return (
                  <div
                    key={gameId}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 min-h-[52px] rounded-lg bg-[var(--bg-canvas)]/45 px-3.5 py-2.5"
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: gameMeta.accent }}
                      />
                      <span className="text-[12.5px] font-medium leading-none text-[var(--text-primary)] shrink-0">
                        {gameMeta.name}
                      </span>
                      <span
                        aria-hidden="true"
                        className="text-[11px] leading-none text-[var(--text-subtle)] select-none"
                      >
                        ·
                      </span>
                      <span className="text-[12.5px] leading-none text-[var(--text-secondary)] truncate">
                        {activeAccount.nickname || gameMeta.shortName}
                      </span>
                      <MaskedUid
                        uid={activeAccount.uid}
                        prefix="UID"
                        copyLabel={`${gameMeta.shortName} UID`}
                      />
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {accounts.length > 1 ? (
                        <>
                          {switchingGame === gameId && (
                            <PixelLoader variant="configuring" size={12} />
                          )}
                          <HalcyonSelect
                            value={activeAccount.uid}
                            options={accountOptions}
                            searchable={false}
                            onChange={(nextUid) =>
                              void handleSwitchAccount(
                                gameId,
                                nextUid,
                                activeAccount.uid
                              )
                            }
                            className="w-[216px] sm:w-[232px]"
                          />
                        </>
                      ) : (
                        quietMeta && (
                          <span className="tabular-nums-ui text-[11.5px] leading-none text-[var(--text-muted)]">
                            {quietMeta}
                          </span>
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="m-0 text-[12px] text-[var(--text-muted)]">
              No linked game profiles found on this HoYoLAB account yet.
            </p>
          )}

          <AccountCardActionFooter className="pt-3.5">
            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.97 } : undefined}
              disabled={syncing || switchingGame !== null}
              onClick={onRefreshNotes}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              {syncing ? (
                <PixelLoader variant="verifying" size={13} />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              <span>{syncing ? "Syncing..." : "Sync notes now"}</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.97 } : undefined}
              onClick={onDisconnect}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 text-[12px] text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-hover)]"
            >
              <Unlink className="h-3 w-3" />
              <span>Disconnect</span>
            </motion.button>
          </AccountCardActionFooter>
        </div>
      ) : (
        <div className="relative z-10">
          <BrowserAccountConnectFlow
            provider="hoyolab"
            serviceName="HoYoLAB"
            accent={GAMES.GenshinImpact.accent}
            siteUrl="https://www.hoyolab.com/home"
            siteLabel="hoyolab.com"
            waitingHint="Sign in inside the HoYoLAB window — Halcyon will detect your account and close it automatically."
            step1Hint="Make sure Real-Time Notes is enabled inside Battle Chronicle."
            manualMode="network"
            devtoolsDomain="hoyolab.com"
            devtoolsTarget="Cookie"
            manualPlaceholder="Paste HoYoLAB cookie, Request Headers, or Copy as cURL"
            manualAriaLabel="HoYoLAB cookie"
            emptyErrorText="Paste your HoYoLAB cookie first"
            onConnect={onConnect}
          />
        </div>
      )}
    </section>
  );
}

/* ===========================
   SKPORT / ENDFIELD CONNECT CARD
=========================== */

export function SkportConnectCard({
  status,
  syncing,
  onConnect,
  onSelectAccount,
  onDisconnect,
  onRefreshNotes,
  onClaimAttendance,
}: {
  status: EndfieldStatus | null;
  syncing: boolean;
  onConnect: (token: string) => Promise<void>;
  onSelectAccount: (roleId: string) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onRefreshNotes: () => void;
  onClaimAttendance: () => Promise<void>;
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const [claiming, setClaiming] = useState(false);
  const [switchingRole, setSwitchingRole] = useState(false);
  const endfieldMeta = GAMES.Endfield;

  const selectedRoleId =
    status?.selected_role_id ?? status?.accounts[0]?.role_id ?? "";
  const activeAccount =
    status?.accounts.find((a) => a.role_id === selectedRoleId) ??
    status?.accounts[0] ??
    null;

  const accountOptions: SelectOption[] =
    status?.connected && status.accounts.length > 1
      ? status.accounts.map((acc) => {
          const serverLabel = formatShortServerName(acc.server_name);
          const levelPart = acc.level > 0 ? `Lv. ${acc.level}` : "";
          const namePart = acc.nickname || "Endministrator";
          return {
            value: acc.role_id,
            label: [serverLabel, levelPart, namePart].filter(Boolean).join(" · "),
            sublabel: `UID ${formatMaskedUid(acc.role_id)}`,
          };
        })
      : [];

  const handleSwitchRole = async (nextRoleId: string) => {
    if (!activeAccount || !nextRoleId || nextRoleId === activeAccount.role_id || switchingRole) {
      return;
    }
    setSwitchingRole(true);
    try {
      await onSelectAccount(nextRoleId);
    } finally {
      setSwitchingRole(false);
    }
  };

  const handleClaim = async () => {
    setClaiming(true);
    try {
      await onClaimAttendance();
    } finally {
      setClaiming(false);
    }
  };

  const quietMeta = activeAccount
    ? [
        activeAccount.level > 0 ? `Lv. ${activeAccount.level}` : "",
        formatShortServerName(activeAccount.server_name),
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <section className="surface-card relative rounded-xl border border-white/[0.07] overflow-hidden">
      {showDitherTextures && (
        <div
          aria-hidden="true"
          className={cn(
            "chrome-dither pointer-events-none absolute right-0 top-0 h-28 w-56 max-w-[65%]",
            status?.connected ? "opacity-25" : "opacity-[0.32]"
          )}
          style={{
            maskImage: HOYO_DITHER_TR_MASK,
            WebkitMaskImage: HOYO_DITHER_TR_MASK,
            backgroundPosition: "148px 84px",
          }}
        />
      )}
      <div
        className={cn(
          "relative z-10 flex items-center justify-between gap-4 border-b border-white/[0.07] px-5 py-3.5",
          showDitherTextures && "surface-dot-grid"
        )}
      >
        <div className="relative z-10">
          <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
            SKPort Real-Time Notes (Endfield)
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Show live Sanity, Daily Activity, Protocol Pass, and claim daily SKPort check-in rewards.
          </p>
        </div>
        {status?.connected && (
          <ConnectedStatusIndicator className="relative z-10" />
        )}
      </div>

      {status?.connected ? (
        <div className="relative z-10 p-5">
          {activeAccount ? (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 min-h-[52px] rounded-lg bg-[var(--bg-canvas)]/45 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: endfieldMeta.accent }}
                />
                <span className="text-[13px] font-medium leading-none text-[var(--text-primary)] truncate">
                  {activeAccount.nickname || "Endministrator"}
                </span>
                <MaskedUid
                  uid={activeAccount.role_id}
                  prefix="UID"
                  copyLabel="Endfield UID"
                />
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {status.accounts.length > 1 ? (
                  <>
                    {switchingRole && (
                      <PixelLoader variant="configuring" size={12} />
                    )}
                    <HalcyonSelect
                      value={activeAccount.role_id}
                      options={accountOptions}
                      searchable={false}
                      onChange={(nextRoleId) => void handleSwitchRole(nextRoleId)}
                      className="w-[216px] sm:w-[232px]"
                    />
                  </>
                ) : (
                  quietMeta && (
                    <span className="tabular-nums-ui text-[11.5px] leading-none text-[var(--text-muted)]">
                      {quietMeta}
                    </span>
                  )
                )}
              </div>
            </div>
          ) : (
            <p className="m-0 text-[12px] text-[var(--text-muted)]">
              No bound Endfield character profiles found on this SKPort account yet.
            </p>
          )}

          <AccountCardActionFooter className="pt-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <motion.button
                type="button"
                whileTap={enableAnimations ? { scale: 0.97 } : undefined}
                disabled={syncing || switchingRole}
                onClick={onRefreshNotes}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                {syncing ? (
                  <PixelLoader variant="verifying" size={13} />
                ) : (
                  <RefreshCw className="h-3 w-3" />
                )}
                <span>{syncing ? "Syncing..." : "Sync notes now"}</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={enableAnimations ? { scale: 0.97 } : undefined}
                disabled={claiming || switchingRole}
                onClick={handleClaim}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                {claiming ? (
                  <PixelLoader variant="configuring" size={13} color={endfieldMeta.accent} />
                ) : (
                  <CheckCircle2 className="h-3 w-3" style={{ color: endfieldMeta.accent }} />
                )}
                <span>{claiming ? "Claiming..." : "Claim daily check-in"}</span>
              </motion.button>
            </div>

            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.97 } : undefined}
              onClick={onDisconnect}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 text-[12px] text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-hover)]"
            >
              <Unlink className="h-3 w-3" />
              <span>Disconnect</span>
            </motion.button>
          </AccountCardActionFooter>
        </div>
      ) : (
        <div className="relative z-10">
          <BrowserAccountConnectFlow
            provider="skport"
            serviceName="SKPort"
            accent={endfieldMeta.accent}
            siteUrl="https://www.skport.com/"
            siteLabel="www.skport.com"
            waitingHint="Sign in with your Gryphline account inside the SKPort window — Halcyon will finish connecting automatically."
            step1Hint="Sign in with your Gryphline account bound to Arknights: Endfield."
            manualMode="cookies"
            devtoolsDomain="skport.com"
            devtoolsTarget="ACCOUNT_TOKEN"
            manualPlaceholder="Paste ACCOUNT_TOKEN, Cookie header, or Copy as cURL"
            manualAriaLabel="SKPort token"
            emptyErrorText="Paste your SKPort ACCOUNT_TOKEN or Cookie string first"
            onConnect={onConnect}
          />
        </div>
      )}
    </section>
  );
}

/* ===========================
   BLABLALINK / NIKKE CONNECT CARD
=========================== */

export function BlablalinkConnectCard({
  status,
  syncing,
  onConnect,
  onDisconnect,
  onRefreshNotes,
}: {
  status: NikkeStatus | null;
  syncing: boolean;
  onConnect: (cookie: string) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onRefreshNotes: () => void;
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const nikkeMeta = GAMES.Nikke;

  const quietMeta = status?.account
    ? [
        status.account.commander_level > 0
          ? `Lv. ${status.account.commander_level}`
          : "",
        formatShortServerName(status.account.server_name),
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <section className="surface-card relative rounded-xl border border-white/[0.07] overflow-hidden">
      {showDitherTextures && (
        <div
          aria-hidden="true"
          className={cn(
            "chrome-dither pointer-events-none absolute right-0 top-0 h-28 w-56 max-w-[65%]",
            status?.connected ? "opacity-25" : "opacity-[0.32]"
          )}
          style={{
            maskImage: HOYO_DITHER_TR_MASK,
            WebkitMaskImage: HOYO_DITHER_TR_MASK,
            backgroundPosition: "88px 168px",
          }}
        />
      )}
      <div
        className={cn(
          "relative z-10 flex items-center justify-between gap-4 border-b border-white/[0.07] px-5 py-3.5",
          showDitherTextures && "surface-dot-grid"
        )}
      >
        <div className="relative z-10">
          <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
            BlaBlaLink / ShiftyPad (NIKKE)
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Show live Outpost Defense level, Synchro Device, Campaign progress, and Nikke roster count.
          </p>
        </div>
        {status?.connected && (
          <ConnectedStatusIndicator className="relative z-10" />
        )}
      </div>

      {status?.connected && status.account ? (
        <div className="relative z-10 p-5">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 min-h-[52px] rounded-lg bg-[var(--bg-canvas)]/45 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: nikkeMeta.accent }}
              />
              <span className="text-[13px] font-medium leading-none text-[var(--text-primary)] truncate">
                {status.account.nickname || "Commander"}
              </span>
              {status.account.game_uid && (
                <MaskedUid
                  uid={status.account.game_uid}
                  prefix="UID"
                  copyLabel="NIKKE UID"
                />
              )}
            </div>
            {quietMeta && (
              <span className="tabular-nums-ui text-[11.5px] leading-none text-[var(--text-muted)] shrink-0">
                {quietMeta}
              </span>
            )}
          </div>

          <AccountCardActionFooter className="pt-3.5">
            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.97 } : undefined}
              disabled={syncing}
              onClick={onRefreshNotes}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              {syncing ? (
                <PixelLoader variant="verifying" size={13} />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              <span>{syncing ? "Syncing..." : "Sync profile now"}</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.97 } : undefined}
              onClick={onDisconnect}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 text-[12px] text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-hover)]"
            >
              <Unlink className="h-3 w-3" />
              <span>Disconnect</span>
            </motion.button>
          </AccountCardActionFooter>
        </div>
      ) : (
        <div className="relative z-10">
          <BrowserAccountConnectFlow
            provider="blablalink"
            serviceName="BlaBlaLink"
            accent={nikkeMeta.accent}
            siteUrl="https://www.blablalink.com/"
            siteLabel="blablalink.com"
            waitingHint="Sign in with your Level Infinite Pass and open ShiftyPad once — Halcyon will connect automatically."
            step1Hint="Sign in with your Level Infinite Pass and open ShiftyPad once so your NIKKE account is bound."
            manualMode="network"
            devtoolsDomain="api.blablalink.com"
            devtoolsTarget="Cookie"
            manualPlaceholder="Paste BlaBlaLink cookie, Request Headers, or Copy as cURL"
            manualAriaLabel="BlaBlaLink cookie"
            emptyErrorText="Paste your BlaBlaLink cookie first"
            onConnect={onConnect}
          />
        </div>
      )}
    </section>
  );
}
