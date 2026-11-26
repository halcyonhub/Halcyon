import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  Link2,
  RefreshCw,
  Sparkles,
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
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]">
        <span className="font-mono-tech inline-flex items-center gap-1 text-[var(--text-secondary)]">
          <Zap className="h-3 w-3 text-[#e5b84b]" />
          {g.current_resin}/{g.max_resin}
        </span>
        <span
          className={cn(
            "font-mono-tech inline-flex items-center gap-1",
            commDone ? "text-emerald-500" : "text-[var(--text-muted)]"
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
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]">
        <span className="font-mono-tech inline-flex items-center gap-1 text-[var(--text-secondary)]">
          <Zap className="h-3 w-3 text-[#a78bfa]" />
          {h.current_stamina}/{h.max_stamina}
        </span>
        <span
          className={cn(
            "font-mono-tech inline-flex items-center gap-1",
            dailyDone ? "text-emerald-500" : "text-[var(--text-muted)]"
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
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]">
        <span className="font-mono-tech inline-flex items-center gap-1 text-[var(--text-secondary)]">
          <Zap className="h-3 w-3 text-[#74d680]" />
          {z.energy_current}/{z.energy_max}
        </span>
        <span
          className={cn(
            "font-mono-tech inline-flex items-center gap-1",
            engDone ? "text-emerald-500" : "text-[var(--text-muted)]"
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

export function HoyolabGameBannerStats({
  gameId,
  notes,
  loading,
  onRefresh,
}: {
  gameId: GameId;
  notes: HoyolabNotesResponse | null;
  loading: boolean;
  onRefresh: () => void;
}) {
  if (!notes?.connected) return null;

  const accent = GAMES[gameId].accent;
  const tiles: Array<{ label: string; value: string; sub: string; pct?: number; done?: boolean }> = [];

  if (gameId === "GenshinImpact" && notes.genshin) {
    const g = notes.genshin;
    tiles.push(
      {
        label: "Original Resin",
        value: `${g.current_resin} / ${g.max_resin}`,
        sub: formatRecoverCountdown(g.resin_recovery_time),
        pct: Math.min(100, Math.round((g.current_resin / g.max_resin) * 100)),
      },
      {
        label: "Daily Commissions",
        value: `${g.finished_task_num} / ${g.total_task_num}`,
        sub: g.is_extra_task_reward_received
          ? "Bonus claimed"
          : g.finished_task_num >= g.total_task_num
          ? "Bonus ready at Katheryne"
          : "In progress",
        done: g.finished_task_num >= g.total_task_num && g.is_extra_task_reward_received,
      },
      {
        label: "Expeditions",
        value: `${g.current_expedition_num} / ${g.max_expedition_num}`,
        sub: g.transformer_ready ? "Transformer ready" : "Active dispatches",
      },
      {
        label: "Realm Currency",
        value: `${g.current_home_coin} / ${g.max_home_coin}`,
        sub: "Serenitea Pot",
        pct:
          g.max_home_coin > 0
            ? Math.min(100, Math.round((g.current_home_coin / g.max_home_coin) * 100))
            : undefined,
      }
    );
  } else if (gameId === "StarRail" && notes.star_rail) {
    const h = notes.star_rail;
    tiles.push(
      {
        label: "Trailblaze Power",
        value: `${h.current_stamina} / ${h.max_stamina}`,
        sub:
          h.current_reserve_stamina > 0
            ? `${formatRecoverCountdown(h.stamina_recover_time)} · +${h.current_reserve_stamina} reserved`
            : formatRecoverCountdown(h.stamina_recover_time),
        pct: Math.min(100, Math.round((h.current_stamina / h.max_stamina) * 100)),
      },
      {
        label: "Daily Training",
        value: `${h.current_train_score} / ${h.max_train_score}`,
        sub: h.current_train_score >= h.max_train_score ? "Completed today" : "In progress",
        done: h.current_train_score >= h.max_train_score,
      },
      {
        label: "Assignments",
        value: `${h.accepted_epedition_num} / ${h.total_expedition_num}`,
        sub: "Active dispatches",
      },
      {
        label: "Simulated / Divergent",
        value: `${h.current_rogue_score} / ${h.max_rogue_score}`,
        sub: "Weekly points",
        pct:
          h.max_rogue_score > 0
            ? Math.min(100, Math.round((h.current_rogue_score / h.max_rogue_score) * 100))
            : undefined,
      }
    );
  } else if (gameId === "ZenlessZoneZero" && notes.zzz) {
    const z = notes.zzz;
    const scratchDone = z.card_sign === "CardSignDone";
    const storeOpen = z.vhs_sale_state === "SaleStateDoing" || z.vhs_sale_state === "SaleStateDone";
    tiles.push(
      {
        label: "Battery Charge",
        value: `${z.energy_current} / ${z.energy_max}`,
        sub: formatRecoverCountdown(z.energy_restore_sec),
        pct: Math.min(100, Math.round((z.energy_current / z.energy_max) * 100)),
      },
      {
        label: "Daily Engagement",
        value: `${z.vitality_current} / ${z.vitality_max}`,
        sub: z.vitality_current >= z.vitality_max ? "Completed today" : "In progress",
        done: z.vitality_current >= z.vitality_max,
      },
      {
        label: "Scratch Card & Store",
        value: scratchDone ? "Scratched" : "Pending",
        sub: storeOpen ? "Video Store active" : "Video Store closed",
        done: scratchDone && storeOpen,
      },
      {
        label: "Bounty Commissions",
        value: `${z.bounty_num} / ${z.bounty_total}`,
        sub: "Weekly Hollow Zero",
      }
    );
  }

  if (tiles.length === 0) return null;

  return (
    <section className="mt-5">
      <div className="mb-2.5 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
          <Sparkles className="h-3 w-3" style={{ color: accent }} />
          <span>HoYoLAB Real-Time Notes</span>
        </span>
        <button
          type="button"
          disabled={loading}
          onClick={onRefresh}
          className="btn-press inline-flex h-6 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11px] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
        >
          <RefreshCw className={cn("h-2.5 w-2.5", loading ? "animate-spin" : "")} />
          <span>{loading ? "Syncing..." : "Refresh"}</span>
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {tiles.map((tile) => (
          <div
            key={tile.label}
            className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5"
          >
            <div className="text-[11px] text-[var(--text-subtle)]">{tile.label}</div>
            <div className="font-mono-tech mt-1.5 flex items-center gap-1.5 text-[15px] font-medium text-[var(--text-primary)]">
              <span>{tile.value}</span>
              {tile.done && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />}
            </div>
            {tile.pct !== undefined && (
              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{ width: `${tile.pct}%`, backgroundColor: accent }}
                />
              </div>
            )}
            <div className="mt-1.5 text-[11px] text-[var(--text-muted)] truncate">
              {tile.sub}
            </div>
          </div>
        ))}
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
    <section className="mt-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
      <div className="flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] px-5 py-4">
        <div>
          <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
            <Sparkles className="h-3.5 w-3.5 text-[#a78bfa]" />
            <span>HoYoLAB Real-Time Notes</span>
          </h2>
          <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
            Show live Resin, Trailblaze Power, Battery Charge, and daily commission progress.
          </p>
        </div>
        {status?.connected && (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] text-emerald-500">
            <CheckCircle2 className="h-3 w-3" />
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
                    <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.05em] text-[var(--text-subtle)]">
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
