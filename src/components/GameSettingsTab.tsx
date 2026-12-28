import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { RotateCcw, Save, AlertCircle, FileCode2, Monitor } from "./icons";
import { halcyonToast } from "../lib/halcyonToast";
import {
  DomainPickerField,
  HalcyonSelect,
  type DomainOption,
  type SelectOption,
} from "./HalcyonSelect";
import { FgoBattlePlanEditor } from "./FgoBattlePlanEditor";
import {
  BETTERGI_AUTO_STRATEGY,
  GenshinCombatRotationEditor,
} from "./GenshinCombatRotationEditor";
import { PixelLoader } from "./PixelLoader";
import { SegmentedControl, type SegmentedOption } from "./SegmentedControl";
import {
  ARKNIGHTS_IS_THEMES,
  ARKNIGHTS_SERVERS,
  ARKNIGHTS_STAGES,
  ENDFIELD_AFTER_FINISH,
  ENDFIELD_PRESETS,
  ENDFIELD_PROTOCOL_RUNS,
  FGO_AFTER_FINISH,
  FGO_APPLE_PRIORITY_TIERS,
  FGO_APPLE_REFILLS,
  FGO_BATTLE_MODES,
  FGO_BOND_ROTATION_MODES,
  FGO_BOND_ROTATION_SOURCES,
  FGO_BOND_ROTATION_TRIGGERS,
  FGO_CARD_STRATEGIES,
  FGO_CHALDEA_GATE_EMBER_LEVELS,
  FGO_CHALDEA_GATE_EMBER_SUBTYPES,
  FGO_CHALDEA_GATE_TYPES,
  FGO_CN_CHANNELS,
  FGO_CONNECT_METHODS,
  FGO_DPS_SLOTS,
  FGO_EVENT_ENTRY_INDICES,
  FGO_EVENT_SHOP_NOTICE,
  FGO_FILL_PRIORITIES,
  FGO_PARTY_SLOTS,
  FGO_PRESETS,
  FGO_RESOURCE_PACKS,
  FGO_RUN_COUNTS,
  FGO_SUPPORT_MODES,
  GENSHIN_DOMAINS,
  GENSHIN_LEYLINE_TYPES,
  GENSHIN_NATIONS,
  GENSHIN_SERENITEA_TP_TYPES,
  GENSHIN_STYGIAN_BATTLEFIELDS,
  GENSHIN_WORLD_BOSSES,
  HSR_AFTER_FINISH,
  HSR_CALYX_REGIONS,
  HSR_CURRENCYWARS_TYPES,
  HSR_DIVERGENT_TYPES,
  HSR_ECHO_OF_WAR_BOSSES,
  HSR_INSTANCE_TYPES,
  HSR_RELIC_SALVAGE_MATERIALS,
  HSR_SMART_DISCARD_MATCH_RULES,
  HSR_SMART_DISCARD_MODES,
  HSR_SMART_DISCARD_SUBSTAT_RULES,
  HSR_STAGES_BY_TYPE,
  NIKKE_SERVERS,
  NKAS_INTERCEPTION_BOSSES,
  NKAS_SIM_ROOM_DIFFICULTIES,
  ZZZ_APP_LABELS,
  ZZZ_CHARGE_CATEGORIES,
  ZZZ_DRIVE_DISC_DISMANTLE_LEVELS,
  ZZZ_LOST_VOID_EXTRA_TASKS,
  ZZZ_RESTORE_OPTIONS,
  ZZZ_STAGES_BY_CATEGORY,
  decodeZzzStageValue,
  encodeZzzStageValue,
  formatGenshinBossLabel,
} from "../lib/gameOptions";
import {
  getBotConfig,
  getBotEnvProfile,
  listBetterGiBosses,
  listBetterGiCombatStrategies,
  listFgoBattlePlans,
  saveBotConfig,
  type BetterGiSettings,
  type BetterGiStrategySummary,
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
   SHARED CONFIG HUB PRIMITIVES
=========================== */

function SwitchControl({
  checked,
  onToggle,
  ariaLabel,
}: {
  checked: boolean;
  onToggle: () => void;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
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
  );
}

function LabelWithInfo({ title, info }: { title: string; info?: string }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="text-[12.5px] font-medium text-[var(--text-primary)]">{title}</div>
      {info && (
        <p className="m-0 mt-0.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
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
        wrap ? "flex-wrap gap-2.5" : "gap-3"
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
      control={<SwitchControl checked={checked} onToggle={onToggle} ariaLabel={title} />}
    />
  );
}

function SelectRow({
  title,
  info,
  value,
  options,
  searchable = false,
  onChange,
}: {
  title: string;
  info?: string;
  value: string;
  options: SelectOption[];
  searchable?: boolean;
  onChange: (val: string) => void;
}) {
  return (
    <SettingRow
      title={title}
      info={info}
      control={
        <HalcyonSelect
          value={value}
          options={options}
          searchable={searchable}
          onChange={onChange}
          className="w-full sm:w-[216px]"
        />
      }
    />
  );
}

function HubCard({
  title,
  subtitle,
  badge,
  badgeTone = "muted",
  headerToggle,
  spanFull = false,
  dimmed = false,
  children,
}: {
  title: string;
  subtitle?: string;
  badge?: string;
  badgeTone?: "active" | "muted" | "warning";
  headerToggle?: {
    checked: boolean;
    onToggle: () => void;
    label?: string;
  };
  spanFull?: boolean;
  dimmed?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        "surface-card overflow-hidden rounded-xl border-white/[0.065] transition-opacity duration-150",
        spanFull ? "lg:col-span-2" : "",
        dimmed ? "opacity-80" : ""
      )}
    >
      <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/45 px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[13px] font-medium tracking-[-0.01em] text-[var(--text-primary)]">
              {title}
            </h3>
            {badge && (
              <span
                className={cn(
                  "status-pill-subtle",
                  badgeTone === "active"
                    ? "border-[var(--tone-success)]/30 bg-[var(--tone-success)]/12 text-[var(--tone-success)]"
                    : badgeTone === "warning"
                    ? "border-[var(--tone-warning)]/30 bg-[var(--tone-warning)]/12 text-[var(--tone-warning)]"
                    : "border-white/[0.08] bg-white/[0.03] text-[var(--text-subtle)]"
                )}
              >
                {badge}
              </span>
            )}
          </div>
          {subtitle && (
            <p className="m-0 mt-0.5 text-[11px] text-[var(--text-subtle)] truncate">
              {subtitle}
            </p>
          )}
        </div>

        {headerToggle && (
          <div className="flex items-center gap-2 shrink-0">
            {headerToggle.label && (
              <span className="text-[11px] text-[var(--text-subtle)]">
                {headerToggle.label}
              </span>
            )}
            <SwitchControl
              checked={headerToggle.checked}
              onToggle={headerToggle.onToggle}
              ariaLabel={`Toggle ${title}`}
            />
          </div>
        )}
      </div>

      <div className="divide-y divide-[var(--border-subtle)]">{children}</div>
    </section>
  );
}

/* ===========================
   SCHEMA-DRIVEN CARD RENDERER
=========================== */

type BoolKey<T> = { [K in keyof T]: T[K] extends boolean ? K : never }[keyof T];
type StrKey<T> = { [K in keyof T]: T[K] extends string ? K : never }[keyof T];
type NumKey<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T];
type StrArrayKey<T> = { [K in keyof T]: T[K] extends string[] ? K : never }[keyof T];

type SelectField<T> = {
  kind: "select";
  key: StrKey<T>;
  title: string;
  info?: string;
  options: SelectOption[] | ((s: T) => SelectOption[]);
  fallback?: string;
  searchable?: boolean;
  onChange?: (val: string, s: T) => Partial<T>;
  when?: (s: T) => boolean;
};

