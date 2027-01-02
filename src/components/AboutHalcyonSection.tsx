import { useEffect, useRef, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import NumberFlow, { NumberFlowGroup } from "@number-flow/react";
import { motion } from "motion/react";
import { halcyonToast } from "../lib/halcyonToast";
import {
  Activity,
  AlertCircle,
  ArrowDownCircle,
  ArrowUpRight,
  Check,
  Copy,
  GitBranch,
  Globe,
  Package,
  ShieldCheck,
  type IconComponent,
} from "./icons";
import { openExternalUrl } from "./AccountConnectPrimitives";
import { DitherTexture } from "./DitherTexture";
import { HalcyonLogo } from "./HalcyonLogo";
import { gentleEase } from "../lib/motion";
import { useVisualPrefs } from "../lib/preferences";
import { isTauriEnv, type EnvironmentScan } from "../lib/tauri";
import { GAMES, GAME_LIST, cn, type GameId } from "../lib/utils";

const FALLBACK_APP_VERSION = "0.7.12";
const RELEASES_URL = "https://github.com/halcyonhub/Halcyon/releases";
const LICENSE_URL = "https://github.com/halcyonhub/Halcyon/blob/main/LICENSE";
const THIRD_PARTY_NOTICES_URL =
  "https://github.com/halcyonhub/Halcyon/blob/main/THIRD_PARTY_NOTICES.md";

interface ResourceLinkItem {
  id: string;
  title: string;
  caption: string;
  url: string;
  icon: IconComponent;
}

const RESOURCE_LINKS: readonly ResourceLinkItem[] = [
  {
    id: "website",
    title: "Official Website",
    caption: "Overview, showcase & downloads",
    url: "https://halcyonhub.github.io/",
    icon: Globe,
  },
  {
    id: "github",
    title: "GitHub Repository",
    caption: "Source code, stars & roadmap",
    url: "https://github.com/halcyonhub/Halcyon",
    icon: GitBranch,
  },
  {
    id: "releases",
    title: "Releases & Changelog",
    caption: "Version history & Windows installers",
    url: RELEASES_URL,
    icon: Package,
  },
  {
    id: "performance",
    title: "Performance Study",
    caption: "Memory, startup & footprint benchmarks",
    url: "https://github.com/halcyonhub/Halcyon/blob/main/docs/PERFORMANCE.md",
    icon: Activity,
  },
  {
    id: "issues",
    title: "Report an Issue",
    caption: "Bug reports & feature requests",
    url: "https://github.com/halcyonhub/Halcyon/issues",
    icon: AlertCircle,
  },
];

interface EngineCreditItem {
  gameId: GameId;
  name: string;
  gameTag: string;
  url?: string;
  badge?: string;
}

const ENGINE_CREDITS: readonly EngineCreditItem[] = [
  {
    gameId: "GenshinImpact",
    name: "BetterGI",
    gameTag: "Genshin Impact",
    url: "https://github.com/babalae/better-genshin-impact",
  },
  {
    gameId: "StarRail",
    name: "March7thAssistant",
    gameTag: "Honkai: Star Rail",
    url: "https://github.com/moesnow/March7thAssistant",
  },
  {
    gameId: "ZenlessZoneZero",
    name: "OneDragon",
    gameTag: "Zenless Zone Zero",
    url: "https://github.com/OneDragon-Anything/ZenlessZoneZero-OneDragon",
  },
  {
    gameId: "Endfield",
    name: "MaaEnd",
    gameTag: "Arknights: Endfield",
    url: "https://github.com/MaaAssistantArknights/MaaEnd",
  },
  {
    gameId: "Arknights",
    name: "MAA",
    gameTag: "Arknights",
    url: "https://github.com/MaaAssistantArknights/MaaAssistantArknights",
  },
  {
    gameId: "Nikke",
    name: "NIKKEAutoScript",
    gameTag: "NIKKE",
    url: "https://github.com/megumiss/NIKKEAutoScript",
  },
  {
    gameId: "FateGrandOrder",
    name: "MaaFgo",
    gameTag: "Fate/Grand Order",
    url: "https://github.com/xlxyvergil/MaaFgo",
    badge: "Alpha",
  },
];

const LAUNCHER_CREDITS: readonly EngineCreditItem[] = [
  {
    gameId: "WutheringWaves",
    name: "Native Launcher & Profile",
    gameTag: "Wuthering Waves · Kuro CDN",
  },
  {
    gameId: "Morimens",
    name: "Steam Launcher & Profile",
    gameTag: "Morimens · Steam",
  },
  {
    gameId: "SilverPalace",
    name: "Official Launcher & News",
    gameTag: "Silver Palace · Elementa",
  },
];

const TELEMETRY_METRICS = [
  {
    id: "worlds",
    value: GAME_LIST.length,
    label: "Supported Worlds",
    detail: "Unified launch & live profiles",
  },
  {
    id: "engines",
    value: ENGINE_CREDITS.length,
    label: "Automation Engines",
    detail: "Open-source daily runners",
  },
  {
    id: "updaters",
    value: 3,
    label: "Direct CDN Updaters",
    detail: "Sophon · Kuro · Gryphline",
  },
  {
    id: "prereqs",
    value: 0,
    label: "External Prerequisites",
    detail: "Self-contained desktop app",
  },
] as const;

export interface AboutHalcyonSectionProps {
  scan: EnvironmentScan | null;
  halcyonUpdateAvailable?: string | null;
  onOpenUpdates: () => void;
}

// 4x4 Bayer ordered dithering matrix (0..15) for crisp Halcyon pixel-art shading
const BAYER4_FLAT: readonly number[] = [
   0,  8,  2, 10,
  12,  4, 14,  6,
   3, 11,  1,  9,
  15,  7, 13,  5,
];

// Blue-slate planet palette: deep midnight slate -> twilight steel -> icy starlight (#bad6f5 -> #eef4fb)
const DARK_PLANET_PALETTE: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 0, 0, 0],
  [28, 36, 54, 198],
  [64, 80, 108, 224],
  [126, 152, 184, 240],
  [186, 214, 245, 250],
  [238, 244, 251, 255],
];

// Blue-slate ring palette: cool mineral silver-blue echoing Halcyon's midnight slate accents
const DARK_RING_PALETTE: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 0, 0, 0],
  [34, 44, 66, 178],
  [80, 100, 130, 214],
  [143, 178, 214, 234],
  [190, 220, 248, 248],
  [230, 244, 255, 255],
];

// Light theme ink-engraving palettes
const LIGHT_PLANET_PALETTE: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 0, 0, 0],
  [176, 169, 160, 92],
  [132, 126, 128, 152],
  [88, 84, 94, 198],
  [56, 54, 66, 228],
  [36, 34, 44, 244],
];

const LIGHT_RING_PALETTE: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 0, 0, 0],
  [172, 162, 148, 86],
  [128, 120, 114, 142],
  [92, 84, 80, 188],
  [64, 58, 56, 220],
  [42, 38, 38, 238],
];

// Packed Uint32Array palettes (little-endian ABGR on x86/ARM) for direct ImageData writes
const IS_LITTLE_ENDIAN =
  new Uint8Array(new Uint32Array([0x01020304]).buffer)[0] === 0x04;

function packRgbaU32(r: number, g: number, b: number, a: number): number {
  return IS_LITTLE_ENDIAN
    ? ((a << 24) | (b << 16) | (g << 8) | r) >>> 0
    : ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
}

function packPaletteU32(
  palette: ReadonlyArray<readonly [number, number, number, number]>
): Uint32Array {
  const out = new Uint32Array(palette.length);
  for (let i = 0; i < palette.length; i++) {
    const [r, g, b, a] = palette[i];
    out[i] = packRgbaU32(r, g, b, a);
  }
  return out;
}

const DARK_PLANET_U32 = packPaletteU32(DARK_PLANET_PALETTE);
const DARK_RING_U32 = packPaletteU32(DARK_RING_PALETTE);
const LIGHT_PLANET_U32 = packPaletteU32(LIGHT_PLANET_PALETTE);
const LIGHT_RING_U32 = packPaletteU32(LIGHT_RING_PALETTE);
// Shadowed midnight-slate planetary core (occludes background stars & back ring cleanly)
const DARK_CORE_U32 = packRgbaU32(16, 20, 30, 238);
const LIGHT_CORE_U32 = packRgbaU32(236, 232, 224, 230);

