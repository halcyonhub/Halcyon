import { useEffect, useRef, useState, type CSSProperties } from "react";
import { motion, useReducedMotion } from "motion/react";
import { HeroAppShowcase, type HeroAppViewId } from "@site/components/HeroAppShowcase";
import { TactileDownloadButton } from "@site/components/ui/Primitives";
import { REPO_URL } from "@site/data/halcyonData";
import { ReadingVeil } from "./ReadingVeil";

interface ObservatoryHeroProps {
  downloadUrl: string;
  exeSize: string;
  msiUrl: string;
  releaseNotesUrl: string;
}

const APP_VIEWS: readonly { id: HeroAppViewId; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "profiles", label: "Profiles" },
  { id: "routines", label: "Routines" },
  { id: "graphics", label: "Graphics" },
];

interface OrbitMedallion {
  id: string;
  icon: string;
  size: number;
  tilt: string;
  drift: string;
  dur: string;
  delay: string;
  opacity: number;
  posClass: string;
  hoyoCrop?: boolean;
}

const ORBIT_MEDALLIONS: readonly OrbitMedallion[] = [
  // Left flank
  {
    id: "genshin",
    icon: "./assets/icon-genshin.jpg",
    size: 52,
    tilt: "-8deg",
    drift: "-5px",
    dur: "8.4s",
    delay: "-1.2s",
    opacity: 0.46,
    posClass: "left-[4%] top-[86px] xl:left-[7%] xl:top-[94px]",
    hoyoCrop: true,
  },
  {
    id: "arknights",
    icon: "./assets/icon-arknights.jpg",
    size: 68,
    tilt: "7deg",
    drift: "-7px",
    dur: "9.2s",
    delay: "-3.6s",
    opacity: 0.78,
    posClass: "left-[1.5%] top-[194px] xl:left-[4%] xl:top-[204px]",
  },
  {
    id: "wuwa",
    icon: "./assets/icon-wuwa.jpg",
    size: 58,
    tilt: "-5deg",
    drift: "-6px",
    dur: "7.8s",
    delay: "-5.1s",
    opacity: 0.56,
    posClass: "left-[8%] top-[312px] xl:left-[12.5%] xl:top-[328px]",
  },
  // Right flank
  {
    id: "hsr",
    icon: "./assets/icon-hsr.jpg",
    size: 54,
    tilt: "9deg",
    drift: "-5px",
    dur: "8.8s",
    delay: "-2.4s",
    opacity: 0.46,
    posClass: "right-[4.5%] top-[80px] xl:right-[7.5%] xl:top-[88px]",
    hoyoCrop: true,
  },
  {
    id: "zzz",
    icon: "./assets/icon-zzz.jpg",
    size: 68,
    tilt: "-6deg",
    drift: "-7px",
    dur: "9.5s",
    delay: "-0.8s",
    opacity: 0.78,
    posClass: "right-[1.5%] top-[188px] xl:right-[4%] xl:top-[198px]",
    hoyoCrop: true,
  },
  {
    id: "endfield",
    icon: "./assets/icon-endfield.jpg",
    size: 56,
    tilt: "5deg",
    drift: "-6px",
    dur: "8.1s",
    delay: "-4.3s",
    opacity: 0.54,
    posClass: "right-[8%] top-[314px] xl:right-[12.5%] xl:top-[330px]",
  },
];

const TAB_SPRING = { type: "spring", stiffness: 420, damping: 34, mass: 0.7 } as const;

/**
 * Chapter 0: Centered architectural Hero pairing monumental 2-line display typography,
 * orbiting game emblem medallions on desktop flanks, anchored primary + secondary
 * download metadata, and a compact floating screen switcher above the live Halcyon
 * desktop window.
 */
