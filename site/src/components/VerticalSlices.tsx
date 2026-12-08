import { memo, useId } from "react";
import { motion, useReducedMotion } from "motion/react";
import { RoutineSlice } from "./slices/RoutineSlice";
import { UpdatesCheckinSlice } from "./slices/UpdatesCheckinSlice";
import { DiscordPeekSlice } from "./slices/DiscordPeekSlice";
import { ProfilePityShowcase } from "./slices/ProfilePityShowcase";
import { type PityGameId } from "./slices/PitySlice";
import { GraphicsSettingsSlice, type GraphicsGameId } from "./slices/GraphicsSettingsSlice";
import { ArchitecturalFrame } from "./ui/Primitives";
import { ScrollReveal } from "./ui/ScrollReveal";
import { SectionBoundary } from "./ui/SectionBoundary";

const PITY_TABS: { id: PityGameId; label: string }[] = [
  { id: "genshin", label: "Genshin" },
  { id: "hsr", label: "Star Rail" },
  { id: "zzz", label: "ZZZ" },
];

const GRAPHICS_TABS: { id: GraphicsGameId; label: string }[] = [
  { id: "genshin", label: "Genshin" },
  { id: "hsr", label: "Star Rail" },
  { id: "zzz", label: "ZZZ" },
  { id: "endfield", label: "Endfield" },
];

const ROUTINE_CHRONOLOGY = [
  {
    time: "04:00",
    title: "Wake PC from sleep",
    detail: "Windows Task Scheduler triggers your nightly routine automatically.",
  },
  {
    time: "04:01",
    title: "Run chained bot queue",
    detail: "Launches BetterGI, March 7th, and OneDragon in order with timeouts.",
  },
  {
    time: "04:12",
    title: "Capture logs and sleep",
    detail: "Saves screenshots, closes every client cleanly, and suspends Windows.",
  },
] as const;

const UPDATE_LEDGER = [
  { label: "Official patches", detail: "Direct CDN pre-download" },
  { label: "HoYoLAB check-ins", detail: "Claimed on schedule" },
  { label: "Community bots", detail: "One-click release sync" },
] as const;

const CALIBRATION_MARKS = [
  { label: "60 Hz", mobile: true },
  { label: "120 Hz", mobile: true },
  { label: "144 Hz", mobile: false },
  { label: "165 Hz", mobile: false },
  { label: "240 Hz", mobile: true },
  { label: "HDR10", mobile: true },
  { label: "DLSS", mobile: false },
] as const;

const MemoRoutineSlice = memo(RoutineSlice);
const MemoProfilePityShowcase = memo(ProfilePityShowcase);
const MemoUpdatesCheckinSlice = memo(UpdatesCheckinSlice);
const MemoDiscordPeekSlice = memo(DiscordPeekSlice);
const MemoGraphicsSettingsSlice = memo(GraphicsSettingsSlice);

function GameTabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
  panelId,
  idPrefix,
}: {
  label: string;
  tabs: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  panelId: string;
  idPrefix: string;
}) {
  const reduced = useReducedMotion();

  return (
    <div
      role="tablist"
      aria-label={label}
      className="inline-flex max-w-full flex-nowrap items-center gap-0.5 overflow-x-auto rounded-full border border-[var(--border-hairline)] bg-[var(--bg-recessed)] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      onKeyDown={(e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        const idx = tabs.findIndex((t) => t.id === value);
        const next = tabs[(idx + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
        onChange(next.id);
        document.getElementById(`${idPrefix}-${next.id}`)?.focus();
      }}
    >
      {tabs.map((t) => {
        const active = t.id === value;
        return (
          <button
            key={t.id}
            id={`${idPrefix}-${t.id}`}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls={panelId}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(t.id)}
            className={`pressable relative shrink-0 cursor-pointer rounded-full px-3.5 py-2 text-[12.5px] font-medium whitespace-nowrap transition-colors duration-150 sm:py-1.5 sm:text-[13px] ${
              active
                ? "text-[var(--text-primary)]"
                : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            }`}
          >
            {active && (
              <motion.span
                layoutId={`tab-pill-${idPrefix}`}
                transition={reduced ? { duration: 0 } : { type: "spring", duration: 0.36, bounce: 0 }}
                className="absolute inset-0 rounded-full bg-[var(--seg-active-bg)] ring-1 ring-[var(--border-hairline)]"
              />
            )}
            <span className="relative z-10">{t.label}</span>
          </button>
        );
      })}
    </div>
  );
}

