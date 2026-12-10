import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { RotateCcw, Save, AlertCircle, FileCode2, ChevronDown, Monitor } from "./icons";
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
  ENDFIELD_PRESETS,
  ENDFIELD_PROTOCOL_RUNS,
  FGO_AFTER_FINISH,
  FGO_APPLE_REFILLS,
  FGO_BATTLE_MODES,
  FGO_CARD_STRATEGIES,
  FGO_CHALDEA_GATE_TYPES,
  FGO_CONNECT_METHODS,
  FGO_DPS_SLOTS,
  FGO_EVENT_ENTRY_INDICES,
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
  getBotEnvProfile,
  saveBotConfig,
  type BetterGiSettings,
  type BotEnvProfile,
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
   SHARED SETTING ROW & SECTION PRIMITIVES
=========================== */

function LabelWithInfo({ title, info }: { title: string; info?: string }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="text-[13px] font-medium text-[var(--text-primary)]">{title}</div>
      {info && (
        <p className="m-0 mt-0.5 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
          {info}
        </p>
      )}
    </div>
  );
}

function SettingRow({
  title,
  info,
  wrap = true,
  control,
}: {
  title: string;
  info?: string;
  wrap?: boolean;
  control: ReactNode;
}) {
  return (
    <div
      className={cn(
        "row-interactive flex items-center justify-between px-4 py-2.5",
        wrap ? "flex-wrap gap-3" : "gap-4"
      )}
    >
      <LabelWithInfo title={title} info={info} />
      {control}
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
    <SettingRow
      title={title}
      info={info}
      wrap={false}
      control={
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
      }
    />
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
    <SettingRow
      title={title}
      info={info}
      control={<HalcyonSelect value={value} options={options} onChange={onChange} />}
    />
  );
}

function SectionCard({
  title,
  subtitle,
  collapsible = false,
  defaultOpen = !collapsible,
  children,
}: {
  title: string;
  subtitle?: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const chevron = (
    <ChevronDown
      className={cn(
        "h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] transition-transform duration-200 ease-[var(--ease-out)]",
        open ? "" : "-rotate-90"
      )}
    />
  );
  return (
    <section className="surface-card overflow-hidden rounded-xl border-white/[0.06]">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "row-interactive flex w-full items-center justify-between px-4 py-2.5 text-left",
          collapsible ? "gap-3" : "gap-2"
        )}
      >
        {collapsible ? (
          <>
            <div className="flex items-center gap-2 min-w-0">
              {chevron}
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
          </>
        ) : (
          <>
            <h3 className="text-[13px] font-medium tracking-[-0.01em] text-[var(--text-primary)]">
              {title}
            </h3>
            {chevron}
          </>
        )}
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

/* ===========================
   SCHEMA-DRIVEN SECTION RENDERER & BUILDERS
=========================== */

type BoolKey<T> = { [K in keyof T]: T[K] extends boolean ? K : never }[keyof T];
type StrKey<T> = { [K in keyof T]: T[K] extends string ? K : never }[keyof T];
type NumKey<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T];

type SelectField<T> = {
  kind: "select";
  key: StrKey<T>;
  title: string;
  info?: string;
  options: SelectOption[] | ((s: T) => SelectOption[]);
  fallback?: string;
  onChange?: (val: string, s: T) => Partial<T>;
  when?: (s: T) => boolean;
};

type TextField<T> = {
  kind: "text";
  key: StrKey<T>;
  title: string;
  info?: string;
  placeholder?: string;
  mono?: boolean;
  fallback?: string;
  when?: (s: T) => boolean;
};

type DomainField<T> = {
  kind: "domain";
  id?: string;
  key?: StrKey<T>;
  title: string;
  info?: string;
  pickerTitle: string | ((s: T) => string);
  options: DomainOption[] | ((s: T) => DomainOption[]);
  getValue?: (s: T) => string;
  onChange?: (val: string, s: T) => Partial<T>;
  when?: (s: T) => boolean;
};

type SettingFieldSpec<T> =
  | { kind: "toggle"; key: BoolKey<T>; title: string; info?: string; when?: (s: T) => boolean }
  | SelectField<T>
  | TextField<T>
  | {
      kind: "number";
      key: NumKey<T>;
      title: string;
      info?: string;
      mono?: boolean;
      parse: (raw: string) => number;
      when?: (s: T) => boolean;
    }
  | DomainField<T>;

interface SettingSectionSpec<T> {
  title: string;
  subtitle?: string;
  collapsible?: boolean;
  fields: SettingFieldSpec<T>[];
}

const toggle = <T,>(
  key: BoolKey<T>,
  title: string,
  info: string,
  when?: (s: T) => boolean
): SettingFieldSpec<T> => ({ kind: "toggle", key, title, info, when });

const select = <T,>(
  key: StrKey<T>,
  title: string,
  info: string,
  options: SelectField<T>["options"],
  extra?: Partial<Pick<SelectField<T>, "fallback" | "onChange" | "when">>
): SettingFieldSpec<T> => ({ kind: "select", key, title, info, options, ...extra });

const text = <T,>(
  key: StrKey<T>,
  title: string,
  info: string,
  extra?: Partial<Pick<TextField<T>, "placeholder" | "mono" | "fallback" | "when">>
): SettingFieldSpec<T> => ({ kind: "text", key, title, info, ...extra });

const num = <T,>(
  key: NumKey<T>,
  title: string,
  info: string,
  parse: (raw: string) => number,
  mono = true
): SettingFieldSpec<T> => ({ kind: "number", key, title, info, parse, mono });

const domain = <T,>(spec: Omit<DomainField<T>, "kind">): SettingFieldSpec<T> => ({
  kind: "domain",
  ...spec,
});

