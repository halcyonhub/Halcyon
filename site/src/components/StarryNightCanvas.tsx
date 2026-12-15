import { useEffect, useRef } from "react";

interface Star {
  x: number;
  y: number;
  size: number;
  phase: number;
  speed: number;
  colorIdx: number;
  minAlpha: number;
  maxAlpha: number;
  crosshair: boolean;
  depth: number;
  isDawn: boolean;
}

interface ConstellationNode {
  dx: number;
  dy: number;
  phase: number;
  speed: number;
  crosshair: boolean;
}

interface ConstellationCluster {
  cx: number;
  cy: number;
  depth: number;
  nodes: ConstellationNode[];
  edges: [number, number, number][];
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Unified living nocturnal starfield across 3 parallax depth planes:
 * - Distant cobalt dust (1px, 0.18-0.38 alpha)
 * - Mid-sky #8FD3FF stars (1.5-2px, 0.32-0.65 alpha)
 * - Crisp #E6F7FF hero stars (2px with subtle 4-point cross glints, 0.55-0.92 alpha)
 * - 3-4 ultra-delicate geometric constellation hairline arcs drifting gently with scroll parallax
 * - Adaptive 60/24 FPS pacing, footer occlusion pause, debounced ResizeObserver, and pre-sorted color buckets.
 */
export function StarryNightCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduced = mq.matches;

    let staticStars: Star[] = [];
    let twinkleStars: Star[] = [];
    let constellations: ConstellationCluster[] = [];
    let staticLayerCanvas: HTMLCanvasElement | null = null;
    let width = 0;
    let height = 0;
    let dlTop = 4000;
    let footerTop = Infinity;
    let rafId = 0;
    let scrollRafId = 0;
    let lastDraw = 0;
    let lastScrollTs = -1e9;
    const pointer = { tx: 0, ty: 0, sx: 0, sy: 0 };

    const isPausedByScroll = (sy: number) => sy >= footerTop || sy >= dlTop - height * 0.1;