interface VerticalSlicesProps {
  pityGame: PityGameId;
  onPityGameChange: (id: PityGameId) => void;
  graphicsGame: GraphicsGameId;
  onGraphicsGameChange: (id: GraphicsGameId) => void;
}

/**
 * Five architecturally distinct interactive product chapters:
 * #routines - Blueprint split header with vertical 04:00 nocturnal chronology
 * #pity     - Full-bleed recessed tonal band editorial dossier with GameTabs
 * #updates  - Reversed asymmetric split header with hairline operational ledger
 * #discord  - Receipt telemetry rail header over live Discord studio
 * #graphics - Darkroom instrument bench with precision calibration tick ruler
 */
export function VerticalSlices({
  pityGame,
  onPityGameChange,
  graphicsGame,
  onGraphicsGameChange,
}: VerticalSlicesProps) {
  const pityId = useId();
  const graphicsId = useId();

  return (
    <section aria-label="Interactive product exhibits" className="relative">
      {/* Chapter 1: #routines - Blueprint header + vertical 04:00 nocturnal run chronology */}
      <article
        id="routines"
        aria-labelledby="routines-heading"
        className="mx-auto max-w-[1280px] px-5 py-14 sm:px-8 sm:py-18 lg:px-12 lg:py-22"
      >
        <ScrollReveal>
          <div className="grid grid-cols-1 gap-8 border-t border-[var(--border-rail)] pt-8 sm:pt-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-start lg:gap-12">
            <div className="min-w-0">
              <h2
                id="routines-heading"
                className="font-display text-balance text-[2.2rem] leading-[1.04] font-semibold tracking-[-0.036em] text-[var(--text-primary)] sm:text-[2.85rem] lg:text-[3.05rem]"
              >
                4:00 AM on autopilot.{" "}
                <span className="text-[var(--text-dim)]">Dailies run while you sleep.</span>
              </h2>
              <p className="mt-4 max-w-[46ch] text-pretty text-[15px] leading-[1.64] text-[var(--text-secondary)]">
                Chain trusted community bots visually without touching PowerShell.
              </p>
            </div>

            <ol className="min-w-0 lg:border-l lg:border-[var(--border-rail)] lg:pl-8">
              {ROUTINE_CHRONOLOGY.map((step, idx) => (
                <li
                  key={step.time}
                  className="grid grid-cols-[44px_12px_minmax(0,1fr)] items-start gap-x-3.5 pb-5 last:pb-0"
                >
                  <time className="font-mono-tech pt-[3px] text-[12px] font-medium text-[var(--accent-planet)] tabular-nums">
                    {step.time}
                  </time>
                  <span
                    aria-hidden="true"
                    className="relative flex justify-center self-stretch"
                  >
                    <span
                      className={`mt-[7px] h-[6px] w-[6px] shrink-0 rounded-[1px] border ${
                        idx === 0
                          ? "border-[var(--accent-planet)] bg-[var(--accent-planet)]"
                          : "border-[var(--border-strong)] bg-[var(--bg-canvas)]"
                      }`}
                    />
                    {idx < ROUTINE_CHRONOLOGY.length - 1 && (
                      <span className="absolute top-[16px] -bottom-[4px] left-1/2 w-px -translate-x-1/2 bg-[var(--border-hairline)]" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                      {step.title}
                    </div>
                    <p className="mt-0.5 text-pretty text-[13.5px] leading-[1.52] text-[var(--text-muted)]">
                      {step.detail}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </ScrollReveal>

        <ScrollReveal delay={0.12} className="mt-7 sm:mt-9">
          <ArchitecturalFrame>
            <SectionBoundary label="Interactive exhibit">
              <MemoRoutineSlice />
            </SectionBoundary>
          </ArchitecturalFrame>
        </ScrollReveal>
      </article>

      {/* Chapter 2: #pity - Full-bleed recessed tonal shift editorial dossier */}
      <article
        id="pity"
        aria-labelledby="pity-heading"
        className="relative border-y border-[var(--border-rail)] bg-[var(--band-recessed)]"
      >
        <div className="mx-auto max-w-[1280px] px-5 py-14 sm:px-8 sm:py-18 lg:px-12 lg:py-22">
          <ScrollReveal className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-[660px] min-w-0">
              <h2
                id="pity-heading"
                className="font-display text-balance text-[2.2rem] leading-[1.04] font-semibold tracking-[-0.036em] text-[var(--text-primary)] sm:text-[2.8rem]"
              >
                Stamina, builds, and exact pity.{" "}
                <span className="text-[var(--text-dim)]">Waiting when you wake up.</span>
              </h2>
              <p className="mt-3.5 text-pretty text-[15px] leading-[1.64] text-[var(--text-secondary)]">
                Live stamina, Enka builds, and local banner pity synced straight from your PC.
              </p>
            </div>

            <div className="shrink-0">
              <GameTabs
                label="Choose game for profile and pity preview"
                tabs={PITY_TABS}
                value={pityGame}
                onChange={onPityGameChange}
                panelId={`${pityId}-panel`}
                idPrefix={pityId}
              />
            </div>
          </ScrollReveal>

          <ScrollReveal delay={0.12} className="mt-7 sm:mt-8">
            <ArchitecturalFrame
              panelProps={{
                id: `${pityId}-panel`,
                role: "tabpanel",
                "aria-labelledby": `${pityId}-${pityGame}`,
              }}
            >
              <SectionBoundary label="Interactive exhibit">
                <MemoProfilePityShowcase gameId={pityGame} />
              </SectionBoundary>
            </ArchitecturalFrame>
          </ScrollReveal>
        </div>
      </article>

      {/* Chapter 3: #updates - Reversed asymmetric split header with operational ledger */}
      <article
        id="updates"
        aria-labelledby="updates-heading"
        className="mx-auto max-w-[1280px] px-5 py-14 sm:px-8 sm:py-18 lg:px-12 lg:py-22"
      >
        <ScrollReveal className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:items-end lg:gap-12">
          <div className="order-2 min-w-0 lg:order-1">
            <p className="text-pretty text-[15px] leading-[1.64] text-[var(--text-secondary)]">
              Pre-download official patches, claim check-ins, and update bots in one click.
            </p>
            <dl className="mt-4 divide-y divide-[var(--border-rail)] border-y border-[var(--border-rail)]">
              {UPDATE_LEDGER.map((row) => (
                <div
                  key={row.label}
                  className="flex items-baseline justify-between gap-4 py-2.5 text-[13px]"
                >
                  <dt className="font-medium text-[var(--text-primary)]">{row.label}</dt>
                  <dd className="font-mono-tech text-right text-[11.5px] text-[var(--text-muted)] tabular-nums">
                    {row.detail}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="order-1 min-w-0 lg:order-2">
            <h2
              id="updates-heading"
              className="font-display text-balance text-[2.2rem] leading-[1.04] font-semibold tracking-[-0.036em] text-[var(--text-primary)] sm:text-[2.85rem] lg:text-[3.05rem]"
            >
              Patched before bots launch.{" "}
              <span className="text-[var(--text-dim)]">Check-ins and bots kept current.</span>
            </h2>
          </div>
        </ScrollReveal>

        <ScrollReveal delay={0.12} className="mt-7 sm:mt-8">
          <ArchitecturalFrame>
            <SectionBoundary label="Interactive exhibit">
              <MemoUpdatesCheckinSlice />
            </SectionBoundary>
          </ArchitecturalFrame>
        </ScrollReveal>
      </article>

      {/* Chapter 4: #discord - Receipt telemetry rail + live Discord studio */}
      <article
        id="discord"
        aria-labelledby="discord-heading"
        className="mx-auto max-w-[1280px] px-5 py-14 sm:px-8 sm:py-18 lg:px-12 lg:py-22"
      >
        <ScrollReveal>
          <div className="font-mono-tech flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-rail)] pt-4 text-[11px] text-[var(--text-muted)] tabular-nums">
            <div className="flex items-center gap-2">
              <span className="text-[var(--text-primary)]">04:12 AM</span>
              <span aria-hidden="true" className="text-[var(--text-subtle)]">
                /
              </span>
              <span>Morning receipt</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[var(--accent-planet)]">@silent</span>
              <span aria-hidden="true" className="text-[var(--text-subtle)]">
                /
              </span>
              <span>0 pings</span>
              <span aria-hidden="true" className="text-[var(--text-subtle)]">
                /
              </span>
              <span>Discord webhook</span>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-end lg:gap-12">
            <h2
              id="discord-heading"
              className="font-display min-w-0 text-balance text-[2.2rem] leading-[1.04] font-semibold tracking-[-0.036em] text-[var(--text-primary)] sm:text-[2.8rem]"
            >
              Silent morning receipts.{" "}
              <span className="text-[var(--text-dim)]">Know what cleared at a glance.</span>
            </h2>

            <p className="min-w-0 text-pretty text-[15px] leading-[1.64] text-[var(--text-secondary)] lg:pb-1">
              Run summaries, failure alerts, and stamina warnings without waking you up.
            </p>
          </div>
        </ScrollReveal>

        <ScrollReveal delay={0.12} className="mt-7 sm:mt-8">
          <ArchitecturalFrame>
            <SectionBoundary label="Interactive exhibit">
              <MemoDiscordPeekSlice />
            </SectionBoundary>
          </ArchitecturalFrame>
        </ScrollReveal>
      </article>

      {/* Chapter 5: #graphics - Darkroom instrument bench with precision calibration tick ruler */}
      <article
        id="graphics"
        aria-labelledby="graphics-heading"
        className="mx-auto max-w-[1280px] px-5 py-14 sm:px-8 sm:py-18 lg:px-12 lg:py-22"
      >
        <ScrollReveal>
          <div aria-hidden="true" className="border-t border-[var(--border-rail)]">
            <div className="flex items-start justify-between">
              {CALIBRATION_MARKS.map((mark, idx) => {
                const isLastDesktop = idx === CALIBRATION_MARKS.length - 1;
                const isLastMobile = mark.label === "HDR10";
                return (
                  <div
                    key={mark.label}
                    className={`${mark.mobile ? "flex" : "hidden sm:flex"} ${
                      isLastDesktop
                        ? "flex-none"
                        : isLastMobile
                          ? "flex-none sm:flex-1"
                          : "flex-1"
                    } items-start`}
                  >
                    <div
                      className={`flex flex-col ${
                        isLastDesktop
                          ? "items-end"
                          : isLastMobile
                            ? "items-end sm:items-start"
                            : "items-start"
                      }`}
                    >
                      <span className="h-2.5 w-px bg-[var(--border-strong)]" />
                      <span className="font-mono-tech mt-2 text-[10.5px] leading-none whitespace-nowrap text-[var(--text-muted)] tabular-nums">
                        {mark.label}
                      </span>
                    </div>
                    {!isLastDesktop && (
                      <div
                        className={`${
                          isLastMobile ? "hidden sm:flex" : "flex"
                        } flex-1 items-start justify-evenly px-1.5`}
                      >
                        <span className="h-1 w-px bg-[var(--border-rail)]" />
                        <span className="h-1.5 w-px bg-[var(--border-hairline)]" />
                        <span className="h-1 w-px bg-[var(--border-rail)]" />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-[660px] min-w-0">
              <h2
                id="graphics-heading"
                className="font-display text-balance text-[2.2rem] leading-[1.04] font-semibold tracking-[-0.036em] text-[var(--text-primary)] sm:text-[2.8rem]"
              >
                Tune FPS, DLSS, and Gamma{" "}
                <span className="text-[var(--text-dim)]">before the game opens.</span>
              </h2>
              <p className="mt-3.5 text-pretty text-[15px] leading-[1.64] text-[var(--text-secondary)]">
                Write straight to Windows registry keys and game configs.
              </p>
            </div>

            <div className="shrink-0">
              <GameTabs
                label="Choose game for pre-launch graphics"
                tabs={GRAPHICS_TABS}
                value={graphicsGame}
                onChange={onGraphicsGameChange}
                panelId={`${graphicsId}-panel`}
                idPrefix={graphicsId}
              />
            </div>
          </div>
        </ScrollReveal>

        <ScrollReveal delay={0.12} className="mt-7 sm:mt-8">
          <ArchitecturalFrame
            panelProps={{
              id: `${graphicsId}-panel`,
              role: "tabpanel",
              "aria-labelledby": `${graphicsId}-${graphicsGame}`,
            }}
          >
            <SectionBoundary label="Interactive exhibit">
              <MemoGraphicsSettingsSlice gameId={graphicsGame} />
            </SectionBoundary>
          </ArchitecturalFrame>
        </ScrollReveal>
      </article>
    </section>
  );
}
