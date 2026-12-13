import { useState, type CSSProperties } from "react";
import { motion, useReducedMotion } from "motion/react";
import { HeroAppShowcase, type HeroAppViewId } from "@site/components/HeroAppShowcase";
import { TactileDownloadButton } from "@site/components/ui/Primitives";
import { ReadingVeil } from "./ReadingVeil";

interface ObservatoryHeroProps {
  downloadUrl: string;
}

const APP_VIEWS: readonly { id: HeroAppViewId; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "profiles", label: "Profiles" },
  { id: "routines", label: "Routines" },
  { id: "graphics", label: "Graphics" },
];

const TAB_SPRING = { type: "spring", stiffness: 420, damping: 34, mass: 0.7 } as const;

/**
 * Chapter 0: Centered architectural Hero pairing monumental 2-line display typography,
 * a singular primary CTA, and a compact floating screen switcher above the live
 * Halcyon desktop window — symmetric with the aurora sky and rising planet finale.
 */
export function ObservatoryHero({ downloadUrl }: ObservatoryHeroProps) {
  const [activeView, setActiveView] = useState<HeroAppViewId>("overview");
  const reducedMotion = Boolean(useReducedMotion());

  return (
    <section
      id="top"
      aria-labelledby="obs-hero-heading"
      className="relative z-10 overflow-hidden"
    >
      <div className="relative z-10 mx-auto max-w-[1320px] px-5 pt-28 pb-12 sm:px-8 sm:pt-36 sm:pb-16 lg:px-10 lg:pt-40 lg:pb-20 xl:px-12 xl:pt-44">
        {/* Centered monumental editorial composition */}
        <div className="relative mx-auto flex max-w-[820px] flex-col items-center text-center">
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
            className="hero-rise v2-readable-text mt-5 max-w-[46ch] text-balance text-[16px] leading-[1.58] text-[var(--text-secondary)] sm:text-[17.5px]"
            style={{ "--enter-delay": "140ms" } as CSSProperties}
          >
            Overnight daily bots, pre-launch graphics, and live stamina across nine worlds.
          </p>

          <div
            className="hero-rise mt-8 flex flex-wrap items-center justify-center gap-3"
            style={{ "--enter-delay": "195ms" } as CSSProperties}
          >
            <TactileDownloadButton href={downloadUrl} />
          </div>
        </div>

        {/* Live Halcyon Desktop Window with compact centered screen switcher */}
        <div
          id="hub"
          className="hero-stage-in relative z-10 mx-auto mt-16 max-w-[1220px] sm:mt-20 lg:mt-24 xl:mt-28"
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
