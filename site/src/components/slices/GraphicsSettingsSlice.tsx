import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import NumberFlow from "@number-flow/react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Download01Icon,
  MonitorIcon,
  RotateCcwIcon,
  SlidersVerticalIcon,
  Tick02Icon,
  Upload01Icon,
} from "@hugeicons/core-free-icons";
import {
  AnimatedCheckmark,
  CozySegmented,
  CozySwitch,
  PixelLoader,
  StableLabel,
  useIdleImagePreload,
  WakeSlider,
} from "../ui/Primitives";

export type GraphicsGameId = "genshin" | "hsr" | "zzz" | "endfield";
type DisplayMode = "windowed" | "borderless" | "fullscreen";

const FRAME_TIME_FORMAT = {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
} as const;

interface Option {
  value: string;
  label: string;
}

interface Draft {
  displayMode: DisplayMode;
  res: string;
  fps: string;
  vsync: boolean;
  boost: boolean;
  hdr: boolean;
  gamma: number;
  selectA: string;
  selectB: string;
  checkA: boolean;
  checkB: boolean;
}

interface GameSpec {
  name: string;
  shortName: string;
  banner: string;
  accent: string;
  registryPath: string;
  fpsKey: string;
  fps: Option[];
  hasVsync: boolean;
  hasHdr: boolean;
  slider: {
    label: string;
    key: string;
    min: number;
    max: number;
    step: number;
    kind: "gamma" | "scale";
    format: (v: number) => string;
  };
  selectALabel: string;
  selectAKey: string;
  selectAOptions: Option[];
  selectBLabel: string;
  selectBKey: string;
  selectBOptions: Option[];
  checkALabel: string;
  checkBLabel: string;
  initial: Draft;
}

const RESOLUTION_PRESETS: Option[] = [
  { value: "1920x1080", label: "1920 × 1080 (1080p)" },
  { value: "2560x1080", label: "2560 × 1080 (Ultrawide)" },
  { value: "2560x1440", label: "2560 × 1440 (1440p)" },
  { value: "3440x1440", label: "3440 × 1440 (UWQHD)" },
  { value: "3840x2160", label: "3840 × 2160 (4K)" },
];

const DISPLAY_MODE_OPTIONS: { value: DisplayMode; label: string }[] = [
  { value: "windowed", label: "Windowed" },
  { value: "borderless", label: "Borderless" },
  { value: "fullscreen", label: "Fullscreen" },
];

const opts = (pairs: [string, string][]): Option[] =>
  pairs.map(([value, label]) => ({ value, label }));

