import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { RotateCcw, Save, AlertCircle, FileCode2, ChevronDown } from "./icons";
import { halcyonToast } from "../lib/halcyonToast";
import {
  DomainPickerField,
  HalcyonSelect,
  type DomainOption,
  type SelectOption,
} from "./HalcyonSelect";
import { FgoBattlePlanEditor } from "./FgoBattlePlanEditor";
import { PixelLoader } from "./PixelLoader";
import { gentleEase } from "../lib/motion";
import {
  ARKNIGHTS_IS_THEMES,
  ARKNIGHTS_SERVERS,
  ARKNIGHTS_STAGES,
  ENDFIELD_AFTER_FINISH,
  ENDFIELD_CONTROLLER_MODES,
  ENDFIELD_PRESETS,
  ENDFIELD_PROTOCOL_RUNS,
  FGO_AFTER_FINISH,
  FGO_APPLE_REFILLS,
  FGO_BATTLE_MODES,
  FGO_CARD_STRATEGIES,
  FGO_CHALDEA_GATE_TYPES,
  FGO_CONNECT_METHODS,
  FGO_DPS_SLOTS,
  FGO_FILL_PRIORITIES,
  FGO_PRESETS,
  FGO_RESOURCE_PACKS,
  FGO_RUN_COUNTS,
  FGO_SUPPORT_MODES,
  GENSHIN_DOMAINS,
  HSR_AFTER_FINISH,
  HSR_CALYX_REGIONS,
  HSR_INSTANCE_TYPES,
  HSR_STAGES_BY_TYPE,
  NIKKE_SERVERS,
  ZZZ_APP_LABELS,
  ZZZ_CHARGE_CATEGORIES,
  ZZZ_RESTORE_OPTIONS,
  ZZZ_STAGES_BY_CATEGORY,
  decodeZzzStageValue,
  encodeZzzStageValue,
} from "../lib/gameOptions";
import {
  getBotConfig,
  saveBotConfig,
  type BetterGiSettings,
  type FgoBattlePlanSummary,
  type MaaEndSettings,
  type MaaFgoSettings,
  type MaaSettings,
  type March7thSettings,
  type NkasSettings,
  type OneDragonSettings,
} from "../lib/tauri";
import { GAMES, cn, type GameId } from "../lib/utils";

/* ===========================
   SHARED SETTING ROW PRIMITIVES
=========================== */

function LabelWithInfo({
  title,
  info,
}: {
  title: string;
  info?: string;
}) {
  return (
    <div className="min-w-0 flex-1">
      <div className="text-[13px] font-medium text-[var(--text-primary)]">
        {title}
      </div>
      {info && (
        <p className="m-0 mt-0.5 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
          {info}
        </p>
      )}
    </div>
  );
}

function ToggleRow({
  title,
  info,
  checked,
  onToggle,
}: {
  title: string;
  info?: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="row-interactive flex items-center justify-between gap-4 px-4 py-2.5">
      <LabelWithInfo title={title} info={info} />
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={onToggle}
        className={cn(
          "btn-press group/sw relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150",
          checked
            ? "border-[var(--switch-on-bg)] bg-[var(--switch-on-bg)] hover:brightness-105"
            : "border-[var(--border-strong)] bg-[var(--bg-sidebar)] hover:border-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
        )}
      >
        <span
          className={cn(
            "switch-thumb inline-block h-3.5 w-3.5 rounded-full group-hover/sw:scale-105",
            checked
              ? "translate-x-[18px] bg-[var(--switch-thumb-on)]"
              : "translate-x-[2px] bg-[var(--text-subtle)] group-hover/sw:bg-[var(--text-secondary)]"
          )}
        />
      </button>
    </div>
  );
}

function InputRow({
  title,
  info,
  value,
  type = "text",
  placeholder,
  mono = false,
  onChange,
}: {
  title: string;
  info?: string;
  value: string | number;
  type?: "text" | "number";
  placeholder?: string;
  mono?: boolean;
  onChange: (val: string) => void;
}) {
  return (
    <div className="row-interactive flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
      <LabelWithInfo title={title} info={info} />
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "h-8 w-full sm:w-[268px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none transition-colors duration-150 hover:border-[var(--border-strong)] focus:border-[var(--border-strong)]",
          mono ? "font-mono-tech" : ""
        )}
      />
    </div>
  );
}

function SelectRow({
  title,
  info,
  value,
  options,
  onChange,
}: {
  title: string;
  info?: string;
  value: string;
  options: SelectOption[];
  onChange: (val: string) => void;
}) {
  return (
    <div className="row-interactive flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
      <LabelWithInfo title={title} info={info} />
      <HalcyonSelect value={value} options={options} onChange={onChange} />
    </div>
  );
}

function DomainRow({
  title,
  info,
  accent,
  pickerTitle,
  value,
  options,
  onChange,
}: {
  title: string;
  info?: string;
  accent: string;
  pickerTitle: string;
  value: string;
  options: DomainOption[];
  onChange: (val: string) => void;
}) {
  return (
    <div className="row-interactive flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
      <LabelWithInfo title={title} info={info} />
      <DomainPickerField
        value={value}
        accent={accent}
        title={pickerTitle}
        options={options}
        onChange={onChange}
      />
    </div>
  );
}

function SectionCard({
  title,
  accent: _accent,
  defaultOpen = true,
  children,
}: {
  title: string;
  accent: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  void _accent;
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="surface-card overflow-hidden rounded-xl border-white/[0.06]">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="row-interactive flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left"
      >
        <h3 className="text-[13px] font-medium tracking-[-0.01em] text-[var(--text-primary)]">
          {title}
        </h3>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] transition-transform duration-200 ease-[var(--ease-out)]",
            open ? "" : "-rotate-90"
          )}
        />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="body"
            initial={{ opacity: 0, height: 0 }}
            animate={{
              opacity: 1,
              height: "auto",
              transition: {
                height: { duration: 0.22, ease: gentleEase },
                opacity: { duration: 0.18, delay: 0.03, ease: gentleEase },
              },
            }}
            exit={{
              opacity: 0,
              height: 0,
              transition: {
                opacity: { duration: 0.12, ease: "easeOut" },
                height: { duration: 0.18, ease: gentleEase },
              },
            }}
            className="overflow-hidden"
          >
            <div className="border-t border-[var(--border-hairline)] divide-y divide-[var(--border-subtle)]">
              {children}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

function CollapsibleSectionCard({
  title,
  subtitle,
  defaultOpen = false,
  children,
}: {
  title: string;
  subtitle?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="surface-card overflow-hidden rounded-xl border-white/[0.06]">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="row-interactive flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] transition-transform duration-200 ease-[var(--ease-out)]",
              open ? "" : "-rotate-90"
            )}
          />
          <span className="text-[13px] font-medium tracking-[-0.01em] text-[var(--text-secondary)]">
            {title}
          </span>
          {subtitle && (
            <span className="text-[11.5px] text-[var(--text-subtle)] truncate">
              · {subtitle}
            </span>
          )}
        </div>
        <span className="shrink-0 text-[11px] text-[var(--text-subtle)]">
          {open ? "Hide" : "Show"}
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="body"
            initial={{ opacity: 0, height: 0 }}
            animate={{
              opacity: 1,
              height: "auto",
              transition: {
                height: { duration: 0.22, ease: gentleEase },
                opacity: { duration: 0.18, delay: 0.03, ease: gentleEase },
              },
            }}
            exit={{
              opacity: 0,
              height: 0,
              transition: {
                opacity: { duration: 0.12, ease: "easeOut" },
                height: { duration: 0.18, ease: gentleEase },
              },
            }}
            className="overflow-hidden"
          >
            <div className="border-t border-[var(--border-hairline)] divide-y divide-[var(--border-subtle)]">
              {children}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