    function mulberry32(seed: number) {
      let a = seed >>> 0;
      return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    function measureDownloadTop() {
      const el = document.getElementById("download");
      if (el) {
        const rect = el.getBoundingClientRect();
        dlTop = rect.top + window.scrollY;
      } else {
        dlTop = Math.max(height * 3, document.documentElement.scrollHeight - height);
      }
      const footer = document.querySelector("footer");
      if (footer) {
        footerTop = footer.getBoundingClientRect().top + window.scrollY;
      } else {
        footerTop = Infinity;
      }
    }

    function buildConstellations(rand: () => number): ConstellationCluster[] {
      const compact = width < 768;
      const scale = compact ? 0.72 : Math.min(1.12, Math.max(0.84, width / 1380));

      const templates: {
        nx: number;
        ny: number;
        depth: number;
        pts: [number, number, boolean][];
        edges: [number, number, number][];
      }[] = [
        {
          // Upper-left observatory wing arc
          nx: compact ? 0.14 : 0.1,
          ny: 0.22,
          depth: 0.62,
          pts: [
            [-54, -22, true],
            [-14, -4, false],
            [24, 16, true],
            [56, -12, false],
          ],
          edges: [
            [0, 1, -6],
            [1, 2, 5],
            [2, 3, -5],
          ],
        },
        {
          // Upper-right celestial kite
          nx: 0.89,
          ny: 0.36,
          depth: 0.74,
          pts: [
            [-36, -28, false],
            [12, -14, true],
            [42, 18, true],
            [-8, 26, false],
          ],
          edges: [
            [0, 1, -5],
            [1, 2, 6],
            [2, 3, 5],
            [3, 1, -4],
          ],
        },
        {
          // Lower-left observatory triad
          nx: 0.12,
          ny: 0.74,
          depth: 0.56,
          pts: [
            [-42, 18, false],
            [4, -24, true],
            [46, 10, true],
          ],
          edges: [
            [0, 1, -7],
            [1, 2, -6],
          ],
        },
        {
          // Lower-right corona arc
          nx: compact ? 0.85 : 0.88,
          ny: 0.82,
          depth: 0.68,
          pts: [
            [-48, -14, true],
            [-14, 12, false],
            [22, 16, true],
            [52, -8, false],
          ],
          edges: [
            [0, 1, 6],
            [1, 2, 5],
            [2, 3, 6],
          ],
        },
      ];

      const chosen = compact ? [templates[0], templates[3]] : templates;
      return chosen.map((tpl) => ({
        cx: tpl.nx * width,
        cy: tpl.ny * height,
        depth: tpl.depth,
        nodes: tpl.pts.map(([dx, dy, crosshair]) => ({
          dx: dx * scale,
          dy: dy * scale,
          phase: rand() * Math.PI * 2,
          speed: 0.55 + rand() * 0.85,
          crosshair,
        })),
        edges: tpl.edges.map(([a, b, bow]) => [a, b, bow * scale]),
      }));
    }

    function buildStars() {
      const rand = mulberry32(42197);
      const area = width * height;
      const baseCount = Math.max(135, Math.min(285, Math.round(area / 5200)));
      const dawnCount = Math.max(125, Math.min(245, Math.round(area / 6400)));
      const list: Star[] = [];

      const pushStar = (isDawn: boolean) => {
        const x = rand() * width;
        const y = rand() * height;
        const tierRoll = rand();
        const centerDist = Math.abs(x / Math.max(1, width) - 0.5) * 2;
        const centerFactor = isDawn
          ? 0.88 + 0.12 * Math.min(1, centerDist)
          : centerDist < 0.56
            ? 0.8 + 0.2 * (centerDist / 0.56)
            : 1;

        if (tierRoll > 0.875) {
          // Plane 2: Crisp bright #E6F7FF hero stars with subtle 4-point cross glints
          const minA = (0.55 + rand() * 0.14) * centerFactor;
          const maxA = Math.min(0.92, (0.74 + rand() * 0.18) * centerFactor);
          list.push({
            x,
            y,
            size: 2,
            phase: rand() * Math.PI * 2,
            speed: 0.55 + rand() * 1.05,
            colorIdx: 3,
            minAlpha: Math.max(0.55, minA),
            maxAlpha: Math.max(Math.max(0.55, minA) + 0.08, maxA),
            crosshair: rand() > 0.28,
            depth: 0.78 + rand() * 0.26,
            isDawn,
          });
        } else if (tierRoll > 0.54) {
          // Plane 1: Mid-sky #8FD3FF stars (1.5-2px)
          const minA = (0.32 + rand() * 0.13) * centerFactor;
          const maxA = Math.min(0.65, (0.48 + rand() * 0.17) * centerFactor);
          list.push({
            x,
            y,
            size: rand() > 0.58 ? 2 : 1.5,
            phase: rand() * Math.PI * 2,
            speed: 0.45 + rand() * 1.15,
            colorIdx: rand() > 0.22 ? 2 : 1,
            minAlpha: Math.max(0.32, minA),
            maxAlpha: Math.max(Math.max(0.32, minA) + 0.07, maxA),
            crosshair: false,
            depth: 0.46 + rand() * 0.28,
            isDawn,
          });
        } else {
          // Plane 0: Distant cobalt dust (1px)
          const minA = (0.18 + rand() * 0.07) * centerFactor;
          const maxA = Math.min(0.38, (0.27 + rand() * 0.11) * centerFactor);
          list.push({
            x,
            y,
            size: 1,
            phase: rand() * Math.PI * 2,
            speed: 0.35 + rand() * 0.85,
            colorIdx: rand() > 0.42 ? 1 : 0,
            minAlpha: Math.max(0.18, minA),
            maxAlpha: Math.max(Math.max(0.18, minA) + 0.05, maxA),
            crosshair: false,
            depth: 0.22 + rand() * 0.18,
            isDawn,
          });
        }
      };

      for (let i = 0; i < baseCount; i++) pushStar(false);
      for (let i = 0; i < dawnCount; i++) pushStar(true);

      // Partition into cached static backdrop stars (Plane 0 + most Plane 1) vs active twinkling/dawn stars
      const nextStatic: Star[] = [];
      const nextTwinkle: Star[] = [];
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        if (!s.isDawn && (s.colorIdx <= 1 || (s.colorIdx === 2 && i % 3 !== 0))) {
          nextStatic.push(s);
        } else {
          nextTwinkle.push(s);
        }
      }
      // Sort once by color bucket so rendering sets fillStyle at most 4 times per pass
      nextStatic.sort((a, b) => a.colorIdx - b.colorIdx);
      nextTwinkle.sort((a, b) => a.colorIdx - b.colorIdx);
      staticStars = nextStatic;
      twinkleStars = nextTwinkle;
      constellations = buildConstellations(rand);
    }

