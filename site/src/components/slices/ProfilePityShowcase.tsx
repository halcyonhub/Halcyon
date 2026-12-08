import { useState, type CSSProperties } from "react";
import NumberFlow, { NumberFlowGroup } from "@number-flow/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { GAMES_DATA } from "../../data/halcyonData";
import { CrossSlide, DotMatrixDitherBar, SecretVeil, useIdleImagePreload } from "../ui/Primitives";
import { PitySlice, type PityGameId } from "./PitySlice";

const PROFILE_META: Record<
  PityGameId,
  {
    server: string;
    source: string;
    uidMask: string;
    uidReal: string;
    activeDaysNum: number;
    endgameLabel: string;
    endgameVal: string;
    rosterCountNum: number;
    signature: string;
    spotlightMeta?: string;
  }
> = {
  genshin: {
    server: "Asia Server",
    source: "Enka.Network + HoYoLAB",
    uidMask: "UID •••• 0000",
    uidReal: "UID 8014 2900",
    activeDaysNum: 1805,
    endgameLabel: "Spiral Abyss",
    endgameVal: "12-3 · 36★",
    rosterCountNum: 104,
    signature: "\"Ad Astra Abyssosque.\"",
    spotlightMeta: "Lv. 90 · C6 · 76.4% CR / 217.4% CD",
  },
  hsr: {
    server: "Asia Server",
    source: "Enka.Network + HoYoLAB",
    uidMask: "UID •••• 8412",
    uidReal: "UID 8029 8412",
    activeDaysNum: 942,
    endgameLabel: "Memory of Chaos",
    endgameVal: "Stage 12 · 36★",
    rosterCountNum: 64,
    signature: "\"May this journey lead us starward.\"",
  },
  zzz: {
    server: "Asia Server",
    source: "Enka.Network + HoYoLAB",
    uidMask: "UID •••• 3910",
    uidReal: "UID 1304 3910",
    activeDaysNum: 498,
    endgameLabel: "Shiyu Defense",
    endgameVal: "7 / 7 S‑Rank",
    rosterCountNum: 38,
    signature: "\"Phaethon · Inter-Knot Legendary.\"",
  },
};

const GAME_ACCENT: Record<PityGameId, string> = {
  genshin: "#e5bf6a",
  hsr: "#b2a0eb",
  zzz: "#ea9a5e",
};

const MORPH_SPRING = { type: "spring", stiffness: 360, damping: 32, mass: 0.75 } as const;
const MORPH_EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Unified Profile Namecard + Live Stamina + 1:1 Banner Pity & Pull History stage.
 * Morphs seamlessly in-place when switching games (zero outer fade-out/in flicker):
 * - Banner key art cross-dissolves with subtle zoom morph
 * - Avatar, title, signature, and spotlight swap cleanly in-place
 * - Active days, Roster, Stamina fraction, and all Pity numbers roll via NumberFlow
 * - Stamina liquid bar & 3 banner pity bars smoothly tween width & accent color in-place
 */
const PITY_PRELOAD_URLS = GAMES_DATA.filter(
  (g) => g.id === "genshin" || g.id === "hsr" || g.id === "zzz"
).flatMap((g) => [g.banner, g.icon]);

