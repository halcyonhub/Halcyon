import { memo, useEffect, useRef, useState } from "react";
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
   * - `"liquid"` (stamina/energy gauges only): matte, understated drifting Bayer-dither
   *   fluid current with a softly breathing meniscus edge (no gloss, no bubbles).
   * - `"matrix"` (default for `deck`): 13-row Halcyon Aurora Tide LED matrix for setup decks.
   */
  mode?: DotMatrixBarMode;
  /** Visual pattern variant (`error` renders crimson static scatter in matrix mode). */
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

const SLIM_SPECS: Record<
  DotMatrixBarSize,
  { heightPx: number; radiusClass: string; simpleHeight: string }
> = {
  xs: { heightPx: 6, radiusClass: "rounded-full", simpleHeight: "h-1.5" },
  sm: { heightPx: 9, radiusClass: "rounded-full", simpleHeight: "h-[7px]" },
  md: { heightPx: 12, radiusClass: "rounded-full", simpleHeight: "h-2" },
  deck: { heightPx: 16, radiusClass: "rounded-lg", simpleHeight: "h-2.5" },
};

const MATRIX_SPECS: Record<
  DotMatrixBarSize,
  {
    heightPx: number;
    rows: number;
    dotSize: number;
    colPitch: number;
    padX: number;
    padY: number;
    radiusClass: string;
    simpleHeight: string;
  }
