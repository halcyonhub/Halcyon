/**
 * Shared Bayer 8x8 Rising Ringed Planet & Wordmark Canvas Engine.
 * Used by both Halcyon v1 (DownloadHorizonFooter) and v2 (DownloadFinale) so
 * there is one single optimized, zero-allocation pixel renderer with
 * IntersectionObserver deferral and synchronous View-Transition theme repainting.
 */

const BAYER8 = new Uint8Array([
  0, 32, 8, 40, 2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44, 4, 36, 14, 46, 6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
]);

const IS_LITTLE_ENDIAN =
  new Uint8Array(new Uint32Array([0x0a0b0c0d]).buffer)[0] === 0x0d;

function packRgba(r: number, g: number, b: number, a: number): number {
  return IS_LITTLE_ENDIAN
    ? (((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0
    : (((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | (a & 255)) >>> 0;
}

const TRIG_LUT_SIZE = 2048;
const TRIG_LUT_MASK = TRIG_LUT_SIZE - 1;
const RAD_TO_TRIG = TRIG_LUT_SIZE / (Math.PI * 2);
const PLANET_SIN = new Float32Array(TRIG_LUT_SIZE);
for (let i = 0; i < TRIG_LUT_SIZE; i++) {
  PLANET_SIN[i] = Math.sin((i / TRIG_LUT_SIZE) * Math.PI * 2);
}
const pSin = (rad: number) => PLANET_SIN[((rad * RAD_TO_TRIG) | 0) & TRIG_LUT_MASK];
const pCos = (rad: number) =>
  PLANET_SIN[(((rad * RAD_TO_TRIG) | 0) + (TRIG_LUT_SIZE >> 2)) & TRIG_LUT_MASK];

const PALETTES = {
  hd: {
    // Bold 6-stop graphic Bayer palette: crisp tactile halftone crosshatching from obsidian-indigo to luminous pearl-ice
    dark: new Uint32Array([
      0,
      packRgba(24, 34, 62, 232),
      packRgba(56, 78, 124, 244),
      packRgba(106, 134, 182, 252),
      packRgba(170, 194, 228, 255),
      packRgba(234, 243, 255, 255),
    ]),
    darkSolid: packRgba(7, 9, 14, 255),
    // Matching 6-stop astronomical ink engraving palette for Light mode
    light: new Uint32Array([
      0,
      packRgba(202, 214, 235, 218),
      packRgba(148, 168, 206, 236),
      packRgba(94, 118, 168, 248),
      packRgba(48, 70, 120, 255),
      packRgba(18, 30, 62, 255),
    ]),
    lightSolid: packRgba(236, 240, 247, 248),
  },
  classic: {
    dark: new Uint32Array([
      packRgba(9, 11, 16, 0),
      packRgba(52, 68, 108, 206),
      packRgba(96, 128, 188, 232),
      packRgba(164, 196, 236, 248),
      packRgba(232, 243, 255, 255),
    ]),
    darkSolid: packRgba(7, 8, 12, 250),
    light: new Uint32Array([
      packRgba(245, 247, 251, 0),
      packRgba(196, 208, 228, 175),
      packRgba(138, 156, 192, 212),
      packRgba(78, 102, 152, 238),
      packRgba(28, 44, 82, 255),
    ]),
    lightSolid: packRgba(235, 239, 246, 245),
  },
} as const;

export interface BayerCanvasHandle {
  repaint: (isLight: boolean) => void;
  dispose: () => void;
}

export function mountBayerPlanetCanvas(
  canvas: HTMLCanvasElement,
  mode: "hd" | "classic"
): BayerCanvasHandle | null {
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return null;

  const isHd = mode === "hd";
  const pal = PALETTES[mode];
  let activePalette = document.documentElement.dataset.theme === "light" ? pal.light : pal.dark;
  let activeSolid = document.documentElement.dataset.theme === "light" ? pal.lightSolid : pal.darkSolid;

  let gw = 0;
  let gh = 0;
  let imgData: ImageData | null = null;
  let data32: Uint32Array | null = null;
  let inView = false;
  let rafId = 0;
  let lastDraw = 0;
  let resizeTimer = 0;
  let lastWidth = 0;
  let lastHeight = 0;
  let disposed = false;

  let cellIdx = new Int32Array(0);
  let cellFlags = new Uint8Array(0);
  let cellAtmo = new Float32Array(0);
  let cellLon = new Float32Array(0);
  let cellLat = new Float32Array(0);
  let cellNx = new Float32Array(0);
  let cellNy = new Float32Array(0);
  let cellNz = new Float32Array(0);
  let cellRingShadow = new Float32Array(0);
  let cellCrescent = new Float32Array(0);
  let cellRimFresnel = new Float32Array(0);
  let cellRingMain = new Float32Array(0);
  let cellRingOuter = new Float32Array(0);
  let cellRingMask = new Float32Array(0);
  let cellRingR = new Float32Array(0);
  let cellRingPhi = new Float32Array(0);
  let cellRingSpeed = new Float32Array(0);
  let cellBottomFade = new Float32Array(0);
  let cellBayer = new Float32Array(0);

  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  let prefersReducedMotion = mq.matches;

  function rebuildGeometry() {
    const isNarrow = gw < 140;
    const cx = isHd ? gw * 0.49 : gw * 0.5;
    const isHdMobile = isHd && gw < 175;
    const orbR = isHd
      ? isHdMobile
        ? Math.min(gw * 0.36, gh * 0.34)
        : Math.min(gw * 0.275, gh * 0.415)
      : isNarrow
        ? Math.min(gw * 0.192, gh * 0.265)
        : Math.min(gw * 0.255, gh * 0.31);
    // Keep top limb cleanly below "View latest release notes" while front ring sweeps across the lower belly
    const cy = isHd
      ? isHdMobile
        ? gh * 0.94
        : gh * 0.88
      : isNarrow
        ? gh * 0.91
        : gh * 0.87;
    const invOrbR = 1 / Math.max(1, orbR);

    const tiltRad = (-19 * Math.PI) / 180;
    const cosT = Math.cos(tiltRad);
    const sinT = Math.sin(tiltRad);
    const ringFlatten = isHd ? 3.45 : 4.0;

    // Sculptural 3/4 key light: sunlit textured dome bulges inside upper-left while ~42% falls into deep shadow
    const [lx0, ly0, lz0] = isHd ? [-0.66, -0.5, 0.56] : [-0.42, -0.78, 0.46];
    const lLen = Math.hypot(lx0, ly0, lz0);
    const lx = lx0 / lLen;
    const ly = ly0 / lLen;
    const lz = lz0 / lLen;
    const sunAngle = Math.atan2(ly, lx);
    const sunRingX = lx * cosT + ly * sinT;
    const sunRingLen = Math.hypot(sunRingX, lz);
    const sux = sunRingX / sunRingLen;
    const suz = lz / sunRingLen;
    const fadeRows = isNarrow ? Math.max(10, gh * 0.14) : Math.max(18, gh * 0.24);

    const idxL: number[] = [];
    const flgL: number[] = [];
    const atmL: number[] = [];
    const lonL: number[] = [];
    const latL: number[] = [];
    const nxL: number[] = [];
    const nyL: number[] = [];
    const nzL: number[] = [];
    const rshL: number[] = [];
    const creL: number[] = [];
    const rfL: number[] = [];
    const rmL: number[] = [];
    const roL: number[] = [];
    const rmkL: number[] = [];
    const rrL: number[] = [];
    const rphL: number[] = [];
    const rspL: number[] = [];
    const bfL: number[] = [];
    const bayL: number[] = [];

    for (let gy = 0; gy < gh; gy++) {
      const bRow = (gy & 7) << 3;
      const dy = gy - cy;
      let bottomFade = 1;
      if (isHd) {
        const ny = gy / gh;
        // Bake top 24% fade directly into Bayer dither luminance (eliminates CSS mask-image compositor pass)
        if (ny < 0.24) {
          const u = ny / 0.24;
          bottomFade *= u * u * (3 - 2 * u);
        }
        if (ny > 0.84) {
          const u = (ny - 0.84) / 0.16;
          bottomFade *= Math.max(0, 1 - u * u * (3 - 2 * u));
        }
        if (bottomFade <= 0.008) continue;
      } else {
        const ny = gy / gh;
        const uBot = Math.max(0, Math.min(1, (gh - 1 - gy) / fadeRows));
        bottomFade = uBot * uBot * (3 - 2 * uBot);
        if (ny < 0.26) {
          const uTop = ny / 0.26;
          bottomFade *= uTop * uTop * (3 - 2 * uTop);
        }
        if (bottomFade <= 0.005) continue;
      }

      for (let gx = 0; gx < gw; gx++) {
        const pIdx = gy * gw + gx;
        const dx = gx - cx;
        const r = Math.hypot(dx, dy);
        const rn = r * invOrbR;

        const rlx = dx * cosT + dy * sinT;
        const rly = -dx * sinT + dy * cosT;
        const ringY = rly * ringFlatten;
        const ringR = Math.hypot(rlx, ringY) * invOrbR;

        const inSphere = isHd ? rn < 1.0 : rn <= 1.0;
        const inAtmo = isHd ? rn >= 0.98 && rn < 1.16 : rn > 0.985 && rn < 1.38;
        const inRing = isHd
          ? ringR > 1.14 && ringR < 2.24 && (!inSphere || rly >= 0)
          : ringR > 1.12 && ringR < 2.35;
        if (!inSphere && !inAtmo && !inRing) continue;

        let atmoLum = 0;
        if (inAtmo) {
          const sun = isHd
            ? Math.max(0, Math.cos(Math.atan2(dy, dx) - sunAngle) * 0.62 + 0.38)
            : Math.max(0, (dx / Math.max(1, r)) * lx + (dy / Math.max(1, r)) * ly + 0.25);
          atmoLum = isHd
            ? Math.exp(-Math.pow((rn - 1) / 0.052, 2)) * 0.28 * Math.pow(sun, 1.35)
            : (Math.exp(-Math.pow((rn - 1) / 0.042, 2)) * 0.9 +
                Math.exp(-Math.pow((rn - 1) / 0.15, 2)) * 0.34) *
              Math.pow(sun, 0.85);
        }

        let lon = 0;
        let lat = 0;
        let nxS = 0;
        let nyS = 0;
        let nzS = 0;
        let ringShadowBand = 1;
        let crescent = 0;
        let rimFresnel = 0;
        if (inSphere) {
          nxS = dx * invOrbR;
          nyS = dy * invOrbR;
          nzS = Math.sqrt(Math.max(0, 1 - rn * rn));
          const ndl = nxS * lx + nyS * ly + nzS * lz;
          if (isHd) {
            const nxT = rlx * invOrbR;
            const nyT = rly * invOrbR;
            lon = Math.atan2(nxT, nzS);
            lat = Math.asin(Math.max(-1, Math.min(1, nyT)));

            const shadowCenter = orbR * (0.14 + 0.095 * nzS);
            const shadowDist = (rly - shadowCenter) / (orbR * 0.082);
            ringShadowBand =
              rly > 0 && nzS > 0.08
                ? 1 - 0.58 * Math.exp(-(shadowDist * shadowDist)) * Math.min(1, nzS * 2.2)
                : 1.0;

            // Precompute true 3D limb darkening & delicate Fresnel limb terms
            crescent = 0.28 + 0.72 * Math.pow(nzS, 0.38);
            const litRim =
              Math.pow(1 - nzS, 3.5) * Math.pow(Math.max(0, (ndl + 0.25) / 1.25), 1.3) * 0.32;
            const darkEdgeBounce =
              Math.pow(1 - nzS, 3.8) * Math.max(0, 1 - Math.max(0, ndl) * 2.5) * 0.1;
            rimFresnel = litRim + darkEdgeBounce;
          } else {
            lon = Math.atan2(nxS, nzS);
            lat = Math.asin(Math.max(-1, Math.min(1, nyS)));
            crescent = Math.pow(Math.max(0, (ndl - 0.06) / 0.94), 1.3);
            rimFresnel =
              Math.pow(1 - nzS, 2.5) * Math.pow(Math.max(0, (ndl + 0.2) / 1.2), 1.05) * 1.05 +
              Math.exp(-Math.pow((rn - 0.992) / 0.018, 2)) * 0.42;
          }
        }

        let ringMain = 0;
        let ringOuter = 0;
        let ringMask = 0;
        let ringPhi = 0;
        let ringSpeed = 0;
        const isFront = rly >= 0;
        if (inRing) {
          if (isHd) {
            const innerC = Math.exp(-Math.pow((ringR - 1.22) / 0.06, 2)) * 0.22;
            const mainBand = Math.exp(-Math.pow((ringR - 1.45) / 0.125, 2));
            const cassini = 1 - 0.96 * Math.exp(-Math.pow((ringR - 1.66) / 0.036, 2));
            const encke = 1 - 0.62 * Math.exp(-Math.pow((ringR - 2.0) / 0.015, 2));
            const outer = Math.exp(-Math.pow((ringR - 1.89) / 0.165, 2)) * 0.72 * encke;
            const sinPhi = ringY / Math.max(1, Math.hypot(rlx, ringY));
            const sideGain = 0.76 + 0.22 * sinPhi;
            const px = rlx * invOrbR;
            const pz = ringY * invOrbR;
            const along = -(px * sux + pz * suz);
            let shadowZone = 1.0;
            if (along > 0) {
              const perp = Math.abs(px * suz - pz * sux);
              const pen = Math.min(1, Math.max(0, (perp - 0.78) / 0.28));
              const umbraFade = pen * pen * (3 - 2 * pen);
              const entry = Math.min(1, along / 0.26);
              shadowZone = 1 - 0.62 * (1 - umbraFade) * entry;
            }
            ringMain = (mainBand * 0.96 + innerC) * cassini * sideGain * shadowZone;
            ringOuter = outer * cassini * sideGain * shadowZone;
            ringMask = Math.min(
              1,
              (mainBand * 1.32 + outer * 0.92 + innerC * 0.42) * (0.14 + 0.86 * cassini)
            );
            ringSpeed = 0.32 / Math.pow(Math.max(1, ringR), 0.72);
          } else {
            const mainBand = Math.exp(-Math.pow((ringR - 1.48) / 0.16, 2));
            const cassini = 1 - 0.78 * Math.exp(-Math.pow((ringR - 1.7) / 0.05, 2));
            const outer = Math.exp(-Math.pow((ringR - 1.94) / 0.22, 2)) * 0.72;
            const sideGain = isFront ? 0.96 : 0.64;
            ringMain = mainBand * 0.96 * cassini * sideGain;
            ringOuter = outer * cassini * sideGain;
            ringMask = Math.min(1, mainBand * 1.2 + outer * 0.78);
            ringSpeed = 0.34 / Math.pow(Math.max(1, ringR), 0.72);
          }
          ringPhi = Math.atan2(ringY, rlx);
        }

        idxL.push(pIdx);
        flgL.push((inSphere ? 1 : 0) | (inRing ? 2 : 0) | (isFront ? 4 : 0));
        atmL.push(atmoLum);
        lonL.push(lon);
        latL.push(lat);
        nxL.push(nxS);
        nyL.push(nyS);
        nzL.push(nzS);
        rshL.push(ringShadowBand);
        creL.push(crescent);
        rfL.push(rimFresnel);
        rmL.push(ringMain);
        roL.push(ringOuter);
        rmkL.push(ringMask);
        rrL.push(ringR * (isHd ? 38 : 28));
        rphL.push(ringPhi);
        rspL.push(ringSpeed);
        bfL.push(bottomFade);
        bayL.push((BAYER8[bRow + (gx & 7)] + 0.5) / 64);
      }
    }

    cellIdx = Int32Array.from(idxL);
    cellFlags = Uint8Array.from(flgL);
    cellAtmo = Float32Array.from(atmL);
    cellLon = Float32Array.from(lonL);
    cellLat = Float32Array.from(latL);
    cellNx = Float32Array.from(nxL);
    cellNy = Float32Array.from(nyL);
    cellNz = Float32Array.from(nzL);
    cellRingShadow = Float32Array.from(rshL);
    cellCrescent = Float32Array.from(creL);
    cellRimFresnel = Float32Array.from(rfL);
    cellRingMain = Float32Array.from(rmL);
    cellRingOuter = Float32Array.from(roL);
    cellRingMask = Float32Array.from(rmkL);
    cellRingR = Float32Array.from(rrL);
    cellRingPhi = Float32Array.from(rphL);
    cellRingSpeed = Float32Array.from(rspL);
    cellBottomFade = Float32Array.from(bfL);
    cellBayer = Float32Array.from(bayL);
  }

  const tickHorizon = (ts: number) => {
    drawHorizon(ts, false);
  };

  function drawHorizon(now: number, forceOnce = false) {
    if (!imgData || !data32 || !ctx || disposed) return;
    if (!forceOnce && (!inView || document.hidden || prefersReducedMotion)) {
      rafId = 0;
      return;
    }
    const minInterval = isHd ? 50 : 33;
    if (!forceOnce && now - lastDraw < minInterval) {
      rafId = requestAnimationFrame(tickHorizon);
      return;
    }
    lastDraw = now;

    const t = prefersReducedMotion ? 2.4 : now * 0.001;
    const tCloud = t * (isHd ? 0.042 : 0.045);
    const tRing = t * (isHd ? 0.34 : 0.36);
    const palette = activePalette;
    const solidFill = activeSolid;
    const maxStop = palette.length - 1;
    const n = cellIdx.length;

    const hdCosT = Math.cos((-19 * Math.PI) / 180);
    const hdSinT = Math.sin((-19 * Math.PI) / 180);
    const hdLLen = Math.hypot(-0.66, -0.5, 0.56);
    const hdLx = -0.66 / hdLLen;
    const hdLy = -0.5 / hdLLen;
    const hdLz = 0.56 / hdLLen;
    const tDriftA = t * 0.055;
    const tDriftB = t * 0.04;
    const tGrain = t * 0.09;
    // Balanced 3-octave planetary cloud/surface texture: organic swirls & fine grain without breaking the 3D light dome
    const sampleHdTex = (lon: number, lat: number) => {
      const u = lon + pSin(lat * 4.2 + lon * 2.1 + tDriftA) * 0.42;
      const v = lat + pCos(lon * 3.1 - lat * 2.6 - tDriftB) * 0.32;
      const n1 = pSin(u * 3.4 + v * 2.2) * pCos(v * 4.8 - u * 1.9);
      const n2 = pSin(u * 7.2 - v * 5.6 + 1.3) * pCos(u * 4.1 + v * 8.4);
      const n3 = pSin(u * 13.5 + v * 11.2 - tGrain) * 0.5 + 0.5;
      const raw = 0.52 + 0.28 * n1 + 0.17 * n2 + 0.14 * (n3 - 0.5);
      return raw < 0 ? 0 : raw > 1 ? 1 : raw;
    };

    data32.fill(0);

    for (let i = 0; i < n; i++) {
      const flags = cellFlags[i];
      const inSphere = (flags & 1) !== 0;
      const inRing = (flags & 2) !== 0;
      const isFront = (flags & 4) !== 0;
      const bayer = cellBayer[i];

      let lum = cellAtmo[i];
      let solidDark = false;

      if (isHd) {
        if (inSphere) {
          const lon = cellLon[i] - tCloud * 0.72;
          const lat = cellLat[i];
          const nxS = cellNx[i];
          const nyS = cellNy[i];
          const nzS = cellNz[i];

          // Subtle atmospheric relief + cohesive marbled cloud texture (sweet spot: 0.54..1.08)
          const tex = sampleHdTex(lon, lat);
          const bxT = (sampleHdTex(lon + 0.05, lat) - tex) * 0.24;
          const byT = (sampleHdTex(lon, lat + 0.05) - tex) * 0.24;
          const bnx = nxS + (bxT * hdCosT - byT * hdSinT) * nzS;
          const bny = nyS + (bxT * hdSinT + byT * hdCosT) * nzS;
          const bInv = 1 / Math.hypot(bnx, bny, nzS);
          const ndl = (bnx * hdLx + bny * hdLy + nzS * hdLz) * bInv;

          const lit = ndl > -0.06 ? (ndl + 0.06) / 1.06 : 0;
          const diffuse = lit * Math.pow(lit, 0.32) * cellCrescent[i];
          const raw = diffuse * (0.54 + 0.54 * tex) * cellRingShadow[i] + cellRimFresnel[i];
          const sphereLum = raw <= 0.88 ? raw : 0.88 + 0.12 * (1 - Math.exp(-(raw - 0.88) * 3.5));
          if (sphereLum > lum) lum = sphereLum;
          solidDark = true;
        }
        if (inRing) {
          const arcPhi = cellRingPhi[i] - t * cellRingSpeed[i];
          const grooves = 0.72 + 0.28 * pSin(cellRingR[i] * 0.9 - tRing + pSin(arcPhi * 3) * 1.4);
          const clump =
            0.86 +
            0.09 * pSin(arcPhi * 3.0 + cellRingR[i] * 0.12) +
            0.05 * pCos(arcPhi * 7.0 - t * 0.25);
          const ringLum = Math.min(0.96, (cellRingMain[i] + cellRingOuter[i] * grooves) * clump);
          if (isFront && inSphere) {
            lum = lum * (1 - cellRingMask[i] * 0.96) + ringLum;
          } else if (ringLum > lum) {
            lum = ringLum;
          }
        }
        const bf = cellBottomFade[i];
        lum *= bf;
        if (bf < 1 && solidDark && bf <= bayer) solidDark = false;
        const clamped = lum <= 0 ? 0 : lum > 0.999 ? 0.999 : lum;
        const scaled = clamped * maxStop;
        const low = scaled | 0;
        const idx = low + (scaled - low > bayer ? 1 : 0);
        data32[cellIdx[i]] = idx === 0 ? (solidDark ? solidFill : 0) : palette[Math.min(maxStop, idx)];
      } else {
        let ringLum = 0;
        if (inRing) {
          const flow = cellRingPhi[i] - t * cellRingSpeed[i];
          const grooves = 0.68 + 0.32 * pSin(cellRingR[i] - tRing + pSin(flow * 3));
          ringLum = Math.min(1, cellRingMain[i] + cellRingOuter[i] * grooves);
        }
        if (!isFront && inRing && ringLum * 0.95 > lum) lum = ringLum * 0.95;
        if (inSphere) {
          solidDark = true;
          const lon = cellLon[i] - tCloud;
          const lat = cellLat[i];
          const u = lon + pSin(lat * 4.2 + lon * 2.1 + t * 0.08) * 0.45;
          const v = lat + pCos(lon * 3.1 - lat * 2.6 - t * 0.06) * 0.35;
          const n1 = pSin(u * 3.4 + v * 2.2) * pCos(v * 4.8 - u * 1.9);
          const n2 = pSin(u * 7.2 - v * 5.6 + 1.3) * pCos(u * 4.1 + v * 8.4);
          const n3 = pSin(u * 13.5 + v * 11.2 - t * 0.12) * 0.5 + 0.5;
          const rawC = 0.52 + 0.32 * n1 + 0.18 * n2 + 0.14 * (n3 - 0.5);
          const c = rawC < 0 ? 0 : rawC > 1 ? 1 : rawC;
          lum = Math.min(1, cellCrescent[i] * (0.24 + 0.88 * c) + cellRimFresnel[i]);
        }
        if (isFront && inRing && (cellRingMask[i] > 0.14 || ringLum > 0.1)) {
          if (solidDark) {
            lum = Math.max(lum * (1 - Math.min(1, cellRingMask[i] * 1.4)), ringLum);
            if (ringLum > 0.1) solidDark = false;
          } else if (ringLum > lum) {
            lum = ringLum;
          }
        }
        const bf = cellBottomFade[i];
        lum *= bf;
        if (bf < 1 && solidDark && bf <= bayer) solidDark = false;
        const scaled = (lum <= 0 ? 0 : lum > 0.999 ? 0.999 : lum) * maxStop;
        const lo = scaled | 0;
        const idx = lo + (scaled - lo > bayer ? 1 : 0);
        data32[cellIdx[i]] = solidDark && idx === 0 ? solidFill : palette[idx];
      }
    }

    ctx.putImageData(imgData, 0, 0);

    if (!forceOnce && inView && !document.hidden && !prefersReducedMotion) {
      rafId = requestAnimationFrame(tickHorizon);
    } else {
      rafId = 0;
    }
  }

  function resizeHorizon() {
    if (disposed) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    if (w < 10 || h < 10) return;
    const cell = isHd ? (w < 640 ? 3 : 4) : 4;
    gw = Math.max(32, Math.ceil(w / cell));
    gh = Math.max(32, Math.ceil(h / cell));
    canvas.width = gw;
    canvas.height = gh;
    imgData = ctx!.createImageData(gw, gh);
    data32 = new Uint32Array(imgData.data.buffer);
    rebuildGeometry();
    drawHorizon(performance.now(), true);
  }

  function maybeStart() {
    if (gw > 0 && inView && !document.hidden && !prefersReducedMotion && !disposed) {
      if (!rafId) rafId = requestAnimationFrame(tickHorizon);
    } else if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  const repaint = (isLight: boolean) => {
    activePalette = isLight ? pal.light : pal.dark;
    activeSolid = isLight ? pal.lightSolid : pal.darkSolid;
    if (gw > 0 && !disposed) drawHorizon(performance.now(), true);
  };

  const themeObserver = new MutationObserver(() => {
    repaint(document.documentElement.dataset.theme === "light");
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });

  const io =
    typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(
          (entries) => {
            inView = Boolean(entries[0]?.isIntersecting);
            if (inView) {
              if (gw === 0) resizeHorizon();
              maybeStart();
            } else if (rafId) {
              cancelAnimationFrame(rafId);
              rafId = 0;
            }
          },
          { rootMargin: "120px 0px" }
        )
      : null;

  if (io) {
    io.observe(canvas);
  } else {
    inView = true;
    resizeHorizon();
    maybeStart();
  }

  const onResize = () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      if (disposed || gw === 0) return;
      const r = canvas.getBoundingClientRect();
      if (Math.abs(r.width - lastWidth) < 2 && Math.abs(r.height - lastHeight) < 2) return;
      lastWidth = r.width;
      lastHeight = r.height;
      resizeHorizon();
    }, 140);
  };

  const onMotion = (e: MediaQueryListEvent) => {
    prefersReducedMotion = e.matches;
    if (prefersReducedMotion) {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (gw > 0) drawHorizon(performance.now(), true);
    } else {
      maybeStart();
    }
  };

  window.addEventListener("resize", onResize, { passive: true });
  document.addEventListener("visibilitychange", maybeStart);
  mq.addEventListener?.("change", onMotion);

  return {
    repaint,
    dispose() {
      disposed = true;
      window.clearTimeout(resizeTimer);
      if (rafId) cancelAnimationFrame(rafId);
      io?.disconnect();
      themeObserver.disconnect();
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", maybeStart);
      mq.removeEventListener?.("change", onMotion);
    },
  };
}

export function mountBayerWordmarkCanvas(
  canvas: HTMLCanvasElement,
  mode: "peek" | "centered"
): BayerCanvasHandle {
  let off: HTMLCanvasElement | null = null;
  let disposed = false;
  let armed = false;
  let lastLight: boolean | null = null;
  let lastW = 0;
  let lastH = 0;
  let resizeTimer = 0;

  function renderWordmark(lightOverride?: boolean, force = false) {
    if (disposed) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    if (w < 10 || h < 10) return;

    const isLight =
      typeof lightOverride === "boolean"
        ? lightOverride
        : document.documentElement.dataset.theme === "light";
    if (!force && lastLight === isLight && lastW === w && lastH === h) return;
    lastLight = isLight;
    lastW = w;
    lastH = h;

    const gw = Math.max(1, Math.ceil(w / 2));
    const gh = Math.max(1, Math.ceil(h / 2));
    canvas.width = gw;
    canvas.height = gh;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const text = "halcyon";
    if (!off) off = document.createElement("canvas");
    off.width = gw;
    off.height = gh;
    const octx = off.getContext("2d");
    if (!octx) return;

    const refSize = 100;
    const setFont = (sz: number) => {
      octx.font = `700 ${sz}px "Cabinet Grotesk", "Cabinet Fallback", sans-serif`;
      if ("letterSpacing" in octx) {
        (octx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = "-0.035em";
      }
    };

    setFont(refSize);
    const refMetrics = octx.measureText(text);
    const wRatio = Math.max(1, refMetrics.width) / refSize;

    let size: number;
    if (mode === "peek") {
      size = (gw * 0.95) / wRatio;
    } else {
      const refAsc = refMetrics.actualBoundingBoxAscent || refSize * 0.72;
      const refDesc = refMetrics.actualBoundingBoxDescent || refSize * 0.22;
      size = Math.min((gw * 0.98) / wRatio, (gh * 0.9) / ((refAsc + refDesc) / refSize));
    }

    octx.clearRect(0, 0, gw, gh);
    setFont(size);
    const m = octx.measureText(text);
    const ascent = m.actualBoundingBoxAscent || size * 0.72;
    const descent = m.actualBoundingBoxDescent || size * 0.22;
    const baselineY =
      mode === "peek"
        ? Math.round(gh * 0.06 + ascent)
        : (gh - (ascent + descent)) * 0.56 + ascent;

    octx.textAlign = "center";
    octx.textBaseline = "alphabetic";
    octx.fillStyle = "#eef4fb";
    octx.fillText(text, gw / 2, baselineY);

    const src = octx.getImageData(0, 0, gw, gh).data;
    const out = ctx.createImageData(gw, gh);
    const dst32 = new Uint32Array(out.data.buffer);
    const inv255 = 1 / 255;

    for (let gy = 0; gy < gh; gy++) {
      const ny = gy / gh;
      const grad =
        mode === "peek"
          ? Math.max(0.24, 1.04 - ny * 0.62)
          : Math.max(0.28, 1.06 - ny * 0.64);
      const bRow = (gy & 7) << 3;
      const t1 = ny / 0.45;
      const t2 = (ny - 0.45) / 0.55;
      const r = isLight
        ? Math.round(ny < 0.45 ? 20 + 29 * t1 : 49 + 59 * t2)
        : Math.round(ny < 0.45 ? 232 - 68 * t1 : 164 - 68 * t2);
      const g = isLight
        ? Math.round(ny < 0.45 ? 33 + 40 * t1 : 73 + 58 * t2)
        : Math.round(ny < 0.45 ? 243 - 47 * t1 : 196 - 68 * t2);
      const b = isLight
        ? Math.round(ny < 0.45 ? 61 + 61 * t1 : 122 + 54 * t2)
        : Math.round(ny < 0.45 ? 255 - 19 * t1 : 236 - 48 * t2);
      const alphaScale = isLight ? 160 : 184;
      const rowPixel = packRgba(r, g, b, Math.round(alphaScale * Math.min(1, grad)));
      const rowOff = gy * gw;
      for (let gx = 0; gx < gw; gx++) {
        const pIdx = rowOff + gx;
        const a = src[(pIdx << 2) + 3] * inv255;
        if (a < 0.08) continue;
        if (a * grad > (BAYER8[bRow + (gx & 7)] + 0.5) / 64) {
          dst32[pIdx] = rowPixel;
        }
      }
    }
    ctx.putImageData(out, 0, 0);
  }

  const repaint = (light: boolean) => {
    if (armed && !disposed) renderWordmark(light, true);
  };

  const themeObserver = new MutationObserver(() => {
    repaint(document.documentElement.dataset.theme === "light");
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });

  const io =
    typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(
          (entries) => {
            if (entries.some((e) => e.isIntersecting)) {
              armed = true;
              renderWordmark(undefined, true);
              io?.disconnect();
            }
          },
          { rootMargin: "600px 0px" }
        )
      : null;

  if (io) {
    io.observe(canvas);
  } else {
    armed = true;
    renderWordmark(undefined, true);
  }

  const onResize = () => {
    if (!armed) return;
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => renderWordmark(undefined, true), 90);
  };
  const onFontsLoaded = () => {
    if (armed && !disposed) renderWordmark(undefined, true);
  };

  window.addEventListener("resize", onResize, { passive: true });
  document.fonts?.ready?.then(onFontsLoaded);
  document.fonts?.addEventListener?.("loadingdone", onFontsLoaded);

  return {
    repaint,
    dispose() {
      disposed = true;
      io?.disconnect();
      themeObserver.disconnect();
      window.clearTimeout(resizeTimer);
      window.removeEventListener("resize", onResize);
      document.fonts?.removeEventListener?.("loadingdone", onFontsLoaded);
    },
  };
}
