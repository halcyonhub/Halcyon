import { memo, useId } from "react";
import { motion, useReducedMotion } from "motion/react";
import { RoutineSlice } from "@site/components/slices/RoutineSlice";
import { UpdatesCheckinSlice } from "@site/components/slices/UpdatesCheckinSlice";
import {
  GraphicsSettingsSlice,
  type GraphicsGameId,
} from "@site/components/slices/GraphicsSettingsSlice";
import { ProfilePityShowcase } from "@site/components/slices/ProfilePityShowcase";
import type { PityGameId } from "@site/components/slices/PitySlice";
import { DiscordPeekSlice } from "@site/components/slices/DiscordPeekSlice";
import { ScrollReveal } from "@site/components/ui/ScrollReveal";
import { ReadingVeil } from "./ReadingVeil";

interface OvernightChaptersProps {
  pityGame: PityGameId;
  onPityGameChange: (g: PityGameId) => void;
  graphicsGame: GraphicsGameId;
  onGraphicsGameChange: (g: GraphicsGameId) => void;
}

const PITY_GAME_TABS: readonly { id: PityGameId; label: string }[] = [
  { id: "genshin", label: "Genshin" },
  { id: "hsr", label: "Star Rail" },
  { id: "zzz", label: "ZZZ" },
];

const GRAPHICS_GAME_TABS: readonly { id: GraphicsGameId; label: string }[] = [
  { id: "genshin", label: "Genshin" },
  { id: "hsr", label: "Star Rail" },
  { id: "zzz", label: "ZZZ" },
  { id: "endfield", label: "Endfield" },
];

const UPDATE_LEDGER = [
  { label: "Official patches", detail: "Direct CDN pre-download" },
  { label: "HoYoLAB check-ins", detail: "Claimed on schedule" },
  { label: "Community bots", detail: "One-click release sync" },
] as const;

const MemoRoutineSlice = memo(RoutineSlice);
const MemoProfilePityShowcase = memo(ProfilePityShowcase);
const MemoUpdatesCheckinSlice = memo(UpdatesCheckinSlice);
const MemoDiscordPeekSlice = memo(DiscordPeekSlice);
const MemoGraphicsSettingsSlice = memo(GraphicsSettingsSlice);

function UnderlineGameTabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
  panelId,
  idPrefix,
}: {
  label: string;
  tabs: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  panelId: string;
  idPrefix: string;
}) {
  const reducedMotion = Boolean(useReducedMotion());

  return (
    <div
      role="tablist"
      aria-label={label}
      className="inline-flex max-w-full flex-nowrap items-center gap-5 overflow-x-auto border-b border-[var(--v2-hud-line)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      onKeyDown={(e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        const idx = tabs.findIndex((t) => t.id === value);
        const next =
          tabs[(idx + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
        onChange(next.id);
        document.getElementById(`${idPrefix}-${next.id}`)?.focus();
      }}
    >
      {tabs.map((game) => {
        const active = game.id === value;
        return (
          <button
            key={game.id}
            id={`${idPrefix}-${game.id}`}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls={panelId}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(game.id)}
            className={`pressable relative shrink-0 cursor-pointer pb-2.5 text-[13.5px] font-medium whitespace-nowrap transition-colors duration-150 ${
              active
                ? "text-[var(--text-primary)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <span>{game.label}</span>
            {active && (
              <motion.span
                layoutId={`v2-tab-line-${idPrefix}`}
                transition={
                  reducedMotion
                    ? { duration: 0 }
                    : { type: "spring", duration: 0.28, bounce: 0 }
                }
                className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--accent-planet)]"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Five separate, divider-free open-sky product chapters (#routines, #pity, #updates, #discord, #graphics).
 * Zero section borders cutting across the continuous ASCII aurora, zero nested outer card shells,
 * zero decorative clock badges or filler tags, and wide feathered reading veils for crisp legibility.
 */
export function OvernightChapters({
  pityGame,
  onPityGameChange,
  graphicsGame,
  onGraphicsGameChange,
}: OvernightChaptersProps) {
  const pityUid = useId();
  const graphicsUid = useId();

  return (
    <div aria-label="Interactive product chapters" className="relative z-10">
      {/* Chapter 1: #routines — Visual bot queue */}
      <section id="routines" aria-labelledby="routines-heading" className="scroll-mt-16">
        <div className="mx-auto max-w-[1320px] px-5 py-16 sm:px-8 sm:py-22 lg:px-10 lg:py-26 xl:px-12">
          <ScrollReveal className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-end lg:gap-12">
            <div className="relative min-w-0">
              <ReadingVeil />
              <h2
                id="routines-heading"
                className="font-display v2-readable-text text-balance text-[2.15rem] leading-[1.04] font-semibold tracking-[-0.036em] text-[var(--text-primary)] sm:text-[2.75rem] lg:text-[3rem]"
              >
                Dailies on autopilot.{" "}
                <span className="text-[var(--text-dim)]">Run while you sleep.</span>
              </h2>
            </div>

            <div className="relative min-w-0 lg:pb-1">
              <ReadingVeil />
              <p className="v2-readable-text max-w-[46ch] text-pretty text-[15px] leading-[1.64] text-[var(--text-secondary)]">
                Chain trusted community bots visually without touching PowerShell. Wake Windows on
                schedule, run each game with timeouts, save logs, and put your PC back to sleep.
              </p>
            </div>
          </ScrollReveal>

          <ScrollReveal delay={0.06} className="mt-8 lg:mt-10">
            <MemoRoutineSlice />
          </ScrollReveal>
        </div>
      </section>

      {/* Chapter 2: #pity — Profiles, stamina & exact pity */}
      <section id="pity" aria-labelledby="pity-heading" className="scroll-mt-16">
        <div className="mx-auto max-w-[1320px] px-5 py-16 sm:px-8 sm:py-22 lg:px-10 lg:py-26 xl:px-12">
          <ScrollReveal className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="relative max-w-[660px] min-w-0">
              <ReadingVeil />
              <h2
                id="pity-heading"
                className="font-display v2-readable-text text-balance text-[2.15rem] leading-[1.04] font-semibold tracking-[-0.036em] text-[var(--text-primary)] sm:text-[2.75rem]"
              >
                Stamina, builds, and exact pity.{" "}
                <span className="text-[var(--text-dim)]">Waiting when you wake up.</span>
              </h2>
              <p className="v2-readable-text mt-3.5 text-pretty text-[15px] leading-[1.64] text-[var(--text-secondary)]">
                Live stamina, Enka builds, and local banner pity synced straight from your PC.
              </p>
            </div>

            <div className="relative shrink-0">
              <ReadingVeil className="-inset-x-14 -inset-y-12" />
              <UnderlineGameTabs
                label="Choose game for profile and pity preview"
                tabs={PITY_GAME_TABS}
                value={pityGame}
                onChange={onPityGameChange}
                panelId={`${pityUid}-panel`}
                idPrefix={pityUid}
              />
            </div>
          </ScrollReveal>

          <ScrollReveal delay={0.06} className="mt-8 lg:mt-10">
            <div
              id={`${pityUid}-panel`}
              role="tabpanel"
              aria-labelledby={`${pityUid}-${pityGame}`}
              className="app-slice"
            >
              {/* Kept mounted in-place so ProfilePityShowcase morphs art, NumberFlow stats, and bars seamlessly */}
              <MemoProfilePityShowcase gameId={pityGame} />
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* Chapter 3: #updates — Official patches, check-ins & bot updates (balanced 2-col header) */}
      <section id="updates" aria-labelledby="updates-heading" className="scroll-mt-16">
        <div className="mx-auto max-w-[1320px] px-5 py-16 sm:px-8 sm:py-22 lg:px-10 lg:py-26 xl:px-12">
          <ScrollReveal className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)] lg:items-end lg:gap-12">
            <div className="relative min-w-0">
              <ReadingVeil />
              <h2
                id="updates-heading"
                className="font-display v2-readable-text text-balance text-[2.15rem] leading-[1.04] font-semibold tracking-[-0.036em] text-[var(--text-primary)] sm:text-[2.75rem] lg:text-[3rem]"
              >
                Patched before bots launch.{" "}
                <span className="text-[var(--text-dim)]">Check-ins and bots kept current.</span>
              </h2>
              <p className="v2-readable-text mt-3.5 max-w-[48ch] text-pretty text-[15px] leading-[1.64] text-[var(--text-secondary)]">
                Pre-download official patches, claim check-ins, and update bots in one click.
              </p>
            </div>

            <div className="relative min-w-0 lg:pb-1">
              <ReadingVeil />
              <dl className="divide-y divide-[var(--v2-hud-line)] border-y border-[var(--v2-hud-line)]">
                {UPDATE_LEDGER.map((row) => (
                  <div
                    key={row.label}
                    className="flex items-baseline justify-between gap-4 py-2.5 text-[13px]"
                  >
                    <dt className="v2-readable-text font-medium text-[var(--text-primary)]">
                      {row.label}
                    </dt>
                    <dd className="font-mono-tech v2-readable-text text-right text-[11.5px] text-[var(--text-muted)] tabular-nums">
                      {row.detail}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </ScrollReveal>

          <ScrollReveal delay={0.06} className="mt-8 lg:mt-10">
            <MemoUpdatesCheckinSlice />
          </ScrollReveal>
        </div>
      </section>

      {/* Chapter 4: #discord — Silent morning receipts */}
      <section id="discord" aria-labelledby="discord-heading" className="scroll-mt-16">
        <div className="mx-auto max-w-[1320px] px-5 py-16 sm:px-8 sm:py-22 lg:px-10 lg:py-26 xl:px-12">
          <ScrollReveal className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-end lg:gap-12">
            <div className="relative min-w-0">
              <ReadingVeil />
              <h2
                id="discord-heading"
                className="font-display v2-readable-text text-balance text-[2.15rem] leading-[1.04] font-semibold tracking-[-0.036em] text-[var(--text-primary)] sm:text-[2.75rem]"
              >
                Silent morning receipts.{" "}
                <span className="text-[var(--text-dim)]">Know what cleared at a glance.</span>
              </h2>
            </div>

            <div className="relative min-w-0 lg:pb-1">
              <ReadingVeil />
              <p className="v2-readable-text text-pretty text-[15px] leading-[1.64] text-[var(--text-secondary)]">
                Run summaries, failure alerts, and stamina warnings delivered straight via Discord
                webhook without waking you up.
              </p>
            </div>
          </ScrollReveal>

          <ScrollReveal delay={0.06} className="mt-8 lg:mt-10">
            <MemoDiscordPeekSlice />
          </ScrollReveal>
        </div>
      </section>

      {/* Chapter 5: #graphics — Pre-launch graphics registry & config tuning */}
      <section id="graphics" aria-labelledby="graphics-heading" className="scroll-mt-16">
        <div className="mx-auto max-w-[1320px] px-5 py-16 sm:px-8 sm:py-22 lg:px-10 lg:py-26 xl:px-12">
          <ScrollReveal className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="relative max-w-[660px] min-w-0">
              <ReadingVeil />
              <h2
                id="graphics-heading"
                className="font-display v2-readable-text text-balance text-[2.15rem] leading-[1.04] font-semibold tracking-[-0.036em] text-[var(--text-primary)] sm:text-[2.75rem]"
              >
                Tune FPS, DLSS, and Gamma{" "}
                <span className="text-[var(--text-dim)]">before the game opens.</span>
              </h2>
              <p className="v2-readable-text mt-3.5 text-pretty text-[15px] leading-[1.64] text-[var(--text-secondary)]">
                Write straight to Windows registry keys and game configs.
              </p>
            </div>

            <div className="relative shrink-0">
              <ReadingVeil className="-inset-x-14 -inset-y-12" />
              <UnderlineGameTabs
                label="Choose game for pre-launch graphics"
                tabs={GRAPHICS_GAME_TABS}
                value={graphicsGame}
                onChange={onGraphicsGameChange}
                panelId={`${graphicsUid}-panel`}
                idPrefix={graphicsUid}
              />
            </div>
          </ScrollReveal>

          <ScrollReveal delay={0.06} className="mt-8 lg:mt-10">
            <div
              id={`${graphicsUid}-panel`}
              role="tabpanel"
              aria-labelledby={`${graphicsUid}-${graphicsGame}`}
            >
              {/* Kept mounted in-place so banner, controls, and NumberFlow frame time morph seamlessly */}
              <MemoGraphicsSettingsSlice gameId={graphicsGame} />
            </div>
          </ScrollReveal>
        </div>
      </section>
    </div>
  );
}
