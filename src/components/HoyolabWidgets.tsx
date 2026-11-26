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
import type { HoyolabNotesResponse, HoyolabStatus } from "../lib/tauri";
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
}: {
  gameId: GameId;
  notes: HoyolabNotesResponse | null;
}) {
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
            commDone ? "text-[#82be90]" : "text-[var(--text-muted)]"
          )}
        >
          {commDone && <CheckCircle2 className="h-3 w-3" />}
          {g.finished_task_num}/{g.total_task_num} comm.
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
            dailyDone ? "text-[#82be90]" : "text-[var(--text-muted)]"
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
            engDone ? "text-[#82be90]" : "text-[var(--text-muted)]"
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
  loading,
  onRefresh,
  activeTarget,
  onOpenConfig,
  hideHeader = false,
}: {
  gameId: GameId;
  notes: HoyolabNotesResponse | null;
  loading: boolean;
  onRefresh: () => void;
  activeTarget?: string | null;
  onOpenConfig?: () => void;
  hideHeader?: boolean;
}) {
  if (!notes?.connected) return null;

  const accent = GAMES[gameId].accent;
  let primary: PrimaryStaminaMeta | null = null;
  const secondary: SecondaryNoteTile[] = [];

  if (gameId === "GenshinImpact" && notes.genshin) {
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
  } else if (gameId === "StarRail" && notes.star_rail) {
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
        ? `${baseCap} · +${h.current_reserve_stamina} reserved`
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
  } else if (gameId === "ZenlessZoneZero" && notes.zzz) {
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
            <span className="text-[22px] font-semibold leading-none tracking-[-0.025em] text-[var(--text-primary)]">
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
                      ? "bg-[#82be90]"
                      : tile.status === "partial"
                      ? "bg-[#d6b46a]/85"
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
                {tile.pct !== undefined && (
                  <div className="hidden sm:block h-1.5 w-11 overflow-hidden rounded-full bg-[var(--bg-canvas)]/75">
                    <div
                      className="h-full rounded-full transition-[width] duration-300"
                      style={{
                        width: `${tile.pct}%`,
                        backgroundColor:
                          tile.status === "done"
                            ? "#82be90"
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
                      ? "text-[#82be90]"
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
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] text-[#82be90]">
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
                            <div className="flex items-center gap-2.5 text-[11.5px] text-[var(--text-muted)] shrink-0">
                              <span>Lv. {acc.level}</span>
                              <span className="text-[var(--text-subtle)]">·</span>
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
