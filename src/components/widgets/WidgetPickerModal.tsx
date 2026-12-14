import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Check, Layers, Plus, Search, X } from "../icons";
import { DitherTexture } from "../DitherTexture";
import { SegmentedControl } from "../SegmentedControl";
import { gentleEase, snappySpring } from "../../lib/motion";
import { GAMES, GAME_LIST, SIDEBAR_GAME_ASCII, cn, type GameId } from "../../lib/utils";

export interface WidgetPickerCatalogItem {
  id: string;
  title: string;
  description: string;
  category: string;
  defaultW: number;
  defaultH: number;
  minW: number;
  maxW: number;
  minH: number;
  maxH: number;
  accent: string;
  isNew?: boolean;
}

export interface WidgetPickerReadiness {
  ready: boolean;
  label: string;
}

export interface WidgetPickerPreset {
  id: string;
  name: string;
  description: string;
  count: number;
}

export interface WidgetPickerModalProps {
  open: boolean;
  onClose: () => void;
  catalog: WidgetPickerCatalogItem[];
  activeWidgetIds: Set<string>;
  enabledGames: GameId[];
  readinessMap?: Partial<Record<string, WidgetPickerReadiness>>;
  targetSlot?: { x: number; y: number } | null;
  presets?: WidgetPickerPreset[];
  onAdd: (id: string, targetSlot?: { x: number; y: number } | null) => void;
  onAddMultiple?: (ids: string[]) => void;
  onApplyPreset?: (presetId: string) => void;
  renderIcon: (id: string, accent: string) => React.ReactNode;
}

type PickerTab =
  | "All"
  | "Game Cards"
  | "Live Account"
  | "Automation"
  | "Desk & Timers";

const PICKER_TABS: readonly { id: PickerTab; label: string }[] = [
  { id: "All", label: "All" },
  { id: "Game Cards", label: "Game Cards" },
  { id: "Live Account", label: "Live Account" },
  { id: "Automation", label: "Automation" },
  { id: "Desk & Timers", label: "Desk & Timers" },
] as const;

const GAME_WIDGET_TO_GAME_ID: Record<string, GameId> = {
  game_genshin: "GenshinImpact",
  game_hsr: "StarRail",
  game_zzz: "ZenlessZoneZero",
  game_endfield: "Endfield",
  game_arknights: "Arknights",
  game_nikke: "Nikke",
  game_morimens: "Morimens",
  game_wuwa: "WutheringWaves",
  game_silverpalace: "SilverPalace",
  game_fgo: "FateGrandOrder",
};

function isGameCardWidget(item: WidgetPickerCatalogItem): boolean {
  return item.category === "Game Cards" || item.id.startsWith("game_");
}

function resolveWidgetTab(
  item: WidgetPickerCatalogItem
): Exclude<PickerTab, "All"> {
  if (
    item.category === "Game Cards" ||
    item.category === "Live Account" ||
    item.category === "Automation" ||
    item.category === "Desk & Timers"
  ) {
    return item.category;
  }

  if (item.id.startsWith("game_")) return "Game Cards";

  if (
    item.id === "stamina_tracker" ||
    item.id === "endgame_tracker" ||
    item.id === "daily_checkins" ||
    item.id === "pity_tracker" ||
    item.id === "redeem_codes" ||
    item.id === "playtime_pulse"
  ) {
    return "Live Account";
  }

  if (
    item.category === "Automation" ||
    item.id === "quick_routines" ||
    item.id === "today_progress" ||
    item.id === "bot_health" ||
    item.id === "captures" ||
    item.id === "recent_runs" ||
    item.id === "daily_radar" ||
    item.id === "action_queue" ||
    item.id === "live_screen"
  ) {
    return "Automation";
  }

  return "Desk & Timers";
}

/* ===========================
   6-COLUMN FOOTPRINT MINI-DIAGRAM
=========================== */

function FootprintMiniGrid({
  w,
  h,
  accent,
}: {
  w: number;
  h: number;
  accent: string;
}) {
  const clampedW = Math.max(1, Math.min(6, Math.round(w)));
  const clampedH = Math.max(1, Math.min(2, Math.round(h)));

  return (
    <span
      className="inline-flex items-center gap-1.5"
      title={`Default size: ${w} of 6 columns, ${h} ${h === 1 ? "row" : "rows"}`}
    >
      <span
        aria-hidden="true"
        className="grid grid-cols-6 gap-[2px] rounded-[4px] bg-[var(--bg-canvas)]/90 p-[3px]"
      >
        {Array.from({ length: 12 }).map((_, idx) => {
          const col = idx % 6;
          const row = Math.floor(idx / 6);
          const lit = col < clampedW && row < clampedH;
          return (
            <span
              key={idx}
              className="h-[4px] w-[5px] rounded-[1px]"
              style={{
                backgroundColor: lit
                  ? accent
                  : "var(--border-hairline)",
                opacity: lit ? 0.85 : 1,
              }}
            />
          );
        })}
      </span>
      <span className="font-mono-tech tabular-nums-ui text-[10px] text-[var(--text-subtle)]">
        {w}×{h}
      </span>
    </span>
  );
}

