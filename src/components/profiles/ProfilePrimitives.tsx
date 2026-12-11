import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import NumberFlow, { NumberFlowGroup } from "@number-flow/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  RefreshCw,
  Search,
  Settings,
  X,
} from "../icons";
import { openUrl } from "@tauri-apps/plugin-opener";
import { halcyonToast } from "../../lib/halcyonToast";
import { DotMatrixScannerBar } from "../DotMatrixBar";
import { HalcyonSelect, type SelectOption } from "../HalcyonSelect";
import { SegmentedControl } from "../SegmentedControl";
import { cn } from "../../lib/utils";
import {
  collapseRevealVariants,
  gentleEase,
  instantTransition,
  pillSpring,
  snappySpring,
} from "../../lib/motion";
import { useVisualPrefs } from "../../lib/preferences";
import { isTauriEnv, type HoyoMonthlyLedger } from "../../lib/tauri";
import { PixelLoader } from "../PixelLoader";

export const FAST_NUMBER_SPIN_TIMING = {
  duration: 220,
  easing: "cubic-bezier(0.22, 1, 0.36, 1)",
} as const;

/**
 * Renders numeric dossier readouts (plain numbers, `36 / 36`, `85%`, `Lv. 60`, `36★`)
 * with crisp 220ms NumberFlow transitions while falling back cleanly for arbitrary strings.
 */
export function DossierMetricValue({
  value,
  animated,
  mutedDenominator = false,
  className,
}: {
  value: string | number;
  animated?: boolean;
  mutedDenominator?: boolean;
  className?: string;
}) {
  const { enableAnimations } = useVisualPrefs();
  const shouldAnimate = animated ?? enableAnimations;

  if (typeof value === "number" && Number.isFinite(value)) {
    return (
      <NumberFlow
        value={value}
        animated={shouldAnimate}
        spinTiming={FAST_NUMBER_SPIN_TIMING}
        className={className}
      />
    );
  }

  const raw = String(value).trim();

  // Pure integer/decimal with optional commas, optional leading prefix ("Lv. ", "AR ", "F", "+") and trailing suffix ("%", "★", "d", " pts")
  const singleMatch = raw.match(
    /^([+~]|Lv\.\s*|AR\s*|TL\s*|IK\s*|F)?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(\s*(?:%|★|d|h|m|pts|pulls?|floors?|zones?))?$/i
  );
  if (singleMatch) {
    const [, prefix, numStr, suffix] = singleMatch;
    const parsed = Number(numStr.replace(/,/g, ""));
    if (Number.isFinite(parsed)) {
      const decimals = numStr.includes(".") ? numStr.split(".")[1].length : 0;
      return (
        <NumberFlow
          value={parsed}
          prefix={prefix || undefined}
          suffix={suffix || undefined}
          format={
            decimals > 0
              ? { minimumFractionDigits: decimals, maximumFractionDigits: decimals }
              : undefined
          }
          animated={shouldAnimate}
          spinTiming={FAST_NUMBER_SPIN_TIMING}
          className={className}
        />
      );
    }
  }

  // Fractional progress like "36 / 36", "12/12", "Lv. 45/60", "9 / 9 ★", "36 / 36 stars"
  const ratioMatch = raw.match(
    /^(Lv\.\s*|AR\s*|TL\s*|IK\s*)?(\d{1,3}(?:,\d{3})+|\d+)\s*\/\s*(\d{1,3}(?:,\d{3})+|\d+)(\s*[^\d\s].*)?$/i
  );
  if (ratioMatch) {
    const [, prefix, leftStr, rightStr, tail] = ratioMatch;
    const left = Number(leftStr.replace(/,/g, ""));
    const right = Number(rightStr.replace(/,/g, ""));
    if (Number.isFinite(left) && Number.isFinite(right)) {
      return (
        <span className={cn("inline-flex items-baseline", className)}>
          <NumberFlowGroup>
            <NumberFlow
              value={left}
              prefix={prefix || undefined}
              animated={shouldAnimate}
              spinTiming={FAST_NUMBER_SPIN_TIMING}
            />
            <span
              className={cn(
                "font-normal",
                mutedDenominator
                  ? "ml-1 mr-0.5 text-[0.62em] text-[var(--text-subtle)]"
                  : "mx-[0.14em] opacity-55"
              )}
            >
              /
            </span>
            <NumberFlow
              value={right}
              suffix={tail || undefined}
              animated={shouldAnimate}
              spinTiming={FAST_NUMBER_SPIN_TIMING}
              className={
                mutedDenominator
                  ? "text-[0.65em] font-medium text-[var(--text-muted)]"
                  : undefined
              }
            />
          </NumberFlowGroup>
        </span>
      );
    }
  }

  return <span className={className}>{raw}</span>;
}

/**
 * Conditional ordered-dither overlay that cleanly unmounts when `showDitherTextures`
 * (or `lowPerformanceMode`) is disabled in Settings.
 */
export function ProfileDitherOverlay({
  className,
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  const { showDitherTextures } = useVisualPrefs();
  if (!showDitherTextures) return null;
  return (
    <div
      aria-hidden="true"
      className={cn("chrome-dither pointer-events-none absolute", className)}
      style={style}
    />
  );
}

const ASCII_HALFTONE_PRESETS = {
  corner: ["·  :  ░  ▒", "   ·  ∷  ∘"],
  rail: ["· : ░ ▒ ░ : ·"],
  cosmos: ["⠂ ⠄ ⠐ ⠁ · ░ ▒", "  · ∘ ∴ ∷ : ░"],
} as const;

/**
 * Whisper-quiet monochrome ASCII / Braille halftone ornament for card negative space.
 * Automatically unmounts when `showDitherTextures` is disabled in Settings.
 */
export function AsciiHalftoneAccent({
  variant = "corner",
  className,
}: {
  variant?: keyof typeof ASCII_HALFTONE_PRESETS;
  className?: string;
}) {
  const { showDitherTextures } = useVisualPrefs();
  if (!showDitherTextures) return null;
  const lines = ASCII_HALFTONE_PRESETS[variant];
  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none select-none font-mono text-[9px] leading-[1.35] tracking-[0.16em] text-white/[0.13]",
        className
      )}
    >
      {lines.map((line, i) => (
        <div key={i} className="whitespace-pre">
          {line}
        </div>
      ))}
    </div>
  );
}

/* ===========================
   PALETTES (DUAL DARK + LIGHT)
=========================== */

export interface AccentPalette {
  cssVar: string;
  bright: string;
  label: string;
}

/**
 * Cohesive selected-card treatment that sits cleanly on the card's outer border
 * (never occluded by full-bleed portraits or clashing with top status bars).
 */
export function getSelectedCardStyle(
  accentColor: string,
  options?: {
    elevateBackground?: boolean;
    topTint?: boolean;
    subtle?: boolean;
  }
): CSSProperties {
  const elevateBg = options?.elevateBackground !== false;
  const subtle = Boolean(options?.subtle);
  const style: CSSProperties = {
    borderColor: subtle
      ? `color-mix(in srgb, ${accentColor} 64%, transparent)`
      : `color-mix(in srgb, ${accentColor} 78%, transparent)`,
    boxShadow: subtle
      ? `0 0 0 1px color-mix(in srgb, ${accentColor} 28%, transparent), 0 4px 14px -8px color-mix(in srgb, ${accentColor} 24%, transparent)`
      : `0 0 0 1px color-mix(in srgb, ${accentColor} 32%, transparent), 0 8px 20px -10px color-mix(in srgb, ${accentColor} 28%, transparent)`,
  };
  if (elevateBg) {
    style.backgroundColor = "var(--bg-elevated)";
  }
  if (options?.topTint) {
    style.backgroundImage = `linear-gradient(to bottom, color-mix(in srgb, ${accentColor} 8%, transparent), transparent 46%)`;
  }
  return style;
}

/**
 * Wires per-card `--card-accent` for tactile CSS hover states on clickable
 * `.surface-card` buttons, and layers `getSelectedCardStyle` when selected.
 */
export function getInteractiveCardStyle(
  accentColor: string,
  isSelected: boolean,
  options?: {
    elevateBackground?: boolean;
    topTint?: boolean;
    subtle?: boolean;
  }
): CSSProperties {
  const base = {
    "--card-accent": accentColor,
  } as CSSProperties;
  if (!isSelected) return base;
  return {
    ...base,
    ...getSelectedCardStyle(accentColor, options),
  };
}

export function getDistinctSubtitle(
  title?: string | null,
  subtitle?: string | null
): string | null {
  const s = (subtitle ?? "").trim();
  if (!s) return null;
  const t = (title ?? "").trim();
  if (t && s.toLowerCase() === t.toLowerCase()) return null;
  return s;
}

export function getGenshinElementPalette(el: string): AccentPalette {
  const k = el.trim().toLowerCase();
  if (k.includes("pyro")) return { cssVar: "var(--gi-pyro)", bright: "#d67d6b", label: "Pyro" };
  if (k.includes("hydro")) return { cssVar: "var(--gi-hydro)", bright: "#6fa6d6", label: "Hydro" };
  if (k.includes("anemo")) return { cssVar: "var(--gi-anemo)", bright: "#74bfa9", label: "Anemo" };
  if (k.includes("electro")) return { cssVar: "var(--gi-electro)", bright: "#ab8fd6", label: "Electro" };
  if (k.includes("dendro")) return { cssVar: "var(--gi-dendro)", bright: "#93bf72", label: "Dendro" };
  if (k.includes("cryo")) return { cssVar: "var(--gi-cryo)", bright: "#8fc4d4", label: "Cryo" };
  return { cssVar: "var(--gi-geo)", bright: "#d6b46a", label: el || "Geo" };
}