    // Theme-adaptive star buckets & constellation stroke colors
    const DARK_COLOR_HEX = ["#6076a6", "#8ca8d8", "#bdd4f4", "#eaf3ff"];
    const LIGHT_COLOR_HEX = ["#94a3b8", "#64748b", "#3b5998", "#1e3a8a"];
    let isLight = document.documentElement.dataset.theme === "light";

    function rebuildStaticLayer() {
      if (width <= 0 || height <= 0) return;
      if (!staticLayerCanvas) {
        staticLayerCanvas = document.createElement("canvas");
      }
      if (staticLayerCanvas.width !== width || staticLayerCanvas.height !== height) {
        staticLayerCanvas.width = width;
        staticLayerCanvas.height = height;
      }
      const sctx = staticLayerCanvas.getContext("2d", { alpha: true });
      if (!sctx) return;
      sctx.clearRect(0, 0, width, height);
      const colorHex = isLight ? LIGHT_COLOR_HEX : DARK_COLOR_HEX;
      let lastColorIdx = -1;
      for (let i = 0; i < staticStars.length; i++) {
        const s = staticStars[i];
        const rawAlpha = s.minAlpha + (s.maxAlpha - s.minAlpha) * 0.62;
        const alpha = isLight ? Math.min(0.46, Math.max(0.16, rawAlpha * 0.52)) : rawAlpha;
        if (s.colorIdx !== lastColorIdx) {
          sctx.fillStyle = colorHex[s.colorIdx];
          lastColorIdx = s.colorIdx;
        }
        sctx.globalAlpha = alpha;
        sctx.fillRect((s.x + 0.5) | 0, (s.y + 0.5) | 0, s.size, s.size);
      }
      sctx.globalAlpha = 1;
    }

    function drawCrossGlint(rx: number, ry: number, size: number, alpha: number, tw: number) {
      ctx!.globalAlpha = alpha * (isLight ? 0.24 + 0.16 * tw : 0.32 + 0.22 * tw);
      const mid = size * 0.5 - 0.5;
      ctx!.fillRect(rx - 3, ry + mid, 2.5, 1);
      ctx!.fillRect(rx + size + 0.5, ry + mid, 2.5, 1);
      ctx!.fillRect(rx + mid, ry - 3, 1, 2.5);
      ctx!.fillRect(rx + mid, ry + size + 0.5, 1, 2.5);
    }

    function tick(ts: number) {
      draw(ts, false);
    }

