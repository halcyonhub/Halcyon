import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  RefreshCw,
} from "../icons";
import { cn } from "../../lib/utils";
import { halcyonToast } from "../../lib/halcyonToast";
import {
  deckSpring,
  gentleEase,
  instantTransition,
  pillSpring,
  snappySpring,
} from "../../lib/motion";
import { useVisualPrefs } from "../../lib/preferences";
import {
  classifyCritStat,
  computeCharacterCv,
  cvTierLabel,
  parseStatPercent,
  type CharacterCvSummary,
  type HoyoGameKey,
} from "../../lib/buildRating";
import {
  fetchHoyoCharacterDetail,
  type EndgameModeEntry,
  type HoyoCharacter,
  type HoyoCombatStat,
  type HoyoMonthlyLedger,
  type HoyoProfile,
} from "../../lib/tauri";
import { MaskedUid } from "../AccountConnectPrimitives";
import { type SelectOption } from "../HalcyonSelect";
import { PixelLoader } from "../PixelLoader";
import { SegmentedControl } from "../SegmentedControl";
import {
  CORNER_DITHER_BR_MASK,
  CORNER_DITHER_TR_MASK,
  DotMatrixIncomeLedger,
  DossierMetricValue,
  EndgameClearDrawer,
  InspectorPagerControls,
  PortraitFrame,
  ProfileDitherOverlay,
  ProfileTabPanel,
  ProfileTabs,
  ProgressionPips,
  RosterToolbar,
  SafeIcon,
  getInteractiveCardStyle,
  hashProfileDitherOffset,
  openProfileExternal,
  useTabDirection,
  type AccentPalette,
  type EndgameCycleItem,
  type ProfileTabOption,
  type RosterFilterGroup,
  type RosterFilterOption,
} from "./ProfilePrimitives";

export const LUMINOUS_GOLD = "#efd28d";

/* ===========================
   SHARED FORMATTING & INSIGHT HELPERS
=========================== */

export function MetaDot({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("text-[var(--text-subtle)]/65", className)}>
      ·
    </span>
  );
}