export function getHsrCombatTypePalette(el: string): AccentPalette {
  const k = el.trim().toLowerCase();
  if (k.includes("fire")) return { cssVar: "var(--hsr-fire)", bright: "#d67d6b", label: "Fire" };
  if (k.includes("ice")) return { cssVar: "var(--hsr-ice)", bright: "#7eb5d6", label: "Ice" };
  if (k.includes("lightning") || k.includes("thunder")) {
    return { cssVar: "var(--hsr-lightning)", bright: "#ab8fd6", label: "Lightning" };
  }
  if (k.includes("wind")) return { cssVar: "var(--hsr-wind)", bright: "#74bfa9", label: "Wind" };
  if (k.includes("quantum")) return { cssVar: "var(--hsr-quantum)", bright: "#818cd6", label: "Quantum" };
  if (k.includes("imaginary")) return { cssVar: "var(--hsr-imaginary)", bright: "#d6be6a", label: "Imaginary" };
  return { cssVar: "var(--hsr-physical)", bright: "#b8b2a8", label: el || "Physical" };
}

export function getZzzAttributePalette(el: string): AccentPalette {
  const k = el.trim().toLowerCase();
  // Unique Void Hunter / special ZZZ attributes get their own distinct signature colors
  if (k.includes("frost")) return { cssVar: "var(--zzz-frost)", bright: "#8be6f8", label: "Frost" };
  if (k.includes("auric")) return { cssVar: "var(--zzz-auric)", bright: "#e8b858", label: "Auric Ink" };
  if (k.includes("honed")) return { cssVar: "var(--zzz-honed)", bright: "#c6d5e6", label: "Honed Edge" };
  if (k.includes("lumi") || k.includes("lumen")) return { cssVar: "var(--zzz-lumiflux)", bright: "#f08cc4", label: "Lumiflux" };
  if (k.includes("genesis") || k.includes("flare")) return { cssVar: "var(--zzz-genesis)", bright: "#ff7a45", label: "Genesis Flare" };
  // Standard ZZZ core attributes
  if (k.includes("fire")) return { cssVar: "var(--zzz-fire)", bright: "#d97c66", label: "Fire" };
  if (k.includes("ice")) return { cssVar: "var(--zzz-ice)", bright: "#78bfd4", label: "Ice" };
  if (k.includes("wind")) return { cssVar: "var(--zzz-wind)", bright: "#6ad1b3", label: "Wind" };
  if (k.includes("electric")) return { cssVar: "var(--zzz-electric)", bright: "#75a3d9", label: "Electric" };
  if (k.includes("ether")) return { cssVar: "var(--zzz-ether)", bright: "#bf82c7", label: "Ether" };
  return { cssVar: "var(--zzz-physical)", bright: "#cfc482", label: el || "Physical" };
}

export function getArknightsRarityPalette(rarity: number): AccentPalette {
  if (rarity >= 6) return { cssVar: "var(--ak-6star)", bright: "#d69b62", label: "6★" };
  if (rarity === 5) return { cssVar: "var(--ak-5star)", bright: "#d6b46a", label: "5★" };
  return { cssVar: "var(--ak-4star)", bright: "#8a9ec7", label: `${rarity}★` };
}

export function getNikkeManufacturerPalette(m: string): AccentPalette {
  const k = m.trim().toLowerCase();
  if (k.includes("elys")) return { cssVar: "var(--nikke-elysion)", bright: "#7e97b8", label: "Elysion" };
  if (k.includes("miss")) return { cssVar: "var(--nikke-missilis)", bright: "#d6b46a", label: "Missilis" };
  if (k.includes("tetr")) return { cssVar: "var(--nikke-tetra)", bright: "#cf889f", label: "Tetra" };
  if (k.includes("pilg")) return { cssVar: "var(--nikke-pilgrim)", bright: "#b496d6", label: "Pilgrim" };
  if (k.includes("abno")) return { cssVar: "var(--nikke-abnormal)", bright: "#7fb5a6", label: "Abnormal" };
  return { cssVar: "var(--nikke-accent)", bright: "#e07589", label: m || "Ark" };
}

export type EndgameCountdownTier = "calm" | "soon" | "imminent" | "critical";

export function formatEndgameCountdown(endUnix: number): {
  label: string;
  urgent: boolean;
  tier: EndgameCountdownTier;
  secondsLeft: number;
} {
  if (!endUnix || endUnix <= 0) {
    return { label: "Active cycle", urgent: false, tier: "calm", secondsLeft: -1 };
  }
  const diff = Math.max(0, endUnix - Math.floor(Date.now() / 1000));
  if (diff <= 0) {
    return { label: "Resetting", urgent: true, tier: "critical", secondsLeft: 0 };
  }
  const days = Math.floor(diff / 86400);
  const hrs = Math.floor((diff % 86400) / 3600);
  const mins = Math.floor((diff % 3600) / 60);
  const tier: EndgameCountdownTier =
    diff <= 12 * 3600
      ? "critical"
      : diff <= 48 * 3600
      ? "imminent"
      : diff <= 72 * 3600
      ? "soon"
      : "calm";
  const urgent = tier !== "calm";
  if (days > 0) {
    return { label: `Resets in ${days}d ${hrs}h`, urgent, tier, secondsLeft: diff };
  }
  if (hrs > 0) {
    return { label: `Resets in ${hrs}h ${mins}m`, urgent: true, tier, secondsLeft: diff };
  }
  return { label: `Resets in ${Math.max(1, mins)}m`, urgent: true, tier, secondsLeft: diff };
}

function CountdownLabelFlow({
  label,
  animated,
}: {
  label: string;
  animated: boolean;
}) {
  // Matches "Resets in 12d 4h", "Resets in 5h 20m", "Resets in 42m", "Ends in 3d 6h"
  const dh = label.match(/^(.*?)(\d+)d\s+(\d+)h(.*)$/i);
  if (dh) {
    return (
      <NumberFlowGroup>
        {dh[1] && <span>{dh[1]}</span>}
        <NumberFlow
          value={Number(dh[2])}
          suffix="d"
          animated={animated}
          spinTiming={FAST_NUMBER_SPIN_TIMING}
        />
        <span> </span>
        <NumberFlow
          value={Number(dh[3])}
          suffix="h"
          animated={animated}
          spinTiming={FAST_NUMBER_SPIN_TIMING}
        />
        {dh[4] && <span>{dh[4]}</span>}
      </NumberFlowGroup>
    );
  }
  const hm = label.match(/^(.*?)(\d+)h\s+(\d+)m(.*)$/i);
  if (hm) {
    return (
      <NumberFlowGroup>
        {hm[1] && <span>{hm[1]}</span>}
        <NumberFlow
          value={Number(hm[2])}
          suffix="h"
          animated={animated}
          spinTiming={FAST_NUMBER_SPIN_TIMING}
        />
        <span> </span>
        <NumberFlow
          value={Number(hm[3])}
          suffix="m"
          animated={animated}
          spinTiming={FAST_NUMBER_SPIN_TIMING}
        />
        {hm[4] && <span>{hm[4]}</span>}
      </NumberFlowGroup>
    );
  }
  const mOnly = label.match(/^(.*?)(\d+)m(.*)$/i);
  if (mOnly) {
    return (
      <NumberFlowGroup>
        {mOnly[1] && <span>{mOnly[1]}</span>}
        <NumberFlow
          value={Number(mOnly[2])}
          suffix="m"
          animated={animated}
          spinTiming={FAST_NUMBER_SPIN_TIMING}
        />
        {mOnly[3] && <span>{mOnly[3]}</span>}
      </NumberFlowGroup>
    );
  }
  return <span>{label}</span>;
}

export function EndgameResetPill({
  label,
  tier,
  cleared = false,
  expanded = false,
}: {
  label: string;
  tier: EndgameCountdownTier;
  cleared?: boolean;
  expanded?: boolean;
}) {
  const { enableAnimations } = useVisualPrefs();

  if (tier === "critical") {
    const toneColor = cleared ? "var(--tone-warning)" : "var(--tone-error)";
    return (
      <span
        className="tabular-nums-ui inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium leading-snug"
        style={{ color: toneColor }}
      >
        <span
          aria-hidden="true"
          className={cn(
            "h-1.5 w-1.5 shrink-0 rounded-full",
            enableAnimations && "animate-pulse"
          )}
          style={{ backgroundColor: toneColor }}
        />
        <CountdownLabelFlow label={label} animated={enableAnimations} />
      </span>
    );
  }

  if (tier === "imminent" || (tier === "soon" && !cleared)) {
    return (
      <span
        className="tabular-nums-ui inline-flex shrink-0 items-center gap-1 text-[11px] font-medium leading-snug text-[var(--tone-warning)]"
      >
        <Clock aria-hidden="true" className="h-3 w-3 shrink-0 opacity-80" />
        <CountdownLabelFlow label={label} animated={enableAnimations} />
      </span>
    );
  }

  return (
    <span
      className={cn(
        "tabular-nums-ui inline-flex shrink-0 items-center gap-1 text-[11px] font-normal leading-snug",
        expanded ? "text-[var(--text-secondary)]" : "text-[var(--text-muted)]"
      )}
    >
      <CountdownLabelFlow label={label} animated={enableAnimations} />
    </span>
  );
}

