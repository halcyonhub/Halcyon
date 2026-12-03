import type { Transition, Variants } from "motion/react";

/**
 * Shared Halcyon motion physics & easing tokens.
 * Mirrors the tactile spring choreography of our stacked 3D deployment deck
 * and Cozy Dark desktop interactions.
 */
export const deckSpring = {
  type: "spring",
  stiffness: 280,
  damping: 30,
  mass: 0.9,
} as const satisfies Transition;

export const cardSpring = {
  type: "spring",
  stiffness: 240,
  damping: 24,
  mass: 1,
} as const satisfies Transition;

export const settleSpring = {
  type: "spring",
  stiffness: 260,
  damping: 17,
  mass: 0.9,
} as const satisfies Transition;

export const snappySpring = {
  type: "spring",
  stiffness: 620,
  damping: 40,
  mass: 0.75,
} as const satisfies Transition;

export const pillSpring = {
  type: "spring",
  stiffness: 680,
  damping: 44,
  mass: 0.7,
} as const satisfies Transition;

export const tickerFlowTimings = {
  spinTiming: { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
  transformTiming: { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
  opacityTiming: { duration: 150, easing: "ease-out" },
} as const;

export const instantTransition = {
  duration: 0,
} as const satisfies Transition;

export const gentleEase = [0.22, 1, 0.36, 1] as const;
export const captionEase = [0.23, 1, 0.32, 1] as const;

export const pageTransitionVariants: Variants = {
  initial: { opacity: 0, y: 6 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.18, ease: gentleEase },
  },
  exit: {
    opacity: 0,
    y: -4,
    transition: { duration: 0.12, ease: "easeIn" },
  },
};

export const stepSlideVariants: Variants = {
  initial: (dir: number) => ({
    opacity: 0,
    x: dir === 0 ? 0 : dir * 18,
    y: dir === 0 ? 8 : 0,
  }),
  animate: {
    opacity: 1,
    x: 0,
    y: 0,
    transition: { duration: 0.22, ease: gentleEase },
  },
  exit: (dir: number) => ({
    opacity: 0,
    x: dir === 0 ? 0 : dir * -14,
    y: dir === 0 ? -6 : 0,
    transition: { duration: 0.14, ease: "easeIn" },
  }),
};

export const collapseRevealVariants: Variants = {
  initial: { opacity: 0, height: 0, marginTop: 0 },
  animate: {
    opacity: 1,
    height: "auto",
    marginTop: 8,
    transition: {
      height: { duration: 0.24, ease: gentleEase },
      opacity: { duration: 0.2, delay: 0.04, ease: gentleEase },
      marginTop: { duration: 0.22, ease: gentleEase },
    },
  },
  exit: {
    opacity: 0,
    height: 0,
    marginTop: 0,
    transition: {
      opacity: { duration: 0.14, ease: "easeIn" },
      height: { duration: 0.2, ease: gentleEase },
      marginTop: { duration: 0.2, ease: gentleEase },
    },
  },
};