const SPECS: Record<GraphicsGameId, GameSpec> = {
  genshin: {
    name: "Genshin Impact",
    shortName: "Genshin",
    banner: "./assets/banner-genshin.jpg",
    accent: "#e5bf6a",
    registryPath: "HKCU\\Software\\miHoYo\\Genshin Impact",
    fpsKey: "GENERAL_DATA.targetFrameRate",
    fps: opts([["30", "30 FPS"], ["45", "45 FPS"], ["60", "60 FPS"]]),
    hasVsync: true,
    hasHdr: true,
    slider: {
      label: "Gamma calibration",
      key: "GENERAL_DATA.gammaValue",
      min: 1.8,
      max: 2.6,
      step: 0.05,
      kind: "gamma",
      format: (v) => v.toFixed(2),
    },
    selectALabel: "Global illumination",
    selectAKey: "GENERAL_DATA.globalIllumination",
    selectAOptions: opts([["1", "Off"], ["2", "Medium"], ["3", "High"], ["4", "Extreme"]]),
    selectBLabel: "Anti-aliasing",
    selectBKey: "GENERAL_DATA.antiAliasing",
    selectBOptions: opts([["1", "Off"], ["2", "FSR 2"], ["3", "SMAA"]]),
    checkALabel: "Volumetric fog",
    checkBLabel: "Reflections & Bloom",
    initial: {
      displayMode: "borderless",
      res: "2560x1440",
      fps: "60",
      vsync: false,
      boost: true,
      hdr: false,
      gamma: 2.2,
      selectA: "4",
      selectB: "2",
      checkA: true,
      checkB: true,
    },
  },
  hsr: {
    name: "Honkai: Star Rail",
    shortName: "Star Rail",
    banner: "./assets/banner-hsr.jpg",
    accent: "#b2a0eb",
    registryPath: "HKCU\\Software\\Cognosphere\\Star Rail",
    fpsKey: "GraphicsSettings_Model.FPS",
    fps: opts([["30", "30 FPS"], ["60", "60 FPS"], ["120", "120 FPS"]]),
    hasVsync: true,
    hasHdr: false,
    slider: {
      label: "Render scale",
      key: "GraphicsSettings_Model.RenderScale",
      min: 0.8,
      max: 2.0,
      step: 0.2,
      kind: "scale",
      format: (v) => `${v.toFixed(1)}×`,
    },
    selectALabel: "NVIDIA DLSS",
    selectAKey: "GraphicsSettings_Model.DLSSQuality",
    selectAOptions: opts([["0", "Off"], ["1", "Performance"], ["2", "Balanced"], ["3", "Quality"]]),
    selectBLabel: "Bloom quality",
    selectBKey: "GraphicsSettings_Model.BloomQuality",
    selectBOptions: opts([["0", "Off"], ["1", "Low"], ["2", "Medium"], ["3", "High"]]),
    checkALabel: "Self shadow (High)",
    checkBLabel: "Half-res transparent FX",
    initial: {
      displayMode: "borderless",
      res: "2560x1440",
      fps: "120",
      vsync: false,
      boost: true,
      hdr: false,
      gamma: 1.2,
      selectA: "3",
      selectB: "2",
      checkA: true,
      checkB: false,
    },
  },
  zzz: {
    name: "Zenless Zone Zero",
    shortName: "ZZZ",
    banner: "./assets/banner-zzz.jpg",
    accent: "#ea9a5e",
    registryPath: "HKCU\\Software\\miHoYo\\ZenlessZoneZero",
    fpsKey: "GraphicsSettings_Model.FPS",
    fps: opts([["30", "30 FPS"], ["60", "60 FPS"], ["-1", "Unlimited"]]),
    hasVsync: true,
    hasHdr: false,
    slider: {
      label: "Render scale",
      key: "GraphicsSettings_Model.RenderScale",
      min: 0.8,
      max: 1.4,
      step: 0.1,
      kind: "scale",
      format: (v) => `${v.toFixed(1)}×`,
    },
    selectALabel: "Shadow quality",
    selectAKey: "GraphicsSettings_Model.ShadowQuality",
    selectAOptions: opts([["1", "Low"], ["2", "Medium"], ["3", "High"]]),
    selectBLabel: "Anti-aliasing",
    selectBKey: "GraphicsSettings_Model.AAMode",
    selectBOptions: opts([["0", "Off"], ["1", "TAA"], ["2", "SMAA"]]),
    checkALabel: "Volumetric lighting",
    checkBLabel: "Half-res transparent FX",
    initial: {
      displayMode: "fullscreen",
      res: "2560x1440",
      fps: "-1",
      vsync: false,
      boost: true,
      hdr: false,
      gamma: 1.0,
      selectA: "3",
      selectB: "1",
      checkA: true,
      checkB: true,
    },
  },
  endfield: {
    name: "Arknights: Endfield",
    shortName: "Endfield",
    banner: "./assets/banner-endfield.jpg",
    accent: "#d9d47c",
    registryPath: "HKCU\\Software\\Gryphline\\Endfield",
    fpsKey: "Graphics.FrameRateLimit",
    fps: opts([["30", "30 FPS"], ["60", "60 FPS"], ["120", "120 FPS"]]),
    hasVsync: false,
    hasHdr: false,
    slider: {
      label: "Gamma calibration",
      key: "Graphics.GammaValue",
      min: 1.8,
      max: 2.6,
      step: 0.05,
      kind: "gamma",
      format: (v) => v.toFixed(2),
    },
    selectALabel: "Frame generation",
    selectAKey: "Graphics.FrameGenMode",
    selectAOptions: opts([["0", "Off"], ["1000", "Low / 2×"], ["2000", "Balanced"], ["3000", "On (Default)"]]),
    selectBLabel: "Quality preset",
    selectBKey: "Graphics.QualityPreset",
    selectBOptions: opts([["1", "Medium"], ["2", "High"], ["3", "Very High"], ["4", "Ultra"]]),
    checkALabel: "Chromatic aberration",
    checkBLabel: "Adaptive trigger effects",
    initial: {
      displayMode: "fullscreen",
      res: "2560x1440",
      fps: "120",
      vsync: false,
      boost: true,
      hdr: false,
      gamma: 2.2,
      selectA: "1000",
      selectB: "3",
      checkA: true,
      checkB: true,
    },
  },
};

const GAME_IDS: GraphicsGameId[] = ["genshin", "hsr", "zzz", "endfield"];

function initialRecord(): Record<GraphicsGameId, Draft> {
  const out = {} as Record<GraphicsGameId, Draft>;
  for (const id of GAME_IDS) out[id] = SPECS[id].initial;
  return out;
}