export async function openProfileExternal(url: string) {
  if (!url) return;
  try {
    if (isTauriEnv()) {
      await openUrl(url);
      return;
    }
  } catch {
    // fallback below
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

/* ===========================
   PROFILE NAVIGATION TABS & DIRECTIONAL TRANSITION
=========================== */

export interface ProfileTabOption<T extends string = string> {
  id: T;
  label: string;
  count?: number | string;
  badge?: string;
  icon?: ReactNode;
}

export interface ProfileTabsProps<T extends string = string> {
  value: T;
  options: readonly ProfileTabOption<T>[];
  onChange: (next: T) => void;
  accentColor?: string;
  rightSlot?: ReactNode;
  className?: string;
}

/**
 * Unified spring-gliding editorial underline sub-navigation bar
 * (`Summary | Characters | World & TCG`) — visually distinct from the top
 * game-level segmented pills, with a smooth Framer Motion gliding underline.
 */
export function ProfileTabs<T extends string = string>({
  value,
  options,
  onChange,
  accentColor = "var(--text-primary)",
  rightSlot,
  className,
}: ProfileTabsProps<T>) {
  const reducedMotion = useReducedMotion();
  const { enableAnimations } = useVisualPrefs();
  const disableMotion = Boolean(reducedMotion || !enableAnimations);
  const tablistRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const hasMountedIndicatorRef = useRef(false);
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null);

  const measureIndicator = useCallback(() => {
    const btn = tabRefs.current[value];
    if (!btn) return;
    const inset = 6;
    const left = btn.offsetLeft + inset;
    const width = Math.max(0, btn.offsetWidth - inset * 2);
    setIndicator((prev) =>
      prev && prev.left === left && prev.width === width ? prev : { left, width }
    );
  }, [value]);

  useLayoutEffect(() => {
    measureIndicator();
    if (!hasMountedIndicatorRef.current) {
      hasMountedIndicatorRef.current = true;
    }
  }, [measureIndicator, options]);

  useEffect(() => {
    const el = tablistRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measureIndicator());
    ro.observe(el);
    return () => ro.disconnect();
  }, [measureIndicator]);

  if (options.length === 0) return null;

  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07]",
        className
      )}
    >
      <div
        ref={tablistRef}
        role="tablist"
        className="relative flex max-w-full items-center gap-1 overflow-x-auto no-scrollbar select-none"
      >
        {options.map((opt) => {
          const active = opt.id === value;
          return (
            <button
              key={opt.id}
              ref={(node) => {
                tabRefs.current[opt.id] = node;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(opt.id)}
              className={cn(
                "relative inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-[12.5px] font-medium transition-colors duration-150",
                active
                  ? "text-[var(--text-primary)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              )}
            >
              {opt.icon && (
                <span className="inline-flex shrink-0 items-center opacity-80">
                  {opt.icon}
                </span>
              )}
              <span>{opt.label}</span>
              {opt.count !== undefined && (
                <span
                  className={cn(
                    "tabular-nums-ui text-[11px] font-normal transition-colors",
                    active
                      ? "text-[var(--text-secondary)]"
                      : "text-[var(--text-subtle)]"
                  )}
                >
                  ({opt.count})
                </span>
              )}
              {opt.badge && (
                <span
                  className={cn(
                    "text-[10.5px] font-medium leading-none",
                    active
                      ? "text-[var(--tone-warning)]"
                      : "text-[var(--tone-warning)]/80"
                  )}
                >
                  · {opt.badge}
                </span>
              )}
            </button>
          );
        })}

        {/* Strictly local X-axis underline: immune to scrollTop clamping when switching between tall and short tabs */}
        {indicator && (
          <motion.span
            aria-hidden="true"
            initial={false}
            animate={{ x: indicator.left, width: indicator.width }}
            transition={
              disableMotion || !hasMountedIndicatorRef.current
                ? instantTransition
                : pillSpring
            }
            style={{ backgroundColor: accentColor }}
            className="pointer-events-none absolute bottom-0 left-0 h-[2px] rounded-full"
          />
        )}
      </div>

      {rightSlot && (
        <div className="flex items-center gap-2 pb-1.5 shrink-0">{rightSlot}</div>
      )}
    </div>
  );
}

export type TabDirection = "left" | "right" | "fade";

export function useTabDirection<T extends string>(
  activeTab: T,
  order: readonly T[]
): TabDirection {
  const prevRef = useRef<T>(activeTab);
  const dirRef = useRef<TabDirection>("fade");

  if (prevRef.current !== activeTab) {
    const prevIdx = order.indexOf(prevRef.current);
    const nextIdx = order.indexOf(activeTab);
    if (prevIdx >= 0 && nextIdx >= 0 && prevIdx !== nextIdx) {
      dirRef.current = nextIdx > prevIdx ? "right" : "left";
    } else {
      dirRef.current = "fade";
    }
    prevRef.current = activeTab;
  }

  return dirRef.current;
}

export function ProfileTabPanel({
  tabKey,
  direction = "fade",
  className,
  children,
}: {
  tabKey: string;
  direction?: TabDirection;
  className?: string;
  children: ReactNode;
}) {
  const reducedMotion = useReducedMotion();
  const { enableAnimations } = useVisualPrefs();
  const disableMotion = Boolean(reducedMotion || !enableAnimations);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const prevTabRef = useRef<string>(tabKey);
  const lastHeightRef = useRef<number>(0);
  const lastScrollTopRef = useRef<number>(0);

  // Track current tab's natural height + scroller scrollTop BEFORE a shorter tab commits and clamps it
  useEffect(() => {
    const el = contentRef.current;
    const wrapper = wrapperRef.current;
    let scroller: HTMLElement | null = wrapper?.parentElement ?? null;
    while (scroller) {
      const ov = window.getComputedStyle(scroller).overflowY;
      if (ov === "auto" || ov === "scroll") break;
      scroller = scroller.parentElement;
    }
    const onScroll = () => {
      if (scroller) lastScrollTopRef.current = scroller.scrollTop;
    };
    if (scroller) {
      lastScrollTopRef.current = scroller.scrollTop;
      scroller.addEventListener("scroll", onScroll, { passive: true });
    }
    let ro: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        if (el.offsetHeight > 0) {
          lastHeightRef.current = el.offsetHeight;
        }
      });
      ro.observe(el);
    }
    return () => {
      scroller?.removeEventListener("scroll", onScroll);
      ro?.disconnect();
    };
  }, [tabKey]);

  // Prevent hard 1-frame scrollTop snap when switching from a tall scrolled tab to a shorter tab
  useLayoutEffect(() => {
    const prevTab = prevTabRef.current;
    prevTabRef.current = tabKey;
    const wrapper = wrapperRef.current;
    const content = contentRef.current;
    if (!wrapper || !content || prevTab === tabKey) {
      if (content) lastHeightRef.current = content.offsetHeight;
      return;
    }

    if (disableMotion) {
      wrapper.style.minHeight = "";
      lastHeightRef.current = content.offsetHeight;
      return;
    }

    // Find nearest scrollable ancestor
    let scroller: HTMLElement | null = wrapper.parentElement;
    while (scroller) {
      const ov = window.getComputedStyle(scroller).overflowY;
      if (ov === "auto" || ov === "scroll") break;
      scroller = scroller.parentElement;
    }
    const startScrollTop = Math.max(scroller?.scrollTop ?? 0, lastScrollTopRef.current);
    if (!scroller || startScrollTop <= 2) {
      wrapper.style.minHeight = "";
      lastHeightRef.current = content.offsetHeight;
      return;
    }

    const prevHeight = lastHeightRef.current;
    const nextHeight = content.offsetHeight;

    // Only intervene if the new tab is shorter and would force the browser to clamp scrollTop
    wrapper.style.minHeight = "";
    const naturalMaxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    if (naturalMaxScroll >= startScrollTop - 2 || prevHeight <= nextHeight) {
      lastHeightRef.current = nextHeight;
      return;
    }

    // Synchronously restore pre-commit height & scrollTop BEFORE browser paints Frame 0
    const deficit = startScrollTop - naturalMaxScroll;
    const holdMinHeight = Math.max(prevHeight, nextHeight + deficit + 4);
    wrapper.style.minHeight = `${holdMinHeight}px`;
    scroller.scrollTop = startScrollTop;

    let cancelled = false;
    let rafId = 0;
    const duration = 280;
    const startTime = performance.now();

    const releaseImmediately = () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      wrapper.style.minHeight = "";
    };

    scroller.addEventListener("wheel", releaseImmediately, { passive: true });
    scroller.addEventListener("pointerdown", releaseImmediately, { passive: true });

    const step = (now: number) => {
      if (cancelled || !scroller) return;
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const curScroll = startScrollTop + (naturalMaxScroll - startScrollTop) * eased;
      const curMinH = holdMinHeight + (nextHeight - holdMinHeight) * eased;
      wrapper.style.minHeight = t < 1 ? `${Math.max(nextHeight, Math.ceil(curMinH))}px` : "";
      scroller.scrollTop = curScroll;

      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        scroller.removeEventListener("wheel", releaseImmediately);
        scroller.removeEventListener("pointerdown", releaseImmediately);
        lastHeightRef.current = content.offsetHeight;
      }
    };

    rafId = window.requestAnimationFrame(step);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      wrapper.style.minHeight = "";
      scroller?.removeEventListener("wheel", releaseImmediately);
      scroller?.removeEventListener("pointerdown", releaseImmediately);
    };
  }, [tabKey, disableMotion]);

  const initialX = disableMotion
    ? 0
    : direction === "right"
    ? 10
    : direction === "left"
    ? -10
    : 0;

  return (
    <div ref={wrapperRef}>
      <motion.div
        ref={contentRef}
        key={tabKey}
        initial={disableMotion ? false : { opacity: 0, x: initialX }}
        animate={{ opacity: 1, x: 0 }}
        transition={
          disableMotion
            ? instantTransition
            : { duration: 0.2, ease: gentleEase }
        }
        className={className}
      >
        {children}
      </motion.div>
    </div>
  );
}

/* ===========================
   RESILIENT FACE-SAFE PORTRAIT
=========================== */

