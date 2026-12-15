import { memo, useCallback, useEffect, useRef, type RefObject } from "react";
import { useReducedMotion } from "motion/react";
import { GAMES_DATA } from "../data/halcyonData";
import { ArrowLeftIcon, ArrowRightIcon, useIdleImagePreload } from "./ui/Primitives";
import { ScrollReveal } from "./ui/ScrollReveal";

type GameShowcaseItem = (typeof GAMES_DATA)[number];

const GRAPHICS_GAME_IDS = new Set(["genshin", "hsr", "zzz", "endfield"]);
const CARD_SHEEN_SIZE = 400;
const CARD_SHEEN_HALF = CARD_SHEEN_SIZE / 2;
const LOOP_SETS = [0, 1] as const;
const MARQUEE_PRELOAD_URLS = GAMES_DATA.flatMap((g) => [g.banner, g.icon]);

/**
 * Non-redundant per-game card copy so NO card repeats its bot or launcher tag
 * in the description or bottom feature line (the banner badge carries the single tag).
 */
const GAME_CARD_HIGHLIGHTS: Record<string, { summary?: string; feature: string }> = {
  genshin: {
    feature: "Resin notes & registry HDR",
  },
  hsr: {
    feature: "120 FPS, DLSS & Warp pity",
  },
  zzz: {
    feature: "Unlimited FPS & Battery notes",
  },
  endfield: {
    feature: "Frame Gen & SKPort Sanity",
  },
  arknights: {
    summary:
      "Sanity farming, base rotations, and recruit sweeps with Doctor roster and 120 FPS config.",
    feature: "Doctor roster & 120 FPS",
  },
  wuwa: {
    feature: "Waveplates & Kuro patcher",
  },
  nikke: {
    feature: "Outpost & Overload studio",
  },
  morimens: {
    feature: "Skill Deck & z1_use.cfg editor",
  },
  fgo: {
    summary:
      "Daily farming preview alongside Master profile, 9-slot Support Lineup, and Saint Graph.",
    feature: "9-slot Support & AP tracker",
  },
};

