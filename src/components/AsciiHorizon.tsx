import { useEffect, useRef } from "react";
import { useVisualPrefs } from "../lib/preferences";

interface AsciiHorizonProps {
  className?: string;
}

const TERRAIN_CHARS = " .·:;-=+*#%@";
const STAR_CHARS = ["·", "•", "+", "✧"];

export function AsciiHorizon(props: AsciiHorizonProps) {
  const { showBrailleArt } = useVisualPrefs();
  if (!showBrailleArt) return null;
  return <AsciiHorizonInner {...props} />;
}

function AsciiHorizonInner({ className }: AsciiHorizonProps) {
  const { enableAnimations, highDpiCanvas } = useVisualPrefs();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mouseRef = useRef({ x: -1000, y: -1000, active: false });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion =
      !enableAnimations ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let rafId = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      dpr = highDpiCanvas ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (reducedMotion && width > 0 && height > 0) {
        render(0);
      }
    };

    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      mouseRef.current = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        active: true,
      };
    };

    const onLeave = () => {
      mouseRef.current.active = false;
    };

    if (!reducedMotion) {
      window.addEventListener("pointermove", onMove, { passive: true });
      window.addEventListener("pointerleave", onLeave);
    }

    const cellW = 10.5;
    const cellH = 14.5;

    let lastFrameTime = 0;
    const render = (now: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      // Cap onboarding ASCII horizon to ~30fps
      if (!reducedMotion && lastFrameTime > 0 && now - lastFrameTime < 33) {
        rafId = window.requestAnimationFrame(render);
        return;
      }
      lastFrameTime = now;

      const t = reducedMotion ? 0 : now * 0.0005;
      ctx.clearRect(0, 0, width, height);

      ctx.font = `11.5px "JetBrains Mono", "Cascadia Mono", Consolas, monospace`;
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";

      const isLight = document.documentElement.dataset.theme === "light";
      const cols = Math.ceil(width / cellW);
      const rows = Math.ceil(height / cellH);
      const mx = mouseRef.current.x;
      const my = mouseRef.current.y;
      const mouseActive = mouseRef.current.active;

      const centerX = width * 0.5;
      const orbitCenterY = height * 0.44;
      const orbitR1 = Math.min(width, height) * 0.34;
      const orbitR2 = Math.min(width, height) * 0.49;

      for (let r = 0; r < rows; r++) {
        const y = r * cellH + cellH * 0.5;
        const ny = y / Math.max(1, height);

        for (let c = 0; c < cols; c++) {
          const x = c * cellW + cellW * 0.5;
          const nx = x / Math.max(1, width);

          // 1. Subtle celestial orbital rings framing the center hero
          const distFromCenter = Math.hypot((x - centerX) * 0.85, y - orbitCenterY);
          const ring1 = Math.exp(-Math.pow((distFromCenter - orbitR1) / 8, 2));
          const ring2 = Math.exp(-Math.pow((distFromCenter - orbitR2) / 10, 2));
          const angle = Math.atan2(y - orbitCenterY, (x - centerX) * 0.85);
          const orbitEnergy =
            (ring1 * (0.45 + 0.55 * Math.sin(angle * 2 - t * 1.4)) +
              ring2 * (0.35 + 0.45 * Math.cos(angle * 3 + t * 0.9))) *
            0.34;

          // 2. Layered topographic ASCII mountain/horizon field in the lower half
          let terrainEnergy = 0;
          if (ny > 0.44) {
            const ridgeFar =
              0.62 +
              Math.sin(nx * 4.4 + t * 0.7) * 0.04 +
              Math.cos(nx * 9.2 - t * 0.5) * 0.018;
            const ridgeNear =
              0.74 +
              Math.sin(nx * 6.2 - t * 1.1 + 1.4) * 0.048 +
              Math.cos(nx * 13.0 + t * 0.8) * 0.02;

            const dFar = ny - ridgeFar;
            const dNear = ny - ridgeNear;

            if (dFar >= -0.08) {
              const crestFar = Math.exp(-Math.pow(dFar * 13, 2)) * 0.52;
              const slopeFar =
                dFar > 0
                  ? Math.max(0, 0.34 - dFar * 0.9) *
                    (0.6 + 0.4 * Math.sin(c * 0.35 - t * 1.4 + r * 0.4))
                  : 0;
              terrainEnergy = Math.max(terrainEnergy, crestFar + slopeFar);
            }

            if (dNear >= -0.1) {
              const crestNear = Math.exp(-Math.pow(dNear * 11, 2)) * 0.85;
              const contour =
                dNear > 0
                  ? Math.max(0, 0.62 - dNear * 0.8) *
                    (0.55 + 0.45 * Math.sin((dNear * 26 - t * 2.1) + Math.sin(nx * 8) * 1.6))
                  : 0;
              terrainEnergy = Math.max(terrainEnergy, crestNear + contour);
            }
          }

          // 3. Sparse twinkling starfield in the upper sky
          let starEnergy = 0;
          let isStar = false;
          if (ny < 0.64) {
            const hash = Math.sin(c * 127.1 + r * 311.7) * 43758.5453;
            const seed = hash - Math.floor(hash);
            if (seed > 0.976) {
              const twinkle = Math.pow(0.5 + 0.5 * Math.sin(t * (2.0 + seed * 3) + seed * 50), 3);
              starEnergy = 0.22 + twinkle * 0.58;
              isStar = true;
            }
          }

          // 4. Cursor gravitational ripple
          let cursorBoost = 0;
          if (mouseActive) {
            const d = Math.hypot(x - mx, y - my);
            if (d < 175) {
              const falloff = 1 - d / 175;
              const ripple = 0.5 + 0.5 * Math.sin(d * 0.08 - t * 7.2);
              cursorBoost = falloff * falloff * (0.42 + 0.42 * ripple);
            }
          }

          const total = Math.min(1, Math.max(terrainEnergy, orbitEnergy, starEnergy) + cursorBoost);
          if (total < 0.085) continue;

          // Keep center behind headline calm and legible
          const centerClear = Math.hypot((nx - 0.5) * 1.7, (ny - 0.42) * 2.1);
          const centerMask = centerClear < 0.42 ? centerClear / 0.42 : 1;
          const finalAlpha = Math.min(isLight ? 0.62 : 0.84, total * (isLight ? 0.56 : 0.78) * centerMask);
          if (finalAlpha < 0.05) continue;

          const accentMix = Math.min(1, cursorBoost * 1.4 + (total > 0.68 ? 0.35 : 0));
          const rCol = isLight
            ? Math.round(70 - accentMix * 22)
            : Math.round(196 - accentMix * 56);
          const gCol = isLight
            ? Math.round(74 - accentMix * 10)
            : Math.round(198 - accentMix * 12);
          const bCol = isLight
            ? Math.round(98 + accentMix * 80)
            : Math.round(212 + accentMix * 42);

          const ch =
            isStar && terrainEnergy < 0.15
              ? STAR_CHARS[Math.min(STAR_CHARS.length - 1, Math.floor(total * STAR_CHARS.length))]
              : TERRAIN_CHARS[
                  Math.min(
                    TERRAIN_CHARS.length - 1,
                    Math.max(1, Math.floor(total * (TERRAIN_CHARS.length - 1)))
                  )
                ];

          ctx.fillStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${finalAlpha.toFixed(3)})`;
          ctx.fillText(ch, x, y);
        }
      }

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const mo = new MutationObserver(() => {
      if (reducedMotion && width > 0 && height > 0) render(0);
    });
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    const onVisibility = () => {
      if (!document.hidden && !reducedMotion && rafId === 0) {
        lastFrameTime = 0;
        rafId = window.requestAnimationFrame(render);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    if (!reducedMotion) {
      rafId = window.requestAnimationFrame(render);
    } else {
      render(0);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      mo.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      if (!reducedMotion) {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerleave", onLeave);
      }
    };
  }, [enableAnimations, highDpiCanvas]);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
