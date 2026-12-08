import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";

const REVEAL_EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Fluid, GPU-composited scroll reveal (opacity + upward translateY only,
 * strictly honoring prefers-reduced-motion with a pure opacity fade).
 */
export function ScrollReveal({
  children,
  delay = 0,
  y = 22,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  y?: number;
  className?: string;
}) {
  const reduced = useReducedMotion();

  return (
    <motion.div
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: Math.min(y, 16) }}
      whileInView={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
      viewport={{ once: true, amount: reduced ? 0.08 : 0.06 }}
      transition={
        reduced
          ? { duration: 0.24, delay, ease: "easeOut" }
          : { duration: 0.36, delay, ease: REVEAL_EASE }
      }
      className={className}
    >
      {children}
    </motion.div>
  );
}
