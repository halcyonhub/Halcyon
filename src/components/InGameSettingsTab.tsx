import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  Check,
  Download,
  Monitor,
  RotateCcw,
  Terminal,
  Upload,
  Volume2,
  Languages,
  Sliders,
} from "./icons";
import { halcyonToast } from "../lib/halcyonToast";
import { HalcyonSelect, type SelectOption } from "./HalcyonSelect";
import { PixelLoader } from "./PixelLoader";
import { SegmentedControl } from "./SegmentedControl";
import { GameFilesIntegrityCard } from "./GameUpdaterPanel";
import { gentleEase, snappySpring } from "../lib/motion";
import {
  getBotEnvProfile,
  getFullGameSettings,
  saveFullGameSettings,
  type ArknightsGraphicsSettings,
  type BotEnvProfile,
  type EndfieldGraphicsSettings,
  type FullGameSettings,
  type GenshinGraphicsSettings,
  type HoyoModelGraphicsSettings,
} from "../lib/tauri";
import { GAMES, cn, type GameId } from "../lib/utils";

/* ===========================
   OPTIONS & PRESETS
=========================== */

const toOptions = (pairs: ReadonlyArray<readonly [string, string]>): SelectOption[] =>
  pairs.map(([value, label]) => ({ value, label }));

function ensureOption(
  options: SelectOption[],
  value: string,
  fallbackLabel: string
): SelectOption[] {
  return options.some((o) => o.value === value)
    ? options
    : [{ value, label: fallbackLabel }, ...options];
}

const RESOLUTION_PRESETS = toOptions([
  ["1280x720", "1280 × 720 (720p)"],
  ["1600x900", "1600 × 900 (900p)"],
  ["1920x1080", "1920 × 1080 (1080p)"],
  ["2560x1080", "2560 × 1080 (Ultrawide)"],
  ["2560x1440", "2560 × 1440 (1440p)"],
  ["3440x1440", "3440 × 1440 (UWQHD)"],
  ["3840x2160", "3840 × 2160 (4K)"],
]);

const GENSHIN_FPS = toOptions([["30", "30"], ["45", "45"], ["60", "60"]]);
const STANDARD_120_FPS = toOptions([["30", "30"], ["60", "60"], ["120", "120"]]);
const ZZZ_FPS = toOptions([["30", "30"], ["60", "60"], ["-1", "Unlimited"]]);
const ARKNIGHTS_PERF_RATE = toOptions([["0", "Low"], ["1", "Medium"], ["2", "High"]]);
const GENSHIN_RENDER_SCALE = toOptions([
  ["1", "0.6"], ["2", "0.8"], ["3", "1.0"], ["4", "1.1"],
  ["5", "1.2"], ["6", "1.3"], ["7", "1.4"], ["8", "1.5"],
]);
const GENSHIN_AA = toOptions([["1", "Off"], ["2", "FSR 2"], ["3", "SMAA"]]);
const GENSHIN_ANISO = toOptions([["1", "1x"], ["2", "2x"], ["3", "4x"], ["4", "8x"], ["5", "16x"]]);
const GENSHIN_4TIER = toOptions([["1", "Lowest"], ["2", "Low"], ["3", "Medium"], ["4", "High"]]);
const GENSHIN_5TIER: SelectOption[] = [...GENSHIN_4TIER, { value: "5", label: "Very High" }];
const GENSHIN_MOTION_BLUR = toOptions([["1", "Disabled"], ["2", "Low"], ["3", "High"], ["4", "Extreme"]]);
const GENSHIN_CROWD = toOptions([["1", "Low"], ["2", "High"]]);
const GENSHIN_SSS = toOptions([["1", "Off"], ["2", "Medium"], ["3", "High"]]);
const GENSHIN_TEAMMATE = toOptions([["1", "Off"], ["2", "Partially Off"], ["3", "Enabled"]]);
const GENSHIN_GI = toOptions([["1", "Off"], ["2", "Medium"], ["3", "High"], ["4", "Extreme"]]);
const HOYO_RENDER_SCALE = toOptions([
  ["0.6", "0.6"], ["0.8", "0.8"], ["1", "1.0"], ["1.2", "1.2"],
  ["1.4", "1.4"], ["1.6", "1.6"], ["1.8", "1.8"], ["2", "2.0"],
]);
const HOYO_AA_MODES = toOptions([["0", "Off"], ["1", "TAA"], ["2", "FXAA / SMAA"]]);
const HOYO_QUALITY_5 = toOptions([["1", "Very Low"], ["2", "Low"], ["3", "Medium"], ["4", "High"], ["5", "Very High"]]);
const HOYO_QUALITY_OFF_5: SelectOption[] = [{ value: "0", label: "Off" }, ...HOYO_QUALITY_5];
const HOYO_SELF_SHADOW = toOptions([["0", "Off"], ["1", "Standard"], ["2", "High"]]);
const HSR_DLSS = toOptions([["0", "Off"], ["1", "Performance"], ["2", "Balanced"], ["3", "Quality"]]);
const ENDFIELD_QUALITY = toOptions([["0", "Very Low"], ["1", "High"], ["2", "Medium"], ["3", "Very High"], ["4", "Ultra"]]);
const ENDFIELD_FRAMEGEN = toOptions([["0", "Off"], ["1000", "Low / 2×"], ["2000", "Balanced"], ["3000", "On (Default)"]]);

const STANDARD_TEXT_LANGS = toOptions([
  ["en", "English"],
  ["cn", "简体中文 (Simplified Chinese)"],
  ["cht", "繁體中文 (Traditional Chinese)"],
  ["jp", "日本語 (Japanese)"],
  ["kr", "한국어 (Korean)"],
]);

