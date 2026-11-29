import { useEffect, useState } from "react";
import {
  Gamepad2,
  Sparkles,
  Workflow,
  Timer,
  CheckCircle2,
  ShieldCheck,
  Image as ImageIcon,
  History,
  StickyNote,
  Plus,
  Check,
  X,
  Play,
  Star,
  RefreshCw,
  ArrowUpRight,
  RotateCcw,
  Trash2,
  CalendarCheck,
  Trophy,
  Gift,
} from "lucide-react";
import { DitherTexture } from "./DitherTexture";
import { SegmentedControl } from "./SegmentedControl";
import { ThinkingOrb } from "./ThinkingOrb";
import { getRoutineColor, getRoutineIconComponent } from "../lib/routineIcons";
import type { GridWidgetItem } from "../lib/overviewGrid";
import type {
  ArknightsNotesResponse,
  BotUpdateInfo,
  EndfieldNotesResponse,
  EndgameSummaryResponse,
  EnvironmentScan,
  HoyolabCheckinStatus,
  HoyolabNotesResponse,
  RoutineDocument,
  RunHistoryResponse,
} from "../lib/tauri";
import { GAMES, GAME_LIST, cn, formatDuration, type GameId } from "../lib/utils";

export type OverviewWidgetId =
  | "game_genshin"
  | "game_hsr"
  | "game_zzz"
  | "game_endfield"
  | "game_arknights"
  | "game_nikke"
  | "game_morimens"
  | "stamina_tracker"
  | "endgame_tracker"
  | "daily_checkins"
  | "redeem_codes"
  | "pity_tracker"
  | "quick_routines"
  | "reset_countdowns"
  | "today_progress"
  | "bot_health"
  | "captures"
  | "recent_runs"
  | "quick_notes";

export type OverviewWidgetInstance = GridWidgetItem;

export interface WidgetCatalogEntry {
  id: OverviewWidgetId;
  title: string;
  description: string;
  category: "Games & Stats" | "Automation" | "Utilities";
  defaultW: number;
  defaultH: number;
  minW: number;
  maxW: number;
  minH: number;
  maxH: number;
  accent: string;
}

export const GAME_WIDGET_TO_ID: Partial<Record<OverviewWidgetId, GameId>> = {
  game_genshin: "GenshinImpact",
  game_hsr: "StarRail",
  game_zzz: "ZenlessZoneZero",
  game_endfield: "Endfield",
  game_arknights: "Arknights",
  game_nikke: "Nikke",
  game_morimens: "Morimens",
};

export function gameIdToWidgetId(gameId: GameId): OverviewWidgetId {
  if (gameId === "GenshinImpact") return "game_genshin";
  if (gameId === "StarRail") return "game_hsr";
  if (gameId === "Endfield") return "game_endfield";
  if (gameId === "Arknights") return "game_arknights";
  if (gameId === "Nikke") return "game_nikke";
  if (gameId === "Morimens") return "game_morimens";
  return "game_zzz";
}

export const WIDGET_CATALOG: WidgetCatalogEntry[] = [
  {
    id: "game_genshin",
    title: "Genshin Impact",
    description: "BetterGI game widget with Braille art, HoYoLAB resin, last run status, and quick launch.",
    category: "Games & Stats",
    defaultW: 2,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: GAMES.GenshinImpact.accent,
  },
  {
    id: "game_hsr",
    title: "Honkai: Star Rail",
    description: "March7thAssistant game widget with Braille art, Trailblaze Power, status, and quick launch.",
    category: "Games & Stats",
    defaultW: 2,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: GAMES.StarRail.accent,
  },
  {
    id: "game_zzz",
    title: "Zenless Zone Zero",
    description: "OneDragon game widget with Braille art, Battery Charge, status, and quick launch.",
    category: "Games & Stats",
    defaultW: 2,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: GAMES.ZenlessZoneZero.accent,
  },
  {
    id: "game_endfield",
    title: "Arknights: Endfield",
    description: "MaaEnd game widget with Braille art, SKPort Sanity, status, and quick launch.",
    category: "Games & Stats",
    defaultW: 2,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: GAMES.Endfield.accent,
  },
  {
    id: "game_arknights",
    title: "Arknights",
    description: "MAA game widget with Braille art, last run status, and quick launch.",
    category: "Games & Stats",
    defaultW: 2,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: GAMES.Arknights.accent,
  },
  {
    id: "game_nikke",
    title: "Goddess of Victory: NIKKE",
    description: "NIKKEAutoScript game widget with Braille art, last run status, and quick launch.",
    category: "Games & Stats",
    defaultW: 2,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: GAMES.Nikke.accent,
  },
  {
    id: "game_morimens",
    title: "Morimens",
    description: "Launcher-only Morimens card with live Eremora Keeper summary and quick Play button.",
    category: "Games & Stats",
    defaultW: 2,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: GAMES.Morimens.accent,
  },
  {
    id: "stamina_tracker",
    title: "Stamina, resin & sanity",
    description: "Live Resin, Trailblaze Power, Battery Charge, and Endfield/Arknights Sanity progress bars with recovery timers.",
    category: "Games & Stats",
    defaultW: 3,
    defaultH: 2,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 3,
    accent: "#75a3cf",
  },
  {
    id: "endgame_tracker",
    title: "Endgame & resets",
    description: "Live Spiral Abyss, Imaginarium Theater, MoC, Pure Fiction, Apocalyptic Shadow, Shiyu, Deadly Assault & Annihilation clear progress and reset timers.",
    category: "Games & Stats",
    defaultW: 3,
    defaultH: 2,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 3,
    accent: "#d6b46a",
  },
  {
    id: "daily_checkins",
    title: "Daily web check-ins",
    description: "One-click HoYoLAB (Genshin, Star Rail, ZZZ) and SKPort (Endfield) daily attendance claims.",
    category: "Games & Stats",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: "#82be90",
  },
  {
    id: "redeem_codes",
    title: "Redeem codes",
    description: "Active livestream & promo codes with 1-click HoYoLAB redemption for Genshin, Star Rail, and ZZZ.",
    category: "Utilities",
    defaultW: 3,
    defaultH: 2,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 3,
    accent: "#d6b46a",
  },
  {
    id: "pity_tracker",
    title: "Banner pity",
    description: "Live 5★ / S-Rank pity counts and 50/50 status synced from your local PC game webcache.",
    category: "Games & Stats",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: "#a696d6",
  },
  {
    id: "quick_routines",
    title: "Quick routines",
    description: "One-click launch cards for your saved Visual Routines and weekly presets.",
    category: "Automation",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: "#a696d6",
  },
  {
    id: "reset_countdowns",
    title: "Server resets",
    description: "Live countdowns to daily & weekly resets across Asia, America, and Europe servers.",
    category: "Utilities",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: "#6db8ae",
  },
  {
    id: "today_progress",
    title: "Today's completion",
    description: "At-a-glance daily completion ring, total automation time today, and per-game badges.",
    category: "Games & Stats",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: "#82be90",
  },
  {
    id: "bot_health",
    title: "Bot health & updates",
    description: "Checks installed bots, runner script availability, and pending bot updates.",
    category: "Automation",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: "#d6b46a",
  },
  {
    id: "captures",
    title: "Latest completion captures",
    description: "Most recent completion screenshots from Genshin, Star Rail, and ZZZ.",
    category: "Games & Stats",
    defaultW: 6,
    defaultH: 1,
    minW: 3,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: "#82be90",
  },
  {
    id: "recent_runs",
    title: "Recent runs",
    description: "History feed of your latest daily & routine executions with instant log access.",
    category: "Automation",
    defaultW: 6,
    defaultH: 2,
    minW: 3,
    maxW: 6,
    minH: 1,
    maxH: 3,
    accent: "#9e9890",
  },
  {
    id: "quick_notes",
    title: "Farming checklist",
    description: "Quick persistent checklist for domains, weekly bosses, and banner pull goals.",
    category: "Utilities",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: "#c98ca6",
  },
];

