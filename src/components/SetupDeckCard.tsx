import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import NumberFlow from "@number-flow/react";
import useMeasure from "react-use-measure";
import {
  AnimatePresence,
  motion,
  useAnimate,
  useReducedMotion,
} from "motion/react";
import {
  Download,
  FolderOpen,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from "./icons";
import { onActivityProgress } from "../lib/tauri";
import { useVisualPrefs } from "../lib/preferences";
import {
  captionEase,
  cardSpring,
  deckSpring,
  gentleEase,
  instantTransition,
  settleSpring,
} from "../lib/motion";
import { cn } from "../lib/utils";
import { PixelLoader, inferPixelLoaderVariant } from "./PixelLoader";

export type SetupDeckStageStatus = "pending" | "active" | "done" | "error";

export type SetupDeckStageIcon =
  | "prepare"
  | "migrate"
  | "install"
  | "register"
  | "verify"
  | "cleanup"
  | "done";

export interface SetupDeckStage {
  id: string;
  label: string;
  /** Halcyon mineral accent color for this stage. */
  accent: string;
  icon: SetupDeckStageIcon;
  status: SetupDeckStageStatus;
  /** Elapsed duration in seconds once completed. */
  durationSec?: number;
  /** Timestamp when this stage became active (ms since epoch) for live ticking. */
  startedAtMs?: number;
  /**
   * Optional per-stage 0..100 progress. Leave `null`/`undefined` for smooth
   * organic 0% -> 100% per-stage sweep.
   */
  progress?: number | null;
  /** Live status/caption message shown in the active card footer. */
  logLine?: string;
  /** HH:MM:SS.mmm timestamp shown beside the caption message. */
  timestamp?: string;
}

export interface SetupDeckCardProps {
  stages: SetupDeckStage[];
  /** Compact height variant for inline cards (e.g. Onboarding verify step). */
  compact?: boolean;
  className?: string;
  /** Freeze active stage animations & show Resume button when true. */
  paused?: boolean;
  /** Optional Pause/Resume toggle callback for active stages. */
  onTogglePause?: () => void;
  /** Optional Cancel & cleanup callback for active stages. */
  onCancel?: () => void;
}

function PauseBarsIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 12 12"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <rect x="2" y="1.75" width="2.75" height="8.5" rx="0.8" />
      <rect x="7.25" y="1.75" width="2.75" height="8.5" rx="0.8" />
    </svg>
  );
}

type MatrixPattern =
  | "wave"
  | "braid"
  | "stipple"
  | "lattice"
  | "contour"
  | "pulse";

const MATRIX_PATTERNS: readonly MatrixPattern[] = [
  "wave",
  "braid",
  "stipple",
  "lattice",
  "contour",
  "pulse",
];

const MAX_DEPTH = 3;

export function formatClockTimestamp(date = new Date()): string {
  const pad2 = (n: number) => String(n).padStart(2, "0");
  const pad3 = (n: number) => String(n).padStart(3, "0");
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(
    date.getSeconds()
  )}.${pad3(date.getMilliseconds())}`;
}

function formatTabDuration(sec: number | undefined): string {
  if (typeof sec !== "number" || !Number.isFinite(sec) || sec <= 0) return "0.1s";
  if (sec < 10) return `${sec.toFixed(1)}s`;
  if (sec < 60) return `${Math.round(sec)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

function cleanSummaryLabel(label: string): string {
  const stripped = label.replace(/^installing\s+/i, "").trim();
  if (!stripped) return label;
  if (/^halcyon\s+workspace$/i.test(stripped)) return "Workspace scaffold";
  return stripped;
}

function isSkippedStage(stage: SetupDeckStage): boolean {
  if (stage.durationSec === 0) return true;
  if (stage.logLine && /^skipped$/i.test(stage.logLine.trim())) return true;
  return false;
}

function StageGlyph({
  icon,
  color,
  muted,
  error,
}: {
  icon: SetupDeckStageIcon;
  color: string;
  muted?: boolean;
  error?: boolean;
}) {
  const cls = "h-3.5 w-3.5 shrink-0 transition-colors duration-200";
  const style = {
    color: error ? "#d4787e" : muted ? "var(--text-subtle)" : color,
  };
  switch (icon) {
    case "prepare":
      return <Wrench className={cls} style={style} />;
    case "migrate":
      return <RefreshCw className={cls} style={style} />;
    case "install":
      return <Download className={cls} style={style} />;
    case "register":
      return <ShieldCheck className={cls} style={style} />;
    case "verify":
      return <FolderOpen className={cls} style={style} />;
    case "cleanup":
      return <Trash2 className={cls} style={style} />;
    case "done":
      return <Sparkles className={cls} style={style} />;
  }
}

/* ===========================
   DEPLOYED BADGE (RADIAL SPARKS + RING + CHECKMARK DRAW)
=========================== */

const BADGE_DELAY = 0.28;
const SPARKS = Array.from({ length: 10 }, (_, i) => {
  const angle = (i / 10) * Math.PI * 2 - Math.PI / 2;
  const distance = i % 2 === 0 ? 13 : 10;
  return {
    id: `spark-${i}`,
    x: Math.cos(angle) * distance,
    y: Math.sin(angle) * distance,
    delay: 0.08 + (i % 3) * 0.02,
  };
});

function DeployedBadge({
  colors,
  reduceMotion,
}: {
  colors: string[];
  reduceMotion: boolean;
}) {
  const palette = colors.length > 0 ? colors : ["#82be90", "#d6b46a", "#7e97b8"];
  return (
    <span
      aria-hidden="true"
      className="relative grid size-[19px] shrink-0 place-items-center"
    >
      {reduceMotion
        ? null
        : SPARKS.map((spark, i) => (
            <motion.span
              key={spark.id}
              initial={{ x: 0, y: 0, opacity: 0, scale: 0.4 }}
              animate={{
                x: spark.x,
                y: spark.y,
                opacity: [0, 0.95, 0],
                scale: [0.4, 1, 0.5],
              }}
              transition={{
                duration: 0.72,
                delay: BADGE_DELAY + spark.delay,
                ease: gentleEase,
              }}
              className="absolute size-[3px] rounded-[0.5px]"
              style={{ backgroundColor: palette[i % palette.length] }}
            />
          ))}
      {reduceMotion ? null : (
        <motion.span
          initial={{ scale: 1, opacity: 0 }}
          animate={{ scale: [1, 1.72], opacity: [0.45, 0] }}
          transition={{
            duration: 0.72,
            delay: BADGE_DELAY + 0.06,
            ease: "easeOut",
          }}
          className="absolute inset-0 rounded-full border border-[var(--text-primary)]"
        />
      )}
      <motion.span
        initial={reduceMotion ? false : { scale: 0 }}
        animate={{ scale: 1 }}
        transition={{
          type: "spring",
          stiffness: 520,
          damping: 14,
          delay: BADGE_DELAY,
        }}
        className="absolute inset-0 rounded-full bg-[var(--text-primary)] shadow-[0_0_12px_rgba(186,214,245,0.22)]"
      />
      <svg
        className="relative size-[11px] text-[var(--bg-canvas)]"
        fill="none"
        viewBox="0 0 16 16"
      >
        <motion.path
          d="M3.5 8.5l3 3 6-7"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2.35"
          initial={reduceMotion ? false : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{
            duration: 0.34,
            delay: BADGE_DELAY + 0.14,
            ease: gentleEase,
          }}
        />
      </svg>
    </span>
  );
}

/* ===========================
   METALLIC DONE SWEEP
=========================== */

function DoneSweep({
  accent,
  reduceMotion,
  sweepKey,
  delay = 0,
}: {
  accent: string;
  reduceMotion: boolean;
  sweepKey: string;
  delay?: number;
}) {
  if (reduceMotion) return null;
  return (
    <motion.span
      key={sweepKey}
      aria-hidden="true"
      initial={{ x: "-120%" }}
      animate={{ x: "120%" }}
      transition={{ duration: 0.8, delay, ease: [0.4, 0, 0.2, 1] }}
      className="pointer-events-none absolute inset-y-0 left-0 w-full z-20"
      style={{
        background: `linear-gradient(90deg, transparent, color-mix(in oklab, ${accent} 32%, transparent), transparent)`,
      }}
    />
  );
}

/* ===========================
   ANIMATED CAPTION LINE (IBM PLEX SANS)
=========================== */

function captionTransitionSignature(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  // Normalize live numeric telemetry (MB/GB/KB, speeds, ETAs, percentages, file counts)
  // so CaptionLine only animates when the phase or message actually changes — not on every MB tick.
  return trimmed
    .replace(/~?\s*(?:\d+\s*h\s*)?(?:\d+\s*m\s*)?\d+(?:\.\d+)?\s*(?:ms|s)\b/gi, "#t")
    .replace(/\d[\d.,]*\s*(?:TB|GB|MB|KB|B)(?:\/s)?/gi, "#b")
    .replace(/\d[\d.,]*%/g, "#%")
    .replace(/\d[\d.,]*/g, "#");
}

function CaptionLine({
  timestamp,
  text,
  tone,
  captionKey,
  reduceMotion,
  className,
}: {
  timestamp?: string;
  text: string;
  tone: "muted" | "error" | "ready";
  captionKey: string;
  reduceMotion: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-2.5 font-sans text-[12px] leading-[18px]",
        className
      )}
    >
      {timestamp && (
        <span className="hidden sm:inline-block h-[18px] leading-[18px] tabular-nums-ui shrink-0 text-[12px] text-[var(--text-subtle)]">
          {timestamp}
        </span>
      )}
      <div className="relative h-[18px] min-w-0 flex-1 overflow-hidden">
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span
            key={captionKey}
            initial={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 10, filter: "blur(3px)" }
            }
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, y: -10, filter: "blur(3px)" }
            }
            transition={{ duration: 0.28, ease: captionEase }}
            className={cn(
              "block h-[18px] leading-[18px] truncate font-sans text-[12px] tabular-nums-ui",
              tone === "error"
                ? "font-medium text-[#ebb0b5]"
                : tone === "ready"
                ? "font-medium text-[var(--text-secondary)]"
                : "text-[var(--text-muted)]"
            )}
          >
            {text}
          </motion.span>
        </AnimatePresence>
      </div>
    </div>
  );
}

