import { memo, useCallback, useState } from "react";
import { useVisibleInterval } from "../lib/liveStores";
import { useVisualPrefs } from "../lib/preferences";
import { cn } from "../lib/utils";

export type PixelLoaderVariant =
  | "downloading"
  | "extracting"
  | "configuring"
  | "verifying"
  | "searching"
  | "thinking";

export interface PixelLoaderProps {
  variant?: PixelLoaderVariant;
  /** Rendered width/height in px (default 14). */
  size?: number;
  /** Foreground fill color (defaults to currentColor). */
  color?: string;
  /** Pause frame cycling (also auto-pauses when animations are disabled or tab hidden). */
  paused?: boolean;
  className?: string;
  ariaLabel?: string;
}

/**
 * 7x7 pixel-matrix frame encoding:
 *   '.' = empty (0)
 *   '1' = faint trail (0.28)
 *   '2' = medium pixel (0.62)
 *   '3' = bright core (1.0)
 * Inspired by crisp 7x7 obsidian micro-glyph loaders.
 */
const FRAME_SETS: Record<
  Exclude<PixelLoaderVariant, "searching">,
  { intervalMs: number; frames: readonly string[] }
> = {
  // Pulsing / rotating 4-point pixel sparkle cross
  thinking: {
    intervalMs: 145,
    frames: [
      [
        "...1...",
        "...2...",
        "..232..",
        "1233321",
        "..232..",
        "...2...",
        "...1...",
      ].join(""),
      [
        ".......",
        ".1.2.1.",
        "..333..",
        ".23232.",
        "..333..",
        ".1.2.1.",
        ".......",
      ].join(""),
      [
        "...2...",
        "..131..",
        ".12321.",
        "2333332",
        ".12321.",
        "..131..",
        "...2...",
      ].join(""),
      [
        ".1...1.",
        "..2.2..",
        "..232..",
        "..333..",
        "..232..",
        "..2.2..",
        ".1...1.",
      ].join(""),
    ],
  },

  // Cascading downward pixel chevron waterfall
  downloading: {
    intervalMs: 125,
    frames: [
      [
        "...3...",
        "..232..",
        ".1.3.1.",
        "...2...",
        "...1...",
        ".......",
        ".12221.",
      ].join(""),
      [
        "...2...",
        "...3...",
        "..232..",
        ".1.3.1.",
        "...2...",
        "...1...",
        ".12321.",
      ].join(""),
      [
        "...1...",
        "...2...",
        "...3...",
        "..232..",
        ".1.3.1.",
        "...2...",
        ".23332.",
      ].join(""),
      [
        ".......",
        "...1...",
        "...2...",
        "...3...",
        "..232..",
        ".1.3.1.",
        ".23332.",
      ].join(""),
      [
        "...2...",
        "...1...",
        ".......",
        "...1...",
        "..121..",
        "..232..",
        ".12321.",
      ].join(""),
    ],
  },

  // Unfolding / radiating pixel crate burst
  extracting: {
    intervalMs: 140,
    frames: [
      [
        ".......",
        ".......",
        "..222..",
        "..232..",
        "..222..",
        ".......",
        ".......",
      ].join(""),
      [
        ".......",
        ".2...2.",
        "..323..",
        "..212..",
        "..323..",
        ".2...2.",
        ".......",
      ].join(""),
      [
        "3..1..3",
        ".2.2.2.",
        "..1.1..",
        "12.3.21",
        "..1.1..",
        ".2.2.2.",
        "3..1..3",
      ].join(""),
      [
        "2..2..2",
        "...3...",
        "..121..",
        "2321232",
        "..121..",
        "...3...",
        "2..2..2",
      ].join(""),
      [
        "1.....1",
        ".1.1.1.",
        "..232..",
        ".13331.",
        "..232..",
        ".1.1.1.",
        "1.....1",
      ].join(""),
    ],
  },

  // Pixel terminal prompt (>_ ) & writing lines
  configuring: {
    intervalMs: 165,
    frames: [
      [
        ".......",
        "3......",
        ".3.....",
        "..3....",
        ".3.333.",
        "3......",
        ".......",
      ].join(""),
      [
        ".......",
        "3......",
        ".3.....",
        "..3....",
        ".3.111.",
        "3......",
        ".......",
      ].join(""),
      [
        ".......",
        "3..22..",
        ".3.....",
        "..3222.",
        ".3.333.",
        "3......",
        ".......",
      ].join(""),
      [
        ".......",
        "3..332.",
        ".3.....",
        "..3332.",
        ".3.111.",
        "3......",
        ".......",
      ].join(""),
    ],
  },

  // Airy, lightweight circular orbital comet for Sync / Verify buttons
  verifying: {
    intervalMs: 110,
    frames: [
      [
        "..232..",
        ".1...1.",
        ".......",
        ".......",
        ".......",
        ".......",
        ".......",
      ].join(""),
      [
        "...12..",
        "....3..",
        ".....2.",
        ".....1.",
        ".......",
        ".......",
        ".......",
      ].join(""),
      [
        ".......",
        ".....1.",
        ".....2.",
        ".....3.",
        ".....2.",
        ".....1.",
        ".......",
      ].join(""),
      [
        ".......",
        ".......",
        ".......",
        ".....1.",
        ".....2.",
        "....3..",
        "...12..",
      ].join(""),
      [
        ".......",
        ".......",
        ".......",
        ".......",
        ".......",
        ".1...1.",
        "..232..",
      ].join(""),
      [
        ".......",
        ".......",
        ".......",
        ".1.....",
        ".2.....",
        "..3....",
        "..21...",
      ].join(""),
      [
        ".......",
        ".1.....",
        ".2.....",
        ".3.....",
        ".2.....",
        ".1.....",
        ".......",
      ].join(""),
      [
        "..21...",
        "..3....",
        ".2.....",
        ".1.....",
        ".......",
        ".......",
        ".......",
      ].join(""),
    ],
  },
};