type NumSelectField<T> = {
  kind: "num-select";
  key: NumKey<T>;
  title: string;
  info?: string;
  options: SelectOption[];
  fallback?: number;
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

type ChipsField<T> = {
  kind: "chips";
  key: StrArrayKey<T>;
  title: string;
  info?: string;
  options: SelectOption[];
  warningWhenEmpty?: string;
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
  | NumSelectField<T>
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
  | ChipsField<T>
  | DomainField<T>;

interface SettingCardSpec<T> {
  id?: string;
  title: string | ((s: T) => string);
  subtitle?: string | ((s: T) => string | undefined);
  spanFull?: boolean | ((s: T) => boolean);
  getBadge?: (s: T) => { text: string; tone?: "active" | "muted" | "warning" } | null;
  when?: (s: T) => boolean;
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
  extra?: Partial<Pick<SelectField<T>, "fallback" | "searchable" | "onChange" | "when">>
): SettingFieldSpec<T> => ({ kind: "select", key, title, info, options, ...extra });

const numSelect = <T,>(
  key: NumKey<T>,
  title: string,
  info: string,
  options: SelectOption[],
  extra?: Partial<Pick<NumSelectField<T>, "fallback" | "when">>
): SettingFieldSpec<T> => ({ kind: "num-select", key, title, info, options, ...extra });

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
  extra?: { mono?: boolean; when?: (s: T) => boolean }
): SettingFieldSpec<T> => ({
  kind: "number",
  key,
  title,
  info,
  parse,
  mono: extra?.mono ?? true,
  when: extra?.when,
});

const chips = <T,>(
  key: StrArrayKey<T>,
  title: string,
  info: string,
  options: SelectOption[],
  extra?: Partial<Pick<ChipsField<T>, "warningWhenEmpty" | "when">>
): SettingFieldSpec<T> => ({ kind: "chips", key, title, info, options, ...extra });

const domain = <T,>(spec: Omit<DomainField<T>, "kind">): SettingFieldSpec<T> => ({
  kind: "domain",
  ...spec,
});

const INPUT_CLASS =
  "h-8 w-full sm:w-[216px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none transition-colors duration-150 hover:border-[var(--border-strong)] focus:border-[var(--border-strong)]";

function renderFields<T>(
  fields: SettingFieldSpec<T>[],
  s: T,
  accent: string,
  patch: (p: Partial<T>) => void
) {
  return fields.map((field) => {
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
      const opts = typeof field.options === "function" ? field.options(s) : field.options;
      return (
        <SelectRow
          key={String(field.key)}
          title={field.title}
          info={field.info}
          value={val}
          options={opts}
          searchable={field.searchable}
          onChange={(v) =>
            patch(
              field.onChange ? field.onChange(v, s) : ({ [field.key]: v } as Partial<T>)
            )
          }
        />
      );
    }

    if (field.kind === "num-select") {
      const raw = Number(s[field.key]);
      const val = String(Number.isFinite(raw) && raw > 0 ? raw : field.fallback ?? 1);
      return (
        <SelectRow
          key={String(field.key)}
          title={field.title}
          info={field.info}
          value={val}
          options={field.options}
          onChange={(v) =>
            patch({ [field.key]: Number(v) || field.fallback || 1 } as Partial<T>)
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
                    field.kind === "number" ? field.parse(e.target.value) : e.target.value,
                } as Partial<T>)
              }
              className={cn(INPUT_CLASS, field.mono ? "font-mono-tech" : "")}
            />
          }
        />
      );
    }

    if (field.kind === "chips") {
      const current = Array.isArray(s[field.key]) ? (s[field.key] as unknown as string[]) : [];
      const selectedSet = new Set(current);
      const toggleChip = (val: string) => {
        const nextSet = new Set(selectedSet);
        if (nextSet.has(val)) {
          nextSet.delete(val);
        } else {
          nextSet.add(val);
        }
        const ordered = field.options
          .map((opt) => opt.value)
          .filter((v) => nextSet.has(v));
        patch({ [field.key]: ordered } as Partial<T>);
      };
      return (
        <div key={String(field.key)} className="row-interactive px-4 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <LabelWithInfo title={field.title} info={field.info} />
            <div className="flex flex-wrap items-center gap-1.5">
              {field.options.map((opt) => {
                const active = selectedSet.has(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    title={opt.sublabel || opt.label}
                    onClick={() => toggleChip(opt.value)}
                    className={cn(
                      "btn-press h-7 rounded-md border px-2.5 text-[11.5px] font-medium transition-colors duration-150 cursor-pointer",
                      active
                        ? "border-[var(--switch-on-bg)] bg-[var(--switch-on-bg)]/18 text-[var(--text-primary)]"
                        : "border-[var(--border-hairline)] bg-[var(--bg-sidebar)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-secondary)]"
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
          {current.length === 0 && field.warningWhenEmpty && (
            <p className="m-0 mt-1.5 text-[11px] leading-relaxed text-[var(--tone-warning)]">
              {field.warningWhenEmpty}
            </p>
          )}
        </div>
      );
    }

    const opts = typeof field.options === "function" ? field.options(s) : field.options;
    const pickerTitle =
      typeof field.pickerTitle === "function" ? field.pickerTitle(s) : field.pickerTitle;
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
  });
}

function SchemaCardGrid<T>({
  cards,
  value: s,
  accent,
  onPatch: patch,
}: {
  cards: SettingCardSpec<T>[];
  value: T;
  accent: string;
  onPatch: (p: Partial<T>) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2 items-start">
      {cards
        .filter((card) => !card.when || card.when(s))
        .map((card) => {
          const badgeInfo = card.getBadge ? card.getBadge(s) : null;
          const title = typeof card.title === "function" ? card.title(s) : card.title;
          const subtitle =
            typeof card.subtitle === "function" ? card.subtitle(s) : card.subtitle;
          const spanFull =
            typeof card.spanFull === "function" ? card.spanFull(s) : card.spanFull;
          return (
            <HubCard
              key={card.id ?? title}
              title={title}
              subtitle={subtitle}
              badge={badgeInfo?.text}
              badgeTone={badgeInfo?.tone}
              spanFull={spanFull}
            >
              {renderFields(card.fields, s, accent, patch)}
            </HubCard>
          );
        })}
    </div>
  );
}

/* ===========================
   SHARED OPTION CATALOGS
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
    taskType: "自动幽境危战",
    defaultId: "c64d82e5-5a7f-4b1c-9e66-1f8d3a5b9c04",
    label: "Auto Stygian Onslaught",
    info: "Challenges your configured Stygian Onslaught battlefield and claims artifact rewards.",
  },
  {
    taskType: "领取每日奖励",
    defaultId: "203d5e76-7d44-4464-a434-f6eceedbbfff",
    label: "Claim daily, expedition & Battle Pass rewards",
    info: "Claims Encounter Points, talks to Katheryne, re-dispatches expeditions, and claims Battle Pass rewards.",
    recommended: true,
  },
  {
    taskType: "领取尘歌壶奖励",
    defaultId: "b52c91a4-3f6e-4a0b-8d55-9e7c2f4a8b03",
    label: "Claim Serenitea Pot rewards",
    info: "Enters the Serenitea Pot and collects Realm Currency and Companionship EXP.",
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

const GENSHIN_GUARDIAN_SLOTS: SelectOption[] = [
  { value: "", label: "Disabled", sublabel: "Follow combat rotation without priority guard" },
  { value: "1", label: "Party Slot 1", sublabel: "Prioritize Slot 1 shield / heal on combat start" },
  { value: "2", label: "Party Slot 2", sublabel: "Prioritize Slot 2 shield / heal on combat start" },
  { value: "3", label: "Party Slot 3", sublabel: "Prioritize Slot 3 shield / heal on combat start" },
  { value: "4", label: "Party Slot 4", sublabel: "Prioritize Slot 4 shield / heal on combat start" },
];

const HSR_DIVERGENT_LEVELS: SelectOption[] = [
  { value: "1", label: "Difficulty I" },
  { value: "2", label: "Difficulty II" },
  { value: "3", label: "Difficulty III" },
  { value: "4", label: "Difficulty IV" },
  { value: "5", label: "Difficulty V" },
  { value: "6", label: "Difficulty VI" },
];

const WEEKDAY_OPTIONS: SelectOption[] = [
  { value: "1", label: "Monday" },
  { value: "2", label: "Tuesday" },
  { value: "3", label: "Wednesday" },
  { value: "4", label: "Thursday" },
  { value: "5", label: "Friday" },
  { value: "6", label: "Saturday" },
  { value: "7", label: "Sunday" },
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

/* ===========================
   PER-GAME TABBED CARD SPECS
=========================== */

const BETTERGI_OVERVIEW_CARDS: SettingCardSpec<BetterGiSettings>[] = [
  {
    title: "Daily tasks & dialogue",
    subtitle: "Katheryne turn-ins, expeditions & conversation skipping",
    getBadge: (s) => {
      const n = [
        s.auto_skip_enabled,
        s.auto_claim_daily_rewards,
        s.auto_re_explore,
        s.quick_skip_dialogue,
        s.submit_goods,
        s.close_popups,
      ].filter(Boolean).length;
      return { text: `${n}/6 active`, tone: n > 0 ? "active" : "muted" };
    },
    fields: [
      toggle("auto_skip_enabled", "Auto-skip dialogue", "Clicks through NPC conversations during commissions and Katheryne turn-ins."),
      toggle("auto_claim_daily_rewards", "Auto-claim Katheryne daily rewards", "Talks to Katheryne to claim the 20 Primogem daily commission bonus."),
      toggle("auto_re_explore", "Auto re-dispatch expeditions", "Claims completed expeditions and immediately re-sends the same characters."),
      toggle("quick_skip_dialogue", "Quick skip conversations", "Advances dialogue lines at maximum speed without waiting for voice lines."),
      toggle("submit_goods", "Auto-submit quest items", "Automatically confirms item submission prompts when an NPC asks for materials."),
      toggle("close_popups", "Auto-close popup pages", "Dismisses event notices, tutorials, and modal popups that could block runs."),
    ],
  },
  {
    title: "Auto-pick & loot",
    subtitle: "World drops, interactables & post-combat sweep",
    getBadge: (s) => ({
      text: s.auto_pick_enabled ? "Enabled" : "Off",
      tone: s.auto_pick_enabled ? "active" : "muted",
    }),
    fields: [
      toggle("auto_pick_enabled", "Auto-pick drops & interactables", "Automatically presses F to pick up nearby drops, flowers, and interactables."),
      toggle("auto_pick_fast_mode", "Fast pick mode", "Skips item-name OCR verification for faster loot pickup."),
      toggle("pick_drops_after_fight", "Pick drops after combat", "Sweeps around the arena after enemies are defeated to collect materials."),
      toggle("kazuha_pickup", "Use Kazuha skill to group drops", "Casts Kazuha's Elemental Skill after combat to pull scattered drops together."),
    ],
  },
];

const BETTERGI_UTILITY_CARDS: SettingCardSpec<BetterGiSettings>[] = [
  {
    title: "Regions & daily utility",
    subtitle: "Crafting bench, Adventurers' Guild, resin reserve & Serenitea Pot",
    fields: [
      select("crafting_bench_country", "Crafting Bench nation", "Nation teleported to when crafting Condensed Resin.", GENSHIN_NATIONS, {
        fallback: "枫丹",
      }),
      select("adventurers_guild_country", "Adventurers' Guild nation", "Nation teleported to when claiming daily rewards and expeditions from Katheryne.", GENSHIN_NATIONS, {
        fallback: "枫丹",
      }),
      text("daily_reward_party_name", "Daily reward / friendship party", "Optional party preset switched to before claiming commission & Katheryne friendship EXP.", {
        placeholder: "Keep active party",
      }),
      num("min_resin_to_keep", "Minimum resin to keep", "Original Resin floor kept unspent when crafting Condensed Resin (0 = convert all).", (v) =>
        Math.max(0, Number(v) || 0)
      ),
      select("serenitea_pot_tp_type", "Serenitea Pot entry method", "How BetterGI enters your Serenitea Pot to collect Realm Currency and Friendship EXP.", GENSHIN_SERENITEA_TP_TYPES, {
        fallback: "地图传送",
      }),
    ],
  },
  {
    title: "Launch, overlay & paths",
    subtitle: "Startup behavior, HUD overlay & executable path",
    fields: [
      toggle("auto_enter_game", "Auto-enter game at title screen", "Clicks through the Celestia login door automatically after launch."),
      toggle("linked_start", "Linked game launch", "Allows BetterGI to launch Genshin Impact automatically when starting a run."),
      toggle("mask_enabled", "Enable overlay mask", "Displays BetterGI's transparent HUD overlay on top of the game window."),
      toggle("show_log_box", "Show overlay log box", "Shows real-time BetterGI action logs in the corner of the game screen."),
      toggle("uid_cover_enabled", "Hide UID on overlay", "Masks your bottom-right UID during runs and completion screenshots."),
      text("install_path", "Game executable path", "Full path to GenshinImpact.exe used when launching the game.", { mono: true }),
    ],
  },
];

const MARCH7TH_DAILY_CARDS: SettingCardSpec<March7thSettings>[] = [
  {
    title: "Trailblaze Power & domains",
    subtitle: "Primary stamina farming target and refills",
    getBadge: (s) => ({
      text: s.power_enable
        ? HSR_INSTANCE_TYPES.find((t) => t.value === s.instance_type)?.label ?? "Active"
        : "Paused",
      tone: s.power_enable ? "active" : "muted",
    }),
    fields: [
      toggle("power_enable", "Spend Trailblaze Power", "Master switch for automated stamina farming during daily runs."),
      select("instance_type", "Farming category", "Stamina activity to run with your daily Trailblaze Power.", HSR_INSTANCE_TYPES, {
        onChange: (v) => ({
          instance_type: v,
          instance_name: HSR_STAGES_BY_TYPE[v]?.[0]?.value ?? "",
        }),
      }),
      domain({
        key: "instance_name",
        title: "Target stage",
        info: "Exact Calyx, Cavern of Corrosion, Stagnant Shadow, or Planar Ornament stage to farm.",
        pickerTitle: (s) =>
          `Choose ${HSR_INSTANCE_TYPES.find((t) => t.value === s.instance_type)?.label ?? "Stage"}`,
        options: (s) => HSR_STAGES_BY_TYPE[s.instance_type] ?? [],
        when: (s) => (HSR_STAGES_BY_TYPE[s.instance_type] ?? []).length > 0,
      }),
      select("calyx_golden_preference", "Golden Calyx preferred world", "Preferred planet when farming Credits or EXP Calyxes.", HSR_CALYX_REGIONS),
      toggle("use_reserved_trailblaze_power", "Use Reserved Trailblaze Power", "Withdraws overflow Reserved Trailblaze Power when regular stamina runs out."),
      toggle("use_fuel", "Use Fuel items", "Consumes Fuel items from inventory to continue farming."),
      toggle("borrow_enable", "Borrow support character", "Selects a friend's support character automatically to clear stages faster."),
    ],
  },
  {
    title: "Daily training & rewards",
    subtitle: "500-point daily checklist, assignments & mail",
    getBadge: (s) => ({
      text: s.daily_enable ? "Daily ON" : "Daily OFF",
      tone: s.daily_enable ? "active" : "muted",
    }),
    fields: [
      toggle("daily_enable", "Run daily training tasks", "Completes daily activities to reach 500/500 Daily Training points."),
      toggle("daily_material_enable", "Synthesize material for daily task", "Crafts one cheap item in the Omni-Synthesizer whenever that objective appears."),
      toggle("reward_enable", "Claim rewards (master toggle)", "Master switch controlling whether March7th collects the rewards below."),
      toggle("reward_dispatch_enable", "Assignments", "Collects completed Assignments and immediately re-dispatches them."),
      toggle("reward_mail_enable", "Mail rewards", "Opens mailbox and claims all unread attachments."),
      toggle("reward_assist_enable", "Support credit rewards", "Claims Credits earned when friends borrowed your support characters."),
      toggle("reward_quest_enable", "Daily Training milestones", "Claims the 500-point Daily Training reward chests."),
      toggle("reward_srpass_enable", "Nameless Honor (Battle Pass)", "Claims daily/weekly Nameless Honor EXP and unlocked tiers."),
      toggle("reward_redemption_code_enable", "Auto-redeem active promo codes", "Checks March7th's promo code list and redeems unclaimed codes."),
      toggle("activity_dailycheckin_enable", "Daily event check-in", "Claims 7-day / Gift of Odyssey login passes when active."),
    ],
  },
];

const whenSmartDiscard = (s: March7thSettings) =>
  (s.relic_bag_cleanup_enable && s.relic_bag_cleanup_smart_discard_enable) ||
  (s.break_down_level_four_relicset && s.weekly_relic_smart_discard_enable);

const MARCH7TH_WEEKLY_CARDS: SettingCardSpec<March7thSettings>[] = [
  {
    title: "Echo of War & Divergent Universe",
    subtitle: "Weekly bosses, Divergent Universe & Currency Wars",
    getBadge: (s) => {
      const n = [
        s.echo_of_war_enable,
        s.weekly_divergent_enable,
        s.currencywars_enable,
      ].filter(Boolean).length;
      return { text: `${n}/3 enabled`, tone: n > 0 ? "active" : "muted" };
    },
    fields: [
      toggle("echo_of_war_enable", "Weekly Echo of War (3×)", "Prioritizes spending stamina on your 3 weekly Echo of War boss runs."),
      select("echo_of_war_name", "Echo of War target boss", "Weekly boss farmed when Echo of War is enabled.", HSR_ECHO_OF_WAR_BOSSES, {
        searchable: true,
      }),
      toggle("weekly_divergent_enable", "Divergent Universe weekly points", "Runs Divergent Universe weekly until point rewards are maxed out."),
      select("weekly_divergent_type", "Divergent Universe mode", "Conventional or weekly featured Cyclical Extrapolation.", HSR_DIVERGENT_TYPES, {
        fallback: "normal",
      }),
      numSelect("weekly_divergent_level", "Divergent Universe difficulty", "Target difficulty tier (I–VI) for weekly Divergent Universe clears.", HSR_DIVERGENT_LEVELS, {
        fallback: 5,
      }),
      toggle("divergent_guide_enable", "Auto-apply a Divergent Universe guide", "At the first Equation choice of a new run, applies the most bookmarked of the top four in-game guides."),
      toggle("divergent_guide_use_team", "Use the guide’s recommended team", "Uses the guide’s first recommended team. Turn off to keep your current team.", (s) => s.divergent_guide_enable),
      toggle("currencywars_enable", "Currency Wars weekly points", "Automates the seasonal Currency Wars mode for weekly point milestones."),
      select("currencywars_type", "Currency Wars mode", "Choose Standard or Overclock mode for weekly Currency Wars runs.", HSR_CURRENCYWARS_TYPES, {
        fallback: "normal",
      }),
    ],
  },
  {
    title: "Endgame modes & relic cleanup",
    subtitle: "Cycle resets and automatic relic salvaging",
    getBadge: (s) => {
      const n = [
        s.forgottenhall_enable,
        s.purefiction_enable,
        s.apocalyptic_enable,
      ].filter(Boolean).length;
      return { text: `${n}/3 endgame`, tone: n > 0 ? "active" : "muted" };
    },
    fields: [
      toggle("forgottenhall_enable", "Memory of Chaos", "Attempts Memory of Chaos endgame floors automatically on cycle reset."),
      toggle("purefiction_enable", "Pure Fiction", "Attempts Pure Fiction wave-clear stages automatically on cycle reset."),
      toggle("apocalyptic_enable", "Apocalyptic Shadow", "Attempts Apocalyptic Shadow boss-rush stages automatically on cycle reset."),
      toggle("relic_bag_cleanup_enable", "Auto-salvage when relic bag is full", "Salvages 1–4★ relics mid-farm if your relic inventory hits cap."),
      toggle("relic_bag_cleanup_smart_discard_enable", "Smart Discard when full", "Runs Smart Discard and salvages discarded 5★ relics when the bag fills up during farming.", (s) => s.relic_bag_cleanup_enable),
      toggle("break_down_level_four_relicset", "Weekly 4-star relic salvage", "Once a week, salvages all 4★ and lower relics into Relic EXP."),
      toggle("weekly_relic_smart_discard_enable", "Weekly Smart Discard", "Runs Smart Discard and salvages discarded 5★ relics during weekly cleanup.", (s) => s.break_down_level_four_relicset),
      select("relic_salvage_five_star_material", "5-star salvage output", "Choose what you receive for salvaging discarded 5★ relics.", HSR_RELIC_SALVAGE_MATERIALS, {
        fallback: "remains",
        when: whenSmartDiscard,
      }),
      select("weekly_relic_smart_discard_mode", "Smart Discard mode", "Apply the official rules below or keep your current in-game filters.", HSR_SMART_DISCARD_MODES, {
        fallback: "recommended",
        when: whenSmartDiscard,
      }),
      select("weekly_relic_smart_discard_match_rule", "Character match rule", "Filter relics by which characters they match.", HSR_SMART_DISCARD_MATCH_RULES, {
        fallback: "no_recommended",
        when: (s) => whenSmartDiscard(s) && s.weekly_relic_smart_discard_mode === "recommended",
      }),
      select("weekly_relic_smart_discard_substat_rule", "Effective substats", "Filter relics by the number of effective substats.", HSR_SMART_DISCARD_SUBSTAT_RULES, {
        fallback: "0",
        when: (s) => whenSmartDiscard(s) && s.weekly_relic_smart_discard_mode === "recommended",
      }),
    ],
  },
];

const MARCH7TH_AUTOMATION_CARDS: SettingCardSpec<March7thSettings>[] = [
  {
    title: "Post-run & failure handling",
    subtitle: "After-finish action, overlay & updates",
    spanFull: true,
    fields: [
      select("after_finish", "Action after run finishes", "Keep set to 'Do nothing' or 'Exit' when using Halcyon's 'Run all dailies' so Star Rail doesn't power off your PC mid-queue.", HSR_AFTER_FINISH),
      toggle("log_overlay_enable", "In-game live log overlay", "Displays a floating log window over Star Rail showing bot progress."),
      toggle("exit_after_failure", "Exit immediately on failure", "Closes the bot immediately on error instead of pausing for input."),
      toggle("check_update", "Check for March7th updates", "Checks GitHub for newer March7thAssistant releases on startup."),
      text("game_path", "Game executable path", "Full path to StarRail.exe used when launching the game.", { mono: true }),
    ],
  },
];

const ONEDRAGON_CHARGE_CARDS: SettingCardSpec<OneDragonSettings>[] = [
  {
    title: "Battery & charge plan",
    subtitle: "First-priority HIA / Scott Outpost farming & auto-battle",
    getBadge: (s) => ({
      text: ZZZ_CHARGE_CATEGORIES.find((c) => c.value === s.charge_category)?.label ?? "Charge Plan",
      tone: "active",
    }),
    fields: [
      select("charge_category", "Activity type", "HIA / Scott Outpost farming category run first in your Charge Plan.", ZZZ_CHARGE_CATEGORIES, {
        fallback: "区域巡防",
        onChange: (nextCat) => {
          const first = (ZZZ_STAGES_BY_CATEGORY[nextCat] ?? [])[0]?.value ?? "";
          const { missionType, missionName } = decodeZzzStageValue(nextCat, first);
          return {
            charge_category: nextCat,
            charge_mission_type: missionType,
            charge_mission_name: missionName,
          };
        },
      }),
      domain({
        id: "charge_stage",
        title: "Target stage",
        info: "Exact stage written to OneDragon's Charge Plan (first priority slot).",
        pickerTitle: "Choose ZZZ Stage",
        options: (s) => ZZZ_STAGES_BY_CATEGORY[s.charge_category || "区域巡防"] ?? [],
        when: (s) => (ZZZ_STAGES_BY_CATEGORY[s.charge_category || "区域巡防"] ?? []).length > 0,
        getValue: (s) =>
          encodeZzzStageValue(
            s.charge_category || "区域巡防",
            s.charge_mission_type || "",
            s.charge_mission_name || ""
          ),
        onChange: (encoded, s) => {
          const { missionType, missionName } = decodeZzzStageValue(
            s.charge_category || "区域巡防",
            encoded
          );
          return { charge_mission_type: missionType, charge_mission_name: missionName };
        },
      }),
      text("charge_plan_auto_battle", "Auto-battle combat template", "OneDragon auto-battle template used for this Charge Plan slot (e.g. 全配队通用 or a team preset).", {
        placeholder: "全配队通用",
      }),
      toggle("charge_plan_loop", "Loop charge plan", "Repeats configured farming stages until all available Battery Charge is spent."),
      select("restore_charge", "Auto-restore Battery Charge", "Whether OneDragon consumes Backup Battery or Ether Batteries when empty.", ZZZ_RESTORE_OPTIONS),
    ],
  },
  {
    title: "Client & region",
    subtitle: "Server region and game executable path",
    fields: [
      select("game_region", "Server region", "Your Zenless Zone Zero account server region.", ZZZ_REGIONS),
      text("game_path", "Game executable path", "Full path to ZenlessZoneZero.exe used when launching the game.", { mono: true }),
    ],
  },
];

const ONEDRAGON_WEEKLY_CARDS: SettingCardSpec<OneDragonSettings>[] = [
  {
    title: "Hollow Zero & Notorious Hunt",
    subtitle: "Weekly Lost Void goal & boss hunt schedule",
    fields: [
      select("lost_void_extra_task", "Lost Void weekly goal", "Extra farming target OneDragon pursues in Hollow Zero: Lost Void.", ZZZ_LOST_VOID_EXTRA_TASKS, {
        fallback: "完成悬赏委托",
      }),
      numSelect("notorious_hunt_start_weekday", "Notorious Hunt start weekday", "Earliest weekday OneDragon begins running weekly Notorious Hunt clears.", WEEKDAY_OPTIONS, {
        fallback: 1,
      }),
    ],
  },
  {
    title: "Drive Disc dismantle",
    subtitle: "Automatic Drive Disc recycling rules",
    fields: [
      select("drive_disc_dismantle_level", "Dismantle rarity threshold", "Maximum rarity of unlocked Drive Discs dismantled into Plating Agents.", ZZZ_DRIVE_DISC_DISMANTLE_LEVELS, {
        fallback: "A及以下",
      }),
      toggle("drive_disc_dismantle_abandon", "Dismantle marked / abandoned discs", "Also dismantles Drive Discs flagged as Abandoned in-game."),
    ],
  },
];

const MAAEND_FARMING_CARDS: SettingCardSpec<MaaEndSettings>[] = [
  {
    title: "Daily preset & Sanity farming",
    subtitle: "MaaEnd preset, Protocol Space & Essence farming",
    spanFull: true,
    getBadge: (s) => ({ text: s.preset || "DailyFull", tone: "active" }),
    fields: [
      select("preset", "Active MaaEnd preset", "MaaEnd routine preset Halcyon runs for Arknights: Endfield.", ENDFIELD_PRESETS),
      toggle("protocol_space", "Protocol Space (Sanity spending)", "Runs Protocol Space stages to spend available Sanity."),
      select("protocol_space_runs", "Protocol Space runs", "Maximum successful clears per run before returning to world.", ENDFIELD_PROTOCOL_RUNS, {
        when: (s) => s.protocol_space,
      }),
      toggle("auto_essence", "Auto Essence farming", "Challenges high-density turret nodes and filters optimal essence stats."),
      toggle("auto_check_in", "SKPort web check-in", "Automatically claims your daily SKPort check-in reward via API."),
    ],
  },
];

const MAAEND_BASE_CARDS: SettingCardSpec<MaaEndSettings>[] = [
  {
    title: "Dijiang base & daily tasks",
    subtitle: "Ship production, deliveries & Protocol Pass",
    spanFull: true,
    fields: [
      toggle("dijiang_rewards", "Dijiang ship rewards", "Collects production, clue exchanges, and base rewards on the Dijiang."),
      toggle("visit_friends", "Visit friends", "Visits friend bases and collects social rewards automatically."),
      toggle("credit_shopping", "Credit shop", "Collects daily credits and purchases priority items from the Credit Store."),
      toggle("delivery_jobs", "Delivery jobs (Valley IV & Wuling)", "Accepts and completes regional delivery jobs across unlocked hubs."),
      toggle("sell_product", "Sell surplus products", "Automatically sells excess manufactured goods for regional currency."),
      toggle(
        "sell_ignore_ticket_cap",
        "Bypass dispatch voucher cap check",
        "Keeps selling surplus goods in full even when dispatch vouchers are capped. Vouchers above the cap are discarded by the game.",
        (s) => s.sell_product
      ),
      toggle("daily_rewards", "Claim daily & Protocol Pass rewards", "Claims mailbox, daily activity milestones, events, and Protocol Pass XP."),
    ],
  },
];

const MAAEND_SYSTEM_CARDS: SettingCardSpec<MaaEndSettings>[] = [
  {
    title: "Post-run & client path",
    spanFull: true,
    fields: [
      select("after_finish", "After finish", "Action MaaEnd takes once all daily modules complete.", ENDFIELD_AFTER_FINISH),
      text("game_path", "Game executable path", "Full path to Endfield.exe (Gryphlink installation).", { mono: true }),
    ],
  },
];

const MAA_FARMING_CARDS: SettingCardSpec<MaaSettings>[] = [
  {
    title: "Sanity & stage farming",
    subtitle: "Target stage and automatic sanity refills",
    spanFull: true,
    getBadge: (s) => ({ text: s.stage || "Last", tone: s.startup_auto_fight ? "active" : "muted" }),
    fields: [
      select(
        "stage",
        "Target farming stage",
        "Stage MAA farms during daily Sanity spending. Choose Last to repeat your active event or story stage.",
        (s) =>
          ARKNIGHTS_STAGES.some((o) => o.value === s.stage)
            ? ARKNIGHTS_STAGES
            : [{ value: s.stage, label: s.stage, sublabel: "Custom stage code" }, ...ARKNIGHTS_STAGES],
        { searchable: true }
      ),
      toggle("startup_auto_fight", "Auto-fight on startup", "Automatically runs the configured farming stage to clear Sanity when MAA starts."),
      num("use_medicine", "Sanity potions to use", "Maximum Sanity Potions / Samplers MAA may consume per run (0 = natural Sanity only).", (v) =>
        Math.max(0, Number(v) || 0)
      ),
      num("use_stone", "Originite Prime to use", "Maximum Originite Prime refreshes per run (keep at 0 unless event farming).", (v) =>
        Math.max(0, Number(v) || 0)
      ),
    ],
  },
];

const MAA_BASE_CARDS: SettingCardSpec<MaaSettings>[] = [
  {
    title: "Base, recruitment & dailies",
    subtitle: "RIIC shifts, tag reading & mission claims",
    spanFull: true,
    fields: [
      toggle("auto_recruit", "Auto public recruitment", "Reads recruitment tags, picks optimal combos, and refreshes low-rarity tags."),
      toggle("recruit_expedite", "Use Expedited Plans", "Consumes Expedited Plans to finish recruitments immediately when slots are full."),
      toggle("infra_auto_shift", "RIIC base shift rotation", "Collects Factory/Trading Post output, swaps tired Operators into Dorms, and assigns clues."),
      toggle("mall_credit_fight", "Credit store & friend visits", "Collects daily Credits, visits friend bases, and buys discounted Credit Store items."),
      toggle("award_daily", "Claim daily & weekly rewards", "Claims daily/weekly missions, mail, and login rewards after tasks finish."),
    ],
  },
];

const MAA_MODES_CARDS: SettingCardSpec<MaaSettings>[] = [
  {
    title: "Integrated Strategies",
    subtitle: "Automated Roguelike milestone grinding",
    getBadge: (s) => ({
      text: s.roguelike_enable ? s.roguelike_theme || "Active" : "Off",
      tone: s.roguelike_enable ? "active" : "muted",
    }),
    fields: [
      toggle("roguelike_enable", "Auto Integrated Strategies (Roguelike)", "Grinds Integrated Strategies milestones and Originium Ingots after dailies."),
      select("roguelike_theme", "Roguelike theme", "Which Integrated Strategies theme MAA enters.", ARKNIGHTS_IS_THEMES, {
        when: (s) => s.roguelike_enable,
      }),
    ],
  },
  {
    title: "Server & client path",
    fields: [
      select("server", "Game server", "Your Arknights client server (YoStar EN for Global PC client).", ARKNIGHTS_SERVERS),
      select("after_finish", "After finish", "Action MAA takes once all daily modules complete.", ENDFIELD_AFTER_FINISH),
      text("game_path", "Game executable path", "Full path to Arknights.exe (YoStar PC client).", { mono: true }),
    ],
  },
];

const NKAS_OUTPOST_CARDS: SettingCardSpec<NkasSettings>[] = [
  {
    title: "Outpost & bond sessions",
    subtitle: "Defense rewards, dispatches, Advise & daily claims",
    fields: [
      toggle("outpost_reward", "Outpost Defense & Wipe Out", "Claims Outpost Defense rewards and uses your daily free Wipe Out."),
      toggle("outpost_dispatch", "Bulletin Board dispatch", "Collects completed Outpost Dispatches and sends Nikkes on new missions."),
      toggle("advise", "Nikke Advise", "Completes daily Advise bond sessions with your favorite Nikkes."),
      toggle("daily_missions", "Claim daily & pass missions", "Claims 100-point daily milestones, Mission Pass XP, and mailbox items."),
    ],
  },
  {
    title: "Shops",
    subtitle: "Daily freebies and Arena Shop purchases",
    fields: [
      toggle("shop_general", "General Shop (free items)", "Claims the daily free item and optional discounted growth materials."),
      toggle("shop_arena", "Arena Shop", "Purchases elemental code manuals and growth materials from the Arena Shop."),
    ],
  },
];

const NKAS_ARK_CARDS: SettingCardSpec<NkasSettings>[] = [
  {
    title: "Interception",
    subtitle: "Anomaly / Special Interception boss target",
    getBadge: (s) => ({
      text: s.interception ? s.interception_boss || "Enabled" : "Off",
      tone: s.interception ? "active" : "muted",
    }),
    fields: [
      toggle("interception", "Run Interception", "Runs daily Special / Anomaly Interception quick battles for equipment drops."),
      select("interception_boss", "Anomaly Interception boss", "Target Anomaly Interception boss for gear / Custom Module drops.", NKAS_INTERCEPTION_BOSSES, {
        fallback: "Kraken",
      }),
    ],
  },
  {
    title: "Simulation Room, Towers & Arena",
    subtitle: "Daily Ark combat modes",
    getBadge: (s) => ({
      text: s.simulation_room ? s.sim_room_difficulty.replace("_", " ") : "Sim Off",
      tone: s.simulation_room ? "active" : "muted",
    }),
    fields: [
      toggle("simulation_room", "Simulation Room", "Clears daily Simulation Room sectors to farm Skill & Burst Manuals."),
      select("sim_room_difficulty", "Simulation Room difficulty", "Target difficulty sector cleared during Simulation Room runs.", NKAS_SIM_ROOM_DIFFICULTIES, {
        fallback: "Level_5",
      }),
      toggle("tribe_tower", "Tribe Tower", "Challenges available Tribe Tower and Manufacturer Tower stages."),
      toggle("rookie_arena", "Rookie Arena", "Uses free daily Rookie Arena attempts and collects Special Arena points."),
    ],
  },
];

const NKAS_SYSTEM_CARDS: SettingCardSpec<NkasSettings>[] = [
  {
    title: "Server, post-run & path",
    spanFull: true,
    fields: [
      select("server", "Server region", "Your NIKKE account server region.", NIKKE_SERVERS),
      select("after_finish", "After finish", "Action NKAS takes once all daily modules complete.", ENDFIELD_AFTER_FINISH),
      text("game_path", "Game executable path", "Full path to nikke.exe (PC client).", { mono: true }),
    ],
  },
];

function buildFgoFarmingCards(
  planSelectOptions: SelectOption[]
): SettingCardSpec<MaaFgoSettings>[] {
  const whenFarming = (s: MaaFgoSettings) => s.preset !== "EventShopExchange";
  const whenBattle = (s: MaaFgoSettings) => whenFarming(s) && s.daily_battle;
  const whenCustomApples = (s: MaaFgoSettings) =>
    whenBattle(s) && s.apple_refill === "Custom";
  const whenAutoBattle = (s: MaaFgoSettings) => whenBattle(s) && !s.battle_plan;
  return [
    {
      id: "fgo-quest-farming-loop",
      title: (s) =>
        s.preset === "EventShopExchange"
          ? "Event shop exchange"
          : "Quest & farming loop",
      subtitle: (s) =>
        s.preset === "EventShopExchange"
          ? undefined
          : "Preset, Chaldea Gate target, AP apples & support",
      spanFull: (s) => s.preset === "EventShopExchange",
      getBadge: (s) => {
        if (s.preset === "EventShopExchange") return null;
        return {
          text: s.daily_battle ? s.preset || "Active" : "Farming Off",
          tone: s.daily_battle ? "active" : "muted",
        };
      },
      fields: [
        select("preset", "Active MaaFgo preset", "MaaFgo routine preset run headlessly via --autostart --instance Halcyon.", FGO_PRESETS),
        toggle("daily_battle", "Daily battle / quest farming", "Runs Chaldea Gate, Bleached Earth (Ordeal Call), Free Quests, or Event nodes.", whenFarming),
        select("battle_plan", "Active battle plan", "Choose a scripted Turn 1/2/3 plan built in Battle Plan Builder, or Card Priority Auto-Battle.", planSelectOptions, {
          fallback: "",
          when: whenBattle,
        }),
        select("chaldea_gate_type", "Chaldea Gate target", "Preferred Chaldea Gate daily quest for Ember, Training Grounds, or QP.", FGO_CHALDEA_GATE_TYPES, {
          when: whenBattle,
        }),
        select("chaldea_gate_ember_subtype", "Ember Gathering class", "Class pairing for Chaldea Gate Ember Gathering.", FGO_CHALDEA_GATE_EMBER_SUBTYPES, {
          fallback: "剑骑60",
          when: (s) =>
            whenFarming(s) &&
            s.daily_battle &&
            s.chaldea_gate_type === "Ember" &&
            s.preset !== "EventFarming" &&
            s.preset !== "OrdealCall" &&
            s.preset !== "BlueAppleOnly" &&
            s.preset !== "Custom",
        }),
        select("chaldea_gate_ember_level", "Ember Gathering difficulty", "Difficulty tier for Chaldea Gate Ember Gathering (Lv.5 to Lv.60).", FGO_CHALDEA_GATE_EMBER_LEVELS, {
          fallback: "60",
          when: (s) =>
            whenFarming(s) &&
            s.daily_battle &&
            s.chaldea_gate_type === "Ember" &&
            s.preset !== "EventFarming" &&
            s.preset !== "OrdealCall" &&
            s.preset !== "BlueAppleOnly" &&
            s.preset !== "Custom",
        }),
        select("event_entry_index", "Home screen event banner position", "Position of the active event banner on the FGO home screen when Event Farming is selected.", FGO_EVENT_ENTRY_INDICES, {
          fallback: "1",
          when: (s) => whenFarming(s) && s.daily_battle && s.preset === "EventFarming",
        }),
        select("run_count", "Battle run limit", "Maximum quest clears per run before stopping.", FGO_RUN_COUNTS, {
          when: whenBattle,
        }),
        select("apple_refill", "AP refill apples", "Type of Fruit MaaFgo may consume when AP runs out.", FGO_APPLE_REFILLS, {
          when: whenBattle,
        }),
        toggle(
          "apple_refill_fallback",
          "Fallback to other apples when empty",
          "When the chosen Fruit runs out, automatically falls back through Golden → Silver → Bronze → Cobalt Fruit (never Saint Quartz).",
          (s) =>
            whenFarming(s) &&
            s.daily_battle &&
            s.apple_refill !== "None" &&
            s.apple_refill !== "Custom"
        ),
        select("apple_priority_1", "Apple priority 1", "First Fruit to try when AP runs out. MaaFgo skips empty tiers and duplicate choices.", FGO_APPLE_PRIORITY_TIERS, {
          fallback: "Bronze",
          when: whenCustomApples,
        }),
        select("apple_priority_2", "Apple priority 2", "Second choice if the first Fruit is unavailable.", FGO_APPLE_PRIORITY_TIERS, {
          fallback: "Cobalt",
          when: whenCustomApples,
        }),
        select("apple_priority_3", "Apple priority 3", "Third choice if the earlier Fruits are unavailable.", FGO_APPLE_PRIORITY_TIERS, {
          fallback: "Silver",
          when: whenCustomApples,
        }),
        select("apple_priority_4", "Apple priority 4", "Last Fruit to try before stopping for lack of AP.", FGO_APPLE_PRIORITY_TIERS, {
          fallback: "Gold",
          when: whenCustomApples,
        }),
        toggle(
          "bronze_apple_maximize",
          "Maximize Bronze Apple use",
          "Uses the maximum number of Bronze Apples at once, which may exceed the AP cap. Turn off to use one at a time.",
          whenCustomApples
        ),
        select("support_mode", "Support selection", "How MaaFgo picks a friend Support before entering battle.", FGO_SUPPORT_MODES, {
          fallback: "first",
          when: whenBattle,
        }),
        toggle(
          "support_refresh_enabled",
          "Refresh Support list periodically",
          "Refreshes the Support list after a set number of consecutive battles in any Support mode.",
          whenBattle
        ),
        text("support_refresh_interval", "Battles between refreshes", "Enter 1–999 consecutive battles. The default is 5.", {
          placeholder: "5",
          when: (s) => whenFarming(s) && s.daily_battle && s.support_refresh_enabled,
        }),
      ],
    },
    {
      title: "Auto-battle & safety rules",
      subtitle: "Card priority, extra skills, Bond cap & story skip",
      when: whenFarming,
      getBadge: (s) => ({
        text: s.battle_plan ? "Scripted Plan" : "Card Priority",
        tone: s.battle_plan ? "active" : "muted",
      }),
      fields: [
        select("card_strategy", "Card priority strategy", "Controls how MaaFgo selects command cards when running auto-battle.", FGO_CARD_STRATEGIES, {
          fallback: "balanced",
          when: whenAutoBattle,
        }),
        select("fill_priority", "Card fill priority", "Complete Chains first or prioritize your Main DPS Servant's cards.", FGO_FILL_PRIORITIES, {
          fallback: "chain",
          when: whenAutoBattle,
        }),
        select("preferred_dps_slot", "Preferred Main DPS slot", "Frontline Servant slot whose cards are prioritized during auto-battle.", FGO_DPS_SLOTS, {
          fallback: "auto",
          when: whenAutoBattle,
        }),
        toggle("auto_cast_extra_skills", "Auto-cast extra Servant skills", "Allows MaaFgo to cast remaining off-cooldown Servant skills automatically during battle."),
        toggle("stop_at_max_bond", "Stop at max Bond", "Halts repeated farming automatically if a party Servant hits their Bond cap."),
        toggle("stop_at_bond_9", "Stop at Bond 9", "Takes a screenshot and halts repeated farming if any own Servant reaches Bond 9. Works independently of Stop at max Bond."),
        toggle("skip_story", "Skip story dialogues", "Automatically skips story cutscenes during automated quest clearing."),
      ],
    },
    {
      title: "Bond Grail & auto-swap",
      subtitle: "Auto-use Visionary Flame (Bond 10–14) & max-Bond party rotation (MaaFgo v2.0.59+)",
      spanFull: true,
      when: whenFarming,
      getBadge: (s) => {
        if (!s.daily_battle) return { text: "Farming Off", tone: "muted" };
        const flameSlots = s.auto_bond_flame_slots ?? [];
        const rotTriggers = s.bond_rotation_triggers ?? [];
        const rotSlots = s.bond_rotation_slots ?? [];
        if (s.auto_bond_flame && flameSlots.length === 0) {
          return { text: "Select Flame slots", tone: "warning" };
        }
        if (
          s.bond_rotation_mode === "custom" &&
          (rotTriggers.length === 0 || rotSlots.length === 0)
        ) {
          return { text: "Swap needs trigger & slot", tone: "warning" };
        }
        const flameActive = s.auto_bond_flame && flameSlots.length > 0;
        const rotMode = s.bond_rotation_mode || "inherit";
        if (flameActive && rotMode === "custom") {
          return { text: "Flame + Custom Swap", tone: "active" };
        }
        if (flameActive) {
          return { text: `Flame (${flameSlots.length} slot${flameSlots.length === 1 ? "" : "s"})`, tone: "active" };
        }
        if (rotMode === "custom") {
          return { text: "Custom Swap", tone: "active" };
        }
        if (rotMode === "off") {
          return { text: "Swap Off", tone: "muted" };
        }
        return { text: "Inherit Plan", tone: "muted" };
      },
      fields: [
        toggle(
          "auto_bond_flame",
          "Auto-use Visionary Flame (Bond Grail)",
          "Consumes a Visionary Flame & QP on Bond 10–14 Servants hitting max Bond when another battle follows (skips support & empty slots). Disabled by default.",
          whenBattle
        ),
        chips(
          "auto_bond_flame_slots",
          "Visionary Flame party slots",
          "Slots 1–6 apply by starting party position (including swapped-in Servants). Select at least one slot to enable.",
          FGO_PARTY_SLOTS,
          {
            when: (s) => s.daily_battle && s.auto_bond_flame,
            warningWhenEmpty:
              "No slots selected — Visionary Flame stays disabled on sync until at least one party slot is chosen.",
          }
        ),
        select(
          "bond_rotation_mode",
          "Max Bond auto-swap",
          "Controls whether MaaFgo swaps out max-Bond Servants between repeated battles.",
          FGO_BOND_ROTATION_MODES,
          {
            fallback: "inherit",
            when: whenBattle,
          }
        ),
        chips(
          "bond_rotation_triggers",
          "Auto-swap triggers",
          "Bond thresholds that trigger swapping out an eligible Servant.",
          FGO_BOND_ROTATION_TRIGGERS,
          {
            when: (s) => s.daily_battle && s.bond_rotation_mode === "custom",
            warningWhenEmpty:
              "Select at least one trigger — otherwise custom auto-swap safely falls back to Off on sync.",
          }
        ),
        chips(
          "bond_rotation_slots",
          "Auto-swap eligible slots",
          "Starting party positions (1–6) eligible for automatic Bond rotation.",
          FGO_PARTY_SLOTS,
          {
            when: (s) => s.daily_battle && s.bond_rotation_mode === "custom",
            warningWhenEmpty:
              "Select at least one party slot — otherwise custom auto-swap safely falls back to Off on sync.",
          }
        ),
        select(
          "bond_rotation_source",
          "Replacement candidate source",
          "Choose whether to supply a manual candidate list or reuse the active Battle Plan's servantIds.",
          FGO_BOND_ROTATION_SOURCES,
          {
            fallback: "manual",
            when: (s) => s.daily_battle && s.bond_rotation_mode === "custom",
          }
        ),
        text(
          "bond_rotation_candidates",
          "Replacement Servant list",
          "Comma-separated Servant IDs, Collection Nos., or exact names in priority order (leave empty to disable manual swap).",
          {
            placeholder: "e.g. 284, 312, 377",
            mono: true,
            fallback: "",
            when: (s) =>
              s.daily_battle &&
              s.bond_rotation_mode === "custom" &&
              (s.bond_rotation_source || "manual") === "manual",
          }
        ),
      ],
    },
  ];
}

function FgoEventShopNotice() {
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-[var(--tone-warning)]/35 bg-[var(--tone-warning)]/10 px-3.5 py-2.5 text-[12px] text-[var(--text-primary)]">
      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--tone-warning)]" />
      <p className="m-0 leading-relaxed">{FGO_EVENT_SHOP_NOTICE}</p>
    </div>
  );
}

