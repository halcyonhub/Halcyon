import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, Compass } from "../icons";
import { cn } from "../../lib/utils";
import { collapseRevealVariants, instantTransition } from "../../lib/motion";
import {
  classifyCritStat,
  computeCharacterCv,
  cvTierLabel,
  type CharacterCvSummary,
} from "../../lib/buildRating";
import type {
  EndgameModeEntry,
  HoyoCharacter,
  HoyoMiniAvatar,
  HoyoProfile,
} from "../../lib/tauri";
import { DotMatrixBar } from "../DotMatrixBar";
import type { SelectOption } from "../HalcyonSelect";
import { GenshinElementIcon } from "./GameElementIcons";
import {
  AsciiHalftoneAccent,
  CORNER_DITHER_BR_MASK,
  CORNER_DITHER_TR_MASK,
  DossierMetricValue,
  EndgameSquadStrip,
  ProfileDitherOverlay,
  SafeIcon,
  getDistinctSubtitle,
  getGenshinElementPalette,
  hashProfileDitherOffset,
  type AccentPalette,
  type EndgameSquadMember,
  type ProfileTabOption,
} from "./ProfilePrimitives";
import {
  HoyoCritCvReadout,
  HoyoGearCvHeaderSummary,
  HoyoPosterWatermark,
  HoyoProfileStudio,
  HoyoStandardRosterCard,
  LUMINOUS_GOLD,
  MetaDot,
  buildEndgameCycleItems,
  buildInvestmentOverviewCells,
  buildStandardHeaderMetrics,
  computeCritRatioInsight,
  formatStatBreakdownTitle,
  parseNumericStat,
  type CritRatioInsight,
  type HoyoProfileStudioAdapter,
  type HoyoStudioGearCell,
  type HoyoStudioStatItem,
} from "./HoyoProfileStudio";

const GI_ELEMENTS = ["Pyro", "Hydro", "Anemo", "Electro", "Dendro", "Cryo", "Geo"] as const;

/** Permanent standard-banner & crossover 5★ character IDs (excluded from Limited C1+ count). */
const GI_STANDARD_5STAR_IDS = new Set<number>([
  10000003, // Jean
  10000016, // Diluc
  10000035, // Qiqi
  10000041, // Mona
  10000042, // Keqing
  10000062, // Aloy
  10000069, // Tighnari
  10000079, // Dehya
  10000109, // Yumemizuki Mizuki
]);

type GiTab = "overview" | "characters" | "world";
type GiRosterSort = "level" | "rarity" | "constellation" | "friendship" | "name";
const GI_TAB_ORDER: readonly GiTab[] = ["overview", "characters", "world"];

const GI_PORTRAIT_DEFAULT_FOCAL = "50% 14%";
const GI_PORTRAIT_FOCAL_OVERRIDES: Record<number, string> = {
  10000016: "38% 14%", // Diluc
  10000020: "30% 14%", // Razor
  10000024: "40% 14%", // Beidou
  10000027: "60% 14%", // Ningguang
  10000036: "58% 14%", // Chongyun
  10000044: "38% 14%", // Xinyan
  10000046: "18% 14%", // Hu Tao
  10000047: "42% 14%", // Kaedehara Kazuha
  10000048: "40% 14%", // Yanfei
  10000050: "28% 14%", // Thoma
  10000051: "56% 14%", // Eula
  10000054: "38% 14%", // Sangonomiya Kokomi
  10000058: "30% 14%", // Yae Miko
  10000059: "58% 14%", // Shikanoin Heizou
  10000061: "32% 14%", // Kirara
  10000062: "40% 14%", // Aloy
  10000063: "58% 14%", // Shenhe
  10000065: "58% 14%", // Kuki Shinobu
  10000067: "40% 14%", // Collei
  10000072: "32% 14%", // Candace
  10000073: "38% 14%", // Nahida
  10000080: "38% 14%", // Mika
  10000083: "56% 14%", // Lynette
  10000085: "64% 14%", // Freminet
  10000096: "28% 14%", // Arlecchino
  10000106: "28% 14%", // Mavuika
  10000108: "38% 14%", // Lan Yan
  10000110: "38% 14%", // Iansan
  10000113: "64% 14%", // Ifa
  10000114: "38% 14%", // Skirk
  10000116: "28% 14%", // Ineffa
  10000119: "40% 14%", // Lauma
  10000120: "26% 14%", // Flins
  10000121: "24% 14%", // Aino
  10000124: "28% 14%", // Jahoda
  10000127: "38% 14%", // Illuga
  10000131: "58% 14%", // Nicole
  10000140: "100% 14%", // Vodyanitsa
  10000148: "26% 14%", // Alyosha
};

const getGenshinPortraitFocal = (id: number) =>
  GI_PORTRAIT_FOCAL_OVERRIDES[id] ?? GI_PORTRAIT_DEFAULT_FOCAL;

function isTravelerUnit(ch: HoyoCharacter): boolean {
  if (ch.id === 10000005 || ch.id === 10000007) return true;
  const lo = ch.name.trim().toLowerCase();
  return lo === "traveler" || lo === "aether" || lo === "lumine";
}

function getGiPieceCvColor(cv: number): string {
  return cv >= 40 ? LUMINOUS_GOLD : cv >= 30 ? "var(--gi-geo)" : cv >= 20 ? "var(--tone-success)" : "var(--text-muted)";
}

function getGiPieceCvTierName(cv: number): string {
  return cv >= 40 ? "Exceptional" : cv >= 30 ? "High" : cv >= 20 ? "Solid" : "Standard";
}

function getGiBuildCvColor(cv: number): string {
  return cv >= 210 ? LUMINOUS_GOLD : cv >= 175 ? "var(--gi-geo)" : cv >= 130 ? "var(--tone-success)" : "var(--text-muted)";
}

function classifyGiSubstat(name: string, value: string): "crit" | "useful" | "flat" {
  if (classifyCritStat(name) !== null) return "crit";
  const lo = name.trim().toLowerCase();
  if (lo === "energy recharge" || lo === "er" || lo === "elemental mastery" || lo === "em") return "useful";
  const isPercent = name.includes("%") || value.trim().endsWith("%");
  if (
    lo === "hp" || lo === "hp%" || lo === "max hp" || lo === "flat hp" ||
    lo === "atk" || lo === "atk%" || lo === "attack" || lo === "flat atk" ||
    lo === "def" || lo === "def%" || lo === "defense" || lo === "flat def"
  ) {
    return isPercent ? "useful" : "flat";
  }
  return "useful";
}

function formatGiSubstatLabel(name: string, value: string): string {
  const trimmed = name.trim();
  const lo = trimmed.toLowerCase();
  const isPercent = trimmed.includes("%") || value.trim().endsWith("%");
  if (lo === "energy recharge" || lo === "er") return "ER";
  if (lo === "elemental mastery" || lo === "em") return "EM";
  if (lo === "crit rate" || lo === "critical rate") return "CRIT Rate";
  if (lo === "crit dmg" || lo === "critical dmg" || lo === "crit damage" || lo === "critical damage") return "CRIT DMG";
  if (lo === "atk" || lo === "attack" || lo === "atk%" || lo === "flat atk") return isPercent ? "ATK%" : "Flat ATK";
  if (lo === "hp" || lo === "max hp" || lo === "hp%" || lo === "flat hp") return isPercent ? "HP%" : "Flat HP";
  if (lo === "def" || lo === "defense" || lo === "def%" || lo === "flat def") return isPercent ? "DEF%" : "Flat DEF";
  return trimmed;
}

function shortenGiStatLabel(raw: string): string {
  const trimmed = raw.trim();
  const lo = trimmed.toLowerCase();
  if (lo === "energy recharge" || lo === "er") return "ER";
  if (lo === "elemental mastery" || lo === "em") return "EM";
  if (lo === "crit rate" || lo === "critical rate") return "CRIT Rate";
  if (lo === "crit dmg" || lo === "critical dmg" || lo === "crit damage" || lo === "critical damage") return "CRIT DMG";
  if (lo === "healing bonus") return "Healing";
  if (lo === "incoming healing bonus") return "Inc. Healing";
  if (lo === "shield strength") return "Shield Str.";
  if (lo === "cd reduction") return "CD Red.";
  if (/\bdmg\s+bonus$/i.test(trimmed)) return trimmed.replace(/\s+bonus$/i, "");
  return trimmed;
}

