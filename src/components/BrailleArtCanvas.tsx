import { useEffect, useRef } from "react";
import { useVisualPrefs } from "../lib/preferences";

export type BrailleMotif =
  | "genshin"
  | "hsr"
  | "zzz"
  | "arknights"
  | "endfield"
  | "fgo"
  | "wuwa"
  | "nikke"
  | "morimens"
  | "silverpalace";

interface BrailleArtCanvasProps {
  imageSrc?: string;
  motif: BrailleMotif;
  anchor?: "bottom-right" | "top-right" | "center";
  active?: boolean;
  density?: "banner" | "card";
  surface?: "auto" | "dark";
  className?: string;
}

// Unicode Braille dot bit positions for a 2x4 subpixel cell:
// (0,0)=0x01, (0,1)=0x02, (0,2)=0x04, (0,3)=0x40
// (1,0)=0x08, (1,1)=0x10, (1,2)=0x20, (1,3)=0x80
const DOT_BITS = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
];

// 4x4 Bayer ordered dithering matrix (0..15) for crisp stippled Braille shading
const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

interface SampledCell {
  x: number;
  y: number;
  cellX: number;
  cellY: number;
  mask: number;
  r: number;
  g: number;
  b: number;
  lum: number;
  phase: number;
  sparkleSeed: number;
}

interface SampledMaskCacheEntry {
  cells: SampledCell[];
  sparkleCells: SampledCell[];
}

const BRAILLE_MASK_CACHE_MAX = 16;
const brailleMaskCache = new Map<string, SampledMaskCacheEntry>();
const decodedImageCache = new Map<string, HTMLImageElement>();

// Lightweight module-level frame-budget queue so mounting 9 game cards simultaneously
// spreads initial sampling & base-layer builds across frames (max 2 canvases / ~6ms per rAF).
interface BrailleBuildTask {
  run: () => void;
  cancelled: boolean;
}
const brailleBuildQueue: BrailleBuildTask[] = [];
let brailleBuildRaf = 0;

function flushBrailleBuildQueue() {
  brailleBuildRaf = 0;
  const deadline = performance.now() + 6;
  let executed = 0;
  while (brailleBuildQueue.length > 0 && executed < 2) {
    const task = brailleBuildQueue.shift()!;
    if (task.cancelled) continue;
    task.run();
    executed++;
    if (performance.now() >= deadline) break;
  }
  if (brailleBuildQueue.length > 0) {
    brailleBuildRaf = window.requestAnimationFrame(flushBrailleBuildQueue);
  }
}

function scheduleBrailleBuild(run: () => void): () => void {
  const task: BrailleBuildTask = { run, cancelled: false };
  brailleBuildQueue.push(task);
  if (brailleBuildRaf === 0) {
    brailleBuildRaf = window.requestAnimationFrame(flushBrailleBuildQueue);
  }
  return () => {
    task.cancelled = true;
  };
}

function getCachedBrailleMask(key: string): SampledMaskCacheEntry | undefined {
  const hit = brailleMaskCache.get(key);
  if (!hit) return undefined;
  // Promote to most-recently-used
  brailleMaskCache.delete(key);
  brailleMaskCache.set(key, hit);
  return hit;
}

function setCachedBrailleMask(key: string, value: SampledMaskCacheEntry) {
  if (brailleMaskCache.has(key)) {
    brailleMaskCache.delete(key);
  }
  brailleMaskCache.set(key, value);
  while (brailleMaskCache.size > BRAILLE_MASK_CACHE_MAX) {
    const oldestKey = brailleMaskCache.keys().next().value;
    if (oldestKey === undefined) break;
    brailleMaskCache.delete(oldestKey);
  }
}

function getCachedImage(src: string): HTMLImageElement | undefined {
  const hit = decodedImageCache.get(src);
  if (!hit) return undefined;
  decodedImageCache.delete(src);
  decodedImageCache.set(src, hit);
  return hit;
}

function setCachedImage(src: string, img: HTMLImageElement) {
  if (decodedImageCache.has(src)) {
    decodedImageCache.delete(src);
  }
  decodedImageCache.set(src, img);
  while (decodedImageCache.size > BRAILLE_MASK_CACHE_MAX) {
    const oldestKey = decodedImageCache.keys().next().value;
    if (oldestKey === undefined) break;
    decodedImageCache.delete(oldestKey);
  }
}

export function BrailleArtCanvas(props: BrailleArtCanvasProps) {
  const { showBrailleArt } = useVisualPrefs();
  if (!showBrailleArt) return null;
  return <BrailleArtCanvasInner {...props} />;
}