const FGO_RESOURCE_PACK_FIELD: SettingFieldSpec<MaaFgoSettings> = select(
  "resource_pack",
  "MaaFgo resource pack",
  "Server asset pack used by MaaFgo (JP or CN resources).",
  FGO_RESOURCE_PACKS
);

const FGO_CN_CHANNEL_FIELD: SettingFieldSpec<MaaFgoSettings> = select(
  "cn_channel",
  "CN server channel / package",
  "Android package channel used by MaaFgo for Login & Close Game on CN.",
  FGO_CN_CHANNELS,
  {
    fallback: "B服",
    when: (s) => s.resource_pack === "CN",
  }
);

const FGO_CONNECT_METHOD_FIELD: SettingFieldSpec<MaaFgoSettings> = select(
  "connect_method",
  "Emulator ADB connection",
  "How MaaFgo connects to your Android emulator (1280×720 16:9 recommended).",
  FGO_CONNECT_METHODS
);

const FGO_ADB_ADDRESS_FIELD: SettingFieldSpec<MaaFgoSettings> = text(
  "adb_address",
  "ADB address",
  "Host and port of your emulator's ADB endpoint (e.g. 127.0.0.1:16384 for MuMu 12).",
  { mono: true }
);

const FGO_AFTER_FINISH_FIELD: SettingFieldSpec<MaaFgoSettings> = select(
  "after_finish",
  "After finish",
  "Action MaaFgo takes once the run completes.",
  FGO_AFTER_FINISH
);

