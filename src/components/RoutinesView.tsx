import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BaseEdge,
  EdgeLabelRenderer,
  Handle,
  Position,
  addEdge,
  getBezierPath,
  useConnection,
  useInternalNode,
  useNodesState,
  useEdgesState,
  useReactFlow,
  useViewport,
  BackgroundVariant,
  ConnectionLineType,
  MarkerType,
  type Connection,
  type Edge,
  type EdgeProps,
  type EdgeTypes,
  type Node,
  type NodeProps,
  type OnBeforeDelete,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Play,
  Square,
  Save,
  Plus,
  Copy,
  Trash2,
  GitBranch,
  Zap,
  Gamepad2,
  Flag,
  LayoutTemplate,
  CalendarClock,
  CheckCircle2,
  XCircle,
  SkipForward,
  Star,
  X,
  Lock,
  Moon,
  Power,
  ShieldCheck,
  RefreshCw,
  ChevronDown,
  Camera,
  Crosshair,
  Maximize2,
  Minimize2,
  FlaskConical,
  ZoomIn,
  ZoomOut,
} from "./icons";
import { AnimatePresence, motion } from "motion/react";
import { halcyonToast } from "../lib/halcyonToast";
import { DomainPickerField, HalcyonSelect } from "./HalcyonSelect";
import { PixelLoader } from "./PixelLoader";
import { SegmentedControl } from "./SegmentedControl";
import { ScheduleView, type ServerRegion } from "./SystemViews";
import { gentleEase, instantTransition, snappySpring } from "../lib/motion";
import { useVisualPrefs } from "../lib/preferences";
import {
  RoutineAppearancePicker,
  getRoutineColor,
  getRoutineIconComponent,
  type RoutineIconId,
} from "../lib/routineIcons";
import {
  ARKNIGHTS_IS_THEMES,
  ARKNIGHTS_STAGES,
  ENDFIELD_PRESETS,
  ENDFIELD_PROTOCOL_RUNS,
  FGO_APPLE_REFILLS,
  FGO_CHALDEA_GATE_TYPES,
  FGO_EVENT_ENTRY_INDICES,
  FGO_EVENT_SHOP_NOTICE,
  FGO_PRESETS,
  FGO_RUN_COUNTS,
  FGO_SUPPORT_MODES,
  GENSHIN_DOMAINS,
  GENSHIN_LEYLINE_TYPES,
  GENSHIN_NATIONS,
  GENSHIN_STYGIAN_BATTLEFIELDS,
  GENSHIN_WORLD_BOSSES,
  HSR_CURRENCYWARS_TYPES,
  HSR_DIVERGENT_TYPES,
  HSR_ECHO_OF_WAR_BOSSES,
  HSR_INSTANCE_TYPES,
  HSR_STAGES_BY_TYPE,
  NKAS_INTERCEPTION_BOSSES,
  NKAS_SIM_ROOM_DIFFICULTIES,
  ZZZ_CHARGE_CATEGORIES,
  ZZZ_DRIVE_DISC_DISMANTLE_LEVELS,
  ZZZ_LOST_VOID_EXTRA_TASKS,
  ZZZ_RESTORE_OPTIONS,
  ZZZ_STAGES_BY_CATEGORY,
  decodeZzzStageValue,
  encodeZzzStageValue,
  formatGenshinBossLabel,
  lookupZzzCategoryLabel,
  lookupZzzStageLabel,
} from "../lib/gameOptions";
import {
  deleteRoutine,
  dryRunRoutine,
  getBotConfig,
  getRoutineSchedule,
  listFgoBattlePlans,
  saveRoutine,
  syncRoutineSchedule,
  type BetterGiSettings,
  type FgoBattlePlanSummary,
  type MaaEndSettings,
  type MaaFgoSettings,
  type MaaSettings,
  type March7thSettings,
  type NkasSettings,
  type NodeStateEvent,
  type OneDragonSettings,
  type RoutineDocument,
  type RoutineEdge,
  type RoutineNode,
  type RoutineNodeStatus,
  type RoutineScheduleStatus,
  type ScheduleInfo,
} from "../lib/tauri";
import { AUTOMATED_GAME_LIST, GAMES, cn, type GameId } from "../lib/utils";
import { useLiveNodeStates } from "../lib/liveStores";

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Matches Rust `fetch_stamina_for_game_sync` — only games with a live stamina/sanity API.
const STAMINA_CONDITION_GAMES: readonly GameId[] = [
  "GenshinImpact",
  "StarRail",
  "ZenlessZoneZero",
  "Endfield",
  "Arknights",
];

function isStaminaConditionGame(gameId: string): boolean {
  return (STAMINA_CONDITION_GAMES as readonly string[]).includes(gameId);
}

function staminaResourceLabel(gameId: GameId): string | null {
  switch (gameId) {
    case "GenshinImpact":
      return "Resin";
    case "StarRail":
      return "TB Power";
    case "ZenlessZoneZero":
      return "Battery";
    case "Endfield":
    case "Arknights":
      return "Sanity";
    default:
      return null;
  }
}

const EDGE_STROKE_DEFAULT = "rgba(186, 214, 245, 0.34)";
const EDGE_STROKE_HOVER = "rgba(186, 214, 245, 0.72)";
const EDGE_MARKER_DEFAULT = "rgba(186, 214, 245, 0.36)";

interface GenshinOdTaskDef {
  key: string;
  taskType: string;
  label: string;
  defaultEnabled: boolean;
}

const GENSHIN_OD_TASKS: readonly GenshinOdTaskDef[] = [
  { key: "od_auto_domain", taskType: "自动秘境", label: "Domain", defaultEnabled: true },
  { key: "od_auto_leyline", taskType: "自动地脉花", label: "Ley Line", defaultEnabled: false },
  { key: "od_auto_boss", taskType: "自动首领讨伐", label: "Boss", defaultEnabled: false },
  { key: "od_auto_stygian", taskType: "自动幽境危战", label: "Stygian", defaultEnabled: false },
  { key: "od_craft_resin", taskType: "合成树脂", label: "Condensed Resin", defaultEnabled: true },
  { key: "od_claim_mail", taskType: "领取邮件", label: "Mail", defaultEnabled: true },
  { key: "od_claim_daily", taskType: "领取每日奖励", label: "Dailies", defaultEnabled: true },
  { key: "od_serenitea_pot", taskType: "领取尘歌壶奖励", label: "Teapot", defaultEnabled: false },
];

function readCfgString(cfg: unknown, key: string, fallback = ""): string {
  if (!cfg || typeof cfg !== "object") return fallback;
  const v = (cfg as Record<string, unknown>)[key];
  return typeof v === "string" ? v : fallback;
}

function readCfgNumber(cfg: unknown, key: string, fallback: number): number {
  if (!cfg || typeof cfg !== "object") return fallback;
  const v = (cfg as Record<string, unknown>)[key];
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function readCfgBool(cfg: unknown, key: string, fallback: boolean): boolean {
  if (!cfg || typeof cfg !== "object") return fallback;
  const v = (cfg as Record<string, unknown>)[key];
  return typeof v === "boolean" ? v : fallback;
}

function lookupGenshinOdDefault(
  cfg: BetterGiSettings | null,
  taskType: string,
  fallback: boolean
): boolean {
  const found = cfg?.one_dragon_tasks?.find((t) => t.task_type === taskType);
  return found ? found.enabled : fallback;
}

const ACTION_LABELS: Record<string, { label: string; short: string }> = {
  close_all: { label: "Close all games & bots", short: "Close all" },
  leave_last_open: { label: "Leave last game open", short: "Leave open" },
  lock_pc: { label: "Lock PC", short: "Lock PC" },
  sleep: { label: "Sleep PC (30s countdown)", short: "Sleep PC" },
  shutdown: { label: "Shut down PC (30s countdown)", short: "Shut down" },
};

interface LoadedBotConfigs {
  GenshinImpact: BetterGiSettings | null;
  StarRail: March7thSettings | null;
  ZenlessZoneZero: OneDragonSettings | null;
  Endfield: MaaEndSettings | null;
  Arknights: MaaSettings | null;
  Nikke: NkasSettings | null;
  FateGrandOrder: MaaFgoSettings | null;
}

const EMPTY_BOT_CONFIGS: LoadedBotConfigs = {
  GenshinImpact: null,
  StarRail: null,
  ZenlessZoneZero: null,
  Endfield: null,
  Arknights: null,
  Nikke: null,
  FateGrandOrder: null,
};

interface AppendMenuAnchor {
  nodeId: string;
  handleId?: string;
}

interface RoutineRuntimeContextValue {
  liveNodeStates: Record<string, NodeStateEvent>;
  dryRunStates: Record<string, { status: RoutineNodeStatus; detail: string }> | null;
  isThisRoutineRunning: boolean;
  selectedRoutineId: string | null;
  botConfigs: LoadedBotConfigs;
  fgoBattlePlans: FgoBattlePlanSummary[];
  connectedSources: Set<string>;
  openAppendMenu: AppendMenuAnchor | null;
  setOpenAppendMenu: (next: AppendMenuAnchor | null) => void;
  onQuickAppend: (
    sourceId: string,
    sourceHandle: string | undefined,
    nextType: "game" | "condition" | "action"
  ) => void;
  onDeleteEdge: (edgeId: string) => void;
  nextSuggestedGame: GameId;
  enableAnimations: boolean;
}

const EMPTY_CONNECTED_SOURCES = new Set<string>();
const NOOP = () => {};

const RoutineRuntimeContext = createContext<RoutineRuntimeContextValue>({
  liveNodeStates: {},
  dryRunStates: null,
  isThisRoutineRunning: false,
  selectedRoutineId: null,
  botConfigs: EMPTY_BOT_CONFIGS,
  fgoBattlePlans: [],
  connectedSources: EMPTY_CONNECTED_SOURCES,
  openAppendMenu: null,
  setOpenAppendMenu: NOOP,
  onQuickAppend: NOOP,
  onDeleteEdge: NOOP,
  nextSuggestedGame: "GenshinImpact",
  enableAnimations: true,
});

function useRoutineNodeRuntime(nodeId: string): {
  liveStatus?: RoutineNodeStatus;
  liveDetail?: string;
} {
  const { liveNodeStates, dryRunStates, isThisRoutineRunning, selectedRoutineId } =
    useContext(RoutineRuntimeContext);
  const live = selectedRoutineId
    ? liveNodeStates[`${selectedRoutineId}:${nodeId}`]
    : undefined;
  const preview =
    !isThisRoutineRunning && dryRunStates ? dryRunStates[nodeId] : undefined;
  return {
    liveStatus: live?.status ?? preview?.status,
    liveDetail: live?.detail ?? preview?.detail ?? undefined,
  };
}

const EMPTY_OVERRIDES: Record<string, unknown> = {};

const FLOW_DEFAULT_EDGE_OPTIONS = {
  type: "routine",
  markerEnd: {
    type: MarkerType.ArrowClosed,
    width: 14,
    height: 14,
    color: EDGE_MARKER_DEFAULT,
  },
};
const FLOW_PRO_OPTIONS = { hideAttribution: true } as const;

/* ===========================
   LAYOUT GEOMETRY HELPERS
=========================== */

function estNodeDimensions(n: Node): { width: number; height: number } {
  const measured = (
    n as Node & { measured?: { width?: number; height?: number } }
  ).measured;
  const width =
    typeof measured?.width === "number" && measured.width > 80
      ? measured.width
      : n.type === "game"
      ? 258
      : n.type === "condition"
      ? 232
      : n.type === "action"
      ? 218
      : 216;
  const height =
    typeof measured?.height === "number" && measured.height > 40
      ? measured.height
      : n.type === "game"
      ? 152
      : n.type === "condition"
      ? 138
      : n.type === "action"
      ? 116
      : 112;
  return { width, height };
}

function computeViewportAwareLayout(
  nodes: Node[],
  edges: Edge[],
  canvasWidth: number
): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  const trigger = nodes.find((n) => n.type === "trigger") ?? nodes[0];
  if (!trigger) return positions;

  // Build adjacency maps
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  for (const n of nodes) {
    outgoing.set(n.id, []);
    incoming.set(n.id, []);
  }
  for (const e of edges) {
    outgoing.get(e.source)?.push(e.target);
    incoming.get(e.target)?.push(e.source);
  }

  // Longest-path DAG layering from trigger (cycle-safe) so every edge flows forward cleanly
  const layerOf = new Map<string, number>();
  const order: string[] = [];
  const seenOrder = new Set<string>();
  const dfs = (id: string, depth: number, stack: Set<string>) => {
    if (stack.has(id) || depth > 32) return;
    const prev = layerOf.get(id);
    if (prev !== undefined && prev >= depth) return;
    layerOf.set(id, depth);
    if (!seenOrder.has(id)) {
      seenOrder.add(id);
      order.push(id);
    }
    stack.add(id);
    for (const nxt of outgoing.get(id) ?? []) {
      dfs(nxt, depth + 1, stack);
    }
    stack.delete(id);
  };
  dfs(trigger.id, 0, new Set<string>());

  // Append any disconnected nodes to a tidy trailing column
  let maxLayer = 0;
  for (const v of layerOf.values()) maxLayer = Math.max(maxLayer, v);
  for (const n of nodes) {
    if (!layerOf.has(n.id)) {
      layerOf.set(n.id, maxLayer + 1);
      order.push(n.id);
    }
  }

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const byLayer = new Map<number, Node[]>();
  for (const n of nodes) {
    const l = layerOf.get(n.id) ?? 0;
    const arr = byLayer.get(l) ?? [];
    arr.push(n);
    byLayer.set(l, arr);
  }

  const isLinearChain = Array.from(byLayer.values()).every(
    (arr) => arr.length === 1
  );

  if (isLinearChain) {
    const orderedNodes = order
      .map((id) => nodeById.get(id))
      .filter((n): n is Node => Boolean(n));
    const dims = orderedNodes.map(estNodeDimensions);
    const hGap = 54;
    const rowChannelGap = 86;
    const availableW = Math.max(440, canvasWidth - 88);

    const maxRowWidthFor = (cols: number) => {
      const colMaxW = new Array<number>(cols).fill(0);
      dims.forEach((d, idx) => {
        const c = idx % cols;
        if (d.width > colMaxW[c]) colMaxW[c] = d.width;
      });
      return (
        colMaxW.reduce((sum, w) => sum + w, 0) + Math.max(0, cols - 1) * hGap
      );
    };

    // Prefer a single crisp row if it fits comfortably at >= 0.88x zoom;
    // otherwise choose the cleanest multi-row column count for the visible canvas width.
    let colsPerRow = orderedNodes.length;
    if (orderedNodes.length > 1) {
      const singleRowW = maxRowWidthFor(orderedNodes.length);
      if (singleRowW <= availableW / 0.88) {
        colsPerRow = orderedNodes.length;
      } else {
        const maxCandidate = Math.min(orderedNodes.length - 1, 4);
        let chosen = 2;
        for (let cols = maxCandidate; cols >= 2; cols -= 1) {
          // Avoid lopsided 3+1 when 2+2 is cleaner
          if (orderedNodes.length === 4 && cols === 3) continue;
          if (maxRowWidthFor(cols) <= availableW / 0.84) {
            chosen = cols;
            break;
          }
        }
        if (availableW < 490) {
          chosen = 1;
        }
        colsPerRow = chosen;
      }
    }

    // Align columns cleanly across rows using each column's max width
    const colWidths = new Array<number>(colsPerRow).fill(0);
    dims.forEach((d, idx) => {
      const c = idx % colsPerRow;
      if (d.width > colWidths[c]) colWidths[c] = d.width;
    });
    const colX: number[] = [];
    let cursorX = 48;
    for (let c = 0; c < colsPerRow; c += 1) {
      colX.push(cursorX);
      cursorX += colWidths[c] + hGap;
    }

    // Group into rows, horizontally center shorter trailing rows so the graph looks
    // balanced instead of lopsided, vertically center shorter cards inside each row,
    // and reserve a generous inter-row channel for graceful rounded wrap-around curves.
    const fullRowWidth =
      colWidths.reduce((sum, w) => sum + w, 0) +
      Math.max(0, colsPerRow - 1) * hGap;
    const rowCount = Math.ceil(orderedNodes.length / colsPerRow);
    let cursorY = 56;
    for (let r = 0; r < rowCount; r += 1) {
      const start = r * colsPerRow;
      const end = Math.min(orderedNodes.length, start + colsPerRow);
      const countInRow = end - start;
      let rowMaxH = 0;
      let rowWidth = 0;
      for (let i = start; i < end; i += 1) {
        rowMaxH = Math.max(rowMaxH, dims[i].height);
        rowWidth += dims[i].width;
      }
      rowWidth += Math.max(0, countInRow - 1) * hGap;

      const isPartialRow = countInRow < colsPerRow;
      let partialX = 48 + Math.round(Math.max(0, (fullRowWidth - rowWidth) / 2));

      for (let i = start; i < end; i += 1) {
        const c = i - start;
        const node = orderedNodes[i];
        const d = dims[i];
        const x = isPartialRow ? partialX : colX[c];
        if (isPartialRow) {
          partialX += d.width + hGap;
        }
        positions.set(node.id, {
          x,
          y: Math.round(cursorY + (rowMaxH - d.height) / 2),
        });
      }
      cursorY += rowMaxH + rowChannelGap;
    }
    return positions;
  }

  // Branching DAG: barycenter sibling ordering + per-layer dynamic width + height-aware vertical centering
  const sortedLayers = Array.from(byLayer.keys()).sort((a, b) => a - b);
  const hGap = 68;
  const vGap = 44;
  const centerY = 240;

  let cursorX = 48;
  for (const layer of sortedLayers) {
    const siblings = [...(byLayer.get(layer) ?? [])];
    if (layer > 0 && siblings.length > 1) {
      siblings.sort((a, b) => {
        const avgParentY = (node: Node) => {
          const parents = incoming.get(node.id) ?? [];
          const ys = parents
            .map((pid) => positions.get(pid)?.y)
            .filter((y): y is number => typeof y === "number");
          if (ys.length === 0) return 0;
          return ys.reduce((acc, y) => acc + y, 0) / ys.length;
        };
        return avgParentY(a) - avgParentY(b);
      });
    }

    const layerDims = siblings.map(estNodeDimensions);
    const layerMaxW = Math.max(216, ...layerDims.map((d) => d.width));
    const totalH =
      layerDims.reduce((sum, d) => sum + d.height, 0) +
      Math.max(0, siblings.length - 1) * vGap;
    let cursorY = Math.round(centerY - totalH / 2);

    siblings.forEach((node, i) => {
      positions.set(node.id, {
        x: cursorX,
        y: cursorY,
      });
      cursorY += layerDims[i].height + vGap;
    });

    cursorX += layerMaxW + hGap;
  }

  return positions;
}

interface EffectiveStepTask {
  label: string;
  overridden: boolean;
  tone?: "on" | "off";
}

interface EffectiveStepSummary {
  primaryTarget: string;
  primarySublabel?: string;
  targetOverridden: boolean;
  tasks: EffectiveStepTask[];
}

function countLogicalOverrides(
  gameId: GameId,
  overrides: Record<string, unknown>
): number {
  const keys = Object.keys(overrides);
  if (
    gameId === "StarRail" &&
    "instance_type" in overrides &&
    "instance_name" in overrides
  ) {
    return Math.max(1, keys.length - 1);
  }
  if (gameId === "ZenlessZoneZero") {
    const stageKeys = [
      "charge_category",
      "charge_mission_type",
      "charge_mission_name",
    ].filter((k) => k in overrides).length;
    if (stageKeys > 1) {
      return Math.max(1, keys.length - (stageKeys - 1));
    }
  }
  return keys.length;
}

function resolveFgoPreset(
  overrides: Record<string, unknown>,
  cfg: MaaFgoSettings | null
): { preset: string; overridden: boolean } {
  const cfgPreset = cfg?.preset || "DailyFull";
  const overridden = "preset" in overrides;
  return {
    preset: overridden ? String(overrides.preset ?? cfgPreset) : cfgPreset,
    overridden,
  };
}

function countEffectiveOverrides(
  gameId: GameId,
  overrides: Record<string, unknown>,
  configs: LoadedBotConfigs
): number {
  if (gameId === "FateGrandOrder") {
    const { preset } = resolveFgoPreset(overrides, configs.FateGrandOrder);
    if (preset === "EventShopExchange") {
      return "preset" in overrides ? 1 : 0;
    }
  }
  return countLogicalOverrides(gameId, overrides);
}

function lookupGenshinDomainLabel(raw: string): string {
  if (!raw) return "Bot default domain";
  return GENSHIN_DOMAINS.find((d) => d.value === raw)?.label ?? raw;
}

function lookupHsrTypeLabel(instType: string): string {
  return HSR_INSTANCE_TYPES.find((t) => t.value === instType)?.label ?? instType;
}

function lookupHsrStageLabel(instType: string, instName: string): string {
  const typeLabel = lookupHsrTypeLabel(instType);
  const stageLabel =
    (HSR_STAGES_BY_TYPE[instType] ?? []).find((s) => s.value === instName)
      ?.label ?? instName;
  if (stageLabel) return `${stageLabel}`;
  if (typeLabel) return typeLabel;
  return "Bot default stage";
}