export const PortraitFrame = memo(function PortraitFrame({
  src,
  fallbackSrc,
  alt,
  fallbackText,
  variant = "bust",
  shape = "rounded",
  isCroppedFace = false,
  focalPosition,
  scrim,
  accentColor,
  hoverScale = false,
  className,
}: {
  src?: string | null;
  fallbackSrc?: string | null;
  alt: string;
  fallbackText?: string;
  variant?: "avatar" | "bust" | "splash";
  shape?: "rounded" | "circle";
  isCroppedFace?: boolean;
  focalPosition?: string;
  scrim?: boolean;
  accentColor?: string;
  hoverScale?: boolean;
  className?: string;
}) {
  const { enableAnimations } = useVisualPrefs();
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [failedFallback, setFailedFallback] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const allowHoverScale = hoverScale && enableAnimations;
  const usingFallback = Boolean((!src || failedSrc === src) && fallbackSrc && failedFallback !== fallbackSrc);
  const activeSrc =
    src && failedSrc !== src
      ? src
      : fallbackSrc && failedFallback !== fallbackSrc
      ? fallbackSrc
      : null;
  const showImg = Boolean(activeSrc);
  const isLoaded = activeSrc !== null && loadedSrc === activeSrc;

  useLayoutEffect(() => {
    const el = imgRef.current;
    if (el && activeSrc && el.complete && el.naturalWidth > 0) {
      setLoadedSrc(activeSrc);
    }
  }, [activeSrc]);

  const handleImgError = () => {
    if (activeSrc === src) {
      setFailedSrc(src ?? null);
    } else if (activeSrc === fallbackSrc) {
      setFailedFallback(fallbackSrc ?? null);
    }
  };
  const initials = (fallbackText || alt || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");

  if (variant === "splash") {
    return (
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none relative overflow-hidden bg-transparent",
          className
        )}
        style={{
          maskImage:
            "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 20%, black 46%)",
          WebkitMaskImage:
            "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 20%, black 46%)",
        }}
      >
        {showImg && (
          <img
            ref={imgRef}
            src={activeSrc!}
            alt={alt}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => setLoadedSrc(activeSrc)}
            onError={handleImgError}
            style={focalPosition ? { objectPosition: focalPosition } : undefined}
            className={cn(
              "h-full w-full object-cover img-fade-in",
              !focalPosition ? (usingFallback ? "object-center" : "object-[50%_22%]") : "",
              isLoaded ? "opacity-100" : "opacity-0",
              allowHoverScale ? "portrait-hover-scale" : ""
            )}
          />
        )}
      </div>
    );
  }

  const showScrim = scrim ?? variant === "bust";
  const isPhotoFrame = variant === "bust";

  return (
    <div
      className={cn(
        "relative overflow-hidden",
        isPhotoFrame ? "bg-[var(--bg-canvas)]" : "bg-[var(--bg-elevated)]",
        variant === "avatar"
          ? shape === "circle"
            ? "rounded-full ring-1 ring-[var(--border-hairline)]"
            : "rounded-xl border border-[var(--border-hairline)]"
          : "",
        className
      )}
    >
      {showImg ? (
        <img
          ref={imgRef}
          src={activeSrc!}
          alt={alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setLoadedSrc(activeSrc)}
          onError={handleImgError}
          style={focalPosition ? { objectPosition: focalPosition } : undefined}
          className={cn(
            "h-full w-full object-cover img-fade-in",
            !focalPosition
              ? isCroppedFace && !usingFallback
                ? "object-center"
                : "object-[50%_18%]"
              : "",
            isLoaded ? "opacity-100" : "opacity-0",
            allowHoverScale ? "portrait-hover-scale" : ""
          )}
        />
      ) : (
        <div
          className="flex h-full w-full items-center justify-center text-[13px] font-semibold tracking-tight"
          style={{
            color: accentColor ?? "var(--text-subtle)",
            background: isPhotoFrame
              ? accentColor
                ? `radial-gradient(circle at 50% 40%, color-mix(in srgb, ${accentColor} 18%, transparent), var(--bg-canvas) 72%)`
                : "var(--bg-canvas)"
              : accentColor
              ? `radial-gradient(circle at 50% 40%, color-mix(in srgb, ${accentColor} 14%, transparent), var(--bg-elevated) 75%)`
              : "var(--bg-elevated)",
          }}
        >
          {initials}
        </div>
      )}
      {showScrim && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[var(--bg-canvas)]/95 via-[var(--bg-canvas)]/45 to-transparent"
        />
      )}
    </div>
  );
});

export function SafeIcon({
  src,
  alt,
  fallbackText,
  fit = "contain",
  surface = "default",
  className,
}: {
  src?: string | null;
  alt: string;
  fallbackText?: string;
  fit?: "contain" | "cover";
  surface?: "default" | "dark-glyph";
  className?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImg = Boolean(src) && failedSrc !== src;
  const monogram = (fallbackText || alt || "?")
    .trim()
    .slice(0, 2)
    .toUpperCase();

  if (!showImg) {
    return (
      <span
        aria-label={alt || undefined}
        className={cn(
          "inline-flex items-center justify-center rounded-md bg-[var(--bg-icon-well)] text-[10px] font-medium text-[var(--text-subtle)] select-none",
          className
        )}
      >
        {monogram}
      </span>
    );
  }

  return (
    <img
      src={src!}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(src ?? null)}
      className={cn(
        fit === "cover" ? "object-cover" : "object-contain",
        surface === "dark-glyph" ? "bg-[var(--bg-glyph-well)] p-0.5" : "",
        className
      )}
    />
  );
}

/* ===========================
   DOSSIER HEADER & STAT STRIP
=========================== */

export const CORNER_DITHER_TR_MASK =
  "radial-gradient(ellipse 86% 82% at 100% 0%, black 0%, rgba(0, 0, 0, 0.48) 44%, transparent 78%)";
export const CORNER_DITHER_BR_MASK =
  "radial-gradient(ellipse 86% 86% at 100% 100%, black 0%, rgba(0, 0, 0, 0.46) 44%, transparent 78%)";
const EMPTY_AURA_DITHER_MASK =
  "radial-gradient(ellipse 88% 84% at 50% 50%, rgba(0, 0, 0, 0.36) 0%, rgba(0, 0, 0, 0.92) 56%, transparent 100%)";
const PROFILE_EMPTY_BANNER_MASK =
  "radial-gradient(ellipse 78% 110% at 86% 24%, black 0%, rgba(0, 0, 0, 0.54) 44%, transparent 82%)";

export function hashProfileDitherOffset(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const x = (h >>> 0) % 240;
  const y = (((h >>> 8) ^ (h >>> 16)) >>> 0) % 240;
  return `${x}px ${y}px`;
}

/* ===========================
   PROGRESSION PIPS (CONSTELLATION / EIDOLON / MINDSCAPE / POTENTIAL)
=========================== */

export function ProgressionPips({
  count,
  max = 6,
  shape = "diamond",
  color,
  label,
  onPhoto = false,
  compact = false,
}: {
  count: number;
  max?: number;
  shape?: "diamond" | "ring" | "film" | "bar";
  color: string;
  label?: string;
  onPhoto?: boolean;
  compact?: boolean;
}) {
  const clamped = Math.max(0, Math.min(max, count));
  return (
    <span className={cn("inline-flex items-center", compact ? "gap-1" : "gap-1.5")}>
      <span className={cn("inline-flex items-center", compact ? "gap-0.5" : "gap-1")}>
        {Array.from({ length: max }).map((_, idx) => {
          const lit = idx < clamped;
          const inactiveBorder = onPhoto
            ? "1px solid rgba(238, 244, 251, 0.32)"
            : "1px solid var(--border-strong)";

          if (shape === "film") {
            return (
              <span
                key={idx}
                aria-hidden="true"
                className={cn(
                  "inline-block rounded-[1px]",
                  compact ? "h-[4px] w-[7px]" : "h-[5px] w-[9px]"
                )}
                style={
                  lit
                    ? { backgroundColor: color }
                    : { backgroundColor: onPhoto ? "rgba(238,244,251,0.18)" : "var(--bg-hover)" }
                }
              />
            );
          }
          if (shape === "bar") {
            return (
              <span
                key={idx}
                aria-hidden="true"
                className={cn(
                  "inline-block rounded-[1px]",
                  compact ? "h-[7px] w-[3px]" : "h-[9px] w-[3.5px]"
                )}
                style={
                  lit
                    ? { backgroundColor: color }
                    : { backgroundColor: onPhoto ? "rgba(238,244,251,0.2)" : "var(--bg-hover)" }
                }
              />
            );
          }
          if (shape === "ring") {
            return (
              <span
                key={idx}
                aria-hidden="true"
                className={cn(
                  "inline-block rounded-full",
                  compact ? "h-[5.5px] w-[5.5px]" : "h-[6.5px] w-[6.5px]"
                )}
                style={
                  lit
                    ? {
                        backgroundColor: color,
                        boxShadow: onPhoto
                          ? `0 0 6px color-mix(in srgb, ${color} 50%, transparent)`
                          : undefined,
                      }
                    : { border: inactiveBorder }
                }
              />
            );
          }
          return (
            <span
              key={idx}
              aria-hidden="true"
              className={cn(
                "inline-block rotate-45 rounded-[1px]",
                compact ? "h-[5px] w-[5px]" : "h-[6px] w-[6px]"
              )}
              style={
                lit
                  ? {
                      backgroundColor: color,
                      boxShadow: onPhoto
                        ? `0 0 6px color-mix(in srgb, ${color} 50%, transparent)`
                        : undefined,
                    }
                  : { border: inactiveBorder }
              }
            />
          );
        })}
      </span>
      {label && (
        <span
          className={cn(
            "tabular-nums-ui font-semibold leading-none",
            compact ? "text-[10px]" : "text-[11px]"
          )}
          style={{ color }}
        >
          {label}
        </span>
      )}
    </span>
  );
}

/* ===========================
   EXPANDABLE INSPECTOR DRAWER
=========================== */

/**
 * Smoothly glides the nearest scrollable ancestor so `el` is framed cleanly at `topOffset` px
 * below the container's top edge. Runs in lockstep with height-reveal animations so there is
 * zero initial snap and zero post-animation pause, and cancels immediately if the user scrolls.
 */
