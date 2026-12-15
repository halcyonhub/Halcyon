import { memo, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTheme } from "../../lib/theme";

/* ============================================================================
   DotMatrixDitherBar: Optimized web port of Halcyon's real app DotMatrixBar
   - Uses packed Uint32Array ImageData + 1 KB precomputed Shimmer/Alpha LUTs
     (0 per-cell rgba() strings, 0 fillRect loops, 1 putImageData blit/frame).
   - Shared global requestAnimationFrame ticker + IntersectionObserver offscreen
     gating -> smooth 60 FPS when visible & animating, 0.0% CPU off-screen/static.
   - "matrix" mode: real Halcyon PITCH=3, CELL=2 domain-warped fluid wave LED
     matrix with Bayer 4x4 thresholds, luminous leading front, traveling shimmer,
     subtle idle star sparkles, and interactive pointer hover glow.
   - "dither" mode: calm matte Halcyon 4x4 Bayer halftone bar with feathered
     dither tip and crisp dark hairline divider ticks (soft pity markers).
   ============================================================================ */
const BAYER_THRESHOLD = [
  0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5,
].map((v) => (v + 0.5) / 16);

const MATRIX_PITCH = 3;

const IS_LITTLE_ENDIAN = (() => {
  const b = new ArrayBuffer(4);
  new Uint32Array(b)[0] = 0x0a0b0c0d;
  return new Uint8Array(b)[0] === 0x0d;
})();