const GENSHIN_TEXT_LANGS: SelectOption[] = [
  ...STANDARD_TEXT_LANGS,
  ...toOptions([
    ["fr", "Français"], ["de", "Deutsch"], ["es", "Español"], ["pt", "Português"],
    ["ru", "Русский"], ["th", "ภาษาไทย"], ["vi", "Tiếng Việt"],
    ["id", "Bahasa Indonesia"], ["tr", "Türkçe"], ["it", "Italiano"],
  ]),
];

const ZZZ_TEXT_LANGS: SelectOption[] = [
  ...STANDARD_TEXT_LANGS,
  ...toOptions([
    ["fr", "Français"], ["de", "Deutsch"], ["es", "Español"], ["pt", "Português"],
    ["ru", "Русский"], ["th", "ภาษาไทย"], ["vi", "Tiếng Việt"],
    ["id", "Bahasa Indonesia"],
  ]),
];

const AUDIO_LANGS = toOptions([
  ["en", "English"], ["cn", "中文 (Chinese)"], ["jp", "日本語 (Japanese)"], ["kr", "한국어 (Korean)"],
]);

const MORIMENS_QUALITY = toOptions([
  ["Low", "Low"], ["Medium", "Medium"], ["High", "High"], ["VeryHigh", "Very High"], ["Custom", "Custom"],
]);

const MORIMENS_TEXT_LANGS = toOptions([
  ["EN", "English"], ["CN", "简体中文 (Simplified Chinese)"], ["TW", "繁體中文 (Traditional Chinese)"],
  ["JP", "日本語 (Japanese)"], ["KR", "한국어 (Korean)"], ["DE", "Deutsch"],
  ["ES", "Español"], ["FR", "Français"], ["ID", "Bahasa Indonesia"],
  ["IT", "Italiano"], ["PT", "Português"], ["RU", "Русский"],
  ["TH", "ภาษาไทย"], ["TR", "Türkçe"], ["VN", "Tiếng Việt"],
]);

const DISPLAY_MODE_OPTIONS = [
  { id: "windowed", label: "Windowed" },
  { id: "borderless", label: "Borderless" },
  { id: "fullscreen", label: "Fullscreen" },
] as const;

/* ===========================
   DECLARATIVE GRAPHICS & AUDIO SCHEMAS
=========================== */

type BoolKey<T> = { [K in keyof T]: T[K] extends boolean ? K : never }[keyof T];
type NumOrNullKey<T> = {
  [K in keyof T]: T[K] extends number | null ? K : never;
}[keyof T];

interface NumericSelectSpec<T> {
  key: NumOrNullKey<T>;
  label: string;
  options: SelectOption[];
  fallbackLabel?: (val: string) => string;
  when?: (g: T, gameId: GameId) => boolean;
}

interface BoolCheckSpec<T> {
  key: BoolKey<T>;
  label: string;
}

const GENSHIN_SELECTS: NumericSelectSpec<GenshinGraphicsSettings>[] = [
  { key: "render_scale", label: "Render scale", options: GENSHIN_RENDER_SCALE },
  { key: "anti_aliasing", label: "Anti-aliasing", options: GENSHIN_AA },
  { key: "anisotropic_filtering", label: "Anisotropic filtering", options: GENSHIN_ANISO },
  { key: "shadow_quality", label: "Shadow quality", options: GENSHIN_4TIER },
  { key: "visual_effects", label: "Visual effects", options: GENSHIN_4TIER },
  { key: "sfx_quality", label: "SFX quality", options: GENSHIN_4TIER },
  { key: "environment_detail", label: "Environment detail", options: GENSHIN_5TIER },
  { key: "motion_blur", label: "Motion blur", options: GENSHIN_MOTION_BLUR },
  { key: "crowd_density", label: "Crowd density", options: GENSHIN_CROWD },
  { key: "subsurface_scattering", label: "Subsurface scattering", options: GENSHIN_SSS },
  { key: "teammate_effects", label: "Teammate effects", options: GENSHIN_TEAMMATE },
  { key: "global_illumination", label: "Global illumination", options: GENSHIN_GI },
];

const GENSHIN_CHECKS: BoolCheckSpec<GenshinGraphicsSettings>[] = [
  { key: "volumetric_fog", label: "Volumetric fog" },
  { key: "reflection", label: "Reflections" },
  { key: "bloom", label: "Bloom" },
  { key: "regional_party_bg", label: "Regional party background" },
  { key: "dynamic_char_resolution", label: "Dynamic character res." },
];

const HOYO_MODEL_SELECTS: NumericSelectSpec<HoyoModelGraphicsSettings>[] = [
  {
    key: "render_scale",
    label: "Render scale",
    options: HOYO_RENDER_SCALE,
    fallbackLabel: (v) => v,
  },
  { key: "aa_mode", label: "Anti-aliasing", options: HOYO_AA_MODES },
  { key: "resolution_quality", label: "Resolution quality", options: HOYO_QUALITY_5 },
  { key: "shadow_quality", label: "Shadow quality", options: HOYO_QUALITY_OFF_5 },
  { key: "light_quality", label: "Lighting quality", options: HOYO_QUALITY_5 },
  { key: "character_quality", label: "Character quality", options: HOYO_QUALITY_5 },
  { key: "env_detail_quality", label: "Environment detail", options: HOYO_QUALITY_5 },
  { key: "reflection_quality", label: "Reflection quality", options: HOYO_QUALITY_5 },
  { key: "sfx_quality", label: "SFX quality", options: HOYO_QUALITY_5 },
  { key: "bloom_quality", label: "Bloom quality", options: HOYO_QUALITY_OFF_5 },
  { key: "enable_self_shadow", label: "Self shadow", options: HOYO_SELF_SHADOW },
  {
    key: "dlss_quality",
    label: "NVIDIA DLSS",
    options: HSR_DLSS,
    when: (m, gid) => gid === "StarRail" && m.dlss_quality !== null,
  },
];