// 1024-entry trig LUT so per-frame cloud drift and ring shimmer do zero Math.sin/Math.cos calls
const SIN_LUT_SIZE = 1024;
const SIN_LUT_MASK = SIN_LUT_SIZE - 1;
const TWO_PI = Math.PI * 2;
const RAD_TO_LUT = SIN_LUT_SIZE / TWO_PI;
const SIN_LUT = new Float32Array(SIN_LUT_SIZE);
for (let i = 0; i < SIN_LUT_SIZE; i++) {
  SIN_LUT[i] = Math.sin((i * TWO_PI) / SIN_LUT_SIZE);
}

const RING_BEAD_RADII = [1.52, 1.64, 1.73, 1.97, 2.08] as const;
const RING_BEAD_SPEEDS = [0.26, 0.22, 0.19, -0.15, 0.14] as const;
const RING_BEAD_PHASES = [0.5, 2.35, 4.4, 1.45, 3.5] as const;

interface CuratedStarGlyph {
  readonly nx: number;
  readonly ny: number;
  readonly glyph: "·" | "∘" | "+" | "✦";
  readonly size: number;
  readonly alpha: number;
  readonly speed: number;
  readonly phase: number;
  readonly warm: boolean;
}

const CURATED_STAR_GLYPHS: readonly CuratedStarGlyph[] = [
  { nx: 0.87, ny: 0.16, glyph: "✦", size: 11, alpha: 0.84, speed: 1.15, phase: 0.4, warm: true },
  { nx: 0.34, ny: 0.21, glyph: "+", size: 10, alpha: 0.56, speed: 0.9, phase: 1.9, warm: false },
  { nx: 0.45, ny: 0.13, glyph: "·", size: 11, alpha: 0.52, speed: 1.4, phase: 3.1, warm: false },
  { nx: 0.72, ny: 0.11, glyph: "∘", size: 9, alpha: 0.48, speed: 0.85, phase: 2.3, warm: false },
  { nx: 0.93, ny: 0.31, glyph: "·", size: 10, alpha: 0.58, speed: 1.3, phase: 4.5, warm: false },
  { nx: 0.27, ny: 0.44, glyph: "·", size: 10, alpha: 0.44, speed: 1.05, phase: 0.9, warm: false },
  { nx: 0.89, ny: 0.77, glyph: "+", size: 10, alpha: 0.62, speed: 0.95, phase: 5.2, warm: true },
  { nx: 0.81, ny: 0.88, glyph: "·", size: 10, alpha: 0.52, speed: 1.25, phase: 2.7, warm: false },
  { nx: 0.41, ny: 0.84, glyph: "✦", size: 9, alpha: 0.68, speed: 1.0, phase: 1.2, warm: true },
  { nx: 0.54, ny: 0.91, glyph: "∘", size: 8.5, alpha: 0.44, speed: 0.8, phase: 3.8, warm: false },
  { nx: 0.29, ny: 0.73, glyph: "·", size: 10, alpha: 0.46, speed: 1.15, phase: 4.1, warm: false },
  { nx: 0.95, ny: 0.58, glyph: "∘", size: 8.5, alpha: 0.45, speed: 0.9, phase: 1.6, warm: false },
  { nx: 0.57, ny: 0.15, glyph: "·", size: 10, alpha: 0.46, speed: 1.2, phase: 5.5, warm: false },
  { nx: 0.78, ny: 0.25, glyph: "·", size: 10, alpha: 0.52, speed: 1.35, phase: 0.2, warm: false },
  { nx: 0.37, ny: 0.33, glyph: "∘", size: 8, alpha: 0.4, speed: 0.75, phase: 4.8, warm: false },
  { nx: 0.66, ny: 0.86, glyph: "+", size: 9, alpha: 0.46, speed: 1.1, phase: 2.9, warm: false },
];

interface OrbitalDustMote {
  readonly r: number;
  readonly phi0: number;
  readonly speed: number;
  readonly glyph: "·" | "∘" | "+" | "✦";
  readonly size: number;
  readonly warm: boolean;
}

const ORBITAL_DUST_MOTES: readonly OrbitalDustMote[] = [
  { r: 1.34, phi0: 0.35, speed: 0.24, glyph: "·", size: 10, warm: false },
  { r: 1.48, phi0: 1.18, speed: 0.21, glyph: "∘", size: 8, warm: true },
  { r: 1.56, phi0: 2.42, speed: 0.19, glyph: "·", size: 10, warm: false },
  { r: 1.64, phi0: 0.72, speed: 0.18, glyph: "✦", size: 8.5, warm: true },
  { r: 1.72, phi0: 3.65, speed: 0.17, glyph: "+", size: 9, warm: false },
  { r: 1.78, phi0: 5.12, speed: 0.16, glyph: "·", size: 10, warm: false },
  { r: 1.92, phi0: 1.88, speed: 0.145, glyph: "∘", size: 8, warm: false },
  { r: 1.98, phi0: 4.35, speed: 0.14, glyph: "·", size: 10, warm: true },
  { r: 2.06, phi0: 0.15, speed: 0.13, glyph: "+", size: 8.5, warm: true },
  { r: 2.13, phi0: 2.96, speed: 0.12, glyph: "·", size: 10, warm: false },
  { r: 2.18, phi0: 5.58, speed: 0.115, glyph: "✦", size: 8, warm: true },
  { r: 1.41, phi0: 4.82, speed: 0.22, glyph: "·", size: 10, warm: false },
  { r: 1.68, phi0: 2.05, speed: 0.175, glyph: "·", size: 10, warm: true },
  { r: 2.02, phi0: 3.92, speed: 0.135, glyph: "∘", size: 7.5, warm: false },
];

