import { useEffect, useMemo, useRef, useState } from "react";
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
  getFullGameSettings,
  saveFullGameSettings,
  type ArknightsGraphicsSettings,
  type EndfieldGraphicsSettings,
  type FullGameSettings,
  type GenshinGraphicsSettings,
  type HoyoModelGraphicsSettings,
  type MorimensGraphicsSettings,
} from "../lib/tauri";
import { GAMES, cn, type GameId } from "../lib/utils";

/* ===========================
   OPTIONS & PRESETS
=========================== */

const RESOLUTION_PRESETS: SelectOption[] = [
  { value: "1280x720", label: "1280 × 720 (720p)" },
  { value: "1600x900", label: "1600 × 900 (900p)" },
  { value: "1920x1080", label: "1920 × 1080 (1080p)" },
  { value: "2560x1080", label: "2560 × 1080 (Ultrawide)" },
  { value: "2560x1440", label: "2560 × 1440 (1440p)" },
  { value: "3440x1440", label: "3440 × 1440 (UWQHD)" },
  { value: "3840x2160", label: "3840 × 2160 (4K)" },
];

const GENSHIN_FPS: SelectOption[] = [
  { value: "30", label: "30" },
  { value: "45", label: "45" },
  { value: "60", label: "60" },
];

const HSR_FPS: SelectOption[] = [
  { value: "30", label: "30" },
  { value: "60", label: "60" },
  { value: "120", label: "120" },
];

const ZZZ_FPS: SelectOption[] = [
  { value: "30", label: "30" },
  { value: "60", label: "60" },
  { value: "-1", label: "Unlimited" },
];

const ENDFIELD_FPS: SelectOption[] = [
  { value: "30", label: "30" },
  { value: "60", label: "60" },
  { value: "120", label: "120" },
];

const ARKNIGHTS_FPS: SelectOption[] = [
  { value: "30", label: "30" },
  { value: "60", label: "60" },
  { value: "120", label: "120" },
];

const ARKNIGHTS_PERF_RATE: SelectOption[] = [
  { value: "0", label: "Low" },
  { value: "1", label: "Medium" },
  { value: "2", label: "High" },
];

const GENSHIN_RENDER_SCALE: SelectOption[] = [
  { value: "1", label: "0.6" },
  { value: "2", label: "0.8" },
  { value: "3", label: "1.0" },
  { value: "4", label: "1.1" },
  { value: "5", label: "1.2" },
  { value: "6", label: "1.3" },
  { value: "7", label: "1.4" },
  { value: "8", label: "1.5" },
];

const GENSHIN_AA: SelectOption[] = [
  { value: "1", label: "Off" },
  { value: "2", label: "FSR 2" },
  { value: "3", label: "SMAA" },
];

const GENSHIN_ANISO: SelectOption[] = [
  { value: "1", label: "1x" },
  { value: "2", label: "2x" },
  { value: "3", label: "4x" },
  { value: "4", label: "8x" },
  { value: "5", label: "16x" },
];

const GENSHIN_4TIER: SelectOption[] = [
  { value: "1", label: "Lowest" },
  { value: "2", label: "Low" },
  { value: "3", label: "Medium" },
  { value: "4", label: "High" },
];

const GENSHIN_5TIER: SelectOption[] = [
  { value: "1", label: "Lowest" },
  { value: "2", label: "Low" },
  { value: "3", label: "Medium" },
  { value: "4", label: "High" },
  { value: "5", label: "Very High" },
];

const GENSHIN_MOTION_BLUR: SelectOption[] = [
  { value: "1", label: "Disabled" },
  { value: "2", label: "Low" },
  { value: "3", label: "High" },
  { value: "4", label: "Extreme" },
];

const GENSHIN_CROWD: SelectOption[] = [
  { value: "1", label: "Low" },
  { value: "2", label: "High" },
];

const GENSHIN_SSS: SelectOption[] = [
  { value: "1", label: "Off" },
  { value: "2", label: "Medium" },
  { value: "3", label: "High" },
];

const GENSHIN_TEAMMATE: SelectOption[] = [
  { value: "1", label: "Off" },
  { value: "2", label: "Partially Off" },
  { value: "3", label: "Enabled" },
];

const GENSHIN_GI: SelectOption[] = [
  { value: "1", label: "Off" },
  { value: "2", label: "Medium" },
  { value: "3", label: "High" },
  { value: "4", label: "Extreme" },
];

const HOYO_RENDER_SCALE: SelectOption[] = [
  { value: "0.6", label: "0.6" },
  { value: "0.8", label: "0.8" },
  { value: "1", label: "1.0" },
  { value: "1.2", label: "1.2" },
  { value: "1.4", label: "1.4" },
  { value: "1.6", label: "1.6" },
  { value: "1.8", label: "1.8" },
  { value: "2", label: "2.0" },
];