function computeEffectiveGameSummary(
  gameId: GameId,
  overrides: Record<string, unknown>,
  configs: LoadedBotConfigs,
  fgoBattlePlans: FgoBattlePlanSummary[] = []
): EffectiveStepSummary {
  const tasks: EffectiveStepTask[] = [];

  if (gameId === "GenshinImpact") {
    const cfg = configs.GenshinImpact;
    const rawDomain =
      "domain_name" in overrides
        ? String(overrides.domain_name ?? "")
        : cfg?.domain_name ?? "";
    const domainOn =
      "od_auto_domain" in overrides
        ? Boolean(overrides.od_auto_domain)
        : lookupGenshinOdDefault(cfg, "自动秘境", true);
    const leylineOn =
      "od_auto_leyline" in overrides
        ? Boolean(overrides.od_auto_leyline)
        : lookupGenshinOdDefault(cfg, "自动地脉花", false);
    const bossOn =
      "od_auto_boss" in overrides
        ? Boolean(overrides.od_auto_boss)
        : lookupGenshinOdDefault(cfg, "自动首领讨伐", false);
    const stygianOn =
      "od_auto_stygian" in overrides
        ? Boolean(overrides.od_auto_stygian)
        : lookupGenshinOdDefault(cfg, "自动幽境危战", false);

    const bossRaw =
      "boss_name" in overrides
        ? String(overrides.boss_name ?? "")
        : readCfgString(cfg, "boss_name", "");
    const bossLabel = formatGenshinBossLabel(bossRaw);
    const leylineTypeRaw =
      "leyline_type" in overrides
        ? String(overrides.leyline_type ?? "")
        : readCfgString(cfg, "leyline_type", "启示之花");
    const leylineTypeShort =
      leylineTypeRaw === "藏金之花" ? "Mora" : "EXP";
    const leylineCountryRaw =
      "leyline_country" in overrides
        ? String(overrides.leyline_country ?? "")
        : readCfgString(cfg, "leyline_country", "蒙德");
    const leylineNationLabel =
      GENSHIN_NATIONS.find((n) => n.value === leylineCountryRaw)?.label ??
      leylineCountryRaw;
    const stygianNum =
      "stygian_boss_num" in overrides
        ? Number(overrides.stygian_boss_num ?? 1)
        : readCfgNumber(cfg, "stygian_boss_num", 1);

    const hasLeylineOverride =
      "od_auto_leyline" in overrides ||
      "leyline_type" in overrides ||
      "leyline_country" in overrides ||
      "leyline_count" in overrides ||
      "leyline_resin_exhaustion" in overrides ||
      "leyline_team" in overrides;
    const hasBossOverride =
      "od_auto_boss" in overrides ||
      "boss_name" in overrides ||
      "boss_team_name" in overrides ||
      "boss_specify_run_count" in overrides ||
      "boss_run_count" in overrides;
    const hasStygianOverride =
      "od_auto_stygian" in overrides ||
      "stygian_boss_num" in overrides ||
      "stygian_fight_team_name" in overrides;

    let primaryTarget = `Domain: ${lookupGenshinDomainLabel(rawDomain)}`;
    let targetOverridden = "domain_name" in overrides;
    let primarySublabel: string | undefined;

    if (!domainOn && bossOn) {
      primaryTarget = `Boss: ${bossLabel || "Bot default boss"}`;
      targetOverridden = hasBossOverride || "od_auto_domain" in overrides;
    } else if (!domainOn && leylineOn) {
      primaryTarget = `Ley Line: ${leylineTypeShort} · ${leylineNationLabel}`;
      targetOverridden = hasLeylineOverride || "od_auto_domain" in overrides;
    } else if (!domainOn && stygianOn) {
      primaryTarget = `Stygian: Battlefield ${stygianNum}`;
      targetOverridden = hasStygianOverride || "od_auto_domain" in overrides;
    }

    if ("party_name" in overrides && String(overrides.party_name ?? "").trim()) {
      primarySublabel = `Party: ${String(overrides.party_name).trim()}`;
    } else if (
      "fight_strategy_name" in overrides &&
      String(overrides.fight_strategy_name ?? "").trim()
    ) {
      primarySublabel = `Strategy: ${String(overrides.fight_strategy_name).trim()}`;
    }

    if (hasBossOverride && (domainOn || !bossOn)) {
      tasks.push({
        label: bossOn
          ? `+ Boss${bossLabel ? `: ${bossLabel}` : ""}`
          : "Skip Boss",
        overridden: true,
        tone: bossOn ? "on" : "off",
      });
    } else if (bossOn && domainOn) {
      tasks.push({
        label: bossLabel ? `Boss: ${bossLabel}` : "Boss Hunt",
        overridden: false,
        tone: "on",
      });
    }

    if (hasLeylineOverride && (domainOn || !leylineOn)) {
      tasks.push({
        label: leylineOn
          ? `+ Ley Line (${leylineTypeShort} · ${leylineNationLabel})`
          : "Skip Ley Line",
        overridden: true,
        tone: leylineOn ? "on" : "off",
      });
    } else if (leylineOn && domainOn) {
      tasks.push({
        label: `Ley Line (${leylineTypeShort})`,
        overridden: false,
        tone: "on",
      });
    }

    if (hasStygianOverride && (domainOn || !stygianOn)) {
      tasks.push({
        label: stygianOn ? `+ Stygian BF ${stygianNum}` : "Skip Stygian",
        overridden: true,
        tone: stygianOn ? "on" : "off",
      });
    } else if (stygianOn && domainOn) {
      tasks.push({
        label: `Stygian BF ${stygianNum}`,
        overridden: false,
        tone: "on",
      });
    }

    if ("od_auto_domain" in overrides && !domainOn) {
      tasks.push({ label: "Skip Domain", overridden: true, tone: "off" });
    }
    if ("od_craft_resin" in overrides) {
      const on = Boolean(overrides.od_craft_resin);
      tasks.push({
        label: on ? "+ Craft Resin" : "Skip Craft Resin",
        overridden: true,
        tone: on ? "on" : "off",
      });
    }
    if ("od_claim_mail" in overrides) {
      const on = Boolean(overrides.od_claim_mail);
      tasks.push({
        label: on ? "+ Mail" : "Skip Mail",
        overridden: true,
        tone: on ? "on" : "off",
      });
    }
    if ("od_claim_daily" in overrides) {
      const on = Boolean(overrides.od_claim_daily);
      tasks.push({
        label: on ? "+ One-Dragon Dailies" : "Skip OD Dailies",
        overridden: true,
        tone: on ? "on" : "off",
      });
    }
    if ("od_serenitea_pot" in overrides) {
      const on = Boolean(overrides.od_serenitea_pot);
      tasks.push({
        label: on ? "+ Teapot" : "Skip Teapot",
        overridden: true,
        tone: on ? "on" : "off",
      });
    }

    const dailyOverridden = "auto_claim_daily_rewards" in overrides;
    const dailyOn = dailyOverridden
      ? Boolean(overrides.auto_claim_daily_rewards)
      : cfg?.auto_claim_daily_rewards ?? true;
    if (dailyOn) {
      tasks.push({
        label: "Katheryne dailies",
        overridden: dailyOverridden,
        tone: "on",
      });
    } else if (dailyOverridden) {
      tasks.push({ label: "Skip dailies", overridden: true, tone: "off" });
    }

    const expOverridden = "auto_re_explore" in overrides;
    const expOn = expOverridden
      ? Boolean(overrides.auto_re_explore)
      : cfg?.auto_re_explore ?? true;
    if (expOn) {
      tasks.push({
        label: "Expeditions",
        overridden: expOverridden,
        tone: "on",
      });
    } else if (expOverridden) {
      tasks.push({ label: "Skip expeditions", overridden: true, tone: "off" });
    }

    const guideOverridden = "training_guide_calc_runs" in overrides;
    const guideOn = guideOverridden
      ? Boolean(overrides.training_guide_calc_runs)
      : cfg?.training_guide_calc_runs ?? true;
    if (guideOn) {
      tasks.push({
        label: "Auto Resin",
        overridden: guideOverridden,
        tone: "on",
      });
    } else if (guideOverridden) {
      tasks.push({ label: "Skip Auto Resin", overridden: true, tone: "off" });
    }

    const resinOverridden = "specify_resin_use" in overrides;
    const resinOn = resinOverridden
      ? Boolean(overrides.specify_resin_use)
      : cfg?.specify_resin_use ?? false;
    if (resinOn) {
      tasks.push({
        label: "Custom resin",
        overridden: resinOverridden,
        tone: "on",
      });
    } else if (resinOverridden) {
      tasks.push({ label: "Default resin", overridden: true, tone: "off" });
    }

    tasks.sort((a, b) => Number(b.overridden) - Number(a.overridden));

    return {
      primaryTarget,
      primarySublabel,
      targetOverridden,
      tasks,
    };
  }

  if (gameId === "StarRail") {
    const cfg = configs.StarRail;
    const targetOverridden =
      "instance_type" in overrides || "instance_name" in overrides;
    const instType =
      "instance_type" in overrides
        ? String(overrides.instance_type ?? "")
        : cfg?.instance_type ?? "侵蚀隧洞";
    const instName =
      "instance_name" in overrides
        ? String(overrides.instance_name ?? "")
        : cfg?.instance_name ?? "";
    const stageLabel = lookupHsrStageLabel(instType, instName);
    const typeLabel = lookupHsrTypeLabel(instType);
    const primaryTarget = `Farm: ${stageLabel}`;
    const primarySublabel =
      targetOverridden && typeLabel && typeLabel !== stageLabel
        ? typeLabel
        : undefined;

    const pushBoolTask = (
      key: string,
      cfgVal: boolean | undefined,
      onLabel: string,
      offLabel: string,
      fallback = false
    ) => {
      const overridden = key in overrides;
      const val = overridden ? Boolean(overrides[key]) : cfgVal ?? fallback;
      if (val) {
        tasks.push({ label: onLabel, overridden, tone: "on" });
      } else if (overridden) {
        tasks.push({ label: offLabel, overridden: true, tone: "off" });
      }
    };

    pushBoolTask("daily_enable", cfg?.daily_enable, "Daily training", "Skip Dailies", true);
    if ("power_enable" in overrides) {
      const on = Boolean(overrides.power_enable);
      tasks.push({
        label: on ? "Spend TB Power" : "Skip TB Power",
        overridden: true,
        tone: on ? "on" : "off",
      });
    }

    const duOverridden =
      "weekly_divergent_enable" in overrides ||
      "weekly_divergent_type" in overrides ||
      "weekly_divergent_level" in overrides;
    const duOn =
      "weekly_divergent_enable" in overrides
        ? Boolean(overrides.weekly_divergent_enable)
        : cfg?.weekly_divergent_enable ?? false;
    if (duOn) {
      const duType =
        "weekly_divergent_type" in overrides
          ? String(overrides.weekly_divergent_type ?? "cycle")
          : readCfgString(cfg, "weekly_divergent_type", "cycle");
      const duLvl =
        "weekly_divergent_level" in overrides
          ? Number(overrides.weekly_divergent_level ?? 5)
          : readCfgNumber(cfg, "weekly_divergent_level", 5);
      const duSuffix =
        "weekly_divergent_type" in overrides || "weekly_divergent_level" in overrides
          ? ` (${duType === "normal" ? "Conv." : "Cycle"} V${duLvl})`
          : "";
      tasks.push({
        label: `+ Divergent Univ.${duSuffix}`,
        overridden: duOverridden,
        tone: "on",
      });
    } else if ("weekly_divergent_enable" in overrides) {
      tasks.push({ label: "Skip Divergent Univ.", overridden: true, tone: "off" });
    }

    const eowOverridden =
      "echo_of_war_enable" in overrides || "echo_of_war_name" in overrides;
    const eowOn =
      "echo_of_war_enable" in overrides
        ? Boolean(overrides.echo_of_war_enable)
        : cfg?.echo_of_war_enable ?? false;
    const eowBossRaw =
      "echo_of_war_name" in overrides
        ? String(overrides.echo_of_war_name ?? "")
        : readCfgString(cfg, "echo_of_war_name", "");
    const eowBossLabel =
      HSR_ECHO_OF_WAR_BOSSES.find((b) => b.value === eowBossRaw)?.label ?? eowBossRaw;
    if (eowOn) {
      tasks.push({
        label:
          "echo_of_war_name" in overrides && eowBossLabel
            ? `+ EoW: ${eowBossLabel}`
            : "+ Echo of War",
        overridden: eowOverridden,
        tone: "on",
      });
    } else if ("echo_of_war_enable" in overrides) {
      tasks.push({ label: "Skip Echo of War", overridden: true, tone: "off" });
    }

    const cwOverridden =
      "currencywars_enable" in overrides || "currencywars_type" in overrides;
    const cwOn =
      "currencywars_enable" in overrides
        ? Boolean(overrides.currencywars_enable)
        : cfg?.currencywars_enable ?? false;
    if (cwOn) {
      const cwType =
        "currencywars_type" in overrides
          ? String(overrides.currencywars_type ?? "overclock")
          : readCfgString(cfg, "currencywars_type", "overclock");
      tasks.push({
        label:
          "currencywars_type" in overrides
            ? `+ Currency Wars (${cwType === "normal" ? "Std" : "OC"})`
            : "+ Currency Wars",
        overridden: cwOverridden,
        tone: "on",
      });
    } else if ("currencywars_enable" in overrides) {
      tasks.push({ label: "Skip Currency Wars", overridden: true, tone: "off" });
    }

    pushBoolTask(
      "use_reserved_trailblaze_power",
      cfg?.use_reserved_trailblaze_power,
      "+ Reserved Power",
      "No Reserved Power"
    );
    pushBoolTask("use_fuel", cfg?.use_fuel, "+ Use Fuel", "No Fuel");
    pushBoolTask("forgottenhall_enable", cfg?.forgottenhall_enable, "+ MoC", "Skip MoC");
    pushBoolTask("purefiction_enable", cfg?.purefiction_enable, "+ Pure Fiction", "Skip PF");
    pushBoolTask("apocalyptic_enable", cfg?.apocalyptic_enable, "+ Apocalyptic", "Skip AS");
    pushBoolTask(
      "relic_bag_cleanup_enable",
      cfg?.relic_bag_cleanup_enable,
      "+ Relic Cleanup",
      "Skip Relic Cleanup"
    );

    tasks.sort((a, b) => Number(b.overridden) - Number(a.overridden));

    return {
      primaryTarget,
      primarySublabel,
      targetOverridden,
      tasks,
    };
  }

  if (gameId === "Endfield") {
    const cfg = configs.Endfield;
    const presetOverridden = "preset" in overrides;
    const presetVal = presetOverridden
      ? String(overrides.preset ?? "DailyFull")
      : cfg?.preset ?? "DailyFull";
    const presetLabel =
      ENDFIELD_PRESETS.find((p) => p.value === presetVal)?.label ?? presetVal;

    const boolFor = (key: keyof MaaEndSettings, fallback: boolean) => {
      const ov = key in overrides;
      const val = ov ? Boolean(overrides[key]) : Boolean(cfg?.[key] ?? fallback);
      return { ov, val };
    };

    const ps = boolFor("protocol_space", true);
    const ess = boolFor("auto_essence", false);
    const dij = boolFor("dijiang_rewards", true);
    const del = boolFor("delivery_jobs", true);
    const chk = boolFor("auto_check_in", true);

    const psRunsOverridden = "protocol_space_runs" in overrides;
    const psRuns = psRunsOverridden
      ? String(overrides.protocol_space_runs ?? "Unlimited")
      : cfg?.protocol_space_runs ?? "Unlimited";
    if (ps.val) {
      tasks.push({
        label: psRunsOverridden
          ? `Protocol (${psRuns === "Unlimited" ? "All" : `${psRuns}x`})`
          : "Protocol Space",
        overridden: ps.ov || psRunsOverridden,
        tone: "on",
      });
    } else if (ps.ov) {
      tasks.push({ label: "Skip Protocol Space", overridden: true, tone: "off" });
    }

    if (ess.val) tasks.push({ label: "+ Auto Essence", overridden: ess.ov, tone: "on" });
    else if (ess.ov) tasks.push({ label: "Skip Essence", overridden: true, tone: "off" });

    if (dij.val) tasks.push({ label: "Dijiang", overridden: dij.ov, tone: "on" });
    else if (dij.ov) tasks.push({ label: "Skip Dijiang", overridden: true, tone: "off" });

    if (del.val) tasks.push({ label: "Deliveries", overridden: del.ov, tone: "on" });
    else if (del.ov) tasks.push({ label: "Skip Deliveries", overridden: true, tone: "off" });

    if (chk.val) tasks.push({ label: "SKPort Check-in", overridden: chk.ov, tone: "on" });
    else if (chk.ov) tasks.push({ label: "Skip Check-in", overridden: true, tone: "off" });

    for (const [key, onLbl, offLbl] of [
      ["visit_friends", "+ Visit Friends", "Skip Friends"],
      ["credit_shopping", "+ Credit Shop", "Skip Shop"],
      ["sell_product", "+ Sell Product", "Skip Selling"],
      ["daily_rewards", "+ Daily Rewards", "Skip Rewards"],
    ] as const) {
      if (key in overrides) {
        const on = Boolean(overrides[key]);
        tasks.push({ label: on ? onLbl : offLbl, overridden: true, tone: on ? "on" : "off" });
      }
    }

    tasks.sort((a, b) => Number(b.overridden) - Number(a.overridden));

    return {
      primaryTarget: `Preset: ${presetLabel}`,
      primarySublabel: presetOverridden ? "MaaEnd Preset" : undefined,
      targetOverridden: presetOverridden,
      tasks,
    };
  }

  if (gameId === "Arknights") {
    const cfg = configs.Arknights;
    const stageOverridden = "stage" in overrides;
    const stageVal = stageOverridden
      ? String(overrides.stage ?? "1-7")
      : cfg?.stage ?? "1-7";
    const stageLabel =
      ARKNIGHTS_STAGES.find((s) => s.value === stageVal)?.label ?? stageVal;

    const boolFor = (key: keyof MaaSettings, fallback: boolean) => {
      const ov = key in overrides;
      const val = ov ? Boolean(overrides[key]) : Boolean(cfg?.[key] ?? fallback);
      return { ov, val };
    };

    const fight = boolFor("startup_auto_fight", true);
    const recruit = boolFor("auto_recruit", true);
    const infra = boolFor("infra_auto_shift", true);
    const mall = boolFor("mall_credit_fight", true);
    const rogue = boolFor("roguelike_enable", false);

    if (fight.val) tasks.push({ label: "Auto-fight", overridden: fight.ov, tone: "on" });
    else if (fight.ov) tasks.push({ label: "Skip Fight", overridden: true, tone: "off" });

    if (recruit.val) tasks.push({ label: "Recruit", overridden: recruit.ov, tone: "on" });
    else if (recruit.ov) tasks.push({ label: "Skip Recruit", overridden: true, tone: "off" });

    if (infra.val) tasks.push({ label: "Base Shift", overridden: infra.ov, tone: "on" });
    else if (infra.ov) tasks.push({ label: "Skip Base", overridden: true, tone: "off" });

    if (mall.val) tasks.push({ label: "Credit Store", overridden: mall.ov, tone: "on" });
    else if (mall.ov) tasks.push({ label: "Skip Store", overridden: true, tone: "off" });

    const isThemeOverridden = "roguelike_theme" in overrides;
    const isTheme = isThemeOverridden
      ? String(overrides.roguelike_theme ?? "Sarkaz")
      : cfg?.roguelike_theme ?? "Sarkaz";
    if (rogue.val) {
      tasks.push({
        label: isThemeOverridden ? `+ IS: ${isTheme}` : "+ Integrated Strat.",
        overridden: rogue.ov || isThemeOverridden,
        tone: "on",
      });
    } else if (rogue.ov) {
      tasks.push({ label: "Skip IS", overridden: true, tone: "off" });
    }

    if ("use_medicine" in overrides) {
      const n = Number(overrides.use_medicine ?? 0);
      tasks.push({
        label: n > 0 ? `+${n} Potions` : "No Potions",
        overridden: true,
        tone: n > 0 ? "on" : "off",
      });
    }
    if ("use_stone" in overrides) {
      const n = Number(overrides.use_stone ?? 0);
      tasks.push({
        label: n > 0 ? `+${n} OP Refills` : "No OP Refills",
        overridden: true,
        tone: n > 0 ? "on" : "off",
      });
    }
    if ("award_daily" in overrides) {
      const on = Boolean(overrides.award_daily);
      tasks.push({
        label: on ? "+ Daily Missions" : "Skip Missions",
        overridden: true,
        tone: on ? "on" : "off",
      });
    }

    tasks.sort((a, b) => Number(b.overridden) - Number(a.overridden));

    return {
      primaryTarget: `Stage: ${stageLabel}`,
      primarySublabel: stageOverridden ? "MAA Stage" : undefined,
      targetOverridden: stageOverridden,
      tasks,
    };
  }

  if (gameId === "Nikke") {
    const cfg = configs.Nikke;
    const boolFor = (key: keyof NkasSettings, fallback: boolean) => {
      const ov = key in overrides;
      const val = ov ? Boolean(overrides[key]) : Boolean(cfg?.[key] ?? fallback);
      return { ov, val };
    };

    const outpost = boolFor("outpost_reward", true);
    const sim = boolFor("simulation_room", true);
    const inter = boolFor("interception", true);
    const arena = boolFor("rookie_arena", true);
    const advise = boolFor("advise", true);

    const bossOverridden = "interception_boss" in overrides;
    const bossVal = bossOverridden
      ? String(overrides.interception_boss ?? "Kraken")
      : readCfgString(cfg, "interception_boss", "Kraken");
    const bossLabel =
      NKAS_INTERCEPTION_BOSSES.find((b) => b.value === bossVal)?.label ?? bossVal;

    const simDiffOverridden = "sim_room_difficulty" in overrides;
    const simDiffVal = simDiffOverridden
      ? String(overrides.sim_room_difficulty ?? "Level_1")
      : readCfgString(cfg, "sim_room_difficulty", "Level_1");
    const simLevelNum = simDiffVal.replace("Level_", "Lv");

    if (outpost.val) tasks.push({ label: "Outpost", overridden: outpost.ov, tone: "on" });
    else if (outpost.ov) tasks.push({ label: "Skip Outpost", overridden: true, tone: "off" });

    if (sim.val) {
      tasks.push({
        label: simDiffOverridden ? `Sim Room (${simLevelNum})` : "Sim Room",
        overridden: sim.ov || simDiffOverridden,
        tone: "on",
      });
    } else if (sim.ov) {
      tasks.push({ label: "Skip Sim Room", overridden: true, tone: "off" });
    }

    if (inter.val) {
      tasks.push({
        label: bossOverridden ? `Interception: ${bossLabel}` : "Interception",
        overridden: inter.ov || bossOverridden,
        tone: "on",
      });
    } else if (inter.ov) {
      tasks.push({ label: "Skip Interception", overridden: true, tone: "off" });
    }

    if (arena.val) tasks.push({ label: "Arena", overridden: arena.ov, tone: "on" });
    else if (arena.ov) tasks.push({ label: "Skip Arena", overridden: true, tone: "off" });

    if (advise.val) tasks.push({ label: "Advise", overridden: advise.ov, tone: "on" });
    else if (advise.ov) tasks.push({ label: "Skip Advise", overridden: true, tone: "off" });

    for (const [key, onLbl, offLbl] of [
      ["outpost_dispatch", "+ Dispatch", "Skip Dispatch"],
      ["shop_general", "+ General Shop", "Skip Gen. Shop"],
      ["shop_arena", "+ Arena Shop", "Skip Arena Shop"],
      ["tribe_tower", "+ Tribe Tower", "Skip Tower"],
      ["daily_missions", "+ Daily Missions", "Skip Missions"],
    ] as const) {
      if (key in overrides) {
        const on = Boolean(overrides[key]);
        tasks.push({ label: on ? onLbl : offLbl, overridden: true, tone: on ? "on" : "off" });
      }
    }

    tasks.sort((a, b) => Number(b.overridden) - Number(a.overridden));

    return {
      primaryTarget:
        bossOverridden && inter.val
          ? `Interception: ${bossLabel}`
          : "Daily Ark & Outpost",
      targetOverridden: bossOverridden && inter.val,
      tasks,
    };
  }

  if (gameId === "FateGrandOrder") {
    const cfg = configs.FateGrandOrder;
    const { preset: presetVal, overridden: presetOverridden } = resolveFgoPreset(
      overrides,
      cfg
    );
    const presetLabel =
      FGO_PRESETS.find((p) => p.value === presetVal)?.label ?? presetVal;

    if (presetVal === "EventShopExchange") {
      return {
        primaryTarget: `Preset: ${presetLabel}`,
        primarySublabel: presetOverridden ? "MaaFgo Preset" : undefined,
        targetOverridden: presetOverridden,
        tasks: [],
      };
    }

    const boolFor = (key: keyof MaaFgoSettings, fallback: boolean) => {
      const ov = key in overrides;
      const val = ov ? Boolean(overrides[key]) : Boolean(cfg?.[key] ?? fallback);
      return { ov, val };
    };

    const battle = boolFor("daily_battle", true);
    const blueApples = boolFor("craft_blue_apples", true);
    const fp = boolFor("free_fp_summon", true);
    const box = boolFor("claim_present_box", false);

    if ("battle_plan" in overrides) {
      const rawPlan = String(overrides.battle_plan ?? "");
      const planLabel =
        fgoBattlePlans.find((p) => p.file_name === rawPlan)?.name ??
        (rawPlan ? rawPlan.replace(/\.json$/i, "") : "Auto-cards");
      tasks.push({
        label: `Plan: ${planLabel}`,
        overridden: true,
        tone: "on",
      });
    }
    if ("chaldea_gate_type" in overrides) {
      const gateVal = String(overrides.chaldea_gate_type ?? "");
      const gateLabel =
        FGO_CHALDEA_GATE_TYPES.find((g) => g.value === gateVal)?.label ?? gateVal;
      tasks.push({ label: gateLabel, overridden: true, tone: "on" });
    }
    if ("event_entry_index" in overrides) {
      const idx = String(overrides.event_entry_index ?? "1");
      const bannerLabel =
        FGO_EVENT_ENTRY_INDICES.find((b) => b.value === idx)?.label ?? `Banner #${idx}`;
      tasks.push({ label: bannerLabel, overridden: true, tone: "on" });
    }
    if ("run_count" in overrides) {
      const rc = String(overrides.run_count ?? "Unlimited");
      tasks.push({
        label: rc === "Unlimited" ? "Until AP Empty" : `${rc} runs`,
        overridden: true,
        tone: "on",
      });
    }
    const apple = overrides.apple_refill ?? cfg?.apple_refill ?? "None";
    if ("apple_refill" in overrides) {
      tasks.push({
        label: apple === "None" ? "No Apples" : apple === "Custom" ? "Custom Apple Priority" : `${apple} Apple`,
        overridden: true,
        tone: apple === "None" ? "off" : "on",
      });
    }
    if ("apple_refill_fallback" in overrides && apple !== "None" && apple !== "Custom") {
      const on = Boolean(overrides.apple_refill_fallback);
      tasks.push({
        label: on ? "Apple Fallback" : "No Apple Fallback",
        overridden: true,
        tone: on ? "on" : "off",
      });
    }
    if ("support_mode" in overrides) {
      const sm = String(overrides.support_mode ?? "first");
      tasks.push({
        label: sm === "plan" ? "Plan Support" : sm === "custom" ? "Custom Support" : "First Support",
        overridden: true,
        tone: "on",
      });
    }
    if ("stop_at_max_bond" in overrides) {
      const on = Boolean(overrides.stop_at_max_bond);
      tasks.push({
        label: on ? "Stop @ Max Bond" : "Ignore Max Bond",
        overridden: true,
        tone: on ? "on" : "off",
      });
    }

    if (battle.val) tasks.push({ label: "Daily Battle", overridden: battle.ov, tone: "on" });
    else if (battle.ov) tasks.push({ label: "Skip Battle", overridden: true, tone: "off" });

    if (blueApples.val) tasks.push({ label: "Blue Apples", overridden: blueApples.ov, tone: "on" });
    else if (blueApples.ov) tasks.push({ label: "Skip Apples", overridden: true, tone: "off" });

    if (fp.val) tasks.push({ label: "Free FP 10x", overridden: fp.ov, tone: "on" });
    else if (fp.ov) tasks.push({ label: "Skip FP", overridden: true, tone: "off" });

    if (box.val) tasks.push({ label: "Present Box", overridden: box.ov, tone: "on" });
    else if (box.ov) tasks.push({ label: "Skip Box", overridden: true, tone: "off" });

    tasks.sort((a, b) => Number(b.overridden) - Number(a.overridden));

    return {
      primaryTarget: `Preset: ${presetLabel}`,
      primarySublabel: presetOverridden ? "MaaFgo Preset" : undefined,
      targetOverridden: presetOverridden,
      tasks,
    };
  }

  // Zenless Zone Zero
  const cfg = configs.ZenlessZoneZero;
  const appEnabled = (appId: string, fallback: boolean) => {
    if (appId in overrides) return Boolean(overrides[appId]);
    const found = cfg?.apps.find((a) => a.app_id === appId);
    return found ? found.enabled : fallback;
  };
  const stageOverridden =
    "charge_category" in overrides ||
    "charge_mission_type" in overrides ||
    "charge_mission_name" in overrides;
  const chargeCategory =
    "charge_category" in overrides
      ? String(overrides.charge_category ?? "区域巡防")
      : cfg?.charge_category ?? "区域巡防";
  const chargeMissionType =
    "charge_mission_type" in overrides
      ? String(overrides.charge_mission_type ?? "")
      : cfg?.charge_mission_type ?? "";
  const chargeMissionName =
    "charge_mission_name" in overrides
      ? String(overrides.charge_mission_name ?? "")
      : cfg?.charge_mission_name ?? "";
  const zzzStageLabel = lookupZzzStageLabel(
    chargeCategory,
    chargeMissionType,
    chargeMissionName
  );
  const zzzCatLabel = lookupZzzCategoryLabel(chargeCategory);

  const loopOverridden = "charge_plan_loop" in overrides;
  const loopOn = loopOverridden
    ? Boolean(overrides.charge_plan_loop)
    : cfg?.charge_plan_loop ?? true;
  const chargePlanOn = appEnabled("charge_plan", true);
  const restoreOverridden = "restore_charge" in overrides;
  const restore = restoreOverridden
    ? String(overrides.restore_charge ?? "不使用")
    : cfg?.restore_charge ?? "不使用";
  const restoreLabel =
    ZZZ_RESTORE_OPTIONS.find((o) => o.value === restore)?.label ?? "Natural Battery";

  const primaryTarget =
    chargePlanOn && loopOn
      ? `Farm: ${zzzStageLabel}`
      : "Daily errands (No charge loop)";
  const primarySublabel =
    stageOverridden && zzzCatLabel && zzzCatLabel !== zzzStageLabel
      ? zzzCatLabel
      : undefined;

  if ("charge_plan" in overrides) {
    tasks.push({
      label: chargePlanOn ? "Battery Farm ON" : "Skip Battery Farm",
      overridden: true,
      tone: chargePlanOn ? "on" : "off",
    });
  }
  if (loopOverridden) {
    tasks.push({
      label: loopOn ? "Charge Loop ON" : "Skip Charge Loop",
      overridden: true,
      tone: loopOn ? "on" : "off",
    });
  }
  if (restoreOverridden) {
    tasks.push({
      label:
        restore === "不使用"
          ? "No Battery Restore"
          : `Restore: ${restoreLabel}`,
      overridden: true,
      tone: restore === "不使用" ? "off" : "on",
    });
  }

  const hzOverridden = "hollow_zero" in overrides || "lost_void_extra_task" in overrides;
  if (appEnabled("hollow_zero", false)) {
    const lvTask =
      "lost_void_extra_task" in overrides
        ? String(overrides.lost_void_extra_task ?? "")
        : "";
    const lvLabel =
      ZZZ_LOST_VOID_EXTRA_TASKS.find((t) => t.value === lvTask)?.label ?? lvTask;
    tasks.push({
      label:
        "lost_void_extra_task" in overrides && lvLabel
          ? `+ Lost Void: ${lvLabel}`
          : "+ Hollow Zero",
      overridden: hzOverridden,
      tone: "on",
    });
  } else if ("hollow_zero" in overrides) {
    tasks.push({ label: "Skip Hollow Zero", overridden: true, tone: "off" });
  }

  const nhOverridden = "notorious_hunt" in overrides;
  if (appEnabled("notorious_hunt", false)) {
    tasks.push({ label: "+ Notorious Hunt", overridden: nhOverridden, tone: "on" });
  } else if (nhOverridden) {
    tasks.push({ label: "Skip Notorious Hunt", overridden: true, tone: "off" });
  }

  const riduOverridden = "ridu_weekly" in overrides;
  if (appEnabled("ridu_weekly", false)) {
    tasks.push({ label: "+ Ridu Weekly", overridden: riduOverridden, tone: "on" });
  } else if (riduOverridden) {
    tasks.push({ label: "Skip Ridu Weekly", overridden: true, tone: "off" });
  }

  const discOverridden =
    "drive_disc_dismantle" in overrides || "drive_disc_dismantle_level" in overrides;
  if (discOverridden) {
    const discOn = appEnabled("drive_disc_dismantle", false);
    const lvlRaw =
      "drive_disc_dismantle_level" in overrides
        ? String(overrides.drive_disc_dismantle_level ?? "A及以下")
        : readCfgString(cfg, "drive_disc_dismantle_level", "A及以下");
    const lvlShort =
      lvlRaw === "B" ? "B" : lvlRaw === "S及以下" ? "≤S" : "≤A";
    tasks.push({
      label: discOn ? `+ Dismantle (${lvlShort})` : "Skip Dismantle",
      overridden: true,
      tone: discOn ? "on" : "off",
    });
  }

  for (const [key, onLbl, offLbl] of [
    ["suibian_temple", "+ Suibian Temple", "Skip Temple"],
    ["coffee", "+ Coffee", "Skip Coffee"],
    ["random_play", "+ Random Play", "Skip Store"],
    ["redemption_code", "+ Promo Codes", "Skip Codes"],
  ] as const) {
    if (key in overrides) {
      const on = Boolean(overrides[key]);
      tasks.push({ label: on ? onLbl : offLbl, overridden: true, tone: on ? "on" : "off" });
    }
  }

  if (!("coffee" in overrides) && appEnabled("coffee", true)) {
    tasks.push({ label: "Coffee", overridden: false, tone: "on" });
  }
  if (appEnabled("scratch_card", true) || appEnabled("daily_signin", true)) {
    tasks.push({ label: "Sign-in", overridden: false, tone: "on" });
  }

  tasks.sort((a, b) => Number(b.overridden) - Number(a.overridden));

  return {
    primaryTarget,
    primarySublabel,
    targetOverridden: stageOverridden || loopOverridden || restoreOverridden || "charge_plan" in overrides,
    tasks,
  };
}

/* ===========================
   LIVE STATUS HELPER
=========================== */

function StatusBadge({
  status,
  accent,
}: {
  status?: RoutineNodeStatus;
  accent?: string;
}) {
  if (!status || status === "pending") return null;
  if (status === "running") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 text-[10.5px] font-medium text-[#7E97B8]">
        <PixelLoader variant="configuring" size={10} color={accent ?? "#7E97B8"} />
        <span>Running</span>
      </span>
    );
  }
  if (status === "success") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-[#82be90]">
        <CheckCircle2 className="h-3 w-3" />
        <span>Done</span>
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-[#eba5ad]">
        <XCircle className="h-3 w-3" />
        <span>Failed</span>
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] text-[var(--text-subtle)]">
      <SkipForward className="h-3 w-3" />
      <span>Skipped</span>
    </span>
  );
}

function nodeRingClass(selected: boolean, status?: RoutineNodeStatus): string {
  if (status === "running") {
    return "routine-node-running border-[#7E97B8]/80 ring-1 ring-[#7E97B8]/40";
  }
  if (status === "success") {
    return "border-[#82be90]/60";
  }
  if (status === "failed") {
    return "border-[#eba5ad]/70";
  }
  if (status === "skipped") {
    return "border-[var(--border-hairline)] opacity-60";
  }
  return selected
    ? "border-[var(--text-primary)]/70 ring-1 ring-[var(--text-primary)]/18"
    : "border-[var(--border-hairline)] hover:border-[var(--border-strong)]";
}

/* ===========================
   GRACEFUL CUSTOM EDGE PATH
=========================== */