export function GameSettingsTab({ gameId }: { gameId: GameId }) {
  const meta = GAMES[gameId];
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exists, setExists] = useState(false);
  const [configPath, setConfigPath] = useState("");
  const [original, setOriginal] = useState<unknown>(null);
  const [draft, setDraft] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [fgoPlans, setFgoPlans] = useState<FgoBattlePlanSummary[]>([]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    getBotConfig(gameId)
      .then((res) => {
        if (!active) return;
        setExists(res.exists);
        setConfigPath(res.path);
        setOriginal(res.settings);
        setDraft(res.settings);
      })
      .catch((err) => {
        if (!active) return;
        setError(typeof err === "string" ? err : "Failed to load bot config");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [gameId]);

  const originalJson = useMemo(
    () => (original !== null ? JSON.stringify(original) : null),
    [original]
  );

  const dirty = useMemo(
    () =>
      originalJson !== null &&
      draft !== null &&
      originalJson !== JSON.stringify(draft),
    [originalJson, draft]
  );

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await saveBotConfig(gameId, draft);
      setOriginal(draft);
      halcyonToast.success(`${meta.botName} config saved`, {
        category: "Config",
        description: `Updated automation settings for ${meta.name}.`,
      });
    } catch (err) {
      halcyonToast.error(`Could not save ${meta.botName} config`, {
        category: "Config",
        description:
          typeof err === "string" && err.trim()
            ? err
            : `Failed to write ${meta.botName} configuration to disk.`,
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="mt-5 space-y-3 pb-6">
        {[0, 1, 2].map((n) => (
          <div
            key={n}
            className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3"
          >
            <div className="skeleton-box h-4 w-36 rounded" />
            <div className="skeleton-box h-3 w-full rounded" />
            <div className="skeleton-box h-3 w-3/4 rounded" />
          </div>
        ))}
      </div>
    );
  }

  if (error || !exists || !draft) {
    return (
      <div className="mt-5 surface-card rounded-xl p-6 text-center">
        <AlertCircle className="mx-auto h-5 w-5 text-[#d6b46a]" />
        <div className="mt-2 text-[13.5px] font-medium text-[var(--text-primary)]">
          {error ? "Could not load bot settings" : `${meta.botName} config not found`}
        </div>
        <p className="font-mono-tech mt-1 text-[11.5px] text-[var(--text-subtle)] break-all">
          {error ?? configPath}
        </p>
      </div>
    );
  }

  return (
    <div className="mt-5 space-y-4 pb-6 animate-panel-enter">
      {/* Config path + Save/Reset bar */}
      <div
        className={cn(
          "surface-dot-grid flex flex-wrap items-center justify-between gap-3 overflow-hidden rounded-xl border px-4 py-3 shadow-[inset_0_1px_0_var(--surface-highlight)] transition-colors duration-150",
          dirty
            ? "border-white/[0.11] bg-[var(--bg-elevated)]"
            : "border-white/[0.06] bg-[var(--bg-surface)]"
        )}
      >
        <div className="relative z-10 flex items-center gap-2 min-w-0">
          <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
          <span className="font-mono-tech text-[11.5px] text-[var(--text-muted)] truncate">
            {configPath}
          </span>
        </div>

        <div className="relative z-10 flex items-center gap-2 shrink-0">
          {dirty && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => setDraft(original)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[var(--bg-surface)] px-3 text-[12px] text-[var(--text-secondary)] transition-colors duration-150 hover:border-white/[0.14] hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </motion.button>
          )}
          <motion.button
            type="button"
            disabled={!dirty || saving}
            whileTap={dirty && !saving ? { scale: 0.97 } : undefined}
            onClick={handleSave}
            className="btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors duration-150 hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
          >
            {saving ? (
              <PixelLoader variant="configuring" size={12} />
            ) : (
              <Save className="h-3 w-3" />
            )}
            <span>{saving ? "Saving..." : dirty ? "Save changes" : "Saved"}</span>
          </motion.button>
        </div>
      </div>

      {/* BetterGI (Genshin Impact) */}
      {gameId === "GenshinImpact" && (() => {
        const s = draft as BetterGiSettings;
        const patch = (p: Partial<BetterGiSettings>) => setDraft({ ...s, ...p });

        const BUILTIN_ONE_DRAGON_TASKS: Array<{
          taskType: string;
          defaultId: string;
          label: string;
          info: string;
          recommended?: boolean;
        }> = [
          {
            taskType: "领取邮件",
            defaultId: "dad289ad-be02-43ef-ae72-3bde02b17cd3",
            label: "Claim mail",
            info: "Opens the in-game mailbox and claims all unread rewards.",
            recommended: true,
          },
          {
            taskType: "合成树脂",
            defaultId: "77d7ebfa-b203-4901-ac96-c2ab2642b1eb",
            label: "Craft Condensed Resin",
            info: "Teleports to the Crafting Bench and converts Original Resin into Condensed Resin.",
            recommended: true,
          },
          {
            taskType: "自动秘境",
            defaultId: "43b6b5aa-b1bd-4097-8972-8e39e2a080f5",
            label: "Auto Domain",
            info: "Farms your selected target domain using your daily resin.",
            recommended: true,
          },
          {
            taskType: "自动地脉花",
            defaultId: "8d1c7c6d-4b2a-4d7c-9c12-1f6b5a90e201",
            label: "Auto Ley Line Blossom",
            info: "Locates and farms Ley Line Blossoms for EXP books or Mora.",
          },
          {
            taskType: "自动首领讨伐",
            defaultId: "9a3e2f4b-7c1d-4e8a-b210-6c4d8e1f3a02",
            label: "Auto Boss Hunt",
            info: "Farms your configured world boss automatically.",
          },
          {
            taskType: "领取每日奖励",
            defaultId: "203d5e76-7d44-4464-a434-f6eceedbbfff",
            label: "Claim daily rewards & expeditions",
            info: "Claims Encounter Points, talks to Katheryne for commission rewards, and re-dispatches expeditions.",
            recommended: true,
          },
          {
            taskType: "领取尘歌壶奖励",
            defaultId: "b52c91a4-3f6e-4a0b-8d55-9e7c2f4a8b03",
            label: "Claim Serenitea Pot rewards",
            info: "Enters the Serenitea Pot and collects Realm Currency and Companionship EXP.",
          },
          {
            taskType: "领取纪行奖励",
            defaultId: "c64d82b5-5a7f-4b1c-9e66-0f8d3a5b9c04",
            label: "Claim Battle Pass rewards",
            info: "Opens the Battle Pass menu and claims completed daily/weekly EXP and tier rewards.",
          },
        ];

        const builtinByType = new Map(
          BUILTIN_ONE_DRAGON_TASKS.map((t) => [t.taskType, t])
        );
        const currentTasks = s.one_dragon_tasks ?? [];
        const enabledTaskCount = currentTasks.filter((t) => t.enabled).length;
        const presentTypes = new Set(currentTasks.map((t) => t.task_type));
        const missingBuiltins = BUILTIN_ONE_DRAGON_TASKS.filter(
          (b) => !presentTypes.has(b.taskType)
        );

        const toggleExistingTask = (id: string) => {
          patch({
            one_dragon_tasks: currentTasks.map((t) =>
              t.id === id ? { ...t, enabled: !t.enabled } : t
            ),
          });
        };

        const addAndEnableBuiltin = (taskType: string, defaultId: string) => {
          patch({
            one_dragon_tasks: [
              ...currentTasks,
              { id: defaultId, task_type: taskType, enabled: true },
            ],
          });
        };

        const enableRecommendedDailies = () => {
          const next = [...currentTasks];
          for (const b of BUILTIN_ONE_DRAGON_TASKS) {
            if (!b.recommended) continue;
            const idx = next.findIndex((t) => t.task_type === b.taskType);
            if (idx >= 0) {
              next[idx] = { ...next[idx], enabled: true };
            } else {
              next.push({
                id: b.defaultId,
                task_type: b.taskType,
                enabled: true,
              });
            }
          }
          patch({
            one_dragon_tasks: next,
            one_dragon_completion_action:
              !s.one_dragon_completion_action ||
              s.one_dragon_completion_action === "无"
                ? "关闭游戏和软件"
                : s.one_dragon_completion_action,
          });
        };

        return (
          <div className="space-y-4">
            <SectionCard title="One-Dragon routine" accent={meta.accent}>
              {enabledTaskCount === 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#e3b978]/35 bg-[#e3b978]/10 px-3.5 py-2.5 text-[12px] text-[var(--text-primary)]">
                  <div className="min-w-0 flex-1 leading-relaxed">
                    <span className="font-medium text-[#e3b978]">
                      No One-Dragon tasks are enabled.
                    </span>{" "}
                    BetterGI will exit immediately until at least one task is enabled below.
                  </div>
                  <button
                    type="button"
                    onClick={enableRecommendedDailies}
                    className="shrink-0 rounded-md border border-[#e3b978]/45 bg-[#e3b978]/15 px-2.5 py-1 text-[11.5px] font-medium text-[#e3b978] transition-colors hover:bg-[#e3b978]/25"
                  >
                    Enable recommended dailies
                  </button>
                </div>
              )}

              {(s.one_dragon_profiles?.length ?? 0) > 1 && (
                <SelectRow
                  title="Active One-Dragon profile"
                  info="BetterGI One-Dragon profile executed when Halcyon runs Genshin Impact dailies."
                  value={s.one_dragon_profile || "默认配置"}
                  options={(s.one_dragon_profiles ?? ["默认配置"]).map((p) => ({
                    value: p,
                    label: p === "默认配置" ? "Default (默认配置)" : p,
                  }))}
                  onChange={(v) => patch({ one_dragon_profile: v })}
                />
              )}

              {currentTasks.map((task) => {
                const known = builtinByType.get(task.task_type);
                return (
                  <ToggleRow
                    key={task.id}
                    title={known?.label ?? task.task_type}
                    info={
                      known?.info ??
                      `Custom BetterGI One-Dragon task (${task.task_type}).`
                    }
                    checked={task.enabled}
                    onToggle={() => toggleExistingTask(task.id)}
                  />
                );
              })}

              {missingBuiltins.map((b) => (
                <ToggleRow
                  key={b.taskType}
                  title={b.label}
                  info={b.info}
                  checked={false}
                  onToggle={() => addAndEnableBuiltin(b.taskType, b.defaultId)}
                />
              ))}

              <SelectRow
                title="After One-Dragon finishes"
                info="Close game & BetterGI is recommended so Halcyon knows when dailies finish instead of waiting until timeout."
                value={s.one_dragon_completion_action || "关闭游戏和软件"}
                options={[
                  {
                    value: "关闭游戏和软件",
                    label: "Close game & BetterGI",
                    sublabel: "Recommended · signals Halcyon immediately",
                  },
                  {
                    value: "关闭软件",
                    label: "Close BetterGI only",
                    sublabel: "Leaves Genshin Impact running",
                  },
                  {
                    value: "关闭游戏",
                    label: "Close game only",
                    sublabel: "Leaves BetterGI open",
                  },
                  {
                    value: "无",
                    label: "Do nothing",
                    sublabel: "Leaves both open",
                  },
                  { value: "关机", label: "Shut down PC" },
                  { value: "休眠", label: "Hibernate PC" },
                  { value: "睡眠", label: "Sleep PC" },
                ]}
                onChange={(v) => patch({ one_dragon_completion_action: v })}
              />
            </SectionCard>

            <SectionCard title="Domains & resin" accent={meta.accent}>
              <DomainRow
                title="Target domain"
                info="Choose which Artifact, Talent, or Weapon domain BetterGI farms when spending your daily resin."
                accent={meta.accent}
                pickerTitle="Choose Genshin Impact Domain"
                value={s.domain_name}
                options={GENSHIN_DOMAINS}
                onChange={(v) => patch({ domain_name: v })}
              />
              <InputRow
                title="Domain party name"
                info="Optional in-game party preset name to switch to before entering the domain. Leave blank to keep your active party."
                value={s.party_name}
                placeholder="Use currently active party"
                onChange={(v) => patch({ party_name: v })}
              />
              <ToggleRow
                title="Calculate runs via Training Guide"
                info="Automatically calculates how many domain runs are needed to fill Encounter Points and stops once Resin or targets are met."
                checked={s.training_guide_calc_runs}
                onToggle={() =>
                  patch({ training_guide_calc_runs: !s.training_guide_calc_runs })
                }
              />
              <ToggleRow
                title="Specify custom resin usage"
                info="Use explicit resin counts configured in BetterGI instead of spending all available Original/Condensed Resin."
                checked={s.specify_resin_use}
                onToggle={() => patch({ specify_resin_use: !s.specify_resin_use })}
              />
              <ToggleRow
                title="Auto-salvage artifacts"
                info="Automatically salvages 1–4★ artifacts when your artifact inventory fills up during domain farming."
                checked={s.auto_artifact_salvage}
                onToggle={() =>
                  patch({ auto_artifact_salvage: !s.auto_artifact_salvage })
                }
              />
              <ToggleRow
                title="Auto-eat healing food"
                info="Triggers your NRE gadget to eat healing food if a party member's HP drops low during combat."
                checked={s.auto_eat}
                onToggle={() => patch({ auto_eat: !s.auto_eat })}
              />
            </SectionCard>

            <SectionCard title="Daily tasks & dialogue" accent={meta.accent}>
              <ToggleRow
                title="Auto-skip dialogue"
                info="Automatically clicks through NPC conversations during daily commissions and Katheryne turn-ins."
                checked={s.auto_skip_enabled}
                onToggle={() => patch({ auto_skip_enabled: !s.auto_skip_enabled })}
              />
              <ToggleRow
                title="Auto-claim Katheryne daily rewards"
                info="Talks to Katheryne to claim the 20 Primogem daily commission bonus automatically."
                checked={s.auto_claim_daily_rewards}
                onToggle={() =>
                  patch({ auto_claim_daily_rewards: !s.auto_claim_daily_rewards })
                }
              />
              <ToggleRow
                title="Auto re-dispatch expeditions"
                info="Claims completed expeditions at Katheryne and immediately sends the same characters back out."
                checked={s.auto_re_explore}
                onToggle={() => patch({ auto_re_explore: !s.auto_re_explore })}
              />
              <ToggleRow
                title="Quick skip conversations"
                info="Advances dialogue lines at maximum speed without waiting for voice lines or text animations."
                checked={s.quick_skip_dialogue}
                onToggle={() =>
                  patch({ quick_skip_dialogue: !s.quick_skip_dialogue })
                }
              />
              <ToggleRow
                title="Auto-submit quest items"
                info="Automatically confirms item submission prompts when an NPC asks for materials."
                checked={s.submit_goods}
                onToggle={() => patch({ submit_goods: !s.submit_goods })}
              />
              <ToggleRow
                title="Auto-close popup pages"
                info="Dismisses event notices, tutorials, and modal popups that could block automation."
                checked={s.close_popups}
                onToggle={() => patch({ close_popups: !s.close_popups })}
              />
            </SectionCard>

            <SectionCard title="Auto-pick & combat" accent={meta.accent}>
              <ToggleRow
                title="Auto-pick drops & interactables"
                info="Automatically presses F to pick up nearby drops, flowers, and interactables."
                checked={s.auto_pick_enabled}
                onToggle={() => patch({ auto_pick_enabled: !s.auto_pick_enabled })}
              />
              <ToggleRow
                title="Fast pick mode"
                info="Skips item-name OCR verification to pick up loot faster (may pick up unwanted items like cooking pots)."
                checked={s.auto_pick_fast_mode}
                onToggle={() =>
                  patch({ auto_pick_fast_mode: !s.auto_pick_fast_mode })
                }
              />
              <ToggleRow
                title="Pick drops after combat"
                info="Briefly sweeps around the arena after enemies are defeated to collect all dropped materials."
                checked={s.pick_drops_after_fight}
                onToggle={() =>
                  patch({ pick_drops_after_fight: !s.pick_drops_after_fight })
                }
              />
              <ToggleRow
                title="Use Kazuha skill to group drops"
                info="If Kazuha is in your party, casts his Elemental Skill after combat to pull scattered loot together."
                checked={s.kazuha_pickup}
                onToggle={() => patch({ kazuha_pickup: !s.kazuha_pickup })}
              />
            </SectionCard>

            <CollapsibleSectionCard
              title="Advanced"
              subtitle="Launch, overlay, capture mode & paths"
            >
              <InputRow
                title="Combat timeout (seconds)"
                info="Maximum duration a single fight can run before BetterGI aborts and recovers."
                type="number"
                mono
                value={s.fight_timeout}
                onChange={(v) => patch({ fight_timeout: Number(v) || 120 })}
              />
              <ToggleRow
                title="Auto-enter game at title screen"
                info="Clicks through the Celestia login door automatically after Genshin launches."
                checked={s.auto_enter_game}
                onToggle={() => patch({ auto_enter_game: !s.auto_enter_game })}
              />
              <ToggleRow
                title="Linked game launch"
                info="Allows BetterGI to launch Genshin Impact automatically when starting a daily run."
                checked={s.linked_start}
                onToggle={() => patch({ linked_start: !s.linked_start })}
              />
              <ToggleRow
                title="Auto-disable Windows HDR"
                info="Temporarily turns off Windows HDR during runs because HDR washes out computer-vision templates."
                checked={s.auto_disable_hdr}
                onToggle={() => patch({ auto_disable_hdr: !s.auto_disable_hdr })}
              />
              <ToggleRow
                title="Enable overlay mask"
                info="Displays BetterGI's transparent HUD overlay on top of the game window."
                checked={s.mask_enabled}
                onToggle={() => patch({ mask_enabled: !s.mask_enabled })}
              />
              <ToggleRow
                title="Show overlay log box"
                info="Shows real-time BetterGI action logs in the corner of the game screen."
                checked={s.show_log_box}
                onToggle={() => patch({ show_log_box: !s.show_log_box })}
              />
              <ToggleRow
                title="Hide UID on overlay"
                info="Masks your bottom-right UID during runs and completion screenshots."
                checked={s.uid_cover_enabled}
                onToggle={() =>
                  patch({ uid_cover_enabled: !s.uid_cover_enabled })
                }
              />
              <SelectRow
                title="Screen capture mode"
                info="BitBlt is lightest and most reliable on Windows; Windows Graphics Capture (WGC) can help if BitBlt captures black frames."
                value={s.capture_mode}
                options={[
                  { value: "BitBlt", label: "BitBlt", sublabel: "Recommended · lowest overhead" },
                  { value: "WindowsGraphicsCapture", label: "Windows Graphics Capture", sublabel: "WGC · fallback for black frames" },
                ]}
                onChange={(v) => patch({ capture_mode: v })}
              />
              <ToggleRow
                title="Auto-fix Windows 11 BitBlt"
                info="Automatically applies the Windows 11 windowed-optimization fix so BitBlt capture works reliably."
                checked={s.auto_fix_win11_bitblt}
                onToggle={() =>
                  patch({ auto_fix_win11_bitblt: !s.auto_fix_win11_bitblt })
                }
              />
              <InputRow
                title="Game executable path"
                info="Full path to GenshinImpact.exe used when launching the game."
                mono
                value={s.install_path}
                onChange={(v) => patch({ install_path: v })}
              />
            </CollapsibleSectionCard>
          </div>
        );
      })()}

      {/* March7thAssistant (Honkai: Star Rail) */}
      {gameId === "StarRail" && (() => {
        const s = draft as March7thSettings;
        const patch = (p: Partial<March7thSettings>) => setDraft({ ...s, ...p });
        const stageOptions = HSR_STAGES_BY_TYPE[s.instance_type] ?? [];

        return (
          <div className="space-y-4">
            <SectionCard title="Trailblaze Power & domains" accent={meta.accent}>
              <ToggleRow
                title="Spend Trailblaze Power"
                info="Master switch for automated farming. When off, March7th skips all stamina-spending domains during daily runs."
                checked={s.power_enable}
                onToggle={() => patch({ power_enable: !s.power_enable })}
              />
              <SelectRow
                title="Farming category"
                info="Choose the type of stamina activity to run with your daily Trailblaze Power."
                value={s.instance_type}
                options={HSR_INSTANCE_TYPES}
                onChange={(v) => {
                  const first = HSR_STAGES_BY_TYPE[v]?.[0]?.value ?? "";
                  patch({ instance_type: v, instance_name: first });
                }}
              />
              {stageOptions.length > 0 && (
                <DomainRow
                  title="Target stage"
                  info="Pick the exact Calyx, Cavern of Corrosion, Stagnant Shadow, or Planar Ornament stage to farm."
                  accent={meta.accent}
                  pickerTitle={`Choose ${
                    HSR_INSTANCE_TYPES.find((t) => t.value === s.instance_type)
                      ?.label ?? "Stage"
                  }`}
                  value={s.instance_name}
                  options={stageOptions}
                  onChange={(v) => patch({ instance_name: v })}
                />
              )}
              <SelectRow
                title="Golden Calyx preferred world"
                info="Which planet's Golden Calyx to teleport to when farming Credits or EXP."
                value={s.calyx_golden_preference}
                options={HSR_CALYX_REGIONS}
                onChange={(v) => patch({ calyx_golden_preference: v })}
              />
              <ToggleRow
                title="Use Reserved Trailblaze Power"
                info="Automatically withdraws overflow Reserved Trailblaze Power when your regular stamina runs out."
                checked={s.use_reserved_trailblaze_power}
                onToggle={() =>
                  patch({
                    use_reserved_trailblaze_power: !s.use_reserved_trailblaze_power,
                  })
                }
              />
              <ToggleRow
                title="Use Fuel items"
                info="Consumes Fuel items from your inventory to keep farming after stamina is empty."
                checked={s.use_fuel}
                onToggle={() => patch({ use_fuel: !s.use_fuel })}
              />
              <ToggleRow
                title="Weekly Echo of War (3×)"
                info="Prioritizes spending stamina on your 3 weekly Echo of War boss runs before normal farming."
                checked={s.echo_of_war_enable}
                onToggle={() =>
                  patch({ echo_of_war_enable: !s.echo_of_war_enable })
                }
              />
              <ToggleRow
                title="Borrow support character"
                info="Selects a friend's support character automatically to clear calyxes and caverns faster."
                checked={s.borrow_enable}
                onToggle={() => patch({ borrow_enable: !s.borrow_enable })}
              />
            </SectionCard>

            <SectionCard title="Daily training & rewards" accent={meta.accent}>
              <ToggleRow
                title="Run daily training tasks"
                info="Completes daily activities to reach 500/500 Daily Training points for 60 Stellar Jades."
                checked={s.daily_enable}
                onToggle={() => patch({ daily_enable: !s.daily_enable })}
              />
              <ToggleRow
                title="Synthesize material for daily task"
                info="Crafts one cheap item in the Omni-Synthesizer whenever that daily objective appears."
                checked={s.daily_material_enable}
                onToggle={() =>
                  patch({ daily_material_enable: !s.daily_material_enable })
                }
              />
              <ToggleRow
                title="Claim rewards (master toggle)"
                info="Master switch controlling whether March7th collects any of the reward categories below."
                checked={s.reward_enable}
                onToggle={() => patch({ reward_enable: !s.reward_enable })}
              />
              <ToggleRow
                title="Assignments"
                info="Collects completed Assignments and immediately re-dispatches them."
                checked={s.reward_dispatch_enable}
                onToggle={() =>
                  patch({ reward_dispatch_enable: !s.reward_dispatch_enable })
                }
              />
              <ToggleRow
                title="Mail rewards"
                info="Opens your mailbox and claims all unread attachments."
                checked={s.reward_mail_enable}
                onToggle={() =>
                  patch({ reward_mail_enable: !s.reward_mail_enable })
                }
              />
              <ToggleRow
                title="Support credit rewards"
                info="Claims Credits earned when friends borrowed your support characters."
                checked={s.reward_assist_enable}
                onToggle={() =>
                  patch({ reward_assist_enable: !s.reward_assist_enable })
                }
              />
              <ToggleRow
                title="Daily Training milestones"
                info="Claims the 500-point Daily Training reward chests automatically."
                checked={s.reward_quest_enable}
                onToggle={() =>
                  patch({ reward_quest_enable: !s.reward_quest_enable })
                }
              />
              <ToggleRow
                title="Nameless Honor (Battle Pass)"
                info="Claims daily/weekly Nameless Honor EXP and unlocked Battle Pass rewards."
                checked={s.reward_srpass_enable}
                onToggle={() =>
                  patch({ reward_srpass_enable: !s.reward_srpass_enable })
                }
              />
              <ToggleRow
                title="Auto-redeem active promo codes"
                info="Checks March7th's active redemption code list and redeems any unclaimed codes for your account."
                checked={s.reward_redemption_code_enable}
                onToggle={() =>
                  patch({
                    reward_redemption_code_enable: !s.reward_redemption_code_enable,
                  })
                }
              />
              <ToggleRow
                title="Daily event check-in"
                info="Claims 7-day / Gift of Odyssey login event passes when active."
                checked={s.activity_dailycheckin_enable}
                onToggle={() =>
                  patch({
                    activity_dailycheckin_enable: !s.activity_dailycheckin_enable,
                  })
                }
              />
            </SectionCard>

            <SectionCard title="Weekly modes & relic cleanup" accent={meta.accent}>
              <ToggleRow
                title="Divergent Universe weekly points"
                info="Automatically runs Divergent Universe once per week until your weekly point cap is maxed out for Stellar Jades and Herta Bonds."
                checked={s.weekly_divergent_enable}
                onToggle={() =>
                  patch({ weekly_divergent_enable: !s.weekly_divergent_enable })
                }
              />
              <ToggleRow
                title="Currency Wars weekly points"
                info="Automates the Currency Wars seasonal mode to farm weekly point milestones automatically."
                checked={s.currencywars_enable}
                onToggle={() =>
                  patch({ currencywars_enable: !s.currencywars_enable })
                }
              />
              <ToggleRow
                title="Memory of Chaos"
                info="Attempts your configured Memory of Chaos endgame floors automatically when a new cycle resets."
                checked={s.forgottenhall_enable}
                onToggle={() =>
                  patch({ forgottenhall_enable: !s.forgottenhall_enable })
                }
              />
              <ToggleRow
                title="Pure Fiction"
                info="Attempts Pure Fiction wave-clear endgame stages automatically on cycle reset."
                checked={s.purefiction_enable}
                onToggle={() =>
                  patch({ purefiction_enable: !s.purefiction_enable })
                }
              />
              <ToggleRow
                title="Apocalyptic Shadow"
                info="Attempts Apocalyptic Shadow boss-rush endgame stages automatically on cycle reset."
                checked={s.apocalyptic_enable}
                onToggle={() =>
                  patch({ apocalyptic_enable: !s.apocalyptic_enable })
                }
              />
              <ToggleRow
                title="Auto-salvage when relic bag is full"
                info="If your relic inventory hits the cap mid-farm, automatically salvages 1–4★ relics so farming can continue."
                checked={s.relic_bag_cleanup_enable}
                onToggle={() =>
                  patch({ relic_bag_cleanup_enable: !s.relic_bag_cleanup_enable })
                }
              />
              <ToggleRow
                title="Weekly 4-star relic salvage"
                info="Once a week, salvages all 4★ and lower relics into Relic EXP materials."
                checked={s.break_down_level_four_relicset}
                onToggle={() =>
                  patch({
                    break_down_level_four_relicset:
                      !s.break_down_level_four_relicset,
                  })
                }
              />
            </SectionCard>

            <CollapsibleSectionCard
              title="Advanced"
              subtitle="After-finish action, overlay, failure handling & paths"
            >
              <SelectRow
                title="Action after run finishes"
                info="Keep set to 'Do nothing' or 'Exit' when using Halcyon's 'Run all dailies' — Halcyon closes Star Rail automatically before moving to ZZZ, whereas Shutdown/Sleep here would power off your PC mid-queue."
                value={s.after_finish}
                options={HSR_AFTER_FINISH}
                onChange={(v) => patch({ after_finish: v })}
              />
              <ToggleRow
                title="In-game live log overlay"
                info="Displays a small floating log window over Star Rail showing what the bot is doing."
                checked={s.log_overlay_enable}
                onToggle={() =>
                  patch({ log_overlay_enable: !s.log_overlay_enable })
                }
              />
              <ToggleRow
                title="Exit immediately on failure"
                info="Closes the bot immediately if an error occurs instead of pausing and waiting for input (recommended for unattended dailies)."
                checked={s.exit_after_failure}
                onToggle={() =>
                  patch({ exit_after_failure: !s.exit_after_failure })
                }
              />
              <ToggleRow
                title="Check for March7th updates"
                info="Checks GitHub for newer March7thAssistant releases when the bot starts."
                checked={s.check_update}
                onToggle={() => patch({ check_update: !s.check_update })}
              />
              <InputRow
                title="Game executable path"
                info="Full path to StarRail.exe used when launching the game."
                mono
                value={s.game_path}
                onChange={(v) => patch({ game_path: v })}
              />
            </CollapsibleSectionCard>
          </div>
        );
      })()}

      {/* OneDragon (Zenless Zone Zero) */}
      {gameId === "ZenlessZoneZero" && (() => {
        const s = draft as OneDragonSettings;
        const patch = (p: Partial<OneDragonSettings>) => setDraft({ ...s, ...p });
        const toggleApp = (appId: string) => {
          patch({
            apps: s.apps.map((a) =>
              a.app_id === appId ? { ...a, enabled: !a.enabled } : a
            ),
          });
        };
        return (
          <div className="space-y-4">
            <SectionCard title="Daily routine modules" accent={meta.accent}>
              {s.apps.map((app) => {
                const info = ZZZ_APP_LABELS[app.app_id] ?? {
                  title: app.app_id.replace(/_/g, " "),
                  info: "OneDragon automated daily module.",
                };
                return (
                  <ToggleRow
                    key={app.app_id}
                    title={info.title}
                    info={info.info}
                    checked={app.enabled}
                    onToggle={() => toggleApp(app.app_id)}
                  />
                );
              })}
            </SectionCard>

            <SectionCard title="Battery & charge plan" accent={meta.accent}>
              <SelectRow
                title="Activity type"
                info="Selects which HIA / Scott Outpost farming category OneDragon runs first in your Charge Plan."
                value={s.charge_category || "区域巡防"}
                options={ZZZ_CHARGE_CATEGORIES}
                onChange={(nextCat) => {
                  const stages = ZZZ_STAGES_BY_CATEGORY[nextCat] ?? [];
                  const first = stages[0]?.value ?? "";
                  const { missionType, missionName } = decodeZzzStageValue(
                    nextCat,
                    first
                  );
                  patch({
                    charge_category: nextCat,
                    charge_mission_type: missionType,
                    charge_mission_name: missionName,
                  });
                }}
              />
              {(ZZZ_STAGES_BY_CATEGORY[s.charge_category || "区域巡防"] ?? []).length > 0 && (
                <div className="row-interactive flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                  <LabelWithInfo
                    title="Target stage"
                    info="Exact stage written to OneDragon's Charge Plan (first priority slot)."
                  />
                  <DomainPickerField
                    value={encodeZzzStageValue(
                      s.charge_category || "区域巡防",
                      s.charge_mission_type || "",
                      s.charge_mission_name || ""
                    )}
                    accent={meta.accent}
                    title={`Choose ZZZ Stage`}
                    options={ZZZ_STAGES_BY_CATEGORY[s.charge_category || "区域巡防"] ?? []}
                    onChange={(encoded) => {
                      const { missionType, missionName } = decodeZzzStageValue(
                        s.charge_category || "区域巡防",
                        encoded
                      );
                      patch({
                        charge_mission_type: missionType,
                        charge_mission_name: missionName,
                      });
                    }}
                  />
                </div>
              )}
              <ToggleRow
                title="Loop charge plan"
                info="Repeats your configured OneDragon farming stages until all available Battery Charge is spent."
                checked={s.charge_plan_loop}
                onToggle={() =>
                  patch({ charge_plan_loop: !s.charge_plan_loop })
                }
              />
              <SelectRow
                title="Auto-restore Battery Charge"
                info="Choose whether OneDragon should consume Ether Batteries or overflow Backup Battery when regular charge runs out."
                value={s.restore_charge}
                options={ZZZ_RESTORE_OPTIONS}
                onChange={(v) => patch({ restore_charge: v })}
              />
            </SectionCard>

            <CollapsibleSectionCard
              title="Advanced"
              subtitle="Language, server region & game path"
            >
              <SelectRow
                title="Game language"
                info="Must match the UI text language configured inside Zenless Zone Zero so OCR recognition works."
                value={s.game_language}
                options={[
                  { value: "en", label: "English (en)" },
                  { value: "zh", label: "Chinese (zh)" },
                ]}
                onChange={(v) => patch({ game_language: v })}
              />
              <SelectRow
                title="Server region"
                info="Your Zenless Zone Zero account server region."
                value={s.game_region}
                options={[
                  { value: "asia", label: "Asia" },
                  { value: "europe", label: "Europe" },
                  { value: "america", label: "America" },
                  { value: "cn", label: "China (CN)" },
                ]}
                onChange={(v) => patch({ game_region: v })}
              />
              <InputRow
                title="Game executable path"
                info="Full path to ZenlessZoneZero.exe used when launching the game."
                mono
                value={s.game_path}
                onChange={(v) => patch({ game_path: v })}
              />
            </CollapsibleSectionCard>
          </div>
        );
      })()}

      {/* MaaEnd (Arknights: Endfield) */}
      {gameId === "Endfield" && (() => {
        const s = draft as MaaEndSettings;
        const patch = (p: Partial<MaaEndSettings>) => setDraft({ ...s, ...p });
        return (
          <div className="space-y-4">
            <SectionCard title="Daily preset & Sanity farming" accent={meta.accent}>
              <SelectRow
                title="Active MaaEnd preset"
                info="Selects the MaaEnd routine preset Halcyon runs for Arknights: Endfield."
                value={s.preset}
                options={ENDFIELD_PRESETS}
                onChange={(v) => patch({ preset: v })}
              />
              <ToggleRow
                title="Protocol Space (Sanity spending)"
                info="Automatically runs Protocol Space stages to spend available Sanity."
                checked={s.protocol_space}
                onToggle={() => patch({ protocol_space: !s.protocol_space })}
              />
              {s.protocol_space && (
                <SelectRow
                  title="Protocol Space runs"
                  info="Maximum successful clears per run before returning to world."
                  value={s.protocol_space_runs}
                  options={ENDFIELD_PROTOCOL_RUNS}
                  onChange={(v) => patch({ protocol_space_runs: v })}
                />
              )}
              <ToggleRow
                title="Auto Essence farming"
                info="Challenges high-density turret nodes and filters optimal essence stats."
                checked={s.auto_essence}
                onToggle={() => patch({ auto_essence: !s.auto_essence })}
              />
              <ToggleRow
                title="SKPort web check-in"
                info="Automatically claims your daily SKPort check-in reward via API when Endfield runs."
                checked={s.auto_check_in}
                onToggle={() => patch({ auto_check_in: !s.auto_check_in })}
              />
            </SectionCard>

            <SectionCard title="Dijiang base & daily tasks" accent={meta.accent}>
              <ToggleRow
                title="Dijiang ship rewards"
                info="Collects production, clue exchanges, and base rewards on the Dijiang."
                checked={s.dijiang_rewards}
                onToggle={() => patch({ dijiang_rewards: !s.dijiang_rewards })}
              />
              <ToggleRow
                title="Visit friends"
                info="Visits friend bases and collects social rewards automatically."
                checked={s.visit_friends}
                onToggle={() => patch({ visit_friends: !s.visit_friends })}
              />
              <ToggleRow
                title="Credit shop"
                info="Collects daily credits and purchases priority items from the Credit Store."
                checked={s.credit_shopping}
                onToggle={() => patch({ credit_shopping: !s.credit_shopping })}
              />
              <ToggleRow
                title="Delivery jobs (Valley IV & Wuling)"
                info="Accepts and completes regional delivery jobs across unlocked hubs."
                checked={s.delivery_jobs}
                onToggle={() => patch({ delivery_jobs: !s.delivery_jobs })}
              />
              <ToggleRow
                title="Sell surplus products"
                info="Automatically sells excess manufactured goods for regional currency."
                checked={s.sell_product}
                onToggle={() => patch({ sell_product: !s.sell_product })}
              />
              <ToggleRow
                title="Claim daily & Protocol Pass rewards"
                info="Claims mailbox, daily activity milestones, events, and Protocol Pass XP."
                checked={s.daily_rewards}
                onToggle={() => patch({ daily_rewards: !s.daily_rewards })}
              />
            </SectionCard>

            <CollapsibleSectionCard
              title="Advanced"
              subtitle="MaaFramework controller, post-run action & game path"
            >
              <SelectRow
                title="Capture & input mode"
                info="MaaFramework Win32 controller mode. Foreground is required for Protocol Space combat."
                value={s.controller_mode}
                options={ENDFIELD_CONTROLLER_MODES}
                onChange={(v) => patch({ controller_mode: v })}
              />
              <SelectRow
                title="After finish"
                info="Action MaaEnd takes once all daily modules complete."
                value={s.after_finish}
                options={ENDFIELD_AFTER_FINISH}
                onChange={(v) => patch({ after_finish: v })}
              />
              <InputRow
                title="Game executable path"
                info="Full path to Endfield.exe (Gryphlink installation)."
                mono
                value={s.game_path}
                onChange={(v) => patch({ game_path: v })}
              />
            </CollapsibleSectionCard>
          </div>
        );
      })()}

      {/* MAA (Arknights) */}
      {gameId === "Arknights" && (() => {
        const s = draft as MaaSettings;
        const patch = (p: Partial<MaaSettings>) => setDraft({ ...s, ...p });
        const stageOpts = ARKNIGHTS_STAGES.some((o) => o.value === s.stage)
          ? ARKNIGHTS_STAGES
          : [{ value: s.stage, label: s.stage, sublabel: "Custom stage code" }, ...ARKNIGHTS_STAGES];
        return (
          <div className="space-y-4">
            <SectionCard title="Sanity & stage farming" accent={meta.accent}>
              <SelectRow
                title="Target farming stage"
                info="Stage MAA farms during daily Sanity spending. Choose Last to repeat your active event or story stage."
                value={s.stage}
                options={stageOpts}
                onChange={(v) => patch({ stage: v })}
              />
              <ToggleRow
                title="Auto-fight on startup"
                info="Automatically runs the configured farming stage to clear Sanity when MAA starts."
                checked={s.startup_auto_fight}
                onToggle={() => patch({ startup_auto_fight: !s.startup_auto_fight })}
              />
              <InputRow
                title="Sanity potions to use"
                info="Maximum number of Sanity Potions / Emergency Sanity Samplers MAA may consume per run (0 = natural Sanity only)."
                type="number"
                mono
                value={s.use_medicine}
                onChange={(v) => patch({ use_medicine: Math.max(0, Number(v) || 0) })}
              />
              <InputRow
                title="Originite Prime to use"
                info="Maximum Originite Prime refreshes per run (keep at 0 unless event farming)."
                type="number"
                mono
                value={s.use_stone}
                onChange={(v) => patch({ use_stone: Math.max(0, Number(v) || 0) })}
              />
            </SectionCard>

            <SectionCard title="Base, recruitment & dailies" accent={meta.accent}>
              <ToggleRow
                title="Auto public recruitment"
                info="Reads recruitment tags, selects optimal combinations, and refreshes low-rarity tags automatically."
                checked={s.auto_recruit}
                onToggle={() => patch({ auto_recruit: !s.auto_recruit })}
              />
              <ToggleRow
                title="Use Expedited Plans"
                info="Consumes Expedited Plans to immediately finish recruitments when slots are full."
                checked={s.recruit_expedite}
                onToggle={() => patch({ recruit_expedite: !s.recruit_expedite })}
              />
              <ToggleRow
                title="RIIC base shift rotation"
                info="Collects Factory/Trading Post output, swaps tired Operators into Dormitories, and assigns clues."
                checked={s.infra_auto_shift}
                onToggle={() => patch({ infra_auto_shift: !s.infra_auto_shift })}
              />
              <ToggleRow
                title="Credit store & friend visits"
                info="Collects daily Credits, visits friend bases, and buys discounted items in the Credit Store."
                checked={s.mall_credit_fight}
                onToggle={() => patch({ mall_credit_fight: !s.mall_credit_fight })}
              />
              <ToggleRow
                title="Claim daily & weekly rewards"
                info="Claims daily/weekly missions, mail, and login rewards after tasks finish."
                checked={s.award_daily}
                onToggle={() => patch({ award_daily: !s.award_daily })}
              />
            </SectionCard>

            <SectionCard title="Integrated Strategies" accent={meta.accent}>
              <ToggleRow
                title="Auto Integrated Strategies (Roguelike)"
                info="Automatically grinds Integrated Strategies milestones and Originium Ingots after dailies."
                checked={s.roguelike_enable}
                onToggle={() => patch({ roguelike_enable: !s.roguelike_enable })}
              />
              {s.roguelike_enable && (
                <SelectRow
                  title="Roguelike theme"
                  info="Which Integrated Strategies theme MAA enters."
                  value={s.roguelike_theme}
                  options={ARKNIGHTS_IS_THEMES}
                  onChange={(v) => patch({ roguelike_theme: v })}
                />
              )}
            </SectionCard>

            <CollapsibleSectionCard
              title="Advanced"
              subtitle="Server, after-finish action & game path"
            >
              <SelectRow
                title="Game server"
                info="Your Arknights client server (YoStar EN for Global PC client)."
                value={s.server}
                options={ARKNIGHTS_SERVERS}
                onChange={(v) => patch({ server: v })}
              />
              <SelectRow
                title="After finish"
                info="Action MAA takes once all daily modules complete."
                value={s.after_finish}
                options={ENDFIELD_AFTER_FINISH}
                onChange={(v) => patch({ after_finish: v })}
              />
              <InputRow
                title="Game executable path"
                info="Full path to Arknights.exe (YoStar PC client)."
                mono
                value={s.game_path}
                onChange={(v) => patch({ game_path: v })}
              />
            </CollapsibleSectionCard>
          </div>
        );
      })()}

      {/* NIKKEAutoScript (Goddess of Victory: NIKKE) */}
      {gameId === "Nikke" && (() => {
        const s = draft as NkasSettings;
        const patch = (p: Partial<NkasSettings>) => setDraft({ ...s, ...p });
        return (
          <div className="space-y-4">
            <SectionCard title="Outpost & shops" accent={meta.accent}>
              <ToggleRow
                title="Outpost Defense & Wipe Out"
                info="Claims Outpost Defense rewards and uses your daily free Wipe Out."
                checked={s.outpost_reward}
                onToggle={() => patch({ outpost_reward: !s.outpost_reward })}
              />
              <ToggleRow
                title="Bulletin Board dispatch"
                info="Collects completed Outpost Dispatches and sends Nikkes on new missions."
                checked={s.outpost_dispatch}
                onToggle={() => patch({ outpost_dispatch: !s.outpost_dispatch })}
              />
              <ToggleRow
                title="General Shop (free items)"
                info="Claims the daily free item and optional discounted Core Dust / Battle Data items."
                checked={s.shop_general}
                onToggle={() => patch({ shop_general: !s.shop_general })}
              />
              <ToggleRow
                title="Arena Shop"
                info="Purchases elemental code manuals and growth materials from the Arena Shop."
                checked={s.shop_arena}
                onToggle={() => patch({ shop_arena: !s.shop_arena })}
              />
              <ToggleRow
                title="Nikke Advise"
                info="Completes daily Advise bond sessions with your favorite Nikkes."
                checked={s.advise}
                onToggle={() => patch({ advise: !s.advise })}
              />
            </SectionCard>

            <SectionCard title="Ark modes & daily missions" accent={meta.accent}>
              <ToggleRow
                title="Simulation Room"
                info="Clears daily Simulation Room sectors to farm Skill & Burst Manuals."
                checked={s.simulation_room}
                onToggle={() => patch({ simulation_room: !s.simulation_room })}
              />
              <ToggleRow
                title="Tribe Tower"
                info="Challenges available Tribe Tower and Manufacturer Tower stages."
                checked={s.tribe_tower}
                onToggle={() => patch({ tribe_tower: !s.tribe_tower })}
              />
              <ToggleRow
                title="Rookie Arena"
                info="Uses free daily Rookie Arena attempts and collects Special Arena points."
                checked={s.rookie_arena}
                onToggle={() => patch({ rookie_arena: !s.rookie_arena })}
              />
              <ToggleRow
                title="Interception"
                info="Runs daily Special / Anomaly Interception quick battles for equipment drops."
                checked={s.interception}
                onToggle={() => patch({ interception: !s.interception })}
              />
              <ToggleRow
                title="Claim daily & pass missions"
                info="Claims all 100-point daily milestones, Mission Pass XP, and mailbox items."
                checked={s.daily_missions}
                onToggle={() => patch({ daily_missions: !s.daily_missions })}
              />
            </SectionCard>

            <CollapsibleSectionCard
              title="Advanced"
              subtitle="Server region, post-run action & game path"
            >
              <SelectRow
                title="Server region"
                info="Your NIKKE account server region."
                value={s.server}
                options={NIKKE_SERVERS}
                onChange={(v) => patch({ server: v })}
              />
              <SelectRow
                title="After finish"
                info="Action NKAS takes once all daily modules complete."
                value={s.after_finish}
                options={ENDFIELD_AFTER_FINISH}
                onChange={(v) => patch({ after_finish: v })}
              />
              <InputRow
                title="Game executable path"
                info="Full path to nikke.exe (PC client)."
                mono
                value={s.game_path}
                onChange={(v) => patch({ game_path: v })}
              />
            </CollapsibleSectionCard>
          </div>
        );
      })()}

      {/* MaaFgo (Fate/Grand Order) */}
      {gameId === "FateGrandOrder" && (() => {
        const s = draft as MaaFgoSettings;
        const patch = (p: Partial<MaaFgoSettings>) => setDraft({ ...s, ...p });
        const planSelectOptions: SelectOption[] = [
          {
            value: "",
            label: "Auto-Battle (Card Priority only)",
            sublabel: "No fixed turn script — uses your Card Priority & Main DPS rules below",
          },
          ...fgoPlans.map((p) => ({
            value: p.file_name,
            label: p.name,
            sublabel: `${p.turns}T · ${p.skills} skills · ${p.noble_phantasms} NP`,
          })),
        ];
        if (
          s.battle_plan &&
          !planSelectOptions.some((o) => o.value === s.battle_plan)
        ) {
          planSelectOptions.push({
            value: s.battle_plan,
            label: s.battle_plan,
            sublabel: "Custom plan / Chaldea share ID",
          });
        }

        const handleActivateBattlePlan = async (fileName: string) => {
          const nextSettings: MaaFgoSettings = { ...s, battle_plan: fileName };
          setDraft(nextSettings);
          try {
            await saveBotConfig("FateGrandOrder", nextSettings);
            setOriginal(nextSettings);
          } catch {
            // Leave draft updated so user can click Save manually
          }
        };

        return (
          <div className="space-y-4">
            <SectionCard title="Daily preset & farming" accent={meta.accent}>
              <SelectRow
                title="Active MaaFgo preset"
                info="Selects the MaaFgo routine preset Halcyon runs headlessly via --autostart --instance Halcyon."
                value={s.preset}
                options={FGO_PRESETS}
                onChange={(v) => patch({ preset: v })}
              />
              <ToggleRow
                title="Daily battle / quest farming"
                info="Runs Chaldea Gate, Bleached Earth (Ordeal Call), Free Quests, or active Event farming nodes."
                checked={s.daily_battle}
                onToggle={() => patch({ daily_battle: !s.daily_battle })}
              />
              {s.daily_battle && (
                <>
                  <SelectRow
                    title="Active battle plan"
                    info="Choose a scripted Turn 1/2/3 plan built below, or use Card Priority Auto-Battle."
                    value={s.battle_plan || ""}
                    options={planSelectOptions}
                    onChange={(v) => patch({ battle_plan: v })}
                  />
                  <SelectRow
                    title="Chaldea Gate target"
                    info="Preferred Chaldea Gate daily quest when farming Ember, Training Grounds, or Treasure Vault QP."
                    value={s.chaldea_gate_type}
                    options={FGO_CHALDEA_GATE_TYPES}
                    onChange={(v) => patch({ chaldea_gate_type: v })}
                  />
                  <SelectRow
                    title="Battle run limit"
                    info="Maximum quest clears per run before stopping."
                    value={s.run_count}
                    options={FGO_RUN_COUNTS}
                    onChange={(v) => patch({ run_count: v })}
                  />
                  <SelectRow
                    title="AP refill apples"
                    info="Type of Fruit MaaFgo is allowed to consume when AP runs out."
                    value={s.apple_refill}
                    options={FGO_APPLE_REFILLS}
                    onChange={(v) => patch({ apple_refill: v })}
                  />
                  <SelectRow
                    title="Support selection"
                    info="How MaaFgo picks a friend Support before entering battle."
                    value={s.support_mode || "first"}
                    options={FGO_SUPPORT_MODES}
                    onChange={(v) => patch({ support_mode: v })}
                  />
                  {!s.battle_plan && (
                    <>
                      <SelectRow
                        title="Card priority strategy"
                        info="Controls how MaaFgo selects command cards instead of picking randomly."
                        value={s.card_strategy || "balanced"}
                        options={FGO_CARD_STRATEGIES}
                        onChange={(v) => patch({ card_strategy: v })}
                      />
                      <SelectRow
                        title="Card fill priority"
                        info="Whether to complete Chains first or prioritize your Main DPS Servant's cards."
                        value={s.fill_priority || "chain"}
                        options={FGO_FILL_PRIORITIES}
                        onChange={(v) => patch({ fill_priority: v })}
                      />
                      <SelectRow
                        title="Preferred Main DPS slot"
                        info="Frontline Servant slot whose cards are prioritized during auto-battle."
                        value={s.preferred_dps_slot || "auto"}
                        options={FGO_DPS_SLOTS}
                        onChange={(v) => patch({ preferred_dps_slot: v })}
                      />
                    </>
                  )}
                </>
              )}
              <ToggleRow
                title="Stop at max Bond"
                info="Halts repeated farming automatically if a party Servant hits their Bond level cap."
                checked={s.stop_at_max_bond}
                onToggle={() => patch({ stop_at_max_bond: !s.stop_at_max_bond })}
              />
              <ToggleRow
                title="Skip story dialogues"
                info="Automatically skips story cutscenes during automated quest clearing."
                checked={s.skip_story}
                onToggle={() => patch({ skip_story: !s.skip_story })}
              />
            </SectionCard>

            {/* Native English Battle Plan Builder */}
            <FgoBattlePlanEditor
              activePlanFile={s.battle_plan || ""}
              resourcePack={s.resource_pack || "JP"}
              onActivatePlan={handleActivateBattlePlan}
              onPlansChanged={setFgoPlans}
            />

            <SectionCard title="Daily routines & Chaldea tasks" accent={meta.accent}>
              <ToggleRow
                title="Auto login"
                info="Launches Fate/Grand Order inside the emulator and claims daily login bonuses."
                checked={s.auto_login}
                onToggle={() => patch({ auto_login: !s.auto_login })}
              />
              <ToggleRow
                title="Daily free Friend Point 10-pull"
                info="Performs the free daily 10x Friend Point Summon automatically."
                checked={s.free_fp_summon}
                onToggle={() => patch({ free_fp_summon: !s.free_fp_summon })}
              />
              <ToggleRow
                title="Craft Cobalt Fruit (Blue Apples)"
                info="Converts spare AP into Cobalt Fruit using Bronze Saplings when not farming."
                checked={s.craft_blue_apples}
                onToggle={() => patch({ craft_blue_apples: !s.craft_blue_apples })}
              />
              <ToggleRow
                title="Organize Present Box"
                info="Collects EXP Embers and configured reward stacks from the Present Box."
                checked={s.claim_present_box}
                onToggle={() => patch({ claim_present_box: !s.claim_present_box })}
              />
            </SectionCard>

            <CollapsibleSectionCard
              title="Advanced"
              subtitle="Resource pack, Chaldea share import, battle engine, ADB emulator & post-run action"
            >
              <InputRow
                title="Chaldea / Laplace share link or plan filename"
                info="Optional: paste a chaldea.center/laplace URL, Team ID, or filename inside config/Battle/."
                mono
                value={s.battle_plan || ""}
                onChange={(v) => patch({ battle_plan: v })}
              />
              <SelectRow
                title="MaaFgo resource pack"
                info="Server asset pack used by MaaFgo (xlxyvergil/MaaFgo supports JP and CN/Bilibili resources)."
                value={s.resource_pack}
                options={FGO_RESOURCE_PACKS}
                onChange={(v) => patch({ resource_pack: v })}
              />
              <SelectRow
                title="Auto-battle engine"
                info="Native MaaFramework auto-battle (executes plans built above) or external BBchannel."
                value={s.battle_mode}
                options={FGO_BATTLE_MODES}
                onChange={(v) => patch({ battle_mode: v })}
              />
              <SelectRow
                title="Emulator ADB connection"
                info="How MaaFgo connects to your Android emulator (1280×720 16:9 landscape recommended)."
                value={s.connect_method}
                options={FGO_CONNECT_METHODS}
                onChange={(v) => patch({ connect_method: v })}
              />
              <InputRow
                title="ADB address"
                info="Host and port of your emulator's ADB endpoint (e.g. 127.0.0.1:16384 for MuMu 12). Synced into MaaFgo's Halcyon instance."
                mono
                value={s.adb_address}
                onChange={(v) => patch({ adb_address: v })}
              />
              <SelectRow
                title="After finish"
                info="Action MaaFgo takes once all daily modules complete."
                value={s.after_finish}
                options={FGO_AFTER_FINISH}
                onChange={(v) => patch({ after_finish: v })}
              />
              <InputRow
                title="Emulator executable path"
                info="Optional path to MuMuPlayer.exe, dnplayer.exe, or HD-Player.exe."
                mono
                value={s.emulator_path}
                onChange={(v) => patch({ emulator_path: v })}
              />
            </CollapsibleSectionCard>
          </div>
        );
      })()}
    </div>
  );
}