const HOYO_AA_MODES: SelectOption[] = [
  { value: "0", label: "Off" },
  { value: "1", label: "TAA" },
  { value: "2", label: "FXAA / SMAA" },
];

const HOYO_QUALITY_5: SelectOption[] = [
  { value: "1", label: "Very Low" },
  { value: "2", label: "Low" },
  { value: "3", label: "Medium" },
  { value: "4", label: "High" },
  { value: "5", label: "Very High" },
];

const HOYO_QUALITY_OFF_5: SelectOption[] = [
  { value: "0", label: "Off" },
  { value: "1", label: "Very Low" },
  { value: "2", label: "Low" },
  { value: "3", label: "Medium" },
  { value: "4", label: "High" },
  { value: "5", label: "Very High" },
];

const HOYO_SELF_SHADOW: SelectOption[] = [
  { value: "0", label: "Off" },
  { value: "1", label: "Standard" },
  { value: "2", label: "High" },
];

const HSR_DLSS: SelectOption[] = [
  { value: "0", label: "Off" },
  { value: "1", label: "Performance" },
  { value: "2", label: "Balanced" },
  { value: "3", label: "Quality" },
];

const ENDFIELD_QUALITY: SelectOption[] = [
  { value: "0", label: "Very Low" },
  { value: "1", label: "High" },
  { value: "2", label: "Medium" },
  { value: "3", label: "Very High" },
  { value: "4", label: "Ultra" },
];

const ENDFIELD_FRAMEGEN: SelectOption[] = [
  { value: "0", label: "Off" },
  { value: "1000", label: "Low / 2×" },
  { value: "2000", label: "Balanced" },
  { value: "3000", label: "On (Default)" },
];

const GENSHIN_TEXT_LANGS: SelectOption[] = [
  { value: "en", label: "English" },
  { value: "cn", label: "简体中文 (Simplified Chinese)" },
  { value: "cht", label: "繁體中文 (Traditional Chinese)" },
  { value: "jp", label: "日本語 (Japanese)" },
  { value: "kr", label: "한국어 (Korean)" },
  { value: "fr", label: "Français" },
  { value: "de", label: "Deutsch" },
  { value: "es", label: "Español" },
  { value: "pt", label: "Português" },
  { value: "ru", label: "Русский" },
  { value: "th", label: "ภาษาไทย" },
  { value: "vi", label: "Tiếng Việt" },
  { value: "id", label: "Bahasa Indonesia" },
  { value: "tr", label: "Türkçe" },
  { value: "it", label: "Italiano" },
];

const STANDARD_TEXT_LANGS: SelectOption[] = [
  { value: "en", label: "English" },
  { value: "cn", label: "简体中文 (Simplified Chinese)" },
  { value: "cht", label: "繁體中文 (Traditional Chinese)" },
  { value: "jp", label: "日本語 (Japanese)" },
  { value: "kr", label: "한국어 (Korean)" },
];

const AUDIO_LANGS: SelectOption[] = [
  { value: "en", label: "English" },
  { value: "cn", label: "中文 (Chinese)" },
  { value: "jp", label: "日本語 (Japanese)" },
  { value: "kr", label: "한국어 (Korean)" },
];

const MORIMENS_QUALITY: SelectOption[] = [
  { value: "Low", label: "Low" },
  { value: "Medium", label: "Medium" },
  { value: "High", label: "High" },
  { value: "VeryHigh", label: "Very High" },
  { value: "Custom", label: "Custom" },
];

const MORIMENS_TEXT_LANGS: SelectOption[] = [
  { value: "EN", label: "English" },
  { value: "CN", label: "简体中文 (Simplified Chinese)" },
  { value: "TW", label: "繁體中文 (Traditional Chinese)" },
  { value: "JP", label: "日本語 (Japanese)" },
  { value: "KR", label: "한국어 (Korean)" },
  { value: "DE", label: "Deutsch" },
  { value: "ES", label: "Español" },
  { value: "FR", label: "Français" },
  { value: "ID", label: "Bahasa Indonesia" },
  { value: "IT", label: "Italiano" },
  { value: "PT", label: "Português" },
  { value: "RU", label: "Русский" },
  { value: "TH", label: "ภาษาไทย" },
  { value: "TR", label: "Türkçe" },
  { value: "VN", label: "Tiếng Việt" },
];

