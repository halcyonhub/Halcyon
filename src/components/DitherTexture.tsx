import { useEffect, useRef } from "react";
import { useVisualPrefs } from "../lib/preferences";

interface DitherTextureProps {
  variant: "titlebar" | "sidebar";
  className?: string;
}

// Fast deterministic 2D hash for organic multi-octave noise
function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number): number {
  return (
    smoothNoise(x, y) * 0.55 +
    smoothNoise(x * 2.1 + 17.3, y * 2.1 + 9.2) * 0.3 +
    smoothNoise(x * 4.3 + 31.7, y * 4.3 + 47.1) * 0.15
  );
}

const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

export function DitherTexture(props: DitherTextureProps) {
  const { showDitherTextures } = useVisualPrefs();
  if (!showDitherTextures) return null;
  return <DitherTextureInner {...props} />;
}

function DitherTextureInner({ variant, className }: DitherTextureProps) {
  const { highDpiCanvas } = useVisualPrefs();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let cancelled = false;
    let rafId = 0;
    let lastW = 0;
    let lastH = 0;
    let lastDpr = 0;
    let lastTheme = "";

    const draw = () => {
      if (cancelled) return;
      const rect = canvas.getBoundingClientRect();
      const dpr = highDpiCanvas ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      const theme = document.documentElement.dataset.theme ?? "";
      if (w <= 0 || h <= 0) return;
      if (w === lastW && h === lastH && dpr === lastDpr && theme === lastTheme) {
        return;
      }
      lastW = w;
      lastH = h;
      lastDpr = dpr;
      lastTheme = theme;

      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const isLight = theme === "light";
      const rgb = isLight ? "34, 33, 30" : "231, 229, 224";

      const step = 4;
      const cols = Math.ceil(w / step);
      const rows = Math.ceil(h / step);

      for (let r = 0; r < rows; r++) {
        const y = r * step;
        const ny = y / Math.max(1, h);

        for (let c = 0; c < cols; c++) {
          const x = c * step;
          const nx = x / Math.max(1, w);

          // Organic cloud density via multi-octave noise
          const n = fbm(
            c * (variant === "titlebar" ? 0.085 : 0.11) + (variant === "titlebar" ? 3.1 : 19.7),
            r * 0.12 + 7.4
          );

          // Spatial envelope: denser in clusters along edges / bottom
          let envelope = 1;
          if (variant === "titlebar") {
            // Stronger organic clusters on left & right, airy in center
            const edgeBias = Math.pow(Math.abs(nx - 0.5) * 2, 1.15);
            envelope = 0.25 + edgeBias * 0.75;
          } else {
            // Sidebar bottom: fades organically upward with slight left-corner weight
            const bottomFade = Math.pow(ny, 1.35);
            const leftBias = 0.65 + (1 - nx) * 0.35;
            envelope = bottomFade * leftBias;
          }

          const density = n * envelope;
          const bayer = (BAYER4[r & 3][c & 3] + 0.5) / 16;

          if (density <= bayer * 0.78) continue;

          // Vary pixel size and opacity slightly for authentic generative halftone feel
          const strength = Math.min(1, (density - bayer * 0.6) * 2.2);
          const alpha = (isLight ? 0.045 : 0.04) + strength * (isLight ? 0.12 : 0.14);
          const size = strength > 0.68 ? 2 : 1.35;

          ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
          ctx.fillRect(x, y, size, size);
        }
      }
    };

    const scheduleDraw = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        draw();
      });
    };

    draw();

    const ro = new ResizeObserver(scheduleDraw);
    ro.observe(canvas);

    // Redraw whenever data-theme changes on <html>
    const mo = new MutationObserver(scheduleDraw);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      mo.disconnect();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [variant, highDpiCanvas]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={className}
    />
  );
}

export type PillPatternId =
  | "GenshinImpact"
  | "StarRail"
  | "ZenlessZoneZero"
  | "Arknights"
  | "Endfield"
  | "FateGrandOrder"
  | "WutheringWaves"
  | "Nikke"
  | "Morimens";

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return [231, 229, 224];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function SidebarPillDither(props: {
  gameId: PillPatternId;
  accent: string;
  hasTrailingBadge?: boolean;
  className?: string;
}) {
  const { showDitherTextures } = useVisualPrefs();
  if (!showDitherTextures) return null;
  return <SidebarPillDitherInner {...props} />;
}

