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
} from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  Handle,
  Position,
  addEdge,
  useNodesState,
  useEdgesState,
  useReactFlow,
  BackgroundVariant,
  ConnectionLineType,
  MarkerType,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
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
  Maximize2,
  Minimize2,
  FlaskConical,
} from "./icons";
import { toast } from "sonner";
import { DomainPickerField, HalcyonSelect } from "./HalcyonSelect";
import { SegmentedControl } from "./SegmentedControl";
import { ScheduleView } from "./SystemViews";
import { ThinkingOrb } from "./ThinkingOrb";
import {
  RoutineAppearancePicker,
  getRoutineColor,
  getRoutineIconComponent,
  type RoutineIconId,
} from "../lib/routineIcons";
import {
  ARKNIGHTS_STAGES,
  ENDFIELD_PRESETS,
  FGO_CHALDEA_GATE_TYPES,
  FGO_PRESETS,
  GENSHIN_DOMAINS,
  HSR_INSTANCE_TYPES,
  HSR_STAGES_BY_TYPE,
  ZZZ_CHARGE_CATEGORIES,
  ZZZ_RESTORE_OPTIONS,
  ZZZ_STAGES_BY_CATEGORY,
  decodeZzzStageValue,
  encodeZzzStageValue,
  lookupZzzCategoryLabel,
  lookupZzzStageLabel,
} from "../lib/gameOptions";
import {
  deleteRoutine,
  dryRunRoutine,
  getBotConfig,
  getRoutineSchedule,
  saveRoutine,
  syncRoutineSchedule,
  type BetterGiSettings,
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

interface RoutineRuntimeContextValue {
  liveNodeStates: Record<string, NodeStateEvent>;
  dryRunStates: Record<string, { status: RoutineNodeStatus; detail: string }> | null;
  isThisRoutineRunning: boolean;
  selectedRoutineId: string | null;
  botConfigs: LoadedBotConfigs;
}

const RoutineRuntimeContext = createContext<RoutineRuntimeContextValue>({
  liveNodeStates: {},
  dryRunStates: null,
  isThisRoutineRunning: false,
  selectedRoutineId: null,
  botConfigs: EMPTY_BOT_CONFIGS,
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
  type: "smoothstep",
  markerEnd: { type: MarkerType.ArrowClosed, width: 15, height: 15 },
};
const FLOW_FIT_VIEW_OPTIONS = { padding: 0.14, maxZoom: 1.05 } as const;
const FLOW_PRO_OPTIONS = { hideAttribution: true } as const;
const FLOW_DELETE_KEY_CODE = ["Delete", "Backspace"];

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
  configs: LoadedBotConfigs
): EffectiveStepSummary {
  const tasks: EffectiveStepTask[] = [];

  if (gameId === "GenshinImpact") {
    const cfg = configs.GenshinImpact;
    const rawDomain =
      "domain_name" in overrides
        ? String(overrides.domain_name ?? "")
        : cfg?.domain_name ?? "";
    const primaryTarget = `Domain: ${lookupGenshinDomainLabel(rawDomain)}`;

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
      targetOverridden: "domain_name" in overrides,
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

    if (cfg?.daily_enable ?? true) {
      tasks.push({ label: "Daily training", overridden: false, tone: "on" });
    }

    const pushBoolTask = (
      key: string,
      cfgVal: boolean | undefined,
      onLabel: string,
      offLabel: string
    ) => {
      const overridden = key in overrides;
      const val = overridden ? Boolean(overrides[key]) : cfgVal ?? false;
      if (val) {
        tasks.push({ label: onLabel, overridden, tone: "on" });
      } else if (overridden) {
        tasks.push({ label: offLabel, overridden: true, tone: "off" });
      }
    };

    pushBoolTask(
      "weekly_divergent_enable",
      cfg?.weekly_divergent_enable,
      "+ Divergent Univ.",
      "Skip Divergent Univ."
    );
    pushBoolTask(
      "echo_of_war_enable",
      cfg?.echo_of_war_enable,
      "+ Echo of War",
      "Skip Echo of War"
    );
    pushBoolTask(
      "currencywars_enable",
      cfg?.currencywars_enable,
      "+ Currency Wars",
      "Skip Currency Wars"
    );
    pushBoolTask(
      "use_reserved_trailblaze_power",
      cfg?.use_reserved_trailblaze_power,
      "+ Reserved Power",
      "No Reserved Power"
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

    if (ps.val) tasks.push({ label: "Protocol Space", overridden: ps.ov, tone: "on" });
    else if (ps.ov) tasks.push({ label: "Skip Protocol Space", overridden: true, tone: "off" });

    if (ess.val) tasks.push({ label: "+ Auto Essence", overridden: ess.ov, tone: "on" });
    else if (ess.ov) tasks.push({ label: "Skip Essence", overridden: true, tone: "off" });

    if (dij.val) tasks.push({ label: "Dijiang", overridden: dij.ov, tone: "on" });
    else if (dij.ov) tasks.push({ label: "Skip Dijiang", overridden: true, tone: "off" });

    if (del.val) tasks.push({ label: "Deliveries", overridden: del.ov, tone: "on" });
    else if (del.ov) tasks.push({ label: "Skip Deliveries", overridden: true, tone: "off" });

    if (chk.val) tasks.push({ label: "SKPort Check-in", overridden: chk.ov, tone: "on" });
    else if (chk.ov) tasks.push({ label: "Skip Check-in", overridden: true, tone: "off" });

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

    if (rogue.val) tasks.push({ label: "+ Integrated Strat.", overridden: rogue.ov, tone: "on" });
    else if (rogue.ov) tasks.push({ label: "Skip IS", overridden: true, tone: "off" });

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

    if (outpost.val) tasks.push({ label: "Outpost", overridden: outpost.ov, tone: "on" });
    else if (outpost.ov) tasks.push({ label: "Skip Outpost", overridden: true, tone: "off" });

    if (sim.val) tasks.push({ label: "Sim Room", overridden: sim.ov, tone: "on" });
    else if (sim.ov) tasks.push({ label: "Skip Sim Room", overridden: true, tone: "off" });

    if (inter.val) tasks.push({ label: "Interception", overridden: inter.ov, tone: "on" });
    else if (inter.ov) tasks.push({ label: "Skip Interception", overridden: true, tone: "off" });

    if (arena.val) tasks.push({ label: "Arena", overridden: arena.ov, tone: "on" });
    else if (arena.ov) tasks.push({ label: "Skip Arena", overridden: true, tone: "off" });

    if (advise.val) tasks.push({ label: "Advise", overridden: advise.ov, tone: "on" });
    else if (advise.ov) tasks.push({ label: "Skip Advise", overridden: true, tone: "off" });

    tasks.sort((a, b) => Number(b.overridden) - Number(a.overridden));

    return {
      primaryTarget: "Daily Ark & Outpost",
      targetOverridden: false,
      tasks,
    };
  }

  if (gameId === "FateGrandOrder") {
    const cfg = configs.FateGrandOrder;
    const presetOverridden = "preset" in overrides;
    const presetVal = presetOverridden
      ? String(overrides.preset ?? "DailyFull")
      : cfg?.preset ?? "DailyFull";
    const presetLabel =
      FGO_PRESETS.find((p) => p.value === presetVal)?.label ?? presetVal;

    const boolFor = (key: keyof MaaFgoSettings, fallback: boolean) => {
      const ov = key in overrides;
      const val = ov ? Boolean(overrides[key]) : Boolean(cfg?.[key] ?? fallback);
      return { ov, val };
    };

    const battle = boolFor("daily_battle", true);
    const blueApples = boolFor("craft_blue_apples", true);
    const fp = boolFor("free_fp_summon", true);
    const box = boolFor("claim_present_box", false);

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
  const restoreOverridden = "restore_charge" in overrides;
  const restore = restoreOverridden
    ? String(overrides.restore_charge ?? "不使用")
    : cfg?.restore_charge ?? "不使用";
  const restoreLabel =
    ZZZ_RESTORE_OPTIONS.find((o) => o.value === restore)?.label ?? "Natural Battery";

  const primaryTarget = loopOn
    ? `Farm: ${zzzStageLabel}`
    : "Daily errands (No charge loop)";
  const primarySublabel =
    stageOverridden && zzzCatLabel && zzzCatLabel !== zzzStageLabel
      ? zzzCatLabel
      : undefined;

  if (loopOverridden) {
    tasks.push({
      label: loopOn ? "Charge Plan ON" : "Skip Charge Plan",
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

  if (appEnabled("coffee", true)) tasks.push({ label: "Coffee", overridden: false, tone: "on" });
  if (appEnabled("scratch_card", true)) tasks.push({ label: "Scratch", overridden: false, tone: "on" });

  const hzOverridden = "hollow_zero" in overrides;
  if (appEnabled("hollow_zero", false)) {
    tasks.push({
      label: "+ Hollow Zero",
      overridden: hzOverridden,
      tone: "on",
    });
  } else if (hzOverridden) {
    tasks.push({ label: "Skip Hollow Zero", overridden: true, tone: "off" });
  }

  const riduOverridden = "ridu_weekly" in overrides;
  if (appEnabled("ridu_weekly", false)) {
    tasks.push({
      label: "+ Ridu Weekly",
      overridden: riduOverridden,
      tone: "on",
    });
  } else if (riduOverridden) {
    tasks.push({ label: "Skip Ridu Weekly", overridden: true, tone: "off" });
  }

  tasks.sort((a, b) => Number(b.overridden) - Number(a.overridden));

  return {
    primaryTarget,
    primarySublabel,
    targetOverridden: stageOverridden || loopOverridden || restoreOverridden,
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
      <span className="inline-flex items-center gap-1 rounded-full border border-[#7E97B8]/40 bg-[#7E97B8]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#7E97B8]">
        <ThinkingOrb variant="braille" color={accent ?? "#7E97B8"} />
        <span>Running</span>
      </span>
    );
  }
  if (status === "success") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#82be90]/35 bg-[#82be90]/12 px-1.5 py-0.5 text-[10px] font-medium text-[#82be90]">
        <CheckCircle2 className="h-2.5 w-2.5" />
        <span>Done</span>
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[#eba5ad]/35 bg-[#eba5ad]/12 px-1.5 py-0.5 text-[10px] font-medium text-[#eba5ad]">
        <XCircle className="h-2.5 w-2.5" />
        <span>Failed</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--text-subtle)]">
      <SkipForward className="h-2.5 w-2.5" />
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
    ? "border-[var(--text-primary)]/75 ring-1 ring-[var(--text-primary)]/20"
    : "border-[var(--border-hairline)] hover:border-[var(--border-strong)]";
}

/* ===========================
   CUSTOM REACT FLOW NODES
=========================== */

const TriggerNodeCard = memo(function TriggerNodeCard({ id, data, selected }: NodeProps) {
  const mode = (data.mode as string) || "manual";
  const time = (data.time as string) || "04:00";
  const weekdays = (data.weekdays as number[]) || [1, 2, 3, 4, 5, 6];
  const { liveStatus, liveDetail } = useRoutineNodeRuntime(id);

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
        "surface-card w-[214px] rounded-xl shadow-[0_12px_28px_-14px_rgba(0,0,0,0.6)] transition-all duration-150",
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
        <div className="font-mono-tech mt-0.5 text-[10.5px] text-[var(--text-muted)] truncate">
          {liveDetail || scheduleSummary}
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        id="out"
        style={{ background: "#7E97B8" }}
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

  const opSym =
    operator === "gt" ? ">" : operator === "lte" ? "≤" : operator === "lt" ? "<" : "≥";
  const staminaName =
    gameId === "GenshinImpact"
      ? "Resin"
      : gameId === "StarRail"
      ? "TB Power"
      : gameId === "Endfield" || gameId === "Arknights"
      ? "Sanity"
      : "Battery";

  const summary =
    condType === "day_of_week"
      ? `Day in [${weekdays.map((d) => WEEKDAY_LABELS[d]).join(", ") || "None"}]`
      : condType === "stamina"
      ? `${GAMES[gameId]?.shortName ?? gameId} ${staminaName} ${opSym} ${threshold}`
      : `${GAMES[gameId]?.shortName ?? gameId} bot ready`;

  return (
    <div
      className={cn(
        "surface-card w-[228px] rounded-xl shadow-[0_12px_28px_-14px_rgba(0,0,0,0.6)] transition-all duration-150",
        nodeRingClass(selected, liveStatus)
      )}
    >
      <Handle
        type="target"
        position={Position.Left}
        style={{ background: "var(--text-muted)" }}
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
        <div className="font-mono-tech text-[10.5px] text-[var(--text-muted)] truncate">
          {liveDetail || summary}
        </div>
        <div className="flex items-center justify-end gap-2 pt-1 text-[9.5px] font-medium">
          <span className="text-[#82be90]">True ▸</span>
          <span className="text-[#d6b46a]">False ▸</span>
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        id="true"
        style={{ top: "36%", background: "#82be90" }}
      />
      <Handle
        type="source"
        position={Position.Right}
        id="false"
        style={{ top: "74%", background: "#d6b46a" }}
      />
    </div>
  );
});

const GameNodeCard = memo(function GameNodeCard({ id, data, selected }: NodeProps) {
  const gameId = ((data.gameId as string) || "GenshinImpact") as GameId;
  const meta = GAMES[gameId] ?? GAMES.GenshinImpact;
  const overrides = (data.overrides as Record<string, unknown>) || EMPTY_OVERRIDES;
  const overrideCount = countLogicalOverrides(gameId, overrides);
  const cleanup = (data.cleanup as string) || "close";
  const { liveStatus, liveDetail } = useRoutineNodeRuntime(id);
  const { botConfigs } = useContext(RoutineRuntimeContext);
  const summary = useMemo(
    () => computeEffectiveGameSummary(gameId, overrides, botConfigs),
    [gameId, overrides, botConfigs]
  );

  const visibleTasks = useMemo(
    () => [
      ...summary.tasks.filter((t) => t.overridden),
      ...summary.tasks.filter((t) => !t.overridden).slice(0, 3),
    ],
    [summary]
  );

  return (
    <div
      className={cn(
        "surface-card w-[258px] rounded-xl shadow-[0_12px_28px_-14px_rgba(0,0,0,0.6)] transition-all duration-150",
        nodeRingClass(selected, liveStatus)
      )}
    >
      <Handle
        type="target"
        position={Position.Left}
        style={{ background: "var(--text-muted)" }}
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
            className="shrink-0 rounded-full border px-1.5 py-0.5 text-[9.5px] font-medium"
            style={{
              borderColor: `${meta.accent}55`,
              backgroundColor: `${meta.accent}18`,
              color: meta.accent,
            }}
          >
            {overrideCount} override{overrideCount === 1 ? "" : "s"}
          </span>
        ) : (
          <span className="shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[9.5px] text-[var(--text-subtle)]">
            Config
          </span>
        )}
      </div>

      {/* Body: What & where it farms */}
      <div className="px-3 py-2.5 space-y-2">
        {liveDetail ? (
          <div className="font-mono-tech text-[10.5px] text-[#7E97B8] truncate">
            {liveDetail}
          </div>
        ) : (
          summary && (
            <>
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  {summary.targetOverridden && (
                    <span
                      className="shrink-0 rounded px-1 py-0.5 text-[8.5px] font-medium leading-none"
                      style={{
                        backgroundColor: `${meta.accent}22`,
                        color: meta.accent,
                      }}
                    >
                      Override
                    </span>
                  )}
                  <div
                    className="text-[11px] font-medium truncate"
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
                  <div className="text-[10px] text-[var(--text-subtle)] truncate">
                    {summary.primarySublabel}
                  </div>
                )}
              </div>

              {visibleTasks.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {visibleTasks.map((t) => {
                    const isOffOverride = t.overridden && t.tone === "off";
                    return (
                      <span
                        key={t.label}
                        style={
                          t.overridden && !isOffOverride
                            ? {
                                borderColor: `${meta.accent}50`,
                                backgroundColor: `${meta.accent}18`,
                                color: meta.accent,
                              }
                            : undefined
                        }
                        className={cn(
                          "rounded border px-1.5 py-0.5 text-[9.5px] leading-none",
                          isOffOverride &&
                            "border-[#eba5ad]/30 bg-[#eba5ad]/10 text-[#eba5ad]",
                          !t.overridden &&
                            "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)]"
                        )}
                      >
                        {t.label}
                      </span>
                    );
                  })}
                </div>
              )}
            </>
          )
        )}

        {/* Footer: Auto-screenshot + Cleanup */}
        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-1.5 text-[9.5px] text-[var(--text-subtle)]">
          <span className="inline-flex items-center gap-1">
            <Camera className="h-2.5 w-2.5 text-[#82be90]/80" />
            <span>Auto-capture &amp; logs</span>
          </span>
          <span>{cleanup === "leave_open" ? "Leave open" : "Close after"}</span>
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        id="success"
        title="Next / On Success"
        style={{ top: "38%", background: meta.accent }}
      />
      <Handle
        type="source"
        position={Position.Right}
        id="failure"
        title="On Failure (optional)"
        style={{ top: "74%", background: "#eba5ad" }}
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
        "surface-card w-[218px] rounded-xl shadow-[0_12px_28px_-14px_rgba(0,0,0,0.6)] transition-all duration-150",
        nodeRingClass(selected, liveStatus)
      )}
    >
      <Handle
        type="target"
        position={Position.Left}
        style={{ background: "var(--text-muted)" }}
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
        <div className="font-mono-tech text-[10px] text-[var(--text-muted)] truncate">
          {liveDetail || info.label}
        </div>
        {isPower && skipOnFailure && (
          <div className="inline-flex items-center gap-1 text-[10px] text-[#82be90]">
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
            className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium leading-none"
            style={{
              backgroundColor: `${accent}1c`,
              color: accent,
            }}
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
              className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium leading-none"
              style={{
                backgroundColor: `${accent}1c`,
                color: accent,
              }}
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
}: RoutinesViewProps) {
  const storeLiveNodeStates = useLiveNodeStates();
  const liveNodeStates = liveNodeStatesProp ?? storeLiveNodeStates;
  const { fitView, setCenter, getZoom } = useReactFlow();
  const [activeSubTab, setActiveSubTab] = useState<"builder" | "schedule">("builder");
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement | null>(null);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const appearanceRef = useRef<HTMLDivElement | null>(null);
  const viewActionTimerRef = useRef<number | null>(null);
  const [botConfigs, setBotConfigs] = useState<LoadedBotConfigs>(EMPTY_BOT_CONFIGS);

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
    ]).then(([gi, hsr, zzz, ef, ak, nk, fgo]) => {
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
    });
    return () => {
      active = false;
    };
  }, []);

  // Close routine switcher / appearance picker on outside click or Escape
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
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSwitcherOpen(false);
        setAppearanceOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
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
    setNodes(
      selectedRoutine.nodes.map((n) => ({
        id: n.id,
        type: n.type,
        position: n.position,
        data: { ...n.data },
      }))
    );
    setEdges(
      selectedRoutine.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? undefined,
        targetHandle: e.targetHandle ?? undefined,
        label: e.label ?? undefined,
        type: "smoothstep",
        markerEnd: { type: MarkerType.ArrowClosed, width: 15, height: 15 },
      }))
    );
    setSelectedNodeId(null);
    setDirty(false);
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
        fitView({ padding: 0.14, maxZoom: 1.05, duration: 220 });
      }
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(fitTimer);
    };
  }, [selectedRoutine?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-fit smoothly when expanding/collapsing main sidebar for full-canvas focus
  useEffect(() => {
    const t = window.setTimeout(() => {
      fitView({ padding: 0.14, maxZoom: 1.05, duration: 240 });
    }, 260);
    return () => window.clearTimeout(t);
  }, [sidebarOpen, fitView]);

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

  const runtimeContextValue = useMemo<RoutineRuntimeContextValue>(
    () => ({
      liveNodeStates,
      dryRunStates,
      isThisRoutineRunning,
      selectedRoutineId: selectedRoutine?.id ?? null,
      botConfigs,
    }),
    [liveNodeStates, dryRunStates, isThisRoutineRunning, selectedRoutine?.id, botConfigs]
  );

  const markDirty = useCallback(() => {
    setDirty(true);
  }, []);

  const handleNodeClick = useCallback((_: ReactMouseEvent, node: Node) => {
    setSelectedNodeId(node.id);
  }, []);

  const handlePaneClick = useCallback(() => {
    setSelectedNodeId(null);
  }, []);

  const displayEdges = useMemo(() => {
    return edges.map((e) => {
      const srcLive =
        selectedRoutine && liveNodeStates[`${selectedRoutine.id}:${e.source}`];
      const tgtLive =
        selectedRoutine && liveNodeStates[`${selectedRoutine.id}:${e.target}`];
      const srcPrev = !isThisRoutineRunning && dryRunStates ? dryRunStates[e.source] : undefined;
      const tgtPrev = !isThisRoutineRunning && dryRunStates ? dryRunStates[e.target] : undefined;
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

      return {
        ...e,
        animated: activeEdge,
        style: {
          stroke: activeEdge
            ? "#7E97B8"
            : isFailureWire
            ? "#eba5ad"
            : isTrueWire
            ? "#82be90"
            : isFalseWire
            ? "#d6b46a"
            : "var(--border-strong)",
          strokeWidth: activeEdge ? 2.4 : 1.75,
        },
      };
    });
  }, [edges, isThisRoutineRunning, liveNodeStates, dryRunStates, selectedRoutine]);

  const onConnect = useCallback(
    (conn: Connection) => {
      setEdges((eds) =>
        addEdge(
          {
            ...conn,
            type: "smoothstep",
            markerEnd: { type: MarkerType.ArrowClosed, width: 15, height: 15 },
          },
          eds
        )
      );
      setDirty(true);
    },
    [setEdges]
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
      toast.message(res.summary);
    } catch (err) {
      toast.error(typeof err === "string" ? err : "Could not test routine path");
    } finally {
      setTestingPath(false);
    }
  };

  const handleSave = async (): Promise<RoutineDocument | null> => {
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
      toast.success(`Saved routine "${saved.name}"`);
      return saved;
    } catch (err) {
      toast.error(typeof err === "string" ? err : "Could not save routine");
      return null;
    } finally {
      setSaving(false);
    }
  };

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
      toast.success(
        st.registered
          ? `Synced Windows Task Scheduler (${st.task_name})`
          : "Removed routine schedule from Windows Task Scheduler"
      );
    } catch (err) {
      toast.error(
        typeof err === "string" ? err : "Could not sync routine schedule"
      );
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
          { id: "trigger-1", type: "trigger", position: { x: 40, y: 60 }, data: { mode: "daily", time: "04:00", weekdays: [0] } },
          { id: "game-gi", type: "game", position: { x: 350, y: 96 }, data: { gameId: "GenshinImpact", cleanup: "close", overrides: {} } },
          { id: "game-hsr", type: "game", position: { x: 660, y: 132 }, data: { gameId: "StarRail", cleanup: "close", overrides: { weekly_divergent_enable: true, echo_of_war_enable: true } } },
          { id: "game-zzz", type: "game", position: { x: 160, y: 270 }, data: { gameId: "ZenlessZoneZero", cleanup: "close", overrides: { hollow_zero: true, ridu_weekly: true } } },
          { id: "action-1", type: "action", position: { x: 470, y: 306 }, data: { actionType: "close_all", skipOnFailure: true } },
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
          { id: "trigger-1", type: "trigger", position: { x: 40, y: 60 }, data: { mode: "manual", time: "04:00", weekdays: [1, 2, 3, 4, 5, 6] } },
          { id: "game-gi", type: "game", position: { x: 350, y: 96 }, data: { gameId: "GenshinImpact", cleanup: "close", overrides: {} } },
          { id: "game-hsr", type: "game", position: { x: 660, y: 132 }, data: { gameId: "StarRail", cleanup: "close", overrides: {} } },
          { id: "game-zzz", type: "game", position: { x: 160, y: 270 }, data: { gameId: "ZenlessZoneZero", cleanup: "close", overrides: {} } },
          { id: "action-1", type: "action", position: { x: 470, y: 306 }, data: { actionType: "close_all", skipOnFailure: true } },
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
          { id: "trigger-1", type: "trigger", position: { x: 60, y: 150 }, data: { mode: "manual", time: "04:00", weekdays: [1, 2, 3, 4, 5, 6] } },
          { id: "game-1", type: "game", position: { x: 330, y: 150 }, data: { gameId: "GenshinImpact", cleanup: "close", overrides: {} } },
          { id: "action-1", type: "action", position: { x: 640, y: 150 }, data: { actionType: "close_all", skipOnFailure: true } },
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
      toast.success(`Created "${saved.name}"`);
    } catch (err) {
      toast.error(typeof err === "string" ? err : "Could not create routine");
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
      toast.success(`Duplicated "${r.name}"`);
    } catch (err) {
      toast.error(typeof err === "string" ? err : "Could not duplicate routine");
    }
  };

  const handleDeleteRoutine = async (r: RoutineDocument) => {
    if (routines.length <= 1) {
      toast.message("Keep at least one routine");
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
      toast.success(`Deleted "${r.name}"`);
    } catch (err) {
      // Roll back if backend failed
      onRoutinesChanged(previous);
      toast.error(typeof err === "string" ? err : "Could not delete routine");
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
    let posX = anchor ? anchor.position.x + 310 : 320;
    let posY = anchor ? anchor.position.y : 150;

    // Nudge downward slightly if another node already occupies the exact spot
    let guard = 0;
    while (
      guard < 8 &&
      nodes.some(
        (n) => Math.abs(n.position.x - posX) < 90 && Math.abs(n.position.y - posY) < 70
      )
    ) {
      posY += 92;
      guard += 1;
    }

    const id = `${type}-${Date.now().toString(36).slice(-4)}`;
    const data =
      type === "game"
        ? { gameId: "GenshinImpact", cleanup: "close", overrides: {} }
        : type === "condition"
        ? {
            conditionType: "day_of_week",
            weekdays: [0],
            gameId: "GenshinImpact",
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
      const targetZoom = Math.min(1.15, Math.max(getZoom(), 0.92));
      setCenter(posX + 130, posY + 75, { zoom: targetZoom, duration: 300 });
    }, 45);
  };

  const handleAutoLayout = () => {
    const trigger = nodes.find((n) => n.type === "trigger") ?? nodes[0];
    if (!trigger) return;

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

    const estHeight = (n: Node) => {
      const measured = (n as Node & { measured?: { height?: number } }).measured?.height;
      if (typeof measured === "number" && measured > 40) return measured;
      if (n.type === "game") return 172;
      if (n.type === "condition") return 142;
      if (n.type === "action") return 126;
      return 120;
    };

    const positions = new Map<string, { x: number; y: number }>();

    if (isLinearChain) {
      // Short chains (<= 4): crisp single horizontal row
      // Longer chains (5+): clean aligned grid rows (zero crooked stagger, generous channel between rows)
      const colsPerRow = order.length <= 4 ? order.length : order.length <= 6 ? 3 : 4;
      const colGap = 328;
      const rowGap = 248;
      const startX = 48;
      const startY = order.length <= 4 ? 150 : 64;

      order.forEach((id, idx) => {
        const col = idx % colsPerRow;
        const row = Math.floor(idx / colsPerRow);
        positions.set(id, {
          x: startX + col * colGap,
          y: startY + row * rowGap,
        });
      });
    } else {
      // Branching graph: barycenter sibling ordering + height-aware vertical centering
      const sortedLayers = Array.from(byLayer.keys()).sort((a, b) => a - b);
      const colGap = 344;
      const vGap = 52;
      const centerY = 250;

      for (const layer of sortedLayers) {
        const siblings = [...(byLayer.get(layer) ?? [])];
        if (layer > 0 && siblings.length > 1) {
          // Order siblings by average parent Y to eliminate edge crossings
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

        const heights = siblings.map(estHeight);
        const totalH =
          heights.reduce((sum, h) => sum + h, 0) +
          Math.max(0, siblings.length - 1) * vGap;
        let cursorY = Math.round(centerY - totalH / 2);

        siblings.forEach((node, i) => {
          positions.set(node.id, {
            x: 48 + layer * colGap,
            y: cursorY,
          });
          cursorY += heights[i] + vGap;
        });
      }
    }

    const laidOut = nodes.map((n) => ({
      ...n,
      position: positions.get(n.id) ?? n.position,
    }));

    setNodes(laidOut);
    setDirty(true);
    if (viewActionTimerRef.current !== null) {
      window.clearTimeout(viewActionTimerRef.current);
    }
    viewActionTimerRef.current = window.setTimeout(() => {
      viewActionTimerRef.current = null;
      fitView({ padding: 0.14, maxZoom: 1.05, duration: 280 });
    }, 40);
  };

  const handleDeleteSelectedNode = () => {
    if (!selectedNode || selectedNode.type === "trigger") return;
    const id = selectedNode.id;
    setNodes((nds) => nds.filter((n) => n.id !== id));
    setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
    setSelectedNodeId(null);
    setDirty(true);
  };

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

  return (
    <div className="relative flex flex-1 min-h-0 flex-col overflow-hidden bg-[var(--bg-canvas)] animate-panel-enter">
      {/* Unified Compact Top Header Bar (No cramped side rail — maximizes canvas space!) */}
      <div className="z-20 flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          {/* Builder | Schedule Mode Switcher */}
          <SegmentedControl
            size="sm"
            value={activeSubTab}
            onChange={(next) => {
              setActiveSubTab(next);
              setSwitcherOpen(false);
              setAppearanceOpen(false);
            }}
            options={[
              { id: "builder", label: "Builder" },
              { id: "schedule", label: "Schedule" },
            ]}
          />

          {activeSubTab === "builder" && (
            <>
          {/* Single Unified Routine Pill: [Icon/Color Picker] [Inline Name] [Switcher v] */}
          <div
            ref={switcherRef}
            className="relative flex items-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5 shadow-sm focus-within:border-[var(--border-strong)]"
          >
            {/* Clickable Icon & Color Badge */}
            <div ref={appearanceRef} className="relative">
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

              {appearanceOpen && (
                <div className="animate-modal-enter absolute left-0 top-[calc(100%+8px)] z-50 w-[264px] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 shadow-2xl">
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
                </div>
              )}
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
              className="w-[155px] bg-transparent px-2 py-1 text-[13px] font-medium text-[var(--text-primary)] outline-none placeholder:text-[var(--text-subtle)]"
            />

            <span className="h-4 w-px bg-[var(--border-hairline)]" />

            {/* Switcher Trigger */}
            <button
              type="button"
              onClick={() => {
                setAppearanceOpen(false);
                setSwitcherOpen((o) => !o);
              }}
              title="Switch or create routine"
              className={cn(
                "btn-press inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-[11px] font-medium transition-colors",
                switcherOpen
                  ? "bg-[var(--bg-hover)] text-[var(--text-primary)]"
                  : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              )}
            >
              <span className="font-mono-tech text-[10.5px]">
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
            {switcherOpen && (
              <div className="animate-modal-enter surface-card absolute left-0 top-[calc(100%+8px)] z-50 w-[300px] overflow-hidden rounded-xl p-2 shadow-[0_22px_54px_rgba(0,0,0,0.6)]">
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
                                <ThinkingOrb variant="braille" color={rColor} />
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
                              <div className="font-mono-tech mt-0.5 text-[10px] text-[var(--text-subtle)]">
                                {tMode === "manual"
                                  ? "Manual"
                                  : tMode === "logon"
                                  ? "At sign-in"
                                  : `Sched ${tTime}`}{" "}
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
                </div>
              )}
          </div>

          {dirty && (
            <span className="rounded-full border border-[#d6b46a]/35 bg-[#d6b46a]/10 px-2 py-0.5 text-[10.5px] font-medium text-[#d6b46a]">
              Unsaved
            </span>
          )}
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeSubTab === "builder" && (
            <>
              <button
                type="button"
                onClick={onToggleSidebar}
                title={sidebarOpen ? "Expand canvas (collapse sidebar)" : "Restore sidebar"}
                className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                {sidebarOpen ? (
                  <>
                    <Maximize2 className="h-3 w-3" />
                    <span className="hidden sm:inline">Focus canvas</span>
                  </>
                ) : (
                  <>
                    <Minimize2 className="h-3 w-3" />
                    <span className="hidden sm:inline">Show sidebar</span>
                  </>
                )}
              </button>

              {dryRunStates && (
                <button
                  type="button"
                  onClick={() => setDryRunStates(null)}
                  title="Clear dry-run preview highlights"
                  className="btn-press inline-flex h-8 items-center gap-1 rounded-lg border border-[#d6b46a]/35 bg-[#d6b46a]/12 px-2.5 text-[11.5px] font-medium text-[#d6b46a] hover:bg-[#d6b46a]/18"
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
                className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                <FlaskConical className="h-3 w-3 text-[#82be90]" />
                <span>{testingPath ? "Testing..." : "Test path"}</span>
              </button>

              <button
                type="button"
                onClick={handleSave}
                disabled={saving || !dirty}
                className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{saving ? "Saving..." : "Save"}</span>
              </button>
            </>
          )}

          {isAnyRunActive ? (
            <button
              type="button"
              onClick={onStopRun}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3.5 text-[12px] font-medium text-[var(--danger-text)] hover:bg-[var(--danger-hover)]"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleRunClick}
              disabled={!selectedRoutine}
              className="btn-press btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] pl-3 pr-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
            >
              <Play className="h-3 w-3 translate-x-[0.5px] fill-current" />
              <span>Run routine</span>
            </button>
          )}
        </div>
      </div>

      {activeSubTab === "schedule" ? (
        <ScheduleView
          schedule={schedule}
          onScheduleUpdated={onScheduleUpdated}
        />
      ) : (
      /* Graph Canvas + Cleanly Docked Side Inspector (toolbar stays centered in remaining canvas!) */
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <div className="relative flex-1 min-w-0 min-h-0 halcyon-flow">
          <RoutineRuntimeContext.Provider value={runtimeContextValue}>
            <ReactFlow
              nodes={nodes}
              edges={displayEdges}
              nodeTypes={NODE_TYPES}
              defaultEdgeOptions={FLOW_DEFAULT_EDGE_OPTIONS}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onNodeDragStop={markDirty}
              onNodesDelete={markDirty}
              onEdgesDelete={markDirty}
              onConnect={onConnect}
              onNodeClick={handleNodeClick}
              onPaneClick={handlePaneClick}
              connectionLineType={ConnectionLineType.SmoothStep}
              fitView
              fitViewOptions={FLOW_FIT_VIEW_OPTIONS}
              proOptions={FLOW_PRO_OPTIONS}
              deleteKeyCode={FLOW_DELETE_KEY_CODE}
            >
              <Background
                variant={BackgroundVariant.Dots}
                gap={20}
                size={1.2}
                color="var(--border-strong)"
              />
              <Controls showInteractive={false} position="bottom-left" />
            </ReactFlow>
          </RoutineRuntimeContext.Provider>

          {/* Bottom Floating Toolbar — centered in canvas, never collides with the docked inspector */}
          <div className="pointer-events-none absolute inset-x-0 bottom-3.5 z-10 flex justify-center pl-14 pr-4">
            <div className="pointer-events-auto surface-card flex items-center gap-1 rounded-xl p-1.5 shadow-[0_14px_34px_rgba(0,0,0,0.48)]">
              <button
                type="button"
                onClick={() => handleAddNode("game")}
                className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] whitespace-nowrap"
              >
                <Gamepad2 className="h-3.5 w-3.5 text-[#d6b46a]" />
                <span>+ Game</span>
              </button>
              <button
                type="button"
                onClick={() => handleAddNode("condition")}
                className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] whitespace-nowrap"
              >
                <GitBranch className="h-3.5 w-3.5 text-[#82be90]" />
                <span>+ Condition</span>
              </button>
              <button
                type="button"
                onClick={() => handleAddNode("action")}
                className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] whitespace-nowrap"
              >
                <Flag className="h-3.5 w-3.5 text-[#a696d6]" />
                <span>+ Action</span>
              </button>
              <div className="mx-1 h-4 w-px bg-[var(--border-hairline)]" />
              <button
                type="button"
                onClick={handleAutoLayout}
                title="Auto-arrange nodes left to right"
                className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] whitespace-nowrap"
              >
                <LayoutTemplate className="h-3.5 w-3.5" />
                <span>Auto-layout</span>
              </button>
            </div>
          </div>
        </div>

        {/* Cleanly Docked Node Inspector */}
        {selectedNode && (
          <aside className="animate-panel-enter flex w-[328px] shrink-0 flex-col overflow-hidden border-l border-[var(--border-hairline)] bg-[var(--bg-sidebar)]">
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3">
              <span className="text-[12.5px] font-medium text-[var(--text-primary)] capitalize">
                {selectedNode.type} Inspector
              </span>
              <button
                type="button"
                onClick={() => setSelectedNodeId(null)}
                aria-label="Close inspector"
                className="btn-press inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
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
                            className="font-mono-tech rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[12px] text-[var(--text-primary)] outline-none"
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

                    {/* Windows Task Scheduler Sync */}
                    <div className="surface-card rounded-xl p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11.5px] font-medium text-[var(--text-primary)]">
                          Windows Task Scheduler
                        </span>
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[10px]",
                            schedStatus?.registered
                              ? "border-[#82be90]/30 bg-[#82be90]/10 text-[#82be90]"
                              : "border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-subtle)]"
                          )}
                        >
                          {schedStatus?.registered ? schedStatus.state : "Not synced"}
                        </span>
                      </div>
                      <p className="font-mono-tech text-[10px] text-[var(--text-subtle)] truncate">
                        {schedStatus?.task_name ?? `HalcyonRoutine_${selectedRoutine?.id}`}
                      </p>
                      {mode === "manual" && !schedStatus?.registered ? (
                        <p className="text-[11px] leading-relaxed text-[var(--text-subtle)]">
                          No Windows task is registered. Switch to Schedule or Sign-in to sync automatically.
                        </p>
                      ) : (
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
                              ? "Remove scheduled task"
                              : "Sync schedule to Windows"}
                          </span>
                        </button>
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
                        onChange={(v) =>
                          updateNodeData(selectedNode.id, { conditionType: v })
                        }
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
                          value={gameId}
                          onChange={(v) => updateNodeData(selectedNode.id, { gameId: v })}
                          options={(condType === "stamina"
                            ? AUTOMATED_GAME_LIST.filter(
                                (g) =>
                                  g.id === "GenshinImpact" ||
                                  g.id === "StarRail" ||
                                  g.id === "ZenlessZoneZero" ||
                                  g.id === "Endfield" ||
                                  g.id === "Arknights"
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
                                  : "Yostar Passport · Sanity"
                                : g.botName,
                          }))}
                        />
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
                            className="font-mono-tech h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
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
                const overrides =
                  (selectedNode.data.overrides as Record<string, unknown>) || {};

                const has = (k: string) => k in overrides;
                const overrideCount = countLogicalOverrides(gameId, overrides);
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
                        const cfgGuide = giCfg?.training_guide_calc_runs ?? true;
                        const cfgDaily = giCfg?.auto_claim_daily_rewards ?? true;
                        const cfgExp = giCfg?.auto_re_explore ?? true;
                        const cfgResin = giCfg?.specify_resin_use ?? false;

                        return (
                          <div className="space-y-3">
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

                            <div className="surface-card rounded-xl divide-y divide-[var(--border-subtle)] overflow-hidden">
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
                            </div>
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

                        const cfgDu = hsrCfg?.weekly_divergent_enable ?? false;
                        const cfgEow = hsrCfg?.echo_of_war_enable ?? false;
                        const cfgCw = hsrCfg?.currencywars_enable ?? false;
                        const cfgRes = hsrCfg?.use_reserved_trailblaze_power ?? false;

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
                          <div className="space-y-3">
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

                            <div className="surface-card rounded-xl divide-y divide-[var(--border-subtle)] overflow-hidden">
                              <DirectToggleRow
                                label="Divergent Universe (weekly)"
                                checked={
                                  has("weekly_divergent_enable")
                                    ? Boolean(overrides.weekly_divergent_enable)
                                    : cfgDu
                                }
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
                              <DirectToggleRow
                                label="Echo of War (weekly)"
                                checked={
                                  has("echo_of_war_enable")
                                    ? Boolean(overrides.echo_of_war_enable)
                                    : cfgEow
                                }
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
                              <DirectToggleRow
                                label="Currency Wars"
                                checked={
                                  has("currencywars_enable")
                                    ? Boolean(overrides.currencywars_enable)
                                    : cfgCw
                                }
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
                            </div>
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
                        const cfgRidu = zzzAppVal("ridu_weekly", false);
                        const cfgLoop = zzzCfg?.charge_plan_loop ?? true;
                        const cfgRestore = zzzCfg?.restore_charge || "不使用";
                        const effectiveRestore = has("restore_charge")
                          ? String(overrides.restore_charge ?? cfgRestore)
                          : cfgRestore;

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
                          <div className="space-y-3">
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

                            <div className="surface-card rounded-xl divide-y divide-[var(--border-subtle)] overflow-hidden">
                              <DirectToggleRow
                                label="Hollow Zero / Lost Void"
                                checked={
                                  has("hollow_zero")
                                    ? Boolean(overrides.hollow_zero)
                                    : cfgHz
                                }
                                isCustom={has("hollow_zero")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("hollow_zero", cfgHz, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "hollow_zero", undefined)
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
                        const cfgEss = efCfg?.auto_essence ?? false;
                        const cfgDij = efCfg?.dijiang_rewards ?? true;
                        const cfgDel = efCfg?.delivery_jobs ?? true;
                        const cfgChk = efCfg?.auto_check_in ?? true;

                        return (
                          <div className="space-y-3">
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

                            <div className="space-y-0.5 pt-1 border-t border-[var(--border-subtle)]">
                              <DirectToggleRow
                                label="Protocol Space (Sanity)"
                                checked={
                                  has("protocol_space")
                                    ? Boolean(overrides.protocol_space)
                                    : cfgPs
                                }
                                isCustom={has("protocol_space")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("protocol_space", cfgPs, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "protocol_space", undefined)
                                }
                              />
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
                                  setOverrideKey(selectedNode.id, "dijiang_rewards", undefined)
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
                            </div>
                          </div>
                        );
                      })()}

                      {/* Arknights (MAA) Direct Controls */}
                      {gameId === "Arknights" && (() => {
                        const cfgStage = akCfg?.stage || "1-7";
                        const effectiveStage = has("stage")
                          ? String(overrides.stage ?? cfgStage)
                          : cfgStage;
                        const cfgFight = akCfg?.startup_auto_fight ?? true;
                        const cfgRecruit = akCfg?.auto_recruit ?? true;
                        const cfgInfra = akCfg?.infra_auto_shift ?? true;
                        const cfgMall = akCfg?.mall_credit_fight ?? true;
                        const cfgRogue = akCfg?.roguelike_enable ?? false;

                        return (
                          <div className="space-y-3">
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

                            <div className="space-y-0.5 pt-1 border-t border-[var(--border-subtle)]">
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
                                  setOverrideKey(selectedNode.id, "startup_auto_fight", undefined)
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
                                  setOverrideKey(selectedNode.id, "infra_auto_shift", undefined)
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
                                  setOverrideKey(selectedNode.id, "mall_credit_fight", undefined)
                                }
                              />
                              <DirectToggleRow
                                label="Integrated Strategies"
                                checked={
                                  has("roguelike_enable")
                                    ? Boolean(overrides.roguelike_enable)
                                    : cfgRogue
                                }
                                isCustom={has("roguelike_enable")}
                                accent={meta.accent}
                                onChange={(next) =>
                                  setBoolDirect("roguelike_enable", cfgRogue, next)
                                }
                                onReset={() =>
                                  setOverrideKey(selectedNode.id, "roguelike_enable", undefined)
                                }
                              />
                            </div>
                          </div>
                        );
                      })()}

                      {/* NIKKE (NKAS) Direct Controls */}
                      {gameId === "Nikke" && (() => {
                        const cfgOutpost = nkCfg?.outpost_reward ?? true;
                        const cfgSim = nkCfg?.simulation_room ?? true;
                        const cfgInter = nkCfg?.interception ?? true;
                        const cfgArena = nkCfg?.rookie_arena ?? true;
                        const cfgAdvise = nkCfg?.advise ?? true;

                        return (
                          <div className="space-y-0.5 pt-1 border-t border-[var(--border-subtle)]">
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
                                setOverrideKey(selectedNode.id, "outpost_reward", undefined)
                              }
                            />
                            <DirectToggleRow
                              label="Simulation Room"
                              checked={
                                has("simulation_room")
                                  ? Boolean(overrides.simulation_room)
                                  : cfgSim
                              }
                              isCustom={has("simulation_room")}
                              accent={meta.accent}
                              onChange={(next) =>
                                setBoolDirect("simulation_room", cfgSim, next)
                              }
                              onReset={() =>
                                setOverrideKey(selectedNode.id, "simulation_room", undefined)
                              }
                            />
                            <DirectToggleRow
                              label="Interception"
                              checked={
                                has("interception")
                                  ? Boolean(overrides.interception)
                                  : cfgInter
                              }
                              isCustom={has("interception")}
                              accent={meta.accent}
                              onChange={(next) =>
                                setBoolDirect("interception", cfgInter, next)
                              }
                              onReset={() =>
                                setOverrideKey(selectedNode.id, "interception", undefined)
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
                          </div>
                        );
                      })()}

                      {/* Fate/Grand Order (MaaFgo) Direct Controls */}
                      {gameId === "FateGrandOrder" && (() => {
                        const cfgPreset = fgoCfg?.preset || "DailyFull";
                        const effectivePreset = has("preset")
                          ? String(overrides.preset ?? cfgPreset)
                          : cfgPreset;
                        const cfgGate = fgoCfg?.chaldea_gate_type || "Ember";
                        const effectiveGate = has("chaldea_gate_type")
                          ? String(overrides.chaldea_gate_type ?? cfgGate)
                          : cfgGate;
                        const cfgBattle = fgoCfg?.daily_battle ?? true;
                        const cfgApples = fgoCfg?.craft_blue_apples ?? true;
                        const cfgFp = fgoCfg?.free_fp_summon ?? true;
                        const cfgBox = fgoCfg?.claim_present_box ?? false;

                        return (
                          <div className="space-y-3">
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

                            <div className="space-y-0.5 pt-1 border-t border-[var(--border-subtle)]">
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
                                  setOverrideKey(
                                    selectedNode.id,
                                    "free_fp_summon",
                                    undefined
                                  )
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
                            </div>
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
            </div>

            {selectedNode.type !== "trigger" && (
              <div className="border-t border-[var(--border-hairline)] px-4 py-3">
                <button
                  type="button"
                  onClick={handleDeleteSelectedNode}
                  className="btn-press flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] text-[12px] font-medium text-[var(--danger-text)] hover:bg-[var(--danger-hover)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete node</span>
                </button>
              </div>
            )}
          </aside>
        )}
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