function buildWrapAroundPath(
  sourceX: number,
  sourceY: number,
  targetX: number,
  targetY: number,
  srcTop: number,
  srcBottom: number,
  tgtTop: number,
  tgtBottom: number
): { path: string; labelX: number; labelY: number } {
  // Choose a collision-free inter-row corridor: exact midpoint of open vertical space
  // between rows when clear, or cleanly routed below overlapping nodes.
  let midY: number;
  if (tgtTop >= srcBottom + 24) {
    midY = Math.round((srcBottom + tgtTop) / 2);
  } else if (srcTop >= tgtBottom + 24) {
    midY = Math.round((tgtBottom + srcTop) / 2);
  } else {
    midY = Math.round(Math.max(srcBottom, tgtBottom) + 38);
  }

  const leadOut = 28;
  const leadIn = 28;
  const x1 = sourceX + leadOut;
  const x2 = targetX - leadIn;
  const spanX = Math.max(8, x1 - x2);

  const dy1 = midY - sourceY;
  const dy2 = targetY - midY;
  const sign1 = dy1 >= 0 ? 1 : -1;
  const sign2 = dy2 >= 0 ? 1 : -1;

  // Smooth 16px rounded corners clamped safely to segment extents
  const r1 = Math.max(2, Math.min(16, leadOut * 0.75, Math.abs(dy1) / 2));
  const r2 = Math.max(2, Math.min(16, Math.abs(dy1) / 2, spanX / 2));
  const r3 = Math.max(2, Math.min(16, Math.abs(dy2) / 2, spanX / 2));
  const r4 = Math.max(2, Math.min(16, leadIn * 0.75, Math.abs(dy2) / 2));

  const path = [
    `M ${sourceX} ${sourceY}`,
    `L ${x1 - r1} ${sourceY}`,
    `Q ${x1} ${sourceY} ${x1} ${sourceY + sign1 * r1}`,
    `L ${x1} ${midY - sign1 * r2}`,
    `Q ${x1} ${midY} ${x1 - r2} ${midY}`,
    `L ${x2 + r3} ${midY}`,
    `Q ${x2} ${midY} ${x2} ${midY + sign2 * r3}`,
    `L ${x2} ${targetY - sign2 * r4}`,
    `Q ${x2} ${targetY} ${x2 + r4} ${targetY}`,
    `L ${targetX} ${targetY}`,
  ].join(" ");

  return {
    path,
    labelX: (x1 + x2) / 2,
    labelY: midY,
  };
}

const RoutineEdgePath = memo(function RoutineEdgePath({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style,
  markerEnd,
  selected,
}: EdgeProps) {
  const [hovered, setHovered] = useState(false);
  const srcNode = useInternalNode(source);
  const tgtNode = useInternalNode(target);
  const { onDeleteEdge } = useContext(RoutineRuntimeContext);

  const isWrapAround = targetX <= sourceX + 24;

  let edgePath: string;
  let labelX: number;
  let labelY: number;

  if (isWrapAround) {
    const srcTop = srcNode?.internals.positionAbsolute.y ?? sourceY - 60;
    const srcH = srcNode?.measured.height ?? 156;
    const tgtTop = tgtNode?.internals.positionAbsolute.y ?? targetY - 60;
    const tgtH = tgtNode?.measured.height ?? 156;
    const wrapped = buildWrapAroundPath(
      sourceX,
      sourceY,
      targetX,
      targetY,
      srcTop,
      srcTop + srcH,
      tgtTop,
      tgtTop + tgtH
    );
    edgePath = wrapped.path;
    labelX = wrapped.labelX;
    labelY = wrapped.labelY;
  } else {
    const [bezierPath, bx, by] = getBezierPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
      curvature: 0.36,
    });
    edgePath = bezierPath;
    labelX = bx;
    labelY = by;
  }

  const baseStroke =
    typeof style?.stroke === "string"
      ? style.stroke
      : EDGE_STROKE_DEFAULT;
  const baseWidth =
    typeof style?.strokeWidth === "number" ? style.strokeWidth : 1.75;
  const computedStroke = selected
    ? "var(--text-primary)"
    : hovered
    ? EDGE_STROKE_HOVER
    : baseStroke;
  const computedOpacity = selected || hovered ? 1 : isWrapAround ? 0.78 : 0.92;

  return (
    <g
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="cursor-pointer"
    >
      {/* Subtle hover/selection glow under-stroke */}
      {(hovered || selected) && (
        <path
          d={edgePath}
          fill="none"
          stroke={computedStroke}
          strokeWidth={baseWidth + 4}
          strokeOpacity={0.14}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="pointer-events-none"
        />
      )}

      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        interactionWidth={18}
        style={{
          ...style,
          stroke: computedStroke,
          strokeWidth: selected
            ? Math.max(baseWidth, 2.2)
            : hovered
            ? Math.max(baseWidth, 2)
            : baseWidth,
          strokeOpacity: computedOpacity,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          transition: "stroke 140ms ease, stroke-opacity 140ms ease, stroke-width 140ms ease",
        }}
      />

      {selected && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: "all",
            }}
            className="nodrag nopan z-20"
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteEdge(id);
              }}
              title="Disconnect wire (Delete)"
              aria-label="Disconnect wire"
              className="btn-press inline-flex h-5 w-5 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-muted)] shadow-[0_6px_14px_rgba(0,0,0,0.55)] transition-colors hover:border-[var(--danger-border)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
            >
              <X className="h-2.5 w-2.5" />
            </button>
          </div>
        </EdgeLabelRenderer>
      )}
    </g>
  );
});

const EDGE_TYPES: EdgeTypes = {
  routine: RoutineEdgePath,
};

/* ===========================
   FORGIVING PORT HANDLES
=========================== */

const RoutineHandle = memo(function RoutineHandle({
  nodeId,
  type,
  position,
  id,
  color,
  top,
  title,
}: {
  nodeId: string;
  type: "source" | "target";
  position: Position;
  id?: string;
  color: string;
  top?: string;
  title?: string;
}) {
  const connection = useConnection();
  const isCompatibleTarget =
    connection.inProgress &&
    connection.fromNode?.id !== nodeId &&
    ((type === "target" && connection.fromHandle?.type === "source") ||
      (type === "source" && connection.fromHandle?.type === "target"));

  const isSource = position === Position.Right;

  return (
    <Handle
      type={type}
      position={position}
      id={id}
      title={title}
      style={{
        width: 24,
        height: 24,
        background: "transparent",
        border: "none",
        top: top ?? "50%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
      className={cn(
        "group/port !rounded-full",
        isSource
          ? "[&:hover]:![transform:translate(50%,-50%)]"
          : "[&:hover]:![transform:translate(-50%,-50%)]"
      )}
    >
      <span
        aria-hidden="true"
        style={{
          backgroundColor: color,
          boxShadow: isCompatibleTarget
            ? `0 0 0 4px ${color}33`
            : undefined,
        }}
        className={cn(
          "pointer-events-none block h-[10px] w-[10px] rounded-full border-2 border-[var(--bg-surface)] transition-transform duration-150",
          "group-hover/port:scale-[1.35] group-hover/port:ring-4 group-hover/port:ring-[var(--text-primary)]/15",
          isCompatibleTarget && "scale-[1.35]"
        )}
      />
    </Handle>
  );
});

/* ===========================
   QUICK-APPEND (+) AFFORDANCE
=========================== */

const QuickAppendAffordance = memo(function QuickAppendAffordance({
  nodeId,
  handleId,
  top,
  selected,
  isConnected,
}: {
  nodeId: string;
  handleId?: string;
  top: string;
  selected: boolean;
  isConnected: boolean;
}) {
  const {
    openAppendMenu,
    setOpenAppendMenu,
    onQuickAppend,
    nextSuggestedGame,
  } = useContext(RoutineRuntimeContext);
  const isOpen =
    openAppendMenu?.nodeId === nodeId && openAppendMenu?.handleId === handleId;
  const suggestedMeta = GAMES[nextSuggestedGame] ?? GAMES.GenshinImpact;

  // When already connected, dock slightly above the port so it stays clear of the outgoing wire
  const anchorTop = isConnected ? "14px" : top;

  return (
    <div
      style={{ top: anchorTop }}
      className={cn(
        "nodrag nopan absolute -right-[30px] z-30 -translate-y-1/2 transition-opacity duration-150",
        isOpen || selected
          ? "opacity-100"
          : isConnected
          ? "opacity-0 group-hover/node:opacity-100"
          : "opacity-45 group-hover/node:opacity-100"
      )}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpenAppendMenu(isOpen ? null : { nodeId, handleId });
        }}
        title="Append & connect next step"
        aria-label="Append next step"
        className={cn(
          "btn-press inline-flex h-[20px] w-[20px] items-center justify-center rounded-full border bg-[var(--bg-elevated)] text-[var(--text-muted)] shadow-[0_4px_12px_rgba(0,0,0,0.45)] transition-colors",
          isOpen
            ? "border-[var(--text-primary)]/45 bg-[var(--bg-hover)] text-[var(--text-primary)]"
            : "border-[var(--border-strong)] hover:border-[var(--text-primary)]/40 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        )}
      >
        <Plus className="h-3 w-3" />
      </button>

      {isOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="surface-card absolute left-[26px] top-1/2 z-50 w-[184px] -translate-y-1/2 rounded-xl border-[var(--border-strong)] p-1.5 shadow-[0_18px_42px_rgba(0,0,0,0.65)]"
        >
          <div className="px-2 py-1 text-[10.5px] font-medium text-[var(--text-subtle)]">
            Append next step
          </div>
          <button
            type="button"
            onClick={() => onQuickAppend(nodeId, handleId, "game")}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
          >
            <Gamepad2 className="h-3.5 w-3.5 shrink-0 text-[#d6b46a]" />
            <div className="min-w-0">
              <div className="text-[11.5px] font-medium text-[var(--text-primary)]">
                Game step
              </div>
              <div className="truncate text-[10px] text-[var(--text-subtle)]">
                {suggestedMeta.shortName}
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => onQuickAppend(nodeId, handleId, "condition")}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
          >
            <GitBranch className="h-3.5 w-3.5 shrink-0 text-[#82be90]" />
            <div className="min-w-0">
              <div className="text-[11.5px] font-medium text-[var(--text-primary)]">
                Condition
              </div>
              <div className="truncate text-[10px] text-[var(--text-subtle)]">
                Day, stamina, or bot check
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => onQuickAppend(nodeId, handleId, "action")}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
          >
            <Flag className="h-3.5 w-3.5 shrink-0 text-[#a696d6]" />
            <div className="min-w-0">
              <div className="text-[11.5px] font-medium text-[var(--text-primary)]">
                End action
              </div>
              <div className="truncate text-[10px] text-[var(--text-subtle)]">
                Close games, lock, or sleep
              </div>
            </div>
          </button>
        </div>
      )}
    </div>
  );
});

/* ===========================
   MATTE COZY DARK ZOOM CONTROLS
=========================== */

const RoutineZoomControls = memo(function RoutineZoomControls({
  onFitView,
  enableAnimations,
}: {
  onFitView: () => void;
  enableAnimations: boolean;
}) {
  const { zoomIn, zoomOut, zoomTo } = useReactFlow();
  const { zoom } = useViewport();
  const dur = enableAnimations ? 180 : 0;

  return (
    <div className="pointer-events-auto absolute bottom-3.5 left-3.5 z-10 surface-card flex items-center gap-0.5 rounded-xl border-white/[0.08] p-1 shadow-[0_12px_28px_rgba(0,0,0,0.45)]">
      <button
        type="button"
        onClick={() => void zoomOut({ duration: dur })}
        title="Zoom out"
        aria-label="Zoom out"
        className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        <ZoomOut className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => void zoomTo(1, { duration: dur })}
        title="Reset zoom to 100%"
        className="btn-press tabular-nums-ui inline-flex h-7 min-w-[42px] items-center justify-center rounded-lg px-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        {Math.round(zoom * 100)}%
      </button>
      <button
        type="button"
        onClick={() => void zoomIn({ duration: dur })}
        title="Zoom in"
        aria-label="Zoom in"
        className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        <ZoomIn className="h-3.5 w-3.5" />
      </button>
      <span className="mx-0.5 h-4 w-px bg-[var(--border-hairline)]" />
      <button
        type="button"
        onClick={onFitView}
        title="Fit all nodes in view (F)"
        aria-label="Fit all nodes in view"
        className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        <Crosshair className="h-3.5 w-3.5" />
      </button>
    </div>
  );
});

/* ===========================
   CUSTOM REACT FLOW NODES
=========================== */

const TriggerNodeCard = memo(function TriggerNodeCard({ id, data, selected }: NodeProps) {
  const mode = (data.mode as string) || "manual";
  const time = (data.time as string) || "04:00";
  const weekdays = (data.weekdays as number[]) || [1, 2, 3, 4, 5, 6];
  const { liveStatus, liveDetail } = useRoutineNodeRuntime(id);
  const { connectedSources } = useContext(RoutineRuntimeContext);
  const isOutConnected =
    connectedSources.has(`${id}:out`) || connectedSources.has(`${id}:default`);

  const scheduleSummary =
    mode === "manual"
      ? "Click Run or Overview menu"
      : mode === "logon"
      ? "Runs at Windows sign-in"
      : weekdays.length === 7 || weekdays.length === 0
      ? `Every day at ${time}`
      : `${weekdays.map((d) => WEEKDAY_LABELS[d] ?? "").join(", ")} · ${time}`;

  return (
    <div
      className={cn(
        "group/node relative surface-card w-[216px] rounded-xl shadow-[0_12px_28px_-14px_rgba(0,0,0,0.6)] transition-all duration-150",
        nodeRingClass(selected, liveStatus)
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#7E97B8]/15 text-[#7E97B8]">
            <Zap className="h-3 w-3" />
          </span>
          <span className="text-[12px] font-medium text-[var(--text-primary)] truncate">
            Trigger
          </span>
        </div>
        <StatusBadge status={liveStatus} />
      </div>
      <div className="px-3 py-2.5">
        <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
          {mode === "manual"
            ? "Manual launch"
            : mode === "logon"
            ? "At Windows sign-in"
            : "Scheduled task"}
        </div>
        <div className="tabular-nums-ui mt-0.5 text-[11px] text-[var(--text-muted)] truncate">
          {liveDetail || scheduleSummary}
        </div>
      </div>

      <RoutineHandle
        nodeId={id}
        type="source"
        position={Position.Right}
        id="out"
        color="#7E97B8"
        title="Start flow"
      />
      <QuickAppendAffordance
        nodeId={id}
        handleId="out"
        top="50%"
        selected={selected}
        isConnected={isOutConnected}
      />
    </div>
  );
});

const ConditionNodeCard = memo(function ConditionNodeCard({ id, data, selected }: NodeProps) {
  const condType = (data.conditionType as string) || "day_of_week";
  const weekdays = (data.weekdays as number[]) || [0];
  const gameId = ((data.gameId as string) || "GenshinImpact") as GameId;
  const operator = (data.operator as string) || "gte";
  const threshold = Number(data.threshold ?? 160);
  const { liveStatus, liveDetail } = useRoutineNodeRuntime(id);
  const { connectedSources } = useContext(RoutineRuntimeContext);
  const isTrueConnected = connectedSources.has(`${id}:true`);
  const isFalseConnected = connectedSources.has(`${id}:false`);
  const appendHandle = isTrueConnected && !isFalseConnected ? "false" : "true";
  const appendTop = appendHandle === "false" ? "74%" : "36%";
  const appendConnected =
    appendHandle === "false" ? isFalseConnected : isTrueConnected;

  const opSym =
    operator === "gt" ? ">" : operator === "lte" ? "≤" : operator === "lt" ? "<" : "≥";
  const staminaName = staminaResourceLabel(gameId);

  const summary =
    condType === "day_of_week"
      ? `Day: ${weekdays.map((d) => WEEKDAY_LABELS[d]).join(", ") || "None"}`
      : condType === "stamina"
      ? staminaName
        ? `${GAMES[gameId]?.shortName ?? gameId} ${staminaName} ${opSym} ${threshold}`
        : `${GAMES[gameId]?.shortName ?? gameId} · Unsupported stamina`
      : `${GAMES[gameId]?.shortName ?? gameId} bot ready`;

  return (
    <div
      className={cn(
        "group/node relative surface-card w-[232px] rounded-xl shadow-[0_12px_28px_-14px_rgba(0,0,0,0.6)] transition-all duration-150",
        nodeRingClass(selected, liveStatus)
      )}
    >
      <RoutineHandle
        nodeId={id}
        type="target"
        position={Position.Left}
        color="var(--text-muted)"
        title="Input"
      />

      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#d6b46a]/15 text-[#d6b46a]">
            <GitBranch className="h-3 w-3" />
          </span>
          <span className="text-[12px] font-medium text-[var(--text-primary)] truncate">
            Condition
          </span>
        </div>
        <StatusBadge status={liveStatus} />
      </div>

      <div className="px-3 py-2.5 space-y-1.5">
        <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
          {condType === "day_of_week"
            ? "Day of week"
            : condType === "stamina"
            ? "Stamina / Sanity"
            : "Bot installed"}
        </div>
        <div className="tabular-nums-ui text-[11px] text-[var(--text-muted)] truncate">
          {liveDetail || summary}
        </div>
        <div className="flex items-center justify-end gap-2.5 pt-0.5 text-[10px] font-medium">
          <span className="text-[#82be90]">True ▸</span>
          <span className="text-[#d6b46a]">False ▸</span>
        </div>
      </div>

      <RoutineHandle
        nodeId={id}
        type="source"
        position={Position.Right}
        id="true"
        top="36%"
        color="#82be90"
        title="When condition is true"
      />
      <RoutineHandle
        nodeId={id}
        type="source"
        position={Position.Right}
        id="false"
        top="74%"
        color="#d6b46a"
        title="When condition is false"
      />
      <QuickAppendAffordance
        nodeId={id}
        handleId={appendHandle}
        top={appendTop}
        selected={selected}
        isConnected={appendConnected}
      />
    </div>
  );
});

const GameNodeCard = memo(function GameNodeCard({ id, data, selected }: NodeProps) {
  const gameId = ((data.gameId as string) || "GenshinImpact") as GameId;
  const meta = GAMES[gameId] ?? GAMES.GenshinImpact;
  const overrides = (data.overrides as Record<string, unknown>) || EMPTY_OVERRIDES;
  const cleanup = (data.cleanup as string) || "close";
  const { liveStatus, liveDetail } = useRoutineNodeRuntime(id);
  const { botConfigs, fgoBattlePlans, connectedSources } = useContext(RoutineRuntimeContext);
  const overrideCount = countEffectiveOverrides(gameId, overrides, botConfigs);
  const isSuccessConnected =
    connectedSources.has(`${id}:success`) ||
    connectedSources.has(`${id}:default`);
  const summary = useMemo(
    () => computeEffectiveGameSummary(gameId, overrides, botConfigs, fgoBattlePlans),
    [gameId, overrides, botConfigs, fgoBattlePlans]
  );

  const overriddenTasks = useMemo(
    () => summary.tasks.filter((t) => t.overridden),
    [summary]
  );
  const visibleOverriddenTasks = useMemo(
    () => overriddenTasks.slice(0, 5),
    [overriddenTasks]
  );
  const hiddenOverriddenCount = Math.max(0, overriddenTasks.length - 5);
  const inheritedTasks = useMemo(
    () => summary.tasks.filter((t) => !t.overridden).slice(0, 3),
    [summary]
  );

  return (
    <div
      className={cn(
        "group/node relative surface-card w-[258px] rounded-xl shadow-[0_12px_28px_-14px_rgba(0,0,0,0.6)] transition-all duration-150",
        nodeRingClass(selected, liveStatus)
      )}
    >
      <RoutineHandle
        nodeId={id}
        type="target"
        position={Position.Left}
        color="var(--text-muted)"
        title="Previous step"
      />

      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: meta.accent }}
          />
          <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
            {meta.shortName}
          </span>
          <span className="text-[10.5px] text-[var(--text-subtle)] truncate">
            {meta.botName}
          </span>
        </div>
        {liveStatus && liveStatus !== "pending" ? (
          <StatusBadge status={liveStatus} accent={meta.accent} />
        ) : overrideCount > 0 ? (
          <span
            className="tabular-nums-ui inline-flex shrink-0 items-center gap-1.5 text-[10.5px] font-medium"
            style={{ color: meta.accent }}
          >
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: meta.accent }}
            />
            <span>{overrideCount} custom</span>
          </span>
        ) : (
          <span className="shrink-0 text-[10.5px] text-[var(--text-subtle)] transition-colors group-hover/node:text-[var(--text-secondary)]">
            Config
          </span>
        )}
      </div>

      {/* Body: What & where it farms (borderless editorial Cozy Dark summary) */}
      <div className="px-3 py-2.5 space-y-2">
        {liveDetail ? (
          <div className="tabular-nums-ui text-[11px] text-[#7E97B8] truncate">
            {liveDetail}
          </div>
        ) : (
          summary && (
            <>
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  {summary.targetOverridden && (
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: meta.accent }}
                    />
                  )}
                  <div
                    className="text-[11.5px] font-medium truncate"
                    style={{
                      color: summary.targetOverridden
                        ? meta.accent
                        : "var(--text-secondary)",
                    }}
                    title={summary.primaryTarget}
                  >
                    {summary.primaryTarget}
                  </div>
                </div>
                {summary.primarySublabel && (
                  <div className="text-[10.5px] text-[var(--text-subtle)] truncate">
                    {summary.primarySublabel}
                  </div>
                )}
              </div>

              {(overriddenTasks.length > 0 || inheritedTasks.length > 0) && (
                <div className="space-y-1">
                  {visibleOverriddenTasks.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {visibleOverriddenTasks.map((t) => {
                        const isOff = t.tone === "off";
                        return (
                          <span
                            key={t.label}
                            style={
                              !isOff
                                ? {
                                    backgroundColor: `${meta.accent}18`,
                                    color: meta.accent,
                                  }
                                : undefined
                            }
                            className={cn(
                              "rounded-md px-1.5 py-0.5 text-[10px] font-medium leading-tight",
                              isOff && "bg-[#eba5ad]/12 text-[#eba5ad]"
                            )}
                          >
                            {t.label}
                          </span>
                        );
                      })}
                      {hiddenOverriddenCount > 0 && (
                        <span className="tabular-nums-ui rounded-md bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium leading-tight text-[var(--text-muted)]">
                          +{hiddenOverriddenCount} more
                        </span>
                      )}
                    </div>
                  )}
                  {inheritedTasks.length > 0 && (
                    <div className="text-[10.5px] leading-snug text-[var(--text-muted)] truncate">
                      {inheritedTasks.map((t) => t.label).join(" · ")}
                    </div>
                  )}
                </div>
              )}
            </>
          )
        )}

        {/* Footer: Auto-screenshot + Cleanup */}
        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-1.5 text-[10px] text-[var(--text-subtle)]">
          <span className="inline-flex items-center gap-1">
            <Camera className="h-2.5 w-2.5 text-[#82be90]/80" />
            <span>Auto-capture &amp; logs</span>
          </span>
          <span>{cleanup === "leave_open" ? "Leave open" : "Close after"}</span>
        </div>
      </div>

      <RoutineHandle
        nodeId={id}
        type="source"
        position={Position.Right}
        id="success"
        top="38%"
        color={meta.accent}
        title="Next / On Success"
      />
      <RoutineHandle
        nodeId={id}
        type="source"
        position={Position.Right}
        id="failure"
        top="74%"
        color="#eba5ad"
        title="On Failure (optional)"
      />
      <QuickAppendAffordance
        nodeId={id}
        handleId="success"
        top="38%"
        selected={selected}
        isConnected={isSuccessConnected}
      />
    </div>
  );
});

const ActionNodeCard = memo(function ActionNodeCard({ id, data, selected }: NodeProps) {
  const actionType = (data.actionType as string) || "close_all";
  const skipOnFailure = data.skipOnFailure !== false;
  const info = ACTION_LABELS[actionType] ?? ACTION_LABELS.close_all;
  const { liveStatus, liveDetail } = useRoutineNodeRuntime(id);

  const isPower = actionType === "sleep" || actionType === "shutdown";
  const Icon =
    actionType === "lock_pc"
      ? Lock
      : actionType === "sleep"
      ? Moon
      : actionType === "shutdown"
      ? Power
      : Flag;

  return (
    <div
      className={cn(
        "group/node relative surface-card w-[218px] rounded-xl shadow-[0_12px_28px_-14px_rgba(0,0,0,0.6)] transition-all duration-150",
        nodeRingClass(selected, liveStatus)
      )}
    >
      <RoutineHandle
        nodeId={id}
        type="target"
        position={Position.Left}
        color="var(--text-muted)"
        title="Input"
      />

      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#a696d6]/15 text-[#a696d6]">
            <Icon className="h-3 w-3" />
          </span>
          <span className="text-[12px] font-medium text-[var(--text-primary)] truncate">
            End action
          </span>
        </div>
        <StatusBadge status={liveStatus} />
      </div>

      <div className="px-3 py-2.5 space-y-1.5">
        <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
          {info.short}
        </div>
        <div className="text-[11px] text-[var(--text-muted)] truncate">
          {liveDetail || info.label}
        </div>
        {isPower && skipOnFailure && (
          <div className="inline-flex items-center gap-1 text-[10.5px] text-[#82be90]">
            <ShieldCheck className="h-3 w-3" />
            <span>Safe: skips on failure</span>
          </div>
        )}
      </div>
    </div>
  );
});

const NODE_TYPES = {
  trigger: TriggerNodeCard,
  condition: ConditionNodeCard,
  game: GameNodeCard,
  action: ActionNodeCard,
};

/* ===========================
   SMALL INSPECTOR HELPERS
=========================== */

function CustomBadgeRow({
  label,
  isCustom,
  accent,
  onReset,
}: {
  label: string;
  isCustom: boolean;
  accent: string;
  onReset: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 min-w-0">
        {isCustom && (
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: accent }}
          />
        )}
        <span className="text-[12px] font-medium text-[var(--text-primary)] leading-snug">
          {label}
        </span>
        {isCustom && (
          <span
            className="shrink-0 text-[10px] font-medium leading-none"
            style={{ color: accent }}
          >
            Custom
          </span>
        )}
      </div>
      {isCustom && (
        <button
          type="button"
          onClick={onReset}
          className="btn-press shrink-0 text-[11px] text-[var(--text-subtle)] hover:text-[var(--text-primary)] transition-colors"
        >
          Reset
        </button>
      )}
    </div>
  );
}

function DirectToggleRow({
  label,
  checked,
  isCustom,
  accent,
  onChange,
  onReset,
}: {
  label: string;
  checked: boolean;
  isCustom: boolean;
  accent: string;
  onChange: (next: boolean) => void;
  onReset: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          {isCustom && (
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: accent }}
            />
          )}
          <span className="text-[12px] leading-snug text-[var(--text-secondary)]">
            {label}
          </span>
          {isCustom && (
            <span
              className="shrink-0 text-[10px] font-medium leading-none"
              style={{ color: accent }}
            >
              Custom
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {isCustom && (
          <button
            type="button"
            onClick={onReset}
            className="btn-press text-[10.5px] text-[var(--text-subtle)] hover:text-[var(--text-primary)] transition-colors"
          >
            Reset
          </button>
        )}
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={label}
          onClick={() => onChange(!checked)}
          className={cn(
            "btn-press relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full border transition-colors duration-150",
            checked
              ? "border-[var(--switch-on-bg)] bg-[var(--switch-on-bg)]"
              : "border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:border-[var(--text-subtle)]"
          )}
        >
          <span
            className={cn(
              "inline-block h-3 w-3 rounded-full transition-transform duration-150",
              checked
                ? "translate-x-[15px] bg-[var(--switch-thumb-on)]"
                : "translate-x-[2px] bg-[var(--text-subtle)]"
            )}
          />
        </button>
      </div>
    </div>
  );
}

function InspectorSection({
  title,
  customCount = 0,
  accent,
  defaultOpen = false,
  divided = false,
  children,
}: {
  title: string;
  customCount?: number;
  accent: string;
  defaultOpen?: boolean;
  divided?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen || customCount > 0);

  return (
    <div className="surface-card rounded-xl overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-[var(--bg-hover)]/50"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[11.5px] font-medium text-[var(--text-primary)] truncate">
            {title}
          </span>
          {customCount > 0 && (
            <span
              className="tabular-nums-ui inline-flex shrink-0 items-center gap-1 text-[10px] font-medium"
              style={{ color: accent }}
            >
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: accent }}
              />
              <span>{customCount}</span>
            </span>
          )}
        </div>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] transition-transform duration-150",
            open && "rotate-180"
          )}
        />
      </button>
      {open && (
        <div
          className={cn(
            "border-t border-[var(--border-subtle)]",
            divided ? "divide-y divide-[var(--border-subtle)]" : "p-3 space-y-2.5"
          )}
        >
          {children}
        </div>
      )}
    </div>
  );
}

function DirectTextField({
  label,
  value,
  placeholder,
  isCustom,
  accent,
  onChange,
  onReset,
}: {
  label: string;
  value: string;
  placeholder?: string;
  isCustom: boolean;
  accent: string;
  onChange: (next: string) => void;
  onReset: () => void;
}) {
  return (
    <div className="space-y-1.5">
      <CustomBadgeRow
        label={label}
        isCustom={isCustom}
        accent={accent}
        onReset={onReset}
      />
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
      />
    </div>
  );
}