const DISPLAY_MODE_OPTIONS = [
  { id: "windowed", label: "Windowed" },
  { id: "borderless", label: "Borderless" },
  { id: "fullscreen", label: "Fullscreen" },
] as const;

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
            ? { backgroundColor: accent, borderColor: accent, color: "#131215" }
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
  const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(0.0001, max - min)) * 100));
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
          className="pointer-events-none absolute h-3.5 w-3.5 rounded-full bg-[var(--text-primary)] shadow-[0_1px_4px_rgba(0,0,0,0.65)] ring-2 ring-[var(--bg-surface)]"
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

/* ===========================
   MAIN COMPONENT
=========================== */

export function InGameSettingsTab({ gameId }: { gameId: GameId }) {
  const meta = GAMES[gameId];
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [initial, setInitial] = useState<FullGameSettings | null>(null);
  const [draft, setDraft] = useState<FullGameSettings | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);
  const loadReqIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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
  }, [gameId]);

  const dirty = useMemo(
    () => Boolean(initial && draft && JSON.stringify(initial) !== JSON.stringify(draft)),
    [initial, draft]
  );

  const patch = (p: Partial<FullGameSettings>) => {
    setDraft((prev) => (prev ? { ...prev, ...p } : prev));
  };

  const patchGenshin = (p: Partial<GenshinGraphicsSettings>) => {
    setDraft((prev) =>
      prev && prev.genshin_graphics
        ? { ...prev, genshin_graphics: { ...prev.genshin_graphics, ...p } }
        : prev
    );
  };

  const patchHoyoModel = (p: Partial<HoyoModelGraphicsSettings>) => {
    setDraft((prev) =>
      prev && prev.hoyo_model_graphics
        ? { ...prev, hoyo_model_graphics: { ...prev.hoyo_model_graphics, ...p } }
        : prev
    );
  };

  const patchEndfield = (p: Partial<EndfieldGraphicsSettings>) => {
    setDraft((prev) =>
      prev && prev.endfield_graphics
        ? { ...prev, endfield_graphics: { ...prev.endfield_graphics, ...p } }
        : prev
    );
  };

  const patchArknights = (p: Partial<ArknightsGraphicsSettings>) => {
    setDraft((prev) =>
      prev && prev.arknights_graphics
        ? { ...prev, arknights_graphics: { ...prev.arknights_graphics, ...p } }
        : prev
    );
  };

  const patchMorimens = (p: Partial<MorimensGraphicsSettings>) => {
    setDraft((prev) =>
      prev && prev.morimens_graphics
        ? { ...prev, morimens_graphics: { ...prev.morimens_graphics, ...p } }
        : prev
    );
  };

  const handleApply = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await saveFullGameSettings(draft);
      setInitial(draft);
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
    const blob = new Blob([JSON.stringify(draft, null, 2)], {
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
    if (gameId === "FateGrandOrder") {
      return (
        <div className="mt-5 space-y-4 pb-10">
          <GameFilesIntegrityCard gameId={gameId} />
          <div className="surface-card surface-dot-grid rounded-xl p-5 flex items-start gap-3">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.06] bg-[var(--bg-glyph-well)]">
              <Monitor className="h-3.5 w-3.5" style={{ color: meta.accent }} />
            </span>
            <div>
              <div className="text-[13.5px] font-medium text-[var(--text-primary)]">
                Fate/Grand Order runs on Android &amp; emulators
              </div>
              <p className="mt-1 text-[12.5px] text-[var(--text-muted)] leading-relaxed">
                {draft?.note ||
                  "Fate/Grand Order does not have native Windows Registry graphics, audio, or language keys. Configure an optional Android emulator or shortcut executable (such as MuMuPlayer or BlueStacks) in Settings → Games & Paths to launch it directly from Halcyon."}
              </p>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="mt-5 space-y-4 pb-10">
        <GameFilesIntegrityCard gameId={gameId} />
        <div className="surface-card surface-dot-grid rounded-xl p-5 flex items-start gap-3">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.06] bg-[var(--bg-glyph-well)]">
            <AlertCircle className="h-3.5 w-3.5 text-[#d6b46a]" />
          </span>
          <div>
            <div className="text-[13.5px] font-medium text-[var(--text-primary)]">
              Game settings not found in Windows Registry
            </div>
            <p className="mt-1 text-[12.5px] text-[var(--text-muted)] leading-relaxed">
              {draft?.note ||
                `Launch ${meta.name} once so it initializes its Registry settings, then refresh.`}
            </p>
            <button
              type="button"
              onClick={() => void load(gameId)}
              className="btn-press mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.06] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Retry scan</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const resKey = `${draft.width}x${draft.height}`;
  const resOptions: SelectOption[] = RESOLUTION_PRESETS.some((r) => r.value === resKey)
    ? RESOLUTION_PRESETS
    : [{ value: resKey, label: `${draft.width} × ${draft.height} (Current)` }, ...RESOLUTION_PRESETS];

  const fpsOptions =
    gameId === "GenshinImpact"
      ? GENSHIN_FPS
      : gameId === "StarRail"
      ? HSR_FPS
      : gameId === "Endfield"
      ? ENDFIELD_FPS
      : gameId === "Arknights" ||
        gameId === "Nikke" ||
        gameId === "Morimens" ||
        gameId === "WutheringWaves" ||
        gameId === "FateGrandOrder"
      ? ARKNIGHTS_FPS
      : ZZZ_FPS;

  const textLangOptions =
    gameId === "GenshinImpact"
      ? GENSHIN_TEXT_LANGS
      : gameId === "Morimens"
      ? MORIMENS_TEXT_LANGS.some((o) => o.value === draft.text_language)
        ? MORIMENS_TEXT_LANGS
        : [{ value: draft.text_language, label: draft.text_language }, ...MORIMENS_TEXT_LANGS]
      : STANDARD_TEXT_LANGS;

  return (
    <div className="mt-5 space-y-4 pb-10">
      {/* Game Client & File Integrity */}
      <GameFilesIntegrityCard gameId={gameId} />

      {/* Top sticky action bar */}
      <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[var(--bg-surface)]/95 px-4 py-2.5 shadow-[inset_0_1px_0_rgba(255,248,235,0.05),0_12px_28px_-16px_rgba(0,0,0,0.68)] backdrop-blur-md">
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
                onClick={() => initial && setDraft(initial)}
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
                ? { backgroundColor: meta.accent, color: "#131215" }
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
              <PixelLoader variant="configuring" size={13} color={dirty ? "#131215" : "currentColor"} />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            <span>{saving ? "Applying…" : "Apply settings"}</span>
          </motion.button>
        </div>
      </div>

      {/* 1. GRAPHICS & DISPLAY SETTINGS */}
      <section className="surface-card rounded-xl overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-5 py-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-white/[0.06] bg-[var(--bg-glyph-well)] text-[var(--text-muted)]">
              <Monitor className="h-3.5 w-3.5" />
            </span>
            <h3 className="text-[13.5px] font-medium text-[var(--text-primary)]">
              Graphics settings
            </h3>
          </div>
          <span className="status-pill-subtle tabular-nums-ui bg-[var(--bg-sidebar)] text-[var(--text-muted)]">
            {draft.width} × {draft.height}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
          {/* Left column: Display & Resolution */}
          <div className="lg:col-span-5 p-5 space-y-4">
            <div className="text-[12px] font-medium text-[var(--text-secondary)]">
              Game resolution &amp; display
            </div>

            <div className="space-y-1.5">
              <div className="text-[11.5px] text-[var(--text-muted)]">Display mode</div>
              <SegmentedControl
                value={draft.display_mode}
                onChange={(m) => patch({ display_mode: m })}
                options={DISPLAY_MODE_OPTIONS}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] text-[var(--text-muted)]">Resolution</span>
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
                    <div className="flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-2.5 h-8 focus-within:border-[var(--border-strong)]">
                      <span className="text-[11px] font-medium text-[var(--text-subtle)]">W</span>
                      <input
                        type="number"
                        min={640}
                        max={7680}
                        value={draft.width}
                        onChange={(e) =>
                          patch({ width: Math.max(640, Number(e.target.value) || 1920) })
                        }
                        className="tabular-nums-ui w-full bg-transparent text-[12px] text-[var(--text-primary)] outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-2.5 h-8 focus-within:border-[var(--border-strong)]">
                      <span className="text-[11px] font-medium text-[var(--text-subtle)]">H</span>
                      <input
                        type="number"
                        min={480}
                        max={4320}
                        value={draft.height}
                        onChange={(e) =>
                          patch({ height: Math.max(480, Number(e.target.value) || 1080) })
                        }
                        className="tabular-nums-ui w-full bg-transparent text-[12px] text-[var(--text-primary)] outline-none"
                      />
                    </div>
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
                    <CozyCheck
                      label="VSync"
                      checked={draft.vsync}
                      accent={meta.accent}
                      onChange={() => patch({ vsync: !draft.vsync })}
                    />
                  )}
                  {gameId !== "Endfield" && (
                    <CozyCheck
                      label="Resizable window"
                      checked={draft.use_resizable_window}
                      accent={meta.accent}
                      onChange={() =>
                        patch({ use_resizable_window: !draft.use_resizable_window })
                      }
                    />
                  )}
                </div>
              </div>
            )}

            <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                    Boost game priority
                  </div>
                  <div className="text-[11px] text-[var(--text-subtle)]">
                    Raises process priority when launched via launcher
                  </div>
                </div>
                <CozySwitch
                  checked={draft.boost_game_priority}
                  onToggle={() =>
                    patch({ boost_game_priority: !draft.boost_game_priority })
                  }
                />
              </div>

              {gameId === "GenshinImpact" && (
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                      Enable HDR
                    </div>
                    <div className="text-[11px] text-[var(--text-subtle)]">
                      Requires Windows HDR enabled on your display
                    </div>
                  </div>
                  <CozySwitch
                    checked={draft.enable_hdr}
                    onToggle={() => patch({ enable_hdr: !draft.enable_hdr })}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Right column: Per-game Global Graphics Settings */}
          <div className="lg:col-span-7 p-5 space-y-4">
            <div className="text-[12px] font-medium text-[var(--text-secondary)]">
              Global graphics quality
            </div>

            {/* GENSHIN IMPACT GRAPHICS */}
            {gameId === "GenshinImpact" && draft.genshin_graphics && (() => {
              const g = draft.genshin_graphics;
              return (
                <div className="space-y-4">
                  <CozySlider
                    label="Gamma"
                    value={g.gamma}
                    min={1.4}
                    max={3.0}
                    step={0.05}
                    accent={meta.accent}
                    formatValue={(v) => v.toFixed(2)}
                    onChange={(v) => patchGenshin({ gamma: v })}
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <GridSelect
                      label="Render scale"
                      value={String(g.render_scale)}
                      options={GENSHIN_RENDER_SCALE}
                      onChange={(v) => patchGenshin({ render_scale: Number(v) })}
                    />
                    <GridSelect
                      label="Anti-aliasing"
                      value={String(g.anti_aliasing)}
                      options={GENSHIN_AA}
                      onChange={(v) => patchGenshin({ anti_aliasing: Number(v) })}
                    />
                    <GridSelect
                      label="Anisotropic filtering"
                      value={String(g.anisotropic_filtering)}
                      options={GENSHIN_ANISO}
                      onChange={(v) => patchGenshin({ anisotropic_filtering: Number(v) })}
                    />
                    <GridSelect
                      label="Shadow quality"
                      value={String(g.shadow_quality)}
                      options={GENSHIN_4TIER}
                      onChange={(v) => patchGenshin({ shadow_quality: Number(v) })}
                    />
                    <GridSelect
                      label="Visual effects"
                      value={String(g.visual_effects)}
                      options={GENSHIN_4TIER}
                      onChange={(v) => patchGenshin({ visual_effects: Number(v) })}
                    />
                    <GridSelect
                      label="SFX quality"
                      value={String(g.sfx_quality)}
                      options={GENSHIN_4TIER}
                      onChange={(v) => patchGenshin({ sfx_quality: Number(v) })}
                    />
                    <GridSelect
                      label="Environment detail"
                      value={String(g.environment_detail)}
                      options={GENSHIN_5TIER}
                      onChange={(v) => patchGenshin({ environment_detail: Number(v) })}
                    />
                    <GridSelect
                      label="Motion blur"
                      value={String(g.motion_blur)}
                      options={GENSHIN_MOTION_BLUR}
                      onChange={(v) => patchGenshin({ motion_blur: Number(v) })}
                    />
                    <GridSelect
                      label="Crowd density"
                      value={String(g.crowd_density)}
                      options={GENSHIN_CROWD}
                      onChange={(v) => patchGenshin({ crowd_density: Number(v) })}
                    />
                    <GridSelect
                      label="Subsurface scattering"
                      value={String(g.subsurface_scattering)}
                      options={GENSHIN_SSS}
                      onChange={(v) => patchGenshin({ subsurface_scattering: Number(v) })}
                    />
                    <GridSelect
                      label="Teammate effects"
                      value={String(g.teammate_effects)}
                      options={GENSHIN_TEAMMATE}
                      onChange={(v) => patchGenshin({ teammate_effects: Number(v) })}
                    />
                    <GridSelect
                      label="Global illumination"
                      value={String(g.global_illumination)}
                      options={GENSHIN_GI}
                      onChange={(v) => patchGenshin({ global_illumination: Number(v) })}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
                    <CozyCheck
                      label="Volumetric fog"
                      checked={g.volumetric_fog}
                      accent={meta.accent}
                      onChange={() => patchGenshin({ volumetric_fog: !g.volumetric_fog })}
                    />
                    <CozyCheck
                      label="Reflections"
                      checked={g.reflection}
                      accent={meta.accent}
                      onChange={() => patchGenshin({ reflection: !g.reflection })}
                    />
                    <CozyCheck
                      label="Bloom"
                      checked={g.bloom}
                      accent={meta.accent}
                      onChange={() => patchGenshin({ bloom: !g.bloom })}
                    />
                    <CozyCheck
                      label="Regional party background"
                      checked={g.regional_party_bg}
                      accent={meta.accent}
                      onChange={() =>
                        patchGenshin({ regional_party_bg: !g.regional_party_bg })
                      }
                    />
                    <CozyCheck
                      label="Dynamic character res."
                      checked={g.dynamic_char_resolution}
                      accent={meta.accent}
                      onChange={() =>
                        patchGenshin({
                          dynamic_char_resolution: !g.dynamic_char_resolution,
                        })
                      }
                    />
                  </div>
                </div>
              );
            })()}

            {/* STAR RAIL & ZZZ GRAPHICS (GraphicsSettings_Model) */}
            {(gameId === "StarRail" || gameId === "ZenlessZoneZero") &&
              draft.hoyo_model_graphics &&
              (() => {
                const m = draft.hoyo_model_graphics;
                const scaleStr = String(m.render_scale);
                const scaleOpts = HOYO_RENDER_SCALE.some((o) => o.value === scaleStr)
                  ? HOYO_RENDER_SCALE
                  : [{ value: scaleStr, label: scaleStr }, ...HOYO_RENDER_SCALE];
                return (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <GridSelect
                        label="Render scale"
                        value={scaleStr}
                        options={scaleOpts}
                        onChange={(v) => patchHoyoModel({ render_scale: Number(v) })}
                      />
                      <GridSelect
                        label="Anti-aliasing"
                        value={String(m.aa_mode)}
                        options={HOYO_AA_MODES}
                        onChange={(v) => patchHoyoModel({ aa_mode: Number(v) })}
                      />
                      <GridSelect
                        label="Resolution quality"
                        value={String(m.resolution_quality)}
                        options={HOYO_QUALITY_5}
                        onChange={(v) =>
                          patchHoyoModel({ resolution_quality: Number(v) })
                        }
                      />
                      <GridSelect
                        label="Shadow quality"
                        value={String(m.shadow_quality)}
                        options={HOYO_QUALITY_OFF_5}
                        onChange={(v) => patchHoyoModel({ shadow_quality: Number(v) })}
                      />
                      <GridSelect
                        label="Lighting quality"
                        value={String(m.light_quality)}
                        options={HOYO_QUALITY_5}
                        onChange={(v) => patchHoyoModel({ light_quality: Number(v) })}
                      />
                      <GridSelect
                        label="Character quality"
                        value={String(m.character_quality)}
                        options={HOYO_QUALITY_5}
                        onChange={(v) =>
                          patchHoyoModel({ character_quality: Number(v) })
                        }
                      />
                      <GridSelect
                        label="Environment detail"
                        value={String(m.env_detail_quality)}
                        options={HOYO_QUALITY_5}
                        onChange={(v) =>
                          patchHoyoModel({ env_detail_quality: Number(v) })
                        }
                      />
                      <GridSelect
                        label="Reflection quality"
                        value={String(m.reflection_quality)}
                        options={HOYO_QUALITY_5}
                        onChange={(v) =>
                          patchHoyoModel({ reflection_quality: Number(v) })
                        }
                      />
                      <GridSelect
                        label="SFX quality"
                        value={String(m.sfx_quality)}
                        options={HOYO_QUALITY_5}
                        onChange={(v) => patchHoyoModel({ sfx_quality: Number(v) })}
                      />
                      <GridSelect
                        label="Bloom quality"
                        value={String(m.bloom_quality)}
                        options={HOYO_QUALITY_OFF_5}
                        onChange={(v) => patchHoyoModel({ bloom_quality: Number(v) })}
                      />
                      <GridSelect
                        label="Self shadow"
                        value={String(m.enable_self_shadow)}
                        options={HOYO_SELF_SHADOW}
                        onChange={(v) =>
                          patchHoyoModel({ enable_self_shadow: Number(v) })
                        }
                      />
                      {gameId === "StarRail" && m.dlss_quality !== null && (
                        <GridSelect
                          label="NVIDIA DLSS"
                          value={String(m.dlss_quality)}
                          options={HSR_DLSS}
                          onChange={(v) => patchHoyoModel({ dlss_quality: Number(v) })}
                        />
                      )}
                    </div>

                    <div className="pt-2 border-t border-[var(--border-subtle)]">
                      <CozyCheck
                        label="Half-resolution transparent effects"
                        checked={m.enable_half_res_transparent}
                        accent={meta.accent}
                        onChange={() =>
                          patchHoyoModel({
                            enable_half_res_transparent: !m.enable_half_res_transparent,
                          })
                        }
                      />
                    </div>
                  </div>
                );
              })()}

            {/* ARKNIGHTS: ENDFIELD GRAPHICS */}
            {gameId === "Endfield" && draft.endfield_graphics && (() => {
              const ef = draft.endfield_graphics;
              const presetVal = String(ef.quality_preset);
              const presetOpts = ENDFIELD_QUALITY.some((o) => o.value === presetVal)
                ? ENDFIELD_QUALITY
                : [{ value: presetVal, label: `Preset ${presetVal}` }, ...ENDFIELD_QUALITY];
              const fgVal = String(ef.frame_gen);
              const fgOpts = ENDFIELD_FRAMEGEN.some((o) => o.value === fgVal)
                ? ENDFIELD_FRAMEGEN
                : [{ value: fgVal, label: `Mode ${fgVal}` }, ...ENDFIELD_FRAMEGEN];

              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <GridSelect
                      label="Overall graphics quality"
                      value={presetVal}
                      options={presetOpts}
                      onChange={(v) => patchEndfield({ quality_preset: Number(v) })}
                    />
                    <GridSelect
                      label="Frame generation"
                      value={fgVal}
                      options={fgOpts}
                      onChange={(v) => patchEndfield({ frame_gen: Number(v) })}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
                    <CozyCheck
                      label="Custom graphics profile"
                      checked={ef.custom_quality}
                      accent={meta.accent}
                      onChange={() =>
                        patchEndfield({ custom_quality: !ef.custom_quality })
                      }
                    />
                    <CozyCheck
                      label="Chromatic aberration"
                      checked={ef.chromatic_aberration}
                      accent={meta.accent}
                      onChange={() =>
                        patchEndfield({
                          chromatic_aberration: !ef.chromatic_aberration,
                        })
                      }
                    />
                    <CozyCheck
                      label="Controller motion aiming"
                      checked={ef.controller_motion}
                      accent={meta.accent}
                      onChange={() =>
                        patchEndfield({ controller_motion: !ef.controller_motion })
                      }
                    />
                    <CozyCheck
                      label="Adaptive trigger effects"
                      checked={ef.controller_trigger_effect}
                      accent={meta.accent}
                      onChange={() =>
                        patchEndfield({
                          controller_trigger_effect: !ef.controller_trigger_effect,
                        })
                      }
                    />
                  </div>
                </div>
              );
            })()}

            {/* ARKNIGHTS PC CLIENT GRAPHICS */}
            {gameId === "Arknights" && draft.arknights_graphics && (() => {
              const ak = draft.arknights_graphics;
              const perfVal = String(ak.performance_rate);
              const perfOpts = ARKNIGHTS_PERF_RATE.some((o) => o.value === perfVal)
                ? ARKNIGHTS_PERF_RATE
                : [{ value: perfVal, label: `Level ${perfVal}` }, ...ARKNIGHTS_PERF_RATE];
              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <GridSelect
                      label="Performance mode"
                      value={perfVal}
                      options={perfOpts}
                      onChange={(v) => patchArknights({ performance_rate: Number(v) })}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
                    <CozyCheck
                      label="Anti-aliasing"
                      checked={ak.antialiasing}
                      accent={meta.accent}
                      onChange={() =>
                        patchArknights({ antialiasing: !ak.antialiasing })
                      }
                    />
                    <CozyCheck
                      label="Bloom effects"
                      checked={ak.bloom}
                      accent={meta.accent}
                      onChange={() => patchArknights({ bloom: !ak.bloom })}
                    />
                    <CozyCheck
                      label="Pause video when minimized"
                      checked={ak.pause_video_when_hidden}
                      accent={meta.accent}
                      onChange={() =>
                        patchArknights({
                          pause_video_when_hidden: !ak.pause_video_when_hidden,
                        })
                      }
                    />
                  </div>
                </div>
              );
            })()}

            {/* MORIMENS GRAPHICS (z1_use.cfg) */}
            {gameId === "Morimens" && draft.morimens_graphics && (() => {
              const mg = draft.morimens_graphics;
              const qVal = mg.graphic_quality || "Custom";
              const qOpts = MORIMENS_QUALITY.some((o) => o.value === qVal)
                ? MORIMENS_QUALITY
                : [{ value: qVal, label: qVal }, ...MORIMENS_QUALITY];
              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <GridSelect
                      label="Graphics quality preset"
                      value={qVal}
                      options={qOpts}
                      onChange={(v) => patchMorimens({ graphic_quality: v })}
                    />
                  </div>

                  <div className="rounded-xl bg-[var(--bg-sidebar)]/70 p-3.5 text-[12px] leading-relaxed text-[var(--text-muted)]">
                    {draft.note ||
                      "Synced directly with Morimens's z1_use.cfg config file alongside Unity display PlayerPrefs. Custom launch flags and process priority boost apply when clicking Play."}
                  </div>
                </div>
              );
            })()}

            {/* NIKKE GRAPHICS NOTE */}
            {gameId === "Nikke" && (
              <div className="rounded-xl bg-[var(--bg-sidebar)]/70 p-4 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                {draft.note ||
                  "NIKKE stores in-game graphics presets inside its client config. Display flags, custom Unity CLI start-up arguments, and process priority boost configured here are applied whenever you launch via Halcyon's Play button."}
              </div>
            )}

            {/* WUTHERING WAVES GRAPHICS NOTE */}
            {gameId === "WutheringWaves" && (
              <div className="rounded-xl bg-[var(--bg-sidebar)]/70 p-4 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                {draft.note ||
                  "Wuthering Waves stores in-game graphics and audio presets inside its Unreal Engine config. Custom launch flags (such as -dx11, -dx12, or -windowed) and process priority boost configured here are applied whenever you launch via Halcyon's Play button."}
              </div>
            )}

            {/* FATE/GRAND ORDER GRAPHICS NOTE */}
            {gameId === "FateGrandOrder" && (
              <div className="rounded-xl bg-[var(--bg-sidebar)]/70 p-4 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
                {draft.note ||
                  "Fate/Grand Order runs on Android and emulators, so it has no Windows Registry graphics, audio, or language settings. Configure your emulator or shortcut executable in Settings → Games & Paths, and optionally set launch flags or priority boost here."}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 2. AUDIO SETTINGS */}
      {gameId !== "Nikke" &&
        gameId !== "WutheringWaves" &&
        gameId !== "FateGrandOrder" && (
        <section className="surface-card rounded-xl overflow-hidden">
          <div className="flex items-center gap-2.5 border-b border-[var(--border-hairline)] px-5 py-3">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-white/[0.06] bg-[var(--bg-glyph-well)] text-[var(--text-muted)]">
              <Volume2 className="h-3.5 w-3.5" />
            </span>
            <h3 className="text-[13.5px] font-medium text-[var(--text-primary)]">
              Audio settings
            </h3>
          </div>

          <div className="p-5 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4">
              {gameId !== "Arknights" && (
                <CozySlider
                  label="Master volume"
                  value={draft.master_volume}
                  min={0}
                  max={10}
                  accent={meta.accent}
                  onChange={(v) => patch({ master_volume: v })}
                />
              )}
              <CozySlider
                label="BGM volume"
                value={draft.bgm_volume}
                min={0}
                max={10}
                accent={meta.accent}
                onChange={(v) => patch({ bgm_volume: v })}
              />
              <CozySlider
                label="Sound effects volume"
                value={draft.sfx_volume}
                min={0}
                max={10}
                accent={meta.accent}
                onChange={(v) => patch({ sfx_volume: v })}
              />
              <CozySlider
                label="Voice over volume"
                value={draft.voice_volume}
                min={0}
                max={10}
                accent={meta.accent}
                onChange={(v) => patch({ voice_volume: v })}
              />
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
                    label={gameId === "Endfield" ? "Spatial audio" : "Use surround sound"}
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
        </section>
      )}

      {/* 3. LANGUAGE SETTINGS */}
      {gameId !== "Nikke" &&
        gameId !== "WutheringWaves" &&
        gameId !== "FateGrandOrder" && (
        <section className="surface-card rounded-xl overflow-hidden">
          <div className="flex items-center gap-2.5 border-b border-[var(--border-hairline)] px-5 py-3">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-white/[0.06] bg-[var(--bg-glyph-well)] text-[var(--text-muted)]">
              <Languages className="h-3.5 w-3.5" />
            </span>
            <h3 className="text-[13.5px] font-medium text-[var(--text-primary)]">
              Language settings
            </h3>
          </div>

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
        </section>
      )}

      {/* 4. CUSTOM START-UP ARGUMENTS */}
      <section className="surface-card rounded-xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-white/[0.06] bg-[var(--bg-glyph-well)] text-[var(--text-muted)]">
              <Terminal className="h-3.5 w-3.5" />
            </span>
            <h3 className="text-[13.5px] font-medium text-[var(--text-primary)]">
              Custom start-up arguments
            </h3>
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
          </div>
          <CozySwitch
            checked={draft.use_custom_args}
            onToggle={() => patch({ use_custom_args: !draft.use_custom_args })}
          />
        </div>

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
      </section>
    </div>
  );
}