const FGO_EMULATOR_PATH_FIELD: SettingFieldSpec<MaaFgoSettings> = text(
  "emulator_path",
  "Emulator executable path",
  "Optional path to MuMuPlayer.exe, dnplayer.exe, or HD-Player.exe.",
  { mono: true }
);

const MAAFGO_DAILY_AND_ENGINE_CARDS: SettingCardSpec<MaaFgoSettings>[] = [
  {
    title: "Daily routines & Chaldea tasks",
    subtitle: "Login bonus, FP summons, Cobalt Fruit & Present Box",
    fields: [
      toggle("auto_login", "Auto login", "Launches Fate/Grand Order inside the emulator and claims daily login bonuses."),
      toggle("free_fp_summon", "Daily free Friend Point 10-pull", "Performs the free daily 10x Friend Point Summon automatically."),
      toggle("craft_blue_apples", "Craft Cobalt Fruit (Blue Apples)", "Converts spare AP into Cobalt Fruit using Bronze Saplings when not farming."),
      toggle("claim_present_box", "Organize Present Box", "Collects 3★–5★ EXP Embers and reward stacks from the Present Box."),
    ],
  },
  {
    title: "Engine, share import & emulator ADB",
    subtitle: "Resource pack, Chaldea/Laplace link, ADB connection & path",
    fields: [
      text("battle_plan", "Chaldea / Laplace share link or plan filename", "Optional: paste a chaldea.center/laplace URL, Team ID, or filename inside config/Battle/.", {
        mono: true,
        fallback: "",
      }),
      FGO_RESOURCE_PACK_FIELD,
      FGO_CN_CHANNEL_FIELD,
      select("battle_mode", "Auto-battle engine", "Native MaaFramework auto-battle or external BBchannel.", FGO_BATTLE_MODES),
      FGO_CONNECT_METHOD_FIELD,
      FGO_ADB_ADDRESS_FIELD,
      FGO_AFTER_FINISH_FIELD,
      FGO_EMULATOR_PATH_FIELD,
    ],
  },
];

