import { useEffect, useRef, useState, type CSSProperties } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";
import { HeroDuskCanvas } from "./HeroDuskCanvas";
import { HeroAppShowcase, type HeroAppViewId } from "./HeroAppShowcase";
import { ArrowUpRightIcon, TactileDownloadButton } from "./ui/Primitives";
import { REPO_URL } from "../data/halcyonData";

interface HeroSectionProps {
  version: string;
  downloadUrl: string;
}

interface AppViewTab {
  id: HeroAppViewId;
  label: string;
}

const APP_VIEWS: AppViewTab[] = [
  { id: "overview", label: "Overview" },
  { id: "profiles", label: "Profiles" },
  { id: "routines", label: "Routines" },
  { id: "graphics", label: "Graphics" },
];

const delayStyle = (ms: number) => ({ "--enter-delay": `${ms}ms` }) as CSSProperties;
const HERO_SHEEN_SIZE = 700;
const HERO_SHEEN_HALF = HERO_SHEEN_SIZE / 2;

/**
 * Asymmetric 12-Column Observatory Hero:
 * - Full-bleed dual-layer WebGL2 Aurora Shader + subtle Monospace ASCII backdrop.
 * - Monumental left-aligned Cabinet Grotesk headline paired with right editorial summary,
 *   machined TactileDownloadButton, and quiet technical footnote.
 * - Sleek architectural 4-tab view rail with live coordinates above the registration-framed
 *   live Halcyon desktop showcase (zero layout shift across all 4 tabs).
 */
