import { useEffect, useRef, useState } from "react";
import NumberFlow, { NumberFlowGroup } from "@number-flow/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Layers01Icon, RefreshCwIcon } from "@hugeicons/core-free-icons";
import {
  ActionIconSwap,
  AnimatedCheckmark,
  DotMatrixDitherBar,
  PixelLoader,
  StableLabel,
} from "../ui/Primitives";

/* ============================================================================
   PitySlice: 1:1 port of the populated GamePitySection
   (src/components/RedeemAndPityCards.tsx). Genshin, Star Rail and ZZZ only,
   exactly like the app (it returns null for every other game).
   ============================================================================ */

export type PityGameId = "genshin" | "hsr" | "zzz";

/** App accents from src/lib/utils.ts GAMES (not the site's marketing palette). */
const APP_ACCENT: Record<PityGameId, string> = {
  genshin: "#e5bf6a",
  hsr: "#b2a0eb",
  zzz: "#ea9a5e",
};

interface FiveStar {
  name: string;
  pity: number;
}

interface Banner {
  key: string;
  label: string;
  hardPity: 90 | 80;
  current: number;
  fourStar: number;
  guaranteed: boolean;
  /** Newest first, like recent_five_stars. */
  recent: FiveStar[];
}

/* Totals are kept arithmetically honest: pulls = sum of 5★ pities + current pity. */
const BANNERS: Record<PityGameId, Banner[]> = {
  genshin: [
    {
      key: "character",
      label: "Character Event",
      hardPity: 90,
      current: 76,
      fourStar: 6,
      guaranteed: false,
      recent: [
        { name: "Mavuika", pity: 81 },
        { name: "Furina", pity: 34 },
        { name: "Arlecchino", pity: 62 },
        { name: "Neuvillette", pity: 77 },
      ],
    },
    {
      key: "weapon",
      label: "Weapon Event",
      hardPity: 80,
      current: 22,
      fourStar: 3,
      guaranteed: false,
      recent: [{ name: "Splendor of Tranquil Waters", pity: 66 }],
    },
    {
      key: "standard",
      label: "Standard Wish",
      hardPity: 90,
      current: 37,
      fourStar: 7,
      guaranteed: false,
      recent: [
        { name: "Tighnari", pity: 74 },
        { name: "Skyward Harp", pity: 48 },
      ],
    },
  ],
  hsr: [
    {
      key: "character",
      label: "Character Event",
      hardPity: 90,
      current: 41,
      fourStar: 2,
      guaranteed: true,
      recent: [
        { name: "Castorice", pity: 78 },
        { name: "Anaxa", pity: 73 },
        { name: "Acheron", pity: 29 },
      ],
    },
    {
      key: "weapon",
      label: "Light Cone Event",
      hardPity: 80,
      current: 64,
      fourStar: 8,
      guaranteed: false,
      recent: [{ name: "Along the Passing Shore", pity: 71 }],
    },
    {
      key: "standard",
      label: "Stellar Warp",
      hardPity: 90,
      current: 12,
      fourStar: 2,
      guaranteed: false,
      recent: [{ name: "Welt", pity: 70 }],
    },
  ],
  zzz: [
    {
      key: "character",
      label: "Exclusive Channel",
      hardPity: 90,
      current: 18,
      fourStar: 8,
      guaranteed: false,
      recent: [
        { name: "Yixuan", pity: 72 },
        { name: "Miyabi", pity: 31 },
        { name: "Ellen", pity: 80 },
        { name: "Jane", pity: 55 },
      ],
    },
    {
      key: "weapon",
      label: "W-Engine Channel",
      hardPity: 80,
      current: 29,
      fourStar: 9,
      guaranteed: false,
      recent: [{ name: "The Brimstone", pity: 58 }],
    },
    {
      key: "standard",
      label: "Stable Channel",
      hardPity: 90,
      current: 47,
      fourStar: 7,
      guaranteed: false,
      recent: [{ name: "Grace", pity: 64 }],
    },
  ],
};

/** Pulls made since the last sync ("Synced 2h ago"): the Sync rolls these in. */
const UNSYNCED_PULLS: Record<PityGameId, number> = { genshin: 10, hsr: 10, zzz: 10 };

