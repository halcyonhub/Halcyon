import { memo, useEffect, useLayoutEffect, useRef } from "react";
import { useTheme } from "../../lib/theme";

export interface SiteBrailleArtProps {
  src: string;
  density?: "card" | "banner";
  anchor?: "bottom-right" | "top-right" | "center";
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
] as const;

// 4x4 Bayer ordered dithering matrix (0..15) for crisp stippled Braille shading
const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
] as const;

interface SampledCell {
  cellX: number;
  cellY: number;
  mask: number;
  r: number;
  g: number;
  b: number;
  lum: number;
}

const MAX_CACHE = 32;
const decodedImageCache = new Map<string, HTMLImageElement>();
const sampledCellCache = new Map<string, SampledCell[]>();

const IS_LITTLE_ENDIAN =
  new Uint8Array(new Uint32Array([0x0a0b0c0d]).buffer)[0] === 0x0d;

function packRgba(r: number, g: number, b: number, a: number): number {
  return IS_LITTLE_ENDIAN
    ? (((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0
    : (((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | (a & 255)) >>> 0;
}

function getCachedImage(src: string): HTMLImageElement | undefined {
  const hit = decodedImageCache.get(src);
  if (!hit) return undefined;
  decodedImageCache.delete(src);
  decodedImageCache.set(src, hit);
  return hit;
}

function setCachedImage(src: string, img: HTMLImageElement) {
  if (decodedImageCache.has(src)) decodedImageCache.delete(src);
  decodedImageCache.set(src, img);
  while (decodedImageCache.size > MAX_CACHE) {
    const oldest = decodedImageCache.keys().next().value;
    if (oldest === undefined) break;
    decodedImageCache.delete(oldest);
  }
}

function getCachedCells(key: string): SampledCell[] | undefined {
  const hit = sampledCellCache.get(key);
  if (!hit) return undefined;
  sampledCellCache.delete(key);
  sampledCellCache.set(key, hit);
  return hit;
}

function setCachedCells(key: string, cells: SampledCell[]) {
  if (sampledCellCache.has(key)) sampledCellCache.delete(key);
  sampledCellCache.set(key, cells);
  while (sampledCellCache.size > MAX_CACHE) {
    const oldest = sampledCellCache.keys().next().value;
    if (oldest === undefined) break;
    sampledCellCache.delete(oldest);
  }
}

/**
 * Lightweight web port of Halcyon's real image-sampled Braille stippling canvas.
 * - Zero continuous rAF loop (0ms/frame idle).
 * - Device-pixel-snapped dot grid eliminates subpixel moire/plaid artifacts.
 * - Supports both Dark luminous stippling and Light print-ink stippling without inversion.
 * - Repaints synchronously inside useLayoutEffect on theme change so View Transition
 *   snapshots capture crisp theme-matched Braille artwork with zero flicker.
 */
export const SiteBrailleArt = memo(function SiteBrailleArt({
  src,
  density = "card",
  anchor = "center",
  className = "",
}: SiteBrailleArtProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(getCachedImage(src) ?? null);
  const paintFnRef = useRef<(() => void) | null>(null);
  const { theme } = useTheme();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let disposed = false;
    let resizeTimer = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let hasPainted = false;
    let imgData: ImageData | null = null;
    let buf32: Uint32Array | null = null;
    let lastPaintKey = "";

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reducedMotion && !getCachedImage(src)) {
      canvas.style.opacity = "0";
      canvas.style.transition = "opacity 180ms cubic-bezier(0.23, 1, 0.32, 1)";
    } else {
      canvas.style.opacity = "1";
      canvas.style.transition = "";
    }

    const targetPitch = density === "banner" ? 2.15 : 1.95;

    const paint = () => {
      if (disposed) return;
      const img = imgRef.current;
      if (!img || !img.complete || img.naturalWidth === 0) return;

      const rect = canvas.getBoundingClientRect();
      const nextW = Math.round(rect.width);
      const nextH = Math.round(rect.height);
      if (nextW < 4 || nextH < 4) return;

      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      const devW = Math.max(1, Math.round(nextW * nextDpr));
      const devH = Math.max(1, Math.round(nextH * nextDpr));

      if (canvas.width !== devW || canvas.height !== devH) {
        canvas.width = devW;
        canvas.height = devH;
      }
      width = nextW;
      height = nextH;
      dpr = nextDpr;

      const devicePitch = Math.max(2, Math.round(targetPitch * dpr));
      const deviceDot = Math.max(1, Math.min(devicePitch - 1, Math.round(devicePitch * 0.56)));
      const deviceInset = Math.floor((devicePitch - deviceDot) / 2);
      const dotPitch = devicePitch / dpr;
      const cellW = dotPitch * 2;
      const cellH = dotPitch * 4;

      const cols = Math.max(8, Math.floor(width / cellW));
      const rows = Math.max(4, Math.floor(height / cellH));
      const sampleW = cols * 2;
      const sampleH = rows * 4;

      const isLightSurface = document.documentElement.dataset.theme === "light";
      const paintKey = `${devW}x${devH}|${isLightSurface ? 1 : 0}`;
      if (hasPainted && paintKey === lastPaintKey) return;
      lastPaintKey = paintKey;

      // Dark-background emblem artwork (inteyvat, astral-express, bangboo): sample subject
      // luminance identically across Dark and Light modes so the black backdrop stays pure
      // transparent paper in Light mode and never turns into an inverted gray box.
      const cacheKey = `${src}|${density}|${anchor}|${sampleW}x${sampleH}`;

      let cells = getCachedCells(cacheKey);
      if (!cells) {
        const off = document.createElement("canvas");
        off.width = sampleW;
        off.height = sampleH;
        const octx = off.getContext("2d", { willReadFrequently: true });
        if (!octx) return;

        // Crop-safe right-pinned framing matching Halcyon's real BrailleArtCanvas
        const imgAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
        const boxAspect = sampleW / Math.max(1, sampleH);
        const maxCoverAspect = density === "banner" ? 2.95 : 1.75;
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

        octx.drawImage(img, offsetX, offsetY, drawW, drawH);

        // Soft left-edge feather when artwork is pinned right inside a wider box
        if (offsetX > 0.5) {
          octx.save();
          octx.globalCompositeOperation = "destination-in";
          const featherW = Math.min(drawW * 0.28, sampleW * 0.25);
          const grad = octx.createLinearGradient(0, 0, sampleW, 0);
          grad.addColorStop(0, "rgba(0, 0, 0, 0)");
          grad.addColorStop(Math.min(1, offsetX / sampleW), "rgba(0, 0, 0, 0)");
          grad.addColorStop(Math.min(1, (offsetX + featherW) / sampleW), "rgba(0, 0, 0, 1)");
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
        // Release temporary sampling canvas immediately
        off.width = 0;
        off.height = 0;

        const sampled: SampledCell[] = [];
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
                const threshold = 22 + (BAYER_4X4[py & 3][px & 3] / 16) * 195;
                const liftedLum = pa > 0.05 ? Math.pow(lum / 255, 0.85) * 255 : 0;
                if (liftedLum > maxLum) maxLum = liftedLum;
                if (liftedLum > threshold) {
                  mask |= DOT_BITS[dy][dx];
                  rSum += pr;
                  gSum += pg;
                  bSum += pb;
                  count++;
                }
              }
            }

            if (mask !== 0 && count > 0) {
              const avgR = rSum / count;
              const avgG = gSum / count;
              const avgB = bSum / count;
              sampled.push({
                cellX: c * cellW,
                cellY: r * cellH,
                mask,
                r: Math.min(255, Math.round(avgR * 1.06)),
                g: Math.min(255, Math.round(avgG * 1.06)),
                b: Math.min(255, Math.round(avgB * 1.08)),
                lum: maxLum / 255,
              });
            }
          }
        }

        cells = sampled;
        setCachedCells(cacheKey, cells);
      }

      if (!imgData || !buf32 || imgData.width !== devW || imgData.height !== devH) {
        imgData = ctx.createImageData(devW, devH);
        buf32 = new Uint32Array(imgData.data.buffer);
      } else {
        buf32.fill(0);
      }

      const plotDot = (x0: number, y0: number, packed: number) => {
        const xEnd = x0 + deviceDot <= devW ? x0 + deviceDot : devW;
        const yEnd = y0 + deviceDot <= devH ? y0 + deviceDot : devH;
        const sx = x0 < 0 ? 0 : x0;
        const sy = y0 < 0 ? 0 : y0;
        for (let yy = sy; yy < yEnd; yy++) {
          const rowOff = yy * devW;
          for (let xx = sx; xx < xEnd; xx++) {
            buf32![rowOff + xx] = packed;
          }
        }
      };

      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        let r: number;
        let g: number;
        let b: number;
        let alpha: number;

        if (isLightSurface) {
          // Crisp observatory lithograph ink on alabaster paper: keeps subject's tint while
          // deepening highlights into rich readable slate-indigo ink (never white-on-white).
          r = Math.max(18, Math.min(126, Math.round(cell.r * 0.36 + 16)));
          g = Math.max(26, Math.min(136, Math.round(cell.g * 0.38 + 24)));
          b = Math.max(48, Math.min(172, Math.round(cell.b * 0.46 + 48)));
          alpha = Math.max(0.38, Math.min(0.92, 0.42 + Math.pow(cell.lum, 0.9) * 0.5));
        } else {
          r = cell.r;
          g = cell.g;
          b = cell.b;
          alpha = Math.max(0.22, Math.min(0.92, 0.44 + Math.pow(cell.lum, 1.1) * 0.48));
        }

        const packed = packRgba(r, g, b, Math.round(alpha * 255));
        const baseX = Math.round(cell.cellX * dpr) + deviceInset;
        const baseY = Math.round(cell.cellY * dpr) + deviceInset;

        for (let dy = 0; dy < 4; dy++) {
          const py = baseY + dy * devicePitch;
          const rowBits = DOT_BITS[dy];
          if (cell.mask & rowBits[0]) {
            plotDot(baseX, py, packed);
          }
          if (cell.mask & rowBits[1]) {
            plotDot(baseX + devicePitch, py, packed);
          }
        }
      }

      ctx.putImageData(imgData, 0, 0);

      if (!hasPainted) {
        hasPainted = true;
        canvas.style.opacity = "1";
      }
    };

    paintFnRef.current = paint;

    const cached = getCachedImage(src);
    if (cached && cached.complete && cached.naturalWidth > 0) {
      imgRef.current = cached;
      paint();
    } else {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        if (disposed) return;
        setCachedImage(src, img);
        imgRef.current = img;
        paint();
      };
      img.src = src;
    }

    const ro = new ResizeObserver(() => {
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeTimer = 0;
        paint();
      }, 80);
    });
    ro.observe(canvas);

    const themeObs = new MutationObserver(() => {
      paint();
    });
    themeObs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    return () => {
      disposed = true;
      paintFnRef.current = null;
      if (resizeTimer) window.clearTimeout(resizeTimer);
      ro.disconnect();
      themeObs.disconnect();
    };
  }, [src, density, anchor]);

  // Synchronous repaint on React theme updates (covers View Transition flushSync snapshots)
  useLayoutEffect(() => {
    paintFnRef.current?.();
  }, [theme]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none block h-full w-full ${className}`}
    />
  );
});