function countChanges(a: Draft, b: Draft): number {
  let n = 0;
  if (a.displayMode !== b.displayMode) n++;
  if (a.res !== b.res) n++;
  if (a.fps !== b.fps) n++;
  if (a.vsync !== b.vsync) n++;
  if (a.boost !== b.boost) n++;
  if (a.hdr !== b.hdr) n++;
  if (Math.abs(a.gamma - b.gamma) > 0.001) n++;
  if (a.selectA !== b.selectA) n++;
  if (a.selectB !== b.selectB) n++;
  if (a.checkA !== b.checkA) n++;
  if (a.checkB !== b.checkB) n++;
  return n;
}

function SliceSelect({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  ariaLabel: string;
}) {
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState<{ top: number; bottom: number; left: number; width: number; up: boolean } | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    let rafId = 0;
    const sync = () => {
      rafId = 0;
      const el = triggerRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) {
        setOpen(false);
        return;
      }
      const spaceBelow = window.innerHeight - r.bottom;
      const up = spaceBelow < 210 && r.top > spaceBelow;
      const nextTop = r.bottom + 6;
      const nextBottom = window.innerHeight - r.top + 6;
      setBox((prev) =>
        prev &&
        prev.top === nextTop &&
        prev.bottom === nextBottom &&
        prev.left === r.left &&
        prev.width === r.width &&
        prev.up === up
          ? prev
          : {
              top: nextTop,
              bottom: nextBottom,
              left: r.left,
              width: r.width,
              up,
            }
      );
    };
    const scheduleSync = () => {
      if (!rafId) rafId = requestAnimationFrame(sync);
    };
    sync();
    window.addEventListener("scroll", scheduleSync, { passive: true, capture: true });
    window.addEventListener("resize", scheduleSync, { passive: true });
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", scheduleSync, { capture: true });
      window.removeEventListener("resize", scheduleSync);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const current = options.find((o) => o.value === value) ?? options[0];

  return (
    <div className="relative w-full">
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border bg-[var(--bg-recessed)] px-3 text-left text-[12.5px] text-[var(--text-primary)] transition-colors duration-150 ${
          open
            ? "border-[var(--border-strong)] bg-[var(--bg-surface)]"
            : "border-[var(--border-hairline)] hover:border-[var(--border-strong)]"
        }`}
      >
        <span className="truncate">{current?.label ?? value}</span>
        <svg
          width="13"
          height="13"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
          className="shrink-0 text-[var(--text-muted)] transition-transform duration-150"
          style={{ transform: open ? "rotate(180deg)" : "rotate(0deg)" }}
        >
          <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && box && (
              <motion.div
                ref={menuRef}
                role="listbox"
                aria-label={ariaLabel}
                initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: box.up ? 4 : -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: box.up ? 3 : -3 }}
                transition={
                  reduced
                    ? { duration: 0.12 }
                    : { type: "spring", duration: 0.18, bounce: 0 }
                }
                className="fixed z-[80] max-h-56 overflow-y-auto overscroll-contain rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1 shadow-xl"
                style={{
                  fontFamily: "var(--font-app)",
                  top: box.up ? undefined : box.top,
                  bottom: box.up ? box.bottom : undefined,
                  left: box.left,
                  width: box.width,
                  transformOrigin: box.up ? "bottom center" : "top center",
                }}
              >
                {options.map((o) => {
                  const selected = o.value === value;
                  return (
                    <button
                      key={o.value}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        onChange(o.value);
                        setOpen(false);
                      }}
                      className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] transition-colors duration-100 ${
                        selected
                          ? "bg-[var(--seg-active-bg)] font-medium text-[var(--text-primary)]"
                          : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <span className="truncate">{o.label}</span>
                      {selected && (
                        <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-planet)]" />
                      )}
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}

function CozyCheck({
  label,
  checked,
  onChange,
  accent,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  accent: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="pressable group flex cursor-pointer items-center gap-2 text-left text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
    >
      <span
        aria-hidden="true"
        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors duration-150 ${
          checked
            ? "border-transparent text-[#090b10]"
            : "border-[var(--border-strong)] bg-[var(--bg-recessed)] group-hover:border-[var(--accent-planet)]"
        }`}
        style={checked ? { backgroundColor: accent } : undefined}
      >
        {checked && <HugeiconsIcon icon={Tick02Icon} size={11} strokeWidth={3} />}
      </span>
      <span className="truncate">{label}</span>
    </button>
  );
}

