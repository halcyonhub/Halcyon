import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
} from "lucide-react";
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
  GENSHIN_DOMAINS,
  HSR_INSTANCE_TYPES,
  HSR_STAGES_BY_TYPE,
  ZZZ_RESTORE_OPTIONS,
} from "../lib/gameOptions";
import {
  deleteRoutine,
  getBotConfig,
  getRoutineSchedule,
  saveRoutine,
  syncRoutineSchedule,
  type BetterGiSettings,
  type March7thSettings,
  type NodeStateEvent,
  type OneDragonSettings,
  type RoutineDocument,
  type RoutineEdge,
  type RoutineNode,
  type RoutineNodeStatus,
  type RoutineScheduleStatus,
  type ScheduleInfo,
} from "../lib/tauri";
import { GAMES, GAME_LIST, cn, type GameId } from "../lib/utils";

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
}

interface EffectiveStepSummary {
  primaryTarget: string;
  targetOverridden: boolean;
  tasks: Array<{ label: string; overridden: boolean }>;
}

function lookupGenshinDomainLabel(raw: string): string {
  if (!raw) return "Bot default domain";
  return GENSHIN_DOMAINS.find((d) => d.value === raw)?.label ?? raw;
}

function lookupHsrStageLabel(instType: string, instName: string): string {
  const typeLabel =
    HSR_INSTANCE_TYPES.find((t) => t.value === instType)?.label ?? instType;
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
  const tasks: Array<{ label: string; overridden: boolean }> = [];

  if (gameId === "GenshinImpact") {
    const cfg = configs.GenshinImpact;
    const rawDomain =
      "domain_name" in overrides
        ? String(overrides.domain_name ?? "")
        : cfg?.domain_name ?? "";
    const primaryTarget = `Domain: ${lookupGenshinDomainLabel(rawDomain)}`;

    const dailyOn =
      "auto_claim_daily_rewards" in overrides
        ? Boolean(overrides.auto_claim_daily_rewards)
        : cfg?.auto_claim_daily_rewards ?? true;
    if (dailyOn) {
      tasks.push({
        label: "Katheryne dailies",
        overridden: "auto_claim_daily_rewards" in overrides,
      });
    }

    const expOn =
      "auto_re_explore" in overrides
        ? Boolean(overrides.auto_re_explore)
        : cfg?.auto_re_explore ?? true;
    if (expOn) {
      tasks.push({
        label: "Expeditions",
        overridden: "auto_re_explore" in overrides,
      });
    }

    const guideOn =
      "training_guide_calc_runs" in overrides
        ? Boolean(overrides.training_guide_calc_runs)
        : cfg?.training_guide_calc_runs ?? true;
    if (guideOn) {
      tasks.push({
        label: "Auto Resin",
        overridden: "training_guide_calc_runs" in overrides,
      });
    }

    return {
      primaryTarget,
      targetOverridden: "domain_name" in overrides,
      tasks,
    };
  }

  if (gameId === "StarRail") {
    const cfg = configs.StarRail;
    const instType =
      "instance_type" in overrides
        ? String(overrides.instance_type ?? "")
        : cfg?.instance_type ?? "侵蚀隧洞";
    const instName =
      "instance_name" in overrides
        ? String(overrides.instance_name ?? "")
        : cfg?.instance_name ?? "";
    const primaryTarget = `Farm: ${lookupHsrStageLabel(instType, instName)}`;

    if (cfg?.daily_enable ?? true) {
      tasks.push({ label: "Daily training", overridden: false });
    }
    const duOn =
      "weekly_divergent_enable" in overrides
        ? Boolean(overrides.weekly_divergent_enable)
        : cfg?.weekly_divergent_enable ?? false;
    if (duOn) {
      tasks.push({
        label: "+ Divergent Univ.",
        overridden: "weekly_divergent_enable" in overrides,
      });
    }
    const eowOn =
      "echo_of_war_enable" in overrides
        ? Boolean(overrides.echo_of_war_enable)
        : cfg?.echo_of_war_enable ?? false;
    if (eowOn) {
      tasks.push({
        label: "+ Echo of War",
        overridden: "echo_of_war_enable" in overrides,
      });
    }
    const cwOn =
      "currencywars_enable" in overrides
        ? Boolean(overrides.currencywars_enable)
        : cfg?.currencywars_enable ?? false;
    if (cwOn) {
      tasks.push({
        label: "+ Currency Wars",
        overridden: "currencywars_enable" in overrides,
      });
    }
    const resOn =
      "use_reserved_trailblaze_power" in overrides
        ? Boolean(overrides.use_reserved_trailblaze_power)
        : cfg?.use_reserved_trailblaze_power ?? false;
    if (resOn) {
      tasks.push({
        label: "Reserved Power",
        overridden: "use_reserved_trailblaze_power" in overrides,
      });
    }

    return {
      primaryTarget,
      targetOverridden: "instance_type" in overrides || "instance_name" in overrides,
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
  const loopOn =
    "charge_plan_loop" in overrides
      ? Boolean(overrides.charge_plan_loop)
      : cfg?.charge_plan_loop ?? true;
  const restore =
    "restore_charge" in overrides
      ? String(overrides.restore_charge ?? "不使用")
      : cfg?.restore_charge ?? "不使用";
  const restoreLabel =
    ZZZ_RESTORE_OPTIONS.find((o) => o.value === restore)?.label ?? "Natural Battery";

  const primaryTarget = loopOn
    ? `Charge Plan (${restore === "不使用" ? "Natural Battery" : restoreLabel})`
    : "Daily errands (No charge loop)";

  if (appEnabled("coffee", true)) tasks.push({ label: "Coffee", overridden: false });
  if (appEnabled("scratch_card", true)) tasks.push({ label: "Scratch", overridden: false });
  if (appEnabled("hollow_zero", false)) {
    tasks.push({
      label: "+ Hollow Zero",
      overridden: "hollow_zero" in overrides,
    });
  }
  if (appEnabled("ridu_weekly", false)) {
    tasks.push({
      label: "+ Ridu Weekly",
      overridden: "ridu_weekly" in overrides,
    });
  }

  return {
    primaryTarget,
    targetOverridden: "charge_plan_loop" in overrides || "restore_charge" in overrides,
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
      <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-400">
        <ThinkingOrb variant="braille" color={accent ?? "#60a5fa"} />
        <span>Running</span>
      </span>
    );
  }
  if (status === "success") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-medium text-emerald-500">
        <CheckCircle2 className="h-2.5 w-2.5" />
        <span>Done</span>
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/35 bg-rose-500/12 px-1.5 py-0.5 text-[10px] font-medium text-rose-400">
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
    return "routine-node-running border-sky-400/80 ring-1 ring-sky-400/40";
  }
  if (status === "success") {
    return "border-emerald-500/60";
  }
  if (status === "failed") {
    return "border-rose-500/70";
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

function TriggerNodeCard({ data, selected }: NodeProps) {
  const mode = (data.mode as string) || "manual";
  const time = (data.time as string) || "04:00";
  const weekdays = (data.weekdays as number[]) || [1, 2, 3, 4, 5, 6];
  const liveStatus = data._status as RoutineNodeStatus | undefined;
  const liveDetail = data._detail as string | undefined;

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
        "w-[214px] rounded-xl border bg-[var(--bg-surface)] shadow-lg transition-all duration-150",
        nodeRingClass(selected, liveStatus)
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-sky-500/15 text-sky-400">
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
            ? "Manual Launch"
            : mode === "logon"
            ? "At Windows Sign-in"
            : "Scheduled Task"}
        </div>
        <div className="font-mono-tech mt-0.5 text-[10.5px] text-[var(--text-muted)] truncate">
          {liveDetail || scheduleSummary}
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        id="out"
        style={{ background: "#38bdf8" }}
      />
    </div>
  );
}