export function parseNumericStat(raw: string): number {
  const n = Number.parseFloat(raw.replace(/[,%+\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

export function isZeroStatValue(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "-" || trimmed === "—") return true;
  const numeric = Number.parseFloat(trimmed.replace(/[%+,\s]/g, ""));
  return Number.isFinite(numeric) && numeric === 0;
}

export function formatStatDisplay(raw: string): string {
  const match = raw.trim().match(/^([+-]?)(\d{4,})(\.\d+)?(%?)$/);
  if (!match) return raw;
  const [, sign, intPart, frac = "", suffix = ""] = match;
  return `${sign}${Number(intPart).toLocaleString("en-US")}${frac}${suffix}`;
}

export function formatStatBreakdownTitle(
  st: HoyoCombatStat,
  options?: { keepSignPrefix?: boolean; skipZeroBonus?: boolean }
): string {
  if (!st.base || !st.bonus) return `${st.name}: ${st.total}`;
  if (
    options?.skipZeroBonus &&
    (st.bonus === "0" || st.bonus === "+0" || isZeroStatValue(st.bonus))
  ) {
    return `${st.name}: ${st.total}`;
  }
  if (options?.keepSignPrefix) {
    const bonusStr =
      st.bonus.startsWith("+") || st.bonus.startsWith("-") ? st.bonus : `+${st.bonus}`;
    return `${st.name}: ${st.total} (${st.base} ${bonusStr})`;
  }
  return `${st.name}: ${st.total} (${st.base} + ${st.bonus})`;
}

export interface CritRatioInsight {
  crText: string;
  cdText: string;
  crNum: number;
  cdNum: number;
  ratioText: string;
  balanced: boolean;
  cue: string | null;
  tooltip: string;
}

export function computeCritRatioInsight(
  stats: HoyoCombatStat[],
  options?: { zzzCritBuiltRule?: boolean }
): CritRatioInsight | null {
  let crStat: HoyoCombatStat | null = null;
  let cdStat: HoyoCombatStat | null = null;
  for (const st of stats) {
    const kind = classifyCritStat(st.name.replace(/\u00a0/g, " "));
    if (kind === "cr" && !crStat) crStat = st;
    else if (kind === "cd" && !cdStat) cdStat = st;
  }
  if (!crStat || !cdStat) return null;
  const cr = parseStatPercent(crStat.total);
  const cd = parseStatPercent(cdStat.total);
  if (cr <= 0 || cd <= 0) return null;

  const ratio = cd / cr;
  const ratioText = ratio.toFixed(1);
  const isCapped = cr >= 98;
  const balanced = isCapped ? cd >= 140 : cr >= 45 && ratio >= 1.7 && ratio <= 2.35;
  const isCritBuilt = options?.zzzCritBuiltRule ? cr >= 25 || cd >= 80 : cr >= 15;
  const cue = isCapped
    ? "CR capped"
    : balanced
    ? "Near 1:2"
    : isCritBuilt && cr < 85 && ratio > 2.4
    ? "CR-light"
    : (options?.zzzCritBuiltRule ? isCritBuilt : true) && cr >= 50 && ratio < 1.65
    ? "CD-light"
    : null;
  const tooltip = isCapped
    ? `Crit Ratio 1 : ${ratioText} (${crStat.total} CR / ${cdStat.total} CD · CRIT Rate at cap)`
    : `Crit Ratio 1 : ${ratioText} (${crStat.total} CR / ${cdStat.total} CD · ideal ~1 : 2.0)`;

  return { crText: crStat.total, cdText: cdStat.total, crNum: cr, cdNum: cd, ratioText, balanced, cue, tooltip };
}

export function formatCompactEndgameTimer(
  endUnix: number,
  isPrevious?: boolean
): { label: string; tone: "calm" | "amber" | "crimson" } {
  if (isPrevious) {
    if (!endUnix || endUnix <= 0) return { label: "Previous cycle", tone: "calm" };
    try {
      const dt = new Date(endUnix * 1000);
      return {
        label: `Ended ${dt.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`,
        tone: "calm",
      };
    } catch {
      return { label: "Previous cycle", tone: "calm" };
    }
  }
  if (!endUnix || endUnix <= 0) return { label: "Active", tone: "calm" };
  const diff = Math.max(0, endUnix - Math.floor(Date.now() / 1000));
  if (diff <= 0) return { label: "Resetting", tone: "crimson" };
  const days = Math.floor(diff / 86400);
  const hrs = Math.floor((diff % 86400) / 3600);
  const mins = Math.floor((diff % 3600) / 60);
  const tone: "calm" | "amber" | "crimson" =
    diff < 12 * 3600 ? "crimson" : diff < 48 * 3600 ? "amber" : "calm";
  if (days >= 2) return { label: `${days}d left`, tone };
  if (days === 1) return { label: hrs > 0 ? `1d ${hrs}h left` : "1d left", tone };
  if (hrs > 0) return { label: `${hrs}h left`, tone };
  return { label: `${Math.max(1, mins)}m left`, tone };
}

export function hasRenderableLedger(ledger: HoyoMonthlyLedger | null | undefined): boolean {
  return Boolean(ledger && (ledger.currencies[0] || ledger.breakdown.length > 0));
}

export function buildStandardHeaderMetrics(
  profile: HoyoProfile,
  maxStats = 4
): { label: string; value: string | number }[] {
  if (profile.summary_stats.length > 0) {
    return profile.summary_stats.slice(0, maxStats).map((s) => ({ label: s.label, value: s.value }));
  }
  const fallback: { label: string; value: string | number }[] = [];
  if (profile.player.active_days > 0) fallback.push({ label: "Active days", value: profile.player.active_days });
  if (profile.player.achievements > 0) fallback.push({ label: "Achievements", value: profile.player.achievements });
  if (profile.player.character_count > 0) fallback.push({ label: "Characters", value: profile.player.character_count });
  return fallback;
}

export function buildEndgameCycleItems(
  sourceCycles: HoyoProfile["endgame"],
  cyclePeriod: "current" | "previous",
  fallbackModes: EndgameModeEntry[],
  opts: {
    defaultAccent: string;
    fallbackSubtitle: string;
    getAccent: (cycleId: string) => string;
    getSecondaryMetric: (c: HoyoProfile["endgame"][number]) => string | undefined;
    hasDetails: (c: HoyoProfile["endgame"][number]) => boolean;
    getDetailsLabel: (c: HoyoProfile["endgame"][number]) => string | undefined;
  }
): EndgameCycleItem[] {
  if (sourceCycles.length > 0) {
    return sourceCycles.map((c) => ({
      id: c.id,
      name: c.name,
      subtitle: c.subtitle,
      progress: c.progress,
      maxProgress: c.max_progress,
      progressLabel: c.progress_label,
      cleared: c.cleared,
      endTime: c.end_time,
      isPrevious: cyclePeriod === "previous",
      accentColor: opts.getAccent(c.id),
      secondaryMetric: opts.getSecondaryMetric(c),
      hasDetails: opts.hasDetails(c),
      detailsLabel: opts.getDetailsLabel(c),
    }));
  }
  if (cyclePeriod === "previous") return [];
  return fallbackModes.map((m) => ({
    id: m.id,
    name: m.name,
    subtitle: opts.fallbackSubtitle,
    progress: m.progress,
    maxProgress: m.max_progress,
    progressLabel: m.progress_label,
    cleared: m.cleared,
    endTime: m.end_time,
    accentColor: opts.defaultAccent,
    hasDetails: false,
  }));
}

export function buildInvestmentOverviewCells(opts: {
  allCharacters: HoyoCharacter[];
  showcaseChars: HoyoCharacter[];
  game: HoyoGameKey;
  rankPrefix: "C" | "E" | "M";
  topTierLabel: string;
  topTierColor: string;
  isTopTier: (c: HoyoCharacter) => boolean;
  maxLevelLabel: string;
  maxLevelThreshold: number;
  maxLevelTitle?: (maxedCount: number) => string | undefined;
  rankCellLabel: string;
  isLimitedRanked: (c: HoyoCharacter) => boolean;
  rankTooltipPrefix: string;
  rankEmptyTooltip: string;
  rankNameFormatter?: (c: HoyoCharacter) => string;
  getAvgCvColor: (avgCv: number) => string;
  cvFallback?: { label: string; value: string; title: string; color: string } | null;
}): HoyoInvestmentCell[] {
  const { allCharacters, showcaseChars, game, rankPrefix } = opts;
  const total = allCharacters.length;
  if (total === 0) return [];

  const topTier = allCharacters.filter(opts.isTopTier);
  const maxedCount = allCharacters.filter((c) => c.level >= opts.maxLevelThreshold).length;
  const limitedRanked = topTier.filter(opts.isLimitedRanked);
  const maxRankCount = allCharacters.filter((c) => c.rank >= 6).length;

  const cvPool = showcaseChars.length > 0 ? showcaseChars : allCharacters;
  const rated = cvPool
    .map((c) => ({ char: c, cv: computeCharacterCv(c, game) }))
    .filter((entry) => entry.cv.totalSubstatCv > 0);
  const avgCv =
    rated.length > 0 ? rated.reduce((sum, r) => sum + r.cv.totalSubstatCv, 0) / rated.length : null;
  const bestCv =
    rated.length > 0
      ? rated.reduce((top, cur) => (cur.cv.totalSubstatCv > top.cv.totalSubstatCv ? cur : top))
      : null;

  const formatName = opts.rankNameFormatter ?? ((c: HoyoCharacter) => c.name);
  const rankTooltip =
    limitedRanked.length > 0
      ? `${opts.rankTooltipPrefix}: ${limitedRanked
          .sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name))
          .map((c) => `${formatName(c)} ${rankPrefix}${c.rank}`)
          .join(", ")}`
      : opts.rankEmptyTooltip;

  return [
    {
      key: "top-tier",
      label: opts.topTierLabel,
      valueColor: opts.topTierColor,
      value: (
        <>
          {topTier.length}
          <span className="text-[12.5px] font-normal text-[var(--text-subtle)]"> / {total}</span>
        </>
      ),
    },
    {
      key: "max-level",
      label: opts.maxLevelLabel,
      title: opts.maxLevelTitle?.(maxedCount),
      value: maxedCount,
    },
    {
      key: "ranks",
      label: opts.rankCellLabel,
      title: rankTooltip,
      value: (
        <>
          {limitedRanked.length}
          <span className="ml-0.5 text-[11px] font-medium text-[var(--text-subtle)]">
            {rankPrefix}1+
          </span>
          <span className="mx-1.5 text-[var(--text-subtle)]/60">·</span>
          {maxRankCount}
          <span className="ml-0.5 text-[11px] font-medium text-[var(--text-subtle)]">
            {rankPrefix}6
          </span>
        </>
      ),
    },
    avgCv !== null || !opts.cvFallback
      ? {
          key: "cv",
          label: "Avg Showcase CV",
          title: bestCv
            ? `Peak ${Math.round(bestCv.cv.totalSubstatCv)} CV · ${bestCv.char.short_name || bestCv.char.name}`
            : undefined,
          valueColor: avgCv !== null ? opts.getAvgCvColor(avgCv) : "var(--text-muted)",
          value: avgCv !== null ? `${avgCv.toFixed(1)} CV` : "—",
        }
      : {
          key: "cv",
          label: opts.cvFallback.label,
          title: opts.cvFallback.title,
          valueColor: opts.cvFallback.color,
          value: opts.cvFallback.value,
        },
  ];
}

/* ===========================
   SHARED STUDIO SUB-COMPONENTS
=========================== */

export function HoyoCritCvReadout({
  crit,
  showCue,
  cvValue,
  cvColor,
  leadingNode,
  hideCritRatio = false,
  className,
}: {
  crit: CritRatioInsight | null;
  showCue?: boolean;
  cvValue: number;
  cvColor: string;
  leadingNode?: ReactNode;
  hideCritRatio?: boolean;
  className?: string;
}) {
  const showCrit = Boolean(crit && !hideCritRatio);
  const showCv = cvValue > 0;
  if (!leadingNode && !showCrit && !showCv) return null;

  return (
    <div
      className={cn(
        "tabular-nums-ui flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[11.5px]",
        className
      )}
      title={crit?.tooltip}
    >
      {leadingNode}
      {showCrit && crit && (
        <>
          <span className="text-[var(--text-subtle)]">Crit Ratio</span>
          <span
            className={cn(
              "font-semibold",
              crit.balanced ? "text-[var(--tone-success)]" : "text-[var(--text-secondary)]"
            )}
          >
            1 : {crit.ratioText}
          </span>
          {showCue && crit.cue && (
            <span
              className={cn(
                "text-[11px]",
                crit.balanced ? "text-[var(--tone-success)]/85" : "text-[var(--text-muted)]"
              )}
            >
              · {crit.cue}
            </span>
          )}
        </>
      )}
      {showCv && (
        <span className="font-semibold" style={{ color: cvColor }}>
          {showCrit || leadingNode ? "· " : ""}
          {cvValue.toFixed(1)} CV
        </span>
      )}
    </div>
  );
}

export function HoyoGearCvHeaderSummary({
  cv,
  cvColor,
  tooltipPrefix,
  mainStatSourceLabel,
  formatMainInt = false,
}: {
  cv: CharacterCvSummary;
  cvColor: string;
  tooltipPrefix: string;
  mainStatSourceLabel: string;
  formatMainInt?: boolean;
}) {
  if (cv.totalSubstatCv <= 0 && cv.totalMainStatCv <= 0) return null;
  const tier = cvTierLabel(cv.tier);
  const mainTooltipVal = formatMainInt ? cv.totalMainStatCv.toFixed(1) : String(cv.totalMainStatCv);

  return (
    <span
      className="tabular-nums-ui inline-flex items-baseline gap-1.5 text-[11.5px] font-semibold"
      style={{ color: cvColor }}
      title={`${tooltipPrefix} (2×CR + CD)${
        cv.totalMainStatCv > 0 ? ` · +${mainTooltipVal} from ${mainStatSourceLabel}` : ""
      }`}
    >
      <span>{cv.totalSubstatCv.toFixed(1)} CV</span>
      {tier && <span className="font-medium opacity-85">· {tier}</span>}
      {cv.totalMainStatCv > 0 && (
        <span className="text-[10.5px] font-normal text-[var(--text-muted)]">
          (+{cv.totalMainStatCv.toFixed(0)} main)
        </span>
      )}
    </span>
  );
}

export function HoyoPosterWatermark({
  icon,
  label,
  rarity,
  starColorClass,
}: {
  icon: ReactNode;
  label: string;
  rarity: number;
  starColorClass: string;
}) {
  return (
    <div className="pointer-events-none absolute bottom-4 left-4 z-30 flex flex-col gap-0.5 select-none">
      <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]/85">
        {icon}
        <span>{label}</span>
      </div>
      {rarity > 0 && (
        <div
          aria-label={`${rarity} star`}
          className={cn("text-[11px] leading-none tracking-[0.14em]", starColorClass)}
        >
          {"★".repeat(Math.min(5, rarity))}
        </div>
      )}
    </div>
  );
}

export function HoyoStandardRosterCard({
  char,
  palette,
  focalPosition,
  rankPrefix,
  elementIcon,
  title,
  badgeBgClass = "bg-[#131215]/92",
  radialAlpha = 20,
  bottomOverlay,
  footer,
  onClick,
}: {
  char: HoyoCharacter;
  palette: AccentPalette;
  focalPosition: string;
  rankPrefix: "C" | "E";
  elementIcon: ReactNode;
  title: string;
  badgeBgClass?: string;
  radialAlpha?: number;
  bottomOverlay?: ReactNode;
  footer: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      style={getInteractiveCardStyle(palette.cssVar, false)}
      className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl border-white/[0.06] text-left"
    >
      <div
        className="relative aspect-[3/3.45] w-full overflow-hidden bg-[#131215]"
        style={{
          background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${palette.bright} ${radialAlpha}%, transparent), #131215 76%)`,
        }}
      >
        <PortraitFrame
          src={char.portrait_url || char.icon_url}
          fallbackSrc={char.icon_url}
          alt={char.name}
          variant="bust"
          focalPosition={focalPosition}
          scrim={false}
          accentColor={palette.bright}
          hoverScale
          className="relative z-10 h-full w-full !bg-transparent"
        />
        <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex items-center justify-between gap-1">
          <span
            className={cn(
              "flex h-6 w-6 items-center justify-center rounded-full ring-1 ring-white/12",
              badgeBgClass
            )}
          >
            {elementIcon}
          </span>
          <span
            className={cn(
              "tabular-nums-ui rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-white/10",
              badgeBgClass
            )}
            style={{ color: palette.bright }}
          >
            {rankPrefix}
            {char.rank}
          </span>
        </div>
        {bottomOverlay}
      </div>
      <div className="space-y-0.5 border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-2.5 py-2">
        {footer}
      </div>
    </button>
  );
}

/* ===========================
   INTERNAL SHARED BUILDING BLOCKS
=========================== */

function HoyoDirectionalPortrait({
  char,
  direction,
  focalPosition,
  accentColor,
  enableAnimations,
  enterScale = 1.035,
}: {
  char: HoyoCharacter;
  direction: -1 | 1;
  focalPosition: string;
  accentColor: string;
  enableAnimations: boolean;
  enterScale?: number;
}) {
  return (
    <AnimatePresence initial={false} custom={direction}>
      <motion.div
        key={char.id}
        custom={direction}
        initial={enableAnimations ? { opacity: 0, x: direction * 30, scale: enterScale } : false}
        animate={{ opacity: 1, x: 0, scale: 1 }}
        exit={enableAnimations ? { opacity: 0, x: direction * -24, scale: 0.975 } : undefined}
        transition={enableAnimations ? deckSpring : instantTransition}
        className="absolute inset-0 z-10"
      >
        <PortraitFrame
          src={char.portrait_url || char.icon_url}
          fallbackSrc={char.icon_url}
          alt={char.name}
          variant="bust"
          focalPosition={focalPosition}
          scrim={false}
          accentColor={accentColor}
          className="!absolute inset-0 h-full w-full !bg-transparent"
        />
      </motion.div>
    </AnimatePresence>
  );
}

function HoyoKpiStatGrid({
  stats,
  variant,
}: {
  stats: HoyoStudioStatItem[];
  variant: "spotlight" | "studio";
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-2 sm:grid-cols-4 sm:divide-x sm:divide-white/[0.06]",
        variant === "spotlight" ? "gap-y-3 pt-0.5" : "gap-y-2.5"
      )}
    >
      {stats.map((item, idx) => (
        <div
          key={item.key}
          title={item.title}
          className={cn("min-w-0", idx > 0 && "sm:pl-4", idx < stats.length - 1 && "sm:pr-3")}
        >
          <div className="text-[11px] font-medium text-[var(--text-subtle)] truncate">
            {item.label}
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span
              className={cn(
                "font-display tabular-nums-ui font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)] whitespace-nowrap",
                variant === "spotlight" ? "text-[21px]" : "text-[20px]"
              )}
              style={item.valueColor ? { color: item.valueColor } : undefined}
            >
              <DossierMetricValue value={item.value} />
            </span>
            {item.badge && (
              <span
                title={variant === "studio" ? item.badge.tooltip : undefined}
                className="tabular-nums-ui shrink-0 text-[10.5px] font-semibold text-[var(--tone-success)] whitespace-nowrap"
              >
                {item.badge.label}
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function HoyoWeaponAndSetsBlock({
  weapon,
  setBonuses,
  weaponIconClassName,
  weaponRefinementPrefix,
  weaponLevelColor,
  showWeaponRarity,
  shortenWeaponStat,
  variant,
  compactSpacing,
}: {
  weapon: HoyoCharacter["weapon"];
  setBonuses: HoyoStudioSetBonus[];
  weaponIconClassName: string;
  weaponRefinementPrefix: "R" | "S" | "U";
  weaponLevelColor: string;
  showWeaponRarity?: boolean;
  shortenWeaponStat?: (name: string) => string;
  variant: "spotlight" | "studio";
  compactSpacing?: boolean;
}) {
  const isStudio = variant === "studio";
  return (
    <div className={cn("flex items-center min-w-0", isStudio ? "gap-3" : "gap-2.5")}>
      {weapon && (
        <SafeIcon
          src={weapon.icon_url}
          alt={weapon.name}
          fit="contain"
          className={weaponIconClassName}
        />
      )}
      <div className={cn("min-w-0 flex-1", isStudio && !compactSpacing ? "space-y-1" : "space-y-0.5")}>
        {weapon && (
          <>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span
                className={cn(
                  "text-[var(--text-primary)] truncate",
                  isStudio ? "text-[13px] font-semibold" : "text-[12.5px] font-medium"
                )}
                title={weapon.name}
              >
                {weapon.name}
              </span>
              <span
                className="tabular-nums-ui shrink-0 text-[11px] font-medium"
                style={{ color: weaponLevelColor }}
              >
                Lv. {weapon.level} · {weaponRefinementPrefix}
                {weapon.refinement}
                {showWeaponRarity && weapon.rarity > 0 ? ` · ${weapon.rarity}★` : ""}
              </span>
            </div>
            {isStudio && shortenWeaponStat && (weapon.main_stat || weapon.sub_stat) && (
              <div className="tabular-nums-ui flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--text-subtle)]">
                {weapon.main_stat && (
                  <span className="inline-flex items-baseline gap-1">
                    <span>{shortenWeaponStat(weapon.main_stat.name)}</span>
                    <span className="font-medium text-[var(--text-secondary)]">
                      {weapon.main_stat.value}
                    </span>
                  </span>
                )}
                {weapon.sub_stat && (
                  <span className="inline-flex items-baseline gap-1">
                    <span>{shortenWeaponStat(weapon.sub_stat.name)}</span>
                    <span className="font-medium text-[var(--text-secondary)]">
                      {weapon.sub_stat.value}
                    </span>
                  </span>
                )}
              </div>
            )}
          </>
        )}

        {setBonuses.length > 0 && (
          <div
            className={cn(
              "flex flex-wrap items-center gap-y-0.5 text-[11px]",
              isStudio ? "gap-x-3 pt-0.5" : "gap-x-2.5"
            )}
          >
            {setBonuses.map((sb) => (
              <span
                key={sb.key}
                title={sb.desc ? `${sb.count}pc ${sb.name}\n\n${sb.desc}` : `${sb.count}pc ${sb.name}`}
                className="inline-flex items-baseline gap-1 min-w-0"
              >
                <span className="tabular-nums-ui font-semibold shrink-0" style={{ color: sb.countColor }}>
                  {sb.count}pc
                </span>
                <span className="truncate text-[var(--text-muted)]">{sb.name}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ===========================
   ADAPTER TYPES
=========================== */

export interface HoyoStudioStatItem {
  key: string;
  label: string;
  value: string;
  title?: string;
  valueColor?: string;
  badge?: { label: string; tooltip?: string } | null;
}

export interface HoyoStudioSetBonus {
  key: string;
  count: number;
  name: string;
  desc?: string;
  countColor: string;
}

export interface HoyoStudioGearSubstat {
  key: string;
  label: string;
  value: string;
  title: string;
  labelClassName: string;
  valueClassName: string;
  valueColor?: string;
  upgradeCount?: number;
  upgradeClassName?: string;
  upgradeColor?: string;
}

export interface HoyoStudioGearCell {
  key: string;
  slotNumber: number;
  empty?: boolean;
  iconUrl?: string;
  iconAlt?: string;
  iconShape?: "rounded" | "circle";
  slotPrefix?: string;
  title: string;
  titleTooltip?: string;
  tag?: { label: string; className: string } | null;
  mainStat?: { label: string; value: string; valueColor: string; title: string } | null;
  levelText?: string;
  qualityLabel?: string | null;
  qualityColor?: string;
  qualityTooltip?: string;
  cellStyle?: CSSProperties;
  substats: HoyoStudioGearSubstat[];
}

export interface HoyoCharacterBuildModel {
  primaryStats: HoyoStudioStatItem[];
  secondaryStats: HoyoStudioStatItem[];
  spotlightInsight: ReactNode;
  studioInsight: ReactNode;
  setBonuses: HoyoStudioSetBonus[];
  buildSummary: string | null;
  hasSpotlightSkills: boolean;
  renderSpotlightSkills: () => ReactNode;
  hasStudioSkills: boolean;
  renderStudioSkills: () => ReactNode;
  gearHeaderIcon?: ReactNode;
  gearHeaderTitle: string;
  gearMaxSlots: number;
  gearTotalSummary: ReactNode;
  gearGridColumns: 2 | 3;
  gearCells: HoyoStudioGearCell[];
  gearSummaryCell?: ReactNode;
  emptyGearMessage: string;
  showWeaponStats?: boolean;
}

export interface HoyoSelectorMeta {
  title: string;
  displayName: string;
  rightTag?: ReactNode;
  metricText: string;
  metricColor: string;
}

export interface HoyoInvestmentCell {
  key: string;
  label: string;
  value: ReactNode;
  valueColor?: string;
  title?: string;
}

export interface HoyoSecondaryLink {
  label: string;
  compactLabel?: string;
  value: string;
  compactValue?: string;
  valueColor?: string;
  onClick?: () => void;
}

export interface HoyoRosterFilterDimension {
  id: string;
  label: string;
  getOptions: (pool: HoyoCharacter[]) => RosterFilterOption[];
}

export interface HoyoDetailHydrationConfig {
  game: "GenshinImpact" | "ZenlessZoneZero";
  autoHydrateSpotlight?: boolean;
  loadingBannerBgClass: string;
  loadingMessage: string;
  spotlightLoadingMessage?: string;
  fallbackError: string;
  emptyGearLoadingMessage?: string;
  emptyGearErrorMessage?: string;
}

export interface HoyoProfileStudioAdapter<TTab extends string, TSort extends string> {
  gameKey: "gi" | "hsr" | "zzz";
  accentColor: string;
  headerTintPct?: number;
  headerDitherPrefix: string;
  studioDitherPrefix: string;
  spotlightDitherPrefix: string;
  endgameDitherPrefix: string;
  uidCopyLabel: string;
  enkaUrl: (uid: string) => string;
  levelBadge: (player: HoyoProfile["player"]) => string;
  secondaryLevelBadge?: (player: HoyoProfile["player"]) => string | null;
  getHeaderMetrics: (profile: HoyoProfile, allCharacters: HoyoCharacter[]) => { label: string; value: string | number }[];
  compactHeaderMetrics?: boolean;

  tabOrder: readonly TTab[];
  overviewTabId: TTab;
  rosterTabId: TTab;
  extraTabId: TTab;
  getTabOptions: (profile: HoyoProfile, allCharacters: HoyoCharacter[]) => ProfileTabOption<TTab>[];
  renderExtraTab?: (ctx: { profile: HoyoProfile; enableAnimations: boolean; showDitherTextures: boolean }) => ReactNode;

  detailHydration?: HoyoDetailHydrationConfig;

  getPalette: (ch: HoyoCharacter) => AccentPalette;
  getElementLabel: (ch: HoyoCharacter) => string;
  renderElementIcon: (ch: HoyoCharacter, className: string, style?: CSSProperties) => ReactNode;
  getPortraitFocal: (id: number) => string;
  rankPrefix: "C" | "E" | "M";
  rankPipShape: "diamond" | "ring" | "film";
  rankSectionTitle: string;
  showRankFallbackSlots?: boolean;
  weaponRefinementPrefix: "R" | "S" | "U";
  showWeaponRarity?: boolean;
  weaponLevelColor: string;
  weaponIconClassName: string;
  spotlightWeaponIconClassName: string;
  shortenWeaponStat?: (name: string) => string;
  studioBandBSplit?: "7-5" | "6-6";

  getShowcaseChars: (
    allCharacters: HoyoCharacter[],
    profile: HoyoProfile,
    loadedDetails: Record<number, HoyoCharacter>
  ) => HoyoCharacter[];
  getRosterPool?: (allCharacters: HoyoCharacter[], profile: HoyoProfile) => HoyoCharacter[];

  spotlightAriaLabel: string;
  spotlightEmptyLabel: string;
  spotlightMinHeightClass?: string;
  selectorAriaLabel: string;
  balanceSixShowcaseGrid?: boolean;
  getSpotlightHeaderBadge?: (ch: HoyoCharacter) => ReactNode;
  getSpotlightRoleClassName?: () => string;
  getSpotlightBeforeLevelMeta?: (ch: HoyoCharacter) => ReactNode;
  getStudioHeaderExtraMeta?: (ch: HoyoCharacter) => { beforeLevel?: ReactNode; afterRank?: ReactNode };
  getStudioPosterWatermark?: (ch: HoyoCharacter, palette: AccentPalette) => ReactNode;
  studioLayout: "side-by-side" | "wide-top";
  buildCharacterViewModel: (ch: HoyoCharacter, palette: AccentPalette) => HoyoCharacterBuildModel;
  getSelectorMeta: (ch: HoyoCharacter, palette: AccentPalette) => HoyoSelectorMeta;

  mapEndgameItems: (
    sourceCycles: HoyoProfile["endgame"],
    cyclePeriod: "current" | "previous",
    fallbackModes: EndgameModeEntry[]
  ) => EndgameCycleItem[];
  getEndgameDrawerTitle: (cycle: HoyoProfile["endgame"][number]) => string;
  getEndgameDrawerAccent: (cycle: HoyoProfile["endgame"][number]) => string;
  renderEndgameDrawerContent: (cycle: HoyoProfile["endgame"][number]) => ReactNode;

  getInvestmentSection: (ctx: {
    profile: HoyoProfile;
    allCharacters: HoyoCharacter[];
    showcaseChars: HoyoCharacter[];
    hasLedger: boolean;
    onOpenExtraTab: () => void;
  }) => { ariaLabel?: string; ditherKey: string; cells: HoyoInvestmentCell[]; secondaryLink?: HoyoSecondaryLink | null } | null;

  rosterItemLabel: string;
  rosterSearchPlaceholder: string;
  backToRosterLabel: string;
  defaultRosterSort: TSort;
  getRosterSortOptions: (pool: HoyoCharacter[]) => SelectOption[];
  rosterFilterDimensions: HoyoRosterFilterDimension[];
  matchesRosterFilter: (ch: HoyoCharacter, selectedByDim: Record<string, string[]>, query: string) => boolean;
  sortRoster: (list: HoyoCharacter[], sort: TSort) => HoyoCharacter[];
  renderRosterCard: (ch: HoyoCharacter, palette: AccentPalette, openStudio: () => void) => ReactNode;
}

/* ===========================
   MAIN UNIFIED STUDIO COMPONENT
=========================== */

export function HoyoProfileStudio<TTab extends string, TSort extends string>({
  profile,
  fallbackModes,
  adapter,
}: {
  profile: HoyoProfile;
  fallbackModes: EndgameModeEntry[];
  adapter: HoyoProfileStudioAdapter<TTab, TSort>;
}) {
  const { enableAnimations, showDitherTextures } = useVisualPrefs();

  const [activeTab, setActiveTab] = useState<TTab>(adapter.overviewTabId);
  const [returnTab, setReturnTab] = useState<TTab>(adapter.overviewTabId);
  const [cyclePeriod, setCyclePeriod] = useState<"current" | "previous">("current");
  const [selectedFilters, setSelectedFilters] = useState<Record<string, string[]>>({});
  const [rosterSort, setRosterSort] = useState<TSort>(adapter.defaultRosterSort);
  const [rosterSearch, setRosterSearch] = useState("");
  const deferredRosterSearch = useDeferredValue(rosterSearch);
  const [visibleRosterCount, setVisibleRosterCount] = useState(36);

  const [spotlightId, setSpotlightId] = useState<number | null>(null);
  const [spotlightDir, setSpotlightDir] = useState<-1 | 1>(1);
  const [studioCharId, setStudioCharId] = useState<number | null>(null);
  const [studioDir, setStudioDir] = useState<-1 | 1>(1);

  const [loadedDetails, setLoadedDetails] = useState<Record<number, HoyoCharacter>>({});
  const [loadingDetailId, setLoadingDetailId] = useState<number | null>(null);
  const [detailErrors, setDetailErrors] = useState<Record<number, string>>({});
  const [expandedCycleId, setExpandedCycleId] = useState<string | null>(null);
  const [failedBannerUrl, setFailedBannerUrl] = useState<string | null>(null);
  const [spotlightCopied, setSpotlightCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const attemptedAutoHydrateRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setStudioCharId(null);
    setSpotlightId(null);
    setExpandedCycleId(null);
    setLoadedDetails({});
    setLoadingDetailId(null);
    setDetailErrors({});
    setFailedBannerUrl(null);
    setVisibleRosterCount(36);
    attemptedAutoHydrateRef.current.clear();
  }, [adapter.gameKey, profile.player.uid]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  /** Unified deduplicated character pool (prefers richer build records & loaded details). */
  const allCharacters = useMemo(() => {
    const map = new Map<number, HoyoCharacter>();
    for (const c of profile.roster) map.set(c.id, loadedDetails[c.id] ?? c);
    for (const c of profile.showcase) {
      const resolved = loadedDetails[c.id] ?? c;
      const existing = map.get(c.id);
      if (
        !existing ||
        (resolved.detail_loaded && !existing.detail_loaded) ||
        resolved.gear.length > existing.gear.length ||
        resolved.stats.length > existing.stats.length
      ) {
        map.set(c.id, resolved);
      }
    }
    return Array.from(map.values());
  }, [profile.roster, profile.showcase, loadedDetails]);

  const rosterPool = useMemo(
    () => (adapter.getRosterPool ? adapter.getRosterPool(allCharacters, profile) : allCharacters),
    [adapter, allCharacters, profile]
  );

  const showcaseChars = useMemo(
    () => adapter.getShowcaseChars(allCharacters, profile, loadedDetails),
    [adapter, allCharacters, profile, loadedDetails]
  );

  const hydrationGame = adapter.detailHydration?.game;
  const hydrationFallbackError = adapter.detailHydration?.fallbackError;

  const loadCharacterDetail = useCallback(
    async (id: number) => {
      if (!hydrationGame) return;
      setLoadingDetailId(id);
      setDetailErrors((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      try {
        const res = await fetchHoyoCharacterDetail(hydrationGame, id);
        if (res.character) {
          setLoadedDetails((prev) => ({ ...prev, [id]: res.character! }));
        } else {
          setDetailErrors((prev) => ({
            ...prev,
            [id]:
              res.error?.trim() ||
              hydrationFallbackError ||
              "Character details unavailable from HoYoLAB.",
          }));
        }
      } catch (e) {
        setDetailErrors((prev) => ({
          ...prev,
          [id]:
            e instanceof Error
              ? e.message
              : hydrationFallbackError ?? "Could not load full build from HoYoLAB.",
        }));
      } finally {
        setLoadingDetailId((cur) => (cur === id ? null : cur));
      }
    },
    [hydrationGame, hydrationFallbackError]
  );

  /* Live Spotlight state */
  const spotlightChar = useMemo<HoyoCharacter | null>(() => {
    if (showcaseChars.length === 0) return null;
    if (spotlightId !== null) {
      const match = showcaseChars.find((c) => c.id === spotlightId);
      if (match) return match;
    }
    return showcaseChars[0] ?? null;
  }, [showcaseChars, spotlightId]);

  useEffect(() => {
    setSpotlightCopied(false);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [spotlightChar?.id]);

  const autoHydrateSpotlight = Boolean(adapter.detailHydration?.autoHydrateSpotlight);
  useEffect(() => {
    if (!autoHydrateSpotlight || !spotlightChar) return;
    const hydrateKey = `${adapter.gameKey}:${profile.player.uid}:${spotlightChar.id}`;
    if (
      !spotlightChar.detail_loaded &&
      loadingDetailId !== spotlightChar.id &&
      !detailErrors[spotlightChar.id] &&
      !attemptedAutoHydrateRef.current.has(hydrateKey)
    ) {
      attemptedAutoHydrateRef.current.add(hydrateKey);
      void loadCharacterDetail(spotlightChar.id);
    }
  }, [
    autoHydrateSpotlight,
    adapter.gameKey,
    profile.player.uid,
    spotlightChar,
    loadingDetailId,
    detailErrors,
    loadCharacterDetail,
  ]);

  const selectSpotlight = useCallback(
    (nextId: number) => {
      const curIdx = showcaseChars.findIndex((c) => c.id === (spotlightId ?? showcaseChars[0]?.id));
      const nextIdx = showcaseChars.findIndex((c) => c.id === nextId);
      setSpotlightDir(nextIdx >= curIdx ? 1 : -1);
      setSpotlightId(nextId);
    },
    [showcaseChars, spotlightId]
  );

  const spotlightPalette = useMemo(
    () => (spotlightChar ? adapter.getPalette(spotlightChar) : null),
    [adapter, spotlightChar]
  );

  const spotlightModel = useMemo(
    () =>
      spotlightChar && spotlightPalette
        ? adapter.buildCharacterViewModel(spotlightChar, spotlightPalette)
        : null,
    [adapter, spotlightChar, spotlightPalette]
  );

  const spotlightBuildSummary = spotlightModel?.buildSummary ?? null;

  const handleCopySpotlightBuild = useCallback(async () => {
    if (!spotlightBuildSummary) return;
    try {
      await navigator.clipboard.writeText(spotlightBuildSummary);
      setSpotlightCopied(true);
      halcyonToast.success("Build summary copied", {
        category: "Profiles",
        description: "Ready to paste into Discord or notes.",
      });
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setSpotlightCopied(false);
      }, 1600);
    } catch {
      halcyonToast.error("Could not copy build", {
        category: "Profiles",
        description: "Clipboard access was blocked by the system.",
      });
    }
  }, [spotlightBuildSummary]);

  /* Roster filters & sort */
  const toggleFilterOption = useCallback((dimId: string, optionId: string) => {
    setSelectedFilters((prev) => {
      const current = prev[dimId] ?? [];
      return {
        ...prev,
        [dimId]: current.includes(optionId)
          ? current.filter((item) => item !== optionId)
          : [...current, optionId],
      };
    });
    setVisibleRosterCount(36);
  }, []);

  const clearFilterDim = useCallback((dimId: string) => {
    setSelectedFilters((prev) => ({ ...prev, [dimId]: [] }));
    setVisibleRosterCount(36);
  }, []);

  const handleRosterSearchChange = useCallback((val: string) => {
    setRosterSearch(val);
    setVisibleRosterCount(36);
  }, []);

  const handleRosterSortChange = useCallback((val: string) => {
    setRosterSort(val as TSort);
    setVisibleRosterCount(36);
  }, []);

  const hasActiveRosterFilters = useMemo(
    () =>
      rosterSearch.trim().length > 0 ||
      Object.values(selectedFilters).some((arr) => arr.length > 0),
    [rosterSearch, selectedFilters]
  );

  const clearAllRosterFilters = useCallback(() => {
    setRosterSearch("");
    setSelectedFilters({});
    setVisibleRosterCount(36);
  }, []);

  const rosterSortOptions = useMemo(
    () => adapter.getRosterSortOptions(rosterPool),
    [adapter, rosterPool]
  );

  const rosterFilterGroups = useMemo<RosterFilterGroup[]>(() => {
    const groups: RosterFilterGroup[] = [];
    for (const dim of adapter.rosterFilterDimensions) {
      const options = dim.getOptions(rosterPool);
      if (options.length === 0) continue;
      groups.push({
        id: dim.id,
        label: dim.label,
        options,
        selected: selectedFilters[dim.id] ?? [],
        onToggle: (id) => toggleFilterOption(dim.id, id),
        onClear: () => clearFilterDim(dim.id),
      });
    }
    return groups;
  }, [adapter.rosterFilterDimensions, rosterPool, selectedFilters, toggleFilterOption, clearFilterDim]);

  const filteredRoster = useMemo(() => {
    const q = deferredRosterSearch.trim().toLowerCase();
    return adapter.sortRoster(
      rosterPool.filter((ch) => adapter.matchesRosterFilter(ch, selectedFilters, q)),
      rosterSort
    );
  }, [adapter, rosterPool, selectedFilters, deferredRosterSearch, rosterSort]);

  const visibleRoster = useMemo(
    () => filteredRoster.slice(0, visibleRosterCount),
    [filteredRoster, visibleRosterCount]
  );

  /* Tabs & Build Studio state */
  const tabOptions = useMemo(
    () => adapter.getTabOptions(profile, allCharacters),
    [adapter, profile, allCharacters]
  );

  const effectiveTab: TTab = tabOptions.some((t) => t.id === activeTab)
    ? activeTab
    : adapter.overviewTabId;
  const tabDir = useTabDirection(effectiveTab, adapter.tabOrder);

  const openStudio = useCallback(
    (charId: number, fromTab: TTab) => {
      setReturnTab(fromTab);
      setStudioCharId(charId);
      if (hydrationGame) {
        const match = loadedDetails[charId] ?? allCharacters.find((c) => c.id === charId) ?? null;
        if (match && !match.detail_loaded) void loadCharacterDetail(charId);
      }
    },
    [hydrationGame, loadedDetails, allCharacters, loadCharacterDetail]
  );

  const closeStudio = useCallback(() => {
    setStudioCharId(null);
    setActiveTab(returnTab);
  }, [returnTab]);

  useEffect(() => {
    if (studioCharId === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      closeStudio();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [studioCharId, closeStudio]);

  const studioChar: HoyoCharacter | null = useMemo(() => {
    if (studioCharId === null) return null;
    return (
      loadedDetails[studioCharId] ??
      showcaseChars.find((c) => c.id === studioCharId) ??
      allCharacters.find((c) => c.id === studioCharId) ??
      null
    );
  }, [studioCharId, loadedDetails, showcaseChars, allCharacters]);

  const studioNavList = useMemo(() => {
    const primary = returnTab === adapter.rosterTabId ? filteredRoster : showcaseChars;
    if (studioCharId !== null && primary.some((c) => c.id === studioCharId)) return primary;
    return rosterPool.length > 0 ? rosterPool : showcaseChars;
  }, [returnTab, adapter.rosterTabId, filteredRoster, showcaseChars, rosterPool, studioCharId]);

  const studioNavIndex = useMemo(
    () => (studioCharId !== null ? studioNavList.findIndex((c) => c.id === studioCharId) : -1),
    [studioNavList, studioCharId]
  );

  const navigateStudio = useCallback(
    (delta: -1 | 1) => {
      if (studioNavList.length <= 1 || studioNavIndex < 0) return;
      const nextIdx = (studioNavIndex + delta + studioNavList.length) % studioNavList.length;
      const nextChar = studioNavList[nextIdx];
      if (!nextChar) return;
      setStudioDir(delta);
      setStudioCharId(nextChar.id);
      if (returnTab === adapter.rosterTabId) {
        setVisibleRosterCount((cur) => Math.max(cur, nextIdx + 1));
      } else if (showcaseChars.some((c) => c.id === nextChar.id)) {
        setSpotlightDir(delta);
        setSpotlightId(nextChar.id);
      }
      if (hydrationGame) {
        const resolved = loadedDetails[nextChar.id] ?? nextChar;
        if (!resolved.detail_loaded) void loadCharacterDetail(nextChar.id);
      }
    },
    [studioNavList, studioNavIndex, returnTab, adapter.rosterTabId, showcaseChars, hydrationGame, loadedDetails, loadCharacterDetail]
  );

  const handlePrevStudioChar = useCallback(() => navigateStudio(-1), [navigateStudio]);
  const handleNextStudioChar = useCallback(() => navigateStudio(1), [navigateStudio]);

  const studioPalette = useMemo(
    () => (studioChar ? adapter.getPalette(studioChar) : null),
    [adapter, studioChar]
  );
  const studioModel = useMemo(
    () =>
      studioChar && studioPalette
        ? adapter.buildCharacterViewModel(studioChar, studioPalette)
        : null,
    [adapter, studioChar, studioPalette]
  );
  const studioDetailError = studioChar !== null ? detailErrors[studioChar.id] : undefined;

  /* Header, Endgame, Ledger & Investment */
  const headerMetrics = useMemo(
    () => adapter.getHeaderMetrics(profile, allCharacters),
    [adapter, profile, allCharacters]
  );
  const hasPreviousEndgame = (profile.previous_endgame?.length ?? 0) > 0;
  const sourceCycles =
    cyclePeriod === "previous" && hasPreviousEndgame
      ? profile.previous_endgame ?? []
      : profile.endgame;

  const endgameItems = useMemo(
    () => adapter.mapEndgameItems(sourceCycles, cyclePeriod, fallbackModes),
    [adapter, sourceCycles, cyclePeriod, fallbackModes]
  );
  const clearedEndgameCount = useMemo(
    () => endgameItems.filter((item) => item.cleared).length,
    [endgameItems]
  );
  const activeCycle = sourceCycles.find((c) => c.id === expandedCycleId) ?? null;
  const hasLedger = useMemo(() => hasRenderableLedger(profile.ledger), [profile.ledger]);
  const handleOpenExtraTab = useCallback(() => setActiveTab(adapter.extraTabId), [adapter.extraTabId]);

  const investmentSection = useMemo(
    () =>
      adapter.getInvestmentSection({
        profile,
        allCharacters,
        showcaseChars,
        hasLedger,
        onOpenExtraTab: handleOpenExtraTab,
      }),
    [adapter, profile, allCharacters, showcaseChars, hasLedger, handleOpenExtraTab]
  );

  const showHeaderBanner =
    Boolean(profile.player.banner_url) && failedBannerUrl !== profile.player.banner_url;
  const serverLabel = profile.player.region_name || profile.player.region;
  const secondaryLevel = adapter.secondaryLevelBadge?.(profile.player) ?? null;

  /* ===========================
     BUILD STUDIO RENDERER
  =========================== */

  const renderGearBoard = (
    char: HoyoCharacter,
    palette: AccentPalette,
    model: HoyoCharacterBuildModel
  ) => {
    const isHydrating = loadingDetailId === char.id;
    const isThreeCol = model.gearGridColumns === 3;
    const totalGridCells = model.gearCells.length + (model.gearSummaryCell ? 1 : 0);
    const lastRowStartIdx =
      totalGridCells > 0 ? totalGridCells - (totalGridCells % 2 === 0 ? 2 : 1) : 0;

    return (
      <>
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2 border-b border-white/[0.06]">
          <div className="flex items-center gap-1.5">
            {model.gearHeaderIcon}
            <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
              {model.gearHeaderTitle}
            </span>
            <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
              ({char.gear.length}/{model.gearMaxSlots})
            </span>
          </div>
          {model.gearTotalSummary}
        </div>

        {studioDetailError && char.gear.length === 0 ? (
          <div className="px-5 py-6 text-[12px] text-[var(--text-muted)]">
            {adapter.detailHydration?.emptyGearErrorMessage ??
              "Build details could not be loaded right now."}
          </div>
        ) : model.gearCells.length > 0 ? (
          <div
            className={cn(
              "grid grid-cols-1 sm:grid-cols-2 flex-1",
              isThreeCol && "lg:grid-cols-3"
            )}
          >
            {model.gearCells.map((cell, cellIdx) => {
              const borderClasses = isThreeCol
                ? cn(
                    "border-b border-white/[0.05] sm:odd:border-r lg:odd:border-r-0 lg:[&:not(:nth-child(3n))]:border-r last:border-b-0",
                    cell.slotNumber >= 4 && "lg:border-b-0",
                    cell.slotNumber >= 5 && "sm:border-b-0"
                  )
                : cn(
                    "border-b border-white/[0.05] sm:odd:border-r last:border-b-0",
                    cellIdx >= lastRowStartIdx && "sm:border-b-0"
                  );

              if (cell.empty) {
                return (
                  <div
                    key={cell.key}
                    className={cn("px-4 py-2.5 flex items-center justify-between opacity-50", borderClasses)}
                  >
                    <span className="tabular-nums-ui text-[11px] font-semibold text-[var(--text-subtle)]">
                      {cell.slotPrefix ?? `[${cell.slotNumber}]`}
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)]">Empty slot</span>
                  </div>
                );
              }

              return (
                <div
                  key={cell.key}
                  className={cn("px-4 py-2.5 space-y-1.5", borderClasses)}
                  style={cell.cellStyle}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {cell.slotPrefix && (
                        <span className="tabular-nums-ui shrink-0 text-[10.5px] font-semibold text-[var(--text-subtle)]">
                          {cell.slotPrefix}
                        </span>
                      )}
                      {cell.iconShape === "circle" ? (
                        <div className="h-[26px] w-[26px] shrink-0 overflow-hidden rounded-full bg-white/[0.03] ring-1 ring-white/[0.08]">
                          <SafeIcon src={cell.iconUrl} alt={cell.iconAlt || cell.title} className="h-full w-full rounded-full" />
                        </div>
                      ) : (
                        <SafeIcon
                          src={cell.iconUrl}
                          alt={cell.iconAlt || cell.title}
                          className="h-[26px] w-[26px] shrink-0 rounded bg-white/[0.03] p-0.5"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={cn(
                              "font-medium text-[var(--text-primary)] truncate",
                              isThreeCol ? "text-[11px] leading-tight" : "text-[11.5px]"
                            )}
                            title={cell.titleTooltip ?? cell.title}
                          >
                            {cell.title}
                          </span>
                          {cell.tag && <span className={cell.tag.className}>{cell.tag.label}</span>}
                        </div>
                        {cell.mainStat && (
                          <div
                            className="tabular-nums-ui mt-0.5 flex items-baseline gap-1.5 text-[11px] leading-tight"
                            title={cell.mainStat.title}
                          >
                            <span className="text-[var(--text-muted)] truncate">{cell.mainStat.label}</span>
                            <span className="shrink-0 font-semibold" style={{ color: cell.mainStat.valueColor }}>
                              {cell.mainStat.value}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-0.5 shrink-0">
                      {cell.levelText && (
                        <span className="tabular-nums-ui text-[10px] font-medium text-[var(--text-subtle)]">
                          {cell.levelText}
                        </span>
                      )}
                      {cell.qualityLabel && (
                        <span
                          className="tabular-nums-ui text-[10.5px] font-semibold leading-none"
                          style={{ color: cell.qualityColor }}
                          title={cell.qualityTooltip}
                        >
                          {cell.qualityLabel}
                        </span>
                      )}
                    </div>
                  </div>

                  {cell.substats.length > 0 && (
                    <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 pt-0.5 text-[11px]">
                      {cell.substats.map((sub) => (
                        <div key={sub.key} title={sub.title} className="flex items-baseline justify-between gap-1 min-w-0">
                          <span className={cn("truncate", sub.labelClassName)}>{sub.label}</span>
                          <span className="tabular-nums-ui inline-flex items-baseline gap-1 shrink-0">
                            {sub.upgradeCount !== undefined && sub.upgradeCount > 0 && (
                              <span
                                className={cn("text-[9.5px] leading-none", sub.upgradeClassName)}
                                style={sub.upgradeColor ? { color: sub.upgradeColor } : undefined}
                              >
                                +{sub.upgradeCount}
                              </span>
                            )}
                            <span
                              className={sub.valueClassName}
                              style={sub.valueColor ? { color: sub.valueColor } : undefined}
                            >
                              {sub.value}
                            </span>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            {model.gearSummaryCell}
          </div>
        ) : (
          <div className="px-5 py-6 text-[12px] text-[var(--text-muted)]">
            {isHydrating
              ? adapter.detailHydration?.emptyGearLoadingMessage ?? model.emptyGearMessage
              : model.emptyGearMessage}
          </div>
        )}

        {/* Whisper-quiet borderless Rank rail (Constellations / Eidolons / Mindscape Cinema) */}
        {(char.ranks.length > 0 || adapter.showRankFallbackSlots) && (
          <div className="flex flex-wrap items-center justify-between gap-x-3.5 gap-y-1 border-t border-white/[0.06] px-5 py-2 text-[10.5px]">
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 min-w-0">
              <span className="text-[var(--text-subtle)] font-medium shrink-0">
                {adapter.rankSectionTitle}
              </span>
              {char.ranks.length > 0
                ? char.ranks.map((rn) => (
                    <span
                      key={rn.pos}
                      title={
                        rn.desc
                          ? `${adapter.rankPrefix}${rn.pos} · ${rn.name}\n\n${rn.desc}`
                          : `${adapter.rankPrefix}${rn.pos} · ${rn.name}`
                      }
                      className={cn(
                        "inline-flex items-baseline gap-1 min-w-0 max-w-[160px]",
                        rn.unlocked ? "text-[var(--text-secondary)]" : "text-[var(--text-subtle)]"
                      )}
                    >
                      <span
                        className="tabular-nums-ui font-semibold shrink-0"
                        style={rn.unlocked ? { color: palette.cssVar } : undefined}
                      >
                        {adapter.rankPrefix}
                        {rn.pos}
                      </span>
                      <span className="truncate">{rn.name}</span>
                    </span>
                  ))
                : [1, 2, 3, 4, 5, 6].map((pos) => {
                    const unlocked = pos <= char.rank;
                    return (
                      <span
                        key={pos}
                        className={cn("tabular-nums-ui font-semibold", !unlocked && "text-[var(--text-subtle)]")}
                        style={unlocked ? { color: palette.cssVar } : undefined}
                      >
                        {adapter.rankPrefix}
                        {pos}
                      </span>
                    );
                  })}
            </div>
            {adapter.showRankFallbackSlots && (
              <span
                className="tabular-nums-ui font-semibold shrink-0"
                style={{ color: char.rank > 0 ? palette.cssVar : "var(--text-subtle)" }}
              >
                {adapter.rankPrefix}
                {char.rank}/6
              </span>
            )}
          </div>
        )}
      </>
    );
  };

  const renderCharacterBuildStudio = () => {
    if (!studioChar || !studioPalette || !studioModel) return null;

    const isWideTop = adapter.studioLayout === "wide-top";
    const isHydrating = loadingDetailId === studioChar.id;
    const extraMeta = adapter.getStudioHeaderExtraMeta?.(studioChar);
    const hasWeapon = Boolean(studioChar.weapon);
    const hasSetBonuses = studioModel.setBonuses.length > 0;
    const hasSkills = studioModel.hasStudioSkills;
    const bandBLeftCol = adapter.studioBandBSplit === "6-6" ? "sm:col-span-6" : "sm:col-span-7";
    const bandBRightCol = adapter.studioBandBSplit === "6-6" ? "sm:col-span-6" : "sm:col-span-5";

    const hydrationBanners = adapter.detailHydration && (
      <>
        {isHydrating && (
          <div
            className={cn(
              "relative z-10 flex items-center gap-2 px-5 py-2 text-[11.5px] text-[var(--text-muted)]",
              adapter.detailHydration.loadingBannerBgClass
            )}
          >
            <PixelLoader variant="verifying" size={13} />
            <span>{adapter.detailHydration.loadingMessage}</span>
          </div>
        )}
        {studioDetailError && !isHydrating && (
          <div
            className={cn(
              "relative z-10 flex items-center justify-between gap-3 px-5 py-2 text-[11.5px] text-[var(--text-muted)]",
              adapter.detailHydration.loadingBannerBgClass
            )}
          >
            <span className="truncate">{studioDetailError}</span>
            <button
              type="button"
              onClick={() => void loadCharacterDetail(studioChar.id)}
              className="btn-press inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <RefreshCw aria-hidden="true" className="h-3 w-3" />
              <span>Retry</span>
            </button>
          </div>
        )}
      </>
    );

    const bandACombatProfile = (studioModel.primaryStats.length > 0 ||
      studioModel.secondaryStats.length > 0) && (
      <div className="relative z-10 px-5 py-3.5 space-y-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-[11px] font-medium text-[var(--text-subtle)]">Combat profile</span>
          {studioModel.studioInsight}
        </div>

        {studioModel.primaryStats.length > 0 && (
          <HoyoKpiStatGrid stats={studioModel.primaryStats} variant="studio" />
        )}

        {studioModel.secondaryStats.length > 0 && (
          <div
            className={cn(
              "flex flex-wrap items-center gap-y-1 border-t border-white/[0.05] pt-2",
              isWideTop ? "gap-x-3.5 text-[11px]" : "gap-x-5 text-[11.5px]"
            )}
          >
            {studioModel.secondaryStats.map((item) => (
              <span key={item.key} title={item.title} className="inline-flex items-baseline gap-1.5">
                <span className="text-[var(--text-subtle)]">{item.label}</span>
                <span
                  className="tabular-nums-ui font-medium text-[var(--text-primary)]"
                  style={item.valueColor ? { color: item.valueColor } : undefined}
                >
                  {formatStatDisplay(item.value)}
                </span>
                {item.badge && (
                  <span className="tabular-nums-ui text-[10px] font-semibold text-[var(--tone-success)]">
                    {item.badge.label}
                  </span>
                )}
              </span>
            ))}
          </div>
        )}
      </div>
    );

    const bandBLoadoutAndSkills = (hasWeapon || hasSetBonuses || hasSkills) && (
      <div className="relative z-10 grid grid-cols-1 sm:grid-cols-12 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.06]">
        {(hasWeapon || hasSetBonuses) && (
          <div className={cn("px-5 py-3 min-w-0 flex items-center", hasSkills ? bandBLeftCol : "sm:col-span-12")}>
            <HoyoWeaponAndSetsBlock
              weapon={studioChar.weapon}
              setBonuses={studioModel.setBonuses}
              weaponIconClassName={adapter.weaponIconClassName}
              weaponRefinementPrefix={adapter.weaponRefinementPrefix}
              weaponLevelColor={adapter.weaponLevelColor}
              showWeaponRarity={adapter.showWeaponRarity}
              shortenWeaponStat={studioModel.showWeaponStats ? adapter.shortenWeaponStat : undefined}
              variant="studio"
              compactSpacing={adapter.gameKey === "gi"}
            />
          </div>
        )}
        {hasSkills && (
          <div
            className={cn(
              "px-5 py-3 flex flex-col justify-center min-w-0",
              isWideTop ? "gap-2" : "gap-1",
              hasWeapon || hasSetBonuses ? bandBRightCol : "sm:col-span-12"
            )}
          >
            {studioModel.renderStudioSkills()}
          </div>
        )}
      </div>
    );

    const artPlate = (
      <div
        className={cn(
          "relative overflow-hidden bg-[var(--bg-notes-card)] transition-[background] duration-300",
          isWideTop ? "min-h-[235px] lg:min-h-[256px] lg:col-span-5" : "min-h-[340px] lg:min-h-[520px] lg:col-span-4"
        )}
        style={{
          background: `radial-gradient(circle at 46% ${isWideTop ? "32%" : "26%"}, color-mix(in srgb, ${studioPalette.bright} 22%, transparent), var(--bg-notes-card) 76%)`,
        }}
      >
        <HoyoDirectionalPortrait
          char={studioChar}
          direction={studioDir}
          focalPosition={adapter.getPortraitFocal(studioChar.id)}
          accentColor={studioPalette.bright}
          enableAnimations={enableAnimations}
          enterScale={isWideTop ? 1.03 : 1.035}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 hidden lg:block"
          style={{
            background: isWideTop
              ? "linear-gradient(to right, transparent 48%, color-mix(in srgb, var(--bg-notes-card) 62%, transparent) 78%, var(--bg-notes-card) 99%)"
              : "linear-gradient(to right, transparent 62%, color-mix(in srgb, var(--bg-notes-card) 68%, transparent) 85%, var(--bg-notes-card) 100%)",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-28"
          style={{
            background: isWideTop
              ? "linear-gradient(to top, var(--bg-notes-card) 0%, color-mix(in srgb, var(--bg-notes-card) 86%, transparent) 50%, transparent 100%)"
              : "linear-gradient(to top, var(--bg-notes-card) 0%, color-mix(in srgb, var(--bg-notes-card) 72%, transparent) 38%, transparent 100%)",
          }}
        />
        {adapter.getStudioPosterWatermark?.(studioChar, studioPalette)}
      </div>
    );

    const studioDitherOverlay = (
      <ProfileDitherOverlay
        className="right-0 top-0 h-28 w-52 max-w-[45%] opacity-[0.22]"
        style={{
          maskImage: CORNER_DITHER_TR_MASK,
          WebkitMaskImage: CORNER_DITHER_TR_MASK,
          backgroundPosition: hashProfileDitherOffset(`${adapter.studioDitherPrefix}:${studioChar.id}`),
        }}
      />
    );

    return (
      <section aria-label={`${studioChar.name} build studio`} className="pt-1">
        {/* Top Studio Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/[0.07]">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 min-w-0">
            <button
              type="button"
              onClick={closeStudio}
              className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md px-2 -ml-2 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:bg-white/[0.05] hover:text-[var(--text-primary)]"
            >
              <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{returnTab === adapter.rosterTabId ? adapter.backToRosterLabel : "Back to Summary"}</span>
            </button>

            <span aria-hidden="true" className="h-4 w-px shrink-0 bg-white/[0.09]" />

            <h2 className="font-display text-[20px] font-semibold tracking-[-0.02em] leading-none text-[var(--text-primary)] truncate">
              {studioChar.name}
            </h2>

            <div className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1">
                {adapter.renderElementIcon(studioChar, "h-3.5 w-3.5 shrink-0", { color: studioPalette.cssVar })}
                <span style={{ color: studioPalette.cssVar }}>
                  {adapter.getElementLabel(studioChar) || studioPalette.label}
                </span>
              </span>
              {studioChar.role && (
                <>
                  <MetaDot />
                  <span>{studioChar.role}</span>
                </>
              )}
              {extraMeta?.beforeLevel}
              <MetaDot />
              <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                Lv. {studioChar.level}
              </span>
              <MetaDot />
              <ProgressionPips
                count={studioChar.rank}
                max={6}
                shape={adapter.rankPipShape}
                color={studioPalette.cssVar}
                label={`${adapter.rankPrefix}${studioChar.rank}`}
                compact
              />
              {extraMeta?.afterRank}
            </div>
          </div>

          <InspectorPagerControls
            index={studioNavIndex >= 0 ? studioNavIndex : 0}
            total={studioNavIndex >= 0 ? studioNavList.length : 1}
            onPrev={handlePrevStudioChar}
            onNext={handleNextStudioChar}
            buildSummaryText={studioModel.buildSummary}
          />
        </div>

        {/* Poster Canvas */}
        {isWideTop ? (
          <div className="mt-4 surface-card-lifted rounded-2xl overflow-hidden divide-y divide-white/[0.06]">
            <div className="grid grid-cols-1 lg:grid-cols-12">
              {artPlate}
              <motion.div
                key={`${adapter.gameKey}-studio-sheet-${studioChar.id}`}
                initial={enableAnimations ? { opacity: 0, x: studioDir * 14 } : false}
                animate={{ opacity: 1, x: 0 }}
                transition={enableAnimations ? { duration: 0.22, ease: gentleEase } : instantTransition}
                className={cn(
                  "lg:col-span-7 relative z-10 flex flex-col justify-between divide-y divide-white/[0.06] overflow-hidden",
                  showDitherTextures && "surface-dot-grid"
                )}
              >
                {studioDitherOverlay}
                {hydrationBanners}
                {bandACombatProfile}
                {bandBLoadoutAndSkills}
              </motion.div>
            </div>
            <motion.div
              key={`${adapter.gameKey}-studio-gear-${studioChar.id}`}
              initial={enableAnimations ? { opacity: 0, y: 6 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={enableAnimations ? { duration: 0.2, ease: gentleEase } : instantTransition}
              className={cn("relative z-10 flex flex-col bg-black/15", showDitherTextures && "surface-dot-grid")}
            >
              {renderGearBoard(studioChar, studioPalette, studioModel)}
            </motion.div>
          </div>
        ) : (
          <div className="mt-4 surface-card-lifted rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[520px]">
            {artPlate}
            <motion.div
              key={`${adapter.gameKey}-studio-sheet-${studioChar.id}`}
              initial={enableAnimations ? { opacity: 0, x: studioDir * 14 } : false}
              animate={{ opacity: 1, x: 0 }}
              transition={enableAnimations ? { duration: 0.22, ease: gentleEase } : instantTransition}
              className={cn(
                "lg:col-span-8 relative z-10 flex flex-col divide-y divide-white/[0.06] overflow-hidden",
                showDitherTextures && "surface-dot-grid"
              )}
            >
              {studioDitherOverlay}
              {hydrationBanners}
              {bandACombatProfile}
              {bandBLoadoutAndSkills}
              <div className="relative z-10 flex-1 flex flex-col bg-black/15">
                {renderGearBoard(studioChar, studioPalette, studioModel)}
              </div>
            </motion.div>
          </div>
        )}
      </section>
    );
  };

  /* ===========================
     MAIN RENDER
  =========================== */

  return (
    <div className="mt-2 space-y-4">
      {/* 1. Compact Single-Row Framed Namecard Header */}
      <header className="surface-card-lifted relative overflow-hidden rounded-2xl border-white/[0.07] px-5 py-3.5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(380px 140px at 14% 50%, color-mix(in srgb, ${adapter.accentColor} ${adapter.headerTintPct ?? 11}%, transparent), transparent 74%)`,
          }}
        />
        <ProfileDitherOverlay
          className="inset-y-0 left-0 w-44 opacity-[0.22]"
          style={{
            maskImage: "linear-gradient(to right, black 0%, rgba(0,0,0,0.45) 48%, transparent 100%)",
            WebkitMaskImage: "linear-gradient(to right, black 0%, rgba(0,0,0,0.45) 48%, transparent 100%)",
            backgroundPosition: hashProfileDitherOffset(
              `${adapter.headerDitherPrefix}:${profile.player.uid || profile.player.nickname}`
            ),
          }}
        />

        {showHeaderBanner && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-y-px -right-px w-[68%] overflow-hidden"
            style={{
              maskImage:
                "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.16) 16%, rgba(0,0,0,0.65) 44%, rgba(0,0,0,0.92) 76%, black 100%)",
              WebkitMaskImage:
                "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.16) 16%, rgba(0,0,0,0.65) 44%, rgba(0,0,0,0.92) 76%, black 100%)",
            }}
          >
            <img
              src={profile.player.banner_url}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setFailedBannerUrl(profile.player.banner_url)}
              className="h-full w-full object-cover object-center opacity-[0.48]"
            />
            <div
              className="absolute inset-0"
              style={{
                background:
                  "linear-gradient(to left, rgba(16,15,20,0.84) 0%, rgba(16,15,20,0.64) 44%, rgba(16,15,20,0.30) 74%, rgba(16,15,20,0.08) 100%)",
              }}
            />
          </div>
        )}

        <div
          className={cn(
            "relative z-10 flex flex-wrap items-center justify-between",
            adapter.compactHeaderMetrics ? "gap-x-5 gap-y-2.5" : "gap-x-6 gap-y-3"
          )}
        >
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <PortraitFrame
              src={profile.player.avatar_url}
              alt={profile.player.nickname}
              fallbackText={profile.player.nickname}
              variant="avatar"
              shape="circle"
              isCroppedFace
              accentColor={adapter.accentColor}
              className="h-[52px] w-[52px] shrink-0 rounded-full border-0 ring-1 ring-white/[0.12]"
            />

            <div className="min-w-0 flex-1 [text-shadow:0_1px_8px_rgba(12,11,14,0.92)]">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <h1 className="font-display text-[24px] font-semibold tracking-[-0.02em] leading-tight text-[var(--text-primary)] truncate">
                  {profile.player.nickname}
                </h1>
              </div>

              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-[var(--text-muted)]">
                <span className="tabular-nums-ui font-medium" style={{ color: adapter.accentColor }}>
                  {adapter.levelBadge(profile.player)}
                </span>
                {secondaryLevel && (
                  <>
                    <MetaDot />
                    <span className="tabular-nums-ui text-[var(--text-secondary)]">{secondaryLevel}</span>
                  </>
                )}
                {serverLabel && (
                  <>
                    <MetaDot />
                    <span>{serverLabel}</span>
                  </>
                )}
                {profile.player.uid && (
                  <>
                    <MetaDot />
                    <MaskedUid uid={profile.player.uid} prefix="UID" copyLabel={adapter.uidCopyLabel} />
                    <MetaDot />
                    <button
                      type="button"
                      onClick={() => openProfileExternal(adapter.enkaUrl(profile.player.uid))}
                      className="btn-press inline-flex items-center gap-0.5 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
                    >
                      <span>Enka.Network</span>
                      <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
                    </button>
                  </>
                )}
              </div>

              {profile.player.signature?.trim() && (
                <p className="mt-1 max-w-2xl truncate text-[12px] italic text-[var(--text-muted)]/90">
                  “{profile.player.signature.trim()}”
                </p>
              )}
            </div>
          </div>

          {headerMetrics.length > 0 && (
            <div className="flex items-center divide-x divide-white/[0.1] shrink-0 [text-shadow:0_1px_8px_rgba(12,11,14,0.9)]">
              {headerMetrics.map((m) => (
                <div
                  key={m.label}
                  className={cn("first:pl-0 last:pr-0 text-left", adapter.compactHeaderMetrics ? "px-2.5" : "px-3")}
                >
                  <div className="text-[10.5px] font-medium leading-none text-[var(--text-primary)]/80 whitespace-nowrap">
                    {m.label}
                  </div>
                  <div
                    className={cn(
                      "mt-1 font-display tabular-nums-ui font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)] whitespace-nowrap",
                      adapter.compactHeaderMetrics ? "text-[16.5px]" : "text-[17px]"
                    )}
                  >
                    <DossierMetricValue value={m.value} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </header>

      {/* Full-Bleed Character Build Studio OR Tabbed Profile Body */}
      <AnimatePresence mode="wait" initial={false}>
        {studioChar ? (
          <motion.div
            key={`${adapter.gameKey}-build-studio`}
            initial={enableAnimations ? { opacity: 0, y: 10, scale: 0.99 } : false}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={enableAnimations ? { opacity: 0, y: -6, scale: 0.992 } : undefined}
            transition={enableAnimations ? { duration: 0.22, ease: gentleEase } : instantTransition}
          >
            {renderCharacterBuildStudio()}
          </motion.div>
        ) : (
          <motion.div
            key={`${adapter.gameKey}-tabbed-body`}
            initial={enableAnimations ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={enableAnimations ? { opacity: 0, y: -6 } : undefined}
            transition={enableAnimations ? { duration: 0.18, ease: gentleEase } : instantTransition}
            className="space-y-4"
          >
            {tabOptions.length > 1 && (
              <ProfileTabs
                accentColor={adapter.accentColor}
                value={effectiveTab}
                options={tabOptions}
                onChange={(next) => {
                  setActiveTab(next);
                  setExpandedCycleId(null);
                }}
              />
            )}

            <ProfileTabPanel tabKey={effectiveTab} direction={tabDir} className="space-y-4">
              {/* SUMMARY TAB */}
              {effectiveTab === adapter.overviewTabId && (
                <div className="space-y-5">
                  {/* BAND 1 — Live Showcase Spotlight + Selector */}
                  {spotlightChar && spotlightPalette && spotlightModel ? (
                    <div>
                      <section
                        aria-label={adapter.spotlightAriaLabel}
                        className="surface-card relative rounded-2xl overflow-hidden transition-[background-image] duration-300"
                        style={{
                          backgroundImage: `radial-gradient(560px 360px at 18% 30%, color-mix(in srgb, ${spotlightPalette.bright} 16%, transparent), transparent 74%)`,
                        }}
                      >
                        <div className={cn("grid grid-cols-1 md:grid-cols-12", adapter.spotlightMinHeightClass ?? "min-h-[310px]")}>
                          {/* Left Art Plate */}
                          <div
                            className="relative min-h-[250px] md:min-h-[316px] md:col-span-4 overflow-hidden"
                            style={{
                              maskImage: "linear-gradient(to right, black 56%, transparent 100%)",
                              WebkitMaskImage: "linear-gradient(to right, black 56%, transparent 100%)",
                            }}
                          >
                            <HoyoDirectionalPortrait
                              char={spotlightChar}
                              direction={spotlightDir}
                              focalPosition={adapter.getPortraitFocal(spotlightChar.id)}
                              accentColor={spotlightPalette.bright}
                              enableAnimations={enableAnimations}
                            />
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-20 md:h-16"
                              style={{
                                background:
                                  "linear-gradient(to top, var(--bg-surface) 0%, color-mix(in srgb, var(--bg-surface) 58%, transparent) 44%, transparent 100%)",
                              }}
                            />
                          </div>

                          {/* Right Spotlight Build Sheet */}
                          <motion.div
                            key={`${adapter.gameKey}-spotlight-sheet-${spotlightChar.id}`}
                            initial={enableAnimations ? { opacity: 0, x: spotlightDir * 14 } : false}
                            animate={{ opacity: 1, x: 0 }}
                            transition={enableAnimations ? { duration: 0.21, ease: gentleEase } : instantTransition}
                            className={cn(
                              "md:col-span-8 relative z-20 px-6 py-5 flex flex-col justify-between gap-4 overflow-hidden",
                              showDitherTextures && "surface-dot-grid"
                            )}
                          >
                            <ProfileDitherOverlay
                              className="right-0 top-0 h-32 w-56 max-w-[52%] opacity-[0.24]"
                              style={{
                                maskImage: CORNER_DITHER_TR_MASK,
                                WebkitMaskImage: CORNER_DITHER_TR_MASK,
                                backgroundPosition: hashProfileDitherOffset(
                                  `${adapter.spotlightDitherPrefix}:${spotlightChar.id}`
                                ),
                              }}
                            />

                            <div className="relative z-10 space-y-1.5">
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] leading-tight text-[var(--text-primary)] truncate">
                                  {spotlightChar.name}
                                </h2>
                                {adapter.getSpotlightHeaderBadge?.(spotlightChar)}
                              </div>

                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[var(--text-muted)]">
                                <span className="inline-flex items-center gap-1">
                                  {adapter.renderElementIcon(spotlightChar, "h-3.5 w-3.5 shrink-0", {
                                    color: spotlightPalette.cssVar,
                                  })}
                                  <span className="font-medium" style={{ color: spotlightPalette.cssVar }}>
                                    {adapter.getElementLabel(spotlightChar) || spotlightPalette.label}
                                  </span>
                                </span>
                                {spotlightChar.role && (
                                  <>
                                    <MetaDot />
                                    <span className={adapter.getSpotlightRoleClassName?.()}>
                                      {spotlightChar.role}
                                    </span>
                                  </>
                                )}
                                {adapter.getSpotlightBeforeLevelMeta?.(spotlightChar)}
                                <MetaDot />
                                <span className="tabular-nums-ui font-medium text-[var(--text-secondary)]">
                                  Lv. {spotlightChar.level}
                                </span>
                                <MetaDot />
                                <ProgressionPips
                                  count={spotlightChar.rank}
                                  max={6}
                                  shape={adapter.rankPipShape}
                                  color={spotlightPalette.cssVar}
                                  label={`${adapter.rankPrefix}${spotlightChar.rank}`}
                                  compact
                                />
                              </div>
                            </div>

                            {spotlightModel.primaryStats.length > 0 ? (
                              <div className="relative z-10 space-y-2">
                                {spotlightModel.spotlightInsight}
                                <HoyoKpiStatGrid stats={spotlightModel.primaryStats} variant="spotlight" />
                              </div>
                            ) : loadingDetailId === spotlightChar.id &&
                              adapter.detailHydration?.spotlightLoadingMessage ? (
                              <div className="relative z-10 flex items-center gap-2 py-2 text-[12px] text-[var(--text-muted)]">
                                <PixelLoader variant="verifying" size={13} />
                                <span>{adapter.detailHydration.spotlightLoadingMessage}</span>
                              </div>
                            ) : null}

                            {(spotlightChar.weapon ||
                              spotlightModel.setBonuses.length > 0 ||
                              spotlightModel.hasSpotlightSkills) && (
                              <div className="relative z-10 border-t border-white/[0.06] pt-3 space-y-2">
                                {(spotlightChar.weapon || spotlightModel.setBonuses.length > 0) && (
                                  <HoyoWeaponAndSetsBlock
                                    weapon={spotlightChar.weapon}
                                    setBonuses={spotlightModel.setBonuses}
                                    weaponIconClassName={adapter.spotlightWeaponIconClassName}
                                    weaponRefinementPrefix={adapter.weaponRefinementPrefix}
                                    weaponLevelColor={adapter.weaponLevelColor}
                                    showWeaponRarity={adapter.showWeaponRarity}
                                    variant="spotlight"
                                  />
                                )}
                                {spotlightModel.hasSpotlightSkills && spotlightModel.renderSpotlightSkills()}
                              </div>
                            )}

                            <div className="relative z-10 border-t border-white/[0.06] pt-3 flex flex-wrap items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => openStudio(spotlightChar.id, adapter.overviewTabId)}
                                className="btn-tactile btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)]"
                              >
                                <span>Inspect full build</span>
                                <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
                              </button>

                              {spotlightBuildSummary && (
                                <button
                                  type="button"
                                  onClick={handleCopySpotlightBuild}
                                  title="Copy concise build summary to clipboard"
                                  className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:bg-white/[0.05] hover:text-[var(--text-primary)]"
                                >
                                  {spotlightCopied ? (
                                    <Check aria-hidden="true" className="h-3.5 w-3.5 text-[var(--tone-success)]" />
                                  ) : (
                                    <Copy aria-hidden="true" className="h-3.5 w-3.5" />
                                  )}
                                  <span>{spotlightCopied ? "Copied" : "Copy build"}</span>
                                </button>
                              )}
                            </div>
                          </motion.div>
                        </div>
                      </section>

                      {showcaseChars.length > 1 && (
                        <div
                          role="listbox"
                          aria-label={adapter.selectorAriaLabel}
                          className={cn(
                            "mt-3 grid grid-cols-2 gap-2.5",
                            adapter.balanceSixShowcaseGrid && showcaseChars.length === 6
                              ? "sm:grid-cols-3"
                              : "sm:grid-cols-4"
                          )}
                        >
                          {showcaseChars.map((ch) => {
                            const pal = adapter.getPalette(ch);
                            const isActive = ch.id === spotlightChar.id;
                            const meta = adapter.getSelectorMeta(ch, pal);

                            return (
                              <motion.button
                                key={ch.id}
                                type="button"
                                role="option"
                                aria-selected={isActive}
                                whileHover={enableAnimations ? { y: -1.5 } : undefined}
                                whileTap={enableAnimations ? { scale: 0.985 } : undefined}
                                transition={snappySpring}
                                title={meta.title}
                                onClick={() => selectSpotlight(ch.id)}
                                style={
                                  isActive
                                    ? { backgroundColor: `color-mix(in srgb, ${pal.cssVar} 11%, var(--bg-elevated))` }
                                    : undefined
                                }
                                className={cn(
                                  "group relative flex items-center gap-3 rounded-xl border px-3 py-2 text-left transition-[background-color,border-color,color] duration-200",
                                  isActive
                                    ? "z-20 border-transparent text-[var(--text-primary)]"
                                    : "z-0 border-white/[0.06] bg-[var(--bg-surface)]/80 text-[var(--text-secondary)] hover:border-white/[0.14] hover:bg-[var(--bg-elevated)]"
                                )}
                              >
                                {isActive && (
                                  <motion.span
                                    layoutId={`${adapter.gameKey}-spotlight-active-frame`}
                                    aria-hidden="true"
                                    transition={enableAnimations ? pillSpring : instantTransition}
                                    style={{
                                      backgroundColor: "transparent",
                                      boxShadow: `inset 0 0 0 1.5px color-mix(in srgb, ${pal.cssVar} 76%, transparent), 0 0 16px -4px color-mix(in srgb, ${pal.cssVar} 34%, transparent)`,
                                    }}
                                    className="pointer-events-none absolute inset-0 z-20 rounded-xl"
                                  />
                                )}
                                <div className="relative z-10 h-10 w-10 shrink-0 overflow-hidden rounded-lg">
                                  <PortraitFrame
                                    src={ch.icon_url || ch.portrait_url}
                                    fallbackSrc={ch.portrait_url}
                                    alt={ch.name}
                                    variant="avatar"
                                    isCroppedFace
                                    accentColor={pal.cssVar}
                                    className="h-full w-full rounded-lg border-0 transition-transform duration-200 group-hover:scale-[1.05]"
                                  />
                                </div>
                                <div className="relative z-10 min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-1.5">
                                    <span className="truncate text-[12.5px] font-medium leading-tight text-[var(--text-primary)]">
                                      {meta.displayName}
                                    </span>
                                    {meta.rightTag}
                                  </div>
                                  <div className="mt-1 flex items-baseline gap-1.5 tabular-nums-ui whitespace-nowrap text-[11px] leading-none">
                                    <span className="font-semibold" style={{ color: pal.cssVar }}>
                                      {adapter.rankPrefix}
                                      {ch.rank}
                                    </span>
                                    <span aria-hidden="true" className="text-[var(--text-subtle)]/50">·</span>
                                    <span className="font-medium" style={{ color: meta.metricColor }}>
                                      {meta.metricText}
                                    </span>
                                  </div>
                                </div>
                              </motion.button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="surface-card rounded-2xl p-6 text-[12.5px] text-[var(--text-muted)]">
                      {adapter.spotlightEmptyLabel}
                    </div>
                  )}

                  {/* BAND 2 — Full-Width Endgame Cycles */}
                  {(endgameItems.length > 0 || hasPreviousEndgame) && (
                    <section className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-baseline gap-2">
                          <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                            Endgame cycles
                          </h3>
                          {endgameItems.length > 0 && (
                            <span
                              className={cn(
                                "tabular-nums-ui text-[11.5px] font-medium",
                                clearedEndgameCount === endgameItems.length
                                  ? "text-[var(--tone-success)]"
                                  : "text-[var(--text-subtle)]"
                              )}
                            >
                              {clearedEndgameCount}/{endgameItems.length} cleared
                            </span>
                          )}
                        </div>

                        {hasPreviousEndgame && (
                          <SegmentedControl
                            size="sm"
                            value={cyclePeriod}
                            options={[
                              { id: "current", label: "Current" },
                              { id: "previous", label: "Previous" },
                            ]}
                            onChange={(next) => {
                              setCyclePeriod(next);
                              setExpandedCycleId(null);
                            }}
                          />
                        )}
                      </div>

                      {endgameItems.length > 0 ? (
                        <div
                          className={cn(
                            "surface-card relative rounded-2xl overflow-hidden grid divide-y md:divide-y-0 md:divide-x divide-white/[0.06]",
                            showDitherTextures && "surface-dot-grid",
                            endgameItems.length === 1
                              ? "grid-cols-1"
                              : endgameItems.length === 2
                              ? "grid-cols-1 sm:grid-cols-2"
                              : endgameItems.length === 3
                              ? "grid-cols-1 md:grid-cols-3"
                              : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
                          )}
                        >
                          {endgameItems.map((item) => {
                            const timer = formatCompactEndgameTimer(item.endTime, item.isPrevious);
                            const expanded = expandedCycleId === item.id;
                            const pct =
                              item.maxProgress > 0
                                ? Math.min(100, Math.round((item.progress / item.maxProgress) * 100))
                                : 0;
                            const barColor = item.cleared ? "var(--tone-success)" : item.accentColor;

                            const cellBody = (
                              <>
                                <ProfileDitherOverlay
                                  className={cn(
                                    "right-0 bottom-0 h-20 w-36 max-w-[60%]",
                                    item.progress === 0 ? "opacity-[0.26]" : "opacity-[0.16]"
                                  )}
                                  style={{
                                    maskImage: CORNER_DITHER_BR_MASK,
                                    WebkitMaskImage: CORNER_DITHER_BR_MASK,
                                    backgroundPosition: hashProfileDitherOffset(
                                      `${adapter.endgameDitherPrefix}:${item.id}:${item.name}`
                                    ),
                                  }}
                                />
                                <div className="relative z-10 flex items-center justify-between gap-2 min-w-0">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: barColor }} />
                                    <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">{item.name}</span>
                                  </div>
                                  <span
                                    className={cn(
                                      "tabular-nums-ui shrink-0 text-[11px] font-medium",
                                      timer.tone === "crimson"
                                        ? "text-[var(--tone-error)]"
                                        : timer.tone === "amber"
                                        ? "text-[var(--tone-warning)]"
                                        : "text-[var(--text-subtle)]"
                                    )}
                                  >
                                    {timer.label}
                                  </span>
                                </div>

                                <div className="relative z-10 mt-2.5 flex items-baseline justify-between gap-2">
                                  <div
                                    className="font-display tabular-nums-ui text-[22px] font-semibold leading-none tracking-[-0.02em]"
                                    style={{ color: barColor }}
                                  >
                                    <DossierMetricValue value={item.progressLabel} mutedDenominator />
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {item.secondaryMetric && (
                                      <span className="tabular-nums-ui text-[11px] text-[var(--text-subtle)]">
                                        {item.secondaryMetric}
                                      </span>
                                    )}
                                    {item.hasDetails && (
                                      <ChevronDown
                                        aria-hidden="true"
                                        className={cn(
                                          "h-3.5 w-3.5 text-[var(--text-subtle)] transition-transform duration-200",
                                          expanded && "rotate-180 text-[var(--text-primary)]"
                                        )}
                                      />
                                    )}
                                  </div>
                                </div>

                                {item.maxProgress > 0 && (
                                  <div className="relative z-10 mt-3 h-[3px] w-full overflow-hidden rounded-full bg-white/[0.06]">
                                    <div
                                      className="h-full rounded-full transition-[width] duration-300 ease-[var(--ease-out)]"
                                      style={{ width: `${pct}%`, backgroundColor: barColor }}
                                    />
                                  </div>
                                )}
                              </>
                            );

                            if (item.hasDetails) {
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  aria-expanded={expanded}
                                  onClick={() => setExpandedCycleId((cur) => (cur === item.id ? null : item.id))}
                                  style={expanded ? { backgroundColor: `color-mix(in srgb, ${barColor} 7%, transparent)` } : undefined}
                                  className="relative overflow-hidden flex flex-col justify-between p-4 text-left transition-colors hover:bg-white/[0.025]"
                                >
                                  {cellBody}
                                </button>
                              );
                            }
                            return (
                              <div key={item.id} className="relative overflow-hidden flex flex-col justify-between p-4">
                                {cellBody}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="surface-card rounded-2xl px-4 py-4 text-[12px] text-[var(--text-muted)]">
                          No previous cycle clears recorded.
                        </div>
                      )}

                      <EndgameClearDrawer
                        open={Boolean(activeCycle)}
                        title={activeCycle ? adapter.getEndgameDrawerTitle(activeCycle) : ""}
                        accentColor={activeCycle ? adapter.getEndgameDrawerAccent(activeCycle) : adapter.accentColor}
                        onClose={() => setExpandedCycleId(null)}
                      >
                        {activeCycle && adapter.renderEndgameDrawerContent(activeCycle)}
                      </EndgameClearDrawer>
                    </section>
                  )}

                  {/* BAND 3 — Monthly Income Ledger + Investment & Secondary-Tab Micro-Strip */}
                  {(hasLedger || investmentSection) && (
                    <div
                      className={cn(
                        "grid gap-4",
                        hasLedger && investmentSection ? "grid-cols-1 lg:grid-cols-12" : "grid-cols-1"
                      )}
                    >
                      {hasLedger && profile.ledger && (
                        <DotMatrixIncomeLedger
                          ledger={profile.ledger}
                          accentColor={adapter.accentColor}
                          className={investmentSection ? "lg:col-span-7" : ""}
                        />
                      )}

                      {investmentSection && (
                        <section
                          aria-label={investmentSection.ariaLabel}
                          className={cn(
                            "surface-card relative rounded-2xl overflow-hidden flex flex-col justify-between",
                            showDitherTextures && "surface-dot-grid",
                            hasLedger ? "lg:col-span-5" : ""
                          )}
                        >
                          <ProfileDitherOverlay
                            className="right-0 top-0 h-20 w-44 max-w-[45%] opacity-[0.22]"
                            style={{
                              maskImage: CORNER_DITHER_TR_MASK,
                              WebkitMaskImage: CORNER_DITHER_TR_MASK,
                              backgroundPosition: hashProfileDitherOffset(investmentSection.ditherKey),
                            }}
                          />
                          <div
                            className={cn(
                              "relative z-10 grid divide-white/[0.06] flex-1",
                              hasLedger
                                ? "grid-cols-2 divide-x divide-y"
                                : investmentSection.secondaryLink
                                ? "grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x"
                                : "grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x"
                            )}
                          >
                            {investmentSection.cells.map((cell) => (
                              <div key={cell.key} title={cell.title} className="px-4 py-3.5">
                                <div className="text-[11px] text-[var(--text-subtle)]">{cell.label}</div>
                                <div
                                  className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold text-[var(--text-primary)]"
                                  style={cell.valueColor ? { color: cell.valueColor } : undefined}
                                >
                                  {cell.value}
                                </div>
                              </div>
                            ))}

                            {!hasLedger &&
                              investmentSection.secondaryLink &&
                              (investmentSection.secondaryLink.onClick ? (
                                <button
                                  type="button"
                                  onClick={investmentSection.secondaryLink.onClick}
                                  className="btn-press flex flex-col justify-center px-4 py-3.5 text-left transition-colors hover:bg-white/[0.03]"
                                >
                                  <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-subtle)]">
                                    <span className="truncate">
                                      {investmentSection.secondaryLink.compactLabel ?? investmentSection.secondaryLink.label}
                                    </span>
                                    <ArrowUpRight aria-hidden="true" className="h-3 w-3 shrink-0" />
                                  </div>
                                  <div
                                    className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold truncate"
                                    style={{ color: investmentSection.secondaryLink.valueColor ?? adapter.accentColor }}
                                  >
                                    {investmentSection.secondaryLink.compactValue ?? investmentSection.secondaryLink.value}
                                  </div>
                                </button>
                              ) : (
                                <div className="px-4 py-3.5">
                                  <div className="text-[11px] text-[var(--text-subtle)]">
                                    {investmentSection.secondaryLink.compactLabel ?? investmentSection.secondaryLink.label}
                                  </div>
                                  <div className="mt-1 font-display tabular-nums-ui text-[17px] font-semibold text-[var(--text-primary)]">
                                    {investmentSection.secondaryLink.compactValue ?? investmentSection.secondaryLink.value}
                                  </div>
                                </div>
                              ))}
                          </div>

                          {hasLedger &&
                            investmentSection.secondaryLink &&
                            (investmentSection.secondaryLink.onClick ? (
                              <button
                                type="button"
                                onClick={investmentSection.secondaryLink.onClick}
                                className="relative z-10 btn-press flex w-full items-center justify-between gap-2 border-t border-white/[0.06] px-4 py-2.5 text-left text-[11.5px] transition-colors hover:bg-white/[0.03]"
                              >
                                <span className="text-[var(--text-muted)]">{investmentSection.secondaryLink.label}</span>
                                <span className="tabular-nums-ui inline-flex items-center gap-1 font-medium text-[var(--text-primary)]">
                                  <span>{investmentSection.secondaryLink.value}</span>
                                  <ArrowUpRight aria-hidden="true" className="h-3 w-3 text-[var(--text-subtle)]" />
                                </span>
                              </button>
                            ) : (
                              <div className="relative z-10 flex w-full items-center justify-between gap-2 border-t border-white/[0.06] px-4 py-2.5 text-[11.5px]">
                                <span className="text-[var(--text-muted)]">{investmentSection.secondaryLink.label}</span>
                                <span className="tabular-nums-ui font-medium text-[var(--text-primary)]">
                                  {investmentSection.secondaryLink.value}
                                </span>
                              </div>
                            ))}
                        </section>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ROSTER TAB */}
              {effectiveTab === adapter.rosterTabId && (
                <section className="space-y-3.5">
                  <RosterToolbar
                    search={rosterSearch}
                    onSearchChange={handleRosterSearchChange}
                    searchPlaceholder={adapter.rosterSearchPlaceholder}
                    sortValue={rosterSort}
                    sortOptions={rosterSortOptions}
                    onSortChange={handleRosterSortChange}
                    filterGroups={rosterFilterGroups}
                    totalCount={rosterPool.length}
                    filteredCount={filteredRoster.length}
                    itemLabel={adapter.rosterItemLabel}
                    hasActiveFilters={hasActiveRosterFilters}
                    onClearAll={clearAllRosterFilters}
                  />

                  {filteredRoster.length > 0 ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                        {visibleRoster.map((ch) =>
                          adapter.renderRosterCard(ch, adapter.getPalette(ch), () =>
                            openStudio(ch.id, adapter.rosterTabId)
                          )
                        )}
                      </div>

                      {filteredRoster.length > visibleRoster.length && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                            Showing {visibleRoster.length} of {filteredRoster.length} {adapter.rosterItemLabel}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setVisibleRosterCount((c) => c + 36)}
                              className="btn-press rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11.5px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                            >
                              Show {Math.min(36, filteredRoster.length - visibleRoster.length)} more
                            </button>
                            <button
                              type="button"
                              onClick={() => setVisibleRosterCount(filteredRoster.length)}
                              className="btn-press rounded-lg px-2.5 py-1.5 text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                            >
                              Show all ({filteredRoster.length})
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="surface-strip flex items-center justify-between rounded-xl px-4 py-5 text-[12px] text-[var(--text-muted)]">
                      <span>No {adapter.rosterItemLabel} match the current filters.</span>
                      <button
                        type="button"
                        onClick={clearAllRosterFilters}
                        className="btn-press text-[var(--text-primary)] underline-offset-2 hover:underline"
                      >
                        Clear filters
                      </button>
                    </div>
                  )}
                </section>
              )}

              {/* GAME-SPECIFIC EXTRA TAB */}
              {effectiveTab === adapter.extraTabId &&
                adapter.renderExtraTab?.({ profile, enableAnimations, showDitherTextures })}
            </ProfileTabPanel>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