function shortenGiTalentKind(kind: string): string {
  const lo = kind.trim().toLowerCase();
  if (lo.includes("normal")) return "Normal";
  if (lo.includes("skill")) return "Skill";
  if (lo.includes("burst")) return "Burst";
  return kind.trim() || "Talent";
}

function shortenArtifactSlot(slot: number, slotName: string): string {
  if (slot === 1) return "Flower";
  if (slot === 2) return "Plume";
  if (slot === 3) return "Sands";
  if (slot === 4) return "Goblet";
  if (slot === 5) return "Circlet";
  const lo = slotName.trim().toLowerCase();
  if (lo.includes("flower")) return "Flower";
  if (lo.includes("plume") || lo.includes("feather")) return "Plume";
  if (lo.includes("sands")) return "Sands";
  if (lo.includes("goblet")) return "Goblet";
  if (lo.includes("circlet")) return "Circlet";
  return slotName;
}

interface GiCoreKpiEntry {
  stat: HoyoCharacter["stats"][number];
  label: string;
  priority: number;
  tone: "crit" | "dmg" | "neutral";
}

function sortGiCombatStats(ch: HoyoCharacter): GiCoreKpiEntry[] {
  const charEl = ch.element.trim().toLowerCase();
  let crVal = 0, cdVal = 0, atkVal = 0, hpVal = 0, defVal = 0, emVal = 0, erVal = 0;

  for (const st of ch.stats) {
    const lo = st.name.trim().toLowerCase();
    const num = parseNumericStat(st.total);
    const critKind = classifyCritStat(st.name);
    if (critKind === "cr") crVal = Math.max(crVal, num);
    else if (critKind === "cd") cdVal = Math.max(cdVal, num);
    else if (lo === "atk" || lo === "attack") atkVal = Math.max(atkVal, num);
    else if (lo === "max hp" || lo === "hp") hpVal = Math.max(hpVal, num);
    else if (lo === "def" || lo === "defense") defVal = Math.max(defVal, num);
    else if (lo === "elemental mastery" || lo === "em") emVal = Math.max(emVal, num);
    else if (lo === "energy recharge" || lo === "er") erVal = Math.max(erVal, num);
  }

  const isPureEmSupport = emVal >= 450 && crVal < 28 && cdVal < 85;
  const isPureHpSupport = hpVal >= 32000 && crVal < 22 && cdVal < 80;
  const prefersDef = defVal >= 1800 && defVal > atkVal;
  const prefersHp = !prefersDef && (hpVal >= 28000 || (hpVal >= 24000 && atkVal < 1700));
  const prefersEm = !prefersDef && !prefersHp && emVal >= 450 && atkVal < 1750;
  const highEr = erVal >= 175;

  const entries: GiCoreKpiEntry[] = [];
  for (const st of ch.stats) {
    const lo = st.name.trim().toLowerCase();
    if (lo.includes("stamina") || parseNumericStat(st.total) <= 0) continue;
    const critKind = classifyCritStat(st.name);
    if (critKind === "cr") {
      entries.push({ stat: st, label: "CRIT Rate", priority: isPureEmSupport || isPureHpSupport ? 6 : 1, tone: "crit" });
    } else if (critKind === "cd") {
      entries.push({ stat: st, label: "CRIT DMG", priority: isPureEmSupport || isPureHpSupport ? 6.5 : 2, tone: "crit" });
    } else if (lo === "elemental mastery" || lo === "em") {
      entries.push({ stat: st, label: "EM", priority: isPureEmSupport ? 1 : prefersEm ? 3 : emVal >= 220 ? 4.4 : 7, tone: "neutral" });
    } else if (lo === "max hp" || lo === "hp") {
      entries.push({ stat: st, label: "Max HP", priority: isPureHpSupport ? 1 : prefersHp ? 3 : 5.2, tone: "neutral" });
    } else if (lo === "def" || lo === "defense") {
      entries.push({ stat: st, label: "DEF", priority: prefersDef ? 3 : 7.5, tone: "neutral" });
    } else if (lo === "atk" || lo === "attack") {
      entries.push({
        stat: st,
        label: "ATK",
        priority: !prefersDef && !prefersHp && !prefersEm && !isPureEmSupport && !isPureHpSupport ? 3 : 5.4,
        tone: "neutral",
      });
    } else if (/\bdmg(\s+bonus)?$/i.test(lo)) {
      entries.push({
        stat: st,
        label: shortenGiStatLabel(st.name),
        priority: charEl.length > 0 && lo.includes(charEl) ? 4 : 5.8,
        tone: "dmg",
      });
    } else if (lo === "energy recharge" || lo === "er") {
      entries.push({
        stat: st,
        label: "ER",
        priority: isPureEmSupport || isPureHpSupport ? 2 : highEr ? 4.2 : 4.8,
        tone: "neutral",
      });
    } else if (lo === "healing bonus") {
      entries.push({ stat: st, label: "Healing", priority: isPureHpSupport ? 3 : 7.2, tone: "neutral" });
    } else {
      entries.push({ stat: st, label: shortenGiStatLabel(st.name), priority: 8, tone: "neutral" });
    }
  }
  return entries.sort((a, b) => a.priority - b.priority);
}

function buildGiDiscordSummary(ch: HoyoCharacter, substatCv: number, crit: CritRatioInsight | null): string {
  const parts: string[] = [`${ch.name} C${ch.rank} Lv.${ch.level}`];
  if (ch.weapon) parts.push(`${ch.weapon.name} R${ch.weapon.refinement}`);
  if (crit) parts.push(`${crit.crText} CR / ${crit.cdText} CD`);
  if (ch.set_bonuses.length > 0) {
    const sets = ch.set_bonuses
      .map((sb) => `${sb.count >= 4 ? 4 : sb.count >= 2 ? 2 : sb.count}pc ${sb.name}`)
      .join(" + ");
    if (sets) parts.push(sets);
  }
  const combatSkills = ch.skills.slice(0, 3);
  if (combatSkills.some((s) => s.level > 0)) parts.push(`Talents ${combatSkills.map((s) => s.level).join("/")}`);
  if (substatCv > 0) parts.push(`${substatCv.toFixed(1)} CV`);
  return parts.join(" · ");
}

function toGiSquadMembers(avatars: HoyoMiniAvatar[]): EndgameSquadMember[] {
  return avatars.map((av) => ({
    id: av.id,
    name: av.name || `Lv. ${av.level}`,
    iconUrl: av.icon_url,
    badge: av.rank != null ? `C${av.rank}` : av.level > 0 ? `Lv.${av.level}` : null,
    accentColor: av.element ? getGenshinElementPalette(av.element).bright : undefined,
    rarity: av.rarity,
  }));
}

function getRegionElement(name: string): string {
  const k = name.trim().toLowerCase();
  if (k.includes("mondstadt") || k.includes("windrest")) return "Anemo";
  if (k.includes("liyue") || k.includes("chenyu") || k.includes("chasm")) return "Geo";
  if (k.includes("inazuma") || k.includes("enkanomiya") || k.includes("temple of space")) return "Electro";
  if (k.includes("sumeru")) return "Dendro";
  if (k.includes("fontaine") || k.includes("sea of bygone")) return "Hydro";
  if (k.includes("natlan") || k.includes("ancient sacred mountain")) return "Pyro";
  if (k.includes("nod-krai") || k.includes("snezhnaya") || k.includes("dragonspine")) return "Cryo";
  return "Geo";
}

const getRegionAccent = (name: string) => getGenshinElementPalette(getRegionElement(name)).cssVar;