function DirectNumberField({
  label,
  value,
  min = 0,
  max = 99,
  isCustom,
  accent,
  onChange,
  onReset,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  isCustom: boolean;
  accent: string;
  onChange: (next: number) => void;
  onReset: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0 flex-1">
        <CustomBadgeRow
          label={label}
          isCustom={isCustom}
          accent={accent}
          onReset={onReset}
        />
      </div>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => {
          const parsed = Number.parseInt(e.target.value, 10);
          const clamped = Number.isFinite(parsed)
            ? Math.max(min, Math.min(max, parsed))
            : min;
          onChange(clamped);
        }}
        className="tabular-nums-ui h-7 w-[68px] shrink-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 text-right text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
      />
    </div>
  );
}

/* ===========================
   MAIN ROUTINES EDITOR INNER
=========================== */

interface RoutinesViewProps {
  routines: RoutineDocument[];
  onRoutinesChanged: (next: RoutineDocument[]) => void;
  activeRoutineId: string | null;
  isAnyRunActive: boolean;
  liveNodeStates?: Record<string, NodeStateEvent>;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onRunRoutine: (id: string) => void;
  onStopRun: () => void;
  schedule: ScheduleInfo | null;
  onScheduleUpdated: (next: ScheduleInfo) => void;
  serverRegion?: ServerRegion;
  onServerRegionChange?: (r: ServerRegion) => void;
}