/* ===========================
   MATRIX FIELD (6 ORGANIC FLUID BAYER FLOW PATTERNS + IGNITE + GLOW + SHIMMER)
=========================== */

const PITCH = 3;
const CELL = 2;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (v) => (v + 0.5) / 16
);

const MATRIX_LITTLE_ENDIAN = (() => {
  const b = new ArrayBuffer(4);
  new Uint32Array(b)[0] = 0x0a0b0c0d;
  return new Uint8Array(b)[0] === 0x0d;
})();

function packMatrixRgba(r: number, g: number, b: number, a: number): number {
  return MATRIX_LITTLE_ENDIAN
    ? (((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>>
        0
    : (((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | (a & 255)) >>>
        0;
}

function parseCssColorRgb(
  input: string,
  fallback: [number, number, number]
): [number, number, number] {
  const s = input.trim();
  const rgbMatch = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
  }
  if (s.startsWith("#")) {
    let hex = s.slice(1);
    if (hex.length === 3) {
      hex = hex
        .split("")
        .map((ch) => ch + ch)
        .join("");
    }
    if (hex.length >= 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        return [r, g, b];
      }
    }
  }
  return fallback;
}

function buildMatrixShimmerLut(
  rgb: [number, number, number],
  maxWhiteMix = 0.58
): Uint32Array {
  // 8 shimmer bands (0..7) x 32 alpha levels (0..31) = 256 packed RGBA entries (1 KB)
  const lut = new Uint32Array(256);
  for (let band = 0; band < 8; band++) {
    const k = (band / 7) * maxWhiteMix;
    const r = Math.round(rgb[0] + (255 - rgb[0]) * k);
    const g = Math.round(rgb[1] + (255 - rgb[1]) * k);
    const b = Math.round(rgb[2] + (255 - rgb[2]) * k);
    const base = band << 5;
    for (let aIdx = 1; aIdx < 32; aIdx++) {
      lut[base | aIdx] = packMatrixRgba(r, g, b, Math.round((aIdx / 31) * 255));
    }
  }
  return lut;
}

function buildMatrixDimLut(rgb: [number, number, number]): Uint32Array {
  const lut = new Uint32Array(16);
  for (let i = 1; i < 16; i++) {
    lut[i] = packMatrixRgba(rgb[0], rgb[1], rgb[2], Math.round((i / 15) * 255));
  }
  return lut;
}

function hash3(a: number, b: number, c: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

function samplePatternField(
  pattern: MatrixPattern,
  c: number,
  r: number,
  _cols: number,
  _rows: number,
  t: number
): number {
  // All 6 patterns use smooth, continuous domain-warped fluid wave fields
  // (matching the skecher-ui Bayer dithering optical density — no rigid geometric tiles or static noise).
  switch (pattern) {
    case "wave":
      // Reference diagonal liquid current
      return (
        Math.sin(c * 0.22 - t * 5.0 + Math.sin(r * 0.9 + t * 1.3) * 1.4) * 0.5 +
        0.5
      );
    case "braid": {
      // Silky double-ribbon horizontal moire interference
      const warp = Math.sin(c * 0.08 - t * 1.6 + r * 0.24) * 1.75;
      const strandA = Math.sin(c * 0.16 - t * 4.2 + r * 0.52 + warp);
      const strandB = Math.sin(c * 0.14 - t * 3.3 - r * 0.46 - warp * 0.6);
      return (strandA + strandB) * 0.25 + 0.5;
    }
    case "stipple": {
      // Soft multi-octave fluid eddies (organic turbulent drift)
      const w1 = Math.sin(c * 0.19 - t * 4.5 + Math.sin(r * 0.65 - t * 1.7) * 1.55);
      const w2 = Math.sin(c * 0.29 + t * 1.9 + Math.cos(r * 0.82 + c * 0.06 - t * 2.3) * 1.8);
      const w3 = Math.sin(c * 0.11 - r * 0.36 - t * 3.0);
      return (w1 * 0.46 + w2 * 0.34 + w3 * 0.2) * 0.5 + 0.5;
    }
    case "lattice": {
      // Undulating horizontal plasma silk ribbons
      const bend = Math.sin(c * 0.09 - t * 2.1) * 2.1 + Math.cos(c * 0.17 + t * 1.4) * 0.85;
      const stream = Math.sin((r + bend) * 0.72 - t * 1.4);
      const shimmer = Math.sin(c * 0.26 - t * 5.0 + r * 0.34) * 0.35;
      return Math.max(0, Math.min(1, (stream * 0.68 + shimmer) * 0.5 + 0.5));
    }
    case "contour": {
      // Wide sweeping oblique tide swell
      const swell = Math.sin(c * 0.13 - t * 3.8 + Math.sin(r * 0.42 + c * 0.05 - t * 1.1) * 2.05);
      const ripple = Math.sin(c * 0.27 - t * 5.4 - r * 0.48) * 0.32;
      return Math.max(0, Math.min(1, (swell * 0.72 + ripple) * 0.5 + 0.5));
    }
    case "pulse": {
      // Gliding aurora veil currents
      const curtain = Math.sin(c * 0.15 - t * 4.0 + Math.sin(c * 0.06 + t * 1.2) * 2.3);
      const veil = Math.cos(r * 0.44 - Math.sin(c * 0.12 - t * 2.7) * 1.45);
      return Math.max(0, Math.min(1, (curtain * 0.6 + veil * 0.4) * 0.5 + 0.5));
    }
  }
}

function MatrixField({
  accent,
  pattern,
  startedAt,
  percent,
  failed,
  paused = false,
  reduceMotion,
  compact,
  ariaLabel,
}: {
  accent: string;
  pattern: MatrixPattern;
  startedAt: number;
  percent: number | null | undefined;
  failed: boolean;
  paused?: boolean;
  reduceMotion: boolean;
  compact: boolean;
  ariaLabel: string;
}) {
  const { lowPerformanceMode, showMatrixProgressBars, enableAnimations } =
    useVisualPrefs();
  const useCanvas = !lowPerformanceMode && showMatrixProgressBars;
  const effectiveReduceMotion =
    reduceMotion || !enableAnimations || lowPerformanceMode;
  const isStatic = effectiveReduceMotion || paused;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const drawStaticRef = useRef<(() => void) | null>(null);
  const prevStartedAtRef = useRef<number>(startedAt);
  const highWaterPctRef = useRef<number>(
    typeof percent === "number" && Number.isFinite(percent)
      ? Math.max(0, Math.min(100, percent))
      : 0
  );
  const targetPctRef = useRef<number | null>(
    typeof percent === "number" && Number.isFinite(percent) ? percent : null
  );
  const smoothPctRef = useRef<number>(highWaterPctRef.current);

  if (prevStartedAtRef.current !== startedAt) {
    prevStartedAtRef.current = startedAt;
    const init =
      typeof percent === "number" && Number.isFinite(percent)
        ? Math.max(0, Math.min(100, percent))
        : 0;
    highWaterPctRef.current = init;
    smoothPctRef.current = init;
  }

  if (typeof percent === "number" && Number.isFinite(percent)) {
    const clamped = Math.max(0, Math.min(100, percent));
    const monotonic = Math.max(highWaterPctRef.current, clamped);
    highWaterPctRef.current = monotonic;
    targetPctRef.current = monotonic;
  } else {
    targetPctRef.current = null;
  }

  useEffect(() => {
    if (!useCanvas) {
      drawStaticRef.current = null;
      return;
    }
    const canvas = canvasRef.current;
    const wrapper = wrapperRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    // Reused logical 1x ImageData + Uint32Array view & packed LUTs (0 per-frame allocations)
    let width = 0;
    let height = 0;
    let imgData: ImageData | null = null;
    let u32: Uint32Array | null = null;
    let litShimmerLut = buildMatrixShimmerLut([143, 211, 255], 0.58);
    let crestShimmerLut = buildMatrixShimmerLut([220, 232, 245], 0.58);
    let dimLut = buildMatrixDimLut([238, 244, 251]);

    const drawFrame = () => {
      if (width <= 0 || height <= 0 || !imgData || !u32) return;

      const nowMs = Date.now();
      const elapsed = Math.max(0, nowMs - startedAt) / 1000;
      const t = isStatic ? 0 : elapsed;
      const glitchT = isStatic ? 0 : nowMs / 1000;
      const cols = Math.floor(width / PITCH);
      const rows = Math.floor(height / PITCH);
      if (cols <= 0 || rows <= 0) return;

      let progressNorm: number;
      if (targetPctRef.current !== null) {
        const target = targetPctRef.current;
        if (
          isStatic ||
          Math.abs(target - smoothPctRef.current) < 0.15
        ) {
          smoothPctRef.current = target;
        } else {
          smoothPctRef.current += (target - smoothPctRef.current) * 0.18;
        }
        progressNorm = Math.max(0.015, Math.min(1, smoothPctRef.current / 100));
      } else {
        // Organic exponential stage sweep when explicit % is omitted — never drops below high-water mark
        const floorNorm = Math.min(0.95, highWaterPctRef.current / 100);
        const sweep = failed
          ? 0.52
          : paused
          ? smoothPctRef.current > 0
            ? Math.min(0.95, smoothPctRef.current / 100)
            : 0.62
          : effectiveReduceMotion
          ? 0.62
          : Math.min(0.95, 0.96 * (1 - Math.exp(-elapsed / 1.85)));
        progressNorm = Math.max(floorNorm, sweep);
        smoothPctRef.current = progressNorm * 100;
      }

      const front = progressNorm * cols;
      const ignite = isStatic ? -1 : (elapsed / 0.55) * cols;
      const igniteActive = ignite >= 0 && ignite < cols + 8;
      const offsetY = Math.max(
        0,
        Math.floor((height - rows * PITCH + (PITCH - CELL)) / 2)
      );

      // Single native memset clear
      u32.fill(0);

      const sparkleBucket = Math.floor(t * 7);
      const glitchBandBucket = Math.floor(glitchT * 12);
      const glitchCellBucket = Math.floor(glitchT * 10);

      // Inline shimmer sweep state (replaces per-frame createLinearGradient + source-atop pass)
      const shimmerActive = !failed && !isStatic && front > 4;
      const shimmerSpan = front * PITCH;
      const shimmerX = shimmerActive
        ? ((t * 0.68) % 1.55) * (shimmerSpan + 160) - 80
        : -9999;

      for (let c = 0; c < cols; c++) {
        const px = c * PITCH;
        if (px + 1 >= width) break;

        const baseLit = c < front;
        const head = front - c;
        const cMask = c & 3;
        const igniteSpark = igniteActive ? 1 - Math.abs(c - ignite) / 5 : -1;

        let shimmerBandOffset = 0;
        if (shimmerActive && (baseLit || igniteSpark > 0)) {
          const dist = Math.abs(px - shimmerX);
          if (dist < 60) {
            shimmerBandOffset = Math.min(7, Math.round((1 - dist / 60) * 7)) << 5;
          }
        }

        for (let r = 0; r < rows; r++) {
          const py = offsetY + r * PITCH;
          if (py + 1 >= height) break;

          const flow = samplePatternField(pattern, c, r, cols, rows, t);
          const threshold = BAYER[((r & 3) << 2) | cMask];
          let a: number;
          let isLit = baseLit;
          let isCrest = false;

          if (isLit) {
            a = flow > threshold ? 0.72 : 0.2;
            if (head < 6) {
              const headGlow = 1 - head / 6;
              if (headGlow > a) a = headGlow;
              if (head < 2.2) isCrest = true;
            }
          } else {
            a = 0.07;
            if (
              !isStatic &&
              hash3(c, r, sparkleBucket) > 0.985
            ) {
              a = 0.45;
            }
          }

          if (igniteSpark > a) {
            a = igniteSpark;
            isLit = true;
            if (igniteSpark > 0.65) isCrest = true;
          }

          if (failed) {
            const band = hash3(0, r, glitchBandBucket) > 0.8 ? 4 : 0;
            a =
              hash3(c + band, r, glitchCellBucket) > 0.55
                ? a * 1.4
                : a * 0.35;
          }

          if (a <= 0.02) continue;

          let pixel: number;
          if (isLit) {
            const aIdx = a >= 1 ? 31 : (a * 31 + 0.5) | 0;
            if (aIdx <= 0) continue;
            pixel = (isCrest && !failed ? crestShimmerLut : litShimmerLut)[
              shimmerBandOffset | aIdx
            ];
          } else {
            const aIdx = a >= 1 ? 15 : (a * 15 + 0.5) | 0;
            if (aIdx <= 0) continue;
            pixel = dimLut[aIdx];
          }

          // Stamp 2x2 dot directly into Uint32Array (4 writes, 0 canvas draw calls)
          const row0 = py * width + px;
          u32[row0] = pixel;
          u32[row0 + 1] = pixel;
          const row1 = row0 + width;
          u32[row1] = pixel;
          u32[row1 + 1] = pixel;
        }
      }

      // Single putImageData blit per frame
      ctx.putImageData(imgData, 0, 0);
      wrapper?.style.setProperty("--front", `${(front * PITCH).toFixed(1)}px`);
    };

    const resize = () => {
      const nextW = Math.floor(canvas.clientWidth);
      const nextH = Math.floor(canvas.clientHeight);
      if (nextW <= 0 || nextH <= 0) return;

      if (nextW !== width || nextH !== height || !imgData) {
        width = nextW;
        height = nextH;
        canvas.width = width;
        canvas.height = height;
        imgData = ctx.createImageData(width, height);
        u32 = new Uint32Array(imgData.data.buffer);
      }

      canvas.style.color = accent;
      const accentCss = getComputedStyle(canvas).color || accent;
      const baseCss = wrapper
        ? getComputedStyle(wrapper).color || "rgb(238, 244, 251)"
        : "rgb(238, 244, 251)";

      const baseRgb = parseCssColorRgb(baseCss, [238, 244, 251]);
      const accentRgb = failed
        ? baseRgb
        : parseCssColorRgb(accentCss, [143, 211, 255]);
      const crestRgb: [number, number, number] = [
        Math.round(accentRgb[0] + (238 - accentRgb[0]) * 0.68),
        Math.round(accentRgb[1] + (244 - accentRgb[1]) * 0.68),
        Math.round(accentRgb[2] + (251 - accentRgb[2]) * 0.68),
      ];

      litShimmerLut = buildMatrixShimmerLut(accentRgb, 0.58);
      crestShimmerLut = buildMatrixShimmerLut(crestRgb, 0.58);
      dimLut = buildMatrixDimLut(baseRgb);

      if (isStatic) {
        drawFrame();
      }
    };
    resize();
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);

    // Static mode: 1 crisp frame on mount/resize/percent-change, 0% idle CPU, NEVER start rAF
    if (isStatic) {
      drawStaticRef.current = drawFrame;
      drawFrame();
      return () => {
        drawStaticRef.current = null;
        observer?.disconnect();
      };
    }

    drawStaticRef.current = null;
    let frame: number | null = null;
    let lastDraw = performance.now();
    let isInView = true;

    const stopLoop = () => {
      if (frame !== null) {
        cancelAnimationFrame(frame);
        frame = null;
      }
    };

    const tick = (time: number) => {
      frame = null;
      if (document.hidden || !isInView) return;
      // Cap MatrixField cleanly to ~30fps (>= 33ms frame budget)
      if (time - lastDraw >= 33) {
        lastDraw = time;
        drawFrame();
      }
      if (!document.hidden && isInView) {
        frame = requestAnimationFrame(tick);
      }
    };

    const startLoop = () => {
      if (frame === null && !document.hidden && isInView) {
        frame = requestAnimationFrame(tick);
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    const ioTarget = wrapper ?? canvas;
    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              const entry = entries[0];
              if (!entry) return;
              isInView = entry.isIntersecting;
              if (isInView) {
                startLoop();
              } else {
                stopLoop();
              }
            },
            { rootMargin: "80px" }
          )
        : null;
    io?.observe(ioTarget);

    drawFrame();
    startLoop();

    return () => {
      stopLoop();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      observer?.disconnect();
      io?.disconnect();
    };
  }, [
    accent,
    pattern,
    startedAt,
    failed,
    paused,
    isStatic,
    effectiveReduceMotion,
    reduceMotion,
    useCanvas,
    lowPerformanceMode,
    showMatrixProgressBars,
    enableAnimations,
  ]);

  useEffect(() => {
    if (!useCanvas || !isStatic) return;
    drawStaticRef.current?.();
  }, [percent, useCanvas, isStatic]);

  const heightClass = compact ? "h-[42px]" : "h-[56px]";

  if (!useCanvas) {
    const pct =
      typeof percent === "number" && Number.isFinite(percent)
        ? Math.max(4, Math.min(100, percent))
        : 55;
    return (
      <div
        role="progressbar"
        aria-label={ariaLabel}
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
        className="flex h-[26px] items-center rounded-[9px] border border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-2.5"
      >
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-canvas)]">
          <div
            className={cn(
              "h-full rounded-full",
              !effectiveReduceMotion && "transition-[width] duration-200"
            )}
            style={{
              width: `${pct}%`,
              backgroundColor: failed ? "#d4787e" : accent,
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={
        typeof percent === "number" && Number.isFinite(percent)
          ? Math.round(percent)
          : undefined
      }
      className={cn(
        "relative overflow-hidden rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-recessed)]",
        heightClass
      )}
    >
      <div
        ref={wrapperRef}
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-[3px] overflow-hidden rounded-[7px]",
          "[mask-image:linear-gradient(to_right,black_calc(100%-22px),transparent)]",
          failed ? "text-[#d4787e]" : "text-[var(--text-primary)]"
        )}
      >
        {!failed && (
          <span
            className="absolute top-1/2 h-16 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-55 blur-xl"
            style={{
              left: "var(--front, 0px)",
              background: `radial-gradient(closest-side, ${accent}, transparent)`,
            }}
          />
        )}
        <canvas
          ref={canvasRef}
          className="relative block size-full"
          style={{ imageRendering: "pixelated" }}
        />
      </div>
    </div>
  );
}

/* ===========================
   INDIVIDUAL DECK CARD WITH 3D SPRING CHOREOGRAPHY
=========================== */

function DeckStageCard({
  stage,
  stageIndex,
  depth,
  topOffset,
  cardHeightPx,
  peekTopPx,
  peekBottomPx,
  compact,
  nowMs,
  reduceMotion,
  paused,
  onTogglePause,
  onCancel,
  isHoveredTab,
  isSelectedTab,
  inspectedStage,
  onSelectTab,
  onHoverTab,
}: {
  stage: SetupDeckStage;
  stageIndex: number;
  depth: number;
  topOffset: number;
  cardHeightPx: number;
  peekTopPx: number;
  peekBottomPx: number;
  compact: boolean;
  nowMs: number;
  reduceMotion: boolean;
  paused: boolean;
  onTogglePause?: () => void;
  onCancel?: () => void;
  isHoveredTab: boolean;
  isSelectedTab: boolean;
  inspectedStage: SetupDeckStage | null;
  onSelectTab: (id: string) => void;
  onHoverTab: (id: string | null) => void;
}) {
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const prevDepthRef = useRef(depth);
  const isCompleted = depth < 0;
  const isFront = depth === 0;
  const isUpcoming = depth > 0;
  const isError = stage.status === "error";
  const isHidden = depth < -MAX_DEPTH || depth > MAX_DEPTH;

  useEffect(() => {
    const prev = prevDepthRef.current;
    prevDepthRef.current = depth;
    if (reduceMotion || prev === depth || !scope.current) return;
    if (prev === 0 && depth < 0) {
      void animate(
        scope.current,
        { y: [0, -14, 0], scale: [1, 1.03, 1], rotateX: [0, 14, 0] },
        { duration: 0.7, times: [0, 0.32, 1], ease: gentleEase }
      );
    } else if (prev > 0 && depth === 0) {
      void animate(
        scope.current,
        { rotateX: [-18, 0], scale: [0.95, 1] },
        settleSpring
      );
    }
  }, [depth, reduceMotion, animate, scope]);

  const clamped = Math.max(-MAX_DEPTH, Math.min(MAX_DEPTH, depth));
  const hoverLift = isCompleted && (isHoveredTab || isSelectedTab) ? 3 : 0;

  const slot =
    depth < 0
      ? {
          y: topOffset + clamped * peekTopPx - hoverLift,
          scale: 1 + clamped * 0.036,
          opacity: depth < -MAX_DEPTH ? 0 : Math.max(0.64, 0.97 + clamped * 0.09),
        }
      : {
          y: topOffset + clamped * peekBottomPx,
          scale: 1 - clamped * 0.04,
          opacity: depth > MAX_DEPTH ? 0 : 1 - clamped * 0.14,
        };

  const delay =
    depth === 0
      ? 0.06
      : depth > 0
      ? 0.06 + depth * 0.05
      : (-depth - 1) * 0.04;

  const activeAccent = isError ? "#d4787e" : stage.accent;
  const liveElapsedSec =
    stage.status === "active" && stage.startedAtMs
      ? Math.max(0, (nowMs - stage.startedAtMs) / 1000)
      : stage.durationSec ?? 0;
  const elapsedWholeSec =
    Number.isFinite(liveElapsedSec) && liveElapsedSec > 0
      ? Math.floor(liveElapsedSec)
      : 0;
  const elapsedMins = Math.floor(elapsedWholeSec / 60);
  const elapsedRemSec = elapsedWholeSec % 60;

  const footerTimestamp =
    isFront && inspectedStage
      ? inspectedStage.timestamp ?? stage.timestamp
      : stage.timestamp;
  const footerMessage =
    isFront && inspectedStage
      ? `${cleanSummaryLabel(inspectedStage.label)} — ${
          inspectedStage.logLine ??
          `Completed in ${formatTabDuration(inspectedStage.durationSec)}`
        }`
      : stage.logLine || `${stage.label}…`;

  const loaderVariant = inferPixelLoaderVariant(
    stage.icon,
    stage.logLine,
    stage.label
  );
  const pattern = MATRIX_PATTERNS[stageIndex % MATRIX_PATTERNS.length];

  return (
    <motion.li
      initial={false}
      animate={slot}
      transition={reduceMotion ? instantTransition : { ...cardSpring, delay }}
      style={{
        height: cardHeightPx,
        zIndex: 20 - Math.abs(clamped),
        originY: depth < 0 ? 0 : 1,
        perspective: 900,
        pointerEvents: isHidden || isUpcoming ? "none" : "auto",
      }}
      className="absolute inset-x-0 top-0 list-none"
    >
      <div
        ref={scope}
        role={isCompleted && !isHidden ? "button" : undefined}
        tabIndex={isCompleted && !isHidden ? 0 : undefined}
        aria-pressed={isCompleted && !isHidden ? isSelectedTab : undefined}
        onClick={isCompleted ? () => onSelectTab(stage.id) : undefined}
        onKeyDown={
          isCompleted
            ? (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectTab(stage.id);
                }
              }
            : undefined
        }
        onMouseEnter={isCompleted ? () => onHoverTab(stage.id) : undefined}
        onMouseLeave={isCompleted ? () => onHoverTab(null) : undefined}
        style={{ transformOrigin: depth < 0 ? "50% 0%" : "50% 100%" }}
        className={cn(
          "relative flex h-full flex-col justify-between overflow-hidden rounded-[14px] border transition-[box-shadow,border-color,background-color] duration-300",
          compact ? "px-3.5 py-2.5" : "px-4 py-3",
          isCompleted && "cursor-pointer",
          isFront && isError
            ? "bg-[var(--bg-surface)] border-[#d4787e]/50 shadow-[inset_0_1px_0_var(--surface-highlight),0_18px_38px_-10px_rgba(2,4,10,0.72)]"
            : isFront
            ? "bg-[var(--bg-surface)] border-[var(--border-strong)] shadow-[inset_0_1px_0_rgba(230,244,255,0.09),0_18px_40px_-10px_rgba(2,4,10,0.72)]"
            : isUpcoming
            ? "bg-[var(--bg-sidebar)] border-[var(--border-hairline)] shadow-[0_8px_18px_-6px_rgba(2,4,10,0.52)]"
            : isSelectedTab
            ? "bg-[var(--bg-elevated)] border-[var(--border-strong)] shadow-[inset_0_1px_0_rgba(230,244,255,0.08),0_-2px_12px_rgba(2,4,10,0.38)]"
            : "bg-[var(--bg-elevated)] border-[var(--border-strong)]/65 shadow-[inset_0_1px_0_var(--surface-highlight),0_-2px_10px_rgba(2,4,10,0.3)]"
        )}
      >
        {stage.status === "done" && (
          <DoneSweep
            accent={activeAccent}
            reduceMotion={reduceMotion}
            sweepKey={`${stage.id}-done`}
          />
        )}

        {/* Header Row — visible both when front AND as the peeking tab when stacked above */}
        <div
          className={cn(
            "relative z-10 flex min-h-[20px] items-center justify-between gap-3 transition-opacity duration-300",
            !isFront && !isSelectedTab && !isHoveredTab && "opacity-75"
          )}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <StageGlyph
              icon={stage.icon}
              color={activeAccent}
              muted={isCompleted && !isSelectedTab && !isHoveredTab}
              error={isError}
            />
            <span
              className={cn(
                "truncate font-sans font-medium leading-tight tracking-[-0.015em] transition-colors duration-200",
                isFront ? "text-[13.5px]" : "text-[12.5px]",
                isError
                  ? "text-[#ebb0b5]"
                  : isFront
                  ? "text-[var(--text-primary)]"
                  : isSelectedTab || isHoveredTab
                  ? "text-[var(--text-secondary)]"
                  : "text-[var(--text-muted)]"
              )}
            >
              {stage.label}
            </span>
          </div>

          <div className="relative flex shrink-0 items-center gap-2">
            <AnimatePresence initial={false} mode="popLayout">
              {isFront ? (
                <motion.span
                  key="timer"
                  initial={{ opacity: 0, filter: "blur(3px)" }}
                  animate={{ opacity: 1, filter: "blur(0px)" }}
                  exit={{
                    opacity: 0,
                    filter: "blur(3px)",
                    transition: { duration: 0.12 },
                  }}
                  transition={{ duration: 0.24, delay: 0.12 }}
                  className="flex items-center gap-2 font-sans text-[12px] tabular-nums-ui"
                >
                  <span
                    className={
                      isError
                        ? "text-[#ebb0b5]"
                        : "text-[var(--text-secondary)]"
                    }
                  >
                    {elapsedWholeSec < 60 ? (
                      <NumberFlow
                        value={elapsedWholeSec}
                        suffix="s"
                        animated={!reduceMotion}
                      />
                    ) : (
                      <>
                        <NumberFlow
                          value={elapsedMins}
                          suffix="m "
                          animated={!reduceMotion}
                        />
                        <NumberFlow
                          value={elapsedRemSec}
                          format={{ minimumIntegerDigits: 2 }}
                          suffix="s"
                          animated={!reduceMotion}
                        />
                      </>
                    )}
                  </span>
                  {isError ? (
                    <span className="inline-flex h-4 w-4 items-center justify-center text-[#d4787e]">
                      <X className="h-3.5 w-3.5 stroke-[2.2]" />
                    </span>
                  ) : (
                    <PixelLoader
                      variant={loaderVariant}
                      size={14}
                      color={activeAccent}
                      paused={reduceMotion || paused}
                    />
                  )}
                  {stage.status === "active" && (onTogglePause || onCancel) && (
                    <span className="ml-0.5 flex shrink-0 items-center gap-0.5 border-l border-white/[0.08] pl-1.5">
                      {onTogglePause && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTogglePause();
                          }}
                          aria-label={paused ? "Resume" : "Pause"}
                          title={paused ? "Resume" : "Pause"}
                          className="btn-press inline-flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:bg-white/[0.08] hover:text-[var(--text-primary)]"
                        >
                          {paused ? (
                            <Play className="h-2.5 w-2.5 translate-x-[0.5px] fill-current" />
                          ) : (
                            <PauseBarsIcon className="h-2.5 w-2.5" />
                          )}
                        </button>
                      )}
                      {onCancel && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onCancel();
                          }}
                          aria-label="Cancel & clean up"
                          title="Cancel & clean up"
                          className="btn-press inline-flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      )}
                    </span>
                  )}
                </motion.span>
              ) : isCompleted ? (
                <motion.span
                  key="duration"
                  initial={{ opacity: 0, filter: "blur(3px)" }}
                  animate={{ opacity: 1, filter: "blur(0px)" }}
                  transition={{ duration: 0.28, delay: 0.18 }}
                  className="font-sans text-[11.5px] text-[var(--text-subtle)] tabular-nums-ui"
                >
                  {isSkippedStage(stage)
                    ? "Skipped"
                    : formatTabDuration(stage.durationSec)}
                </motion.span>
              ) : null}
            </AnimatePresence>
          </div>
        </div>

        {/* Front Body: MatrixField + Animated CaptionLine */}
        <AnimatePresence initial={false}>
          {isFront ? (
            <motion.div
              key={`${stage.id}-body`}
              initial={
                reduceMotion
                  ? { opacity: 0 }
                  : { opacity: 0, y: 10, filter: "blur(6px)" }
              }
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{
                opacity: 0,
                y: -6,
                filter: "blur(4px)",
                transition: { duration: 0.15, ease: "easeIn" },
              }}
              transition={{
                duration: 0.36,
                delay: reduceMotion ? 0 : 0.16,
                ease: gentleEase,
              }}
              className="relative z-10 flex flex-1 flex-col justify-between pt-2"
            >
              <MatrixField
                accent={activeAccent}
                pattern={pattern}
                startedAt={stage.startedAtMs ?? nowMs}
                percent={stage.progress}
                failed={isError}
                paused={paused && stage.status === "active"}
                reduceMotion={reduceMotion}
                compact={compact}
                ariaLabel={stage.label}
              />
              <CaptionLine
                timestamp={footerTimestamp}
                text={footerMessage}
                tone={isError ? "error" : "muted"}
                captionKey={`${stage.id}:${inspectedStage?.id ?? "live"}:${captionTransitionSignature(footerMessage)}`}
                reduceMotion={reduceMotion}
                className="mt-2.5"
              />
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </motion.li>
  );
}