function RegionEmblem({
  src,
  fallbackIconUrl,
  name,
  accent,
}: {
  src?: string | null;
  fallbackIconUrl?: string | null;
  name: string;
  accent: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [failedFallback, setFailedFallback] = useState<string | null>(null);
  const activeSrc =
    src && failedSrc !== src ? src : fallbackIconUrl && failedFallback !== fallbackIconUrl ? fallbackIconUrl : null;

  if (activeSrc) {
    return (
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[#131215]">
        <img
          src={activeSrc}
          alt={name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => (activeSrc === src ? setFailedSrc(src ?? null) : setFailedFallback(fallbackIconUrl ?? null))}
          className="h-6 w-6 object-contain"
        />
      </div>
    );
  }
  return (
    <div
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)]"
      style={{ backgroundColor: `color-mix(in srgb, ${accent} 14%, #131215)` }}
    >
      <GenshinElementIcon element={getRegionElement(name)} className="h-4 w-4" style={{ color: accent }} />
    </div>
  );
}

function OfferingIcon({ src }: { src?: string | null }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || failedSrc === src) return null;
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(src)}
      className="h-4 w-4 shrink-0 rounded object-contain"
    />
  );
}

/* ===========================
   GENSHIN WORLD, SERENITEA POT & TCG TAB
=========================== */