function BrailleArtCanvasInner({
  imageSrc,
  motif,
  anchor = "center",
  active = false,
  density = "banner",
  surface = "auto",
  className,
}: BrailleArtCanvasProps) {
  const {
    shimmerAsciiArt,
    highDpiCanvas,
    enableAnimations,
    lowPerformanceMode,
  } = useVisualPrefs();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef({ x: -1000, y: -1000, inside: false, strength: 0 });
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const shouldShimmer =
      enableAnimations && shimmerAsciiArt && !lowPerformanceMode && !reducedMotion;
    const allowHoverGlow =
      enableAnimations && !lowPerformanceMode && !reducedMotion;
    const useFadeIn = enableAnimations && !reducedMotion;
    const HOVER_RADIUS = 140;
    const HOVER_FADE_IN_MS = 110;
    const HOVER_FADE_OUT_MS = 240;

    pointerRef.current.inside = false;
    pointerRef.current.strength = 0;

    let rafId = 0;
    let cancelled = false;
    let isIntersecting = true;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let cachedRect: DOMRect | null = null;
    let sampledCells: SampledCell[] = [];
    let sparkleCells: SampledCell[] = [];
    let loadedImg: HTMLImageElement | null = null;
    let baseCanvas: HTMLCanvasElement | null = null;
    let baseTheme = "";
    let hasPainted = false;
    let cancelQueuedBuild: (() => void) | null = null;

    if (useFadeIn && imageSrc) {
      canvas.style.opacity = "0";
      canvas.style.transition = "opacity 180ms cubic-bezier(0.23, 1, 0.32, 1)";
    } else {
      canvas.style.opacity = "1";
      canvas.style.transition = "";
    }

    const revealCanvas = () => {
      if (hasPainted) return;
      hasPainted = true;
      canvas.style.opacity = "1";
    };

    const releaseBaseCanvas = () => {
      if (baseCanvas) {
        baseCanvas.width = 0;
        baseCanvas.height = 0;
        baseCanvas = null;
      }
    };

    // Device-pixel-snapped dot metrics (updated in resize() for active dpr) so every dot lands
    // on identical integer device pixels — completely eliminating fractional-pixel plaid/moiré grids.
    const targetPitch = density === "banner" ? 2.2 : 2.15;
    let devicePitch = 2;
    let deviceDot = 1;
    let deviceInset = 0;
    let dotPitch = 2;
    let cellW = 4;
    let cellH = 8;

    const updateDotMetrics = (activeDpr: number) => {
      devicePitch = Math.max(2, Math.round(targetPitch * activeDpr));
      deviceDot = Math.max(
        1,
        Math.min(devicePitch - 1, Math.round(devicePitch * 0.55))
      );
      deviceInset = Math.floor((devicePitch - deviceDot) / 2);
      dotPitch = devicePitch / activeDpr;
      cellW = dotPitch * 2;
      cellH = dotPitch * 4;
    };
    updateDotMetrics(1);

    // Caller must set identity transform (1, 0, 0, 1, 0, 0) once before invoking in a loop
    const drawBrailleMask = (
      targetCtx: CanvasRenderingContext2D,
      mask: number,
      cellX: number,
      cellY: number
    ) => {
      // Draw directly in integer device pixels to avoid any floating-point subpixel phase drift
      const baseX = Math.round(cellX * dpr) + deviceInset;
      const baseY = Math.round(cellY * dpr) + deviceInset;
      for (let dy = 0; dy < 4; dy++) {
        const py = baseY + dy * devicePitch;
        const rowBits = DOT_BITS[dy];
        if (mask & rowBits[0]) {
          targetCtx.fillRect(baseX, py, deviceDot, deviceDot);
        }
        if (mask & rowBits[1]) {
          targetCtx.fillRect(baseX + devicePitch, py, deviceDot, deviceDot);
        }
      }
    };

    const colorForCell = (cell: SampledCell, lift: number, isLightSurface: boolean) => {
      const clampedLift = Math.min(0.45, lift);
      let r: number;
      let g: number;
      let b: number;
      let alpha = 0.42 + Math.pow(cell.lum, 1.15) * 0.48;

      if (isLightSurface) {
        // True high-contrast print ink on warm paper:
        // Keep dark shadows genuinely dark charcoal/navy ink, and colored details rich & deep.
        const darken = 0.56 + clampedLift * 0.28;
        r = Math.max(12, Math.min(200, Math.round(cell.r * darken)));
        g = Math.max(12, Math.min(200, Math.round(cell.g * darken)));
        b = Math.max(16, Math.min(215, Math.round(cell.b * (darken + 0.04))));
        alpha = Math.max(0.55, Math.min(0.98, 0.66 + cell.lum * 0.32 + clampedLift * 0.12));
      } else {
        r = Math.min(255, Math.round(cell.r + (255 - cell.r) * clampedLift));
        g = Math.min(255, Math.round(cell.g + (255 - cell.g) * clampedLift));
        b = Math.min(255, Math.round(cell.b + (255 - cell.b) * clampedLift));
        alpha = Math.max(0.18, Math.min(0.92, alpha + clampedLift * 0.24));
      }
      return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
    };

    const rebuildBaseLayer = () => {
      if (width <= 0 || height <= 0 || sampledCells.length === 0) {
        releaseBaseCanvas();
        return;
      }
      const isLightSurface =
        surface !== "dark" && document.documentElement.dataset.theme === "light";
      baseTheme = isLightSurface ? "light" : "dark";

      const offW = Math.max(1, Math.round(width * dpr));
      const offH = Math.max(1, Math.round(height * dpr));
      const off = document.createElement("canvas");
      off.width = offW;
      off.height = offH;
      const octx = off.getContext("2d");
      if (!octx) {
        off.width = 0;
        off.height = 0;
        return;
      }

      // Direct ImageData pixel stamping — eliminates 8,000–15,000 fillRect() calls and
      // thousands of rgba(...) string allocations per canvas (10–50x faster).
      const imgData = octx.createImageData(offW, offH);
      const pixels = imgData.data;

      for (let i = 0; i < sampledCells.length; i++) {
        const cell = sampledCells[i];
        let r: number;
        let g: number;
        let b: number;
        let aByte: number;

        if (isLightSurface) {
          r = Math.max(12, Math.min(200, Math.round(cell.r * 0.56)));
          g = Math.max(12, Math.min(200, Math.round(cell.g * 0.56)));
          b = Math.max(16, Math.min(215, Math.round(cell.b * 0.6)));
          const alpha = Math.max(0.55, Math.min(0.98, 0.66 + cell.lum * 0.32));
          aByte = Math.round(alpha * 255);
        } else {
          r = cell.r > 255 ? 255 : cell.r;
          g = cell.g > 255 ? 255 : cell.g;
          b = cell.b > 255 ? 255 : cell.b;
          const alpha = Math.max(
            0.18,
            Math.min(0.92, 0.42 + Math.pow(cell.lum, 1.15) * 0.48)
          );
          aByte = Math.round(alpha * 255);
        }

        const baseX = Math.round(cell.cellX * dpr) + deviceInset;
        const baseY = Math.round(cell.cellY * dpr) + deviceInset;
        const mask = cell.mask;

        for (let dy = 0; dy < 4; dy++) {
          const py0 = baseY + dy * devicePitch;
          const rowBits = DOT_BITS[dy];
          if (mask & rowBits[0]) {
            for (let sy = 0; sy < deviceDot; sy++) {
              const py = py0 + sy;
              if (py < 0 || py >= offH) continue;
              const rowOff = py * offW;
              for (let sx = 0; sx < deviceDot; sx++) {
                const px = baseX + sx;
                if (px < 0 || px >= offW) continue;
                const pIdx = (rowOff + px) << 2;
                pixels[pIdx] = r;
                pixels[pIdx + 1] = g;
                pixels[pIdx + 2] = b;
                pixels[pIdx + 3] = aByte;
              }
            }
          }
          if (mask & rowBits[1]) {
            const x1 = baseX + devicePitch;
            for (let sy = 0; sy < deviceDot; sy++) {
              const py = py0 + sy;
              if (py < 0 || py >= offH) continue;
              const rowOff = py * offW;
              for (let sx = 0; sx < deviceDot; sx++) {
                const px = x1 + sx;
                if (px < 0 || px >= offW) continue;
                const pIdx = (rowOff + px) << 2;
                pixels[pIdx] = r;
                pixels[pIdx + 1] = g;
                pixels[pIdx + 2] = b;
                pixels[pIdx + 3] = aByte;
              }
            }
          }
        }
      }

      octx.putImageData(imgData, 0, 0);
      releaseBaseCanvas();
      baseCanvas = off;
    };

    const getSampleCacheKey = (cols: number, rows: number, isLightSurface: boolean) =>
      `${imageSrc ?? ""}|${cols}x${rows}|${anchor}|${density}|${isLightSurface ? "L" : "D"}|${devicePitch}|${dpr}`;

    const tryHydrateFromCache = (): boolean => {
      if (!imageSrc || width <= 0 || height <= 0) return false;
      const isLightSurface =
        surface !== "dark" && document.documentElement.dataset.theme === "light";
      const cols = Math.max(1, Math.ceil(width / cellW));
      const rows = Math.max(1, Math.ceil(height / cellH));
      const cached = getCachedBrailleMask(getSampleCacheKey(cols, rows, isLightSurface));
      if (!cached) return false;
      baseTheme = isLightSurface ? "light" : "dark";
      sampledCells = cached.cells;
      sparkleCells = cached.sparkleCells;
      rebuildBaseLayer();
      return true;
    };

    const sampleImage = () => {
      if (width <= 0 || height <= 0) return;
      if (tryHydrateFromCache()) return;
      if (!loadedImg) return;
      const isLightSurface =
        surface !== "dark" && document.documentElement.dataset.theme === "light";
      baseTheme = isLightSurface ? "light" : "dark";

      const cols = Math.max(1, Math.ceil(width / cellW));
      const rows = Math.max(1, Math.ceil(height / cellH));
      const cacheKey = getSampleCacheKey(cols, rows, isLightSurface);

      const off = document.createElement("canvas");
      const sampleW = cols * 2;
      const sampleH = rows * 4;
      off.width = sampleW;
      off.height = sampleH;
      const octx = off.getContext("2d", { willReadFrequently: true });
      if (!octx) return;

      // Smart crop-safe framing:
      // Cap the effective cover aspect ratio to the default window's proportion so every image
      // (including 1:1 art like WuWa and 2.1:1 banners) keeps identical default-window framing
      // when maximized/widened, pinned right with a soft left feather.
      const imgAspect = loadedImg.width / Math.max(1, loadedImg.height);
      const boxAspect = sampleW / Math.max(1, sampleH);
      const maxCoverAspect = density === "banner" ? 2.95 : 1.85;
      const effectiveBoxAspect = Math.min(boxAspect, maxCoverAspect);
      let drawW = sampleW;
      let drawH = sampleH;
      let offsetX = 0;
      let offsetY = 0;

      if (imgAspect > effectiveBoxAspect) {
        drawH = sampleH;
        drawW = sampleH * imgAspect;
        offsetX =
          anchor === "bottom-right" || anchor === "top-right" || boxAspect > maxCoverAspect
            ? sampleW - drawW
            : (sampleW - drawW) * 0.5;
      } else {
        drawW = sampleH * effectiveBoxAspect;
        drawH = drawW / imgAspect;
        offsetX = sampleW - drawW;
        offsetY =
          anchor === "bottom-right"
            ? sampleH - drawH
            : anchor === "top-right"
            ? 0
            : (sampleH - drawH) * 0.5;
      }

      octx.drawImage(loadedImg, offsetX, offsetY, drawW, drawH);

      // Softly feather the left edge of the artwork when pinned right inside a wider banner
      if (offsetX > 0.5) {
        octx.save();
        octx.globalCompositeOperation = "destination-in";
        const featherW = Math.min(drawW * 0.28, sampleW * 0.25);
        const grad = octx.createLinearGradient(0, 0, sampleW, 0);
        grad.addColorStop(0, "rgba(0, 0, 0, 0)");
        grad.addColorStop(Math.min(1, offsetX / sampleW), "rgba(0, 0, 0, 0)");
        grad.addColorStop(
          Math.min(1, (offsetX + featherW) / sampleW),
          "rgba(0, 0, 0, 1)"
        );
        grad.addColorStop(1, "rgba(0, 0, 0, 1)");
        octx.fillStyle = grad;
        octx.fillRect(0, 0, sampleW, sampleH);
        octx.restore();
      }

      let data: Uint8ClampedArray;
      try {
        data = octx.getImageData(0, 0, sampleW, sampleH).data;
      } catch {
        off.width = 0;
        off.height = 0;
        return;
      }
      // Immediately release temporary sampling canvas GPU memory (critical on iOS Safari)
      off.width = 0;
      off.height = 0;

      const cells: SampledCell[] = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          let mask = 0;
          let rSum = 0;
          let gSum = 0;
          let bSum = 0;
          let count = 0;
          let maxLum = 0;

          for (let dy = 0; dy < 4; dy++) {
            for (let dx = 0; dx < 2; dx++) {
              const px = c * 2 + dx;
              const py = r * 4 + dy;
              const idx = (py * sampleW + px) * 4;
              const pr = data[idx];
              const pg = data[idx + 1];
              const pb = data[idx + 2];
              const pa = data[idx + 3] / 255;
              const lum = (0.2126 * pr + 0.7152 * pg + 0.0722 * pb) * pa;

              if (isLightSurface) {
                // Light-mode ink stippling: DARK & richly colored pixels get dense Braille ink dots;
                // bright whites stay clean paper (no photo-negative inversion!)
                const mx = Math.max(pr, pg, pb);
                const mn = Math.min(pr, pg, pb);
                const sat = mx > 0 ? (mx - mn) / mx : 0;
                const darkness = pa > 0.08 ? ((255 - lum) * 0.88 + sat * 72) * pa : 0;
                const inkStrength = Math.min(255, Math.pow(Math.min(1, darkness / 255), 0.82) * 255);
                if (inkStrength > maxLum) maxLum = inkStrength;
                const threshold = 22 + (BAYER_4X4[py & 3][px & 3] / 16) * 195;
                if (inkStrength > threshold) {
                  mask |= DOT_BITS[dy][dx];
                  rSum += pr;
                  gSum += pg;
                  bSum += pb;
                  count++;
                }
              } else {
                // Dark-mode luminous stippling: preserve shadow depth & midtone detail without blowing out highlights
                const liftedLum = pa > 0.05 ? Math.pow(lum / 255, 0.88) * 255 : 0;
                if (liftedLum > maxLum) maxLum = liftedLum;
                const threshold = 22 + (BAYER_4X4[py & 3][px & 3] / 16) * 195;
                if (liftedLum > threshold) {
                  mask |= DOT_BITS[dy][dx];
                  rSum += pr;
                  gSum += pg;
                  bSum += pb;
                  count++;
                }
              }
            }
          }

          if (mask !== 0 && count > 0) {
            const avgR = rSum / count;
            const avgG = gSum / count;
            const avgB = bSum / count;
            const cr = isLightSurface
              ? Math.max(18, Math.min(210, Math.round(avgR * 0.85)))
              : Math.min(255, Math.round(avgR * 1.05));
            const cg = isLightSurface
              ? Math.max(18, Math.min(210, Math.round(avgG * 0.85)))
              : Math.min(255, Math.round(avgG * 1.05));
            const cb = isLightSurface
              ? Math.max(22, Math.min(220, Math.round(avgB * 0.88)))
              : Math.min(255, Math.round(avgB * 1.08));
            const hash = Math.sin(c * 127.1 + r * 311.7) * 43758.5453;
            const sparkleSeed = hash - Math.floor(hash);
            cells.push({
              x: c * cellW + cellW * 0.5,
              y: r * cellH + cellH * 0.5,
              cellX: c * cellW,
              cellY: r * cellH,
              mask,
              r: cr,
              g: cg,
              b: cb,
              lum: maxLum / 255,
              phase: (c * 13.7 + r * 29.3) % (Math.PI * 2),
              sparkleSeed,
            });
          }
        }
      }
      sampledCells = cells;
      sparkleCells = cells.filter((c) => c.lum > 0.24 && c.sparkleSeed > 0.72);
      if (imageSrc) {
        setCachedBrailleMask(cacheKey, { cells: sampledCells, sparkleCells });
      }
      rebuildBaseLayer();
    };

    const queueSampleAndPaint = () => {
      if (cancelQueuedBuild) {
        cancelQueuedBuild();
        cancelQueuedBuild = null;
      }
      if (resizeResampleTimer !== null) {
        window.clearTimeout(resizeResampleTimer);
        resizeResampleTimer = null;
      }
      if (!imageSrc || width <= 0 || height <= 0) return;
      cancelQueuedBuild = scheduleBrailleBuild(() => {
        cancelQueuedBuild = null;
        if (cancelled || width <= 0 || height <= 0) return;
        sampleImage();
        if (baseCanvas) {
          lastFrameTime = 0;
          paintFrame(performance.now());
        }
      });
    };

    let resizeResampleTimer: number | null = null;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      cachedRect = rect;
      dpr = highDpiCanvas ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      updateDotMetrics(dpr);
      const nextWidth = rect.width;
      const nextHeight = rect.height;
      if (nextWidth <= 0 || nextHeight <= 0) {
        width = 0;
        height = 0;
        releaseBaseCanvas();
        return;
      }
      const targetW = Math.max(1, Math.round(nextWidth * dpr));
      const targetH = Math.max(1, Math.round(nextHeight * dpr));
      const dimsChanged = canvas.width !== targetW || canvas.height !== targetH;
      width = nextWidth;
      height = nextHeight;

      if (dimsChanged) {
        canvas.width = targetW;
        canvas.height = targetH;
        // Immediately re-blit existing artwork synchronously so resizing (e.g. sidebar toggle)
        // NEVER wipes the canvas blank for even a single frame.
        if (baseCanvas && baseCanvas.width > 0 && baseCanvas.height > 0) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          const scale = Math.min(targetH / baseCanvas.height, targetW / baseCanvas.width);
          const drawW = Math.round(baseCanvas.width * scale);
          const drawH = Math.round(baseCanvas.height * scale);
          const drawX = targetW - drawW;
          const drawY = Math.round((targetH - drawH) / 2);
          ctx.drawImage(baseCanvas, drawX, drawY, drawW, drawH);
        }
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (imageSrc) {
        if (baseCanvas && dimsChanged) {
          // Debounce high-cost resample while sidebar/window is actively animating, then
          // snap cleanly to native DPI once the layout settles.
          if (resizeResampleTimer !== null) {
            window.clearTimeout(resizeResampleTimer);
          }
          resizeResampleTimer = window.setTimeout(() => {
            resizeResampleTimer = null;
            if (!cancelled) queueSampleAndPaint();
          }, 110);
        } else {
          queueSampleAndPaint();
        }
      } else if (!shouldShimmer && width > 0 && height > 0) {
        paintFrame(0);
      }
    };

    const invalidateRect = () => {
      cachedRect = null;
    };

    let hoverDirty = false;

    const needsLoop = () =>
      shouldShimmer ||
      (allowHoverGlow &&
        (hoverDirty ||
          (pointerRef.current.inside && pointerRef.current.strength < 0.996) ||
          (!pointerRef.current.inside && pointerRef.current.strength > 0.004)));

    const stopLoop = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    let lastFrameTime = 0;

    const startLoop = () => {
      if (cancelled || rafId !== 0 || document.hidden || !isIntersecting || !needsLoop()) {
        return;
      }
      lastFrameTime = 0;
      rafId = window.requestAnimationFrame(tick);
    };

    // Walk past the canvas and any pointer-events-none / absolutely-positioned decorative
    // wrappers so hover tracking always binds to the enclosing card or banner container,
    // staying active even when the pointer glides over z-10 text/buttons on the left side.
    const resolveHoverTarget = (el: HTMLCanvasElement): HTMLElement => {
      let node: HTMLElement | null = el.parentElement;
      while (node && node.parentElement) {
        const cs = window.getComputedStyle(node);
        if (cs.pointerEvents !== "none" && cs.position !== "absolute") {
          return node;
        }
        node = node.parentElement;
      }
      return node ?? el;
    };

    const hoverTarget = allowHoverGlow ? resolveHoverTarget(canvas) : null;

    const onMove = (e: PointerEvent) => {
      if (cancelled || width <= 0 || height <= 0) return;
      const rect = cachedRect ?? (cachedRect = canvas.getBoundingClientRect());
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const withinGlowZone =
        x >= -HOVER_RADIUS &&
        x <= width + HOVER_RADIUS &&
        y >= -HOVER_RADIUS &&
        y <= height + HOVER_RADIUS;

      if (withinGlowZone) {
        pointerRef.current.x = x;
        pointerRef.current.y = y;
        pointerRef.current.inside = true;
        hoverDirty = true;
        startLoop();
      } else if (pointerRef.current.inside) {
        pointerRef.current.inside = false;
        hoverDirty = true;
        if (pointerRef.current.strength > 0.004) {
          startLoop();
        }
      }
    };

    const onLeave = () => {
      pointerRef.current.inside = false;
      hoverDirty = true;
      if (pointerRef.current.strength > 0.004) {
        startLoop();
      }
    };

    if (allowHoverGlow && hoverTarget) {
      hoverTarget.addEventListener("pointermove", onMove, { passive: true });
      hoverTarget.addEventListener("pointerleave", onLeave);
      window.addEventListener("scroll", invalidateRect, { passive: true, capture: true });
      window.addEventListener("resize", invalidateRect, { passive: true });
    }

    const renderProcedural = (t: number) => {
      const cols = Math.max(1, Math.ceil(width / cellW));
      const rows = Math.max(1, Math.ceil(height / cellH));
      const isLightSurface =
        surface !== "dark" && document.documentElement.dataset.theme === "light";
      const isActive = activeRef.current;
      const speed = isActive ? 1.8 : 1.0;

      const px = pointerRef.current.x;
      const py = pointerRef.current.y;
      const hoverStrength = allowHoverGlow ? pointerRef.current.strength : 0;

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = c * cellW + cellW * 0.5;
          const y = r * cellH + cellH * 0.5;
          const nx = x / Math.max(1, width);
          const ny = y / Math.max(1, height);

          let intensity = 0;
          let mask = 0;
          let colR = 148;
          let colG = 197;
          let colB = 255;

          const hash = Math.sin(c * 127.1 + r * 311.7) * 43758.5453;
          const seed = hash - Math.floor(hash);

          if (motif === "arknights") {
            // Rhodes Island Originium diamond crystal + tactical scan grid (ice cyan)
            const cx = 0.68;
            const cy = 0.52;
            const dx = (nx - cx) * 1.5;
            const dy = ny - cy;
            const manhattan = Math.abs(dx) + Math.abs(dy);
            const outer = Math.exp(-Math.pow((manhattan - 0.42) * 18, 2));
            const inner = Math.exp(-Math.pow((manhattan - 0.22) * 20, 2));
            const core = manhattan < 0.14 ? 0.55 : 0;
            const diag = Math.exp(-Math.pow((Math.abs(dx) - Math.abs(dy)) * 18, 2)) * (manhattan < 0.44 ? 0.45 : 0);
            const grid = (c % 6 === 0 || r % 4 === 0) && manhattan < 0.6 ? 0.22 : 0;
            intensity = Math.min(1, outer + inner * 0.85 + core + diag + grid);
            colR = isLightSurface ? 28 : 56;
            colG = isLightSurface ? 112 : 189;
            colB = isLightSurface ? 168 : 248;
          } else if (motif === "endfield") {
            // Dijiang orbital telemetry beacon & contour rings (industrial amber/gold)
            const cx = 0.7;
            const cy = 0.54;
            const dx = (nx - cx) * 1.45;
            const dy = ny - cy;
            const dist = Math.hypot(dx, dy);
            const rings =
              Math.exp(-Math.pow((dist - 0.2) * 22, 2)) +
              Math.exp(-Math.pow((dist - 0.38) * 18, 2)) * 0.8 +
              Math.exp(-Math.pow((dist - 0.56) * 15, 2)) * 0.55;
            const cross =
              (Math.exp(-Math.pow(dx * 28, 2)) + Math.exp(-Math.pow(dy * 24, 2))) *
              (dist < 0.58 ? 0.45 : 0);
            const topo = Math.sin(nx * 14 + Math.cos(ny * 8) * 2) > 0.72 && ny > 0.62 ? 0.35 : 0;
            intensity = Math.min(1, rings + cross + topo);
            colR = isLightSurface ? 164 : 250;
            colG = isLightSurface ? 124 : 204;
            colB = isLightSurface ? 18 : 21;
          } else if (motif === "fgo") {
            // Chaldea astrolabe & Saint Quartz summoning ring (royal violet + gold)
            const cx = 0.68;
            const cy = 0.52;
            const dx = (nx - cx) * 1.45;
            const dy = ny - cy;
            const dist = Math.hypot(dx, dy);
            const angle = Math.atan2(dy, dx);
            const outerRing = Math.exp(-Math.pow((dist - 0.44) * 20, 2));
            const innerRing = Math.exp(-Math.pow((dist - 0.28) * 20, 2)) * 0.85;
            const rays = Math.pow(Math.abs(Math.cos(angle * 4)), 10) * (dist < 0.45 && dist > 0.08 ? 0.7 : 0);
            const core = Math.exp(-Math.pow(dist * 10, 2)) * 0.8;
            intensity = Math.min(1, outerRing + innerRing + rays + core);
            const goldCore = core > 0.3 || innerRing > 0.5;
            colR = isLightSurface ? (goldCore ? 156 : 104) : (goldCore ? 245 : 167);
            colG = isLightSurface ? (goldCore ? 116 : 74) : (goldCore ? 208 : 139);
            colB = isLightSurface ? (goldCore ? 34 : 186) : (goldCore ? 98 : 250);
          } else if (motif === "wuwa") {
            // Tacet harmonic echo waveforms (resonant seafoam teal)
            const waveA = 0.5 + Math.sin(nx * 9.5) * 0.22;
            const waveB = 0.5 + Math.cos(nx * 13.5 + 1.1) * 0.16;
            const waveC = 0.5 + Math.sin(nx * 6.0 - 0.8) * 0.28;
            const lineA = Math.exp(-Math.pow((ny - waveA) * 14, 2));
            const lineB = Math.exp(-Math.pow((ny - waveB) * 16, 2)) * 0.78;
            const lineC = Math.exp(-Math.pow((ny - waveC) * 12, 2)) * 0.55;
            const tacetMark = Math.exp(-Math.pow((nx - 0.72) * 16, 2)) * Math.exp(-Math.pow((ny - 0.5) * 6, 2)) * 0.65;
            intensity = Math.min(1, lineA + lineB + lineC + tacetMark);
            colR = isLightSurface ? 22 : 45;
            colG = isLightSurface ? 132 : 212;
            colB = isLightSurface ? 122 : 191;
          } else if (motif === "nikke") {
            // Ark tactical radar reticle & horizon scan (crimson coral)
            const cx = 0.7;
            const cy = 0.52;
            const dx = (nx - cx) * 1.45;
            const dy = ny - cy;
            const dist = Math.hypot(dx, dy);
            const ring1 = Math.exp(-Math.pow((dist - 0.38) * 20, 2));
            const ring2 = Math.exp(-Math.pow((dist - 0.18) * 24, 2)) * 0.9;
            const crosshair =
              (Math.exp(-Math.pow(dx * 32, 2)) * (Math.abs(dy) > 0.1 && Math.abs(dy) < 0.46 ? 0.75 : 0)) +
              (Math.exp(-Math.pow(dy * 26, 2)) * (Math.abs(dx) > 0.1 && Math.abs(dx) < 0.46 ? 0.75 : 0));
            const ticks = Math.abs(dist - 0.28) < 0.025 && (c + r) % 2 === 0 ? 0.55 : 0;
            intensity = Math.min(1, ring1 + ring2 + crosshair + ticks);
            colR = isLightSurface ? 186 : 251;
            colG = isLightSurface ? 56 : 113;
            colB = isLightSurface ? 76 : 133;
          } else if (motif === "morimens") {
            // Eldritch eclipse crescent & silver-key sigil rings (misty silver-teal + antique gold)
            const cx = 0.7;
            const cy = 0.5;
            const dx = (nx - cx) * 1.48;
            const dy = ny - cy;
            const dist = Math.hypot(dx, dy);
            const angle = Math.atan2(dy, dx);
            const eclipseOuter = Math.exp(-Math.pow((dist - 0.36) * 20, 2));
            const eclipseInner = Math.exp(-Math.pow((dist - 0.21) * 22, 2)) * 0.85;
            const crescentCut = Math.hypot(dx - 0.08, dy + 0.05) < 0.19 ? 0.35 : 1;
            const silverKey =
              Math.exp(-Math.pow(dx * 30, 2)) * (dy > 0.18 && dy < 0.52 ? 0.8 : 0) +
              Math.exp(-Math.pow((dy - 0.38) * 32, 2)) * (Math.abs(dx) < 0.11 ? 0.65 : 0);
            const ripple =
              Math.pow(0.5 + 0.5 * Math.sin(angle * 6 + dist * 10), 4) *
              (dist > 0.22 && dist < 0.46 ? 0.42 : 0);
            intensity = Math.min(1, (eclipseOuter + eclipseInner) * crescentCut + silverKey + ripple);
            const goldBit = silverKey > 0.35 || eclipseInner > 0.55;
            colR = isLightSurface ? (goldBit ? 148 : 54) : (goldBit ? 214 : 143);
            colG = isLightSurface ? (goldBit ? 116 : 116) : (goldBit ? 180 : 181);
            colB = isLightSurface ? (goldBit ? 56 : 112) : (goldBit ? 106 : 176);
          } else if (motif === "silverpalace") {
            // Victorian pocket-watch dial, fine clock ticks, and subtle magnifying-glass handle
            const cx = 0.7;
            const cy = 0.48;
            const dx = (nx - cx) * 1.48;
            const dy = ny - cy;
            const dist = Math.hypot(dx, dy);
            const angle = Math.atan2(dy, dx);
            const outerRim = Math.exp(-Math.pow((dist - 0.36) * 20, 2));
            const innerRim = Math.exp(-Math.pow((dist - 0.28) * 24, 2)) * 0.55;
            // 12 clock ticks around the dial face
            const tickWave = Math.pow(Math.abs(Math.cos(angle * 6)), 14);
            const ticks = tickWave * (dist > 0.25 && dist < 0.35 ? 0.8 : 0);
            // Crown bow at 12 o'clock
            const crown = Math.exp(-Math.pow((Math.hypot(dx, dy + 0.42) - 0.065) * 26, 2)) * 0.75;
            // Watch hands (roughly 10:10 / detective poise)
            const h1Proj = dx * -0.76 + dy * -0.65;
            const h1Perp = Math.abs(dx * 0.65 - dy * -0.76);
            const hourHand =
              h1Proj > 0.01 && h1Proj < 0.19
                ? Math.exp(-Math.pow(h1Perp * 34, 2)) * 0.92
                : 0;
            const h2Proj = dx * 0.82 + dy * -0.57;
            const h2Perp = Math.abs(dx * 0.57 + dy * 0.82);
            const minHand =
              h2Proj > 0.01 && h2Proj < 0.26
                ? Math.exp(-Math.pow(h2Perp * 38, 2)) * 0.85
                : 0;
            // Subtle angled magnifying-glass handle extending toward bottom-right
            const handleProj = (dx - 0.25) * 0.72 + (dy - 0.25) * 0.69;
            const handlePerp = Math.abs((dx - 0.25) * -0.69 + (dy - 0.25) * 0.72);
            const handle =
              handleProj > 0.0 && handleProj < 0.28
                ? Math.exp(-Math.pow(handlePerp * 26, 2)) * 0.72
                : 0;
            const centerPin = Math.exp(-Math.pow(dist * 24, 2)) * 0.85;
            intensity = Math.min(
              1,
              outerRim + innerRim + ticks + crown + hourHand + minHand + handle + centerPin
            );
            const goldBit = hourHand > 0.32 || minHand > 0.32 || centerPin > 0.4 || crown > 0.4;
            colR = isLightSurface ? (goldBit ? 148 : 68) : (goldBit ? 214 : 165);
            colG = isLightSurface ? (goldBit ? 118 : 90) : (goldBit ? 180 : 185);
            colB = isLightSurface ? (goldBit ? 58 : 132) : (goldBit ? 106 : 214);
          } else {
            // Fallback orbital starfield
            const dist = Math.hypot((nx - 0.7) * 1.4, ny - 0.55);
            intensity = Math.exp(-Math.pow((dist - 0.35) * 16, 2));
          }

          if (intensity < 0.14) continue;

          // Bayer dithered Braille mask so procedural art has the same delicate stipple
          const threshold = 0.16 + (BAYER_4X4[r & 3][c & 3] / 16) * 0.65;
          if (intensity < threshold) continue;
          mask = intensity > 0.74 ? 0xf7 : intensity > 0.48 ? 0xb6 : 0x24;

          // Subtle same-hue starlight sparkle + decoupled cursor hover illumination
          let lift = 0;
          if (shouldShimmer && seed > 0.58) {
            const pulse = Math.pow(0.5 + 0.5 * Math.sin(t * (0.9 + seed * 1.4) * speed + seed * 24), 5);
            lift += pulse * 0.38;
          }
          if (hoverStrength > 0.004) {
            const d = Math.hypot(x - px, y - py);
            if (d < HOVER_RADIUS) {
              const u = 1 - d / HOVER_RADIUS;
              const falloff = u * u * (3 - 2 * u);
              lift += falloff * 0.36 * hoverStrength;
            }
          }

          const clampedLift = Math.min(0.48, lift);
          const rOut = Math.min(255, Math.round(colR + (255 - colR) * clampedLift));
          const gOut = Math.min(255, Math.round(colG + (255 - colG) * clampedLift));
          const bOut = Math.min(255, Math.round(colB + (255 - colB) * clampedLift));
          const alpha = Math.min(0.95, intensity * (isLightSurface ? 0.82 : 0.88) + clampedLift * 0.25);

          ctx.fillStyle = `rgba(${rOut}, ${gOut}, ${bOut}, ${alpha.toFixed(3)})`;
          drawBrailleMask(ctx, mask, c * cellW, r * cellH);
        }
      }
      ctx.restore();
    };

    const paintFrame = (now: number) => {
      if (cancelled || width <= 0 || height <= 0) return;

      const t = shouldShimmer ? now * 0.001 : 0;
      ctx.clearRect(0, 0, width, height);

      if (imageSrc) {
        if (sampledCells.length > 0) {
          const isLightSurface =
            surface !== "dark" && document.documentElement.dataset.theme === "light";
          const currentTheme = isLightSurface ? "light" : "dark";
          if (!baseCanvas || baseTheme !== currentTheme) {
            // Re-sample the Braille dot matrix specifically for the active light/dark polarity
            sampleImage();
          }

          // 1. Single pixel-exact 1:1 blit + hoisted identity transform for shimmer/hover loops
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          if (baseCanvas) {
            ctx.drawImage(baseCanvas, 0, 0);
            revealCanvas();
          }

          const hoverStrength = allowHoverGlow ? pointerRef.current.strength : 0;
          const devCellW = devicePitch * 2;
          const devCellH = devicePitch * 4;

          // 2. Ambient shimmer (only when shimmerAsciiArt is enabled)
          if (shouldShimmer) {
            const isActive = activeRef.current;
            const speed = isActive ? 1.6 : 1.0;

            for (let i = 0; i < sparkleCells.length; i++) {
              const cell = sparkleCells[i];
              const rate = (0.9 + cell.sparkleSeed * 1.5) * speed;
              const pulse = Math.pow(
                0.5 + 0.5 * Math.sin(t * rate + cell.phase * 2.9),
                5
              );
              if (pulse < 0.08) continue;
              ctx.clearRect(
                Math.round(cell.cellX * dpr),
                Math.round(cell.cellY * dpr),
                devCellW,
                devCellH
              );
              ctx.fillStyle = colorForCell(cell, pulse * 0.36, isLightSurface);
              drawBrailleMask(ctx, cell.mask, cell.cellX, cell.cellY);
            }
          }

          // 3. On-demand cursor hover illumination (works even when shimmerAsciiArt is false, 0% idle CPU)
          if (hoverStrength > 0.004) {
            const px = pointerRef.current.x;
            const py = pointerRef.current.y;
            for (let i = 0; i < sampledCells.length; i++) {
              const cell = sampledCells[i];
              const dx = cell.x - px;
              if (dx > HOVER_RADIUS || dx < -HOVER_RADIUS) continue;
              const dy = cell.y - py;
              if (dy > HOVER_RADIUS || dy < -HOVER_RADIUS) continue;
              const d = Math.hypot(dx, dy);
              if (d >= HOVER_RADIUS) continue;
              const u = 1 - d / HOVER_RADIUS;
              const falloff = u * u * (3 - 2 * u);
              const lift = falloff * 0.34 * hoverStrength;
              if (lift < 0.01) continue;
              ctx.clearRect(
                Math.round(cell.cellX * dpr),
                Math.round(cell.cellY * dpr),
                devCellW,
                devCellH
              );
              ctx.fillStyle = colorForCell(cell, lift, isLightSurface);
              drawBrailleMask(ctx, cell.mask, cell.cellX, cell.cellY);
            }
          }

          ctx.restore();
        }
      } else {
        renderProcedural(t);
        revealCanvas();
      }
    };

    const tick = (now: number) => {
      if (cancelled || document.hidden || !isIntersecting) {
        rafId = 0;
        return;
      }

      const hoverActive =
        allowHoverGlow &&
        (pointerRef.current.inside || pointerRef.current.strength > 0.004);
      // Cap to ~20fps for ambient shimmer, ~30fps during active cursor hover/fade
      const frameBudget = hoverActive ? 33 : 50;
      if (lastFrameTime > 0 && now - lastFrameTime < frameBudget) {
        rafId = window.requestAnimationFrame(tick);
        return;
      }
      const dt = lastFrameTime > 0 ? Math.min(80, now - lastFrameTime) : 16;
      lastFrameTime = now;

      if (allowHoverGlow) {
        if (pointerRef.current.inside) {
          pointerRef.current.strength = Math.min(
            1,
            pointerRef.current.strength + dt / HOVER_FADE_IN_MS
          );
        } else if (pointerRef.current.strength > 0) {
          const next = pointerRef.current.strength - dt / HOVER_FADE_OUT_MS;
          pointerRef.current.strength = next <= 0.004 ? 0 : next;
        }
      } else {
        pointerRef.current.strength = 0;
      }

      hoverDirty = false;
      paintFrame(now);

      if (needsLoop() && !document.hidden && isIntersecting) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    resize();
    let resizeRaf = 0;
    const ro = new ResizeObserver(() => {
      if (resizeRaf) window.cancelAnimationFrame(resizeRaf);
      resizeRaf = window.requestAnimationFrame(() => {
        resizeRaf = 0;
        if (!cancelled) resize();
      });
    });
    ro.observe(canvas);

    let io: IntersectionObserver | null = null;
    if ((shouldShimmer || allowHoverGlow) && typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          const visible = entries.some((entry) => entry.isIntersecting);
          isIntersecting = visible;
          if (!visible) {
            stopLoop();
            if (!shouldShimmer && pointerRef.current.strength > 0) {
              pointerRef.current.inside = false;
              pointerRef.current.strength = 0;
              paintFrame(0);
            }
          } else {
            startLoop();
          }
        },
        { threshold: 0 }
      );
      io.observe(canvas);
    }

    if (imageSrc) {
      const cachedImg = getCachedImage(imageSrc);
      if (cachedImg && cachedImg.complete && cachedImg.naturalWidth > 0) {
        loadedImg = cachedImg;
        if (sampledCells.length === 0) {
          queueSampleAndPaint();
        }
      } else {
        const img = new Image();
        if (/^https?:\/\//i.test(imageSrc) && !imageSrc.startsWith(window.location.origin)) {
          img.crossOrigin = "anonymous";
        }
        const onReady = () => {
          if (cancelled || loadedImg === img) return;
          loadedImg = img;
          setCachedImage(imageSrc, img);
          if (sampledCells.length === 0) {
            queueSampleAndPaint();
          }
        };
        img.onload = onReady;
        img.src = imageSrc;
        if (img.complete && img.naturalWidth > 0) {
          onReady();
        }
      }
    }

    const mo = new MutationObserver(() => {
      if (cancelled) return;
      if (imageSrc) {
        queueSampleAndPaint();
      } else if (!shouldShimmer) {
        paintFrame(0);
      }
    });
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    const onVisibility = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    if (shouldShimmer) {
      startLoop();
    } else if (!imageSrc) {
      paintFrame(0);
    }

    return () => {
      cancelled = true;
      if (cancelQueuedBuild) {
        cancelQueuedBuild();
        cancelQueuedBuild = null;
      }
      if (resizeResampleTimer !== null) {
        window.clearTimeout(resizeResampleTimer);
        resizeResampleTimer = null;
      }
      stopLoop();
      if (resizeRaf) window.cancelAnimationFrame(resizeRaf);
      ro.disconnect();
      io?.disconnect();
      mo.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      if (allowHoverGlow && hoverTarget) {
        hoverTarget.removeEventListener("pointermove", onMove);
        hoverTarget.removeEventListener("pointerleave", onLeave);
        window.removeEventListener("scroll", invalidateRect, true);
        window.removeEventListener("resize", invalidateRect);
      }
      releaseBaseCanvas();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [
    imageSrc,
    motif,
    anchor,
    density,
    surface,
    shimmerAsciiArt,
    highDpiCanvas,
    enableAnimations,
    lowPerformanceMode,
  ]);

  return (
    <canvas
      ref={canvasRef}
      className={className ? `pointer-events-none ${className}` : "pointer-events-none"}
      aria-hidden="true"
    />
  );
}