/* ===========================
   COZY DARK SCHEMATIC MICRO-PREVIEWS
=========================== */

function WidgetSchematicPreview({
  id,
  accent,
}: {
  id: string;
  accent: string;
}) {
  const gameId = GAME_WIDGET_TO_GAME_ID[id];

  // Game card wireframe: Braille/ASCII signature motif + bar + quick action pill
  if (gameId) {
    const ascii = SIDEBAR_GAME_ASCII[gameId];
    const meta = GAMES[gameId];
    return (
      <div className="relative flex h-[48px] w-full flex-col justify-between overflow-hidden rounded-lg bg-[var(--bg-canvas)]/85 px-2.5 py-2">
        <span
          aria-hidden="true"
          className="font-mono-tech pointer-events-none absolute right-2 top-1 text-[10px] tracking-[0.1em] opacity-[0.22] select-none"
          style={{ color: accent }}
        >
          {ascii}
        </span>
        <div className="relative flex items-center gap-1.5">
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: accent }}
          />
          <span className="h-[5px] w-14 rounded-full bg-[var(--text-primary)]/28" />
          <span className="h-[4px] w-8 rounded-full bg-[var(--text-subtle)]/35" />
        </div>
        <div className="relative flex items-center justify-between gap-2">
          <div className="h-[4px] flex-1 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <div
              className="h-full rounded-full"
              style={{
                width: meta.launcherOnly ? "42%" : "72%",
                backgroundColor: accent,
                opacity: 0.78,
              }}
            />
          </div>
          <span
            className="inline-flex h-[13px] items-center rounded px-1.5 text-[8.5px] font-medium"
            style={{
              backgroundColor: `${accent}22`,
              color: accent,
            }}
          >
            {meta.launcherOnly ? "Play" : "Run"}
          </span>
        </div>
      </div>
    );
  }

  switch (id) {
    case "stamina_tracker":
      return (
        <div className="flex h-[48px] w-full flex-col justify-center gap-1.5 rounded-lg bg-[var(--bg-canvas)]/85 px-2.5 py-1.5">
          {[
            { color: "#d6b46a", pct: "84%", val: "168/200" },
            { color: "#a696d6", pct: "68%", val: "204/300" },
            { color: "#e08e52", pct: "56%", val: "134/240" },
          ].map((row) => (
            <div key={row.val} className="flex items-center gap-2">
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: row.color }}
              />
              <div className="h-[4px] flex-1 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                <div
                  className="h-full rounded-full"
                  style={{ width: row.pct, backgroundColor: row.color, opacity: 0.85 }}
                />
              </div>
              <span className="tabular-nums-ui font-mono-tech text-[8.5px] text-[var(--text-subtle)]">
                {row.val}
              </span>
            </div>
          ))}
        </div>
      );

    case "endgame_tracker":
      return (
        <div className="flex h-[48px] w-full flex-col justify-center gap-1.5 rounded-lg bg-[var(--bg-canvas)]/85 px-2.5 py-1.5">
          {[
            { color: "#d6b46a", score: "36/36", done: true, w: "w-14" },
            { color: "#a696d6", score: "12/12", done: true, w: "w-11" },
            { color: "#e08e52", score: "5/7", done: false, w: "w-12" },
          ].map((row, idx) => (
            <div key={idx} className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: row.color }}
                />
                <span className={cn("h-[4px] rounded-full bg-[var(--text-primary)]/22", row.w)} />
              </div>
              <span
                className="tabular-nums-ui font-mono-tech text-[8.5px]"
                style={{
                  color: row.done ? "var(--tone-success)" : "var(--tone-warning)",
                }}
              >
                {row.score}
              </span>
            </div>
          ))}
        </div>
      );

    case "daily_checkins":
      return (
        <div className="flex h-[48px] w-full items-center justify-between gap-1.5 rounded-lg bg-[var(--bg-canvas)]/85 px-2.5 py-2">
          {[
            { label: "GI", color: "#d6b46a", done: true },
            { label: "HSR", color: "#a696d6", done: true },
            { label: "ZZZ", color: "#e08e52", done: true },
            { label: "EF", color: "#cfc96c", done: false },
          ].map((chip) => (
            <div
              key={chip.label}
              className="flex flex-1 items-center justify-center gap-1 rounded-md py-1.5"
              style={{
                backgroundColor: chip.done
                  ? "rgba(130, 190, 144, 0.1)"
                  : `${chip.color}18`,
              }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor: chip.done ? "var(--tone-success)" : chip.color,
                }}
              />
              <span className="font-mono-tech text-[8.5px] text-[var(--text-secondary)]">
                {chip.label}
              </span>
            </div>
          ))}
        </div>
      );

    case "redeem_codes":
      return (
        <div className="flex h-[48px] w-full flex-col justify-center gap-1.5 rounded-lg bg-[var(--bg-canvas)]/85 px-2.5 py-1.5">
          {[
            { code: "HALCYON54", claimed: false },
            { code: "STARRAIL32", claimed: true },
          ].map((row) => (
            <div key={row.code} className="flex items-center justify-between gap-2">
              <span className="font-mono-tech text-[8.5px] tracking-wider text-[var(--text-secondary)]/85">
                {row.code}
              </span>
              <span
                className="rounded px-1.5 py-[1px] text-[8px] font-medium"
                style={{
                  backgroundColor: row.claimed
                    ? "rgba(130, 190, 144, 0.12)"
                    : `${accent}24`,
                  color: row.claimed ? "var(--tone-success)" : accent,
                }}
              >
                {row.claimed ? "Claimed" : "Claim"}
              </span>
            </div>
          ))}
        </div>
      );

    case "pity_tracker":
      return (
        <div className="flex h-[48px] w-full flex-col justify-center gap-1.5 rounded-lg bg-[var(--bg-canvas)]/85 px-2.5 py-1.5">
          <div className="flex items-center justify-between">
            <span className="tabular-nums-ui font-mono-tech text-[10px] font-medium text-[var(--text-primary)]/90">
              64 <span className="text-[8.5px] text-[var(--text-subtle)]">/ 90</span>
            </span>
            <span
              className="rounded px-1.5 py-[1px] text-[8px] font-medium"
              style={{ backgroundColor: `${accent}22`, color: accent }}
            >
              50/50
            </span>
          </div>
          <div className="relative h-[5px] w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <div
              className="h-full rounded-full"
              style={{ width: "71%", backgroundColor: accent, opacity: 0.85 }}
            />
            <span
              aria-hidden="true"
              className="absolute top-0 bottom-0 w-[1.5px] bg-[var(--tone-warning)]/80"
              style={{ left: "82%" }}
            />
          </div>
        </div>
      );

    case "daily_radar":
    case "action_queue":
      return (
        <div className="flex h-[48px] w-full flex-col justify-center gap-1.5 rounded-lg bg-[var(--bg-canvas)]/85 px-2.5 py-1.5">
          {[
            { tone: "var(--tone-warning)", w: "w-20", pill: "Cap 2h" },
            { tone: "var(--tone-info)", w: "w-16", pill: "Claim" },
            { tone: "var(--tone-success)", w: "w-14", pill: "Ready" },
          ].map((row, i) => (
            <div key={i} className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: row.tone }}
                />
                <span className={cn("h-[4px] rounded-full bg-[var(--text-primary)]/24", row.w)} />
              </div>
              <span className="tabular-nums-ui text-[8px] text-[var(--text-muted)]">
                {row.pill}
              </span>
            </div>
          ))}
        </div>
      );

    case "playtime_pulse":
      return (
        <div className="flex h-[48px] w-full items-end justify-between gap-2.5 rounded-lg bg-[var(--bg-canvas)]/85 px-2.5 py-2">
          <div className="flex flex-col justify-between self-stretch">
            <span className="tabular-nums-ui font-mono-tech text-[10.5px] font-medium text-[var(--text-primary)]/90">
              4h 20m
            </span>
            <span className="text-[8px] text-[var(--text-subtle)]">7-day pulse</span>
          </div>
          <div className="flex h-[28px] items-end gap-[3px]">
            {[36, 62, 45, 88, 54, 96, 72].map((pct, i) => (
              <span
                key={i}
                className="w-[6px] rounded-t-[2px]"
                style={{
                  height: `${pct}%`,
                  backgroundColor: i === 5 ? accent : `${accent}66`,
                }}
              />
            ))}
          </div>
        </div>
      );

    case "live_screen":
      return (
        <div className="flex h-[48px] w-full items-center gap-2.5 rounded-lg bg-[var(--bg-canvas)]/85 px-2.5 py-1.5">
          <div className="relative h-[32px] w-[54px] shrink-0 overflow-hidden rounded-[5px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            <div
              className="absolute inset-0 opacity-25"
              style={{
                backgroundImage:
                  "repeating-linear-gradient(0deg, transparent, transparent 3px, rgba(186,214,245,0.16) 3px, rgba(186,214,245,0.16) 4px)",
              }}
            />
            <span className="absolute left-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--tone-success)]" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="h-[4px] w-16 rounded-full bg-[var(--text-primary)]/28" />
            <span className="font-mono-tech text-[8.5px] text-[var(--text-subtle)]">
              16:9 snapshot
            </span>
          </div>
        </div>
      );

    case "quick_launch":
    case "launch_dock":
      return (
        <div className="flex h-[48px] w-full items-center gap-1.5 rounded-lg bg-[var(--bg-canvas)]/85 px-2.5 py-2">
          {[
            { label: "GI", color: "#d6b46a" },
            { label: "HSR", color: "#a696d6" },
            { label: "ZZZ", color: "#e08e52" },
            { label: "AK", color: "#62a8dc" },
          ].map((g) => (
            <div
              key={g.label}
              className="flex flex-1 items-center justify-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] py-1.5"
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: g.color }}
              />
              <span className="font-mono-tech text-[8.5px] text-[var(--text-secondary)]">
                {g.label}
              </span>
            </div>
          ))}
        </div>
      );

    case "reset_countdowns":
      return (
        <div className="flex h-[48px] w-full items-center justify-between gap-2 rounded-lg bg-[var(--bg-canvas)]/85 px-2.5 py-2">
          <div className="flex items-center gap-1">
            {["04", "18", "52"].map((seg, i) => (
              <span key={i} className="inline-flex items-center gap-1">
                <span className="tabular-nums-ui font-mono-tech rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-primary)]/90">
                  {seg}
                </span>
                {i < 2 && (
                  <span className="font-mono-tech text-[9px] text-[var(--text-subtle)]">
                    :
                  </span>
                )}
              </span>
            ))}
          </div>
          <span
            className="rounded px-1.5 py-0.5 text-[8.5px] font-medium"
            style={{ backgroundColor: `${accent}1f`, color: accent }}
          >
            Daily reset
          </span>
        </div>
      );

    case "quick_routines":
      return (
        <div className="flex h-[48px] w-full items-center justify-between gap-1.5 rounded-lg bg-[var(--bg-canvas)]/85 px-2.5 py-2">
          <span
            className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[8.5px] font-medium"
            style={{ backgroundColor: `${accent}1e`, color: accent }}
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: accent }} />
            Dailies
          </span>
          <span className="h-px flex-1 border-t border-dashed border-[var(--border-strong)]" />
          <span className="rounded-md bg-[var(--bg-surface)] px-2 py-1 text-[8.5px] text-[var(--text-secondary)]">
            Claim
          </span>
          <span className="h-px flex-1 border-t border-dashed border-[var(--border-strong)]" />
          <span className="rounded-md bg-[var(--bg-surface)] px-2 py-1 text-[8.5px] text-[var(--text-muted)]">
            Sleep
          </span>
        </div>
      );

    case "today_progress":
      return (
        <div className="flex h-[48px] w-full items-center gap-3 rounded-lg bg-[var(--bg-canvas)]/85 px-2.5 py-1.5">
          <svg viewBox="0 0 32 32" className="h-7 w-7 shrink-0" aria-hidden="true">
            <circle
              cx="16"
              cy="16"
              r="12"
              fill="none"
              stroke="var(--border-hairline)"
              strokeWidth="3"
            />
            <circle
              cx="16"
              cy="16"
              r="12"
              fill="none"
              stroke={accent}
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray="56 76"
              transform="rotate(-90 16 16)"
            />
          </svg>
          <div className="flex flex-1 items-center justify-between">
            <div className="flex flex-col gap-1">
              <span className="tabular-nums-ui font-mono-tech text-[10px] font-medium text-[var(--text-primary)]/90">
                3 / 4 done
              </span>
              <span className="text-[8px] text-[var(--text-subtle)]">14m 10s total</span>
            </div>
            <div className="flex items-center gap-1">
              {["var(--tone-success)", "var(--tone-success)", "var(--tone-success)", "var(--border-strong)"].map((c, i) => (
                <span
                  key={i}
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>
        </div>
      );

    case "bot_health":
      return (
        <div className="flex h-[48px] w-full flex-col justify-center gap-1.5 rounded-lg bg-[var(--bg-canvas)]/85 px-2.5 py-1.5">
          {[
            { name: "BetterGI", ok: true },
            { name: "March7th", ok: true },
            { name: "OneDragon", ok: false },
          ].map((bot) => (
            <div key={bot.name} className="flex items-center justify-between text-[8.5px]">
              <div className="flex items-center gap-1.5">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    backgroundColor: bot.ok
                      ? "var(--tone-success)"
                      : "var(--tone-warning)",
                  }}
                />
                <span className="text-[var(--text-secondary)]/85">{bot.name}</span>
              </div>
              <span className="font-mono-tech text-[8px] text-[var(--text-subtle)]">
                {bot.ok ? "Ready" : "Update"}
              </span>
            </div>
          ))}
        </div>
      );

    case "captures":
      return (
        <div className="flex h-[48px] w-full items-center gap-1.5 rounded-lg bg-[var(--bg-canvas)]/85 px-2.5 py-1.5">
          {["#d6b46a", "#a696d6", "#e08e52"].map((tone, i) => (
            <div
              key={i}
              className="relative h-[30px] flex-1 overflow-hidden rounded-[5px] border border-[var(--border-hairline)]"
              style={{
                background: `linear-gradient(135deg, ${tone}22 0%, var(--bg-surface) 75%)`,
              }}
            >
              <span
                className="absolute bottom-1 left-1.5 h-[3px] w-5 rounded-full opacity-60"
                style={{ backgroundColor: tone }}
              />
            </div>
          ))}
        </div>
      );

    case "recent_runs":
      return (
        <div className="flex h-[48px] w-full flex-col justify-center gap-1.5 rounded-lg bg-[var(--bg-canvas)]/85 px-2.5 py-1.5">
          {[
            { tone: "var(--tone-success)", w: "w-16", dur: "2m 14s" },
            { tone: "var(--tone-success)", w: "w-14", dur: "1m 48s" },
            { tone: "var(--tone-warning)", w: "w-12", dur: "3m 05s" },
          ].map((row, idx) => (
            <div key={idx} className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: row.tone }}
                />
                <span className={cn("h-[4px] rounded-full bg-[var(--text-primary)]/24", row.w)} />
              </div>
              <span className="tabular-nums-ui font-mono-tech text-[8px] text-[var(--text-subtle)]">
                {row.dur}
              </span>
            </div>
          ))}
        </div>
      );

    case "quick_notes":
      return (
        <div className="flex h-[48px] w-full flex-col justify-center gap-1.5 rounded-lg bg-[var(--bg-canvas)]/85 px-2.5 py-1.5">
          {[
            { checked: true, w: "w-16" },
            { checked: false, w: "w-24" },
            { checked: false, w: "w-20" },
          ].map((item, idx) => (
            <div key={idx} className="flex items-center gap-1.5">
              <span
                className="inline-flex h-2.5 w-2.5 items-center justify-center rounded-[3px] border"
                style={{
                  borderColor: item.checked ? accent : "var(--border-strong)",
                  backgroundColor: item.checked ? `${accent}26` : "transparent",
                }}
              >
                {item.checked && (
                  <span
                    className="h-1 w-1 rounded-[1px]"
                    style={{ backgroundColor: accent }}
                  />
                )}
              </span>
              <span
                className={cn(
                  "h-[4px] rounded-full",
                  item.w,
                  item.checked
                    ? "bg-[var(--text-subtle)]/35"
                    : "bg-[var(--text-primary)]/26"
                )}
              />
            </div>
          ))}
        </div>
      );

    default:
      return (
        <div className="flex h-[48px] w-full flex-col justify-center gap-2 rounded-lg bg-[var(--bg-canvas)]/85 px-2.5 py-2">
          <div className="flex items-center gap-1.5">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: accent }}
            />
            <span className="h-[4px] w-16 rounded-full bg-[var(--text-primary)]/28" />
          </div>
          <div className="h-[4px] w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <div
              className="h-full rounded-full"
              style={{ width: "58%", backgroundColor: accent, opacity: 0.72 }}
            />
          </div>
        </div>
      );
  }
}

