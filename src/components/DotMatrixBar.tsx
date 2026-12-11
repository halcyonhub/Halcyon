import {
  memo,
  useEffect,
  useRef,
  useState,
} from "react";
import { useVisualPrefs } from "../lib/preferences";
import { cn } from "../lib/utils";

export type DotMatrixBarSize = "xs" | "sm" | "md" | "deck";
export type DotMatrixBarMode = "dither" | "liquid" | "matrix";
export type DotMatrixBarVariant = "default" | "error";

export interface DotMatrixBarProps {
  /** Fill percentage (0 to 100). Ignored when `indeterminate` is true. */
  percent: number;
  /** Accent color (hex, rgb, or CSS var like `var(--tone-success)`). */
  color?: string;
  /** Visual height preset. */
  size?: DotMatrixBarSize;
  /**
   * Rendering style:
   * - `"dither"` (default for `xs`/`sm`/`md`): calm matte Halcyon bar with subtle
   *   4x4 Bayer halftone texture and feathered dither tip (0% idle CPU unless animated).
   * - `"liquid"` (stamina/energy gauges): live multi-wave interference Bayer liquid
   *   rendered via reused 1x ImageData + Uint32Array (~24fps) with warm crest highlights,
   *   breathing meniscus shimmer, and soft radial leading-head / full-bar glow.
   * - `"matrix"` (default for `deck`): crisp `PITCH=3, CELL=2` domain-warped fluid wave
   *   LED matrix matching `SetupDeckCard`'s `MatrixField`.
   */
  mode?: DotMatrixBarMode;
  /** Visual pattern variant (`error` renders crimson glitch scatter in matrix mode). */
  variant?: DotMatrixBarVariant;
  /** Optional divider tick positions in percent (e.g. `[25, 50, 75]`). */
  ticks?: number[];
  /** Sweeping indeterminate pulse when exact progress is unknown. */
  indeterminate?: boolean;
  /** Whether animation runs (auto-on for `liquid`, `matrix`, and `indeterminate`; off by default for `dither`). */
  animated?: boolean;
  /** Optional override for the simple fallback bar height class (e.g. `h-1.5`). */
  simpleHeightClass?: string;
  className?: string;
  ariaLabel?: string;
}

type MatrixPattern =
  | "wave"
  | "braid"
  | "stipple"
  | "lattice"
  | "contour"
  | "pulse";

const MATRIX_PATTERNS: readonly MatrixPattern[] = [
  "wave",
  "braid",
  "stipple",
  "lattice",
  "contour",
  "pulse",
];

const SLIM_SPECS: Record<
  DotMatrixBarSize,
  { heightPx: number; radiusClass: string; simpleHeight: string }
> = {
  xs: { heightPx: 6, radiusClass: "rounded-full", simpleHeight: "h-1.5" },
  sm: { heightPx: 9, radiusClass: "rounded-full", simpleHeight: "h-[7px]" },
  md: { heightPx: 12, radiusClass: "rounded-full", simpleHeight: "h-2" },
  deck: { heightPx: 16, radiusClass: "rounded-lg", simpleHeight: "h-2.5" },
};

const MATRIX_PITCH = 3;
const MATRIX_CELL = 2;

const MATRIX_SPECS: Record<
  DotMatrixBarSize,
  {
    heightPx: number;
    padX: number;
    padY: number;
    radiusClass: string;
    simpleHeight: string;
  }
> = {
  xs: {
    heightPx: 10,
    padX: 2,
    padY: 1,
    radiusClass: "rounded-[5px]",
    simpleHeight: "h-1.5",
  },
  sm: {
    heightPx: 20,
    padX: 3,
    padY: 2,
    radiusClass: "rounded-[7px]",
    simpleHeight: "h-[7px]",
  },
  md: {
    heightPx: 28,
    padX: 3,
    padY: 2,
    radiusClass: "rounded-[8px]",
    simpleHeight: "h-2",
  },
  deck: {
    heightPx: 54,
    padX: 4,
    padY: 3,
    radiusClass: "rounded-[10px]",
    simpleHeight: "h-2.5",
  },
};

// Classic 4x4 Bayer ordered dithering matrix (normalized 0..1)
const BAYER_4X4 = [
  [0 / 16, 8 / 16, 2 / 16, 10 / 16],
  [12 / 16, 4 / 16, 14 / 16, 6 / 16],
  [3 / 16, 11 / 16, 1 / 16, 9 / 16],
  [15 / 16, 7 / 16, 13 / 16, 5 / 16],
];

// Centered 4x4 Bayer thresholds matching SetupDeckCard's MatrixField
const BAYER_THRESHOLD = [
  0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5,
].map((v) => (v + 0.5) / 16);

const IS_LITTLE_ENDIAN = (() => {
  const b = new ArrayBuffer(4);
  new Uint32Array(b)[0] = 0x0a0b0c0d;
  return new Uint8Array(b)[0] === 0x0d;
})();