function packRgba(r: number, g: number, b: number, a: number): number {
  return IS_LITTLE_ENDIAN
    ? (((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0
    : (((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | (a & 255)) >>> 0;
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  k: number
): [number, number, number] {
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

function buildShimmerLut(rgb: [number, number, number], maxWhiteMix = 0.56): Uint32Array {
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

function parseHexToRgb(color: string, el: HTMLElement | null): [number, number, number] {
  let c = color.trim();
  if (c.startsWith("var(") && typeof window !== "undefined") {
    const varName = c.slice(4, -1).split(",")[0].trim();
    const resolved = window.getComputedStyle(el ?? document.documentElement).getPropertyValue(varName).trim();
    if (resolved) c = resolved;
  }
  if (c.startsWith("#")) {
    let hex = c.slice(1);
    if (hex.length === 3) hex = hex.split("").map((ch) => ch + ch).join("");
    const num = parseInt(hex, 16);
    if (!Number.isNaN(num)) {
      return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    }
  }
  return [143, 211, 255];
}

// Single shared 60 FPS ticker across every animated bar on the page (0% CPU when hidden/offscreen)
type BarTickListener = (now: number) => void;
const barTickListeners = new Set<BarTickListener>();
let barSharedRaf: number | null = null;
let barVisBound = false;

function stopBarTicker() {
  if (barSharedRaf !== null) {
    window.cancelAnimationFrame(barSharedRaf);
    barSharedRaf = null;
  }
}

function pumpBarTicker(now: number) {
  barSharedRaf = null;
  if (barTickListeners.size === 0 || document.hidden) return;
  for (const fn of barTickListeners) fn(now);
  if (barTickListeners.size > 0 && !document.hidden) {
    barSharedRaf = window.requestAnimationFrame(pumpBarTicker);
  }
}

function subscribeBarTicker(fn: BarTickListener): () => void {
  if (typeof window === "undefined") return () => {};
  barTickListeners.add(fn);
  if (!barVisBound) {
    barVisBound = true;
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        stopBarTicker();
      } else if (barTickListeners.size > 0 && barSharedRaf === null) {
        barSharedRaf = window.requestAnimationFrame(pumpBarTicker);
      }
    });
  }
  if (barSharedRaf === null && !document.hidden) {
    barSharedRaf = window.requestAnimationFrame(pumpBarTicker);
  }
  return () => {
    barTickListeners.delete(fn);
    if (barTickListeners.size === 0) stopBarTicker();
  };
}

export const DotMatrixDitherBar = memo(function DotMatrixDitherBar({
  percent,
  color = "#8fd3ff",
  heightPx = 6,
  mode = "dither",
  ticks,
  animated = false,
  className = "",
  ariaLabel,
}: {
  percent: number;
  color?: string;
  heightPx?: number;
  mode?: "dither" | "matrix";
  ticks?: number[];
  animated?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [widthPx, setWidthPx] = useState(0);
  const [inView, setInView] = useState(true);
  const { theme: themeMode } = useTheme();
  const drawFrameRef = useRef<((now: number, force?: boolean) => void) | null>(null);
  const startMorphRef = useRef<(() => void) | null>(null);
  const isTickingRef = useRef(false);
  const isReducedRef = useRef(false);
  const animatedRef = useRef(animated);
  animatedRef.current = animated;
  const lastDrawnPctRef = useRef<number | null>(null);
  const stateRef = useRef({
    displayPct: percent,
    targetPct: percent,
    seedOffset: ((Math.abs(heightPx * 13 + color.length * 7) % 19) * 0.63),
    pointerX: -1,
    pointerY: 0.5,
    smoothPointerX: -1,
    smoothPointerY: 0.5,
    hoverTarget: 0,
    hoverCurrent: 0,
    lastNow: 0,
    lastMatrixDraw: 0,
  });
  stateRef.current.targetPct = Math.max(0, Math.min(100, percent));

  const ticksKey = ticks && ticks.length > 0 ? ticks.join(",") : "";

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const syncW = () => {
      const next = Math.round(host.clientWidth);
      if (next > 0) setWidthPx((prev) => (prev === next ? prev : next));
    };
    syncW();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncW) : null;
    ro?.observe(host);
    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => setInView(Boolean(entries[0]?.isIntersecting)),
            { rootMargin: "80px 0px", threshold: 0 }
          )
        : null;
    io?.observe(host);
    return () => {
      ro?.disconnect();
      io?.disconnect();
    };
  }, []);

  useLayoutEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas || widthPx <= 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const reduced = mq.matches;
    const allowAnimations = !reduced;
    const w = Math.max(40, widthPx);
    const h = Math.max(4, heightPx);

    const isLight = themeMode === "light";
    const isMatrix = mode === "matrix";
    const ditherDpr = isMatrix ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(w * ditherDpr);
    const targetH = Math.round(h * ditherDpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const baseRgb = parseHexToRgb(color, host);
    const creamRgb: [number, number, number] = isLight ? [255, 255, 255] : [242, 237, 228];
    const softLiftRgb = mixRgb(baseRgb, creamRgb, isLight ? 0.24 : 0.28);
    const brightRgb = mixRgb(baseRgb, creamRgb, isLight ? 0.34 : 0.44);
    const hotRgb = mixRgb(baseRgb, creamRgb, isLight ? 0.5 : 0.74);
    const deepRgb = mixRgb(baseRgb, isLight ? [15, 23, 42] : [18, 17, 22], isLight ? 0.24 : 0.45);

    const imgData = isMatrix ? ctx.createImageData(w, h) : null;
    const u32 = imgData ? new Uint32Array(imgData.data.buffer) : null;
    const bedLut = isMatrix ? buildAlphaLut16(baseRgb) : null;
    const litShimmerLut = isMatrix ? buildShimmerLut(baseRgb, isLight ? 0.44 : 0.56) : null;
    const brightShimmerLut = isMatrix ? buildShimmerLut(brightRgb, isLight ? 0.46 : 0.56) : null;
    const crestShimmerLut = isMatrix ? buildShimmerLut(hotRgb, isLight ? 0.52 : 0.62) : null;
    const dimLut = isMatrix ? buildAlphaLut16(isLight ? [15, 23, 42] : [236, 231, 223]) : null;
    const unlitBaseAlpha = isLight ? 0.1 : 0.08;

    // Exact port of real app's DotMatrixBar `liquid` lattice geometry (precomputed once on resize):
    // 1x1 micro-dots at pitch=2 for slim bars (<=7px), 2x2 dots at pitch=3 for sm/md/deck (>=8px)
    const liqPitch = h <= 7 ? 2 : MATRIX_PITCH;
    const liqCell = h <= 7 ? 1 : 2;
    const liqCols = Math.max(4, Math.floor((w - 2) / liqPitch));
    const liqRows = Math.max(2, Math.floor((h - (h <= 7 ? 1 : 2)) / liqPitch));
    const liqGridW = liqCols * liqPitch - (liqPitch - liqCell);
    const liqGridH = liqRows * liqPitch - (liqPitch - liqCell);
    const startX = Math.max(0, Math.floor((w - liqGridW) / 2));
    const startY = Math.max(0, Math.floor((h - liqGridH) / 2));

    const tickPositions = ticksKey
      ? ticksKey
          .split(",")
          .map((s) => Number(s))
          .filter((n) => Number.isFinite(n) && n > 2 && n < 98)
      : [];
    const liqTickXs = tickPositions
      .map((tp) => Math.round((tp / 100) * (w - 1)))
      .filter((tx) => tx > 1 && tx < w - 1);
    const tickPacked = isLight ? packRgba(245, 247, 251, 215) : packRgba(12, 11, 14, 190);
    const emptyTickPacked = isLight ? packRgba(15, 23, 42, 42) : packRgba(242, 237, 228, 24);

    if (!allowAnimations) {
      stateRef.current.displayPct = stateRef.current.targetPct;
    }

    const drawMatrix = (now: number, force = false) => {
      if (!imgData || !u32 || !bedLut || !litShimmerLut || !brightShimmerLut || !crestShimmerLut || !dimLut) {
        return;
      }
      const st = stateRef.current;
      const animOn = allowAnimations && animatedRef.current;
      const pctDiff = st.targetPct - st.displayPct;
      const morphing = allowAnimations && Math.abs(pctDiff) > 0.08;

      // Full refresh rate during percentage morphs; cap steady liquid shimmer to ~30 FPS
      if (!force && animOn && !morphing && st.lastMatrixDraw > 0 && now - st.lastMatrixDraw < 33) {
        return;
      }
      const dt = st.lastNow > 0 ? Math.min(0.05, Math.max(0.004, (now - st.lastNow) / 1000)) : 1 / 60;
      st.lastNow = now;
      st.lastMatrixDraw = now;

      if (!morphing) {
        st.displayPct = st.targetPct;
      } else {
        st.displayPct += pctDiff * (1 - Math.exp(-dt * 12));
      }

      const hoverAlpha = 1 - Math.exp(-dt * 14);
      st.hoverCurrent += (st.hoverTarget - st.hoverCurrent) * hoverAlpha;
      if (st.pointerX >= 0) {
        if (st.smoothPointerX < 0) {
          st.smoothPointerX = st.pointerX;
          st.smoothPointerY = st.pointerY;
        } else {
          st.smoothPointerX += (st.pointerX - st.smoothPointerX) * hoverAlpha;
          st.smoothPointerY += (st.pointerY - st.smoothPointerY) * hoverAlpha;
        }
      }

      const t = animOn ? now / 1000 + st.seedOffset : st.seedOffset;

      const fillEndCol = (st.displayPct / 100) * liqCols;
      const hasFill = st.displayPct > 0.3;
      const isFull = st.displayPct >= 99.4;

      u32.fill(0);

      // 1. Soft translucent fluid bed wash inside filled region (gives the rich cohesive app look)
      if (hasFill) {
        const bedStartX = Math.max(0, startX);
        const bedEndX = Math.min(w, Math.ceil(startX + fillEndCol * liqPitch));
        const spanX = Math.max(1, bedEndX - bedStartX);
        if (bedEndX > bedStartX) {
          for (let x = bedStartX; x < bedEndX; x++) {
            const frac = (x - bedStartX) / spanX;
            const swell =
              0.5 +
              0.5 * Math.sin(x * 0.055 - t * 1.85 + Math.cos(x * 0.032 + t * 1.1));
            const alpha =
              (isLight ? 0.18 : 0.16) +
              frac * (isFull ? 0.12 : 0.2) +
              swell * 0.06;
            const aIdx = Math.max(1, Math.min(15, (alpha * 15 + 0.5) | 0));
            const bedPixel = bedLut[aIdx];
            for (let y = 0; y < h; y++) {
              u32[y * w + x] = bedPixel;
            }
          }
        }
      }

      // 2. Multi-wave interference Bayer liquid lattice matching src/components/DotMatrixBar.tsx
      const pointerCol = st.smoothPointerX * liqCols;
      const pointerRow = st.smoothPointerY * liqRows;
      const hoverOn = st.hoverCurrent > 0.02 && st.smoothPointerX >= 0;

      const shimmerActive = animOn && hasFill && fillEndCol > 3;
      const shimmerSpan = startX + Math.min(liqGridW, Math.max(0, fillEndCol) * liqPitch);
      const shimmerX = shimmerActive
        ? ((t * 0.54) % 1.72) * (shimmerSpan + 140) - 70
        : -9999;

      for (let c = 0; c < liqCols; c++) {
        const px = startX + c * liqPitch;
        if (px + liqCell - 1 >= w) break;

        const cMask = c & 3;
        const baseHead = fillEndCol - c;

        let shimmerBandOffset = 0;
        if (shimmerActive && baseHead > -0.5) {
          const dist = Math.abs(px - shimmerX);
          if (dist < 54) {
            shimmerBandOffset = Math.min(7, Math.round((1 - dist / 54) * 7)) << 5;
          }
        }

        const dc = hoverOn ? (c - pointerCol) * 0.6 : 0;
        const dc2 = dc * dc;

        for (let r = 0; r < liqRows; r++) {
          const py = startY + r * liqPitch;
          if (py + liqCell - 1 >= h) break;

          const meniscusShift =
            !isFull && animOn
              ? Math.sin(t * 2.15 + r * 1.85) * 0.34 +
                Math.cos(t * 1.32 - r * 1.25) * 0.16
              : 0;
          const head = baseHead + meniscusShift;
          const isLit = hasFill && head > 0;

          let cursorBoost = 0;
          if (hoverOn && dc2 < 28) {
            const dr = (r - pointerRow) * 1.25;
            const d2 = dc2 + dr * dr;
            if (d2 < 28) cursorBoost = Math.exp(-d2 / 11) * st.hoverCurrent;
          }

          let pixel = 0;
          if (isLit) {
            const w1 = Math.sin(
              c * 0.165 - t * 2.05 + Math.sin(r * 1.15 + c * 0.048 - t * 0.92) * 1.35
            );
            const w2 = Math.cos(
              c * 0.108 + t * 1.32 - r * 0.88 + Math.cos(c * 0.068 - t * 0.74) * 1.15
            );
            const w3 = Math.sin(c * 0.295 - t * 2.95 + r * 1.48);
            const flow = (w1 * 0.48 + w2 * 0.34 + w3 * 0.18) * 0.5 + 0.5;
            const threshold = BAYER_THRESHOLD[((r & 3) << 2) | cMask];

            let a = flow > threshold ? 0.85 : 0.28;
            let tier = 0;

            if (!isFull && head < 4.5) {
              const headGlow = 1 - head / 4.5;
              const rimAlpha = Math.min(1, 0.46 + headGlow * 0.54);
              if (rimAlpha > a) a = rimAlpha;
              if (head < 1.8) tier = 2;
              else if (head < 3.2) tier = 1;
            }

            if (flow > threshold + 0.16 && flow > 0.65) {
              a = Math.min(1, a + 0.17);
              if (flow > 0.81) tier = 2;
              else if (tier < 1) tier = 1;
            }

            if (cursorBoost > 0.05) {
              a = Math.min(1, a + cursorBoost * 0.38);
              if (cursorBoost > 0.4 && tier < 1) tier = 1;
            }

            const aIdx = a >= 1 ? 31 : (a * 31 + 0.5) | 0;
            if (aIdx <= 0) continue;
            const lut =
              tier === 2 ? crestShimmerLut : tier === 1 ? brightShimmerLut : litShimmerLut;
            pixel = lut[shimmerBandOffset | aIdx];
          } else {
            const threshold = BAYER_THRESHOLD[((r & 3) << 2) | cMask];
            let a = threshold < 0.55 ? unlitBaseAlpha * 1.2 : unlitBaseAlpha * 0.7;
            if (hasFill && head > -3.5) {
              a += Math.max(0, 1 + head / 3.5) * 0.14;
            }
            if (cursorBoost > 0.08) {
              const cb = 0.12 + cursorBoost * 0.44;
              if (cb > a) a = cb;
            }
            if (c > liqCols - 4) {
              a *= Math.max(0.35, (liqCols - c) / 4);
            }
            const aIdx = a >= 1 ? 15 : (a * 15 + 0.5) | 0;
            if (aIdx <= 0) continue;
            pixel = dimLut[aIdx];
          }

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

      // 3. Optional crisp hairline ticks
      const fillPixelEnd = hasFill ? startX + fillEndCol * liqPitch : -1;
      for (let i = 0; i < liqTickXs.length; i++) {
        const tx = liqTickXs[i];
        const tCol = tx <= fillPixelEnd ? tickPacked : emptyTickPacked;
        for (let y = 0; y < h; y++) {
          u32[y * w + tx] = tCol;
        }
      }

      ctx.putImageData(imgData, 0, 0);
    };

    const drawDither = (now: number) => {
      const st = stateRef.current;
      const dt = st.lastNow > 0 ? Math.min(0.05, Math.max(0.004, (now - st.lastNow) / 1000)) : 1 / 60;
      st.lastNow = now;
      const diff = st.targetPct - st.displayPct;
      if (Math.abs(diff) < 0.12 || !allowAnimations) {
        st.displayPct = st.targetPct;
      } else {
        st.displayPct += diff * (1 - Math.exp(-dt * 12));
      }
      const pct = st.displayPct;

      // Exact HiDPI port of real app's DotMatrixBar calm matte dither mode
      ctx.setTransform(ditherDpr, 0, 0, ditherDpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const cell = h <= 7 ? 1.5 : 2;
      const gCols = Math.ceil(w / cell);
      const gRows = Math.ceil(h / cell);
      const endX = (pct / 100) * w;

      if (pct > 0.2) {
        const cEnd = Math.min(w, endX);
        const isFull = pct >= 99.4;
        const featherW = isFull ? 0 : Math.min(10, Math.max(4, cEnd * 0.22));
        const solidEnd = Math.max(0, cEnd - featherW);

        // Matte mineral fill body (no harsh checkerboard noise)
        ctx.fillStyle = `rgba(${baseRgb[0]}, ${baseRgb[1]}, ${baseRgb[2]}, 0.88)`;
        ctx.fillRect(0, 0, solidEnd, h);

        const colEnd = Math.min(gCols, Math.ceil((cEnd + 3) / cell));
        for (let r = 0; r < gRows; r++) {
          const py = r * cell;
          const bRow = (r & 3) << 2;
          for (let c = 0; c < colEnd; c++) {
            const px = c * cell;
            const bayer = BAYER_THRESHOLD[bRow | (c & 3)];
            if (px < solidEnd) {
              if (bayer > 0.72) {
                ctx.fillStyle = `rgba(${deepRgb[0]}, ${deepRgb[1]}, ${deepRgb[2]}, 0.16)`;
                ctx.fillRect(px, py, cell, cell);
              }
            } else {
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

      for (const tk of tickPositions) {
        const tx = Math.round((tk / 100) * w);
        ctx.fillStyle = isLight ? "rgba(245, 247, 251, 0.85)" : "rgba(18, 17, 21, 0.78)";
        ctx.fillRect(tx, 0, 1, h);
      }
    };

    const drawFrame = mode === "matrix" ? drawMatrix : drawDither;
    isReducedRef.current = reduced;
    drawFrameRef.current = drawFrame;

    // Immediately paint with the newly built palette/geometry (and morph if percent also changed!)
    if (allowAnimations && Math.abs(stateRef.current.targetPct - stateRef.current.displayPct) > 0.15) {
      drawFrame(performance.now(), true);
      startMorphRef.current?.();
    } else {
      lastDrawnPctRef.current = stateRef.current.targetPct;
      drawFrame(performance.now(), true);
    }

    return () => {
      if (drawFrameRef.current === drawFrame) drawFrameRef.current = null;
    };
  }, [widthPx, color, heightPx, mode, ticksKey, themeMode]);

  // Separate lightweight animation-subscription effect: toggling `animated` or `inView`
  // does ZERO ImageData allocation, ZERO LUT rebuilds, and ZERO getComputedStyle calls!
  useEffect(() => {
    if (widthPx <= 0) return;
    const allowAnimations = !isReducedRef.current;
    const willTick = mode === "matrix" && allowAnimations && animated && inView;
    isTickingRef.current = willTick;

    let morphUnsub: (() => void) | null = null;
    const startMorph = () => {
      const fn = drawFrameRef.current;
      if (!fn) return;
      if (willTick) return;
      if (!allowAnimations || !inView) {
        stateRef.current.displayPct = stateRef.current.targetPct;
        lastDrawnPctRef.current = stateRef.current.targetPct;
        fn(performance.now(), true);
        return;
      }
      if (morphUnsub) return;
      stateRef.current.lastNow = performance.now();
      morphUnsub = subscribeBarTicker((now) => {
        const activeDraw = drawFrameRef.current;
        if (!activeDraw) return;
        activeDraw(now, false);
        if (Math.abs(stateRef.current.targetPct - stateRef.current.displayPct) < 0.15) {
          stateRef.current.displayPct = stateRef.current.targetPct;
          activeDraw(now, true);
          lastDrawnPctRef.current = stateRef.current.targetPct;
          const stop = morphUnsub;
          morphUnsub = null;
          stop?.();
        }
      });
    };
    startMorphRef.current = startMorph;

    if (willTick) {
      stateRef.current.lastNow = performance.now();
      const unsub = subscribeBarTicker((now) => {
        drawFrameRef.current?.(now, false);
      });
      return () => {
        isTickingRef.current = false;
        if (startMorphRef.current === startMorph) startMorphRef.current = null;
        morphUnsub?.();
        morphUnsub = null;
        unsub();
      };
    }

    if (Math.abs(stateRef.current.targetPct - stateRef.current.displayPct) > 0.15) {
      startMorph();
    }

    return () => {
      isTickingRef.current = false;
      if (startMorphRef.current === startMorph) startMorphRef.current = null;
      morphUnsub?.();
      morphUnsub = null;
    };
  }, [widthPx, mode, animated, inView]);

  useEffect(() => {
    const next = Math.max(0, Math.min(100, percent));
    stateRef.current.targetPct = next;
    if (!isTickingRef.current) {
      if (isReducedRef.current) {
        stateRef.current.displayPct = next;
        lastDrawnPctRef.current = next;
        drawFrameRef.current?.(performance.now(), true);
      } else if (lastDrawnPctRef.current !== next) {
        startMorphRef.current?.();
      }
    }
  }, [percent]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mode !== "matrix" || e.pointerType !== "mouse") return;
    const host = hostRef.current;
    if (!host) return;
    const r = host.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    stateRef.current.pointerX = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    stateRef.current.pointerY = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    stateRef.current.hoverTarget = 1;
  };

  const handlePointerLeave = () => {
    stateRef.current.hoverTarget = 0;
  };

  const clampedPct = Math.max(0, Math.min(100, percent));
  const isSlim = heightPx <= 10;

  return (
    <div
      ref={hostRef}
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuenow={Math.round(clampedPct)}
      aria-valuemin={0}
      aria-valuemax={100}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`relative w-full overflow-hidden ${
        mode === "matrix"
          ? isSlim
            ? "rounded-full bg-[var(--bg-recessed)] ring-1 ring-inset ring-[var(--border-subtle)]"
            : "rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-recessed)]"
          : "rounded-full bg-[var(--bg-recessed)] ring-1 ring-inset ring-[var(--border-subtle)]"
      } ${className}`}
      style={{ height: heightPx }}
    >
      {mode === "matrix" && clampedPct > 2 && clampedPct < 99.4 && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 h-6 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-28 transition-[left] duration-300 ease-out"
          style={{
            left: `${clampedPct}%`,
            background: `radial-gradient(closest-side, ${color}, transparent)`,
          }}
        />
      )}
      <canvas
        ref={canvasRef}
        className="relative block h-full w-full pointer-events-none"
        style={mode === "matrix" ? { imageRendering: "pixelated" } : undefined}
      />
    </div>
  );
});

/* ============================================================================
   PixelLoader: Compact 3x3 Halcyon dot-matrix spinner (for Sync states).
   ============================================================================ */
const PIXEL_LOADER_DELAYS = [
  "0s",
  "0.11s",
  "0.22s",
  "0.11s",
  "0.22s",
  "0.33s",
  "0.22s",
  "0.33s",
  "0.44s",
] as const;

export function PixelLoader({ size = 12, color = "currentColor" }: { size?: number; color?: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-grid shrink-0 grid-cols-3 gap-[1.5px]"
      style={{ width: size, height: size, color }}
    >
      {PIXEL_LOADER_DELAYS.map((delay, i) => (
        <span
          key={i}
          className="pixel-loader-dot rounded-[0.5px] bg-current"
          style={{ animationDelay: delay }}
        />
      ))}
    </span>
  );
}

/* ============================================================================
   CozySwitch: FabricKit-inspired leaning / drag-to-toggle spring switch
   - Pressing stretches the knob toward where it is about to travel.
   - Dragging sideways follows the pointer 1:1 and snaps to the nearer side.
   - Includes a generous invisible Coyote Time hit apron (inset: -8px).
   ============================================================================ */
export function CozySwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const knobRef = useRef<HTMLSpanElement | null>(null);
  const draggedRef = useRef(false);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const el = btnRef.current;
    const knob = knobRef.current;
    if (!el || !knob) return;

    const travel = 16; // 38 - 16 - 6
    const reach = travel - 5;
    const x0 = e.clientX;
    const startX = checked ? reach : 0;
    let dragging = false;
    let dragX = startX;
    draggedRef.current = false;

    el.setAttribute("data-pressed", "");
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointerId
    }

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const dx = ev.clientX - x0;
      if (!dragging && Math.abs(dx) < 3) return;
      if (!dragging) {
        dragging = true;
        el.setAttribute("data-dragging", "");
      }
      dragX = Math.min(Math.max(startX + dx, 0), reach);
      knob.style.transform = `translate3d(${dragX.toFixed(2)}px, 0, 0)`;
    };

    const onEnd = (ev?: PointerEvent) => {
      if (ev && ev.pointerId !== undefined && ev.pointerId !== e.pointerId) return;
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onEnd);
      el.removeEventListener("pointercancel", onEnd);
      el.removeEventListener("lostpointercapture", onEnd);
      el.removeAttribute("data-pressed");
      if (!dragging) return;
      el.removeAttribute("data-dragging");
      knob.style.transform = "";
      const next = dragX > reach / 2;
      if (next !== checked) onChange(next);
      draggedRef.current = true;
      window.setTimeout(() => {
        draggedRef.current = false;
      }, 0);
    };

    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onEnd);
    el.addEventListener("pointercancel", onEnd);
    el.addEventListener("lostpointercapture", onEnd);
  };

  return (
    <button
      ref={btnRef}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onPointerDown={handlePointerDown}
      onClick={(e) => {
        e.stopPropagation();
        if (draggedRef.current) {
          draggedRef.current = false;
          e.preventDefault();
          return;
        }
        onChange(!checked);
      }}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          btnRef.current?.setAttribute("data-pressed", "");
        }
      }}
      onKeyUp={() => btnRef.current?.removeAttribute("data-pressed")}
      onBlur={() => btnRef.current?.removeAttribute("data-pressed")}
      className="halcyon-switch shrink-0"
    >
      <span ref={knobRef} className="halcyon-switch__knob" />
    </button>
  );
}

