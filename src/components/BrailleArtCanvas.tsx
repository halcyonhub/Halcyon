import { useEffect, useRef } from "react";

export type BrailleMotif =
  | "genshin"
  | "hsr"
  | "zzz"
  | "arknights"
  | "endfield"
  | "fgo"
  | "wuwa"
  | "nikke";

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
  ch: string;
  r: number;
  g: number;
  b: number;
  lum: number;
  phase: number;
  sparkleSeed: number;
}

export function BrailleArtCanvas({
  imageSrc,
  motif,
  anchor = "center",
  active = false,
  density = "banner",
  surface = "auto",
  className,
}: BrailleArtCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef({ x: -1000, y: -1000, inside: false });
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let rafId = 0;
    let cancelled = false;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let sampledCells: SampledCell[] = [];
    let sparkleCells: SampledCell[] = [];
    let loadedImg: HTMLImageElement | null = null;
    let baseCanvas: HTMLCanvasElement | null = null;
    let baseTheme = "";

    const cellW = density === "banner" ? 4.3 : 4.2;
    const cellH = density === "banner" ? 7.9 : 7.8;
    const fontSize = density === "banner" ? 8.0 : 7.8;

    const colorForCell = (cell: SampledCell, lift: number, isLightSurface: boolean) => {
      const clampedLift = Math.min(0.45, lift);
      let r: number;
      let g: number;
      let b: number;
      let alpha = 0.74 + cell.lum * 0.26;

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
        alpha = Math.max(0.24, Math.min(1, alpha + clampedLift * 0.24));
      }
      return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
    };

    const rebuildBaseLayer = () => {
      if (width <= 0 || height <= 0 || sampledCells.length === 0) return;
      const isLightSurface =
        surface !== "dark" && document.documentElement.dataset.theme === "light";
      baseTheme = isLightSurface ? "light" : "dark";

      const off = document.createElement("canvas");
      off.width = Math.max(1, Math.floor(width * dpr));
      off.height = Math.max(1, Math.floor(height * dpr));
      const octx = off.getContext("2d");
      if (!octx) return;

      octx.setTransform(dpr, 0, 0, dpr, 0, 0);
      octx.font = `${fontSize}px "JetBrains Mono", "Cascadia Mono", Consolas, monospace`;
      octx.textBaseline = "middle";
      octx.textAlign = "center";

      for (let i = 0; i < sampledCells.length; i++) {
        const cell = sampledCells[i];
        octx.fillStyle = colorForCell(cell, 0, isLightSurface);
        octx.fillText(cell.ch, cell.x, cell.y);
      }
      baseCanvas = off;
    };

    const sampleImage = () => {
      if (!loadedImg || width <= 0 || height <= 0) return;
      const isLightSurface =
        surface !== "dark" && document.documentElement.dataset.theme === "light";
      baseTheme = isLightSurface ? "light" : "dark";

      const cols = Math.max(1, Math.ceil(width / cellW));
      const rows = Math.max(1, Math.ceil(height / cellH));

      const off = document.createElement("canvas");
      const sampleW = cols * 2;
      const sampleH = rows * 4;
      off.width = sampleW;
      off.height = sampleH;
      const octx = off.getContext("2d", { willReadFrequently: true });
      if (!octx) return;

      // Cover-fit image anchored toward bottom-right so the Inteyvat flowers sit cleanly in frame
      const imgAspect = loadedImg.width / Math.max(1, loadedImg.height);
      const boxAspect = sampleW / Math.max(1, sampleH);
      let drawW = sampleW;
      let drawH = sampleH;
      let offsetX = 0;
      let offsetY = 0;

      if (imgAspect > boxAspect) {
        drawH = sampleH;
        drawW = sampleH * imgAspect;
        offsetX =
          anchor === "bottom-right" || anchor === "top-right"
            ? sampleW - drawW
            : (sampleW - drawW) * 0.5;
      } else {
        drawW = sampleW;
        drawH = sampleW / imgAspect;
        offsetY =
          anchor === "bottom-right"
            ? sampleH - drawH
            : anchor === "top-right"
            ? 0
            : (sampleH - drawH) * 0.5;
      }

      octx.drawImage(loadedImg, offsetX, offsetY, drawW, drawH);
      const data = octx.getImageData(0, 0, sampleW, sampleH).data;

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
                const darkness = pa > 0.08 ? (255 - lum) * 0.88 + sat * 72 : 0;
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
                // Dark-mode luminous stippling: BRIGHT & midtone pixels get glowing Braille dots
                const liftedLum = pa > 0.05 ? Math.pow(lum / 255, 0.72) * 255 : 0;
                if (liftedLum > maxLum) maxLum = liftedLum;
                const threshold = 18 + (BAYER_4X4[py & 3][px & 3] / 16) * 185;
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
              : Math.min(255, Math.round(avgR * 1.28 + 26));
            const cg = isLightSurface
              ? Math.max(18, Math.min(210, Math.round(avgG * 0.85)))
              : Math.min(255, Math.round(avgG * 1.28 + 28));
            const cb = isLightSurface
              ? Math.max(22, Math.min(220, Math.round(avgB * 0.88)))
              : Math.min(255, Math.round(avgB * 1.3 + 32));
            const hash = Math.sin(c * 127.1 + r * 311.7) * 43758.5453;
            const sparkleSeed = hash - Math.floor(hash);
            cells.push({
              x: c * cellW + cellW * 0.5,
              y: r * cellH + cellH * 0.5,
              ch: String.fromCharCode(0x2800 + mask),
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
      rebuildBaseLayer();
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (loadedImg) sampleImage();
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    if (imageSrc) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        if (cancelled) return;
        loadedImg = img;
        sampleImage();
      };
      img.src = imageSrc;
    }

    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointerRef.current = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        inside: true,
      };
    };
    const onLeave = () => {
      pointerRef.current.inside = false;
    };

    canvas.addEventListener("pointermove", onMove, { passive: true });
    canvas.addEventListener("pointerleave", onLeave);

    const renderProcedural = (t: number) => {
      const cols = Math.max(1, Math.ceil(width / cellW));
      const rows = Math.max(1, Math.ceil(height / cellH));
      const isLightSurface =
        surface !== "dark" && document.documentElement.dataset.theme === "light";
      const isActive = activeRef.current;
      const speed = isActive ? 1.8 : 1.0;

      const px = pointerRef.current.x;
      const py = pointerRef.current.y;
      const inside = pointerRef.current.inside;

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

          // Subtle same-hue starlight sparkle
          let lift = 0;
          if (!reducedMotion && seed > 0.58) {
            const pulse = Math.pow(0.5 + 0.5 * Math.sin(t * (0.9 + seed * 1.4) * speed + seed * 24), 5);
            lift += pulse * 0.38;
          }
          if (inside) {
            const d = Math.hypot(x - px, y - py);
            if (d < 105) {
              lift += (1 - d / 105) * 0.36;
            }
          }

          const clampedLift = Math.min(0.48, lift);
          const rOut = Math.min(255, Math.round(colR + (255 - colR) * clampedLift));
          const gOut = Math.min(255, Math.round(colG + (255 - colG) * clampedLift));
          const bOut = Math.min(255, Math.round(colB + (255 - colB) * clampedLift));
          const alpha = Math.min(0.95, intensity * (isLightSurface ? 0.82 : 0.88) + clampedLift * 0.25);

          ctx.fillStyle = `rgba(${rOut}, ${gOut}, ${bOut}, ${alpha.toFixed(3)})`;
          ctx.fillText(String.fromCharCode(0x2800 + mask), x, y);
        }
      }
    };

    let lastFrameTime = 0;
    const render = (now: number) => {
      if (cancelled) return;
      if (document.hidden) {
        rafId = 0;
        return;
      }

      // Cap to ~20fps when idle (or ~30fps when pointer is hovering) — huge CPU savings on 120/144Hz monitors
      const frameBudget = pointerRef.current.inside ? 33 : 50;
      if (!reducedMotion && lastFrameTime > 0 && now - lastFrameTime < frameBudget) {
        rafId = window.requestAnimationFrame(render);
        return;
      }
      lastFrameTime = now;

      const t = reducedMotion ? 0 : now * 0.001;
      ctx.clearRect(0, 0, width, height);

      if (imageSrc && sampledCells.length > 0) {
        const isLightSurface =
          surface !== "dark" && document.documentElement.dataset.theme === "light";
        const currentTheme = isLightSurface ? "light" : "dark";
        if (!baseCanvas || baseTheme !== currentTheme) {
          // Re-sample the Braille dot matrix specifically for the active light/dark polarity
          sampleImage();
        }

        // 1. Single fast blit of the entire pre-rendered static Braille canvas
        if (baseCanvas) {
          ctx.drawImage(baseCanvas, 0, 0, width, height);
        }

        const isActive = activeRef.current;
        const speed = isActive ? 1.6 : 1.0;
        const px = pointerRef.current.x;
        const py = pointerRef.current.y;
        const inside = pointerRef.current.inside;

        if (!reducedMotion || inside) {
          ctx.font = `${fontSize}px "JetBrains Mono", "Cascadia Mono", Consolas, monospace`;
          ctx.textBaseline = "middle";
          ctx.textAlign = "center";

          // 2. Only redraw the small subset of actively sparkling cells (clear cell first to avoid double-compositing)
          if (!reducedMotion) {
            for (let i = 0; i < sparkleCells.length; i++) {
              const cell = sparkleCells[i];
              const rate = (0.9 + cell.sparkleSeed * 1.5) * speed;
              const pulse = Math.pow(
                0.5 + 0.5 * Math.sin(t * rate + cell.phase * 2.9),
                5
              );
              if (pulse < 0.08) continue;
              ctx.clearRect(cell.x - cellW * 0.52, cell.y - cellH * 0.52, cellW * 1.04, cellH * 1.04);
              ctx.fillStyle = colorForCell(cell, pulse * 0.36, isLightSurface);
              ctx.fillText(cell.ch, cell.x, cell.y);
            }
          }

          // 3. Only redraw cells within the cursor radius when hovering (clear first so glow stays subtle)
          if (inside) {
            for (let i = 0; i < sampledCells.length; i++) {
              const cell = sampledCells[i];
              const dx = cell.x - px;
              if (dx > 105 || dx < -105) continue;
              const dy = cell.y - py;
              if (dy > 105 || dy < -105) continue;
              const d = Math.hypot(dx, dy);
              if (d >= 105) continue;
              const falloff = 1 - d / 105;
              ctx.clearRect(cell.x - cellW * 0.52, cell.y - cellH * 0.52, cellW * 1.04, cellH * 1.04);
              ctx.fillStyle = colorForCell(cell, falloff * 0.32, isLightSurface);
              ctx.fillText(cell.ch, cell.x, cell.y);
            }
          }
        }
      } else {
        ctx.font = `${fontSize}px "JetBrains Mono", "Cascadia Mono", Consolas, monospace`;
        ctx.textBaseline = "middle";
        ctx.textAlign = "center";
        renderProcedural(t);
      }

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    const onVisibility = () => {
      if (!document.hidden && !cancelled && !reducedMotion && rafId === 0) {
        lastFrameTime = 0;
        rafId = window.requestAnimationFrame(render);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    rafId = window.requestAnimationFrame(render);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
    };
  }, [imageSrc, motif, anchor, density, surface]);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
