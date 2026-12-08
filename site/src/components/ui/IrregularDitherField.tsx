import { memo, useEffect, useLayoutEffect, useRef } from "react";
import { useTheme } from "../../lib/theme";

const WISP_GLYPHS = ["·", ".", ":", "/", "+", "="] as const;

const DARK_WISP_TIERS = [
  "rgba(104, 134, 186, 0.24)",
  "rgba(136, 176, 228, 0.36)",
  "rgba(176, 212, 248, 0.50)",
] as const;

const LIGHT_WISP_TIERS = [
  "rgba(58, 84, 140, 0.14)",
  "rgba(46, 74, 134, 0.23)",
  "rgba(34, 62, 122, 0.34)",
] as const;

interface IrregularDitherFieldProps {
  seed: number;
  anchor?: "left" | "right" | "center";
  className?: string;
  opacity?: number;
  pixelSize?: number;
}

/**
 * Zero-runtime-cost subtle monospace ASCII aurora wisp:
 * Draws ONCE on mount (and debounced resize / theme toggle) using domain-warped
 * multi-octave trigonometric fBM + sparse monospace ASCII glyphs (`· . : / + =`)
 * over a soft feathered mist wash (0 rAF loops, 0ms/frame idle).
 */
export const IrregularDitherField = memo(function IrregularDitherField({
  seed,
  anchor = "right",
  className = "",
  opacity = 0.65,
}: IrregularDitherFieldProps) {
  const { theme } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rerenderRef = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    rerenderRef.current?.();
  }, [theme]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    let timer = 0;

    const render = () => {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cw = Math.max(1, Math.round(w * dpr));
      const ch = Math.max(1, Math.round(h * dpr));

      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const isLight = document.documentElement.dataset.theme === "light";
      const tiers = isLight ? LIGHT_WISP_TIERS : DARK_WISP_TIERS;

      const s1 = seed * 1.37;
      const s2 = seed * 2.91;
      const s3 = seed * 0.63;
      const cx = anchor === "left" ? 0.16 : anchor === "right" ? 0.84 : 0.5;
      const cy = 0.48 + Math.sin(s1) * 0.08;
      const tilt =
        (anchor === "left" ? 0.34 : anchor === "right" ? -0.34 : 0.18) + Math.cos(s3) * 0.14;
      const cosT = Math.cos(tilt);
      const sinT = Math.sin(tilt);

      // Soft atmospheric under-mist behind the ASCII glyphs
      const glowX = cx * w;
      const glowY = cy * h;
      const glowR = Math.max(w, h) * 0.52;
      const grad = ctx.createRadialGradient(glowX, glowY, 0, glowX, glowY, glowR);
      grad.addColorStop(0, isLight ? "rgba(41, 86, 204, 0.05)" : "rgba(74, 122, 224, 0.09)");
      grad.addColorStop(0.6, isLight ? "rgba(92, 134, 210, 0.015)" : "rgba(110, 160, 228, 0.025)");
      grad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Delicate monospace ASCII character field
      const cellW = 12;
      const cellH = 15;
      const cols = Math.max(6, Math.ceil(w / cellW));
      const rows = Math.max(6, Math.ceil(h / cellH));
      const invCols = 1 / cols;
      const invRows = 1 / rows;

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = '500 10px "IBM Plex Mono", "Cascadia Mono", ui-monospace, monospace';

      // Batch by tier to minimize fillStyle switches
      const buckets: Array<Array<{ ch: string; x: number; y: number }>> = [[], [], []];

      for (let r = 0; r < rows; r++) {
        const ny = (r + 0.5) * invRows;
        const vFade = Math.sin(Math.min(1, Math.max(0, ny)) * Math.PI);
        const vEnv = Math.pow(vFade, 0.8);
        if (vEnv < 0.02) continue;

        for (let c = 0; c < cols; c++) {
          const nx = (c + 0.5) * invCols;
          const dx = (nx - cx) * 1.45;
          const dy = (ny - cy) * 1.35;
          const rx = dx * cosT - dy * sinT;
          const ry = dx * sinT + dy * cosT;

          const warpX =
            Math.sin(ry * 4.4 + s1) * 0.24 +
            Math.cos(rx * 6.2 - ry * 3.1 + s2) * 0.14;
          const warpY =
            Math.cos(rx * 3.9 - s2) * 0.22 +
            Math.sin(rx * 5.4 + ry * 4.7 + s3) * 0.12;
          const ux = rx + warpX;
          const uy = ry + warpY;

          const radial = Math.exp(-(ux * ux * 2.2 + uy * uy * 3.1));
          const lobe = Math.exp(
            -(
              Math.pow(ux + (anchor === "left" ? -0.26 : 0.26), 2) * 3.6 +
              Math.pow(uy - 0.18, 2) * 4.5
            )
          );
          const fbm =
            0.5 +
            0.28 * Math.sin(ux * 7.4 + uy * 5.2 + s1) * Math.cos(uy * 6.8 - ux * 4.1 + s2) +
            0.16 * Math.sin(ux * 13.8 - uy * 11.4 + s3);

          const edgeX =
            anchor === "left"
              ? Math.max(0, Math.min(1, (0.76 - nx) * 2.4))
              : anchor === "right"
                ? Math.max(0, Math.min(1, (nx - 0.24) * 2.4))
                : Math.sin(nx * Math.PI);

          const raw = (radial * 0.78 + lobe * 0.44) * (0.28 + 1.05 * fbm) * vEnv * edgeX;
          const density = Math.max(0, Math.min(0.999, (raw - 0.14) * 1.28));

          const hVal = Math.sin(c * 127.1 + r * 311.7 + seed * 19.3) * 43758.5453;
          const jitter = hVal - Math.floor(hVal);
          if (density <= 0.1 + jitter * 0.12) continue;

          const norm = Math.min(0.999, (density - 0.1) / 0.85);
          const gIdx = Math.min(WISP_GLYPHS.length - 1, (norm * WISP_GLYPHS.length) | 0);
          const tIdx = Math.min(tiers.length - 1, (norm * tiers.length) | 0);

          buckets[tIdx].push({
            ch: WISP_GLYPHS[gIdx],
            x: c * cellW + cellW * 0.5,
            y: r * cellH + cellH * 0.52,
          });
        }
      }

      for (let t = 0; t < tiers.length; t++) {
        ctx.fillStyle = tiers[t];
        const list = buckets[t];
        for (let i = 0; i < list.length; i++) {
          ctx.fillText(list[i].ch, list[i].x, list[i].y);
        }
      }
    };

    let armed = false;
    const armAndDraw = () => {
      if (armed) return;
      armed = true;
      render();
    };

    rerenderRef.current = () => {
      if (armed) render();
    };

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            armAndDraw();
            io?.disconnect();
          }
        },
        { rootMargin: "500px 0px" }
      );
      io.observe(canvas);
    } else {
      armAndDraw();
    }

    const themeObserver = new MutationObserver(() => {
      if (armed) render();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    const onResize = () => {
      if (!armed) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(render, 140);
    };
    window.addEventListener("resize", onResize, { passive: true });

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (armed) render();
      });
    }

    return () => {
      rerenderRef.current = null;
      themeObserver.disconnect();
      io?.disconnect();
      window.clearTimeout(timer);
      window.removeEventListener("resize", onResize);
    };
  }, [anchor, seed]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none select-none ${className}`}
      style={{ opacity }}
    />
  );
});
