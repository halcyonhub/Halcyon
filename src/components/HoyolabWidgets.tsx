import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Link2,
  RefreshCw,
  Unlink,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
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
import { GAMES, cn, type GameId } from "../lib/utils";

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
          <Zap className="h-3 w-3" style={{ color: GAMES.Arknights.accent }} />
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
          <Zap className="h-3 w-3" style={{ color: GAMES.Nikke.accent }} />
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
          <Zap className="h-3 w-3" style={{ color: GAMES.Endfield.accent }} />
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
          <Zap className="h-3 w-3" style={{ color: GAMES.GenshinImpact.accent }} />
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
          <Zap className="h-3 w-3" style={{ color: GAMES.StarRail.accent }} />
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
          <Zap className="h-3 w-3" style={{ color: GAMES.ZenlessZoneZero.accent }} />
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

interface PrimaryStaminaMeta {
  label: string;
  current: number;
  max: number;
  sub: string;
  pct: number;
  capacityNote: string;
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
      ? `${runs18}× 18-sanity ${runs18 === 1 ? "run" : "runs"} ready`
      : runs6 > 0
      ? `${runs6}× 1-7 runs ready`
      : "Recharging sanity";

    primary = {
      label: "Sanity",
      current: a.current_ap,
      max: a.max_ap,
      sub: formatRecoverCountdown(a.ap_recovery_sec),
      pct: a.max_ap > 0 ? Math.min(100, Math.round((a.current_ap / a.max_ap) * 100)) : 0,
      capacityNote,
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
        sub: n.union_name ? `Union: ${n.union_name}` : `UID ${n.game_uid || "Linked"}`,
        status: n.nikke_count > 0 ? "done" : "idle",
      }
    );
  } else if (gameId === "Endfield" && endfieldNotes?.note) {
    const e = endfieldNotes.note;
    const runs40 = Math.floor(e.current_sanity / 40);
    const runs20 = Math.floor(e.current_sanity / 20);
    const capacityNote =
      runs40 > 0
        ? `${runs40}× 40-sanity ${runs40 === 1 ? "run" : "runs"} ready`
        : runs20 > 0
        ? `${runs20}× 20-sanity ${runs20 === 1 ? "run" : "runs"} ready`
        : "Recharging sanity";

    primary = {
      label: "Sanity",
      current: e.current_sanity,
      max: e.max_sanity,
      sub: formatRecoverCountdown(e.sanity_recovery_sec),
      pct: e.max_sanity > 0 ? Math.min(100, Math.round((e.current_sanity / e.max_sanity) * 100)) : 0,
      capacityNote,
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
        ? `${runs40}× 40-resin ${runs40 === 1 ? "run" : "runs"} ready`
        : runs20 > 0
        ? `${runs20}× 20-resin ${runs20 === 1 ? "run" : "runs"} ready`
        : "Recharging resin";

    primary = {
      label: "Original Resin",
      current: g.current_resin,
      max: g.max_resin,
      sub: formatRecoverCountdown(g.resin_recovery_time),
      pct: g.max_resin > 0 ? Math.min(100, Math.round((g.current_resin / g.max_resin) * 100)) : 0,
      capacityNote,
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
        sub: g.transformer_ready ? "Transformer ready" : "Active dispatches",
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
    const baseCap =
      runs60 > 0
        ? `${runs60}× 60-power ${runs60 === 1 ? "run" : "runs"}`
        : runs40 > 0
        ? `${runs40}× 40-power ${runs40 === 1 ? "run" : "runs"}`
        : "Recharging power";
    const capacityNote =
      h.current_reserve_stamina > 0
        ? `${baseCap} (+${h.current_reserve_stamina} reserved)`
        : `${baseCap} ready`;

    primary = {
      label: "Trailblaze Power",
      current: h.current_stamina,
      max: h.max_stamina,
      sub: formatRecoverCountdown(h.stamina_recover_time),
      pct: h.max_stamina > 0 ? Math.min(100, Math.round((h.current_stamina / h.max_stamina) * 100)) : 0,
      capacityNote,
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
        ? `${runs60}× 60-battery ${runs60 === 1 ? "run" : "runs"} ready`
        : runs20 > 0
        ? `${runs20}× 20-battery ${runs20 === 1 ? "run" : "runs"} ready`
        : "Recharging battery";

    primary = {
      label: "Battery Charge",
      current: z.energy_current,
      max: z.energy_max,
      sub: formatRecoverCountdown(z.energy_restore_sec),
      pct: z.energy_max > 0 ? Math.min(100, Math.round((z.energy_current / z.energy_max) * 100)) : 0,
      capacityNote,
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
          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="btn-press inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            <RefreshCw className={cn("h-2.5 w-2.5", loading ? "animate-spin" : "")} />
            <span>{loading ? "Syncing..." : "Refresh"}</span>
          </button>
        </div>
      )}

      {/* Lifted asymmetric container: tight lead stamina meter on left, compact anchored rows on right */}
      <div className="surface-card-lifted rounded-xl overflow-hidden flex flex-col md:flex-row">
        {/* Primary Lead Stamina Meter — tightly grouped, no dead vertical gap */}
        <div className="flex flex-col justify-center px-4 py-3.5 md:w-[46%] md:border-r border-b md:border-b-0 border-[var(--border-hairline)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
              {primary.label}
            </span>
            <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
              {primary.sub}
            </span>
          </div>

          <div className="tabular-nums-ui mt-1 flex items-baseline gap-1.5">
            <span className="text-[24px] font-semibold leading-none tracking-[-0.03em] text-[var(--text-primary)]">
              {primary.current}
            </span>
            <span className="text-[13px] font-medium text-[var(--text-subtle)]">
              / {primary.max}
            </span>
          </div>

          {/* Tactile 7px progress bar with warm recessed track & subtle quartile ticks */}
          <div className="relative mt-2.5 h-[7px] w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]/80 ring-1 ring-inset ring-[var(--border-subtle)]">
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{
                width: `${primary.pct}%`,
                backgroundColor: accent,
                boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.24)",
              }}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-1/4 w-px bg-[var(--bg-notes-card)]/65"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-[var(--bg-notes-card)]/65"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-3/4 w-px bg-[var(--bg-notes-card)]/65"
            />
          </div>

          {/* Compact metadata row: active bot target + quick capacity note */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px]">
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

        {/* Secondary Notes Stack — compact rows with quiet status dots & mini progress pills */}
        <div className="flex-1 divide-y divide-[var(--border-subtle)] flex flex-col justify-center">
          {secondary.map((tile) => (
            <div
              key={tile.label}
              className="flex items-center justify-between gap-3 px-4 py-2"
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
                      : "bg-[var(--text-subtle)]/40"
                  )}
                />
                <div className="min-w-0">
                  <div className="text-[12px] font-medium leading-tight text-[var(--text-secondary)]">
                    {tile.label}
                  </div>
                  <div className="mt-0.5 text-[10.5px] leading-tight text-[var(--text-subtle)] truncate">
                    {tile.sub}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                {tile.actionLabel && tile.onAction && (
                  <button
                    type="button"
                    disabled={claimingCheckin}
                    onClick={tile.onAction}
                    className="btn-press rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)] disabled:opacity-45"
                  >
                    {tile.actionLabel}
                  </button>
                )}
                {tile.pct !== undefined && (
                  <div className="hidden sm:block h-1.5 w-11 overflow-hidden rounded-full bg-[var(--bg-canvas)]/75">
                    <div
                      className="h-full rounded-full transition-[width] duration-300"
                      style={{
                        width: `${tile.pct}%`,
                        backgroundColor:
                          tile.status === "done"
                            ? "var(--tone-success)"
                            : tile.status === "partial"
                            ? accent
                            : "transparent",
                        opacity: tile.status === "done" ? 0.9 : 0.72,
                      }}
                    />
                  </div>
                )}
                <span
                  className={cn(
                    "tabular-nums-ui text-[12.5px] font-medium min-w-[54px] text-right",
                    tile.status === "done"
                      ? "text-[var(--tone-success)]"
                      : tile.status === "partial"
                      ? "text-[var(--text-primary)]"
                      : "text-[var(--text-muted)]"
                  )}
                >
                  {tile.value}
                </span>
              </div>
            </div>
          ))}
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
  const filtered = modes.filter((m) => m.game === gameId);
  if (filtered.length === 0) return null;
  const accent = GAMES[gameId].accent;

  return (
    <div className="surface-strip mt-3 rounded-[10px] overflow-hidden grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-hairline)]">
      {filtered.map((mode) => {
        const pct =
          mode.max_progress > 0
            ? Math.min(100, Math.round((mode.progress / mode.max_progress) * 100))
            : 0;
        const reset = formatEndgameCountdown(mode.end_time);
        return (
          <div
            key={mode.id}
            className="px-3.5 py-2.5 flex flex-col justify-between gap-2"
          >
            <div className="flex items-start justify-between gap-2">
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

            <div className="space-y-1">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]/80">
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: mode.cleared ? "var(--tone-success)" : accent,
                  }}
                />
              </div>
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
  const [cookieInput, setCookieInput] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  const handleConnect = async () => {
    const trimmed = cookieInput.trim();
    if (!trimmed) {
      toast.error("Paste your HoYoLAB cookie string first");
      return;
    }
    setConnecting(true);
    try {
      await onConnect(trimmed);
      setCookieInput("");
    } finally {
      setConnecting(false);
    }
  };

  return (
    <section className="surface-card rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] px-5 py-3.5">
        <div>
          <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
            HoYoLAB Real-Time Notes
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Show live Resin, Trailblaze Power, Battery Charge, and daily commission progress.
          </p>
        </div>
        {status?.connected && (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] text-[var(--tone-success)]">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Connected
          </span>
        )}
      </div>

      {status?.connected ? (
        <div className="p-5 space-y-4">
          <div className="text-[11.5px] text-[var(--text-subtle)]">
            Click an account below to choose which server profile Halcyon tracks for each game.
          </div>
          <div className="space-y-3">
            {(["GenshinImpact", "StarRail", "ZenlessZoneZero"] as const).map(
              (gameId) => {
                const gameAccounts = status.accounts.filter(
                  (a) => a.game === gameId
                );
                if (gameAccounts.length === 0) return null;
                const gameMeta = GAMES[gameId];
                const selectedUid =
                  status.selected_uids?.[gameId] ?? gameAccounts[0]?.uid;

                return (
                  <div key={gameId} className="space-y-1.5">
                    <div className="flex items-center gap-2 text-[11.5px] font-medium text-[var(--text-subtle)]">
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: gameMeta.accent }}
                      />
                      <span>{gameMeta.name}</span>
                    </div>
                    <div className="space-y-1.5">
                      {gameAccounts.map((acc) => {
                        const isSelected = acc.uid === selectedUid;
                        return (
                          <button
                            key={`${acc.game}-${acc.uid}`}
                            type="button"
                            onClick={() => {
                              if (!isSelected) {
                                onSelectAccount(gameId, acc.uid);
                              }
                            }}
                            style={
                              isSelected
                                ? { borderColor: `${gameMeta.accent}66` }
                                : undefined
                            }
                            className={cn(
                              "btn-press flex w-full items-center justify-between rounded-lg border px-3.5 py-2.5 text-left text-[12.5px] transition-colors duration-150",
                              isSelected
                                ? "bg-[var(--bg-hover)]/80"
                                : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] opacity-75 hover:opacity-100 hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                            )}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{
                                  backgroundColor: isSelected
                                    ? gameMeta.accent
                                    : "var(--border-strong)",
                                }}
                              />
                              <span className="font-medium text-[var(--text-primary)] truncate">
                                {acc.nickname || gameMeta.shortName}
                              </span>
                              <span className="font-mono-tech text-[11px] text-[var(--text-subtle)]">
                                UID {acc.uid}
                              </span>
                            </div>
                            <div className="tabular-nums-ui flex items-center gap-2.5 text-[11.5px] text-[var(--text-muted)] shrink-0">
                              <span>Lv. {acc.level}</span>
                              <span>{acc.region_name || acc.region}</span>
                              {isSelected && (
                                <span
                                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                                  style={{
                                    color: gameMeta.accent,
                                    backgroundColor: `${gameMeta.accent}18`,
                                  }}
                                >
                                  <CheckCircle2 className="h-2.5 w-2.5" />
                                  Active
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              }
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={syncing}
              onClick={onRefreshNotes}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <RefreshCw className={cn("h-3 w-3", syncing ? "animate-spin" : "")} />
              <span>{syncing ? "Syncing..." : "Sync notes now"}</span>
            </button>

            <button
              type="button"
              onClick={onDisconnect}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 text-[12px] text-[var(--danger-text)] hover:bg-[var(--danger-hover)]"
            >
              <Unlink className="h-3 w-3" />
              <span>Disconnect</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="p-5 space-y-3">
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <input
              type="password"
              value={cookieInput}
              onChange={(e) => setCookieInput(e.target.value)}
              placeholder="Paste HoYoLAB cookie (ltuid_v2=...; ltoken_v2=...;)"
              className="font-mono-tech h-9 flex-1 min-w-[220px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
            />
            <button
              type="button"
              disabled={connecting || !cookieInput.trim()}
              onClick={handleConnect}
              className="btn-press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>{connecting ? "Connecting..." : "Connect"}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setGuideOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <ChevronDown
              className={cn(
                "h-3 w-3 transition-transform duration-150",
                guideOpen ? "" : "-rotate-90"
              )}
            />
            <span>How to get your HoYoLAB cookie (stored locally only)</span>
          </button>

          {guideOpen && (
            <ol className="m-0 list-decimal space-y-1 pl-4 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
              <li>
                Sign in at <span className="font-mono-tech text-[var(--text-secondary)]">hoyolab.com</span> and make sure Real-Time Notes is enabled in Battle Chronicle.
              </li>
              <li>
                Press <span className="font-mono-tech text-[var(--text-secondary)]">F12</span> → Network tab → refresh the page → click any <span className="font-mono-tech text-[var(--text-secondary)]">hoyolab.com</span> request and copy the full <span className="font-mono-tech text-[var(--text-secondary)]">Cookie</span> header (needs <span className="font-mono-tech">ltuid_v2</span> &amp; <span className="font-mono-tech">ltoken_v2</span>).
              </li>
              <li>
                Paste it above. Halcyon saves it locally in <span className="font-mono-tech">%APPDATA%\Halcyon\hoyolab.json</span> and only sends it to HoYoLAB.
              </li>
            </ol>
          )}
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
  const [tokenInput, setTokenInput] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const endfieldMeta = GAMES.Endfield;

  const handleConnect = async () => {
    const trimmed = tokenInput.trim();
    if (!trimmed) {
      toast.error("Paste your SKPort ACCOUNT_TOKEN or Cookie string first");
      return;
    }
    setConnecting(true);
    try {
      await onConnect(trimmed);
      setTokenInput("");
    } finally {
      setConnecting(false);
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

  return (
    <section className="surface-card rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] px-5 py-3.5">
        <div>
          <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
            SKPort Real-Time Notes (Endfield)
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Show live Sanity, Daily Activity, Protocol Pass, and claim daily SKPort check-in rewards.
          </p>
        </div>
        {status?.connected && (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] text-[var(--tone-success)]">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Connected
          </span>
        )}
      </div>

      {status?.connected ? (
        <div className="p-5 space-y-4">
          <div className="text-[11.5px] text-[var(--text-subtle)]">
            Choose which bound Endfield character profile Halcyon tracks via SKPort.
          </div>

          <div className="space-y-1.5">
            {status.accounts.map((acc) => {
              const isSelected =
                acc.role_id === (status.selected_role_id ?? status.accounts[0]?.role_id);
              return (
                <button
                  key={`${acc.role_id}-${acc.server_id}`}
                  type="button"
                  onClick={() => {
                    if (!isSelected) onSelectAccount(acc.role_id);
                  }}
                  style={
                    isSelected
                      ? { borderColor: `${endfieldMeta.accent}66` }
                      : undefined
                  }
                  className={cn(
                    "btn-press flex w-full items-center justify-between rounded-lg border px-3.5 py-2.5 text-left text-[12.5px] transition-colors duration-150",
                    isSelected
                      ? "bg-[var(--bg-hover)]/80"
                      : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] opacity-75 hover:opacity-100 hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                  )}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{
                        backgroundColor: isSelected
                          ? endfieldMeta.accent
                          : "var(--border-strong)",
                      }}
                    />
                    <span className="font-medium text-[var(--text-primary)] truncate">
                      {acc.nickname || "Endministrator"}
                    </span>
                    <span className="font-mono-tech text-[11px] text-[var(--text-subtle)]">
                      UID {acc.role_id}
                    </span>
                  </div>
                  <div className="tabular-nums-ui flex items-center gap-2.5 text-[11.5px] text-[var(--text-muted)] shrink-0">
                    <span>Lv. {acc.level}</span>
                    <span>{acc.server_name}</span>
                    {isSelected && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                        style={{
                          color: endfieldMeta.accent,
                          backgroundColor: `${endfieldMeta.accent}18`,
                        }}
                      >
                        <CheckCircle2 className="h-2.5 w-2.5" />
                        Active
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={syncing}
                onClick={onRefreshNotes}
                className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                <RefreshCw className={cn("h-3 w-3", syncing ? "animate-spin" : "")} />
                <span>{syncing ? "Syncing..." : "Sync notes now"}</span>
              </button>
              <button
                type="button"
                disabled={claiming}
                onClick={handleClaim}
                className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                <CheckCircle2 className="h-3 w-3" style={{ color: endfieldMeta.accent }} />
                <span>{claiming ? "Claiming..." : "Claim daily check-in"}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onDisconnect}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 text-[12px] text-[var(--danger-text)] hover:bg-[var(--danger-hover)]"
            >
              <Unlink className="h-3 w-3" />
              <span>Disconnect</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="p-5 space-y-3">
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <input
              type="password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="Paste SKPort ACCOUNT_TOKEN (or full skport.com Cookie header)"
              className="font-mono-tech h-9 flex-1 min-w-[220px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
            />
            <button
              type="button"
              disabled={connecting || !tokenInput.trim()}
              onClick={handleConnect}
              className="btn-press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>{connecting ? "Connecting..." : "Connect"}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setGuideOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <ChevronDown
              className={cn(
                "h-3 w-3 transition-transform duration-150",
                guideOpen ? "" : "-rotate-90"
              )}
            />
            <span>How to get your SKPort ACCOUNT_TOKEN (stored locally only)</span>
          </button>

          {guideOpen && (
            <ol className="m-0 list-decimal space-y-1 pl-4 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
              <li>
                Sign in at <span className="font-mono-tech text-[var(--text-secondary)]">game.skport.com</span> with your Gryphline account.
              </li>
              <li>
                Press <span className="font-mono-tech text-[var(--text-secondary)]">F12</span> → Application (or Storage) → Cookies → <span className="font-mono-tech text-[var(--text-secondary)]">skport.com</span> → copy the <span className="font-mono-tech text-[var(--text-secondary)]">ACCOUNT_TOKEN</span> value (or copy the full <span className="font-mono-tech">Cookie</span> header from Network).
              </li>
              <li>
                Paste it above. Halcyon exchanges it via Gryphline OAuth, auto-discovers your Endfield role, and stores it locally in <span className="font-mono-tech">%APPDATA%\Halcyon\skport.json</span>.
              </li>
            </ol>
          )}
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
  const [cookieInput, setCookieInput] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const nikkeMeta = GAMES.Nikke;

  const handleConnect = async () => {
    const trimmed = cookieInput.trim();
    if (!trimmed) {
      toast.error("Paste your BlaBlaLink Cookie header first");
      return;
    }
    setConnecting(true);
    try {
      await onConnect(trimmed);
      setCookieInput("");
    } finally {
      setConnecting(false);
    }
  };

  return (
    <section className="surface-card rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] px-5 py-3.5">
        <div>
          <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
            BlaBlaLink / ShiftyPad (NIKKE)
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Show live Outpost Defense level, Synchro Device, Campaign progress, and Nikke roster count.
          </p>
        </div>
        {status?.connected && (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] text-[var(--tone-success)]">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Connected
          </span>
        )}
      </div>

      {status?.connected && status.account ? (
        <div className="p-5 space-y-4">
          <div
            style={{ borderColor: `${nikkeMeta.accent}66` }}
            className="flex w-full items-center justify-between rounded-lg border bg-[var(--bg-hover)]/80 px-3.5 py-2.5 text-[12.5px]"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: nikkeMeta.accent }}
              />
              <span className="font-medium text-[var(--text-primary)] truncate">
                {status.account.nickname || "Commander"}
              </span>
              {status.account.game_uid && (
                <span className="font-mono-tech text-[11px] text-[var(--text-subtle)]">
                  UID {status.account.game_uid}
                </span>
              )}
            </div>
            <div className="tabular-nums-ui flex items-center gap-2.5 text-[11.5px] text-[var(--text-muted)] shrink-0">
              {status.account.commander_level > 0 && (
                <span>Lv. {status.account.commander_level}</span>
              )}
              <span>{status.account.server_name}</span>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                style={{
                  color: nikkeMeta.accent,
                  backgroundColor: `${nikkeMeta.accent}18`,
                }}
              >
                <CheckCircle2 className="h-2.5 w-2.5" />
                Active
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={syncing}
              onClick={onRefreshNotes}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <RefreshCw className={cn("h-3 w-3", syncing ? "animate-spin" : "")} />
              <span>{syncing ? "Syncing..." : "Sync profile now"}</span>
            </button>

            <button
              type="button"
              onClick={onDisconnect}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 text-[12px] text-[var(--danger-text)] hover:bg-[var(--danger-hover)]"
            >
              <Unlink className="h-3 w-3" />
              <span>Disconnect</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="p-5 space-y-3">
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <input
              type="password"
              value={cookieInput}
              onChange={(e) => setCookieInput(e.target.value)}
              placeholder="Paste blablalink.com Cookie header (game_token=...; game_openid=...;)"
              className="font-mono-tech h-9 flex-1 min-w-[220px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
            />
            <button
              type="button"
              disabled={connecting || !cookieInput.trim()}
              onClick={handleConnect}
              className="btn-press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>{connecting ? "Connecting..." : "Connect"}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setGuideOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <ChevronDown
              className={cn(
                "h-3 w-3 transition-transform duration-150",
                guideOpen ? "" : "-rotate-90"
              )}
            />
            <span>How to get your BlaBlaLink cookie (stored locally only)</span>
          </button>

          {guideOpen && (
            <ol className="m-0 list-decimal space-y-1 pl-4 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
              <li>
                Sign in at <span className="font-mono-tech text-[var(--text-secondary)]">blablalink.com</span> with your Level Infinite Pass and open ShiftyPad once so your NIKKE account is bound.
              </li>
              <li>
                Press <span className="font-mono-tech text-[var(--text-secondary)]">F12</span> → Network tab → refresh → click any <span className="font-mono-tech text-[var(--text-secondary)]">api.blablalink.com</span> request and copy the full <span className="font-mono-tech text-[var(--text-secondary)]">Cookie</span> header (includes <span className="font-mono-tech">game_token</span> &amp; <span className="font-mono-tech">game_openid</span>).
              </li>
              <li>
                Paste it above. Halcyon saves it locally in <span className="font-mono-tech">%APPDATA%\Halcyon\blablalink.json</span> and only sends it to BlaBlaLink.
              </li>
            </ol>
          )}
        </div>
      )}
    </section>
  );
}