function SidebarPillDitherInner({
  gameId,
  accent,
  hasTrailingBadge = false,
  className,
}: {
  gameId: PillPatternId;
  accent: string;
  hasTrailingBadge?: boolean;
  className?: string;
}) {
  const { highDpiCanvas } = useVisualPrefs();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let cancelled = false;
    let rafId = 0;
    let lastW = 0;
    let lastH = 0;
    let lastDpr = 0;
    let lastTheme = "";

    const draw = () => {
      if (cancelled) return;
      const rect = canvas.getBoundingClientRect();
      const dpr = highDpiCanvas ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      const theme = document.documentElement.dataset.theme ?? "";
      if (w <= 0 || h <= 0) return;
      if (w === lastW && h === lastH && dpr === lastDpr && theme === lastTheme) {
        return;
      }
      lastW = w;
      lastH = h;
      lastDpr = dpr;
      lastTheme = theme;

      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const isLight = theme === "light";
      const [ar, ag, ab] = hexToRgb(accent);
      // Deepen bright accents slightly in light mode so fine dots read crisply on warm stone
      const rCol = isLight ? Math.round(ar * 0.62) : ar;
      const gCol = isLight ? Math.round(ag * 0.62) : ag;
      const bCol = isLight ? Math.round(ab * 0.68) : ab;

      // Keep motif clear of trailing badges (e.g. FGO "Preview") and right-edge status icons
      const minX = hasTrailingBadge ? 0.36 : 0.44;
      const fadeInSpan = hasTrailingBadge ? 0.20 : 0.30;
      const fadeOutStart = hasTrailingBadge ? 0.58 : 0.84;
      const maxX = hasTrailingBadge ? 0.72 : 0.94;
      const focalX = hasTrailingBadge ? 0.58 : 0.81;

      // Soft atmospheric accent glow centered inside the motif (fades cleanly before trailing badge)
      const wash = ctx.createRadialGradient(
        w * focalX,
        h * 0.5,
        1,
        w * focalX,
        h * 0.5,
        Math.max(w * (hasTrailingBadge ? 0.22 : 0.32), hasTrailingBadge ? 36 : 50)
      );
      wash.addColorStop(
        0,
        `rgba(${rCol}, ${gCol}, ${bCol}, ${isLight ? 0.08 : 0.09})`
      );
      wash.addColorStop(
        0.55,
        `rgba(${rCol}, ${gCol}, ${bCol}, ${isLight ? 0.025 : 0.03})`
      );
      wash.addColorStop(1, `rgba(${rCol}, ${gCol}, ${bCol}, 0)`);
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, w, h);

      // Fine, crisp 2px halftone pitch tucked into the open zone between label & trailing badge
      const step = 2;
      const cols = Math.ceil(w / step);
      const rows = Math.ceil(h / step);
      const aspect = w / Math.max(1, h);

      for (let r = 0; r < rows; r++) {
        const y = r * step;
        const ny = (y + 0.5) / Math.max(1, h);

        for (let c = 0; c < cols; c++) {
          const x = c * step;
          const nx = (x + 0.5) / Math.max(1, w);

          // Smooth fade-in and early right-edge feather so dots never clash behind trailing badges
          if (nx < minX || nx > maxX) continue;
          const uFade = Math.min(1, (nx - minX) / fadeInSpan);
          const fadeIn = uFade * uFade * (3 - 2 * uFade);
          const uOut =
            nx > fadeOutStart
              ? Math.max(0, (maxX - nx) / Math.max(0.01, maxX - fadeOutStart))
              : 1;
          const fadeOut = uOut * uOut * (3 - 2 * uOut);
          const fade = fadeIn * fadeOut;
          // Gentle top/bottom feather so geometry never hard-clips the pill border
          const edgeY = Math.min(1, Math.min(ny, 1 - ny) / 0.16);

          // Centered local coordinates anchored cleanly on the focal point
          const lx = (nx - focalX) * aspect;
          const ly = ny - 0.5;
          const dist = Math.hypot(lx, ly);

          let field = 0;
          if (gameId === "GenshinImpact") {
            // Crisp 4-point Primogem star + subtle sweeping constellation trail
            const star =
              Math.exp(-Math.pow((Math.abs(lx) + Math.abs(ly) - 0.34) * 14, 2)) +
              Math.exp(-Math.pow(lx * 18, 2)) * Math.exp(-Math.pow(ly * 3.2, 2)) * 0.72 +
              Math.exp(-Math.pow(ly * 18, 2)) * Math.exp(-Math.pow(lx * 3.2, 2)) * 0.72;
            const trail = Math.exp(-Math.pow((ny - (0.72 - (nx - 0.44) * 0.48)) * 10, 2)) * 0.38;
            field = Math.min(1, star * 0.85 + trail);
          } else if (gameId === "StarRail") {
            // Graceful Astral Express orbital rail curve + companion arc (clamped >= 0 to prevent NaN seam)
            const uRail1 = Math.max(0, (nx - 0.44) / 0.54);
            const uRail2 = Math.max(0, (nx - 0.48) / 0.5);
            const yArc1 = 0.84 - Math.pow(uRail1, 1.35) * 0.66;
            const yArc2 = 0.94 - Math.pow(uRail2, 1.45) * 0.52;
            const rail1 = Math.exp(-Math.pow((ny - yArc1) * 13, 2));
            const rail2 = Math.exp(-Math.pow((ny - yArc2) * 16, 2)) * 0.55;
            const star = Math.exp(-Math.pow(dist * 7.5, 2)) * 0.65;
            field = Math.min(1, Math.max(rail1, rail2) * 0.88 + star);
          } else if (gameId === "ZenlessZoneZero") {
            // Sleek staggered equalizer wave bars (ordered, clean rhythm — no random static)
            const waveH = 0.2 + 0.32 * Math.abs(Math.sin(nx * 16.5 - 0.8));
            const inBar = c % 3 !== 2 && Math.abs(ny - 0.5) <= waveH;
            const envelope = Math.exp(-Math.pow((nx - 0.8) * 3.2, 2));
            field = inBar ? (0.45 + 0.55 * envelope) * 0.85 : 0;
          } else if (gameId === "Arknights") {
            // Clean Originium double-rhombus emblem
            const m = Math.abs(lx * 0.92) + Math.abs(ly);
            const outer = Math.exp(-Math.pow((m - 0.42) * 16, 2));
            const inner = Math.exp(-Math.pow((m - 0.22) * 18, 2)) * 0.75;
            const spine = Math.exp(-Math.pow(ly * 18, 2)) * (nx > 0.5 ? 0.3 : 0);
            field = Math.min(1, Math.max(outer, inner) * 0.92 + spine);
          } else if (gameId === "Endfield") {
            // Crisp topographic contour ridges + meridian horizon (refined, zero noisy blotches)
            const c1 = Math.exp(-Math.pow((ny - (0.34 + Math.sin(nx * 11) * 0.12)) * 14, 2));
            const c2 = Math.exp(-Math.pow((ny - (0.64 + Math.cos(nx * 9.5 + 0.8) * 0.14)) * 13, 2));
            const tick =
              Math.exp(-Math.pow((nx - 0.82) * 28, 2)) * (Math.abs(ly) < 0.38 ? 0.65 : 0);
            field = Math.min(1, Math.max(c1 * 0.82, c2 * 0.72, tick));
          } else if (gameId === "FateGrandOrder") {
            // Chaldea concentric astrolabe rings + subtle cardinal ticks
            const ring1 = Math.exp(-Math.pow((dist - 0.38) * 18, 2));
            const ring2 = Math.exp(-Math.pow((dist - 0.2) * 18, 2)) * 0.78;
            const axis =
              (Math.exp(-Math.pow(lx * 22, 2)) + Math.exp(-Math.pow(ly * 22, 2))) *
              (dist > 0.16 && dist < 0.44 ? 0.45 : 0);
            field = Math.min(1, Math.max(ring1, ring2) * 0.9 + axis);
          } else if (gameId === "WutheringWaves") {
            // Clean twin Tacet harmonic sine waveforms
            const w1 = Math.exp(
              -Math.pow((ny - (0.5 + Math.sin(nx * 14.5) * 0.24)) * 13, 2)
            );
            const w2 =
              Math.exp(
                -Math.pow((ny - (0.5 + Math.cos(nx * 19.5 + 0.9) * 0.18)) * 15, 2)
              ) * 0.62;
            field = Math.min(1, Math.max(w1, w2) * 0.92);
          } else if (gameId === "Morimens") {
            // Refined eldritch crescent eclipse arc
            const ring = Math.exp(-Math.pow((dist - 0.34) * 16, 2));
            const cutout = Math.hypot(lx - 0.13, ly + 0.05) < 0.27 ? 0.22 : 1;
            const inner = Math.exp(-Math.pow((dist - 0.15) * 20, 2)) * 0.42;
            field = Math.min(1, ring * cutout * 0.95 + inner);
          } else {
            // NIKKE: crisp tactical radar reticle + subtle horizontal sightline
            const ring = Math.exp(-Math.pow((dist - 0.34) * 17, 2));
            const ticks =
              Math.exp(-Math.pow(ly * 22, 2)) *
              (Math.abs(lx) > 0.16 && Math.abs(lx) < 0.52 ? 0.62 : 0);
            const core = Math.exp(-Math.pow(dist * 14, 2)) * 0.65;
            field = Math.min(1, Math.max(ring * 0.88, ticks, core));
          }

          const density = field * fade * edgeY;
          if (density <= 0.08) continue;

          const bayer = (BAYER4[r & 3][c & 3] + 0.5) / 16;
          if (density <= bayer * 0.66) continue;

          const strength = Math.min(1, (density - bayer * 0.52) * 1.65);
          const alpha = (isLight ? 0.08 : 0.07) + strength * (isLight ? 0.2 : 0.22);

          ctx.fillStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${alpha.toFixed(3)})`;
          ctx.fillRect(x, y, 1.15, 1.15);
        }
      }
    };

    const scheduleDraw = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        draw();
      });
    };

    draw();
    const ro = new ResizeObserver(scheduleDraw);
    ro.observe(canvas);
    const mo = new MutationObserver(scheduleDraw);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      mo.disconnect();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [gameId, accent, hasTrailingBadge, highDpiCanvas]);

  return <canvas ref={canvasRef} aria-hidden="true" className={className} />;
}