    function draw(now: number, force = false) {
      if (!force && (document.hidden || reduced)) {
        rafId = 0;
        return;
      }

      const scrollY = window.scrollY;
      if (!force && isPausedByScroll(scrollY)) {
        rafId = 0;
        return;
      }

      if (!force) {
        // Gentle ~18 FPS twinkle cadence; throttle to ~15 FPS during active scroll so parallax stays smooth
        const minInterval = now - lastScrollTs < 140 ? 66 : 55;
        if (now - lastDraw < minInterval) {
          rafId = requestAnimationFrame(tick);
          return;
        }
      }
      lastDraw = now;

      const t = reduced ? 1.4 : now * 0.001;
      const scrollOffset = scrollY * 0.055;

      pointer.sx += (pointer.tx - pointer.sx) * 0.05;
      pointer.sy += (pointer.ty - pointer.sy) * 0.05;

      ctx!.clearRect(0, 0, width, height);

      // 0. Blit pre-rendered static starfield in 1-2 GPU drawImage calls (subtle vertical parallax wrap)
      if (staticLayerCanvas && height > 0) {
        let bgY = (scrollOffset * 0.36) % height;
        if (bgY < 0) bgY += height;
        const yOff = Math.round(bgY);
        ctx!.globalAlpha = 1;
        if (yOff === 0) {
          ctx!.drawImage(staticLayerCanvas, 0, 0);
        } else {
          ctx!.drawImage(staticLayerCanvas, 0, -yOff);
          ctx!.drawImage(staticLayerCanvas, 0, height - yOff);
        }
      }

      const rampStart = dlTop - 1.15 * height;
      const rampEnd = dlTop + 0.25 * height;
      const viewBottomDoc = scrollY + height;
      const dawnPossible = viewBottomDoc > rampStart;

      // 1. Ultra-delicate geometric constellation hairline arcs (single batched stroke pass)
      const wrapH = height + 220;
      const colorHex = isLight ? LIGHT_COLOR_HEX : DARK_COLOR_HEX;
      ctx!.strokeStyle = isLight ? "rgba(40, 72, 138, 0.13)" : "rgba(164, 196, 236, 0.11)";
      ctx!.lineWidth = 0.75;
      ctx!.beginPath();

      for (let c = 0; c < constellations.length; c++) {
        const cl = constellations[c];
        const cx = cl.cx + pointer.sx * 10 * cl.depth;
        let cy = (cl.cy - scrollOffset * cl.depth + pointer.sy * 8 * cl.depth) % wrapH;
        if (cy < 0) cy += wrapH;
        cy -= 110;
        if (cy < -90 || cy > height + 90) continue;

        for (let e = 0; e < cl.edges.length; e++) {
          const [aIdx, bIdx, bow] = cl.edges[e];
          const na = cl.nodes[aIdx];
          const nb = cl.nodes[bIdx];
          const ax = cx + na.dx;
          const ay = cy + na.dy;
          const bx = cx + nb.dx;
          const by = cy + nb.dy;
          const ex = bx - ax;
          const ey = by - ay;
          const len = Math.hypot(ex, ey) || 1;
          const cpx = (ax + bx) * 0.5 - (ey / len) * bow;
          const cpy = (ay + by) * 0.5 + (ex / len) * bow;
          ctx!.moveTo(ax, ay);
          ctx!.quadraticCurveTo(cpx, cpy, bx, by);
        }
      }
      ctx!.stroke();

      // 2. Active twinkling hero stars + dawn stars (small subset over cached static field)
      let lastColorIdx = -1;

      for (let i = 0; i < twinkleStars.length; i++) {
        const s = twinkleStars[i];
        if (s.isDawn && !dawnPossible) continue;

        const px = s.x + pointer.sx * 10 * s.depth;
        let py = (s.y - scrollOffset * s.depth + pointer.sy * 8 * s.depth) % height;
        if (py < 0) py += height;

        let dawnGain = 1;
        if (s.isDawn) {
          const docY = scrollY + py;
          dawnGain = smoothstep(rampStart, rampEnd, docY);
          if (dawnGain <= 0.01) continue;
        }

        const wave = reduced ? 0.72 : 0.5 + 0.5 * Math.sin(t * s.speed + s.phase);
        const tw = reduced ? 0.72 : wave * wave;
        const rawAlpha = s.minAlpha + (s.maxAlpha - s.minAlpha) * tw;
        const alpha = (isLight ? Math.min(0.46, Math.max(0.16, rawAlpha * 0.52)) : rawAlpha) * dawnGain;

        const rx = (px + 0.5) | 0;
        const ry = (py + 0.5) | 0;

        if (s.colorIdx !== lastColorIdx) {
          ctx!.fillStyle = colorHex[s.colorIdx];
          lastColorIdx = s.colorIdx;
        }
        ctx!.globalAlpha = alpha;
        ctx!.fillRect(rx, ry, s.size, s.size);

        if (s.crosshair && alpha > (isLight ? 0.24 : 0.36)) {
          drawCrossGlint(rx, ry, s.size, alpha, tw);
        }
      }

      // 3. Crisp anchor stars terminating each constellation hairline arc
      if (lastColorIdx !== 3) {
        ctx!.fillStyle = colorHex[3];
      }
      for (let c = 0; c < constellations.length; c++) {
        const cl = constellations[c];
        const cx = cl.cx + pointer.sx * 10 * cl.depth;
        let cy = (cl.cy - scrollOffset * cl.depth + pointer.sy * 8 * cl.depth) % wrapH;
        if (cy < 0) cy += wrapH;
        cy -= 110;
        if (cy < -90 || cy > height + 90) continue;

        for (let n = 0; n < cl.nodes.length; n++) {
          const node = cl.nodes[n];
          const rx = ((cx + node.dx) + 0.5) | 0;
          const ry = ((cy + node.dy) + 0.5) | 0;
          const wave = reduced ? 0.76 : 0.5 + 0.5 * Math.sin(t * node.speed + node.phase);
          const tw = reduced ? 0.76 : wave * wave;
          const alpha = isLight ? 0.28 + 0.18 * tw : 0.6 + 0.3 * tw;
          ctx!.globalAlpha = alpha;
          ctx!.fillRect(rx - 1, ry - 1, 2, 2);
          if (node.crosshair) {
            drawCrossGlint(rx - 1, ry - 1, 2, alpha, tw);
          }
        }
      }

      ctx!.globalAlpha = 1;

      if (!reduced && !force) {
        rafId = requestAnimationFrame(tick);
      }
    }