const ENDFIELD_SELECTS: NumericSelectSpec<EndfieldGraphicsSettings>[] = [
  {
    key: "quality_preset",
    label: "Overall graphics quality",
    options: ENDFIELD_QUALITY,
    fallbackLabel: (v) => `Preset ${v}`,
  },
  {
    key: "frame_gen",
    label: "Frame generation",
    options: ENDFIELD_FRAMEGEN,
    fallbackLabel: (v) => `Mode ${v}`,
  },
];

const ENDFIELD_CHECKS: BoolCheckSpec<EndfieldGraphicsSettings>[] = [
  { key: "custom_quality", label: "Custom graphics profile" },
  { key: "chromatic_aberration", label: "Chromatic aberration" },
  { key: "controller_motion", label: "Controller motion aiming" },
  { key: "controller_trigger_effect", label: "Adaptive trigger effects" },
];

const ARKNIGHTS_SELECTS: NumericSelectSpec<ArknightsGraphicsSettings>[] = [
  {
    key: "performance_rate",
    label: "Performance mode",
    options: ARKNIGHTS_PERF_RATE,
    fallbackLabel: (v) => `Level ${v}`,
  },
];

const ARKNIGHTS_CHECKS: BoolCheckSpec<ArknightsGraphicsSettings>[] = [
  { key: "antialiasing", label: "Anti-aliasing" },
  { key: "bloom", label: "Bloom effects" },
  { key: "pause_video_when_hidden", label: "Pause video when minimized" },
];

const GRAPHICS_FALLBACK_NOTES: Partial<Record<GameId, string>> = {
  Nikke:
    "NIKKE stores in-game graphics presets inside its client config. Display flags, custom Unity CLI start-up arguments, and process priority boost configured here are applied whenever you launch via Halcyon's Play button.",
  WutheringWaves:
    "Wuthering Waves stores in-game graphics and audio presets inside its Unreal Engine config. Custom launch flags (such as -dx11, -dx12, or -windowed) and process priority boost configured here are applied whenever you launch via Halcyon's Play button.",
  SilverPalace:
    "Silver Palace manages client updates and Unreal Engine 5 graphics settings through its official launcher and in-game settings.",
  FateGrandOrder:
    "Fate/Grand Order runs on Android and emulators, so it has no Windows Registry graphics, audio, or language settings. Configure your emulator or shortcut executable in Settings → Games & Paths, and optionally set launch flags or priority boost here.",
};

const AUDIO_SLIDERS: Array<{
  key: "master_volume" | "bgm_volume" | "sfx_volume" | "voice_volume";
  label: string;
  hideFor?: GameId[];
}> = [
  { key: "master_volume", label: "Master volume", hideFor: ["Arknights"] },
  { key: "bgm_volume", label: "BGM volume" },
  { key: "sfx_volume", label: "Sound effects volume" },
  { key: "voice_volume", label: "Voice over volume" },
];

/* ===========================
   UI PRIMITIVES (COZY DARK)
=========================== */

function CozySwitch({
  checked,
  onToggle,
  disabled,
}: {
  checked: boolean;
  onToggle: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        "btn-press group/sw relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150 disabled:opacity-40",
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

function SwitchSettingRow({
  title,
  description,
  checked,
  onToggle,
}: {
  title: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
          {title}
        </div>
        <div className="text-[11px] text-[var(--text-subtle)]">
          {description}
        </div>
      </div>
      <CozySwitch checked={checked} onToggle={onToggle} />
    </div>
  );
}

function CozyCheck({
  label,
  checked,
  accent,
  onChange,
}: {
  label: string;
  checked: boolean;
  accent: string;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onChange}
      className="btn-press group flex items-center gap-2.5 text-left text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
    >
      <span
        style={
          checked
            ? { backgroundColor: accent, borderColor: accent, color: "var(--btn-primary-text)" }
            : undefined
        }
        className={cn(
          "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors",
          checked
            ? ""
            : "border-[var(--border-strong)] bg-[var(--bg-sidebar)] group-hover:border-[var(--text-muted)]"
        )}
      >
        {checked && <Check className="h-3 w-3 stroke-[2.8]" />}
      </span>
      <span className="leading-snug">{label}</span>
    </button>
  );
}

function CozySlider({
  label,
  value,
  min,
  max,
  step = 1,
  accent,
  formatValue,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  accent: string;
  formatValue?: (v: number) => string;
  onChange: (next: number) => void;
}) {
  const pct = Math.max(
    0,
    Math.min(100, ((value - min) / Math.max(0.0001, max - min)) * 100)
  );
  const display = formatValue ? formatValue(value) : String(value);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">
          {label}
        </span>
        <span className="tabular-nums-ui rounded-md bg-[var(--bg-sidebar)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--text-primary)]">
          {display}
        </span>
      </div>
      <div className="relative flex items-center h-5">
        <div className="h-[6px] w-full overflow-hidden rounded-full bg-[var(--bg-canvas)] ring-1 ring-inset ring-[var(--border-subtle)]">
          <div
            className="h-full rounded-full transition-[width] duration-75"
            style={{ width: `${pct}%`, backgroundColor: accent }}
          />
        </div>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
        <span
          aria-hidden="true"
          style={{ left: `calc(${pct}% - 7px)` }}
          className="pointer-events-none absolute h-3.5 w-3.5 rounded-full bg-[var(--text-primary)] shadow-[0_1px_4px_rgba(2,4,10,0.72)] ring-2 ring-[var(--bg-surface)]"
        />
      </div>
    </div>
  );
}

function GridSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1.5 min-w-0">
      <div className="text-[11.5px] font-medium text-[var(--text-muted)] truncate">
        {label}
      </div>
      <HalcyonSelect
        className="sm:w-full"
        value={value}
        options={options}
        onChange={onChange}
      />
    </div>
  );
}