const PIXEL_OPACITY: Record<string, number> = {
  "1": 0.28,
  "2": 0.62,
  "3": 1,
};

/**
 * Infer the most expressive 7x7 pixel-matrix micro-glyph from stage metadata or live caption.
 */
export function inferPixelLoaderVariant(
  stageOrIcon?: string | null,
  caption?: string | null,
  label?: string | null
): PixelLoaderVariant {
  const hay = `${stageOrIcon ?? ""} ${label ?? ""} ${caption ?? ""}`.toLowerCase();
  if (
    hay.includes("download") ||
    hay.includes("fetch") ||
    hay.includes("pull") ||
    hay.includes("mb/s") ||
    hay.includes("kb/s") ||
    hay.includes("install")
  ) {
    if (hay.includes("extract") || hay.includes("unzip") || hay.includes("unpack")) {
      return "extracting";
    }
    if (
      hay.includes("config") ||
      hay.includes("register") ||
      hay.includes("shortcut") ||
      hay.includes("scaffold") ||
      hay.includes("script") ||
      hay.includes("write") ||
      hay.includes("migrat")
    ) {
      return "configuring";
    }
    return "downloading";
  }
  if (
    hay.includes("extract") ||
    hay.includes("unzip") ||
    hay.includes("unpack") ||
    hay.includes("archive")
  ) {
    return "extracting";
  }
  if (
    hay.includes("scan") ||
    hay.includes("check") ||
    hay.includes("verify") ||
    hay.includes("probe") ||
    hay.includes("search") ||
    hay.includes("sync")
  ) {
    return "verifying";
  }
  if (
    hay.includes("config") ||
    hay.includes("register") ||
    hay.includes("prepare") ||
    hay.includes("run") ||
    hay.includes("clean") ||
    hay.includes("stop") ||
    hay.includes("migrat") ||
    hay.includes("setup")
  ) {
    return "configuring";
  }
  return "thinking";
}

export const PixelLoader = memo(function PixelLoader({
  variant = "thinking",
  size = 14,
  color = "currentColor",
  paused = false,
  className,
  ariaLabel,
}: PixelLoaderProps) {
  const { enableAnimations } = useVisualPrefs();
  const [frameIdx, setFrameIdx] = useState(0);

  const normalizedKey: Exclude<PixelLoaderVariant, "searching"> =
    variant === "searching" ? "verifying" : variant;
  const spec = FRAME_SETS[normalizedKey];

  const reducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const shouldAnimate = enableAnimations && !reducedMotion && !paused;

  const advance = useCallback(() => {
    setFrameIdx((i) => (i + 1) % spec.frames.length);
  }, [spec.frames.length]);

  useVisibleInterval(advance, shouldAnimate ? spec.intervalMs : null);

  const frame = spec.frames[shouldAnimate ? frameIdx % spec.frames.length : 0];

  const rects: Array<{ key: number; x: number; y: number; opacity: number }> = [];
  for (let i = 0; i < 49; i++) {
    const ch = frame[i];
    if (ch === ".") continue;
    const opacity = PIXEL_OPACITY[ch];
    if (!opacity) continue;
    rects.push({
      key: i,
      x: i % 7,
      y: Math.floor(i / 7),
      opacity,
    });
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 7 7"
      fill="none"
      shapeRendering="crispEdges"
      className={cn("inline-block shrink-0", className)}
      style={{ color }}
      aria-hidden={ariaLabel ? undefined : true}
      aria-label={ariaLabel}
      role={ariaLabel ? "img" : undefined}
    >
      {rects.map((px) => (
        <rect
          key={px.key}
          x={px.x}
          y={px.y}
          width={0.92}
          height={0.92}
          rx={0.14}
          fill="currentColor"
          opacity={px.opacity}
        />
      ))}
    </svg>
  );
});