const INPUT_CLASS =
  "h-8 w-full sm:w-[268px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none transition-colors duration-150 hover:border-[var(--border-strong)] focus:border-[var(--border-strong)]";

function SchemaSections<T>({
  sections,
  value: s,
  accent,
  onPatch: patch,
}: {
  sections: SettingSectionSpec<T>[];
  value: T;
  accent: string;
  onPatch: (p: Partial<T>) => void;
}) {
  return (
    <>
      {sections.map((section) => (
        <SectionCard
          key={section.title}
          title={section.title}
          subtitle={section.subtitle}
          collapsible={section.collapsible}
        >
          {section.fields.map((field) => {
            if (field.when && !field.when(s)) return null;

            if (field.kind === "toggle") {
              const checked = Boolean(s[field.key]);
              return (
                <ToggleRow
                  key={String(field.key)}
                  title={field.title}
                  info={field.info}
                  checked={checked}
                  onToggle={() => patch({ [field.key]: !checked } as Partial<T>)}
                />
              );
            }

            if (field.kind === "select") {
              const raw = s[field.key] as unknown as string;
              const val = field.fallback !== undefined ? raw || field.fallback : raw;
              const opts =
                typeof field.options === "function" ? field.options(s) : field.options;
              return (
                <SelectRow
                  key={String(field.key)}
                  title={field.title}
                  info={field.info}
                  value={val}
                  options={opts}
                  onChange={(v) =>
                    patch(
                      field.onChange
                        ? field.onChange(v, s)
                        : ({ [field.key]: v } as Partial<T>)
                    )
                  }
                />
              );
            }

            if (field.kind === "text" || field.kind === "number") {
              const raw = s[field.key];
              const val =
                field.kind === "text" && field.fallback !== undefined
                  ? (raw as unknown as string) || field.fallback
                  : (raw as unknown as string | number);
              return (
                <SettingRow
                  key={String(field.key)}
                  title={field.title}
                  info={field.info}
                  control={
                    <input
                      type={field.kind === "number" ? "number" : "text"}
                      value={val}
                      placeholder={field.kind === "text" ? field.placeholder : undefined}
                      onChange={(e) =>
                        patch({
                          [field.key]:
                            field.kind === "number"
                              ? field.parse(e.target.value)
                              : e.target.value,
                        } as Partial<T>)
                      }
                      className={cn(INPUT_CLASS, field.mono ? "font-mono-tech" : "")}
                    />
                  }
                />
              );
            }

            const opts =
              typeof field.options === "function" ? field.options(s) : field.options;
            const pickerTitle =
              typeof field.pickerTitle === "function"
                ? field.pickerTitle(s)
                : field.pickerTitle;
            const val = field.getValue
              ? field.getValue(s)
              : field.key
              ? (s[field.key] as unknown as string)
              : "";
            return (
              <SettingRow
                key={field.id ?? String(field.key ?? field.title)}
                title={field.title}
                info={field.info}
                control={
                  <DomainPickerField
                    value={val}
                    accent={accent}
                    title={pickerTitle}
                    options={opts}
                    onChange={(v) =>
                      patch(
                        field.onChange
                          ? field.onChange(v, s)
                          : field.key
                          ? ({ [field.key]: v } as Partial<T>)
                          : {}
                      )
                    }
                  />
                }
              />
            );
          })}
        </SectionCard>
      ))}
    </>
  );
}

/* ===========================
   DECLARATIVE PER-BOT SCHEMAS
=========================== */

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

const BUILTIN_ONE_DRAGON_BY_TYPE = new Map(
  BUILTIN_ONE_DRAGON_TASKS.map((t) => [t.taskType, t])
);

const BETTERGI_COMPLETION_OPTIONS: SelectOption[] = [
  { value: "关闭游戏和软件", label: "Close game & BetterGI", sublabel: "Recommended · signals Halcyon immediately" },
  { value: "关闭软件", label: "Close BetterGI only", sublabel: "Leaves Genshin Impact running" },
  { value: "关闭游戏", label: "Close game only", sublabel: "Leaves BetterGI open" },
  { value: "无", label: "Do nothing", sublabel: "Leaves both open" },
  { value: "关机", label: "Shut down PC" },
  { value: "休眠", label: "Hibernate PC" },
  { value: "睡眠", label: "Sleep PC" },
];