function SettingsCard({
  icon,
  title,
  badge,
  trailing,
  children,
}: {
  icon: ReactNode;
  title: string;
  badge?: ReactNode;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="surface-card rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-white/[0.06] bg-[var(--bg-glyph-well)] text-[var(--text-muted)]">
            {icon}
          </span>
          <h3 className="text-[13.5px] font-medium text-[var(--text-primary)]">
            {title}
          </h3>
          {badge}
        </div>
        {trailing}
      </div>
      {children}
    </section>
  );
}

function NumericSelectGrid<T>({
  specs,
  value,
  gameId,
  columns = 3,
  onPatch,
}: {
  specs: NumericSelectSpec<T>[];
  value: T;
  gameId: GameId;
  columns?: 2 | 3;
  onPatch: (p: Partial<T>) => void;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-3",
        columns === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"
      )}
    >
      {specs.map((spec) => {
        if (spec.when && !spec.when(value, gameId)) return null;
        const raw = value[spec.key];
        const strVal = String(raw);
        const opts = spec.fallbackLabel
          ? ensureOption(spec.options, strVal, spec.fallbackLabel(strVal))
          : spec.options;
        return (
          <GridSelect
            key={String(spec.key)}
            label={spec.label}
            value={strVal}
            options={opts}
            onChange={(v) =>
              onPatch({ [spec.key]: Number(v) } as unknown as Partial<T>)
            }
          />
        );
      })}
    </div>
  );
}

function BoolCheckGrid<T>({
  specs,
  value,
  accent,
  columns = 3,
  onPatch,
}: {
  specs: BoolCheckSpec<T>[];
  value: T;
  accent: string;
  columns?: 2 | 3;
  onPatch: (p: Partial<T>) => void;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-x-4 gap-y-2.5 pt-2 border-t border-[var(--border-subtle)]",
        columns === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"
      )}
    >
      {specs.map((spec) => {
        const checked = Boolean(value[spec.key]);
        return (
          <CozyCheck
            key={String(spec.key)}
            label={spec.label}
            checked={checked}
            accent={accent}
            onChange={() =>
              onPatch({ [spec.key]: !checked } as unknown as Partial<T>)
            }
          />
        );
      })}
    </div>
  );
}

/* ===========================
   MAIN COMPONENT
=========================== */