const GameMarqueeCard = memo(function GameMarqueeCard({
  game,
  onSelect,
  trackOffsetRef,
  reducedMotion,
  cloned = false,
  eager = false,
}: {
  game: GameShowcaseItem;
  onSelect?: (gameId: string, e: React.MouseEvent<HTMLAnchorElement>) => void;
  trackOffsetRef: RefObject<number>;
  reducedMotion: boolean;
  cloned?: boolean;
  eager?: boolean;
}) {
  const hasGraphics = GRAPHICS_GAME_IDS.has(game.id);
  const copy = GAME_CARD_HIGHLIGHTS[game.id];
  const summaryText = copy?.summary ?? game.summary;
  const featureLine = copy?.feature ?? game.chips[1];

  const cardRef = useRef<HTMLAnchorElement | null>(null);
  const spotRef = useRef<HTMLDivElement | null>(null);
  const cardPosRef = useRef<{ docLeft: number; docTop: number } | null>(null);
  const spotPointRef = useRef<{ x: number; y: number } | null>(null);
  const spotRafRef = useRef(0);

  useEffect(() => {
    return () => cancelAnimationFrame(spotRafRef.current);
  }, []);

  const captureCardPos = () => {
    const card = cardRef.current;
    if (!card) return null;
    const r = card.getBoundingClientRect();
    const pos = {
      docLeft: r.left + window.scrollX - trackOffsetRef.current,
      docTop: r.top + window.scrollY,
    };
    cardPosRef.current = pos;
    return pos;
  };

  const scheduleSpot = (clientX: number, clientY: number) => {
    const pos = cardPosRef.current ?? captureCardPos();
    if (!pos) return;
    spotPointRef.current = {
      x: clientX + window.scrollX - (pos.docLeft + trackOffsetRef.current),
      y: clientY + window.scrollY - pos.docTop,
    };
    if (!spotRafRef.current) {
      spotRafRef.current = requestAnimationFrame(() => {
        spotRafRef.current = 0;
        const spot = spotRef.current;
        const pt = spotPointRef.current;
        if (!spot || !pt) return;
        if (spot.style.display !== "block") {
          spot.style.display = "block";
        }
        spot.style.transform = `translate3d(${(pt.x - CARD_SHEEN_HALF).toFixed(1)}px, ${(pt.y - CARD_SHEEN_HALF).toFixed(1)}px, 0)`;
        spot.style.opacity = "1";
      });
    }
  };

  const isIntentionalHover = () =>
    cardRef.current?.closest(".marquee-gallery")?.getAttribute("data-card-hover") === "true";

  const hideSpot = () => {
    cardPosRef.current = null;
    if (spotRafRef.current) {
      cancelAnimationFrame(spotRafRef.current);
      spotRafRef.current = 0;
    }
    if (spotRef.current) {
      spotRef.current.style.opacity = "0";
      spotRef.current.style.display = "none";
    }
  };

  const handleEnter = (e: React.PointerEvent<HTMLAnchorElement>) => {
    if (e.pointerType !== "mouse" || reducedMotion) return;
    if (!isIntentionalHover()) return;
    captureCardPos();
    scheduleSpot(e.clientX, e.clientY);
  };

  const handleMove = (e: React.PointerEvent<HTMLAnchorElement>) => {
    if (e.pointerType !== "mouse" || reducedMotion) return;
    if (!isIntentionalHover()) {
      hideSpot();
      return;
    }
    scheduleSpot(e.clientX, e.clientY);
  };

  const handleLeave = () => {
    hideSpot();
  };

  return (
    <a
      ref={cardRef}
      href={hasGraphics ? "#graphics" : "#routines"}
      tabIndex={cloned ? -1 : undefined}
      onPointerEnter={handleEnter}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      onClick={(e) => {
        onSelect?.(game.id, e);
      }}
      draggable={false}
      style={{ contain: "layout paint style" }}
      className="marquee-card group relative flex h-full w-[312px] shrink-0 flex-col overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] transition-[border-color,transform,opacity] duration-200 ease-out sm:w-[376px]"
    >
      {/* Pointer-tracking spotlight sheen (hidden off-hover to keep 18 gradient layers out of Chromium's paint tree) */}
      <div
        ref={spotRef}
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 z-10 opacity-0 transition-opacity duration-200"
        style={{
          display: "none",
          width: CARD_SHEEN_SIZE,
          height: CARD_SHEEN_SIZE,
          background:
            "radial-gradient(circle closest-side, var(--accent-planet-soft) 0%, transparent 99%)",
        }}
      />

      {/* Full-color game art frame with concentric radius (16px outer = 10px inner + 8px inset) */}
      <div className="relative m-2 mb-0 aspect-[16/9.2] overflow-hidden rounded-[10px] bg-[var(--bg-recessed)]">
        <img
          src={game.banner}
          alt={game.name}
          draggable={false}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.05]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-65 transition-opacity duration-300 group-hover:opacity-40"
          style={{
            background:
              "linear-gradient(to top, color-mix(in srgb, var(--bg-surface) 78%, transparent) 0%, color-mix(in srgb, var(--bg-surface) 14%, transparent) 40%, transparent 100%)",
          }}
        />
      </div>

      {/* Card body: zero truncated ellipsis copy */}
      <div className="relative z-20 flex flex-1 flex-col justify-between px-4 pt-3.5 pb-4">
        <div>
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="img-outline inline-block h-[26px] w-[26px] shrink-0 overflow-hidden rounded-[8px] bg-[var(--bg-elevated)]">
                <img
                  src={game.icon}
                  alt=""
                  draggable={false}
                  loading={eager ? "eager" : "lazy"}
                  decoding="async"
                  width={26}
                  height={26}
                  className={`h-full w-full object-cover ${
                    game.id === "genshin" || game.id === "hsr" || game.id === "zzz"
                      ? "scale-[1.28] object-[50%_20%]"
                      : ""
                  }`}
                />
              </span>
              <h3 className="truncate text-[15.5px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                {game.name}
              </h3>
            </div>

            <svg
              width="15"
              height="15"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
              className="shrink-0 text-[var(--text-muted)] transition-[transform,color] duration-200 ease-out group-hover:translate-x-1 group-hover:text-[var(--text-primary)]"
            >
              <path
                d="M3.5 8h9m0 0L8.75 4.25M12.5 8l-3.75 3.75"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>

          <p className="mt-2 text-pretty text-[13.5px] leading-[1.52] text-[var(--text-muted)] transition-colors duration-200 group-hover:text-[var(--text-secondary)]">
            {summaryText}
          </p>
        </div>

        {/* Clean single non-redundant feature highlight line */}
        <div className="mt-3.5 flex items-center gap-2 border-t border-[var(--border-subtle)] pt-3 text-[12px] text-[var(--text-muted)] tabular-nums">
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: game.accent }}
          />
          <span className="truncate">{featureLine}</span>
        </div>
      </div>
    </a>
  );
});