const BETTERGI_SECTIONS: SettingSectionSpec<BetterGiSettings>[] = [
  {
    title: "Domains & resin",
    fields: [
      domain({
        key: "domain_name",
        title: "Target domain",
        info: "Choose which Artifact, Talent, or Weapon domain BetterGI farms when spending your daily resin.",
        pickerTitle: "Choose Genshin Impact Domain",
        options: GENSHIN_DOMAINS,
      }),
      text(
        "party_name",
        "Domain party name",
        "Optional in-game party preset name to switch to before entering the domain. Leave blank to keep your active party.",
        { placeholder: "Use currently active party" }
      ),
      toggle("training_guide_calc_runs", "Calculate runs via Training Guide", "Automatically calculates how many domain runs are needed to fill Encounter Points and stops once Resin or targets are met."),
      toggle("specify_resin_use", "Specify custom resin usage", "Use explicit resin counts configured in BetterGI instead of spending all available Original/Condensed Resin."),
      toggle("auto_artifact_salvage", "Auto-salvage artifacts", "Automatically salvages 1–4★ artifacts when your artifact inventory fills up during domain farming."),
      toggle("auto_eat", "Auto-eat healing food", "Triggers your NRE gadget to eat healing food if a party member's HP drops low during combat."),
    ],
  },
  {
    title: "Daily tasks & dialogue",
    fields: [
      toggle("auto_skip_enabled", "Auto-skip dialogue", "Automatically clicks through NPC conversations during daily commissions and Katheryne turn-ins."),
      toggle("auto_claim_daily_rewards", "Auto-claim Katheryne daily rewards", "Talks to Katheryne to claim the 20 Primogem daily commission bonus automatically."),
      toggle("auto_re_explore", "Auto re-dispatch expeditions", "Claims completed expeditions at Katheryne and immediately sends the same characters back out."),
      toggle("quick_skip_dialogue", "Quick skip conversations", "Advances dialogue lines at maximum speed without waiting for voice lines or text animations."),
      toggle("submit_goods", "Auto-submit quest items", "Automatically confirms item submission prompts when an NPC asks for materials."),
      toggle("close_popups", "Auto-close popup pages", "Dismisses event notices, tutorials, and modal popups that could block automation."),
    ],
  },
  {
    title: "Auto-pick & combat",
    fields: [
      toggle("auto_pick_enabled", "Auto-pick drops & interactables", "Automatically presses F to pick up nearby drops, flowers, and interactables."),
      toggle("auto_pick_fast_mode", "Fast pick mode", "Skips item-name OCR verification to pick up loot faster (may pick up unwanted items like cooking pots)."),
      toggle("pick_drops_after_fight", "Pick drops after combat", "Briefly sweeps around the arena after enemies are defeated to collect all dropped materials."),
      toggle("kazuha_pickup", "Use Kazuha skill to group drops", "If Kazuha is in your party, casts his Elemental Skill after combat to pull scattered loot together."),
    ],
  },
  {
    title: "Advanced",
    subtitle: "Launch, overlay & paths",
    collapsible: true,
    fields: [
      num("fight_timeout", "Combat timeout (seconds)", "Maximum duration a single fight can run before BetterGI aborts and recovers.", (v) => Number(v) || 120),
      toggle("auto_enter_game", "Auto-enter game at title screen", "Clicks through the Celestia login door automatically after Genshin launches."),
      toggle("linked_start", "Linked game launch", "Allows BetterGI to launch Genshin Impact automatically when starting a daily run."),
      toggle("mask_enabled", "Enable overlay mask", "Displays BetterGI's transparent HUD overlay on top of the game window."),
      toggle("show_log_box", "Show overlay log box", "Shows real-time BetterGI action logs in the corner of the game screen."),
      toggle("uid_cover_enabled", "Hide UID on overlay", "Masks your bottom-right UID during runs and completion screenshots."),
      text("install_path", "Game executable path", "Full path to GenshinImpact.exe used when launching the game.", { mono: true }),
    ],
  },
];

const MARCH7TH_SECTIONS: SettingSectionSpec<March7thSettings>[] = [
  {
    title: "Trailblaze Power & domains",
    fields: [
      toggle("power_enable", "Spend Trailblaze Power", "Master switch for automated farming. When off, March7th skips all stamina-spending domains during daily runs."),
      select("instance_type", "Farming category", "Choose the type of stamina activity to run with your daily Trailblaze Power.", HSR_INSTANCE_TYPES, {
        onChange: (v) => ({ instance_type: v, instance_name: HSR_STAGES_BY_TYPE[v]?.[0]?.value ?? "" }),
      }),
      domain({
        key: "instance_name",
        title: "Target stage",
        info: "Pick the exact Calyx, Cavern of Corrosion, Stagnant Shadow, or Planar Ornament stage to farm.",
        pickerTitle: (s) => `Choose ${HSR_INSTANCE_TYPES.find((t) => t.value === s.instance_type)?.label ?? "Stage"}`,
        options: (s) => HSR_STAGES_BY_TYPE[s.instance_type] ?? [],
        when: (s) => (HSR_STAGES_BY_TYPE[s.instance_type] ?? []).length > 0,
      }),
      select("calyx_golden_preference", "Golden Calyx preferred world", "Which planet's Golden Calyx to teleport to when farming Credits or EXP.", HSR_CALYX_REGIONS),
      toggle("use_reserved_trailblaze_power", "Use Reserved Trailblaze Power", "Automatically withdraws overflow Reserved Trailblaze Power when your regular stamina runs out."),
      toggle("use_fuel", "Use Fuel items", "Consumes Fuel items from your inventory to keep farming after stamina is empty."),
      toggle("echo_of_war_enable", "Weekly Echo of War (3×)", "Prioritizes spending stamina on your 3 weekly Echo of War boss runs before normal farming."),
      toggle("borrow_enable", "Borrow support character", "Selects a friend's support character automatically to clear calyxes and caverns faster."),
    ],
  },
  {
    title: "Daily training & rewards",
    fields: [
      toggle("daily_enable", "Run daily training tasks", "Completes daily activities to reach 500/500 Daily Training points for 60 Stellar Jades."),
      toggle("daily_material_enable", "Synthesize material for daily task", "Crafts one cheap item in the Omni-Synthesizer whenever that daily objective appears."),
      toggle("reward_enable", "Claim rewards (master toggle)", "Master switch controlling whether March7th collects any of the reward categories below."),
      toggle("reward_dispatch_enable", "Assignments", "Collects completed Assignments and immediately re-dispatches them."),
      toggle("reward_mail_enable", "Mail rewards", "Opens your mailbox and claims all unread attachments."),
      toggle("reward_assist_enable", "Support credit rewards", "Claims Credits earned when friends borrowed your support characters."),
      toggle("reward_quest_enable", "Daily Training milestones", "Claims the 500-point Daily Training reward chests automatically."),
      toggle("reward_srpass_enable", "Nameless Honor (Battle Pass)", "Claims daily/weekly Nameless Honor EXP and unlocked Battle Pass rewards."),
      toggle("reward_redemption_code_enable", "Auto-redeem active promo codes", "Checks March7th's active redemption code list and redeems any unclaimed codes for your account."),
      toggle("activity_dailycheckin_enable", "Daily event check-in", "Claims 7-day / Gift of Odyssey login event passes when active."),
    ],
  },
  {
    title: "Weekly modes & relic cleanup",
    fields: [
      toggle("weekly_divergent_enable", "Divergent Universe weekly points", "Automatically runs Divergent Universe once per week until your weekly point cap is maxed out for Stellar Jades and Herta Bonds."),
      toggle("currencywars_enable", "Currency Wars weekly points", "Automates the Currency Wars seasonal mode to farm weekly point milestones automatically."),
      toggle("forgottenhall_enable", "Memory of Chaos", "Attempts your configured Memory of Chaos endgame floors automatically when a new cycle resets."),
      toggle("purefiction_enable", "Pure Fiction", "Attempts Pure Fiction wave-clear endgame stages automatically on cycle reset."),
      toggle("apocalyptic_enable", "Apocalyptic Shadow", "Attempts Apocalyptic Shadow boss-rush endgame stages automatically on cycle reset."),
      toggle("relic_bag_cleanup_enable", "Auto-salvage when relic bag is full", "If your relic inventory hits the cap mid-farm, automatically salvages 1–4★ relics so farming can continue."),
      toggle("break_down_level_four_relicset", "Weekly 4-star relic salvage", "Once a week, salvages all 4★ and lower relics into Relic EXP materials."),
    ],
  },
  {
    title: "Advanced",
    subtitle: "After-finish action, overlay, failure handling & paths",
    collapsible: true,
    fields: [
      select("after_finish", "Action after run finishes", "Keep set to 'Do nothing' or 'Exit' when using Halcyon's 'Run all dailies' — Halcyon closes Star Rail automatically before moving to ZZZ, whereas Shutdown/Sleep here would power off your PC mid-queue.", HSR_AFTER_FINISH),
      toggle("log_overlay_enable", "In-game live log overlay", "Displays a small floating log window over Star Rail showing what the bot is doing."),
      toggle("exit_after_failure", "Exit immediately on failure", "Closes the bot immediately if an error occurs instead of pausing and waiting for input (recommended for unattended dailies)."),
      toggle("check_update", "Check for March7th updates", "Checks GitHub for newer March7thAssistant releases when the bot starts."),
      text("game_path", "Game executable path", "Full path to StarRail.exe used when launching the game.", { mono: true }),
    ],
  },
];

