import { useEffect, useRef, useState } from "react";
import { useActiveSection } from "../lib/sectionSpy";

const CHAPTERS = [
  { id: "top", label: "Overview", detail: "Live app preview" },
  { id: "games", label: "Games", detail: "Nine supported worlds" },
  { id: "routines", label: "Routines", detail: "4:00 AM autopilot flow" },
  { id: "pity", label: "Profiles & pity", detail: "Stamina, builds & pulls" },
  { id: "updates", label: "Updates", detail: "Patches, check-ins & bots" },
  { id: "discord", label: "Discord", detail: "Silent run embeds & alerts" },
  { id: "graphics", label: "Graphics", detail: "Pre-launch HDR & FPS" },
  { id: "performance", label: "Performance", detail: "Rust + WebView2 footprint" },
  { id: "privacy", label: "Local first", detail: "Zero cloud, open source" },
  { id: "faq", label: "FAQ", detail: "Safety & local storage" },
  { id: "download", label: "Download", detail: "Free Windows installer" },
];

const CHAPTER_IDS = CHAPTERS.map((ch) => ch.id);

const WAVE = {
  reach: 1.0, // max extra scale factor
  spread: 42, // px wave width along the rail
  stiff: 280,
  damp: 17,
  tie: 120,
};

/**
 * Coupled-Spring Chapter Scrubber Rail (FabricKit Scrubber physics + Coyote Time):
 * - Running the pointer along the rail (or dragging vertically) draws out the thread
 *   under your cursor and couples neighboring threads into a smooth spring wave.
 * - Generous 44px hit rail + 160ms Coyote Time linger grace so crossing a gap never drops
 *   the gliding chapter card.
 * - 100% GPU scaleX + out-of-flow floating card = true 0.00000 CLS.
 */
