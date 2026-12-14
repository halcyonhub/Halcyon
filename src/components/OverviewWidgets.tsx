import { memo, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Activity,
  ArrowUpRight,
  BatteryCharging,
  CalendarCheck,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Compass,
  Crosshair,
  Factory,
  Gamepad2,
  Gift,
  Hexagon,
  History,
  Image as ImageIcon,
  Inbox,
  Moon,
  Orbit,
  Play,
  Plus,
  Radar,
  RefreshCw,
  Repeat,
  Rocket,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  StickyNote,
  Target,
  Timer,
  Trash2,
  Trophy,
  Workflow,
  X,
  Zap,
  type IconComponent,
} from "./icons";
import { DitherTexture } from "./DitherTexture";
import { DotMatrixBar } from "./DotMatrixBar";
import { PixelLoader } from "./PixelLoader";
import { gentleEase, snappySpring } from "../lib/motion";
import { GameEnergyIcon } from "./GameEnergyIcon";
import {
  RollingCounter,
  RollingFraction,
  RollingValue,
} from "./RollingMetrics";
import { SegmentedControl } from "./SegmentedControl";
import { ThinkingOrb } from "./ThinkingOrb";
import { useLiveSecondClock, useVisibleInterval } from "../lib/liveStores";

export { RollingCounter } from "./RollingMetrics";
import {
  WidgetCalmState,
  WidgetFrame,
  formatEtaShort,
  type WidgetConfigProps,
  type WidgetSizeProps,
} from "./widgets/WidgetPrimitives";
import { getRoutineColor, getRoutineIconComponent } from "../lib/routineIcons";
import type { GridWidgetItem } from "../lib/overviewGrid";
import type {
  ArknightsNotesResponse,
  BotUpdateInfo,
  EndfieldNotesResponse,
  EndgameModeEntry,
  EndgameSummaryResponse,
  EnvironmentScan,
  FgoNotesResponse,
  GameRuntimeEntry,
  HoyolabCheckinStatus,
  HoyolabNotesResponse,
  MorimensNotesResponse,
  RoutineDocument,
  RunHistoryResponse,
  WuwaProfile,
} from "../lib/tauri";
import {
  AUTOMATED_GAME_LIST,
  GAMES,
  GAME_LIST,
  cn,
  collectLiveGameStamina,
  formatDuration,
  formatRecoveryEta,
  type GameId,
} from "../lib/utils";

export type OverviewWidgetId =
  | "game_genshin"
  | "game_hsr"
  | "game_zzz"
  | "game_endfield"
  | "game_arknights"
  | "game_nikke"
  | "game_morimens"
  | "game_wuwa"
  | "game_silverpalace"
  | "game_fgo"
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
  | "quick_notes"
  | "action_queue"
  | "launch_dock"
  | "playtime_pulse"
  | "daily_radar"
  | "currency_ledger"
  | "arknights_riic"
  | "automation_ops"
  | "live_screen";

export type OverviewWidgetInstance = GridWidgetItem;

export type WidgetCategory =
  | "Game Cards"
  | "Live Account"
  | "Automation"
  | "Desk & Timers";

export interface WidgetCatalogEntry {
  id: OverviewWidgetId;
  title: string;
  description: string;
  category: WidgetCategory;
  defaultW: number;
  defaultH: number;
  minW: number;
  maxW: number;
  minH: number;
  maxH: number;
  accent: string;
  isNew?: boolean;
}