const MAAFGO_EVENT_SHOP_CARDS: SettingCardSpec<MaaFgoSettings>[] = [
  {
    title: "Resource, connection & post-run",
    subtitle: "Server, emulator connection & what happens after exchange",
    spanFull: true,
    fields: [
      FGO_RESOURCE_PACK_FIELD,
      FGO_CN_CHANNEL_FIELD,
      FGO_CONNECT_METHOD_FIELD,
      FGO_ADB_ADDRESS_FIELD,
      FGO_EMULATOR_PATH_FIELD,
      FGO_AFTER_FINISH_FIELD,
    ],
  },
];

/* ===========================
   DEFAULT SUB-TAB PER GAME
=========================== */

function defaultSubTabFor(gameId: GameId): string {
  switch (gameId) {
    case "GenshinImpact":
      return "overview";
    case "StarRail":
      return "daily";
    case "ZenlessZoneZero":
      return "apps";
    case "Endfield":
      return "farming";
    case "Arknights":
      return "farming";
    case "Nikke":
      return "outpost";
    case "FateGrandOrder":
      return "farming";
    default:
      return "overview";
  }
}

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
  const [betterGiBosses, setBetterGiBosses] = useState<string[]>([]);
  const [betterGiStrategies, setBetterGiStrategies] = useState<BetterGiStrategySummary[]>([]);
  const [activeTab, setActiveTab] = useState<string>(() => defaultSubTabFor(gameId));

  // Cross-game & unmount race guards
  const currentGameIdRef = useRef<GameId>(gameId);
  const reqGenRef = useRef(0);

  const isStale = useCallback(
    (expectedGameId: GameId, expectedGen: number) =>
      currentGameIdRef.current !== expectedGameId || reqGenRef.current !== expectedGen,
    []
  );

  useEffect(() => {
    const targetGameId = gameId;
    currentGameIdRef.current = targetGameId;
    const gen = ++reqGenRef.current;

    setActiveTab(defaultSubTabFor(targetGameId));
    setLoading(true);
    setSaving(false);
    setError(null);
    setExists(false);
    setConfigPath("");
    setOriginal(null);
    setDraft(null);
    setBotEnvProfile(null);

    if (targetGameId === "GenshinImpact") {
      void listBetterGiBosses()
        .then((bosses) => {
          if (!isStale(targetGameId, gen)) setBetterGiBosses(bosses);
        })
        .catch(() => {
          if (!isStale(targetGameId, gen)) setBetterGiBosses([]);
        });
      void listBetterGiCombatStrategies()
        .then((strats) => {
          if (!isStale(targetGameId, gen)) setBetterGiStrategies(strats);
        })
        .catch(() => {
          if (!isStale(targetGameId, gen)) setBetterGiStrategies([]);
        });
    } else {
      setBetterGiBosses([]);
      setBetterGiStrategies([]);
    }

    if (targetGameId === "FateGrandOrder") {
      void listFgoBattlePlans()
        .then((plans) => {
          if (!isStale(targetGameId, gen)) setFgoPlans(plans);
        })
        .catch(() => {
          if (!isStale(targetGameId, gen)) setFgoPlans([]);
        });
    } else {
      setFgoPlans([]);
    }

    void getBotEnvProfile(targetGameId)
      .then((profile) => {
        if (!isStale(targetGameId, gen)) setBotEnvProfile(profile);
      })
      .catch(() => {});

    getBotConfig(targetGameId)
      .then((res) => {
        if (isStale(targetGameId, gen)) return;
        setExists(res.exists);
        setConfigPath(res.path);
        setOriginal(res.settings);
        setDraft(res.settings);
      })
      .catch((err) => {
        if (isStale(targetGameId, gen)) return;
        setError(typeof err === "string" ? err : "Failed to load bot config");
      })
      .finally(() => {
        if (!isStale(targetGameId, gen)) setLoading(false);
      });

    return () => {
      reqGenRef.current += 1;
    };
  }, [gameId, isStale]);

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
    const targetGameId = gameId;
    const targetGen = reqGenRef.current;
    const snapshotDraft = draft;
    const targetMeta = GAMES[targetGameId];

    setSaving(true);
    try {
      await saveBotConfig(targetGameId, snapshotDraft);
      if (isStale(targetGameId, targetGen)) return;

      try {
        const refreshed = await getBotConfig(targetGameId);
        if (isStale(targetGameId, targetGen)) return;
        if (refreshed.exists && refreshed.settings !== null) {
          setConfigPath(refreshed.path);
          setOriginal(refreshed.settings);
          setDraft(refreshed.settings);
        } else {
          setOriginal(snapshotDraft);
        }
      } catch {
        if (isStale(targetGameId, targetGen)) return;
        setOriginal(snapshotDraft);
      }

      void getBotEnvProfile(targetGameId)
        .then((profile) => {
          if (!isStale(targetGameId, targetGen)) setBotEnvProfile(profile);
        })
        .catch(() => {});

      halcyonToast.success(`${targetMeta.botName} config saved`, {
        category: "Config",
        description: `Updated automation settings for ${targetMeta.name}.`,
      });
    } catch (err) {
      if (isStale(targetGameId, targetGen)) return;
      const errMsg =
        typeof err === "string"
          ? err.trim()
          : err instanceof Error
          ? err.message.trim()
          : "";
      halcyonToast.error(`Could not save ${targetMeta.botName} config`, {
        category: "Config",
        description:
          errMsg || `Failed to write ${targetMeta.botName} configuration to disk.`,
      });
    } finally {
      if (!isStale(targetGameId, targetGen)) {
        setSaving(false);
      }
    }
  };

  /* Merged Genshin World Boss catalog (live BetterGI AutoBoss pathing + curated English catalog) */
  const mergedGenshinBossOptions: SelectOption[] = useMemo(() => {
    const known = new Set(GENSHIN_WORLD_BOSSES.map((b) => b.value));
    const extras: SelectOption[] = [];
    for (const cn of betterGiBosses) {
      const trimmed = cn.trim();
      if (!trimmed || known.has(trimmed)) continue;
      known.add(trimmed);
      extras.push({
        value: trimmed,
        label: formatGenshinBossLabel(trimmed),
        sublabel: `${trimmed} · Detected in BetterGI`,
        group: "Detected in BetterGI",
      });
    }
    return [...extras, ...GENSHIN_WORLD_BOSSES];
  }, [betterGiBosses]);

  /* Reusable BetterGI per-activity strategy dropdown options */
  const buildStrategySelectOptions = useCallback(
    (currentVal: string): SelectOption[] => {
      const opts: SelectOption[] = [
        {
          value: "",
          label: "Use global combat strategy",
          sublabel: "Follow the active strategy selected in Combat & Rotation",
        },
        {
          value: BETTERGI_AUTO_STRATEGY,
          label: "Auto-select by party",
          sublabel: "根据队伍自动选择",
        },
      ];
      for (const st of betterGiStrategies) {
        opts.push({
          value: st.name,
          label: st.name,
          sublabel: st.is_readonly
            ? `Read-only · ${st.characters.length} chars`
            : `${st.characters.length} chars · ${st.line_count} lines`,
          group: st.is_readonly ? "Community shares" : "Custom strategies",
        });
      }
      if (currentVal && !opts.some((o) => o.value === currentVal)) {
        opts.push({
          value: currentVal,
          label: currentVal,
          sublabel: "Configured strategy",
        });
      }
      return opts;
    },
    [betterGiStrategies]
  );

  if (loading) {
    return (
      <div className="mt-5 grid grid-cols-1 gap-3.5 pb-6 lg:grid-cols-2">
        {[0, 1, 2, 3].map((n) => (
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
        <AlertCircle className="mx-auto h-5 w-5 text-[var(--tone-warning)]" />
        <div className="mt-2 text-[13.5px] font-medium text-[var(--text-primary)]">
          {error ? "Could not load bot settings" : `${meta.botName} config not found`}
        </div>
        <p className="font-mono-tech mt-1 text-[11.5px] text-[var(--text-subtle)] break-all">
          {error ?? configPath}
        </p>
      </div>
    );
  }

  /* Sub-nav pill options per game */
  const subNavOptions: SegmentedOption<string>[] = (() => {
    if (gameId === "GenshinImpact") {
      const s = draft as BetterGiSettings;
      const tasks = s.one_dragon_tasks ?? [];
      const enabledCount = tasks.filter((t) => t.enabled).length;
      const farmingTypes = new Set(["自动秘境", "自动地脉花", "自动首领讨伐", "自动幽境危战"]);
      const enabledFarming = tasks.filter((t) => t.enabled && farmingTypes.has(t.task_type)).length;
      return [
        { id: "overview", label: "Overview & Tasks", badge: `${enabledCount} on` },
        { id: "farming", label: "Farming", badge: `${enabledFarming}/4` },
        { id: "combat", label: "Combat & Rotation" },
        { id: "utility", label: "Regions & Utility" },
      ];
    }
    if (gameId === "StarRail") {
      return [
        { id: "daily", label: "Daily & Farming" },
        { id: "weekly", label: "Weekly & Endgame" },
        { id: "automation", label: "Automation" },
      ];
    }
    if (gameId === "ZenlessZoneZero") {
      const s = draft as OneDragonSettings;
      const enabledApps = (s.apps ?? []).filter((a) => a.enabled).length;
      return [
        { id: "apps", label: "Routine Apps", badge: `${enabledApps} on` },
        { id: "charge", label: "Charge & Combat" },
        { id: "weekly", label: "Weekly & Discs" },
      ];
    }
    if (gameId === "Endfield") {
      return [
        { id: "farming", label: "Preset & Farming" },
        { id: "base", label: "Dijiang & Dailies" },
        { id: "system", label: "System" },
      ];
    }
    if (gameId === "Arknights") {
      return [
        { id: "farming", label: "Sanity & Stages" },
        { id: "base", label: "Base & Dailies" },
        { id: "modes", label: "Modes & System" },
      ];
    }
    if (gameId === "Nikke") {
      return [
        { id: "outpost", label: "Outpost & Shops" },
        { id: "ark", label: "Ark & Interception" },
        { id: "system", label: "System" },
      ];
    }
    if (gameId === "FateGrandOrder") {
      return [
        { id: "farming", label: "Farming & Auto-Battle" },
        { id: "planner", label: "Battle Plan Builder", badge: fgoPlans.length > 0 ? String(fgoPlans.length) : undefined },
        { id: "daily", label: "Chaldea & Emulator" },
      ];
    }
    return [];
  })();

  const currentTab = subNavOptions.some((o) => o.id === activeTab)
    ? activeTab
    : subNavOptions[0]?.id ?? "overview";

  const shortConfigFile = configPath.split(/[\\/]/).slice(-2).join("\\") || configPath;

  return (
    <div className="mt-5 space-y-4 pb-4 animate-panel-enter">
      {/* Top Sub-Nav Pill Bar + Compact Path Meta */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {subNavOptions.length > 0 && (
          <SegmentedControl
            value={currentTab}
            options={subNavOptions}
            onChange={setActiveTab}
            accentColor={meta.accent}
            size="md"
          />
        )}

        <div
          title={configPath}
          className="hidden xl:inline-flex items-center gap-1.5 rounded-lg border border-white/[0.06] bg-[var(--bg-sidebar)]/80 px-2.5 py-1.5 text-[11px] text-[var(--text-subtle)] max-w-[320px]"
        >
          <FileCode2 className="h-3 w-3 shrink-0" />
          <span className="font-mono-tech truncate">{shortConfigFile}</span>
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

      {/* ===========================
          GENSHIN IMPACT (BetterGI)
         =========================== */}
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

          const isTaskEnabled = (taskType: string) =>
            currentTasks.some((t) => t.task_type === taskType && t.enabled);

          const toggleTaskByType = (taskType: string) => {
            const existing = currentTasks.find((t) => t.task_type === taskType);
            if (existing) {
              patch({
                one_dragon_tasks: currentTasks.map((t) =>
                  t.id === existing.id ? { ...t, enabled: !t.enabled } : t
                ),
              });
              return;
            }
            const builtin = BUILTIN_ONE_DRAGON_BY_TYPE.get(taskType);
            if (!builtin) return;
            patch({
              one_dragon_tasks: [
                ...currentTasks,
                { id: builtin.defaultId, task_type: builtin.taskType, enabled: true },
              ],
            });
          };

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

          const bossOptionsWithCurrent: SelectOption[] =
            s.boss_name && !mergedGenshinBossOptions.some((b) => b.value === s.boss_name)
              ? [
                  {
                    value: s.boss_name,
                    label: formatGenshinBossLabel(s.boss_name),
                    sublabel: s.boss_name,
                  },
                  ...mergedGenshinBossOptions,
                ]
              : mergedGenshinBossOptions;

          if (currentTab === "overview") {
            return (
              <div className="space-y-3.5">
                <HubCard
                  title="One-Dragon daily routine"
                  subtitle="Ordered BetterGI automation pipeline executed when Halcyon runs Genshin dailies"
                  badge={`${enabledTaskCount} enabled`}
                  badgeTone={enabledTaskCount > 0 ? "active" : "warning"}
                  spanFull
                >
                  {enabledTaskCount === 0 && (
                    <div className="p-3">
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--tone-warning)]/35 bg-[var(--tone-warning)]/10 px-3.5 py-2.5 text-[12px] text-[var(--text-primary)]">
                        <div className="min-w-0 flex-1 leading-relaxed">
                          <span className="font-medium text-[var(--tone-warning)]">
                            No One-Dragon tasks are enabled.
                          </span>{" "}
                          BetterGI will exit immediately until at least one task is enabled below.
                        </div>
                        <button
                          type="button"
                          onClick={enableRecommendedDailies}
                          className="shrink-0 rounded-md border border-[var(--tone-warning)]/45 bg-[var(--tone-warning)]/15 px-2.5 py-1 text-[11.5px] font-medium text-[var(--tone-warning)] transition-colors hover:bg-[var(--tone-warning)]/25"
                        >
                          Enable recommended dailies
                        </button>
                      </div>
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

                  {/* 2-Column Compact Task Tile Grid */}
                  <div className="grid grid-cols-1 gap-2 p-3 md:grid-cols-2">
                    {currentTasks.map((task) => {
                      const known = BUILTIN_ONE_DRAGON_BY_TYPE.get(task.task_type);
                      return (
                        <div
                          key={task.id}
                          className={cn(
                            "flex items-start justify-between gap-3 rounded-lg border px-3 py-2.5 transition-colors",
                            task.enabled
                              ? "border-white/[0.09] bg-[var(--bg-elevated)]/75"
                              : "border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/55"
                          )}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                              {known?.label ?? task.task_type}
                            </div>
                            <p className="m-0 mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                              {known?.info ?? `Custom BetterGI task (${task.task_type}).`}
                            </p>
                          </div>
                          <SwitchControl
                            checked={task.enabled}
                            onToggle={() => toggleExistingTask(task.id)}
                            ariaLabel={known?.label ?? task.task_type}
                          />
                        </div>
                      );
                    })}

                    {missingBuiltins.map((b) => (
                      <div
                        key={b.taskType}
                        className="flex items-start justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/55 px-3 py-2.5 transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                            {b.label}
                          </div>
                          <p className="m-0 mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                            {b.info}
                          </p>
                        </div>
                        <SwitchControl
                          checked={false}
                          onToggle={() => addAndEnableBuiltin(b.taskType, b.defaultId)}
                          ariaLabel={b.label}
                        />
                      </div>
                    ))}
                  </div>

                  <SelectRow
                    title="After One-Dragon finishes"
                    info="Close game & BetterGI is recommended so Halcyon knows immediately when dailies finish."
                    value={s.one_dragon_completion_action || "关闭游戏和软件"}
                    options={BETTERGI_COMPLETION_OPTIONS}
                    onChange={(v) => patch({ one_dragon_completion_action: v })}
                  />
                </HubCard>

                <SchemaCardGrid
                  cards={BETTERGI_OVERVIEW_CARDS}
                  value={s}
                  accent={meta.accent}
                  onPatch={patch}
                />
              </div>
            );
          }

          if (currentTab === "farming") {
            const domainEnabled = isTaskEnabled("自动秘境");
            const leylineEnabled = isTaskEnabled("自动地脉花");
            const bossEnabled = isTaskEnabled("自动首领讨伐");
            const stygianEnabled = isTaskEnabled("自动幽境危战");

            return (
              <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2 items-start">
                {/* 1. Auto Domain (自动秘境) */}
                <HubCard
                  title="Auto Domain"
                  subtitle="Artifact, Talent & Weapon domains · 自动秘境"
                  badge={domainEnabled ? "In One-Dragon" : "Task Off"}
                  badgeTone={domainEnabled ? "active" : "muted"}
                  dimmed={!domainEnabled}
                  headerToggle={{
                    checked: domainEnabled,
                    onToggle: () => toggleTaskByType("自动秘境"),
                  }}
                >
                  <SettingRow
                    title="Target domain"
                    info="Artifact, Talent, or Weapon domain BetterGI farms when spending resin."
                    control={
                      <DomainPickerField
                        value={s.domain_name}
                        accent={meta.accent}
                        title="Choose Genshin Impact Domain"
                        options={GENSHIN_DOMAINS}
                        onChange={(v) => patch({ domain_name: v })}
                      />
                    }
                  />
                  <SettingRow
                    title="Domain party name"
                    info="Optional party preset to switch to before entering. Blank keeps active party."
                    control={
                      <input
                        type="text"
                        value={s.party_name}
                        placeholder="Use currently active party"
                        onChange={(e) => patch({ party_name: e.target.value })}
                        className={INPUT_CLASS}
                      />
                    }
                  />
                  <ToggleRow
                    title="Calculate runs via Training Guide"
                    info="Calculates domain runs needed for Encounter Points and stops once targets or resin finish."
                    checked={s.training_guide_calc_runs}
                    onToggle={() =>
                      patch({ training_guide_calc_runs: !s.training_guide_calc_runs })
                    }
                  />
                  <ToggleRow
                    title="Specify custom resin usage"
                    info="Use explicit resin counts in BetterGI instead of spending all available resin."
                    checked={s.specify_resin_use}
                    onToggle={() => patch({ specify_resin_use: !s.specify_resin_use })}
                  />
                  <ToggleRow
                    title="Auto-salvage artifacts"
                    info="Salvages 1–4★ artifacts automatically when artifact inventory fills up."
                    checked={s.auto_artifact_salvage}
                    onToggle={() =>
                      patch({ auto_artifact_salvage: !s.auto_artifact_salvage })
                    }
                  />
                  <ToggleRow
                    title="Auto-eat healing food"
                    info="Triggers your NRE gadget if a party member's HP drops low during combat."
                    checked={s.auto_eat}
                    onToggle={() => patch({ auto_eat: !s.auto_eat })}
                  />
                </HubCard>

                {/* 2. Auto Ley Line (自动地脉花) */}
                <HubCard
                  title="Auto Ley Line"
                  subtitle="EXP books & Mora blossoms · 自动地脉花"
                  badge={leylineEnabled ? "In One-Dragon" : "Task Off"}
                  badgeTone={leylineEnabled ? "active" : "muted"}
                  dimmed={!leylineEnabled}
                  headerToggle={{
                    checked: leylineEnabled,
                    onToggle: () => toggleTaskByType("自动地脉花"),
                  }}
                >
                  <SelectRow
                    title="Blossom type"
                    info="Choose Character EXP (Revelation) or Mora (Wealth)."
                    value={s.leyline_type || "启示之花"}
                    options={GENSHIN_LEYLINE_TYPES}
                    onChange={(v) => patch({ leyline_type: v })}
                  />
                  <SelectRow
                    title="Preferred nation"
                    info="Region where BetterGI searches for Ley Line Outcrops."
                    value={s.leyline_country || "蒙德"}
                    options={GENSHIN_NATIONS}
                    onChange={(v) => patch({ leyline_country: v })}
                  />
                  <ToggleRow
                    title="Farm until resin exhausted"
                    info="Keep clearing Ley Lines until Original/Condensed Resin runs out instead of a fixed run count."
                    checked={s.leyline_resin_exhaustion}
                    onToggle={() =>
                      patch({ leyline_resin_exhaustion: !s.leyline_resin_exhaustion })
                    }
                  />
                  {!s.leyline_resin_exhaustion && (
                    <SettingRow
                      title="Ley Line run count"
                      info="Number of Ley Line blossoms to clear when resin exhaustion mode is off."
                      control={
                        <input
                          type="number"
                          min={1}
                          value={s.leyline_count}
                          onChange={(e) =>
                            patch({ leyline_count: Math.max(1, Number(e.target.value) || 1) })
                          }
                          className={cn(INPUT_CLASS, "font-mono-tech")}
                        />
                      }
                    />
                  )}
                  <SettingRow
                    title="Combat party"
                    info="Optional party preset switched to for clearing Ley Line waves."
                    control={
                      <input
                        type="text"
                        value={s.leyline_team}
                        placeholder="Keep active party"
                        onChange={(e) => patch({ leyline_team: e.target.value })}
                        className={INPUT_CLASS}
                      />
                    }
                  />
                  <SettingRow
                    title="Friendship reward party"
                    info="Optional party switched to right before claiming the Ley Line blossom for Companionship EXP."
                    control={
                      <input
                        type="text"
                        value={s.leyline_friendship_team}
                        placeholder="Same as combat party"
                        onChange={(e) => patch({ leyline_friendship_team: e.target.value })}
                        className={INPUT_CLASS}
                      />
                    }
                  />
                  <SelectRow
                    title="Ley Line combat strategy"
                    info="Optional BetterGI combat script override specifically for Ley Lines."
                    value={s.leyline_strategy_name}
                    options={buildStrategySelectOptions(s.leyline_strategy_name)}
                    searchable
                    onChange={(v) => patch({ leyline_strategy_name: v })}
                  />
                  <ToggleRow
                    title="Use Transient Resin"
                    info="Allow BetterGI to consume Transient Resin when farming Ley Lines."
                    checked={s.leyline_use_transient_resin}
                    onToggle={() =>
                      patch({
                        leyline_use_transient_resin: !s.leyline_use_transient_resin,
                      })
                    }
                  />
                  <ToggleRow
                    title="Use Fragile Resin"
                    info="Allow BetterGI to consume Fragile Resin when farming Ley Lines."
                    checked={s.leyline_use_fragile_resin}
                    onToggle={() =>
                      patch({ leyline_use_fragile_resin: !s.leyline_use_fragile_resin })
                    }
                  />
                </HubCard>

                {/* 3. Auto World Boss (自动首领讨伐) */}
                <HubCard
                  title="Auto World Boss"
                  subtitle="Ascension material bosses · 自动首领讨伐"
                  badge={bossEnabled ? "In One-Dragon" : "Task Off"}
                  badgeTone={bossEnabled ? "active" : "muted"}
                  dimmed={!bossEnabled}
                  headerToggle={{
                    checked: bossEnabled,
                    onToggle: () => toggleTaskByType("自动首领讨伐"),
                  }}
                >
                  <SelectRow
                    title="Target World Boss"
                    info="Merged from your BetterGI AutoBoss pathing scripts and curated English catalog."
                    value={s.boss_name}
                    options={bossOptionsWithCurrent}
                    searchable
                    onChange={(v) => patch({ boss_name: v })}
                  />
                  <SettingRow
                    title="Boss party name"
                    info="Optional party preset switched to before teleporting to the boss."
                    control={
                      <input
                        type="text"
                        value={s.boss_team_name}
                        placeholder="Keep active party"
                        onChange={(e) => patch({ boss_team_name: e.target.value })}
                        className={INPUT_CLASS}
                      />
                    }
                  />
                  <SelectRow
                    title="Boss combat strategy"
                    info="Optional BetterGI combat script override specifically for World Boss fights."
                    value={s.boss_strategy_name}
                    options={buildStrategySelectOptions(s.boss_strategy_name)}
                    searchable
                    onChange={(v) => patch({ boss_strategy_name: v })}
                  />
                  <ToggleRow
                    title="Specify boss run count"
                    info="Limit boss kills to a fixed count instead of farming until resin runs out."
                    checked={s.boss_specify_run_count}
                    onToggle={() =>
                      patch({ boss_specify_run_count: !s.boss_specify_run_count })
                    }
                  />
                  {s.boss_specify_run_count && (
                    <SettingRow
                      title="Boss run count"
                      info="Number of boss kills per run."
                      control={
                        <input
                          type="number"
                          min={1}
                          value={s.boss_run_count}
                          onChange={(e) =>
                            patch({ boss_run_count: Math.max(1, Number(e.target.value) || 1) })
                          }
                          className={cn(INPUT_CLASS, "font-mono-tech")}
                        />
                      }
                    />
                  )}
                  <ToggleRow
                    title="Return to Statue of the Seven"
                    info="Teleports to a Statue of the Seven between boss respawns to heal the party."
                    checked={s.boss_return_to_statue}
                    onToggle={() =>
                      patch({ boss_return_to_statue: !s.boss_return_to_statue })
                    }
                  />
                  <ToggleRow
                    title="Use Transient Resin"
                    info="Allow consuming Transient Resin to claim World Boss rewards."
                    checked={s.boss_use_transient_resin}
                    onToggle={() =>
                      patch({ boss_use_transient_resin: !s.boss_use_transient_resin })
                    }
                  />
                  <ToggleRow
                    title="Use Fragile Resin"
                    info="Allow consuming Fragile Resin to claim World Boss rewards."
                    checked={s.boss_use_fragile_resin}
                    onToggle={() =>
                      patch({ boss_use_fragile_resin: !s.boss_use_fragile_resin })
                    }
                  />
                  <SettingRow
                    title="Boss fight timeout (seconds)"
                    info="Maximum duration per World Boss fight before BetterGI aborts and retries."
                    control={
                      <input
                        type="number"
                        min={30}
                        value={s.boss_timeout}
                        onChange={(e) =>
                          patch({ boss_timeout: Math.max(30, Number(e.target.value) || 240) })
                        }
                        className={cn(INPUT_CLASS, "font-mono-tech")}
                      />
                    }
                  />
                </HubCard>

                {/* 4. Auto Stygian Onslaught (自动幽境危战) */}
                <HubCard
                  title="Auto Stygian Onslaught"
                  subtitle="Stygian Onslaught arena farming · 自动幽境危战"
                  badge={stygianEnabled ? "In One-Dragon" : "Task Off"}
                  badgeTone={stygianEnabled ? "active" : "muted"}
                  dimmed={!stygianEnabled}
                  headerToggle={{
                    checked: stygianEnabled,
                    onToggle: () => toggleTaskByType("自动幽境危战"),
                  }}
                >
                  <SelectRow
                    title="Target battlefield"
                    info="Select which Stygian Onslaught arena BetterGI challenges."
                    value={String(Math.min(3, Math.max(1, s.stygian_boss_num || 1)))}
                    options={GENSHIN_STYGIAN_BATTLEFIELDS}
                    onChange={(v) =>
                      patch({ stygian_boss_num: Math.min(3, Math.max(1, Number(v) || 1)) })
                    }
                  />
                  <SettingRow
                    title="Stygian combat party"
                    info="Optional party preset switched to before entering Stygian Onslaught."
                    control={
                      <input
                        type="text"
                        value={s.stygian_fight_team_name}
                        placeholder="Keep active party"
                        onChange={(e) => patch({ stygian_fight_team_name: e.target.value })}
                        className={INPUT_CLASS}
                      />
                    }
                  />
                  <SelectRow
                    title="Stygian combat strategy"
                    info="Optional BetterGI combat script override specifically for Stygian Onslaught."
                    value={s.stygian_strategy_name}
                    options={buildStrategySelectOptions(s.stygian_strategy_name)}
                    searchable
                    onChange={(v) => patch({ stygian_strategy_name: v })}
                  />
                  <ToggleRow
                    title="Auto-salvage artifacts"
                    info="Automatically salvages 1–4★ artifacts when inventory fills up during Stygian runs."
                    checked={s.stygian_auto_artifact_salvage}
                    onToggle={() =>
                      patch({
                        stygian_auto_artifact_salvage: !s.stygian_auto_artifact_salvage,
                      })
                    }
                  />
                  <ToggleRow
                    title="Specify custom resin usage"
                    info="Use explicit resin rules configured in BetterGI for Stygian Onslaught reward claims."
                    checked={s.stygian_specify_resin_use}
                    onToggle={() =>
                      patch({ stygian_specify_resin_use: !s.stygian_specify_resin_use })
                    }
                  />
                </HubCard>
              </div>
            );
          }

          if (currentTab === "combat") {
            return (
              <div className="space-y-3.5">
                <GenshinCombatRotationEditor
                  activeStrategy={s.fight_strategy_name || BETTERGI_AUTO_STRATEGY}
                  onSelectStrategy={(name) => patch({ fight_strategy_name: name })}
                  onStrategiesChanged={setBetterGiStrategies}
                />

                <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2 items-start">
                  <HubCard
                    title="Guardian shield / heal priority"
                    subtitle="Priority defensive character triggered at combat start"
                    badge={s.guardian_avatar ? `Slot ${s.guardian_avatar}` : "Off"}
                    badgeTone={s.guardian_avatar ? "active" : "muted"}
                  >
                    <SelectRow
                      title="Guardian party slot"
                      info="Slot 1–4 character whose shield/heal skill is cast first for survivability."
                      value={s.guardian_avatar}
                      options={GENSHIN_GUARDIAN_SLOTS}
                      onChange={(v) => patch({ guardian_avatar: v })}
                    />
                    <ToggleRow
                      title="Hold Skill (E) for Guardian"
                      info="Casts Hold Elemental Skill (e.g. Zhongli / Layla shield) instead of tap Skill."
                      checked={s.guardian_avatar_hold}
                      onToggle={() =>
                        patch({ guardian_avatar_hold: !s.guardian_avatar_hold })
                      }
                    />
                  </HubCard>

                  <HubCard
                    title="CD scheduler & fight timeout"
                    subtitle="Cooldown-driven skill priority and combat safety limit"
                  >
                    <SettingRow
                      title="Action scheduler by CD"
                      info="Optional comma-separated character list for BetterGI's CD-aware skill scheduler."
                      control={
                        <input
                          type="text"
                          value={s.action_scheduler_by_cd}
                          placeholder="e.g. 芙宁娜,纳西妲 (optional)"
                          onChange={(e) => patch({ action_scheduler_by_cd: e.target.value })}
                          className={INPUT_CLASS}
                        />
                      }
                    />
                    <SettingRow
                      title="Combat timeout (seconds)"
                      info="Maximum duration a single fight can run before BetterGI aborts and recovers."
                      control={
                        <input
                          type="number"
                          min={30}
                          value={s.fight_timeout}
                          onChange={(e) =>
                            patch({ fight_timeout: Math.max(30, Number(e.target.value) || 120) })
                          }
                          className={cn(INPUT_CLASS, "font-mono-tech")}
                        />
                      }
                    />
                  </HubCard>
                </div>
              </div>
            );
          }

          return (
            <SchemaCardGrid
              cards={BETTERGI_UTILITY_CARDS}
              value={s}
              accent={meta.accent}
              onPatch={patch}
            />
          );
        })()}

      {/* ===========================
          HONKAI: STAR RAIL (March7thAssistant)
         =========================== */}
      {gameId === "StarRail" &&
        (() => {
          const s = draft as March7thSettings;
          const patch = (p: Partial<March7thSettings>) => setDraft({ ...s, ...p });
          const cards =
            currentTab === "weekly"
              ? MARCH7TH_WEEKLY_CARDS
              : currentTab === "automation"
              ? MARCH7TH_AUTOMATION_CARDS
              : MARCH7TH_DAILY_CARDS;
          return (
            <SchemaCardGrid cards={cards} value={s} accent={meta.accent} onPatch={patch} />
          );
        })()}

      {/* ===========================
          ZENLESS ZONE ZERO (OneDragon)
         =========================== */}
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

          if (currentTab === "apps") {
            return (
              <HubCard
                title="OneDragon routine modules"
                subtitle="Toggle which daily & weekly ZZZ modules OneDragon executes in sequence"
                badge={`${enabledAppCount} enabled`}
                badgeTone={enabledAppCount > 0 ? "active" : "warning"}
                spanFull
              >
                {enabledAppCount === 0 && (
                  <div className="p-3">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--tone-warning)]/35 bg-[var(--tone-warning)]/10 px-3.5 py-2.5 text-[12px] text-[var(--text-primary)]">
                      <div className="min-w-0 flex-1 leading-relaxed">
                        <span className="font-medium text-[var(--tone-warning)]">
                          No OneDragon modules are enabled.
                        </span>{" "}
                        OneDragon will finish immediately until at least one module is enabled below.
                      </div>
                      <button
                        type="button"
                        onClick={enableRecommendedZzzDailies}
                        className="shrink-0 rounded-md border border-[var(--tone-warning)]/45 bg-[var(--tone-warning)]/15 px-2.5 py-1 text-[11.5px] font-medium text-[var(--tone-warning)] transition-colors hover:bg-[var(--tone-warning)]/25"
                      >
                        Enable recommended dailies
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 p-3 md:grid-cols-2">
                  {currentApps.map((app) => {
                    const info = labelFor(app.app_id);
                    return (
                      <div
                        key={app.app_id}
                        className={cn(
                          "flex items-start justify-between gap-3 rounded-lg border px-3 py-2.5 transition-colors",
                          app.enabled
                            ? "border-white/[0.09] bg-[var(--bg-elevated)]/75"
                            : "border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/55"
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                            {info.title}
                          </div>
                          <p className="m-0 mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                            {info.info}
                          </p>
                        </div>
                        <SwitchControl
                          checked={app.enabled}
                          onToggle={() => toggleExistingApp(app.app_id)}
                          ariaLabel={info.title}
                        />
                      </div>
                    );
                  })}

                  {missingBuiltinApps.map((b) => {
                    const info = labelFor(b.appId);
                    return (
                      <div
                        key={b.appId}
                        className="flex items-start justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/55 px-3 py-2.5 transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                            {info.title}
                          </div>
                          <p className="m-0 mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                            {info.info}
                          </p>
                        </div>
                        <SwitchControl
                          checked={false}
                          onToggle={() => addAndEnableApp(b.appId)}
                          ariaLabel={info.title}
                        />
                      </div>
                    );
                  })}
                </div>
              </HubCard>
            );
          }

          return (
            <SchemaCardGrid
              cards={currentTab === "weekly" ? ONEDRAGON_WEEKLY_CARDS : ONEDRAGON_CHARGE_CARDS}
              value={s}
              accent={meta.accent}
              onPatch={patch}
            />
          );
        })()}

      {/* ===========================
          ARKNIGHTS: ENDFIELD (MaaEnd)
         =========================== */}
      {gameId === "Endfield" &&
        (() => {
          const s = draft as MaaEndSettings;
          const patch = (p: Partial<MaaEndSettings>) => setDraft({ ...s, ...p });
          const cards =
            currentTab === "base"
              ? MAAEND_BASE_CARDS
              : currentTab === "system"
              ? MAAEND_SYSTEM_CARDS
              : MAAEND_FARMING_CARDS;
          return (
            <SchemaCardGrid cards={cards} value={s} accent={meta.accent} onPatch={patch} />
          );
        })()}

      {/* ===========================
          ARKNIGHTS (MAA)
         =========================== */}
      {gameId === "Arknights" &&
        (() => {
          const s = draft as MaaSettings;
          const patch = (p: Partial<MaaSettings>) => setDraft({ ...s, ...p });
          const cards =
            currentTab === "base"
              ? MAA_BASE_CARDS
              : currentTab === "modes"
              ? MAA_MODES_CARDS
              : MAA_FARMING_CARDS;
          return (
            <SchemaCardGrid cards={cards} value={s} accent={meta.accent} onPatch={patch} />
          );
        })()}

      {/* ===========================
          GODDESS OF VICTORY: NIKKE (NKAS)
         =========================== */}
      {gameId === "Nikke" &&
        (() => {
          const s = draft as NkasSettings;
          const patch = (p: Partial<NkasSettings>) => setDraft({ ...s, ...p });
          const cards =
            currentTab === "ark"
              ? NKAS_ARK_CARDS
              : currentTab === "system"
              ? NKAS_SYSTEM_CARDS
              : NKAS_OUTPOST_CARDS;
          return (
            <SchemaCardGrid cards={cards} value={s} accent={meta.accent} onPatch={patch} />
          );
        })()}

      {/* ===========================
          FATE/GRAND ORDER (MaaFgo)
         =========================== */}
      {gameId === "FateGrandOrder" &&
        (() => {
          const s = draft as MaaFgoSettings;
          const patch = (p: Partial<MaaFgoSettings>) => setDraft({ ...s, ...p });
          const isEventShop = s.preset === "EventShopExchange";
          const planSelectOptions: SelectOption[] = [
            {
              value: "",
              label: "Auto-Battle (Card Priority only)",
              sublabel: "No fixed turn script — uses Card Priority & Main DPS rules",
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
            const targetGameId: GameId = "FateGrandOrder";
            const targetGen = reqGenRef.current;
            const nextSettings: MaaFgoSettings = { ...s, battle_plan: fileName };
            setDraft(nextSettings);
            try {
              await saveBotConfig(targetGameId, nextSettings);
              if (isStale(targetGameId, targetGen)) return;
              setOriginal(nextSettings);
            } catch {
              // Leave draft updated so user can click Save manually
            }
          };

          if (currentTab === "planner") {
            return (
              <div className="space-y-3.5">
                {isEventShop && <FgoEventShopNotice />}
                <FgoBattlePlanEditor
                  activePlanFile={s.battle_plan || ""}
                  resourcePack={s.resource_pack || "JP"}
                  onActivatePlan={handleActivateBattlePlan}
                  onPlansChanged={setFgoPlans}
                />
              </div>
            );
          }

          if (currentTab === "daily") {
            return (
              <div className="space-y-3.5">
                {isEventShop && <FgoEventShopNotice />}
                <SchemaCardGrid
                  cards={isEventShop ? MAAFGO_EVENT_SHOP_CARDS : MAAFGO_DAILY_AND_ENGINE_CARDS}
                  value={s}
                  accent={meta.accent}
                  onPatch={patch}
                />
              </div>
            );
          }

          return (
            <div className="space-y-3.5">
              {isEventShop && <FgoEventShopNotice />}
              <SchemaCardGrid
                cards={buildFgoFarmingCards(planSelectOptions)}
                value={s}
                accent={meta.accent}
                onPatch={patch}
              />
            </div>
          );
        })()}

      {/* Sticky Save / Revert Footer Bar */}
      <div
        className={cn(
          "surface-dot-grid sticky bottom-2 z-20 flex flex-wrap items-center justify-between gap-3 overflow-hidden rounded-xl border px-4 py-2.5 backdrop-blur-md shadow-[0_12px_28px_-14px_rgba(2,4,10,0.82),inset_0_1px_0_var(--surface-highlight)] transition-colors duration-150",
          dirty
            ? "border-[var(--border-strong)] bg-[var(--bg-elevated)]/95"
            : "border-white/[0.07] bg-[var(--bg-surface)]/92"
        )}
      >
        <div className="relative z-10 flex items-center gap-2 min-w-0">
          <span
            className={cn(
              "h-2 w-2 shrink-0 rounded-full",
              dirty ? "bg-[var(--tone-info)]" : "bg-[var(--tone-success)]/70"
            )}
          />
          <span className="text-[12px] font-medium text-[var(--text-primary)] shrink-0">
            {dirty ? "Unsaved changes" : "All changes saved"}
          </span>
          <span className="hidden sm:inline text-[var(--text-subtle)]">·</span>
          <span
            title={configPath}
            className="hidden sm:inline font-mono-tech text-[11px] text-[var(--text-muted)] truncate max-w-[340px]"
          >
            {configPath}
          </span>
        </div>

        <div className="relative z-10 flex items-center gap-2 shrink-0">
          {dirty && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => setDraft(original)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[var(--bg-surface)] px-3 text-[12px] text-[var(--text-secondary)] transition-colors duration-150 hover:border-white/[0.16] hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Revert</span>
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
    </div>
  );
}