/**
 * Interactive Pre-Launch Graphics & Registry Studio:
 * Replaces the sterile wall of 14 selects with a live visual game-viewport preview
 * that responds in real time to Gamma, HDR, FPS cap, DLSS, and Frame Generation,
 * paired with a live Windows Registry write diff and curated real per-game controls.
 */
const GRAPHICS_BANNER_URLS = Object.values(SPECS).map((s) => s.banner);

export function GraphicsSettingsSlice({ gameId }: { gameId: GraphicsGameId }) {
  useIdleImagePreload(GRAPHICS_BANNER_URLS);
  const reduced = useReducedMotion();
  const spec = SPECS[gameId];
  const [drafts, setDrafts] = useState<Record<GraphicsGameId, Draft>>(initialRecord);
  const [saved, setSaved] = useState<Record<GraphicsGameId, Draft>>(initialRecord);
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const timers = useRef<number[]>([]);

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  useEffect(() => {
    return () => clearTimers();
  }, []);

  useEffect(() => {
    clearTimers();
    setApplying(false);
    setApplied(false);
    setNote(null);
  }, [gameId]);

  const draft = drafts[gameId];
  const base = saved[gameId];
  const changes = countChanges(draft, base);
  const dirty = changes > 0;

  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };

  const patch = (p: Partial<Draft>) => {
    setDrafts((prev) => ({ ...prev, [gameId]: { ...prev[gameId], ...p } }));
  };

  const handleApply = () => {
    if (!dirty || applying) return;
    setApplying(true);
    later(() => {
      setApplying(false);
      setSaved((prev) => ({ ...prev, [gameId]: draft }));
      setApplied(true);
      later(() => setApplied(false), 1800);
    }, 420);
  };

  const flash = (text: string) => {
    setNote(text);
    later(() => setNote(null), 2200);
  };

  const fpsLabel = spec.fps.find((o) => o.value === draft.fps)?.label ?? draft.fps;
  const selectALabelVal = spec.selectAOptions.find((o) => o.value === draft.selectA)?.label ?? draft.selectA;
  const selectBLabelVal = spec.selectBOptions.find((o) => o.value === draft.selectB)?.label ?? draft.selectB;
  const isUncappedFps = draft.fps === "-1";
  const frameTimeNum = isUncappedFps
    ? 0
    : Number((1000 / Math.max(30, Number(draft.fps))).toFixed(1));

  // Real-time visual preview filter responding to Gamma / Render scale, HDR, and quality toggles
  const gammaDelta = spec.slider.kind === "gamma" ? (2.2 - draft.gamma) * 0.42 : 0;
  const scaleContrast = spec.slider.kind === "scale" ? (draft.gamma - 1.0) * 0.14 : 0;
  const brightness = Math.max(0.72, Math.min(1.36, 1 + gammaDelta + (draft.hdr ? 0.08 : 0)));
  const contrast = Math.max(0.86, Math.min(1.32, 1 + scaleContrast + (draft.hdr ? 0.14 : 0) + (draft.checkA ? 0.03 : -0.02)));
  const saturate = 1 + (draft.hdr ? 0.18 : 0) + (draft.checkB ? 0.04 : -0.04);

  const [resW, resH] = draft.res.split("x");
  const registryRows = [
    {
      key: "Screenmanager Resolution",
      val: `${resW} × ${resH} (${draft.displayMode})`,
      changed: draft.res !== base.res || draft.displayMode !== base.displayMode,
    },
    {
      key: spec.fpsKey,
      val: draft.fps === "-1" ? "-1 (Unlimited)" : `${draft.fps} Hz`,
      changed: draft.fps !== base.fps,
    },
    {
      key: spec.slider.key,
      val: `${spec.slider.format(draft.gamma)}${spec.hasHdr && draft.hdr ? " · HDR10" : ""}`,
      changed: Math.abs(draft.gamma - base.gamma) > 0.001 || (spec.hasHdr && draft.hdr !== base.hdr),
    },
    {
      key: spec.selectAKey,
      val: selectALabelVal,
      changed: draft.selectA !== base.selectA,
    },
    {
      key: spec.selectBKey,
      val: selectBLabelVal,
      changed: draft.selectB !== base.selectB,
    },
  ];

  const ghostBtn =
    "pressable inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--btn-secondary-bg)] px-2.5 text-[11.5px] font-medium whitespace-nowrap text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--btn-secondary-hover)] hover:text-[var(--text-primary)]";

  return (
    <section className="surface-card relative overflow-hidden rounded-2xl bg-[var(--bg-surface)]">
      {/* 1. Unified Windows Registry Action Header Bar (zero wrap shift on game switch or dirty state) */}
      <div className="flex flex-col gap-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-recessed-soft)] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]"
            style={{ color: spec.accent }}
          >
            <HugeiconsIcon icon={SlidersVerticalIcon} size={14} strokeWidth={2} />
          </span>
          <span className="font-mono-tech min-w-0 truncate text-[12px] text-[var(--text-secondary)]">
            {spec.registryPath}
          </span>
        </div>

        <div className="flex shrink-0 flex-nowrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={!dirty}
            tabIndex={dirty ? 0 : -1}
            aria-hidden={!dirty}
            onClick={() => setDrafts((prev) => ({ ...prev, [gameId]: base }))}
            className={`pressable inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[11.5px] whitespace-nowrap text-[var(--text-muted)] transition-opacity duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] ${
              dirty ? "cursor-pointer opacity-100" : "pointer-events-none opacity-0"
            }`}
          >
            <HugeiconsIcon icon={RotateCcwIcon} size={13} strokeWidth={2} />
            <span className="hidden sm:inline">Discard</span>
            <span className="sm:hidden">Reset</span>
          </button>
          <button
            type="button"
            onClick={() => flash(`Exported ${spec.shortName.toLowerCase()}-preset.json`)}
            className={ghostBtn}
          >
            <HugeiconsIcon icon={Download01Icon} size={13} strokeWidth={2} />
            <span className="hidden sm:inline">Export</span>
          </button>
          <button
            type="button"
            onClick={() => flash("Drop a preset JSON in Halcyon to import")}
            className={ghostBtn}
          >
            <HugeiconsIcon icon={Upload01Icon} size={13} strokeWidth={2} />
            <span className="hidden sm:inline">Import</span>
          </button>
          <button
            type="button"
            disabled={!dirty || applying}
            onClick={handleApply}
            className={`pressable inline-flex h-8 shrink-0 items-center justify-center rounded-lg border px-3 text-[12px] font-medium whitespace-nowrap transition-colors duration-150 ${
              dirty && !applying
                ? "cursor-pointer border-transparent bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
                : applying
                  ? "cursor-default border-transparent bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] opacity-85"
                  : applied
                    ? "cursor-default border-[var(--tone-success)]/40 bg-[var(--tone-success)]/16 text-[var(--tone-success)]"
                    : "cursor-default border-[var(--border-hairline)] bg-[var(--btn-secondary-bg)] text-[var(--text-secondary)]"
            }`}
          >
            <StableLabel
              labels={[
                <span className="inline-flex items-center justify-center gap-1.5">
                  <HugeiconsIcon
                    icon={Tick02Icon}
                    size={13}
                    strokeWidth={2.2}
                    className="text-[var(--tone-success)]"
                  />
                  <span>In sync</span>
                </span>,
                <span className="inline-flex items-center justify-center gap-1.5 tabular-nums">
                  <HugeiconsIcon icon={Tick02Icon} size={13} strokeWidth={2.2} />
                  <span className="inline-flex items-center gap-1">
                    <span>Apply ·</span>
                    <NumberFlow value={Math.max(1, changes)} />
                  </span>
                </span>,
                <span className="inline-flex items-center justify-center gap-1.5">
                  {applying ? (
                    <PixelLoader size={12} color="currentColor" />
                  ) : (
                    <span aria-hidden="true" className="inline-block h-3 w-3 shrink-0" />
                  )}
                  <span>Applying…</span>
                </span>,
                <span className="inline-flex items-center justify-center gap-1.5">
                  {applied ? (
                    <AnimatedCheckmark
                      size={13}
                      strokeWidth={2.4}
                      className="text-[var(--tone-success)]"
                    />
                  ) : (
                    <span aria-hidden="true" className="inline-block h-[13px] w-[13px] shrink-0" />
                  )}
                  <span>Applied</span>
                </span>,
              ]}
              active={applying ? 2 : applied ? 3 : dirty ? 1 : 0}
            />
          </button>
        </div>
      </div>

      {/* 2. Responsive Visual Viewport + Controls + Registry Diff
          Desktop (lg+): Left = [Preview, Registry], Right = [Controls + Presets]
          Mobile (<lg):  Preview -> Controls (right under preview!) -> Registry */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
          {/* TOP-LEFT (and top on mobile): Live Visual Viewport */}
          <div className="border-b border-[var(--border-hairline)] p-3.5 sm:p-5 lg:col-start-1 lg:row-start-1 lg:border-r lg:border-b-0 lg:pb-0">
            <div>
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2 text-[12.5px] font-medium text-[var(--text-primary)]">
                  <HugeiconsIcon icon={MonitorIcon} size={14} strokeWidth={2} className="shrink-0 text-[var(--text-muted)]" />
                  <span className="truncate">Live frame preview</span>
                </div>
                <div className="font-mono-tech tabular-nums flex shrink-0 items-center gap-1.5 text-[10.5px]">
                  <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 whitespace-nowrap text-[var(--text-secondary)]">
                    {resW}×{resH}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-medium whitespace-nowrap text-[var(--text-primary)]">
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: spec.accent }}
                    />
                    <span>{fpsLabel}</span>
                  </span>
                </div>
              </div>

              {/* Real game art reacting live to Gamma / HDR / quality edits + cross-dissolve on game switch */}
              <div className="relative aspect-[16/8.6] overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[#090b10]">
                <AnimatePresence mode="sync" initial={false}>
                  <motion.div
                    key={gameId}
                    initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 1.03 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.99 }}
                    transition={{ duration: reduced ? 0.12 : 0.28, ease: [0.22, 1, 0.36, 1] }}
                    className="absolute inset-0 h-full w-full"
                  >
                    <img
                      src={spec.banner}
                      alt={`${spec.name} pre-launch graphics preview`}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover transition-transform duration-200 ease-out"
                      style={{
                        filter: `brightness(${brightness.toFixed(3)}) contrast(${contrast.toFixed(3)}) saturate(${saturate.toFixed(3)})`,
                        transform: draft.displayMode === "windowed" ? "scale(0.95)" : "scale(1)",
                      }}
                    />
                  </motion.div>
                </AnimatePresence>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090b10]/90 via-transparent to-[#090b10]/30"
                />

                {/* Top-left transient toast + top-right HDR10 OSD badge (absolute overlay -> 0px layout shift) */}
                <div className="pointer-events-none absolute inset-x-3 top-2.5 flex items-center justify-between gap-2">
                  <AnimatePresence>
                    {note && (
                      <motion.div
                        key={note}
                        initial={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
                        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                        className="rounded-md border border-white/15 bg-[#0d1018]/92 px-2.5 py-1 text-[11px] text-[#eef4fb]"
                      >
                        {note}
                      </motion.div>
                    )}
                  </AnimatePresence>
                  <AnimatePresence>
                    {spec.hasHdr && draft.hdr && (
                      <motion.span
                        key="hdr-osd"
                        initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                        className="font-mono-tech ml-auto rounded-md border border-[#8fd3ff]/40 bg-[#0d1018]/92 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[#8fd3ff]"
                      >
                        HDR10
                      </motion.span>
                    )}
                  </AnimatePresence>
                </div>

                {/* Live telemetry HUD overlay (explicit dark scrim + bright text over game art in both themes) */}
                <div className="tabular-nums absolute inset-x-3 bottom-2.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                  <span className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-[#0d1018]/88 px-2.5 py-1 text-[#c5d2e3]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#7fd19c]" />
                    <span>{spec.selectALabel}:</span>
                    <strong className="text-[#eef4fb]">{selectALabelVal}</strong>
                  </span>
                  <span className="font-mono-tech inline-flex items-center gap-1 rounded-md border border-white/15 bg-[#0d1018]/88 px-2.5 py-1 text-[#c5d2e3]">
                    <span>Frame time</span>
                    <span className="font-medium text-[#eef4fb]">
                      {isUncappedFps ? (
                        "Uncapped"
                      ) : (
                        <NumberFlow
                          value={frameTimeNum}
                          format={FRAME_TIME_FORMAT}
                          suffix=" ms"
                        />
                      )}
                    </span>
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN on desktop / IMMEDIATELY BELOW PREVIEW on mobile: Curated Controls + Quick Presets */}
          <div className="flex min-h-[416px] flex-col justify-between gap-4 border-b border-[var(--border-hairline)] p-3.5 sm:p-5 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:border-b-0">
            <div className="space-y-4">
              {/* Display mode segmented */}
              <div className="space-y-1.5">
                <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                  Display mode
                </span>
                <CozySegmented
                  value={draft.displayMode}
                  onChange={(v) => patch({ displayMode: v })}
                  options={DISPLAY_MODE_OPTIONS}
                  ariaLabel="Display mode"
                />
              </div>

              {/* Resolution + Exact per-game FPS cap */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">Resolution</span>
                  <SliceSelect
                    value={draft.res}
                    options={RESOLUTION_PRESETS}
                    onChange={(v) => patch({ res: v })}
                    ariaLabel="Resolution"
                  />
                </div>
                <div className="space-y-1.5">
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">FPS limit</span>
                  <SliceSelect
                    value={draft.fps}
                    options={spec.fps}
                    onChange={(v) => patch({ fps: v })}
                    ariaLabel="FPS limit"
                  />
                </div>
              </div>

              {/* Per-game FabricKit Goo + Wake Slider with min / default / max labels */}
              <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-3.5 py-3">
                <div className="flex items-center justify-between gap-2 text-[11.5px]">
                  <span className="font-medium text-[var(--text-primary)]">{spec.slider.label}</span>
                  <span className="font-mono-tech tabular-nums rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-primary)]">
                    {spec.slider.format(draft.gamma)}
                  </span>
                </div>
                <WakeSlider
                  min={spec.slider.min}
                  max={spec.slider.max}
                  step={spec.slider.step}
                  value={draft.gamma}
                  accent={spec.accent}
                  formatValue={spec.slider.format}
                  scaleLabels={{
                    min: spec.slider.format(spec.slider.min),
                    mid: `${spec.slider.format(spec.initial.gamma)} default`,
                    max: spec.slider.format(spec.slider.max),
                  }}
                  onChange={(v) => patch({ gamma: v })}
                  ariaLabel={spec.slider.label}
                />
              </div>

              {/* Signature Per-Game Rendering Selects (GI / DLSS / Shadow / Frame Gen) */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    {spec.selectALabel}
                  </span>
                  <SliceSelect
                    value={draft.selectA}
                    options={spec.selectAOptions}
                    onChange={(v) => patch({ selectA: v })}
                    ariaLabel={spec.selectALabel}
                  />
                </div>
                <div className="space-y-1.5">
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    {spec.selectBLabel}
                  </span>
                  <SliceSelect
                    value={draft.selectB}
                    options={spec.selectBOptions}
                    onChange={(v) => patch({ selectB: v })}
                    ariaLabel={spec.selectBLabel}
                  />
                </div>
              </div>

              {/* Switches & checkboxes: full-row clickable switch rows */}
              <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] pt-1">
                <div
                  data-switch-row=""
                  onClick={() => patch({ boost: !draft.boost })}
                  className="-mx-2 flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-2.5 select-none transition-colors duration-150 hover:bg-[var(--bg-hover)]/60"
                >
                  <div>
                    <div className="text-[12px] font-medium text-[var(--text-primary)]">
                      Boost game priority
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      High Windows process priority
                    </div>
                  </div>
                  <CozySwitch
                    checked={draft.boost}
                    onChange={(v) => patch({ boost: v })}
                    label="Boost game priority"
                  />
                </div>

                {/* Always rendered across all 4 games (muted when client lacks native HDR10) -> 0px shift on game switch */}
                <div
                  data-switch-row=""
                  aria-disabled={!spec.hasHdr}
                  onClick={() => {
                    if (spec.hasHdr) patch({ hdr: !draft.hdr });
                  }}
                  className={`-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 select-none transition-colors duration-150 ${
                    spec.hasHdr
                      ? "cursor-pointer hover:bg-[var(--bg-hover)]/60"
                      : "pointer-events-none opacity-45"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                      Enable HDR
                    </div>
                    <div className="truncate text-[11px] text-[var(--text-muted)]">
                      {spec.hasHdr ? "Windows HDR10 launch flag" : "Not supported by this client"}
                    </div>
                  </div>
                  <CozySwitch
                    checked={spec.hasHdr ? draft.hdr : false}
                    onChange={(v) => {
                      if (spec.hasHdr) patch({ hdr: v });
                    }}
                    label="Enable HDR"
                  />
                </div>

                {/* Locked 2-row checkbox grid -> 0px shift between 2-option (Endfield) and 3-option games */}
                <div className="grid h-[52px] grid-cols-2 content-start gap-x-4 gap-y-2 pt-3">
                  <CozyCheck
                    label={spec.checkALabel}
                    checked={draft.checkA}
                    onChange={(v) => patch({ checkA: v })}
                    accent={spec.accent}
                  />
                  <CozyCheck
                    label={spec.checkBLabel}
                    checked={draft.checkB}
                    onChange={(v) => patch({ checkB: v })}
                    accent={spec.accent}
                  />
                  {spec.hasVsync && (
                    <CozyCheck
                      label="VSync"
                      checked={draft.vsync}
                      onChange={(v) => patch({ vsync: v })}
                      accent={spec.accent}
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Quick Presets footer */}
            <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3.5">
              <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                Quick presets
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    patch({
                      displayMode: "fullscreen",
                      res: "1920x1080",
                      fps: spec.fps[spec.fps.length - 1]?.value ?? draft.fps,
                      vsync: false,
                      boost: true,
                      gamma: spec.slider.kind === "scale" ? spec.slider.min : spec.initial.gamma,
                      checkB: false,
                    })
                  }
                  className="pressable cursor-pointer rounded-lg border border-[var(--border-hairline)] bg-[var(--btn-secondary-bg)] px-2 py-2 text-center text-[11px] font-medium whitespace-nowrap text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--btn-secondary-hover)] hover:text-[var(--text-primary)]"
                >
                  High FPS
                </button>
                <button
                  type="button"
                  onClick={() => patch(spec.initial)}
                  className="pressable cursor-pointer rounded-lg border border-[var(--border-hairline)] bg-[var(--btn-secondary-bg)] px-2 py-2 text-center text-[11px] font-medium whitespace-nowrap text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--btn-secondary-hover)] hover:text-[var(--text-primary)]"
                >
                  Balanced
                </button>
                <button
                  type="button"
                  onClick={() =>
                    patch({
                      displayMode: "borderless",
                      res: "3840x2160",
                      fps: spec.fps[spec.fps.length - 1]?.value ?? draft.fps,
                      hdr: spec.hasHdr,
                      gamma: spec.slider.kind === "scale" ? spec.slider.max : 2.35,
                      selectA: spec.selectAOptions[spec.selectAOptions.length - 1]?.value ?? draft.selectA,
                      selectB: spec.selectBOptions[spec.selectBOptions.length - 1]?.value ?? draft.selectB,
                      checkA: true,
                      checkB: true,
                    })
                  }
                  className="pressable cursor-pointer rounded-lg border border-[var(--border-hairline)] bg-[var(--btn-secondary-bg)] px-2 py-2 text-center text-[11px] font-medium whitespace-nowrap text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--btn-secondary-hover)] hover:text-[var(--text-primary)]"
                >
                  Max visuals
                </button>
              </div>
            </div>
          </div>

          {/* BOTTOM-LEFT on desktop / BELOW CONTROLS on mobile: Live Windows Registry Key Diff Table */}
          <div className="p-3.5 sm:p-5 lg:col-start-1 lg:row-start-2 lg:border-r lg:border-[var(--border-hairline)] lg:pt-4">
            <div
              className={`rounded-xl border bg-[var(--bg-recessed)] p-3 transition-[border-color] duration-300 sm:p-3.5 ${
                applied ? "border-[var(--tone-success)]/45" : "border-[var(--border-subtle)]"
              }`}
            >
              <div className="mb-2 flex items-center justify-between gap-2 text-[11px]">
                <span className="truncate font-medium text-[var(--text-secondary)]">
                  Windows Registry payload
                </span>
                <span className="font-mono-tech shrink-0 whitespace-nowrap text-[10.5px] text-[var(--text-muted)] tabular-nums">
                  {dirty ? `${changes} pending ${changes === 1 ? "write" : "writes"}` : "In sync with disk"}
                </span>
              </div>
              <div className="h-[206px] space-y-1 overflow-hidden font-mono-tech text-[11px] sm:h-[136px]">
                {registryRows.map((row) => (
                  <div
                    key={row.key}
                    className={`flex h-[38px] flex-col justify-center gap-0.5 rounded-md px-2 transition-[background-color,box-shadow] duration-200 sm:h-[24px] sm:flex-row sm:items-center sm:justify-between sm:gap-3 ${
                      row.changed
                        ? "bg-[var(--accent-planet-soft)] ring-1 ring-[var(--border-strong)]"
                        : "hover:bg-[var(--bg-hover)]/60"
                    }`}
                  >
                    <span className="flex w-full min-w-0 items-center gap-1.5 sm:w-auto sm:flex-1">
                      <motion.span
                        aria-hidden="true"
                        initial={false}
                        animate={{
                          scale: row.changed ? 1 : 0,
                          opacity: row.changed ? 1 : 0,
                        }}
                        transition={reduced ? { duration: 0 } : { type: "spring", duration: 0.28, bounce: 0 }}
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-planet)]"
                      />
                      <span className="truncate text-[var(--text-muted)]">{row.key}</span>
                    </span>
                    <motion.span
                      key={`${row.key}-${row.val}`}
                      initial={reduced || !row.changed ? false : { opacity: 0.45, y: 2 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className={`max-w-full shrink-0 truncate font-medium tabular-nums ${
                        row.changed ? "text-[var(--accent-planet)]" : "text-[var(--text-primary)]"
                      }`}
                    >
                      {row.val}
                    </motion.span>
                  </div>
                ))}
              </div>
            </div>
          </div>
      </div>
    </section>
  );
}
