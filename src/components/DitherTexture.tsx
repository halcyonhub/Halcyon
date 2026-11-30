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
  className?: string;
}) {
  const { showDitherTextures } = useVisualPrefs();
  if (!showDitherTextures) return null;
  return <SidebarPillDitherInner {...props} />;
}

function SidebarPillDitherInner({
  gameId,
  accent,
  className,
}: {
  gameId: PillPatternId;
  accent: string;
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
      // Deepen bright accents slightly in light mode so dots read crisply on warm stone
      const rCol = isLight ? Math.round(ar * 0.65) : ar;
      const gCol = isLight ? Math.round(ag * 0.65) : ag;
      const bCol = isLight ? Math.round(ab * 0.72) : ab;

      const step = 3;
      const cols = Math.ceil(w / step);
      const rows = Math.ceil(h / step);

      for (let r = 0; r < rows; r++) {
        const y = r * step;
        const ny = y / Math.max(1, h);

        for (let c = 0; c < cols; c++) {
          const x = c * step;
          const nx = x / Math.max(1, w);

          // Fade smoothly in across the right 68% of the pill so the left label stays crisp
          if (nx < 0.24) continue;
          const fade = Math.min(1, (nx - 0.24) / 0.52);

          let field = 0;
          if (gameId === "GenshinImpact") {
            // Diagonal drifting starlight & petal clusters
            const diag = Math.sin(nx * 14 - ny * 7.5) * 0.5 + 0.5;
            field = fbm(c * 0.16 + 2.1, r * 0.22 + 1.3) * 0.65 + diag * 0.45;
          } else if (gameId === "StarRail") {
            // Sweeping curved orbital rail arc + stardust
            const arc = Math.exp(-Math.pow((ny - (0.85 - nx * 0.65)) * 4.5, 2));
            field = arc * 0.85 + fbm(c * 0.2 + 9.4, r * 0.2 + 4.1) * 0.45;
          } else if (gameId === "ZenlessZoneZero") {
            // Stepped VHS equalizer / signal blocks
            const bar = (c % 4 < 2 ? 0.8 : 0.25) * (0.4 + 0.6 * hash2(Math.floor(c / 2), 3));
            const scan = r % 2 === 0 ? 1 : 0.45;
            field = bar * scan * 0.95;
          } else if (gameId === "Arknights") {
            // Isometric Originium diamond lattice
            const d1 = Math.abs(((c + r) % 8) - 4) / 4;
            const d2 = Math.abs(((c - r + 64) % 8) - 4) / 4;
            const diamond = 1 - Math.min(1, Math.abs(d1 + d2 - 0.85) * 2.2);
            field = diamond * 0.8 + fbm(c * 0.15, r * 0.15) * 0.35;
          } else if (gameId === "Endfield") {
            // Vertical orbital spire & horizon band
            const spire = Math.exp(-Math.pow((nx - 0.78) * 10, 2)) * 0.9;
            const horizon = Math.exp(-Math.pow((ny - 0.68) * 5, 2)) * 0.65;
            field = Math.max(spire, horizon) + fbm(c * 0.18 + 5, r * 0.18) * 0.25;
          } else if (gameId === "FateGrandOrder") {
            // Concentric Chaldea rings
            const dist = Math.hypot((nx - 0.76) * 2.2, ny - 0.5);
            const rings = Math.sin(dist * 18) * 0.5 + 0.5;
            field = rings * Math.exp(-dist * 1.1) * 1.15;
          } else if (gameId === "WutheringWaves") {
            // Flowing Tacet harmonic sine waves
            const w1 = Math.exp(-Math.pow((ny - (0.5 + Math.sin(nx * 14) * 0.28)) * 5.2, 2));
            const w2 = Math.exp(-Math.pow((ny - (0.5 + Math.cos(nx * 19) * 0.22)) * 6, 2)) * 0.65;
            field = Math.max(w1, w2) + 0.15;
          } else if (gameId === "Morimens") {
            // Eldritch eclipse arcs & silver mist
            const dist = Math.hypot((nx - 0.77) * 2.2, ny - 0.5);
            const outer = Math.exp(-Math.pow((dist - 0.38) * 9, 2));
            const inner = Math.exp(-Math.pow((dist - 0.19) * 11, 2)) * 0.7;
            field = Math.max(outer, inner) + fbm(c * 0.19 + 4.7, r * 0.19 + 2.3) * 0.38;
          } else {
            // NIKKE: tactical radar reticle + subtle scatter
            const dist = Math.hypot((nx - 0.78) * 2.3, ny - 0.5);
            const ring = Math.exp(-Math.pow((dist - 0.35) * 9, 2));
            const cross = Math.exp(-Math.pow((ny - 0.5) * 10, 2)) * 0.5;
            field = Math.max(ring, cross) + fbm(c * 0.22 + 12, r * 0.22) * 0.35;
          }

          const density = field * fade;
          const bayer = (BAYER4[r & 3][c & 3] + 0.5) / 16;
          if (density <= bayer * 0.72) continue;

          const strength = Math.min(1, (density - bayer * 0.55) * 1.9);
          const alpha = (isLight ? 0.12 : 0.1) + strength * (isLight ? 0.24 : 0.26);
          const size = strength > 0.62 ? 1.85 : 1.25;

          ctx.fillStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${alpha.toFixed(3)})`;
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
  }, [gameId, accent, highDpiCanvas]);

  return <canvas ref={canvasRef} aria-hidden="true" className={className} />;
}