export const DEFAULT_OVERVIEW_WIDGETS: OverviewWidgetInstance[] = [
  { id: "game_genshin", x: 0, y: 0, w: 2, h: 1 },
  { id: "game_hsr", x: 2, y: 0, w: 2, h: 1 },
  { id: "game_zzz", x: 4, y: 0, w: 2, h: 1 },
  { id: "quick_routines", x: 0, y: 1, w: 3, h: 1 },
  { id: "reset_countdowns", x: 3, y: 1, w: 3, h: 1 },
  { id: "captures", x: 0, y: 2, w: 6, h: 1 },
  { id: "recent_runs", x: 0, y: 3, w: 6, h: 2 },
];

export function widgetIcon(id: OverviewWidgetId) {
  switch (id) {
    case "game_genshin":
    case "game_hsr":
    case "game_zzz":
    case "game_endfield":
    case "game_arknights":
    case "game_nikke":
    case "game_morimens":
      return Gamepad2;
    case "stamina_tracker":
      return Sparkles;
    case "endgame_tracker":
      return Trophy;
    case "daily_checkins":
      return CalendarCheck;
    case "redeem_codes":
      return Gift;
    case "pity_tracker":
      return Sparkles;
    case "quick_routines":
      return Workflow;
    case "reset_countdowns":
      return Timer;
    case "today_progress":
      return CheckCircle2;
    case "bot_health":
      return ShieldCheck;
    case "captures":
      return ImageIcon;
    case "recent_runs":
      return History;
    case "quick_notes":
      return StickyNote;
  }
}

/* ===========================
   INTUITIVE ADD WIDGET GALLERY MODAL
=========================== */

interface AddWidgetModalProps {
  open: boolean;
  activeWidgets: OverviewWidgetInstance[];
  onAdd: (id: OverviewWidgetId) => void;
  onRemove: (id: OverviewWidgetId) => void;
  onResetDefaults: () => void;
  onClose: () => void;
}

