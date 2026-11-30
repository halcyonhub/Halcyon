import { useCallback, useState } from "react";
import { cn } from "../lib/utils";
import { useVisualPrefs } from "../lib/preferences";
import { useVisibleInterval } from "../lib/liveStores";

const BRAILLE_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

// Static fallback opacities when reduced motion / animations are disabled
const STATIC_MATRIX_OPACITIES = [1, 0.45, 0.15, 0.45, 0.25, 0.15, 0.15, 0.15, 0.15];

// Clockwise orbital step index (0..7) for each outer cell in the 3x3 grid; -1 is the center dot
const MATRIX_RING_STEP = [0, 1, 2, 7, -1, 3, 6, 5, 4] as const;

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

  const reducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const shouldAnimate = enableAnimations && !reducedMotion;

  const advanceBraille = useCallback(() => {
    setFrame((f) => (f + 1) % BRAILLE_FRAMES.length);
  }, []);

  // Only the braille text variant needs a JS interval; pauses automatically when document.hidden
  useVisibleInterval(
    advanceBraille,
    variant === "braille" && shouldAnimate ? 75 : null
  );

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

  const dotSize = size === "sm" ? 2.5 : 3.5;
  const gap = size === "sm" ? 1.5 : 2;

  return (
    <span
      className={cn("inline-grid grid-cols-3 items-center justify-center", className)}
      style={{ gap: `${gap}px` }}
      aria-hidden="true"
    >
      {MATRIX_RING_STEP.map((ringStep, i) => {
        const isCenter = ringStep === -1;
        const delayMs = isCenter ? 0 : ringStep * 85 - 680;
        return (
          <span
            key={i}
            className={cn(
              "rounded-full",
              shouldAnimate && (isCenter ? "thinking-orb-center" : "thinking-orb-dot")
            )}
            style={{
              width: `${dotSize}px`,
              height: `${dotSize}px`,
              backgroundColor: color,
              opacity: shouldAnimate ? undefined : STATIC_MATRIX_OPACITIES[i],
              animationDelay: shouldAnimate && !isCenter ? `${delayMs}ms` : undefined,
            }}
          />
        );
      })}
    </span>
  );
}