function RoutinesEditorInner({
  routines,
  onRoutinesChanged,
  activeRoutineId,
  isAnyRunActive,
  liveNodeStates: liveNodeStatesProp,
  sidebarOpen,
  onToggleSidebar,
  onRunRoutine,
  onStopRun,
  schedule,
  onScheduleUpdated,
  serverRegion,
  onServerRegionChange,
}: RoutinesViewProps) {
  const storeLiveNodeStates = useLiveNodeStates();
  const liveNodeStates = liveNodeStatesProp ?? storeLiveNodeStates;
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const { setViewport, setCenter, getZoom } = useReactFlow();
  const [activeSubTab, setActiveSubTab] = useState<"builder" | "schedule">("builder");
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement | null>(null);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const appearanceRef = useRef<HTMLDivElement | null>(null);
  const [openAppendMenu, setOpenAppendMenu] = useState<AppendMenuAnchor | null>(null);
  const viewActionTimerRef = useRef<number | null>(null);
  const builderRowRef = useRef<HTMLDivElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const [builderRowWidth, setBuilderRowWidth] = useState(1120);
  const [compactCanvasDock, setCompactCanvasDock] = useState(false);
  const lastFittedRoutineIdRef = useRef<string | null>(null);
  const [botConfigs, setBotConfigs] = useState<LoadedBotConfigs>(EMPTY_BOT_CONFIGS);
  const [fgoBattlePlans, setFgoBattlePlans] = useState<FgoBattlePlanSummary[]>([]);

  useEffect(() => {
    return () => {
      if (viewActionTimerRef.current !== null) {
        window.clearTimeout(viewActionTimerRef.current);
        viewActionTimerRef.current = null;
      }
    };
  }, []);

  const [selectedRoutineId, setSelectedRoutineId] = useState<string>(
    () =>
      activeRoutineId ??
      routines.find((r) => r.isDefault)?.id ??
      routines[0]?.id ??
      ""
  );
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const nodesRef = useRef<Node[]>(nodes);
  nodesRef.current = nodes;
  const edgesRef = useRef<Edge[]>(edges);
  edgesRef.current = edges;

  const [routineName, setRoutineName] = useState("");
  const [routineDesc, setRoutineDesc] = useState("");
  const [routineIcon, setRoutineIcon] = useState<RoutineIconId>("workflow");
  const [routineColor, setRoutineColor] = useState<string>("#7E97B8");
  const [isDefault, setIsDefault] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [schedStatus, setSchedStatus] = useState<RoutineScheduleStatus | null>(null);
  const [syncingSched, setSyncingSched] = useState(false);

  // Fit 100% of nodes comfortably inside the live visible canvas viewport (never clipped!)
  const fitGraphToViewport = useCallback(
    (targetNodes?: Node[], durationMs = 240) => {
      const list = targetNodes ?? nodesRef.current;
      if (list.length === 0) return;

      const rect = canvasWrapRef.current?.getBoundingClientRect();
      const cw = canvasSizeRef.current.width || rect?.width || 0;
      const ch = canvasSizeRef.current.height || rect?.height || 0;
      if (cw < 120 || ch < 120) return;

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const n of list) {
        const { width, height } = estNodeDimensions(n);
        minX = Math.min(minX, n.position.x);
        minY = Math.min(minY, n.position.y);
        maxX = Math.max(maxX, n.position.x + width);
        maxY = Math.max(maxY, n.position.y + height);
      }

      const graphW = Math.max(1, maxX - minX);
      const graphH = Math.max(1, maxY - minY);
      const marginX = 44;
      const marginTop = 44;
      const marginBottom = 86;
      const availW = Math.max(200, cw - marginX * 2);
      const availH = Math.max(180, ch - marginTop - marginBottom);

      const zoom = Math.max(
        0.55,
        Math.min(1.0, availW / graphW, availH / graphH)
      );
      const x = Math.round((cw - graphW * zoom) / 2 - minX * zoom);
      const y = Math.round(
        marginTop + (availH - graphH * zoom) / 2 - minY * zoom
      );

      void setViewport(
        { x, y, zoom },
        { duration: enableAnimations ? durationMs : 0 }
      );
    },
    [setViewport, enableAnimations]
  );

  // Measure live canvas & outer builder row with ResizeObserver (rAF-coalesced)
  useEffect(() => {
    if (activeSubTab !== "builder") return;
    const canvasEl = canvasWrapRef.current;
    const rowEl = builderRowRef.current;
    if (!canvasEl && !rowEl) return;

    let rafId: number | null = null;
    const measure = () => {
      rafId = null;
      if (canvasEl) {
        const rect = canvasEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const prevW = canvasSizeRef.current.width;
          canvasSizeRef.current = { width: rect.width, height: rect.height };
          // Offset the floating bottom dock only when the canvas is too narrow for a
          // centered dock (~432px) to clear the bottom-left zoom controls (right edge ~163px).
          const needsDockOffset = rect.width < 784;
          setCompactCanvasDock((prev) =>
            prev === needsDockOffset ? prev : needsDockOffset
          );
          // First valid measurement after mount: frame the loaded routine immediately
          if (
            prevW === 0 &&
            nodesRef.current.length > 0 &&
            lastFittedRoutineIdRef.current !== selectedRoutineId
          ) {
            lastFittedRoutineIdRef.current = selectedRoutineId;
            fitGraphToViewport(nodesRef.current, 0);
          }
        }
      }
      if (rowEl) {
        const r = rowEl.getBoundingClientRect();
        if (r.width > 0) {
          const nextW = Math.round(r.width);
          setBuilderRowWidth((prev) => (prev === nextW ? prev : nextW));
        }
      }
    };

    const ro = new ResizeObserver(() => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(measure);
    });

    if (canvasEl) ro.observe(canvasEl);
    if (rowEl) ro.observe(rowEl);
    return () => {
      ro.disconnect();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };
  }, [activeSubTab, selectedRoutineId, fitGraphToViewport]);

  // Load saved bot configs so Game nodes display actual farming domain & enabled tasks
  useEffect(() => {
    let active = true;
    Promise.all([
      getBotConfig<BetterGiSettings>("GenshinImpact").catch(() => null),
      getBotConfig<March7thSettings>("StarRail").catch(() => null),
      getBotConfig<OneDragonSettings>("ZenlessZoneZero").catch(() => null),
      getBotConfig<MaaEndSettings>("Endfield").catch(() => null),
      getBotConfig<MaaSettings>("Arknights").catch(() => null),
      getBotConfig<NkasSettings>("Nikke").catch(() => null),
      getBotConfig<MaaFgoSettings>("FateGrandOrder").catch(() => null),
      listFgoBattlePlans().catch(() => [] as FgoBattlePlanSummary[]),
    ]).then(([gi, hsr, zzz, ef, ak, nk, fgo, plans]) => {
      if (!active) return;
      setBotConfigs({
        GenshinImpact: gi?.settings ?? null,
        StarRail: hsr?.settings ?? null,
        ZenlessZoneZero: zzz?.settings ?? null,
        Endfield: ef?.settings ?? null,
        Arknights: ak?.settings ?? null,
        Nikke: nk?.settings ?? null,
        FateGrandOrder: fgo?.settings ?? null,
      });
      setFgoBattlePlans(plans);
    });
    return () => {
      active = false;
    };
  }, []);

  // Close routine switcher / appearance picker on outside click
  useEffect(() => {
    if (!switcherOpen && !appearanceOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as globalThis.Node | null;
      if (
        switcherOpen &&
        switcherRef.current &&
        !switcherRef.current.contains(target)
      ) {
        setSwitcherOpen(false);
      }
      if (
        appearanceOpen &&
        appearanceRef.current &&
        !appearanceRef.current.contains(target)
      ) {
        setAppearanceOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
    };
  }, [switcherOpen, appearanceOpen]);

  const selectedRoutine = useMemo(
    () => routines.find((r) => r.id === selectedRoutineId) ?? routines[0] ?? null,
    [routines, selectedRoutineId]
  );

  // Sync selected routine into React Flow state when switching routines
  useEffect(() => {
    if (!selectedRoutine) return;
    if (selectedRoutine.id !== selectedRoutineId) {
      setSelectedRoutineId(selectedRoutine.id);
    }
    setRoutineName(selectedRoutine.name);
    setRoutineDesc(selectedRoutine.description ?? "");
    setRoutineIcon((selectedRoutine.icon as RoutineIconId) || "workflow");
    setRoutineColor(getRoutineColor(selectedRoutine.color));
    setIsDefault(Boolean(selectedRoutine.isDefault));
    const loadedNodes: Node[] = selectedRoutine.nodes.map((n) => ({
      id: n.id,
      type: n.type,
      position: n.position,
      data: { ...n.data },
    }));
    const loadedEdges: Edge[] = selectedRoutine.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? undefined,
      targetHandle: e.targetHandle ?? undefined,
      label: e.label ?? undefined,
      type: "routine",
      markerEnd: {
        type: MarkerType.ArrowClosed,
        width: 14,
        height: 14,
        color: EDGE_MARKER_DEFAULT,
      },
    }));
    setNodes(loadedNodes);
    setEdges(loadedEdges);
    setSelectedNodeId(null);
    setOpenAppendMenu(null);
    setDirty(false);
    lastFittedRoutineIdRef.current = null;
    let cancelled = false;
    getRoutineSchedule(selectedRoutine.id)
      .then((st) => {
        if (!cancelled) setSchedStatus(st);
      })
      .catch(() => {
        if (!cancelled) setSchedStatus(null);
      });
    const fitTimer = window.setTimeout(() => {
      if (!cancelled) {
        lastFittedRoutineIdRef.current = selectedRoutine.id;
        fitGraphToViewport(loadedNodes, 180);
      }
    }, 50);
    return () => {
      cancelled = true;
      window.clearTimeout(fitTimer);
    };
  }, [selectedRoutine?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-fit smoothly when expanding/collapsing main sidebar for full-canvas focus
  const didMountSidebarRef = useRef(false);
  useEffect(() => {
    if (!didMountSidebarRef.current) {
      didMountSidebarRef.current = true;
      return;
    }
    const t = window.setTimeout(() => {
      fitGraphToViewport(nodesRef.current, 240);
    }, 260);
    return () => window.clearTimeout(t);
  }, [sidebarOpen, fitGraphToViewport]);

  const isThisRoutineRunning =
    activeRoutineId !== null && activeRoutineId === selectedRoutine?.id;
  const [dryRunStates, setDryRunStates] = useState<
    Record<string, { status: RoutineNodeStatus; detail: string }> | null
  >(null);
  const [testingPath, setTestingPath] = useState(false);

  // Clear dry-run highlight when switching routines or starting a real run
  useEffect(() => {
    setDryRunStates(null);
  }, [selectedRoutine?.id, isThisRoutineRunning]);

  // Suggest the next game not yet present in this routine when appending a Game step
  const nextSuggestedGame = useMemo<GameId>(() => {
    const used = new Set(
      nodes
        .filter((n) => n.type === "game")
        .map((n) => String(n.data.gameId ?? ""))
    );
    const next = AUTOMATED_GAME_LIST.find((g) => !used.has(g.id));
    return (next?.id ?? "GenshinImpact") as GameId;
  }, [nodes]);

  const connectedSources = useMemo(() => {
    const set = new Set<string>();
    for (const e of edges) {
      set.add(`${e.source}:${e.sourceHandle ?? "default"}`);
    }
    return set;
  }, [edges]);

  const markDirty = useCallback(() => {
    setDirty(true);
  }, []);

  const handleNodeClick = useCallback((_: ReactMouseEvent, node: Node) => {
    setOpenAppendMenu(null);
    setSelectedNodeId(node.id);
  }, []);

  const handlePaneClick = useCallback(() => {
    setSelectedNodeId(null);
    setOpenAppendMenu(null);
  }, []);

  const handleDeleteEdge = useCallback(
    (edgeId: string) => {
      setEdges((eds) => eds.filter((e) => e.id !== edgeId));
      setDirty(true);
    },
    [setEdges]
  );

  const handleQuickAppend = useCallback(
    (
      sourceId: string,
      sourceHandle: string | undefined,
      nextType: "game" | "condition" | "action"
    ) => {
      setOpenAppendMenu(null);
      const currentNodes = nodesRef.current;
      const sourceNode = currentNodes.find((n) => n.id === sourceId);
      if (!sourceNode) return;

      const srcDim = estNodeDimensions(sourceNode);
      const hGap = 54;
      const newEstW =
        nextType === "game" ? 258 : nextType === "condition" ? 232 : 218;
      const newEstH =
        nextType === "game" ? 152 : nextType === "condition" ? 138 : 116;

      // Place cleanly to the right, or wrap to the next row if past the visible canvas width
      const canvasW = canvasSizeRef.current.width || 960;
      const minX = currentNodes.reduce(
        (m, n) => Math.min(m, n.position.x),
        sourceNode.position.x
      );
      let posX = Math.round(sourceNode.position.x + srcDim.width + hGap);
      let posY = Math.round(sourceNode.position.y + (srcDim.height - newEstH) / 2);

      if (sourceHandle === "false" || sourceHandle === "failure") {
        posY += 112;
      } else if (posX + newEstW - minX > Math.max(640, canvasW - 88)) {
        // Wrap cleanly underneath the current row with generous channel spacing
        const rowBottom = currentNodes.reduce((maxB, n) => {
          const d = estNodeDimensions(n);
          return Math.max(maxB, n.position.y + d.height);
        }, sourceNode.position.y + srcDim.height);
        posX = Math.round(minX);
        posY = Math.round(rowBottom + 86);
      }

      // Avoid colliding with any existing node
      let guard = 0;
      while (
        guard < 8 &&
        currentNodes.some(
          (n) =>
            Math.abs(n.position.x - posX) < 110 &&
            Math.abs(n.position.y - posY) < 84
        )
      ) {
        posY += 108;
        guard += 1;
      }

      const id = `${nextType}-${Date.now().toString(36).slice(-4)}`;
      const initialCondGame: GameId = isStaminaConditionGame(nextSuggestedGame)
        ? nextSuggestedGame
        : "GenshinImpact";
      const data =
        nextType === "game"
          ? { gameId: nextSuggestedGame, cleanup: "close", overrides: {} }
          : nextType === "condition"
          ? {
              conditionType: "day_of_week",
              weekdays: [0],
              gameId: initialCondGame,
              operator: "gte",
              threshold: 160,
            }
          : { actionType: "close_all", skipOnFailure: true };

      const newNode: Node = {
        id,
        type: nextType,
        position: { x: posX, y: posY },
        data,
      };

      const newEdge: Edge = {
        id: `e-${sourceId}-${id}-${Date.now().toString(36).slice(-3)}`,
        source: sourceId,
        target: id,
        sourceHandle,
        type: "routine",
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 14,
          height: 14,
          color: EDGE_MARKER_DEFAULT,
        },
      };

      const nextNodes = [...currentNodes, newNode];
      setNodes(nextNodes);
      setEdges((eds) => addEdge(newEdge, eds));
      setSelectedNodeId(id);
      setDirty(true);

      if (viewActionTimerRef.current !== null) {
        window.clearTimeout(viewActionTimerRef.current);
      }
      viewActionTimerRef.current = window.setTimeout(() => {
        viewActionTimerRef.current = null;
        fitGraphToViewport(nextNodes, 240);
      }, 45);
    },
    [nextSuggestedGame, setNodes, setEdges, fitGraphToViewport]
  );

  const runtimeContextValue = useMemo<RoutineRuntimeContextValue>(
    () => ({
      liveNodeStates,
      dryRunStates,
      isThisRoutineRunning,
      selectedRoutineId: selectedRoutine?.id ?? null,
      botConfigs,
      fgoBattlePlans,
      connectedSources,
      openAppendMenu,
      setOpenAppendMenu,
      onQuickAppend: handleQuickAppend,
      onDeleteEdge: handleDeleteEdge,
      nextSuggestedGame,
      enableAnimations,
    }),
    [
      liveNodeStates,
      dryRunStates,
      isThisRoutineRunning,
      selectedRoutine?.id,
      botConfigs,
      fgoBattlePlans,
      connectedSources,
      openAppendMenu,
      handleQuickAppend,
      handleDeleteEdge,
      nextSuggestedGame,
      enableAnimations,
    ]
  );

  const displayNodes = useMemo(() => {
    if (!openAppendMenu) return nodes;
    return nodes.map((n) =>
      n.id === openAppendMenu.nodeId ? { ...n, zIndex: 60 } : n
    );
  }, [nodes, openAppendMenu]);

  const displayEdges = useMemo(() => {
    return edges.map((e) => {
      const srcLive =
        selectedRoutine && liveNodeStates[`${selectedRoutine.id}:${e.source}`];
      const tgtLive =
        selectedRoutine && liveNodeStates[`${selectedRoutine.id}:${e.target}`];
      const srcPrev =
        !isThisRoutineRunning && dryRunStates ? dryRunStates[e.source] : undefined;
      const tgtPrev =
        !isThisRoutineRunning && dryRunStates ? dryRunStates[e.target] : undefined;
      const activeEdge =
        (isThisRoutineRunning &&
          (srcLive?.status === "running" ||
            (srcLive?.status === "success" && tgtLive?.status === "running"))) ||
        Boolean(
          srcPrev &&
            tgtPrev &&
            srcPrev.status !== "skipped" &&
            tgtPrev.status !== "skipped"
        );
      const isFailureWire = e.sourceHandle === "failure";
      const isTrueWire = e.sourceHandle === "true";
      const isFalseWire = e.sourceHandle === "false";

      const strokeColor = activeEdge
        ? "#7E97B8"
        : isFailureWire
        ? "#eba5ad"
        : isTrueWire
        ? "#82be90"
        : isFalseWire
        ? "#d6b46a"
        : EDGE_STROKE_DEFAULT;

      return {
        ...e,
        type: "routine",
        animated: activeEdge && enableAnimations,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 14,
          height: 14,
          color: e.selected ? "var(--text-primary)" : strokeColor,
        },
        style: {
          stroke: strokeColor,
          strokeWidth: activeEdge ? 2.25 : 1.75,
        },
      };
    });
  }, [
    edges,
    isThisRoutineRunning,
    liveNodeStates,
    dryRunStates,
    selectedRoutine,
    enableAnimations,
  ]);

  const onConnect = useCallback(
    (conn: Connection) => {
      setEdges((eds) =>
        addEdge(
          {
            ...conn,
            type: "routine",
            markerEnd: {
              type: MarkerType.ArrowClosed,
              width: 14,
              height: 14,
              color: EDGE_MARKER_DEFAULT,
            },
          },
          eds
        )
      );
      setDirty(true);
    },
    [setEdges]
  );

  const handleBeforeDelete = useCallback<OnBeforeDelete>(
    async ({ nodes: delNodes, edges: delEdges }) => {
      const deletableNodes = delNodes.filter((n) => n.type !== "trigger");
      if (deletableNodes.length === 0 && delEdges.length === 0) {
        return false;
      }
      return { nodes: deletableNodes, edges: delEdges };
    },
    []
  );

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId]
  );

  const updateNodeData = useCallback(
    (nodeId: string, patch: Record<string, unknown>) => {
      setNodes((nds) =>
        nds.map((n) =>
          n.id === nodeId ? { ...n, data: { ...n.data, ...patch } } : n
        )
      );
      setDirty(true);
    },
    [setNodes]
  );

  const buildDocument = useCallback((): RoutineDocument | null => {
    if (!selectedRoutine) return null;
    const cleanNodes: RoutineNode[] = nodes.map((n) => {
      const { _status, _detail, _summary, ...rest } = n.data as Record<
        string,
        unknown
      >;
      void _status;
      void _detail;
      void _summary;
      return {
        id: n.id,
        type: (n.type ?? "game") as RoutineNode["type"],
        position: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
        data: rest,
      };
    });
    const cleanEdges: RoutineEdge[] = edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? null,
      targetHandle: e.targetHandle ?? null,
      label: typeof e.label === "string" ? e.label : null,
    }));
    return {
      id: selectedRoutine.id,
      name: routineName.trim() || "Untitled Routine",
      description: routineDesc.trim() || null,
      icon: routineIcon,
      color: routineColor,
      isDefault,
      updatedAt: new Date().toISOString(),
      nodes: cleanNodes,
      edges: cleanEdges,
    };
  }, [
    selectedRoutine,
    nodes,
    edges,
    routineName,
    routineDesc,
    routineIcon,
    routineColor,
    isDefault,
  ]);

  const handleDryRun = async () => {
    const doc = buildDocument();
    if (!doc) return;
    setTestingPath(true);
    try {
      const res = await dryRunRoutine(doc);
      const map: Record<string, { status: RoutineNodeStatus; detail: string }> = {};
      for (const item of res.nodes) {
        map[item.nodeId] = {
          status: item.status as RoutineNodeStatus,
          detail: item.detail,
        };
      }
      setDryRunStates(map);
      halcyonToast.info("Routine path preview ready", {
        category: "Routines",
        description: res.summary,
      });
    } catch (err) {
      halcyonToast.error("Could not test routine path", {
        category: "Routines",
        description:
          typeof err === "string" && err.trim()
            ? err
            : "Verify every node is connected from the trigger before testing.",
      });
    } finally {
      setTestingPath(false);
    }
  };

  const handleSave = useCallback(async (): Promise<RoutineDocument | null> => {
    const doc = buildDocument();
    if (!doc) return null;
    setSaving(true);
    try {
      const saved = await saveRoutine(doc);
      const nextList = routines.map((r) => {
        if (r.id === saved.id) return saved;
        return saved.isDefault ? { ...r, isDefault: false } : r;
      });
      onRoutinesChanged(nextList);
      setDirty(false);
      halcyonToast.success("Routine saved", {
        category: "Routines",
        description: `Saved changes to "${saved.name}".`,
      });
      return saved;
    } catch (err) {
      halcyonToast.error("Could not save routine", {
        category: "Routines",
        description:
          typeof err === "string" && err.trim()
            ? err
            : "Failed to write routine changes to Halcyon app data.",
      });
      return null;
    } finally {
      setSaving(false);
    }
  }, [buildDocument, routines, onRoutinesChanged]);

  const handleRunClick = async () => {
    if (!selectedRoutine) return;
    if (dirty) {
      const saved = await handleSave();
      if (!saved) return;
    }
    onRunRoutine(selectedRoutine.id);
  };

  const handleSyncSchedule = async () => {
    if (!selectedRoutine) return;
    if (dirty) {
      const saved = await handleSave();
      if (!saved) return;
    }
    setSyncingSched(true);
    try {
      const st = await syncRoutineSchedule(selectedRoutine.id);
      setSchedStatus(st);
      halcyonToast.success(
        st.registered ? "Routine schedule synced" : "Routine schedule cleared",
        {
          category: "Routines",
          description: st.registered
            ? `"${selectedRoutine.name}" is now armed in Windows Task Scheduler.`
            : `Removed the automatic schedule for "${selectedRoutine.name}".`,
        }
      );
    } catch (err) {
      halcyonToast.error("Could not sync routine schedule", {
        category: "Routines",
        description:
          typeof err === "string" && err.trim()
            ? err
            : "Windows denied schedule updates — try running Halcyon as administrator.",
      });
    } finally {
      setSyncingSched(false);
    }
  };

  const handleCreateRoutine = async (preset: "blank" | "fast" | "sunday") => {
    setSwitcherOpen(false);
    const id = `routine-${Date.now().toString(36)}`;
    const now = new Date().toISOString();
    let doc: RoutineDocument;
    if (preset === "sunday") {
      doc = {
        id,
        name: "Sunday Weeklies (Copy)",
        description: "Sunday weeklies with Divergent Universe, Echo of War & Hollow Zero.",
        icon: "calendar",
        color: "#d6b46a",
        isDefault: false,
        updatedAt: now,
        nodes: [
          { id: "trigger-1", type: "trigger", position: { x: 48, y: 76 }, data: { mode: "daily", time: "04:00", weekdays: [0] } },
          { id: "game-gi", type: "game", position: { x: 318, y: 56 }, data: { gameId: "GenshinImpact", cleanup: "close", overrides: {} } },
          { id: "game-hsr", type: "game", position: { x: 630, y: 56 }, data: { gameId: "StarRail", cleanup: "close", overrides: { weekly_divergent_enable: true, echo_of_war_enable: true } } },
          { id: "game-zzz", type: "game", position: { x: 48, y: 294 }, data: { gameId: "ZenlessZoneZero", cleanup: "close", overrides: { hollow_zero: true, ridu_weekly: true } } },
          { id: "action-1", type: "action", position: { x: 318, y: 312 }, data: { actionType: "close_all", skipOnFailure: true } },
        ],
        edges: [
          { id: "e1", source: "trigger-1", target: "game-gi", sourceHandle: "out" },
          { id: "e2", source: "game-gi", target: "game-hsr", sourceHandle: "success" },
          { id: "e3", source: "game-hsr", target: "game-zzz", sourceHandle: "success" },
          { id: "e4", source: "game-zzz", target: "action-1", sourceHandle: "success" },
        ],
      };
    } else if (preset === "fast") {
      doc = {
        id,
        name: "Fast Dailies (Copy)",
        description: "Quick Genshin → HSR → ZZZ sweep.",
        icon: "zap",
        color: "#7E97B8",
        isDefault: false,
        updatedAt: now,
        nodes: [
          { id: "trigger-1", type: "trigger", position: { x: 48, y: 76 }, data: { mode: "manual", time: "04:00", weekdays: [1, 2, 3, 4, 5, 6] } },
          { id: "game-gi", type: "game", position: { x: 318, y: 56 }, data: { gameId: "GenshinImpact", cleanup: "close", overrides: {} } },
          { id: "game-hsr", type: "game", position: { x: 630, y: 56 }, data: { gameId: "StarRail", cleanup: "close", overrides: {} } },
          { id: "game-zzz", type: "game", position: { x: 48, y: 294 }, data: { gameId: "ZenlessZoneZero", cleanup: "close", overrides: {} } },
          { id: "action-1", type: "action", position: { x: 318, y: 312 }, data: { actionType: "close_all", skipOnFailure: true } },
        ],
        edges: [
          { id: "e1", source: "trigger-1", target: "game-gi", sourceHandle: "out" },
          { id: "e2", source: "game-gi", target: "game-hsr", sourceHandle: "success" },
          { id: "e3", source: "game-hsr", target: "game-zzz", sourceHandle: "success" },
          { id: "e4", source: "game-zzz", target: "action-1", sourceHandle: "success" },
        ],
      };
    } else {
      doc = {
        id,
        name: "New Routine",
        description: "Custom automation graph",
        icon: "sparkles",
        color: "#a78bfa",
        isDefault: routines.length === 0,
        updatedAt: now,
        nodes: [
          { id: "trigger-1", type: "trigger", position: { x: 48, y: 76 }, data: { mode: "manual", time: "04:00", weekdays: [1, 2, 3, 4, 5, 6] } },
          { id: "game-1", type: "game", position: { x: 318, y: 56 }, data: { gameId: "GenshinImpact", cleanup: "close", overrides: {} } },
          { id: "action-1", type: "action", position: { x: 630, y: 74 }, data: { actionType: "close_all", skipOnFailure: true } },
        ],
        edges: [
          { id: "e1", source: "trigger-1", target: "game-1", sourceHandle: "out" },
          { id: "e2", source: "game-1", target: "action-1", sourceHandle: "success" },
        ],
      };
    }

    try {
      const saved = await saveRoutine(doc);
      onRoutinesChanged([...routines, saved]);
      setSelectedRoutineId(saved.id);
      halcyonToast.success("Routine created", {
        category: "Routines",
        description: `Created "${saved.name}" and opened it in the editor.`,
      });
    } catch (err) {
      halcyonToast.error("Could not create routine", {
        category: "Routines",
        description:
          typeof err === "string" && err.trim()
            ? err
            : "Failed to save the new routine to disk.",
      });
    }
  };

  const handleDuplicateRoutine = async (r: RoutineDocument) => {
    const copy: RoutineDocument = {
      ...r,
      id: `routine-${Date.now().toString(36)}`,
      name: `${r.name} (Copy)`,
      isDefault: false,
      updatedAt: new Date().toISOString(),
    };
    try {
      const saved = await saveRoutine(copy);
      onRoutinesChanged([...routines, saved]);
      setSelectedRoutineId(saved.id);
      setSwitcherOpen(false);
      halcyonToast.success("Routine duplicated", {
        category: "Routines",
        description: `Created "${saved.name}" as an editable copy of "${r.name}".`,
      });
    } catch (err) {
      halcyonToast.error("Could not duplicate routine", {
        category: "Routines",
        description:
          typeof err === "string" && err.trim()
            ? err
            : "Failed to save the duplicated routine.",
      });
    }
  };

  const handleDeleteRoutine = async (r: RoutineDocument) => {
    if (routines.length <= 1) {
      halcyonToast.info("At least one routine required", {
        category: "Routines",
        description: "Keep at least one routine in Halcyon before deleting this one.",
      });
      return;
    }
    if (deletingId) return;
    setDeletingId(r.id);

    // Optimistic immediate UI update so deletion feels snappy and responsive
    const previous = routines;
    const next = routines.filter((x) => x.id !== r.id);
    onRoutinesChanged(next);
    if (selectedRoutineId === r.id && next[0]) {
      setSelectedRoutineId(next[0].id);
    }

    try {
      await deleteRoutine(r.id);
      halcyonToast.success("Routine deleted", {
        category: "Routines",
        description: `Removed "${r.name}" from your saved routines.`,
      });
    } catch (err) {
      // Roll back if backend failed
      onRoutinesChanged(previous);
      halcyonToast.error("Could not delete routine", {
        category: "Routines",
        description:
          typeof err === "string" && err.trim()
            ? err
            : "Failed to remove the routine file; your previous list was restored.",
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleAddNode = (type: "game" | "condition" | "action") => {
    const selectedAnchor = selectedNodeId
      ? nodes.find((n) => n.id === selectedNodeId)
      : undefined;
    const rightmost = nodes.reduce<Node | null>(
      (best, n) => (!best || n.position.x > best.position.x ? n : best),
      null
    );
    const anchor = selectedAnchor ?? rightmost;
    const anchorDim = anchor ? estNodeDimensions(anchor) : { width: 216, height: 112 };
    let posX = anchor ? Math.round(anchor.position.x + anchorDim.width + 54) : 318;
    let posY = anchor ? Math.round(anchor.position.y) : 120;

    // Nudge downward slightly if another node already occupies the exact spot
    let guard = 0;
    while (
      guard < 8 &&
      nodes.some(
        (n) => Math.abs(n.position.x - posX) < 100 && Math.abs(n.position.y - posY) < 76
      )
    ) {
      posY += 100;
      guard += 1;
    }

    const id = `${type}-${Date.now().toString(36).slice(-4)}`;
    const initialCondGame: GameId = isStaminaConditionGame(nextSuggestedGame)
      ? nextSuggestedGame
      : "GenshinImpact";
    const data =
      type === "game"
        ? { gameId: nextSuggestedGame, cleanup: "close", overrides: {} }
        : type === "condition"
        ? {
            conditionType: "day_of_week",
            weekdays: [0],
            gameId: initialCondGame,
            operator: "gte",
            threshold: 160,
          }
        : { actionType: "close_all", skipOnFailure: true };

    const newNode: Node = {
      id,
      type,
      position: { x: posX, y: posY },
      data,
    };
    setNodes((nds) => [...nds, newNode]);
    setSelectedNodeId(id);
    setDirty(true);
    if (viewActionTimerRef.current !== null) {
      window.clearTimeout(viewActionTimerRef.current);
    }
    viewActionTimerRef.current = window.setTimeout(() => {
      viewActionTimerRef.current = null;
      const targetZoom = Math.min(1.0, Math.max(getZoom(), 0.88));
      void setCenter(posX + 128, posY + 72, {
        zoom: targetZoom,
        duration: enableAnimations ? 260 : 0,
      });
    }, 45);
  };

  const handleAutoLayout = useCallback(() => {
    const currentNodes = nodesRef.current;
    const currentEdges = edgesRef.current;
    if (currentNodes.length === 0) return;

    const liveWidth =
      canvasSizeRef.current.width ||
      canvasWrapRef.current?.getBoundingClientRect().width ||
      960;
    const positions = computeViewportAwareLayout(
      currentNodes,
      currentEdges,
      liveWidth
    );

    const laidOut = currentNodes.map((n) => ({
      ...n,
      position: positions.get(n.id) ?? n.position,
    }));

    setNodes(laidOut);
    setOpenAppendMenu(null);
    setDirty(true);
    if (viewActionTimerRef.current !== null) {
      window.clearTimeout(viewActionTimerRef.current);
    }
    viewActionTimerRef.current = window.setTimeout(() => {
      viewActionTimerRef.current = null;
      fitGraphToViewport(laidOut, 260);
    }, 35);
  }, [setNodes, fitGraphToViewport]);

  const handleDeleteSelectedNode = useCallback(() => {
    if (!selectedNode || selectedNode.type === "trigger") return;
    const id = selectedNode.id;
    setNodes((nds) => nds.filter((n) => n.id !== id));
    setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
    setSelectedNodeId(null);
    setDirty(true);
  }, [selectedNode, setNodes, setEdges]);

  // Keyboard ergonomics: Ctrl+S save, F fit view, Escape close/deselect, Delete/Backspace delete selection
  useEffect(() => {
    if (activeSubTab !== "builder") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (dirty && !saving) {
          void handleSave();
        }
        return;
      }

      const target = e.target as HTMLElement | null;
      const isEditable =
        Boolean(target) &&
        (target?.tagName === "INPUT" ||
          target?.tagName === "TEXTAREA" ||
          target?.tagName === "SELECT" ||
          target?.isContentEditable);

      if (e.key === "Escape") {
        setSwitcherOpen(false);
        setAppearanceOpen(false);
        setOpenAppendMenu(null);
        setSelectedNodeId(null);
        setEdges((eds) =>
          eds.some((ed) => ed.selected)
            ? eds.map((ed) => (ed.selected ? { ...ed, selected: false } : ed))
            : eds
        );
        if (isEditable && target) {
          target.blur();
        }
        return;
      }

      if (isEditable) return;

      if (
        (e.key === "f" || e.key === "F") &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        e.preventDefault();
        fitGraphToViewport(nodesRef.current, 240);
        return;
      }

      if (e.key === "Delete" || e.key === "Backspace") {
        const selectedEdges = edgesRef.current.filter((ed) => ed.selected);
        const selNode = selectedNodeId
          ? nodesRef.current.find((n) => n.id === selectedNodeId)
          : undefined;
        const canDeleteNode = Boolean(selNode && selNode.type !== "trigger");

        if (canDeleteNode || selectedEdges.length > 0) {
          e.preventDefault();
          if (canDeleteNode && selNode) {
            const delId = selNode.id;
            setNodes((nds) => nds.filter((n) => n.id !== delId));
            setEdges((eds) =>
              eds.filter(
                (ed) =>
                  ed.source !== delId && ed.target !== delId && !ed.selected
              )
            );
            setSelectedNodeId(null);
          } else if (selectedEdges.length > 0) {
            setEdges((eds) => eds.filter((ed) => !ed.selected));
          }
          setDirty(true);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeSubTab,
    dirty,
    saving,
    selectedNodeId,
    handleSave,
    fitGraphToViewport,
    setNodes,
    setEdges,
  ]);

  const setOverrideKey = (nodeId: string, key: string, value: unknown | undefined) => {
    const node = nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const current = { ...((node.data.overrides as Record<string, unknown>) || {}) };
    if (value === undefined) {
      delete current[key];
    } else {
      current[key] = value;
    }
    updateNodeData(nodeId, { overrides: current });
  };

  const overlayInspector = builderRowWidth > 0 && builderRowWidth < 980;
  const tapTransition = enableAnimations ? snappySpring : instantTransition;
  const popoverTransition = enableAnimations
    ? { duration: 0.16, ease: gentleEase }
    : instantTransition;
  const drawerTransition = enableAnimations
    ? { duration: 0.18, ease: gentleEase }
    : instantTransition;

  return (
    <div className="relative flex flex-1 min-h-0 flex-col overflow-hidden bg-[var(--bg-canvas)] animate-panel-enter">
      {/* Unified Compact Top Header Bar (responsive at 1100–1366px with sidebar open) */}
      <div className="z-20 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 lg:gap-3 lg:px-4">
        <div className="flex items-center gap-2 min-w-0 lg:gap-2.5">
          {/* Builder | Schedule Mode Switcher */}
          <SegmentedControl
            size="sm"
            value={activeSubTab}
            onChange={(next) => {
              setActiveSubTab(next);
              setSwitcherOpen(false);
              setAppearanceOpen(false);
              setOpenAppendMenu(null);
            }}
            options={[
              { id: "builder", label: "Builder" },
              { id: "schedule", label: "Schedule" },
            ]}
          />

          {activeSubTab === "builder" && (
            <div
              ref={switcherRef}
              className="relative flex min-w-0 items-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5 shadow-sm focus-within:border-[var(--border-strong)]"
            >
              {/* Clickable Icon & Color Badge */}
              <div ref={appearanceRef} className="relative shrink-0">
                {(() => {
                  const ActiveIcon = getRoutineIconComponent(routineIcon);
                  const activeColor = getRoutineColor(routineColor);
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        setSwitcherOpen(false);
                        setAppearanceOpen((o) => !o);
                      }}
                      title="Customize routine icon & color"
                      style={{
                        borderColor: `${activeColor}55`,
                        backgroundColor: `${activeColor}1c`,
                        color: activeColor,
                      }}
                      className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-transform hover:scale-[1.03]"
                    >
                      <ActiveIcon className="h-3.5 w-3.5" />
                    </button>
                  );
                })()}

                <AnimatePresence>
                  {appearanceOpen && (
                    <motion.div
                      key="appearance-popover"
                      initial={{ opacity: 0, y: -4, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.97 }}
                      transition={popoverTransition}
                      style={{ transformOrigin: "left top" }}
                      className="absolute left-0 top-[calc(100%+8px)] z-50 w-[264px] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 shadow-2xl"
                    >
                      <div className="mb-2.5 flex items-center justify-between">
                        <span className="text-[11px] font-medium text-[var(--text-primary)]">
                          Routine Icon &amp; Color
                        </span>
                        <button
                          type="button"
                          onClick={() => setAppearanceOpen(false)}
                          aria-label="Close appearance picker"
                          className="btn-press inline-flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                      <RoutineAppearancePicker
                        icon={routineIcon}
                        color={routineColor}
                        onChangeIcon={(next) => {
                          setRoutineIcon(next);
                          setDirty(true);
                        }}
                        onChangeColor={(next) => {
                          setRoutineColor(next);
                          setDirty(true);
                        }}
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Single Editable Routine Name */}
              <input
                type="text"
                value={routineName}
                onChange={(e) => {
                  setRoutineName(e.target.value);
                  setDirty(true);
                }}
                aria-label="Routine name"
                placeholder="Routine name"
                className="w-[126px] min-w-[96px] bg-transparent px-2 py-1 text-[13px] font-medium text-[var(--text-primary)] outline-none placeholder:text-[var(--text-subtle)] lg:w-[152px]"
              />

              <span className="h-4 w-px shrink-0 bg-[var(--border-hairline)]" />

              {/* Switcher Trigger */}
              <button
                type="button"
                onClick={() => {
                  setAppearanceOpen(false);
                  setSwitcherOpen((o) => !o);
                }}
                title="Switch or create routine"
                className={cn(
                  "btn-press inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium transition-colors",
                  switcherOpen
                    ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                    : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                )}
              >
                <span className="tabular-nums-ui text-[11px]">
                  {routines.length}
                </span>
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 transition-transform duration-150",
                    switcherOpen ? "rotate-180" : ""
                  )}
                />
              </button>

              {/* Anchored left-0 on the outer pill so it opens into the canvas and never clips under the sidebar */}
              <AnimatePresence>
                {switcherOpen && (
                  <motion.div
                    key="routine-switcher-popover"
                    initial={{ opacity: 0, y: -4, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.97 }}
                    transition={popoverTransition}
                    style={{ transformOrigin: "left top" }}
                    className="surface-card absolute left-0 top-[calc(100%+8px)] z-50 w-[300px] overflow-hidden rounded-xl border-white/[0.08] p-2 shadow-[0_22px_54px_rgba(0,0,0,0.6)]"
                  >
                    <div className="flex items-center justify-between px-2 py-1">
                      <span className="text-[11px] font-medium text-[var(--text-subtle)]">
                        Saved routines
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCreateRoutine("blank")}
                        className="btn-press inline-flex h-6 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                      >
                        <Plus className="h-3 w-3" />
                        <span>New</span>
                      </button>
                    </div>

                    <div className="mt-1 max-h-[220px] overflow-y-auto space-y-1">
                      {routines.map((r) => {
                        const active = r.id === selectedRoutine?.id;
                        const running = r.id === activeRoutineId;
                        const trig = r.nodes.find((n) => n.type === "trigger");
                        const tMode = (trig?.data?.mode as string) || "manual";
                        const tTime = (trig?.data?.time as string) || "04:00";
                        const RIcon = getRoutineIconComponent(r.icon);
                        const rColor = getRoutineColor(r.color);

                        return (
                          <div
                            key={r.id}
                            onClick={() => {
                              setSelectedRoutineId(r.id);
                              setSwitcherOpen(false);
                            }}
                            className={cn(
                              "group flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 transition-colors",
                              active
                                ? "border-[var(--border-strong)] bg-[var(--bg-hover)]"
                                : "border-transparent hover:bg-[var(--bg-elevated)]"
                            )}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                                style={{
                                  borderColor: `${rColor}44`,
                                  backgroundColor: `${rColor}18`,
                                  color: rColor,
                                }}
                              >
                                {running ? (
                                  <PixelLoader variant="configuring" size={13} color={rColor} />
                                ) : (
                                  <RIcon className="h-3.5 w-3.5" />
                                )}
                              </span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                                    {r.name}
                                  </span>
                                  {r.isDefault && (
                                    <Star className="h-3 w-3 shrink-0 text-[#d6b46a] fill-[#d6b46a]" />
                                  )}
                                </div>
                                <div className="tabular-nums-ui mt-0.5 text-[10.5px] text-[var(--text-subtle)]">
                                  {tMode === "manual"
                                    ? "Manual"
                                    : tMode === "logon"
                                    ? "At sign-in"
                                    : `Scheduled ${tTime}`}{" "}
                                  · {r.nodes.length} nodes
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDuplicateRoutine(r);
                                }}
                                title="Duplicate"
                                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={deletingId === r.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteRoutine(r);
                                }}
                                title="Delete"
                                className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)] disabled:opacity-40"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="mt-2 border-t border-[var(--border-hairline)] pt-2">
                      <div className="px-2 pb-1 text-[11px] font-medium text-[var(--text-subtle)]">
                        Quick templates
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCreateRoutine("fast")}
                          className="btn-press flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                        >
                          <Zap className="h-3 w-3 text-[#7E97B8]" />
                          <span>Fast Dailies</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCreateRoutine("sunday")}
                          className="btn-press flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                        >
                          <CalendarClock className="h-3 w-3 text-[#d6b46a]" />
                          <span>Weeklies</span>
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 lg:gap-2">
          {activeSubTab === "builder" && (
            <>
              <button
                type="button"
                onClick={onToggleSidebar}
                title={sidebarOpen ? "Focus canvas (collapse sidebar)" : "Show sidebar"}
                className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] xl:px-2.5"
              >
                {sidebarOpen ? (
                  <>
                    <Maximize2 className="h-3.5 w-3.5" />
                    <span className="hidden xl:inline">Focus canvas</span>
                  </>
                ) : (
                  <>
                    <Minimize2 className="h-3.5 w-3.5" />
                    <span className="hidden xl:inline">Show sidebar</span>
                  </>
                )}
              </button>

              {dryRunStates && (
                <button
                  type="button"
                  onClick={() => setDryRunStates(null)}
                  title="Clear dry-run preview highlights"
                  className="btn-press inline-flex h-8 items-center gap-1 rounded-lg bg-[#d6b46a]/12 px-2.5 text-[11.5px] font-medium text-[#d6b46a] transition-colors hover:bg-[#d6b46a]/18"
                >
                  <span>Dry run</span>
                  <X className="h-3 w-3" />
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleDryRun()}
                disabled={testingPath || isAnyRunActive || !selectedRoutine}
                title="Evaluate conditions live and preview which games would run without launching anything"
                className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40 lg:px-2.5"
              >
                {testingPath ? (
                  <PixelLoader variant="verifying" size={12} color="#82be90" />
                ) : (
                  <FlaskConical className="h-3.5 w-3.5 text-[#82be90]" />
                )}
                <span className="hidden lg:inline">
                  {testingPath ? "Testing…" : "Test path"}
                </span>
              </button>

              <motion.button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving || !dirty}
                whileTap={
                  !enableAnimations || saving || !dirty
                    ? undefined
                    : { scale: 0.97 }
                }
                transition={tapTransition}
                title={dirty ? "Save unsaved changes (Ctrl+S)" : "All changes saved"}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] transition-colors disabled:opacity-40 lg:px-3",
                  dirty && !saving
                    ? "border-[#d6b46a]/30 bg-[var(--bg-elevated)] font-medium text-[var(--text-primary)] hover:border-[#d6b46a]/45 hover:bg-[var(--bg-hover)]"
                    : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                )}
              >
                {saving ? (
                  <PixelLoader variant="configuring" size={12} color="currentColor" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>{saving ? "Saving…" : "Save"}</span>
                {dirty && !saving && (
                  <span
                    aria-label="Unsaved changes"
                    className="h-1.5 w-1.5 rounded-full bg-[#d6b46a]"
                  />
                )}
              </motion.button>
            </>
          )}

          {isAnyRunActive ? (
            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.97 } : undefined}
              transition={tapTransition}
              onClick={onStopRun}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 text-[12px] font-medium text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-hover)] lg:px-3.5"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Stop</span>
            </motion.button>
          ) : (
            <motion.button
              type="button"
              whileTap={
                !enableAnimations || !selectedRoutine
                  ? undefined
                  : { scale: 0.97 }
              }
              transition={tapTransition}
              onClick={handleRunClick}
              disabled={!selectedRoutine}
              className="btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] pl-2.5 pr-3 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-40 lg:pl-3 lg:pr-3.5"
            >
              <Play className="h-3 w-3 translate-x-[0.5px] fill-current" />
              <span>Run routine</span>
            </motion.button>
          )}
        </div>
      </div>

      {activeSubTab === "schedule" ? (
        <ScheduleView
          schedule={schedule}
          onScheduleUpdated={onScheduleUpdated}
          serverRegion={serverRegion}
          onServerRegionChange={onServerRegionChange}
        />
      ) : (
      /* Graph Canvas + Responsive Docked/Overlay Side Inspector */
      <div
        ref={builderRowRef}
        className="relative flex flex-1 min-h-0 overflow-hidden"
      >
        <div
          ref={canvasWrapRef}
          className="relative flex-1 min-w-0 min-h-0 halcyon-flow"
        >
          <RoutineRuntimeContext.Provider value={runtimeContextValue}>
            <ReactFlow
              nodes={displayNodes}
              edges={displayEdges}
              nodeTypes={NODE_TYPES}
              edgeTypes={EDGE_TYPES}
              defaultEdgeOptions={FLOW_DEFAULT_EDGE_OPTIONS}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onBeforeDelete={handleBeforeDelete}
              onNodeDragStop={markDirty}
              onNodesDelete={markDirty}
              onEdgesDelete={markDirty}
              onConnect={onConnect}
              onNodeClick={handleNodeClick}
              onPaneClick={handlePaneClick}
              connectionLineType={ConnectionLineType.Bezier}
              zoomOnScroll
              panOnScroll={false}
              minZoom={0.45}
              maxZoom={1.5}
              proOptions={FLOW_PRO_OPTIONS}
              deleteKeyCode={null}
            >
              {showDitherTextures && (
                <Background
                  variant={BackgroundVariant.Dots}
                  gap={20}
                  size={1.2}
                  color="var(--border-strong)"
                />
              )}
            </ReactFlow>
          </RoutineRuntimeContext.Provider>

          {/* Bottom-left Matte Cozy Dark Pan/Zoom & Fit Controls */}
          <RoutineZoomControls
            onFitView={() => fitGraphToViewport(nodesRef.current, 240)}
            enableAnimations={enableAnimations}
          />

          {/* Bottom Floating Toolbar — true canvas center when clear of zoom controls, safe left offset on narrow canvases */}
          <div
            className={cn(
              "pointer-events-none absolute inset-x-0 bottom-3.5 z-10 flex justify-center",
              compactCanvasDock ? "pl-[172px] pr-4" : "px-4"
            )}
          >
            <div className="pointer-events-auto surface-card flex items-center gap-0.5 rounded-xl border-white/[0.08] p-1 shadow-[0_14px_34px_rgba(0,0,0,0.48)] sm:gap-1 sm:p-1.5">
              <motion.button
                type="button"
                whileTap={enableAnimations ? { scale: 0.96 } : undefined}
                transition={tapTransition}
                onClick={() => handleAddNode("game")}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] whitespace-nowrap sm:px-2.5"
              >
                <Gamepad2 className="h-3.5 w-3.5 text-[#d6b46a]" />
                <span>+ Game</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={enableAnimations ? { scale: 0.96 } : undefined}
                transition={tapTransition}
                onClick={() => handleAddNode("condition")}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] whitespace-nowrap sm:px-2.5"
              >
                <GitBranch className="h-3.5 w-3.5 text-[#82be90]" />
                <span>+ Condition</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={enableAnimations ? { scale: 0.96 } : undefined}
                transition={tapTransition}
                onClick={() => handleAddNode("action")}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] whitespace-nowrap sm:px-2.5"
              >
                <Flag className="h-3.5 w-3.5 text-[#a696d6]" />
                <span>+ Action</span>
              </motion.button>
              <div className="mx-0.5 h-4 w-px bg-[var(--border-hairline)] sm:mx-1" />
              <motion.button
                type="button"
                whileTap={enableAnimations ? { scale: 0.96 } : undefined}
                transition={tapTransition}
                onClick={handleAutoLayout}
                title="Arrange nodes cleanly for the current viewport and fit to view"
                className="inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-[11.5px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] whitespace-nowrap sm:px-2.5"
              >
                <LayoutTemplate className="h-3.5 w-3.5" />
                <span>Auto-layout</span>
              </motion.button>
            </div>
          </div>
        </div>

        {/* Responsive Node Inspector (docks cleanly on wide viewports, overlays without squishing canvas on compact widths) */}
        <AnimatePresence>
          {selectedNode && (
            <motion.aside
              key="routine-node-inspector"
              initial={{ opacity: 0, x: 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 18 }}
              transition={drawerTransition}
              className={cn(
                "flex shrink-0 flex-col overflow-hidden border-l border-white/[0.06] bg-[var(--bg-sidebar)]",
                overlayInspector
                  ? "absolute inset-y-0 right-0 z-20 w-[308px] shadow-[-16px_0_38px_-12px_rgba(0,0,0,0.68)]"
                  : "w-[316px] xl:w-[328px]"
              )}
            >
              <div
                className={cn(
                  "flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3",
                  showDitherTextures && "surface-dot-grid"
                )}
              >
                <div className="relative z-10 flex items-center gap-2 min-w-0">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/[0.06] bg-[var(--bg-glyph-well)]">
                    {selectedNode.type === "trigger" ? (
                      <Zap className="h-3 w-3 text-[#7E97B8]" />
                    ) : selectedNode.type === "condition" ? (
                      <GitBranch className="h-3 w-3 text-[#82be90]" />
                    ) : selectedNode.type === "action" ? (
                      <Flag className="h-3 w-3 text-[#a696d6]" />
                    ) : (
                      <Gamepad2 className="h-3 w-3 text-[#d6b46a]" />
                    )}
                  </span>
                  <span className="text-[12.5px] font-medium text-[var(--text-primary)] capitalize truncate">
                    {selectedNode.type} Inspector
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedNodeId(null)}
                  aria-label="Close inspector"
                  className="btn-press relative z-10 inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={selectedNode.id}
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -3 }}
                    transition={
                      enableAnimations
                        ? { duration: 0.14, ease: gentleEase }
                        : instantTransition
                    }
                    className="space-y-4"
                  >
              {/* TRIGGER INSPECTOR */}
              {selectedNode.type === "trigger" && (() => {
                const mode = ((selectedNode.data.mode as string) || "manual") as
                  | "manual"
                  | "daily"
                  | "logon";
                const time = (selectedNode.data.time as string) || "04:00";
                const weekdays = (selectedNode.data.weekdays as number[]) || [
                  1, 2, 3, 4, 5, 6,
                ];

                const toggleDay = (d: number) => {
                  const next = weekdays.includes(d)
                    ? weekdays.filter((x) => x !== d)
                    : [...weekdays, d].sort((a, b) => a - b);
                  updateNodeData(selectedNode.id, { weekdays: next });
                };

                return (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-medium text-[var(--text-muted)]">
                        Description
                      </label>
                      <textarea
                        rows={2}
                        value={routineDesc}
                        onChange={(e) => {
                          setRoutineDesc(e.target.value);
                          setDirty(true);
                        }}
                        placeholder="What does this routine do?"
                        className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-2 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)] resize-none"
                      />
                    </div>

                    <div className="surface-card flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-[12px] text-[var(--text-secondary)]">
                      <span className="leading-snug">Default routine (Overview quick-run)</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isDefault}
                        aria-label="Default routine (Overview quick-run)"
                        onClick={() => {
                          setIsDefault((v) => !v);
                          setDirty(true);
                        }}
                        className={cn(
                          "btn-press relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full border transition-colors duration-150",
                          isDefault
                            ? "border-[var(--switch-on-bg)] bg-[var(--switch-on-bg)]"
                            : "border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:border-[var(--text-subtle)]"
                        )}
                      >
                        <span
                          className={cn(
                            "inline-block h-3 w-3 rounded-full transition-transform duration-150",
                            isDefault
                              ? "translate-x-[15px] bg-[var(--switch-thumb-on)]"
                              : "translate-x-[2px] bg-[var(--text-subtle)]"
                          )}
                        />
                      </button>
                    </div>

                    <div className="space-y-2">
                      <label className="text-[11px] font-medium text-[var(--text-muted)]">
                        Trigger mode
                      </label>
                      <SegmentedControl
                        fullWidth
                        variant="primary"
                        value={mode}
                        onChange={(v) => updateNodeData(selectedNode.id, { mode: v })}
                        options={[
                          { id: "manual", label: "Manual" },
                          { id: "daily", label: "Schedule" },
                          { id: "logon", label: "Sign-in" },
                        ]}
                      />
                    </div>

                    {mode === "daily" && (
                      <>
                        <div className="flex items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2">
                          <span className="text-[12px] text-[var(--text-secondary)]">
                            Run time
                          </span>
                          <input
                            type="time"
                            value={time}
                            onChange={(e) =>
                              updateNodeData(selectedNode.id, { time: e.target.value })
                            }
                            className="tabular-nums-ui rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[12px] text-[var(--text-primary)] outline-none"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <span className="text-[11px] font-medium text-[var(--text-muted)]">
                            Active days
                          </span>
                          <div className="grid grid-cols-7 gap-1">
                            {WEEKDAY_LABELS.map((lbl, idx) => {
                              const on = weekdays.includes(idx);
                              return (
                                <button
                                  key={lbl}
                                  type="button"
                                  onClick={() => toggleDay(idx)}
                                  className={cn(
                                    "btn-press h-7 rounded-md border text-[10.5px] font-medium",
                                    on
                                      ? "border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)]"
                                      : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:border-[var(--border-strong)]"
                                  )}
                                >
                                  {lbl.slice(0, 2)}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </>
                    )}

                    {/* Automatic Background Schedule */}
                    <div className="surface-card rounded-xl p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-medium text-[var(--text-primary)]">
                          Automatic schedule
                        </span>
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 text-[10.5px] font-medium",
                            schedStatus?.registered
                              ? "text-[#82be90]"
                              : "text-[var(--text-subtle)]"
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              schedStatus?.registered
                                ? "bg-[#82be90]"
                                : "bg-[var(--text-subtle)]/60"
                            )}
                          />
                          <span>
                            {schedStatus?.registered
                              ? schedStatus.state || "Active"
                              : "Not synced"}
                          </span>
                        </span>
                      </div>
                      {mode === "manual" && !schedStatus?.registered ? (
                        <p className="text-[11px] leading-relaxed text-[var(--text-subtle)]">
                          Manual routines only run when you start them. Switch to Schedule or Sign-in to arm automatic runs.
                        </p>
                      ) : (
                        <>
                          <p className="text-[11px] leading-relaxed text-[var(--text-subtle)]">
                            {mode === "manual"
                              ? "This routine still has a background schedule armed in Windows. Remove it to stay manual-only."
                              : "Sync saves your routine and registers it with Windows so it launches even when Halcyon is closed."}
                          </p>
                          <button
                            type="button"
                            disabled={syncingSched}
                            onClick={handleSyncSchedule}
                            className="btn-press flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                          >
                            <RefreshCw className={cn("h-3 w-3", syncingSched ? "animate-spin" : "")} />
                            <span>
                              {syncingSched
                                ? "Syncing..."
                                : mode === "manual"
                                ? "Remove scheduled run"
                                : "Sync schedule to Windows"}
                            </span>
                          </button>
                        </>
                      )}
                    </div>
                  </>
                );
              })()}

              {/* CONDITION INSPECTOR */}
              {selectedNode.type === "condition" && (() => {
                const condType = ((selectedNode.data.conditionType as string) ||
                  "day_of_week") as "day_of_week" | "stamina" | "bot_ready";
                const weekdays = (selectedNode.data.weekdays as number[]) || [0];
                const gameId = ((selectedNode.data.gameId as string) ||
                  "GenshinImpact") as GameId;
                const operator = (selectedNode.data.operator as string) || "gte";
                const threshold = Number(selectedNode.data.threshold ?? 160);

                const toggleDay = (d: number) => {
                  const next = weekdays.includes(d)
                    ? weekdays.filter((x) => x !== d)
                    : [...weekdays, d].sort((a, b) => a - b);
                  updateNodeData(selectedNode.id, { weekdays: next });
                };

                return (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-medium text-[var(--text-muted)]">
                        Condition type
                      </label>
                      <HalcyonSelect
                        className="sm:w-full"
                        value={condType}
                        onChange={(v) => {
                          if (v === "stamina" && !isStaminaConditionGame(gameId)) {
                            updateNodeData(selectedNode.id, {
                              conditionType: v,
                              gameId: "GenshinImpact",
                            });
                          } else {
                            updateNodeData(selectedNode.id, { conditionType: v });
                          }
                        }}
                        options={[
                          { value: "day_of_week", label: "Day of week", sublabel: "Match current local weekday" },
                          { value: "stamina", label: "Stamina / Sanity", sublabel: "Check live Resin, Power, Battery, or Sanity" },
                          { value: "bot_ready", label: "Bot installed / ready", sublabel: "Verify bot executable exists" },
                        ]}
                      />
                    </div>

                    {condType === "day_of_week" && (
                      <div className="space-y-1.5">
                        <span className="text-[11px] font-medium text-[var(--text-muted)]">
                          Match when today is
                        </span>
                        <div className="grid grid-cols-7 gap-1">
                          {WEEKDAY_LABELS.map((lbl, idx) => {
                            const on = weekdays.includes(idx);
                            return (
                              <button
                                key={lbl}
                                type="button"
                                onClick={() => toggleDay(idx)}
                                className={cn(
                                  "btn-press h-7 rounded-md border text-[10.5px] font-medium",
                                  on
                                    ? "border-[#82be90]/55 bg-[#82be90]/16 text-[#82be90]"
                                    : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)]"
                                )}
                              >
                                {lbl.slice(0, 2)}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {(condType === "stamina" || condType === "bot_ready") && (
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-medium text-[var(--text-muted)]">
                          Game
                        </label>
                        <HalcyonSelect
                          className="sm:w-full"
                          value={
                            condType === "stamina" && !isStaminaConditionGame(gameId)
                              ? ""
                              : gameId
                          }
                          placeholder="Select supported game"
                          onChange={(v) => updateNodeData(selectedNode.id, { gameId: v })}
                          options={(condType === "stamina"
                            ? AUTOMATED_GAME_LIST.filter((g) =>
                                isStaminaConditionGame(g.id)
                              )
                            : AUTOMATED_GAME_LIST
                          ).map((g) => ({
                            value: g.id,
                            label: g.name,
                            sublabel:
                              condType === "stamina"
                                ? g.id === "GenshinImpact"
                                  ? "HoYoLAB · Original Resin"
                                  : g.id === "StarRail"
                                  ? "HoYoLAB · Trailblaze Power"
                                  : g.id === "ZenlessZoneZero"
                                  ? "HoYoLAB · Battery Charge"
                                  : g.id === "Endfield"
                                  ? "SKPort · Sanity"
                                  : g.id === "Arknights"
                                  ? "Yostar Passport · Sanity"
                                  : undefined
                                : g.botName,
                          }))}
                        />
                        {condType === "stamina" && !isStaminaConditionGame(gameId) && (
                          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#d6b46a]/30 bg-[#d6b46a]/10 px-2.5 py-1.5 text-[11px] text-[#d6b46a]">
                            <span>{GAMES[gameId]?.shortName ?? gameId} has no live stamina API.</span>
                            <button
                              type="button"
                              onClick={() =>
                                updateNodeData(selectedNode.id, {
                                  gameId: "GenshinImpact",
                                })
                              }
                              className="btn-press shrink-0 font-medium underline underline-offset-2 hover:text-[var(--text-primary)]"
                            >
                              Use Genshin
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {condType === "stamina" && (
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="text-[11px] text-[var(--text-muted)]">
                            Compare
                          </label>
                          <HalcyonSelect
                            className="sm:w-full"
                            value={operator}
                            onChange={(v) =>
                              updateNodeData(selectedNode.id, { operator: v })
                            }
                            options={[
                              { value: "gte", label: "≥ At least" },
                              { value: "gt", label: "> Greater" },
                              { value: "lte", label: "≤ At most" },
                              { value: "lt", label: "< Less than" },
                            ]}
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] text-[var(--text-muted)]">
                            Threshold
                          </label>
                          <input
                            type="number"
                            value={threshold}
                            onChange={(e) =>
                              updateNodeData(selectedNode.id, {
                                threshold: Number(e.target.value) || 0,
                              })
                            }
                            className="tabular-nums-ui h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
                          />
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}

              {/* GAME INSPECTOR */}
              {selectedNode.type === "game" && (() => {
                const gameId = ((selectedNode.data.gameId as string) ||
                  "GenshinImpact") as GameId;
                const meta = GAMES[gameId] ?? GAMES.GenshinImpact;
                const cleanup = ((selectedNode.data.cleanup as string) || "close") as
                  | "close"
                  | "leave_open";
                const autoUpdate = ((selectedNode.data.autoUpdate as string) ||
                  "inherit") as "inherit" | "always" | "never";
                const overrides =
                  (selectedNode.data.overrides as Record<string, unknown>) || {};

                const has = (k: string) => k in overrides;
                const overrideCount = countEffectiveOverrides(
                  gameId,
                  overrides,
                  botConfigs
                );
                const giCfg = botConfigs.GenshinImpact;
                const hsrCfg = botConfigs.StarRail;
                const zzzCfg = botConfigs.ZenlessZoneZero;
                const efCfg = botConfigs.Endfield;
                const akCfg = botConfigs.Arknights;
                const nkCfg = botConfigs.Nikke;
                const fgoCfg = botConfigs.FateGrandOrder;
                const zzzAppVal = (id: string, fallback = false) =>
                  zzzCfg?.apps.find((a) => a.app_id === id)?.enabled ?? fallback;

                const setBoolDirect = (
                  key: string,
                  configDefault: boolean,
                  nextVal: boolean
                ) => {
                  if (nextVal === configDefault) {
                    setOverrideKey(selectedNode.id, key, undefined);
                  } else {
                    setOverrideKey(selectedNode.id, key, nextVal);
                  }
                };

                const resetAllOverrides = () => {
                  updateNodeData(selectedNode.id, { overrides: {} });
                };

                return (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-[11.5px] font-medium text-[var(--text-muted)]">
                        Game
                      </label>
                      <HalcyonSelect
                        className="sm:w-full"
                        value={gameId}
                        onChange={(v) =>
                          updateNodeData(selectedNode.id, {
                            gameId: v,
                            overrides: {},
                          })
                        }
                        options={AUTOMATED_GAME_LIST.map((g) => ({
                          value: g.id,
                          label: g.name,
                          sublabel: g.botName,
                        }))}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11.5px] font-medium text-[var(--text-muted)]">
                        After step finishes
                      </label>
                      <SegmentedControl
                        fullWidth
                        variant="primary"
                        value={cleanup}
                        onChange={(v) => updateNodeData(selectedNode.id, { cleanup: v })}
                        options={[
                          { id: "close", label: "Close game" },
                          { id: "leave_open", label: "Leave open" },
                        ]}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11.5px] font-medium text-[var(--text-muted)]">
                        Auto-update game before step
                      </label>
                      <HalcyonSelect
                        className="sm:w-full"
                        value={autoUpdate}
                        onChange={(v) =>
                          updateNodeData(selectedNode.id, {
                            autoUpdate: v as "inherit" | "always" | "never",
                          })
                        }
                        options={[
                          { value: "inherit", label: "Use global setting" },
                          { value: "always", label: "Always check & update" },
                          { value: "never", label: "Skip" },
                        ]}
                      />
                    </div>

                    <div className="space-y-3 pt-1">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12px] font-medium text-[var(--text-primary)]">
                            Step settings
                          </span>
                          {overrideCount > 0 && (
                            <button
                              type="button"
                              onClick={resetAllOverrides}
                              className="btn-press text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                            >
                              Reset all
                            </button>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-subtle)]">
                          Changes here only apply to this routine — your main Config stays untouched.
                        </p>
                      </div>

                      {/* Genshin Impact (BetterGI) Direct Controls */}
                      {gameId === "GenshinImpact" && (() => {
                        const cfgDomain = giCfg?.domain_name ?? "";
                        const effectiveDomain = has("domain_name")
                          ? String(overrides.domain_name ?? "")
                          : cfgDomain;
                        const cfgParty = giCfg?.party_name ?? "";
                        const effectiveParty = has("party_name")
                          ? String(overrides.party_name ?? "")
                          : cfgParty;
                        const cfgStrategy = readCfgString(
                          giCfg,
                          "fight_strategy_name",
                          "根据队伍自动选择"
                        );
                        const effectiveStrategy = has("fight_strategy_name")
                          ? String(overrides.fight_strategy_name ?? "")
                          : cfgStrategy;

                        const cfgLeyType = readCfgString(giCfg, "leyline_type", "启示之花");
                        const effectiveLeyType = has("leyline_type")
                          ? String(overrides.leyline_type ?? cfgLeyType)
                          : cfgLeyType;
                        const cfgLeyCountry = readCfgString(giCfg, "leyline_country", "蒙德");
                        const effectiveLeyCountry = has("leyline_country")
                          ? String(overrides.leyline_country ?? cfgLeyCountry)
                          : cfgLeyCountry;
                        const cfgLeyExhaust = readCfgBool(giCfg, "leyline_resin_exhaustion", false);
                        const effectiveLeyExhaust = has("leyline_resin_exhaustion")
                          ? Boolean(overrides.leyline_resin_exhaustion)
                          : cfgLeyExhaust;
                        const cfgLeyCount = readCfgNumber(giCfg, "leyline_count", 6);
                        const effectiveLeyCount = has("leyline_count")
                          ? Number(overrides.leyline_count ?? cfgLeyCount)
                          : cfgLeyCount;
                        const cfgLeyTeam = readCfgString(giCfg, "leyline_team", "");
                        const effectiveLeyTeam = has("leyline_team")
                          ? String(overrides.leyline_team ?? "")
                          : cfgLeyTeam;

                        const cfgBossName = readCfgString(giCfg, "boss_name", "");
                        const effectiveBossName = has("boss_name")
                          ? String(overrides.boss_name ?? "")
                          : cfgBossName;
                        const cfgBossTeam = readCfgString(giCfg, "boss_team_name", "");
                        const effectiveBossTeam = has("boss_team_name")
                          ? String(overrides.boss_team_name ?? "")
                          : cfgBossTeam;
                        const cfgBossSpecCount = readCfgBool(
                          giCfg,
                          "boss_specify_run_count",
                          false
                        );
                        const effectiveBossSpecCount = has("boss_specify_run_count")
                          ? Boolean(overrides.boss_specify_run_count)
                          : cfgBossSpecCount;
                        const cfgBossCount = readCfgNumber(giCfg, "boss_run_count", 1);
                        const effectiveBossCount = has("boss_run_count")
                          ? Number(overrides.boss_run_count ?? cfgBossCount)
                          : cfgBossCount;

                        const cfgStygianNum = readCfgNumber(giCfg, "stygian_boss_num", 1);
                        const effectiveStygianNum = has("stygian_boss_num")
                          ? Number(overrides.stygian_boss_num ?? cfgStygianNum)
                          : cfgStygianNum;
                        const cfgStygianTeam = readCfgString(
                          giCfg,
                          "stygian_fight_team_name",
                          ""
                        );
                        const effectiveStygianTeam = has("stygian_fight_team_name")
                          ? String(overrides.stygian_fight_team_name ?? "")
                          : cfgStygianTeam;

                        const cfgGuide = giCfg?.training_guide_calc_runs ?? true;
                        const cfgDaily = giCfg?.auto_claim_daily_rewards ?? true;
                        const cfgExp = giCfg?.auto_re_explore ?? true;
                        const cfgResin = giCfg?.specify_resin_use ?? false;

                        const odCustomKeys = GENSHIN_OD_TASKS.filter((t) => has(t.key));
                        const domainSectionCustom = [
                          "domain_name",
                          "party_name",
                          "fight_strategy_name",
                        ].filter((k) => has(k)).length;
                        const leylineSectionCustom = [
                          "leyline_type",
                          "leyline_country",
                          "leyline_resin_exhaustion",
                          "leyline_count",
                          "leyline_team",
                        ].filter((k) => has(k)).length;
                        const bossSectionCustom = [
                          "boss_name",
                          "boss_team_name",
                          "boss_specify_run_count",
                          "boss_run_count",
                        ].filter((k) => has(k)).length;
                        const stygianSectionCustom = [
                          "stygian_boss_num",
                          "stygian_fight_team_name",
                        ].filter((k) => has(k)).length;
                        const dailySectionCustom = [
                          "training_guide_calc_runs",
                          "auto_claim_daily_rewards",
                          "auto_re_explore",
                          "specify_resin_use",
                        ].filter((k) => has(k)).length;

                        const leylineTaskOn = has("od_auto_leyline")
                          ? Boolean(overrides.od_auto_leyline)
                          : lookupGenshinOdDefault(giCfg, "自动地脉花", false);
                        const bossTaskOn = has("od_auto_boss")
                          ? Boolean(overrides.od_auto_boss)
                          : lookupGenshinOdDefault(giCfg, "自动首领讨伐", false);
                        const stygianTaskOn = has("od_auto_stygian")
                          ? Boolean(overrides.od_auto_stygian)
                          : lookupGenshinOdDefault(giCfg, "自动幽境危战", false);

                        const resetOdTasks = () => {
                          const next = { ...overrides };
                          for (const t of GENSHIN_OD_TASKS) delete next[t.key];
                          updateNodeData(selectedNode.id, { overrides: next });
                        };

                        return (
                          <div className="space-y-2.5">
                            {/* Compact One-Dragon Task Override Pills */}
                            <div className="surface-card rounded-xl p-2.5 space-y-2">
                              <CustomBadgeRow
                                label="One-Dragon tasks"
                                isCustom={odCustomKeys.length > 0}
                                accent={meta.accent}
                                onReset={resetOdTasks}
                              />
                              <div className="grid grid-cols-2 gap-1.5">
                                {GENSHIN_OD_TASKS.map((t) => {
                                  const cfgOn = lookupGenshinOdDefault(
                                    giCfg,
                                    t.taskType,
                                    t.defaultEnabled
                                  );
                                  const isOv = has(t.key);
                                  const checked = isOv
                                    ? Boolean(overrides[t.key])
                                    : cfgOn;
                                  return (
                                    <button
                                      key={t.key}
                                      type="button"
                                      aria-pressed={checked}
                                      onClick={() =>
                                        setBoolDirect(t.key, cfgOn, !checked)
                                      }
                                      style={
                                        isOv && checked
                                          ? {
                                              borderColor: `${meta.accent}66`,
                                              backgroundColor: `${meta.accent}18`,
                                              color: meta.accent,
                                            }
                                          : undefined
                                      }
                                      className={cn(
                                        "btn-press flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1.5 text-left text-[11px] font-medium transition-colors",
                                        isOv && !checked
                                          ? "border-[#eba5ad]/35 bg-[#eba5ad]/10 text-[#eba5ad]"
                                          : !isOv && checked
                                          ? "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                                          : !isOv && !checked
                                          ? "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-subtle)] hover:border-[var(--border-strong)] hover:text-[var(--text-secondary)]"
                                          : ""
                                      )}
                                    >
                                      <span className="truncate">{t.label}</span>
                                      <span
                                        aria-hidden="true"
                                        style={
                                          isOv && checked
                                            ? { backgroundColor: meta.accent }
                                            : undefined
                                        }
                                        className={cn(
                                          "h-1.5 w-1.5 shrink-0 rounded-full",
                                          isOv && !checked
                                            ? "bg-[#eba5ad]"
                                            : !isOv && checked
                                            ? "bg-[#82be90]"
                                            : !isOv && !checked
                                            ? "bg-[var(--text-subtle)]/40"
                                            : ""
                                        )}
                                      />
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            {/* Domain & Combat */}
                            <InspectorSection
                              title="Domain & Combat"
                              customCount={domainSectionCustom}
                              accent={meta.accent}
                              defaultOpen
                            >
                              <div className="space-y-1.5">
                                <CustomBadgeRow
                                  label="Target domain"
                                  isCustom={has("domain_name")}
                                  accent={meta.accent}
                                  onReset={() =>
                                    setOverrideKey(selectedNode.id, "domain_name", undefined)
                                  }
                                />
                                <DomainPickerField
                                  className="sm:w-full"
                                  value={effectiveDomain}
                                  accent={meta.accent}
                                  title="Choose Genshin Domain"
                                  options={GENSHIN_DOMAINS}
                                  onChange={(v) =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "domain_name",
                                      v === cfgDomain ? undefined : v
                                    )
                                  }
                                />
                              </div>
                              <DirectTextField
                                label="Party name"
                                value={effectiveParty}
                                placeholder="Use BetterGI default party"
                                isCustom={has("party_name")}
                                accent={meta.accent}
                                onChange={(v) =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "party_name",
                                    v === cfgParty ? undefined : v
                                  )
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "party_name", undefined)
                                }
                              />
                              <DirectTextField
                                label="Combat rotation strategy"
                                value={effectiveStrategy}
                                placeholder="根据队伍自动选择"
                                isCustom={has("fight_strategy_name")}
                                accent={meta.accent}
                                onChange={(v) =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "fight_strategy_name",
                                    v === cfgStrategy ? undefined : v
                                  )
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "fight_strategy_name",
                                    undefined
                                  )
                                }
                              />
                            </InspectorSection>

                            {/* Ley Line Blossom */}
                            <InspectorSection
                              title="Ley Line Blossom"
                              customCount={leylineSectionCustom}
                              accent={meta.accent}
                              defaultOpen={leylineTaskOn}
                            >
                              <div className="space-y-1.5">
                                <CustomBadgeRow
                                  label="Blossom type"
                                  isCustom={has("leyline_type")}
                                  accent={meta.accent}
                                  onReset={() =>
                                    setOverrideKey(selectedNode.id, "leyline_type", undefined)
                                  }
                                />
                                <HalcyonSelect
                                  className="sm:w-full"
                                  value={effectiveLeyType}
                                  options={GENSHIN_LEYLINE_TYPES}
                                  onChange={(v) =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "leyline_type",
                                      v === cfgLeyType ? undefined : v
                                    )
                                  }
                                />
                              </div>
                              <div className="space-y-1.5">
                                <CustomBadgeRow
                                  label="Region"
                                  isCustom={has("leyline_country")}
                                  accent={meta.accent}
                                  onReset={() =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "leyline_country",
                                      undefined
                                    )
                                  }
                                />
                                <HalcyonSelect
                                  className="sm:w-full"
                                  value={effectiveLeyCountry}
                                  options={GENSHIN_NATIONS}
                                  onChange={(v) =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "leyline_country",
                                      v === cfgLeyCountry ? undefined : v
                                    )
                                  }
                                />
                              </div>
                              <div className="-mx-3 border-y border-[var(--border-subtle)]">
                                <DirectToggleRow
                                  label="Run until Resin depleted"
                                  checked={effectiveLeyExhaust}
                                  isCustom={has("leyline_resin_exhaustion")}
                                  accent={meta.accent}
                                  onChange={(next) =>
                                    setBoolDirect(
                                      "leyline_resin_exhaustion",
                                      cfgLeyExhaust,
                                      next
                                    )
                                  }
                                  onReset={() =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "leyline_resin_exhaustion",
                                      undefined
                                    )
                                  }
                                />
                              </div>
                              {(!effectiveLeyExhaust || has("leyline_count")) && (
                                <DirectNumberField
                                  label="Run count"
                                  value={effectiveLeyCount}
                                  min={1}
                                  max={30}
                                  isCustom={has("leyline_count")}
                                  accent={meta.accent}
                                  onChange={(n) =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "leyline_count",
                                      n === cfgLeyCount ? undefined : n
                                    )
                                  }
                                  onReset={() =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "leyline_count",
                                      undefined
                                    )
                                  }
                                />
                              )}
                              <DirectTextField
                                label="Ley Line team"
                                value={effectiveLeyTeam}
                                placeholder="Use default party"
                                isCustom={has("leyline_team")}
                                accent={meta.accent}
                                onChange={(v) =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "leyline_team",
                                    v === cfgLeyTeam ? undefined : v
                                  )
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "leyline_team", undefined)
                                }
                              />
                            </InspectorSection>

                            {/* World Boss Hunt */}
                            <InspectorSection
                              title="World Boss Hunt"
                              customCount={bossSectionCustom}
                              accent={meta.accent}
                              defaultOpen={bossTaskOn}
                            >
                              <div className="space-y-1.5">
                                <CustomBadgeRow
                                  label="Target boss"
                                  isCustom={has("boss_name")}
                                  accent={meta.accent}
                                  onReset={() =>
                                    setOverrideKey(selectedNode.id, "boss_name", undefined)
                                  }
                                />
                                <HalcyonSelect
                                  className="sm:w-full"
                                  searchable
                                  placeholder="Choose world boss"
                                  value={effectiveBossName}
                                  options={GENSHIN_WORLD_BOSSES}
                                  onChange={(v) =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "boss_name",
                                      v === cfgBossName ? undefined : v
                                    )
                                  }
                                />
                              </div>
                              <DirectTextField
                                label="Boss party"
                                value={effectiveBossTeam}
                                placeholder="Use default party"
                                isCustom={has("boss_team_name")}
                                accent={meta.accent}
                                onChange={(v) =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "boss_team_name",
                                    v === cfgBossTeam ? undefined : v
                                  )
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "boss_team_name",
                                    undefined
                                  )
                                }
                              />
                              <div className="-mx-3 border-y border-[var(--border-subtle)]">
                                <DirectToggleRow
                                  label="Limit boss run count"
                                  checked={effectiveBossSpecCount}
                                  isCustom={has("boss_specify_run_count")}
                                  accent={meta.accent}
                                  onChange={(next) =>
                                    setBoolDirect(
                                      "boss_specify_run_count",
                                      cfgBossSpecCount,
                                      next
                                    )
                                  }
                                  onReset={() =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "boss_specify_run_count",
                                      undefined
                                    )
                                  }
                                />
                              </div>
                              {(effectiveBossSpecCount || has("boss_run_count")) && (
                                <DirectNumberField
                                  label="Boss runs"
                                  value={effectiveBossCount}
                                  min={1}
                                  max={20}
                                  isCustom={has("boss_run_count")}
                                  accent={meta.accent}
                                  onChange={(n) =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "boss_run_count",
                                      n === cfgBossCount ? undefined : n
                                    )
                                  }
                                  onReset={() =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "boss_run_count",
                                      undefined
                                    )
                                  }
                                />
                              )}
                            </InspectorSection>

                            {/* Stygian Onslaught */}
                            <InspectorSection
                              title="Stygian Onslaught"
                              customCount={stygianSectionCustom}
                              accent={meta.accent}
                              defaultOpen={stygianTaskOn}
                            >
                              <div className="space-y-1.5">
                                <CustomBadgeRow
                                  label="Battlefield"
                                  isCustom={has("stygian_boss_num")}
                                  accent={meta.accent}
                                  onReset={() =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "stygian_boss_num",
                                      undefined
                                    )
                                  }
                                />
                                <HalcyonSelect
                                  className="sm:w-full"
                                  value={String(effectiveStygianNum)}
                                  options={GENSHIN_STYGIAN_BATTLEFIELDS}
                                  onChange={(v) => {
                                    const num = Number.parseInt(v, 10) || 1;
                                    setOverrideKey(
                                      selectedNode.id,
                                      "stygian_boss_num",
                                      num === cfgStygianNum ? undefined : num
                                    );
                                  }}
                                />
                              </div>
                              <DirectTextField
                                label="Stygian party"
                                value={effectiveStygianTeam}
                                placeholder="Use default party"
                                isCustom={has("stygian_fight_team_name")}
                                accent={meta.accent}
                                onChange={(v) =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "stygian_fight_team_name",
                                    v === cfgStygianTeam ? undefined : v
                                  )
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "stygian_fight_team_name",
                                    undefined
                                  )
                                }
                              />
                            </InspectorSection>

                            {/* Dailies & Resin */}
                            <InspectorSection
                              title="Dailies & Resin"
                              customCount={dailySectionCustom}
                              accent={meta.accent}
                              divided
                            >
                              <DirectToggleRow
                                label="Training Guide auto-runs"
                                checked={
                                  has("training_guide_calc_runs")
                                    ? Boolean(overrides.training_guide_calc_runs)
                                    : cfgGuide
                                }
                                isCustom={has("training_guide_calc_runs")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("training_guide_calc_runs", cfgGuide, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "training_guide_calc_runs",
                                    undefined
                                  )
                                }
                              />
                              <DirectToggleRow
                                label="Auto-claim daily rewards"
                                checked={
                                  has("auto_claim_daily_rewards")
                                    ? Boolean(overrides.auto_claim_daily_rewards)
                                    : cfgDaily
                                }
                                isCustom={has("auto_claim_daily_rewards")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("auto_claim_daily_rewards", cfgDaily, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "auto_claim_daily_rewards",
                                    undefined
                                  )
                                }
                              />
                              <DirectToggleRow
                                label="Auto re-dispatch expeditions"
                                checked={
                                  has("auto_re_explore")
                                    ? Boolean(overrides.auto_re_explore)
                                    : cfgExp
                                }
                                isCustom={has("auto_re_explore")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("auto_re_explore", cfgExp, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "auto_re_explore",
                                    undefined
                                  )
                                }
                              />
                              <DirectToggleRow
                                label="Specify custom resin usage"
                                checked={
                                  has("specify_resin_use")
                                    ? Boolean(overrides.specify_resin_use)
                                    : cfgResin
                                }
                                isCustom={has("specify_resin_use")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("specify_resin_use", cfgResin, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "specify_resin_use",
                                    undefined
                                  )
                                }
                              />
                            </InspectorSection>
                          </div>
                        );
                      })()}

                      {/* Honkai: Star Rail (March7thAssistant) Direct Controls */}
                      {gameId === "StarRail" && (() => {
                        const cfgType = hsrCfg?.instance_type || "侵蚀隧洞";
                        const cfgStage = hsrCfg?.instance_name || "";
                        const stageIsCustom =
                          has("instance_type") || has("instance_name");
                        const effectiveType = has("instance_type")
                          ? String(overrides.instance_type ?? cfgType)
                          : cfgType;
                        const effectiveStage = has("instance_name")
                          ? String(overrides.instance_name ?? "")
                          : effectiveType === cfgType
                          ? cfgStage
                          : HSR_STAGES_BY_TYPE[effectiveType]?.[0]?.value ?? "";
                        const stages = HSR_STAGES_BY_TYPE[effectiveType] ?? [];

                        const cfgPower = hsrCfg?.power_enable ?? true;
                        const cfgDaily = hsrCfg?.daily_enable ?? true;
                        const cfgRes = hsrCfg?.use_reserved_trailblaze_power ?? false;
                        const cfgFuel = hsrCfg?.use_fuel ?? false;
                        const cfgRelicClean = hsrCfg?.relic_bag_cleanup_enable ?? false;

                        const cfgDu = hsrCfg?.weekly_divergent_enable ?? false;
                        const effectiveDu = has("weekly_divergent_enable")
                          ? Boolean(overrides.weekly_divergent_enable)
                          : cfgDu;
                        const cfgDuType = readCfgString(hsrCfg, "weekly_divergent_type", "cycle");
                        const effectiveDuType = has("weekly_divergent_type")
                          ? String(overrides.weekly_divergent_type ?? cfgDuType)
                          : cfgDuType;
                        const cfgDuLevel = readCfgNumber(hsrCfg, "weekly_divergent_level", 5);
                        const effectiveDuLevel = has("weekly_divergent_level")
                          ? Number(overrides.weekly_divergent_level ?? cfgDuLevel)
                          : cfgDuLevel;

                        const cfgEow = hsrCfg?.echo_of_war_enable ?? false;
                        const effectiveEow = has("echo_of_war_enable")
                          ? Boolean(overrides.echo_of_war_enable)
                          : cfgEow;
                        const cfgEowBoss = readCfgString(
                          hsrCfg,
                          "echo_of_war_name",
                          HSR_ECHO_OF_WAR_BOSSES[0]?.value ?? ""
                        );
                        const effectiveEowBoss = has("echo_of_war_name")
                          ? String(overrides.echo_of_war_name ?? cfgEowBoss)
                          : cfgEowBoss;

                        const cfgCw = hsrCfg?.currencywars_enable ?? false;
                        const effectiveCw = has("currencywars_enable")
                          ? Boolean(overrides.currencywars_enable)
                          : cfgCw;
                        const cfgCwType = readCfgString(hsrCfg, "currencywars_type", "overclock");
                        const effectiveCwType = has("currencywars_type")
                          ? String(overrides.currencywars_type ?? cfgCwType)
                          : cfgCwType;

                        const cfgMoc = hsrCfg?.forgottenhall_enable ?? false;
                        const cfgPf = hsrCfg?.purefiction_enable ?? false;
                        const cfgAs = hsrCfg?.apocalyptic_enable ?? false;

                        const weeklyCustom = [
                          "echo_of_war_enable",
                          "echo_of_war_name",
                          "weekly_divergent_enable",
                          "weekly_divergent_type",
                          "weekly_divergent_level",
                          "currencywars_enable",
                          "currencywars_type",
                        ].filter((k) => has(k)).length;
                        const dailiesCustom = [
                          "power_enable",
                          "daily_enable",
                          "use_reserved_trailblaze_power",
                          "use_fuel",
                          "relic_bag_cleanup_enable",
                        ].filter((k) => has(k)).length;
                        const endgameCustom = [
                          "forgottenhall_enable",
                          "purefiction_enable",
                          "apocalyptic_enable",
                        ].filter((k) => has(k)).length;

                        const resetHsrStage = () => {
                          const next = { ...overrides };
                          delete next.instance_type;
                          delete next.instance_name;
                          updateNodeData(selectedNode.id, { overrides: next });
                        };

                        const setHsrStage = (nextType: string, nextStage: string) => {
                          if (nextType === cfgType && nextStage === cfgStage) {
                            resetHsrStage();
                          } else {
                            updateNodeData(selectedNode.id, {
                              overrides: {
                                ...overrides,
                                instance_type: nextType,
                                instance_name: nextStage,
                              },
                            });
                          }
                        };

                        return (
                          <div className="space-y-2.5">
                            <div className="space-y-1.5">
                              <CustomBadgeRow
                                label="Target stage"
                                isCustom={stageIsCustom}
                                accent={meta.accent}
                                onReset={resetHsrStage}
                              />
                              <div className="space-y-2">
                                <HalcyonSelect
                                  className="sm:w-full"
                                  value={effectiveType}
                                  options={HSR_INSTANCE_TYPES}
                                  onChange={(v) => {
                                    const firstStage =
                                      v === cfgType
                                        ? cfgStage
                                        : HSR_STAGES_BY_TYPE[v]?.[0]?.value ?? "";
                                    setHsrStage(v, firstStage);
                                  }}
                                />
                                {stages.length > 0 && (
                                  <DomainPickerField
                                    className="sm:w-full"
                                    value={effectiveStage}
                                    accent={meta.accent}
                                    title="Choose Star Rail Stage"
                                    options={stages}
                                    onChange={(v) => setHsrStage(effectiveType, v)}
                                  />
                                )}
                              </div>
                            </div>

                            <InspectorSection
                              title="Weekly Modes"
                              customCount={weeklyCustom}
                              accent={meta.accent}
                              defaultOpen
                              divided
                            >
                              <div>
                                <DirectToggleRow
                                  label="Echo of War (weekly)"
                                  checked={effectiveEow}
                                  isCustom={has("echo_of_war_enable")}
                                  accent={meta.accent}
                                  onChange={(next) =>
                                    setBoolDirect("echo_of_war_enable", cfgEow, next)
                                  }
                                  onReset={() =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "echo_of_war_enable",
                                      undefined
                                    )
                                  }
                                />
                                {(effectiveEow || has("echo_of_war_name")) && (
                                  <div className="px-3 pb-2.5 space-y-1.5">
                                    <CustomBadgeRow
                                      label="Echo of War boss"
                                      isCustom={has("echo_of_war_name")}
                                      accent={meta.accent}
                                      onReset={() =>
                                        setOverrideKey(
                                          selectedNode.id,
                                          "echo_of_war_name",
                                          undefined
                                        )
                                      }
                                    />
                                    <HalcyonSelect
                                      className="sm:w-full"
                                      searchable
                                      value={effectiveEowBoss}
                                      options={HSR_ECHO_OF_WAR_BOSSES}
                                      onChange={(v) =>
                                        setOverrideKey(
                                          selectedNode.id,
                                          "echo_of_war_name",
                                          v === cfgEowBoss ? undefined : v
                                        )
                                      }
                                    />
                                  </div>
                                )}
                              </div>

                              <div>
                                <DirectToggleRow
                                  label="Divergent Universe (weekly)"
                                  checked={effectiveDu}
                                  isCustom={has("weekly_divergent_enable")}
                                  accent={meta.accent}
                                  onChange={(next) =>
                                    setBoolDirect("weekly_divergent_enable", cfgDu, next)
                                  }
                                  onReset={() =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "weekly_divergent_enable",
                                      undefined
                                    )
                                  }
                                />
                                {(effectiveDu ||
                                  has("weekly_divergent_type") ||
                                  has("weekly_divergent_level")) && (
                                  <div className="px-3 pb-2.5 space-y-2">
                                    <div className="space-y-1.5">
                                      <CustomBadgeRow
                                        label="Extrapolation mode"
                                        isCustom={has("weekly_divergent_type")}
                                        accent={meta.accent}
                                        onReset={() =>
                                          setOverrideKey(
                                            selectedNode.id,
                                            "weekly_divergent_type",
                                            undefined
                                          )
                                        }
                                      />
                                      <HalcyonSelect
                                        className="sm:w-full"
                                        value={effectiveDuType}
                                        options={HSR_DIVERGENT_TYPES}
                                        onChange={(v) =>
                                          setOverrideKey(
                                            selectedNode.id,
                                            "weekly_divergent_type",
                                            v === cfgDuType ? undefined : v
                                          )
                                        }
                                      />
                                    </div>
                                    <DirectNumberField
                                      label="Difficulty level"
                                      value={effectiveDuLevel}
                                      min={0}
                                      max={8}
                                      isCustom={has("weekly_divergent_level")}
                                      accent={meta.accent}
                                      onChange={(n) =>
                                        setOverrideKey(
                                          selectedNode.id,
                                          "weekly_divergent_level",
                                          n === cfgDuLevel ? undefined : n
                                        )
                                      }
                                      onReset={() =>
                                        setOverrideKey(
                                          selectedNode.id,
                                          "weekly_divergent_level",
                                          undefined
                                        )
                                      }
                                    />
                                  </div>
                                )}
                              </div>

                              <div>
                                <DirectToggleRow
                                  label="Currency Wars"
                                  checked={effectiveCw}
                                  isCustom={has("currencywars_enable")}
                                  accent={meta.accent}
                                  onChange={(next) =>
                                    setBoolDirect("currencywars_enable", cfgCw, next)
                                  }
                                  onReset={() =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "currencywars_enable",
                                      undefined
                                    )
                                  }
                                />
                                {(effectiveCw || has("currencywars_type")) && (
                                  <div className="px-3 pb-2.5 space-y-1.5">
                                    <CustomBadgeRow
                                      label="Currency Wars mode"
                                      isCustom={has("currencywars_type")}
                                      accent={meta.accent}
                                      onReset={() =>
                                        setOverrideKey(
                                          selectedNode.id,
                                          "currencywars_type",
                                          undefined
                                        )
                                      }
                                    />
                                    <HalcyonSelect
                                      className="sm:w-full"
                                      value={effectiveCwType}
                                      options={HSR_CURRENCYWARS_TYPES}
                                      onChange={(v) =>
                                        setOverrideKey(
                                          selectedNode.id,
                                          "currencywars_type",
                                          v === cfgCwType ? undefined : v
                                        )
                                      }
                                    />
                                  </div>
                                )}
                              </div>
                            </InspectorSection>

                            <InspectorSection
                              title="Dailies & Power"
                              customCount={dailiesCustom}
                              accent={meta.accent}
                              divided
                            >
                              <DirectToggleRow
                                label="Spend Trailblaze Power"
                                checked={
                                  has("power_enable")
                                    ? Boolean(overrides.power_enable)
                                    : cfgPower
                                }
                                isCustom={has("power_enable")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("power_enable", cfgPower, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "power_enable", undefined)
                                }
                              />
                              <DirectToggleRow
                                label="Daily Training & rewards"
                                checked={
                                  has("daily_enable")
                                    ? Boolean(overrides.daily_enable)
                                    : cfgDaily
                                }
                                isCustom={has("daily_enable")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("daily_enable", cfgDaily, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "daily_enable", undefined)
                                }
                              />
                              <DirectToggleRow
                                label="Use Reserved Trailblaze Power"
                                checked={
                                  has("use_reserved_trailblaze_power")
                                    ? Boolean(overrides.use_reserved_trailblaze_power)
                                    : cfgRes
                                }
                                isCustom={has("use_reserved_trailblaze_power")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect(
                                    "use_reserved_trailblaze_power",
                                    cfgRes,
                                    next
                                  )
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "use_reserved_trailblaze_power",
                                    undefined
                                  )
                                }
                              />
                              <DirectToggleRow
                                label="Use Fuel refills"
                                checked={
                                  has("use_fuel")
                                    ? Boolean(overrides.use_fuel)
                                    : cfgFuel
                                }
                                isCustom={has("use_fuel")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("use_fuel", cfgFuel, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "use_fuel", undefined)
                                }
                              />
                              <DirectToggleRow
                                label="Relic bag cleanup"
                                checked={
                                  has("relic_bag_cleanup_enable")
                                    ? Boolean(overrides.relic_bag_cleanup_enable)
                                    : cfgRelicClean
                                }
                                isCustom={has("relic_bag_cleanup_enable")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect(
                                    "relic_bag_cleanup_enable",
                                    cfgRelicClean,
                                    next
                                  )
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "relic_bag_cleanup_enable",
                                    undefined
                                  )
                                }
                              />
                            </InspectorSection>

                            <InspectorSection
                              title="Endgame Modes"
                              customCount={endgameCustom}
                              accent={meta.accent}
                              divided
                            >
                              <DirectToggleRow
                                label="Memory of Chaos (Forgotten Hall)"
                                checked={
                                  has("forgottenhall_enable")
                                    ? Boolean(overrides.forgottenhall_enable)
                                    : cfgMoc
                                }
                                isCustom={has("forgottenhall_enable")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("forgottenhall_enable", cfgMoc, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "forgottenhall_enable",
                                    undefined
                                  )
                                }
                              />
                              <DirectToggleRow
                                label="Pure Fiction"
                                checked={
                                  has("purefiction_enable")
                                    ? Boolean(overrides.purefiction_enable)
                                    : cfgPf
                                }
                                isCustom={has("purefiction_enable")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("purefiction_enable", cfgPf, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "purefiction_enable",
                                    undefined
                                  )
                                }
                              />
                              <DirectToggleRow
                                label="Apocalyptic Shadow"
                                checked={
                                  has("apocalyptic_enable")
                                    ? Boolean(overrides.apocalyptic_enable)
                                    : cfgAs
                                }
                                isCustom={has("apocalyptic_enable")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("apocalyptic_enable", cfgAs, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "apocalyptic_enable",
                                    undefined
                                  )
                                }
                              />
                            </InspectorSection>
                          </div>
                        );
                      })()}

                      {/* ZZZ (OneDragon) Direct Controls */}
                      {gameId === "ZenlessZoneZero" && (() => {
                        const cfgCat = zzzCfg?.charge_category || "区域巡防";
                        const cfgType = zzzCfg?.charge_mission_type || "";
                        const cfgName = zzzCfg?.charge_mission_name || "";
                        const stageIsCustom =
                          has("charge_category") ||
                          has("charge_mission_type") ||
                          has("charge_mission_name");
                        const effectiveCat = has("charge_category")
                          ? String(overrides.charge_category ?? cfgCat)
                          : cfgCat;
                        const effectiveType = has("charge_mission_type")
                          ? String(overrides.charge_mission_type ?? "")
                          : effectiveCat === cfgCat
                          ? cfgType
                          : "";
                        const effectiveName = has("charge_mission_name")
                          ? String(overrides.charge_mission_name ?? "")
                          : effectiveCat === cfgCat
                          ? cfgName
                          : "";
                        const zzzStages = ZZZ_STAGES_BY_CATEGORY[effectiveCat] ?? [];
                        const zzzStageEncoded = encodeZzzStageValue(
                          effectiveCat,
                          effectiveType,
                          effectiveName
                        );

                        const cfgHz =
                          zzzAppVal("hollow_zero", false) ||
                          zzzAppVal("lost_void", false);
                        const effectiveHz = has("hollow_zero")
                          ? Boolean(overrides.hollow_zero)
                          : cfgHz;
                        const cfgLvTask = readCfgString(
                          zzzCfg,
                          "lost_void_extra_task",
                          "完成悬赏委托"
                        );
                        const effectiveLvTask = has("lost_void_extra_task")
                          ? String(overrides.lost_void_extra_task ?? cfgLvTask)
                          : cfgLvTask;

                        const cfgNh = zzzAppVal("notorious_hunt", false);
                        const cfgRidu = zzzAppVal("ridu_weekly", false);
                        const cfgChargePlan = zzzAppVal("charge_plan", true);
                        const cfgLoop = zzzCfg?.charge_plan_loop ?? true;
                        const cfgCoffee = zzzAppVal("coffee", true);
                        const cfgRandomPlay = zzzAppVal("random_play", true);
                        const cfgTemple = zzzAppVal("suibian_temple", false);
                        const cfgRedeem = zzzAppVal("redemption_code", false);
                        const cfgDiscDismantle = zzzAppVal("drive_disc_dismantle", false);
                        const effectiveDiscDismantle = has("drive_disc_dismantle")
                          ? Boolean(overrides.drive_disc_dismantle)
                          : cfgDiscDismantle;
                        const cfgDiscLevel = readCfgString(
                          zzzCfg,
                          "drive_disc_dismantle_level",
                          "A及以下"
                        );
                        const effectiveDiscLevel = has("drive_disc_dismantle_level")
                          ? String(overrides.drive_disc_dismantle_level ?? cfgDiscLevel)
                          : cfgDiscLevel;

                        const cfgRestore = zzzCfg?.restore_charge || "不使用";
                        const effectiveRestore = has("restore_charge")
                          ? String(overrides.restore_charge ?? cfgRestore)
                          : cfgRestore;

                        const weeklyCustom = [
                          "hollow_zero",
                          "lost_void_extra_task",
                          "notorious_hunt",
                          "ridu_weekly",
                        ].filter((k) => has(k)).length;
                        const errandsCustom = [
                          "charge_plan",
                          "charge_plan_loop",
                          "coffee",
                          "random_play",
                          "suibian_temple",
                          "redemption_code",
                          "drive_disc_dismantle",
                          "drive_disc_dismantle_level",
                        ].filter((k) => has(k)).length;

                        const resetZzzStage = () => {
                          const next = { ...overrides };
                          delete next.charge_category;
                          delete next.charge_mission_type;
                          delete next.charge_mission_name;
                          updateNodeData(selectedNode.id, { overrides: next });
                        };

                        const setZzzStage = (
                          nextCat: string,
                          nextType: string,
                          nextName: string
                        ) => {
                          if (
                            nextCat === cfgCat &&
                            nextType === cfgType &&
                            nextName === cfgName
                          ) {
                            resetZzzStage();
                          } else {
                            updateNodeData(selectedNode.id, {
                              overrides: {
                                ...overrides,
                                charge_category: nextCat,
                                charge_mission_type: nextType,
                                charge_mission_name: nextName,
                              },
                            });
                          }
                        };

                        return (
                          <div className="space-y-2.5">
                            <div className="space-y-1.5">
                              <CustomBadgeRow
                                label="Target stage"
                                isCustom={stageIsCustom}
                                accent={meta.accent}
                                onReset={resetZzzStage}
                              />
                              <div className="space-y-2">
                                <HalcyonSelect
                                  className="sm:w-full"
                                  value={effectiveCat}
                                  options={ZZZ_CHARGE_CATEGORIES}
                                  onChange={(nextCat) => {
                                    if (nextCat === cfgCat) {
                                      setZzzStage(cfgCat, cfgType, cfgName);
                                      return;
                                    }
                                    const firstEncoded =
                                      ZZZ_STAGES_BY_CATEGORY[nextCat]?.[0]
                                        ?.value ?? "";
                                    const { missionType, missionName } =
                                      decodeZzzStageValue(nextCat, firstEncoded);
                                    setZzzStage(nextCat, missionType, missionName);
                                  }}
                                />
                                {zzzStages.length > 0 && (
                                  <DomainPickerField
                                    className="sm:w-full"
                                    value={zzzStageEncoded}
                                    accent={meta.accent}
                                    title="Choose ZZZ Stage"
                                    options={zzzStages}
                                    onChange={(encoded) => {
                                      const { missionType, missionName } =
                                        decodeZzzStageValue(effectiveCat, encoded);
                                      setZzzStage(effectiveCat, missionType, missionName);
                                    }}
                                  />
                                )}
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <CustomBadgeRow
                                label="Restore Battery Charge"
                                isCustom={has("restore_charge")}
                                accent={meta.accent}
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "restore_charge",
                                    undefined
                                  )
                                }
                              />
                              <HalcyonSelect
                                className="sm:w-full"
                                value={effectiveRestore}
                                options={ZZZ_RESTORE_OPTIONS}
                                onChange={(v) =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "restore_charge",
                                    v === cfgRestore ? undefined : v
                                  )
                                }
                              />
                            </div>

                            <InspectorSection
                              title="Weekly & Hollow Zero"
                              customCount={weeklyCustom}
                              accent={meta.accent}
                              defaultOpen
                              divided
                            >
                              <div>
                                <DirectToggleRow
                                  label="Hollow Zero / Lost Void"
                                  checked={effectiveHz}
                                  isCustom={has("hollow_zero")}
                                  accent={meta.accent}
                                  onChange={(next) =>
                                    setBoolDirect("hollow_zero", cfgHz, next)
                                  }
                                  onReset={() =>
                                    setOverrideKey(selectedNode.id, "hollow_zero", undefined)
                                  }
                                />
                                {(effectiveHz || has("lost_void_extra_task")) && (
                                  <div className="px-3 pb-2.5 space-y-1.5">
                                    <CustomBadgeRow
                                      label="Lost Void goal"
                                      isCustom={has("lost_void_extra_task")}
                                      accent={meta.accent}
                                      onReset={() =>
                                        setOverrideKey(
                                          selectedNode.id,
                                          "lost_void_extra_task",
                                          undefined
                                        )
                                      }
                                    />
                                    <HalcyonSelect
                                      className="sm:w-full"
                                      value={effectiveLvTask}
                                      options={ZZZ_LOST_VOID_EXTRA_TASKS}
                                      onChange={(v) =>
                                        setOverrideKey(
                                          selectedNode.id,
                                          "lost_void_extra_task",
                                          v === cfgLvTask ? undefined : v
                                        )
                                      }
                                    />
                                  </div>
                                )}
                              </div>
                              <DirectToggleRow
                                label="Notorious Hunt (weekly)"
                                checked={
                                  has("notorious_hunt")
                                    ? Boolean(overrides.notorious_hunt)
                                    : cfgNh
                                }
                                isCustom={has("notorious_hunt")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("notorious_hunt", cfgNh, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "notorious_hunt",
                                    undefined
                                  )
                                }
                              />
                              <DirectToggleRow
                                label="Ridu Weekly rewards"
                                checked={
                                  has("ridu_weekly")
                                    ? Boolean(overrides.ridu_weekly)
                                    : cfgRidu
                                }
                                isCustom={has("ridu_weekly")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("ridu_weekly", cfgRidu, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "ridu_weekly", undefined)
                                }
                              />
                            </InspectorSection>

                            <InspectorSection
                              title="Daily Errands & Discs"
                              customCount={errandsCustom}
                              accent={meta.accent}
                              divided
                            >
                              <DirectToggleRow
                                label="Battery charge farming"
                                checked={
                                  has("charge_plan")
                                    ? Boolean(overrides.charge_plan)
                                    : cfgChargePlan
                                }
                                isCustom={has("charge_plan")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("charge_plan", cfgChargePlan, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "charge_plan", undefined)
                                }
                              />
                              <DirectToggleRow
                                label="Loop charge plan"
                                checked={
                                  has("charge_plan_loop")
                                    ? Boolean(overrides.charge_plan_loop)
                                    : cfgLoop
                                }
                                isCustom={has("charge_plan_loop")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("charge_plan_loop", cfgLoop, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "charge_plan_loop",
                                    undefined
                                  )
                                }
                              />
                              <DirectToggleRow
                                label="Coffee shop (+60 Battery)"
                                checked={
                                  has("coffee")
                                    ? Boolean(overrides.coffee)
                                    : cfgCoffee
                                }
                                isCustom={has("coffee")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("coffee", cfgCoffee, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "coffee", undefined)
                                }
                              />
                              <DirectToggleRow
                                label="Video store (Random Play)"
                                checked={
                                  has("random_play")
                                    ? Boolean(overrides.random_play)
                                    : cfgRandomPlay
                                }
                                isCustom={has("random_play")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("random_play", cfgRandomPlay, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "random_play", undefined)
                                }
                              />
                              <DirectToggleRow
                                label="Suibian Temple"
                                checked={
                                  has("suibian_temple")
                                    ? Boolean(overrides.suibian_temple)
                                    : cfgTemple
                                }
                                isCustom={has("suibian_temple")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("suibian_temple", cfgTemple, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "suibian_temple",
                                    undefined
                                  )
                                }
                              />
                              <DirectToggleRow
                                label="Auto-redeem promo codes"
                                checked={
                                  has("redemption_code")
                                    ? Boolean(overrides.redemption_code)
                                    : cfgRedeem
                                }
                                isCustom={has("redemption_code")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("redemption_code", cfgRedeem, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "redemption_code",
                                    undefined
                                  )
                                }
                              />
                              <div>
                                <DirectToggleRow
                                  label="Drive Disc dismantle"
                                  checked={effectiveDiscDismantle}
                                  isCustom={has("drive_disc_dismantle")}
                                  accent={meta.accent}
                                  onChange={(next) =>
                                    setBoolDirect(
                                      "drive_disc_dismantle",
                                      cfgDiscDismantle,
                                      next
                                    )
                                  }
                                  onReset={() =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "drive_disc_dismantle",
                                      undefined
                                    )
                                  }
                                />
                                {(effectiveDiscDismantle ||
                                  has("drive_disc_dismantle_level")) && (
                                  <div className="px-3 pb-2.5 space-y-1.5">
                                    <CustomBadgeRow
                                      label="Dismantle rarity"
                                      isCustom={has("drive_disc_dismantle_level")}
                                      accent={meta.accent}
                                      onReset={() =>
                                        setOverrideKey(
                                          selectedNode.id,
                                          "drive_disc_dismantle_level",
                                          undefined
                                        )
                                      }
                                    />
                                    <HalcyonSelect
                                      className="sm:w-full"
                                      value={effectiveDiscLevel}
                                      options={ZZZ_DRIVE_DISC_DISMANTLE_LEVELS}
                                      onChange={(v) =>
                                        setOverrideKey(
                                          selectedNode.id,
                                          "drive_disc_dismantle_level",
                                          v === cfgDiscLevel ? undefined : v
                                        )
                                      }
                                    />
                                  </div>
                                )}
                              </div>
                            </InspectorSection>
                          </div>
                        );
                      })()}

                      {/* Arknights: Endfield (MaaEnd) Direct Controls */}
                      {gameId === "Endfield" && (() => {
                        const cfgPreset = efCfg?.preset || "DailyFull";
                        const effectivePreset = has("preset")
                          ? String(overrides.preset ?? cfgPreset)
                          : cfgPreset;
                        const cfgPs = efCfg?.protocol_space ?? true;
                        const effectivePs = has("protocol_space")
                          ? Boolean(overrides.protocol_space)
                          : cfgPs;
                        const cfgPsRuns = efCfg?.protocol_space_runs || "Unlimited";
                        const effectivePsRuns = has("protocol_space_runs")
                          ? String(overrides.protocol_space_runs ?? cfgPsRuns)
                          : cfgPsRuns;
                        const cfgEss = efCfg?.auto_essence ?? false;
                        const cfgDij = efCfg?.dijiang_rewards ?? true;
                        const cfgDel = efCfg?.delivery_jobs ?? true;
                        const cfgChk = efCfg?.auto_check_in ?? true;
                        const cfgFriends = efCfg?.visit_friends ?? true;
                        const cfgShop = efCfg?.credit_shopping ?? true;
                        const cfgSell = efCfg?.sell_product ?? true;
                        const cfgDailyRew = efCfg?.daily_rewards ?? true;

                        const dailyModCustom = [
                          "protocol_space",
                          "protocol_space_runs",
                          "auto_essence",
                          "dijiang_rewards",
                          "delivery_jobs",
                          "auto_check_in",
                        ].filter((k) => has(k)).length;
                        const baseModCustom = [
                          "visit_friends",
                          "credit_shopping",
                          "sell_product",
                          "daily_rewards",
                        ].filter((k) => has(k)).length;

                        return (
                          <div className="space-y-2.5">
                            <div className="space-y-1.5">
                              <CustomBadgeRow
                                label="MaaEnd preset"
                                isCustom={has("preset")}
                                accent={meta.accent}
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "preset", undefined)
                                }
                              />
                              <HalcyonSelect
                                className="sm:w-full"
                                value={effectivePreset}
                                options={ENDFIELD_PRESETS}
                                onChange={(v) =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "preset",
                                    v === cfgPreset ? undefined : v
                                  )
                                }
                              />
                            </div>

                            <InspectorSection
                              title="Daily Modules"
                              customCount={dailyModCustom}
                              accent={meta.accent}
                              defaultOpen
                              divided
                            >
                              <div>
                                <DirectToggleRow
                                  label="Protocol Space (Sanity)"
                                  checked={effectivePs}
                                  isCustom={has("protocol_space")}
                                  accent={meta.accent}
                                  onChange={(next) =>
                                    setBoolDirect("protocol_space", cfgPs, next)
                                  }
                                  onReset={() =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "protocol_space",
                                      undefined
                                    )
                                  }
                                />
                                {(effectivePs || has("protocol_space_runs")) && (
                                  <div className="px-3 pb-2.5 space-y-1.5">
                                    <CustomBadgeRow
                                      label="Protocol Space runs"
                                      isCustom={has("protocol_space_runs")}
                                      accent={meta.accent}
                                      onReset={() =>
                                        setOverrideKey(
                                          selectedNode.id,
                                          "protocol_space_runs",
                                          undefined
                                        )
                                      }
                                    />
                                    <HalcyonSelect
                                      className="sm:w-full"
                                      value={effectivePsRuns}
                                      options={ENDFIELD_PROTOCOL_RUNS}
                                      onChange={(v) =>
                                        setOverrideKey(
                                          selectedNode.id,
                                          "protocol_space_runs",
                                          v === cfgPsRuns ? undefined : v
                                        )
                                      }
                                    />
                                  </div>
                                )}
                              </div>
                              <DirectToggleRow
                                label="Auto Essence farming"
                                checked={
                                  has("auto_essence")
                                    ? Boolean(overrides.auto_essence)
                                    : cfgEss
                                }
                                isCustom={has("auto_essence")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("auto_essence", cfgEss, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "auto_essence", undefined)
                                }
                              />
                              <DirectToggleRow
                                label="Dijiang ship rewards"
                                checked={
                                  has("dijiang_rewards")
                                    ? Boolean(overrides.dijiang_rewards)
                                    : cfgDij
                                }
                                isCustom={has("dijiang_rewards")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("dijiang_rewards", cfgDij, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "dijiang_rewards",
                                    undefined
                                  )
                                }
                              />
                              <DirectToggleRow
                                label="Delivery jobs"
                                checked={
                                  has("delivery_jobs")
                                    ? Boolean(overrides.delivery_jobs)
                                    : cfgDel
                                }
                                isCustom={has("delivery_jobs")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("delivery_jobs", cfgDel, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "delivery_jobs", undefined)
                                }
                              />
                              <DirectToggleRow
                                label="SKPort daily check-in"
                                checked={
                                  has("auto_check_in")
                                    ? Boolean(overrides.auto_check_in)
                                    : cfgChk
                                }
                                isCustom={has("auto_check_in")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("auto_check_in", cfgChk, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "auto_check_in", undefined)
                                }
                              />
                            </InspectorSection>

                            <InspectorSection
                              title="Base & Commerce"
                              customCount={baseModCustom}
                              accent={meta.accent}
                              divided
                            >
                              <DirectToggleRow
                                label="Visit friends' bases"
                                checked={
                                  has("visit_friends")
                                    ? Boolean(overrides.visit_friends)
                                    : cfgFriends
                                }
                                isCustom={has("visit_friends")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("visit_friends", cfgFriends, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "visit_friends", undefined)
                                }
                              />
                              <DirectToggleRow
                                label="Credit shopping"
                                checked={
                                  has("credit_shopping")
                                    ? Boolean(overrides.credit_shopping)
                                    : cfgShop
                                }
                                isCustom={has("credit_shopping")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("credit_shopping", cfgShop, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "credit_shopping",
                                    undefined
                                  )
                                }
                              />
                              <DirectToggleRow
                                label="Sell outpost products"
                                checked={
                                  has("sell_product")
                                    ? Boolean(overrides.sell_product)
                                    : cfgSell
                                }
                                isCustom={has("sell_product")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("sell_product", cfgSell, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "sell_product", undefined)
                                }
                              />
                              <DirectToggleRow
                                label="Claim daily rewards"
                                checked={
                                  has("daily_rewards")
                                    ? Boolean(overrides.daily_rewards)
                                    : cfgDailyRew
                                }
                                isCustom={has("daily_rewards")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("daily_rewards", cfgDailyRew, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "daily_rewards", undefined)
                                }
                              />
                            </InspectorSection>
                          </div>
                        );
                      })()}

                      {/* Arknights (MAA) Direct Controls */}
                      {gameId === "Arknights" && (() => {
                        const cfgStage = akCfg?.stage || "1-7";
                        const effectiveStage = has("stage")
                          ? String(overrides.stage ?? cfgStage)
                          : cfgStage;
                        const cfgMed = akCfg?.use_medicine ?? 0;
                        const effectiveMed = has("use_medicine")
                          ? Number(overrides.use_medicine ?? cfgMed)
                          : cfgMed;
                        const cfgStone = akCfg?.use_stone ?? 0;
                        const effectiveStone = has("use_stone")
                          ? Number(overrides.use_stone ?? cfgStone)
                          : cfgStone;
                        const cfgFight = akCfg?.startup_auto_fight ?? true;
                        const cfgRecruit = akCfg?.auto_recruit ?? true;
                        const cfgInfra = akCfg?.infra_auto_shift ?? true;
                        const cfgMall = akCfg?.mall_credit_fight ?? true;
                        const cfgAward = akCfg?.award_daily ?? true;
                        const cfgRogue = akCfg?.roguelike_enable ?? false;
                        const effectiveRogue = has("roguelike_enable")
                          ? Boolean(overrides.roguelike_enable)
                          : cfgRogue;
                        const cfgTheme = akCfg?.roguelike_theme || "Sarkaz";
                        const effectiveTheme = has("roguelike_theme")
                          ? String(overrides.roguelike_theme ?? cfgTheme)
                          : cfgTheme;

                        const refillCustom = ["use_medicine", "use_stone"].filter((k) =>
                          has(k)
                        ).length;
                        const tasksCustom = [
                          "startup_auto_fight",
                          "auto_recruit",
                          "infra_auto_shift",
                          "mall_credit_fight",
                          "award_daily",
                          "roguelike_enable",
                          "roguelike_theme",
                        ].filter((k) => has(k)).length;

                        return (
                          <div className="space-y-2.5">
                            <div className="space-y-1.5">
                              <CustomBadgeRow
                                label="Farming stage"
                                isCustom={has("stage")}
                                accent={meta.accent}
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "stage", undefined)
                                }
                              />
                              <HalcyonSelect
                                className="sm:w-full"
                                value={effectiveStage}
                                options={ARKNIGHTS_STAGES}
                                onChange={(v) =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "stage",
                                    v === cfgStage ? undefined : v
                                  )
                                }
                              />
                            </div>

                            <InspectorSection
                              title="Daily & Roguelike Tasks"
                              customCount={tasksCustom}
                              accent={meta.accent}
                              defaultOpen
                              divided
                            >
                              <DirectToggleRow
                                label="Auto-fight (Sanity)"
                                checked={
                                  has("startup_auto_fight")
                                    ? Boolean(overrides.startup_auto_fight)
                                    : cfgFight
                                }
                                isCustom={has("startup_auto_fight")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("startup_auto_fight", cfgFight, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "startup_auto_fight",
                                    undefined
                                  )
                                }
                              />
                              <DirectToggleRow
                                label="Public recruitment"
                                checked={
                                  has("auto_recruit")
                                    ? Boolean(overrides.auto_recruit)
                                    : cfgRecruit
                                }
                                isCustom={has("auto_recruit")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("auto_recruit", cfgRecruit, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "auto_recruit", undefined)
                                }
                              />
                              <DirectToggleRow
                                label="RIIC base shift rotation"
                                checked={
                                  has("infra_auto_shift")
                                    ? Boolean(overrides.infra_auto_shift)
                                    : cfgInfra
                                }
                                isCustom={has("infra_auto_shift")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("infra_auto_shift", cfgInfra, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "infra_auto_shift",
                                    undefined
                                  )
                                }
                              />
                              <DirectToggleRow
                                label="Credit store & visits"
                                checked={
                                  has("mall_credit_fight")
                                    ? Boolean(overrides.mall_credit_fight)
                                    : cfgMall
                                }
                                isCustom={has("mall_credit_fight")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("mall_credit_fight", cfgMall, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "mall_credit_fight",
                                    undefined
                                  )
                                }
                              />
                              <DirectToggleRow
                                label="Claim daily & weekly missions"
                                checked={
                                  has("award_daily")
                                    ? Boolean(overrides.award_daily)
                                    : cfgAward
                                }
                                isCustom={has("award_daily")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("award_daily", cfgAward, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "award_daily", undefined)
                                }
                              />
                              <div>
                                <DirectToggleRow
                                  label="Integrated Strategies"
                                  checked={effectiveRogue}
                                  isCustom={has("roguelike_enable")}
                                  accent={meta.accent}
                                  onChange={(next) =>
                                    setBoolDirect("roguelike_enable", cfgRogue, next)
                                  }
                                  onReset={() =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "roguelike_enable",
                                      undefined
                                    )
                                  }
                                />
                                {(effectiveRogue || has("roguelike_theme")) && (
                                  <div className="px-3 pb-2.5 space-y-1.5">
                                    <CustomBadgeRow
                                      label="IS theme"
                                      isCustom={has("roguelike_theme")}
                                      accent={meta.accent}
                                      onReset={() =>
                                        setOverrideKey(
                                          selectedNode.id,
                                          "roguelike_theme",
                                          undefined
                                        )
                                      }
                                    />
                                    <HalcyonSelect
                                      className="sm:w-full"
                                      value={effectiveTheme}
                                      options={ARKNIGHTS_IS_THEMES}
                                      onChange={(v) =>
                                        setOverrideKey(
                                          selectedNode.id,
                                          "roguelike_theme",
                                          v === cfgTheme ? undefined : v
                                        )
                                      }
                                    />
                                  </div>
                                )}
                              </div>
                            </InspectorSection>

                            <InspectorSection
                              title="Sanity Refills"
                              customCount={refillCustom}
                              accent={meta.accent}
                            >
                              <DirectNumberField
                                label="Sanity Potions"
                                value={effectiveMed}
                                min={0}
                                max={99}
                                isCustom={has("use_medicine")}
                                accent={meta.accent}
                                onChange={(n) =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "use_medicine",
                                    n === cfgMed ? undefined : n
                                  )
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "use_medicine", undefined)
                                }
                              />
                              <DirectNumberField
                                label="Originite Prime"
                                value={effectiveStone}
                                min={0}
                                max={99}
                                isCustom={has("use_stone")}
                                accent={meta.accent}
                                onChange={(n) =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "use_stone",
                                    n === cfgStone ? undefined : n
                                  )
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "use_stone", undefined)
                                }
                              />
                            </InspectorSection>
                          </div>
                        );
                      })()}

                      {/* NIKKE (NKAS) Direct Controls */}
                      {gameId === "Nikke" && (() => {
                        const cfgOutpost = nkCfg?.outpost_reward ?? true;
                        const cfgDispatch = nkCfg?.outpost_dispatch ?? true;
                        const cfgShopGen = nkCfg?.shop_general ?? true;
                        const cfgShopArena = nkCfg?.shop_arena ?? true;
                        const cfgSim = nkCfg?.simulation_room ?? true;
                        const effectiveSim = has("simulation_room")
                          ? Boolean(overrides.simulation_room)
                          : cfgSim;
                        const cfgSimDiff = readCfgString(
                          nkCfg,
                          "sim_room_difficulty",
                          "Level_1"
                        );
                        const effectiveSimDiff = has("sim_room_difficulty")
                          ? String(overrides.sim_room_difficulty ?? cfgSimDiff)
                          : cfgSimDiff;
                        const cfgInter = nkCfg?.interception ?? true;
                        const effectiveInter = has("interception")
                          ? Boolean(overrides.interception)
                          : cfgInter;
                        const cfgInterBoss = readCfgString(
                          nkCfg,
                          "interception_boss",
                          "Kraken"
                        );
                        const effectiveInterBoss = has("interception_boss")
                          ? String(overrides.interception_boss ?? cfgInterBoss)
                          : cfgInterBoss;
                        const cfgTower = nkCfg?.tribe_tower ?? true;
                        const cfgArena = nkCfg?.rookie_arena ?? true;
                        const cfgAdvise = nkCfg?.advise ?? true;
                        const cfgDaily = nkCfg?.daily_missions ?? true;

                        const combatCustom = [
                          "interception",
                          "interception_boss",
                          "simulation_room",
                          "sim_room_difficulty",
                          "tribe_tower",
                          "rookie_arena",
                        ].filter((k) => has(k)).length;
                        const outpostCustom = [
                          "outpost_reward",
                          "outpost_dispatch",
                          "advise",
                          "shop_general",
                          "shop_arena",
                          "daily_missions",
                        ].filter((k) => has(k)).length;

                        return (
                          <div className="space-y-2.5">
                            <InspectorSection
                              title="Combat Targets"
                              customCount={combatCustom}
                              accent={meta.accent}
                              defaultOpen
                              divided
                            >
                              <div>
                                <DirectToggleRow
                                  label="Interception"
                                  checked={effectiveInter}
                                  isCustom={has("interception")}
                                  accent={meta.accent}
                                  onChange={(next) =>
                                    setBoolDirect("interception", cfgInter, next)
                                  }
                                  onReset={() =>
                                    setOverrideKey(selectedNode.id, "interception", undefined)
                                  }
                                />
                                {(effectiveInter || has("interception_boss")) && (
                                  <div className="px-3 pb-2.5 space-y-1.5">
                                    <CustomBadgeRow
                                      label="Interception boss"
                                      isCustom={has("interception_boss")}
                                      accent={meta.accent}
                                      onReset={() =>
                                        setOverrideKey(
                                          selectedNode.id,
                                          "interception_boss",
                                          undefined
                                        )
                                      }
                                    />
                                    <HalcyonSelect
                                      className="sm:w-full"
                                      value={effectiveInterBoss}
                                      options={NKAS_INTERCEPTION_BOSSES}
                                      onChange={(v) =>
                                        setOverrideKey(
                                          selectedNode.id,
                                          "interception_boss",
                                          v === cfgInterBoss ? undefined : v
                                        )
                                      }
                                    />
                                  </div>
                                )}
                              </div>
                              <div>
                                <DirectToggleRow
                                  label="Simulation Room"
                                  checked={effectiveSim}
                                  isCustom={has("simulation_room")}
                                  accent={meta.accent}
                                  onChange={(next) =>
                                    setBoolDirect("simulation_room", cfgSim, next)
                                  }
                                  onReset={() =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "simulation_room",
                                      undefined
                                    )
                                  }
                                />
                                {(effectiveSim || has("sim_room_difficulty")) && (
                                  <div className="px-3 pb-2.5 space-y-1.5">
                                    <CustomBadgeRow
                                      label="Sim Room difficulty"
                                      isCustom={has("sim_room_difficulty")}
                                      accent={meta.accent}
                                      onReset={() =>
                                        setOverrideKey(
                                          selectedNode.id,
                                          "sim_room_difficulty",
                                          undefined
                                        )
                                      }
                                    />
                                    <HalcyonSelect
                                      className="sm:w-full"
                                      value={effectiveSimDiff}
                                      options={NKAS_SIM_ROOM_DIFFICULTIES}
                                      onChange={(v) =>
                                        setOverrideKey(
                                          selectedNode.id,
                                          "sim_room_difficulty",
                                          v === cfgSimDiff ? undefined : v
                                        )
                                      }
                                    />
                                  </div>
                                )}
                              </div>
                              <DirectToggleRow
                                label="Tribe Tower"
                                checked={
                                  has("tribe_tower")
                                    ? Boolean(overrides.tribe_tower)
                                    : cfgTower
                                }
                                isCustom={has("tribe_tower")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("tribe_tower", cfgTower, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "tribe_tower", undefined)
                                }
                              />
                              <DirectToggleRow
                                label="Rookie Arena"
                                checked={
                                  has("rookie_arena")
                                    ? Boolean(overrides.rookie_arena)
                                    : cfgArena
                                }
                                isCustom={has("rookie_arena")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("rookie_arena", cfgArena, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "rookie_arena", undefined)
                                }
                              />
                            </InspectorSection>

                            <InspectorSection
                              title="Outpost, Shops & Dailies"
                              customCount={outpostCustom}
                              accent={meta.accent}
                              divided
                            >
                              <DirectToggleRow
                                label="Outpost Defense & Wipe Out"
                                checked={
                                  has("outpost_reward")
                                    ? Boolean(overrides.outpost_reward)
                                    : cfgOutpost
                                }
                                isCustom={has("outpost_reward")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("outpost_reward", cfgOutpost, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "outpost_reward",
                                    undefined
                                  )
                                }
                              />
                              <DirectToggleRow
                                label="Outpost Bulletin dispatch"
                                checked={
                                  has("outpost_dispatch")
                                    ? Boolean(overrides.outpost_dispatch)
                                    : cfgDispatch
                                }
                                isCustom={has("outpost_dispatch")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("outpost_dispatch", cfgDispatch, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "outpost_dispatch",
                                    undefined
                                  )
                                }
                              />
                              <DirectToggleRow
                                label="Nikke Advise"
                                checked={
                                  has("advise")
                                    ? Boolean(overrides.advise)
                                    : cfgAdvise
                                }
                                isCustom={has("advise")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("advise", cfgAdvise, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "advise", undefined)
                                }
                              />
                              <DirectToggleRow
                                label="General Shop"
                                checked={
                                  has("shop_general")
                                    ? Boolean(overrides.shop_general)
                                    : cfgShopGen
                                }
                                isCustom={has("shop_general")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("shop_general", cfgShopGen, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "shop_general", undefined)
                                }
                              />
                              <DirectToggleRow
                                label="Arena Shop"
                                checked={
                                  has("shop_arena")
                                    ? Boolean(overrides.shop_arena)
                                    : cfgShopArena
                                }
                                isCustom={has("shop_arena")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("shop_arena", cfgShopArena, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "shop_arena", undefined)
                                }
                              />
                              <DirectToggleRow
                                label="Claim daily missions"
                                checked={
                                  has("daily_missions")
                                    ? Boolean(overrides.daily_missions)
                                    : cfgDaily
                                }
                                isCustom={has("daily_missions")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("daily_missions", cfgDaily, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "daily_missions",
                                    undefined
                                  )
                                }
                              />
                            </InspectorSection>
                          </div>
                        );
                      })()}

                      {/* Fate/Grand Order (MaaFgo) Direct Controls */}
                      {gameId === "FateGrandOrder" && (() => {
                        const cfgPreset = fgoCfg?.preset || "DailyFull";
                        const { preset: effectivePreset } = resolveFgoPreset(
                          overrides,
                          fgoCfg
                        );
                        const presetSelector = (
                          <div className="space-y-1.5">
                            <CustomBadgeRow
                              label="MaaFgo preset"
                              isCustom={has("preset")}
                              accent={meta.accent}
                              onReset={() =>
                                setOverrideKey(selectedNode.id, "preset", undefined)
                              }
                            />
                            <HalcyonSelect
                              className="sm:w-full"
                              value={effectivePreset}
                              options={FGO_PRESETS}
                              onChange={(v) =>
                                setOverrideKey(
                                  selectedNode.id,
                                  "preset",
                                  v === cfgPreset ? undefined : v
                                )
                              }
                            />
                          </div>
                        );
                        if (effectivePreset === "EventShopExchange") {
                          return (
                            <div className="space-y-2.5">
                              {presetSelector}
                              <div className="rounded-lg border border-[#d6b46a]/30 bg-[#d6b46a]/10 px-2.5 py-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                                {FGO_EVENT_SHOP_NOTICE}
                              </div>
                            </div>
                          );
                        }
                        const cfgGate = fgoCfg?.chaldea_gate_type || "Ember";
                        const effectiveGate = has("chaldea_gate_type")
                          ? String(overrides.chaldea_gate_type ?? cfgGate)
                          : cfgGate;
                        const cfgEventEntry = fgoCfg?.event_entry_index || "1";
                        const effectiveEventEntry = has("event_entry_index")
                          ? String(overrides.event_entry_index ?? cfgEventEntry)
                          : cfgEventEntry;
                        const cfgPlan = fgoCfg?.battle_plan || "";
                        const effectivePlan = has("battle_plan")
                          ? String(overrides.battle_plan ?? "")
                          : cfgPlan;
                        const cfgRuns = fgoCfg?.run_count || "Unlimited";
                        const effectiveRuns = has("run_count")
                          ? String(overrides.run_count ?? cfgRuns)
                          : cfgRuns;
                        const cfgApple = fgoCfg?.apple_refill || "None";
                        const effectiveApple = has("apple_refill")
                          ? String(overrides.apple_refill ?? cfgApple)
                          : cfgApple;
                        const cfgAppleFallback = fgoCfg?.apple_refill_fallback ?? false;
                        const effectiveAppleFallback = has("apple_refill_fallback")
                          ? Boolean(overrides.apple_refill_fallback)
                          : cfgAppleFallback;
                        const cfgSupport = fgoCfg?.support_mode || "first";
                        const effectiveSupport = has("support_mode")
                          ? String(overrides.support_mode ?? cfgSupport)
                          : cfgSupport;
                        const cfgBattle = fgoCfg?.daily_battle ?? true;
                        const cfgApples = fgoCfg?.craft_blue_apples ?? true;
                        const cfgFp = fgoCfg?.free_fp_summon ?? true;
                        const cfgBox = fgoCfg?.claim_present_box ?? false;
                        const cfgMaxBond = fgoCfg?.stop_at_max_bond ?? true;

                        const planOptions = [
                          {
                            value: "",
                            label: "None (Auto-cards)",
                            sublabel: "Use native card strategy without a fixed turn script",
                          },
                          ...fgoBattlePlans.map((p) => ({
                            value: p.file_name,
                            label: p.name,
                            sublabel: `${p.turns}T · ${p.skills} skills · ${p.noble_phantasms} NP`,
                          })),
                        ];
                        if (
                          effectivePlan &&
                          !planOptions.some((o) => o.value === effectivePlan)
                        ) {
                          planOptions.push({
                            value: effectivePlan,
                            label: effectivePlan.replace(/\.json$/i, ""),
                            sublabel: "Saved Battle Plan",
                          });
                        }

                        const battleCfgCustom = [
                          "battle_plan",
                          "run_count",
                          "apple_refill",
                          "apple_refill_fallback",
                          "support_mode",
                        ].filter((k) => has(k)).length;
                        const tasksCustom = [
                          "daily_battle",
                          "craft_blue_apples",
                          "free_fp_summon",
                          "claim_present_box",
                          "stop_at_max_bond",
                        ].filter((k) => has(k)).length;

                        return (
                          <div className="space-y-2.5">
                            {presetSelector}

                            <div className="space-y-1.5">
                              <CustomBadgeRow
                                label="Chaldea Gate target"
                                isCustom={has("chaldea_gate_type")}
                                accent={meta.accent}
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "chaldea_gate_type",
                                    undefined
                                  )
                                }
                              />
                              <HalcyonSelect
                                className="sm:w-full"
                                value={effectiveGate}
                                options={FGO_CHALDEA_GATE_TYPES}
                                onChange={(v) =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "chaldea_gate_type",
                                    v === cfgGate ? undefined : v
                                  )
                                }
                              />
                            </div>

                            {effectivePreset === "EventFarming" && (
                              <div className="space-y-1.5">
                                <CustomBadgeRow
                                  label="Home screen event banner position"
                                  isCustom={has("event_entry_index")}
                                  accent={meta.accent}
                                  onReset={() =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "event_entry_index",
                                      undefined
                                    )
                                  }
                                />
                                <HalcyonSelect
                                  className="sm:w-full"
                                  value={effectiveEventEntry}
                                  options={FGO_EVENT_ENTRY_INDICES}
                                  onChange={(v) =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "event_entry_index",
                                      v === cfgEventEntry ? undefined : v
                                    )
                                  }
                                />
                              </div>
                            )}

                            <InspectorSection
                              title="Battle & Refills"
                              customCount={battleCfgCustom}
                              accent={meta.accent}
                              defaultOpen
                            >
                              <div className="space-y-1.5">
                                <CustomBadgeRow
                                  label="Battle plan"
                                  isCustom={has("battle_plan")}
                                  accent={meta.accent}
                                  onReset={() =>
                                    setOverrideKey(selectedNode.id, "battle_plan", undefined)
                                  }
                                />
                                <HalcyonSelect
                                  className="sm:w-full"
                                  value={effectivePlan}
                                  options={planOptions}
                                  onChange={(v) =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "battle_plan",
                                      v === cfgPlan ? undefined : v
                                    )
                                  }
                                />
                              </div>
                              <div className="space-y-1.5">
                                <CustomBadgeRow
                                  label="Run count"
                                  isCustom={has("run_count")}
                                  accent={meta.accent}
                                  onReset={() =>
                                    setOverrideKey(selectedNode.id, "run_count", undefined)
                                  }
                                />
                                <HalcyonSelect
                                  className="sm:w-full"
                                  value={effectiveRuns}
                                  options={FGO_RUN_COUNTS}
                                  onChange={(v) =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "run_count",
                                      v === cfgRuns ? undefined : v
                                    )
                                  }
                                />
                              </div>
                              <div className="space-y-1.5">
                                <CustomBadgeRow
                                  label="AP apple refill"
                                  isCustom={has("apple_refill")}
                                  accent={meta.accent}
                                  onReset={() =>
                                    setOverrideKey(selectedNode.id, "apple_refill", undefined)
                                  }
                                />
                                <HalcyonSelect
                                  className="sm:w-full"
                                  value={effectiveApple}
                                  options={FGO_APPLE_REFILLS}
                                  onChange={(v) =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "apple_refill",
                                      v === cfgApple ? undefined : v
                                    )
                                  }
                                />
                              </div>
                              {effectiveApple !== "None" && effectiveApple !== "Custom" && (
                                <div className="-mx-3 border-y border-[var(--border-subtle)]">
                                  <DirectToggleRow
                                    label="Fallback to other apples when empty"
                                    checked={effectiveAppleFallback}
                                    isCustom={has("apple_refill_fallback")}
                                    accent={meta.accent}
                                    onChange={(next) =>
                                      setBoolDirect(
                                        "apple_refill_fallback",
                                        cfgAppleFallback,
                                        next
                                      )
                                    }
                                    onReset={() =>
                                      setOverrideKey(
                                        selectedNode.id,
                                        "apple_refill_fallback",
                                        undefined
                                      )
                                    }
                                  />
                                </div>
                              )}
                              <div className="space-y-1.5">
                                <CustomBadgeRow
                                  label="Support selection"
                                  isCustom={has("support_mode")}
                                  accent={meta.accent}
                                  onReset={() =>
                                    setOverrideKey(selectedNode.id, "support_mode", undefined)
                                  }
                                />
                                <HalcyonSelect
                                  className="sm:w-full"
                                  value={effectiveSupport}
                                  options={FGO_SUPPORT_MODES}
                                  onChange={(v) =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "support_mode",
                                      v === cfgSupport ? undefined : v
                                    )
                                  }
                                />
                              </div>
                            </InspectorSection>

                            <InspectorSection
                              title="Tasks & Safety"
                              customCount={tasksCustom}
                              accent={meta.accent}
                              divided
                            >
                              <DirectToggleRow
                                label="Daily battle / quest farming"
                                checked={
                                  has("daily_battle")
                                    ? Boolean(overrides.daily_battle)
                                    : cfgBattle
                                }
                                isCustom={has("daily_battle")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("daily_battle", cfgBattle, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "daily_battle", undefined)
                                }
                              />
                              <DirectToggleRow
                                label="Craft Cobalt Fruit (Blue Apples)"
                                checked={
                                  has("craft_blue_apples")
                                    ? Boolean(overrides.craft_blue_apples)
                                    : cfgApples
                                }
                                isCustom={has("craft_blue_apples")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("craft_blue_apples", cfgApples, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "craft_blue_apples",
                                    undefined
                                  )
                                }
                              />
                              <DirectToggleRow
                                label="Daily free FP 10-pull"
                                checked={
                                  has("free_fp_summon")
                                    ? Boolean(overrides.free_fp_summon)
                                    : cfgFp
                                }
                                isCustom={has("free_fp_summon")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("free_fp_summon", cfgFp, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "free_fp_summon", undefined)
                                }
                              />
                              <DirectToggleRow
                                label="Organize Present Box"
                                checked={
                                  has("claim_present_box")
                                    ? Boolean(overrides.claim_present_box)
                                    : cfgBox
                                }
                                isCustom={has("claim_present_box")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("claim_present_box", cfgBox, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "claim_present_box",
                                    undefined
                                  )
                                }
                              />
                              <DirectToggleRow
                                label="Stop at max Servant bond"
                                checked={
                                  has("stop_at_max_bond")
                                    ? Boolean(overrides.stop_at_max_bond)
                                    : cfgMaxBond
                                }
                                isCustom={has("stop_at_max_bond")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("stop_at_max_bond", cfgMaxBond, next)
                                }
                                onReset={() =>
                                  setOverrideKey(
                                    selectedNode.id,
                                    "stop_at_max_bond",
                                    undefined
                                  )
                                }
                              />
                            </InspectorSection>
                          </div>
                        );
                      })()}
                    </div>
                  </>
                );
              })()}

              {/* ACTION INSPECTOR */}
              {selectedNode.type === "action" && (() => {
                const actionType =
                  (selectedNode.data.actionType as string) || "close_all";
                const skipOnFailure = selectedNode.data.skipOnFailure !== false;
                const isPower = actionType === "sleep" || actionType === "shutdown";

                return (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-medium text-[var(--text-muted)]">
                        Post-routine action
                      </label>
                      <HalcyonSelect
                        className="sm:w-full"
                        value={actionType}
                        onChange={(v) =>
                          updateNodeData(selectedNode.id, { actionType: v })
                        }
                        options={[
                          {
                            value: "close_all",
                            label: "Close all games & bots",
                            sublabel: "Default safe cleanup",
                          },
                          {
                            value: "leave_last_open",
                            label: "Leave last game open",
                            sublabel: "Skip closing the final game",
                          },
                          {
                            value: "lock_pc",
                            label: "Lock PC",
                            sublabel: "Return to Windows lock screen",
                          },
                          {
                            value: "sleep",
                            label: "Sleep PC (30s countdown)",
                            sublabel: "Cancelable sleep modal",
                          },
                          {
                            value: "shutdown",
                            label: "Shut down PC (30s countdown)",
                            sublabel: "Cancelable shutdown modal",
                          },
                        ]}
                      />
                    </div>

                    {isPower && (
                      <div className="flex items-start justify-between gap-3 rounded-xl border border-[#82be90]/25 bg-[#82be90]/8 p-3">
                        <div className="text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                          <div className="font-medium text-[var(--text-primary)]">
                            Skip power action if any game fails
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                            Keeps your PC awake so you can review errors instead of waking to a powered-off machine.
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={skipOnFailure}
                          onClick={() =>
                            updateNodeData(selectedNode.id, {
                              skipOnFailure: !skipOnFailure,
                            })
                          }
                          className={cn(
                            "btn-press mt-0.5 relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150",
                            skipOnFailure
                              ? "border-[var(--switch-on-bg)] bg-[var(--switch-on-bg)]"
                              : "border-[var(--border-strong)] bg-[var(--bg-sidebar)]"
                          )}
                        >
                          <span
                            className={cn(
                              "switch-thumb inline-block h-3.5 w-3.5 rounded-full",
                              skipOnFailure
                                ? "translate-x-[18px] bg-[var(--switch-thumb-on)]"
                                : "translate-x-[2px] bg-[var(--text-subtle)]"
                            )}
                          />
                        </button>
                      </div>
                    )}
                  </>
                );
              })()}
                  </motion.div>
                </AnimatePresence>
              </div>

              {selectedNode.type !== "trigger" && (
                <div className="border-t border-[var(--border-hairline)] px-4 py-3">
                  <motion.button
                    type="button"
                    whileTap={enableAnimations ? { scale: 0.97 } : undefined}
                    transition={tapTransition}
                    onClick={handleDeleteSelectedNode}
                    className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] text-[12px] font-medium text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-hover)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete node</span>
                  </motion.button>
                </div>
              )}
            </motion.aside>
          )}
        </AnimatePresence>
      </div>
      )}
    </div>
  );
}

export function RoutinesView(props: RoutinesViewProps) {
  return (
    <ReactFlowProvider>
      <RoutinesEditorInner {...props} />
    </ReactFlowProvider>
  );
}
