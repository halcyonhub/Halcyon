import { useEffect, useRef } from "react";
import { useVisualPrefs } from "../lib/preferences";

interface AsciiHorizonProps {
  className?: string;
  phase?: "welcome" | "steps" | "exiting";
}

// 8x8 Bayer ordered dithering matrix (values 0..63)
const BAYER8: readonly number[] = [
   0, 32,  8, 40,  2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44,  4, 36, 14, 46,  6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
   3, 35, 11, 43,  1, 33,  9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47,  7, 39, 13, 45,  5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
];

// Cool starlight silver-slate palette nudged subtly toward moonlit ivory to harmonize with #ece7df UI
// Each stop: [r, g, b, a]
const DARK_PALETTE: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 0, 0, 0],             // 0: transparent (canvas shows through)
  [44, 48, 64, 175],        // 1: deep cool indigo-slate haze
  [98, 108, 134, 225],      // 2: muted silver-slate midtone
  [176, 184, 208, 248],     // 3: cool starlight silver-ivory
  [234, 234, 238, 255],     // 4: moonlit ivory highlight
];

const LIGHT_PALETTE: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 0, 0, 0],
  [156, 162, 186, 95],
  [108, 116, 146, 155],
  [68, 76, 108, 210],
  [42, 48, 74, 240],
];