function ConditionNodeCard({ data, selected }: NodeProps) {
  const condType = (data.conditionType as string) || "day_of_week";
  const weekdays = (data.weekdays as number[]) || [0];
  const gameId = ((data.gameId as string) || "GenshinImpact") as GameId;
  const operator = (data.operator as string) || "gte";
  const threshold = Number(data.threshold ?? 160);
  const liveStatus = data._status as RoutineNodeStatus | undefined;
  const liveDetail = data._detail as string | undefined;

  const opSym =
    operator === "gt" ? ">" : operator === "lte" ? "≤" : operator === "lt" ? "<" : "≥";
  const staminaName =
    gameId === "GenshinImpact"
      ? "Resin"
      : gameId === "StarRail"
      ? "TB Power"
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
        "w-[228px] rounded-xl border bg-[var(--bg-surface)] shadow-lg transition-all duration-150",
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
          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-amber-500/15 text-amber-400">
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
            ? "HoYoLAB Stamina"
            : "Bot installed"}
        </div>
        <div className="font-mono-tech text-[10.5px] text-[var(--text-muted)] truncate">
          {liveDetail || summary}
        </div>
        <div className="flex items-center justify-end gap-2 pt-1 text-[9.5px] font-medium">
          <span className="text-emerald-500">True ▸</span>
          <span className="text-amber-500">False ▸</span>
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        id="true"
        style={{ top: "36%", background: "#10b981" }}
      />
      <Handle
        type="source"
        position={Position.Right}
        id="false"
        style={{ top: "74%", background: "#f59e0b" }}
      />
    </div>
  );
}