export const GAME_WIDGET_TO_ID: Partial<Record<OverviewWidgetId, GameId>> = {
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

export function gameIdToWidgetId(gameId: GameId): OverviewWidgetId {
  if (gameId === "GenshinImpact") return "game_genshin";
  if (gameId === "StarRail") return "game_hsr";
  if (gameId === "Endfield") return "game_endfield";
  if (gameId === "Arknights") return "game_arknights";
  if (gameId === "Nikke") return "game_nikke";
  if (gameId === "Morimens") return "game_morimens";
  if (gameId === "WutheringWaves") return "game_wuwa";
  if (gameId === "SilverPalace") return "game_silverpalace";
  if (gameId === "FateGrandOrder") return "game_fgo";
  return "game_zzz";
}

export const WIDGET_CATALOG: WidgetCatalogEntry[] = [
  // Game Cards
  {
    id: "game_genshin",
    title: "Genshin Impact",
    description:
      "BetterGI game widget with Braille art, HoYoLAB resin, last run status, and quick launch.",
    category: "Game Cards",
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
    description:
      "March7thAssistant game widget with Braille art, Trailblaze Power, status, and quick launch.",
    category: "Game Cards",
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
    description:
      "OneDragon game widget with Braille art, Battery Charge, status, and quick launch.",
    category: "Game Cards",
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
    description:
      "MaaEnd game widget with Braille art, SKPort Sanity, status, and quick launch.",
    category: "Game Cards",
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
    description:
      "MAA game widget with Braille art, live Sanity, RIIC base & recruitment status, and quick launch.",
    category: "Game Cards",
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
    description:
      "NIKKEAutoScript game widget with Braille art, last run status, and quick launch.",
    category: "Game Cards",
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
    description:
      "Launcher-only Morimens card with live Eremora Keeper summary and quick Play button.",
    category: "Game Cards",
    defaultW: 2,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: GAMES.Morimens.accent,
  },
  {
    id: "game_wuwa",
    title: "Wuthering Waves",
    description:
      "Launcher-only Wuthering Waves card with live Waveplates, Rover summary, and quick Play button.",
    category: "Game Cards",
    defaultW: 2,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: GAMES.WutheringWaves.accent,
  },
  {
    id: "game_silverpalace",
    title: "Silver Palace",
    description:
      "Official launcher game widget with Braille art, local playtime, and quick launcher access.",
    category: "Game Cards",
    defaultW: 2,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: GAMES.SilverPalace.accent,
  },
  {
    id: "game_fgo",
    title: "Fate/Grand Order",
    description:
      "MaaFgo game widget with Braille art, Chaldea Master summary, Rayshift decks, and quick Run / Play.",
    category: "Game Cards",
    defaultW: 2,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: GAMES.FateGrandOrder.accent,
  },

  // Live Account
  {
    id: "action_queue",
    title: "Action queue",
    description:
      "Priority inbox for failed runs, near-cap stamina, unclaimed check-ins, rare recruitment tags, and expiring endgame.",
    category: "Live Account",
    defaultW: 6,
    defaultH: 1,
    minW: 3,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: "#d6b46a",
    isNew: true,
  },
  {
    id: "stamina_tracker",
    title: "Stamina, resin & sanity",
    description:
      "Live Resin, Trailblaze Power, Battery Charge, Waveplates, and Endfield/Arknights Sanity progress bars with recovery timers.",
    category: "Live Account",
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
    description:
      "Live Spiral Abyss, Imaginarium Theater, MoC, Pure Fiction, Apocalyptic Shadow, Shiyu, Annihilation & Morimens challenge progress.",
    category: "Live Account",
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
    description:
      "One-click HoYoLAB (Genshin, Star Rail, ZZZ) and SKPort (Endfield) daily attendance claims.",
    category: "Live Account",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: "#82be90",
  },
  {
    id: "pity_tracker",
    title: "Banner pity",
    description:
      "Live 5★ / S-Rank pity counts and 50/50 status synced from your local PC game webcache.",
    category: "Live Account",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: "#a696d6",
  },
  {
    id: "daily_radar",
    title: "Daily radar",
    description:
      "Passive timers and side chores across Genshin, Star Rail, ZZZ, Endfield, Arknights, and Wuthering Waves.",
    category: "Live Account",
    defaultW: 3,
    defaultH: 2,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 3,
    accent: "#6db8ae",
    isNew: true,
  },
  {
    id: "currency_ledger",
    title: "Currency ledger",
    description:
      "Monthly HoYoLAB income with pull equivalents alongside your Arknights and NIKKE currency stash.",
    category: "Live Account",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: "#d6b46a",
    isNew: true,
  },
  {
    id: "arknights_riic",
    title: "Arknights RIIC & recruit",
    description:
      "Live RIIC base drones, mastery training, operator fatigue, and all four public recruitment slots.",
    category: "Live Account",
    defaultW: 3,
    defaultH: 2,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: GAMES.Arknights.accent,
    isNew: true,
  },
  {
    id: "redeem_codes",
    title: "Redeem codes",
    description:
      "Active livestream & promo codes with 1-click HoYoLAB redemption for Genshin, Star Rail, and ZZZ.",
    category: "Live Account",
    defaultW: 3,
    defaultH: 2,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 3,
    accent: "#d6b46a",
  },

  // Automation
  {
    id: "launch_dock",
    title: "Quick launch",
    description:
      "Compact all-games command dock with live stamina readouts, session clocks, and instant Play / Run controls.",
    category: "Automation",
    defaultW: 6,
    defaultH: 1,
    minW: 3,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: "#75a3cf",
    isNew: true,
  },
  {
    id: "quick_routines",
    title: "Quick routines",
    description:
      "One-click launch cards for your saved Visual Routines and weekly presets.",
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
    id: "today_progress",
    title: "Today's completion",
    description:
      "At-a-glance daily completion ring, total automation time today, and per-game badges.",
    category: "Automation",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: "#82be90",
  },
  {
    id: "recent_runs",
    title: "Recent runs",
    description:
      "History feed of your latest daily & routine executions with instant log access.",
    category: "Automation",
    defaultW: 6,
    defaultH: 1,
    minW: 3,
    maxW: 6,
    minH: 1,
    maxH: 3,
    accent: "#9e9890",
  },
  {
    id: "captures",
    title: "Latest completion captures",
    description:
      "Most recent completion screenshots from all your automated games.",
    category: "Automation",
    defaultW: 6,
    defaultH: 1,
    minW: 3,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: "#82be90",
  },
  {
    id: "bot_health",
    title: "Bot health & updates",
    description:
      "Checks installed bots, runner script availability, and pending bot updates.",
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
    id: "automation_ops",
    title: "Automation ops",
    description:
      "Live schedule status, Tailscale remote toggle, Discord quiet controls, stamina digest, and process cleanup.",
    category: "Automation",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: "#82be90",
    isNew: true,
  },
  {
    id: "live_screen",
    title: "Live screen",
    description:
      "On-demand or timed desktop snapshot preview to check running bots locally or over Tailscale.",
    category: "Automation",
    defaultW: 3,
    defaultH: 2,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 3,
    accent: "#75a3cf",
    isNew: true,
  },

  // Desk & Timers
  {
    id: "playtime_pulse",
    title: "Playtime",
    description:
      "Live active session clocks, today / 7d / all-time playtime bars, and 7-day activity sparklines.",
    category: "Desk & Timers",
    defaultW: 3,
    defaultH: 2,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: "#82be90",
    isNew: true,
  },
  {
    id: "reset_countdowns",
    title: "Server resets",
    description:
      "Live countdowns to daily & weekly resets across Asia, America, and Europe servers.",
    category: "Desk & Timers",
    defaultW: 3,
    defaultH: 1,
    minW: 2,
    maxW: 6,
    minH: 1,
    maxH: 2,
    accent: "#6db8ae",
  },
  {
    id: "quick_notes",
    title: "Farming checklist",
    description:
      "Quick persistent checklist for domains, weekly bosses, and banner pull goals.",
    category: "Desk & Timers",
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
  { id: "recent_runs", x: 0, y: 3, w: 6, h: 1 },
];

export function widgetIcon(
  id: OverviewWidgetId | string,
  _accent?: string
): IconComponent {
  switch (id) {
    case "game_genshin":
      return Compass;
    case "game_hsr":
      return Orbit;
    case "game_zzz":
      return Zap;
    case "game_endfield":
      return Hexagon;
    case "game_arknights":
      return Crosshair;
    case "game_nikke":
      return Target;
    case "game_morimens":
      return Moon;
    case "game_wuwa":
      return Sparkles;
    case "game_silverpalace":
      return Clock;
    case "game_fgo":
      return Star;
    case "action_queue":
      return Inbox;
    case "stamina_tracker":
      return BatteryCharging;
    case "endgame_tracker":
      return Trophy;
    case "daily_checkins":
      return CalendarCheck;
    case "redeem_codes":
      return Gift;
    case "pity_tracker":
      return Sparkles;
    case "daily_radar":
      return Radar;
    case "currency_ledger":
      return Coins;
    case "arknights_riic":
      return Factory;
    case "launch_dock":
      return Rocket;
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
    case "automation_ops":
      return SlidersHorizontal;
    case "live_screen":
      return Camera;
    case "playtime_pulse":
      return Activity;
    case "quick_notes":
      return StickyNote;
    default:
      return Gamepad2;
  }
}

const WIDGET_CATEGORY_OPTIONS: readonly {
  id: "All" | WidgetCategory;
  label: string;
}[] = [
  { id: "All", label: "All" },
  { id: "Game Cards", label: "Game Cards" },
  { id: "Live Account", label: "Live Account" },
  { id: "Automation", label: "Automation" },
  { id: "Desk & Timers", label: "Desk & Timers" },
];

const SERVER_REGION_OPTIONS: readonly {
  id: ServerRegionKey;
  label: string;
}[] = [
  { id: "Asia", label: "Asia" },
  { id: "NA", label: "NA" },
  { id: "EU", label: "EU" },
];

const ENDGAME_FILTER_OPTIONS: readonly {
  id: "all" | "pending";
  label: string;
}[] = [
  { id: "all", label: "All" },
  { id: "pending", label: "Pending" },
];

/* ===========================
   INTUITIVE ADD WIDGET GALLERY MODAL (Backwards-compatible)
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
  const [cat, setCat] = useState<"All" | WidgetCategory>("All");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const activeSet = new Set(activeWidgets.map((w) => w.id));
  const filtered = WIDGET_CATALOG.filter(
    (w) => cat === "All" || w.category === cat
  );

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="add-widget-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: gentleEase }}
          onClick={onClose}
          className="fixed inset-0 z-[65] flex items-center justify-center bg-black/58 p-4"
        >
          <motion.div
            key="add-widget-dialog"
            initial={{ opacity: 0, scale: 0.96, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 4 }}
            transition={snappySpring}
            onClick={(e) => e.stopPropagation()}
            className="surface-card relative flex max-h-[82vh] w-full max-w-[740px] flex-col overflow-hidden rounded-2xl border border-white/[0.07] bg-[var(--bg-sidebar)] shadow-[var(--shadow-modal)]"
          >
            <DitherTexture
              variant="sidebar"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-32 w-full opacity-70"
            />
            {/* Header */}
            <div className="surface-dot-grid relative z-10 flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
              <div className="relative z-10">
                <h2 className="text-[14.5px] font-medium text-[var(--text-primary)]">
                  Add widgets to Overview
                </h2>
                <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                  Click any widget to add or remove it from your dashboard grid.
                </p>
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={onClose}
                aria-label="Close widget gallery"
                className="relative z-10 inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </motion.button>
            </div>

            {/* Category Filter */}
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] bg-[var(--bg-canvas)]/55 px-5 py-2.5">
              <SegmentedControl
                value={cat}
                onChange={setCat}
                variant="primary"
                options={WIDGET_CATEGORY_OPTIONS}
              />
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={onResetDefaults}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[var(--bg-surface)] px-2.5 text-[11.5px] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset default layout</span>
              </motion.button>
            </div>

            {/* Visual 2-Column Widget Picker Grid */}
            <div className="relative z-10 flex-1 overflow-y-auto p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filtered.map((item) => {
                  const Icon = widgetIcon(item.id, item.accent);
                  const isAdded = activeSet.has(item.id);
                  return (
                    <motion.button
                      key={item.id}
                      type="button"
                      whileTap={{ scale: 0.985 }}
                      onClick={() => (isAdded ? onRemove(item.id) : onAdd(item.id))}
                      className={cn(
                        "card-interactive group flex flex-col justify-between rounded-xl border p-3.5 text-left transition-colors",
                        isAdded
                          ? "border-[var(--border-strong)] bg-[var(--bg-elevated)]/80"
                          : "border-white/[0.07] bg-[var(--bg-canvas)]/65 hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]/60"
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.07] bg-[var(--bg-surface)]"
                            style={{ color: item.accent }}
                          >
                            <Icon className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                                {item.title}
                              </span>
                              {item.isNew && (
                                <span className="shrink-0 rounded-full bg-[var(--tone-info)]/14 px-1.5 py-0.25 text-[9.5px] font-medium text-[var(--tone-info)]">
                                  New
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 flex items-center gap-2 text-[10.5px] text-[var(--text-subtle)]">
                              <span>{item.category}</span>
                              <span className="font-mono-tech tabular-nums-ui rounded bg-[var(--bg-surface)] px-1 py-0.25 text-[10px]">
                                {item.defaultW}×{item.defaultH}
                              </span>
                            </div>
                          </div>
                        </div>

                        <span
                          className={cn(
                            "status-pill-subtle h-6 shrink-0 text-[11px]",
                            isAdded
                              ? "border-[var(--tone-success)]/35 bg-[var(--tone-success)]/12 text-[var(--tone-success)]"
                              : "border-white/[0.07] bg-[var(--bg-surface)] text-[var(--text-secondary)] group-hover:border-[var(--border-strong)] group-hover:text-[var(--text-primary)]"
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
                    </motion.button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ===========================
   1. STAMINA TRACKER WIDGET
=========================== */

export interface StaminaTrackerWidgetProps
  extends WidgetSizeProps,
    WidgetConfigProps {
  notes: HoyolabNotesResponse | null;
  endfieldNotes?: EndfieldNotesResponse | null;
  arknightsNotes?: ArknightsNotesResponse | null;
  wuwaProfile?: WuwaProfile | null;
  fgoProfile?: FgoNotesResponse | null;
  anyAccountConnected?: boolean;
  enabledGames?: GameId[];
  syncing: boolean;
  onRefresh: () => void;
  onOpenSettings: () => void;
  onSelectGame?: (g: GameId) => void;
}

export const StaminaTrackerWidget = memo(function StaminaTrackerWidget({
  cols = 3,
  rows = 2,
  config,
  notes,
  endfieldNotes,
  arknightsNotes,
  wuwaProfile,
  fgoProfile,
  anyAccountConnected,
  enabledGames,
  syncing,
  onRefresh,
  onOpenSettings,
  onSelectGame,
}: StaminaTrackerWidgetProps) {
  const [elapsedSec, setElapsedSec] = useState(0);
  const syncedAtMsRef = useRef<number>(Date.now());

  // Reset live ETA drift whenever fresh data arrives
  useEffect(() => {
    syncedAtMsRef.current = Date.now();
    setElapsedSec(0);
  }, [
    notes?.fetched_at,
    endfieldNotes?.fetched_at,
    arknightsNotes?.fetched_at,
    wuwaProfile?.fetched_at,
    fgoProfile?.fetched_at,
    notes?.genshin?.resin_recovery_time,
    notes?.star_rail?.stamina_recover_time,
    notes?.zzz?.energy_restore_sec,
    endfieldNotes?.note?.sanity_recovery_sec,
    arknightsNotes?.note?.ap_recovery_sec,
    wuwaProfile?.waveplates_recover_ts,
    wuwaProfile?.waveplates,
    fgoProfile?.profile?.ap?.updated_at,
    fgoProfile?.profile?.ap?.current_ap,
    fgoProfile?.profile?.ap?.max_ap,
    fgoProfile?.profile?.ap?.secs_until_full,
  ]);

  const anyConnected = Boolean(
    anyAccountConnected ||
      notes?.connected ||
      endfieldNotes?.connected ||
      arknightsNotes?.connected ||
      wuwaProfile?.connected ||
      fgoProfile?.connected
  );

  // Live 1-minute client-side tick decrementing remaining ETA seconds (pauses while hidden)
  useVisibleInterval(
    () => {
      setElapsedSec(
        Math.max(0, Math.floor((Date.now() - syncedAtMsRef.current) / 1000))
      );
    },
    anyConnected ? 60_000 : null,
    true
  );

  const sortMode = config?.sort === "game" ? "game" : "soonest";
  const showExtras = config?.showExtras !== false;

  const entries = useMemo(() => {
    const enabledSet = enabledGames ? new Set(enabledGames) : null;
    const nowMs = syncedAtMsRef.current + elapsedSec * 1000;
    const snapshots = collectLiveGameStamina(
      {
        hoyolabNotes: notes,
        endfieldNotes,
        arknightsNotes,
        wuwaProfile,
        fgoProfile,
      },
      { enabledSet, elapsedSec, nowMs }
    );

    const list = snapshots.map((s) => {
      let extra = "";
      let extraHighlight = false;
      let pill: string | undefined;

      if (s.id === "GenshinImpact" && notes?.genshin) {
        const g = notes.genshin;
        extra = g.transformer_ready
          ? "Transformer ready"
          : `${g.finished_task_num}/${g.total_task_num} tasks`;
        extraHighlight = Boolean(g.transformer_ready);
      } else if (s.id === "StarRail" && notes?.star_rail) {
        const h = notes.star_rail;
        extra =
          h.current_reserve_stamina > 0
            ? `+${h.current_reserve_stamina} reserve`
            : `${h.current_train_score}/${h.max_train_score} training`;
        extraHighlight = h.current_reserve_stamina >= 240;
      } else if (s.id === "ZenlessZoneZero" && notes?.zzz) {
        const z = notes.zzz;
        extra = `${z.vitality_current}/${z.vitality_max} daily`;
      } else if (s.id === "Endfield" && endfieldNotes?.note) {
        const e = endfieldNotes.note;
        extra = `${e.daily_activation}/${e.max_daily_activation} daily`;
      } else if (s.id === "Arknights" && arknightsNotes?.note) {
        const a = arknightsNotes.note;
        extra = a.recruit_has_top_op
          ? "Top Op tag"
          : a.recruit_has_senior_op
          ? "Senior Op tag"
          : a.recruit_finished > 0
          ? `${a.recruit_finished} recruit ready`
          : `Lv.${a.level}`;
        extraHighlight = Boolean(
          a.recruit_has_top_op || a.recruit_has_senior_op
        );
      } else if (s.id === "WutheringWaves" && wuwaProfile?.connected) {
        const maxAct =
          wuwaProfile.max_activity_points > 0
            ? wuwaProfile.max_activity_points
            : 100;
        extra = `${wuwaProfile.activity_points}/${maxAct} activity`;
        extraHighlight = wuwaProfile.stored_waveplates >= 240;
        pill =
          wuwaProfile.stored_waveplates > 0
            ? `+${wuwaProfile.stored_waveplates} solvent`
            : undefined;
      } else if (s.id === "FateGrandOrder" && fgoProfile?.connected && fgoProfile.profile) {
        const fp = fgoProfile.profile;
        extra = fp.daily_gate?.training_class
          ? `${fp.daily_gate.training_class} training`
          : `Lv.${fp.account.master_level}`;
        if (fp.ap.is_overflow && fp.ap.current_ap > fp.ap.max_ap) {
          extraHighlight = true;
          pill = `+${fp.ap.current_ap - fp.ap.max_ap} over`;
        }
      }

      return {
        id: s.id,
        order: s.order,
        label: s.resourceName,
        cur: s.cur,
        max: s.max,
        recoverySec: s.recoverySec,
        extra,
        extraHighlight,
        pill,
      };
    });

    if (sortMode === "soonest") {
      list.sort((a, b) => {
        if (a.recoverySec !== b.recoverySec) {
          return a.recoverySec - b.recoverySec;
        }
        const aPct = a.cur / Math.max(1, a.max);
        const bPct = b.cur / Math.max(1, b.max);
        if (aPct !== bPct) return bPct - aPct;
        return a.order - b.order;
      });
    } else {
      list.sort((a, b) => a.order - b.order);
    }

    return list;
  }, [notes, endfieldNotes, arknightsNotes, wuwaProfile, fgoProfile, enabledGames, elapsedSec, sortMode]);

  const twoCol = cols >= 4 && entries.length > 1;
  const compact = rows === 1;
  const narrow = cols <= 2;

  return (
    <WidgetFrame
      title="Stamina, resin & sanity"
      icon={<BatteryCharging />}
      ditherCorner={anyConnected && entries.length > 0 ? "br" : "none"}
      ditherOffset="24px 68px"
      ditherClassName="opacity-[0.22]"
      actions={
        anyConnected ? (
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={onRefresh}
            disabled={syncing}
            title="Refresh stamina & notes"
            aria-label="Refresh stamina & notes"
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)] disabled:opacity-40"
          >
            {syncing ? (
              <PixelLoader variant="verifying" size={12} />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
          </motion.button>
        ) : null
      }
    >
      {!anyConnected ? (
        <WidgetCalmState
          title="No game accounts linked"
          subtitle="Connect HoYoLAB, SKPort, Yostar Passport, Kuro Pass, or FGO to track live Resin, Power, Sanity, Waveplates, and AP."
          action={
            <button
              type="button"
              onClick={onOpenSettings}
              className="btn-press inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-3 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <span>Open Game Accounts</span>
              <ArrowUpRight className="h-3 w-3" />
            </button>
          }
        />
      ) : entries.length === 0 ? (
        <WidgetCalmState
          title={syncing ? "Syncing live notes…" : "No stamina sources active"}
          subtitle={
            syncing
              ? "Fetching Resin, Power, Sanity, and Waveplates timers from your linked accounts."
              : "Enable a linked game or refresh notes to see recovery timers."
          }
        />
      ) : (
        <div
          className={cn(
            "flex-1 min-h-0 overflow-y-auto pb-0.5 pr-0.5",
            twoCol
              ? cn("grid grid-cols-2 content-start gap-x-4", compact ? "gap-y-1" : "gap-y-2.5")
              : compact
              ? "space-y-1"
              : "space-y-2"
          )}
        >
          {entries.map((r) => {
            const meta = GAMES[r.id];
            const pct = Math.min(100, Math.round((r.cur / Math.max(1, r.max)) * 100));
            const isFull = r.cur >= r.max || r.recoverySec <= 0;
            const isNearCap = pct >= 85 || isFull;
            const eta = formatRecoveryEta(r.recoverySec);

            const inner = (
              <>
                <div className="flex items-center justify-between gap-2 text-[11.5px]">
                  <span className="flex items-center gap-1.5 font-medium text-[var(--text-primary)] min-w-0">
                    <GameEnergyIcon
                      gameId={r.id}
                      title={r.label}
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: meta.accent }}
                    />
                    <span className="truncate">{meta.shortName}</span>
                    {showExtras && !narrow && r.pill && (
                      <span
                        className="tabular-nums-ui shrink-0 text-[10.5px] font-medium"
                        style={{ color: meta.accent }}
                      >
                        {r.pill}
                      </span>
                    )}
                    {showExtras && !narrow && (
                      <span
                        className={cn(
                          "tabular-nums-ui text-[10.5px] font-normal truncate",
                          r.extraHighlight
                            ? "text-[var(--tone-warning)]"
                            : "text-[var(--text-subtle)]"
                        )}
                      >
                        {r.extra}
                      </span>
                    )}
                  </span>
                  <span className="tabular-nums-ui inline-flex shrink-0 items-baseline gap-1.5 text-[11px] text-[var(--text-secondary)]">
                    <RollingFraction
                      current={r.cur}
                      max={r.max}
                      currentClassName={cn(
                        "font-medium",
                        isNearCap
                          ? "text-[var(--tone-warning)]"
                          : "text-[var(--text-primary)]"
                      )}
                      maxClassName="text-[var(--text-subtle)]"
                    />
                    <span
                      className={cn(
                        "text-[10px]",
                        isFull
                          ? "font-medium text-[var(--tone-warning)]"
                          : "text-[var(--text-subtle)]"
                      )}
                    >
                      {isFull ? (
                        eta
                      ) : (
                        <RollingCounter
                          value={compact ? formatEtaShort(r.recoverySec) : eta}
                        />
                      )}
                    </span>
                  </span>
                </div>
                <DotMatrixBar
                  percent={pct}
                  color={meta.accent}
                  size="sm"
                  mode="liquid"
                  simpleHeightClass="h-1.5"
                  className={compact ? "mt-1" : "mt-1.5"}
                  ariaLabel={`${meta.shortName} stamina ${r.cur} of ${r.max}`}
                />
              </>
            );

            return onSelectGame ? (
              <button
                key={r.id}
                type="button"
                onClick={() => onSelectGame(r.id)}
                className={cn(
                  "row-interactive block w-full rounded-md px-1.5 text-left",
                  compact ? "py-0.5" : "py-1"
                )}
              >
                {inner}
              </button>
            ) : (
              <div key={r.id} className="px-0.5 py-0.5">
                {inner}
              </div>
            );
          })}
        </div>
      )}
    </WidgetFrame>
  );
});

/* ===========================
   2. QUICK ROUTINES WIDGET
=========================== */

export interface QuickRoutinesWidgetProps
  extends WidgetSizeProps,
    WidgetConfigProps {
  routines: RoutineDocument[];
  isRunning: boolean;
  activeRoutineId?: string | null;
  onRunRoutine: (id: string) => void;
  onStopRoutine?: () => void;
  onOpenRoutines: () => void;
}

export const QuickRoutinesWidget = memo(function QuickRoutinesWidget({
  cols = 3,
  rows = 1,
  routines,
  isRunning,
  activeRoutineId,
  onRunRoutine,
  onStopRoutine,
  onOpenRoutines,
}: QuickRoutinesWidgetProps) {
  const twoCol = cols >= 4 && routines.length > 1;
  const compactRow = rows === 1;

  return (
    <WidgetFrame
      title="Quick routines"
      icon={<Workflow />}
      ditherCorner={routines.length > 0 ? "bl" : "none"}
      ditherOffset="88px 142px"
      ditherClassName="opacity-[0.28]"
      actions={
        <button
          type="button"
          onClick={onOpenRoutines}
          className="btn-press inline-flex items-center gap-1 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <span>Open builder</span>
          <ArrowUpRight className="h-3 w-3" />
        </button>
      }
    >
      {routines.length === 0 ? (
        <WidgetCalmState
          title="No routines saved"
          subtitle="Chain dailies, claims, and power actions in the visual routine builder."
          action={
            <button
              type="button"
              onClick={onOpenRoutines}
              className="btn-press inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-3 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <span>Open builder</span>
              <ArrowUpRight className="h-3 w-3" />
            </button>
          }
        />
      ) : (
        <div
          className={cn(
            "flex-1 min-h-0 overflow-y-auto -mx-1.5 px-1.5 pb-0.5 pr-1",
            twoCol
              ? "grid grid-cols-2 content-start gap-x-3"
              : "divide-y divide-[var(--border-subtle)]"
          )}
        >
          {routines.map((r) => {
            const trig = r.nodes.find((n) => n.type === "trigger");
            const mode = (trig?.data?.mode as string) || "manual";
            const time = (trig?.data?.time as string) || "04:00";
            const RIcon = getRoutineIconComponent(r.icon);
            const rColor = getRoutineColor(r.color);
            const isActive = Boolean(activeRoutineId && activeRoutineId === r.id);

            const routineGames: GameId[] = [];
            for (const node of r.nodes) {
              if (node.type !== "game") continue;
              const gid = (node.data?.gameId ?? node.data?.game) as
                | GameId
                | undefined;
              if (gid && gid in GAMES && !routineGames.includes(gid)) {
                routineGames.push(gid);
              }
            }

            const scheduleText =
              mode === "manual"
                ? "Manual"
                : mode === "logon"
                ? "At sign-in"
                : `Daily ${time}`;

            return (
              <div
                key={r.id}
                className={cn(
                  "row-interactive flex items-center justify-between gap-2 rounded-lg px-2",
                  compactRow ? "py-1.5" : "py-2",
                  twoCol ? "border-b border-[var(--border-subtle)]" : ""
                )}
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
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--text-subtle)]">
                      {routineGames.length > 0 && (
                        <span
                          className="inline-flex items-center gap-1 shrink-0"
                          title={routineGames
                            .map((gid) => GAMES[gid].shortName)
                            .join(", ")}
                        >
                          {routineGames.map((gid) => (
                            <span
                              key={gid}
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: GAMES[gid].accent }}
                            />
                          ))}
                        </span>
                      )}
                      <span className="tabular-nums-ui truncate">
                        {scheduleText}
                      </span>
                    </div>
                  </div>
                </div>

                {isActive ? (
                  onStopRoutine ? (
                    <button
                      type="button"
                      onClick={onStopRoutine}
                      className="btn-press inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 text-[11.5px] font-medium text-[var(--danger-text)] hover:bg-[var(--danger-hover)]"
                    >
                      <Square className="h-2.5 w-2.5 fill-current" />
                      <span>Stop</span>
                    </button>
                  ) : (
                    <span className="inline-flex h-6 shrink-0 items-center gap-1.5 px-1 text-[11px] font-medium text-[var(--tone-info)]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-info)]" />
                      <span>Running</span>
                    </span>
                  )
                ) : (
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => onRunRoutine(r.id)}
                    className="btn-press inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-[var(--bg-elevated)] pl-2 pr-2.5 text-[11.5px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                  >
                    <Play className="h-2.5 w-2.5 translate-x-[0.5px] fill-current" />
                    <span>Run</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </WidgetFrame>
  );
});

/* ===========================
   3. SERVER RESET COUNTDOWNS WIDGET
=========================== */

export type ServerRegionKey = "Asia" | "NA" | "EU";

const SERVER_OFFSETS: Record<
  ServerRegionKey,
  { label: string; utcOffsetHours: number; storageAlias: string }
> = {
  Asia: { label: "Asia / SAR", utcOffsetHours: 8, storageAlias: "asia" },
  NA: { label: "America", utcOffsetHours: -5, storageAlias: "america" },
  EU: { label: "Europe", utcOffsetHours: 1, storageAlias: "europe" },
};

function parseServerRegion(raw: string | null | undefined): ServerRegionKey {
  if (raw === "NA" || raw === "america") return "NA";
  if (raw === "EU" || raw === "europe") return "EU";
  return "Asia";
}

function formatLocalClockShort(date: Date): string {
  return date.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

function computeResetRemaining(
  utcOffsetHours: number,
  resetHour = 4,
  nowMs = Date.now()
) {
  const offsetMs = utcOffsetHours * 3600 * 1000;
  const serverNow = new Date(nowMs + offsetMs);

  const nextDaily = new Date(serverNow);
  nextDaily.setUTCHours(resetHour, 0, 0, 0);
  if (nextDaily.getTime() <= serverNow.getTime()) {
    nextDaily.setUTCDate(nextDaily.getUTCDate() + 1);
  }
  const dailyDiffSec = Math.max(
    0,
    Math.floor((nextDaily.getTime() - serverNow.getTime()) / 1000)
  );
  const dailyUtcDate = new Date(nextDaily.getTime() - offsetMs);

  // Weekly: Monday (1) at resetHour server time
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
  const weeklyUtcDate = new Date(nextWeekly.getTime() - offsetMs);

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
    dailySec: dailyDiffSec,
    dailyLocal: `${formatLocalClockShort(dailyUtcDate)} local`,
    weekly: `${wDays}d ${wHours}h`,
    weeklyLocal: `${weeklyUtcDate.toLocaleDateString(undefined, { weekday: "short" })} ${formatLocalClockShort(weeklyUtcDate)}`,
  };
}

export interface ResetCountdownsWidgetProps
  extends WidgetSizeProps,
    WidgetConfigProps {
  serverRegion?: ServerRegionKey;
  wuwaRegion?: string | null;
  fgoRegion?: string | null;
  onServerRegionChange?: (r: ServerRegionKey) => void;
}

function resolveFgoResetTz(
  fgoRegion: string | null | undefined,
  fallbackRegion: ServerRegionKey
): { offsetHours: number; resetHour: number; tzLabel: string; label: string } {
  const norm = fgoRegion?.trim().toUpperCase() ?? "";
  if (norm === "JP") {
    return { offsetHours: 9, resetHour: 4, tzLabel: "19:00 UTC", label: "FGO (JP)" };
  }
  if (norm === "CN" || norm === "TW") {
    return { offsetHours: 8, resetHour: 4, tzLabel: "04:00 UTC+8", label: `FGO (${norm})` };
  }
  if (norm === "KR") {
    return { offsetHours: 9, resetHour: 4, tzLabel: "04:00 KST", label: "FGO (KR)" };
  }
  if (norm === "NA") {
    return { offsetHours: 0, resetHour: 4, tzLabel: "04:00 UTC", label: "FGO (NA)" };
  }
  if (fallbackRegion === "Asia") {
    return { offsetHours: 9, resetHour: 4, tzLabel: "19:00 UTC", label: "FGO (JP)" };
  }
  return { offsetHours: 0, resetHour: 4, tzLabel: "04:00 UTC", label: "FGO (NA)" };
}

function resolveWuwaResetTz(
  wuwaRegion: string | null | undefined,
  fallbackRegion: ServerRegionKey
): { offsetHours: number; tzLabel: string } {
  const norm = wuwaRegion?.trim().toLowerCase() ?? "";
  if (norm === "america" || norm === "na" || norm === "us") {
    return { offsetHours: -5, tzLabel: "UTC-5" };
  }
  if (norm === "europe" || norm === "eu") {
    return { offsetHours: 1, tzLabel: "UTC+1" };
  }
  if (norm === "asia" || norm === "sea" || norm === "hmt") {
    return { offsetHours: 8, tzLabel: "UTC+8" };
  }
  const fb = SERVER_OFFSETS[fallbackRegion].utcOffsetHours;
  return {
    offsetHours: fb,
    tzLabel: fb >= 0 ? `UTC+${fb}` : `UTC${fb}`,
  };
}

export const ResetCountdownsWidget = memo(function ResetCountdownsWidget({
  cols = 3,
  rows = 1,
  serverRegion,
  wuwaRegion,
  fgoRegion,
  onServerRegionChange,
}: ResetCountdownsWidgetProps = {}) {
  const [localRegion, setLocalRegion] = useState<ServerRegionKey>(() =>
    parseServerRegion(localStorage.getItem("halcyon.widget.serverRegion"))
  );
  const nowMs = useLiveSecondClock(true);

  const activeRegion = serverRegion ?? localRegion;
  const info = SERVER_OFFSETS[activeRegion];
  const { daily, dailyLocal, weekly, weeklyLocal } = computeResetRemaining(
    info.utcOffsetHours,
    4,
    nowMs
  );

  const handleRegionChange = (next: ServerRegionKey) => {
    setLocalRegion(next);
    try {
      localStorage.setItem(
        "halcyon.widget.serverRegion",
        SERVER_OFFSETS[next].storageAlias
      );
    } catch {
      // ignore storage errors
    }
    onServerRegionChange?.(next);
  };

  const narrow = cols <= 2;
  const showSecondary = rows >= 2;
  const akReset = showSecondary ? computeResetRemaining(-7, 4, nowMs) : null;
  const nikkeReset = showSecondary ? computeResetRemaining(9, 5, nowMs) : null;
  const wuwaTz = resolveWuwaResetTz(wuwaRegion, activeRegion);
  const wuwaReset = showSecondary
    ? computeResetRemaining(wuwaTz.offsetHours, 4, nowMs)
    : null;
  const fgoTz = resolveFgoResetTz(fgoRegion, activeRegion);
  const fgoReset = showSecondary
    ? computeResetRemaining(fgoTz.offsetHours, fgoTz.resetHour, nowMs)
    : null;
  const morimensReset = showSecondary
    ? computeResetRemaining(8, 9, nowMs)
    : null;
  const silverPalaceOffset =
    activeRegion === "NA" ? -5 : activeRegion === "EU" ? 1 : 8;
  const silverPalaceTzLabel =
    activeRegion === "NA"
      ? "UTC-5"
      : activeRegion === "EU"
      ? "UTC+1"
      : "UTC+8";
  const silverPalaceReset = showSecondary
    ? computeResetRemaining(silverPalaceOffset, 4, nowMs)
    : null;

  return (
    <WidgetFrame
      title="Server resets"
      icon={<Timer />}
      ditherCorner="br"
      ditherOffset="152px 34px"
      ditherClassName="opacity-[0.32]"
      actions={
        <SegmentedControl
          size="sm"
          value={activeRegion}
          onChange={handleRegionChange}
          options={SERVER_REGION_OPTIONS}
        />
      }
      bodyClassName="gap-2 overflow-y-auto"
    >
      {/* Flattened split separated by a quiet hairline — compacts cleanly at 2x1 */}
      <div
        className={cn(
          "shrink-0 rounded-lg bg-[var(--bg-sidebar)]/70",
          narrow
            ? "grid grid-cols-1 divide-y divide-[var(--border-hairline)] py-1"
            : "grid grid-cols-2 divide-x divide-[var(--border-hairline)] py-2.5"
        )}
      >
        <div className={cn(narrow ? "px-3 py-1.5" : "px-3.5")}>
          {narrow && !showSecondary ? (
            <div className="flex items-baseline justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] text-[var(--text-muted)]">Daily reset</div>
                <div className="tabular-nums-ui text-[10px] text-[var(--text-subtle)]">
                  {dailyLocal}
                </div>
              </div>
              <div className="text-[16px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                <RollingCounter value={daily} />
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                <span>Daily reset</span>
                <span className="font-mono-tech text-[10px] text-[var(--text-subtle)]">
                  04:00
                </span>
              </div>
              <div
                className={cn(
                  "mt-0.5 font-semibold tracking-[-0.02em] text-[var(--text-primary)]",
                  narrow ? "text-[17px]" : "text-[20px]"
                )}
              >
                <RollingCounter value={daily} />
              </div>
              <div className="tabular-nums-ui mt-0.5 text-[10.5px] text-[var(--text-subtle)]">
                {dailyLocal}
              </div>
            </>
          )}
        </div>

        <div className={cn(narrow ? "px-3 py-1.5" : "px-3.5")}>
          {narrow && !showSecondary ? (
            <div className="flex items-baseline justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] text-[var(--text-muted)]">Weekly reset</div>
                <div className="tabular-nums-ui text-[10px] text-[var(--text-subtle)]">
                  {weeklyLocal}
                </div>
              </div>
              <div className="text-[16px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                <RollingCounter value={weekly} />
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                <span>Weekly reset</span>
                <span className="font-mono-tech text-[10px] text-[var(--text-subtle)]">
                  Mon
                </span>
              </div>
              <div
                className={cn(
                  "mt-0.5 font-semibold tracking-[-0.02em] text-[var(--text-primary)]",
                  narrow ? "text-[17px]" : "text-[20px]"
                )}
              >
                <RollingCounter value={weekly} />
              </div>
              <div className="tabular-nums-ui mt-0.5 text-[10.5px] text-[var(--text-subtle)]">
                {weeklyLocal}
              </div>
            </>
          )}
        </div>
      </div>

      {showSecondary &&
        akReset &&
        nikkeReset &&
        wuwaReset &&
        fgoReset &&
        morimensReset &&
        silverPalaceReset && (
        <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-hairline)] pt-1.5">
          {[
            {
              game: GAMES.Arknights,
              label: "Arknights (EN)",
              tz: "UTC-7",
              reset: akReset,
            },
            {
              game: GAMES.Nikke,
              label: "NIKKE",
              tz: "UTC+9",
              reset: nikkeReset,
            },
            {
              game: GAMES.Morimens,
              label: "Morimens",
              tz: "09:00 UTC+8",
              reset: morimensReset,
            },
            {
              game: GAMES.WutheringWaves,
              label: wuwaRegion ? `Wuthering Waves (${wuwaRegion})` : "Wuthering Waves",
              tz: wuwaTz.tzLabel,
              reset: wuwaReset,
            },
            {
              game: GAMES.SilverPalace,
              label: "Silver Palace",
              tz: silverPalaceTzLabel,
              reset: silverPalaceReset,
            },
            {
              game: GAMES.FateGrandOrder,
              label: fgoTz.label,
              tz: fgoTz.tzLabel,
              reset: fgoReset,
            },
          ].map((sec) => (
            <div
              key={sec.game.id}
              className="flex items-center justify-between gap-2 py-1.5 text-[11.5px]"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: sec.game.accent }}
                />
                <span className="truncate font-medium text-[var(--text-secondary)]">
                  {sec.label}
                </span>
                <span className="font-mono-tech text-[10px] text-[var(--text-subtle)]">
                  {sec.tz}
                </span>
              </span>
              <span className="tabular-nums-ui shrink-0 text-[11px] text-[var(--text-secondary)]">
                <span className="font-medium text-[var(--text-primary)]">
                  <RollingCounter value={formatEtaShort(sec.reset.dailySec)} />
                </span>
                <span className="ml-1.5 text-[10px] text-[var(--text-subtle)]">
                  {sec.reset.dailyLocal}
                </span>
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="mt-auto shrink-0 truncate text-[10.5px] text-[var(--text-subtle)]">
        {info.label} — Genshin, Star Rail, ZZZ, Endfield, WuWa
        {activeRegion === "Asia" ? " (NIKKE matches)" : ""}
      </div>
    </WidgetFrame>
  );
});

/* ===========================
   4. TODAY'S COMPLETION WIDGET
=========================== */

export interface TodayProgressWidgetProps
  extends WidgetSizeProps,
    WidgetConfigProps {
  enabledGames: GameId[];
  history: RunHistoryResponse;
  hoyolabNotes?: HoyolabNotesResponse | null;
  endfieldNotes?: EndfieldNotesResponse | null;
  gameRuntime?: Record<string, GameRuntimeEntry>;
  onRunGame?: (g: GameId) => void;
  onRunRemaining?: (games: GameId[]) => void;
  onSelectGame?: (g: GameId) => void;
}

export const TodayProgressWidget = memo(function TodayProgressWidget({
  cols = 3,
  rows = 1,
  enabledGames,
  history,
  hoyolabNotes,
  endfieldNotes,
  gameRuntime,
  onRunGame,
  onRunRemaining,
  onSelectGame,
}: TodayProgressWidgetProps) {
  const todayDate = new Date();
  const todayYear = todayDate.getFullYear();
  const todayMonth = todayDate.getMonth();
  const todayDay = todayDate.getDate();

  const { todayMap, totalSec } = useMemo(() => {
    const isToday = (iso?: string | null) => {
      if (!iso) return false;
      const d = new Date(iso);
      return (
        !Number.isNaN(d.getTime()) &&
        d.getFullYear() === todayYear &&
        d.getMonth() === todayMonth &&
        d.getDate() === todayDay
      );
    };

    const map: Partial<Record<GameId, { ok: boolean; sec: number }>> = {};
    const allRuns = [...(history.latest ? [history.latest] : []), ...history.runs];
    for (const run of allRuns) {
      if (!isToday(run.timestamp)) continue;
      for (const r of run.results) {
        const id = r.game as GameId;
        if (!(id in GAMES) || map[id]) continue;
        map[id] = { ok: r.status === "success", sec: r.duration_sec ?? 0 };
      }
    }

    const total = Object.values(map).reduce((s, x) => s + (x?.sec ?? 0), 0);
    return { todayMap: map, totalSec: total };
  }, [history.latest, history.runs, todayYear, todayMonth, todayDay]);

  const { items, pendingGames, pct } = useMemo(() => {
    // Merge live HoYoLAB / SKPort completion signals so manual clears count as Done
    const isManualDailyDone = (id: GameId): boolean => {
      if (id === "GenshinImpact" && hoyolabNotes?.genshin) {
        const g = hoyolabNotes.genshin;
        return g.total_task_num > 0 && g.finished_task_num >= g.total_task_num;
      }
      if (id === "StarRail" && hoyolabNotes?.star_rail) {
        const h = hoyolabNotes.star_rail;
        return h.max_train_score > 0 && h.current_train_score >= h.max_train_score;
      }
      if (id === "ZenlessZoneZero" && hoyolabNotes?.zzz) {
        const z = hoyolabNotes.zzz;
        return z.vitality_max > 0 && z.vitality_current >= z.vitality_max;
      }
      if (id === "Endfield" && endfieldNotes?.note) {
        const e = endfieldNotes.note;
        return (
          e.max_daily_activation > 0 &&
          e.daily_activation >= e.max_daily_activation
        );
      }
      return false;
    };

    // Exclude launcherOnly games (Morimens, WuWa, etc.) from the bot denominator
    const automatedList = AUTOMATED_GAME_LIST.filter((g) =>
      enabledGames.includes(g.id)
    );
    const computedItems = automatedList.map((g) => {
      const run = todayMap[g.id];
      const manualDone = isManualDailyDone(g.id);
      const done = Boolean(run?.ok || manualDone);
      const check = Boolean(!done && run && !run.ok);
      return { meta: g, done, check, manualDone: !run?.ok && manualDone };
    });

    const doneCount = computedItems.filter((i) => i.done).length;
    const pending = computedItems.filter((i) => !i.done).map((i) => i.meta.id);
    const completionPct =
      computedItems.length > 0
        ? Math.round((doneCount / computedItems.length) * 100)
        : 0;
    return { items: computedItems, pendingGames: pending, pct: completionPct };
  }, [enabledGames, todayMap, hoyolabNotes, endfieldNotes]);

  const playedLauncherGames = useMemo(
    () =>
      GAME_LIST.filter(
        (g) =>
          g.launcherOnly &&
          enabledGames.includes(g.id) &&
          ((gameRuntime?.[g.id]?.today_seconds ?? 0) > 0 ||
            gameRuntime?.[g.id]?.running)
      ),
    [enabledGames, gameRuntime]
  );

  const narrow = cols <= 2;
  const doneCount = items.filter((i) => i.done).length;
  const gridCols =
    narrow
      ? 1
      : cols >= 5 && items.length >= 5 && rows === 1
      ? 3
      : rows === 1 || cols >= 4
      ? 2
      : 1;
  const compactGrid = gridCols > 1;

  return (
    <WidgetFrame
      title="Today's completion"
      icon={<CheckCircle2 />}
      ditherCorner={items.length > 0 ? "bl" : "none"}
      ditherOffset="196px 86px"
      ditherClassName="opacity-[0.30]"
      badge={
        totalSec > 0 ? (
          <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
            {formatDuration(totalSec)}
          </span>
        ) : null
      }
      actions={
        onRunRemaining && pendingGames.length > 0 ? (
          <button
            type="button"
            onClick={() => onRunRemaining(pendingGames)}
            className="btn-press inline-flex h-6 items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2 text-[11px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] hover:bg-[var(--bg-hover)]"
          >
            <Play className="h-2.5 w-2.5 fill-current" />
            <span>Run pending</span>
          </button>
        ) : null
      }
    >
      {items.length === 0 ? (
        <WidgetCalmState
          title="No automated games enabled"
          subtitle="Turn on games in Settings to track daily completion progress."
        />
      ) : (
        <div
          className={cn(
            "flex min-h-0 flex-1 items-center",
            narrow ? "gap-2.5" : "gap-3.5"
          )}
        >
          <div className="flex shrink-0 flex-col items-center justify-center">
            <div
              className={cn(
                "relative flex items-center justify-center",
                narrow ? "h-12 w-12" : "h-14 w-14"
              )}
            >
              <svg
                className={cn("-rotate-90", narrow ? "h-12 w-12" : "h-14 w-14")}
                viewBox="0 0 48 48"
              >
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
              <span
                className={cn(
                  "tabular-nums-ui absolute font-semibold text-[var(--text-primary)]",
                  narrow ? "text-[11px]" : "text-[12px]"
                )}
              >
                <RollingValue value={pct} suffix="%" />
              </span>
            </div>
            {rows >= 2 && (
              <span className="tabular-nums-ui mt-1 text-[10.5px] text-[var(--text-subtle)]">
                {doneCount}/{items.length} done
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1 min-h-0 max-h-full overflow-y-auto pb-0.5 pr-0.5">
            <div
              className={cn(
                gridCols === 3
                  ? "grid grid-cols-3 gap-1.5"
                  : gridCols === 2
                  ? "grid grid-cols-2 gap-1.5"
                  : "divide-y divide-[var(--border-subtle)]"
              )}
            >
              {items.map(({ meta, done, check }) => {
                const statusLabel = done ? "Done" : check ? "Check" : "Pending";
                const handleClick = () => {
                  if (!done && !check && onRunGame) {
                    onRunGame(meta.id);
                  } else {
                    onSelectGame?.(meta.id);
                  }
                };
                const clickable = Boolean((!done && !check && onRunGame) || onSelectGame);

                if (compactGrid) {
                  return (
                    <button
                      key={meta.id}
                      type="button"
                      disabled={!clickable}
                      onClick={handleClick}
                      title={
                        !done && !check && onRunGame
                          ? `Run ${meta.shortName} dailies`
                          : meta.name
                      }
                      className={cn(
                        "row-interactive flex items-center justify-between gap-1.5 rounded-md bg-[var(--bg-sidebar)]/60 px-2 py-1 text-left text-[11px] disabled:cursor-default",
                        clickable ? "cursor-pointer" : ""
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-1.5 text-[var(--text-secondary)]">
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: meta.accent }}
                        />
                        <span className="truncate">{meta.shortName}</span>
                      </span>
                      <span
                        className={cn(
                          "shrink-0 text-[10.5px] font-medium",
                          done
                            ? "text-[var(--tone-success)]"
                            : check
                            ? "text-[var(--tone-warning)]"
                            : "text-[var(--text-subtle)]"
                        )}
                      >
                        {statusLabel}
                      </span>
                    </button>
                  );
                }

                return (
                  <button
                    key={meta.id}
                    type="button"
                    disabled={!clickable}
                    onClick={handleClick}
                    className="row-interactive flex w-full items-center justify-between gap-2 rounded-md px-1.5 py-1.5 text-left text-[11.5px] disabled:cursor-default"
                  >
                    <span className="flex min-w-0 items-center gap-1.5 text-[var(--text-secondary)]">
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: meta.accent }}
                      />
                      <span className="truncate">{meta.shortName}</span>
                    </span>
                    <span
                      className={cn(
                        "shrink-0 text-[11px] font-medium",
                        done
                          ? "text-[var(--tone-success)]"
                          : check
                          ? "text-[var(--tone-warning)]"
                          : "text-[var(--text-subtle)]"
                      )}
                    >
                      {statusLabel}
                    </span>
                  </button>
                );
              })}

              {playedLauncherGames.map((meta) => (
                <button
                  key={meta.id}
                  type="button"
                  disabled={!onSelectGame}
                  onClick={() => onSelectGame?.(meta.id)}
                  className={cn(
                    "row-interactive flex items-center justify-between gap-1.5 rounded-md text-left disabled:cursor-default",
                    compactGrid
                      ? "bg-[var(--bg-sidebar)]/40 px-2 py-1 text-[11px]"
                      : "w-full px-1.5 py-1.5 text-[11.5px]"
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5 text-[var(--text-muted)]">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: meta.accent }}
                    />
                    <span className="truncate">{meta.shortName}</span>
                  </span>
                  <span className="shrink-0 text-[10.5px] text-[var(--tone-info)]">
                    Played
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </WidgetFrame>
  );
});

/* ===========================
   5. BOT HEALTH & UPDATES WIDGET
=========================== */

export interface BotHealthWidgetProps
  extends WidgetSizeProps,
    WidgetConfigProps {
  scan: EnvironmentScan | null;
  updates: BotUpdateInfo[] | null;
  enabledGames?: GameId[];
  halcyonUpdateAvailable?: string | null;
  onOpenUpdates: () => void;
  onOpenSettings?: () => void;
  onLaunchUpdater?: (game: GameId) => void;
}

export const BotHealthWidget = memo(function BotHealthWidget({
  cols = 3,
  rows = 1,
  scan,
  updates,
  enabledGames,
  halcyonUpdateAvailable,
  onOpenUpdates,
  onOpenSettings,
  onLaunchUpdater,
}: BotHealthWidgetProps) {
  const bots = useMemo(() => {
    if (!enabledGames) return AUTOMATED_GAME_LIST;
    const enabledSet = new Set(enabledGames);
    return AUTOMATED_GAME_LIST.filter((g) => enabledSet.has(g.id));
  }, [enabledGames]);

  const availUpdates = useMemo(() => {
    const botIds = new Set(bots.map((b) => b.id));
    return (
      updates?.filter(
        (u) => u.update_available && botIds.has(u.id as GameId)
      ).length ?? 0
    );
  }, [updates, bots]);

  const halcyonVersionLabel = halcyonUpdateAvailable
    ? halcyonUpdateAvailable.startsWith("v") || halcyonUpdateAvailable.startsWith("V")
      ? halcyonUpdateAvailable
      : `v${halcyonUpdateAvailable}`
    : null;

  const gridCols =
    cols >= 5 && bots.length >= 5 ? 3 : cols >= 3 && bots.length > 2 ? 2 : 1;
  const multiCol = gridCols > 1;
  const compactRow = rows === 1;

  return (
    <WidgetFrame
      title="Bot health & updates"
      icon={<ShieldCheck />}
      ditherCorner={bots.length > 0 ? "tr" : "none"}
      ditherOffset="64px 176px"
      ditherClassName="opacity-[0.30]"
      badge={
        halcyonVersionLabel ? (
          <button
            type="button"
            onClick={onOpenUpdates}
            title={`Halcyon ${halcyonVersionLabel} available`}
            className="btn-press font-mono-tech inline-flex items-center gap-1.5 text-[10.5px] font-medium text-[var(--tone-warning)] hover:brightness-110"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-warning)]" />
            <span>Halcyon {halcyonVersionLabel}</span>
          </button>
        ) : scan && !scan.runner_script_found ? (
          <button
            type="button"
            onClick={onOpenSettings}
            disabled={!onOpenSettings}
            title="Automation runner script missing — open Paths in Settings"
            className="btn-press inline-flex items-center gap-1.5 text-[10.5px] font-medium text-[var(--tone-warning)] disabled:cursor-default"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-warning)]" />
            <span>Runner missing</span>
          </button>
        ) : null
      }
      actions={
        <button
          type="button"
          onClick={onOpenUpdates}
          className="btn-press inline-flex items-center gap-1 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <span>
            {availUpdates > 0
              ? `${availUpdates} update${availUpdates === 1 ? "" : "s"}`
              : "Updates"}
          </span>
          <ArrowUpRight className="h-3 w-3" />
        </button>
      }
    >
      {bots.length === 0 ? (
        <WidgetCalmState
          title="No bots enabled"
          subtitle="Enable automated games in Settings to monitor bot health."
        />
      ) : (
        <div
          className={cn(
            "flex-1 min-h-0 overflow-y-auto pb-0.5 pr-0.5",
            gridCols === 3
              ? "grid grid-cols-3 content-start gap-x-3"
              : gridCols === 2
              ? "grid grid-cols-2 content-start gap-x-3"
              : "divide-y divide-[var(--border-subtle)]"
          )}
        >
          {bots.map((g) => {
            const probe = scan?.games.find((p) => p.id === g.id);
            const upd = updates?.find((u) => u.id === g.id);
            const missing = Boolean(probe && !probe.bot_detected);
            const hasUpdate = Boolean(probe?.bot_detected && upd?.update_available);

            const handleRowClick = () => {
              if (missing && onOpenSettings) {
                onOpenSettings();
              } else if (hasUpdate) {
                if (onLaunchUpdater) onLaunchUpdater(g.id);
                else onOpenUpdates();
              }
            };
            const interactive = Boolean(
              (missing && onOpenSettings) || hasUpdate
            );

            return (
              <button
                key={g.id}
                type="button"
                disabled={!interactive}
                onClick={handleRowClick}
                title={
                  missing
                    ? "Bot not found — open Settings to configure path"
                    : hasUpdate
                    ? `Update ${g.botName} to ${upd?.latest_version ?? "latest"}`
                    : `${g.botName} ready`
                }
                className={cn(
                  "flex w-full items-center justify-between gap-2 px-1 text-left text-[11.5px] rounded-md disabled:cursor-default",
                  compactRow ? "py-1.5" : "py-2",
                  interactive ? "row-interactive cursor-pointer" : "",
                  multiCol ? "border-b border-[var(--border-subtle)]" : ""
                )}
              >
                <span className="flex min-w-0 items-center gap-1.5 text-[var(--text-primary)]">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: g.accent }}
                  />
                  <span className="truncate">{g.botName}</span>
                </span>
                <span
                  className={cn(
                    "shrink-0 text-[11px] font-medium",
                    !probe
                      ? "text-[var(--text-subtle)]"
                      : missing
                      ? "text-[var(--tone-error)]"
                      : hasUpdate
                      ? "text-[var(--tone-warning)]"
                      : "text-[var(--tone-success)]"
                  )}
                >
                  {!probe
                    ? "Scanning..."
                    : missing
                    ? "Missing"
                    : hasUpdate
                    ? `Update ${upd?.latest_version ?? ""}`.trim()
                    : "Ready"}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </WidgetFrame>
  );
});

/* ===========================
   6. QUICK NOTES / FARMING CHECKLIST WIDGET
=========================== */

export interface QuickNoteItem {
  id: string;
  text: string;
  done: boolean;
  game?: GameId;
  weekly?: boolean;
}

export interface QuickNotesWidgetProps
  extends WidgetSizeProps,
    WidgetConfigProps {
  items?: QuickNoteItem[];
  onChangeItems?: (next: QuickNoteItem[]) => void;
}

const STORAGE_NOTES = "halcyon.widget.checklist.v1";
const STORAGE_NOTES_MIGRATED = "halcyon.widget.checklist.migrated.v1";
const STORAGE_NOTES_WEEK_KEY = "halcyon.widget.checklist.lastWeekKey.v1";

const DEFAULT_NOTES: QuickNoteItem[] = [
  {
    id: "1",
    text: "Check weekly bosses before Monday reset",
    done: false,
    weekly: true,
  },
  {
    id: "2",
    text: "Spend HoYoLAB overflow resin / battery",
    done: false,
  },
];

function getMondayWeekKey(date = new Date()): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay(); // 0=Sun, 1=Mon
  const diffToMon = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMon);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function readLegacyNotes(): QuickNoteItem[] | null {
  try {
    const raw = localStorage.getItem(STORAGE_NOTES);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (x): x is QuickNoteItem =>
          Boolean(x && typeof x === "object" && typeof x.id === "string" && typeof x.text === "string")
      );
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

const GAME_TAG_CYCLE: Array<GameId | undefined> = [
  undefined,
  ...GAME_LIST.map((g) => g.id),
];

export const QuickNotesWidget = memo(function QuickNotesWidget({
  rows = 1,
  items: controlledItems,
  onChangeItems,
}: QuickNotesWidgetProps = {}) {
  const isControlled = controlledItems !== undefined && Boolean(onChangeItems);

  const [localItems, setLocalItems] = useState<QuickNoteItem[]>(() => {
    return readLegacyNotes() ?? DEFAULT_NOTES;
  });
  const [draft, setDraft] = useState("");
  const [draftGame, setDraftGame] = useState<GameId | undefined>(undefined);
  const migratedRef = useRef(false);
  const weeklyCheckedRef = useRef(false);

  const items = isControlled ? controlledItems! : localItems;

  const persist = (next: QuickNoteItem[]) => {
    if (isControlled) {
      onChangeItems!(next);
    } else {
      setLocalItems(next);
    }
    try {
      localStorage.setItem(STORAGE_NOTES, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  // One-time localStorage migration into ui_state.json when parent starts managing items
  useEffect(() => {
    if (!isControlled || migratedRef.current) return;
    migratedRef.current = true;
    try {
      if (localStorage.getItem(STORAGE_NOTES_MIGRATED) === "1") return;
      if (controlledItems!.length === 0) {
        const legacy = readLegacyNotes();
        if (legacy && legacy.length > 0) {
          onChangeItems!(legacy);
        }
      }
      localStorage.setItem(STORAGE_NOTES_MIGRATED, "1");
    } catch {
      // ignore storage errors
    }
  }, [isControlled, controlledItems, onChangeItems]);

  // Weekly Monday auto-uncheck for items flagged with weekly: true (uncontrolled mode only;
  // when controlled by App.tsx, App runs the weekly reset after async ui_state hydration).
  useEffect(() => {
    if (isControlled || weeklyCheckedRef.current) return;
    weeklyCheckedRef.current = true;
    try {
      const currentKey = getMondayWeekKey();
      const prevKey = localStorage.getItem(STORAGE_NOTES_WEEK_KEY);
      if (prevKey && prevKey !== currentKey) {
        const hasCheckedWeekly = items.some((it) => it.weekly && it.done);
        if (hasCheckedWeekly) {
          const reset = items.map((it) =>
            it.weekly && it.done ? { ...it, done: false } : it
          );
          setLocalItems(reset);
          localStorage.setItem(STORAGE_NOTES, JSON.stringify(reset));
        }
      }
      localStorage.setItem(STORAGE_NOTES_WEEK_KEY, currentKey);
    } catch {
      // ignore storage errors
    }
  }, [items, isControlled]);

  const doneCount = items.filter((i) => i.done).length;

  const addItem = () => {
    const t = draft.trim();
    if (!t) return;
    const nextItem: QuickNoteItem = {
      id: String(Date.now()),
      text: t,
      done: false,
      ...(draftGame ? { game: draftGame } : {}),
    };
    persist([...items, nextItem]);
    setDraft("");
  };

  const cycleDraftGame = () => {
    const idx = GAME_TAG_CYCLE.indexOf(draftGame);
    const next = GAME_TAG_CYCLE[(idx + 1) % GAME_TAG_CYCLE.length];
    setDraftGame(next);
  };

  return (
    <WidgetFrame
      title="Farming checklist"
      icon={<StickyNote />}
      ditherCorner={items.length > 0 ? "tr" : "none"}
      ditherOffset="122px 14px"
      ditherClassName="opacity-[0.32]"
      badge={
        items.length > 0 ? (
          <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
            {doneCount}/{items.length}
          </span>
        ) : null
      }
      actions={
        doneCount > 0 ? (
          <button
            type="button"
            onClick={() => persist(items.filter((x) => !x.done))}
            className="btn-press text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            Clear done
          </button>
        ) : null
      }
    >
      {items.length === 0 ? (
        <WidgetCalmState
          compact={rows === 1}
          title="Checklist clear"
          subtitle="Add a farming goal, weekly boss, or pull reminder below."
          className="py-1.5"
        />
      ) : (
        <div className="flex-1 min-h-0 divide-y divide-[var(--border-subtle)] overflow-y-auto pb-0.5 pr-0.5">
          {items.map((item) => {
            const gameMeta = item.game && item.game in GAMES ? GAMES[item.game] : null;
            return (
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
                        ? "border-[var(--tone-success)] bg-[var(--tone-success)] text-[var(--bg-canvas)]"
                        : "border-[var(--border-strong)] bg-[var(--bg-sidebar)] group-hover:border-[var(--text-muted)]"
                    )}
                  >
                    {item.done && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                  </span>
                  {gameMeta && (
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: gameMeta.accent }}
                      title={gameMeta.shortName}
                    />
                  )}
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

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      persist(
                        items.map((x) =>
                          x.id === item.id ? { ...x, weekly: !x.weekly } : x
                        )
                      )
                    }
                    title={
                      item.weekly
                        ? "Resets every Monday (click to disable)"
                        : "Repeat weekly on Monday"
                    }
                    aria-label={
                      item.weekly
                        ? "Disable weekly Monday reset"
                        : "Enable weekly Monday reset"
                    }
                    className={cn(
                      "btn-press inline-flex h-5 w-5 items-center justify-center rounded transition-opacity",
                      item.weekly
                        ? "text-[var(--tone-info)] opacity-100"
                        : "text-[var(--text-subtle)] opacity-0 group-hover:opacity-100 hover:text-[var(--text-primary)]"
                    )}
                  >
                    <Repeat className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      persist(items.filter((x) => x.id !== item.id))
                    }
                    aria-label="Remove item"
                    className="btn-press inline-flex h-5 w-5 items-center justify-center rounded opacity-0 group-hover:opacity-100 text-[var(--text-subtle)] hover:text-[var(--tone-error)]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          addItem();
        }}
        className="mt-2 flex items-center gap-1.5 shrink-0"
      >
        <button
          type="button"
          onClick={cycleDraftGame}
          onContextMenu={(e) => {
            e.preventDefault();
            setDraftGame(undefined);
          }}
          title={
            draftGame
              ? `Tagged: ${GAMES[draftGame].shortName} (click to cycle, right-click to clear)`
              : "Tag with a game color (click to cycle)"
          }
          aria-label="Cycle game tag"
          className="btn-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-sidebar)] hover:bg-[var(--bg-hover)]"
        >
          <span
            className={cn(
              "h-2 w-2 rounded-full transition-colors",
              draftGame ? "" : "border border-[var(--border-strong)]"
            )}
            style={
              draftGame
                ? { backgroundColor: GAMES[draftGame].accent }
                : undefined
            }
          />
        </button>
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            draftGame
              ? `Add ${GAMES[draftGame].shortName} goal...`
              : "Add farming goal..."
          }
          className="h-7 min-w-0 flex-1 rounded-lg bg-[var(--bg-sidebar)] px-2.5 text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:ring-1 focus:ring-[var(--border-strong)]"
        />
        <button
          type="submit"
          aria-label="Add checklist item"
          className="btn-press inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </form>
    </WidgetFrame>
  );
});

/* ===========================
   7. DAILY WEB CHECK-INS WIDGET
=========================== */

function computeWebCheckinResetSec(): number {
  // HoYoLAB & SKPort daily check-in resets at 00:00 UTC+8
  const nowMs = Date.now();
  const offsetMs = 8 * 3600 * 1000;
  const serverNow = new Date(nowMs + offsetMs);
  const nextMidnight = new Date(serverNow);
  nextMidnight.setUTCHours(24, 0, 0, 0);
  return Math.max(
    0,
    Math.floor((nextMidnight.getTime() - serverNow.getTime()) / 1000)
  );
}

export interface DailyCheckinsWidgetProps
  extends WidgetSizeProps,
    WidgetConfigProps {
  hoyolabCheckin?: HoyolabCheckinStatus | null;
  endfieldNotes?: EndfieldNotesResponse | null;
  claimingGame?: string | null;
  autoClaimEnabled?: boolean;
  onClaimHoyolab?: (
    game: "GenshinImpact" | "StarRail" | "ZenlessZoneZero"
  ) => Promise<void>;
  onClaimEndfield?: () => Promise<void>;
  onClaimAll?: () => Promise<void>;
  onOpenSettings: () => void;
  onSelectGame?: (g: GameId) => void;
}

export const DailyCheckinsWidget = memo(function DailyCheckinsWidget({
  cols = 3,
  rows = 1,
  hoyolabCheckin,
  endfieldNotes,
  claimingGame,
  autoClaimEnabled,
  onClaimHoyolab,
  onClaimEndfield,
  onClaimAll,
  onOpenSettings,
  onSelectGame,
}: DailyCheckinsWidgetProps) {
  const [resetTick, setResetTick] = useState(0);

  useVisibleInterval(() => setResetTick((t) => t + 1), 60_000, true);

  void resetTick;

  const checkinRows: Array<{
    id: "GenshinImpact" | "StarRail" | "ZenlessZoneZero" | "Endfield";
    label: string;
    shortName: string;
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
      shortName: GAMES.GenshinImpact.shortName,
      source: "HoYoLAB",
      accent: GAMES.GenshinImpact.accent,
      connected: Boolean(hoyolabCheckin?.connected && hoyolabCheckin.genshin),
      signed: Boolean(hoyolabCheckin?.genshin?.signed),
      totalDays: hoyolabCheckin?.genshin?.total_days ?? 0,
      onClaim: onClaimHoyolab
        ? () => onClaimHoyolab("GenshinImpact")
        : undefined,
    },
    {
      id: "StarRail",
      label: "Honkai: Star Rail",
      shortName: GAMES.StarRail.shortName,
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
      shortName: GAMES.ZenlessZoneZero.shortName,
      source: "HoYoLAB",
      accent: GAMES.ZenlessZoneZero.accent,
      connected: Boolean(hoyolabCheckin?.connected && hoyolabCheckin.zzz),
      signed: Boolean(hoyolabCheckin?.zzz?.signed),
      totalDays: hoyolabCheckin?.zzz?.total_days ?? 0,
      onClaim: onClaimHoyolab
        ? () => onClaimHoyolab("ZenlessZoneZero")
        : undefined,
    },
    {
      id: "Endfield",
      label: "Arknights: Endfield",
      shortName: GAMES.Endfield.shortName,
      source: "SKPort",
      accent: GAMES.Endfield.accent,
      connected: Boolean(endfieldNotes?.connected && endfieldNotes.note),
      signed: Boolean(endfieldNotes?.note?.attendance_done),
      totalDays: endfieldNotes?.note?.attendance_days ?? 0,
      onClaim: onClaimEndfield,
    },
  ];

  const connectedRows = checkinRows.filter((r) => r.connected);
  const pendingCount = connectedRows.filter((r) => !r.signed).length;
  const anyClaiming = Boolean(claimingGame);
  const allClaimed = connectedRows.length > 0 && pendingCount === 0;
  const nextResetSec = computeWebCheckinResetSec();

  return (
    <WidgetFrame
      title="Daily web check-ins"
      icon={<CalendarCheck />}
      ditherCorner={connectedRows.length > 0 ? "br" : "none"}
      ditherOffset="208px 158px"
      ditherClassName={allClaimed ? "opacity-[0.34]" : "opacity-[0.22]"}
      badge={
        autoClaimEnabled ? (
          <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--text-subtle)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-success)]/70" />
            <span>Auto-claim</span>
          </span>
        ) : null
      }
      actions={
        connectedRows.length > 0 && pendingCount > 0 && onClaimAll ? (
          <button
            type="button"
            disabled={anyClaiming}
            onClick={() => void onClaimAll()}
            className="btn-press inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-[var(--btn-primary-bg)] px-2.5 text-[11px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-45"
          >
            <span className="tabular-nums-ui">
              {claimingGame === "All" ? (
                "Claiming..."
              ) : (
                <>
                  Claim all (<RollingValue value={pendingCount} />)
                </>
              )}
            </span>
          </button>
        ) : allClaimed ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--tone-success)] shrink-0">
            <Check className="h-3 w-3" />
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
        )
      }
    >
      {connectedRows.length === 0 ? (
        <WidgetCalmState
          title="No check-in accounts linked"
          subtitle="Connect HoYoLAB or SKPort in Settings for 1-click daily web rewards."
          action={
            <button
              type="button"
              onClick={onOpenSettings}
              className="btn-press inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-3 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <span>Open Game Accounts</span>
              <ArrowUpRight className="h-3 w-3" />
            </button>
          }
        />
      ) : allClaimed ? (
        /* Serene all-claimed streak summary — grounded cleanly beneath header with zero dead void */
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
          {rows >= 2 ? (
            <>
              <div className="surface-strip flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  {connectedRows.map((row, idx) => (
                    <button
                      key={row.id}
                      type="button"
                      disabled={!onSelectGame}
                      onClick={() => onSelectGame?.(row.id)}
                      title={`${row.label} — Day ${row.totalDays}`}
                      className={cn(
                        "inline-flex items-center gap-1.5 text-[11.5px] disabled:cursor-default",
                        onSelectGame ? "hover:text-[var(--text-primary)]" : ""
                      )}
                    >
                      {idx > 0 && (
                        <span
                          aria-hidden="true"
                          className="text-[var(--text-subtle)] -ml-1"
                        >
                          ·
                        </span>
                      )}
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: row.accent }}
                      />
                      <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                        {idx === 0 ? `Day ${row.totalDays}` : `${row.totalDays}`}
                      </span>
                    </button>
                  ))}
                </div>
                <span className="tabular-nums-ui text-[10.5px] text-[var(--text-subtle)]">
                  Next reset in <RollingCounter value={formatEtaShort(nextResetSec)} />
                </span>
              </div>

              <div className="min-h-0 flex-1 divide-y divide-[var(--border-subtle)] overflow-y-auto pb-0.5 pr-0.5">
                {connectedRows.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    disabled={!onSelectGame}
                    onClick={() => onSelectGame?.(row.id)}
                    className="row-interactive flex w-full items-center justify-between gap-2 rounded-md px-1.5 py-2 text-left text-[11.5px] disabled:cursor-default"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: row.accent }}
                      />
                      <span className="truncate font-medium text-[var(--text-secondary)]">
                        {row.label}
                      </span>
                    </span>
                    <span className="tabular-nums-ui inline-flex shrink-0 items-center gap-1 text-[11px] text-[var(--tone-success)]">
                      <Check className="h-3 w-3" />
                      <span>Day {row.totalDays}</span>
                    </span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div
                className={cn(
                  "grid min-h-0 flex-1 grid-cols-2 gap-1.5",
                  connectedRows.length > 2 ? "grid-rows-2" : "content-start"
                )}
              >
                {connectedRows.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    disabled={!onSelectGame}
                    onClick={() => onSelectGame?.(row.id)}
                    title={`${row.label} — Day ${row.totalDays} signed in`}
                    className={cn(
                      "flex items-center justify-between gap-1.5 rounded-lg bg-[var(--bg-sidebar)]/70 px-2.5 py-1.5 text-left text-[11.5px] transition-colors disabled:cursor-default",
                      onSelectGame ? "hover:bg-[var(--bg-elevated)]" : ""
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: row.accent }}
                      />
                      <span className="truncate font-medium text-[var(--text-secondary)]">
                        {row.shortName}
                      </span>
                    </span>
                    <span className="tabular-nums-ui inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-[var(--tone-success)]">
                      {row.totalDays > 0 && <span>D{row.totalDays}</span>}
                      <Check className="h-3 w-3" />
                    </span>
                  </button>
                ))}
              </div>
              <div className="tabular-nums-ui flex shrink-0 items-center justify-between gap-2 text-[10.5px] text-[var(--text-subtle)]">
                <span className="truncate">All signed in today</span>
                <span className="shrink-0">
                  Reset in <RollingCounter value={formatEtaShort(nextResetSec)} />
                </span>
              </div>
            </>
          )}
        </div>
      ) : rows === 1 ? (
        /* Crisp 2×2 tile grid anchored directly beneath header + subtle reset footer (zero dead gap) */
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
          <div
            className={cn(
              "grid min-h-0 flex-1 grid-cols-2 gap-1.5",
              connectedRows.length > 2 ? "grid-rows-2" : "content-start"
            )}
          >
            {connectedRows.map((row) => {
              const busy = claimingGame === row.id || claimingGame === "All";
              return (
                <div
                  key={row.id}
                  className="flex items-center justify-between gap-1.5 rounded-lg bg-[var(--bg-sidebar)]/70 px-2.5 py-1.5 text-[11.5px]"
                >
                  <button
                    type="button"
                    disabled={!onSelectGame}
                    onClick={() => onSelectGame?.(row.id)}
                    className="flex min-w-0 items-center gap-1.5 text-left disabled:cursor-default"
                  >
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: row.accent }}
                    />
                    <span className="truncate font-medium text-[var(--text-secondary)]">
                      {row.shortName}
                    </span>
                    {cols >= 3 && row.totalDays > 0 && (
                      <span className="tabular-nums-ui shrink-0 text-[10px] text-[var(--text-subtle)]">
                        D{row.totalDays}
                      </span>
                    )}
                  </button>

                  {row.signed ? (
                    <span
                      title="Signed in"
                      className="inline-flex shrink-0 items-center text-[var(--tone-success)]"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={anyClaiming || !row.onClaim}
                      onClick={() => row.onClaim && void row.onClaim()}
                      className="btn-press inline-flex h-5 shrink-0 items-center rounded bg-[var(--bg-elevated)] px-1.5 text-[10.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-45"
                    >
                      {busy ? "..." : "Claim"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <div className="tabular-nums-ui flex shrink-0 items-center justify-between gap-2 text-[10.5px] text-[var(--text-subtle)]">
            <span className="truncate">
              {connectedRows.length - pendingCount}/{connectedRows.length} claimed today
            </span>
            <span className="shrink-0">
              Reset in <RollingCounter value={formatEtaShort(nextResetSec)} />
            </span>
          </div>
        </div>
      ) : (
        /* Spacious layout at rows >= 2 with grounded summary header */
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
          <div className="surface-strip tabular-nums-ui flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-[11px] text-[var(--text-muted)]">
            <span>
              {connectedRows.length - pendingCount}/{connectedRows.length} claimed today
            </span>
            <span className="text-[10.5px] text-[var(--text-subtle)]">
              Reset in <RollingCounter value={formatEtaShort(nextResetSec)} />
            </span>
          </div>
          <div className="flex-1 min-h-0 divide-y divide-[var(--border-subtle)] overflow-y-auto pb-0.5 pr-0.5">
            {connectedRows.map((row) => {
              const busy = claimingGame === row.id || claimingGame === "All";
              return (
                <div
                  key={row.id}
                  className="flex items-center justify-between gap-2 py-2.5 text-[12px]"
                >
                  <button
                    type="button"
                    disabled={!onSelectGame}
                    onClick={() => onSelectGame?.(row.id)}
                    className="flex items-center gap-2 min-w-0 text-left disabled:cursor-default"
                  >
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
                  </button>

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
        </div>
      )}
    </WidgetFrame>
  );
});

/* ===========================
   8. ENDGAME & RESETS WIDGET
=========================== */

export function formatEndgameResetCountdown(endTimeSec: number): {
  label: string;
  urgent: boolean;
  tier: "calm" | "soon" | "imminent" | "critical";
} {
  if (!endTimeSec || endTimeSec <= 0) {
    return { label: "—", urgent: false, tier: "calm" };
  }
  const diffSec = endTimeSec - Math.floor(Date.now() / 1000);
  if (diffSec <= 0) {
    return { label: "Resetting", urgent: true, tier: "critical" };
  }
  const tier: "calm" | "soon" | "imminent" | "critical" =
    diffSec <= 6 * 3600
      ? "critical"
      : diffSec <= 24 * 3600
      ? "imminent"
      : diffSec <= 72 * 3600
      ? "soon"
      : "calm";
  const urgent = tier !== "calm";
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  if (days > 0) {
    return { label: `${days}d ${hours}h left`, urgent, tier };
  }
  if (hours > 0) {
    return { label: `${hours}h ${mins}m left`, urgent: true, tier };
  }
  return { label: `${Math.max(1, mins)}m left`, urgent: true, tier };
}

function arknightsResetUtcOffset(serverName?: string | null): number {
  const s = (serverName ?? "").toLowerCase();
  if (
    s.includes("jp") ||
    s.includes("japan") ||
    s.includes("kr") ||
    s.includes("korea")
  ) {
    return 9;
  }
  if (
    s.includes("cn") ||
    s.includes("china") ||
    s.includes("tw") ||
    s.includes("taiwan") ||
    s.includes("bili")
  ) {
    return 8;
  }
  return -7; // EN / Global (UTC-7)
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

export interface EndgameTrackerWidgetProps
  extends WidgetSizeProps,
    WidgetConfigProps {
  endgame?: EndgameSummaryResponse | null;
  arknightsNotes?: ArknightsNotesResponse | null;
  morimensProfile?: MorimensNotesResponse | null;
  enabledGames?: GameId[];
  syncing?: boolean;
  onRefresh?: () => void;
  onOpenSettings: () => void;
  onSelectGame?: (g: GameId) => void;
}

export const EndgameTrackerWidget = memo(function EndgameTrackerWidget({
  cols = 3,
  rows = 2,
  config,
  endgame,
  arknightsNotes,
  morimensProfile,
  enabledGames,
  syncing,
  onRefresh,
  onOpenSettings,
  onSelectGame,
}: EndgameTrackerWidgetProps) {
  const [filter, setFilter] = useState<"all" | "pending">(() =>
    config?.filter === "pending" ? "pending" : "all"
  );

  useEffect(() => {
    if (config?.filter === "all" || config?.filter === "pending") {
      setFilter(config.filter);
    }
  }, [config?.filter]);

  const combinedModes = useMemo<EndgameModeEntry[]>(() => {
    const enabledSet = enabledGames ? new Set(enabledGames) : null;
    const list: EndgameModeEntry[] = [];

    for (const m of endgame?.modes ?? []) {
      if (enabledSet && !enabledSet.has(m.game)) continue;
      list.push(m);
    }

    if (
      arknightsNotes?.connected &&
      arknightsNotes.note &&
      (arknightsNotes.note.weekly_orundum_max ?? 0) > 0 &&
      (!enabledSet || enabledSet.has("Arknights"))
    ) {
      const cur = arknightsNotes.note.weekly_orundum_current ?? 0;
      const max = arknightsNotes.note.weekly_orundum_max ?? 1800;
      const utcOffset = arknightsResetUtcOffset(arknightsNotes.note.server_name);
      list.push({
        id: "ak_annihilation",
        game: "Arknights",
        name: "Weekly Annihilation",
        progress: cur,
        max_progress: max,
        progress_label: `${cur} / ${max}`,
        detail: "Orundum weekly cap",
        end_time: nextMondayResetUnixSec(utcOffset),
        cleared: cur >= max,
      });
    }

    if (
      morimensProfile?.connected &&
      morimensProfile.profile?.challenges &&
      (!enabledSet || enabledSet.has("Morimens"))
    ) {
      const nowSec = Math.floor(Date.now() / 1000);
      for (const ch of morimensProfile.profile.challenges) {
        const endTime =
          ch.end_time > 0
            ? ch.end_time
            : ch.ends_in > 0
            ? nowSec + ch.ends_in
            : 0;
        const hasScore = ch.latest_score != null && ch.latest_score > 0;
        const maxProg =
          ch.career_best && ch.career_best > 0
            ? ch.career_best
            : hasScore
            ? ch.latest_score!
            : 1;
        list.push({
          id: `morimens_${ch.id}`,
          game: "Morimens",
          name: ch.name,
          progress: ch.latest_score ?? 0,
          max_progress: maxProg,
          progress_label: hasScore
            ? ch.latest_score!.toLocaleString()
            : ch.latest_label || "Pending",
          detail:
            hasScore && ch.latest_label
              ? ch.latest_label
              : ch.subtitle || "Morimens challenge",
          end_time: endTime,
          cleared: hasScore,
        });
      }
    }

    // Uncleared modes first sorted by soonest reset; cleared modes below sorted by soonest reset
    list.sort((a, b) => {
      if (a.cleared !== b.cleared) return a.cleared ? 1 : -1;
      const aEnd = a.end_time > 0 ? a.end_time : Number.MAX_SAFE_INTEGER;
      const bEnd = b.end_time > 0 ? b.end_time : Number.MAX_SAFE_INTEGER;
      return aEnd - bEnd;
    });

    return list;
  }, [endgame, arknightsNotes, morimensProfile, enabledGames]);

  const clearedCount = combinedModes.filter((m) => m.cleared).length;
  const visibleModes =
    filter === "pending"
      ? combinedModes.filter((m) => !m.cleared)
      : combinedModes;

  const showBar = cols >= 3;
  const twoCol = cols >= 5 && visibleModes.length > 1;
  const compactRow = rows === 1;
  const narrow = cols <= 2;

  return (
    <WidgetFrame
      title="Endgame & resets"
      icon={<Trophy />}
      badge={
        combinedModes.length > 0 ? (
          <span className="tabular-nums-ui inline-flex items-baseline gap-1 text-[11px] text-[var(--text-subtle)]">
            <RollingFraction
              current={clearedCount}
              max={combinedModes.length}
              currentClassName="text-[var(--text-secondary)] font-medium"
            />
            <span>cleared</span>
          </span>
        ) : null
      }
      actions={
        <>
          {combinedModes.length > 0 && (
            <SegmentedControl
              size="sm"
              value={filter}
              onChange={setFilter}
              options={ENDGAME_FILTER_OPTIONS}
            />
          )}
          {onRefresh && (
            <button
              type="button"
              disabled={syncing}
              onClick={onRefresh}
              title="Refresh endgame status"
              aria-label="Refresh endgame status"
              className="btn-press inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <RefreshCw className={cn("h-3 w-3", syncing ? "animate-spin" : "")} />
            </button>
          )}
        </>
      }
    >
      {combinedModes.length === 0 ? (
        <WidgetCalmState
          title="No endgame cycles tracked"
          subtitle="Connect HoYoLAB, Yostar Passport, or Morimens to track Spiral Abyss, MoC, Pure Fiction, Shiyu Defense & challenges."
          action={
            <button
              type="button"
              onClick={onOpenSettings}
              className="btn-press inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-3 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <span>Open Game Accounts</span>
              <ArrowUpRight className="h-3 w-3" />
            </button>
          }
        />
      ) : visibleModes.length === 0 ? (
        <WidgetCalmState
          title="All endgame cleared"
          subtitle="Every tracked cycle is complete until the next reset."
          action={
            <button
              type="button"
              onClick={() => setFilter("all")}
              className="btn-press inline-flex h-7 items-center rounded-lg bg-[var(--bg-elevated)] px-3 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              Show all ({combinedModes.length})
            </button>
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
          {visibleModes.map((mode) => {
            const meta = GAMES[mode.game];
            const reset = formatEndgameResetCountdown(mode.end_time);
            const pct =
              mode.max_progress > 0
                ? Math.min(
                    100,
                    Math.round((mode.progress / mode.max_progress) * 100)
                  )
                : 0;

            const rowContent = (
              <>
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
                        reset.tier === "critical"
                          ? mode.cleared
                            ? "text-[var(--tone-warning)]/85 font-medium"
                            : "text-[var(--tone-error)] font-semibold"
                          : reset.tier === "imminent"
                          ? mode.cleared
                            ? "text-[var(--tone-warning)]/85 font-medium"
                            : "text-[var(--tone-warning)] font-medium"
                          : reset.tier === "soon" && !mode.cleared
                          ? "text-[var(--tone-warning)]"
                          : "text-[var(--text-subtle)]"
                      )}
                    >
                      {reset.label === "—" ? (
                        reset.label
                      ) : (
                        <RollingCounter value={reset.label} />
                      )}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {showBar && (
                    <DotMatrixBar
                      percent={pct}
                      color={
                        mode.cleared
                          ? "var(--tone-success)"
                          : meta?.accent ?? "var(--tone-warning)"
                      }
                      size="xs"
                      className="w-11"
                      ariaLabel={`${mode.name} ${mode.progress_label}`}
                    />
                  )}
                  <span
                    className={cn(
                      "tabular-nums-ui text-[11px] font-medium text-right",
                      narrow ? "min-w-[46px]" : "min-w-[60px]",
                      mode.cleared
                        ? "text-[var(--tone-success)]"
                        : "text-[var(--text-secondary)]"
                    )}
                  >
                    {mode.progress_label}
                  </span>
                </div>
              </>
            );

            return onSelectGame ? (
              <button
                key={mode.id}
                type="button"
                onClick={() => onSelectGame(mode.game)}
                className={cn(
                  "row-interactive flex w-full items-center justify-between gap-2.5 rounded-md px-1.5 text-left text-[11.5px]",
                  compactRow ? "py-1.5" : "py-2",
                  twoCol ? "border-b border-[var(--border-subtle)]" : ""
                )}
              >
                {rowContent}
              </button>
            ) : (
              <div
                key={mode.id}
                className={cn(
                  "flex items-center justify-between gap-2.5 text-[11.5px]",
                  compactRow ? "py-1.5" : "py-2",
                  twoCol ? "border-b border-[var(--border-subtle)]" : ""
                )}
              >
                {rowContent}
              </div>
            );
          })}
        </div>
      )}
    </WidgetFrame>
  );
});

export function LiveRunPillOrb({ color }: { color: string }) {
  return <ThinkingOrb variant="braille" color={color} />;
}
