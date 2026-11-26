import { useEffect, useState } from "react";
import { cn } from "../lib/utils";
import { useVisualPrefs } from "../lib/preferences";

const BRAILLE_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

// 3x3 dot-matrix orbital intensity frames
const MATRIX_FRAMES: number[][] = [
  [1, 0.45, 0.15, 0.45, 0.25, 0.15, 0.15, 0.15, 0.15],
  [0.45, 1, 0.45, 0.15, 0.35, 0.15, 0.15, 0.15, 0.15],
  [0.15, 0.45, 1, 0.15, 0.25, 0.45, 0.15, 0.15, 0.15],
  [0.15, 0.15, 0.45, 0.15, 0.35, 1, 0.15, 0.15, 0.45],
  [0.15, 0.15, 0.15, 0.15, 0.25, 0.45, 0.15, 0.45, 1],
  [0.15, 0.15, 0.15, 0.15, 0.35, 0.15, 0.45, 1, 0.45],
  [0.15, 0.15, 0.15, 0.45, 0.25, 0.15, 1, 0.45, 0.15],
  [0.45, 0.15, 0.15, 1, 0.35, 0.15, 0.45, 0.15, 0.15],
];

interface ThinkingOrbProps {
  variant?: "matrix" | "braille";
  color?: string;
  size?: "sm" | "md";
  className?: string;
}

export function ThinkingOrb({
  variant = "matrix",
  color = "#f4f4f6",
  size = "sm",
  className,
}: ThinkingOrbProps) {
  const { enableAnimations } = useVisualPrefs();
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    if (!enableAnimations) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mq.matches) return;

    const total = variant === "matrix" ? MATRIX_FRAMES.length : BRAILLE_FRAMES.length;
    const interval = window.setInterval(() => {
      setFrame((f) => (f + 1) % total);
    }, variant === "matrix" ? 85 : 75);

    return () => window.clearInterval(interval);
  }, [variant, enableAnimations]);

  if (variant === "braille") {
    return (
      <span
        className={cn("font-mono-tech inline-flex items-center justify-center leading-none", className)}
        style={{ color }}
        aria-hidden="true"
      >
        {BRAILLE_FRAMES[frame % BRAILLE_FRAMES.length]}
      </span>
    );
  }

  const dots = MATRIX_FRAMES[frame % MATRIX_FRAMES.length];
  const dotSize = size === "sm" ? 2.5 : 3.5;
  const gap = size === "sm" ? 1.5 : 2;

  return (
    <span
      className={cn("inline-grid grid-cols-3 items-center justify-center", className)}
      style={{ gap: `${gap}px` }}
      aria-hidden="true"
    >
      {dots.map((opacity, i) => (
        <span
          key={i}
          className="rounded-full"
          style={{
            width: `${dotSize}px`,
            height: `${dotSize}px`,
            backgroundColor: color,
            opacity,
            transition: "opacity 90ms linear",
          }}
        />
      ))}
    </span>
  );
}