function GameNodeCard({ data, selected }: NodeProps) {
  const gameId = ((data.gameId as string) || "GenshinImpact") as GameId;
  const meta = GAMES[gameId] ?? GAMES.GenshinImpact;
  const overrides = (data.overrides as Record<string, unknown>) || {};
  const overrideCount = Object.keys(overrides).length;
  const cleanup = (data.cleanup as string) || "close";
  const liveStatus = data._status as RoutineNodeStatus | undefined;
  const liveDetail = data._detail as string | undefined;
  const summary = data._summary as EffectiveStepSummary | undefined;

  return (
    <div
      className={cn(
        "w-[258px] rounded-xl border bg-[var(--bg-surface)] shadow-lg transition-all duration-150",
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
          <div className="font-mono-tech text-[10.5px] text-sky-400 truncate">
            {liveDetail}
          </div>
        ) : (
          summary && (
            <>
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

              {summary.tasks.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {summary.tasks.slice(0, 4).map((t) => (
                    <span
                      key={t.label}
                      style={
                        t.overridden
                          ? {
                              borderColor: `${meta.accent}55`,
                              backgroundColor: `${meta.accent}16`,
                              color: meta.accent,
                            }
                          : undefined
                      }
                      className={cn(
                        "rounded border px-1.5 py-0.5 text-[9.5px] leading-none",
                        !t.overridden &&
                          "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)]"
                      )}
                    >
                      {t.label}
                    </span>
                  ))}
                </div>
              )}
            </>
          )
        )}

        {/* Footer: Auto-screenshot + Cleanup */}
        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-1.5 text-[9.5px] text-[var(--text-subtle)]">
          <span className="inline-flex items-center gap-1">
            <Camera className="h-2.5 w-2.5 text-emerald-500/80" />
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
        style={{ top: "74%", background: "#f43f5e" }}
      />
    </div>
  );
}

function ActionNodeCard({ data, selected }: NodeProps) {
  const actionType = (data.actionType as string) || "close_all";
  const skipOnFailure = data.skipOnFailure !== false;
  const info = ACTION_LABELS[actionType] ?? ACTION_LABELS.close_all;
  const liveStatus = data._status as RoutineNodeStatus | undefined;
  const liveDetail = data._detail as string | undefined;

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
        "w-[218px] rounded-xl border bg-[var(--bg-surface)] shadow-lg transition-all duration-150",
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
          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-violet-500/15 text-violet-400">
            <Icon className="h-3 w-3" />
          </span>
          <span className="text-[12px] font-medium text-[var(--text-primary)] truncate">
            End Action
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
          <div className="inline-flex items-center gap-1 text-[10px] text-emerald-500">
            <ShieldCheck className="h-3 w-3" />
            <span>Safe: skips on failure</span>
          </div>
        )}
      </div>
    </div>
  );
}

const NODE_TYPES = {
  trigger: TriggerNodeCard,
  condition: ConditionNodeCard,
  game: GameNodeCard,
  action: ActionNodeCard,
};

/* ===========================
   SMALL INSPECTOR HELPERS
=========================== */