/* ===========================
   MAIN STACKED 3D SETUP DECK CARD
=========================== */

export function SetupDeckCard({
  stages,
  compact = false,
  className,
  paused = false,
  onTogglePause,
  onCancel,
}: SetupDeckCardProps) {
  const { lowPerformanceMode, enableAnimations } = useVisualPrefs();
  const osReducedMotion = useReducedMotion() ?? false;
  const reduceMotion =
    osReducedMotion || !enableAnimations || lowPerformanceMode;

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [inspectedStageId, setInspectedStageId] = useState<string | null>(null);
  const [hoveredTabId, setHoveredTabId] = useState<string | null>(null);

  const hasActiveStage = stages.some((s) => s.status === "active");

  useEffect(() => {
    if (!hasActiveStage || paused) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 100);
    return () => window.clearInterval(id);
  }, [hasActiveStage, paused]);

  const {
    workStages,
    terminalStage,
    activeIdx,
    isSummaryDone,
    totalDurationSec,
  } = useMemo(() => {
    const lastStage = stages[stages.length - 1];
    const hasTerminalDoneSlot =
      lastStage?.id === "done" || lastStage?.icon === "done";
    const work = hasTerminalDoneSlot ? stages.slice(0, -1) : stages;
    const terminal = hasTerminalDoneSlot ? lastStage : null;

    const runningIdx = work.findIndex(
      (s) => s.status === "active" || s.status === "error"
    );
    if (runningIdx >= 0) {
      return {
        workStages: work,
        terminalStage: terminal,
        activeIdx: runningIdx,
        isSummaryDone: false,
        totalDurationSec: 0,
      };
    }

    const allWorkDone = work.length > 0 && work.every((s) => s.status === "done");
    const summaryDone =
      allWorkDone && (!terminal || terminal.status === "done");

    if (!summaryDone) {
      const firstPending = work.findIndex((s) => s.status === "pending");
      const fallbackIdx =
        firstPending >= 0 ? firstPending : Math.max(0, work.length - 1);
      return {
        workStages: work,
        terminalStage: terminal,
        activeIdx: fallbackIdx,
        isSummaryDone: false,
        totalDurationSec: 0,
      };
    }

    const total = work.reduce(
      (acc, s) => acc + (isSkippedStage(s) ? 0 : s.durationSec ?? 0.2),
      0
    );
    return {
      workStages: work,
      terminalStage: terminal,
      activeIdx: work.length,
      isSummaryDone: true,
      totalDurationSec: Math.max(0.1, total),
    };
  }, [stages]);

  useEffect(() => {
    setInspectedStageId(null);
  }, [activeIdx, isSummaryDone]);

  const cardHeightPx = compact ? 124 : 144;
  const peekTopPx = compact ? 31 : 34;
  const peekBottomPx = 8;

  const focus = isSummaryDone ? workStages.length : activeIdx;
  const topOffset = peekTopPx * Math.min(MAX_DEPTH, focus);
  const visibleUpcomingCount = isSummaryDone
    ? 0
    : Math.min(MAX_DEPTH, Math.max(0, workStages.length - 1 - focus));

  const completedWorkStages = useMemo(
    () => workStages.filter((s) => !isSkippedStage(s)),
    [workStages]
  );
  const skippedCount = workStages.length - completedWorkStages.length;

  const [readyCardRef, readyBounds] = useMeasure({ offsetSize: true });
  const minReadyHeightPx = compact ? 118 : 132;

  // Fallback estimate before ResizeObserver fires on first frame; once measured,
  // useMeasure drives the exact deck container height with zero clipping.
  const readyCardFallbackHeightPx = useMemo(() => {
    if (!isSummaryDone) return cardHeightPx;
    if (completedWorkStages.length <= 2) return minReadyHeightPx;
    if (completedWorkStages.length <= 4) return compact ? 136 : 148;
    const extraRows = Math.ceil((completedWorkStages.length - 4) / 2);
    return (compact ? 136 : 148) + extraRows * 26;
  }, [isSummaryDone, completedWorkStages.length, cardHeightPx, compact, minReadyHeightPx]);

  const measuredReadyHeightPx =
    isSummaryDone && readyBounds.height > 0
      ? Math.max(minReadyHeightPx, Math.ceil(readyBounds.height))
      : readyCardFallbackHeightPx;

  const totalHeight =
    topOffset +
    (isSummaryDone ? measuredReadyHeightPx : cardHeightPx) +
    visibleUpcomingCount * peekBottomPx +
    6;

  const inspectedStage = inspectedStageId
    ? workStages.find((s) => s.id === inspectedStageId) ?? null
    : null;

  const readyCaptionText = useMemo(() => {
    if (inspectedStage) {
      return `${cleanSummaryLabel(inspectedStage.label)} — ${
        inspectedStage.logLine ??
        `Completed in ${formatTabDuration(inspectedStage.durationSec)}`
      }`;
    }
    const base =
      terminalStage?.logLine ||
      `Ready in ${formatTabDuration(totalDurationSec)}`;
    if (skippedCount > 0 && !/skip/i.test(base)) {
      return `${base} · ${skippedCount} skipped`;
    }
    return base;
  }, [inspectedStage, terminalStage?.logLine, totalDurationSec, skippedCount]);

  if (stages.length === 0) return null;

  return (
    <div className={cn("mx-auto w-full max-w-[540px] select-none", className)}>
      <motion.div
        initial={false}
        animate={{ height: totalHeight }}
        transition={reduceMotion ? instantTransition : deckSpring}
        className="relative w-full"
      >
        <ol
          aria-label="Setup progress"
          className="m-0 list-none p-0"
        >
          {workStages.map((stage, idx) => (
            <DeckStageCard
              key={stage.id}
              stage={stage}
              stageIndex={idx}
              depth={idx - focus}
              topOffset={topOffset}
              cardHeightPx={cardHeightPx}
              peekTopPx={peekTopPx}
              peekBottomPx={peekBottomPx}
              compact={compact}
              nowMs={nowMs}
              reduceMotion={reduceMotion}
              paused={paused}
              onTogglePause={onTogglePause}
              onCancel={onCancel}
              isHoveredTab={hoveredTabId === stage.id}
              isSelectedTab={inspectedStageId === stage.id}
              inspectedStage={inspectedStage}
              onSelectTab={(id) =>
                setInspectedStageId((prev) => (prev === id ? null : id))
              }
              onHoverTab={setHoveredTabId}
            />
          ))}
        </ol>

        {/* Clean, borderless, wrapping Ready Summary Card */}
        <AnimatePresence>
          {isSummaryDone ? (
            <motion.div
              ref={readyCardRef}
              key="ready-summary-card"
              initial={
                reduceMotion
                  ? false
                  : { y: topOffset + 52, opacity: 0, scale: 0.94, rotateX: -16 }
              }
              animate={{ y: topOffset, opacity: 1, scale: 1, rotateX: 0 }}
              exit={{ opacity: 0, transition: { duration: 0.15 } }}
              transition={
                reduceMotion ? instantTransition : { ...settleSpring, delay: 0.1 }
              }
              style={{
                minHeight: minReadyHeightPx,
                originY: 1,
                transformPerspective: 900,
              }}
              className={cn(
                "surface-dot-grid absolute inset-x-0 top-0 z-[25] flex flex-col justify-between overflow-hidden rounded-[14px] border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[inset_0_1px_0_rgba(230,244,255,0.09),0_20px_42px_-12px_rgba(2,4,10,0.74)]",
                compact ? "px-3.5 py-2.5" : "px-4 py-3"
              )}
            >
              {/* Ready Header */}
              <div className="relative z-10 flex min-h-[22px] items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <DeployedBadge
                    colors={completedWorkStages.map((s) => s.accent)}
                    reduceMotion={reduceMotion}
                  />
                  <motion.span
                    initial={
                      reduceMotion
                        ? false
                        : { opacity: 0, x: -6, filter: "blur(4px)" }
                    }
                    animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
                    transition={{
                      duration: 0.36,
                      delay: BADGE_DELAY + 0.18,
                      ease: gentleEase,
                    }}
                    className="font-sans text-[13.5px] font-medium tracking-[-0.015em] text-[var(--text-primary)]"
                  >
                    {terminalStage?.label || "Ready"}
                  </motion.span>
                  {completedWorkStages.length > 0 && (
                    <span className="font-mono-tech text-[10.5px] text-[var(--text-subtle)] tabular-nums-ui shrink-0">
                      <NumberFlow
                        value={completedWorkStages.length}
                        animated={!reduceMotion}
                      />
                      /{workStages.length}
                    </span>
                  )}
                </div>
                <span className="font-sans text-[11.5px] text-[var(--text-muted)] tabular-nums-ui shrink-0">
                  {totalDurationSec < 10 ? (
                    <NumberFlow
                      value={Number(totalDurationSec.toFixed(1))}
                      format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
                      suffix="s"
                      animated={!reduceMotion}
                    />
                  ) : totalDurationSec < 60 ? (
                    <NumberFlow
                      value={Math.round(totalDurationSec)}
                      suffix="s"
                      animated={!reduceMotion}
                    />
                  ) : (
                    formatTabDuration(totalDurationSec)
                  )}
                </span>
              </div>

              {/* Clean borderless wrapping completed items strip (zero clipping, zero dead space) */}
              {completedWorkStages.length > 0 && (
                <div
                  className={cn(
                    "relative z-10 my-2 border-y border-[var(--border-hairline)] py-2",
                    completedWorkStages.length > 2
                      ? "grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5"
                      : "flex flex-wrap items-center gap-x-4 gap-y-1.5"
                  )}
                >
                  {completedWorkStages.map((s, i) => {
                    const selected = inspectedStageId === s.id;
                    const label = cleanSummaryLabel(s.label);
                    return (
                      <motion.button
                        key={s.id}
                        type="button"
                        initial={
                          reduceMotion
                            ? false
                            : { opacity: 0, y: 6, filter: "blur(3px)" }
                        }
                        animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                        transition={{
                          duration: 0.3,
                          delay: 0.24 + i * 0.045,
                          ease: gentleEase,
                        }}
                        onClick={() =>
                          setInspectedStageId((prev) =>
                            prev === s.id ? null : s.id
                          )
                        }
                        className={cn(
                          "group/item inline-flex min-w-0 items-center justify-between gap-2 rounded-md px-1.5 py-0.5 text-left font-sans text-[12px] transition-colors duration-150",
                          selected
                            ? "bg-white/[0.06] text-[var(--text-primary)]"
                            : "text-[var(--text-secondary)] hover:bg-white/[0.035] hover:text-[var(--text-primary)]"
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 shrink-0 rounded-full opacity-85"
                            style={{ backgroundColor: s.accent }}
                          />
                          <span className="truncate font-normal">{label}</span>
                        </span>
                        <span className="shrink-0 font-sans text-[11px] text-[var(--text-subtle)] tabular-nums-ui">
                          {formatTabDuration(s.durationSec)}
                        </span>
                      </motion.button>
                    );
                  })}
                </div>
              )}

              {/* Ready Footer Caption */}
              <CaptionLine
                timestamp={
                  inspectedStage?.timestamp ?? terminalStage?.timestamp
                }
                text={readyCaptionText}
                tone="ready"
                captionKey={`ready:${inspectedStage?.id ?? "summary"}:${readyCaptionText}`}
                reduceMotion={reduceMotion}
                className="relative z-10"
              />
            </motion.div>
          ) : null}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}

/* ===========================
   STAGE FACTORIES & LIVE EVENT HOOK
=========================== */

export function createInstallStages(includeMigrate: boolean): SetupDeckStage[] {
  const now = Date.now();
  const ts = formatClockTimestamp();
  const stages: SetupDeckStage[] = [
    {
      id: "preparing",
      label: "Preparing",
      accent: "#7e97b8", // Halcyon mineral slate-blue
      icon: "prepare",
      status: "active",
      startedAtMs: now,
      progress: null,
      logLine: "Creating Halcyon workspace folders and runner scaffold…",
      timestamp: ts,
    },
  ];
  if (includeMigrate) {
    stages.push({
      id: "migrating",
      label: "Migrating",
      accent: "#a893c7", // warm amethyst
      icon: "migrate",
      status: "pending",
    });
  }
  stages.push(
    {
      id: "installing",
      label: "Installing",
      accent: "#c9889e", // dusty rose-quartz
      icon: "install",
      status: "pending",
    },
    {
      id: "registering",
      label: "Registering",
      accent: "#d6b46a", // warm Halcyon brass-gold
      icon: "register",
      status: "pending",
    },
    {
      id: "done",
      label: "Ready",
      accent: "#82be90", // sage mineral green
      icon: "done",
      status: "pending",
    }
  );
  return stages;
}

export function createUninstallStages(): SetupDeckStage[] {
  const now = Date.now();
  const ts = formatClockTimestamp();
  return [
    {
      id: "stopping",
      label: "Stopping",
      accent: "#7e97b8",
      icon: "prepare",
      status: "active",
      startedAtMs: now,
      progress: null,
      logLine: "Closing background Halcyon processes…",
      timestamp: ts,
    },
    {
      id: "registering",
      label: "Unregistering",
      accent: "#d6b46a",
      icon: "register",
      status: "pending",
    },
    {
      id: "cleanup",
      label: "Cleaning up",
      accent: "#d4787e",
      icon: "cleanup",
      status: "pending",
    },
  ];
}

/**
 * Subscribe a `SetupDeckStage[]` array to live backend `activity:progress` events
 * matching `activityKey`, with smooth per-stage pacing so even sub-100ms filesystem steps
 * visibly sweep their matrix and glide cleanly up into the deck stack.
 */
export function useActivityDeck(
  activityKey: string,
  active: boolean,
  stages: SetupDeckStage[],
  setStages: React.Dispatch<React.SetStateAction<SetupDeckStage[]>>
) {
  const queueRef = useRef<
    Array<{ stageId: string; message: string; ts: string; realAtMs: number }>
  >([]);
  const stagesRef = useRef<SetupDeckStage[]>(stages);
  stagesRef.current = stages;
  const highestQueuedIdxRef = useRef<number>(0);
  const lastAdvanceRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const drainResolversRef = useRef<Array<() => void>>([]);
  const unlistenRef = useRef<(() => void) | null>(null);
  const listenerPromiseRef = useRef<Promise<void> | null>(null);
  const listenerSessionRef = useRef<number>(0);
  const STAGE_MIN_DWELL_MS = 650;

  const flushDrainResolvers = useCallback(() => {
    const resolvers = drainResolversRef.current.splice(0);
    for (const resolve of resolvers) {
      resolve();
    }
  }, []);

  const applyImmediate = useCallback(
    (stageId: string, message: string, ts: string, realAtMs: number) => {
      const displayNow = Date.now();
      setStages((prev) => {
        const targetIdx = prev.findIndex((s) => s.id === stageId);
        if (targetIdx < 0) return prev;
        return prev.map((s, idx) => {
          if (idx < targetIdx) {
            const dur =
              s.status === "done" && typeof s.durationSec === "number"
                ? s.durationSec
                : s.startedAtMs
                ? Math.max(0.1, (realAtMs - s.startedAtMs) / 1000)
                : 0.2;
            return { ...s, status: "done", durationSec: dur, progress: 100 };
          }
          if (idx === targetIdx) {
            const isTerminalDone = stageId === "done";
            return {
              ...s,
              status: isTerminalDone ? "done" : "active",
              startedAtMs:
                s.status === "active" ? s.startedAtMs ?? displayNow : displayNow,
              durationSec: isTerminalDone
                ? s.startedAtMs
                  ? Math.max(0.1, (realAtMs - s.startedAtMs) / 1000)
                  : 0.2
                : s.durationSec,
              progress: isTerminalDone ? 100 : null,
              logLine: message || s.logLine,
              timestamp: ts,
            };
          }
          return s;
        });
      });
    },
    [setStages]
  );

  const drainQueue = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const next = queueRef.current.shift();
    if (!next) {
      flushDrainResolvers();
      return;
    }

    applyImmediate(next.stageId, next.message, next.ts, next.realAtMs);
    lastAdvanceRef.current = Date.now();

    if (queueRef.current.length > 0) {
      timerRef.current = window.setTimeout(drainQueue, STAGE_MIN_DWELL_MS);
    } else {
      flushDrainResolvers();
    }
  }, [applyImmediate, flushDrainResolvers]);

  const enqueueStageEvent = useCallback(
    (stageId: string, message: string) => {
      const now = Date.now();
      const ts = formatClockTimestamp();
      const currentStages = stagesRef.current;
      const targetIdx = currentStages.findIndex((s) => s.id === stageId);

      if (targetIdx > highestQueuedIdxRef.current + 1) {
        for (let i = highestQueuedIdxRef.current + 1; i < targetIdx; i++) {
          const mid = currentStages[i];
          if (!mid) continue;
          const alreadyQueued = queueRef.current.some(
            (q) => q.stageId === mid.id
          );
          if (!alreadyQueued && mid.status !== "done") {
            queueRef.current.push({
              stageId: mid.id,
              message: mid.logLine || `${mid.label}…`,
              ts,
              realAtMs: now,
            });
          }
        }
      }
      if (targetIdx > highestQueuedIdxRef.current) {
        highestQueuedIdxRef.current = targetIdx;
      }

      const tail = queueRef.current[queueRef.current.length - 1];
      if (tail && tail.stageId === stageId) {
        tail.message = message || tail.message;
        tail.ts = ts;
        return;
      }
      queueRef.current.push({ stageId, message, ts, realAtMs: now });

      if (timerRef.current === null) {
        const sinceLast = now - lastAdvanceRef.current;
        const waitMs =
          lastAdvanceRef.current === 0
            ? 0
            : Math.max(0, STAGE_MIN_DWELL_MS - sinceLast);
        if (waitMs === 0) {
          drainQueue();
        } else {
          timerRef.current = window.setTimeout(drainQueue, waitMs);
        }
      }
    },
    [drainQueue]
  );

  const attachListener = useCallback((): Promise<void> => {
    if (listenerPromiseRef.current) return listenerPromiseRef.current;
    queueRef.current = [];
    highestQueuedIdxRef.current = 0;
    lastAdvanceRef.current = Date.now();
    const session = ++listenerSessionRef.current;
    const p = onActivityProgress((ev) => {
      if (listenerSessionRef.current !== session || ev.key !== activityKey)
        return;
      enqueueStageEvent(ev.stage, ev.message);
    })
      .then((fn) => {
        if (listenerSessionRef.current !== session) {
          fn();
        } else {
          unlistenRef.current = fn;
        }
      })
      .catch(() => {});
    listenerPromiseRef.current = p;
    return p;
  }, [activityKey, enqueueStageEvent]);

  const detachListener = useCallback(() => {
    listenerSessionRef.current += 1;
    if (unlistenRef.current) {
      unlistenRef.current();
      unlistenRef.current = null;
    }
    listenerPromiseRef.current = null;
  }, []);

  useEffect(() => {
    if (!active) {
      detachListener();
      return;
    }
    attachListener();
    return () => {
      detachListener();
    };
  }, [active, attachListener, detachListener]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      detachListener();
      flushDrainResolvers();
    };
  }, [detachListener, flushDrainResolvers]);

  const ensureReady = useCallback(async () => {
    await attachListener();
  }, [attachListener]);

  const waitForDrain = useCallback((extraHoldMs = 0): Promise<void> => {
    const finish = (resolve: () => void) => {
      if (extraHoldMs > 0) {
        window.setTimeout(resolve, extraHoldMs);
      } else {
        resolve();
      }
    };
    if (queueRef.current.length === 0 && timerRef.current === null) {
      return new Promise((resolve) => finish(resolve));
    }
    return new Promise((resolve) => {
      drainResolversRef.current.push(() => finish(resolve));
    });
  }, []);

  const markError = useCallback(
    (errMsg: string) => {
      queueRef.current = [];
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const ts = formatClockTimestamp();
      setStages((prev) => {
        const idx = prev.findIndex((s) => s.status === "active");
        const target = idx >= 0 ? idx : prev.length - 1;
        return prev.map((s, i) =>
          i === target
            ? { ...s, status: "error", logLine: errMsg, timestamp: ts }
            : s
        );
      });
      flushDrainResolvers();
    },
    [setStages, flushDrainResolvers]
  );

  const markAllDone = useCallback(
    (message: string) => {
      enqueueStageEvent("done", message);
    },
    [enqueueStageEvent]
  );

  return { stages, markError, markAllDone, ensureReady, waitForDrain };
}