function smoothPanElementIntoView(
  el: HTMLElement,
  opts: { topOffset: number; bottomThreshold: number; reduceMotion: boolean }
): () => void {
  let scroller: HTMLElement | null = el.parentElement;
  while (scroller) {
    const overflowY = window.getComputedStyle(scroller).overflowY;
    if (
      (overflowY === "auto" || overflowY === "scroll") &&
      scroller.scrollHeight > scroller.clientHeight - 1
    ) {
      break;
    }
    scroller = scroller.parentElement;
  }

  const measureGoal = () => {
    const rect = el.getBoundingClientRect();
    const projectedHeight = Math.max(rect.height, el.scrollHeight);
    if (scroller) {
      const cRect = scroller.getBoundingClientRect();
      const topRelative = rect.top - cRect.top;
      const bottomRelative = topRelative + projectedHeight;
      const needsPan =
        topRelative < 12 ||
        topRelative > cRect.height - opts.bottomThreshold ||
        bottomRelative > cRect.height + 24;
      return {
        needsPan,
        target: Math.max(0, scroller.scrollTop + topRelative - opts.topOffset),
      };
    }
    const projectedBottom = rect.top + projectedHeight;
    const needsPan =
      rect.top < 56 ||
      rect.top > window.innerHeight - opts.bottomThreshold ||
      projectedBottom > window.innerHeight + 24;
    return {
      needsPan,
      target: Math.max(0, window.scrollY + rect.top - 56),
    };
  };

  if (opts.reduceMotion) {
    const raf = window.requestAnimationFrame(() => {
      const { needsPan, target } = measureGoal();
      if (!needsPan) return;
      if (scroller) scroller.scrollTop = target;
      else window.scrollTo(0, target);
    });
    return () => window.cancelAnimationFrame(raf);
  }

  let cancelled = false;
  let rafId = 0;
  const duration = 320;
  const startTime = performance.now();
  const startTop = scroller ? scroller.scrollTop : window.scrollY;
  let goalTop: number | null = null;

  const cancelOnUserInput = () => {
    cancelled = true;
    window.cancelAnimationFrame(rafId);
  };
  const listenerTarget: EventTarget = scroller ?? window;
  listenerTarget.addEventListener("wheel", cancelOnUserInput, { passive: true });
  listenerTarget.addEventListener("pointerdown", cancelOnUserInput, { passive: true });
  listenerTarget.addEventListener("touchstart", cancelOnUserInput, { passive: true });

  const cleanup = () => {
    cancelled = true;
    window.cancelAnimationFrame(rafId);
    listenerTarget.removeEventListener("wheel", cancelOnUserInput);
    listenerTarget.removeEventListener("pointerdown", cancelOnUserInput);
    listenerTarget.removeEventListener("touchstart", cancelOnUserInput);
  };

  const step = (now: number) => {
    if (cancelled) return;
    if (goalTop === null) {
      const { needsPan, target } = measureGoal();
      if (!needsPan) {
        cleanup();
        return;
      }
      goalTop = target;
    }

    const rawT = Math.min(1, (now - startTime) / duration);
    // Smooth quintic-out ease that matches Framer Motion's gentleEase without any abrupt snap
    const eased = 1 - Math.pow(1 - rawT, 3);
    const nextTop = startTop + (goalTop - startTop) * eased;

    if (scroller) {
      const maxTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTop = Math.min(nextTop, maxTop);
    } else {
      window.scrollTo(0, nextTop);
    }

    if (rawT < 1) {
      rafId = window.requestAnimationFrame(step);
    } else {
      cleanup();
    }
  };

  rafId = window.requestAnimationFrame(step);
  return cleanup;
}

