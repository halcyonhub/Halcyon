import { useEffect, useState } from "react";
import { RotateCcw, Save, AlertCircle, FileCode2 } from "lucide-react";
import { toast } from "sonner";
import {
  getBotConfig,
  saveBotConfig,
  type BetterGiSettings,
  type March7thSettings,
  type OneDragonSettings,
} from "../lib/tauri";
import { GAMES, cn, type GameId } from "../lib/utils";

const HSR_INSTANCE_TYPES = [
  { value: "拟造花萼（金）", label: "Golden Calyx (Credits / EXP)" },
  { value: "拟造花萼（赤）", label: "Crimson Calyx (Trace Materials)" },
  { value: "凝滞虚影", label: "Stagnant Shadow (Ascension)" },
  { value: "侵蚀隧洞", label: "Cavern of Corrosion (Relics)" },
  { value: "饰品提取", label: "Planar Ornament Extraction" },
];

const HSR_CALYX_REGIONS = [
  { value: "Jarilo-VI", label: "Jarilo-VI" },
  { value: "XianzhouLuofu", label: "Xianzhou Luofu" },
  { value: "Penacony", label: "Penacony" },
];

const HSR_AFTER_FINISH = [
  { value: "None", label: "Do nothing" },
  { value: "Exit", label: "Exit game & bot" },
  { value: "Shutdown", label: "Shut down PC" },
  { value: "Sleep", label: "Sleep PC" },
  { value: "Hibernate", label: "Hibernate PC" },
  { value: "TurnOffDisplay", label: "Turn off display" },
];

const ZZZ_RESTORE_OPTIONS = [
  { value: "不使用", label: "Do not restore" },
  { value: "以太电池", label: "Use Ether Battery" },
  { value: "储备电量", label: "Use Backup Battery" },
];

const ZZZ_APP_LABELS: Record<string, { title: string; desc: string }> = {
  daily_signin: {
    title: "Daily sign-in",
    desc: "Claim daily login check-in rewards",
  },
  coffee: {
    title: "Coffee shop",
    desc: "Order daily coffee for bonus Battery Charge",
  },
  scratch_card: {
    title: "Newsstand scratch card",
    desc: "Scratch Howl's daily ticket in Lumina Square / Sixth Street",
  },
  email: {
    title: "Claim mail",
    desc: "Collect unread inbox rewards automatically",
  },
  charge_plan: {
    title: "Battery charge farming",
    desc: "Spend Battery Charge on your configured combat/routine plan",
  },
  commission_assistant: {
    title: "Commission assistant",
    desc: "Run automated daily commission helper tasks",
  },
  city_fund: {
    title: "New Eridu City Fund",
    desc: "Claim completed Battle Pass XP and rewards",
  },
  ridu_weekly: {
    title: "Ridu Weekly",
    desc: "Claim weekly Ridu errands & milestone rewards",
  },
  engagement_reward: {
    title: "Daily engagement rewards",
    desc: "Claim Polychrome milestones once 400 Engagement is reached",
  },
};