function orbitalHash2(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// Equatorial gas-giant bands + gentle drifting atmospheric wisps via 1024-entry SIN_LUT
function fastCloudBands(lon: number, lat: number, t: number): number {
  const zonalDrift =
    SIN_LUT[((lat * 6.5 + lon * 1.4 + t * 0.08) * RAD_TO_LUT) & SIN_LUT_MASK] * 0.28;
  const u = lon + zonalDrift;
  const v =
    lat +
    SIN_LUT[(((lon * 2.4 - lat * 3.1 - t * 0.05) * RAD_TO_LUT) + 256) & SIN_LUT_MASK] * 0.14;

  const belts =
    0.5 +
    0.34 * SIN_LUT[(v * 11.5 * RAD_TO_LUT) & SIN_LUT_MASK] +
    0.16 * SIN_LUT[(((v * 21.0 + 0.7) * RAD_TO_LUT) + 256) & SIN_LUT_MASK];
  const wisps =
    SIN_LUT[((u * 3.6 + v * 2.8) * RAD_TO_LUT) & SIN_LUT_MASK] *
      SIN_LUT[(((v * 5.4 - u * 2.1) * RAD_TO_LUT) + 256) & SIN_LUT_MASK] *
      0.5 +
    SIN_LUT[((u * 7.8 - v * 6.2 + t * 0.09) * RAD_TO_LUT) & SIN_LUT_MASK] * 0.22;
  const raw = 0.18 + belts * 0.62 + wisps * 0.26;
  return raw < 0 ? 0 : raw > 1 ? 1 : raw;
}

function stampCellU32(
  buf: Uint32Array,
  idx: number,
  stride: number,
  cellSize: number,
  col: number
): void {
  if (cellSize === 2) {
    const r1 = idx + stride;
    buf[idx] = col;
    buf[idx + 1] = col;
    buf[r1] = col;
    buf[r1 + 1] = col;
    return;
  }
  if (cellSize === 4) {
    const r1 = idx + stride;
    const r2 = r1 + stride;
    const r3 = r2 + stride;
    buf[idx] = col;
    buf[idx + 1] = col;
    buf[idx + 2] = col;
    buf[idx + 3] = col;
    buf[r1] = col;
    buf[r1 + 1] = col;
    buf[r1 + 2] = col;
    buf[r1 + 3] = col;
    buf[r2] = col;
    buf[r2 + 1] = col;
    buf[r2 + 2] = col;
    buf[r2 + 3] = col;
    buf[r3] = col;
    buf[r3 + 1] = col;
    buf[r3 + 2] = col;
    buf[r3 + 3] = col;
    return;
  }
  for (let r = 0; r < cellSize; r++) {
    const row = idx + r * stride;
    for (let c = 0; c < cellSize; c++) {
      buf[row + c] = col;
    }
  }
}

/**
 * Signature Halcyon 4x4 Bayer-dithered ringed orbital planet with precomputed
 * 3D geometry LUTs, Uint32Array framebuffer blitting, slow axial cloud drift,
 * and curated ASCII starlight / dust glyphs.
 */
function DitheredOrbitalPlanet() {
  const { lowPerformanceMode, showBrailleArt } = useVisualPrefs();
  if (lowPerformanceMode || !showBrailleArt) return null;
  return <DitheredOrbitalPlanetInner />;
}

function DitheredOrbitalPlanetInner() {
  const { lowPerformanceMode, enableAnimations, highDpiCanvas } = useVisualPrefs();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const reducedMotion =
      lowPerformanceMode ||
      !enableAnimations ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const PIXEL = 2; // Crisp 2x2 CSS-pixel cells for sharp 4x4 Bayer dithering
    const AMBIENT_FRAME_BUDGET_MS = 1000 / 20; // Smooth ~20fps ambient animation budget
    const HOVER_FRAME_BUDGET_MS = 1000 / 30; // Silky ~30fps tracking while cursor illuminates planet
    const HOVER_RADIUS_PX = 82; // Gentle radial cursor illumination radius in logical canvas space
    const HOVER_RADIUS_PX2 = HOVER_RADIUS_PX * HOVER_RADIUS_PX;
    const INV_HOVER_RADIUS_PX2 = 1 / HOVER_RADIUS_PX2;
    const HOVER_FADE_IN_MS = 120;
    const HOVER_FADE_OUT_MS = 260;
    const STATIC_TIME = 2.6;
    const allowHoverGlow = !reducedMotion;

    // Signature tilted Cassini ring plane (-23.5 deg), lower arc in front of lower hemisphere
    const TILT_RAD = (-23.5 * Math.PI) / 180;
    const COS_T = Math.cos(TILT_RAD);
    const SIN_T = Math.sin(TILT_RAD);
    const RING_FLATTEN = 0.285;
    const INV_FLATTEN = 1 / RING_FLATTEN;

    // Directional crescent light from upper-left-front (matching HalcyonLogo)
    const lLen = Math.hypot(-0.58, -0.56, 0.59);
    const lightX = -0.58 / lLen;
    const lightY = -0.56 / lLen;
    const lightZ = 0.59 / lLen;

    let rafId = 0;
    let isInView = true;
    let width = 0;
    let height = 0;
    let lastDpr = 1;
    let bufW = 0;
    let bufH = 0;
    let cellSize = PIXEL;
    let gw = 1;
    let gh = 1;
    let imgData: ImageData | null = null;
    let frameU32: Uint32Array | null = null;
    let bgSnapshot: Uint32Array | null = null;
    let bakedTheme = "";
    let lastFrameTime = 0;

    // Zero-allocation cursor hover illumination state (tracks enclosing hero card)
    let pointerX = -9999;
    let pointerY = -9999;
    let pointerInside = false;
    let hoverStrength = 0;
    let cachedRect: DOMRect | null = null;

    // Precomputed planet screen metrics (in CSS px for crisp HiDPI ASCII glyphs)
    let cxPx = 0;
    let cyPx = 0;
    let orbRPx = 24;

    // Compact Struct-of-Arrays Planet LUT (only non-empty sphere cells)
    let planetCount = 0;
    let pCellIdx = new Int32Array(0);
    let pLon = new Float32Array(0);
    let pLat = new Float32Array(0);
    let pBaseLight = new Float32Array(0);
    let pRim = new Float32Array(0);
    let pBayer = new Float32Array(0);

    // Compact Struct-of-Arrays Ring LUT (only visible, depth-occluded back + front ring cells)
    let ringCount = 0;
    let rCellIdx = new Int32Array(0);
    let rRadius = new Float32Array(0);
    let rPhi = new Float32Array(0);
    let rBaseIntensity = new Float32Array(0);
    let rEclipse = new Float32Array(0);
    let rBayer = new Float32Array(0);

    // Precomputed visible starfield glyph positions (occluded against planet once per resize)
    const starScreenX = new Float32Array(CURATED_STAR_GLYPHS.length);
    const starScreenY = new Float32Array(CURATED_STAR_GLYPHS.length);
    const starVisible = new Uint8Array(CURATED_STAR_GLYPHS.length);

    // Scratch typed buffer for orbiting ring bead angles (zero per-frame allocations)
    const beadAngles = new Float32Array(RING_BEAD_RADII.length);

    const buildGeometryLut = (isLight: boolean) => {
      bakedTheme = isLight ? "light" : "dark";
      if (bufW <= 0 || bufH <= 0 || gw <= 0 || gh <= 0) return;

      const bg = new Uint32Array(bufW * bufH);
      const planetPalU32 = isLight ? LIGHT_PLANET_U32 : DARK_PLANET_U32;
      const maxStop = planetPalU32.length - 1;

      // Grand dramatic planet scale framed cleanly inside the right canvas with feathered left fade
      const orbR = Math.max(18, Math.min(gw * 0.285, gh * 0.44));
      const invOrbR = 1 / orbR;
      const invOrbR2 = invOrbR * invOrbR;
      const cx = gw * 0.64;
      const cy = gh * 0.52;

      const pxScale = cellSize / lastDpr;
      cxPx = cx * pxScale;
      cyPx = cy * pxScale;
      orbRPx = orbR * pxScale;

      // Precompute curated starfield glyph visibility & coordinates once per resize
      const invOrbRPx = 1 / Math.max(1, orbRPx);
      for (let i = 0; i < CURATED_STAR_GLYPHS.length; i++) {
        const st = CURATED_STAR_GLYPHS[i];
        const sx = st.nx * width;
        const sy = st.ny * height;
        starScreenX[i] = Math.round(sx);
        starScreenY[i] = Math.round(sy);
        starVisible[i] =
          Math.hypot(sx - cxPx, sy - cyPx) * invOrbRPx >= 1.08 ? 1 : 0;
      }

      const maxAtmoR = orbR * 1.28;
      const maxAtmoR2 = maxAtmoR * maxAtmoR;
      const RING_MIN_R2 = 1.22 * 1.22;
      const RING_MAX_R2 = 2.26 * 2.26;
      const ringA = 2.26 * orbR;
      const ringB = ringA * RING_FLATTEN;
      const maxExtentX = Math.max(maxAtmoR, Math.hypot(ringA * COS_T, ringB * SIN_T));
      const maxExtentY = Math.max(maxAtmoR, Math.hypot(ringA * SIN_T, ringB * COS_T));

      const minGy = Math.max(0, Math.floor(cy - maxExtentY));
      const maxGy = Math.min(gh, Math.ceil(cy + maxExtentY) + 1);
      const minGx = Math.max(0, Math.floor(cx - maxExtentX));
      const maxGx = Math.min(gw, Math.ceil(cx + maxExtentX) + 1);

      const boxCap = Math.max(1, (maxGx - minGx) * (maxGy - minGy));
      const tmpPCellIdx = new Int32Array(boxCap);
      const tmpPLon = new Float32Array(boxCap);
      const tmpPLat = new Float32Array(boxCap);
      const tmpPBaseLight = new Float32Array(boxCap);
      const tmpPRim = new Float32Array(boxCap);
      const tmpPBayer = new Float32Array(boxCap);

      const tmpRCellIdx = new Int32Array(boxCap);
      const tmpRRadius = new Float32Array(boxCap);
      const tmpRPhi = new Float32Array(boxCap);
      const tmpRBaseIntensity = new Float32Array(boxCap);
      const tmpREclipse = new Float32Array(boxCap);
      const tmpRBayer = new Float32Array(boxCap);

      let pCount = 0;
      let rCount = 0;

      for (let gy = 0; gy < gh; gy++) {
        const ny = gy / Math.max(1, gh);
        const bayerRow = (gy & 3) << 2;
        const waveY = Math.sin(gy * 0.045) * 1.1;
        const pyStride = gy * cellSize * bufW;
        const dy = gy - cy;
        const dy2 = dy * dy;
        const dySinT = dy * SIN_T;
        const dyCosT = dy * COS_T;
        const inBoxY = gy >= minGy && gy < maxGy;

        for (let gx = 0; gx < gw; gx++) {
          const nx = gx / Math.max(1, gw);
          const bayer = (BAYER4_FLAT[bayerRow | (gx & 3)] + 0.5) / 16;
          const cellOffset = pyStride + gx * cellSize;

          // 1. Static cosmic dust veil & distant micro-stars
          const nebula =
            0.5 + 0.5 * Math.sin(gx * 0.04 + waveY) * Math.cos(gy * 0.052 - nx * 1.4);
          const rightWeight = Math.max(0, Math.min(1, (nx - 0.18) * 1.2));
          let skyLum = nebula * 0.042 * rightWeight * (1.05 - ny * 0.25);

          const seed = orbitalHash2(gx * 3 + 7, gy * 3 + 13);
          if (seed > 0.9962 && nx > 0.22) {
            skyLum = Math.max(skyLum, 0.58);
          } else if (seed > 0.9905 && nx > 0.26) {
            skyLum = Math.max(skyLum, 0.22);
          }

          let bgLum = skyLum;

          // 2. Inside tight planet + ring bounding box, precompute 3D intersection & LUT entries
          if (inBoxY && gx >= minGx && gx < maxGx) {
            const dx = gx - cx;
            const dist2 = dx * dx + dy2;

            // Tilted ring-plane coordinates
            const lx = dx * COS_T + dySinT;
            const ly = -dx * SIN_T + dyCosT;
            const ringY = ly * INV_FLATTEN;
            const ringR2 = (lx * lx + ringY * ringY) * invOrbR2;
            const inRing = ringR2 > RING_MIN_R2 && ringR2 < RING_MAX_R2;

            if (dist2 < maxAtmoR2 || inRing) {
              const dist = Math.sqrt(dist2);
              const rn = dist * invOrbR;
              const isFrontRing = ly >= 0;

              // Static sunlit outer atmospheric scatter (baked directly into bgSnapshot!)
              if (rn > 0.99 && rn < 1.28) {
                const nxH = dx / Math.max(1, dist);
                const nyH = dy / Math.max(1, dist);
                const sunAlign = Math.max(0, nxH * lightX + nyH * lightY + 0.28);
                const innerBloom = Math.exp(-Math.pow((rn - 1.0) / 0.055, 2)) * 0.64;
                const outerScatter = Math.exp(-Math.pow((rn - 1.0) / 0.16, 2)) * 0.24;
                const atmoLum = (innerBloom + outerScatter) * Math.pow(sunAlign, 0.9);
                if (atmoLum > bgLum) bgLum = atmoLum;
              }

              // Precompute ring structural intensity, planet eclipse shadow, and depth occlusion
              let ringOpacity = 0;
              let ringR = 0;
              let ringPhi = 0;
              let ringBase = 0;
              let eclipseShadow = 1.0;

              if (inRing) {
                ringR = Math.sqrt(ringR2);
                ringPhi = Math.atan2(ringY, lx);

                const innerCrepe = Math.exp(-Math.pow((ringR - 1.36) / 0.075, 2)) * 0.38;
                const mainBand = Math.exp(-Math.pow((ringR - 1.61) / 0.125, 2)) * 0.94;
                const cassiniGap = 1 - 0.88 * Math.exp(-Math.pow((ringR - 1.83) / 0.036, 2));
                const outerBand = Math.exp(-Math.pow((ringR - 2.02) / 0.115, 2)) * 0.66;
                const enckeNotch = 1 - 0.42 * Math.exp(-Math.pow((ringR - 2.09) / 0.018, 2));

                if (!isFrontRing) {
                  const sx = lx * invOrbR;
                  if (sx > -0.25 && sx < 1.35) {
                    const s = Math.exp(-Math.pow((sx - 0.52) / 0.58, 2));
                    eclipseShadow = 1 - s * 0.68;
                  }
                }

                const sideWeight = isFrontRing ? 1.0 : 0.74;
                const sunSweep = 0.86 + 0.18 * Math.cos(ringPhi + 2.35);

                ringBase =
                  (innerCrepe + mainBand + outerBand * enckeNotch) *
                  cassiniGap *
                  sideWeight *
                  eclipseShadow *
                  sunSweep;
                ringOpacity = Math.min(
                  1,
                  (mainBand * 1.15 + outerBand * 0.85 + innerCrepe * 0.65) * cassiniGap
                );
              }

              // Planet sphere LUT entry (skip cells fully occluded by the opaque front ring)
              if (rn <= 1.0) {
                const occludedByFrontRing = inRing && isFrontRing && ringOpacity > 0.55;
                if (!occludedByFrontRing) {
                  const nxS = dx * invOrbR;
                  const nyS = dy * invOrbR;
                  const nzS = Math.sqrt(Math.max(0, 1 - rn * rn));

                  // Align cloud bands with the planet's tilted equatorial plane
                  const axialX = nxS * COS_T + nyS * SIN_T;
                  const axialY = -nxS * SIN_T + nyS * COS_T;
                  const lon0 = Math.atan2(axialX, nzS);
                  const lat0 = Math.asin(Math.max(-1, Math.min(1, axialY)));

                  const ndl = nxS * lightX + nyS * lightY + nzS * lightZ;
                  const term = Math.max(0, (ndl + 0.12) / 1.12);
                  let crescent = Math.pow(term, 1.3);

                  // Crisp sunlit atmospheric Fresnel crescent & hairline upper-left rim
                  const fresnel = Math.pow(1 - nzS, 2.35);
                  const sunLimb = Math.max(0, (ndl + 0.22) / 1.22);
                  const limbGlow = fresnel * Math.pow(sunLimb, 1.05) * 0.92;
                  const rimCrisp =
                    Math.exp(-Math.pow((rn - 0.985) / 0.022, 2)) *
                    (0.14 + 0.86 * Math.pow(sunLimb, 0.9)) *
                    0.56;
                  const shadowRim =
                    rn > 0.84 && ndl <= 0.06
                      ? Math.pow((rn - 0.84) / 0.16, 1.65) * 0.22
                      : 0;
                  let rim = limbGlow + rimCrisp + shadowRim;

                  // Subtle eclipse knockout breathing gap just above the front main ring arc
                  if (inRing && isFrontRing && ringR > 1.22 && ringR < 1.44 && ringBase < 0.24) {
                    const gapAtten = 1 - Math.exp(-Math.pow((ringR - 1.32) / 0.06, 2)) * 0.72;
                    crescent *= gapAtten;
                    rim *= gapAtten;
                  }

                  tmpPCellIdx[pCount] = cellOffset;
                  tmpPLon[pCount] = lon0;
                  tmpPLat[pCount] = lat0;
                  tmpPBaseLight[pCount] = crescent;
                  tmpPRim[pCount] = rim;
                  tmpPBayer[pCount] = bayer;
                  pCount++;
                }
              }

              // Ring LUT entry (already depth-occluded: back ring only where rn > 1.0)
              if (inRing) {
                const visibleBack = !isFrontRing && rn > 1.0 && ringBase > 0.035 && ringBase * 1.15 >= bgLum;
                const visibleFrontOverPlanet =
                  isFrontRing && rn <= 1.0 && (ringOpacity > 0.14 || ringBase > 0.14);
                const visibleFrontOutside =
                  isFrontRing && rn > 1.0 && ringBase > 0.035 && ringBase * 1.15 >= bgLum;

                if (visibleBack || visibleFrontOverPlanet || visibleFrontOutside) {
                  tmpRCellIdx[rCount] = cellOffset;
                  tmpRRadius[rCount] = ringR;
                  tmpRPhi[rCount] = ringPhi;
                  tmpRBaseIntensity[rCount] = ringBase;
                  tmpREclipse[rCount] = eclipseShadow;
                  tmpRBayer[rCount] = bayer;
                  rCount++;
                }
              }
            }
          }

          // Quantize static sky + atmosphere into bgSnapshot
          if (bgLum > 0.001) {
            const clamped = bgLum > 0.999 ? 0.999 : bgLum;
            const scaled = clamped * maxStop;
            const lo = scaled | 0;
            const idx = lo + (scaled - lo > bayer ? 1 : 0);
            if (idx > 0) {
              stampCellU32(bg, cellOffset, bufW, cellSize, planetPalU32[idx]);
            }
          }
        }
      }

      bgSnapshot = bg;

      planetCount = pCount;
      pCellIdx = tmpPCellIdx.slice(0, pCount);
      pLon = tmpPLon.slice(0, pCount);
      pLat = tmpPLat.slice(0, pCount);
      pBaseLight = tmpPBaseLight.slice(0, pCount);
      pRim = tmpPRim.slice(0, pCount);
      pBayer = tmpPBayer.slice(0, pCount);

      ringCount = rCount;
      rCellIdx = tmpRCellIdx.slice(0, rCount);
      rRadius = tmpRRadius.slice(0, rCount);
      rPhi = tmpRPhi.slice(0, rCount);
      rBaseIntensity = tmpRBaseIntensity.slice(0, rCount);
      rEclipse = tmpREclipse.slice(0, rCount);
      rBayer = tmpRBayer.slice(0, rCount);
    };

    const drawFrame = (now: number) => {
      if (!imgData || !frameU32 || width <= 0 || height <= 0) return;

      const isLight = document.documentElement.dataset.theme === "light";
      const currentTheme = isLight ? "light" : "dark";
      if (!bgSnapshot || bakedTheme !== currentTheme) {
        buildGeometryLut(isLight);
      }
      if (!bgSnapshot) return;

      const t = reducedMotion ? STATIC_TIME : now * 0.001;
      const planetPalU32 = isLight ? LIGHT_PLANET_U32 : DARK_PLANET_U32;
      const ringPalU32 = isLight ? LIGHT_RING_U32 : DARK_RING_U32;
      const coreU32 = isLight ? LIGHT_CORE_U32 : DARK_CORE_U32;
      const maxStop = planetPalU32.length - 1;

      // 1. Single native memcpy of pre-baked static starfield + atmospheric scatter
      frameU32.set(bgSnapshot);

      // 2. Planet LUT pass: zero sqrt/atan2/empty-sky pixels, pure SIN_LUT cloud drift
      const tLonShift = t * 0.058;
      for (let i = 0; i < planetCount; i++) {
        const clouds = fastCloudBands(pLon[i] - tLonShift, pLat[i], t);
        let lum = pBaseLight[i] * (0.54 + 0.56 * clouds) + pRim[i];
        if (lum > 0.999) lum = 0.999;
        else if (lum < 0) lum = 0;

        const scaled = lum * maxStop;
        const lo = scaled | 0;
        const idx = lo + (scaled - lo > pBayer[i] ? 1 : 0);
        const col = idx === 0 ? coreU32 : planetPalU32[idx];
        stampCellU32(frameU32, pCellIdx[i], bufW, cellSize, col);
      }

      // 3. Ring LUT pass: gentle ringlets + shimmer + orbiting bead glints (zero sqrt/atan2/exp)
      for (let b = 0; b < RING_BEAD_RADII.length; b++) {
        let a = (t * RING_BEAD_SPEEDS[b] + RING_BEAD_PHASES[b]) % TWO_PI;
        if (a > Math.PI) a -= TWO_PI;
        else if (a < -Math.PI) a += TWO_PI;
        beadAngles[b] = a;
      }

      const tRinglets = t * 0.42;
      for (let i = 0; i < ringCount; i++) {
        const r = rRadius[i];
        const phi = rPhi[i];
        const flowPhi = phi - t * (0.405 - r * 0.098);

        const ringlets =
          0.78 +
          0.22 *
            SIN_LUT[
              ((r * 44.0 - tRinglets + SIN_LUT[(flowPhi * 2.0 * RAD_TO_LUT) & SIN_LUT_MASK] * 0.65) *
                RAD_TO_LUT) &
                SIN_LUT_MASK
            ];
        const shimmer =
          0.86 + 0.14 * SIN_LUT[((flowPhi * 3.0 + r * 8.5) * RAD_TO_LUT) & SIN_LUT_MASK];

        let beadGlow = 0;
        for (let b = 0; b < 5; b++) {
          const dr = r - RING_BEAD_RADII[b];
          if (dr > -0.075 && dr < 0.075) {
            let dPhi = phi - beadAngles[b];
            if (dPhi > Math.PI) dPhi -= TWO_PI;
            else if (dPhi < -Math.PI) dPhi += TWO_PI;
            if (dPhi > -0.18 && dPhi < 0.18) {
              const u = dr * dr * 625 + dPhi * dPhi * 133.3333;
              const g = 1 / (1 + u + 0.5 * u * u);
              if (g > beadGlow) beadGlow = g;
            }
          }
        }

        let lum = rBaseIntensity[i] * ringlets * shimmer + beadGlow * 0.48 * rEclipse[i];
        if (lum > 0.999) lum = 0.999;
        else if (lum < 0) lum = 0;

        const scaled = lum * maxStop;
        const lo = scaled | 0;
        const idx = lo + (scaled - lo > rBayer[i] ? 1 : 0);
        if (idx === 0) continue;
        stampCellU32(frameU32, rCellIdx[i], bufW, cellSize, ringPalU32[idx]);
      }

      // 3b. Silky, zero-allocation radial cursor hover illumination over planet, rings & nearby stars
      const hoverActiveGlow = allowHoverGlow && hoverStrength > 0.004;
      if (hoverActiveGlow) {
        const pxToGrid = lastDpr / cellSize;
        const cursorGx = pointerX * pxToGrid;
        const cursorGy = pointerY * pxToGrid;
        const radG = HOVER_RADIUS_PX * pxToGrid;
        const radG2 = radG * radG;
        const invRadG2 = 1 / Math.max(1, radG2);

        const minGx = Math.max(0, Math.floor(cursorGx - radG));
        const maxGx = Math.min(gw - 1, Math.ceil(cursorGx + radG));
        const minGy = Math.max(0, Math.floor(cursorGy - radG));
        const maxGy = Math.min(gh - 1, Math.ceil(cursorGy + radG));

        if (minGx <= maxGx && minGy <= maxGy) {
          const peakMix = (isLight ? 0.24 : 0.42) * hoverStrength;
          // Cool starlight (#eef4fb) in dark blue-slate theme; deep slate ink in Light mode
          const targetR = isLight ? 36 : 238;
          const targetG = isLight ? 46 : 244;
          const targetB = isLight ? 62 : 251;

          for (let gy = minGy; gy <= maxGy; gy++) {
            const dy = gy + 0.5 - cursorGy;
            const dy2 = dy * dy;
            if (dy2 >= radG2) continue;
            const pyStride = gy * cellSize * bufW;

            for (let gx = minGx; gx <= maxGx; gx++) {
              const dx = gx + 0.5 - cursorGx;
              const d2 = dx * dx + dy2;
              if (d2 >= radG2) continue;

              const cellOffset = pyStride + gx * cellSize;
              const col = frameU32[cellOffset];
              if (col === 0) continue;

              // Branch-cheap quartic radial falloff (1 - d^2 / R^2)^2 with zero Math.sqrt
              const q = 1 - d2 * invRadG2;
              const falloff = q * q;

              let r: number;
              let g: number;
              let b: number;
              let a: number;
              if (IS_LITTLE_ENDIAN) {
                r = col & 0xff;
                g = (col >>> 8) & 0xff;
                b = (col >>> 16) & 0xff;
                a = (col >>> 24) & 0xff;
              } else {
                r = (col >>> 24) & 0xff;
                g = (col >>> 16) & 0xff;
                b = (col >>> 8) & 0xff;
                a = col & 0xff;
              }

              // Preserve crisp Bayer shadow contrast while blooming lit bands, rings & stars
              const lumWeight = isLight
                ? 0.45 + 0.55 * (1 - r * (1 / 255))
                : 0.22 + 0.78 * (r * (1 / 255));
              const m = (falloff * peakMix * lumWeight * 256) | 0;
              if (m <= 0) continue;

              const nr = r + (((targetR - r) * m) >> 8);
              const ng = g + (((targetG - g) * m) >> 8);
              const nb = b + (((targetB - b) * m) >> 8);
              const na = a + (((255 - a) * m) >> 8);

              const lifted = IS_LITTLE_ENDIAN
                ? ((na << 24) | (nb << 16) | (ng << 8) | nr) >>> 0
                : ((nr << 24) | (ng << 16) | (nb << 8) | na) >>> 0;
              stampCellU32(frameU32, cellOffset, bufW, cellSize, lifted);
            }
          }
        }
      }

      // 4. Single direct ImageData blit to canvas backing store
      ctx.putImageData(imgData, 0, 0);

      // 5. Curated ASCII / Glyph Highlights (·, ∘, +, ✦) for starfield & 3D orbital dust motes
      const creamRgb = isLight ? "48, 58, 74" : "212, 228, 247";
      const warmRgb = isLight ? "66, 104, 154" : "143, 211, 255";
      const starlightRgb = isLight ? "32, 42, 58" : "238, 244, 251";

      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      // Curated starfield glyphs (pre-occluded against the planet sphere)
      for (let i = 0; i < CURATED_STAR_GLYPHS.length; i++) {
        if (starVisible[i] === 0) continue;
        const st = CURATED_STAR_GLYPHS[i];
        const sx = starScreenX[i];
        const sy = starScreenY[i];
        const twinkle = reducedMotion
          ? 0.82
          : 0.58 + 0.42 * SIN_LUT[((t * st.speed + st.phase) * RAD_TO_LUT) & SIN_LUT_MASK];
        let hoverLift = 0;
        if (hoverActiveGlow) {
          const hdx = sx - pointerX;
          const hdy = sy - pointerY;
          const hd2 = hdx * hdx + hdy * hdy;
          if (hd2 < HOVER_RADIUS_PX2) {
            const q = 1 - hd2 * INV_HOVER_RADIUS_PX2;
            hoverLift = q * q * hoverStrength;
          }
        }
        const alpha = Math.min(1, st.alpha * twinkle + hoverLift * 0.34);
        const rgb = hoverLift > 0.2 ? starlightRgb : st.warm ? warmRgb : creamRgb;
        ctx.font = `500 ${st.size}px "IBM Plex Mono", "Cascadia Mono", Consolas, monospace`;
        ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
        ctx.fillText(st.glyph, sx, sy);
      }

      // 3D Keplerian orbital dust motes riding the tilted ring plane (occluded behind top hemisphere)
      const orbRPx2 = orbRPx * orbRPx * 1.1025; // (1.05 * orbRPx)^2
      for (let i = 0; i < ORBITAL_DUST_MOTES.length; i++) {
        const mote = ORBITAL_DUST_MOTES[i];
        const phiLut = (mote.phi0 + t * mote.speed) * RAD_TO_LUT;
        const rx = SIN_LUT[(phiLut + 256) & SIN_LUT_MASK] * mote.r * orbRPx;
        const ry = SIN_LUT[phiLut & SIN_LUT_MASK] * mote.r * orbRPx * RING_FLATTEN;
        const dxPx = rx * COS_T - ry * SIN_T;
        const dyPx = rx * SIN_T + ry * COS_T;
        const isFront = ry >= 0;
        if (!isFront && dxPx * dxPx + dyPx * dyPx < orbRPx2) continue;

        const mx = Math.round(cxPx + dxPx);
        const my = Math.round(cyPx + dyPx);
        const shimmer = reducedMotion
          ? 0.8
          : 0.62 + 0.38 * SIN_LUT[((t * 1.45 + mote.phi0 * 2.3) * RAD_TO_LUT) & SIN_LUT_MASK];
        const depthAlpha = isFront ? 0.78 : 0.42;
        let hoverLift = 0;
        if (hoverActiveGlow) {
          const hdx = mx - pointerX;
          const hdy = my - pointerY;
          const hd2 = hdx * hdx + hdy * hdy;
          if (hd2 < HOVER_RADIUS_PX2) {
            const q = 1 - hd2 * INV_HOVER_RADIUS_PX2;
            hoverLift = q * q * hoverStrength;
          }
        }
        const alpha = Math.min(1, depthAlpha * shimmer + hoverLift * 0.32);
        const rgb = hoverLift > 0.2 ? starlightRgb : mote.warm ? warmRgb : creamRgb;

        ctx.font = `500 ${mote.size}px "IBM Plex Mono", "Cascadia Mono", Consolas, monospace`;
        ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
        ctx.fillText(mote.glyph, mx, my);
      }

      ctx.restore();
    };

    const stopLoop = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const tick = (now: number) => {
      if (document.hidden || !isInView) {
        rafId = 0;
        return;
      }
      const hoverActive =
        allowHoverGlow && (pointerInside || hoverStrength > 0.004);
      const frameBudget = hoverActive
        ? HOVER_FRAME_BUDGET_MS
        : AMBIENT_FRAME_BUDGET_MS;
      if (lastFrameTime > 0 && now - lastFrameTime < frameBudget) {
        rafId = window.requestAnimationFrame(tick);
        return;
      }
      const dt = lastFrameTime > 0 ? Math.min(80, now - lastFrameTime) : 16;
      lastFrameTime = now;

      if (allowHoverGlow) {
        if (pointerInside) {
          hoverStrength = Math.min(1, hoverStrength + dt / HOVER_FADE_IN_MS);
        } else if (hoverStrength > 0) {
          const next = hoverStrength - dt / HOVER_FADE_OUT_MS;
          hoverStrength = next <= 0.004 ? 0 : next;
        }
      } else {
        hoverStrength = 0;
      }

      drawFrame(now);
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (reducedMotion || document.hidden || !isInView || rafId !== 0) return;
      lastFrameTime = 0;
      rafId = window.requestAnimationFrame(tick);
    };

    const invalidateRect = () => {
      cachedRect = null;
    };

    // Walk up past pointer-events-none / absolute wrappers to bind the enclosing hero card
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

    const onPointerMove = (e: PointerEvent) => {
      if (width <= 0 || height <= 0) return;
      const rect = cachedRect ?? (cachedRect = canvas.getBoundingClientRect());
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const withinGlowZone =
        x >= -HOVER_RADIUS_PX &&
        x <= width + HOVER_RADIUS_PX &&
        y >= -HOVER_RADIUS_PX &&
        y <= height + HOVER_RADIUS_PX;

      if (withinGlowZone) {
        pointerX = x;
        pointerY = y;
        pointerInside = true;
        startLoop();
      } else if (pointerInside) {
        pointerInside = false;
      }
    };

    const onPointerLeave = () => {
      pointerInside = false;
    };

    if (allowHoverGlow && hoverTarget) {
      hoverTarget.addEventListener("pointermove", onPointerMove, { passive: true });
      hoverTarget.addEventListener("pointerleave", onPointerLeave);
      window.addEventListener("scroll", invalidateRect, { passive: true, capture: true });
      window.addEventListener("resize", invalidateRect, { passive: true });
    }

    const resize = () => {
      cachedRect = null;
      const rect = canvas.getBoundingClientRect();
      const dpr = highDpiCanvas ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      const nextW = Math.floor(rect.width);
      const nextH = Math.floor(rect.height);
      if (nextW <= 0 || nextH <= 0) return;
      if (nextW === width && nextH === height && dpr === lastDpr) return;

      width = nextW;
      height = nextH;
      lastDpr = dpr;
      bufW = Math.max(1, Math.floor(width * dpr));
      bufH = Math.max(1, Math.floor(height * dpr));
      canvas.width = bufW;
      canvas.height = bufH;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;

      cellSize = Math.max(1, Math.round(PIXEL * dpr));
      gw = Math.max(1, Math.floor(bufW / cellSize));
      gh = Math.max(1, Math.floor(bufH / cellSize));
      imgData = ctx.createImageData(bufW, bufH);
      frameU32 = new Uint32Array(imgData.data.buffer);

      buildGeometryLut(document.documentElement.dataset.theme === "light");
      drawFrame(performance.now());
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const mo = new MutationObserver(() => {
      buildGeometryLut(document.documentElement.dataset.theme === "light");
      if (width > 0 && height > 0) {
        drawFrame(performance.now());
      }
    });
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    const onVisibility = () => {
      if (document.hidden) {
        pointerInside = false;
        hoverStrength = 0;
        stopLoop();
      } else {
        startLoop();
      }
    };

    let io: IntersectionObserver | null = null;
    if (!reducedMotion) {
      document.addEventListener("visibilitychange", onVisibility);
      if (typeof IntersectionObserver !== "undefined") {
        io = new IntersectionObserver(
          (entries) => {
            const entry = entries[0];
            isInView = entry ? entry.isIntersecting : true;
            if (isInView) {
              startLoop();
            } else {
              pointerInside = false;
              hoverStrength = 0;
              stopLoop();
            }
          },
          { threshold: 0.01 }
        );
        io.observe(canvas);
      }
      startLoop();
    }

    return () => {
      stopLoop();
      ro.disconnect();
      mo.disconnect();
      io?.disconnect();
      if (allowHoverGlow && hoverTarget) {
        hoverTarget.removeEventListener("pointermove", onPointerMove);
        hoverTarget.removeEventListener("pointerleave", onPointerLeave);
        window.removeEventListener("scroll", invalidateRect, { capture: true });
        window.removeEventListener("resize", invalidateRect);
      }
      if (!reducedMotion) {
        document.removeEventListener("visibilitychange", onVisibility);
      }
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [lowPerformanceMode, enableAnimations, highDpiCanvas]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="h-full w-full block"
    />
  );
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function AboutHalcyonSection({
  scan,
  halcyonUpdateAvailable,
  onOpenUpdates,
}: AboutHalcyonSectionProps) {
  const {
    lowPerformanceMode,
    showBrailleArt,
    showDitherTextures,
    enableAnimations,
  } = useVisualPrefs();
  const animationsEnabled = !lowPerformanceMode && enableAnimations;
  const showOrbitalPlanet = !lowPerformanceMode && showBrailleArt;
  const showDitherSurface = !lowPerformanceMode && showDitherTextures;

  const [appVersion, setAppVersion] = useState(FALLBACK_APP_VERSION);
  const [telemetryReady, setTelemetryReady] = useState(!animationsEnabled);
  const [copiedDiagnostics, setCopiedDiagnostics] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    if (!isTauriEnv()) return;
    getVersion()
      .then((ver) => {
        if (active && ver && ver.trim().length > 0) {
          setAppVersion(ver.trim());
        }
      })
      .catch(() => {
        // Keep fallback version
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!animationsEnabled) {
      setTelemetryReady(true);
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      setTelemetryReady(true);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [animationsEnabled]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const detectedBotCount = ENGINE_CREDITS.reduce((count, engine) => {
    const probe = scan?.games.find((g) => g.id === engine.gameId);
    return count + (probe?.bot_detected ? 1 : 0);
  }, 0);

  const handleCopyDiagnostics = async () => {
    const payload = `Halcyon v${appVersion} (Windows)`;
    const copied = await copyTextToClipboard(payload);
    if (copied) {
      setCopiedDiagnostics(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedDiagnostics(false);
      }, 1800);
      halcyonToast.success("Copied version info", {
        category: "About",
        description: payload,
      });
    } else {
      halcyonToast.error("Unable to copy version info", {
        category: "About",
        description: "Clipboard access was blocked by the system.",
      });
    }
  };

  const reveal = (delay: number) =>
    animationsEnabled
      ? {
          initial: { opacity: 0, y: 6 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.22, delay, ease: gentleEase },
        }
      : {
          initial: false as const,
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0 },
        };

  return (
    <div className="space-y-6">
      {/* 1. Signature Orbital Hero Showcase Card */}
      <motion.section
        {...reveal(0)}
        className={cn(
          "surface-card relative overflow-hidden rounded-2xl p-6 sm:p-7",
          showDitherSurface && "surface-dot-grid"
        )}
      >
        {/* Layered blue-slate & starlight atmospheric auras */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit]"
          style={{
            background:
              "radial-gradient(ellipse 68% 66% at 88% 8%, color-mix(in srgb, var(--tone-info) 9%, transparent) 0%, color-mix(in srgb, var(--text-primary) 3%, transparent) 46%, transparent 74%), radial-gradient(ellipse 56% 52% at 6% 100%, color-mix(in srgb, var(--tone-info) 5.5%, transparent) 0%, transparent 72%)",
          }}
        />
        {/* Delicate Bayer dither horizon texture grounding the lower edge */}
        {showDitherSurface && (
          <DitherTexture
            variant="sidebar"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-24 w-full opacity-55"
          />
        )}
        {/* Signature Halcyon 4x4 Bayer-dithered & ASCII-accented ringed planet (unmounted when lowPerformanceMode || !showBrailleArt) */}
        {showOrbitalPlanet && (
          <div
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-y-0 right-0 w-[56%] sm:w-[54%] overflow-hidden"
            style={{
              maskImage:
                "linear-gradient(to left, black 55%, rgba(0, 0, 0, 0.6) 76%, transparent 100%)",
              WebkitMaskImage:
                "linear-gradient(to left, black 55%, rgba(0, 0, 0, 0.6) 76%, transparent 100%)",
            }}
          >
            <DitheredOrbitalPlanet />
          </div>
        )}

        <div
          className={cn(
            "relative z-10 space-y-5",
            showOrbitalPlanet && "max-w-[52%] pr-2"
          )}
        >
          {/* Emblem + Editorial Wordmark + Quiet Borderless Metadata */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
            <div className="group/emblem relative flex h-[68px] w-[68px] shrink-0 items-center justify-center rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-icon-well)] shadow-[inset_0_1px_0_var(--surface-highlight),0_14px_30px_-14px_rgba(2,4,10,0.78)]">
              <div
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute -inset-2 rounded-3xl opacity-50 transition-opacity duration-300",
                  animationsEnabled && "group-hover/emblem:opacity-95"
                )}
                style={{
                  background:
                    "radial-gradient(circle at 50% 45%, color-mix(in srgb, var(--tone-info) 22%, transparent) 0%, color-mix(in srgb, var(--text-primary) 8%, transparent) 42%, transparent 72%)",
                }}
              />
              <HalcyonLogo
                size={46}
                className={cn(
                  "relative z-10",
                  animationsEnabled &&
                    "transition-transform duration-200 ease-out group-hover/emblem:scale-[1.03]"
                )}
              />
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <h2 className="font-brand text-[26px] sm:text-[28px] font-semibold leading-none tracking-[-0.03em] text-[var(--text-primary)]">
                  Halcyon
                </h2>
                <span className="tabular-nums-ui text-[12px] text-[var(--text-muted)]">
                  v{appVersion}
                </span>
                {halcyonUpdateAvailable && (
                  <>
                    <span aria-hidden="true" className="text-[12px] text-[var(--text-subtle)]/45">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={onOpenUpdates}
                      className="btn-press font-mono-tech tabular-nums-ui inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--tone-warning)] hover:brightness-110"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-warning)]" />
                      <span>
                        {halcyonUpdateAvailable.startsWith("v") ||
                        halcyonUpdateAvailable.startsWith("V")
                          ? halcyonUpdateAvailable
                          : `v${halcyonUpdateAvailable}`}{" "}
                        available
                      </span>
                    </button>
                  </>
                )}
                <span aria-hidden="true" className="text-[12px] text-[var(--text-subtle)]/45">
                  ·
                </span>
                <span className="text-[11.5px] text-[var(--text-subtle)]">
                  AGPL-3.0
                </span>
              </div>

              <p className="text-[13px] font-medium leading-snug text-[var(--text-secondary)]">
                A calm, self-contained home for every daily.
              </p>
            </div>
          </div>

          {/* Concise Editorial Overview */}
          <p className="max-w-[50ch] text-[12.5px] leading-[1.68] text-[var(--text-muted)]">
            One calm home for your gacha games—launch, keep them updated, track your accounts, and automate daily tasks quietly in the background.
          </p>

          {/* Tactile Action Row */}
          <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
            <motion.button
              type="button"
              onClick={onOpenUpdates}
              whileTap={animationsEnabled ? { scale: 0.97 } : undefined}
              transition={{ duration: 0.14, ease: gentleEase }}
              className="btn-tactile inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12.5px] font-medium text-[var(--btn-primary-text)] transition-[background-color] duration-150 ease-out hover:bg-[var(--btn-primary-hover)]"
            >
              <ArrowDownCircle className="h-3.5 w-3.5" />
              <span>Check for updates</span>
            </motion.button>

            <motion.button
              type="button"
              onClick={() => openExternalUrl(RELEASES_URL)}
              whileTap={animationsEnabled ? { scale: 0.97 } : undefined}
              transition={{ duration: 0.14, ease: gentleEase }}
              className="group/rel inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 text-[12.5px] font-medium text-[var(--text-primary)] shadow-[inset_0_1px_0_var(--surface-highlight)] transition-[background-color,border-color] duration-150 ease-out hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
            >
              <span>Release notes</span>
              <ArrowUpRight
                className={cn(
                  "h-3.5 w-3.5 text-[var(--text-muted)] transition-[transform,color] duration-150 ease-out group-hover/rel:text-[var(--text-primary)]",
                  animationsEnabled &&
                    "group-hover/rel:translate-x-[2px] group-hover/rel:-translate-y-[2px]"
                )}
              />
            </motion.button>
          </div>
        </div>
      </motion.section>

      {/* 2. Editorial Telemetry Strip (4-column borderless hairline-divided metrics) */}
      <motion.section
        {...reveal(0.05)}
        aria-label="Halcyon platform highlights"
        className="border-y border-[var(--border-subtle)] py-1"
      >
        <NumberFlowGroup>
          <div className="grid grid-cols-2 divide-y divide-[var(--border-subtle)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            {TELEMETRY_METRICS.map((metric, idx) => (
              <div
                key={metric.id}
                className={cn(
                  "px-4 py-3.5 sm:py-4",
                  idx === 0 && "sm:pl-1.5",
                  idx === TELEMETRY_METRICS.length - 1 && "sm:pr-1.5",
                  idx % 2 === 1 && "border-l border-[var(--border-subtle)] sm:border-l-0"
                )}
              >
                <div className="font-brand tabular-nums-ui text-[25px] font-semibold leading-none tracking-[-0.03em] text-[var(--text-primary)]">
                  <NumberFlow
                    value={telemetryReady ? metric.value : 0}
                    animated={animationsEnabled}
                  />
                </div>
                <div className="mt-2 text-[12px] font-medium text-[var(--text-secondary)]">
                  {metric.label}
                </div>
                <div className="mt-0.5 text-[11px] leading-snug text-[var(--text-subtle)]">
                  {metric.detail}
                </div>
              </div>
            ))}
          </div>
        </NumberFlowGroup>
      </motion.section>

      {/* 3. Related Links & Resources Grid */}
      <motion.section {...reveal(0.09)} className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-[13.5px] font-medium text-[var(--text-primary)]">
            Resources
          </h3>
          <span className="text-[11.5px] text-[var(--text-subtle)]">
            halcyonhub
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {RESOURCE_LINKS.map((item) => {
            const Icon = item.icon;
            return (
              <motion.button
                key={item.id}
                type="button"
                onClick={() => openExternalUrl(item.url)}
                whileTap={animationsEnabled ? { scale: 0.985 } : undefined}
                transition={{ duration: 0.14, ease: gentleEase }}
                className="group flex items-start gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/75 p-3.5 text-left transition-[background-color,border-color] duration-150 ease-out hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-icon-well)] text-[var(--text-secondary)] transition-[color,border-color,background-color] duration-150 ease-out group-hover:border-[var(--border-strong)] group-hover:bg-[var(--bg-hover)] group-hover:text-[var(--text-primary)]">
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                      {item.title}
                    </span>
                    <ArrowUpRight
                      className={cn(
                        "h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] transition-[transform,color] duration-150 ease-out group-hover:text-[var(--text-primary)]",
                        animationsEnabled &&
                          "group-hover:translate-x-[2px] group-hover:-translate-y-[2px]"
                      )}
                    />
                  </span>
                  <span className="mt-0.5 block truncate text-[11.5px] text-[var(--text-muted)]">
                    {item.caption}
                  </span>
                </span>
              </motion.button>
            );
          })}

          {/* 6th Tile: License & Notices with clean non-nested inline Third-Party Notices link */}
          <div className="group relative flex items-start gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/75 p-3.5 text-left transition-[background-color,border-color] duration-150 ease-out hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-icon-well)] text-[var(--text-secondary)] transition-[color,border-color,background-color] duration-150 ease-out group-hover:border-[var(--border-strong)] group-hover:bg-[var(--bg-hover)] group-hover:text-[var(--text-primary)]">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => openExternalUrl(LICENSE_URL)}
                  className="truncate rounded text-left text-[13px] font-medium text-[var(--text-primary)] after:absolute after:inset-0 after:rounded-xl"
                >
                  License &amp; Notices
                </button>
                <ArrowUpRight
                  className={cn(
                    "h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] transition-[transform,color] duration-150 ease-out group-hover:text-[var(--text-primary)]",
                    animationsEnabled &&
                      "group-hover:translate-x-[2px] group-hover:-translate-y-[2px]"
                  )}
                />
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-[var(--text-muted)]">
                <span>AGPL-3.0 license</span>
                <span aria-hidden="true" className="text-[var(--text-subtle)]/45">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => openExternalUrl(THIRD_PARTY_NOTICES_URL)}
                  className="relative z-10 underline decoration-[var(--border-strong)] underline-offset-2 transition-colors duration-150 hover:text-[var(--text-primary)] hover:decoration-[var(--text-primary)]"
                >
                  Third-party notices
                </button>
              </div>
            </div>
          </div>
        </div>
      </motion.section>

      {/* 4. Connected Engines & Credits Showcase */}
      <motion.section {...reveal(0.13)} className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-[13.5px] font-medium text-[var(--text-primary)]">
              Connected engines &amp; credits
            </h3>
            <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
              Open-source automation projects and native launchers integrated into Halcyon.
            </p>
          </div>
          <span className="tabular-nums-ui text-[11.5px] text-[var(--text-subtle)]">
            {scan && detectedBotCount > 0
              ? `${detectedBotCount}/${ENGINE_CREDITS.length} detected · ${GAME_LIST.length} worlds`
              : `${ENGINE_CREDITS.length} engines · ${LAUNCHER_CREDITS.length} native launchers`}
          </span>
        </div>

        <div className="space-y-2">
          {/* 7 Clickable Open-Source Bot Engines */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {ENGINE_CREDITS.map((engine) => {
              const meta = GAMES[engine.gameId];
              const probe = scan?.games.find((g) => g.id === engine.gameId);
              return (
                <motion.button
                  key={engine.gameId}
                  type="button"
                  onClick={() => engine.url && openExternalUrl(engine.url)}
                  whileTap={animationsEnabled ? { scale: 0.985 } : undefined}
                  transition={{ duration: 0.14, ease: gentleEase }}
                  title={
                    probe?.bot_detected
                      ? `${engine.name} (detected locally) — open GitHub repository`
                      : `Open ${engine.name} on GitHub`
                  }
                  className="group flex items-center justify-between gap-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/75 px-3.5 py-2.5 text-left transition-[background-color,border-color] duration-150 ease-out hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor: meta.accent,
                        opacity: probe?.bot_detected ? 1 : 0.72,
                      }}
                    />
                    <span className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                      {engine.name}
                    </span>
                    {engine.badge && (
                      <span className="shrink-0 rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1.5 py-[1px] text-[10px] font-medium leading-tight text-[var(--text-muted)]">
                        {engine.badge}
                      </span>
                    )}
                  </span>

                  <span className="flex shrink-0 items-center gap-1.5">
                    <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-glyph-well)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
                      {engine.gameTag}
                    </span>
                    <ArrowUpRight
                      className={cn(
                        "h-3.5 w-3.5 text-[var(--text-subtle)] transition-[transform,color] duration-150 ease-out group-hover:text-[var(--text-primary)]",
                        animationsEnabled &&
                          "group-hover:translate-x-[2px] group-hover:-translate-y-[2px]"
                      )}
                    />
                  </span>
                </motion.button>
              );
            })}
          </div>

          {/* Non-Link Launcher & Profile Rows */}
          <div className="grid grid-cols-1 gap-2 pt-0.5 sm:grid-cols-2">
            {LAUNCHER_CREDITS.map((item) => {
              const meta = GAMES[item.gameId];
              return (
                <div
                  key={item.gameId}
                  className="flex items-center justify-between gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/45 px-3.5 py-2.5"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full opacity-75"
                      style={{ backgroundColor: meta.accent }}
                    />
                    <span className="truncate text-[12.5px] font-medium text-[var(--text-secondary)]">
                      {item.name}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-glyph-well)] px-2 py-0.5 text-[11px] text-[var(--text-subtle)]">
                    {item.gameTag}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </motion.section>

      {/* 5. Minimal Colophon Footer */}
      <motion.footer
        {...reveal(0.16)}
        className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4 text-[11.5px] text-[var(--text-subtle)]"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium text-[var(--text-muted)]">Halcyon</span>
          <span aria-hidden="true" className="text-[var(--text-subtle)]/45">
            ·
          </span>
          <span>
            Crafted by <span className="text-[var(--text-muted)]">zequen</span>
          </span>
          <span aria-hidden="true" className="text-[var(--text-subtle)]/45">
            ·
          </span>
          <span>Cozy Dark</span>
        </div>

        <motion.button
          type="button"
          onClick={handleCopyDiagnostics}
          whileTap={animationsEnabled ? { scale: 0.97 } : undefined}
          transition={{ duration: 0.14, ease: gentleEase }}
          className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]/75 px-2.5 text-[11px] font-medium text-[var(--text-muted)] transition-[background-color,border-color,color] duration-150 ease-out hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
        >
          {copiedDiagnostics ? (
            <Check className="h-3 w-3 text-[var(--tone-success)]" />
          ) : (
            <Copy className="h-3 w-3" />
          )}
          <span>{copiedDiagnostics ? "Copied" : "Copy version"}</span>
        </motion.button>
      </motion.footer>
    </div>
  );
}
