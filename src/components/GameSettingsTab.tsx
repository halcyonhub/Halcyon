import { useEffect, useState } from "react";
import { RotateCcw, Save, AlertCircle, FileCode2, ChevronDown, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import {
  DomainPickerField,
  HalcyonSelect,
  type DomainOption,
  type SelectOption,
} from "./HalcyonSelect";
import {
  GENSHIN_DOMAINS,
  HSR_AFTER_FINISH,
  HSR_CALYX_REGIONS,
  HSR_INSTANCE_TYPES,
  HSR_STAGES_BY_TYPE,
  ZZZ_APP_LABELS,
  ZZZ_CHARGE_CATEGORIES,
  ZZZ_RESTORE_OPTIONS,
  ZZZ_STAGES_BY_CATEGORY,
  decodeZzzStageValue,
  encodeZzzStageValue,
} from "../lib/gameOptions";
import {
  getBotConfig,
  getGameDisplayLang,
  saveBotConfig,
  saveGameDisplayLang,
  type BetterGiSettings,
  type GameDisplayLangSettings,
  type March7thSettings,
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
    <section className="surface-card rounded-xl">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="row-interactive flex w-full items-center justify-between gap-2 rounded-xl px-4 py-2.5 text-left"
      >
        <h3 className="text-[13px] font-medium text-[var(--text-primary)]">
          {title}
        </h3>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] transition-transform duration-200 ease-[var(--ease-out)]",
            open ? "" : "-rotate-90"
          )}
        />
      </button>
      <div className="collapsible-grid" data-open={open}>
        <div className="border-t border-[var(--border-hairline)] divide-y divide-[var(--border-subtle)]">
          {children}
        </div>
      </div>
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
    <section className="surface-card rounded-xl">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="row-interactive flex w-full items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] transition-transform duration-200 ease-[var(--ease-out)]",
              open ? "" : "-rotate-90"
            )}
          />
          <span className="text-[13px] font-medium text-[var(--text-secondary)]">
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
      <div className="collapsible-grid" data-open={open}>
        <div className="border-t border-[var(--border-hairline)] divide-y divide-[var(--border-subtle)]">
          {children}
        </div>
      </div>
    </section>
  );
}

const RES_PRESETS: SelectOption[] = [
  { value: "1280x720-w", label: "1280×720 Windowed" },
  { value: "1600x900-w", label: "1600×900 Windowed" },
  { value: "1920x1080-w", label: "1920×1080 Windowed", sublabel: "Recommended for CV bots" },
  { value: "1920x1080-f", label: "1920×1080 Fullscreen" },
  { value: "2560x1440-w", label: "2560×1440 Windowed" },
  { value: "2560x1440-f", label: "2560×1440 Fullscreen" },
  { value: "3840x2160-f", label: "3840×2160 Fullscreen" },
  { value: "custom", label: "Custom resolution" },
];

const TEXT_LANG_OPTIONS: SelectOption[] = [
  { value: "en", label: "English" },
  { value: "cn", label: "简体中文 (Simplified Chinese)" },
  { value: "cht", label: "繁體中文 (Traditional Chinese)" },
  { value: "jp", label: "日本語 (Japanese)" },
  { value: "kr", label: "한국어 (Korean)" },
];

const AUDIO_LANG_OPTIONS: SelectOption[] = [
  { value: "en", label: "English" },
  { value: "cn", label: "Chinese (中文)" },
  { value: "jp", label: "Japanese (日本語)" },
  { value: "kr", label: "Korean (한국어)" },
];