function softPityThreshold(hardPity: number): number {
  return hardPity <= 80 ? 63 : 74;
}

/* Stable tick arrays (DotMatrixDitherBar re-runs its effect when `ticks` changes). */
const SOFT_TICKS: Record<90 | 80, number[]> = {
  90: [Math.min(98, Math.max(2, (74 / 90) * 100))],
  80: [Math.min(98, Math.max(2, (63 / 80) * 100))],
};

function pullTextTone(pity: number, hardPity: number): string {
  if (pity <= 35) return "text-[var(--tone-success)]";
  if (pity >= (hardPity <= 80 ? 66 : 75)) return "text-[var(--tone-error)]";
  return "text-[var(--text-secondary)]";
}

function bannerTotal(b: Banner): number {
  return b.recent.reduce((sum, f) => sum + f.pity, 0) + b.current;
}

function avgPity(b: Banner): number | null {
  if (b.recent.length === 0) return null;
  return b.recent.reduce((sum, f) => sum + f.pity, 0) / b.recent.length;
}

/** The pre-sync snapshot: the character banner is N pulls behind. */
function staleBanner(b: Banner, unsynced: number): Banner {
  if (b.key !== "character") return b;
  return {
    ...b,
    current: Math.max(0, b.current - unsynced),
    fourStar: (b.fourStar + 4) % 10,
  };
}

const SHORT_BANNER_LABEL: Record<string, string> = {
  character: "Character",
  weapon: "Weapon",
  standard: "Standard",
};

function useIsDesktopMd() {
  const [isMd, setIsMd] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(min-width: 768px)").matches : true
  );
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const onChange = (e: MediaQueryListEvent) => setIsMd(e.matches);
    setIsMd(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  return isMd;
}