const ZZZ_REGIONS: SelectOption[] = [
  { value: "asia", label: "Asia" },
  { value: "eu", label: "Europe (EU)" },
  { value: "us", label: "America (US)" },
  { value: "twhkmo", label: "TW / HK / MO" },
  { value: "cn", label: "China (CN)" },
  { value: "cn_b", label: "China Bilibili (CN-B)" },
];

const BUILTIN_ZZZ_APPS: Array<{ appId: string; recommended?: boolean }> = [
  { appId: "email", recommended: true },
  { appId: "daily_signin", recommended: true },
  { appId: "random_play", recommended: true },
  { appId: "coffee", recommended: true },
  { appId: "charge_plan", recommended: true },
  { appId: "engagement_reward", recommended: true },
  { appId: "city_fund", recommended: true },
  { appId: "ridu_weekly", recommended: true },
  { appId: "redemption_code" },
  { appId: "notorious_hunt" },
  { appId: "lost_void" },
  { appId: "suibian_temple" },
  { appId: "drive_disc_dismantle" },
];

const ONEDRAGON_SECTIONS: SettingSectionSpec<OneDragonSettings>[] = [
  {
    title: "Battery & charge plan",
    fields: [
      select("charge_category", "Activity type", "Selects which HIA / Scott Outpost farming category OneDragon runs first in your Charge Plan.", ZZZ_CHARGE_CATEGORIES, {
        fallback: "区域巡防",
        onChange: (nextCat) => {
          const first = (ZZZ_STAGES_BY_CATEGORY[nextCat] ?? [])[0]?.value ?? "";
          const { missionType, missionName } = decodeZzzStageValue(nextCat, first);
          return { charge_category: nextCat, charge_mission_type: missionType, charge_mission_name: missionName };
        },
      }),
      domain({
        id: "charge_stage",
        title: "Target stage",
        info: "Exact stage written to OneDragon's Charge Plan (first priority slot).",
        pickerTitle: "Choose ZZZ Stage",
        options: (s) => ZZZ_STAGES_BY_CATEGORY[s.charge_category || "区域巡防"] ?? [],
        when: (s) => (ZZZ_STAGES_BY_CATEGORY[s.charge_category || "区域巡防"] ?? []).length > 0,
        getValue: (s) => encodeZzzStageValue(s.charge_category || "区域巡防", s.charge_mission_type || "", s.charge_mission_name || ""),
        onChange: (encoded, s) => {
          const { missionType, missionName } = decodeZzzStageValue(s.charge_category || "区域巡防", encoded);
          return { charge_mission_type: missionType, charge_mission_name: missionName };
        },
      }),
      toggle("charge_plan_loop", "Loop charge plan", "Repeats your configured OneDragon farming stages until all available Battery Charge is spent."),
      select("restore_charge", "Auto-restore Battery Charge", "Choose whether OneDragon should consume Ether Batteries or overflow Backup Battery when regular charge runs out.", ZZZ_RESTORE_OPTIONS),
    ],
  },
  {
    title: "Advanced",
    subtitle: "Server region & game path",
    collapsible: true,
    fields: [
      select("game_region", "Server region", "Your Zenless Zone Zero account server region.", ZZZ_REGIONS),
      text("game_path", "Game executable path", "Full path to ZenlessZoneZero.exe used when launching the game.", { mono: true }),
    ],
  },
];