export function AddWidgetModal({
  open,
  activeWidgets,
  onAdd,
  onRemove,
  onResetDefaults,
  onClose,
}: AddWidgetModalProps) {
  const [cat, setCat] = useState<"All" | "Games & Stats" | "Automation" | "Utilities">("All");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const activeSet = new Set(activeWidgets.map((w) => w.id));
  const filtered = WIDGET_CATALOG.filter(
    (w) => cat === "All" || w.category === cat
  );

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/55 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-enter surface-card relative flex max-h-[82vh] w-full max-w-[680px] flex-col overflow-hidden rounded-2xl bg-[var(--bg-sidebar)] shadow-[var(--shadow-modal)]"
      >
        <DitherTexture
          variant="sidebar"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-32 w-full opacity-70"
        />
        {/* Header */}
        <div className="relative z-10 flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-3.5">
          <div>
            <h2 className="text-[14.5px] font-medium text-[var(--text-primary)]">
              Add widgets to Overview
            </h2>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              Click any widget to add or remove it from your dashboard grid.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close widget gallery"
            className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Category Filter */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/55 px-5 py-2.5">
          <SegmentedControl
            value={cat}
            onChange={setCat}
            variant="primary"
            options={[
              { id: "All", label: "All" },
              { id: "Games & Stats", label: "Games & Stats" },
              { id: "Automation", label: "Automation" },
              { id: "Utilities", label: "Utilities" },
            ]}
          />
          <button
            type="button"
            onClick={onResetDefaults}
            className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[11.5px] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset default layout</span>
          </button>
        </div>

        {/* Visual 2-Column Widget Picker Grid */}
        <div className="flex-1 overflow-y-auto p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {filtered.map((item) => {
              const Icon = widgetIcon(item.id);
              const isAdded = activeSet.has(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => (isAdded ? onRemove(item.id) : onAdd(item.id))}
                  className={cn(
                    "btn-press card-interactive group flex flex-col justify-between rounded-xl border p-3.5 text-left transition-colors",
                    isAdded
                      ? "border-[var(--border-strong)] bg-[var(--bg-elevated)]/80"
                      : "border-[var(--border-hairline)] bg-[var(--bg-canvas)]/65 hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]/60"
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                        style={{ color: item.accent }}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                          {item.title}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[10.5px] text-[var(--text-subtle)]">
                          <span>{item.category}</span>
                          <span className="font-mono-tech rounded bg-[var(--bg-surface)] px-1 py-0.25 text-[10px]">
                            {item.defaultW}×{item.defaultH}
                          </span>
                        </div>
                      </div>
                    </div>

                    <span
                      className={cn(
                        "inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-medium border",
                        isAdded
                          ? "border-[var(--tone-success)]/35 bg-[var(--tone-success)]/12 text-[var(--tone-success)]"
                          : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] group-hover:border-[var(--border-strong)] group-hover:text-[var(--text-primary)]"
                      )}
                    >
                      {isAdded ? (
                        <>
                          <Check className="h-3 w-3" />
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

                  <p className="mt-2.5 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                    {item.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ===========================
   INDIVIDUAL NEW WIDGETS
=========================== */

function formatRecoveryEta(sec: number): string {
  if (sec <= 0) return "Full";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h}h ${m}m to full` : `${m}m to full`;
}

export function StaminaTrackerWidget({
  notes,
  endfieldNotes,
  arknightsNotes,
  syncing,
  onRefresh,
  onOpenSettings,
}: {
  notes: HoyolabNotesResponse | null;
  endfieldNotes?: EndfieldNotesResponse | null;
  arknightsNotes?: ArknightsNotesResponse | null;
  syncing: boolean;
  onRefresh: () => void;
  onOpenSettings: () => void;
}) {
  const anyConnected = Boolean(
    notes?.connected || endfieldNotes?.connected || arknightsNotes?.connected
  );
  if (!anyConnected) {
    return (
      <div className="surface-card rounded-xl p-4 flex flex-col justify-between h-full">
        <div className="flex items-center justify-between">
          <h3 className="text-[13px] font-medium text-[var(--text-primary)]">
            Stamina, resin &amp; sanity
          </h3>
        </div>
        <div className="my-4 text-center">
          <p className="text-[12px] text-[var(--text-muted)]">
            Connect HoYoLAB, SKPort, or Yostar Passport in Settings to see live Resin, Trailblaze Power, Battery Charge, and Sanity here.
          </p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="btn-press mt-2.5 inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--bg-hover)] px-3 text-[11.5px] text-[var(--text-primary)] hover:brightness-110"
          >
            <span>Open Integrations</span>
            <ArrowUpRight className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  }

  const rows = [
    notes?.genshin && {
      id: "GenshinImpact" as GameId,
      label: "Original Resin",
      cur: notes.genshin.current_resin,
      max: notes.genshin.max_resin,
      eta: formatRecoveryEta(notes.genshin.resin_recovery_time),
      extra: `${notes.genshin.finished_task_num}/${notes.genshin.total_task_num} tasks`,
    },
    notes?.star_rail && {
      id: "StarRail" as GameId,
      label: "Trailblaze Power",
      cur: notes.star_rail.current_stamina,
      max: notes.star_rail.max_stamina,
      eta: formatRecoveryEta(notes.star_rail.stamina_recover_time),
      extra: `${notes.star_rail.current_train_score}/${notes.star_rail.max_train_score} training`,
    },
    notes?.zzz && {
      id: "ZenlessZoneZero" as GameId,
      label: "Battery Charge",
      cur: notes.zzz.energy_current,
      max: notes.zzz.energy_max,
      eta: formatRecoveryEta(notes.zzz.energy_restore_sec),
      extra: `${notes.zzz.vitality_current}/${notes.zzz.vitality_max} daily`,
    },
    endfieldNotes?.note && {
      id: "Endfield" as GameId,
      label: "Sanity",
      cur: endfieldNotes.note.current_sanity,
      max: endfieldNotes.note.max_sanity,
      eta: formatRecoveryEta(endfieldNotes.note.sanity_recovery_sec),
      extra: `${endfieldNotes.note.daily_activation}/${endfieldNotes.note.max_daily_activation} daily`,
    },
    arknightsNotes?.note && {
      id: "Arknights" as GameId,
      label: "Sanity",
      cur: arknightsNotes.note.current_ap,
      max: arknightsNotes.note.max_ap,
      eta: formatRecoveryEta(arknightsNotes.note.ap_recovery_sec),
      extra:
        arknightsNotes.note.recruit_finished > 0
          ? `${arknightsNotes.note.recruit_finished} recruit ready`
          : `Lv.${arknightsNotes.note.level}`,
    },
  ].filter(Boolean) as Array<{
    id: GameId;
    label: string;
    cur: number;
    max: number;
    eta: string;
    extra: string;
  }>;

  return (
    <div className="surface-card rounded-xl p-4 h-full flex flex-col overflow-hidden">
      <div className="flex items-center justify-between mb-3 shrink-0">
        <h3 className="text-[13px] font-medium text-[var(--text-primary)]">
          Stamina, resin &amp; sanity
        </h3>
        <button
          type="button"
          onClick={onRefresh}
          disabled={syncing}
          title="Refresh HoYoLAB notes"
          className="btn-press inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
        >
          <RefreshCw className={cn("h-3 w-3", syncing ? "animate-spin" : "")} />
        </button>
      </div>

      <div className="space-y-2 flex-1 overflow-y-auto pr-0.5">
        {rows.map((r) => {
          const meta = GAMES[r.id];
          const pct = Math.min(100, Math.round((r.cur / Math.max(1, r.max)) * 100));
          return (
            <div key={r.id}>
              <div className="flex items-center justify-between gap-2 text-[11.5px]">
                <span className="flex items-center gap-1.5 font-medium text-[var(--text-primary)] min-w-0">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: meta.accent }}
                  />
                  <span className="truncate">{meta.shortName}</span>
                  <span className="tabular-nums-ui text-[10.5px] font-normal text-[var(--text-subtle)] truncate">
                    {r.extra}
                  </span>
                </span>
                <span className="tabular-nums-ui shrink-0 text-[11px] text-[var(--text-secondary)]">
                  <span className="font-medium">{r.cur}/{r.max}</span>
                  <span className="ml-1.5 text-[10px] text-[var(--text-subtle)]">
                    {r.eta}
                  </span>
                </span>
              </div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-sidebar)]">
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{ width: `${pct}%`, backgroundColor: meta.accent }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function QuickRoutinesWidget({
  routines,
  isRunning,
  onRunRoutine,
  onOpenRoutines,
}: {
  routines: RoutineDocument[];
  isRunning: boolean;
  onRunRoutine: (id: string) => void;
  onOpenRoutines: () => void;
}) {
  return (
    <div className="surface-card rounded-xl p-4 h-full flex flex-col overflow-hidden">
      <div className="flex items-center justify-between mb-2 shrink-0">
        <div className="flex items-center gap-2">
          <Workflow className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <h3 className="text-[13px] font-medium text-[var(--text-primary)]">
            Quick routines
          </h3>
        </div>
        <button
          type="button"
          onClick={onOpenRoutines}
          className="btn-press inline-flex items-center gap-1 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <span>Open builder</span>
          <ArrowUpRight className="h-3 w-3" />
        </button>
      </div>

      {/* Flattened rows directly inside container — no nested bordered cards */}
      <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)] -mx-1.5">
        {routines.slice(0, 4).map((r) => {
          const trig = r.nodes.find((n) => n.type === "trigger");
          const mode = (trig?.data?.mode as string) || "manual";
          const time = (trig?.data?.time as string) || "04:00";
          const gameCount = r.nodes.filter((n) => n.type === "game").length;
          const RIcon = getRoutineIconComponent(r.icon);
          const rColor = getRoutineColor(r.color);
          return (
            <div
              key={r.id}
              className="flex items-center justify-between gap-2 rounded-lg px-2 py-2 transition-colors hover:bg-[var(--bg-hover)]/65"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                  style={{
                    backgroundColor: `${rColor}1a`,
                    color: rColor,
                  }}
                >
                  <RIcon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                      {r.name}
                    </span>
                    {r.isDefault && (
                      <Star className="h-3 w-3 shrink-0 text-[var(--tone-warning)] fill-[var(--tone-warning)]" />
                    )}
                  </div>
                  <div className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                    {gameCount} game{gameCount === 1 ? "" : "s"},{" "}
                    {mode === "manual"
                      ? "manual"
                      : mode === "logon"
                      ? "at sign-in"
                      : `daily at ${time}`}
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => onRunRoutine(r.id)}
                className="btn-press inline-flex h-7 items-center gap-1 rounded-md bg-[var(--bg-elevated)] pl-2 pr-2.5 text-[11.5px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
              >
                <Play className="h-2.5 w-2.5 translate-x-[0.5px] fill-current" />
                <span>Run</span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const SERVER_OFFSETS: Record<string, { label: string; utcOffsetHours: number }> = {
  asia: { label: "Asia / SAR", utcOffsetHours: 8 },
  america: { label: "America", utcOffsetHours: -5 },
  europe: { label: "Europe", utcOffsetHours: 1 },
};

function computeResetRemaining(utcOffsetHours: number) {
  // HoYo daily reset is 04:00 server time; weekly reset is Monday 04:00 server time
  const nowMs = Date.now();
  const offsetMs = utcOffsetHours * 3600 * 1000;
  const serverNow = new Date(nowMs + offsetMs);

  const nextDaily = new Date(serverNow);
  nextDaily.setUTCHours(4, 0, 0, 0);
  if (nextDaily.getTime() <= serverNow.getTime()) {
    nextDaily.setUTCDate(nextDaily.getUTCDate() + 1);
  }
  const dailyDiffSec = Math.max(
    0,
    Math.floor((nextDaily.getTime() - serverNow.getTime()) / 1000)
  );

  // Weekly: Monday (1) 04:00 server time
  const nextWeekly = new Date(nextDaily);
  const dow = nextWeekly.getUTCDay(); // 0=Sun, 1=Mon
  const daysToMon = (8 - dow) % 7;
  if (daysToMon > 0) {
    nextWeekly.setUTCDate(nextWeekly.getUTCDate() + daysToMon);
  }
  const weeklyDiffSec = Math.max(
    0,
    Math.floor((nextWeekly.getTime() - serverNow.getTime()) / 1000)
  );

  const fmtHms = (s: number) => {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  };
  const wDays = Math.floor(weeklyDiffSec / 86400);
  const wHours = Math.floor((weeklyDiffSec % 86400) / 3600);

  return {
    daily: fmtHms(dailyDiffSec),
    weekly: `${wDays}d ${wHours}h`,
  };
}

const ROLLING_DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export function RollingCounter({
  value,
  className,
}: {
  value: string;
  className?: string;
}) {
  // Split into digit runs and static separators so each digit rolls smoothly in place
  const tokens = value.match(/\d+|[^\d]+/g) ?? [value];

  return (
    <span
      className={cn("tabular-nums-ui inline-flex items-center", className)}
      aria-label={value}
    >
      {tokens.map((token, tIdx) => {
        if (!/^\d+$/.test(token)) {
          return (
            <span
              key={`sep-${tIdx}`}
              aria-hidden="true"
              className="inline-flex h-[24px] items-center leading-[24px] whitespace-pre"
            >
              {token}
            </span>
          );
        }
        const chars = token.split("");
        return (
          <span key={`num-${tIdx}`} className="inline-flex items-center">
            {chars.map((ch, idx) => {
              const digit = Number(ch);
              // Key from right within each numeric run so 1h -> 14h rolls ones smoothly
              const posFromRight = chars.length - 1 - idx;
              return (
                <span
                  key={`${tIdx}-d${posFromRight}`}
                  aria-hidden="true"
                  className="rolling-digit-window"
                >
                  <span
                    className="rolling-digit-track"
                    style={{
                      transform: `translateY(-${digit * 24}px)`,
                    }}
                  >
                    {ROLLING_DIGITS.map((d) => (
                      <span key={d} className="rolling-digit-cell">
                        {d}
                      </span>
                    ))}
                  </span>
                </span>
              );
            })}
          </span>
        );
      })}
    </span>
  );
}

export function ResetCountdownsWidget() {
  const [region, setRegion] = useState<"asia" | "america" | "europe">(() => {
    const saved = localStorage.getItem("halcyon.widget.serverRegion");
    if (saved === "asia" || saved === "america" || saved === "europe") return saved;
    return "asia";
  });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  void tick;
  const info = SERVER_OFFSETS[region];
  const { daily, weekly } = computeResetRemaining(info.utcOffsetHours);

  return (
    <div className="surface-card rounded-xl p-4 h-full flex flex-col justify-between">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Timer className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <h3 className="text-[13px] font-medium text-[var(--text-primary)]">
            Server resets
          </h3>
        </div>
        <SegmentedControl
          size="sm"
          value={region}
          onChange={(r) => {
            setRegion(r);
            localStorage.setItem("halcyon.widget.serverRegion", r);
          }}
          options={[
            { id: "asia", label: "Asia" },
            { id: "america", label: "NA" },
            { id: "europe", label: "EU" },
          ]}
        />
      </div>

      {/* Flattened 2-column split separated by a quiet divider — no nested bordered boxes */}
      <div className="my-2 grid grid-cols-2 divide-x divide-[var(--border-hairline)] rounded-lg bg-[var(--bg-sidebar)]/70 py-3">
        <div className="px-3.5">
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span>Daily reset</span>
            <span className="font-mono-tech text-[10.5px] text-[var(--text-subtle)]">
              04:00
            </span>
          </div>
          <div className="mt-1 text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            <RollingCounter value={daily} />
          </div>
        </div>
        <div className="px-3.5">
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span>Weekly reset</span>
            <span className="font-mono-tech text-[10.5px] text-[var(--text-subtle)]">
              Mon
            </span>
          </div>
          <div className="mt-1 text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            <RollingCounter value={weekly} />
          </div>
        </div>
      </div>

      <div className="text-[11px] text-[var(--text-subtle)]">
        {info.label} servers — Genshin, Star Rail, ZZZ, Endfield
        {region === "asia" ? " (NIKKE matches)" : ""}
      </div>
    </div>
  );
}

export function TodayProgressWidget({
  enabledGames,
  history,
}: {
  enabledGames: GameId[];
  history: RunHistoryResponse;
}) {
  const now = new Date();
  const isToday = (iso?: string | null) => {
    if (!iso) return false;
    const d = new Date(iso);
    return (
      !Number.isNaN(d.getTime()) &&
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate()
    );
  };

  const todayMap: Partial<Record<GameId, { ok: boolean; sec: number }>> = {};
  const allRuns = [...(history.latest ? [history.latest] : []), ...history.runs];
  for (const run of allRuns) {
    if (!isToday(run.timestamp)) continue;
    for (const r of run.results) {
      const id = r.game as GameId;
      if (!(id in GAMES) || todayMap[id]) continue;
      todayMap[id] = { ok: r.status === "success", sec: r.duration_sec ?? 0 };
    }
  }

  const activeList = GAME_LIST.filter((g) => enabledGames.includes(g.id));
  const doneCount = activeList.filter((g) => todayMap[g.id]?.ok).length;
  const totalSec = Object.values(todayMap).reduce((s, x) => s + (x?.sec ?? 0), 0);
  const pct =
    activeList.length > 0 ? Math.round((doneCount / activeList.length) * 100) : 0;

  return (
    <div className="surface-card rounded-xl p-4 h-full flex flex-col justify-between">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <h3 className="text-[13px] font-medium text-[var(--text-primary)]">
            Today&apos;s completion
          </h3>
        </div>
        <span className="tabular-nums-ui text-[11.5px] text-[var(--text-muted)]">
          {totalSec > 0 ? formatDuration(totalSec) : "0s"}
        </span>
      </div>

      <div className="flex items-center gap-4">
        <div className="relative flex h-14 w-14 shrink-0 items-center justify-center">
          <svg className="h-14 w-14 -rotate-90" viewBox="0 0 48 48">
            <circle
              cx="24"
              cy="24"
              r="20"
              fill="none"
              stroke="var(--bg-sidebar)"
              strokeWidth="4"
            />
            <circle
              cx="24"
              cy="24"
              r="20"
              fill="none"
              stroke="var(--tone-success)"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={`${(pct / 100) * 125.6} 125.6`}
            />
          </svg>
          <span className="tabular-nums-ui absolute text-[12px] font-semibold text-[var(--text-primary)]">
            {pct}%
          </span>
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          {activeList.map((g) => {
            const st = todayMap[g.id];
            return (
              <div
                key={g.id}
                className="flex items-center justify-between text-[11.5px]"
              >
                <span className="flex items-center gap-1.5 text-[var(--text-secondary)] truncate">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: g.accent }}
                  />
                  <span>{g.shortName}</span>
                </span>
                <span
                  className={cn(
                    "text-[11px]",
                    st?.ok
                      ? "text-[var(--tone-success)]"
                      : st
                      ? "text-[var(--tone-warning)]"
                      : "text-[var(--text-subtle)]"
                  )}
                >
                  {st?.ok ? "Done" : st ? "Check" : "Pending"}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function BotHealthWidget({
  scan,
  updates,
  onOpenUpdates,
}: {
  scan: EnvironmentScan | null;
  updates: BotUpdateInfo[] | null;
  onOpenUpdates: () => void;
}) {
  const availUpdates = updates?.filter((u) => u.update_available).length ?? 0;

  return (
    <div className="surface-card rounded-xl p-4 h-full flex flex-col justify-between overflow-hidden">
      <div className="flex items-center justify-between mb-2 shrink-0">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <h3 className="text-[13px] font-medium text-[var(--text-primary)]">
            Bot health &amp; updates
          </h3>
        </div>
        <button
          type="button"
          onClick={onOpenUpdates}
          className="btn-press inline-flex items-center gap-1 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <span>{availUpdates > 0 ? `${availUpdates} update${availUpdates === 1 ? "" : "s"}` : "Updates"}</span>
          <ArrowUpRight className="h-3 w-3" />
        </button>
      </div>

      {/* Flattened divider rows — no nested bordered boxes */}
      <div className="divide-y divide-[var(--border-subtle)]">
        {GAME_LIST.map((g) => {
          const probe = scan?.games.find((p) => p.id === g.id);
          const upd = updates?.find((u) => u.id === g.id);
          return (
            <div
              key={g.id}
              className="flex items-center justify-between py-2 text-[12px]"
            >
              <span className="flex items-center gap-2 text-[var(--text-primary)]">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: g.accent }}
                />
                <span>{g.botName}</span>
              </span>
              <span
                className={cn(
                  "text-[11px]",
                  !probe?.bot_detected
                    ? "text-[var(--tone-error)]"
                    : upd?.update_available
                    ? "text-[var(--tone-warning)]"
                    : "text-[var(--tone-success)]"
                )}
              >
                {!probe
                  ? "Scanning..."
                  : !probe.bot_detected
                  ? "Missing"
                  : upd?.update_available
                  ? `Update ${upd.latest_version ?? ""}`
                  : "Ready"}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

const STORAGE_NOTES = "halcyon.widget.checklist.v1";

export function QuickNotesWidget() {
  const [items, setItems] = useState<ChecklistItem[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_NOTES);
      if (raw) return JSON.parse(raw) as ChecklistItem[];
    } catch {
      // ignore
    }
    return [
      { id: "1", text: "Check weekly bosses before Monday reset", done: false },
      { id: "2", text: "Spend HoYoLAB overflow resin / battery", done: false },
    ];
  });
  const [draft, setDraft] = useState("");

  const persist = (next: ChecklistItem[]) => {
    setItems(next);
    localStorage.setItem(STORAGE_NOTES, JSON.stringify(next));
  };

  const addItem = () => {
    const t = draft.trim();
    if (!t) return;
    persist([...items, { id: String(Date.now()), text: t, done: false }]);
    setDraft("");
  };

  return (
    <div className="surface-card rounded-xl p-4 h-full flex flex-col overflow-hidden">
      <div className="flex items-center justify-between mb-2 shrink-0">
        <div className="flex items-center gap-2">
          <StickyNote className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <h3 className="text-[13px] font-medium text-[var(--text-primary)]">
            Farming checklist
          </h3>
        </div>
        <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
          {items.filter((i) => i.done).length}/{items.length}
        </span>
      </div>

      <div className="flex-1 divide-y divide-[var(--border-subtle)] overflow-y-auto pr-0.5">
        {items.map((item) => (
          <div
            key={item.id}
            className="group flex items-center justify-between gap-2 py-1.5 text-[12px]"
          >
            <button
              type="button"
              role="checkbox"
              aria-checked={item.done}
              onClick={() =>
                persist(
                  items.map((x) =>
                    x.id === item.id ? { ...x, done: !x.done } : x
                  )
                )
              }
              className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
            >
              <span
                className={cn(
                  "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors duration-150",
                  item.done
                    ? "border-[var(--tone-success)] bg-[var(--tone-success)] text-[#131215]"
                    : "border-[var(--border-strong)] bg-[var(--bg-sidebar)] group-hover:border-[var(--text-muted)]"
                )}
              >
                {item.done && <Check className="h-2.5 w-2.5 stroke-[3]" />}
              </span>
              <span
                className={cn(
                  "truncate",
                  item.done
                    ? "line-through text-[var(--text-subtle)]"
                    : "text-[var(--text-secondary)]"
                )}
              >
                {item.text}
              </span>
            </button>
            <button
              type="button"
              onClick={() => persist(items.filter((x) => x.id !== item.id))}
              aria-label="Remove item"
              className="opacity-0 group-hover:opacity-100 text-[var(--text-subtle)] hover:text-[var(--tone-error)]"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          addItem();
        }}
        className="mt-2 flex items-center gap-1.5 shrink-0"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Add farming goal..."
          className="h-7 flex-1 rounded-lg bg-[var(--bg-sidebar)] px-2.5 text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:ring-1 focus:ring-[var(--border-strong)]"
        />
        <button
          type="submit"
          aria-label="Add checklist item"
          className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
}

export function DailyCheckinsWidget({
  hoyolabCheckin,
  endfieldNotes,
  claimingGame,
  onClaimHoyolab,
  onClaimEndfield,
  onClaimAll,
  onOpenSettings,
}: {
  hoyolabCheckin?: HoyolabCheckinStatus | null;
  endfieldNotes?: EndfieldNotesResponse | null;
  claimingGame?: string | null;
  onClaimHoyolab?: (game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero") => Promise<void>;
  onClaimEndfield?: () => Promise<void>;
  onClaimAll?: () => Promise<void>;
  onOpenSettings: () => void;
}) {
  const rows: Array<{
    id: "GenshinImpact" | "StarRail" | "ZenlessZoneZero" | "Endfield";
    label: string;
    source: string;
    accent: string;
    connected: boolean;
    signed: boolean;
    totalDays: number;
    onClaim?: () => Promise<void>;
  }> = [
    {
      id: "GenshinImpact",
      label: "Genshin Impact",
      source: "HoYoLAB",
      accent: GAMES.GenshinImpact.accent,
      connected: Boolean(hoyolabCheckin?.connected && hoyolabCheckin.genshin),
      signed: Boolean(hoyolabCheckin?.genshin?.signed),
      totalDays: hoyolabCheckin?.genshin?.total_days ?? 0,
      onClaim: onClaimHoyolab ? () => onClaimHoyolab("GenshinImpact") : undefined,
    },
    {
      id: "StarRail",
      label: "Honkai: Star Rail",
      source: "HoYoLAB",
      accent: GAMES.StarRail.accent,
      connected: Boolean(hoyolabCheckin?.connected && hoyolabCheckin.star_rail),
      signed: Boolean(hoyolabCheckin?.star_rail?.signed),
      totalDays: hoyolabCheckin?.star_rail?.total_days ?? 0,
      onClaim: onClaimHoyolab ? () => onClaimHoyolab("StarRail") : undefined,
    },
    {
      id: "ZenlessZoneZero",
      label: "Zenless Zone Zero",
      source: "HoYoLAB",
      accent: GAMES.ZenlessZoneZero.accent,
      connected: Boolean(hoyolabCheckin?.connected && hoyolabCheckin.zzz),
      signed: Boolean(hoyolabCheckin?.zzz?.signed),
      totalDays: hoyolabCheckin?.zzz?.total_days ?? 0,
      onClaim: onClaimHoyolab ? () => onClaimHoyolab("ZenlessZoneZero") : undefined,
    },
    {
      id: "Endfield",
      label: "Arknights: Endfield",
      source: "SKPort",
      accent: GAMES.Endfield.accent,
      connected: Boolean(endfieldNotes?.connected && endfieldNotes.note),
      signed: Boolean(endfieldNotes?.note?.attendance_done),
      totalDays: endfieldNotes?.note?.attendance_days ?? 0,
      onClaim: onClaimEndfield,
    },
  ];

  const connectedRows = rows.filter((r) => r.connected);
  const pendingCount = connectedRows.filter((r) => !r.signed).length;
  const anyClaiming = Boolean(claimingGame);

  return (
    <div className="surface-card rounded-xl p-4 h-full flex flex-col overflow-hidden">
      <div className="flex items-center justify-between gap-2 mb-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <CalendarCheck className="h-3.5 w-3.5 text-[var(--tone-success)] shrink-0" />
          <h3 className="text-[13px] font-medium text-[var(--text-primary)] truncate">
            Daily web check-ins
          </h3>
        </div>

        {connectedRows.length > 0 && pendingCount > 0 && onClaimAll ? (
          <button
            type="button"
            disabled={anyClaiming}
            onClick={() => void onClaimAll()}
            className="btn-press inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-[var(--btn-primary-bg)] px-2.5 text-[11px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
          >
            <span>{claimingGame === "All" ? "Claiming..." : `Claim all (${pendingCount})`}</span>
          </button>
        ) : connectedRows.length > 0 && pendingCount === 0 ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--tone-success)]/12 px-2 py-0.5 text-[10.5px] font-medium text-[var(--tone-success)] shrink-0">
            <Check className="h-2.5 w-2.5" />
            <span>All claimed</span>
          </span>
        ) : (
          <button
            type="button"
            onClick={onOpenSettings}
            className="btn-press text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0"
          >
            Connect
          </button>
        )}
      </div>

      {connectedRows.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center text-center px-2">
          <p className="text-[12px] text-[var(--text-muted)]">
            Connect HoYoLAB or SKPort in Settings for 1-click daily web rewards.
          </p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="btn-press mt-2.5 inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-3 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <span>Open Game Accounts</span>
            <ArrowUpRight className="h-3 w-3" />
          </button>
        </div>
      ) : (
        <div className="flex-1 divide-y divide-[var(--border-subtle)] overflow-y-auto pr-0.5 flex flex-col justify-center">
          {connectedRows.map((row) => {
            const busy = claimingGame === row.id || claimingGame === "All";
            return (
              <div
                key={row.id}
                className="flex items-center justify-between gap-2 py-1.5 text-[12px]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: row.accent }}
                  />
                  <span className="truncate font-medium text-[var(--text-secondary)]">
                    {row.label}
                  </span>
                  {row.totalDays > 0 && (
                    <span className="tabular-nums-ui text-[10.5px] text-[var(--text-subtle)] shrink-0">
                      Day {row.totalDays}
                    </span>
                  )}
                </div>

                {row.signed ? (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[var(--tone-success)] shrink-0">
                    <CheckCircle2 className="h-3 w-3" />
                    <span>Signed in</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={anyClaiming || !row.onClaim}
                    onClick={() => row.onClaim && void row.onClaim()}
                    className="btn-press inline-flex h-6 shrink-0 items-center rounded-md bg-[var(--bg-elevated)] px-2 text-[11px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)] disabled:opacity-45"
                  >
                    {busy ? "Claiming..." : "Claim"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function formatEndgameResetCountdown(endTimeSec: number): {
  label: string;
  urgent: boolean;
} {
  if (!endTimeSec || endTimeSec <= 0) {
    return { label: "—", urgent: false };
  }
  const diffSec = endTimeSec - Math.floor(Date.now() / 1000);
  if (diffSec <= 0) {
    return { label: "Resetting", urgent: true };
  }
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  if (days > 0) {
    return { label: `${days}d ${hours}h left`, urgent: days < 2 };
  }
  if (hours > 0) {
    return { label: `${hours}h ${mins}m left`, urgent: true };
  }
  return { label: `${mins}m left`, urgent: true };
}

function nextMondayResetUnixSec(utcOffsetHours: number): number {
  const nowMs = Date.now();
  const offsetMs = utcOffsetHours * 3600_000;
  const serverNow = new Date(nowMs + offsetMs);
  const day = serverNow.getUTCDay(); // 0=Sun, 1=Mon
  const daysUntilMon = (8 - day) % 7;
  const target = new Date(
    Date.UTC(
      serverNow.getUTCFullYear(),
      serverNow.getUTCMonth(),
      serverNow.getUTCDate() + daysUntilMon,
      4,
      0,
      0
    )
  );
  if (target.getTime() <= serverNow.getTime()) {
    target.setUTCDate(target.getUTCDate() + 7);
  }
  return Math.floor((target.getTime() - offsetMs) / 1000);
}

export function EndgameTrackerWidget({
  endgame,
  arknightsNotes,
  syncing,
  onRefresh,
  onOpenSettings,
}: {
  endgame?: EndgameSummaryResponse | null;
  arknightsNotes?: ArknightsNotesResponse | null;
  syncing?: boolean;
  onRefresh?: () => void;
  onOpenSettings: () => void;
}) {
  const combinedModes = [...(endgame?.modes ?? [])];
  if (
    arknightsNotes?.connected &&
    arknightsNotes.note &&
    (arknightsNotes.note.weekly_orundum_max ?? 0) > 0
  ) {
    const cur = arknightsNotes.note.weekly_orundum_current ?? 0;
    const max = arknightsNotes.note.weekly_orundum_max ?? 1800;
    combinedModes.push({
      id: "ak_annihilation",
      game: "Arknights",
      name: "Weekly Annihilation",
      progress: cur,
      max_progress: max,
      progress_label: `${cur} / ${max}`,
      detail: "Orundum weekly cap",
      end_time: nextMondayResetUnixSec(-7),
      cleared: cur >= max,
    });
  }

  return (
    <div className="surface-card rounded-xl p-4 h-full flex flex-col overflow-hidden">
      <div className="flex items-center justify-between gap-2 mb-2.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Trophy className="h-3.5 w-3.5 text-[var(--tone-warning)] shrink-0" />
          <h3 className="text-[13px] font-medium text-[var(--text-primary)] truncate">
            Endgame &amp; resets
          </h3>
        </div>
        {onRefresh && (
          <button
            type="button"
            disabled={syncing}
            onClick={onRefresh}
            title="Refresh endgame status"
            className="btn-press inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            <RefreshCw className={cn("h-3 w-3", syncing ? "animate-spin" : "")} />
          </button>
        )}
      </div>

      {combinedModes.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center text-center px-2">
          <p className="text-[12px] text-[var(--text-muted)]">
            Connect HoYoLAB or Yostar Passport to track Spiral Abyss, MoC, Pure Fiction, Shiyu Defense &amp; reset timers.
          </p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="btn-press mt-2.5 inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-3 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <span>Open Game Accounts</span>
            <ArrowUpRight className="h-3 w-3" />
          </button>
        </div>
      ) : (
        <div className="flex-1 divide-y divide-[var(--border-subtle)] overflow-y-auto pr-0.5">
          {combinedModes.map((mode) => {
            const meta = GAMES[mode.game];
            const reset = formatEndgameResetCountdown(mode.end_time);
            const pct =
              mode.max_progress > 0
                ? Math.min(100, Math.round((mode.progress / mode.max_progress) * 100))
                : 0;
            return (
              <div
                key={mode.id}
                className="flex items-center justify-between gap-2.5 py-2 text-[11.5px]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: meta?.accent ?? "#9e9890" }}
                    />
                    <span className="font-medium text-[var(--text-primary)] truncate">
                      {mode.name}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2 text-[10.5px] text-[var(--text-subtle)]">
                    <span className="truncate">{mode.detail}</span>
                    <span
                      className={cn(
                        "tabular-nums-ui shrink-0",
                        !mode.cleared && reset.urgent
                          ? "text-[var(--tone-warning)]"
                          : "text-[var(--text-subtle)]"
                      )}
                    >
                      {reset.label}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="hidden sm:block h-1.5 w-10 overflow-hidden rounded-full bg-[var(--bg-sidebar)]">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: mode.cleared
                          ? "var(--tone-success)"
                          : meta?.accent ?? "var(--tone-warning)",
                      }}
                    />
                  </div>
                  <span
                    className={cn(
                      "tabular-nums-ui text-[11px] font-medium min-w-[66px] text-right",
                      mode.cleared
                        ? "text-[var(--tone-success)]"
                        : "text-[var(--text-secondary)]"
                    )}
                  >
                    {mode.progress_label}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function LiveRunPillOrb({ color }: { color: string }) {
  return <ThinkingOrb variant="braille" color={color} />;
}