export function PitySlice({
  gameId,
  embedded = false,
}: {
  gameId: PityGameId;
  embedded?: boolean;
}) {
  const isDesktop = useIsDesktopMd();
  const reduced = useReducedMotion();
  const accent = APP_ACCENT[gameId];
  const rarityLabel = gameId === "zzz" ? "S-Rank" : "5★";
  const midLabel = gameId === "zzz" ? "A-Rank" : "4★";

  const [syncedGames, setSyncedGames] = useState<Record<PityGameId, boolean>>({
    genshin: false,
    hsr: false,
    zzz: false,
  });
  const [syncing, setSyncing] = useState(false);
  const [justSynced, setJustSynced] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [mobileBannerIdx, setMobileBannerIdx] = useState(0);
  const [mobileDir, setMobileDir] = useState<1 | -1>(1);
  const timerRef = useRef<number | null>(null);
  const doneTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (doneTimerRef.current !== null) window.clearTimeout(doneTimerRef.current);
    };
  }, []);

  // Switching games mid-sync cancels the pending sync cleanly and resets mobile banner selection.
  useEffect(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (doneTimerRef.current !== null) {
      window.clearTimeout(doneTimerRef.current);
      doneTimerRef.current = null;
    }
    setSyncing(false);
    setJustSynced(false);
    setMobileBannerIdx(0);
    setMobileDir(1);
  }, [gameId]);

  const synced = syncedGames[gameId];
  const banners = synced
    ? BANNERS[gameId]
    : BANNERS[gameId].map((b) => staleBanner(b, UNSYNCED_PULLS[gameId]));
  const totalPulls = banners.reduce((sum, b) => sum + bannerTotal(b), 0);
  const safeMobileIdx = Math.min(mobileBannerIdx, banners.length - 1);
  const activeMobileBanner = banners[safeMobileIdx] ?? banners[0];

  const handleSelectMobileBanner = (idx: number) => {
    if (idx === safeMobileIdx) return;
    setMobileDir(idx > safeMobileIdx ? 1 : -1);
    setMobileBannerIdx(idx);
  };

  const handleSync = () => {
    if (syncing) return;
    if (doneTimerRef.current !== null) {
      window.clearTimeout(doneTimerRef.current);
      doneTimerRef.current = null;
    }
    setJustSynced(false);
    setSyncing(true);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setSyncing(false);
      setSyncedGames((prev) => ({ ...prev, [gameId]: true }));
      setJustSynced(true);
      doneTimerRef.current = window.setTimeout(() => {
        doneTimerRef.current = null;
        setJustSynced(false);
      }, 1800);
    }, 620);
  };

  const renderBannerCard = (b: Banner, idx: number, mobileSingle: boolean) => {
    const soft = softPityThreshold(b.hardPity);
    const pct = Math.min(100, Math.round((b.current / b.hardPity) * 100));
    const inSoftPity = b.current >= soft;
    const isSparse = b.recent.length === 0;
    const showGuarantee = b.key === "character" || (b.key === "weapon" && b.guaranteed);
    const total = bannerTotal(b);
    const avg = avgPity(b);
    const isExpanded = Boolean(expanded[`${gameId}:${b.key}`]);
    const baseRecent = b.recent.slice(0, 3);
    const extraRecent = b.recent.slice(3);
    const edgePad = mobileSingle
      ? "px-4 sm:px-5"
      : idx === 0
        ? "pl-[calc(1rem_+_var(--bleed-l,0px))] pr-4 lg:pl-[calc(1.25rem_+_var(--bleed-l,0px))] lg:pr-5"
        : idx === banners.length - 1
          ? "pl-4 pr-[calc(1rem_+_var(--bleed-r,0px))] lg:pl-5 lg:pr-[calc(1.25rem_+_var(--bleed-r,0px))]"
          : "px-4 lg:px-5";

    return (
      <div
        key={b.key}
        className={`relative flex min-w-0 flex-col overflow-hidden [contain:layout_style] ${
          mobileSingle ? "h-full py-3.5" : "py-4"
        } ${edgePad}`}
      >
        {isSparse && (
          <div
            aria-hidden="true"
            className="bayer-corner-dither pointer-events-none absolute right-0 bottom-0 h-16 w-32 max-w-[55%] opacity-[0.2]"
          />
        )}

        <div className="relative z-10">
          <div className="flex h-[18px] min-w-0 items-baseline justify-between gap-2 leading-[18px]">
            <span className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
              {b.label}
            </span>
            <span className="tabular-nums shrink-0 whitespace-nowrap text-[11px] font-medium">
              {inSoftPity && (
                <span className="text-[var(--tone-warning)]">
                  Soft pity
                  {showGuarantee ? " · " : ""}
                </span>
              )}
              {showGuarantee ? (
                <span
                  className={
                    b.guaranteed
                      ? "text-[var(--tone-success)]"
                      : "text-[var(--text-subtle)]"
                  }
                >
                  {b.guaranteed ? "Guaranteed" : "50/50"}
                </span>
              ) : !inSoftPity ? (
                <span className="font-normal text-[var(--text-subtle)]">Soft {soft}</span>
              ) : null}
            </span>
          </div>

          <div className="tabular-nums mt-2 flex items-baseline justify-between gap-2">
            <div className="flex items-baseline">
              <span
                className={`font-display text-[24px] leading-none font-semibold tracking-[-0.025em] ${
                  inSoftPity ? "text-[var(--tone-warning)]" : "text-[var(--text-primary)]"
                }`}
              >
                <NumberFlow value={b.current} />
              </span>
              <span className="ml-1.5 text-[12px] font-medium text-[var(--text-subtle)]">
                / {b.hardPity} {rarityLabel}
              </span>
            </div>
            <span className="shrink-0 text-[11px] text-[var(--text-subtle)]">
              {midLabel} {b.fourStar}/10
            </span>
          </div>

          <div className="mt-2.5" title={`Soft pity starts at ${soft}/${b.hardPity}`}>
            <DotMatrixDitherBar
              percent={pct}
              color={inSoftPity ? "var(--tone-warning)" : accent}
              heightPx={6}
              ticks={SOFT_TICKS[b.hardPity]}
              ariaLabel={`${b.label} pity ${b.current} of ${b.hardPity}`}
            />
          </div>
        </div>

        {!isSparse ? (
          <div className="relative z-10 mt-3 flex flex-1 flex-col border-t border-[var(--border-hairline)] pt-2.5">
            {/* Fixed-height pull list -> morphs smoothly in-place on game swap with 0px shift */}
            <div className="grid h-[108px] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:h-[116px]">
              <AnimatePresence initial={false} mode="sync">
                <motion.div
                  key={`${gameId}-${b.key}-pulls`}
                  initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
                  transition={reduced ? { duration: 0.1 } : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className="col-start-1 row-start-1 space-y-0.5"
                >
                  {baseRecent.map((f) => (
                    <div
                      key={f.name}
                      title={`${f.name} at ${f.pity} pity`}
                      className="tabular-nums flex h-[22px] items-center justify-between gap-2 rounded-md px-1.5 text-[11px] leading-[18px] transition-colors duration-150 hover:bg-[var(--bg-hover)]/70"
                    >
                      <span className="truncate text-[var(--text-secondary)]">{f.name}</span>
                      <span className={`shrink-0 font-medium ${pullTextTone(f.pity, b.hardPity)}`}>
                        {f.pity}
                      </span>
                    </div>
                  ))}
                  <AnimatePresence initial={false}>
                    {isExpanded &&
                      extraRecent.map((f, extraIdx) => (
                        <motion.div
                          key={f.name}
                          title={`${f.name} at ${f.pity} pity`}
                          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
                          transition={{
                            duration: 0.16,
                            delay: reduced ? 0 : extraIdx * 0.03,
                            ease: [0.22, 1, 0.36, 1],
                          }}
                          className="tabular-nums flex h-[22px] items-center justify-between gap-2 rounded-md px-1.5 text-[11px] leading-[18px] transition-colors duration-150 hover:bg-[var(--bg-hover)]/70"
                        >
                          <span className="truncate text-[var(--text-secondary)]">{f.name}</span>
                          <span className={`shrink-0 font-medium ${pullTextTone(f.pity, b.hardPity)}`}>
                            {f.pity}
                          </span>
                        </motion.div>
                      ))}
                  </AnimatePresence>
                </motion.div>
              </AnimatePresence>
            </div>

            <div className="tabular-nums mt-auto flex flex-nowrap items-center justify-between gap-1.5 pt-2.5 text-[10.5px] leading-[16px] text-[var(--text-subtle)]">
              <span className="truncate whitespace-nowrap">
                {total} pulls · {b.recent.length} {rarityLabel}
              </span>
              <div className="flex shrink-0 items-center gap-2">
                {avg !== null && (
                  <span className="whitespace-nowrap">
                    Avg {avg.toFixed(1)}
                  </span>
                )}
                {b.recent.length > 3 && (
                  <button
                    type="button"
                    onClick={() =>
                      setExpanded((prev) => ({
                        ...prev,
                        [`${gameId}:${b.key}`]: !prev[`${gameId}:${b.key}`],
                      }))
                    }
                    className="pressable cursor-pointer whitespace-nowrap text-[10.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <StableLabel
                      labels={[`+${b.recent.length - 3} more`, "Hide"]}
                      active={isExpanded ? 1 : 0}
                    />
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="tabular-nums relative z-10 mt-3 flex h-[134px] flex-1 items-start border-t border-[var(--border-hairline)] pt-2.5 text-[11px] text-[var(--text-subtle)] md:h-[142px]">
            {total} pulls tracked · No {rarityLabel} yet
          </div>
        )}
      </div>
    );
  };

  const sectionNode = (
    <section
      className={
        embedded
          ? "relative overflow-hidden border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]"
          : "surface-card relative overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
      }
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(460px 150px at 10% 0%, color-mix(in srgb, ${accent} 10%, transparent), transparent 72%)`,
        }}
      />

      {/* Unified header bar (non-wrapping right Sync button -> 0px shift on sync or game switch) */}
      <div className="relative z-10 flex items-center justify-between gap-2.5 border-b border-[var(--border-hairline)] py-2.5 pr-[calc(1rem_+_var(--bleed-r,0px))] pl-[calc(1rem_+_var(--bleed-l,0px))] sm:py-3 sm:pr-[calc(1.25rem_+_var(--bleed-r,0px))] sm:pl-[calc(1.25rem_+_var(--bleed-l,0px))]">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5 md:flex-row md:items-baseline md:gap-x-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <HugeiconsIcon
              icon={Layers01Icon}
              size={14}
              strokeWidth={2}
              className="shrink-0"
              style={{
                color: `color-mix(in srgb, ${accent} var(--tone-mix-accent, 78%), var(--text-primary))`,
              }}
            />
            <h4 className="truncate text-[13px] font-medium text-[var(--text-primary)]">
              Banner pity &amp; pull history
            </h4>
          </div>
          <div className="tabular-nums flex items-center gap-1.5 whitespace-nowrap text-[11px] text-[var(--text-muted)]">
            <span>
              <NumberFlow value={totalPulls} /> total pulls
            </span>
            <span aria-hidden="true">·</span>
            <StableLabel labels={["Synced 2h ago", "Synced just now"]} active={synced ? 1 : 0} />
          </div>
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          disabled={syncing}
          onClick={handleSync}
          className={`pressable inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-[11.5px] font-medium whitespace-nowrap transition-[background-color,border-color,color] duration-200 disabled:cursor-default disabled:opacity-65 md:h-7 md:px-2.5 ${
            justSynced
              ? "border-[var(--tone-success)]/45 bg-[var(--tone-success)]/14 text-[var(--tone-success)]"
              : "border-[var(--border-hairline)] bg-[var(--btn-secondary-bg)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--btn-secondary-hover)]"
          }`}
        >
          <ActionIconSwap
            iconKey={syncing ? "loading" : justSynced ? "done" : "idle"}
            className="h-3.5 w-3.5"
          >
            {syncing ? (
              <PixelLoader size={12} />
            ) : justSynced ? (
              <AnimatedCheckmark size={12} strokeWidth={2.4} className="text-[var(--tone-success)]" />
            ) : (
              <HugeiconsIcon icon={RefreshCwIcon} size={12} strokeWidth={2} />
            )}
          </ActionIconSwap>
          <StableLabel
            labels={["Sync", "Syncing…", "Synced"]}
            active={syncing ? 1 : justSynced ? 2 : 0}
          />
        </motion.button>
      </div>

      {/* Mount ONLY active viewport layout so hidden NumberFlow + canvas bars never thrash layout */}
      {isDesktop ? (
        <div
          className="relative z-10 grid grid-cols-3 divide-x divide-[var(--border-hairline)]"
          role="group"
          aria-label="Banners"
        >
          {banners.map((b, idx) => renderBannerCard(b, idx, false))}
        </div>
      ) : (
        <>
          <div className="relative z-10 border-b border-[var(--border-hairline)] bg-[var(--bg-recessed-soft)] px-4 py-2.5">
            <div
              role="tablist"
              aria-label="Choose pity banner"
              className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-recessed)] p-1"
            >
              {banners.map((b, idx) => {
                const active = idx === safeMobileIdx;
                const shortName = SHORT_BANNER_LABEL[b.key] ?? b.label;
                return (
                  <button
                    key={b.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSelectMobileBanner(idx)}
                    className={`pressable tabular-nums relative flex cursor-pointer items-center justify-center gap-1 rounded-lg px-2 py-2 text-[11.5px] font-medium whitespace-nowrap transition-colors duration-150 ${
                      active
                        ? "text-[var(--text-primary)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="pity-mobile-banner-pill"
                        transition={reduced ? { duration: 0 } : { type: "spring", duration: 0.34, bounce: 0 }}
                        className="absolute inset-0 rounded-lg bg-[var(--seg-active-bg)] ring-1 ring-[var(--border-hairline)]"
                      />
                    )}
                    <span className="relative z-10 truncate">{shortName}</span>
                    <span
                      className={`font-mono-tech relative z-10 text-[10.5px] ${
                        active ? "text-[var(--accent-planet)]" : "text-[var(--text-subtle)]"
                      }`}
                    >
                      · {b.current}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="relative z-10 grid h-[256px] overflow-hidden" role="tabpanel">
            <AnimatePresence mode="sync" initial={false}>
              <motion.div
                key={`${gameId}-${activeMobileBanner.key}`}
                initial={reduced ? { opacity: 0 } : { opacity: 0, x: mobileDir * 14 }}
                animate={{ opacity: 1, x: 0 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, x: mobileDir * -14 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="col-start-1 row-start-1 h-full"
              >
                {renderBannerCard(activeMobileBanner, safeMobileIdx, true)}
              </motion.div>
            </AnimatePresence>
          </div>
        </>
      )}
    </section>
  );

  return embedded ? sectionNode : <NumberFlowGroup>{sectionNode}</NumberFlowGroup>;
}