export function InGameSettingsTab({ gameId }: { gameId: GameId }) {
  const meta = GAMES[gameId];
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [initial, setInitial] = useState<FullGameSettings | null>(null);
  const [draft, setDraft] = useState<FullGameSettings | null>(null);
  const [botEnvProfile, setBotEnvProfile] = useState<BotEnvProfile | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);
  const loadReqIdRef = useRef(0);
  const [resInputs, setResInputs] = useState<{ width: string; height: string }>({
    width: "",
    height: "",
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!draft) return;
    setResInputs({
      width: String(draft.width),
      height: String(draft.height),
    });
  }, [draft?.width, draft?.height, draft?.use_custom_resolution]);

  const clampResolutionDim = (
    raw: string,
    min: number,
    max: number,
    fallback: number
  ): number => {
    const trimmed = raw.trim();
    if (!trimmed) return Math.min(max, Math.max(min, fallback));
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return Math.min(max, Math.max(min, fallback));
    return Math.min(max, Math.max(min, Math.round(parsed)));
  };

  const resolvePendingResolution = (current: FullGameSettings): FullGameSettings => {
    if (!current.use_custom_resolution) return current;
    const width = clampResolutionDim(resInputs.width, 640, 7680, current.width || 1920);
    const height = clampResolutionDim(resInputs.height, 480, 4320, current.height || 1080);
    if (width === current.width && height === current.height) return current;
    return { ...current, width, height };
  };

  const load = async (targetGameId: GameId = gameId) => {
    const reqId = ++loadReqIdRef.current;
    setLoading(true);
    try {
      const res = await getFullGameSettings(targetGameId);
      if (!mountedRef.current || reqId !== loadReqIdRef.current) return;
      setInitial(res);
      setDraft(res);
    } catch (err) {
      if (!mountedRef.current || reqId !== loadReqIdRef.current) return;
      halcyonToast.error(`Could not load ${meta.shortName} settings`, {
        category: "Config",
        description:
          typeof err === "string" && err.trim()
            ? err
            : "Unable to read the game's display and graphics configuration.",
      });
    } finally {
      if (mountedRef.current && reqId === loadReqIdRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    void load(gameId);
    let active = true;
    setBotEnvProfile(null);
    void getBotEnvProfile(gameId)
      .then((profile) => {
        if (active) setBotEnvProfile(profile);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [gameId]);

  const dirty = useMemo(() => {
    if (!initial || !draft) return false;
    const resolved = resolvePendingResolution(draft);
    return JSON.stringify(initial) !== JSON.stringify(resolved);
  }, [initial, draft, resInputs]);

  const patch = (p: Partial<FullGameSettings>) => {
    setDraft((prev) => (prev ? { ...prev, ...p } : prev));
  };

  const commitResDim = (dim: {
    key: "width" | "height";
    min: number;
    max: number;
    fallback: number;
  }) => {
    if (!draft) return;
    const clamped = clampResolutionDim(
      resInputs[dim.key],
      dim.min,
      dim.max,
      draft[dim.key] || dim.fallback
    );
    setResInputs((prev) => ({ ...prev, [dim.key]: String(clamped) }));
    if (draft[dim.key] !== clamped) {
      patch({ [dim.key]: clamped });
    }
  };

  function patchNested<
    K extends
      | "genshin_graphics"
      | "hoyo_model_graphics"
      | "endfield_graphics"
      | "arknights_graphics"
      | "morimens_graphics",
  >(key: K, p: Partial<NonNullable<FullGameSettings[K]>>) {
    setDraft((prev) => {
      const cur = prev?.[key];
      return prev && cur ? { ...prev, [key]: { ...cur, ...p } } : prev;
    });
  }

  const handleApply = async () => {
    if (!draft) return;
    const toSave = resolvePendingResolution(draft);
    setDraft(toSave);
    setResInputs({
      width: String(toSave.width),
      height: String(toSave.height),
    });
    setSaving(true);
    try {
      await saveFullGameSettings(toSave);
      setInitial(toSave);
      halcyonToast.success(`${meta.shortName} settings applied`, {
        category: "Config",
        description:
          gameId === "Morimens"
            ? "Saved display and graphics changes to z1_use.cfg and Windows Registry."
            : "Saved display, audio, and graphics changes to Windows Registry.",
      });
    } catch (err) {
      halcyonToast.error(`Could not apply ${meta.shortName} settings`, {
        category: "Config",
        description:
          typeof err === "string" && err.trim()
            ? err
            : "Close the game client if running, then try applying again.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    if (!draft) return;
    const toExport = resolvePendingResolution(draft);
    const blob = new Blob([JSON.stringify(toExport, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `halcyon-${gameId.toLowerCase()}-settings.json`;
    a.click();
    URL.revokeObjectURL(url);
    halcyonToast.success(`${meta.shortName} backup exported`, {
      category: "Config",
      description: `Downloaded halcyon-${gameId.toLowerCase()}-settings.json for safekeeping.`,
    });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !draft) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<FullGameSettings>;
      if (parsed.game && parsed.game !== gameId) {
        halcyonToast.warning("Backup game mismatch", {
          category: "Config",
          description: `This backup belongs to ${parsed.game}, not ${meta.shortName}.`,
        });
        return;
      }
      setDraft({ ...draft, ...parsed, game: gameId, available: draft.available });
      halcyonToast.success(`${meta.shortName} backup loaded`, {
        category: "Config",
        description: "Review your changes and click Apply Settings to write them.",
      });
    } catch {
      halcyonToast.error("Invalid settings backup", {
        category: "Config",
        description: "Choose a valid JSON file exported from Halcyon's Game tab.",
      });
    }
  };

  if (loading) {
    return (
      <div className="mt-5 space-y-4 pb-8">
        <GameFilesIntegrityCard gameId={gameId} />
        <div className="surface-card surface-dot-grid flex items-center gap-2.5 rounded-xl px-4 py-3 text-[12px] text-[var(--text-muted)]">
          <PixelLoader variant="verifying" size={14} color={meta.accent} />
          <span>Reading {meta.shortName} display &amp; graphics configuration…</span>
        </div>
        <div className="skeleton-box h-52 rounded-xl" />
        <div className="skeleton-box h-36 rounded-xl" />
      </div>
    );
  }

  if (!draft || !draft.available) {
    const isFgo = gameId === "FateGrandOrder";
    return (
      <div className="mt-5 space-y-4 pb-10">
        <GameFilesIntegrityCard gameId={gameId} />
        <div className="surface-card surface-dot-grid rounded-xl p-5 flex items-start gap-3">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.06] bg-[var(--bg-glyph-well)]">
            {isFgo ? (
              <Monitor className="h-3.5 w-3.5" style={{ color: meta.accent }} />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 text-[var(--tone-warning)]" />
            )}
          </span>
          <div>
            <div className="text-[13.5px] font-medium text-[var(--text-primary)]">
              {isFgo
                ? "Fate/Grand Order runs on Android & emulators"
                : "Game settings not found in Windows Registry"}
            </div>
            <p className="mt-1 text-[12.5px] text-[var(--text-muted)] leading-relaxed">
              {draft?.note ||
                (isFgo
                  ? "Fate/Grand Order does not have native Windows Registry graphics, audio, or language keys. Configure an optional Android emulator or shortcut executable (such as MuMuPlayer or BlueStacks) in Settings → Games & Paths to launch it directly from Halcyon."
                  : `Launch ${meta.name} once so it initializes its Registry settings, then refresh.`)}
            </p>
            {!isFgo && (
              <button
                type="button"
                onClick={() => void load(gameId)}
                className="btn-press mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.06] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Retry scan</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const resKey = `${draft.width}x${draft.height}`;
  const resOptions = ensureOption(
    RESOLUTION_PRESETS,
    resKey,
    `${draft.width} × ${draft.height} (Current)`
  );

  const fpsOptions =
    gameId === "GenshinImpact"
      ? GENSHIN_FPS
      : gameId === "ZenlessZoneZero"
      ? ZZZ_FPS
      : STANDARD_120_FPS;

  const textLangOptions =
    gameId === "GenshinImpact"
      ? GENSHIN_TEXT_LANGS
      : gameId === "ZenlessZoneZero"
      ? ZZZ_TEXT_LANGS
      : gameId === "Morimens"
      ? ensureOption(MORIMENS_TEXT_LANGS, draft.text_language, draft.text_language)
      : STANDARD_TEXT_LANGS;

  const hasRegistryAudioAndLang =
    gameId !== "Nikke" &&
    gameId !== "WutheringWaves" &&
    gameId !== "FateGrandOrder";

  const fallbackNote = GRAPHICS_FALLBACK_NOTES[gameId];

  return (
    <div className="mt-5 space-y-4 pb-10">
      {/* Game Client & File Integrity */}
      <GameFilesIntegrityCard gameId={gameId} />

      {/* Top sticky action bar */}
      <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 px-4 py-2.5 shadow-[inset_0_1px_0_var(--surface-highlight),0_12px_28px_-16px_rgba(2,4,10,0.76)] backdrop-blur-md">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/[0.06] bg-[var(--bg-glyph-well)]">
            <Sliders className="h-3 w-3" style={{ color: meta.accent }} />
          </span>
          <span className="font-mono-tech text-[11px] text-[var(--text-muted)] truncate">
            {draft.registry_path}
          </span>
          <AnimatePresence>
            {dirty && (
              <motion.span
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.94 }}
                transition={snappySpring}
                className="status-pill-subtle shrink-0"
                style={{
                  backgroundColor: `${meta.accent}14`,
                  borderColor: `${meta.accent}30`,
                  color: meta.accent,
                }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: meta.accent }}
                />
                <span>Unsaved changes</span>
              </motion.span>
            )}
          </AnimatePresence>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <input
            ref={importInputRef}
            type="file"
            accept=".json"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={handleExport}
            title="Export game settings backup JSON"
            className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Export</span>
          </button>
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            title="Import game settings backup JSON"
            className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Upload className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Import</span>
          </button>
          <AnimatePresence>
            {dirty && (
              <motion.button
                type="button"
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.94 }}
                whileTap={{ scale: 0.97 }}
                transition={snappySpring}
                onClick={() => {
                  if (initial) {
                    setDraft(initial);
                    setResInputs({
                      width: String(initial.width),
                      height: String(initial.height),
                    });
                  }
                }}
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[12px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Revert</span>
              </motion.button>
            )}
          </AnimatePresence>
          <motion.button
            type="button"
            disabled={!dirty || saving}
            whileTap={!dirty || saving ? undefined : { scale: 0.97 }}
            transition={snappySpring}
            onClick={handleApply}
            style={
              dirty
                ? { backgroundColor: meta.accent, color: "var(--btn-primary-text)" }
                : undefined
            }
            className={cn(
              "btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-[12px] font-medium transition-[background-color,color,opacity,filter] duration-150 disabled:opacity-40",
              dirty
                ? "hover:brightness-105"
                : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
            )}
          >
            {saving ? (
              <PixelLoader
                variant="configuring"
                size={13}
                color={dirty ? "var(--btn-primary-text)" : "currentColor"}
              />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            <span>{saving ? "Applying…" : "Apply settings"}</span>
          </motion.button>
        </div>
      </div>

      {/* Automatic bot-run display & language profile notice (read-only core behavior) */}
      {botEnvProfile && botEnvProfile.applies && botEnvProfile.detail && (
        <div className="flex items-start gap-2.5 rounded-xl border border-white/[0.06] bg-[var(--bg-sidebar)]/80 px-3.5 py-2.5">
          <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/[0.06] bg-[var(--bg-glyph-well)]">
            <Monitor className="h-3 w-3" style={{ color: meta.accent }} />
          </span>
          <div className="min-w-0 flex-1 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
            <span className="font-medium text-[var(--text-secondary)]">
              Locked bot-run environment:
            </span>{" "}
            <span className="text-[var(--text-primary)]">{botEnvProfile.summary}</span>
            <span className="mx-1.5 text-[var(--text-subtle)]">·</span>
            <span>{botEnvProfile.detail}</span>
          </div>
        </div>
      )}

      {/* 1. GRAPHICS & DISPLAY SETTINGS */}
      <SettingsCard
        icon={<Monitor className="h-3.5 w-3.5" />}
        title="Graphics settings"
        trailing={
          <span className="status-pill-subtle tabular-nums-ui bg-[var(--bg-sidebar)] text-[var(--text-muted)]">
            {draft.width} × {draft.height}
          </span>
        }
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
          {/* Left column: Display & Resolution */}
          <div className="lg:col-span-5 p-5 space-y-4">
            <div className="text-[12px] font-medium text-[var(--text-secondary)]">
              Game resolution &amp; display
            </div>

            <div className="space-y-1.5">
              <div className="text-[11.5px] text-[var(--text-muted)]">
                Display mode
              </div>
              <SegmentedControl
                value={draft.display_mode}
                onChange={(m) => patch({ display_mode: m })}
                options={DISPLAY_MODE_OPTIONS}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] text-[var(--text-muted)]">
                  Resolution
                </span>
                <CozyCheck
                  label="Custom W × H"
                  checked={draft.use_custom_resolution}
                  accent={meta.accent}
                  onChange={() =>
                    patch({ use_custom_resolution: !draft.use_custom_resolution })
                  }
                />
              </div>

              <AnimatePresence mode="wait" initial={false}>
                {!draft.use_custom_resolution ? (
                  <motion.div
                    key="preset-res"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: gentleEase }}
                  >
                    <HalcyonSelect
                      className="sm:w-full"
                      value={resKey}
                      options={resOptions}
                      onChange={(val) => {
                        const [wStr, hStr] = val.split("x");
                        const w = Number(wStr);
                        const h = Number(hStr);
                        if (w >= 640 && h >= 480) patch({ width: w, height: h });
                      }}
                    />
                  </motion.div>
                ) : (
                  <motion.div
                    key="custom-res"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: gentleEase }}
                    className="grid grid-cols-2 gap-2"
                  >
                    {(
                      [
                        { tag: "W", key: "width", min: 640, max: 7680, fallback: 1920 },
                        { tag: "H", key: "height", min: 480, max: 4320, fallback: 1080 },
                      ] as const
                    ).map((dim) => (
                      <div
                        key={dim.key}
                        className="flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-2.5 h-8 focus-within:border-[var(--border-strong)]"
                      >
                        <span className="text-[11px] font-medium text-[var(--text-subtle)]">
                          {dim.tag}
                        </span>
                        <input
                          type="text"
                          inputMode="numeric"
                          aria-label={dim.key === "width" ? "Custom width" : "Custom height"}
                          value={resInputs[dim.key]}
                          onChange={(e) => {
                            const digitsOnly = e.target.value.replace(/[^\d]/g, "");
                            setResInputs((prev) => ({
                              ...prev,
                              [dim.key]: digitsOnly,
                            }));
                          }}
                          onBlur={() => commitResDim(dim)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              commitResDim(dim);
                              e.currentTarget.blur();
                            }
                          }}
                          className="tabular-nums-ui w-full bg-transparent text-[12px] text-[var(--text-primary)] outline-none"
                        />
                      </div>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {gameId !== "Morimens" && (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <GridSelect
                  label="FPS limit"
                  value={String(draft.fps)}
                  options={fpsOptions}
                  onChange={(v) => patch({ fps: Number(v) })}
                />
                <div className="flex flex-col justify-end space-y-2 pb-1">
                  {gameId !== "Endfield" && (
                    <>
                      <CozyCheck
                        label="VSync"
                        checked={draft.vsync}
                        accent={meta.accent}
                        onChange={() => patch({ vsync: !draft.vsync })}
                      />
                      <CozyCheck
                        label="Resizable window"
                        checked={draft.use_resizable_window}
                        accent={meta.accent}
                        onChange={() =>
                          patch({
                            use_resizable_window: !draft.use_resizable_window,
                          })
                        }
                      />
                    </>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
              <SwitchSettingRow
                title="Boost game priority"
                description="Raises process priority when launched via launcher"
                checked={draft.boost_game_priority}
                onToggle={() =>
                  patch({ boost_game_priority: !draft.boost_game_priority })
                }
              />

              {gameId === "GenshinImpact" && (
                <SwitchSettingRow
                  title="Enable HDR"
                  description="Requires Windows HDR enabled on your display"
                  checked={draft.enable_hdr}
                  onToggle={() => patch({ enable_hdr: !draft.enable_hdr })}
                />
              )}
            </div>
          </div>

          {/* Right column: Per-game Global Graphics Settings */}
          <div className="lg:col-span-7 p-5 space-y-4">
            <div className="text-[12px] font-medium text-[var(--text-secondary)]">
              Global graphics quality
            </div>

            {/* GENSHIN IMPACT GRAPHICS */}
            {gameId === "GenshinImpact" && draft.genshin_graphics && (
              <div className="space-y-4">
                <CozySlider
                  label="Gamma"
                  value={draft.genshin_graphics.gamma}
                  min={1.4}
                  max={3.0}
                  step={0.05}
                  accent={meta.accent}
                  formatValue={(v) => v.toFixed(2)}
                  onChange={(v) => patchNested("genshin_graphics", { gamma: v })}
                />
                <NumericSelectGrid
                  specs={GENSHIN_SELECTS}
                  value={draft.genshin_graphics}
                  gameId={gameId}
                  onPatch={(p) => patchNested("genshin_graphics", p)}
                />
                <BoolCheckGrid
                  specs={GENSHIN_CHECKS}
                  value={draft.genshin_graphics}
                  accent={meta.accent}
                  onPatch={(p) => patchNested("genshin_graphics", p)}
                />
              </div>
            )}

            {/* STAR RAIL & ZZZ GRAPHICS (GraphicsSettings_Model) */}
            {(gameId === "StarRail" || gameId === "ZenlessZoneZero") &&
              draft.hoyo_model_graphics && (
                <div className="space-y-4">
                  <NumericSelectGrid
                    specs={HOYO_MODEL_SELECTS}
                    value={draft.hoyo_model_graphics}
                    gameId={gameId}
                    onPatch={(p) => patchNested("hoyo_model_graphics", p)}
                  />
                  <div className="pt-2 border-t border-[var(--border-subtle)]">
                    <CozyCheck
                      label="Half-resolution transparent effects"
                      checked={
                        draft.hoyo_model_graphics.enable_half_res_transparent
                      }
                      accent={meta.accent}
                      onChange={() =>
                        patchNested("hoyo_model_graphics", {
                          enable_half_res_transparent:
                            !draft.hoyo_model_graphics!
                              .enable_half_res_transparent,
                        })
                      }
                    />
                  </div>
                </div>
              )}

            {/* ARKNIGHTS: ENDFIELD GRAPHICS */}
            {gameId === "Endfield" && draft.endfield_graphics && (
              <div className="space-y-4">
                <NumericSelectGrid
                  specs={ENDFIELD_SELECTS}
                  value={draft.endfield_graphics}
                  gameId={gameId}
                  columns={2}
                  onPatch={(p) => patchNested("endfield_graphics", p)}
                />
                <BoolCheckGrid
                  specs={ENDFIELD_CHECKS}
                  value={draft.endfield_graphics}
                  accent={meta.accent}
                  columns={2}
                  onPatch={(p) => patchNested("endfield_graphics", p)}
                />
              </div>
            )}

            {/* ARKNIGHTS PC CLIENT GRAPHICS */}
            {gameId === "Arknights" && draft.arknights_graphics && (
              <div className="space-y-4">
                <NumericSelectGrid
                  specs={ARKNIGHTS_SELECTS}
                  value={draft.arknights_graphics}
                  gameId={gameId}
                  columns={2}
                  onPatch={(p) => patchNested("arknights_graphics", p)}
                />
                <BoolCheckGrid
                  specs={ARKNIGHTS_CHECKS}
                  value={draft.arknights_graphics}
                  accent={meta.accent}
                  columns={2}
                  onPatch={(p) => patchNested("arknights_graphics", p)}
                />
              </div>
            )}

            {/* MORIMENS GRAPHICS (z1_use.cfg) */}
            {gameId === "Morimens" &&
              draft.morimens_graphics &&
              (() => {
                const qVal = draft.morimens_graphics.graphic_quality || "Custom";
                return (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <GridSelect
                        label="Graphics quality preset"
                        value={qVal}
                        options={ensureOption(MORIMENS_QUALITY, qVal, qVal)}
                        onChange={(v) =>
                          patchNested("morimens_graphics", { graphic_quality: v })
                        }
                      />
                    </div>
                    <div className="rounded-xl bg-[var(--bg-sidebar)]/70 p-3.5 text-[12px] leading-relaxed text-[var(--text-muted)]">
                      {draft.note ||
                        "Synced directly with Morimens's z1_use.cfg config file alongside Unity display PlayerPrefs. Custom launch flags and process priority boost apply when clicking Play."}
                    </div>
                  </div>
                );
              })()}

            {/* CLIENT-STORED / EMULATOR GRAPHICS NOTES (NIKKE, WuWa, FGO) */}
            {fallbackNote && (
              <div className="rounded-xl bg-[var(--bg-sidebar)]/70 p-4 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                {draft.note || fallbackNote}
              </div>
            )}
          </div>
        </div>
      </SettingsCard>

      {/* 2. AUDIO SETTINGS */}
      {hasRegistryAudioAndLang && (
        <SettingsCard
          icon={<Volume2 className="h-3.5 w-3.5" />}
          title="Audio settings"
        >
          <div className="p-5 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4">
              {AUDIO_SLIDERS.map((slider) => {
                if (slider.hideFor?.includes(gameId)) return null;
                return (
                  <CozySlider
                    key={slider.key}
                    label={slider.label}
                    value={draft[slider.key]}
                    min={0}
                    max={10}
                    accent={meta.accent}
                    onChange={(v) => patch({ [slider.key]: v })}
                  />
                );
              })}
            </div>

            {gameId !== "Arknights" && (
              <div className="flex flex-wrap items-center gap-x-7 gap-y-2.5 pt-3 border-t border-[var(--border-subtle)]">
                {gameId === "GenshinImpact" && (
                  <CozyCheck
                    label="Full dynamic range"
                    checked={draft.full_dynamic_range}
                    accent={meta.accent}
                    onChange={() =>
                      patch({ full_dynamic_range: !draft.full_dynamic_range })
                    }
                  />
                )}
                {(gameId === "GenshinImpact" || gameId === "Endfield") && (
                  <CozyCheck
                    label={
                      gameId === "Endfield"
                        ? "Spatial audio"
                        : "Use surround sound"
                    }
                    checked={draft.use_surround_sound}
                    accent={meta.accent}
                    onChange={() =>
                      patch({ use_surround_sound: !draft.use_surround_sound })
                    }
                  />
                )}
                {gameId !== "ZenlessZoneZero" && (
                  <CozyCheck
                    label="Mute audio when minimized"
                    checked={draft.mute_when_minimized}
                    accent={meta.accent}
                    onChange={() =>
                      patch({ mute_when_minimized: !draft.mute_when_minimized })
                    }
                  />
                )}
              </div>
            )}
          </div>
        </SettingsCard>
      )}

      {/* 3. LANGUAGE SETTINGS */}
      {hasRegistryAudioAndLang && (
        <SettingsCard
          icon={<Languages className="h-3.5 w-3.5" />}
          title="Language settings"
        >
          <div className="p-5 space-y-3">
            <p className="text-[12px] text-[var(--text-muted)]">
              {gameId === "Morimens"
                ? "Updates Morimens's display language in z1_use.cfg; any missing text pack downloads on next launch."
                : "Audio voiceover packs are downloaded in-game on next launch if not already installed."}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-[540px]">
              {gameId !== "Morimens" && (
                <GridSelect
                  label="Audio language"
                  value={draft.audio_language}
                  options={AUDIO_LANGS}
                  onChange={(v) => patch({ audio_language: v })}
                />
              )}
              {gameId !== "Arknights" && (
                <GridSelect
                  label="Text language"
                  value={draft.text_language}
                  options={textLangOptions}
                  onChange={(v) => patch({ text_language: v })}
                />
              )}
            </div>
          </div>
        </SettingsCard>
      )}

      {/* 4. CUSTOM START-UP ARGUMENTS */}
      <SettingsCard
        icon={<Terminal className="h-3.5 w-3.5" />}
        title="Custom start-up arguments"
        badge={
          <AnimatePresence>
            {draft.use_custom_args && (
              <motion.span
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.94 }}
                transition={snappySpring}
                className="status-pill-subtle bg-[var(--tone-success)]/12 text-[var(--tone-success)] border-[var(--tone-success)]/25"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-success)]" />
                <span>Active</span>
              </motion.span>
            )}
          </AnimatePresence>
        }
        trailing={
          <CozySwitch
            checked={draft.use_custom_args}
            onToggle={() => patch({ use_custom_args: !draft.use_custom_args })}
          />
        }
      >
        <div className="p-5 space-y-2.5">
          <input
            type="text"
            disabled={!draft.use_custom_args}
            value={draft.custom_args}
            onChange={(e) => patch({ custom_args: e.target.value })}
            placeholder={
              gameId === "WutheringWaves"
                ? "-dx11 -windowed -ResX=1920 -ResY=1080"
                : gameId === "FateGrandOrder"
                ? "-v 0 -p com.aniplex.fategrandorder.en"
                : "-popupwindow -screen-width 1920 -screen-height 1080"
            }
            className="font-mono-tech h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)] disabled:opacity-45"
          />
          <p className="text-[11.5px] text-[var(--text-subtle)]">
            {gameId === "WutheringWaves" ? (
              <>
                Supports standard Unreal Engine CLI flags (e.g.{" "}
                <span className="font-mono-tech text-[var(--text-muted)]">-dx11</span>,{" "}
                <span className="font-mono-tech text-[var(--text-muted)]">-dx12</span>,{" "}
                <span className="font-mono-tech text-[var(--text-muted)]">-windowed</span>).
              </>
            ) : gameId === "FateGrandOrder" ? (
              <>
                Optional CLI arguments passed to your configured emulator or shortcut executable (configured in Settings → Games &amp; Paths).
              </>
            ) : (
              <>
                Supports standard Unity Standalone Player CLI flags (e.g.{" "}
                <span className="font-mono-tech text-[var(--text-muted)]">-popupwindow</span>,{" "}
                <span className="font-mono-tech text-[var(--text-muted)]">-monitor N</span>,{" "}
                <span className="font-mono-tech text-[var(--text-muted)]">-window-mode exclusive</span>).
                {(gameId === "GenshinImpact" ||
                  gameId === "StarRail" ||
                  gameId === "ZenlessZoneZero") &&
                  " Synced directly with CollapseLauncher_CustomArgs in Registry."}
              </>
            )}
          </p>
        </div>
      </SettingsCard>
    </div>
  );
}