export function InspectorDrawer({
  open,
  title,
  subtitle,
  badge,
  avatarSrc,
  avatarFallbackSrc,
  accentColor,
  headerMeta,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  avatarSrc?: string | null;
  avatarFallbackSrc?: string | null;
  accentColor: string;
  headerMeta?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open || !title) return;
    const el = drawerRef.current;
    if (!el) return;

    const reduceMotion =
      !enableAnimations ||
      document.documentElement.dataset.reduceMotion === "true" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    return smoothPanElementIntoView(el, {
      topOffset: 18,
      bottomThreshold: justOpened ? 260 : 140,
      reduceMotion,
    });
  }, [open, title, enableAnimations]);

  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          ref={drawerRef}
          key="inspector-drawer"
          variants={collapseRevealVariants}
          initial={enableAnimations ? "initial" : false}
          animate="animate"
          exit={enableAnimations ? "exit" : undefined}
          transition={enableAnimations ? undefined : instantTransition}
          style={{ overflowAnchor: "none" }}
          className="!mt-0 overflow-hidden"
        >
          <div className="pt-3">
          <div
            className={cn(
              "surface-card-lifted overflow-hidden rounded-xl border-white/[0.06]",
              showDitherTextures && "surface-dot-grid"
            )}
          >
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
              <div className="flex items-center gap-3 min-w-0">
                {(avatarSrc || avatarFallbackSrc) && (
                  <PortraitFrame
                    src={avatarSrc}
                    fallbackSrc={avatarFallbackSrc}
                    alt={title}
                    variant="avatar"
                    isCroppedFace
                    accentColor={accentColor}
                    className="h-10 w-10 shrink-0 rounded-lg"
                  />
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-[15px] font-semibold text-[var(--text-primary)] truncate">
                      {title}
                    </span>
                    {badge}
                  </div>
                  {getDistinctSubtitle(title, subtitle) && (
                    <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)] truncate">
                      {getDistinctSubtitle(title, subtitle)}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {headerMeta}
                <motion.button
                  type="button"
                  whileTap={enableAnimations ? { scale: 0.96 } : undefined}
                  transition={snappySpring}
                  onClick={onClose}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-transparent px-2 text-[11.5px] text-[var(--text-muted)] transition-colors hover:border-white/[0.06] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Close</span>
                </motion.button>
              </div>
            </div>
            <div className="relative z-10">{children}</div>
          </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ===========================
   ENDGAME CYCLE GRID + FULL-WIDTH DRAWER
=========================== */

export interface EndgameCycleItem {
  id: string;
  name: string;
  subtitle: string;
  progress: number;
  maxProgress: number;
  progressLabel: string;
  cleared: boolean;
  endTime: number;
  isPrevious?: boolean;
  accentColor: string;
  secondaryMetric?: string;
  hasDetails: boolean;
  detailsLabel?: string;
}

export function EndgameClearDrawer({
  open,
  title,
  accentColor,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  accentColor: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const drawerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !title) return;
    const el = drawerRef.current;
    if (!el) return;

    const reduceMotion =
      !enableAnimations ||
      document.documentElement.dataset.reduceMotion === "true" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    return smoothPanElementIntoView(el, {
      topOffset: 24,
      bottomThreshold: 260,
      reduceMotion,
    });
  }, [open, title, enableAnimations]);

  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          ref={drawerRef}
          key="endgame-clear-drawer"
          variants={collapseRevealVariants}
          initial={enableAnimations ? "initial" : false}
          animate="animate"
          exit={enableAnimations ? "exit" : undefined}
          transition={enableAnimations ? undefined : instantTransition}
          style={{ overflowAnchor: "none" }}
          className="!mt-0 overflow-hidden"
        >
          <div className="pt-3">
          <div
            className={cn(
              "surface-card-lifted overflow-hidden rounded-xl border-white/[0.06]",
              showDitherTextures && "surface-dot-grid"
            )}
          >
            <div className="relative z-10 flex items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: accentColor }}
                />
                <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                  {title}
                </span>
              </div>
              <motion.button
                type="button"
                whileTap={enableAnimations ? { scale: 0.96 } : undefined}
                transition={snappySpring}
                onClick={onClose}
                className="inline-flex h-6 items-center gap-1 rounded-md border border-transparent px-2 text-[11px] text-[var(--text-muted)] transition-colors hover:border-white/[0.06] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3 w-3" />
                <span>Hide</span>
              </motion.button>
            </div>
            <div className="relative z-10">{children}</div>
          </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export interface EndgameSquadMember {
  id?: string | number;
  name: string;
  iconUrl?: string | null;
  badge?: string | null;
  accentColor?: string | null;
  rarity?: number | null;
}

export function EndgameSquadStrip({
  members,
  companion,
  columns = 4,
  compact = false,
  layout = "tile",
}: {
  members: EndgameSquadMember[];
  companion?: { iconUrl: string; label?: string } | null;
  columns?: 2 | 3 | 4;
  compact?: boolean;
  layout?: "tile" | "row";
}) {
  if (members.length === 0 && !companion) return null;

  if (layout === "row") {
    return (
      <div className="grid grid-cols-2 gap-1.5">
        {members.map((m, idx) => {
          const rarityFallback =
            m.rarity && m.rarity >= 5
              ? "#d6b46a"
              : m.rarity === 4
              ? "#9c8ac7"
              : "var(--border-strong)";
          const accent = m.accentColor || rarityFallback;
          const displayName = m.name || "—";

          return (
            <div
              key={`${m.id ?? displayName}-${idx}`}
              title={displayName}
              className="flex min-w-0 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)]/90 p-1.5"
            >
              <div
                className="relative h-9 w-9 shrink-0 overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                style={{
                  background: `radial-gradient(circle at 50% 85%, color-mix(in srgb, ${accent} 22%, transparent), var(--bg-canvas) 72%)`,
                }}
              >
                <SafeIcon
                  src={m.iconUrl || null}
                  alt={displayName}
                  fallbackText={displayName.trim().charAt(0)}
                  fit="cover"
                  className="h-full w-full object-top"
                />
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[2px]"
                  style={{ backgroundColor: accent, opacity: 0.9 }}
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[11.5px] font-medium leading-tight text-[var(--text-primary)]">
                  {displayName}
                </div>
                {m.badge && (
                  <div
                    className="tabular-nums-ui mt-0.5 text-[10px] font-semibold leading-none"
                    style={{ color: accent }}
                  >
                    {m.badge}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {companion && (
          <div
            title={companion.label || "Bangboo"}
            className="flex min-w-0 items-center gap-2 rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--bg-recessed)]/65 p-1.5"
          >
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-icon-well)] p-1">
              <SafeIcon
                src={companion.iconUrl}
                alt={companion.label || "Bangboo"}
                fit="contain"
                className="h-full w-full"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[11px] font-medium leading-tight text-[var(--text-secondary)]">
                {companion.label || "Bangboo"}
              </div>
              <div className="mt-0.5 text-[9.5px] text-[var(--text-muted)]">
                Companion
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  const totalSlots = members.length + (companion ? 1 : 0);
  const gridCols =
    columns === 2
      ? "grid-cols-2"
      : columns === 3 && totalSlots <= 3
      ? "grid-cols-3"
      : "grid-cols-2 sm:grid-cols-4";

  return (
    <div className={cn("grid gap-2", gridCols)}>
      {members.map((m, idx) => {
        const rarityFallback =
          m.rarity && m.rarity >= 5
            ? "#d6b46a"
            : m.rarity === 4
            ? "#9c8ac7"
            : "var(--border-strong)";
        const accent = m.accentColor || rarityFallback;
        const displayName = m.name || "—";

        return (
          <div
            key={`${m.id ?? displayName}-${idx}`}
            title={displayName}
            className={cn(
              "flex min-w-0 flex-col items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)]/85",
              compact ? "px-1.5 py-1.5" : "px-2 py-2"
            )}
          >
            <div
              className={cn(
                "relative overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]",
                compact ? "h-11 w-11" : "h-12 w-12"
              )}
              style={{
                background: `radial-gradient(circle at 50% 85%, color-mix(in srgb, ${accent} 22%, transparent), var(--bg-canvas) 72%)`,
              }}
            >
              <SafeIcon
                src={m.iconUrl || null}
                alt={displayName}
                fallbackText={displayName.trim().charAt(0)}
                fit="cover"
                className="h-full w-full object-top"
              />
              {m.badge && (
                <span className="tabular-nums-ui absolute right-0.5 top-0.5 rounded-[4px] bg-[var(--bg-canvas)]/84 px-1 py-[0.5px] text-[9px] font-semibold leading-tight text-[var(--text-primary)] ring-1 ring-white/10">
                  {m.badge}
                </span>
              )}
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-[2px]"
                style={{ backgroundColor: accent, opacity: 0.9 }}
              />
            </div>
            <span className="mt-1.5 w-full truncate text-center text-[11px] font-medium leading-[1.2] text-[var(--text-secondary)]">
              {displayName}
            </span>
          </div>
        );
      })}

      {companion && (
        <div
          title={companion.label || "Bangboo"}
          className={cn(
            "flex min-w-0 flex-col items-center rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--bg-recessed)]/65",
            compact ? "px-1.5 py-1.5" : "px-2 py-2"
          )}
        >
          <div
            className={cn(
              "relative flex items-center justify-center overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-icon-well)] p-1",
              compact ? "h-11 w-11" : "h-12 w-12"
            )}
          >
            <SafeIcon
              src={companion.iconUrl}
              alt={companion.label || "Bangboo"}
              fit="contain"
              className="h-full w-full"
            />
          </div>
          <span className="mt-1.5 w-full text-center text-[10.5px] font-medium leading-[1.2] text-[var(--text-muted)] truncate">
            {companion.label || "Bangboo"}
          </span>
        </div>
      )}
    </div>
  );
}

/* ===========================
   SHARED HOYO MONTHLY LEDGER CARD (LED DOT-MATRIX SCANNER)
=========================== */

function accentHueGroup(accentColor: string): string {
  const k = accentColor.toLowerCase();
  if (k.includes("geo") || k.includes("warning") || k.includes("imaginary")) return "gold";
  if (k.includes("lightning") || k.includes("electro") || k.includes("ether")) return "purple";
  if (k.includes("success") || k.includes("anemo") || k.includes("dendro")) return "green";
  if (k.includes("hydro") || k.includes("ice") || k.includes("prts")) return "blue";
  if (k.includes("pyro") || k.includes("fire") || k.includes("zzz-accent") || k.includes("nikke-accent")) return "red";
  return "";
}

function formatCompactLedgerNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 100_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

// Cozy Dark desaturated mineral palette matching Halcyon's surface tokens
const SCANNER_LEDGER_COLORS = [
  "#78a9c4", // Mineral Cerulean
  "#72b59a", // Desaturated Sage
  "#c48da8", // Dusty Rose-Quartz
  "#9c8ec7", // Muted Amethyst
  "#d4b06a", // Warm Ochre
  "#c98472", // Soft Terracotta
  "#98a1ab", // Slate Pearl
];

export function DotMatrixIncomeLedger({
  ledger,
  accentColor,
  className,
}: {
  ledger: HoyoMonthlyLedger;
  accentColor: string;
  className?: string;
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [scanNonce, setScanNonce] = useState(0);

  const primary = ledger.currencies[0];
  const secondary = ledger.currencies.slice(1);
  if (!primary && ledger.breakdown.length === 0) return null;

  const primaryHue = accentHueGroup(accentColor);
  const segPalette = [
    ...SCANNER_LEDGER_COLORS.filter((c) => {
      if (primaryHue === "gold" && c === "#d4b06a") return false;
      if (primaryHue === "purple" && c === "#9c8ec7") return false;
      if (primaryHue === "blue" && c === "#78a9c4") return false;
      if (primaryHue === "red" && c === "#c98472") return false;
      return true;
    }),
  ];
  segPalette.unshift(accentColor);

  const topSources = ledger.breakdown.slice(0, 6);
  const restSources = ledger.breakdown.slice(6);
  const restAmount = restSources.reduce((acc, s) => acc + s.amount, 0);
  const restPercent = restSources.reduce((acc, s) => acc + s.percent, 0);
  const barSegments =
    restSources.length > 0 && (restAmount > 0 || restPercent > 0)
      ? [...topSources, { label: "Other", amount: restAmount, percent: restPercent }]
      : topSources;
  const totalAmt = barSegments.reduce((s, x) => s + Math.max(0, x.amount), 0);

  // Fill ratio toward a 90-pull soft pity milestone so the right side exposes the unlit LED dot-matrix grid
  const pulls = ledger.pulls_equiv ?? 0;
  const pityGoal = pulls > 90 ? Math.ceil(pulls / 90) * 90 : 90;
  const troughFillPct =
    pulls > 0 ? Math.max(12, Math.min(100, Math.round((pulls / pityGoal) * 100))) : 100;

  const focusedSeg = hoveredIdx !== null ? barSegments[hoveredIdx] ?? null : null;
  const focusedColor =
    hoveredIdx !== null ? segPalette[hoveredIdx % segPalette.length] : accentColor;
  const focusedPulls =
    focusedSeg && focusedSeg.amount > 0 ? (focusedSeg.amount / 160).toFixed(1) : null;

  return (
    <section
      className={cn(
        "surface-card relative rounded-2xl overflow-hidden border-white/[0.07] px-4 py-3.5 space-y-3",
        showDitherTextures && "surface-dot-grid",
        className
      )}
    >
      {showDitherTextures && (
        <div
          aria-hidden="true"
          className="chrome-dither pointer-events-none absolute right-0 top-0 h-24 w-48 max-w-[55%] opacity-[0.20]"
          style={{
            maskImage: CORNER_DITHER_TR_MASK,
            WebkitMaskImage: CORNER_DITHER_TR_MASK,
            backgroundPosition: hashProfileDitherOffset(
              `ledger:${ledger.month_label}:${ledger.primary_currency_label}`
            ),
          }}
        />
      )}

      {/* Header: Hero total + pull milestone + subtle Rescan replay */}
      <div className="relative z-10 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            {primary && (
              <>
                <span
                  className="font-display tabular-nums-ui text-[22px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]"
                  title={`${primary.amount.toLocaleString()} ${primary.label}`}
                >
                  <NumberFlow
                    value={primary.amount}
                    animated={enableAnimations}
                    spinTiming={FAST_NUMBER_SPIN_TIMING}
                  />
                </span>
                <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                  {primary.label}
                </span>
              </>
            )}
            {pulls > 0 && (
              <span className="tabular-nums-ui text-[11.5px] text-[var(--text-subtle)]">
                · {pulls} / {pityGoal} pity
              </span>
            )}
          </div>

          {/* Dynamic live focus subtitle (crossfades smoothly when hovering any bar block or legend row) */}
          <div className="mt-1.5 min-h-[17px] flex items-center text-[11.5px] leading-snug">
            {focusedSeg ? (
              <div className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums-ui">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-[2px]"
                  style={{
                    backgroundColor: focusedColor,
                    boxShadow: `0 0 8px ${focusedColor}`,
                  }}
                />
                <span className="font-semibold text-[var(--text-primary)]">
                  {focusedSeg.label}
                </span>
                <span className="font-medium text-[var(--text-secondary)]">
                  {focusedSeg.amount.toLocaleString()}
                </span>
                <span className="text-[var(--text-subtle)]">
                  · {focusedSeg.percent}% share
                  {focusedPulls ? ` (~${focusedPulls} pulls)` : ""}
                </span>
              </div>
            ) : (
              <div className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[var(--text-muted)] tabular-nums-ui">
                <span>{ledger.month_label} income</span>
                {primary && primary.mom_percent !== null && (
                  <span
                    className={cn(
                      "font-medium",
                      primary.mom_percent > 0
                        ? "text-[var(--tone-success)]"
                        : primary.mom_percent < 0
                        ? "text-[var(--tone-warning)]"
                        : "text-[var(--text-muted)]"
                    )}
                    title={
                      primary.previous_amount !== null
                        ? `Last month: ${primary.previous_amount.toLocaleString()}`
                        : undefined
                    }
                  >
                    · {primary.mom_percent > 0 ? `+${primary.mom_percent}%` : `${primary.mom_percent}%`} vs last mo
                  </span>
                )}
                {secondary.map((cur) => (
                  <span key={cur.key} className="text-[var(--text-subtle)]">
                    · +{formatCompactLedgerNum(cur.amount)} {cur.label}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {barSegments.length > 0 && enableAnimations && (
          <button
            type="button"
            onClick={() => setScanNonce((n) => n + 1)}
            title="Replay LED income scan"
            className="btn-press inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-[var(--text-subtle)] transition-colors hover:bg-white/[0.05] hover:text-[var(--text-primary)]"
          >
            <RefreshCw aria-hidden="true" className="h-3 w-3" />
            <span>Scan</span>
          </button>
        )}
      </div>

      {/* Recessed Multi-Segment Bayer-Dithered + Sparkling LED Scanner Trough (Resin & Download DNA) */}
      {barSegments.length > 0 ? (
        <div className="relative z-10 space-y-3">
          <DotMatrixScannerBar
            segments={barSegments.map((seg, idx) => ({
              label: seg.label,
              weight:
                totalAmt > 0
                  ? Math.max(0, seg.amount)
                  : Math.max(0, seg.percent),
              color: segPalette[idx % segPalette.length],
            }))}
            fillPercent={troughFillPct}
            hoveredIndex={hoveredIdx}
            onHoverIndexChange={setHoveredIdx}
            scanNonce={scanNonce}
            heightPx={54}
          />

          {/* Interactive 2-Column Hairline Source Breakdown Legend */}
          <div
            className="grid grid-cols-2 gap-x-8 gap-y-1.5 text-[11.5px]"
            onMouseLeave={() => setHoveredIdx(null)}
          >
            {barSegments.map((seg, idx) => {
              const segColor = segPalette[idx % segPalette.length];
              const isFocused = hoveredIdx === idx;
              const isDimmed = hoveredIdx !== null && hoveredIdx !== idx;

              return (
                <button
                  key={seg.label}
                  type="button"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onFocus={() => setHoveredIdx(idx)}
                  onBlur={() => setHoveredIdx(null)}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-md px-1.5 py-0.5 text-left transition-[opacity,background-color] duration-150 focus:outline-none",
                    isFocused && "bg-white/[0.04]",
                    isDimmed ? "opacity-35" : "opacity-100"
                  )}
                >
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-[2px] transition-shadow"
                      style={{
                        backgroundColor: segColor,
                        boxShadow: isFocused ? `0 0 8px ${segColor}` : undefined,
                      }}
                    />
                    <span className="text-[var(--text-secondary)] truncate">
                      {seg.label}
                    </span>
                  </span>
                  <span className="tabular-nums-ui shrink-0 font-medium text-[var(--text-primary)]">
                    {formatCompactLedgerNum(seg.amount)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="relative z-10 overflow-hidden rounded-lg py-1 text-[11.5px] text-[var(--text-muted)]">
          {showDitherTextures && (
            <div
              aria-hidden="true"
              className="chrome-dither pointer-events-none absolute inset-0 opacity-[0.22]"
              style={{
                maskImage: EMPTY_AURA_DITHER_MASK,
                WebkitMaskImage: EMPTY_AURA_DITHER_MASK,
                backgroundPosition: "176px 94px",
              }}
            />
          )}
          <span className="relative z-10">
            No source breakdown recorded for this month yet.
          </span>
        </div>
      )}
    </section>
  );
}

/* ===========================
   EMPTY STATE & SKELETON
=========================== */

export function ProfileEmptyState({
  variant,
  title,
  description,
  onOpenSettings,
  onRetry,
  retrying = false,
}: {
  variant: "disconnected" | "error" | "empty";
  title: string;
  description: string;
  onOpenSettings?: () => void;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const ditherPos =
    variant === "disconnected"
      ? "44px 128px"
      : variant === "error"
      ? "162px 58px"
      : "96px 192px";

  return (
    <section
      className={cn(
        "surface-card-lifted relative overflow-hidden rounded-xl border-white/[0.06] px-5 py-7",
        showDitherTextures && "surface-dot-grid"
      )}
    >
      {showDitherTextures && (
        <div
          aria-hidden="true"
          className="chrome-dither pointer-events-none absolute inset-0 opacity-35"
          style={{
            maskImage: PROFILE_EMPTY_BANNER_MASK,
            WebkitMaskImage: PROFILE_EMPTY_BANNER_MASK,
            backgroundPosition: ditherPos,
          }}
        />
      )}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <span
            className={cn(
              "mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
              variant === "error"
                ? "border-[var(--tone-error)]/25 bg-[var(--tone-error)]/12 text-[var(--tone-error)]"
                : "border-white/[0.06] bg-[var(--bg-elevated)] text-[var(--text-muted)]"
            )}
          >
            <AlertCircle className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="text-[13.5px] font-medium text-[var(--text-primary)]">
              {title}
            </div>
            <p className="mt-1 max-w-xl text-[12px] leading-relaxed text-[var(--text-muted)]">
              {description}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onRetry && (
            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.97 } : undefined}
              transition={snappySpring}
              disabled={retrying}
              onClick={onRetry}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.06] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] transition-colors hover:border-white/[0.12] hover:text-[var(--text-primary)] disabled:opacity-45"
            >
              {retrying ? (
                <PixelLoader variant="verifying" size={13} />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>{retrying ? "Syncing…" : "Retry"}</span>
            </motion.button>
          )}
          {onOpenSettings && (
            <motion.button
              type="button"
              whileTap={enableAnimations ? { scale: 0.97 } : undefined}
              transition={snappySpring}
              onClick={onOpenSettings}
              className="btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)]"
            >
              <Settings className="h-3.5 w-3.5" />
              <span>Open Settings</span>
            </motion.button>
          )}
        </div>
      </div>
    </section>
  );
}

export function ProfileSkeleton({
  endgameCols = 3,
  rosterCols = 4,
  selectorCols,
  avatarShape = "circle",
}: {
  endgameCols?: number;
  rosterCols?: number;
  selectorCols?: number;
  avatarShape?: "circle" | "rounded";
}) {
  const resolvedEndgameCols = Math.min(Math.max(Math.round(endgameCols), 1), 4);
  const resolvedSelectorCols = Math.min(
    Math.max(
      Math.round(selectorCols ?? Math.min(Math.max(rosterCols, 4), 5)),
      2
    ),
    5
  );

  return (
    <div
      className="space-y-4"
      role="status"
      aria-busy="true"
      aria-label="Loading profile"
    >
      {/* 1. Compact Single-Row Framed Namecard Header */}
      <div className="surface-card-lifted relative overflow-hidden rounded-2xl border border-white/[0.07] px-5 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <div
              className={cn(
                "skeleton-box h-[52px] w-[52px] shrink-0",
                avatarShape === "rounded" ? "rounded-xl" : "rounded-full"
              )}
            />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="skeleton-box h-6 w-36 max-w-full rounded-md" />
              <div className="skeleton-box h-3 w-64 max-w-full rounded" />
              <div className="skeleton-box h-3 w-44 max-w-full rounded opacity-75" />
            </div>
          </div>

          <div className="flex items-center divide-x divide-white/[0.08] shrink-0">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="px-3 first:pl-0 last:pr-0 space-y-1.5"
              >
                <div className="skeleton-box h-2.5 w-12 rounded" />
                <div className="skeleton-box h-[17px] w-10 rounded" />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 2. Gliding Underline Sub-Tab Bar */}
      <div className="flex items-center gap-1 border-b border-white/[0.07]">
        {[
          { width: "w-16", active: true },
          { width: "w-20", active: false },
          { width: "w-20", active: false },
          { width: "w-16", active: false },
        ].map((tab, i) => (
          <div
            key={i}
            className="relative inline-flex items-center px-3 py-2.5"
          >
            <div
              className={cn(
                "skeleton-box h-4 rounded",
                tab.width,
                !tab.active && "opacity-70"
              )}
            />
            {tab.active && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-0 inset-x-1.5 h-[2px] rounded-full bg-white/[0.24]"
              />
            )}
          </div>
        ))}
      </div>

      {/* Overview Body — Band 1 Spotlight + Selector Strip + Band 2 Readout Strip */}
      <div className="space-y-5">
        <div>
          {/* 3. Band 1 — Full-Width Live Spotlight Stage */}
          <div className="surface-card relative overflow-hidden rounded-2xl border border-white/[0.07] min-h-[296px] flex flex-col md:flex-row">
            {/* Left Portrait Plate */}
            <div
              className="relative min-h-[220px] md:min-h-[296px] md:w-[320px] lg:w-[340px] shrink-0 overflow-hidden"
              style={{
                background:
                  "linear-gradient(135deg, rgba(255,255,255,0.035) 0%, rgba(255,255,255,0.012) 56%, transparent 100%)",
              }}
            >
              <div
                aria-hidden="true"
                className="skeleton-box absolute inset-0 opacity-45"
                style={{
                  maskImage:
                    "linear-gradient(to right, black 0%, rgba(0,0,0,0.65) 58%, transparent 98%)",
                  WebkitMaskImage:
                    "linear-gradient(to right, black 0%, rgba(0,0,0,0.65) 58%, transparent 98%)",
                }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-16"
                style={{
                  background:
                    "linear-gradient(to top, var(--bg-surface) 0%, transparent 100%)",
                }}
              />
            </div>

            {/* Right Build Sheet */}
            <div className="flex-1 min-w-0 px-6 py-5 flex flex-col justify-between gap-4">
              {/* Title + Role Line */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="skeleton-box h-[22px] w-44 max-w-full rounded-md" />
                  <div className="skeleton-box h-3 w-12 rounded opacity-65 shrink-0" />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="skeleton-box h-3.5 w-24 rounded" />
                  <div className="skeleton-box h-3.5 w-12 rounded opacity-80" />
                  <div className="skeleton-box h-3.5 w-20 rounded opacity-75" />
                </div>
              </div>

              {/* 4-Column Hairline KPI Strip */}
              <div className="space-y-2.5">
                <div className="skeleton-box h-3 w-36 rounded opacity-80" />
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-3 sm:divide-x sm:divide-white/[0.06]">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div
                      key={i}
                      className={cn(
                        "min-w-0 space-y-1.5",
                        i > 0 && "sm:pl-4",
                        i < 3 && "sm:pr-3"
                      )}
                    >
                      <div className="skeleton-box h-2.5 w-14 rounded" />
                      <div className="skeleton-box h-[21px] w-16 rounded" />
                    </div>
                  ))}
                </div>
              </div>

              {/* Weapon / Gear One-Liner */}
              <div className="border-t border-white/[0.06] pt-3 flex items-center gap-2.5">
                <div className="skeleton-box h-9 w-7 shrink-0 rounded" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="skeleton-box h-3.5 w-52 max-w-full rounded" />
                  <div className="skeleton-box h-3 w-40 max-w-full rounded opacity-80" />
                </div>
              </div>

              {/* Bottom Action Row */}
              <div className="border-t border-white/[0.06] pt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="skeleton-box h-8 w-36 rounded-lg" />
                <div className="skeleton-box h-8 w-24 rounded-lg opacity-75" />
              </div>
            </div>
          </div>

          {/* 4. Selector Strip */}
          <div
            className={cn(
              "mt-3 grid gap-2.5",
              resolvedSelectorCols === 5
                ? "grid-cols-2 sm:grid-cols-5"
                : resolvedSelectorCols === 3
                ? "grid-cols-1 sm:grid-cols-3"
                : resolvedSelectorCols === 2
                ? "grid-cols-2"
                : "grid-cols-2 sm:grid-cols-4"
            )}
          >
            {Array.from({ length: resolvedSelectorCols }).map((_, i) => (
              <div
                key={i}
                className={cn(
                  "rounded-xl border px-2.5 py-2 flex items-center gap-2.5",
                  i === 0
                    ? "border-white/[0.12] bg-[var(--bg-elevated)]/80"
                    : "border-white/[0.06] bg-[var(--bg-surface)]/80"
                )}
              >
                <div className="skeleton-box h-10 w-10 shrink-0 rounded-lg" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="skeleton-box h-3 w-20 max-w-full rounded" />
                  <div className="skeleton-box h-2.5 w-14 max-w-full rounded opacity-75" />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 5. Band 2 — Hairline Secondary Strip */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="skeleton-box h-3.5 w-28 rounded" />
              <div className="skeleton-box h-3 w-16 rounded opacity-70" />
            </div>
          </div>

          <div
            className={cn(
              "surface-card overflow-hidden rounded-2xl border border-white/[0.07] grid divide-y divide-white/[0.06]",
              resolvedEndgameCols === 1
                ? "grid-cols-1"
                : resolvedEndgameCols === 2
                ? "grid-cols-1 sm:grid-cols-2 sm:divide-y-0 sm:divide-x"
                : resolvedEndgameCols === 3
                ? "grid-cols-1 md:grid-cols-3 md:divide-y-0 md:divide-x"
                : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 lg:divide-y-0 sm:divide-x"
            )}
          >
            {Array.from({ length: resolvedEndgameCols }).map((_, i) => (
              <div key={i} className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="skeleton-box h-3.5 w-28 rounded" />
                  <div className="skeleton-box h-3 w-12 rounded opacity-75" />
                </div>
                <div className="skeleton-box h-[22px] w-16 rounded" />
                <div className="skeleton-box h-[3px] w-full rounded-full opacity-80" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Keyboard-aware artbook pager + optional 1-click Copy Build control for character inspectors.
 * Supports ArrowLeft / ArrowRight navigation (automatically ignored while typing in inputs).
 */
export function InspectorPagerControls({
  index,
  total,
  onPrev,
  onNext,
  buildSummaryText,
  buildLabel = "Copy build",
  className,
}: {
  index: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
  buildSummaryText?: string | null;
  buildLabel?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (total <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        onPrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [total, onPrev, onNext]);

  const handleCopyBuild = async () => {
    if (!buildSummaryText) return;
    try {
      await navigator.clipboard.writeText(buildSummaryText);
      setCopied(true);
      halcyonToast.success("Build summary copied", {
        category: "Profiles",
        description: "Ready to paste into Discord or notes.",
      });
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      halcyonToast.error("Could not copy build", {
        category: "Profiles",
        description: "Clipboard access was blocked by the system.",
      });
    }
  };

  return (
    <div className={cn("inline-flex items-center gap-1.5", className)}>
      {buildSummaryText && (
        <button
          type="button"
          onClick={handleCopyBuild}
          title="Copy concise build summary to clipboard"
          className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/70 px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
        >
          {copied ? (
            <Check className="h-3 w-3 text-[var(--tone-success)]" />
          ) : (
            <Copy className="h-3 w-3" />
          )}
          <span>{copied ? "Copied" : buildLabel}</span>
        </button>
      )}
      {total > 1 && (
        <div
          className="inline-flex items-center gap-0.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/60 px-1 py-0.5"
          title="Use ← / → arrow keys to browse characters"
        >
          <button
            type="button"
            onClick={onPrev}
            aria-label="Previous character"
            className="btn-press inline-flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="tabular-nums-ui px-1 text-[10.5px] font-medium text-[var(--text-muted)]">
            {index + 1}/{total}
          </span>
          <button
            type="button"
            onClick={onNext}
            aria-label="Next character"
            className="btn-press inline-flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

/* ===========================
   UNIFIED ROSTER TOOLBAR (SEARCH + SORT + MULTI-SELECT FILTERS)
=========================== */

export interface RosterFilterOption {
  id: string;
  label: string;
  accent?: string;
  icon?: ReactNode;
}

export interface RosterFilterGroup {
  id: string;
  label?: string;
  options: RosterFilterOption[];
  selected: string[]; // empty array = All (multi-select!)
  onToggle: (id: string) => void;
  onClear?: () => void;
}

export interface RosterToolbarProps {
  search: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  sortValue?: string;
  sortOptions?: SelectOption[];
  onSortChange?: (val: string) => void;
  filterGroups?: RosterFilterGroup[];
  viewMode?: string;
  viewModeOptions?: { id: string; label: string }[];
  onViewModeChange?: (val: string) => void;
  totalCount: number;
  filteredCount: number;
  itemLabel?: string; // e.g. "characters", "operators", "servants"
  hasActiveFilters?: boolean;
  onClearAll?: () => void;
  extraRight?: ReactNode;
}

/**
 * Unified roster toolbar shared across all 9 game profiles:
 * - Row 1: Compact search input + Sort selector + optional view-mode toggle + live count + Clear action
 * - Row 2: Borderless wrapping multi-select filter strip separated by hairline vertical dividers
 */
export function RosterToolbar({
  search,
  onSearchChange,
  searchPlaceholder = "Search roster…",
  sortValue,
  sortOptions,
  onSortChange,
  filterGroups,
  viewMode,
  viewModeOptions,
  onViewModeChange,
  totalCount,
  filteredCount,
  itemLabel,
  hasActiveFilters,
  onClearAll,
  extraRight,
}: RosterToolbarProps) {
  const anyGroupSelected = Boolean(
    filterGroups?.some((g) => g.selected.length > 0)
  );
  const effectiveHasFilters =
    hasActiveFilters ?? (search.trim().length > 0 || anyGroupSelected);
  const isFiltered = filteredCount !== totalCount || effectiveHasFilters;
  const visibleGroups = (filterGroups ?? []).filter((g) => g.options.length > 0);

  return (
    <div className="space-y-2.5">
      {/* Row 1: Search + Sort / View / Count / Clear */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative flex-1 min-w-[180px] sm:flex-initial sm:w-[244px]">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-subtle)]"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && search) {
                e.stopPropagation();
                onSearchChange("");
              }
            }}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="h-8 w-full rounded-lg border border-white/[0.06] bg-[var(--bg-canvas)] pl-8 pr-7 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] transition-colors hover:border-white/[0.11] focus:border-white/[0.18] focus:outline-none"
          />
          {search.length > 0 && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
              className="btn-press absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-[var(--text-subtle)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {sortOptions &&
            sortOptions.length > 0 &&
            sortValue !== undefined &&
            onSortChange && (
              <HalcyonSelect
                value={sortValue}
                options={sortOptions}
                onChange={onSortChange}
                searchable={false}
                className="w-[148px] sm:w-[162px]"
              />
            )}

          {viewMode !== undefined &&
            viewModeOptions &&
            viewModeOptions.length > 1 &&
            onViewModeChange && (
              <SegmentedControl
                value={viewMode}
                options={viewModeOptions}
                onChange={onViewModeChange}
                size="sm"
              />
            )}

          {extraRight}

          <span className="tabular-nums-ui px-1 text-[11.5px] text-[var(--text-muted)] select-none">
            {isFiltered ? (
              <>
                <span className="font-medium text-[var(--text-primary)]">
                  {filteredCount.toLocaleString()}
                </span>
                <span className="mx-1 text-[var(--text-subtle)]">/</span>
                <span>{totalCount.toLocaleString()}</span>
                {itemLabel && (
                  <span className="ml-1 hidden sm:inline text-[var(--text-subtle)]">
                    {itemLabel}
                  </span>
                )}
              </>
            ) : (
              <>
                <span className="font-medium text-[var(--text-secondary)]">
                  {totalCount.toLocaleString()}
                </span>
                {itemLabel && (
                  <span className="ml-1 text-[var(--text-muted)]">
                    {itemLabel}
                  </span>
                )}
              </>
            )}
          </span>

          {effectiveHasFilters && onClearAll && (
            <button
              type="button"
              onClick={onClearAll}
              className="btn-press inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-white/[0.05] hover:text-[var(--text-primary)]"
            >
              <X aria-hidden="true" className="h-3 w-3" />
              <span>Clear filters</span>
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Borderless multi-select filter strip */}
      {visibleGroups.length > 0 && (
        <div className="flex flex-wrap items-center gap-y-1.5 gap-x-0.5">
          {visibleGroups.map((group, groupIdx) => {
            const isAll = group.selected.length === 0;
            const handleGroupReset = () => {
              if (group.onClear) {
                group.onClear();
              } else {
                group.selected.forEach((id) => group.onToggle(id));
              }
            };

            return (
              <div
                key={group.id}
                role="group"
                aria-label={group.label || group.id}
                className="inline-flex flex-wrap items-center gap-0.5"
              >
                {groupIdx > 0 && (
                  <span
                    aria-hidden="true"
                    className="mx-2 h-3.5 w-px shrink-0 bg-white/[0.08]"
                  />
                )}

                {group.label && (
                  <span className="mr-1 text-[11px] font-medium text-[var(--text-subtle)] select-none">
                    {group.label}
                  </span>
                )}

                <button
                  type="button"
                  aria-pressed={isAll}
                  onClick={handleGroupReset}
                  className={cn(
                    "btn-press inline-flex h-6.5 items-center rounded-md px-2 text-[11.5px] font-medium transition-colors",
                    isAll
                      ? "bg-white/[0.07] text-[var(--text-primary)]"
                      : "text-[var(--text-muted)] hover:bg-white/[0.04] hover:text-[var(--text-primary)]"
                  )}
                >
                  All
                </button>

                {group.options.map((opt) => {
                  const active = group.selected.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => group.onToggle(opt.id)}
                      style={
                        active && opt.accent
                          ? {
                              color: opt.accent,
                              backgroundColor: `color-mix(in srgb, ${opt.accent} 13%, transparent)`,
                            }
                          : undefined
                      }
                      className={cn(
                        "btn-press inline-flex h-6.5 items-center gap-1.5 rounded-md px-2 text-[11.5px] font-medium transition-colors",
                        active
                          ? opt.accent
                            ? ""
                            : "bg-white/[0.07] text-[var(--text-primary)]"
                          : "text-[var(--text-muted)] hover:bg-white/[0.04] hover:text-[var(--text-primary)]"
                      )}
                    >
                      {opt.icon ? (
                        <span className="inline-flex shrink-0 items-center">
                          {opt.icon}
                        </span>
                      ) : opt.accent ? (
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 shrink-0 rounded-full transition-opacity"
                          style={{
                            backgroundColor: opt.accent,
                            opacity: active ? 1 : 0.65,
                          }}
                        />
                      ) : null}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