/* ============================================================================
   CozySegmented: Halcyon segmented pill control with unique layoutId spring.
   ============================================================================ */
export function CozySegmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = "md",
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  ariaLabel: string;
  size?: "sm" | "md";
}) {
  const uid = useId();

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="inline-flex w-full items-center rounded-[9px] border border-[var(--border-hairline)] bg-[var(--bg-recessed)] p-[3px]"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={`relative flex-1 cursor-pointer rounded-[6px] font-medium transition-colors duration-150 ${
              size === "sm" ? "px-2 py-1 text-[12px]" : "px-2.5 py-1.5 text-[12.5px]"
            }`}
            style={{
              color: active ? "var(--text-primary)" : "var(--text-muted)",
            }}
          >
            {active && (
              <motion.span
                layoutId={`seg-${uid}`}
                transition={{ type: "spring", duration: 0.34, bounce: 0 }}
                className="absolute inset-0 rounded-[6px] bg-[var(--seg-active-bg)] ring-1 ring-[var(--border-hairline)]"
              />
            )}
            <span className="relative z-10 whitespace-nowrap">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ============================================================================
   FabricKit Goo Filter Singleton + Spring Stepper (zero external deps)
   ============================================================================ */
interface SpringState {
  x: number;
  v: number;
}

function stepSpring(s: SpringState, target: number, w: number, z: number, dt: number) {
  const n = Math.max(1, Math.ceil(dt / 0.004));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    s.v += (-w * w * (s.x - target) - 2 * z * w * s.v) * h;
    s.x += s.v * h;
  }
}