/**
 * Physics-damped infinite gliding Game Showcase:
 * - Starts only once scrolled into view (0 off-screen CPU, clean Card 1 alignment)
 * - Smooth exponential hover deceleration + sibling gallery dimming + pointer spotlight
 * - Pointer drag/swipe with flick inertia + click-to-inspect live studio below
 */
export function GamesShowcase({
  onSelectGame,
}: {
  onSelectGame?: (gameId: string) => void;
} = {}) {
  useIdleImagePreload(MARQUEE_PRELOAD_URLS, 1200);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const firstSetRef = useRef<HTMLDivElement | null>(null);
  const trackOffsetRef = useRef(0);
  const didDragRef = useRef(false);
  const stepMarqueeRef = useRef<((dir: -1 | 1) => void) | null>(null);
  const reducedMotion = Boolean(useReducedMotion());

  useEffect(() => {
    const viewport = viewportRef.current;
    const track = trackRef.current;
    const firstSet = firstSetRef.current;
    if (!viewport || !track || !firstSet) return;

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduced = mq.matches;

    let offset = 0;
    let velocity = 0;
    let pendingStep = 0;
    let lastViewportWidth = window.innerWidth;
    let baseSpeed = lastViewportWidth < 640 ? 28 : 42;
    let setWidth = Math.max(1, firstSet.offsetWidth);
    let hovered = false;
    let leaveGraceTimer = 0;
    let lastScrollTs = -1e9;
    let lastMouseX = Number.NaN;
    let lastMouseY = Number.NaN;
    let pointerDown = false;
    let activePointerId = -1;
    let dragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragLastX = 0;
    let dragLastTs = performance.now();
    let dragVel = 0;
    let inView = false;
    let lastTs = performance.now();
    let rafId = 0;

    const computeInitialOffset = (sw: number, vw: number) =>
      sw > 1 ? -(sw - Math.min(200, Math.round(vw * 0.12))) : 0;

    const wrapOffset = () => {
      if (setWidth <= 1) return;
      while (offset <= -setWidth) offset += setWidth;
      while (offset > 0) offset -= setWidth;
    };

    const clearCardHover = () => {
      window.clearTimeout(leaveGraceTimer);
      leaveGraceTimer = 0;
      hovered = false;
      delete viewport.dataset.cardHover;
    };

    const setTrackPromoted = (active: boolean) => {
      const next = active ? "transform" : "";
      if (track.style.willChange !== next) {
        track.style.willChange = next;
      }
    };

    const tick = (now: number) => {
      if (!inView || document.hidden || reduced || dragging) {
        rafId = 0;
        if (!dragging) setTrackPromoted(false);
        return;
      }
      const dt = Math.min(0.033, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const stepping = Math.abs(pendingStep) > 0.25;
      const paused = hovered || pointerDown || stepping;
      const targetVel = paused ? 0 : baseSpeed;
      const damping = paused ? 8.5 : 2.6;
      velocity += (targetVel - velocity) * (1 - Math.exp(-dt * damping));

      if (stepping) {
        const delta = pendingStep * (1 - Math.exp(-dt * 11));
        pendingStep -= delta;
        offset += delta;
        if (Math.abs(pendingStep) <= 0.25) {
          offset += pendingStep;
          pendingStep = 0;
        }
      }

      // Sleep cleanly once decelerated to rest while hovered/held
      if ((hovered || pointerDown) && !stepping && Math.abs(velocity) < 0.08) {
        velocity = 0;
        rafId = 0;
        setTrackPromoted(false);
        return;
      }

      offset -= velocity * dt;
      wrapOffset();
      trackOffsetRef.current = offset;
      track.style.transform = `translate3d(${offset}px, 0, 0)`;

      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (!rafId && inView && !document.hidden && !reduced && !dragging) {
        if ((hovered || pointerDown) && Math.abs(velocity) < 0.08 && Math.abs(pendingStep) < 0.25) {
          return;
        }
        setTrackPromoted(true);
        lastTs = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };

    stepMarqueeRef.current = (dir: -1 | 1) => {
      setWidth = Math.max(1, firstSet.offsetWidth);
      const stepPx =
        setWidth > 1
          ? setWidth / GAMES_DATA.length
          : lastViewportWidth < 640
            ? 328
            : 396;
      velocity = 0;
      if (reduced || !inView) {
        pendingStep = 0;
        offset -= dir * stepPx;
        wrapOffset();
        trackOffsetRef.current = offset;
        track.style.transform = `translate3d(${offset}px, 0, 0)`;
        return;
      }
      pendingStep -= dir * stepPx;
      startLoop();
    };

    const onWindowScroll = () => {
      lastScrollTs = performance.now();
      if (hovered || viewport.dataset.cardHover) {
        clearCardHover();
        startLoop();
      }
    };

    const onViewportPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || pointerDown) return;
      const now = performance.now();
      if (now - lastScrollTs < 280) {
        lastMouseX = e.clientX;
        lastMouseY = e.clientY;
        return;
      }
      const prevX = lastMouseX;
      const prevY = lastMouseY;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      if (Number.isNaN(prevX) || Math.hypot(e.clientX - prevX, e.clientY - prevY) <= 3) {
        return;
      }
      const overCard = Boolean((e.target as Element | null)?.closest?.(".marquee-card"));
      if (overCard) {
        window.clearTimeout(leaveGraceTimer);
        leaveGraceTimer = 0;
        hovered = true;
        viewport.dataset.cardHover = "true";
      } else if (hovered) {
        window.clearTimeout(leaveGraceTimer);
        leaveGraceTimer = window.setTimeout(() => {
          hovered = false;
          delete viewport.dataset.cardHover;
          startLoop();
        }, 180);
      }
    };

    const onPointerLeave = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      lastMouseX = Number.NaN;
      lastMouseY = Number.NaN;
      window.clearTimeout(leaveGraceTimer);
      leaveGraceTimer = window.setTimeout(() => {
        hovered = false;
        delete viewport.dataset.cardHover;
        startLoop();
      }, 180);
    };

    const onFocusIn = () => {
      window.clearTimeout(leaveGraceTimer);
      leaveGraceTimer = 0;
      hovered = true;
      viewport.dataset.cardHover = "true";
    };

    const onFocusOut = () => {
      window.clearTimeout(leaveGraceTimer);
      leaveGraceTimer = window.setTimeout(() => {
        hovered = false;
        delete viewport.dataset.cardHover;
        startLoop();
      }, 180);
    };

    const onWheel = (e: WheelEvent) => {
      if (reduced) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 0) {
        velocity = Math.max(-460, Math.min(460, velocity + e.deltaX * 2.2));
        startLoop();
      } else {
        lastScrollTs = performance.now();
        if (hovered || viewport.dataset.cardHover) {
          clearCardHover();
          startLoop();
        }
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (reduced || !e.isPrimary) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      pointerDown = true;
      activePointerId = e.pointerId;
      dragging = false;
      didDragRef.current = false;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      dragLastX = e.clientX;
      dragLastTs = performance.now();
      dragVel = 0;
      startLoop();
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!pointerDown || e.pointerId !== activePointerId) return;
      const totalDx = e.clientX - dragStartX;
      const totalDy = e.clientY - dragStartY;
      const now = performance.now();

      if (!dragging) {
        if (Math.abs(totalDx) > 6 && Math.abs(totalDx) >= Math.abs(totalDy)) {
          dragging = true;
          pendingStep = 0;
          didDragRef.current = true;
          dragLastX = e.clientX;
          dragLastTs = now;
          setTrackPromoted(true);
          if (e.pointerType === "mouse") {
            track.style.cursor = "grabbing";
          }
        }
        return;
      }

      const dx = e.clientX - dragLastX;
      const dtMove = Math.max(0.008, (now - dragLastTs) / 1000);
      dragLastX = e.clientX;
      dragLastTs = now;
      offset += dx;
      const instantVel = -dx / dtMove;
      dragVel = dragVel * 0.4 + instantVel * 0.6;
      wrapOffset();
      trackOffsetRef.current = offset;
      track.style.transform = `translate3d(${offset}px, 0, 0)`;
    };

    const onPointerEnd = (e: PointerEvent) => {
      if (!pointerDown || e.pointerId !== activePointerId) return;
      const wasDragging = dragging;
      pointerDown = false;
      dragging = false;
      activePointerId = -1;
      track.style.cursor = "";
      if (wasDragging) {
        velocity = Math.max(-460, Math.min(460, dragVel));
      }
      startLoop();
      if (!rafId) setTrackPromoted(false);
    };

    const ro = new ResizeObserver(() => {
      const nextWidth = Math.max(1, firstSet.offsetWidth);
      if (nextWidth !== setWidth) {
        const hadNoWidth = setWidth <= 1;
        setWidth = nextWidth;
        if (!reduced && hadNoWidth && offset === 0) {
          offset = computeInitialOffset(setWidth, window.innerWidth);
          wrapOffset();
          trackOffsetRef.current = offset;
          track.style.transform = `translate3d(${offset}px, 0, 0)`;
        } else {
          wrapOffset();
        }
      }
    });
    ro.observe(firstSet);

    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        inView = Boolean(entry?.isIntersecting);
        if (inView) {
          startLoop();
        } else {
          if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
          }
          if (!dragging) setTrackPromoted(false);
        }
      },
      { threshold: 0.08 }
    );
    io.observe(viewport);

    const onMq = (e: MediaQueryListEvent) => {
      reduced = e.matches;
      if (reduced) {
        cancelAnimationFrame(rafId);
        rafId = 0;
        pendingStep = 0;
        offset = 0;
        trackOffsetRef.current = 0;
        track.style.transform = "none";
        setTrackPromoted(false);
      } else {
        startLoop();
      }
    };

    const resetPointerDrag = () => {
      if (!pointerDown && !dragging && activePointerId === -1 && !track.style.cursor) return;
      pointerDown = false;
      dragging = false;
      activePointerId = -1;
      dragVel = 0;
      didDragRef.current = false;
      track.style.cursor = "";
    };

    const onVis = () => {
      if (document.hidden) {
        resetPointerDrag();
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        setTrackPromoted(false);
      } else {
        startLoop();
      }
    };

    const onWindowBlur = () => {
      resetPointerDrag();
      startLoop();
      if (!rafId) setTrackPromoted(false);
    };

    viewport.addEventListener("pointermove", onViewportPointerMove, { passive: true, capture: true });
    viewport.addEventListener("pointerleave", onPointerLeave);
    viewport.addEventListener("focusin", onFocusIn);
    viewport.addEventListener("focusout", onFocusOut);
    viewport.addEventListener("wheel", onWheel, { passive: true });
    viewport.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("scroll", onWindowScroll, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerup", onPointerEnd, { passive: true });
    window.addEventListener("pointercancel", onPointerEnd, { passive: true });
    window.addEventListener("blur", onWindowBlur);
    document.addEventListener("visibilitychange", onVis);
    mq.addEventListener?.("change", onMq);

    const onResizeReset = () => {
      const w = window.innerWidth;
      if (w === lastViewportWidth) return;
      lastViewportWidth = w;
      baseSpeed = w < 640 ? 28 : 42;
      setWidth = Math.max(1, firstSet.offsetWidth);
      pendingStep = 0;
      velocity = 0;
      if (reduced) {
        offset = 0;
        trackOffsetRef.current = 0;
        track.style.transform = "none";
      } else {
        offset = computeInitialOffset(setWidth, w);
        wrapOffset();
        trackOffsetRef.current = offset;
        track.style.transform = `translate3d(${offset}px, 0, 0)`;
      }
      startLoop();
    };
    window.addEventListener("resize", onResizeReset, { passive: true });

    velocity = 0;
    if (reduced) {
      offset = 0;
      trackOffsetRef.current = 0;
      track.style.transform = "none";
    } else {
      offset = computeInitialOffset(setWidth, lastViewportWidth);
      wrapOffset();
      trackOffsetRef.current = offset;
      track.style.transform = `translate3d(${offset}px, 0, 0)`;
    }

    return () => {
      stepMarqueeRef.current = null;
      cancelAnimationFrame(rafId);
      setTrackPromoted(false);
      clearCardHover();
      ro.disconnect();
      io.disconnect();
      viewport.removeEventListener("pointermove", onViewportPointerMove, true);
      viewport.removeEventListener("pointerleave", onPointerLeave);
      viewport.removeEventListener("focusin", onFocusIn);
      viewport.removeEventListener("focusout", onFocusOut);
      viewport.removeEventListener("wheel", onWheel);
      viewport.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", onWindowScroll);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerEnd);
      window.removeEventListener("pointercancel", onPointerEnd);
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("resize", onResizeReset);
      document.removeEventListener("visibilitychange", onVis);
      mq.removeEventListener?.("change", onMq);
    };
  }, []);

  const handleCardSelect = useCallback(
    (id: string, e: React.MouseEvent<HTMLAnchorElement>) => {
      if (didDragRef.current) {
        e.preventDefault();
        didDragRef.current = false;
        return;
      }
      if (onSelectGame) {
        e.preventDefault();
        onSelectGame(id);
      }
    },
    [onSelectGame]
  );

  return (
    <section id="games" aria-labelledby="games-heading" className="py-10 sm:py-14 lg:py-20">
      <ScrollReveal className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[auto_minmax(0,1fr)_minmax(0,340px)] lg:items-end lg:gap-10">
          <div
            aria-hidden="true"
            className="font-display text-[3.8rem] leading-[0.86] font-bold tracking-[-0.06em] text-[var(--border-strong)] select-none tabular-nums sm:text-[4.8rem] lg:text-[5.5rem]"
          >
            09
          </div>
          <h2
            id="games-heading"
            className="font-display min-w-0 text-balance text-[2.15rem] leading-[1.04] font-semibold tracking-[-0.036em] text-[var(--text-primary)] sm:text-[2.75rem] lg:text-[2.85rem] xl:text-[3.1rem]"
          >
            Nine worlds.{" "}
            <span className="text-[var(--text-dim)]">
              Built around the bots each game actually uses.
            </span>
          </h2>
          <div className="min-w-0 lg:pb-1">
            <p className="text-pretty text-[14.5px] leading-[1.6] text-[var(--text-secondary)]">
              Seven overnight daily bots, plus unified profiles and launch settings for all nine.
              Click any world to jump straight to its workbench.
            </p>
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                aria-label="Previous game"
                onClick={() => stepMarqueeRef.current?.(-1)}
                className="pressable inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[9px] border border-[var(--border-hairline)] bg-[var(--btn-secondary-bg)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <ArrowLeftIcon size={14} />
              </button>
              <button
                type="button"
                aria-label="Next game"
                onClick={() => stepMarqueeRef.current?.(1)}
                className="pressable inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[9px] border border-[var(--border-hairline)] bg-[var(--btn-secondary-bg)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <ArrowRightIcon size={14} />
              </button>
              <span className="font-mono-tech ml-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                01&ndash;09
              </span>
            </div>
          </div>
        </div>
      </ScrollReveal>

      {/* Full-bleed physics-damped infinite marquee on desktop and mobile (edge fade overlays avoid per-frame full-strip alpha masking) */}
      <div
        ref={viewportRef}
        className="marquee-gallery relative mt-7 w-full touch-pan-y overflow-hidden py-3 select-none sm:mt-9 lg:mt-10"
      >
        <div
          ref={trackRef}
          className="flex w-max cursor-grab [backface-visibility:hidden]"
        >
          {LOOP_SETS.map((setIdx) => (
            <div
              key={setIdx}
              ref={setIdx === 0 ? firstSetRef : undefined}
              aria-hidden={setIdx > 0 || undefined}
              className="flex gap-4 pr-4 sm:gap-5 sm:pr-5"
            >
              {GAMES_DATA.map((game, idx) => (
                <GameMarqueeCard
                  key={`${setIdx}-${game.id}`}
                  game={game}
                  cloned={setIdx > 0}
                  eager={idx < 5 || idx === GAMES_DATA.length - 1}
                  reducedMotion={reducedMotion}
                  trackOffsetRef={trackOffsetRef}
                  onSelect={handleCardSelect}
                />
              ))}
            </div>
          ))}
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 z-30 w-8 sm:w-16"
          style={{
            background: "linear-gradient(to right, var(--bg-canvas) 0%, transparent 100%)",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 z-30 w-8 sm:w-16"
          style={{
            background: "linear-gradient(to left, var(--bg-canvas) 0%, transparent 100%)",
          }}
        />
      </div>
    </section>
  );
}