/* ===========================
   MAIN WIDGET PICKER MODAL
=========================== */

export function WidgetPickerModal({
  open,
  onClose,
  catalog,
  activeWidgetIds,
  enabledGames,
  readinessMap,
  targetSlot,
  presets,
  onAdd,
  onAddMultiple,
  onApplyPreset,
  renderIcon,
}: WidgetPickerModalProps) {
  const [activeTab, setActiveTab] = useState<PickerTab>("All");
  const [query, setQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveTab("All");
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const enabledOrder = useMemo(() => {
    const enabledSet = new Set(enabledGames);
    const map = new Map<GameId, number>();
    let idx = 0;
    for (const g of GAME_LIST) {
      if (enabledSet.has(g.id)) {
        map.set(g.id, idx++);
      }
    }
    return map;
  }, [enabledGames]);

  const trimmedQuery = query.trim().toLowerCase();

  const sortedGameCards = useMemo(() => {
    const cards = catalog.filter(isGameCardWidget);
    return [...cards].sort((a, b) => {
      const aGid = GAME_WIDGET_TO_GAME_ID[a.id];
      const bGid = GAME_WIDGET_TO_GAME_ID[b.id];
      const aIdx = aGid !== undefined ? enabledOrder.get(aGid) : undefined;
      const bIdx = bGid !== undefined ? enabledOrder.get(bGid) : undefined;
      if (aIdx !== undefined && bIdx !== undefined) return aIdx - bIdx;
      if (aIdx !== undefined) return -1;
      if (bIdx !== undefined) return 1;
      return 0;
    });
  }, [catalog, enabledOrder]);

  const missingEnabledGameWidgetIds = useMemo(() => {
    return sortedGameCards
      .filter((item) => {
        const gid = GAME_WIDGET_TO_GAME_ID[item.id];
        return gid !== undefined && enabledOrder.has(gid) && !activeWidgetIds.has(item.id);
      })
      .map((item) => item.id);
  }, [sortedGameCards, enabledOrder, activeWidgetIds]);

  const matchesSearch = (item: WidgetPickerCatalogItem): boolean => {
    if (!trimmedQuery) return true;
    const readiness = readinessMap?.[item.id];
    const haystack = `${item.title} ${item.description} ${item.category} ${item.id} ${
      readiness?.label ?? ""
    }`.toLowerCase();
    return haystack.includes(trimmedQuery);
  };

  const filteredNonGameForAll = useMemo(() => {
    return catalog.filter((item) => !isGameCardWidget(item) && matchesSearch(item));
  }, [catalog, trimmedQuery, readinessMap]);

  const filteredForTab = useMemo(() => {
    if (activeTab === "Game Cards") {
      return sortedGameCards.filter(matchesSearch);
    }
    if (activeTab === "All") {
      return catalog.filter(matchesSearch);
    }
    return catalog.filter(
      (item) => resolveWidgetTab(item) === activeTab && matchesSearch(item)
    );
  }, [activeTab, catalog, sortedGameCards, trimmedQuery, readinessMap]);

  const showPresetsStrip =
    Boolean(presets && presets.length > 0 && onApplyPreset) && !trimmedQuery;

  const showCompactGameShelf =
    activeTab === "All" && !trimmedQuery && sortedGameCards.length > 0;

  const handleSelectWidget = (id: string) => {
    if (activeWidgetIds.has(id)) return;
    onAdd(id, targetSlot ?? undefined);
    if (targetSlot) {
      onClose();
    }
  };

  if (typeof document === "undefined") return null;

  const renderWidgetCard = (item: WidgetPickerCatalogItem) => {
    const isAdded = activeWidgetIds.has(item.id);
    const readiness = readinessMap?.[item.id];
    const gameId = GAME_WIDGET_TO_GAME_ID[item.id];
    const isEnabledGame = gameId !== undefined && enabledOrder.has(gameId);

    return (
      <button
        key={item.id}
        type="button"
        disabled={isAdded}
        onClick={() => handleSelectWidget(item.id)}
        className={cn(
          "group flex flex-col justify-between gap-2.5 overflow-hidden rounded-xl border p-3 text-left transition-colors duration-150",
          isAdded
            ? "cursor-default border-[var(--border-subtle)] bg-[var(--bg-canvas)]/45 opacity-75"
            : "btn-press card-interactive surface-dot-grid cursor-pointer border-white/[0.06] bg-[var(--bg-surface)]/85 shadow-[inset_0_1px_0_var(--surface-highlight)] hover:border-white/[0.11] hover:bg-[var(--bg-elevated)]"
        )}
      >
        {/* Top row: icon + title + New dot + Add/Added pill */}
        <div className="relative z-10 flex items-start justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.06] bg-[var(--bg-icon-well)]"
              style={{ color: item.accent }}
            >
              {renderIcon(item.id, item.accent)}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[13px] font-medium tracking-[-0.01em] text-[var(--text-primary)]">
                  {item.title}
                </span>
                {item.isNew && (
                  <span
                    className="status-pill-subtle shrink-0 bg-[var(--tone-info)]/10 text-[9.5px] text-[var(--tone-info)]"
                    title="New widget"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-info)]" />
                    <span>New</span>
                  </span>
                )}
                {isEnabledGame && activeTab === "Game Cards" && (
                  <span className="shrink-0 rounded-full border border-white/[0.06] bg-[var(--bg-elevated)] px-1.5 py-[1px] text-[9.5px] text-[var(--text-muted)]">
                    Enabled
                  </span>
                )}
              </div>
              <p className="m-0 mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-[var(--text-muted)]">
                {item.description}
              </p>
            </div>
          </div>

          <span
            className={cn(
              "inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-[11px] font-medium transition-colors duration-150",
              isAdded
                ? "border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 text-[var(--text-subtle)]"
                : "border-white/[0.07] bg-[var(--bg-canvas)]/80 text-[var(--text-secondary)] group-hover:border-white/[0.14] group-hover:text-[var(--text-primary)]"
            )}
          >
            {isAdded ? (
              <>
                <Check className="h-3 w-3 text-[var(--tone-success)]" />
                <span>Added</span>
              </>
            ) : (
              <>
                <Plus className="h-3 w-3" />
                <span>Add</span>
              </>
            )}
          </span>
        </div>

        {/* Schematic micro-preview */}
        <div className="relative z-10">
          <WidgetSchematicPreview id={item.id} accent={item.accent} />
        </div>

        {/* Footer row: 6-col footprint mini-diagram + readiness pill */}
        <div className="relative z-10 flex items-center justify-between gap-2 pt-0.5">
          <FootprintMiniGrid
            w={item.defaultW}
            h={item.defaultH}
            accent={item.accent}
          />
          {readiness ? (
            <span
              className={cn(
                "status-pill-subtle text-[10.5px]",
                readiness.ready
                  ? "bg-[var(--tone-success)]/10 text-[var(--tone-success)]"
                  : "bg-[var(--tone-warning)]/10 text-[var(--tone-warning)]"
              )}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor: readiness.ready
                    ? "var(--tone-success)"
                    : "var(--tone-warning)",
                }}
              />
              <span>{readiness.label}</span>
            </span>
          ) : (
            <span className="text-[10.5px] text-[var(--text-subtle)]">
              {resolveWidgetTab(item)}
            </span>
          )}
        </div>
      </button>
    );
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: gentleEase }}
          onClick={onClose}
          className="fixed inset-0 z-[65] flex items-center justify-center bg-black/58 p-4"
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Add widgets to Overview"
            initial={{ opacity: 0, scale: 0.96, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{
              opacity: 0,
              scale: 0.97,
              y: 4,
              transition: { duration: 0.13, ease: "easeOut" },
            }}
            transition={snappySpring}
            style={{ transformOrigin: "center" }}
            onClick={(e) => e.stopPropagation()}
            className="surface-card relative flex max-h-[min(680px,calc(100vh-32px))] w-full max-w-[880px] flex-col overflow-hidden rounded-2xl border-white/[0.08] bg-[var(--bg-sidebar)] shadow-[var(--shadow-modal)]"
          >
        <DitherTexture
          variant="sidebar"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full opacity-60"
        />

        {/* Header */}
        <div className="relative z-10 flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h2 className="m-0 text-[15px] font-medium text-[var(--text-primary)]">
                Add widgets to Overview
              </h2>
              {targetSlot && (
                <span className="tabular-nums-ui rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
                  Slot col {targetSlot.x + 1}, row {targetSlot.y + 1}
                </span>
              )}
            </div>
            <p className="m-0 mt-0.5 text-[12px] text-[var(--text-muted)]">
              Pick individual cards for your 6-column desk or switch to a starter preset.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close widget picker"
            className="btn-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Starter presets strip */}
        {showPresetsStrip && presets && (
          <div className="relative z-10 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/40 px-5 py-2">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-muted)]">
                <Layers className="h-3.5 w-3.5 text-[var(--text-subtle)]" />
                <span>Starter presets</span>
              </span>
              <div className="grid flex-1 grid-cols-3 gap-1.5">
                {presets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    title={preset.description}
                    onClick={() => {
                      onApplyPreset?.(preset.id);
                      onClose();
                    }}
                    className="btn-press group flex min-w-0 items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]/90 px-2.5 py-1.5 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                  >
                    <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                      {preset.name}
                    </span>
                    <span className="tabular-nums-ui shrink-0 rounded bg-[var(--bg-canvas)]/80 px-1.5 py-[1px] text-[10px] text-[var(--text-muted)]">
                      {preset.count}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Filter bar: 5 tabs + inline search */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-5 py-2.5">
          <SegmentedControl
            value={activeTab}
            onChange={setActiveTab}
            variant="primary"
            options={PICKER_TABS}
          />

          <div className="relative w-full sm:w-[215px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-subtle)]" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter widgets..."
              className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-8 pr-7 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none transition-colors focus:border-[var(--border-strong)]"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  searchInputRef.current?.focus();
                }}
                aria-label="Clear widget search"
                className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-[var(--text-subtle)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="relative z-10 flex-1 overflow-y-auto px-5 py-4">
          {/* Compact Game Cards horizontal shelf in All tab */}
          {showCompactGameShelf && (
            <div className="mb-4 border-b border-[var(--border-hairline)] pb-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                    Game cards
                  </span>
                  <span className="text-[11px] text-[var(--text-subtle)]">
                    Quick-add your enabled titles
                  </span>
                </div>
                {onAddMultiple && missingEnabledGameWidgetIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onAddMultiple(missingEnabledGameWidgetIds)}
                    className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Plus className="h-3 w-3" />
                    <span className="tabular-nums-ui">
                      Add enabled games ({missingEnabledGameWidgetIds.length})
                    </span>
                  </button>
                )}
              </div>

              <div className="relative">
                <div className="flex gap-2 overflow-x-auto pb-1 pr-8 no-scrollbar">
                {sortedGameCards.map((item) => {
                  const isAdded = activeWidgetIds.has(item.id);
                  const gid = GAME_WIDGET_TO_GAME_ID[item.id];
                  const isEnabled = gid !== undefined && enabledOrder.has(gid);
                  const ascii = gid ? SIDEBAR_GAME_ASCII[gid] : undefined;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={isAdded}
                      onClick={() => handleSelectWidget(item.id)}
                      className={cn(
                        "group relative flex w-[164px] shrink-0 flex-col justify-between overflow-hidden rounded-xl border px-2.5 py-2 text-left transition-colors",
                        isAdded
                          ? "cursor-default border-[var(--border-subtle)] bg-[var(--bg-canvas)]/45 opacity-70"
                          : "btn-press card-interactive cursor-pointer border-[var(--border-hairline)] bg-[var(--bg-surface)]/85 hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                      )}
                    >
                      {ascii && (
                        <span
                          aria-hidden="true"
                          className="font-mono-tech pointer-events-none absolute right-1.5 bottom-1 text-[9px] opacity-[0.16] select-none"
                          style={{ color: item.accent }}
                        >
                          {ascii}
                        </span>
                      )}

                      <div className="relative flex items-center justify-between gap-1.5">
                        <span
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-icon-well)]"
                          style={{ color: item.accent }}
                        >
                          {renderIcon(item.id, item.accent)}
                        </span>
                        <span
                          className={cn(
                            "inline-flex items-center gap-0.5 rounded-full px-1.5 py-[1px] text-[10px] font-medium",
                            isAdded
                              ? "text-[var(--text-subtle)]"
                              : "bg-[var(--bg-canvas)]/75 text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]"
                          )}
                        >
                          {isAdded ? (
                            <>
                              <Check className="h-2.5 w-2.5 text-[var(--tone-success)]" />
                              <span>Added</span>
                            </>
                          ) : (
                            <>
                              <Plus className="h-2.5 w-2.5" />
                              <span>Add</span>
                            </>
                          )}
                        </span>
                      </div>

                      <div className="relative mt-2">
                        <div className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                          {gid ? GAMES[gid].shortName : item.title}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--text-subtle)]">
                          <span className="font-mono-tech tabular-nums-ui">
                            {item.defaultW}×{item.defaultH}
                          </span>
                          {isEnabled && (
                            <span className="text-[var(--text-muted)]">· Enabled</span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
                </div>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-[var(--bg-sidebar)] to-transparent"
                />
              </div>
            </div>
          )}

          {/* Game Cards tab header with 1-click Add enabled games button */}
          {activeTab === "Game Cards" && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-[12px] text-[var(--text-muted)]">
                Enabled games appear first so you can build your desk in one click.
              </div>
              {onAddMultiple && (
                <button
                  type="button"
                  disabled={missingEnabledGameWidgetIds.length === 0}
                  onClick={() => onAddMultiple(missingEnabledGameWidgetIds)}
                  className={cn(
                    "btn-press inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition-colors",
                    missingEnabledGameWidgetIds.length > 0
                      ? "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                      : "cursor-default border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 text-[var(--text-subtle)]"
                  )}
                >
                  {missingEnabledGameWidgetIds.length > 0 ? (
                    <>
                      <Plus className="h-3 w-3" />
                      <span className="tabular-nums-ui">
                        Add enabled games ({missingEnabledGameWidgetIds.length})
                      </span>
                    </>
                  ) : (
                    <>
                      <Check className="h-3 w-3 text-[var(--tone-success)]" />
                      <span>All enabled games added</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}

          {/* Main 2-column widget grid */}
          {(() => {
            const itemsToRender = showCompactGameShelf
              ? filteredNonGameForAll
              : filteredForTab;

            if (itemsToRender.length === 0) {
              return (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                  <p className="m-0 text-[13px] font-medium text-[var(--text-secondary)]">
                    {trimmedQuery
                      ? `No widgets match "${query.trim()}"`
                      : "No widgets in this category"}
                  </p>
                  <p className="m-0 mt-1 text-[12px] text-[var(--text-subtle)]">
                    {trimmedQuery
                      ? "Try another keyword or switch back to the All tab."
                      : "Switch to All to browse every available Overview widget."}
                  </p>
                </div>
              );
            }

            return (
              <div>
                {showCompactGameShelf && (
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                      Live account, automation & desk widgets
                    </span>
                    <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                      {itemsToRender.length} widgets
                    </span>
                  </div>
                )}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {itemsToRender.map(renderWidgetCard)}
                </div>
              </div>
            );
          })()}
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