export function HeroSection({ version, downloadUrl }: HeroSectionProps) {
  const [activeView, setActiveView] = useState<HeroAppViewId>("overview");
  const stageRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const sheenRef = useRef<HTMLDivElement | null>(null);
  const frameDocPosRef = useRef<{ left: number; top: number } | null>(null);
  const sheenPointRef = useRef<{ x: number; y: number } | null>(null);
  const sheenRafRef = useRef(0);
  const reducedMotion = Boolean(useReducedMotion());

  useEffect(() => {
    const onResize = () => {
      frameDocPosRef.current = null;
    };
    window.addEventListener("resize", onResize, { passive: true });
    return () => {
      window.removeEventListener("resize", onResize);
      cancelAnimationFrame(sheenRafRef.current);
    };
  }, []);

  const { scrollYProgress } = useScroll({
    target: stageRef,
    offset: ["start end", "center center"],
  });

  const rotateX = useTransform(scrollYProgress, [0, 1], reducedMotion ? [0, 0] : [3, 0]);

  const captureFramePos = () => {
    const el = frameRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const pos = { left: r.left + window.scrollX, top: r.top + window.scrollY };
    frameDocPosRef.current = pos;
    return pos;
  };

  const scheduleSheen = (clientX: number, clientY: number) => {
    const pos = frameDocPosRef.current ?? captureFramePos();
    if (!pos) return;
    sheenPointRef.current = {
      x: clientX + window.scrollX - pos.left,
      y: clientY + window.scrollY - pos.top,
    };
    if (!sheenRafRef.current) {
      sheenRafRef.current = requestAnimationFrame(() => {
        sheenRafRef.current = 0;
        const sheen = sheenRef.current;
        const pt = sheenPointRef.current;
        if (!sheen || !pt) return;
        sheen.style.transform = `translate3d(${(pt.x - HERO_SHEEN_HALF).toFixed(1)}px, ${(pt.y - HERO_SHEEN_HALF).toFixed(1)}px, 0)`;
        sheen.style.opacity = "1";
      });
    }
  };

  const handleFrameEnter = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || reducedMotion) return;
    captureFramePos();
    scheduleSheen(e.clientX, e.clientY);
  };

  const handleFrameMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || reducedMotion) return;
    scheduleSheen(e.clientX, e.clientY);
  };

  const handleFrameLeave = () => {
    frameDocPosRef.current = null;
    if (sheenRafRef.current) {
      cancelAnimationFrame(sheenRafRef.current);
      sheenRafRef.current = 0;
    }
    if (sheenRef.current) {
      sheenRef.current.style.opacity = "0";
    }
  };

  return (
    <section
      id="top"
      aria-labelledby="hero-heading"
      className="relative overflow-hidden border-b border-[var(--border-rail)]"
    >
      {/* Full-bleed Dual-Layer WebGL2 Aurora Shader + Subtle Monospace ASCII Field */}
      <HeroDuskCanvas />

      {/* Theme-aware asymmetric reading scrim behind hero copy while aurora breathes across sky & flanks */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[1]"
        style={{
          background:
            "radial-gradient(ellipse 52% 38% at 28% 18%, color-mix(in srgb, var(--bg-canvas) 74%, transparent) 0%, color-mix(in srgb, var(--bg-canvas) 36%, transparent) 52%, transparent 82%), radial-gradient(ellipse 46% 36% at 74% 22%, color-mix(in srgb, var(--bg-canvas) 62%, transparent) 0%, transparent 78%)",
        }}
      />

      {/* Unified 1280px Observatory Editorial Frame with subtle vertical guide rails on xl+ */}
      <div className="relative z-10 mx-auto max-w-[1280px] px-5 pt-24 pb-12 sm:px-8 sm:pt-28 sm:pb-16 lg:px-12 lg:pt-28 lg:pb-16 xl:border-x xl:border-[var(--border-rail)]">
        {/* Asymmetric 12-Column Editorial Opening */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.16fr)_minmax(0,1fr)] lg:items-end lg:gap-10">
          <div className="min-w-0">
            <h1
              id="hero-heading"
              className="font-display text-[2.5rem] leading-[0.98] font-bold tracking-[-0.045em] text-[var(--text-primary)] sm:text-[3.75rem] lg:text-[4.45rem]"
            >
              <span className="hero-rise block" style={delayStyle(140)}>
                Rest easy.
              </span>
              <span className="hero-rise block" style={delayStyle(280)}>
                Your dailies are&nbsp;handled.
              </span>
            </h1>
          </div>

          <div className="min-w-0 lg:border-l lg:border-[var(--border-rail)] lg:pl-8">
            <p
              className="hero-rise max-w-[44ch] text-pretty text-[15.5px] leading-[1.58] text-[var(--text-secondary)] sm:text-[16.5px]"
              style={delayStyle(400)}
            >
              Overnight daily bots, pre-launch graphics, and live stamina across nine worlds.
            </p>

            <div
              className="hero-rise mt-5 flex flex-wrap items-center gap-x-5 gap-y-3"
              style={delayStyle(520)}
            >
              <TactileDownloadButton
                href={downloadUrl}
                version={version}
              />

              <a
                href={REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="pressable group inline-flex items-center gap-1.5 py-2 text-[14px] font-medium whitespace-nowrap text-[var(--text-secondary)] underline decoration-[var(--border-strong)] underline-offset-4 transition-colors duration-150 hover:text-[var(--text-primary)] hover:decoration-[var(--text-primary)]"
              >
                <span>View source</span>
                <ArrowUpRightIcon
                  size={14}
                  className="opacity-70 transition-transform duration-200 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100"
                />
              </a>
            </div>

            <p
              className="hero-rise font-mono-tech mt-3.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] text-[var(--text-muted)] tabular-nums"
              style={delayStyle(620)}
            >
              <span>Windows 10 &amp; 11</span>
              <span aria-hidden="true" className="opacity-40">
                /
              </span>
              <span>AGPL-3.0</span>
              <span aria-hidden="true" className="opacity-40">
                /
              </span>
              <span>Local-first</span>
            </p>
          </div>
        </div>

        {/* Halcyon App Stage aligned across the full 1280px architectural frame */}
        <div
          ref={stageRef}
          className="hero-stage-in relative z-10 mx-auto mt-7 w-full lg:mt-9"
          style={delayStyle(700)}
        >
          {/* Architectural rail: borderless underline view switcher on left, live coordinates on right */}
          <div className="mb-4 flex items-center justify-between gap-4 border-b border-[var(--border-rail)] pb-0">
            <div
              role="tablist"
              aria-label="Inspect Halcyon desktop screens"
              onKeyDown={(e) => {
                if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                e.preventDefault();
                const idx = APP_VIEWS.findIndex((t) => t.id === activeView);
                const next =
                  APP_VIEWS[
                    (idx + (e.key === "ArrowRight" ? 1 : APP_VIEWS.length - 1)) % APP_VIEWS.length
                  ];
                setActiveView(next.id);
              }}
              className="flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto snap-x snap-mandatory [scrollbar-width:none] sm:gap-2 [&::-webkit-scrollbar]:hidden"
            >
              {APP_VIEWS.map((tab) => {
                const active = tab.id === activeView;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveView(tab.id)}
                    className={`pressable relative shrink-0 snap-start cursor-pointer px-2.5 py-2.5 text-center text-[12.5px] font-medium whitespace-nowrap transition-colors duration-150 sm:px-3.5 sm:text-[13px] ${
                      active
                        ? "text-[var(--text-primary)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span className="relative z-10">{tab.label}</span>
                    {active && (
                      <motion.span
                        layoutId="hero-tab-underline"
                        transition={
                          reducedMotion
                            ? { duration: 0 }
                            : { type: "spring", duration: 0.34, bounce: 0 }
                        }
                        className="pointer-events-none absolute inset-x-1 bottom-0 h-[2px] rounded-full bg-[var(--accent-planet)] sm:inset-x-1.5"
                        style={{
                          boxShadow: "0 0 12px var(--accent-planet-soft)",
                        }}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div
              aria-hidden="true"
              className="font-mono-tech hidden shrink-0 items-center gap-3.5 text-[11px] text-[var(--text-muted)] tabular-nums md:flex"
            >
              <span>04:00 wake</span>
              <span className="opacity-40">/</span>
              <span>~11 MB idle</span>
              <span className="opacity-40">/</span>
              <span>9 worlds</span>
            </div>
          </div>

          {/* Showcase stage framed with subtle architectural corner (+) registration ticks */}
          <div className="relative" style={{ perspective: "1400px" }}>
            <span aria-hidden="true" className="arch-tick -top-[6px] -left-[6px] z-20 hidden sm:block" />
            <span aria-hidden="true" className="arch-tick -top-[6px] -right-[6px] z-20 hidden sm:block" />
            <span aria-hidden="true" className="arch-tick -bottom-[6px] -left-[6px] z-20 hidden sm:block" />
            <span aria-hidden="true" className="arch-tick -bottom-[6px] -right-[6px] z-20 hidden sm:block" />

            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 -top-6 -bottom-8 z-0 overflow-hidden transition-opacity duration-500"
              style={{
                background:
                  "radial-gradient(68% 54% at 50% 38%, var(--accent-planet-soft) 0%, transparent 74%)",
              }}
            />

            <motion.div
              ref={frameRef}
              onPointerEnter={handleFrameEnter}
              onPointerMove={handleFrameMove}
              onPointerLeave={handleFrameLeave}
              style={{
                rotateX,
                transformOrigin: "center top",
              }}
              className="relative z-10 overflow-hidden rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-[1px] shadow-[var(--hero-frame-shadow,0_40px_100px_-28px_rgba(2,4,10,0.68))] will-change-transform md:rounded-[18px]"
            >
              {/* Pointer-tracking luminous border sheen (GPU translate3d, zero gradient repaints) */}
              <div
                ref={sheenRef}
                aria-hidden="true"
                className="pointer-events-none absolute top-0 left-0 z-0 opacity-0 transition-opacity duration-300"
                style={{
                  width: HERO_SHEEN_SIZE,
                  height: HERO_SHEEN_SIZE,
                  background:
                    "radial-gradient(circle closest-side, var(--accent-planet-soft) 0%, transparent 99.2%)",
                }}
              />

              {/* Crisp top edge specular glint */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-12 top-0 z-20 h-px opacity-50"
                style={{
                  background:
                    "linear-gradient(90deg, transparent 0%, var(--accent-planet) 50%, transparent 100%)",
                }}
              />

              {/* Unified responsive Halcyon desktop window showcase (mobile + tablet + desktop) */}
              <HeroAppShowcase activeView={activeView} onSelectView={setActiveView} />
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
}