function OverrideToggleRow({
  label,
  inheritedValue,
  active,
  value,
  onToggleActive,
  onToggleValue,
}: {
  label: string;
  inheritedValue?: boolean;
  active: boolean;
  value: boolean;
  onToggleActive: () => void;
  onToggleValue: (next: boolean) => void;
}) {
  return (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 px-2.5 py-2">
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-[11.5px] text-[var(--text-secondary)] cursor-pointer select-none min-w-0">
          <input
            type="checkbox"
            checked={active}
            onChange={onToggleActive}
            className="h-3.5 w-3.5 rounded accent-[var(--btn-primary-bg)]"
          />
          <span className="truncate">{label}</span>
        </label>
        {active ? (
          <button
            type="button"
            onClick={() => onToggleValue(!value)}
            className={cn(
              "btn-press rounded-md px-2 py-0.5 text-[10.5px] font-medium border shrink-0",
              value
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-400"
                : "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-muted)]"
            )}
          >
            {value ? "ON" : "OFF"}
          </button>
        ) : (
          <span className="font-mono-tech text-[10px] text-[var(--text-subtle)] shrink-0">
            {inheritedValue === undefined
              ? "Inherit"
              : `Inherit · ${inheritedValue ? "ON" : "OFF"}`}
          </span>
        )}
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
  liveNodeStates: Record<string, NodeStateEvent>;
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
  liveNodeStates,
  sidebarOpen,
  onToggleSidebar,
  onRunRoutine,
  onStopRun,
  schedule,
  onScheduleUpdated,
}: RoutinesViewProps) {
  const { fitView } = useReactFlow();
  const [activeSubTab, setActiveSubTab] = useState<"builder" | "schedule">("builder");
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement | null>(null);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const appearanceRef = useRef<HTMLDivElement | null>(null);
  const [botConfigs, setBotConfigs] = useState<LoadedBotConfigs>({
    GenshinImpact: null,
    StarRail: null,
    ZenlessZoneZero: null,
  });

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
  const [routineColor, setRoutineColor] = useState<string>("#60a5fa");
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
    ]).then(([gi, hsr, zzz]) => {
      if (!active) return;
      setBotConfigs({
        GenshinImpact: gi?.settings ?? null,
        StarRail: hsr?.settings ?? null,
        ZenlessZoneZero: zzz?.settings ?? null,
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
    getRoutineSchedule(selectedRoutine.id)
      .then(setSchedStatus)
      .catch(() => setSchedStatus(null));
    window.setTimeout(() => {
      fitView({ padding: 0.14, maxZoom: 1.05, duration: 220 });
    }, 60);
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

  const displayNodes = useMemo(() => {
    return nodes.map((n) => {
      const live =
        selectedRoutine && liveNodeStates[`${selectedRoutine.id}:${n.id}`];
      const summary =
        n.type === "game"
          ? computeEffectiveGameSummary(
              ((n.data.gameId as string) || "GenshinImpact") as GameId,
              (n.data.overrides as Record<string, unknown>) || {},
              botConfigs
            )
          : undefined;
      return {
        ...n,
        data: {
          ...n.data,
          _status: live?.status,
          _detail: live?.detail ?? undefined,
          _summary: summary,
        },
      };
    });
  }, [nodes, liveNodeStates, selectedRoutine, botConfigs]);

  const displayEdges = useMemo(() => {
    return edges.map((e) => {
      const srcLive =
        selectedRoutine && liveNodeStates[`${selectedRoutine.id}:${e.source}`];
      const tgtLive =
        selectedRoutine && liveNodeStates[`${selectedRoutine.id}:${e.target}`];
      const activeEdge =
        isThisRoutineRunning &&
        (srcLive?.status === "running" ||
          (srcLive?.status === "success" && tgtLive?.status === "running"));
      const isFailureWire = e.sourceHandle === "failure";
      const isTrueWire = e.sourceHandle === "true";
      const isFalseWire = e.sourceHandle === "false";

      return {
        ...e,
        animated: activeEdge,
        style: {
          stroke: activeEdge
            ? "#60a5fa"
            : isFailureWire
            ? "#f43f5e"
            : isTrueWire
            ? "#10b981"
            : isFalseWire
            ? "#f59e0b"
            : "var(--border-strong)",
          strokeWidth: activeEdge ? 2.4 : 1.75,
        },
      };
    });
  }, [edges, isThisRoutineRunning, liveNodeStates, selectedRoutine]);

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
        color: "#e5b84b",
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
        color: "#60a5fa",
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
    const maxX = nodes.reduce((m, n) => Math.max(m, n.position.x), 40);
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
      position: { x: maxX + 295, y: 150 },
      data,
    };
    setNodes((nds) => [...nds, newNode]);
    setSelectedNodeId(id);
    setDirty(true);
    window.setTimeout(
      () => fitView({ padding: 0.14, maxZoom: 1.05, duration: 220 }),
      40
    );
  };

  const handleAutoLayout = () => {
    const trigger = nodes.find((n) => n.type === "trigger") ?? nodes[0];
    if (!trigger) return;

    // Topological BFS ordering starting from trigger
    const order: string[] = [];
    const layerOf = new Map<string, number>();
    const queue: string[] = [trigger.id];
    layerOf.set(trigger.id, 0);

    while (queue.length > 0) {
      const cur = queue.shift()!;
      order.push(cur);
      const curLayer = layerOf.get(cur) ?? 0;
      for (const e of edges) {
        if (e.source === cur && !layerOf.has(e.target)) {
          layerOf.set(e.target, curLayer + 1);
          queue.push(e.target);
        }
      }
    }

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

    // For linear chains (>3 nodes), use a compact diagonal 2-row cascade so it fills the canvas at ~100% zoom!
    const laidOut = nodes.map((n) => {
      if (isLinearChain && order.length >= 4) {
        const idx = order.indexOf(n.id);
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        return {
          ...n,
          position: {
            x: 40 + col * 310 + row * 120,
            y: 60 + row * 210 + col * 36,
          },
        };
      }
      const l = layerOf.get(n.id) ?? 0;
      const siblings = byLayer.get(l) ?? [n];
      const idx = siblings.findIndex((s) => s.id === n.id);
      const yOffset = (idx - (siblings.length - 1) / 2) * 185;
      return {
        ...n,
        position: { x: 40 + l * 300, y: 180 + yOffset },
      };
    });

    setNodes(laidOut);
    setDirty(true);
    window.setTimeout(
      () => fitView({ padding: 0.16, maxZoom: 1.05, duration: 260 }),
      40
    );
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
              <div className="animate-modal-enter absolute left-0 top-[calc(100%+8px)] z-50 w-[300px] overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2 shadow-2xl">
                  <div className="flex items-center justify-between px-2 py-1">
                    <span className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-[var(--text-subtle)]">
                      Saved Routines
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
                                  <Star className="h-3 w-3 shrink-0 text-amber-400 fill-amber-400" />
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
                    <div className="px-2 pb-1 text-[10px] font-medium uppercase tracking-[0.06em] text-[var(--text-subtle)]">
                      Quick Templates
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCreateRoutine("fast")}
                        className="btn-press flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      >
                        <Zap className="h-3 w-3 text-sky-400" />
                        <span>Fast Dailies</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCreateRoutine("sunday")}
                        className="btn-press flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      >
                        <CalendarClock className="h-3 w-3 text-amber-400" />
                        <span>Weeklies</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
          </div>

          {dirty && (
            <span className="rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-medium text-amber-400">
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
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
            >
              <Play className="h-3 w-3 fill-current" />
              <span>Run Routine</span>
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
      /* Full-Bleed Graph Canvas */
      <div className="relative flex-1 min-h-0 halcyon-flow">
        <ReactFlow
          nodes={displayNodes}
          edges={displayEdges}
          nodeTypes={NODE_TYPES}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeDragStop={() => setDirty(true)}
          onNodesDelete={() => setDirty(true)}
          onEdgesDelete={() => setDirty(true)}
          onConnect={onConnect}
          onNodeClick={(_, node) => setSelectedNodeId(node.id)}
          onPaneClick={() => setSelectedNodeId(null)}
          connectionLineType={ConnectionLineType.SmoothStep}
          fitView
          fitViewOptions={{ padding: 0.14, maxZoom: 1.05 }}
          proOptions={{ hideAttribution: true }}
          deleteKeyCode={["Delete", "Backspace"]}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={20}
            size={1.2}
            color="var(--border-strong)"
          />
          <Controls showInteractive={false} position="bottom-left" />
        </ReactFlow>

        {/* Bottom Floating Toolbar (cleanly offset from bottom-left zoom controls) */}
        <div className="pointer-events-none absolute inset-x-0 bottom-3.5 z-10 flex justify-center pl-14 pr-4">
          <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 p-1.5 shadow-2xl backdrop-blur-md">
            <button
              type="button"
              onClick={() => handleAddNode("game")}
              className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] whitespace-nowrap"
            >
              <Gamepad2 className="h-3.5 w-3.5 text-amber-400" />
              <span>+ Game</span>
            </button>
            <button
              type="button"
              onClick={() => handleAddNode("condition")}
              className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] whitespace-nowrap"
            >
              <GitBranch className="h-3.5 w-3.5 text-emerald-400" />
              <span>+ Condition</span>
            </button>
            <button
              type="button"
              onClick={() => handleAddNode("action")}
              className="btn-press inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] whitespace-nowrap"
            >
              <Flag className="h-3.5 w-3.5 text-violet-400" />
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

        {/* Floating Slide-Over Node Inspector (never squishes the canvas!) */}
        {selectedNode && (
          <aside className="animate-panel-enter absolute right-3 top-3 bottom-3 z-20 flex w-[300px] flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)]/96 shadow-2xl backdrop-blur-md">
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

                    <label className="flex items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[12px] text-[var(--text-secondary)] cursor-pointer">
                      <span>Default routine (Overview quick-run)</span>
                      <input
                        type="checkbox"
                        checked={isDefault}
                        onChange={(e) => {
                          setIsDefault(e.target.checked);
                          setDirty(true);
                        }}
                        className="h-3.5 w-3.5 accent-[var(--btn-primary-bg)]"
                      />
                    </label>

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
                    <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11.5px] font-medium text-[var(--text-primary)]">
                          Windows Task Scheduler
                        </span>
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[10px]",
                            schedStatus?.registered
                              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-400"
                              : "border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-subtle)]"
                          )}
                        >
                          {schedStatus?.registered ? schedStatus.state : "Not synced"}
                        </span>
                      </div>
                      <p className="font-mono-tech text-[10px] text-[var(--text-subtle)] truncate">
                        {schedStatus?.task_name ?? `HalcyonRoutine_${selectedRoutine?.id}`}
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
                            ? "Remove scheduled task"
                            : "Sync schedule to Windows"}
                        </span>
                      </button>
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
                          { value: "stamina", label: "HoYoLAB Stamina", sublabel: "Check live Resin / TB Power / Battery" },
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
                                    ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-400"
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
                          options={GAME_LIST.map((g) => ({
                            value: g.id,
                            label: g.name,
                            sublabel: g.botName,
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
                const giCfg = botConfigs.GenshinImpact;
                const hsrCfg = botConfigs.StarRail;
                const zzzCfg = botConfigs.ZenlessZoneZero;
                const zzzAppVal = (id: string) =>
                  zzzCfg?.apps.find((a) => a.app_id === id)?.enabled;

                return (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-medium text-[var(--text-muted)]">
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
                        options={GAME_LIST.map((g) => ({
                          value: g.id,
                          label: g.name,
                          sublabel: g.botName,
                        }))}
                      />
                    </div>

                    {/* Built-in runner guarantee box */}
                    <div className="flex items-start gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/8 px-2.5 py-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      <Camera className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      <span>
                        Runs via <span className="font-mono-tech">run_gacha_dailies.ps1</span> — automatically captures completion screenshots, records logs, and restores overrides after finishing.
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-medium text-[var(--text-muted)]">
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

                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[11.5px] font-medium text-[var(--text-primary)]">
                          Per-step overrides
                        </span>
                        <span className="text-[10px] text-[var(--text-subtle)]">
                          Unchecked = Config tab
                        </span>
                      </div>

                      {/* Genshin Impact (BetterGI) Overrides */}
                      {gameId === "GenshinImpact" && (
                        <div className="space-y-2">
                          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-2.5 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <label className="flex items-center gap-2 text-[11.5px] text-[var(--text-secondary)] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={has("domain_name")}
                                  onChange={() =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "domain_name",
                                      has("domain_name")
                                        ? undefined
                                        : giCfg?.domain_name || GENSHIN_DOMAINS[0].value
                                    )
                                  }
                                  className="h-3.5 w-3.5 accent-[var(--btn-primary-bg)]"
                                />
                                <span>Target domain</span>
                              </label>
                              {!has("domain_name") && (
                                <span className="font-mono-tech text-[10px] text-[var(--text-subtle)] truncate max-w-[120px]">
                                  {lookupGenshinDomainLabel(giCfg?.domain_name ?? "")}
                                </span>
                              )}
                            </div>
                            {has("domain_name") && (
                              <DomainPickerField
                                value={(overrides.domain_name as string) || ""}
                                accent={meta.accent}
                                title="Override Genshin Domain"
                                options={GENSHIN_DOMAINS}
                                onChange={(v) =>
                                  setOverrideKey(selectedNode.id, "domain_name", v)
                                }
                              />
                            )}
                          </div>

                          <OverrideToggleRow
                            label="Training Guide auto-runs"
                            inheritedValue={giCfg?.training_guide_calc_runs}
                            active={has("training_guide_calc_runs")}
                            value={Boolean(overrides.training_guide_calc_runs)}
                            onToggleActive={() =>
                              setOverrideKey(
                                selectedNode.id,
                                "training_guide_calc_runs",
                                has("training_guide_calc_runs") ? undefined : true
                              )
                            }
                            onToggleValue={(v) =>
                              setOverrideKey(
                                selectedNode.id,
                                "training_guide_calc_runs",
                                v
                              )
                            }
                          />
                          <OverrideToggleRow
                            label="Auto-claim daily rewards"
                            inheritedValue={giCfg?.auto_claim_daily_rewards}
                            active={has("auto_claim_daily_rewards")}
                            value={Boolean(overrides.auto_claim_daily_rewards)}
                            onToggleActive={() =>
                              setOverrideKey(
                                selectedNode.id,
                                "auto_claim_daily_rewards",
                                has("auto_claim_daily_rewards") ? undefined : true
                              )
                            }
                            onToggleValue={(v) =>
                              setOverrideKey(
                                selectedNode.id,
                                "auto_claim_daily_rewards",
                                v
                              )
                            }
                          />
                          <OverrideToggleRow
                            label="Auto re-dispatch expeditions"
                            inheritedValue={giCfg?.auto_re_explore}
                            active={has("auto_re_explore")}
                            value={Boolean(overrides.auto_re_explore)}
                            onToggleActive={() =>
                              setOverrideKey(
                                selectedNode.id,
                                "auto_re_explore",
                                has("auto_re_explore") ? undefined : true
                              )
                            }
                            onToggleValue={(v) =>
                              setOverrideKey(selectedNode.id, "auto_re_explore", v)
                            }
                          />
                          <OverrideToggleRow
                            label="Specify custom resin usage"
                            inheritedValue={giCfg?.specify_resin_use}
                            active={has("specify_resin_use")}
                            value={Boolean(overrides.specify_resin_use)}
                            onToggleActive={() =>
                              setOverrideKey(
                                selectedNode.id,
                                "specify_resin_use",
                                has("specify_resin_use") ? undefined : true
                              )
                            }
                            onToggleValue={(v) =>
                              setOverrideKey(selectedNode.id, "specify_resin_use", v)
                            }
                          />
                        </div>
                      )}

                      {/* Honkai: Star Rail (March7thAssistant) Overrides */}
                      {gameId === "StarRail" && (() => {
                        const instType =
                          (overrides.instance_type as string) ||
                          hsrCfg?.instance_type ||
                          "侵蚀隧洞";
                        const stages = HSR_STAGES_BY_TYPE[instType] ?? [];
                        return (
                          <div className="space-y-2">
                            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-2.5 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <label className="flex items-center gap-2 text-[11.5px] text-[var(--text-secondary)] cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={has("instance_type")}
                                    onChange={() => {
                                      if (has("instance_type")) {
                                        const next = { ...overrides };
                                        delete next.instance_type;
                                        delete next.instance_name;
                                        updateNodeData(selectedNode.id, {
                                          overrides: next,
                                        });
                                      } else {
                                        setOverrideKey(
                                          selectedNode.id,
                                          "instance_type",
                                          hsrCfg?.instance_type || "侵蚀隧洞"
                                        );
                                      }
                                    }}
                                    className="h-3.5 w-3.5 accent-[var(--btn-primary-bg)]"
                                  />
                                  <span>Target stage</span>
                                </label>
                                {!has("instance_type") && (
                                  <span className="font-mono-tech text-[10px] text-[var(--text-subtle)] truncate max-w-[125px]">
                                    {lookupHsrStageLabel(
                                      hsrCfg?.instance_type ?? "",
                                      hsrCfg?.instance_name ?? ""
                                    )}
                                  </span>
                                )}
                              </div>
                              {has("instance_type") && (
                                <div className="space-y-2">
                                  <HalcyonSelect
                                    className="sm:w-full"
                                    value={instType}
                                    options={HSR_INSTANCE_TYPES}
                                    onChange={(v) => {
                                      const firstStage =
                                        HSR_STAGES_BY_TYPE[v]?.[0]?.value ?? "";
                                      updateNodeData(selectedNode.id, {
                                        overrides: {
                                          ...overrides,
                                          instance_type: v,
                                          instance_name: firstStage,
                                        },
                                      });
                                    }}
                                  />
                                  {stages.length > 0 && (
                                    <DomainPickerField
                                      value={(overrides.instance_name as string) || ""}
                                      accent={meta.accent}
                                      title="Override HSR Stage"
                                      options={stages}
                                      onChange={(v) =>
                                        setOverrideKey(
                                          selectedNode.id,
                                          "instance_name",
                                          v
                                        )
                                      }
                                    />
                                  )}
                                </div>
                              )}
                            </div>

                            <OverrideToggleRow
                              label="Divergent Universe (weekly)"
                              inheritedValue={hsrCfg?.weekly_divergent_enable}
                              active={has("weekly_divergent_enable")}
                              value={Boolean(overrides.weekly_divergent_enable)}
                              onToggleActive={() =>
                                setOverrideKey(
                                  selectedNode.id,
                                  "weekly_divergent_enable",
                                  has("weekly_divergent_enable") ? undefined : true
                                )
                              }
                              onToggleValue={(v) =>
                                setOverrideKey(
                                  selectedNode.id,
                                  "weekly_divergent_enable",
                                  v
                                )
                              }
                            />
                            <OverrideToggleRow
                              label="Echo of War (weekly)"
                              inheritedValue={hsrCfg?.echo_of_war_enable}
                              active={has("echo_of_war_enable")}
                              value={Boolean(overrides.echo_of_war_enable)}
                              onToggleActive={() =>
                                setOverrideKey(
                                  selectedNode.id,
                                  "echo_of_war_enable",
                                  has("echo_of_war_enable") ? undefined : true
                                )
                              }
                              onToggleValue={(v) =>
                                setOverrideKey(
                                  selectedNode.id,
                                  "echo_of_war_enable",
                                  v
                                )
                              }
                            />
                            <OverrideToggleRow
                              label="Currency Wars"
                              inheritedValue={hsrCfg?.currencywars_enable}
                              active={has("currencywars_enable")}
                              value={Boolean(overrides.currencywars_enable)}
                              onToggleActive={() =>
                                setOverrideKey(
                                  selectedNode.id,
                                  "currencywars_enable",
                                  has("currencywars_enable") ? undefined : true
                                )
                              }
                              onToggleValue={(v) =>
                                setOverrideKey(
                                  selectedNode.id,
                                  "currencywars_enable",
                                  v
                                )
                              }
                            />
                            <OverrideToggleRow
                              label="Use Reserved Trailblaze Power"
                              inheritedValue={hsrCfg?.use_reserved_trailblaze_power}
                              active={has("use_reserved_trailblaze_power")}
                              value={Boolean(overrides.use_reserved_trailblaze_power)}
                              onToggleActive={() =>
                                setOverrideKey(
                                  selectedNode.id,
                                  "use_reserved_trailblaze_power",
                                  has("use_reserved_trailblaze_power")
                                    ? undefined
                                    : true
                                )
                              }
                              onToggleValue={(v) =>
                                setOverrideKey(
                                  selectedNode.id,
                                  "use_reserved_trailblaze_power",
                                  v
                                )
                              }
                            />
                          </div>
                        );
                      })()}

                      {/* ZZZ (OneDragon) Overrides */}
                      {gameId === "ZenlessZoneZero" && (
                        <div className="space-y-2">
                          <OverrideToggleRow
                            label="Hollow Zero / Lost Void"
                            inheritedValue={zzzAppVal("hollow_zero") ?? zzzAppVal("lost_void")}
                            active={has("hollow_zero")}
                            value={Boolean(overrides.hollow_zero)}
                            onToggleActive={() =>
                              setOverrideKey(
                                selectedNode.id,
                                "hollow_zero",
                                has("hollow_zero") ? undefined : true
                              )
                            }
                            onToggleValue={(v) =>
                              setOverrideKey(selectedNode.id, "hollow_zero", v)
                            }
                          />
                          <OverrideToggleRow
                            label="Ridu Weekly rewards"
                            inheritedValue={zzzAppVal("ridu_weekly")}
                            active={has("ridu_weekly")}
                            value={Boolean(overrides.ridu_weekly)}
                            onToggleActive={() =>
                              setOverrideKey(
                                selectedNode.id,
                                "ridu_weekly",
                                has("ridu_weekly") ? undefined : true
                              )
                            }
                            onToggleValue={(v) =>
                              setOverrideKey(selectedNode.id, "ridu_weekly", v)
                            }
                          />
                          <OverrideToggleRow
                            label="Charge Plan loop"
                            inheritedValue={zzzCfg?.charge_plan_loop}
                            active={has("charge_plan_loop")}
                            value={Boolean(overrides.charge_plan_loop)}
                            onToggleActive={() =>
                              setOverrideKey(
                                selectedNode.id,
                                "charge_plan_loop",
                                has("charge_plan_loop") ? undefined : true
                              )
                            }
                            onToggleValue={(v) =>
                              setOverrideKey(selectedNode.id, "charge_plan_loop", v)
                            }
                          />
                          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-2.5 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <label className="flex items-center gap-2 text-[11.5px] text-[var(--text-secondary)] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={has("restore_charge")}
                                  onChange={() =>
                                    setOverrideKey(
                                      selectedNode.id,
                                      "restore_charge",
                                      has("restore_charge")
                                        ? undefined
                                        : zzzCfg?.restore_charge || "不使用"
                                    )
                                  }
                                  className="h-3.5 w-3.5 accent-[var(--btn-primary-bg)]"
                                />
                                <span>Restore Charge</span>
                              </label>
                              {!has("restore_charge") && (
                                <span className="font-mono-tech text-[10px] text-[var(--text-subtle)]">
                                  {ZZZ_RESTORE_OPTIONS.find(
                                    (o) => o.value === (zzzCfg?.restore_charge ?? "不使用")
                                  )?.label ?? "Inherit"}
                                </span>
                              )}
                            </div>
                            {has("restore_charge") && (
                              <HalcyonSelect
                                className="sm:w-full"
                                value={(overrides.restore_charge as string) || "不使用"}
                                options={ZZZ_RESTORE_OPTIONS}
                                onChange={(v) =>
                                  setOverrideKey(selectedNode.id, "restore_charge", v)
                                }
                              />
                            )}
                          </div>
                        </div>
                      )}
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
                      <label className="flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/8 p-3 text-[11.5px] text-[var(--text-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={skipOnFailure}
                          onChange={(e) =>
                            updateNodeData(selectedNode.id, {
                              skipOnFailure: e.target.checked,
                            })
                          }
                          className="mt-0.5 h-3.5 w-3.5 accent-emerald-500"
                        />
                        <span>
                          <strong className="font-medium text-[var(--text-primary)]">
                            Skip Sleep/Shutdown if any game failed
                          </strong>{" "}
                          so you can inspect errors instead of waking to a powered-off PC.
                        </span>
                      </label>
                    )}
                  </>
                );
              })()}
            </div>

            {selectedNode.type !== "trigger" && (
              <div className="border-t border-[var(--border-hairline)] p-3">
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