const MAAEND_SECTIONS: SettingSectionSpec<MaaEndSettings>[] = [
  {
    title: "Daily preset & Sanity farming",
    fields: [
      select("preset", "Active MaaEnd preset", "Selects the MaaEnd routine preset Halcyon runs for Arknights: Endfield.", ENDFIELD_PRESETS),
      toggle("protocol_space", "Protocol Space (Sanity spending)", "Automatically runs Protocol Space stages to spend available Sanity."),
      select("protocol_space_runs", "Protocol Space runs", "Maximum successful clears per run before returning to world.", ENDFIELD_PROTOCOL_RUNS, {
        when: (s) => s.protocol_space,
      }),
      toggle("auto_essence", "Auto Essence farming", "Challenges high-density turret nodes and filters optimal essence stats."),
      toggle("auto_check_in", "SKPort web check-in", "Automatically claims your daily SKPort check-in reward via API when Endfield runs."),
    ],
  },
  {
    title: "Dijiang base & daily tasks",
    fields: [
      toggle("dijiang_rewards", "Dijiang ship rewards", "Collects production, clue exchanges, and base rewards on the Dijiang."),
      toggle("visit_friends", "Visit friends", "Visits friend bases and collects social rewards automatically."),
      toggle("credit_shopping", "Credit shop", "Collects daily credits and purchases priority items from the Credit Store."),
      toggle("delivery_jobs", "Delivery jobs (Valley IV & Wuling)", "Accepts and completes regional delivery jobs across unlocked hubs."),
      toggle("sell_product", "Sell surplus products", "Automatically sells excess manufactured goods for regional currency."),
      toggle("daily_rewards", "Claim daily & Protocol Pass rewards", "Claims mailbox, daily activity milestones, events, and Protocol Pass XP."),
    ],
  },
  {
    title: "Advanced",
    subtitle: "Post-run action & game path",
    collapsible: true,
    fields: [
      select("after_finish", "After finish", "Action MaaEnd takes once all daily modules complete.", ENDFIELD_AFTER_FINISH),
      text("game_path", "Game executable path", "Full path to Endfield.exe (Gryphlink installation).", { mono: true }),
    ],
  },
];

const MAA_SECTIONS: SettingSectionSpec<MaaSettings>[] = [
  {
    title: "Sanity & stage farming",
    fields: [
      select("stage", "Target farming stage", "Stage MAA farms during daily Sanity spending. Choose Last to repeat your active event or story stage.", (s) =>
        ARKNIGHTS_STAGES.some((o) => o.value === s.stage)
          ? ARKNIGHTS_STAGES
          : [{ value: s.stage, label: s.stage, sublabel: "Custom stage code" }, ...ARKNIGHTS_STAGES]
      ),
      toggle("startup_auto_fight", "Auto-fight on startup", "Automatically runs the configured farming stage to clear Sanity when MAA starts."),
      num("use_medicine", "Sanity potions to use", "Maximum number of Sanity Potions / Emergency Sanity Samplers MAA may consume per run (0 = natural Sanity only).", (v) => Math.max(0, Number(v) || 0)),
      num("use_stone", "Originite Prime to use", "Maximum Originite Prime refreshes per run (keep at 0 unless event farming).", (v) => Math.max(0, Number(v) || 0)),
    ],
  },
  {
    title: "Base, recruitment & dailies",
    fields: [
      toggle("auto_recruit", "Auto public recruitment", "Reads recruitment tags, selects optimal combinations, and refreshes low-rarity tags automatically."),
      toggle("recruit_expedite", "Use Expedited Plans", "Consumes Expedited Plans to immediately finish recruitments when slots are full."),
      toggle("infra_auto_shift", "RIIC base shift rotation", "Collects Factory/Trading Post output, swaps tired Operators into Dormitories, and assigns clues."),
      toggle("mall_credit_fight", "Credit store & friend visits", "Collects daily Credits, visits friend bases, and buys discounted items in the Credit Store."),
      toggle("award_daily", "Claim daily & weekly rewards", "Claims daily/weekly missions, mail, and login rewards after tasks finish."),
    ],
  },
  {
    title: "Integrated Strategies",
    fields: [
      toggle("roguelike_enable", "Auto Integrated Strategies (Roguelike)", "Automatically grinds Integrated Strategies milestones and Originium Ingots after dailies."),
      select("roguelike_theme", "Roguelike theme", "Which Integrated Strategies theme MAA enters.", ARKNIGHTS_IS_THEMES, {
        when: (s) => s.roguelike_enable,
      }),
    ],
  },
  {
    title: "Advanced",
    subtitle: "Server, after-finish action & game path",
    collapsible: true,
    fields: [
      select("server", "Game server", "Your Arknights client server (YoStar EN for Global PC client).", ARKNIGHTS_SERVERS),
      select("after_finish", "After finish", "Action MAA takes once all daily modules complete.", ENDFIELD_AFTER_FINISH),
      text("game_path", "Game executable path", "Full path to Arknights.exe (YoStar PC client).", { mono: true }),
    ],
  },
];