> = {
  xs: {
    heightPx: 10,
    rows: 2,
    dotSize: 2,
    colPitch: 3.5,
    padX: 2.5,
    padY: 2,
    radiusClass: "rounded-[4px]",
    simpleHeight: "h-1.5",
  },
  sm: {
    heightPx: 20,
    rows: 5,
    dotSize: 2,
    colPitch: 3.5,
    padX: 4,
    padY: 3,
    radiusClass: "rounded-[6px]",
    simpleHeight: "h-[7px]",
  },
  md: {
    heightPx: 28,
    rows: 7,
    dotSize: 2,
    colPitch: 3.75,
    padX: 5,
    padY: 3.5,
    radiusClass: "rounded-[7px]",
    simpleHeight: "h-2",
  },
  deck: {
    heightPx: 54,
    rows: 13,
    dotSize: 2,
    colPitch: 3.75,
    padX: 6,
    padY: 5,
    radiusClass: "rounded-[8px]",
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

function cellHash(c: number, r: number): number {
  let n = Math.imul(c + 17, 374761393) ^ Math.imul(r + 31, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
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
   SHARED GLOBAL TICKER (~30fps, 0% CPU when hidden/offscreen)
=========================== */

type TickListener = (now: number) => void;
const tickListeners = new Set<TickListener>();
let sharedRafId: number | null = null;
let lastTickMs = 0;
let visibilityBound = false;

function pumpTicker(now: number) {
  if (tickListeners.size === 0 || document.visibilityState === "hidden") {
    sharedRafId = null;
    return;
  }
  if (now - lastTickMs >= 32) {
    lastTickMs = now;
    for (const fn of tickListeners) {
      fn(now);
    }
  }
  sharedRafId = window.requestAnimationFrame(pumpTicker);
}

function ensureTickerRunning() {
  if (typeof window === "undefined") return;
  if (!visibilityBound) {
    visibilityBound = true;
    document.addEventListener("visibilitychange", () => {
      if (
        document.visibilityState === "visible" &&
        tickListeners.size > 0 &&
        sharedRafId === null
      ) {
        sharedRafId = window.requestAnimationFrame(pumpTicker);
      }
    });
  }
  if (
    sharedRafId === null &&
    tickListeners.size > 0 &&
    document.visibilityState !== "hidden"
  ) {
    sharedRafId = window.requestAnimationFrame(pumpTicker);
  }
}

function subscribeTicker(fn: TickListener): () => void {
  tickListeners.add(fn);
  ensureTickerRunning();
  return () => {
    tickListeners.delete(fn);
    if (tickListeners.size === 0 && sharedRafId !== null) {
      window.cancelAnimationFrame(sharedRafId);
      sharedRafId = null;
    }
  };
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
  const { showMatrixProgressBars, enableAnimations, highDpiCanvas } =
    useVisualPrefs();
  const clamped = Math.max(
    0,
    Math.min(100, Number.isFinite(percent) ? percent : 0)
  );
  const resolvedMode: DotMatrixBarMode =
    mode ?? (size === "deck" ? "matrix" : "dither");
  const isAnimated =
    animated ?? (resolvedMode === "liquid" || resolvedMode === "matrix" || indeterminate);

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

  const animStateRef = useRef({
    displayPct: clamped,
    targetPct: clamped,
    pointerX: -1,
    pointerY: 0.5,
    smoothPointerX: -1,
    smoothPointerY: 0.5,
    hoverTarget: 0,
    hoverCurrent: 0,
    seedOffset: Math.random() * 14,
  });
  animStateRef.current.targetPct = clamped;

  useEffect(() => {
    if (!showMatrixProgressBars) return;
    const node = containerRef.current;
    if (!node) return;
    const update = () => {
      const w = Math.floor(node.clientWidth);
      if (w > 0) setWidthPx((prev) => (prev === w ? prev : w));
    };
    update();

    const ro =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    ro?.observe(node);

    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              const entry = entries[0];
              if (entry) setInView(entry.isIntersecting);
            },
            { rootMargin: "80px" }
          )
        : null;
    io?.observe(node);

    return () => {
      ro?.disconnect();
      io?.disconnect();
    };
  }, [showMatrixProgressBars]);

  useEffect(() => {
    if (!showMatrixProgressBars || widthPx <= 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = highDpiCanvas ? Math.min(window.devicePixelRatio || 1, 2) : 1;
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
    const brightRgb = mixRgb(baseRgb, cream, 0.4);
    const hotRgb = mixRgb(baseRgb, cream, 0.68);
    const dimRgb = mixRgb(baseRgb, [18, 18, 22], 0.56);

    const tickPositions = ticksKey
      ? ticksKey
          .split(",")
          .map((s) => Number(s))
          .filter((n) => Number.isFinite(n) && n > 2 && n < 98)
      : [];

    const shouldAnimate =
      enableAnimations && (isAnimated || indeterminate) && inView;
    const isError = variant === "error";

    /* ---------- MODE A: CALM MATTE DITHER BAR (NON-STAMINA) ---------- */
    const drawDitherFrame = (now: number) => {
      const st = animStateRef.current;
      const pctDiff = st.targetPct - st.displayPct;
      if (Math.abs(pctDiff) < 0.08 || !enableAnimations) {
        st.displayPct = st.targetPct;
      } else {
        st.displayPct += pctDiff * 0.22;
      }

      const t = now / 1000 + st.seedOffset;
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
        const featherW = isFull ? 0 : Math.min(10, Math.max(4, (cEnd - cStart) * 0.25));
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
              // Very subtle matte tonal grain + optional quiet pulse for active downloads
              let pulse = 0;
              if (isAnimated && enableAnimations) {
                const wavePos = cStart + ((t * 58) % Math.max(24, cEnd - cStart + 28)) - 14;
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
              // Halftone Bayer dissolve across the leading edge
              const frac = 1 - (px - solidEnd) / Math.max(1, cEnd - solidEnd + 2);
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

    /* ---------- MODE B: MATTE LIQUID-DITHER STAMINA BAR ---------- */
    const drawLiquidFrame = (now: number) => {
      const st = animStateRef.current;

      const pctDiff = st.targetPct - st.displayPct;
      if (Math.abs(pctDiff) < 0.08 || !enableAnimations) {
        st.displayPct = st.targetPct;
      } else {
        st.displayPct += pctDiff * 0.14;
      }

      st.hoverCurrent += (st.hoverTarget - st.hoverCurrent) * 0.14;
      if (st.pointerX >= 0) {
        if (st.smoothPointerX < 0) {
          st.smoothPointerX = st.pointerX;
          st.smoothPointerY = st.pointerY;
        } else {
          st.smoothPointerX += (st.pointerX - st.smoothPointerX) * 0.18;
          st.smoothPointerY += (st.pointerY - st.smoothPointerY) * 0.18;
        }
      }

      const t = now / 1000 + st.seedOffset;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const cell = h <= 7 ? 1.5 : 2;
      const gCols = Math.ceil(w / cell);
      const gRows = Math.ceil(h / cell);
      const fillX = (st.displayPct / 100) * w;
      const hasFill = st.displayPct > 0.4;
      const isFull = st.displayPct >= 99.4;

      if (hasFill) {
        // Every pixel inside the matte stamina bar is quantized onto Halcyon's 4x4 Bayer grid
        // with slow, understated drifting fluid-density currents — zero plastic gloss, zero cartoon bubbles!
        const featherPx = isFull ? 0 : Math.min(12, Math.max(5, w * 0.03));
        const maxCol = Math.min(gCols, Math.ceil((fillX + featherPx + 2) / cell));

        for (let r = 0; r < gRows; r++) {
          const py = r * cell;
          const yn = (py + cell * 0.5) / Math.max(1, h); // 0..1 top to bottom

          // Whisper-subtle organic breathing meniscus displacement along vertical axis
          const meniscusShift = isFull
            ? 0
            : Math.sin(yn * Math.PI * 1.4 - t * 1.35) * (h <= 7 ? 0.9 : 1.5) +
              Math.cos(yn * Math.PI * 2.2 + t * 0.85) * 0.55;
          const rowEdgeX = fillX + meniscusShift;

          for (let c = 0; c < maxCol; c++) {
            const px = c * cell;
            const bayer = BAYER_4X4[r & 3][c & 3];
            const distFromEdge = rowEdgeX - px; // > 0 inside liquid, < 0 past edge

            // Slow, meditative horizontal liquid current (smooth sine interference)
            const current1 = Math.sin(px * 0.042 - t * 0.95 + yn * 1.9);
            const current2 = Math.cos(px * 0.072 - t * 1.35 - yn * 2.4);
            const fluidField = 0.5 + 0.5 * (current1 * 0.6 + current2 * 0.4); // 0..1

            // Subtle cursor proximity warmth (never harsh)
            let hoverTone = 0;
            if (st.hoverCurrent > 0.02 && st.smoothPointerX >= 0) {
              const dx = px - st.smoothPointerX * w;
              if (Math.abs(dx) < 52) {
                hoverTone = Math.exp(-(dx * dx) / 620) * st.hoverCurrent * 0.35;
              }
            }

            if (distFromEdge >= featherPx * 0.45) {
              // Inside matte liquid body: subtle Bayer-dithered fluid tonal currents
              const shade = fluidField + hoverTone;
              // Base matte fill tone with delicate dithered current bands
              if (shade > 0.62 + bayer * 0.36) {
                ctx.fillStyle = `rgba(${softLiftRgb[0]}, ${softLiftRgb[1]}, ${softLiftRgb[2]}, 0.94)`;
              } else if (shade < 0.34 - bayer * 0.24) {
                ctx.fillStyle = `rgba(${deepRgb[0]}, ${deepRgb[1]}, ${deepRgb[2]}, 0.86)`;
              } else {
                ctx.fillStyle = `rgba(${baseRgb[0]}, ${baseRgb[1]}, ${baseRgb[2]}, 0.88)`;
              }
              ctx.fillRect(px, py, cell, cell);
            } else if (distFromEdge > -featherPx * 0.75) {
              // Soft Bayer-dithered breathing liquid frontier (dissolves organically into track)
              const tEdge =
                (distFromEdge + featherPx * 0.75) / (featherPx * 1.2); // 0..1
              const waveDensity = tEdge * (0.82 + fluidField * 0.32);
              if (waveDensity > bayer * 0.96) {
                const isCrest = tEdge > 0.45 && tEdge < 0.82;
                const rgb = isCrest ? softLiftRgb : baseRgb;
                const alpha = Math.min(0.92, 0.32 + tEdge * 0.62);
                ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.toFixed(3)})`;
                ctx.fillRect(px, py, cell, cell);
              }
            }
          }
        }
      }

      // Quiet recessed halftone texture in empty portion of the stamina track
      const emptyStartCol = hasFill
        ? Math.max(0, Math.ceil((fillX + 5) / cell))
        : 0;
      for (let c = emptyStartCol; c < gCols; c += 2) {
        const px = c * cell;
        for (let r = 0; r < gRows; r += 2) {
          const bayer = BAYER_4X4[r & 3][c & 3];
          ctx.fillStyle = `rgba(242, 237, 228, ${(0.032 + bayer * 0.022).toFixed(3)})`;
          ctx.fillRect(px, r * cell, cell, cell);
        }
      }

      // Clean subtle quartile hairline dividers (matches Cozy Dark aesthetic)
      for (const tickPct of tickPositions) {
        const tx = Math.round((tickPct / 100) * w);
        ctx.fillStyle = "rgba(18, 17, 21, 0.68)";
        ctx.fillRect(tx, 0, 1, h);
      }
    };

    /* ---------- MODE C: HALCYON AURORA TIDE MATRIX (SETUP DECKS) ---------- */
    const innerW = Math.max(1, w - matrixSpec.padX * 2);
    const cols = Math.max(
      4,
      Math.floor(
        (innerW + (matrixSpec.colPitch - matrixSpec.dotSize)) /
          matrixSpec.colPitch
      )
    );
    const gridW = (cols - 1) * matrixSpec.colPitch + matrixSpec.dotSize;
    const startX = (w - gridW) / 2;
    const rows = matrixSpec.rows;
    const rowPitch =
      rows > 1
        ? (h - matrixSpec.padY * 2 - matrixSpec.dotSize) / (rows - 1)
        : 0;
    const startY =
      rows > 1 ? matrixSpec.padY : (h - matrixSpec.dotSize) / 2;
    const dot = matrixSpec.dotSize;

    const tickCols = new Set<number>();
    if (tickPositions.length > 0 && cols >= 18) {
      for (const tp of tickPositions) {
        tickCols.add(Math.round((tp / 100) * (cols - 1)));
      }
    }

    const drawMatrixFrame = (now: number) => {
      const st = animStateRef.current;

      const pctDiff = st.targetPct - st.displayPct;
      if (Math.abs(pctDiff) < 0.08 || !enableAnimations) {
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

      const t = now / 1000 + st.seedOffset;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      let fillFloat: number;
      if (indeterminate) {
        const sweep = 0.5 - 0.5 * Math.cos(t * 1.15);
        fillFloat = (0.14 + sweep * 0.74) * cols;
      } else {
        fillFloat = (st.displayPct / 100) * cols;
      }

      const edgeX = startX + Math.min(gridW, (fillFloat / cols) * gridW);

      if (indeterminate || st.displayPct > 0.5) {
        const bleedW = Math.max(26, Math.min(92, gridW * 0.22));
        const glow = ctx.createLinearGradient(
          edgeX - bleedW * 0.35,
          0,
          edgeX + bleedW,
          0
        );
        glow.addColorStop(
          0,
          `rgba(${baseRgb[0]}, ${baseRgb[1]}, ${baseRgb[2]}, 0)`
        );
        glow.addColorStop(
          0.26,
          `rgba(${baseRgb[0]}, ${baseRgb[1]}, ${baseRgb[2]}, ${
            isError ? 0.14 : 0.2
          })`
        );
        glow.addColorStop(
          0.55,
          `rgba(${baseRgb[0]}, ${baseRgb[1]}, ${baseRgb[2]}, ${
            isError ? 0.05 : 0.08
          })`
        );
        glow.addColorStop(
          1,
          `rgba(${baseRgb[0]}, ${baseRgb[1]}, ${baseRgb[2]}, 0)`
        );
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, w, h);
      }

      const pointerCol = st.smoothPointerX * cols;
      const pointerRow = st.smoothPointerY * rows;
      const hoverOn = st.hoverCurrent > 0.02 && st.smoothPointerX >= 0;

      for (let c = 0; c < cols; c++) {
        if (tickCols.has(c)) {
          const tx = Math.round(startX + c * matrixSpec.colPitch + dot / 2);
          ctx.fillStyle = "rgba(12, 11, 14, 0.72)";
          ctx.fillRect(tx - 0.5, 1, 1, h - 2);
          continue;
        }

        const x = startX + c * matrixSpec.colPitch;
        const colDistToEdge = fillFloat - (c + 0.5);
        const isFilled =
          colDistToEdge >= 0 && (indeterminate || st.displayPct > 0.2);
        const rightEdgeFade =
          c > cols - 5 ? Math.max(0.28, (cols - c) / 5) : 1;

        for (let r = 0; r < rows; r++) {
          const y = startY + r * rowPitch;
          const bayer = BAYER_4X4[r & 3][c & 3];
          const yNorm = rows > 1 ? (r / (rows - 1)) * 2 - 1 : 0;

          let cursorBoost = 0;
          if (hoverOn) {
            const dc = (c - pointerCol) * 0.55;
            const dr = (r - pointerRow) * 1.1;
            const d2 = dc * dc + dr * dr;
            if (d2 < 36) {
              cursorBoost = Math.exp(-d2 / 14) * st.hoverCurrent;
            }
          }

          if (isFilled) {
            if (isError) {
              const hCell = cellHash(c, r);
              const flicker =
                0.5 +
                0.5 *
                  Math.sin(
                    t * (2.6 + ((hCell * 5) % 3.2)) + hCell * 87.3 + c * 0.3
                  );
              const density = hCell * 0.68 + flicker * 0.32 + cursorBoost * 0.3;

              if (density > 0.78) {
                const rgb = density > 0.9 ? hotRgb : brightRgb;
                const alpha = Math.min(0.96, 0.62 + (density - 0.78) * 1.6);
                ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.toFixed(3)})`;
              } else if (density > 0.52) {
                const alpha = 0.24 + (density - 0.52) * 1.15;
                ctx.fillStyle = `rgba(${baseRgb[0]}, ${baseRgb[1]}, ${baseRgb[2]}, ${alpha.toFixed(3)})`;
              } else {
                const alpha = 0.08 + bayer * 0.07;
                ctx.fillStyle = `rgba(${dimRgb[0]}, ${dimRgb[1]}, ${dimRgb[2]}, ${alpha.toFixed(3)})`;
              }
              ctx.fillRect(x, y, dot, dot);
            } else {
              // Halcyon Aurora Tide: organic drifting diagonal aurora swells quantized through 4x4 Bayer dither
              const isLeadingCol =
                (indeterminate || st.displayPct < 99.6) && colDistToEdge < 1.15;
              const nearEdge =
                (indeterminate || st.displayPct < 99.6) && colDistToEdge < 3.6;

              const warp = Math.sin(r * 0.44 + t * 0.92 + c * 0.04) * 1.45;
              const swell1 = 0.5 + 0.5 * Math.sin(c * 0.145 - t * 2.15 + warp);
              const swell2 = 0.5 + 0.5 * Math.cos(c * 0.085 + r * 0.32 - t * 1.35);
              const ribbon = 0.5 + 0.5 * Math.sin(c * 0.06 - r * 0.36 - t * 1.6);

              const rawWave = swell1 * 0.52 + swell2 * 0.3 + ribbon * 0.18;
              const thresholded =
                rawWave * 1.15 - bayer * 0.46 + cursorBoost * 0.35;

              let rgb = baseRgb;
              let alpha: number;

              if (isLeadingCol) {
                rgb = mixRgb(brightRgb, hotRgb, 0.55 + bayer * 0.34);
                alpha = 0.9 + 0.1 * (1 - Math.abs(yNorm) * 0.25);
              } else if (nearEdge) {
                const edgeK = Math.max(0, 1 - colDistToEdge / 3.6);
                const intensity = Math.max(thresholded, 0.44 + edgeK * 0.5);
                rgb = mixRgb(
                  baseRgb,
                  hotRgb,
                  edgeK * 0.5 + Math.max(0, intensity - 0.65) * 0.42
                );
                alpha = Math.min(0.96, 0.36 + intensity * 0.6);
              } else if (thresholded > 0.58) {
                const crest = Math.min(1, (thresholded - 0.58) / 0.48);
                rgb = mixRgb(baseRgb, brightRgb, 0.18 + crest * 0.58);
                alpha = Math.min(0.96, 0.68 + crest * 0.28);
              } else if (thresholded > 0.22) {
                const mid = (thresholded - 0.22) / 0.36;
                rgb = baseRgb;
                alpha = 0.36 + mid * 0.34;
              } else {
                rgb = mixRgb(dimRgb, baseRgb, 0.38);
                alpha = 0.22 + Math.max(0, thresholded) * 0.38;
              }

              if (cursorBoost > 0.05) {
                rgb = mixRgb(rgb, hotRgb, cursorBoost * 0.5);
                alpha = Math.min(1, alpha + cursorBoost * 0.32);
              }

              ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.toFixed(3)})`;
              ctx.fillRect(x, y, dot, dot);
            }
          } else {
            const distAhead = -colDistToEdge;
            const bleedCols = Math.max(5, cols * 0.16);
            const bleed =
              (indeterminate || st.displayPct > 0.5) && distAhead < bleedCols
                ? Math.pow(1 - distAhead / bleedCols, 2.1)
                : 0;

            const hCell = cellHash(c, r);
            const isStar = hCell > 0.962;
            const twinkle = isStar
              ? Math.pow(
                  0.5 +
                    0.5 *
                      Math.sin(
                        t * (1.1 + ((hCell * 9) % 1.6)) + hCell * 131.7
                      ),
                  3.2
                )
              : 0;

            if (isStar && twinkle > 0.18) {
              const starRgb = isError
                ? mixRgb(baseRgb, cream, 0.35)
                : bleed > 0.25
                ? mixRgb(baseRgb, cream, 0.65)
                : cream;
              const starAlpha = (0.18 + twinkle * 0.62) * rightEdgeFade;
              ctx.fillStyle = `rgba(${starRgb[0]}, ${starRgb[1]}, ${starRgb[2]}, ${starAlpha.toFixed(3)})`;
            } else if (cursorBoost > 0.08) {
              const rgb = mixRgb(baseRgb, brightRgb, cursorBoost * 0.45);
              const alpha = (0.14 + cursorBoost * 0.56) * rightEdgeFade;
              ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.toFixed(3)})`;
            } else if (bleed > 0.05 && !isError) {
              const alpha =
                (0.09 + bleed * 0.3 + bayer * 0.04) * rightEdgeFade;
              ctx.fillStyle = `rgba(${baseRgb[0]}, ${baseRgb[1]}, ${baseRgb[2]}, ${alpha.toFixed(3)})`;
            } else {
              const baseUnlit = (0.064 + bayer * 0.03) * rightEdgeFade;
              ctx.fillStyle = `rgba(242, 237, 228, ${baseUnlit.toFixed(3)})`;
            }
            ctx.fillRect(x, y, dot, dot);
          }
        }
      }
    };

    const drawFrame =
      resolvedMode === "matrix"
        ? drawMatrixFrame
        : resolvedMode === "liquid"
        ? drawLiquidFrame
        : drawDitherFrame;

    drawFrame(performance.now());

    if (!shouldAnimate) return;
    return subscribeTicker(drawFrame);
  }, [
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
    highDpiCanvas,
    heightPx,
    matrixSpec.rows,
    matrixSpec.dotSize,
    matrixSpec.colPitch,
    matrixSpec.padX,
    matrixSpec.padY,
  ]);

  if (!showMatrixProgressBars) {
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
          <div
            className="progress-indeterminate-bar h-full rounded-full"
            style={{ backgroundColor: color }}
          />
        ) : (
          <div
            className="h-full rounded-full transition-[width] duration-300 ease-[var(--ease-out)]"
            style={{
              width: `${clamped}%`,
              backgroundColor: color,
              boxShadow: "inset 0 1px 0 rgba(255, 255, 255, 0.22)",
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

  return (
    <div
      ref={containerRef}
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : Math.round(clamped)}
      style={{ height: `${heightPx}px` }}
      onPointerMove={
        resolvedMode !== "dither"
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
        resolvedMode !== "dither"
          ? () => {
              animStateRef.current.hoverTarget = 0;
            }
          : undefined
      }
      className={cn(
        "relative w-full overflow-hidden",
        resolvedMode === "matrix"
          ? "bg-[var(--bg-canvas)]/95 ring-1 ring-inset ring-[var(--border-hairline)] shadow-[inset_0_1px_3px_rgba(0,0,0,0.55)]"
          : "bg-[var(--bg-canvas)]/85 ring-1 ring-inset ring-[var(--border-subtle)]",
        radiusClass,
        className
      )}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="block h-full w-full pointer-events-none"
      />
    </div>
  );
});
