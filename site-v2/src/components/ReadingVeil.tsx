import type { CSSProperties } from "react";

const VEIL_BACKGROUNDS = {
  soft: "radial-gradient(closest-side at 50% 50%, color-mix(in srgb, var(--bg-canvas) 84%, transparent) 0%, color-mix(in srgb, var(--bg-canvas) 54%, transparent) 54%, transparent 100%)",
  standard:
    "radial-gradient(closest-side at 50% 50%, color-mix(in srgb, var(--bg-canvas) 88%, transparent) 0%, color-mix(in srgb, var(--bg-canvas) 60%, transparent) 55%, transparent 100%)",
  strong:
    "radial-gradient(closest-side at 50% 50%, color-mix(in srgb, var(--bg-canvas) 90%, transparent) 0%, color-mix(in srgb, var(--bg-canvas) 64%, transparent) 56%, transparent 100%)",
} as const;

const VEIL_STYLES: Record<keyof typeof VEIL_BACKGROUNDS, CSSProperties> = {
  soft: { background: VEIL_BACKGROUNDS.soft },
  standard: { background: VEIL_BACKGROUNDS.standard },
  strong: { background: VEIL_BACKGROUNDS.strong },
};

/**
 * Wide feathered radial backdrop behind open-sky headings and copy so text stays
 * effortlessly readable over the continuous WebGL2 ASCII aurora without hard boxes.
 */
export function ReadingVeil({
  strength = "standard",
  className = "-inset-x-20 -inset-y-16",
}: {
  strength?: keyof typeof VEIL_BACKGROUNDS;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute -z-10 ${className}`}
      style={VEIL_STYLES[strength]}
    />
  );
}