function packRgba(r: number, g: number, b: number, a: number): number {
  return IS_LITTLE_ENDIAN
    ? (((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>>
        0
    : (((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | (a & 255)) >>>
        0;
}

function hash3(a: number, b: number, c: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

function sampleMatrixPattern(
  pattern: MatrixPattern,
  c: number,
  r: number,
  t: number
): number {
  switch (pattern) {
    case "wave":
      return (
        Math.sin(c * 0.22 - t * 5.0 + Math.sin(r * 0.9 + t * 1.3) * 1.4) * 0.5 +
        0.5
      );
    case "braid": {
      const warp = Math.sin(c * 0.08 - t * 1.6 + r * 0.24) * 1.75;
      const strandA = Math.sin(c * 0.16 - t * 4.2 + r * 0.52 + warp);
      const strandB = Math.sin(c * 0.14 - t * 3.3 - r * 0.46 - warp * 0.6);
      return (strandA + strandB) * 0.25 + 0.5;
    }
    case "stipple": {
      const w1 = Math.sin(
        c * 0.19 - t * 4.5 + Math.sin(r * 0.65 - t * 1.7) * 1.55
      );
      const w2 = Math.sin(
        c * 0.29 +
          t * 1.9 +
          Math.cos(r * 0.82 + c * 0.06 - t * 2.3) * 1.8
      );
      const w3 = Math.sin(c * 0.11 - r * 0.36 - t * 3.0);
      return (w1 * 0.46 + w2 * 0.34 + w3 * 0.2) * 0.5 + 0.5;
    }
    case "lattice": {
      const bend =
        Math.sin(c * 0.09 - t * 2.1) * 2.1 +
        Math.cos(c * 0.17 + t * 1.4) * 0.85;
      const stream = Math.sin((r + bend) * 0.72 - t * 1.4);
      const shimmer = Math.sin(c * 0.26 - t * 5.0 + r * 0.34) * 0.35;
      return Math.max(0, Math.min(1, (stream * 0.68 + shimmer) * 0.5 + 0.5));
    }
    case "contour": {
      const swell = Math.sin(
        c * 0.13 -
          t * 3.8 +
          Math.sin(r * 0.42 + c * 0.05 - t * 1.1) * 2.05
      );
      const ripple = Math.sin(c * 0.27 - t * 5.4 - r * 0.48) * 0.32;
      return Math.max(0, Math.min(1, (swell * 0.72 + ripple) * 0.5 + 0.5));
    }
    case "pulse": {
      const curtain = Math.sin(
        c * 0.15 - t * 4.0 + Math.sin(c * 0.06 + t * 1.2) * 2.3
      );
      const veil = Math.cos(
        r * 0.44 - Math.sin(c * 0.12 - t * 2.7) * 1.45
      );
      return Math.max(0, Math.min(1, (curtain * 0.6 + veil * 0.4) * 0.5 + 0.5));
    }
  }
}

function buildShimmerLut(
  rgb: [number, number, number],
  maxWhiteMix = 0.58
): Uint32Array {
  // 8 shimmer bands (0..7) x 32 alpha levels (0..31) = 256 packed RGBA entries (1 KB)
  const lut = new Uint32Array(256);
  for (let band = 0; band < 8; band++) {
    const s = (band / 7) * maxWhiteMix;
    const r = Math.round(rgb[0] + (255 - rgb[0]) * s);
    const g = Math.round(rgb[1] + (255 - rgb[1]) * s);
    const b = Math.round(rgb[2] + (255 - rgb[2]) * s);
    const base = band << 5;
    for (let aIdx = 1; aIdx < 32; aIdx++) {
      lut[base | aIdx] = packRgba(r, g, b, Math.round((aIdx / 31) * 255));
    }
  }
  return lut;
}

function buildAlphaLut16(rgb: [number, number, number]): Uint32Array {
  const lut = new Uint32Array(16);
  for (let i = 1; i < 16; i++) {
    lut[i] = packRgba(rgb[0], rgb[1], rgb[2], Math.round((i / 15) * 255));
  }
  return lut;
}

function parseColorToRgb(
  input: string,
  el: HTMLElement | null
): [number, number, number] {
  let resolved = input.trim();
  if (resolved.startsWith("var(") && typeof window !== "undefined") {
    const varName = resolved.slice(4, -1).split(",")[0].trim();
    const cs = window.getComputedStyle(el ?? document.documentElement);
    const val = cs.getPropertyValue(varName).trim();
    if (val) resolved = val;
  }

  if (resolved.startsWith("#")) {
    let hex = resolved.slice(1);
    if (hex.length === 3) {
      hex = hex
        .split("")
        .map((c) => c + c)
        .join("");
    }
    if (hex.length >= 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        return [r, g, b];
      }
    }
  }

  const rgbMatch = resolved.match(
    /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i
  );
  if (rgbMatch) {
    return [
      Number(rgbMatch[1]),
      Number(rgbMatch[2]),
      Number(rgbMatch[3]),
    ];
  }

  return [126, 151, 184];
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

/* ===========================
   SHARED GLOBAL TICKER (liquid ~24fps / matrix ~30fps, 0% CPU when hidden/offscreen)
=========================== */

type TickListener = (now: number) => void;
interface TickerEntry {
  fn: TickListener;
  minIntervalMs: number;
  lastRunMs: number;
}
const tickEntries = new Set<TickerEntry>();
let sharedRafId: number | null = null;
let visibilityBound = false;

function stopTicker() {
  if (sharedRafId !== null) {
    window.cancelAnimationFrame(sharedRafId);
    sharedRafId = null;
  }
}

function pumpTicker(now: number) {
  sharedRafId = null;
  if (tickEntries.size === 0 || document.hidden) {
    return;
  }
  for (const entry of tickEntries) {
    if (now - entry.lastRunMs >= entry.minIntervalMs) {
      entry.lastRunMs = now;
      entry.fn(now);
    }
  }
  if (tickEntries.size > 0 && !document.hidden) {
    sharedRafId = window.requestAnimationFrame(pumpTicker);
  }
}

function ensureTickerRunning() {
  if (typeof window === "undefined") return;
  if (!visibilityBound) {
    visibilityBound = true;
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        stopTicker();
      } else if (tickEntries.size > 0 && sharedRafId === null) {
        sharedRafId = window.requestAnimationFrame(pumpTicker);
      }
    });
  }
  if (sharedRafId === null && tickEntries.size > 0 && !document.hidden) {
    sharedRafId = window.requestAnimationFrame(pumpTicker);
  }
}

function subscribeTicker(
  fn: TickListener,
  minIntervalMs: number,
  initialNow: number
): () => void {
  const entry: TickerEntry = { fn, minIntervalMs, lastRunMs: initialNow };
  tickEntries.add(entry);
  ensureTickerRunning();
  return () => {
    tickEntries.delete(entry);
    if (tickEntries.size === 0) {
      stopTicker();
    }
  };
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return reduced;
}

export const DotMatrixBar = memo(function DotMatrixBar({
  percent,
  color = "#7e97b8",
  size = "sm",
  mode,
  variant = "default",
  ticks,
  indeterminate = false,
  animated,
  simpleHeightClass,
  className,
  ariaLabel,
}: DotMatrixBarProps) {
  const {
    lowPerformanceMode,
    showMatrixProgressBars,
    enableAnimations,
    highDpiCanvas,
  } = useVisualPrefs();
  const prefersReducedMotion = usePrefersReducedMotion();
  const useCanvas = !lowPerformanceMode && showMatrixProgressBars;
  const allowAnimations =
    enableAnimations && !lowPerformanceMode && !prefersReducedMotion;
  const clamped = Math.max(
    0,
    Math.min(100, Number.isFinite(percent) ? percent : 0)
  );
  const resolvedMode: DotMatrixBarMode =
    mode ?? (size === "deck" ? "matrix" : "dither");
  const isAnimated =
    animated ??
    (resolvedMode === "liquid" || resolvedMode === "matrix" || indeterminate);

  const slimSpec = SLIM_SPECS[size];
  const matrixSpec = MATRIX_SPECS[size];
  const heightPx =
    resolvedMode === "matrix" ? matrixSpec.heightPx : slimSpec.heightPx;
  const radiusClass =
    resolvedMode === "matrix" ? matrixSpec.radiusClass : slimSpec.radiusClass;
  const fallbackHeight =
    simpleHeightClass ??
    (resolvedMode === "matrix"
      ? matrixSpec.simpleHeight
      : slimSpec.simpleHeight);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [widthPx, setWidthPx] = useState(0);
  const [inView, setInView] = useState(true);
  const ticksKey = ticks && ticks.length > 0 ? ticks.join(",") : "";

  const animStateRef = useRef<{
    displayPct: number;
    targetPct: number;
    pointerX: number;
    pointerY: number;
    smoothPointerX: number;
    smoothPointerY: number;
    hoverTarget: number;
    hoverCurrent: number;
    seedOffset: number;
    pattern: MatrixPattern;
  }>({
    displayPct: clamped,
    targetPct: clamped,
    pointerX: -1,
    pointerY: 0.5,
    smoothPointerX: -1,
    smoothPointerY: 0.5,
    hoverTarget: 0,
    hoverCurrent: 0,
    seedOffset: Math.random() * 14,
    pattern:
      MATRIX_PATTERNS[Math.floor(Math.random() * MATRIX_PATTERNS.length)],
  });
  animStateRef.current.targetPct = clamped;
  if (!allowAnimations) {
    animStateRef.current.hoverTarget = 0;
    animStateRef.current.hoverCurrent = 0;
    animStateRef.current.pointerX = -1;
    animStateRef.current.smoothPointerX = -1;
  }

  const needsCanvasRuntime = useCanvas;

  useEffect(() => {
    if (!needsCanvasRuntime) return;
    const node = containerRef.current;
    if (!node) return;
    let rafId: number | null = null;
    const update = () => {
      rafId = null;
      const w = Math.floor(node.clientWidth);
      if (w > 0) {
        setWidthPx((prev) => (prev === 0 || Math.abs(prev - w) >= 2 ? w : prev));
      }
    };
    update();

    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(update);
    };

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(scheduleUpdate)
        : null;
    ro?.observe(node);

    const needsVisibilityTracking =
      allowAnimations && (isAnimated || indeterminate);
    const io =
      needsVisibilityTracking && typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              const entry = entries[0];
              if (entry) setInView(entry.isIntersecting);
            },
            { rootMargin: "80px" }
          )
        : null;
    io?.observe(node);
    if (!needsVisibilityTracking) {
      setInView(true);
    }

    return () => {
      ro?.disconnect();
      io?.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [
    needsCanvasRuntime,
    lowPerformanceMode,
    showMatrixProgressBars,
    allowAnimations,
    enableAnimations,
    prefersReducedMotion,
    isAnimated,
    indeterminate,
  ]);

  useEffect(() => {
    if (!needsCanvasRuntime || widthPx <= 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const isMatrix = resolvedMode === "matrix";
    const isLiquid = resolvedMode === "liquid";
    const usesBufferBlit = isMatrix || isLiquid;
    const dpr = usesBufferBlit
      ? 1
      : highDpiCanvas
      ? Math.min(window.devicePixelRatio || 1, 2)
      : 1;
    const w = widthPx;
    const h = heightPx;
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const baseRgb = parseColorToRgb(color, containerRef.current);
    const cream: [number, number, number] = [242, 237, 228];
    const deepRgb = mixRgb(baseRgb, [18, 17, 22], 0.45);
    const softLiftRgb = mixRgb(baseRgb, cream, 0.24);
    const brightRgb = mixRgb(baseRgb, cream, 0.44);
    const hotRgb = mixRgb(baseRgb, cream, 0.74);

    const tickPositions = ticksKey
      ? ticksKey
          .split(",")
          .map((s) => Number(s))
          .filter((n) => Number.isFinite(n) && n > 2 && n < 98)
      : [];

    const shouldAnimate =
      allowAnimations && (isAnimated || indeterminate) && inView;
    const isError = variant === "error";

    /* ---------- MODE A: CALM MATTE DITHER BAR (NON-STAMINA) ---------- */
    const drawDitherFrame = (now: number) => {
      const st = animStateRef.current;
      const pctDiff = st.targetPct - st.displayPct;
      if (Math.abs(pctDiff) < 0.08 || !allowAnimations) {
        st.displayPct = st.targetPct;
      } else {
        st.displayPct += pctDiff * 0.22;
      }

      const t = allowAnimations ? now / 1000 + st.seedOffset : st.seedOffset;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const cell = h <= 7 ? 1.5 : 2;
      const gCols = Math.ceil(w / cell);
      const gRows = Math.ceil(h / cell);

      let startX = 0;
      let endX = (st.displayPct / 100) * w;
      if (indeterminate) {
        const span = Math.max(w * 0.34, 36);
        const phase = (t * 0.58) % 1.42;
        startX = phase * (w + span) - span;
        endX = startX + span;
      }

      const hasFill = indeterminate || st.displayPct > 0.3;
      const isFull = !indeterminate && st.displayPct >= 99.4;

      if (hasFill) {
        const cStart = Math.max(0, startX);
        const cEnd = Math.min(w, endX);
        const featherW = isFull
          ? 0
          : Math.min(10, Math.max(4, (cEnd - cStart) * 0.25));
        const solidEnd = Math.max(cStart, cEnd - featherW);

        // Matte mineral fill body (no glossy shine)
        ctx.fillStyle = `rgba(${baseRgb[0]}, ${baseRgb[1]}, ${baseRgb[2]}, 0.88)`;
        ctx.fillRect(cStart, 0, Math.max(0, solidEnd - cStart), h);

        // Quiet Bayer micro-dither texture across the bar + feathered halftone tip
        const colStart = Math.floor(cStart / cell);
        const colEnd = Math.min(gCols, Math.ceil((cEnd + 3) / cell));
        for (let r = 0; r < gRows; r++) {
          const py = r * cell;
          for (let c = colStart; c < colEnd; c++) {
            const px = c * cell;
            const bayer = BAYER_4X4[r & 3][c & 3];

            if (px < solidEnd) {
              let pulse = 0;
              if (isAnimated && allowAnimations) {
                const wavePos =
                  cStart +
                  ((t * 58) % Math.max(24, cEnd - cStart + 28)) -
                  14;
                const d = Math.abs(px - wavePos);
                if (d < 18) pulse = (1 - d / 18) * 0.45;
              }
              if (pulse > 0.08 && pulse + 0.35 > bayer) {
                ctx.fillStyle = `rgba(${softLiftRgb[0]}, ${softLiftRgb[1]}, ${softLiftRgb[2]}, ${(
                  0.18 + pulse * 0.38
                ).toFixed(3)})`;
                ctx.fillRect(px, py, cell, cell);
              } else if (bayer > 0.72) {
                ctx.fillStyle = `rgba(${deepRgb[0]}, ${deepRgb[1]}, ${deepRgb[2]}, 0.16)`;
                ctx.fillRect(px, py, cell, cell);
              }
            } else {
              const frac =
                1 - (px - solidEnd) / Math.max(1, cEnd - solidEnd + 2);
              if (frac > bayer * 0.94) {
                const rgb = frac > 0.55 ? baseRgb : softLiftRgb;
                ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(
                  0.35 + frac * 0.55
                ).toFixed(3)})`;
                ctx.fillRect(px, py, cell, cell);
              }
            }
          }
        }
      }

      // Subtle hairline ticks
      for (const tickPct of tickPositions) {
        const tx = Math.round((tickPct / 100) * w);
        ctx.fillStyle = "rgba(18, 17, 21, 0.72)";
        ctx.fillRect(tx, 0, 1, h);
      }
    };

    /* ---------- MODE B & C SHARED REUSED 1x ImageData + Uint32Array BUFFER ---------- */
    const imgData = usesBufferBlit ? ctx.createImageData(w, h) : null;
    const u32 = imgData ? new Uint32Array(imgData.data.buffer) : null;
    const litShimmerLut = usesBufferBlit ? buildShimmerLut(baseRgb, 0.56) : null;
    const brightShimmerLut = isLiquid ? buildShimmerLut(brightRgb, 0.56) : null;
    const crestShimmerLut = usesBufferBlit ? buildShimmerLut(hotRgb, 0.62) : null;
    const bedAlphaLut = isLiquid ? buildAlphaLut16(baseRgb) : null;
    const dimLut = usesBufferBlit
      ? buildAlphaLut16(isError ? baseRgb : [236, 231, 223])
      : null;
    const tickPacked = packRgba(12, 11, 14, 184);
    const emptyTickPacked = packRgba(242, 237, 228, 22);

    /* ---------- MODE B: ORGANIC MULTI-WAVE INTERFERENCE BAYER LIQUID (~24fps) ---------- */
    const liqPitch = h <= 7 ? 2 : 3;
    const liqCell = h <= 7 ? 1 : 2;
    const liqCols = Math.max(4, Math.floor((w - 2) / liqPitch));
    const liqRows = Math.max(2, Math.floor((h - (h <= 7 ? 1 : 2)) / liqPitch));
    const liqGridW = liqCols * liqPitch - (liqPitch - liqCell);
    const liqGridH = liqRows * liqPitch - (liqPitch - liqCell);
    const liqStartX = Math.max(0, Math.floor((w - liqGridW) / 2));
    const liqStartY = Math.max(0, Math.floor((h - liqGridH) / 2));

    const liqTickXs = tickPositions
      .map((tp) => Math.round((tp / 100) * (w - 1)))
      .filter((tx) => tx > 1 && tx < w - 1);

    const drawLiquidFrame = (now: number) => {
      if (
        !imgData ||
        !u32 ||
        !litShimmerLut ||
        !brightShimmerLut ||
        !crestShimmerLut ||
        !bedAlphaLut ||
        !dimLut
      ) {
        return;
      }
      const st = animStateRef.current;

      const pctDiff = st.targetPct - st.displayPct;
      if (Math.abs(pctDiff) < 0.08 || !allowAnimations) {
        st.displayPct = st.targetPct;
      } else {
        st.displayPct += pctDiff * 0.2;
      }

      st.hoverCurrent += (st.hoverTarget - st.hoverCurrent) * 0.22;
      if (st.pointerX >= 0) {
        if (st.smoothPointerX < 0) {
          st.smoothPointerX = st.pointerX;
          st.smoothPointerY = st.pointerY;
        } else {
          st.smoothPointerX += (st.pointerX - st.smoothPointerX) * 0.24;
          st.smoothPointerY += (st.pointerY - st.smoothPointerY) * 0.24;
        }
      }

      const t = allowAnimations ? now / 1000 + st.seedOffset : st.seedOffset;

      let fillStartCol = 0;
      let fillEndCol = (st.displayPct / 100) * liqCols;
      if (indeterminate) {
        const spanCols = Math.max(liqCols * 0.34, 12);
        const phase = (t * 0.52) % 1.38;
        fillStartCol = phase * (liqCols + spanCols) - spanCols;
        fillEndCol = fillStartCol + spanCols;
      }

      const hasFill = indeterminate || st.displayPct > 0.3;
      const isFull = !indeterminate && st.displayPct >= 99.4;

      // Update soft radial leading-edge / full-bar glow orb
      if (containerRef.current) {
        const frontPx = !hasFill
          ? 0
          : isFull
          ? allowAnimations
            ? liqStartX +
              (0.18 + 0.64 * (0.5 + 0.5 * Math.sin(t * 0.72))) * liqGridW
            : liqStartX + liqGridW * 0.58
          : liqStartX +
            Math.max(0, Math.min(liqGridW, fillEndCol * liqPitch));
        containerRef.current.style.setProperty(
          "--front",
          `${frontPx.toFixed(1)}px`
        );
      }

      // Single native memset clear
      u32.fill(0);

      // 1. Soft translucent fluid bed wash inside filled region (depth + gentle breathing swell)
      if (hasFill) {
        const bedStartX = Math.max(
          0,
          Math.floor(liqStartX + fillStartCol * liqPitch)
        );
        const bedEndX = Math.min(
          w,
          Math.ceil(liqStartX + fillEndCol * liqPitch)
        );
        const spanX = Math.max(1, bedEndX - bedStartX);
        if (bedEndX > bedStartX) {
          for (let x = bedStartX; x < bedEndX; x++) {
            const frac = (x - bedStartX) / spanX;
            const swell =
              0.5 + 0.5 * Math.sin(x * 0.055 - t * 1.85 + Math.cos(x * 0.032 + t * 1.1));
            const alpha =
              0.15 +
              frac * (isFull ? 0.1 : 0.19) +
              swell * 0.06;
            const aIdx = Math.max(1, Math.min(15, (alpha * 15 + 0.5) | 0));
            const bedPixel = bedAlphaLut[aIdx];
            for (let y = 0; y < h; y++) {
              u32[y * w + x] = bedPixel;
            }
          }
        }
      }

      // 2. Multi-wave interference Bayer liquid lattice
      const pointerCol = st.smoothPointerX * liqCols;
      const pointerRow = st.smoothPointerY * liqRows;
      const hoverOn = st.hoverCurrent > 0.02 && st.smoothPointerX >= 0;

      const shimmerActive = !isError && shouldAnimate && hasFill && fillEndCol > 3;
      const shimmerSpan =
        liqStartX + Math.min(liqGridW, Math.max(0, fillEndCol) * liqPitch);
      const shimmerX = shimmerActive
        ? ((t * 0.54) % 1.72) * (shimmerSpan + 140) - 70
        : -9999;

      for (let c = 0; c < liqCols; c++) {
        const px = liqStartX + c * liqPitch;
        if (px + liqCell - 1 >= w) break;

        const cMask = c & 3;
        const baseHead = fillEndCol - c;
        const afterStart = c >= fillStartCol;

        let shimmerBandOffset = 0;
        if (shimmerActive && afterStart && baseHead > -0.5) {
          const dist = Math.abs(px - shimmerX);
          if (dist < 54) {
            shimmerBandOffset =
              Math.min(7, Math.round((1 - dist / 54) * 7)) << 5;
          }
        }

        const dc = hoverOn ? (c - pointerCol) * 0.6 : 0;
        const dc2 = dc * dc;

        for (let r = 0; r < liqRows; r++) {
          const py = liqStartY + r * liqPitch;
          if (py + liqCell - 1 >= h) break;

          // Subtle breathing meniscus edge so the fill front feels genuinely fluid
          const meniscusShift =
            !isFull && allowAnimations
              ? Math.sin(t * 2.15 + r * 1.85) * 0.34 +
                Math.cos(t * 1.32 - r * 1.25) * 0.16
              : 0;
          const head = baseHead + meniscusShift;
          const isLit = hasFill && afterStart && head > 0;

          let cursorBoost = 0;
          if (hoverOn && dc2 < 28) {
            const dr = (r - pointerRow) * 1.25;
            const d2 = dc2 + dr * dr;
            if (d2 < 28) {
              cursorBoost = Math.exp(-d2 / 11) * st.hoverCurrent;
            }
          }

          let pixel = 0;
          if (isLit) {
            // Three phase-shifted interfering organic fluid currents (forward swell, counter-eddy, capillary ripple)
            const w1 = Math.sin(
              c * 0.165 -
                t * 2.05 +
                Math.sin(r * 1.15 + c * 0.048 - t * 0.92) * 1.35
            );
            const w2 = Math.cos(
              c * 0.108 +
                t * 1.32 -
                r * 0.88 +
                Math.cos(c * 0.068 - t * 0.74) * 1.15
            );
            const w3 = Math.sin(c * 0.295 - t * 2.95 + r * 1.48);
            const flow = (w1 * 0.48 + w2 * 0.34 + w3 * 0.18) * 0.5 + 0.5;
            const threshold = BAYER_THRESHOLD[((r & 3) << 2) | cMask];

            let a = flow > threshold ? 0.84 : 0.27;
            let tier = 0; // 0 = base accent, 1 = warm bright cream, 2 = hot crest

            // Luminous breathing meniscus rim at leading fill edge
            if (!isFull && !indeterminate && head < 4.5) {
              const headGlow = 1 - head / 4.5;
              const meniscusPulse =
                0.88 + 0.12 * Math.sin(t * 3.1 + r * 1.9);
              const rimAlpha = Math.min(1, (0.45 + headGlow * 0.55) * meniscusPulse);
              if (rimAlpha > a) a = rimAlpha;
              if (head < 1.8) {
                tier = 2;
              } else if (head < 3.2) {
                tier = 1;
              }
            }

            // Constructive interference warm-cream Bayer wave crests
            if (flow > threshold + 0.16 && flow > 0.65) {
              a = Math.min(1, a + 0.17);
              if (flow > 0.81) {
                tier = 2;
              } else if (tier < 1) {
                tier = 1;
              }
            }

            if (cursorBoost > 0.05) {
              a = Math.min(1, a + cursorBoost * 0.38);
              if (cursorBoost > 0.4 && tier < 1) tier = 1;
            }

            const aIdx = a >= 1 ? 31 : (a * 31 + 0.5) | 0;
            if (aIdx <= 0) continue;
            const lut =
              isError || tier === 0
                ? litShimmerLut
                : tier === 2
                ? crestShimmerLut
                : brightShimmerLut;
            pixel = lut[shimmerBandOffset | aIdx];
          } else {
            // Quiet unlit dot-matrix sockets matching the lit lattice so the whole
            // bar reads as one cohesive Halcyon dot-matrix gauge without visual glare.
            const threshold = BAYER_THRESHOLD[((r & 3) << 2) | cMask];
            let a = threshold < 0.55 ? 0.095 : 0.055;
            // Subtle reflection bleed right ahead of the liquid meniscus
            if (hasFill && afterStart && head > -3.5) {
              const bleed = Math.max(0, 1 + head / 3.5);
              a += bleed * 0.14;
            }
            if (cursorBoost > 0.08) {
              const cb = 0.12 + cursorBoost * 0.44;
              if (cb > a) a = cb;
            }
            // Gentle right-edge feather inside the rounded end-cap
            if (c > liqCols - 4) {
              a *= Math.max(0.35, (liqCols - c) / 4);
            }
            const aIdx = a >= 1 ? 15 : (a * 15 + 0.5) | 0;
            if (aIdx <= 0) continue;
            pixel = dimLut[aIdx];
          }

          // Stamp crisp 1x1 (xs) or 2x2 (sm/md/deck) dot directly into Uint32Array
          const row0 = py * w + px;
          u32[row0] = pixel;
          if (liqCell === 2) {
            u32[row0 + 1] = pixel;
            const row1 = row0 + w;
            u32[row1] = pixel;
            u32[row1 + 1] = pixel;
          }
        }
      }

      // 3. Stamp crisp quartile hairline ticks directly into buffer
      const fillPixelEnd = hasFill ? liqStartX + fillEndCol * liqPitch : -1;
      for (let i = 0; i < liqTickXs.length; i++) {
        const tx = liqTickXs[i];
        const tCol = tx <= fillPixelEnd ? tickPacked : emptyTickPacked;
        for (let y = 0; y < h; y++) {
          u32[y * w + tx] = tCol;
        }
      }

      // Single putImageData blit per frame
      ctx.putImageData(imgData, 0, 0);
    };

    /* ---------- MODE C: LUMINOUS BAYER MATRIX (REUSED ImageData + Uint32Array) ---------- */
    const innerW = Math.max(1, w - matrixSpec.padX * 2);
    const innerH = Math.max(1, h - matrixSpec.padY * 2);
    const cols = Math.max(4, Math.floor(innerW / MATRIX_PITCH));
    const rows = Math.max(2, Math.floor(innerH / MATRIX_PITCH));
    const gridW = cols * MATRIX_PITCH - (MATRIX_PITCH - MATRIX_CELL);
    const gridH = rows * MATRIX_PITCH - (MATRIX_PITCH - MATRIX_CELL);
    const startX = Math.max(0, Math.floor((w - gridW) / 2));
    const startY = Math.max(0, Math.floor((h - gridH) / 2));

    const tickCols = new Set<number>();
    if (tickPositions.length > 0 && cols >= 18) {
      for (const tp of tickPositions) {
        tickCols.add(Math.round((tp / 100) * (cols - 1)));
      }
    }

    const drawMatrixFrame = (now: number) => {
      if (!imgData || !u32 || !litShimmerLut || !crestShimmerLut || !dimLut) {
        return;
      }
      const st = animStateRef.current;

      const pctDiff = st.targetPct - st.displayPct;
      if (Math.abs(pctDiff) < 0.08 || !allowAnimations) {
        st.displayPct = st.targetPct;
      } else {
        st.displayPct += pctDiff * 0.18;
      }

      st.hoverCurrent += (st.hoverTarget - st.hoverCurrent) * 0.2;
      if (st.pointerX >= 0) {
        if (st.smoothPointerX < 0) {
          st.smoothPointerX = st.pointerX;
          st.smoothPointerY = st.pointerY;
        } else {
          st.smoothPointerX += (st.pointerX - st.smoothPointerX) * 0.22;
          st.smoothPointerY += (st.pointerY - st.smoothPointerY) * 0.22;
        }
      }

      const t = allowAnimations ? now / 1000 + st.seedOffset : 0;
      const glitchT = allowAnimations ? now / 1000 : 0;
      const sparkleBucket = Math.floor(t * 7);
      const glitchBandBucket = Math.floor(glitchT * 12);
      const glitchCellBucket = Math.floor(glitchT * 10);

      let front: number;
      if (indeterminate) {
        const sweep = 0.5 - 0.5 * Math.cos(t * 1.15);
        front = (0.14 + sweep * 0.74) * cols;
      } else {
        front = (st.displayPct / 100) * cols;
      }

      const hasFill = indeterminate || st.displayPct > 0.3;
      const isFull = !indeterminate && st.displayPct >= 99.6;

      // Update radial warm glow orb at fill front (or drifting softly when 100% full)
      if (containerRef.current) {
        const frontPx = !hasFill
          ? 0
          : isFull
          ? allowAnimations
            ? startX +
              (0.18 + 0.64 * (0.5 + 0.5 * Math.sin(t * 0.78))) * gridW
            : startX + gridW * 0.62
          : startX + Math.min(gridW, front * MATRIX_PITCH);
        containerRef.current.style.setProperty(
          "--front",
          `${frontPx.toFixed(1)}px`
        );
      }

      // Single native memset clear
      u32.fill(0);

      const pointerCol = st.smoothPointerX * cols;
      const pointerRow = st.smoothPointerY * rows;
      const hoverOn = st.hoverCurrent > 0.02 && st.smoothPointerX >= 0;

      // Inline shimmer sweep state (replaces per-frame createLinearGradient + source-atop pass)
      const shimmerActive = !isError && shouldAnimate && hasFill && front > 4;
      const shimmerSpan = startX + Math.min(gridW, front * MATRIX_PITCH);
      const shimmerX = shimmerActive
        ? ((t * 0.68) % 1.55) * (shimmerSpan + 160) - 80
        : -9999;

      for (let c = 0; c < cols; c++) {
        if (tickCols.has(c)) continue;

        const px = startX + c * MATRIX_PITCH;
        if (px + 1 >= w) break;

        const isLit = hasFill && c < front;
        const head = front - c;
        const rightEdgeFade =
          !isLit && c > cols - 5 ? Math.max(0.28, (cols - c) / 5) : 1;

        let shimmerBandOffset = 0;
        if (shimmerActive && isLit) {
          const dist = Math.abs(px - shimmerX);
          if (dist < 60) {
            shimmerBandOffset = Math.min(7, Math.round((1 - dist / 60) * 7)) << 5;
          }
        }

        const cMask = c & 3;
        const dc = hoverOn ? (c - pointerCol) * 0.55 : 0;
        const dc2 = dc * dc;

        for (let r = 0; r < rows; r++) {
          const py = startY + r * MATRIX_PITCH;
          if (py + 1 >= h) break;

          const flow = sampleMatrixPattern(st.pattern, c, r, t);
          const threshold = BAYER_THRESHOLD[((r & 3) << 2) | cMask];

          let cursorBoost = 0;
          if (hoverOn && dc2 < 36) {
            const dr = (r - pointerRow) * 1.1;
            const d2 = dc2 + dr * dr;
            if (d2 < 36) {
              cursorBoost = Math.exp(-d2 / 14) * st.hoverCurrent;
            }
          }

          let a: number;
          let isCrest = false;

          if (isLit) {
            a = flow > threshold ? 0.72 : 0.2;

            // Luminous leading edge glow (`head < 6`)
            if (!isFull && head < 6) {
              const headGlow = 1 - head / 6;
              if (headGlow > a) a = headGlow;
              if (head < 2.2) isCrest = true;
            } else if (flow > threshold + 0.26 && flow > 0.76) {
              a = a + 0.16;
              if (a > 1) a = 1;
              isCrest = true;
            }

            if (cursorBoost > 0.05) {
              a = a + cursorBoost * 0.42;
              if (a > 1) a = 1;
              if (cursorBoost > 0.35) isCrest = true;
            }
          } else {
            a = 0.07;
            if (allowAnimations && hash3(c, r, sparkleBucket) > 0.985) {
              a = 0.45;
            }
            if (cursorBoost > 0.08) {
              const cb = 0.14 + cursorBoost * 0.52;
              if (cb > a) a = cb;
            }
            a *= rightEdgeFade;
          }

          if (isError) {
            const band = hash3(0, r, glitchBandBucket) > 0.8 ? 4 : 0;
            a =
              hash3(c + band, r, glitchCellBucket) > 0.55
                ? a * 1.4
                : a * 0.35;
          }

          if (a <= 0.02) continue;

          let pixel: number;
          if (isLit) {
            const aIdx = a >= 1 ? 31 : (a * 31 + 0.5) | 0;
            if (aIdx <= 0) continue;
            pixel = (isCrest && !isError ? crestShimmerLut : litShimmerLut)[
              shimmerBandOffset | aIdx
            ];
          } else {
            const aIdx = a >= 1 ? 15 : (a * 15 + 0.5) | 0;
            if (aIdx <= 0) continue;
            pixel = dimLut[aIdx];
          }

          // Stamp 2x2 dot directly into Uint32Array (4 writes, 0 canvas draw calls)
          const row0 = py * w + px;
          u32[row0] = pixel;
          u32[row0 + 1] = pixel;
          const row1 = row0 + w;
          u32[row1] = pixel;
          u32[row1 + 1] = pixel;
        }
      }

      // Stamp subtle hairline tick dividers directly into buffer
      if (tickCols.size > 0) {
        for (const tc of tickCols) {
          const tx = startX + tc * MATRIX_PITCH + 1;
          if (tx >= 0 && tx < w) {
            for (let y = 1; y < h - 1; y++) {
              u32[y * w + tx] = tickPacked;
            }
          }
        }
      }

      // Single putImageData blit per frame
      ctx.putImageData(imgData, 0, 0);
    };

    const drawFrame = isMatrix
      ? drawMatrixFrame
      : isLiquid
      ? drawLiquidFrame
      : drawDitherFrame;

    const initialNow = performance.now();
    drawFrame(initialNow);

    if (!shouldAnimate) return;
    return subscribeTicker(drawFrame, isLiquid ? 42 : 33, initialNow);
  }, [
    needsCanvasRuntime,
    lowPerformanceMode,
    showMatrixProgressBars,
    widthPx,
    inView,
    clamped,
    color,
    size,
    resolvedMode,
    variant,
    ticksKey,
    indeterminate,
    isAnimated,
    enableAnimations,
    allowAnimations,
    prefersReducedMotion,
    highDpiCanvas,
    heightPx,
    matrixSpec.padX,
    matrixSpec.padY,
  ]);

  if (!useCanvas) {
    return (
      <div
        role="progressbar"
        aria-label={ariaLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={indeterminate ? undefined : Math.round(clamped)}
        className={cn(
          "relative w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]/80 ring-1 ring-inset ring-[var(--border-subtle)]",
          fallbackHeight,
          className
        )}
      >
        {indeterminate ? (
          allowAnimations ? (
            <div
              className="progress-indeterminate-bar h-full rounded-full"
              style={{ backgroundColor: color }}
            />
          ) : (
            <div
              className="h-full rounded-full"
              style={{ width: "45%", backgroundColor: color }}
            />
          )
        ) : (
          <div
            className={cn(
              "h-full rounded-full",
              allowAnimations &&
                "transition-[width] duration-300 ease-[var(--ease-out)]"
            )}
            style={{
              width: `${clamped}%`,
              backgroundColor: color,
            }}
          />
        )}
        {ticks?.map((t) => (
          <span
            key={t}
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 w-px bg-[var(--bg-notes-card)]/70"
            style={{ left: `${t}%` }}
          />
        ))}
      </div>
    );
  }

  const showGlow =
    (resolvedMode === "matrix" || resolvedMode === "liquid") &&
    variant !== "error" &&
    (indeterminate || clamped > 0.4);

  const isFullyCharged = !indeterminate && clamped >= 99.5;
  const glowShadow =
    resolvedMode === "matrix"
      ? isFullyCharged && showGlow
        ? `inset 0 1px 3px rgba(0, 0, 0, 0.48), 0 0 12px -4px color-mix(in srgb, ${color} 28%, transparent)`
        : "inset 0 1px 3px rgba(0, 0, 0, 0.48)"
      : resolvedMode === "liquid"
      ? isFullyCharged && showGlow
        ? `inset 0 1px 2px rgba(0, 0, 0, 0.35), 0 0 10px -3px color-mix(in srgb, ${color} 28%, transparent)`
        : "inset 0 1px 2px rgba(0, 0, 0, 0.38)"
      : undefined;

  const enablePointerHover = allowAnimations && resolvedMode !== "dither";

  return (
    <div
      ref={containerRef}
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : Math.round(clamped)}
      style={{
        height: `${heightPx}px`,
        boxShadow: glowShadow,
      }}
      onPointerMove={
        enablePointerHover
          ? (e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              if (rect.width <= 0 || rect.height <= 0) return;
              animStateRef.current.pointerX = Math.max(
                0,
                Math.min(1, (e.clientX - rect.left) / rect.width)
              );
              animStateRef.current.pointerY = Math.max(
                0,
                Math.min(1, (e.clientY - rect.top) / rect.height)
              );
              animStateRef.current.hoverTarget = 1;
            }
          : undefined
      }
      onPointerLeave={
        enablePointerHover
          ? () => {
              animStateRef.current.hoverTarget = 0;
            }
          : undefined
      }
      className={cn(
        "relative w-full overflow-hidden",
        resolvedMode === "matrix"
          ? "border border-[var(--border-hairline)] bg-[var(--bg-recessed)]"
          : resolvedMode === "liquid"
          ? "bg-white/[0.04] ring-1 ring-inset ring-white/[0.07]"
          : "bg-[var(--bg-canvas)]/85 ring-1 ring-inset ring-[var(--border-subtle)]",
        radiusClass,
        className
      )}
    >
      {showGlow && (
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full",
            size === "deck"
              ? "h-14 w-20 opacity-45 blur-xl"
              : size === "md"
              ? "h-8 w-12 opacity-40 blur-md"
              : "h-6 w-10 opacity-35 blur-md"
          )}
          style={{
            left: "var(--front, 0px)",
            background: `radial-gradient(closest-side, ${color}, transparent)`,
          }}
        />
      )}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={
          resolvedMode === "matrix" || resolvedMode === "liquid"
            ? { imageRendering: "pixelated" }
            : undefined
        }
        className="relative block h-full w-full pointer-events-none"
      />
    </div>
  );
});

/* ===========================
   MULTI-SEGMENT LED DOT-MATRIX SCANNER BAR (Income Ledger & Breakdowns)
   Bayer 4×4 ordered-dithered fluid shimmer + organic Resin/Download sparkles
   + luminous left-to-right scan sweep + bidirectional hover isolation
=========================== */

export interface DotMatrixScannerSegment {
  label: string;
  weight: number; // 0..100 share of the filled region
  color: string;
}

export interface DotMatrixScannerBarProps {
  segments: readonly DotMatrixScannerSegment[];
  /** Total filled percentage of the trough (e.g. 12..100 toward 90-pull soft pity). */
  fillPercent?: number;
  hoveredIndex: number | null;
  onHoverIndexChange: (index: number | null) => void;
  /** Increment to replay the left-to-right luminous scan sweep. */
  scanNonce?: number;
  heightPx?: number;
  className?: string;
}

export const DotMatrixScannerBar = memo(function DotMatrixScannerBar({
  segments,
  fillPercent = 100,
  hoveredIndex,
  onHoverIndexChange,
  scanNonce = 0,
  heightPx = 54,
  className,
}: DotMatrixScannerBarProps) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isVisible, setIsVisible] = useState(true);
  const scanStartMsRef = useRef<number>(
    typeof performance !== "undefined" ? performance.now() : 0
  );
  const layoutRef = useRef<Array<{ idx: number; x0: number; x1: number }>>([]);
  const hoveredRef = useRef<number | null>(hoveredIndex);
  hoveredRef.current = hoveredIndex;

  useEffect(() => {
    scanStartMsRef.current =
      typeof performance !== "undefined" ? performance.now() : 0;
  }, [scanNonce]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => setIsVisible(Boolean(entries[0]?.isIntersecting)),
      { threshold: 0.05 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const pad = 5;
    const clampedFill = Math.max(8, Math.min(100, fillPercent));

    let width = Math.max(60, Math.round(host.clientWidth));
    let height = heightPx;
    let dpr = Math.min(2, window.devicePixelRatio || 1);

    const parsedColors: [number, number, number][] = segments.map((s) =>
      parseColorToRgb(s.color, host)
    );

    const syncSize = () => {
      width = Math.max(60, Math.round(host.clientWidth));
      height = heightPx;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const cw = Math.round(width * dpr);
      const ch = Math.round(height * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
    };

    const drawRoundedRect = (
      x: number,
      y: number,
      w: number,
      h: number,
      r: number
    ) => {
      const rr = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.lineTo(x + w - rr, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
      ctx.lineTo(x + w, y + h - rr);
      ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
      ctx.lineTo(x + rr, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
      ctx.lineTo(x, y + rr);
      ctx.quadraticCurveTo(x, y, x + rr, y);
      ctx.closePath();
    };

    const drawFrame = (now: number) => {
      syncSize();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const innerW = Math.max(20, width - pad * 2);
      const innerH = Math.max(12, height - pad * 2);
      const t = enableAnimations ? now * 0.001 : 0;

      // Left-to-right scan sweep progress (0..1 over 700ms)
      const scanDuration = 700;
      const rawScan = enableAnimations
        ? Math.min(1, Math.max(0, (now - scanStartMsRef.current) / scanDuration))
        : 1;
      const scanEase = 1 - Math.pow(1 - rawScan, 3);

      // 1. Quiet unlit LED dot-matrix sockets across the full recessed trough
      const cols = Math.floor(innerW / MATRIX_PITCH);
      const rows = Math.floor(innerH / MATRIX_PITCH);
      const gridOffX = pad + Math.floor((innerW - cols * MATRIX_PITCH) / 2);
      const gridOffY = pad + Math.floor((innerH - rows * MATRIX_PITCH) / 2);

      ctx.fillStyle = "rgba(255, 255, 255, 0.055)";
      for (let r = 0; r < rows; r++) {
        const py = gridOffY + r * MATRIX_PITCH;
        for (let c = 0; c < cols; c++) {
          ctx.fillRect(gridOffX + c * MATRIX_PITCH, py, MATRIX_CELL, MATRIX_CELL);
        }
      }

      // Snap every non-zero segment to whole LED columns (min 2 columns each) so dividers
      // always fall inside the 1px dark channel BETWEEN LED columns, never mid-dot.
      const validSegs = segments
        .map((s, idx) => ({ ...s, idx, rgb: parsedColors[idx] }))
        .filter((s) => s.weight > 0);
      const totalWeight = validSegs.reduce((acc, s) => acc + s.weight, 0);
      if (totalWeight <= 0 || cols <= 0) {
        layoutRef.current = [];
        return;
      }

      const minSegCols = cols >= validSegs.length * 2 ? 2 : 1;
      const targetCols = Math.max(
        Math.min(cols, validSegs.length * minSegCols),
        Math.min(cols, Math.round(cols * (clampedFill / 100)))
      );

      const colCounts = new Array<number>(validSegs.length).fill(0);
      const locked = new Array<boolean>(validSegs.length).fill(false);
      let colsLeft = targetCols;

      while (true) {
        const unlockedWeight = validSegs.reduce(
          (acc, s, i) => (locked[i] ? acc : acc + s.weight),
          0
        );
        if (unlockedWeight <= 0) break;
        let newlyLocked = false;
        for (let i = 0; i < validSegs.length; i++) {
          if (locked[i]) continue;
          const exact = (validSegs[i].weight / unlockedWeight) * colsLeft;
          if (exact < minSegCols) {
            const grant = Math.min(minSegCols, Math.max(0, colsLeft));
            colCounts[i] = grant;
            locked[i] = true;
            colsLeft -= grant;
            newlyLocked = true;
          }
        }
        if (!newlyLocked) break;
      }

      const unlockedWeight = validSegs.reduce(
        (acc, s, i) => (locked[i] ? acc : acc + s.weight),
        0
      );
      const remainders: Array<{ i: number; frac: number }> = [];
      let assignedUnlocked = 0;
      for (let i = 0; i < validSegs.length; i++) {
        if (locked[i]) continue;
        const exact =
          unlockedWeight > 0 ? (validSegs[i].weight / unlockedWeight) * colsLeft : 0;
        const floored = Math.max(minSegCols, Math.floor(exact));
        colCounts[i] = floored;
        assignedUnlocked += floored;
        remainders.push({ i, frac: exact - Math.floor(exact) });
      }
      let surplus = colsLeft - assignedUnlocked;
      remainders.sort((a, b) => b.frac - a.frac);
      for (let k = 0; k < remainders.length && surplus > 0; k++) {
        colCounts[remainders[k].i] += 1;
        surplus -= 1;
      }
      if (surplus < 0) {
        for (let k = remainders.length - 1; k >= 0 && surplus < 0; k--) {
          const idx = remainders[k].i;
          if (colCounts[idx] > minSegCols) {
            colCounts[idx] -= 1;
            surplus += 1;
          }
        }
      }

      let cursorCol = 0;
      const boxes: Array<{
        idx: number;
        colStart: number;
        colEnd: number;
        x0: number;
        x1: number;
        rgb: [number, number, number];
      }> = [];
      for (let i = 0; i < validSegs.length; i++) {
        const spanCols = colCounts[i];
        if (spanCols <= 0) continue;
        const colStart = cursorCol;
        const colEnd = Math.min(cols, colStart + spanCols);
        const x0 = gridOffX + colStart * MATRIX_PITCH;
        const x1 = gridOffX + colEnd * MATRIX_PITCH;
        boxes.push({
          idx: validSegs[i].idx,
          colStart,
          colEnd,
          x0,
          x1,
          rgb: validSegs[i].rgb,
        });
        cursorCol = colEnd;
      }
      layoutRef.current = boxes.map((b) => ({ idx: b.idx, x0: b.x0, x1: b.x1 }));

      const filledTotalW = Math.max(0, cursorCol * MATRIX_PITCH - 1);
      const sweepFrontX = gridOffX + filledTotalW * scanEase;

      const activeHover = hoveredRef.current;

      // Clip flush lit segments cleanly inside the rounded trough field
      ctx.save();
      drawRoundedRect(gridOffX, pad, Math.max(2, sweepFrontX - gridOffX), innerH, 5);
      ctx.clip();

      for (let bi = 0; bi < boxes.length; bi++) {
        const box = boxes[bi];
        if (box.x0 >= sweepFrontX) continue;
        // Stop visual fill at box.x1 - 1 so the trailing 1px channel between LED columns stays clean
        const segRightX = Math.max(box.x0, box.x1 - 1);
        const visX1 = Math.min(segRightX, sweepFrontX);
        const visW = visX1 - box.x0;
        if (visW < 1) continue;

        const isFocused = activeHover === box.idx;
        const isDimmed = activeHover !== null && activeHover !== box.idx;
        const [r, g, b] = box.rgb;
        const brightRgb = mixRgb(box.rgb, [255, 250, 240], 0.56);
        const sparkleRgb = mixRgb(box.rgb, [255, 252, 246], 0.86);
        const alphaScale = isDimmed ? 0.22 : isFocused ? 1.18 : 1.0;

        // Soft vertical phosphor depth gradient (darker at top, luminous warm glow near center/bottom)
        const wash = ctx.createLinearGradient(0, pad, 0, pad + innerH);
        const baseWash = isFocused ? 0.22 : isDimmed ? 0.035 : 0.11;
        wash.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${(baseWash * 0.55).toFixed(3)})`);
        wash.addColorStop(0.58, `rgba(${r}, ${g}, ${b}, ${baseWash.toFixed(3)})`);
        wash.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${(baseWash * 1.25).toFixed(3)})`);
        ctx.fillStyle = wash;
        ctx.fillRect(box.x0, pad, visW, innerH);

        // Organic per-cell breathing starlight + soft dither falloff over exact whole LED columns
        for (let row = 0; row < rows; row++) {
          const py = gridOffY + row * MATRIX_PITCH;
          const vNorm = rows > 1 ? row / (rows - 1) : 0.5;
          // Gentle organic vertical luminance curve (slightly richer in lower-mid, softer at edges)
          const verticalDepth = 0.62 + Math.sin(vNorm * Math.PI) * 0.38;

          for (let col = box.colStart; col < box.colEnd; col++) {
            const px = gridOffX + col * MATRIX_PITCH;
            if (px >= visX1) break;

            // Independent per-dot seed so dots breathe organically instead of marching in uniform waves
            const seedA = hash3(col, row, 19);
            const seedB = hash3(col, row, 53);
            const bayer = BAYER_THRESHOLD[((row & 3) << 2) | (col & 3)];

            // Leading sweep spark burst right behind the scan head
            const distFromSweep = rawScan < 1 ? sweepFrontX - px : 999;
            if (distFromSweep >= 0 && distFromSweep < 20 && seedA > 0.32) {
              const hot = 1 - distFromSweep / 20;
              ctx.fillStyle = `rgba(255, 252, 246, ${(0.45 + hot * 0.55).toFixed(3)})`;
              ctx.fillRect(px, py, MATRIX_CELL, MATRIX_CELL);
              continue;
            }

            // Smooth individual breathing cycle per dot (slow, natural, shiny)
            const speed = 0.9 + seedA * 1.9;
            const pulse = 0.5 + 0.5 * Math.sin(t * speed + seedB * Math.PI * 2);
            const sparklePeak = Math.pow(pulse, 5.5);

            // Crisp shiny starlight sparkle glints (~7% of dots peaking organically at any instant)
            const glintGate = isFocused ? 0.55 : 0.70;
            if (!isDimmed && seedA > 0.42 && sparklePeak > glintGate) {
              const gStrength = (sparklePeak - glintGate) / (1 - glintGate);
              const gAlpha = Math.min(1, (0.58 + gStrength * 0.42) * alphaScale);
              ctx.fillStyle = `rgba(${sparkleRgb[0]}, ${sparkleRgb[1]}, ${sparkleRgb[2]}, ${gAlpha.toFixed(3)})`;
              ctx.fillRect(px, py, MATRIX_CELL, MATRIX_CELL);
              continue;
            }

            // Soft organic dither density modulated by per-dot hash + vertical depth (zero banding)
            const organicDensity =
              verticalDepth * (0.58 + 0.42 * (0.45 * seedA + 0.55 * pulse));
            if (organicDensity > bayer * 0.88) {
              const lift = Math.max(0, pulse - 0.55) * 0.5;
              const lr = Math.round(r + (brightRgb[0] - r) * lift);
              const lg = Math.round(g + (brightRgb[1] - g) * lift);
              const lb = Math.round(b + (brightRgb[2] - b) * lift);
              const la = Math.min(
                0.92,
                (0.30 + organicDensity * 0.48) * alphaScale
              );
              ctx.fillStyle = `rgba(${lr}, ${lg}, ${lb}, ${la.toFixed(3)})`;
              ctx.fillRect(px, py, MATRIX_CELL, MATRIX_CELL);
            } else {
              const la = Math.min(0.32, 0.14 * alphaScale);
              ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${la.toFixed(3)})`;
              ctx.fillRect(px, py, MATRIX_CELL, MATRIX_CELL);
            }
          }
        }

        // Crisp 1px dark channel divider sitting strictly BETWEEN LED columns
        if (bi > 0 && box.x0 < sweepFrontX) {
          ctx.fillStyle = "rgba(11, 11, 14, 0.88)";
          ctx.fillRect(box.x0 - 1, pad, 1, innerH);
        }

        // Subtle crisp top hairline accent ONLY on the actively hovered segment
        if (isFocused) {
          ctx.fillStyle = `rgba(${brightRgb[0]}, ${brightRgb[1]}, ${brightRgb[2]}, 0.88)`;
          ctx.fillRect(box.x0, pad, visW, 1.5);
        }
      }

      // 3. Soft white-tinted leading scan edge during initial sweep
      if (rawScan < 0.995 && enableAnimations) {
        const beamGrad = ctx.createLinearGradient(
          sweepFrontX - 18,
          0,
          sweepFrontX + 2,
          0
        );
        beamGrad.addColorStop(0, "rgba(255,252,246,0)");
        beamGrad.addColorStop(0.78, "rgba(255,252,246,0.34)");
        beamGrad.addColorStop(1, "rgba(255,252,246,0.82)");
        ctx.fillStyle = beamGrad;
        ctx.fillRect(Math.max(gridOffX, sweepFrontX - 18), pad, 20, innerH);
      }

      ctx.restore();
    };

    let resizeRafId: number | null = null;
    const ro = new ResizeObserver(() => {
      if (resizeRafId !== null) return;
      resizeRafId = window.requestAnimationFrame(() => {
        resizeRafId = null;
        drawFrame(performance.now());
      });
    });
    ro.observe(host);

    drawFrame(performance.now());

    if (!enableAnimations || !isVisible) {
      return () => {
        ro.disconnect();
        if (resizeRafId !== null) window.cancelAnimationFrame(resizeRafId);
      };
    }

    const unsub = subscribeTicker(drawFrame, 42, performance.now()); // ~24fps silky LED shimmer, 0% CPU when hidden/offscreen
    return () => {
      unsub();
      ro.disconnect();
      if (resizeRafId !== null) window.cancelAnimationFrame(resizeRafId);
    };
  }, [segments, fillPercent, enableAnimations, showDitherTextures, isVisible, heightPx, scanNonce]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = hostRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const hit = layoutRef.current.find((b) => x >= b.x0 && x < b.x1);
    onHoverIndexChange(hit ? hit.idx : null);
  };

  if (!showDitherTextures) {
    // Crisp flat fallback when dither textures are disabled in Settings
    const totalW = segments.reduce((a, s) => a + Math.max(0, s.weight), 0) || 1;
    return (
      <div
        className={cn(
          "relative flex h-[10px] w-full overflow-hidden rounded-full bg-white/[0.06] gap-[2px]",
          className
        )}
        onMouseLeave={() => onHoverIndexChange(null)}
      >
        {segments.map((seg, idx) => {
          const w = (Math.max(0, seg.weight) / totalW) * Math.min(100, fillPercent);
          if (w <= 0) return null;
          const isDimmed = hoveredIndex !== null && hoveredIndex !== idx;
          return (
            <button
              key={seg.label}
              type="button"
              onMouseEnter={() => onHoverIndexChange(idx)}
              style={{ width: `${w}%`, backgroundColor: seg.color }}
              className={cn(
                "h-full min-w-[4px] first:rounded-l-full last:rounded-r-full transition-opacity duration-150",
                isDimmed ? "opacity-25" : "opacity-100"
              )}
            />
          );
        })}
      </div>
    );
  }

  return (
    <div
      ref={hostRef}
      style={{ height: heightPx }}
      onPointerMove={handlePointerMove}
      onPointerLeave={() => onHoverIndexChange(null)}
      className={cn(
        "relative w-full overflow-hidden rounded-xl border border-white/[0.08] bg-[#0b0b0e] cursor-crosshair select-none",
        className
      )}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={{ imageRendering: "pixelated" }}
        className="block h-full w-full pointer-events-none"
      />
    </div>
  );
});
