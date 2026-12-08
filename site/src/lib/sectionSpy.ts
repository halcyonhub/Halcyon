import { useEffect, useRef, useState } from "react";

export interface UseActiveSectionOptions {
  enabled?: boolean;
  offsetPx?: number;
  offsetRatio?: number;
  minScrollY?: number;
  defaultId?: string | null;
}

interface SectionSubscriber {
  ids: readonly string[];
  offsetPx: number;
  offsetRatio: number;
  minScrollY: number;
  defaultId: string | null;
  lastValue: string | null;
  onChange: (activeId: string | null) => void;
}

interface ThresholdSubscriber {
  thresholdPx: number;
  lastValue: boolean;
  onChange: (past: boolean) => void;
}

const sectionSubscribers = new Set<SectionSubscriber>();
const thresholdSubscribers = new Set<ThresholdSubscriber>();
const offsetCache = new Map<string, number>();

let cachedViewportHeight = 0;
let attached = false;
let scrollRafId = 0;
let resizeRafId = 0;
let measureTimerId = 0;
let bodyResizeObserver: ResizeObserver | null = null;

function evaluateAll() {
  if (typeof window === "undefined") return;
  const y = window.scrollY;
  const vh = cachedViewportHeight || window.innerHeight;

  for (const sub of thresholdSubscribers) {
    // Hysteresis prevents rapid flicker when scroll bounces near the threshold (e.g. iOS rubber-band)
    const exitThreshold = Math.max(0, sub.thresholdPx - 16);
    const past = sub.lastValue ? y > exitThreshold : y > sub.thresholdPx;
    if (past !== sub.lastValue) {
      sub.lastValue = past;
      sub.onChange(past);
    }
  }

  for (const sub of sectionSubscribers) {
    let current: string | null = sub.defaultId;
    if (y >= sub.minScrollY) {
      const probe = y + vh * sub.offsetRatio + sub.offsetPx;
      for (const id of sub.ids) {
        const top = offsetCache.get(id);
        if (top === undefined) continue;
        if (top <= probe) current = id;
      }
    }
    if (current !== sub.lastValue) {
      sub.lastValue = current;
      sub.onChange(current);
    }
  }
}

function measureOffsets() {
  if (typeof window === "undefined") return;
  if (measureTimerId) {
    window.clearTimeout(measureTimerId);
    measureTimerId = 0;
  }
  const scrollY = window.scrollY;
  cachedViewportHeight = window.innerHeight;

  offsetCache.clear();
  if (sectionSubscribers.size > 0) {
    const uniqueIds = new Set<string>();
    for (const sub of sectionSubscribers) {
      for (const id of sub.ids) uniqueIds.add(id);
    }
    for (const id of uniqueIds) {
      const el = document.getElementById(id);
      if (el) {
        offsetCache.set(id, el.getBoundingClientRect().top + scrollY);
      }
    }
  }

  evaluateAll();
}

function onScroll() {
  if (!scrollRafId) {
    scrollRafId = requestAnimationFrame(() => {
      scrollRafId = 0;
      evaluateAll();
    });
  }
}

function onResize() {
  if (!resizeRafId) {
    resizeRafId = requestAnimationFrame(() => {
      resizeRafId = 0;
      measureOffsets();
    });
  }
}

function onLoad() {
  measureOffsets();
}

function scheduleDebouncedMeasure() {
  if (typeof window === "undefined") return;
  if (measureTimerId) window.clearTimeout(measureTimerId);
  measureTimerId = window.setTimeout(() => {
    measureTimerId = 0;
    measureOffsets();
  }, 150);
}

function attachGlobalListeners() {
  if (attached || typeof window === "undefined") return;
  attached = true;
  cachedViewportHeight = window.innerHeight;
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onResize, { passive: true });
  window.addEventListener("load", onLoad);

  if (typeof ResizeObserver !== "undefined" && document.body) {
    bodyResizeObserver = new ResizeObserver(scheduleDebouncedMeasure);
    bodyResizeObserver.observe(document.body);
  }

  document.fonts?.ready.then(() => {
    if (attached) measureOffsets();
  });
}

function detachIfUnused() {
  if (!attached || sectionSubscribers.size > 0 || thresholdSubscribers.size > 0) return;
  attached = false;
  if (scrollRafId) {
    cancelAnimationFrame(scrollRafId);
    scrollRafId = 0;
  }
  if (resizeRafId) {
    cancelAnimationFrame(resizeRafId);
    resizeRafId = 0;
  }
  if (measureTimerId) {
    window.clearTimeout(measureTimerId);
    measureTimerId = 0;
  }
  window.removeEventListener("scroll", onScroll);
  window.removeEventListener("resize", onResize);
  window.removeEventListener("load", onLoad);
  bodyResizeObserver?.disconnect();
  bodyResizeObserver = null;
  offsetCache.clear();
}

/**
 * Resolves the active section ID purely from window.scrollY against cached
 * document-relative element tops — zero getBoundingClientRect() calls during scroll.
 */
export function useActiveSection(
  ids: readonly string[],
  options: UseActiveSectionOptions = {}
): string | null {
  const {
    enabled = true,
    offsetPx = 0,
    offsetRatio = 0.36,
    minScrollY = 0,
    defaultId = null,
  } = options;

  const [activeId, setActiveId] = useState<string | null>(defaultId);
  const activeIdRef = useRef<string | null>(activeId);
  activeIdRef.current = activeId;

  const idsRef = useRef(ids);
  idsRef.current = ids;
  const idsKey = ids.join("\0");

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    const sub: SectionSubscriber = {
      ids: idsRef.current,
      offsetPx,
      offsetRatio,
      minScrollY,
      defaultId,
      lastValue: activeIdRef.current,
      onChange: (next) => {
        activeIdRef.current = next;
        setActiveId(next);
      },
    };

    sectionSubscribers.add(sub);
    attachGlobalListeners();
    measureOffsets();

    return () => {
      sectionSubscribers.delete(sub);
      detachIfUnused();
    };
  }, [enabled, idsKey, offsetPx, offsetRatio, minScrollY, defaultId]);

  return activeId;
}

/**
 * Shares the passive, rAF-coalesced window scroll listener to track whether
 * window.scrollY has crossed a fixed pixel threshold.
 */
export function useScrolledPast(thresholdPx: number, enabled = true): boolean {
  const [past, setPast] = useState(false);
  const pastRef = useRef(past);
  pastRef.current = past;

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    const sub: ThresholdSubscriber = {
      thresholdPx,
      lastValue: pastRef.current,
      onChange: (next) => {
        pastRef.current = next;
        setPast(next);
      },
    };

    thresholdSubscribers.add(sub);
    attachGlobalListeners();
    evaluateAll();

    return () => {
      thresholdSubscribers.delete(sub);
      detachIfUnused();
    };
  }, [thresholdPx, enabled]);

  return past;
}