function GameDisplayLangCard({ gameId }: { gameId: GameId }) {
  const [data, setData] = useState<GameDisplayLangSettings | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    getGameDisplayLang(gameId)
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {
        if (active) setData(null);
      });
    return () => {
      active = false;
    };
  }, [gameId]);

  if (!data) return null;

  const presetVal = (() => {
    const key = `${data.width}x${data.height}-${data.fullscreen ? "f" : "w"}`;
    return RES_PRESETS.some((p) => p.value === key) ? key : "custom";
  })();

  const applyPreset = (val: string) => {
    if (val === "custom") return;
    const [dims, mode] = val.split("-");
    const [w, h] = dims.split("x").map(Number);
    if (!Number.isNaN(w) && !Number.isNaN(h)) {
      setData({ ...data, width: w, height: h, fullscreen: mode === "f" });
    }
  };

  const handleApply = async () => {
    setSaving(true);
    try {
      await saveGameDisplayLang(data);
      toast.success(`Updated ${GAMES[gameId].shortName} display & language settings in Registry`);
    } catch (err) {
      toast.error(
        typeof err === "string"
          ? err
          : "Could not save game display & language settings"
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <CollapsibleSectionCard
      title="Game display & language (Windows Registry)"
      subtitle={`Advanced · ${data.width}×${data.height} ${data.fullscreen ? "Fullscreen" : "Windowed"}`}
    >
      <div className="flex items-start gap-2.5 bg-amber-500/8 px-4 py-3 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
        <div>
          <span className="font-medium text-amber-400">
            Advanced — only edit if you know what you&apos;re doing.
          </span>{" "}
          These controls write directly to Windows Registry (the same Unity Screenmanager &amp; HoYo language keys Collapse Launcher edits). Your bots expect specific resolutions &amp; UI languages, and Halcyon&apos;s runner already flips and restores Genshin/HSR trial display &amp; language automatically during automated runs.
        </div>
      </div>

      {!data.available ? (
        <div className="px-4 py-3 text-[12px] text-[var(--text-muted)]">
          {data.note || "Game registry key not found yet. Launch the game once first."}
        </div>
      ) : (
        <>
          <SelectRow
            title="Resolution preset"
            info="Directly updates Unity's Screenmanager registry keys (same mechanism as Collapse Launcher)."
            value={presetVal}
            options={RES_PRESETS}
            onChange={applyPreset}
          />
          <div className="row-interactive flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <span className="text-[13px] font-medium text-[var(--text-primary)]">
              Custom W × H &amp; mode
            </span>
            <div className="flex items-center gap-2">
              <input
                type="number"
                value={data.width}
                onChange={(e) =>
                  setData({ ...data, width: Number(e.target.value) || 1920 })
                }
                className="font-mono-tech h-8 w-[84px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
              />
              <span className="text-[11px] text-[var(--text-subtle)]">×</span>
              <input
                type="number"
                value={data.height}
                onChange={(e) =>
                  setData({ ...data, height: Number(e.target.value) || 1080 })
                }
                className="font-mono-tech h-8 w-[84px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
              />
              <button
                type="button"
                onClick={() => setData({ ...data, fullscreen: !data.fullscreen })}
                className="btn-press h-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                {data.fullscreen ? "Fullscreen" : "Windowed"}
              </button>
            </div>
          </div>

          {gameId !== "ZenlessZoneZero" && (
            <>
              <SelectRow
                title="In-game text language"
                info="Edits the game's Registry text language value directly (close the game before applying)."
                value={data.text_language}
                options={TEXT_LANG_OPTIONS}
                onChange={(v) => setData({ ...data, text_language: v })}
              />
              <SelectRow
                title="In-game voice audio"
                info="Edits the game's Registry voice-over language value directly."
                value={data.audio_language}
                options={AUDIO_LANG_OPTIONS}
                onChange={(v) => setData({ ...data, audio_language: v })}
              />
            </>
          )}

          {data.note && (
            <div className="px-4 py-2.5 text-[11.5px] leading-relaxed text-[var(--text-muted)] bg-[var(--bg-canvas)]/45">
              {data.note}
            </div>
          )}

          <div className="flex items-center justify-end px-4 py-3">
            <button
              type="button"
              disabled={saving}
              onClick={handleApply}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
            >
              <Save className="h-3 w-3" />
              <span>{saving ? "Applying..." : "Apply Registry Settings"}</span>
            </button>
          </div>
        </>
      )}
    </CollapsibleSectionCard>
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
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-5 py-2.5">
                  <div className="min-w-0 pr-3">
                    <div className="text-[13px] font-medium text-[var(--text-primary)]">
                      Target stage
                    </div>
                    <div className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                      Exact stage written to OneDragon's Charge Plan (first priority slot).
                    </div>
                  </div>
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

      {/* Game Display & Language Registry Editor (Collapse-style) */}
      <GameDisplayLangCard gameId={gameId} />
    </div>
  );
}