// Fast deterministic integer hash -> [0, 1)
function hash2(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// Fast multi-octave spherical cloud/atmosphere turbulence for the planetary crescent
function planetCloudField(lon: number, lat: number, t: number): number {
  const warpX = Math.sin(lat * 4.2 + lon * 2.1 + t * 0.08) * 0.45;
  const warpY = Math.cos(lon * 3.1 - lat * 2.6 - t * 0.06) * 0.35;
  const u = lon + warpX;
  const v = lat + warpY;

  const n1 = Math.sin(u * 3.4 + v * 2.2) * Math.cos(v * 4.8 - u * 1.9);
  const n2 = Math.sin(u * 7.2 - v * 5.6 + 1.3) * Math.cos(u * 4.1 + v * 8.4);
  const n3 = Math.sin(u * 13.5 + v * 11.2 - t * 0.12) * 0.5 + 0.5;
  const raw = 0.52 + 0.32 * n1 + 0.18 * n2 + 0.14 * (n3 - 0.5);
  return Math.max(0, Math.min(1, raw));
}

export function AsciiHorizon(props: AsciiHorizonProps) {
  const { showBrailleArt } = useVisualPrefs();
  if (!showBrailleArt) return null;
  return <AsciiHorizonInner {...props} />;
}

function AsciiHorizonInner({ className, phase = "welcome" }: AsciiHorizonProps) {
  const { enableAnimations, highDpiCanvas } = useVisualPrefs();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mouseRef = useRef({ nx: 0, ny: 0, active: false, smoothX: 0, smoothY: 0 });
  const phaseRef = useRef(phase);
  const exitStartRef = useRef<number | null>(null);
  if (phase === "exiting" && exitStartRef.current === null) {
    exitStartRef.current = performance.now();
  } else if (phase !== "exiting") {
    exitStartRef.current = null;
  }
  phaseRef.current = phase;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const buffer = document.createElement("canvas");
    const bctx = buffer.getContext("2d", { alpha: true });
    if (!bctx) return;

    const reducedMotion =
      !enableAnimations ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const PIXEL = 4; // crisp 4px pixel-art cells (~44% fewer pixels than 3px)
    let rafId = 0;
    let width = 0;
    let height = 0;
    let gw = 1;
    let gh = 1;
    let cachedRect = { left: 0, top: 0, width: 0, height: 0 };
    let imgData: ImageData | null = null;
    let data: Uint8ClampedArray | null = null;

    // Pre-baked static starfield buffer + compact twinkling star list (built on resize / theme change)
    interface TwinkleStar {
      gx: number;
      gy: number;
      pIdx: number;
      seed: number;
      isBright: boolean;
      isCrisp: boolean;
      bayer: number;
    }
    let starfieldData: Uint8ClampedArray | null = null;
    let starBaseLum: Float32Array | null = null;
    let twinkleStars: TwinkleStar[] = [];
    let bakedTheme = "";

    const bakeStarfield = (isLight: boolean) => {
      bakedTheme = isLight ? "light" : "dark";
      const total = gw * gh;
      const sfData = new Uint8ClampedArray(total * 4);
      const baseLum = new Float32Array(total);
      const stars: TwinkleStar[] = [];
      const palette = isLight ? LIGHT_PALETTE : DARK_PALETTE;
      const maxStop = palette.length - 1;

      let pIdx = 0;
      let cellIdx = 0;
      for (let gy = 0; gy < gh; gy++) {
        const ny = gy / gh;
        const topFade = Math.max(0, Math.min(1, (1.08 - ny) * 0.9));
        const bayerRow = (gy & 7) << 3;
        const sinY = Math.sin(gy * 0.022) * 1.4;
        const cosY = Math.cos(gy * 0.025);

        for (let gx = 0; gx < gw; gx++, pIdx += 4, cellIdx++) {
          const bayer = (BAYER8[bayerRow + (gx & 7)] + 0.5) / 64;
          const nebula = 0.5 + 0.5 * Math.sin(gx * 0.028 + sinY) * cosY;
          let skyLum = nebula * 0.052 * topFade;

          const starSeed = hash2(gx, gy);
          if (starSeed > 0.9935) {
            stars.push({
              gx,
              gy,
              pIdx,
              seed: starSeed,
              isBright: true,
              isCrisp: starSeed > 0.9974,
              bayer,
            });
            skyLum = Math.max(skyLum, 0.52);
          } else if (starSeed > 0.986 && ny < 0.7) {
            stars.push({
              gx,
              gy,
              pIdx,
              seed: starSeed,
              isBright: false,
              isCrisp: false,
              bayer,
            });
            skyLum = Math.max(skyLum, 0.14);
          }

          baseLum[cellIdx] = skyLum;

          const clamped = Math.max(0, Math.min(0.999, skyLum));
          const scaled = clamped * maxStop;
          const lo = Math.floor(scaled);
          const frac = scaled - lo;
          const col = palette[lo + (frac > bayer ? 1 : 0)];
          sfData[pIdx] = col[0];
          sfData[pIdx + 1] = col[1];
          sfData[pIdx + 2] = col[2];
          sfData[pIdx + 3] = col[3];
        }
      }

      starfieldData = sfData;
      starBaseLum = baseLum;
      twinkleStars = stars;
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      cachedRect = {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
      };
      const dpr = highDpiCanvas ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;

      gw = Math.max(1, Math.ceil(width / PIXEL));
      gh = Math.max(1, Math.ceil(height / PIXEL));
      buffer.width = gw;
      buffer.height = gh;
      imgData = bctx.createImageData(gw, gh);
      data = imgData.data;

      bakeStarfield(document.documentElement.dataset.theme === "light");

      if (reducedMotion && width > 0 && height > 0) {
        render(0);
      }
    };

    const onMove = (e: PointerEvent) => {
      if (cachedRect.width <= 0 || cachedRect.height <= 0) return;
      mouseRef.current.nx = ((e.clientX - cachedRect.left) / cachedRect.width - 0.5) * 2;
      mouseRef.current.ny = ((e.clientY - cachedRect.top) / cachedRect.height - 0.5) * 2;
      mouseRef.current.active = true;
    };

    const onLeave = () => {
      mouseRef.current.active = false;
    };

    if (!reducedMotion) {
      window.addEventListener("pointermove", onMove, { passive: true });
      window.addEventListener("pointerleave", onLeave);
    }

    const mountTime = performance.now();
    let lastFrameTime = 0;
    const render = (now: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      // Cap to ~30fps on welcome, ~20fps when dimmed behind step cards to leave full headroom for step transitions
      const frameBudget = phaseRef.current === "steps" ? 50 : 33;
      if (!reducedMotion && lastFrameTime > 0 && now - lastFrameTime < frameBudget) {
        rafId = window.requestAnimationFrame(render);
        return;
      }
      lastFrameTime = now;

      if (!imgData || !data) return;

      const t = reducedMotion ? 2.4 : now * 0.001;
      const isLight = document.documentElement.dataset.theme === "light";
      const currentTheme = isLight ? "light" : "dark";
      if (!starfieldData || !starBaseLum || bakedTheme !== currentTheme) {
        bakeStarfield(isLight);
      }
      if (!starfieldData || !starBaseLum) return;

      const palette = isLight ? LIGHT_PALETTE : DARK_PALETTE;
      const maxStop = palette.length - 1;

      // Welcome horizon rise on initial mount (780ms cubic-out) + graceful descent on "Enter Halcyon"
      const riseRaw = reducedMotion ? 1 : Math.min(1, Math.max(0, (now - mountTime) / 780));
      const riseEase = 1 - Math.pow(1 - riseRaw, 3);
      let exitEase = 0;
      if (!reducedMotion && phaseRef.current === "exiting" && exitStartRef.current !== null) {
        const exitRaw = Math.min(1, Math.max(0, (now - exitStartRef.current) / 340));
        exitEase = exitRaw * exitRaw;
      }
      const motionAlpha = Math.max(0, Math.min(1, riseEase * (1 - exitEase)));

      // Once exit fade finishes, clear canvas and stop the rAF loop completely so it doesn't compete with transitions
      if (!reducedMotion && phaseRef.current === "exiting" && exitEase >= 1) {
        ctx.clearRect(0, 0, width, height);
        rafId = 0;
        return;
      }

      // Blit pre-baked static starfield in one fast typed-array copy
      data.set(starfieldData);
      const riseShiftY = (1 - riseEase) * gh * 0.28 + exitEase * gh * 0.24;

      // Smooth pointer parallax
      const m = mouseRef.current;
      const targetX = m.active ? m.nx : 0;
      const targetY = m.active ? m.ny : 0;
      m.smoothX += (targetX - m.smoothX) * 0.055;
      m.smoothY += (targetY - m.smoothY) * 0.055;

      // Monumental cropped Halcyon planet rising across the lower horizon:
      // Lowered slightly to 0.595 so "Get started" sits cleanly in the dark starry sky above the rim.
      const orbR = Math.max(gw * 0.42, gh * 0.68);
      const invOrbR = 1 / orbR;
      const invOrbR2 = invOrbR * invOrbR;
      const cx = gw * 0.52 + m.smoothX * 5.0;
      const cy = gh * 0.595 + orbR + m.smoothY * 3.5 + riseShiftY;

      // Signature Halcyon logo ring tilt (-18 deg), viewed slightly from below ring plane
      // so the sweeping front arc cuts dramatically across the visible dark face of the planet
      const tiltRad = ((-17.5 + m.smoothX * 1.8) * Math.PI) / 180;
      const cosT = Math.cos(tiltRad);
      const sinT = Math.sin(tiltRad);
      const ringFlatten = 0.20 + m.smoothY * 0.012;
      const invFlatten = 1 / ringFlatten;

      // Directional crescent light (upper-left-front, echoing HalcyonLogo's top-left lighting)
      const lLen = Math.hypot(-0.34, -0.84, 0.42);
      const lightX = -0.34 / lLen;
      const lightY = -0.84 / lLen;
      const lightZ = 0.42 / lLen;

      // Deep shadow core inside the planet's night side
      const coreR = isLight ? 236 : 14;
      const coreG = isLight ? 233 : 13;
      const coreB = isLight ? 228 : 17;

      // Orbiting luminous dust beads gliding across the sweeping front ring
      const beadAngles = [
        t * 0.28 + 0.4,
        t * 0.28 + 2.4,
        t * 0.28 + 4.5,
        -t * 0.19 + 1.6,
        t * 0.16 + 3.2,
      ];
      const beadRadii = [1.24, 1.38, 1.56, 1.72, 1.88];

      // Animate only the compact list of twinkling stars (~1.4% of grid cells)
      const starCol = palette[maxStop];
      for (let i = 0; i < twinkleStars.length; i++) {
        const st = twinkleStars[i];
        let sLum: number;
        if (st.isBright) {
          const twinkle = Math.pow(
            0.5 + 0.5 * Math.sin(t * (1.1 + (st.seed - 0.99) * 340) + st.seed * 900),
            2.2
          );
          sLum = 0.34 + twinkle * 0.66;
          if (st.isCrisp && sLum > 0.48) {
            data[st.pIdx] = starCol[0];
            data[st.pIdx + 1] = starCol[1];
            data[st.pIdx + 2] = starCol[2];
            data[st.pIdx + 3] = Math.round(starCol[3] * Math.min(1, sLum));
            continue;
          }
        } else {
          const dimTwinkle = 0.5 + 0.5 * Math.sin(t * 0.8 + st.seed * 400);
          sLum = 0.1 + dimTwinkle * 0.12;
        }
        const scaled = Math.max(0, Math.min(0.999, sLum)) * maxStop;
        const lo = Math.floor(scaled);
        const col = palette[lo + (scaled - lo > st.bayer ? 1 : 0)];
        data[st.pIdx] = col[0];
        data[st.pIdx + 1] = col[1];
        data[st.pIdx + 2] = col[2];
        data[st.pIdx + 3] = col[3];
      }

      // Conservative vertical & horizontal bounding box for planet + atmosphere + tilted rings
      // so empty upper-sky rows skip all per-cell trig & hypot math entirely.
      const maxAtmoR = orbR * 1.38;
      const maxAtmoR2 = maxAtmoR * maxAtmoR;
      const ringA = 2.35 * orbR;
      const ringB = ringA * ringFlatten;
      const maxRingDy = Math.hypot(ringA * sinT, ringB * cosT);
      const maxRingDx = Math.hypot(ringA * cosT, ringB * sinT);
      const maxExtentY = Math.max(maxAtmoR, maxRingDy);
      const maxExtentX = Math.max(maxAtmoR, maxRingDx);

      const minGy = Math.max(0, Math.floor(cy - maxExtentY));
      const maxGy = Math.min(gh, Math.ceil(cy + maxExtentY) + 1);
      const minGx = Math.max(0, Math.floor(cx - maxExtentX));
      const maxGx = Math.min(gw, Math.ceil(cx + maxExtentX) + 1);

      const RING_MIN_R2 = 1.08 * 1.08;
      const RING_MAX_R2 = 2.35 * 2.35;

      for (let gy = minGy; gy < maxGy; gy++) {
        const dy = gy - cy;
        const dy2 = dy * dy;
        const bayerRow = (gy & 7) << 3;
        const rowCellStart = gy * gw;
        const dySinT = dy * sinT;
        const dyCosT = dy * cosT;

        for (let gx = minGx; gx < maxGx; gx++) {
          const dx = gx - cx;
          const dist2 = dx * dx + dy2;

          // Ring-plane coordinates (squared radius avoids Math.hypot on open-sky cells)
          const lx = dx * cosT + dySinT;
          const ly = -dx * sinT + dyCosT;
          const ringY = ly * invFlatten;
          const ringR2 = (lx * lx + ringY * ringY) * invOrbR2;

          const inRing = ringR2 > RING_MIN_R2 && ringR2 < RING_MAX_R2;
          if (dist2 >= maxAtmoR2 && !inRing) {
            continue;
          }

          const dist = Math.sqrt(dist2);
          const rn = dist * invOrbR;
          const inAtmo = rn > 0.985 && rn < 1.38;
          if (rn > 1.0 && !inAtmo && !inRing) {
            continue;
          }

          const cellIdx = rowCellStart + gx;
          const pIdx = cellIdx << 2;
          const ringR = Math.sqrt(ringR2);
          const bayer = (BAYER8[bayerRow + (gx & 7)] + 0.5) / 64;
          const ringPhi = inRing ? Math.atan2(ringY, lx) : 0;
          // Viewed from slightly below the ring plane: upper arc (ly <= 0) sweeps IN FRONT
          // across the visible hemisphere of the cropped planet
          const isFrontRing = ly <= 0;

          // --- 1. PRE-BAKED SKY BASE LUMINANCE ---
          const skyLum = rn > 0.995 ? starBaseLum[cellIdx] : 0;

          // --- 2. ATMOSPHERIC HORIZON HALO ABOVE THE PLANETARY LIMB ---
          let atmoLum = 0;
          if (inAtmo) {
            const nxH = dx / Math.max(1, dist);
            const nyH = dy / Math.max(1, dist);
            // Brightest atmospheric glow hugs the sunlit crescent arc
            const sunAlign = Math.max(0, nxH * lightX + nyH * lightY + 0.25);
            const innerBloom = Math.exp(-Math.pow((rn - 1.0) / 0.042, 2)) * 0.92;
            const outerScatter = Math.exp(-Math.pow((rn - 1.0) / 0.15, 2)) * 0.34;
            const shimmer = 0.94 + 0.06 * Math.sin(Math.atan2(dy, dx) * 6 - t * 0.85);
            atmoLum = (innerBloom + outerScatter) * Math.pow(sunAlign, 0.85) * shimmer;
          }

          // --- 3. SWEEPING HALCYON ORBITAL RINGS ---
          let ringLum = 0;
          let ringMask = 0;
          if (inRing) {
            // Keplerian orbital flow
            const omega = 0.42 / Math.pow(Math.max(1.0, ringR), 0.72);
            const flowAngle = ringPhi - t * omega;

            // Main bright ring band + Cassini division + outer fine dust disk
            const mainBand = Math.exp(-Math.pow((ringR - 1.38) / 0.14, 2));
            const cassiniGap = 1 - 0.72 * Math.exp(-Math.pow((ringR - 1.56) / 0.045, 2));
            const outerBand = Math.exp(-Math.pow((ringR - 1.76) / 0.24, 2)) * 0.62;

            const spiral = 0.6 + 0.4 * Math.sin(flowAngle * 2 + ringR * 8.0);
            const fineGrooves =
              0.62 + 0.38 * Math.sin(ringR * 34 - t * 0.5 + Math.sin(flowAngle * 3) * 1.1);

            // Subtle planetary shadow cast onto the far-right / back side of the rings
            const shadowFade = isFrontRing ? 1.0 : 0.58;
            const leftBoost = 0.88 + 0.2 * Math.cos(ringPhi + 2.4);

            const baseRing =
              (mainBand * (0.78 + 0.22 * spiral) + outerBand * fineGrooves) *
              cassiniGap *
              shadowFade *
              leftBoost;

            // Orbiting micro-sparkle beads along the ring grooves
            let beadGlow = 0;
            for (let b = 0; b < beadAngles.length; b++) {
              const dr = ringR - beadRadii[b];
              let dPhi = ringPhi - beadAngles[b];
              dPhi = Math.atan2(Math.sin(dPhi), Math.cos(dPhi));
              if (Math.abs(dr) < 0.08 && Math.abs(dPhi) < 0.16) {
                const g = Math.exp(-(dr * dr) / 0.0018 - (dPhi * dPhi) / 0.006);
                if (g > beadGlow) beadGlow = g;
              }
            }

            ringLum = Math.min(1, baseRing * 0.92 + beadGlow * 0.6);
            ringMask = Math.min(1, mainBand * 1.2 + outerBand * 0.75);
          }

          // --- 4. COMPOSITE 3D DEPTH (SKY -> BACK RING -> PLANET CRESCENT -> FRONT RING) ---
          let lum = Math.max(skyLum, atmoLum);
          let inSolidCore = false;

          if (!isFrontRing) {
            lum = Math.max(lum, ringLum * 0.9);
          }

          // Giant cropped Halcyon planet with dramatic crescent lighting & rotating dithered clouds
          if (rn <= 1.0) {
            inSolidCore = true;
            const nxS = dx * invOrbR;
            const nyS = dy * invOrbR;
            const nzS = Math.sqrt(Math.max(0, 1 - rn * rn));

            // 3D spherical coordinates rotating slowly
            const lon = Math.atan2(nxS, nzS) - t * 0.048;
            const lat = Math.asin(Math.max(-1, Math.min(1, nyS)));
            const clouds = planetCloudField(lon, lat, t);

            // Sharp crescent terminator (inspired by reference crescent planet)
            const rawNdotL = nxS * lightX + nyS * lightY + nzS * lightZ;
            // Shift terminator slightly back so it forms a dramatic, razor-clean crescent
            const crescentTerm = Math.max(0, (rawNdotL - 0.12) / 0.88);
            const crescentShading = Math.pow(crescentTerm, 1.35);

            // High-contrast cloud wisps breaking softly across the terminator
            const cloudMod = 0.28 + 0.92 * Math.pow(clouds, 1.25);

            // Crisp atmospheric limb brightening right along the planet's sunlit curve
            const fresnel = Math.pow(1 - nzS, 2.6);
            const limbSun = Math.max(0, (rawNdotL + 0.18) / 1.18);
            const limbGlow = fresnel * Math.pow(limbSun, 1.1) * 1.15;

            // Delicate hairline horizon rim along the entire upper curve
            const rimLine =
              Math.exp(-Math.pow((rn - 0.992) / 0.014, 2)) *
              (0.22 + 0.78 * Math.pow(limbSun, 0.8));

            lum = Math.min(1, crescentShading * cloudMod + limbGlow + rimLine * 0.55);
          }

          // Front Halcyon ring sweeps across the visible face of the planet (with crisp dark knockout gap)
          if (isFrontRing && ringR > 1.06) {
            // Subtle dark shadow / knockout along the inner & outer edges of the main ring band
            const innerKnock =
              inSolidCore && ringR > 1.1 && ringR < 1.25
                ? Math.exp(-Math.pow((ringR - 1.19) / 0.042, 2))
                : 0;
            if (innerKnock > 0.25 && ringLum < 0.28) {
              lum *= 1 - innerKnock * 0.88;
            }
            if (ringMask > 0.16 || ringLum > 0.12) {
              if (inSolidCore) {
                lum = Math.max(lum * (1 - Math.min(1, ringMask * 1.4)), ringLum);
                if (ringLum > 0.12) inSolidCore = false;
              } else {
                lum = Math.max(lum, ringLum);
              }
            }
          }

          // --- 5. BAYER 8x8 ORDERED DITHERING INTO COOL STARLIGHT PALETTE ---
          const clamped = Math.max(0, Math.min(0.999, lum));
          const scaled = clamped * maxStop;
          const lo = Math.floor(scaled);
          const frac = scaled - lo;
          const idx = lo + (frac > bayer ? 1 : 0);
          const col = palette[idx];

          if (inSolidCore && idx === 0) {
            // Solid dark night-side hemisphere occludes background stars cleanly
            data[pIdx] = coreR;
            data[pIdx + 1] = coreG;
            data[pIdx + 2] = coreB;
            data[pIdx + 3] = isLight ? 210 : 242;
          } else {
            data[pIdx] = col[0];
            data[pIdx + 1] = col[1];
            data[pIdx + 2] = col[2];
            data[pIdx + 3] = col[3];
          }
        }
      }

      bctx.putImageData(imgData, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.save();
      ctx.globalAlpha = motionAlpha;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(buffer, 0, 0, gw, gh, 0, 0, gw * PIXEL, gh * PIXEL);
      ctx.restore();

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const mo = new MutationObserver(() => {
      bakeStarfield(document.documentElement.dataset.theme === "light");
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
      buffer.width = 0;
      buffer.height = 0;
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [enableAnimations, highDpiCanvas]);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
