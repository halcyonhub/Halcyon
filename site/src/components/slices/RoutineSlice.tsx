import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import NumberFlow from "@number-flow/react";
import { CrossSlide, DotMatrixDitherBar, StableLabel } from "../ui/Primitives";

type BotMode = "full" | "fast" | "hold";
type RunPhase = "idle" | "wire1" | "bots" | "wire2" | "done";

interface Point {
  x: number;
  y: number;
}

interface WireGeo {
  w1: { p0: Point; p1: Point } | null;
  w2: { p0: Point; p1: Point } | null;
  w: number;
  h: number;
  vertical: boolean;
}

const MODE_META: Record<
  BotMode,
  { label: string; games: string[]; duration: string }
> = {
  full: {
    label: "Full",
    games: ["BetterGI", "March 7th", "OneDragon"],
    duration: "11m 42s",
  },
  fast: {
    label: "Fast",
    games: ["BetterGI", "March 7th"],
    duration: "6m 40s",
  },
  hold: {
    label: "Awake",
    games: ["BetterGI", "March 7th", "OneDragon"],
    duration: "11m 42s",
  },
};

const DAYS = ["M", "T", "W", "T", "F", "S", "S"];

function makeBezier(p0: Point, p1: Point, vertical: boolean): string {
  if (vertical) {
    const dy = Math.max(14, Math.abs(p1.y - p0.y) * 0.5);
    return `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} C ${p0.x.toFixed(1)} ${(p0.y + dy).toFixed(1)}, ${p1.x.toFixed(1)} ${(p1.y - dy).toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  const dx = Math.max(14, Math.abs(p1.x - p0.x) * 0.52);
  return `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} C ${(p0.x + dx).toFixed(1)} ${p0.y.toFixed(1)}, ${(p1.x - dx).toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
}

/**
 * Interactive Node-Editor Routine Demo inspired by @Anuar_DesignX's Node Editor Connections:
 * - Clean 3-node staggered flow (Schedule -> Daily Bots -> Morning Finish) on desktop,
 *   automatically reflowing into a crisp vertical 3-node spline on mobile (< md).
 * - Luminous comet pulses travel along real cubic Bezier cables, sweeping a crisp SVG
 *   border-trace glow around each active node.
 * - Interactive output/input port: drag or click to unplug/reconnect the auto-sleep cable,
 *   or switch between Full run / Fast / Keep awake to see live signal routing.
 */
export function RoutineSlice() {
  const [mode, setMode] = useState<BotMode>("full");
  const [phase, setPhase] = useState<RunPhase>("idle");
  const [activeBotIdx, setActiveBotIdx] = useState<number>(-1);
  const [botProgress, setBotProgress] = useState<number>(0);
  const [clearedCount, setClearedCount] = useState<number>(0);
  const [cable2Connected, setCable2Connected] = useState<boolean>(true);
  const [draggingWire, setDraggingWire] = useState<{ from: Point; to: Point; overTarget: boolean } | null>(null);
  const [wireGeo, setWireGeo] = useState<WireGeo>({ w1: null, w2: null, w: 0, h: 0, vertical: false });

  const reduced = useReducedMotion();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const p1OutRef = useRef<HTMLSpanElement | null>(null);
  const p2InRef = useRef<HTMLSpanElement | null>(null);
  const p2OutRef = useRef<HTMLButtonElement | null>(null);
  const p3InRef = useRef<HTMLButtonElement | null>(null);
  const timersRef = useRef<number[]>([]);
  const draggedPortRef = useRef<boolean>(false);

  const spec = MODE_META[mode];
  const canForward = cable2Connected && mode !== "hold";

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current = [];
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  // Transform-immune port measurement in untransformed layout space so ScrollReveal's
  // initial scale(0.985) or any CSS zoom never offsets SVG cables from port sockets!
  const measurePorts = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const sr = stage.getBoundingClientRect();
    const layoutW = stage.offsetWidth;
    const layoutH = stage.offsetHeight;
    if (sr.width <= 0 || sr.height <= 0 || layoutW <= 0 || layoutH <= 0) return;

    const scaleX = sr.width / layoutW;
    const scaleY = sr.height / layoutH;

    const centerOf = (el: HTMLElement | null): Point | null => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        x: (r.left - sr.left + r.width / 2) / scaleX,
        y: (r.top - sr.top + r.height / 2) / scaleY,
      };
    };

    const a = centerOf(p1OutRef.current);
    const b = centerOf(p2InRef.current);
    const c = centerOf(p2OutRef.current);
    const d = centerOf(p3InRef.current);
    const vertical = a && b ? Math.abs(b.x - a.x) < 16 : window.innerWidth < 768;

    setWireGeo({
      w1: a && b ? { p0: a, p1: b } : null,
      w2: c && d ? { p0: c, p1: d } : null,
      w: layoutW,
      h: layoutH,
      vertical,
    });
  }, []);

  useLayoutEffect(() => {
    measurePorts();
    let cancelled = false;
    document.fonts?.ready.then(() => {
      if (!cancelled) measurePorts();
    });
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === "undefined") {
      return () => {
        cancelled = true;
      };
    }
    const ro = new ResizeObserver(measurePorts);
    ro.observe(stage);
    window.addEventListener("resize", measurePorts, { passive: true });
    return () => {
      cancelled = true;
      ro.disconnect();
      window.removeEventListener("resize", measurePorts);
    };
  }, [measurePorts]);

  // Trigger a clean 60 FPS signal cascade across the connected nodes
  const triggerRun = useCallback(() => {
    clearTimers();
    const games = MODE_META[mode].games;
    const total = games.length;
    const forward = cable2Connected && mode !== "hold";

    if (reduced) {
      setActiveBotIdx(total - 1);
      setBotProgress(100);
      setClearedCount(total);
      setPhase(forward ? "done" : "bots");
      return;
    }

    setClearedCount(0);
    setBotProgress(0);
    setActiveBotIdx(-1);
    setPhase("wire1");

    const schedule = (ms: number, fn: () => void) => {
      timersRef.current.push(window.setTimeout(fn, ms));
    };

    // Signal arrives at Daily Bots
    schedule(520, () => {
      setPhase("bots");
      setActiveBotIdx(0);
      setBotProgress(Math.round(100 / total));
    });

    games.forEach((_, idx) => {
      if (idx === 0) return;
      schedule(520 + idx * 480, () => {
        setActiveBotIdx(idx);
        setBotProgress(Math.round(((idx + 1) / total) * 100));
      });
    });

    const botsDoneAt = 520 + total * 480 + 180;
    if (forward) {
      schedule(botsDoneAt, () => {
        setPhase("wire2");
      });
      schedule(botsDoneAt + 520, () => {
        setPhase("done");
        setClearedCount(total);
      });
    } else {
      schedule(botsDoneAt, () => {
        setClearedCount(total);
      });
    }
  }, [cable2Connected, clearTimers, mode, reduced]);

  // Reset run state cleanly when mode changes
  const selectMode = (next: BotMode) => {
    clearTimers();
    setMode(next);
    setPhase("idle");
    setActiveBotIdx(-1);
    setBotProgress(0);
    setClearedCount(0);
  };

  // Pointer drag-to-unplug / reconnect cable from Node 2 output port (or click toggle!)
  const handlePortPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || wireGeo.vertical) return;
    const stage = stageRef.current;
    const outEl = p2OutRef.current;
    const inEl = p3InRef.current;
    if (!stage || !outEl || !inEl) return;

    const sr = stage.getBoundingClientRect();
    const scaleX = stage.offsetWidth > 0 ? sr.width / stage.offsetWidth : 1;
    const scaleY = stage.offsetHeight > 0 ? sr.height / stage.offsetHeight : 1;
    const or = outEl.getBoundingClientRect();
    const ir = inEl.getBoundingClientRect();
    const from: Point = {
      x: (or.left - sr.left + or.width / 2) / scaleX,
      y: (or.top - sr.top + or.height / 2) / scaleY,
    };
    const target: Point = {
      x: (ir.left - sr.left + ir.width / 2) / scaleX,
      y: (ir.top - sr.top + ir.height / 2) / scaleY,
    };
    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6) moved = true;
      if (!moved) return;
      const pt: Point = {
        x: (ev.clientX - sr.left) / scaleX,
        y: (ev.clientY - sr.top) / scaleY,
      };
      const dist = Math.hypot(pt.x - target.x, pt.y - target.y);
      setDraggingWire({ from, to: dist < 44 ? target : pt, overTarget: dist < 44 });
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (!moved) {
        draggedPortRef.current = false;
        return;
      }
      draggedPortRef.current = true;
      const pt: Point = {
        x: (ev.clientX - sr.left) / scaleX,
        y: (ev.clientY - sr.top) / scaleY,
      };
      const snapped = Math.hypot(pt.x - target.x, pt.y - target.y) < 52;
      setDraggingWire(null);
      setCable2Connected(snapped);
      if (!snapped && phase === "done") {
        setPhase("bots");
      }
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const w1Path = wireGeo.w1 ? makeBezier(wireGeo.w1.p0, wireGeo.w1.p1, wireGeo.vertical) : "";
  const w2Points = draggingWire
    ? { p0: draggingWire.from, p1: draggingWire.to }
    : wireGeo.w2;
  const w2Path = draggingWire
    ? makeBezier(draggingWire.from, draggingWire.to, false)
    : wireGeo.w2
      ? makeBezier(wireGeo.w2.p0, wireGeo.w2.p1, wireGeo.vertical)
      : "";

  const isRunning = phase === "wire1" || phase === "bots" || phase === "wire2";
  const botsLit = phase === "bots" || phase === "wire2" || phase === "done";
  const finishLit = phase === "done" && canForward;
  const wire1Lit = botsLit || phase === "wire1";
  const wire2Lit = finishLit || phase === "wire2";

  const botStatusLabel =
    phase === "wire1"
      ? "Waking…"
      : phase === "bots" && activeBotIdx >= 0
        ? `Running ${spec.games[activeBotIdx]}`
        : phase === "wire2"
          ? "Passing to finish"
          : phase === "done" || (clearedCount > 0 && !canForward)
            ? mode === "hold"
              ? "Held · PC stays awake"
              : !cable2Connected
                ? "Unplugged · Ready"
                : "Cleared"
            : "Standby";

  const finishStatusLabel = !cable2Connected
    ? "Cable unplugged"
    : mode === "hold"
      ? "Auto-sleep held"
      : finishLit
        ? "Discord sent · PC sleeps in 30s"
        : "Waiting for routine";

  return (
    <div
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.code === "Space" && (e.target as HTMLElement)?.tagName !== "BUTTON") {
          e.preventDefault();
          triggerRun();
        }
      }}
      aria-label="Interactive visual routine node flow"
      className="relative overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-recessed)] shadow-[var(--surface-shadow)] focus-visible:outline-2 focus-visible:outline-[var(--accent-planet)]"
      style={{
        backgroundImage: "radial-gradient(var(--dot-grid) 1px, transparent 1px)",
        backgroundSize: "18px 18px",
      }}
    >
      {/* Main Node Stage */}
      <div
        ref={stageRef}
        className="relative px-3.5 pt-5 pb-4 sm:px-7 sm:pt-8 sm:pb-6"
      >
        {/* Crisp GPU SVG Spline Layer */}
        {wireGeo.w > 0 && wireGeo.h > 0 && (
          <svg
            aria-hidden="true"
            width={wireGeo.w}
            height={wireGeo.h}
            viewBox={`0 0 ${wireGeo.w} ${wireGeo.h}`}
            className="pointer-events-none absolute inset-0 z-10 overflow-visible"
          >
            <defs>
              {wireGeo.w1 && (
                <>
                  <linearGradient
                    id="halcyonWireLit1"
                    gradientUnits="userSpaceOnUse"
                    x1={wireGeo.w1.p0.x}
                    y1={wireGeo.w1.p0.y}
                    x2={wireGeo.w1.p1.x}
                    y2={wireGeo.w1.p1.y}
                  >
                    <stop offset="0%" stopColor="var(--accent-cobalt)" stopOpacity="0.82" />
                    <stop offset="100%" stopColor="var(--accent-planet)" stopOpacity="0.96" />
                  </linearGradient>
                  <linearGradient
                    id="halcyonWirePulse1"
                    gradientUnits="userSpaceOnUse"
                    x1={wireGeo.w1.p0.x}
                    y1={wireGeo.w1.p0.y}
                    x2={wireGeo.w1.p1.x}
                    y2={wireGeo.w1.p1.y}
                  >
                    <stop offset="0%" stopColor="var(--accent-cobalt)" stopOpacity="0.25" />
                    <stop offset="55%" stopColor="var(--accent-planet)" stopOpacity="0.95" />
                    <stop offset="100%" stopColor="var(--text-primary)" stopOpacity="1" />
                  </linearGradient>
                </>
              )}
              {w2Points && (
                <>
                  <linearGradient
                    id="halcyonWireLit2"
                    gradientUnits="userSpaceOnUse"
                    x1={w2Points.p0.x}
                    y1={w2Points.p0.y}
                    x2={w2Points.p1.x}
                    y2={w2Points.p1.y}
                  >
                    <stop offset="0%" stopColor="var(--accent-cobalt)" stopOpacity="0.82" />
                    <stop offset="100%" stopColor="var(--accent-planet)" stopOpacity="0.96" />
                  </linearGradient>
                  <linearGradient
                    id="halcyonWirePulse2"
                    gradientUnits="userSpaceOnUse"
                    x1={w2Points.p0.x}
                    y1={w2Points.p0.y}
                    x2={w2Points.p1.x}
                    y2={w2Points.p1.y}
                  >
                    <stop offset="0%" stopColor="var(--accent-cobalt)" stopOpacity="0.25" />
                    <stop offset="55%" stopColor="var(--accent-planet)" stopOpacity="0.95" />
                    <stop offset="100%" stopColor="var(--text-primary)" stopOpacity="1" />
                  </linearGradient>
                </>
              )}
            </defs>

            {/* Wire 1: Schedule -> Daily Bots */}
            {w1Path && (
              <>
                <path
                  d={w1Path}
                  fill="none"
                  stroke={wire1Lit ? "url(#halcyonWireLit1)" : "var(--border-strong)"}
                  strokeWidth={wire1Lit ? 2.25 : 1.75}
                  strokeLinecap="round"
                  className="transition-[stroke,stroke-width] duration-300"
                />
                {phase === "wire1" && !reduced && (
                  <motion.path
                    key="pulse-w1"
                    d={w1Path}
                    fill="none"
                    stroke="url(#halcyonWirePulse1)"
                    strokeWidth={3.2}
                    strokeLinecap="round"
                    initial={{ pathLength: 0.28, pathOffset: -0.28, opacity: 1 }}
                    animate={{ pathLength: 0.28, pathOffset: 1, opacity: [0.4, 1, 0.2] }}
                    transition={{ duration: 0.54, ease: [0.22, 1, 0.36, 1] }}
                  />
                )}
              </>
            )}

            {/* Wire 2: Daily Bots -> Morning Finish (exact symmetric twin of Wire 1) */}
            {w2Path && (cable2Connected || draggingWire) && (
              <>
                <path
                  d={w2Path}
                  fill="none"
                  stroke={
                    draggingWire
                      ? draggingWire.overTarget
                        ? "var(--text-primary)"
                        : "var(--accent-planet)"
                      : !canForward
                        ? "var(--border-hairline)"
                        : wire2Lit
                          ? "url(#halcyonWireLit2)"
                          : "var(--border-strong)"
                  }
                  strokeWidth={wire2Lit || draggingWire?.overTarget ? 2.25 : 1.75}
                  strokeDasharray={!canForward && !draggingWire ? "4 5" : undefined}
                  strokeLinecap="round"
                  className="transition-[stroke,stroke-width] duration-300"
                />
                {phase === "wire2" && !reduced && (
                  <motion.path
                    key="pulse-w2"
                    d={w2Path}
                    fill="none"
                    stroke="url(#halcyonWirePulse2)"
                    strokeWidth={3.2}
                    strokeLinecap="round"
                    initial={{ pathLength: 0.28, pathOffset: -0.28, opacity: 1 }}
                    animate={{ pathLength: 0.28, pathOffset: 1, opacity: [0.4, 1, 0.2] }}
                    transition={{ duration: 0.54, ease: [0.22, 1, 0.36, 1] }}
                  />
                )}
              </>
            )}
          </svg>
        )}

        {/* Balanced 3-Node Responsive Grid (Gentle symmetric stagger on md+, sleek compact vertical flow on mobile) */}
        <div className="relative z-20 grid grid-cols-1 gap-9 md:grid-cols-3 md:items-start md:gap-7 lg:gap-8">
          {/* NODE 1: 04:00 Schedule */}
          <motion.div
            animate={{ scale: !reduced && phase === "wire1" ? 1.012 : 1 }}
            transition={{ type: "spring", duration: 0.3, bounce: 0 }}
            className={`relative flex flex-col justify-between rounded-xl border bg-[var(--bg-surface)] p-3 transition-[border-color,box-shadow] duration-300 sm:p-3.5 md:mt-0 md:min-h-[216px] ${
              phase === "wire1"
                ? "border-[var(--accent-planet)]/60 shadow-[0_0_28px_-8px_var(--accent-planet-soft)]"
                : "border-[var(--border-hairline)]"
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 whitespace-nowrap text-[12.5px] font-medium text-[var(--text-primary)]">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--tone-warning)]" />
                  <span>Schedule</span>
                </div>
                <span className="font-mono-tech whitespace-nowrap text-[10.5px] text-[var(--text-subtle)]">
                  Scheduler
                </span>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-2 py-2 sm:px-2.5">
                  <div className="text-[10px] text-[var(--text-subtle)]">Wake</div>
                  <div className="font-mono-tech mt-0.5 text-[13.5px] font-semibold whitespace-nowrap text-[var(--text-primary)] tabular-nums sm:text-[14px]">
                    04:00
                  </div>
                </div>
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)] px-2 py-2 sm:px-2.5">
                  <div className="text-[10px] text-[var(--text-subtle)]">Queue</div>
                  <div className="font-mono-tech mt-0.5 text-[13.5px] font-semibold whitespace-nowrap text-[var(--accent-planet)] tabular-nums sm:text-[14px]">
                    {spec.games.length} bots
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-2 pt-1">
              <div className="flex items-end gap-1" aria-label="Runs 7 days a week">
                {DAYS.map((d, i) => (
                  <span
                    key={`${d}-${i}`}
                    className="h-3.5 w-2.5 rounded-[2px] transition-colors duration-200"
                    style={{
                      backgroundColor: wire1Lit
                        ? "var(--accent-planet)"
                        : "color-mix(in srgb, var(--accent-planet) 36%, transparent)",
                    }}
                  />
                ))}
              </div>
              <span className="font-mono-tech whitespace-nowrap text-[10.5px] text-[var(--text-muted)]">
                Every day
              </span>
            </div>

            {/* Output Port (12px precision socket: bottom center on mobile, right edge on md+) */}
            <span
              ref={p1OutRef}
              aria-hidden="true"
              className={`absolute -bottom-1.5 left-1/2 z-20 h-3 w-3 -translate-x-1/2 rounded-full border-2 border-[var(--bg-recessed)] transition-[background-color,box-shadow] duration-200 md:top-1/2 md:right-[-6px] md:bottom-auto md:left-auto md:translate-x-0 md:-translate-y-1/2 ${
                wire1Lit
                  ? "bg-[var(--accent-planet-bright)] shadow-[0_0_10px_var(--accent-planet)]"
                  : "bg-[var(--accent-planet)]"
              }`}
            />
          </motion.div>

          {/* NODE 2: Daily Bots (gentle symmetric 32px stagger on md+) */}
          <motion.div
            animate={{ scale: !reduced && phase === "bots" ? 1.012 : 1 }}
            transition={{ type: "spring", duration: 0.3, bounce: 0 }}
            className={`relative flex flex-col justify-between rounded-xl border bg-[var(--bg-surface)] p-3 transition-[border-color,box-shadow] duration-300 sm:p-3.5 md:mt-8 md:min-h-[216px] ${
              botsLit
                ? "border-[var(--accent-planet)]/60 shadow-[0_0_28px_-8px_var(--accent-planet-soft)]"
                : "border-[var(--border-hairline)]"
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 whitespace-nowrap text-[12.5px] font-medium text-[var(--text-primary)]">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent-planet)]" />
                  <span>Daily bots</span>
                </div>
                <span className="font-mono-tech whitespace-nowrap text-[10.5px] text-[var(--text-subtle)] tabular-nums">
                  {spec.duration}
                </span>
              </div>

              {/* Mode selector (Full | Fast | Awake) with shared spring pill */}
              <div className="mt-3">
                <div className="mb-1.5 text-[10px] font-medium tracking-[0.04em] text-[var(--text-subtle)] uppercase">
                  Mode
                </div>
                <div
                  role="radiogroup"
                  aria-label="Routine execution mode"
                  className="grid grid-cols-3 gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-recessed)] p-1"
                >
                  {(["full", "fast", "hold"] as const).map((m) => {
                    const active = mode === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => selectMode(m)}
                        className={`pressable relative cursor-pointer rounded-md px-1 py-1.5 text-center text-[10.5px] font-medium whitespace-nowrap transition-colors duration-150 sm:text-[11px] ${
                          active
                            ? "text-[var(--text-primary)]"
                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="routine-mode-pill"
                            transition={reduced ? { duration: 0 } : { type: "spring", duration: 0.32, bounce: 0 }}
                            className="absolute inset-0 rounded-md bg-[var(--seg-active-bg)] ring-1 ring-[var(--border-hairline)]"
                          />
                        )}
                        <span className="relative z-10">{MODE_META[m].label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Queue progress with real Halcyon DotMatrixBar */}
              <div className="mt-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[10.5px]">
                  <span className="text-[var(--text-subtle)]">Queue</span>
                  <span className="font-mono-tech text-[var(--text-secondary)] tabular-nums">
                    <NumberFlow value={botProgress} suffix="%" />
                  </span>
                </div>
                <DotMatrixDitherBar
                  percent={botProgress}
                  color={phase === "done" || clearedCount > 0 ? "var(--tone-success)" : "var(--accent-planet)"}
                  mode="matrix"
                  heightPx={16}
                  animated={phase === "bots"}
                  ariaLabel="Bot queue progress"
                />
              </div>
            </div>

            <div className="mt-3 flex h-[18px] items-center justify-between gap-2 text-[11px] leading-[18px] text-[var(--text-muted)]">
              <CrossSlide
                contentKey={botStatusLabel}
                duration={0.18}
                className="h-[18px] min-w-0 flex-1"
                itemClassName="block truncate whitespace-nowrap leading-[18px]"
              >
                {botStatusLabel}
              </CrossSlide>
              <span className="font-mono-tech shrink-0 whitespace-nowrap text-[10px] leading-[18px] text-[var(--text-subtle)] tabular-nums">
                {spec.games.length} bots
              </span>
            </div>

            {/* Input Port (12px precision socket: top center on mobile, left edge on md+) */}
            <span
              ref={p2InRef}
              aria-hidden="true"
              className={`absolute -top-1.5 left-1/2 z-20 h-3 w-3 -translate-x-1/2 rounded-full border-2 border-[var(--bg-recessed)] transition-[background-color,box-shadow] duration-200 md:top-1/2 md:left-[-6px] md:translate-x-0 md:-translate-y-1/2 ${
                botsLit
                  ? "bg-[var(--accent-planet-bright)] shadow-[0_0_10px_var(--accent-planet)]"
                  : "bg-[var(--accent-planet)]"
              }`}
            />

            {/* Interactive Output Port (12px uniform visual socket with generous 32px invisible hit target) */}
            <button
              ref={p2OutRef}
              type="button"
              onPointerDown={handlePortPointerDown}
              onClick={() => {
                if (draggedPortRef.current) {
                  draggedPortRef.current = false;
                  return;
                }
                clearTimers();
                setCable2Connected((v) => !v);
                setPhase("idle");
                setClearedCount(0);
                setBotProgress(0);
                setActiveBotIdx(-1);
              }}
              title={cable2Connected ? "Click or drag to unplug auto-sleep" : "Click to reconnect auto-sleep"}
              aria-label={cable2Connected ? "Unplug auto-sleep connection" : "Reconnect auto-sleep connection"}
              className={`absolute -bottom-1.5 left-1/2 z-20 h-3 w-3 -translate-x-1/2 cursor-grab rounded-full border-2 border-[var(--bg-recessed)] transition-[transform,background-color,box-shadow] duration-150 before:absolute before:-inset-2.5 before:rounded-full before:content-[''] hover:scale-125 hover:ring-2 hover:ring-[var(--accent-planet)]/50 active:cursor-grabbing md:top-1/2 md:right-[-6px] md:bottom-auto md:left-auto md:translate-x-0 md:-translate-y-1/2 ${
                cable2Connected && mode !== "hold"
                  ? wire2Lit
                    ? "bg-[var(--accent-planet-bright)] shadow-[0_0_10px_var(--accent-planet)]"
                    : "bg-[var(--accent-planet)]"
                  : "bg-[var(--border-strong)]"
              }`}
            />
          </motion.div>

          {/* NODE 3: Morning Finish */}
          <motion.div
            animate={{ scale: !reduced && finishLit ? 1.012 : 1 }}
            transition={{ type: "spring", duration: 0.3, bounce: 0 }}
            className={`relative flex flex-col justify-between rounded-xl border bg-[var(--bg-surface)] p-3 transition-[border-color,box-shadow] duration-300 sm:p-3.5 md:mt-0 md:min-h-[216px] ${
              finishLit
                ? "border-[var(--tone-success)]/60 shadow-[0_0_28px_-8px_color-mix(in_srgb,var(--tone-success)_35%,transparent)]"
                : "border-[var(--border-hairline)]"
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 whitespace-nowrap text-[12.5px] font-medium text-[var(--text-primary)]">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full transition-colors duration-300 ${
                      finishLit ? "bg-[var(--tone-success)]" : "bg-[var(--text-subtle)]"
                    }`}
                  />
                  <span>Finish</span>
                </div>
                <span className="font-mono-tech whitespace-nowrap text-[10.5px] text-[var(--text-subtle)]">
                  Auto-sleep
                </span>
              </div>

              <div className="mt-4 text-center">
                <div className="font-display text-[24px] leading-none font-semibold tracking-[-0.03em] whitespace-nowrap text-[var(--text-primary)] tabular-nums">
                  <NumberFlow value={finishLit ? clearedCount : 0} />
                  <span className="ml-1 text-[14px] font-normal text-[var(--text-subtle)]">
                    / {spec.games.length} cleared
                  </span>
                </div>
                <CrossSlide
                  contentKey={finishStatusLabel}
                  duration={0.18}
                  className="mt-1.5 h-[18px] text-[11px] leading-[18px] text-[var(--text-muted)]"
                  itemClassName="block truncate whitespace-nowrap leading-[18px]"
                >
                  {finishStatusLabel}
                </CrossSlide>
              </div>

              <div className="mt-3.5">
                <DotMatrixDitherBar
                  percent={finishLit ? 100 : 0}
                  color="var(--tone-success)"
                  mode="matrix"
                  heightPx={16}
                  animated={finishLit}
                  ariaLabel="Routine completion state"
                />
              </div>
            </div>

            <div className="mt-3 flex h-[18px] items-center justify-between gap-2 text-[11px] leading-[18px]">
              <span className="truncate whitespace-nowrap leading-[18px] text-[var(--text-subtle)]">
                {finishLit ? "Sleeping in 30s" : "Not sleeping"}
              </span>
              <span
                className={`font-mono-tech shrink-0 whitespace-nowrap text-[10.5px] leading-[18px] font-medium ${
                  finishLit ? "text-[var(--tone-success)]" : "text-[var(--text-subtle)]"
                }`}
              >
                {finishLit ? "Active" : !cable2Connected ? "Disconnected" : "Idle"}
              </span>
            </div>

            {/* Interactive Input Port (12px uniform visual socket with generous 32px invisible hit target) */}
            <button
              ref={p3InRef}
              type="button"
              onClick={() => {
                setCable2Connected((v) => !v);
                setPhase("idle");
                setClearedCount(0);
                setBotProgress(0);
              }}
              title={cable2Connected ? "Unplug auto-sleep" : "Connect auto-sleep"}
              aria-label={cable2Connected ? "Unplug auto-sleep" : "Connect auto-sleep"}
              className={`absolute -top-1.5 left-1/2 z-20 h-3 w-3 -translate-x-1/2 cursor-pointer rounded-full border-2 border-[var(--bg-recessed)] transition-[transform,background-color,box-shadow] duration-150 before:absolute before:-inset-2.5 before:rounded-full before:content-[''] hover:scale-125 hover:ring-2 hover:ring-[var(--accent-planet)]/50 md:top-1/2 md:left-[-6px] md:translate-x-0 md:-translate-y-1/2 ${
                finishLit
                  ? "bg-[var(--tone-success)] shadow-[0_0_10px_var(--tone-success)]"
                  : draggingWire?.overTarget
                    ? "scale-125 bg-[var(--accent-planet-bright)] shadow-[0_0_10px_var(--accent-planet)]"
                    : cable2Connected && mode !== "hold"
                      ? "bg-[var(--accent-planet)]"
                      : "bg-[var(--border-strong)]"
              }`}
            />
          </motion.div>
        </div>
      </div>

      {/* Clean Bottom Control Strip */}
      <div className="flex items-center justify-between gap-3 px-4 pt-1 pb-3.5 sm:px-7 sm:pb-4">
        <span className="truncate text-[11.5px] text-[var(--text-muted)]">
          <span className="hidden md:inline">Drag port to unplug</span>
          <span className="md:hidden">Tap port to unplug</span>
        </span>

        <button
          type="button"
          onClick={triggerRun}
          disabled={isRunning}
          className="pressable inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-[12.5px] font-medium whitespace-nowrap text-[var(--text-primary)] hover:border-[var(--accent-planet)]/60 hover:bg-[var(--bg-hover)] disabled:opacity-60"
        >
          <span className="text-[10px] text-[var(--accent-planet)]" aria-hidden="true">
            ▶
          </span>
          <StableLabel labels={["Run routine", "Running…"]} active={isRunning ? 1 : 0} />
          <kbd className="font-mono-tech hidden rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)] sm:inline">
            Space
          </kbd>
        </button>
      </div>
    </div>
  );
}