function ensureHalcyonGooFilter() {
  if (typeof document === "undefined" || document.getElementById("halcyon-goo")) return;
  document.body.insertAdjacentHTML(
    "afterbegin",
    `<svg width="0" height="0" style="position:absolute" aria-hidden="true" data-halcyon-goo>
      <filter id="halcyon-goo" color-interpolation-filters="sRGB">
        <feGaussianBlur in="SourceGraphic" stdDeviation="5.2" result="blur" />
        <feColorMatrix in="blur" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9" />
      </filter>
    </svg>`
  );
}

/* ============================================================================
   WakeSlider: FabricKit Goo Slider fused with Halcyon's signature Wake Ticks
   - Press/drag or use arrow keys: a liquid drop pulls smoothly up out of the
     knob via real SVG goo physics, swings slightly behind fast drags, displays
     the live calibrated readout, and drips seamlessly back on release.
   ============================================================================ */
export function WakeSlider({
  value,
  min,
  max,
  step,
  onChange,
  ariaLabel,
  accent = "var(--accent-planet)",
  formatValue,
  scaleLabels,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (next: number) => void;
  ariaLabel: string;
  accent?: string;
  formatValue?: (v: number) => string;
  scaleLabels?: { min: string; mid?: string; max: string };
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const knobRef = useRef<HTMLDivElement | null>(null);
  const dropRef = useRef<HTMLDivElement | null>(null);
  const numRef = useRef<HTMLSpanElement | null>(null);
  const handleRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [settling, setSettling] = useState(false);
  const settlingRef = useRef(false);

  const onChangeRef = useRef(onChange);
  const formatRef = useRef(formatValue);
  onChangeRef.current = onChange;
  formatRef.current = formatValue;

  const engineRef = useRef<{
    min: number;
    max: number;
    step: number;
    val: number;
    tx: number;
    W: number;
    pressed: boolean;
    keyHold: boolean;
    kx: SpringState;
    dx: SpringState;
    lift: SpringState;
    swell: SpringState;
    raf: number;
    last: number;
    keyTimer: number;
    kick: () => void;
    draw: () => void;
    xOf: (v: number) => number;
  } | null>(null);

  const fmt = (v: number) => (formatRef.current ? formatRef.current(v) : v.toFixed(2));
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  const ticks = 25;
  const isVarAccent = accent.trim().startsWith("var(");
  const [ar, ag, ab] = isVarAccent ? [143, 211, 255] : parseHexToRgb(accent, null);

  useEffect(() => {
    ensureHalcyonGooFilter();
    const root = rootRef.current;
    const track = trackRef.current;
    const fill = fillRef.current;
    const knob = knobRef.current;
    const drop = dropRef.current;
    const num = numRef.current;
    const handle = handleRef.current;
    if (!root || !track || !fill || !knob || !drop || !num || !handle) return;

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const snap = (raw: number, mn: number, mx: number, st: number) => {
      const clamped = Math.min(mx, Math.max(mn, raw));
      const snapped = mn + Math.round((clamped - mn) / st) * st;
      return Number(Math.min(mx, Math.max(mn, snapped)).toFixed(4));
    };

    const W0 = Math.max(1, track.clientWidth);
    const xOf = (v: number) => {
      const eng = engineRef.current;
      const mn = eng ? eng.min : min;
      const mx = eng ? eng.max : max;
      const width = eng ? eng.W : W0;
      return ((v - mn) / Math.max(0.0001, mx - mn)) * width;
    };

    const x0 = ((value - min) / Math.max(0.0001, max - min)) * W0;

    const draw = () => {
      const eng = engineRef.current;
      if (!eng) return;
      const k = eng.kx.x;
      const L = Math.max(0, eng.lift.x);
      const s = 1 + 0.16 * eng.swell.x;
      const p = eng.W > 0 ? Math.max(0, Math.min(1, k / eng.W)) : 0;
      fill.style.transform = `scaleX(${p.toFixed(4)})`;
      knob.style.transform = `translate3d(${k.toFixed(2)}px, 0, 0) scale(${s.toFixed(4)})`;
      handle.style.transform = `translate3d(${k.toFixed(2)}px, 0, 0)`;

      const lean = Math.max(-0.48, Math.min(0.48, (eng.dx.x - k) / 38));
      const rise = 40 * eng.lift.x;
      const size = 0.44 + 0.56 * Math.min(1, L * 1.25);
      const tx = eng.dx.x;
      const ty = -rise;
      drop.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) rotate(${(lean * 0.55).toFixed(3)}rad) scale(${(size * (1 + Math.abs(lean) * 0.12)).toFixed(4)}, ${(size * (1 - Math.abs(lean) * 0.08)).toFixed(4)})`;

      const alpha = Math.min(1, Math.max(0, (eng.lift.x - 0.58) / 0.32));
      num.style.opacity = alpha.toFixed(3);
      num.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${(0.84 + 0.16 * alpha).toFixed(4)})`;
    };

    const setSettlingSafe = (next: boolean) => {
      if (settlingRef.current !== next) {
        settlingRef.current = next;
        setSettling(next);
      }
    };

    const tick = (now: number) => {
      const eng = engineRef.current;
      if (!eng) return;
      const dt = Math.min(1 / 30, Math.max(0.001, (now - eng.last) / 1000));
      eng.last = now;
      const up = eng.pressed || eng.keyHold;
      if (mq.matches) {
        eng.kx.x = eng.dx.x = eng.tx;
        eng.kx.v = eng.dx.v = 0;
        eng.lift.x = 0;
        eng.lift.v = 0;
        eng.swell.x = up ? 1 : 0;
        eng.swell.v = 0;
      } else {
        stepSpring(eng.kx, eng.tx, 34, 1, dt);
        stepSpring(eng.dx, eng.kx.x, 20, 0.55, dt);
        stepSpring(eng.lift, up ? 1 : 0, up ? 15 : 19, up ? 0.5 : 0.62, dt);
        stepSpring(eng.swell, up ? 1 : 0, 26, 0.7, dt);
      }
      draw();
      const still =
        Math.abs(eng.kx.x - eng.tx) < 0.02 &&
        Math.abs(eng.kx.v) < 0.02 &&
        Math.abs(eng.dx.x - eng.kx.x) < 0.02 &&
        Math.abs(eng.dx.v) < 0.02 &&
        Math.abs(eng.lift.x - (up ? 1 : 0)) < 0.002 &&
        Math.abs(eng.lift.v) < 0.002 &&
        Math.abs(eng.swell.x - (up ? 1 : 0)) < 0.002 &&
        Math.abs(eng.swell.v) < 0.002;
      if (still) {
        eng.raf = 0;
        if (!up) setSettlingSafe(false);
        return;
      }
      eng.raf = requestAnimationFrame(tick);
    };

    const kick = () => {
      const eng = engineRef.current;
      if (!eng || eng.raf) return;
      if (!mq.matches) setSettlingSafe(true);
      eng.last = performance.now();
      eng.raf = requestAnimationFrame(tick);
    };

    const eng = {
      min,
      max,
      step,
      val: value,
      tx: x0,
      W: W0,
      pressed: false,
      keyHold: false,
      kx: { x: x0, v: 0 },
      dx: { x: x0, v: 0 },
      lift: { x: 0, v: 0 },
      swell: { x: 0, v: 0 },
      raf: 0,
      last: performance.now(),
      keyTimer: 0,
      kick,
      draw,
      xOf,
    };
    engineRef.current = eng;
    num.textContent = fmt(value);
    draw();

    const commit = (nextRaw: number, targetPx?: number) => {
      const next = snap(nextRaw, eng.min, eng.max, eng.step);
      if (next !== eng.val) {
        eng.val = next;
        num.textContent = fmt(next);
        onChangeRef.current(next);
      }
      eng.tx = targetPx !== undefined ? targetPx : xOf(next);
      kick();
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      handle.focus({ preventScroll: true });
      try {
        root.setPointerCapture(e.pointerId);
      } catch {}
      const rect = track.getBoundingClientRect();
      eng.W = Math.max(1, rect.width);
      eng.pressed = true;
      root.setAttribute("data-active", "");
      if (!mq.matches) setDragging(true);

      const moveTo = (ev: PointerEvent) => {
        const px = Math.min(eng.W, Math.max(0, ev.clientX - rect.left));
        const raw = eng.min + (px / eng.W) * (eng.max - eng.min);
        commit(raw, px);
      };

      moveTo(e);
      const onUp = () => {
        eng.pressed = false;
        if (!eng.keyHold) {
          root.removeAttribute("data-active");
          setDragging(false);
        }
        if (!mq.matches) setSettlingSafe(true);
        eng.tx = xOf(eng.val);
        kick();
        root.removeEventListener("pointermove", moveTo);
        root.removeEventListener("pointerup", onUp);
        root.removeEventListener("pointercancel", onUp);
      };
      root.addEventListener("pointermove", moveTo);
      root.addEventListener("pointerup", onUp);
      root.addEventListener("pointercancel", onUp);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const big = Math.max(eng.step * 2, (eng.max - eng.min) / 6);
      const deltaMap: Record<string, number> = {
        ArrowRight: eng.step,
        ArrowUp: eng.step,
        ArrowLeft: -eng.step,
        ArrowDown: -eng.step,
        PageUp: big,
        PageDown: -big,
      };
      let nextVal: number | undefined;
      if (deltaMap[e.key] !== undefined) {
        nextVal = eng.val + deltaMap[e.key];
      } else if (e.key === "Home") {
        nextVal = eng.min;
      } else if (e.key === "End") {
        nextVal = eng.max;
      } else {
        return;
      }
      e.preventDefault();
      commit(nextVal);
      eng.keyHold = true;
      root.setAttribute("data-active", "");
      if (!mq.matches) setDragging(true);
      window.clearTimeout(eng.keyTimer);
      eng.keyTimer = window.setTimeout(() => {
        eng.keyHold = false;
        if (!eng.pressed) {
          root.removeAttribute("data-active");
          setDragging(false);
        }
        if (!mq.matches) setSettlingSafe(true);
        kick();
      }, 650);
    };

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            const w = Math.max(1, track.clientWidth);
            if (Math.abs(w - eng.W) < 0.5) return;
            eng.W = w;
            eng.tx = xOf(eng.val);
            eng.kx.x = eng.dx.x = eng.tx;
            draw();
          })
        : null;
    ro?.observe(track);

    root.addEventListener("pointerdown", onPointerDown);
    handle.addEventListener("keydown", onKeyDown);

    return () => {
      cancelAnimationFrame(eng.raf);
      window.clearTimeout(eng.keyTimer);
      ro?.disconnect();
      root.removeEventListener("pointerdown", onPointerDown);
      handle.removeEventListener("keydown", onKeyDown);
      engineRef.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync external prop changes (e.g., switching game tabs or clicking Reset)
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    const rangeChanged = eng.min !== min || eng.max !== max || eng.step !== step;
    eng.min = min;
    eng.max = max;
    eng.step = step;
    eng.val = value;
    if (numRef.current) numRef.current.textContent = fmt(value);
    if (!eng.pressed) {
      eng.tx = eng.xOf(value);
      if (rangeChanged) {
        eng.kx.x = eng.dx.x = eng.tx;
        eng.kx.v = eng.dx.v = 0;
      }
      const needsAnim =
        Math.abs(eng.kx.x - eng.tx) >= 0.02 ||
        Math.abs(eng.kx.v) >= 0.02 ||
        Math.abs(eng.dx.x - eng.kx.x) >= 0.02 ||
        Math.abs(eng.dx.v) >= 0.02 ||
        Math.abs(eng.lift.x) >= 0.002 ||
        Math.abs(eng.swell.x) >= 0.002;
      if (needsAnim) {
        eng.kick();
      } else if (rangeChanged) {
        eng.draw();
      }
    }
  }, [value, min, max, step]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="relative pt-0.5 pb-1">
      <div ref={rootRef} className="halcyon-goo-slider">
        <div ref={trackRef} className="halcyon-goo-track" />
        <div
          ref={fillRef}
          className="halcyon-goo-fill"
          style={{
            background: isVarAccent
              ? `linear-gradient(90deg, color-mix(in srgb, ${accent} 72%, transparent) 0%, ${accent} 100%)`
              : `linear-gradient(90deg, rgba(${ar}, ${ag}, ${ab}, 0.72) 0%, ${accent} 100%)`,
          }}
        />
        <div
          className="halcyon-goo-layer"
          data-goo-live={dragging || settling ? "true" : undefined}
          aria-hidden="true"
        >
          <div ref={knobRef} className="halcyon-goo-knob" />
          <div ref={dropRef} className="halcyon-goo-drop" />
        </div>
        <span ref={numRef} className="halcyon-goo-num" aria-hidden="true">
          {fmt(value)}
        </span>
        <div
          ref={handleRef}
          role="slider"
          tabIndex={0}
          aria-label={ariaLabel}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={fmt(value)}
          className="halcyon-goo-handle"
        />
      </div>

      <div className="mt-0.5 flex h-[8px] items-end justify-between px-[2px]" aria-hidden="true">
        {Array.from({ length: ticks }).map((_, i) => {
          const tickPct = (i / (ticks - 1)) * 100;
          const dist = Math.abs(tickPct - pct);
          const wake = Math.max(0, 1 - dist / 14);
          const scaleY = (3 + wake * 5) / 8;
          return (
            <span
              key={i}
              className="h-[8px] w-[1.5px] origin-bottom rounded-full transition-[transform,background-color] duration-150"
              style={{
                transform: `scaleY(${scaleY.toFixed(4)})`,
                transformOrigin: "bottom",
                backgroundColor:
                  wake > 0.15
                    ? isVarAccent
                      ? `color-mix(in srgb, ${accent} ${Math.round((0.34 + wake * 0.64) * 100)}%, transparent)`
                      : `rgba(${ar}, ${ag}, ${ab}, ${0.34 + wake * 0.64})`
                    : "var(--wake-tick-idle)",
              }}
            />
          );
        })}
      </div>

      {scaleLabels && (
        <div
          aria-hidden="true"
          className="font-mono-tech mt-1.5 flex items-center justify-between text-[10px] text-[var(--text-subtle)] tabular-nums"
        >
          <span>{scaleLabels.min}</span>
          {scaleLabels.mid && <span>{scaleLabels.mid}</span>}
          <span>{scaleLabels.max}</span>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   SecretVeil: FabricKit SecretReveal inspired dithered knit veil
   Masks sensitive demo tokens/UIDs behind a shimmering Bayer weave that peels
   smoothly left-to-right on click, with zero layout shift.
   ============================================================================ */
export function SecretVeil({
  masked,
  revealedText,
  revealed,
  onToggle,
  ariaLabel,
  className = "",
}: {
  masked: string;
  revealedText: string;
  revealed: boolean;
  onToggle: () => void;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={ariaLabel}
      aria-pressed={revealed}
      title={revealed ? "Click to mask again" : "Click to peel veil and reveal"}
      className={`secret-veil-trigger pressable relative inline-grid max-w-full min-w-0 cursor-pointer items-center overflow-hidden rounded-md px-1.5 py-0.5 text-left align-middle transition-colors duration-150 hover:bg-[var(--accent-planet-soft)] ${className}`}
    >
      {/* Underlying crisp revealed text (always occupies exact space -> 0 CLS, truncates cleanly inside narrow cards) */}
      <span
        className={`col-start-1 row-start-1 min-w-0 truncate font-mono-tech transition-[filter,opacity] duration-300 ease-out ${
          revealed ? "opacity-100 blur-0" : "opacity-35 blur-[3.5px] select-none"
        }`}
      >
        {revealedText}
      </span>

      {/* Sheer Bayer-dithered veil peeling horizontally away on reveal */}
      <span
        aria-hidden={revealed}
        className="secret-veil-mask pointer-events-none col-start-1 row-start-1 flex min-w-0 items-center overflow-hidden rounded-[5px] border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 px-1.5 font-mono-tech text-[var(--text-muted)]"
        style={{
          clipPath: revealed ? "inset(0 0 0 100%)" : "inset(0 0 0 0)",
          opacity: revealed ? 0 : 1,
        }}
      >
        <span className="min-w-0 truncate">{masked}</span>
      </span>
    </button>
  );
}

/* ============================================================================
   Crisp Unified Optical SVG Micro-Icons (replaces mismatched raw Unicode arrows)
   ============================================================================ */
interface MicroIconProps {
  size?: number;
  className?: string;
}

function MicroSvgIcon({
  d,
  size = 13,
  strokeWidth = 1.6,
  className = "",
}: MicroIconProps & { d: string; strokeWidth?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <path
        d={d}
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export const ArrowUpRightIcon = (p: MicroIconProps) => (
  <MicroSvgIcon {...p} d="M5 11 11 5M6.25 5H11v4.75" />
);
export const ArrowRightIcon = (p: MicroIconProps) => (
  <MicroSvgIcon {...p} d="M3.25 8h9.5M8.75 4.25 12.75 8l-4 3.75" />
);
export const ArrowLeftIcon = (p: MicroIconProps) => (
  <MicroSvgIcon {...p} d="M12.75 8h-9.5M7.25 4.25 3.25 8l4 3.75" />
);
export const ArrowUpIcon = (p: MicroIconProps) => (
  <MicroSvgIcon {...p} d="M8 12.75v-9.5M4.25 7.25 8 3.25l3.75 4" />
);
export const ChevronDownIcon = ({ size = 11, ...p }: MicroIconProps) => (
  <MicroSvgIcon {...p} size={size} strokeWidth={1.65} d="M4.25 6.25 8 10l3.75-3.75" />
);
export const RefreshMicroIcon = ({ size = 11, ...p }: MicroIconProps) => (
  <MicroSvgIcon {...p} size={size} strokeWidth={1.55} d="M13 8a5 5 0 1 1-1.35-3.42M13 3.2v2.6h-2.6" />
);

/* ============================================================================
   AnimatedCheckmark + ActionIconSwap: crisp zero-gap tactile state feedback
   - AnimatedCheckmark draws its SVG stroke live (pathLength 0 -> 1).
   - ActionIconSwap overlaps exiting/entering icons inside a fixed box so icons
     cross-morph seamlessly in 160ms with zero empty blink or sluggish shrink.
   ============================================================================ */
export function AnimatedCheckmark({
  size = 13,
  strokeWidth = 2.2,
  className = "",
}: {
  size?: number;
  strokeWidth?: number;
  className?: string;
}) {
  const reduced = useReducedMotion();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <motion.path
        d="M3.2 8.4 6.5 11.7 12.9 4.8"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={reduced ? { pathLength: 1, opacity: 1 } : { pathLength: 0, opacity: 0.4 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={
          reduced
            ? { duration: 0.01 }
            : {
                pathLength: { duration: 0.26, ease: [0.22, 1, 0.36, 1] },
                opacity: { duration: 0.1 },
              }
        }
      />
    </svg>
  );
}

export function ActionIconSwap({
  iconKey,
  children,
  className = "h-3.5 w-3.5",
}: {
  iconKey: string;
  children: React.ReactNode;
  className?: string;
}) {
  const reduced = useReducedMotion();
  return (
    <span className={`relative inline-flex shrink-0 items-center justify-center ${className}`}>
      <AnimatePresence initial={false}>
        <motion.span
          key={iconKey}
          initial={
            reduced
              ? { opacity: 0 }
              : { opacity: 0, scale: 0.78, y: 2 }
          }
          animate={
            reduced
              ? { opacity: 1 }
              : { opacity: 1, scale: 1, y: 0 }
          }
          exit={
            reduced
              ? { opacity: 0 }
              : { opacity: 0, scale: 0.78, y: -2 }
          }
          transition={{ duration: reduced ? 0.08 : 0.17, ease: [0.22, 1, 0.36, 1] }}
          className="absolute inset-0 inline-flex items-center justify-center"
        >
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/* ============================================================================
   StableLabel: CSS inline-grid width-locking primitive (fix-layout-shift)
   Stacks all possible state labels in the same 1x1 grid cell so buttons never
   change width or shift neighbors, with clean clipped vertical slot-roll.
   ============================================================================ */
export function StableLabel({
  labels,
  active,
  className = "",
}: {
  labels: React.ReactNode[];
  active: number;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const safeIndex = Math.max(0, Math.min(labels.length - 1, active));

  return (
    <span className={`inline-grid place-items-center overflow-hidden ${className}`}>
      {labels.map((label, idx) =>
        idx === safeIndex ? null : (
          <span
            key={`sizer-${idx}`}
            aria-hidden="true"
            className="pointer-events-none invisible col-start-1 row-start-1 whitespace-nowrap select-none"
          >
            {label}
          </span>
        )
      )}
      <AnimatePresence initial={false}>
        <motion.span
          key={safeIndex}
          initial={
            reduced
              ? { opacity: 0 }
              : { opacity: 0, y: "65%" }
          }
          animate={
            reduced
              ? { opacity: 1 }
              : { opacity: 1, y: "0%" }
          }
          exit={
            reduced
              ? { opacity: 0 }
              : { opacity: 0, y: "-65%" }
          }
          transition={
            reduced
              ? { duration: 0.08 }
              : { type: "spring", duration: 0.28, bounce: 0 }
          }
          className="col-start-1 row-start-1 whitespace-nowrap"
        >
          {labels[safeIndex]}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/* ============================================================================
   Halcyon Brand Mark SVG: true transparent Bayer-dithered ringed planet glyph
   (extracted cleanly from docs/halcyon.svg without the dark square tile)
   ============================================================================ */
const HALCYON_MARK_DIM_PATH =
  "M40 6h1v1h-1zM42 6h1v1h-1zM44 6h1v1h-1zM46 6h1v1h-1zM32 8h1v1h-1zM34 8h1v1h-1zM36 8h3v1h-3zM40 8h1v1h-1zM42 8h1v1h-1zM44 8h1v1h-1zM46 8h1v1h-1zM10 9h1v1h-1zM36 9h1v1h-1zM38 9h1v1h-1zM28 10h1v1h-1zM30 10h1v1h-1zM32 10h1v1h-1zM37 10h2v1h-2zM40 10h1v1h-1zM42 10h1v1h-1zM35 11h1v1h-1zM39 11h1v1h-1zM43 11h1v1h-1zM30 12h1v1h-1zM32 12h1v1h-1zM34 12h1v1h-1zM36 12h1v1h-1zM38 12h1v1h-1zM40 12h1v1h-1zM42 12h1v1h-1zM44 12h1v1h-1zM31 13h1v1h-1zM33 13h1v1h-1zM39 13h1v1h-1zM41 13h1v1h-1zM34 18h1v1h-1zM8 20h1v1h-1zM6 22h1v1h-1zM4 24h1v1h-1zM7 25h1v1h-1zM0 26h1v1h-1zM2 26h1v1h-1zM6 26h1v1h-1zM39 27h1v1h-1zM0 28h1v1h-1zM4 28h1v1h-1zM3 29h1v1h-1zM5 29h1v1h-1zM2 30h1v1h-1zM4 30h1v1h-1zM3 31h1v1h-1zM33 31h1v1h-1zM0 32h1v1h-1zM2 32h1v1h-1zM34 32h1v1h-1zM1 33h1v1h-1zM3 33h1v1h-1zM0 34h1v1h-1zM2 34h1v1h-1zM32 34h1v1h-1zM25 35h1v1h-1zM30 36h1v1h-1zM38 37h1v1h-1zM24 38h1v1h-1zM26 38h1v1h-1zM17 39h1v1h-1zM11 41h1v1h-1zM1 43h1v1h-1zM5 43h1v1h-1z";

const HALCYON_MARK_LIT_PATH =
  "M37 9h1v1h-1zM18 11h6v1h-6zM25 11h1v1h-1zM27 11h1v1h-1zM15 12h15v1h-15zM45 12h2v1h-2zM14 13h12v1h-12zM27 13h3v1h-3zM43 13h3v1h-3zM13 14h19v1h-19zM41 14h6v1h-6zM12 15h12v1h-12zM25 15h1v1h-1zM27 15h1v1h-1zM29 15h1v1h-1zM31 15h1v1h-1zM42 15h4v1h-4zM11 16h16v1h-16zM28 16h1v1h-1zM30 16h1v1h-1zM32 16h1v1h-1zM42 16h4v1h-4zM10 17h16v1h-16zM27 17h1v1h-1zM29 17h1v1h-1zM41 17h5v1h-5zM47 17h1v1h-1zM10 18h19v1h-19zM30 18h1v1h-1zM32 18h1v1h-1zM41 18h4v1h-4zM46 18h2v1h-2zM9 19h11v1h-11zM21 19h3v1h-3zM25 19h1v1h-1zM27 19h1v1h-1zM41 19h3v1h-3zM47 19h1v1h-1zM9 20h18v1h-18zM28 20h1v1h-1zM30 20h1v1h-1zM32 20h1v1h-1zM40 20h3v1h-3zM45 20h2v1h-2zM9 21h13v1h-13zM23 21h1v1h-1zM25 21h1v1h-1zM27 21h1v1h-1zM29 21h1v1h-1zM39 21h3v1h-3zM45 21h1v1h-1zM8 22h17v1h-17zM26 22h1v1h-1zM28 22h1v1h-1zM30 22h1v1h-1zM38 22h3v1h-3zM43 22h2v1h-2zM46 22h1v1h-1zM9 23h11v1h-11zM21 23h1v1h-1zM23 23h1v1h-1zM25 23h1v1h-1zM27 23h1v1h-1zM37 23h3v1h-3zM41 23h1v1h-1zM43 23h1v1h-1zM8 24h15v1h-15zM24 24h1v1h-1zM26 24h1v1h-1zM28 24h1v1h-1zM30 24h1v1h-1zM32 24h1v1h-1zM36 24h3v1h-3zM40 24h3v1h-3zM44 24h1v1h-1zM8 25h10v1h-10zM19 25h1v1h-1zM21 25h1v1h-1zM23 25h1v1h-1zM25 25h1v1h-1zM35 25h3v1h-3zM39 25h1v1h-1zM41 25h1v1h-1zM8 26h13v1h-13zM22 26h1v1h-1zM24 26h1v1h-1zM26 26h1v1h-1zM28 26h1v1h-1zM30 26h1v1h-1zM33 26h3v1h-3zM38 26h1v1h-1zM40 26h1v1h-1zM9 27h1v1h-1zM11 27h1v1h-1zM13 27h1v1h-1zM15 27h1v1h-1zM17 27h1v1h-1zM19 27h1v1h-1zM21 27h1v1h-1zM23 27h1v1h-1zM32 27h3v1h-3zM37 27h1v1h-1zM9 28h10v1h-10zM20 28h1v1h-1zM22 28h1v1h-1zM24 28h1v1h-1zM26 28h1v1h-1zM28 28h1v1h-1zM30 28h4v1h-4zM35 28h2v1h-2zM38 28h1v1h-1zM9 29h1v1h-1zM11 29h1v1h-1zM13 29h1v1h-1zM15 29h1v1h-1zM17 29h1v1h-1zM19 29h1v1h-1zM21 29h1v1h-1zM29 29h3v1h-3zM33 29h1v1h-1zM35 29h1v1h-1zM9 30h4v1h-4zM14 30h3v1h-3zM18 30h1v1h-1zM20 30h1v1h-1zM22 30h1v1h-1zM24 30h1v1h-1zM27 30h3v1h-3zM32 30h1v1h-1zM34 30h1v1h-1zM11 31h1v1h-1zM13 31h1v1h-1zM15 31h1v1h-1zM17 31h1v1h-1zM19 31h1v1h-1zM25 31h3v1h-3zM31 31h1v1h-1zM10 32h3v1h-3zM14 32h1v1h-1zM16 32h1v1h-1zM18 32h1v1h-1zM20 32h1v1h-1zM23 32h4v1h-4zM28 32h3v1h-3zM32 32h1v1h-1zM11 33h3v1h-3zM17 33h1v1h-1zM21 33h4v1h-4zM27 33h1v1h-1zM29 33h1v1h-1zM12 34h3v1h-3zM18 34h5v1h-5zM26 34h1v1h-1zM28 34h1v1h-1zM2 35h2v1h-2zM15 35h5v1h-5zM23 35h1v1h-1zM0 36h6v1h-6zM10 36h8v1h-8zM20 36h3v1h-3zM24 36h1v1h-1zM0 37h16v1h-16zM19 37h1v1h-1zM21 37h1v1h-1zM0 38h12v1h-12zM15 38h2v1h-2zM18 38h1v1h-1zM20 38h1v1h-1zM1 39h1v1h-1zM3 39h1v1h-1zM5 39h1v1h-1zM7 39h1v1h-1zM13 39h1v1h-1zM15 39h1v1h-1zM8 40h3v1h-3zM12 40h1v1h-1zM14 40h1v1h-1zM16 40h1v1h-1zM1 41h1v1h-1zM3 41h1v1h-1zM5 41h1v1h-1zM7 41h1v1h-1zM9 41h1v1h-1zM0 42h1v1h-1zM2 42h1v1h-1zM4 42h1v1h-1zM6 42h1v1h-1zM8 42h1v1h-1zM10 42h1v1h-1zM3 43h1v1h-1zM0 44h1v1h-1z";

export const HalcyonMark = memo(function HalcyonMark({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      shapeRendering="crispEdges"
      className="shrink-0"
      style={{ width: size, height: size }}
    >
      <path fill="currentColor" opacity="0.45" d={HALCYON_MARK_DIM_PATH} />
      <path fill="currentColor" opacity="1" d={HALCYON_MARK_LIT_PATH} />
    </svg>
  );
});

/* ============================================================================
   TactileDownloadButton: Machined concentric pill CTA (cta.gallery x Hushfall)
   Features an inset circular glyph well with dual-arrow drop-in choreography
   and a hairline-separated monospace version stamp (0 CLS, zero conic slop).
   ============================================================================ */
export function TactileDownloadButton({
  href,
  version,
  label = "Download for Windows",
  variant = "primary",
  className = "",
}: {
  href: string;
  version?: string;
  label?: string;
  variant?: "primary" | "secondary";
  className?: string;
}) {
  const toneClass =
    variant === "secondary"
      ? "border border-[var(--border-strong)] bg-[var(--bg-surface)]/85 text-[var(--text-primary)] hover:border-[var(--accent-planet)]/60 hover:bg-[var(--bg-hover)]"
      : "bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]";
  const padRight = version ? "pr-4" : "pr-5";

  return (
    <a
      href={href}
      className={`tactile-cta inline-flex h-[48px] items-center justify-center gap-3 rounded-full py-1.5 ${padRight} pl-1.5 text-[14.5px] font-semibold tracking-[-0.01em] whitespace-nowrap ${toneClass} ${className}`}
    >
      <span
        aria-hidden="true"
        className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-current/12"
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 16 16"
          fill="none"
          className="tactile-cta__arrow-out absolute"
        >
          <path
            d="M8 2.75v7.25m0 0L5.25 7.25M8 10l2.75-2.75M3.25 12.75h9.5"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <svg
          width="15"
          height="15"
          viewBox="0 0 16 16"
          fill="none"
          className="tactile-cta__arrow-in absolute"
        >
          <path
            d="M8 2.75v7.25m0 0L5.25 7.25M8 10l2.75-2.75M3.25 12.75h9.5"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <span>{label}</span>
      {version && (
        <span className="font-mono-tech border-l border-current/20 pl-2.5 text-[12px] font-medium opacity-70 tabular-nums">
          {version}
        </span>
      )}
    </a>
  );
}

/* ============================================================================
   ArchitecturalFrame: Precision instrument chassis with corner registration
   crosshair ticks (+) replacing generic glowing SaaS aura wrappers.
   ============================================================================ */
export function ArchitecturalFrame({
  children,
  panelProps,
  className = "",
}: {
  children: React.ReactNode;
  panelProps?: Record<string, string>;
  className?: string;
}) {
  return (
    <div className={`relative ${className}`}>
      <span aria-hidden="true" className="arch-tick -top-[5px] -left-[5px] hidden sm:block" />
      <span aria-hidden="true" className="arch-tick -top-[5px] -right-[5px] hidden sm:block" />
      <span aria-hidden="true" className="arch-tick -bottom-[5px] -left-[5px] hidden sm:block" />
      <span aria-hidden="true" className="arch-tick -bottom-[5px] -right-[5px] hidden sm:block" />
      <div className="app-slice relative z-10 h-full" {...panelProps}>
        {children}
      </div>
    </div>
  );
}

const CROSS_SLIDE_EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Zero-layout-measurement GPU cross-slide slot (grid col-start-1 row-start-1 + mode="sync").
 * Replaces repetitive AnimatePresence text/label swap boilerplate across slices & chapters.
 */
export function CrossSlide({
  contentKey,
  children,
  offsetY = 6,
  duration = 0.22,
  className = "",
  itemClassName = "",
  itemStyle,
}: {
  contentKey: string | number;
  children: React.ReactNode;
  offsetY?: number;
  duration?: number;
  className?: string;
  itemClassName?: string;
  itemStyle?: React.CSSProperties;
}) {
  const reduced = Boolean(useReducedMotion());
  return (
    <div className={`grid overflow-hidden ${className}`}>
      <AnimatePresence initial={false} mode="sync">
        <motion.div
          key={contentKey}
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: offsetY }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: -offsetY }}
          transition={reduced ? { duration: 0.1 } : { duration, ease: CROSS_SLIDE_EASE }}
          className={`col-start-1 row-start-1 ${itemClassName}`}
          style={itemStyle}
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/* ============================================================================
   useIdleImagePreload: Warm-decodes image bitmaps during browser idle so
   interactive game/tab switches never stall waiting for cold image decode.
   ============================================================================ */
const preloadedImages = new Set<string>();

export function useIdleImagePreload(urls: readonly string[], timeout = 1500) {
  useEffect(() => {
    const pending = urls.filter((u) => !preloadedImages.has(u));
    if (pending.length === 0) return;

    let cancelled = false;
    let cursor = 0;
    let idleId = 0;
    let timerId = 0;

    const w = window as Window & {
      requestIdleCallback?: (
        cb: (deadline?: { timeRemaining?: () => number }) => void,
        opts?: { timeout: number }
      ) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    const scheduleNext = (delayMs: number) => {
      if (cancelled || cursor >= pending.length) return;
      if (w.requestIdleCallback) {
        idleId = w.requestIdleCallback(warmSlice, { timeout });
      } else {
        timerId = window.setTimeout(() => warmSlice(), delayMs);
      }
    };

    const warmSlice = (deadline?: { timeRemaining?: () => number }) => {
      idleId = 0;
      timerId = 0;
      if (cancelled) return;
      // Stagger 2-3 images per idle slice so main thread & decoder never spike on load
      let decodedInSlice = 0;
      const maxPerSlice = deadline?.timeRemaining && deadline.timeRemaining() > 10 ? 3 : 2;
      while (cursor < pending.length && decodedInSlice < maxPerSlice) {
        const url = pending[cursor++];
        if (preloadedImages.has(url)) continue;
        preloadedImages.add(url);
        decodedInSlice++;
        const img = new Image();
        img.decoding = "async";
        img.src = url;
        img.decode?.().catch(() => {});
      }
      if (cursor < pending.length) {
        timerId = window.setTimeout(() => scheduleNext(140), 90);
      }
    };

    scheduleNext(450);

    return () => {
      cancelled = true;
      if (idleId) w.cancelIdleCallback?.(idleId);
      if (timerId) window.clearTimeout(timerId);
    };
  }, [urls, timeout]);
}