const NKAS_SECTIONS: SettingSectionSpec<NkasSettings>[] = [
  {
    title: "Outpost & shops",
    fields: [
      toggle("outpost_reward", "Outpost Defense & Wipe Out", "Claims Outpost Defense rewards and uses your daily free Wipe Out."),
      toggle("outpost_dispatch", "Bulletin Board dispatch", "Collects completed Outpost Dispatches and sends Nikkes on new missions."),
      toggle("shop_general", "General Shop (free items)", "Claims the daily free item and optional discounted Core Dust / Battle Data items."),
      toggle("shop_arena", "Arena Shop", "Purchases elemental code manuals and growth materials from the Arena Shop."),
      toggle("advise", "Nikke Advise", "Completes daily Advise bond sessions with your favorite Nikkes."),
    ],
  },
  {
    title: "Ark modes & daily missions",
    fields: [
      toggle("simulation_room", "Simulation Room", "Clears daily Simulation Room sectors to farm Skill & Burst Manuals."),
      toggle("tribe_tower", "Tribe Tower", "Challenges available Tribe Tower and Manufacturer Tower stages."),
      toggle("rookie_arena", "Rookie Arena", "Uses free daily Rookie Arena attempts and collects Special Arena points."),
      toggle("interception", "Interception", "Runs daily Special / Anomaly Interception quick battles for equipment drops."),
      toggle("daily_missions", "Claim daily & pass missions", "Claims all 100-point daily milestones, Mission Pass XP, and mailbox items."),
    ],
  },
  {
    title: "Advanced",
    subtitle: "Server region, post-run action & game path",
    collapsible: true,
    fields: [
      select("server", "Server region", "Your NIKKE account server region.", NIKKE_SERVERS),
      select("after_finish", "After finish", "Action NKAS takes once all daily modules complete.", ENDFIELD_AFTER_FINISH),
      text("game_path", "Game executable path", "Full path to nikke.exe (PC client).", { mono: true }),
    ],
  },
];

function buildFgoFarmingSection(
  planSelectOptions: SelectOption[]
): SettingSectionSpec<MaaFgoSettings> {
  const whenBattle = (s: MaaFgoSettings) => s.daily_battle;
  const whenAutoBattle = (s: MaaFgoSettings) => s.daily_battle && !s.battle_plan;
  return {
    title: "Daily preset & farming",
    fields: [
      select("preset", "Active MaaFgo preset", "Selects the MaaFgo routine preset Halcyon runs headlessly via --autostart --instance Halcyon.", FGO_PRESETS),
      toggle("daily_battle", "Daily battle / quest farming", "Runs Chaldea Gate, Bleached Earth (Ordeal Call), Free Quests, or active Event farming nodes."),
      select("battle_plan", "Active battle plan", "Choose a scripted Turn 1/2/3 plan built below, or use Card Priority Auto-Battle.", planSelectOptions, { fallback: "", when: whenBattle }),
      select("chaldea_gate_type", "Chaldea Gate target", "Preferred Chaldea Gate daily quest when farming Ember, Training Grounds, or Treasure Vault QP.", FGO_CHALDEA_GATE_TYPES, { when: whenBattle }),
      select(
        "event_entry_index",
        "Home screen event banner position",
        "Which event banner on the FGO home screen to enter (counted top-to-bottom below the banner carousel; 1 = top banner).",
        FGO_EVENT_ENTRY_INDICES,
        { fallback: "1", when: (s) => s.daily_battle && s.preset === "EventFarming" }
      ),
      select("run_count", "Battle run limit", "Maximum quest clears per run before stopping.", FGO_RUN_COUNTS, { when: whenBattle }),
      select("apple_refill", "AP refill apples", "Type of Fruit MaaFgo is allowed to consume when AP runs out.", FGO_APPLE_REFILLS, { when: whenBattle }),
      toggle(
        "apple_refill_fallback",
        "Fallback to other apples when empty",
        "When the chosen Fruit runs out, automatically falls back through Golden → Silver → Bronze → Cobalt Fruit (never Saint Quartz).",
        (s) => s.daily_battle && s.apple_refill !== "None"
      ),
      select("support_mode", "Support selection", "How MaaFgo picks a friend Support before entering battle.", FGO_SUPPORT_MODES, { fallback: "first", when: whenBattle }),
      select("card_strategy", "Card priority strategy", "Controls how MaaFgo selects command cards instead of picking randomly.", FGO_CARD_STRATEGIES, { fallback: "balanced", when: whenAutoBattle }),
      select("fill_priority", "Card fill priority", "Whether to complete Chains first or prioritize your Main DPS Servant's cards.", FGO_FILL_PRIORITIES, { fallback: "chain", when: whenAutoBattle }),
      select("preferred_dps_slot", "Preferred Main DPS slot", "Frontline Servant slot whose cards are prioritized during auto-battle.", FGO_DPS_SLOTS, { fallback: "auto", when: whenAutoBattle }),
      toggle("stop_at_max_bond", "Stop at max Bond", "Halts repeated farming automatically if a party Servant hits their Bond level cap."),
      toggle("skip_story", "Skip story dialogues", "Automatically skips story cutscenes during automated quest clearing."),
    ],
  };
}

const MAAFGO_TRAILING_SECTIONS: SettingSectionSpec<MaaFgoSettings>[] = [
  {
    title: "Daily routines & Chaldea tasks",
    fields: [
      toggle("auto_login", "Auto login", "Launches Fate/Grand Order inside the emulator and claims daily login bonuses."),
      toggle("free_fp_summon", "Daily free Friend Point 10-pull", "Performs the free daily 10x Friend Point Summon automatically."),
      toggle("craft_blue_apples", "Craft Cobalt Fruit (Blue Apples)", "Converts spare AP into Cobalt Fruit using Bronze Saplings when not farming."),
      toggle("claim_present_box", "Organize Present Box", "Collects EXP Embers and configured reward stacks from the Present Box."),
    ],
  },
  {
    title: "Advanced",
    subtitle: "Resource pack, Chaldea share import, battle engine, ADB emulator & post-run action",
    collapsible: true,
    fields: [
      text("battle_plan", "Chaldea / Laplace share link or plan filename", "Optional: paste a chaldea.center/laplace URL, Team ID, or filename inside config/Battle/.", { mono: true, fallback: "" }),
      select("resource_pack", "MaaFgo resource pack", "Server asset pack used by MaaFgo (xlxyvergil/MaaFgo supports JP and CN/Bilibili resources).", FGO_RESOURCE_PACKS),
      select("battle_mode", "Auto-battle engine", "Native MaaFramework auto-battle (executes plans built above) or external BBchannel.", FGO_BATTLE_MODES),
      select("connect_method", "Emulator ADB connection", "How MaaFgo connects to your Android emulator (1280×720 16:9 landscape recommended).", FGO_CONNECT_METHODS),
      text("adb_address", "ADB address", "Host and port of your emulator's ADB endpoint (e.g. 127.0.0.1:16384 for MuMu 12). Synced into MaaFgo's Halcyon instance.", { mono: true }),
      select("after_finish", "After finish", "Action MaaFgo takes once all daily modules complete.", FGO_AFTER_FINISH),
      text("emulator_path", "Emulator executable path", "Optional path to MuMuPlayer.exe, dnplayer.exe, or HD-Player.exe.", { mono: true }),
    ],
  },
];

