import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import NumberFlow from "@number-flow/react";
import {
  BENCHMARK_URL,
  FAQ_ITEMS,
  FOOTPRINT_PROFILES,
  type FootprintId,
} from "../data/halcyonData";
import {
  ArchitecturalFrame,
  ArrowUpRightIcon,
  DotMatrixDitherBar,
} from "./ui/Primitives";
import { ScrollReveal } from "./ui/ScrollReveal";

const PRIVACY_LEDGER = [
  {
    index: "01",
    tag: "DPAPI vault",
    title: "Encrypted on this PC.",
    body: "Logins and session cookies stay inside Windows DPAPI storage on your drive, never uploaded.",
  },
  {
    index: "02",
    tag: "Direct traffic",
    title: "Zero telemetry or relays.",
    body: "Talks straight to HoYoLAB, official game patch CDNs, and GitHub Releases with zero analytics.",
  },
  {
    index: "03",
    tag: "AGPL-3.0 source",
    title: "Fully auditable code.",
    body: "Every Rust command, registry write, and automation wrapper is public and inspectable on GitHub.",
  },
] as const;

function FaqRow({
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
        className="pressable group -mx-3 flex w-[calc(100%+24px)] cursor-pointer items-center justify-between gap-4 rounded-xl px-3 py-4 text-left transition-colors duration-150 hover:bg-[var(--bg-hover)]/50 sm:py-5"
      >
        <span className="text-[16.5px] font-medium text-[var(--text-primary)]">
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

export function LocalFirstPerformance() {
  const reduced = useReducedMotion();
  const [activeProfileId, setActiveProfileId] = useState<FootprintId>("tray");
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const activeProfile =
    FOOTPRINT_PROFILES.find((p) => p.id === activeProfileId) ?? FOOTPRINT_PROFILES[0];

  return (
    <div>
      {/* Full-bleed recessed hardware spec tonal band wrapping #performance & fused #privacy Swiss ledger */}
      <div className="w-full border-y border-[var(--border-rail)] bg-[var(--band-recessed)]">
        <div className="mx-auto max-w-[1280px] px-5 py-14 sm:px-8 sm:py-18 lg:px-12 lg:py-22">
          {/* #performance: Top half of the hardware spec tonal band */}
          <section id="performance" aria-labelledby="perf-heading" className="scroll-mt-28">
            <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)] lg:gap-12">
              {/* Left column: Editorial statement + live monumental RAM readout */}
              <ScrollReveal className="min-w-0">
                <h2
                  id="perf-heading"
                  className="font-display text-balance text-[2.1rem] leading-[1.06] font-semibold tracking-[-0.036em] text-[var(--text-primary)] sm:text-[2.65rem]"
                >
                  Native footprint.{" "}
                  <span className="text-[var(--text-dim)]">
                    Stays completely out of your way.
                  </span>
                </h2>

                {/* Zero-shift CSS grid-stack with invisible ghost sizers for all 3 summaries */}
                <div className="mt-3.5 grid">
                  {FOOTPRINT_PROFILES.map((prof) => (
                    <p
                      key={`ghost-summary-${prof.id}`}
                      aria-hidden="true"
                      className="pointer-events-none invisible col-start-1 row-start-1 select-none text-pretty text-[15px] leading-[1.64]"
                    >
                      {prof.summary}
                    </p>
                  ))}
                  <div className="col-start-1 row-start-1">
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.p
                        key={activeProfile.id}
                        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
                        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                        className="text-pretty text-[15px] leading-[1.64] text-[var(--text-secondary)]"
                      >
                        {activeProfile.summary}
                      </motion.p>
                    </AnimatePresence>
                  </div>
                </div>

                {/* Live animated RAM figure synced to the selected bench state (zero-wrap-shift lockup) */}
                <div className="mt-5 flex flex-col gap-1.5 border-t border-[var(--border-rail)] pt-5 sm:flex-row sm:items-baseline sm:gap-2.5 lg:mt-6 lg:flex-col lg:items-start lg:gap-1.5 lg:pt-6 xl:flex-row xl:items-baseline xl:gap-2.5">
                  <span
                    className="font-display text-[3.5rem] leading-none font-semibold tracking-[-0.04em] whitespace-nowrap tabular-nums sm:text-[4.2rem]"
                    style={{
                      color:
                        activeProfile.id === "electron"
                          ? "var(--text-muted)"
                          : activeProfile.id === "tray"
                            ? "var(--tone-success)"
                            : "var(--accent-planet)",
                    }}
                  >
                    ~<NumberFlow value={activeProfile.ramMb} />
                  </span>
                  <div className="inline-grid">
                    {FOOTPRINT_PROFILES.map((prof) => (
                      <span
                        key={`ghost-boot-${prof.id}`}
                        aria-hidden="true"
                        className="font-mono-tech pointer-events-none invisible col-start-1 row-start-1 select-none whitespace-nowrap text-[14px] font-medium tabular-nums"
                      >
                        MB RAM{" "}
                        <span aria-hidden="true" className="opacity-40">
                          /
                        </span>{" "}
                        {prof.coldBoot}
                      </span>
                    ))}
                    <div className="col-start-1 row-start-1">
                      <AnimatePresence mode="wait" initial={false}>
                        <motion.span
                          key={`boot-${activeProfile.id}`}
                          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={reduced ? { opacity: 0 } : { opacity: 0, y: -3 }}
                          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                          className="font-mono-tech block whitespace-nowrap text-[14px] font-medium text-[var(--text-muted)] tabular-nums"
                        >
                          MB RAM{" "}
                          <span aria-hidden="true" className="opacity-40">
                            /
                          </span>{" "}
                          {activeProfile.coldBoot}
                        </motion.span>
                      </AnimatePresence>
                    </div>
                  </div>
                </div>

                {/* Zero-shift CSS grid-stack for slash-separated spec strip */}
                <div className="mt-3 grid">
                  {FOOTPRINT_PROFILES.map((prof) => (
                    <p
                      key={`ghost-meta-${prof.id}`}
                      aria-hidden="true"
                      className="font-mono-tech pointer-events-none invisible col-start-1 row-start-1 select-none text-[12px] leading-[1.5] tabular-nums"
                    >
                      {prof.idleCpu}{" "}
                      <span aria-hidden="true" className="opacity-40">
                        /
                      </span>{" "}
                      {prof.scheduler}{" "}
                      <span aria-hidden="true" className="opacity-40">
                        /
                      </span>{" "}
                      ~14.5 MB installer
                    </p>
                  ))}
                  <div className="col-start-1 row-start-1">
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.p
                        key={`meta-${activeProfile.id}`}
                        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reduced ? { opacity: 0 } : { opacity: 0, y: -3 }}
                        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                        className="font-mono-tech text-[12px] leading-[1.5] text-[var(--text-muted)] tabular-nums"
                      >
                        {activeProfile.idleCpu}{" "}
                        <span aria-hidden="true" className="opacity-40">
                          /
                        </span>{" "}
                        {activeProfile.scheduler}{" "}
                        <span aria-hidden="true" className="opacity-40">
                          /
                        </span>{" "}
                        ~14.5 MB installer
                      </motion.p>
                    </AnimatePresence>
                  </div>
                </div>

                <div className="mt-4 sm:mt-5">
                  <a
                    href={BENCHMARK_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="pressable group inline-flex items-center gap-1.5 text-[13.5px] font-medium text-[var(--accent-planet)] underline decoration-[var(--accent-planet)]/45 underline-offset-4 transition-colors hover:text-[var(--accent-cobalt)] hover:decoration-[var(--accent-cobalt)]"
                  >
                    <span>Read full benchmark methodology</span>
                    <ArrowUpRightIcon
                      size={14}
                      className="transition-transform duration-200 ease-out group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                    />
                  </a>
                </div>
              </ScrollReveal>

              {/* Right column: Flat matte 3-state Bayer LED Memory Bench inside precision ArchitecturalFrame */}
              <ScrollReveal delay={0.12} className="min-w-0">
                <ArchitecturalFrame>
                  <div className="overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-4 py-3 sm:px-5">
                      <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
                        Runtime footprint comparison
                      </span>

                      <span className="font-mono-tech text-[11px] text-[var(--text-muted)] tabular-nums">
                        Tauri v2{" "}
                        <span aria-hidden="true" className="opacity-45">
                          /
                        </span>{" "}
                        WebView2
                      </span>
                    </div>

                    <div
                      role="radiogroup"
                      aria-label="Inspect runtime memory states"
                      className="space-y-2.5 p-3.5 sm:p-5"
                    >
                      {FOOTPRINT_PROFILES.map((prof) => {
                        const selected = prof.id === activeProfileId;
                        return (
                          <button
                            key={prof.id}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            onClick={() => setActiveProfileId(prof.id)}
                            className={`pressable w-full cursor-pointer rounded-xl px-4 py-3.5 text-left transition-[transform,background-color,border-color] duration-150 ${
                              selected
                                ? "bg-[var(--bg-card-active)] ring-1 ring-[var(--border-strong)]"
                                : "bg-[var(--bg-recessed-soft)] ring-1 ring-transparent hover:bg-[var(--bg-hover)]"
                            }`}
                          >
                            <div className="mb-2.5 flex items-center justify-between gap-3 text-[12.5px]">
                              <span className="flex min-w-0 items-center gap-2.5">
                                <span
                                  aria-hidden="true"
                                  className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors duration-150 ${
                                    selected
                                      ? "border-[var(--accent-planet)] bg-[var(--accent-planet-soft)]"
                                      : "border-[var(--border-strong)] bg-transparent"
                                  }`}
                                >
                                  <motion.span
                                    initial={false}
                                    animate={{
                                      scale: selected ? 1 : 0,
                                      opacity: selected ? 1 : 0,
                                    }}
                                    transition={
                                      reduced
                                        ? { duration: 0 }
                                        : { type: "spring", duration: 0.28, bounce: 0 }
                                    }
                                    className="h-2 w-2 rounded-full bg-[var(--accent-planet)]"
                                  />
                                </span>
                                <span
                                  className={`truncate font-medium ${
                                    selected
                                      ? "text-[var(--text-primary)]"
                                      : "text-[var(--text-secondary)]"
                                  }`}
                                >
                                  {prof.shortLabel}
                                </span>
                              </span>
                              <span
                                className="font-mono-tech shrink-0 whitespace-nowrap font-semibold tabular-nums"
                                style={{
                                  color: selected
                                    ? prof.id === "electron"
                                      ? "var(--text-secondary)"
                                      : prof.color
                                    : "var(--text-secondary)",
                                }}
                              >
                                {prof.ramRange}
                              </span>
                            </div>

                            <DotMatrixDitherBar
                              percent={prof.pct}
                              color={prof.color}
                              heightPx={18}
                              mode="matrix"
                              animated={selected}
                              ariaLabel={`${prof.shortLabel}: ${prof.ramRange}`}
                            />

                            <div className="font-mono-tech mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-muted)] tabular-nums sm:flex-nowrap sm:justify-between">
                              <span className="whitespace-nowrap">{prof.coldBoot}</span>
                              <span className="whitespace-nowrap">{prof.idleCpu}</span>
                              <span
                                className={`whitespace-nowrap ${
                                  selected
                                    ? "text-[var(--text-primary)]"
                                    : "text-[var(--text-secondary)]"
                                }`}
                              >
                                {prof.scheduler}
                              </span>
                            </div>
                          </button>
                        );
                      })}

                      <p className="pt-1 text-[11.5px] text-[var(--text-muted)]">
                        Halcyon process only.
                      </p>
                    </div>
                  </div>
                </ArchitecturalFrame>
              </ScrollReveal>
            </div>
          </section>

          {/* #privacy: Bottom half of the SAME tonal band (Fused Swiss Hairline Spec Ledger) */}
          <section
            id="privacy"
            aria-labelledby="privacy-heading"
            className="mt-12 scroll-mt-24 border-t border-[var(--border-rail)] pt-12 lg:mt-16 lg:pt-16"
          >
            <ScrollReveal className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
              <h2
                id="privacy-heading"
                className="font-display text-balance text-[2rem] leading-[1.06] font-semibold tracking-[-0.036em] text-[var(--text-primary)] sm:text-[2.45rem]"
              >
                Your PC. Your data.{" "}
                <span className="text-[var(--text-dim)]">Zero middlemen.</span>
              </h2>
              <p className="font-mono-tech text-[12px] text-[var(--text-muted)] tabular-nums lg:pb-1">
                Local-first architecture{" "}
                <span aria-hidden="true" className="opacity-45">
                  /
                </span>{" "}
                Windows DPAPI
              </p>
            </ScrollReveal>

            <div className="mt-8 grid grid-cols-1 divide-y divide-[var(--border-rail)] border-t border-[var(--border-rail)] md:grid-cols-3 md:divide-x md:divide-y-0">
              {PRIVACY_LEDGER.map((entry, idx) => {
                const cellSpacing =
                  idx === 0
                    ? "py-6 md:py-7 md:pr-8"
                    : idx === 1
                      ? "py-6 md:px-8 md:py-7"
                      : "py-6 md:py-7 md:pl-8";
                return (
                  <div key={entry.index} className={cellSpacing}>
                    <ScrollReveal delay={0.05 * idx}>
                      <div className="font-mono-tech text-[11px] text-[var(--accent-planet)] tabular-nums">
                        {entry.index}{" "}
                        <span aria-hidden="true" className="opacity-45">
                          /
                        </span>{" "}
                        {entry.tag}
                      </div>
                      <h3 className="mt-2.5 text-[18px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                        {entry.title}
                      </h3>
                      <p className="mt-2 text-pretty text-[14.5px] leading-[1.62] text-[var(--text-secondary)]">
                        {entry.body}
                      </p>
                    </ScrollReveal>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      {/* #faq: Back on main canvas below the recessed hardware spec band */}
      <section
        id="faq"
        aria-labelledby="faq-heading"
        className="mx-auto max-w-[1280px] scroll-mt-24 px-5 pt-14 pb-10 sm:px-8 sm:pt-18 sm:pb-12 lg:px-12 lg:pt-22 lg:pb-14"
      >
        <div className="grid grid-cols-1 gap-7 lg:grid-cols-[minmax(0,0.65fr)_minmax(0,1.35fr)] lg:gap-14">
          <ScrollReveal className="lg:sticky lg:top-28 lg:self-start">
            <h2
              id="faq-heading"
              className="font-display text-balance text-[2rem] leading-[1.08] font-semibold tracking-[-0.035em] text-[var(--text-primary)] sm:text-[2.45rem]"
            >
              Straight answers{" "}
              <span className="text-[var(--text-dim)]">before you install.</span>
            </h2>
            <p className="mt-3 text-pretty text-[14.5px] leading-[1.6] text-[var(--text-muted)]">
              Everything runs locally on Windows 10 &amp; 11.
            </p>
          </ScrollReveal>

          <div className="divide-y divide-[var(--border-rail)] border-t border-[var(--border-rail)]">
            {FAQ_ITEMS.map((item, idx) => (
              <div key={item.q}>
                <ScrollReveal delay={0.04 * Math.min(idx, 5)} y={12}>
                  <FaqRow
                    question={item.q}
                    answer={item.a}
                    open={openFaq === idx}
                    onToggle={() => setOpenFaq((prev) => (prev === idx ? null : idx))}
                  />
                </ScrollReveal>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