function GenshinWorldTab({
  profile,
  enableAnimations,
  showDitherTextures,
}: {
  profile: HoyoProfile;
  enableAnimations: boolean;
  showDitherTextures: boolean;
}) {
  const [expandedOfferingsIds, setExpandedOfferingsIds] = useState<Record<number, boolean>>({});
  const [expandedSubAreaIds, setExpandedSubAreaIds] = useState<Record<number, boolean>>({});

  const majorRegions = useMemo(
    () =>
      profile.explorations.filter(
        (e) => e.region_type.toLowerCase() === "reputation" || e.sub_areas.length > 0 || e.offerings.length > 1
      ),
    [profile.explorations]
  );
  const specialRealms = useMemo(
    () => profile.explorations.filter((e) => !majorRegions.includes(e)),
    [profile.explorations, majorRegions]
  );

  const renderRegionCell = (exp: HoyoProfile["explorations"][number], isCompact: boolean) => {
    const done = exp.percent >= 99.9;
    const clampedPct = Math.min(100, exp.percent);
    const regionAccent = getRegionAccent(exp.name);
    const accentBarColor = done ? "var(--tone-success)" : regionAccent;
    const offeringsExpanded = Boolean(expandedOfferingsIds[exp.id]);
    const subAreasExpanded = Boolean(expandedSubAreaIds[exp.id]);
    const visibleOfferings = offeringsExpanded ? exp.offerings : exp.offerings.slice(0, 3);
    const showReputation = exp.level !== null && exp.region_type.toLowerCase() === "reputation";
    const fallbackIcon = exp.offerings.find((o) => Boolean(o.icon_url))?.icon_url ?? null;

    return (
      <div key={exp.id} className="flex flex-col border-b border-r border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className={cn("space-y-2", isCompact ? "px-4 py-3" : "px-4 py-3.5")}>
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <RegionEmblem src={exp.icon_url} fallbackIconUrl={fallbackIcon} name={exp.name} accent={regionAccent} />
              <div className="min-w-0">
                <div className="flex items-baseline gap-2 min-w-0">
                  <span className="font-display text-[14px] font-semibold leading-tight text-[var(--text-primary)] truncate">
                    {exp.name}
                  </span>
                  {showReputation && (
                    <span className="tabular-nums-ui shrink-0 text-[10.5px] font-medium text-[var(--text-muted)]">
                      Rep {exp.level}
                    </span>
                  )}
                </div>
                {isCompact && exp.offerings.length === 1 && (
                  <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)] truncate">
                    <span className="truncate">{exp.offerings[0].name}</span>
                    <span className="tabular-nums-ui shrink-0 font-semibold" style={{ color: regionAccent }}>
                      Lv. {exp.offerings[0].level}
                    </span>
                  </div>
                )}
              </div>
            </div>
            <span className="font-display tabular-nums-ui shrink-0 text-[16px] font-semibold leading-none" style={{ color: accentBarColor }}>
              <DossierMetricValue value={`${exp.percent.toFixed(exp.percent % 1 === 0 ? 0 : 1)}%`} />
            </span>
          </div>

          <div
            role="progressbar"
            aria-label={`${exp.name} exploration`}
            aria-valuenow={Math.round(clampedPct)}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-[2px] w-full overflow-hidden rounded-full bg-white/[0.07]"
          >
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{ width: `${clampedPct}%`, backgroundColor: accentBarColor }}
            />
          </div>
        </div>

        {!isCompact && exp.offerings.length > 0 && (
          <div className="border-t border-[var(--border-subtle)]/70 bg-[var(--bg-recessed)]/40 px-4 py-2 space-y-1">
            <div className="divide-y divide-[var(--border-subtle)]/55">
              {visibleOfferings.map((off, idx) => (
                <div
                  key={`${exp.id}-${off.name}-${idx}`}
                  className={cn(
                    "flex items-center justify-between gap-2.5 py-1.5 first:pt-0.5 last:pb-0.5 text-[11px]",
                    off.level === 0 && "opacity-55"
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <OfferingIcon src={off.icon_url} />
                    <span className="truncate text-[var(--text-secondary)]" title={off.name}>
                      {off.name}
                    </span>
                  </div>
                  <span
                    className={cn("tabular-nums-ui shrink-0 text-[11px] font-semibold", off.level === 0 && "text-[var(--text-subtle)]")}
                    style={off.level > 0 ? { color: regionAccent } : undefined}
                  >
                    Lv. {off.level}
                  </span>
                </div>
              ))}
            </div>
            {exp.offerings.length > 3 && (
              <button
                type="button"
                onClick={() => setExpandedOfferingsIds((prev) => ({ ...prev, [exp.id]: !prev[exp.id] }))}
                className="btn-press inline-flex items-center gap-1 pt-0.5 text-[10.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <span>{offeringsExpanded ? "Show fewer" : `Show all ${exp.offerings.length} offerings`}</span>
              </button>
            )}
          </div>
        )}

        {exp.sub_areas.length > 0 && (
          <>
            <button
              type="button"
              aria-expanded={subAreasExpanded}
              onClick={() => setExpandedSubAreaIds((prev) => ({ ...prev, [exp.id]: !prev[exp.id] }))}
              className="mt-auto flex w-full items-center justify-between border-t border-[var(--border-subtle)]/70 px-4 py-2 text-[11px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)]/60 hover:text-[var(--text-primary)]"
            >
              <span className="tabular-nums-ui">
                {exp.sub_areas.length} {exp.sub_areas.length === 1 ? "sub-area" : "sub-areas"}
              </span>
              <ChevronDown
                aria-hidden="true"
                className={cn("h-3.5 w-3.5 transition-transform duration-200", subAreasExpanded && "rotate-180")}
              />
            </button>

            <AnimatePresence initial={false}>
              {subAreasExpanded && (
                <motion.div
                  key={`subareas-${exp.id}`}
                  variants={collapseRevealVariants}
                  initial={enableAnimations ? "initial" : false}
                  animate="animate"
                  exit={enableAnimations ? "exit" : undefined}
                  transition={enableAnimations ? undefined : instantTransition}
                  className="overflow-hidden !mt-0"
                >
                  <div className="overflow-hidden border-t border-[var(--border-subtle)]/70 bg-[var(--bg-recessed)]/55">
                    <div className="-mb-px -mr-px grid grid-cols-1 sm:grid-cols-2">
                      {exp.sub_areas.map((z, idx) => {
                        const subPct = Math.min(100, z.percent);
                        const subDone = subPct >= 99.9;
                        return (
                          <div key={`${exp.id}-${z.name}-${idx}`} className="border-b border-r border-[var(--border-subtle)]/65 px-3.5 py-2 space-y-1.5">
                            <div className="flex items-baseline justify-between gap-2 text-[11px]">
                              <span className="truncate text-[var(--text-secondary)]" title={z.name}>{z.name}</span>
                              <span
                                className="tabular-nums-ui shrink-0 font-semibold"
                                style={{ color: subDone ? "var(--tone-success)" : "var(--text-primary)" }}
                              >
                                {subPct.toFixed(subPct % 1 === 0 ? 0 : 1)}%
                              </span>
                            </div>
                            <div
                              role="progressbar"
                              aria-label={`${z.name} exploration`}
                              aria-valuenow={Math.round(subPct)}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              className="h-[2px] w-full overflow-hidden rounded-full bg-white/[0.06]"
                            >
                              <div
                                className="h-full rounded-full"
                                style={{ width: `${subPct}%`, backgroundColor: subDone ? "var(--tone-success)" : regionAccent }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Genius Invokation TCG */}
      {profile.tcg && (
        <section className={cn("surface-card relative rounded-2xl overflow-hidden border-white/[0.06]", showDitherTextures && "surface-dot-grid")}>
          <ProfileDitherOverlay
            className="right-0 top-0 h-24 w-48 max-w-[45%] opacity-[0.22]"
            style={{
              maskImage: CORNER_DITHER_TR_MASK,
              WebkitMaskImage: CORNER_DITHER_TR_MASK,
              backgroundPosition: hashProfileDitherOffset(`tcg:${profile.player.uid || "gi"}`),
            }}
          />
          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]">
            <div className="lg:col-span-4 px-4 py-3.5 flex flex-col justify-between gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">Genius Invokation TCG</span>
                <AsciiHalftoneAccent variant="rail" className="opacity-80" />
              </div>
              <div>
                <div className="font-display tabular-nums-ui text-[24px] font-semibold leading-none tracking-[-0.02em] text-[var(--gi-geo)]">
                  <DossierMetricValue value={`Lv. ${profile.tcg.level}`} />
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-subtle)]">Player level</div>
              </div>
            </div>

            <div className={cn("px-4 py-3.5 space-y-3", profile.tcg.covers.length > 0 ? "lg:col-span-5" : "lg:col-span-8")}>
              {[
                { label: "Character cards", gained: profile.tcg.avatar_cards_gained, total: profile.tcg.avatar_cards_total },
                { label: "Action cards", gained: profile.tcg.action_cards_gained, total: profile.tcg.action_cards_total },
              ].map((row) => {
                const pct = row.total > 0 ? Math.min(100, Math.round((row.gained / row.total) * 100)) : 0;
                return (
                  <div key={row.label} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-[11.5px]">
                      <span className="text-[var(--text-secondary)]">{row.label}</span>
                      <span className="tabular-nums-ui inline-flex items-baseline gap-1.5 font-medium text-[var(--text-primary)]">
                        <span>
                          {row.gained}
                          {row.total > 0 && <span className="text-[var(--text-muted)]"> / {row.total}</span>}
                        </span>
                        {row.total > 0 && <span className="text-[10.5px] text-[var(--text-subtle)]">({pct}%)</span>}
                      </span>
                    </div>
                    <DotMatrixBar percent={pct} color="var(--gi-geo)" size="xs" ariaLabel={row.label} />
                  </div>
                );
              })}
            </div>

            {profile.tcg.covers.length > 0 && (
              <div className="lg:col-span-3 px-4 py-3.5 flex items-center gap-2 bg-[var(--bg-recessed)]/45">
                {profile.tcg.covers.slice(0, 4).map((url, idx) => (
                  <SafeIcon
                    key={`${url}-${idx}`}
                    src={url}
                    alt="TCG card cover"
                    fit="cover"
                    className="h-14 w-9 rounded-md bg-[var(--bg-icon-well)] ring-1 ring-[var(--border-hairline)]"
                  />
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Serenitea Pot Realms */}
      {profile.homes.length > 0 && (() => {
        const maxTrustLevel = Math.max(...profile.homes.map((h) => h.level));
        const peakHome = profile.homes.reduce((best, cur) => (cur.comfort > best.comfort ? cur : best), profile.homes[0]);
        const maxFurnishings = Math.max(...profile.homes.map((h) => h.item_num));
        const totalVisits = Math.max(...profile.homes.map((h) => h.visit_num));

        return (
          <section className={cn("surface-card relative rounded-2xl overflow-hidden border-white/[0.06]", showDitherTextures && "surface-dot-grid")}>
            <ProfileDitherOverlay
              className="right-0 bottom-0 h-24 w-44 max-w-[45%] opacity-[0.20]"
              style={{
                maskImage: CORNER_DITHER_BR_MASK,
                WebkitMaskImage: CORNER_DITHER_BR_MASK,
                backgroundPosition: hashProfileDitherOffset(`pot:${profile.player.uid || "gi"}`),
              }}
            />
            <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.06]">
              <div className="lg:col-span-4 px-4 py-3.5 flex flex-col justify-between gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--text-secondary)]">Serenitea Pot</span>
                  <span className="tabular-nums-ui text-[10.5px] text-[var(--text-subtle)]">
                    {profile.homes.length} {profile.homes.length === 1 ? "realm" : "realms"}
                  </span>
                </div>
                <div>
                  <div className="font-display tabular-nums-ui text-[24px] font-semibold leading-none tracking-[-0.02em] text-[var(--gi-dendro)]">
                    <DossierMetricValue value={`Trust ${maxTrustLevel}`} />
                  </div>
                  <div className="tabular-nums-ui mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                    {peakHome.comfort > 0 && (
                      <span>
                        <strong className="font-medium text-[var(--text-secondary)]">{peakHome.comfort.toLocaleString()}</strong>{" "}
                        {peakHome.comfort_name || "Adeptal Energy"}
                      </span>
                    )}
                    {maxFurnishings > 0 && (
                      <span>
                        · <strong className="font-medium text-[var(--text-secondary)]">{maxFurnishings.toLocaleString()}</strong> furnishings
                      </span>
                    )}
                    {totalVisits > 0 && <span>· {totalVisits.toLocaleString()} visits</span>}
                  </div>
                </div>
              </div>

              <div className="lg:col-span-8 overflow-hidden bg-[var(--bg-recessed)]/35">
                <div className="-mb-px -mr-px grid grid-cols-1 sm:grid-cols-2">
                  {profile.homes.map((home, idx) => (
                    <div key={`${home.name}-${idx}`} className="flex items-center gap-3 border-b border-r border-[var(--border-hairline)] px-4 py-3">
                      {home.icon_url && (
                        <SafeIcon
                          src={home.icon_url}
                          alt={home.name}
                          fit="cover"
                          className="h-10 w-16 shrink-0 rounded-md bg-[var(--bg-icon-well)] ring-1 ring-[var(--border-hairline)]"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">{home.name}</div>
                        <div className="tabular-nums-ui mt-0.5 flex items-baseline gap-1.5 text-[11px] text-[var(--text-muted)] truncate">
                          <span className="font-semibold text-[var(--gi-dendro)]">{home.comfort.toLocaleString()}</span>
                          {home.comfort_name && <span className="truncate text-[var(--text-subtle)]">· {home.comfort_name}</span>}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        );
      })()}

      {/* World Exploration Ledger + Oculi */}
      {profile.explorations.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text-primary)]">
                <Compass aria-hidden="true" className="h-3.5 w-3.5 text-[var(--gi-geo)]" />
                <span>World exploration</span>
              </h3>
              <AsciiHalftoneAccent variant="rail" className="hidden sm:block opacity-80" />
            </div>
            {profile.oculi.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                {profile.oculi.slice(0, 6).map((o) => (
                  <span key={o.key} className="tabular-nums-ui">
                    {o.label} <strong className="font-medium text-[var(--text-secondary)]">{o.value}</strong>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-4">
            {majorRegions.length > 0 && (
              <div className="surface-card rounded-2xl overflow-hidden">
                <div className="-mb-px -mr-px grid grid-cols-1 md:grid-cols-2">
                  {majorRegions.map((exp) => renderRegionCell(exp, false))}
                </div>
              </div>
            )}
            {specialRealms.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-2.5">
                  <span className="text-[11.5px] font-medium text-[var(--text-muted)]">Special realms &amp; regions</span>
                  <AsciiHalftoneAccent variant="rail" className="hidden sm:block opacity-70" />
                </div>
                <div className="surface-card rounded-2xl overflow-hidden">
                  <div className="-mb-px -mr-px grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                    {specialRealms.map((exp) => renderRegionCell(exp, true))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Treasure Chests Summary Strip */}
      {profile.chests.length > 0 && (
        <section
          aria-label="Treasure chests opened"
          className={cn("surface-card relative overflow-hidden rounded-2xl", showDitherTextures && "surface-dot-grid")}
        >
          <ProfileDitherOverlay
            className="right-0 bottom-0 h-16 w-40 max-w-[45%] opacity-[0.20]"
            style={{
              maskImage: CORNER_DITHER_BR_MASK,
              WebkitMaskImage: CORNER_DITHER_BR_MASK,
              backgroundPosition: hashProfileDitherOffset(`chests:${profile.player.uid || "gi"}`),
            }}
          />
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 px-4 py-3 text-[11.5px]">
            <div className="flex items-center gap-2.5">
              <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">Chests opened</span>
              <AsciiHalftoneAccent variant="rail" className="hidden sm:block opacity-75" />
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {profile.chests.map((chest) => (
                <span key={chest.key} className="tabular-nums-ui inline-flex items-baseline gap-1.5">
                  <span className="text-[var(--text-muted)]">{chest.label}</span>
                  <span className="font-semibold text-[var(--text-primary)]">{chest.value}</span>
                </span>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

/* ===========================
   GENSHIN ENDGAME DRAWER CONTENT
=========================== */

function renderGiEndgameDrawerContent(activeCycle: HoyoProfile["endgame"][number]) {
  return (
    <div className="divide-y divide-[var(--border-hairline)] bg-[var(--bg-recessed)]">
      {activeCycle.highlights.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-[var(--border-hairline)]">
          {activeCycle.highlights.map((hl) => (
            <div key={hl.label} className="flex items-center gap-2.5 bg-[var(--bg-surface)] px-3.5 py-2.5">
              {hl.avatar_icon && (
                <SafeIcon src={hl.avatar_icon} alt="" fit="cover" className="h-8 w-8 shrink-0 rounded-lg bg-[var(--bg-icon-well)] object-top" />
              )}
              <div className="min-w-0">
                <div className="text-[10.5px] text-[var(--text-muted)] truncate">{hl.label}</div>
                <div className="tabular-nums-ui text-[13px] font-semibold text-[var(--text-primary)]">
                  {Number.isFinite(Number(hl.value)) ? Number(hl.value).toLocaleString() : hl.value}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {activeCycle.stages.length > 0 &&
        (activeCycle.id === "stygian_onslaught" ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3.5 bg-[var(--bg-recessed)]">
            {activeCycle.stages.map((st, idx) => {
              const battleLabel =
                getDistinctSubtitle(st.name, st.boss_name) ||
                `Battle ${idx === 0 ? "I" : idx === 1 ? "II" : idx === 2 ? "III" : idx + 1}`;
              const squadMembers = toGiSquadMembers(st.sides.flatMap((side) => side.avatars));
              return (
                <div
                  key={`${st.name}-${idx}`}
                  className="relative flex flex-col overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                >
                  <div
                    className="relative border-b border-[var(--border-subtle)] p-3.5 pb-3"
                    style={{
                      background: "radial-gradient(220px 110px at 94% 6%, color-mix(in srgb, var(--gi-pyro) 12%, transparent), transparent 72%)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] font-medium text-[var(--text-muted)] truncate">{battleLabel}</span>
                      {st.rating && (
                        <span className="tabular-nums-ui shrink-0 text-[12px] font-semibold text-[var(--gi-geo)]">{st.rating}</span>
                      )}
                    </div>
                    <div className="mt-2.5 flex items-center gap-3">
                      {st.boss_icon && (
                        <div
                          className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[#131215] p-1"
                          style={{
                            background: "radial-gradient(circle at 50% 62%, color-mix(in srgb, var(--gi-pyro) 22%, transparent), #131215 74%)",
                          }}
                        >
                          <SafeIcon src={st.boss_icon} alt={st.name} fit="contain" className="h-full w-full" />
                        </div>
                      )}
                      <div className="font-display min-w-0 text-[13.5px] font-semibold leading-[1.25] text-[var(--text-primary)] line-clamp-2" title={st.name}>
                        {st.name}
                      </div>
                    </div>
                  </div>
                  {squadMembers.length > 0 && (
                    <div className="mt-auto p-3">
                      <EndgameSquadStrip members={squadMembers} layout="row" compact />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : activeCycle.id === "spiral_abyss" || activeCycle.stages.some((st) => st.sides.length >= 2) ? (
          <div className="divide-y divide-[var(--border-hairline)] bg-[var(--bg-recessed)]">
            {activeCycle.stages.map((st, idx) => {
              const subtitle = getDistinctSubtitle(st.name, st.boss_name);
              return (
                <div key={`${st.name}-${idx}`} className="bg-[var(--bg-surface)]">
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-2.5">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <span className="text-[12.5px] font-semibold text-[var(--text-primary)] truncate">{st.name}</span>
                      {subtitle && <span className="text-[11px] text-[var(--text-muted)] truncate">{subtitle}</span>}
                    </div>
                    {st.rating && (
                      <span className="tabular-nums-ui shrink-0 text-[12px] font-semibold text-[var(--gi-geo)]">{st.rating}</span>
                    )}
                  </div>
                  {st.sides.length > 0 && (
                    <div
                      className={cn(
                        "grid grid-cols-1 divide-y divide-[var(--border-subtle)]",
                        st.sides.length >= 2 && "md:grid-cols-2 md:divide-y-0 md:divide-x"
                      )}
                    >
                      {st.sides.map((side, si) => (
                        <div key={`${side.label}-${si}`} className="p-3.5 space-y-2">
                          {st.sides.length > 1 && <div className="text-[11px] font-medium text-[var(--text-muted)]">{side.label}</div>}
                          <EndgameSquadStrip members={toGiSquadMembers(side.avatars)} columns={4} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-px bg-[var(--border-hairline)]">
            {activeCycle.stages.map((st, idx) => {
              const isArcana = st.name.startsWith("Arcana");
              const isStella = st.rating.includes("★") || st.rating.toLowerCase().includes("stella");
              const subtitle = getDistinctSubtitle(st.name, st.boss_name);
              const squadMembers = toGiSquadMembers(st.sides.flatMap((side) => side.avatars));
              return (
                <div
                  key={`${st.name}-${idx}`}
                  style={
                    isArcana
                      ? { backgroundImage: "linear-gradient(135deg, color-mix(in srgb, var(--gi-electro) 8%, transparent), transparent 58%)" }
                      : undefined
                  }
                  className="bg-[var(--bg-surface)] p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {st.boss_icon && (
                        <SafeIcon
                          src={st.boss_icon}
                          alt={st.boss_name || st.name}
                          fit="contain"
                          className="h-7 w-7 shrink-0 rounded-md border border-[var(--border-hairline)] bg-[#131215] p-0.5"
                        />
                      )}
                      <div className="min-w-0">
                        <div className={cn("text-[12.5px] font-semibold leading-tight truncate", isArcana ? "text-[var(--gi-electro)]" : "text-[var(--text-primary)]")}>
                          {st.name}
                        </div>
                        {subtitle && <div className="mt-0.5 text-[11px] text-[var(--text-muted)] truncate">{subtitle}</div>}
                      </div>
                    </div>
                    {st.rating && (
                      <span className={cn("tabular-nums-ui shrink-0 text-[11.5px] font-semibold", isStella ? "text-[var(--gi-geo)]" : "text-[var(--text-muted)]")}>
                        {st.rating}
                      </span>
                    )}
                  </div>
                  {squadMembers.length > 0 && <EndgameSquadStrip members={squadMembers} columns={4} compact />}
                </div>
              );
            })}
            {activeCycle.stages.length % 2 === 1 && (
              <div aria-hidden="true" className="hidden lg:block bg-[var(--bg-surface)]/40" />
            )}
          </div>
        ))}
    </div>
  );
}

/* ===========================
   GENSHIN ADAPTER & EXPORT
=========================== */

function buildGiGearCells(ch: HoyoCharacter, cv: CharacterCvSummary): HoyoStudioGearCell[] {
  return [...ch.gear]
    .sort((a, b) => a.slot - b.slot)
    .map((piece) => {
      const pieceCvVal = cv.bySlot[piece.slot]?.substatCv ?? 0;
      const slotShort = shortenArtifactSlot(piece.slot, piece.slot_name);
      return {
        key: `${piece.slot}-${piece.name}`,
        slotNumber: piece.slot,
        iconUrl: piece.icon_url,
        iconAlt: slotShort,
        title: slotShort,
        titleTooltip: piece.name ? `${piece.name}${piece.set_name ? ` · ${piece.set_name}` : ""}` : piece.slot_name,
        mainStat: piece.main_stat
          ? {
              label: shortenGiStatLabel(piece.main_stat.name),
              value: piece.main_stat.value,
              valueColor: "var(--gi-geo)",
              title: `${piece.main_stat.name} ${piece.main_stat.value}`,
            }
          : null,
        levelText: `+${piece.level}`,
        qualityLabel: pieceCvVal > 0 ? `${pieceCvVal.toFixed(1)} CV` : null,
        qualityColor: getGiPieceCvColor(pieceCvVal),
        qualityTooltip: `${pieceCvVal.toFixed(1)} CV · ${getGiPieceCvTierName(pieceCvVal)} tier (2×CR + CD)`,
        cellStyle: pieceCvVal >= 40 ? { backgroundColor: "color-mix(in srgb, #efd28d 3.5%, transparent)" } : undefined,
        substats: piece.sub_stats.map((sub, si) => {
          const tier = classifyGiSubstat(sub.name, sub.value);
          const upgradeCount = sub.rolls && sub.rolls > 1 ? sub.rolls - 1 : 0;
          const isHighCritRoll = tier === "crit" && upgradeCount >= 2;
          return {
            key: `${sub.name}-${si}`,
            label: formatGiSubstatLabel(sub.name, sub.value),
            value: sub.value,
            title:
              sub.rolls && sub.rolls > 1
                ? `${sub.name} ${sub.value} (${sub.rolls} rolls · +${upgradeCount} upgrades)`
                : `${sub.name} ${sub.value}`,
            labelClassName:
              tier === "crit" ? "font-medium text-[var(--text-primary)]" : tier === "useful" ? "text-[var(--text-secondary)]" : "text-[var(--text-subtle)]",
            valueClassName:
              tier === "crit" ? "font-semibold" : tier === "useful" ? "font-medium text-[var(--text-primary)]" : "text-[var(--text-subtle)]",
            valueColor: tier === "crit" ? (isHighCritRoll ? LUMINOUS_GOLD : "var(--gi-geo)") : undefined,
            upgradeCount: tier !== "flat" ? upgradeCount : 0,
            upgradeClassName: tier === "crit" ? "font-medium text-[var(--gi-geo)]/75" : "font-medium text-[var(--text-muted)]/75",
          };
        }),
      };
    });
}

const getGiEndgameAccent = (id: string) =>
  id === "imaginarium_theater" ? "var(--gi-electro)" : id === "stygian_onslaught" ? "var(--gi-pyro)" : "var(--gi-geo)";

const GENSHIN_ADAPTER: HoyoProfileStudioAdapter<GiTab, GiRosterSort> = {
  gameKey: "gi",
  accentColor: "var(--gi-geo)",
  headerDitherPrefix: "hdr",
  studioDitherPrefix: "studio",
  spotlightDitherPrefix: "spot",
  endgameDitherPrefix: "eg",
  uidCopyLabel: "Genshin UID",
  enkaUrl: (uid) => `https://enka.network/u/${uid}/`,
  levelBadge: (p) => `AR ${p.level}`,
  secondaryLevelBadge: (p) => (p.world_level !== null ? `WL ${p.world_level}` : null),
  getHeaderMetrics: (profile) => buildStandardHeaderMetrics(profile, 4),

  tabOrder: GI_TAB_ORDER,
  overviewTabId: "overview",
  rosterTabId: "characters",
  extraTabId: "world",
  getTabOptions: (profile, allCharacters) => {
    const hasWorldOrTcg = profile.explorations.length > 0 || Boolean(profile.tcg) || profile.homes.length > 0;
    const opts: ProfileTabOption<GiTab>[] = [
      { id: "overview", label: "Summary" },
      { id: "characters", label: "Characters", count: allCharacters.length },
    ];
    if (hasWorldOrTcg) opts.push({ id: "world", label: profile.tcg ? "World & TCG" : "World" });
    return opts;
  },
  renderExtraTab: ({ profile, enableAnimations, showDitherTextures }) => (
    <GenshinWorldTab
      key={profile.player.uid}
      profile={profile}
      enableAnimations={enableAnimations}
      showDitherTextures={showDitherTextures}
    />
  ),

  detailHydration: {
    game: "GenshinImpact",
    loadingBannerBgClass: "bg-[var(--bg-recessed)]/85",
    loadingMessage: "Loading full build from HoYoLAB…",
    fallbackError: "Could not load full build from HoYoLAB.",
    emptyGearLoadingMessage: "Fetching artifacts & constellation nodes…",
    emptyGearErrorMessage: "Build details could not be loaded right now.",
  },

  getPalette: (ch) => getGenshinElementPalette(ch.element),
  getElementLabel: (ch) => ch.element,
  renderElementIcon: (ch, className, style) => (
    <GenshinElementIcon element={ch.element} className={className} style={style} />
  ),
  getPortraitFocal: getGenshinPortraitFocal,
  rankPrefix: "C",
  rankPipShape: "diamond",
  rankSectionTitle: "Constellations",
  weaponRefinementPrefix: "R",
  showWeaponRarity: true,
  weaponLevelColor: "var(--gi-geo)",
  weaponIconClassName: "h-11 w-11 shrink-0 rounded-md bg-white/[0.03] p-1",
  spotlightWeaponIconClassName: "h-9 w-9 shrink-0 rounded bg-white/[0.03] p-0.5",
  shortenWeaponStat: shortenGiStatLabel,
  studioBandBSplit: "7-5",

  getShowcaseChars: (allCharacters, profile, loadedDetails) =>
    profile.showcase.length > 0
      ? profile.showcase.slice(0, 8).map((c) => loadedDetails[c.id] ?? c)
      : [...allCharacters]
          .sort((a, b) => b.level - a.level || b.rarity - a.rarity || b.rank - a.rank || b.gear.length - a.gear.length)
          .slice(0, 8),

  spotlightAriaLabel: "Live character showcase spotlight",
  spotlightEmptyLabel: "No showcase characters available for this account.",
  selectorAriaLabel: "Showcase characters",
  getSpotlightHeaderBadge: (ch) =>
    ch.friendship !== null ? (
      <span className="tabular-nums-ui shrink-0 text-[10.5px] font-medium text-[var(--text-subtle)]">
        Friendship {ch.friendship}
      </span>
    ) : null,
  getStudioHeaderExtraMeta: (ch) => ({
    afterRank:
      ch.friendship !== null ? (
        <>
          <MetaDot />
          <span className="tabular-nums-ui text-[11.5px] text-[var(--text-subtle)]">
            Friendship {ch.friendship}
          </span>
        </>
      ) : null,
  }),
  getStudioPosterWatermark: (ch, palette) => (
    <HoyoPosterWatermark
      icon={<GenshinElementIcon element={ch.element} className="h-3.5 w-3.5 shrink-0" style={{ color: palette.bright }} />}
      label={ch.role || ch.element || palette.label}
      rarity={ch.rarity}
      starColorClass="text-[var(--gi-geo)]/80"
    />
  ),
  studioLayout: "side-by-side",

  buildCharacterViewModel: (ch, palette: AccentPalette) => {
    const cv = computeCharacterCv(ch, "GenshinImpact");
    const crit = computeCritRatioInsight(ch.stats);
    const sortedKpis = sortGiCombatStats(ch);
    const mapStat = (entry: GiCoreKpiEntry, isPrimary: boolean): HoyoStudioStatItem => ({
      key: entry.stat.name,
      label: entry.label,
      value: entry.stat.total,
      title: formatStatBreakdownTitle(entry.stat, { keepSignPrefix: true, skipZeroBonus: true }),
      valueColor: entry.tone === "crit" && isPrimary ? "var(--gi-geo)" : entry.tone === "dmg" ? palette.cssVar : undefined,
    });

    const combatSkills = ch.skills.slice(0, 3);
    const totalCvColor = getGiBuildCvColor(cv.totalSubstatCv);
    const totalCvLabel = cvTierLabel(cv.tier);
    const hasTotalCv = cv.totalSubstatCv > 0 || cv.totalMainStatCv > 0;
    const gearCells = buildGiGearCells(ch, cv);
    const avgPieceCv = gearCells.length > 0 && cv.totalSubstatCv > 0 ? cv.totalSubstatCv / gearCells.length : 0;

    return {
      primaryStats: sortedKpis.slice(0, 4).map((e) => mapStat(e, true)),
      secondaryStats: sortedKpis.slice(4).map((e) => mapStat(e, false)),
      spotlightInsight: <HoyoCritCvReadout crit={crit} cvValue={cv.totalSubstatCv} cvColor={totalCvColor} />,
      studioInsight: (
        <HoyoCritCvReadout crit={crit} showCue cvValue={cv.totalSubstatCv} cvColor={totalCvColor} className="inline-flex items-center" />
      ),
      setBonuses: ch.set_bonuses.map((sb) => ({
        key: sb.name,
        count: sb.count >= 4 ? 4 : sb.count >= 2 ? 2 : sb.count,
        name: sb.name,
        desc: sb.desc || undefined,
        countColor: "var(--gi-geo)",
      })),
      buildSummary: buildGiDiscordSummary(ch, cv.totalSubstatCv, crit),
      hasSpotlightSkills: combatSkills.length > 0,
      renderSpotlightSkills: () => (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[11.5px]">
          <span className="text-[var(--text-subtle)]">Talents</span>
          <span className="tabular-nums-ui inline-flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
            {combatSkills.map((sk, idx) => (
              <span key={`${sk.kind}-${sk.name}-${idx}`} title={`${sk.name} · ${sk.display_level}`} className="inline-flex items-baseline gap-1.5">
                {idx > 0 && <span aria-hidden="true" className="text-[var(--text-subtle)]/50">/</span>}
                <span className="inline-flex items-baseline gap-1">
                  <span className="text-[var(--text-muted)]">{shortenGiTalentKind(sk.kind)}</span>
                  <span className={cn("font-semibold", sk.level >= 10 ? "text-[var(--gi-geo)]" : "text-[var(--text-primary)]")}>
                    {sk.level > 0 ? sk.level : sk.display_level}
                  </span>
                </span>
              </span>
            ))}
          </span>
        </div>
      ),
      hasStudioSkills: combatSkills.length > 0,
      renderStudioSkills: () => (
        <>
          <div className="text-[10.5px] font-medium text-[var(--text-subtle)]">Talents</div>
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[11.5px]">
            {combatSkills.map((sk, idx) => (
              <span key={`${sk.kind}-${sk.name}-${idx}`} title={`${sk.name} · ${sk.display_level}`} className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
                <span className="text-[var(--text-subtle)]">{shortenGiTalentKind(sk.kind)}</span>
                <span
                  className={cn(
                    "font-display tabular-nums-ui text-[14.5px] font-semibold leading-none",
                    sk.level >= 10 ? "text-[var(--gi-geo)]" : "text-[var(--text-primary)]"
                  )}
                >
                  {sk.level > 0 ? sk.level : sk.display_level}
                </span>
              </span>
            ))}
          </div>
        </>
      ),
      gearHeaderTitle: "Artifacts",
      gearMaxSlots: 5,
      gearTotalSummary: (
        <HoyoGearCvHeaderSummary
          cv={cv}
          cvColor={totalCvColor}
          tooltipPrefix="Artifact substat Crit Value"
          mainStatSourceLabel="circlet main stat"
          formatMainInt
        />
      ),
      gearGridColumns: 2,
      gearCells,
      gearSummaryCell:
        gearCells.length === 5 ? (
          <div className="px-4 py-2.5 flex flex-col justify-between bg-white/[0.015] border-b border-white/[0.05] sm:border-b-0">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[11px] font-medium text-[var(--text-subtle)]">Artifact loadout</span>
              {totalCvLabel && hasTotalCv && (
                <span className="text-[10.5px] font-semibold" style={{ color: totalCvColor }}>{totalCvLabel}</span>
              )}
            </div>
            <div className="my-1">
              {hasTotalCv ? (
                <div className="flex items-baseline gap-2">
                  <span className="font-display tabular-nums-ui text-[19px] font-semibold leading-none tracking-[-0.02em]" style={{ color: totalCvColor }}>
                    {cv.totalSubstatCv.toFixed(1)}
                  </span>
                  <span className="text-[11px] font-medium text-[var(--text-muted)]">substat CV</span>
                </div>
              ) : (
                <div className="text-[12px] font-medium text-[var(--text-secondary)]">5 pieces equipped</div>
              )}
              {avgPieceCv > 0 && (
                <div className="tabular-nums-ui mt-1 text-[10.5px] text-[var(--text-subtle)]">
                  Avg {avgPieceCv.toFixed(1)} CV / piece
                  {cv.totalMainStatCv > 0 ? ` · +${cv.totalMainStatCv.toFixed(0)} circlet` : ""}
                </div>
              )}
            </div>
            {ch.set_bonuses.length > 0 && (
              <div className="border-t border-white/[0.05] pt-1.5 text-[10.5px] text-[var(--text-muted)] truncate">
                {ch.set_bonuses.map((sb) => `${sb.count >= 4 ? 4 : sb.count >= 2 ? 2 : sb.count}pc ${sb.name}`).join(" + ")}
              </div>
            )}
          </div>
        ) : undefined,
      emptyGearMessage: "No artifacts equipped on this character.",
      showWeaponStats: true,
    };
  },

  getSelectorMeta: (ch) => {
    const cv = computeCharacterCv(ch, "GenshinImpact");
    const isMaxFriend = ch.friendship !== null && ch.friendship >= 10;
    return {
      title: `${ch.name} · Lv. ${ch.level} · C${ch.rank}${
        cv.totalSubstatCv > 0 ? ` · ${cv.totalSubstatCv.toFixed(1)} CV` : ""
      }${ch.friendship !== null ? ` · Friendship ${ch.friendship}` : ""}`,
      displayName: ch.name,
      rightTag: isMaxFriend ? (
        <span title="Max Friendship 10" className="tabular-nums-ui shrink-0 text-[9.5px] font-medium text-[var(--text-subtle)]">
          F10
        </span>
      ) : null,
      metricText: cv.totalSubstatCv > 0 ? `${Math.round(cv.totalSubstatCv)} CV` : `Lv. ${ch.level}`,
      metricColor: cv.totalSubstatCv > 0 ? getGiBuildCvColor(cv.totalSubstatCv) : "var(--text-subtle)",
    };
  },

  mapEndgameItems: (sourceCycles, cyclePeriod, fallbackModes) =>
    buildEndgameCycleItems(sourceCycles, cyclePeriod, fallbackModes, {
      defaultAccent: "var(--gi-geo)",
      fallbackSubtitle: "Current cycle",
      getAccent: getGiEndgameAccent,
      getSecondaryMetric: (c) => (c.total_battles && c.total_battles > 0 ? `${c.total_battles} battles` : undefined),
      hasDetails: (c) => c.stages.length > 0 || c.highlights.length > 0,
      getDetailsLabel: (c) =>
        c.stages.length > 0 ? `${c.stages.length} stage clear${c.stages.length === 1 ? "" : "s"}` : "Battle highlights",
    }),
  getEndgameDrawerTitle: (c) => `${c.name} — ${c.progress_label}`,
  getEndgameDrawerAccent: (c) => (c.cleared ? "var(--tone-success)" : getGiEndgameAccent(c.id)),
  renderEndgameDrawerContent: renderGiEndgameDrawerContent,

  getInvestmentSection: ({ profile, allCharacters, showcaseChars, onOpenExtraTab }) => {
    const hasWorldOrTcg = profile.explorations.length > 0 || Boolean(profile.tcg) || profile.homes.length > 0;
    const total = allCharacters.length;
    if (total === 0 && !hasWorldOrTcg) return null;

    const hasFriendship = allCharacters.some((c) => c.friendship !== null);
    const maxFriendshipCount = allCharacters.filter((c) => (c.friendship ?? 0) >= 10).length;
    const lv80PlusCount = allCharacters.filter((c) => c.level >= 80).length;
    const worldAvgExploration =
      profile.explorations.length > 0
        ? profile.explorations.reduce((acc, e) => acc + Math.min(100, e.percent), 0) / profile.explorations.length
        : null;

    const cells = buildInvestmentOverviewCells({
      allCharacters,
      showcaseChars,
      game: "GenshinImpact",
      rankPrefix: "C",
      topTierLabel: "5★ Roster",
      topTierColor: "var(--gi-geo)",
      isTopTier: (c) => c.rarity >= 5,
      maxLevelLabel: "Lv. 90+ Built",
      maxLevelThreshold: 90,
      maxLevelTitle: (lv90) => `${lv90} at Lv. 90+ (${lv80PlusCount} at Lv. 80+)`,
      rankCellLabel: "C1+ Limited · C6",
      isLimitedRanked: (c) => c.rank >= 1 && !isTravelerUnit(c) && !GI_STANDARD_5STAR_IDS.has(c.id),
      rankTooltipPrefix: "C1+ Limited 5★",
      rankEmptyTooltip: "Limited 5★ characters with Constellations unlocked / total C6 characters",
      getAvgCvColor: getGiBuildCvColor,
      cvFallback: {
        label: "Max Friendship",
        value: `${maxFriendshipCount} F10`,
        title: `${maxFriendshipCount} of ${total} at Friendship 10`,
        color: "var(--text-primary)",
      },
    });

    const secondaryLink = hasWorldOrTcg
      ? {
          label: `World Exploration${hasFriendship && maxFriendshipCount > 0 ? ` · ${maxFriendshipCount} F10` : ""}`,
          compactLabel: "World Exploration",
          value:
            worldAvgExploration !== null
              ? `${worldAvgExploration.toFixed(0)}% across ${profile.explorations.length} regions`
              : profile.tcg
              ? `TCG Lv. ${profile.tcg.level}`
              : `${profile.homes.length} realms`,
          compactValue:
            worldAvgExploration !== null
              ? `${worldAvgExploration.toFixed(0)}% avg`
              : profile.tcg
              ? `TCG Lv. ${profile.tcg.level}`
              : `${profile.homes.length} realms`,
          valueColor: "var(--gi-geo)",
          onClick: onOpenExtraTab,
        }
      : hasFriendship && total > 0
      ? { label: "Max Friendship", value: `${maxFriendshipCount} / ${total} F10`, compactValue: `${maxFriendshipCount} F10` }
      : null;

    return { ditherKey: `inv:${profile.player.uid || "gi"}`, cells, secondaryLink };
  },

  rosterItemLabel: "characters",
  rosterSearchPlaceholder: "Search name, weapon, element…",
  backToRosterLabel: "Back to Characters",
  defaultRosterSort: "level",
  getRosterSortOptions: (pool): SelectOption[] => [
    { value: "level", label: "Sort: Level" },
    { value: "rarity", label: "Sort: Rarity" },
    { value: "constellation", label: "Sort: Constellation" },
    ...(pool.some((c) => c.friendship !== null) ? [{ value: "friendship", label: "Sort: Friendship" }] : []),
    { value: "name", label: "Sort: A–Z" },
  ],
  rosterFilterDimensions: [
    {
      id: "element",
      label: "Element",
      getOptions: () =>
        GI_ELEMENTS.map((el) => {
          const pal = getGenshinElementPalette(el);
          return {
            id: el,
            label: el,
            accent: pal.cssVar,
            icon: <GenshinElementIcon element={el} className="h-3 w-3 shrink-0" style={{ color: pal.cssVar }} />,
          };
        }),
    },
    {
      id: "rarity",
      label: "Rarity",
      getOptions: () => [
        { id: "5", label: "5★", accent: "var(--gi-geo)" },
        { id: "4", label: "4★", accent: "var(--gi-electro)" },
      ],
    },
  ],
  matchesRosterFilter: (c, selected, q) => {
    const els = selected.element ?? [];
    if (els.length > 0 && !els.some((e) => e.toLowerCase() === c.element.toLowerCase())) return false;
    const rarities = selected.rarity ?? [];
    if (rarities.length > 0 && !rarities.includes(c.rarity >= 5 ? "5" : "4")) return false;
    if (
      q &&
      !c.name.toLowerCase().includes(q) &&
      !c.role.toLowerCase().includes(q) &&
      !c.element.toLowerCase().includes(q) &&
      !(c.weapon?.name.toLowerCase().includes(q) ?? false)
    ) {
      return false;
    }
    return true;
  },
  sortRoster: (list, sort) => {
    if (sort === "name") return [...list].sort((a, b) => a.name.localeCompare(b.name));
    if (sort === "rarity") {
      return [...list].sort((a, b) => b.rarity - a.rarity || b.level - a.level || b.rank - a.rank || a.name.localeCompare(b.name));
    }
    if (sort === "constellation") {
      return [...list].sort((a, b) => b.rank - a.rank || b.rarity - a.rarity || b.level - a.level || a.name.localeCompare(b.name));
    }
    if (sort === "friendship") {
      return [...list].sort(
        (a, b) => (b.friendship ?? -1) - (a.friendship ?? -1) || b.level - a.level || b.rarity - a.rarity || a.name.localeCompare(b.name)
      );
    }
    return [...list].sort((a, b) => b.level - a.level || b.rarity - a.rarity || b.rank - a.rank || a.name.localeCompare(b.name));
  },
  renderRosterCard: (ch, pal, openStudio) => {
    const loadedCv = ch.gear.length > 0 ? computeCharacterCv(ch, "GenshinImpact").totalSubstatCv : 0;
    return (
      <HoyoStandardRosterCard
        key={ch.id}
        char={ch}
        palette={pal}
        focalPosition={getGenshinPortraitFocal(ch.id)}
        rankPrefix="C"
        title={ch.weapon ? `${ch.name} · ${ch.weapon.name} R${ch.weapon.refinement}` : ch.name}
        elementIcon={<GenshinElementIcon element={ch.element} className="h-3.5 w-3.5" style={{ color: pal.bright }} />}
        bottomOverlay={
          loadedCv > 0 ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-baseline justify-end bg-gradient-to-t from-[#131215]/90 via-[#131215]/45 to-transparent px-2 pt-5 pb-1.5 text-[10px] font-semibold tabular-nums-ui leading-none">
              <span style={{ color: getGiBuildCvColor(loadedCv) }}>{Math.round(loadedCv)} CV</span>
            </div>
          ) : null
        }
        footer={
          <>
            <div className="flex items-baseline justify-between gap-1.5 min-w-0">
              <span className="truncate text-[12px] font-medium leading-[1.2] text-[var(--text-primary)]" title={ch.name}>
                {ch.name}
              </span>
              <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-secondary)]">Lv. {ch.level}</span>
            </div>
            <div className="flex items-center justify-between gap-1.5 text-[10.5px]">
              <span className="inline-flex items-center gap-1 min-w-0 truncate text-[var(--text-muted)]">
                <span
                  className="tabular-nums-ui shrink-0 font-medium"
                  style={{ color: ch.rarity >= 5 ? "var(--gi-geo)" : "var(--gi-electro)" }}
                >
                  {ch.rarity}★
                </span>
                <span className="truncate">{ch.role || ch.element || pal.label}</span>
              </span>
              {ch.friendship !== null && (
                <span className="tabular-nums-ui shrink-0 text-[var(--text-subtle)]">F{ch.friendship}</span>
              )}
            </div>
          </>
        }
        onClick={openStudio}
      />
    );
  },
};

export function GenshinProfileView({
  profile,
  fallbackModes,
}: {
  profile: HoyoProfile;
  fallbackModes: EndgameModeEntry[];
}) {
  return <HoyoProfileStudio profile={profile} fallbackModes={fallbackModes} adapter={GENSHIN_ADAPTER} />;
}