/* ===========================
   MAIN COMPONENT
=========================== */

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
  const [botEnvProfile, setBotEnvProfile] = useState<BotEnvProfile | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setBotEnvProfile(null);
    void getBotEnvProfile(gameId)
      .then((profile) => {
        if (active) setBotEnvProfile(profile);
      })
      .catch(() => {});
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
      try {
        const refreshed = await getBotConfig(gameId);
        if (refreshed.exists && refreshed.settings !== null) {
          setConfigPath(refreshed.path);
          setOriginal(refreshed.settings);
          setDraft(refreshed.settings);
        } else {
          setOriginal(draft);
        }
      } catch {
        setOriginal(draft);
      }
      void getBotEnvProfile(gameId)
        .then((profile) => setBotEnvProfile(profile))
        .catch(() => {});
      halcyonToast.success(`${meta.botName} config saved`, {
        category: "Config",
        description: `Updated automation settings for ${meta.name}.`,
      });
    } catch (err) {
      const errMsg =
        typeof err === "string"
          ? err.trim()
          : err instanceof Error
          ? err.message.trim()
          : "";
      halcyonToast.error(`Could not save ${meta.botName} config`, {
        category: "Config",
        description:
          errMsg || `Failed to write ${meta.botName} configuration to disk.`,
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

      {/* Automatic bot-run environment notice (read-only core behavior) */}
      {botEnvProfile && botEnvProfile.detail && (
        <div className="flex items-start gap-2.5 rounded-xl border border-white/[0.06] bg-[var(--bg-sidebar)]/80 px-3.5 py-2.5">
          <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/[0.06] bg-[var(--bg-glyph-well)]">
            <Monitor className="h-3 w-3" style={{ color: meta.accent }} />
          </span>
          <div className="min-w-0 flex-1 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
            <span className="font-medium text-[var(--text-secondary)]">
              {botEnvProfile.applies ? "Locked bot-run environment:" : "Bot-run environment:"}
            </span>{" "}
            <span className="text-[var(--text-primary)]">{botEnvProfile.summary}</span>
            <span className="mx-1.5 text-[var(--text-subtle)]">·</span>
            <span>{botEnvProfile.detail}</span>
          </div>
        </div>
      )}

      {/* BetterGI (Genshin Impact) */}
      {gameId === "GenshinImpact" &&
        (() => {
          const s = draft as BetterGiSettings;
          const patch = (p: Partial<BetterGiSettings>) => setDraft({ ...s, ...p });
          const currentTasks = s.one_dragon_tasks ?? [];
          const enabledTaskCount = currentTasks.filter((t) => t.enabled).length;
          const presentTypes = new Set(currentTasks.map((t) => t.task_type));
          const missingBuiltins = BUILTIN_ONE_DRAGON_TASKS.filter(
            (b) => !presentTypes.has(b.taskType)
          );

          const toggleExistingTask = (id: string) =>
            patch({
              one_dragon_tasks: currentTasks.map((t) =>
                t.id === id ? { ...t, enabled: !t.enabled } : t
              ),
            });

          const addAndEnableBuiltin = (taskType: string, defaultId: string) =>
            patch({
              one_dragon_tasks: [
                ...currentTasks,
                { id: defaultId, task_type: taskType, enabled: true },
              ],
            });

          const enableRecommendedDailies = () => {
            const next = [...currentTasks];
            for (const b of BUILTIN_ONE_DRAGON_TASKS) {
              if (!b.recommended) continue;
              const idx = next.findIndex((t) => t.task_type === b.taskType);
              if (idx >= 0) {
                next[idx] = { ...next[idx], enabled: true };
              } else {
                next.push({ id: b.defaultId, task_type: b.taskType, enabled: true });
              }
            }
            patch({
              one_dragon_tasks: next,
              one_dragon_completion_action:
                !s.one_dragon_completion_action || s.one_dragon_completion_action === "无"
                  ? "关闭游戏和软件"
                  : s.one_dragon_completion_action,
            });
          };

          return (
            <div className="space-y-4">
              <SectionCard title="One-Dragon routine">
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
                  const known = BUILTIN_ONE_DRAGON_BY_TYPE.get(task.task_type);
                  return (
                    <ToggleRow
                      key={task.id}
                      title={known?.label ?? task.task_type}
                      info={known?.info ?? `Custom BetterGI One-Dragon task (${task.task_type}).`}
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
                  options={BETTERGI_COMPLETION_OPTIONS}
                  onChange={(v) => patch({ one_dragon_completion_action: v })}
                />
              </SectionCard>

              <SchemaSections sections={BETTERGI_SECTIONS} value={s} accent={meta.accent} onPatch={patch} />
            </div>
          );
        })()}

      {/* March7thAssistant (Honkai: Star Rail) */}
      {gameId === "StarRail" && (
        <div className="space-y-4">
          <SchemaSections
            sections={MARCH7TH_SECTIONS}
            value={draft as March7thSettings}
            accent={meta.accent}
            onPatch={(p) => setDraft({ ...(draft as March7thSettings), ...p })}
          />
        </div>
      )}

      {/* OneDragon (Zenless Zone Zero) */}
      {gameId === "ZenlessZoneZero" &&
        (() => {
          const s = draft as OneDragonSettings;
          const patch = (p: Partial<OneDragonSettings>) => setDraft({ ...s, ...p });
          const currentApps = s.apps ?? [];
          const enabledAppCount = currentApps.filter((a) => a.enabled).length;
          const presentAppIds = new Set(currentApps.map((a) => a.app_id));
          const missingBuiltinApps = BUILTIN_ZZZ_APPS.filter(
            (b) => !presentAppIds.has(b.appId)
          );

          const toggleExistingApp = (appId: string) =>
            patch({
              apps: currentApps.map((a) =>
                a.app_id === appId ? { ...a, enabled: !a.enabled } : a
              ),
            });

          const addAndEnableApp = (appId: string) =>
            patch({
              apps: [...currentApps, { app_id: appId, enabled: true }],
            });

          const enableRecommendedZzzDailies = () => {
            const next = [...currentApps];
            for (const b of BUILTIN_ZZZ_APPS) {
              if (!b.recommended) continue;
              const idx = next.findIndex((a) => a.app_id === b.appId);
              if (idx >= 0) {
                next[idx] = { ...next[idx], enabled: true };
              } else {
                next.push({ app_id: b.appId, enabled: true });
              }
            }
            patch({ apps: next });
          };

          const labelFor = (appId: string) =>
            ZZZ_APP_LABELS[appId] ?? {
              title: appId.replace(/_/g, " "),
              info: "OneDragon automated daily module.",
            };

          return (
            <div className="space-y-4">
              <SectionCard title="Daily routine modules">
                {enabledAppCount === 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#e3b978]/35 bg-[#e3b978]/10 px-3.5 py-2.5 text-[12px] text-[var(--text-primary)]">
                    <div className="min-w-0 flex-1 leading-relaxed">
                      <span className="font-medium text-[#e3b978]">
                        No OneDragon modules are enabled.
                      </span>{" "}
                      OneDragon will finish immediately without running dailies until at least one module is enabled below.
                    </div>
                    <button
                      type="button"
                      onClick={enableRecommendedZzzDailies}
                      className="shrink-0 rounded-md border border-[#e3b978]/45 bg-[#e3b978]/15 px-2.5 py-1 text-[11.5px] font-medium text-[#e3b978] transition-colors hover:bg-[#e3b978]/25"
                    >
                      Enable recommended dailies
                    </button>
                  </div>
                )}

                {currentApps.map((app) => {
                  const info = labelFor(app.app_id);
                  return (
                    <ToggleRow
                      key={app.app_id}
                      title={info.title}
                      info={info.info}
                      checked={app.enabled}
                      onToggle={() => toggleExistingApp(app.app_id)}
                    />
                  );
                })}

                {missingBuiltinApps.map((b) => {
                  const info = labelFor(b.appId);
                  return (
                    <ToggleRow
                      key={b.appId}
                      title={info.title}
                      info={info.info}
                      checked={false}
                      onToggle={() => addAndEnableApp(b.appId)}
                    />
                  );
                })}
              </SectionCard>

              <SchemaSections sections={ONEDRAGON_SECTIONS} value={s} accent={meta.accent} onPatch={patch} />
            </div>
          );
        })()}

      {/* MaaEnd (Arknights: Endfield) */}
      {gameId === "Endfield" && (
        <div className="space-y-4">
          <SchemaSections
            sections={MAAEND_SECTIONS}
            value={draft as MaaEndSettings}
            accent={meta.accent}
            onPatch={(p) => setDraft({ ...(draft as MaaEndSettings), ...p })}
          />
        </div>
      )}

      {/* MAA (Arknights) */}
      {gameId === "Arknights" && (
        <div className="space-y-4">
          <SchemaSections
            sections={MAA_SECTIONS}
            value={draft as MaaSettings}
            accent={meta.accent}
            onPatch={(p) => setDraft({ ...(draft as MaaSettings), ...p })}
          />
        </div>
      )}

      {/* NIKKEAutoScript (Goddess of Victory: NIKKE) */}
      {gameId === "Nikke" && (
        <div className="space-y-4">
          <SchemaSections
            sections={NKAS_SECTIONS}
            value={draft as NkasSettings}
            accent={meta.accent}
            onPatch={(p) => setDraft({ ...(draft as NkasSettings), ...p })}
          />
        </div>
      )}

      {/* MaaFgo (Fate/Grand Order) */}
      {gameId === "FateGrandOrder" &&
        (() => {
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
          if (s.battle_plan && !planSelectOptions.some((o) => o.value === s.battle_plan)) {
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
              <SchemaSections
                sections={[buildFgoFarmingSection(planSelectOptions)]}
                value={s}
                accent={meta.accent}
                onPatch={patch}
              />

              {/* Native English Battle Plan Builder */}
              <FgoBattlePlanEditor
                activePlanFile={s.battle_plan || ""}
                resourcePack={s.resource_pack || "JP"}
                onActivatePlan={handleActivateBattlePlan}
                onPlansChanged={setFgoPlans}
              />

              <SchemaSections
                sections={MAAFGO_TRAILING_SECTIONS}
                value={s}
                accent={meta.accent}
                onPatch={patch}
              />
            </div>
          );
        })()}
    </div>
  );
}