export function ChapterRail() {
  const [isXl, setIsXl] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(min-width: 1280px)").matches
  );
  const activeId =
    useActiveSection(CHAPTER_IDS, {
      enabled: isXl,
      minScrollY: 160,
      offsetRatio: 0.36,
      defaultId: "top",
    }) ?? "top";
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;

  const [hotIdx, setHotIdx] = useState<number>(-1);
  const railRef = useRef<HTMLElement | null>(null);
  const railTopRef = useRef<number | null>(null);
  const lineRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const tickCenters = useRef<number[]>([]);
  const L = useRef<Float32Array>(new Float32Array(CHAPTERS.length));
  const V = useRef<Float32Array>(new Float32Array(CHAPTERS.length));
  const pointerY = useRef<number | null>(null);
  const dragging = useRef(false);
  const rafRef = useRef(0);
  const lastTs = useRef(0);
  const leaveTimer = useRef(0);

  // Gate scroll spy and geometry listeners on xl breakpoint (rail is hidden below 1280px)
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1280px)");
    const onChange = (e: MediaQueryListEvent) => setIsXl(e.matches);
    setIsXl(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  // Invalidate cached rail rect only on resize while visible
  useEffect(() => {
    if (!isXl) return;
    const onResize = () => {
      railTopRef.current = null;
      tickCenters.current = [];
    };
    window.addEventListener("resize", onResize, { passive: true });
    return () => window.removeEventListener("resize", onResize);
  }, [isXl]);

  const measureCenters = () => {
    const rail = railRef.current;
    if (!rail) return;
    const r = rail.getBoundingClientRect();
    railTopRef.current = r.top;
    const links = rail.querySelectorAll<HTMLElement>("[data-scrub-tick]");
    tickCenters.current = Array.from(links).map((el) => {
      const b = el.getBoundingClientRect();
      return b.top + b.height / 2 - r.top;
    });
  };

  const applyLines = () => {
    const arr = L.current;
    const currentActiveId = activeIdRef.current;
    for (let i = 0; i < CHAPTERS.length; i++) {
      const el = lineRefs.current[i];
      if (!el) continue;
      const active = CHAPTERS[i].id === currentActiveId;
      const base = active ? 0.72 : 0.32;
      const pull = Math.max(0, arr[i]);
      const sx = Math.min(1, base + pull * (1 - base));
      el.style.transform = `scaleX(${sx.toFixed(3)})`;
    }
  };

  useEffect(() => {
    applyLines();
  }, [activeId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);
      window.clearTimeout(leaveTimer.current);
    };
  }, []);

  const wakeWave = () => {
    if (rafRef.current) return;
    lastTs.current = performance.now();
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");

    const step = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.001, (now - lastTs.current) / 1000));
      lastTs.current = now;
      const n = CHAPTERS.length;
      const pos = tickCenters.current;
      const arr = L.current;
      const vel = V.current;
      const at = pointerY.current;
      let moving = false;

      if (mq.matches) {
        for (let i = 0; i < n; i++) {
          const d = at === null || pos[i] === undefined ? 999 : Math.abs(pos[i] - at);
          arr[i] = d < 18 ? 1 : 0;
          vel[i] = 0;
        }
        applyLines();
        rafRef.current = 0;
        return;
      }

      const substeps = Math.max(1, Math.ceil(dt / 0.006));
      const h = dt / substeps;
      for (let s = 0; s < substeps; s++) {
        for (let i = 0; i < n; i++) {
          const target =
            at === null || pos[i] === undefined
              ? 0
              : Math.exp(-Math.pow((pos[i] - at) / WAVE.spread, 2)) * WAVE.reach;
          const prev = i > 0 ? arr[i - 1] : 0;
          const next = i < n - 1 ? arr[i + 1] : 0;
          const neighborPull = ((prev + next) * 0.5 - arr[i]) * WAVE.tie;
          const accel = (target - arr[i]) * WAVE.stiff + neighborPull - vel[i] * WAVE.damp;
          vel[i] += accel * h;
          arr[i] += vel[i] * h;
          if (arr[i] < -0.02) arr[i] = -0.02;
        }
      }

      const invTotalStiff = 1 / (WAVE.stiff + WAVE.tie);
      for (let i = 0; i < n; i++) {
        const rawTarget =
          at === null || pos[i] === undefined
            ? 0
            : Math.exp(-Math.pow((pos[i] - at) / WAVE.spread, 2)) * WAVE.reach;
        const prev = i > 0 ? arr[i - 1] : 0;
        const next = i < n - 1 ? arr[i + 1] : 0;
        const eqTarget = (rawTarget * WAVE.stiff + (prev + next) * 0.5 * WAVE.tie) * invTotalStiff;
        if (Math.abs(arr[i] - eqTarget) > 0.004 || Math.abs(vel[i]) > 0.005) {
          moving = true;
          break;
        }
      }

      if (!moving) {
        for (let i = 0; i < n; i++) {
          vel[i] = 0;
          if (at === null) arr[i] = 0;
        }
      }

      applyLines();
      if (moving) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        rafRef.current = 0;
      }
    };

    rafRef.current = requestAnimationFrame(step);
  };

  const nearestIndex = (y: number) => {
    const pos = tickCenters.current;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < pos.length; i++) {
      const d = Math.abs(pos[i] - y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  };

  const jumpTo = (index: number) => {
    const ch = CHAPTERS[index];
    if (!ch) return;
    if (ch.id === "top") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      document.getElementById(ch.id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handlePoint = (clientY: number) => {
    const rail = railRef.current;
    if (!rail) return;
    if (railTopRef.current === null || tickCenters.current.length !== CHAPTERS.length) {
      measureCenters();
    }
    const y = clientY - (railTopRef.current ?? 0);
    window.clearTimeout(leaveTimer.current);
    pointerY.current = y;
    const idx = nearestIndex(y);
    setHotIdx(idx);
    wakeWave();
  };

  const handleLeave = () => {
    if (dragging.current) return;
    pointerY.current = null;
    wakeWave();
    // 160ms Coyote Time linger grace so brief pointer slips don't drop the card
    window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => {
      setHotIdx(-1);
    }, 160);
  };

  const hotChapter = hotIdx >= 0 ? CHAPTERS[hotIdx] : null;
  const hotTop =
    hotIdx >= 0 && tickCenters.current[hotIdx] !== undefined ? tickCenters.current[hotIdx] : 0;

  const overFullBleedGames = activeId === "games";

  return (
    <nav
      ref={railRef}
      aria-label="Page sections"
      aria-hidden={overFullBleedGames || undefined}
      onPointerEnter={(e) => {
        measureCenters();
        if (e.pointerType !== "touch") handlePoint(e.clientY);
      }}
      onPointerMove={(e) => {
        if (e.pointerType !== "touch" || dragging.current) handlePoint(e.clientY);
      }}
      onPointerLeave={handleLeave}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        measureCenters();
        dragging.current = true;
        try {
          railRef.current?.setPointerCapture(e.pointerId);
        } catch {}
        handlePoint(e.clientY);
      }}
      onPointerUp={(e) => {
        if (!dragging.current) return;
        dragging.current = false;
        if (railRef.current) {
          if (railTopRef.current === null) measureCenters();
          jumpTo(nearestIndex(e.clientY - (railTopRef.current ?? 0)));
        }
        handleLeave();
      }}
      onPointerCancel={() => {
        dragging.current = false;
        handleLeave();
      }}
      className={`fixed top-1/2 right-0 z-40 hidden w-12 -translate-y-1/2 flex-col items-end gap-1 py-2 pr-4 select-none transition-opacity duration-300 ease-out 2xl:pr-6 xl:flex ${
        overFullBleedGames ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
      style={{ touchAction: "none" }}
    >
      {/* Gliding frosted chapter card (FabricKit Scrubber style, out of flow -> 0 CLS) */}
      <div
        aria-hidden={!hotChapter}
        className="pointer-events-none absolute right-14 z-50 w-max max-w-[210px] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 backdrop-blur-md transition-[transform,opacity] duration-150 ease-out"
        style={{
          top: 0,
          transform: `translate3d(${hotChapter ? "0px" : "8px"}, ${Math.round(hotTop - 22)}px, 0)`,
          opacity: hotChapter ? 1 : 0,
          boxShadow: "var(--surface-shadow)",
        }}
      >
        {hotChapter && (
          <>
            <div className="text-[11.5px] font-semibold text-[var(--text-primary)]">
              {hotChapter.label}
            </div>
            <div className="mt-0.5 text-[10.5px] text-[var(--text-muted)]">
              {hotChapter.detail}
            </div>
          </>
        )}
      </div>

      {CHAPTERS.map((ch, idx) => {
        const active = ch.id === activeId;
        const hot = idx === hotIdx;
        return (
          <a
            key={ch.id}
            href={`#${ch.id}`}
            data-scrub-tick=""
            aria-label={`${ch.label}: ${ch.detail}`}
            aria-current={active ? "location" : undefined}
            onClick={(e) => {
              e.preventDefault();
              jumpTo(idx);
            }}
            onFocus={() => {
              measureCenters();
              setHotIdx(idx);
              pointerY.current = tickCenters.current[idx] ?? null;
              wakeWave();
            }}
            onBlur={handleLeave}
            className="relative flex h-6 w-full cursor-pointer items-center justify-end"
          >
            <span className="flex h-2 w-8 shrink-0 items-center justify-end" aria-hidden="true">
              <span
                ref={(el) => {
                  lineRefs.current[idx] = el;
                }}
                className={`block h-[2px] w-full origin-right rounded-full transition-[background-color,box-shadow] duration-150 ${
                  hot
                    ? "bg-[var(--text-primary)] shadow-[0_0_10px_var(--accent-planet-soft)]"
                    : active
                      ? "bg-[var(--accent-planet)] shadow-[0_0_8px_var(--accent-planet-soft)]"
                      : "bg-[var(--text-subtle)]/40"
                }`}
                style={{
                  transform: `scaleX(${active ? 0.72 : 0.32})`,
                  willChange: "transform",
                }}
              />
            </span>
          </a>
        );
      })}
    </nav>
  );
}