function ToggleRow({
  title,
  desc,
  checked,
  onToggle,
}: {
  title: string;
  desc?: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-[var(--text-primary)]">
          {title}
        </div>
        {desc && (
          <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
            {desc}
          </div>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={onToggle}
        className={cn(
          "btn-press relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150",
          checked
            ? "border-[var(--btn-primary-bg)] bg-[var(--btn-primary-bg)]"
            : "border-[var(--border-strong)] bg-[var(--bg-elevated)]"
        )}
      >
        <span
          className={cn(
            "inline-block h-3.5 w-3.5 rounded-full transition-transform duration-150",
            checked
              ? "translate-x-[18px] bg-[var(--btn-primary-text)]"
              : "translate-x-[2px] bg-[var(--text-subtle)]"
          )}
        />
      </button>
    </div>
  );
}

function InputRow({
  title,
  desc,
  value,
  type = "text",
  placeholder,
  mono = false,
  onChange,
}: {
  title: string;
  desc?: string;
  value: string | number;
  type?: "text" | "number";
  placeholder?: string;
  mono?: boolean;
  onChange: (val: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium text-[var(--text-primary)]">
          {title}
        </div>
        {desc && (
          <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
            {desc}
          </div>
        )}
      </div>
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "h-8 w-full sm:w-[250px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]",
          mono ? "font-mono-tech" : ""
        )}
      />
    </div>
  );
}

function SelectRow({
  title,
  desc,
  value,
  options,
  onChange,
}: {
  title: string;
  desc?: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (val: string) => void;
}) {
  const hasMatch = options.some((o) => o.value === value);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium text-[var(--text-primary)]">
          {title}
        </div>
        {desc && (
          <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
            {desc}
          </div>
        )}
      </div>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-full sm:w-[250px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
      >
        {!hasMatch && value && <option value={value}>{value}</option>}
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function SectionCard({
  title,
  accent,
  children,
}: {
  title: string;
  accent: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
      <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] px-4 py-3">
        <span
          className="h-3 w-[2.5px] rounded-full"
          style={{ backgroundColor: accent }}
        />
        <h3 className="text-[13px] font-medium text-[var(--text-primary)]">
          {title}
        </h3>
      </div>
      <div className="divide-y divide-[var(--border-hairline)]">{children}</div>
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

  const dirty =
    original !== null &&
    draft !== null &&
    JSON.stringify(original) !== JSON.stringify(draft);

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await saveBotConfig(gameId, draft);
      setOriginal(draft);
      toast.success(`Saved ${meta.botName} configuration`);
    } catch (err) {
      toast.error(
        typeof err === "string"
          ? err
          : `Could not save ${meta.botName} configuration`
      );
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
      <div className="mt-5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-center">
        <AlertCircle className="mx-auto h-5 w-5 text-amber-500" />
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
          "flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 transition-colors duration-150",
          dirty
            ? "border-[var(--border-strong)] bg-[var(--bg-elevated)]"
            : "border-[var(--border-hairline)] bg-[var(--bg-surface)]"
        )}
      >
        <div className="flex items-center gap-2 min-w-0">
          <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
          <span className="font-mono-tech text-[11.5px] text-[var(--text-muted)] truncate">
            {configPath}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {dirty && (
            <button
              type="button"
              onClick={() => setDraft(original)}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          )}
          <button
            type="button"
            disabled={!dirty || saving}
            onClick={handleSave}
            className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
          >
            <Save className="h-3 w-3" />
            <span>{saving ? "Saving..." : dirty ? "Save changes" : "Saved"}</span>
          </button>
        </div>
      </div>

      {/* BetterGI (Genshin Impact) */}
      {gameId === "GenshinImpact" && (() => {
        const s = draft as BetterGiSettings;
        const patch = (p: Partial<BetterGiSettings>) => setDraft({ ...s, ...p });
        return (
          <div className="space-y-4">
            <SectionCard title="Daily tasks & dialogue" accent={meta.accent}>
              <ToggleRow
                title="Auto-skip dialogue"
                desc="Automatically advance conversations during commissions and quests."
                checked={s.auto_skip_enabled}
                onToggle={() => patch({ auto_skip_enabled: !s.auto_skip_enabled })}
              />
              <ToggleRow
                title="Auto-claim Katheryne daily rewards"
                desc="Automatically claim commission bonus rewards at the Adventurers' Guild."
                checked={s.auto_claim_daily_rewards}
                onToggle={() =>
                  patch({ auto_claim_daily_rewards: !s.auto_claim_daily_rewards })
                }
              />
              <ToggleRow
                title="Auto re-dispatch expeditions"
                desc="Collect completed expeditions and immediately re-dispatch characters."
                checked={s.auto_re_explore}
                onToggle={() => patch({ auto_re_explore: !s.auto_re_explore })}
              />
              <ToggleRow
                title="Quick skip conversations"
                desc="Skip dialogue lines faster without waiting for animations."
                checked={s.quick_skip_dialogue}
                onToggle={() =>
                  patch({ quick_skip_dialogue: !s.quick_skip_dialogue })
                }
              />
              <ToggleRow
                title="Auto-submit quest items"
                desc="Automatically submit requested items in dialogue prompts."
                checked={s.submit_goods}
                onToggle={() => patch({ submit_goods: !s.submit_goods })}
              />
              <ToggleRow
                title="Auto-close popup pages"
                desc="Dismiss tutorial and event popups during automation."
                checked={s.close_popups}
                onToggle={() => patch({ close_popups: !s.close_popups })}
              />
            </SectionCard>

            <SectionCard title="Domains & resin" accent={meta.accent}>
              <InputRow
                title="Target domain"
                desc="BetterGI domain name (supports Chinese or localized name)."
                value={s.domain_name}
                onChange={(v) => patch({ domain_name: v })}
              />
              <InputRow
                title="Domain party name"
                desc="Leave empty to use your currently active party."
                value={s.party_name}
                placeholder="Default active party"
                onChange={(v) => patch({ party_name: v })}
              />
              <ToggleRow
                title="Calculate runs via Training Guide"
                desc="Automatically calculate domain runs needed for Encounter Points."
                checked={s.training_guide_calc_runs}
                onToggle={() =>
                  patch({ training_guide_calc_runs: !s.training_guide_calc_runs })
                }
              />
              <ToggleRow
                title="Specify custom resin usage"
                desc="Use explicit resin counts instead of exhausting all available resin."
                checked={s.specify_resin_use}
                onToggle={() => patch({ specify_resin_use: !s.specify_resin_use })}
              />
              <ToggleRow
                title="Auto-salvage artifacts"
                desc="Salvage low-rarity artifacts when inventory fills up."
                checked={s.auto_artifact_salvage}
                onToggle={() =>
                  patch({ auto_artifact_salvage: !s.auto_artifact_salvage })
                }
              />
              <ToggleRow
                title="Auto-eat healing food"
                desc="Consume NRE food if party HP drops low during domain combat."
                checked={s.auto_eat}
                onToggle={() => patch({ auto_eat: !s.auto_eat })}
              />
            </SectionCard>

            <SectionCard title="Auto-pick & combat" accent={meta.accent}>
              <ToggleRow
                title="Auto-pick drops & interactables"
                desc="Automatically press interact key to pick up loot."
                checked={s.auto_pick_enabled}
                onToggle={() => patch({ auto_pick_enabled: !s.auto_pick_enabled })}
              />
              <ToggleRow
                title="Fast pick mode"
                desc="Pick up items faster with lower recognition delay."
                checked={s.auto_pick_fast_mode}
                onToggle={() =>
                  patch({ auto_pick_fast_mode: !s.auto_pick_fast_mode })
                }
              />
              <ToggleRow
                title="Pick drops after combat"
                desc="Sweep the area for enemy drops after a fight finishes."
                checked={s.pick_drops_after_fight}
                onToggle={() =>
                  patch({ pick_drops_after_fight: !s.pick_drops_after_fight })
                }
              />
              <ToggleRow
                title="Use Kazuha skill to group drops"
                desc="Trigger Kazuha's elemental skill to pull nearby loot together."
                checked={s.kazuha_pickup}
                onToggle={() => patch({ kazuha_pickup: !s.kazuha_pickup })}
              />
              <InputRow
                title="Combat timeout (seconds)"
                desc="Maximum seconds before aborting a stalled fight."
                type="number"
                mono
                value={s.fight_timeout}
                onChange={(v) => patch({ fight_timeout: Number(v) || 120 })}
              />
            </SectionCard>

            <SectionCard title="Launch, overlay & capture" accent={meta.accent}>
              <ToggleRow
                title="Auto-enter game at title screen"
                desc="Automatically click through the login door into Teyvat."
                checked={s.auto_enter_game}
                onToggle={() => patch({ auto_enter_game: !s.auto_enter_game })}
              />
              <ToggleRow
                title="Linked game launch"
                desc="Allow BetterGI to launch Genshin Impact automatically."
                checked={s.linked_start}
                onToggle={() => patch({ linked_start: !s.linked_start })}
              />
              <ToggleRow
                title="Auto-disable Windows HDR"
                desc="Temporarily disable HDR so color/template recognition stays accurate."
                checked={s.auto_disable_hdr}
                onToggle={() => patch({ auto_disable_hdr: !s.auto_disable_hdr })}
              />
              <ToggleRow
                title="Enable overlay mask"
                desc="Show BetterGI's transparent overlay while running."
                checked={s.mask_enabled}
                onToggle={() => patch({ mask_enabled: !s.mask_enabled })}
              />
              <ToggleRow
                title="Show overlay log box"
                desc="Display live bot log messages on the overlay."
                checked={s.show_log_box}
                onToggle={() => patch({ show_log_box: !s.show_log_box })}
              />
              <ToggleRow
                title="Hide UID on overlay"
                desc="Cover your in-game UID during runs and screenshots."
                checked={s.uid_cover_enabled}
                onToggle={() =>
                  patch({ uid_cover_enabled: !s.uid_cover_enabled })
                }
              />
              <SelectRow
                title="Screen capture mode"
                desc="BitBlt is fastest on most setups; WGC works better with some overlays."
                value={s.capture_mode}
                options={[
                  { value: "BitBlt", label: "BitBlt (Recommended)" },
                  { value: "WindowsGraphicsCapture", label: "Windows Graphics Capture" },
                ]}
                onChange={(v) => patch({ capture_mode: v })}
              />
              <ToggleRow
                title="Auto-fix Windows 11 BitBlt"
                desc="Applies Windows 11 compatibility fix for BitBlt capture."
                checked={s.auto_fix_win11_bitblt}
                onToggle={() =>
                  patch({ auto_fix_win11_bitblt: !s.auto_fix_win11_bitblt })
                }
              />
              <InputRow
                title="Game executable path"
                mono
                value={s.install_path}
                onChange={(v) => patch({ install_path: v })}
              />
            </SectionCard>
          </div>
        );
      })()}

      {/* March7thAssistant (Honkai: Star Rail) */}
      {gameId === "StarRail" && (() => {
        const s = draft as March7thSettings;
        const patch = (p: Partial<March7thSettings>) => setDraft({ ...s, ...p });
        return (
          <div className="space-y-4">
            <SectionCard title="Trailblaze Power & domains" accent={meta.accent}>
              <ToggleRow
                title="Spend Trailblaze Power"
                desc="Master switch for automated calyx/cavern/ornament farming."
                checked={s.power_enable}
                onToggle={() => patch({ power_enable: !s.power_enable })}
              />
              <SelectRow
                title="Default domain type"
                desc="Which farming activity to run with remaining Trailblaze Power."
                value={s.instance_type}
                options={HSR_INSTANCE_TYPES}
                onChange={(v) => patch({ instance_type: v })}
              />
              <SelectRow
                title="Golden Calyx preferred world"
                value={s.calyx_golden_preference}
                options={HSR_CALYX_REGIONS}
                onChange={(v) => patch({ calyx_golden_preference: v })}
              />
              <ToggleRow
                title="Use Reserved Trailblaze Power"
                desc="Withdraw overflow Reserved Power when regular power runs out."
                checked={s.use_reserved_trailblaze_power}
                onToggle={() =>
                  patch({
                    use_reserved_trailblaze_power: !s.use_reserved_trailblaze_power,
                  })
                }
              />
              <ToggleRow
                title="Use Fuel items"
                desc="Consume Fuel from inventory to keep farming."
                checked={s.use_fuel}
                onToggle={() => patch({ use_fuel: !s.use_fuel })}
              />
              <ToggleRow
                title="Weekly Echo of War (3×)"
                desc="Prioritize completing 3 weekly Echo of War boss runs."
                checked={s.echo_of_war_enable}
                onToggle={() =>
                  patch({ echo_of_war_enable: !s.echo_of_war_enable })
                }
              />
              <ToggleRow
                title="Borrow support character"
                desc="Use a friend's support character during calyx & cavern runs."
                checked={s.borrow_enable}
                onToggle={() => patch({ borrow_enable: !s.borrow_enable })}
              />
            </SectionCard>

            <SectionCard title="Daily training & rewards" accent={meta.accent}>
              <ToggleRow
                title="Run daily training tasks"
                checked={s.daily_enable}
                onToggle={() => patch({ daily_enable: !s.daily_enable })}
              />
              <ToggleRow
                title="Synthesize material for daily task"
                desc="Use Omni-Synthesizer to quickly complete daily training points."
                checked={s.daily_material_enable}
                onToggle={() =>
                  patch({ daily_material_enable: !s.daily_material_enable })
                }
              />
              <ToggleRow
                title="Claim rewards (master toggle)"
                checked={s.reward_enable}
                onToggle={() => patch({ reward_enable: !s.reward_enable })}
              />
              <ToggleRow
                title="Assignments"
                desc="Claim and re-dispatch daily Assignments."
                checked={s.reward_dispatch_enable}
                onToggle={() =>
                  patch({ reward_dispatch_enable: !s.reward_dispatch_enable })
                }
              />
              <ToggleRow
                title="Mail rewards"
                checked={s.reward_mail_enable}
                onToggle={() =>
                  patch({ reward_mail_enable: !s.reward_mail_enable })
                }
              />
              <ToggleRow
                title="Support credit rewards"
                checked={s.reward_assist_enable}
                onToggle={() =>
                  patch({ reward_assist_enable: !s.reward_assist_enable })
                }
              />
              <ToggleRow
                title="Daily Training milestones"
                checked={s.reward_quest_enable}
                onToggle={() =>
                  patch({ reward_quest_enable: !s.reward_quest_enable })
                }
              />
              <ToggleRow
                title="Nameless Honor (Battle Pass)"
                checked={s.reward_srpass_enable}
                onToggle={() =>
                  patch({ reward_srpass_enable: !s.reward_srpass_enable })
                }
              />
              <ToggleRow
                title="Auto-redeem active promo codes"
                checked={s.reward_redemption_code_enable}
                onToggle={() =>
                  patch({
                    reward_redemption_code_enable: !s.reward_redemption_code_enable,
                  })
                }
              />
              <ToggleRow
                title="Daily event check-in"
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
                checked={s.weekly_divergent_enable}
                onToggle={() =>
                  patch({ weekly_divergent_enable: !s.weekly_divergent_enable })
                }
              />
              <ToggleRow
                title="Currency Wars weekly points"
                checked={s.currencywars_enable}
                onToggle={() =>
                  patch({ currencywars_enable: !s.currencywars_enable })
                }
              />
              <ToggleRow
                title="Memory of Chaos"
                checked={s.forgottenhall_enable}
                onToggle={() =>
                  patch({ forgottenhall_enable: !s.forgottenhall_enable })
                }
              />
              <ToggleRow
                title="Pure Fiction"
                checked={s.purefiction_enable}
                onToggle={() =>
                  patch({ purefiction_enable: !s.purefiction_enable })
                }
              />
              <ToggleRow
                title="Apocalyptic Shadow"
                checked={s.apocalyptic_enable}
                onToggle={() =>
                  patch({ apocalyptic_enable: !s.apocalyptic_enable })
                }
              />
              <ToggleRow
                title="Auto-salvage when relic bag is full"
                checked={s.relic_bag_cleanup_enable}
                onToggle={() =>
                  patch({ relic_bag_cleanup_enable: !s.relic_bag_cleanup_enable })
                }
              />
              <ToggleRow
                title="Weekly 4-star relic salvage"
                checked={s.break_down_level_four_relicset}
                onToggle={() =>
                  patch({
                    break_down_level_four_relicset:
                      !s.break_down_level_four_relicset,
                  })
                }
              />
            </SectionCard>

            <SectionCard title="General & launch" accent={meta.accent}>
              <SelectRow
                title="Action after run finishes"
                value={s.after_finish}
                options={HSR_AFTER_FINISH}
                onChange={(v) => patch({ after_finish: v })}
              />
              <ToggleRow
                title="In-game live log overlay"
                checked={s.log_overlay_enable}
                onToggle={() =>
                  patch({ log_overlay_enable: !s.log_overlay_enable })
                }
              />
              <ToggleRow
                title="Exit immediately on failure"
                checked={s.exit_after_failure}
                onToggle={() =>
                  patch({ exit_after_failure: !s.exit_after_failure })
                }
              />
              <ToggleRow
                title="Check for March7th updates"
                checked={s.check_update}
                onToggle={() => patch({ check_update: !s.check_update })}
              />
              <InputRow
                title="Game executable path"
                mono
                value={s.game_path}
                onChange={(v) => patch({ game_path: v })}
              />
            </SectionCard>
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
                  desc: "OneDragon automation module",
                };
                return (
                  <ToggleRow
                    key={app.app_id}
                    title={info.title}
                    desc={info.desc}
                    checked={app.enabled}
                    onToggle={() => toggleApp(app.app_id)}
                  />
                );
              })}
            </SectionCard>

            <SectionCard title="Battery & charge plan" accent={meta.accent}>
              <ToggleRow
                title="Loop charge plan"
                desc="Repeat the configured farming list until Battery Charge is spent."
                checked={s.charge_plan_loop}
                onToggle={() =>
                  patch({ charge_plan_loop: !s.charge_plan_loop })
                }
              />
              <SelectRow
                title="Auto-restore Battery Charge"
                desc="Whether to consume batteries when regular charge runs out."
                value={s.restore_charge}
                options={ZZZ_RESTORE_OPTIONS}
                onChange={(v) => patch({ restore_charge: v })}
              />
            </SectionCard>

            <SectionCard title="Game & region" accent={meta.accent}>
              <SelectRow
                title="Game language"
                value={s.game_language}
                options={[
                  { value: "en", label: "English (en)" },
                  { value: "zh", label: "Chinese (zh)" },
                ]}
                onChange={(v) => patch({ game_language: v })}
              />
              <SelectRow
                title="Server region"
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
                mono
                value={s.game_path}
                onChange={(v) => patch({ game_path: v })}
              />
            </SectionCard>
          </div>
        );
      })()}
    </div>
  );
}
