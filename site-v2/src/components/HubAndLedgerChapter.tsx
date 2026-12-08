import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import NumberFlow from "@number-flow/react";
import { CrossSlide, DotMatrixDitherBar } from "@site/components/ui/Primitives";
import { ScrollReveal } from "@site/components/ui/ScrollReveal";
import {
  BENCHMARK_URL,
  FAQ_ITEMS,
  FOOTPRINT_PROFILES,
  type FootprintId,
} from "@site/data/halcyonData";
import { ReadingVeil } from "./ReadingVeil";

const SPEC_SPRING = { type: "spring", stiffness: 420, damping: 34, mass: 0.7 } as const;

const TRUST_LEDGER = [
  {
    title: "Encrypted on this PC.",
    body: "Logins and session cookies stay inside Windows DPAPI storage on your drive, never uploaded.",
  },
  {
    title: "Zero telemetry or relays.",
    body: "Talks straight to HoYoLAB, official game patch CDNs, and GitHub Releases.",
  },
  {
    title: "Fully auditable source.",
    body: "Inspect every Rust command, registry edit, and automation script under AGPL-3.0.",
  },
] as const;

function FaqAccordionRow({
  question,
  answer,
  open,
  onToggle,
}: {
  question: string;
  answer: string;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="pressable group flex w-full cursor-pointer items-center justify-between gap-4 py-5 text-left transition-colors duration-150"
      >
        <span className="text-[16px] font-medium text-[var(--text-primary)] transition-colors duration-150 group-hover:text-[var(--accent-planet)] sm:text-[17px]">
          {question}
        </span>
        <span
          aria-hidden="true"
          className="flex h-6 w-6 shrink-0 items-center justify-center text-[var(--accent-planet)] transition-transform duration-200 ease-out"
          style={{ transform: open ? "rotate(45deg)" : "rotate(0deg)" }}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path
              d="M7 2v10M2 7h10"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
        </span>
      </button>

      <div
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <div className="overflow-hidden">
          <div className="pb-5 pr-8 text-pretty text-[15px] leading-[1.68] text-[var(--text-secondary)]">
            {answer}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Full-bleed recessed tonal band for Performance & Privacy, followed by clean hairline FAQ.
 * Zero card-in-card nesting and zero decorative filler tags.
 */
export function HubAndLedgerChapter() {
  const reduced = Boolean(useReducedMotion());
  const [activeProfileId, setActiveProfileId] = useState<FootprintId>("tray");
  const [profileDir, setProfileDir] = useState<1 | -1>(1);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const activeIdx = Math.max(
    0,
    FOOTPRINT_PROFILES.findIndex((p) => p.id === activeProfileId)
  );
  const activeProfile = FOOTPRINT_PROFILES[activeIdx] ?? FOOTPRINT_PROFILES[0];

  const handleSelectProfile = (nextId: FootprintId) => {
    if (nextId === activeProfileId) return;
    const nextIdx = FOOTPRINT_PROFILES.findIndex((p) => p.id === nextId);
    setProfileDir(nextIdx >= activeIdx ? 1 : -1);
    setActiveProfileId(nextId);
  };

  const activeTone =
    activeProfile.id === "electron"
      ? "var(--text-muted)"
      : activeProfile.id === "tray"
        ? "var(--tone-success)"
        : "var(--accent-planet)";

  return (
    <div className="relative z-10">
      {/* Open-sky Performance & Privacy section (zero horizontal section borders cutting through aurora) */}
      <section id="specs" aria-labelledby="specs-heading" className="w-full scroll-mt-16">
        <div className="mx-auto max-w-[1320px] px-5 py-16 sm:px-8 sm:py-22 lg:px-10 lg:py-26 xl:px-12">
          <ScrollReveal>
            <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)] lg:items-start lg:gap-16">
              {/* Left: Monumental live RAM figure */}
              <div className="relative min-w-0">
                <ReadingVeil strength="strong" className="-inset-x-24 -inset-y-20" />
                <h2
                  id="specs-heading"
                  className="font-display v2-readable-text text-balance text-[2rem] leading-[1.06] font-semibold tracking-[-0.036em] text-[var(--text-primary)] sm:text-[2.45rem]"
                >
                  Built light.{" "}
                  <span className="text-[var(--text-dim)]">Stays out of your way.</span>
                </h2>

                <div className="mt-6 flex flex-col gap-1.5 sm:flex-row sm:items-baseline sm:gap-3 lg:flex-col lg:items-start lg:gap-1.5 xl:flex-row xl:items-baseline xl:gap-3">
                  <span
                    className="font-display inline-block origin-left text-[3.85rem] leading-none font-bold tracking-[-0.05em] whitespace-nowrap tabular-nums transition-colors duration-300 sm:text-[4.8rem]"
                    style={{ color: activeTone }}
                  >
                    ~<NumberFlow value={activeProfile.ramMb} />
                  </span>

                  <div className="inline-grid overflow-hidden">
                    {FOOTPRINT_PROFILES.map((prof) => (
                      <span
                        key={`ghost-boot-${prof.id}`}
                        aria-hidden="true"
                        className="font-mono-tech pointer-events-none invisible col-start-1 row-start-1 whitespace-nowrap text-[13.5px] font-medium tabular-nums select-none"
                      >
                        MB RAM / {prof.coldBoot}
                      </span>
                    ))}
                    <CrossSlide
                      contentKey={`boot-${activeProfile.id}`}
                      offsetY={profileDir * 8}
                      className="col-start-1 row-start-1"
                      itemClassName="font-mono-tech block whitespace-nowrap text-[13.5px] font-medium text-[var(--text-muted)] tabular-nums"
                    >
                      MB RAM{" "}
                      <span aria-hidden="true" className="opacity-45">
                        /
                      </span>{" "}
                      {activeProfile.coldBoot}
                    </CrossSlide>
                  </div>
                </div>

                {/* Live responsive comparison badge */}
                <div className="mt-4 flex items-center gap-3">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full transition-colors duration-300"
                    style={{ backgroundColor: activeTone }}
                  />
                  <CrossSlide
                    contentKey={`delta-${activeProfile.id}`}
                    offsetY={profileDir * 8}
                    className="h-[18px] flex-1"
                    itemClassName="font-mono-tech v2-readable-text block text-[12px] font-medium tabular-nums transition-colors duration-300"
                    itemStyle={{ color: activeTone }}
                  >
                    {activeProfile.deltaLabel}
                  </CrossSlide>
                </div>

                {/* Zero-shift directional cross-slide profile summary */}
                <div className="mt-4 grid overflow-hidden">
                  {FOOTPRINT_PROFILES.map((prof) => (
                    <p
                      key={`ghost-summary-${prof.id}`}
                      aria-hidden="true"
                      className="pointer-events-none invisible col-start-1 row-start-1 text-pretty text-[15px] leading-[1.64] select-none"
                    >
                      {prof.summary}
                    </p>
                  ))}
                  <CrossSlide
                    contentKey={`summary-${activeProfile.id}`}
                    offsetY={profileDir * 8}
                    duration={0.24}
                    className="col-start-1 row-start-1"
                    itemClassName="v2-readable-text text-pretty text-[15px] leading-[1.64] text-[var(--text-secondary)]"
                  >
                    {activeProfile.summary}
                  </CrossSlide>
                </div>

                <div className="mt-5">
                  <a
                    href={BENCHMARK_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="pressable inline-flex items-center text-[13.5px] font-medium text-[var(--accent-planet)] underline decoration-[var(--accent-planet)]/45 underline-offset-4 transition-colors hover:text-[var(--accent-cobalt)] hover:decoration-[var(--accent-cobalt)]"
                  >
                    Read benchmark methodology
                  </a>
                </div>
              </div>

              {/* Right: Bare hairline memory comparison rows */}
              <div className="relative min-w-0">
                <ReadingVeil strength="strong" className="-inset-x-24 -inset-y-20" />
                <div
                  role="radiogroup"
                  aria-label="Compare memory states"
                  className="v2-readable-text divide-y divide-[var(--v2-hud-line)] border-t border-b border-[var(--v2-hud-line)]"
                >
                  {FOOTPRINT_PROFILES.map((prof) => {
                    const selected = prof.id === activeProfileId;
                    const profTone = prof.id === "electron" ? "var(--text-muted)" : prof.color;
                    return (
                      <motion.button
                        key={prof.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => handleSelectProfile(prof.id)}
                        whileTap={reduced ? undefined : { scale: 0.996 }}
                        transition={reduced ? { duration: 0 } : SPEC_SPRING}
                        className="group relative w-full cursor-pointer py-5 pr-3 pl-4 text-left transition-colors duration-200"
                      >
                        {/* Gliding shared-layout subtle row wash */}
                        {selected && (
                          <motion.span
                            layoutId="v2-specs-active-wash"
                            aria-hidden="true"
                            transition={reduced ? { duration: 0 } : SPEC_SPRING}
                            className="pointer-events-none absolute inset-y-1 inset-x-0 -z-10 rounded-[10px]"
                            style={{
                              backgroundColor: `color-mix(in srgb, ${profTone} 7%, transparent)`,
                            }}
                          />
                        )}

                        {/* Gliding shared-layout colored indicator rail */}
                        {selected && (
                          <motion.span
                            layoutId="v2-specs-active-rail"
                            aria-hidden="true"
                            transition={reduced ? { duration: 0 } : SPEC_SPRING}
                            className="pointer-events-none absolute inset-y-3 left-0 w-[2.5px] rounded-full"
                            style={{ backgroundColor: profTone }}
                          />
                        )}

                        <div className="mb-3 flex items-center justify-between gap-3 text-[13.5px]">
                          <span className="flex min-w-0 items-center gap-2.5">
                            <span
                              aria-hidden="true"
                              className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors duration-200 ${
                                selected
                                  ? "border-[var(--accent-planet)]"
                                  : "border-[var(--border-strong)] group-hover:border-[var(--text-muted)]"
                              }`}
                              style={selected ? { borderColor: profTone } : undefined}
                            >
                              <motion.span
                                initial={false}
                                animate={{
                                  scale: selected ? 1 : 0,
                                  opacity: selected ? 1 : 0,
                                }}
                                transition={reduced ? { duration: 0 } : SPEC_SPRING}
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: profTone }}
                              />
                            </span>
                            <span
                              className={`truncate transition-[color,transform] duration-200 ease-out ${
                                selected
                                  ? "font-semibold text-[var(--text-primary)]"
                                  : "font-medium text-[var(--text-secondary)] group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]"
                              }`}
                            >
                              {prof.shortLabel}
                            </span>
                          </span>
                          <motion.span
                            animate={reduced ? undefined : { scale: selected ? 1.03 : 1 }}
                            transition={reduced ? { duration: 0 } : SPEC_SPRING}
                            className="font-mono-tech shrink-0 origin-right whitespace-nowrap font-semibold tabular-nums transition-colors duration-200"
                            style={{
                              color: selected
                                ? prof.id === "electron"
                                  ? "var(--text-primary)"
                                  : prof.color
                                : "var(--text-secondary)",
                            }}
                          >
                            {prof.ramRange}
                          </motion.span>
                        </div>

                        <DotMatrixDitherBar
                          percent={prof.pct}
                          color={prof.color}
                          heightPx={16}
                          mode="matrix"
                          animated={selected}
                          ariaLabel={`${prof.shortLabel}: ${prof.ramRange}`}
                        />

                        <div className="font-mono-tech mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] tabular-nums transition-colors duration-200 sm:flex-nowrap sm:justify-between">
                          <span
                            className={`whitespace-nowrap transition-colors duration-200 ${
                              selected ? "text-[var(--text-secondary)]" : "text-[var(--text-muted)]"
                            }`}
                          >
                            {prof.coldBoot}
                          </span>
                          <span
                            className={`whitespace-nowrap transition-colors duration-200 ${
                              selected ? "text-[var(--text-secondary)]" : "text-[var(--text-muted)]"
                            }`}
                          >
                            {prof.idleCpu}
                          </span>
                          <span
                            className={`whitespace-nowrap transition-colors duration-200 ${
                              selected
                                ? "font-medium text-[var(--text-primary)]"
                                : "text-[var(--text-secondary)]"
                            }`}
                          >
                            {prof.scheduler}
                          </span>
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Clean 3-column hairline trust row (zero numbered earmarks) */}
            <div className="relative mt-14 grid grid-cols-1 divide-y divide-[var(--v2-hud-line)] border-t border-[var(--v2-hud-line)] md:grid-cols-3 md:divide-x md:divide-y-0">
              <ReadingVeil strength="strong" className="-inset-x-24 -inset-y-16" />
              {TRUST_LEDGER.map((entry, idx) => {
                const cellSpacing =
                  idx === 0
                    ? "pt-6 pb-6 md:pt-8 md:pr-8 md:pb-0"
                    : idx === 1
                      ? "py-6 md:px-8 md:pt-8 md:pb-0"
                      : "pt-6 md:pt-8 md:pl-8";
                return (
                  <div key={entry.title} className={cellSpacing}>
                    <h3 className="v2-readable-text text-[17px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                      {entry.title}
                    </h3>
                    <p className="v2-readable-text mt-2 text-pretty text-[14.5px] leading-[1.62] text-[var(--text-secondary)]">
                      {entry.body}
                    </p>
                  </div>
                );
              })}
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* Clean unboxed 2-Column Hairline FAQ */}
      <section id="faq" aria-labelledby="faq-heading" className="scroll-mt-20">
        <div className="mx-auto max-w-[1320px] px-5 py-16 sm:px-8 sm:py-20 lg:px-10 lg:py-24 xl:px-12">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,0.62fr)_minmax(0,1.38fr)] lg:gap-14">
            <ScrollReveal className="relative lg:sticky lg:top-24 lg:self-start">
              <ReadingVeil strength="strong" className="-inset-x-24 -inset-y-20" />
              <h2
                id="faq-heading"
                className="font-display v2-readable-text text-balance text-[2rem] leading-[1.06] font-bold tracking-[-0.04em] text-[var(--text-primary)] sm:text-[2.5rem]"
              >
                Straight answers{" "}
                <span className="text-[var(--text-dim)]">before you install.</span>
              </h2>
            </ScrollReveal>

            <ScrollReveal delay={0.06} className="relative">
              <ReadingVeil strength="strong" className="-inset-x-24 -inset-y-20" />
              <div className="v2-readable-text divide-y divide-[var(--v2-hud-line)] border-t border-b border-[var(--v2-hud-line)]">
                {FAQ_ITEMS.map((item, idx) => (
                  <FaqAccordionRow
                    key={item.q}
                    question={item.q}
                    answer={item.a}
                    open={openFaq === idx}
                    onToggle={() => setOpenFaq((prev) => (prev === idx ? null : idx))}
                  />
                ))}
              </div>
            </ScrollReveal>
          </div>
        </div>
      </section>
    </div>
  );
}