    function resize() {
      const dpr = 1;
      width = window.innerWidth;
      height = window.innerHeight;
      canvas!.width = Math.round(width * dpr);
      canvas!.height = Math.round(height * dpr);
      canvas!.style.width = `${width}px`;
      canvas!.style.height = `${height}px`;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      measureDownloadTop();
      buildStars();
      rebuildStaticLayer();
      draw(performance.now(), true);
    }

    const onPointerMove = (e: PointerEvent) => {
      if (reduced) return;
      pointer.tx = (e.clientX / Math.max(1, width) - 0.5) * -1;
      pointer.ty = (e.clientY / Math.max(1, height) - 0.5) * -1;
    };

    const scheduleSingleScrollFrame = () => {
      if (scrollRafId) return;
      scrollRafId = requestAnimationFrame(() => {
        scrollRafId = 0;
        draw(performance.now(), true);
      });
    };

    const onScroll = () => {
      lastScrollTs = performance.now();
      const sy = window.scrollY;
      if (reduced) {
        scheduleSingleScrollFrame();
        return;
      }
      if (isPausedByScroll(sy)) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        // Keep dawn stars rendered behind #download while pausing the continuous twinkle loop
        if (sy < footerTop) {
          scheduleSingleScrollFrame();
        }
        return;
      }
      if (!rafId && !document.hidden) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const onVis = () => {
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!reduced && !rafId && !isPausedByScroll(window.scrollY)) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const onMq = (e: MediaQueryListEvent) => {
      reduced = e.matches;
      if (reduced) {
        cancelAnimationFrame(rafId);
        rafId = 0;
        draw(performance.now(), true);
      } else if (!rafId && !document.hidden && !isPausedByScroll(window.scrollY)) {
        rafId = requestAnimationFrame(tick);
      }
    };

    let resizeTimer = 0;
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(resize, 120);
    };

    // Re-measure #download & footer offsets once fonts/images settle so the dawn ramp aligns cleanly
    const measureTimer = window.setTimeout(() => {
      measureDownloadTop();
      if (reduced) {
        draw(performance.now(), true);
      } else if (!rafId && !document.hidden && !isPausedByScroll(window.scrollY)) {
        rafId = requestAnimationFrame(tick);
      }
    }, 600);

    let roTimer = 0;
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            window.clearTimeout(roTimer);
            roTimer = window.setTimeout(() => {
              measureDownloadTop();
              if (reduced) {
                draw(performance.now(), true);
              } else if (!rafId && !document.hidden && !isPausedByScroll(window.scrollY)) {
                rafId = requestAnimationFrame(tick);
              }
            }, 150);
          })
        : null;
    ro?.observe(document.body);

    const themeObserver = new MutationObserver(() => {
      isLight = document.documentElement.dataset.theme === "light";
      rebuildStaticLayer();
      draw(performance.now(), true);
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVis);
    mq.addEventListener?.("change", onMq);

    resize();
    if (!reduced && !isPausedByScroll(window.scrollY)) {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      cancelAnimationFrame(rafId);
      cancelAnimationFrame(scrollRafId);
      themeObserver.disconnect();
      window.clearTimeout(resizeTimer);
      window.clearTimeout(measureTimer);
      window.clearTimeout(roTimer);
      ro?.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVis);
      mq.removeEventListener?.("change", onMq);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}