export function ObservatoryHero({
  downloadUrl,
  exeSize,
  msiUrl,
  releaseNotesUrl,
}: ObservatoryHeroProps) {
  const [activeView, setActiveView] = useState<HeroAppViewId>("overview");
  const reducedMotion = Boolean(useReducedMotion());
  const sectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        const visible = Boolean(entry?.isIntersecting);
        if (visible) {
          delete el.dataset.heroOffscreen;
        } else {
          el.dataset.heroOffscreen = "true";
        }
      },
      { threshold: 0 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <section
      ref={sectionRef}
      id="top"
      aria-labelledby="obs-hero-heading"
      className="relative z-10 overflow-hidden"
    >
      <div className="relative z-10 mx-auto max-w-[1320px] px-5 pt-24 pb-12 sm:px-8 sm:pt-28 sm:pb-16 lg:px-10 lg:pt-32 lg:pb-18 xl:px-12 xl:pt-34">
        {/* Subtle orbiting game emblem medallions flanking the upper hero sky on desktop */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 hidden h-[440px] select-none lg:block"
        >
          {ORBIT_MEDALLIONS.map((item) => (
            <div
              key={item.id}
              className={`hero-orbit-float absolute rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-1.5 shadow-[var(--hero-medallion-shadow)] ${item.posClass}`}
              style={
                {
                  width: item.size,
                  height: item.size,
                  opacity: item.opacity,
                  "--orbit-tilt": item.tilt,
                  "--orbit-drift": item.drift,
                  "--orbit-dur": item.dur,
                  "--orbit-delay": item.delay,
                } as CSSProperties
              }
            >
              <div className="h-full w-full overflow-hidden rounded-[10px] bg-[var(--bg-elevated)]">
                <img
                  src={item.icon}
                  alt=""
                  width={item.size}
                  height={item.size}
                  loading="eager"
                  decoding="async"
                  draggable={false}
                  className={`h-full w-full object-cover ${
                    item.hoyoCrop ? "scale-[1.28] object-[50%_20%]" : ""
                  }`}
                />
              </div>
            </div>
          ))}
        </div>

        {/* Centered monumental editorial composition */}
        <div className="relative z-10 mx-auto flex max-w-[760px] flex-col items-center text-center">
          <ReadingVeil strength="standard" className="-inset-x-28 -inset-y-18" />

          <h1
            id="obs-hero-heading"
            className="obs-display-hero v2-readable-text text-[2.65rem] text-[var(--text-primary)] sm:text-[3.75rem] lg:text-[4.5rem] xl:text-[4.85rem]"
          >
            <span
              className="hero-rise block"
              style={{ "--enter-delay": "25ms" } as CSSProperties}
            >
              Rest easy.
            </span>
            <span
              className="hero-rise block"
              style={{ "--enter-delay": "85ms" } as CSSProperties}
            >
              Your dailies are{" "}
              <span className="text-[var(--text-dim)]">handled.</span>
            </span>
          </h1>

          <p
            className="hero-rise v2-readable-text mt-4 max-w-[46ch] text-balance text-[16px] leading-[1.58] text-[var(--text-secondary)] sm:text-[17.5px]"
            style={{ "--enter-delay": "140ms" } as CSSProperties}
          >
            Overnight daily bots, pre-launch graphics, and live stamina across nine worlds.
          </p>

          <div
            className="hero-rise mt-7 flex flex-col items-center"
            style={{ "--enter-delay": "195ms" } as CSSProperties}
          >
            <TactileDownloadButton href={downloadUrl} />

            <div className="v2-readable-text mt-3.5 flex flex-col items-center">
              <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[13px] text-[var(--text-muted)]">
                <a
                  href={REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 transition-colors duration-150 hover:text-[var(--text-primary)]"
                >
                  <span>View on GitHub</span>
                  <span aria-hidden="true" className="text-[11px] opacity-80">
                    &#8599;
                  </span>
                </a>
                <span aria-hidden="true" className="text-[var(--text-subtle)]/60">
                  &middot;
                </span>
                <a
                  href={releaseNotesUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="transition-colors duration-150 hover:text-[var(--text-primary)]"
                >
                  Release notes
                </a>
              </div>

              <p className="mt-1.5 text-[12px] text-[var(--text-subtle)] tabular-nums">
                Windows 10/11 &middot; {exeSize} installer &middot;{" "}
                <a
                  href={msiUrl}
                  className="underline decoration-[var(--border-strong)] underline-offset-2 transition-colors duration-150 hover:text-[var(--text-secondary)] hover:decoration-[var(--text-secondary)]"
                >
                  MSI
                </a>{" "}
                also available
              </p>
            </div>
          </div>
        </div>

        {/* Live Halcyon Desktop Window with compact centered screen switcher */}
        <div
          id="hub"
          className="hero-stage-in relative z-10 mx-auto mt-10 max-w-[1220px] sm:mt-12 lg:mt-14"
          style={{ "--enter-delay": "250ms" } as CSSProperties}
        >
          <div className="mb-4 flex justify-center">
            <div
              role="tablist"
              aria-label="Halcyon screens"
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
              className="inline-flex max-w-full flex-nowrap items-center gap-0.5 overflow-x-auto rounded-full border border-[var(--v2-glass-border)] bg-[var(--bg-recessed)]/90 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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
                    className={`pressable relative shrink-0 cursor-pointer rounded-full px-3.5 py-1.5 text-center text-[12.5px] font-medium whitespace-nowrap transition-colors duration-150 sm:px-4 sm:text-[13px] ${
                      active
                        ? "text-[var(--text-primary)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="v2-hero-tab-pill"
                        transition={reducedMotion ? { duration: 0 } : TAB_SPRING}
                        className="pointer-events-none absolute inset-0 rounded-full bg-[var(--seg-active-bg)] ring-1 ring-[var(--border-hairline)]"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="overflow-hidden rounded-[14px] border border-[var(--v2-glass-border)] bg-[var(--bg-canvas)] shadow-[var(--hero-frame-shadow,0_40px_100px_-28px_rgba(2,4,10,0.68))] md:rounded-[18px]">
            <HeroAppShowcase activeView={activeView} onSelectView={setActiveView} />
          </div>
        </div>
      </div>
    </section>
  );
}