export function ProfilePityShowcase({ gameId }: { gameId: PityGameId }) {
  const [uidVisible, setUidVisible] = useState(false);
  const reduced = Boolean(useReducedMotion());
  const game = GAMES_DATA.find((g) => g.id === gameId) ?? GAMES_DATA[0];
  const meta = PROFILE_META[gameId];
  const accent = GAME_ACCENT[gameId];
  const staminaPct = Math.round((game.staminaCurrent / game.staminaMax) * 100);

  useIdleImagePreload(PITY_PRELOAD_URLS);

  return (
    <NumberFlowGroup>
    <div
      className="surface-card relative overflow-hidden rounded-2xl bg-[var(--bg-surface)] transition-[border-color] duration-300 [contain:layout_style]"
      style={{
        borderColor: `color-mix(in srgb, ${accent} 22%, var(--border-hairline))`,
      }}
    >
      {/* 1. Framed Game Profile Namecard — stays mounted, morphs art/identity/stats in-place */}
      <div className="h-[268px] overflow-hidden sm:h-[190px] lg:h-[178px]">
        {/* Real full-color game key art behind dark vignette + Bayer halftone transition */}
        <div className="relative flex h-[152px] flex-col justify-center overflow-hidden bg-[#090b10] sm:h-[112px]">
          {/* Cross-dissolving banner art (zero black flash between games) */}
          <AnimatePresence initial={false} mode="sync">
            <motion.img
              key={`banner-${gameId}`}
              src={game.banner}
              alt=""
              aria-hidden="true"
              loading="lazy"
              decoding="async"
              initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 1.05 }}
              animate={{ opacity: 0.5, scale: 1 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.985 }}
              transition={reduced ? { duration: 0.14 } : { duration: 0.34, ease: MORPH_EASE }}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center"
            />
          </AnimatePresence>

          {/* Subtle dynamic accent wash along top edge that transitions smoothly across games */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 transition-opacity duration-300"
            style={{
              background: `radial-gradient(ellipse 60% 100% at 15% 50%, color-mix(in srgb, ${accent} 18%, transparent) 0%, transparent 70%)`,
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#090b10]/90 via-[#090b10]/65 to-[#090b10]/30"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-l from-[#090b10]/70 via-transparent to-transparent"
          />
          <div
            aria-hidden="true"
            className="bayer-banner-screen pointer-events-none absolute inset-0 opacity-70"
          />

          <div className="relative z-10 flex flex-col justify-between gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:gap-4 sm:px-5 sm:py-4">
            {/* Left: Circular game icon + Account identity (morphs in-place) */}
            <div className="flex min-w-0 items-center gap-3 sm:gap-3.5">
              <span
                className="img-outline relative inline-block h-11 w-11 shrink-0 overflow-hidden rounded-full bg-[#0b0d13] ring-2 transition-shadow duration-300 sm:h-12 sm:w-12"
                style={{ boxShadow: `0 0 0 2px color-mix(in srgb, ${accent} 42%, rgba(255,255,255,0.22))` }}
              >
                <AnimatePresence initial={false} mode="sync">
                  <motion.img
                    key={`icon-${gameId}`}
                    src={game.icon}
                    alt={game.name}
                    loading="lazy"
                    decoding="async"
                    width={48}
                    height={48}
                    initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 1.18 }}
                    animate={{ opacity: 1, scale: 1.28 }}
                    exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 1.08 }}
                    transition={reduced ? { duration: 0.12 } : MORPH_SPRING}
                    className="absolute inset-0 h-full w-full object-cover object-[50%_20%]"
                  />
                </AnimatePresence>
              </span>

              <div className="min-w-0">
                <div className="flex flex-nowrap items-center gap-2">
                  <CrossSlide
                    contentKey={`title-${gameId}`}
                    offsetY={7}
                    itemClassName="font-display block truncate text-[16px] leading-tight font-semibold tracking-[-0.02em] text-[#f4f7fc] sm:text-[17px]"
                  >
                    {game.accountTitle}
                  </CrossSlide>

                  <span
                    className="shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium whitespace-nowrap transition-colors duration-300"
                    style={{
                      backgroundColor: `${accent}24`,
                      color: accent,
                    }}
                  >
                    {game.accountLevel}
                  </span>
                </div>

                <div className="mt-0.5 flex flex-nowrap items-center gap-x-2 text-[11px] whitespace-nowrap text-[#b4c4da]">
                  <span className="shrink-0">{meta.server}</span>
                  <span aria-hidden="true">·</span>
                  <span
                    className="inline-flex shrink-0 items-center"
                    style={
                      {
                        "--border-strong": "rgba(218, 230, 248, 0.2)",
                        "--bg-surface": "#131722",
                        "--text-muted": "#c4d2e4",
                        "--accent-planet-soft": "rgba(218, 230, 248, 0.1)",
                      } as CSSProperties
                    }
                  >
                    <SecretVeil
                      masked={meta.uidMask}
                      revealedText={meta.uidReal}
                      revealed={uidVisible}
                      onToggle={() => setUidVisible((v) => !v)}
                      ariaLabel={uidVisible ? "Hide demo UID" : "Reveal demo UID"}
                      className="-my-1 py-1.5 text-[11px] text-[#f4f7fc] sm:my-0 sm:py-0.5"
                    />
                  </span>
                  <span aria-hidden="true" className="hidden md:inline">
                    ·
                  </span>
                  <span className="hidden truncate md:inline">{meta.source}</span>
                </div>

                <CrossSlide
                  contentKey={`sig-${gameId}`}
                  className="mt-1 h-[15px]"
                  itemClassName="truncate text-[11px] italic text-[#b4c4da]"
                >
                  {meta.signature}
                </CrossSlide>
              </div>
            </div>

            {/* Right: Live rolling NumberFlow account stat strip */}
            <div className="tabular-nums grid shrink-0 grid-cols-3 gap-3 sm:flex sm:items-center sm:gap-6">
              <div className="min-w-0">
                <div className="truncate text-[10px] text-[#b4c4da]">Active days</div>
                <div className="font-display text-[14.5px] font-semibold whitespace-nowrap text-[#f4f7fc] sm:text-[15px]">
                  <NumberFlow value={meta.activeDaysNum} />
                </div>
              </div>
              <div className="min-w-0">
                <div className="truncate text-[10px] text-[#b4c4da]">Roster</div>
                <div className="font-display text-[14.5px] font-semibold whitespace-nowrap text-[#f4f7fc] sm:text-[15px]">
                  <NumberFlow value={meta.rosterCountNum} />
                </div>
              </div>
              <div className="min-w-0 sm:min-w-[106px]">
                <CrossSlide
                  contentKey={`eg-lbl-${gameId}`}
                  offsetY={5}
                  duration={0.2}
                  className="h-[14px]"
                  itemClassName="truncate text-[10px] text-[#b4c4da]"
                >
                  {meta.endgameLabel}
                </CrossSlide>
                <CrossSlide
                  contentKey={`eg-val-${gameId}`}
                  className="h-[22px]"
                  itemClassName="font-display text-[14.5px] font-semibold whitespace-nowrap text-[#f4f7fc] sm:text-[15px]"
                >
                  {meta.endgameVal}
                </CrossSlide>
              </div>
            </div>
          </div>
        </div>

        {/* Live Stamina & Character Spotlight telemetry strip (morphs numbers & liquid bar in-place) */}
        <div className="grid h-[116px] grid-cols-1 content-center gap-2.5 border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-4 py-3 sm:h-[78px] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center sm:gap-6 sm:px-5 lg:h-[66px]">
          <div className="min-w-0 space-y-1.5">
            <div className="tabular-nums flex flex-nowrap items-center justify-between gap-2 text-[11px]">
              <CrossSlide
                contentKey={`stam-lbl-${gameId}`}
                offsetY={5}
                duration={0.2}
                className="h-[16px] min-w-0 flex-1"
                itemClassName="block truncate font-medium text-[var(--text-secondary)]"
              >
                {game.staminaName}
              </CrossSlide>
              <span className="shrink-0 whitespace-nowrap text-[var(--text-muted)]">
                <strong className="font-mono-tech font-semibold text-[var(--text-primary)]">
                  <NumberFlow value={game.staminaCurrent} />
                </strong>
                /{game.staminaMax} · Full in {game.fullIn}
              </span>
            </div>
            <DotMatrixDitherBar
              percent={staminaPct}
              color={accent}
              mode="matrix"
              heightPx={9}
              animated={false}
              ariaLabel={`${game.staminaName}: ${game.staminaCurrent} of ${game.staminaMax}`}
            />
          </div>

          <div className="flex min-w-0 flex-col items-start gap-0.5 sm:border-l sm:border-[var(--border-hairline)] sm:pl-6 lg:flex-row lg:items-center lg:justify-between lg:gap-3">
            <div className="min-w-0">
              <div className="text-[10.5px] leading-tight text-[var(--text-subtle)]">
                Character spotlight
              </div>
              <CrossSlide
                contentKey={`spot-char-${gameId}`}
                className="h-[18px]"
                itemClassName="truncate text-[12.5px] leading-snug font-medium text-[var(--text-primary)]"
              >
                {game.spotlightChar}
              </CrossSlide>
            </div>

            <CrossSlide
              contentKey={`spot-meta-${gameId}`}
              offsetY={5}
              className="h-[16px] max-w-full lg:shrink-0"
              itemClassName="font-mono-tech block max-w-full truncate text-[11px] whitespace-nowrap text-[var(--text-secondary)] tabular-nums"
            >
              {meta.spotlightMeta ?? game.spotlightMeta}
            </CrossSlide>
          </div>
        </div>
      </div>

      {/* 2. Exact 1:1 Banner Pity & Pull History 3-column matrix morphing in-place */}
      <PitySlice gameId={gameId} embedded />
    </div>
    </NumberFlowGroup>
  );
}
